package stardew_junimo

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func fixtureRestoreZIP(t *testing.T, dir string, entries map[string]string) string {
	t.Helper()
	if err := os.MkdirAll(backupsDir(dir), 0755); err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for path, content := range entries {
		w, err := zw.Create("Farm/" + path)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = w.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(backupsDir(dir), "source.zip"), buf.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	return "source.zip"
}

func TestProtectionBackupNamesCannotCollide(t *testing.T) {
	dir := t.TempDir()
	createTestSaveForBackup(t, dir, "Farm")
	at := time.Date(2026, 5, 4, 3, 2, 1, 0, time.UTC)
	first, err := backupSaveAsUniqueAt(dir, "Farm", "prerestore", at)
	if err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(first)
	if err != nil {
		t.Fatal(err)
	}
	writeTestSaveGameDay(t, dir, "Farm", 1, "spring", 2)
	other, err := backupSaveAsUniqueAt(dir, "Farm", "prerestore", at)
	if err != nil {
		t.Fatal(err)
	}
	if first == other || parseBackupSaveName(filepath.Base(other)) != "Farm" {
		t.Fatalf("collision %q %q", first, other)
	}
	if _, err := RestoreBackup(dir, filepath.Base(first), true); err != nil {
		t.Fatal(err)
	}
	if info := readSaveInfo(filepath.Join(savesDir(dir), "Saves", "Farm")); info.GameDay != 1 {
		t.Fatalf("restored day %d", info.GameDay)
	}
	if data, err := os.ReadFile(first); err != nil || !bytes.Equal(data, before) {
		t.Fatal("lost selected backup")
	}
	if _, err := RestoreBackup(dir, filepath.Base(other), true); err != nil {
		t.Fatal(err)
	}
	if info := readSaveInfo(filepath.Join(savesDir(dir), "Saves", "Farm")); info.GameDay != 2 {
		t.Fatalf("restored day %d", info.GameDay)
	}
}

func TestRestoreRejectsInvalidSaveBeforeReplacement(t *testing.T) {
	for description, contents := range map[string]map[string]string{
		"no main":    {"SaveGameInfo": "<Farmer/>"},
		"no info":    {"Farm": "<SaveGame/>"},
		"empty main": {"Farm": "", "SaveGameInfo": "<Farmer/>"},
		"directory":  {"Farm/": "", "SaveGameInfo": "<Farmer/>"},
		"bad main":   {"Farm": "<SaveGame>", "SaveGameInfo": "<Farmer/>"},
		"bad info":   {"Farm": "<SaveGame/>", "SaveGameInfo": "<Farmer>"},
		"wrong root": {"Farm": "<Farmer/>", "SaveGameInfo": "<Farmer/>"},
	} {
		t.Run(description, func(t *testing.T) {
			dir := t.TempDir()
			createTestSaveForBackup(t, dir, "Farm")
			main := filepath.Join(savesDir(dir), "Saves", "Farm", "Farm")
			before, err := os.ReadFile(main)
			if err != nil {
				t.Fatal(err)
			}
			source := fixtureRestoreZIP(t, dir, contents)
			if _, err := RestoreBackup(dir, source, true); err == nil {
				t.Error("accepted invalid save")
			}
			after, err := os.ReadFile(main)
			if err != nil || !bytes.Equal(before, after) {
				t.Fatal("original save changed")
			}
			entries, err := os.ReadDir(backupsDir(dir))
			if err != nil || len(entries) != 1 {
				t.Fatal("invalid archive triggered backup side effects")
			}
		})
	}
}

func TestRestorePublicationFailureRestoresOriginal(t *testing.T) {
	dir := t.TempDir()
	createTestSaveForBackup(t, dir, "Farm")
	name := fixtureRestoreZIP(t, dir, map[string]string{"Farm": "<SaveGame/>", "SaveGameInfo": "<Farmer/>"})
	s, err := prepareRestore(dir, name, true)
	if err != nil {
		t.Fatal(err)
	}
	defer s.close()
	path := filepath.Join(s.target, "Farm")
	old, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(s.extracted); err != nil {
		t.Fatal(err)
	}
	if err := s.publish(true); err == nil || !strings.Contains(err.Error(), "移动恢复存档") {
		t.Fatalf("publish = %v", err)
	}
	if data, err := os.ReadFile(path); err != nil || !bytes.Equal(data, old) {
		t.Fatal("original was not put back")
	}
}

func TestCorruptOriginalCannotBeDeletedOrOverwritten(t *testing.T) {
	dir := t.TempDir()
	createTestSaveForBackup(t, dir, "Farm")
	path := filepath.Join(savesDir(dir), "Saves", "Farm", "Farm")
	if err := os.WriteFile(path, []byte("<SaveGame>"), 0600); err != nil {
		t.Fatal(err)
	}
	name := fixtureRestoreZIP(t, dir, map[string]string{"Farm": "<SaveGame/>", "SaveGameInfo": "<Farmer/>"})
	if _, err := DeleteSaveWithBackup(dir, "Farm"); err == nil {
		t.Fatal("deleted despite unusable backup")
	}
	if _, err := RestoreBackup(dir, name, true); err == nil {
		t.Fatal("overwritten despite unusable backup")
	}
	if data, err := os.ReadFile(path); err != nil || string(data) != "<SaveGame>" {
		t.Fatal("lost original")
	}
}

func TestBackupEventsDoNotBlockOtherSaves(t *testing.T) {
	dir := t.TempDir()
	eventDir := saveEventsDir(dir)
	if err := os.MkdirAll(eventDir, 0755); err != nil {
		t.Fatal(err)
	}
	for i, name := range []string{"Deleted", "Temporary", "Healthy", "Healthy"} {
		createTestSaveForBackup(t, dir, name)
		data, err := json.Marshal(saveEventFile{Type: "saved", SaveName: name})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(eventDir, fmt.Sprintf("%d.json", i)), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := DeleteSaveWithBackup(dir, "Deleted"); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(savesDir(dir), "Saves", "Temporary", "Temporary"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	result, err := RunBackupMaintenance(dir)
	if err == nil || result.ConsumedEvents != 2 || strings.Join(result.CreatedBackupNames, ",") != "auto_Healthy_000001.zip" {
		t.Fatalf("first poll: %+v err=%v", result, err)
	}
	createTestSaveForBackup(t, dir, "Temporary")
	result, err = RunBackupMaintenance(dir)
	if err == nil || result.ConsumedEvents != 1 || strings.Join(result.CreatedBackupNames, ",") != "auto_Temporary_000001.zip" {
		t.Fatalf("retry: %+v err=%v", result, err)
	}
	if _, err := RunBackupMaintenance(dir); err == nil || !strings.Contains(err.Error(), "已隔离") {
		t.Fatalf("quarantine: %v", err)
	}
	failed, err := os.ReadDir(filepath.Join(eventDir, "failed"))
	if err != nil || len(failed) != 1 {
		t.Fatalf("quarantined = %v err=%v", failed, err)
	}
	if _, err := RunBackupMaintenance(dir); err != nil {
		t.Fatal(err)
	}
}

func TestZipLimitsAreInclusive(t *testing.T) {
	for _, limits := range []saveArchiveLimits{uploadArchiveLimits, backupArchiveLimits} {
		var size uint64
		var entries []*zip.File
		for size < limits.total {
			if err := limits.add(&size, limits.file); err != nil {
				t.Fatal(err)
			}
			entries = append(entries, &zip.File{FileHeader: zip.FileHeader{Name: fmt.Sprint(len(entries)), UncompressedSize64: limits.file}})
		}
		if err := limits.validate(entries); err != nil {
			t.Fatal(err)
		}
		entries = append(entries, &zip.File{FileHeader: zip.FileHeader{Name: "extra", UncompressedSize64: 1}})
		if err := limits.validate(entries); err == nil || !strings.Contains(err.Error(), "总大小") {
			t.Fatalf("total size boundary was not enforced: %v", err)
		}
		size = 0
		if err := limits.add(&size, limits.file+1); err == nil || !strings.Contains(err.Error(), "单个文件") {
			t.Fatalf("file size boundary was not enforced: %v", err)
		}
	}
}

func TestLargeLocalProtectionRoundTripKeepsExternalUploadLimit(t *testing.T) {
	dir := t.TempDir()
	createTestSaveForBackup(t, dir, "Farm")
	root := filepath.Join(savesDir(dir), "Saves", "Farm")
	path := filepath.Join(root, "Farm")
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	// Valid XML exactly one byte above the external upload's file limit.
	const start, end = "<SaveGame>", "</SaveGame>"
	block := "<!--" + strings.Repeat("a", (1<<20)-7) + "-->"
	write := func(s string) {
		if _, err := file.WriteString(s); err != nil {
			file.Close()
			t.Fatal(err)
		}
	}
	write(start)
	remaining := maxSingleFileBytes + 1 - len(start) - len(end)
	for remaining >= len(block) {
		write(block)
		remaining -= len(block)
	}
	write(strings.Repeat(" ", remaining))
	write(end)
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	before, err := stableFileSHA256(path)
	if err != nil {
		t.Fatal(err)
	}
	backup, err := DeleteSaveWithBackup(dir, "Farm")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(root); !os.IsNotExist(err) {
		t.Fatal("original directory was not removed")
	}
	if _, _, temp, err := PreviewSaveZip(backup, filepath.Base(backup)); err == nil || !strings.Contains(err.Error(), "单个文件") {
		if temp != "" {
			os.RemoveAll(temp)
		}
		t.Fatalf("external import limit lost: %v", err)
	}
	if _, err := RestoreBackup(dir, filepath.Base(backup), false); err != nil {
		t.Fatal(err)
	}
	if after, err := stableFileSHA256(path); err != nil || before != after {
		t.Fatal("large local save changed during restore")
	}
}

func TestOversizedProtectionCannotAuthorizeDelete(t *testing.T) {
	dir := t.TempDir()
	createTestSaveForBackup(t, dir, "Farm")
	if err := SetActiveSave(dir, "Farm"); err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(savesDir(dir), "Saves", "Farm")
	path := filepath.Join(root, "extra")
	if err := os.WriteFile(path, nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Truncate(path, maxBackupFileBytes+1); err != nil {
		t.Fatal(err)
	}
	if _, err := DeleteSaveWithBackup(dir, "Farm"); err == nil || !strings.Contains(err.Error(), "单个文件") {
		t.Fatalf("delete error = %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "Farm")); err != nil || GetActiveSaveName(dir) != "Farm" {
		t.Fatal("deleted original or pointer")
	}
}
