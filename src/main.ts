import { Race, type Input } from './simulation'
import { RaceAudio, introSeconds } from './audio'
import { Match, read, save, timeText } from './match'
import {
  homeRecord,
  matchResults,
  playerForms,
  saveTime,
  setupPlayers,
  showPlayers,
  turnInfo,
} from './players'
import { FINISH, ground, smooth } from './hill'
import { gapText } from './ghost'
import { ReplayCameras } from './replay'
import { createView } from './view'

type Screen = 'home' | 'race' | 'celebration' | 'results' | 'replay'
type Panel = 'setup' | 'profiles' | 'guide' | 'help' | 'options' | 'paused' | 'results'
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = el<HTMLCanvasElement>('world'),
  dialog = el<HTMLDialogElement>('modal')
const btn = (id: string) => el<HTMLButtonElement>(id)
const audio = new RaceAudio()
const options = read('settings', {
  low: false,
  shake: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  wide: false,
  mute: false,
})
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]
let match: Match | undefined,
  runner = '',
  screen: Screen = 'home',
  panel: Panel | null = null
let view: Awaited<ReturnType<typeof createView>>, race: Race
let loading = false,
  ready = false,
  seed = 0,
  t = -introSeconds,
  peak = 0,
  accum = 0,
  stamp = performance.now(),
  recording: Input[] = [],
  replayCameras = new ReplayCameras(),
  playback = 0
let wasBest = false,
  replayable = true
let celebrationTime = 0,
  champion = 0
const keys = new Set<string>()
let mouse = 0,
  origin = 0,
  steering = 0,
  gamepad = false
const ordinal = (n: number) => ['th', 'st', 'nd', 'rd'][n] ?? 'th'
const frac = (n: number) => Math.max(0, Math.min(1, n))
function clear() {
  keys.clear()
  mouse = steering = 0
}
function configure() {
  if (audio.muted !== options.mute) audio.setMuted(options.mute)
  btn('mute')
    .querySelector('use')!
    .setAttribute('href', options.mute ? '#quiet' : '#sound')
  const text = options.mute ? 'Unmute sound' : 'Mute sound'
  btn('mute').ariaLabel = text
  btn('mute').title = text + ' (M)'
  for (const [id, label] of Object.entries({
    toggleAudio: options.mute ? 'Off' : 'On',
    quality: options.low ? 'Performance' : 'High',
    motion: options.shake ? 'On' : 'Off',
    angle: options.wide ? 'Wide' : 'Chase',
  })) {
    btn(id).querySelector('strong')!.textContent = label
  }
  view?.configure(options.low, options.shake)
  save('settings', options)
}
function setScreen(value: Screen) {
  screen = value
  document.body.dataset.screen = screen
  el('home').hidden = screen !== 'home'
  el('hud').hidden = btn('pauseGame').hidden = screen !== 'race'
  el('cinema').hidden = screen !== 'replay'
  el('celebration').hidden = screen !== 'celebration'
  if (screen === 'home') homeRecord()
  btn('mute').hidden = screen === 'replay'
  clear()
}
function show(name: Panel) {
  clear()
  panel = name
  dialog.dataset.panel = name
  dialog.scrollTop = 0
  if (screen === 'race') audio.pause(true)
  el('close').hidden = name === 'results'
  for (const section of dialog.querySelectorAll('section')) section.hidden = section.id !== name
  el('label').textContent = name === 'results' ? 'Race results  /  No. 27' : 'Cooper’s Hill'
  el('heading').textContent = {
    setup: 'Multiplayer',
    profiles: 'Players & records',
    help: 'Controls',
    guide: 'The course',
    options: 'Settings',
    paused: 'Paused',
    results: 'Finish',
  }[name]
  if (!dialog.open) dialog.showModal()
  if (name === 'setup') {
    el('label').textContent = 'Same device  /  Time trial'
    setupPlayers(gamepad)
  } else if (name === 'profiles') {
    el('label').textContent = 'Solo runner  /  Local times'
    showPlayers()
  } else
    dialog.querySelector<HTMLButtonElement>('section:not([hidden]) button')?.focus({ preventScroll: true })
}
function close() {
  panel = null
  dialog.close()
  ;(document.activeElement as HTMLElement)?.blur()
  stamp = performance.now()
  clear()
}
function back() {
  if (loading) return
  if (screen === 'results') {
    home()
    return
  }
  if (screen === 'race' && panel !== 'paused') {
    show('paused')
    return
  }
  close()
  audio.pause(false)
}
function home() {
  if (loading) return
  match = undefined
  close()
  audio.reset()
  setScreen('home')
}
function failure(e: unknown) {
  console.error(e)
  el('error').hidden = false
  el('error').textContent = 'Could not load the race. Enable WebGL 2 and reload this page to try again.'
  btn('start').disabled = btn('multiplayer').disabled = true
}
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault()
  if (screen === 'race') show('paused')
  failure('Graphics context lost')
})
canvas.addEventListener('webglcontextrestored', () => location.reload())
const boot = Promise.all([createView(canvas), Race.create(1)])
  .then(([v, r]) => {
    view = v
    race = r
    configure()
    view.frame(race, -introSeconds, 0.016, 'chase', true)
    ready = true
    document.body.dataset.ready = 'yes'
  })
  .catch(failure)
async function start(replay = false) {
  if (loading || (!replay && screen === 'race' && !panel)) return
  loading = true
  const sound = replay ? undefined : audio.prepareStart()
  btn('start').disabled = btn('multiplayer').disabled = true
  if (!ready) el('loading').textContent = 'Preparing the hill…'
  await Promise.all([boot, sound])
  if (!ready) {
    loading = false
    close()
    return
  }
  el('loading').textContent = ''
  if (!replay) {
    seed = match?.seed ?? newSeed()
    match?.startTurn()
    runner = turnInfo(match)
    peak = 0
    recording = []
    replayCameras = new ReplayCameras()
    wasBest = false
    replayable = true
  }
  race.dispose()
  race = await Race.create(seed)
  close()
  audio.reset()
  setScreen(replay ? 'replay' : 'race')
  playback = 0
  accum = 0
  t = replay ? -1 : -introSeconds
  if (!replay) audio.start()
  render(0.01, true)
  stamp = performance.now()
  loading = false
  btn('start').disabled = btn('multiplayer').disabled = false
}
function celebrate() {
  // Commit the live result at the line. Skipping the shot or watching a
  // replay must never advance a multiplayer match a second time.
  const finish = race.runners[0].finishTime!
  wasBest = saveTime(runner, finish)
  match?.finish(finish)
  const winner = race.runners.find((r) => r.place === 1)!
  champion = winner.index
  celebrationTime = 0
  el('champion').textContent = '#' + view.bib(champion) + (champion ? '' : ' · ' + (runner || 'You'))
  el('winningTime').textContent = timeText(winner.finishTime!) + ' s'
  setScreen('celebration')
  view.celebrate(champion, celebrationTime, t)
}
function results() {
  const p = race.runners[0],
    finish = p.finishTime!
  setScreen('results')
  show('results')
  el('raceTime').textContent = timeText(finish) + ' s'
  el('peak').textContent = String(Math.round(peak * 3.6))
  el('tumbles').textContent = String(p.falls)
  el('fallName').textContent = p.falls === 1 ? 'Fall' : 'Falls'
  el('round').hidden = !match
  el('winner').hidden = !!match
  el('results').classList.toggle('final', !!match?.complete)
  if (match) {
    el('outcome').textContent =
      (match.complete ? 'Last run' : 'Runner') + '  /  ' + runner + (wasBest ? '  ·  New personal best!' : '')
    matchResults(match, runner)
  } else {
    if (runner) el('label').textContent = 'Race results  /  ' + runner
    el('heading').textContent = p.place === 1 ? 'You won!' : p.place + ordinal(p.place) + ' place'
    el('outcome').textContent =
      (p.place === 1
        ? 'The Double Gloucester is yours!'
        : 'You finished ' +
          (finish - Math.min(...race.runners.map((r) => r.finishTime ?? Infinity))).toFixed(2) +
          ' s behind the winner.') + (wasBest ? ' New personal best.' : '')
    el('winner').textContent = race.cheese.finishTime
      ? 'The cheese crossed the line in ' + (race.cheese.finishTime + 1).toFixed(2) + ' s.'
      : 'The cheese went into the sidelines.'
    el('again').querySelector('span')!.textContent = 'Race again'
  }
  btn('watch').hidden = !replayable
}
function endReplay() {
  if (screen !== 'replay') return
  // Finish the captured run at simulation speed if replay was skipped.
  while (playback < recording.length) race.step(recording[playback++])
  results()
}
function escape() {
  if (loading) return
  if (panel) back()
  else if (screen === 'race') show('paused')
  else if (screen === 'replay') endReplay()
  else if (screen === 'celebration') results()
}
function toggleSound() {
  options.mute = !options.mute
  configure()
}
function camera() {
  options.wide = !options.wide
  configure()
}
function full() {
  const promise = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen()
  promise.catch(() => {
    btn('fullscreen').hidden = true
  })
}
btn('fullscreen').hidden = !document.fullscreenEnabled
btn('fullscreen').onclick = full
btn('start').onclick = btn('retry').onclick = () => void start()
btn('multiplayer').onclick = () => show('setup')
btn('records').onclick = () => show('profiles')
playerForms(
  close,
  () => gamepad,
  (names) => {
    if (loading) return
    match = new Match(names, newSeed())
    void start()
  },
)
btn('again').onclick = () => {
  if (loading) return
  if (match?.complete) match = new Match(match.names, newSeed())
  void start()
}
btn('watch').onclick = () => void start(true)
btn('exitReplay').onclick = endReplay
btn('skipCelebration').onclick = results
btn('controls').onclick = () => {
  audio.welcome()
  show('help')
}
btn('course').onclick = () => {
  audio.welcome()
  show('guide')
}
for (const id of ['settings', 'pauseSettings']) btn(id).onclick = () => show('options')
btn('pauseHelp').onclick = () => show('help')
btn('pauseGame').onclick = () => show('paused')
for (const id of ['resume', 'close']) btn(id).onclick = back
for (const id of ['mute', 'toggleAudio']) btn(id).onclick = toggleSound
btn('quality').onclick = () => {
  options.low = !options.low
  configure()
}
btn('motion').onclick = () => {
  options.shake = !options.shake
  configure()
}
btn('angle').onclick = camera
document.querySelectorAll<HTMLButtonElement>('[data-back]').forEach((b) => (b.onclick = back))
document.querySelectorAll<HTMLButtonElement>('[data-home]').forEach((b) => (b.onclick = home))
dialog.oncancel = (e) => {
  e.preventDefault()
  back()
}
const points = Array.from({ length: 91 }, (_, d) => d * 4.84 + 2 + ',' + (7 - ground(0, d) * 1.72)).join(' ')
el('profile').innerHTML =
  '<path d="M2 7H438M2 54H438M2 101H438" stroke="#fff3" stroke-dasharray="4 4"/><polygon fill="#ffc12f23" points="2,110 ' +
  points +
  ' 438,110"/><polyline points="' +
  points +
  '" fill="none" stroke="#ffc12f" stroke-width="3"/>'
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || loading || e.isComposing) return
  gamepad = false
  if (e.target instanceof HTMLInputElement && e.code !== 'Escape') return
  if (e.code === 'Escape' || (e.code === 'KeyP' && screen === 'race')) {
    e.preventDefault()
    if (!e.repeat) escape()
    return
  }
  if (!e.repeat && e.code === 'KeyM') toggleSound()
  if (!e.repeat && e.code === 'KeyF') full()
  if (panel) return
  if (screen === 'celebration' && (e.code === 'Enter' || e.code === 'Space')) {
    e.preventDefault()
    if (!e.repeat) results()
    return
  }
  if (
    (e.code === 'Enter' || e.code === 'Space') &&
    screen === 'home' &&
    document.activeElement === document.body
  ) {
    e.preventDefault()
    if (!e.repeat) void start()
    return
  }
  if (screen !== 'race') return
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
  if (!e.repeat && e.code === 'KeyC') camera()
  keys.add(e.code)
})
addEventListener('keyup', (e) => {
  keys.delete(e.code)
})
canvas.oncontextmenu = (e) => e.preventDefault()
addEventListener('pointerdown', () => {
  gamepad = false
})
canvas.onpointerdown = (e) => {
  if (screen !== 'race' || panel) return
  canvas.setPointerCapture(e.pointerId)
  e.preventDefault()
  origin = e.clientX
  mouse = e.buttons
}
canvas.onpointermove = (e) => {
  if (!mouse) return
  mouse = e.buttons
  steering = Math.max(-1, Math.min(1, (e.clientX - origin) / (innerWidth * 0.19)))
}
canvas.onpointerup = canvas.onpointercancel = () => {
  mouse = steering = 0
}
function pauseAway() {
  clear()
  if (screen === 'race' && !panel && !loading) show('paused')
}
addEventListener('blur', pauseAway)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseAway()
})
let lastButtons: boolean[] = [],
  axisY = 0,
  acceptHeld = false
function controls(): Input {
  const pad = Array.from(navigator.getGamepads?.() ?? []).find((p) => p?.connected)
  const buttons = pad?.buttons.map((b) => b.pressed) ?? []
  const pressed = (n: number) => buttons[n] && !lastButtons[n]
  // A held across a menu transition is still accepting the selection.
  // Wait for a release before handing that same button to the jump control.
  if (!buttons[0]) acceptHeld = false
  else if (panel || screen !== 'race') acceptHeld = true
  const axis = (i: number) => {
    const v = pad?.axes[i] ?? 0
    return Math.sign(v) * frac((Math.abs(v) - 0.17) / 0.79)
  }
  const y = axis(1),
    x = axis(0)
  if (buttons.some(Boolean) || x || y) gamepad = true
  if (loading) {
    lastButtons = buttons
    return { forward: 0, steer: 0, jump: false, sprint: false }
  }
  if (pressed(1) || (pressed(9) && screen !== 'home')) escape()
  else if (panel || screen === 'home') {
    const dir =
      pressed(12) || pressed(14) || (y < -0.6 && axisY >= -0.6)
        ? -1
        : pressed(13) || pressed(15) || (y > 0.6 && axisY <= 0.6)
          ? 1
          : 0
    const list = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        panel
          ? 'dialog section:not([hidden]) button'
          : '#start,#multiplayer,#records,#controls,#course,.tools button',
      ),
    ).filter((b) => b.offsetWidth && !b.disabled)
    let i = list.indexOf(document.activeElement as HTMLButtonElement)
    if (dir && list.length) {
      i = i === -1 ? 0 : (i + list.length + dir) % list.length
      list[i].focus()
    }
    if (pressed(0) || pressed(9)) {
      if (panel === 'setup' && i < 0) btn('startMatch').click()
      else list[Math.max(i, 0)]?.click()
    }
  } else if (pressed(0) && screen === 'replay') endReplay()
  else if (pressed(0) && screen === 'celebration') results()
  else if (pressed(3)) camera()
  lastButtons = buttons
  axisY = y
  const held = (...codes: string[]) => codes.some((k) => keys.has(k))
  const sprint = held('ShiftLeft', 'ShiftRight') || !!(mouse & 2) || !!buttons[7]
  const brake = held('KeyS', 'ArrowDown') || buttons[6] || y > 0.45
  return {
    forward: brake ? -1 : held('KeyW', 'ArrowUp') || mouse & 3 || buttons[7] ? 1 : Math.max(0, -y),
    steer: Number(held('KeyD', 'ArrowRight')) - Number(held('KeyA', 'ArrowLeft')) || steering || x,
    jump: held('Space') || !!(mouse & 4) || (!!buttons[0] && !acceptHeld),
    sprint,
  }
}
function render(dt: number, cut = false) {
  const p = race.runners[0],
    wheel = race.cheese,
    replay = screen === 'replay'
  const leader = replay ? undefined : match?.ghost
  const ghost = leader?.run.at(Math.round(t / Race.dt))
  const m = view.frame(
    race,
    t,
    dt,
    replay ? replayCameras.at(t) : options.wide ? 'wide' : 'chase',
    cut,
    ghost,
  )
  if (replay) return
  const dist = Math.hypot(p.pos.x - wheel.pos.x, p.pos.z - wheel.pos.z, p.pos.y - wheel.pos.y)
  audio.update({
    time: t,
    speed: p.speed,
    mode: p.mode,
    falls: p.falls,
    place: p.place,
    finishTime: p.finishTime,
    impact: p.impact,
    cheeseDistance: dist,
    cheeseSpeed: wheel.speed,
  })
  el('field').hidden = t <= 0
  el('position').textContent = t <= 0 ? '#27' : String(p.place)
  el('ordinal').textContent = t <= 0 ? '' : ordinal(p.place)
  el('time').textContent = timeText(Math.max(0, p.finishTime ?? t))
  el('pace').firstChild!.textContent = Math.round(p.speed * 3.6) + ' '
  el('progress').style.width = 100 * frac(-p.pos.z / FINISH) + '%'
  el('wheel-progress').hidden = wheel.finishTime !== null
  el('wheel-progress').style.left = 100 * frac(-wheel.pos.z / FINISH) + '%'
  el('ghost-progress').hidden = !ghost
  el('ghostMarker').toggleAttribute('hidden', !m.ghost)
  if (m.ghost) {
    el('ghostMarker').style.left = m.ghost.x + '%'
    el('ghostMarker').style.top = m.ghost.y + '%'
  }
  if (ghost) {
    el('ghost-progress').style.left = 100 * frac(-ghost.pos.z / FINISH) + '%'
    el('ghostGap').textContent = gapText(p.pos.z, ghost.pos.z)
  } else if (leader) {
    el('ghostGap').textContent =
      t < 0 ? 'Starts at GO' : 'Finished  ·  +' + (t - leader.time).toFixed(2) + ' s'
  }
  for (const stat of ['balance', 'stamina'] as const) {
    el(stat).style.transform = 'scaleX(' + p[stat] + ')'
    el(stat).style.backgroundColor = p[stat] < 0.23 ? '#ff583d' : ''
  }
  el('cue').textContent =
    t < -3 ? '' : t < -2 ? 'Ready' : t < -1 ? 'Steady' : t < 0 ? 'Cheese!' : t < 0.73 ? 'Go!' : ''
  el('hint').textContent =
    t < 0 || (p.speed < 0.5 && p.pos.z > 0)
      ? gamepad
        ? 'Left stick ↑  Run   ·   RT  Sprint   ·   A  Jump'
        : 'W  Run   ·   A/D  Steer    ·    Shift  Sprint    ·    Space  Jump'
      : p.mode === 'fall'
        ? gamepad
          ? 'Hold LT to recover'
          : 'Hold S to recover'
        : p.balance < 0.22
          ? 'Ease off to regain balance'
          : p.exhausted
            ? 'Catching your breath'
            : ''
  el('locator').hidden = !m.on || t < -0.9 || wheel.finishTime !== null || dist < 4
  el('locator').style.left = m.x + '%'
  el('locator').style.top = m.y + '%'
  // Let the ghost stay readable when both markers cross. The cheese
  // remains visible on the course bar.
  let opacity = 1
  if (m.ghost) {
    const dx = ((m.x - m.ghost.x) * innerWidth) / 100
    const dy = ((m.y - m.ghost.y) * innerHeight) / 100
    opacity = smooth(24, 42, Math.hypot(dx, Math.max(0, -dy, dy - 50)))
  }
  el('locator').style.opacity = String(opacity)
}
function loop(now: number) {
  const dt = Math.min(0.16, Math.max(0, (now - stamp) * 0.001))
  stamp = now
  const input = controls()
  if (!panel && !loading && (screen === 'race' || screen === 'replay')) {
    const replay = screen === 'replay'
    accum += dt * (replay ? 0.77 : 1)
    while (accum >= Race.dt) {
      accum -= Race.dt
      if (t < -1.00001) {
        t += Race.dt
        continue
      }
      if (replay) {
        if (playback === recording.length) break
        race.step(recording[playback++])
      } else {
        race.step(input)
        audio.fallSounds.sample(race.time, race.runners)
        if (match && race.time >= 0) match.recording.capture(race.runners[0])
        if (recording.length < 120 * 120) {
          recording.push(input)
          replayCameras.record(race.time, race.runners[0])
        } else replayable = false
        peak = Math.max(peak, race.runners[0].speed)
      }
      t = race.time
      if (race.runners[0].finishTime !== null) break
    }
    render(dt)
    if (replay && (race.runners[0].finishTime !== null || playback === recording.length)) results()
    else if (!replay && race.runners[0].finishTime !== null) celebrate()
  } else if (screen === 'celebration') {
    celebrationTime += dt
    view.celebrate(champion, celebrationTime, t)
    const duration = champion === 0 ? 5 : 3
    if (celebrationTime >= duration) results()
  }
  requestAnimationFrame(loop)
}
setScreen('home')
if (options.mute) audio.setMuted(true)
requestAnimationFrame(loop)
