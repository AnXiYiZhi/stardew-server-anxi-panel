import type { InstanceState, SteamInviteAuthState, SteamInviteStatus } from '../../types'
import { classifyInstallationState } from './installation-state.ts'

type InviteFlags = Pick<InstanceState, 'steamInviteSetupVisible' | 'steamInviteEnabled'>

export function showsSteamInvite(state: InviteFlags | null | undefined): boolean {
  return state?.steamInviteSetupVisible ?? (state?.steamInviteEnabled === true)
}

export function steamAuthRequiresStop(state: InstanceState | null | undefined): boolean {
  return state?.state === 'running' || state?.state === 'starting' || state?.state === 'stopping'
    || state?.installationDiagnostic?.serverContainer === 'running'
}

export function steamInviteSetupAction(
  state: InstanceState | null | undefined,
  isAdmin: boolean,
): 'enable' | 'stop-first' | 'retry' | 'resume' | null {
  if (!isAdmin || !state?.instanceId || state.maintenance || !showsSteamInvite(state)) return null
  if (state.steamInviteEnabled && state.steamInviteAuthState === 'authorizing') return 'resume'
  if (!classifyInstallationState(state).isInstalled) return null

  const auth = state.steamInviteAuthState
  const first = state.steamInviteEnabled === false && (!auth || auth === 'disabled')
  if (steamAuthRequiresStop(state)) return first ? 'stop-first' : null
  if (!['game_installed', 'save_required', 'ready_to_start', 'stopped'].includes(state.state)) return null
  if (first) return 'enable'
  if (state.steamInviteEnabled === true && (auth === 'pending' || auth === 'failed')) return 'retry'
  return null
}

export type SteamInvitePresentation = {
  text: string
  copyable: boolean
  retryAuthorization: boolean
  tone: 'normal' | 'loading' | 'muted' | 'error'
}

export function steamInviteIsEnabled(
  state: InviteFlags | null | undefined,
): boolean {
  return state?.steamInviteEnabled === true && showsSteamInvite(state)
}

export function isLiveSteamInviteStatus(status: SteamInviteStatus | null): boolean {
  return status === 'connection_ready' || status === 'steam_relay_pending'
    || status === 'reconnecting' || status === 'connection_starting'
    || status === 'steam_session_down' || status === 'invite_unavailable'
}

export function shouldPollSteamInvite(
  state: InviteFlags & Pick<InstanceState, 'state'> | null | undefined,
  requested: boolean,
  inviteCode: string | null,
  status: SteamInviteStatus | null,
): boolean {
  if (!steamInviteIsEnabled(state) || !requested) return false
  if (state?.state !== 'running' && state?.state !== 'starting') return false
  if (isLiveSteamInviteStatus(status)) return true
  if (inviteCode) return false
  return status === null || status === 'generating' || status === 'ready'
}

export function shouldRestartSteamInvitePolling(
  previousRuntimeState: InstanceState['state'] | null,
  nextRuntimeState: InstanceState['state'],
  lastStatus: SteamInviteStatus | null,
): boolean {
  const previousActive = previousRuntimeState === 'starting' || previousRuntimeState === 'running'
  const nextActive = nextRuntimeState === 'starting' || nextRuntimeState === 'running'
  if (!nextActive) return false
  if (!previousActive) return true
  return previousRuntimeState === 'starting'
    && nextRuntimeState === 'running'
    && lastStatus !== 'auth_unavailable'
}

export function isCurrentSteamInviteRequest(
  requestGeneration: number,
  currentGeneration: number,
  enabled: boolean,
): boolean {
  return enabled && requestGeneration === currentGeneration
}

export function isCurrentSteamInviteProjection(
  requestGeneration: number,
  currentGeneration: number,
): boolean {
  return requestGeneration === currentGeneration
}

export function preserveSteamInviteProjection(
  nextState: InstanceState,
  currentState: InstanceState | null,
): InstanceState {
  if (!currentState) return nextState
  return {
    ...nextState,
    steamInviteEnabled: currentState.steamInviteEnabled,
    inviteCode: currentState.inviteCode,
  }
}

export function shouldResumeSteamInviteAfterRuntimeReset(
  enabled: boolean,
  inviteCode: string | null,
  lastStatus: SteamInviteStatus | null,
): boolean {
  return enabled
    && !inviteCode
    && (lastStatus === null || lastStatus === 'generating')
}

export function steamInvitePollBudgetExhausted(attempts: number, maximum: number): boolean {
  return attempts >= maximum
}

export function steamInvitePresentation(
  enabled: boolean,
  status: SteamInviteStatus | null,
  inviteCode: string | null,
  error: string | null,
  authState?: SteamInviteAuthState,
  runtimeState?: InstanceState['state'],
  polling = false,
): SteamInvitePresentation {
  if (!enabled) {
    return { text: '', copyable: false, retryAuthorization: false, tone: 'muted' }
  }
  if (status === 'steam_relay_pending') {
    return { text: `${inviteCode ?? ''}（GOG 可加入，Steam 连接中…）`, copyable: Boolean(inviteCode), retryAuthorization: false, tone: 'loading' }
  }
  if (status === 'reconnecting') {
    return { text: inviteCode ? `${inviteCode}（连接恢复中…）` : '连接恢复中…', copyable: Boolean(inviteCode), retryAuthorization: false, tone: 'loading' }
  }
  if (status === 'steam_session_down') {
    return { text: '正在连接 Steam…', copyable: false, retryAuthorization: false, tone: 'loading' }
  }
  if (status === 'connection_starting') {
    return { text: '联机大厅启动中…', copyable: false, retryAuthorization: false, tone: 'loading' }
  }
  if (status === 'invite_unavailable') {
    return { text: '邀请码暂不可用（直连仍可用）', copyable: false, retryAuthorization: false, tone: 'muted' }
  }
  if (inviteCode) {
    return { text: inviteCode, copyable: true, retryAuthorization: false, tone: 'normal' }
  }
  if (status === 'authorization_failed' || authState === 'failed') {
    return { text: '授权失败，可重试', copyable: false, retryAuthorization: true, tone: 'error' }
  }
  if (authState === 'cleanup_pending') {
    return { text: '等待中…', copyable: false, retryAuthorization: false, tone: 'loading' }
  }
  if (status === 'auth_unavailable') {
    return { text: 'Auth 异常（直连仍可用）', copyable: false, retryAuthorization: true, tone: 'error' }
  }
  if (polling && error && status === 'generating'
    && (runtimeState === 'starting' || (runtimeState === 'running' && authState === 'ready'))) {
    return { text: '等待中…', copyable: false, retryAuthorization: false, tone: 'loading' }
  }
  if (error) {
    return { text: 'Auth 异常（直连仍可用）', copyable: false, retryAuthorization: true, tone: 'error' }
  }
  if (status === 'waiting_authorization' || authState === 'pending') {
    return { text: '等待 Steam 授权', copyable: false, retryAuthorization: true, tone: 'muted' }
  }
  if (authState === 'authorizing') {
    return { text: '正在授权…', copyable: false, retryAuthorization: false, tone: 'loading' }
  }
  if (status === 'server_stopped') {
    return { text: '服务器未运行', copyable: false, retryAuthorization: false, tone: 'muted' }
  }
  return { text: '等待中…', copyable: false, retryAuthorization: false, tone: 'loading' }
}
