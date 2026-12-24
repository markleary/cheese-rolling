import * as T from 'three'
import { FINISH, width, ground, noise } from './hill'
import { sequence } from './terrain'

export function paint(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
const rand = sequence(191)
const range = (a: number, b: number) => a + rand() * (b - a)
type P = [number, number, number]

class Sheet {
  p: number[] = []
  uv: number[] = []
  rgb: number[] = []
  index: number[] = []
  add(a: P, b: P, c: P, d: P, col: T.Color, u = 0, v = 0, U = 1, V = 1, shadow = 1) {
    const k = this.p.length / 3
    this.p.push(...a, ...b, ...c, ...d)
    this.uv.push(u, v, U, v, u, V, U, V)
    for (const m of [shadow, shadow, 1, 1]) this.rgb.push(col.r * m, col.g * m, col.b * m)
    this.index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
  }
  build(scene: T.Scene, map: T.Texture, cut = 0.4) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3))
    g.setIndex(this.index)
    const mesh = new T.Mesh(
      g,
      new T.MeshBasicMaterial({ map, side: T.DoubleSide, alphaTest: cut, vertexColors: true }),
    )
    scene.add(mesh)
    return mesh
  }
}

// Boundaries between the spectators at eight heights in a 1600 × 533
// reference frame. In particular the raised fists do not sit over the feet.
// Pack the silhouettes once at load so their mipmaps have transparent gutters.
function separateFans(source: T.Texture) {
  const slices = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [115, 116, 119, 124, 117, 106, 101, 110],
    [205, 205, 200, 195, 201, 204, 207, 194],
    [308, 307, 307, 301, 306, 303, 295, 301],
    [343, 339, 366, 383, 390, 385, 386, 375],
    [505, 486, 482, 480, 463, 472, 470, 478],
    [501, 517, 526, 544, 570, 561, 558, 555],
    [646, 646, 649, 648, 630, 636, 634, 644],
    [723, 723, 721, 716, 721, 729, 723, 719],
    [800, 799, 803, 811, 820, 812, 814, 821],
    [913, 913, 905, 901, 883, 890, 892, 891],
    [994, 994, 994, 984, 995, 993, 994, 993],
    [1043, 1040, 1061, 1075, 1086, 1080, 1077, 1071],
    [1174, 1174, 1174, 1171, 1167, 1162, 1161, 1166],
    [1249, 1247, 1247, 1238, 1241, 1242, 1246, 1244],
    [1310, 1310, 1317, 1329, 1347, 1339, 1344, 1341],
    [1434, 1434, 1432, 1434, 1415, 1426, 1427, 1432],
    [1499, 1498, 1496, 1494, 1515, 1510, 1515, 1510],
    [1600, 1600, 1600, 1600, 1600, 1600, 1600, 1600],
  ]
  const levels = [0, 55, 105, 145, 213, 276, 350, 530]
  const atlas = paint(6 * 228, 3 * 544, (c) => {
    for (let i = 0; i < 18; i++) {
      c.save()
      const centre = (slices[i][7] + slices[i + 1][7]) * 0.5
      c.translate((i % 6) * 228 + 114 - centre, Math.floor(i / 6) * 544 + 5)
      c.beginPath()
      for (let j = 0; j < levels.length; j++) c.lineTo(slices[i][j], levels[j])
      for (let j = levels.length - 1; j >= 0; j--) c.lineTo(slices[i + 1][j], levels[j])
      c.closePath()
      c.clip()
      c.drawImage(source.image as CanvasImageSource, 0, 0, 1600, 533)
      c.restore()
    }
  })
  atlas.anisotropy = 4
  return atlas
}

// Cylindrical billboards turn around each root, including in the reverse
// replay shot. The complete grove and gallery each use a single draw call.
class Gallery extends Sheet {
  offsets: number[] = []
  addCard(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    color: T.Color,
    lean: number,
    uv: P,
    phase: number,
    flip: boolean,
    shadow: number,
  ) {
    const [u, v, span] = uv
    const origin: P = [x, y, z]
    const top = v + (span === 1 ? 1 : 1 / 3)
    this.add(origin, origin, origin, origin, color, flip ? u + span : u, v, flip ? u : u + span, top, shadow)
    for (const up of [0, h]) for (const across of [-w / 2, w / 2]) this.offsets.push(across, up, lean, phase)
  }
  display(scene: T.Scene, map: T.Texture, clock: T.Uniform<number>, celebration?: T.Uniform<number>) {
    const isTree = !celebration
    const mesh = this.build(scene, map, isTree ? 0.41 : 0.34)
    mesh.geometry.setAttribute('card', new T.Float32BufferAttribute(this.offsets, 4))
    mesh.geometry.computeBoundingSphere()
    mesh.geometry.boundingSphere!.radius += isTree ? 28 : 3
    const motion = isTree
      ? 'offset += card.y*.006*sin(clock*1.65+card.w+card.y*.34);'
      : `float cheer=sin(clock*(3.6+.54*cos(card.w))+card.w);
       offset+=card.y*.023*cheer;
       transformed.y += card.y*(.014*cheer+.016*sin(clock*6.28+card.w));
       if (celebration >= 0.) {
         // Stagger reactions to the two lifts and let the cheer travel uphill.
         float delay = .48*fract(card.w*1.71) + .009*max(0.,position.z+${FINISH.toFixed(1)});
         float first = celebration - 1.1 - delay;
         float second = first - .8 - .3*fract(card.w*2.38);
         float energy = smoothstep(.27,.92,fract(card.w*.93));
         // Ballistic hops translate the whole spectator without stretching legs.
         float rise = .18*energy - 4.905*first*first;
         float encore = .12*energy - 4.905*second*second;
         transformed.y += max(0.,max(rise,encore));
         float lean = smoothstep(-.6,0.,first)*(1.-smoothstep(1.,1.65,first));
         offset += card.y*.025*lean*sin(4.7*first+card.w);
       }`
    mesh.material.onBeforeCompile = (shader) => {
      shader.uniforms.clock = clock
      if (celebration) shader.uniforms.celebration = celebration
      shader.vertexShader =
        'uniform float clock, celebration; attribute vec4 card;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          vec3 transformed = position;
          vec2 dir = cameraPosition.xz-position.xz;
          dir /= max(.005,length(dir));
          float offset=card.x+card.y*card.z;
          ${motion}
          transformed.xz+=vec2(dir.y,-dir.x)*offset;
          transformed.y+=card.y;
        `,
        )
    }
    mesh.material.customProgramCacheKey = () => motion
  }
}

function countyFlags() {
  return paint(512, 160, (c) => {
    const red = '#ba172c',
      cream = '#fff8ea'
    c.fillStyle = cream
    c.fillRect(0, 0, 512, 160)
    c.fillStyle = red
    c.fillRect(0, 64, 256, 32)
    c.fillRect(112, 0, 32, 160)
    c.translate(256, 0)
    c.beginPath()
    c.rect(0, 0, 256, 160)
    c.clip()
    c.fillStyle = '#172d60'
    c.fillRect(0, 0, 256, 160)
    for (const sign of [1, -1]) {
      c.save()
      c.translate(128, 80)
      c.rotate(sign * Math.atan(160 / 256))
      c.fillStyle = cream
      c.fillRect(-170, -16, 340, 32)
      c.fillStyle = red
      c.fillRect(-170, 0, 170, 10)
      c.fillRect(0, -10, 170, 10)
      c.restore()
    }
    c.fillStyle = cream
    c.fillRect(0, 54, 256, 52)
    c.fillRect(102, 0, 52, 160)
    c.fillStyle = red
    c.fillRect(0, 64, 256, 32)
    c.fillRect(112, 0, 32, 160)
  })
}

export function scenery(scene: T.Scene, tree: T.Texture, fans: T.Texture) {
  const beech = new Gallery(),
    crowd = new Gallery(),
    net = new Sheet(),
    flags = new Sheet(),
    shade = new Sheet()
  const clock = new T.Uniform(0)
  const celebration = new T.Uniform(-1)
  const cubes: { p: P; s: P; c: number; angle: number }[] = []
  const box = (p: P, s: P, c: number, angle = 0) => cubes.push({ p, s, c, angle })
  const white = new T.Color('white')
  const foliage = (x: number, d: number, y: number, height: number) => {
    const radius = height * range(0.45, 0.72)
    const col = new T.Color()
      .setRGB(range(0.59, 0.96), range(0.71, 1), range(0.7, 1.05))
      .multiplyScalar(range(0.46, 1))
    beech.addCard(
      x,
      y,
      -d,
      2 * radius,
      height,
      col,
      range(-0.19, 0.19),
      [0, 0, 1],
      range(0, 18),
      rand() > 0.5,
      0.26,
    )
  }
  const fan = (x: number, d: number, y: number, index: number, row: number) => {
    const l = range(1.91, 2.29)
    const col = new T.Color()
      .setRGB(range(0.62, 1), range(0.68, 0.96), range(0.67, 1))
      .multiplyScalar((1 - row * 0.14) * (0.65 + noise(d * 0.3, row) * 0.59))
    crowd.addCard(
      x,
      y,
      -d,
      (l * 228) / 544,
      l,
      col,
      range(-0.064, 0.064),
      [(index % 6) / 6, (2 - Math.floor(index / 6)) / 3, 1 / 6],
      range(0, 25),
      rand() > 0.5,
      0.51,
    )
  }
  const flagTex = countyFlags()
  for (const side of [-1, 1]) {
    for (let i = 0; i < 78; i++) {
      const d = range(-19, 118),
        h = range(10, 25)
      const x = side * (width(d) + h * 0.43 + rand() * 19)
      const y = ground(x, Math.min(d, 110)) - 1.25
      foliage(x, d, y, h)
      if (i % 6 === 0) foliage(x + side * 2, d + range(1, 4), y + range(3, 6), h * 0.68)
    }
    for (let d = -8; d < 110; d += range(1.8, 3.3)) {
      const x = side * (width(d) + range(4.9, 7.6))
      foliage(x, d, ground(x, d) - 1, range(3.6, 9.8))
      foliage(x + side * 0.71, d + 1, ground(x, d) - 1.35, range(2.4, 5.5))
    }
    for (let row = 0; row < 4; row++) {
      let previous = -1
      for (let i = 0; i < 183; i++) {
        const d = -3 + i * 0.55 + row * 0.17 + range(-0.08, 0.08)
        const x = side * (width(d) + 0.62 + row * 0.52 + range(-0.13, 0.13))
        const y = ground(x, d) - 0.14 + row * 0.21
        const index = (previous + 1 + Math.floor(rand() * 17)) % 18
        previous = index
        fan(x, d, y, index, row)
      }
    }
    for (let i = -3; i <= FINISH + 9; i++) {
      const x = side * width(i),
        x2 = side * width(i + 1)
      const y = ground(x, i),
        y2 = ground(x2, i + 1)
      const h = 0.85 + 0.06 * Math.sin(i * 0.7)
      net.add(
        [x, y + 0.045, -i],
        [x2, y2 + 0.045, -i - 1],
        [x, y + h, -i],
        [x2, y2 + 0.85 + 0.06 * Math.sin((i + 1) * 0.7), -i - 1],
        white,
        0,
        0,
        1,
        1,
        0.6,
      )
      if (i % 3 === 0) box([x, y + 0.51, -i], [0.047, 1.08, 0.047], 0x3d3731)
      for (const offset of [-0.65, 0.9, 2.3]) {
        const near = offset === -0.65,
          outer = offset === 2.3
        const at = (d: number, across: number): P => {
          const px = side * (width(d) + across)
          return [px, ground(px, d) + 0.056, -d]
        }
        const span = near ? 1.55 : outer ? 2.5 : 1.4
        shade.add(
          at(i, offset),
          at(i + 1, offset),
          at(i, offset + span),
          at(i + 1, offset + span),
          white,
          0,
          near ? 0 : 0.5,
          1,
          outer ? 1 : 0.5,
        )
      }
      if (i % 14 === (side === 1 ? 4 : 0)) {
        const fx = x + 0.96 * side,
          fy = ground(fx, i) + range(2.7, 3.42)
        box([fx, fy - 1.24, -i], [0.033, 2.5, 0.033], 0xc2b097)
        const offset = (Math.floor(i / 14) + (side === 1 ? 1 : 0)) % 3 === 0 ? 0.5 : 0
        for (let j = 0; j < 18; j++) {
          const pt = (k: number, h: number): P => [fx - 0.047 * k, fy + h - 0.003 * k, -i + 0.024 * k]
          flags.add(
            pt(j, -0.56),
            pt(j + 1, -0.56),
            pt(j, 0),
            pt(j + 1, 0),
            white,
            offset + 0.003 + (0.494 * j) / 18,
            0,
            offset + 0.003 + (0.494 * (j + 1)) / 18,
            1,
            0.87,
          )
        }
      }
    }
  }
  const clay = ground(0, FINISH + 11)
  for (let i = 0; i < 96; i++) {
    const x = range(-94, 94),
      d = range(120, 198)
    const y = clay - (d - 110) * 0.16 + range(-3, 4)
    foliage(x, d, y, range(7, 21))
  }
  // Soft contact under the catchers follows the cross-slope, so no
  // full-width planar shadow floats over the concave finish.
  for (let j = -36; j < 36; j++)
    for (let layer = 0; layer < 2; layer++) {
      const corner = (i: number, k: number): P => {
        const x = i * 0.5,
          d = FINISH + 9.84 + k * 1.73
        return [x, ground(x, d) + 0.055, -d]
      }
      shade.add(
        corner(j, layer),
        corner(j + 1, layer),
        corner(j, layer + 1),
        corner(j + 1, layer + 1),
        white,
        0,
        layer * 0.5,
        1,
        (layer + 1) * 0.5,
      )
    }
  for (let row = 0; row < 4; row++)
    for (let i = 0; i < 72; i++) {
      const x = (i - 36) * 0.49 + range(-0.07, 0.07),
        d = FINISH + 11 + row * 0.61
      fan(x, d, ground(x, d) - 0.115 + row * 0.155, Math.floor(rand() * 18), row)
    }
  tree.anisotropy = 2
  beech.display(scene, tree, clock)
  crowd.display(scene, separateFans(fans), clock, celebration)
  const shadow = shade.build(
    scene,
    paint(16, 128, (c) => {
      const gradient = c.createLinearGradient(0, 0, 0, 128)
      gradient.addColorStop(0, 'rgba(19,27,14,0)')
      gradient.addColorStop(0.5, 'rgba(19,27,14,.6)')
      gradient.addColorStop(1, 'rgba(19,27,14,0)')
      c.fillStyle = gradient
      c.fillRect(0, 0, 16, 128)
    }),
    0,
  )
  shadow.material.transparent = true
  shadow.material.depthWrite = false
  const cloth = flags.build(scene, flagTex)
  cloth.material.onBeforeCompile = (shader) => {
    shader.uniforms.clock = clock
    shader.vertexShader =
      'uniform float clock;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float travel=fract(uv.x*2.);
        float phase=clock*5.3-position.z*.7-travel*9.+uv.y*.64;
        transformed.z += travel*(.145*sin(phase)+.078*sin(phase*1.68));
        transformed.y += travel*(.073*cos(phase)+.04*sin(phase*2.));
        transformed.x += .072*travel*cos(phase);
        vColor.rgb *= .84+.16*sin(phase);
      `,
      )
  }
  const meshTex = paint(256, 192, (c) => {
    c.fillStyle = '#f85a1b'
    for (let k = 0; k <= 256; k += 16) c.fillRect(k, 0, 3, 192)
    for (let k = 0; k <= 192; k += 16) c.fillRect(0, k, 256, 4)
    c.fillRect(0, 0, 256, 11)
  })
  net.build(scene, meshTex, 0.27)
  for (const side of [-1, 1]) {
    const x = side * width(FINISH),
      y = ground(x, FINISH)
    box([x, y + 2.28, -FINISH], [0.114, 4.67, 0.114], 0xeee5cc)
  }
  const banner = paint(1536, 96, (c) => {
    c.fillStyle = '#17251f'
    c.fillRect(0, 0, 1536, 96)
    c.fillStyle = '#ffc431'
    c.fillRect(0, 89, 1536, 7)
    c.textAlign = 'center'
    c.font = 'bold 73px Anton, sans-serif'
    c.fillStyle = '#fffbe8'
    c.fillText('F  I  N  I  S  H', 768, 73, 450)
    for (const start of [0, 1008])
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 22; i++) {
          if ((i + j) % 2 === 0) c.fillRect(start + i * 24, j * 22, 24, 22)
        }
  })
  const finish = new Sheet()
  const end = (side: number, h: number): P => [
    side * width(FINISH),
    ground(side * width(FINISH), FINISH) + h,
    -FINISH,
  ]
  finish.add(end(-1, 3.47), end(1, 3.47), end(-1, 4.62), end(1, 4.62), white)
  // The finish camera looks back uphill. Print the banner on both faces.
  const tape = finish.build(scene, banner)
  tape.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      vec2 lettering=vMapUv;
      if (!gl_FrontFacing) lettering.x=1.-lettering.x;
      diffuseColor*=texture2D(map,lettering);
    `,
    )
  }
  const chalk = new Sheet()
  for (let i = -40; i < 40; i++) {
    const point = (k: number, t: number): P => [k * 0.25, ground(k * 0.25, FINISH + t) + 0.075, -FINISH - t]
    chalk.add(point(i, 0), point(i + 1, 0), point(i, 0.25), point(i + 1, 0.25), white)
  }
  chalk.build(
    scene,
    paint(32, 32, (c) => {
      c.fillStyle = '#faf6dc'
      c.fillRect(0, 0, 32, 32)
    }),
  )
  // Rubble limestone, staggered slate courses and weather staining under
  // the eaves. Both surfaces share a single atlas and one geometry.
  const buildings = new Sheet()
  const stone = paint(1024, 1024, (c) => {
    for (let layer = 0; layer < 2; layer++) {
      c.save()
      c.translate(0, layer * 512)
      c.fillStyle = layer ? '#332f2a' : '#88785f'
      c.fillRect(0, 0, 1024, 512)
      const rowHeight = layer ? 32 : 18
      for (let j = 0; j < 512; j += rowHeight) {
        for (let i = -range(12, 55); i < 1024;) {
          const size = layer ? 27 : Math.floor(range(27, 65))
          const h = layer ? range(24, 36) : range(35, 43)
          c.fillStyle = layer ? `hsl(${h},9%,${range(23, 35)}%)` : `hsl(${h},24%,${range(53, 73)}%)`
          c.fillRect(i, j, size - 1, rowHeight - 1)
          c.fillStyle = 'rgba(255,245,213,.20)'
          c.fillRect(i, j, size - 1, 1)
          c.fillStyle = 'rgba(26,20,15,.27)'
          c.fillRect(i, j + rowHeight - 3, size - 1, 2)
          i += size
        }
      }
      for (let i = 0; i < 12000; i++) {
        c.fillStyle = rand() < 0.5 ? 'rgba(48,27,14,.098)' : 'rgba(255,250,216,.097)'
        c.fillRect(rand() * 1024, rand() * 510, range(0.5, 5), range(0.5, 2.4))
      }
      if (!layer) {
        const eaves = c.createLinearGradient(0, 0, 0, 512)
        eaves.addColorStop(0, 'rgba(16,14,11,.8)')
        eaves.addColorStop(0.11, 'rgba(36,20,8,0)')
        eaves.addColorStop(0.67, 'rgba(16,14,11,0)')
        eaves.addColorStop(1, 'rgba(26,29,11,.48)')
        c.fillStyle = eaves
        c.fillRect(0, 0, 1024, 512)
      }
      c.restore()
    }
  })
  for (const [x, d, w] of [
    [-15, 113, 12],
    [0.2, 109, 14],
    [16, 115, 10],
  ]) {
    const y = ground(x, d) - 0.65,
      front = -d + 3.5
    const tint = new T.Color(x < 0 ? 0xdbcdb8 : x > 10 ? 0xe9dcbf : 0xfff6e2)
    box([x, y + 2.72, -d], [w, 5.45, 7], 0xb8a88c)
    buildings.add(
      [x - w / 2, y, front + 0.01],
      [x + w / 2, y, front + 0.01],
      [x - w / 2, y + 5.44, front + 0.01],
      [x + w / 2, y + 5.44, front + 0.01],
      tint,
      0,
      0.504,
      1,
      0.996,
    )
    box([x, y + 7.96, -d], [w + 0.74, 0.18, 0.31], 0x716357)
    // Segment the gutter where dormers project through the eaves.
    let left = x - w / 2 - 0.3
    for (const right of [x - w * 0.31 - 0.87, x - 0.87, x + w * 0.31 - 0.87, x + w / 2 + 0.3]) {
      box([(left + right) * 0.5, y + 5.17, front + 0.24], [right - left, 0.13, 0.16], 0x37362e)
      left = right + 1.74
    }
    for (const side of [-1, 1]) {
      const ex = x + side * (w / 2 + 0.014)
      const eave = -d + side * 3.73
      buildings.add(
        [ex, y, -d - 3.5],
        [ex, y, -d + 3.5],
        [ex, y + 5.42, -d - 3.5],
        [ex, y + 5.42, -d + 3.5],
        tint,
        0,
        0.504,
        0.55,
        0.996,
      )
      buildings.add(
        [ex, y + 5.4, -d - 3.5],
        [ex, y + 5.4, -d + 3.5],
        [ex, y + 7.86, -d],
        [ex, y + 7.86, -d],
        tint,
        0,
        0.504,
        0.55,
        0.768,
      )
      buildings.add(
        [x - w / 2 - 0.32, y + 5.27, eave],
        [x + w / 2 + 0.32, y + 5.27, eave],
        [x - w / 2 - 0.32, y + 7.95, -d],
        [x + w / 2 + 0.32, y + 7.95, -d],
        tint,
        0,
        0.004,
        1,
        0.496,
      )
      box([x, y + 6.44, -d + side * 1.82], [w + 0.5, 0.18, 4.58], 0x504b44, side * 0.62)
      box([ex - side * 0.18, y + 2.56, front + 0.13], [0.1, 5.22, 0.11], 0x38392e)
      for (let n = 0; n < 16; n++)
        box(
          [ex - side * 0.135, y + 0.165 + n * 0.33, front + 0.044],
          [n % 2 ? 0.31 : 0.54, 0.297, 0.14],
          n % 2 ? 0xbca989 : 0xd4c4a7,
        )
      const cx = x + side * (w / 2 - 1)
      box([cx, y + 7.45, -d], [0.9, 2.7, 0.88], 0x92583e)
      box([cx, y + 8.74, -d], [1.07, 0.22, 1.04], 0x724730)
      for (const s of [-1, 1]) {
        box([cx + 0.19 * s, y + 9, -d], [0.24, 0.61, 0.24], 0xae6646)
        box([cx + 0.19 * s, y + 9.31, -d], [0.3, 0.12, 0.3], 0x85472f)
      }
    }
    for (const k of [-1, 0, 1]) {
      const wx = x + 0.31 * w * k
      box([wx, y + 5.68, -d + 2.74], [1.76, 2.18, 1.8], 0xb29e7c)
      box([wx, y + 6.82, -d + 2.69], [2, 0.17, 2.35], 0x38352f)
      box([wx, y + 6.68, front + 0.24], [1.94, 0.13, 0.16], 0xede2c7)
      for (const dy of [2.25, 5.65]) {
        if (k === 0 && dy === 2.25) {
          box([wx, y + 1.75, front + 0.16], [1.67, 3.1, 0.24], 0xe3d2b0)
          box([wx, y + 1.68, front + 0.3], [1.38, 2.95, 0.1], 0x2e463a)
          box([wx, y + 2.88, front + 0.38], [1.18, 0.31, 0.09], 0x9ea59d)
          box([wx, y + 3.36, front + 0.33], [1.96, 0.16, 0.74], 0x453e33)
          continue
        }
        box([wx, y + dy, front + 0.14], [1.56, 1.83, 0.21], 0x4c4435)
        box([wx, y + dy, front + 0.2], [1.42, 1.76, 0.13], 0xf0e9d5)
        box([wx, y + dy - 0.95, front + 0.25], [1.72, 0.14, 0.47], 0xe4d5b5)
        for (const ox of [-1, 1])
          for (const oy of [-1, 1]) {
            box(
              [wx + 0.315 * ox, y + dy + oy * 0.39, front + 0.28],
              [0.565, 0.7, 0.04],
              oy > 0 ? 0x516168 : 0x293a3e,
            )
            box([wx + 0.315 * ox, y + dy + oy * 0.39, front + 0.31], [0.565, 0.032, 0.025], 0xd8ceb9)
          }
      }
    }
  }
  buildings.build(scene, stone)
  const structures = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshStandardMaterial({ roughness: 0.92 }),
    cubes.length,
  )
  const o = new T.Object3D()
  cubes.forEach(({ p, s, c, angle }, i) => {
    o.position.set(...p)
    o.rotation.x = angle
    o.scale.set(...s)
    o.updateMatrix()
    structures.setMatrixAt(i, o.matrix)
    structures.setColorAt(i, new T.Color(c))
  })
  structures.castShadow = structures.receiveShadow = true
  scene.add(structures)
  return (t: number, celebrationSeconds = -1) => {
    clock.value = t
    celebration.value = celebrationSeconds
  }
}
