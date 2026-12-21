const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const ready=TesseractCore({wasmBinary:bytes('{{tesseract-core-lstm.wasm}}'),TesseractProgress:()=>{},printErr:()=>{}}).then(m=>{
 m.FS.writeFile('eng.traineddata',bytes('{{eng.traineddata}}'))
 const api=new m.TessBaseAPI()
 if(api.Init(null,'eng',1,null))throw Error('init')
 api.SetVariable('tessedit_pageseg_mode','7')
 return {m,api}
})
let chinese
onmessage=async({data:{id,images,short,block}})=>{
 try{
 const engine=await ready,m=engine.m,results=[]
 if(!chinese){
 m.FS.writeFile('chi_sim.traineddata',bytes('{{chi_sim.traineddata}}'))
 chinese=new m.TessBaseAPI()
 if(chinese.Init(null,'chi_sim',1,null))throw Error('init')
 chinese.SetVariable('tessedit_pageseg_mode','7')
 }
 for(const api of (short?[chinese,engine.api]:[engine.api,chinese])){
 api.SetVariable('tessedit_pageseg_mode',block?'6':'7')
 for(let png of images){
 m.FS.writeFile('/input',new Uint8Array(png))
 api.SetImageFile(1,0)
 const text=api.GetUTF8Text().trim()
 if(text){
 let clean=text.replace(/(?<=[一-鿿])[ \t]+(?=[一-鿿]|[-_])/g,'').replace(/([-_])\s+(?=[一-鿿\d])/g,'$1')
 let twice=clean.match(/^(.{5,}?)\s*\1$/u)
 if(twice&&/[^0-9]/.test(twice[1]))clean=twice[1]
 results.push({text:clean,conf:api.MeanTextConf(),lang:api===chinese?'zh':'en'})
 }
 api.Clear()
 }
 }
 postMessage({id,results,short})
 }catch(err){postMessage({id,error:String(err)})}
}
