let job=0,caption='',mlResult=null
const panel=document.createElement('div')
panel.id='ctcTools'
panel.innerHTML='<button id="ctcJson">导出逐字概率 JSON</button><button id="ctcPng">导出低置信字符掩码</button><button id="pixelPng">导出分割概率图</button>'
$('check').before(panel)
const strips=document.createElement('div')
strips.id='mlEvidence';panel.before(strips)
function resetAudit(){
 for(const id of ['ctcJson','ctcPng','pixelPng','copyText','saveEvidence'])$(id).disabled=true
 job++;caption='';mlResult=null;strips.replaceChildren()
 $('audit').hidden=true;$('readout').replaceChildren()
 $('method').textContent='';$('check').textContent=''
}
function downloadFile(name,url){
 const a=document.createElement('a');a.href=url;a.download=name;a.click()
}
$('ctcJson').onclick=()=>{
 const {mask,layers,...rest}=mlResult
 const url=URL.createObjectURL(new Blob([JSON.stringify({...rest,threshold:.85,
  layers:layers.map(({evidence,...obj})=>obj)},null,2)],{type:'application/json'}))
 downloadFile('ctc.json',url);setTimeout(()=>URL.revokeObjectURL(url),5000)
}
$('ctcPng').onclick=()=>{
 const data=mlResult.layers.flatMap(l=>l.lines)
 const m=canvas();m.width=Math.max(...data.map(r=>r.chars.length));m.height=data.length
 const ctx=m.getContext('2d')
 data.forEach((r,y)=>r.chars.forEach((ch,x)=>{
  ctx.fillStyle=ch.low?'white':'black';ctx.fillRect(x,y,1,1)
 }))
 save(m,'字符掩码')
}
$('pixelPng').onclick=()=>downloadFile('segmentation.png',mlResult.mask)
$('copyText').onclick=()=>navigator.clipboard.writeText(caption)
$('saveEvidence').onclick=()=>mlResult.layers.forEach((l,i)=>downloadFile('evidence-'+(i+1)+'.png',l.evidence))
function present(result){
 $('ctcJson').disabled=false
 mlResult=result
 caption=result.layers.map(l=>l.text).join(' || ')
 $('readout').replaceChildren();strips.replaceChildren()
 $('method').textContent='RapidOCR · PP-OCRv4'+(result.fbcnn?' · FBCNN 轻度去块':'')
 for(const layer of result.layers){
  const label=document.createElement('div');label.className='source'
  label.textContent=layer.source+'  ·  '+(-layer.angle)+'°'
  $('readout').append(label)
  layer.lines.forEach((row,i)=>{
   if(i)$('readout').append('\n')
   for(const c of row.chars){
    const node=document.createElement('span')
    node.textContent=c.char;node.title='CTC '+(c.p*100).toFixed(2)+'%'
    if(c.low)node.className='weak'
    $('readout').append(node)
   }
  })
  const img=document.createElement('img');img.src=layer.evidence;img.alt='增强文字行';strips.append(img)
 }
 if(!caption)$('readout').textContent='没有可确认的文字'
 for(const id of ['copyText','saveEvidence','ctcPng'])$(id).disabled=!caption
 $('pixelPng').disabled=!result.mask
 $('check').textContent='橙色为 CTC 峰值低于 85% 的字符。掩码按行与字符排列，白色表示低置信。分割概率图与原图等大。请人工核对。'
 if(result.layers.some(l=>l.source!=='CTC')){
  $('status').textContent=result.layers.length>1?'检出多个方向的文字':'发现疑似文字区域'
  $('reason').textContent='辅助检测检出了可读的笔画，请核对增强行与原图。'
 }
}
async function audit(){
 resetAudit()
 const id=job,primary=selected
 $('audit').hidden=false;$('readout').textContent='正在本机分析…'
 const submit=async (line,includeScreen)=>{
  const crop=line?.fused||$('detail')
  const data={detected:!!line,sparse:!!line?.sparse,angle:line?.angle??0,
   screen:includeScreen?src.toDataURL():null,evidence:line?crop.toDataURL():null}
  const response=await fetch(location.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  if(!response.ok)throw Error('推理服务错误 '+response.status)
  return response.json()
 }
 try{
  let r=await submit(primary,!reference)
  if(id!==job)return
  if(!reference&&!r.layers.length&&primary&&!primary.spectral&&w>=400&&h>=250){
   const alt=recover(weakAngle())
   if(alt){
    mask=alt.ink;lines.unshift(alt.line);selected=alt.line;mode.selectedIndex=0
    render();const q=await submit(alt.line,false)
    if(id!==job)return
    r.layers=q.layers;r.fbcnn||=q.fbcnn
    $('status').textContent='发现重复水印特征';$('reason').textContent='存在多处同周期弱信号，请人工复核。'
   }
  }
  if(!reference&&!r.layers.length&&selected&&!selected.spectral&&Math.abs(selected.angle)<6){
   lines=[];selected=null;draw();$('status').textContent='未检出明确文字行'
   $('reason').textContent='近水平候选缺少文字佐证。'
  }
  r.detected=!!lines.length||!!r.layers.length
  present(r)
 }catch(e){if(id===job){$('readout').textContent='推理失败，请检查本机服务';mlResult={error:String(e)}}}
}
