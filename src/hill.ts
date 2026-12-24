import elevation from './elevation.json'

// Metres in a local grid. Positive distance runs down the slope (-world Z).
export const FINISH = 90
const clamp = (a: number) => Math.min(1, Math.max(0, a))
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export function width(d: number) {
  return (
    9.35 +
    1.1 * smooth(0, 13, d) -
    1.92 * smooth(14, 30, d) +
    1.38 * smooth(32, 39, d) -
    1.38 * smooth(40, 52, d) +
    3.4 * smooth(53, 69, d) -
    3.23 * smooth(76, 91, d) +
    0.22 * Math.sin(d / 3)
  )
}

// Environment Agency 1m DTM. Local origin at the estimated brow. The visible
// turf and Rapier share the same bilinear grid and centimetre-scale divots.
export function ground(x: number, d: number) {
  const u = Math.max(0, Math.min(79.9999, x + 40)),
    v = Math.max(0, Math.min(139.9999, d + 15))
  const i = Math.floor(u),
    j = Math.floor(v)
  const a = elevation[j],
    b = elevation[j + 1]
  const y = mix(mix(a[i], a[i + 1], u - i), mix(b[i], b[i + 1], u - i), v - j)
  return (
    y -
    elevation[15][40] +
    smooth(2, 11, d) *
      smooth(92, 78, d) *
      (0.024 * Math.sin(d * 1.88 + x * 0.98) + 0.018 * Math.cos(2.42 * x + 0.71 * d))
  )
}

const mix = (a: number, b: number, f: number) => a + (b - a) * f
function hash(x: number, y: number) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}
export function noise(x: number, d: number) {
  const a = Math.floor(x),
    b = Math.floor(d),
    s = smooth(0, 1, x - a),
    t = smooth(0, 1, d - b)
  return mix(mix(hash(a, b), hash(a + 1, b), s), mix(hash(a, b + 1), hash(a + 1, b + 1), s), t)
}
// The worn centre line is a patchwork of bare clay, flattened grass and tussocks.
export function cover(x: number, d: number) {
  const path = Math.exp(-Math.pow((x - 2.1 * Math.sin(d * 0.13)) * 0.27, 2))
  return smooth(
    0.22,
    0.56,
    noise(x * 0.32, d * 0.23) * 0.53 +
      noise(x * 1.2, d * 0.8) * 0.33 +
      noise(x * 3, d * 2) * 0.14 -
      0.17 * path +
      0.045,
  )
}
