const fs=require('node:fs')
for(const name of ['catalogue','product'])for(const suffix of ['','-standalone']){
 const path=__dirname+'/../catalogue/'+name+'-v1'+suffix+'.html'
 let html=fs.readFileSync(path,'utf8')
 for(const ext of ['css','js']){
  const start='/* shared/select.'+ext+' */',end='/* end select.'+ext+' */'
  const from=html.indexOf(start),to=html.indexOf(end)
  if(from<0||to<from)throw Error('Missing shared selector markers in '+path)
  html=html.slice(0,from+start.length)+'\n'+fs.readFileSync(__dirname+'/select.'+ext,'utf8')+html.slice(to)
 }
 fs.writeFileSync(path,html)
}
