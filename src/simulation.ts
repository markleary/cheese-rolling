import RAPIER from '@dimforge/rapier3d-compat'
import { Quaternion } from 'three'
import { FINISH, ground, width, cover } from './hill'

export interface Input {
  forward: number
  steer: number
  sprint: boolean
  jump: boolean
}
export type Mode = 'idle' | 'run' | 'jump' | 'fall' | 'finish'
type Vector = { x: number; y: number; z: number }
type Rotation = Vector & { w: number }
const DT = 1 / 120
const ZERO = { x: 0, y: 0, z: 0 }
const IDENTITY = { ...ZERO, w: 1 }
const neutral: Input = { forward: 0, steer: 0, sprint: false, jump: false }
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x))
const move = (v: number, goal: number, change: number) => v + clamp(goal - v, -change, change)
const magnitude = (v: Vector) => Math.hypot(v.x, v.y, v.z)
const yaw = (a: number) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) })
const orientation = (q: Rotation) => new Quaternion(q.x, q.y, q.z, q.w)

function randomSequence(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

// Sample once for both foot placement and the collision mesh. z is negative
// down-course. The extra turf behind each line allows a natural run-out.
const across = 48,
  behind = 6,
  stride = across * 2 + 1
const rows = Math.ceil((FINISH + behind + 36) * 2) + 1
let course: { vertices: Float32Array; indices: Uint32Array } | undefined

function addTurf(world: RAPIER.World) {
  if (!course) {
    const vertices = new Float32Array(stride * rows * 3)
    const indices = new Uint32Array((stride - 1) * (rows - 1) * 6)
    let k = 0
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < stride; c++) {
        const x = (c - across) / 2,
          d = r / 2 - behind
        const i = r * stride + c
        vertices.set([x, ground(x, d), -d], i * 3)
        if (c === stride - 1 || r === rows - 1) continue
        indices.set([i, i + 1, i + stride, i + stride, i + 1, i + stride + 1], k)
        k += 6
      }
    }
    course = { vertices, indices }
  }
  const { vertices, indices } = course
  const shape = RAPIER.ColliderDesc.trimesh(vertices, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
  return world.createCollider(shape.setFriction(0.67).setRestitution(0.08))
}

// Match the orange net faces, including the sags between posts. A low
// coefficient of restitution models impact absorbed by the flexible mesh.
function addNets(world: RAPIER.World) {
  for (const side of [-1, 1]) {
    const vertices: number[] = [],
      indices: number[] = []
    for (let d = -3; d <= FINISH + 10; d++) {
      const x = side * width(d),
        y = height(x, d)
      const i = vertices.length / 3
      vertices.push(x, y - 0.12, -d, x, y + 0.85 + 0.06 * Math.sin(d * 0.7), -d)
      if (i) indices.push(i - 2, i, i - 1, i - 1, i, i + 1)
    }
    const wall = RAPIER.ColliderDesc.trimesh(
      new Float32Array(vertices),
      new Uint32Array(indices),
      RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED,
    )
    world.createCollider(wall.setFriction(0.22).setRestitution(0.16))
  }
}

function height(x: number, d: number) {
  const vx = clamp(x * 2 + across, 0, stride - 1.0001)
  const vd = clamp((d + behind) * 2, 0, rows - 1.0001)
  const i = (Math.floor(vd) * stride + Math.floor(vx)) * 3 + 1
  const a = vx % 1,
    b = vd % 1,
    h = course!.vertices
  const j = i + stride * 3
  return a + b < 1
    ? (1 - a - b) * h[i] + a * h[i + 3] + b * h[j]
    : (a + b - 1) * h[j + 3] + (1 - a) * h[j] + (1 - b) * h[i + 3]
}

// 30 cm including the protective rim. Use the same radius to start at rolling speed.
export const radius = 0.15,
  halfDepth = 0.038
class Wheel {
  private readonly body: RAPIER.RigidBody
  private readonly rind: RAPIER.Collider
  pos: Vector
  rot: Rotation = IDENTITY
  speed = 0
  impact = 0
  finishTime: number | null = null

  constructor(world: RAPIER.World, random: () => number) {
    this.pos = { x: 0, y: ground(0, 1.3) + radius + 0.012, z: -1.3 }
    const toss = (random() - 0.5) * 0.07
    const release = 3.8 + random() * 1.2
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, this.pos.y, this.pos.z)
        .setRotation(yaw(toss))
        .setLinvel(-release * toss, -0.25, -release)
        .setAngvel({ x: -release / radius, y: 0, z: (release * toss) / radius })
        .setCcdEnabled(true)
        .setAngularDamping(0.009)
        .setLinearDamping(0.014),
    )
    // Rapier cylinders are Y-aligned. Rotate the collider, so the visible
    // double Gloucester and the rigid body both have their axle on local X.
    this.rind = world.createCollider(
      RAPIER.ColliderDesc.roundCylinder(halfDepth - 0.006, radius - 0.006, 0.006)
        .setRotation({ ...ZERO, z: -Math.SQRT1_2, w: Math.SQRT1_2 })
        .setMass(4)
        .setFriction(0.77)
        .setRestitution(0.28)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max),
      this.body,
    )
  }

  update(time: number) {
    const v = this.body.linvel()
    this.pos = this.body.translation()
    this.rot = this.body.rotation()
    this.impact = Math.max(this.impact - DT * 4, clamp((this.speed - magnitude(v) - 0.1) / 2))
    this.speed = magnitude(v)
    const d = -this.pos.z
    if (this.finishTime === null && d >= FINISH) this.finishTime = time
    if (d < FINISH && this.pos.y - height(this.pos.x, d) < 0.5) {
      // Wet clay absorbs bounce and gives the rind less purchase.
      const grass = cover(this.pos.x, d)
      this.rind.setFriction(0.36 + 0.43 * grass)
      this.rind.setRestitution(0.17 + 0.13 * grass)
    }
    // Simulate the catchers outside the public course.
    const side = Math.sign(this.pos.x)
    const limit = width(d) - 0.08
    if (Math.abs(this.pos.x) > limit && d < FINISH) {
      this.pos.x = limit * side
      this.body.setTranslation(this.pos, true)
      if (v.x * side > 0) {
        this.impact = clamp((v.x * side) / 5)
        this.body.setLinvel({ x: -0.44 * v.x, y: v.y, z: v.z * 0.93 }, true)
      }
    }
    if (d > FINISH + 1) {
      this.body.setLinearDamping(4)
      this.body.setAngularDamping(5)
    }
    if (d > FINISH + 12 || (d > FINISH && Math.abs(this.pos.x) > width(d) + 1)) {
      this.body.setLinvel(ZERO, true)
      this.body.setEnabled(false)
    }
  }
}

const stand = { half: 0.635, radius: 0.255 }
const tuck = { half: 0.28, radius: 0.32 }

export class Runner {
  pos: Vector
  rot: Rotation = IDENTITY
  velocity: Vector = ZERO
  mode: Mode = 'idle'
  speed = 0
  stamina = 1
  exhausted = false
  balance = 1
  grip = 1
  turn = 0
  place = 1
  falls = 0
  finishTime: number | null = null
  impact = 0
  airTime = 0

  private readonly body: RAPIER.RigidBody
  private readonly torso: RAPIER.Collider
  private readonly head: RAPIER.Collider
  private readonly random: () => number
  readonly index: number
  private readonly reaction: number
  private readonly pace: number
  private readonly nerve: number
  private readonly preferredLine: number
  private readonly phase: number
  private readonly weight: number
  private readonly footing: number
  private jumpDown = false
  private jumpBuffer = 0
  private hopCooldown = 0
  private standing = false
  private fallLeft = 0
  private recovery = 0
  private recoveryRotation = new Quaternion()
  private recoveryHeight = 0
  private stopped = false
  private sprinting = false
  private awaitingStart = true
  private wasGrounded = true
  private lineAngle = 0

  constructor(world: RAPIER.World, index: number, seed: number) {
    this.index = index
    this.random = randomSequence(seed ^ Math.imul(index + 1, 0x9e3779b1))
    const offset = index === 0 ? 0 : Math.ceil(index / 2) * (index % 2 ? -1 : 1)
    const x = (offset + (index ? 0.16 * (this.random() - 0.5) : 0)) * Math.min(1.05, (width(0) - 0.8) / 8)
    const d = index ? -0.68 * this.random() : -1.35
    this.pos = { x, y: height(x, d) + 0.91, z: -d }
    this.place = index ? index : 16
    this.weight = 63 + 23 * this.random()
    this.phase = Math.PI * 2 * this.random()
    this.reaction = index ? 0.01 + 0.24 * this.random() : 0
    this.pace = index ? 0.82 + 0.177 * this.random() : 1
    this.nerve = this.random()
    this.footing = index ? 0.78 + this.random() * 0.5 : 1
    this.preferredLine = x / width(0)
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, this.pos.y, -d)
        .lockRotations()
        .lockTranslations()
        .setCanSleep(false),
    )
    this.torso = world.createCollider(
      RAPIER.ColliderDesc.capsule(stand.half, stand.radius)
        .setFriction(0)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setMass(this.weight)
        .setRestitution(0.02),
      this.body,
    )
    this.head = world.createCollider(
      RAPIER.ColliderDesc.ball(0.15)
        .setTranslation(0, 0.59, -0.15)
        .setMass(5)
        .setEnabled(false)
        .setFriction(0.5),
      this.body,
    )
  }

  private decide(time: number, runners: Runner[]): Input {
    const d = -this.pos.z,
      x = this.pos.x
    // Aim through gaps a few strides ahead. Each athlete favours one side
    // and has their own decision threshold for pushing on tired legs.
    const lane = this.preferredLine * width(d + 5) * 0.73
    let goal = lane + 1.8 * Math.sin(d * 0.1 + this.phase) + 0.8 * Math.sin(time + this.phase * 2)
    const look = d + clamp(-this.velocity.z * 0.45, 1, 5)
    goal += 0.85 * (cover(x + 1, look) - cover(x - 1, look))
    let obstacle = false
    for (const other of runners) {
      if (other === this || other.finishTime !== null) continue
      const gap = this.pos.z - other.pos.z,
        separation = x - other.pos.x
      if (gap < -0.15 || gap > 4 || Math.abs(separation) > 1.25) continue
      const direction = separation < 0 ? -1 : 1
      goal += direction * (1.25 - Math.abs(separation)) * (4 - gap) * 0.68
      if (gap > 1 && other.mode === 'fall' && Math.abs(separation) < 0.65) obstacle = true
    }
    const aggressive = this.nerve > 0.52
    const finalDash = d > FINISH - 16
    const push =
      this.stamina > (this.sprinting ? 0.12 : 0.45) &&
      (this.balance > (this.sprinting ? 0.28 : 0.58) || aggressive) &&
      (Math.sin(time * 1.25 + this.phase) > -0.3 || this.nerve > 0.27)
    return {
      forward: 1,
      steer: clamp((goal - x) * 0.58 - this.velocity.x * 0.1, -1, 1),
      sprint: push || finalDash || (time < 2.1 && this.nerve > 0.15),
      jump: obstacle || (aggressive && d > 14 && this.random() < DT * 0.088),
    }
  }

  private tumble(severity: number) {
    this.falls++
    this.balance = 0
    this.mode = 'fall'
    this.sprinting = false
    this.impact = clamp(severity, 0.4)
    this.fallLeft = 0.96 + 0.48 * this.random() + 0.45 * severity
    this.torso.setHalfHeight(tuck.half)
    this.torso.setRadius(tuck.radius)
    this.torso.setMass(this.weight - 5)
    this.torso.setRestitution(0.24)
    this.torso.setFriction(0.53 * this.grip)
    this.head.setEnabled(true)
    this.body.lockRotations(false, true)
    this.body.setRotation(this.rot, true)
    this.body.setAngularDamping(0.26)
    this.body.setLinearDamping(0.36)
    const v = this.velocity
    const spin = clamp(this.speed * 0.78, 4.5, 10)
    // A snagged foot converts downhill momentum into forward rotation.
    this.body.setAngvel(
      { x: -spin, y: (this.random() - 0.5) * 5, z: -v.x * 0.65 + (this.random() - 0.5) * 7 },
      true,
    )
    this.body.setLinvel({ x: v.x * 0.88, y: v.y * 0.81 + 0.48, z: v.z * 0.84 }, true)
  }

  private roll(brake: boolean, d: number, clearance: number) {
    this.fallLeft -= DT * (brake ? 1.7 : 1)
    if (this.finishTime !== null) this.body.setLinearDamping(2.6)
    if (!this.standing) {
      if (this.fallLeft > 0 || clearance > 1.0) return
      const q = this.rot
      if (q.x * q.x + q.z * q.z > 0.32 && this.fallLeft > -0.42) return
      this.standing = true
      this.recovery = 0
      this.recoveryRotation = orientation(q)
      this.recoveryHeight = clearance
      this.head.setEnabled(false)
      this.body.setAngvel(ZERO, true)
      this.body.lockRotations(true, true)
      this.body.setRotation(IDENTITY, true)
      this.body.setAngularDamping(0)
      this.body.setLinearDamping(0)
      this.torso.setFriction(0)
      this.torso.setRestitution(0.02)
      this.torso.setMass(this.weight)
      this.torso.setRadius(stand.radius)
    }
    this.recovery = Math.min(1, this.recovery + DT / 0.3)
    const u = this.recovery * this.recovery * (3 - 2 * this.recovery)
    const extension = this.recoveryHeight * (1 - u) + 0.91 * u
    this.torso.setHalfHeight(Math.max(0.05, extension - 0.28))
    const { x, z } = this.pos
    // As the athlete pushes off the ground, raise the hips and extend
    // the collision capsule at the same rate.
    this.body.setTranslation({ x, y: height(x, d) + extension, z }, true)
    const q = this.recoveryRotation.clone().slerp(new Quaternion(), u)
    this.rot = { x: q.x, y: q.y, z: q.z, w: q.w }
    if (this.recovery >= 1) {
      this.mode = 'run'
      this.standing = false
      this.balance = 0.87
      this.torso.setHalfHeight(stand.half)
      this.torso.setMass(this.weight)
      this.airTime = 0
      this.wasGrounded = true
    }
  }

  prepare(time: number, input: Input, runners: Runner[]) {
    if (this.stopped || time < this.reaction) return
    if (this.awaitingStart) {
      this.awaitingStart = false
      this.body.lockTranslations(false, true)
    }
    const { x, z, y } = this.pos,
      d = -z
    const base = height(x, d),
      clearance = y - base
    const v = this.velocity
    const finished = this.finishTime !== null
    // Use the same grass and exposed-clay mask as the terrain shader.
    // Slick patches impair braking and direction changes most at speed.
    const clay = 1 - cover(x, d)
    this.grip = 1 - 0.22 * clay
    if (finished) input = { ...neutral, forward: -1 }
    else if (this.index) input = this.decide(time, runners)
    const brake = input.forward < 0
    this.impact = Math.max(0, this.impact - DT * 3.6)
    if (this.mode === 'fall') {
      if (!this.standing) this.torso.setFriction(0.53 * this.grip)
      this.roll(brake, d, clearance)
      return
    }
    // Estimate the local grade along the next stride, and convert target
    // running speeds along the surface into horizontal speeds.
    const grade = height(x, d - 0.5) - height(x, d + 0.5)
    const camber = height(x + 0.5, d) - height(x - 0.5, d)
    const normalLength = Math.hypot(1, grade, camber)
    const grounded = clearance <= stand.half + stand.radius * normalLength + 0.078 && this.hopCooldown < 0.49
    const speed = this.speed
    if (input.jump && !this.jumpDown) this.jumpBuffer = 0.14
    this.jumpDown = input.jump
    this.hopCooldown = Math.max(0, this.hopCooldown - DT)
    this.jumpBuffer -= DT
    this.airTime = grounded ? 0 : this.airTime + DT
    if (grounded && !this.wasGrounded) {
      const hard = Math.max(0, (-v.y + camber * v.x + grade * v.z) / normalLength)
      this.impact = clamp((hard - 1) / 4)
      this.balance = clamp(this.balance - Math.max(0, hard - 2) * 0.18)
    }
    this.wasGrounded = grounded
    const forward = clamp(input.forward)
    const sprint = (this.sprinting = input.sprint && forward > 0.1 && !this.exhausted)
    if (grounded) {
      this.stamina = clamp(this.stamina + DT * (sprint ? -0.152 : brake ? 0.24 : 0.11))
      if (this.stamina < 0.005) this.exhausted = true
      if (this.stamina > 0.34) this.exhausted = false
      // Running out of balance is avoidable by easing off before a dip,
      // a high-speed turn or a heavy landing. AI uses the same rules.
      const risk = Math.max(0, grade - 0.28) * 0.36 + Math.abs(v.x) * 0.057
      const loss =
        (clamp((speed - 6.8) / 3) * (risk + 0.061 + 0.06 * clay + (1 - this.stamina) * 0.065)) / this.footing
      const regain = brake ? 0.94 : sprint ? 0 : 0.43
      this.balance = clamp(this.balance + DT * (regain - loss))
      if (this.balance <= 0 && speed > 4 && !finished) {
        this.tumble(0.62)
        return
      }
      if (this.jumpBuffer > 0 && this.hopCooldown <= 0 && this.stamina > 0.11 && !finished) {
        this.jumpBuffer = 0
        this.hopCooldown = 0.72
        this.stamina -= 0.1
        this.body.setLinvel({ x: v.x, y: v.y + 3.65, z: v.z - 0.62 }, true)
        this.mode = 'jump'
        return
      }
    }
    this.turn += (input.steer - this.turn) * 0.12
    const run = (6.3 + clamp(grade) * 1.82) * this.pace * (this.exhausted ? 0.88 : 1)
    const target = (run + (sprint ? 3.15 : 0)) * forward
    const lateral = clamp(input.steer, -1, 1) * (2.15 + 0.22 * target)
    let vx = move(v.x, lateral, (grounded ? 10.3 * this.grip : 1.5) * DT)
    let vz = v.z
    let vy = v.y
    if (grounded) {
      let accel = sprint ? 7.8 : 6.3
      if (finished) accel = 9.7 + this.nerve * 9
      else if (!forward) accel = brake ? 15 : 8
      const desired = (-target * (1 - 0.09 * Math.abs(this.turn))) / Math.hypot(1, grade)
      vz = move(v.z, desired, accel * this.grip * DT)
      // Ground reaction under the foot cancels gravity at a standstill.
      // Airborne bodies receive only gravity and the small lateral assist.
      const foot = camber * vx + grade * vz
      vy = move(vy, foot, 0.19)
      if (Math.abs(vz - desired) < 0.03) vy += 9.81 * DT
      if (!forward && Math.abs(vz) < 0.12 && Math.abs(vx) < 0.12) {
        vx = vz = 0
        vy = clearance > stand.half + stand.radius * normalLength + 0.012 ? 0 : 9.81 * DT
      }
    }
    this.body.setLinvel({ x: vx, y: vy, z: vz }, true)
    this.lineAngle += (Math.atan2(-vx, Math.max(3, -vz)) - this.lineAngle) * 0.1
    this.rot = yaw(this.lineAngle)
    this.mode =
      !grounded && (this.mode === 'jump' || this.airTime > 0.075) ? 'jump' : speed > 0.35 ? 'run' : 'idle'
    if (
      this.finishTime !== null &&
      grounded &&
      (d >= FINISH + 10 || (time - this.finishTime > 0.38 && speed < 0.4))
    ) {
      this.mode = 'finish'
      this.speed = 0
      this.velocity = ZERO
      this.stopped = true
      this.body.setLinvel(ZERO, true)
      this.body.lockTranslations(true, true)
    }
  }

  update(time: number, world: RAPIER.World, turf: RAPIER.Collider) {
    if (this.stopped || this.awaitingStart) return
    const previous = -this.pos.z
    this.pos = this.body.translation()
    const d = -this.pos.z,
      x = this.pos.x
    const v = this.body.linvel()
    const shock = Math.hypot(v.x - this.velocity.x, v.y - this.velocity.y, v.z - this.velocity.z)
    this.velocity = v
    this.speed = magnitude(v)
    if (this.finishTime === null && d >= FINISH) {
      this.finishTime = time - DT * clamp((d - FINISH) / Math.max(0.0001, d - previous))
    }
    if (this.mode === 'fall' && !this.standing) {
      this.rot = this.body.rotation()
      // A rolling athlete can be clear of the slope even with tucked legs.
      // Only kick up dirt when the torso or head actually contacts the turf.
      this.airTime += DT
      const touch = (m: RAPIER.TempContactManifold) => {
        if (m.numSolverContacts() > 0) this.airTime = 0
      }
      world.contactPair(this.torso, turf, touch)
      if (this.airTime > 0) world.contactPair(this.head, turf, touch)
      this.impact = Math.max(this.impact, clamp((shock - 0.75) / 4))
    } else if (this.mode === 'run' && shock > 1.35) {
      this.balance = clamp(this.balance - (shock - 1.35) * 0.23)
      this.impact = clamp(shock / 5)
    }
    // The crowd closes ranks at the margins. Deflect competitors back
    // into the corridor and penalise especially forceful impacts.
    const edge = width(d) - 0.19
    if (Math.abs(x) > edge) {
      const side = Math.sign(x)
      this.pos.x = side * edge
      this.body.setTranslation(this.pos, true)
      if (v.x * side > 0) {
        if (v.x * side > 1) this.balance = clamp(this.balance - v.x * side * 0.24)
        v.x *= -0.45
        this.body.setLinvel(v, true)
      }
    }
  }
}

let ready: Promise<void> | undefined
export class Race {
  static readonly dt = DT
  readonly dt = DT
  readonly runners: Runner[]
  readonly cheese: Wheel
  time = -1
  private ticks = -1 / DT
  private readonly world: RAPIER.World
  private readonly order: Runner[]
  private readonly turf: RAPIER.Collider

  static async create(seed: number) {
    await (ready ??= RAPIER.init())
    return new Race(seed)
  }

  private constructor(seed: number) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    this.world.timestep = DT
    this.world.maxCcdSubsteps = 3
    this.turf = addTurf(this.world)
    addNets(this.world)
    this.cheese = new Wheel(this.world, randomSequence(seed))
    this.runners = Array.from({ length: 16 }, (_, i) => new Runner(this.world, i, seed))
    this.order = [...this.runners]
  }

  step(input: Input) {
    for (const r of this.runners) r.prepare(this.time, input, this.runners)
    this.world.step()
    this.time = ++this.ticks * DT
    this.cheese.update(this.time)
    for (const r of this.runners) r.update(this.time, this.world, this.turf)
    this.order.sort((a, b) => {
      if (a.finishTime !== null) return b.finishTime !== null ? a.finishTime - b.finishTime : -1
      if (b.finishTime !== null) return 1
      return a.pos.z - b.pos.z
    })
    this.order.forEach((r, i) => {
      r.place = i + 1
    })
  }

  dispose() {
    this.world.free()
  }
}
