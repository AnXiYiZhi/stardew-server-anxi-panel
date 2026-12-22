import type { PanelUpdateStatus } from '../../api'
import type { PanelUpdateContextValue } from './PanelUpdateProvider'
import { FullStackUpgradePanel, PlanDetails } from './FullStackUpgradePanel'
import { fullStackPhaseLabel } from './full-stack-state'
import { panelUpdatePhaseLabel } from './panel-update-machine'
import { withVersionPrefix } from './update-status'

function date(value?: string | null) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'
}

type Notice = NonNullable<NonNullable<PanelUpdateStatus['content']>['notices']>[number]

export function NoticeList({ items }: { items: Notice[] }) {
  return items.map((notice, index) => <p key={index} className={`sd-update-notice is-${notice.level}`}>
    <strong>{notice.title}</strong> <span>{notice.message}</span>
  </p>)
}

export function UpdateRecords({ data, additionalNotices }: { data: PanelUpdateContextValue; additionalNotices: Notice[] }) {
  const { updateStatus: status, updateDryRun: dry, panelApplyRecord: record, fullStackUpgrade: plan, rawFullStackUpgrade: raw } = data
  const content = status?.content
  const releaseTitle = content?.title?.replace(/^v?\d+\.\d+\.\d+\s*[·：:-]\s*/, '')
  const hasNotes = releaseTitle || content?.summary || content?.changes?.length || content?.notes || status?.releaseUrl || additionalNotices.length
  const details = raw || plan
  const oldPlan = raw && raw !== plan && raw !== data.historicalFullStackRecovery ? raw : null
  const previous = record && ['succeeded', 'failed_rolled_back', 'rollback_failed'].includes(record.phase)
  const completed = plan?.phase === 'succeeded' && plan.authorizedAt
  return <div className="sd-update-records">
    {Boolean(hasNotes) && <details className="sd-update-release-notes">
      <summary>更新说明{status?.latestVersion && <small>{withVersionPrefix(status.latestVersion)}</small>}</summary>
      {releaseTitle && <h3>{releaseTitle}</h3>}
      {content?.summary && <p>{content.summary}</p>}
      {Boolean(content?.changes?.length) && <ul>{content?.changes?.map((item, index) => <li key={index}>{item}</li>)}</ul>}
      {content?.notes && <p className="sd-update-notes-text">{content.notes}</p>}
      <NoticeList items={additionalNotices} />
      {status?.releaseUrl && <a href={status.releaseUrl} target="_blank" rel="noreferrer">查看完整更新说明 ↗</a>}
    </details>}
    {Boolean(previous || completed || oldPlan) && <details className="sd-update-history">
      <summary>升级记录</summary>
      {previous && <p>面板 {withVersionPrefix(record.fromVersion)} → {withVersionPrefix(record.toVersion)} · {panelUpdatePhaseLabel(record.phase)}</p>}
      {previous && record.result && <p>{record.result}</p>}
      {previous && record.fullStack?.phase === 'not_needed' && record.fullStack.result && <p>{record.fullStack.result}</p>}
      {completed && <><p>游戏组件 · {fullStackPhaseLabel(plan.phase)}</p><FullStackUpgradePanel plan={plan} /></>}
      {oldPlan && <p>历史目标 {withVersionPrefix(oldPlan.panel.version)} · {oldPlan.errorCode === 'administrator_cancelled' ? '准备已取消' : fullStackPhaseLabel(oldPlan.phase)}</p>}
    </details>}
    <details className="sd-update-technical">
      <summary>版本与诊断</summary>
      <dl className="sd-update-details">
        <div><dt>最近检查</dt><dd>{date(status?.checkedAt)}</dd></div>
        <div><dt>发布时间</dt><dd>{date(status?.publishedAt)}</dd></div>
        <div><dt>当前提交</dt><dd><code>{data.versionInfo?.commit || status?.currentCommit || '—'}</code></dd></div>
        {dry && <div><dt>升级环境</dt><dd>{withVersionPrefix(dry.targetVersion)} · {dry.capability.reason || dry.phase}</dd></div>}
        {record?.updateId && <div><dt>面板更新编号</dt><dd><code>{record.updateId}</code></dd></div>}
        {record?.fullStack?.errorCode && <div><dt>组件状态码</dt><dd><code>{record.fullStack.errorCode}</code></dd></div>}
      </dl>
      {details && <PlanDetails plan={details} />}
      {dry?.error && <p>{dry.error}</p>}
      {record?.error && <p>{record.error}</p>}
      {record?.fullStack?.error && <p>{record.fullStack.error}</p>}
      {dry?.logs?.map((log, index) => <p key={index}>{log.message}</p>)}
      {record?.logs?.map((log, index) => <p key={index}>{log.message}</p>)}
    </details>
  </div>
}
