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
      if (id === './UpdateDetailsDialog') return '\0panel-dialog'
    },
    load(id) {
      if (id === '\0panel-recovery.tsx') return entry
      if (id === '\0panel-dialog') return 'export const UpdateDetailsDialog = () => null'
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
        return respond({checkStatus:'ready', currentVersion:'0.8.4', latestVersion:'v0.8.5', updateAvailable:true})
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
    await page.evaluate(() => window.update.refreshUpdateStatus(true))
    assert.match(requestId,/^[0-9a-f]{32}$/)
    assert.ok(reads >= 2)
    assert.equal(await page.locator('#status').textContent(),'pending-response')
    assert.equal(await page.evaluate(() => window.recovered),0)
    ready = true
    await page.waitForFunction(() => window.recovered === 1)
    assert.equal(await page.locator('#status').textContent(),'accepted')
    assert.equal(posts,1)
    assert.deepEqual(errors,[])
    await page.close()
  }
  console.log('Panel update recovery browser tests passed')
} finally {
  await browser?.close()
  await server.close()
}
