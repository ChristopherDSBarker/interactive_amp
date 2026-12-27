// Combat is attached to a world creature. The two attack clocks are independent.
export const creatureStats = {
  moss: [36, 8],
  bat: [38, 9],
  wisp: [42, 10],
  mimic: [54, 12],
  shard: [48, 11],
  'boss-1': [90, 18],
  'boss-2': [96, 19],
  'boss-3': [102, 20],
  'boss-4': [108, 21],
  'boss-5': [114, 22],
}
// Lock the encounter at first contact so a level-up or another viewer
// cannot refill a shared creature's health. The first three levels stay gentle.
export function encounterStats(kind, xp, starter = false) {
  if (starter) {
    const [max] = creatureStats[kind]
    return { starter, tier: 0, max, hp: max, damage: 6, interval: 3000 }
  }
  const boss = kind.startsWith('boss-')
  const tier = Math.min(boss ? 10 : 2, Math.floor(xp / 300))
  const [baseHp, baseHit] = creatureStats[kind]
  const max = Math.round(baseHp * (1 + tier * 0.18))
  const damage = baseHit + tier + Math.round(baseHit * tier * 0.04)
  return { tier, max, hp: max, damage, interval: boss ? 1800 - 45 * tier : 2400 }
}

export function enemySwing(mob, count) {
  const heavy = !mob.starter && count % 3 === 2
  return {
    heavy,
    damage: heavy ? Math.ceil(mob.damage * 1.6) : mob.damage,
    duration: mob.interval + (heavy ? 450 : 0),
  }
}
const tactics = { rush: [19, 0, 0], balance: [13, 4, 0], recover: [6, 8, 9] }
// Store the time each resource will be full. Reading the party on another
// screen never advances regeneration or causes a database write.
const pools = {
  player: { name: 'Player', maxHp: 100, mana: 40, stamina: 60 },
  partner: { name: 'Mop Tamer', maxHp: 80, mana: 60, stamina: 40 },
}
const rechargeMs = { mana: 400, stamina: 150 }
function available(member, id, stat, now) {
  const missing = Math.ceil(
    ((member[stat + 'FullAt'] || 0) - now) / rechargeMs[stat],
  )
  return pools[id][stat] - Math.max(0, missing)
}
function spend(member, stat, amount, now) {
  const key = stat + 'FullAt'
  member[key] = Math.max(now, member[key] || 0) + amount * rechargeMs[stat]
}
export function restoreParty(player) {
  player.hp = pools.player.maxHp
  player.partner = { hp: pools.partner.maxHp }
  delete player.manaFullAt
  delete player.staminaFullAt
}
export function partyState(player, now) {
  return Object.entries(pools).map(([id, pool]) => {
    const member = id === 'player' ? player : player.partner
    return {
      id,
      name: pool.name,
      hp: member.hp,
      maxHp: pool.maxHp,
      mana: available(member, id, 'mana', now),
      maxMana: pool.mana,
      stamina: available(member, id, 'stamina', now),
      maxStamina: pool.stamina,
    }
  })
}
export function skillState(player, now) {
  const [hero, ally] = partyState(player, now)
  return {
    defend: hero.mana >= 12,
    dodge: hero.stamina >= 16,
    skill:
      ally.hp > 0 &&
      ally.mana >= 20 &&
      (hero.hp < hero.maxHp || ally.hp < ally.maxHp),
  }
}
export function useSkill(player, command, now) {
  if (!skillState(player, now)[command]) return false
  if (command === 'skill') {
    const [hero, ally] = partyState(player, now)
    const target = hero.hp / hero.maxHp <= ally.hp / ally.maxHp ? hero : ally
    const heal = Math.min(25, target.maxHp - target.hp)
    const member = target.id === 'player' ? player : player.partner
    member.hp += heal
    spend(player.partner, 'mana', 20, now)
    player.event = target.name + ' · +' + heal + ' HP'
  } else if (command === 'defend') spend(player, 'mana', 12, now)
  else spend(player, 'stamina', 16, now)
  return true
}
export function strike(player, monster, now, allyInRange) {
  const [power, , heal] = tactics[player.tactic]
  player.hits++
  player.partner ??= { hp: pools.partner.maxHp }
  // Basic attacks remain available even when too tired to dodge.
  const [hero, ally] = partyState(player, now)
  spend(player, 'stamina', Math.min(6, hero.stamina), now)
  const combo =
    allyInRange && player.hits % 3 === 0 && ally.hp > 0 && ally.stamina >= 12
  if (combo) spend(player.partner, 'stamina', 12, now)
  player.combo = combo
  const damage = Math.min(
    monster.hp,
    power + Math.min(10, Math.floor(player.xp / 100)) + (combo ? 8 : 0),
  )
  monster.hp -= damage
  player.hp = Math.min(100, player.hp + heal)
  player.xp += 2
  player.lastHit = now
  player.uses[player.tactic]++
  if (player.status === 'playing') player.automatic++
  else player.manual++
  player.event =
    (combo ? 'Partner combo' : 'Strike') + ' · ' + damage + ' damage'
}
export function incomingHit(
  player,
  damageBeforeGuard,
  protection,
  allyInRange,
) {
  const guard = tactics[player.tactic][1]
  const damage = protection ? 0 : Math.max(0, damageBeforeGuard - guard)
  // A partner inside the attack radius takes half damage. Protection covers both.
  if (allyInRange)
    player.partner.hp = Math.max(0, player.partner.hp - Math.ceil(damage / 2))
  // The last standing companion can intercept lethal damage. Keep the
  // hero at one HP until the remaining party health is exhausted.
  const intercepted = Math.min(
    player.partner.hp,
    Math.max(0, damage - player.hp + 1),
  )
  player.partner.hp -= intercepted
  player.hp = Math.max(0, player.hp - damage + intercepted)
  player.event = intercepted
    ? 'Mop Tamer intercepted ' + intercepted + ' damage'
    : protection
      ? (protection === 'dodge' ? 'Dodged' : 'Blocked') + ' · No damage'
      : 'Enemy hit · −' + damage + ' HP'
  if (!player.hp) {
    player.status = 'down'
    player.event = 'Party defeated · XP saved.'
  }
}
export function reward(player, kind) {
  const bonus = kind.startsWith('boss-') ? 30 : 10
  player.xp += bonus
  // Each recent contributor earns salvage, including players on older saves.
  player.scrap = (player.scrap || 0) + (kind.startsWith('boss-') ? 3 : 1)
  if (player.hp > 0) player.hp = Math.min(100, player.hp + 18)
  if (player.hp > 0 && player.partner)
    player.partner.hp = Math.min(pools.partner.maxHp, player.partner.hp + 18)
  player.knowledge[kind] = (player.knowledge[kind] || 0) + 1
  if (player.hp > 0) player.event = 'Enemy defeated · +' + bonus + ' XP'
}
