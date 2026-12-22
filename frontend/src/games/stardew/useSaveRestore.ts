import { useEffect, useRef, useState } from 'react'
import { ApiError, getJob, restoreSaveBackup } from '../../api'
import { errorMessage, isTerminalJobStatus } from '../../core/helpers'
import type { BackupInfo, Job, SaveInfo } from '../../types'

type SaveRestoreOptions = {
  instanceId: string
  jobs: Job[]
  saves: SaveInfo[]
  isAdmin: boolean
  isRunning: boolean
  busy: boolean
  setBusy: (busy: boolean) => void
  onJobStarted: (jobId: string) => void
  onStateRefresh: () => void
  onSavesChanged?: () => void
  loadSaves: () => Promise<void>
  loadBackups: () => Promise<void>
  clearBackupMessage?: () => void
}

export function useSaveRestore({
  instanceId,
  jobs,
  saves,
  isAdmin,
  isRunning,
  busy,
  setBusy,
  onJobStarted,
  onStateRefresh,
  onSavesChanged,
  loadSaves,
  loadBackups,
  clearBackupMessage,
}: SaveRestoreOptions) {
  const [restoreBackup, setRestoreBackup] = useState<BackupInfo | null>(null)
  const [restoreNeedsOverwrite, setRestoreNeedsOverwrite] = useState(false)
  const [restoreError, setRestoreError] = useState('')
  const submitting = useRef(false)
  const [submittedJobId, setSubmittedJobId] = useState('')
  const [jobError, setJobError] = useState('')
  const [recovered, setRecovered] = useState<Job | null>(null)
  const submitted = jobs.find(job => job.id === submittedJobId && job.targetType === 'instance' && job.targetId === instanceId)
    ?? (recovered?.id === submittedJobId ? recovered : null)
  const activeRestore = jobs.some(job => job.targetId === instanceId && job.operation === 'restore_restart' && !isTerminalJobStatus(job.status))
  const restorePending = activeRestore || Boolean(submittedJobId && !submitted)
  const restoreBlocked = busy || !isAdmin || restorePending

  // A job can disappear from the dashboard between acceptance and the
  // next refresh. Only read its exact ID. Never resubmit on a lost result.
  useEffect(() => {
    if (!submittedJobId || submitted) return
    const controller = new AbortController()
    const unavailable = () => {
      setJobError('回档任务已不可查。请先核对存档和服务器状态，避免重复提交。')
      setSubmittedJobId('')
    }
    const read = async () => {
      try {
        const { job } = await getJob(submittedJobId, controller.signal)
        if (controller.signal.aborted) return
        if (job.id !== submittedJobId || job.targetType !== 'instance' || job.targetId !== instanceId || job.operation !== 'restore_restart') {
          unavailable()
          return
        }
        if (isTerminalJobStatus(job.status)) {
          setRecovered(job)
          return
        }
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
          unavailable()
          return
        }
      }
      timer = window.setTimeout(read, 10_000)
    }
    let timer = window.setTimeout(read, 3_000)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [instanceId, submittedJobId, submitted])

  useEffect(() => {
    if (!submitted || !isTerminalJobStatus(submitted.status)) return
    setSubmittedJobId('')
    setRecovered(null)
    if (submitted.status !== 'succeeded') setJobError(submitted.errorMessage || '回档未完成，请查看任务日志。')
    void loadBackups()
    void loadSaves()
  }, [submitted, loadBackups, loadSaves])

  function openRestoreDialog(backup: BackupInfo) {
    if (restoreBlocked || submitting.current) return
    setJobError('')
    setRestoreBackup(backup)
    setRestoreNeedsOverwrite(saves.some((save) => save.name === backup.saveName))
    setRestoreError('')
  }

  function cancelRestoreDialog() {
    if (submitting.current) return
    setRestoreBackup(null)
    setRestoreNeedsOverwrite(false)
    setRestoreError('')
  }

  async function handleRestoreConfirmed(overwrite: boolean) {
    if (!restoreBackup || restoreBlocked || submitting.current) return
    submitting.current = true
    setBusy(true)
    setRestoreError('')
    try {
      clearBackupMessage?.()
      const result = await restoreSaveBackup(restoreBackup.name, overwrite, isRunning, instanceId)
      setRestoreBackup(null)
      setRestoreNeedsOverwrite(false)
      if (result.jobId) {
        setSubmittedJobId(result.jobId)
        onJobStarted(result.jobId)
      } else {
        await Promise.all([loadSaves(), loadBackups()])
        onStateRefresh()
        onSavesChanged?.()
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === 'save_exists') {
        setRestoreNeedsOverwrite(true)
        setRestoreError('同名存档已存在。确认覆盖后，系统会先备份当前存档再恢复此备份。')
      } else {
        setRestoreError(errorMessage(error))
      }
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  const restoreSaveExists = restoreBackup ? saves.some((save) => save.name === restoreBackup.saveName) : false

  return {
    restoreBackup,
    restoreNeedsOverwrite,
    restoreError,
    restoreSaveExists,
    restoreBlocked,
    restorePending,
    restoreJobError: jobError,
    openRestoreDialog,
    cancelRestoreDialog,
    handleRestoreConfirmed,
  }
}
