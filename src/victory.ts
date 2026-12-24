import { Bone, Group, Matrix4, Quaternion, Vector3 } from 'three'
import { smooth } from './hill'

// A frame along the upper arm or forearm with the elbow hinge as its Z axis.
// Matching the bind and posed frames keeps the elbow bend and sleeve twist
// consistent while the hands follow the rim.
function frame(along: Vector3, hinge: Vector3) {
  const x = along.clone().normalize()
  const y = new Vector3().crossVectors(hinge, x)
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, hinge))
}

function grip(bones: Bone[], wheel: Group, orientation: Quaternion, side: number, lift: number) {
  const chest = bones[2]
  const i = side > 0 ? 8 : 14
  const shoulder = bones[i],
    elbow = bones[i + 1],
    wrist = bones[i + 2]
  // Measured from the curled fingers of the runner model. The thumbs sit
  // behind the rind, and the fingertips wrap round the wheel's front face.
  const target = new Vector3(0.223 * side, -0.167, 0.015).applyQuaternion(orientation).add(wheel.position)
  const reach = chest.worldToLocal(target).sub(shoulder.position)
  const a = elbow.position.length(),
    b = wrist.position.length()
  const d = reach.length()
  const line = reach.clone().normalize()
  const along = (a * a - b * b + d * d) / (2 * d)
  // Bend down and out at chest height, then flare to clear the head.
  const pole = new Vector3(side * (0.66 + lift), -1, -0.7)
  pole.addScaledVector(line, -line.dot(pole)).normalize()
  const upper = line
    .multiplyScalar(along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)))
  const lower = reach.sub(upper)
  const bind = new Vector3().crossVectors(elbow.position, wrist.position).normalize()
  const hinge = new Vector3().crossVectors(upper, lower).normalize()
  const upperRotation = frame(upper, hinge).multiply(frame(elbow.position, bind).invert())
  const lowerRotation = frame(lower, hinge).multiply(frame(wrist.position, bind).invert())
  const palm = chest
    .getWorldQuaternion(new Quaternion())
    .invert()
    .multiply(orientation)
    .multiply(new Quaternion(-0.59526, -0.54278 * side, -0.38711 * side, 0.44855))
    .normalize()
  // The change from a low carry to an overhead grip turns the palm by
  // over 120 degrees. Spread that twist along the arm to avoid pinching
  // the wrist, leaving both joint centres and the grip fixed.
  const relative = lowerRotation.clone().invert().multiply(palm)
  const axis = wrist.position.clone().normalize()
  const twist = 2 * Math.atan(new Vector3(relative.x, relative.y, relative.z).dot(axis) / relative.w)
  lowerRotation.multiply(new Quaternion().setFromAxisAngle(axis, twist * 0.67))
  upperRotation.multiply(new Quaternion().setFromAxisAngle(elbow.position.clone().normalize(), twist * 0.29))
  shoulder.quaternion.copy(upperRotation)
  elbow.quaternion.copy(upperRotation).invert().multiply(lowerRotation)
  wrist.quaternion.copy(lowerRotation).invert().multiply(palm)
}

export function raiseWheel(bones: Bone[], wheel: Group, t: number) {
  const [pelvis, spine, chest, neck, head] = bones
  const dip = Math.sin(Math.PI * smooth(0, 0.57, t))
  const lift = smooth(0.32, 1.18, t)
  const settle = smooth(1.18, 1.55, t)
  const pump = Math.sin(Math.PI * smooth(1.63, 2.65, t))
  const turn = -0.15 + 0.32 * smooth(0.55, 2.68, t)
  const breath = Math.sin(5 * t)
  pelvis.position.set(0, 0.924 - 0.058 * dip + 0.013 * pump, -0.005)
  pelvis.rotation.set(0, 0, 0)
  spine.rotation.set(0.09 * dip - 0.038 * lift, turn * 0.4, 0)
  chest.rotation.set(0.075 * dip - 0.055 * lift + 0.014 * breath, turn * 0.6, 0.023 * breath)
  neck.rotation.set(0.25 * (1 - lift) - 0.09 * lift, 0, 0)
  head.rotation.set(0.12 - 0.26 * lift + 0.15 * settle, turn + 0.08 * breath, -0.04 * breath)
  for (const i of [5, 11]) {
    const side = i === 5 ? 1 : -1
    const flex = 0.42 + 0.4 * dip - 0.14 * pump
    bones[i].rotation.set(0.082 - flex / 2 - 0.1 * side, -0.12 * side, 0.08 * side)
    bones[i + 1].rotation.set(flex - 0.109, 0, 0)
    bones[i + 2].rotation.set(0.027 - flex / 2 + 0.1 * side, 0, 0)
  }
  // Lift in a forward arc past the face, settle, then give the prize a
  // second little push to the crowd. The world-space wheel stays rigid
  // across different shoulder widths and kit scales.
  const y = 0.205 + 0.63 * lift - 0.065 * settle + 0.057 * pump
  const z = 0.31 - 0.1 * lift + 0.13 * Math.sin(Math.PI * lift)
  wheel.position.set(0.032 * breath, y, z)
  chest.localToWorld(wheel.position)
  const orientation = chest
    .getWorldQuaternion(new Quaternion())
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.07 * Math.sin(4 * t)))
  wheel.quaternion
    .copy(orientation)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2))
  for (const side of [1, -1]) grip(bones, wheel, orientation, side, lift)
}
