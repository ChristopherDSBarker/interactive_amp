// Ground circles use map units. Camera zoom and rotation never affect damage.
export function hitbox(kind, inside) {
  const unit = inside ? 0.5 : 1
  const body = 2 * unit
  const target = (kind.startsWith('boss-') ? 4 : 2) * unit
  const swing = 4 * unit
  return { body, target, swing, reach: body + swing + target }
}
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
export function touchesTarget(from, to, kind, inside) {
  return (
    !!from && !!to && distance(from, to) <= hitbox(kind, inside).reach + 1e-6
  )
}

// Test all cells crossed by a local movement or attack, including corners.
export function clearSegment(a, b, open) {
  const steps = Math.ceil(distance(a, b) * 5) || 1
  let previous = a
  for (let i = 0; i <= steps; i++) {
    const p = a.map((v, k) => v + ((b[k] - v) * i) / steps)
    if (!open(p)) return false
    if (
      Math.round(previous[0]) !== Math.round(p[0]) &&
      Math.round(previous[1]) !== Math.round(p[1]) &&
      (!open([previous[0], p[1]]) || !open([p[0], previous[1]]))
    )
      return false
    previous = p
  }
  return true
}

// Pick a stable side when entering melee. Try a bend around the enemy if
// the direct path would cut through it. Keep the original route in tight rooms.
export function flankRoute({
  from,
  target,
  hero,
  kind,
  inside,
  project,
  inverse,
  open,
}) {
  const { reach, body, target: radius } = hitbox(kind, inside)
  const center = project(target)
  const offset = (x, y) =>
    inverse([center[0] + x * reach, center[1] + y * reach])
  const factor = (1 / distance(offset(1, 0), target)) * reach
  const side = Math.sign(project(hero || from)[0] - center[0]) || 1
  const preferred = hero ? -side : side
  let best = null,
    score = Infinity
  for (const sign of [preferred, -preferred]) {
    for (const angle of [0, 0.35, -0.35, 0.7, -0.7, 1, -1]) {
      const raw = offset(sign * Math.cos(angle), Math.sin(angle))
      const length = distance(raw, target)
      const end = raw.map(
        (v, k) => target[k] + ((v - target[k]) * reach * 0.97) / length,
      )
      const lateral = Math.abs(project(end)[0] - center[0])
      if (
        hero &&
        (distance(end, hero) < body * 2 ||
          Math.abs(project(end)[0] - project(hero)[0]) < reach * factor * 0.95)
      )
        continue
      if (!clearSegment(end, target, open)) continue
      const avoid = (p) =>
        open(p) &&
        distance(p, target) >=
          Math.min(distance(from, target), radius + body) - 1e-6 &&
        (!hero ||
          distance(p, hero) >= Math.min(distance(from, hero), body * 2) - 1e-6)
      for (const bend of [
        null,
        offset(0, 1.1),
        offset(0, -1.1),
        offset(sign * factor, 0.75),
        offset(sign * factor, -0.75),
      ]) {
        const length = bend
          ? distance(from, bend) + distance(bend, end)
          : distance(from, end)
        const cost =
          length +
          (reach * factor - lateral) * 3 +
          (sign === preferred ? 0 : reach)
        if (cost >= score) continue
        if (bend && !clearSegment(from, bend, avoid)) continue
        if (!clearSegment(bend || from, end, avoid)) continue
        score = cost
        best = bend ? [bend, end] : [end]
      }
    }
  }
  if (best || !hero) return best
  // The opposite side may be inside a wall. Hold a supporting position
  // behind the player instead. This does not extend the ally's attack reach.
  const [hx, hy] = project(hero)
  for (const depth of [0, 0.55, -0.55, 1, -1]) {
    const end = inverse([hx + side * factor * reach * 1.45, hy + depth * reach])
    const safe = (p) =>
      open(p) &&
      distance(p, target) >=
        Math.min(distance(from, target), radius + body) - 1e-6 &&
      distance(p, hero) >= Math.min(distance(from, hero), body * 2) - 1e-6
    if (clearSegment(from, end, safe)) return [end]
    for (const turn of [-1, 1]) {
      const bend = inverse([hx, hy + reach * turn])
      if (clearSegment(from, bend, safe) && clearSegment(bend, end, safe))
        return [bend, end]
    }
  }
  return null
}
