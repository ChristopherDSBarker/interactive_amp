// Run in the publication checkout. Compare the Git index, not just the working tree.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const git = (...args) =>
  execFileSync('git', args, { maxBuffer: 8 * 1024 * 1024 })
const files = git('ls-files', '-z').toString().split('\0').filter(Boolean)
for (const name of files) {
  assert(
    !/(^|\/)(server\/(?!\.gitignore$)|\.env|node_modules\/|research\/|updated_restored\/|sprites\/)|\.(osm|pdf|sqlite.*|md)$|plu-map\.png$/i.test(
      name,
    ),
    name,
  )
}
const indexFile = (name) => git('show', ':' + name)
const campus = JSON.parse(indexFile('application/campus.json'))
assert.equal(campus.illustrative, true, 'Only publish example interiors')
assert.deepEqual(Object.keys(campus).sort(), [
  'boundary',
  'credit',
  'detail',
  'green',
  'illustrative',
  'mobility',
  'paths',
  'places',
])
const rooms = files.filter((f) => f.startsWith('application/plan-sheets/'))
const expected = campus.places.flatMap((place) =>
  place.sheets.map(
    (_, i) =>
      'application/plan-sheets/place-' +
      place.id +
      '-floor-' +
      (i + 1) +
      '.json',
  ),
)
assert.deepEqual(rooms.sort(), expected.sort())
const temp = mkdtempSync(join(tmpdir(), 'forum-up-rooms-'))
try {
  execFileSync(process.execPath, ['tools/build-example-rooms.mjs', temp])
  for (const file of ['application/campus.json', ...rooms])
    assert(
      indexFile(file).equals(readFileSync(join(temp, file))),
      'Unexpected geometry in ' + file,
    )
  for (const file of ['website/forum/board.js', 'application/manager.js'])
    assert(
      indexFile(file).equals(readFileSync(file)),
      'Rebuild and stage ' + file,
    )
  console.log(
    'Checked staged bundles, excluded file types and ' +
      rooms.length +
      ' generated interiors.',
  )
} finally {
  rmSync(temp, { recursive: true, force: true })
}
