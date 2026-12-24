const { DatabaseSync, backup } = require('node:sqlite')
const fs = require('node:fs'),
  path = require('node:path')

async function snapshot(source, target) {
  const db = new DatabaseSync(source, { readOnly: true })
  try {
    fs.closeSync(fs.openSync(target, 'wx', 0o600))
    try {
      await backup(db, target)
      const copy = new DatabaseSync(target, { readOnly: true })
      try {
        if (
          copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
          copy.prepare('PRAGMA foreign_key_check').get()
        )
          throw Error('Copie non valide')
        return copy.prepare('SELECT count(*) orders,coalesce(sum(total),0) cents FROM orders').get()
      } finally {
        copy.close()
      }
    } catch (error) {
      fs.unlinkSync(target)
      throw error
    }
  } finally {
    db.close()
  }
}
module.exports = { snapshot }
if (require.main === module) {
  process.umask(0o077)
  const dir = path.join(__dirname, 'data')
  const target = path.join(dir, 'snapshot-' + Date.now() + '.sqlite')
  snapshot(path.join(dir, 'sandbox.sqlite'), target)
    .then((stats) => console.log(target, stats))
    .catch((e) => {
      console.error(e.message)
      process.exitCode = 1
    })
}
