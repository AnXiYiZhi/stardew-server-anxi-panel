import { useCallback, useEffect, useRef, useState } from 'react'
import { subscribeVisiblePoll } from '../../core/visible-polling'
import { currentSessionGeneration } from '../../auth-session-events'
import { reconcileInstanceJobs } from '../../core/job-list'
import {
  ApiError,
  getJob,
  createJobEventSource,
  getLatestJobLogs,
  getHealthDiagnostics,
  getInstancePlayers,
  getInstanceDirectConnect,
  getInviteCode,
  getJobs,
  getMods,
  getSaves,
  getStardewState,
} from '../../api'
import type { HealthDiagnosticsResponse } from '../../api'
import type { DirectConnectConfig, InstanceState, Job, JobLog, ModsListResult, PanelAccessConnection, SavesListResult, StardewPlayersResponse, SteamInviteStatus } from '../../types'
import { errorMessage } from '../../core/helpers'
import { formatStardewAddress } from './connection-address'
import type { StardewDashboardData } from './stardew-routes'
import { usePanelUpdate } from './PanelUpdateProvider'
import {
  isCurrentSteamInviteProjection,
  isCurrentSteamInviteRequest,
  isLiveSteamInviteStatus,
  preserveSteamInviteProjection,
  shouldPollSteamInvite,
  shouldResumeSteamInviteAfterRuntimeReset,
  shouldRestartSteamInvitePolling,
  steamInviteIsEnabled,
  steamInvitePollBudgetExhausted,
} from './steam-invite-state'

const STEAM_INVITE_POLL_INTERVAL_MS = 5_000
const STEAM_INVITE_POLL_MAX_ATTEMPTS = 125

function resolvePanelAccessHost(connection: DirectConnectConfig): PanelAccessConnection | null {
  const host = window.location.hostname.trim()
  if (!formatStardewAddress(host, connection.gamePort)) return null
  return {
    ...connection,
    ip: host,
  }
}

export function useStardewDashboardData(instanceId: string): StardewDashboardData {
  const panelUpdate = usePanelUpdate()
  const [instanceState, setInstanceState] = useState<InstanceState | null>(null)
  const [saves, setSaves] = useState<SavesListResult | null>(null)
  const [mods, setMods] = useState<ModsListResult | null>(null)
  const [players, setPlayers] = useState<StardewPlayersResponse | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [jobLogsByJobId, setJobLogsByJobId] = useState<Record<string, JobLog[]>>({})
  const [health, setHealth] = useState<HealthDiagnosticsResponse | null>(null)
  const [inviteCode, setInviteCode] = useState<string | null>(null)
  const [inviteCodeStatus, setInviteCodeStatus] = useState<SteamInviteStatus | null>(null)
  const [publicIP, setPublicIP] = useState<PanelAccessConnection | null>(null)

  const [savesError, setSavesError] = useState<string | null>(null)
  const [modsError, setModsError] = useState<string | null>(null)
  const [playersError, setPlayersError] = useState<string | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [inviteCodeError, setInviteCodeError] = useState<string | null>(null)
  const [publicIPError, setPublicIPError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [playersLoading, setPlayersLoading] = useState(false)
  const [inviteCodeLoading, setInviteCodeLoading] = useState(false)
  const [publicIPRefreshing, setPublicIPRefreshing] = useState(false)

  const inviteSnapshotObservedRef = useRef(false)
  const inviteReadRef = useRef<AbortController | null>(null)
  const delayedJobRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dashboardMountedRef = useRef(true)
  const dashboardAbortRef = useRef(new AbortController())
  const publicIPRequestGenerationRef = useRef(0)
  const instanceStateRef = useRef<InstanceState | null>(null)
  const inviteCodeRef = useRef<string | null>(null)
  const steamInviteEnabledRef = useRef(false)
  const instanceStateRequestGenerationRef = useRef(0)
  const inviteRequestGenerationRef = useRef(0)
  const inviteProjectionGenerationRef = useRef(0)
  const staleInviteCodeRef = useRef<string | null>(null)
  const invitePollAttemptsRef = useRef(0)
  const invitePollBudgetExhaustedRef = useRef(false)
  const invitePollLastStatusRef = useRef<SteamInviteStatus | null>(null)
  const invitePollRuntimeStateRef = useRef<string | null>(null)
  const jobStreamsRef = useRef<Map<string, EventSource>>(new Map())
  const knownJobsRef = useRef<Job[]>([])
  const submittedJobsRef = useRef(new Set<string>())
  const jobsReadGeneration = useRef(0)
  const activeSaveNameRef = useRef<string | null>(null)
  const [invitePollRequested, setInvitePollRequested] = useState(false)
  const steamInviteEnabled = steamInviteIsEnabled(instanceState)
  const updateInviteCode = useCallback((value: string | null) => {
    inviteCodeRef.current = value
    setInviteCode(value)
  }, [])

  const refreshInstanceState = useCallback(async (signal?: AbortSignal) => {
    const sessionGeneration = currentSessionGeneration()
    const stateRequestGeneration = ++instanceStateRequestGenerationRef.current
    const inviteProjectionGeneration = ++inviteProjectionGenerationRef.current
    try {
      const s = await getStardewState(instanceId, signal ?? dashboardAbortRef.current.signal)
      if (stateRequestGeneration !== instanceStateRequestGenerationRef.current
        || !dashboardMountedRef.current || signal?.aborted
        || sessionGeneration !== currentSessionGeneration()) return

      const previousRuntimeState = invitePollRuntimeStateRef.current
      const nextRuntimeActive = s.state === 'starting' || s.state === 'running'
      const inviteEnabled = steamInviteIsEnabled(s)
      const shouldResetRuntimeGeneration = shouldRestartSteamInvitePolling(
        previousRuntimeState,
        s.state,
        invitePollLastStatusRef.current,
      )
      const canProjectInvite = isCurrentSteamInviteProjection(
        inviteProjectionGeneration,
        inviteProjectionGenerationRef.current,
      )
      const stateWithCurrentReadyCode = canProjectInvite
        && inviteEnabled
        && s.state === 'running'
        && !s.inviteCode?.trim()
        && invitePollLastStatusRef.current === 'ready'
        && inviteCodeRef.current
        ? { ...s, inviteCode: inviteCodeRef.current }
        : s
      const nextState = canProjectInvite
        ? stateWithCurrentReadyCode
        : preserveSteamInviteProjection(stateWithCurrentReadyCode, instanceStateRef.current)

      instanceStateRef.current = nextState
      invitePollRuntimeStateRef.current = s.state
      setInstanceState(nextState)
      if (shouldResetRuntimeGeneration) {
        inviteSnapshotObservedRef.current = false
        // runtime 代际独立于 invite projection：即使本次 /state 的邀请视图已被
        // 更新的 invite 请求取代，starting→running 仍必须获得一份新预算。
        invitePollAttemptsRef.current = 0
        invitePollBudgetExhaustedRef.current = false
        const latestInviteStatus = invitePollLastStatusRef.current
        if (!canProjectInvite && shouldResumeSteamInviteAfterRuntimeReset(
          steamInviteEnabledRef.current,
          inviteCodeRef.current,
          latestInviteStatus,
        )) {
          // 新 invite 响应若已证明终态/ready，上述条件不会命中；这里只恢复被
          // starting 旧预算抢先关闭的、仍为 generating 的新运行代轮询。
          setInviteCodeStatus('generating')
          setInvitePollRequested(true)
        }
      }
      if (!canProjectInvite) return

      steamInviteEnabledRef.current = inviteEnabled

      if (!inviteEnabled) {
        inviteRequestGenerationRef.current += 1
        staleInviteCodeRef.current = null
        invitePollAttemptsRef.current = 0
        invitePollBudgetExhaustedRef.current = false
        invitePollLastStatusRef.current = 'disabled'
        setInviteCodeLoading(false)
        setInvitePollRequested(false)
        updateInviteCode(null)
        setInviteCodeStatus('disabled')
        setInviteCodeError(null)
        return
      }
      // A legacy payload only contains a code. It cannot overwrite the live
      // .140 snapshot's relay/session state or stop its visibility-bound poll.
      if (nextRuntimeActive && s.steamInviteAuthState === 'ready'
        && isLiveSteamInviteStatus(invitePollLastStatusRef.current)) {
        setInvitePollRequested(true)
        return
      }
      const recordedInviteCode = s.inviteCode?.trim() ?? ''
      const stateExposesInviteCode = s.state === 'running'
      if (!stateExposesInviteCode) {
        // starting/stopped 不得继续展示上一运行代的邀请码。
        updateInviteCode(null)
      } else if (!recordedInviteCode) {
        // 直接 invite GET 可能先于 /state 的 payload 持久化返回 ready；这时保留
        // 已被最新请求确认的码，其余状态仍丢弃本地旧值。
        if (invitePollLastStatusRef.current !== 'ready') updateInviteCode(null)
      } else if (recordedInviteCode) {
        if (staleInviteCodeRef.current && recordedInviteCode === staleInviteCodeRef.current) {
          updateInviteCode(null)
        } else if (!inviteSnapshotObservedRef.current) {
          // /state only contains a cached code. Until an invite GET proves the
          // protocol and readiness, keep the first visibility-bound read alive.
          updateInviteCode(null)
          setInviteCodeStatus('generating')
          setInvitePollRequested(true)
        } else {
          inviteRequestGenerationRef.current += 1
          staleInviteCodeRef.current = null
          invitePollAttemptsRef.current = 0
          invitePollBudgetExhaustedRef.current = false
          invitePollLastStatusRef.current = 'ready'
          setInviteCodeLoading(false)
          updateInviteCode(recordedInviteCode)
          setInviteCodeStatus('ready')
          setInviteCodeError(null)
          setInvitePollRequested(false)
          return
        }
      }

      if (!nextRuntimeActive) {
        inviteRequestGenerationRef.current += 1
        invitePollAttemptsRef.current = 0
        invitePollBudgetExhaustedRef.current = false
        setInviteCodeLoading(false)
        setInvitePollRequested(false)
        setInviteCodeError(null)
        if (s.steamInviteAuthState === 'failed') {
          invitePollLastStatusRef.current = 'authorization_failed'
          setInviteCodeStatus('authorization_failed')
        } else if (s.steamInviteAuthState === 'pending') {
          invitePollLastStatusRef.current = 'waiting_authorization'
          setInviteCodeStatus('waiting_authorization')
        } else if (s.steamInviteAuthState === 'authorizing' || s.steamInviteAuthState === 'cleanup_pending') {
          invitePollLastStatusRef.current = 'generating'
          setInviteCodeStatus('generating')
        } else {
          invitePollLastStatusRef.current = 'server_stopped'
          setInviteCodeStatus('server_stopped')
        }
        return
      }

      if (s.steamInviteAuthState !== 'ready') {
        inviteRequestGenerationRef.current += 1
        setInviteCodeLoading(false)
        setInvitePollRequested(false)
        setInviteCodeError(null)
        if (s.steamInviteAuthState === 'failed') {
          invitePollLastStatusRef.current = 'authorization_failed'
          setInviteCodeStatus('authorization_failed')
        } else if (s.steamInviteAuthState === 'pending') {
          invitePollLastStatusRef.current = 'waiting_authorization'
          setInviteCodeStatus('waiting_authorization')
        } else {
          invitePollLastStatusRef.current = 'generating'
          setInviteCodeStatus('generating')
        }
        return
      }

      const lastStatus = invitePollLastStatusRef.current
      const needsInitialPolling = lastStatus === null
        || lastStatus === 'disabled'
        || lastStatus === 'server_stopped'
        || lastStatus === 'waiting_authorization'
        || lastStatus === 'authorization_failed'
      const shouldStartPolling = needsInitialPolling
        || shouldResetRuntimeGeneration
      const shouldStartPollingWithoutCurrentCode = shouldStartPolling && !inviteCodeRef.current
      if (shouldStartPollingWithoutCurrentCode) {
        inviteRequestGenerationRef.current += 1
        invitePollAttemptsRef.current = 0
        invitePollBudgetExhaustedRef.current = false
        invitePollLastStatusRef.current = 'generating'
        setInviteCodeLoading(false)
        setInviteCodeStatus('generating')
        setInviteCodeError(null)
        setInvitePollRequested(true)
      }
    } catch {
      // 保留上次已知状态，不向用户暴露错误
    }
  }, [instanceId, updateInviteCode])

  const refreshSaves = useCallback(async () => {
    setSavesError(null)
    try {
      const res = await getSaves(instanceId, dashboardAbortRef.current.signal)
      setSaves(res)
    } catch (e) {
      setSavesError(errorMessage(e))
    }
  }, [instanceId])

  const refreshMods = useCallback(async () => {
    setModsError(null)
    try {
      const res = await getMods(instanceId, dashboardAbortRef.current.signal)
      setMods(res)
    } catch (e) {
      setModsError(errorMessage(e))
    }
  }, [instanceId])

  const refreshPlayers = useCallback(async (signal?: AbortSignal) => {
    setPlayersLoading(true)
    setPlayersError(null)
    try {
      const res = await getInstancePlayers(instanceId, signal ?? dashboardAbortRef.current.signal)
      if (signal?.aborted || !dashboardMountedRef.current) return
      setPlayers(res)
    } catch (e) {
      if (!signal?.aborted && dashboardMountedRef.current) setPlayersError(errorMessage(e))
    } finally {
      setPlayersLoading(false)
    }
  }, [instanceId])

  const refreshJobs = useCallback(async (signal?: AbortSignal) => {
    const generation = ++jobsReadGeneration.current
    const requestSignal = signal ?? dashboardAbortRef.current.signal
    const stale = () => requestSignal.aborted || !dashboardMountedRef.current || generation !== jobsReadGeneration.current
    try {
      const res = await getJobs(requestSignal, { instanceId }).catch(error => {
        if (!submittedJobsRef.current.size) throw error
        return { jobs: knownJobsRef.current.filter(job => job.status !== 'running' && job.status !== 'queued') }
      })
      if (stale()) return
      const next = await reconcileInstanceJobs(instanceId, knownJobsRef.current, res.jobs, async id => {
        try {
          return (await getJob(id, requestSignal)).job
        } catch (error) {
          if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
            if (!stale()) submittedJobsRef.current.delete(id)
            return null
          }
          throw error
        }
      }, submittedJobsRef.current)
      if (stale()) return
      knownJobsRef.current = next
      setJobs(next)
    } catch {
      // 保留上次已知任务列表
    }
  }, [instanceId])

  const trackJob = useCallback((id: string) => {
    if (!id || !dashboardMountedRef.current) return
    submittedJobsRef.current.add(id)
    void refreshJobs()
  }, [refreshJobs])

  const appendJobLogs = useCallback((jobId: string, entries: JobLog[]) => {
    if (entries.length === 0) return
    setJobLogsByJobId((prev) => {
      const current = prev[jobId] ?? []
      const seen = new Set(current.map((entry) => entry.sequence))
      const next = [...current]
      for (const entry of entries) {
        if (seen.has(entry.sequence)) continue
        seen.add(entry.sequence)
        next.push({ ...entry, jobId })
      }
      if (next.length === current.length) return prev
      next.sort((a, b) => a.sequence - b.sequence)
      return { ...prev, [jobId]: next.slice(-200) }
    })
  }, [])

  const refreshHealth = useCallback(async () => {
    setHealthError(null)
    try {
      const res = await getHealthDiagnostics(dashboardAbortRef.current.signal)
      setHealth(res)
    } catch (e) {
      setHealthError(errorMessage(e))
    }
  }, [])

  const applyHealthDiagnostics = useCallback((res: HealthDiagnosticsResponse) => {
    setHealth(res)
    setHealthError(null)
  }, [])

  const refreshInviteCode = useCallback(async (signal?: AbortSignal) => {
    if (!dashboardMountedRef.current || document.visibilityState !== 'visible' || signal?.aborted) return
    if (inviteReadRef.current && !inviteReadRef.current.signal.aborted) return
    if (!steamInviteEnabledRef.current) {
      inviteRequestGenerationRef.current += 1
      invitePollBudgetExhaustedRef.current = false
      invitePollLastStatusRef.current = 'disabled'
      updateInviteCode(null)
      setInviteCodeStatus('disabled')
      setInviteCodeError(null)
      setInviteCodeLoading(false)
      setInvitePollRequested(false)
      return
    }
    if (invitePollBudgetExhaustedRef.current && !isLiveSteamInviteStatus(invitePollLastStatusRef.current)) return
    // 后端权威终态保持粘性；手动刷新和新 runtime 会先把 lastStatus 重置为
    // generating，因此仍能显式开启一次新的查询。
    if (invitePollLastStatusRef.current === 'auth_unavailable') return

    const controller = new AbortController()
    inviteReadRef.current = controller
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    const sessionGeneration = currentSessionGeneration()
    const inviteRequestGeneration = ++inviteRequestGenerationRef.current
    const inviteProjectionGeneration = ++inviteProjectionGenerationRef.current
    setInviteCodeLoading(true)
    setInviteCodeError(null)
    try {
      const res = await getInviteCode(instanceId, controller.signal)
      if (controller.signal.aborted || !dashboardMountedRef.current
        || sessionGeneration !== currentSessionGeneration()
        || document.visibilityState !== 'visible') return
      if (!isCurrentSteamInviteRequest(
        inviteRequestGeneration,
        inviteRequestGenerationRef.current,
        steamInviteEnabledRef.current,
      ) || !isCurrentSteamInviteProjection(
        inviteProjectionGeneration,
        inviteProjectionGenerationRef.current,
      )) return

      inviteSnapshotObservedRef.current = true
      if (!res.steamInviteEnabled || res.status === 'disabled') {
        // 该权威 disabled 响应同时使更早的 /state 与 invite 请求失效。
        inviteProjectionGenerationRef.current += 1
        inviteRequestGenerationRef.current += 1
        steamInviteEnabledRef.current = false
        const currentState = instanceStateRef.current
        if (currentState) {
          const disabledState = { ...currentState, steamInviteEnabled: false, inviteCode: '' }
          instanceStateRef.current = disabledState
          setInstanceState(disabledState)
        }
        staleInviteCodeRef.current = null
        invitePollAttemptsRef.current = 0
        invitePollBudgetExhaustedRef.current = false
        invitePollLastStatusRef.current = 'disabled'
        updateInviteCode(null)
        setInviteCodeStatus('disabled')
        setInviteCodeError(null)
        setInviteCodeLoading(false)
        setInvitePollRequested(false)
        return
      }
      // invite 响应已赢得共享 projection；阻止更早开始但更晚返回的 /state
      // 覆盖本次 ready/generating/terminal 结果。
      inviteProjectionGenerationRef.current += 1
      setInviteCodeStatus(res.status)
      invitePollLastStatusRef.current = res.status
      const nextCode = res.inviteCode.trim()
      const staleCode = Boolean(staleInviteCodeRef.current && nextCode === staleInviteCodeRef.current)
      const projectedCode = nextCode && nextCode.toLowerCase() !== 'n/a' && !staleCode ? nextCode : ''
      const currentState = instanceStateRef.current
      steamInviteEnabledRef.current = true
      if (currentState) {
        const enabledState = { ...currentState, steamInviteEnabled: true, inviteCode: projectedCode }
        instanceStateRef.current = enabledState
        setInstanceState(enabledState)
      }
      if (!nextCode || nextCode.toLowerCase() === 'n/a') {
        updateInviteCode(null)
        const shouldContinuePolling = shouldPollSteamInvite(
          instanceStateRef.current,
          true,
          null,
          res.status,
        )
        setInvitePollRequested(shouldContinuePolling)
        return
      }
      if (staleCode) {
        updateInviteCode(null)
        setInviteCodeStatus('generating')
        invitePollLastStatusRef.current = 'generating'
        setInvitePollRequested(true)
        return
      }
      staleInviteCodeRef.current = null
      invitePollAttemptsRef.current = 0
      invitePollBudgetExhaustedRef.current = false
      updateInviteCode(nextCode)
      setInvitePollRequested(shouldPollSteamInvite(instanceStateRef.current, true, nextCode, res.status))
      return
    } catch (e) {
      if (controller.signal.aborted || !dashboardMountedRef.current
        || sessionGeneration !== currentSessionGeneration()
        || document.visibilityState !== 'visible') return
      if (!isCurrentSteamInviteRequest(
        inviteRequestGeneration,
        inviteRequestGenerationRef.current,
        steamInviteEnabledRef.current,
      ) || !isCurrentSteamInviteProjection(
        inviteProjectionGeneration,
        inviteProjectionGenerationRef.current,
      )) return

      inviteProjectionGenerationRef.current += 1
      updateInviteCode(null)
      setInviteCodeError(errorMessage(e))
      const currentState = instanceStateRef.current
      if (currentState) {
        const failedState = { ...currentState, inviteCode: '' }
        instanceStateRef.current = failedState
        setInstanceState(failedState)
      }
      const runtimeMayStillBeWarming = currentState?.state === 'starting'
        || (currentState?.state === 'running' && currentState.steamInviteAuthState === 'ready')
      const failureStatus = runtimeMayStillBeWarming ? 'generating' : 'auth_unavailable'
      setInviteCodeStatus(failureStatus)
      invitePollLastStatusRef.current = failureStatus
      setInvitePollRequested(runtimeMayStillBeWarming)
      return
    } finally {
      signal?.removeEventListener('abort', abort)
      if (inviteReadRef.current === controller) inviteReadRef.current = null
      if (isCurrentSteamInviteRequest(
        inviteRequestGeneration,
        inviteRequestGenerationRef.current,
        steamInviteEnabledRef.current,
      )) {
        setInviteCodeLoading(false)
      }
    }
  }, [instanceId, updateInviteCode])

  const refreshPublicIP = useCallback(async () => {
    const generation = ++publicIPRequestGenerationRef.current
    setPublicIPRefreshing(true)
    setPublicIPError(null)
    setPublicIP(null)
    try {
      const connection = await getInstanceDirectConnect(instanceId)
      if (generation !== publicIPRequestGenerationRef.current) return
      const res = resolvePanelAccessHost(connection)
      if (!res) {
        throw new Error('无法读取当前世界的直连地址或游戏端口')
      }
      setPublicIP(res)
    } catch (e) {
      if (generation !== publicIPRequestGenerationRef.current) return
      setPublicIP(null)
      setPublicIPError(errorMessage(e))
    } finally {
      if (generation === publicIPRequestGenerationRef.current) setPublicIPRefreshing(false)
    }
  }, [instanceId])

  const clearInviteCode = useCallback(() => {
    inviteProjectionGenerationRef.current += 1
    inviteRequestGenerationRef.current += 1
    staleInviteCodeRef.current = null
    invitePollAttemptsRef.current = 0
    invitePollBudgetExhaustedRef.current = false
    invitePollLastStatusRef.current = steamInviteEnabledRef.current ? 'server_stopped' : 'disabled'
    setInviteCodeLoading(false)
    setInvitePollRequested(false)
    const currentState = instanceStateRef.current
    if (currentState) {
      const clearedState = { ...currentState, inviteCode: '' }
      instanceStateRef.current = clearedState
      setInstanceState(clearedState)
    }
    updateInviteCode(null)
    setInviteCodeError(null)
    setInviteCodeStatus(invitePollLastStatusRef.current)
  }, [updateInviteCode])

  const applySteamInviteSetup = useCallback((worldId: string, visible: boolean) => {
    const current = instanceStateRef.current
    if (!dashboardMountedRef.current || !current || current.instanceId !== worldId || instanceId !== worldId) return
    // The PUT is authoritative even if the next background read fails.
    // Supersede reads started before the write, including any live code request.
    const next = { ...current, steamInviteSetupVisible: visible }
    instanceStateRef.current = next
    setInstanceState(next)
    steamInviteEnabledRef.current = steamInviteIsEnabled(next)
    if (!steamInviteEnabledRef.current) {
      inviteReadRef.current?.abort()
      clearInviteCode()
    }
    void refreshInstanceState()
  }, [clearInviteCode, instanceId, refreshInstanceState])

  const requestInviteCodeRefresh = useCallback(() => {
    if (!steamInviteEnabledRef.current) return
    inviteProjectionGenerationRef.current += 1
    inviteRequestGenerationRef.current += 1
    staleInviteCodeRef.current = inviteCodeRef.current
    invitePollAttemptsRef.current = 0
    invitePollBudgetExhaustedRef.current = false
    invitePollLastStatusRef.current = 'generating'
    setInviteCodeLoading(false)
    setInvitePollRequested(true)
    const currentState = instanceStateRef.current
    if (currentState) {
      const refreshingState = { ...currentState, inviteCode: '' }
      instanceStateRef.current = refreshingState
      setInstanceState(refreshingState)
    }
    updateInviteCode(null)
    setInviteCodeStatus('generating')
    setInviteCodeError(null)
  }, [updateInviteCode])

  const refreshAll = useCallback(() => {
    void (async () => {
      await refreshInstanceState()
      if (steamInviteEnabledRef.current) await refreshInviteCode()
    })()
    void refreshSaves()
    void refreshMods()
    void refreshPlayers()
    void refreshJobs()
    void refreshPublicIP()
  }, [
    refreshInstanceState,
    refreshSaves,
    refreshMods,
    refreshPlayers,
    refreshJobs,
    refreshInviteCode,
    refreshPublicIP,
  ])

  const refreshAfterJobFinished = useCallback(() => {
    void refreshJobs()
    void (async () => {
      await refreshInstanceState()
      if (dashboardMountedRef.current
        && document.visibilityState === 'visible'
        && steamInviteEnabledRef.current) {
        await refreshInviteCode()
      }
    })()
    void refreshSaves()
    void refreshMods()
    if (document.visibilityState === 'visible') {
      void refreshPlayers()
    }
    if (delayedJobRefreshRef.current !== null) clearTimeout(delayedJobRefreshRef.current)
    delayedJobRefreshRef.current = window.setTimeout(() => {
      delayedJobRefreshRef.current = null
      if (!dashboardMountedRef.current) return
      void (async () => {
        await refreshInstanceState()
        if (dashboardMountedRef.current
          && document.visibilityState === 'visible'
          && steamInviteEnabledRef.current) {
          await refreshInviteCode()
        }
      })()
      if (document.visibilityState === 'visible') {
        void refreshPlayers()
      }
    }, 1000)
  }, [refreshInstanceState, refreshInviteCode, refreshJobs, refreshMods, refreshPlayers, refreshSaves])

  useEffect(() => {
    dashboardMountedRef.current = true
    dashboardAbortRef.current = new AbortController()
    inviteSnapshotObservedRef.current = false
    invitePollLastStatusRef.current = null
    inviteCodeRef.current = null
    steamInviteEnabledRef.current = false
    instanceStateRef.current = null
    invitePollRuntimeStateRef.current = null
    invitePollAttemptsRef.current = 0
    invitePollBudgetExhaustedRef.current = false
    staleInviteCodeRef.current = null
    submittedJobsRef.current.clear()
    knownJobsRef.current = []
    setJobs([])
    setJobLogsByJobId({})
    setInstanceState(null)
    setInviteCode(null)
    setInviteCodeStatus(null)
    setInvitePollRequested(false)
    const init = async () => {
      setLoading(true)
      // 并发加载所有数据，单个失败不阻塞其他
      await Promise.allSettled([
        refreshInstanceState(),
        refreshSaves(),
        refreshMods(),
        refreshPlayers(),
        refreshJobs(),
      ])
      setLoading(false)
    }
    void init()
    void refreshPublicIP()
    const pauseInviteRead = () => {
      if (document.visibilityState !== 'visible') inviteReadRef.current?.abort()
    }
    document.addEventListener('visibilitychange', pauseInviteRead)

    // 每 30s 轮询实例状态和任务列表（任务列表兜底调度器触发的 job，SSE 只覆盖已知任务）
    const stopPolling = subscribeVisiblePoll(`dashboard:${currentSessionGeneration()}:${instanceId}`, 30_000,
      async signal => { await Promise.allSettled([refreshInstanceState(signal), refreshJobs(signal)]) }, { data: () => undefined }, false)

    return () => {
      dashboardMountedRef.current = false
      dashboardAbortRef.current.abort()
      jobsReadGeneration.current += 1
      publicIPRequestGenerationRef.current += 1
      instanceStateRequestGenerationRef.current += 1
      inviteRequestGenerationRef.current += 1
      inviteProjectionGenerationRef.current += 1
      inviteReadRef.current?.abort()
      inviteReadRef.current = null
      document.removeEventListener('visibilitychange', pauseInviteRead)
      stopPolling()
      if (delayedJobRefreshRef.current !== null) clearTimeout(delayedJobRefreshRef.current)
      for (const es of jobStreamsRef.current.values()) {
        es.close()
      }
      jobStreamsRef.current.clear()
    }
  }, [
    refreshInstanceState,
    refreshSaves,
    refreshMods,
    refreshPlayers,
    refreshJobs,
    refreshPublicIP,
  ])

  useEffect(() => {
    const recovered = () => refreshAll()
    window.addEventListener('panel-update-recovered', recovered)
    return () => window.removeEventListener('panel-update-recovered', recovered)
  }, [refreshAll])

  useEffect(() => {
    const activeJobIds = new Set(
      jobs
        .filter((job) => job.targetType === 'instance' && job.targetId === instanceId
          && (job.status === 'queued' || job.status === 'running'))
        .map((job) => job.id),
    )

    let justFinished = false
    for (const job of jobs) {
      if (!activeJobIds.has(job.id) && submittedJobsRef.current.delete(job.id)) justFinished = true
    }
    if (justFinished) refreshAfterJobFinished()

    for (const [jobId, es] of jobStreamsRef.current) {
      if (!activeJobIds.has(jobId)) {
        es.close()
        jobStreamsRef.current.delete(jobId)
      }
    }

    for (const jobId of activeJobIds) {
      if (jobStreamsRef.current.has(jobId)) continue
      void getLatestJobLogs(jobId, 200)
        .then((res) => appendJobLogs(jobId, res.logs))
        .catch(() => {
          // 实时流仍会继续写入后续日志；初始日志拉取失败不阻塞右栏显示任务。
        })
      const es = createJobEventSource(jobId)
      jobStreamsRef.current.set(jobId, es)
      es.addEventListener('log', (ev) => {
        try {
          const entry = JSON.parse((ev as MessageEvent<string>).data) as JobLog
          appendJobLogs(jobId, [entry])
        } catch {
          // Ignore malformed SSE payloads; the full job page remains the source of truth.
        }
      })
      es.addEventListener('finished', () => {
        if (jobStreamsRef.current.get(jobId) !== es) return
        es.close()
        jobStreamsRef.current.delete(jobId)
        submittedJobsRef.current.delete(jobId)
        refreshAfterJobFinished()
      })
      es.onerror = () => {
        if (jobStreamsRef.current.get(jobId) !== es) return
        if (es.readyState === EventSource.CLOSED) jobStreamsRef.current.delete(jobId)
        void refreshJobs()
        void refreshInstanceState()
      }
    }
  }, [appendJobLogs, instanceId, jobs, refreshAfterJobFinished, refreshInstanceState, refreshJobs])

  useEffect(() => {
    if (!instanceState?.state) return
    if (!steamInviteEnabled) {
      updateInviteCode(null)
      setInviteCodeStatus('disabled')
      setInviteCodeError(null)
      setInvitePollRequested(false)
    }
    if (instanceState.state === 'running' || instanceState.state === 'starting') {
      if (document.visibilityState === 'visible') {
        if (instanceState.state === 'running') void refreshPlayers()
      }
      return
    }
    updateInviteCode(null)
    if (steamInviteEnabled) setInviteCodeStatus('server_stopped')
    setInviteCodeError(null)
    // 服务器一旦不再是 running，就把在线玩家列表清空，避免下一次启动时
    // ServerControlPage 用上一轮运行时残留的"主机在线"快照误判为已就绪——
    // refreshPlayers() 请求可能因为容器还没起来而失败，失败分支不会清空
    // players，如果不在这里主动清空，旧快照会一直挂着直到请求成功为止。
    setPlayers(null)
    if (document.visibilityState === 'visible') {
      void refreshPlayers()
    }
    setPlayersError(null)
  }, [instanceState?.state, refreshInviteCode, refreshPlayers, steamInviteEnabled, updateInviteCode])

  useEffect(() => {
    const activeSaveName = saves?.activeSaveName ?? ''
    if (activeSaveNameRef.current === null) {
      activeSaveNameRef.current = activeSaveName
      return
    }
    if (activeSaveNameRef.current === activeSaveName) return
    activeSaveNameRef.current = activeSaveName
    void refreshMods()
  }, [saves?.activeSaveName, refreshMods])

  useEffect(() => {
    if (instanceState?.state !== 'running') return
    return subscribeVisiblePoll(`players:${currentSessionGeneration()}:${instanceId}`, 5_000,
      signal => refreshPlayers(signal), { data: () => undefined }, false)
  }, [instanceId, instanceState?.state, refreshPlayers])

  useEffect(() => {
    if (!steamInviteEnabled || (instanceState?.state !== 'running' && instanceState?.state !== 'starting')) return
    // A cached /state must not suppress the first read or its resume listener.
    // This subscription owns the single timer, in-flight read and visibility cancellation.
    return subscribeVisiblePoll(`invite:${currentSessionGeneration()}:${instanceId}`, STEAM_INVITE_POLL_INTERVAL_MS, async signal => {
      if (signal.aborted || document.visibilityState !== 'visible') return
      if (inviteSnapshotObservedRef.current && !shouldPollSteamInvite(
        instanceStateRef.current, true, inviteCodeRef.current, invitePollLastStatusRef.current,
      )) return
      await refreshInstanceState(signal)
      if (signal.aborted || document.visibilityState !== 'visible' || !steamInviteEnabledRef.current) return
      const currentRuntimeState = instanceStateRef.current?.state
      if (currentRuntimeState !== 'starting' && currentRuntimeState !== 'running') return
      if (!isLiveSteamInviteStatus(invitePollLastStatusRef.current)
        && steamInvitePollBudgetExhausted(invitePollAttemptsRef.current, STEAM_INVITE_POLL_MAX_ATTEMPTS)) {
        invitePollBudgetExhaustedRef.current = true
        if (invitePollLastStatusRef.current === null || invitePollLastStatusRef.current === 'generating' || invitePollLastStatusRef.current === 'ready') {
          // 这里只改变展示终态，不覆盖最后一次请求状态：若 runtime 随后从
          // starting 进入 running，后端 generating 证据仍会开启新的运行代预算。
          setInviteCodeStatus('auth_unavailable')
        }
        setInvitePollRequested(false)
        return
      }
      if (!isLiveSteamInviteStatus(invitePollLastStatusRef.current)) invitePollAttemptsRef.current += 1
      await refreshInviteCode(signal)
      const pollStatus = invitePollLastStatusRef.current
      if (signal.aborted) return
      if (!isLiveSteamInviteStatus(pollStatus)
        && steamInvitePollBudgetExhausted(invitePollAttemptsRef.current, STEAM_INVITE_POLL_MAX_ATTEMPTS)) {
        if (pollStatus === null || pollStatus === 'generating') {
          invitePollBudgetExhaustedRef.current = true
          // 本地预算终态与后端权威 auth_unavailable 分开保存，避免前者阻断
          // starting → running 后的新一轮暖机查询。
          setInviteCodeStatus('auth_unavailable')
          setInvitePollRequested(false)
        }
        return
      }
    }, { data: () => undefined })
  }, [instanceId, instanceState?.state, steamInviteEnabled, refreshInstanceState, refreshInviteCode])

  return {
    ...panelUpdate,
    instanceState,
    saves,
    mods,
    players,
    jobs,
    jobLogsByJobId,
    health,
    inviteCode,
    inviteCodeStatus,
    publicIP,
    savesError,
    modsError,
    playersError,
    healthError,
    inviteCodeError,
    publicIPError,
    loading,
    playersLoading,
    inviteCodeRefreshing: steamInviteEnabled && (inviteCodeLoading || (invitePollRequested && !isLiveSteamInviteStatus(inviteCodeStatus))),
    publicIPRefreshing,
    refreshAll,
    refreshInstanceState,
    applySteamInviteSetup,
    refreshSaves,
    refreshMods,
    refreshPlayers,
    refreshJobs,
    trackJob,
    refreshHealth,
    applyHealthDiagnostics,
    refreshInviteCode,
    refreshPublicIP,
    clearInviteCode,
    requestInviteCodeRefresh,
  }
}
