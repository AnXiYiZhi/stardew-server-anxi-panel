import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ApiError,
  applyPanelUpdate,
  checkPanelUpdate,
  getPanelUpdateApplyStatus,
  getPanelUpdateDryRunStatus,
  getPanelUpdateStatus,
  getVersion,
  runPanelUpdateDryRun,
} from '../../api'
import type { FullStackUpgradeStatus, PanelUpdateApplyStatus, PanelUpdateDryRunStatus, PanelUpdateStatus, VersionInfo } from '../../api'
import type { CurrentUser } from '../../types'
import { errorMessage } from '../../core/helpers'
import { isPanelUpdateActive, isPanelUpdateTerminal, matchesPanelApply, panelUpdatePhaseLabel, reconnectDelay } from './panel-update-machine'
import { withoutVersionPrefix } from './update-status.ts'
import './PanelUpdateProvider.css'
import { useFullStackUpgrade } from './useFullStackUpgrade'
import { projectFullStackApply, selectCurrentFullStackUpgrade, selectHistoricalFullStackRecovery } from './full-stack-state'
import { UpdateDetailsDialog } from './UpdateDetailsDialog'
import { storedGameLibraryBackground, type GameLibraryBackground } from '../game-library-state'

type ReconnectMode = 'idle' | 'offline' | 'timeout'

export type PanelUpdateContextValue = ReturnType<typeof useFullStackUpgrade> & {
  versionInfo: VersionInfo | null
  updateStatus: PanelUpdateStatus | null
  updateDryRun: PanelUpdateDryRunStatus | null
  updateApply: PanelUpdateApplyStatus | null
  panelApplyRecord: PanelUpdateApplyStatus | null
  rawFullStackUpgrade: FullStackUpgradeStatus | null
  historicalFullStackRecovery: FullStackUpgradeStatus | null
  updateError: string | null
  updateDryRunError: string | null
  updateApplyError: string | null
  updateChecking: boolean
  updateDryRunChecking: boolean
  updateApplyStarting: boolean
  updateDialogOpen: boolean
  updateTheme: GameLibraryBackground
  setUpdateTheme: (theme: GameLibraryBackground) => void
  reconnectMode: ReconnectMode
  reconnectAttempts: number
  refreshUpdateStatus: (manual?: boolean) => Promise<void>
  runUpdateDryRun: (targetVersion: string) => Promise<void>
  applyUpdate: (noticeDigest?: string) => Promise<void>
  openUpdateDialog: () => void
  closeUpdateDialog: () => void
  continueReconnect: () => void
}

const PanelUpdateContext = createContext<PanelUpdateContextValue | null>(null)
const RECONNECT_TIMEOUT_MS = 180_000

async function probePanel(expectedVersion: string): Promise<boolean> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 5_000)
  try {
    const [healthResponse, versionResponse] = await Promise.all([
      fetch('/health', { cache: 'no-store', credentials: 'include', signal: controller.signal }),
      fetch('/api/version', { cache: 'no-store', credentials: 'include', signal: controller.signal }),
    ])
    if (!healthResponse.ok || !versionResponse.ok) return false
    const health = await healthResponse.json() as { status?: string }
    const version = await versionResponse.json() as VersionInfo
    const normalizedExpected = expectedVersion.replace(/^[vV]/, '')
    const normalizedActual = version.version.replace(/^[vV]/, '')
    return health.status === 'ok' && Boolean(normalizedActual) && (
      !normalizedExpected || normalizedActual === normalizedExpected
    )
  } catch {
    return false
  } finally {
    window.clearTimeout(timeout)
  }
}

export function PanelUpdateProvider({ user, children }: { user: CurrentUser; children: ReactNode }) {
  const isAdmin = user.role === 'admin'
  const [versionInfo, setVersionInfo] = useState<VersionInfo | null>(null)
  const [updateStatus, setUpdateStatus] = useState<PanelUpdateStatus | null>(null)
  const [dryRunRecord, setUpdateDryRun] = useState<PanelUpdateDryRunStatus | null>(null)
  const [dryRunRead, setDryRunRead] = useState<{ accepted?: PanelUpdateDryRunStatus }>({})
  const dryRunTarget = withoutVersionPrefix(updateStatus?.latestVersion)
  const updateDryRun = dryRunTarget && dryRunTarget !== withoutVersionPrefix(dryRunRecord?.targetVersion) ? null : dryRunRecord
  const dryRunSubmitting = useRef(false)
  const dryRunEpoch = useRef(0)
  const [updateApply, setUpdateApply] = useState<PanelUpdateApplyStatus | null>(null)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const [updateDryRunError, setUpdateDryRunError] = useState<string | null>(null)
  const [updateApplyError, setUpdateApplyError] = useState<string | null>(null)
  const [updateChecking, setUpdateChecking] = useState(false)
  const [updateDryRunChecking, setUpdateDryRunChecking] = useState(false)
  const [updateApplyStarting, setUpdateApplyStarting] = useState(false)
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false)
  const [updateTheme, setUpdateTheme] = useState<GameLibraryBackground>(() => storedGameLibraryBackground().background)
  const [reconnectMode, setReconnectMode] = useState<ReconnectMode>('idle')
  const [reconnectAttempts, setReconnectAttempts] = useState(0)
  const [reconnectGeneration, setReconnectGeneration] = useState(0)
  const reconnectStartedRef = useRef(0)
  const reconnectGenerationRef = useRef(0)
  const submission = useRef<{ requestId: string; previousId?: string } | null>(null)
  const observeApply = useCallback((value: PanelUpdateApplyStatus) => {
    if (submission.current) return
    setUpdateApply((current) => current && isPanelUpdateActive(current) && !matchesPanelApply(current, value) ? current : value)
  }, [])
  const fullStack = useFullStackUpgrade(user.id,isAdmin,observeApply,useCallback((offline:boolean)=>{
    if (submission.current) return
    if(offline) {
      if(!reconnectStartedRef.current) reconnectStartedRef.current=Date.now()
      setReconnectMode(Date.now()-reconnectStartedRef.current>=RECONNECT_TIMEOUT_MS ? 'timeout' : 'offline')
      setReconnectAttempts(value=>value+1)
    } else {
      reconnectStartedRef.current=0
      setReconnectMode('idle')
      setReconnectAttempts(0)
    }
  },[]),useCallback(()=>{
    if (submission.current) return
    setUpdateDialogOpen(true)
    window.dispatchEvent(new CustomEvent('panel-update-recovered'))
  },[]))
  const currentFullStackUpgrade = useMemo(()=>selectCurrentFullStackUpgrade(updateApply,fullStack.fullStackUpgrade,versionInfo?.version || updateStatus?.currentVersion || ''),[updateApply,fullStack.fullStackUpgrade,versionInfo?.version,updateStatus?.currentVersion])
  const historicalFullStackRecovery = useMemo(()=>selectHistoricalFullStackRecovery(fullStack.fullStackUpgrade,currentFullStackUpgrade),[fullStack.fullStackUpgrade,currentFullStackUpgrade])
  const projectedApply = useMemo(()=>projectFullStackApply(updateApply,currentFullStackUpgrade,versionInfo?.version || updateStatus?.currentVersion || ''),[updateApply,currentFullStackUpgrade,versionInfo?.version,updateStatus?.currentVersion])

  const refreshUpdateStatus = useCallback(async (manual = false) => {
    if (manual && !isAdmin) return
    if (manual) {
      setUpdateChecking(true)
      if (!dryRunSubmitting.current) setDryRunRead({})
    }
    setUpdateError(null)
    try {
      const generation = reconnectGenerationRef.current
      const [status] = await Promise.all([
        manual ? checkPanelUpdate() : getPanelUpdateStatus(),
        manual ? getPanelUpdateApplyStatus().then((value) => {
          if (generation === reconnectGenerationRef.current) observeApply(value)
        }).catch(() => undefined) : undefined,
      ])
      setUpdateStatus(status)
    } catch (error) {
      setUpdateError(errorMessage(error))
    } finally {
      if (manual) setUpdateChecking(false)
    }
  }, [isAdmin, observeApply])

  const runUpdateDryRun = useCallback(async (targetVersion: string) => {
    if (!isAdmin || dryRunSubmitting.current) return
    dryRunSubmitting.current = true
    ++dryRunEpoch.current
    setUpdateDryRunChecking(true)
    setUpdateDryRunError(null)
    try {
      const accepted = await runPanelUpdateDryRun(targetVersion)
      setUpdateDryRun(accepted)
      setDryRunRead({ accepted })
    } catch (error) {
      setUpdateDryRunError(errorMessage(error))
      if (!(error instanceof ApiError) || error.status >= 500) setDryRunRead({})
    } finally {
      dryRunSubmitting.current = false
      setUpdateDryRunChecking(false)
    }
  }, [isAdmin])

  const applyUpdate = useCallback(async (noticeDigest?: string) => {
    if (!isAdmin || submission.current || isPanelUpdateActive(updateApply)) return
    const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')
    submission.current = { requestId, previousId: updateApply?.updateId }
    const generation = ++reconnectGenerationRef.current
    const now = new Date().toISOString()
    const pending: PanelUpdateApplyStatus = {
      updateId: 'pending-response', requestId, phase: 'checking', progress: 5,
      fromVersion: updateStatus?.currentVersion || versionInfo?.version || '',
      toVersion: updateStatus?.latestVersion || '',
      originalImage: '', originalDigest: '', selectedImage: '', selectedDigest: '',
      errorCode: '', error: '', result: '', logs: [], startedAt: now, updatedAt: now, finishedAt: null,
    }
    setUpdateApplyStarting(true)
    setUpdateApplyError(null)
    try {
      const apply = await applyPanelUpdate(noticeDigest, pending.toVersion, requestId)
      if (!apply?.updateId || (apply.requestId && !matchesPanelApply(pending, apply, submission.current.previousId))) {
        throw new Error('升级回执与本次请求不一致')
      }
      if (isPanelUpdateTerminal(apply)) submission.current = null
      setUpdateApply(apply)
      reconnectStartedRef.current = Date.now()
      setReconnectAttempts(0)
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408) {
        submission.current = null
        setUpdateApplyError(errorMessage(error))
      } else {
        setUpdateApply(pending)
        reconnectStartedRef.current = Date.now()
        setReconnectMode('offline')
        setUpdateApplyError('尚未确认本次升级是否受理，正在核对请求记录。请勿重复提交。')
      }
    } finally {
      setReconnectGeneration(generation)
      setUpdateApplyStarting(false)
    }
  }, [isAdmin, updateStatus, versionInfo, updateApply])

  const continueReconnect = useCallback(() => {
    reconnectStartedRef.current = Date.now()
    reconnectGenerationRef.current += 1
    setReconnectGeneration((value) => value + 1)
    setReconnectAttempts(0)
    setReconnectMode('offline')
  }, [])

  useEffect(() => {
    let cancelled = false
    const generation = reconnectGenerationRef.current
    void Promise.allSettled([
      getVersion().then((value) => { if (!cancelled) setVersionInfo(value) }),
      getPanelUpdateStatus().then((value) => { if (!cancelled) setUpdateStatus(value) }),
      ...(isAdmin ? [
        getPanelUpdateApplyStatus().then((value) => {
          if (!cancelled && generation === reconnectGenerationRef.current) observeApply(value)
        }).catch((error) => {
          if (!(error instanceof ApiError && error.status === 404) && !cancelled && !submission.current) setUpdateApplyError(errorMessage(error))
        }),
      ] : []),
    ])
    return () => { cancelled = true }
  }, [isAdmin, observeApply])

  useEffect(() => {
    const waiting = !updateStatus || updateStatus.checkStatus === 'pending' || updateStatus.checkStatus === 'checking'
    const timer = window.setTimeout(() => void refreshUpdateStatus(), waiting ? 5_000 : 15 * 60_000)
    return () => window.clearTimeout(timer)
  }, [refreshUpdateStatus, updateStatus])

  const canReadDryRun = isAdmin && Boolean(updateStatus || updateError)
  useEffect(() => {
    if (!canReadDryRun || dryRunSubmitting.current) return
    const epoch = ++dryRunEpoch.current
    const controller = new AbortController()
    let timer = 0
    const stale = () => controller.signal.aborted || epoch !== dryRunEpoch.current
    const active = (record: PanelUpdateDryRunStatus) => record.phase === 'starting' || record.phase === 'running'
    const accepted = dryRunRead.accepted
    const expected = accepted && withoutVersionPrefix(accepted.targetVersion) === dryRunTarget ? accepted : null
    const poll = async (failures = 0): Promise<void> => {
      if (stale()) return
      try {
        const value = await getPanelUpdateDryRunStatus(controller.signal)
        if (stale()) return
        if (expected && value.id !== expected.id && Date.parse(value.startedAt) <= Date.parse(expected.startedAt)) {
          throw new Error('尚未读取到本次预检记录')
        }
        setUpdateDryRun(value)
        setUpdateDryRunError(null)
        if (active(value) && (!dryRunTarget || dryRunTarget === withoutVersionPrefix(value.targetVersion))) {
          timer = window.setTimeout(() => void poll(), 2_000)
        }
      } catch (error) {
        if (stale()) return
        if (error instanceof ApiError && error.status === 404 && !expected) {
          setUpdateDryRun(null)
          setUpdateDryRunError(null)
          return
        }
        const retry = failures < 6
        setUpdateDryRunError(errorMessage(error) + (retry ? '，正在重试读取预检结果。' : '，请点击“重新检查”刷新预检结果。'))
        if (retry) timer = window.setTimeout(() => void poll(failures + 1), reconnectDelay(failures))
      }
    }
    if (!expected) void poll()
    else if (active(expected)) timer = window.setTimeout(() => void poll(), 2_000)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [canReadDryRun, dryRunRead, dryRunTarget, user.id])

  useEffect(() => {
    if (!isAdmin || !updateApply || !isPanelUpdateActive(updateApply) ||
        (currentFullStackUpgrade?.authorizedAt && !submission.current)) return
    let cancelled = false
    let timer = 0
    const generation = reconnectGenerationRef.current
    const stale = () => cancelled || generation !== reconnectGenerationRef.current
    const expected = updateApply
    const previousId = submission.current?.previousId

    const accept = async (status: PanelUpdateApplyStatus) => {
      if (stale() || !matchesPanelApply(expected, status, previousId)) return false
      setUpdateApply(status)
      setUpdateApplyError(null)
      if (!isPanelUpdateTerminal(status)) {
        timer = window.setTimeout(() => void poll(0), 1_500)
        return true
      }
      submission.current = null
      reconnectStartedRef.current = 0
      setReconnectMode('idle')
      setReconnectAttempts(0)
      setUpdateDialogOpen(true)
      const [versionResult, updateResult] = await Promise.allSettled([getVersion(), getPanelUpdateStatus()])
      if (generation !== reconnectGenerationRef.current) return true
      if (versionResult.status === 'fulfilled') setVersionInfo(versionResult.value)
      if (updateResult.status === 'fulfilled') setUpdateStatus(updateResult.value)
      window.dispatchEvent(new CustomEvent('panel-update-recovered'))
      return true
    }

    const poll = async (attempt: number): Promise<void> => {
      if (stale()) return
      try {
        if (await accept(await getPanelUpdateApplyStatus())) return
        if (stale()) return
        setUpdateApplyError('当前记录属于其他升级，正在继续核对本次请求。')
      } catch {
        if (stale()) return
        if (await probePanel(expected.toVersion) && !stale()) {
          try {
            if (await accept(await getPanelUpdateApplyStatus())) return
          } catch {
            // A healthy Panel may still be waiting for the helper's status.
          }
        }
      }
      if (stale()) return
      if (!reconnectStartedRef.current) reconnectStartedRef.current = Date.now()
      const timeout = Date.now() - reconnectStartedRef.current >= RECONNECT_TIMEOUT_MS
      setReconnectMode(timeout ? 'timeout' : 'offline')
      setReconnectAttempts(attempt + 1)
      if (!timeout) timer = window.setTimeout(() => void poll(attempt + 1), reconnectDelay(attempt))
    }
    void poll(0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [isAdmin, reconnectGeneration, updateApply?.updateId, updateApply?.phase, updateApply?.toVersion, currentFullStackUpgrade?.authorizedAt])

  const openUpdateDialog = useCallback(() => setUpdateDialogOpen(true), [])
  const closeUpdateDialog = useCallback(() => setUpdateDialogOpen(false), [])
  const value = useMemo<PanelUpdateContextValue>(() => ({
    ...fullStack,
    fullStackUpgrade:currentFullStackUpgrade,rawFullStackUpgrade:fullStack.fullStackUpgrade,
    historicalFullStackRecovery,
    versionInfo, updateStatus, updateDryRun, updateApply:projectedApply,panelApplyRecord:updateApply,
    updateError, updateDryRunError, updateApplyError,
    updateChecking, updateDryRunChecking, updateApplyStarting,
    updateDialogOpen, updateTheme, setUpdateTheme, reconnectMode, reconnectAttempts,
    refreshUpdateStatus, runUpdateDryRun, applyUpdate,
    openUpdateDialog,
    closeUpdateDialog,
    continueReconnect,
  }), [
    versionInfo, updateStatus, updateDryRun, updateApply,projectedApply,fullStack,currentFullStackUpgrade,historicalFullStackRecovery,
    updateError, updateDryRunError, updateApplyError,
    updateChecking, updateDryRunChecking, updateApplyStarting,
    updateDialogOpen, updateTheme, reconnectMode, reconnectAttempts,
    refreshUpdateStatus, runUpdateDryRun, applyUpdate, continueReconnect, openUpdateDialog, closeUpdateDialog,
  ])

	const overlayPhase = panelUpdatePhaseLabel(projectedApply?.fullStack?.phase ?? projectedApply?.phase ?? '',projectedApply?.fullStack?.errorCode)
  return (
    <PanelUpdateContext.Provider value={value}>
      {children}
      {updateDialogOpen ? <UpdateDetailsDialog user={user} /> : null}
      {reconnectMode !== 'idle' ? (
        <div className="sd-panel-update-reconnect" role="alert" aria-live="assertive">
          <div className="sd-panel-update-reconnect-card">
            <div className="sd-panel-update-reconnect-sprite" aria-hidden="true">🌱</div>
            <p className="sd-panel-update-reconnect-kicker">PANEL UPDATE</p>
            <h1>{updateApply?.updateId === 'pending-response' ? '正在核对升级请求' : reconnectMode === 'timeout' ? '面板恢复时间比预期更长' : '面板正在升级'}</h1>
            <p className="sd-panel-update-reconnect-phase">{overlayPhase}</p>
            {updateApply?.updateId === 'pending-response' ? (
              <p>{updateApplyError || '尚未确认本次请求是否受理。请勿重复提交。'}</p>
            ) : reconnectMode === 'timeout' ? (
			  <p>全栈升级恢复时间比预期更长。游戏实例可能正在保存、备份、重启或回滚；请勿手动启动旧 Control。你可以继续等待，或稍后重新打开面板查看持久化状态。</p>
            ) : (
			  <p>Panel 会短暂离线；新 Panel 恢复后将继续校验全部实例，必要时保存、整档备份并重启游戏服务器。请不要重复点击或手动重启容器。</p>
            )}
            <div className="sd-panel-update-reconnect-progress" aria-hidden="true"><span /></div>
            <p className="sd-panel-update-reconnect-attempt">已自动尝试连接 {reconnectAttempts} 次</p>
            {reconnectMode === 'timeout' ? (
              <button type="button" onClick={continueReconnect}>继续自动等待</button>
            ) : null}
          </div>
        </div>
      ) : null}
    </PanelUpdateContext.Provider>
  )
}

export function usePanelUpdate(): PanelUpdateContextValue {
  const value = useContext(PanelUpdateContext)
  if (!value) throw new Error('usePanelUpdate must be used inside PanelUpdateProvider')
  return value
}
