const {app,BrowserWindow,Menu,session,dialog}=require('electron')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const path=require('node:path')
app.setName('明水印检测')
app.setAppUserModelId('Offline.WatermarkDetector')
app.commandLine.appendSwitch('disable-background-networking')
const check=process.argv.includes('--smoke-test')
let main,service,quitting=false
function fail(message){
 if(quitting)return
 quitting=true
 if(check)console.error(message)
 else dialog.showErrorBox('明水印检测',message)
 app.exit(1)
}
function stop(){
 quitting=true
 if(service&&!service.killed)service.kill()
}
function start(){
 const root=path.join(process.resourcesPath,'engine')
 const child=service=spawn(path.join(root,'python.exe'),['-B','-u','-X','utf8','ml/app.py','--no-open','--watch-stdin'],{
  cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe']
 })
 child.stderr.on('data',data=>{if(check)console.error(String(data))})
 child.on('error',()=>fail('无法启动本地识别服务，请重新安装。'))
 child.on('exit',()=>fail('本地识别服务已退出，请重新启动应用。'))
 const timer=setTimeout(()=>fail('本地模型启动超时，请检查可用内存。'),120000)
 createInterface({input:child.stdout}).once('line',url=>{
  clearTimeout(timer)
  if(!/^http:\/\/127\.0\.0\.1:\d+\/[A-Za-z0-9_-]{40}$/.test(url))return fail('本机地址校验失败。')
  openWindow(url).catch(()=>fail('无法载入本地检测界面。'))
 })
}
async function openWindow(url){
 const ses=session.fromPartition('audit')
 ses.setProxy && await ses.setProxy({mode:'direct'})
 ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},
  (req,done)=>done({cancel:req.url!==url}))
 ses.setPermissionRequestHandler((_,permission,done)=>done(permission==='clipboard-sanitized-write'))
 main=new BrowserWindow({show:!check,width:1330,height:910,minWidth:920,minHeight:650,backgroundColor:'#f4f6fa',title:'明水印检测',webPreferences:{session:ses,nodeIntegration:false,contextIsolation:true,sandbox:true,devTools:false,spellcheck:false,backgroundThrottling:!check}})
 main.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 main.webContents.on('will-navigate',e=>e.preventDefault())
 main.on('closed',()=>{main=null})
 await main.loadURL(url)
 if(check){
  const ok=await main.webContents.executeJavaScript(`(async()=>{
   document.getElementById('demo').click()
   for(let i=0;i<900;i++){
    await new Promise(resolve=>setTimeout(resolve,100))
    if(mlResult)return !!(mlResult.detected && mlResult.mask && mlResult.layers?.some(l=>l.lines.some(r=>r.chars.length)))
   }
   return false
  })()`)
  stop()
  app.exit(ok?0:2)
 }
}
app.on('before-quit',stop)
app.on('will-quit',stop)
app.on('quit',stop)
if(!app.requestSingleInstanceLock())app.exit(3)
else{
 app.on('second-instance',()=>{if(main){if(main.isMinimized())main.restore();main.focus()}})
 app.whenReady().then(()=>{Menu.setApplicationMenu(null);start()})
 app.on('window-all-closed',()=>app.quit())
}
