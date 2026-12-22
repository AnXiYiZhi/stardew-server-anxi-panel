import { useEffect, useRef, useState } from 'react'
import type { CurrentUser } from '../../types'
import { usePanelUpdate, type PanelUpdateContextValue } from './PanelUpdateProvider'
import { FullStackUpgradePanel, WorldSetup } from './FullStackUpgradePanel'
import { NoticeList, UpdateRecords } from './UpdateRecords'
import { updateCenterState, type UpdateCenterState } from './update-center-state'
import { withVersionPrefix } from './update-status'
import './UpdateDetailsDialog.css'
import './UpdateCenter.css'

function VersionRows({ view }: { view: UpdateCenterState }) {
  const { current, next, panel, game, step, control } = view
  const showNext = next && next !== current && !['changed', 'history', 'recover'].includes(step)
  return <div className="sd-update-version-path" aria-live="polite">
    <div className="sd-update-row">
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M2 2h16v1h1v11h-1v1h-6v2h3v1H5v-1h3v-2H2v-1H1V3h1Z" />
        <path fill="var(--screen)" d="M3 4h14v8H3Z" />
        <path fill="var(--light)" d="M4 5h6v1H4Zm0 2h3v1H4Z" />
      </svg>
      <div><strong>面板</strong><span className="sd-update-number">{current ? withVersionPrefix(current) : '—'}
        {showNext && <><span className="sd-update-arrow"> → </span><b>{withVersionPrefix(next)}</b></>}</span></div>
      <span className={`sd-update-label is-${panel[1]}`}>{panel[0]}</span>
    </div>
    {view.showGame && <div className="sd-update-row">
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M8 1h4v2h3v2h2v3h2v2h-2v8H3v-8H1V8h2V5h2V3h3Z" />
        <path fill="var(--roof)" d="M8 3h4v2h3v2h1v2H4V7h1V5h3Z" />
        <path fill="var(--barn)" d="M5 10h10v7h-2v-5H7v5H5Z" />
        <path fill="var(--light)" d="M9 5h2v2H9Z" />
      </svg>
      <div><strong>游戏组件</strong>{control && <span>目标 Control <b className="sd-update-number">{control}</b></span>}</div>
      <span className={`sd-update-label is-${game[1]}`}>{game[0]}</span>
    </div>}
  </div>
}

type ContentProps = { data: PanelUpdateContextValue; view: UpdateCenterState; admin: boolean }

function ProgressAndScope({ view, admin, impactInNotice }: Omit<ContentProps, 'data'> & { impactInNotice: boolean }) {
  const { step, focus, progress, guidance, hasPlan } = view
  const recovery = step === 'history' || step === 'recover'
  const stale = step === 'expired' || step === 'changed'
  const showPlan = focus && !stale && (step === 'confirm' || step === 'running' || recovery)
  const paused = step === 'blocked'
  return <>
    {guidance && <section className="sd-update-guidance" role={paused ? 'alert' : 'status'}
      aria-label={step === 'history' ? '历史全栈恢复' : undefined}>
      <p>{guidance}</p>
      {step === 'running' && <div className="sd-update-progress">
        <progress aria-label="升级进度" max="100" value={progress > 0 && progress < 100 ? progress : undefined} />
        {progress > 0 && progress < 100 && <small>{progress}%</small>}
      </div>}
    </section>}
    {showPlan && <FullStackUpgradePanel plan={focus} confirming={step === 'confirm'} impactInNotice={impactInNotice} />}
    {admin && (recovery || hasPlan) && !view.ownPlan && <p className="sd-update-warning">请由发起这次升级的管理员继续操作。</p>}
    {step !== 'history' && <WorldSetup installs={view.installs} firstStarts={view.firstStarts} canOpen={admin && step === 'complete'} />}
  </>
}

function UpdateErrors({ data, view }: Omit<ContentProps, 'admin'>) {
  const { updateDryRun: dry, updateApply: apply } = data
  const failedDry = view.dryMatches && (dry?.phase === 'failed' || dry?.phase === 'unsupported')
  const errors = new Set([
    data.updateError || data.updateStatus?.checkError,
    view.dryMatches || view.available ? data.updateDryRunError : null,
    failedDry && (dry.error || dry.capability.reason),
    data.updateApplyError,
    view.rolledBack && '上次更新失败，已恢复原面板。',
    (view.rolledBack || apply?.phase === 'rollback_failed') && apply?.error,
    data.fullStackError,
    view.focus?.error || view.scopeFailed && data.fullStackUpgrade?.error,
    view.needsConsent && view.missingNotice && '升级提醒不完整，请重新检查后再确认。',
  ].filter(Boolean))
  return errors.size > 0 ? <div className="sd-update-error" role="alert">
    {Array.from(errors, message => <p key={String(message)}>{message}</p>)}
  </div> : null
}

function UpdateActions({ data, view, admin, accepted }: ContentProps & { accepted: boolean }) {
  const [confirmPanel, setConfirmPanel] = useState(false)
  const { step, focus, busy, ownPlan, canWrite, target, eligible } = view
  const digest = data.updateStatus?.noticeDigest
  const readFailed = data.updateError || data.updateApplyError || data.updateDryRunError || data.fullStackError || view.missingNotice
  const refresh = <button type="button" className="sd-update-refresh" disabled={data.updateChecking || data.updateDryRunChecking || data.fullStackBusy} onClick={() => void data.refreshUpdateStatus(true)}>
    <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M13 5A6 6 0 1 0 15 10M14 1v5H9" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
    {data.updateChecking ? '检查中…' : readFailed ? '刷新状态' : '检查面板更新'}
  </button>
  if (admin && step === 'running' && data.updateDryRunError && ['starting', 'running'].includes(data.updateDryRun?.phase || '')) return refresh
  if (!admin || step === 'running') return <button type="button" onClick={data.closeUpdateDialog}>关闭</button>
  if (step === 'history' || step === 'recover') return <button type="button" className="sd-update-apply-button"
    disabled={!ownPlan || busy || data.fullStackReadPending} onClick={() => { if (focus) void data.recoverFullStack(focus) }}>
    {step === 'history' ? '继续恢复历史事务' : '继续恢复'}
  </button>
  if (step === 'panel' && confirmPanel && accepted) return <div role="alertdialog" aria-labelledby="sd-update-confirm-title" className="sd-update-footer-confirm">
    <p id="sd-update-confirm-title">确认更新面板至 {withVersionPrefix(target)} 并重启？</p>
    <div className="sd-update-actions">
      <button type="button" autoFocus onClick={() => setConfirmPanel(false)}>取消</button>
      <button type="button" className="sd-update-apply-button" disabled={!canWrite || !eligible}
        onClick={() => { setConfirmPanel(false); void data.applyUpdate(digest) }}>确认更新</button>
    </div>
  </div>
  const cancel = view.hasPlan && focus && ownPlan
    ? <button type="button" disabled={busy || data.fullStackReadPending} onClick={() => void data.cancelFullStack(focus)}>取消本次准备</button> : null
  return <>
    {cancel || refresh}
    {cancel && readFailed && step === 'confirm' && !canWrite && refresh}
    {step === 'environment' && <button type="button" className="sd-update-apply-button" disabled={!canWrite}
      onClick={() => void data.runUpdateDryRun(target)}>检查升级环境</button>}
    {step === 'panel' && <button type="button" className="sd-update-apply-button" disabled={!accepted || !canWrite || !eligible}
      onClick={() => setConfirmPanel(true)}>更新面板</button>}
    {(step === 'scope' || step === 'expired' && ownPlan) && <button type="button" className="sd-update-apply-button"
      disabled={!canWrite || !eligible} onClick={() => void data.prepareFullStack(target)}>{step === 'expired' ? '重新检查升级范围' : '检查升级范围'}</button>}
    {step === 'confirm' && focus && ownPlan && <button type="button" className="sd-update-apply-button"
      disabled={!accepted || !canWrite || !eligible} onClick={() => void data.confirmFullStack(digest, focus)}>
      {focus.continuation && !focus.groups.length ? '确认检查结果' : '确认范围并升级'}
    </button>}
    {step === 'complete' && view.coordinated && <button type="button" disabled={!canWrite}
      onClick={() => void data.prepareFullStack(target)}>重新检查游戏组件</button>}
  </>
}

function DialogContent({ data, view, admin }: ContentProps) {
  const [acknowledged, setAcknowledged] = useState(false)
  const { needsConsent, requiresNotice, missingNotice, step } = view
  const visible = view.notices.filter(notice => notice.level === 'danger' || step === 'blocked'
    || notice.level === 'warning' && !notice.requiresConfirmation
    || needsConsent && (notice.requiresConfirmation || notice.level === 'warning' || view.current === '0.7.3' || !view.notices.some(item => item.requiresConfirmation)))
  const impactInNotice = visible.some(({ message }) => message.includes('保存') && message.includes('备份') && message.includes('断开'))
  const accepted = !requiresNotice || acknowledged && !missingNotice
  return <>
    <div className="sd-update-center-body">
      <VersionRows view={view} />
      <ProgressAndScope view={view} admin={admin} impactInNotice={impactInNotice} />
      <UpdateErrors view={view} data={data} />
      {visible.length > 0 && <section className="sd-update-notices" aria-label="重要提示">
        <NoticeList items={visible} />
        {needsConsent && requiresNotice && !missingNotice && <label className="sd-update-ack">
          <input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} />
          我已阅读并理解以上重要提示
        </label>}
      </section>}
      <UpdateRecords data={data} additionalNotices={view.notices.filter(notice => !visible.includes(notice))} />
    </div>
    <footer className="sd-update-center-footer sd-update-actions">
      <UpdateActions data={data} view={view} admin={admin} accepted={accepted} />
    </footer>
  </>
}

export function UpdateDetailsDialog({ user }: { user: CurrentUser }) {
  const data = usePanelUpdate()
  const theme = data.updateTheme ?? 'day'
  const card = useRef<HTMLElement>(null)
  const view = updateCenterState(data, user)
  const close = data.closeUpdateDialog

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    card.current?.focus()
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close() }
      if (event.key !== 'Tab') return
      const controls = Array.from(card.current?.querySelectorAll<HTMLElement>('button:enabled, a[href], input:enabled, summary, [tabindex="0"]') || [])
        .filter(control => control.getClientRects().length > 0)
      const first = controls[0]
      const last = controls[controls.length - 1]
      const outside = !card.current?.contains(document.activeElement)
      if (event.shiftKey && (outside || document.activeElement === first || document.activeElement === card.current)) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && (outside || document.activeElement === last)) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', keyboard)
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', keyboard); previous?.focus() }
  }, [close])

  return <div className={`sd-update-overlay is-${theme}`} onMouseDown={event => { if (event.target === event.currentTarget) close() }}>
    <section ref={card} tabIndex={-1} className={`sd-update-dialog sd-update-center is-${theme}`} data-theme={theme} role="dialog" aria-modal="true" aria-labelledby="sd-update-dialog-title">
      <header className="sd-update-dialog-head">
        <h2 id="sd-update-dialog-title">更新中心</h2>
        <button type="button" className="sd-update-close" onClick={close} aria-label="关闭更新中心">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 3 10 10m0-10L3 13" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
        </button>
      </header>
      {/* Consent and the final prompt belong to the displayed target and plan only. */}
      <DialogContent key={view.consentKey} data={data} view={view} admin={user.role === 'admin'} />
    </section>
  </div>
}
