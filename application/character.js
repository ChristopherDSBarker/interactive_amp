// The campus and controller use the same character key on this browser.
// Only a time-limited, single-use code is shown for linking another device.
const storageKey = 'forum-up-character'
export const foes = {
  wisp: ['Vault wisp', 'Dodge protects you against the next incoming hit.'],
  mimic: ['Locker mimic', 'Use partner heal to restore up to 25 HP.'],
  shard: [
    'Crystal crawler',
    'Use Defend during the enemy windup to block a hit.',
  ],
  moss: ['Moss drop', 'Use Guard to restore health between bosses.'],
  bat: ['Dusk bat', 'Rush can finish a weakened enemy before it counters.'],
  'boss-1': [
    'Elara Wildfang',
    'Every third strike can trigger a combo with a partner in reach.',
  ],
  'boss-2': [
    'Thalen Clockwork',
    'Guard blocks eight damage before health is lost.',
  ],
  'boss-3': [
    'Ryuen Storm Sage',
    'Defeating a creature restores up to 18 health.',
  ],
  'boss-4': ['Garrick Ironclad', 'Balanced attacks block four damage.'],
  'boss-5': ['Kai Shadow', 'Every 100 XP adds one attack power, up to ten.'],
}
export function foe(r) {
  return r.variant
}
export function level(r) {
  return Math.floor(r.xp / 100) + 1
}
export function connectCharacter(render, onError, presence, campus = false) {
  let id
  try {
    id = localStorage.getItem(storageKey)
  } catch {}
  if (!/^[a-f0-9]{32}$/.test(id)) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('')
    try {
      localStorage.setItem(storageKey, id)
    } catch {
      onError('Storage unavailable. Progress is limited to this tab.')
    }
  }
  // Broadcast a small read-only view. The manager fills in only when the
  // game is closed, so a slower manager poll cannot overwrite a live pose.
  let summaryChannel,
    summaryKey,
    lastUpdate = 0,
    lastSave = 0,
    lastPose
  function shareActivity(next, state) {
    if (!next.ownsScreen && campus) return
    // On a linked phone, the manager is the only local source of party updates.
    if (
      !campus &&
      next.navigation &&
      localStorage.getItem('campus-view-' + id) === next.navigation.stream
    )
      return
    const pose = next.ownsScreen ? state.pose : 'idle'
    const now = Date.now()
    if (summaryKey !== id) {
      summaryChannel?.close()
      summaryKey = id
      lastUpdate = lastSave = 0
      if (window.BroadcastChannel)
        summaryChannel = new BroadcastChannel('party-summary-' + id)
    }
    if (now - lastUpdate < 250 && lastPose === pose) return
    const snapshot = {
      at: now,
      pose,
      xp: next.xp,
      party: next.party,
      place: next.navigation?.place,
      mode: next.status,
      enemy: next.variant ? foes[next.variant]?.[0] : null,
      hits: next.hits,
      knowledge: next.knowledge,
    }
    summaryChannel?.postMessage(snapshot)
    if (now - lastSave >= 2000 || (!summaryChannel && now - lastSave >= 500)) {
      localStorage.setItem('party-summary-' + id, JSON.stringify(snapshot))
      lastSave = now
    }
    lastUpdate = now
    lastPose = pose
  }
  let activate = campus && !document.hidden
  // A visible window can keep document focus even after a second game
  // opens. Claim control once on real input, never on every heartbeat.
  if (campus) {
    const claim = () => {
      activate = true
    }
    for (const event of ['focus', 'keydown', 'pointerdown'])
      window.addEventListener(event, claim)
  }
  let lastPoll = 0
  let published,
    lastWake = 0
  // A detour to another tab can outlast the server's short game lease.
  // Wake only the previous source, never an arbitrary open campus.
  function reconnectView(next) {
    if (!window.BroadcastChannel) return
    try {
      const key = 'campus-view-' + next.id
      if (next.ownsScreen && published !== next.navigation.stream) {
        published = next.navigation.stream
        localStorage.setItem(key, published)
      }
      if (
        campus ||
        next.navigation ||
        document.hidden ||
        Date.now() - lastWake < 1000
      )
        return
      lastWake = Date.now()
      const stream = localStorage.getItem(key)
      if (!stream) return
      const wake = new BroadcastChannel('campus-view-' + stream)
      wake.postMessage({ type: 'pulse', stream, resume: true, at: lastWake })
      wake.close()
    } catch {
      // A storage-restricted controller can still use the network camera.
    }
  }
  let pending = Promise.resolve(),
    busy = 0
  function send(command, code) {
    if (!command && busy) return
    lastPoll = performance.now()
    busy++
    const current = id
    pending = pending
      .then(async () => {
        if (id !== current) return
        try {
          const state = presence?.()
          if (campus) {
            state.background = document.hidden
            state.activate = activate && !document.hidden
            activate = false
          }
          const res = await fetch('/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              op: 'patrol',
              id,
              command,
              code,
              state,
            }),
            signal: AbortSignal.timeout(3500),
          })
          if (!res.ok) throw Error('Character service unavailable.')
          const next = await res.json()
          if (next.error) throw Error(next.error)
          if (current !== id) return
          if (command === 'join') {
            id = next.id
            try {
              localStorage.setItem(storageKey, id)
            } catch {}
          }
          reconnectView(next)
          render(next, command)
          try {
            shareActivity(next, state)
          } catch {
            // Storage restrictions must not interrupt combat or movement.
          }
        } catch (e) {
          onError(e.message, command)
        }
      })
      .finally(() => busy--)
    return pending
  }
  addEventListener('storage', (e) => {
    if (e.key === storageKey && /^[a-f0-9]{32}$/.test(e.newValue)) {
      id = e.newValue
      send('load')
    }
  })
  // A tab switch is not a disconnect. A visible controller can drive the
  // linked campus while its own animation frames are suspended by the browser.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      activate = campus
      send()
    }
  })
  if (campus) addEventListener('pagehide', () => send('hide'))
  // A rendered frame can change many times between character polls.
  // Keep this path independent of saving, networking and React updates.
  send.publishPose = (pose, number, at) => {
    if (summaryKey === id)
      summaryChannel?.postMessage({ type: 'sprite-frame', pose, number, at })
  }
  send.poll = () => {
    if (performance.now() - lastPoll >= 90) send()
  }
  setInterval(() => {
    if (!document.hidden) send.poll()
  }, 50)
  send('load')
  return send
}

export const monsterPaths = {
  wisp: 'M32 2 Q28 22 53 20 Q72 68 32 54 Q-5 67 10 24 Q23 28 32 2 Z',
  mimic:
    'M5 20 L12 10 H52 L59 20 V56 H5 Z M6 44 H58 L48 50 L36 44 L27 50 L16 44 Z',
  shard: 'M3 37 L10 6 L23 19 L34 2 L46 20 L55 9 L61 41 L42 56 L15 52 Z',
  bat: 'M5 9 24 19Q32 16 40 19L59 9 54 35Q55 55 32 57Q9 55 10 35Z',
  moss: 'M4 51Q6 12 32 12T60 51L49 56 40 51 31 56 20 51 12 56Z',
  face: 'M19 30h7v10h-7zm19 0h7v10h-7zM28 43h8v3h-8z',
}

// Proximity alone never reveals a target. A manual fight remains active
// between attacks while the enemy's independent attack timer is running.
export function hasPartyTarget(state) {
  return !!state?.targetId
}
