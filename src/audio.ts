import type { Runner } from './simulation'

// Only local, pre-rendered ElevenLabs clips are played. The offline generator
// and its key never ship to the browser.
export const introSeconds = 5.8
const startCalls = ['ready', 'steady', 'cheese', 'go'] as const
const clips = [
  'chant',
  ...startCalls,
  'crowd',
  'breeze',
  'roll',
  'shoe',
  'tread',
  'hit',
  'snap',
  'crunch',
  'jump',
  'roar',
  'welcome',
  'charge',
  'fall',
  'lead',
  'chase',
  'win',
  'finish',
] as const
type Clip = (typeof clips)[number]
type Playing = { source: AudioBufferSourceNode; level: GainNode }
type Frame = {
  time: number
  mode: 'idle' | 'run' | 'fall' | 'jump' | 'finish'
  speed: number
  falls: number
  place: number
  finishTime: number | null
  impact?: number
  cheeseDistance?: number
  cheeseSpeed?: number
}

type Athlete = Pick<Runner, 'index' | 'pos' | 'falls' | 'landingShock' | 'finishTime'>
type FallCue = { name: 'snap' | 'crunch'; volume: number; pan: number }

// A landing may only last one physics tick. Keep the loudest new impact
// until the next rendered frame, with the player's own falls always first.
export class FallSounds {
  private readonly heard: number[] = []
  private nextRival = 0
  private pending?: FallCue

  sample(time: number, runners: readonly Athlete[]) {
    const listener = runners[0].pos
    for (const { index, falls, landingShock, finishTime, pos } of runners) {
      // About the hardest sixth of tumbles in seeded heats, in m/s per tick.
      if (landingShock < 3 || finishTime !== null || this.heard[index] === falls) continue
      this.heard[index] = falls
      if (index && time < this.nextRival) continue
      const dx = pos.x - listener.x
      const distance = Math.hypot(dx, pos.y - listener.y, pos.z - listener.z)
      const strength = Math.min(1, (landingShock - 3) / 2)
      const volume = (0.86 + 0.14 * strength) * (index ? 0.8 * (1 - distance / 9) : 1)
      // A distant impact buried under the crowd shouldn't silence a close one.
      if (volume < 0.15 || (this.pending && this.pending.volume >= volume)) continue
      this.pending = {
        name: landingShock >= 4 ? 'crunch' : 'snap',
        volume,
        pan: (dx / Math.max(2, distance)) * 0.85,
      }
    }
  }

  take(time: number) {
    const cue = this.pending
    this.pending = undefined
    if (cue) this.nextRival = time + 0.65
    return cue
  }
}

export class RaceAudio {
  fallSounds = new FallSounds()
  private chantReady?: Promise<void>
  private context?: AudioContext
  private master?: GainNode
  private readonly buffers = new Map<Clip, AudioBuffer>()
  private readonly sources = new Set<AudioBufferSourceNode>()
  private readonly loops = new Map<Clip, Playing>()
  private speech?: Playing
  private paused = false
  private racing = false
  private welcomed = false
  private introPending = false
  muted = false

  private last?: Frame
  private readonly called = new Set<Clip>()
  private callAfter = 0
  private nextStep = 0
  private left = false
  private nextImpact = 0
  private latestFall = -Infinity

  unlock() {
    if (!window.AudioContext) return
    if (!this.context) {
      const ctx = (this.context = new AudioContext())
      this.master = ctx.createGain()
      this.master.gain.value = this.muted ? 0 : 0.88
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -6
      limiter.knee.value = 6
      limiter.ratio.value = 8
      this.master.connect(limiter).connect(ctx.destination)
      for (const name of clips) {
        const decoded = fetch('audio/' + name + '.mp3')
          .then((response) => response.arrayBuffer())
          .then((bytes) => ctx.decodeAudioData(bytes))
          .then((buffer) => {
            this.buffers.set(name, buffer)
            if (name === 'welcome' && this.introPending && !this.muted) this.speak('welcome')
          })
          .catch(() => console.warn('Could not load race audio', name))
        if (name === 'chant') this.chantReady = decoded
      }
    }
    if (!this.paused && this.context.state !== 'running') void this.context.resume()
  }

  async prepareStart() {
    this.unlock()
    // Give a cold browser time to decode the first cue. A slow or missing
    // audio resource must never keep the race from starting.
    if (!this.muted && this.chantReady && !this.buffers.has('chant')) {
      await Promise.race([this.chantReady, new Promise((resolve) => setTimeout(resolve, 1500))])
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (!muted) this.unlock()
    this.master?.gain.setTargetAtTime(muted ? 0 : 0.88, this.context!.currentTime, 0.02)
  }

  pause(paused: boolean) {
    this.paused = paused
    if (paused) void this.context?.suspend()
    else void this.context?.resume()
  }

  welcome() {
    if (this.welcomed || this.muted || this.racing) return
    this.unlock()
    this.welcomed = true
    if (this.buffers.has('welcome')) this.speak('welcome')
    else this.introPending = true
  }

  start() {
    this.reset()
    this.racing = true
    this.unlock()
  }

  reset() {
    for (const source of this.sources) source.stop()
    this.sources.clear()
    this.loops.clear()
    this.speech = undefined
    this.introPending = false
    this.racing = false
    this.last = undefined
    this.fallSounds = new FallSounds()
    this.called.clear()
    this.callAfter = this.nextStep = this.nextImpact = 0
    this.latestFall = -Infinity
    if (this.paused) this.pause(false)
  }

  private play(name: Clip, volume: number, rate = 1, loop = false, pan = 0): Playing | undefined {
    const ctx = this.context
    const buffer = this.buffers.get(name)
    if (!ctx || !this.master || !buffer) return
    const source = ctx.createBufferSource()
    const level = ctx.createGain()
    level.gain.value = volume
    source.buffer = buffer
    source.playbackRate.value = rate
    source.loop = loop
    source.connect(level)
    if (pan) {
      const panner = ctx.createStereoPanner()
      panner.pan.value = pan
      level.connect(panner).connect(this.master)
    } else level.connect(this.master)
    source.onended = () => {
      this.sources.delete(source)
      if (this.speech?.source === source) this.speech = undefined
    }
    this.sources.add(source)
    source.start()
    return { source, level }
  }

  private fadeOut({ level, source }: Playing, duration = 0.08) {
    const now = this.context!.currentTime
    level.gain.setValueAtTime(level.gain.value, now)
    level.gain.linearRampToValueAtTime(0, now + duration)
    source.stop(now + duration)
  }

  private ambient(name: Clip, volume: number, rate = 1) {
    const sound = this.loops.get(name) ?? this.play(name, 0, rate, true)
    if (!sound) return
    this.loops.set(name, sound)
    const now = this.context!.currentTime
    sound.level.gain.setTargetAtTime(volume * (this.speech ? 0.67 : 1), now, 0.12)
    sound.source.playbackRate.setTargetAtTime(rate, now, 0.08)
  }

  private speak(name: Clip) {
    if (this.speech) this.fadeOut(this.speech)
    this.speech = this.play(name, 0.95)
    this.called.add(name)
  }

  // Use simulation time for triggers, so pause, restarts and low frame rates
  // cannot leave a scheduled countdown playing over the next heat.
  update(frame: Frame) {
    const landing = this.fallSounds.take(frame.time)
    if (!this.racing || this.paused || this.context?.state !== 'running') return
    const {
      time,
      speed,
      mode,
      place,
      falls,
      finishTime,
      impact = 0,
      cheeseDistance = 6,
      cheeseSpeed = 7,
    } = frame
    const previous = this.last
    this.last = frame
    if (finishTime !== null) {
      for (const [name, sound] of this.loops) this.fadeOut(sound, name === 'crowd' ? 4.7 : 0.25)
      this.loops.clear()
      // The roar builds over its first second as the winner lifts the wheel.
      this.play('roar', 0.75)
      this.speak(place === 1 ? 'win' : 'finish')
      this.racing = false
      return
    }

    const cue = time >= -5.6 && time < -5.35 ? 'chant' : startCalls[Math.floor(time + 3)]
    if (cue && !this.called.has(cue) && this.buffers.has(cue)) this.speak(cue)
    this.ambient('crowd', time < 0 ? 0.12 : 0.25)
    this.ambient('breeze', 0.035 + Math.min(0.14, speed * 0.01), 0.9 + Math.min(speed, 18) * 0.019)
    const rollVolume = Math.min(0.43, cheeseSpeed * 0.075) / (1 + (cheeseDistance / 5) ** 2)
    if (time >= -1) this.ambient('roll', rollVolume, 0.75 + Math.min(cheeseSpeed / 22, 0.8))
    if (time < 0) return

    if (landing && !this.muted) {
      this.play(landing.name, landing.volume, 0.78 + Math.random() * 0.18, false, landing.pan)
    }
    if (mode === 'jump' && previous?.mode !== 'jump') this.play('jump', 0.33)
    const fall = falls > (previous?.falls ?? 0)
    if (fall) this.latestFall = time
    if (fall || (time >= this.nextImpact && impact > 0.25 && impact > (previous?.impact ?? 0))) {
      this.play('hit', fall ? 0.92 : 0.35 + impact * 0.46, 0.86 + Math.random() * 0.24)
      this.nextImpact = time + 0.24
    }
    if (mode === 'run' && speed > 0.8 && time >= this.nextStep) {
      this.left = !this.left
      this.play(
        this.left ? 'shoe' : 'tread',
        this.left ? 0.19 : 0.28,
        0.95 + Math.random() * 0.18,
        false,
        this.left ? -0.15 : 0.15,
      )
      this.nextStep = time + 1 / Math.min(4.8, 1.65 + speed * 0.23)
    }

    if (time < 1.05 || time > 8.5 || time < this.callAfter || this.speech) return
    if (!this.called.has('charge') && time < 2) this.speak('charge')
    else if (time - this.latestFall < 0.8 && !this.called.has('fall')) this.speak('fall')
    else if (place === 1 && previous && previous.place > 1 && !this.called.has('lead')) this.speak('lead')
    else if (time > 8 && mode === 'run' && !this.called.has('chase') && !this.called.has('lead'))
      this.speak('chase')
    else return
    this.callAfter = time + 5.5
  }
}
