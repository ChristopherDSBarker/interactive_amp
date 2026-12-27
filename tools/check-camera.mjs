// Exercise the live binary relay without opening a port or using a player's save.
import assert from 'node:assert/strict'
import { PassThrough, Readable } from 'node:stream'
import { createPlayService } from '../application/play-service.mjs'

import { attachPose, extractPose } from '../application/camera-pose.js'
const service = createPlayService({ places: [] }, ':memory:')
const id = '1'.repeat(32),
  screen = '2'.repeat(32)
const report = (state) => service.act({ op: 'patrol', id, state }, 'local')
const { stream } = report({ screen }).navigation
function request(data) {
  const binary = Buffer.isBuffer(data)
  const req = Readable.from([binary ? data : Buffer.from(JSON.stringify(data))])
  req.method = 'POST'
  req.headers = {
    origin: 'http://localhost',
    host: 'localhost',
    'content-type': binary ? 'application/octet-stream' : 'application/json',
  }
  const res = new PassThrough()
  res.setHeader = res.flushHeaders = res.writeHead = () => {}
  return service.handle(req, res).then(() => res)
}
function frame(number, owner = screen) {
  const seq = Buffer.alloc(4)
  seq.writeUInt32BE(number)
  return Buffer.concat([
    Buffer.from(id + owner + stream),
    seq,
    Buffer.from([255, 216, 255, 217]),
  ])
}
await assert.rejects(request({ op: 'watchCamera', id, stream: 'stale' }))
const view = await request({ op: 'watchCamera', id, stream })
try {
  assert(report({ screen }).capture)
  await assert.rejects(request(frame(1, '3'.repeat(32))))
  await request(frame(2))
  await request(frame(1))
  await request(frame(2))
  const delivered = view.read()
  assert.equal(delivered.length, 12)
  assert.equal(delivered.readUInt32BE(0), 4)
  assert.equal(delivered.readUInt32BE(4), 2)
  assert.deepEqual(delivered.subarray(8), Buffer.from([255, 216, 255, 217]))
  const pose = { row: 2, frame: 3, direction: -1, rise: 45.5, lunge: -14 }
  assert.equal(extractPose(delivered.subarray(8)).pose, undefined)
  await request(Buffer.from(attachPose(frame(3), pose)))
  const packet = view.read()
  assert.equal(packet.readUInt32BE(4), 3)
  const decoded = extractPose(packet.subarray(8))
  assert.deepEqual(decoded.pose, pose)
  assert.deepEqual(decoded.jpeg, delivered.subarray(8))
  const next = report({ screen: '4'.repeat(32), activate: true })
  assert(!next.capture)
  assert(view.writableEnded)
  await assert.rejects(request(frame(3)))
  console.log('Live camera ordering, screen isolation and handoff passed.')
} finally {
  view.destroy()
  service.close()
}
