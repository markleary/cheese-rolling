import RAPIER from '@dimforge/rapier3d-compat'
import { Quaternion, Vector3 as V } from 'three'

export interface FallPose {
  local: Quaternion[]
  recovery: number
  contact?: RAPIER.Vector
}

type Link = {
  bone: number
  parent?: Link
  mass: number
  body: RAPIER.RigidBody
  shape: RAPIER.Collider
  rotation: Quaternion
}
type Limit = [min: number, max: number, rest: number]
type Socket = [Limit, Limit, Limit]
type Hinge = { axis: V; limit: Limit }

const origin = new V()
const up = new V(0, 1, 0)
const facing = new Quaternion(0, 1, 0, 0)
const mirrored = (side: number, min: number, max: number, rest: number): Limit =>
  side > 0 ? [min, max, rest] : [-max, -min, -rest]

function connect(world: RAPIER.World, parent: Link, child: Link, pivot: V, limits: Socket | Hinge) {
  // Low-tension, damped muscles let the limbs trail and swing freely. Hard
  // stops carry impacts, e.g. an extended knee cannot fold backwards.
  if ('axis' in limits) {
    const data = RAPIER.JointData.revolute(pivot, origin, limits.axis)
    const hinge = world.createImpulseJoint(data, parent.body, child.body, true) as RAPIER.RevoluteImpulseJoint
    const [min, max, rest] = limits.limit
    hinge.setContactsEnabled(false)
    hinge.setLimits(min, max)
    hinge.configureMotorPosition(rest, 52, 10)
  } else {
    const data = RAPIER.JointData.spherical(pivot, origin)
    const socket = world.createImpulseJoint(data, parent.body, child.body, true)
    socket.setContactsEnabled(false)
    // Re-centre the socket around the middle of the flexion range. Splitting
    // the offset between both frames keeps twist and abduction symmetric
    // even when the knee is close to the chest.
    const centre = (limits[0][0] + limits[0][1]) / 2
    const frame = new Quaternion().setFromAxisAngle(new V(1, 0, 0), centre / 2)
    socket.setFrameX1(frame)
    socket.setFrameX2(frame.invert())
    limits.forEach(([min, max, rest], i) => {
      const offset = i === 0 ? centre : 0
      const axis = RAPIER.JointAxis.AngX + i
      // Rapier 0.21 returns a generic joint here. Use its raw set for angular stops and motors.
      world.impulseJoints.raw.jointSetLimits(socket.handle, axis, min - offset, max - offset)
      world.impulseJoints.raw.jointConfigureMotorPosition(socket.handle, axis, rest - offset, 88, 17)
    })
  }
}

// Coordinates in metres in runner.glb's +Z-forward bind space. Each body
// origin is its bone pivot. Offsetting just the collider keeps joint frames
// and skinning frames identical, with mass distributed along the limb.
export class Ragdoll {
  readonly pose: FallPose = { local: Array.from({ length: 17 }, () => new Quaternion()), recovery: 0 }
  readonly rotation = new Quaternion()
  readonly pelvis: RAPIER.RigidBody
  landingShock = 0
  private readonly velocity: V
  private readonly mean = new V()
  private readonly partVelocity = new V()
  private readonly parts: Link[] = []

  constructor(
    private readonly world: RAPIER.World,
    position: RAPIER.Vector,
    rotation: RAPIER.Rotation,
    velocity: V,
    spin: V,
    weight: number,
    stride: Quaternion[],
    previous: Quaternion[],
    dt: number,
  ) {
    // Keep the aggregate linear momentum of the runner while inheriting the
    // arm and leg swing from the last stride. Joint endpoints start with
    // matching velocities even when the athlete catches a foot mid-step.
    this.velocity = velocity.clone()
    const mean = this.mean
    const part = (
      bone: number,
      parent: Link | undefined,
      pivot: V,
      start: V,
      end: V,
      radius: number,
      mass: number,
      limits?: Socket | Hinge,
      specificInertia = 0,
    ) => {
      const offset = pivot.clone()
      const q = new Quaternion()
      const omega = new V()
      const v = new V()
      if (parent) {
        offset.applyQuaternion(parent.rotation).add(parent.body.translation())
        q.multiplyQuaternions(parent.rotation, stride[bone])
        // Relative angular velocity in the parent's frame, softened at handoff.
        const delta = stride[bone].clone().multiply(previous[bone].clone().invert())
        omega
          .set(delta.x, delta.y, delta.z)
          .multiplyScalar(0.84 / dt)
          .clampLength(0, 9)
        omega.applyQuaternion(parent.rotation).add(parent.body.angvel())
        v.copy(parent.body.velocityAtPoint(offset))
      } else {
        q.copy(rotation).multiply(facing).multiply(stride[0])
        omega.copy(spin)
      }
      const centre = start.clone().lerp(end, 0.5)
      const axis = end.clone().sub(start)
      const capsule = RAPIER.ColliderDesc.capsule(axis.length() * 0.5, radius)
        .setTranslation(centre.x, centre.y, centre.z)
        .setRotation(new Quaternion().setFromUnitVectors(up, axis.normalize()))
        .setMass(weight * mass)
        .setFriction(0.5)
        .setRestitution(0.11)
      v.add(new V().crossVectors(omega, centre.applyQuaternion(q)))
      mean.addScaledVector(v, mass)
      // Short, light hands and feet have very low axial inertia. Include
      // resistance from a braced wrist/ankle to prevent high-speed flutter.
      if (specificInertia) {
        const inertia = weight * mass * specificInertia
        capsule.setMassProperties(weight * mass, origin, new V(inertia, inertia, inertia), new Quaternion())
      }
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(offset.x, offset.y, offset.z)
          .setRotation(q)
          .setLinvel(v.x, v.y, v.z)
          .setAngvel(omega)
          .setLinearDamping(0.15)
          .setAngularDamping(0.55)
          .setSoftCcdPrediction(0.06)
          .setAdditionalSolverIterations(parent ? 0 : 6),
      )
      const shape = world.createCollider(capsule, body)
      const link = { bone, parent, mass, body, shape, rotation: q }
      if (parent && limits) connect(world, parent, link, pivot, limits)
      this.parts.push(link)
      return link
    }

    // The short lower-spine and skull bones move with the chest and neck.
    for (const frame of [stride, previous]) {
      frame[2].premultiply(frame[1])
      frame[3].multiply(frame[4])
    }
    const hips = part(
      0,
      undefined,
      new V().copy(position),
      new V(-0.07, 0.055, 0),
      new V(0.07, 0.055, 0),
      0.127,
      0.2,
    )
    this.pelvis = hips.body
    const chest = part(
      2,
      hips,
      new V(0, 0.2242, -0.0206),
      new V(0, 0.012, 0.033),
      new V(0, 0.212, 0.044),
      0.149,
      0.29,
      [
        [-0.38, 0.93, 0.33],
        [-0.56, 0.56, 0],
        [-0.43, 0.43, 0],
      ],
    )
    part(3, chest, new V(0, 0.345, 0.0395), new V(0, 0.115, 0.042), new V(0, 0.16, 0.048), 0.118, 0.078, [
      [-0.48, 0.78, 0.28],
      [-0.91, 0.91, 0],
      [-0.47, 0.47, 0],
    ])

    for (const side of [1, -1]) {
      const i = side === 1 ? 5 : 11
      const knee = new V(side * 0.0428, -0.42173, 0.03457)
      const ankle = new V(side * 0.04493, -0.43489, -0.0118)
      const elbow = new V(side * 0.1667, -0.19108, -0.00219)
      const wrist = new V(side * 0.13372, -0.12742, 0.18946)
      const thigh = part(
        i,
        hips,
        new V(side * 0.10937, 0, 0),
        knee.clone().multiplyScalar(0.15),
        knee.clone().multiplyScalar(0.85),
        0.091,
        0.1,
        [[-2.04, 0.48, -0.72], [-0.56, 0.56, -0.05 * side], mirrored(side, -0.36, 0.94, 0.05)],
      )
      const shin = part(
        i + 1,
        thigh,
        knee,
        ankle.clone().multiplyScalar(0.055),
        ankle.clone().multiplyScalar(0.88),
        0.064,
        0.049,
        { axis: new V(1, 0, 0), limit: [-0.105, 2.34, 0.96] },
      )
      part(
        i + 2,
        shin,
        ankle,
        new V(0, -0.031, -0.018),
        new V(0, -0.031, 0.131),
        0.06,
        0.015,
        [
          [-0.47, 0.85, 0.16],
          [-0.27, 0.27, 0],
          [-0.3, 0.3, 0],
        ],
        0.008,
      )
      const arm = part(
        i + 3,
        chest,
        new V(side * 0.18767, 0.2402, 0.0459),
        elbow.clone().multiplyScalar(0.1),
        elbow.clone().multiplyScalar(0.89),
        0.066,
        0.029,
        [[-2.01, 1.03, -0.57], [-0.99, 0.99, -0.31 * side], mirrored(side, -1.01, 1.71, -0.31)],
      )
      // The bind pose already has about 46 degrees of elbow flexion.
      const forearm = part(
        i + 4,
        arm,
        elbow,
        wrist.clone().multiplyScalar(0.05),
        wrist.clone().multiplyScalar(0.87),
        0.051,
        0.017,
        { axis: new V(-0.75, -side * 0.65, 0).normalize(), limit: [-0.8, 1.7, 0.36] },
      )
      part(
        i + 5,
        forearm,
        wrist,
        new V(0, -0.014, 0.025),
        new V(0.012 * side, -0.087, 0.116),
        0.046,
        0.006,
        [
          [-0.87, 0.9, -0.12],
          [-0.76, 0.76, -0.25 * side],
          [-0.59, 0.59, 0.08 * side],
        ],
        0.006,
      )
    }
    const shift = velocity.clone().sub(mean)
    for (const { body } of this.parts) body.setLinvel(new V().copy(body.linvel()).add(shift), true)
  }

  prepare(grip: number, finished: boolean) {
    for (const { shape, body } of this.parts) {
      shape.setFriction(0.5 * grip)
      if (finished) body.setLinearDamping(2.6)
    }
  }

  update(turf: RAPIER.Collider) {
    this.pose.contact = undefined
    const touch = (m: RAPIER.TempContactManifold, flipped: boolean) => {
      // Solver contacts are transient. The persistent manifold also includes
      // predicted contacts, so require an actual surface gap below 6 mm.
      for (let i = 0; i < m.numContacts(); i++) {
        if (m.contactDist(i) >= 0.006) continue
        // The fixed hill mesh is in world coordinates. Dirt should fly
        // from a landing palm or shoe even when the hips are airborne.
        const point = flipped ? m.localContactPoint1(i) : m.localContactPoint2(i)
        if (point) this.pose.contact = point
        break
      }
    }
    this.mean.set(0, 0, 0)
    for (const { bone, parent, mass, body, shape, rotation } of this.parts) {
      this.mean.addScaledVector(body.linvel(this.partVelocity), mass)
      rotation.copy(body.rotation())
      if (parent) this.pose.local[bone].copy(parent.rotation).invert().multiply(rotation).normalize()
      else this.rotation.copy(rotation).multiply(facing).normalize()
      if (!this.pose.contact) this.world.contactPair(shape, turf, touch)
    }
    // Each mass is a fraction of the runner's total. Measure the change in
    // centre-of-mass velocity on contact, excluding gravity and limb swing.
    this.velocity.addScaledVector(this.world.gravity, this.world.timestep)
    this.landingShock = this.pose.contact ? this.velocity.distanceTo(this.mean) : 0
    this.velocity.copy(this.mean)
    return !!this.pose.contact
  }

  // Move the whole chain together if the crowd redirects a runner at a net.
  deflect(dx: number, dvx: number) {
    this.velocity.x += dvx
    for (const { body } of this.parts) {
      const p = body.translation()
      p.x += dx
      body.setTranslation(p, true)
      const v = body.linvel()
      v.x += dvx
      body.setLinvel(v, true)
    }
  }

  dispose() {
    this.pose.contact = undefined
    // Rapier also removes each body's colliders and attached joints.
    for (const { body } of this.parts) this.world.removeRigidBody(body)
  }
}
