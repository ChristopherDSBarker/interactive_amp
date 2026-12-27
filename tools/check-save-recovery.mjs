// Run the shipped save client with isolated storage and a memory-only host.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createPlayService } from '../application/play-service.mjs'
import { setupPlay } from '../application/play.js'
const campus = JSON.parse(readFileSync('application/campus.json'))
const host = createPlayService(campus, ':memory:')
const controls = new Map()
const get = (id) => {
  if (!controls.has(id))
    controls.set(id, {
      addEventListener() {},
      querySelectorAll() {
        return []
      },
      showModal() {
        this.open = true
      },
      close() {
        this.open = false
      },
    })
  return controls.get(id)
}
globalThis.document = { getElementById: get, addEventListener() {} }
globalThis.addEventListener = () => {}
globalThis.setInterval = () => {}
globalThis.fetch = async (url, opts) => ({
  ok: true,
  json: async () => host.act(JSON.parse(opts.body), 'test'),
})
const data = new Map()
globalThis.localStorage = {
  getItem: (k) => data.get(k) ?? null,
  setItem: (k, v) => data.set(k, v),
  removeItem: (k) => data.delete(k),
}
let state = { place: 1, sheet: null, door: 0, point: [230, -9], stops: 1 }
const start = async () => {
  controls.clear()
  const play = setupPlay({
    places: campus.places,
    read: () => state,
    restore: (s) => {
      state = s
    },
    stop() {},
    resetKeys() {},
  })
  await play.start(null)
  get('playMenu').onclick()
}
for (const bad of [
  '{',
  'null',
  '{"revision":0,"state":{}}',
  '{"revision":1,"state":{"place":1,"point":[null,1]}}',
]) {
  data.set('plu-progress', bad)
  await start()
  assert.deepEqual(JSON.parse(data.get('plu-progress')).state, state)
}
await get('makeCode').onclick()
const code = get('newCode').textContent.split(' ·')[0]
assert.equal(code.length, 14)
const firstKey = data.get('plu-linked-key')
data.clear()
state = { ...state, stops: 0 }
await start()
get('pairCode').value = code
await get('useCode').onclick()
assert.equal(state.stops, 1)
assert.equal(data.get('plu-linked-key'), firstKey)
const original = data.get('plu-progress')
data.set('plu-linked-key', 'd'.repeat(32))
state = { ...state, stops: 2 }
get('playMenu').onclick()
assert.equal(data.get('plu-progress'), original)
assert.match(get('saveStatus').textContent, /another tab/)
globalThis.localStorage = {
  getItem() {
    throw Error('blocked')
  },
  setItem() {
    throw Error('blocked')
  },
}
await start()
assert.match(get('saveStatus').textContent, /unavailable/)
host.close()
console.log(
  'Save recovery, blocked storage, linked device handoff and stale tab protection passed.',
)
