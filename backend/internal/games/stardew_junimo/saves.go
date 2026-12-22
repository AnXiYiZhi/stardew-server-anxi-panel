package stardew_junimo

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/registry"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/storage"
	"golang.org/x/text/encoding/simplifiedchinese"
)

const (
	maxUploadZipBytes    = 100 * 1024 * 1024 // 100 MB compressed
	maxUncompressedBytes = 512 * 1024 * 1024 // 512 MB uncompressed total
	maxSingleFileBytes   = 64 * 1024 * 1024  // 64 MB per file
	maxSaveNameBytes     = 180               // leaves room for backup prefixes and timestamps
	// Only Panel-owned archives in the local backup directory use these
	// larger bounds. Uploaded ZIPs and import staging keep their own limits.
	maxBackupFileBytes  = 256 * 1024 * 1024
	maxBackupTotalBytes = 1024 * 1024 * 1024
)

type saveArchiveLimits struct{ file, total uint64 }

var (
	uploadArchiveLimits = saveArchiveLimits{maxSingleFileBytes, maxUncompressedBytes}
	backupArchiveLimits = saveArchiveLimits{maxBackupFileBytes, maxBackupTotalBytes}
)

const legacySaveNameWarning = "存档目录名使用了旧式或无效编码；当前仅允许备份、导出和删除，请重新上传 UTF-8 ZIP 后再选择启动"

// savesDir returns the host-side path to the bind-mounted saves directory.
// Stardew saves live at: <savesDir>/Saves/<SaveFolderName>/
func savesDir(dataDir string) string {
	return filepath.Join(dataDir, ".local-container", "saves")
}

// SetActiveSave writes the JunimoServer gameloader config so the given save is
// loaded on next startup.  This does not require the server to be running.
func SetActiveSave(dataDir, saveName string) error {
	if err := validateSaveName(saveName); err != nil {
		return fmt.Errorf("存档名称不合法: %w", err)
	}
	clearNewGamePendingMarker(dataDir)
	return writeGameloaderPointer(dataDir, saveName)
}

// writeGameloaderPointer writes junimohost.gameloader.json's SaveNameToLoad
// without touching the new-game-pending marker, for internal callers that
// are merely correcting the pointer to match reality rather than switching
// the active save.
func writeGameloaderPointer(dataDir, saveName string) error {
	cfgDir := filepath.Join(savesDir(dataDir), ".smapi", "mod-data", "junimohost.server")
	if err := os.MkdirAll(cfgDir, 0o755); err != nil {
		return fmt.Errorf("create gameloader dir: %w", err)
	}
	obj := map[string]string{"SaveNameToLoad": saveName}
	data, err := marshalJSON(obj)
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(cfgDir, "junimohost.gameloader.json"), data, 0o644)
}

// savesTemplatesDir returns where save templates should be placed.
func savesTemplatesDir(dataDir string) string {
	return filepath.Join(dataDir, ".local-container", "saves-templates")
}

// serverSettingsPath returns where the server-settings.json lives.
func serverSettingsPath(dataDir string) string {
	return filepath.Join(dataDir, ".local-container", "settings", "server-settings.json")
}

// controlDir is the host-side directory shared with the panel control mod.
func controlDir(dataDir string) string {
	return filepath.Join(dataDir, ".local-container", "control")
}

func newGamePendingPath(dataDir string) string {
	return filepath.Join(controlDir(dataDir), "new-game-pending")
}

func writeNewGamePendingMarker(dataDir string) error {
	path := newGamePendingPath(dataDir)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("create control dir: %w", err)
	}
	return os.WriteFile(path, []byte("pending\n"), 0o644)
}

func clearNewGamePendingMarker(dataDir string) {
	_ = os.Remove(newGamePendingPath(dataDir))
}

// DeleteAllSaves removes every save folder under <savesDir>/Saves/ and the SMAPI
// cache so JunimoServer creates a brand-new game on next start.
func DeleteAllSaves(dataDir string) error {
	savesPath := filepath.Join(savesDir(dataDir), "Saves")
	entries, err := os.ReadDir(savesPath)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, e := range entries {
		if e.IsDir() {
			if err := os.RemoveAll(filepath.Join(savesPath, e.Name())); err != nil {
				return fmt.Errorf("delete save %s: %w", e.Name(), err)
			}
		}
	}
	// Also clear SMAPI mod cache that remembers the last-loaded save name.
	smaCacheDir := filepath.Join(savesDir(dataDir), ".smapi")
	_ = os.RemoveAll(smaCacheDir)

	// Clear gameloader config so JunimoServer doesn't try to load a deleted save.
	gameloaderPath := filepath.Join(savesDir(dataDir), ".smapi", "mod-data", "junimohost.server", "junimohost.gameloader.json")
	_ = os.Remove(gameloaderPath)
	return nil
}

// listSaveDirs returns each save folder name found under <savesDir>/Saves/.
func listSaveDirs(dataDir string) ([]string, error) {
	savesPath := filepath.Join(savesDir(dataDir), "Saves")
	entries, err := os.ReadDir(savesPath)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var names []string
	for _, e := range entries {
		// Skip dot-prefixed directories such as leftover ".restore-tmp-*"
		// extraction folders from an interrupted restore — these are never
		// legitimate save names and must not be listed/selected as saves.
		if e.IsDir() && !strings.HasPrefix(e.Name(), ".") {
			names = append(names, e.Name())
		}
	}
	return names, nil
}

// publicSaveName converts a legacy non-UTF-8 directory entry into a stable,
// JSON-safe API name. New uploads are normalized before extraction, so this is
// only a compatibility path for saves created by older panel versions or
// copied into the volume manually.
func publicSaveName(raw string) (string, bool) {
	if utf8.ValidString(raw) {
		return raw, false
	}
	if decoded, err := simplifiedchinese.GB18030.NewDecoder().String(raw); err == nil && utf8.ValidString(decoded) && !strings.ContainsRune(decoded, utf8.RuneError) {
		if validateSaveName(decoded) == nil {
			return decoded, true
		}
	}
	return legacySaveAlias(raw), true
}

func legacySaveAlias(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return "encoding_error_" + hex.EncodeToString(sum[:6])
}

// publicSaveNameAtRoot keeps the friendly decoded name when it is unique. If
// both a UTF-8 directory and a legacy byte-name decode to the same text, the
// legacy entry receives a deterministic alias so list/delete can never target
// the wrong save.
func publicSaveNameAtRoot(savesRoot, raw string) (string, bool) {
	public, legacy := publicSaveName(raw)
	if !legacy {
		return public, false
	}
	entries, err := os.ReadDir(savesRoot)
	if err != nil {
		return public, true
	}
	for _, entry := range entries {
		if !entry.IsDir() || entry.Name() == raw {
			continue
		}
		otherPublic, _ := publicSaveName(entry.Name())
		if otherPublic == public {
			return legacySaveAlias(raw), true
		}
	}
	return public, true
}

// suffixMatchSaveDir recovers the real save directory when a gameloader
// pointer name has no matching folder. JunimoServer occasionally writes the
// wrong farm-name prefix into junimohost.gameloader.json while still using a
// correctly-generated unique numeric suffix for the folder it actually
// created (e.g. pointer "test_443102605" but real folder "test2_443102605").
// Returns the matching folder name if exactly one candidate shares the same
// trailing "_<suffix>", or "" if the pointer has no suffix or the match is
// ambiguous.
func suffixMatchSaveDir(dataDir, pointerName string) string {
	idx := strings.LastIndex(pointerName, "_")
	if idx < 0 || idx == len(pointerName)-1 {
		return ""
	}
	suffix := pointerName[idx:] // includes the leading "_"
	if _, err := strconv.ParseUint(suffix[1:], 10, 64); err != nil {
		return ""
	}
	names, err := listSaveDirs(dataDir)
	if err != nil {
		return ""
	}
	match := ""
	for _, name := range names {
		if name == pointerName || !strings.HasSuffix(name, suffix) {
			continue
		}
		if match != "" {
			return "" // ambiguous: more than one candidate shares the suffix
		}
		match = name
	}
	return match
}

// readSaveInfo reads metadata from a single save folder and returns a SaveInfo.
// On XML parse error, ParseError is set and other fields are best-effort.
// Supports two XML structures:
//   - <SaveGame> with nested <player> (full save file)
//   - <Farmer> with direct fields (Junimo/SaveGameInfo format)
func readSaveInfo(saveFolder string) registry.SaveInfo {
	name := filepath.Base(saveFolder)
	info := registry.SaveInfo{Name: name}

	// Try to get modification time and size from the main save file.
	mainFile := filepath.Join(saveFolder, name)
	if stat, err := os.Stat(mainFile); err == nil {
		info.FileSizeBytes = stat.Size()
		info.ModifiedAt = stat.ModTime().UTC().Format(time.RFC3339)
	}

	// Try to parse the SaveGame XML.  Stardew saves may use different file names:
	// - "SaveGameInfo" (1.5 standard)
	// - "SaveGameInfo.xml" (some versions)
	// - The main save file itself (<saveName>) as a fallback
	var xmlData []byte
	var err error
	for _, candidate := range []string{
		filepath.Join(saveFolder, "SaveGameInfo"),
		filepath.Join(saveFolder, "SaveGameInfo.xml"),
		mainFile,
	} {
		xmlData, err = os.ReadFile(candidate)
		if err == nil && len(xmlData) > 0 {
			break
		}
	}
	if err != nil || len(xmlData) == 0 {
		info.ParseError = "未找到 SaveGameInfo 文件"
		return info
	}

	fillSaveInfoFromXML(&info, xmlData, func() string {
		return readWhichFarmFromMainFile(saveFolder, name)
	})
	return info
}

func fillSaveInfoFromXML(info *registry.SaveInfo, xmlData []byte, farmTypeFallback func() string) {
	// Try to parse as <SaveGame> structure (full save file).
	// whichFarm can be an int (0-7) or a string (e.g. "MeadowlandsFarm").
	type saveGameXML struct {
		XMLName xml.Name `xml:"SaveGame"`
		Player  struct {
			Name     string `xml:"name"`
			FarmName string `xml:"farmName"`
		} `xml:"player"`
		Year      int    `xml:"year"`
		Season    string `xml:"currentSeason"`
		Day       int    `xml:"dayOfMonth"`
		WhichFarm string `xml:"whichFarm"` // string: handles both "0" and "MeadowlandsFarm"
	}
	var sg saveGameXML
	if err := xml.Unmarshal(xmlData, &sg); err == nil && sg.XMLName.Local == "SaveGame" {
		info.FarmerName = sg.Player.Name
		info.FarmName = sg.Player.FarmName
		info.GameYear = sg.Year
		info.GameSeason = sg.Season
		info.GameDay = sg.Day
		if sg.WhichFarm != "" {
			info.FarmType = farmTypeLabelFromString(sg.WhichFarm)
		}
		return
	}

	// Try to parse as <Farmer> structure (Junimo SaveGameInfo format).
	type farmerXML struct {
		XMLName           xml.Name `xml:"Farmer"`
		Name              string   `xml:"name"`
		FarmName          string   `xml:"farmName"`
		DayOfMonthForSave int      `xml:"dayOfMonthForSaveGame"`
		SeasonForSave     *int     `xml:"seasonForSaveGame"` // pointer: 0=spring is valid
		YearForSave       int      `xml:"yearForSaveGame"`
	}
	var fm farmerXML
	if err := xml.Unmarshal(xmlData, &fm); err == nil && fm.XMLName.Local == "Farmer" {
		info.FarmerName = fm.Name
		info.FarmName = fm.FarmName
		info.GameYear = fm.YearForSave
		info.GameDay = fm.DayOfMonthForSave
		if fm.SeasonForSave != nil {
			info.GameSeason = seasonFromInt(*fm.SeasonForSave)
		}
		// <Farmer> does not contain whichFarm — try reading it from the main save file.
		if info.FarmType == "" && farmTypeFallback != nil {
			info.FarmType = farmTypeFallback()
		}
		return
	}

	info.ParseError = "SaveGameInfo 解析失败"
}

// readWhichFarmFromMainFile reads whichFarm from the main save file
// (Saves/<saveName>/<saveName>) which is a full <SaveGame> XML.
// Returns the farm type label, or empty string if not found.
func readWhichFarmFromMainFile(saveFolder, saveName string) string {
	mainFile := filepath.Join(saveFolder, saveName)
	file, err := os.Open(mainFile)
	if err != nil {
		return ""
	}
	defer func() { _ = file.Close() }()
	return readWhichFarmFromReader(file)
}

func readWhichFarmFromReader(r io.Reader) string {
	startTag := []byte("<whichFarm>")
	endTag := []byte("</whichFarm>")
	const maxWhichFarmValueBytes = 128

	buf := make([]byte, 0, 32*1024)
	chunk := make([]byte, 32*1024)
	for {
		n, err := r.Read(chunk)
		if n > 0 {
			buf = append(buf, chunk[:n]...)
			for {
				start := bytes.Index(buf, startTag)
				if start < 0 {
					keep := len(startTag) - 1
					if len(buf) > keep {
						buf = append(buf[:0], buf[len(buf)-keep:]...)
					}
					break
				}

				valueStart := start + len(startTag)
				end := bytes.Index(buf[valueStart:], endTag)
				if end >= 0 {
					value := strings.TrimSpace(string(buf[valueStart : valueStart+end]))
					return farmTypeLabelFromString(value)
				}
				if len(buf)-valueStart > maxWhichFarmValueBytes {
					return ""
				}
				if start > 0 {
					buf = append(buf[:0], buf[start:]...)
				}
				break
			}
		}
		if err != nil {
			return ""
		}
	}
}

// seasonFromInt maps Junimo's seasonForSaveGame integer to a season string.
func seasonFromInt(v int) string {
	switch v {
	case 0:
		return "spring"
	case 1:
		return "summer"
	case 2:
		return "fall"
	case 3:
		return "winter"
	default:
		return fmt.Sprintf("unknown(%d)", v)
	}
}

func farmTypeLabel(whichFarm int) string {
	switch whichFarm {
	case 0:
		return "standard"
	case 1:
		return "riverland"
	case 2:
		return "forest"
	case 3:
		return "hilltop"
	case 4:
		return "wilderness"
	case 5:
		return "fourcorners"
	case 6:
		return "beach"
	case 7:
		return "meadowlands"
	default:
		return "unknown"
	}
}

// farmTypeLabelFromString converts a whichFarm string value to a farm type label.
// whichFarm can be an integer ("0"-"7") or a string name like "MeadowlandsFarm".
func farmTypeLabelFromString(whichFarm string) string {
	whichFarm = strings.TrimSpace(whichFarm)
	if whichFarm == "" {
		return ""
	}
	// Try integer first.
	if id, err := strconv.Atoi(whichFarm); err == nil {
		if id < 0 || id > 7 {
			return ""
		}
		return farmTypeLabel(id)
	}
	// Map known string names.
	switch strings.ToLower(whichFarm) {
	case "standardfarm":
		return "standard"
	case "riverlandfarm":
		return "riverland"
	case "forestfarm":
		return "forest"
	case "hilltopfarm":
		return "hilltop"
	case "wildernessfarm":
		return "wilderness"
	case "fourcornersfarm":
		return "fourcorners"
	case "beachfarm":
		return "beach"
	case "meadowlandsfarm":
		return "meadowlands"
	default:
		if validateFarmCatalogID(whichFarm) == nil {
			return whichFarm
		}
		return ""
	}
}

// ListSaves scans the bind-mounted saves directory and returns parsed metadata for each save.
func (d *Driver) ListSaves(ctx context.Context, instance registry.Instance) ([]registry.SaveInfo, error) {
	names, err := listSaveDirs(instance.DataDir)
	if err != nil {
		return nil, fmt.Errorf("list saves: %w", err)
	}
	activeName := GetActiveSaveName(instance.DataDir)
	savesPath := filepath.Join(savesDir(instance.DataDir), "Saves")
	result := make([]registry.SaveInfo, 0, len(names))
	farmLabels := saveFarmTypeLabels(instance.DataDir)
	for _, name := range names {
		info := readSaveInfo(filepath.Join(savesPath, name))
		apiName, legacyEncoding := publicSaveNameAtRoot(savesPath, name)
		info.Name = apiName
		if legacyEncoding {
			info.NameWarning = legacySaveNameWarning
		}
		if info.FarmType != "" {
			info.FarmTypeLabel = farmLabels[info.FarmType]
			if info.FarmTypeLabel == "" {
				info.FarmTypeLabel = info.FarmType
			}
		}
		activeAPIName, _ := publicSaveNameAtRoot(savesPath, activeName)
		if name == activeName || apiName == activeAPIName {
			info.IsActive = true
		}
		result = append(result, info)
	}
	return result, nil
}

func saveFarmTypeLabels(dataDir string) map[string]string {
	labels := map[string]string{
		"standard": "标准农场", "riverland": "河边农场", "forest": "森林农场", "hilltop": "山顶农场",
		"wilderness": "荒野农场", "fourcorners": "四角农场", "beach": "海滩农场", "meadowlands": "草原农场",
	}
	if catalog, err := ScanFarmCatalog(dataDir); err == nil {
		for _, farm := range catalog.Farms {
			if !farm.Conflict && farm.ID != "" && farm.Label != "" {
				labels[farm.ID] = farm.Label
			}
		}
	}
	return labels
}

// PreviewSaveZip validates a ZIP upload, extracts to a temp directory, parses metadata,
// and returns the preview. The caller owns the returned tempDir and must clean it up.
func PreviewSaveZip(zipPath string, originalName string) (saveName string, preview registry.SaveInfo, tempDir string, err error) {
	// Check file size.
	stat, err := os.Stat(zipPath)
	if err != nil {
		return "", registry.SaveInfo{}, "", fmt.Errorf("stat upload: %w", err)
	}
	if stat.Size() > maxUploadZipBytes {
		return "", registry.SaveInfo{}, "", fmt.Errorf("压缩包超过 %d MB 限制", maxUploadZipBytes/1024/1024)
	}

	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return "", registry.SaveInfo{}, "", fmt.Errorf("打开 ZIP 失败: %w", err)
	}
	defer func() { _ = zr.Close() }()
	if err := normalizeSaveZipEntryNames(zr); err != nil {
		return "", registry.SaveInfo{}, "", err
	}

	// Security checks: symlinks, absolute paths, traversal, size bomb.
	if err := validateZipEntries(zr.File); err != nil {
		return "", registry.SaveInfo{}, "", err
	}

	// Detect save folder name: find the top-level directory.
	detectedSaveName, err := detectSaveFolderName(zr)
	if err != nil {
		return "", registry.SaveInfo{}, "", err
	}

	// Validate the detected save name for safety (path traversal, reserved names, etc).
	if err := validateSaveName(detectedSaveName); err != nil {
		return "", registry.SaveInfo{}, "", fmt.Errorf("ZIP 存档目录名不合法: %w", err)
	}
	if !safeImportCommandToken(detectedSaveName) {
		return "", registry.SaveInfo{}, "", fmt.Errorf("ZIP 存档目录名包含 Junimo 导入命令不支持的字符")
	}
	if err := validateSaveZipLayout(zr.File, detectedSaveName); err != nil {
		return "", registry.SaveInfo{}, "", err
	}

	// Extract to temp dir.
	td, err := os.MkdirTemp("", "stardew-upload-*")
	if err != nil {
		return "", registry.SaveInfo{}, "", fmt.Errorf("创建临时目录: %w", err)
	}

	if err := extractZipSecure(zr, td); err != nil {
		_ = os.RemoveAll(td)
		return "", registry.SaveInfo{}, "", err
	}

	// Find extracted save dir.
	saveDir, err := findSaveDir(td, detectedSaveName)
	if err != nil {
		_ = os.RemoveAll(td)
		return "", registry.SaveInfo{}, "", err
	}
	detectedSaveName, saveDir, err = normalizeExtractedSaveIdentity(saveDir, detectedSaveName)
	if err != nil {
		_ = os.RemoveAll(td)
		return "", registry.SaveInfo{}, "", err
	}

	si := readSaveInfo(saveDir)
	si.Name = detectedSaveName
	return detectedSaveName, si, td, nil
}

// normalizeExtractedSaveIdentity makes the extracted folder and primary file
// match the runtime save ID Stardew/SMAPI derives while loading. SaveGame sets
// its raw name from the primary filename segment before the first underscore,
// then SMAPI resolves <raw>_<uniqueIDForThisGame>. A valid but non-canonical ZIP
// such as Saves/<name>/<name> otherwise loads successfully while Junimo's
// pending host-swap intent still names <name>; the finalizer rejects that as a
// different world and clears the intent. The upload temp tree is private, so a
// no-replace rename here is reversible by discarding the preview token.
func normalizeExtractedSaveIdentity(saveDir, saveName string) (string, string, error) {
	mainPath := filepath.Join(saveDir, saveName)
	raw, err := os.ReadFile(mainPath)
	if err != nil {
		return "", "", fmt.Errorf("读取 ZIP 主存档以核对运行身份失败: %w", err)
	}
	var parsed struct {
		XMLName             xml.Name `xml:"SaveGame"`
		UniqueIDForThisGame string   `xml:"uniqueIDForThisGame"`
	}
	if err := xml.Unmarshal(raw, &parsed); err != nil || parsed.XMLName.Local != "SaveGame" {
		// Preserve the existing preview behavior for malformed/partial files. The
		// normal import preflight will report its established parse error without
		// turning an upload-preview compatibility change into a new rejection.
		return saveName, saveDir, nil
	}
	identity := strings.TrimSpace(parsed.UniqueIDForThisGame)
	if identity == "" {
		return saveName, saveDir, nil
	}
	if value, parseErr := strconv.ParseUint(identity, 10, 64); parseErr != nil || value == 0 {
		return "", "", fmt.Errorf("ZIP 主存档的 uniqueIDForThisGame 无效")
	}
	rawName := strings.SplitN(saveName, "_", 2)[0]
	if rawName == "" {
		return "", "", fmt.Errorf("ZIP 主存档无法生成运行时存档身份")
	}
	canonicalName := rawName + "_" + identity
	if err := validateSaveName(canonicalName); err != nil {
		return "", "", fmt.Errorf("ZIP 运行时存档身份不合法: %w", err)
	}
	if !safeImportCommandToken(canonicalName) {
		return "", "", fmt.Errorf("ZIP 运行时存档身份包含 Junimo 导入命令不支持的字符")
	}
	if canonicalName == saveName {
		return saveName, saveDir, nil
	}

	canonicalDir := filepath.Join(filepath.Dir(saveDir), canonicalName)
	if err := renameImportNoReplace(saveDir, canonicalDir); err != nil {
		return "", "", fmt.Errorf("规范化 ZIP 存档目录失败: %w", err)
	}
	if err := renameImportNoReplace(filepath.Join(canonicalDir, saveName), filepath.Join(canonicalDir, canonicalName)); err != nil {
		return "", "", fmt.Errorf("规范化 ZIP 主存档文件失败: %w", err)
	}
	oldSource := filepath.Join(canonicalDir, saveName+"_old")
	if _, err := os.Lstat(oldSource); err == nil {
		if err := renameImportNoReplace(oldSource, filepath.Join(canonicalDir, canonicalName+"_old")); err != nil {
			return "", "", fmt.Errorf("规范化 ZIP 旧存档文件失败: %w", err)
		}
	} else if !os.IsNotExist(err) {
		return "", "", fmt.Errorf("检查 ZIP 旧存档文件失败: %w", err)
	}
	return canonicalName, canonicalDir, nil
}

// normalizeSaveZipEntryNames decodes the legacy GBK/GB18030 names commonly
// written by Windows Explorer and Chinese archive tools without the ZIP UTF-8
// flag. Every entry is normalized before validation and extraction so the
// preview response, durable token, transaction journal and on-disk directory
// always use the same valid UTF-8 bytes.
func normalizeSaveZipEntryNames(zr *zip.ReadCloser) error {
	seen := make(map[string]struct{}, len(zr.File))
	for _, file := range zr.File {
		name := file.Name
		if !utf8.ValidString(name) {
			decoded, err := simplifiedchinese.GB18030.NewDecoder().String(name)
			if err != nil || !utf8.ValidString(decoded) {
				return fmt.Errorf("ZIP 路径名既不是 UTF-8 也不是可识别的 GBK/GB18030 编码")
			}
			name = decoded
		}
		key := strings.ToLower(filepath.ToSlash(name))
		if _, exists := seen[key]; exists {
			return fmt.Errorf("ZIP 包含重复或仅大小写不同的路径 %q", name)
		}
		seen[key] = struct{}{}
		file.Name = name
		file.NonUTF8 = false
	}
	return nil
}

func validateSaveZipLayout(files []*zip.File, saveName string) error {
	mainPath := filepath.ToSlash(filepath.Join(saveName, saveName))
	infoPath := filepath.ToSlash(filepath.Join(saveName, "SaveGameInfo"))
	hasMain, hasInfo := false, false
	for _, file := range files {
		name := strings.TrimSuffix(filepath.ToSlash(file.Name), "/")
		if !file.Mode().IsRegular() || file.UncompressedSize64 == 0 {
			continue
		}
		if name == mainPath {
			hasMain = true
		}
		if name == infoPath {
			hasInfo = true
		}
	}
	if !hasMain || !hasInfo {
		return fmt.Errorf("ZIP 存档结构无效：必须包含 %s 和 %s", mainPath, infoPath)
	}
	return nil
}

// detectSaveFolderName finds the single top-level directory in the ZIP.
// A valid Stardew save ZIP contains exactly one top-level folder (the save ID, e.g. "FarmerName_12345678").
func detectSaveFolderName(zr *zip.ReadCloser) (string, error) {
	topDirs := map[string]struct{}{}
	for _, f := range zr.File {
		parts := strings.SplitN(filepath.ToSlash(f.Name), "/", 2)
		if parts[0] != "" {
			topDirs[parts[0]] = struct{}{}
		}
	}
	if len(topDirs) == 0 {
		return "", fmt.Errorf("ZIP 为空或没有有效文件")
	}
	if len(topDirs) > 1 {
		return "", fmt.Errorf("ZIP 包含多个顶级目录，Stardew 存档应只有一个文件夹")
	}
	for name := range topDirs {
		return name, nil
	}
	return "", fmt.Errorf("无法确定存档文件夹名")
}

// validateZipEntries performs full security validation on ZIP entries:
// symlinks, absolute paths, path traversal (..), empty segments,
// single-file size limit, and total uncompressed size limit.
// Call this before extractZipSecure to reject malicious archives early.
func validateZipEntries(files []*zip.File) error {
	return uploadArchiveLimits.validate(files)
}

func (limits saveArchiveLimits) validate(files []*zip.File) error {
	var totalUncompressed uint64
	for _, f := range files {
		if f.FileInfo().Mode()&fs.ModeSymlink != 0 {
			return fmt.Errorf("ZIP 包含符号链接，拒绝处理")
		}
		if !f.Mode().IsRegular() && !f.FileInfo().IsDir() {
			return fmt.Errorf("ZIP 中含有非常规文件 %q", f.Name)
		}
		name := filepath.ToSlash(f.Name)
		if filepath.IsAbs(name) || strings.HasPrefix(name, "/") {
			return fmt.Errorf("ZIP 包含绝对路径 %q", f.Name)
		}
		trimmed := strings.TrimSuffix(name, "/")
		for _, seg := range strings.Split(trimmed, "/") {
			if seg == ".." {
				return fmt.Errorf("ZIP 路径 %q 包含目录穿越 (..)", f.Name)
			}
			if seg == "." {
				return fmt.Errorf("ZIP 路径 %q 包含无效的当前目录引用 (.)", f.Name)
			}
			if seg == "" {
				return fmt.Errorf("ZIP 路径 %q 包含空路径段", f.Name)
			}
		}
		if err := limits.add(&totalUncompressed, f.UncompressedSize64); err != nil {
			return err
		}
	}
	return nil
}

func (limits saveArchiveLimits) add(total *uint64, size uint64) error {
	if size > limits.file {
		return fmt.Errorf("ZIP 内单个文件超过 %d MiB", limits.file/1024/1024)
	}
	if *total > limits.total || size > limits.total-*total {
		return fmt.Errorf("ZIP 解压总大小超过 %d MiB", limits.total/1024/1024)
	}
	*total += size
	return nil
}

// extractZipSecure extracts zr into destDir, verifying no path escapes during extraction.
// Caller must have already validated entries with validateZipEntries.
func extractZipSecure(zr *zip.ReadCloser, destDir string) error {
	return uploadArchiveLimits.extract(zr, destDir)
}

func (limits saveArchiveLimits) extract(zr *zip.ReadCloser, destDir string) error {
	for _, f := range zr.File {
		if f.FileInfo().Mode()&fs.ModeSymlink != 0 {
			continue // already rejected by validateZipEntries, skip defensively
		}
		outPath := filepath.Join(destDir, filepath.FromSlash(f.Name))
		if !strings.HasPrefix(filepath.Clean(outPath)+string(os.PathSeparator), filepath.Clean(destDir)+string(os.PathSeparator)) {
			return fmt.Errorf("zip-slip 检测：路径 %q 逃逸", f.Name)
		}
		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(outPath, 0o755); err != nil {
				return fmt.Errorf("创建目录 %s: %w", outPath, err)
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
			return fmt.Errorf("创建父目录 %s: %w", filepath.Dir(outPath), err)
		}
		if err := limits.extractFile(f, outPath); err != nil {
			return err
		}
	}
	return nil
}

func (limits saveArchiveLimits) extractFile(f *zip.File, outPath string) error {
	rc, err := f.Open()
	if err != nil {
		return fmt.Errorf("open zip entry %s: %w", f.Name, err)
	}
	defer func() { _ = rc.Close() }()

	dst, err := os.Create(outPath)
	if err != nil {
		return fmt.Errorf("create %s: %w", outPath, err)
	}
	lr := &io.LimitedReader{R: rc, N: int64(limits.file) + 1}
	_, writeErr := io.Copy(dst, lr)
	closeErr := dst.Close()
	if writeErr != nil {
		return fmt.Errorf("write %s: %w", outPath, writeErr)
	}
	if lr.N <= 0 {
		return fmt.Errorf("文件 %s 解压后超过大小限制", f.Name)
	}
	return closeErr
}

// findSaveDir looks for the save directory under tempDir/saveName or tempDir.
func findSaveDir(tempDir, saveName string) (string, error) {
	// Try direct: tempDir/saveName
	direct := filepath.Join(tempDir, saveName)
	if stat, err := os.Stat(direct); err == nil && stat.IsDir() {
		return direct, nil
	}
	// Search one level deep.
	entries, err := os.ReadDir(tempDir)
	if err != nil {
		return "", fmt.Errorf("read temp dir: %w", err)
	}
	for _, e := range entries {
		if e.IsDir() {
			candidate := filepath.Join(tempDir, e.Name())
			// Check if it contains SaveGameInfo (Stardew save marker).
			if _, err := os.Stat(filepath.Join(candidate, "SaveGameInfo")); err == nil {
				return candidate, nil
			}
		}
	}
	return "", fmt.Errorf("ZIP 中未找到有效的 Stardew 存档文件夹（缺少 SaveGameInfo）")
}

// ImportSaveToVolume moves the save from tempDir into the bind-mounted saves directory.
// saveName is the expected folder name.
func ImportSaveToVolume(dataDir, tempDir, saveName string) error {
	if err := validateSaveName(saveName); err != nil {
		return fmt.Errorf("存档名称不合法: %w", err)
	}

	savesRoot := filepath.Join(savesDir(dataDir), "Saves")
	if err := os.MkdirAll(savesRoot, 0o755); err != nil {
		return fmt.Errorf("create saves dir: %w", err)
	}

	src, err := findSaveDir(tempDir, saveName)
	if err != nil {
		return err
	}

	dest := resolveSavePath(savesRoot, saveName)
	if dest == "" {
		return fmt.Errorf("存档目标路径不合法: %q", saveName)
	}
	// Reject if target resolves to the Saves root itself.
	absRoot, _ := filepath.Abs(savesRoot)
	if dest == absRoot {
		return fmt.Errorf("存档目标路径不能是 Saves 根目录")
	}

	// Remove dest if it already exists (replace).
	if _, err := os.Stat(dest); err == nil {
		if err := os.RemoveAll(dest); err != nil {
			return fmt.Errorf("remove existing save %s: %w", saveName, err)
		}
	}

	// Try os.Rename first (fast if same filesystem), fall back to copy.
	if err := os.Rename(src, dest); err != nil {
		if err := copyDir(src, dest); err != nil {
			return fmt.Errorf("copy save to volume: %w", err)
		}
	}
	return nil
}

func copyDir(src, dest string) error {
	return filepath.WalkDir(src, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(src, path)
		target := filepath.Join(dest, rel)
		if d.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		return copyFile(path, target)
	})
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer func() { _ = in.Close() }()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	defer func() { _ = out.Close() }()
	_, err = io.Copy(out, in)
	return err
}

// WriteServerSettings writes a server-settings.json file from NewGameConfig.
// This controls what Junimo will use when creating the first game.
// Fields that cannot be pre-configured are noted in comments.
func WriteServerSettings(dataDir string, cfg registry.NewGameConfig) error {
	var err error
	cfg, err = NormalizeNewGameConfigWithModded(cfg, true)
	if err != nil {
		return err
	}
	data, err := newGameServerSettingsJSON(cfg)
	if err != nil {
		return err
	}

	settingsPath := serverSettingsPath(dataDir)
	if err := os.MkdirAll(filepath.Dir(settingsPath), 0o755); err != nil {
		return fmt.Errorf("create settings dir: %w", err)
	}
	if err := os.WriteFile(settingsPath, data, 0o644); err != nil {
		return err
	}
	if err := WriteInitConfig(dataDir, cfg); err != nil {
		return err
	}
	return writeNewGamePendingMarker(dataDir)
}

func newGameServerSettingsJSON(cfg registry.NewGameConfig) ([]byte, error) {
	farmTypeValue, err := farmTypeServerValue(cfg.FarmType)
	if err != nil {
		return nil, err
	}
	profitPercent := profitMarginPercent(cfg.ProfitMargin)
	// JunimoServer uses nested PascalCase JSON: {"Game":{...}, "Server":{...}}.
	// cabinLayout "nearby" → CabinLayoutNearby=true; moneyMode "shared" → SeparateWallets=false.
	cabinLayoutNearby := cfg.CabinLayout == "nearby"
	separateWallets := cfg.MoneyMode == "separate"
	spawnMonsters := "false"
	if cfg.SpawnMonstersOnFarm {
		spawnMonsters = "true"
	}
	// cabinMode "vanilla" keeps the original game behavior and is the fail-safe
	// default; the legacy wire value "recommended" explicitly opts into hidden
	// cabin stacking.
	cabinStrategy := "None"
	if cfg.CabinMode == "recommended" {
		cabinStrategy = "CabinStack"
	}

	// Build server-settings.json matching JunimoServer's ServerSettings class structure.
	// Game section: world creation params. Server section: runtime params.
	// FarmerName/FavoriteThing/Gender are applied via server-init.json + SMAPI mod.
	obj := map[string]any{
		"Game": map[string]any{
			"FarmName":             cfg.FarmName,
			"FarmType":             farmTypeValue,
			"StartingCabins":       cfg.StartingCabins,
			"CabinLayoutNearby":    cabinLayoutNearby,
			"ProfitMargin":         profitPercent,
			"PetBreed":             cfg.PetBreed,
			"RemixBundles":         cfg.RemixedCommunityCenter,
			"RemixMines":           cfg.RemixedMineRewards,
			"SpawnMonstersAtNight": spawnMonsters,
		},
		"Server": map[string]any{
			"MaxPlayers":            cfg.MaxPlayers,
			"CabinStrategy":         cabinStrategy,
			"SeparateWallets":       separateWallets,
			"ExistingCabinBehavior": "KeepExisting",
			// Enable IP direct-connect by default. Invite codes go through Steam
			// SDR / Galaxy P2P and can fail independently (they often stall at
			// "n/a" behind cloud networking); IP direct-connect is the more
			// reliable join path, so it must be on out of the box.
			"AllowIpConnections": true,
		},
	}

	data, err := marshalJSON(obj)
	if err != nil {
		return nil, fmt.Errorf("marshal server-settings.json: %w", err)
	}
	return data, nil
}

// EnsureServerSettingsDefaults makes sure server-settings.json carries the
// runtime defaults every server start should have, without clobbering any
// existing keys. Currently it guarantees Server.AllowIpConnections=true so
// existing saves (created before this default) also get IP direct-connect on
// their next start — invite codes via Steam SDR / Galaxy P2P can stall, so IP
// direct-connect must be available. Best-effort: callers log and continue on error.
func EnsureServerSettingsDefaults(dataDir string) error {
	settingsPath := serverSettingsPath(dataDir)
	root := map[string]any{}
	if data, err := os.ReadFile(settingsPath); err == nil {
		if err := json.Unmarshal(data, &root); err != nil {
			return fmt.Errorf("parse server-settings.json: %w", err)
		}
	} else if !os.IsNotExist(err) {
		return fmt.Errorf("read server-settings.json: %w", err)
	}

	server, _ := root["Server"].(map[string]any)
	if server == nil {
		server = map[string]any{}
	}
	if _, ok := server["AllowIpConnections"]; ok {
		return nil // already set (either value): respect it, nothing to do.
	}
	server["AllowIpConnections"] = true
	root["Server"] = server

	if err := os.MkdirAll(filepath.Dir(settingsPath), 0o755); err != nil {
		return fmt.Errorf("create settings dir: %w", err)
	}
	data, err := marshalJSON(root)
	if err != nil {
		return fmt.Errorf("marshal server-settings.json: %w", err)
	}
	return os.WriteFile(settingsPath, data, 0o644)
}

// ServerRuntimeSettings holds the subset of server-settings.json "Server"
// fields that are safe to change on an existing save without recreating the
// world. JunimoServer only reads server-settings.json on container start, so
// none of these take effect until the server container is restarted.
type ServerRuntimeSettings struct {
	MaxPlayers             *int   `json:"maxPlayers,omitempty"`   // 1-100; nil on PUT preserves the current value
	CabinStrategy          string `json:"cabinStrategy"`          // CabinStack|FarmhouseStack|None
	ExistingCabinBehavior  string `json:"existingCabinBehavior"`  // KeepExisting|MoveToStack
	NetworkBroadcastPeriod int    `json:"networkBroadcastPeriod"` // 1-10 ticks between state broadcasts (1=every tick, 3=vanilla)
}

// ServerRuntimeSettingsUpdateResult keeps the previous and persisted values
// together so Web audit metadata can report a race-free max-player change.
type ServerRuntimeSettingsUpdateResult struct {
	Previous ServerRuntimeSettings
	Current  ServerRuntimeSettings
}

var validCabinStrategies = map[string]bool{"CabinStack": true, "FarmhouseStack": true, "None": true}
var validExistingCabinBehaviors = map[string]bool{"KeepExisting": true, "MoveToStack": true}

func validateServerRuntimeSettings(settings ServerRuntimeSettings) error {
	if settings.MaxPlayers != nil && (*settings.MaxPlayers < 1 || *settings.MaxPlayers > 100) {
		return fmt.Errorf("maxPlayers 必须在 1~100 之间")
	}
	if !validCabinStrategies[settings.CabinStrategy] {
		return fmt.Errorf("cabinStrategy 必须是 CabinStack/FarmhouseStack/None 之一")
	}
	if !validExistingCabinBehaviors[settings.ExistingCabinBehavior] {
		return fmt.Errorf("existingCabinBehavior 必须是 KeepExisting 或 MoveToStack")
	}
	if settings.NetworkBroadcastPeriod < 1 || settings.NetworkBroadcastPeriod > 10 {
		return fmt.Errorf("networkBroadcastPeriod 必须在 1~10 之间")
	}
	return nil
}

// ReadServerRuntimeSettings reads the current CabinStrategy/ExistingCabinBehavior/
// NetworkBroadcastPeriod from server-settings.json, defaulting missing fields to
// the same values WriteServerSettings writes for a new original-mode save.
func ReadServerRuntimeSettings(dataDir string) (ServerRuntimeSettings, error) {
	settings, _ := readServerRuntimeSettingsRoot(nil)
	data, err := os.ReadFile(serverSettingsPath(dataDir))
	if err != nil {
		if os.IsNotExist(err) {
			return settings, nil
		}
		return settings, fmt.Errorf("read server-settings.json: %w", err)
	}
	root := map[string]any{}
	if err := json.Unmarshal(data, &root); err != nil {
		return settings, fmt.Errorf("parse server-settings.json: %w", err)
	}
	return readServerRuntimeSettingsRoot(root)
}

// UpdateServerRuntimeSettings validates and writes MaxPlayers/CabinStrategy/
// ExistingCabinBehavior/NetworkBroadcastPeriod into server-settings.json,
// preserving every other key already present. A nil MaxPlayers is the legacy
// PUT shape and preserves the current value. Requires a server container
// restart to take effect.
func UpdateServerRuntimeSettings(dataDir string, settings ServerRuntimeSettings) (ServerRuntimeSettingsUpdateResult, error) {
	return updateServerRuntimeSettings(dataDir, settings, atomicWriteValidatedJSON)
}

func updateServerRuntimeSettings(
	dataDir string,
	settings ServerRuntimeSettings,
	writeFile func(string, []byte, os.FileMode) error,
) (ServerRuntimeSettingsUpdateResult, error) {
	var result ServerRuntimeSettingsUpdateResult
	if err := validateServerRuntimeSettings(settings); err != nil {
		return result, err
	}
	settingsPath := serverSettingsPath(dataDir)
	root := map[string]any{}
	if data, err := os.ReadFile(settingsPath); err == nil {
		if err := json.Unmarshal(data, &root); err != nil {
			return result, fmt.Errorf("parse server-settings.json: %w", err)
		}
	} else if !os.IsNotExist(err) {
		return result, fmt.Errorf("read server-settings.json: %w", err)
	}
	previous, err := readServerRuntimeSettingsRoot(root)
	if err != nil {
		return result, err
	}
	result.Previous = previous
	if settings.MaxPlayers == nil {
		settings.MaxPlayers = previous.MaxPlayers
	}
	result.Current = settings

	server, _ := root["Server"].(map[string]any)
	if server == nil {
		server = map[string]any{}
	}
	server["MaxPlayers"] = *settings.MaxPlayers
	server["CabinStrategy"] = settings.CabinStrategy
	server["ExistingCabinBehavior"] = settings.ExistingCabinBehavior
	server["NetworkBroadcastPeriod"] = settings.NetworkBroadcastPeriod
	root["Server"] = server

	data, err := marshalJSON(root)
	if err != nil {
		return result, fmt.Errorf("marshal server-settings.json: %w", err)
	}
	if err := writeFile(settingsPath, data, 0o644); err != nil {
		return result, fmt.Errorf("write server-settings.json: %w", err)
	}
	return result, nil
}

func readServerRuntimeSettingsRoot(root map[string]any) (ServerRuntimeSettings, error) {
	defaultMaxPlayers := 10
	settings := ServerRuntimeSettings{
		MaxPlayers:             &defaultMaxPlayers,
		CabinStrategy:          "None",
		ExistingCabinBehavior:  "KeepExisting",
		NetworkBroadcastPeriod: 1,
	}
	server, _ := root["Server"].(map[string]any)
	if server == nil {
		return settings, nil
	}
	if v, ok := server["MaxPlayers"].(float64); ok && v >= 1 && v <= 100 && v == float64(int(v)) {
		maxPlayers := int(v)
		settings.MaxPlayers = &maxPlayers
	}
	if v, ok := server["CabinStrategy"].(string); ok && v != "" {
		settings.CabinStrategy = v
	}
	if v, ok := server["ExistingCabinBehavior"].(string); ok && v != "" {
		settings.ExistingCabinBehavior = v
	}
	if v, ok := server["NetworkBroadcastPeriod"].(float64); ok {
		settings.NetworkBroadcastPeriod = int(v)
	}
	return settings, nil
}

// normalizeCfg applies defaults.
func normalizeCfg(cfg *registry.NewGameConfig) {
	if cfg.FarmCaveChoice == "" {
		cfg.FarmCaveChoice = "vanilla"
	}
	if cfg.CabinLayout == "" {
		cfg.CabinLayout = "nearby"
	}
	if cfg.CabinMode == "" {
		cfg.CabinMode = "vanilla"
	}
	if cfg.ProfitMargin == "" {
		cfg.ProfitMargin = "100"
	}
	if cfg.MoneyMode == "" {
		cfg.MoneyMode = "shared"
	}
	if cfg.MaxPlayers == 0 {
		cfg.MaxPlayers = 10
	}
	if cfg.Gender == "" {
		cfg.Gender = "male"
	}
	if cfg.PetType == "" {
		cfg.PetType = "Cat"
	}
	// The panel creation flow always skips the vanilla intro; persist the
	// effective value in the job payload instead of retaining a misleading
	// client-supplied false value.
	cfg.SkipIntro = true
}

// NormalizeNewGameConfig applies the documented defaults and validates that
// the request describes one of the eight built-in farms. The returned value is
// safe to persist in a lifecycle job payload; this function performs no I/O.
func NormalizeNewGameConfig(cfg registry.NewGameConfig) (registry.NewGameConfig, error) {
	return NormalizeNewGameConfigWithModded(cfg, false)
}

func NormalizeNewGameConfigWithModded(cfg registry.NewGameConfig, allowModded bool) (registry.NewGameConfig, error) {
	normalizeCfg(&cfg)
	farmType, err := NormalizeNewGameFarmType(cfg.FarmType)
	if err != nil {
		return registry.NewGameConfig{}, err
	}
	if !allowModded && !farmType.Builtin {
		return registry.NewGameConfig{}, fmt.Errorf("模组农场创建功能未启用")
	}
	cfg.FarmType = farmType.ID
	if err := validateCfg(cfg); err != nil {
		return registry.NewGameConfig{}, err
	}
	return cfg, nil
}

// IsModdedFarmType reports whether a non-empty FarmType falls outside the
// official allowlist. It is used only to return the explicit feature gate;
// it never makes a modded ID selectable or valid for creation.
func IsModdedFarmType(farmType string) bool {
	normalized, err := NormalizeNewGameFarmType(farmType)
	return err == nil && !normalized.Builtin
}

// validateCfg checks the config fields.
func validateCfg(cfg registry.NewGameConfig) error {
	if strings.TrimSpace(cfg.FarmName) == "" {
		return fmt.Errorf("farmName 不能为空")
	}
	if !utf8.ValidString(cfg.FarmName) || len(cfg.FarmName) > 100 {
		return fmt.Errorf("farmName 包含无效字符或过长")
	}
	if cfg.FarmerName != "" && (!utf8.ValidString(cfg.FarmerName) || len(cfg.FarmerName) > 100) {
		return fmt.Errorf("farmerName 包含无效字符或过长")
	}
	if cfg.StartingCabins < 0 || cfg.StartingCabins > 7 {
		return fmt.Errorf("startingCabins 必须在 0~7 之间")
	}
	if cfg.MaxPlayers != 0 && (cfg.MaxPlayers < 1 || cfg.MaxPlayers > 100) {
		return fmt.Errorf("maxPlayers 必须在 1~100 之间")
	}
	if cfg.MaxPlayers != 0 && cfg.MaxPlayers < cfg.StartingCabins+1 {
		return fmt.Errorf("maxPlayers 不能小于初始小屋数加主玩家")
	}
	if cfg.CabinLayout != "nearby" && cfg.CabinLayout != "separate" {
		return fmt.Errorf("cabinLayout 必须是 nearby 或 separate")
	}
	if cfg.CabinMode != "recommended" && cfg.CabinMode != "vanilla" {
		return fmt.Errorf("cabinMode 必须是 recommended 或 vanilla")
	}
	if cfg.FarmCaveChoice != "" && cfg.FarmCaveChoice != "vanilla" && cfg.FarmCaveChoice != "bats" && cfg.FarmCaveChoice != "mushrooms" {
		return fmt.Errorf("farmCaveChoice 必须是 vanilla、bats 或 mushrooms")
	}
	validProfit := map[string]bool{"100": true, "75": true, "50": true, "25": true}
	if !validProfit[cfg.ProfitMargin] {
		return fmt.Errorf("profitMargin 必须是 100/75/50/25 之一")
	}
	if cfg.PetBreed < 0 || cfg.PetBreed > 4 {
		return fmt.Errorf("petBreed 必须在 0~4 之间")
	}
	if cfg.PetBreedID != "" {
		id, err := strconv.Atoi(cfg.PetBreedID)
		if err != nil || id < 0 || id > 4 {
			return fmt.Errorf("petBreedId 必须是 0~4 的数字")
		}
		if id != cfg.PetBreed {
			return fmt.Errorf("petBreed 与 petBreedId 必须对应同一品种")
		}
	}
	if cfg.MoneyMode != "shared" && cfg.MoneyMode != "separate" {
		return fmt.Errorf("moneyMode 必须是 shared 或 separate")
	}
	if cfg.Gender != "" && cfg.Gender != "male" && cfg.Gender != "female" {
		return fmt.Errorf("gender 必须是 male 或 female")
	}
	if cfg.PetType != "" && cfg.PetType != "Cat" && cfg.PetType != "Dog" {
		return fmt.Errorf("petType 必须是 Cat 或 Dog")
	}
	return nil
}

func junimoFarmTypeID(farmType string) int {
	normalized, err := NormalizeNewGameFarmType(farmType)
	if err == nil && normalized.Builtin {
		return normalized.BuiltinNumber
	}
	return -1
}

func profitMarginPercent(profitMargin string) float64 {
	switch profitMargin {
	case "75":
		return 0.75
	case "50":
		return 0.5
	case "25":
		return 0.25
	default:
		return 1.0
	}
}

// serverInitPath returns where the server-init.json lives in the control dir.
func serverInitPath(dataDir string) string {
	return filepath.Join(controlDir(dataDir), "server-init.json")
}

// initConfigJSON is the structure written to server-init.json for the SMAPI mod.
type initConfigJSON struct {
	TransactionID        string   `json:"transactionId,omitempty"`
	Mode                 string   `json:"mode"`
	FarmerName           string   `json:"farmerName"`
	FarmName             string   `json:"farmName"`
	FavoriteThing        string   `json:"favoriteThing,omitempty"`
	Gender               string   `json:"gender,omitempty"`
	PetType              string   `json:"petType,omitempty"`
	PetBreed             string   `json:"petBreed,omitempty"`
	Skin                 *int     `json:"skin,omitempty"`
	Hair                 *int     `json:"hair,omitempty"`
	Shirt                string   `json:"shirt,omitempty"`
	Pants                string   `json:"pants,omitempty"`
	Accessory            *int     `json:"accessory,omitempty"`
	EyeColor             *rgbJSON `json:"eyeColor,omitempty"`
	HairColor            *rgbJSON `json:"hairColor,omitempty"`
	PantsColor           *rgbJSON `json:"pantsColor,omitempty"`
	FarmType             string   `json:"farmType,omitempty"`
	FarmCaveChoice       string   `json:"farmCaveChoice"`
	CabinCount           int      `json:"cabinCount"`
	CabinLayout          string   `json:"cabinLayout,omitempty"`
	MoneyMode            string   `json:"moneyMode,omitempty"`
	ProfitMargin         int      `json:"profitMargin"`
	SkipIntro            bool     `json:"skipIntro"`
	AutoPause            bool     `json:"autoPause"`
	BundlesRemix         bool     `json:"bundlesRemix"`
	MinesRemix           bool     `json:"minesRemix"`
	SpawnMonstersAtNight bool     `json:"spawnMonstersAtNight"`
}

type rgbJSON struct {
	R int `json:"r"`
	G int `json:"g"`
	B int `json:"b"`
}

// WriteInitConfig writes server-init.json to the control directory.
// The SMAPI mod reads this on game launch and applies character/new-game
// options around Junimo's save creation flow.
func WriteInitConfig(dataDir string, cfg registry.NewGameConfig) error {
	data, err := newGameInitConfigJSON(cfg)
	if err != nil {
		return err
	}
	initPath := serverInitPath(dataDir)
	if err := os.MkdirAll(filepath.Dir(initPath), 0o755); err != nil {
		return fmt.Errorf("create control dir: %w", err)
	}
	return os.WriteFile(initPath, data, 0o644)
}

func newGameInitConfigJSON(cfg registry.NewGameConfig) ([]byte, error) {
	return newGameInitConfigJSONForTransaction(cfg, "")
}

func newGameInitConfigJSONForTransaction(cfg registry.NewGameConfig, transactionID string) ([]byte, error) {
	profitInt := 100
	switch cfg.ProfitMargin {
	case "75":
		profitInt = 75
	case "50":
		profitInt = 50
	case "25":
		profitInt = 25
	}

	petBreedID := cfg.PetBreedID
	if petBreedID == "" {
		petBreedID = fmt.Sprintf("%d", cfg.PetBreed)
	}

	// Junimo uses "nearby"/"separate"; SMAPI uses "close"/"separate".
	smapicabinLayout := cfg.CabinLayout
	if smapicabinLayout == "nearby" {
		smapicabinLayout = "close"
	}

	ic := initConfigJSON{
		TransactionID:        transactionID,
		Mode:                 "panel-newgame",
		FarmerName:           cfg.FarmerName,
		FarmName:             cfg.FarmName,
		FavoriteThing:        cfg.FavoriteThing,
		Gender:               cfg.Gender,
		PetType:              cfg.PetType,
		PetBreed:             petBreedID,
		Skin:                 cfg.Skin,
		Hair:                 cfg.Hair,
		Shirt:                cfg.Shirt,
		Pants:                cfg.Pants,
		Accessory:            cfg.Accessory,
		FarmType:             cfg.FarmType,
		FarmCaveChoice:       cfg.FarmCaveChoice,
		CabinCount:           cfg.StartingCabins,
		CabinLayout:          smapicabinLayout,
		MoneyMode:            cfg.MoneyMode,
		ProfitMargin:         profitInt,
		SkipIntro:            true,
		AutoPause:            true,
		BundlesRemix:         cfg.RemixedCommunityCenter,
		MinesRemix:           cfg.RemixedMineRewards,
		SpawnMonstersAtNight: cfg.SpawnMonstersOnFarm,
	}
	if cfg.EyeColor != nil {
		ic.EyeColor = &rgbJSON{R: cfg.EyeColor.R, G: cfg.EyeColor.G, B: cfg.EyeColor.B}
	}
	if cfg.HairColor != nil {
		ic.HairColor = &rgbJSON{R: cfg.HairColor.R, G: cfg.HairColor.G, B: cfg.HairColor.B}
	}
	if cfg.PantsColor != nil {
		ic.PantsColor = &rgbJSON{R: cfg.PantsColor.R, G: cfg.PantsColor.G, B: cfg.PantsColor.B}
	}

	data, err := marshalJSON(ic)
	if err != nil {
		return nil, fmt.Errorf("marshal server-init.json: %w", err)
	}
	return data, nil
}

// marshalJSON produces indented JSON for human-readable settings files.
func marshalJSON(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf) // will use encoding/json below
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// GetActiveSaveName reads the JunimoServer gameloader config and returns
// the save name that will be loaded on next startup.  Returns empty string
// if no save is configured.
func GetActiveSaveName(dataDir string) string {
	gameloaderPath := filepath.Join(savesDir(dataDir), ".smapi", "mod-data", "junimohost.server", "junimohost.gameloader.json")
	data, err := os.ReadFile(gameloaderPath)
	if err != nil {
		return ""
	}
	var cfg struct {
		SaveNameToLoad string `json:"SaveNameToLoad"`
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		return ""
	}
	name := cfg.SaveNameToLoad
	if name == "" {
		return ""
	}
	if _, err := os.Stat(filepath.Join(savesDir(dataDir), "Saves", name)); err == nil {
		return name
	}
	if fixed := suffixMatchSaveDir(dataDir, name); fixed != "" {
		return fixed
	}
	return name
}

// reservedSaveNames are route path segments that would conflict with
// DELETE /api/instances/:id/saves/:name routing.
var reservedSaveNames = map[string]bool{
	"preflight":               true,
	"custom-new-game":         true,
	"upload-preview":          true,
	"upload-commit-and-start": true,
	"select":                  true,
	"select-and-start":        true,
	"backups":                 true,
	"delete":                  true,
}

// validateSaveName rejects dangerous save names before any path construction.
func validateSaveName(saveName string) error {
	if saveName == "" {
		return fmt.Errorf("save name 不能为空")
	}
	if !utf8.ValidString(saveName) {
		return fmt.Errorf("save name 必须是有效 UTF-8")
	}
	if len(saveName) > maxSaveNameBytes {
		return fmt.Errorf("save name 不能超过 %d 个 UTF-8 字节", maxSaveNameBytes)
	}
	for _, r := range saveName {
		if unicode.IsControl(r) {
			return fmt.Errorf("save name 不能包含控制字符")
		}
	}
	if saveName == "." || saveName == ".." {
		return fmt.Errorf("save name 不能是 %q", saveName)
	}
	if strings.ContainsAny(saveName, `/\`) {
		return fmt.Errorf("save name 不能包含路径分隔符")
	}
	if filepath.IsAbs(saveName) {
		return fmt.Errorf("save name 不能是绝对路径")
	}
	cleaned := filepath.Clean(saveName)
	if cleaned == ".." || strings.HasPrefix(cleaned, ".."+string(filepath.Separator)) {
		return fmt.Errorf("save name 尝试目录穿越")
	}
	if reservedSaveNames[saveName] {
		return fmt.Errorf("save name %q 与系统路由冲突，请使用其他名称", saveName)
	}
	return nil
}

// resolveSavePath returns the absolute path of a save directory if it is
// contained within savesRoot.  Returns empty string if the path escapes.
func resolveSavePath(savesRoot, saveName string) string {
	absRoot, err := filepath.Abs(savesRoot)
	if err != nil {
		return ""
	}
	target := filepath.Join(absRoot, saveName)
	absTarget, err := filepath.Abs(target)
	if err != nil {
		return ""
	}
	rel, err := filepath.Rel(absRoot, absTarget)
	if err != nil {
		return ""
	}
	if rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return ""
	}
	if info, statErr := os.Stat(absTarget); statErr == nil && info.IsDir() {
		return absTarget
	} else if statErr != nil && !os.IsNotExist(statErr) {
		return ""
	}

	// Compatibility lookup for legacy non-UTF-8 directory entries. Never use a
	// lossy JSON replacement string as a filesystem path; match the stable public
	// alias and retain the original DirEntry.Name bytes for the actual operation.
	entries, err := os.ReadDir(absRoot)
	if err != nil {
		return absTarget
	}
	match := ""
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		public, legacy := publicSaveNameAtRoot(absRoot, entry.Name())
		if !legacy || public != saveName {
			continue
		}
		if match != "" {
			return "" // ambiguous aliases must never select an arbitrary directory
		}
		match = filepath.Join(absRoot, entry.Name())
	}
	if match != "" {
		return match
	}
	return absTarget
}

// ValidateSaveExists checks that a save folder with the given name exists
// and is a directory under the instance's Saves directory.
func ValidateSaveExists(dataDir, saveName string) error {
	if err := validateSaveName(saveName); err != nil {
		return err
	}
	savesRoot := filepath.Join(savesDir(dataDir), "Saves")
	targetPath := resolveSavePath(savesRoot, saveName)
	if targetPath == "" {
		return fmt.Errorf("存档路径不合法: %q", saveName)
	}
	info, err := os.Stat(targetPath)
	if os.IsNotExist(err) {
		return fmt.Errorf("存档 %q 不存在", saveName)
	}
	if err != nil {
		return fmt.Errorf("检查存档 %q 失败: %w", saveName, err)
	}
	if !info.IsDir() {
		return fmt.Errorf("存档 %q 不是目录", saveName)
	}
	return nil
}

// ValidateSaveCanActivate rejects legacy raw-byte directory names. They remain
// addressable through their safe public alias for backup/export/delete, but a
// Junimo gameloader pointer cannot safely represent the original bytes.
func ValidateSaveCanActivate(dataDir, saveName string) error {
	if err := ValidateSaveExists(dataDir, saveName); err != nil {
		return err
	}
	target := resolveSavePath(filepath.Join(savesDir(dataDir), "Saves"), saveName)
	if target == "" || !utf8.ValidString(filepath.Base(target)) {
		return fmt.Errorf("存档目录名编码异常，请备份或删除后使用 UTF-8 ZIP 重新上传")
	}
	return nil
}

// DeleteSave removes a single save folder from the bind-mounted saves directory.
func DeleteSave(dataDir, saveName string) error {
	if err := validateSaveName(saveName); err != nil {
		return err
	}
	savesRoot := filepath.Join(savesDir(dataDir), "Saves")
	targetPath := resolveSavePath(savesRoot, saveName)
	if targetPath == "" {
		return fmt.Errorf("存档路径不合法: %q", saveName)
	}
	info, err := os.Stat(targetPath)
	if os.IsNotExist(err) {
		return fmt.Errorf("存档 %q 不存在", saveName)
	}
	if err != nil {
		return fmt.Errorf("检查存档 %q 失败: %w", saveName, err)
	}
	if !info.IsDir() {
		return fmt.Errorf("存档 %q 不是目录", saveName)
	}
	if err := os.RemoveAll(targetPath); err != nil {
		return fmt.Errorf("删除存档 %q 失败: %w", saveName, err)
	}
	// Direct callers retain the historical active-pointer cleanup behavior.
	// DeleteSaveWithBackup clears it before deletion so pointer failures cannot
	// turn a successful directory removal into an ambiguous API failure.
	active := GetActiveSaveName(dataDir)
	activePublic, _ := publicSaveName(active)
	if active != "" && (active == saveName || activePublic == saveName) {
		gameloaderPath := filepath.Join(savesDir(dataDir), ".smapi", "mod-data", "junimohost.server", "junimohost.gameloader.json")
		if err := os.Remove(gameloaderPath); err != nil && !os.IsNotExist(err) {
			return fmt.Errorf("清除已删除存档的活动指针失败: %w", err)
		}
	}
	return nil
}

// ExportSaveZip creates a ZIP archive of a single save folder.
// The ZIP filename follows the pattern: saveName_游戏时间.zip
// e.g. "FarmerName_12345_1年_春_1日.zip"
func ExportSaveZip(dataDir, saveName string) (string, error) {
	if err := validateSaveName(saveName); err != nil {
		return "", err
	}
	savesRoot := filepath.Join(savesDir(dataDir), "Saves")
	saveDir := resolveSavePath(savesRoot, saveName)
	if saveDir == "" {
		return "", fmt.Errorf("存档路径不合法: %q", saveName)
	}
	info, err := os.Stat(saveDir)
	if os.IsNotExist(err) {
		return "", fmt.Errorf("存档 %q 不存在", saveName)
	}
	if err != nil {
		return "", fmt.Errorf("检查存档 %q 失败: %w", saveName, err)
	}
	if !info.IsDir() {
		return "", fmt.Errorf("存档 %q 不是目录", saveName)
	}

	// Parse save info for the filename.
	si := readSaveInfo(saveDir)
	zipName := buildSaveZipName(saveName, si)
	tmpPath := filepath.Join(os.TempDir(), zipName)

	zf, err := os.Create(tmpPath)
	if err != nil {
		return "", fmt.Errorf("创建 ZIP 文件: %w", err)
	}
	defer func() {
		if err != nil {
			_ = zf.Close()
			_ = os.Remove(tmpPath)
		}
	}()

	w := zip.NewWriter(zf)
	rawSaveName := filepath.Base(saveDir)
	err = filepath.WalkDir(saveDir, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		relPath, err := filepath.Rel(savesRoot, path)
		if err != nil {
			return err
		}
		relPath = archiveSaveRelativePath(filepath.ToSlash(relPath), rawSaveName, saveName)

		// Skip hidden files and temp files.
		name := d.Name()
		if strings.HasPrefix(name, ".") || strings.HasSuffix(name, "~") {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}

		if d.IsDir() {
			_, err := w.Create(relPath + "/")
			return err
		}

		fi, err := d.Info()
		if err != nil {
			return err
		}
		header, err := zip.FileInfoHeader(fi)
		if err != nil {
			return err
		}
		header.Name = relPath
		header.Method = zip.Deflate

		writer, err := w.CreateHeader(header)
		if err != nil {
			return err
		}
		file, err := os.Open(path)
		if err != nil {
			return err
		}
		defer func() { _ = file.Close() }()
		_, err = io.Copy(writer, file)
		return err
	})

	if err := w.Close(); err != nil {
		_ = zf.Close()
		_ = os.Remove(tmpPath)
		return "", fmt.Errorf("关闭 ZIP: %w", err)
	}
	if err := zf.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return "", fmt.Errorf("关闭文件: %w", err)
	}

	return tmpPath, nil
}

// buildSaveZipName constructs a human-readable ZIP filename for a save export.
// Pattern: saveName_游戏时间.zip  e.g. "FarmerName_12345_1年_春_1日.zip"
func buildSaveZipName(saveName string, info registry.SaveInfo) string {
	sanitized := strings.ReplaceAll(saveName, " ", "_")
	if info.GameYear > 0 && info.GameSeason != "" && info.GameDay > 0 {
		seasonCN := seasonLabelCN(info.GameSeason)
		return fmt.Sprintf("%s_%d年_%s_%d日.zip", sanitized, info.GameYear, seasonCN, info.GameDay)
	}
	return fmt.Sprintf("%s.zip", sanitized)
}

func seasonLabelCN(season string) string {
	switch season {
	case "spring":
		return "春"
	case "summer":
		return "夏"
	case "fall":
		return "秋"
	case "winter":
		return "冬"
	default:
		return season
	}
}

// HasTemplates returns true if at least one save template directory exists.
func HasTemplates(dataDir string) bool {
	tDir := savesTemplatesDir(dataDir)
	entries, err := os.ReadDir(tDir)
	if err != nil {
		return false
	}
	for _, e := range entries {
		if e.IsDir() {
			return true
		}
	}
	return false
}

// ── Backup / Restore ──────────────────────────────────────────────────────────

// backupsDir returns the path to the saves backup directory.
func backupsDir(dataDir string) string {
	return filepath.Join(dataDir, ".local-container", "backups", "saves")
}

// BackupInfo describes a single backup file.
type BackupInfo struct {
	Name           string `json:"name"`
	SaveName       string `json:"saveName"`
	Kind           string `json:"kind"`
	Size           int64  `json:"size"`
	CreatedAt      string `json:"createdAt"`
	FarmerName     string `json:"farmerName,omitempty"`
	FarmName       string `json:"farmName,omitempty"`
	GameYear       int    `json:"gameYear,omitempty"`
	GameSeason     string `json:"gameSeason,omitempty"`
	GameDay        int    `json:"gameDay,omitempty"`
	GameDayOrdinal int    `json:"gameDayOrdinal,omitempty"`
	FarmType       string `json:"farmType,omitempty"`
	FileSizeBytes  int64  `json:"fileSizeBytes,omitempty"`
	ParseError     string `json:"parseError,omitempty"`
}

// BackupPolicy controls the automatic per-game-day backup point mechanism.
// Retention and ordering are driven entirely by in-game date (year/season/day),
// not by real-world creation time. Older scheduled/daily-snapshot fields have
// been removed; unknown legacy JSON fields are silently ignored on read.
type BackupPolicy struct {
	GameSaveBackups bool `json:"gameSaveBackups"`
	RetainGameDays  int  `json:"retainGameDays"`
}

type BackupMaintenanceResult struct {
	CreatedBackupNames []string `json:"createdBackupNames"`
	ConsumedEvents     int      `json:"consumedEvents"`
}

type saveEventFile struct {
	Type      string    `json:"type"`
	SaveName  string    `json:"saveName"`
	CreatedAt time.Time `json:"createdAt"`
}

var backupMaintenanceLocks sync.Map

func DefaultBackupPolicy() BackupPolicy {
	return BackupPolicy{
		GameSaveBackups: true,
		RetainGameDays:  5,
	}
}

func backupPolicyPath(dataDir string) string {
	return filepath.Join(backupsDir(dataDir), "policy.json")
}

func saveEventsDir(dataDir string) string {
	return filepath.Join(controlDir(dataDir), "save-events")
}

func normalizeBackupPolicy(policy BackupPolicy) BackupPolicy {
	if policy.RetainGameDays <= 0 {
		policy.RetainGameDays = 5
	}
	if policy.RetainGameDays > 14 {
		policy.RetainGameDays = 14
	}
	return policy
}

// gameDayOrdinal converts a save's in-game year/season/day into a single
// monotonically increasing integer, so auto backups can be sorted and pruned
// purely by game time and correctly handle season/year rollovers.
func gameDayOrdinal(year int, season string, day int) int {
	return (year-1)*112 + seasonIndex(season)*28 + day
}

func seasonIndex(season string) int {
	switch strings.ToLower(strings.TrimSpace(season)) {
	case "spring":
		return 0
	case "summer":
		return 1
	case "fall", "autumn":
		return 2
	case "winter":
		return 3
	default:
		return 0
	}
}

func ReadBackupPolicy(dataDir string) (BackupPolicy, error) {
	policy := DefaultBackupPolicy()
	data, err := os.ReadFile(backupPolicyPath(dataDir))
	if os.IsNotExist(err) {
		return policy, nil
	}
	if err != nil {
		return policy, fmt.Errorf("read backup policy: %w", err)
	}
	if err := json.Unmarshal(data, &policy); err != nil {
		return policy, fmt.Errorf("parse backup policy: %w", err)
	}
	return normalizeBackupPolicy(policy), nil
}

func WriteBackupPolicy(dataDir string, policy BackupPolicy) (BackupPolicy, error) {
	policy = normalizeBackupPolicy(policy)
	if err := os.MkdirAll(backupsDir(dataDir), 0o755); err != nil {
		return policy, fmt.Errorf("create backup dir: %w", err)
	}
	data, err := marshalJSON(policy)
	if err != nil {
		return policy, err
	}
	if err := os.WriteFile(backupPolicyPath(dataDir), data, 0o644); err != nil {
		return policy, fmt.Errorf("write backup policy: %w", err)
	}
	return policy, nil
}

// BackupSave creates a ZIP backup of the specified save in the backups directory.
// The backup filename includes the save name and a timestamp.
// Returns the backup file path on success.
func BackupSave(dataDir, saveName string) (string, error) {
	return BackupManual(dataDir, saveName)
}

// Build a private archive on the same filesystem before publication.
func writeSaveZip(dataDir, saveName string) (string, error) {
	if err := validateSaveName(saveName); err != nil {
		return "", err
	}
	savesRoot := filepath.Join(savesDir(dataDir), "Saves")
	saveDir := resolveSavePath(savesRoot, saveName)
	if saveDir == "" {
		return "", fmt.Errorf("存档路径不合法: %q", saveName)
	}
	rawSaveName := filepath.Base(saveDir)
	info, err := os.Lstat(saveDir)
	if os.IsNotExist(err) {
		return "", fmt.Errorf("存档 %q 不存在，无法备份", saveName)
	}
	if err != nil {
		return "", fmt.Errorf("检查存档 %q 失败: %w", saveName, err)
	}
	if !info.IsDir() {
		return "", fmt.Errorf("存档 %q 不是目录", saveName)
	}

	backupDir := backupsDir(dataDir)
	if err := os.MkdirAll(backupDir, 0o755); err != nil {
		return "", fmt.Errorf("创建备份目录失败: %w", err)
	}

	zf, err := os.CreateTemp(backupDir, ".backup-*.tmp")
	if err != nil {
		return "", fmt.Errorf("创建备份文件失败: %w", err)
	}
	backupPath := zf.Name()
	complete := false
	defer func() {
		if !complete {
			_ = zf.Close()
			_ = os.Remove(backupPath)
		}
	}()

	var total uint64
	w := zip.NewWriter(zf)
	err = filepath.WalkDir(saveDir, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		relPath, err := filepath.Rel(savesRoot, path)
		if err != nil {
			return err
		}
		relPath = archiveSaveRelativePath(filepath.ToSlash(relPath), rawSaveName, saveName)

		if d.IsDir() {
			_, err := w.Create(relPath + "/")
			return err
		}

		fi, err := d.Info()
		if err != nil {
			return err
		}
		if !fi.Mode().IsRegular() {
			return fmt.Errorf("无法备份非常规文件 %q", relPath)
		}
		if err := backupArchiveLimits.add(&total, uint64(fi.Size())); err != nil {
			return err
		}
		header, err := zip.FileInfoHeader(fi)
		if err != nil {
			return err
		}
		header.Name = relPath
		header.Method = zip.Deflate

		writer, err := w.CreateHeader(header)
		if err != nil {
			return err
		}
		file, err := os.Open(path)
		if err != nil {
			return err
		}
		defer func() { _ = file.Close() }()
		n, err := io.Copy(writer, io.LimitReader(file, fi.Size()+1))
		if err == nil && n != fi.Size() {
			return fmt.Errorf("备份时文件 %q 大小发生变化，请重试", relPath)
		}
		return err
	})

	if closeErr := w.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return "", fmt.Errorf("创建备份 ZIP 失败: %w", err)
	}
	if err := zf.Sync(); err != nil {
		return "", fmt.Errorf("同步备份文件失败: %w", err)
	}
	if err := zf.Close(); err != nil {
		return "", fmt.Errorf("关闭备份文件失败: %w", err)
	}
	complete = true
	return backupPath, nil
}

func archiveSaveRelativePath(relPath, rawSaveName, publicName string) string {
	parts := strings.Split(relPath, "/")
	if len(parts) == 0 || parts[0] != rawSaveName {
		return relPath
	}
	parts[0] = publicName
	if len(parts) == 2 && parts[1] == rawSaveName {
		parts[1] = publicName
	}
	return strings.Join(parts, "/")
}

// BackupManual creates an explicitly-triggered backup: admin "手动备份" clicks,
// the server page's "备份已保存进度" quick action, and the restart scheduler's
// before-shutdown backup all use this. Manual backups never occupy the
// auto game-day retention quota and are never touched by its cleanup.
func BackupManual(dataDir, saveName string) (string, error) {
	return backupSaveAsUnique(dataDir, saveName, "manual")
}

// BackupPreDelete creates a protective backup before a save is deleted.
func BackupPreDelete(dataDir, saveName string) (string, error) {
	return backupSaveAsUnique(dataDir, saveName, "predelete")
}

// BackupPreFarmhandDelete protects the whole active save immediately before a
// farmhand and its cabin are removed. Recovery is intentionally whole-save;
// Stardew has no safe single-character restore operation.
func BackupPreFarmhandDelete(dataDir, saveName string) (string, error) {
	return backupSaveAsUnique(dataDir, saveName, "prefarmhanddelete")
}

// BackupPreRuntimeUpdate is a whole-save protection point created before a
// required runtime update is allowed to stop the enabled game services.
func BackupPreRuntimeUpdate(dataDir, saveName string) (string, error) {
	return backupSaveAsUnique(dataDir, saveName, "preruntimeupdate")
}

// BackupPreRestore creates a protective backup before an existing save is
// overwritten by a restore. Restore must abort if this fails.
func BackupPreRestore(dataDir, saveName string) (string, error) {
	return backupSaveAsUnique(dataDir, saveName, "prerestore")
}

// BackupPreImport preserves the exact uploaded save before Junimo is ever
// allowed to transform it in place. These backups are operation-scoped and
// are intentionally outside automatic game-day retention.
func BackupPreImport(dataDir, saveName, operationID string) (string, string, error) {
	if !validImportOperationID(operationID) {
		return "", "", fmt.Errorf("invalid import operation id")
	}
	timestamp := time.Now().UTC().Format("20060102-150405.000000000")
	name := fmt.Sprintf("preimport_%s_%s_%s.zip", saveName, importOperationDigest(operationID), timestamp)
	path, err := backupSaveAs(dataDir, saveName, name)
	if err != nil {
		return "", "", err
	}
	hash, err := stableFileSHA256(path)
	if err != nil {
		_ = os.Remove(path)
		return "", "", fmt.Errorf("hash preimport backup: %w", err)
	}
	return path, hash, nil
}

func backupSaveAsUnique(dataDir, saveName, kindPrefix string) (string, error) {
	return backupSaveAsUniqueAt(dataDir, saveName, kindPrefix, time.Now())
}
func backupSaveAsUniqueAt(dataDir, saveName, kindPrefix string, at time.Time) (string, error) {
	timestamp := at.UTC().Format("20060102-150405.000000000")
	return backupSaveAs(dataDir, saveName, fmt.Sprintf("%s_%s_%s.zip", kindPrefix, saveName, timestamp))
}

// BackupAutoGameDay creates (or overwrites) the automatic backup point for the
// save's *current* in-game day. The target filename is deterministic from the
// game's year/season/day, so saving again on the same in-game day — including
// after restoring to an earlier day and replaying back to it — naturally
// overwrites the same file instead of accumulating duplicates.
func BackupAutoGameDay(dataDir, saveName string) (string, error) {
	if err := validateSaveName(saveName); err != nil {
		return "", err
	}
	saveDir := filepath.Join(savesDir(dataDir), "Saves", saveName)
	info := readSaveInfo(saveDir)
	if info.GameYear <= 0 || info.GameDay <= 0 {
		return "", fmt.Errorf("无法读取存档 %q 的当前游戏日期，跳过本次自动回档: %s", saveName, info.ParseError)
	}
	ordinal := gameDayOrdinal(info.GameYear, info.GameSeason, info.GameDay)
	return backupSaveAs(dataDir, saveName, fmt.Sprintf("auto_%s_%06d.zip", saveName, ordinal))
}

// PruneAutoGameDayBackups keeps only the retainGameDays most recent distinct
// in-game days of auto backups for the given save, ordered by the game-day
// ordinal encoded in the filename (never by real creation time).
func PruneAutoGameDayBackups(dataDir, saveName string, retainGameDays int) error {
	retainGameDays = normalizeBackupPolicy(BackupPolicy{RetainGameDays: retainGameDays}).RetainGameDays
	prefix := fmt.Sprintf("auto_%s_", saveName)
	entries, err := os.ReadDir(backupsDir(dataDir))
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	type autoFile struct {
		name    string
		ordinal int
	}
	var files []autoFile
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if !strings.HasPrefix(name, prefix) || !strings.HasSuffix(name, ".zip") {
			continue
		}
		ordinalStr := strings.TrimSuffix(strings.TrimPrefix(name, prefix), ".zip")
		ordinal, err := strconv.Atoi(ordinalStr)
		if err != nil {
			continue
		}
		files = append(files, autoFile{name: name, ordinal: ordinal})
	}
	sort.Slice(files, func(i, j int) bool { return files[i].ordinal > files[j].ordinal })
	for i := retainGameDays; i < len(files); i++ {
		if err := os.Remove(filepath.Join(backupsDir(dataDir), files[i].name)); err != nil {
			return err
		}
	}
	return nil
}

func backupSaveAs(dataDir, saveName, backupName string) (string, error) {
	if err := validateBackupName(backupName); err != nil {
		return "", err
	}
	tempPath, err := writeSaveZip(dataDir, saveName)
	if err != nil {
		return "", err
	}
	defer os.Remove(tempPath)
	// A protection point must pass the very same extraction, CRC, layout
	// and XML checks as a real restore before it can authorize data loss.
	auto := strings.HasPrefix(backupName, "auto_")
	if auto || strings.HasPrefix(backupName, "predelete_") || strings.HasPrefix(backupName, "prerestore_") {
		staged, err := stageRestore(dataDir, tempPath)
		if err != nil {
			return "", fmt.Errorf("备份无法恢复: %w", err)
		}
		defer staged.close()
		if staged.name != saveName {
			return "", fmt.Errorf("备份存档名不一致")
		}
		if auto {
			info := readSaveInfo(staged.extracted)
			ordinal := gameDayOrdinal(info.GameYear, info.GameSeason, info.GameDay)
			if info.GameYear <= 0 || info.GameDay <= 0 || backupName != fmt.Sprintf("auto_%s_%06d.zip", saveName, ordinal) {
				return "", fmt.Errorf("备份时游戏日期发生变化，稍后重试")
			}
		}
	}
	targetPath := filepath.Join(backupsDir(dataDir), backupName)
	if auto {
		if err := os.Rename(tempPath, targetPath); err != nil {
			return "", err
		}
		return targetPath, nil
	}
	// Keep every manual/protective restore point, even on coarse clocks.
	// Only auto game-day backups intentionally replace an existing file.
	for i := 0; i < 100; i++ {
		dest := targetPath
		if i > 0 {
			dest = fmt.Sprintf("%s-%d.zip", strings.TrimSuffix(targetPath, ".zip"), i)
		}
		if err := renameImportNoReplace(tempPath, dest); err == nil {
			return dest, nil
		} else if !errors.Is(err, os.ErrExist) {
			return "", err
		}
	}
	return "", fmt.Errorf("无法创建唯一备份，已保留全部现有备份")
}

// RunBackupMaintenance consumes pending save-events (written by the SMAPI
// control mod after the game finishes writing a save to disk) and, when the
// policy enables it, creates/overwrites that save's auto game-day backup
// point and prunes older game days beyond the configured retention.
func RunBackupMaintenance(dataDir string) (BackupMaintenanceResult, error) {
	lockValue, _ := backupMaintenanceLocks.LoadOrStore(filepath.Clean(dataDir), &sync.Mutex{})
	lock := lockValue.(*sync.Mutex)
	lock.Lock()
	defer lock.Unlock()

	policy, err := ReadBackupPolicy(dataDir)
	if err != nil {
		return BackupMaintenanceResult{}, err
	}
	result := BackupMaintenanceResult{}
	dir := saveEventsDir(dataDir)
	entries, err := os.ReadDir(dir)
	if os.IsNotExist(err) {
		return result, nil
	}
	if err != nil {
		return result, fmt.Errorf("list save events: %w", err)
	}
	var failures []error
	// Saved events contain a name and time only. Never present several
	// copies of today's bytes as distinct historical restore points.
	completed := make(map[string]bool)
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		path := filepath.Join(dir, entry.Name())
		event, err := readSaveEvent(path)
		if err == nil && policy.GameSaveBackups && !completed[event.SaveName] {
			var created string
			created, err = runAutoGameDayBackupForSave(dataDir, event.SaveName, policy.RetainGameDays)
			if err == nil {
				completed[event.SaveName] = true
				if created != "" {
					result.CreatedBackupNames = append(result.CreatedBackupNames, created)
				}
			}
		}
		if err != nil {
			failures = append(failures, deferSaveEvent(path, err))
			continue
		}
		if err := os.Remove(path); err != nil {
			failures = append(failures, fmt.Errorf("移除已处理的备份事件失败: %w", err))
			continue
		}
		result.ConsumedEvents++
	}
	return result, errors.Join(failures...)
}

// Persist a bounded retry count in the filename without changing the Control
// Mod payload. Quarantine unreadable events for inspection after three polls.
func deferSaveEvent(path string, cause error) error {
	base := strings.TrimSuffix(path, ".json")
	var next string
	switch {
	case strings.HasSuffix(base, ".retry-2"):
		failed := filepath.Join(filepath.Dir(path), "failed")
		if err := os.MkdirAll(failed, 0700); err != nil {
			return errors.Join(cause, err)
		}
		next = filepath.Join(failed, filepath.Base(path))
	case strings.HasSuffix(base, ".retry-1"):
		next = strings.TrimSuffix(base, ".retry-1") + ".retry-2.json"
	default:
		next = base + ".retry-1.json"
	}
	if err := renameImportNoReplace(path, next); err != nil {
		return errors.Join(cause, fmt.Errorf("保留备份事件失败: %w", err))
	}
	if filepath.Dir(next) != filepath.Dir(path) {
		return fmt.Errorf("备份事件连续三次处理失败，已隔离至 save-events/failed/%s: %w", filepath.Base(next), cause)
	}
	return fmt.Errorf("备份事件将在下次轮询时重试: %w", cause)
}

// RunBackupMaintenanceScheduler consumes GameLoop.Saved events independently
// from the backup-list API. A save event only records that the live save has
// finished writing; delaying consumption until an administrator opens the
// backups page lets several game days accumulate and makes every event observe
// the same newest on-disk day. Polling the tiny event directory keeps each
// day's ZIP point close to the authoritative Saved boundary.
func (d *Driver) RunBackupMaintenanceScheduler(ctx context.Context, list func(context.Context) ([]storage.Instance, error)) {
	interval := d.backupMaintenanceInterval
	if interval <= 0 {
		interval = 2 * time.Second
	}
	runOnce := func() {
		instances, err := list(ctx)
		if err != nil {
			if ctx.Err() == nil {
				d.logger.Warn("refresh backup instances failed", "error", err)
			}
			return
		}
		for _, instance := range instances {
			if instance.DriverID != DriverID || instance.DataDir == "" {
				continue
			}
			d.runtimeUpdateMu.Lock()
			// A pending new-game owner needs its save/command evidence preserved
			// byte-for-byte until an administrator explicitly resumes it. Do not
			// consume save events or create/prune backups during Panel bootstrap.
			if err := d.RejectInstanceDeletion(ctx, instance.ID); err != nil {
				d.runtimeUpdateMu.Unlock()
				continue
			}
			if err := rejectUnfinishedNewGameOwner(instance.DataDir); err != nil {
				d.runtimeUpdateMu.Unlock()
				continue
			}
			result, err := RunBackupMaintenance(instance.DataDir)
			d.runtimeUpdateMu.Unlock()
			if err != nil {
				d.logger.Warn("save backup maintenance failed", "instance", instance.ID, "error", err)
				continue
			}
			if result.ConsumedEvents > 0 {
				d.logger.Info("save backup maintenance completed", "instance", instance.ID, "consumed_events", result.ConsumedEvents, "created_backups", len(result.CreatedBackupNames))
			}
		}
	}

	runOnce()
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			runOnce()
		}
	}
}

func readSaveEvent(path string) (saveEventFile, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return saveEventFile{}, err
	}
	var event saveEventFile
	if err := json.Unmarshal(data, &event); err != nil {
		return saveEventFile{}, err
	}
	if err := validateSaveName(event.SaveName); err != nil {
		return saveEventFile{}, err
	}
	if event.Type != "" && event.Type != "saved" {
		return saveEventFile{}, fmt.Errorf("unknown save event type")
	}
	return event, nil
}

func runAutoGameDayBackupForSave(dataDir, saveName string, retainGameDays int) (string, error) {
	if err := ValidateSaveExists(dataDir, saveName); err != nil {
		return "", err
	}
	path, err := BackupAutoGameDay(dataDir, saveName)
	if err != nil {
		return "", err
	}
	name := filepath.Base(path)
	if err := PruneAutoGameDayBackups(dataDir, saveName, retainGameDays); err != nil {
		return name, err
	}
	return name, nil
}

// DeleteSaveWithBackup creates a backup before deleting the save.
// If the backup fails, the delete is aborted to prevent unrecoverable data loss.
func DeleteSaveWithBackup(dataDir, saveName string) (backupPath string, err error) {
	// Attempt backup first — failure blocks deletion.
	backupPath, backupErr := BackupPreDelete(dataDir, saveName)
	if backupErr != nil {
		return "", fmt.Errorf("备份失败，已中止删除以保护数据: %w", backupErr)
	}
	activeName := GetActiveSaveName(dataDir)
	activePublicName, _ := publicSaveName(activeName)
	wasActive := activeName != "" && (activeName == saveName || activePublicName == saveName)
	gameloaderPath := filepath.Join(savesDir(dataDir), ".smapi", "mod-data", "junimohost.server", "junimohost.gameloader.json")
	if wasActive {
		if err := os.Remove(gameloaderPath); err != nil && !os.IsNotExist(err) {
			return backupPath, fmt.Errorf("清除活动存档指针失败，已中止删除: %w", err)
		}
	}
	// Delete the save.
	if err := DeleteSave(dataDir, saveName); err != nil {
		if wasActive {
			if restoreErr := writeGameloaderPointer(dataDir, activeName); restoreErr != nil {
				return backupPath, fmt.Errorf("%w；恢复活动存档指针失败: %v", err, restoreErr)
			}
		}
		return backupPath, err
	}
	return backupPath, nil
}

// ListBackups returns all backup files in the backups directory.
func ListBackups(dataDir string) ([]BackupInfo, error) {
	backupDir := backupsDir(dataDir)
	entries, err := os.ReadDir(backupDir)
	if os.IsNotExist(err) {
		return []BackupInfo{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("读取备份目录失败: %w", err)
	}

	backups := make([]BackupInfo, 0)
	for _, e := range entries {
		if e.IsDir() || strings.HasPrefix(e.Name(), ".") || !strings.HasSuffix(e.Name(), ".zip") {
			continue
		}
		fi, err := e.Info()
		if err != nil {
			continue
		}
		saveName := parseBackupSaveName(e.Name())
		backup := BackupInfo{
			Name:      e.Name(),
			SaveName:  saveName,
			Kind:      inferBackupKind(e.Name()),
			Size:      fi.Size(),
			CreatedAt: fi.ModTime().UTC().Format(time.RFC3339),
		}
		enrichBackupInfo(filepath.Join(backupDir, e.Name()), &backup)
		backups = append(backups, backup)
	}
	return backups, nil
}

func enrichBackupInfo(backupPath string, backup *BackupInfo) {
	zr, err := zip.OpenReader(backupPath)
	if err != nil {
		backup.ParseError = "打开备份 ZIP 失败"
		return
	}
	defer func() { _ = zr.Close() }()

	if err := backupArchiveLimits.validate(zr.File); err != nil {
		backup.ParseError = err.Error()
		return
	}
	saveName, err := detectSaveFolderName(zr)
	if err != nil {
		backup.ParseError = err.Error()
		return
	}
	if saveName != "" {
		backup.SaveName = saveName
	}

	mainPath := filepath.ToSlash(filepath.Join(saveName, saveName))
	mainSize, _ := zipEntryUncompressedSize(zr.File, mainPath)
	if mainSize > 0 {
		backup.FileSizeBytes = int64(mainSize)
	}

	var xmlData []byte
	for _, candidate := range []string{
		filepath.ToSlash(filepath.Join(saveName, "SaveGameInfo")),
		filepath.ToSlash(filepath.Join(saveName, "SaveGameInfo.xml")),
		mainPath,
	} {
		data, _, ok := readZipEntry(zr.File, candidate)
		if ok && len(data) > 0 {
			xmlData = data
			break
		}
	}
	if len(xmlData) == 0 {
		backup.ParseError = "未找到 SaveGameInfo 文件"
		return
	}

	info := registry.SaveInfo{Name: saveName}
	fillSaveInfoFromXML(&info, xmlData, func() string {
		return readWhichFarmFromZipEntry(zr.File, mainPath)
	})
	backup.FarmerName = info.FarmerName
	backup.FarmName = info.FarmName
	backup.GameYear = info.GameYear
	backup.GameSeason = info.GameSeason
	backup.GameDay = info.GameDay
	backup.FarmType = info.FarmType
	backup.ParseError = info.ParseError
	if info.GameYear > 0 {
		backup.GameDayOrdinal = gameDayOrdinal(info.GameYear, info.GameSeason, info.GameDay)
	}
}

func readZipEntry(files []*zip.File, name string) ([]byte, uint64, bool) {
	name = filepath.ToSlash(name)
	for _, f := range files {
		if filepath.ToSlash(f.Name) != name {
			continue
		}
		// Listing metadata must not buffer an entire large local main file.
		if f.UncompressedSize64 > maxSingleFileBytes {
			return nil, f.UncompressedSize64, false
		}
		rc, err := f.Open()
		if err != nil {
			return nil, f.UncompressedSize64, false
		}
		defer func() { _ = rc.Close() }()
		data, err := io.ReadAll(rc)
		if err != nil {
			return nil, f.UncompressedSize64, false
		}
		return data, f.UncompressedSize64, true
	}
	return nil, 0, false
}

func zipEntryUncompressedSize(files []*zip.File, name string) (uint64, bool) {
	name = filepath.ToSlash(name)
	for _, f := range files {
		if filepath.ToSlash(f.Name) == name {
			return f.UncompressedSize64, true
		}
	}
	return 0, false
}

func readWhichFarmFromZipEntry(files []*zip.File, name string) string {
	name = filepath.ToSlash(name)
	for _, f := range files {
		if filepath.ToSlash(f.Name) != name {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return ""
		}
		defer func() { _ = rc.Close() }()
		return readWhichFarmFromReader(rc)
	}
	return ""
}

func validateBackupName(backupName string) error {
	if backupName == "" || strings.ContainsAny(backupName, "/\\:") {
		return fmt.Errorf("备份文件名不合法")
	}
	if strings.Contains(backupName, "..") {
		return fmt.Errorf("备份文件名不合法")
	}
	if !strings.HasSuffix(backupName, ".zip") {
		return fmt.Errorf("备份文件必须是 .zip")
	}
	return nil
}

// DeleteBackup permanently deletes one backup ZIP file.
func DeleteBackup(dataDir, backupName string) error {
	if err := validateBackupName(backupName); err != nil {
		return err
	}
	backupPath := filepath.Join(backupsDir(dataDir), backupName)
	info, err := os.Stat(backupPath)
	if os.IsNotExist(err) {
		return fmt.Errorf("备份文件 %q 不存在", backupName)
	}
	if err != nil {
		return fmt.Errorf("检查备份文件失败: %w", err)
	}
	if info.IsDir() {
		return fmt.Errorf("备份文件 %q 不是文件", backupName)
	}
	if err := os.Remove(backupPath); err != nil {
		return fmt.Errorf("删除备份文件失败: %w", err)
	}
	return nil
}

// parseBackupSaveName extracts the save name from a backup filename like
// "SaveName_20260627-150405.zip" → "SaveName".
func parseBackupSaveName(filename string) string {
	name := strings.TrimSuffix(filename, ".zip")
	for _, prefix := range []string{"latest_", "scheduled_"} {
		if strings.HasPrefix(name, prefix) {
			return strings.TrimPrefix(name, prefix)
		}
	}
	if strings.HasPrefix(name, "preimport_") {
		rest := strings.TrimPrefix(name, "preimport_")
		last := strings.LastIndex(rest, "_")
		if last > 0 {
			beforeTime := rest[:last]
			if digest := strings.LastIndex(beforeTime, "_"); digest > 0 && len(beforeTime[digest+1:]) == 12 {
				return beforeTime[:digest]
			}
		}
		return rest
	}
	for _, prefix := range []string{"daily_", "manual_", "auto_", "predelete_", "prefarmhanddelete_", "prerestore_", "preruntimeupdate_"} {
		if strings.HasPrefix(name, prefix) {
			rest := strings.TrimPrefix(name, prefix)
			if idx := strings.LastIndex(rest, "_"); idx > 0 {
				return rest[:idx]
			}
			return rest
		}
	}
	// Find the last underscore followed by a timestamp pattern.
	idx := strings.LastIndex(name, "_")
	if idx > 0 {
		candidate := name[idx+1:]
		// Check if it looks like a timestamp (digits and hyphens).
		if len(candidate) >= 15 && strings.ContainsAny(candidate, "0123456789-") {
			return name[:idx]
		}
	}
	return name
}

func inferBackupKind(filename string) string {
	name := strings.TrimSuffix(filename, ".zip")
	switch {
	case strings.HasPrefix(name, "auto_"):
		return "auto"
	case strings.HasPrefix(name, "preimport_"):
		return "preimport"
	case strings.HasPrefix(name, "predelete_"):
		return "predelete"
	case strings.HasPrefix(name, "prefarmhanddelete_"):
		return "prefarmhanddelete"
	case strings.HasPrefix(name, "prerestore_"):
		return "prerestore"
	case strings.HasPrefix(name, "manual_"):
		return "manual"
	// Legacy kinds: no longer produced by RunBackupMaintenance, but existing
	// files on disk are still recognized so they are not lost or misfiled.
	case strings.HasPrefix(name, "latest_"):
		return "latest"
	case strings.HasPrefix(name, "scheduled_"):
		return "scheduled"
	case strings.HasPrefix(name, "daily_"):
		return "daily"
	default:
		return "manual"
	}
}
