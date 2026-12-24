import * as T from 'three'
import { introSeconds } from './audio'
import { ground, FINISH, width, smooth } from './hill'
import { loadRacers } from './racers'
import { turf, blades, sequence } from './terrain'
import { paint, scenery } from './scenery'
import { type Race, radius, halfDepth } from './simulation'
import type { RunnerPose } from './ghost'
import type { ReplayShot } from './replay'

const V = T.Vector3
const rand = sequence(817)
function doubleGloucester() {
  const wheel = new T.Group()
  const tex = paint(512, 512, (c) => {
    c.fillStyle = '#ed9927'
    c.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 29050; i++) {
      const size = i < 3000 ? rand() * 22 : rand() * 3.4
      c.fillStyle = rand() > 0.43 ? 'rgba(126,42,7,.075)' : 'rgba(255,232,160,.17)'
      c.beginPath()
      c.arc(rand() * 512, rand() * 512, size, 0, Math.PI * 2)
      c.fill()
    }
    for (let i = 0; i < 512; i += 3) {
      c.fillStyle = 'rgba(84,34,0,.085)'
      c.fillRect(i, 0, 1, 512)
      c.fillRect(0, i, 512, 1)
    }
  })
  wheel.scale.set(halfDepth / 0.06, radius / 0.18, radius / 0.18)
  const body = new T.Mesh(
    new T.LatheGeometry(
      [
        [0, -0.06],
        [0.164, -0.06],
        [0.176, -0.056],
        [0.18, -0.048],
        [0.18, 0.048],
        [0.176, 0.056],
        [0.164, 0.06],
        [0, 0.06],
      ].map((a) => new T.Vector2(...a)),
      64,
    ),
    new T.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 0.0008, roughness: 0.59 }),
  )
  body.rotation.z = -Math.PI / 2
  wheel.add(body)
  for (let j = 0; j < 2; j++) {
    const strip = new T.MeshStandardMaterial({ color: j === 0 ? 0x26375f : 0xc81e18, roughness: 0.58 })
    const frame = new T.Group()
    frame.rotation.x = j * Math.PI * 0.5
    for (const side of [-1, 1]) {
      const face = new T.Mesh(new T.BoxGeometry(0.002, 0.358, 0.013), strip)
      const edge = new T.Mesh(new T.BoxGeometry(0.12, 0.002, 0.013), strip)
      face.position.x = side * (0.0605 + j * 0.001)
      edge.position.y = side * 0.18
      frame.add(face, edge)
    }
    wheel.add(frame)
  }
  wheel.traverse((m) => {
    m.castShadow = true
    m.receiveShadow = true
  })
  return wheel
}
function looseEarth(scene: T.Scene) {
  const count = 140,
    pool = new T.InstancedMesh(new T.IcosahedronGeometry(1), new T.MeshLambertMaterial(), count)
  const bits = Array.from({ length: count }, () => ({ pos: new V(), v: new V(), life: 0, scale: 0 }))
  const o = new T.Object3D()
  let cursor = 0
  pool.frustumCulled = false
  for (let i = 0; i < count; i++) pool.setColorAt(i, new T.Color(rand() < 0.62 ? 0x5c452d : 0x849533))
  scene.add(pool)
  function update(race: Race, dt: number, reset: boolean) {
    pool.visible = true
    for (const r of race.runners) {
      if (r.mode !== 'fall' && r.mode !== 'run') continue
      if (r.airTime > 0.06 || r.speed < 2 || rand() > dt * (r.mode === 'fall' ? 30 : 4)) continue
      const b = bits[cursor++ % count]
      const { x, z } = r.fallPose?.contact ?? r.pos
      b.pos.set(x + rand() * 0.4 - 0.2, ground(x, -z) + 0.07, z)
      b.v.set((rand() - 0.5) * 2.3, rand() * 2.25, rand() * 1.85)
      b.life = 0.36 + rand() * 0.28
      b.scale = 0.009 + rand() * 0.023
    }
    let active = 0
    for (const b of bits) {
      if (reset) b.life = 0
      b.life -= dt
      if (b.life <= 0) continue
      b.v.y -= 9.81 * dt
      b.pos.addScaledVector(b.v, dt)
      o.position.copy(b.pos)
      o.rotation.set(b.life * 17, 0, b.life * 5)
      o.scale.set(b.scale * 0.58, b.scale * 1.32, b.scale).multiplyScalar(Math.min(b.life * 5, 1))
      o.updateMatrix()
      pool.setMatrixAt(active++, o.matrix)
    }
    pool.count = active
    pool.instanceMatrix.needsUpdate = true
  }
  return { update, pool }
}

// Shoot the moving spectators out of focus behind the winner. Rendering the
// hill at a lower resolution also softens the distant fence and foliage.
function prizeCamera(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera) {
  const background = new T.WebGLRenderTarget(1, 1, { colorSpace: T.SRGBColorSpace })
  const screen = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: { image: { value: background.texture } },
      vertexShader: `
      varying vec2 tex;
      void main() {
        tex = uv;
        gl_Position = vec4(position.xy, 1., 1.);
      }`,
      fragmentShader: `
      varying vec2 tex;
      uniform sampler2D image;
      void main() {
        vec2 stepUV = 1.35 / vec2(textureSize(image, 0));
        vec3 col = texture2D(image, tex).rgb * .2;
        for (int i = 0; i < 8; ++i) {
          float a = float(i) * .785398;
          col += texture2D(image, tex + stepUV * vec2(cos(a),sin(a))).rgb * .1;
        }
        vec2 p = tex - .5;
        gl_FragColor = vec4(col * (.95 - .95 * dot(p,p)), 1.);
        #include <colorspace_fragment>
      }`,
      depthWrite: false,
    }),
  )
  screen.frustumCulled = false
  screen.layers.set(1)
  scene.add(screen)
  scene.traverse((o) => {
    if (o instanceof T.Light || o instanceof T.SkinnedMesh) o.layers.enable(1)
  })
  return (runner: T.Group, wheel: T.Group) => {
    background.setSize(Math.round(360 * camera.aspect), 360)
    runner.visible = wheel.visible = false
    renderer.setRenderTarget(background)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    runner.visible = wheel.visible = true
    camera.layers.set(1)
    renderer.render(scene, camera)
    camera.layers.set(0)
  }
}
export async function createView(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(55, 1, 0.065, 420)
  const sun = new T.DirectionalLight(0xfff0d0, 2.62)
  scene.fog = new T.FogExp2(0xd6e3e5, 0.0054)
  scene.add(new T.HemisphereLight(0xd6ebff, 0xbcaa85, 1.61), sun, sun.target)
  sun.castShadow = renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 92 })
  sun.shadow.normalBias = 0.017
  sun.shadow.bias = -0.00015
  sun.shadow.radius = 2
  const loader = new T.TextureLoader()
  const [racer, assets] = await Promise.all([
    loadRacers(),
    Promise.all(
      ['sky', 'sward', 'normal', 'mud', 'beech', 'fans', 'vale'].map(async (name) => {
        const map = await loader.loadAsync(import.meta.env.BASE_URL + 'land/' + name + '.webp')
        if (name !== 'normal') map.colorSpace = T.SRGBColorSpace
        return map
      }),
    ),
  ])
  const [sky, sward, normal, mud, tree, fans, vale] = assets
  sky.mapping = T.EquirectangularReflectionMapping
  scene.background = sky
  scene.backgroundRotation.y = 1.86
  scene.environment = sky
  scene.environmentIntensity = 0.25
  // Keep the lowlands below the horizon. The distant panorama stays fixed
  // behind the 3D ridge so trees and cottage roofs move in parallax.
  const horizon = new T.MeshBasicMaterial({ map: vale, transparent: true, fog: false, depthWrite: false })
  horizon.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      #include <map_fragment>
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72,.81,.9),.16);
      diffuseColor.a*=(1.-smoothstep(.83,1.,vMapUv.y))*smoothstep(.0,.07,min(vMapUv.x,1.-vMapUv.x));
    `,
    )
  }
  const fields = new T.Mesh(new T.PlaneGeometry(573, 212), horizon)
  fields.position.set(0, -54, -244)
  fields.renderOrder = -5
  scene.add(fields)
  turf(scene, sward, normal, mud)
  const breeze = blades(scene)
  const wave = scenery(scene, tree, fans)
  const bits = looseEarth(scene)
  const cheese = doubleGloucester()
  const shadowMap = paint(128, 128, (c) => {
    const s = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    s.addColorStop(0, 'rgba(0,0,0,.85)')
    s.addColorStop(0.45, 'rgba(0,0,0,.46)')
    s.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = s
    c.fillRect(0, 0, 128, 128)
  })
  const shadows = Array.from({ length: 17 }, (_, i) => {
    const size = i === 16 ? 0.55 : 1.5
    const s = new T.Mesh(
      new T.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false }),
    )
    scene.add(s)
    return s
  })
  function athlete(i: number, ghost = false) {
    const { root, pose, material, joy, celebrate, bib } = racer(i, ghost)
    root.position.y = -0.9
    const group = new T.Group()
    group.add(root)
    scene.add(group)
    function update(r: RunnerPose, time: number, y: number, grade: number) {
      group.visible = true
      joy.value = 0
      group.position.copy(r.pos)
      group.quaternion.copy(r.rot)
      if (!r.airTime && r.mode !== 'fall' && r.mode !== 'jump') group.position.y = y + 0.902
      pose(r.mode, time + 4, r.speed, r.turn, grade, r.fallPose, r.stridePhase)
    }
    return { group, material, update, celebrate, bib }
  }
  const people = Array.from({ length: 16 }, (_, i) => athlete(i))
  const ghost = athlete(0, true)
  scene.add(cheese)
  cheese.traverse((o) => o.layers.enable(1))
  const portrait = prizeCamera(renderer, scene, camera)
  let low = false,
    shake = true,
    lastMode: string | ReplayShot = '',
    fallFocus = 0,
    shoulder = 0
  function resize() {
    renderer.setPixelRatio(low ? Math.min(0.86, devicePixelRatio) : Math.min(1.5, devicePixelRatio))
    renderer.setSize(innerWidth, innerHeight, false)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
  }
  resize()
  window.addEventListener('resize', resize)
  function configure(performanceMode: boolean, motion: boolean) {
    low = performanceMode
    shake = motion
    renderer.shadowMap.enabled = !low
    resize()
  }
  const up = new V(0, 1, 0),
    target = new V(),
    point = new V(),
    goal = new V()
  const marker = new V()
  function project(p: RunnerPose['pos'], above: number) {
    marker.copy(p)
    marker.y += above
    marker.project(camera)
    return {
      x: (marker.x + 1) * 50,
      y: (1 - marker.y) * 50,
      on: marker.z < 1 && marker.z > 0 && Math.abs(marker.x) < 0.97 && Math.abs(marker.y) < 0.89,
    }
  }
  function frame(
    race: Race,
    t: number,
    dt: number,
    angle: 'chase' | 'wide' | ReplayShot,
    cut = false,
    leader?: RunnerPose,
  ) {
    const player = race.runners[0],
      pos = player.pos,
      d = -pos.z,
      che = race.cheese
    const shot = typeof angle === 'object' ? angle : undefined
    let mode: string | ReplayShot = angle
    cheese.position.copy(che.pos)
    cheese.quaternion.copy(che.rot)
    for (let i = 0; i < 17; i++) {
      const r = race.runners[i],
        p = i === 16 ? che.pos : r.pos
      const x = p.x,
        y = ground(x, -p.z),
        grade = ground(x, -p.z - 0.5) - ground(x, -p.z + 0.5)
      if (i < 16) people[i].update(r, t, y, grade)
      const shadow = shadows[i]
      shadow.visible = true
      shadow.position.set(x, y + 0.047, p.z)
      shadow.quaternion.setFromUnitVectors(
        up,
        new V(ground(x - 0.5, -p.z) - ground(x + 0.5, -p.z), 1, -grade).normalize(),
      )
      shadow.material.opacity = 0.66 * smooth(2, 0, p.y - y - (i === 16 ? radius : 0.89))
    }
    ghost.group.visible = !!leader
    if (leader) {
      const { x, z } = leader.pos
      ghost.update(leader, t, ground(x, -z), ground(x, -z - 0.5) - ground(x, -z + 0.5))
      // Ease in as the paths separate. Keep the space between the chase
      // camera and the player clear when they pass the ghost.
      const beside = smooth(0.2, 0.95, Math.abs(x - pos.x))
      const ahead = smooth(0.15, 1, pos.z - z)
      ghost.material.opacity = Math.max(beside, ahead) * smooth(3, 1, z - pos.z)
      ghost.group.visible = ghost.material.opacity > 0
    }
    const wide = angle === 'wide'
    // Follow a low, sliding runner without orbiting with every roll.
    const falling = player.fallPose ? 1 - player.fallPose.recovery : 0
    fallFocus += (falling - fallFocus) * (cut ? 1 : 1 - Math.exp(-dt * 8))
    const back = wide ? 6.55 : 3.92 - 1.12 * fallFocus
    const anchor = ground(pos.x, d) + 1.01
    const jump = Math.max(0, pos.y - anchor)
    const road = ground(pos.x, d - back)
    const speed = smooth(3, 11, player.speed)
    let fov = wide ? 62 : 53 + speed * 5 - 4 * fallFocus
    const behind = pos.x - player.turn * 0.5
    const brow = smooth(9, -1, d)
    point.set(behind + 0.48 * brow, road + (wide ? 3.48 : 2.18) + jump * 0.46 + 0.74 * brow, pos.z + back)
    // On the same line, look past the player's shoulder to keep the ghost
    // visible over the brow. Ease the camera back as their paths diverge.
    const aligned = leader
      ? smooth(0, 2.5, pos.z - leader.pos.z) * smooth(1.6, 0.35, Math.abs(pos.x - leader.pos.x))
      : 0
    shoulder += (aligned - shoulder) * (cut ? 1 : 1 - Math.exp(-dt * 4))
    point.x += shoulder * (wide ? 1.1 : 0.85)
    point.y += shoulder * 0.4
    // Blend the road ahead with the actual subject position so the summit,
    // changing gradient and a hard landing never swallow the player.
    goal.set(pos.x + player.turn * 0.65, anchor + 0.78 - 0.53 * brow + jump * 0.54, pos.z - 0.69)
    if (!wide) {
      point.y += 0.44 * fallFocus
      goal.y -= 0.91 * fallFocus
    }
    if (t < -1.21) {
      mode = 'intro'
      const f = smooth(-introSeconds, -1.2, t)
      point.set(che.pos.x + 0.84 - 0.35 * f, che.pos.y + 0.35, che.pos.z - 1.18 + 0.31 * f)
      goal.set(che.pos.x - 0.045, che.pos.y + 0.255, che.pos.z + 0.16)
      fov = 61
    }
    // Replay cameras look over the pack. At head height an athlete passing
    // through the lens can cover the entire frame for a fraction of a second.
    if (shot) {
      if (shot.kind === 'tumble') {
        const x = pos.x + shot.side * 4.15
        point.set(x, ground(x, d - 0.6) + 3.3, pos.z + 0.6)
        goal.set(pos.x, anchor - 0.28 + 0.32 * jump, pos.z - 0.12)
        fov = 40
      } else if (shot.kind === 'wheel') {
        point.set(che.pos.x + 0.92, ground(che.pos.x, -che.pos.z - 1) + 0.84, che.pos.z + 0.93)
        goal.set(che.pos.x, che.pos.y + 0.1, che.pos.z)
      } else if (shot.kind === 'sideline') {
        const sidex = shot.side * (width(shot.mark) - 0.72)
        point.set(sidex, ground(sidex, shot.mark) + 3.85, -shot.mark)
        goal.set(pos.x, pos.y, pos.z)
        fov = 43
      } else if (shot.kind === 'tape') {
        point.set(-5.2, ground(-5.2, FINISH + 5) + 2.8, -FINISH - 5)
        goal.set(pos.x, pos.y, pos.z)
        fov = 45
      }
    }
    const snap = cut || mode !== lastMode
    lastMode = mode
    camera.position.lerp(point, snap ? 1 : 1 - Math.exp(-dt * 13))
    target.lerp(goal, snap ? 1 : 1 - Math.exp(-dt * 15))
    camera.position.y = Math.max(camera.position.y, ground(camera.position.x, -camera.position.z) + 0.37)
    camera.fov = fov
    camera.updateProjectionMatrix()
    camera.lookAt(target)
    if (shake && !shot && t > 0)
      camera.rotateZ(-player.turn * 0.036 + player.impact * 0.016 * Math.sin(t * 54))
    const focus = shot?.kind === 'wheel' ? che.pos : pos
    sun.target.position.copy(focus)
    sun.position.copy(focus).add(new V(22, 33, -13))
    wave(t)
    breeze(camera, t, low)
    bits.update(race, dt, cut)
    renderer.render(scene, camera)
    const wheel = project(che.pos, 0.43)
    const pin =
      ghost.group.visible && ghost.material.opacity > 0.45
        ? project(ghost.group.position, leader?.mode === 'fall' ? 1.02 : 1.18)
        : undefined
    return { ...wheel, ghost: pin?.on ? pin : undefined }
  }
  function celebrate(index: number, seconds: number, finish: number) {
    const winner = people[index]
    const x = -4.35,
      d = FINISH + 4,
      y = ground(x, d)
    const facing = 1.94
    if (seconds === 0) {
      for (const p of people) p.group.visible = p === winner
      for (const shadow of shadows) shadow.visible = false
      ghost.group.visible = false
      bits.pool.visible = false
    }
    winner.group.position.set(x, y + 0.9, -d)
    winner.group.rotation.set(0, facing - Math.PI, 0)
    winner.celebrate(cheese, seconds)

    const track = shake ? smooth(0, 3, seconds) : 0.5
    const angle = facing + 0.29 - 0.46 * track
    const distance = 3.34 - 0.64 * track
    camera.position.set(x + Math.sin(angle) * distance, y + 1.19, -d + Math.cos(angle) * distance)
    camera.fov = 32
    camera.updateProjectionMatrix()
    camera.lookAt(x, y + 1.28 + 0.19 * smooth(0.23, 1.38, seconds), -d)
    sun.target.position.copy(winner.group.position)
    sun.position.copy(sun.target.position).add(new V(22, 33, -13))
    wave(finish + seconds, seconds)
    breeze(camera, finish + seconds, low)
    portrait(winner.group, cheese)
  }
  return {
    frame,
    configure,
    celebrate,
    bib: (index: number) => people[index].bib,
    stats: () => renderer.info.render,
  }
}
