const fs = require('node:fs')
const path = require('node:path')
const [base, revision] = process.argv.slice(2)
if (!/^[a-f0-9]{40}$/.test(revision)) throw Error('Invalid release')
const dir = path.join(base, 'catalogue-' + revision)
const files = {}
for (const name of fs.readdirSync(dir, { recursive: true })) {
  const file = path.join(dir, name)
  if (fs.lstatSync(file).isFile()) files[name] = fs.readFileSync(file, 'base64')
}
process.stdout.write(
  JSON.stringify({ revision, files, page: fs.readFileSync(path.join(base, 'home.ejs'), 'base64') }),
)
