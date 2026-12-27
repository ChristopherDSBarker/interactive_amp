// Simulate independent devices and a packed outdoor scene without changing player saves.
import assert from 'node:assert/strict'
import { hasPartyTarget } from '../application/character.js'
import { readFileSync } from 'node:fs'
import { createPlayService } from '../application/play-service.mjs'
const world = JSON.parse(readFileSync('application/campus.json'))
const service = createPlayService(world, ':memory:')
let now = 0
const send = (data) => service.act(data, 'test-device', now)
const state = {
  place: 1,
  sheet: null,
  door: 0,
  point: world.places.find((p) => p.id === 1).doors[0].spawn,
  stops: 2,
}
const key = 'e'.repeat(32)
assert.equal(send({ op: 'save', key, revision: 0, state }).revision, 1)
const { code } = send({ op: 'code', key })
const linked = send({ op: 'pair', code })
assert.deepEqual(linked.state, state)
assert(send({ op: 'pair', code }).error)
assert.equal(
  send({
    op: 'save',
    key: linked.key,
    revision: 1,
    state: { ...state, stops: 3 },
  }).revision,
  2,
)
assert(send({ op: 'save', key, revision: 1, state }).conflict)
assert.equal(send({ op: 'load', key }).state.stops, 3)
const expired = send({ op: 'code', key })
now += 300001
assert(send({ op: 'pair', code: expired.code }).error)
for (const place of world.places)
  for (const floor of place.sheets) {
    const inside = {
      place: place.id,
      sheet: floor.slug,
      point: floor.exit.spawn,
      door: null,
    }
    const revision = send({ op: 'load', key }).revision
    assert.equal(
      send({ op: 'save', key, revision, state: inside }).revision,
      revision + 1,
    )
    assert.deepEqual(send({ op: 'load', key }).state, inside)
  }
const join = (i, position = state) =>
  send({ op: 'play', id: i.toString(16).padStart(32, '0'), state: position })
assert.equal(join(1).count, 0)
assert.equal(join(2).count, 1)
assert.equal(
  join(2, {
    ...state,
    sheet: world.places.find((p) => p.id === 1).sheets[0].slug,
  }).count,
  0,
)
for (let i = 2; i <= 64; i++) join(i)
assert.equal(join(1).count, 63)
assert.equal(join(1).peers.length, 16)
assert(join(65).error)
now += 6100
assert.equal(join(65).count, 0)
assert.throws(() => join(7, { ...state, sheet: 'unknown' }))
assert.throws(() => join(7, { ...state, point: [1, Infinity] }))
// A walk is delivered once to the visible campus for this character only.
const control = (command, code, state, id = key) =>
  send({ op: 'patrol', id, command, code, state })
const game = { screen: '2'.repeat(32), place: 0 }
assert(control('walk', 1).error)
assert(control('load', undefined, game).destinations.some((p) => p.id === 1))
assert(control('walk', -1).error)
assert(control('walk', 1).navigation.pending)
assert(!control(undefined, undefined, game, 'a'.repeat(32)).order)
assert(
  !control(undefined, undefined, { ...game, screen: '3'.repeat(32) }).order,
)
assert.equal(control(undefined, undefined, game).order.target, 1)
assert(!control(undefined, undefined, game).order)
assert(control('stopWalk').navigation.pending)
assert.equal(control(undefined, undefined, game).order.command, 'stopWalk')
control('hide', undefined, game)
assert(!control().navigation)
control(undefined, undefined, game)
control('walk', 1)
now += 3100
assert(!control(undefined, undefined, game).order)

// A phone may request a fight, but only the campus in range may land damage.
const target = {
  ...game,
  monsterId: 'campus-9',
  quarry: 'bat',
  anchor: [5, 0],
  position: [20, 0],
  ready: 'campus-9',
}
const report = (extra = {}) =>
  control(undefined, undefined, { ...target, ...extra })
assert(!hasPartyTarget(report()))
assert(control('attack').approaching)
assert.equal(report().hits, 0)
target.position = [4, 0]
assert.equal(report({ ready: 'campus-1' }).hits, 0)
assert.equal(report().hits, 1)
assert.equal(control('defend').protection, 'defend')
now += 1500
report()
now += 1500
assert.equal(report().hp, 100)
now += 1500
report()
now += 1500
assert.equal(report().hp, 98)
assert.equal(report().hits, 1)
assert.equal(control('skill').hp, 100)
assert.equal(control('dodge').dodges, 1)
assert.equal(control('dodge').dodges, 1)
assert(!hasPartyTarget(report({ interrupted: true })))
control('start')
now += 1400
assert.equal(control().hits, 1)
assert.equal(report().hits, 2)
assert.equal(report({ target: 1 }).hits, 2)
control('pause')
now += 3100
assert(!control().navigation)
assert.equal(report().status, 'manual')
const scene = world.places.find((p) => p.id === 1).sheets[0].slug
const indoor = {
  inside: true,
  place: 1,
  scene,
  monsterId: scene + '-1',
  quarry: 'mimic',
  ready: scene + '-1',
}
assert(report({ ...indoor, scene: 'missing' }).error)
report(indoor)
control('attack')
assert.equal(report(indoor).max, 54)
// Enter with combat already active, then replay stale targets from a phone.
control('start')
const chapel = world.places.find((p) => p.id === 407138644).sheets[3].slug
const refuge = {
  inside: true,
  place: 407138644,
  scene: chapel,
  monsterId: chapel + '-1',
  ready: chapel + '-1',
  quarry: 'boss-5',
  threat: true,
}
const arrival = report(refuge)
assert.equal(arrival.safeZone, true)
for (const command of ['start', 'attack', 'defend', 'attack']) {
  control(command)
  now += 1800
  const safe = report(refuge)
  assert.equal(safe.status, 'manual')
  assert.equal(safe.targetId, null)
  assert.equal(safe.incoming, null)
  assert.equal(safe.waitingForSpawn, false)
  assert.equal(safe.hp, arrival.hp)
  assert.equal(safe.xp, arrival.xp)
}
assert.equal(report(indoor).safeZone, false)
assert.equal(report({ interrupted: true }).targetId, null)
join(1)
join(2)
for (const i of [1, 2]) {
  const guest = i.toString().repeat(32)
  const view = {
    ...target,
    screen: guest,
    session: i.toString().padStart(32, '0'),
  }
  const hit = control('attack', undefined, view, guest)
  assert(hit.shared)
  assert.equal(hit.enemy, 38 - 13 * i)
}
// A manager and a background game keep one source until a visible game
// takes ownership. Commands from a stale preview cannot move the new game.
const stream = report().navigation.stream
const standby = { ...game, screen: '4'.repeat(32), paired: true }
const view = (state) => control(undefined, undefined, state)
assert.equal(view(standby).ownsScreen, false)
assert.equal(view({ ...game, background: true }).navigation.stream, stream)
// Camera data is never bundled into a game or controller heartbeat.
assert.equal(
  view({ ...game, frame: 'data:image/jpeg;base64,YWJj' }).capture,
  false,
)
assert.equal(view({ watch: true, source: stream }).frame, undefined)
const replacement = view({ ...standby, activate: true })
assert.notEqual(replacement.navigation.stream, stream)
assert.equal(view({ watch: true }).frame, undefined)
assert(control('walk', 1, { source: stream }).error)
assert.equal(
  view({ ...game, background: true, focused: true }).ownsScreen,
  false,
)
assert(!view(standby).order)
const source = replacement.navigation.stream
assert(control('walk', 1, { source }).navigation.pending)
assert.equal(view({ ...standby, background: true }).order.target, 1)
now += 3100
assert(!view({ watch: true }).navigation)
assert(!view({ ...game, background: true }).navigation)
assert(
  control('resumeView', undefined, { ...standby, background: true }).ownsScreen,
)
service.close()
console.log(
  'Passed save handoff, conflict and expiry checks, all 102 sheets, scene isolation and 64 simulated guests.',
)
