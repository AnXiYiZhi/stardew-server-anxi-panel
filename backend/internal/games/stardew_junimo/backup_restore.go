package stardew_junimo

import (
	"archive/zip"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// A staged restore owns the extracted, fully checked bytes. Never reopen a
// mutable source ZIP between validation and publication.
type stagedRestore struct {
	dataDir, name, temp, target, extracted string
	retainOriginal                         bool
	source                                 string
	sourceInfo                             os.FileInfo
}

func (s *stagedRestore) close() {
	if !s.retainOriginal {
		_ = os.RemoveAll(s.temp)
	}
}

func stageRestore(dataDir, backupPath string) (*stagedRestore, error) {
	if filepath.Dir(backupPath) != filepath.Clean(backupsDir(dataDir)) {
		return nil, fmt.Errorf("仅允许从当前实例的本地备份目录恢复")
	}
	info, err := os.Lstat(backupPath)
	if os.IsNotExist(err) {
		return nil, fmt.Errorf("备份文件 %q 不存在", filepath.Base(backupPath))
	}
	if err != nil {
		return nil, fmt.Errorf("检查备份失败: %w", err)
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("备份必须是普通文件")
	}
	zr, err := zip.OpenReader(backupPath)
	if err != nil {
		return nil, fmt.Errorf("打开备份 ZIP 失败: %w", err)
	}
	defer zr.Close()
	if err := normalizeSaveZipEntryNames(zr); err != nil {
		return nil, err
	}
	if err := backupArchiveLimits.validate(zr.File); err != nil {
		return nil, err
	}
	name, err := detectSaveFolderName(zr)
	if err != nil {
		return nil, err
	}
	if err := validateSaveName(name); err != nil {
		return nil, fmt.Errorf("备份中的存档名不合法: %w", err)
	}
	if strings.EqualFold(name, "SaveGameInfo") || strings.HasPrefix(name, ".") {
		return nil, fmt.Errorf("备份中的存档名与保留名称冲突")
	}
	if err := validateSaveZipLayout(zr.File, name); err != nil {
		return nil, err
	}
	root := filepath.Join(savesDir(dataDir), "Saves")
	if err := os.MkdirAll(root, 0755); err != nil {
		return nil, err
	}
	temp, err := os.MkdirTemp(root, ".restore-tmp-*")
	if err != nil {
		return nil, fmt.Errorf("创建临时目录失败: %w", err)
	}
	extractedRoot := filepath.Join(temp, "next")
	s := &stagedRestore{dataDir: dataDir, source: backupPath, sourceInfo: info, name: name, temp: temp, target: filepath.Join(root, name), extracted: filepath.Join(extractedRoot, name)}
	if err := backupArchiveLimits.extract(zr, extractedRoot); err != nil {
		s.close()
		return nil, fmt.Errorf("解压备份失败: %w", err)
	}
	for _, file := range []string{name, "SaveGameInfo"} {
		if err := validateSaveXMLFile(filepath.Join(s.extracted, file), file == "SaveGameInfo"); err != nil {
			s.close()
			return nil, fmt.Errorf("备份中的 %s 无效: %w", file, err)
		}
	}
	return s, nil
}

func (s *stagedRestore) checkTarget(overwrite bool) (bool, error) {
	resolved := resolveSavePath(filepath.Dir(s.target), s.name)
	if resolved == "" || filepath.Base(resolved) != s.name {
		return false, fmt.Errorf("存档名与旧编码目录冲突，已中止恢复以保护原存档")
	}
	info, err := os.Lstat(s.target)
	if os.IsNotExist(err) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("检查已有存档失败: %w", err)
	}
	if !overwrite {
		return false, fmt.Errorf("存档 %q 已存在，请使用覆盖选项或先删除已有存档", s.name)
	}
	if !info.IsDir() {
		return false, fmt.Errorf("现有存档不是普通目录，已中止恢复")
	}
	return true, nil
}

func (s *stagedRestore) checkSource() error {
	info, err := os.Lstat(s.source)
	if err != nil || !os.SameFile(s.sourceInfo, info) || info.Size() != s.sourceInfo.Size() || !info.ModTime().Equal(s.sourceInfo.ModTime()) {
		return fmt.Errorf("所选备份已更换或删除，已中止回档")
	}
	return nil
}

func (s *stagedRestore) publish(overwrite bool) error {
	if err := s.checkSource(); err != nil {
		return err
	}
	exists, err := s.checkTarget(overwrite)
	if err != nil {
		return err
	}
	previous := filepath.Join(s.temp, "original")
	if exists {
		if _, err := BackupPreRestore(s.dataDir, s.name); err != nil {
			return fmt.Errorf("覆盖前备份已有存档失败，已中止恢复以保护数据: %w", err)
		}
		if err := renameImportNoReplace(s.target, previous); err != nil {
			return fmt.Errorf("保留原存档失败: %w", err)
		}
		s.retainOriginal = true
	}
	if err := renameImportNoReplace(s.extracted, s.target); err != nil {
		if exists {
			if undoErr := renameImportNoReplace(previous, s.target); undoErr != nil {
				return fmt.Errorf("换入备份失败: %w；还原失败: %v，原存档已保留在 %s", err, undoErr, previous)
			}
			s.retainOriginal = false
		}
		return fmt.Errorf("移动恢复存档到目标位置失败: %w", err)
	}
	s.retainOriginal = false
	return nil
}

func prepareRestore(dataDir, backupName string, overwrite bool) (*stagedRestore, error) {
	if err := validateBackupName(backupName); err != nil {
		return nil, err
	}
	s, err := stageRestore(dataDir, filepath.Join(backupsDir(dataDir), backupName))
	if err != nil {
		return nil, err
	}
	if err := s.checkSource(); err != nil {
		s.close()
		return nil, err
	}
	if _, err := s.checkTarget(overwrite); err != nil {
		s.close()
		return nil, err
	}
	return s, nil
}

// RestoreBackup verifies the archive before touching the existing save.
func RestoreBackup(dataDir, backupName string, overwrite bool) (string, error) {
	s, err := prepareRestore(dataDir, backupName, overwrite)
	if err != nil {
		return "", err
	}
	defer s.close()
	return s.name, s.publish(overwrite)
}
