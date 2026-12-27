// Optional development gateway for a trusted local network. The default game
// still listens on loopback. No source maps, database files or directory listings.
import { createServer, request } from 'node:http'
import { networkInterfaces } from 'node:os'
import { randomBytes } from 'node:crypto'
const testing = process.argv[2] === '--loopback-test'
const addresses = Object.values(networkInterfaces())
  .flat()
  .filter(
    (i) =>
      i.family === 'IPv4' &&
      !i.internal &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address),
  )
const ip = testing
  ? '127.0.0.1'
  : process.argv[2] || (addresses.length === 1 ? addresses[0].address : null)
if (!testing && !addresses.some((i) => i.address === ip)) {
  console.log('Private addresses:', addresses.map((i) => i.address).join(', '))
  console.error(
    'Supply the host computer’s private IPv4 address. Example: npm run game:lan -- 192.168.1.10',
  )
  process.exit(1)
}
const host = ip + ':4182'
const ticket = randomBytes(24).toString('hex')
createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (
    req.headers.host !== host ||
    (req.method === 'POST' && req.headers.origin !== 'http://' + host)
  ) {
    res.writeHead(403)
    return res.end()
  }
  if (req.url === '/join/' + ticket) {
    res.writeHead(303, {
      'Set-Cookie': 'campus=' + ticket + '; HttpOnly; SameSite=Strict; Path=/',
      Location: '/',
    })
    return res.end()
  }
  if (!req.headers.cookie?.split('; ').includes('campus=' + ticket)) {
    res.writeHead(403)
    return res.end('Use the invite from the host.')
  }
  const forum = req.url.startsWith('/forum/')
  const path = forum ? req.url.slice(6) : req.url
  if (!['GET', 'POST'].includes(req.method) || !/^\/(?!\/)/.test(path)) {
    res.writeHead(404)
    return res.end()
  }
  const port = forum ? 4180 : 4181
  const upstream = request(
    {
      hostname: '127.0.0.1',
      port,
      path,
      method: req.method,
      headers: {
        origin: 'http://127.0.0.1:' + (path.startsWith('/chat?') ? 4181 : port),
        'content-type': req.headers['content-type'] || 'text/plain',
      },
    },
    (response) => {
      res.writeHead(response.statusCode, {
        'Content-Type': response.headers['content-type'] || 'text/plain',
      })
      response.pipe(res)
    },
  )
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502)
    res.end('Start the game and forum first.')
  })
  res.on('close', () => upstream.destroy())
  req.pipe(upstream)
}).listen(4182, ip, () =>
  console.log(
    'Trusted Wi-Fi only, unencrypted. Stop with Ctrl+C. Private invite: http://' +
      host +
      '/join/' +
      ticket,
  ),
)
