// Keep temporary messages and permanent forum topics visibly separate.
export function setupChat(openForum, pauseWalking) {
  const find = (id) => document.getElementById(id)
  const input = find('message'),
    panel = find('chat'),
    activity = find('activity')
  const drafts = new Map()
  let place,
    campus = false,
    current,
    previous = '',
    sending = false,
    revision = 0
  const board = () => (campus ? 'home' : place.id)
  function collapse(value) {
    panel.classList.toggle('collapsed', value)
    find('chatBody').hidden = value
    const toggle = find('minimize')
    toggle.textContent = value ? 'Chat  ↵' : '−'
    toggle.setAttribute('aria-label', value ? 'Expand chat' : 'Minimize chat')
    toggle.setAttribute('aria-expanded', String(!value))
  }
  function render({ threads, messages }) {
    const snapshot = JSON.stringify([threads, messages])
    if (snapshot === previous) return
    const follow =
      !previous ||
      activity.scrollHeight - activity.scrollTop - activity.clientHeight < 20
    previous = snapshot
    const topics = find('topics')
    topics.replaceChildren()
    for (const thread of threads) {
      const button = document.createElement('button')
      button.textContent = thread.title
      button.title = 'Open forum thread · ' + thread.title
      button.onclick = () => openForum(thread.place, thread.id)
      topics.append(button)
    }
    if (!threads.length) {
      const button = document.createElement('button')
      button.textContent = 'Start the first discussion'
      button.onclick = () => openForum(board())
      topics.append(button)
    }
    const log = find('messages')
    log.replaceChildren()
    for (const message of messages) {
      const row = document.createElement('div'),
        author = document.createElement('strong')
      author.textContent = 'Guest '
      row.title = new Date(message.time).toLocaleTimeString()
      row.append(author, message.body)
      log.append(row)
    }
    if (follow) activity.scrollTop = activity.scrollHeight
  }
  async function refresh(body) {
    if (!body && (sending || document.hidden || find('chatBody').hidden)) return
    const token = ++revision
    const room = current
    try {
      const response = await fetch(
        (location.port === '4182' ? '/forum/' : 'http://127.0.0.1:4180/') +
          'chat?room=' +
          room,
        {
          ...(body ? { method: 'POST', body } : {}),
          signal: AbortSignal.timeout(5000),
        },
      )
      if (response.status === 429 && token === revision) {
        find('chatStatus').textContent = 'Wait 10 seconds · Draft kept'
        return
      }
      if (!response.ok) throw Error()
      const data = await response.json()
      if (body) drafts.delete(room)
      if (token !== revision) return
      if (body) input.value = ''
      find('chatStatus').textContent = ''
      render(data)
      if (body) activity.scrollTop = activity.scrollHeight
    } catch {
      if (token === revision)
        find('chatStatus').textContent = body
          ? 'Send failed · Draft kept'
          : 'Chat offline · Reconnecting…'
    }
  }
  function change(next) {
    if (current !== undefined) drafts.set(current, input.value)
    campus = next
    current = campus ? 'campus' : String(place.id)
    revision++
    previous = ''
    input.setCustomValidity('')
    input.value = drafts.get(current) || ''
    find('roomName').textContent = campus
      ? 'All PLU · Temporary chat'
      : place.name + ' · Temporary chat'
    find('localChat').setAttribute('aria-pressed', String(!campus))
    find('campusChat').setAttribute('aria-pressed', String(campus))
    find('topics').replaceChildren()
    find('messages').replaceChildren()
    find('chatStatus').textContent = ''
    refresh()
  }
  function focus(key) {
    collapse(false)
    pauseWalking()
    input.focus()
    if (key === '/' && !input.value) input.value = '/'
    refresh()
  }
  input.onfocus = pauseWalking
  input.onkeydown = (e) => {
    if (e.key === 'Escape') input.blur()
  }
  find('compose').onsubmit = async (e) => {
    e.preventDefault()
    const body = input.value.trim()
    if (sending) return
    if (!body) return input.blur()
    if (body.startsWith('/')) {
      if (body.toLowerCase() !== '/forum') {
        input.setCustomValidity('Use /forum to open this channel’s board.')
        input.reportValidity()
        return
      }
      input.value = ''
      input.blur()
      openForum(board())
      return
    }
    sending = input.readOnly = true
    await refresh(body)
    sending = input.readOnly = false
    input.blur()
  }
  input.oninput = () => input.setCustomValidity('')
  find('minimize').onclick = () => {
    collapse(!find('chatBody').hidden)
    find('minimize').blur()
    refresh()
  }
  find('localChat').onclick = () => {
    collapse(false)
    change(false)
  }
  find('campusChat').onclick = () => {
    collapse(false)
    change(true)
  }
  collapse(matchMedia('(max-width: 680px), (max-height: 600px)').matches)
  setInterval(() => refresh(), 4000)
  return {
    visit(next) {
      place = next
      if (!campus) change(false)
    },
    focus,
    refresh,
  }
}
