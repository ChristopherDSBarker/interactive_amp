// Operator tool only. The web server exposes no moderator credentials or actions.
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'

const path = 'server/forum.sqlite'
const [action = 'list', value] = process.argv.slice(2)
if (!existsSync(path)) throw Error('Start the forum before reviewing reports.')
const db = new DatabaseSync(path)
try {
  if (action === 'list') {
    const rows = db
      .prepare(
        `SELECT posts.id, posts.place, posts.parent, titles.title, posts.body, reports.hidden
      FROM reports JOIN posts ON reports.post=posts.id
      LEFT JOIN titles ON titles.post=posts.id ORDER BY reports.created`,
      )
      .all()
    for (const row of rows) console.log(JSON.stringify(row))
    if (!rows.length) console.log('No reports.')
  } else {
    if (
      !['hide', 'dismiss', 'restore'].includes(action) ||
      !/^[1-9][0-9]*$/.test(value) ||
      !Number.isSafeInteger(Number(value))
    )
      throw Error('Use list, hide ID, dismiss ID or restore ID.')
    const query =
      action === 'hide'
        ? 'UPDATE reports SET hidden=1 WHERE post=? AND hidden=0'
        : 'DELETE FROM reports WHERE post=? AND hidden=' +
          (action === 'restore' ? '1' : '0')
    if (!db.prepare(query).run(Number(value)).changes)
      throw Error('No matching report in that state.')
    console.log('Review saved. Refresh the forum to see changes.')
  }
} finally {
  db.close()
}
