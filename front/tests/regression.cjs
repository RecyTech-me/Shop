// Run the unmodified build in independent processes with bounded concurrency.
const fs = require('node:fs'),
  path = require('node:path')
const { spawn } = require('node:child_process')
const source = path.join(__dirname, 'admin')
const queue = fs.readdirSync(source).filter((f) => f.startsWith('test-') && f.endsWith('.cjs'))
async function worker() {
  while (queue.length) {
    const name = queue.shift()
    const proc = spawn(process.execPath, [name], { cwd: source, timeout: 90000 })
    let log = ''
    for (const stream of [proc.stdout, proc.stderr]) stream.on('data', (d) => (log += d))
    const status = await new Promise((r) => proc.on('close', r))
    console.log(name, status === 0 ? 'OK' : log.slice(-650))
    if (status !== 0) process.exitCode = 1
  }
}
Promise.all(Array.from({ length: 5 }, worker)).catch((error) => {
  console.error(error)
  process.exitCode = 1
})
