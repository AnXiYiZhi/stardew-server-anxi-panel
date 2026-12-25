import { useLayoutEffect, useRef, useState } from 'react'
import { ApiError, getJob, steamAuthLogin } from '../../api'
import { errorMessage } from '../../core/helpers'
import { routeToPath } from './stardew-routes'
import { steamAuthRequiresStop } from './steam-invite-state'
import type { StardewDashboardData, StardewNavigateOptions, StardewRoute } from './stardew-routes'

type UseSteamAuthLoginOptions = {
  instanceState: StardewDashboardData['instanceState']
  onNavigate?: (route: StardewRoute, options?: StardewNavigateOptions) => void
  onStarted?: (jobId: string) => void
}

export async function startOrResumeSteamAuth(targetId: string) {
  try {
    const response = await steamAuthLogin(targetId)
    return response.jobId
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'install_in_progress') throw error
    const details = error.details
    if (!details || typeof details !== 'object' || !('jobId' in details)
      || typeof details.jobId !== 'string' || !details.jobId) throw error
    const { job } = await getJob(details.jobId)
    if (job.id !== details.jobId || job.type !== 'stardew_steam_auth'
      || job.targetType !== 'instance' || job.targetId !== targetId) {
      throw new Error('无法确认当前世界的 Steam 授权任务，请刷新后重试。')
    }
    return job.id
  }
}

export function useSteamAuthLogin({ instanceState, onNavigate, onStarted }: UseSteamAuthLoginOptions) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const request = useRef<symbol | null>(null)
  const targetId = instanceState?.instanceId
  const requiresStop = steamAuthRequiresStop(instanceState)
  const label = busy ? '发起中…' : requiresStop ? '停服后授权' : '重新授权'

  useLayoutEffect(() => {
    setBusy(false)
    setMessage(null)
    return () => { request.current = null }
  }, [targetId])

  async function login() {
    if (!targetId || request.current || requiresStop || instanceState?.maintenance) return
    const current = Symbol()
    request.current = current
    setBusy(true)
    setMessage(null)
    try {
      const jobId = await startOrResumeSteamAuth(targetId)
      if (request.current !== current) return
      onStarted?.(jobId)
      if (onNavigate) onNavigate('install', { installJobId: jobId })
      else window.location.href = routeToPath('install', { installJobId: jobId }, targetId)
    } catch (error) {
      if (request.current === current) setMessage(errorMessage(error))
    } finally {
      if (request.current === current) {
        request.current = null
        setBusy(false)
      }
    }
  }

  return {
    busy,
    label,
    message,
    requiresStop,
    login,
    title: requiresStop
      ? '请先停止服务器，再进行 Steam 邀请码授权'
      : undefined,
  }
}
