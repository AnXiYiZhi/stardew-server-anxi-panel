package web

import (
	"context"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/storage"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/updater"
	"net/http"
	"path/filepath"
	"testing"
)

func TestCutoverRejectsWritesUntilHelperCommits(t *testing.T) {
	h, st, dir, closer := newDockerTestHandlerWithStore(t, fakeDockerService{})
	defer closer()
	cookie := setupDockerAdmin(t, h)
	status := updater.NewApplyStateStore(filepath.Join(dir, "updater", "apply-status.json"))
	for _, phase := range []string{updater.PhasePulling, updater.PhaseRecreating, updater.PhaseWaitingHealth, updater.PhaseRollingBack, updater.PhaseSucceeded} {
		if err := status.Write(updater.ApplyStatus{Phase: phase, UpdateID: "cutover"}); err != nil {
			t.Fatal(err)
		}
		want := http.StatusServiceUnavailable
		if phase == updater.PhasePulling || phase == updater.PhaseSucceeded {
			want = http.StatusOK
		}
		resp, _ := doJSON(t, h, "PATCH", "/api/instances/"+storage.DefaultInstanceID, map[string]string{"name": phase}, cookie)
		if resp.Code != want {
			t.Fatalf("%s: got %d want %d", phase, resp.Code, want)
		}
		instance, err := st.GetInstance(context.Background(), storage.DefaultInstanceID)
		if err != nil || (instance.Name == phase) != (want == http.StatusOK) {
			t.Fatalf("unexpected database result at %s", phase)
		}
		health, _ := doJSON(t, h, "GET", "/health", nil, nil)
		if health.Code != http.StatusOK {
			t.Fatalf("health blocked during %s", phase)
		}
	}
}
