import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { Mode } from './simulation'

type Kit = [number, number, number, number, number, number, number, number]
// Bib, jersey, piping, shorts, hair mesh, hair tint, complexion, build.
const kits: Kit[] = [
  [27, 0xf53719, 0xffecd1, 0x1b2330, 0, 0xead2c4, 0xffe0cb, 1],
  [14, 0x1d62bb, 0xf5f7fe, 0x121b30, 1, 0xc6a98e, 0xeecfb8, 0.95],
  [31, 0xeab934, 0x222d38, 0x293342, 3, 0x99734b, 0x9d6142, 1.09],
  [55, 0x036659, 0xf7df96, 0xdeddda, 2, 0x715950, 0x874d37, 1.04],
  [8, 0xebebdf, 0x193769, 0x224173, 0, 0xffc380, 0xe8c9b9, 1.18],
  [18, 0xa33872, 0xf1ac81, 0x2e2636, 1, 0x292427, 0xecba9a, 0.92],
  [24, 0x1a242e, 0x80ffe6, 0x364844, 3, 0xb78457, 0xedb599, 1.1],
  [11, 0x77b4e2, 0x711831, 0x711831, 2, 0x64574c, 0xb57451, 0.99],
  [65, 0x80b437, 0x1a1f20, 0x373230, 1, 0xe09e75, 0xffe4cb, 1.12],
  [7, 0x772447, 0xfffdde, 0x191526, 0, 0xefa36b, 0xfdd7bb, 0.9],
  [38, 0x263554, 0xede4ca, 0xfffeeb, 3, 0x674438, 0xeeaf8d, 0.99],
  [42, 0xf9931e, 0x292825, 0x222d44, 1, 0x312720, 0x965d45, 1.04],
  [12, 0xeae7d2, 0x1d905c, 0x204840, 3, 0xdb9e57, 0xeabca5, 0.94],
  [22, 0x9b9bac, 0x352841, 0x39323c, 2, 0xab8261, 0xc7855c, 1.16],
  [19, 0x0c8998, 0xefdbbd, 0x1d3742, 0, 0x9c7454, 0xf8d8d3, 1.03],
  [10, 0x512a88, 0xffdf85, 0x2c1835, 1, 0xbf956d, 0xffccb7, 0.98],
]

function raceNumber(number: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 384
  canvas.height = 280
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fffce6'
  ctx.fillRect(0, 0, 384, 280)
  ctx.fillStyle = '#111b23'
  ctx.fillRect(0, 0, 384, 50)
  ctx.textAlign = 'center'
  ctx.fillStyle = '#fffce6'
  ctx.font = 'bold 30px sans-serif'
  ctx.fillText('COOPER’S HILL', 192, 36)
  ctx.fillStyle = '#191b20'
  ctx.font = '900 212px Arial, sans-serif'
  ctx.fillText(String(number), 192, 235)
  ctx.fillStyle = '#ffb525'
  ctx.fillRect(0, 260, 384, 20)
  for (const x of [16, 368])
    for (const y of [16, 264]) {
      ctx.fillStyle = '#515151'
      ctx.fillRect(x - 4, y - 4, 9, 9)
      ctx.fillStyle = '#dad8d1'
      ctx.fillRect(x - 2, y - 3, 6, 5)
    }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function raceKit(atlas: THREE.Texture, wrinkles: THREE.Texture, kit: Kit, style: number) {
  const [num, jersey, trim, shorts, , hair, skin] = kit
  const material = new THREE.MeshStandardMaterial({
    map: atlas,
    normalMap: wrinkles,
    normalScale: new THREE.Vector2(0.72, -0.72),
    side: THREE.DoubleSide,
    roughness: 0.88,
    alphaTest: 0.31,
  })
  const bib = raceNumber(num)
  const mud = { value: 0 }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uBib: { value: bib },
      uMud: mud,
      uTrim: { value: new THREE.Color(trim) },
      uShirt: { value: new THREE.Color(jersey) },
      uShorts: { value: new THREE.Color(shorts) },
      uHair: { value: new THREE.Color(hair).multiplyScalar(1.45) },
      uTint: { value: new THREE.Color(skin).multiplyScalar(1.1) },
      uStyle: { value: style % 4 },
    })
    // Project print and piping in the bind pose so the shirt and bib fold as one.
    shader.vertexShader =
      'attribute float _part; varying vec4 vGarment;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vGarment = vec4(position, _part);',
      )
    shader.fragmentShader =
      `
      varying vec4 vGarment;
      uniform sampler2D uBib;
      uniform vec3 uTrim, uShirt, uShorts, uHair, uTint;
      uniform float uStyle, uMud;
      float fleck(vec3 p) {
        vec3 a = fract(p * vec3(.1031,.103,.0973));
        a += dot(a,a.yzx+33.33);
        return fract((a.x+a.y)*a.z);
      }
    ` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      #include <map_fragment>
      vec3 p = vGarment.xyz;
      float panel = vGarment.w;
      if (panel < .5) {
        diffuseColor.rgb *= uTint;
      } else if (panel < 1.5) {
        vec2 cloth = vMapUv * 2. - vec2(1.,0.);
        float edge = abs(p.x);
        float wear = sin(276.*p.y+16.*p.x)*cos(86.*p.x+12.*p.y)*.024;
        if (cloth.y > .428) {
          vec3 shorts = uShorts;
          if ((edge>.202 && abs(p.z)<.015) || (p.y<.712 && uStyle==1.)) shorts = uTrim;
          diffuseColor.rgb *= shorts * (.92+wear);
        } else {
          vec3 weave = uShirt;
          float band = p.y - .42*edge;
          if (uStyle==1. && p.y > 1.43) weave = uTrim;
          if (uStyle==2. && edge>.214) weave = uTrim;
          if (uStyle==3. && p.y<1.17 && p.y>1.1) weave = uTrim;
          if ((edge>.209 && abs(band-1.19)<.009)
            || (edge<.21 && edge>.136 && abs(p.z-.03)<.022)
            || (p.y>1.442 && length(vec2(.85*p.x,p.z-.008))<.083)
            || (p.y>1.462 && edge>.09 && abs(p.z-.006)<.015)) weave=uTrim;
          vec2 paper = vec2(-p.x, p.y-1.303);
          paper.y += paper.x*.041;
          paper = paper / vec2(.239,.174) + .5;
          if (p.z<-.03 && all(greaterThan(paper,vec2(0.))) && all(lessThan(paper,vec2(1.)))) {
            weave = texture2D(uBib,paper).rgb;
          }
          diffuseColor.rgb *= weave * (1.04+wear);
        }
      } else if (panel < 2.5) {
        diffuseColor.rgb *= 1.48;
        if (p.y>.155 && p.y<.17) diffuseColor.rgb*=uShirt;
      } else if (panel>3.5 && panel<4.5) {
        diffuseColor.a *= 2.4;
      } else if (panel>4.5) {
        diffuseColor.rgb *= uHair;
      }
      if (uMud>0. && panel<2.5 && p.y<1.51) {
        float clump=fleck(floor(p*35.));
        float stain=fleck(floor(p*145.));
        float deposit=smoothstep(.97,1.32,clump*.52+stain-.18*p.y);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.092,.043,.019),deposit*uMud);
      }
    `,
      )
  }
  return { material, mud }
}

const { sin, cos, PI } = Math
const rad = PI / 180
// A full stride from lead-foot contact through compression, take-off and recovery.
// Angles are flexion about the hip, knee and absolute shoe pitch in degrees.
const thighTrack = [33, 22, 1, -18, -26, -12, 12, 42, 60, 68, 61, 45]
const kneeTrack = [25, 44, 38, 20, 29, 62, 100, 121, 116, 91, 58, 34]
const footTrack = [0, 4, 12, 37, 63, 78, 81, 66, 45, 21, 6, -4]

function phaseValue(track: number[], cycle: number) {
  const n = track.length
  const p = cycle * n,
    i = Math.floor(p),
    t = p - i
  const a = track[(i + n - 1) % n],
    b = track[i % n],
    c = track[(i + 1) % n],
    d = track[(i + 2) % n]
  return (b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))) * rad
}

function animate(mesh: THREE.SkinnedMesh, index: number, mud: { value: number }) {
  const bones = mesh.skeleton.bones
  const [pelvis, spine, chest, neck, head] = bones
  const baseY = pelvis.position.y
  const seed = index * 2.398
  const leftLead = index % 3 === 1 ? -1 : 1
  const stance = sin(seed)
  const build = kits[index % kits.length][7]
  // Vary shoulder breadth and facial proportions independently of limb length.
  head.scale.set(1 / Math.sqrt(build), 1 + 0.045 * stance, 1 + 0.055 * cos(seed))
  chest.scale.set(1 + 0.042 * stance, 1 + 0.058 * stance, 1 - 0.045 * stance)
  let lastMode: Mode = 'idle'
  const initialPhase = (index * 0.381966) % 1
  let phase = initialPhase
  let lastTime = -1
  const goal = new THREE.Quaternion()
  const euler = new THREE.Euler()
  let blend = 1
  function angle(bone: THREE.Bone, x: number, y = 0, z = 0) {
    goal.setFromEuler(euler.set(x, y, z, 'YXZ'))
    bone.quaternion.slerp(goal, blend)
  }
  return function pose(mode: Mode, time: number, speed: number, turn: number, grade = 0) {
    const dt = time - lastTime
    blend =
      lastTime < 0 || dt < 0 || dt > 0.25 || (dt === 0 && lastMode !== mode) ? 1 : 1 - Math.exp(-dt * 38)
    lastTime = time
    const running = mode === 'run'
    const idle = mode === 'idle'
    const falling = mode === 'fall'
    const jumping = mode === 'jump'
    const finished = mode === 'finish'
    const recovering = finished && index % 4 === 2
    const glancing = finished && index % 4 === 1
    if (falling && lastMode !== 'fall') mud.value = Math.min(mud.value + 0.72, 1)
    if (dt < 0) {
      mud.value = 0
      phase = initialPhase
    }
    lastMode = mode
    const breathing = sin(time * 3.6 + seed)
    const incline = Math.atan(grade)
    const pace = THREE.MathUtils.clamp(speed / 10, 0, 1.1)
    const stride = 0.47 + 0.53 * pace
    if (running && dt > 0) phase = (phase + Math.min(dt, 0.25) * (1.06 + pace * 1.12 + 0.04 * cos(seed))) % 1
    const swing = cos((phase - 0.79) * 2 * PI)
    const twist = running ? swing * 0.15 : idle ? leftLead * (0.14 + 0.09 * stance) : 0
    const lean = falling
      ? 0.64
      : jumping
        ? 0.26
        : idle
          ? 0.4 + 0.15 * stance + breathing * 0.018
          : running
            ? 0.11 + pace * 0.15 - incline * 0.22
            : recovering
              ? 0.77 + 0.055 * breathing
              : 0.074 + 0.046 * breathing + 0.055 * stance
    angle(pelvis, 0, -twist * 0.55, running ? 0.035 * sin(phase * 2 * PI) : 0)
    angle(spine, lean * 0.4, twist * 0.7, 0.12 * turn)
    angle(chest, lean * 0.6, twist * 0.85 + (glancing ? 0.44 * leftLead : 0), 0.075 * turn)
    angle(neck, falling ? 0.5 : incline * 0.44 - lean * 0.66, 0.05 * sin(seed + time * 2))
    angle(
      head,
      falling ? 0.31 : recovering ? 0.42 : 0.03 + 0.014 * breathing,
      -turn * 0.26 +
        (idle || finished ? 0.16 : 0.047) * cos(time * 1.5 + seed) +
        (glancing ? 0.72 * leftLead : 0),
    )
    let supported = 0
    for (let j = 0; j < 2; j++) {
      const sign = j ? -1 : 1
      const lead = sign * leftLead > 0
      const base = 5 + j * 6
      const thigh = bones[base],
        shin = bones[base + 1],
        shoe = bones[base + 2]
      const arm = bones[base + 3],
        forearm = bones[base + 4],
        hand = bones[base + 5]
      const cycle = phase + j * 0.5
      const wave = sin(11 * time + seed + 4 * j)
      let hip = 0,
        knee = 0.11,
        pitch = 0,
        reach = 0.04,
        elbow = 0.4,
        spread = 0.13,
        legSpread = 0.04
      if (idle) {
        hip = (lead ? 0.59 : -0.02) - incline * 0.38 + 0.067 * stance
        knee = (lead ? 0.63 : 0.89 + incline * 0.77) + 0.13 * stance
        pitch = lead ? 0.045 + incline : 0.69 + incline
        reach = (lead ? -0.56 : 0.35) + 0.24 * stance + 0.085 * sin(time * 2.25 + seed)
        elbow = (lead ? 1.36 : 1.65) - 0.21 * cos(seed)
        spread = 0.31 + 0.063 * cos(seed + time) + 0.115 * sin(seed * 2)
        legSpread = 0.055 + 0.056 * cos(seed * 2)
      } else if (running) {
        hip = phaseValue(thighTrack, cycle) * stride + 0.16 * incline
        knee = phaseValue(kneeTrack, cycle) * stride
        pitch = phaseValue(footTrack, cycle) * stride + incline * 0.54
        reach = -0.22 - 0.68 * swing * stride * sign
        elbow = 1.5 - 0.22 * swing * sign
        spread = 0.22 + 0.25 * incline - 0.11 * turn * sign + 0.03 * wave
        legSpread = -0.055
      } else if (jumping) {
        hip = lead ? 1.38 : 0.23
        knee = lead ? 1.37 : 1.58
        pitch = lead ? 0.12 : 0.96
        reach = lead ? -0.74 : 0.57
        elbow = 0.86
        spread = 1.02 + 0.2 * wave
      } else if (falling) {
        hip = 1.53 + 0.35 * wave
        knee = 1.92 + 0.35 * cos(10 * time + seed + j)
        pitch = 0.54
        reach = 0.69 + 0.41 * wave
        elbow = 1.52 + 0.33 * cos(time * 9 + seed + 3 * j)
        spread = 0.33 + 0.36 * wave
        legSpread = 0.17
      } else {
        // Catch a breath, look back for the pack, or wave to the crowd.
        hip = (recovering ? 0.38 : 0.16) + 0.115 * sign * leftLead
        knee = recovering ? 0.6 : 0.21
        legSpread = 0.055 + 0.07 * stance
        reach = recovering ? 0.34 : -0.22 + 0.11 * stance + 0.046 * breathing
        elbow = recovering ? 0.25 : 0.42 + 0.11 * cos(seed)
        spread = recovering ? 0.09 : 0.18 + 0.047 * cos(seed)
        if (index % 4 === 3 && lead) {
          spread = 2.48 + 0.21 * sin(5 * time + seed)
          elbow = 0.44 + 0.16 * breathing
          reach = 0.16
        }
      }
      if (running || idle || finished) {
        // Project the ankle above the local tangent plane, accounting for
        // either end of the shoe touching first. A two-link solve lets the
        // uphill knee bend without raising the whole pelvis over the bank.
        const ankleZ = 0.424 * sin(hip) - 0.437 * sin(knee - hip)
        const ankleY = 0.424 * cos(hip) + 0.437 * cos(knee - hip)
        const toe = sin(pitch) - grade * cos(pitch)
        const sole = 0.088 * (cos(pitch) + grade * sin(pitch)) + Math.max(0.184 * toe, -0.071 * toe)
        const support = ankleY - grade * ankleZ + sole
        const limit = finished ? 0.943 : idle ? 0.917 : 0.902
        if (support > limit) {
          const y = Math.max(0.12, limit + grade * ankleZ - sole)
          const k = (ankleZ * ankleZ + y * y - 0.424 ** 2 - 0.437 ** 2) / (2 * 0.424 * 0.437)
          knee = Math.acos(THREE.MathUtils.clamp(k, -1, 1))
          hip = Math.atan2(ankleZ, y) + Math.atan2(0.437 * sin(knee), 0.424 + 0.437 * cos(knee))
        }
        supported = Math.max(supported, Math.min(limit, support))
      }
      // The source rig is in an A pose, with slightly bent knees and elbows.
      angle(thigh, -hip + 0.082, -0.04 * sign, (legSpread - 0.101) * sign)
      angle(shin, knee - 0.109)
      angle(shoe, pitch + hip - knee + 0.027)
      angle(arm, -reach, -0.21 * sign, (spread - 0.718) * sign)
      angle(forearm, -(elbow - 0.81) * 0.75, -(elbow - 0.81) * sign * 0.65, -sign * 0.025)
      angle(hand, -0.12, -0.33 * sign, 0.08 * sign)
    }
    const bob = 0.036 * (1 - cos((phase - 0.103) * 4 * PI))
    const target = falling
      ? 0.87
      : jumping
        ? baseY
        : running
          ? THREE.MathUtils.clamp(supported + bob, 0.85, 0.981)
          : THREE.MathUtils.clamp(supported, 0.8, 0.943)
    pelvis.position.y += blend * (target - pelvis.position.y)
  }
}

export async function loadRacers() {
  const rootUrl = import.meta.env.BASE_URL + 'racers/'
  const [model, atlas, wrinkles] = await Promise.all([
    new GLTFLoader().loadAsync(rootUrl + 'runner.glb'),
    new THREE.TextureLoader().loadAsync(rootUrl + 'kit.webp'),
    new THREE.TextureLoader().loadAsync(rootUrl + 'fabric.webp'),
  ])
  atlas.colorSpace = THREE.SRGBColorSpace
  atlas.flipY = wrinkles.flipY = false
  atlas.anisotropy = 4
  const source = model.scene.getObjectByName('Athlete') as THREE.SkinnedMesh
  const sections: [number, number][] = source.userData.parts
  const variants = sections.slice(5).map(([from, count]) => {
    const geometry = new THREE.BufferGeometry()
    for (const [name, attr] of Object.entries(source.geometry.attributes)) geometry.setAttribute(name, attr)
    const all = source.geometry.index!.array
    const selection = new Uint16Array(sections[5][0] + count)
    selection.set(all.subarray(0, sections[5][0]))
    selection.set(all.subarray(from, from + count), sections[5][0])
    geometry.setIndex(new THREE.BufferAttribute(selection, 1))
    return geometry
  })
  return (index: number) => {
    const kit = kits[index % kits.length]
    const root = new THREE.Group()
    const suit = clone(model.scene)
    root.add(suit)
    suit.rotation.y = Math.PI
    suit.scale.set(kit[7], 1, Math.sqrt(kit[7]))
    const mesh = suit.getObjectByName('Athlete') as THREE.SkinnedMesh
    mesh.geometry = variants[kit[4]]
    const { material, mud } = raceKit(atlas, wrinkles, kit, index)
    mesh.material = material
    mesh.castShadow = mesh.receiveShadow = true
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.36)
    const pose = animate(mesh, index, mud)
    pose('idle', 0, 0, 0)
    return { root, pose }
  }
}
