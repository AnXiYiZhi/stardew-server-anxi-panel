package stardew_junimo

import (
	"archive/zip"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/registry"
)

func writeImportSourceFixture(t *testing.T, root, saveName, mainBytes string) string {
	t.Helper()
	dir := filepath.Join(root, saveName)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, saveName), []byte(mainBytes), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "SaveGameInfo"), []byte("<Farmer/>"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "extra.dat"), []byte("extra:"+mainBytes), 0o600); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestImportStagingSameNameRejectedWithoutByteChanges(t *testing.T) {
	dataDir := t.TempDir()
	sourceRoot := filepath.Join(t.TempDir(), "source")
	writeImportSourceFixture(t, sourceRoot, "Imported_123", "uploaded")
	existing := filepath.Join(savesDir(dataDir), "Saves", "Imported_123")
	writeImportSourceFixture(t, filepath.Dir(existing), "Imported_123", "existing-exact")
	before, err := importDirectoryFingerprint(existing)
	if err != nil {
		t.Fatal(err)
	}
	_, err = StageImportedSaveNoReplace(dataDir, sourceRoot, "Imported_123")
	typed, ok := AsImportTransactionError(err)
	if !ok || typed.Code != ImportErrorSaveExists {
		t.Fatalf("error=%v", err)
	}
	after, err := importDirectoryFingerprint(existing)
	if err != nil {
		t.Fatal(err)
	}
	if before != after {
		t.Fatal("existing save changed")
	}
}

func TestImportStagingAtomicRename(t *testing.T) {
	dataDir := t.TempDir()
	sourceRoot := filepath.Join(t.TempDir(), "source")
	sourceSave := writeImportSourceFixture(t, sourceRoot, "Imported_123", "atomic")
	fingerprint, err := StageImportedSaveNoReplace(dataDir, sourceRoot, "Imported_123")
	if err != nil {
		t.Fatal(err)
	}
	if fingerprint == "" {
		t.Fatal("missing staged fingerprint")
	}
	if _, err := os.Stat(sourceSave); !os.IsNotExist(err) {
		t.Fatalf("source still exists after rename: %v", err)
	}
	if _, err := os.Stat(filepath.Join(savesDir(dataDir), "Saves", "Imported_123", "Imported_123")); err != nil {
		t.Fatal(err)
	}
}

func TestImportStagingCrossFilesystemCopy(t *testing.T) {
	dataDir := t.TempDir()
	sourceRoot := filepath.Join(t.TempDir(), "source")
	writeImportSourceFixture(t, sourceRoot, "Imported_123", "cross-device")
	renameCalls := 0
	ops := defaultImportStageOps()
	defaultRename := ops.renameNoReplace
	ops.renameNoReplace = func(source, target string) error {
		renameCalls++
		if renameCalls == 1 {
			return errImportCrossDevice
		}
		return defaultRename(source, target)
	}
	if _, err := stageImportedSaveNoReplace(dataDir, sourceRoot, "Imported_123", ops); err != nil {
		t.Fatal(err)
	}
	if renameCalls != 2 {
		t.Fatalf("rename calls=%d", renameCalls)
	}
	data, err := os.ReadFile(filepath.Join(savesDir(dataDir), "Saves", "Imported_123", "Imported_123"))
	if err != nil || string(data) != "cross-device" {
		t.Fatalf("staged data=%q err=%v", data, err)
	}
}

func TestImportStagingInterruptedCopyHasNoVisibleSave(t *testing.T) {
	dataDir := t.TempDir()
	sourceRoot := filepath.Join(t.TempDir(), "source")
	writeImportSourceFixture(t, sourceRoot, "Imported_123", "partial")
	ops := defaultImportStageOps()
	ops.renameNoReplace = func(_, _ string) error { return errImportCrossDevice }
	ops.copyTree = func(_, target string) error {
		if err := os.WriteFile(filepath.Join(target, "partial"), []byte("partial"), 0o600); err != nil {
			t.Fatal(err)
		}
		return errors.New("injected copy interruption")
	}
	if _, err := stageImportedSaveNoReplace(dataDir, sourceRoot, "Imported_123", ops); err == nil {
		t.Fatal("interrupted copy succeeded")
	}
	savesRoot := filepath.Join(savesDir(dataDir), "Saves")
	if _, err := os.Stat(filepath.Join(savesRoot, "Imported_123")); !os.IsNotExist(err) {
		t.Fatalf("partial save became visible: %v", err)
	}
	entries, err := os.ReadDir(savesRoot)
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".import-stage-") {
			t.Fatalf("hidden partial directory leaked: %s", entry.Name())
		}
	}
}

func createOwnedImportJournalFixture(t *testing.T, dataDir, operationID, uploadedBytes string) ImportJournal {
	t.Helper()
	req := registry.SaveImportRequest{Instance: registry.Instance{ID: "instance-1", DataDir: dataDir}, OperationID: operationID, SaveName: "Imported_123", HostHandling: "server_owns_original"}
	j, err := CreateImportJournal(dataDir, req)
	if err != nil {
		t.Fatal(err)
	}
	writeImportSourceFixture(t, importTransactionSourceDir(dataDir, operationID), "Imported_123", uploadedBytes)
	j.SourceOwned = true
	if err := WriteImportJournal(dataDir, j); err != nil {
		t.Fatal(err)
	}
	return j
}

func TestImportStagingRestartRecoveryFindsOwnedSource(t *testing.T) {
	dataDir := t.TempDir()
	op := "90112233445566778899aabbccddeeff"
	createOwnedImportJournalFixture(t, dataDir, op, "restart-source")
	recoveries, err := RecoverImportTransactions(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	if len(recoveries) != 1 || !recoveries[0].SourceAvailable || recoveries[0].State != "safe_to_resume_or_cleanup" {
		t.Fatalf("recoveries=%+v", recoveries)
	}
}

func TestImportStagingJournalAndPreimportBackupTarget(t *testing.T) {
	dataDir := t.TempDir()
	op := "40112233445566778899aabbccddeeff"
	active := writeImportSourceFixture(t, filepath.Join(savesDir(dataDir), "Saves"), "Active_999", "active-bytes")
	_ = active
	if err := SetActiveSave(dataDir, "Active_999"); err != nil {
		t.Fatal(err)
	}
	createOwnedImportJournalFixture(t, dataDir, op, "uploaded-target-bytes")
	if err := prepareImportStaging(dataDir, op); err != nil {
		t.Fatal(err)
	}
	j, err := LoadImportJournal(dataDir, op)
	if err != nil {
		t.Fatal(err)
	}
	if j.Stage != ImportStageBackupCreated || !j.StagedSaveCreated || j.StagedSaveFingerprint == "" || j.PreimportBackupName == "" || j.PreimportBackupSHA256 == "" {
		t.Fatalf("journal=%+v", j)
	}
	backupFile := filepath.Join(backupsDir(dataDir), j.PreimportBackupName)
	actualSHA, err := stableFileSHA256(backupFile)
	if err != nil || actualSHA != j.PreimportBackupSHA256 {
		t.Fatalf("backup sha actual=%q journal=%q err=%v", actualSHA, j.PreimportBackupSHA256, err)
	}
	if inferBackupKind(j.PreimportBackupName) != "preimport" || !strings.Contains(j.PreimportBackupName, importOperationDigest(op)) {
		t.Fatalf("invalid preimport name/kind: %q", j.PreimportBackupName)
	}
	if j.OriginalActiveSave != "Active_999" {
		t.Fatalf("original active=%q", j.OriginalActiveSave)
	}
	if j.BootstrapSaveName != "" {
		t.Fatalf("existing active save unexpectedly created bootstrap %q", j.BootstrapSaveName)
	}
	zr, err := zip.OpenReader(backupFile)
	if err != nil {
		t.Fatal(err)
	}
	defer zr.Close()
	var main []byte
	for _, file := range zr.File {
		if filepath.ToSlash(file.Name) == "Imported_123/Imported_123" {
			r, openErr := file.Open()
			if openErr != nil {
				t.Fatal(openErr)
			}
			main, err = io.ReadAll(r)
			_ = r.Close()
			if err != nil {
				t.Fatal(err)
			}
		}
	}
	if string(main) != "uploaded-target-bytes" {
		t.Fatalf("preimport backed up wrong save: %q", main)
	}
}

func TestImportStagingWithoutActiveSaveProvisionsAndCleansBootstrap(t *testing.T) {
	dataDir := t.TempDir()
	op := "41112233445566778899aabbccddeeff"
	createOwnedImportJournalFixture(t, dataDir, op, "first-upload")
	if err := prepareImportStaging(dataDir, op); err != nil {
		t.Fatal(err)
	}
	j, err := LoadImportJournal(dataDir, op)
	if err != nil {
		t.Fatal(err)
	}
	expectedBootstrap := importBootstrapSaveName(op)
	if j.OriginalActiveSave != expectedBootstrap || j.BootstrapSaveName != expectedBootstrap || j.BootstrapSaveFingerprint == "" || !j.BootstrapSaveCreated {
		t.Fatalf("bootstrap journal incomplete: %+v", j)
	}
	pointer, err := readActivePointerStrict(dataDir)
	if err != nil || pointer != expectedBootstrap {
		t.Fatalf("bootstrap pointer=%q err=%v", pointer, err)
	}
	targetMain, err := os.ReadFile(filepath.Join(savesDir(dataDir), "Saves", "Imported_123", "Imported_123"))
	if err != nil || string(targetMain) != "first-upload" {
		t.Fatalf("target changed: %q err=%v", targetMain, err)
	}
	bootstrapDir := filepath.Join(savesDir(dataDir), "Saves", expectedBootstrap)
	bootstrapMain, err := os.ReadFile(filepath.Join(bootstrapDir, expectedBootstrap))
	if err != nil || string(bootstrapMain) != "first-upload" {
		t.Fatalf("bootstrap main=%q err=%v", bootstrapMain, err)
	}
	if _, err := os.Stat(filepath.Join(bootstrapDir, "Imported_123")); !os.IsNotExist(err) {
		t.Fatalf("bootstrap retained target main filename: %v", err)
	}
	if err := prepareImportStaging(dataDir, op); err != nil {
		t.Fatalf("idempotent staging retry failed: %v", err)
	}
	if err := CleanupUnsubmittedImport(dataDir, op); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(bootstrapDir); !os.IsNotExist(err) {
		t.Fatalf("bootstrap survived cleanup: %v", err)
	}
	if _, err := os.Stat(gameloaderPath(dataDir)); !os.IsNotExist(err) {
		t.Fatalf("bootstrap pointer survived cleanup: %v", err)
	}
}

func TestImportStagingWithoutActiveSaveDoesNotOverwriteBootstrapCollision(t *testing.T) {
	dataDir := t.TempDir()
	op := "42112233445566778899aabbccddeeff"
	bootstrapName := importBootstrapSaveName(op)
	bootstrapDir := writeImportSourceFixture(t, filepath.Join(savesDir(dataDir), "Saves"), bootstrapName, "existing-bootstrap")
	before, err := importDirectoryFingerprint(bootstrapDir)
	if err != nil {
		t.Fatal(err)
	}
	createOwnedImportJournalFixture(t, dataDir, op, "first-upload")
	err = prepareImportStaging(dataDir, op)
	typed, ok := AsImportTransactionError(err)
	if !ok || typed.Code != ImportErrorRecoveryRequired {
		t.Fatalf("collision error=%v", err)
	}
	after, err := importDirectoryFingerprint(bootstrapDir)
	if err != nil || before != after {
		t.Fatalf("existing bootstrap changed: before=%s after=%s err=%v", before, after, err)
	}
	j, err := LoadImportJournal(dataDir, op)
	if err != nil {
		t.Fatal(err)
	}
	if j.BootstrapSaveCreated {
		t.Fatalf("colliding bootstrap was marked as transaction-owned: %+v", j)
	}
	cleanupErr := CleanupUnsubmittedImport(dataDir, op)
	cleanupTyped, ok := AsImportTransactionError(cleanupErr)
	if !ok || cleanupTyped.Code != ImportErrorRecoveryRequired {
		t.Fatalf("collision cleanup error=%v", cleanupErr)
	}
	afterCleanup, err := importDirectoryFingerprint(bootstrapDir)
	if err != nil || before != afterCleanup {
		t.Fatalf("colliding bootstrap changed during cleanup: before=%s after=%s err=%v", before, afterCleanup, err)
	}
}

func TestImportStagingPreimportRestoresAndSurvivesCleanup(t *testing.T) {
	dataDir := t.TempDir()
	op := "50112233445566778899aabbccddeeff"
	const original = "<SaveGame><name>restore-me</name></SaveGame>"
	createOwnedImportJournalFixture(t, dataDir, op, original)
	if err := prepareImportStaging(dataDir, op); err != nil {
		t.Fatal(err)
	}
	j, _ := LoadImportJournal(dataDir, op)
	backupPath := filepath.Join(backupsDir(dataDir), j.PreimportBackupName)
	if err := CleanupUnsubmittedImport(dataDir, op); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(backupPath); err != nil {
		t.Fatalf("preimport backup was removed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(savesDir(dataDir), "Saves", "Imported_123")); !os.IsNotExist(err) {
		t.Fatalf("staged target survived cancel cleanup: %v", err)
	}
	name, err := RestoreBackup(dataDir, j.PreimportBackupName, false)
	if err != nil || name != "Imported_123" {
		t.Fatalf("restore name=%q err=%v", name, err)
	}
	main, err := os.ReadFile(filepath.Join(savesDir(dataDir), "Saves", name, name))
	if err != nil || string(main) != original {
		t.Fatalf("restored bytes=%q err=%v", main, err)
	}
	if err := PruneAutoGameDayBackups(dataDir, "Imported_123", 1); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(backupPath); err != nil {
		t.Fatalf("auto cleanup removed preimport: %v", err)
	}
}

func TestCleanupUnsubmittedImportPlansAllChecksBeforeMutation(t *testing.T) {
	dataDir := t.TempDir()
	op := "55112233445566778899aabbccddeeff"
	createOwnedImportJournalFixture(t, dataDir, op, "first-upload")
	if err := prepareImportStaging(dataDir, op); err != nil {
		t.Fatal(err)
	}
	j, err := LoadImportJournal(dataDir, op)
	if err != nil {
		t.Fatal(err)
	}
	stagedMain := filepath.Join(savesDir(dataDir), "Saves", j.SaveName, j.SaveName)
	if err := os.WriteFile(stagedMain, []byte("changed-after-fingerprint"), 0o600); err != nil {
		t.Fatal(err)
	}
	bootstrapDir := filepath.Join(savesDir(dataDir), "Saves", j.BootstrapSaveName)
	if err := CleanupUnsubmittedImport(dataDir, op); err == nil {
		t.Fatal("changed staged target was cleaned")
	}
	if _, err := os.Stat(bootstrapDir); err != nil {
		t.Fatalf("bootstrap was partially removed before staged fingerprint rejection: %v", err)
	}
	pointer, err := readActivePointerStrict(dataDir)
	if err != nil || pointer != j.BootstrapSaveName {
		t.Fatalf("bootstrap pointer changed before full cleanup plan validation: pointer=%q err=%v", pointer, err)
	}
	if _, err := os.Stat(importTransactionSourceDir(dataDir, op)); err != nil {
		t.Fatalf("transaction source was partially removed: %v", err)
	}
}

func TestCleanupUnsubmittedImportRejectsBootstrapFingerprintAndPointerDriftWithoutDeletion(t *testing.T) {
	for _, tc := range []struct {
		name   string
		mutate func(*testing.T, string, ImportJournal)
	}{
		{name: "bootstrap fingerprint", mutate: func(t *testing.T, dataDir string, j ImportJournal) {
			t.Helper()
			path := filepath.Join(savesDir(dataDir), "Saves", j.BootstrapSaveName, j.BootstrapSaveName)
			if err := os.WriteFile(path, []byte("drifted bootstrap"), 0o600); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "bootstrap pointer", mutate: func(t *testing.T, dataDir string, _ ImportJournal) {
			t.Helper()
			if err := writeGameloaderPointer(dataDir, "AnotherSave_1"); err != nil {
				t.Fatal(err)
			}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dataDir := t.TempDir()
			op := NewImportOperationID()
			createOwnedImportJournalFixture(t, dataDir, op, "first-upload")
			if err := prepareImportStaging(dataDir, op); err != nil {
				t.Fatal(err)
			}
			j, err := LoadImportJournal(dataDir, op)
			if err != nil {
				t.Fatal(err)
			}
			tc.mutate(t, dataDir, j)
			if err := CleanupUnsubmittedImport(dataDir, op); err == nil {
				t.Fatal("drifted cleanup succeeded")
			}
			for _, path := range []string{
				filepath.Join(savesDir(dataDir), "Saves", j.SaveName),
				filepath.Join(savesDir(dataDir), "Saves", j.BootstrapSaveName),
				importTransactionSourceDir(dataDir, op),
			} {
				if _, err := os.Stat(path); err != nil {
					t.Fatalf("cleanup deleted %s before full proof: %v", path, err)
				}
			}
		})
	}
}

func TestCleanupUnsubmittedImportResumesPersistedRemovalSubstages(t *testing.T) {
	states := []string{
		importCleanupPlanned,
		importCleanupBootstrapRemovalStarted,
		importCleanupBootstrapRemoved,
		importCleanupStagedRemovalStarted,
		importCleanupStagedRemoved,
		importCleanupSourceRemovalStarted,
		importCleanupSourceRemoved,
	}
	for _, state := range states {
		t.Run(state, func(t *testing.T) {
			dataDir := t.TempDir()
			op := NewImportOperationID()
			createOwnedImportJournalFixture(t, dataDir, op, "first-upload")
			if err := prepareImportStaging(dataDir, op); err != nil {
				t.Fatal(err)
			}
			j, err := LoadImportJournal(dataDir, op)
			if err != nil {
				t.Fatal(err)
			}
			plan, err := buildImportCleanupPlan(dataDir, j)
			if err != nil {
				t.Fatal(err)
			}
			j.CleanupPlan, j.CleanupState = plan, state
			if state == importCleanupBootstrapRemovalStarted || state == importCleanupBootstrapRemoved ||
				state == importCleanupStagedRemovalStarted || state == importCleanupStagedRemoved ||
				state == importCleanupSourceRemovalStarted || state == importCleanupSourceRemoved {
				_ = os.Remove(gameloaderPath(dataDir))
				_ = os.RemoveAll(filepath.Join(savesDir(dataDir), "Saves", j.BootstrapSaveName))
				_ = os.RemoveAll(importBootstrapSourceRoot(dataDir, op))
			}
			if state == importCleanupStagedRemovalStarted || state == importCleanupStagedRemoved ||
				state == importCleanupSourceRemovalStarted || state == importCleanupSourceRemoved {
				_ = os.RemoveAll(filepath.Join(savesDir(dataDir), "Saves", j.SaveName))
			}
			if state == importCleanupSourceRemovalStarted || state == importCleanupSourceRemoved {
				_ = os.RemoveAll(importTransactionSourceDir(dataDir, op))
			}
			if err := WriteImportJournal(dataDir, j); err != nil {
				t.Fatal(err)
			}
			if err := CleanupUnsubmittedImport(dataDir, op); err != nil {
				t.Fatal(err)
			}
			completed, err := LoadImportJournal(dataDir, op)
			if err != nil || completed.Stage != ImportStageCanceled || completed.CleanupState != importCleanupFilesystemCompleted {
				t.Fatalf("journal=%+v err=%v", completed, err)
			}
		})
	}
}

func TestCleanupUnsubmittedImportMissingSourceOwnershipFieldFailsClosed(t *testing.T) {
	dataDir := t.TempDir()
	op := NewImportOperationID()
	createOwnedImportJournalFixture(t, dataDir, op, "owned")
	path := importJournalPath(dataDir, op)
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	raw = []byte(strings.Replace(string(raw), "  \"sourceOwned\": true,\n", "", 1))
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := CleanupUnsubmittedImport(dataDir, op); err == nil {
		t.Fatal("journal missing source ownership was cleaned")
	}
	if _, err := os.Stat(importTransactionSourceDir(dataDir, op)); err != nil {
		t.Fatalf("source was deleted: %v", err)
	}
}

func TestImportStagingSubmittedCleanupRejected(t *testing.T) {
	dataDir := t.TempDir()
	op := "60112233445566778899aabbccddeeff"
	createOwnedImportJournalFixture(t, dataDir, op, "submitted")
	if err := prepareImportStaging(dataDir, op); err != nil {
		t.Fatal(err)
	}
	j, _ := LoadImportJournal(dataDir, op)
	j.Stage, j.UpstreamSubmitted = ImportStageSubmitted, true
	if err := WriteImportJournal(dataDir, j); err != nil {
		t.Fatal(err)
	}
	err := CleanupUnsubmittedImport(dataDir, op)
	typed, ok := AsImportTransactionError(err)
	if !ok || typed.Code != ImportErrorRecoveryRequired {
		t.Fatalf("cleanup err=%v", err)
	}
	if _, err := os.Stat(filepath.Join(savesDir(dataDir), "Saves", "Imported_123", "Imported_123")); err != nil {
		t.Fatalf("submitted target removed: %v", err)
	}
}
