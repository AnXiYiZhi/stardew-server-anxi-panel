import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { fixturePort } from './fixture-port.mjs'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const contextModule = "import{createContext,useContext}from'react';const C=createContext(null);export const FixtureProvider=C.Provider;export const usePanelUpdate=()=>useContext(C)"
function textContrast(a, b) {
  const luminance = color => { const rgb = color.match(/[0-9.]+/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }); return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2] }
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (values[0] + .05) / (values[1] + .05)
}
const entry = `
import React from 'react'
import {createRoot} from 'react-dom/client'
import {UpdateDetailsDialog} from '/src/games/stardew/UpdateDetailsDialog.tsx'
import {FixtureProvider} from '/fixture-context'
import {projectFullStackApply,selectCurrentFullStackUpgrade,selectHistoricalFullStackRecovery} from '/src/games/stardew/full-stack-state.ts'
import '/src/App.css'
import '/src/games/stardew/stardew-theme.css'

const f = window.fixture
const current = f.loadedVersion || (f.finishedGame ? '0.8.0' : f.fromVersion || '0.7.3')
const target = f.nextVersion || (f.nextPatch ? '0.8.1' : f.loadedVersion || '0.8.0')
const policy = {
  requiresScopeConfirmation: Boolean(f.game || f.loadedVersion || f.finishedGame),
  targetPanelVersion: f.knownTarget || f.loadedVersion || (f.finishedGame ? current : undefined),
  serverVersion: f.game ? '1.5.0-preview.140' : '1.5.0-preview.125',
  authVersion: f.game ? '1.5.0-preview.140-anxi.1' : '1.5.0-anxi.2',
  controlVersion:f.control,
}
const content = f.releaseContent || {
  schemaVersion:1, title:'升级准备与更新中心', summary:'先准备好升级，再放心更新游戏实例。',
  changes:['游戏库和世界列表新增更新入口','直接查看重要提示与升级影响','保留现有存档、Mod 和认证会话'],
  notices:f.notice?[{level:'warning', title:'请预留维护时间',message:'运行中的世界会保存、备份并重新启动。',requiresConfirmation:true}]:[],
  blocked:!!f.blocked,
}
const data={
  updateTheme:f.theme||'day',versionInfo:{version:current,runtimeUpgrade:policy},updateDialogOpen:true,
  updateStatus:{currentVersion:current,latestVersion:'v'+target,updateAvailable:current!==target&&!content.blocked,
    checkStatus:'ok',releaseUrl:'https://example.test/release',content,noticeDigest:f.notice?'fixture-notice':undefined},
  updateDryRun:{id:'dry',phase:'succeeded',targetVersion:target,logs:[],capability:{supported:true,conversionRequired:false}},
  updateApply:null,fullStackUpgrade:null,fullStackBusy:false,
  closeUpdateDialog:()=>f.closed++,refreshUpdateStatus:()=>f.checked++,runUpdateDryRun:()=>f.dry++,
  prepareFullStack:version=>{f.prepared++;f.preparedVersion=version},
  applyUpdate:digest=>{f.applied++;f.applyDigest=digest},
  recoverFullStack:expected=>{f.recovered++;f.recoveredPlan=expected},
  confirmFullStack:(digest,plan)=>{f.confirmed++;f.confirmDigest=digest;f.confirmPlan=plan},
  cancelFullStack:()=>f.cancelled++,
}
const record = {updateId:'previous',fromVersion:'0.7.2',toVersion:current,phase:'succeeded',progress:100,result:'面板升级已完成',logs:[]}
const plan = {operationId:'stack_fixture',planSha256:'7'.repeat(64),actorId:41,phase:'awaiting_confirmation',
  panel:{version:target},groups:[],confirmationExpired:false,createdAt:'2026-11-05T00:06:00Z',controlVersion:f.control}
if(f.history)data.updateApply=record
if(f.finishedGame){
  data.updateApply={...record,updateId:'previous-game',fromVersion:'0.7.3',result:'全部世界升级已完成'}
  data.fullStackUpgrade={...plan,panel:{version:current},phase:'succeeded',authorizedAt:'2026-10-26T00:00:00Z'}
}
if(f.authorized)data.fullStackUpgrade={...plan,phase:f.recovery?'manual_action':'waiting_panel',authorizedAt:'2026-10-25T00:00:00Z'}
if(f.scopePrepared)data.fullStackUpgrade=plan
if(f.staleScope||f.manual){
  data.updateApply={...record,updateId:'actual-panel-'+current,fromVersion:f.manual?'0.8.5':'0.8.0',startedAt:'2026-11-05T00:00:00Z',
    fullStack:{phase:'manual_action',progress:100,runtimeRequired:true,errorCode:'legacy_full_stack_confirmation_required'}}
}
if(f.staleScope)data.fullStackUpgrade={operationId:'old-scope',planSha256:'6'.repeat(64),actorId:f.oldActor||41,
  phase:f.oldPhase||'succeeded',authorizedAt:'2026-10-28T00:01:00Z',createdAt:'2026-10-28T00:00:00Z',
  panelUpdateId:'old-panel',panel:{version:f.oldTarget||'0.8.0'},groups:[]}
if(f.currentNoop){
  data.updateApply.selectedDigest='sha256:'+'a'.repeat(64)
  data.updateApply.fullStack={phase:'not_needed',progress:100,runtimeRequired:false,result:'全部现有游戏组已通过只读完整核验，无需重复保存、停服或迁移。',
    currentRuntimeVerified:{updateId:data.updateApply.updateId,panel:{version:current,imageId:data.updateApply.selectedDigest},scopeSha256:'b'.repeat(64),localSha256:'c'.repeat(64),verifiedAt:'2026-11-05T00:05:00Z'}}
  if(f.noopPrepared)data.fullStackUpgrade={...plan,operationId:'new-scope'}
}
if(f.dryStatus)data.updateDryRun={...data.updateDryRun,...f.dryStatus}
if(f.noDry)data.updateDryRun=null
if(f.op)data.fullStackUpgrade={...plan,continuation:true,...f.op}
if(f.apply)data.updateApply={...record,fromVersion:current,toVersion:target,...f.apply}
if(f.checkError)Object.assign(data.updateStatus,{checkStatus:'error',checkError:f.checkError})
const root=createRoot(document.getElementById('root'))
function render(){
  const raw=data.fullStackUpgrade
  const op=selectCurrentFullStackUpgrade(data.updateApply,raw,current)
  const value={...data,rawFullStackUpgrade:raw,fullStackUpgrade:op,panelApplyRecord:data.updateApply,
    historicalFullStackRecovery:selectHistoricalFullStackRecovery(raw,op),updateApply:projectFullStackApply(data.updateApply,op,current)}
  root.render(React.createElement(FixtureProvider,{value},React.createElement(UpdateDetailsDialog,{user:{id:41,role:f.member?'user':'admin',username:'admin'}})))
}
window.replacePlan=()=>{data.fullStackUpgrade={...data.fullStackUpgrade,planSha256:'9'.repeat(64)};render()}
window.replaceDry=()=>{data.updateDryRun={...data.updateDryRun,id:'replacement'};render()}
render()
`

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: await fixturePort(), strictPort: true },
  plugins: [{
    name: 'upgrade-entry',
    enforce: 'pre',
    resolveId(id, importer) {
      if (id === '/fixture.tsx') return '\0upgrade-entry.tsx'
      if (id === '/fixture-context' || id === './PanelUpdateProvider' && /FullStackUpgradePanel|UpdateDetailsDialog/.test(importer || '')) return '\0upgrade-context'
    },
    load(id) {
      if (id === '\0upgrade-entry.tsx') return entry
      if (id === '\0upgrade-context') return contextModule
    },
    configureServer(s) {
      s.middlewares.use((req, res, next) => {
        if (req.url !== '/upgrade-entry') return next()
        res.setHeader('Content-Type', 'text/html')
        res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Upgrade entry</title><div id="root"></div><script type="module" src="/fixture.tsx"></script>')
      })
    },
  }],
})
await server.listen()
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true })
const results = []
const patchPolicy=JSON.parse(await readFile(new URL('../../deploy/updates/0.8.1.json',import.meta.url),'utf8'))
const maintenanceTemplate=JSON.parse(await readFile(new URL('../../deploy/panel-update.json',import.meta.url),'utf8'))
const current086 = { game:true, loadedVersion:'0.8.6', control:'0.3.10', manual:true }
const from085 = { game:true, knownTarget:'0.8.5', fromVersion:'0.8.5', nextVersion:'0.8.6', control:'0.3.9' }
const group = {applyId:'example', members:['sun','river'],memberNames:{sun:'向日葵农场',river:'河畔牧场'}, runningWorlds:1,
  phase:'prepared',coldTemplates:0,savedWorlds:0,stoppedWorlds:0,updatedWorlds:0}
const futurePlan = {panel:{version:'0.8.7'},continuation:false}
const centerScenarios=[
  {name:'panel 085 to 086',...from085,notice:true,releaseContent:maintenanceTemplate,mode:'next'},
  {name:'panel consent replaced',...from085,notice:true,mode:'replaceDry'},
  {name:'environment before consent',...from085,noDry:true,notice:true,mode:'environment'},
  {name:'environment failure',...from085,dryStatus:{phase:'failed',error:'备份目录空间不足'},mode:'environment'},
  {name:'environment in progress',...from085,dryStatus:{phase:'running'},mode:'running'},
  {name:'blocked next patch',...from085,blocked:true,mode:'blockedNext'},
  {name:'latest check failed',...from085,checkError:'暂时无法获取新版本',mode:'error'},
  {name:'rollback failure',...from085,apply:{phase:'rollback_failed',error:'面板恢复失败',toVersion:'0.8.6'},mode:'error'},
  {name:'panel rollback restored',...from085,apply:{phase:'failed_rolled_back',toVersion:'0.8.6'},mode:'restored'},
  {name:'unrelated older rollback',...from085,apply:{phase:'failed_rolled_back',fromVersion:'0.7.2',toVersion:'0.8.6'},mode:'oldRollback'},
  {name:'current 086 pending control',...current086,notice:true,releaseContent:maintenanceTemplate,mode:'check'},
  {name:'current 086 pending night',...current086,theme:'night',mode:'check'},
  {name:'current 086 affected worlds',...current086,op:{groups:[group]},notice:true,releaseContent:maintenanceTemplate,mode:'worlds'},
  {name:'current 086 scope night',...current086,op:{groups:[group]},theme:'night',mode:'worlds'},
  {name:'current 086 narrow screen',...current086,op:{groups:[{...group,memberNames:{sun:'x'.repeat(200),river:'农场'}}]},narrow:true,mode:'narrow'},
  {name:'current 086 stopped only',...current086,op:{groups:[{...group,runningWorlds:0}]},mode:'stopped'},
  {name:'current 086 empty scope',...current086,op:{groups:[]},mode:'empty'},
  {name:'current 086 changed target',...current086,op:futurePlan,mode:'changed'},
  {name:'current 086 preparing',...current086,op:{phase:'preparing'},mode:'running'},
  {name:'current 086 upgrading',...current086,op:{phase:'migrating',authorizedAt:'2026-11-05T00:15:00Z',groups:[group]},mode:'running'},
  {name:'current 086 no apply and current',...current086,manual:false,op:{phase:'succeeded'},mode:'done'},
  {name:'current 086 installation and first start',...current086,op:{phase:'succeeded',installationRequiredInstances:[{id:'sun',name:'向日葵农场'}],firstStartRequiredInstances:[{id:'river',name:'河畔牧场'}]},mode:'setup'},
  {name:'non admin',...current086,manual:false,member:true,mode:'member'},
]
const button=(page,name)=>page.getByRole('button',{name,exact:true})
async function verifyCenter(page,scenario){
  const text=await page.getByRole('dialog').innerText()
  const primary=page.locator('.sd-update-center-footer .sd-update-apply-button')
  const checkbox=page.getByRole('checkbox')
  assert.ok(!text.includes('已是最新版本'))
  assert.equal(await page.locator('.sd-update-records details[open]').count(),0)
  assert.equal(await page.evaluate(()=>window.fixture.applied+window.fixture.confirmed+window.fixture.recovered+window.fixture.prepared),0)
  switch(scenario.mode){
    case 'next':
      assert.ok(text.includes('v0.8.5') && text.includes('v0.8.6') && text.includes('面板更新后检查'))
      assert.ok(!text.includes('0.3.9')&&!text.includes('v0.7.3'),'never project current Control or old bridge guidance onto a new patch')
      assert.equal(await primary.isDisabled(),true)
      await checkbox.check()
      await button(page,'更新面板').click()
      assert.match(await page.getByRole('alertdialog').innerText(),/v0\.8\.6/)
      await button(page,'确认更新').click()
      assert.deepEqual(await page.evaluate(()=>[window.fixture.applied,window.fixture.applyDigest]),[1,'fixture-notice'])
      break
    case 'replaceDry':
      await checkbox.check()
      await button(page,'更新面板').click()
      await page.getByRole('alertdialog').waitFor()
      await page.evaluate(()=>window.replaceDry())
      await page.getByRole('alertdialog').waitFor({state:'detached'})
      assert.ok(!await checkbox.isChecked() && await primary.isDisabled())
      assert.equal(await page.evaluate(()=>window.fixture.applied),0)
      break
    case 'environment':
      assert.equal(await checkbox.count(),0,'checking alone requires no consent')
      if(scenario.dryStatus)assert.match(text,/备份目录空间不足/)
      await button(page,'检查升级环境').click()
      assert.deepEqual(await page.evaluate(()=>[window.fixture.dry,window.fixture.applied]),[1,0])
      break
    case 'check':
      assert.match(text,/目标 Control 0\.3\.10/)
      assert.match(text,/已更新/)
      assert.match(text,/待检查/)
      assert.ok(!text.includes('待确认')&&!text.includes('v0.7.3'))
      assert.equal(await checkbox.count(),0)
      await button(page,'关闭更新中心').focus()
      await page.keyboard.press('Shift+Tab')
      assert.equal(await page.evaluate(()=>document.activeElement.textContent),'检查升级范围')
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'关闭更新中心')
      await button(page,'检查升级范围').click()
      assert.deepEqual(await page.evaluate(()=>[window.fixture.preparedVersion,window.fixture.confirmed]),['0.8.6',0])
      await page.keyboard.press('Escape')
      assert.equal(await page.evaluate(()=>window.fixture.closed),1)
      break
    case 'worlds':
      assert.match(text,/待确认/)
      assert.match(text,/向日葵农场、河畔牧场/)
      assert.match(text,/1 个运行中的世界/)
      assert.match(text,/其余世界保持停止/)
      assert.equal(text.split('玩家会断开').length-1,1,'show the impact once, including mandatory release alerts')
      if(scenario.notice){
        assert.ok(await primary.isDisabled())
        await checkbox.check()
        await page.evaluate(()=>window.replacePlan())
        await page.waitForFunction(()=>!document.querySelector('.sd-update-ack input').checked)
        assert.ok(await primary.isDisabled(),'a replacement plan invalidates existing acknowledgement')
        await checkbox.check()
      }
      await button(page,'确认范围并升级').click()
      assert.deepEqual(await page.evaluate(()=>[window.fixture.confirmed,window.fixture.confirmPlan.planSha256]),[1,(scenario.notice?'9':'7').repeat(64)])
      break
    case 'stopped':
      assert.match(text,/所有世界保持停止/)
      assert.ok(!text.includes('玩家会断开'))
      break
    case 'empty':
      assert.match(text,/没有需要停服的世界/)
      assert.equal(await button(page,'确认范围并升级').count(),0)
      await button(page,'确认检查结果').click()
      assert.equal(await page.evaluate(()=>window.fixture.confirmed),1)
      break
    case 'changed':
      assert.equal(await primary.count(),0)
      assert.match(text,/范围已变/)
      await button(page,'取消本次准备').click()
      assert.deepEqual(await page.evaluate(()=>[window.fixture.cancelled,window.fixture.confirmed]),[1,0])
      break
    case 'running':
      assert.equal(await primary.count(),0)
      assert.equal(await page.getByRole('progressbar').getAttribute('value'),null)
      assert.ok(!text.includes('0%')&&!text.includes('升级完成'))
      break
    case 'blockedNext':
      assert.match(text,/v0\.8\.5 → v0\.8\.6/)
      assert.match(text,/v0\.8\.6 暂缓升级/)
      assert.ok(!text.includes('目标 Control'))
      assert.equal(await primary.count(),0)
      break
    case 'error':
      assert.equal(await primary.count(),0)
      assert.ok(await page.getByRole('alert').count()>0)
      assert.ok(!text.includes('已是最新'))
      break
    case 'oldRollback':
      assert.ok(!text.includes('回滚') && text.includes('可更新'))
      break
    case 'restored':
      assert.match(text,/已回滚/)
      assert.match(text,/已恢复原面板/)
      break
    case 'done':
      assert.match(text,/无需升级/)
      assert.equal(await primary.count(),0)
      await button(page,'重新检查游戏组件').click()
      assert.equal(await page.evaluate(()=>window.fixture.prepared),1)
      break
    case 'setup':
      assert.match(text,/待设置/)
      assert.equal(await page.getByRole('link',{name:'继续安装 · 向日葵农场'}).count(),1)
      assert.equal(await page.getByRole('link',{name:'进入世界 · 河畔牧场'}).count(),1)
      assert.ok(!text.includes('无需升级')&&!text.includes('已是最新版本'))
      break
    case 'narrow':
      await page.locator('.sd-update-technical > summary').click()
      assert.equal(await page.locator('.sd-update-technical[open]').count(),1)
      assert.equal(await page.locator('.sd-update-center-body').evaluate(e=>e.scrollWidth<=e.clientWidth),true)
      break
    case 'member':
      assert.match(text,/联系管理员/)
      assert.equal(await primary.count(),0)
      assert.equal(await checkbox.count(),0)
      assert.equal(await page.locator('footer button').count(),1)
      break
    default: assert.fail('missing center assertion')
  }
}

const patchScenarios=[
  {name:'bridge latest patch 081',game:false,knownTarget:'0.8.0',nextVersion:'0.8.1',notice:true,releaseContent:patchPolicy},
  {name:'bridge latest patch 082',game:false,knownTarget:'0.8.0',nextVersion:'0.8.2',notice:true,releaseContent:{...maintenanceTemplate,version:'0.8.2',title:'v0.8.2 · '+maintenanceTemplate.title}},
  {name:'loaded 081 runtime continuation',game:true,loadedVersion:'0.8.1'},
  {name:'loaded 082 runtime continuation',game:true,loadedVersion:'0.8.2'},
  {name:'081 manual confirmation after historical080 success',game:true,loadedVersion:'0.8.1',staleScope:true},
  {name:'081 manual confirmation after historical080 recovery',game:true,loadedVersion:'0.8.1',staleScope:true,oldPhase:'manual_action'},
  {name:'081 historical recovery requires original administrator',game:true,loadedVersion:'0.8.1',staleScope:true,oldPhase:'manual_action',oldActor:42},
  {name:'081 new apply after same-version historical success',game:true,loadedVersion:'0.8.1',staleScope:true,oldTarget:'0.8.1'},
  {name:'healthy140 current081 no-op keeps historical080 success',game:true,loadedVersion:'0.8.1',staleScope:true,currentNoop:true},
  {name:'new preflight replaces completed current081 no-op',game:true,loadedVersion:'0.8.1',staleScope:true,currentNoop:true,noopPrepared:true},
  {name:'historical recovery remains actionable after old no-op',game:true,loadedVersion:'0.8.1',staleScope:true,currentNoop:true,oldPhase:'manual_action'},
]
try {
  for (const scenario of [{ name: 'ordinary Panel patch', game: false }, { name: 'junimo140', game: true }, { name: 'bridge before major', game: false, knownTarget: '0.8.0', nextVersion: '0.7.4' }, { name: 'bridge to declared major', game: false, knownTarget: '0.8.0', expectGame: true }, { name: 'unknown future release', game: true, knownTarget: '0.8.0', nextVersion: '0.8.1', expectGame: false }, { name: 'authorized reconnect', game: false, authorized: true }, { name: 'important notice', game: false, notice: true }, { name: 'blocked release', game: false, blocked: true }, { name: 'successful history', game: false, history: true }, { name: 'completed game history', game: false, finishedGame: true, notice: true }, { name: 'patch after game upgrade', game: false, finishedGame: true, nextPatch: true }, { name: 'blocked release retains authorized recovery', loadedVersion:'0.8.0', game: false, authorized: true, blocked: true, recovery: true }, { name: 'prepared scope requires notice confirmation', game: true, notice: true, scopePrepared: true }, { name: 'night important notice', game: false, notice: true, theme: 'night' },...patchScenarios,...centerScenarios]) {
    const { game, authorized = false, expectGame = game } = scenario
    const context = await browser.newContext({ viewport: scenario.narrow ? {width:320,height:568} : { width: 390, height: 844 } })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(fixture => { window.fixture = { ...fixture, closed:0, checked:0, dry:0, applied: 0, prepared: 0, recovered: 0, confirmed: 0, cancelled: 0 } }, scenario)
    await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/upgrade-entry', { waitUntil: 'domcontentloaded' })
    await page.getByRole('dialog').waitFor()
    assert.equal(await page.title(), 'Upgrade entry')
    assert.equal(await page.getByRole('heading', { name: '更新中心', exact: true }).isVisible(), true)
    assert.equal(await page.locator('.sd-update-timeline').count(), 0)
    if (scenario.theme === 'night') {
      assert.equal(await page.getByRole('dialog').getAttribute('data-theme'), 'night')
      const colors = await page.locator('.sd-update-release-notes a').evaluate(e => ({ foreground: getComputedStyle(e).color, background: getComputedStyle(e.closest('.sd-update-center')).backgroundColor }))
      assert.ok(textContrast(colors.foreground, colors.background) >= 4.5, 'Night release link remains readable')
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true)
    const layout=await page.getByRole('dialog').evaluate(dialog=>{
      const body=dialog.querySelector('.sd-update-center-body'),footer=dialog.querySelector('footer')
      return body.scrollWidth<=body.clientWidth&&dialog.scrollWidth<=dialog.clientWidth&&
        footer.getBoundingClientRect().bottom<=innerHeight&&footer.getBoundingClientRect().top>=0&&body.clientHeight>0
    })
    assert.ok(layout,'dialog and actions fit: '+scenario.name)
    assert.ok(await page.locator('footer .sd-update-apply-button').count()<=1)
    if(scenario.releaseContent&&!scenario.mode){
      const sequence=scenario.releaseContent.notices.find(notice=>notice.level==='info')
      assert.equal(await page.getByText(sequence.message,{exact:true}).isVisible(),true,'the bridge client must see the Panel-then-runtime sequence from release notes')
      assert.ok((await page.locator('.sd-update-version-path').textContent()).includes('v'+scenario.nextVersion),'the update center must show the discovered patch version')
    }
    if (scenario.notice && !scenario.finishedGame && !scenario.mode) {
      assert.equal(await page.getByRole('button', { name: scenario.scopePrepared ? '确认范围并升级' : '更新面板', exact: true }).isDisabled(), true)
      await page.getByRole('checkbox', { name: '我已阅读并理解以上重要提示' }).check()
      assert.equal(await page.getByRole('button', { name: scenario.scopePrepared ? '确认范围并升级' : '更新面板', exact: true }).isEnabled(), true)
    }
    if (scenario.history) assert.equal(await page.locator('.sd-update-history').getAttribute('open'), null)
    if (scenario.staleScope && !scenario.currentNoop) {
      const progress = await page.locator('.sd-update-version-path').innerText()
      assert.ok(progress.includes('v0.8.1') && progress.includes('已更新'))
      assert.ok(!progress.includes('v0.8.0 → v0.8.1'))
      assert.ok(progress.includes(scenario.oldPhase==='manual_action'?'待恢复':'待检查'))
      assert.ok(!progress.includes('运行栈需要人工恢复'),'a new scope prerequisite does not imply failed recovery')
      assert.ok(!progress.includes('全部目标游戏组验收完成'))
      assert.equal(await button(page,'检查升级范围').count(),scenario.oldPhase==='manual_action'?0:1,'recovery takes precedence over new preparation')
      assert.equal(await page.locator('.sd-update-history').getAttribute('open'),null,'the successful Panel update is separate, collapsed history')
    }
    if (scenario.currentNoop) {
      assert.ok((await page.locator('.sd-update-version-path').textContent()).includes('v0.8.1'))
      if (scenario.noopPrepared) {
        assert.equal(await page.getByRole('button',{name:'确认范围并升级',exact:true}).isEnabled(),true,'a fresh unapproved plan takes precedence over old no-op completion')
      } else if (scenario.oldPhase !== 'manual_action') {
        assert.equal(await page.getByRole('button',{name:'检查升级范围',exact:true}).count(),0)
        assert.equal(await page.getByRole('button',{name:'确认范围并升级',exact:true}).count(),0)
        await page.locator('.sd-update-history > summary').click()
        assert.ok((await page.getByRole('status').textContent()).includes('没有需要升级的世界'))
        assert.ok((await page.locator('.sd-update-history').textContent()).includes('无需重复保存、停服或迁移'))
        await page.getByRole('button',{name:'重新检查游戏组件',exact:true}).click()
        assert.equal(await page.evaluate(()=>window.fixture.prepared),1)
      }
    }
    if (process.env.QA_ARTIFACT_DIR && (scenario.mode || scenario.staleScope || ['important notice','blocked release','successful history','completed game history','bridge latest patch 081','bridge latest patch 082'].includes(scenario.name))) {
      assert.ok(path.isAbsolute(process.env.QA_ARTIFACT_DIR))
      await mkdir(process.env.QA_ARTIFACT_DIR, { recursive: true })
      const name = scenario.name.replaceAll(' ', '-')
      await page.screenshot({ path: path.join(process.env.QA_ARTIFACT_DIR, name + '-mobile.png'), fullPage: false })
      await page.setViewportSize({ width: 1440, height: 1000 })
      await page.screenshot({ path: path.join(process.env.QA_ARTIFACT_DIR, name + '-desktop.png'), fullPage: false })
      await page.setViewportSize(scenario.narrow ? {width:320,height:568} : {width:390,height:844})
    }
    if(scenario.mode){
      await verifyCenter(page,scenario)
    } else if (scenario.currentNoop && scenario.oldPhase !== 'manual_action') {
      assert.equal(await page.evaluate(()=>window.fixture.applied+window.fixture.confirmed+window.fixture.recovered),0,'no-op display never authorizes runtime actions')
    } else if (scenario.scopePrepared) {
      assert.equal(await page.locator('.sd-update-center-footer .sd-update-apply-button').count(), 1)
      assert.equal(await page.locator('.sd-update-center-body .sd-update-actions').count(), 0)
      await page.getByRole('button', { name: '确认范围并升级', exact: true }).click()
      assert.deepEqual(await page.evaluate(() => ({ confirmed: window.fixture.confirmed, digest: window.fixture.confirmDigest, applied: window.fixture.applied })), { confirmed: 1, digest: 'fixture-notice', applied: 0 })
    } else if (scenario.staleScope && scenario.oldPhase === 'manual_action') {
      assert.equal(await button(page,'继续恢复').count(),0,'a different target must use the original historical receipt')
      const historical = page.getByRole('status',{name:'历史全栈恢复',exact:true})
      assert.ok((await historical.textContent()).includes('v0.8.0'))
      const recover = page.getByRole('button',{name:'继续恢复历史事务',exact:true})
      if (scenario.oldActor) {
        assert.equal(await recover.isDisabled(),true)
        assert.equal(await page.evaluate(()=>window.fixture.recovered),0)
      } else {
        assert.equal(await recover.isEnabled(),true)
        await recover.click()
        assert.deepEqual(await page.evaluate(()=>({recovered:window.fixture.recovered,operationId:window.fixture.recoveredPlan.operationId,planSha256:window.fixture.recoveredPlan.planSha256})),{recovered:1,operationId:'old-scope',planSha256:'6'.repeat(64)})
      }
      assert.deepEqual(await page.evaluate(()=>({applied:window.fixture.applied,prepared:window.fixture.prepared})),{applied:0,prepared:0})
    } else if (scenario.recovery) {
      assert.equal(await button(page,'继续恢复历史事务').count(),0,'an authorized operation for this installed version is current')
      assert.equal(await button(page,'继续恢复').isVisible(),true)
      await button(page,'继续恢复').click()
      assert.equal(await page.evaluate(()=>window.fixture.recoveredPlan.operationId),'stack_fixture')
      assert.equal(await page.evaluate(() => window.fixture.recovered), 1)
      assert.equal(await page.evaluate(() => window.fixture.applied + window.fixture.prepared), 0)
    } else if (scenario.finishedGame && !scenario.nextPatch) {
      assert.equal(await page.getByRole('checkbox').count(), 0)
      assert.match(await page.getByRole('status').innerText(),/升级完成/)
      assert.equal(await page.locator('.sd-update-history').getAttribute('open'), null)
      assert.equal(await page.getByRole('button', { name: '检查升级范围', exact: true }).count(), 0)
      assert.equal(await page.getByRole('button', { name: '更新面板', exact: true }).count(), 0)
    } else if (scenario.blocked) {
      assert.equal(await page.getByRole('button', { name: '更新面板', exact: true }).count(), 0)
      assert.equal(await page.getByRole('alert').isVisible(), true)
    } else if (authorized) {
      assert.equal(await page.getByRole('button', { name: '更新面板', exact: true }).count(), 0)
      assert.equal(await page.getByRole('progressbar').isVisible(),true)
      assert.equal(await page.locator('footer .sd-update-apply-button').count(),0)
      assert.deepEqual(await page.evaluate(() => ({ applied: window.fixture.applied, prepared: window.fixture.prepared })), { applied: 0, prepared: 0 })
    } else if (expectGame) {
      assert.equal(await page.getByRole('button', { name: '更新面板', exact: true }).count(), 0)
      await page.getByRole('button', { name: '检查升级范围', exact: true }).click()
      assert.deepEqual(await page.evaluate(() => ({ applied: window.fixture.applied, prepared: window.fixture.prepared })), { applied: 0, prepared: 1 })
    } else {
      assert.equal(await page.getByRole('button', { name: '检查升级范围', exact: true }).count(), 0)
      await page.getByRole('button', { name: '更新面板', exact: true }).click()
      await page.getByRole('alertdialog').getByRole('button', { name: '确认更新', exact: true }).click()
      assert.deepEqual(await page.evaluate(() => ({ applied: window.fixture.applied, prepared: window.fixture.prepared })), { applied: 1, prepared: 0 })
    }
    assert.deepEqual(errors, [])
    results.push({ profile: scenario.name, passed: true })
    console.log('Passed '+scenario.name)
    await context.close()
  }
  console.log(JSON.stringify({ browser: 'Browser plugin not available; Playwright', results }))
} finally {
  await browser.close()
  await server.close()
}
