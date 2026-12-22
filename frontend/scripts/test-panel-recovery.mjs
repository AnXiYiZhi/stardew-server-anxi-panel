import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { fixturePort } from './fixture-port.mjs'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { PanelUpdateProvider, usePanelUpdate } from '/src/games/stardew/PanelUpdateProvider.tsx'
window.recovered = 0
window.addEventListener('panel-update-recovered', () => window.recovered++)
function Watch() {
  const data = usePanelUpdate()
  window.update = data
  return React.createElement('div', { id:'status' }, data.panelApplyRecord?.updateId)
}
createRoot(document.getElementById('root')).render(
  React.createElement(PanelUpdateProvider, { user: {id: 1, role: 'admin'} }, React.createElement(Watch))
)
`
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, logLevel: 'error',
  server: { host: '127.0.0.1', port: await fixturePort(), strictPort: true },
  plugins: [{
    name: 'panel-recovery', enforce: 'pre',
    resolveId(id) {
      if (id === '/fixture.tsx') return '\0panel-recovery.tsx'
    },
    load(id) {
      if (id === '\0panel-recovery.tsx') return entry
    },
    configureServer(s) {
      s.middlewares.use((req, res, next) => {
        if (req.url !== '/test') return next()
        res.setHeader('Content-Type', 'text/html')
        res.end('<!doctype html><div id="root"></div><script type="module" src="/fixture.tsx"></script>')
      })
    },
  }],
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true })
  for (const previousPhase of ['succeeded', 'failed_rolled_back']) {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(12000)
    const before = {updateId:'previous', phase:previousPhase, fromVersion:'0.8.4',toVersion:'0.8.5', progress:100, logs:[]}
    let posts = 0, reads = 0, requestId
    let dryPosts = 0, dryReads = 0, manuallyReady = false
    const preflight = { id: 'dry', phase: 'running', targetVersion: '0.8.5', logs: [], capability: {}, startedAt: new Date().toISOString() }
    let ready = false
    await page.route('**/api/**', async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      const respond = (json) => route.fulfill({json})
      if (path === '/api/version') return respond({version:'0.8.4'})
      if (path === '/api/system/update' || path === '/api/system/update/check') {
        return respond({checkStatus:'ok', currentVersion:'0.8.4', latestVersion:'v0.8.5', updateAvailable:true})
      }
      if (path === '/api/system/update/dry-run') {
        if (request.method() === 'POST') {
          dryPosts++
          return respond(preflight)
        }
        if (!dryPosts) return route.fulfill({ status: 404, json: {} })
        dryReads++
        if (dryReads === 1 || (previousPhase === 'failed_rolled_back' && !manuallyReady)) {
          return route.fulfill({status:503, json:{message:'temporary'}})
        }
        return respond({...preflight, phase:'succeeded'})
      }
      if (path === '/api/system/update/apply') {
        if (request.method() === 'POST') {
          posts++
          requestId = request.postDataJSON().requestId
          return route.abort('connectionreset')
        }
        if (posts) reads++
        if (ready) return respond({...before, phase:'succeeded', updateId:'accepted',requestId})
        return respond(before)
      }
      return route.fulfill({ status:404, json:{} })
    })
    await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/test',{waitUntil:'domcontentloaded'})
    await page.waitForFunction(() => window.update?.updateStatus && window.update.panelApplyRecord?.updateId === 'previous')
    await page.evaluate(() => window.update.runUpdateDryRun('0.8.5'))
    await page.waitForFunction(() => window.update.updateDryRunError && window.update.updateDryRun.phase === 'running')
    if (previousPhase === 'failed_rolled_back') {
      manuallyReady = true
      await page.evaluate(() => window.update.refreshUpdateStatus(true))
    }
    await page.waitForFunction(() => !window.update.updateDryRunError && window.update.updateDryRun?.phase === 'succeeded')
    assert.equal(dryPosts,1)
    assert.ok(dryReads >= 2)
    await page.evaluate(() => window.update.applyUpdate())
    await page.waitForFunction(() => window.update.reconnectAttempts >= 1)
    assert.equal(await page.getByRole('heading',{name:'正在核对升级请求'}).isVisible(),true)
    assert.equal(await page.getByRole('dialog').count(),0,'do not leave active upgrade controls or their focus trap behind the reconnect overlay')
    assert.ok(!(await page.getByRole('alert').innerText()).includes('重启游戏服务器'))
    await page.evaluate(() => window.update.refreshUpdateStatus(true))
    assert.match(requestId,/^[0-9a-f]{32}$/)
    assert.ok(reads >= 2)
    assert.equal(await page.locator('#status').textContent(),'pending-response')
    assert.equal(await page.evaluate(() => window.recovered),0)
    ready = true
    await page.waitForFunction(() => window.recovered === 1)
    assert.equal(await page.locator('#status').textContent(),'accepted')
    assert.equal(await page.getByRole('dialog').isVisible(),true,'the update center returns after the matching request is recovered')
    assert.equal(posts,1)
    assert.deepEqual(errors,[])
    await page.close()
  }
  // With the previous Panel already updated, opening the dialog can race a
  // background inspection. Only the matching receipt can retire this prompt.
  for (const outcome of ['proof','scope','resume-read']) {
    const page = await browser.newPage({viewport:{width:390,height:844}})
    const errors = [], writes = []
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => errors.push(error.message))
    const button = name => page.getByRole('button',{name,exact:true})
    const onCurrent = outcome !== 'resume-read'
    const digest = 'sha256:'+'a'.repeat(64)
    const receipt = {updateId:'installed',phase:'succeeded',fromVersion:'0.8.5',toVersion:'0.8.6',progress:100,logs:[],
      selectedDigest:digest,fullStack:{phase:'manual_action',runtimeRequired:true,errorCode:'legacy_full_stack_confirmation_required'}}
    const proof = {phase:'not_needed',runtimeRequired:false,progress:100,currentRuntimeVerified:{
      updateId:'installed',panel:{version:'0.8.6',imageId:digest},verifiedAt:'2026-12-01T10:00:00Z'}}
    let reads = 0, dryReads = 0, acceptProof = false, plan = null, dryReady = false
    await page.addInitScript(()=>{
      const timer=window.setTimeout
      window.setTimeout=(cb,ms,...args)=>timer(cb,ms===5000||ms===1500?100:ms,...args)
    })
    await page.route('**/api/**', async route=>{
      const req=route.request()
      const path=new URL(req.url()).pathname
      const body=req.method()==='POST'&&req.postData()?req.postDataJSON():null
      if(req.method()==='POST')writes.push({path,body})
      const respond=(json,status=200)=>route.fulfill({json,status})
      if(path==='/api/version')return respond({version:'0.8.6',runtimeUpgrade:{
        requiresScopeConfirmation:true,targetPanelVersion:'0.8.6',controlVersion:'0.3.10'}})
      if(path==='/api/system/update'||path==='/api/system/update/check')return respond({
        currentVersion:'0.8.6',latestVersion:onCurrent?'v0.8.6':'v0.8.7',checkStatus:'ok',updateAvailable:!onCurrent})
      if(path.endsWith('/dry-run')&&!onCurrent){
        if(!dryReady&&writes.some(write=>write.path.endsWith('/check')))dryReady=true
        if(!dryReady&&++dryReads>1)return respond({message:'temporary'},503)
        return respond({id:'same-dry',phase:dryReady?'succeeded':'running',targetVersion:'0.8.7',capability:{},logs:[]})
      }
      if(path.endsWith('/apply')){
        reads++
        if(outcome==='proof'&&reads>1) {
          if(acceptProof)return respond({...receipt,fullStack:proof})
          return respond(reads%2===0?{...receipt,updateId:'other',fullStack:proof}:{...receipt,selectedDigest:'other-image',fullStack:proof})
        }
        return respond(receipt)
      }
      if(path.endsWith('/full-stack')&&outcome==='scope'){
        if(body?.action==='prepare')plan={operationId:'scope-one',planSha256:'b'.repeat(64),phase:'awaiting_confirmation',
          createdAt:'2026-12-01T10:00:00Z',actorId:1,panel:{version:'0.8.6'},continuation:true,controlVersion:'0.3.10',
          groups:[{applyId:'dawn',phase:'prepared',members:['farm'],memberNames:{farm:'晨曦农场'},runningWorlds:1}]}
        if(body?.action==='confirm')plan={...plan,authorizedAt:'2026-12-01T10:01:00Z',phase:'migrating'}
        if(plan)return respond(plan,body?202:200)
      }
      return respond({},404)
    })
    await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/test',{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>window.update?.panelApplyRecord?.updateId==='installed'&&!window.update.updateRecordsPending)
    await page.evaluate(()=>window.update.openUpdateDialog())
    await page.getByRole('dialog').waitFor()
    if(outcome==='proof'){
      await button('检查升级范围').waitFor()
      await page.waitForFunction(()=>window.update.versionInfo?.runtimeUpgrade.controlVersion==='0.3.10')
      const deadline=Date.now()+4000
      while(reads<4&&Date.now()<deadline)await page.waitForTimeout(25)
      assert.ok(reads>=4)
      assert.equal(await page.evaluate(()=>window.update.panelApplyRecord.updateId),'installed')
      assert.equal(await button('检查升级范围').isVisible(),true,'another update or image cannot complete the loaded operation')
      acceptProof=true
      await page.getByText('无需升级',{exact:true}).waitFor()
      assert.equal(await button('检查升级范围').count(),0)
      const completeReads=reads
      await page.waitForTimeout(260)
      assert.equal(reads,completeReads,'fresh proof stops background reconciliation')
      assert.deepEqual(writes,[])
    } else if(outcome==='scope'){
      await button('检查升级范围').click()
      await page.getByText('晨曦农场',{exact:true}).waitFor()
      assert.deepEqual(writes.map(w=>w.body),[{action:'prepare',targetVersion:'0.8.6'}])
      await button('确认范围并升级').click()
      await page.getByRole('progressbar').waitFor()
      assert.deepEqual(writes.map(w=>w.body.action),['prepare','confirm'])
      assert.deepEqual(writes[1].body,{action:'confirm',confirm:true,operationId:'scope-one',planSha256:'b'.repeat(64)})
      plan={...plan,phase:'succeeded',groups:plan.groups.map(group=>({...group,phase:'succeeded'}))}
      await page.getByText('游戏组件升级完成。',{exact:true}).waitFor()
      assert.equal(await page.getByRole('progressbar').count(),0)
      assert.equal(writes.length,2,'receiving an accepted plan never replays its confirmation')
    } else {
      await page.waitForFunction(()=>Boolean(window.update.updateDryRunError))
      await button('刷新状态').click()
      await button('更新面板').waitFor()
      assert.deepEqual(writes.map(w=>w.path),['/api/system/update/check'],'refresh never repeats preflight or apply')
    }
    assert.deepEqual(errors,[])
    await page.close()
    console.log('Panel update dialog passed '+outcome)
  }
  console.log('Panel update recovery browser tests passed')
} finally {
  await browser?.close()
  await server.close()
}
