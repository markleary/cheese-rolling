import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { ground } from './hill'
import type { FallPose } from './ragdoll'
import { initialPhase, paceHz, sampleStride } from './stride'
import type { Mode } from './simulation'
import { raiseWheel } from './victory'
import { smile } from './smile'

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
  const joy = { value: 0 }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uBib: { value: bib },
      uMud: mud,
      uJoy: joy,
      uTrim: { value: new THREE.Color(trim) },
      uShirt: { value: new THREE.Color(jersey) },
      uShorts: { value: new THREE.Color(shorts) },
      uHair: { value: new THREE.Color(hair).multiplyScalar(1.45) },
      uTint: { value: new THREE.Color(skin).multiplyScalar(1.1) },
      uStyle: { value: style % 4 },
    })
    // Project print and piping in the bind pose so the shirt and bib fold as one.
    shader.vertexShader =
      'attribute float _part; varying vec4 vGarment; uniform float uJoy;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vGarment = vec4(position, _part);\n' + smile,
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
          vec2 paper = vec2(p.z > 0. ? p.x : -p.x, p.y-1.303);
          paper.y += paper.x*.041;
          paper = paper / vec2(.239,.174) + .5;
          if ((p.z<-.03 || p.z>.04) && all(greaterThan(paper,vec2(0.))) && all(lessThan(paper,vec2(1.)))) {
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
  return { material, mud, joy }
}

// Retain the bib and cloth detail under a cool tint. A bright rim separates
// the translucent silhouette from the grass and the rest of the field.
function ghostKit(material: THREE.MeshStandardMaterial) {
  material.transparent = true
  material.depthWrite = false
  material.side = THREE.FrontSide
  const kit = material.onBeforeCompile
  material.customProgramCacheKey = () => 'ghost'
  material.onBeforeCompile = (shader, renderer) => {
    kit(shader, renderer)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', 'diffuseColor.a = 1.;\n#include <map_fragment>')
      .replace(
        '#include <opaque_fragment>',
        `
        float lightness = dot(outgoingLight, vec3(.3, .6, .1));
        float rim = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.);
        outgoingLight = vec3(.005, .71, 1.) * (.55 + lightness) + vec3(.6, 1., 1.) * rim;
        diffuseColor.a = opacity * (.57 + .4 * rim);
        #include <opaque_fragment>
      `,
      )
  }
}

// Once the ragdoll is released, the shortest rotation back to running can
// sweep a foot through the hillside. Raise each chain about its root until
// the contact point clears the local tangent plane, keeping bone lengths.
const pivot = new THREE.Vector3()
const point = new THREE.Vector3()
const axis = new THREE.Vector3()
const normal = new THREE.Vector3()
const inverse = new THREE.Quaternion()
const correction = new THREE.Quaternion()

function clearGround(bones: THREE.Bone[], grade: number) {
  bones[0].updateWorldMatrix(true, true)
  pivot.setFromMatrixPosition(bones[0].matrixWorld)
  const camber = ground(pivot.x - 0.5, -pivot.z) - ground(pivot.x + 0.5, -pivot.z)
  normal.set(camber, 1, -grade).normalize()

  function lift(root: number, end: number, y: number, z: number, radius: number) {
    point.set(0, y, z).applyMatrix4(bones[end].matrixWorld)
    const deficit = radius + normal.y * (ground(point.x, -point.z) - point.y)
    if (deficit <= 0) return
    const joint = bones[root]
    point.sub(pivot.setFromMatrixPosition(joint.matrixWorld))
    const height = point.dot(normal)
    axis.crossVectors(point, normal)
    const angle = Math.atan2(height, axis.length())
    const target = Math.asin(THREE.MathUtils.clamp((height + deficit) / point.length(), -1, 1))
    // A limb pointing straight into the slope has no preferred lift axis.
    if (axis.lengthSq() < 1e-12) axis.set(0, 0, 1).cross(normal)
    joint.parent!.getWorldQuaternion(inverse).invert()
    axis.applyQuaternion(inverse).normalize()
    joint.quaternion.premultiply(correction.setFromAxisAngle(axis, target - angle))
    joint.updateWorldMatrix(false, true)
  }

  // A second pass handles a changed slope beneath a rotated heel or toe.
  for (let pass = 0; pass < 2; pass++) {
    lift(2, 3, 0.16, 0.048, 0.118) // skull
    for (const hip of [5, 11]) {
      lift(hip, hip + 1, 0, 0, 0.08) // knee
      lift(hip, hip + 2, -0.031, -0.018, 0.06) // heel
      lift(hip, hip + 2, -0.031, 0.131, 0.06) // toe
      lift(hip + 3, hip + 4, 0, 0, 0.06) // elbow
      lift(hip + 3, hip + 5, -0.064, 0.094, 0.06) // palm
    }
  }
}

function animate(mesh: THREE.SkinnedMesh, suit: THREE.Object3D, index: number, mud: { value: number }) {
  const bones = mesh.skeleton.bones
  const [pelvis, , chest, , head] = bones
  const rest = pelvis.position.clone()
  const seed = index * 2.398
  const stance = Math.sin(seed)
  const build = kits[index % kits.length][7]
  // Vary shoulder breadth and facial proportions independently of limb length.
  const suitScale = suit.scale.clone()
  head.scale.set(1 / Math.sqrt(build), 1 + 0.045 * stance, 1 + 0.055 * Math.cos(seed))
  chest.scale.set(1 + 0.042 * stance, 1 + 0.058 * stance, 1 - 0.045 * stance)
  const local = bones.map(() => new THREE.Quaternion())
  let lastMode: Mode = 'idle'
  let phase = initialPhase(index)
  let lastTime = -1
  let modeStart = 0

  return function pose(
    mode: Mode,
    time: number,
    speed: number,
    turn: number,
    grade = 0,
    fall?: FallPose,
    stridePhase?: number,
  ) {
    const dt = time - lastTime
    const reset = lastTime < 0 || dt < 0 || dt > 0.25 || (dt === 0 && lastMode !== mode)
    if (dt < 0) {
      mud.value = 0
      phase = initialPhase(index)
    }
    if (mode !== lastMode || dt < 0) {
      if (mode === 'fall') mud.value = Math.min(mud.value + 0.72, 1)
      modeStart = time
    }
    const transition = THREE.MathUtils.smoothstep(time - modeStart, 0, 0.12)
    lastTime = time
    lastMode = mode
    if (stridePhase !== undefined) phase = stridePhase
    else if (mode === 'run' && dt > 0) phase = (phase + Math.min(dt, 0.25) * paceHz(index, speed)) % 1

    if (mode === 'fall') {
      if (!fall) return
      const weight = fall.recovery
      // Ease out nonuniform scaling that would shear rotating limbs away
      // from their colliders. Preserve individual chest and head shapes.
      suit.scale.setScalar(1).lerp(suitScale, 1 - transition * (1 - weight))
      // The outer group carries the dynamic pelvis transform. Never filter
      // the physics frame a second time or apply the running hip offset to it.
      pelvis.position.set(0, 0.9, 0)
      if (!weight) {
        for (let i = 0; i < bones.length; i++) bones[i].quaternion.copy(fall.local[i])
        return
      }
      const crouch = 1 - THREE.MathUtils.smoothstep(weight, 0.46, 1)
      const y = sampleStride(local, 'run', index, phase, speed, turn, grade, time, crouch) ?? rest.y
      // Start from the last corrected pose to stay on the same side of a
      // planted foot while the hips roll over it, then match stride exactly.
      const follow = reset ? 1 : 1 - Math.exp(-dt * 18) * (1 - THREE.MathUtils.smoothstep(weight, 0.7, 1))
      for (let i = 0; i < bones.length; i++) {
        local[i].slerp(fall.local[i], 1 - weight)
        bones[i].quaternion.slerp(local[i], follow)
      }
      pelvis.position.lerp(rest, weight)
      pelvis.position.y = THREE.MathUtils.lerp(0.9, y, weight)
      if (weight < 1) clearGround(bones, grade)
      return
    }
    suit.scale.copy(suitScale)
    // Blend only at motion changes. Continuing to filter each stride would
    // leave the visible knee behind its physics pose when the runner trips.
    const blend = reset ? 1 : 1 - (1 - transition) * Math.exp(-dt * 38)
    const y = sampleStride(local, mode, index, phase, speed, turn, grade, time) ?? rest.y
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.slerp(local[i], blend)
    pelvis.position.set(rest.x, THREE.MathUtils.lerp(pelvis.position.y, y, blend), rest.z)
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
  return (index: number, ghost = false) => {
    const kit = kits[index % kits.length]
    const root = new THREE.Group()
    const suit = clone(model.scene)
    root.add(suit)
    suit.rotation.y = Math.PI
    suit.scale.set(kit[7], 1, Math.sqrt(kit[7]))
    const mesh = suit.getObjectByName('Athlete') as THREE.SkinnedMesh
    mesh.geometry = variants[kit[4]]
    const { material, mud, joy } = raceKit(atlas, wrinkles, kit, index)
    if (ghost) ghostKit(material)
    mesh.material = material
    mesh.castShadow = mesh.receiveShadow = !ghost
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.36)
    const pose = animate(mesh, suit, index, mud)
    pose('idle', 0, 0, 0)
    function celebrate(wheel: THREE.Group, seconds: number) {
      joy.value = 0.15 + 0.85 * THREE.MathUtils.smoothstep(seconds, 0.4, 1.25)
      suit.scale.set(kit[7], 1, Math.sqrt(kit[7]))
      raiseWheel(mesh.skeleton.bones, wheel, seconds)
    }
    return { root, pose, material, joy, celebrate, bib: kit[0] }
  }
}
