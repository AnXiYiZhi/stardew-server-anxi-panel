// QA harness：mock fetch + 真实桌面/紧凑 Stardew Shell，用于状态与响应式布局回归。
import { StrictMode, useState } from 'react'
import { ResourceMonitorQA } from './qa-resource-monitor'
import { createRoot } from 'react-dom/client'
import App from './App'
import './App.css'
import './games/stardew/stardew-theme.css'
import { StardewPanel } from './games/stardew/StardewPanel'
import { StardewMobileShell } from './games/stardew/StardewMobileShell'
import { PanelUpdateProvider } from './games/stardew/PanelUpdateProvider'
import { COMPACT_SHELL_MEDIA_QUERY } from './games/stardew/responsive-layout'
import { useMediaQuery } from './hooks/useMediaQuery'
import type { CurrentUser, ResourceMetricsResponse } from './types'
import { installWorldDeletionQA } from './qa-world-delete'
import { installControlActionOrderQA } from './qa-control-action-order'

const params = new URLSearchParams(location.search)
const SURFACE = params.get('surface') === 'app' ? 'app' : 'shell'
const AUTH = params.get('auth') || 'panel'
const STATE = params.get('state') || 'running'
const SHELL = params.get('shell') || 'desktop'
const UPDATE = params.get('update') || 'latest'
const APPLY = params.get('apply') || ''
const JUNIMO_WORKFLOW = params.get('junimoWorkflow') || ''
const JUNIMO_CONFIG = params.get('junimoConfig') || ''
const JUNIMO_REPAIR = params.get('junimoRepair') || ''
const ROLE = params.get('role') === 'user' ? 'user' : 'admin'
const SAVE_IMPORT_QA = params.get('saveImport') === 'preview'
const PLAYER_MOD_STATE = params.get('playerModState') || 'reported'
const INSTALL_DIAGNOSTIC = params.get('installDiagnostic') || ''
const INSTALL_QA = params.get('installQa') || ''
const INVITE_QA = INSTALL_QA.startsWith('invite-')
const INSTALL_TARGET = INVITE_QA ? 'river-farm' : 'stardew'
const INSTANCE_CATALOG = params.get('instances') || 'multi'
const CATALOG_DELAY_MS = params.get('catalogDelay') === 'slow' ? 1600 : 0
const INITIAL_ROUTE = params.get('route')
const STEAM_INVITE_ENABLED = params.get('steamInvite') === 'enabled'
const inviteSetupByWorld = new Map<string, boolean>()
if (params.get('steamInviteSetup') === 'visible') {
  inviteSetupByWorld.set(INITIAL_ROUTE?.match(/^\/instances\/([^/]+)/)?.[1] ?? 'stardew', true)
}
if (SURFACE === 'app' && INITIAL_ROUTE?.startsWith('/')) window.history.replaceState(null, '', INITIAL_ROUTE)
if (JUNIMO_WORKFLOW === 'race-retry' || JUNIMO_WORKFLOW === 'rollback-failed' || JUNIMO_CONFIG === 'repairable') window.confirm = () => true

const now = new Date('2025-05-21T14:28:36+08:00')
const iso = (mins: number) => new Date(now.getTime() - mins * 60000).toISOString()

const diagnosticBase = {
  status: 'installed', requiredFiles: 'ok', compose: 'ready', image: 'available',
  serverContainer: 'stopped',
  control: { static: 'match', runtime: 'not_observed', expectedVersion: '0.3.1' },
  recommendedAction: 'retry_start', checkedAt: now.toISOString(),
} as const
const installationDiagnostic = INSTALL_DIAGNOSTIC === 'installed-error'
  ? diagnosticBase
  : INSTALL_DIAGNOSTIC === 'control-mismatch'
    ? { ...diagnosticBase, control: { ...diagnosticBase.control, runtime: 'mismatch' as const, observedVersion: '0.3.0' }, recommendedAction: 'diagnose' as const }
    : INSTALL_DIAGNOSTIC === 'missing-files'
      ? { ...diagnosticBase, status: 'incomplete' as const, requiredFiles: 'missing' as const, recommendedAction: 'repair_install' as const }
      : INSTALL_DIAGNOSTIC === 'not-installed'
        ? { ...diagnosticBase, status: 'not_installed' as const, requiredFiles: 'unknown' as const, compose: 'missing' as const, image: 'missing' as const, serverContainer: 'missing' as const, control: { static: 'missing' as const, runtime: 'not_observed' as const, expectedVersion: '0.3.1' }, recommendedAction: 'install' as const }
        : undefined
const instanceStateFixture = {
  instanceId: 'stardew', driverId: 'stardew_junimo', name: 'AnxiFarm', state: STATE,
  stateMessage: INSTALL_DIAGNOSTIC === 'installed-error' ? 'Control 启动超时；游戏文件仍完整，可重试启动。' : null,
  driverPhase: INSTALL_DIAGNOSTIC === 'installed-error' ? 'control_runtime_start_timeout' : STATE,
  updatedAt: iso(2), installationDiagnostic,
  steamInviteEnabled: STEAM_INVITE_ENABLED,
  steamInviteAuthState: STEAM_INVITE_ENABLED ? 'ready' : 'disabled',
}

const baseInstanceListFixture = [
  {
    isDefault: true,
    id: 'stardew', driverId: 'stardew_junimo', driverName: 'Stardew Valley (Junimo)', name: '青禾农场',
    state: STATE, stateMessage: null, driverPhase: STATE, createdAt: iso(90_000), updatedAt: iso(2),
  },
  {
    id: 'river-farm', driverId: 'stardew_junimo', driverName: 'Stardew Valley (Junimo)', name: '河湾农场',
    isDefault: false,
    state: 'save_required', stateMessage: '请创建或导入存档', driverPhase: 'instance_ready', createdAt: iso(40_000), updatedAt: iso(1_440),
  },
]
if (params.get('worldNames') === 'mixed') {
  baseInstanceListFixture[0].name = 'Stardew Valley'
  instanceStateFixture.name = baseInstanceListFixture[0].name
  baseInstanceListFixture[1].name = '第二个世界名称很长也不应该撑高卡片'.repeat(2)
}
const instanceListFixture = {
  instances: INSTANCE_CATALOG === 'many'
    ? [
        ...baseInstanceListFixture,
        ...['森林农场', '海风农场', '山顶农场', '四角农场'].map((name, index) => ({
          id: `qa-world-${index + 3}`,
          isDefault: false,
          driverId: 'stardew_junimo',
          driverName: 'Stardew Valley (Junimo)',
          name,
          state: index % 2 === 0 ? 'running' : 'stopped',
          stateMessage: null,
          driverPhase: index % 2 === 0 ? 'running' : 'stopped',
          createdAt: iso(30_000 - index * 1_000),
          updatedAt: iso(60 + index * 120),
        })),
      ]
    : INSTANCE_CATALOG === 'single'
      ? [baseInstanceListFixture[0]]
      : baseInstanceListFixture,
}

const players = [
  { name: 'AnxiPlayer', role: 'host', isHost: true, locationDisplayName: '农场 · 春季 12 日', tileX: 64, tileY: 11, uniqueMultiplayerId: '7f9a2b10', status: 'online', ping: 36, farmMoney: 128640, personalMoney: 28230, onlineSeconds: 8000 },
  { name: '小鸡快跑', locationDisplayName: '温室', tileX: 12, tileY: 30, uniqueMultiplayerId: '3c2e9d55', status: 'online', ping: 48, farmMoney: 52310, personalMoney: 41780, onlineSeconds: 6420, modRiskFlags: ['cjb'] },
  { name: '星露谷旅人', locationDisplayName: '矿洞湖', uniqueMultiplayerId: 'a1b7c3f8', status: 'online', ping: 62, farmMoney: 34820, personalMoney: 29150, onlineSeconds: 3480 },
  { name: 'WinterBreeze', locationDisplayName: '等待加入…', uniqueMultiplayerId: 'd4e5f6a1', status: 'waiting', ping: null },
  { name: 'PendingGuest', locationDisplayName: '登录中…', uniqueMultiplayerId: 'f2a8c410', status: 'online', isAuthenticated: false, ping: 50, modRiskFlags: ['cjb'] },
]

const recentPlayerEvents = [
  { id: 'evt-1', type: 'joined', playerName: '小鸡快跑', uniqueMultiplayerId: '3c2e9d55', locationDisplayName: '温室', at: iso(6), message: '小鸡快跑 加入了服务器。' },
  { id: 'evt-2', type: 'seen', playerName: 'AnxiPlayer', uniqueMultiplayerId: '7f9a2b10', isHost: true, locationDisplayName: '农场', at: iso(18), message: '首次记录玩家 AnxiPlayer 在线。' },
  { id: 'evt-3', type: 'joined', playerName: '星露谷旅人', uniqueMultiplayerId: 'a1b7c3f8', locationDisplayName: '矿洞湖', at: iso(44), message: '星露谷旅人 加入了服务器。' },
  { id: 'evt-4', type: 'left', playerName: 'WinterBreeze', uniqueMultiplayerId: 'd4e5f6a1', locationDisplayName: '巴士站', at: iso(1440), message: 'WinterBreeze 离开了服务器。' },
  { id: 'evt-5', type: 'joined', playerName: 'JunimoGuest', uniqueMultiplayerId: 'e7f8a9b0', locationDisplayName: '鹈鹕镇', at: iso(2880), message: 'JunimoGuest 加入了服务器。' },
  { id: 'evt-6', type: 'left', playerName: 'JunimoGuest', uniqueMultiplayerId: 'e7f8a9b0', locationDisplayName: '鹈鹕镇', at: iso(2940), message: 'JunimoGuest 离开了服务器。' },
]

const playerModItems = [
  { result: 'version_mismatch', uniqueId: 'Pathoschild.SMAPI', name: 'SMAPI', serverVersion: '4.1.10', clientVersion: '4.1.9-beta-build-with-a-very-long-version-suffix', syncKind: 'client_required', riskFlags: [] },
  { result: 'missing_on_client', uniqueId: 'Pathoschild.ContentPatcher', name: 'Content Patcher', serverVersion: '2.6.3', syncKind: 'client_required', riskFlags: [] },
  { result: 'match', uniqueId: 'AnXiYiZhi.StardewAnxiPanel.Control', name: 'Stardew Anxi Panel Control', serverVersion: '1.0.0', clientVersion: '1.0.0', syncKind: 'server_only', riskFlags: [] },
  { result: 'client_only', uniqueId: 'JunimoHost.Server', name: 'JunimoServer', clientVersion: '1.5.0', riskFlags: [] },
  { result: 'match', uniqueId: 'Example.SharedUtility', name: '超长名称测试 Mod（用于验证窄屏下可以自然折行而不撑破页面）', serverVersion: '1.0.0', clientVersion: '1.0.0', syncKind: 'client_required', riskFlags: [] },
  { result: 'client_only', uniqueId: 'CJBok.CheatsMenu', name: 'CJB Cheats Menu', clientVersion: '1.37.4', riskFlags: ['cjb'] },
  { result: 'client_only', uniqueId: 'CJBOK.CHEATSMENU', name: '重复的 CJB 条目', clientVersion: '1.37.4', riskFlags: ['cjb'] },
  { result: 'client_only', uniqueId: 'Example.ClientQualityOfLife', name: 'Client Quality of Life', clientVersion: '2026.08.06-preview+build.1234567890', riskFlags: [] },
]

const playerModDetails = PLAYER_MOD_STATE === 'pending' || PLAYER_MOD_STATE === 'unavailable'
  ? {
      instanceId: 'stardew', uniqueMultiplayerId: '3c2e9d55', hasSmapi: PLAYER_MOD_STATE === 'pending',
      mods: null, contextStatus: PLAYER_MOD_STATE, reportedAt: null, serverContext: null,
      comparison: { status: 'unavailable', unavailableReason: 'context_not_reported', items: [], summary: { match: 0, missingOnClient: 0, clientOnly: 0, versionMismatch: 0 } },
      riskFlags: [],
    }
  : {
      instanceId: 'stardew', uniqueMultiplayerId: '3c2e9d55', hasSmapi: true,
      gameVersion: '1.6.15', apiVersion: '4.1.9-beta-build-with-a-very-long-version-suffix',
      mods: [], contextStatus: PLAYER_MOD_STATE === 'stale' ? 'stale' : 'reported', reportedAt: iso(5), updatedAt: iso(1),
      serverContext: { gameVersion: '1.6.15', apiVersion: '4.1.10', generatedAt: iso(1), loadedMods: [] },
      comparison: PLAYER_MOD_STATE === 'stale'
        ? { status: 'unavailable', unavailableReason: 'stale', items: [], summary: { match: 0, missingOnClient: 0, clientOnly: 0, versionMismatch: 0 } }
        : { status: 'available', items: playerModItems, summary: { match: 2, missingOnClient: 1, clientOnly: 4, versionMismatch: 1 } },
      riskFlags: ['cjb'],
    }

const jobs = [
  { id: 'job_01JH8A3K7M2QZ8S1', type: 'save_auto', displayName: '存档自动保存', status: 'running', targetType: 'instance', targetId: 'stardew', createdBy: 1, createdAt: iso(3), startedAt: iso(3), finishedAt: null, errorMessage: null, updatedAt: iso(0) },
  { id: 'job_01JH7YB3VQ1J9R4C', type: 'mod_update_check', displayName: '模组更新检查', status: 'succeeded', targetType: 'instance', targetId: 'stardew', createdBy: 1, createdAt: iso(16), startedAt: iso(16), finishedAt: iso(15), errorMessage: null, updatedAt: iso(15) },
  { id: 'job_01JH6W3M9Z2D8K1E', type: 'player_backup', displayName: '玩家数据备份', status: 'succeeded', targetType: 'instance', targetId: 'stardew', createdBy: 1, createdAt: iso(30), startedAt: iso(30), finishedAt: iso(29), errorMessage: null, updatedAt: iso(29) },
  { id: 'job_01JH5T3N6B9F2P7Q', type: 'log_cleanup', displayName: '日志清理', status: 'succeeded', targetType: 'instance', targetId: 'stardew', createdBy: 1, createdAt: iso(56), startedAt: iso(56), finishedAt: iso(55), errorMessage: null, updatedAt: iso(55) },
  { id: 'job_01JH4R3V8D1M6J2P', type: 'mod_remote_install', displayName: '模组安装：UI Info Suite 2', status: 'failed', targetType: 'instance', targetId: 'stardew', createdBy: 1, createdAt: iso(126), startedAt: iso(126), finishedAt: iso(125), errorMessage: '下载失败', updatedAt: iso(125) },
  { id: 'job_01JH3P3Q7K2S9M4T', type: 'server_restart', displayName: '服务器重启', status: 'succeeded', targetType: 'instance', targetId: 'stardew', createdBy: 1, createdAt: iso(160), startedAt: iso(160), finishedAt: iso(159), errorMessage: null, updatedAt: iso(159) },
  { id: 'job_01JH2L3B6F9Q1N8D', type: 'save_repair', displayName: '存档修复', status: 'failed', targetType: 'instance', targetId: 'stardew', createdBy: 1, createdAt: iso(247), startedAt: iso(247), finishedAt: iso(246), errorMessage: '存档损坏', updatedAt: iso(246) },
]

let qaInstallJobId = 'job_qa_stardew_install'
let qaGuardRejected = false
let qaInstallPhase = INVITE_QA ? (INSTALL_QA === 'invite-mobile' ? 'steam_guard_mobile_required' : 'steam_guard_required') : INSTALL_QA === 'guard-code' ? 'steamcmd_guard_required' : INSTALL_QA === 'auth-method' ? 'auth_method_required' : 'game_downloading'
let qaInstallJob = INVITE_QA || INSTALL_QA === 'progress' || INSTALL_QA === 'auth-method' || INSTALL_QA === 'guard-code' || INSTALL_QA === 'bad-password' ? {
  id: qaInstallJobId,
  type: INVITE_QA ? 'stardew_steam_auth' : 'stardew_install',
  displayName: '安装星露谷物语',
  status: INSTALL_QA === 'bad-password' || INSTALL_QA === 'invite-retry' ? 'failed' : 'running',
  targetType: 'instance',
  targetId: INSTALL_TARGET,
  createdBy: 1,
  createdAt: iso(4),
  startedAt: iso(4),
  finishedAt: null,
  errorMessage: null,
  updatedAt: iso(0),
} : null
const installFailureLogs: Record<string, string> = {
  password: '[steamcmd] ERROR (Invalid Password)',
  guard: '[steamcmd] That Steam Guard code was invalid.',
  disk: '[steamcmd] ERROR! Failed to write game files: no space left on device',
  dns: '[steamcmd] Download failed: lookup download.invalid: no such host',
  unknown: '[steamcmd] Unrecognized installer failure',
}
let qaInstallLogs = INSTALL_QA === 'bad-password'
  ? [{ id: 1, jobId: qaInstallJobId, sequence: 1, level: 'info', message: installFailureLogs[params.get('failureCase') ?? 'password'] ?? installFailureLogs.password, createdAt: iso(0) }]
  : INSTALL_QA === 'auth-method'
  ? [{ id: 1, jobId: qaInstallJobId, sequence: 1, level: 'info', message: '[steam] Waiting for login method choice', createdAt: iso(0) }]
  : [
      { id: 1, jobId: qaInstallJobId, sequence: 1, level: 'info', message: '[steam] Downloading app 413150', createdAt: iso(3) },
      { id: 2, jobId: qaInstallJobId, sequence: 2, level: 'info', message: '[steam] Progress: 42/100 files - 4.2 GB/10 GB (42%)', createdAt: iso(0) },
    ]

const saves = {
  activeSaveName: 'AnxiFarm',
  saves: [
    { name: 'AnxiFarm', farmerName: 'AnxiPlayer', farmName: 'AnxiFarm', gameYear: 1, gameSeason: 'spring', gameDay: 12, farmType: '标准农场', fileSizeBytes: 24.6 * 1048576, modifiedAt: iso(0), isActive: true },
    { name: 'GreenFarm', farmerName: '', farmName: 'GreenFarm', gameYear: 1, gameSeason: 'spring', gameDay: 10, farmType: '标准农场', fileSizeBytes: 21.3 * 1048576, modifiedAt: iso(1440) },
    { name: 'SunnyDay', farmName: 'SunnyDay', gameYear: 1, gameSeason: 'summer', gameDay: 5, farmType: '河边农场', fileSizeBytes: 18.7 * 1048576, modifiedAt: iso(2880) },
    { name: 'MoonLight', farmName: 'MoonLight', gameYear: 1, gameSeason: 'fall', gameDay: 8, farmType: '森林农场', fileSizeBytes: 22.1 * 1048576, modifiedAt: iso(4320) },
  ],
}

const qaModNames = ['Content Patcher', 'SpaceCore', 'Custom Companions', 'UI Info Suite 2', 'Lookup Anything']
const qaModUniqueIDs = ['Pathoschild.ContentPatcher', 'spacechase0.SpaceCore', 'PeacefulEnd.CustomCompanions', 'Annosz.UiInfoSuite2', 'Pathoschild.LookupAnything']
const qaModPictures = [
  '/assets/stardew/ui/icons/icon_nav_install_package_image2.png',
  '/assets/stardew/ui/icons/icon_nav_settings_gear_image2.png',
  '/assets/stardew/ui/icons/icon_nav_mods.png',
]
const mods = {
  restartRequired: false,
  mods: Array.from({ length: 37 }, (_, i) => ({
    id: `mod_${i}`,
    uniqueId: qaModUniqueIDs[i] ?? `Author.Mod${i}`,
    name: qaModNames[i] ?? `示例模组 ${i + 1}`,
    version: i < 2 ? '1.0.0' : '2.3.1',
    author: i < 5 ? 'Pathoschild' : 'Junimo Studio',
    folderName: qaModNames[i]?.replaceAll(' ', '') ?? `Mod${i}`,
    enabled: i % 9 !== 0,
    canToggle: true,
    syncKind: i % 3 === 0 ? 'server_only' : i % 3 === 1 ? 'client_required' : 'unknown',
    builtIn: false,
    pictureUrl: qaModPictures[i % qaModPictures.length],
    updateKeys: [`Nexus:${1900 + i}`],
    nexusModId: i === 0 ? 1915 : (i === 1 ? 1348 : 1900 + i),
    dependencies: i === 2
      ? [{ uniqueId: 'spacechase0.SpaceCore', minimumVersion: '1.20.0', required: true, installed: true, enabled: false, installedVersion: '1.19.0', satisfied: false, status: 'disabled' }]
      : [],
  })),
}

const modUpdates = {
  status: 'ok',
  checkedAt: iso(3),
  cached: false,
  eligibleCount: 37,
  skippedCount: 0,
  updates: [
    { id: 'mod_0', uniqueId: 'Pathoschild.ContentPatcher', name: 'Content Patcher', folderName: 'ContentPatcher', currentVersion: '1.0.0', latestVersion: '2.7.2', url: 'https://www.nexusmods.com/stardewvalley/mods/1915' },
    { id: 'mod_1', uniqueId: 'spacechase0.SpaceCore', name: 'SpaceCore', folderName: 'SpaceCore', currentVersion: '1.0.0', latestVersion: '1.28.1', url: 'https://www.nexusmods.com/stardewvalley/mods/1348' },
  ],
}

const health = {
  status: 'ok',
  checks: [
    { name: 'Docker 服务', status: 'ok', message: 'Docker 服务正在运行' },
    { name: 'Docker Compose', status: 'ok', message: '版本 2.24.6' },
    { name: '数据目录', status: 'ok', message: '/data/stardew | 可用 215.8 GB' },
    { name: '实例目录', status: 'ok', message: '/data/stardew/instances/AnxiFarm' },
    { name: 'Compose 文件', status: 'ok', message: 'docker-compose.yml 存在' },
    { name: '启动存档', status: 'ok', message: 'AnxiFarm (GreenFarm_春季第12天)' },
  ],
}

const metrics: ResourceMetricsResponse = {
  instanceId: 'stardew', service: 'stardew',
  machine: { scope: 'machine', timestamp: now.toISOString(), cpuCount: 8, cpuPercent: 32, memoryPercent: 54, memoryUsedBytes: 8.6 * 1024 ** 3, memoryTotalBytes: 16 * 1024 ** 3, diskPercent: 11.3, diskUsedBytes: 105 * 1024 ** 3, diskTotalBytes: 932 * 1024 ** 3, containerRunning: false },
  sample: { scope: 'world', timestamp: now.toISOString(), cpuCount: 8, cpuCores: 1, cpuPercent: 12.5, memoryPercent: 15, memoryUsedBytes: 2.4 * 1073741824, memoryLimitBytes: 8 * 1073741824, memoryTotalBytes: 16 * 1073741824, storageUsedBytes: 3.8 * 1073741824, diskPercent: null, containerRunning: true },
}
switch (params.get('worldResources')) {
  case 'missing-machine': metrics.machine = undefined; break
  case 'missing-world': metrics.sample = { ...metrics.sample, cpuPercent: null, memoryPercent: null, storageUsedBytes: null }; break
  case 'stopped': metrics.sample = { ...metrics.sample, cpuPercent: null, memoryPercent: null, containerRunning: false, containerState: 'stopped' }; break
  case 'zero':
    metrics.sample = { ...metrics.sample, cpuPercent: 0, cpuCores: 0, memoryPercent: 0, memoryUsedBytes: 0, storageUsedBytes: 0 }
    metrics.machine = { ...metrics.machine!, cpuPercent: 0, memoryPercent: 0, memoryUsedBytes: 0, diskPercent: 0, diskUsedBytes: 0 }
    break
  case 'full':
    metrics.sample = { ...metrics.sample, cpuPercent: 100, cpuCores: 8, memoryPercent: 100, memoryUsedBytes: 16 * 1024 ** 3, storageUsedBytes: 932 * 1024 ** 3 }
    metrics.machine = { ...metrics.machine!, cpuPercent: 100, memoryPercent: 100, memoryUsedBytes: 16 * 1024 ** 3, diskPercent: 100, diskUsedBytes: 932 * 1024 ** 3 }
    break
  case 'sampling-skew': metrics.sample = { ...metrics.sample, cpuPercent: 40, cpuCores: 3.2 }; break
}

const users = {
  users: [
    { id: 1, username: '管理员', role: 'admin', isSuperAdmin: true, isActive: true, createdAt: iso(9000), updatedAt: iso(3), lastLoginAt: iso(3) },
    { id: 2, username: 'junimo', role: 'admin', isSuperAdmin: false, isActive: true, createdAt: iso(9000), updatedAt: iso(300), lastLoginAt: iso(300) },
    { id: 3, username: 'player_one', role: 'user', isSuperAdmin: false, isActive: true, createdAt: iso(9000), updatedAt: iso(1000), lastLoginAt: iso(1000) },
    { id: 4, username: 'farmer_cat', role: 'user', isSuperAdmin: false, isActive: false, createdAt: iso(9000), updatedAt: iso(4000), lastLoginAt: iso(4000) },
    { id: 5, username: 'test_user', role: 'user', isSuperAdmin: false, isActive: true, createdAt: iso(9000), updatedAt: iso(2000), lastLoginAt: iso(2000) },
  ],
}

const audit = {
  total: 126, limit: 50, offset: 0,
  logs: Array.from({ length: 7 }, (_, i) => ({ id: 200 - i, actorUserId: 1, actorName: i % 2 ? 'junimo' : '管理员', action: ['登录面板', '更新用户角色', '安装模组', '修改服务器配置', '备份存档', '登录面板', '清理日志'][i], targetType: 'system', targetId: '—', metadataJson: '{}', ipAddress: '127.0.0.1', userAgent: '', createdAt: iso(i * 30) })),
}

const consoleCommands = { commands: [ { name: 'help', description: '显示帮助' }, { name: 'save', description: '保存存档' } ] }
const controlCommandHistory = {
  commands: [
    {
      commandId: 'cmd_qa_broadcast_01', instanceId: 'stardew', commandType: 'broadcast',
      targetType: 'server', targetLabel: '全服', actorUserId: 1, actorUsername: '管理员',
      status: 'succeeded', resultSupported: true, resultMessage: '消息已交给游戏聊天系统。',
      submittedAt: iso(12), completedAt: iso(12), updatedAt: iso(12),
    },
    {
      commandId: 'cmd_qa_warp_home_02', instanceId: 'stardew', commandType: 'warp-home',
      targetType: 'player', targetId: '3c2e9d55', targetLabel: '小鸡快跑', actorUserId: 1,
      actorUsername: '管理员', status: 'failed', resultSupported: true,
      errorCode: 'player_not_found', resultMessage: '目标玩家当前不在线。',
      submittedAt: iso(32), completedAt: iso(31), updatedAt: iso(31),
    },
    {
      commandId: 'cmd_qa_save_now_03', instanceId: 'stardew', commandType: 'save-now',
      targetType: 'server', targetLabel: '当前存档', actorUserId: 1, actorUsername: '管理员',
      status: 'succeeded', resultSupported: true, resultMessage: '游戏内保存已确认完成。',
      submittedAt: iso(52), completedAt: iso(51), updatedAt: iso(51),
    },
    {
      commandId: 'cmd_qa_kick_04', instanceId: 'stardew', commandType: 'kick',
      targetType: 'player', targetId: 'f2a8c410', targetLabel: 'PendingGuest', actorUserId: 1,
      actorUsername: '管理员', status: 'dispatched', resultSupported: true,
      resultMessage: '踢出指令已发送。', submittedAt: iso(72), updatedAt: iso(72),
    },
    {
      commandId: 'cmd_qa_approve_auth_05', instanceId: 'stardew', commandType: 'approve-auth',
      targetType: 'player', targetId: 'f2a8c410', targetLabel: 'PendingGuest', actorUserId: 1,
      actorUsername: '管理员', status: 'succeeded', resultSupported: true,
      resultMessage: '玩家认证已批准。', submittedAt: iso(92), completedAt: iso(91), updatedAt: iso(91),
    },
    {
      commandId: 'cmd_qa_ban_06', instanceId: 'stardew', commandType: 'ban',
      targetType: 'player', targetId: 'd4e5f6a1', targetLabel: 'WinterBreeze', actorUserId: 1,
      actorUsername: '管理员', status: 'failed', resultSupported: true,
      errorCode: 'player_offline', resultMessage: '目标玩家当前离线。',
      submittedAt: iso(112), completedAt: iso(111), updatedAt: iso(111),
    },
    {
      commandId: 'cmd_qa_joja_07', instanceId: 'stardew', commandType: 'enable-joja',
      targetType: 'server', targetLabel: '当前存档', actorUserId: 1, actorUsername: '管理员',
      status: 'expired', resultSupported: true, resultMessage: '结果等待超时，请结合游戏状态确认。',
      submittedAt: iso(132), completedAt: iso(131), updatedAt: iso(131),
    },
  ],
}
const backups = {
  backups: Array.from({ length: 5 }, (_, i) => {
    const gameDay = 12 - i
    return {
      name: `auto_AnxiFarm_${String(gameDay).padStart(6, '0')}.zip`,
      saveName: 'AnxiFarm',
      kind: 'auto',
      size: (24.6 - i * 0.3) * 1048576,
      createdAt: iso((i + 1) * 1440),
      farmName: 'AnxiFarm',
      farmerName: 'AnxiPlayer',
      gameYear: 1,
      gameSeason: 'spring',
      gameDay,
      gameDayOrdinal: gameDay,
    }
  }),
}
const backupPolicy = { policy: { gameSaveBackups: true, retainGameDays: 5 } }
const restartSchedule = { schedule: { instanceId: 'stardew', enabled: false, shutdownTime: '04:00', startupTime: '04:10', timezone: 'Asia/Shanghai', warningMinutes: [10, 5, 1], backupBeforeShutdown: true, skipIfPlayersOnline: true } }
const passwordStatus = {
  enabled: params.get('playerAuth') !== 'disabled',
  authenticatedCount: 3,
  pendingCount: 1,
  timeoutSeconds: 60,
  maxAttempts: 3,
  passwordBridgeAvailable: true,
  configuredMode: 'role',
  configuredRevision: 'qa-player-auth-v2',
  runtimeMode: 'global',
  runtimeRevision: 'qa-player-auth-v1',
  restartRequired: true,
  rolePasswordPatchReady: true,
}
const playerAuthConfig = {
  mode: 'role',
  revision: 'qa-player-auth-v2',
  timeoutSeconds: 120,
  maxAttempts: 5,
  roles: [
    { roleId: '100000000000001', name: '春日茶', configured: true, credentialStatus: 'configured', status: 'online' },
    { roleId: '100000000000002', name: '矿洞夜猫', configured: false, credentialStatus: 'waiting', status: 'offline' },
    { roleId: '100000000000003', name: '河畔木匠', configured: true, credentialStatus: 'configured', status: 'offline' },
  ],
  configuredRoleCount: 2,
  unconfiguredRoleCount: 1,
  credentialErrorCount: 0,
  orphanedRoleCount: 0,
  roleCredentialStoreReady: true,
  runtimeMode: 'global',
  runtimeRevision: 'qa-player-auth-v1',
  restartRequired: true,
  rolePasswordPatchReady: true,
}
const nexusSettings = { configured: true, hasApiKey: true, extensionConnected: true }
const vncConfig = { vncPort: '24643' }
const rendering = { fps: 30 }
const serverPassword = { serverPassword: '' }
const serverRuntimeSettings = { maxPlayers: 16, cabinStrategy: 'None', existingCabinBehavior: 'KeepExisting', networkBroadcastPeriod: 1 }
const panelUpdate = {
  currentVersion: '0.1.14', currentCommit: '3f7a9c2', currentBuildDate: '2026-07-13T12:00:00Z',
  latestVersion: UPDATE === 'available' ? 'v0.1.15' : 'v0.1.14',
  updateAvailable: UPDATE === 'available',
  releaseUrl: 'https://github.com/anxiyizhi/stardew-server-anxi-panel/releases/tag/v0.1.15',
  publishedAt: '2026-07-12T08:00:00Z', checkedAt: '2026-07-13T12:00:00Z',
  checkStatus: UPDATE === 'error' ? 'error' : 'ok', checkError: UPDATE === 'error' ? '访问 GitHub Release 失败' : '',
}
const applyStatus = APPLY ? {
  updateId: 'qa-panel-update', phase: APPLY === 'offline' || APPLY === 'reconnect-success' ? 'recreating' : APPLY, progress: APPLY === 'backing_up' ? 15 : APPLY === 'pulling' ? 35 : APPLY === 'recreating' || APPLY === 'offline' || APPLY === 'reconnect-success' ? 65 : APPLY === 'waiting_health' ? 82 : APPLY === 'rolling_back' ? 88 : 100,
  fromVersion: '0.1.14', toVersion: '0.1.15', originalImage: '', originalDigest: '', selectedImage: '', selectedDigest: '', errorCode: APPLY === 'failed_rolled_back' ? 'health_check_failed' : '', error: APPLY === 'failed_rolled_back' ? '新版本未通过健康检查' : '', result: APPLY === 'succeeded' ? '面板升级并验收成功' : APPLY === 'failed_rolled_back' ? '已自动恢复并验收旧面板' : '', logs: [], startedAt: iso(5), updatedAt: iso(0), finishedAt: APPLY === 'succeeded' || APPLY === 'failed_rolled_back' ? iso(0) : null,
} : null
const dryRunStatus = {
  id: 'qa-dry-run', phase: 'succeeded', targetVersion: '0.1.15', targetImage: 'ghcr.io/anxiyizhi/stardew-server-anxi-panel:0.1.15',
  capability: { supported: true, reason: '标准 Compose 部署可安全升级', code: 'supported', composeProject: 'anxi-panel', composeFile: '', installDir: '', currentContainer: 'anxi-panel', currentImage: 'ghcr.io/anxiyizhi/stardew-server-anxi-panel:0.1.14', dataMount: '', dockerAvailable: true, composeAvailable: true },
  logs: [], startedAt: iso(3), updatedAt: iso(0), finishedAt: iso(0), errorCode: '', error: '',
}
const junimoRepairPlan = JUNIMO_CONFIG === 'repairable' ? {
  actionAvailable: true, action: 'repair', code: 'repairable/legacy_candidates',
  title: '检测到可证明来源的历史候选配置',
  detection: '检测到可信旧版候选列表；主镜像与版本字段一致。',
  method: '私有备份原 .env，仅规范化可信候选镜像列表；复检通过后执行完整预检并继续升级。',
  buttonLabel: '修复：规范配置并升级',
  steps: ['确认主镜像与版本一致', '备份并规范配置', '完整预检后升级'], attempts: 0, maxAttempts: 3,
} : JUNIMO_WORKFLOW === 'rollback-failed' ? {
  actionAvailable: true, action: 'repair', code: 'repair/rollback_failed',
  title: '自动回滚未完成，但原事务材料可验证',
  detection: '已精确匹配 rollback_failed 状态、恢复清单和全部私有备份摘要。',
  method: '按原事务清单幂等恢复旧版并验收；成功后重新检测配置、执行完整预检，再创建新的升级事务。',
  buttonLabel: '修复：恢复旧版后升级',
  steps: ['校验恢复材料', '恢复并验收旧版', '完整预检后创建新升级事务'], attempts: 0, maxAttempts: 3,
} : JUNIMO_REPAIR === 'safe-retry' ? {
  actionAvailable: true, action: 'repair', code: 'repair/safe_retry',
  title: '上次失败已安全恢复旧版，可重新检测后重试',
  detection: '旧版本和原运行状态已经验收，目标仍是当前推荐版本。',
  method: '重新检查 Docker、镜像 digest 与健康状态后，以新事务重试升级。',
  buttonLabel: '修复：重新预检并升级',
  steps: ['核对旧版终态', '完整重新预检', '以新事务升级'], attempts: 1, maxAttempts: 3,
} : JUNIMO_REPAIR === 'export' ? {
  actionAvailable: false, action: 'export', code: 'recovery_state_uncertain',
  title: '升级状态文件无法安全读取',
  detection: '持久化状态 JSON 损坏，无法证明事务阶段。',
  method: '保留实例目录和恢复材料，不覆盖状态文件；导出支持包后人工核对。',
  buttonLabel: '保留现场并导出支持包',
  steps: ['停止自动修改', '保留恢复材料', '导出脱敏支持包'], attempts: 0, maxAttempts: 3,
} : JUNIMO_REPAIR === 'wait' ? {
  actionAvailable: false, action: 'wait', code: 'runtime_update_in_progress',
  title: '升级或启动恢复仍在进行',
  detection: '持久状态仍处于非终态。',
  method: '等待当前任务进入终态；不要并发创建第二个修复事务。',
  buttonLabel: '等待自动恢复',
  steps: ['等待当前任务', '由 Panel 自动续跑或回滚'], attempts: 0, maxAttempts: 3,
} : undefined
const junimoUpdate = {
  available: JUNIMO_REPAIR === 'safe-retry' || (!JUNIMO_REPAIR && JUNIMO_CONFIG !== 'repairable'), supported: JUNIMO_CONFIG !== 'repairable', repairable: JUNIMO_CONFIG === 'repairable',
  status: JUNIMO_REPAIR === 'export' ? 'up_to_date' : JUNIMO_REPAIR === 'wait' ? 'withdrawn' : JUNIMO_CONFIG === 'repairable' ? 'invalid_config' : 'update_available',
  code: JUNIMO_CONFIG === 'repairable' ? 'invalid_config/image_candidates' : 'update_available',
  reason: JUNIMO_CONFIG === 'repairable' ? '实例运行组件候选镜像配置无效或 tag 不一致。' : '',
  repairCode: JUNIMO_CONFIG === 'repairable' ? 'repairable/legacy_candidates' : undefined,
  repairReason: JUNIMO_CONFIG === 'repairable' ? '检测到可信旧版候选列表；可先私有备份原配置，再规范化为当前版本的可信候选并继续升级。' : undefined,
  repairPlan: junimoRepairPlan,
  current: {
    server: { image: 'dockerproxy.net/sdvd/server:1.5.0-preview.121', tag: '1.5.0-preview.121' },
    steamAuth: { image: 'docker.1ms.run/anxiyizhi/junimo-steam-service-cn:1.5.0-anxi.2', tag: '1.5.0-anxi.2' },
  },
  recommended: {
    status: 'recommended', tested: true, stackVersion: 'junimo-1.5.0-preview.125_auth-1.5.0-anxi.2', channel: 'preview', minimumPanelVersion: '0.3.2', runtimeUpdatePolicy: 'required',
    server: { image: 'sdvd/server:1.5.0-preview.125', images: ['sdvd/server:1.5.0-preview.125'], tag: '1.5.0-preview.125' },
    steamAuth: { image: 'anxiyizhi/junimo-steam-service-cn:1.5.0-anxi.2', images: ['anxiyizhi/junimo-steam-service-cn:1.5.0-anxi.2'], tag: '1.5.0-anxi.2' },
  },
  releaseNotes: ['preview.121 可继续使用；本次升级由管理员自愿执行。'],
}
const runtimeComponents = {
  status: 'up_to_date', reason: '游戏版本与联机运行库均匹配推荐组合。',
  current: {
    game: { appId: '413150', buildId: '16826371', stateFlags: '4', manifestPath: 'steamapps/appmanifest_413150.acf', installDir: 'Stardew Valley' },
    sdk: { appId: '1007', buildId: '20939719', stateFlags: '4', manifestPath: '.steam-sdk/steamapps/appmanifest_1007.acf', installDir: 'Steamworks SDK Redist' },
  },
  recommended: {
    status: 'recommended', tested: true, stackVersion: 'junimo-1.5.0-preview.125_auth-1.5.0-anxi.2_game-16826371_sdk-20939719_smapi-4.5.2', channel: 'preview', minimumPanelVersion: '0.3.2', runtimeUpdatePolicy: 'required',
    game: { buildId: '16826371', manifestVersion: 'stardew-1.6.15-public', notes: [] },
    sdk: { buildId: '20939719', manifestVersion: 'steamworks-sdk-redist-public', notes: [] },
  },
}
const smapiUpdate = {
  available: false, supported: true, status: 'up_to_date', reason: 'SMAPI 已匹配推荐版本。',
  current: { present: true, valid: true, version: '4.5.2', versionSource: 'StardewModdingAPI.dll' },
  recommended: { version: '4.5.2', sha256: 'qa-sha256', archiveBytes: 41943040, compatibility: { gameBuildId: '16826371', sdkBuildId: '20939719', junimoVersion: '1.5.0-preview.125', steamAuthVersion: '1.5.0-anxi.2', controlVersion: '0.2.0', commandResultVersion: 1 } },
}
const idleWorkflow = { phase: 'idle', progress: 0, target: {}, selected: {}, checks: [], warnings: [], logs: [] }
const idleJunimoWorkflow = { ...idleWorkflow, target: { server: {}, steamAuth: {} }, selected: { server: {}, steamAuth: {} } }
const junimoDryRunWorkflow = JUNIMO_WORKFLOW === 'race-retry' ? {
  ...idleJunimoWorkflow, dryRunId: 'qa-old-dry-run', phase: 'succeeded', progress: 100,
  startedAt: '2026-07-14T15:20:00Z', finishedAt: '2026-07-14T15:20:02Z',
} : JUNIMO_WORKFLOW === 'pulling' ? {
  ...idleJunimoWorkflow, dryRunId: 'qa-junimo-dry-run', phase: 'pulling_server', progress: 61,
  download: { component: 'server', image: 'dockerproxy.net/sdvd/server:1.5.0-preview.125', doneLayers: 5, totalLayers: 8, percent: 62 },
} : JUNIMO_WORKFLOW === 'rollback-failed' ? { ...idleJunimoWorkflow, phase: 'succeeded', progress: 100 } : idleJunimoWorkflow
const junimoApplyWorkflow = JUNIMO_WORKFLOW === 'race-retry' ? {
  ...idleJunimoWorkflow, applyId: 'qa-old-apply', phase: 'failed_rolled_back', progress: 100,
  causeCode: 'junimo_contract_not_ready', causeError: '旧任务未通过验收，已恢复原版本。',
  startedAt: '2026-07-14T15:10:00Z', finishedAt: '2026-07-14T15:15:00Z',
} : JUNIMO_WORKFLOW === 'rollback-failed' ? {
  ...idleJunimoWorkflow, applyId: 'qa-junimo-apply', phase: 'rollback_failed', progress: 100,
  causeCode: 'junimo_health_not_ready', causeError: '新版 Junimo 健康检查未在时限内就绪。',
  rollbackCode: 'rollback_verify_server_failed', rollbackError: '升级前的 Junimo server 未能在验收时限内恢复就绪。',
  manualAction: '保留恢复材料并核对当前旧服务状态。',
} : idleJunimoWorkflow

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const qaJunimoEvents: string[] = []
type QAJunimoWorkflow = Record<string, unknown> & {
  phase: string
  progress: number
  dryRunId?: string
  applyId?: string
  jobId?: string
}
let qaRaceDryRun: QAJunimoWorkflow = junimoDryRunWorkflow
let qaRaceApply: QAJunimoWorkflow = junimoApplyWorkflow
let qaRaceDryRunGets = 0
let qaRaceApplyGets = 0
let qaRepairApply: QAJunimoWorkflow = junimoApplyWorkflow
let qaRepairStarted = false
let qaRepairApplyGets = 0

function recordQAJunimoEvent(event: string) {
  qaJunimoEvents.push(event)
  let output = document.getElementById('qa-junimo-events')
  if (!output) {
    output = document.createElement('output')
    output.id = 'qa-junimo-events'
    output.hidden = true
    document.body.appendChild(output)
  }
  output.textContent = qaJunimoEvents.join(',')
}

const routes: Array<[RegExp, unknown]> = [
  [/\/junimo-update\/dry-run$/, junimoDryRunWorkflow],
  [/\/junimo-update\/apply$/, junimoApplyWorkflow],
  [/\/junimo-update$/, junimoUpdate],
  [/\/runtime-components\/preflight$/, idleWorkflow],
  [/\/runtime-components$/, runtimeComponents],
  [/\/smapi-update\/dry-run$/, idleWorkflow],
  [/\/smapi-update\/apply$/, idleWorkflow],
  [/\/smapi-update$/, smapiUpdate],
  [/\/api\/system\/update\/apply$/, applyStatus],
  [/\/api\/system\/update\/dry-run$/, dryRunStatus],
  [/\/api\/system\/update(?:\/check)?$/, panelUpdate],
  [/\/api\/version$/, { version: APPLY === 'succeeded' ? '0.1.15' : '0.1.14', commit: '3f7a9c2', buildDate: '2025-05-21 14:28:36' }],
  [/\/api\/instances$/, instanceListFixture],
  [/\/state$/, instanceStateFixture],
  [/\/metrics$/, metrics],
  [/\/players\/[^/]+\/mods$/, playerModDetails],
  [/\/players$/, { instanceId: 'stardew', state: STATE, source: 'junimo', onlineCount: 3, maxPlayers: 12, players, parseStatus: 'exact', updatedAt: iso(0), recentEvents: recentPlayerEvents, rawInfo: JSON.stringify({ server: 'AnxiFarm', uptime: '2天 4小时 12分', version: '1.6.15 (Stardew Valley)', players_online: 3, max_players: 8, junimo_note: '此信息为 Junimo 协议原始输出，用于调试与集成。', timestamp: '2025-05-21T14:28:36+08:00' }, null, 2) }],
  [/\/jobs$/, { jobs }],
  [/\/jobs\/[^/]+\/logs/, { logs: Array.from({ length: 16 }, (_, i) => ({ jobId: 'x', sequence: 2042 + i, level: i === 4 ? 'WARN' : 'INFO', message: `复制存档文件… (${i + 1}/16)`, timestamp: iso(0) })) }],
  [/\/jobs\/[^/]+$/, { job: jobs[0] }],
  [/\/saves\/backups\/policy$/, backupPolicy],
  [/\/saves\/backups$/, backups],
  [/\/saves\/preflight$/, { canCreate: true, canUpload: true, warnings: [] }],
  [/\/saves\/upload-preview$/, { token: 'qa-save-import-token', saveName: 'ImportedFarm_123', preview: { name: 'ImportedFarm_123', farmerName: 'OldHost', farmName: 'Imported Farm', gameYear: 3, gameSeason: 'fall', gameDay: 18, farmType: 'standard', fileSizeBytes: 25165824, modifiedAt: iso(5) } }],
  [/\/saves$/, saves],
  [/\/mod-updates(?:\/check)?$/, modUpdates],
  [/\/mods$/, mods],
  [/\/mods\/nexus\/install$/, { jobId: 'job_mobile_nexus_install' }],
  [/\/mods\/nexus\/extension\/download$/, {}],
  [/\/health\/diagnostics$/, health],
  [/\/direct-connect$/, { gamePort: 24643, protocol: 'udp' }],
  [/\/invite-code$/, STEAM_INVITE_ENABLED
    ? { steamInviteEnabled: true, status: STATE === 'running' ? 'ready' : 'server_stopped', inviteCode: STATE === 'running' ? 'ANXI-FARM-2024' : '' }
    : { steamInviteEnabled: false, status: 'disabled', inviteCode: '' }],
  [/\/restart-schedule$/, restartSchedule],
  [/\/config\/vnc-port$/, vncConfig],
  [/\/config\/player-auth$/, playerAuthConfig],
  [/\/config\/server-password$/, serverPassword],
  [/\/config\/server-runtime-settings$/, serverRuntimeSettings],
  [/\/config\/game-language$/, { languageCode: 'zh' }],
  [/\/rendering$/, rendering],
  [/\/mods\/nexus\/search/, { query: 'ui', page: 1, pageSize: 20, total: 1248, hasMore: true, results: [
    { modId: 2400, name: 'SMAPI - Stardew Modding API', summary: 'Stardew Modding API 的实现，所有模组的必要依赖。', author: 'Pathoschild', version: '4.0.8', updatedAt: '2024-05-16', endorsementCount: 3800, downloadCount: 7200000, nexusUrl: 'https://x', installed: false, installedEnabled: false, requiredMods: [] },
    { modId: 1915, name: 'Content Patcher', summary: '通过内容包修改游戏数据、图像、地图等，无需解压原始文件。', author: 'Pathoschild', version: '2.3.3', updatedAt: '2024-04-28', endorsementCount: 2600, downloadCount: 6100000, nexusUrl: 'https://x', installed: false, installedEnabled: false, requiredMods: [{ modId: 2400, name: 'SMAPI', nexusUrl: 'https://x', installed: true, installedEnabled: true }] },
    { modId: 1150, name: 'UI Info Suite 2', summary: '在游戏 UI 中显示更多有用信息和工具提示。', author: 'Annosz', version: '2.2.3', updatedAt: '2024-03-20', endorsementCount: 1400, downloadCount: 2600000, nexusUrl: 'https://x', installed: false, installedEnabled: false, requiredMods: [{ modId: 1915, name: 'Content Patcher', nexusUrl: 'https://x', installed: false, installedEnabled: false }] },
    { modId: 541, name: 'Lookup Anything', summary: '在游戏中检查物品、NPC、地名等的详细信息和 ID。', author: 'Pathoschild', version: '1.40.5', updatedAt: '2024-04-12', endorsementCount: 2000, downloadCount: 1400000, nexusUrl: 'https://x', installed: false, installedEnabled: false, requiredMods: [] },
  ] }],
  [/\/password-status$/, passwordStatus],
  [/\/settings\/nexus$/, nexusSettings],
  [/\/api\/users$/, users],
  [/\/api\/audit-logs/, audit],
  [/\/control-commands$/, controlCommandHistory],
  [/\/commands$/, consoleCommands],
  [/\/install-options$/, { imageTagOptions: [{ tag: '1.6.15', label: 'v1.6.15 (Stable)', recommended: true, isLatest: true }, { tag: '1.6.14', label: 'v1.6.14', recommended: false }] }],
  [/\/auth\/me$/, { user: { id: 1, username: '管理员', role: 'admin', isSuperAdmin: true } }],
]

const realFetch = window.fetch.bind(window)
if (params.get('worldFarm')) saves.saves[0].farmType = params.get('worldFarm')!
let applyFetchCount = 0
let qaLibraryLifecycleState = STATE
let qaLibraryLifecycleReadsRemaining = 0
let qaLibraryLifecycleFinalState = STATE
let qaLibraryLifecycleOperation: 'start' | 'stop' | null = null
let qaWorldDeleteCalls = 0
let qaPanelResponseAttempts = 0
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  const path = url.split('?')[0]
  if (path === '/api/version' && url.includes('panel-response=')) {
    const mode = params.get('panelResponse')
    const delay = mode === 'timeout' ? 4000 : mode === 'slow' ? 400 : 45
    await new Promise<void>((resolve, reject) => {
      const signal = init?.signal
      const abort = () => { window.clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(new DOMException('Aborted', 'AbortError')) }
      const timer = window.setTimeout(() => { signal?.removeEventListener('abort', abort); resolve() }, delay)
      if (signal?.aborted) abort()
      else signal?.addEventListener('abort', abort, { once: true })
    })
    qaPanelResponseAttempts++
    if (mode === 'error' || (mode === 'recover' && qaPanelResponseAttempts === 1)) return jsonRes({}, 503)
    if (mode === 'invalid') return new Response('<html>proxy error</html>', { headers: { 'Content-Type': 'text/html' } })
    return jsonRes({ version: 'qa' })
  }
  if (params.get('userQa') === 'activation' && path === '/api/users/4' && (method === 'PATCH' || method === 'DELETE')) {
    const target = users.users.find(user => user.id === 4)!
    if (method === 'PATCH') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { isActive?: boolean }
      if (body.isActive !== true) return jsonRes({ error: { message: 'Expected isActive: true' } }, 400)
    }
    await new Promise(resolve => window.setTimeout(resolve, 400))
    target.isActive = method === 'PATCH'
    return jsonRes(method === 'PATCH' ? { user: target } : { ok: true })
  }
  if (SURFACE === 'app' && /\/api\/instances\/[^/]+$/.test(path) && method === 'DELETE') {
    qaWorldDeleteCalls++
    const index = instanceListFixture.instances.findIndex((entry) => path.endsWith('/' + entry.id))
    if (index < 0) return new Response(null, { status: 204 })
    if (instanceListFixture.instances[index].isDefault) return jsonRes({ error: { code: 'default_instance_protected', message: '默认世界不能删除。' } }, 403)
    await new Promise(resolve => window.setTimeout(resolve, 700))
    if (params.get('deleteQa') === 'failed') return jsonRes({ error: { code: 'instance_delete_failed', message: 'Docker 资源清理未完成，请检查资源占用或 Docker 状态后重试删除。' } }, 409)
    instanceListFixture.instances.splice(index, 1)
    return new Response(null, { status: 204 })
  }
  if (SURFACE === 'app' && /\/api\/instances\/[^/]+$/.test(path) && method === 'PATCH') {
    const body = JSON.parse(String(init?.body ?? '{}')) as { name: string }
    const instance = instanceListFixture.instances.find((entry) => path.endsWith('/' + entry.id))!
    instance.name = body.name
    instanceStateFixture.name = body.name
    return jsonRes({ instance })
  }
  if (SURFACE === 'app' && path.endsWith('/api/setup/status')) {
    if (AUTH === 'error') return jsonRes({ code: 'qa_boot_failed', message: 'QA 启动状态读取失败' }, 503)
    return jsonRes({ initialized: AUTH !== 'setup', defaultInstanceId: 'stardew' })
  }
  if (SURFACE === 'app' && path.endsWith('/api/auth/me')) {
    if (AUTH === 'login' || AUTH === 'error') {
      return jsonRes({ code: 'unauthorized', message: '未登录' }, 401)
    }
    return jsonRes({
      user: {
        id: 1,
        username: ROLE === 'admin' ? '管理员' : '普通玩家',
        role: ROLE,
        isSuperAdmin: ROLE === 'admin',
      },
    })
  }
  if (SURFACE === 'app' && path.endsWith('/api/resources')) {
    if (params.get('resources') === 'error') return jsonRes({ error: { message: '资源暂不可用' } }, 503)
    const zero = params.get('resources') === 'zero'
    const partial = params.get('resources') === 'partial'
    const full = params.get('resources') === 'full'
    const tiny = params.get('resources') === 'tiny'
    return jsonRes({
      machine: { ...metrics.machine, cpuPercent: zero ? 0 : full ? 100 : 32, memoryPercent: zero ? 0 : full ? 100 : 54, memoryUsedBytes: zero ? 0 : (full ? 16 : 8.6) * 1024 ** 3, diskPercent: zero ? 0 : full ? 100 : 11.3, diskUsedBytes: zero ? 0 : (full ? 932 : 105) * 1024 ** 3 },
      games: [{ driverId: 'stardew_junimo', worldCount: 2, sample: { ...metrics.sample, scope: 'game', cpuCores: undefined, cpuPercent: zero || partial ? 0 : full ? 100 : tiny ? 0.001 : 18.8, memoryPercent: zero ? 0 : partial ? null : full ? 100 : tiny ? 0.00625 : 22.5, memoryUsedBytes: zero ? 0 : (full ? 16 : tiny ? 0.001 : 3.6) * 1024 ** 3, storageUsedBytes: zero ? 0 : (partial ? 1.9 : full ? 932 : tiny ? 0.001 : 12.6) * 1024 ** 3 } }],
    })
  }
  if (SURFACE === 'app' && path.endsWith('/api/games/stardew/installation')) {
    const installed = INSTALL_DIAGNOSTIC !== 'not-installed' && INSTALL_DIAGNOSTIC !== 'missing-files'
    return jsonRes({
      gameId: 'stardew', driverId: 'stardew_junimo', installationTargetId: 'stardew',
      installed, requiredFiles: installed ? 'ok' : 'missing',
      credentialsConfigured: true, authorizationCached: true,
      instance: instanceListFixture.instances[0],
    })
  }
  if (SURFACE === 'app' && path.endsWith('/api/instances')) {
    if (AUTH === 'expired') {
      // Boot succeeds, then protected data reports that the session expired.
      await new Promise((resolve) => window.setTimeout(resolve, 100))
      return jsonRes({ code: 'unauthorized', message: '请先登录' }, 401)
    }
    if (INSTANCE_CATALOG === 'error') {
      return jsonRes({ code: 'instance_catalog_unavailable', message: 'QA 模拟：实例目录暂时不可用' }, 503)
    }
    if (method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { name: string; gameId: string }
      const instance = {
        id: 'stardew-3', driverId: 'stardew_junimo', driverName: 'Stardew Valley (Junimo)', name: body.name,
        state: 'save_required', stateMessage: '世界实例已创建，请创建或导入存档。', driverPhase: 'instance_ready',
        createdAt: iso(0), updatedAt: iso(0),
      }
      return jsonRes({
        instance, gameId: body.gameId,
        ports: { gamePort: 24644, queryPort: 27017, vncPort: 5802, apiPort: 8082, protocol: 'udp' },
      }, 201)
    }
    if (INSTANCE_CATALOG === 'empty') return jsonRes({ instances: [] })
    return jsonRes(instanceListFixture)
  }
  if (SURFACE === 'app' && /\/api\/instances\/[^/]+\/install$/.test(path) && method === 'POST') {
    if (INVITE_QA) return jsonRes({ code: 'wrong_operation', message: 'QA: 授权重试不能重新安装游戏。' }, 409)
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    if (!body.steamUsername || !body.steamPassword || !body.vncPassword) {
      return jsonRes({ code: 'invalid_install_credentials', message: 'QA 安装需要完整凭据。' }, 400)
    }
    qaInstallJob = {
      id: qaInstallJobId,
      type: 'stardew_install',
      displayName: '安装星露谷物语',
      status: INSTALL_QA === 'retry' ? 'failed' : 'running',
      targetType: 'instance',
      targetId: path.split('/')[3],
      createdBy: 1,
      createdAt: iso(0),
      startedAt: iso(0),
      finishedAt: null,
      errorMessage: null,
      updatedAt: iso(0),
    }
    qaInstallPhase = 'game_downloading'
    return jsonRes({ jobId: qaInstallJobId }, 202)
  }
  if (INVITE_QA && path.endsWith('/steam-auth/login') && method === 'POST') {
    if (!path.includes(`/${INSTALL_TARGET}/`)) return jsonRes({ code: 'wrong_target', message: 'QA: 授权目标错误。' }, 409)
    qaInstallJobId += '_retry'
    if (qaInstallJob) qaInstallJob = { ...qaInstallJob, id: qaInstallJobId, status: 'running', updatedAt: new Date().toISOString() }
    qaInstallPhase = 'steam_guard_required'
    return jsonRes({ jobId: qaInstallJobId }, 202)
  }
  if (SURFACE === 'app' && path.endsWith('/api/jobs')) {
    const lifecycleJobs = qaLibraryLifecycleOperation ? [{
      id: 'qa-library-lifecycle',
      type: 'stardew_lifecycle',
      operation: qaLibraryLifecycleOperation,
      status: 'running',
      targetType: 'instance',
      targetId: 'stardew',
      createdBy: 1,
      createdAt: iso(0),
      startedAt: iso(0),
      finishedAt: null,
      errorMessage: null,
      updatedAt: iso(0),
    }] : []
    return jsonRes({ jobs: qaInstallJob ? [qaInstallJob, ...lifecycleJobs, ...jobs] : [...lifecycleJobs, ...jobs] })
  }
  if (SURFACE === 'app' && path.endsWith(`/api/jobs/${qaInstallJobId}/logs`)) {
    return jsonRes({ logs: qaInstallLogs })
  }
  if (SURFACE === 'app' && path.endsWith(`/api/jobs/${qaInstallJobId}`) && qaInstallJob) {
    if (INSTALL_QA === 'bad-password') return jsonRes({ job: { ...qaInstallJob, errorMessage: 'SteamCMD install exited with code 5' } })
    return jsonRes({ job: INSTALL_QA === 'retry'
      ? { ...qaInstallJob, errorMessage: 'SteamCMD install authorization confirmation timed out', finishedAt: iso(0) }
      : qaInstallJob })
  }
  if (SURFACE === 'app' && /\/api\/instances\/[^/]+\/steam-guard\/input$/.test(path) && method === 'POST') {
    if (INVITE_QA) {
      if (!path.includes(`/${INSTALL_TARGET}/`)) return jsonRes({ code: 'wrong_target', message: 'QA: Guard 目标错误。' }, 409)
      if (qaInstallJob) qaInstallJob = { ...qaInstallJob, status: 'succeeded', updatedAt: new Date().toISOString() }
      qaInstallPhase = 'steam_auth_done'
      return jsonRes({ ok: true })
    }
    if (INSTALL_QA === 'guard-code') qaGuardRejected = true
    if (qaInstallPhase === 'auth_method_required') {
      qaInstallPhase = 'steam_guard_choice_required'
      qaInstallLogs = [{ id: 2, jobId: qaInstallJobId, sequence: 2, level: 'info', message: '[steam] Steam Guard Authentication: [1] Approve in Steam Mobile App [2] Enter code', createdAt: iso(0) }]
    } else if (qaInstallPhase === 'steam_guard_choice_required') {
      qaInstallPhase = 'steam_guard_mobile_required'
      qaInstallLogs = [{ id: 3, jobId: qaInstallJobId, sequence: 3, level: 'info', message: '[steam] Waiting for approval on your Steam Mobile App', createdAt: iso(0) }]
    }
    return jsonRes({ ok: true })
  }
  if (SURFACE === 'app' && /\/api\/instances\/[^/]+\/(start|stop)$/.test(path) && method === 'POST') {
    const stopping = path.endsWith('/stop')
    qaLibraryLifecycleOperation = stopping ? 'stop' : 'start'
    qaLibraryLifecycleState = stopping ? 'stopping' : 'starting'
    qaLibraryLifecycleFinalState = stopping ? 'stopped' : 'running'
    qaLibraryLifecycleReadsRemaining = 2
    return stopping ? jsonRes({ ok: true }) : jsonRes({ jobId: 'qa-library-lifecycle' })
  }
  const inviteTarget = path.match(/\/api\/instances\/([^/]+)\/steam-invite-setup$/)?.[1]
  if (inviteTarget) {
    if (method !== 'PUT') return jsonRes({ error: { code: 'method_not_allowed' } }, 405)
    if (ROLE !== 'admin') return jsonRes({ error: { code: 'forbidden' } }, 403)
    if (!instanceListFixture.instances.some(instance => instance.id === inviteTarget)) {
      return jsonRes({ error: { code: 'instance_not_found' } }, 404)
    }
    let visible: unknown
    try {
      const body = input instanceof Request && init?.body === undefined ? await input.json() : JSON.parse(String(init?.body))
      visible = body?.visible
    } catch {
      return jsonRes({ error: { code: 'invalid_body' } }, 400)
    }
    if (typeof visible !== 'boolean') return jsonRes({ error: { code: 'invalid_field' } }, 400)
    inviteSetupByWorld.set(inviteTarget, visible)
    return jsonRes({ steamInviteSetupVisible: visible })
  }
  const stateTarget = path.match(/\/api\/instances\/([^/]+)\/state$/)?.[1]
  if (stateTarget) {
    const targetState = {
      ...instanceStateFixture,
      instanceId: stateTarget,
      steamInviteSetupVisible: inviteSetupByWorld.get(stateTarget) ?? (STEAM_INVITE_ENABLED || (INVITE_QA && stateTarget === INSTALL_TARGET)),
    }
    if (SURFACE !== 'app') return jsonRes(targetState)
    if (CATALOG_DELAY_MS > 0) await new Promise((resolve) => window.setTimeout(resolve, CATALOG_DELAY_MS))
    if (stateTarget === 'river-farm') {
      if (INVITE_QA) return jsonRes({
        ...targetState, name: baseInstanceListFixture[1].name,
        state: 'game_installed', driverPhase: qaInstallPhase, installationDiagnostic: diagnosticBase,
        stateMessage: null, steamInviteEnabled: true,
        steamInviteAuthState: qaInstallJob?.status === 'succeeded' ? 'ready'
          : qaInstallJob?.status === 'failed' ? 'failed' : 'authorizing',
      })
      if (qaInstallJob?.targetId === 'river-farm' && qaInstallJob.status === 'running') return jsonRes({
        ...targetState, state: 'installing', driverPhase: qaInstallPhase,
      })
      return jsonRes({
        ...targetState,
        name: baseInstanceListFixture[1].name,
        state: 'save_required',
        stateMessage: '请创建或导入存档',
        driverPhase: 'instance_ready',
        updatedAt: iso(1_440),
      })
    }
    const installInProgress = qaInstallJob?.status === 'running' || qaInstallJob?.status === 'queued'
    const currentState = installInProgress ? 'installing' : qaLibraryLifecycleState
    const lifecycleReachedFinal = qaLibraryLifecycleOperation !== null
      && qaLibraryLifecycleReadsRemaining === 0
      && currentState === qaLibraryLifecycleFinalState
    if (qaLibraryLifecycleReadsRemaining > 0) {
      qaLibraryLifecycleReadsRemaining -= 1
      if (qaLibraryLifecycleReadsRemaining === 0) qaLibraryLifecycleState = qaLibraryLifecycleFinalState
    }
    const response = jsonRes({
      ...targetState,
      state: currentState === 'stopping' ? 'stopped' : currentState,
      stateMessage: installInProgress
        ? qaInstallPhase === 'steamcmd_guard_required'
          ? qaGuardRejected ? 'Steam Guard 验证码无效或已过期，请获取最新验证码后重新输入。' : '请输入 Steam App 或邮箱收到的验证码。'
        : qaInstallPhase === 'auth_method_required'
          ? '请选择 Steam 登录方式。'
          : qaInstallPhase === 'steam_qr_required'
            ? '请取消旧登录任务并使用 Steam 账号密码重新开始。'
            : qaInstallPhase === 'steam_guard_choice_required'
              ? '正在确认 Steam Guard 验证方式。'
              : qaInstallPhase === 'steam_guard_mobile_required'
                ? '请在 Steam 手机 App 中批准登录。'
            : qaInstallPhase === 'steam_auth_running'
              ? '正在连接 Steam 并验证下载权限。'
              : '正在校验并下载 Stardew Valley 游戏文件。'
        : instanceStateFixture.stateMessage,
      driverPhase: INSTALL_QA === 'retry' && qaInstallJob ? 'steamcmd_guard_mobile_required' : installInProgress ? qaInstallPhase : currentState,
      uiStatus: currentState === 'running'
        ? 'ready'
        : currentState === 'stopped'
          ? 'stopped'
          : currentState === 'stopping'
            ? 'stopping'
            : currentState === 'starting'
              ? 'starting_container'
              : undefined,
    })
    if (lifecycleReachedFinal) qaLibraryLifecycleOperation = null
    return response
  }
  if (SURFACE === 'app' && path.endsWith('/public-ip')) {
    if (CATALOG_DELAY_MS > 0) await new Promise((resolve) => window.setTimeout(resolve, CATALOG_DELAY_MS))
    return jsonRes({
      ip: '203.0.113.24',
      checkedAt: iso(1),
      source: 'qa-fixture',
      cached: false,
      gamePort: path.includes('/river-farm/') ? 24643 : 24642,
      protocol: 'udp',
    })
  }
  if (JUNIMO_WORKFLOW === 'race-retry' && path.endsWith('/junimo-update/dry-run')) {
    if (method === 'POST') {
      recordQAJunimoEvent('dry-run:POST')
      qaRaceDryRun = {
        ...idleJunimoWorkflow, dryRunId: 'qa-new-dry-run', jobId: 'qa-new-dry-run-job', phase: 'checking', progress: 5,
        startedAt: '2026-07-14T15:47:28Z', updatedAt: '2026-07-14T15:47:28Z',
      }
      await new Promise((resolve) => window.setTimeout(resolve, 250))
      return jsonRes(qaRaceDryRun)
    }
    recordQAJunimoEvent('dry-run:GET')
    qaRaceDryRunGets += 1
    if (qaRaceDryRunGets >= 1 && qaRaceDryRun.dryRunId === 'qa-new-dry-run') {
      qaRaceDryRun = { ...qaRaceDryRun, phase: 'succeeded', progress: 100, updatedAt: '2026-07-14T15:47:30Z', finishedAt: '2026-07-14T15:47:30Z' }
    }
    return jsonRes(qaRaceDryRun)
  }
  if (JUNIMO_WORKFLOW === 'race-retry' && path.endsWith('/junimo-update/apply')) {
    if (method === 'POST') {
      if (qaRaceDryRun.dryRunId !== 'qa-new-dry-run' || qaRaceDryRun.phase !== 'succeeded') {
        recordQAJunimoEvent('apply:POST-rejected')
        return jsonRes({ code: 'runtime_update_busy', message: '新预检尚未完成。' }, 409)
      }
      recordQAJunimoEvent('apply:POST')
      qaRaceApply = {
        ...idleJunimoWorkflow, applyId: 'qa-new-apply', jobId: 'qa-new-apply-job', phase: 'checking', progress: 5,
        startedAt: '2026-07-14T15:47:31Z', updatedAt: '2026-07-14T15:47:31Z',
      }
      return jsonRes(qaRaceApply)
    }
    recordQAJunimoEvent('apply:GET')
    qaRaceApplyGets += 1
    if (qaRaceApplyGets >= 1 && qaRaceApply.applyId === 'qa-new-apply') {
      qaRaceApply = { ...qaRaceApply, phase: 'succeeded', progress: 100, updatedAt: '2026-07-14T15:47:33Z', finishedAt: '2026-07-14T15:47:33Z' }
    }
    return jsonRes(qaRaceApply)
  }
  if ((JUNIMO_WORKFLOW === 'rollback-failed' || JUNIMO_CONFIG === 'repairable') && path.endsWith('/junimo-update/repair') && method === 'POST') {
    recordQAJunimoEvent('repair:POST')
    qaRepairStarted = true
    qaRepairApply = {
      ...junimoApplyWorkflow, phase: 'rolling_back', progress: 90, repairAttempts: 1,
      checks: [
        { name: 'repair_failure_state', status: 'ok', message: '已锁定失败事务。' },
        { name: 'repair_manifest', status: 'ok', message: '恢复清单与事务一致。' },
        { name: 'repair_materials', status: 'ok', message: '恢复材料摘要一致。' },
      ],
    }
    return jsonRes(qaRepairApply, 202)
  }
  if ((JUNIMO_WORKFLOW === 'rollback-failed' || JUNIMO_CONFIG === 'repairable') && path.endsWith('/junimo-update/apply')) {
    if (qaRepairStarted) {
      recordQAJunimoEvent('repair-apply:GET')
      qaRepairApplyGets += 1
      if (qaRepairApplyGets === 1) {
        qaRepairApply = { ...qaRepairApply, phase: 'resuming_upgrade', progress: 35 }
      } else {
        qaRepairApply = {
          ...qaRepairApply, applyId: 'qa-junimo-retry', repairSourceApplyId: 'qa-junimo-apply', phase: 'succeeded', progress: 100,
          resumeAfterRepair: false,
          checks: [
            ...(qaRepairApply.checks as unknown[]),
            { name: 'repair_original_runtime', status: 'ok', message: '原版本恢复验收通过。' },
            { name: 'repair_upgrade_preflight', status: 'ok', message: '完整升级预检通过。' },
            { name: 'change_plan', status: 'ok', message: '仅更新 Control；未重建认证服务。' },
          ],
        }
      }
    }
    return jsonRes(qaRepairApply)
  }
  if (APPLY === 'offline' && url.includes('/api/system/update/apply')) {
    applyFetchCount += 1
    if (applyFetchCount > 2) throw new TypeError('mock panel offline')
  }
  if (APPLY === 'offline' && (url.endsWith('/health') || url.includes('/api/version')) && applyFetchCount > 2) {
    throw new TypeError('mock panel offline')
  }
  if (APPLY === 'reconnect-success') {
    if (url.includes('/api/system/update/apply')) {
      applyFetchCount += 1
      if (applyFetchCount === 3 || applyFetchCount === 4) throw new TypeError('mock expected restart')
      if (applyFetchCount > 4) return jsonRes({ ...applyStatus, phase: 'succeeded', progress: 100, result: '面板升级并验收成功', finishedAt: iso(0) })
    }
    if (url.endsWith('/health')) return jsonRes({ status: 'ok' })
    if (url.includes('/api/version') && applyFetchCount > 4) return jsonRes({ version: '0.1.15', commit: 'new-build', buildDate: now.toISOString() })
  }
  if (url.includes('/api/')) {
    if (/\/players$/.test(path) && params.has('overviewPlayers')) {
      const mode = params.get('overviewPlayers')
      if (mode === 'error') return jsonRes({ message: 'QA 模拟：在线玩家读取失败' }, 503)
      return jsonRes({ instanceId: 'stardew', state: STATE, source: 'junimo', onlineCount: mode === 'pending' ? 3 : 0, maxPlayers: 10, players: [], parseStatus: 'exact', updatedAt: iso(0), recentEvents: [] })
    }
    if (PLAYER_MOD_STATE === 'error' && /\/players\/[^/]+\/mods$/.test(path)) {
      return jsonRes({ code: 'player_mod_context_read_failed', message: 'QA 模拟：玩家 Mod 上下文读取失败' }, 503)
    }
    for (const [re, body] of routes) {
      if (re.test(url.split('?')[0]) || re.test(url)) return jsonRes(body)
    }
    return jsonRes({}, 200)
  }
  return realFetch(input as RequestInfo, init)
}

class NoopES extends EventTarget {
  close() {}
  onerror: unknown = null
}
;(window as unknown as { EventSource: unknown }).EventSource = NoopES

if (SAVE_IMPORT_QA) {
  const observer = new MutationObserver(() => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"][accept=".zip"]')
    if (!input || input.files?.length) return
    const transfer = new DataTransfer()
    transfer.items.add(new File(['qa'], 'imported-save.zip', { type: 'application/zip' }))
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    observer.disconnect()
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
}

const mockUser: CurrentUser = { id: 1, username: ROLE === 'admin' ? '管理员' : '普通玩家', role: ROLE, isSuperAdmin: ROLE === 'admin' }

function QALayout() {
  const automaticallyCompact = useMediaQuery(COMPACT_SHELL_MEDIA_QUERY)
  const [desktopShellRequested, setDesktopShellRequested] = useState(false)
  const useCompactShell =
    !desktopShellRequested && (SHELL === 'mobile' || (SHELL === 'auto' && automaticallyCompact))

  return (
    <PanelUpdateProvider user={mockUser}>
      {useCompactShell ? (
        <StardewMobileShell
          user={mockUser}
          instanceId="stardew"
          onLogout={() => {}}
          onUseDesktop={() => setDesktopShellRequested(true)}
          onBackToWorlds={() => {}}
        />
      ) : (
        <StardewPanel
          user={mockUser}
          instanceId="stardew"
          onLogout={() => {}}
          onUseCompact={automaticallyCompact && desktopShellRequested ? () => setDesktopShellRequested(false) : undefined}
          onBackToWorlds={() => {}}
        />
      )}
    </PanelUpdateProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {params.get('resourceQa') === 'preview' ? <ResourceMonitorQA /> : SURFACE === 'app' ? <App /> : <QALayout />}
  </StrictMode>,
)

if (params.get('deleteQa') === 'gestures') installWorldDeletionQA(() => qaWorldDeleteCalls)
if (params.get('controlQa') === 'gestures') installControlActionOrderQA()

if (SURFACE === 'app') {
  window.setTimeout(() => {
    const ring = document.querySelector<HTMLElement>('.game-card-progress-ring')
    const card = document.querySelector<HTMLElement>('.game-carousel-card--stardew')
    const output = document.createElement('output')
    output.id = 'qa-layout-metrics'
    output.hidden = true
    output.textContent = JSON.stringify({
      viewport: { width: window.innerWidth, height: window.innerHeight },
      root: { clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth },
      body: { clientWidth: document.body.clientWidth, scrollWidth: document.body.scrollWidth },
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      ringAnimation: ring ? getComputedStyle(ring).animationName : null,
      cardTransitionDuration: card ? getComputedStyle(card).transitionDuration : null,
      cardTransform: card ? getComputedStyle(card).transform : null,
    })
    document.body.appendChild(output)
  }, 800)
}
