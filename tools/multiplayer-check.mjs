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
  const names = ['Sam Finch', 'Alex Hill', 'Jo Reed']
  const inputs = page.locator('#lineup input')
  const lineup = () => inputs.evaluateAll((list) => list.map((input) => input.value))
  const invalid = async () => {
    await click('startMatch')
    assert.ok(await page.locator('#setup').isVisible(), 'invalid lineup must remain in setup')
    assert.ok(await text('#setupError'), 'explain invalid names')
  }
  const ghost = async (leader, expectedGap) => {
    assert.equal(await page.locator('#ghostInfo').isVisible(), !!leader, 'show only a live match leader')
    if (!leader) return
    assert.equal(await text('#ghostName'), leader)
    const gap = await text('#ghostGap')
    if (expectedGap) assert.match(gap, expectedGap)
    if (/ahead|behind/i.test(gap)) assert.match(gap, /\d+(?:\.\d+)?\s*m\b/i, 'gap in metres')
    return gap
  }
  const startTurn = async (button, name, leader) => {
    await click(button)
    // Retry keeps the race screen active while the new heat loads.
    await page.waitForSelector('#modal', { state: 'hidden' })
    await screen('race')
    await tick(0)
    await wait(4)
    await ghost(leader)
    if (button === 'again' && leader === names[0]) await shot('ghost-countdown')
    await wait(2.5)
    assert.ok(await page.locator('#turnName').isVisible())
    assert.equal(await text('#turnName'), name)
    assert.ok(Number(await text('#time')) > 0)
    await ghost(leader, /level/i)
    const progress = await page.locator('#wheel-progress').evaluate((e) => parseFloat(e.style.left))
    assert.ok(progress > 0 && progress < 100, 'cheese is rolling')
    return progress
  }
  const finish = async (sprint, label, leader, leaderTime) => {
    await page.keyboard.down('w')
    if (sprint) await page.keyboard.down('Shift')
    await wait(2)
    assert.ok(parseFloat(await text('#pace')) > 0, 'keyboard movement')
    await ghost(leader, sprint ? /ahead/i : /behind/i)
    await shot(label + '-race')
    if (leaderTime !== undefined) {
      await wait(leaderTime + 0.25 - Number(await text('#time')))
      await ghost(leader, /finished/i)
      await shot('ghost-finished')
    }
    for (let i = 0; i < 21 * 8 && (await page.getAttribute('body', 'data-screen')) === 'race'; i++)
      await tick(125)
    await page.keyboard.up('w')
    if (sprint) await page.keyboard.up('Shift')
    assert.equal(await page.getAttribute('body', 'data-screen'), 'celebration')
    const atLine = await storage()
    await wait(1.375)
    await shot(label + '-winner')
    await click('skipCelebration')
    assert.equal(await page.getAttribute('body', 'data-screen'), 'results')
    assert.deepEqual(await storage(), atLine, 'skipping the celebration must not change times')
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
    await ghost()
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
  assert.deepEqual(await lineup(), names.slice(0, 2))
  await click('addPlayer')
  await inputs.last().fill(names[2])
  assert.deepEqual(await lineup(), names)
  await shot('setup')

  const course = await startTurn('startMatch', names[0])
  await wait(1.5)
  const slow = await finish(false, 'first')
  assert.deepEqual((await standings())[0], [names[0], slow])
  assert.equal(await text('#upNext'), names[1])
  await replay('first')
  assert.equal(await startTurn('again', names[1], names[0]), course, 'same cheese release on turn two')
  assert.ok((await text('#targetTime')).includes(slow.toFixed(2)), 'show the time to beat')
  const fast = await finish(true, 'second', names[0])
  assert.ok(fast < slow, 'sprinting player should beat the delayed runner')
  assert.deepEqual((await standings()).slice(0, 2), [
    [names[1], fast],
    [names[0], slow],
  ])
  assert.equal(await text('#upNext'), names[2])
  await replay('second')

  // Alex overtook Sam. Jo must chase Alex's run, including after a retry.
  assert.equal(await startTurn('again', names[2], names[1]), course)
  assert.ok((await text('#targetTime')).includes(fast.toFixed(2)))
  await wait(0.75)
  assert.ok(await page.locator('#ghostMarker').isVisible(), 'locate the ghost in the field')
  assert.ok(await page.locator('#ghost-progress').isVisible(), 'mark the ghost on the course')
  await shot('ghost-chase')
  await wait(1.25)
  const behind = await ghost(names[1], /behind/i)
  await shot('ghost-behind')
  await page.keyboard.press('Escape')
  await page.waitForSelector('#paused', { state: 'visible' })
  assert.equal(await startTurn('retry', names[2], names[1]), course)
  await wait(2)
  assert.equal(await ghost(names[1], /behind/i), behind, 'retry must restart the same ghost')
  const third = await finish(false, 'third', names[1], fast)
  assert.ok(third > slow, 'the longest delay should put Jo last')
  assert.deepEqual(await standings(), [
    [names[1], fast],
    [names[0], slow],
    [names[2], third],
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
  assert.deepEqual(
    savedTimes.map(parseFloat),
    [slow, fast, third],
    'setup shows the correct best beside each name',
  )
  await shot('saved-lineup')
  await page.keyboard.press('Escape')
  await click('records')
  assert.ok(await page.locator('#profiles').isVisible())
  await shot('records')
  const bests = page.locator('#bests button')
  assert.equal(await bests.count(), names.length)
  for (const [name, time] of [
    [names[0], slow],
    [names[1], fast],
    [names[2], third],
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
  console.log('PASS', address, { slow, fast, third })
} finally {
  await browser.close()
}
