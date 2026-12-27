import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
const json = (file) => JSON.parse(readFileSync(file))
const { places, paths, boundary, illustrative } = json(
  'application/campus.json',
)
const documents = illustrative
  ? []
  : readdirSync('server/map_assets/plu/interior_plu').filter((name) =>
      name.endsWith('.pdf'),
    )
const sheets = places.flatMap((place) => place.sheets)
assert.equal(new Set(places.map((p) => p.id)).size, places.length)
assert.equal(places.find((p) => p.id === 0).name, 'AUC Plaza')
assert.equal(places.find((p) => p.id === 1).name, 'Anderson University Center')
if (illustrative) {
  for (const sheet of sheets) {
    assert.match(sheet.slug, /^place-\d+-floor-\d+$/)
    assert.deepEqual(Object.keys(sheet).sort(), ['exit', 'page', 'slug'])
  }
} else
  assert.deepEqual(
    [...new Set(sheets.map((s) => s.source))].sort(),
    documents.sort(),
  )
assert.equal(sheets.length, 102)
assert.equal(new Set(sheets.map((s) => s.slug)).size, sheets.length)
assert.deepEqual(boundary[0], boundary.at(-1))
for (const sheet of sheets) {
  const base = 'application/plan-sheets/' + sheet.slug
  if (!illustrative)
    assert.equal(readFileSync(base + '.png').toString('ascii', 1, 4), 'PNG')
  const {
    grid,
    floor,
    walls,
    spawn: [x, y],
    connected,
  } = json(base + '.json')
  assert.equal(grid[y][x], '1', sheet.slug)
  assert(connected > 20 && walls.length && floor.length, sheet.slug)
  for (const poly of [...walls, ...floor])
    assert(poly.length >= 3 && poly.flat().every(Number.isFinite), sheet.slug)
  assert(
    grid.every((row) => row.length === grid[0].length && /^[012]+$/.test(row)),
    sheet.slug,
  )
  assert(
    grid.some((row) => row.includes('11111')) &&
      grid.some((row) => row.includes('2')),
    sheet.slug,
  )
}
console.log({
  documents: documents.length,
  sheets: sheets.length,
  boards: places.length,
  mapped: places.filter((p) => p.shape).length,
  planOnly: places.filter((p) => !p.shape).length,
  mappedInteriors: places.filter((p) => p.shape && p.sheets.length).length,
  paths: paths.length,
})
if (process.argv.includes('--live')) {
  const get = async (url) => {
    const response = await fetch(url)
    assert(response.ok, url)
    return response
  }
  const site = 'http://127.0.0.1:4180',
    game = 'http://127.0.0.1:4181'
  const boards = await (await get(site + '/places')).json()
  assert.deepEqual(
    boards.filter((b) => b.id >= 0),
    places.map(({ id, name }) => ({ id, name })),
  )
  assert.equal(new Set(boards.map((b) => b.id)).size, boards.length)
  for (const name of [
    'Education',
    'Coders',
    'Photography',
    'Dating',
    'Hangout',
    'PUG (Pick Up Group)',
    'Things to do',
  ]) {
    const board = boards.find((b) => b.name === name)
    assert(board?.id < 0)
    const response = await fetch(site + '/chat?room=' + board.id, {
      headers: { Origin: game },
    })
    assert.equal(response.status, 400)
  }
  const posts = await (await get(site + '/posts')).json()
  assert(posts.every((p) => boards.some((b) => b.id === p.place)))
  await get(game + '/')
  assert.equal((await get('http://127.0.0.1:4173/')).url, game + '/')
  for (const sheet of sheets) {
    const path = game + '/plan-sheets/' + sheet.slug
    assert((await (await get(path + '.json')).arrayBuffer()).byteLength > 100)
    assert.equal((await fetch(path + '.png')).status, 404)
  }
  assert.equal((await fetch(game + '/plu-map.png')).status, 404)
  for (const room of ['campus', ...places.map((b) => b.id)]) {
    const response = await fetch(site + '/chat?room=' + room, {
      headers: { Origin: game },
    })
    assert.equal(response.headers.get('access-control-allow-origin'), game)
    const { threads, messages } = await response.json()
    assert(Array.isArray(messages))
    assert.deepEqual(
      threads.map((t) => t.id),
      posts
        .filter(
          (p) =>
            p.parent === null &&
            p.place >= 0 &&
            (room === 'campus' || room === p.place),
        )
        .slice(0, 3)
        .map((p) => p.id),
    )
  }
  console.log(
    'Both game addresses, private drawings, playable sheets and all chat channels passed.',
  )
}
