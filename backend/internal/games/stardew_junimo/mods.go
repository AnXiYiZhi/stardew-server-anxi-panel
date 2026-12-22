package stardew_junimo

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/registry"
	"golang.org/x/text/encoding/simplifiedchinese"
)

const (
	maxModZipBytes     = 200 * 1024 * 1024 // 200 MB compressed
	maxModUncompressed = 512 * 1024 * 1024 // 512 MB uncompressed total
	maxModSingleFile   = 64 * 1024 * 1024  // 64 MB per file
	restartRequiredKey = "modsRestartRequired"
	smapiRuntimeModID  = "__smapi_runtime"
	smapiNexusModID    = 2400
	consoleCommandsID  = "SMAPI.ConsoleCommands"
	saveBackupID       = "SMAPI.SaveBackup"
)

var smapiBundledSupportUniqueIDs = map[string]struct{}{
	strings.ToLower(consoleCommandsID): {},
	strings.ToLower(saveBackupID):      {},
}

// modsDir returns the host-side path to the mods directory.
// Mods live at: <dataDir>/.local-container/mods/
func modsDir(dataDir string) string {
	return filepath.Join(dataDir, ".local-container", "mods")
}

// disabledModsDir stores installed mods that should not be mounted into the
// current Stardew server process.
func disabledModsDir(dataDir string) string {
	return filepath.Join(dataDir, ".local-container", "mods-disabled")
}

// modManifest represents the SMAPI manifest.json structure.
type modManifest struct {
	Name              string                  `json:"Name"`
	UniqueID          string                  `json:"UniqueID"`
	Version           string                  `json:"Version"`
	Author            string                  `json:"Author"`
	Description       string                  `json:"Description"`
	MinimumApiVersion string                  `json:"MinimumApiVersion,omitempty"`
	UpdateKeys        []string                `json:"UpdateKeys,omitempty"`
	Dependencies      []modManifestDependency `json:"Dependencies,omitempty"`
	ContentPackFor    *modManifestDependency  `json:"ContentPackFor,omitempty"`
}

type modManifestDependency struct {
	UniqueID       string `json:"UniqueID"`
	MinimumVersion string `json:"MinimumVersion,omitempty"`
	IsRequired     *bool  `json:"IsRequired,omitempty"`
}

// UnmarshalJSON accepts the string array required by SMAPI and also tolerates
// numeric UpdateKeys produced by a few Windows-side community mods. Numeric
// values are preserved as decimal strings for display; they are not treated as
// Nexus IDs unless the normal "Nexus:<id>" prefix is present.
func (m *modManifest) UnmarshalJSON(data []byte) error {
	type plainModManifest modManifest
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return err
	}
	var rawUpdateKeys json.RawMessage
	for key, raw := range fields {
		if !strings.EqualFold(key, "UpdateKeys") {
			continue
		}
		if len(rawUpdateKeys) != 0 {
			return fmt.Errorf("manifest contains duplicate UpdateKeys fields")
		}
		rawUpdateKeys = raw
		delete(fields, key)
	}
	withoutUpdateKeys, err := json.Marshal(fields)
	if err != nil {
		return err
	}
	var plain plainModManifest
	if err := json.Unmarshal(withoutUpdateKeys, &plain); err != nil {
		return err
	}
	*m = modManifest(plain)
	if len(rawUpdateKeys) == 0 || bytes.Equal(bytes.TrimSpace(rawUpdateKeys), []byte("null")) {
		return nil
	}
	var values []json.RawMessage
	if err := json.Unmarshal(rawUpdateKeys, &values); err != nil {
		return fmt.Errorf("UpdateKeys must be an array: %w", err)
	}
	for _, raw := range values {
		var text string
		if err := json.Unmarshal(raw, &text); err == nil {
			m.UpdateKeys = append(m.UpdateKeys, text)
			continue
		}
		var number json.Number
		decoder := json.NewDecoder(bytes.NewReader(raw))
		decoder.UseNumber()
		if err := decoder.Decode(&number); err == nil {
			if _, err := strconv.ParseFloat(number.String(), 64); err == nil {
				m.UpdateKeys = append(m.UpdateKeys, number.String())
				continue
			}
		}
		return fmt.Errorf("UpdateKeys entries must be strings or numbers")
	}
	return nil
}

// parseNexusModIDFromUpdateKeys scans a SMAPI manifest's UpdateKeys for a
// "Nexus:<id>" entry (case-insensitive site name) and returns the numeric
// mod ID. Returns 0, false if none is present or parseable.
func parseNexusModIDFromUpdateKeys(updateKeys []string) (int, bool) {
	for _, key := range updateKeys {
		parts := strings.SplitN(key, ":", 2)
		if len(parts) != 2 || !strings.EqualFold(strings.TrimSpace(parts[0]), "Nexus") {
			continue
		}
		idPart := strings.TrimSpace(parts[1])
		// Some UpdateKeys append a sub-key after the id, e.g. "Nexus:123:abc".
		if i := strings.IndexByte(idPart, ':'); i >= 0 {
			idPart = idPart[:i]
		}
		id, err := strconv.Atoi(idPart)
		if err != nil || id <= 0 {
			continue
		}
		return id, true
	}
	return 0, false
}

// ListMods scans the mods root directory for subdirectories, reads each manifest.json,
// and returns a list of ModInfo. Directories without a manifest are included with ParseError.
func ListMods(dataDir string) ([]registry.ModInfo, error) {
	mods, err := listModsFromRoot(modsDir(dataDir), true, true)
	if err != nil {
		return nil, err
	}
	mods = applyModInstallTimes(dataDir, mods)
	return applyModDependencyStatus(mods), nil
}

// ListModsWithState returns active and disabled mods in one list. When
// saveName is set, persisted per-save enable settings are overlaid on the
// physical directory state for display.
func ListModsWithState(dataDir, saveName string) ([]registry.ModInfo, error) {
	mods, err := listPhysicalMods(dataDir)
	if err != nil {
		return nil, err
	}
	mods = applyModInstallTimes(dataDir, mods)
	mods = ApplyModEnableProfile(dataDir, saveName, mods)
	return applyModDependencyStatus(mods), nil
}

func listPhysicalMods(dataDir string) ([]registry.ModInfo, error) {
	active, err := listModsFromRoot(modsDir(dataDir), true, true)
	if err != nil {
		return nil, err
	}
	disabled, err := listModsFromRoot(disabledModsDir(dataDir), false, false)
	if err != nil {
		return nil, err
	}
	seen := map[string]struct{}{}
	mods := make([]registry.ModInfo, 0, len(active)+len(disabled))
	for _, mod := range active {
		mods = append(mods, mod)
		if mod.FolderName != "" {
			seen[mod.FolderName] = struct{}{}
		}
	}
	for _, mod := range disabled {
		if _, ok := seen[mod.FolderName]; ok {
			continue
		}
		mods = append(mods, mod)
	}
	return mods, nil
}

func listModsFromRoot(root string, enabled bool, includeSMAPIRuntime bool) ([]registry.ModInfo, error) {
	entries, err := os.ReadDir(root)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read mods dir: %w", err)
	}

	mods := make([]registry.ModInfo, 0, len(entries)+1)
	if includeSMAPIRuntime && hasControlModDir(entries) {
		mods = append(mods, smapiRuntimeModInfo())
	}
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		folderName := e.Name()
		if isRuntimeSupportModFolder(folderName) {
			continue
		}
		mod := readModInfo(filepath.Join(root, folderName), folderName)
		mod.Enabled = enabled
		mod.CanToggle = !mod.BuiltIn
		if mod.BuiltIn {
			mod.EnableNote = "内置组件不可禁用"
		}
		mods = append(mods, mod)
	}
	return mods, nil
}

func isRuntimeSupportModFolder(folderName string) bool {
	return strings.EqualFold(folderName, "smapi")
}

func hasControlModDir(entries []os.DirEntry) bool {
	for _, e := range entries {
		if e.IsDir() && e.Name() == controlModFolderName {
			return true
		}
	}
	return false
}

func smapiRuntimeModInfo() registry.ModInfo {
	return registry.ModInfo{
		ID:          smapiRuntimeModID,
		UniqueID:    "Pathoschild.SMAPI",
		Name:        "SMAPI",
		Author:      "Pathoschild",
		Description: "The mod loader for Stardew Valley.",
		FolderName:  "SMAPI",
		Enabled:     true,
		CanToggle:   false,
		EnableNote:  "SMAPI runtime cannot be disabled",
		SyncKind:    registry.ModSyncKindClientRequired,
		SyncNote:    "SMAPI is listed for player awareness but is not packaged as a normal mod.",
		BuiltIn:     true,
		UpdateKeys:  []string{"Nexus:2400"},
		NexusModID:  smapiNexusModID,
		NexusURL:    nexusModURL(smapiNexusModID),
	}
}

// readModInfo reads a single mod directory and parses its manifest.json.
func readModInfo(modPath, folderName string) registry.ModInfo {
	info := registry.ModInfo{
		ID:         folderName,
		FolderName: folderName,
		Enabled:    true,
		CanToggle:  true,
	}

	manifestPath := filepath.Join(modPath, "manifest.json")
	data, err := os.ReadFile(manifestPath)
	if err != nil {
		info.ParseError = "缺少 manifest.json"
		return info
	}

	var m modManifest
	if err := decodeModManifest(data, &m); err != nil {
		info.ParseError = "manifest.json 解析失败: " + err.Error()
		return info
	}

	info.UniqueID = strings.TrimSpace(m.UniqueID)
	info.Name = m.Name
	info.Version = m.Version
	info.Author = m.Author
	info.Description = m.Description
	info.UpdateKeys = m.UpdateKeys
	info.Dependencies = manifestDependencies(m)
	if m.ContentPackFor != nil {
		info.IsContentPack = true
		info.ContentPackFor = strings.TrimSpace(m.ContentPackFor.UniqueID)
	}
	if nexusID, ok := parseNexusModIDFromUpdateKeys(m.UpdateKeys); ok {
		info.NexusModID = nexusID
	}

	if info.UniqueID == "" {
		info.ParseError = "manifest.json 缺少 UniqueID"
	}
	if info.Name == "" {
		info.ParseError = "manifest.json 缺少 Name"
	}

	if isControlModInfo(info) {
		info.BuiltIn = true
		info.CanToggle = false
		info.EnableNote = "Built-in component cannot be disabled"
		info.SyncKind = registry.ModSyncKindServerOnly
		info.SyncNote = "Built-in server control mod; excluded from player sync packs."
	}
	if isJunimoServerModInfo(info) {
		info.BuiltIn = true
		info.CanToggle = false
		info.EnableNote = "JunimoServer official component cannot be disabled"
		info.SyncKind = registry.ModSyncKindServerOnly
		info.SyncNote = "Official JunimoServer component; required for server API, invite codes, and VNC rendering."
	}

	return info
}

func decodeModManifest(data []byte, manifest *modManifest) error {
	data = bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})
	if err := json.Unmarshal(data, manifest); err == nil {
		return nil
	}

	normalized := normalizeManifestJSON(data)
	if bytes.Equal(normalized, data) {
		return json.Unmarshal(data, manifest)
	}
	return json.Unmarshal(normalized, manifest)
}

func normalizeManifestJSON(data []byte) []byte {
	return stripJSONTrailingCommas(stripJSONComments(data))
}

func stripJSONComments(data []byte) []byte {
	var out bytes.Buffer
	out.Grow(len(data))
	inString := false
	escaped := false

	for i := 0; i < len(data); i++ {
		c := data[i]
		if inString {
			out.WriteByte(c)
			if escaped {
				escaped = false
				continue
			}
			if c == '\\' {
				escaped = true
				continue
			}
			if c == '"' {
				inString = false
			}
			continue
		}

		if c == '"' {
			inString = true
			out.WriteByte(c)
			continue
		}
		if c == '/' && i+1 < len(data) {
			next := data[i+1]
			if next == '/' {
				i += 2
				for i < len(data) && data[i] != '\n' && data[i] != '\r' {
					i++
				}
				if i < len(data) {
					out.WriteByte(data[i])
				}
				continue
			}
			if next == '*' {
				i += 2
				for i+1 < len(data) && !(data[i] == '*' && data[i+1] == '/') {
					if data[i] == '\n' || data[i] == '\r' {
						out.WriteByte(data[i])
					}
					i++
				}
				if i+1 < len(data) {
					i++
				}
				continue
			}
		}
		out.WriteByte(c)
	}
	return out.Bytes()
}

func stripJSONTrailingCommas(data []byte) []byte {
	var out bytes.Buffer
	out.Grow(len(data))
	inString := false
	escaped := false

	for i := 0; i < len(data); i++ {
		c := data[i]
		if inString {
			out.WriteByte(c)
			if escaped {
				escaped = false
				continue
			}
			if c == '\\' {
				escaped = true
				continue
			}
			if c == '"' {
				inString = false
			}
			continue
		}

		if c == '"' {
			inString = true
			out.WriteByte(c)
			continue
		}
		if c == ',' {
			j := i + 1
			for j < len(data) && (data[j] == ' ' || data[j] == '\t' || data[j] == '\r' || data[j] == '\n') {
				j++
			}
			if j < len(data) && (data[j] == '}' || data[j] == ']') {
				continue
			}
		}
		out.WriteByte(c)
	}
	return out.Bytes()
}

func manifestDependencies(m modManifest) []registry.ModDependency {
	deps := make([]registry.ModDependency, 0, len(m.Dependencies)+1)
	seen := map[string]int{}
	add := func(dep modManifestDependency, requiredDefault bool) {
		uniqueID := strings.TrimSpace(dep.UniqueID)
		if uniqueID == "" {
			return
		}
		required := requiredDefault
		if dep.IsRequired != nil {
			required = *dep.IsRequired
		}
		key := normalizeModUniqueID(uniqueID)
		if existing, ok := seen[key]; ok {
			// ContentPackFor is added first and is always required. If another
			// duplicate declaration is stricter, retain the stricter semantics.
			if required && !deps[existing].Required {
				deps[existing].Required = true
			}
			if deps[existing].MinimumVersion == "" && strings.TrimSpace(dep.MinimumVersion) != "" {
				deps[existing].MinimumVersion = strings.TrimSpace(dep.MinimumVersion)
			}
			return
		}
		deps = append(deps, registry.ModDependency{
			UniqueID:       uniqueID,
			MinimumVersion: strings.TrimSpace(dep.MinimumVersion),
			Required:       required,
		})
		seen[key] = len(deps) - 1
	}
	if m.ContentPackFor != nil {
		contentPackFor := *m.ContentPackFor
		contentPackFor.IsRequired = nil
		add(contentPackFor, true)
	}
	for _, dep := range m.Dependencies {
		add(dep, true)
	}
	return deps
}

// FindModByUniqueID searches the mods directory for a mod with the given UniqueID.
// Returns the folder name if found, or empty string if not found.
func FindModByUniqueID(dataDir, uniqueID string) (string, error) {
	mods, err := listPhysicalMods(dataDir)
	if err != nil {
		return "", err
	}
	key := normalizeModUniqueID(uniqueID)
	if key == "" {
		return "", nil
	}
	for _, m := range mods {
		if m.BuiltIn {
			continue
		}
		if normalizeModUniqueID(m.UniqueID) == key {
			return m.FolderName, nil
		}
	}
	return "", nil
}

// ValidateModName rejects dangerous mod folder names.
func ValidateModName(name string) error {
	if name == "" {
		return fmt.Errorf("mod 名称不能为空")
	}
	if name == "." || name == ".." {
		return fmt.Errorf("mod 名称不能是 %q", name)
	}
	if strings.ContainsAny(name, `/\`) {
		return fmt.Errorf("mod name cannot contain path separators")
	}
	if filepath.IsAbs(name) {
		return fmt.Errorf("mod name cannot be an absolute path")
	}
	return nil
}

type uploadModZipOptions struct {
	inferNexusPackageOrigin bool
	allowAlreadyInstalled   bool
	replaceUniqueID         string
	expectedVersion         string
	stats                   *ModZipImportStats
}

// ModZipImportStats distinguishes all valid manifests found in an aggregate
// ZIP from folders actually installed. SMAPI bundles Console Commands and Save
// Backup in the server runtime; user copies of those IDs must not be mounted a
// second time.
type ModZipImportStats struct {
	DiscoveredCount     int
	SkippedBuiltInNames []string
}

// ModZipImportResult is the detailed manual-upload result used by the web API.
type ModZipImportResult struct {
	Mods  []registry.ModInfo
	Stats ModZipImportStats
}

// UploadModZip validates a mod ZIP upload and extracts it to the mods directory.
// Returns the list of imported mod folder names.
func UploadModZip(dataDir, zipPath string) ([]registry.ModInfo, error) {
	return uploadModZip(dataDir, zipPath, uploadModZipOptions{inferNexusPackageOrigin: true})
}

// UploadModZipDetailed imports a ZIP and also reports runtime-bundled support
// mods which were intentionally skipped.
func UploadModZipDetailed(dataDir, zipPath string) (ModZipImportResult, error) {
	stats := ModZipImportStats{}
	mods, err := uploadModZip(dataDir, zipPath, uploadModZipOptions{
		inferNexusPackageOrigin: true,
		stats:                   &stats,
	})
	return ModZipImportResult{Mods: mods, Stats: stats}, err
}

func uploadModZip(dataDir, zipPath string, opts uploadModZipOptions) ([]registry.ModInfo, error) {
	lock := modProfileLockFor(dataDir)
	lock.Lock()
	defer lock.Unlock()

	stat, err := os.Stat(zipPath)
	if err != nil {
		return nil, fmt.Errorf("stat upload: %w", err)
	}
	if stat.Size() > maxModZipBytes {
		return nil, fmt.Errorf("压缩包超过 %d MB 限制", maxModZipBytes/1024/1024)
	}

	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return nil, fmt.Errorf("打开 ZIP 失败: %w", err)
	}
	defer func() { _ = zr.Close() }()
	if err := normalizeModZipEntryNames(zr); err != nil {
		return nil, err
	}

	// Security checks.
	if err := validateModZip(zr); err != nil {
		return nil, err
	}

	// Detect mod structure.
	modDirs, err := detectModDirs(zr)
	if err != nil {
		return nil, err
	}
	if opts.stats != nil {
		opts.stats.DiscoveredCount = len(modDirs)
	}

	// Validate each top dir has a manifest. Updates keep the current physical
	// enabled/disabled root and only replace one exact SMAPI UniqueID.
	root := modsDir(dataDir)
	var replaceTarget registry.ModInfo
	if opts.replaceUniqueID != "" {
		physicalMods, err := listPhysicalMods(dataDir)
		if err != nil {
			return nil, fmt.Errorf("读取已安装 Mod 失败: %w", err)
		}
		physicalMods = ApplyNexusMetadataToMods(dataDir, physicalMods)
		for _, mod := range physicalMods {
			if !mod.BuiltIn && normalizeModUniqueID(mod.UniqueID) == normalizeModUniqueID(opts.replaceUniqueID) {
				replaceTarget = mod
				break
			}
		}
		if replaceTarget.UniqueID == "" {
			return nil, fmt.Errorf("要更新的 Mod UniqueID %q 不存在", opts.replaceUniqueID)
		}
		if replaceTarget.PackageKey != "" {
			members := 0
			for _, mod := range physicalMods {
				if mod.PackageKey == replaceTarget.PackageKey {
					members++
				}
			}
			if members > 1 {
				return nil, fmt.Errorf("Mod %q 属于包含 %d 个 Mod 的安装包，暂不支持一键更新，请手动更新整个包", replaceTarget.Name, members)
			}
		}
		if !replaceTarget.Enabled {
			root = disabledModsDir(dataDir)
		}
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		return nil, fmt.Errorf("create mods dir: %w", err)
	}

	// Check folder names before extracting.
	seenFolderNames := map[string]struct{}{}
	for _, dir := range modDirs {
		if err := ValidateModName(dir.FolderName); err != nil {
			return nil, fmt.Errorf("mod 目录名不合法: %w", err)
		}
		if _, dup := seenFolderNames[dir.FolderName]; dup {
			return nil, fmt.Errorf("ZIP 内 Mod 目录 %q 重复", dir.FolderName)
		}
		seenFolderNames[dir.FolderName] = struct{}{}
	}

	// Extract to temp dir first, then validate, then move atomically.
	td, err := os.MkdirTemp("", "stardew-mod-upload-*")
	if err != nil {
		return nil, fmt.Errorf("创建临时目录: %w", err)
	}
	defer func() { _ = os.RemoveAll(td) }()

	if err := extractModZip(zr, td); err != nil {
		return nil, err
	}

	// ── Pre-validation: check ALL mods before moving any ──
	type modCandidate struct {
		sourcePath  string
		folderName  string
		packageName string
		info        registry.ModInfo
	}
	candidates := make([]modCandidate, 0, len(modDirs))
	seenUniqueIDs := map[string]string{} // uniqueID -> folderName (within this ZIP)

	for _, dir := range modDirs {
		modPath := filepath.Join(td, filepath.FromSlash(dir.SourcePath))
		if err := canonicalizeModRootFileNames(modPath); err != nil {
			return nil, fmt.Errorf("mod %q 入口文件不兼容 Linux: %w", dir.FolderName, err)
		}
		info := readModInfo(modPath, dir.FolderName)
		if info.ParseError != "" {
			return nil, fmt.Errorf("mod %q 不是合法的 SMAPI Mod: %s", dir.FolderName, info.ParseError)
		}
		if isSMAPIBundledSupportMod(info) {
			if opts.stats != nil {
				opts.stats.SkippedBuiltInNames = append(opts.stats.SkippedBuiltInNames, info.Name)
			}
			continue
		}

		// Check for duplicate UniqueID within this ZIP.
		key := normalizeModUniqueID(info.UniqueID)
		if prev, dup := seenUniqueIDs[key]; dup {
			return nil, fmt.Errorf("ZIP contains duplicate UniqueID %q in %q and %q", info.UniqueID, prev, dir.FolderName)
		}
		seenUniqueIDs[key] = dir.FolderName

		if opts.replaceUniqueID != "" && key != normalizeModUniqueID(opts.replaceUniqueID) {
			return nil, fmt.Errorf("更新包包含非目标 Mod %q（UniqueID %q），只允许替换 %q", info.Name, info.UniqueID, opts.replaceUniqueID)
		}

		// Check for duplicate UniqueID against already-installed mods.
		existing, err := FindModByUniqueID(dataDir, info.UniqueID)
		if err != nil {
			return nil, fmt.Errorf("检查已有 Mod 失败: %w", err)
		}
		if existing != "" {
			if opts.replaceUniqueID == "" && opts.allowAlreadyInstalled {
				continue
			}
			if opts.replaceUniqueID == "" {
				return nil, fmt.Errorf("UniqueID %q 已存在于 Mod %q 中 (mod_exists)", info.UniqueID, existing)
			}
		}

		// The panel addresses mods by folder in both roots. A collision in the
		// other root would hide one mod and make rollback ambiguous.
		occupied, err := physicalModRoot(dataDir, dir.FolderName)
		if err != nil {
			return nil, err
		}
		if occupied != "" && (opts.replaceUniqueID == "" || occupied != root || dir.FolderName != replaceTarget.FolderName) {
			return nil, fmt.Errorf("mod folder %q already exists", dir.FolderName)
		}

		candidates = append(candidates, modCandidate{
			sourcePath:  filepath.FromSlash(dir.SourcePath),
			folderName:  dir.FolderName,
			packageName: dir.PackageName,
			info:        info,
		})
	}
	if opts.replaceUniqueID != "" {
		if len(candidates) != 1 {
			return nil, fmt.Errorf("更新包必须且只能包含目标 Mod %q，实际找到 %d 个", opts.replaceUniqueID, len(candidates))
		}
		candidate := candidates[0]
		if opts.expectedVersion != "" && !strings.EqualFold(normalizeRuntimeModVersion(candidate.info.Version), normalizeRuntimeModVersion(opts.expectedVersion)) {
			return nil, &RemoteModVersionMismatchError{Expected: opts.expectedVersion, Actual: []string{candidate.info.Version}}
		}
		physicalRoot, err := physicalModRoot(dataDir, replaceTarget.FolderName)
		if err != nil {
			return nil, err
		}
		if physicalRoot != root {
			return nil, fmt.Errorf("原 Mod 所在目录已变化，已中止更新")
		}
		oldPath := filepath.Join(root, replaceTarget.FolderName)
		newPath := filepath.Join(root, candidate.folderName)
		stagedPath := filepath.Join(td, candidate.sourcePath)
		oldConfigPath := filepath.Join(oldPath, "config.json")
		newConfigPath := filepath.Join(stagedPath, "config.json")
		if _, oldConfigErr := os.Stat(oldConfigPath); oldConfigErr == nil {
			if err := copyFile(oldConfigPath, newConfigPath); err != nil {
				return nil, fmt.Errorf("保留旧 Mod 配置失败: %w", err)
			}
		} else if !os.IsNotExist(oldConfigErr) {
			return nil, fmt.Errorf("无法核对旧 Mod 配置: %w", oldConfigErr)
		}
		var installed []registry.ModInfo
		err = publishModUpdate(oldPath, newPath, stagedPath, replaceTarget.UniqueID, func() error {
			updated := readModInfo(newPath, candidate.folderName)
			var writeErr error
			installed, writeErr = recordModInstallTimes(dataDir, []registry.ModInfo{updated}, time.Now())
			return writeErr
		})
		if err != nil {
			return nil, err
		}
		if candidate.folderName != replaceTarget.FolderName {
			_ = deleteModInstallTimes(dataDir, []string{replaceTarget.FolderName})
		}
		return installed, nil
	}
	packageMembers := map[string][]registry.ModInfo{}
	for _, candidate := range candidates {
		packageMembers[candidate.packageName] = append(packageMembers[candidate.packageName], candidate.info)
	}
	packageKeys := map[string]string{}
	for packageName, members := range packageMembers {
		if len(members) > 1 {
			packageKeys[packageName] = modPackageKey(members)
		}
	}

	// -- All checks passed -- move all mods with rollback on failure --
	var imported []registry.ModInfo
	var moved []string // tracks successfully moved dest dirs for rollback

	for _, c := range candidates {
		src := filepath.Join(td, c.sourcePath)
		dest := filepath.Join(root, c.folderName)
		if err := os.Rename(src, dest); err != nil {
			// Cross-filesystem fallback.
			if err := copyDir(src, dest); err != nil {
				_ = os.RemoveAll(dest)
				// Rollback: remove all previously moved directories.
				for _, d := range moved {
					_ = os.RemoveAll(d)
				}
				return nil, fmt.Errorf("导入 Mod %q 失败: %w", c.folderName, err)
			}
		}
		moved = append(moved, dest)
		finalInfo := readModInfo(dest, c.folderName)
		finalInfo.PackageKey = packageKeys[c.packageName]
		if finalInfo.PackageKey != "" {
			finalInfo.PackageName = c.packageName
		}
		imported = append(imported, finalInfo)
	}
	installed, err := recordModInstallTimes(dataDir, imported, time.Now())
	if err != nil {
		for _, dest := range moved {
			_ = os.RemoveAll(dest)
		}
		return nil, fmt.Errorf("持久化 Mod 安装时间失败，本次导入已回滚: %w", err)
	}
	imported = installed

	if opts.inferNexusPackageOrigin {
		groups := map[string][]registry.ModInfo{}
		for _, mod := range imported {
			key := mod.PackageKey
			if key == "" {
				key = "single:" + mod.FolderName
			}
			groups[key] = append(groups[key], mod)
		}
		if err := SaveInferredNexusPackageOrigins(dataDir, groups); err == nil {
			imported = ApplyNexusMetadataToMods(dataDir, imported)
		}
	}

	return imported, nil
}

func isSMAPIBundledSupportMod(mod registry.ModInfo) bool {
	_, ok := smapiBundledSupportUniqueIDs[normalizeModUniqueID(mod.UniqueID)]
	return ok
}

// QuarantineSMAPIBundledDuplicates moves legacy top-level copies of SMAPI's
// Console Commands and Save Backup out of the mounted Mods root when the same
// UniqueID is already supplied under the managed smapi runtime directory. The
// files are preserved for manual recovery; a failed move rolls back the whole
// batch.
func QuarantineSMAPIBundledDuplicates(dataDir string) ([]string, error) {
	lock := modProfileLockFor(dataDir)
	lock.Lock()
	defer lock.Unlock()

	root := modsDir(dataDir)
	runtimeRoot := filepath.Join(root, "smapi")
	runtimeEntries, err := os.ReadDir(runtimeRoot)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read managed SMAPI support directory: %w", err)
	}
	runtimeIDs := map[string]struct{}{}
	for _, entry := range runtimeEntries {
		if !entry.IsDir() {
			continue
		}
		info := readModInfo(filepath.Join(runtimeRoot, entry.Name()), entry.Name())
		if info.ParseError == "" && isSMAPIBundledSupportMod(info) {
			runtimeIDs[normalizeModUniqueID(info.UniqueID)] = struct{}{}
		}
	}
	if len(runtimeIDs) == 0 {
		return nil, nil
	}

	entries, err := os.ReadDir(root)
	if err != nil {
		return nil, fmt.Errorf("read mods directory for SMAPI duplicate repair: %w", err)
	}
	type duplicate struct {
		folder string
		source string
	}
	duplicates := make([]duplicate, 0, 2)
	for _, entry := range entries {
		if !entry.IsDir() || isRuntimeSupportModFolder(entry.Name()) {
			continue
		}
		info := readModInfo(filepath.Join(root, entry.Name()), entry.Name())
		id := normalizeModUniqueID(info.UniqueID)
		if info.ParseError != "" || !isSMAPIBundledSupportMod(info) {
			continue
		}
		if _, managed := runtimeIDs[id]; !managed {
			continue
		}
		duplicates = append(duplicates, duplicate{folder: entry.Name(), source: filepath.Join(root, entry.Name())})
	}
	if len(duplicates) == 0 {
		return nil, nil
	}

	quarantineRoot := filepath.Join(dataDir, ".local-container", "mod-quarantine", "smapi-bundled-duplicates", time.Now().UTC().Format("20060102T150405.000000000Z"))
	if err := os.MkdirAll(quarantineRoot, 0o700); err != nil {
		return nil, fmt.Errorf("create SMAPI duplicate quarantine: %w", err)
	}
	type movedDuplicate struct{ source, target string }
	moved := make([]movedDuplicate, 0, len(duplicates))
	rollback := func() error {
		var failures []string
		for i := len(moved) - 1; i >= 0; i-- {
			if err := os.Rename(moved[i].target, moved[i].source); err != nil {
				failures = append(failures, err.Error())
			}
		}
		if len(failures) > 0 {
			return fmt.Errorf("rollback SMAPI duplicate quarantine: %s", strings.Join(failures, "; "))
		}
		return nil
	}

	folders := make([]string, 0, len(duplicates))
	for _, item := range duplicates {
		target := filepath.Join(quarantineRoot, item.folder)
		if err := os.Rename(item.source, target); err != nil {
			rollbackErr := rollback()
			if rollbackErr != nil {
				return nil, fmt.Errorf("quarantine SMAPI duplicate %q: %w; %v", item.folder, err, rollbackErr)
			}
			return nil, fmt.Errorf("quarantine SMAPI duplicate %q: %w", item.folder, err)
		}
		moved = append(moved, movedDuplicate{source: item.source, target: target})
		folders = append(folders, item.folder)
	}
	return folders, nil
}

// normalizeModZipEntryNames decodes legacy Windows ZIP names before security
// validation and extraction. Windows Explorer and several Chinese archivers
// write GBK/GB18030 bytes without the UTF-8 flag; archive/zip intentionally
// leaves those bytes untouched in File.Name.
func normalizeModZipEntryNames(zr *zip.ReadCloser) error {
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

// validateModZip performs security checks on the ZIP entries.
func validateModZip(zr *zip.ReadCloser) error {
	var totalUncompressed uint64
	for _, f := range zr.File {
		if f.FileInfo().Mode()&fs.ModeSymlink != 0 {
			return fmt.Errorf("ZIP contains symbolic links")
		}
		name := filepath.ToSlash(f.Name)
		if filepath.IsAbs(name) || strings.HasPrefix(name, "/") {
			return fmt.Errorf("ZIP 包含绝对路径 %q", f.Name)
		}
		// Trim trailing "/" for directory entries.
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
		totalUncompressed += f.UncompressedSize64
		if f.UncompressedSize64 > maxModSingleFile {
			return fmt.Errorf("ZIP 内单个文件超过 %d MB", maxModSingleFile/1024/1024)
		}
		if totalUncompressed > maxModUncompressed {
			return fmt.Errorf("ZIP 解压总大小超过 %d MB", maxModUncompressed/1024/1024)
		}
	}
	return nil
}

type modZipDir struct {
	SourcePath  string
	FolderName  string
	PackageName string
}

// detectModDirs finds every importable SMAPI mod directory in the ZIP.
// Besides normal single-mod/Nexus archives, users commonly zip an already
// extracted Mods directory whose category/wrapper folders can be several
// levels deep. Every directory containing a manifest is therefore discovered
// recursively and flattened into the server Mods root. No discovered manifest
// may be silently skipped.
func detectModDirs(zr *zip.ReadCloser) ([]modZipDir, error) {
	manifestDirs := map[string]string{} // case-folded source dir -> original source dir

	for _, f := range zr.File {
		if f.FileInfo().IsDir() {
			continue
		}
		name := strings.TrimSuffix(filepath.ToSlash(f.Name), "/")
		if name == "" {
			continue
		}
		parts := strings.Split(name, "/")
		if len(parts) < 2 || parts[0] == "" || !strings.EqualFold(parts[len(parts)-1], "manifest.json") {
			continue
		}
		sourceDir := strings.Join(parts[:len(parts)-1], "/")
		key := strings.ToLower(sourceDir)
		if previous, exists := manifestDirs[key]; exists {
			return nil, fmt.Errorf("ZIP 目录 %q 包含多个大小写不同的 manifest.json", previous)
		}
		manifestDirs[key] = sourceDir
	}

	if len(manifestDirs) == 0 && isLikelyXNBReplacementZip(zr) {
		return nil, fmt.Errorf("这是 XNB 替换包，不是 SMAPI Mod，不能放入服务器 Mods 目录；请使用带 manifest.json 的 SMAPI 或 Content Patcher 版本")
	}
	if len(manifestDirs) == 0 {
		return nil, fmt.Errorf("ZIP 中没有找到 SMAPI manifest.json")
	}

	sourceDirs := make([]string, 0, len(manifestDirs))
	for _, sourceDir := range manifestDirs {
		sourceDirs = append(sourceDirs, sourceDir)
	}
	sort.Strings(sourceDirs)

	// A manifest-bearing mod containing another manifest-bearing mod is
	// ambiguous to flatten: moving the parent would also move the child. Reject
	// the whole archive instead of importing a partial or duplicated package.
	for i, parent := range sourceDirs {
		parentPrefix := strings.ToLower(parent) + "/"
		for _, child := range sourceDirs[i+1:] {
			if strings.HasPrefix(strings.ToLower(child), parentPrefix) {
				return nil, fmt.Errorf("ZIP 中 Mod 目录 %q 内部又包含 Mod %q，无法安全扁平化安装", parent, child)
			}
		}
	}

	dirs := make([]modZipDir, 0, len(sourceDirs))
	topLevels := map[string]struct{}{}
	for _, sourceDir := range sourceDirs {
		topLevels[strings.Split(sourceDir, "/")[0]] = struct{}{}
	}
	singleTop := ""
	if len(topLevels) == 1 {
		for top := range topLevels {
			singleTop = top
		}
	}
	for _, sourceDir := range sourceDirs {
		parts := strings.Split(sourceDir, "/")
		packageName := parts[0]
		switch {
		case singleTop != "" && isModsCollectionRoot(singleTop) && len(parts) > 1:
			packageName = parts[1]
		case singleTop != "":
			// A conventional Nexus ZIP often has one wrapper directory which
			// contains several companion folders. Keep those together.
			packageName = singleTop
		}
		dirs = append(dirs, modZipDir{SourcePath: sourceDir, FolderName: path.Base(sourceDir), PackageName: packageName})
	}
	return dirs, nil
}

func isModsCollectionRoot(name string) bool {
	normalized := strings.ToLower(strings.TrimSpace(name))
	normalized = strings.NewReplacer(" ", "", "_", "", "-", "", "(", "", ")", "").Replace(normalized)
	if !strings.HasPrefix(normalized, "mods") {
		return false
	}
	for _, r := range strings.TrimPrefix(normalized, "mods") {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func modPackageKey(mods []registry.ModInfo) string {
	identities := make([]string, 0, len(mods))
	for _, mod := range mods {
		identity := normalizeModUniqueID(mod.UniqueID)
		if identity == "" {
			identity = strings.ToLower(strings.TrimSpace(mod.FolderName))
		}
		identities = append(identities, identity)
	}
	sort.Strings(identities)
	sum := sha256.Sum256([]byte(strings.Join(identities, "\n")))
	return fmt.Sprintf("pkg:%x", sum[:12])
}

func isLikelyXNBReplacementZip(zr *zip.ReadCloser) bool {
	hasXNB := false
	hasGameContentPath := false
	for _, f := range zr.File {
		if f.FileInfo().IsDir() {
			continue
		}
		name := strings.ToLower(filepath.ToSlash(f.Name))
		if pathBaseEqual(name, "manifest.json") {
			return false
		}
		if strings.HasSuffix(name, ".xnb") {
			hasXNB = true
		}
		if strings.Contains(name, "/characters/") ||
			strings.Contains(name, "/portraits/") ||
			strings.Contains(name, "/content/") ||
			strings.Contains(name, "/maps/") ||
			strings.Contains(name, "/tilesheets/") {
			hasGameContentPath = true
		}
	}
	return hasXNB && hasGameContentPath
}

func pathBaseEqual(name, want string) bool {
	parts := strings.Split(strings.TrimSuffix(filepath.ToSlash(name), "/"), "/")
	return len(parts) > 0 && strings.EqualFold(parts[len(parts)-1], want)
}

// canonicalizeModRootFileNames makes Windows-created mod archives loadable on
// the Linux server filesystem. SMAPI/content-pack entry files are conventions
// at the mod root; only their filename casing is normalized, never asset paths.
func canonicalizeModRootFileNames(modPath string) error {
	entries, err := os.ReadDir(modPath)
	if err != nil {
		return err
	}
	for _, canonical := range []string{"manifest.json", "content.json"} {
		var matched []string
		for _, entry := range entries {
			if !entry.IsDir() && strings.EqualFold(entry.Name(), canonical) {
				matched = append(matched, entry.Name())
			}
		}
		if len(matched) > 1 {
			return fmt.Errorf("同时存在多个大小写不同的 %s", canonical)
		}
		if len(matched) == 0 || matched[0] == canonical {
			continue
		}

		source := filepath.Join(modPath, matched[0])
		temporary := filepath.Join(modPath, ".anxi-case-normalize-"+canonical)
		target := filepath.Join(modPath, canonical)
		if err := os.Rename(source, temporary); err != nil {
			return fmt.Errorf("重命名 %s: %w", matched[0], err)
		}
		if err := os.Rename(temporary, target); err != nil {
			_ = os.Rename(temporary, source)
			return fmt.Errorf("规范化 %s: %w", matched[0], err)
		}
	}
	return nil
}

// extractModZip extracts the ZIP to destDir with path escape verification.
func extractModZip(zr *zip.ReadCloser, destDir string) error {
	for _, f := range zr.File {
		if f.FileInfo().Mode()&fs.ModeSymlink != 0 {
			continue
		}
		outPath := filepath.Join(destDir, filepath.FromSlash(f.Name))
		if !strings.HasPrefix(filepath.Clean(outPath)+string(os.PathSeparator), filepath.Clean(destDir)+string(os.PathSeparator)) {
			return fmt.Errorf("zip-slip detected for path %q", f.Name)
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
		if err := extractModFile(f, outPath); err != nil {
			return err
		}
	}
	return nil
}

func extractModFile(f *zip.File, outPath string) error {
	rc, err := f.Open()
	if err != nil {
		return fmt.Errorf("open zip entry %s: %w", f.Name, err)
	}
	defer func() { _ = rc.Close() }()

	dst, err := os.Create(outPath)
	if err != nil {
		return fmt.Errorf("create %s: %w", outPath, err)
	}
	defer func() { _ = dst.Close() }()

	lr := &io.LimitedReader{R: rc, N: maxModSingleFile + 1}
	if _, err := io.Copy(dst, lr); err != nil {
		return fmt.Errorf("write %s: %w", outPath, err)
	}
	if lr.N <= 0 {
		return fmt.Errorf("file %s exceeds size limit after extraction", f.Name)
	}
	return nil
}

// DeleteMod removes a mod folder by UniqueID or folderName.
// Mods imported from the same Nexus package are treated as a bundle: deleting
// any member removes the other folders installed from that package too.
func DeleteMod(dataDir, modID string) error {
	lock := modProfileLockFor(dataDir)
	lock.Lock()
	defer lock.Unlock()

	targetFolder, err := ResolveModFolder(dataDir, modID)
	if err != nil {
		return err
	}
	if targetFolder == controlModFolderName {
		return fmt.Errorf("built-in mod %q cannot be deleted", controlModFolderName)
	}
	folders, err := resolveModDeleteFolders(dataDir, targetFolder)
	if err != nil {
		return err
	}
	// Authorize the entire bundle before deleting its first member.
	roots := make([]string, len(folders))
	for i, folder := range folders {
		if folder == controlModFolderName {
			return fmt.Errorf("built-in mod %q cannot be deleted", folder)
		}
		roots[i], err = physicalModRoot(dataDir, folder)
		if err != nil {
			return err
		}
		if roots[i] == "" {
			return fmt.Errorf("Mod %q does not exist", folder)
		}
	}
	for i, folder := range folders {
		if _, err := deleteModFolderFromRoot(roots[i], folder); err != nil {
			return err
		}
	}
	_ = DeleteInstalledNexusMetadata(dataDir, folders)
	_ = deleteModInstallTimes(dataDir, folders)
	return nil
}

func resolveModDeleteFolders(dataDir, targetFolder string) ([]string, error) {
	mods, err := ListModsWithState(dataDir, "")
	if err != nil {
		return nil, err
	}
	mods = ApplyNexusMetadataToMods(dataDir, mods)
	var target registry.ModInfo
	for _, mod := range mods {
		if mod.FolderName == targetFolder && !mod.BuiltIn {
			target = mod
			break
		}
	}
	if target.FolderName == "" {
		return []string{targetFolder}, nil
	}
	bundleKey := modNexusPackageBundleKey(target)
	if bundleKey == "" {
		return []string{targetFolder}, nil
	}
	folders := make([]string, 0, len(mods))
	for _, mod := range mods {
		if mod.BuiltIn {
			continue
		}
		if modNexusPackageBundleKey(mod) == bundleKey {
			folders = append(folders, mod.FolderName)
		}
	}
	if len(folders) == 0 {
		return []string{targetFolder}, nil
	}
	sort.Strings(folders)
	return folders, nil
}

// Complete the potentially cross-filesystem copy before moving the
// original. Only the final, no-replace renames touch the installed folders.
func publishModUpdate(oldPath, newPath, stagedPath, uniqueID string, record func() error) error {
	root := filepath.Dir(oldPath)
	work, err := os.MkdirTemp(filepath.Dir(root), ".mod-update-backup-")
	if err != nil {
		return fmt.Errorf("创建 Mod 更新备份目录失败: %w", err)
	}
	keep := false
	defer func() {
		if !keep {
			_ = os.RemoveAll(work)
		}
	}()
	next := filepath.Join(work, "next")
	if err := renameImportNoReplace(stagedPath, next); err != nil {
		if !isImportCrossDeviceError(err) {
			return fmt.Errorf("准备新版 Mod 失败: %w", err)
		}
		if err := copyDir(stagedPath, next); err != nil {
			return fmt.Errorf("复制新版 Mod 失败: %w", err)
		}
	}
	metadata, err := json.Marshal(map[string]string{
		"uniqueID": uniqueID, "root": filepath.Base(root), "oldFolder": filepath.Base(oldPath), "newFolder": filepath.Base(newPath), "original": "original",
	})
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(work, "recovery.json"), metadata, 0600); err != nil {
		return fmt.Errorf("记录 Mod 恢复位置失败: %w", err)
	}
	original := filepath.Join(work, "original")
	if err := renameImportNoReplace(oldPath, original); err != nil {
		return fmt.Errorf("备份旧 Mod 失败: %w", err)
	}
	keep = true
	restore := func(cause error) error {
		if err := renameImportNoReplace(original, oldPath); err != nil {
			return fmt.Errorf("%w；恢复旧 Mod 失败: %v，旧版和恢复记录已保留在 %s", cause, err, work)
		}
		keep = false
		return fmt.Errorf("%w，旧版已恢复", cause)
	}
	if err := renameImportNoReplace(next, newPath); err != nil {
		return restore(fmt.Errorf("换入新版 Mod 失败: %w", err))
	}
	if err := record(); err != nil {
		if undoErr := renameImportNoReplace(newPath, next); undoErr != nil {
			return fmt.Errorf("持久化 Mod 安装时间失败: %w；移出新版失败: %v，旧版和恢复记录已保留在 %s", err, undoErr, work)
		}
		return restore(fmt.Errorf("持久化 Mod 安装时间失败: %w", err))
	}
	keep = false
	return nil
}

func physicalModRoot(dataDir, folder string) (string, error) {
	if err := ValidateModName(folder); err != nil {
		return "", err
	}
	var found string
	for _, root := range []string{modsDir(dataDir), disabledModsDir(dataDir)} {
		info, err := os.Lstat(filepath.Join(root, folder))
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return "", err
		}
		if !info.IsDir() {
			return "", fmt.Errorf("mod folder %q is not a directory", folder)
		}
		if found != "" {
			return "", fmt.Errorf("启用与禁用目录均存在 %q，无法确认唯一的 Mod，已保留原文件", folder)
		}
		found = root
	}
	return found, nil
}

// RollbackImportedMod only removes the exact member created by an upload.
// A bundle may also contain members installed before the failed request.
func RollbackImportedMod(dataDir string, mod registry.ModInfo) error {
	lock := modProfileLockFor(dataDir)
	lock.Lock()
	defer lock.Unlock()
	folder := mod.FolderName
	root, err := physicalModRoot(dataDir, folder)
	if err != nil || root == "" {
		return err
	}
	current := readModInfo(filepath.Join(root, folder), folder)
	if folder == controlModFolderName || current.BuiltIn || mod.UniqueID == "" || !strings.EqualFold(current.UniqueID, mod.UniqueID) {
		return fmt.Errorf("无法确认本次导入的 Mod %q，已保留文件", folder)
	}
	if _, err := deleteModFolderFromRoot(root, folder); err != nil {
		return err
	}
	_ = DeleteInstalledNexusMetadata(dataDir, []string{folder})
	_ = deleteModInstallTimes(dataDir, []string{folder})
	return nil
}

func deleteModFolderFromRoot(root, folderName string) (bool, error) {
	targetPath := filepath.Join(root, folderName)
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return false, fmt.Errorf("resolve mods root: %w", err)
	}
	absTarget, err := filepath.Abs(targetPath)
	if err != nil {
		return false, fmt.Errorf("resolve mod path: %w", err)
	}
	rel, err := filepath.Rel(absRoot, absTarget)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return false, fmt.Errorf("invalid mod path %q", folderName)
	}
	if absTarget == absRoot {
		return false, fmt.Errorf("cannot delete mods root")
	}

	info, statErr := os.Stat(absTarget)
	if statErr != nil {
		if os.IsNotExist(statErr) {
			return false, nil
		}
		return false, fmt.Errorf("stat mod %q: %w", folderName, statErr)
	}
	if !info.IsDir() {
		return false, fmt.Errorf("mod %q is not a directory", folderName)
	}

	if err := os.RemoveAll(absTarget); err != nil {
		return false, fmt.Errorf("delete mod %q: %w", folderName, err)
	}
	return true, nil
}

// addModDirToZip walks a single mod directory and writes its files into the
// ZIP writer using paths relative to root. Hidden files and temp files
// (trailing "~") are skipped.
func addModDirToZip(w *zip.Writer, root, dirName string) error {
	modPath := filepath.Join(root, dirName)
	return filepath.WalkDir(modPath, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		relPath, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		relPath = filepath.ToSlash(relPath)

		// Skip hidden files and temp files.
		name := d.Name()
		if strings.HasPrefix(name, ".") || strings.HasSuffix(name, "~") {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}

		if d.IsDir() {
			// Add directory entry.
			_, err := w.Create(relPath + "/")
			return err
		}

		info, err := d.Info()
		if err != nil {
			return err
		}
		header, err := zip.FileInfoHeader(info)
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
}

// ExportModsZip creates a ZIP archive of all mods in the mods directory.
// Returns the path to the created ZIP file. Caller owns the file and must clean it up.
func ExportModsZip(dataDir string) (string, error) {
	root := modsDir(dataDir)
	entries, err := os.ReadDir(root)
	if err != nil {
		if os.IsNotExist(err) {
			return "", fmt.Errorf("mods directory does not exist")
		}
		return "", fmt.Errorf("读取 mods 目录: %w", err)
	}

	// Filter to directories only.
	var dirs []os.DirEntry
	for _, e := range entries {
		if e.IsDir() {
			dirs = append(dirs, e)
		}
	}
	if len(dirs) == 0 {
		return "", fmt.Errorf("no installed mods to export")
	}

	// Build a human-readable ZIP name: mod名_作者名.zip for single mod,
	// or stardew-mods-N.zip for multiple mods.
	zipName := buildModsZipName(root, dirs)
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
	for _, dir := range dirs {
		if err = addModDirToZip(w, root, dir.Name()); err != nil {
			return "", fmt.Errorf("写入 Mod %q 失败: %w", dir.Name(), err)
		}
	}

	if err = w.Close(); err != nil {
		return "", fmt.Errorf("关闭 ZIP: %w", err)
	}
	if err = zf.Close(); err != nil {
		return "", fmt.Errorf("关闭文件: %w", err)
	}

	return tmpPath, nil
}

// buildModsZipName constructs a human-readable ZIP filename for a mods export.
// Single mod: "mod名_作者名.zip"
// Multiple mods: "stardew-mods-N.zip"
func buildModsZipName(root string, dirs []os.DirEntry) string {
	if len(dirs) == 1 {
		info := readModInfo(filepath.Join(root, dirs[0].Name()), dirs[0].Name())
		parts := []string{}
		if info.Name != "" {
			parts = append(parts, sanitizeFileNamePart(info.Name))
		}
		if info.Author != "" {
			parts = append(parts, sanitizeFileNamePart(info.Author))
		}
		if len(parts) > 0 {
			return strings.Join(parts, "_") + ".zip"
		}
		return dirs[0].Name() + ".zip"
	}
	return fmt.Sprintf("stardew-mods-%d.zip", len(dirs))
}

// sanitizeFileNamePart removes characters that are unsafe in filenames.
func sanitizeFileNamePart(s string) string {
	s = strings.ReplaceAll(s, " ", "_")
	s = strings.ReplaceAll(s, "/", "_")
	s = strings.ReplaceAll(s, `\`, "_")
	s = strings.ReplaceAll(s, ":", "_")
	s = strings.ReplaceAll(s, "*", "")
	s = strings.ReplaceAll(s, "?", "")
	s = strings.ReplaceAll(s, "\"", "")
	s = strings.ReplaceAll(s, "<", "")
	s = strings.ReplaceAll(s, ">", "")
	s = strings.ReplaceAll(s, "|", "")
	return s
}

// GetModsRestartRequired reads the restart-required flag from the driver payload.
func GetModsRestartRequired(dataDir string) bool {
	// Read from a simple flag file.
	flagPath := filepath.Join(modsDir(dataDir), ".restart-required")
	_, err := os.Stat(flagPath)
	return err == nil
}

// SetModsRestartRequired writes the restart-required flag.
func SetModsRestartRequired(dataDir string) error {
	flagPath := filepath.Join(modsDir(dataDir), ".restart-required")
	if err := os.MkdirAll(filepath.Dir(flagPath), 0o755); err != nil {
		return err
	}
	return os.WriteFile(flagPath, []byte(time.Now().Format(time.RFC3339)), 0o644)
}

// ClearModsRestartRequired removes the restart-required flag.
func ClearModsRestartRequired(dataDir string) error {
	flagPath := filepath.Join(modsDir(dataDir), ".restart-required")
	_ = os.Remove(flagPath)
	return nil
}

// migrateModsCompose adds the mods bind mount to docker-compose.yml if missing.
// Returns true if the file was changed.
func migrateModsCompose(composePath string) (bool, error) {
	data, err := os.ReadFile(composePath)
	if err != nil {
		return false, err
	}
	content := string(data)

	// Check if the mods mount already exists.
	if strings.Contains(content, "./.local-container/mods:/data/Mods") {
		return false, nil
	}

	// Add the mods mount after the SMAPI control mod mount.
	oldLine := "      - ./.local-container/mods/StardewAnxiPanel.Control:/data/Mods/StardewAnxiPanel.Control"
	newLines := oldLine + "\n      - ./.local-container/mods:/data/Mods"
	content = strings.Replace(content, oldLine, newLines, 1)

	// If the SMAPI control mount doesn't exist, add after settings mount.
	if !strings.Contains(content, "./.local-container/mods:/data/Mods") {
		oldLine = "      - ./.local-container/settings:/data/settings"
		newLines = oldLine + "\n      - ./.local-container/mods:/data/Mods"
		content = strings.Replace(content, oldLine, newLines, 1)
	}

	if err := os.WriteFile(composePath, []byte(content), 0o644); err != nil {
		return false, err
	}
	return true, nil
}
