// This frame runs on the game origin. Only the public activity summary
// crosses into the local forum. Never send a character key or camera token.
const forum =
  location.port === '4182' ? location.origin : 'http://127.0.0.1:4180'
const current = () => localStorage.getItem('forum-up-character')
let key,
  channel,
  lastSent = 0
function report(snapshot) {
  if (!snapshot || snapshot.at < lastSent) return
  lastSent = snapshot.at
  parent.postMessage({ type: 'party-activity', snapshot }, forum)
}
function connect() {
  clock?.close()
  stream = clock = null
  channel?.close()
  lastSent = 0
  key = current()
  parent.postMessage({ type: 'party-activity', snapshot: null }, forum)
  if (!key) return
  report(JSON.parse(localStorage.getItem('party-summary-' + key)))
  if (!window.BroadcastChannel) return
  channel = new BroadcastChannel('party-summary-' + key)
  channel.onmessage = (event) => {
    if (event.target !== channel) return
    if (event.data?.type === 'sprite-frame') {
      if (!document.hidden) parent.postMessage(event.data, forum)
    } else report(event.data)
  }
}
addEventListener('storage', (e) => {
  if (!e.key || e.key === 'forum-up-character') connect()
  else if (e.key === 'party-summary-' + key && e.newValue)
    report(JSON.parse(e.newValue))
})

// When the forum is foregrounded, keep the existing campus clock ticking.
// The bridge cannot issue gameplay commands or request camera frames.
let stream,
  clock,
  lastCheck = 0
addEventListener('message', (event) => {
  if (
    event.origin !== forum ||
    event.source !== parent ||
    event.data !== 'profile-tick' ||
    !key ||
    !window.BroadcastChannel
  )
    return
  const now = Date.now()
  if (now - lastCheck > 500) {
    lastCheck = now
    const source = localStorage.getItem('campus-view-' + key)
    if (source !== stream) {
      clock?.close()
      stream = source
      clock = stream ? new BroadcastChannel('campus-view-' + stream) : null
    }
  }
  clock?.postMessage({
    type: 'pulse',
    stream,
    id: 'profile',
    watch: false,
    at: now,
  })
})

if (parent !== self) connect()
