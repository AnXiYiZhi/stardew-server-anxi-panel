import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { fixturePort } from './fixture-port.mjs'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const entry = `
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SavesPage } from '/src/games/stardew/pages/SavesPage.tsx'
import { MobileSavesPage } from '/src/games/stardew/mobile/MobileSavesPage.tsx'
import { setDefaultInstanceId } from '/src/api.ts'
setDefaultInstanceId('other')
window.tracked = []
window.savesRefreshes = 0
function Fixture() {
  const [jobs, setJobs] = useState([])
  const trackJob = id => {
    window.tracked.push(id)
    const job = { id, type: 'stardew_lifecycle', targetType: 'instance', targetId: 'farm', operation: 'restore_restart' }
    if (window.omitted) return
    setJobs([{...job, status: 'running'}])
    window.finish = () => setJobs([{...job, status:'failed', errorMessage:'专属回档任务未通过校验'}])
  }
  const noop = async () => {}
  const dashboardData = {
    jobs, jobLogsByJobId: {}, loading: false, trackJob, requestInviteCodeRefresh: noop,
    saves: window.initialSaves,
    refreshInstanceState: noop, refreshMods: noop,
    refreshSaves: async () => { window.savesRefreshes++ },
  }
  const props = { user: {role:'admin'}, instanceId:'farm', instanceState:{state:window.mode}, dashboardData, onNavigate:noop }
  return React.createElement(window.mobile ? MobileSavesPage : SavesPage, props)
}
createRoot(document.getElementById('root')).render(React.createElement(Fixture))
`
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, logLevel: 'error',
  server: { host: '127.0.0.1', port: await fixturePort(), strictPort: true },
  plugins: [{
    name: 'save-restore', enforce: 'pre',
    resolveId(id) {
      if (id === '/fixture.tsx') return '\0save-restore.tsx'
    },
    load(id) {
      if (id === '\0save-restore.tsx') return entry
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
  for (const mobile of [false, true]) {
    for (const mode of ['running', 'stopped', 'omitted']) {
      const page = await browser.newPage({viewport: mobile ? {width:390,height:844} : {width:1280,height:900}})
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      page.setDefaultTimeout(9000)
      const running = mode !== 'stopped'
      const omitted = mode === 'omitted'
      let directReads = 0
      const backup = { name:'day.zip', kind:'auto', saveName:'Backup', size:450, gameYear:1, gameSeason:'spring', gameDay:4, createdAt:new Date().toISOString() }
      const initialSaves = { activeSaveName:'Active', saves:running ? [{name:'Backup',farmName:'B',fileSizeBytes:1,updatedAt:backup.createdAt}] : [] }
      await page.addInitScript(values => Object.assign(window, values), {mobile, mode:running ? 'running' : 'stopped', omitted, initialSaves})
      let reads = 0
      const posts = []
      const base = '/api/instances/farm/saves'
      await page.route('**/api/**', async route => {
        const path = new URL(route.request().url()).pathname
        if (omitted && path === '/api/jobs/restore-123' && route.request().method() === 'GET') {
          directReads++
          if (mobile) return route.fulfill({status:404,json:{error:{code:'not_found',message:'不存在'}}})
          return route.fulfill({json:{job:{id:'restore-123',targetType:'instance',targetId:'farm',operation:'restore_restart',status:'failed',errorMessage:'专属回档任务未通过校验'}}})
        }
        if (path === base) return route.fulfill({json:initialSaves})
        if (path === base + '/backups') {
          reads++
          return route.fulfill({json:{backups:[backup]}})
        }
        if (path === base + '/backups/restore') {
          const body = route.request().postDataJSON()
          posts.push(body)
          if (!body.overwrite) return route.fulfill({status:409,json:{error:{code:'save_exists',message:'已存在'}}})
          return running ? route.fulfill({status:202,json:{jobId:'restore-123'}}) : route.fulfill({json:{saveName:'Backup'}})
        }
        errors.push('wrong instance or request: ' + path)
        return route.fulfill({status:404,json:{}})
      })
      try {
        await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/test',{waitUntil:'domcontentloaded'})
        const open = page.getByRole('button', {name:/^回档到/})
        await open.click()
        if (!running) {
          await page.getByRole('button', {name:'确认回档',exact:true}).click()
          await page.getByText(/^同名存档已存在。确认覆盖/).waitFor()
        } else {
          await page.getByText(/重启时仍将加载/).waitFor()
        }
        await page.getByRole('button',{name:/^覆盖回档/}).click()
        if (running) {
          await page.getByText('正在处理回档任务，请勿重复提交。').waitFor()
          assert.equal(await open.isDisabled(),true)
          assert.deepEqual(await page.evaluate(() => window.tracked),['restore-123'])
          if (!omitted) await page.evaluate(() => window.finish())
          if (omitted && mobile) await page.getByText(/^回档任务已不可查/).waitFor()
          else await page.getByText('专属回档任务未通过校验').waitFor()
        } else {
          await page.waitForFunction(() => window.savesRefreshes > 0)
          assert.deepEqual(await page.evaluate(() => window.tracked),[])
        }
        await open.waitFor()
        assert.equal(await open.isEnabled(),true)
        assert.deepEqual(posts,(running ? [true] : [false,true]).map(overwrite=>({backupName:'day.zip',overwrite,autoRestart:running})))
        assert.equal(directReads, omitted ? 1 : 0)
        assert.ok(reads >= (omitted && mobile ? 1 : 2))
        assert.deepEqual(errors,[])
      } catch (error) {
        throw new Error(JSON.stringify({mobile,mode,errors,reads,posts}), {cause:error})
      } finally {
        await page.close()
      }
    }
  }
  console.log('Desktop and mobile restore: scoped submission, conflicts and job tracking passed')
} finally {
  await browser?.close()
  await server.close()
}
