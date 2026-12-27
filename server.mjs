import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
const db = new DatabaseSync('server/forum.sqlite')
db.exec(
  'CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY, place INTEGER, author TEXT, body TEXT, parent INTEGER, created INTEGER)',
)
// Titles are optional so legacy discussions remain readable without a rewrite.
db.exec(
  'CREATE TABLE IF NOT EXISTS titles(post INTEGER PRIMARY KEY REFERENCES posts(id), title TEXT NOT NULL)',
)
const add = db.prepare(
  'INSERT INTO posts(place,author,body,parent,created) VALUES(?,?,?,?,?)',
)
if (!db.prepare('SELECT id FROM posts LIMIT 1').get()) {
  for (const [p, name, msg] of [
    [0, 'Kai', 'Anyone up for sketching the plaza? I’ll bring extra pencils.'],
    [
      0,
      'June',
      'Tip for new Lutes — click the building, then choose Enter to explore the drawings.',
    ],
    [
      1,
      'Mia',
      'Looking for a study buddy for web development. Meet by the round table?',
    ],
  ])
    add.run(p, name, msg, null, 0)
}
const places = JSON.parse(readFileSync('application/campus.json')).places.map(
  ({ name, id }) => ({ name, id }),
)
const keys = new Set(places.map((p) => p.id))
const assets = {
  '/plaza.png': 'plaza.png',
  '/study.png': 'study.png',
  '/board.css': 'board.css',
  '/': 'index.html',
  '/board.js': 'board.js',
}
// Chat is temporary. Only explicit forum posts belong in the permanent database.
const channels = new Map()
let sequence = 0
const recentThreads = db.prepare(`
 SELECT id,place,author,coalesce(titles.title,substr(body,1,100)) AS title
 FROM posts LEFT JOIN titles ON titles.post=posts.id
 WHERE parent IS NULL AND (?='campus' OR place=?)
 ORDER BY id DESC LIMIT 3`)
async function chat(req, res) {
  const origin = 'http://127.0.0.1:4181'
  if (req.headers.origin !== origin) throw Error()
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Vary', 'Origin')
  const room = new URL(req.url, origin).searchParams.get('room')
  if (
    room !== 'campus' &&
    (!keys.has(Number(room)) || String(Number(room)) !== room)
  )
    throw Error()
  const messages = channels.get(room) || []
  if (req.method === 'POST') {
    if (req.headers['content-type'] !== 'text/plain;charset=UTF-8')
      throw Error()
    req.setEncoding('utf8')
    let body = ''
    for await (const part of req) {
      body += part
      if (body.length > 240) throw Error()
    }
    if (!body.trim()) throw Error()
    const log = channels.get(room) || messages
    log.push({ id: ++sequence, body: body.trim(), time: Date.now() })
    channels.set(room, log.slice(-50))
  } else if (req.method !== 'GET') throw Error()
  res.setHeader('Content-Type', 'application/json')
  res.end(
    JSON.stringify({
      messages: channels.get(room) || [],
      threads: recentThreads.all(room, room),
    }),
  )
}
createServer(async (req, res) => {
  try {
    if (req.headers.host !== '127.0.0.1:4180') throw Error()
    res.setHeader('Cache-Control', 'no-store')
    if (req.url.startsWith('/chat?')) return await chat(req, res)
    if (req.url === '/places') {
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify(places))
    }
    if (req.url === '/posts') {
      if (req.method === 'POST') {
        if (
          req.headers.origin !== 'http://127.0.0.1:4180' ||
          req.headers['content-type'] !== 'application/json'
        )
          throw Error()
        let data = ''
        req.setEncoding('utf8')
        for await (const chunk of req) {
          data += chunk
          if (data.length > 4096) throw Error()
        }
        const { place, body, parent = null, title = '' } = JSON.parse(data)
        if (
          !keys.has(place) ||
          typeof title !== 'string' ||
          title.length > 120 ||
          (parent !== null && title !== '') ||
          typeof body !== 'string' ||
          !body.trim() ||
          body.length > 400
        )
          throw Error()
        if (
          parent !== null &&
          (!Number.isSafeInteger(parent) ||
            !db
              .prepare(
                'SELECT id FROM posts WHERE id=? AND place=? AND parent IS NULL',
              )
              .get(parent, place))
        )
          throw Error()
        db.exec('BEGIN IMMEDIATE')
        try {
          const result = add.run(
            place,
            'Guest',
            body.trim(),
            parent,
            Date.now(),
          )
          if (title.trim())
            db.prepare('INSERT INTO titles(post,title) VALUES(?,?)').run(
              result.lastInsertRowid,
              title.trim(),
            )
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      } else if (req.method !== 'GET') throw Error()
      res.setHeader('Content-Type', 'application/json')
      return res.end(
        JSON.stringify(
          db
            .prepare(
              'SELECT posts.*,titles.title FROM posts LEFT JOIN titles ON titles.post=posts.id ORDER BY posts.id DESC',
            )
            .all(),
        ),
      )
    }
    if (!Object.hasOwn(assets, req.url)) {
      res.writeHead(404)
      return res.end()
    }
    const file = assets[req.url]
    res.setHeader(
      'Content-Type',
      file.endsWith('png')
        ? 'image/png'
        : 'text/' + (file.endsWith('js') ? 'javascript' : file.split('.')[1]),
    )
    res.end(readFileSync('website/forum/' + file))
  } catch {
    res.writeHead(400)
    res.end('Invalid request')
  }
}).listen(4180, process.env.BIND_ADDRESS || '127.0.0.1')
