// One build writes dist. Only start readers once all bundles are ready.
const { spawn } = require('node:child_process')
const { availableParallelism } = require('node:os')
const { readdirSync } = require('node:fs')
const path = require('node:path')

async function run(folder, ...args) {
  const started = Date.now()
  const name = folder === 'backend' ? 'backend' : folder + '/' + args[0]
  const child = spawn(process.execPath, args, {
    cwd: path.join(__dirname, folder),
    stdio: 'inherit',
  })
  const [code, signal] = await require('node:events').once(child, 'close')
  if (code !== 0) throw Error(name + ' failed (' + (signal || code) + ')')
  console.log(name, ((Date.now() - started) / 1000).toFixed(1) + 's')
}

async function verify() {
  const front = (file) => run('front', 'tests/' + file + '.cjs')
  const tests = readdirSync(path.join(__dirname, 'backend/test'))
    .filter((name) => name.endsWith('.test.cjs'))
    .map((name) => 'test/' + name)
  if (!tests.length) throw Error('No backend tests found')
  const groups = {
    admin: [() => front('regression')],
    browser: [() => front('browser'), () => front('security'), () => front('edge')],
    backend: [() => run('backend', '--test', ...tests)],
  }
  const [target, ...extra] = process.argv.slice(2)
  if (extra.length) throw Error('Expected only one test target')
  if (target && !Object.hasOwn(groups, target)) {
    const file = 'test-' + target + '.cjs'
    if (!readdirSync(path.join(__dirname, 'front/tests/admin')).includes(file))
      throw Error('Unknown test target: ' + target)
    await run('front', 'build.cjs', '--portable')
    return front('admin/test-' + target)
  }
  await run('front', 'build.cjs', ...(target === 'backend' ? [] : ['--portable']))
  const queue = target
    ? groups[target]
    : [...groups.admin, groups.browser[0], ...groups.backend, ...groups.browser.slice(1)]
  async function worker() {
    while (queue.length) {
      const job = queue.shift()
      try {
        await job()
      } catch (error) {
        console.error(error)
        process.exitCode = 1
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, Math.ceil(availableParallelism() / 2)) }, worker))
}
verify().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
