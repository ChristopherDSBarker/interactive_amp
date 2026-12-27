import {
  hitbox,
  touchesTarget,
  flankRoute,
  clearSegment,
} from '../application/combat-space.js'
import { strike } from '../application/combat.js'
// Exercise the same follower used by the Canvas without opening a saved game.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { PNG } from 'pngjs'
const source = readFileSync('application/campus.js', 'utf8')
const distance = ([x, y], [a, b]) => Math.hypot(x - a, y - b)
const createSimulation = () =>
  vm.runInNewContext(
    `(()=>{
 let player=[0,0],companion=null,encounter=null
 const landmarks=[], grid=null, open=()=>true, project=([x,y])=>[x-y,(x+y)/2]
 ${source.slice(source.indexOf('function startCompanion('), source.indexOf('function drawParty('))}
 return (point,dt)=>{
 player=point
 recordStep(point)
 updateCompanion(dt)
 return companion
 }
})()`,
    { distance },
  )
for (const fps of [30, 60, 120]) {
  const dt = 1 / fps
  const follow = createSimulation()
  let previous = follow([0, 0], dt).point
  for (let i = 1; i <= fps * 5; i++) {
    const t = i * dt
    const player = [Math.min(23, t * 23), Math.min(23, Math.max(0, t - 1) * 23)]
    const buddy = follow(player, dt)
    assert.ok(
      distance(previous, buddy.point) <= 32 * dt + 0.0001,
      'Partner jumped between positions',
    )
    if (t >= 1 && buddy.point[1] > 0.01)
      assert.equal(buddy.point[0], 23, 'Partner cut the corner')
    previous = buddy.point
  }
  const stopped = follow([23, 23], dt)
  assert.equal(stopped.moving, false)
  assert.ok(Math.abs(distance(stopped.point, [23, 23]) - stopped.gap) < 0.03)
}
const { data, width } = PNG.sync.read(
  readFileSync('application/cast/partner.png'),
)
for (let pose = 0; pose < 8; pose++) {
  let sum = 0,
    count = 0
  for (let y = 0; y < 176; y++)
    for (let x = 0; x < 256; x++) {
      const pixel =
        (Math.floor(pose / 4) * 176 + y) * width + (pose % 4) * 256 + x
      if (data[pixel * 4 + 3] > 100) {
        sum += x
        count++
      }
    }
  assert.ok(
    Math.abs(sum / count - 128) < 6,
    'Off-center companion pose ' + pose,
  )
}
console.log('Partner alignment and cornering passed at 30, 60 and 120 FPS.')

for (const inside of [true, false])
  for (const kind of ['moss', 'boss-4']) {
    const { reach } = hitbox(kind, inside)
    const target = [0, 0]
    assert(touchesTarget([reach, 0], target, kind, inside))
    assert(!touchesTarget([reach + 0.01, 0], target, kind, inside))
    for (const overhead of [false, true]) {
      const project = ([x, y]) => (overhead ? [x, y] : [x - y, (x + y) / 2])
      const inverse = ([x, y]) => (overhead ? [x, y] : [y + x / 2, y - x / 2])
      const setup = { target, inside, kind, project, inverse, open: () => true }
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8
        const from = [Math.cos(a) * reach * 1.6, Math.sin(a) * reach * 1.6]
        const hero = flankRoute({ ...setup, from }).at(-1)
        const buddy = flankRoute({
          ...setup,
          hero,
          from: from.map((v) => v * 1.5),
        }).at(-1)
        assert(project(hero)[0] * project(buddy)[0] < 0, 'Ally did not flank')
        for (const p of [hero, buddy])
          assert(touchesTarget(p, target, kind, inside))
      }
    }
  }
assert(
  !clearSegment(
    [0, 0],
    [2, 2],
    ([x, y]) => !(Math.round(x) === 1 && Math.round(y) === 0),
  ),
)
for (const close of [true, false]) {
  const hero = {
    hits: 2,
    tactic: 'balance',
    hp: 100,
    xp: 0,
    uses: { balance: 0 },
    manual: 2,
  }
  const target = { hp: 36 }
  strike(hero, target, 1000, close)
  assert.equal(target.hp, close ? 15 : 23)
}
console.log(
  'Hitbox boundaries, blocked corners, ally combos and 128 combat approaches passed.',
)
// A wall immediately to the right of the target rules out the usual flank.
const support = flankRoute({
  from: [-11, 5],
  target: [0, 0],
  hero: [-7.76, 0],
  kind: 'bat',
  inside: false,
  project: (p) => p,
  inverse: (p) => p,
  open: ([x]) => x <= 0,
})
assert(support.at(-1)[0] < -10)
assert(!touchesTarget(support.at(-1), [0, 0], 'bat', false))
