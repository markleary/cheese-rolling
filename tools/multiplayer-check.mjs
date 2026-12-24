// Run against a dev/preview server, e.g. node tools/multiplayer-check.mjs http://127.0.0.1:5197/
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const address = process.argv[2] || 'http://127.0.0.1:5197/'
const folder = process.argv[3] || '.artifacts/multiplayer-check'
await mkdir(folder, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: process.env.METAL
    ? ['--use-angle=metal', '--ignore-gpu-blocklist']
    : ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 250))
  })
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  // Give each turn identical frame intervals so we can compare the cheese's
  // motion at the same instant. Leave the game, inputs and WebGL renderer live.
  await page.addInitScript(() => {
    const callbacks = new Map()
    let id = 0,
      now = 0
    window.requestAnimationFrame = (cb) => {
      callbacks.set(++id, cb)
      return id
    }
    window.cancelAnimationFrame = (id) => callbacks.delete(id)
    window.advance = (ms) => {
      const frame = Array.from(callbacks.values())
      callbacks.clear()
      now = ms ? now + ms : 0
      for (const cb of frame) cb(now)
    }
  })
  const tick = (ms) => page.evaluate((dt) => window.advance(dt), ms)
  const wait = async (seconds) => {
    for (let n = 0; n < Math.round(seconds * 8); n++) await tick(125)
  }
  const shot = (name) => page.screenshot({ path: folder + '/' + name + '.jpg', quality: 94 })
  const click = (id) => page.locator('#' + id).click()
  const screen = (name) => page.waitForSelector('body[data-screen=' + name + ']', { state: 'attached' })
  const text = async (selector) => (await page.locator(selector).textContent()).trim()
  const storage = () => page.evaluate(() => ({ ...localStorage }))
  const ready = async () => {
    await page.waitForSelector('body[data-ready=yes]', { state: 'attached', timeout: 45000 })
    await page.evaluate(() => document.fonts.ready)
    await screen('home')
    assert.ok(await page.evaluate(() => !!document.querySelector('#world').getContext('webgl2')))
  }
  const names = ['Sam Finch', 'Alex Hill']
  const inputs = page.locator('#lineup input')
  const lineup = () => inputs.evaluateAll((list) => list.map((input) => input.value))
  const invalid = async () => {
    await click('startMatch')
    assert.ok(await page.locator('#setup').isVisible(), 'invalid lineup must remain in setup')
    assert.ok(await text('#setupError'), 'explain invalid names')
  }
  const startTurn = async (button, name) => {
    await click(button)
    await screen('race')
    await tick(0)
    await wait(6.5)
    assert.ok(await page.locator('#turnName').isVisible())
    assert.equal(await text('#turnName'), name)
    assert.ok(Number(await text('#time')) > 0)
    const progress = await page.locator('#wheel-progress').evaluate((e) => parseFloat(e.style.left))
    assert.ok(progress > 0 && progress < 100, 'cheese is rolling')
    return progress
  }
  const finish = async (sprint, label) => {
    await page.keyboard.down('w')
    if (sprint) await page.keyboard.down('Shift')
    await wait(2)
    assert.ok(parseFloat(await text('#pace')) > 0, 'keyboard movement')
    await shot(label + '-race')
    await wait(16)
    await page.keyboard.up('w')
    if (sprint) await page.keyboard.up('Shift')
    assert.equal(await page.getAttribute('body', 'data-screen'), 'results', 'finish within 26 s')
    await shot(label + '-results')
    const time = parseFloat(await text('#raceTime'))
    assert.ok(time > 0 && time < 21)
    return time
  }
  const standings = () =>
    page
      .locator('#standings tbody tr')
      .evaluateAll((rows) =>
        rows.map((row) => [
          row.querySelector('.name').textContent.trim(),
          parseFloat(row.querySelector('.score').textContent),
        ]),
      )
  const replay = async (label) => {
    const scores = await standings()
    const time = await text('#raceTime')
    const saved = await storage()
    await click('watch')
    await screen('replay')
    await tick(0)
    await wait(6)
    assert.ok(await page.locator('#cinema').isVisible())
    await shot(label + '-replay')
    await page.keyboard.press('Escape')
    await screen('results')
    assert.deepEqual(await standings(), scores, 'replay must preserve rankings')
    assert.equal(await text('#raceTime'), time)
    assert.deepEqual(await storage(), saved, 'replay must not write scores')
  }

  await page.goto(address, { waitUntil: 'domcontentloaded' })
  await ready()
  const guestBest = await text('#record')
  await shot('home')
  await click('multiplayer')
  assert.deepEqual(await lineup(), ['', ''])
  await invalid()
  const mute = await page.getAttribute('#mute', 'aria-label')
  await inputs.first().focus()
  await page.keyboard.type(names[0])
  assert.equal(await inputs.first().inputValue(), names[0])
  assert.equal(await page.getAttribute('#mute', 'aria-label'), mute, 'M in a name must not mute the game')
  assert.equal(await page.evaluate(() => !!document.fullscreenElement), false, 'F must stay in the name')
  await inputs.last().fill('  ')
  await invalid()
  await inputs.last().fill('  sam   finch  ')
  await invalid()
  await shot('duplicate')
  await inputs.last().fill(names[1])
  await click('addPlayer')
  assert.equal(await inputs.count(), 3)
  await page.locator('#lineup .removePlayer').last().click()
  assert.deepEqual(await lineup(), names)
  await shot('setup')

  const course = await startTurn('startMatch', names[0])
  await wait(1.5)
  const slow = await finish(false, 'first')
  assert.deepEqual((await standings())[0], [names[0], slow])
  assert.equal(await text('#upNext'), names[1])
  await replay('first')
  assert.equal(await startTurn('again', names[1]), course, 'both turns share the cheese release')
  assert.ok((await text('#targetTime')).includes(slow.toFixed(2)), 'show the time to beat')
  const fast = await finish(true, 'second')
  assert.ok(fast < slow, 'sprinting player should beat the delayed runner')
  assert.deepEqual(await standings(), [
    [names[1], fast],
    [names[0], slow],
  ])
  await replay('final')

  await startTurn('again', names[0])
  assert.ok((await text('#targetTime')).includes(slow.toFixed(2)), 'rematch shows the first player’s best')
  await shot('rematch')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await ready()
  assert.equal(await text('#record'), guestBest, 'named turns must not alter the guest record')
  await click('multiplayer')
  assert.deepEqual(await lineup(), names, 'remember lineup across reload')
  const savedTimes = await page.locator('#lineup .entrant strong').allTextContents()
  assert.deepEqual(savedTimes.map(parseFloat), [slow, fast], 'setup shows the correct best beside each name')
  await shot('saved-lineup')
  await page.keyboard.press('Escape')
  await click('records')
  assert.ok(await page.locator('#profiles').isVisible())
  await shot('records')
  const bests = page.locator('#bests button')
  assert.equal(await bests.count(), 2)
  for (const [name, time] of [
    [names[0], slow],
    [names[1], fast],
  ]) {
    const record = bests.filter({ hasText: name })
    assert.ok((await record.textContent()).includes(time.toFixed(2)), 'remember best for ' + name)
  }
  await bests.filter({ hasText: names[0] }).click()
  assert.equal(await page.locator('#profiles').isVisible(), false)
  assert.equal(parseFloat(await text('#record')), slow, 'selecting a profile updates the solo best')
  await startTurn('start', names[0])
  const soloTime = await finish(true, 'solo')
  assert(soloTime < slow)
  await page.locator('#results [data-home]').click()
  assert.equal(parseFloat(await text('#record')), soloTime, 'solo improvements apply to the named runner')
  await click('multiplayer')
  assert.equal(parseFloat(await text('#lineup .entrant:first-child strong')), soloTime)
  await page.keyboard.press('Escape')
  await click('records')
  await page.locator('#soloName').fill(names[1])
  await click('useName')
  assert.equal(parseFloat(await text('#record')), fast)
  await click('records')
  await click('guest')
  assert.equal(await text('#record'), guestBest)
  assert.deepEqual(errors, [])
  console.log('PASS', address, { slow, fast })
} finally {
  await browser.close()
}
