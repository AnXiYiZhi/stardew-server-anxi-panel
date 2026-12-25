import assert from 'node:assert/strict'

const instanceId = 'river-farm'
const instanceAPI = '/api/instances/' + instanceId
export const installPath = '/instances/' + instanceId + '/install'

// Keep the default world different from the selected world. Use the real
// settings control, home action and installation rail with one shared state.
export const activationEntry = `
import React, { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { setDefaultInstanceId } from '/src/api.ts'
import { GameInstallRail } from '/src/games/GameInstallRail.tsx'
import { SteamInvitePreference } from '/src/games/stardew/SteamInvitePreference.tsx'
import { SteamInviteSetup } from '/src/games/stardew/InviteCodeCard.tsx'
import { routeToPath } from '/src/games/stardew/stardew-routes.ts'
import '/src/games/GameLibrary.css'
setDefaultInstanceId('stardew')
const { role, state } = window.rail
const isAdmin = role === 'admin'
const noop = () => {}
function App() {
  const [instanceState, setInstanceState] = useState(state)
  const [url, setUrl] = useState(() => new URL(location.href))
  const onSaved = (id, visible) => setInstanceState(s => s.instanceId === id ? { ...s, steamInviteSetupVisible: visible } : s)
  function navigate(path, replace) {
    if (replace) history.replaceState(null, '', path)
    else history.pushState(null, '', path)
    setUrl(new URL(location.href))
  }
  if (url.pathname === '/invite-setup-test') {
    return React.createElement('main', null,
      isAdmin && React.createElement(SteamInvitePreference, { instanceState, onSaved }),
      React.createElement(SteamInviteSetup, {
        instanceState, isAdmin,
        onNavigate: (route, options) => navigate(routeToPath(route, options, state.instanceId)),
      }))
  }
  return React.createElement('div', { className: 'game-hub--library' },
    React.createElement(GameInstallRail, {
      user: { role }, instanceId: state.instanceId, sourceState: instanceState,
      requestedInstallJobId: url.searchParams.get('jobId') ?? undefined,
      onNavigate: navigate, onCatalogRefresh: noop, onPresentationChange: noop,
    }))
}
createRoot(document.getElementById('root')).render(React.createElement(StrictMode, null, React.createElement(App)))
`

export async function testInviteActivation(browser, origin) {
  for (const scenario of ['first activation', 'same world conflict', 'other world conflict', 'retry', 'return during Guard', 'viewer', 'running', 'already authorized']) {
    const first = scenario === 'first activation'
    const conflict = scenario === 'other world conflict'
    const resume = scenario === 'same world conflict'
    const returning = scenario === 'return during Guard'
    const retry = scenario === 'retry'
    const ready = scenario === 'already authorized'
    const page = await browser.newPage({ viewport: conflict ? { width: 320, height: 568 } : { width: 1024, height: 720 } })
    page.setDefaultTimeout(9000)
    const errors = [], writes = [], reads = new Set()
    page.on('pageerror', error => errors.push(error.message))
    const status = scenario === 'running' ? 'running' : 'stopped'
    const now = new Date().toISOString()
    const state = {
      instanceId, driverId: 'stardew_junimo', name: '河湾农场', state: status, driverPhase: status,
      updatedAt: now, stateMessage: null, steamInviteSetupVisible: !first, steamInviteEnabled: ready,
      steamInviteAuthState: ready ? 'ready' : 'disabled', steamAuthLoggedIn: ready,
      installationDiagnostic: {
        status: 'installed', requiredFiles: 'ok', compose: 'ready', image: 'available', serverContainer: status,
        control: { static: 'match', runtime: 'not_observed', expectedVersion: '0.3.9' },
        recommendedAction: 'retry_start', checkedAt: now,
      },
    }
    const jobs = new Map()
    function startJob() {
      const failed = retry && !jobs.size
      const id = failed ? 'failed-authorization' : 'invite-test-job'
      if (!conflict) Object.assign(state, {
        steamInviteEnabled: true, steamInviteAuthState: failed ? 'failed' : 'authorizing',
        driverPhase: failed ? 'stopped' : 'steam_guard_required',
      })
      jobs.set(id, {
        id, type: 'stardew_steam_auth', targetType: 'instance', targetId: conflict ? 'stardew' : instanceId,
        status: failed ? 'failed' : 'running', createdBy: 1, createdAt: now, updatedAt: now, startedAt: now,
        finishedAt: failed ? now : null, errorMessage: failed ? '授权未完成' : null,
      })
      return id
    }
    if (returning) startJob()
    await page.addInitScript(data => { window.rail = data }, { state, role: scenario === 'viewer' ? 'user' : 'admin' })
    await page.route('**/api/**', route => {
      const request = route.request()
      const { pathname, searchParams } = new URL(request.url())
      const send = (json, status = 200) => route.fulfill({ status, json })
      if (request.method() === 'GET') {
        reads.add(pathname)
        if (pathname === instanceAPI + '/state') return send(state)
        if (pathname === '/api/jobs' && searchParams.get('instanceId') === instanceId) {
          return send({ jobs: [...jobs.values()].filter(job => job.targetId === instanceId) })
        }
        const job = jobs.get(pathname.split('/')[3])
        if (job && pathname === '/api/jobs/' + job.id) return send({ job })
        if (job && !conflict && pathname === '/api/jobs/' + job.id + '/logs') return send({ logs: [] })
      } else {
        const body = request.postDataJSON()
        writes.push([request.method(), pathname, body])
        if (request.method() === 'PUT' && pathname === instanceAPI + '/steam-invite-setup') {
          state.steamInviteSetupVisible = body.visible
          return send({ steamInviteSetupVisible: body.visible })
        }
        if (request.method() === 'POST' && pathname === instanceAPI + '/steam-auth/login') {
          const jobId = startJob()
          if (conflict || resume) return send({ error: { code: 'install_in_progress', message: '已有任务', details: { jobId } } }, 409)
          return send({ jobId, steamInviteEnabled: true }, 202)
        }
        const job = jobs.get(body?.jobId)
        if (!conflict && job?.status === 'running' && request.method() === 'POST' && pathname === instanceAPI + '/steam-guard/input') {
          Object.assign(job, { status: 'succeeded', finishedAt: new Date().toISOString() })
          Object.assign(state, { steamInviteAuthState: 'ready', steamAuthLoggedIn: true, driverPhase: 'stopped' })
          return send({ ok: true })
        }
      }
      errors.push(request.method() + ' ' + pathname)
      return send({ error: { code: 'unexpected_request' } }, 400)
    })

    const setupURL = origin + '/invite-setup-test'
    const installURL = origin + installPath
    const enable = page.getByRole('button', { name: '启用 Steam 邀请码', exact: true })
    const retryButton = page.getByRole('button', { name: '重新授权', exact: true })
    const toggle = page.getByRole('switch', { name: '在首页显示 Steam 邀请码', exact: true })
    const expected = []
    const login = ['POST', instanceAPI + '/steam-auth/login', {}]
    if (first || resume) {
      // An installed world must not offer first authorization here, even after opting into the home UI.
      await Promise.all([
        page.waitForResponse(origin + '/api/jobs?instanceId=' + instanceId),
        page.waitForResponse(origin + instanceAPI + '/state'),
        page.goto(installURL, { waitUntil: 'domcontentloaded' }),
      ])
      await page.getByRole('button', { name: '世界列表', exact: true }).waitFor()
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      assert.equal(await page.getByRole('button', { name: /启用|授权/ }).count(), 0)
    }
    await page.goto(setupURL, { waitUntil: 'domcontentloaded' })
    // A viewer mounts the test root with neither control, giving it zero height.
    await page.getByRole('main').waitFor({ state: 'attached' })
    assert.deepEqual(writes, [], 'opening a page must never opt in')
    if (first) {
      assert.equal(await toggle.isChecked(), false)
      assert.equal(await enable.count(), 0)
      for (const visible of [true, false, true]) {
        await toggle.click()
        await enable.waitFor({ state: visible ? 'visible' : 'hidden' })
        assert.equal(await toggle.isChecked(), visible)
        expected.push(['PUT', instanceAPI + '/steam-invite-setup', { visible }])
        assert.deepEqual(writes, expected, 'changing visibility must not authorize Steam')
      }
    }
    if (scenario === 'viewer' || status === 'running' || ready) {
      if (scenario === 'viewer') assert.equal(await toggle.count(), 0)
      if (status === 'stopped') assert.equal(await enable.count(), 0, scenario)
      else if (await enable.count()) assert.ok(await enable.isDisabled(), scenario)
      assert.equal(await retryButton.count(), 0, scenario)
    } else {
      if (returning) {
        assert.equal(await enable.count(), 0)
        const link = page.getByRole('link', { name: /继续.*授权/ })
        assert.equal(await link.getAttribute('href'), installPath)
        await link.click()
      } else {
        if (resume) await enable.evaluate(button => { button.click(); button.click() })
        else await enable.click()
        expected.push(login)
      }
      const jobAPI = '/api/jobs/invite-test-job'
      const guard = page.getByLabel('Steam Guard 验证码')
      if (conflict) {
        await page.getByRole('alert').waitFor()
        assert.equal(page.url(), setupURL)
        assert.equal(await guard.count(), 0)
        assert.ok(!reads.has(jobAPI + '/logs'))
        await enable.click({ trial: true })
      } else {
        if (retry) {
          await page.waitForURL(installURL + '?jobId=failed-authorization')
          await retryButton.waitFor()
          assert.equal(await enable.count(), 0)
          assert.equal(await page.getByRole('button', { name: /重试安装/ }).count(), 0)
          await retryButton.click()
          expected.push(login)
        }
        await page.waitForURL(returning ? installURL : installURL + '?jobId=invite-test-job')
        await guard.fill('AB12C')
        assert.equal(await enable.count(), 0)
        assert.equal(await retryButton.count(), 0)
        await page.getByRole('button', { name: '提交验证' }).click()
        await page.getByText('Steam 邀请授权完成', { exact: true }).waitFor()
        assert.equal(await page.getByRole('button', { name: /启用|授权/ }).count(), 0)
        assert.ok(reads.has(jobAPI + '/logs'))
        expected.push(['POST', instanceAPI + '/steam-guard/input', { jobId: 'invite-test-job', input: 'AB12C' }])
      }
      assert.ok(reads.has(jobAPI))
    }
    assert.deepEqual(writes, expected, scenario)
    assert.deepEqual(errors, [], scenario)
    await page.close()
    console.log('Steam invite setup passed: ' + scenario)
  }
}
