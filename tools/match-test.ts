import assert from 'node:assert/strict'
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
match.finish(13.09)
assert.equal(match.next, 'Chris')
assert.equal(match.target, 13.09)
assert.deepEqual(
  match.standings().map((r) => r.rank),
  [1, 0, 0, 0],
)
match.finish(11.602)
match.finish(11.603)
match.finish(14.55)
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
console.log('Match order, ties, local records, guest migration and blocked storage passed')
