// Session IDs are temporary. Save keys are private and never appear in presence.
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, createHash } from 'node:crypto'

export function createPlayService(campus, filename = 'server/players.sqlite') {
  const db = new DatabaseSync(filename)
  db.exec(
    'CREATE TABLE IF NOT EXISTS saves(owner TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL)',
  )
  const read = db.prepare('SELECT revision,data FROM saves WHERE owner=?')
  const write = db.prepare(
    'INSERT INTO saves VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET revision=excluded.revision,data=excluded.data WHERE saves.revision=excluded.revision-1',
  )
  const players = new Map(),
    codes = new Map(),
    failures = new Map()
  const places = new Map(campus.places.map((p) => [p.id, p]))
  const digest = (value) => createHash('sha256').update(value).digest('hex')
  const validKey = (key) =>
    typeof key === 'string' && /^[a-f0-9]{32}$/.test(key)
  function valid(s) {
    const place = places.get(s?.place)
    if (
      !place ||
      !Array.isArray(s.point) ||
      s.point.length !== 2 ||
      !s.point.every((v) => Number.isFinite(v) && Math.abs(v) < 1000)
    )
      return false
    return (
      (s.sheet === null
        ? !!place.shape
        : place.sheets.some((item) => item.slug === s.sheet)) &&
      (s.door === null || (Number.isInteger(s.door) && !!place.doors?.[s.door]))
    )
  }
  function act(
    { op, key, id, state, revision, code },
    address,
    now = Date.now(),
  ) {
    for (const map of [players, codes, failures])
      for (const [k, v] of map) if (v.until <= now) map.delete(k)
    if (op === 'leave' && validKey(id)) {
      players.delete(id)
      return {}
    }
    if (op === 'play' && validKey(id) && valid(state)) {
      if (players.size >= 64 && !players.has(id)) return { error: 'Room full' }
      const { point, place, sheet } = state
      const tag = digest(id).slice(0, 5).toUpperCase()
      players.set(id, { until: now + 6000, tag, point, place, sheet })
      const nearby = [...players.values()].filter(
        (p) => p.tag !== tag && p.sheet === sheet,
      )
      const distance = (p) =>
        Math.hypot(p.point[0] - point[0], p.point[1] - point[1])
      return {
        tag,
        count: nearby.length,
        peers: nearby
          .sort((a, b) => distance(a) - distance(b))
          .slice(0, 16)
          .map(({ tag, point, place }) => ({ tag, point, place })),
      }
    }
    if (op === 'pair') {
      const misses = failures.get(address)?.count || 0
      if (misses >= 8) return { error: 'Try again in a minute.' }
      const match = codes.get(code)
      if (!match) {
        failures.set(address, { count: misses + 1, until: now + 60000 })
        return { error: 'Invalid or expired code.' }
      }
      codes.delete(code)
      return {
        key: match.key,
        ...act({ op: 'load', key: match.key }, address, now),
      }
    }
    if (!validKey(key)) throw Error()
    const owner = digest(key)
    const row = read.get(owner)
    if (op === 'load')
      return row
        ? { revision: row.revision, state: JSON.parse(row.data) }
        : { revision: 0 }
    if (op === 'code' && row) {
      for (const [k, v] of codes) if (v.key === key) codes.delete(k)
      const token = randomBytes(6).toString('hex').toUpperCase()
      codes.set(token, { key, until: now + 300000 })
      return { code: token }
    }
    if (op === 'save' && valid(state) && Number.isSafeInteger(revision)) {
      if ((row?.revision || 0) !== revision) return { conflict: true }
      const result = write.run(owner, revision + 1, JSON.stringify(state))
      return result.changes ? { revision: revision + 1 } : { conflict: true }
    }
    throw Error()
  }
  async function handle(req, res) {
    if (
      req.method !== 'POST' ||
      req.headers.origin !== 'http://' + req.headers.host ||
      req.headers['content-type'] !== 'application/json'
    )
      throw Error()
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 2048) throw Error()
    }
    const result = act(JSON.parse(body), req.socket.remoteAddress)
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
  }
  return { handle, act, close: () => db.close() }
}
