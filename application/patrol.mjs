import { touchesTarget } from './combat-space.js'
import { respawnDelay, species } from './monsters.js'
import {
  partyState,
  skillState,
  useSkill,
  restoreParty,
  strike,
  incomingHit,
  reward,
  encounterStats,
  enemySwing,
} from './combat.js'
import { randomBytes, createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

export function createPatrols(db = new DatabaseSync(':memory:')) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS characters(owner TEXT PRIMARY KEY, data TEXT NOT NULL)',
  )
  const read = db.prepare('SELECT data FROM characters WHERE owner=?')
  const write = db.prepare('INSERT OR REPLACE INTO characters VALUES(?,?)')
  const links = new Map()
  const worlds = new Map()
  const digest = (id) => createHash('sha256').update(id).digest('hex')
  return function patrol(
    { id, command, code, state, screenFor },
    now = Date.now(),
  ) {
    for (const [key, link] of links) if (link.until <= now) links.delete(key)
    if (command === 'join') {
      const link = links.get(code)
      if (!link) return { error: 'Invalid or expired link code.' }
      links.delete(code)
      id = link.id
    }
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id))
      return { error: 'Invalid character key.' }
    const owner = digest(id)
    const saved = read.get(owner)
    const old = saved ? JSON.parse(saved.data) : {}
    // Import character progress without restoring an old scripted encounter.
    const r =
      old.worldVersion === 1
        ? old
        : {
            worldVersion: 1,
            xp: old.xp ?? 0,
            manual: old.manual ?? 0,
            automatic: old.automatic ?? 0,
            hits: (old.manual ?? 0) + (old.automatic ?? 0),
            uses: old.uses ?? { rush: 0, balance: 0, recover: 0 },
            hp: old.hp ?? 100,
            status: old.hp === 0 ? 'down' : 'manual',
            knowledge: old.knowledge ?? {},
            tactic: old.tactic ?? 'balance',
            revision: old.revision ?? 0,
            lastHit: 0,
            event: 'Explore campus or select a monster.',
          }
    r.partner ??= { hp: 80 }
    r.scrap ??= 0
    r.kits ??= 0
    r.coins ??= 0
    r.crafted ??= 0
    r.hotbar ??= ['defend', 'dodge', 'skill']
    if (
      command === 'hotbar' &&
      Array.isArray(code) &&
      code.length === 3 &&
      code.every((item) => ['defend', 'dodge', 'skill', ''].includes(item)) &&
      new Set(code.filter(Boolean)).size === code.filter(Boolean).length
    )
      r.hotbar = code
    // Resolve inventory changes against the latest saved balance, never a phone total.
    if (r.hp > 0) {
      if (command === 'craft' && r.scrap >= 3) {
        r.scrap -= 3
        r.kits++
        r.crafted++
        r.event = 'Crafted a field kit'
      } else if (command === 'sell' && r.kits > 0) {
        r.kits--
        r.coins += 5
        r.event = 'Sold a field kit · +5 coins'
      } else if (
        command === 'useKit' &&
        r.kits > 0 &&
        (r.hp < 100 || r.partner.hp < 80)
      ) {
        r.kits--
        r.hp = Math.min(100, r.hp + 25)
        r.partner.hp = Math.min(80, r.partner.hp + 25)
        r.event = 'Field kit · Restored up to 25 HP each'
      }
    }
    const screen = screenFor?.(id)
    const campus = !!screen && state?.screen === screen.owner
    const scene = screen?.scene || 'campus'
    // Only players who opted into the same multiplayer scene share combat.
    const scope = (screen?.shared ? 'public' : owner) + '/' + scene
    for (const [key, world] of worlds)
      if (world.expires <= now) worlds.delete(key)
    const world = worlds.get(scope) || { monsters: new Map() }
    if (screen) {
      world.expires = now + 60000
      worlds.set(scope, world)
    }
    const targets = world.monsters
    for (const [key, m] of targets)
      if ((m.until || m.lastSeen + 30000) <= now) targets.delete(key)
    const safeZone = !!screen?.atChapel
    const key = safeZone ? null : screen?.monsterId
    const travelling = !!(screen?.target || screen?.order?.command === 'walk')
    const stop =
      safeZone ||
      command === 'pause' ||
      command === 'stopWalk' ||
      (campus && state.interrupted)
    if (r.status === 'playing' && (!screen || !screen.auto || stop)) {
      r.status = 'manual'
      r.event = 'Manual control'
    }
    // Persist the deadline across reloads. Only the owning game can complete
    // automatic recovery so a phone poll cannot consume the chapel transfer.
    const respawning =
      r.status === 'down' &&
      screen &&
      (command === 'revive' || (campus && now >= r.respawnAt))
    if (respawning) {
      delete r.respawnAt
      screen.enemyAt = 0
      screen.attack = false
      screen.protection = null
      command = 'revive'
      restoreParty(r)
      r.status = 'manual'
      delete r.guardUntil
      delete r.healUntil
      r.returnToChapel = true
      r.event = 'Party restored · Ness Family Chapel'
    }
    // A restored HP bar does not confirm travel. Retry a missed order after
    // a dropped response or tab change until the game reports the chapel.
    if (campus && screen.atChapel) delete r.returnToChapel
    if (
      r.returnToChapel &&
      screen &&
      (respawning || (campus && !(screen.retryChapelAt > now)))
    ) {
      screen.order = { command: 'chapel' }
      screen.retryChapelAt = now + 3000
    }
    if (['rush', 'balance', 'recover'].includes(command)) r.tactic = command
    if (screen) {
      if (stop || travelling || screen.scope !== scope || screen.lock !== key) {
        screen.enemyAt = 0
        screen.swings = 0
        screen.protection = null
        screen.attack = false
        screen.scope = scope
        screen.lock = key
      }
      if (command === 'start' && !safeZone && r.hp > 0 && !r.returnToChapel)
        r.status = 'playing'
      screen.auto = r.status === 'playing'
      if (command === 'attack' && r.status === 'manual' && !travelling && key)
        screen.attack = true
    }
    const ambush =
      campus &&
      !stop &&
      screen.inside &&
      !screen.quarry?.startsWith('boss-') &&
      !screen.shared &&
      state.threat === true &&
      r.status === 'manual' &&
      command !== 'revive' &&
      touchesTarget(
        screen.position,
        screen.anchor,
        screen.quarry || '',
        screen.inside,
      )
    let mob = targets.get(key)
    const wanting =
      !!screen &&
      !r.returnToChapel &&
      !!key &&
      !!screen.quarry &&
      !travelling &&
      r.hp > 0 &&
      // A boss needs an explicit first strike. Auto may finish that fight.
      ((screen.auto && !screen.quarry.startsWith('boss-')) ||
        screen.attack ||
        !!screen.enemyAt ||
        ambush)
    if (wanting && !mob && screen.anchor) {
      mob = {
        kind: screen.quarry,
        ...encounterStats(
          screen.quarry,
          r.xp,
          scene === 'campus' && species.outside.includes(screen.quarry),
        ),
        lastSeen: now,
        anchor: screen.anchor,
        contributors: new Map(),
      }
      targets.set(key, mob)
    }
    // A wounded creature can roam again after everyone walks away.
    if (
      wanting &&
      mob &&
      !mob.until &&
      screen.anchor &&
      now - mob.lastSeen >= 1200
    )
      mob.anchor = screen.anchor
    const active = wanting && !!mob && !mob.until && !screen.blocked
    const close =
      active &&
      screen.ready === key &&
      touchesTarget(screen.position, mob.anchor, mob.kind, screen.inside)
    if (active) {
      mob.lastSeen = now
      if (close) {
        if (!screen.enemyAt) {
          screen.swings = 0
          screen.enemyAt = now + mob.interval
        }
        if (
          ['dodge', 'defend'].includes(command) &&
          !(r.guardUntil > now) &&
          useSkill(r, command, now)
        ) {
          screen.protection = command
          r.guardUntil = now + 3000
          if (command === 'dodge') r.dodges = (r.dodges || 0) + 1
          r.event = command === 'dodge' ? 'Dodge ready' : 'Guard raised'
        }
        if (
          command === 'skill' &&
          !(r.healUntil > now) &&
          useSkill(r, command, now)
        )
          r.healUntil = now + 8000
        const allyInRange = touchesTarget(
          screen.ally,
          mob.anchor,
          mob.kind,
          screen.inside,
        )
        // Only an in-range campus heartbeat can land damage. Extra phones
        // never advance either clock or accumulate hits while disconnected.
        if (campus && now >= screen.enemyAt) {
          incomingHit(
            r,
            enemySwing(mob, screen.swings).damage,
            screen.protection,
            allyInRange,
          )
          screen.swings++
          screen.protection = null
          screen.enemyAt = now + enemySwing(mob, screen.swings).duration
        }
        if (
          campus &&
          r.hp > 0 &&
          (screen.attack || screen.auto) &&
          now - r.lastHit >= (screen.auto ? 1200 : 400)
        ) {
          strike(r, mob, now, allyInRange)
          screen.attack = false
          mob.contributors.set(owner, now)
          if (mob.hp === 0) {
            mob.until = now + respawnDelay
            for (const [participant, when] of mob.contributors) {
              if (now - when > 15000) continue
              if (participant === owner) reward(r, mob.kind)
              else {
                const ally = JSON.parse(read.get(participant).data)
                reward(ally, mob.kind)
                ally.revision++
                write.run(participant, JSON.stringify(ally))
              }
            }
          }
        }
      }
    }
    if (screen && (!active || mob.until || !r.hp)) {
      screen.enemyAt = 0
      screen.attack = false
      screen.protection = null
    }
    const engaged = !!active && !mob.until && r.hp > 0
    const respawns = {},
      anchors = {}
    for (const [target, m] of targets) {
      if (m.until) respawns[target] = m.until
      else if (now - m.lastSeen < 1200) anchors[target] = m.anchor
    }
    let linkCode
    if (command === 'link') {
      for (const [k, v] of links) if (v.id === id) links.delete(k)
      linkCode = randomBytes(6).toString('hex')
      links.set(linkCode, { id, until: now + 300000 })
    }
    // Also schedule recovery for saves written before timed respawning.
    if (r.status === 'down') r.respawnAt ??= now + 3000
    if (JSON.stringify(r) !== saved?.data) {
      r.revision++
      write.run(owner, JSON.stringify(r))
    }
    return {
      ...r,
      respawnSeconds:
        r.status === 'down'
          ? Math.ceil(Math.max(0, r.respawnAt - now) / 1000)
          : null,
      party: partyState(r, now),
      skills: skillState(r, now),
      id,
      linkCode,
      travelling,
      respawns,
      anchors,
      shared: !!screen?.shared,
      targetId: engaged ? key : null,
      variant: engaged ? mob.kind : null,
      enemy: engaged ? mob.hp : 0,
      max: engaged ? mob.max : 1,
      ambush: !!ambush && engaged,
      tier: engaged ? mob.tier : null,
      swing: engaged && close ? enemySwing(mob, screen.swings) : null,
      safeZone,
      waitingForSpawn: !!screen && !safeZone && !key,
      engage: engaged && campus,
      approaching: engaged && !close,
      inRange: !!close && engaged,
      incoming:
        engaged && screen.enemyAt ? Math.max(0, screen.enemyAt - now) : null,
      protection: screen?.protection,
      guardWait: Math.max(0, Math.ceil(((r.guardUntil || 0) - now) / 1000)),
      healWait: Math.max(0, Math.ceil(((r.healUntil || 0) - now) / 1000)),
    }
  }
}
