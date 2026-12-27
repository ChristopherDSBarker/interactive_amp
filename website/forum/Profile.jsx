import { useSprite } from './Sprite.jsx'
import React, { useEffect, useRef, useState } from 'react'

const colors = {
  Ocean: '#245175',
  Forest: '#185c4c',
  Plum: '#663c72',
  Brick: '#843e33',
}
const key = 'forum-personal-page'
function loadProfile() {
  try {
    return JSON.parse(localStorage.getItem(key)) || {}
  } catch {
    return {}
  }
}

function PersonalPage({
  activity,
  live,
  profile,
  update,
  origin,
  savedCount,
  output,
  navigate,
}) {
  const [draft, edit] = useState(null)
  const [message, setMessage] = useState('')
  function save(e) {
    e.preventDefault()
    const next = { ...draft, name: draft.name?.trim() || 'Player' }
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      setMessage('Storage unavailable. Your changes are still in the form.')
      return
    }
    update(next)
    edit(null)
    setMessage('Profile saved on this browser.')
  }
  const fields = [
    ['name', 'Display name', 28],
    ['status', 'Status', 80],
    ['bio', 'About me', 350],
    ['interests', 'Interests', 140],
  ]
  const place = activity?.place
  const studied = Object.keys(activity?.knowledge || {}).length
  return (
    <section
      className="personalPage"
      style={{ '--bar': colors[draft?.color || profile.color] || colors.Ocean }}
    >
      <div className="profileBanner">
        <h1>{profile.name || 'Player'}</h1>
        <p>{profile.status || 'My personal page'}</p>
      </div>
      <div className="profilePanel">
        <h2>About me</h2>
        {draft ? (
          <form onSubmit={save}>
            {fields.map(([field, label, max]) => {
              const Input = field === 'bio' ? 'textarea' : 'input'
              return (
                <label key={field}>
                  {label}
                  <Input
                    maxLength={max}
                    value={draft[field] || ''}
                    onChange={(e) =>
                      edit({ ...draft, [field]: e.target.value })
                    }
                  />
                </label>
              )
            })}
            <label>
              Page color
              <select
                value={draft.color || 'Ocean'}
                onChange={(e) => edit({ ...draft, color: e.target.value })}
              >
                {Object.keys(colors).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <div>
              <button type="submit">Save profile</button>{' '}
              <button
                type="button"
                onClick={() => {
                  edit(null)
                  setMessage('')
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            <p>
              {profile.bio || 'Add a little about yourself and what you enjoy.'}
            </p>
            {profile.interests && (
              <p>
                <b>Interests</b> · {profile.interests}
              </p>
            )}
            <button
              onClick={() => {
                edit({ ...profile })
                setMessage('')
              }}
            >
              Edit profile
            </button>
            <button onClick={() => navigate('saved')}>
              Saved topics · {savedCount}
            </button>
          </>
        )}
        <small role="status">
          {message || 'Private to this browser. Forum posts still use Guest.'}
        </small>
      </div>
      <div className="profilePanel">
        <h2>Campus character</h2>
        <output ref={output} className="spriteStats">
          Forum sprite · Waiting for game
        </output>
        <p className="activity" role="status">
          {live
            ? (activity.mode === 'down'
                ? 'Down'
                : activity.mode === 'playing'
                  ? 'Auto'
                  : 'Manual') +
              ' · ' +
              place +
              (activity.enemy ? ' · ' + activity.enemy : '')
            : activity
              ? 'Last sync · ' + new Date(activity.at).toLocaleString()
              : 'Open the game to connect your character.'}
        </p>
        {activity && (
          <>
            <p>
              <strong>
                Level {1 + Math.floor(activity.xp / 100)} · {activity.xp} XP
              </strong>{' '}
              · {activity.hits} {activity.hits === 1 ? 'strike' : 'strikes'} ·{' '}
              {studied} {studied === 1 ? 'creature' : 'creatures'} studied
            </p>
            <div className="profileParty">
              {activity.party.map((m) => (
                <div key={m.id}>
                  <strong>
                    {m.id === 'player' ? profile.name || m.name : m.name}
                  </strong>
                  {[
                    ['HP', 'hp', 'maxHp'],
                    ['Mana', 'mana', 'maxMana'],
                    ['Stamina', 'stamina', 'maxStamina'],
                  ].map(([label, value, max]) => (
                    <label key={value}>
                      {label}{' '}
                      <span>
                        {m[value]}/{m[max]}
                      </span>
                      <progress value={m[value]} max={m[max]} />
                    </label>
                  ))}
                </div>
              ))}
            </div>
          </>
        )}
        <a href={origin + '/'} target="_top">
          Campus game
        </a>
        <a href={origin + '/manager.html'} target="_top">
          Team manager
        </a>
      </div>
    </section>
  )
}

export function ProfileLayer({ origin, open, navigate, savedCount }) {
  const [profile, update] = useState(loadProfile)
  const [activity, setActivity] = useState(null)
  const [offline, setOffline] = useState(true)
  const frame = useRef(null),
    sprite = useRef(null)
  const { canvas, output } = useSprite(frame, origin)
  useEffect(() => {
    let timeout
    function receive(e) {
      if (
        e.origin !== origin ||
        e.source !== frame.current?.contentWindow ||
        e.data?.type !== 'party-activity'
      )
        return
      const next = e.data.snapshot
      clearTimeout(timeout)
      setActivity(next)
      const remaining = next?.place ? next.at + 3500 - Date.now() : 0
      setOffline(remaining <= 0)
      if (remaining > 0) timeout = setTimeout(() => setOffline(true), remaining)
    }
    window.addEventListener('message', receive)
    // Start only after the listener exists. The forum still works without a game server.
    frame.current.src = origin + '/profile-bridge.html'
    return () => {
      clearTimeout(timeout)
      window.removeEventListener('message', receive)
    }
  }, [origin])
  useEffect(() => {
    if (offline || window.top !== window.self) return
    let animation
    function tick() {
      if (!document.hidden)
        frame.current?.contentWindow?.postMessage('profile-tick', origin)
      animation = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(animation)
  }, [offline, origin])
  useEffect(() => {
    // Reserve a permanent slot in the sticky toolbar. The sprite is a
    // separate viewport layer, so scrolling never clips it inside a post.
    const mast = document.querySelector('.mast, .profileBanner')
    const dock = document.querySelector('.spriteDock')
    const button = sprite.current
    function position() {
      const box = mast.getBoundingClientRect()
      const slot = dock.getBoundingClientRect()
      const fixed = box.top < document.querySelector('header').offsetHeight - 1
      button.classList.toggle('docked', fixed)
      button.style.left = (fixed ? slot.left : box.right - 80) + 'px'
      button.style.top =
        (fixed ? slot.top : box.top + (box.height - 88) / 2) + 'px'
    }
    position()
    const resize = new ResizeObserver(position)
    resize.observe(mast)
    resize.observe(dock)
    addEventListener('scroll', position, { passive: true })
    addEventListener('resize', position)
    return () => {
      resize.disconnect()
      removeEventListener('scroll', position)
      removeEventListener('resize', position)
    }
  }, [open])
  return (
    <>
      <iframe title="Character activity connection" hidden ref={frame} />
      <button
        ref={sprite}
        className="avatar"
        aria-label="Open my profile"
        title={(profile.name || 'Player') + ' · My profile'}
        onClick={() => navigate('profile')}
      >
        <canvas ref={canvas} width="200" height="200" aria-hidden="true" />
        {!offline && <i aria-label="Game connected" />}
      </button>
      {open && (
        <PersonalPage
          {...{
            activity,
            profile,
            update,
            origin,
            savedCount,
            output,
            navigate,
          }}
          live={!offline}
        />
      )}
    </>
  )
}
