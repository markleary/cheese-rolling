// Optional isolated rig/terrain check. Run with Playwright Chromium installed.
// Pass a path to capture a kit preview, e.g. node tools/racers-check.mjs kits.png.
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({
  server: { host: '127.0.0.1', port: 0 },
  plugins: [
    {
      name: 'kit-preview',
      configureServer(vite) {
        vite.middlewares.use('/kit-preview', async (_, res) => {
          const html = await vite.transformIndexHtml(
            '/kit-preview.html',
            `
          <!doctype html><body style="margin:0"><script type="module">
          import * as THREE from 'three'
          import { loadRacers } from '/src/racers.ts'
          import { Race } from '/src/simulation.ts'
          import { ground } from '/src/hill.ts'
          window.harness = { THREE, make: await loadRacers(), Race, ground }
          </script></body>`,
          )
          res.setHeader('content-type', 'text/html')
          res.end(html)
        })
      },
    },
  ],
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--enable-unsafe-swiftshader'],
  })
  const page = await browser.newPage({ viewport: { width: 1600, height: 860 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(server.resolvedUrls.local[0] + 'kit-preview')
  await page.waitForFunction(() => !!window.harness, undefined, { timeout: 15000 })
  const penetration = await page.evaluate(() => {
    const { THREE: T, make } = window.harness
    const scene = new T.Scene()
    scene.background = new T.Color(0x97abb4)
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    document.body.appendChild(renderer.domElement)
    renderer.setSize(1600, 860)
    const camera = new T.OrthographicCamera(-2.1, 2.1, 1.12875, -1.12875, 0.01, 50)
    camera.position.set(0, 0.95, 4)
    const light = new T.DirectionalLight(0xffedcc, 2.35)
    light.position.set(-1, 1.8, 1.5)
    scene.add(light, new T.HemisphereLight(0xe5faff, 0xffefdf, 1.85))
    const racers = Array.from({ length: 16 }, (_, i) => make(i))
    for (const [i, r] of racers.entries()) {
      scene.add(r.root)
      r.root.position.x = i - 1.5
      r.pose('idle', 1, 0, 0, 0.2)
    }
    renderer.render(scene, camera)
    if (renderer.info.render.calls > 6) throw Error('Unexpected visible runner draw count')
    // Check the actual skinned shoe vertices against planes at different grades.
    const runner = racers[0],
      mesh = runner.root.getObjectByName('Athlete')
    const { position, _part } = mesh.geometry.attributes
    const v = new T.Vector3()
    const shoes = []
    for (let i = 0; i < position.count; i++) if (_part.getX(i) === 2) shoes.push(i)
    let time = 2,
      worst = 0
    for (const grade of [0, 0.2, 0.4, 0.65, 0.85])
      for (const speed of [0, 1, 5, 10]) {
        time += 1
        for (let frame = 0; frame < 70; frame++) {
          runner.pose(speed ? 'run' : 'idle', (time += 1 / 60), speed, 0, grade)
          if (frame < 10) continue
          runner.root.updateMatrixWorld(true)
          let support = Infinity
          for (const i of shoes) {
            mesh.applyBoneTransform(i, v.fromBufferAttribute(position, i))
            support = Math.min(support, v.y + grade * v.z)
          }
          if (!Number.isFinite(support) || support < -0.03 || support > 0.14) {
            throw Error(
              'Sole contact out of range at grade ' + grade + ', speed ' + speed + ', height ' + support,
            )
          }
          worst = Math.max(worst, -support)
        }
      }
    // The same rigid wheel should stay in both hands for every build.
    const wheel = new T.Group()
    for (const racer of racers) {
      const bones = racer.root.getObjectByName('Athlete').skeleton.bones
      const grip = []
      for (let frame = 0; frame <= 5 * 30; frame++) {
        racer.celebrate(wheel, frame / 30)
        for (const i of [10, 16]) {
          const point = wheel.worldToLocal(bones[i].getWorldPosition(v))
          if (!frame) grip[i] = point.clone()
          if (!(point.distanceTo(grip[i]) < 0.002)) throw Error('Wrist lost the wheel at frame ' + frame)
        }
        if (frame >= 36 && wheel.position.y < bones[4].getWorldPosition(v).y + 0.24)
          throw Error('Winner did not lift the wheel clear of the head')
      }
    }
    return worst
  })
  const recoveryDepth = await page.evaluate(async () => {
    const { THREE: T, make, Race, ground } = window.harness
    const race = await Race.create(4)
    const rigs = race.runners.map(({ index }) => {
      const { root, pose } = make(index)
      const group = new T.Group()
      root.position.y = -0.9
      group.add(root)
      return { group, pose, mesh: root.getObjectByName('Athlete') }
    })
    const input = { forward: 1, sprint: true, steer: 0, jump: false }
    const falls = new Set(),
      recoveries = new Set()
    const v = new T.Vector3()
    let depth = 0
    try {
      while (race.time < 15) {
        race.step(input)
        race.step(input)
        for (const r of race.runners) {
          const { group, pose, mesh } = rigs[r.index]
          const { x, z } = r.pos
          const grade = ground(x, -z - 0.5) - ground(x, -z + 0.5)
          group.position.copy(r.pos)
          group.quaternion.copy(r.rot)
          pose(r.mode, race.time + 4, r.speed, r.turn, grade, r.fallPose, r.stridePhase)
          if (!r.fallPose) continue
          group.updateMatrixWorld(true)
          const bones = mesh.skeleton.bones
          if (!r.fallPose.recovery) {
            falls.add(r.index)
            if (bones.some((b, j) => !b.quaternion.equals(r.fallPose.local[j])))
              throw Error('Tumbling skeleton diverged from Rapier')
            if (v.setFromMatrixPosition(bones[0].matrixWorld).distanceTo(r.pos) > 0.0001)
              throw Error('Tumbling pelvis drifted away from body')
          } else {
            recoveries.add(r.index)
            const positions = mesh.geometry.attributes.position
            // Sample the skin as well as bone pivots to catch a shoe or
            // palm cutting through the hillside while getting back up.
            for (let i = 0; i < positions.count; i += 11) {
              mesh.applyBoneTransform(i, v.fromBufferAttribute(positions, i))
              v.applyMatrix4(mesh.matrixWorld)
              depth = Math.max(depth, ground(v.x, -v.z) - v.y)
            }
          }
        }
      }
    } finally {
      race.dispose()
    }
    if (!falls.has(0) || !recoveries.has(0) || falls.size < 2 || recoveries.size < 2)
      throw Error('Expected player and AI tumbles and recovery')
    if (!(depth < 0.065)) throw Error('Recovery clipped through terrain by ' + depth + ' m')
    return depth
  })
  console.log(
    'Rapier pose sync passed. Peak sampled recovery penetration was ' +
      (100 * recoveryDepth).toFixed(1) +
      ' cm.',
  )
  if (errors.length) throw Error(errors.join('\n'))
  if (process.argv[2]) await page.screenshot({ path: process.argv[2] })
  console.log(
    'Runner rig passed. Largest shoe penetration on test planes was ' +
      (penetration * 100).toFixed(1) +
      ' cm.',
  )
} finally {
  await browser?.close()
  await server.close()
}
