// Exercise the actual request handler with an in-memory database and no network.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import vm from 'node:vm'
let handler
const source = readFileSync('server.mjs', 'utf8').replace(/^import .*$/gm, '')
const memory = new DatabaseSync(':memory:')
vm.runInNewContext(source, {
  DatabaseSync: class {
    constructor() {
      return memory
    }
  },
  URL,
  readFileSync,
  process: { env: {} },
  createServer: (fn) => {
    handler = fn
    return { listen() {} }
  },
})
let client = 0
async function post(
  data,
  expected = 200,
  url = '/posts',
  address = String(++client),
) {
  const req = Readable.from([JSON.stringify(data)])
  Object.assign(req, {
    url,
    socket: { remoteAddress: address },
    method: 'POST',
    headers: {
      host: '127.0.0.1:4180',
      origin: 'http://127.0.0.1:4180',
      'content-type': 'application/json',
    },
  })
  let code = 200,
    result
  await handler(req, {
    setHeader() {},
    writeHead(n) {
      code = n
    },
    end(body) {
      result = body
    },
  })
  assert.equal(code, expected)
  if (expected === 200) return JSON.parse(result)[0]
}
const { places } = JSON.parse(readFileSync('application/campus.json'))
for (const { id: place } of places) {
  const thread = await post({
    place,
    title: 'Campus news',
    body: 'Test thread',
  })
  assert.equal(thread.place, place)
  assert.equal(thread.title, 'Campus news')
  const reply = await post({ place, body: 'Test reply', parent: thread.id })
  assert.equal(reply.parent, thread.id)
  await post(
    { place: place === 0 ? 1 : 0, body: 'Wrong board', parent: thread.id },
    400,
  )
  await post({ place, body: 'Nested reply', parent: reply.id }, 400)
}
await post({ place: -1, body: 'Unknown board' }, 400)
await post({ place: 1, body: ' ' }, 400)
await post({ place: 0, body: 'test', title: 'x'.repeat(121) }, 400)
// Run chat tests against the isolated handler so no test messages reach players.
async function chat(
  room,
  body,
  expected = 200,
  origin = 'http://127.0.0.1:4181',
) {
  const req = Readable.from(body === undefined ? [] : [body])
  Object.assign(req, {
    url: '/chat?room=' + room,
    socket: { remoteAddress: String(++client) },
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      host: '127.0.0.1:4180',
      origin,
      'content-type': 'text/plain;charset=UTF-8',
    },
  })
  let code = 200,
    result
  await handler(req, {
    setHeader() {},
    writeHead(status) {
      code = status
    },
    end(data) {
      result = data
    },
  })
  assert.equal(code, expected)
  if (code === 200) return JSON.parse(result)
}
const count = () => memory.prepare('SELECT count(*) AS n FROM posts').get().n
const communityIds = [
  -10, -11, -12, -20, -21, -22, -23, -24, -25, -26, -27, -30, -31, -32,
]
for (const place of communityIds) {
  const thread = await post({
    place,
    title: 'Interest thread',
    body: 'Off campus',
  })
  assert.equal(
    (await post({ place, body: 'Reply', parent: thread.id })).parent,
    thread.id,
  )
  assert.equal(thread.place, place)
  await post(
    {
      place: place === -30 ? -31 : -30,
      body: 'Wrong community',
      parent: thread.id,
    },
    400,
  )
  await post({ place: 1, body: 'Wrong school', parent: thread.id }, 400)
  await chat(place, 'Not a place', 400)
}
assert((await chat('campus')).threads.every((t) => t.place >= 0))
const before = count()
for (const { id } of places) {
  const { threads, messages } = await chat(id, 'Test ' + id)
  assert.equal(messages.length, 1)
  assert.equal(messages[0].body, 'Test ' + id)
  assert.equal(threads[0].place, id)
  assert.equal(threads[0].title, 'Campus news')
}
assert.equal((await chat('campus')).messages.length, 0)
for (let i = 0; i < 55; i++) await chat('campus', String(i))
const log = (await chat('campus')).messages
assert.equal(log.length, 50)
assert.equal(log[0].body, '5')
await chat(1, ' ', 400)
await chat(1, 'x'.repeat(241), 400)
await chat(-1, 'unknown', 400)
await chat(1, 'wrong origin', 400, 'http://127.0.0.1:4173')
assert.equal(count(), before)
console.log(
  'Temporary chat, channel separation, limits and forum links passed.',
)
const subject = await post({ place: 1, body: 'Review me' })
await post({ id: subject.id }, 204, '/reports')
await post({ id: subject.id }, 204, '/reports')
assert.equal(memory.prepare('SELECT count(*) AS n FROM reports').get().n, 1)
assert.equal((await chat(1)).threads[0].id, subject.id)
memory.prepare('UPDATE reports SET hidden=1 WHERE post=?').run(subject.id)
assert(!(await chat(1)).threads.some((t) => t.id === subject.id))
await post({ place: 1, parent: subject.id, body: 'hidden' }, 400)
for (let i = 0; i < 11; i++)
  await post(
    { place: 1, body: 'burst' },
    i < 10 ? 200 : 429,
    '/posts',
    'one guest',
  )
console.log('Report deduplication, hidden threads and burst limits passed.')
memory.close()
console.log(
  'Threads, replies and board separation passed on all ' +
    (places.length + communityIds.length) +
    ' boards.',
)
