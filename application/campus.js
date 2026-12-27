import { attachPose } from './camera-pose.js'
import {
  hitbox,
  touchesTarget,
  clearSegment,
  flankRoute,
} from './combat-space.js'
import {
  chapelBuilding, chapelIndex, chapelSheet,
  populateFloor,
  populate,
  position,
  living,
  sceneRandom,
} from './monsters.js'
import {
  connectCharacter,
  hasPartyTarget,
  monsterPaths,
  foe,
  foes,
  level,
} from './character.js'
import { staff, deskPositions, drawStaff } from './staff.js'
import { setupPlay } from './play.js'
import { setupChat } from './chat.js'
// Outdoor units are metres. Indoor units are cells extracted from a drawing.
// Both use the same two-to-one diamond projection and navigation controls.
const $ = (selector) => document.querySelector(selector)
if (window !== window.top) document.body.classList.add('pairedCampus')
const canvas = $('canvas')
let ctx = canvas.getContext('2d')
const campus = await fetch('/campus.json').then((r) => r.json())
const places = campus.places,
  mapped = places.filter((p) => p.shape)
const redSquare = places.find((p) => p.name === 'Red Square')
const bounds = (points) =>
  [0, 1].map((i) => [
    Math.min(...points.map((p) => p[i])),
    Math.max(...points.map((p) => p[i])),
  ])
const middle = (points) => bounds(points).map(([a, b]) => (a + b) / 2)
let overhead = false,
  rotation = 0,
  showRoutes = false
function rotate([x, y], turns) {
  return [
    [x, y],
    [-y, x],
    [-x, -y],
    [y, -x],
  ][turns % 4]
}
function project(point) {
  if (overhead) return point
  const [x, y] = rotate(point, rotation)
  return [x - y, (x + y) / 2]
}
function inverse([x, y]) {
  return overhead ? [x, y] : rotate([y + x / 2, y - x / 2], 4 - rotation)
}
const plus = ([x, y], [a, b]) => [x + a, y + b]
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
function path(points) {
  const result = new Path2D()
  for (const [x, y] of points) result.lineTo(x, y)
  return result
}
function polygon(points, color, stroke, width = 1) {
  const shape = path(points)
  shape.closePath()
  ctx.fillStyle = color
  ctx.fill(shape)
  if (stroke) {
    ctx.lineWidth = width
    ctx.strokeStyle = stroke
    ctx.stroke(shape)
  }
  return shape
}
function line(points, color, width) {
  ctx.lineWidth = width
  ctx.strokeStyle = color
  ctx.stroke(path(points))
}
function ellipse(x, y, w, h, color) {
  ctx.beginPath()
  ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
}
for (const place of mapped) place.center = middle(place.shape)
let selected = redSquare,
  grid = null,
  sheet = null,
  camera = project(redSquare.center),
  scale = 2
let width,
  height,
  ratio,
  player,
  route = [],
  markers = [],
  faces = [],
  floorLayer,
  version = 0
let pressed = new Set(),
  tracking = true
const screen = (point) =>
  project(point).map(
    (v, i) => (v - camera[i]) * scale + (i ? height * 0.47 : width / 2),
  )
const ground = (point) =>
  inverse(
    point.map(
      (v, i) => (v - (i ? height * 0.47 : width / 2)) / scale + camera[i],
    ),
  )
// A metre grid lets the player walk outside without crossing a building or leaving PLU.
const mask = document.createElement('canvas')
mask.width = 1600
mask.height = 1200
const paint = mask.getContext('2d')
// Align each integer world point with the centre of its collision pixel.
paint.translate(800.5, 500.5)
paint.fill(path(campus.boundary))
for (const place of mapped)
  if (place.height) {
    paint.globalCompositeOperation = 'destination-out'
    const outline = path(place.shape)
    paint.fill(outline)
    // Reserve space for the boots along the entire wall, including corners.
    paint.lineWidth = 1.6
    paint.lineJoin = 'round'
    paint.stroke(outline)
  }
// Extra buildings are obstacles only. They have no game doors or board IDs.
const detail = campus.detail
for (const ring of [...detail.water, ...detail.structures]) {
  const outline = path(ring)
  paint.fill(outline)
  paint.stroke(outline)
}
for (const [x, y] of detail.fountains) {
  paint.beginPath()
  paint.arc(x, y, 2, 0, Math.PI * 2)
  paint.fill()
}
const outdoors = paint.getImageData(0, 0, 1600, 1200).data
// Reuse the scratch canvas after preserving the collision mask.
paint.globalCompositeOperation = 'source-over'
paint.clearRect(-801, -501, 1602, 1202)
paint.lineCap = 'round'
paint.lineWidth = 3
for (const [foot, points] of campus.paths) if (foot) paint.stroke(path(points))
for (const p of mapped)
  if (p.id === 0 || p === redSquare) paint.fill(path(p.shape))
const walkways = new Uint8Array(1600 * 1200)
{
  const pixels = paint.getImageData(0, 0, 1600, 1200).data
  for (let i = 0; i < walkways.length; i++)
    walkways[i] = pixels[i * 4 + 3] > 90 ? 1 : 0
}
function open(point) {
  return grid
    ? grid[Math.round(point[1])]?.[Math.round(point[0])] === '1'
    : openOutside(point)
}
// An indoor player can preview the outdoor leg without changing floors.
function openOutside([x, y]) {
  x = Math.round(x)
  y = Math.round(y)
  return (
    x >= -800 &&
    x < 800 &&
    y >= -500 &&
    y < 700 &&
    outdoors[((y + 500) * 1600 + x + 800) * 4 + 3] > 180
  )
}
// Keep saved door indices stable. Rank reachable doors without reordering the data.
const library = mapped.find((p) => p.name === 'Mortvedt Library')
const primaryDoors = new Map()
function primaryDoor(place) {
  return primaryDoors.get(place)
}
// PLU has one physical forum kiosk. Buildings remain discussion categories.
const forumSite = { center: [108, -125], approach: [104, -120] }
const landmarks = []
const furniture = detail.benches.map((center) => ({ type: 'bench', center }))
function prepareLandmarks() {
  const { center } = forumSite
  if (!open(center)) throw Error('Red Square forum site is blocked')
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++) {
      outdoors[((center[1] + dy + 500) * 1600 + center[0] + dx + 800) * 4 + 3] =
        0
    }
  landmarks.push({
    place: redSquare,
    center,
    label: 'PLU Forum',
    approach: nearest(forumSite.approach, true),
  })
}
function drawStreetFurniture() {
  if (scale < 1.5) return
  for (const { type, center } of furniture) {
    const [x, y] = screen(center)
    if (x < -40 || x > width + 40 || y < -40 || y > height + 100) continue
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(scale, scale)
    const metal = '#214539'
    if (type === 'lamp') {
      ellipse(0, 0, 1.1, 0.46, '#18322d59')
      line(
        [
          [0, 0],
          [0, -7],
        ],
        metal,
        0.43,
      )
      line(
        [
          [0, -7],
          [0, -8.8],
        ],
        metal,
        1.7,
      )
      line(
        [
          [0, -7.2],
          [0, -8.6],
        ],
        '#ffedb0',
        1.13,
      )
      polygon(
        [
          [-1.3, -8.8],
          [0, -10],
          [1.3, -8.8],
        ],
        metal,
      )
      line(
        [
          [-0.65, -0.25],
          [0.65, -0.25],
        ],
        metal,
        0.55,
      )
    } else {
      for (const t of [-1.6, 1.6])
        line(
          [
            [t, t / 2],
            [t, t / 2 - 2.8],
          ],
          metal,
          0.45,
        )
      for (const z of [1, 1.5, 2.6]) {
        line(
          [
            [-2.3, -1.15 - z],
            [2.3, 1.15 - z],
          ],
          '#663f2e',
          0.65,
        )
        line(
          [
            [-2.3, -1.32 - z],
            [2.3, 0.98 - z],
          ],
          '#e0a568',
          0.34,
        )
      }
    }
    ctx.restore()
  }
}

function drawLandmarks() {
  if (scale < 1.6) return
  for (const { place, center, label } of landmarks) {
    const [x, y] = screen(center)
    if (x < -90 || x > width + 90 || y < 0 || y > height + 120) continue
    // Keep the book accessible by B without covering a party in melee.
    if ((encounter || character?.status === 'down') && distance(center, player) < 16) continue
    const size = Math.min(1.45, scale / 5)

    ctx.save()
    ctx.translate(x, y)
    ctx.scale(size, size)
    ellipse(0, 0, 25, 7, '#173e3955')
    const rect = (a, b, w, h, c) => {
      ctx.fillStyle = c
      ctx.fillRect(a, b, w, h)
    }
    const gold = '#ffda81',
      dark = '#103837',
      ivory = '#fff5cf'
    for (const sign of [-1, 1]) {
      rect(sign * 15 - 2, -42, 5, 43, '#543c2a')
      rect(sign * 15 - 3, -5, 7, 6, dark)
    }
    rect(-25, -52, 50, 40, dark)
    rect(-23, -50, 46, 36, gold)
    rect(-21, -48, 42, 32, '#225454')
    polygon(
      [
        [-29, -51],
        [0, -60],
        [29, -51],
        [29, -48],
        [-29, -48],
      ],
      dark,
    )
    line(
      [
        [-29, -51],
        [0, -60],
        [29, -51],
      ],
      gold,
      2,
    )
    {
      for (const s of [-1, 1]) {
        polygon(
          [
            [s, -22],
            [s, -39],
            [s * 8, -42],
            [s * 16, -41],
            [s * 16, -24],
            [s * 8, -25],
          ],
          ivory,
        )
        for (const v of [-36, -32, -28])
          line(
            [
              [s * 4, v],
              [s * 9, v - 2],
              [s * 13, v - 1],
            ],
            '#99724a',
            1,
          )
      }
      rect(8, -42, 4, 10, '#c86641')
    }
    ctx.restore()
    const close = distance(center, player) < 15
    const caption = (close ? 'B · ' : '') + label
    ctx.save()
    ctx.font = 'bold 12px system-ui'
    ctx.textAlign = 'center'
    const w = ctx.measureText(caption).width + 22
    const [px, py] = screen(player)
    const top = Math.min(
      y - 62 * size - 28 - (scale < 4.5 ? 36 : 0),
      Math.abs(px - x) < w / 2 + 15 ? py - 88 : Infinity,
    )
    if (scale >= 2.7 || close) {
      if (scale < 4.5)
        line(
          [
            [x, top + 25],
            [x, y - 60 * size],
          ],
          dark,
          1.5,
        )
      ctx.beginPath()
      ctx.roundRect(x - w / 2, top, w, 25, 6)
      ctx.fillStyle = '#123232'
      ctx.fill()
      ctx.strokeStyle = gold
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.fillStyle = ivory
      ctx.fillText(caption, x, top + 17)
      gateHits.unshift({
        place,
        board: true,
        center: [x, top + 12],
        halfWidth: w / 2,
        halfHeight: 15,
      })
    }
    ctx.restore()
    gateHits.unshift({
      place,
      board: true,
      center: [x, y - 30 * size],
      halfWidth: Math.max(21, 29 * size),
      halfHeight: Math.max(21, 30 * size),
    })
  }
}
function localBoard() {
  if (grid) return selected
  return nearbyGate?.place || selected
}
function showDoorChecks() {
  if (!showRoutes || grid || scale < 1) return
  for (const { door } of entrances) {
    const [a, b, c] = [door.wall, door.step, door.spawn].map(screen)
    const color = door.recorded ? '#59ecff' : '#ffad46'
    line([a, b, c], '#123431', 5)
    line([a, b, c], color, 2)
    for (const point of [a, b, c]) {
      ellipse(...point, 5, 5, '#123431')
      ellipse(...point, 3, 3, color)
    }
  }
  const [x, y] = screen(player)
  ellipse(x, y, scale * 1.15, scale * 0.575, '#58ffe3aa')
}

function nearest(point, clearance = false) {
  const [x, y] = point.map(Math.round)
  for (let radius = 0; radius < 200; radius++) {
    for (let d = -radius; d <= radius; d++)
      for (const delta of [
        [d, radius],
        [d, -radius],
        [radius, d],
        [-radius, d],
      ]) {
        const p = plus([x, y], delta)
        if (
          open(p) &&
          (!clearance ||
            [
              [1, 0],
              [0, 1],
              [-1, 0],
              [0, -1],
            ].every((delta) => open(plus(p, delta))))
        )
          return p
      }
  }
  return null
}
function frame(points, padding = 1) {
  const projected = points.map(project)
  camera = middle(projected)
  const [[a, b], [c, d]] = bounds(projected)
  scale = Math.max(
    0.09,
    Math.min((width - 45) / (b - a), (height - 180) / (d - c)) * padding,
  )
  redraw()
}
function resize() {
  ratio = Math.min(devicePixelRatio, 2)
  width = canvas.clientWidth
  height = canvas.clientHeight
  canvas.width = width * ratio
  canvas.height = height * ratio
  redraw()
}
// The same campus seed keeps trees stable across zoom and pan.
let seed = 1890
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const treeExclusions = [
  ...campus.green,
  ...detail.parking,
  ...campus.paths.map(([, points]) => points),
].map(path)
paint.lineWidth = 7
const trees = []
for (let i = 0; i < 2000; i++) {
  const p = [random() * 1300 - 670, random() * 960 - 380]
  if (!open(p) || mapped.some((b) => distance(p, b.center) < 34)) continue
  const tx = p[0] + 800.5,
    ty = p[1] + 500.5
  if (
    treeExclusions.some((shape, i) =>
      i < campus.green.length + detail.parking.length
        ? paint.isPointInPath(shape, tx, ty)
        : paint.isPointInStroke(shape, tx, ty),
    )
  )
    continue
  trees.push({ center: p, size: random() * 5 + 4, autumn: random() < 0.24 })
}
function drawTree(tree) {
  const [x, y] = screen(tree.center),
    s = tree.size * scale
  if (x < -s || y < -s || x > width + s || y > height + s * 2) return
  ellipse(x - s * 0.13, y, s * 0.68, s * 0.26, '#274e3d31')
  line(
    [
      [x, y],
      [x, y - s],
    ],
    '#75553d',
    s * 0.12,
  )
  if (tree.autumn) {
    polygon(
      [
        [x - s * 0.6, y - s * 0.5],
        [x - s * 0.48, y - s * 1.12],
        [x, y - s * 1.42],
        [x + s * 0.55, y - s],
        [x + s * 0.5, y - s * 0.48],
        [x, y - s * 0.25],
      ],
      '#d47e3b',
    )
    polygon(
      [
        [x - s * 0.6, y - s * 0.5],
        [x - s * 0.48, y - s * 1.12],
        [x, y - s * 1.42],
        [x + s * 0.55, y - s],
        [x, y - s * 0.72],
      ],
      '#ffd270',
    )
  } else
    for (let j = 0; j < 2; j++) {
      const t = y - s * (0.28 + j * 0.47),
        r = s * (0.58 - j * 0.15)
      polygon(
        [
          [x - r, t],
          [x, t - s * 1.14],
          [x + r, t],
          [x, t + r * 0.31],
        ],
        '#23624b',
      )
      polygon(
        [
          [x - r, t],
          [x, t - s * 1.14],
          [x, t + r * 0.31],
        ],
        '#4c9460',
      )
    }
}
// Roof colours hint at building use. Gold edging identifies the selection.
function roofColor(name) {
  if (/Residence Hall|House/.test(name)) return '#bd6544'
  if (/Gymnasium|Pool|Auditorium/.test(name)) return '#788953'
  if (/Arts|Music|Library/.test(name)) return '#427777'
  return '#748990'
}
// Anchor seams to the surface so they stay still while the camera follows.
function surfaceDetail(outline, plaza = false) {
  if (scale < 2.4) return
  const [[left, right], [top, bottom]] = bounds(outline)
  if (right < 0 || bottom < 0 || left > width || top > height) return
  ctx.save()
  ctx.clip(path(outline))
  const spacing = (plaza ? 2.2 : 1.45) * scale
  const span = right - left
  for (const slope of plaza ? [-0.5, 0.5] : [0.5]) {
    const seams = new Path2D()
    for (let y = top - span / 2; y < bottom + span / 2; y += spacing) {
      seams.moveTo(left, y)
      seams.lineTo(right, y + span * slope)
    }
    ctx.strokeStyle = plaza ? '#70362852' : '#102e3538'
    ctx.lineWidth = Math.min(2, scale * 0.13)
    ctx.stroke(seams)
    ctx.translate(0, ctx.lineWidth)
    ctx.strokeStyle = '#fff5cf40'
    ctx.stroke(seams)
    ctx.translate(0, -ctx.lineWidth)
  }
  ctx.restore()
}
function building(p) {
  const base = p.shape.map(screen),
    h = p.height * scale * 1.45
  const roof = base.map(([x, y]) => [x, y - h])
  const [[left, right], [top, bottom]] = bounds(roof)
  if (left > width || right < 0 || top > height || bottom + h < 0) return
  // Reveal a rear entrance when the facade would otherwise hide the player.
  ctx.save()
  if (
    p.doors?.some(
      (door) =>
        distance(door.step, player) < 21 && project(door.normal)[1] <= 0,
    )
  ) {
    // Lower the roof to its footprint. The player remains on visible ground.
    polygon(base, '#8baba0', '#ffdf9b', 2)
    surfaceDetail(base)
    const hit = path(base)
    faces.push({ p, hit, roof: hit, base: hit })
    ctx.restore()
    return
  }
  const chosen = p === selected
  polygon(
    base.map(([x, y]) => [x - h * 0.3, y + h * 0.12]),
    '#173f322b',
  )
  const sides = []
  for (let i = 1; i < base.length; i++) {
    const a = base[i - 1],
      b = base[i]
    sides.push({ a, b, topA: roof[i - 1], topB: roof[i] })
  }
  for (const { a, b, topA, topB } of sides.sort(
    (u, v) => u.a[1] + u.b[1] - v.a[1] - v.b[1],
  )) {
    const light = (b[0] - a[0]) * (b[1] - a[1]) > 0
    polygon(
      [a, b, topB, topA],
      chosen ? (light ? '#f9b548' : '#c27934') : light ? '#cd815b' : '#94503b',
    )
    if (scale < 0.65) continue
    const n = Math.floor(distance(a, b) / (scale * 5))
    for (let k = 0; k < n; k++)
      for (let level = 0; level < p.height / 4; level++) {
        const at = (f, z) => [
          a[0] + ((b[0] - a[0]) * (k + f)) / n,
          a[1] + ((b[1] - a[1]) * (k + f)) / n - (level * 5.8 + z) * scale,
        ]
        // Reserve the ground-floor bay for the door frame and canopy.
        if (
          level === 0 &&
          p.doors?.some(
            (door) => distance(screen(door.wall), at(0.5, 0)) < scale * 4.3,
          )
        )
          continue
        const arch = scale >= 3 && level === 0
        const pane = arch
          ? [
              at(0.2, 1.3),
              at(0.77, 1.3),
              at(0.77, 3.55),
              at(0.69, 4),
              at(0.49, 4.25),
              at(0.28, 4),
              at(0.2, 3.55),
            ]
          : [at(0.2, 1.3), at(0.77, 1.3), at(0.77, 4.2), at(0.2, 4.2)]
        polygon(
          pane,
          light ? '#436b6d' : '#304c51',
          scale >= 3 ? '#593e31' : null,
          0.16 * scale,
        )
        if (scale >= 3) {
          line([at(0.49, 1.3), at(0.49, 4.15)], '#b6d4ca', scale * 0.13)
          line([at(0.2, 3.25), at(0.77, 3.25)], '#b6d4ca', scale * 0.13)
        }
        line([at(0.15, 1.3), at(0.82, 1.3)], '#ffe2ac', scale * 0.5)
      }
  }
  polygon(
    roof,
    roofColor(p.name),
    chosen ? '#ffdc76' : '#fff1ce',
    chosen ? Math.max(2, Math.min(5, scale)) : Math.min(3, scale * 0.85),
  )
  surfaceDetail(roof)
  const hit = new Path2D(path(roof))
  for (const { a, b, topA, topB } of sides)
    hit.addPath(path([a, b, topB, topA, a]))
  ctx.restore()
  faces.push({ p, hit, roof: path(roof), base: path(base) })
}
const scenery = [...trees, ...mapped.filter((p) => p.height)].sort(
  (a, b) => project(a.center)[1] - project(b.center)[1],
)
function outside() {
  const edge = campus.boundary.map(screen)
  polygon(
    edge.map(([x, y]) => [x, y + 8]),
    '#749b78',
  )
  const island = polygon(edge, '#abc982', '#f8ffe4', 2)
  ctx.save()
  ctx.clip(island)
  for (const patch of campus.green)
    polygon(patch.map(screen), '#90bd73', '#a9d27f', scale)
  for (const lot of detail.parking)
    polygon(lot.map(screen), '#b5bfc2', '#d9e0db', 1)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const [foot, points] of campus.paths) {
    if (scale >= 2)
      line(
        points.map(screen),
        foot ? '#b5a884' : '#839886',
        (foot ? 3.3 : 6.5) * scale,
      )
    line(
      points.map(screen),
      foot ? '#f2e8ca' : '#afb6a5',
      Math.max(1, (foot ? 2.8 : 6) * scale),
    )
  }
  if (scale >= 2) {
    ctx.save()
    ctx.setLineDash([scale * 0.38, scale * 0.68])
    for (const run of detail.steps) line(run.map(screen), '#86694e', 3 * scale)
    ctx.restore()
    for (const point of detail.crossings) {
      const [x, y] = screen(point)
      for (let k = -2; k <= 2; k++)
        line(
          [
            [x + (k - 1) * scale, y - scale * 0.6],
            [x + (k + 1) * scale, y + scale * 0.6],
          ],
          '#fdf6dc',
          scale * 0.36,
        )
    }
  }
  for (const pond of detail.water)
    polygon(pond.map(screen), '#5caac4', '#d1f0ed', scale * 0.55)
  for (const point of detail.fountains) {
    const [x, y] = screen(point)
    ellipse(x, y, 3 * scale, 1.5 * scale, '#f4e3bb')
    ellipse(x, y, 2.5 * scale, 1.2 * scale, '#448aaa')
    line(
      [
        [x, y],
        [x, y - 3 * scale],
      ],
      '#dbffff',
      scale * 0.6,
    )
  }
  for (const ring of detail.structures) {
    const base = ring.map(screen)
    const [[l, r], [t, b]] = bounds(base)
    if (r < 0 || l > width || b < 0 || t > height + 5 * scale) continue
    const roof = base.map(([x, y]) => [x, y - 4 * scale])
    polygon(base, '#837965')
    for (let i = 1; i < base.length; i++)
      polygon([base[i - 1], base[i], roof[i], roof[i - 1]], '#978a77')
    polygon(roof, '#9eaaa1', '#e9ead6', 1)
  }
  for (const p of mapped.filter((p) => !p.height)) {
    const plaza = p === redSquare || p.id === 0
    const outline = p.shape.map(screen)
    polygon(
      outline,
      plaza ? '#cd8060' : '#82b076',
      p === selected ? '#ffd858' : '#f4edd1',
      p === selected ? 3 : 1,
    )
    if (plaza) surfaceDetail(outline, true)
    else if (scale >= 1.5) {
      ctx.save()
      ctx.clip(path(outline))
      const [[a, b], [c, d]] = bounds(outline)
      for (let u = a; u < b; u += 18 * scale) {
        ctx.fillStyle = '#235e3324'
        ctx.fillRect(u, c, 9 * scale, d - c)
      }
      ctx.restore()
    }
  }
  ctx.restore()
  for (const item of scenery) item.size ? drawTree(item) : building(item)
}
// The boots meet the ground at the player's world position. The shadow stays
// inside the same radius reserved by the collision generator.
let running = false
let stride = 0,
  facing = 1,
  heading = 2,
  idleFrame = 0,
  lastIdle = 0,
  waveUntil = 0
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const hero = new Image(),
  partner = new Image()
hero.src = '/cast/player.png'
partner.src = '/cast/partner.png'
hero.onload = partner.onload = () => {
  if (player) redraw()
}
let showHitboxes = false
let companion = null,
  desks = [],
  staffHits = []
const actions = {
  jump: { elapsed: 0, duration: 0.64 },
  attack: { elapsed: 0, duration: 0.42 },
}
// Persistent scene populations are independent of attack input. Re-entering a
// room reuses its creatures and their respawn clocks for this game session.
const populations = new Map()
let population,
  encounter = null,
  chosen = null,
  monsterHits = []
const bossSheets = new Map()
const currentArea = () => (grid ? floorLayer.nav.area(player) : 0)
function monsterKey(m) {
  return (sheet?.slug || 'campus') + '-' + m.id
}
function available(m, time = Date.now()) {
  if (!m || m.zone !== currentArea()) return false
  m.until = character?.respawns?.[monsterKey(m)] || 0
  return living(m, time)
}
function closestMonster() {
  if (!population || !player) return null
  const time = Date.now()
  const nearest = (list) => {
    let best = null,
      shortest = Infinity
    for (const m of list) {
      if (!available(m, time) || m.kind.startsWith('boss-')) continue
      const d = distance(player, m.home)
      if (d < shortest) {
        best = m
        shortest = d
      }
    }
    return best
  }
  return (
    nearest(population.near(player, grid ? 40 : 80)) ||
    nearest(population.homes)
  )
}
// Only interior patrols may initiate a fight. Outdoor exploration is safe.
// Shared monsters keep one server anchor, never a different chase per browser.
let pursuit = null, walked = 0, safeUntil = 0
function advancePursuit(dt, time) {
  if (!grid || !character?.ownsScreen || character.status !== 'manual' || character.shared ||
      encounter || chosen || tour || pendingDoor || document.hidden ||
      walked < (grid ? 3 : 6) || time < safeUntil ||
      (grid && chapelSheet(selected, sheet)) || $('input:focus, textarea:focus, dialog[open]')) {
    pursuit = null
    return
  }
  const m = pursuit?.monster || population?.near(player, grid ? 16 : 32)
    .filter(m => available(m) && !m.kind.startsWith('boss-'))
    .sort((a,b) => distance(player,a.home)-distance(player,b.home))[0]
  if (!available(m) || character.anchors?.[monsterKey(m)]) {
    pursuit = null
    return
  }
  const reach = hitbox(m.kind, !!grid).reach
  const origin = pursuit?.point || patrolPoint(m, Date.now())
  const gap = distance(origin,player)
  if (gap > reach * (pursuit ? 3.5 : 2.4) || distance(player,m.home) > 4*reach ||
      !clearSegment(origin,player,open)) {
    pursuit = null
    return
  }
  const step = Math.min(Math.max(0,gap-reach*0.88),dt*reach*1.15)
  const point = origin.map((v,i)=>v+(player[i]-v)*step/(gap||1))
  pursuit = {monster:m,point,ready:distance(point,player)<=reach && !pressed.size && !route.length}
}
function targetMonster() {
  if (
    encounter?.monster &&
    encounter.layer === grid &&
    available(encounter.monster)
  )
    return encounter.monster
  return available(chosen) ? chosen : pursuit?.monster || closestMonster()
}
function patrolPoint(m, time) {
  return (
    character?.anchors?.[monsterKey(m)] ||
    (pursuit?.monster === m && pursuit.point) ||
    (reducedMotion.matches ? m.home : position(m, time))
  )
}
function beginEncounter(targetId) {
  const monster = population?.homes.find((m) => monsterKey(m) === targetId)
  if (!monster) return
  if (character.ambush) {
    const point = patrolPoint(monster, Date.now())
    if (pressed.size || route.length || !clearSegment(point, player, open) ||
        !touchesTarget(player,point,monster.kind,!!grid)) return
    encounter = {targetId, variant:monster.kind, monster, point, step:[...player], path:route, layer:grid, arrived:true}
    pursuit = null
    facing = screen(point)[0] >= screen(player)[0] ? 1 : -1
    redraw()
    return
  }
  clearInput()
  stopGuide()
  pendingDoor = null
  const point = patrolPoint(monster, Date.now())
  const end = point.map(Math.round)
  // Both path planners return destination first. Trim only the final stretch
  // that is within melee range and has an unobstructed line of sight.
  const path = grid
    ? floorLayer.nav.plan(player, end)
    : planOutside(player, end)
  if (!path?.length) {
    encounter = { failed: true, targetId }
    return
  }
  const { reach } = hitbox(monster.kind, !!grid)
  let cut = 0
  for (let i = 1; i < path.length && distance(point, path[i]) <= reach; i++) {
    if (!clearSegment(path[i], point, open)) break
    cut = i
  }
  // Approach on the existing route, then step sideways into a clear lane.
  let entry = cut
  while (
    entry + 1 < path.length &&
    distance(path[entry + 1], point) < reach * 1.8
  )
    entry++
  const approach = flankRoute({
    from: path[entry],
    target: point,
    kind: monster.kind,
    inside: !!grid,
    project,
    inverse,
    open,
  })
  route = approach
    ? [...approach.reverse(), ...path.slice(entry)]
    : path.slice(cut)
  encounter = {
    targetId,
    variant: monster.kind,
    monster,
    point,
    step: route[0],
    path: route,
    layer: grid,
  }
  chosen = null
  tracking = true
  camera = project(player)
  scale = grid ? 12 : 5
  redraw()
}
const bodies = Object.fromEntries(
  Object.entries(monsterPaths).map(([key, d]) => [key, new Path2D(d)]),
)
function drawCreature(kind) {
  ctx.fillStyle =
    { bat: '#e68fb7', wisp: '#86e6fd', shard: '#bdabff', mimic: '#ffbf6b' }[
      kind
    ] || '#9adeb6'
  ctx.lineWidth = 3
  ctx.strokeStyle = '#183337'
  ctx.fill(bodies[kind])
  ctx.stroke(bodies[kind])
  ctx.fillStyle = '#112b32'
  ctx.fill(bodies.face)
}
function drawBoss(kind, side, hit = 0) {
  if (!bossSheets.has(kind)) {
    const img = new Image()
    img.onload = () => redraw()
    img.src = '/cast/' + kind + '.png'
    bossSheets.set(kind, img)
  }
  const img = bossSheets.get(kind)
  if (!img.naturalWidth) return
  ctx.save()
  ctx.scale(-side, 1)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(
    img,
    (hit ? Math.min(3, Math.floor(hit * 4)) : idleFrame) * 256,
    hit ? 352 : 0,
    256,
    176,
    -128,
    -176,
    256,
    176,
  )
  ctx.restore()
}
function addWildlife(actors) {
  monsterHits = []
  if (!population) return
  const now = Date.now()

  const center = inverse(camera)
  const radius = (Math.hypot(width, height) * 1.6) / scale + 24
  const candidates =
    radius > (grid ? 170 : 420)
      ? population.homes
      : population.near(center, radius)
  for (const m of candidates) {
    if (m === encounter?.monster || !available(m, now)) continue
    const point = patrolPoint(m, now)
    const [x, y] = screen(point)
    if (x < -45 || x > width + 45 || y < 0 || y > height + 95) continue
    const boss = m.kind.startsWith('boss-')
    const k = Math.min(1, scale / (grid ? 12 : 5))
    if (k < 0.35) {
      ellipse(x, y, boss ? 4 : 2, boss ? 4 : 2, boss ? '#ffbf42' : '#79274d')
      continue
    }
    const size = boss ? 82 : 36
    actors.push({
      point,
      draw: () => {
        ctx.save()
        ctx.translate(x, y)
        ctx.scale(k, k)
        if (distance(player, point) < (grid ? 2 : 4)) ctx.globalAlpha = 0.46
        ellipse(0, 0, boss ? 20 : 15, 5, '#46273866')
        const bob = reducedMotion.matches
          ? 0
          : Math.sin(now * 0.004 + m.phase) * 2
        ctx.translate(0, bob)
        if (boss) drawBoss(m.kind, x > screen(player)[0] ? 1 : -1)
        else {
          ctx.scale(0.58, 0.58)
          ctx.translate(-32, -64)
          drawCreature(m.kind)
        }
        ctx.restore()
        monsterHits.push({
          m,
          x,
          y,
          w: Math.max(14, (boss ? 32 : 19) * k),
          h: size * k,
        })
      },
    })
  }
}
function inReach() {
  return (
    encounter &&
    !encounter.failed &&
    encounter.layer === grid &&
    encounter.path === route &&
    !route.length &&
    distance(player, encounter.step) < 0.1 &&
    touchesTarget(player, encounter.point, encounter.variant, !!grid) &&
    clearSegment(player, encounter.point, open)
  )
}
function leaveEncounter() {
  if (!encounter) return
  safeUntil = performance.now()+3500
  pursuit = null
  if (encounter.path === route) route = []
  if (companion?.flank) {
    const c = companion
    delete c.flank
    // Resume following from the actual flank, even if combat ended mid-step.
    const back = grid
      ? floorLayer.nav.plan(c.point, player)
      : planOutside(c.point, player)
    c.path = back?.reverse() || []
    c.path.push([...player])
    c.length = c.path.reduce(
      (sum, p, i) => sum + distance(i ? c.path[i - 1] : c.point, p),
      0,
    )
  }
  encounter = null
  redraw()
}
function drawOpponent() {
  const [x, y] = screen(encounter.point)
  const kind = foe(encounter)
  const boss = kind.startsWith('boss')
  const hit = actions.attack.elapsed / actions.attack.duration
  const recoil = reducedMotion.matches ? 0 : Math.sin(Math.PI * hit)
  const side = x >= screen(player)[0] ? 1 : -1
  ctx.save()
  ctx.translate(x, y)
  ellipse(0, 0, 19, 6, '#702d36aa')
  ctx.strokeStyle = '#a63939'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.ellipse(0, 0, boss ? 26 : 21, 8, 0, 0, 2 * Math.PI)
  ctx.stroke()
  // Wind up in the actual attack direction. Visual motion never changes collision.
  const remaining = character.incoming
  if (remaining != null && remaining < 650 && !character.protection) {
    const progress = 1 - remaining/650
    const [px,py] = screen(player)
    ctx.strokeStyle = character.swing?.heavy ? '#ab1438' : '#f9a133'
    ctx.lineWidth = character.swing?.heavy ? 5 : 3
    ctx.beginPath()
    ctx.arc(0,0,23,-Math.PI/2,2*Math.PI*progress-Math.PI/2)
    ctx.stroke()
    if (!reducedMotion.matches) {
      const lunge = progress < .6 ? -progress*.18 : (progress-.6)*1.35
      ctx.translate((px-x)*lunge,(py-y)*lunge)
    }
  }
  ctx.translate(side * recoil * 8, -recoil * 4)
  if (boss) drawBoss(kind, side, hit)
  else {
    ctx.save()
    ctx.scale(0.72, 0.72)
    ctx.translate(-32, -62)
    drawCreature(kind)
    ctx.restore()
  }
  ctx.restore()
}

let character, sendCharacter
function perform(name, automatic = false) {
  const action = actions[name]
  if (character?.status === 'down' || action.elapsed || $('dialog[open]:not(#characterPanel)')) return
  if (name === 'attack' && !automatic) {
    if (!character || character.status !== 'manual' || chapelSheet(selected, sheet)) return
    sendCharacter('attack')
    return
  }
  action.elapsed = 0.001
  $('#' + name).classList.add('active')
  // The overview replaces sprites with markers. Return to character scale.
  if (scale <= (grid ? 3 : 1)) focusPlayer()
  else redraw()
}
for (const name of Object.keys(actions))
  $('#' + name).onclick = () => perform(name)
function resetParty() {
  monsterHits = []
  pursuit = null
  walked = 0
  encounter = chosen = null
  companion = null
  stride = 0
  for (const [name, action] of Object.entries(actions)) {
    action.elapsed = 0
    $('#' + name).classList.remove('active')
  }
}
function advanceActions(dt) {
  let changed = false
  for (const [name, action] of Object.entries(actions)) {
    if (!action.elapsed) continue
    changed = true
    action.elapsed += dt
    if (action.elapsed >= action.duration) {
      action.elapsed = 0
      $('#' + name).classList.remove('active')
    }
  }
  return changed
}
let playerPose
function sprite(image, size, direction, phase) {
  let rise = 0, lunge = 0
  const walking = phase && !reducedMotion.matches
  let frame = walking ? Math.floor(phase) % 4 : idleFrame
  let row = walking ? 1 : 0
  if (walking && (image === partner ? companion?.sprinting : running)) {
    // The player sheet has three run poses. The partner has four.
    row = image === hero ? 4 : 3
    frame = Math.floor(phase) % (image === hero ? 3 : 4)
  }
  if (image === hero || image === partner) {
    const { jump, attack } = actions
    if (jump.elapsed) {
      const t = jump.elapsed / jump.duration
      // Keep the shadow and collision point on the ground during takeoff and landing.
      const air = Math.max(0, Math.min(1, (t - 0.1) / 0.78))
      const lift = 4 * air * (1 - air)
      rise = lift * (reducedMotion.matches ? 12 : 112)
      ctx.translate(0, -size * rise)
      row = image === hero ? 3 : 4
      frame = t < 0.1 ? 0 : t < 0.48 ? 1 : t < 0.88 ? 2 : 3
    }
    if (attack.elapsed && (image === hero || character?.combo)) {
      const t = attack.elapsed / attack.duration
      row = 2
      frame = Math.min(3, Math.floor(t * 4))
      if (!reducedMotion.matches) {
        lunge = (image === partner ? -direction : direction) * 22 * Math.sin(Math.PI * t)
        ctx.translate(size * lunge, 0)
        if (image === hero && t > 0.16 && t < 0.84) {
          ctx.save()
          ctx.scale(direction * size, size)
          ctx.lineCap = 'round'
          ctx.strokeStyle = '#ffda85'
          ctx.lineWidth = 7
          ctx.beginPath()
          ctx.arc(0, -78, 82, -1.05, -1.05 + (2.05 * (t - 0.16)) / 0.68)
          ctx.stroke()
          ctx.restore()
        }
      }
    }
  }
  ctx.save()
  // Capture the exact pose selected for this draw, including combined jump attacks.
  if (image === hero) playerPose = {row, frame, direction, rise, lunge}
  // The partner faces left on foot but right when casting.
  ctx.scale(
    size * (image === partner && row === 2 ? -direction : direction),
    size,
  )
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, frame * 256, row * 176, 256, 176, -128, -176, 256, 176)
  ctx.restore()
}
// Only pick an offset on arrival. After that the partner follows the actual
// route, keeping a measured length of path between the two characters.
function startCompanion() {
  const gap = grid ? 5 : 10
  for (const radius of [gap, gap * 0.7, gap * 0.4]) {
    for (const [x, y] of [
      [1, -1],
      [-1, 1],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, -1],
    ]) {
      const point = [player[0] + x * radius, player[1] + y * radius]
      if (
        grid &&
        (distance(point, sheet.exit.step) < 4 ||
          desks.some((d) => distance(d.point, point) < 3))
      )
        continue
      if (!grid && landmarks.some((sign) => distance(sign.center, point) < 8))
        continue
      const length = distance(point, player)
      let clear = true
      for (let i = 0; i < length; i += 0.25) {
        if (!open(point.map((v, k) => v + ((player[k] - v) * i) / length))) {
          clear = false
          break
        }
      }
      if (clear)
        return {
          point,
          path: [[...player]],
          length,
          gap: length,
          moving: false,
          phase: 0,
          direction: project(player)[0] >= project(point)[0] ? 1 : -1,
        }
    }
  }
  return {
    point: [...player],
    path: [[...player]],
    length: 0,
    gap,
    moving: false,
    phase: 0,
    direction: 1,
  }
}
// Keep collision-tested substeps, including bends crossed within one frame.
function recordStep(point) {
  const c = companion
  if (!c || c.flank) return
  const step = distance(c.path.at(-1), point)
  if (step > 0) {
    c.path.push(point)
    c.length += step
  }
}
function updateCompanion(dt) {
  const c = (companion ??= startCompanion())
  if (
    encounter?.point &&
    !encounter.formationChecked &&
    encounter.layer === grid &&
    distance(player, encounter.point) <
      hitbox(encounter.variant, !!grid).reach * 2
  ) {
    encounter.formationChecked = true
    const path = flankRoute({
      from: c.point,
      target: encounter.point,
      hero: encounter.step,
      kind: encounter.variant,
      inside: !!grid,
      project,
      inverse,
      open: (p) =>
        open(p) &&
        !desks.some((d) => distance(p, d.point) < 2) &&
        (grid || !landmarks.some((l) => distance(l.center, p) < 6)),
    })
    if (path) {
      c.flank = true
      c.path = path
      c.length = path.reduce(
        (sum, p, i) => sum + distance(i ? path[i - 1] : c.point, p),
        0,
      )
    }
  }
  if (!c.flank) {
    const step = distance(c.path.at(-1), player)
    if (step > 3) {
      companion = startCompanion()
      return true
    }
    if (step > 0.03) {
      c.path.push([...player])
      c.length += step
    }
  }
  const excess = c.length - (c.flank ? 0 : c.gap)
  const wasMoving = c.moving
  c.moving = false
  if (excess < 0.02) {
    c.sprinting = false
    if (encounter?.point)
      c.direction =
        Math.sign(project(encounter.point)[0] - project(c.point)[0]) ||
        c.direction
    return wasMoving
  }
  // Slow down near the stopping point. Never skip a corner to catch up.
  let budget = Math.min(excess, dt * Math.min(64, excess * 12))
  const before = c.point
  while (budget > 0 && c.path.length) {
    const next = c.path[0],
      d = distance(c.point, next)
    if (d <= budget) {
      c.point = c.path.shift()
      budget -= d
      c.length -= d
    } else {
      c.point = c.point.map((v, k) => v + ((next[k] - v) * budget) / d)
      c.length -= budget
      budget = 0
    }
  }
  const travel = distance(before, c.point)
  if (travel > 0.001) {
    const dx = project(c.point)[0] - project(before)[0]
    if (Math.abs(dx) > 0.001) c.direction = Math.sign(dx)
    // Use the partner's own pace so it can finish a run after Shift is released.
    const pace = travel / Math.max(dt, 0.001)
    c.sprinting = pace > (c.sprinting ? 27 : 31)
    c.phase = (c.phase + travel * (c.sprinting ? 0.3 : 0.36)) % 4
    c.moving = true
  }
  return wasMoving || c.moving
}
function drawParty() {
  staffHits = []
  const actors = [{ point: player, draw: () => {
    ctx.save()
    if (character?.status === 'down') ctx.globalAlpha = .35
    playerIcon()
    ctx.restore()
  } }]
  addWildlife(actors)
  if (encounter?.point && encounter.layer === grid && character)
    actors.push({ point: encounter.point, draw: drawOpponent })
  const c = (companion ??= startCompanion())
  const point = c.point
  if (point && partner.naturalWidth && scale > (grid ? 3 : 1)) {
    actors.push({
      point,
      draw: () => {
        const [x, y] = screen(point)
        ctx.save()
        ctx.translate(x, y)
        const [px, py] = screen(player)
        // Keep the player readable during a tight reversal.
        const separation = Math.hypot(x - px, (y - py) * 0.65)
        ctx.globalAlpha = Math.min(1, 0.22 + separation / 48)
        if (character?.party?.[1]?.hp === 0) ctx.globalAlpha *= .35
        ellipse(0, 0, 11, 4, '#15333660')
        sprite(
          partner,
          grid ? Math.min(0.56, scale * 0.038) : 0.35,
          -c.direction,
          c.moving ? c.phase + 0.001 : 0,
        )
        ctx.restore()
      },
    })
  }
  for (const desk of desks)
    actors.push({
      point: desk.point,
      draw: () => {
        const [x, y] = screen(desk.point)
        if (scale < 3) return
        ctx.save()
        ctx.translate(x, y)
        const k = Math.min(1.3, scale / 12)
        ctx.scale(k, k)
        ellipse(0, 0, 11, 4, '#18372560')
        drawStaff(ctx, desks.indexOf(desk))
        ctx.restore()
        staffHits.push({ x, y, h: 58 * k, desk })
      },
    })
  actors.sort((a, b) => screen(a.point)[1] - screen(b.point)[1])
  for (const actor of actors) actor.draw()
  if (showHitboxes && encounter?.point) drawHitboxes(point)
  drawNameplates(point)
}
function drawHitboxes(ally) {
  const box = hitbox(encounter.variant, !!grid)
  ctx.save()
  function ring(point, r, color, dashed = false) {
    ctx.beginPath()
    const [x, y] = screen(point)
    ctx.ellipse(
      x,
      y,
      r * scale * (overhead ? 1 : Math.SQRT2),
      r * scale * (overhead ? 1 : Math.SQRT1_2),
      0,
      0,
      Math.PI * 2,
    )
    ctx.setLineDash(dashed ? [5, 4] : [])
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.stroke()
  }
  ring(encounter.point, box.target, '#de2447')
  ring(player, box.body, '#ffdf52')
  ring(ally, box.body, '#29e8ff')
  for (const p of [player, ally]) ring(p, box.body + box.swing, '#163636', true)
  ctx.restore()
}
// Nameplates use screen pixels so zoom never makes the type unreadable.
function drawNameplates(buddy) {
  if (scale <= (grid ? 3 : 1)) return
  const [x, y] = screen(player)
  const t = actions.jump.elapsed / actions.jump.duration
  const air = Math.max(0, Math.min(1, (t - 0.1) / 0.78))
  const lift = 4 * air * (1 - air) * (reducedMotion.matches ? 12 : 112)
  const heroSize = grid
    ? Math.min(1.65, scale * (overhead ? 0.105 : 0.14)) * 0.34
    : 0.34
  let heroBottom = y - (172 + lift) * heroSize - 6
  const buddySize = grid ? Math.min(0.56, scale * 0.038) : 0.35
  if (buddy && partner.naturalWidth) {
    const [bx, by] = screen(buddy)
    if (Math.abs(bx - x) < 74 && by > heroBottom - 30)
      heroBottom = Math.min(heroBottom, by - (142 + lift) * buddySize - 6)
  }
  ctx.save()
  ctx.font = 'bold 12px system-ui'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  function plate(label, cx, bottom, primary) {
    const w = Math.ceil(ctx.measureText(label).width) + 20
    const h = 27
    const left = Math.round(cx - w / 2),
      top = Math.round(bottom - h)
    ctx.fillStyle = '#0b2527f2'
    ctx.strokeStyle = primary ? '#ffd576' : '#98d9c5'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.roundRect(left + 0.5, top + 0.5, w, h, 7)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = primary ? '#fff4ce' : '#c2f5e6'
    ctx.fillText(label, left + w / 2, top + 11)
    const member = character?.party?.[primary ? 0 : 1]
    if (member) {
      ctx.fillStyle = '#49605b'
      ctx.fillRect(left + 8, top + 20, w - 15, 3)
      ctx.fillStyle = member.hp <= member.maxHp / 4 ? '#ff947f' : '#80e1b9'
      ctx.fillRect(left + 8, top + 20, ((w - 15) * member.hp) / member.maxHp, 3)
    }
    return w
  }
  const label = character ? 'Player  ·  Lv ' + level(character) : 'Player'
  const w = plate(label, x, heroBottom, true)
  if (buddy && partner.naturalWidth) {
    const [bx, by] = screen(buddy)
    let bottom = by - (142 + lift) * buddySize - 6
    const clearance = (w + ctx.measureText('Mop Tamer').width + 20) / 2 + 5
    if (Math.abs(bx - x) < clearance && by > y + 25 && bottom < y + 14)
      bottom = heroBottom - 31
    // Keep the follower label above both heads on tight turns.
    if (
      Math.abs(bx - x) < clearance &&
      bottom > heroBottom - 30 &&
      bottom < y + 20
    )
      bottom = heroBottom - 31
    plate('Mop Tamer', bx, bottom, false)
  }
  ctx.restore()
}
function playerIcon(point = player, tag = null) {
  const [x, y] = screen(point)
  if (tag && (x < -30 || x > width + 30 || y < 0 || y > height + 80)) return
  if (tag) {
    ctx.fillStyle = '#133633'
    ctx.beginPath()
    ctx.roundRect(x - 28, y - 77, 56, 20, 5)
    ctx.fill()
    ctx.fillStyle = '#a4e6ff'
    ctx.font = 'bold 12px system-ui'
    ctx.textAlign = 'center'
    ctx.fillText(tag, x, y - 63)
  }
  const size = grid
    ? Math.min(1.65, scale * (overhead ? 0.105 : 0.14))
    : Math.min(1, Math.max(0.45, scale))
  ctx.save()
  ctx.translate(x, y)
  if (grid) {
    ellipse(
      0,
      0,
      scale * (overhead ? 0.84 : 1.18),
      scale * (overhead ? 0.84 : 0.59),
      '#18372550',
    )
  } else ellipse(0, 0, 12 * size, 4 * size, '#18372550')
  // Keep the local player distinct from visitors at campus zoom.
  if (!tag && !grid) {
    ctx.beginPath()
    ctx.ellipse(0, 0, 10 + 6 * size, 4 + 2 * size, 0, 0, Math.PI * 2)
    ctx.strokeStyle = '#163736'
    ctx.lineWidth = 4
    ctx.stroke()
    ctx.strokeStyle = '#ffda68'
    ctx.lineWidth = 2
    ctx.stroke()
  }
  if (!tag && hero.naturalWidth && size > 0.3) {
    sprite(hero, size * 0.34, facing, stride * (grid ? 0.85 : 0.63))
    ctx.restore()
    return
  }
  ctx.scale(size * (tag ? 1 : facing), size)
  const rear = !tag && heading < 0
  const profile = !tag && heading === 0
  const straight = !tag && Math.abs(heading) === 2
  const swing = tag ? 0 : Math.sin(stride) * 3
  const bob = tag ? 0 : Math.abs(Math.sin(stride))
  const block = (x, y, w, h, c) => {
    ctx.fillStyle = c
    ctx.fillRect(x, y, w, h)
  }
  for (const side of [-1, 1]) {
    const lift = tag ? 0 : Math.max(0, side * Math.sin(stride)) * 3
    const left = side * (3.4 + (profile ? swing : 0)) - 2.4
    block(left, -12 - lift, 4.8, 10, '#283947')
    block(left - 0.3, -4 - lift, 5.9, 3.5, '#51382e')
    block(left - 0.3, -1.6 - lift, 5.9, 1.3, '#fff2cd')
  }
  ctx.translate(0, -bob * 1.6 - (!tag && !stride && idleFrame ? 0.8 : 0))
  block(-7, -23, 14, 13, '#c66b1a')
  block(-5, -22, 12, 10, tag ? '#59caf8' : '#ffbf32')
  block(0, -21, 1, 10, '#ffeb98')
  const wave = !tag && performance.now() < waveUntil
  block(-9, -21 + swing, 4, 9, '#d88921')
  block(7, wave ? -27 : -21 - swing, 3, 9, '#ffcb46')
  block(-9, -13 + swing, 4, 3, '#e6a16f')
  block(7, wave ? -29 : -13 - swing, 3, 3, '#ffd19b')
  if (rear) {
    block(straight ? -6 : -7, -21, 11, 10, '#244b43')
    block(-5, -20, 9, 5, '#46836d')
    block(-2, -17, 3, 3, '#ffda70')
  }
  block(-7, -34, 15, 13, '#603d31')
  if (!rear) {
    const shift = straight ? -2 : profile ? 3 : 0
    block(-4 + shift, -32, 12 - shift, 11, '#ffce94')
    block(-6 + shift, -29, 3, 4, '#efa86c')
    if (!profile) block(-1 + shift, -29, 2, 3, '#302e2a')
    block(profile ? 6 : 5 + shift, -29, 2, 3, '#302e2a')
    block(profile ? 6 : 2 + shift, -24, 3, 1, '#a75038')
  } else block(-5, -25, 10, 3, '#462c24')
  block(-8, -37, 16, 6, '#175243')
  block(-5, -39, 11, 3, '#267057')
  block(straight ? -9 : -8, -33, straight ? 18 : 19, 3, '#113f36')
  block(1, -37, 3, 3, '#ffda70')
  ctx.restore()
  // At map scale use a locator above the player instead of oversized feet.
  if (grid && !tag) {
    const r = Math.max(5, Math.min(8, scale * 0.55))
    const top = y - Math.max(16, 42 * size + 7)
    polygon(
      [
        [x - r, top - r],
        [x + r, top - r],
        [x, top + 2],
      ],
      '#15463d',
      '#fff9de',
      1.6,
    )
    if (size < 0.35) ellipse(x, y - 4, 3, 3, '#ffa900')
  }
}
function labels() {
  const prominent = [
    'Red Square',
    'Anderson University Center',
    'Mortvedt Library',
    'Morken Center for Learning and Technology',
    'South Residence Hall',
    'East Campus',
    'Tinglestad Residence Hall',
    'West Field',
    'Keck Observatory',
    'Hauge Administration Building',
    'Ingram Hall',
    'Rieke Science Center',
    'Olson Auditorium',
    'Xavier Hall',
    'Foss Field',
  ]
  // Leave room for the models and their labels, including a stacked partner.
  const partyPoints = [player, (companion ??= startCompanion()).point]
    .filter(Boolean)
    .map(screen)
  const list = [
    selected,
    ...prominent.map((n) => places.find((p) => p.name === n)),
    ...mapped,
  ]
  for (const p of new Set(list)) {
    if (p === redSquare && scale >= 2.7) continue
    if (!p?.shape || (p === selected && grid)) continue
    const [x, y] = screen(p.center)
    let top = y - (p.height * 1.45 + 2) * scale - 28
    if (distance(player, p.center) < 12)
      top = Math.min(top, screen(player)[1] - 87)
    const text = p.name
      .replace(' Center for Learning and Technology', '')
      .replace(' Residence Hall', ' Hall')
      .replace(' for the Performing Arts', '')
      .replace('Administration Building', 'Admin')
    ctx.font = '600 12px system-ui'
    const w = ctx.measureText(text).width + 22
    if (
      x < w / 2 + 5 ||
      x > width - w / 2 - 5 ||
      top < 8 ||
      top > height - 82 ||
      (top < 74 && x < 340)
    )
      continue
    if (
      scale > 1 &&
      partyPoints.some(
        ([px, py]) =>
          Math.abs(px - x) < w / 2 + 55 && top < py + 8 && top + 26 > py - 128,
      )
    )
      continue
    if (
      markers.some(
        (m) =>
          Math.abs(x - m.x) < (w + m.w) / 2 + 13 && Math.abs(top - m.top) < 45,
      )
    )
      continue
    if (p !== selected && scale < 0.65 && !prominent.includes(p.name)) continue
    ctx.shadowColor = '#18382736'
    ctx.shadowBlur = 8
    ctx.shadowOffsetY = 3
    ctx.fillStyle = p === selected ? '#164b3c' : '#fffef5'
    ctx.beginPath()
    ctx.roundRect(x - w / 2, top, w, 26, 13)
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = p === selected ? '#fffef5' : '#244839'
    ctx.textAlign = 'center'
    ctx.fillText(text, x, top + 17)
    markers.push({ x, top, w, p })
  }
}
// Cache a margin around the camera. Camera travel inside this rectangle
// only moves the source window. Keep hit testing in the same coordinates.
const landscape = document.createElement('canvas')
let landscapeKey,
  landscapeCenter,
  sourceX = 0,
  sourceY = 0
let sceneDirty = false,
  sceneFrame = 0,
  sceneTime = 0
function drawLandscape() {
  const pad = 128
  const marginX = pad,
    marginY = pad * 0.94
  const revealed = grid
    ? ''
    : mapped
        .filter((p) =>
          p.doors?.some(
            (door) =>
              distance(door.step, player) < 21 && project(door.normal)[1] <= 0,
          ),
        )
        .map((p) => p.id)
  const key = [
    width,
    height,
    ratio,
    scale,
    selected.id,
    sheet?.slug,
    overhead,
    rotation,
    showRoutes,
    ...revealed,
  ].join()
  const dx = landscapeCenter ? (camera[0] - landscapeCenter[0]) * scale : 0
  const dy = landscapeCenter ? (camera[1] - landscapeCenter[1]) * scale : 0
  if (
    landscapeKey !== key ||
    Math.abs(dx) > marginX - 1 ||
    Math.abs(dy) > marginY - 1
  ) {
    const view = ctx
    faces = []
    width += pad * 2
    height += pad * 2
    try {
      const w = Math.ceil(width * ratio),
        h = Math.ceil(height * ratio)
      if (landscape.width !== w) landscape.width = w
      if (landscape.height !== h) landscape.height = h
      ctx = landscape.getContext('2d')
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      if (grid) drawInterior()
      else outside()
    } finally {
      width -= pad * 2
      height -= pad * 2
      ctx = view
    }
    sourceX = marginX
    sourceY = marginY
    landscapeCenter = [...camera]
    landscapeKey = key
    canvas.setAttribute(
      'aria-label',
      grid
        ? selected.name +
            ' · ' +
            (overhead ? 'Top view' : 'Isometric · ' + rotation * 90 + '°') +
            ' · ' +
            Math.round((scale * 100) / 12) +
            '% zoom · Use WASD or arrow keys to move'
        : 'PLU campus · Use Places for keyboard access to destinations.',
    )
  } else {
    sourceX = marginX + dx
    sourceY = marginY + dy
  }
  ctx.drawImage(
    landscape,
    sourceX * ratio,
    sourceY * ratio,
    width * ratio,
    height * ratio,
    0,
    0,
    width,
    height,
  )
}
function hitsLandscape(path, x, y) {
  return ctx.isPointInPath(path, (x + sourceX) * ratio, (y + sourceY) * ratio)
}
function redraw() {
  if (!width || !height || !canvas.width || !canvas.height || !player) return
  if ($('#follow').getAttribute('aria-pressed') !== String(tracking)) {
    $('#follow').setAttribute('aria-pressed', String(tracking))
    $('#follow').title = tracking
      ? 'Following player · C resets zoom'
      : 'Resume follow (C)'
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  markers = []
  drawLandscape()
  drawWallFaces()
  if (route.length)
    line([player, ...route.slice().reverse()].map(screen), '#ffbf42', 3)
  if (!grid) labels()
  drawGates()
  if (!grid) {
    drawStreetFurniture()
    drawLandmarks()
  }
  showDoorChecks()
  for (const peer of session?.peers() || [])
    if (peer.sheet === (sheet?.slug || null) && open(peer.point))
      playerIcon(peer.point, peer.tag)
  playerPose = null
  drawParty()
  if (tour && !grid) drawCompanion()
  sceneDirty = true
}
// Rowan is a local guide. The companion never occupies a collision cell or
// sends a position to other players.
function drawCompanion() {
  const [x, y] = screen(player)
  const hop = reducedMotion.matches ? 0 : Math.abs(Math.sin(stride)) * 3
  ctx.save()
  ctx.translate(x + 27, y - 15 - hop)
  const pixel = (x, y, w, h, color) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  const fur = '#e48232',
    cream = '#fff0bc',
    ink = '#18372e'
  pixel(-8, -9, 16, 13, ink)
  pixel(-6, -8, 12, 11, fur)
  for (const i of [-1, 1]) {
    pixel(i * 6 - 2, -14, 4, 7, ink)
    pixel(i * 6 - 1, -12, 2, 4, fur)
    pixel(i * 3 - 1, -6, 2, 3, ink)
    pixel(i * 4 - 3, -2, 6, 3, cream)
  }
  pixel(-2, -2, 4, 2, ink)
  pixel(-6, 3, 12, 4, ink)
  pixel(-1, 4, 3, 2, '#ffd675')
  ctx.restore()
}
// Drawing paths retain sub-cell edges. Only the smaller grid is used for navigation.
function makeFloor(data) {
  const combine = (contours) => {
    const result = new Path2D()
    for (const points of contours) {
      result.moveTo(...points[0])
      for (const point of points.slice(1)) result.lineTo(...point)
      result.closePath()
    }
    return result
  }
  const runs = []
  grid.forEach((row, y) => {
    for (const match of row.matchAll(/1+/g))
      runs.push([match.index, y, match[0].length])
  })
  floorLayer = {
    data,
    // Floor geometry is fixed until the view rotates. Keep a projected
    // outline and bounds so invisible rooms cost no drawing work.
    outlines: data.walls.map((ring) => {
      const points = ring.map(project)
      return { points, extent: bounds(points) }
    }),
    runs,
    doors: data.doors,
    zones: data.zones,
    nav: indoorNavigation(grid, data.zones),
    base: combine(data.floor),
    walls: combine(data.walls),
    corners: data.floor.flat(),
  }
}
// Lower the part of a foreground wall that would cover the player's boots.
// The collision footprint never changes. Use the drawn faces for picking too.
const wallSurface = document.createElement('canvas')
function drawWallFaces() {
  if (!grid || overhead) return
  // During combat the camera is usually still. Reuse both the wall pixels
  // and the picking geometry, including the cutaway around the player.
  const key = [
    ...camera,
    ...player,
    rotation,
    scale,
    ratio,
    width,
    height,
  ].join()
  if (floorLayer.wallKey !== key) {
    if (wallSurface.width !== canvas.width) wallSurface.width = canvas.width
    if (wallSurface.height !== canvas.height) wallSurface.height = canvas.height
    const view = ctx
    try {
      ctx = wallSurface.getContext('2d')
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      paintWallFaces()
      floorLayer.wallKey = key
    } finally {
      ctx = view
    }
  }
  ctx.drawImage(wallSurface, 0, 0, width, height)
}
function paintWallFaces() {
  const [px, py] = screen(player)
  const heightLimit = Math.min(42, scale * 4)
  const reach = Math.min(24, scale * 1.35)
  const roof = new Path2D()
  const sides = []
  const ox = width / 2 - camera[0] * scale,
    oy = height * 0.47 - camera[1] * scale
  for (const {
    points: ring,
    extent: [[l, r], [t, bottom]],
  } of floorLayer.outlines) {
    if (
      r * scale + ox < 0 ||
      l * scale + ox > width ||
      bottom * scale + oy < 0 ||
      t * scale + oy > height + heightLimit
    )
      continue
    let first = true
    for (let i = 0; i < ring.length; i++) {
      const start = ring[i],
        end = ring[(i + 1) % ring.length]
      const a = [start[0] * scale + ox, start[1] * scale + oy],
        b = [end[0] * scale + ox, end[1] * scale + oy]
      const dx = b[0] - a[0],
        dy = b[1] - a[1]
      const near =
        Math.min(a[0], b[0]) < px + reach + heightLimit * 2 &&
        Math.max(a[0], b[0]) > px - reach - heightLimit * 2 &&
        Math.min(a[1], b[1]) < py + heightLimit * 2 + reach &&
        Math.max(a[1], b[1]) > py - heightLimit
      const count = near
        ? Math.ceil(
            Math.hypot(dx, dy) / Math.max(1, Math.min(scale * 0.6, 6)),
          ) || 1
        : 1
      let previous
      for (let j = 0; j <= count; j++) {
        const x = a[0] + (dx * j) / count,
          y = a[1] + (dy * j) / count
        const across = Math.max(0, Math.abs(x - px) - reach)
        const depth = y - py
        const high = Math.min(
          heightLimit,
          Math.max(
            scale * 0.12,
            across * 0.85,
            -depth * 1.6,
            (depth - scale * 0.68) * 0.72,
          ),
        )
        const top = y - high
        if (first) {
          roof.moveTo(x, top)
          first = false
        } else roof.lineTo(x, top)
        if (
          j &&
          Math.max(x, previous[0]) >= 0 &&
          Math.min(x, previous[0]) <= width &&
          Math.max(y, previous[1]) >= 0 &&
          Math.min(top, previous[2]) <= height
        ) {
          sides.push([previous[0], previous[1], previous[2], x, y, top])
        }
        previous = [x, y, top]
      }
    }
    roof.closePath()
  }
  sides.sort((a, b) => a[1] + a[4] - b[1] - b[4])
  for (const [x, y, t, u, v, s] of sides) {
    if (Math.abs(x - u) < 0.001) continue
    const face = path([
      [x, y],
      [u, v],
      [u, s],
      [x, t],
    ])
    face.closePath()
    ctx.fillStyle = (u - x) * (v - y) > 0 ? '#e1dfc7' : '#99b6a8'
    ctx.fill(face)
    ctx.lineWidth = 0.55
    ctx.strokeStyle = ctx.fillStyle
    ctx.stroke(face)
  }
  ctx.fillStyle = '#234d45'
  ctx.fill(roof, 'evenodd')
  floorLayer.roof = roof
  floorLayer.sides = sides
}
function raisedWallAt(x, y) {
  if (!grid || overhead) return false
  if (ctx.isPointInPath(floorLayer.roof, x * ratio, y * ratio, 'evenodd'))
    return true
  return floorLayer.sides.some(([a, b, t, c, d, s]) => {
    if (a === c || x < Math.min(a, c) || x > Math.max(a, c)) return false
    const f = (x - a) / (c - a)
    return y >= t + (s - t) * f && y <= b + (d - b) * f
  })
}
function drawInterior() {
  const [x, y] = screen([0, 0])
  const { base, walls, doors } = floorLayer
  const rise = overhead ? 0 : Math.min(42, scale * 4)
  const [a, b] = project([1, 0]),
    [c, d] = project([0, 1])
  ctx.save()
  ctx.translate(x, y)
  ctx.transform(a * scale, b * scale, c * scale, d * scale, 0, 0)
  function fill(shape, color, offset = 0) {
    ctx.save()
    if (offset) ctx.translate(...inverse([0, offset / scale]))
    ctx.fillStyle = color
    ctx.fill(shape, 'evenodd')
    ctx.restore()
  }
  // Offset silhouettes keep depth without a blur over the full floor plan.
  fill(base, '#14362d33', rise * 0.35 + 4)
  fill(base, '#526d62', rise * 0.35)
  fill(base, '#fff0c9')
  // The pool is drawn below the deck and excluded from collision-free space.
  for (const ring of floorLayer.data.water || []) {
    ctx.save()
    const pool = path(ring)
    ctx.clip(pool)
    ctx.fillStyle = '#54b9c6'
    ctx.fillRect(0, 0, grid[0].length, grid.length)
    for (let i = 0; i < grid[0].length; i += 3) {
      ctx.fillStyle = i % 6 ? '#ffffff20' : '#27799922'
      ctx.fillRect(i, 0, 1, grid.length)
    }
    for (let u = 199; u < 346; u += 22) {
      ctx.fillStyle = '#225f77'
      ctx.fillRect(u, 100, 1.3, 254)
      for (const v of [100, 353]) ctx.fillRect(u - 4, v, 9, 1.3)
    }
    ctx.restore()
    pool.closePath()
    ctx.lineWidth = 1.2
    ctx.strokeStyle = '#effbfa'
    ctx.stroke(pool)
  }
  ctx.save()
  ctx.clip(base, 'evenodd')
  for (let j = -1; j < grid.length; j += 6) {
    for (let i = -1 - ((j + 1) % 18) * 2; i < grid[0].length; i += 36) {
      const [sx, sy] = screen([i + 18, j + 3])
      if (
        sx < -22 * scale ||
        sx > width + 22 * scale ||
        sy < -22 * scale ||
        sy > height + 22 * scale
      )
        continue
      const tone = Math.abs(Math.floor((i + j * 23) / 6)) % 5
      ctx.fillStyle = ['#efd2a3', '#f2d7ad', '#f8e0bb', '#f6dcb6', '#efd6b2'][
        tone
      ]
      ctx.fillRect(i, j, 35.95, 5.95)
      if (scale > 4) {
        ctx.fillStyle = '#80532c0b'
        ctx.fillRect(i + 2, j + tone + 0.5, 19, 0.12)
      }
    }
  }
  for (const [u, v, right, bottom, axis] of floorLayer.data.stairs || []) {
    ctx.save()
    ctx.translate(u, v)
    if (axis === 'y') ctx.transform(0, 1, 1, 0, 0, 0)
    const length = axis === 'x' ? right - u : bottom - v
    const breadth = axis === 'x' ? bottom - v : right - u
    const tread = length / Math.max(4, Math.round(length / 3))
    for (let k = 0; k < length - 0.01; k += tread) {
      ctx.fillStyle = '#bc966a'
      ctx.fillRect(k, 0, tread, breadth)
      ctx.fillStyle = '#ead3ab'
      ctx.fillRect(k, 0, tread * 0.79, breadth)
    }
    ctx.restore()
  }
  for (const [u, v, right, bottom] of doors) {
    ctx.fillStyle = '#db9b3a'
    ctx.fillRect(u, v, right - u, bottom - v)
    ctx.fillStyle = '#ffda84'
    ctx.fillRect(u + 0.35, v + 0.35, right - u - 0.7, bottom - v - 0.7)
  }
  if (showRoutes) {
    ctx.fillStyle = '#178c7959'
    for (const [u, v, length] of floorLayer.runs)
      ctx.fillRect(u - 0.5, v - 0.5, length, 1)
  }
  ctx.restore()
  fill(walls, '#294840')
  if (!overhead) {
    ctx.save()
    ctx.clip(base, 'evenodd')
    fill(walls, '#5b382344', 3)
    fill(walls, '#715335')
    ctx.restore()
  }
  ctx.restore()
}
function showAll() {
  tracking = false
  if (grid) {
    const projected = floorLayer.corners.map(project)
    const [[left, right], [top, bottom]] = bounds(projected)
    const safeTop = Math.max(86, $('.actions').offsetHeight + 34),
      safeBottom =
        Math.max($('#location').offsetHeight, $('#chat').offsetHeight) + 48
    const available = Math.max(80, height - safeTop - safeBottom)
    scale =
      Math.min((width - 44) / (right - left), available / (bottom - top)) * 0.94
    camera = middle(projected)
    camera[1] -= (safeTop + available / 2 - height * 0.47) / scale
    redraw()
  } else frame(campus.boundary, 0.96)
}
function changeView(turn) {
  const center = player
  if (turn) {
    rotation = (rotation + turn + 4) % 4
    overhead = false
  } else overhead = !overhead
  $('#angle').textContent = overhead ? 'Isometric' : 'Top view'
  camera = project(center)
  makeFloor(floorLayer.data)
  if (!tracking && scale < 3) showAll()
  else redraw()
}
$('#angle').onclick = () => changeView(0)
$('#rotateLeft').onclick = () => changeView(-1)
$('#rotate').onclick = () => changeView(1)
$('#routes').onclick = () => {
  showRoutes = !showRoutes
  $('#routes').setAttribute('aria-pressed', String(showRoutes))
  if (grid) $('#note').textContent = helpText()
  else {
    nearbyGate = undefined
  }
  redraw()
}
$('#areas').onchange = (e) => changeArea(e.target.selectedIndex)
function refreshCard() {
  $('h1').textContent = grid && chapelSheet(selected, sheet)
    ? 'Ness Family Chapel · Floor 3' : selected.name
  $('#status').setAttribute('aria-live', 'polite')
  $('#angle').hidden = !grid
  $('#rotateLeft').hidden = !grid
  $('#rotate').hidden = !grid
  $('#routes').hidden = false
  $('#routes').textContent = grid ? 'Paths' : 'Doors'
  $('#transfer').hidden = true
  $('#areas').hidden = !grid || floorLayer.zones.length < 2
  if (grid) {
    const areas = $('#areas')
    areas.replaceChildren()
    floorLayer.zones.forEach((zone, i) =>
      areas.add(
        new Option('Area ' + (i + 1) + ' / ' + floorLayer.zones.length, i),
      ),
    )
  }
  $('#angle').textContent = overhead ? 'Isometric' : 'Top view'
  $('#overview').textContent = grid ? '⌖　Fit interior' : '⌖　Full campus'
  $('#status').textContent = grid
    ? 'SHEET ' +
      (selected.sheets.indexOf(sheet) + 1) +
      ' OF ' +
      selected.sheets.length +
      (campus.illustrative ? ' · EXAMPLE ROOM' : ' · ESTIMATED WALLS')
    : selected.shape
      ? 'PLU CAMPUS'
      : 'PLAN ONLY · UNLOCATED'
  $('#enter').hidden = false
  $('#enter').textContent = grid
    ? 'Exit'
    : !selected.sheets.length
      ? 'Places'
      : selected.shape
        ? 'Enter'
        : 'Explore'
  $('select').hidden = !grid
  $('#note').textContent = grid && chapelSheet(selected, sheet)
    ? 'Safe zone · Press X to return to campus.' : grid
    ? helpText()
    : selected.sheets.length
      ? selected.sheets.length +
        (campus.illustrative ? ' example room' : ' floor plan') +
        (selected.sheets.length === 1 ? '' : 's') +
        (selected.sheets[0].provisional ? ' · Tentative match' : '')
      : selected.height
        ? 'No matching interior plan'
        : 'Outdoor destination'
}
function visit(place, gate = null) {
  desks = []
  resetParty()
  returnGate = gate
  pendingDoor = null
  nearbyGate = null
  version++
  route = []
  pressed.clear()
  grid = null
  population = populations.get('campus')
  overhead = false
  rotation = 0
  sheet = null
  floorLayer = null
  selected = place
  chat.visit(place)
  player = [...(gate?.door.spawn || place.arrival || redSquare.arrival)]
  tracking = true
  camera = project(player)
  scale = place.doors || place === redSquare ? 5 : 3
  history.replaceState(null, '', '#' + place.id)
  const select = $('select')
  select.replaceChildren()
  place.sheets.forEach((s, i) => {
    const prefix = campus.illustrative
      ? 'Example'
      : place.id === 404537755
        ? s.source === 'names.pdf'
          ? 'Fitness center'
          : 'Gymnasium'
        : 'Plan'
    select.add(new Option(chapelSheet(place, s) ? 'Ness Family Chapel · Floor 3' : prefix + ' · Sheet ' + s.page, i))
  })
  refreshCard()
  redraw()
}
async function enter(index = 0) {
  if (!selected.sheets.length) return
  const token = ++version,
    next = selected.sheets[index]
  try {
    const data = await fetch('plan-sheets/' + next.slug + '.json').then((r) =>
      r.json(),
    )
    if (token !== version) return
    grid = data.grid
    sheet = next
    route = []
    pressed.clear()
    $('select').selectedIndex = index
    player = [...sheet.exit.spawn]
    makeFloor(data)
    resetParty()
    desks =
      index === 0
        ? deskPositions(
            player,
            staff[selected.id] || [],
            open,
            floorLayer.nav.area,
            sheet.exit.step,
          )
        : []
    if (!populations.has(sheet.slug)) {
      populations.set(
        sheet.slug,
        populateFloor(
          grid,
          floorLayer.zones,
          floorLayer.nav.area,
          selected,
          sheet,
          desks,
          sceneRandom(sheet.slug),
        ),
      )
    }
    population = populations.get(sheet.slug)
    refreshCard()
    focusPlayer()
  } catch {
    if (token === version)
      $('#note').textContent = 'Drawing unavailable. Select another sheet.'
  }
}
$('#enter').onclick = toggleEntry
$('select').onchange = (e) => enter(e.target.selectedIndex)
$('#overview').onclick = showAll
$('#follow').onclick = focusPlayer
function focusPlayer() {
  tracking = true
  camera = project(player)
  scale = grid ? 12 : 3
  redraw()
}
function zoom(factor, anchor = [width / 2, height * 0.47]) {
  const before = project(ground(anchor))
  scale = Math.max(0.09, Math.min(grid ? 26 : 9, scale * factor))
  if (tracking) camera = project(player)
  else {
    const after = project(ground(anchor))
    camera = camera.map((v, i) => v + before[i] - after[i])
  }
  redraw()
}
$('#plus').onclick = () => zoom(1.4)
$('#minus').onclick = () => zoom(1 / 1.4)
canvas.onwheel = (e) => {
  e.preventDefault()
  zoom(Math.exp(-e.deltaY * 0.002), [e.offsetX, e.offsetY])
}
let drag
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId)
  drag = { point: [e.offsetX, e.offsetY], start: camera }
}
function monsterAt(x, y) {
  if (encounter?.monster && !encounter.monster.until) {
    const [a, b] = screen(encounter.point)
    if (
      Math.abs(a - x) < 25 &&
      y <= b + 5 &&
      y >= b - (encounter.variant.startsWith('boss-') ? 86 : 48)
    )
      return { m: encounter.monster }
  }
  return monsterHits.findLast(
    (m) => Math.abs(x - m.x) <= m.w && y >= m.y - m.h && y <= m.y + 5,
  )
}
canvas.onpointermove = (e) => {
  if (!drag) {
    const hit = monsterAt(e.offsetX, e.offsetY)
    canvas.style.cursor = hit ? 'pointer' : ''
    return
  }
  const delta = [e.offsetX - drag.point[0], e.offsetY - drag.point[1]]
  if (Math.hypot(...delta) > 4) drag.moved = true
  if (!drag.moved) return
  tracking = false
  route = []
  camera = drag.start.map((v, i) => v - delta[i] / scale)
  redraw()
}
canvas.onpointercancel = () => (drag = null)
canvas.onpointerup = (e) => {
  const click = drag && !drag.moved
  drag = null
  if (!click) return
  const x = e.offsetX,
    y = e.offsetY
  const person = staffHits.find(
    (hit) => Math.abs(hit.x - x) < 22 && y >= hit.y - hit.h && y <= hit.y + 5,
  )
  if (person) return showStaff(person.desk)
  const hit = gateHits.find((item) =>
    item.board
      ? Math.abs(item.center[0] - x) < (item.halfWidth || 42) &&
        Math.abs(item.center[1] - y) < (item.halfHeight || 16)
      : ctx.isPointInPath(item.shape, x * ratio, y * ratio),
  )
  if (hit) return hit.board ? openForum('home') : approach(hit.gate)
  const creature = monsterAt(x, y)
  if (creature && character) {
    if (character.status !== 'manual') {
      guideMessage(
        character.status === 'playing'
          ? 'Turn Auto off to choose a target.'
          : 'Recover to fight again.',
        true,
      )
      return
    }
    if (tour) {
      guideMessage('Stop the walk before attacking.')
      return
    }
    if (creature.m !== encounter?.monster) {
      leaveEncounter()
      chosen = creature.m
    }
    sendCharacter('attack')
    return
  }
  if (grid) $('#transfer').hidden = true
  const marker = markers.find(
    (m) => Math.abs(m.x - x) <= m.w / 2 && y >= m.top && y <= m.top + 26,
  )
  const face = faces
    .slice()
    .reverse()
    .find((f) =>
      [f.roof, f.base, f.hit].some((path) => hitsLandscape(path, x, y)),
    )
  const destination =
    marker?.p ||
    face?.p ||
    mapped.find(
      (p) =>
        !grid &&
        !p.height &&
        ctx.isPointInPath(path(p.shape.map(screen)), x * ratio, y * ratio),
    )
  if (
    !grid &&
    destination &&
    destination.height === 0 &&
    destination === selected
  ) {
    walk(nearest(ground([x, y])) || player)
    return
  }
  if (destination) {
    if (destination.doors)
      approach({ place: destination, door: primaryDoor(destination) })
    else visit(destination)
    return
  }
  const target = ground([x, y])
  if (
    !grid &&
    !paint.isPointInPath(
      path(campus.boundary),
      target[0] + 800.5,
      target[1] + 500.5,
    )
  )
    return
  if (
    grid &&
    (target[0] < 0 ||
      target[0] >= grid[0].length ||
      target[1] < 0 ||
      target[1] >= grid.length)
  )
    return
  if (grid && (!open(target) || raisedWallAt(x, y))) {
    route = []
    $('#transfer').hidden = true
    $('#note').textContent = 'Blocked. Choose clear floor or turn on Paths.'
    return
  }
  const end = grid ? target.map(Math.round) : nearest(target)
  if (end) walk(end)
}
// Label each connected region once per drawing. Every region has a safe entry.
// A blocked click cannot silently transfer the player to another region.
function indoorNavigation(rows, zones) {
  const w = rows[0].length,
    h = rows.length
  const region = new Int32Array(w * h).fill(-1),
    queue = new Int32Array(w * h)
  const index = ([x, y]) => Math.round(y) * w + Math.round(x)
  const point = (i) => [i % w, Math.floor(i / w)]
  const edges = [1, -1, w, -w]
  const parent = new Int32Array(w * h)
  const valid = (i, next) =>
    next >= 0 && next < w * h && Math.abs((i % w) - (next % w)) <= 1
  for (const [number, zone] of zones.entries()) {
    const start = index(zone.spawn)
    region[start] = number
    let count = 1
    queue[0] = start
    for (let j = 0; j < count; j++) {
      const i = queue[j]
      for (const step of edges) {
        const next = i + step
        if (
          valid(i, next) &&
          region[next] < 0 &&
          rows[Math.floor(next / w)][next % w] === '1'
        ) {
          region[next] = number
          queue[count++] = next
        }
      }
    }
  }
  function plan(from, to) {
    const start = index(from),
      goal = index(to)
    if (region[start] < 0 || region[start] !== region[goal]) return null
    parent.fill(-1)
    parent[start] = start
    queue[0] = start
    let count = 1
    for (let j = 0; j < count; j++) {
      const i = queue[j]
      if (i === goal) {
        const steps = []
        for (let n = goal; n !== start; n = parent[n]) steps.push(point(n))
        steps.push(point(start))
        return steps
      }
      for (const step of edges) {
        const next = i + step
        if (
          valid(i, next) &&
          region[next] === region[start] &&
          parent[next] < 0
        ) {
          parent[next] = i
          queue[count++] = next
        }
      }
    }
    return null
  }
  return { plan, area: (p) => region[index(p)] }
}
function changeArea(number) {
  const zone = floorLayer.zones[number]
  if (!zone) return
  route = []
  pressed.clear()
  resetParty()
  player = [...(number === 0 ? sheet.exit.spawn : zone.spawn)]
  $('#areas').selectedIndex = number
  $('#transfer').hidden = true
  $('#note').textContent = helpText()
  focusPlayer()
}
function helpText() {
  return (
    (sheet?.provisional ? 'Tentative match · ' : '') +
    (showRoutes
      ? 'Green shows walkable ground.'
      : 'Gold marks estimated game passages.')
  )
}
function walk(end) {
  route = []
  if (grid) {
    const next = floorLayer.nav.plan(player, end)
    if (next) {
      $('#transfer').hidden = true
      $('#note').textContent = helpText()
      route = next
    } else {
      const number = floorLayer.nav.area(end)
      if (number >= 0) {
        $('#note').textContent = 'No walking route to this area.'
        const action = $('#transfer')
        action.hidden = false
        action.textContent = 'Switch to area ' + (number + 1)
        action.onclick = () => changeArea(number)
      }
    }
    return
  }
  walkOutside(end)
}
// Reusable outdoor search. One metre per step, the same mask as manual walking.
// Never cut diagonally through a blocked corner.
const outdoorParents = new Int32Array(1600 * 1200)
const outdoorQueue = new Int32Array(outdoorParents.length)
// One flood from Red Square checks each entrance and every sign against
// the exact raster used for movement, including its anti-aliased edges.
function auditAccess() {
  const start = redSquare.arrival
  const cellAt = ([x, y]) => (y + 500) * 1600 + x + 800
  const seen = new Uint8Array(outdoorQueue.length)
  let tail = 1
  outdoorQueue[0] = cellAt(start)
  seen[outdoorQueue[0]] = 1
  for (let i = 0; i < tail; i++) {
    const cell = outdoorQueue[i]
    for (const n of [cell - 1, cell + 1, cell - 1600, cell + 1600]) {
      if (
        !seen[n] &&
        outdoors[n * 4 + 3] > 180 &&
        Math.abs((n % 1600) - (cell % 1600)) <= 1
      ) {
        seen[n] = 1
        outdoorQueue[tail++] = n
      }
    }
  }
  const reachable = (p) => !!seen[cellAt(p)]
  // In this projection raising a roof moves both world axes equally.
  // Mask its entire silhouette so occupants behind it never appear on top.
  paint.save()
  paint.clearRect(-801, -501, 1602, 1202)
  paint.lineWidth = 6
  function exclude(outline) {
    const shape = path(outline)
    paint.fill(shape)
    paint.stroke(shape)
  }
  for (const place of mapped) {
    if (!place.height) continue
    const base = place.shape
    const roof = base.map((p) => p.map((v) => v - place.height * 1.45))
    exclude(base)
    exclude(roof)
    for (let i = 1; i < base.length; i++)
      exclude([base[i - 1], base[i], roof[i], roof[i - 1], base[i - 1]])
  }
  paint.restore()
  const hidden = paint.getImageData(0, 0, 1600, 1200).data
  populations.set(
    'campus',
    populate({
      random: sceneRandom('campus'),
      bounds: [-800, -500, 800, 700],
      area: (p) => (openOutside(p) && reachable(p) ? 0 : -1),
      clear: (p) => !hidden[cellAt(p) * 4 + 3],
      starts: mapped.map((p) => p.arrival),
      reserved: [
        ...entrances.flatMap(({ door }) => [
          [door.step, 9],
          [door.spawn, 8],
        ]),
        ...trees.map((t) => [t.center, 6]),
        ...landmarks.map((l) => [l.center, 14]),
      ],
    }),
  )
  const doors = entrances.filter(
    ({ door }) => reachable(door.step) && reachable(door.spawn),
  )
  const signs = landmarks.filter(
    (s) => s.approach && reachable(s.approach) && !reachable(s.center),
  )
  const total =
    doors.length +
    '/' +
    entrances.length +
    ' doors · ' +
    signs.length +
    '/' +
    1 +
    ' forum kiosk reachable'
  $('#accessReport').textContent = total
  if (doors.length !== entrances.length || signs.length !== 1)
    console.warn(
      total,
      entrances
        .filter((d) => !doors.includes(d))
        .map((d) => d.place.name + ' ' + d.door.step.join(','))
        .join(' / '),
    )
}
const routeCost = new Int32Array(outdoorParents.length)
// A* prefers mapped walkways. Grass remains available for the final approach.
// Store search costs independently of physical distance and camera zoom.
function planOutside(from, end) {
  const index = ([x, y]) => (Math.round(y) + 500) * 1600 + Math.round(x) + 800
  if (!openOutside(from) || !openOutside(end)) return []
  const start = index(from),
    goal = index(end)
  const gx = goal % 1600,
    gy = Math.floor(goal / 1600)
  outdoorParents.fill(-1)
  outdoorParents[start] = start
  routeCost[start] = 0
  const heap = []
  function enqueue(cell, cost) {
    const dx = Math.abs((cell % 1600) - gx),
      dy = Math.abs(Math.floor(cell / 1600) - gy)
    const item = {
      cell,
      cost,
      priority: cost + 10 * Math.max(dx, dy) + 4 * Math.min(dx, dy),
    }
    let i = heap.length
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (heap[parent].priority <= item.priority) break
      heap[i] = heap[parent]
      i = parent
    }
    heap[i] = item
  }
  function take() {
    const first = heap[0],
      last = heap.pop()
    if (heap.length) {
      let i = 0
      while (2 * i + 1 < heap.length) {
        let child = 2 * i + 1
        if (
          child + 1 < heap.length &&
          heap[child + 1].priority < heap[child].priority
        )
          child++
        if (heap[child].priority >= last.priority) break
        heap[i] = heap[child]
        i = child
      }
      heap[i] = last
    }
    return first
  }
  enqueue(start, 0)
  const clear = (i) => outdoors[i * 4 + 3] > 180
  while (heap.length) {
    const { cell, cost } = take()
    if (cost !== routeCost[cell]) continue
    if (cell === goal) {
      const path = []
      for (let q = cell; ; q = outdoorParents[q]) {
        path.push([(q % 1600) - 800, Math.floor(q / 1600) - 500])
        if (q === start) return path
      }
    }
    for (const offset of [-1, 1, 1600, -1600, 1599, 1601, -1599, -1601]) {
      const next = cell + offset
      if (!clear(next) || Math.abs((cell % 1600) - (next % 1600)) > 1) continue
      const diagonal = Math.abs(offset) !== 1 && Math.abs(offset) !== 1600
      if (diagonal) {
        const horizontal = (next % 1600) - (cell % 1600)
        if (!clear(cell + horizontal) || !clear(next - horizontal)) continue
      }
      const total = cost + (diagonal ? 14 : 10) * (walkways[next] ? 1 : 3)
      if (outdoorParents[next] !== -1 && routeCost[next] <= total) continue
      outdoorParents[next] = cell
      routeCost[next] = total
      enqueue(next, total)
    }
  }
  return []
}
function walkOutside(end) {
  route = planOutside(player, end)
  if (route.length) return
  $('#note').textContent = 'No walking route. Choose Travel on the map.'
}
// Pointer actions return Enter to chat. Keyboard users keep native button focus.
document.addEventListener('click', (e) => {
  if (e.detail && e.target.closest('button') === document.activeElement)
    document.activeElement.blur()
})
onkeydown = (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return
  if (e.target.matches('input,textarea,[contenteditable]')) return
  const key = e.key.toLowerCase()
  if (
    key === 'h' &&
    !e.repeat &&
    !$('dialog[open]') &&
    !e.target.matches('select')
  ) {
    showHitboxes = !showHitboxes
    redraw()
    return
  }
  const dialog = $('dialog[open]')
  if (dialog) {
    if (
      !e.repeat &&
      ((dialog.id === 'campusMap' && key === 'm') ||
        (dialog.id === 'shortcuts' && key === '?')) &&
      !e.target.matches('select')
    )
      dialog.close()
    return
  }
  if (
    !e.repeat &&
    /^[123]$/.test(key) &&
    !e.target.matches('select') &&
    character?.inRange
  ) {
    skillButtons[Number(key) - 1].click()
    return
  }
  if (
    e.target.matches('select') &&
    (key.startsWith('arrow') || key === 'enter' || key === ' ' || ['q','e','r','x'].includes(key))
  )
    return
  if (
    (e.key === 'Enter' && !e.target.matches('button,select,a')) ||
    e.key === '/'
  ) {
    e.preventDefault()
    chat.focus(e.key)
    return
  }
  if (key === 'shift') {
    running = true
    return
  }
  if (key === ' ' || key === 'f') {
    if (
      e.target.matches('select') ||
      (key === ' ' && e.target.closest('button,a'))
    )
      return
    e.preventDefault()
    if (!e.repeat) perform(key === ' ' ? 'jump' : 'attack')
    return
  }
  const action = {
    m: 'mapButton',
    '?': 'controls',
    c: 'follow',
    b: 'forum',
    x: 'enter',
    '+': 'plus',
    '=': 'plus',
    '-': 'minus',
    p: 'routes',
    g: 'askRowan',
    ...(grid ? { q: 'rotateLeft', e: 'rotate', r: 'rotate', t: 'angle' } : {}),
  }[key]
  if (action) {
    e.preventDefault()
    if (!e.repeat) document.getElementById(action).click()
    return
  }
  if (
    [
      'w',
      'a',
      's',
      'd',
      'arrowup',
      'arrowdown',
      'arrowleft',
      'arrowright',
    ].includes(key)
  ) {
    e.preventDefault()
    pressed.add(key)
    route = []
  }
}
onkeyup = (e) => {
  if (e.key === 'Shift') running = e.shiftKey
  pressed.delete(e.key.toLowerCase())
}
// Touch and keyboard share collision handling. Each finger owns its direction.
const pad = $('#walkPad')
const togglePad = $('#padToggle')
const fingers = new Map()
function releaseFinger(event) {
  const key = fingers.get(event.pointerId)
  fingers.delete(event.pointerId)
  if (![...fingers.values()].includes(key)) pressed.delete('touch-' + key)
}
function clearInput() {
  running = false
  fingers.clear()
  pressed.clear()
}
togglePad.onclick = () => {
  clearInput()
  pad.hidden = !pad.hidden
  togglePad.setAttribute('aria-pressed', String(!pad.hidden))
}
for (const button of pad.querySelectorAll('button')) {
  button.onpointerdown = (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    button.setPointerCapture(event.pointerId)
    stopGuide()
    route = []
    pendingDoor = null
    fingers.set(event.pointerId, button.dataset.key)
    pressed.add('touch-' + button.dataset.key)
  }
  button.onlostpointercapture =
    button.onpointercancel =
    button.onpointerup =
      releaseFinger
}
onblur = clearInput
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearInput()
})
let lastPatrol = 0
let previousTime = 0
function animate(time) {
  requestAnimationFrame(animate)
  if (!document.hidden) {
    advanceCampus(time)
    sendLatestFrame()
  }
}
function advanceCampus(time) {
  const dt = Math.max(0, Math.min((time - previousTime) / 1000, 0.08))
  previousTime = time
  if (
    $('dialog[open]:not(#characterPanel)') ||
    (characterPanel.open && !tour && !encounter)
  )
    return
  if (character?.status === 'down') {
    if (time - lastPatrol > 80) {lastPatrol = time; redraw()}
    return
  }
  advancePursuit(dt,time)
  const patrolDue = time - lastPatrol > (reducedMotion.matches ? 500 : 12)
  if (patrolDue) lastPatrol = time
  const acting = advanceActions(dt)
  if (
    !stride &&
    !route.length &&
    !$('dialog[open]') &&
    !reducedMotion.matches &&
    time - lastIdle > 520
  ) {
    idleFrame = (idleFrame + 1) % 4
    lastIdle = time
    redraw()
  }
  if (tour) advanceGuide(dt)
  if (!pressed.size && !route.length) {
    const following = updateCompanion(dt)
    if (stride || following || acting || patrolDue) {
      stride = 0
      redraw()
    }
    return
  }
  const speed = dt * (grid ? 25 : 23) * (running ? 1.6 : 1)
  const held = (key, arrow) =>
    Number(
      pressed.has(key) ||
        pressed.has('touch-' + key) ||
        pressed.has('arrow' + arrow),
    )
  const dx = held('d', 'right') - held('a', 'left'),
    dy = held('s', 'down') - held('w', 'up')
  const before = [...player]
  if (dx || dy) {
    const delta = overhead ? [dx, dy] : rotate([dx + dy, dy - dx], 4 - rotation)
    const pieces = Math.ceil(speed / 0.32) || 1
    if (grid && !stride && !pendingDoor) {
      $('#transfer').hidden = true
      $('#note').textContent = helpText()
    }
    for (let n = 0; n < pieces; n++)
      for (const i of [0, 1]) {
        const p = [...player]
        p[i] += (delta[i] * speed) / Math.hypot(...delta) / pieces
        if (open(p)) {
          player = p
          recordStep(player)
        }
      }
  } else {
    let remaining = speed
    while (route.length && remaining > 0) {
      const next = route.at(-1),
        d = distance(player, next)
      const proposed =
        d <= remaining
          ? next
          : player.map((v, i) => v + ((next[i] - v) * remaining) / d)
      if (!open(proposed)) {
        route = []
        break
      }
      player = proposed
      recordStep(player)
      if (d <= remaining) route.pop()
      remaining -= d
    }
  }
  if (pendingDoor && pendingDoor.route !== route) pendingDoor = null
  if (
    pendingDoor &&
    !route.length &&
    distance(player, pendingDoor.gate.door.step) < 0.1
  ) {
    crossDoor(pendingDoor.gate)
    return
  }
  if (inReach() && !encounter.arrived) {
    encounter.arrived = true
    sendCharacter('arrive')
  }
  const travel = distance(before, player)
  if (!tour && !encounter) walked += travel
  const following = updateCompanion(dt)
  if (travel < 0.00001) {
    if (stride || following || acting || patrolDue) {
      stride = 0
      redraw()
    }
    return
  }
  stride += travel * 0.57
  const [oldX, oldY] = project(before),
    [newX, newY] = project(player)
  const vx = newX - oldX,
    vy = newY - oldY
  if (Math.abs(vx) >= 0.0001) facing = Math.sign(vx)
  if (inReach())
    facing = screen(encounter.point)[0] >= screen(player)[0] ? 1 : -1
  heading = Math.round((Math.atan2(vy, Math.abs(vx)) * 4) / Math.PI)
  // Manual inspection lasts until the next successful step. Keyboard and
  // click routes share this update, including after camera rotation.
  if (!drag?.moved) {
    if (!tracking && scale < (grid ? 3 : 0.9)) scale = grid ? 12 : 3
    tracking = true
    camera = project(player)
  }
  redraw()
}
const filters = [...document.querySelectorAll('#filters button')]
function search() {
  const query = $('#places input').value.toLowerCase().trim()
  const matches = places.filter(
    (p) =>
      (p.name.toLowerCase().includes(query) || (p.id === chapelBuilding && 'ness family chapel church eastvold'.includes(query))) &&
      (!filters[1].classList.contains('active') || p.sheets.length) &&
      (!filters[2].classList.contains('active') || !p.shape),
  )
  $('#results').replaceChildren()
  for (const p of matches) {
    const button = document.createElement('button'),
      detail = document.createElement('span')
    button.textContent = p.id === chapelBuilding ? p.name + ' · Ness Family Chapel' : p.name
    detail.textContent = p.sheets.length
      ? (p.shape ? '' : 'Plan only · ') +
        p.sheets.length +
        ' sheet' +
        (p.sheets.length === 1 ? '' : 's')
      : p.height
        ? 'Exterior'
        : 'Outdoors'
    button.append(detail)
    button.onclick = () => {
      $('#places').close()
      visit(p)
      if (p.id === chapelBuilding && /chapel|church|ness family/.test(query)) enter(chapelIndex)
      else if (!p.shape) enter()
    }
    $('#results').append(button)
  }
  if (!matches.length)
    $('#results').textContent = 'No matches. Try a shorter name.'
}
filters.forEach(
  (button) =>
    (button.onclick = () => {
      filters.forEach((f) => f.classList.toggle('active', f === button))
      search()
    }),
)
$('#places input').oninput = search
$('#directory').onclick = () => {
  pressed.clear()
  $('#places input').value = ''
  filters[0].click()
  $('#places').showModal()
  $('#places input').focus()
}
document.querySelectorAll('dialog').forEach((dialog) => {
  dialog.querySelector('.heading button:last-child').onclick = () =>
    dialog.close()
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close()
  }
})
const forumRoot =
  location.port === '4182' ? '/forum/' : 'http://127.0.0.1:4180/'
function openForum(board, thread) {
  pressed.clear()
  if (!reducedMotion.matches) {
    waveUntil = performance.now() + 400
    redraw()
  }
  const address = String(board) + (thread ? '/' + thread : '')
  const url = forumRoot + '#' + address
  $('#discussion h2').textContent = 'Campus forum'
  $('#separate').href = url
  const frame = document.createElement('iframe')
  frame.title = 'Location discussion'
  frame.src = url
  $('#discussion iframe').replaceWith(frame)
  $('#discussion').showModal()
}
$('#forum').onclick = () => openForum('home')
const characterPanel = $('#characterPanel')
$('#team').onclick = () => {
  clearInput()
  const panel = document.createElement('iframe')
  panel.title = 'Shared character and phone controls'
  panel.src = '/manager.html'
  characterPanel.append(panel)
  characterPanel.showModal()
}
characterPanel.onclose = () => characterPanel.querySelector('iframe')?.remove()
addEventListener('message', (e) => {
  if (
    e.origin === location.origin &&
    e.source === characterPanel.querySelector('iframe')?.contentWindow &&
    e.data === 'back-to-campus'
  )
    characterPanel.close()
})
function showStaff(desk) {
  clearInput()
  const panel = $('#staffPanel'),
    list = $('#staffList')
  $('#staffTitle').textContent = desk ? desk.role : 'Campus staff'
  panel.querySelector('p').textContent = desk
    ? selected.name + ' · Fictional dialogue'
    : 'Game roles and fictional desks. Choose a building to visit its lobby.'
  list.replaceChildren()
  function action(label, run) {
    const button = document.createElement('button')
    button.textContent = label
    button.onclick = () => {
      panel.close()
      run()
    }
    list.append(button)
  }
  if (desk) {
    const line = document.createElement('p')
    line.textContent = desk.line
    list.append(line)
    action('Open building forum', () => openForum(selected.id))
  } else {
    for (const d of desks)
      action(desks.indexOf(d) + 1 + ' · Talk · ' + d.role, () => showStaff(d))
    for (const [id, roles] of Object.entries(staff)) {
      const place = places.find((p) => p.id === Number(id))
      if (!place?.sheets.length) continue
      action(
        place.name +
          ' · ' +
          roles[0][0] +
          (roles.length > 1 ? ' + ' + (roles.length - 1) : ''),
        () => {
          stopGuide()
          visit(place)
          enter()
        },
      )
    }
  }
  panel.showModal()
}
$('#staff').onclick = () => showStaff()
const chat = setupChat(openForum, () => {
  stopGuide()
  pressed.clear()
  route = []
})
// Only the embedded local board may request travel, and only to a known place.
addEventListener('message', (event) => {
  if (
    event.origin !==
      (location.port === '4182' ? location.origin : 'http://127.0.0.1:4180') ||
    event.source !== $('#discussion iframe').contentWindow ||
    !$('#discussion').open
  )
    return
  if (event.data?.type === 'board-location') {
    const { section, topic, boardName } = event.data
    // The trusted forum frame owns the non-campus board catalog.
    const forumBoard = typeof section === 'string' && /^-[1-9]\d{0,8}$/.test(section) &&
      typeof boardName === 'string' && boardName.length > 0 && boardName.length <= 100
    if (
      !['home', 'popular', 'saved', 'profile', 'school', 'games'].includes(section) &&
      !forumBoard &&
      !places.some((p) => String(p.id) === section)
    )
      return
    const suffix = Number.isSafeInteger(topic) && topic > 0 ? '/' + topic : ''
    const community = places.find((p) => String(p.id) === section)
    $('#discussion h2').textContent =
      community?.name ||
      (forumBoard && boardName) ||
      { home: 'Campus forum', saved: 'Saved posts', popular: 'Popular posts', profile: 'My profile', school: 'School', games: 'Games' }[
        section
      ] || 'Community'
    $('#separate').href = forumRoot + '#' + section + suffix
    return
  }
  if (event.data?.type !== 'visit-place') return
  const place = places.find((p) => p.id === event.data.place)
  if (!place) return
  $('#discussion').close()
  stopGuide()
  if (
    place === selected &&
    (grid || (place.arrival && distance(player, place.arrival) < 8))
  )
    return
  visit(place)
  if (!place.shape) enter()
})
$('#discussion').onclose = () => {
  waveUntil = 0
  redraw()
  chat.refresh()
  document.activeElement.blur()
}
// The wall, threshold, arrival and forum use one shared doorway record.
const gates = mapped.filter((place) => place.doors?.length)
const entrances = gates.flatMap((place) =>
  place.doors.map((door) => ({ place, door })),
)
for (const place of gates) {
  for (const door of place.doors) {
    // At a concave corner, move the interaction point toward the arrival
    // by one cell if the rounded threshold is inside the wall margin.
    if (!open(door.step)) {
      const candidate = door.step.map(
        (v, i) => v + Math.sign(door.spawn[i] - v),
      )
      if (open(candidate)) door.step = candidate
    }
  }
  const usable = place.doors.filter((d) => open(d.spawn) && open(d.step))
  const mappedDoors = usable.filter((d) => d.recorded)
  const preferred =
    mappedDoors.find((d) => project(d.normal)[1] > 0) ||
    mappedDoors[0] ||
    usable[0]
  primaryDoors.set(place, preferred || place.doors[0])
}
for (const place of mapped)
  place.arrival = primaryDoor(place)?.spawn || nearest(place.center)
prepareLandmarks()
const forumSign = landmarks[0]
auditAccess()
let gateHits = [],
  nearbyGate,
  returnGate,
  pendingDoor
function approach(gate) {
  const { door, place } = gate
  if (grid && floorLayer.nav.area(player) !== 0) {
    $('#note').textContent =
      'Detached area · Switch to area 1 to reach the exit.'
    $('#transfer').hidden = false
    $('#transfer').textContent = 'Return to lobby'
    $('#transfer').onclick = () => changeArea(0)
    return
  }
  if (distance(player, door.step) < 1.25) return crossDoor(gate)
  walk(door.step)
  if (route.length) {
    pendingDoor = { gate, route }
    $('#note').textContent = grid
      ? 'Walking to the exit…'
      : 'Walking to ' + place.name + '…'
  } else $('#note').textContent = 'No nearby route. Use the map to travel.'
}
function crossDoor(gate) {
  pressed.clear()
  route = []
  pendingDoor = null
  if (grid) {
    const outside = selected.shape ? selected : redSquare
    visit(outside, returnGate?.place === outside ? returnGate : null)
  } else {
    if (selected !== gate.place) visit(gate.place, gate)
    returnGate = gate
    enter()
  }
}
function toggleEntry() {
  if (grid) return approach({ place: selected, door: sheet.exit })
  if (nearbyGate) return approach(nearbyGate)
  if (selected.doors)
    return approach({
      place: selected,
      door: returnGate?.door || primaryDoor(selected),
    })
  if (!selected.shape) return enter()
  $('#directory').click()
}
function drawGates() {
  gateHits = []
  let closest = null
  let reach = 8
  for (const gate of grid
    ? [{ place: selected, door: sheet.exit }]
    : entrances) {
    const { place, door } = gate
    const d = distance(player, door.step)
    if (!grid && d < reach) {
      closest = gate
      reach = d
    }
    const [x, y] = screen(door.wall)
    if (
      x < -120 ||
      x > width + 120 ||
      y < -30 ||
      y > height + 160 ||
      scale < (grid ? 2 : 1)
    )
      continue
    const [nx, ny] = door.normal
    const view = project(door.normal)
    const back = view[1] <= 0 || Math.abs(view[0]) < 0.35
    if (
      !grid &&
      d > 10 &&
      (back ||
        faces.some((face) => face.p !== place && hitsLandscape(face.hit, x, y)))
    )
      continue
    // Draw in the same world axes as the wall so scaling and rotation preserve contact.
    const at = (u, v, h = 0) => {
      const q = screen([
        door.wall[0] + ny * u + nx * v,
        door.wall[1] - nx * u + ny * v,
      ])
      q[1] -= h * scale
      return q
    }
    const mat = (a, b, c, f, color) =>
      polygon([at(a, b), at(c, b), at(c, f), at(a, f)], color)
    const w = grid ? 2.6 : 2.35
    mat(-w - 0.4, 0, w + 0.4, grid ? 3.3 : 4, '#5a4532')
    mat(-w - 0.2, 0.1, w + 0.2, grid ? 3.1 : 3.8, '#ffda79')
    mat(-w, 0.28, w, grid ? 2.9 : 3.6, '#285a51')
    for (const offset of [1, 1.75])
      line(
        [at(-0.8, offset + 0.5), at(0, offset), at(0.8, offset + 0.5)],
        '#ffda79',
        Math.max(1, 0.23 * scale),
      )
    const clickable = [at(-w, 0), at(w, 0), at(w, 3.5), at(-w, 3.5)]
    if (!overhead && (!back || (!grid && d < 10))) {
      const panel = (a, b, c, f, color, depth = 0) =>
        polygon(
          [at(a, depth, b), at(c, depth, b), at(c, depth, f), at(a, depth, f)],
          color,
        )
      const high = grid ? 4.1 : 5.25
      panel(-w, 0, w, high, '#ffdfa0')
      panel(-w + 0.24, 0, w - 0.24, high - 0.24, '#132d30')
      for (const side of [-1, 1]) {
        panel(side * 0.13, 0.2, side * (w - 0.46), high - 0.52, '#28605b')
        panel(side * 0.3, 1.55, side * (w - 0.62), high - 0.8, '#a5d5cc')
        panel(side * 0.23, 1.05, side * 0.43, 2, '#ffe6a5')
      }
      polygon(
        [
          at(-w - 0.38, 0, high),
          at(w + 0.38, 0, high),
          at(w + 0.38, 1, high),
          at(-w - 0.38, 1, high),
        ],
        '#255950',
      )
      panel(-w - 0.38, high - 0.36, w + 0.38, high, '#132e31', 1)
      gateHits.push({
        gate,
        shape: path([at(-w, 0), at(w, 0), at(w, 0, high), at(-w, 0, high)]),
      })
    }
    gateHits.push({ gate, shape: path(clickable) })
  }
  if (
    !grid &&
    (nearbyGate !== closest || $('#enter').textContent === 'Enter')
  ) {
    $('#enter').textContent = closest
      ? 'X · Enter'
      : selected.doors
        ? 'Go to door'
        : 'Places'
    if (closest)
      $('#note').textContent =
        (closest.door.recorded ? 'Mapped' : 'Estimated') +
        ' door · ' +
        closest.place.name
    else if (selected.doors)
      $('#note').textContent = 'Click a door or press X to approach.'
    if ((nearbyGate?.place || selected) !== (closest?.place || selected))
      chat.visit(closest?.place || selected)
  }
  nearbyGate = closest
  $('#doorKey').hidden = !!grid || !showRoutes
}
const mapDialog = $('#campusMap'),
  terrain = $('#terrain'),
  destination = $('#destination')
const svg = (tag, attributes) => {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [key, value] of Object.entries(attributes))
    element.setAttribute(key, value)
  terrain.append(element)
  return element
}
// Render only the generated geometry. A map preview never changes the live camera.
const [[west, east], [north, south]] = bounds(campus.boundary)
terrain.setAttribute(
  'viewBox',
  [west - 40, north - 40, east - west + 80, south - north + 80].join(' '),
)
svg('polygon', { points: campus.boundary.join(' '), fill: '#97b982' })
for (const green of campus.green)
  svg('polygon', { points: green.join(' '), fill: '#76a476' })
for (const ring of detail.parking)
  svg('polygon', { points: ring.join(' '), fill: '#b4bec6' })
for (const ring of detail.structures)
  svg('polygon', { points: ring.join(' '), fill: '#78877f' })
for (const ring of detail.water)
  svg('polygon', { points: ring.join(' '), fill: '#2876a2' })
for (const [foot, points] of campus.paths)
  svg('polyline', {
    points: points.join(' '),
    fill: 'none',
    class: foot ? 'footpath' : 'road',
    stroke: foot ? '#ede8cb' : '#b9c2b6',
    'stroke-width': foot ? 3 : 7,
  })
for (const line of detail.steps)
  svg('polyline', {
    points: line.join(' '),
    stroke: '#864825',
    'stroke-width': 4,
    'stroke-dasharray': '1 1',
    fill: 'none',
  })
for (const [cx, cy] of detail.fountains)
  svg('circle', { cx, cy, r: 5, fill: '#1477b3' })
const footprints = new Map()
const entrancePicker = $('#entrancePicker')
function preview(place, door = primaryDoor(place)) {
  entrancePicker.replaceChildren()
  entrancePicker.hidden = !(place.doors?.length > 1)
  for (const [i, item] of (place.doors || []).entries()) {
    const [x, y] = item.normal
    const side =
      Math.abs(x) > Math.abs(y)
        ? x > 0
          ? 'East'
          : 'West'
        : y > 0
          ? 'South'
          : 'North'
    entrancePicker.add(
      new Option(
        i + 1 + ' · ' + side + ' · ' + (item.recorded ? 'Mapped' : 'Estimated'),
        i,
        false,
        item === door,
      ),
    )
  }
  destination.value = place.id
  const sourceLink = $('#mapSource')
  sourceLink.href = 'https://www.openstreetmap.org/way/' + place.osmWay
  sourceLink.title = 'Check ' + place.name + ' on OpenStreetMap'
  sourceLink.textContent = 'View on OSM ↗'
  for (const [p, shape] of footprints)
    shape.classList.toggle('chosen', p === place)
  const isHere =
    place === selected &&
    (grid
      ? (returnGate?.door || primaryDoor(selected)) === door
      : distance(player, door?.spawn || place.arrival) < 6)
  $('#mapStatus').textContent = isHere
    ? 'Current location'
    : place.sheets.length
      ? 'Travel to entrance'
      : 'Outdoor destination'
  $('#travel').textContent = isHere ? 'Return' : 'Travel'
  if (mapDialog.open) redrawLayer()
}
for (const place of mapped) {
  destination.add(new Option(place.name, place.id))
  const shape = svg('polygon', {
    points: place.shape.join(' '),
    fill: place.height ? '#234c46' : '#537d54',
    stroke: '#ffffed',
    'stroke-width': 2,
  })
  const title = document.createElementNS(terrain.namespaceURI, 'title')
  title.textContent = place.name
  shape.append(title)
  shape.onclick = () => preview(place)
  footprints.set(place, shape)
}
for (const { place, door } of entrances) {
  const [x, y] = door.wall
  const marker = svg('path', {
    d: 'M' + x + ' ' + (y - 9) + 'l9 9 -9 9 -9 -9Z',
    fill: door.recorded ? '#ffcf64' : '#fffbe8',
    stroke: '#543f24',
    'stroke-width': 2,
    'aria-hidden': 'true',
  })
  marker.classList.add('mapDoor')
  marker.onclick = () => preview(place, door)
}
// Keep landmark captions away from the small selectable footprints.
for (const [name, caption, dx, dy] of [
  ['East Campus', 'East Campus', -31, -39],
  ['Anderson University Center', 'AUC', 87, 8],
  ['Mortvedt Library', 'Library', 100, 7],
  ['Morken Center for Learning and Technology', 'Morken', -107, -9],
  ['Red Square', 'Red Square', -14, 33],
  ['West Field', 'West Field', 8, 7],
  ['South Residence Hall', 'South Hall', 0, 48],
  ['Ingram Hall', 'Ingram', -83, -39],
  ['Swimming Pool', 'Pool', 0, 52],
]) {
  const place = mapped.find((p) => p.name === name)
  if (!place) continue
  const [x, y] = place.center
  const label = svg('text', { x: x + dx, y: y + dy, 'text-anchor': 'middle' })
  label.textContent = caption
  label.onclick = () => {
    if (mode !== 'bike' && mode !== 'bus') preview(place)
  }
}
const here = svg('circle', {
  r: 13,
  fill: '#1a68bc',
  stroke: 'white',
  'stroke-width': 5,
  'pointer-events': 'none',
})
// Atlas state is independent of the player's camera, route and saved position.
const mobility = campus.mobility
const modes = {
  campus: [
    '◆ Mapped door   ◇ Estimated door',
    'Select a building or choose a destination below.',
  ],
  walk: ['Gold · Game route   Blue · Footpaths', ''],
  bike: [
    'Purple · Mapped bike lanes',
    'Lane segments near 121st St S and Pacific Ave S. Reference only.',
  ],
  bus: [
    'Red · Bus segments   ● All stops',
    'Local map extract only. Service times and full routes are unavailable.',
  ],
  boards: [
    'PLU Forum · Red Square',
    'Choose a board to preview its latest topic.',
  ],
}
const mapButtons = [...document.querySelectorAll('#mapModes button')]
const fullMap = terrain.getAttribute('viewBox').split(' ').map(Number)
let mapZoom = 1,
  mapCenter = [(west + east) / 2, (north + south) / 2],
  mode = 'campus',
  mapDrag
const overlay = svg('g', { 'pointer-events': 'none' })
function overlayItem(tag, attributes) {
  const node = svg(tag, attributes)
  overlay.append(node)
  return node
}
// Keep labels and interactive pins readable at both overview and stop scale.
function sizeMapSymbols() {
  if (!mapDialog.open) return
  const unit = terrain.getScreenCTM()?.a
  if (!unit) return
  const px = Math.min(1.4, 0.42 / unit)
  terrain.style.setProperty('--map-unit', String(px))
  const metres =
    [1, 2, 5, 10, 20, 50, 100, 200, 500].filter((m) => m * unit <= 86).at(-1) ||
    1
  $('#scaleBar').textContent = metres + ' m'
  $('#scaleBar').style.width = metres * unit + 'px'
  for (const node of terrain.querySelectorAll('circle')) {
    if (!node.dataset.radius) node.dataset.radius = node.getAttribute('r')
    node.setAttribute('r', Number(node.dataset.radius) * px)
  }
  for (const node of terrain.querySelectorAll('text')) {
    const x = node.getAttribute('x'),
      y = node.getAttribute('y')
    const anchor = node.classList.contains('pinNumber') ? y - 8 : y
    node.setAttribute(
      'transform',
      'translate(' +
        x +
        ' ' +
        anchor +
        ') scale(' +
        px +
        ') translate(' +
        -x +
        ' ' +
        -anchor +
        ')',
    )
  }
}
new ResizeObserver(sizeMapSymbols).observe(terrain)
function setMapView(zoom, center = mapCenter) {
  const changed = mapZoom !== zoom
  mapZoom = Math.max(1, Math.min(10, zoom))
  const size = fullMap.slice(2).map((v) => v / mapZoom)
  mapCenter = center.map((v, i) =>
    Math.max(
      fullMap[i] + size[i] / 2,
      Math.min(v, fullMap[i] + fullMap[i + 2] - size[i] / 2),
    ),
  )
  terrain.setAttribute(
    'viewBox',
    [mapCenter[0] - size[0] / 2, mapCenter[1] - size[1] / 2, ...size].join(' '),
  )
  if (changed) sizeMapSymbols()
  $('#atlasOut').disabled = mapZoom <= 1
  $('#atlasIn').disabled = mapZoom >= 10
}
$('#atlasIn').onclick = () =>
  setMapView(
    mapZoom * 1.7,
    mapZoom !== 1
      ? mapCenter
      : mode === 'bus'
        ? mobility.stops[0].point
        : mode === 'bike'
          ? middle(mobility.lanes.flat())
          : mapped[destination.selectedIndex].center,
  )
$('#atlasOut').onclick = () => setMapView(mapZoom / 1.7)
$('#atlasFit').onclick = () => setMapView(1)
terrain.onpointerdown = (e) => {
  if (mapZoom === 1 || e.button !== 0 || !e.isPrimary) return
  mapDrag = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    center: mapCenter,
    unit: terrain.getScreenCTM().a,
  }
}
terrain.onpointermove = (e) => {
  if (!mapDrag || mapDrag.id !== e.pointerId) return
  const dx = e.clientX - mapDrag.x,
    dy = e.clientY - mapDrag.y
  if (!mapDrag.moved && Math.hypot(dx, dy) < 5) return
  mapDrag.moved = true
  terrain.setPointerCapture(e.pointerId)
  setMapView(mapZoom, [
    mapDrag.center[0] - dx / mapDrag.unit,
    mapDrag.center[1] - dy / mapDrag.unit,
  ])
}
terrain.onpointerup = terrain.onpointercancel = () => {
  mapDrag = null
}
const routeLine = $('#routeLine'),
  stopList = $('#stopList'),
  boardList = $('#boardList')
routeLine.add(new Option('All mapped bus lines', ''))
stopList.add(new Option('Locate a stop…', ''))
if (mobility) {
  for (const line of Object.keys(mobility.services))
    routeLine.add(new Option(/^\d+$/.test(line) ? 'Route ' + line : line, line))
  mobility.stops.forEach(({ name, ref }, i) =>
    stopList.add(
      new Option(name + (ref ? ' · ' + ref : ' · Pin ' + (i + 1)), i),
    ),
  )
} else
  for (const b of mapButtons)
    if (['bike', 'bus'].includes(b.dataset.mode)) b.hidden = true
boardList.add(new Option('Choose a landmark…', ''))
landmarks.forEach(({ place, label }, i) =>
  boardList.add(
    new Option(i + 1 + ' · ' + label + ' — ' + place.name, place.id),
  ),
)
function selectDestination(p, door) {
  preview(p, door)
  if (mapZoom > 1)
    setMapView(
      mapZoom,
      mode === 'boards' && p === redSquare
        ? forumSite.center
        : door?.wall || p.center,
    )
}
boardList.onchange = () => {
  if (boardList.value !== '')
    selectDestination(mapped.find((p) => String(p.id) === boardList.value))
}
stopList.onchange = () => {
  const stop = mobility.stops[stopList.value]
  setMapView(stop ? 6 : 1, stop?.point)
  redrawLayer()
}
routeLine.onchange = () => {
  stopList.value = ''
  setMapView(1)
  redrawLayer()
}
function redrawLayer() {
  const place = mapped[destination.selectedIndex]
  const door = place.doors?.[entrancePicker.selectedIndex]
  const end = door?.step || place.arrival

  const latest = $('#latestTopic')
  latest.hidden = true
  if (mode === 'boards') {
    fetch(forumRoot + 'chat?room=' + place.id, {
      signal: AbortSignal.timeout(4000),
    })
      .then((res) => res.json())
      .then(({ threads }) => {
        const topic = threads?.[0]
        if (
          !topic ||
          mode !== 'boards' ||
          mapped[destination.selectedIndex] !== place
        )
          return
        latest.textContent = place.name + ' · ' + topic.title
        latest.hidden = false
        latest.onclick = () => {
          mapDialog.close()
          openForum(place.id, topic.id)
        }
      })
      .catch(() => {
        latest.hidden = true
      })
  }
  overlay.replaceChildren()
  terrain.dataset.mode = mode
  const reference = mode === 'bike' || mode === 'bus'
  $('.mapActions').hidden = reference
  $('#mapSource').hidden = reference
  for (const shape of footprints.values())
    shape.style.pointerEvents = reference ? 'none' : ''
  $('#layerLegend').textContent = modes[mode][0]
  const hint = $('#layerHint')
  hint.textContent = modes[mode][1]
  routeLine.hidden = stopList.hidden = mode !== 'bus'
  boardList.hidden = mode !== 'boards'
  $('#mapForum').textContent = mode === 'boards' ? 'PLU Forum' : 'Board'
  $('#autoWalk').disabled =
    !!grid && (!selected.shape || floorLayer.nav.area(player) !== 0)
  const forumTrip = mode === 'boards' && place === redSquare && forumSign
  entrancePicker.hidden = !!forumTrip || !(place.doors?.length > 1)
  $('#autoWalk').textContent = forumTrip
    ? 'Walk to board'
    : door
      ? 'Walk in'
      : 'Auto walk'
  if (forumTrip) {
    $('#mapStatus').textContent = 'PLU Forum · Red Square'
    $('#travel').textContent = 'Travel'
  }
  if ($('#autoWalk').disabled && mode === 'campus')
    hint.textContent = 'Use Travel or return to a mapped lobby to walk.'
  const drawLine = (points, color, width) =>
    overlayItem('polyline', {
      points: points.join(' '),
      stroke: color,
      'stroke-width': width,
      fill: 'none',
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round',
    })
  if (mode === 'walk') {
    const start = grid
      ? selected.shape && floorLayer.nav.area(player) === 0
        ? returnGate?.door.spawn || selected.arrival
        : null
      : player
    const steps = start ? planOutside(start, end) : []
    $('#autoWalk').disabled = !steps.length
    if (steps.length) {
      drawLine(steps, '#433724', 9)
      drawLine(steps, '#ffbf2d', 5)
      hint.textContent =
        (grid ? 'After exit · ' : '') +
        Math.round(
          steps.slice(1).reduce((sum, p, i) => sum + distance(p, steps[i]), 0),
        ) +
        ' m in game · ' +
        (door ? 'Walk in enters the building.' : 'Auto walk stops outside.')
    } else hint.textContent = 'No connected route. Travel moves you directly.'
  } else if (mode === 'bike' || mode === 'bus') {
    const edges =
      mode === 'bike'
        ? mobility.lanes
        : routeLine.value
          ? mobility.services[routeLine.value]
          : Object.values(mobility.services).flat()
    const d = edges.map(([a, b]) => 'M' + a + 'L' + b).join('')
    overlayItem('path', {
      d,
      fill: 'none',
      stroke: mode === 'bike' ? '#8136b9' : '#c73d30',
      'stroke-width': 8,
      'stroke-linecap': 'round',
    })
    if (mode === 'bus' && stopList.value !== '') {
      const stop = mobility.stops[stopList.value]
      hint.textContent =
        stop.name + ' · Reference only. Check current service before travel.'
    }
    if (mode === 'bus')
      mobility.stops.forEach(({ point: [cx, cy] }, i) => {
        const chosen = stopList.value === String(i)
        const pin = overlayItem('circle', {
          cx,
          cy,
          r: chosen ? 9 : 6,
          stroke: '#772123',
          fill: chosen ? '#ffda65' : 'white',
          'stroke-width': 3,
          'pointer-events': 'all',
          cursor: 'pointer',
        })
        pin.onclick = () => {
          stopList.value = i
          stopList.onchange()
        }
      })
  } else if (mode === 'boards') {
    boardList.value = landmarks.some((s) => s.place === place)
      ? String(place.id)
      : ''
    landmarks.forEach((sign, i) => {
      const [x, y] = sign.center
      const pin = overlayItem('circle', {
        cx: x,
        cy: y,
        r: 25,
        stroke: '#fff7cf',
        'stroke-width': 4,
        fill: sign.place === place ? '#b34913' : '#15528a',
        'pointer-events': 'all',
        cursor: 'pointer',
      })
      const label = overlayItem('text', {
        x,
        y: y + 8,
        'text-anchor': 'middle',
        class: 'pinNumber',
      })
      label.textContent = i + 1
      pin.onclick = () => preview(sign.place)
    })
    hint.textContent =
      'One campus forum. Choose a building inside the forum to filter discussions.'
  }
  if (mode === 'campus' || mode === 'walk')
    overlayItem('circle', {
      cx: end[0],
      cy: end[1],
      r: 17,
      stroke: '#943712',
      fill: 'none',
      'stroke-width': 5,
    })
  terrain.append(here)
  if (mode === 'boards') terrain.append(overlay)
  sizeMapSymbols()
}
function changeLayer(next) {
  mode = next

  mapButtons.forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.mode === next)),
  )
  setMapView(1)
  stopList.value = ''
  if (mapDialog.open) {
    const place = mapped[destination.selectedIndex]
    if (mode === 'boards') preview(redSquare)
    else preview(place, place.doors?.[entrancePicker.selectedIndex])
  } else redrawLayer()
  try {
    localStorage.setItem('forum-up-layer', mode)
  } catch {}
}
for (const button of mapButtons)
  button.onclick = () => changeLayer(button.dataset.mode)
try {
  const last = localStorage.getItem('forum-up-layer')
  if (mapButtons.some((b) => !b.hidden && b.dataset.mode === last)) mode = last
} catch {}
mapDialog.onclose = () => {
  mapDrag = null
}
$('#mapForum').onclick = () => {
  mapDialog.close()
  openForum(mode === 'boards' ? 'home' : mapped[destination.selectedIndex].id)
}

destination.onchange = () =>
  selectDestination(mapped[destination.selectedIndex])
entrancePicker.onchange = () => {
  const place = mapped[destination.selectedIndex]
  selectDestination(place, place.doors[entrancePicker.selectedIndex])
}
$('#travel').onclick = () => {
  const place = mapped[destination.selectedIndex]
  mapDialog.close()
  if ($('#travel').textContent === 'Return') return
  if (mode === 'boards' && place === redSquare && forumSign) {
    visit(redSquare)
    player = [...forumSign.approach]
    camera = project(player)
    resetParty()
    scale = 5
    refreshCard()
    redraw()
    return
  }
  const door = place.doors?.[entrancePicker.selectedIndex]
  visit(place, door ? { place, door } : null)
}
$('#mapButton').onclick = () => {
  pressed.clear()
  const point = grid ? returnGate?.door.wall || selected.center : player
  here.style.display = point ? '' : 'none'
  if (point) {
    here.setAttribute('cx', point[0])
    here.setAttribute('cy', point[1])
  }
  preview(
    mode === 'boards' ? redSquare : selected.shape ? selected : redSquare,
    grid
      ? returnGate?.door
      : nearbyGate?.place === selected
        ? nearbyGate.door
        : undefined,
  )
  if (!point) $('#mapStatus').textContent = 'Unmapped interior · Travel to'
  mapDialog.showModal()
  changeLayer(mode)
}
$('#controls').onclick = () => {
  pressed.clear()
  $('#shortcuts').showModal()
}

// Tours are local movement instructions. They never post, vote or send chat.
const lessons = await fetch('/guide.json').then((r) => r.json())
let stops = 0,
  tour = null,
  session
const guidePanel = $('#rowan')

$('#askRowan').onclick = () => {
  clearInput()
  const place = localBoard()
  const sign = landmarks.find((s) => s.place === place)
  $('#rowanPlace').textContent = place.name
  $('#rowanLine').textContent =
    place === library
      ? 'Use the library topic list for study groups. The open book in Red Square opens the full PLU forum.'
      : lessons.find((item) => item.place === place)?.line ||
        (sign
          ? 'Select the ' +
            sign.label +
            ' sign outside to read or start a local discussion.'
          : 'Open the local board to talk with other visitors. You can also choose a place on the map and use Auto walk.')
  $('#rowanBoard').textContent =
    place === library ? 'Open study board' : 'Open local board'
  $('#rowanBoard').onclick = () => {
    guidePanel.close()
    openForum(place.id)
  }
  $('#rowanWalk').disabled =
    !!grid && (!selected.shape || floorLayer.nav.area(player) !== 0)
  $('#rowanWalk').textContent = $('#rowanWalk').disabled
    ? 'Return to a mapped lobby to walk'
    : 'Walk to the PLU forum in Red Square'
  guidePanel.showModal()
}
$('#rowanMap').onclick = () => {
  guidePanel.close()
  $('#mapButton').click()
}
$('#rowanWalk').onclick = () => {
  guidePanel.close()
  walkToForum()
}

function stopGuide() {
  const active = !!tour
  if (tour) {
    route = []
    pendingDoor = null
  }
  tour = null
  if (active) redraw()
  $('#guide').hidden = true
}
function guideMessage(text, done = false) {
  $('#resumeTrip').hidden = true
  $('#guide').hidden = false
  $('#guideLine').textContent = text
  $('#stopGuide').textContent = done ? 'Close' : 'Stop'
}
function walkToForum() {
  if (!forumSign) return
  startGuide(redSquare)
  if (tour) tour.board = forumSign
}
function startGuide(destination = null, door = null) {
  walkFailed = false
  stopGuide()
  pressed.clear()
  pendingDoor = null
  if (grid && (!selected.shape || floorLayer.nav.area(player) !== 0)) {
    guideMessage(
      'Return to a mapped lobby or use Travel before starting a walk.',
      true,
    )
    return
  }
  if (!destination && stops === lessons.length) stops = 0
  tour = { destination, door, stage: grid ? 'exit' : 'plan', wait: 0 }
  if (grid) {
    walk(sheet.exit.step)
    guideMessage('Heading to the exit…')
  } else route = []
  tour.path = route
}
function advanceGuide(dt) {
  if (!tour) return
  if (route !== tour.path) {
    tour = null
    stopGuide()
    return
  }
  if (route.length) return
  if (tour.stage === 'exit') {
    if (distance(player, sheet.exit.step) > 0.1) return stopGuide()
    visit(selected, returnGate)
    tour.stage = 'plan'
  }
  if (tour.stage === 'wait') {
    tour.wait -= dt
    if (tour.wait > 0) return
    tour.stage = 'plan'
  }
  if (tour.stage === 'plan') {
    const place =
      tour.destination || places.find((p) => p.name === lessons[stops].place)
    const door = tour.door || primaryDoor(place)
    tour.place = place
    tour.target = tour.board
      ? tour.board.approach || door.spawn
      : door?.step || place.arrival
    walk(tour.target)
    if (!route.length && distance(player, tour.target) > 0.15) {
      stopGuide()
      walkFailed = true
      guideMessage('No connected walking route. Use Travel on the map.', true)
      return
    }
    tour.stage = 'walk'
    tour.path = route
    guideMessage('Walking to ' + place.name + '…')
    return
  }
  if (distance(player, tour.target) > 0.15) {
    stopGuide()
    return
  }
  const { place, destination, door } = tour
  selected = place
  returnGate = place.doors ? { place, door: door || primaryDoor(place) } : null
  history.replaceState(null, '', '#' + place.id)
  chat.visit(place)
  const picker = $('select')
  picker.replaceChildren()
  for (const item of place.sheets)
    picker.add(
      new Option(
        chapelSheet(place, item) ? 'Ness Family Chapel · Floor 3' : (campus.illustrative ? 'Example ' : 'Plan · Sheet ') + item.page,
      ),
    )
  nearbyGate = null
  refreshCard()
  redraw()
  if (tour.board) {
    stopGuide()
    scale = Math.max(scale, 5)
    tracking = true
    camera = project(player)
    redraw()
    guideMessage('Select the open book or press B to open the PLU forum.', true)
    return
  }
  if (destination) {
    stopGuide()
    if (returnGate) crossDoor(returnGate)
    else guideMessage('Arrived at ' + place.name + '.', true)
    return
  }
  const line = lessons[stops++].line
  const done = stops === lessons.length
  if (done) stopGuide()
  else {
    tour.stage = 'wait'
    tour.wait = 5
  }
  guideMessage(stops + ' / ' + lessons.length + ' · ' + line, done)
}
$('#stopGuide').onclick = stopGuide
$('#autoWalk').onclick = () => {
  const place = mapped[destination.selectedIndex]
  mapDialog.close()
  if (mode === 'boards' && place === redSquare) return walkToForum()
  startGuide(place, place.doors?.[entrancePicker.selectedIndex])
}
for (const event of ['keydown', 'pointerdown']) {
  document.addEventListener(
    event,
    (e) => {
      if (
        $('#guide').hidden ||
        e.target.closest('dialog,#guide,input,textarea')
      )
        return
      if (
        event === 'keydown' &&
        ![
          'a',
          'w',
          's',
          'd',
          'arrowup',
          'arrowdown',
          'arrowleft',
          'arrowright',
          'escape',
          'x',
        ].includes(e.key.toLowerCase())
      )
        return
      if (
        event === 'pointerdown' &&
        !e.target.closest('canvas,#enter,#directory,select')
      )
        return
      stopGuide()
    },
    true,
  )
}
function readTrip() {
  if (!player || (!selected.shape && !grid)) return null
  return {
    place: selected.id,
    sheet: sheet?.slug || null,
    door: returnGate ? selected.doors.indexOf(returnGate.door) : null,
    point: player.map((v) => Math.round(v * 1000) / 1000),
    rotation,
    overhead,
    scale,
    stops,
  }
}
async function restoreTrip(state) {
  const place = places.find((p) => p.id === state.place)
  if (!place) throw Error('Place unavailable')
  const door = place.doors?.[state.door]
  visit(place, door ? { place, door } : null)
  if (state.sheet) {
    const index = place.sheets.findIndex((s) => s.slug === state.sheet)
    if (index < 0) throw Error('Sheet unavailable')
    await enter(index)
    if (sheet?.slug !== state.sheet)
      throw Error('Unable to load saved interior')
    overhead = state.overhead === true
    rotation = [0, 1, 2, 3].includes(state.rotation) ? state.rotation : 0
    $('#angle').textContent = overhead ? 'Isometric' : 'Top view'
  }
  if (open(state.point)) {
    resetParty()
    player = [...state.point]
    if (grid) $('#areas').selectedIndex = floorLayer.nav.area(player)
  }
  stops =
    Number.isInteger(state.stops) &&
    state.stops >= 0 &&
    state.stops <= lessons.length
      ? state.stops
      : 0
  if (Number.isFinite(state.scale))
    scale = Math.min(grid ? 26 : 9, Math.max(0.09, state.scale))
  camera = project(player)
  tracking = true
  redraw()
}

const walkRequest = location.hash.match(/^#walk-(\d+)$/)
if (walkRequest) history.replaceState(null, '', location.pathname)
const explicitPlace = location.hash ? Number(location.hash.slice(1)) : null
onresize = resize
resize()
const start =
  places.find((p) => p.id === Number(location.hash.slice(1) || redSquare.id)) ||
  redSquare
addEventListener('hashchange', () => {
  const destination = places.find(
    (p) => String(p.id) === location.hash.slice(1),
  )
  if (!destination) return
  stopGuide()
  $('dialog[open]')?.close()
  visit(destination)
  if (!destination.shape) enter()
})
visit(start)
if (!start.shape) await enter()
session = setupPlay({
  read: readTrip,
  restore: restoreTrip,
  render: redraw,
  guide: () => startGuide(),
  stop: stopGuide,
  places,
  resetKeys: () => pressed.clear(),
})
const screenKey = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
  n.toString(16).padStart(2, '0'),
).join('')
let walkFailed = false
function controllerWalk(id) {
  const place = mapped.find((p) => p.id === id)
  if (!place || $('dialog[open]:not(#characterPanel)')) {
    walkFailed = true
    return
  }
  if (characterPanel.open) characterPanel.close()
  startGuide(place, primaryDoor(place))
  walkFailed = !tour
}
await session.start(explicitPlace)
if (walkRequest) controllerWalk(Number(walkRequest[1]))
requestAnimationFrame(animate)

// Only campus movement and combat update the world. The phone mirrors the result.
// Send the actual camera image, excluding the surrounding DOM and chat.
const cameraPreview = document.createElement('canvas')
let uploading = 0,
  lastUpload = 0,
  lastUploadedFrame = 0
async function cameraFrame(now) {
  if (
    !stream ||
    !character?.capture ||
    uploading >= 2 ||
    sceneFrame === lastUploadedFrame ||
    now - lastUpload < 12
  )
    return
  lastUpload = now
  lastUploadedFrame = sceneFrame
  if (!canvas.width || !canvas.height) return
  // Scale the entire rendered scene, including camera pans and zoom.
  const ratio = Math.min(1, 448 / Math.max(canvas.width, canvas.height))
  const w = Math.max(1, Math.round(canvas.width * ratio))
  const h = Math.max(1, Math.round(canvas.height * ratio))
  if (cameraPreview.width !== w || cameraPreview.height !== h) {
    cameraPreview.width = w
    cameraPreview.height = h
  }
  // The canvas background is CSS. Paint it before JPEG conversion so
  // transparent edges neither turn black nor retain an earlier frame.
  const preview = cameraPreview.getContext('2d', {
    willReadFrequently: true,
    alpha: false,
  })
  const sky = preview.createLinearGradient(0, 0, 0, h)
  sky.addColorStop(0, '#d3e4dd')
  sky.addColorStop(1, '#eff2df')
  preview.fillStyle = sky
  preview.fillRect(0, 0, w, h)
  preview.drawImage(canvas, 0, 0, w, h)
  const source = stream,
    owner = character.id
  const number = new ArrayBuffer(4)
  new DataView(number).setUint32(0, sceneFrame)
  uploading++
  try {
    // Keep uploads small and bounded. A binary body avoids queuing the
    // frame behind browser blob reads or character save requests.
    const bytes = atob(
      cameraPreview.toDataURL('image/jpeg', 0.77).split(',')[1],
    )
    if (!bytes.length || bytes.length > 130900) return
    const payload = new Uint8Array(100 + bytes.length)
    payload.set(new TextEncoder().encode(owner + screenKey + source))
    payload.set(new Uint8Array(number), 96)
    for (let i = 0; i < bytes.length; i++)
      payload[i + 100] = bytes.charCodeAt(i)
    await fetch('/play', {
      method: 'POST',
      body: attachPose(payload, playerPose),
      headers: { 'Content-Type': 'application/octet-stream' },
      signal: AbortSignal.timeout(500),
    })
  } catch {
    // The next frame supersedes a dropped upload.
  } finally {
    uploading--
  }
}

// Only the server-selected game can publish. Controller pulses also keep
// this same world moving when a tab switch suspends requestAnimationFrame.
let stream,
  channel,
  broker,
  lastPulse = 0
const viewers = new Map()
const streamSurface = window.OffscreenCanvas ? new OffscreenCanvas(1, 1) : null
function sendLatestFrame() {
  // Several input and network events can redraw inside one display tick.
  // Publish one distinct frame for that tick and allow two in flight.
  if (sceneDirty) {
    sceneDirty = false
    sceneFrame++
    sceneTime = performance.timeOrigin + performance.now()
    if (stream && playerPose) sendCharacter?.publishPose(playerPose, sceneFrame, sceneTime)
  }
  cameraFrame(performance.now())
  if (!viewers.size || !canvas.width || !canvas.height) return
  const now = performance.now()
  for (const [id, viewer] of viewers) {
    if (now - viewer.time > 500) {
      viewers.delete(id)
      continue
    }
    if (
      !viewer.watch ||
      viewer.sent === sceneFrame ||
      (viewer.previous > viewer.ack && now - viewer.posted < 85)
    )
      continue
    const limit = viewer.large ? 800 : 512
    const factor = Math.min(1, limit / Math.max(canvas.width, canvas.height))
    const w = Math.max(1, Math.round(canvas.width * factor)),
      h = Math.max(1, Math.round(canvas.height * factor))
    if (streamSurface.width !== w || streamSurface.height !== h) {
      streamSurface.width = w
      streamSurface.height = h
    }
    streamSurface.getContext('2d').drawImage(canvas, 0, 0, w, h)
    const image = streamSurface.transferToImageBitmap()
    const message = {
      type: 'frame',
      stream,
      id,
      image,
      frame: sceneFrame,
      at: sceneTime,
    }
    try {
      if (viewer.port) viewer.port.postMessage(message, [image])
      else channel.postMessage(message)
      viewer.previous = viewer.sent
      viewer.sent = sceneFrame
      viewer.posted = now
    } finally {
      image.close()
    }
  }
}
function publishCampus(next) {
  if (stream === next) return
  channel?.close()
  broker?.port.close()
  for (const viewer of viewers.values()) viewer.port?.close()
  viewers.clear()
  stream = next
  if (!stream || !window.BroadcastChannel || !window.OffscreenCanvas) return
  const source = stream
  let lastManagerPulse = -Infinity
  function receive(data, port) {
    if (data?.type === 'ack' && stream === source) {
      const viewer = viewers.get(data.id)
      if (viewer && viewer.port === port)
        viewer.ack = Math.max(viewer.ack, data.frame)
      return
    }
    if (
      data?.type !== 'pulse' ||
      data.stream !== source ||
      source !== stream ||
      Date.now() - data.at > 200
    )
      return
    if (data.resume && document.hidden) {
      sendCharacter('resumeView')
      return
    }
    const now = performance.now()
    // One clock drives the hidden game. Let the forum take over only
    // after the manager stops, or two visible tabs can advance extra frames.
    if (data.id === 'profile') {
      if (now - lastManagerPulse < 100) return
    } else lastManagerPulse = now
    const viewer = viewers.get(data.id) || { sent: 0, posted: 0 }
    Object.assign(viewer, {
      port,
      time: now,
      watch: data.watch,
      large: data.large,
      ack: Math.max(viewer.ack || 0, data.ack || 0),
    })
    viewers.set(data.id, viewer)
    // A background tab has no animation clock. Never wait on an image
    // acknowledgement to advance movement or process combat input.
    if ((document.hidden || now - previousTime > 45) && now - lastPulse >= 8) {
      lastPulse = now
      advanceCampus(now)
      session.controllerPulse(now)
      sendCharacter.poll()
      sendLatestFrame()
    }
  }
  channel = new BroadcastChannel('campus-view-' + stream)
  channel.onmessage = ({ data }) => receive(data, null)
  if (window.SharedWorker) {
    try {
      broker = new SharedWorker('/camera-link.js', stream)
      broker.port.onmessage = ({ ports: [port] }) => {
        port.onmessage = ({ data }) => receive(data, port)
        port.postMessage({ type: 'connected' })
      }
      broker.port.postMessage('game')
    } catch {
      /* BroadcastChannel remains available. */
    }
  }
}
const skillButtons = [...document.querySelectorAll('#combatSkills button')]
for (const button of skillButtons)
  button.onclick = () => sendCharacter(button.dataset.skill)
const modeButton = $('#autoMode')
modeButton.onclick = () => {
  if (!character) return
  modeButton.disabled = true
  sendCharacter(
    character.status === 'playing'
      ? 'pause'
      : character.status === 'manual'
        ? 'start'
        : 'revive',
  )
}
sendCharacter = connectCharacter(
  (next, command) => {
    publishCampus(next.ownsScreen ? next.navigation?.stream : null)
    if (window.frameElement?.id === 'pairedGame')
      window.frameElement.dataset.active = String(!!next.ownsScreen)
    if (next.order?.command === 'walk' && next.status !== 'down') {
      leaveEncounter()
      controllerWalk(next.order.target)
    }
    if (next.order?.command === 'stopWalk') stopGuide()
    if (next.order?.command === 'chapel') {
      // Keep the building's existing exit to Red Square.
      stopGuide()
      leaveEncounter()
      if (characterPanel.open) characterPanel.close()
      const refuge = places.find(p => p.id === chapelBuilding)
      visit(refuge, {place:refuge, door:primaryDoor(refuge)})
      enter(chapelIndex).then(() => {
        if (selected === refuge && grid && chapelSheet(selected, sheet)) guideMessage('Ness Family Chapel · Party restored. Press X to exit.', true)
      })
    }
    const previous = character
    character = next
    const auto = next.status === 'playing'
    const over = next.status === 'down'
    $('#jump').disabled = over
    if (over && previous?.status !== 'down') {
      clearInput()
      stopGuide()
      route = []
      pendingDoor = pursuit = null
      stride = 0
      for (const name of Object.keys(actions)) {
        actions[name].elapsed = 0
        $('#'+name).classList.remove('active')
      }
    }
    if (previous?.id === next.id && next.hp < previous.hp && !reducedMotion.matches)
      $('#battle').animate([{backgroundColor:'#92213f'}, {backgroundColor:'#123832'}], {duration:320})
    // Finish the last strike against the old foe before routing to the next.
    const landed =
      previous?.id === next.id && next.hits > previous.hits && inReach()
    if (
      encounter &&
      (over ||
        command === 'hide' ||
        !next.engage ||
        encounter.targetId !== next.targetId ||
        previous?.id !== next.id)
    )
      leaveEncounter()
    if (next.engage && !encounter && !$('dialog[open]:not(#characterPanel)'))
      beginEncounter(next.targetId)
    const safe = next.safeZone || chapelSheet(selected, sheet)
    modeButton.disabled = safe && !over
    modeButton.textContent = over ? 'Recover' : safe ? 'Safe zone' : auto ? 'Auto on' : 'Auto off'
    modeButton.setAttribute('aria-pressed', String(auto))
    $('#attack').disabled = safe || auto || over || next.approaching
    $('#attack').title = safe ? 'No combat in Ness Family Chapel' : auto
      ? 'Turn Auto off to attack manually'
      : 'Attack (F)'
    const showTarget =
      hasPartyTarget(next) &&
      !!encounter?.monster &&
      encounter.targetId === next.targetId
    $('#combatSkills').hidden = !showTarget || !next.inRange
    for (const [index,button] of skillButtons.entries()) {
      const skill = (next.hotbar || ['defend','dodge','skill'])[index]
      if (button.dataset.skill !== skill) {
        button.dataset.skill = skill
        button.hidden = !skill
        button.textContent = skill ? (index+1) + ' ' + ({defend:'Defend',dodge:'Dodge',skill:'Heal'})[skill] : ''
      }
      button.disabled =
        !next.inRange ||
        !next.skills[button.dataset.skill] ||
        (button.dataset.skill === 'skill'
          ? next.healWait > 0
          : next.guardWait > 0)
    }
    $('#incoming').textContent =
      next.incoming == null
        ? ''
        : next.protection
          ? 'Protected'
          : (next.swing?.heavy ? 'Heavy hit in ' : 'Hit in ') + (next.incoming / 1000).toFixed(1) + ' s'
    const showResult = over
    $('#battle').hidden = !showTarget && !showResult
    $('#battle').classList.toggle('result', showResult)
    $('#growth').textContent =
      'Lv ' + level(next) + ' · ' + next.xp + ' XP · ' + next.hp + ' HP'
    $('#partyTitle').textContent = showTarget
      ? next.shared
        ? 'Shared target'
        : 'Target'
      : 'Party'
    const enemy = showTarget ? foe(encounter) : null
    $('#opponent').textContent = showTarget
      ? foes[enemy][0] + ' · R' + (1 + (next.tier || 0)) + ' · ' + next.enemy + '/' + next.max + ' HP'
      : over
        ? 'Ness Family Chapel · Respawn in ' + next.respawnSeconds + 's'
        : ''
    const icon = $('#foeIcon')
    if (showTarget && icon.dataset.enemy !== enemy) {
      icon.dataset.enemy = enemy
      icon.style.backgroundImage = enemy.startsWith('boss-')
        ? 'url(/cast/' + enemy + '-portrait.png)'
        : ''
    }
    $('#foeHealth').max = next.max
    $('#foeHealth').value = next.enemy
    if (
      previous?.id === next.id &&
      next.hits > previous.hits &&
      !reducedMotion.matches
    ) {
      icon.animate(
        [
          { transform: 'translateX(4px)', filter: 'brightness(2)' },
          { transform: 'none', filter: 'none' },
        ],
        { duration: 280 },
      )
    }
    $('#battle').title = showTarget ? next.event : ''
    if (previous?.id === next.id && next.dodges > (previous.dodges || 0))
      perform('jump', true)
    if (landed) perform('attack', true)
  },
  () => {
    publishCampus(null)
    modeButton.disabled = true
    $('#battle').hidden = false
    $('#battle').classList.add('result')
    $('#partyTitle').textContent = 'Combat offline'
    $('#growth').textContent = 'Combat offline'
    $('#opponent').textContent = 'Reconnecting…'
    character = null
  },
  () => {
    const target = targetMonster()
    return {
      screen: screenKey,
      pose: actions.attack.elapsed ? 'attack' : actions.jump.elapsed ? 'jump' :
        stride ? (running ? 'run' : 'walk') : 'idle',
      threat: !!pursuit?.ready && !encounter && target === pursuit.monster,
      ready: inReach() ? encounter.targetId : pursuit?.ready && target === pursuit.monster ? monsterKey(target) : null,
      session: session?.sessionId(),
      scene: sheet?.slug || 'campus',
      position: player,
      ally:
        encounter?.point &&
        companion &&
        !companion.moving &&
        touchesTarget(
          companion.point,
          encounter.point,
          encounter.variant,
          !!grid,
        ) &&
        clearSegment(companion.point, encounter.point, open)
          ? companion.point
          : null,
      anchor: target
        ? encounter?.monster === target
          ? encounter.point
          : patrolPoint(target, Date.now())
        : null,
      interrupted:
        !!encounter &&
        (encounter.failed ||
          encounter.layer !== grid ||
          encounter.path !== route ||
          (!route.length && !inReach())),
      paired: window !== window.top,
      place: selected?.id,
      inside: !!grid,
      quarry: target?.kind,
      monsterId: target ? monsterKey(target) : null,
      target: tour?.destination?.id,
      blocked: !!$('dialog[open]:not(#characterPanel)'),
      failed: walkFailed,
    }
  },
  true,
)
new ResizeObserver(([entry]) => {
  $('main').style.setProperty(
    '--toolbar-height',
    entry.target.offsetHeight + 'px',
  )
}).observe($('.actions'))
