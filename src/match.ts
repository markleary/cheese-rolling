import { GhostRun } from './ghost'

// The clock displays hundredths. Two identical displayed times share a place.
export const raceTime = (seconds: number) => Number(seconds.toFixed(2))
export const timeText = (seconds: number) => seconds.toFixed(2).padStart(5, '0')
export const cleanName = (value: string) => value.trim().replace(/\s+/gu, ' ').normalize('NFC')
const key = (name: string) => cleanName(name).normalize('NFKC').toLowerCase()

export function checkLineup(names: string[]) {
  const used = new Set<string>()
  for (const [index, name] of names.entries()) {
    const id = key(name)
    if (!id) return { index, message: 'Enter a name for player ' + (index + 1) + '.' }
    if (used.has(id)) return { index, message: 'Give each player a different name.' }
    used.add(id)
  }
}

export class Match {
  private times: number[] = []
  recording = new GhostRun()
  ghost?: { name: string; time: number; run: GhostRun }
  constructor(
    readonly names: string[],
    readonly seed: number,
  ) {
    if (names.length < 2 || checkLineup(names)) throw new Error('Choose at least two distinct players')
  }

  get turn() {
    return this.times.length
  }
  get complete() {
    return this.turn === this.names.length
  }
  get next(): string | undefined {
    return this.names[this.turn]
  }
  get target() {
    return this.ghost?.time ?? null
  }

  startTurn() {
    this.recording = new GhostRun()
  }

  finish(seconds: number) {
    if (this.complete) throw new Error('No turns remaining')
    if (!validTime(seconds)) throw new Error('Invalid finish time')
    const time = raceTime(seconds)
    if (!this.ghost || time < this.ghost.time) this.ghost = { name: this.next!, time, run: this.recording }
    this.times.push(time)
  }

  standings() {
    const rows = this.names.map((name, index) => ({ name, time: this.times[index] ?? null, rank: 0 }))
    rows.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity))
    for (const [i, row] of rows.entries()) {
      if (row.time !== null) row.rank = i && row.time === rows[i - 1].time ? rows[i - 1].rank : i + 1
    }
    return rows
  }
}

export function read<T>(key: string, otherwise: T): T {
  try {
    return JSON.parse(localStorage.getItem('coopers-hill.' + key) ?? 'null') ?? otherwise
  } catch {
    return otherwise
  }
}

export function save(key: string, value: unknown) {
  try {
    localStorage.setItem('coopers-hill.' + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

type Entry = { name: string; best: number }
const validTime = (t: unknown): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0
const validName = (s: unknown): s is string => typeof s === 'string' && s.length <= 20 && !!cleanName(s)

// Keep the original anonymous solo record separate from named players.
export class RecordBook {
  private entries = new Map<string, Entry>()
  private guest = 0
  solo = ''
  lineup: string[] = []
  saved = true

  constructor() {
    const solo = read('solo', '')
    if (validName(solo)) this.solo = cleanName(solo)
    const lineup = read<string[]>('lineup', [])
    if (Array.isArray(lineup) && lineup.length >= 2 && lineup.every(validName) && !checkLineup(lineup))
      this.lineup = lineup.map(cleanName)
    this.refresh()
  }

  refresh() {
    const guest = read('best', 0)
    if (validTime(guest) && (!this.guest || guest < this.guest)) this.guest = guest
    const scores = read<Entry[]>('players', [])
    if (!Array.isArray(scores)) return
    for (const row of scores) {
      if (!validName(row?.name) || !validTime(row?.best)) continue
      const id = key(row.name)
      const old = this.entries.get(id)
      if (!old || row.best < old.best) this.entries.set(id, { name: cleanName(row.name), best: row.best })
    }
  }

  get leaders() {
    return [...this.entries.values()].sort((a, b) => a.best - b.best)
  }
  best(name: string) {
    return name ? (this.entries.get(key(name))?.best ?? 0) : this.guest
  }

  select(name: string) {
    this.solo = cleanName(name)
    this.saved = save('solo', this.solo)
  }

  remember(names: string[]) {
    this.lineup = names
    this.saved = save('lineup', names)
  }

  record(name: string, seconds: number) {
    this.refresh()
    const previous = this.best(name)
    const best = raceTime(seconds)
    if (!validTime(best) || (previous && best >= raceTime(previous))) return false
    if (name) {
      this.entries.set(key(name), { name, best })
      this.saved = save('players', this.leaders)
    } else {
      this.guest = best
      this.saved = save('best', best)
    }
    return true
  }
}
