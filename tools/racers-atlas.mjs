// Offline atlas packer for the CC0 MakeHuman system asset pack.
// Run node tools/racers-atlas.mjs /path/to/source
import sharp from 'sharp'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const source = resolve(process.argv[2])
const mesh = readFileSync('public/racers/runner.glb')
const end = 20 + mesh.readUInt32LE(12)
const gltf = JSON.parse(mesh.toString('utf8', 20, end))
const chunk = mesh.subarray(end + 8)
function read(index) {
  const a = gltf.accessors[index]
  const { byteOffset, byteLength } = gltf.bufferViews[a.bufferView]
  return new Uint16Array(chunk.buffer, chunk.byteOffset + byteOffset, byteLength / 2)
}
// Only retain skin UVs used by the dressed mesh.
const {
  primitives: [body],
  extras: { parts },
} = gltf.meshes[0]
const uv = read(body.attributes.TEXCOORD_0)
const inds = read(body.indices)
const pt = (i) => [0, 1].map((j) => ((uv[2 * inds[i] + j] * 2048) / 65535).toFixed(1)).join(',')
let path = ''
for (let i = 0; i < parts[0][1]; i += 3) path += 'M' + pt(i) + 'L' + pt(i + 1) + ' ' + pt(i + 2) + 'Z'
const mask = Buffer.from(
  `<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg"><path d="${path}" fill="white" stroke="white" stroke-width="6" stroke-linejoin="round"/></svg>`,
)
const tiles = []
async function pack(pattern, left, top, size, isBody = false) {
  const data = execFileSync('unzip', ['-p', source + '/mh.zip', pattern], { maxBuffer: 32e6 })
  const tile = sharp(data).resize(size, size, { fit: 'fill' }).ensureAlpha()
  if (isBody) tile.composite([{ input: mask, blend: 'dest-in' }])
  tiles.push({ input: await tile.png().toBuffer(), left, top })
}
await pack('skins/young_caucasian_male/*_diffuse.png', 0, 0, 1024, true)
await pack('clothes/male_casualsuit06/*_ao.png', 1024, 0, 1024)
await pack('clothes/shoes05/*_diffuse.png', 0, 1024, 512)
await pack('eyes/materials/brown_eye.png', 512, 1024, 256)
await pack('eyebrows/eyebrow007/*.png', 768, 1024, 256)
for (const [i, hair] of ['short02', 'short04', 'afro01', 'short01'].entries()) {
  await pack('hair/' + hair + '/*_diffuse.png', i * 512, 1536, 512)
}
await sharp({ create: { width: 2048, height: 2048, channels: 4, background: '#00000000' } })
  .composite(tiles)
  .webp({ quality: 89, alphaQuality: 87 })
  .toFile('public/racers/kit.webp')

// Preserve the baked fabric wrinkles on the jersey and shorts. The other
// quadrants have a flat tangent-space normal.
const cloth = execFileSync('unzip', ['-p', source + '/mh.zip', 'clothes/male_casualsuit06/*_normal.png'], {
  maxBuffer: 32e6,
})
await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#8080ff' } })
  .composite([{ input: await sharp(cloth).resize(512, 512).png().toBuffer(), left: 512, top: 0 }])
  .webp({ quality: 95 })
  .toFile('public/racers/fabric.webp')
