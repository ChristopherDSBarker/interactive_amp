// Exercise the real game pose selection and the forum canvas without a save or server.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
const source = readFileSync('application/campus.js', 'utf8')
const renderer = readFileSync('website/forum/Sprite.jsx', 'utf8')
assert.deepEqual(
  readFileSync('website/forum/player.png'),
  readFileSync('application/cast/player.png'),
)
const actions = {
  jump: { elapsed: 0, duration: 100 },
  attack: { elapsed: 0, duration: 100 },
}
const gameCalls = [],
  forumCalls = []
const context = (calls) =>
  new Proxy(
    {},
    {
      get:
        (_, method) =>
        (...args) =>
          calls.push([method, ...args]),
    },
  )
const draw = vm.runInNewContext(
  `(()=>{
  ${source.slice(source.indexOf('let playerPose'), source.indexOf('// Only pick an offset'))}
  return (phase,direction)=>{sprite(hero,1,direction,phase);return playerPose}
})()`,
  {
    hero: {},
    partner: {},
    idleFrame: 2,
    reducedMotion: { matches: false },
    running: false,
    actions,
    ctx: context(gameCalls),
  },
)
const surface = { dataset: {} }
const render = vm.runInNewContext(
  `(()=>{
  ${renderer.slice(renderer.indexOf('const names'), renderer.indexOf('// Only draw'))}
  ${renderer.slice(renderer.indexOf('function draw('), renderer.indexOf('function reset()'))}
  return draw
})()`,
  { surface, ctx: context(forumCalls), image: {}, reduced: { matches: false } },
)
for (const [phase, jump, attack, row] of [
  [0, 0, 0, 0],
  [3.4, 0, 0, 1],
  [0, 42, 0, 3],
  [0, 0, 25, 2],
  [0, 50, 60, 2],
]) {
  for (const facing of [-1, 1]) {
    actions.jump.elapsed = jump
    actions.attack.elapsed = attack
    const pose = draw(phase, facing)
    assert.equal(pose.row, row)
    assert.equal(pose.direction, facing)
    assert.equal(pose.rise > 0, jump > 0)
    assert.equal(Math.sign(pose.lunge), attack ? facing : 0)
    render(pose)
    const crop = (calls) =>
      calls
        .filter(([method]) => method === 'drawImage')
        .at(-1)
        .slice(2, 6)
    assert.deepEqual(crop(gameCalls), crop(forumCalls))
    assert.equal(
      forumCalls.filter(([method]) => method === 'scale').at(-1)[1],
      facing * 0.84,
    )
  }
}
console.log(
  'Game and forum sprite crops, facing, jump and attack combinations passed.',
)
