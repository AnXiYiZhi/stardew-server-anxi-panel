import type { CurrentUser } from '../../types'
import type { PanelUpdateContextValue } from './PanelUpdateProvider'
import { currentGameUpgradeComplete, fullStackConfirmationExpired, fullStackPhaseLabel, fullStackTerminal } from './full-stack-state.ts'
import { canStartPanelUpdate, hasGameUpgradeFlow, isPanelUpdateActive, panelUpdatePhaseLabel } from './panel-update-machine.ts'
import { withoutVersionPrefix, withVersionPrefix } from './update-status.ts'

// Only one of these steps owns the footer. Recovery and accepted operations
// remain accessible even when a subsequent release is missing or blocked.
type Step = 'history' | 'recover' | 'changed' | 'expired' | 'confirm' | 'running'
  | 'blocked' | 'unavailable' | 'environment' | 'panel' | 'scope' | 'complete' | 'idle'
export type UpdateTone = 'normal' | 'ok' | 'work' | 'warning' | 'error'

export function updateCenterState(data: PanelUpdateContextValue, user: CurrentUser) {
  const {
    versionInfo, updateStatus: status, updateDryRun: dry, updateApply: apply,
    fullStackUpgrade: op, historicalFullStackRecovery: history,
  } = data
  const admin = user.role === 'admin'
  const current = withoutVersionPrefix(versionInfo?.version || status?.currentVersion)
  const latest = withoutVersionPrefix(status?.latestVersion)
  const available = Boolean(status?.updateAvailable && latest && latest !== current)
  const target = available ? latest : current
  const sameTarget = withoutVersionPrefix(op?.panel.version) === target
  const hasPlan = op?.phase === 'awaiting_confirmation' || op?.phase === 'scope_changed'
  const gameRunning = Boolean(op?.authorizedAt && !fullStackTerminal(op.phase) && !hasPlan)
  const panelRunning = isPanelUpdateActive(data.panelApplyRecord) || data.updateApplyStarting
  const active = panelRunning || gameRunning || isPanelUpdateActive(apply)
  const dryMatches = available && withoutVersionPrefix(dry?.targetVersion) === latest
  const checkingEnvironment = data.updateDryRunChecking || dryMatches && (dry?.phase === 'starting' || dry?.phase === 'running')
  const environmentReady = dryMatches && dry?.phase === 'succeeded'
  const coordinated = hasGameUpgradeFlow(versionInfo, op, status) && !(dryMatches && dry?.capability.conversionRequired)
  const complete = currentGameUpgradeComplete(apply, op, current, history)
  const actor = history || op
  const ownPlan = admin && actor?.actorId === user.id
  const pending = apply?.phase === 'succeeded' && withoutVersionPrefix(apply.toVersion) === current ? apply.fullStack : undefined
  const legacy = pending?.errorCode === 'legacy_full_stack_confirmation_required'
  const manual = pending?.phase === 'manual_action' && !legacy && !complete
  const rollbackFailed = apply?.phase === 'rollback_failed'
  const rolledBack = apply?.phase === 'failed_rolled_back' && withoutVersionPrefix(apply.fromVersion) === current
    && (!available || withoutVersionPrefix(apply.toVersion) === latest)
  const checked = Boolean(versionInfo && status?.checkStatus === 'ok' && !status.checkError && !data.updateError
    && current && (!status.currentVersion || withoutVersionPrefix(status.currentVersion) === current))
  const blocked = Boolean(status?.content?.blocked)
  const blockedNext = blocked && latest && latest !== current
  const notices = status?.content?.notices ?? []
  const requiresNotice = Boolean(status?.noticeDigest || notices.some(n => n.requiresConfirmation))
  const missingNotice = requiresNotice && (!status?.noticeDigest || !notices.length)
  const busy = data.updateChecking || data.fullStackBusy || data.updateApplyStarting || checkingEnvironment
  const canWrite = admin && !busy && !data.updateApplyError && !(available && data.updateDryRunError)
    && !data.fullStackReadPending && !data.updateRecordsPending
  const eligible = !available || canStartPanelUpdate(user, status, dry, apply)
  const preparing = op?.phase === 'preparing'
  const scopeFailed = sameTarget && (op?.phase === 'preflight_failed' || op?.phase === 'failed_safe')

  function selectStep(): Step {
    if (rollbackFailed) return 'blocked'
    if (history) return 'history'
    if (op?.phase === 'manual_action' && op.authorizedAt) return 'recover'
    if (op?.phase === 'scope_changed') return 'changed'
    if (active || preparing || checkingEnvironment) return 'running'
    if (manual || blocked) return 'blocked'
    if (!checked || data.updateRecordsPending) return 'unavailable'
    if (hasPlan && (!sameTarget || !coordinated || available && !environmentReady)) return 'changed'
    if (fullStackConfirmationExpired(op)) return 'expired'
    if (hasPlan) return 'confirm'
    if (available && !environmentReady) return 'environment'
    if (coordinated && (available || !complete)) return 'scope'
    if (available && eligible && admin) return 'panel'
    if (!available && complete) return 'complete'
    return 'idle'
  }
  const step = selectStep()
  const needsConsent = step === 'panel' || step === 'confirm' && ownPlan
  const consentKey = needsConsent ? JSON.stringify([user.id, step, target, status?.noticeDigest,
    step === 'confirm' ? [op?.operationId, op?.planSha256] : [dry?.id, dry?.targetImage]]) : ''
  const showOperation = hasPlan || preparing || gameRunning || step === 'recover' || step === 'history'
  const focus = history || (showOperation ? op : null)
  const next = withoutVersionPrefix(focus?.panel.version || (panelRunning ? apply?.toVersion : blockedNext ? latest : target))
  const control = step === 'changed' || step === 'blocked' && blockedNext ? '' : focus?.controlVersion || (!available && coordinated ? versionInfo?.runtimeUpgrade?.controlVersion : '')
  const installs = op?.installationRequiredInstances ?? []
  const firstStarts = op?.firstStartRequiredInstances ?? []
  const pendingSetup = installs.length > 0 || firstStarts.length > 0
  const showGame = Boolean(focus || coordinated || pending || available || complete || pendingSetup)
  const progress = panelRunning && !gameRunning && !data.updateApplyStarting
    ? Math.round(apply?.phase === 'succeeded' ? apply.fullStack?.progress ?? 0 : apply?.progress ?? 0) : 0

  type Label = [string, UpdateTone]
  function panelLabel(): Label {
    if (rollbackFailed) return ['恢复失败', 'error']
    if (apply?.phase === 'rolling_back') return ['回滚中', 'work']
    if (panelRunning && apply?.phase !== 'succeeded' || op?.phase === 'waiting_panel' && !op.continuation) return ['更新中', 'work']
    if (rolledBack) return ['已回滚', 'warning']
    if (data.updateChecking) return ['检查中', 'work']
    if (blocked) return ['暂缓更新', 'warning']
    if (!checked) {
      if (status?.checkStatus === 'unavailable') return ['开发版本', 'normal']
      return data.updateError || status?.checkError || status?.checkStatus === 'error' ? ['检查失败', 'error'] : ['待核对', 'normal']
    }
    if (available) return ['可更新', 'work']
    return apply?.phase === 'succeeded' && withoutVersionPrefix(apply.toVersion) === current
      ? ['已更新', 'ok'] : ['已是最新', 'ok']
  }
  function gameLabel(): Label {
    if (step === 'history' || step === 'recover' || manual) return ['待恢复', 'error']
    if (step === 'blocked' && blockedNext) return ['未更改', 'normal']
    if (step === 'changed') return ['范围已变', 'warning']
    if (step === 'expired') return ['检查已过期', 'warning']
    if (preparing || data.fullStackReadPending && !data.fullStackError) return ['检查中', 'work']
    if (gameRunning && (op?.continuation || op?.phase !== 'waiting_panel') || pending && active) return ['处理中', 'work']
    if (step === 'confirm') return ['待确认', 'warning']
    if (available && !coordinated || panelRunning) return ['面板更新后检查', 'normal']
    if (scopeFailed || pending?.phase === 'failed_safe') return ['未完成', 'warning']
    if (step === 'blocked') return ['未更新', 'normal']
    if (complete && !available) return pendingSetup ? ['待设置', 'warning'] : op?.authorizedAt ? ['已更新', 'ok'] : ['无需升级', 'ok']
    return ['待检查', 'warning']
  }
  function guidance(): string {
    if (step === 'history') return `请先恢复上次针对 ${withVersionPrefix(history?.panel.version)} 的升级，再检查当前版本。`
    if (step === 'recover') return '上次升级中断，请从原来的进度继续恢复。'
    if (rollbackFailed) return '面板自动回滚失败。请先查看诊断记录，恢复面板和数据后再升级。'
    if (step === 'changed') return '目标版本或世界范围已变化。请取消旧计划，再重新检查。'
    if (step === 'expired') return '本次预检已过期，请重新检查升级范围。'
    if (step === 'running') {
      if (checkingEnvironment && data.updateDryRunError) return '暂时无法读取环境检查结果。'
      if (preparing) return '正在检查需要升级的世界，游戏可以继续运行。'
      if (checkingEnvironment) return '正在检查升级环境，面板和游戏可以继续运行。'
      if (gameRunning && op) return op.continuation && op.phase === 'waiting_panel' ? '正在准备升级游戏组件' : fullStackPhaseLabel(op.phase)
      return data.updateApplyStarting ? '正在提交面板更新' : panelUpdatePhaseLabel(pending?.phase || apply?.phase || '')
    }
    if (manual) return '游戏组件需要人工恢复，请先查看诊断记录。'
    if (blocked) return `${withVersionPrefix(latest || current)} 暂缓升级，请按照重要提示处理。`
    if (!admin) return '请联系管理员检查或升级。'
    if (step === 'unavailable') {
      if (data.updateRecordsPending) return '正在核对上次升级记录。'
      if (status?.checkStatus === 'unavailable') return '当前构建不支持在线更新。'
      if (data.updateError || status?.checkError) return ''
      if (status?.checkStatus === 'error' || status?.checkStatus === 'ok' && !checked) return '面板版本信息不完整，请重新检查。'
      return '正在核对面板版本和更新信息。'
    }
    if (step === 'environment' || step === 'panel') {
      if (dryMatches && (dry?.phase === 'failed' || dry?.phase === 'unsupported')) return '升级环境检查未通过，请处理后重试。'
      if (target === '0.7.3') return '请先更新到这个过渡版本，再检查后续更新。'
      if (coordinated) return '先检查升级环境，再核对需要升级的世界。检查期间不会停服。'
      return step === 'panel'
        ? '更新面板时网页会短暂断开。重连后，请在更新中心检查游戏组件。'
        : '先检查升级环境，不会重启面板或游戏。'
    }
    if (step === 'scope') {
      if (scopeFailed || pending?.phase === 'failed_safe') return '上次游戏组件升级未完成。请检查原因，再重新核对范围。'
      return available ? '先检查要升级的世界，确认后才会更新面板和游戏组件。'
        : '检查范围不会停服。若有世界需要更新，确认后才会切换游戏组件。'
    }
    if (step === 'confirm' && available) return op?.groups.length ? '确认后先更新面板，再升级下列世界的游戏组件。网页会暂时断开。' : '确认后将更新面板，网页会暂时断开。'
    if (step === 'complete' && !pendingSetup) return op?.authorizedAt ? '游戏组件升级完成。' : '检查完成，没有需要升级的世界。'
    return ''
  }
  return {
    step, panel: panelLabel(), game: gameLabel(), guidance: guidance(), progress, focus,
    current, target, next, available, control, showGame, coordinated, hasPlan, ownPlan,
    canWrite, eligible, busy, consentKey, needsConsent, missingNotice, requiresNotice, notices,
    rolledBack, installs, firstStarts, scopeFailed, dryMatches,
  }
}

export type UpdateCenterState = ReturnType<typeof updateCenterState>
