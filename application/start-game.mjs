import { createPlayService } from './play-service.mjs'
// The game serves a fixed list of assets. Source PDFs and database files stay private.
import { createServer } from 'node:http'
import { readFileSync, createReadStream } from 'node:fs'
const campus = JSON.parse(readFileSync('application/campus.json'))
const play = createPlayService(campus)
const files = new Set([
  'index.html',
  'sidiya.webp',
  'campus.js',
  'monsters.js',
  'combat-space.js',
  'campus.css',
  'campus.json',
  'chat.js',
  'play.js',
  'staff.js',
  'character.js',
  'camera-link.js',
  'camera-pose.js',
  'profile-bridge.html',
  'profile-bridge.js',
  'manager.html',
  'together.html',
  'manager.js',
  'manager.css',
  ...[
    'player',
    'partner',
    'boss-1',
    'boss-2',
    'boss-3',
    'boss-4',
    'boss-5',
  ].flatMap((name) => [
    'cast/' + name + '.png',
    'cast/' + name + '-portrait.png',
  ]),
])
for (const p of campus.places)
  for (const sheet of p.sheets) files.add('plan-sheets/' + sheet.slug + '.json')
createServer((req, res) => {
  const file = req.url === '/' ? 'index.html' : req.url.slice(1)
  if (req.headers.host === '127.0.0.1:4181' && file === 'play') {
    res.setHeader('Cache-Control', 'no-store')
    return play.handle(req, res).catch(() => {
      res.writeHead(400)
      res.end()
    })
  }
  if (file === 'guide.json' && req.headers.host === '127.0.0.1:4181') {
    res.setHeader('Content-Type', 'application/json')
    return res.end(readFileSync('dictionary/guide.json'))
  }
  if (req.headers.host !== '127.0.0.1:4181' || !files.has(file)) {
    res.writeHead(404)
    return res.end()
  }
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Type',
    {
      html: 'text/html',
      webp: 'image/webp',
      png: 'image/png',
      js: 'text/javascript',
      css: 'text/css',
      json: 'application/json',
    }[file.split('.').pop()],
  )
  createReadStream('application/' + file)
    .on('error', () => res.destroy())
    .pipe(res)
}).listen(4181, '127.0.0.1', () =>
  console.log('PLU campus · http://127.0.0.1:4181/'),
)

// Keep the original plaza bookmark working with one game and one save origin.
createServer((req, res) => {
  if (req.headers.host !== '127.0.0.1:4173' || req.url !== '/') {
    res.writeHead(404)
  } else {
    res.writeHead(302, {
      Location: 'http://127.0.0.1:4181/#1',
      'Cache-Control': 'no-store',
    })
  }
  res.end()
})
  .on('error', (error) =>
    console.warn('Legacy bookmark unavailable:', error.message),
  )
  .listen(4173, '127.0.0.1')
