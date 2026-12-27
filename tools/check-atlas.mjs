// Check the same outdoor planner used for game movement and the preview.
// Run in isolation so testing a destination never moves a saved player.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
const { boundary, mobility, places, detail } = JSON.parse(
  readFileSync('application/campus.json'),
)
const range = [0, 1].map((i) => {
  const values = boundary.map((p) => p[i])
  return [Math.min(...values) - 36, Math.max(...values) + 36]
})
function checkPoint(point) {
  assert.equal(point.length, 2)
  point.forEach((v, i) =>
    assert(Number.isFinite(v) && v >= range[i][0] && v <= range[i][1]),
  )
}
assert(
  mobility.lanes.length &&
    mobility.stops.length &&
    Object.keys(mobility.services).length,
)
for (const edges of [mobility.lanes, ...Object.values(mobility.services)]) {
  assert(edges.length)
  for (const edge of edges) {
    assert.equal(edge.length, 2)
    edge.forEach(checkPoint)
    assert.notDeepEqual(edge[0], edge[1])
  }
}
for (const stop of mobility.stops) {
  checkPoint(stop.point)
  assert.deepEqual(Object.keys(stop).sort(), ['name', 'point', 'ref'])
}
const mapped = places.filter((p) => p.shape)
assert.equal(new Set(mapped.map((p) => p.osmWay)).size, mapped.length)
const plaza = mapped.find((p) => p.id === 0)
assert.equal(plaza.osmWay, 618458557)
assert(plaza.shape.length > 5)
for (const group of ['structures', 'parking', 'water', 'steps']) {
  assert(detail[group].length)
  for (const ring of detail[group]) {
    ring.forEach(checkPoint)
    if (group !== 'steps') assert.deepEqual(ring[0], ring.at(-1))
  }
}
for (const group of ['crossings', 'benches', 'fountains'])
  detail[group].forEach(checkPoint)
const source = readFileSync('application/campus.js', 'utf8')
const planner = source.slice(
  source.indexOf('function planOutside('),
  source.indexOf('function walkOutside('),
)
const outdoors = new Uint8Array(1600 * 1200 * 4)
const alpha = ([x, y]) => ((500 + y) * 1600 + 800 + x) * 4 + 3
const openOutside = (p) => outdoors[alpha(p)] > 180
const walkways = new Uint8Array(1600 * 1200)
const plan = vm.runInNewContext('(' + planner + ')', {
  outdoors,
  openOutside,
  walkways,
  routeCost: new Int32Array(1600 * 1200),
  outdoorParents: new Int32Array(1600 * 1200),
})
const cells = [
  [0, 0],
  [0, 1],
  [1, 1],
  [2, 1],
  [2, 0],
  [3, 2],
]
for (const p of cells) outdoors[alpha(p)] = 255
const from = [0, 0],
  to = [2, 0]
assert.equal(
  JSON.stringify(plan(from, to).reverse()),
  JSON.stringify(cells.slice(0, 5)),
)
assert.equal(plan(from, from).length, 1)
assert.equal(plan(from, [3, 2]).length, 0)
assert.equal(plan(from, [1, 0]).length, 0)
assert.equal(plan(to, from).length, 5)
// A paved detour should beat a shorter grass crossing when both are open.
for (let x = 0; x <= 8; x++) {
  for (let y = 0; y <= 2; y++) outdoors[alpha([x, y])] = 255
}
assert.equal(plan(from, [2, 2]).length, 3)
for (let x = 0; x <= 8; x++) walkways[(alpha([x, 2]) - 3) / 4] = 1
assert(plan(from, [8, 0]).some(([, y]) => y === 2))
console.log(
  'Map geometry, detours, blocked corners and repeated route previews passed.',
)
