import { Euler, MathUtils, Quaternion } from 'three'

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

export function initialPhase(index: number) {
  return (index * 0.381966) % 1
}

export function paceHz(index: number, speed: number) {
  const pace = MathUtils.clamp(speed / 10, 0, 1.1)
  return 1.06 + pace * 1.12 + 0.04 * cos(index * 2.398)
}

// Keep the physics handoff and the skinned renderer on the same GLB-local
// rotations. The renderer reuses its buffer, each new ragdoll gets its own.
export function stridePose(
  index: number,
  phase: number,
  speed: number,
  turn: number,
  grade: number,
  jump: boolean,
  time: number,
): Quaternion[] {
  const local = Array.from({ length: 17 }, () => new Quaternion())
  sampleStride(local, jump ? 'jump' : 'run', index, phase, speed, turn, grade, time)
  return local
}

const euler = new Euler()

export function sampleStride(
  local: Quaternion[],
  mode: 'idle' | 'run' | 'jump' | 'finish',
  index: number,
  phase: number,
  speed: number,
  turn: number,
  grade: number,
  time: number,
  crouch = 0,
) {
  function angle(bone: number, x: number, y = 0, z = 0) {
    local[bone].setFromEuler(euler.set(x, y, z, 'YXZ'))
  }
  const seed = index * 2.398
  const leftLead = index % 3 === 1 ? -1 : 1
  const stance = sin(seed)
  const running = mode === 'run'
  const idle = mode === 'idle'
  const jumping = mode === 'jump'
  const finished = mode === 'finish'
  const recovering = finished && index % 4 === 2
  const glancing = finished && index % 4 === 1
  const breathing = sin(time * 3.6 + seed)
  const incline = Math.atan(grade)
  const pace = MathUtils.clamp(speed / 10, 0, 1.1)
  const stride = 0.47 + 0.53 * pace
  const swing = cos((phase - 0.79) * 2 * PI)
  const twist = running ? swing * 0.15 : idle ? leftLead * (0.14 + 0.09 * stance) : 0
  const lean = jumping
    ? 0.26
    : idle
      ? 0.4 + 0.15 * stance + breathing * 0.018
      : running
        ? MathUtils.lerp(0.11 + pace * 0.15 - incline * 0.22, 0.91, crouch)
        : recovering
          ? 0.77 + 0.055 * breathing
          : 0.074 + 0.046 * breathing + 0.055 * stance
  angle(0, 0, -twist * 0.55, running ? 0.035 * sin(phase * 2 * PI) : 0)
  angle(1, lean * 0.4, twist * 0.7, 0.12 * turn)
  angle(2, lean * 0.6, twist * 0.85 + (glancing ? 0.44 * leftLead : 0), 0.075 * turn)
  angle(3, incline * 0.44 - lean * 0.66, 0.05 * sin(seed + time * 2))
  angle(
    4,
    recovering ? 0.42 : 0.03 + 0.014 * breathing,
    -turn * 0.26 +
      (idle || finished ? 0.16 : 0.047) * cos(time * 1.5 + seed) +
      (glancing ? 0.72 * leftLead : 0),
  )
  let supported = 0
  for (let j = 0; j < 2; j++) {
    const sign = j ? -1 : 1
    const lead = sign * leftLead > 0
    const base = 5 + j * 6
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
      if (crouch > 0) {
        // Plant the leading foot and bring the arms forwards for balance
        // as the simulation raises the pelvis off the ground.
        hip = MathUtils.lerp(hip, lead ? 1.53 : 0.67, crouch)
        knee = MathUtils.lerp(knee, lead ? 1.72 : 2.1, crouch)
        pitch = MathUtils.lerp(pitch, incline + (lead ? 0 : 0.54), crouch)
        reach = MathUtils.lerp(reach, 0.92, crouch)
        elbow = MathUtils.lerp(elbow, 0.53, crouch)
        spread = MathUtils.lerp(spread, 0.51, crouch)
        legSpread = MathUtils.lerp(legSpread, 0.16, crouch)
      }
    } else if (jumping) {
      hip = lead ? 1.38 : 0.23
      knee = lead ? 1.37 : 1.58
      pitch = lead ? 0.12 : 0.96
      reach = lead ? -0.74 : 0.57
      elbow = 0.86
      spread = 1.02 + 0.2 * wave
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
        knee = Math.acos(MathUtils.clamp(k, -1, 1))
        hip = Math.atan2(ankleZ, y) + Math.atan2(0.437 * sin(knee), 0.424 + 0.437 * cos(knee))
      }
      supported = Math.max(supported, Math.min(limit, support))
    }
    // The source rig is in an A pose, with slightly bent knees and elbows.
    angle(base, -hip + 0.082, -0.04 * sign, (legSpread - 0.101) * sign)
    angle(base + 1, knee - 0.109)
    angle(base + 2, pitch + hip - knee + 0.027)
    angle(base + 3, -reach, -0.21 * sign, (spread - 0.718) * sign)
    angle(base + 4, -(elbow - 0.81) * 0.75, -(elbow - 0.81) * sign * 0.65, -sign * 0.025)
    angle(base + 5, -0.12, -0.33 * sign, 0.08 * sign)
  }
  const bob = 0.036 * (1 - cos((phase - 0.103) * 4 * PI))
  if (jumping) return undefined
  return running ? MathUtils.clamp(supported + bob, 0.85, 0.981) : MathUtils.clamp(supported, 0.8, 0.943)
}
