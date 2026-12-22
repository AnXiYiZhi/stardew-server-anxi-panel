package web

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/config"
	sj "github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/stardew_junimo"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/jobs"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/storage"
)

type jobFlushRecorder struct {
	*httptest.ResponseRecorder
	first func()
}

func (w *jobFlushRecorder) Flush() {
	w.ResponseRecorder.Flush()
	if f := w.first; f != nil {
		w.first = nil
		f()
	}
}

func TestJobStreamReplayAndSlowSubscriber(t *testing.T) {
	_, store, closeStore := newTestHandlerWithStore(t)
	defer closeStore()
	manager := jobs.NewManager(store, slog.Default())
	handler := NewHandler(Deps{Config: config.Config{DataDir: t.TempDir(), Secret: "test-secret", Version: "test"}, Store: store, Jobs: manager})
	cookie := setupDockerAdmin(t, handler)
	ctx := context.Background()
	for _, tc := range []struct {
		name                         string
		initial, late, header, query int
	}{
		{"finish during flush", 1, 1, 0, 0},
		{"notification buffer overflow", 1, 70, 0, 0},
		{"two pages", 1003, 0, 0, 0},
		{"reconnect header", 1003, 0, 997, 3},
		{"query ahead", 1003, 0, 4, 1000},
	} {
		t.Run(tc.name, func(t *testing.T) {
			job, err := store.CreateJob(ctx, storage.CreateJobParams{Type: "test", TargetType: "instance", TargetID: storage.DefaultInstanceID})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := store.StartJob(ctx, job.ID); err != nil {
				t.Fatal(err)
			}
			appendLogs := func(count int) {
				for i := 0; i < count; i++ {
					if _, err := manager.AppendLog(ctx, job.ID, storage.JobLogLevelInfo, "test"); err != nil {
						t.Fatal(err)
					}
				}
			}
			appendLogs(tc.initial)
			finish := func() {
				appendLogs(tc.late)
				if _, err := store.FailJob(ctx, job.ID, "fixture"); err != nil {
					t.Fatal(err)
				}
			}
			w := &jobFlushRecorder{ResponseRecorder: httptest.NewRecorder()}
			if tc.late > 0 {
				w.first = finish
			} else {
				finish()
			}
			bounded, cancel := context.WithTimeout(ctx, 3*time.Second)
			defer cancel()
			req := httptest.NewRequestWithContext(bounded, http.MethodGet, "/api/jobs/"+job.ID+"/stream?after="+strconv.Itoa(tc.query), nil)
			req.AddCookie(cookie)
			req.Header.Set("Last-Event-ID", strconv.Itoa(tc.header))
			handler.ServeHTTP(w, req)
			body := w.Body.String()
			if w.Code != http.StatusOK || strings.Count(body, "event: finished\n") != 1 || !strings.Contains(body, "\"status\":\"failed\"") || strings.LastIndex(body, "event: log") > strings.Index(body, "event: finished") {
				t.Fatalf("incomplete stream: status=%d bytes=%d", w.Code, len(body))
			}
			seq := max(tc.header, tc.query)
			for _, line := range strings.Split(body, "\n") {
				if id, ok := strings.CutPrefix(line, "id: "); ok {
					seq++
					if id != strconv.Itoa(seq) {
						t.Fatalf("expected id %d, got %s", seq, id)
					}
				}
			}
			if seq != tc.initial+tc.late {
				t.Fatalf("last id %d", seq)
			}
		})
	}
}

func TestJobsAPIScopesBeforePagingAndKeepsActive(t *testing.T) {
	handler, store, closeStore := newTestHandlerWithStore(t)
	defer closeStore()
	cookie := setupDockerAdmin(t, handler)
	ctx := context.Background()
	create := func(world string, active bool) string {
		t.Helper()
		job, err := store.CreateJob(ctx, storage.CreateJobParams{Type: "test", TargetType: "instance", TargetID: world})
		if err != nil {
			t.Fatal(err)
		}
		if active {
			_, err = store.StartJob(ctx, job.ID)
		} else {
			_, err = store.FinishJob(ctx, job.ID)
		}
		if err != nil {
			t.Fatal(err)
		}
		return job.ID
	}
	load := func(query string) jobsResponse {
		t.Helper()
		w, _ := doJSON(t, handler, http.MethodGet, "/api/jobs"+query, nil, cookie)
		var page jobsResponse
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil {
			t.Fatalf("jobs: %d", w.Code)
		}
		return page
	}
	runA := create("a", true)
	oldA := create("a", false)
	oldB := create("b", false)
	for i := 0; i < 50; i++ {
		create("b", false)
	}
	all := load("")
	if len(all.Jobs) != 51 || all.Jobs[50].ID != runA || all.NextBefore == "" {
		t.Fatalf("missing active job in %d results", len(all.Jobs))
	}
	a := load("?instanceId=a")
	if len(a.Jobs) != 2 || a.Jobs[0].ID != oldA || a.Jobs[1].ID != runA || a.NextBefore != "" {
		t.Fatal("scope must precede limit")
	}
	b := load("?instanceId=b")
	if len(b.Jobs) != 50 || b.NextBefore != b.Jobs[49].ID {
		t.Fatal("wrong history boundary")
	}
	create("b", false)
	next := load("?instanceId=b&before=" + b.NextBefore)
	if len(next.Jobs) != 1 || next.Jobs[0].ID != oldB || next.NextBefore != "" {
		t.Fatal("unstable history pagination")
	}
	if len(load("?instanceId=a&before="+b.NextBefore).Jobs) != 0 {
		t.Fatal("foreign cursor accepted")
	}
}

func TestJobsAPIPermissionsAndLifecycle(t *testing.T) {
	handler, closeStore := newTestHandler(t)
	defer closeStore()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	created, _ := doJSON(t, handler, http.MethodPost, "/api/users", map[string]string{
		"username": "player",
		"password": "player-password",
		"role":     "user",
	}, adminCookie)
	if created.Code != http.StatusCreated {
		t.Fatalf("create user returned %d: %s", created.Code, created.Body.String())
	}

	login, userCookie := doJSON(t, handler, http.MethodPost, "/api/auth/login", map[string]string{
		"username": "player",
		"password": "player-password",
	}, nil)
	if login.Code != http.StatusOK {
		t.Fatalf("player login returned %d: %s", login.Code, login.Body.String())
	}

	forbiddenCreate, _ := doJSON(t, handler, http.MethodPost, "/api/jobs/test", nil, userCookie)
	if forbiddenCreate.Code != http.StatusForbidden {
		t.Fatalf("ordinary user create job returned %d", forbiddenCreate.Code)
	}

	createdJob, _ := doJSON(t, handler, http.MethodPost, "/api/jobs/test-fail", nil, adminCookie)
	if createdJob.Code != http.StatusAccepted {
		t.Fatalf("create test-fail job returned %d: %s", createdJob.Code, createdJob.Body.String())
	}
	jobID := decodeJobID(t, createdJob.Body.Bytes())
	waitForHTTPJobStatus(t, handler, adminCookie, jobID, "failed")

	adminJobs, _ := doJSON(t, handler, http.MethodGet, "/api/jobs", nil, adminCookie)
	if adminJobs.Code != http.StatusOK {
		t.Fatalf("admin list jobs returned %d: %s", adminJobs.Code, adminJobs.Body.String())
	}

	userJobDetail, _ := doJSON(t, handler, http.MethodGet, "/api/jobs/"+jobID, nil, userCookie)
	if userJobDetail.Code != http.StatusForbidden {
		t.Fatalf("ordinary user read admin job returned %d", userJobDetail.Code)
	}

	logs, _ := doJSON(t, handler, http.MethodGet, "/api/jobs/"+jobID+"/logs", nil, adminCookie)
	if logs.Code != http.StatusOK {
		t.Fatalf("job logs returned %d: %s", logs.Code, logs.Body.String())
	}

	cancel, _ := doJSON(t, handler, http.MethodPost, "/api/jobs/"+jobID+"/cancel", nil, adminCookie)
	if cancel.Code != http.StatusNotImplemented {
		t.Fatalf("cancel returned %d", cancel.Code)
	}
}

func TestJobsAPIIncludesDisplayName(t *testing.T) {
	handler, store, closeStore := newTestHandlerWithStore(t)
	defer closeStore()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	if _, err := store.CreateJob(context.Background(), storage.CreateJobParams{
		Type:        "mod_remote_install",
		DisplayName: "Farm Type Manager (FTM) · mod_remote_install",
		TargetType:  "instance",
		TargetID:    storage.DefaultInstanceID,
	}); err != nil {
		t.Fatalf("create job: %v", err)
	}

	res, _ := doJSON(t, handler, http.MethodGet, "/api/jobs", nil, adminCookie)
	if res.Code != http.StatusOK {
		t.Fatalf("list jobs returned %d: %s", res.Code, res.Body.String())
	}
	var payload struct {
		Jobs []struct {
			Type        string  `json:"type"`
			DisplayName *string `json:"displayName"`
		} `json:"jobs"`
	}
	if err := json.Unmarshal(res.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode jobs: %v", err)
	}
	if len(payload.Jobs) != 1 {
		t.Fatalf("len(jobs) = %d, want 1", len(payload.Jobs))
	}
	if payload.Jobs[0].Type != "mod_remote_install" {
		t.Fatalf("type = %q, want mod_remote_install", payload.Jobs[0].Type)
	}
	if payload.Jobs[0].DisplayName == nil || *payload.Jobs[0].DisplayName != "Farm Type Manager (FTM) · mod_remote_install" {
		t.Fatalf("displayName = %#v, want mod name", payload.Jobs[0].DisplayName)
	}
}

func TestJobResponseExposesOnlySafeLifecycleOperation(t *testing.T) {
	response := makeJobResponse(storage.Job{
		Type:    "stardew_lifecycle",
		Payload: sql.NullString{String: `{"operation":"stop","secret":"must-not-leak"}`, Valid: true},
	})
	if response.Operation == nil || *response.Operation != "stop" {
		t.Fatalf("operation = %#v, want stop", response.Operation)
	}
	encoded, err := json.Marshal(response)
	if err != nil {
		t.Fatal(err)
	}
	var public map[string]any
	if err := json.Unmarshal(encoded, &public); err != nil {
		t.Fatal(err)
	}
	if _, exposed := public["payload"]; exposed {
		t.Fatalf("job payload leaked in response: %s", encoded)
	}
	if operation, ok := public["operation"].(string); !ok || operation != "stop" {
		t.Fatalf("public operation = %#v, want stop", public["operation"])
	}

	for _, job := range []storage.Job{
		{Type: "stardew_lifecycle", Payload: sql.NullString{String: `{"operation":"unknown"}`, Valid: true}},
		{Type: "stardew_lifecycle", Payload: sql.NullString{String: `{`, Valid: true}},
		{Type: "mod_remote_install", Payload: sql.NullString{String: `{"operation":"stop"}`, Valid: true}},
	} {
		if operation := makeJobResponse(job).Operation; operation != nil {
			t.Fatalf("unsafe operation was exposed for %+v: %q", job, *operation)
		}
	}
}

func TestJobsAPILatestLogsReturnsChronologicalTail(t *testing.T) {
	handler, store, closeStore := newTestHandlerWithStore(t)
	defer closeStore()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	job, err := store.CreateJob(context.Background(), storage.CreateJobParams{
		Type:       "test",
		TargetType: "instance",
		TargetID:   storage.DefaultInstanceID,
	})
	if err != nil {
		t.Fatalf("create job: %v", err)
	}
	for index := 1; index <= 5; index++ {
		if _, err := store.AppendJobLog(context.Background(), job.ID, storage.JobLogLevelInfo, fmt.Sprintf("line-%d", index)); err != nil {
			t.Fatalf("append log %d: %v", index, err)
		}
	}

	response, _ := doJSON(t, handler, http.MethodGet, "/api/jobs/"+job.ID+"/logs?latest=true&limit=2", nil, adminCookie)
	if response.Code != http.StatusOK {
		t.Fatalf("latest logs returned %d: %s", response.Code, response.Body.String())
	}
	var payload struct {
		Logs []struct {
			Sequence int64 `json:"sequence"`
		} `json:"logs"`
		HasEarlier bool `json:"hasEarlier"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode latest logs: %v", err)
	}
	if !payload.HasEarlier {
		t.Fatal("expected hasEarlier=true")
	}
	if len(payload.Logs) != 2 || payload.Logs[0].Sequence != 4 || payload.Logs[1].Sequence != 5 {
		t.Fatalf("latest logs = %#v, want sequences 4 and 5", payload.Logs)
	}

	invalid, _ := doJSON(t, handler, http.MethodGet, "/api/jobs/"+job.ID+"/logs?latest=not-a-bool", nil, adminCookie)
	if invalid.Code != http.StatusBadRequest {
		t.Fatalf("invalid latest query returned %d: %s", invalid.Code, invalid.Body.String())
	}
}

func TestModInstallJobDisplayNameUsesModNameFirst(t *testing.T) {
	got := modInstallJobDisplayName("mod_remote_install", sj.NexusModSearchResult{
		ModID: 7286,
		Name:  "Ridgeside Village",
	})
	if got != "Ridgeside Village · mod_remote_install" {
		t.Fatalf("display name = %q, want mod name first", got)
	}
}

func TestAdminCanClearJobCenterWhenNoActiveJobs(t *testing.T) {
	handler, closeStore := newTestHandler(t)
	defer closeStore()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	activeJob, _ := doJSON(t, handler, http.MethodPost, "/api/jobs/test", nil, adminCookie)
	if activeJob.Code != http.StatusAccepted {
		t.Fatalf("create active job returned %d: %s", activeJob.Code, activeJob.Body.String())
	}
	activeJobID := decodeJobID(t, activeJob.Body.Bytes())

	blocked, _ := doJSON(t, handler, http.MethodDelete, "/api/jobs", nil, adminCookie)
	if blocked.Code != http.StatusConflict {
		t.Fatalf("clear with active job returned %d: %s", blocked.Code, blocked.Body.String())
	}

	waitForHTTPJobStatus(t, handler, adminCookie, activeJobID, "succeeded")

	cleared, _ := doJSON(t, handler, http.MethodDelete, "/api/jobs", nil, adminCookie)
	if cleared.Code != http.StatusOK {
		t.Fatalf("clear jobs returned %d: %s", cleared.Code, cleared.Body.String())
	}

	list, _ := doJSON(t, handler, http.MethodGet, "/api/jobs", nil, adminCookie)
	if list.Code != http.StatusOK {
		t.Fatalf("list jobs returned %d: %s", list.Code, list.Body.String())
	}
	var payload struct {
		Jobs []any `json:"jobs"`
	}
	if err := json.Unmarshal(list.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode jobs list: %v", err)
	}
	if len(payload.Jobs) != 0 {
		t.Fatalf("expected no jobs after clear, got %d", len(payload.Jobs))
	}
}

func TestAdminCanClearJobErrorLogs(t *testing.T) {
	handler, closeStore := newTestHandler(t)
	defer closeStore()

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}

	created, _ := doJSON(t, handler, http.MethodPost, "/api/users", map[string]string{
		"username": "player",
		"password": "player-password",
		"role":     "user",
	}, adminCookie)
	if created.Code != http.StatusCreated {
		t.Fatalf("create user returned %d: %s", created.Code, created.Body.String())
	}
	login, userCookie := doJSON(t, handler, http.MethodPost, "/api/auth/login", map[string]string{
		"username": "player",
		"password": "player-password",
	}, nil)
	if login.Code != http.StatusOK {
		t.Fatalf("player login returned %d: %s", login.Code, login.Body.String())
	}

	createdJob, _ := doJSON(t, handler, http.MethodPost, "/api/jobs/test-fail", nil, adminCookie)
	if createdJob.Code != http.StatusAccepted {
		t.Fatalf("create test-fail job returned %d: %s", createdJob.Code, createdJob.Body.String())
	}
	jobID := decodeJobID(t, createdJob.Body.Bytes())
	waitForHTTPJobStatus(t, handler, adminCookie, jobID, "failed")

	blocked, _ := doJSON(t, handler, http.MethodDelete, "/api/jobs/error-logs", nil, userCookie)
	if blocked.Code != http.StatusForbidden {
		t.Fatalf("ordinary user clear error logs returned %d", blocked.Code)
	}

	cleared, _ := doJSON(t, handler, http.MethodDelete, "/api/jobs/error-logs", nil, adminCookie)
	if cleared.Code != http.StatusOK {
		t.Fatalf("clear error logs returned %d: %s", cleared.Code, cleared.Body.String())
	}
	var clearPayload struct {
		Deleted         int64 `json:"deleted"`
		MessagesCleared int64 `json:"messagesCleared"`
	}
	if err := json.Unmarshal(cleared.Body.Bytes(), &clearPayload); err != nil {
		t.Fatalf("decode clear error logs response: %v", err)
	}
	if clearPayload.Deleted == 0 || clearPayload.MessagesCleared == 0 {
		t.Fatalf("expected deleted logs and cleared messages, got %#v", clearPayload)
	}

	detail, _ := doJSON(t, handler, http.MethodGet, "/api/jobs/"+jobID, nil, adminCookie)
	if detail.Code != http.StatusOK {
		t.Fatalf("job detail returned %d: %s", detail.Code, detail.Body.String())
	}
	var detailPayload struct {
		Job struct {
			ErrorMessage *string `json:"errorMessage"`
		} `json:"job"`
	}
	if err := json.Unmarshal(detail.Body.Bytes(), &detailPayload); err != nil {
		t.Fatalf("decode job detail: %v", err)
	}
	if detailPayload.Job.ErrorMessage != nil {
		t.Fatalf("expected errorMessage to be cleared, got %q", *detailPayload.Job.ErrorMessage)
	}

	logs, _ := doJSON(t, handler, http.MethodGet, "/api/jobs/"+jobID+"/logs", nil, adminCookie)
	if logs.Code != http.StatusOK {
		t.Fatalf("job logs returned %d: %s", logs.Code, logs.Body.String())
	}
	var logsPayload struct {
		Logs []struct {
			Level string `json:"level"`
		} `json:"logs"`
	}
	if err := json.Unmarshal(logs.Body.Bytes(), &logsPayload); err != nil {
		t.Fatalf("decode job logs: %v", err)
	}
	for _, logLine := range logsPayload.Logs {
		if logLine.Level == "error" {
			t.Fatal("expected error log lines to be cleared")
		}
	}
}

func TestStardewStateRequiresLogin(t *testing.T) {
	handler, closeStore := newTestHandler(t)
	defer closeStore()

	blocked, _ := doJSON(t, handler, http.MethodGet, "/api/instances/stardew/state", nil, nil)
	if blocked.Code != http.StatusServiceUnavailable {
		t.Fatalf("state before setup returned %d", blocked.Code)
	}

	setup, adminCookie := doJSON(t, handler, http.MethodPost, "/api/setup/admin", map[string]string{
		"username":        "admin",
		"password":        "admin-password",
		"confirmPassword": "admin-password",
	}, nil)
	if setup.Code != http.StatusOK {
		t.Fatalf("setup admin returned %d: %s", setup.Code, setup.Body.String())
	}
	state, _ := doJSON(t, handler, http.MethodGet, "/api/instances/stardew/state", nil, adminCookie)
	if state.Code != http.StatusOK {
		t.Fatalf("state returned %d: %s", state.Code, state.Body.String())
	}
}

func decodeJobID(t *testing.T, body []byte) string {
	t.Helper()
	var payload struct {
		Job struct {
			ID string `json:"id"`
		} `json:"job"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		t.Fatalf("decode job response: %v", err)
	}
	if payload.Job.ID == "" {
		t.Fatal("job id is empty")
	}
	return payload.Job.ID
}

func waitForHTTPJobStatus(t *testing.T, handler http.Handler, cookie *http.Cookie, jobID string, status string) {
	t.Helper()
	deadline := time.Now().Add(7 * time.Second)
	for time.Now().Before(deadline) {
		response, _ := doJSON(t, handler, http.MethodGet, "/api/jobs/"+jobID, nil, cookie)
		if response.Code != http.StatusOK {
			t.Fatalf("get job returned %d: %s", response.Code, response.Body.String())
		}
		var payload struct {
			Job struct {
				Status string `json:"status"`
			} `json:"job"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
			t.Fatalf("decode job status: %v", err)
		}
		if payload.Job.Status == status {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatalf("job %s did not reach %s", jobID, status)
}
