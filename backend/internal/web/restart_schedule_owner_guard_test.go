package web

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	appconfig "github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/config"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/registry"
	sj "github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/stardew_junimo"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/storage"
)

type restartOwnerGuardDriver struct {
	registry.GameDriver
	ownerErr        error
	ownershipChecks int
	offlineChecks   int
	playerReads     int
	sayCalls        int
	stopCalls       int
	listSaveCalls   int
	startCalls      int
	players         *sj.PlayersResult
	playersErr      error
}

func (d *restartOwnerGuardDriver) EnsureMutationOwnershipAvailable(context.Context, registry.Instance) error {
	d.ownershipChecks++
	return d.ownerErr
}

func (d *restartOwnerGuardDriver) EnsureOfflineMutationAllowed(context.Context, registry.Instance) error {
	d.offlineChecks++
	return d.ownerErr
}

func (d *restartOwnerGuardDriver) ListPlayers(context.Context, registry.Instance) (*sj.PlayersResult, error) {
	d.playerReads++
	return d.players, d.playersErr
}

func (d *restartOwnerGuardDriver) SendSay(context.Context, registry.Instance, string) (*sj.CommandRunResult, error) {
	d.sayCalls++
	return &sj.CommandRunResult{}, nil
}

func (d *restartOwnerGuardDriver) Stop(context.Context, registry.Instance) error {
	d.stopCalls++
	return nil
}

func (d *restartOwnerGuardDriver) ListSaves(context.Context, registry.Instance) ([]registry.SaveInfo, error) {
	d.listSaveCalls++
	return []registry.SaveInfo{{Name: "owned_save"}}, nil
}

func (d *restartOwnerGuardDriver) Start(context.Context, registry.StartRequest) (*registry.Job, error) {
	d.startCalls++
	return &registry.Job{ID: "unexpected"}, nil
}

func shutdownFixture(t *testing.T) (*storage.Store, storage.Instance, storage.RestartSchedule) {
	t.Helper()
	ctx := context.Background()
	root := t.TempDir()
	store, err := storage.Open(ctx, appconfig.Config{DataDir: root, DBPath: filepath.Join(root, "panel.db"), Secret: "test-secret"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	if err := store.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	instance, err := store.EnsureDefaultInstance(ctx, storage.EnsureDefaultInstanceParams{ID: "stardew", DriverID: sj.DriverID, Name: "test", DataDir: filepath.Join(root, "instance")})
	if err != nil {
		t.Fatal(err)
	}
	instance, err = store.UpdateInstanceState(ctx, storage.UpdateInstanceStateParams{ID: instance.ID, State: storage.InstanceStateRunning, DriverPhase: "running", DriverPayload: "{}"})
	if err != nil {
		t.Fatal(err)
	}
	if err := sj.SetActiveSave(instance.DataDir, "owned_save"); err != nil {
		t.Fatal(err)
	}
	schedule, err := store.UpsertRestartSchedule(ctx, storage.UpsertRestartScheduleParams{
		InstanceID: instance.ID, Enabled: true, ShutdownTime: "03:00", StartupTime: "04:00", Timezone: "Asia/Shanghai",
		WarningMinutes: []int{}, BackupBeforeShutdown: true, SkipIfPlayersOnline: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	return store, instance, schedule
}

func TestRestartScheduleSkipsAllAutomaticActionsUnderNewGameOwner(t *testing.T) {
	ctx := context.Background()
	store, instance, schedule := shutdownFixture(t)
	driver := &restartOwnerGuardDriver{ownerErr: &sj.NewGameOwnerError{Code: "new_game_in_progress", Message: "新建存档事务尚未结束"}}
	scheduler := NewRestartScheduler(RestartSchedulerDeps{Store: store})
	scheduledAt := time.Date(2026, 8, 13, 3, 0, 0, 0, time.FixedZone("CST", 8*60*60))

	if err := scheduler.runShutdown(ctx, driver, instance, schedule, scheduledAt); err != nil {
		t.Fatal(err)
	}
	storedSchedule, err := store.GetRestartSchedule(ctx, instance.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !storedSchedule.LastStatus.Valid || storedSchedule.LastStatus.String != "skipped_new_game_recovery_required" {
		t.Fatalf("shutdown status = %#v", storedSchedule.LastStatus)
	}
	if driver.ownershipChecks != 1 || driver.playerReads != 0 || driver.sayCalls != 0 || driver.stopCalls != 0 {
		t.Fatalf("shutdown crossed owner boundary: %#v", driver)
	}

	instance.State = storage.InstanceStateStopped
	if err := scheduler.runStartup(ctx, driver, instance, schedule, scheduledAt.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	storedSchedule, err = store.GetRestartSchedule(ctx, instance.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !storedSchedule.LastStatus.Valid || storedSchedule.LastStatus.String != "skipped_new_game_recovery_required" {
		t.Fatalf("startup status = %#v", storedSchedule.LastStatus)
	}
	if driver.offlineChecks != 1 || driver.listSaveCalls != 0 || driver.startCalls != 0 {
		t.Fatalf("startup crossed owner boundary: %#v", driver)
	}
}

func TestRestartScheduleRequiresFreshExplicitZero(t *testing.T) {
	store, instance, schedule := shutdownFixture(t)
	ctx := context.Background()
	scheduler := NewRestartScheduler(RestartSchedulerDeps{Store: store})
	schedule.BackupBeforeShutdown = false
	zero, one := 0, 1
	now := time.Now()
	fresh := now.UTC().Format(time.RFC3339Nano)
	const unknown = "skipped_players_unknown"
	for _, tc := range []struct {
		name    string
		players *sj.PlayersResult
		err     error
		want    string
		stops   int
	}{
		{"timeout", nil, context.DeadlineExceeded, unknown, 0},
		{"nil", nil, nil, unknown, 0},
		{"missing count", &sj.PlayersResult{UpdatedAt: fresh}, nil, unknown, 0},
		{"missing clock", &sj.PlayersResult{OnlineCount: &zero}, nil, unknown, 0},
		{"stale", &sj.PlayersResult{OnlineCount: &zero, UpdatedAt: now.Add(-time.Minute).Format(time.RFC3339)}, nil, unknown, 0},
		{"cached", &sj.PlayersResult{OnlineCount: &zero, UpdatedAt: fresh, Source: "panel_cache"}, nil, unknown, 0},
		{"online", &sj.PlayersResult{OnlineCount: &one, UpdatedAt: fresh}, nil, "skipped_players_online", 0},
		{"clear", &sj.PlayersResult{OnlineCount: &zero, UpdatedAt: fresh}, nil, "shutdown_queued", 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			driver := &restartOwnerGuardDriver{players: tc.players, playersErr: tc.err}
			if err := scheduler.runShutdown(ctx, driver, instance, schedule, now); err != nil {
				t.Fatal(err)
			}
			actual, err := store.GetRestartSchedule(ctx, instance.ID)
			if err != nil || actual.LastStatus.String != tc.want || driver.stopCalls != tc.stops || driver.sayCalls != tc.stops || !actual.LastShutdownAt.Valid {
				t.Fatalf("shutdown %s stops=%d say=%d err=%v", actual.LastStatus.String, driver.stopCalls, driver.sayCalls, err)
			}
		})
	}
}

func TestRestartScheduleRawPlayersRejectsMissingEvidence(t *testing.T) {
	_, instance, _ := shutdownFixture(t)
	driver := sj.New(nil, nil, nil, nil)
	dir := filepath.Join(instance.DataDir, ".local-container", "control")
	if err := os.MkdirAll(dir, 0755); err != nil {
		t.Fatal(err)
	}
	scheduler := NewRestartScheduler(RestartSchedulerDeps{})
	for _, data := range []map[string]any{
		{"players": []any{}, "saveId": "owned_save"},
		{"saveId": "owned_save", "updatedAt": time.Now()},
		{"players": []any{}, "saveId": "other", "updatedAt": time.Now()},
		{"players": []any{}, "saveId": "owned_save", "updatedAt": time.Now().Add(-time.Hour)},
		{"players": []any{}, "saveId": "owned_save", "updatedAt": time.Now()},
	} {
		raw, err := json.Marshal(data)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "players.json"), raw, 0600); err != nil {
			t.Fatal(err)
		}
		_, err = scheduler.onlinePlayerCount(context.Background(), driver, instance)
		stamp, _ := data["updatedAt"].(time.Time)
		good := data["saveId"] == "owned_save" && data["players"] != nil && time.Since(stamp) < time.Minute
		if good != (err == nil) {
			t.Fatalf("valid=%v err=%v", good, err)
		}
	}
}

func TestNextRestartWindowShowsNearestIndependentOccurrences(t *testing.T) {
	for _, tc := range []struct{ stop, start, now, wantStop, wantStart string }{
		{"04:00", "04:20", "03:59", "01 04:00", "01 04:20"},
		{"04:00", "04:20", "04:00", "02 04:00", "01 04:20"},
		{"04:00", "04:20", "04:05", "02 04:00", "01 04:20"},
		{"04:00", "04:20", "04:20", "02 04:00", "02 04:20"},
		{"23:55", "00:20", "23:58", "02 23:55", "02 00:20"},
		{"23:55", "00:20", "00:05", "01 23:55", "01 00:20"},
		{"23:55", "00:20", "00:20", "01 23:55", "02 00:20"},
	} {
		schedule := defaultRestartSchedule("world")
		schedule.Enabled = true
		schedule.ShutdownTime, schedule.StartupTime = tc.stop, tc.start
		now, err := time.ParseInLocation("2006-01-02 15:04", "2026-11-01 "+tc.now, scheduleLocation(schedule))
		if err != nil {
			t.Fatal(err)
		}
		dto := makeRestartScheduleDTO(schedule, now.UTC())
		check := func(value *string, want string) {
			t.Helper()
			if value == nil {
				t.Fatal("missing timestamp")
			}
			at, err := time.Parse(time.RFC3339, *value)
			if err != nil || at.Format("02 15:04") != want || !at.After(now) {
				t.Fatalf("now=%s got=%s want=%s", now, *value, want)
			}
		}
		check(dto.NextShutdownAt, tc.wantStop)
		check(dto.NextStartupAt, tc.wantStart)
	}
}

func TestRestartScheduleEqualTimesNeverRun(t *testing.T) {
	if _, err := normalizeRestartScheduleRequest("world", restartScheduleRequest{Enabled: true, ShutdownTime: "04:00", StartupTime: "4:00"}); err == nil {
		t.Fatal("accepted equal times")
	}
	schedule := defaultRestartSchedule("world")
	schedule.StartupTime = schedule.ShutdownTime
	schedule.Enabled = true
	now := time.Date(2026, 3, 1, 4, 0, 0, 0, time.UTC)
	dto := makeRestartScheduleDTO(schedule, now)
	if dto.Enabled || dto.NextShutdownAt != nil || dto.NextStartupAt != nil || dto.LastStatus == nil || *dto.LastStatus != "invalid_schedule" {
		t.Fatalf("legacy invalid schedule=%+v", dto)
	}
	// No store/registry is needed: invalid legacy rows must not reach any actions.
	scheduler := NewRestartScheduler(RestartSchedulerDeps{})
	for i := 0; i < 48*60; i++ {
		if err := scheduler.processSchedule(context.Background(), schedule, now.Add(time.Duration(i)*time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	for _, pair := range [][2]string{{"23:59", "00:01"}, {"04:00", "04:01"}} {
		if _, err := normalizeRestartScheduleRequest("world", restartScheduleRequest{Enabled: true, ShutdownTime: pair[0], StartupTime: pair[1], Timezone: "UTC"}); err != nil {
			t.Fatal(err)
		}
	}
}
