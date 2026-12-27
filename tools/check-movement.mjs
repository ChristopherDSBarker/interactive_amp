// Exercise the navigation and projection functions shipped to the browser.
// No database, network, screenshots or player state are needed.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import vm from 'node:vm'
const source = readFileSync('application/campus.js', 'utf8')
function section(from, to) {
  const start = source.indexOf(from),
    stop = source.indexOf(to, start)
  assert(start >= 0 && stop > start)
  return source.slice(start, stop)
}
const api = vm.runInNewContext(
  `(()=>{
 ${section('let overhead', 'const plus')}
 ${section('function indoorNavigation', 'function changeArea')}
 return {indoorNavigation,project,inverse,view(n){rotation=n%4;overhead=n===4}}
})()`,
  { Math, Int32Array },
)
let areas = 0,
  cells = 0,
  views = 0,
  steps = 0
const files = readdirSync('application/plan-sheets').filter((f) =>
  f.endsWith('.json'),
)
const summary = []
const { places: directory, illustrative } = JSON.parse(
  readFileSync('application/campus.json'),
)
for (const file of files) {
  const { grid, zones, doors } = JSON.parse(
    readFileSync('application/plan-sheets/' + file),
  )
  const place = directory.find((p) =>
    p.sheets.some((sheet) => file === sheet.slug + '.json'),
  )
  const total = zones.reduce((sum, z) => sum + z.cells, 0)
  summary.push([
    place.name,
    file.slice(0, -5),
    zones.length,
    doors.length,
    total,
    ((zones[0].cells * 100) / total).toFixed(1) + '%',
  ])
  const nav = api.indoorNavigation(grid, zones)
  const exit = place.sheets.find((sheet) => sheet.slug + '.json' === file).exit
  assert.equal(nav.area(exit.step), 0, file)
  assert.equal(nav.area(exit.spawn), 0, file)
  assert(nav.plan(exit.spawn, exit.step)?.length > 1, file)
  assert(nav.plan(exit.step, zones[0].spawn), file)
  const assigned = zones.map(() => 0),
    farthest = zones.map(() => 0),
    targets = zones.map(() => null)
  for (let y = 0; y < grid.length; y++)
    for (let x = 0; x < grid[y].length; x++) {
      const p = [x, y],
        id = nav.area(p)
      if (grid[y][x] !== '1') {
        assert.equal(id, -1, file)
        continue
      }
      assert(id >= 0 && id < zones.length, file)
      assigned[id]++
      cells++
      const [a, b] = zones[id].spawn,
        d = (a - x) ** 2 + (b - y) ** 2
      if (d > farthest[id]) {
        targets[id] = p
        farthest[id] = d
      }
    }
  for (const [id, zone] of zones.entries()) {
    assert.equal(assigned[id], zone.cells, file)
    assert.equal(nav.area(zone.spawn), id, file)
    if (id) assert.equal(nav.plan(zones[0].spawn, zone.spawn), null, file)
    const route = nav.plan(zone.spawn, targets[id]).reverse()
    let previous = zone.spawn
    for (const p of route) {
      assert.equal(nav.area(p), id, file)
      assert(
        Math.abs(previous[0] - p[0]) + Math.abs(previous[1] - p[1]) <= 1,
        file,
      )
      previous = p
      steps++
    }
    assert.equal(String(previous), String(targets[id]), file)
    for (let view = 0; view < 5; view++) {
      api.view(view)
      for (const scale of [12, 26]) {
        const center = api.project(zone.spawn)
        for (const point of [zone.spawn, targets[id]]) {
          const projected = api.project(point)
          const screen = projected.map(
            (v, i) => (v - center[i]) * scale + 371.25,
          )
          const back = api.inverse(
            screen.map((v, i) => (v - 371.25) / scale + center[i]),
          )
          assert(
            Math.hypot(back[0] - point[0], back[1] - point[1]) < 1e-7,
            file,
          )
        }
        views++
      }
    }
    areas++
  }
}
console.log({ sheets: files.length, areas, cells, steps, views })

mkdirSync('visuals_deliverables_design_concepts_ideas', { recursive: true })
const summaryPath =
  'visuals_deliverables_design_concepts_ideas/interior-movement.html'
const table = summary
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(
    ([name, file, ...values]) =>
      '<tr><td>' +
      name +
      '</td><td>' +
      (illustrative
        ? file
        : '<a href="../application/plan-sheets/' +
          file +
          '.png">' +
          file +
          '</a>') +
      '</td>' +
      values.map((n) => '<td>' + n + '</td>').join('') +
      '</tr>',
  )
  .join('')
writeFileSync(
  summaryPath,
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PLU movement check</title><style>body{background:#f7f6ed;color:#153f36;margin:4%;font:16px/1.55 system-ui}h1{font:44px Georgia}section{display:flex;flex-wrap:wrap;gap:12px;align-items:center}b{padding:12px;background:#17483d;color:white;border-radius:12px}p{max-width:82ch}div{overflow:auto}table{background:white;font-size:14px;border-collapse:collapse;width:100%}th,td{padding:10px;text-align:left;border-bottom:1px solid #d0ded4}a{color:#175766}th{background:#ffdf8c}</style>
<h1>PLU interior movement check</h1>
<section><b>Wall outlines</b> → <b>Clearance around walls</b> → <b>Walkable cells</b> → <b>Connected areas</b> → <b>Click and keyboard movement</b></section>
<p>Checked ${files.length} sheets and ${cells.toLocaleString('en-US')} walkable cells. Each of ${areas.toLocaleString('en-US')} separate areas has an arrival point. A route to a distant cell passed in each one. The projection checks cover four camera angles and top view at 100% and 217% zoom.</p>
<p>Choose <strong>Paths</strong> to see walkable cells in green. Gold passages are inferred game openings. They have not been verified as real doors. Selecting another area moves the player explicitly. A normal click cannot cross disconnected areas.</p>
<p><strong>Main area</strong> is the share of walkable cells reachable from the default arrival point. A small share can indicate detached floor drawings or partitions that need manual review. Tiny fragments under 12 connected cells are excluded. These counts describe game geometry, not real room counts or a navigation survey.</p>
<div><table><tr><th>Place</th><th>Game layout</th><th>Areas</th><th>Game passages</th><th>Cells</th><th>Main area</th></tr>${table}</table></div></html>`,
)
