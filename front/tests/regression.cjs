// Reuse the interaction suites on the assembled admin, retaining their initial route.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'recy-reg-'))
const source=path.join(__dirname,'admin')
const page=fs.readFileSync(path.join(__dirname,'../dist/admin-portable.html'),'utf8')
const starts={orders:'commandes',stock:'stock',products:'produits',dashboard:'accueil',promotions:'promos',settings:'parametres',emails:'parametres/messagerie'}
for(const [key,start] of Object.entries(starts)){
 fs.writeFileSync(path.join(dir,key+'-v1-standalone.html'),page.replace("location.hash.slice(1)||'accueil'","location.hash.slice(1)||'"+start+"'"))
}
fs.copyFileSync(path.join(__dirname,'../dist/index-portable.html'),path.join(dir,'shop.html'))
const queue=fs.readdirSync(source).filter(f=>f.startsWith('test-')&&f.endsWith('.cjs'))
async function worker(){
 while(queue.length){
 const name=queue.shift()
 const code=fs.readFileSync(path.join(source,name),'utf8')
 fs.writeFileSync(path.join(dir,name),code)
 const proc=spawn(process.execPath,[name],{cwd:dir,env:{...process.env,NODE_PATH:[...module.paths,process.env.NODE_PATH].join(path.delimiter)},timeout:90000})
 let log=''
 for(const stream of [proc.stdout,proc.stderr])stream.on('data',d=>log+=d)
 const status=await new Promise(r=>proc.on('close',r))
 console.log(name,status===0?'OK':log.slice(-650))
 if(status!==0)process.exitCode=1
 }
}
Promise.all(Array.from({length:5},worker)).finally(()=>fs.rmSync(dir,{recursive:true,force:true}))
