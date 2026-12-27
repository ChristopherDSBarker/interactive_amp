// Exercise the real floor planner and population code without touching player saves.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import {
  populateFloor,
  position,
  living,
  respawnDelay,
  species,
  sceneRandom,
} from '../application/monsters.js'
import { deskPositions, staff } from '../application/staff.js'
const json = (file) => JSON.parse(readFileSync(file))
const source = readFileSync('application/campus.js', 'utf8')
const makeNav = vm.runInNewContext(
  '(' +
    source.slice(
      source.indexOf('function indoorNavigation('),
      source.indexOf('function changeArea('),
    ) +
    ')',
)
let floors = 0,
  regions = 0,
  total = 0,
  moving = 0
const empty = []
let sanctuaries = 0
for (const place of json('application/campus.json').places) {
  for (const [index, sheet] of place.sheets.entries()) {
    const { grid, zones } = json(
      'application/plan-sheets/' + sheet.slug + '.json',
    )
    const nav = makeNav(grid, zones)
    const open = ([x, y]) => grid[Math.round(y)]?.[Math.round(x)] === '1'
    const desks = index
      ? []
      : deskPositions(
          sheet.exit.spawn,
          staff[place.id] || [],
          open,
          nav.area,
          sheet.exit.step,
        )
    const pop = populateFloor(
      grid,
      zones,
      nav.area,
      place,
      sheet,
      desks,
      sceneRandom(sheet.slug),
    )
    if (place.id === 407138644 && index === 3) {
      assert.equal(pop.homes.length, 0)
      assert.deepEqual(pop.near(sheet.exit.spawn, Infinity), [])
      sanctuaries++
      floors++
      continue
    }
    const filled = new Set()
    for (const creature of pop.homes) {
      assert(
        species.inside.includes(creature.kind) ||
          /^boss-[1-5]$/.test(creature.kind),
      )
      filled.add(creature.zone)
      for (const time of [0, 1500, 3000, 5000, 7500]) {
        const p = position(creature, time)
        assert(open(p))
        assert.equal(nav.area(p), creature.zone)
        assert(
          Math.hypot(p[0] - sheet.exit.step[0], p[1] - sheet.exit.step[1]) >=
            3.5,
        )
        for (const d of desks)
          assert(Math.hypot(p[0] - d.point[0], p[1] - d.point[1]) >= 3.5)
      }
      if (creature.delta.some(Boolean)) moving++
      creature.until = respawnDelay
      assert(!living(creature, respawnDelay - 1, pop.pool))
      assert(living(creature, respawnDelay, pop.pool))
    }
    for (let i = 0; i < zones.length; i++)
      if (!filled.has(i)) empty.push([sheet.slug, i, zones[i].cells])
    assert(filled.has(0), sheet.slug)
    total += pop.homes.length
    regions += zones.length
    floors++
  }
}
console.log({
  floors,
  regions,
  total,
  moving,
  empty: empty.length,
  examples: empty.slice(0, 3),
})
assert.equal(sanctuaries, 1)
assert.equal(empty.length, 0)
