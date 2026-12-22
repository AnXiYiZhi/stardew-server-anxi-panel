package web

import (
	"context"
	"encoding/json"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/config"
	paneldocker "github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/docker"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/registry"
	sj "github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/stardew_junimo"
	sjconfig "github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/stardew_junimo/config"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/jobs"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/static"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/storage"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/updatecheck"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/updater"
)

const serviceName = "stardew-anxi-panel"

// Deps contains the dependencies required by the HTTP layer.
type Deps struct {
	Config             config.Config
	Store              *storage.Store
	Logger             *slog.Logger
	Docker             DockerService
	Jobs               *jobs.Manager
	Registry           *registry.Registry
	UpdateChecker      UpdateChecker
	Updater            UpdaterService
	UpgradeReady       func() error
	FarmCatalogScanner func(string) (sj.FarmCatalogResult, error)
	pendingUploads     *durablePendingUploadStore
}

type UpdateChecker interface {
	Status() updatecheck.Status
	Check(context.Context) updatecheck.Status
}

type UpdaterService interface {
	Capability(context.Context) updater.Capability
	Status() (updater.DryRunStatus, error)
	StartDryRun(context.Context, string) (updater.DryRunStatus, error)
	ApplyStatus() (updater.ApplyStatus, error)
	StartApplyRequest(context.Context, string, string, string) (updater.ApplyStatus, error)
}

type mutationGuard interface {
	BeginMutation() (func(), error)
}

type DockerService interface {
	DockerVersion(ctx context.Context, workDir string) (paneldocker.CommandResult, error)
	ComposeVersion(ctx context.Context, workDir string) (paneldocker.CommandResult, error)
	ComposePs(ctx context.Context, dir string) (paneldocker.ComposePsResult, error)
	ComposeStats(ctx context.Context, dir string) (paneldocker.ComposeStatsResult, error)
	ComposeLogs(ctx context.Context, dir string, opts paneldocker.LogsOptions) (paneldocker.CommandResult, error)
}

type server struct {
	config                    config.Config
	store                     *storage.Store
	logger                    *slog.Logger
	docker                    DockerService
	jobs                      *jobs.Manager
	registry                  *registry.Registry
	pendingUploads            *durablePendingUploadStore
	publicIPResolver          *publicIPResolver
	updateChecker             UpdateChecker
	updater                   UpdaterService
	upgradeReady              func() error
	farmCatalogScanner        func(string) (sj.FarmCatalogResult, error)
	farmPrepareMu             sync.Mutex
	instanceCreateMu          sync.Mutex
	instanceOperationLocks    sync.Map
	saveImportCancelMu        sync.Mutex
	metricsMu                 sync.Mutex
	metricsCache              map[string]resourceMetricsCacheEntry
	metricsFlights            map[string]*resourceMetricsFlight
	resourceStorageMu         sync.Mutex
	resourceStorageCache      resourceStorageSnapshot
	resourceStorageRefreshing bool
	staticOnce                sync.Once
	staticAssets              *staticContentCache
	staticErr                 error
	initialized               atomic.Bool
}

// NewHandler returns the HTTP routes for the panel backend.
func NewHandler(deps Deps) http.Handler {
	handler, err := NewHandlerWithError(deps)
	if err != nil {
		logger := deps.Logger
		if logger == nil {
			logger = slog.Default()
		}
		logger.Error("failed to initialize HTTP handler", "error", err)
		return recoverMiddleware(logger, requestLogMiddleware(logger, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
		})))
	}
	return handler
}

// NewHandlerWithError reads setup state once while constructing the server and
// returns an error if that startup read fails.
func NewHandlerWithError(deps Deps) (http.Handler, error) {
	logger := deps.Logger
	if logger == nil {
		logger = slog.Default()
	}

	dockerClient := deps.Docker
	if dockerClient == nil {
		dockerClient = paneldocker.NewClient(paneldocker.Options{Logger: logger})
	}

	pendingUploads := deps.pendingUploads
	if pendingUploads == nil {
		pendingUploads = newDurablePendingUploadStore()
	}
	s := &server{
		config:             normalizeConfig(deps.Config),
		store:              deps.Store,
		logger:             logger,
		docker:             dockerClient,
		jobs:               deps.Jobs,
		registry:           deps.Registry,
		pendingUploads:     pendingUploads,
		publicIPResolver:   newPublicIPResolver(defaultPublicIPProviders),
		updateChecker:      deps.UpdateChecker,
		updater:            deps.Updater,
		upgradeReady:       deps.UpgradeReady,
		farmCatalogScanner: deps.FarmCatalogScanner,
		metricsCache:       make(map[string]resourceMetricsCacheEntry),
		metricsFlights:     make(map[string]*resourceMetricsFlight),
	}
	if s.farmCatalogScanner == nil {
		s.farmCatalogScanner = sj.ScanFarmCatalog
	}
	if s.updateChecker == nil {
		s.updateChecker = updatecheck.New(updatecheck.Options{
			CurrentVersion: s.config.Version,
			Commit:         s.config.Commit,
			BuildDate:      s.config.BuildDate,
			Logger:         logger,
		})
	}
	if s.updater == nil {
		hostname, _ := os.Hostname()
		s.updater = updater.NewService(updater.ServiceOptions{
			DataDir: s.config.DataDir, ContainerRef: hostname, ContainerDataDir: s.config.DataDir,
			HostInstallDir: s.config.HostInstallDir, HostComposeFile: s.config.HostComposeFile,
			HostDataDir: s.config.HostDataDir, ComposeProject: s.config.ComposeProject, Logger: logger,
			Database: deps.Store, DatabasePath: s.config.DBPath, CurrentVersion: s.config.Version,
		})
	}
	if s.jobs == nil {
		if guard, ok := s.updater.(mutationGuard); ok {
			s.jobs = jobs.NewGuardedManager(deps.Store, logger, guard.BeginMutation)
		} else {
			s.jobs = jobs.NewManager(deps.Store, logger)
		}
	}
	if s.registry == nil {
		s.registry = registry.New()
	}

	initialized, err := s.store.AdminExists(context.Background())
	if err != nil {
		return nil, err
	}
	s.initialized.Store(initialized)

	return recoverMiddleware(logger, requestLogMiddleware(logger, s)), nil
}

func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if !isKnownRequestPath(r.URL.Path) {
		writeError(w, http.StatusNotFound, "not_found", "resource not found")
		return
	}
	if !s.isSetupAllowed(r) {
		if !s.initialized.Load() {
			writeError(w, http.StatusServiceUnavailable, "setup_required", "setup is required before using the panel")
			return
		}
	}

	// A replacement Panel may already answer health probes before the helper
	// decides whether to keep or roll it back. Never acknowledge writes then.
	if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
		if guard, ok := s.updater.(mutationGuard); ok {
			release, err := guard.BeginMutation()
			if err != nil {
				w.Header().Set("Retry-After", "3")
				writeError(w, http.StatusServiceUnavailable, updater.CodeUpdateInProgress, "面板正在切换版本或暂时无法确认写入安全，请稍后重试。")
				return
			}
			defer release()
		}
	}
	s.route(w, r)
}

func (s *server) route(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/api/resources":
		s.handleResourceOverview(w, r)
	case "/health":
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleHealth(w, r)
	case "/api/version":
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleVersion(w, r)
	case "/api/system/update":
		s.handleSystemUpdate(w, r)
	case "/api/system/update/check":
		s.handleSystemUpdateCheck(w, r)
	case "/api/system/update/capability":
		s.handleSystemUpdateCapability(w, r)
	case "/api/system/update/dry-run":
		s.handleSystemUpdateDryRun(w, r)
	case "/api/system/update/apply":
		s.handleSystemUpdateApply(w, r)
	case "/api/system/update/full-stack":
		s.handleFullStackUpdate(w, r)
	case "/api/setup/status":
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleSetupStatus(w, r)
	case "/api/setup/admin":
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleSetupAdmin(w, r)
	case "/api/auth/login":
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleLogin(w, r)
	case "/api/auth/logout":
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleLogout(w, r)
	case "/api/auth/me":
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleMe(w, r)
	case "/api/settings/nexus":
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleNexusSettingsStatus(w, r)
	case "/api/settings/nexus/api-key":
		s.handleNexusAPIKey(w, r)
	case "/api/users":
		s.handleUsers(w, r)
	case "/api/jobs":
		s.handleJobs(w, r)
	case "/api/jobs/error-logs":
		s.handleClearJobErrorLogs(w, r)
	case "/api/jobs/test":
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleTestJob(w, r, false)
	case "/api/jobs/test-fail":
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleTestJob(w, r, true)
	case "/api/instances":
		s.handleInstances(w, r)
	case "/api/games/stardew/installation":
		s.handleStardewGameInstallation(w, r)
	case "/api/audit-logs":
		s.handleAuditLogs(w, r)
	case "/api/health/diagnostics":
		s.handleHealthDiagnostics(w, r)
	case "/api/docker/status":
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleDockerStatus(w, r)
	case "/api/docker/ps":
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleDockerPs(w, r)
	case "/api/docker/logs":
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleDockerLogs(w, r)
	default:
		if strings.HasPrefix(r.URL.Path, "/api/users/") {
			s.handleUserByID(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/jobs/") {
			s.handleJobByID(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/instances/") {
			s.handleInstanceByID(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			writeError(w, http.StatusNotFound, "not_found", "resource not found")
			return
		}
		s.serveStatic(w, r)
	}
}

func (s *server) isSetupAllowed(r *http.Request) bool {
	p := r.URL.Path
	return p == "/health" || p == "/api/setup/status" || p == "/api/setup/admin" || p == "/api/version" ||
		p == "/" || p == "/index.html" || strings.HasPrefix(p, "/assets/") || p == "/favicon.ico"
}

func isKnownRequestPath(p string) bool {
	if p == "/health" || isKnownAPIPath(p) || p == "/" || p == "/index.html" ||
		p == "/favicon.ico" || strings.HasPrefix(p, "/assets/") {
		return true
	}
	switch p {
	case "/games", "/games/stardew", "/games/stardew/install", "/games/stardew/new":
		return true
	default:
		return isKnownInstanceSPAPath(p)
	}
}

func isKnownInstanceSPAPath(p string) bool {
	if !strings.HasPrefix(p, "/instances/") {
		return false
	}
	parts := strings.Split(strings.TrimPrefix(p, "/instances/"), "/")
	if len(parts) < 1 || len(parts) > 2 || !isSafeInstancePathSegment(parts[0]) {
		return false
	}
	if len(parts) == 1 {
		return true
	}
	switch parts[1] {
	case "install", "overview", "server", "saves", "jobs", "players", "player-mods", "mods", "diagnostics", "settings":
		return true
	default:
		return false
	}
}

func isSafeInstancePathSegment(value string) bool {
	if len(value) < 1 || len(value) > 64 {
		return false
	}
	for index, char := range value {
		if (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z') || (char >= '0' && char <= '9') {
			continue
		}
		if index > 0 && (char == '.' || char == '_' || char == '-') {
			continue
		}
		return false
	}
	return true
}

func isKnownAPIPath(p string) bool {
	switch p {
	case "/api/version",
		"/api/resources",
		"/api/system/update",
		"/api/system/update/check",
		"/api/system/update/capability",
		"/api/system/update/dry-run",
		"/api/system/update/apply",
		"/api/system/update/full-stack",
		"/api/setup/status",
		"/api/setup/admin",
		"/api/auth/login",
		"/api/auth/logout",
		"/api/auth/me",
		"/api/settings/nexus",
		"/api/settings/nexus/api-key",
		"/api/users",
		"/api/jobs",
		"/api/jobs/error-logs",
		"/api/jobs/test",
		"/api/jobs/test-fail",
		"/api/instances",
		"/api/games/stardew/installation",
		"/api/audit-logs",
		"/api/health/diagnostics",
		"/api/docker/status",
		"/api/docker/ps",
		"/api/docker/logs":
		return true
	default:
		return strings.HasPrefix(p, "/api/users/") ||
			strings.HasPrefix(p, "/api/jobs/") ||
			strings.HasPrefix(p, "/api/instances/")
	}
}

// isStaticAsset returns true for paths that refer to concrete static assets
// (JS bundles, CSS, images, fonts, favicon). These should return 404 when
// missing rather than falling back to index.html.
func isStaticAsset(p string) bool {
	if strings.HasPrefix(p, "assets/") {
		return true
	}
	switch p {
	case "favicon.ico", "index.html":
		return true
	}
	// Common asset file extensions.
	for _, ext := range []string{".js", ".css", ".png", ".jpg", ".jpeg", ".svg", ".ico", ".woff", ".woff2", ".ttf", ".map"} {
		if strings.HasSuffix(p, ext) {
			return true
		}
	}
	return false
}

// serveStatic serves the embedded frontend build. ServeHTTP admits only known
// SPA routes; missing concrete assets return 404.
func (s *server) serveStatic(w http.ResponseWriter, r *http.Request) {
	s.staticOnce.Do(func() {
		var sub fs.FS
		sub, s.staticErr = fs.Sub(static.FS, "frontend_dist")
		s.staticAssets = &staticContentCache{assets: sub}
	})
	if s.staticErr != nil {
		s.logger.Error("failed to access embedded frontend", "error", s.staticErr)
		writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
		return
	}

	p := strings.TrimPrefix(r.URL.Path, "/")
	if p == "" {
		p = "index.html"
	}

	// Try to serve the requested file.
	if err := s.staticAssets.serve(w, r, p); err == nil {
		return
	}

	// File not found — known asset paths get 404, page routes get SPA fallback.
	if isStaticAsset(p) {
		writeError(w, http.StatusNotFound, "not_found", "资源不存在")
		return
	}

	if err := s.staticAssets.serve(w, r, "index.html"); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "resource not found")
		return
	}
}

func detectContentType(path string, data []byte) string {
	if strings.HasSuffix(path, ".js") {
		return "application/javascript"
	}
	if strings.HasSuffix(path, ".css") {
		return "text/css"
	}
	if strings.HasSuffix(path, ".html") {
		return "text/html; charset=utf-8"
	}
	if strings.HasSuffix(path, ".json") {
		return "application/json"
	}
	if strings.HasSuffix(path, ".svg") {
		return "image/svg+xml"
	}
	if strings.HasSuffix(path, ".png") {
		return "image/png"
	}
	if strings.HasSuffix(path, ".jpg") || strings.HasSuffix(path, ".jpeg") {
		return "image/jpeg"
	}
	if strings.HasSuffix(path, ".ico") {
		return "image/x-icon"
	}
	if strings.HasSuffix(path, ".woff2") {
		return "font/woff2"
	}
	if strings.HasSuffix(path, ".woff") {
		return "font/woff"
	}
	// Fallback to Go's built-in detection.
	return http.DetectContentType(data)
}

func normalizeConfig(cfg config.Config) config.Config {
	if cfg.DataDir == "" {
		cfg.DataDir = config.DefaultDataDir
	}
	if cfg.DBPath == "" {
		cfg.DBPath = cfg.DataDir + "/panel.db"
	}
	if cfg.Version == "" {
		cfg.Version = config.DefaultVersion
	}
	if cfg.PanelMode == "" {
		cfg.PanelMode = config.DefaultPanelMode
	}
	if cfg.DefaultInstanceID == "" {
		cfg.DefaultInstanceID = config.DefaultInstanceID
	}
	if cfg.DefaultDriverID == "" {
		cfg.DefaultDriverID = config.DefaultDriverID
	}
	return cfg
}

type healthResponse struct {
	Status    string         `json:"status"`
	Service   string         `json:"service"`
	Version   string         `json:"version"`
	Commit    string         `json:"commit,omitempty"`
	BuildDate string         `json:"buildDate,omitempty"`
	Database  healthDatabase `json:"database"`
}

type healthDatabase struct {
	Status string `json:"status"`
}

func (s *server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if s.upgradeReady != nil {
		if err := s.upgradeReady(); err != nil {
			writeError(w, http.StatusServiceUnavailable, updater.CodeUpgradePrerequisiteRequired, err.Error())
			return
		}
	}
	statusCode := http.StatusOK
	response := healthResponse{
		Status:    "ok",
		Service:   serviceName,
		Version:   s.config.Version,
		Commit:    s.config.Commit,
		BuildDate: s.config.BuildDate,
		Database: healthDatabase{
			Status: "ok",
		},
	}

	if err := s.store.Ping(r.Context()); err != nil {
		statusCode = http.StatusServiceUnavailable
		response.Status = "degraded"
		response.Database.Status = "error"
		s.logger.Error("database health check failed", "error", err)
	}

	writeJSON(w, statusCode, response)
}

type versionResponse struct {
	Version        string                         `json:"version"`
	Commit         string                         `json:"commit,omitempty"`
	BuildDate      string                         `json:"buildDate,omitempty"`
	RuntimeUpgrade *sjconfig.RuntimeUpgradePolicy `json:"runtimeUpgrade,omitempty"`
}

func (s *server) handleVersion(w http.ResponseWriter, _ *http.Request) {
	response := versionResponse{
		Version:   s.config.Version,
		Commit:    s.config.Commit,
		BuildDate: s.config.BuildDate,
	}
	if policy, err := sjconfig.BuiltInRuntimeUpgradePolicy(); err == nil {
		policy = policy.ForPanelVersion(s.config.Version)
		response.RuntimeUpgrade = &policy
	}
	writeJSON(w, http.StatusOK, response)
}

type errorResponse struct {
	Error errorBody `json:"error"`
}

type errorBody struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Details any    `json:"details,omitempty"`
}

func writeError(w http.ResponseWriter, statusCode int, code string, message string) {
	writeJSON(w, statusCode, errorResponse{
		Error: errorBody{
			Code:    code,
			Message: message,
		},
	})
}

func writeErrorWithDetails(w http.ResponseWriter, statusCode int, code string, message string, details any) {
	writeJSON(w, statusCode, errorResponse{
		Error: errorBody{
			Code:    code,
			Message: message,
			Details: details,
		},
	})
}

func writeJSON(w http.ResponseWriter, statusCode int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(statusCode)
	if err := json.NewEncoder(w).Encode(payload); err != nil {
		slog.Default().Error("failed to write json response", "error", err)
	}
}

func requestLogMiddleware(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		logger.Info("http request", "method", r.Method, "path", r.URL.Path, "duration", time.Since(start).String())
	})
}

func recoverMiddleware(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if value := recover(); value != nil {
				logger.Error("http panic recovered", "panic", value, "method", r.Method, "path", r.URL.Path)
				writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			}
		}()
		next.ServeHTTP(w, r)
	})
}
