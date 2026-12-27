// Simulate independent devices and a packed outdoor scene without changing player saves.
import assert from 'node:assert/strict'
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
service.close()
console.log(
  'Passed save handoff, conflict and expiry checks, all 102 sheets, scene isolation and 64 simulated guests.',
)
