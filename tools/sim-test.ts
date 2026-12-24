// Run with node --import tsx tools/sim-test.ts [extra heats].
import assert from 'node:assert/strict'
import { testFallSounds, testRagdoll } from './ragdoll-test'
import { FINISH, ground, width } from '../src/hill'
import { ReplayCameras } from '../src/replay'
import { Race, type Input } from '../src/simulation'

const run = { forward: 1, sprint: false, jump: false, steer: 0 }
const sprint = { ...run, sprint: true }
const brake = { ...run, forward: -1 }
const hold = (race: Race, input: Input, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / Race.dt); i++) race.step(input)
}

async function controls() {
  const race = await Race.create(123)
  try {
    const p = race.runners[0]
    const start = p.pos.z
    const cheeseStart = race.cheese.pos.z
    hold(race, sprint, 1)
    assert.equal(race.time, 0)
    assert.equal(p.pos.z, start, 'runner must wait for the release call')
    assert(race.cheese.pos.z < cheeseStart - 1, 'cheese gets a head start')
    hold(race, { ...run, forward: 0 }, 2)
    assert(Math.abs(p.pos.z - start) < 0.05, 'player can wait at the line')
    hold(race, run, 1.5)
    const running = p.speed
    assert(running > 4)
    hold(race, { ...sprint, steer: 0.64 }, 0.65)
    assert(p.pos.x > 0.5, 'steer right')
    assert(p.speed > running)
    const reserve = p.stamina
    assert(reserve < 1)
    hold(race, brake, 1.35)
    assert(p.speed < 0.5)
    assert(p.stamina > reserve)
    hold(race, { ...run, jump: true }, 0.32)
    assert.equal(p.mode, 'jump')
    assert(p.pos.y - ground(p.pos.x, -p.pos.z) > 1.2)
    hold(race, { ...run, jump: true }, 1.4)
    assert.equal(p.mode, 'run', 'holding jump should not cause repeated hops')
  } finally {
    race.dispose()
  }
}

type Strategy = 'run' | 'sprint' | 'pace' | 'edge' | 'leap'

async function heat(seed: number, strategy: Strategy) {
  const race = await Race.create(seed)
  try {
    const p = race.runners[0],
      c = race.cheese
    let pushing = true,
      inverted = false,
      spinning = false,
      recovered = false
    let topSpeed = 0,
      highest = 0
    assert.equal(race.runners.length, 16)
    const recorded = new Map<number, number>()
    const falling = new Set<number>()
    let peakRagdolls = 0
    const replayPoses: number[] = []
    const cameras = new ReplayCameras()
    while (race.time < 25 && race.runners.some((r) => r.mode !== 'finish')) {
      if (strategy === 'pace') {
        if (p.balance < 0.18 || p.stamina < 0.09) pushing = false
        if ((p.balance > 0.58 && p.stamina > 0.33) || -p.pos.z > FINISH - 10) pushing = true
      }
      race.step({
        ...run,
        sprint: pushing && strategy !== 'run',
        steer: strategy === 'edge' ? 1 : 0,
        jump: strategy === 'leap' && race.time > 0 && race.time % 3 < 0.1,
      })
      if (p.finishTime === null) cameras.record(race.time, p)
      if (p.mode === 'fall' && p.rot.x ** 2 + p.rot.z ** 2 > 0.7) inverted = true
      if (p.mode === 'run' && p.falls > 0) recovered = true
      if (c.finishTime === null) {
        const clearance = c.pos.y - ground(c.pos.x, -c.pos.z)
        assert(clearance > -0.1, 'wheel tunnelled into turf')
        assert(Math.abs(c.pos.x) <= width(-c.pos.z))
        spinning ||= Math.abs(c.rot.x) > 0.7
        topSpeed = Math.max(topSpeed, c.speed)
        highest = Math.max(highest, clearance)
      }
      let active = 0
      for (const r of race.runners) {
        assert.equal(!!r.fallPose, r.mode === 'fall')
        if (r.fallPose?.recovery === 0) {
          active++
          falling.add(r.index)
          const pose = r.fallPose.local
          assert.equal(pose.length, 17)
          if (strategy === 'pace' && seed === 123 && Math.round(race.time / Race.dt) % 30 === 0)
            replayPoses.push(r.index, pose[6].x, pose[9].x, pose[12].x, pose[15].x)
        }
        assert(Number.isFinite(r.speed) && r.speed < 35)
        assert(r.stamina >= 0 && r.stamina <= 1 && r.balance >= 0 && r.balance <= 1)
        assert(Math.abs(r.pos.x) <= width(-r.pos.z))
        assert(r.pos.y - ground(r.pos.x, -r.pos.z) > 0.05)
        if (r.finishTime !== null) {
          if (!recorded.has(r.index)) recorded.set(r.index, r.finishTime)
          assert.equal(r.finishTime, recorded.get(r.index), 'crossing time changed')
        }
      }
      peakRagdolls = Math.max(peakRagdolls, active)
    }
    for (const r of race.runners) assert.equal(falling.has(r.index), r.falls > 0)
    assert.equal(recorded.size, 16, 'some runners failed to finish, seed ' + seed)
    // Sample the completed camera plan at physics resolution so even a
    // single-tick cut during a tumble or finish fails this check.
    let previous = cameras.at(-1)
    for (let tick = 0; tick * Race.dt < p.finishTime!; tick++) {
      const shot = cameras.at(tick * Race.dt)
      if (shot === previous) continue
      assert.notEqual(previous.kind, 'tape', 'finish camera must stay on the line')
      assert(shot.start - previous.start >= 0.9, 'brief replay shot, seed ' + seed)
      previous = shot
    }
    assert.equal(previous.kind, 'tape')
    assert(
      c.finishTime !== null && spinning && topSpeed > 10 && topSpeed < 36,
      'wheel should roll downhill, seed ' + seed,
    )
    const order = [...race.runners].sort((a, b) => a.finishTime! - b.finishTime!)
    order.forEach((r, i) => assert.equal(r.place, i + 1, 'rank must be based on line crossing'))
    return {
      seed,
      strategy,
      place: p.place,
      seconds: p.finishTime!,
      falls: p.falls,
      aiFalls: race.runners.slice(1).reduce((total, r) => total + r.falls, 0),
      inverted,
      recovered,
      peakRagdolls,
      replayPoses,
      topSpeed,
      highest,
      cheeseTime: c.finishTime,
    }
  } finally {
    race.dispose()
  }
}

await controls()
testRagdoll()
testFallSounds()
// This sprint used to insert three frames from the opposite rail just
// before a fall and then place the camera inside an opponent.
await heat(19, 'sprint')
const steady = await heat(123, 'run')
const flatOut = await heat(123, 'sprint')
const paced = await heat(123, 'pace')
const edge = await heat(123, 'edge')
const leap = await heat(123, 'leap')
assert.deepEqual(await heat(123, 'pace'), paced, 'fixed inputs and seed must reproduce a heat')
assert(paced.seconds < steady.seconds)
assert(flatOut.falls > 0 && flatOut.recovered, 'unbroken sprint should cause a recoverable tumble')
assert(flatOut.inverted || edge.inverted || leap.inverted, 'expect at least one head-over-heels flip')
assert(flatOut.aiFalls > 0 && flatOut.peakRagdolls >= 2)
assert(paced.replayPoses.length > 0)
assert(paced.cheeseTime < paced.seconds && paced.highest > 0.35)
assert(edge.falls > 0)
const samples = [steady, flatOut, paced, edge, leap]
for (let i = 0; i < Number(process.argv[2] ?? 0); i++) {
  samples.push(await heat(i + 723, samples[i % 5].strategy))
}
console.table(
  samples.slice(0, 5).map((s) => ({
    strategy: s.strategy,
    place: s.place,
    seconds: s.seconds.toFixed(2),
    falls: s.falls,
    aiFalls: s.aiFalls,
    cheeseSeconds: s.cheeseTime.toFixed(2),
    peakMps: s.topSpeed.toFixed(2),
  })),
)
console.log(samples.length + 2, 'heats passed, including replay cameras, repeatability and control checks')
