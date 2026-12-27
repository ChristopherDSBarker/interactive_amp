// Exercise the mobile gateway on loopback only. Never print the temporary invite.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const child = spawn(
  process.execPath,
  ['application/private-network.mjs', '--loopback-test'],
  { stdio: ['ignore', 'pipe', 'inherit'] },
)
const root = 'http://127.0.0.1:4182'
try {
  const [line] = await once(child.stdout, 'data', {
    signal: AbortSignal.timeout(5000),
  })
  const url = line.toString().trim().split(' ').at(-1)
  assert.equal((await fetch(root)).status, 403)
  const invite = await fetch(url, { redirect: 'manual' })
  assert.equal(invite.status, 303)
  const cookie = invite.headers.get('set-cookie').split(';')[0]
  const headers = { cookie, origin: root, 'content-type': 'application/json' }
  for (const path of [
    '/',
    '/campus.json',
    '/play.js',
    '/manager.html',
    '/manager.js',
    '/together.html',
    '/profile-bridge.html',
    '/profile-bridge.js',
    '/forum/player.png',
    '/manager.css',
    '/cast/player.png',
    '/cast/boss-5-portrait.png',
    '/guide.json',
    '/forum/',
    '/forum/board.js',
    '/forum/posts',
    '/forum/chat?room=campus',
  ]) {
    const response = await fetch(root + path, { headers })
    assert.equal(response.status, 200, path)
    await response.arrayBuffer()
  }
  const response = await fetch(root + '/play', {
    headers,
    method: 'POST',
    body: JSON.stringify({ op: 'load', key: '0'.repeat(32) }),
  })
  assert.equal(response.status, 200)
  assert.equal(
    (await fetch(root + '/server/players.sqlite', { headers })).status,
    404,
  )
  console.log(
    'Invite, guest access, forum, chat, save service and private file checks passed on loopback.',
  )
} finally {
  child.kill()
}
