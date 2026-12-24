import assert from 'node:assert/strict'
import RAPIER from '@dimforge/rapier3d-compat'
import { Quaternion, Vector3 } from 'three'
import { Ragdoll } from '../src/ragdoll'
import { stridePose } from '../src/stride'
import { Race } from '../src/simulation'

// A controlled drop with and without a floor separates impact response
// from the motion inherited from the last running stride.
export function testRagdoll() {
  const drop = (floor: number) => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    try {
      world.timestep = Race.dt
      const turf = world.createCollider(
        RAPIER.ColliderDesc.trimesh(
          new Float32Array([-20, floor, 20, 20, floor, 20, -20, floor, -20, 20, floor, -20]),
          new Uint32Array([0, 1, 2, 2, 1, 3]),
          RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
        ),
      )
      const stride = (phase: number) => stridePose(0, phase, 9, 0, 0, false, 1)
      const velocity = new Vector3(1, -2, -6)
      const rag = new Ragdoll(
        world,
        new Vector3(0, 1.3, 0),
        new Quaternion(),
        velocity,
        new Vector3(-6, 1, 2),
        75,
        stride(0.4),
        stride(0.4 - 2 * Race.dt),
        Race.dt,
      )
      assert.equal(world.bodies.len(), 15)
      assert.equal(world.impulseJoints.len(), 14)
      const momentum = new Vector3()
      let hinges = 0,
        mass = 0
      world.forEachRigidBody((body) => {
        assert(body.isDynamic() && body.numColliders() === 1)
        mass += body.mass()
        momentum.addScaledVector(body.linvel(), body.mass())
      })
      world.impulseJoints.forEach((joint) => {
        if (joint.type() === RAPIER.JointType.Revolute) hinges++
        assert(!joint.contactsEnabled(), 'adjacent parts must not fight each other')
      })
      assert.equal(hinges, 4, 'two knees and two elbows')
      assert(Math.abs(mass - 75) < 0.001)
      assert(momentum.divideScalar(mass).distanceTo(velocity) < 0.001)
      let contacts = 0
      const poses: Quaternion[][] = []
      for (let i = 0; i < 120; i++) {
        world.step()
        if (rag.update(turf)) {
          contacts++
          assert(Math.abs(rag.pose.contact!.y - floor) < 0.01, 'impact point on turf')
        }
        const pose = rag.pose.local.map((q) => q.clone())
        for (const q of pose) assert(Math.abs(q.lengthSq() - 1) < 0.0001)
        for (const i of [6, 12]) {
          const q = pose[i]
          const flex = 2 * Math.atan2(q.x * Math.sign(q.w), Math.abs(q.w))
          assert(flex > -0.22 && flex < 2.48, 'knee outside hinge limits')
          assert(Math.hypot(q.y, q.z) < 0.08, 'sideways knee bend')
        }
        poses.push(pose)
      }
      rag.dispose()
      assert.equal(world.impulseJoints.len(), 0)
      assert.equal(world.bodies.len(), 0)
      assert.equal(world.colliders.len(), 1, 'only terrain should remain')
      return { contacts, poses }
    } finally {
      world.free()
    }
  }
  const grounded = drop(0),
    free = drop(-20)
  assert(grounded.contacts > 20 && free.contacts === 0)
  for (let bone = 5; bone <= 16; bone++) {
    const response = grounded.poses.map((pose, i) => pose[bone].angleTo(free.poses[i][bone]))
    assert(Math.max(...response) > 0.12, 'limb did not react to ground contact, bone ' + bone)
  }
  console.log('Ragdoll mass, momentum, joints, limb contacts and cleanup passed')
}
