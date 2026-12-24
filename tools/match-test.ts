import assert from 'node:assert/strict'
import { Quaternion } from 'three'
import { gapText, GhostRun, type RunnerPose } from '../src/ghost'
import { checkLineup, cleanName, Match, RecordBook } from '../src/match'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  },
})

assert.equal(cleanName('  Anne   Marie  '), 'Anne Marie')
assert.equal(checkLineup(['Anne', '   '])?.index, 1)
assert.equal(checkLineup(['Zoë', ' ZOE\u0308 '])?.index, 1)
assert.equal(checkLineup(['Sam Finch', 'sam   finch'])?.index, 1)
assert.throws(() => new Match(['Bob'], 13))
const names = ['Anna', 'Chris', 'Sam', 'Lee']
const match = new Match(names, 41)
assert.equal(match.next, 'Anna')
assert.equal(match.target, null)
match.startTurn()
match.finish(13.09)
assert.equal(match.next, 'Chris')
assert.equal(match.target, 13.09)
assert.equal(match.ghost?.name, 'Anna')
assert.deepEqual(
  match.standings().map((r) => r.rank),
  [1, 0, 0, 0],
)
match.startTurn()
const abandoned = match.recording
match.startTurn()
assert.notEqual(match.recording, abandoned)
const fastest = match.recording
match.finish(11.603)
assert.equal(match.ghost?.name, 'Chris')
match.startTurn()
match.finish(11.602)
assert.equal(match.ghost?.run, fastest, 'a tie on the scoreboard keeps the original ghost')
match.startTurn()
match.finish(14.55)
assert.equal(match.ghost?.run, fastest, 'a slower finisher cannot replace the ghost')
assert.equal(match.complete, true)
assert.equal(match.next, undefined)
assert.deepEqual(
  match.standings().map((r) => [r.name, r.rank]),
  [
    ['Chris', 1],
    ['Sam', 1],
    ['Anna', 3],
    ['Lee', 4],
  ],
)
assert.equal(match.target, 11.6)
assert.throws(() => match.finish(12))
const rematch = new Match(names, 55)
assert.equal(rematch.target, null)
assert.equal(rematch.next, 'Anna')
assert.equal(rematch.ghost, undefined)

const run = new GhostRun()
const fall = { recovery: 0, local: Array.from({ length: 17 }, () => new Quaternion()) }
const pose: RunnerPose = {
  pos: { x: 1, y: -10, z: -15 },
  rot: new Quaternion(),
  mode: 'fall',
  speed: 9,
  turn: -1,
  stridePhase: 0.4,
  airTime: 0,
  fallPose: fall,
}
run.capture(pose)
pose.pos.x = 3
pose.rot.w = 0
fall.local[11].x = 1
fall.recovery = 0.5
run.capture(pose)
assert.equal(run.at(-1), undefined)
assert.equal(run.at(0)?.pos.x, 1)
assert.equal(run.at(0)?.rot.w, 1)
assert.equal(run.at(0)?.fallPose?.local[11].x, 0)
assert.equal(run.at(0)?.fallPose?.recovery, 0)
assert.equal(run.at(1)?.fallPose?.recovery, 0.5)
assert.equal(run.at(2), undefined)
pose.mode = 'run'
pose.fallPose = undefined
for (let tick = 2; tick <= 14500; tick++) {
  pose.pos.x = tick
  run.capture(pose)
}
assert.equal(run.at(0)?.fallPose?.local[11].x, 0)
for (const tick of [4, 7196, 7200, 7204, 14400, 14500]) assert.equal(run.at(tick)?.pos.x, tick)
assert.equal(run.at(14501), undefined)
assert.equal(gapText(-11, -11), 'Level')
assert.match(gapText(-90, 0), /106\.1 m ahead/)
assert.match(gapText(0, -90), /106\.1 m behind/)
assert.match(gapText(1.35, 0), /behind/, 'include the run-up to the brow')
assert.equal(store.size, 0, 'match ghosts stay in memory')

store.set('coopers-hill.best', '12.3456')
const first = new RecordBook()
first.remember(names)
first.select('Anna')
assert(first.record('Anna', 13.09))
assert(!first.record('ANNA', 14.21))
assert(first.record('Chris', 11.6))
assert(first.record('Anna', 10.72))
assert(!first.record('Anna', 10.719))
const reloaded = new RecordBook()
assert.equal(reloaded.solo, 'Anna')
assert.deepEqual(reloaded.lineup, names)
assert.deepEqual(reloaded.leaders, [
  { name: 'Anna', best: 10.72 },
  { name: 'Chris', best: 11.6 },
])
assert.equal(reloaded.best(' anna '), 10.72)
assert.equal(reloaded.best(''), 12.3456)
assert(!reloaded.record('', 16.73))
assert(reloaded.record('', 10.21))
assert.equal(new RecordBook().best(''), 10.21)
assert.equal(reloaded.best('Anna'), 10.72)
store.set('coopers-hill.players', '[null,{},{"name":"Kim","best":"wrong"}]')
store.set('coopers-hill.lineup', '[')
assert.deepEqual(new RecordBook().leaders, [])
assert.deepEqual(new RecordBook().lineup, [])
Object.defineProperty(globalThis, 'localStorage', {
  get: () => {
    throw Error('Blocked')
  },
})
const fallback = new RecordBook()
assert(fallback.record('Lee', 12))
assert.equal(fallback.best('Lee'), 12)
assert(!fallback.saved)
console.log('Match order, ghost playback, ties, local records, guest migration and blocked storage passed')
