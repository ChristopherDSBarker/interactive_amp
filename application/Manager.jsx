import { extractPose } from './camera-pose.js'
import {
  connectCharacter,
  hasPartyTarget,
  foe,
  foes,
  level,
} from './character.js'
import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Button,
  LinearProgress,
  ThemeProvider,
  createTheme,
} from '@mui/material'

const bosses = [
  'Elara Wildfang',
  'Thalen Clockwork',
  'Ryuen Storm Sage',
  'Garrick Ironclad',
  'Kai Shadow',
]
const theme = createTheme({
  palette: { mode: 'dark', primary: { main: '#ffcf70' } },
  typography: {
    fontFamily: 'system-ui',
    button: { textTransform: 'none', fontWeight: 750 },
  },
})
function Actor({ name, scale, playing }) {
  return (
    <div className={'actor ' + name} style={{ '--scale': scale }}>
      <div
        className={playing ? 'strike' : ''}
        style={{ backgroundImage: 'url(/cast/' + name + '.png)' }}
      />
    </div>
  )
}
// The relay streams length-prefixed images independently of game commands.
// A slow decoder keeps only the newest pending image.
async function networkView(owner, stream, signal, show) {
  const response = await fetch('/play', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'watchCamera', id: owner, stream }),
    signal,
  })
  if (!response.ok) throw Error('Camera unavailable')
  const reader = response.body.getReader()
  let bytes = new Uint8Array(0),
    pending,
    decoding = false
  async function decode() {
    if (decoding) return
    decoding = true
    try {
      while (pending && !signal.aborted) {
        const current = pending
        pending = null
        const { jpeg, pose } = extractPose(current.bytes)
        const image = await createImageBitmap(
          new Blob([jpeg], { type: 'image/jpeg' }),
        )
        try {
          if (!signal.aborted) show(image, current.frame, pose)
        } finally {
          image.close()
        }
      }
    } catch {
      // Skip a bad image and let the next complete frame recover the view.
    } finally {
      decoding = false
    }
  }
  while (!signal.aborted) {
    const { value, done } = await reader.read()
    if (done) break
    const joined = new Uint8Array(bytes.length + value.length)
    joined.set(bytes)
    joined.set(value, bytes.length)
    bytes = joined
    while (bytes.length >= 8) {
      const header = new DataView(bytes.buffer, bytes.byteOffset)
      const size = header.getUint32(0)
      if (size > 131072) throw Error('Invalid frame')
      if (bytes.length < size + 8) break
      pending = {
        bytes: bytes.subarray(8, 8 + size),
        frame: header.getUint32(4),
      }
      bytes = bytes.subarray(8 + size)
    }
    if (pending) decode()
  }
}

// Keep frames off the character polling queue. The channel belongs to
// one game tab and is replaced whenever the controller changes source.
function CampusCamera({ stream, watch, owner }) {
  const surface = useRef(null)
  const [expanded, setExpanded] = useState(false)
  const [ready, setReady] = useState(false)
  const [stalled, setStalled] = useState(false)
  const large = useRef(false)
  large.current = expanded
  const lastDraw = useRef(0)
  const [metrics, setMetrics] = useState('Connecting…')
  function paint(image) {
    const canvas = surface.current
    if (!canvas) return
    const width = image.width,
      height = image.height
    if (!width || !height) return
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      canvas.style.setProperty('--scene-aspect', String(width / height))
    }
    // Hand the frame to the compositor without copying it through a 2D canvas.
    const renderer = canvas.getContext('bitmaprenderer')
    if (renderer) renderer.transferFromImageBitmap(image)
    else {
      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, width, height)
      ctx.drawImage(image, 0, 0)
    }
    lastDraw.current = performance.now()
    setReady(true)
    setStalled(false)
  }
  useEffect(() => {
    if (!expanded) return
    const close = (e) => {
      if (e.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [expanded])
  useEffect(() => {
    if (!stream) return
    const channel = window.BroadcastChannel
      ? new BroadcastChannel('campus-view-' + stream)
      : null
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    let animation,
      lastPulse = 0,
      ack = 0,
      broker,
      port,
      connected = false,
      connectedAt = 0
    let start = 0,
      first = 0,
      count = 0,
      longest = 0,
      delay = 0,
      mode = '',
      lastNumber = 0
    let relay,
      lastDirect = 0,
      lastAttempt = 0
    let started = performance.now()
    function stopRelay() {
      relay?.abort()
      relay = null
    }
    const remoteSprite = window.BroadcastChannel
      ? new BroadcastChannel('party-summary-' + owner)
      : null
    function display(image, number, source, age, pose) {
      const now = performance.now()
      if (number <= lastNumber) return
      lastNumber = number
      if (mode !== source) {
        mode = source
        count = 0
        longest = delay = 0
        setMetrics(source + ' · Measuring…')
      }
      if (!count) {
        first = number
        start = now
      } else longest = Math.max(longest, now - lastDraw.current)
      paint(image)
      // Never compare wall clocks across devices. Measure local delivery after decoding.
      if (pose)
        remoteSprite?.postMessage({
          type: 'sprite-frame',
          number,
          pose,
          network: true,
          at: performance.timeOrigin + now,
        })
      count++
      delay += Math.max(0, age)
      if (now - start >= 3000) {
        const rate = (n) => Math.round((n * 1000) / (now - start))
        setMetrics(
          source +
            ' · Game ' +
            rate(number - first) +
            ' fps · Manager ' +
            rate(count - 1) +
            ' fps' +
            (source === 'Direct'
              ? ' · Mean transfer ' + Math.round(delay / count) + ' ms'
              : '') +
            ' · Longest gap ' +
            Math.round(longest) +
            ' ms',
        )
        count = 0
        longest = delay = 0
      }
    }
    function visibility() {
      if (document.hidden) stopRelay()
      started = performance.now()
      count = longest = delay = 0
    }
    document.addEventListener('visibilitychange', visibility)
    function pulse(now) {
      animation = requestAnimationFrame(pulse)
      if (document.hidden) return
      const elapsed = now - Math.max(lastDraw.current, started)
      if (watch && elapsed > 1000) setStalled(true)
      if (relay && elapsed > 2000 && now - lastAttempt > 2000) stopRelay()
      if (
        watch &&
        !relay &&
        now - Math.max(started, lastDirect) > (lastDirect ? 125 : 240) &&
        (!lastAttempt || now - lastAttempt > 1000)
      ) {
        lastAttempt = now
        const request = new AbortController()
        relay = request
        networkView(owner, stream, request.signal, (image, n, pose) =>
          display(image, n, 'Network', 0, pose),
        )
          .catch(() => {})
          .finally(() => {
            if (relay === request) stopRelay()
          })
      }
      if (!channel || now - lastPulse < (watch ? 12 : 30)) return
      if (
        connected &&
        now - Math.max(connectedAt, lastDirect, started) > 100 &&
        watch
      )
        connected = false
      lastPulse = now
      const link = connected ? port : channel
      link.postMessage({
        type: 'pulse',
        stream,
        id,
        watch,
        large: large.current,
        ack,
        at: Date.now(),
      })
    }
    function receive({ data }) {
      if (data?.type === 'connected') {
        connected = true
        connectedAt = performance.now()
        return
      }
      if (data?.type !== 'frame' || !data.image?.close) return
      try {
        if (
          !watch ||
          document.hidden ||
          data.stream !== stream ||
          data.id !== id ||
          data.frame <= ack
        )
          return
        ack = data.frame
        if (connected) port.postMessage({ type: 'ack', id, frame: ack })
        const now = performance.now()
        const age = now + performance.timeOrigin - data.at
        if (age > 200) return
        lastDirect = now
        stopRelay()
        display(data.image, data.frame, 'Direct', age)
      } finally {
        data.image.close()
      }
    }
    if (channel) channel.onmessage = receive
    if (channel && window.SharedWorker) {
      try {
        broker = new SharedWorker('/camera-link.js', stream)
        const link = new MessageChannel()
        port = link.port1
        port.onmessage = receive
        broker.port.postMessage('viewer', [link.port2])
      } catch {
        /* Use the same-origin broadcast fallback. */
      }
    }
    animation = requestAnimationFrame(pulse)
    return () => {
      cancelAnimationFrame(animation)
      remoteSprite?.close()
      channel?.close()
      port?.close()
      broker?.port.close()
      stopRelay()
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [stream, watch, owner])
  if (!watch) return null
  return (
    <>
      <div className={'camera' + (expanded ? ' expanded' : '')}>
        <canvas
          ref={surface}
          role="img"
          aria-label="Live campus camera"
          hidden={!ready}
        />
        {(!ready || stalled) && (
          <span role="status">
            {!stream
              ? 'Campus offline'
              : stalled
                ? 'Reconnecting…'
                : 'Connecting…'}
          </span>
        )}
        {ready && (
          <button
            className="expandCamera"
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Restore' : 'Expand'}
          </button>
        )}
      </div>
      <div className="streamStats">
        <strong>Live performance</strong>
        <output>
          {!stream ? 'Campus offline' : stalled ? 'Camera stalled' : metrics}
        </output>
      </div>
      <iframe
        className="forumSprite"
        title="Live forum sprite"
        src={
          location.port === '4182'
            ? '/forum/#sprite'
            : 'http://127.0.0.1:4180/#sprite'
        }
      />
    </>
  )
}

function PartyMember({ member }) {
  const { name, id } = member
  return (
    <article className={'partyMember ' + id} aria-label={name}>
      <div className="memberTitle">
        <img src={'/cast/' + id + '-portrait.png'} alt="" />
        <strong>{name}</strong>
      </div>
      {[
        ['HP', member.hp, member.maxHp, 'health'],
        ['Mana', member.mana, member.maxMana, 'mana'],
        ['Stamina', member.stamina, member.maxStamina, 'stamina'],
      ].map(([label, value, max, stat]) => (
        <div key={stat} className={'resource ' + stat}>
          <div>
            <b>{label}</b>
            <span>
              {value}/{max}
            </span>
          </div>
          <progress aria-label={name + ' ' + label} value={value} max={max} />
        </div>
      ))}
      {!member.hp && <strong>Down</strong>}
    </article>
  )
}
function Roster() {
  const [index, select] = useState(0),
    [motion, setMotion] = useState('idle')
  const name =
    index === 0 ? 'player' : index === 1 ? 'partner' : 'boss-' + (index - 1)
  return (
    <details className="roster">
      <summary>Character roster · 7</summary>
      <label>
        Character{' '}
        <select
          value={index}
          onChange={(e) => {
            select(Number(e.target.value))
            setMotion('idle')
          }}
        >
          {['Player', 'Mop Tamer', ...bosses].map((title, i) => (
            <option key={title} value={i}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <div className={'stage ' + motion}>
        <img
          loading="lazy"
          alt="Dialogue portrait"
          src={'/cast/' + name + '-portrait.png'}
        />
        <Actor
          name={name}
          scale={index < 2 ? 0.72 : 1.4}
          playing={motion === 'attack'}
        />
      </div>
      <div className="tactics">
        {['idle', 'walk', 'attack', ...(index < 2 ? ['run', 'jump'] : [])].map(
          (move) => (
            <Button
              key={move}
              aria-pressed={motion === move}
              variant={motion === move ? 'contained' : 'outlined'}
              onClick={() => setMotion(move)}
            >
              {move}
            </Button>
          ),
        )}
      </div>
    </details>
  )
}
function App() {
  const [r, setRoom] = useState(null),
    [error, setError] = useState(''),
    [code, setCode] = useState(''),
    [invite, setInvite] = useState('')
  const [places, setPlaces] = useState([])
  const [destination, choose] = useState('')
  const [watch, setWatch] = useState(true)
  const send = useRef(null)
  const embedded = window !== window.top && location.hash !== '#demo'
  const paired = window !== window.top && !embedded
  const [history, setHistory] = useState([])
  const previous = useRef(null)
  useEffect(() => {
    send.current = connectCharacter(
      (next, command) => {
        const before = previous.current
        if (before?.id !== next.id || next.hits < before.hits) setHistory([])
        else if (next.event !== before.event || next.hits > before.hits) {
          setHistory((lines) => [next.event, ...lines].slice(0, 5))
        }
        if (next.status === 'playing' && before?.status !== 'playing')
          setWatch(true)
        previous.current = next
        if (next.destinations) setPlaces(next.destinations)
        setRoom(next)
        if (command === 'join') {
          setInvite('')
          setCode('')
        }
        if (next.linkCode) setInvite(next.linkCode)
        if (command || (!before?.navigation && next.navigation)) setError('')
      },
      (message, command) => {
        setError(message)
        if (!command)
          setRoom((prev) =>
            prev ? { ...prev, navigation: null, frame: null } : prev,
          )
      },
      () => ({
        source: previous.current?.navigation?.stream,
      }),
    )
  }, [])
  const pairedGame =
    paired &&
    window.frameElement &&
    window.parent.document.getElementById('pairedGame')
  const detached =
    pairedGame &&
    (!r?.navigation?.paired || pairedGame.dataset.active !== 'true')
  const nav = r?.navigation
  const [inspect, setInspect] = useState(false)
  // Keep controls attached to the current owner when another game tab takes over.
  useEffect(() => {
    if (!pairedGame) return
    const layout = pairedGame.ownerDocument.body.classList
    layout.toggle('externalGame', Boolean(detached && nav && !nav.paired))
    return () => layout.remove('externalGame')
  }, [pairedGame, Boolean(detached && nav && !nav.paired)])
  const target =
    destination ||
    String((places.find((p) => p.name === 'Red Square') || places[0])?.id ?? '')
  function walk() {
    if (nav) send.current('walk', Number(target))
    else if (!embedded) location.assign('/#walk-' + target)
  }
  const running = r?.status === 'playing'
  const over = r?.status === 'down'
  const showTarget = !!nav && hasPartyTarget(r)
  const enemy = showTarget && foe(r)
  const power = r ? Math.min(10, level(r) - 1) : 0
  return (
    <ThemeProvider theme={theme}>
      {!embedded && (
        <header className={paired ? 'pairedHeader' : ''}>
          <b style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <img src="sidiya.webp" alt="" width="30" height="30" /> Forum Up
          </b>
          <a target="_top" href="/">
            {paired ? 'Full game' : 'Play campus'}
          </a>
          <a
            target="_top"
            href={
              location.port === '4182' ? '/forum/' : 'http://127.0.0.1:4180/'
            }
          >
            Forum ↗
          </a>
        </header>
      )}
      {error && <p role="alert">{error}</p>}
      {detached && nav && <p>Following your active game tab.</p>}
      {r ? (
        <>
          <div className="row">
            <small>
              LEVEL {level(r)}　·　{r.xp} XP
            </small>
            {embedded && (
              <Button
                onClick={() =>
                  window.parent.postMessage('back-to-campus', location.origin)
                }
              >
                Play on campus
              </Button>
            )}
          </div>
          {!embedded &&
            !paired &&
            (nav ? (
              <button
                className="together"
                type="button"
                aria-pressed={inspect && watch}
                onClick={() => {
                  setInspect(!(inspect && watch))
                  setWatch(true)
                }}
              >
                {inspect && watch
                  ? 'Back to compact view'
                  : 'View game, manager & forum sprite'}
              </button>
            ) : (
              <a className="together" href="/together.html">
                Open game, manager &amp; forum sprite
              </a>
            ))}
          <details className="walkPanel">
            <summary className="row">
              <span>Campus walk</span>
              <span className="signal">
                {nav
                  ? nav.paired
                    ? '● Paired campus'
                    : '● Game tab'
                  : embedded
                    ? 'Connecting…'
                    : 'Campus offline'}
              </span>
            </summary>
            <select
              aria-label="Destination"
              value={target}
              onChange={(e) => choose(e.target.value)}
            >
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <div className="tactics">
              <Button
                variant="contained"
                disabled={!target || (!nav && embedded) || !!nav?.blocked}
                onClick={walk}
              >
                {nav ? 'Walk here' : 'Open & walk'}
              </Button>
              <Button
                variant="outlined"
                disabled={!nav?.target && !nav?.pending && !r.approaching}
                onClick={() => send.current('stopWalk')}
              >
                Stop walk
              </Button>
            </div>
            <p role="status">
              {r.waitingForSpawn && running
                ? 'Waiting for respawn…'
                : showTarget && r.approaching
                  ? (nav?.place || 'Campus') +
                    ' · Approaching ' +
                    foes[enemy][0] +
                    '…'
                  : !nav
                    ? 'Open the game in another tab or link a phone below.'
                    : nav.pending
                      ? 'Sending route…'
                      : nav.blocked
                        ? 'Close the campus dialog to walk.'
                        : nav.failed
                          ? 'Route unavailable. Check the campus guide.'
                          : nav.target
                            ? 'Walking to ' + nav.target
                            : 'Last stop · ' + nav.place}
            </p>
          </details>
          <section>
            <div className="row">
              <h2>Campus combat</h2>
              <small>
                {r.shared ? 'Multiplayer · ' : ''}Party · {r.party.length}
              </small>
            </div>
            <div className="row">
              <strong>
                {over
                  ? nav
                    ? 'Respawn in ' + r.respawnSeconds + 's'
                    : 'Open campus to respawn'
                  : running
                    ? 'Auto on'
                    : 'Manual'}
              </strong>
              <Button aria-expanded={watch} onClick={() => setWatch(!watch)}>
                {watch ? 'Hide live view' : 'Watch live'}
              </Button>
            </div>
            {over && (
              <Button
                fullWidth
                variant="contained"
                disabled={!nav || nav.blocked}
                onClick={() => send.current('revive')}
              >
                Respawn now at Ness Family Chapel
              </Button>
            )}
            <div className="monitor">
              <CampusCamera
                key={(nav?.stream || 'offline') + watch}
                stream={nav?.stream}
                watch={watch}
                owner={r.id}
              />
              <div
                className="partyMembers"
                role="group"
                aria-label="Your party"
              >
                {r.party.map((member) => (
                  <PartyMember key={member.id} member={member} />
                ))}
              </div>
              {showTarget && (
                <div className="resource enemyHealth">
                  <div>
                    <b>
                      {foes[enemy][0]} · Rank {(r.tier ?? 0) + 1}
                    </b>
                    <span>
                      {r.enemy}/{r.max} HP
                    </span>
                  </div>
                  <progress
                    aria-label={foes[enemy][0] + ' HP'}
                    value={r.enemy}
                    max={r.max}
                  />
                </div>
              )}
            </div>
            <div className="windup">
              {showTarget && r.incoming != null && (
                <>
                  {r.protection
                    ? 'Next hit protected'
                    : (r.swing?.heavy ? 'Heavy strike' : 'Incoming hit') +
                      ' · ' +
                      (r.incoming / 1000).toFixed(1) +
                      ' s'}
                  <LinearProgress
                    aria-label="Enemy windup"
                    variant="determinate"
                    value={
                      100 -
                      Math.min(
                        100,
                        (100 * r.incoming) / (r.swing?.duration || 1800),
                      )
                    }
                  />
                </>
              )}
            </div>
            <div className="tactics">
              {!over && (
                <Button
                  variant="contained"
                  disabled={r.safeZone || !nav || (!running && nav.blocked)}
                  onClick={() => send.current(running ? 'pause' : 'start')}
                >
                  {running ? 'Turn Auto off' : 'Turn Auto on'}
                </Button>
              )}
              {!over && (
                <Button
                  variant="outlined"
                  disabled={
                    !nav ||
                    nav.blocked ||
                    r.safeZone ||
                    running ||
                    r.approaching ||
                    r.travelling
                  }
                  onClick={() => send.current('attack')}
                >
                  Attack
                </Button>
              )}
            </div>
            {over ? (
              <p>Recovery keeps your XP and field notes.</p>
            ) : (
              <>
                <div className="tactics">
                  <Button
                    variant="outlined"
                    disabled={
                      !showTarget ||
                      !r.inRange ||
                      !!r.guardWait ||
                      !r.skills.defend
                    }
                    onClick={() => send.current('defend')}
                  >
                    Defend
                  </Button>
                  <Button
                    variant="outlined"
                    disabled={
                      !showTarget ||
                      !r.inRange ||
                      !!r.guardWait ||
                      !r.skills.dodge
                    }
                    onClick={() => send.current('dodge')}
                  >
                    Dodge
                  </Button>
                  <Button
                    variant="outlined"
                    disabled={
                      !showTarget ||
                      !r.inRange ||
                      !!r.healWait ||
                      !r.skills.skill
                    }
                    onClick={() => send.current('skill')}
                  >
                    {r.healWait ? 'Heal ' + r.healWait + 's' : 'Heal +25'}
                  </Button>
                </div>
                <p>
                  {r.guardWait
                    ? 'Defense ready in ' + r.guardWait + 's'
                    : showTarget && r.inRange
                      ? 'Defend or dodge to avoid the next hit.'
                      : 'Skills unlock in attack range.'}
                </p>
              </>
            )}
            <details className="partyHelp">
              <summary>How party skills work</summary>
              <p>
                Defend costs 12 player mana. Dodge costs 16 stamina. Both
                protect the party. Basic strikes use up to 6 stamina.
              </p>
              <p>
                Mop Tamer spends 20 mana to heal the most injured member and 12
                stamina per combo. In melee range, Mop Tamer takes half damage.
                Mop Tamer can spend remaining HP to intercept a fatal blow.
                Victory restores up to 18 HP each. Outdoor bats and moss drops
                stay at rank 1 and only fight back. Indoor enemies stop at rank
                3. Bosses can reach rank 11. Select a boss directly to challenge
                it. Their third strike hits harder with a longer warning. Mana
                and stamina refill over time.
              </p>
            </details>
            <div className="tactics">
              {[
                ['rush', 'Rush'],
                ['balance', 'Balanced'],
                ['recover', 'Guard'],
              ].map(([key, label]) => (
                <Button
                  key={key}
                  variant={r.tactic === key ? 'contained' : 'outlined'}
                  aria-pressed={r.tactic === key}
                  onClick={() => send.current(key)}
                >
                  {label}
                </Button>
              ))}
            </div>
            <p>
              {
                {
                  rush: '19 damage',
                  balance: '13 damage · Block 4',
                  recover: '6 damage · Heal 9 and block 8',
                }[r.tactic]
              }{' '}
              · +{power} from levels. Every third strike adds 8 damage if Mop
              Tamer is in reach with HP and at least 12 stamina.
            </p>

            <p className="event">
              {r.safeZone
                ? 'Safe zone · Leave Ness Family Chapel to fight.'
                : r.travelling && running
                  ? 'Walking · Auto resumes on arrival'
                  : showTarget && r.approaching
                    ? 'Waiting for the team to reach attack range.'
                    : showTarget || over
                      ? r.event
                      : running
                        ? 'Looking for a nearby monster…'
                        : 'Tap a campus monster or press F to attack.'}
            </p>
            {history.length > 0 && (
              <details>
                <summary>Recent activity</summary>
                {history.map((entry, i) => (
                  <p key={i}>{entry}</p>
                ))}
              </details>
            )}
          </section>
          {r.hotbar && (
            <>
              <details>
                <summary>
                  Workshop · {r.scrap} scrap · {r.kits}{' '}
                  {r.kits === 1 ? 'kit' : 'kits'} · {r.coins} coins
                </summary>
                <p>
                  Defeat a creature for 1 scrap or a boss for 3. A field kit
                  restores up to 25 HP per party member. Kits crafted ·{' '}
                  {r.crafted}
                </p>
                <div className="tactics">
                  <Button
                    variant="outlined"
                    disabled={over || r.scrap < 3}
                    onClick={() => send.current('craft')}
                  >
                    Craft · 3 scrap
                  </Button>
                  <Button
                    variant="outlined"
                    disabled={
                      over || !r.kits || r.party.every((m) => m.hp === m.maxHp)
                    }
                    onClick={() => send.current('useKit')}
                  >
                    Use kit
                  </Button>
                  <Button
                    variant="outlined"
                    disabled={over || !r.kits}
                    onClick={() => send.current('sell')}
                  >
                    Sell · 5 coins
                  </Button>
                </div>
              </details>
              <details>
                <summary>Campus hotkeys · 1 / 2 / 3</summary>
                <p>
                  Choose a skill for each key. Selecting an assigned skill swaps
                  slots. Phone controls stay available.
                </p>
                {r.hotbar.map((skill, index) => (
                  <label key={index} className="row hotkey">
                    Key {index + 1}
                    <select
                      aria-label={'Key ' + (index + 1)}
                      value={skill}
                      onChange={(event) => {
                        const slots = [...r.hotbar]
                        const chosen = event.target.value
                        const other = slots.indexOf(chosen)
                        if (chosen && other >= 0) slots[other] = skill
                        slots[index] = chosen
                        send.current('hotbar', slots)
                      }}
                    >
                      <option value="">Empty</option>
                      <option value="defend">Defend</option>
                      <option value="dodge">Dodge</option>
                      <option value="skill">Heal</option>
                    </select>
                  </label>
                ))}
              </details>
            </>
          )}
          <details>
            <summary>Character growth · {r.xp} XP</summary>
            <p>
              Manual strikes {r.manual} · Auto strikes {r.automatic}
            </p>
            <p>
              Rush {r.uses.rush} · Balanced {r.uses.balance} · Guard{' '}
              {r.uses.recover}
            </p>
            <p>
              Each strike earns 2 XP. Defeating a monster adds 10 XP or 30 for a
              boss. Every 100 XP adds one attack power, up to +10.
            </p>
            <h3>
              Field notes · {Object.keys(r.knowledge).length} /{' '}
              {Object.keys(foes).length}
            </h3>
            {Object.keys(r.knowledge).length === 0 && (
              <p>Defeat an enemy in either mode to learn its field note.</p>
            )}
            {Object.entries(r.knowledge).map(([key, count]) => (
              <p key={key}>
                <b>
                  {foes[key][0]} × {count}
                </b>
                <br />
                {foes[key][1]}
              </p>
            ))}
          </details>
          <details>
            <summary>Link a phone</summary>
            <p>
              Generate a code here. On the other device, open Team on the same
              host and enter it below. This switches that device to this
              character without merging progress.
            </p>
            <Button variant="outlined" onClick={() => send.current('link')}>
              Get one-time code
            </Button>
            {invite && (
              <p>
                <code>{invite}</code>
                <br />
                Expires in five minutes. Only share with your own device.
              </p>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                send.current('join', code.trim().toLowerCase())
              }}
            >
              <input
                aria-label="Character link code"
                placeholder="Link code"
                maxLength={12}
                autoComplete="off"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <Button type="submit" disabled={!code.trim()} variant="outlined">
                Link
              </Button>
            </form>
          </details>
          <Roster />
        </>
      ) : (
        <p>Loading your character…</p>
      )}
    </ThemeProvider>
  )
}
createRoot(document.getElementById('squad')).render(<App />)
