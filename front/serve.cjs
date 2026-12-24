// Static, loopback-only preview. Never serve the repository or a directory listing.
const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const root = path.join(__dirname, 'dist')
const mime = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  woff2: 'font/woff2',
}
const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': require('./policy.cjs')(),
}

function serve(port = 4173, app = null, publicHost = null, stripe = false) {
  const responseHeaders = app
    ? {
        ...headers,
        ...(stripe
          ? {
              'Permissions-Policy':
                'camera=(self), microphone=(), geolocation=(), payment=(self "https://js.stripe.com" "https://checkout.stripe.com")',
            }
          : {}),
        'Content-Security-Policy': require('./policy.cjs')(undefined, undefined, false, true, stripe),
      }
    : headers
  const server = http
    .createServer((req, res) => {
      function reject(status, extra = {}) {
        res.writeHead(status, { ...headers, ...extra })
        res.end()
      }
      if (
        publicHost
          ? req.headers.host !== publicHost
          : !['127.0.0.1', 'localhost'].some(
              (host) => req.headers.host === host + ':' + req.socket.localPort,
            )
      )
        return reject(403)
      if (app) {
        if (app(req, res, responseHeaders)) return
      }
      if (!['GET', 'HEAD'].includes(req.method)) return reject(405, { Allow: 'GET, HEAD' })
      const url = req.url.split('?')[0]
      const file = url === '/' ? 'index.html' : url === '/admin' ? 'admin.html' : url.slice(1)
      if (
        !url.startsWith('/') ||
        !/^((admin|index)\.(js|css|html)|assets\/[\w-]+\.(webp|svg|woff2))$/.test(file)
      )
        return reject(404)
      const full = path.join(root, file)
      fs.realpath(full, (err, real) => {
        if (err || real !== full) return reject(404)
        fs.readFile(real, (error, data) => {
          if (error) return reject(404)
          if (app && file === 'index.html') {
            data = Buffer.from(data.toString().replace('<html lang=', '<html data-connected lang='))
          }
          const ext = file.split('.').pop()
          const extra = {}
          if (ext !== 'html') {
            const hash = crypto.createHash('sha256').update(data).digest('hex')
            const etag = '"' + hash.slice(0, 16) + '"'
            const versioned =
              new URLSearchParams(req.url.split('?')[1] || '').get('v') === hash.slice(0, 10)
            extra.ETag = etag
            extra['Cache-Control'] = file.startsWith('assets/')
              ? 'public, max-age=86400'
              : versioned
                ? 'public, max-age=31536000, immutable'
                : 'public, no-cache'
            if (req.headers['if-none-match'] === etag) {
              res.writeHead(304, { ...responseHeaders, ...extra })
              return res.end()
            }
          }
          res.writeHead(200, {
            ...responseHeaders,
            ...extra,
            'Content-Type': mime[ext],
            'Content-Length': data.length,
          })
          res.end(req.method === 'HEAD' ? undefined : data)
        })
      })
    })
    .on('upgrade', (_, socket) => socket.destroy())
  return server.listen(port, '127.0.0.1')
}
module.exports = serve
if (require.main === module)
  serve().on('listening', () => console.log('http://127.0.0.1:4173/ · http://127.0.0.1:4173/admin'))
