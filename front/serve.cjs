// Serve the generated, local-only static preview. No requests reach the current store.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const root=path.join(__dirname,'dist')
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',webp:'image/webp',woff2:'font/woff2'}
function serve(port=4173){
 const server=http.createServer((req,res)=>{
  const url=req.url.split('?')[0]
  const file=url==='/'?'index.html':url==='/admin'?'admin.html':url.slice(1)
  if(!/^((admin|index)\.(js|css|html)|assets\/[\w-]+\.(webp|svg|woff2))$/.test(file)||!['GET','HEAD'].includes(req.method)){
   res.writeHead(404);return res.end()
  }
  fs.readFile(path.join(root,file),(err,data)=>{
   if(err){res.writeHead(404);return res.end()}
   res.writeHead(200,{
    'Content-Type':mime[file.split('.').pop()],
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob: https://shop.recytech.me; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
   })
   res.end(data)
  })
 })
 return server.listen(port,'127.0.0.1')
}
module.exports=serve
if(require.main===module)serve().on('listening',()=>console.log('http://127.0.0.1:4173/ · http://127.0.0.1:4173/admin'))
