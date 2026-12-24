// Offline only. Run node --env-file=.env tools/audio.mjs [cue names...]
// Requires FFmpeg and uses ElevenLabs credits only for missing cues.
import { existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const voice = '6WwXjDDEMyNmFG95zycZ' // Eldrin, Crisp British Baritone
const lines = {
  welcome:
    "[sports commentator] Welcome to Cooper's Hill, Gloucestershire. Sixteen runners, one Double Gloucester!",
  ready: '[calling out] One to be ready!',
  steady: '[calling out] Two to be steady!',
  cheese: '[calling out] Three to prepare!',
  go: '[shouts excitedly] Four to be off!',
  charge: '[excited sports commentator] And down they come! Look at the speed of that cheese!',
  fall: '[surprised] Oh! A nasty tumble for number twenty-seven!',
  lead: '[excited] Twenty-seven takes the lead!',
  chase: '[sports commentator] Keep an eye on twenty-seven in the red!',
  win: "[excited sports commentator] It's twenty-seven! First across the line! The cheese is yours!",
  finish: '[upbeat sports commentator] And twenty-seven makes it home! What a race!',
}
const effects = {
  chant: [
    2.6,
    false,
    'A large crowd of British men and women outdoors emphatically shouting in unison: "CHEESE! CHEESE! CHEESE!" Exactly three clearly articulated shouts of the word cheese, evenly spaced, rising excitement, Gloucestershire English accents. Close field recording, voices only, no music.',
  ],
  crowd: [
    9,
    true,
    'Field recording from the sidelines of an outdoor race in an English meadow. Dense crowd of hundreds of spectators cheering, clapping, scattered whoops and shouts at a distance. Continuous lively atmosphere. No intelligible speech or music.',
  ],
  breeze: [
    5,
    true,
    'Field recording of soft steady English countryside wind in the grass and leaves of the trees, a gentle unchanging breezy hiss in the treetops. No other sounds.',
  ],
  roll: [
    2.5,
    true,
    'Close foley of a small heavy solid rubber wheel rolling rapidly across rough grassy ground, soft irregular fluttering impacts and grass rustle. Dry and isolated.',
  ],
  shoe: [
    0.6,
    false,
    'One single quick running footstep, athletic trainer landing firmly on slightly damp grassy soil, muffled thump with grass crunch. Close dry isolated foley.',
  ],
  tread: [
    0.65,
    false,
    'One footstep, quick short thump as a soft trainer sole strikes a grassy lawn. Quiet crunch and rustle on grass. Close field recording.',
  ],
  hit: [
    1.4,
    false,
    'Single heavy body fall into soft grassy earth, deep dull whump followed by a short rolling scuffle of cloth and grass. Close foley, no voice.',
  ],
  crunch: [
    0.75,
    false,
    'One immediate, visceral bone crunch on a hard landing. A tight cluster of short, dry brittle cracks with a dense low crunch underneath. Close-miked stunt foley, isolated, no room echo, no voices or music.',
  ],
  snap: [
    0.6,
    false,
    'A single sharp bone snapping under sudden pressure, followed immediately by a short splintering crunch. Realistic dry celery and chicken bone foley, close and punchy, isolated, no voices, no music.',
  ],
  jump: [
    0.65,
    false,
    'A short soft swish of a sports jacket rushing past the microphone. One natural fabric whoosh, dry isolated foley.',
  ],
  roar: [
    4,
    false,
    'Sudden eruption of loud cheers from hundreds of spectators at an outdoor footrace finish line, excited whoops and applause swelling then fading. No intelligible speech or music.',
  ],
}

const cache = '.artifacts/audio'
const output = 'public/audio'
mkdirSync(cache, { recursive: true })
mkdirSync(output, { recursive: true })
const requested = process.argv.slice(2)
for (const name of requested.length ? requested : [...Object.keys(lines), ...Object.keys(effects)]) {
  if (!Object.hasOwn(lines, name) && !Object.hasOwn(effects, name)) throw new Error('Unknown cue: ' + name)
  const target = output + '/' + name + '.mp3'
  if (existsSync(target)) continue
  const speech = Boolean(lines[name])
  const [duration_seconds, loop, text] = effects[name] ?? []
  const endpoint = speech ? 'text-to-speech/' + voice : 'sound-generation'
  const body = speech
    ? { model_id: 'eleven_v4', text: lines[name], voice_settings: { stability: 0.5 }, seed: 27 }
    : { model_id: 'eleven_text_to_sound_v3', text, duration_seconds, loop, prompt_influence: 0.45 }
  const version = createHash('sha256')
    .update(endpoint + JSON.stringify(body))
    .digest('hex')
    .slice(0, 12)
  const source = cache + '/' + name + '-' + version + '.mp3'
  if (!existsSync(source)) {
    const key = process.env.ELEVENLABS_API_KEY
    if (!key) throw new Error('Set ELEVENLABS_API_KEY in your local .env file')
    const response = await fetch(
      'https://api.elevenlabs.io/v1/' + endpoint + '?output_format=mp3_44100_128',
      {
        method: 'POST',
        headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90000),
      },
    )
    if (!response.ok) {
      const { detail } = await response.json().catch(() => ({}))
      throw new Error(
        [
          name,
          response.status,
          detail?.status,
          detail?.message?.replaceAll(key, '[redacted]').replace(/sk_\S+/g, '[redacted]'),
        ].join(' '),
      )
    }
    writeFileSync(source, Buffer.from(await response.arrayBuffer()))
  }
  // Avoid playback lag on the start calls and impact transients.
  const trim = 'silenceremove=start_periods=1:start_duration=0.005:start_threshold=-44dB:start_silence=0.012'
  const filters = loop ? [] : [trim, 'areverse', trim, 'areverse']
  // Keep each starter's call inside its one-second slot without pitch shifting it.
  if (['ready', 'steady', 'cheese', 'go'].includes(name)) {
    const samples = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      source,
      '-af',
      filters.join(','),
      '-ar',
      '16000',
      '-ac',
      '1',
      '-f',
      's16le',
      '-',
    ])
    filters.push('atempo=' + Math.max(1, samples.length / (32000 * 0.915)))
  }
  filters.push('loudnorm=I=-17:TP=-2:LRA=10')
  const temporary = source + '.processed.mp3'
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-i',
    source,
    '-af',
    filters.join(','),
    '-ar',
    '44100',
    '-b:a',
    '128k',
    temporary,
  ])
  renameSync(temporary, target)
  const duration = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', target],
    { encoding: 'utf8' },
  )
  console.log(name, duration.trim())
}
