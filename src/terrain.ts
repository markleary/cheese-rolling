import * as T from 'three'
import { FINISH, ground, width, smooth, noise, cover } from './hill'

export function sequence(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

// Shared by the undergrowth and blades so the dappled shade stays on the
// ground when the camera changes or individual blades fade into the sward.
function light(x: number, d: number) {
  const edge = smooth(0.25, 1.45, Math.abs(x + 1.5) / width(d))
  const branches =
    noise(x * 0.44, d * 0.5) * 0.4 + noise(x * 1.6, d * 1.1) * 0.3 + noise(x * 0.17, d * 0.12) * 0.3
  const canopy = (edge * 0.66 + 0.09) * smooth(0.3, 0.65, branches)
  return (0.68 + 0.51 * noise(x * 0.21, d * 0.16)) * (1 - canopy)
}

export function turf(scene: T.Scene, grass: T.Texture, normal: T.Texture, mud: T.Texture) {
  const geo = new T.BufferGeometry(),
    pos = [],
    uv = [],
    tri = [],
    colors = []
  // Match the actual 50 cm Rapier mesh (including the diagonal). The outer
  // strips are under the woodland, so sample the 1 m terrain directly there.
  const columns: number[] = []
  for (let x = -40; x <= 40; x += x < -16 || x >= 16 ? 1 : 0.5) columns.push(x)
  const stride = columns.length
  for (let j = 0; j <= (FINISH + 54) * 2; j++)
    for (let i = 0; i < stride; i++) {
      const x = columns[i],
        d = j * 0.5 - 15,
        k = i + j * stride
      pos.push(x, ground(x, d), -d)
      uv.push(x / 3.25, d / 2.88)
      colors.push(cover(x, d), light(x, d), noise(0.46 * x, 0.2 * d))
      if (i < stride - 1 && j < (FINISH + 54) * 2)
        tri.push(k, k + 1, k + stride, k + 1, k + stride + 1, k + stride)
    }
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setIndex(tri)
  geo.computeVertexNormals()
  for (const t of [grass, normal, mud]) {
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = 4
  }
  const mat = new T.MeshStandardMaterial({
    map: grass,
    normalMap: normal,
    normalScale: new T.Vector2(0.69, 0.69),
    roughness: 1,
    vertexColors: true,
  })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.clay = { value: mud }
    shader.fragmentShader =
      'uniform sampler2D clay;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      vec3 soil = texture2D(clay,vMapUv*1.21).rgb;
      vec3 leaf = diffuseColor.rgb;
      // A second, rotated scale breaks up repeating forms. Blend in flattened
      // yellow stems between trampled damp soil and the living green patches.
      float dry = texture2D(map,mat2(.41,.28,-.28,.41)*vMapUv).r;
      float growth = vColor.r*.86 + .05 + (leaf.g-leaf.r)*.62 + (dry-.30)*.65;
      vec3 green = leaf*mix(vec3(.34,.81,.40),vec3(.69,1.11,.44),vColor.b);
      vec3 flattened = leaf*vec3(.76,.87,.58);
      vec3 undergrowth = mix(flattened,green,smoothstep(.08,.72,growth));
      diffuseColor.rgb = mix(soil*vec3(1.17,1.03,.88),undergrowth,smoothstep(-.14,.79,growth))*vColor.g;
    `,
      )
  }
  const mesh = new T.Mesh(geo, mat)
  mesh.receiveShadow = true
  scene.add(mesh)
}

// A clump is one GPU instance. The first three leaves are simple tapered
// triangles, the last two have a curved profile for the closest views.
function tussock() {
  const p: number[] = [],
    colors: number[] = [],
    idx: number[] = [],
    normal: number[] = []
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4,
      x = Math.cos(a),
      z = Math.sin(a),
      reach = [0.54, 0.27, 0.67, 0.78, 0.46][i]
    const tall = [0.88, 1.03, 0.75, 0.8, 1.16][i],
      w = i < 3 ? 0.062 : 0.05
    const base = p.length / 3
    function point(h: number, s: number, r: number) {
      p.push(x * r - z * s, h * tall, z * r + x * s)
      colors.push(0.47 + 1.06 * h, 0.48 + 1.01 * h, 0.55 + 0.72 * h)
      normal.push(x * 0.27, 0.92, -0.33 + z * 0.24)
    }
    point(0, -w, 0.09)
    point(0, w, 0.09)
    if (i < 3) idx.push(base, base + 1, base + 2)
    else {
      point(0.58, -w * 0.61, reach * 0.34)
      point(0.58, w * 0.61, reach * 0.34)
      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4)
    }
    point(1, 0, reach)
  }
  return {
    position: new T.Float32BufferAttribute(p, 3),
    normal: new T.Float32BufferAttribute(normal, 3),
    color: new T.Float32BufferAttribute(colors, 3),
    index: new T.Uint16BufferAttribute(idx, 1),
  }
}

export function blades(scene: T.Scene) {
  const rand = sequence(2978)
  const time = { value: 0 },
    range = { value: 1 }
  const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.breeze = time
    shader.uniforms.reach = range
    shader.vertexShader =
      `
      uniform float breeze,reach;
      attribute vec4 root;
      attribute vec4 variation;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      float depth = distance(cameraPosition, root.xyz)/reach;
      float fade = 1.-smoothstep(7.,15.,depth);
      if(gl_VertexID >= 9) fade *= 1.-smoothstep(4.,8.,depth);
      vec2 direction = mat2(variation.x,variation.y,-variation.y,variation.x)*position.xz;
      float air = sin(2.7*breeze+root.x+root.z*.72);
      direction += vec2(.14+.16*air,-.15)*position.y*position.y;
      vec3 transformed = root.xyz + root.w * fade * vec3(direction.x,position.y,direction.y);
      vColor.rgb *= mix(vec3(.135,.23,.039),vec3(.52,.52,.14),variation.w)*variation.z;
    `,
      )
    // Both sides of thin leaves transmit light. Keep the upward-facing normal
    // on their backs instead of lighting half the meadow from underneath.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `
      #include <normal_fragment_begin>
      normal = normalize(vNormal);
    `,
    )
  }
  const chunks: { mesh: T.Mesh<T.InstancedBufferGeometry>; center: T.Vector3 }[] = []
  const shape = tussock()
  for (let d0 = -8; d0 < FINISH + 12; d0 += 8)
    for (let x0 = -16; x0 < 16; x0 += 8) {
      const geo = new T.InstancedBufferGeometry()
      const roots: number[] = [],
        variation: number[] = []
      for (let j = 0; j < 5050; j++) {
        const x = x0 + rand() * 8,
          d = d0 + rand() * 8
        if (Math.abs(x) > width(d) + 0.55) continue
        const fullness = cover(x, d)
        if (rand() > fullness * 0.84 + 0.054) continue
        const h = (0.047 + 0.074 * rand()) * (0.49 + 0.62 * fullness) * (0.67 + 0.62 * noise(x * 2.6, d * 2))
        const a = rand() * Math.PI * 2
        const lightness = light(x, d) * (0.79 + rand() * 0.49)
        const warmth = rand() < 0.055 ? 0.88 : rand() * 0.39 + 0.24 * noise(x * 0.46, d * 0.2)
        roots.push(x, ground(x, d) - 0.008, -d, h)
        variation.push(Math.cos(a), Math.sin(a), lightness, warmth)
      }
      if (!roots.length) continue
      geo.setAttribute('position', shape.position)
      geo.setAttribute('normal', shape.normal)
      geo.setAttribute('color', shape.color)
      geo.setAttribute('root', new T.InstancedBufferAttribute(new Float32Array(roots), 4))
      geo.setAttribute('variation', new T.InstancedBufferAttribute(new Float32Array(variation), 4))
      geo.setIndex(shape.index)
      geo.instanceCount = roots.length / 4
      // Frustum tests must bound world-space roots, not the small template.
      const center = new T.Vector3(x0 + 4, ground(x0 + 4, d0 + 4), -d0 - 4)
      geo.boundingSphere = new T.Sphere(center, 8)
      const mesh = new T.Mesh(geo, mat)
      mesh.receiveShadow = true
      scene.add(mesh)
      chunks.push({ mesh, center })
    }
  return (camera: T.Camera, t: number, low: boolean) => {
    time.value = t
    range.value = low ? 0.61 : 1
    for (const { mesh, center } of chunks) {
      const distance = camera.position.distanceTo(center) - 7
      mesh.visible = distance < 15 * range.value
      mesh.geometry.setDrawRange(0, low ? 6 : distance < 8 ? 27 : 9)
    }
  }
}
