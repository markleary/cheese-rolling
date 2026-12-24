import { checkLineup, cleanName, type Match, RecordBook, timeText } from './match'

const el = (id: string) => document.getElementById(id)!
const input = (id: string) => el(id) as HTMLInputElement
const lineup = el('lineup')
const fields = () => Array.from(lineup.querySelectorAll('input'))
const format = (seconds: number) => (seconds ? timeText(seconds) + ' s' : '—')
const book = new RecordBook()
const unavailable = 'Storage unavailable. Times will last until you leave this page.'

export function homeRecord() {
  book.refresh()
  el('soloPlayer').textContent = book.solo || 'Guest'
  el('record').textContent = format(book.best(book.solo))
}

function updateNames() {
  book.refresh()
  const names = new Set([...book.leaders.map((entry) => entry.name), ...book.lineup, book.solo])
  names.delete('')
  el('savedNames').replaceChildren(...Array.from(names, (name) => new Option(name, name)))
  for (const note of document.querySelectorAll('.storageNote'))
    note.textContent = book.saved ? 'Names and best times are saved in this browser.' : unavailable
}

function addRow(value = '') {
  const row = document.createElement('div')
  row.className = 'entrant'
  const index = document.createElement('span')
  const field = document.createElement('input')
  field.maxLength = 20
  field.autocomplete = 'off'
  field.spellcheck = false
  field.setAttribute('list', 'savedNames')
  field.value = value
  const best = document.createElement('strong')
  const update = () => {
    best.textContent = format(book.best(cleanName(field.value)))
    field.removeAttribute('aria-invalid')
    el('setupError').textContent = ''
  }
  field.oninput = update
  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = 'removePlayer'
  remove.innerHTML = '<svg aria-hidden="true"><use href="#cross"/></svg>'
  remove.onclick = () => {
    const neighbour = row.nextElementSibling ?? row.previousElementSibling
    row.remove()
    numberRows()
    el('setupError').textContent = ''
    neighbour?.querySelector('input')?.focus()
  }
  row.append(index, field, best, remove)
  lineup.append(row)
  update()
  return field
}

function numberRows() {
  const inputs = fields()
  inputs.forEach((field, i) => {
    const row = field.parentElement!
    const remove = row.querySelector('button')!
    row.firstElementChild!.textContent = String(i + 1).padStart(2, '0')
    field.placeholder = 'Player ' + (i + 1)
    field.setAttribute('aria-label', field.placeholder + ' name')
    remove.hidden = inputs.length <= 2
    remove.setAttribute('aria-label', 'Remove player ' + (i + 1))
  })
}

// Controllers can start a match without a keyboard. The generated names
// stay editable, and a returning group gets its previous lineup.
function defaultName() {
  const names = fields().map((f) => cleanName(f.value).toLowerCase())
  let n = 1
  while (names.includes('player ' + n)) n++
  return 'Player ' + n
}

export function setupPlayers(gamepad: boolean) {
  updateNames()
  lineup.replaceChildren()
  for (const name of book.lineup.length ? book.lineup : [book.solo, ''])
    addRow(!name && gamepad ? defaultName() : name)
  numberRows()
  fields()[0].select()
}

export function showPlayers() {
  updateNames()
  el('nameError').textContent = ''
  input('soloName').value = book.solo
  const bests = el('bests')
  bests.replaceChildren()
  for (const { name, best } of book.leaders) {
    const row = document.createElement('button')
    row.className = 'option'
    const label = document.createElement('span')
    label.textContent = name
    const time = document.createElement('strong')
    time.textContent = format(best)
    row.append(label, time)
    row.onclick = () => select(name)
    bests.append(row)
  }
  if (!bests.childElementCount) bests.textContent = 'Finish a race with a name to set your first time.'
  el('guestBest').textContent = format(book.best(''))
  input('soloName').select()
}

let onSelect: () => void
function select(name: string) {
  book.select(name)
  homeRecord()
  onSelect()
}

export function playerForms(close: () => void, usingPad: () => boolean, start: (names: string[]) => void) {
  onSelect = close
  el('guest').onclick = () => select('')
  el('soloForm').onsubmit = (event) => {
    event.preventDefault()
    const name = cleanName(input('soloName').value)
    if (!name) {
      el('nameError').textContent = 'Enter a name or choose guest.'
      input('soloName').focus()
      return
    }
    select(name)
  }
  el('addPlayer').onclick = () => {
    const field = addRow(usingPad() ? defaultName() : '')
    numberRows()
    field.focus()
  }
  el('setupForm').onsubmit = (event) => {
    event.preventDefault()
    const names = fields().map((f) => cleanName(f.value))
    const invalid = checkLineup(names)
    if (invalid) {
      el('setupError').textContent = invalid.message
      const field = fields()[invalid.index]
      field.setAttribute('aria-invalid', 'true')
      field.focus()
      return
    }
    book.remember(names)
    start(names)
  }
}

export function turnInfo(match?: Match) {
  const runner = match?.next ?? book.solo
  el('ghostInfo').hidden = !match?.ghost
  el('ghostName').textContent = match?.ghost?.name ?? ''
  el('turnInfo').hidden = !runner
  el('turnName').textContent = runner
  el('turnCount').textContent = match ? 'Turn ' + (match.turn + 1) + ' / ' + match.names.length : 'Solo'
  const target = match?.target ?? book.best(runner)
  el('targetTime').textContent = target ? (match?.target ? 'To beat ' : 'Best ') + format(target) : ''
  return runner
}

export function saveTime(name: string, finish: number) {
  const improved = book.record(name, finish)
  el('saveWarning').textContent = book.saved ? '' : unavailable
  return improved
}

export function matchResults(match: Match, runner: string) {
  const scores = match.standings()
  const table = el('standings').querySelector('tbody')!
  table.replaceChildren()
  for (const score of scores) {
    const row = table.insertRow()
    row.classList.toggle('leader', score.rank === 1)
    row.classList.toggle('latest', score.name === runner)
    row.insertCell().textContent = score.rank ? String(score.rank) : '–'
    const name = row.insertCell()
    name.textContent = score.name
    name.className = 'name'
    const time = row.insertCell()
    time.className = 'score'
    time.textContent = score.time === null ? '—' : format(score.time)
    row.insertCell().textContent = format(book.best(score.name))
  }
  el('round').querySelector('.scroll')!.scrollTop = 0
  el('label').textContent = match.complete
    ? 'Multiplayer  /  Final standings'
    : 'Multiplayer  /  Turn ' + match.turn + ' of ' + match.names.length
  el('heading').textContent = !match.complete
    ? 'Turn complete'
    : scores[1].rank === 1
      ? 'Joint winners!'
      : scores[0].name + ' wins!'
  el('pass').hidden = match.complete
  el('upNext').textContent = match.next ?? ''
  el('again').querySelector('span')!.textContent = match.complete ? 'Rematch' : 'Start next turn'
}
