// Export original game rooms into a separate checkout. Never read indoor drawings.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'

const destination = resolve(process.argv[2] || '.', 'application')
const campus = JSON.parse(readFileSync('application/campus.json'))
assert(
  campus.illustrative || destination !== resolve('application'),
  'Choose a separate checkout to protect your local campus.',
)
const rooms = join(destination, 'plan-sheets')
mkdirSync(rooms, { recursive: true })
const rectangle = (x, y, r, b) => [
  [x, y],
  [r, y],
  [r, b],
  [x, b],
]

function buildRoom(id, page) {
  const slug = 'place-' + id + '-floor-' + page
  assert(/^place-\d+-floor-\d+$/.test(slug))
  const width = 92 + (id % 11) * 4
  const height = 70 + (page % 5) * 8
  const middle = width / 2
  const split = Math.floor(height / 2) + (id % 9) - 4
  const walls = [
    [0, 0, middle - 6, 2],
    [middle + 6, 0, width, 2],
    [0, 2, 2, height - 2],
    [width - 2, 2, width, height - 2],
    [0, height - 2, width, height],
  ]
  const doors = [[middle - 6, 0, middle + 6, 2]]
  // Four side rooms flank an open hall. Draw and block the same wall rectangles.
  for (const x of [middle - 15, middle + 13]) {
    const upper = Math.floor(split / 2)
    const lower = Math.floor((split + height) / 2)
    walls.push(
      [x, 2, x + 2, upper - 5],
      [x, upper + 5, x + 2, lower - 5],
      [x, lower + 5, x + 2, height - 2],
    )
    walls.push(
      x < middle
        ? [2, split, x, split + 2]
        : [x + 2, split, width - 2, split + 2],
    )
    doors.push(
      [x, upper - 5, x + 2, upper + 5],
      [x, lower - 5, x + 2, lower + 5],
    )
  }
  let connected = 0
  const grid = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      if (walls.some(([a, b, r, d]) => x >= a && x <= r && y >= b && y <= d))
        return '2'
      if (
        y < 4 ||
        walls.some(
          ([a, b, r, d]) =>
            x >= a - 2 && x <= r + 2 && y >= b - 2 && y <= d + 2,
        )
      )
        return '0'
      connected++
      return '1'
    }).join(''),
  )
  const spawn = [middle, 11]
  const data = {
    grid,
    floor: [rectangle(0, 0, width, height)],
    walls: walls.map((w) => rectangle(...w)),
    doors,
    spawn,
    connected,
    zones: [{ spawn, cells: connected }],
  }
  writeFileSync(join(rooms, slug + '.json'), JSON.stringify(data))
  return {
    slug,
    page,
    exit: { wall: [middle, 2], step: [middle, 5], spawn, normal: [0, 1] },
  }
}
for (const place of campus.places)
  place.sheets = place.sheets.map((_, i) => buildRoom(place.id, i + 1))
campus.illustrative = true
writeFileSync(join(destination, 'campus.json'), JSON.stringify(campus))
