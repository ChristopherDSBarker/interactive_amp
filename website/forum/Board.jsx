import { SpriteInspector } from './Sprite.jsx'
import { ProfileLayer } from './Profile.jsx'
import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ThemeProvider,
  createTheme,
  Dialog,
  DialogContent,
  TextField,
  Autocomplete,
  Button,
  Snackbar,
  Alert,
} from '@mui/material'
const makeTheme = (mode) =>
  createTheme({
    palette: {
      mode,
      primary: { main: mode === 'dark' ? '#93d9ff' : '#15417a' },
    },
    shape: { borderRadius: 0 },
    typography: {
      fontFamily: 'system-ui',
      button: { fontWeight: 700, textTransform: 'none' },
    },
  })
const gameOrigin =
  location.port === '4182' ? location.origin : 'http://127.0.0.1:4181'
const embedded = self !== top
const icons = {
  profile: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 6 0 0 1 16 0v2Z',
  home: 'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',
  hot: 'M13 2c1 7-6 6-4 12-2-1-3-2-3-5C1 14 4 22 12 22S23 13 17 7c0 2-1 3-2 4 1-4 0-7-2-9Z',
  saved: 'M6 3h12v18l-6-4-6 4Z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  up: 'M3 13l9-10 9 10h-5v8H8v-8Z',
  down: 'M3 11l9 10 9-10h-5V3H8v8Z',
  chat: 'M21 11a9 8 0 0 1-9 8c-1 0-2 0-3-.4L3 21l1.4-5A9 8 0 1 1 21 11Z',
  share: 'M21 10l-8-7v5C6 8 3 13 3 21c2-5 5-7 10-7v4Z',
  plus: 'M12 4v16M4 12h16',
  menu: 'M3 6h18M3 12h18M3 18h18',
  map: 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3ZM9 2v17m6 3V5',
  close: 'M5 5l14 14M19 5 5 19',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
  compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM16 8l-3 5-5 3 3-5Z',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
}
function Icon({ name, solid = false }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill={solid ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.85"
    >
      <path d={icons[name]} />
    </svg>
  )
}
function Brand() {
  return (
    <>
      <img src="./sidiya.webp" width="44" height="44" alt="" />
      Forum Up
    </>
  )
}
function Forum({ places }) {
  const [dark, setDark] = useState(
    () =>
      read('forum-theme').dark ??
      (embedded || matchMedia('(prefers-color-scheme: dark)').matches),
  )
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    try {
      localStorage.setItem('forum-theme', JSON.stringify({ dark }))
    } catch {}
  }, [dark])
  return (
    <ThemeProvider theme={makeTheme(dark ? 'dark' : 'light')}>
      <Board places={places} dark={dark} toggleTheme={() => setDark(!dark)} />
    </ThemeProvider>
  )
}
const sample = {
  Kai: ['Anyone up for sketching the plaza?', 'plaza', 'Art & events'],
  Mia: ['Study group for web development', 'study', 'Study groups'],
  June: ['A quick campus tip for new Lutes', null, 'Campus tips'],
}
const tones = ['#137663', '#7343ac', '#be4b20', '#15658f', '#a94b71', '#5c731f']
function Badge({ place }) {
  return (
    <span
      className="badge"
      aria-hidden="true"
      style={{ background: tones[Math.abs(place.id) % tones.length] }}
    >
      {place.badge ||
        place.name
          .split(' ')
          .slice(0, 2)
          .map((word) => word[0])
          .join('')}
    </span>
  )
}
function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || {}
  } catch {
    return {}
  }
}
// Keep unsent text in this tab only. A separate key prevents replies from
// following the reader into another thread when a game panel is reopened.
function readDraft(key) {
  try {
    return JSON.parse(sessionStorage.getItem('plu-draft-' + key))
  } catch {
    return null
  }
}
function storeDraft(key, value) {
  try {
    if (value) sessionStorage.setItem('plu-draft-' + key, JSON.stringify(value))
    else sessionStorage.removeItem('plu-draft-' + key)
  } catch {
    /* A blocked storage policy must not prevent posting. */
  }
}
// Every place belongs to one browsing group. The board ID remains the link target.
function boardGroup(name) {
  if (/Field|Stadium|Gymnasium|Swimming|Auditorium/.test(name))
    return 'Sports & recreation'
  if (/Music|Performing Arts|Ingram/.test(name)) return 'Arts & music'
  if (/Residence Hall|House|Foss Hall/.test(name)) return 'Residential life'
  if (
    /Library|Science|Learning|Xavier|Observatory|Ramstad|Education|Studies|Greenhouse/.test(
      name,
    )
  )
    return 'Study & learning'
  if (
    /Administration|Services|Facilities|Office|Payroll|Health|Communications|Bank/.test(
      name,
    )
  )
    return 'Campus services'
  return 'Campus life'
}
function boardSearchText(place) {
  return [
    place.name,
    place.alias,
    place.group || 'School · ' + boardGroup(place.name),
  ]
    .join(' ')
    .toLowerCase()
}
function CommunityIndex({ places, posts, visit }) {
  const [term, setTerm] = useState('')
  const [activeOnly, setActiveOnly] = useState(false)
  const groups = new Map()
  const threads = new Map()
  for (const post of posts) {
    if (!threads.has(post.place)) threads.set(post.place, [])
    threads.get(post.place).push(post)
  }
  for (const place of places) {
    const group = place.group || 'School · ' + boardGroup(place.name)
    const topics = threads.get(place.id) || []
    if (activeOnly && !topics.length) continue
    if (!boardSearchText(place).includes(term.toLowerCase().trim())) continue
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push({ place, topics })
  }
  return (
    <div className="boardIndex">
      <div className="boardSearch">
        <TextField
          fullWidth
          size="small"
          label="Find a board or category"
          type="search"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <button
          aria-pressed={activeOnly}
          onClick={() => setActiveOnly(!activeOnly)}
        >
          With posts
        </button>
      </div>
      {!groups.size && (
        <p role="status">
          No boards match. Try another search or turn off the filter.
        </p>
      )}
      {[...groups].map(([group, rows]) => (
        <details key={group + term + activeOnly} open>
          <summary>
            {group} <small>{rows.length}</small>
          </summary>
          {rows
            .sort((a, b) => b.topics.length - a.topics.length)
            .map(({ place, topics }) => (
              <button
                className="boardRow"
                key={place.id}
                onClick={() => visit(place.id)}
              >
                <Badge place={place} />
                <span>
                  <strong>{place.name}</strong>
                  {topics.length > 0 && (
                    <small>{topics[0].title || topics[0].body}</small>
                  )}
                </span>
                <small>
                  {topics.length} {topics.length === 1 ? 'post' : 'posts'}
                </small>
              </button>
            ))}
        </details>
      ))}
    </div>
  )
}

function Board({ places, dark, toggleTheme }) {
  const lookup = (id) => places.find((p) => p.id === id)
  const [section, setSection] = useState(
    location.hash.slice(1).split('/')[0] || 'home',
  )
  const [compact, setCompact] = useState(
    () => read('forum-view').compact !== false,
  )
  const [unanswered, setUnanswered] = useState(false)
  function chooseView(value) {
    setCompact(value)
    setUnanswered(false)
    try {
      localStorage.setItem('forum-view', JSON.stringify({ compact: value }))
    } catch {
      /* The view still works when storage is disabled. */
    }
  }
  const [posts, setPosts] = useState([]),
    [query, setQuery] = useState(''),
    [sort, setSort] = useState('Best'),
    [menu, setMenu] = useState(false),
    [directory, setDirectory] = useState(false)
  const [draft, setDraft] = useState(null),
    [originFeed, setOriginFeed] = useState(null),
    [topic, setTopic] = useState(location.hash.slice(1).split('/')[1] || ''),
    [comment, setComment] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('')
  const [votes, setVotes] = useState(() => read('forum-votes')),
    [saved, setSaved] = useState(() => read('forum-saved'))
  const place = section.match(/^-?\d+$/) ? lookup(Number(section)) : null
  const thread = posts.find(
    (p) =>
      String(p.id) === topic &&
      p.parent === null &&
      String(p.place) === section,
  )
  const draftKey = 'post-' + section
  function editPost(next) {
    setDraft(next)
    storeDraft(
      draftKey,
      next.title || next.body
        ? { place: next.place.id, title: next.title, body: next.body }
        : null,
    )
  }
  function editComment(text) {
    setComment(text)
    storeDraft('reply-' + topic, text)
  }
  useEffect(() => {
    setComment(topic ? readDraft('reply-' + topic) || '' : '')
  }, [topic])
  useEffect(() => {
    if (!embedded || (topic && !thread)) return
    window.parent.postMessage(
      {
        type: 'board-location',
        section,
        boardName: place?.name,
        topic: thread?.id || null,
      },
      gameOrigin,
    )
  }, [section, topic, thread?.id, place?.name])
  function closeThread() {
    setTopic('')
    const feed = originFeed || section
    setSection(feed)
    setOriginFeed(null)
    history.replaceState(null, '', '#' + feed)
  }
  const all = posts.filter((p) => p.parent === null)
  // The server sends newest first. Index once for both the feed and thread.
  const byParent = new Map()
  for (let i = posts.length - 1; i >= 0; i--) {
    const post = posts[i]
    if (post.parent === null) continue
    if (!byParent.has(post.parent)) byParent.set(post.parent, [])
    byParent.get(post.parent).push(post)
  }
  const replies = (p) => byParent.get(p.id) || []
  const latest = (p) => replies(p).at(-1) || p
  const recentFirst = (a, b) => latest(b).id - latest(a).id
  const score = (p) => votes[p.id] || 0
  const sorted = [...all].filter(
    (p) =>
      (!unanswered || !replies(p).length) &&
      (section !== 'school' || p.place >= 0) &&
      (section !== 'games' || lookup(p.place)?.group === 'Games') &&
      (!place || place.id === p.place) &&
      (section !== 'saved' || saved[p.id]) &&
      [
        p.body,
        p.author,
        p.title,
        lookup(p.place)?.name,
        lookup(p.place)?.alias,
        ...(p.created ? [] : sample[p.author] || []),
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  )
  const rank = (p) =>
    score(p) * 4 +
    replies(p).length +
    (!p.created && sample[p.author]?.[1] ? 2 : 0)
  if (section === 'popular')
    sorted.sort(
      (a, b) => replies(b).length - replies(a).length || recentFirst(a, b),
    )
  else if (compact) sorted.sort(recentFirst)
  else if (sort === 'Top')
    sorted.sort(
      (a, b) => score(b) - score(a) || replies(b).length - replies(a).length,
    )
  else if (sort === 'Best')
    sorted.sort((a, b) => rank(b) - rank(a) || b.created - a.created)
  const social = places.filter((p) => p.group === 'Social')
  const games = places.filter((p) => p.group === 'Games')
  const school = places.filter((p) => !p.group)
  const defaultBoard =
    section === 'games'
      ? games[0]
      : school.find((p) => p.name === 'Red Square') || school[0]
  const heading =
    place?.name ||
    {
      home: 'Forum index',
      popular: 'Popular',
      saved: 'Saved',
      school: 'School',
      games: 'Games',
    }[section] ||
    'Forum index'
  async function reportPost(id) {
    try {
      const response = await fetch('./reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      if (!response.ok) throw Error()
      setNotice('Sent to the forum host for review.')
    } catch {
      setNotice('Report unavailable. Try again later.')
    }
  }
  async function refresh(data) {
    setBusy(true)
    try {
      const response = await fetch(
        './posts',
        data
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(data),
            }
          : {},
      )
      if (response.status === 429) {
        setError(
          'Please wait 10 seconds before posting again. Your draft is saved here.',
        )
        return
      }
      if (!response.ok) throw Error()
      const rows = await response.json()
      setPosts(rows)
      const [community, requested] = location.hash.slice(1).split('/')
      if (
        requested &&
        !rows.some(
          (p) =>
            String(p.place) === community &&
            p.parent === null &&
            String(p.id) === requested,
        )
      ) {
        setNotice('Thread unavailable')
        setTopic('')
        history.replaceState(null, '', '#' + community)
      }
      setError('')
      if (data) {
        if (data.parent) {
          editComment('')
        } else {
          storeDraft(draftKey, null)
          setDraft(null)
          navigate(String(data.place))
          setSort('New')
        }
      }
    } catch {
      setError('Could not reach the forum. Your draft is still here.')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    refresh()
    const change = () => {
      const [next, requested] = location.hash.slice(1).split('/')
      setOriginFeed(null)
      setSection(next || 'home')
      setTopic(requested || '')
      setDraft(null)
      setMenu(false)
      setDirectory(false)
      setUnanswered(false)
      setQuery('')
    }
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])
  function navigate(next) {
    setOriginFeed(null)
    setSection(String(next))
    history[embedded ? 'replaceState' : 'pushState'](null, '', '#' + next)
    setQuery('')
    setUnanswered(false)
    setMenu(false)
    setDirectory(false)
    setTopic('')
    window.scrollTo(0, 0)
  }
  function create() {
    const prior = readDraft(draftKey)
    setDraft({
      place: lookup(prior?.place) || place || defaultBoard,
      title: prior?.title || '',
      body: prior?.body || '',
    })
  }
  function toggle(p, value) {
    const update = { ...votes, [p.id]: score(p) === value ? 0 : value }
    setVotes(update)
    try {
      localStorage.setItem('forum-votes', JSON.stringify(update))
    } catch {
      setNotice('Vote kept for this tab only.')
    }
  }
  function bookmark(p) {
    const update = { ...saved, [p.id]: !saved[p.id] }
    setSaved(update)
    try {
      localStorage.setItem('forum-saved', JSON.stringify(update))
    } catch {
      setNotice('Change kept for this tab only.')
      return
    }
    setNotice(update[p.id] ? 'Saved on this device' : 'Removed from saved')
  }
  function community(p) {
    return (
      <button
        key={p.id}
        className={place === p ? 'selected community' : 'community'}
        onClick={() => navigate(p.id)}
        title={p.name}
        aria-current={place === p ? 'page' : undefined}
      >
        <Badge place={p} />
        <span>{p.name}</span>
      </button>
    )
  }
  const gameLink =
    gameOrigin + '/' + (place && !place.group ? '#' + place.id : '')
  function destinationLink(board) {
    if (board.group) return null
    const label = 'Visit ' + board.name
    const content = (
      <>
        <Icon name="map" /> Visit
      </>
    )
    return embedded ? (
      <button
        className="travel"
        title={label}
        aria-label={label}
        onClick={() =>
          window.parent.postMessage(
            { type: 'visit-place', place: board.id },
            gameOrigin,
          )
        }
      >
        {content}
      </button>
    ) : (
      <a
        className="travel"
        title={label}
        aria-label={label}
        href={gameOrigin + '/#' + board.id}
      >
        {content}
      </a>
    )
  }
  function postCard(post, detail = false) {
    const board = lookup(post.place),
      responses = replies(post),
      v = score(post)
    const [caption, art, topic] = (!post.created && sample[post.author]) || []
    const title = post.title || caption || post.body
    const body =
      caption && post.body.startsWith(caption)
        ? post.body.slice(caption.length).trim()
        : post.body
    const open = () => {
      setOriginFeed(section)
      setSection(String(post.place))
      setTopic(String(post.id))
      history[embedded ? 'replaceState' : 'pushState'](
        null,
        '',
        '#' + post.place + '/' + post.id,
      )
    }
    if (compact && !detail) {
      const last = latest(post)
      return (
        <div key={post.id} className="topicRow">
          <button className="topicSummary" onClick={open}>
            <span>
              <small>
                {board.name} · {post.author}
              </small>
              <strong>{title}</strong>
              <small>
                Last post by {last.author} ·{' '}
                {last.created
                  ? new Date(last.created).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })
                  : 'Sample'}
              </small>
            </span>
            <span className="replyTotal">
              {responses.length}
              <small>{responses.length === 1 ? 'reply' : 'replies'}</small>
            </span>
          </button>
          {destinationLink(board)}
        </div>
      )
    }
    return (
      <article key={post.id}>
        <div className="meta">
          <button onClick={() => navigate(board.id)}>
            <Badge place={board} />
            {board.name}
          </button>
          <span>·</span>
          <span>{post.author}</span>
          <span>·</span>
          <span>
            {post.created
              ? new Date(post.created).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                })
              : 'Sample'}
          </span>
          {destinationLink(board)}
        </div>
        <h2>{detail ? title : <button onClick={open}>{title}</button>}</h2>
        {topic && <span className={'tag ' + art}>{topic}</span>}
        {title !== body && <p>{body}</p>}
        {art && (
          <button
            className="art"
            onClick={
              detail
                ? () => window.open('./' + art + '.png', '_blank', 'noopener')
                : open
            }
          >
            <img
              src={'./' + art + '.png'}
              alt={
                art === 'study'
                  ? 'A study group at a round table'
                  : 'Students crossing the plaza in autumn'
              }
            />
          </button>
        )}
        <div className="actions">
          <div
            className={'vote ' + (v === 1 ? 'up' : v === -1 ? 'down' : '')}
            title="Local vote"
          >
            <button
              aria-label="Upvote"
              aria-pressed={v === 1}
              onClick={() => toggle(post, 1)}
            >
              <Icon name="up" solid={v === 1} />
            </button>
            <b>{v}</b>
            <button
              aria-label="Downvote"
              aria-pressed={v === -1}
              onClick={() => toggle(post, -1)}
            >
              <Icon name="down" solid={v === -1} />
            </button>
          </div>
          <button
            onClick={
              detail ? () => document.getElementById('reply').focus() : open
            }
            aria-label={responses.length + ' comments'}
          >
            <Icon name="chat" />
            {responses.length}
          </button>
          <button
            onClick={() => bookmark(post)}
            aria-pressed={!!saved[post.id]}
            aria-label={saved[post.id] ? 'Unsave' : 'Save'}
          >
            <Icon name="saved" solid={saved[post.id]} />
            <span>{saved[post.id] ? 'Saved' : 'Save'}</span>
          </button>
          <button
            onClick={() => {
              navigate(post.place)
            }}
            title={'View ' + board.name}
            aria-label="Community"
          >
            <Icon name="compass" />
            <span>Community</span>
          </button>
        </div>
      </article>
    )
  }
  const nav = (
    <>
      <div className="navlinks">
        {['Home', 'Popular', 'Saved'].map((label, i) => (
          <button
            key={label}
            className={section === label.toLowerCase() ? 'selected' : ''}
            onClick={() => navigate(label.toLowerCase())}
          >
            <Icon name={['home', 'hot', 'saved'][i]} />
            {label}
          </button>
        ))}
        <button
          className={section === 'profile' ? 'selected' : ''}
          onClick={() => navigate('profile')}
        >
          <Icon name="home" />
          My profile
        </button>
        {!embedded && (
          <a href={gameLink}>
            <Icon name="map" />
            Campus game
          </a>
        )}
        {!embedded && (
          <a href={gameOrigin + '/manager.html'}>
            <Icon name="hot" />
            Team manager
          </a>
        )}
      </div>
      <div className="communities">
        <h3>Communities</h3>
        {social.map(community)}
        <button
          className={section === 'school' ? 'selected' : ''}
          onClick={() => navigate('school')}
        >
          <Icon name="map" />
          School
        </button>
        <button
          className={section === 'games' ? 'selected' : ''}
          onClick={() => navigate('games')}
        >
          <Icon name="hot" />
          Games
        </button>
        <div className="gameBoards">{games.map(community)}</div>
        {places.filter((p) => p.group === 'Interests').map(community)}
        <button
          onClick={() => {
            setMenu(false)
            setDirectory(true)
          }}
        >
          <Icon name="compass" />
          All communities
        </button>
      </div>
    </>
  )
  return (
    <div className={embedded ? 'embedded' : ''}>
      <header>
        <button
          className="menu"
          aria-label="Navigation"
          onClick={() => setMenu(true)}
        >
          <Icon name="menu" />
        </button>
        {!embedded && (
          <button
            className="brand"
            aria-label="Forum Up"
            onClick={() => navigate('home')}
          >
            <Brand />
          </button>
        )}
        {embedded && <span className="network">Forum Up</span>}
        <label className="search">
          <Icon name="search" />
          <input
            type="search"
            placeholder="Search posts"
            aria-label="Search posts"
            value={query}
            onChange={(e) => {
              if (section === 'profile') navigate('home')
              setQuery(e.target.value)
            }}
          />
        </label>
        <span className="spriteDock" aria-hidden="true" />
        <button className="create" onClick={create}>
          <Icon name="plus" />
          Create
        </button>
        <button
          className="mode"
          title={dark ? 'Light mode' : 'Dark mode'}
          aria-label={dark ? 'Light mode' : 'Dark mode'}
          onClick={toggleTheme}
        >
          <span aria-hidden="true">{dark ? '☀' : '☾'}</span>
          <b>{dark ? 'Light' : 'Dark'}</b>
        </button>
      </header>
      <div className="layout">
        <nav>{nav}</nav>
        <main>
          <ProfileLayer
            origin={gameOrigin}
            open={section === 'profile'}
            navigate={navigate}
            savedCount={all.filter((p) => saved[p.id]).length}
          />
          {section !== 'profile' && (
            <>
              <div className="mast">
                <div>
                  <h1>{heading}</h1>
                  <span>
                    {sorted.length} {sorted.length === 1 ? 'topic' : 'topics'} ·{' '}
                    {place
                      ? place.group || 'School'
                      : section === 'school'
                        ? 'Pacific Lutheran University'
                        : section === 'games'
                          ? games.length + ' boards'
                          : 'All communities'}
                  </span>
                  {place && destinationLink(place)}
                </div>
              </div>
              <div className="quickBoards">
                {section === 'games' ? (
                  games.map(community)
                ) : section === 'school' ? (
                  <button onClick={() => setDirectory('school')}>
                    Browse {school.length} school boards
                  </button>
                ) : (
                  <>
                    <button onClick={() => navigate('school')}>School</button>
                    <button onClick={() => navigate('games')}>Games</button>
                    {section === 'home' || place?.group === 'Social'
                      ? social.map(community)
                      : null}
                    {places
                      .filter((p) => ['News', 'Fishing'].includes(p.name))
                      .map(community)}
                    <button onClick={() => setDirectory(true)}>
                      All boards
                    </button>
                  </>
                )}
              </div>
              {place?.hint && <p className="socialHint">{place.hint}</p>}
              {place?.name === 'Mortvedt Library' && !query && (
                <section className="studyBoard">
                  <div>
                    <strong>Library study board</strong>
                    <p>
                      Find a study partner. Include your course, a time and a
                      public meeting spot.
                    </p>
                  </div>
                  <button className="firstPost" onClick={create}>
                    Start a study group
                  </button>
                </section>
              )}
              <div className="toolbar">
                <strong>
                  {query ? 'Search results' : compact ? 'Discussions' : 'Posts'}
                </strong>
                {!compact && section !== 'popular' && (
                  <div className="tabs">
                    {['Best', 'New', 'Top'].map((label, i) => (
                      <button
                        key={label}
                        className={sort === label ? 'chosen' : ''}
                        onClick={() => setSort(label)}
                      >
                        <Icon name={['hot', 'clock', 'up'][i]} />
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  className="reload"
                  aria-label="Refresh"
                  disabled={busy}
                  onClick={() => refresh()}
                >
                  <Icon name="refresh" />
                </button>
              </div>
              {error && <Alert severity="error">{error}</Alert>}
              <div className="feedStyle">
                <div role="group" aria-label="Discussion layout">
                  <button
                    aria-pressed={!compact}
                    onClick={() => chooseView(false)}
                  >
                    Cards
                  </button>
                  <button
                    aria-pressed={compact}
                    onClick={() => chooseView(true)}
                  >
                    Topics
                  </button>
                </div>
                {compact && (
                  <>
                    <small>
                      {section === 'popular'
                        ? 'Most replies'
                        : 'Latest activity'}
                    </small>
                    <button
                      aria-pressed={unanswered}
                      onClick={() => setUnanswered(!unanswered)}
                    >
                      No replies
                    </button>
                  </>
                )}
              </div>
              {sorted.map((post) => postCard(post))}
              {!sorted.length && !busy && (
                <div className="empty">
                  <Icon name="chat" />
                  <h2>
                    {unanswered
                      ? 'No unanswered topics'
                      : query
                        ? 'No matching posts'
                        : section === 'saved'
                          ? 'No saved posts yet'
                          : 'No discussions here yet'}
                  </h2>
                  {place && place.name !== 'Mortvedt Library' && !query && (
                    <button className="firstPost" onClick={create}>
                      <Icon name="plus" /> Start a discussion
                    </button>
                  )}
                  {unanswered ? (
                    <button onClick={() => setUnanswered(false)}>
                      Show all topics
                    </button>
                  ) : (
                    <button onClick={() => navigate('home')}>
                      Browse all posts <Icon name="arrow" />
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </main>
        <aside>
          <div className="mapcard">
            <h2>Explore PLU</h2>
            <p>
              Walk the campus and discover discussions inside its buildings.
            </p>
            <a href={gameLink}>
              <Icon name="map" />
              Open campus game
            </a>
          </div>
          <h3>Active communities</h3>
          {[...new Set(all.map((p) => p.place))].map((id) => (
            <div key={id}>
              {community(lookup(id))}
              <small>
                {all.filter((p) => p.place === id).length === 1
                  ? '1 post'
                  : all.filter((p) => p.place === id).length + ' posts'}
              </small>
            </div>
          ))}
          <p className="disclaimer">
            Local guest · Votes and saves stay in this browser.
          </p>
        </aside>
      </div>
      <Dialog open={menu} onClose={() => setMenu(false)}>
        <DialogContent>
          <div className="mobileNav">{nav}</div>
        </DialogContent>
      </Dialog>
      <Dialog open={directory} fullWidth onClose={() => setDirectory(false)}>
        <DialogContent>
          <div className="dialogHead">
            <h2>
              {directory === 'school' ? 'School boards' : 'All communities'}
            </h2>
            <button aria-label="Close" onClick={() => setDirectory(false)}>
              <Icon name="close" />
            </button>
          </div>
          <CommunityIndex
            places={directory === 'school' ? school : places}
            posts={all}
            visit={navigate}
          />
        </DialogContent>
      </Dialog>
      <Dialog open={!!draft} fullWidth onClose={() => !busy && setDraft(null)}>
        <DialogContent>
          {draft && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                refresh({ ...draft, place: draft.place.id })
              }}
            >
              <div className="dialogHead">
                <h2>Create post</h2>
                <button
                  type="button"
                  disabled={busy}
                  aria-label="Close"
                  onClick={() => setDraft(null)}
                >
                  <Icon name="close" />
                </button>
              </div>
              <p className="draftHint">
                Unsent text stays in this tab. Reopen Create here to resume.
              </p>
              <Autocomplete
                disableClearable
                options={places}
                filterOptions={(options, { inputValue }) =>
                  options.filter((p) =>
                    boardSearchText(p).includes(
                      inputValue.trim().toLowerCase(),
                    ),
                  )
                }
                groupBy={(p) => p.group || 'School'}
                getOptionLabel={(p) => p.name}
                value={draft.place}
                onChange={(_, place) => editPost({ ...draft, place })}
                renderInput={(props) => (
                  <TextField {...props} label="Community" />
                )}
              />
              <TextField
                required
                label="Title"
                placeholder={
                  draft.place.name === 'Mortvedt Library'
                    ? 'Course and study topic'
                    : undefined
                }
                value={draft.title}
                inputProps={{ maxLength: 120 }}
                onChange={(e) => editPost({ ...draft, title: e.target.value })}
              />
              <TextField
                required
                multiline
                rows={5}
                label="Post body"
                helperText={draft.place.hint}
                placeholder={
                  draft.place.name === 'Mortvedt Library'
                    ? 'What would you like to review? Suggest a time and a public meeting spot.'
                    : undefined
                }
                inputProps={{ maxLength: 400 }}
                value={draft.body}
                onChange={(e) => editPost({ ...draft, body: e.target.value })}
              />
              {error && <Alert severity="error">{error}</Alert>}
              <div className="composerActions">
                <Button
                  disabled={busy || (!draft.title && !draft.body)}
                  type="button"
                  onClick={() => {
                    storeDraft(draftKey, null)
                    setDraft(null)
                  }}
                >
                  Discard draft
                </Button>
                <Button
                  variant="contained"
                  type="submit"
                  disabled={busy || !draft.body.trim() || !draft.title.trim()}
                >
                  Post
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <Dialog fullWidth open={!!thread} onClose={() => !busy && closeThread()}>
        <DialogContent>
          {thread && (
            <>
              <div className="dialogHead">
                <h2>Discussion</h2>
                <button
                  aria-label="Close"
                  disabled={busy}
                  onClick={() => closeThread()}
                >
                  <Icon name="close" />
                </button>
              </div>
              {postCard(thread, true)}
              <Button onClick={() => reportPost(thread.id)}>
                Report discussion
              </Button>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  refresh({
                    place: thread.place,
                    parent: thread.id,
                    body: comment,
                  })
                }}
              >
                <TextField
                  id="reply"
                  label="Join the discussion"
                  multiline
                  minRows={2}
                  inputProps={{ maxLength: 400 }}
                  value={comment}
                  onChange={(e) => editComment(e.target.value)}
                />
                {error && <Alert severity="error">{error}</Alert>}
                <Button
                  type="submit"
                  disabled={busy || !comment.trim()}
                  variant="contained"
                >
                  Comment
                </Button>
              </form>
              {replies(thread).map((r) => (
                <div className="reply" key={r.id}>
                  <b>{r.author}</b>
                  <p>{r.body}</p>
                  <Button onClick={() => reportPost(r.id)}>Report reply</Button>
                </div>
              ))}
            </>
          )}
        </DialogContent>
      </Dialog>
      <Snackbar
        open={!!notice}
        autoHideDuration={1800}
        message={notice}
        onClose={() => setNotice('')}
      />
    </div>
  )
}
if (embedded && location.hash === '#sprite') {
  createRoot(document.querySelector('#root')).render(
    <SpriteInspector origin={gameOrigin} />,
  )
} else
  fetch('./places')
    .then((r) => r.json())
    .then((places) =>
      createRoot(document.querySelector('#root')).render(
        <Forum places={places} />,
      ),
    )
    .catch(
      () =>
        (document.querySelector('#root').textContent =
          'Start the forum with npm run forum, then reload.'),
    )
