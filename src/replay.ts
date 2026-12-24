import { FINISH } from './hill'
import type { Runner } from './simulation'

export type ReplayShot =
  | { kind: 'start' | 'wheel' | 'tape'; start: number }
  | { kind: 'sideline'; start: number; side: number; mark: number }
  | { kind: 'tumble'; start: number; side: number }

// Plan the cuts while recording the heat. We can then drop a short shot
// before it ever reaches the screen, even when a fall starts one tick later.
const minShot = 0.9 // race seconds, about 1.17 seconds of playback
export class ReplayCameras {
  private shots: ReplayShot[] = [
    { kind: 'start', start: -1 },
    { kind: 'wheel', start: 0 },
  ]

  record(time: number, player: Pick<Runner, 'pos' | 'fallPose'>) {
    const last = this.shots.at(-1)!
    if (time < 2.42 || last.kind === 'tape') return
    const { x, z } = player.pos
    const d = -z
    if (d >= FINISH - 14) {
      // Stay with the finish camera even if someone rolls across the line.
      this.cut({ kind: 'tape', start: time })
    } else if (player.fallPose) {
      if (last.kind !== 'tumble') this.cut({ kind: 'tumble', start: time, side: x > 0 ? -1 : 1 })
    } else {
      // Start a fresh pan after a recovery, with room to run past the lens.
      if (last.kind === 'sideline' && d < last.mark + 11) return
      if (last.kind === 'tumble' && time - last.start < minShot) return
      const alternate = last.kind === 'sideline' || last.kind === 'tumble' ? -last.side : 1
      const side = Math.abs(x) > 3 ? -Math.sign(x) : alternate
      this.cut({ kind: 'sideline', start: time, side, mark: Math.min(d + 8, FINISH - 24) })
    }
  }

  private cut(shot: ReplayShot) {
    if (shot.start - this.shots.at(-1)!.start < minShot) this.shots.pop()
    if (shot.kind === 'tumble' && this.shots.at(-1)?.kind === 'tumble') return
    this.shots.push(shot)
  }

  at(time: number) {
    let i = this.shots.length - 1
    while (i > 0 && this.shots[i].start > time) i--
    return this.shots[i]
  }
}
