import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { fixturePort } from './fixture-port.mjs'
import { fileURLToPath } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const entry = [
  "import React,{StrictMode,useState} from 'react'",
  "import {createRoot} from 'react-dom/client'",
  "import {useFullStackUpgrade} from '/src/games/stardew/useFullStackUpgrade.ts'",
  "import {projectFullStackApply} from '/src/games/stardew/full-stack-state.ts'",
  "import {UpdateDetailsDialog} from '/src/games/stardew/UpdateDetailsDialog.tsx'",
  "import {FixtureProvider} from '/fixture-context'",
  "import {markSessionAuthenticated} from '/src/auth-session-events.ts'",
  "const noop=()=>{}",
  "function App(){",
  "  const [admin,setAdmin]=useState(window.fixture.admin),[user,setUser]=useState(41),[on,setOn]=useState(true)",
  "  const data=useFullStackUpgrade(user,admin,noop,v=>window.fixture.offline=v,()=>window.fixture.finished++)",
  "  Object.assign(window.fixture,{confirm:data.confirmFullStack,recover:data.recoverFullStack,prepare:data.prepareFullStack,cancel:data.cancelFullStack,logout:()=>{markSessionAuthenticated();setUser(42);setAdmin(false)},unmount:()=>setOn(false)})",
  "  const projected=projectFullStackApply(null,data.fullStackUpgrade,'0.7.3')",
  "  const value={...data,updateApply:projected,panelApplyRecord:null,closeUpdateDialog:noop,versionInfo:{version:'0.7.3',runtimeUpgrade:{requiresScopeConfirmation:true,serverVersion:'1.5.0-preview.140',authVersion:'1.5.0-anxi.3'}},updateStatus:{checkStatus:'ok',currentVersion:'0.7.3',updateAvailable:false}}",
  "  if(!on)return React.createElement('output',null,'unmounted')",
  "  return React.createElement(FixtureProvider,{value},React.createElement('output',null,JSON.stringify({status:data.fullStackUpgrade,projected})),admin?React.createElement(UpdateDetailsDialog,{user:{id:user,role:'admin'}}):null)",
  "}",
  "createRoot(document.getElementById('root')).render(React.createElement(StrictMode,null,React.createElement(App)))",
].join('\n')
const contextModule = "import{createContext,useContext}from'react';const C=createContext(null);export const FixtureProvider=C.Provider;export const usePanelUpdate=()=>useContext(C)"
const server = await createServer({
  root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,logLevel:'error',server:{host:'127.0.0.1',port:await fixturePort(),strictPort:true},
  plugins:[{name:'full-stack-lifecycle',enforce:'pre',resolveId(id,importer){
    if(id==='/fixture.tsx')return '\0full-stack-entry.tsx'
    if(id==='/fixture-context'||id==='./PanelUpdateProvider'&&importer?.includes('UpdateDetailsDialog'))return '\0full-stack-context'
  },load(id){if(id==='\0full-stack-entry.tsx')return entry;if(id==='\0full-stack-context')return contextModule},configureServer(s){s.middlewares.use((req,res,next)=>{
    if(req.url!=='/full-stack-test')return next()
    res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Full stack lifecycle</title><style>output{display:none}body{margin:0}</style><div id="root"></div><script type="module" src="/fixture.tsx"></script>')
  })}}],
})
await server.listen()
const url='http://127.0.0.1:'+server.httpServer.address().port+'/full-stack-test'
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true})
const results=[]
const fixtureNow=Date.parse('2026-11-04T08:00:00Z')
const evidenceDir=process.env.FULL_STACK_EVIDENCE_DIR
if(evidenceDir)await mkdir(evidenceDir,{recursive:true})
const plan=()=>({operationId:'stack_'+'a'.repeat(32),planSha256:'b'.repeat(64),actorId:41,phase:'awaiting_confirmation',confirmationExpired:false,panel:{version:'0.7.3',image:'candidate:local',imageId:'sha256:'+'c'.repeat(64),revision:'d'.repeat(40),buildDate:'2026-10-16T00:00:00Z'},runtimeVersion:'1.5.0-preview.140',runtimeDigest:'sha256:'+'e'.repeat(64),controlVersion:'0.3.9',controlSha256:'f'.repeat(64),gameBuildId:'17945490',sdkBuildId:'fixture-sdk',smapiIdentity:'Junimo .140 image-owned patched SMAPI',createdAt:new Date(fixtureNow).toISOString(),expiresAt:new Date(fixtureNow+24*60*60*1000).toISOString(),continuation:true,groups:[{primaryId:'a',members:['a','b','cold'],memberNames:{a:'农场 A',b:'农场 B',cold:'空模板'},runningWorlds:2,coldTemplates:1,savedWorlds:0,stoppedWorlds:0,updatedWorlds:0,scopeSha256:'1'.repeat(64),applyId:'original-apply',phase:'prepared'}]})
const read=page=>page.locator('output').textContent().then(JSON.parse)
async function until(page,condition){const deadline=Date.now()+5000;while(!condition()){assert.ok(Date.now()<deadline,'bounded request readiness');await page.waitForTimeout(20)}}
try{
  for(const scenario of ['rejected scope remains invalid','different plan identity','different administrator','explicit duplicate confirmation','stale GET after confirmation','logout during POST','ordinary user','interrupted reconnect','manual recovery','scope invalidation','preflight failure','historical success','expired confirmation desktop','expired confirmation mobile','expires while open','server expiry with client clock behind','authorized past expiry','client clock ahead valid','legacy API valid with client clock ahead','legacy API expiry result']){
    const expiryScenario=scenario.startsWith('expired confirmation')||scenario==='expires while open'||scenario==='server expiry with client clock behind'
    const context=await browser.newContext({viewport:{width:scenario==='expired confirmation desktop'?1440:390,height:844}})
    const page=await context.newPage(),errors=[],posts=[],consoleProblems=[]
    let status=plan(),gets=0,offline=false,releaseGet,releasePost
    let holdNextGet=false
    const getGate=new Promise(resolve=>{releaseGet=resolve}),postGate=new Promise(resolve=>{releasePost=resolve})
    if(scenario==='different administrator')status.actorId=42
    if(scenario==='interrupted reconnect'||scenario==='manual recovery'||scenario==='scope invalidation')status.authorizedAt='2026-10-16T00:01:00Z'
    if(scenario==='interrupted reconnect')status.phase='migrating'
    if(scenario==='manual recovery')status.phase='manual_action'
    if(scenario==='scope invalidation')status.phase='scope_changed'
    if(scenario==='historical success'){status.phase='succeeded';status.authorizedAt='2026-10-16T00:01:00Z'}
    if(scenario==='preflight failure'){status.phase='preflight_failed';status.errorCode='junimo140_auth_target_unpublished';status.error='自有 .140 SteamAuth 尚未发布，原游戏保持运行。'}
    if(scenario==='server expiry with client clock behind')status.confirmationExpired=true
    if(scenario==='authorized past expiry'){
      status.phase='migrating'
      status.authorizedAt='2026-11-03T08:00:00Z'
      status.expiresAt=new Date(fixtureNow-1).toISOString()
      status.confirmationExpired=true
    }
    if(scenario.startsWith('expired confirmation')){
      status.createdAt=new Date(fixtureNow-24*60*60*1000).toISOString()
      status.expiresAt=new Date(fixtureNow).toISOString()
      status.confirmationExpired=true
    }
    if(scenario.startsWith('legacy API'))delete status.confirmationExpired
    if(scenario==='legacy API expiry result')status.expiresAt=new Date(fixtureNow-1).toISOString()
    page.on('pageerror',error=>errors.push(error.message))
    page.on('console',message=>{if(['error','warning'].includes(message.type()))consoleProblems.push(message.text())})
    await page.addInitScript(({admin,now})=>{
      window.fixture={admin,finished:0,offline:false,now}
      Date.now=()=>window.fixture.now
      const original=window.setTimeout
      window.setTimeout=(fn,ms,...args)=>original(fn,ms===1500?70:ms===5000?120:ms,...args)
    },{admin:scenario!=='ordinary user',now:scenario.includes('clock ahead')?fixtureNow+2*24*60*60*1000:fixtureNow})
    await page.route('**/api/**',async route=>{
      const request=route.request(),path=new URL(request.url()).pathname
      if(path.endsWith('/full-stack')){
        if(request.method()==='GET'){
          gets++
          const snapshot=structuredClone(status)
          if(holdNextGet){holdNextGet=false;await getGate}
          if(offline){await route.abort();return}
          await route.fulfill({json:snapshot}).catch(()=>{})
        }else{
          const body=request.postDataJSON();posts.push(body)
          if(body.action==='confirm'){
            if(scenario==='rejected scope remains invalid'){
              await route.fulfill({status:409,json:{error:{code:'full_stack_scope_changed',message:'预检后活动存档已变化，请重新预检确认。'}}})
              return
            }
            if(scenario==='legacy API expiry result'){
              await route.fulfill({status:409,json:{error:{code:'full_stack_confirmation_expired',message:'本次确认已过期或预检尚未完成。'}}})
              return
            }
            status={...status,phase:'waiting_panel',authorizedAt:'2026-10-16T00:01:00Z'}
            if(scenario==='logout during POST')await postGate
          }else if(body.action==='recover')status={...status,phase:'recovering'}
          else if(body.action==='cancel')status={...status,phase:'failed_safe',errorCode:'administrator_cancelled'}
          else if(body.action==='prepare')status={...plan(),operationId:'stack_'+'9'.repeat(32),planSha256:'',phase:'preparing',groups:[]}
          await route.fulfill({status:202,json:status}).catch(()=>{})
        }
      }else if(path.endsWith('/apply'))await route.fulfill({json:{phase:'succeeded',toVersion:'0.7.3',logs:[]}})
      else await route.fulfill({json:{}})
    })
    await page.goto(url,{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>Boolean(window.fixture.confirm))
    if(scenario==='ordinary user'){
      await page.evaluate(()=>{window.fixture.confirm();window.fixture.recover()})
      await page.waitForTimeout(250)
      assert.equal(gets,0);assert.equal(posts.length,0)
      assert.equal((await read(page)).status,null)
    }else{
      await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status)
      assert.equal(posts.length,0,'displaying a plan must not authorize it')
      if(scenario==='rejected scope remains invalid'){
        await page.getByRole('button',{name:'确认范围并升级',exact:true}).click()
        await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.phase==='scope_changed')
        const afterRejection=gets
        await until(page,()=>gets>=afterRejection+2)
        assert.match(await page.getByRole('dialog').innerText(),/范围已变/)
        assert.equal(await page.getByRole('button',{name:'确认范围并升级',exact:true}).count(),0,'polling the rejected plan cannot restore consent')
        await page.evaluate(()=>window.fixture.confirm())
        assert.deepEqual(posts.map(p=>p.action),['confirm'])
        await page.getByRole('button',{name:'取消本次准备',exact:true}).click()
        await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.phase==='failed_safe')
        assert.deepEqual(posts.map(p=>p.action),['confirm','cancel'])
      }else if(scenario==='different plan identity'||scenario==='different administrator'){
        const expected=scenario==='different plan identity'?{...status,planSha256:'7'.repeat(64)}:status
        await page.evaluate(async plan=>{await window.fixture.confirm(undefined,plan);await window.fixture.cancel(plan)},expected)
        assert.equal(posts.length,0,'confirm and cancel must both match the displayed plan and its owner')
        const owned=scenario==='different plan identity'?1:0
        assert.equal(await page.getByRole('button',{name:'确认范围并升级',exact:true}).count(),owned)
        assert.equal(await page.getByRole('button',{name:'取消本次准备',exact:true}).count(),owned)
      }else if(scenario==='explicit duplicate confirmation'||scenario==='stale GET after confirmation'||scenario==='logout during POST'){
        if(scenario==='stale GET after confirmation'){
          holdNextGet=true
          const before=gets
          await until(page,()=>gets!==before)
        }
        await page.evaluate(()=>{window.fixture.confirm();window.fixture.confirm()})
        await until(page,()=>posts.length!==0)
        assert.equal(posts.length,1)
        assert.deepEqual(posts[0],{action:'confirm',confirm:true,operationId:plan().operationId,planSha256:plan().planSha256})
        if(scenario==='logout during POST'){
          await page.evaluate(()=>window.fixture.logout())
          releasePost()
          await page.waitForTimeout(250)
          assert.equal((await read(page)).status,null,'old administrator response cannot enter another session')
        }else{
          await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.authorizedAt)
          releaseGet()
          await page.waitForTimeout(180)
          assert.equal((await read(page)).status.phase,'waiting_panel','late GET cannot replace accepted confirmation')
          status={...status,phase:'migrating'}
          await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.phase==='migrating')
          assert.equal((await read(page)).projected.fullStack.progress,0,'Panel health is not whole-operation success')
          status={...status,phase:'succeeded'}
          await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.phase==='succeeded')
          assert.equal((await read(page)).projected.fullStack.progress,100)
          assert.equal(await page.evaluate(()=>window.fixture.finished),1)
        }
      }else if(scenario==='interrupted reconnect'){
        offline=true
        await page.waitForFunction(()=>window.fixture.offline)
        offline=false
        await page.waitForFunction(()=>!window.fixture.offline)
        await page.reload({waitUntil:'domcontentloaded'})
        await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.phase==='migrating')
        assert.equal((await read(page)).projected.fullStack.progress,0)
        assert.equal(posts.length,0,'refresh must resume by GET without another migration request')
      }else if(scenario==='manual recovery'){
        assert.equal(await page.getByRole('button',{name:'检查升级范围'}).count(),0)
        await page.evaluate(()=>window.fixture.prepare('0.7.3'))
        assert.equal(posts.length,0,'manual recovery must finish before a new preflight can replace its authorization')
        await page.evaluate(()=>window.fixture.recover({operationId:'stale-recovery',planSha256:'0'.repeat(64)}))
        assert.equal(posts.length,0,'a changed historical recovery identity must not send a POST')
        await page.evaluate(()=>{window.fixture.recover();window.fixture.recover()})
        await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.phase==='recovering')
        assert.deepEqual(posts,[{action:'recover',confirm:true,operationId:status.operationId,planSha256:status.planSha256}])
        status={...status,phase:'failed_safe'}
        await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.phase==='failed_safe')
        assert.equal((await read(page)).projected.fullStack.progress,0)
      }else if(scenario==='scope invalidation'){
        assert.equal(await page.getByRole('button',{name:'检查升级范围'}).count(),0)
        assert.equal(await page.getByRole('button',{name:'确认范围并升级'}).count(),0)
        await page.getByRole('button',{name:'取消本次准备'}).click()
        await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.phase==='failed_safe')
        assert.deepEqual(posts,[{action:'cancel',operationId:plan().operationId}])
      }else if(scenario==='historical success'){
        await page.waitForTimeout(250)
        assert.equal(await page.evaluate(()=>window.fixture.finished),0,'past success must not reopen the update dialog on each visit')
        assert.equal((await read(page)).projected.fullStack.progress,100)
        assert.equal(posts.length,0)
      }else if(scenario==='preflight failure'){
        assert.equal(await page.getByText('自有 .140 SteamAuth 尚未发布，原游戏保持运行。',{exact:true}).count(),1)
        assert.equal(await page.getByRole('button',{name:'确认范围并升级'}).count(),0)
      }else if(scenario==='authorized past expiry'){
        assert.equal(await page.getByRole('button',{name:'重新检查升级范围'}).count(),0)
        assert.equal(await page.getByRole('button',{name:'确认范围并升级'}).count(),0)
        assert.equal((await read(page)).projected.fullStack.phase,'checking_runtime')
        assert.equal(posts.length,0,'an already authorized transaction keeps observing its original operation')
      }else if(scenario==='client clock ahead valid'||scenario==='legacy API valid with client clock ahead'){
        assert.ok(await page.evaluate(expires=>Date.now()>Date.parse(expires),status.expiresAt),'fixture browser clock must be two days ahead')
        await page.getByRole('button',{name:'确认范围并升级',exact:true}).click()
        await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.authorizedAt)
        assert.deepEqual(posts,[{action:'confirm',confirm:true,operationId:plan().operationId,planSha256:plan().planSha256}],'browser wall-clock skew must not reject a server-valid scope')
      }else if(scenario==='legacy API expiry result'){
        await page.getByRole('button',{name:'确认范围并升级',exact:true}).click()
        const retry=page.getByRole('button',{name:'重新检查升级范围',exact:true})
        await retry.waitFor({state:'visible'})
        const before=gets
        await until(page,()=>gets>=before+2)
        assert.equal(await retry.isVisible(),true,'legacy GET without expiry metadata must retain the same rejected operation')
        assert.equal(posts.length,1,'GET reconciliation must not replay confirmation')
        await retry.click()
        await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.phase==='preparing')
        assert.deepEqual(posts.map(body=>body.action),['confirm','prepare'])
      }else if(expiryScenario){
        if(scenario==='expires while open'){
          await page.getByRole('button',{name:'确认范围并升级',exact:true}).waitFor({state:'visible'})
          status={...status,confirmationExpired:true}
        }
        const retry=page.getByRole('button',{name:'重新检查升级范围',exact:true})
        await retry.waitFor({state:'visible'})
        assert.equal(await page.title(),'Full stack lifecycle')
        assert.equal(page.url(),url)
        assert.equal(await page.locator('vite-error-overlay').count(),0)
        assert.equal(await page.getByText('本次预检已过期，请重新检查升级范围。',{exact:true}).count(),1)
        assert.ok(!(await page.locator('section.sd-update-guidance').textContent()).includes('等待确认'),'expired history must not imply that the old scope is ready for consent')
        assert.equal(await page.getByRole('button',{name:'确认范围并升级'}).count(),0)
        if(evidenceDir)await page.screenshot({path:join(evidenceDir,scenario.replaceAll(' ','-')+'.png'),fullPage:false})
        await page.evaluate(()=>window.fixture.confirm())
        assert.equal(posts.length,0,'an expired saved plan cannot issue a confirmation request')
        await retry.click()
        await page.waitForFunction(()=>JSON.parse(document.querySelector('output').textContent).status?.phase==='preparing')
        assert.deepEqual(posts,[{action:'prepare',targetVersion:'0.7.3'}])
        assert.equal((await read(page)).status.operationId,'stack_'+'9'.repeat(32),'recheck must display the new operation')
        assert.deepEqual(consoleProblems,[])
      }
      const size=await page.evaluate(()=>({body:document.body.scrollWidth,root:document.documentElement.scrollWidth,width:document.documentElement.clientWidth}))
      assert.ok(size.body<=size.width&&size.root<=size.width,'mobile scope and hashes must fit viewport')
    }
    assert.deepEqual(errors,[])
    results.push({scenario,gets,posts:posts.map(body=>body.action),passed:true})
    console.log(JSON.stringify(results.at(-1)))
    await context.close()
  }
}finally{await browser.close();await server.close()}
console.log('Real React StrictMode full-stack lifecycle passed: '+results.length)
