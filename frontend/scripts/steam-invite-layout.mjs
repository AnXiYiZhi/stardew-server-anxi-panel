import assert from 'node:assert/strict'

function homeLayout(wrap) {
  const rect = element => element.getBoundingClientRect()
  const scroll = wrap.closest('.sd-mshell-scroll')
  const nav = rect(document.querySelector('.sd-mshell-tabbar'))
  const cards = [...wrap.querySelectorAll('.sd-mhome-card')]
  const grid = wrap.querySelector('.sd-mhome-status-grid')
  const controls = wrap.querySelector('.sd-mhome-lifecycle-list')
  const row = wrap.querySelector('.sd-mhome-invite-row')
  const label = rect(row.querySelector('.sd-mhome-invite-label'))
  const box = rect(row.querySelector('.sd-mhome-invite-box'))
  const copy = rect(row.querySelector('.sd-mhome-copy-btn'))
  const setup = wrap.querySelector('.sd-invite-setup')
  const hint = wrap.querySelector('.sd-invite-start p')
  const aligned = (a, b) => Math.abs(a.left - b.left) <= 1 && Math.abs(a.right - b.right) <= 1
  const cells = [...grid.children].map(rect)
  return {
    horizontalFit: [document.documentElement, document.body, scroll, wrap, ...cards, grid, controls, row]
      .every(el => el.scrollWidth <= el.clientWidth + 1),
    cards: cards.length >= 2 && cards.every((el, i) =>
      aligned(rect(el), rect(wrap)) && (!i || rect(el).top >= rect(cards[i - 1]).bottom + 6)),
    status: cells.length >= 2 && cells.every((cell, i) => cells.slice(0, i).every(other =>
      cell.left >= other.right + 4 || cell.top >= other.bottom + 4)),
    controls: aligned(rect(controls), rect(grid)) && rect(controls).top >= rect(grid).bottom + 4,
    connection: aligned(rect(row), rect(grid)) && box.top > label.bottom &&
      copy.left >= Math.max(label.right, box.right) + 4 && copy.right <= rect(row).right + 1,
    setup: !setup || (rect(setup).top >= rect(row).bottom + 4 &&
      rect(setup).bottom <= rect(row.closest('.sd-mhome-card')).bottom &&
      rect(setup).right === copy.right && rect(hint).right < rect(setup).left &&
      rect(hint).height <= parseFloat(getComputedStyle(hint).lineHeight) + 1),
    // Cards may start below the fold. The scroll viewport itself must end above the fixed tabs.
    tabs: rect(scroll).bottom <= nav.top + 1 && nav.bottom <= innerHeight + 1,
  }
}

async function checkMobileHome(home, width, visible) {
  await home.locator('.sd-mhome-copy-btn:enabled').waitFor()
  assert.match(await home.locator('.sd-mhome-invite-label').innerText(), /局域网/)
  const checks = await home.evaluate(homeLayout)
  for (const [name, passed] of Object.entries(checks)) assert.ok(passed, width + 'px home: ' + name)
  const selectors = ['.sd-mhome-copy-btn', '.sd-mhome-lifecycle-btn']
  if (visible) selectors.push('.sd-invite-setup')
  for (const selector of selectors) {
    const button = home.locator(selector)
    await button.click({ trial: true })
    assert.ok(await button.evaluate(el => {
      const rect = el.getBoundingClientRect()
      const scroll = el.closest('.sd-mshell-scroll').getBoundingClientRect()
      return rect.top >= scroll.top - 1 && rect.bottom <= scroll.bottom + 1
    }), width + 'px reachability: ' + selector)
  }
}

export async function testInviteLayout(browser, origin) {
  for (const [width, height] of [[320, 568], [390, 844], [430, 932], [1440, 960]]) {
    const mobile = width < 768
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce' })
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const open = (route, extra = {}) => page.goto(origin + '/qa-layout.html?' + new URLSearchParams({
      surface: 'app', route: '/instances/stardew/' + route, state: 'stopped', steamInvite: 'disabled', overviewPlayers: 'empty',
      ...extra,
    }), { waitUntil: 'domcontentloaded' })
    await open('overview')
    const home = page.locator(mobile ? '.sd-mhome-wrap' : '.sd-overview')
    const setup = home.getByRole('button', { name: '启用 Steam 邀请码', exact: true })
    const settingsTab = mobile ? page.locator('.sd-mshell-tabbar').getByRole('button', { name: '更多' })
      : page.locator('.sd-nav-item[data-route="settings"]')
    const homeTab = mobile ? page.locator('.sd-mshell-tabbar').getByRole('button', { name: '总览' })
      : page.locator('.sd-nav-item[data-route="overview"]')
    const toggle = checked => page.getByRole('switch', { name: '在首页显示 Steam 邀请码', exact: true, checked, disabled: false })
    await home.waitFor()
    await page.evaluate(async () => { await document.fonts.ready })
    if (mobile) await checkMobileHome(home, width, false)
    assert.equal(await home.locator('.sd-invite-setup:visible').count(), 0)
    assert.equal(await setup.count(), 0)
    for (const visible of [true, false]) {
      await settingsTab.click()
      if (width === 390 && visible) {
        // The first read after a successful PUT fails. Keep the acknowledged setting.
        await page.evaluate(() => {
          const original = window.fetch
          let written = false
          window.fetch = async (input, init) => {
            const url = input instanceof Request ? input.url : String(input)
            if (written && url.endsWith('/stardew/state')) {
              window.fetch = original
              window.failedStateRead = true
              return Response.json({ error: { code: 'unavailable' } }, { status: 503 })
            }
            const response = await original(input, init)
            if (url.endsWith('/stardew/steam-invite-setup') && response.ok) written = true
            return response
          }
        })
      }
      await toggle(!visible).click()
      await toggle(visible).waitFor()
      if (width === 390 && visible) await page.waitForFunction(() => window.failedStateRead)
      // The setting changes only visibility in the selected world, never Steam authorization.
      const states = await page.evaluate(() => Promise.all(['stardew', 'river-farm'].map(async id => {
        const response = await fetch('/api/instances/' + id + '/state')
        const state = await response.json()
        return [state.instanceId, state.steamInviteSetupVisible, state.steamInviteEnabled]
      })))
      assert.deepEqual(states, [['stardew', visible, false], ['river-farm', false, false]])
      await homeTab.click()
      await home.waitFor()
      await setup.waitFor({ state: visible ? 'visible' : 'hidden' })
      if (mobile && visible) await checkMobileHome(home, width, true)
    }

    if (width === 390 || width === 1440) {
      await settingsTab.click()
      await toggle(false).click()
      await toggle(true).waitFor()
      await homeTab.click()
      await page.evaluate(() => {
        const original = window.fetch
        window.loginRequests = []
        window.fetch = async (input, init) => {
          const path = new URL(input instanceof Request ? input.url : input, location.href).pathname
          if (path.endsWith('/steam-auth/login')) {
            window.loginRequests.push([path, init?.method ?? input.method])
            return Response.json({ jobId: 'qa-first-steam-auth' }, { status: 202 })
          }
          return original(input, init)
        }
      })
      await setup.click()
      await page.waitForURL(origin + '/instances/stardew/install?jobId=qa-first-steam-auth')
      await page.locator('.game-install-inline').waitFor()
      assert.deepEqual(await page.evaluate(() => window.loginRequests), [['/api/instances/stardew/steam-auth/login', 'POST']])
    }

    await open('install', { steamInviteSetup: 'visible' })
    const rail = page.locator('.game-install-inline')
    const worlds = rail.getByRole('button', { name: '世界列表', exact: true })
    await worlds.waitFor()
    assert.equal(await rail.getByRole('button', { name: /启用 Steam 邀请码|重新授权/ }).count(), 0)
    // The portrait game library is rotated. Check the button in its own layout coordinates.
    assert.ok(await worlds.evaluate(el => getComputedStyle(el).whiteSpace === 'nowrap'
      && el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1))
    await worlds.click()
    await page.waitForURL(origin + '/games/stardew')
    await page.locator('.game-world-rail-content[aria-label="星露谷服务器实例"]').waitFor()
    assert.deepEqual(errors, [], width + 'px layout')
    await page.close()
    console.log('Invite settings, layout and world navigation passed: ' + width)
  }
}
