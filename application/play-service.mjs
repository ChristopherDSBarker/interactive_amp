import { chapelSheet, species } from './monsters.js'
// Session IDs are temporary. Save keys are private and never appear in presence.
import { createPatrols } from './patrol.mjs'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, createHash } from 'node:crypto'

export function createPlayService(campus, filename = 'server/players.sqlite') {
  const db = new DatabaseSync(filename)
  const patrol = createPatrols(db)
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
  // One campus owns movement, combat and the camera for each character.
  const screens = new Map()
  function releaseScreen(id) {
    for (const viewer of screens.get(id)?.viewers || []) viewer.end()
    screens.delete(id)
  }
  const destinations = campus.places
    .filter((p) => p.shape)
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => String(a.name).localeCompare(b.name))
  function controller({ id, command, code, state }, now) {
    const result = {}
    if (!validKey(id)) return { error: 'Invalid character key.' }
    for (const [key, screen] of screens)
      if (screen.until <= now) releaseScreen(key)
    if (command === 'hide' && screens.get(id)?.owner === state?.screen)
      releaseScreen(id)
    let screen = screens.get(id)
    if (
      command !== 'hide' &&
      validKey(state?.screen) &&
      (screen?.owner === state.screen ||
        (!screen && command === 'resumeView') ||
        (!state.background && (!screen || state.focused || state.activate)))
    ) {
      if (screen?.owner !== state.screen) {
        releaseScreen(id)
        screen = {
          viewers: new Set(),
          owner: state.screen,
          stream: randomBytes(16).toString('hex'),
        }
        screens.set(id, screen)
      }
      screen.paired = !!state.paired
      screen.until = now + 3000
      screen.inside = state.inside === true
      screen.scene =
        screen.inside &&
        places
          .get(state.place)
          ?.sheets.some((item) => item.slug === state.scene)
          ? state.scene
          : 'campus'
      if (screen.inside && screen.scene === 'campus')
        return { error: 'Unknown interior. Reopen the campus.' }
      const member = players.get(state.session)
      screen.shared =
        !!member &&
        member.until > now &&
        (member.sheet || 'campus') === screen.scene
      const point = (p) =>
        Array.isArray(p) &&
        p.length === 2 &&
        p.every((v) => Number.isFinite(v) && Math.abs(v) < 2000)
          ? p
          : null
      screen.position = point(state.position)
      screen.ally = point(state.ally)
      screen.anchor = point(state.anchor)
      screen.ready = state.ready
      screen.quarry =
        (screen.inside ? species.inside : species.outside).includes(
          state.quarry,
        ) ||
        (typeof state.quarry === 'string' && /^boss-[1-5]$/.test(state.quarry))
          ? state.quarry
          : null
      screen.waitingForSpawn = state.monsterId === null
      screen.monsterId =
        typeof state.monsterId === 'string' &&
        state.monsterId.length <= 120 &&
        state.monsterId.startsWith(screen.scene + '-') &&
        /^[a-zA-Z0-9_.-]+-\d+$/.test(state.monsterId)
          ? state.monsterId
          : null
      const place = places.get(state.place)
      screen.atChapel =
        screen.inside &&
        chapelSheet(
          place,
          place?.sheets.find((s) => s.slug === screen.scene),
        )
      if (screen.atChapel) {
        // Ignore stale combat input even from a client still drawing the previous room.
        screen.monsterId = screen.ready = screen.quarry = null
        screen.waitingForSpawn = false
      }
      screen.place = places.get(state.place)?.name
      screen.target = places.get(state.target)?.name
      screen.blocked = !!state.blocked
      screen.failed = !!state.failed
      if (screen.order) {
        result.order = screen.order
        if (screen.order.command === 'walk')
          screen.target = places.get(screen.order.target)?.name
        delete screen.order
      }
    }
    // Never deliver a command meant for the old camera to a different tab.
    if (
      command &&
      state?.source &&
      state.source !== screen?.stream &&
      !['join', 'load', 'link'].includes(command)
    )
      return { error: 'Game view changed. Check the camera and try again.' }
    if (command === 'walk' || command === 'stopWalk') {
      if (!screen) return { error: 'Open the linked campus and try again.' }
      if (command === 'walk' && !places.get(code)?.shape)
        return { error: 'Choose a mapped destination.' }
      if (command === 'walk' && screen.blocked)
        return { error: 'Close the open campus dialog first.' }
      screen.order = { command, target: code }
    }
    if (
      !screen &&
      ['start', 'attack', 'revive', 'dodge', 'skill', 'defend'].includes(
        command,
      )
    )
      return { error: 'Open campus and controls together to play.' }
    const battle = patrol(
      { id, command, code, state, screenFor: (key) => screens.get(key) },
      now,
    )
    if (battle.error) return battle
    if (command === 'load' || command === 'join')
      result.destinations = destinations
    screen = screens.get(battle.id)
    if (screen) {
      result.ownsScreen = screen.owner === state?.screen
      // Deliver a newly scheduled transfer with the restored stats.
      if (result.ownsScreen && screen.order?.command === 'chapel') {
        result.order = screen.order
        delete screen.order
      }
      result.capture = result.ownsScreen && screen.viewers.size > 0
      const { place, target, blocked, failed } = screen
      result.navigation = {
        stream: screen.stream,
        paired: screen.paired,
        place,
        target,
        blocked,
        failed,
        pending: !!screen.order,
      }
    }
    return { ...battle, ...result }
  }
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
    { op, key, id, state, revision, code, command },
    address,
    now = Date.now(),
  ) {
    if (op === 'patrol') return controller({ id, command, code, state }, now)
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
  // A live response belongs to one screen lease. Drop late frames instead
  // of accumulating playback delay. Never put credentials into a URL.
  async function cameraUpload(req, res) {
    const chunks = []
    let length = 0
    for await (const part of req) {
      length += part.length
      if (length > 128 * 1024) throw Error()
      chunks.push(part)
    }
    const body = Buffer.concat(chunks)
    const screen = screens.get(body.toString('utf8', 0, 32))
    if (
      !screen ||
      screen.until <= Date.now() ||
      screen.owner !== body.toString('utf8', 32, 64) ||
      screen.stream !== body.toString('utf8', 64, 96) ||
      body[100] !== 255 ||
      body[101] !== 216
    )
      throw Error()
    const frame = body.readUInt32BE(96)
    if (frame > (screen.lastFrame || 0)) {
      screen.lastFrame = frame
      // Network order: byte count, game frame number, JPEG payload.
      body.writeUInt32BE(body.length - 100, 92)
      for (const viewer of screen.viewers) {
        if (!viewer.writableNeedDrain && !viewer.destroyed)
          viewer.write(body.subarray(92))
      }
    }
    res.writeHead(204)
    res.end()
  }
  async function handle(req, res) {
    if (
      req.method !== 'POST' ||
      req.headers.origin !== 'http://' + req.headers.host
    )
      throw Error()
    res.setHeader('Cache-Control', 'no-store')
    if (req.headers['content-type'] === 'application/octet-stream')
      return cameraUpload(req, res)
    if (req.headers['content-type'] !== 'application/json') throw Error()
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 2048) throw Error()
    }
    const data = JSON.parse(body)
    if (data.op === 'watchCamera') {
      const screen = screens.get(data.id)
      if (
        !screen ||
        screen.stream !== data.stream ||
        screen.until <= Date.now() ||
        screen.viewers.size >= 5
      )
        throw Error()
      screen.viewers.add(res)
      res.on('close', () => screen.viewers.delete(res))
      const expiry = setInterval(() => {
        if (screen.until <= Date.now() || screens.get(data.id) !== screen)
          res.end()
      }, 1000)
      res.on('close', () => clearInterval(expiry))
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
      res.flushHeaders()
      return
    }
    const result = act(data, req.socket.remoteAddress)
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
  }
  return { handle, act, close: () => db.close() }
}
