import { FINISH, ground } from './hill'
import type { Runner } from './simulation'

export type RunnerPose = Pick<
  Runner,
  'pos' | 'rot' | 'mode' | 'speed' | 'turn' | 'airTime' | 'stridePhase' | 'fallPose'
>

// One sample per physics step from GO. Only record the visual state, so a
// different pile-up on the next turn cannot change the leader's trajectory.
export class GhostRun {
  private frames: RunnerPose[] = []
  private interval = 1
  private ticks = 0

  capture(runner: RunnerPose) {
    if (this.ticks++ % this.interval) return
    // Bound memory even if a runner waits for several minutes at the start.
    if (this.frames.length === 7200) {
      this.frames = this.frames.filter((_, i) => i % 2 === 0)
      this.interval *= 2
    }
    const { pos, rot, mode, speed, turn, airTime, stridePhase, fallPose } = runner
    this.frames.push({
      pos: { x: pos.x, y: pos.y, z: pos.z },
      rot: { x: rot.x, y: rot.y, z: rot.z, w: rot.w },
      mode,
      speed,
      turn,
      airTime,
      stridePhase,
      // Rapier updates the same bone rotations throughout the fall.
      fallPose: fallPose && { recovery: fallPose.recovery, local: fallPose.local.map((q) => q.clone()) },
    })
  }

  at(tick: number): RunnerPose | undefined {
    if (tick < 0 || tick >= this.ticks) return
    return this.frames[Math.floor(tick / this.interval)]
  }
}

// Compare progress down the surveyed slope, including the approach to the
// start line. Moving sideways or jumping shouldn't earn extra distance.
const approach = 2
const metres = [0]
for (let d = 1 - approach; d <= FINISH; d++) {
  metres.push(metres.at(-1)! + Math.hypot(1, ground(0, d) - ground(0, d - 1)))
}
function progress(z: number) {
  const d = Math.min(FINISH + approach, Math.max(0, approach - z))
  const i = Math.min(Math.floor(d), metres.length - 2)
  return metres[i] + (d - i) * (metres[i + 1] - metres[i])
}

export function gapText(playerZ: number, ghostZ: number) {
  const gap = progress(playerZ) - progress(ghostZ)
  if (Math.abs(gap) < 0.05) return 'Level'
  return 'You’re ' + Math.abs(gap).toFixed(1) + ' m ' + (gap > 0 ? 'ahead' : 'behind')
}
