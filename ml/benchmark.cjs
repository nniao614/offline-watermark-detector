const fs=require('fs'),path=require('path'),{spawn}=require('child_process')
const {chromium}=require('playwright')
const {once}=require('events')
const [root,out]=process.argv.slice(2)
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROME||undefined})
 const server=spawn(process.env.PYTHON||'python3',[path.join(__dirname,'app.py'),'--no-open'],{stdio:['ignore','pipe','inherit']})
 try{
  const url=await Promise.race([once(server.stdout,'data').then(a=>String(a[0]).trim()),once(server,'exit').then(()=>{throw Error('server exited')})])
  const page=await browser.newPage()
  page.on('pageerror',e=>console.error('UI',e.message))
  await page.route('**/*',route=>route.request().url()===url?route.continue():route.abort())
  await page.goto(url)
  const files=fs.readdirSync(root).filter(f=>/\.(png|jpe?g)$/i.test(f)).sort()
  const fd=fs.openSync(out,'wx')
  for(const name of files){
   const png=/png$/i.test(name)
   await page.evaluate(()=>{mlResult=null})
   const start=Date.now()
   await page.setInputFiles('#file',{name:png?'input.png':'input.jpg',mimeType:png?'image/png':'image/jpeg',buffer:fs.readFileSync(path.join(root,name))})
   await page.waitForFunction(()=>mlResult!==null,null,{timeout:90000})
   const r=await page.evaluate(()=>{
    const {mask,layers,...result}=mlResult
    return {...result,text:caption,layers:layers?.map(({evidence,...layer})=>layer)}
   })
   if(r.error)throw Error(r.error)
   fs.writeSync(fd,JSON.stringify({filename:name,...r,ms:Date.now()-start})+'\n')
  }
  fs.closeSync(fd)
 }finally{server.kill();await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
