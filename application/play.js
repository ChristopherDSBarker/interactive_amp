// Solo progress stays in the browser until the player enables a linked save.
const byId = (id) => document.getElementById(id)
const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
async function request(data) {
  const response = await fetch('/play', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(4500),
  })
  if (!response.ok) throw Error('Host unavailable')
  const result = await response.json()
  if (result.error) throw Error(result.error)
  return result
}
export function setupPlay({
  read,
  restore,
  render,
  guide,
  stop,
  places,
  resetKeys,
}) {
  const id = randomId(),
    panel = byId('playPanel'),
    status = byId('saveStatus')
  let online = false,
    peers = [],
    polling = false,
    syncing = false,
    blocked = false,
    restoring = false
  // Storage may be blocked or contain a partial record after an interrupted update.
  let storageAvailable = true
  function storage(method, ...args) {
    try {
      return localStorage[method](...args)
    } catch {
      storageAvailable = false
      return null
    }
  }
  let key = storage('getItem', 'plu-linked-key')
  if (key !== null && !/^[a-f0-9]{32}$/.test(key)) {
    key = null
    storage('removeItem', 'plu-linked-key')
  }
  function load() {
    try {
      const record = JSON.parse(storage('getItem', 'plu-progress') || 'null')
      if (
        !record ||
        !Number.isSafeInteger(record.revision) ||
        record.revision < 0
      )
        return null
      const s = record.state
      const place = places.find((p) => p.id === s.place)
      if (
        !place ||
        !Array.isArray(s.point) ||
        s.point.length !== 2 ||
        !s.point.every(Number.isFinite)
      )
        return null
      if (
        s.sheet === null
          ? !place.shape
          : !place.sheets.some((item) => item.slug === s.sheet)
      )
        return null
      return record
    } catch {
      return null
    }
  }
  let cached = load(),
    revision = cached?.revision || 0,
    last = '',
    dirty = !!cached?.dirty
  const say = (text) =>
    (status.textContent = storageAvailable
      ? text
      : 'Browser storage unavailable · Progress lasts for this tab only.')
  function linkChanged() {
    if (storage('getItem', 'plu-linked-key') === key) return false
    blocked = true
    say('Link changed in another tab. Reload to use the current save.')
    return true
  }
  function remember() {
    // Never let an older tab silently replace another device's linked record.
    if (linkChanged()) return
    const existing = load()
    if (key && existing?.revision > revision) {
      blocked = true
      say('Newer save available. Load the host save to continue.')
      return
    }
    storage('setItem', 'plu-progress', JSON.stringify(cached))
  }
  function capture() {
    if (restoring || blocked) return
    const state = read()
    if (!state) return
    const json = JSON.stringify(state)
    if (json === last) return
    byId('resumeTrip').hidden = true
    last = json
    dirty = !!key
    cached = { state, revision, dirty }
    remember()
    if (blocked) return
    say(key ? 'Waiting to sync…' : 'Saved on this device')
  }
  async function sync() {
    if (syncing || blocked || !key || !dirty || !cached) return
    if (linkChanged()) return
    syncing = true
    const snapshot = cached
    try {
      const result = await request({
        op: 'save',
        state: snapshot.state,
        key,
        revision,
      })
      if (result.conflict) {
        blocked = true
        say('Newer save on host. Load it to resume syncing.')
        return
      }
      revision = result.revision
      dirty = cached !== snapshot
      cached.revision = revision
      cached.dirty = dirty
      remember()
      if (blocked) return
      say(dirty ? 'Waiting to sync…' : 'Synced with host')
    } catch {
      say('Saved here · Retrying host sync')
    } finally {
      syncing = false
    }
  }
  async function resume(record, newKey) {
    if (!record?.state) throw Error('No saved trip yet.')
    restoring = true
    try {
      stop()
      await restore(record.state)
      revision = record.revision
      blocked = false
      last = JSON.stringify(read())
      dirty = !!record.dirty
      cached = { state: read(), revision, dirty }
      if (linkChanged())
        throw Error('Save link changed. Reload before continuing.')
      if (newKey) {
        key = newKey
        storage('setItem', 'plu-linked-key', key)
        storage('setItem', 'plu-progress', JSON.stringify(cached))
      } else remember()
      if (blocked) return
      say(key ? 'Linked save loaded' : 'Device save loaded')
    } finally {
      restoring = false
    }
  }
  let lastControllerPoll = 0
  function controllerPulse(time) {
    if (time - lastControllerPoll < 350) return
    lastControllerPoll = time
    poll(true)
  }
  async function poll(fromController = false) {
    if (!online || polling || (document.hidden && !fromController)) return
    const state = read()
    if (!state) return
    polling = true
    try {
      const data = await request({ op: 'play', id, state })
      if (!online || state.sheet !== read()?.sheet) return
      const changed =
        JSON.stringify(peers) !==
        JSON.stringify(
          data.peers.map((peer) => ({ ...peer, sheet: state.sheet })),
        )
      peers = data.peers.map((peer) => ({ ...peer, sheet: state.sheet }))
      byId('peerCount').textContent = data.count + ' in scene'
      byId('sessionInfo').textContent =
        'You · ' +
        data.tag +
        '   /   ' +
        data.count +
        (data.count === 1 ? ' other in this scene' : ' others in this scene')
      if (changed) render()
    } catch (error) {
      peers = []
      byId('sessionInfo').textContent = error.message + ' · Retrying'
      byId('peerCount').textContent = 'Retrying'
      render()
    } finally {
      polling = false
    }
  }
  byId('multiplayer').onclick = () => {
    online = !online
    byId('multiplayer').textContent = online ? 'Leave session' : 'Join session'
    byId('peerCount').textContent = online ? 'Joining…' : 'Solo'
    if (online) poll()
    else {
      request({ op: 'leave', id }).catch(() => {})
      peers = []
      byId('sessionInfo').textContent = 'Solo · Position sharing off'
      render()
    }
  }
  byId('playMenu').onclick = () => {
    resetKeys()
    capture()
    byId('loadHost').hidden = !key
    byId('pairCode').value = ''
    byId('newCode').textContent = ''
    const visited = read()?.stops || 0
    byId('guideStart').textContent =
      visited === 4
        ? 'Restart tour'
        : visited
          ? 'Resume tour'
          : 'Start auto tour'
    byId('tourProgress').textContent = visited + ' of 4 stops visited'
    panel.showModal()
  }
  byId('guideStart').onclick = () => {
    panel.close()
    guide()
  }
  function action(name, fn) {
    byId(name).onclick = async () => {
      if (linkChanged()) return
      if (syncing || restoring) {
        say('Save in progress · Try again shortly')
        return
      }
      const buttons = panel.querySelectorAll('.saves button')
      buttons.forEach((b) => (b.disabled = true))
      try {
        await fn()
      } catch (err) {
        say(err.message)
      } finally {
        buttons.forEach((b) => (b.disabled = false))
      }
    }
  }
  action('makeCode', async () => {
    if (!read()) throw Error('Wait for the location to load.')
    if (!key) {
      key = randomId()
      storage('setItem', 'plu-linked-key', key)
      revision = 0
      last = ''
    }
    byId('loadHost').hidden = false
    capture()
    await sync()
    if (blocked || dirty) return
    const result = await request({ op: 'code', key })
    if (!panel.open) return
    byId('newCode').textContent =
      result.code.match(/.{4}/g).join(' ') + ' · 5 min'
    say('Private one-use code · Keep it off chat')
  })
  action('loadHost', async () => {
    await resume(await request({ op: 'load', key }))
    panel.close()
  })
  action('useCode', async () => {
    const code = byId('pairCode').value.replace(/\s+/g, '').toUpperCase()
    if (!/^[A-F0-9]{12}$/.test(code))
      throw Error('Enter the 12-character code.')
    const result = await request({ op: 'pair', code })
    byId('resumeTrip').hidden = true
    await resume(result, result.key)
    byId('loadHost').hidden = false
    say('Linked to host')
    panel.close()
  })
  action('unlink', async () => {
    key = null
    storage('removeItem', 'plu-linked-key')
    blocked = false
    dirty = false
    revision = 0
    last = ''
    capture()
    byId('loadHost').hidden = true
    byId('newCode').textContent = ''
  })
  byId('unlink').hidden = !key
  panel.addEventListener('close', () => (byId('newCode').textContent = ''))
  async function start(explicit) {
    if (key && !dirty) {
      try {
        const remote = await request({ op: 'load', key })
        if (remote.state && remote.revision >= revision) {
          cached = remote
          revision = remote.revision
        }
      } catch {
        say('Host offline · Using device save')
      }
    }
    if (cached && (explicit === null || cached.state.place === explicit)) {
      try {
        await resume(cached)
      } catch {
        say('Saved point unavailable · At entrance')
      }
    } else if (cached) {
      // Opening a location link must not erase an earlier trip before movement.
      last = JSON.stringify(read())
      byId('resumeTrip').hidden = false
      byId('resumeTrip').textContent =
        'Resume ' + places.find((p) => p.id === cached.state.place)?.name
      const old = cached
      byId('resumeTrip').onclick = async () => {
        await resume(old)
        byId('resumeTrip').hidden = true
      }
    }
    capture()
    setInterval(() => {
      capture()
      sync()
      byId('unlink').hidden = !key
    }, 1500)
    setInterval(poll, 350)
    addEventListener('pagehide', () => {
      capture()
      if (online)
        navigator.sendBeacon(
          '/play',
          new Blob([JSON.stringify({ op: 'leave', id })], {
            type: 'application/json',
          }),
        )
    })
    document.addEventListener('visibilitychange', () => {
      capture()
      sync()
      poll()
    })
  }
  return {
    start,
    controllerPulse,
    peers: () => peers,
    sessionId: () => (online ? id : null),
  }
}
