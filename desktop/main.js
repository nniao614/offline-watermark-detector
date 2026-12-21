const {app,BrowserWindow,Menu,session}=require('electron')
const path=require('node:path')
app.setName('明水印检测')
app.setAppUserModelId('Offline.WatermarkDetector')
app.commandLine.appendSwitch('disable-background-networking')
let main
if(!app.requestSingleInstanceLock())app.quit()
else{
 app.on('second-instance',()=>{if(main){if(main.isMinimized())main.restore();main.focus()}})
 app.whenReady().then(()=>{
 Menu.setApplicationMenu(null)
 const ses=session.fromPartition('audit')
 ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_,done)=>done({cancel:true}))
 ses.setPermissionRequestHandler((_,permission,done)=>done(permission==='clipboard-sanitized-write'))
 main=new BrowserWindow({width:1330,height:910,minWidth:920,minHeight:650,backgroundColor:'#f4f6fa',title:'明水印检测',webPreferences:{session:ses,nodeIntegration:false,contextIsolation:true,sandbox:true,devTools:false,spellcheck:false}})
 main.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 main.webContents.on('will-navigate',e=>e.preventDefault())
 main.loadFile(path.join(__dirname,'index.html'))
 main.on('closed',()=>{main=null})
 })
 app.on('window-all-closed',()=>app.quit())
}
