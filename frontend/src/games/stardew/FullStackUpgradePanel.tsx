import type { FullStackUpgradeStatus } from '../../api'
import { fullStackPhaseLabel } from './full-stack-state'
import { routeToPath } from './stardew-routes'

type World = { id: string; name: string }

export function WorldSetup({ installs, firstStarts, canOpen }: { installs: World[]; firstStarts: World[]; canOpen: boolean }) {
  return <>
    {installs.length > 0 && <section className="sd-update-setup" aria-label="待完成的游戏安装">
      <h3>继续安装星露谷</h3>
      <p>这些世界尚未完成安装，可使用已保存的凭据重试。</p>
      <ul>{installs.map(world => <li key={world.id}>{canOpen
        ? <a href={routeToPath('install', undefined, world.id)}>继续安装 · {world.name}</a>
        : world.name}</li>)}</ul>
    </section>}
    {firstStarts.length > 0 && <section className="sd-update-setup" aria-label="等待首次启动的世界">
      <h3>等待首次启动</h3>
      <p>游戏已安装。设置存档并首次启动时，将同步游戏组件。</p>
      <ul>{firstStarts.map(world => <li key={world.id}>{canOpen
        ? <a href={routeToPath('overview', undefined, world.id)}>进入世界 · {world.name}</a>
        : world.name}</li>)}</ul>
    </section>}
  </>
}

export function FullStackUpgradePanel({ plan, confirming = false, impactInNotice = false }: {
  plan: FullStackUpgradeStatus
  confirming?: boolean
  impactInNotice?: boolean
}) {
  const worlds = plan.groups.reduce((sum, group) => sum + group.members.length, 0)
  const running = plan.groups.reduce((sum, group) => sum + group.runningWorlds, 0)
  if (!worlds) return confirming ? <p>本次没有需要停服的世界。</p> : null
  return <section className="sd-update-scope" aria-label="受影响的世界">
    <h3>{confirming ? '本次升级' : '涉及'} {worlds} 个世界</h3>
    {confirming && <p>{running && impactInNotice
      ? `${running} 个运行中的世界将重启。`
      : running
      ? `其中 ${running} 个运行中的世界会保存进度并停服，在线玩家会断开。系统备份后升级，再恢复原来运行的世界。`
      : '系统会先备份再升级，所有世界保持停止。'}
      {running > 0 && running < worlds ? '其余世界保持停止。' : null}</p>}
    <ul>{plan.groups.map(group => <li key={group.applyId}>
      <span>{group.members.map(id => group.memberNames[id] || id).join('、')}</span>
      {confirming && plan.groups.length > 1
        ? <small>{group.runningWorlds ? `${group.runningWorlds} 个运行中` : '未运行'}</small>
        : plan.authorizedAt && <small>{fullStackPhaseLabel(group.phase)}</small>}
    </li>)}</ul>
  </section>
}

export function PlanDetails({ plan }: { plan: FullStackUpgradeStatus }) {
  return <dl className="sd-update-details">
    <div><dt>计划目标</dt><dd>面板 {plan.panel.version} · Control {plan.controlVersion || '—'}</dd></div>
    <div><dt>面板镜像</dt><dd><code>{plan.panel.imageId}</code></dd></div>
    <div><dt>构建提交</dt><dd><code>{plan.panel.revision}</code></dd></div>
    <div><dt>构建时间</dt><dd>{plan.panel.buildDate}</dd></div>
    <div><dt>Junimo</dt><dd>{plan.runtimeVersion} <code>{plan.runtimeDigest}</code></dd></div>
    {plan.authVersion && <div><dt>Steam/GOG 认证</dt><dd>{plan.authVersion} <code>{plan.authDigest}</code></dd></div>}
    <div><dt>游戏 / SDK</dt><dd>{plan.gameBuildId} / {plan.sdkBuildId}</dd></div>
    <div><dt>SMAPI</dt><dd>{plan.smapiIdentity}</dd></div>
    <div><dt>Control SHA256</dt><dd><code>{plan.controlSha256}</code></dd></div>
    <div><dt>操作编号</dt><dd><code>{plan.operationId}</code></dd></div>
    <div><dt>范围与目标</dt><dd><code>{plan.planSha256}</code></dd></div>
    {plan.authorizedAt && plan.groups.map((group, index) => <div key={group.applyId}>
      <dt>第 {index + 1} 组</dt><dd>已保存 {group.savedWorlds} · 已停止 {group.stoppedWorlds} · 已替换 {group.updatedWorlds}</dd>
    </div>)}
  </dl>
}
