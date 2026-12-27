import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { staff, deskPositions } from '../application/staff.js'
import { createPatrols } from '../application/patrol.mjs'

const db = new DatabaseSync(':memory:')
let run = createPatrols(db)
const id = 'a'.repeat(32)

const second = 'b'.repeat(32)
const solo = 'c'.repeat(32)
const screens = new Map(
  [id, second, solo].map((owner) => [
    owner,
    {
      owner,
      shared: owner !== solo,
      monsterId: 'campus-1',
      quarry: 'moss',
      ready: 'campus-1',
      position: [2, 0],
      anchor: [0, 0],
    },
  ]),
)
const act = (id, command, time, phone = false) =>
  run(
    {
      id,
      command,
      state: phone ? {} : { screen: id },
      screenFor: (key) => screens.get(key),
    },
    time,
  )
assert.equal(act(id, 'attack', 1000).enemy, 23)
assert.equal(act(second, 'attack', 1100).enemy, 10)
assert.equal(act(solo, 'attack', 1200).enemy, 23)
assert.equal(act(id, null, 1300).enemy, 10)
const kill = act(id, 'attack', 1500)
assert.equal(kill.respawns['campus-1'], 31500)
assert.equal(kill.xp, 14)
assert.equal(act(second, null, 1600).xp, 12)
assert.equal(act(second, null, 1600).targetId, null)
assert.equal(act(solo, null, 1600).enemy, 23)
assert.equal(act(id, null, 31499).respawns['campus-1'], 31500)
assert.equal(act(id, null, 31500).respawns['campus-1'], undefined)
const link = act(id, 'link', 32000).linkCode
assert.equal(run({ command: 'join', code: link }, 32100).id, id)
assert.ok(run({ command: 'join', code: link }, 32101).error)
// Keep exploring beyond the old limit, choosing a boss first.
let now = 33000,
  result
act(id, 'recover', now)
act(id, 'start', now, true)
for (let i = 2; i <= 20; i++) {
  const key = 'campus-' + i
  Object.assign(screens.get(id), {
    monsterId: key,
    ready: key,
    quarry: i === 2 ? 'boss-5' : 'moss',
  })
  if (i === 2) {
    assert.equal(act(id, null, now).targetId, null)
    act(id, 'pause', now)
    now += 1200
    assert.equal(act(id, 'attack', now).variant, 'boss-5')
    act(id, 'start', now, true)
  }
  for (let h = 0; h < 20; h++) {
    now += 1200
    result = act(id, null, now)
    assert.equal(result.status, 'playing')
    if (result.respawns[key]) break
  }
  assert(result.respawns[key])
}
assert.equal(result.knowledge['boss-5'], 1)
assert.equal(result.knowledge.moss, 19)
assert.equal(result.manual + result.automatic, result.hits)
assert(!('round' in result || 'turn' in result))
run = createPatrols(db)
assert.equal(run({ id }, now + 1000).xp, result.xp)
assert.equal(result.scrap, 22)
assert.equal(act(second, 'craft', now, true).kits, 0)
assert.equal(act(id, 'craft', now, true).kits, 1)
assert.equal(act(id, 'sell', now, true).coins, 5)
assert.equal(act(id, 'sell', now, true).coins, 5)
assert.equal(act(id, 'craft', now, true).scrap, 16)
assert.equal(act(id, 'useKit', now, true).kits, 1)
const slots = ['skill', '', 'dodge']
run({ id, command: 'hotbar', code: slots }, now)
run({ id, command: 'hotbar', code: ['skill', 'skill', 'defend'] }, now)
run = createPatrols(db)
assert.deepEqual(run({ id }, now).hotbar, slots)
assert.equal(run({ id }, now).crafted, 2)
// Simulate the previous save format in memory, including a defeated player.
const veteran = 'f'.repeat(32)
db.prepare('INSERT INTO characters VALUES(?,?)').run(
  createHash('sha256').update(veteran).digest('hex'),
  JSON.stringify({
    round: 4,
    turn: 14,
    hp: 0,
    xp: 310,
    manual: 4,
    automatic: 10,
    knowledge: { bat: 2 },
    uses: { balance: 14, rush: 0, recover: 0 },
  }),
)
const restored = run({ id: veteran }, now + 1500)
assert.equal(restored.status, 'down')
assert.equal(restored.hits, 14)
assert.equal(restored.knowledge.bat, 2)
assert.equal(restored.round, undefined)
const recoveryScreen = { owner: veteran }
const healed = run(
  { id: veteran, command: 'revive', screenFor: () => recoveryScreen },
  now + 2000,
)
assert.equal(recoveryScreen.order.command, 'chapel')
assert.equal(healed.hp, 100)
assert.equal(healed.xp, 310)
assert.equal(healed.status, 'manual')
// A phone and campus read the same two members without double spending.
const duo = 'd'.repeat(32)
screens.set(duo, {
  owner: duo,
  monsterId: 'hall',
  ready: 'hall',
  quarry: 'boss-5',
  position: [2, 0],
  ally: [-2, 0],
  anchor: [0, 0],
})
const first = act(duo, 'attack', 1000)
assert.deepEqual(
  first.party.map((m) => m.name),
  ['Player', 'Mop Tamer'],
)
assert.deepEqual(
  first.party.map((m) => m.stamina),
  [54, 40],
)
act(duo, 'attack', 1400)
const combo = act(duo, 'attack', 1800)
assert.equal(combo.party[1].stamina, 28)
const hurt = act(duo, null, 2800)
assert.deepEqual(
  hurt.party.map((m) => m.hp),
  [82, 71],
)
assert.deepEqual(act(duo, null, 2800, true).party, hurt.party)
const heal = act(duo, 'skill', 2800, true)
assert.deepEqual(
  heal.party.map((m) => m.hp),
  [100, 71],
)
assert.deepEqual(
  heal.party.map((m) => m.mana),
  [40, 40],
)
assert.deepEqual(
  act(duo, 'defend', 2800, true).party.map((m) => m.mana),
  [28, 40],
)
assert.deepEqual(
  act(duo, null, 4600).party.map((m) => m.hp),
  [100, 71],
)
assert.equal(act(duo, 'dodge', 5800, true).party[0].stamina, 44)
run = createPatrols(db)
assert.deepEqual(
  run({ id: duo }, 20000).party.map((m) => [m.hp, m.mana, m.stamina]),
  [
    [100, 40, 60],
    [71, 60, 40],
  ],
)
assert.equal(restored.party[1].hp, 80)
db.close()
const json = (file) => JSON.parse(readFileSync(file))
const campus = json('application/campus.json')
for (const [id, roles] of Object.entries(staff)) {
  const sheet = campus.places.find((p) => p.id === Number(id)).sheets[0]
  const { grid } = json('application/plan-sheets/' + sheet.slug + '.json')
  const open = ([x, y]) => grid[y]?.[x] === '1'
  const positions = new Set()
  const queue = [sheet.exit.spawn]
  for (const [x, y] of queue) {
    const key = x + ',' + y
    if (positions.has(key) || !open([x, y])) continue
    positions.add(key)
    queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1])
  }
  const desks = deskPositions(
    sheet.exit.spawn,
    roles,
    open,
    (p) => positions.has(p.join(',')),
    sheet.exit.step,
  )
  assert.equal(desks.length, roles.length, sheet.slug)
  for (const desk of desks) assert.ok(positions.has(desk.point.join(',')))
}
for (const name of [
  'player',
  'partner',
  'boss-1',
  'boss-2',
  'boss-3',
  'boss-4',
  'boss-5',
]) {
  const { data, width, height } = PNG.sync.read(
    readFileSync('application/cast/' + name + '.png'),
  )
  assert.equal(width, 1024)
  assert.equal(height, name === 'player' ? 880 : name === 'partner' ? 880 : 528)
  for (let i = 0; i < (name === 'player' ? 19 : (4 * height) / 176); i++) {
    let visible = 0
    for (let y = 0; y < 176; y++)
      for (let x = 0; x < 256; x++) {
        const pixel = (Math.floor(i / 4) * 176 + y) * width + (i % 4) * 256 + x
        if (data[pixel * 4 + 3] > 100) visible++
      }
    assert.ok(visible > 300 && visible < 24000, name + ' frame ' + i)
  }
}
console.log(
  'Shared targets, boss encounters, persistent XP, staff reachability and 99 frames passed.',
)

// Reproduce a high-level solo ambush with the normal damage clock. No edits
// to health or damage after the initial character is created.
const trialDb = new DatabaseSync(':memory:')
const trial = createPatrols(trialDb)
const hero = '9'.repeat(32)
trialDb
  .prepare('INSERT INTO characters VALUES(?,?)')
  .run(
    createHash('sha256').update(hero).digest('hex'),
    JSON.stringify({ xp: 8600, hp: 100 }),
  )
const arena = {
  owner: hero,
  monsterId: 'campus-10',
  quarry: 'moss',
  ready: 'campus-10',
  anchor: [0, 0],
  ally: [-3, 0],
  position: [20, 0],
}
const tick = (time, command, extra = {}) =>
  trial(
    {
      id: hero,
      command,
      screenFor: () => arena,
      state: { screen: hero, ...extra },
    },
    time,
  )
assert.equal(tick(0, null, { threat: true }).targetId, null)
arena.position = [4, 0]
arena.shared = true
assert.equal(tick(1, null, { threat: true }).targetId, null)
arena.shared = false
assert.equal(tick(2, null, { threat: true }).targetId, null)
Object.assign(arena, { inside: true, scene: 'hall', quarry: 'wisp' })
const contact = tick(2, null, { threat: true })
assert.equal(contact.max, 57)
assert.equal(contact.tier, 2)
assert.equal(contact.incoming, 2400)
assert.equal(contact.hits, 0)
assert.equal(tick(200, 'defend').protection, 'defend')
assert.equal(tick(2402).hp, 100)
assert.equal(tick(4802).hp, 91)
assert.equal(tick(4802).swing.heavy, true)
assert.equal(tick(7651).hp, 91)
assert.equal(tick(7652).hp, 74)
assert.equal(tick(7653, null, { interrupted: true }).targetId, null)
assert.equal(tick(8500).hp, 74)
let fight = tick(9000, null, { threat: true })
let clock = 9000
for (let i = 0; i < 24 && fight.status !== 'down'; i++) {
  clock += fight.incoming
  fight = tick(clock)
}
assert.equal(fight.status, 'down')
assert.deepEqual(
  fight.party.map((m) => m.hp),
  [0, 0],
)
assert.equal(tick(clock + 200, 'start').status, 'down')
assert.equal(tick(clock + 2999).respawnSeconds, 1)
assert.equal(
  trial({ id: hero, screenFor: () => arena }, clock + 3000).status,
  'down',
)
const recovery = tick(clock + 3000)
assert.deepEqual(
  recovery.party.map((m) => m.hp),
  [100, 80],
)
assert.equal(recovery.xp, 8600)
assert.equal(arena.order.command, 'chapel')
delete arena.order
assert.equal(tick(clock + 6000, 'attack').targetId, null)
assert.equal(arena.order.command, 'chapel')
delete arena.order
arena.atChapel = true
tick(clock + 6100)
arena.atChapel = false
clock += 4000
Object.assign(arena, { inside: false, scene: 'campus', quarry: 'moss' })
assert.equal(tick(clock + 3100, null, { threat: true }).targetId, null)
assert.equal(arena.order, undefined)
const starter = tick(clock + 3200, 'attack')
assert.equal(starter.max, 36)
assert.equal(starter.tier, 0)
assert.equal(starter.incoming, 3000)
assert.equal(tick(clock + 6200).hp, 98)
assert.equal(tick(clock + 9200).swing.heavy, false)
trialDb.close()
console.log(
  'Scaling, ambush, escape, heavy attacks, party defeat and chapel recovery passed.',
)

// Measure ordinary fights from full health using the game clock and default
// stance. Each scenario has a fresh party, so kills cannot inflate the next level.
for (const level of [1, 4, 7, 31, 96]) {
  for (const quarry of ['moss', 'bat', 'wisp', 'mimic', 'shard']) {
    const simulation = new DatabaseSync(':memory:')
    const play = createPatrols(simulation)
    simulation
      .prepare('INSERT INTO characters VALUES(?,?)')
      .run(
        createHash('sha256').update(hero).digest('hex'),
        JSON.stringify({ xp: (level - 1) * 100, hp: 100 }),
      )
    const inside = !['moss', 'bat'].includes(quarry)
    const screen = {
      owner: hero,
      inside,
      scene: inside ? 'hall' : 'campus',
      monsterId: 'test',
      ready: 'test',
      quarry,
      anchor: [0, 0],
      position: [1, 0],
      ally: [-1, 0],
    }
    let outcome
    let low = 100
    for (let ms = 0; ms <= 12000; ms += 100) {
      outcome = play(
        {
          id: hero,
          command: ms === 0 ? 'start' : null,
          screenFor: () => screen,
          state: { screen: hero },
        },
        1000 + ms,
      )
      low = Math.min(low, outcome.hp)
      if (outcome.respawns.test) break
      assert.equal(
        outcome.tier,
        inside ? Math.min(2, Math.floor((level - 1) / 3)) : 0,
      )
    }
    assert.ok(outcome.respawns.test, quarry)
    assert.ok(low >= (inside ? 75 : 100), quarry)
    assert.ok(outcome.partner.hp > 0)
    console.log(
      'Level',
      level,
      quarry,
      'hits',
      outcome.hits,
      'lowest observed HP',
      low,
    )
    simulation.close()
  }
}
