package web

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/config"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/registry"
	sj "github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/stardew_junimo"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/storage"
)

// TestRunningProtection_ReturnsServerRunning verifies that save-switching and
// mod write operations return 409 server_running when the
// instance is running or starting.
func TestRunningProtection_ReturnsServerRunning(t *testing.T) {
	handler, store, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	// Setup admin.
	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	// Set instance to running state.
	_, err := store.UpdateInstanceState(context.Background(), storage.UpdateInstanceStateParams{
		ID:           storage.DefaultInstanceID,
		State:        storage.InstanceStateRunning,
		StateMessage: "test running",
		DriverPhase:  "running",
	})
	if err != nil {
		t.Fatalf("set instance running: %v", err)
	}

	// All these should return 409 while running.
	tests := []struct {
		name   string
		method string
		path   string
		body   any
	}{
		{"select", http.MethodPost, "/api/instances/stardew/saves/select",
			map[string]string{"name": "TestSave"}},
		{"select-and-start", http.MethodPost, "/api/instances/stardew/saves/select-and-start",
			map[string]string{"name": "TestSave"}},
		{"delete-mod", http.MethodDelete, "/api/instances/stardew/mods/TestMod", nil},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			resp, _ := doJSON(t, handler, tc.method, tc.path, tc.body, adminCookie)
			if resp.Code != http.StatusConflict {
				t.Errorf("%s returned %d, want 409; body: %s", tc.name, resp.Code, resp.Body.String())
			}
		})
	}

	// Also test starting state.
	_, err = store.UpdateInstanceState(context.Background(), storage.UpdateInstanceStateParams{
		ID:           storage.DefaultInstanceID,
		State:        storage.InstanceStateStarting,
		StateMessage: "test starting",
		DriverPhase:  "starting",
	})
	if err != nil {
		t.Fatalf("set instance starting: %v", err)
	}

	for _, tc := range tests {
		t.Run(tc.name+"_starting", func(t *testing.T) {
			resp, _ := doJSON(t, handler, tc.method, tc.path, tc.body, adminCookie)
			if resp.Code != http.StatusConflict {
				t.Errorf("%s (starting) returned %d, want 409; body: %s", tc.name, resp.Code, resp.Body.String())
			}
		})
	}
}

func TestSaveDelete_RunningProtectsOnlyActiveSave(t *testing.T) {
	handler, store, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	instance, err := store.GetInstance(context.Background(), storage.DefaultInstanceID)
	if err != nil {
		t.Fatalf("get instance: %v", err)
	}
	for _, name := range []string{"ActiveSave", "OtherSave"} {
		saveDir := filepath.Join(instance.DataDir, ".local-container", "saves", "Saves", name)
		if err := os.MkdirAll(saveDir, 0o755); err != nil {
			t.Fatalf("create save %s: %v", name, err)
		}
		if err := os.WriteFile(filepath.Join(saveDir, "SaveGameInfo"), []byte("<SaveGame/>"), 0o644); err != nil {
			t.Fatalf("write save %s: %v", name, err)
		}
		if err := os.WriteFile(filepath.Join(saveDir, name), []byte("<SaveGame/>"), 0644); err != nil {
			t.Fatal(err)
		}
	}
	if err := sj.SetActiveSave(instance.DataDir, "ActiveSave"); err != nil {
		t.Fatalf("set active save: %v", err)
	}
	_, err = store.UpdateInstanceState(context.Background(), storage.UpdateInstanceStateParams{
		ID:           storage.DefaultInstanceID,
		State:        storage.InstanceStateRunning,
		StateMessage: "test running",
		DriverPhase:  "running",
	})
	if err != nil {
		t.Fatalf("set instance running: %v", err)
	}

	activeResp, _ := doJSON(t, handler, http.MethodDelete, "/api/instances/stardew/saves/ActiveSave", nil, adminCookie)
	if activeResp.Code != http.StatusConflict {
		t.Fatalf("delete active save while running returned %d, want 409; body: %s", activeResp.Code, activeResp.Body.String())
	}

	otherResp, _ := doJSON(t, handler, http.MethodDelete, "/api/instances/stardew/saves/OtherSave", nil, adminCookie)
	if otherResp.Code != http.StatusOK {
		t.Fatalf("delete non-active save while running returned %d, want 200; body: %s", otherResp.Code, otherResp.Body.String())
	}
	if err := sj.ValidateSaveExists(instance.DataDir, "OtherSave"); err == nil {
		t.Fatal("non-active save still exists after delete")
	}
	if got := sj.GetActiveSaveName(instance.DataDir); got != "ActiveSave" {
		t.Fatalf("active save changed to %q, want ActiveSave", got)
	}
	missingResp, _ := doJSON(t, handler, http.MethodDelete, "/api/instances/stardew/saves/OtherSave", nil, adminCookie)
	if missingResp.Code != http.StatusNotFound || !strings.Contains(missingResp.Body.String(), "save_not_found") {
		t.Fatalf("second delete returned %d, want 404 save_not_found; body: %s", missingResp.Code, missingResp.Body.String())
	}
}

// TestRunningProtection_StoppedAllowsOperations verifies that save/mod operations
// are NOT blocked when the instance is stopped.
func TestRunningProtection_StoppedAllowsOperations(t *testing.T) {
	handler, store, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	// Set instance to stopped state.
	_, err := store.UpdateInstanceState(context.Background(), storage.UpdateInstanceStateParams{
		ID:           storage.DefaultInstanceID,
		State:        storage.InstanceStateStopped,
		StateMessage: "test stopped",
		DriverPhase:  "stopped",
	})
	if err != nil {
		t.Fatalf("set instance stopped: %v", err)
	}

	// These should NOT return 409 when stopped.
	// They may return other errors (404, 400), but not 409.
	selectResp, _ := doJSON(t, handler, http.MethodPost, "/api/instances/stardew/saves/select",
		map[string]string{"name": "NonExistent"}, adminCookie)
	if selectResp.Code == http.StatusConflict {
		t.Error("select save returned 409 when stopped — should not block")
	}

	modDeleteResp, _ := doJSON(t, handler, http.MethodDelete, "/api/instances/stardew/mods/NonExistent",
		nil, adminCookie)
	if modDeleteResp.Code == http.StatusConflict {
		t.Error("mod delete returned 409 when stopped — should not block")
	}
}

// TestSaveUploadCommitAndStart_UnsafeStatesBlocked verifies that the Web entry
// uses the same explicit offline-state contract as the driver. Rejection occurs
// before token reservation or driver loading.
func TestSaveUploadCommitAndStart_UnsafeStatesBlocked(t *testing.T) {
	handler, store, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	_, err := store.UpdateInstanceState(context.Background(), storage.UpdateInstanceStateParams{
		ID:           storage.DefaultInstanceID,
		State:        storage.InstanceStateRunning,
		StateMessage: "test running",
		DriverPhase:  "running",
	})
	if err != nil {
		t.Fatalf("set instance running: %v", err)
	}
	legacyResp, _ := doJSON(t, handler, http.MethodPost, "/api/instances/stardew/saves/upload-commit-and-start", map[string]any{"token": "fake-token-123"}, adminCookie)
	if legacyResp.Code != http.StatusBadRequest || !strings.Contains(legacyResp.Body.String(), "host_decision_required") {
		t.Fatalf("legacy request status=%d body=%s", legacyResp.Code, legacyResp.Body.String())
	}

	body, _ := json.Marshal(map[string]any{"token": "fake-token-123", "hostHandling": map[string]any{"mode": hostModeVirtualHostTakeover, "acknowledged": true}})
	for _, state := range []string{
		storage.InstanceStateUninitialized,
		storage.InstanceStateJunimoScaffolded,
		storage.InstanceStateSteamAuthRunning,
		storage.InstanceStateStarting,
		storage.InstanceStateRunning,
	} {
		t.Run(state, func(t *testing.T) {
			if _, err := store.UpdateInstanceState(context.Background(), storage.UpdateInstanceStateParams{
				ID: storage.DefaultInstanceID, State: state, StateMessage: "unsafe state", DriverPhase: "unsafe", DriverPayload: `{}`,
			}); err != nil {
				t.Fatal(err)
			}
			req := httptest.NewRequest(http.MethodPost, "/api/instances/stardew/saves/upload-commit-and-start", bytes.NewBuffer(body))
			req.Header.Set("Content-Type", "application/json")
			if adminCookie != nil {
				req.AddCookie(adminCookie)
			}
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, req)
			if w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), sj.ImportErrorSaveInProgress) {
				t.Errorf("state %s returned %d, want 409 %s; body: %s", state, w.Code, sj.ImportErrorSaveInProgress, w.Body.String())
			}
		})
	}
}

// TestModUpload_RunningBlocked verifies that mod upload returns 409 when running.
func TestModUpload_RunningBlocked(t *testing.T) {
	handler, store, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	_, err := store.UpdateInstanceState(context.Background(), storage.UpdateInstanceStateParams{
		ID:           storage.DefaultInstanceID,
		State:        storage.InstanceStateRunning,
		StateMessage: "test running",
		DriverPhase:  "running",
	})
	if err != nil {
		t.Fatalf("set instance running: %v", err)
	}

	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, _ := mw.CreateFormFile("mod", "test.zip")
	_, _ = fw.Write([]byte("PKfake"))
	mw.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/instances/stardew/mods/upload", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if adminCookie != nil {
		req.AddCookie(adminCookie)
	}
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	if w.Code != http.StatusConflict {
		t.Errorf("mod upload running returned %d, want 409; body: %s", w.Code, w.Body.String())
	}
}

func TestModUpload_AcceptsMultipleZipFiles(t *testing.T) {
	handler, _, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	addModZipPart(t, mw, "ModA.zip", "ModA", "author.moda", "Mod A")
	addModZipPart(t, mw, "ModB.zip", "ModB", "author.modb", "Mod B")
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest(http.MethodPost, "/api/instances/stardew/mods/upload", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if adminCookie != nil {
		req.AddCookie(adminCookie)
	}
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("mod upload returned %d, want 200; body: %s", w.Code, w.Body.String())
	}
	var result registry.ModsListResult
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(result.Mods) != 2 {
		t.Fatalf("len(mods) = %d, want 2: %+v", len(result.Mods), result.Mods)
	}
	if result.RestartRequired {
		t.Fatal("RestartRequired = true, want false for stopped-server upload")
	}
	if result.Upload == nil {
		t.Fatal("upload summary is nil")
	}
	if result.Upload.ArchiveCount != 2 || result.Upload.DiscoveredCount != 2 || result.Upload.ImportedCount != 2 || result.Upload.EnabledCount != 2 {
		t.Fatalf("unexpected upload summary: %+v", result.Upload)
	}
}

func TestModUpload_SkipsSMAPIBundledSupportMods(t *testing.T) {
	handler, _, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	addModZipPart(t, mw, "Regular.zip", "Regular", "author.regular", "Regular")
	addModZipPart(t, mw, "ConsoleCommands.zip", "ConsoleCommands", "SMAPI.ConsoleCommands", "Console Commands")
	addModZipPart(t, mw, "SaveBackup.zip", "SaveBackup", "SMAPI.SaveBackup", "Save Backup")
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest(http.MethodPost, "/api/instances/stardew/mods/upload", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if adminCookie != nil {
		req.AddCookie(adminCookie)
	}
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("mod upload returned %d, want 200; body: %s", w.Code, w.Body.String())
	}

	var result registry.ModsListResult
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(result.Mods) != 1 || result.Mods[0].UniqueID != "author.regular" {
		t.Fatalf("unexpected imported mods: %+v", result.Mods)
	}
	if result.Upload == nil || result.Upload.ArchiveCount != 3 || result.Upload.DiscoveredCount != 3 || result.Upload.ImportedCount != 1 || result.Upload.EnabledCount != 1 || result.Upload.SkippedBuiltInCount != 2 {
		t.Fatalf("unexpected upload summary: %+v", result.Upload)
	}
	if got := strings.Join(result.Upload.SkippedBuiltInNames, ","); got != "Console Commands,Save Backup" {
		t.Fatalf("skipped built-in names = %q", got)
	}
}

func TestModUpload_DuplicateUniqueIDReturnsModExists(t *testing.T) {
	handler, _, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	postMod := func(folderName string) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		addModZipPart(t, mw, folderName+".zip", folderName, "author.duplicate", folderName)
		if err := mw.Close(); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodPost, "/api/instances/stardew/mods/upload", &buf)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		if adminCookie != nil {
			req.AddCookie(adminCookie)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		return w
	}

	first := postMod("DuplicateA")
	if first.Code != http.StatusOK {
		t.Fatalf("first mod upload returned %d, want 200; body: %s", first.Code, first.Body.String())
	}
	second := postMod("DuplicateB")
	if second.Code != http.StatusBadRequest {
		t.Fatalf("second mod upload returned %d, want 400; body: %s", second.Code, second.Body.String())
	}
	var payload errorResponse
	if err := json.Unmarshal(second.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode error response: %v", err)
	}
	if payload.Error.Code != "mod_exists" {
		t.Fatalf("error code = %q, want mod_exists; body: %s", payload.Error.Code, second.Body.String())
	}
}

func TestModsList_StoppedServerSuppressesStaleRestartRequired(t *testing.T) {
	handler, store, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}
	instance, err := store.GetInstance(context.Background(), storage.DefaultInstanceID)
	if err != nil {
		t.Fatalf("get instance: %v", err)
	}
	if err := sj.SetModsRestartRequired(instance.DataDir); err != nil {
		t.Fatalf("set restart flag: %v", err)
	}
	_, err = store.UpdateInstanceState(context.Background(), storage.UpdateInstanceStateParams{
		ID:           storage.DefaultInstanceID,
		State:        storage.InstanceStateStopped,
		StateMessage: "test stopped",
		DriverPhase:  "stopped",
	})
	if err != nil {
		t.Fatalf("set instance stopped: %v", err)
	}

	resp, _ := doJSON(t, handler, http.MethodGet, "/api/instances/stardew/mods", nil, adminCookie)
	if resp.Code != http.StatusOK {
		t.Fatalf("mods list returned %d, want 200; body: %s", resp.Code, resp.Body.String())
	}
	var result registry.ModsListResult
	if err := json.Unmarshal(resp.Body.Bytes(), &result); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if result.RestartRequired {
		t.Fatal("RestartRequired = true, want false while server is stopped")
	}
}

// TestSavesBackupRestore_RunningWithoutAutoRestartReturns409 preserves the
// existing behavior for callers that don't opt into auto stop/restart: a
// plain restore request while running/starting must still be rejected.
func TestSavesBackupRestore_RunningWithoutAutoRestartReturns409(t *testing.T) {
	handler, store, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}
	if _, err := store.UpdateInstanceState(context.Background(), storage.UpdateInstanceStateParams{
		ID: storage.DefaultInstanceID, State: storage.InstanceStateRunning, StateMessage: "test running", DriverPhase: "running",
	}); err != nil {
		t.Fatalf("set instance running: %v", err)
	}

	resp, _ := doJSON(t, handler, http.MethodPost, "/api/instances/stardew/saves/backups/restore",
		map[string]any{"backupName": "whatever.zip", "overwrite": false}, adminCookie)
	if resp.Code != http.StatusConflict {
		t.Fatalf("restore without autoRestart while running returned %d, want 409; body: %s", resp.Code, resp.Body.String())
	}
	var payload errorResponse
	if err := json.Unmarshal(resp.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode error response: %v", err)
	}
	if payload.Error.Code != "server_running" {
		t.Fatalf("error code = %q, want server_running", payload.Error.Code)
	}
}

// TestSavesBackupRestore_RunningWithAutoRestartBypassesRunningGate verifies
// that setting autoRestart:true takes a different code path than the plain
// 409 gate — it should proceed to load the driver (and fail there, since the
// test harness has no game driver registered) instead of short-circuiting
// with server_running. This is the cheapest way to assert the new branch is
// actually reached without standing up a full fake GameDriver.
func TestSavesBackupRestore_RunningWithAutoRestartBypassesRunningGate(t *testing.T) {
	handler, store, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}
	if _, err := store.UpdateInstanceState(context.Background(), storage.UpdateInstanceStateParams{
		ID: storage.DefaultInstanceID, State: storage.InstanceStateRunning, StateMessage: "test running", DriverPhase: "running",
	}); err != nil {
		t.Fatalf("set instance running: %v", err)
	}

	resp, _ := doJSON(t, handler, http.MethodPost, "/api/instances/stardew/saves/backups/restore",
		map[string]any{"backupName": "whatever.zip", "overwrite": false, "autoRestart": true}, adminCookie)
	if resp.Code == http.StatusConflict {
		t.Fatalf("autoRestart request should not hit the server_running gate; body: %s", resp.Body.String())
	}
	var payload errorResponse
	if err := json.Unmarshal(resp.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode error response: %v", err)
	}
	if payload.Error.Code != "driver_not_registered" {
		t.Fatalf("expected to reach driver loading (driver_not_registered in this test harness), got code %q; body: %s", payload.Error.Code, resp.Body.String())
	}
}

// TestSavesBackupRestore_StoppedStillWorksSynchronously preserves the existing
// synchronous restore behavior when the server is stopped (no autoRestart
// needed or requested).
func TestSavesBackupRestore_StoppedStillWorksSynchronously(t *testing.T) {
	handler, store, closeFn := newTestHandlerWithStore(t)
	defer closeFn()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}
	instance, err := store.GetInstance(context.Background(), storage.DefaultInstanceID)
	if err != nil {
		t.Fatalf("get instance: %v", err)
	}
	saveDir := filepath.Join(instance.DataDir, ".local-container", "saves", "Saves", "TestSave")
	if err := os.MkdirAll(saveDir, 0o755); err != nil {
		t.Fatalf("create save dir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(saveDir, "SaveGameInfo"), []byte("<SaveGame/>"), 0o644); err != nil {
		t.Fatalf("write SaveGameInfo: %v", err)
	}
	if err := os.WriteFile(filepath.Join(saveDir, "TestSave"), []byte("<SaveGame/>"), 0644); err != nil {
		t.Fatal(err)
	}
	backupPath, err := sj.BackupSave(instance.DataDir, "TestSave")
	if err != nil {
		t.Fatalf("BackupSave: %v", err)
	}
	if err := os.RemoveAll(saveDir); err != nil {
		t.Fatalf("remove save dir: %v", err)
	}
	if _, err := store.UpdateInstanceState(context.Background(), storage.UpdateInstanceStateParams{
		ID: storage.DefaultInstanceID, State: storage.InstanceStateStopped, StateMessage: "test stopped", DriverPhase: "stopped",
	}); err != nil {
		t.Fatalf("set instance stopped: %v", err)
	}

	resp, _ := doJSON(t, handler, http.MethodPost, "/api/instances/stardew/saves/backups/restore",
		map[string]any{"backupName": filepath.Base(backupPath), "overwrite": false}, adminCookie)
	if resp.Code != http.StatusOK {
		t.Fatalf("restore while stopped returned %d, want 200; body: %s", resp.Code, resp.Body.String())
	}
	var result struct {
		SaveName string `json:"saveName"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &result); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if result.SaveName != "TestSave" {
		t.Fatalf("saveName = %q, want TestSave", result.SaveName)
	}
}

func addModZipPart(t *testing.T, mw *multipart.Writer, filename, folderName, uniqueID, modName string) {
	t.Helper()
	fw, err := mw.CreateFormFile("mod", filename)
	if err != nil {
		t.Fatal(err)
	}
	var zipBuf bytes.Buffer
	zw := zip.NewWriter(&zipBuf)
	manifest, err := zw.Create(folderName + "/manifest.json")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = manifest.Write([]byte(`{"Name":"` + modName + `","UniqueID":"` + uniqueID + `","Version":"1.0.0","Author":"Tester"}`))
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := fw.Write(zipBuf.Bytes()); err != nil {
		t.Fatal(err)
	}
}

func TestNewGameHandlerRejectsUnknownAndTrailingJSONBeforeWritingFiles(t *testing.T) {
	handler, store, closeFn := newTestHandlerWithStore(t)
	defer closeFn()
	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username": "admin", "password": "admin-password", "confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup = %d: %s", setup.Code, setup.Body.String())
	}
	instance, err := store.GetInstance(context.Background(), storage.DefaultInstanceID)
	if err != nil {
		t.Fatal(err)
	}
	for _, body := range []string{
		`{"farmName":"Farm","farmType":"standard","unknown":true}`,
		`{"farmName":"Farm","farmType":"standard"} {}`,
	} {
		req := httptest.NewRequest(http.MethodPost, "/api/instances/stardew/saves/custom-new-game", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(adminCookie)
		resp := httptest.NewRecorder()
		handler.ServeHTTP(resp, req)
		if resp.Code != http.StatusBadRequest || !strings.Contains(resp.Body.String(), "invalid_json") {
			t.Fatalf("body %q => %d: %s", body, resp.Code, resp.Body.String())
		}
	}
	for _, path := range []string{
		filepath.Join(instance.DataDir, ".local-container", "settings", "server-settings.json"),
		filepath.Join(instance.DataDir, ".local-container", "control", "server-init.json"),
		filepath.Join(instance.DataDir, ".local-container", "control", "new-game-pending"),
	} {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("handler wrote %s before job creation: %v", path, err)
		}
	}
}

func TestNewGameHandlerPassesNormalizedJobPayload(t *testing.T) {
	dataDir := t.TempDir()
	store, err := storage.Open(context.Background(), config.Config{Addr: ":0", DataDir: dataDir, DBPath: filepath.Join(dataDir, "panel.db"), Secret: "test-secret"})
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if err := store.Migrate(context.Background()); err != nil {
		t.Fatal(err)
	}
	capture := &capturingNewGameDriver{}
	drivers := registry.New()
	if err := drivers.Register(capture); err != nil {
		t.Fatal(err)
	}
	handler := NewHandler(Deps{Config: config.Config{DataDir: dataDir, Secret: "test-secret"}, Store: store, Registry: drivers})
	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username": "admin", "password": "admin-password", "confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup = %d: %s", setup.Code, setup.Body.String())
	}
	missingKey, _ := doJSON(t, handler, http.MethodPost, "/api/instances/stardew/saves/custom-new-game", map[string]any{
		"farmName": "Farm",
	}, adminCookie)
	if missingKey.Code != http.StatusPreconditionRequired || !strings.Contains(missingKey.Body.String(), "idempotency_key_required") {
		t.Fatalf("missing idempotency key = %d: %s", missingKey.Code, missingKey.Body.String())
	}
	if capture.starts != 0 {
		t.Fatalf("driver started without idempotency key: %d", capture.starts)
	}

	resp, _ := doNewGameJSON(t, handler, map[string]any{
		"farmName": "Farm",
	}, adminCookie, "new-game-normalized-payload")
	if resp.Code != http.StatusAccepted {
		t.Fatalf("create = %d: %s", resp.Code, resp.Body.String())
	}
	if capture.request.NewGameConfig == nil {
		t.Fatal("normalized config not passed to lifecycle job")
	}
	cfg := *capture.request.NewGameConfig
	if cfg.FarmType != "standard" || cfg.CabinLayout != "nearby" || cfg.CabinMode != "vanilla" || cfg.MaxPlayers != 10 {
		t.Fatalf("payload was not normalized: %#v", cfg)
	}
	if capture.request.RequestID != "new-game-normalized-payload" {
		t.Fatalf("request id = %q", capture.request.RequestID)
	}
}

type capturingNewGameDriver struct {
	registry.GameDriver
	request registry.StartRequest
	starts  int
}

func (d *capturingNewGameDriver) ID() string   { return sj.DriverID }
func (d *capturingNewGameDriver) Name() string { return "test" }
func (d *capturingNewGameDriver) Status(_ context.Context, instance registry.Instance) (*registry.ServerStatus, error) {
	return &registry.ServerStatus{InstanceID: instance.ID, Runtime: &registry.RuntimeStatus{}}, nil
}
func (d *capturingNewGameDriver) Start(_ context.Context, request registry.StartRequest) (*registry.Job, error) {
	d.starts++
	d.request = request
	return &registry.Job{ID: "job_new_game_test"}, nil
}

func doNewGameJSON(t *testing.T, handler http.Handler, body any, cookie *http.Cookie, requestID string) (*httptest.ResponseRecorder, *http.Cookie) {
	t.Helper()
	var payload bytes.Buffer
	if err := json.NewEncoder(&payload).Encode(body); err != nil {
		t.Fatalf("encode new-game body: %v", err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/instances/stardew/saves/custom-new-game", &payload)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Idempotency-Key", requestID)
	if cookie != nil {
		request.AddCookie(cookie)
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	return response, nil
}
