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
const theme = createTheme({
  palette: { primary: { main: '#cf3900' } },
  shape: { borderRadius: 18 },
  typography: {
    fontFamily: 'system-ui',
    button: { fontWeight: 700, textTransform: 'none' },
  },
})
const gameOrigin =
  location.port === '4182' ? location.origin : 'http://127.0.0.1:4181'
const embedded = self !== top
const icons = {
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
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <path
          fill="#ff4c10"
          d="M18 1a16 16 0 0 1 0 32H4l2-6A16 16 0 0 1 18 1"
        />
        <path
          d="M10 18l8-8 8 8m-8-7v14"
          stroke="white"
          fill="none"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      forum up
    </>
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
      style={{ background: tones[place.id % tones.length] }}
    >
      {place.name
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
function Board({ places }) {
  const lookup = (id) => places.find((p) => p.id === id)
  const [section, setSection] = useState(
    location.hash.slice(1).split('/')[0] || 'home',
  )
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
  const place = section.match(/^\d+$/) ? lookup(Number(section)) : null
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
      { type: 'board-location', section, topic: thread?.id || null },
      gameOrigin,
    )
  }, [section, topic, thread?.id])
  function closeThread() {
    setTopic('')
    const feed = originFeed || section
    setSection(feed)
    setOriginFeed(null)
    history.replaceState(null, '', '#' + feed)
  }
  const all = posts.filter((p) => p.parent === null)
  const replies = (p) => posts.filter((item) => item.parent === p.id).reverse()
  const score = (p) => votes[p.id] || 0
  const sorted = [...all].filter(
    (p) =>
      (!place || place.id === p.place) &&
      (section !== 'saved' || saved[p.id]) &&
      [
        p.body,
        p.author,
        p.title,
        lookup(p.place)?.name,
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
  if (section === 'popular' || sort === 'Top')
    sorted.sort(
      (a, b) => score(b) - score(a) || replies(b).length - replies(a).length,
    )
  else if (sort === 'Best')
    sorted.sort((a, b) => rank(b) - rank(a) || b.created - a.created)
  const suggested = [
    'Red Square',
    'Mortvedt Library',
    'Anderson University Center',
    'AUC Plaza',
    'East Campus',
    'Xavier Hall',
    'Morken Center for Learning and Technology',
  ]
    .map((name) => places.find((p) => p.name === name))
    .filter(Boolean)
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
    setMenu(false)
    setDirectory(false)
    setTopic('')
    window.scrollTo(0, 0)
  }
  function create() {
    const prior = readDraft(draftKey)
    setDraft({
      place: lookup(prior?.place) || place || suggested[0],
      title: prior?.title || '',
      body: prior?.body || '',
    })
  }
  function toggle(p, value) {
    const update = { ...votes, [p.id]: score(p) === value ? 0 : value }
    setVotes(update)
    localStorage.setItem('forum-votes', JSON.stringify(update))
  }
  function bookmark(p) {
    const update = { ...saved, [p.id]: !saved[p.id] }
    setSaved(update)
    localStorage.setItem('forum-saved', JSON.stringify(update))
    setNotice(update[p.id] ? 'Saved on this device' : 'Removed from saved')
  }
  function community(p) {
    return (
      <button
        key={p.id}
        className={place === p ? 'selected community' : 'community'}
        onClick={() => navigate(p.id)}
        title={p.name}
      >
        <Badge place={p} />
        <span>{p.name}</span>
      </button>
    )
  }
  const gameLink = gameOrigin + '/' + (place ? '#' + place.id : '')
  function destinationLink(board) {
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
        {!embedded && (
          <a href={gameLink}>
            <Icon name="map" />
            Campus game
          </a>
        )}
      </div>
      <div className="communities">
        <h3>Communities</h3>
        {suggested.map(community)}
        <button onClick={() => setDirectory(true)}>
          <Icon name="compass" />
          All {places.length} places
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
          <button className="brand" onClick={() => navigate('home')}>
            <Brand />
          </button>
        )}
        {embedded && <span className="network">PLU · Boards</span>}
        <label className="search">
          <Icon name="search" />
          <input
            type="search"
            placeholder="Search Forum Up"
            aria-label="Search posts"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button className="create" onClick={create}>
          <Icon name="plus" />
          Create
        </button>
        {!embedded && (
          <span className="profile" title="Local guest">
            G
          </span>
        )}
      </header>
      <div className="layout">
        <nav>{nav}</nav>
        <main>
          {place && (
            <div className="place">
              <Badge place={place} />
              <h1>{place.name}</h1>
              {destinationLink(place)}
            </div>
          )}
          <div className="toolbar">
            <h1>
              {query
                ? 'Results'
                : place
                  ? 'Posts'
                  : section === 'saved'
                    ? 'Saved'
                    : section === 'popular'
                      ? 'Popular'
                      : 'Home'}
            </h1>
            {section !== 'popular' && (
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
          {sorted.map((post) => postCard(post))}
          {!sorted.length && !busy && (
            <div className="empty">
              <Icon name="chat" />
              <h2>
                {query
                  ? 'No matching posts'
                  : section === 'saved'
                    ? 'No saved posts yet'
                    : 'No discussions here yet'}
              </h2>
              {place && !query && (
                <button className="firstPost" onClick={create}>
                  <Icon name="plus" /> Start a discussion
                </button>
              )}
              <button onClick={() => navigate('home')}>
                Browse campus posts <Icon name="arrow" />
              </button>
            </div>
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
            <h2>All communities</h2>
            <button aria-label="Close" onClick={() => setDirectory(false)}>
              <Icon name="close" />
            </button>
          </div>
          <Autocomplete
            options={places}
            getOptionLabel={(p) => p.name}
            onChange={(_, p) => p && navigate(p.id)}
            renderInput={(props) => (
              <TextField {...props} label="Find a campus board" />
            )}
          />
          <div className="communities">{places.map(community)}</div>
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
                value={draft.title}
                inputProps={{ maxLength: 120 }}
                onChange={(e) => editPost({ ...draft, title: e.target.value })}
              />
              <TextField
                required
                multiline
                rows={5}
                label="Post body"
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
fetch('./places')
  .then((r) => r.json())
  .then((places) =>
    createRoot(document.querySelector('#root')).render(
      <ThemeProvider theme={theme}>
        <Board places={places} />
      </ThemeProvider>,
    ),
  )
  .catch(
    () =>
      (document.querySelector('#root').textContent =
        'Start the forum with npm run forum, then reload.'),
  )
