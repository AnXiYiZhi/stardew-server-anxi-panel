package web

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/config"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/registry"
	sj "github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/stardew_junimo"
	sjconfig "github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/stardew_junimo/config"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/jobs"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/storage"
)

func TestSteamInviteSetupWorldScopeAndExistingAuthorization(t *testing.T) {
	var dockerCalls atomic.Int32
	handler, store, dataDir, cleanup := newDockerTestHandlerWithStore(t, fakeDockerService{
		psCalls: &dockerCalls, serverPsCalls: &dockerCalls, mutationCalls: &dockerCalls,
	})
	defer cleanup()
	admin := setupDockerAdmin(t, handler)
	ctx := context.Background()
	setDockerTestInstanceState(t, store, storage.InstanceStateStopped)
	existingDir := filepath.Join(dataDir, "instances", "existing")
	if _, err := store.CreateInstance(ctx, storage.CreateInstanceParams{
		ID: "existing", DriverID: sj.DriverID, Name: "Existing", DataDir: existingDir, State: storage.InstanceStateStopped,
	}); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(existingDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := sjconfig.SetSteamAuthCompletedState(existingDir, sjconfig.SteamInviteAuthStateReady); err != nil {
		t.Fatal(err)
	}
	assertState := func(id string, visible, enabled bool) {
		t.Helper()
		res, _ := doJSON(t, handler, http.MethodGet, "/api/instances/"+id+"/state", nil, admin)
		if res.Code != http.StatusOK {
			t.Fatalf("read %s state returned %d", id, res.Code)
		}
		assertJSONField(t, res.Body.Bytes(), "steamInviteSetupVisible", visible)
		assertJSONField(t, res.Body.Bytes(), "steamInviteEnabled", enabled)
	}
	setVisible := func(id string, visible bool) {
		t.Helper()
		before := dockerCalls.Load()
		res, _ := doJSON(t, handler, http.MethodPut, "/api/instances/"+id+"/steam-invite-setup", map[string]bool{"visible": visible}, admin)
		if res.Code != http.StatusOK {
			t.Fatalf("write %s visibility returned %d: %s", id, res.Code, res.Body.String())
		}
		assertJSONField(t, res.Body.Bytes(), "steamInviteSetupVisible", visible)
		if dockerCalls.Load() != before {
			t.Fatal("saving a panel preference contacted Docker")
		}
	}
	assertState("stardew", false, false)
	assertState("existing", true, true)
	setVisible("stardew", true)
	setVisible("stardew", true)
	setVisible("existing", false)
	assertState("stardew", true, false)
	assertState("existing", false, true)
	if !sjconfig.SteamAuthLoggedIn(existingDir) || sjconfig.SteamInviteAuthState(existingDir) != sjconfig.SteamInviteAuthStateReady {
		t.Fatal("hiding the entry revoked a successful session")
	}
	if _, err := os.Stat(filepath.Join(dataDir, "instances", "stardew", ".env")); !os.IsNotExist(err) {
		t.Fatalf("showing the entry must leave the game environment absent: %v", err)
	}
	if tasks, err := store.ListJobs(ctx, storage.ListJobsFilter{IsAdmin: true}); err != nil || len(tasks) != 0 {
		t.Fatalf("visibility changes started jobs: count=%d, err=%v", len(tasks), err)
	}
}

func TestSteamInviteSetupRejectsInvalidOrUnauthorizedWrites(t *testing.T) {
	handler, store, _, cleanup := newDockerTestHandlerWithStore(t, fakeDockerService{})
	defer cleanup()
	admin := setupDockerAdmin(t, handler)
	user := map[string]string{"username": "player", "password": "test-player-password", "role": "user"}
	if created, _ := doJSON(t, handler, http.MethodPost, "/api/users", user, admin); created.Code != http.StatusCreated {
		t.Fatalf("create user returned %d", created.Code)
	}
	delete(user, "role")
	login, player := doJSON(t, handler, http.MethodPost, "/api/auth/login", user, nil)
	if login.Code != http.StatusOK {
		t.Fatalf("player login returned %d", login.Code)
	}
	path := "/api/instances/stardew/steam-invite-setup"
	valid := map[string]bool{"visible": true}
	for _, tc := range []struct {
		method string
		path   string
		body   any
		cookie *http.Cookie
		want   int
	}{
		{http.MethodPut, path, valid, nil, http.StatusUnauthorized},
		{http.MethodPut, path, valid, player, http.StatusForbidden},
		{http.MethodPost, path, valid, admin, http.StatusMethodNotAllowed},
		{http.MethodPut, "/api/instances/missing/steam-invite-setup", valid, admin, http.StatusNotFound},
		{http.MethodPut, path, map[string]bool{}, admin, http.StatusBadRequest},
		{http.MethodPut, path, map[string]any{"visible": nil}, admin, http.StatusBadRequest},
		{http.MethodPut, path, map[string]string{"visible": "true"}, admin, http.StatusBadRequest},
		{http.MethodPut, path, map[string]any{"visible": true, "instanceId": "other"}, admin, http.StatusBadRequest},
	} {
		res, _ := doJSON(t, handler, tc.method, tc.path, tc.body, tc.cookie)
		if res.Code != tc.want {
			t.Fatalf("%s %s returned %d, want %d", tc.method, tc.path, res.Code, tc.want)
		}
	}
	if _, err := store.SteamInviteSetupVisible(context.Background(), storage.DefaultInstanceID); !errors.Is(err, storage.ErrNotFound) {
		t.Fatalf("rejected write left a preference: %v", err)
	}
}

func TestSteamInviteSetupRespectsActiveLifecycle(t *testing.T) {
	handler, store, _, cleanup := newDockerTestHandlerWithStore(t, fakeDockerService{})
	defer cleanup()
	admin := setupDockerAdmin(t, handler)
	ctx := context.Background()
	setDockerTestInstanceState(t, store, storage.InstanceStateRunning)
	job, err := store.CreateJob(ctx, storage.CreateJobParams{
		Type:       "stardew_lifecycle",
		TargetType: "instance",
		TargetID:   storage.DefaultInstanceID,
		Payload:    `{"operation":"restart"}`,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.StartJob(ctx, job.ID); err != nil {
		t.Fatal(err)
	}
	path := "/api/instances/stardew/steam-invite-setup"
	body := map[string]bool{"visible": true}
	res, _ := doJSON(t, handler, http.MethodPut, path, body, admin)
	if res.Code != http.StatusConflict {
		t.Fatalf("active restart returned %d, want 409", res.Code)
	}
	assertNestedJSONField(t, res.Body.Bytes(), "error", "code", "lifecycle_in_progress")
	if _, err := store.SteamInviteSetupVisible(ctx, storage.DefaultInstanceID); !errors.Is(err, storage.ErrNotFound) {
		t.Fatalf("active restart left a preference: %v", err)
	}
	if _, err := store.FinishJob(ctx, job.ID); err != nil {
		t.Fatal(err)
	}
	res, _ = doJSON(t, handler, http.MethodPut, path, body, admin)
	if res.Code != http.StatusOK {
		t.Fatalf("completed restart returned %d, want 200", res.Code)
	}
	assertJSONField(t, res.Body.Bytes(), "steamInviteSetupVisible", true)
}

type inviteSetupMaintenanceDriver struct{ *sj.Driver }

func (d inviteSetupMaintenanceDriver) WithMutationOwnership(context.Context, registry.Instance, func() error) error {
	return &sj.RuntimeUpdateValidationError{Code: "full_stack_maintenance", Message: "maintenance"}
}

func TestSteamInviteSetupRespectsMaintenance(t *testing.T) {
	_, store, dataDir, cleanup := newDockerTestHandlerWithStore(t, fakeDockerService{})
	defer cleanup()
	manager := jobs.NewManager(store, nil)
	drivers := registry.New()
	if err := drivers.Register(inviteSetupMaintenanceDriver{sj.New(fakeDockerService{}, nil, manager, store)}); err != nil {
		t.Fatal(err)
	}
	handler := NewHandler(Deps{
		Config: config.Config{DataDir: dataDir, Secret: "test-secret", Version: "test"},
		Store:  store, Docker: fakeDockerService{}, Jobs: manager, Registry: drivers,
	})
	admin := setupDockerAdmin(t, handler)
	res, _ := doJSON(t, handler, http.MethodPut, "/api/instances/stardew/steam-invite-setup", map[string]bool{"visible": true}, admin)
	if res.Code != http.StatusConflict {
		t.Fatalf("maintenance returned %d", res.Code)
	}
	assertNestedJSONField(t, res.Body.Bytes(), "error", "code", "full_stack_maintenance")
	if _, err := store.SteamInviteSetupVisible(context.Background(), storage.DefaultInstanceID); !errors.Is(err, storage.ErrNotFound) {
		t.Fatalf("maintenance left a preference: %v", err)
	}
}
