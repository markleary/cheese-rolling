import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const folder = process.argv[3] || '.artifacts/playtest'
const address = process.argv[2] || 'http://127.0.0.1:5197/'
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
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e)
  })
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console.log(m.text().slice(0, 500))
  })
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  // Virtual frame clock permits consistent screenshots on both hardware and
  // software WebGL, with the real input events, renderer and simulation.
  await page.addInitScript(() => {
    const pad = {
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
    window.pad = pad
    let id = 0,
      now = 0
    const callbacks = new Map()
    window.requestAnimationFrame = (cb) => {
      callbacks.set(++id, cb)
      return id
    }
    window.cancelAnimationFrame = (id) => callbacks.delete(id)
    window.advance = (dt) => {
      const cbs = Array.from(callbacks.values())
      callbacks.clear()
      if (!dt) now = performance.now()
      now += dt
      for (const cb of cbs) cb(now)
    }
  })
  const shot = async (name) => {
    console.log(
      name,
      await page.evaluate(() => [
        document.body.dataset.screen,
        document.querySelector('#time').textContent,
        document.querySelector('#pace').textContent,
      ]),
    )
    await page.screenshot({ path: folder + '/' + name + '.jpg', quality: 94, timeout: 15000 })
  }
  const tick = (ms) => page.evaluate((ms) => window.advance(ms), ms)
  const wait = async (seconds) => {
    for (let i = 0; i < Math.round(seconds * 8); i++) await tick(125)
  }
  const crossLine = async () => {
    for (let frame = 0; frame < 25 * 8; frame++) {
      await tick(125)
      if ((await page.getAttribute('body', 'data-screen')) !== 'race') break
    }
    assert.equal(await page.getAttribute('body', 'data-screen'), 'celebration')
    assert.equal(await page.locator('#hud').isVisible(), false)
    assert.match(await page.locator('#champion').textContent(), /^#\d+/)
    assert.ok(await page.locator('#skipCelebration').isVisible())
  }
  const click = (id) => page.evaluate((id) => document.getElementById(id).click(), id)
  await page.goto(address, { waitUntil: 'domcontentloaded', timeout: 40000 })
  await page.waitForSelector('[data-ready=yes]', { state: 'attached', timeout: 45000 })
  await page.evaluate(() => document.fonts.ready)
  console.log(
    await page.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2')
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    }),
  )
  await shot('home')
  await click('controls')
  await shot('controls')
  await page.keyboard.press('Escape')
  await click('start')
  await page.waitForSelector('[data-screen=race]', { state: 'attached' })
  await tick(0)
  await shot('release')
  await page.keyboard.down('w')
  await page.keyboard.down('Shift')
  await wait(1.25)
  await shot('chant')
  await wait(2.625)
  await shot('steady')
  await wait(2)
  await shot('start')
  await wait(1.75)
  await shot('running')
  await page.keyboard.press('Escape')
  await shot('pause')
  const frozen = await page.locator('#time').textContent()
  await tick(125)
  assert.equal(frozen, await page.locator('#time').textContent())
  await click('resume')
  await tick(0)
  await page.keyboard.down('w')
  await page.keyboard.down('Shift')
  await wait(2.75)
  await shot('slope')
  await page.keyboard.up('Shift')
  await page.keyboard.down('Space')
  await wait(0.5)
  await shot('jump')
  await page.keyboard.up('Space')
  await page.keyboard.press('c')
  await wait(2.5)
  await shot('wide')
  await page.keyboard.down('Shift')
  await wait(2.5)
  await shot('bottom')
  await crossLine()
  await wait(1.5)
  await shot('winner')
  await page.keyboard.press('Escape')
  await shot('finish')
  assert.equal(await page.getAttribute('body', 'data-screen'), 'results')
  await click('watch')
  await page.waitForSelector('[data-screen=replay]', { state: 'attached' })
  await tick(0)
  await wait(2.5)
  await shot('wheel')
  await wait(5)
  await shot('replay')
  await page.keyboard.press('Escape')
  assert.equal(await page.getAttribute('body', 'data-screen'), 'results')

  const checkCelebration = async (seed, champion, seconds) => {
    await page.evaluate((seed) => {
      const random = crypto.getRandomValues
      crypto.getRandomValues = function (values) {
        if (!(values instanceof Uint32Array && values.length === 1)) return random.call(this, values)
        crypto.getRandomValues = random
        values[0] = seed
        return values
      }
    }, seed)
    await click('again')
    await page.waitForSelector('[data-screen=race]', { state: 'attached' })
    await tick(0)
    await page.keyboard.down('w')
    await page.keyboard.down('Shift')
    await crossLine()
    await page.keyboard.up('Shift')
    await page.keyboard.up('w')
    assert.equal(await page.locator('#champion').textContent(), champion)
    await wait(seconds - 0.125)
    assert.equal(await page.getAttribute('body', 'data-screen'), 'celebration')
    await shot('winner-' + seed)
    await tick(125)
    assert.equal(await page.getAttribute('body', 'data-screen'), 'results')
  }
  await checkCelebration(13, '#27 · You', 5)
  // Replay the AI win where the old tumble camera passed through a runner.
  await checkCelebration(19, '#38', 3)
  const finish = await page.locator('#raceTime').textContent()
  await click('watch')
  await page.waitForSelector('[data-screen=replay]', { state: 'attached' })
  await tick(0)
  await wait(7.5)
  // The flash was four nearly black frames at 7.85 seconds of playback.
  // Read the WebGL canvas immediately after each frame, before compositing.
  const darkest = await page.evaluate(() => {
    const canvas = document.querySelector('#world')
    const sample = document.createElement('canvas')
    sample.width = 64
    sample.height = 36
    const ctx = sample.getContext('2d', { willReadFrequently: true })
    let min = 255
    for (let frame = 0; frame < 36; frame++) {
      window.advance(1000 / 60)
      ctx.drawImage(canvas, 0, 0, 64, 36)
      const pixels = ctx.getImageData(0, 0, 64, 36).data
      let sum = 0
      for (let i = 0; i < pixels.length; i += 4) sum += pixels[i] + pixels[i + 1] + pixels[i + 2]
      min = Math.min(min, sum / (64 * 36 * 3))
    }
    return min
  })
  assert(darkest > 55, 'replay camera obscured by a near-black frame')
  await shot('replay-tumble')
  await wait(10)
  assert.equal(await page.getAttribute('body', 'data-screen'), 'results')
  assert.equal(await page.locator('#raceTime').textContent(), finish)

  await click('again')
  await page.waitForSelector('[data-screen=race]', { state: 'attached' })
  const pad = async (n, value) =>
    page.evaluate(
      ([n, value]) => {
        window.pad.buttons[n].pressed = value
      },
      [n, value],
    )
  await tick(0)
  await page.evaluate(() => {
    window.pad.axes[1] = -1
  })
  await wait(6.875)
  await pad(9, true)
  await tick(40)
  assert.equal(await page.locator('#heading').innerText(), 'PAUSED')
  await pad(9, false)
  await tick(40)
  await pad(0, true)
  await tick(40)
  await tick(0)
  await wait(0.25)
  const stamina = () => page.locator('#stamina').evaluate((el) => el.style.transform)
  assert.equal(await stamina(), 'scaleX(1)', 'accepting Resume should not consume a jump')
  await pad(0, false)
  await tick(40)
  await pad(0, true)
  await wait(0.25)
  assert.notEqual(await stamina(), 'scaleX(1)', 'new A press should jump')
  // A fresh controller-only group can start with editable default names.
  await pad(0, false)
  await page.evaluate(() => {
    window.pad.axes[1] = 0
  })
  await tick(40)
  const press = async (button) => {
    await pad(button, true)
    await tick(40)
    await pad(button, false)
    await tick(40)
  }
  await press(9)
  await page.locator('#paused [data-home]').click({ force: true })
  await press(13)
  await press(13)
  assert.equal(await page.evaluate(() => document.activeElement.id), 'multiplayer')
  await press(0)
  assert.deepEqual(await page.locator('#lineup input').evaluateAll((fields) => fields.map((f) => f.value)), [
    'Player 1',
    'Player 2',
  ])
  await press(0)
  await page.waitForSelector('[data-screen=race]', { state: 'attached' })
  assert.equal(await page.locator('#turnName').textContent(), 'Player 1')
  assert.deepEqual(errors, [])
  console.log('PASS', address)
} finally {
  await browser.close()
}
