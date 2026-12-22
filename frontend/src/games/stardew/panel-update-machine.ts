import type { CurrentUser } from '../../types'
import { currentGameUpgradeComplete, fullStackConfirmationExpired } from './full-stack-state.ts'
import type { FullStackUpgradeStatus, PanelUpdateApplyStatus, PanelUpdateDryRunStatus, PanelUpdateStatus, VersionInfo } from '../../api'
import { updateDisplayKind, withoutVersionPrefix, withVersionPrefix } from './update-status.ts'

export function hasGameUpgradeFlow(version: VersionInfo | null, operation?: { authorizedAt?: string; phase?: string } | null, status?: PanelUpdateStatus | null): boolean {
  if (operation?.authorizedAt && !['succeeded', 'failed_safe', 'panel_failed_rolled_back', 'preflight_failed'].includes(operation.phase || '')) return true
  const policy = version?.runtimeUpgrade
  if (!version || !policy) return false
  const normalize = (value: string) => value.replace(/^[vV]/, '')
  const current = normalize(version.version)
  const target = normalize(status?.updateAvailable ? status.latestVersion || '' : version.version)
  if (policy.targetPanelVersion) {
    return target === normalize(policy.targetPanelVersion) || policy.requiresScopeConfirmation && target === current
  }
  return policy.requiresScopeConfirmation === true
}

export const ACTIVE_PANEL_UPDATE_PHASES = new Set([
  'checking',
  'backing_up',
  'pulling',
  'recreating',
  'waiting_health',
  'rolling_back',
])

export const TERMINAL_PANEL_UPDATE_PHASES = new Set([
  'succeeded',
  'failed_rolled_back',
  'rollback_failed',
])

const ACTIVE_FULL_STACK_PHASES = new Set([
  'waiting_panel', 'checking_runtime', 'notifying_players', 'saving_game',
  'backing_up_save', 'updating_runtime', 'verifying_auth', 'verifying_runtime', 'restoring_server', 'rolling_back_runtime',
])

const TERMINAL_FULL_STACK_PHASES = new Set(['succeeded', 'not_needed', 'failed_safe', 'manual_action'])

export type PanelUpdateTone = 'latest' | 'available' | 'working' | 'rollback' | 'restored' | 'error' | 'muted'

export type PanelUpdateSurface = {
  currentVersion: string
  targetVersion: string
  topbarText: string
  mobileTopbarText: string
  overviewText: string
  tone: PanelUpdateTone
}

// A request ID is created before POST and survives a lost response. Once
// acknowledged, only the exact server-issued update ID can finish the wait.
export function matchesPanelApply(
  expected: PanelUpdateApplyStatus,
  observed: PanelUpdateApplyStatus,
  previousId?: string,
): boolean {
  if (!observed.updateId || observed.updateId === 'pending-response') return false
  if (expected.updateId !== 'pending-response') return observed.updateId === expected.updateId
  return Boolean(expected.requestId && observed.requestId === expected.requestId
    && observed.updateId !== previousId
    && withoutVersionPrefix(observed.fromVersion) === withoutVersionPrefix(expected.fromVersion)
    && withoutVersionPrefix(observed.toVersion) === withoutVersionPrefix(expected.toVersion))
}

export function isPanelUpdateActive(apply: PanelUpdateApplyStatus | null): boolean {
	return Boolean(apply && (ACTIVE_PANEL_UPDATE_PHASES.has(apply.phase)
		|| apply.phase === 'succeeded' && apply.fullStack && ACTIVE_FULL_STACK_PHASES.has(apply.fullStack.phase)))
}

export function isPanelUpdateTerminal(apply: PanelUpdateApplyStatus | null): boolean {
	if (!apply || !TERMINAL_PANEL_UPDATE_PHASES.has(apply.phase)) return false
	if (apply.phase !== 'succeeded' || !apply.fullStack) return true
	return TERMINAL_FULL_STACK_PHASES.has(apply.fullStack.phase)
}

export function panelUpdatePhaseLabel(phase: string, errorCode?: string): string {
  if (phase === 'manual_action' && errorCode === 'legacy_full_stack_confirmation_required') return '游戏组件待检查'
  switch (phase) {
    case 'checking': return '正在检查升级条件'
    case 'backing_up': return '正在备份'
    case 'pulling': return '正在拉取镜像'
    case 'recreating': return '正在重建面板'
    case 'waiting_health': return '正在检查新面板能否正常运行'
    case 'rolling_back': return '正在回滚'
    case 'succeeded': return '升级成功'
    case 'failed_rolled_back': return '升级失败，已恢复'
		case 'rollback_failed': return '自动恢复未完成'
		case 'waiting_panel': return '正在更新面板'
		case 'checking_runtime': return '正在检查全部游戏实例'
		case 'notifying_players': return '正在通告在线玩家'
		case 'saving_game': return '正在保存游戏进度'
		case 'backing_up_save': return '正在创建整档保护备份'
		case 'updating_runtime': return '正在更新 Control 与运行栈'
		case 'verifying_auth': return '正在验证认证服务健康（不等待 Steam 登录）'
		case 'verifying_runtime': return '正在验证 SMAPI 实际加载版本'
		case 'restoring_server': return '正在恢复服务器状态'
		case 'rolling_back_runtime': return '正在恢复原运行栈'
		case 'failed_safe': return '运行栈升级未完成，已安全停止或恢复'
		case 'manual_action': return '游戏组件待恢复'
		case 'not_needed': return '游戏组件无需升级'
    case 'awaiting_confirmation': return '等待管理员确认范围与目标'
    default: return '等待升级状态'
  }
}

export function panelUpdateSurface(
  status: PanelUpdateStatus | null,
  apply: PanelUpdateApplyStatus | null,
  versionInfo: VersionInfo | null,
  context?: {
    fullStackUpgrade?: FullStackUpgradeStatus | null
    historicalFullStackRecovery?: FullStackUpgradeStatus | null
    updateError?: string | null
    updateApplyError?: string | null
  },
): PanelUpdateSurface {
  const observedCurrent = status?.currentVersion || versionInfo?.version || ''
  const current = observedCurrent
    || (apply?.phase === 'succeeded' ? apply.toVersion : apply?.fromVersion)
    || ''
  const detectedTarget = status?.latestVersion || ''
  const applyTarget = apply?.toVersion || ''
  const applyOwnsSurface = isPanelUpdateActive(apply) || apply?.phase === 'rollback_failed'
  const succeededTargetsDetectedRelease = updateDisplayKind(status) === 'available'
    && withoutVersionPrefix(applyTarget) === withoutVersionPrefix(detectedTarget)
  const terminalApplyMatchesCurrent = apply?.phase === 'succeeded'
    ? withoutVersionPrefix(applyTarget) === withoutVersionPrefix(current) || succeededTargetsDetectedRelease
    : apply?.phase === 'failed_rolled_back'
      ? withoutVersionPrefix(apply.fromVersion) === withoutVersionPrefix(current)
      : false
  const detectedUpdateSupersedesTerminal = !applyOwnsSurface
    && updateDisplayKind(status) === 'available'
    && Boolean(detectedTarget)
    && withoutVersionPrefix(detectedTarget) !== withoutVersionPrefix(applyTarget)
  const applyOwnsTarget = applyOwnsSurface
    || (terminalApplyMatchesCurrent && !detectedUpdateSupersedesTerminal)
  const target = applyOwnsTarget
    ? applyTarget || detectedTarget
    : detectedTarget || current
  const notice = (text: string, short: string, tone: PanelUpdateTone): PanelUpdateSurface => ({
    currentVersion: current, targetVersion: target, tone,
    topbarText: text, mobileTopbarText: short, overviewText: text,
  })
  const op = context?.fullStackUpgrade
  if (apply?.phase === 'rollback_failed') return notice('自动恢复未完成', '待恢复', 'error')
  if (context?.historicalFullStackRecovery || op?.phase === 'manual_action') return notice('游戏组件待恢复', '待恢复', 'error')
  if (op?.phase === 'scope_changed') return notice('升级范围已变化', '范围已变', 'error')
  if (apply && isPanelUpdateActive(apply)) {
		if (apply.phase === 'rolling_back') {
      return {
        currentVersion: current, targetVersion: target,
        topbarText: '升级失败，正在恢复', mobileTopbarText: '恢复中', overviewText: '升级失败，正在恢复', tone: 'rollback',
      }
    }
		const progress = Math.max(0, Math.min(100, Math.round(apply.fullStack?.progress ?? apply.progress ?? 0)))
		const effectivePhase = apply.fullStack?.phase || apply.phase
    if(apply.operationId) return {
      currentVersion:current,targetVersion:target,topbarText:panelUpdatePhaseLabel(effectivePhase),
      mobileTopbarText:'升级中',overviewText:panelUpdatePhaseLabel(effectivePhase),tone:'working',
    }
		return {
			currentVersion: current, targetVersion: target,
			topbarText: progress > 0 ? `${apply.phase === 'succeeded' ? '组件升级' : '面板更新'} ${progress}%` : panelUpdatePhaseLabel(effectivePhase),
			mobileTopbarText: progress > 0 ? `升级 ${progress}%` : '升级中',
			overviewText: panelUpdatePhaseLabel(effectivePhase), tone: 'working',
    }
  }
  if (apply?.phase === 'failed_rolled_back' && terminalApplyMatchesCurrent && !detectedUpdateSupersedesTerminal) {
    return {
      currentVersion: current, targetVersion: target,
      topbarText: '升级失败，已恢复', mobileTopbarText: '已恢复', overviewText: '升级失败，已恢复', tone: 'restored',
    }
  }
  if (status?.content?.blocked) return notice('此版本暂缓升级', '暂缓升级', 'muted')
  if (context?.updateError || context?.updateApplyError || status?.checkStatus === 'error') return notice('更新检查失败', '检查失败', 'error')
  if (op?.phase === 'preparing') return notice('正在检查升级范围', '检查中', 'working')
  if (op?.phase === 'awaiting_confirmation') {
    if (withoutVersionPrefix(op.panel.version) !== withoutVersionPrefix(status?.updateAvailable ? status.latestVersion : current)) {
      return notice('升级范围已变化', '范围已变', 'error')
    }
    return fullStackConfirmationExpired(op)
      ? notice('升级检查已过期', '已过期', 'available')
      : notice('升级范围待确认', '待确认', 'available')
  }
  if (!status?.updateAvailable && currentGameUpgradeComplete(apply, op ?? null, current)) {
    if (op?.installationRequiredInstances?.length) return notice('游戏待安装', '待安装', 'available')
    if (op?.firstStartRequiredInstances?.length) return notice('等待首次启动', '待启动', 'available')
  } else if (!status?.updateAvailable && status?.checkStatus === 'ok' && hasGameUpgradeFlow(versionInfo, op, status)
    && !['failed_safe', 'manual_action'].includes(apply?.fullStack?.phase || '')) {
    return notice('游戏组件待检查', '待检查', 'available')
  }
  if (apply?.phase === 'succeeded' && terminalApplyMatchesCurrent && !detectedUpdateSupersedesTerminal) {
    if (apply.fullStack?.errorCode === 'legacy_full_stack_confirmation_required') return notice('游戏组件待检查', '待检查', 'available')
    if (apply.fullStack?.phase === 'awaiting_confirmation') return notice('升级范围待确认', '待确认', 'available')
    if (apply.fullStack?.phase === 'manual_action') return notice('游戏组件待恢复', '待恢复', 'error')
    if (apply.fullStack?.phase === 'failed_safe') return notice('游戏组件升级未完成', '未完成', 'error')
    const upgraded = apply.toVersion || current
    return {
      currentVersion: upgraded, targetVersion: upgraded,
      topbarText: withVersionPrefix(upgraded), mobileTopbarText: withVersionPrefix(upgraded), overviewText: '✓ 最新', tone: 'latest',
    }
  }
  if (updateDisplayKind(status) === 'available') {
    return {
      currentVersion: current, targetVersion: target,
      topbarText: `发现新版本 ${withVersionPrefix(target)}`,
      mobileTopbarText: `↑ ${withVersionPrefix(target)}`,
      overviewText: `发现新版本 ${withVersionPrefix(target)}`,
      tone: 'available',
    }
  }
  const kind = updateDisplayKind(status)
  return {
    currentVersion: current, targetVersion: target,
    topbarText: withVersionPrefix(current), mobileTopbarText: withVersionPrefix(current),
    overviewText: kind === 'latest' ? '✓ 最新' : kind === 'checking' ? '检查中…' : kind === 'unavailable' ? '开发版本' : '检查失败',
    tone: kind === 'latest' ? 'latest' : kind === 'error' ? 'error' : 'muted',
  }
}

export function canStartPanelUpdate(
  user: CurrentUser,
  status: PanelUpdateStatus | null,
  dryRun: PanelUpdateDryRunStatus | null,
  apply: PanelUpdateApplyStatus | null,
): boolean {
  const latestVersion = withoutVersionPrefix(status?.latestVersion)
  const dryRunMatchesTarget = Boolean(latestVersion)
    && withoutVersionPrefix(dryRun?.targetVersion) === latestVersion
  const completedThisTarget = apply?.phase === 'succeeded'
    && withoutVersionPrefix(apply.toVersion) === latestVersion
  return user.role === 'admin'
    && status?.checkStatus === 'ok' && !status.checkError && !status.content?.blocked
    && status.updateAvailable
    && dryRun?.phase === 'succeeded'
    && dryRunMatchesTarget
    && !isPanelUpdateActive(apply)
    && apply?.phase !== 'rollback_failed'
    && !completedThisTarget
}

export function reconnectDelay(attempt: number): number {
  return [800, 1_200, 2_000, 3_500, 5_000, 8_000, 10_000][Math.min(Math.max(attempt, 0), 6)]
}
