import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, cancelFullStackUpgrade, confirmFullStackUpgrade, getFullStackUpgrade, getPanelUpdateApplyStatus, prepareFullStackUpgrade, recoverFullStackUpgrade } from '../../api'
import type { FullStackUpgradeStatus, PanelUpdateApplyStatus } from '../../api'
import { currentSessionGeneration } from '../../auth-session-events'
import { errorMessage } from '../../core/helpers'
import { fullStackConfirmationExpired, fullStackTerminal } from './full-stack-state'

type DisplayedPlan = Pick<FullStackUpgradeStatus, 'operationId' | 'planSha256'>

export function useFullStackUpgrade(userId: number, isAdmin: boolean, onPanel: (value:PanelUpdateApplyStatus)=>void, onConnection: (offline:boolean)=>void, onFinished:()=>void) {
  const [status,setStatus]=useState<FullStackUpgradeStatus|null>(null)
  const [error,setError]=useState<string|null>(null)
  const [busy,setBusy]=useState(false)
  const [readError, setReadError] = useState<string | null>(null)
  const [readPending, setReadPending] = useState(isAdmin)
  const statusRef=useRef(status)
  const generation=useRef(0)
  const acting=useRef(false)
  const finished=useRef('')
  const projection=useRef(0)
  const expiredOperation=useRef('')
  const sessionGeneration=currentSessionGeneration()
  const callbacks=useRef({onPanel,onConnection,onFinished})
  callbacks.current={onPanel,onConnection,onFinished}

  useEffect(()=>{
    const epoch=++generation.current
    const session=currentSessionGeneration()
    const controller=new AbortController()
    let timer:ReturnType<typeof setTimeout>|undefined
    let cancelled=false
    let reading=false
    statusRef.current=null
    setStatus(null)
    setError(null)
    setReadPending(isAdmin)
    setReadError(null)
    setBusy(false)
    acting.current=false
    expiredOperation.current=''
    if (!isAdmin) return ()=>{controller.abort();generation.current++}
    const poll=async()=>{
      if(reading || acting.current || document.visibilityState!=='visible' && !statusRef.current?.authorizedAt) {
        clearTimeout(timer)
        timer=setTimeout(()=>void poll(),1500)
        return
      }
      reading=true
      const request=++projection.current
      try {
        const observed=await getFullStackUpgrade(controller.signal)
        if(cancelled || epoch!==generation.current || session!==currentSessionGeneration() || request!==projection.current)return
        const previous = statusRef.current
        const awaiting = observed.phase === 'awaiting_confirmation' && !observed.authorizedAt
        const samePlan = previous?.operationId === observed.operationId && previous.planSha256 === observed.planSha256
        // A failed confirm does not rewrite the server's prepared record. A GET
        // of that exact record cannot make a rejected scope actionable again.
        let value = observed
        if (awaiting && samePlan && previous?.phase === 'scope_changed') {
          value = previous
        } else if (awaiting && observed.confirmationExpired === undefined && observed.operationId === expiredOperation.current) {
          value = { ...observed, confirmationExpired: true }
        } else {
          expiredOperation.current = ''
        }
        statusRef.current=value
        setStatus(value)
        setReadPending(false)
        setReadError(null)
        if (!samePlan || previous?.phase !== value.phase) setError(null)
        callbacks.current.onConnection(false)
        if(value.authorizedAt && (value.panelUpdateId || !value.continuation)) {
          try {
            const panel=await getPanelUpdateApplyStatus()
            if(!cancelled && epoch===generation.current && session===currentSessionGeneration() && request===projection.current) callbacks.current.onPanel(panel)
          } catch {}
        }
        if(value.authorizedAt && (fullStackTerminal(value.phase) || value.phase==='scope_changed') && finished.current!==value.operationId+value.phase) {
          finished.current=value.operationId+value.phase
          if(value.phase!=='succeeded' || previous?.operationId===value.operationId && previous.phase!=='succeeded') callbacks.current.onFinished()
        }
      } catch(e) {
        if(cancelled || epoch!==generation.current || session!==currentSessionGeneration() || request!==projection.current)return
        if(e instanceof ApiError && e.status===404) {
          if (statusRef.current) setError(null)
          statusRef.current=null
          setStatus(null)
          setReadPending(false)
          setReadError(null)
        } else if(statusRef.current?.authorizedAt && !fullStackTerminal(statusRef.current.phase)) callbacks.current.onConnection(true)
        else {
          setReadPending(true)
          setReadError(errorMessage(e))
        }
      } finally {
        reading=false
        if(!cancelled) {clearTimeout(timer);timer=setTimeout(()=>void poll(),statusRef.current?.authorizedAt && !fullStackTerminal(statusRef.current.phase) ? 1500 : 5000)}
      }
    }
    const visible=()=>{if(document.visibilityState==='visible'){clearTimeout(timer);void poll()}}
    document.addEventListener('visibilitychange',visible)
    void poll()
    return ()=>{cancelled=true;controller.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',visible);generation.current++}
  },[userId,isAdmin,sessionGeneration])

  const act=useCallback(async(action:()=>Promise<FullStackUpgradeStatus>)=>{
    if(!isAdmin || acting.current)return
    acting.current=true
    const request=++projection.current
    setBusy(true)
    setError(null)
    const epoch=generation.current,session=currentSessionGeneration()
    try {
      const value=await action()
      if(epoch!==generation.current || session!==currentSessionGeneration() || request!==projection.current)return
      expiredOperation.current=''
      statusRef.current=value
      setStatus(value)
      setReadPending(false)
      setReadError(null)
    } catch(e) {
      if(epoch===generation.current && session===currentSessionGeneration()) {
        setError(errorMessage(e))
        if (!(e instanceof ApiError) || e.status >= 500 || e.status === 408) setReadPending(true)
        const plan=statusRef.current
        if (e instanceof ApiError && e.code === 'full_stack_scope_changed'
          && plan?.phase === 'awaiting_confirmation' && !plan.authorizedAt) {
          const changed = { ...plan, phase: 'scope_changed', errorCode: e.code, error: errorMessage(e) }
          statusRef.current = changed
          setStatus(changed)
        }
        if(e instanceof ApiError && e.code==='full_stack_confirmation_expired' && plan?.phase==='awaiting_confirmation' && !plan.authorizedAt) {
          expiredOperation.current=plan.operationId
          const expired={...plan,confirmationExpired:true}
          statusRef.current=expired
          setStatus(expired)
        }
      }
      // An uncertain POST is reconciled by GET; it is never replayed here.
    } finally {
      if(epoch===generation.current){acting.current=false;setBusy(false)}
    }
  },[isAdmin])
  const prepare=useCallback((version:string)=>{
    if(statusRef.current?.authorizedAt && statusRef.current.phase==='manual_action') {
      setError('请先恢复上次升级，再检查新的升级范围。')
      return Promise.resolve()
    }
    return act(()=>prepareFullStackUpgrade(version))
  },[act])
  // A poll can replace the plan after React painted the button. Never act on a
  // different operation, even when it is also waiting for this administrator.
  const displayedPlan = useCallback((expected?: DisplayedPlan) => {
    const plan = statusRef.current
    if (!plan || expected && (plan.operationId !== expected.operationId || plan.planSha256 !== expected.planSha256)) {
      setError('升级范围已变化，请核对最新的世界列表。')
      return null
    }
    if (plan.actorId !== userId) {
      setError('请由发起这次升级的管理员继续操作。')
      return null
    }
    return plan
  }, [userId])
  const confirm=useCallback((noticeDigest?: string, expected?: DisplayedPlan)=>{
    const plan=displayedPlan(expected)
    if(!plan || plan.phase!=='awaiting_confirmation' || plan.authorizedAt)return Promise.resolve()
    if(fullStackConfirmationExpired(plan)) {
      setError('本次预检已过期，请重新检查升级范围。')
      return Promise.resolve()
    }
    return act(()=>confirmFullStackUpgrade(plan, noticeDigest))
  },[act, displayedPlan])
  const cancel = useCallback((expected?: DisplayedPlan) => {
    const plan = displayedPlan(expected)
    return plan && ['awaiting_confirmation', 'scope_changed'].includes(plan.phase)
      ? act(() => cancelFullStackUpgrade(plan.operationId)) : Promise.resolve()
  }, [act, displayedPlan])
  const recover = useCallback((expected?: DisplayedPlan) => {
    const plan = displayedPlan(expected)
    return plan?.phase === 'manual_action' && plan.authorizedAt
      ? act(() => recoverFullStackUpgrade(plan)) : Promise.resolve()
  }, [act, displayedPlan])
  return {fullStackUpgrade:status,fullStackError:readError || error,fullStackBusy:busy,fullStackReadPending:readPending,prepareFullStack:prepare,confirmFullStack:confirm,cancelFullStack:cancel,recoverFullStack:recover}
}
