// One population per scene. Spawning and respawning never depend on combat input.
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const species = {
  outside: ['moss', 'bat'],
  inside: ['wisp', 'mimic', 'shard'],
}
export const respawnDelay = 30000

// A daily layout is repeatable across tabs. Each floor has its own sequence,
// so visiting rooms in a different order cannot change their occupants.
export function sceneRandom(scene, day = Math.floor(Date.now() / 86400000)) {
  let seed = day + 1
  for (const letter of scene)
    seed = (seed * 131 + letter.charCodeAt(0)) % 2147483647
  return () => (seed = ((seed || 1) * 16807) % 2147483647) / 2147483647
}

export function populate({
  bounds,
  area,
  inside = false,
  reserved = [],
  starts = [],
  clear = () => true,
  random = Math.random,
}) {
  const [left, top, right, bottom] = bounds
  const spacing = inside ? 21 : 43
  const pool = inside ? species.inside : species.outside
  const homes = []
  const buckets = new Map()
  const key = (x, y) => x + ':' + y
  function near(point, radius) {
    const x = Math.floor(point[0] / spacing),
      y = Math.floor(point[1] / spacing)
    const span = Math.ceil(radius / spacing)
    const result = []
    for (let a = x - span; a <= x + span; a++)
      for (let b = y - span; b <= y + span; b++) {
        for (const m of buckets.get(key(a, b)) || [])
          if (distance(m.home, point) <= radius) result.push(m)
      }
    return result
  }
  const safe = (p) =>
    reserved.every(([point, radius]) => distance(point, p) >= radius)
  function add(home, zone, gap = spacing * 0.68, narrow = false) {
    if (
      zone < 0 ||
      !Number.isInteger(zone) ||
      (!narrow && !clear(home)) ||
      !safe(home) ||
      near(home, gap).some((m) => m.zone === zone)
    )
      return false
    const lane = random() < 0.5 ? [1, 0] : [0, 1]
    const options = [lane, [lane[1], lane[0]]]
    let delta = [0, 0]
    // A short straight patrol can never cut a corner or cross a wall.
    for (const axis of options) {
      let n = 0
      for (let step = 1; step <= (inside ? 2 : 4); step++) {
        const ends = [-step, step].map((d) =>
          home.map((v, i) => v + axis[i] * d),
        )
        if (ends.some((p) => area(p) !== zone || !clear(p) || !safe(p))) break
        n = step
      }
      if (n > 0) {
        delta = axis.map((v) => v * n)
        break
      }
    }
    const m = {
      id: homes.length,
      home,
      zone,
      delta,
      phase: random() * Math.PI * 2,
      speed: 0.38 + random() * 0.32,
      kind: pool[Math.floor(random() * pool.length)],
      until: 0,
    }
    const k = key(Math.floor(home[0] / spacing), Math.floor(home[1] / spacing))
    if (!buckets.has(k)) buckets.set(k, [])
    buckets.get(k).push(m)
    homes.push(m)
    return true
  }
  // Populate each connected entrance area first, including small side rooms.
  for (const origin of starts) {
    const zone = area(origin)
    if (!(zone >= 0)) continue
    if (near(origin, spacing * 0.8).some((m) => m.zone === zone)) continue
    const offset = random() * 2 * Math.PI
    // Only relax wall clearance for narrow rooms with no open centre.
    search: for (const narrow of inside ? [false, true] : [false])
      for (let r = Math.floor(spacing * 0.7); r >= 1; r--) {
        for (let n = 0; n < r * 7; n++) {
          const angle = offset + (n * 2 * Math.PI) / (r * 7)
          const p = [
            origin[0] + Math.round(Math.cos(angle) * r),
            origin[1] + Math.round(Math.sin(angle) * r),
          ]
          if (area(p) === zone && add(p, zone, spacing * 0.52, narrow))
            break search
        }
      }
  }
  for (let x = left; x < right; x += spacing)
    for (let y = top; y < bottom; y += spacing) {
      for (let attempt = 0; attempt < 16; attempt++) {
        const p = [
          x + Math.floor(random() * spacing),
          y + Math.floor(random() * spacing),
        ]
        if (p[0] >= right || p[1] >= bottom) continue
        if (add(p, area(p))) break
      }
    }
  // Sample existing homes without changing the layout or spatial index.
  const candidates = homes.slice()
  for (let i = 0; i < Math.floor(homes.length / 24); i++) {
    const [boss] = candidates.splice(
      Math.floor(random() * candidates.length),
      1,
    )
    boss.kind = 'boss-' + (1 + (i % 5))
  }
  return { homes, near, pool }
}
export function position(m, time) {
  const fraction = Math.sin(m.phase + time * 0.001 * m.speed)
  return m.home.map((v, i) => v + m.delta[i] * fraction)
}
export function living(m, time) {
  if (time < m.until) return false
  if (m.until) {
    m.until = 0
  }
  return true
}

// The fourth drawing represents the third floor. Share this boundary
// between the renderer and the game service, including generated interiors.
export const chapelBuilding = 407138644
export const chapelIndex = 3
export function chapelSheet(place, sheet) {
  return (
    place?.id === chapelBuilding &&
    !!sheet &&
    place.sheets[chapelIndex] === sheet
  )
}

export function populateFloor(rows, zones, area, place, sheet, desks, random) {
  if (chapelSheet(place, sheet)) return { homes: [], near: () => [], pool: [] }
  const exit = sheet.exit
  const valid = ([x, y]) => rows[y]?.[x] === '1'
  return populate({
    inside: true,
    random,
    bounds: [0, 0, rows[0].length, rows.length],
    area: (p) => (valid(p) ? area(p) : -1),
    clear: ([x, y]) =>
      valid([x - 1, y]) &&
      valid([x + 1, y]) &&
      valid([x, y - 1]) &&
      valid([x, y + 1]),
    starts: zones.map((z) => z.spawn),
    reserved: [
      [exit.step, 4],
      [exit.spawn, 3],
      ...desks.map((d) => [d.point, 4]),
    ],
  })
}
