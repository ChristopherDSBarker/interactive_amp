import { setupPlay } from './play.js'
import { setupChat } from './chat.js'
// Outdoor units are metres. Indoor units are cells extracted from a drawing.
// Both use the same two-to-one diamond projection and navigation controls.
const $ = (selector) => document.querySelector(selector)
const canvas = $('canvas'),
  ctx = canvas.getContext('2d')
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
paint.translate(800, 500)
paint.fill(path(campus.boundary))
for (const place of mapped)
  if (place.height) {
    paint.globalCompositeOperation = 'destination-out'
    paint.fill(path(place.shape))
  }
const outdoors = paint.getImageData(0, 0, 1600, 1200).data
function open([x, y]) {
  x = Math.round(x)
  y = Math.round(y)
  return grid
    ? grid[y]?.[x] === '1'
    : x >= -800 &&
        x < 800 &&
        y >= -500 &&
        y < 700 &&
        outdoors[((y + 500) * 1600 + x + 800) * 4 + 3] > 180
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
const trees = []
for (let i = 0; i < 2000; i++) {
  const p = [random() * 1300 - 670, random() * 960 - 380]
  if (!open(p) || mapped.some((b) => distance(p, b.center) < 34)) continue
  if (
    campus.green.some((poly) =>
      paint.isPointInPath(path(poly), p[0] + 800, p[1] + 500),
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
        distance(door.step, player) < 10 && project(door.normal)[1] <= 0,
    )
  )
    ctx.globalAlpha = 0.32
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
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const [foot, points] of campus.paths)
    line(
      points.map(screen),
      foot ? '#f2e8ca' : '#afb6a5',
      Math.max(1, (foot ? 2.8 : 6) * scale),
    )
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
  }
  ctx.restore()
  for (const item of scenery) item.size ? drawTree(item) : building(item)
}
// The boots meet the ground at the player's world position. The shadow stays
// inside the same radius reserved by the collision generator.
let stride = 0,
  facing = 1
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
  ctx.scale(size * facing, size)
  const bob = tag ? 0 : Math.abs(Math.sin(stride))
  const block = (x, y, w, h, c) => {
    ctx.fillStyle = c
    ctx.fillRect(x, y, w, h)
  }
  for (const side of [-1, 1]) {
    const lift = tag ? 0 : Math.max(0, side * Math.sin(stride)) * 3
    const left = side * 3.4 - 2.4
    block(left, -12 - lift, 4.8, 10, '#283947')
    block(left - 0.3, -4 - lift, 5.9, 3.5, '#51382e')
    block(left - 0.3, -1.6 - lift, 5.9, 1.3, '#fff2cd')
  }
  ctx.translate(0, -bob * 1.6)
  block(-7, -23, 14, 13, '#c66b1a')
  block(-5, -22, 12, 10, tag ? '#59caf8' : '#ffbf32')
  block(0, -21, 1, 10, '#ffeb98')
  block(-9, -21, 4, 9, '#d88921')
  block(7, -21, 3, 9, '#ffcb46')
  block(-9, -13, 4, 3, '#e6a16f')
  block(7, -13, 3, 3, '#ffd19b')
  block(-7, -34, 15, 13, '#603d31')
  block(-4, -32, 12, 11, '#ffce94')
  block(-6, -29, 3, 4, '#efa86c')
  block(-1, -29, 2, 3, '#302e2a')
  block(5, -29, 2, 3, '#302e2a')
  block(2, -24, 3, 1, '#a75038')
  block(-8, -37, 16, 6, '#175243')
  block(-5, -39, 11, 3, '#267057')
  block(-8, -33, 19, 3, '#113f36')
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
  const list = [
    selected,
    ...prominent.map((n) => places.find((p) => p.name === n)),
    ...mapped,
  ]
  for (const p of new Set(list)) {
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
    const [playerX, playerY] = screen(player)
    if (
      Math.abs(playerX - x) < w / 2 + 12 &&
      playerY >= top &&
      playerY < top + 81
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
// Reuse the painted campus when only the player moves.
const landscape = document.createElement('canvas')
let landscapeKey
function redraw() {
  if (!width || !player) return
  if ($('#follow').getAttribute('aria-pressed') !== String(tracking)) {
    $('#follow').setAttribute('aria-pressed', String(tracking))
    $('#follow').title = tracking
      ? 'Following player · C resets zoom'
      : 'Resume follow (C)'
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  markers = []
  {
    const key = [
      width,
      height,
      ratio,
      scale,
      ...camera,
      selected.id,
      sheet?.slug,
      overhead,
      rotation,
      showRoutes,
    ].join()
    if (key !== landscapeKey) {
      faces = []
      if (grid) drawInterior()
      else outside()
      // A moving camera invalidates every frame. Cache only a settled view.
      if (!stride) {
        if (landscape.width !== canvas.width) landscape.width = canvas.width
        if (landscape.height !== canvas.height) landscape.height = canvas.height
        const background = landscape.getContext('2d')
        background.clearRect(0, 0, landscape.width, landscape.height)
        background.drawImage(canvas, 0, 0)
      }
      canvas.setAttribute(
        'aria-label',
        grid
          ? selected.name +
              ' · ' +
              (overhead ? 'Top view' : 'Isometric') +
              ' · ' +
              Math.round((scale * 100) / 12) +
              '% zoom · Use WASD or arrow keys to move'
          : 'PLU campus · Use Places for keyboard access to destinations.',
      )
      landscapeKey = stride ? null : key
    } else ctx.drawImage(landscape, 0, 0, width, height)
  }
  drawWallFaces()
  if (route.length)
    line([player, ...route.slice().reverse()].map(screen), '#ffbf42', 3)
  if (!grid) labels()
  drawGates()
  for (const peer of session?.peers() || [])
    if (peer.sheet === (sheet?.slug || null) && open(peer.point))
      playerIcon(peer.point, peer.tag)
  playerIcon()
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
function drawWallFaces() {
  if (!grid || overhead) return
  const [px, py] = screen(player)
  const heightLimit = Math.min(42, scale * 4)
  const reach = Math.min(24, scale * 1.35)
  const roof = new Path2D()
  const sides = []
  for (const ring of floorLayer.data.walls) {
    let first = true
    for (let i = 0; i < ring.length; i++) {
      const a = screen(ring[i]),
        b = screen(ring[(i + 1) % ring.length])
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
  ctx.save()
  ctx.shadowBlur = 18 * ratio
  ctx.shadowColor = '#14362d44'
  ctx.shadowOffsetY = 9 * ratio
  fill(base, '#526d62', rise * 0.35)
  ctx.restore()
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
    ctx.shadowColor = '#5b382344'
    ctx.shadowBlur = 6 * ratio
    ctx.shadowOffsetX = -3 * ratio
    ctx.shadowOffsetY = 3 * ratio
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
    rotation = (rotation + 1) % 4
    overhead = false
  } else overhead = !overhead
  $('#angle').textContent = overhead ? 'Isometric' : 'Top view'
  camera = project(center)
  makeFloor(floorLayer.data)
  if (!tracking && scale < 3) showAll()
  else redraw()
}
$('#angle').onclick = () => changeView(false)
$('#rotate').onclick = () => changeView(true)
$('#routes').onclick = () => {
  showRoutes = !showRoutes
  $('#routes').setAttribute('aria-pressed', String(showRoutes))
  $('#note').textContent = helpText()
  redraw()
}
$('#areas').onchange = (e) => changeArea(e.target.selectedIndex)
function refreshCard() {
  $('h1').textContent = selected.name
  $('#status').setAttribute('aria-live', 'polite')
  $('#angle').hidden = !grid
  $('#rotate').hidden = $('#routes').hidden = !grid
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
  $('#note').textContent = grid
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
  returnGate = gate
  pendingDoor = null
  nearbyGate = null
  version++
  route = []
  pressed.clear()
  grid = null
  overhead = false
  rotation = 0
  sheet = null
  floorLayer = null
  selected = place
  chat.visit(place)
  player = [...(gate?.door.spawn || place.arrival || redSquare.arrival)]
  tracking = true
  camera = project(player)
  scale = place.doors ? 5 : 3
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
    select.add(new Option(prefix + ' · Sheet ' + s.page, i))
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
canvas.onpointermove = (e) => {
  if (!drag) return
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
  const hit = gateHits.find((item) =>
    item.board
      ? Math.abs(item.center[0] - x) < 42 && Math.abs(item.center[1] - y) < 16
      : ctx.isPointInPath(item.shape, x * ratio, y * ratio),
  )
  if (hit) return hit.board ? openForum(hit.place.id) : approach(hit.gate)
  if (grid) $('#transfer').hidden = true
  const marker = markers.find(
    (m) => Math.abs(m.x - x) <= m.w / 2 && y >= m.top && y <= m.top + 26,
  )
  const face = faces
    .slice()
    .reverse()
    .find((f) =>
      [f.roof, f.base, f.hit].some((path) =>
        ctx.isPointInPath(path, x * ratio, y * ratio),
      ),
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
      approach({ place: destination, door: destination.doors[0] })
    else visit(destination)
    return
  }
  const target = ground([x, y])
  if (
    !grid &&
    !paint.isPointInPath(
      path(campus.boundary),
      target[0] + 800,
      target[1] + 500,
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
function walkOutside(end) {
  const index = ([x, y]) => (Math.round(y) + 500) * 1600 + Math.round(x) + 800
  const start = index(player),
    goal = index(end)
  route = []
  if (!open(end) || !open(player)) return
  outdoorParents.fill(-1)
  outdoorQueue[0] = start
  outdoorParents[start] = start
  let count = 1
  for (let i = 0; i < count; i++) {
    const cell = outdoorQueue[i]
    if (cell === goal) {
      for (let q = cell; ; q = outdoorParents[q]) {
        route.push([(q % 1600) - 800, Math.floor(q / 1600) - 500])
        if (q === start) break
      }
      return
    }
    for (const next of [cell - 1, cell + 1, cell - 1600, cell + 1600]) {
      if (
        outdoorParents[next] !== -1 ||
        outdoors[next * 4 + 3] <= 180 ||
        Math.abs((cell % 1600) - (next % 1600)) > 1
      )
        continue
      outdoorParents[next] = cell
      outdoorQueue[count++] = next
    }
  }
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
    e.target.matches('select') &&
    (key.startsWith('arrow') || key === 'enter' || key === ' ')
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
  const action = {
    m: 'mapButton',
    '?': 'controls',
    c: 'follow',
    f: 'forum',
    e: 'enter',
    '+': 'plus',
    '=': 'plus',
    '-': 'minus',
    ...(grid ? { r: 'rotate', t: 'angle', p: 'routes' } : {}),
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
onkeyup = (e) => pressed.delete(e.key.toLowerCase())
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
let previousTime = 0
function animate(time) {
  requestAnimationFrame(animate)
  const dt = Math.min((time - previousTime) / 1000, 0.05)
  previousTime = time
  if (document.hidden) return
  if (tour && !$('dialog[open]')) advanceGuide(dt)
  if ($('dialog[open]') || (!pressed.size && !route.length)) {
    if (stride) {
      stride = 0
      redraw()
    }
    return
  }
  const speed = dt * (grid ? 25 : 23)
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
        if (open(p)) player = p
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
  const travel = distance(before, player)
  if (travel < 0.00001) {
    if (stride) {
      stride = 0
      redraw()
    }
    return
  }
  stride += travel * 0.57
  facing = Math.sign(project(player)[0] - project(before)[0]) || facing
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
      p.name.toLowerCase().includes(query) &&
      (!filters[1].classList.contains('active') || p.sheets.length) &&
      (!filters[2].classList.contains('active') || !p.shape),
  )
  $('#results').replaceChildren()
  for (const p of matches) {
    const button = document.createElement('button'),
      detail = document.createElement('span')
    button.textContent = p.name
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
      if (!p.shape) enter()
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
  const address = String(board) + (thread ? '/' + thread : '')
  const url = forumRoot + '#' + address
  $('#discussion h2').textContent = 'Campus forum'
  $('#separate').href = url
  const frame = document.createElement('iframe')
  frame.title = 'Location discussion'
  frame.src = url
  $('iframe').replaceWith(frame)
  $('#discussion').showModal()
}
$('#forum').onclick = () => openForum(nearbyGate?.place.id ?? selected.id)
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
    event.source !== $('iframe').contentWindow ||
    !$('#discussion').open
  )
    return
  if (event.data?.type === 'board-location') {
    const { section, topic } = event.data
    if (
      !['home', 'popular', 'saved'].includes(section) &&
      !places.some((p) => String(p.id) === section)
    )
      return
    const suffix = Number.isSafeInteger(topic) && topic > 0 ? '/' + topic : ''
    const community = places.find((p) => String(p.id) === section)
    $('#discussion h2').textContent =
      community?.name ||
      { home: 'Campus forum', saved: 'Saved posts', popular: 'Popular posts' }[
        section
      ]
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
  chat.refresh()
  document.activeElement.blur()
}
// The wall, threshold, arrival and forum use one shared doorway record.
const gates = mapped.filter((place) => place.doors?.length)
const entrances = gates.flatMap((place) =>
  place.doors.map((door) => ({ place, door })),
)
for (const place of mapped)
  place.arrival = place.doors?.[0].spawn || nearest(place.center)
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
      door: returnGate?.door || selected.doors[0],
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
        faces.some(
          (face) =>
            face.p !== place &&
            ctx.isPointInPath(face.hit, x * ratio, y * ratio),
        ))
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
    if (d < 8 && (grid || scale >= 2)) {
      const [sx, sy] = screen(door.step)
      const bx = sx + (sx > width - 140 ? -92 : 92),
        by = sy - (grid ? 85 : 63)
      if (by < 16 || by > height - 30) continue
      line(
        [
          [sx, sy - (back || overhead ? 4 : scale * 4)],
          [bx, by],
        ],
        '#163b35',
        1.6,
      )
      ctx.beginPath()
      ctx.roundRect(bx - 41, by - 15, 82, 30, 7)
      ctx.fillStyle = '#132f30'
      ctx.fill()
      ctx.strokeStyle = '#fed889'
      ctx.lineWidth = 1.4
      ctx.stroke()
      ctx.fillStyle = '#ffdf96'
      ctx.font = 'bold 12px system-ui'
      ctx.textAlign = 'center'
      ctx.fillText('F · Forum', bx, by + 4)
      gateHits.unshift({ place, board: true, center: [bx, by] })
    }
  }
  if (
    !grid &&
    (nearbyGate !== closest || $('#enter').textContent === 'Enter')
  ) {
    $('#enter').textContent = closest
      ? 'E · Enter'
      : selected.doors
        ? 'Go to door'
        : 'Places'
    if (closest)
      $('#note').textContent =
        (closest.door.recorded ? 'Mapped' : 'Estimated') +
        ' door · ' +
        closest.place.name
    else if (selected.doors)
      $('#note').textContent = 'Click a door or press E to approach.'
    if ((nearbyGate?.place || selected) !== (closest?.place || selected))
      chat.visit(closest?.place || selected)
  }
  nearbyGate = closest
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
for (const [foot, points] of campus.paths)
  svg('polyline', {
    points: points.join(' '),
    fill: 'none',
    stroke: foot ? '#ede8cb' : '#b9c2b6',
    'stroke-width': foot ? 3 : 7,
  })
const footprints = new Map()
const entrancePicker = $('#entrancePicker')
function preview(place, door = place.doors?.[0]) {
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
  for (const [p, shape] of footprints)
    shape.classList.toggle('chosen', p === place)
  const isHere =
    place === selected &&
    (grid
      ? (returnGate?.door || selected.doors?.[0]) === door
      : distance(player, door?.spawn || place.arrival) < 6)
  $('#mapStatus').textContent = isHere
    ? 'Current location'
    : place.sheets.length
      ? 'Travel to entrance'
      : 'Outdoor destination'
  $('#travel').textContent = isHere ? 'Return' : 'Travel'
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
  })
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
  label.onclick = () => preview(place)
}
const here = svg('circle', {
  r: 13,
  fill: '#1a68bc',
  stroke: 'white',
  'stroke-width': 5,
  'pointer-events': 'none',
})
destination.onchange = () => preview(mapped[destination.selectedIndex])
entrancePicker.onchange = () => {
  const place = mapped[destination.selectedIndex]
  preview(place, place.doors[entrancePicker.selectedIndex])
}
$('#travel').onclick = () => {
  const place = mapped[destination.selectedIndex]
  mapDialog.close()
  if ($('#travel').textContent === 'Return') return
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
    selected.shape ? selected : redSquare,
    grid
      ? returnGate?.door
      : nearbyGate?.place === selected
        ? nearbyGate.door
        : undefined,
  )
  if (!point) $('#mapStatus').textContent = 'Unmapped interior · Travel to'
  mapDialog.showModal()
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
function stopGuide() {
  if (tour) {
    route = []
    pendingDoor = null
  }
  tour = null
  $('#guide').hidden = true
}
function guideMessage(text, done = false) {
  $('#resumeTrip').hidden = true
  $('#guide').hidden = false
  $('#guideLine').textContent = text
  $('#stopGuide').textContent = done ? 'Close' : 'Stop'
}
function startGuide(destination = null, door = null) {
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
    const door = tour.door || place.doors?.[0]
    tour.place = place
    tour.target = door?.step || place.arrival
    walk(tour.target)
    if (!route.length) {
      stopGuide()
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
  returnGate = place.doors ? { place, door: door || place.doors[0] } : null
  history.replaceState(null, '', '#' + place.id)
  chat.visit(place)
  const picker = $('select')
  picker.replaceChildren()
  for (const item of place.sheets)
    picker.add(
      new Option(
        (campus.illustrative ? 'Example ' : 'Plan · Sheet ') + item.page,
      ),
    )
  nearbyGate = null
  refreshCard()
  redraw()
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
          'e',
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
await session.start(explicitPlace)
requestAnimationFrame(animate)
