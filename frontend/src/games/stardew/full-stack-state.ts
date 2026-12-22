import type { FullStackUpgradeStatus, PanelUpdateApplyStatus } from '../../api'

export const fullStackTerminal = (phase: string) => ['succeeded','failed_safe','manual_action','preflight_failed','panel_failed_rolled_back'].includes(phase)

function explicitlyLinkedApply(base: PanelUpdateApplyStatus | null, op: FullStackUpgradeStatus): boolean {
  return Boolean(base && (base.operationId && base.operationId === op.operationId || op.panelUpdateId && op.panelUpdateId === base.updateId))
}

function panelRuntimeCheckComplete(base: PanelUpdateApplyStatus | null, currentVersion: string): boolean {
  const normalize = (value: string) => value.replace(/^[vV]/, '')
  if (!base || base.phase !== 'succeeded' || normalize(base.toVersion) !== normalize(currentVersion) || base.fullStack?.phase !== 'not_needed' || base.fullStack.runtimeRequired) return false
  const proof = base.fullStack.currentRuntimeVerified
  // Legacy not_needed also represents an authoritative empty installed scope.
  return !proof || proof.updateId === base.updateId && normalize(proof.panel.version) === normalize(currentVersion) && proof.panel.imageId === base.selectedDigest
}

export function selectCurrentFullStackUpgrade(base: PanelUpdateApplyStatus | null, op: FullStackUpgradeStatus | null, currentVersion: string): FullStackUpgradeStatus | null {
  if (!op || op.phase === 'failed_safe' && op.errorCode === 'administrator_cancelled') return null
  const proof = base?.fullStack?.currentRuntimeVerified
  if (op.continuation && op.phase === 'failed_safe' && op.authorizedAt && proof && panelRuntimeCheckComplete(base, currentVersion)
    && proof.panel.version.replace(/^[vV]/, '') === op.panel.version.replace(/^[vV]/, '')
    && proof.panel.imageId === op.panel.imageId && Date.parse(proof.verifiedAt) > Date.parse(op.authorizedAt)) return null
  if (explicitlyLinkedApply(base, op)) return op
  // A current preparation or recovery remains actionable independently of when
  // the browser loaded the Panel status. Only unrelated terminal history ages out.
  if (!fullStackTerminal(op.phase)) return op
  const normalize = (value: string) => value.replace(/^[vV]/, '')
  const current = normalize(currentVersion || (base?.phase === 'succeeded' ? base.toVersion : base?.fromVersion) || '')
  const target = normalize(op.panel.version)
  if (current && target !== current || base && normalize(base.toVersion) !== target) return null
  const created = Date.parse(op.createdAt)
  const panelStarted = Date.parse(base?.startedAt || '')
  if (Number.isFinite(created) && Number.isFinite(panelStarted) && created < panelStarted) return null
  return op
}

export function selectHistoricalFullStackRecovery(raw: FullStackUpgradeStatus | null, current: FullStackUpgradeStatus | null): FullStackUpgradeStatus | null {
  return raw && raw !== current && raw.authorizedAt && raw.phase === 'manual_action' ? raw : null
}

function currentRuntimeCheckComplete(op: FullStackUpgradeStatus, currentVersion: string): boolean {
  return op.phase === 'succeeded' && op.continuation && !op.authorizedAt && op.groups.length === 0
    && op.panel.version.replace(/^[vV]/, '') === currentVersion.replace(/^[vV]/, '')
}

export function currentGameUpgradeComplete(base: PanelUpdateApplyStatus | null, op: FullStackUpgradeStatus | null, currentVersion: string, historicalRecovery?: FullStackUpgradeStatus | null): boolean {
  if (historicalRecovery) return false
  const current = selectCurrentFullStackUpgrade(base, op, currentVersion)
  const normalize = (value: string) => value.replace(/^[vV]/, '')
  if (current) return currentRuntimeCheckComplete(current, currentVersion) || current.phase === 'succeeded' && Boolean(current.authorizedAt) && normalize(current.panel.version) === normalize(currentVersion)
  return panelRuntimeCheckComplete(base, currentVersion)
}

export function fullStackConfirmationExpired(op: FullStackUpgradeStatus | null): boolean {
  if (!op || op.authorizedAt || op.phase !== 'awaiting_confirmation') return false
  return op.confirmationExpired === true
}

export const fullStackPhaseLabel = (phase: string) => ({
  preparing: '正在检查升级范围',
  prepared: '已检查',
  applying: '正在升级',
  recovering: '正在恢复游戏组件',
  verifying_remaining: '正在核对其余世界',
  unchanged: '未更改',
  committed: '升级完成',
  rolled_back: '已回滚',
  failed_rolled_back: '升级失败，已恢复',
  awaiting_confirmation: '等待确认升级范围',
  waiting_panel: '正在更新面板',
  migrating: '正在保存、备份并升级游戏组件',
  quiescing: '正在保存进度并停服',
  backing_up: '正在备份世界',
  preparing_game: '正在准备游戏文件与 SMAPI',
  updating_worlds: '正在更新并验证各世界',
  restoring_state: '正在恢复原来运行的世界',
  rolling_back: '正在恢复原游戏组件',
  rollback_failed: '回滚未完成',
  scope_changed: '升级范围已变化',
  succeeded: '升级完成',
  failed_safe: '升级未完成，已保留或恢复原组件',
  manual_action: '需要管理员恢复',
  preflight_failed: '检查未通过，未更改游戏',
  panel_failed_rolled_back: '面板更新失败，已恢复旧版本',
}[phase] ?? '正在核对进度')
export function projectFullStackApply(base: PanelUpdateApplyStatus | null, op: FullStackUpgradeStatus | null, currentVersion: string): PanelUpdateApplyStatus | null {
  op = selectCurrentFullStackUpgrade(base, op, currentVersion)
  if (op && currentRuntimeCheckComplete(op, currentVersion) && base?.phase === 'succeeded' && base.toVersion.replace(/^[vV]/, '') === op.panel.version.replace(/^[vV]/, '')) {
    const result = op.installationRequiredInstances?.length
      ? '游戏迁移范围检查完成。尚未完成首次安装的世界可继续安装。'
      : op.firstStartRequiredInstances?.length
        ? '游戏已安装，首次启动时将同步运行组件。'
        : '当前游戏组件已是目标版本，无需迁移。'
    return { ...base, fullStack: { phase: 'not_needed', progress: 100, runtimeRequired: false, result } }
  }
  if (!op?.authorizedAt) return base
  const targetLoaded = op.panel.version.replace(/^[vV]/, '') === currentVersion.replace(/^[vV]/, '')
  const matching = base && (explicitlyLinkedApply(base, op) || op.continuation
    && base.toVersion.replace(/^[vV]/, '') === op.panel.version.replace(/^[vV]/, ''))
  // Older receipts may omit panelUpdateId. A finished operation on the loaded
  // target must not invent an active Panel check and hide the next release.
  const observedPhase: PanelUpdateApplyStatus['phase'] = op.phase === 'panel_failed_rolled_back' ? 'failed_rolled_back'
    : op.continuation || targetLoaded && (fullStackTerminal(op.phase) || op.phase === 'scope_changed') ? 'succeeded' : 'checking'
  const panel = matching ? base : {
    updateId:op.panelUpdateId || op.operationId,phase:observedPhase,
    progress:0,fromVersion:currentVersion,toVersion:op.panel.version,originalImage:'',originalDigest:'',
    selectedImage:op.panel.imageId,selectedDigest:op.panel.imageId,errorCode:'',error:'',result:'',
    logs:[],startedAt:op.createdAt,updatedAt:op.createdAt,finishedAt:null,
  }
  const phase = op.phase === 'succeeded' ? 'succeeded'
    : op.phase === 'scope_changed' ? 'awaiting_confirmation'
    : op.phase === 'manual_action' ? 'manual_action'
    : op.phase === 'failed_safe' || op.phase === 'panel_failed_rolled_back' ? 'failed_safe'
    : op.phase === 'waiting_panel' && !op.continuation ? 'waiting_panel' : 'checking_runtime'
  return { ...panel, operationId:op.operationId, fullStack:{
    phase,progress:phase === 'succeeded' ? 100 : 0,runtimeRequired:true,
    result:fullStackPhaseLabel(op.phase),errorCode:op.errorCode,error:op.error,
    instances:op.groups.flatMap(group => group.members.map(instanceId => ({
      instanceId,phase:group.phase,progress:group.phase === 'succeeded' ? 100 : 0,errorCode:group.errorCode,
    }))),
  }}
}
