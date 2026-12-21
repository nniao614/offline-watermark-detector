
'use strict'
const $=id=>document.getElementById(id),canvas=()=>document.createElement('canvas'),src=canvas(),view=canvas(),screenEl=$('screen'),mode=$('mode'),stage=$('stage')
let reference=null,w,h,raw,mask,jpeg,lines=[],selected,start,serial=0,loading=false
function params(){return [.04,[155,155,155]]}
const allowed=new Uint8Array(511*511)
for(let u=-128;u<128;u++)for(let v=-128;v<128;v++){
 let g=Math.round(-.344136*u-.714136*v),r=Math.round(1.402*v)-g,b=Math.round(1.772*u)-g
 if(Math.abs(r)<=255&&Math.abs(b)<=255)allowed[(r+255)*511+b+255]=1
}
// Sliding box mean with replicated borders.
function mean(f,r){
 let t=new Float32Array(w*h),out=new Float32Array(w*h),d=2*r+1
 for(let y=0;y<h;y++){
  let i=y*w,s=f[i]*r
  for(let x=0;x<=r;x++)s+=f[i+Math.min(w-1,x)]
  for(let x=0;x<w;x++){t[i+x]=s/d;s+=f[i+Math.min(w-1,x+r+1)]-f[i+Math.max(0,x-r)]}
 }
 for(let x=0;x<w;x++){
  let s=f[x]*r
  for(let y=0;y<=r;y++)s+=f[x+w*Math.min(h-1,y)]
  for(let y=0;y<h;y++){out[x+y*w]=s/d;s+=t[x+w*Math.min(h-1,y+r+1)]-t[x+w*Math.max(0,y-r)]}
 }
 return out
}
function field(k){
 let f=new Int16Array(w*h)
 for(let i=0,j=0;i<f.length;i++,j+=4)f[i]=k===4?raw[j]-raw[j+1]:k===5?raw[j+2]-raw[j+1]:(raw[j]+2*raw[j+1]+raw[j+2])>>2
 return f
}
function setRef(data,title){
 reference=data
 $('removeRef').hidden=!data
 $('refName').textContent=title
 mode.options[0].text=data?'双图差异增强':'水印增强'
}
$('ref').onclick=()=>$('refFile').click()
$('removeRef').onclick=()=>{setRef(null,'');detect()}
$('refFile').onchange=async e=>{
 let file=e.target.files[0],ticket=serial
 e.target.value=''
 if(!file)return
 try{
 let im=await createImageBitmap(file)
 if(ticket!==serial){im.close();return}
 if(im.width!==w||im.height!==h){im.close();alert('底图尺寸不一致，请选择 '+w+' × '+h+' 的图片。');return}
 let c=canvas();c.width=w;c.height=h
 let ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(im,0,0);im.close()
 setRef(ctx.getImageData(0,0,w,h).data,file.name);detect()
 }catch(err){alert('无法处理底图，请检查图片。')}
}
// Vote for translations of the selected strokes, then extend along the baseline.
// A repeated layout implies other translations via a+b-c. Verify each on
// original visible strokes; do not extrapolate glyphs or assume tile spacing.
function bridge(copies,pts,stride,ink,valid,l){
 let initial=copies.slice(),peaks=new Map()
 for(let a of initial)for(let b of initial)for(let c of initial){
 let x=a.dx+b.dx-c.dx,y=a.dy+b.dy-c.dy
 if(Math.abs(x)>=w||Math.abs(y)>=h)continue
 for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
 let k=(y+dy)*stride+x+dx
 peaks.set(k,(peaks.get(k)||0)+1)
 }
 }
 let matches=[];for(let i=copies.length-1;i>0;i--){let p=copies[i];if((peaks.get(p.dy*stride+p.dx)||0)<initial.length*2+2)copies.splice(i,1)}
 for(let [k,n] of peaks){
 if(n<Math.max(6,initial.length*1.35))continue
 let dy=Math.round(k/stride),dx=k-dy*stride
 if(initial.some(p=>Math.hypot(p.dx-dx,p.dy-dy)<20))continue
 let good=0,total=0
 for(let j=0;j<pts.length;j+=2){
 let x=pts[j]%stride+dx,y=Math.floor(pts[j]/stride)+dy
 if(x<0||y<0||x>=w||y>=h)continue
 let q=y*w+x
 if(valid[q]){total++;if(ink[q])good++}
 }
 if(good>45&&good>total*.56)matches.push({dx,dy,score:good*good/total,n})
 }
 for(let p of matches.sort((a,b)=>b.score-a.score)){
 if(copies.every(o=>Math.hypot(p.dx-o.dx,p.dy-o.dy)>24))copies.push(p)
 if(copies.length>=32)break
 }
}

function extendLine(l,jpeg,valid=null){
 let t=l.angle*Math.PI/180,c=Math.cos(t),s=Math.sin(t),L=Math.hypot(l.X-l.x,l.Y-l.y)
 if(L<90||w*h>9000000||(!l.strong&&Math.abs(l.angle)<6))return
 let pts=[],all=[],stride=2*w
 for(let i=0;i<jpeg.length;i++)if(jpeg[i]){
 let x=i%w,y=Math.floor(i/w),u=(x-l.x)*c+(y-l.y)*s,v=(y-l.y)*c-(x-l.x)*s
 all.push(y*stride+x)
 if(u>0&&u<L&&Math.abs(v)<10)pts.push(y*stride+x)
 }
 if(pts.length<120||all.length>600000)return
 let votes=new Uint8Array(stride*h*2),origin=stride*h+w
 for(let k=0;k<150;k++){
 let shift=origin-pts[Math.floor(k*pts.length/150)]
 for(let j=0;j<all.length;j++)votes[shift+all[j]]++
 }
 let candidates=[]
 for(let i=0;i<votes.length;i++)if(votes[i]>=(l.strong?22:34)){
 let dx=i%stride-w,dy=Math.floor(i/stride)-h
 if(Math.hypot(dx,dy)<45)continue
 let x=l.x+dx,y=l.y+dy
 if(!l.strong&&(Math.min(x,y,l.X+dx,l.Y+dy)<0||Math.max(x,l.X+dx)>=w||Math.max(y,l.Y+dy)>=h))continue
 candidates.push({dx,dy,score:votes[i]})
 }
 let partial=[],copies=[{dx:0,dy:0}]
 for(let p of candidates.sort((a,b)=>b.score-a.score).slice(0,400)){
 if(copies.some(o=>Math.hypot(p.dx-o.dx,p.dy-o.dy)<35))continue
 let hits=0,noise=0,visible=0,usable=0
 for(let j=0;j<pts.length;j+=3){
 let q=pts[j],x=q%stride+p.dx,y=Math.floor(q/stride)+p.dy
 if(x<0||x>=w||y<0||y>=h)continue;visible++;if(valid&&valid[y*w+x])usable++;if(jpeg[y*w+x])hits++
 if(jpeg[(y+16)*w+x])noise++
 }
 if(hits>(l.strong?Math.max(pts.length*.09,visible*.62):pts.length*.077)&&hits>noise*2+20)copies.push(p)
 else if(valid&&hits>Math.max(pts.length*.055,usable*.61,noise*3+22))partial.push(p)
 if(copies.length>=18)break
 }
 if(!l.strong&&copies.length>=7){
 let scores=copies.map(p=>{
 let n=0,a=0,b=0,both=0
 for(let u=0;u<L;u++)for(let v=-12;v<=12;v++){
 let x=Math.round(l.x+u*c-v*s),y=Math.round(l.y+u*s+v*c)
 let r=jpeg[y*w+x]>0,q=jpeg[(y+p.dy)*w+x+p.dx]>0
 n++;a+=r;b+=q;both+=r&&q
 }
 return (both*n-a*b)/Math.sqrt(Math.max(1,a*b*(n-a)*(n-b)))
 })
 copies=copies.filter((p,i)=>!i||scores[i]>=Math.max(.18,.57*Math.max(...scores.slice(1))))
 }
 let sparse=valid&&copies.length>=3&&copies.length<7;if(sparse)for(let p of partial){
 if(copies.every(o=>Math.hypot(p.dx-o.dx,p.dy-o.dy)>35))copies.push(p)
 if(copies.length>=18)break
 }
 if(sparse&&copies.length>=5)bridge(copies,pts,stride,jpeg,valid,l)
 if(copies.length<3)return
 function extent(start,dir){
 let gap=0,last=start
 for(let u=start;gap<46&&Math.abs(u-start)<650;u+=dir){
 let n=0
 for(let v=-10;v<=10;v++){
 let x=Math.round(l.x+u*c-v*s),y=Math.round(l.y+u*s+v*c)
 if(!l.strong&&(x<0||x>=w||y<0||y>=h))continue
 let hits=0
 for(let p of copies)if(x+p.dx>=0&&x+p.dx<w&&jpeg[(y+p.dy)*w+x+p.dx])hits++
 if(hits>=Math.max(2,copies.length*.24))n++
 }
 if(n>=2){last=u;gap=0}else gap++
 }
 return last+dir*6
 }
 let a=l.strong?0:extent(0,-1),b=l.strong?L:extent(L,1)
 l.X=l.x+b*c;l.Y=l.y+b*s;l.x+=a*c;l.y+=a*s;l.copies=copies
}
// Recover integer-level changes against the most frequent local RGB background.
// No global assumption about the original background or JPEG encoder.
// Align in original pixel coordinates; let only usable backgrounds vote.
function fuse(l,ink){
 let t=l.angle*Math.PI/180,co=Math.cos(t),si=Math.sin(t)
 let L=Math.hypot(l.X-l.x,l.Y-l.y),margin=280,half=100,W=Math.ceil(L)+2*margin,H=2*half
 let values=new Uint8ClampedArray(W*H),weights=new Float32Array(W),rows=new Float32Array(H)
 for(let i=0;i<W;i++)for(let j=0;j<H;j++){
 let x=Math.round(l.x+(i-margin)*co-(j-half)*si),y=Math.round(l.y+(i-margin)*si+(j-half)*co),n=0,q=0,sum=0
 for(let {dx,dy} of l.copies){
 let X=x+dx,Y=y+dy
 if(X<0||X>=w||Y<0||Y>=h)continue
 let k=Y*w+X
 if(!l.known[k])continue
 n++;if(ink[k]>50)q++
 sum+=ink[k]
 }
 if(n&&q&&q>=Math.min(2,Math.ceil(l.copies.length*.13))){
 let a=Math.min(255,Math.max(0,(sum/n-12)*1.55))
 if(q===1&&n>=3)a*=.45
 values[i+j*W]=a
 if(a>86&&Math.abs(j-half)<23){weights[i]++;rows[j]++}
 }
 }
 // Find the longest connected run of supported columns, including off-screen ends.
 let a=margin,b=W-margin,center=(a+b)>>1
 for(let dir of [-1,1]){
 let gap=0
 for(let i=center;i>=0&&i<W&&gap<34;i+=dir){
 if(weights[i]>=3){gap=0;if(dir<0)a=i;else b=i}else gap++
 }
 }
 if(b-a<48)return
 a=Math.max(0,a-10);b=Math.min(W-1,b+10)
 let bands=[]
 for(let y=0;y<H;y++){
  let count=0
  for(let i=a;i<=b;i++)if(values[i+y*W]>90)count++
  if(count<Math.max(4,(b-a)*.06))continue
  let last=bands.at(-1)
  if(!last||y-last.end>5)bands.push({start:y,end:y});else last.end=y
 }
 bands=bands.filter(b=>b.end-b.start>=8)
 const block=bands.length===3&&bands[2].end-bands[0].start<115&&bands.every((v,i)=>!i||v.start-bands[i-1].end<25)
 if(block){
  // A timestamp or other lower line may be wider than the anchor row.
  for(let dir of [-1,1]){
   let gap=0
   for(let x=dir<0?a:b;x>=0&&x<W&&gap<32;x+=dir){
    let n=0
    for(let y=bands[0].start;y<=bands.at(-1).end;y++)if(values[x+y*W]>95)n++
    if(n>=2){gap=0;if(dir<0)a=Math.max(0,x-10);else b=Math.min(W-1,x+10)}
    else gap++
   }
  }
 }
 let best=0,angle=0,offset=0
 for(let tenth=-40;tenth<=40;tenth+=2){
 let slope=Math.tan(tenth*Math.PI/1800),hist=new Float32Array(240)
 for(let i=a;i<=b;i++)for(let j=0;j<H;j++){
 let z=values[i+j*W]
 if(z<70)continue
 let k=Math.round(j+20-(i-center)*slope)
 if(k>=0&&k<hist.length)hist[k]+=z/255
 }
 let score=0,avg=0,n=0
 for(let k=1;k<hist.length-1;k++){let v=hist[k-1]+hist[k]+hist[k+1];score+=v*v;avg+=v*k;n+=v}
 if(score>best){best=score;angle=tenth/10;offset=avg/n-half-20}
 }
 // Resample once at display resolution after estimating the baseline.
 let dest=canvas();dest.width=Math.min(12000,(b-a+1)*3);if(block){offset=(bands[0].start+bands[2].end)/2-half;l.block=true}
 dest.height=block?Math.ceil((bands[2].end-bands[0].start+20)*3):144
 let g=dest.getContext('2d'),image=g.createImageData(dest.width,dest.height),d=image.data
 let rad=angle*Math.PI/180,cs=Math.cos(t+rad),sn=Math.sin(t+rad)
 let x0=l.x+(center-margin)*co-offset*si,y0=l.y+(center-margin)*si+offset*co
 for(let y=0,index=0;y<dest.height;y++)for(let x=0;x<dest.width;x++,index+=4){
 let u=a-center+x/3,v=(y-dest.height/2)/3
 let X=x0+u*cs-v*sn,Y=y0+u*sn+v*cs
 let ix=Math.floor(X),iy=Math.floor(Y),fx=X-ix,fy=Y-iy
 let color=0
 for(let b=0;b<4;b++){
 let xx=ix+(b&1),yy=iy+(b>>1),n=0,sum=0,q=0
 for(let p of l.copies){
 let bx=xx+p.dx,by=yy+p.dy
 if(bx<0||bx>=w||by<0||by>=h)continue
 let i=by*w+bx
 if(!l.known[i])continue
 n++;sum+=ink[i];if(ink[i]>50)q++
 }
 if(n&&q&&q>=Math.min(2,Math.ceil(l.copies.length*.13))){
 let strength=Math.min(255,Math.max(0,(sum/n-14)*1.42))
 if(q===1&&n>2)strength*=.4
 color+=strength*(b&1?fx:1-fx)*(b&2?fy:1-fy)
 }
 }
 d[index]=d[index+1]=d[index+2]=color;d[index+3]=255
 }
 g.putImageData(image,0,0);l.fused=dest
}

// Match isolated groups of short, faint strokes by shape, independent of the long-line detector.
function shortText(ink,count,valid){
 if(count<180||count>w*h*.07)return
 const seen=new Uint8Array(ink.length),groups=[]
 for(let i=0;i<ink.length;i++){
 if(ink[i]<65||seen[i])continue
 let pts=[i],left=i%w,right=left,top=Math.floor(i/w),bottom=top
 seen[i]=1
 for(let k=0;k<pts.length;k++){
 let q=pts[k],x=q%w,y=Math.floor(q/w)
 left=Math.min(x,left);right=Math.max(x,right);bottom=Math.max(y,bottom)
 for(let r=Math.max(0,y-3);r<=Math.min(h-1,y+3);r++)
 for(let z=r*w+Math.max(0,x-3),end=r*w+Math.min(w-1,x+3);z<=end;z++)
 if(ink[z]>=65&&!seen[z]){seen[z]=1;pts.push(z)}
 }
 let W=right-left+1,H=bottom-top+1
 if(pts.length<55||W<17||W>123||H<10||H>89||pts.length>W*H*.54)continue
 let sx=0,sy=0
 for(let q of pts){sx+=q%w;sy+=Math.floor(q/w)}
 let mx=sx/pts.length,my=sy/pts.length,xx=0,yy=0,xy=0
 for(let q of pts){let x=q%w-mx,y=Math.floor(q/w)-my;xx+=x*x;yy+=y*y;xy+=x*y}
 let dir=Math.atan2(2*xy,xx-yy)*90/Math.PI
 if(Math.abs(dir)<9||Math.abs(dir)>75)continue
 groups.push({pts,left,top,W,H,dir})
 }
 let best=[]
 for(let a of groups.slice(0,150)){
 let matches=[{dx:0,dy:0}]
 for(let b of groups){
 if(a===b||Math.abs(a.W-b.W)>3||Math.abs(a.H-b.H)>3||Math.abs(a.dir-b.dir)>9||Math.abs(b.pts.length-a.pts.length)>a.pts.length*.32)continue
 let max=.63,offset
 for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++){
 let dx=b.left-a.left+x,dy=b.top-a.top+y,hit=0,d=dy*w+dx
 for(let q of a.pts)if(ink[q+d]>=65)hit++
 let score=hit/Math.sqrt(a.pts.length*b.pts.length)
 if(score>max){max=score;offset={dx,dy}}
 }
 if(offset)matches.push(offset)
 if(matches.length>=48)break
 }
 if(matches.length>=4&&matches.length>best.length){best=matches;best.anchor=a}
 if(best.length>=32)break
 }
 if(!best.length)return
 let {pts,dir}=best.anchor,angle=dir,area=Infinity,midX,midY,width,height
 for(let deg=Math.round(dir)-12;deg<=dir+12;deg++){
 let c=Math.cos(deg*Math.PI/180),s=Math.sin(deg*Math.PI/180),U=-Infinity,V=-Infinity,u=Infinity,v=Infinity
 for(let q of pts){
 let x=q%w,y=Math.floor(q/w),a=x*c+y*s,b=y*c-x*s
 U=Math.max(a,U);u=Math.min(a,u);V=Math.max(b,V);v=Math.min(b,v)
 }
 let A=(U-u+1)*(V-v+1)
 if(A<area){area=A;angle=deg;midX=((U+u)*c-(V+v)*s)/2;midY=((U+u)*s+(V+v)*c)/2;width=U-u+1;height=V-v+1}
 }
 if(height<8||width<height*1.2)return
 let t=angle*Math.PI/180,c=Math.cos(t),s=Math.sin(t),len=width/2+2
 let line={x:midX-c*len,y:midY-s*len,X:midX+c*len,Y:midY+s*len,angle,copies:best,short:true,known:true}
 let out=canvas(),scale=90/height
 out.width=Math.round(width*scale+62);out.height=144
 let ctx=out.getContext('2d'),im=ctx.createImageData(out.width,144),pixels=im.data
 for(let j=0,k=0;j<144;j++)for(let i=0;i<out.width;i++,k+=4){
 let u=(i-out.width/2)/scale,v=(j-72)/scale,x=midX+u*c-v*s,y=midY+u*s+v*c
 let ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy,sum=0
 for(let r=0;r<4;r++){
 let base=(iy+(r>>1))*w+ix+(r&1),weight=(r&1?fx:1-fx)*(r>>1?fy:1-fy),z=0
 for(let p of best)z+=ink[base+p.dy*w+p.dx]||0
 sum+=weight*z/best.length
 }
 pixels[k]=pixels[k+1]=pixels[k+2]=Math.min(255,sum*1.55);pixels[k+3]=255
 }
 ctx.putImageData(im,0,0);line.fused=out
 let expanded={...line,known:valid}
 fuse(expanded,ink)
 if(expanded.fused&&expanded.fused.width>3*(width+29)&&expanded.fused.width<3*(width+330)){
  expanded.short=false;return {ink,rows:[expanded]}
 }
 return {ink,rows:[line]}
}

function flatInk(){
 const n=w*h,p=new Uint32Array(raw.buffer),ink=new Uint8Array(n),known=new Uint8Array(n)
 const hist=new Map()
 for(let y=0;y<h;y+=20)for(let x=0;x<w;x+=20){
 let x1=Math.min(w,x+20),y1=Math.min(h,y+20),freq=0,bg=0
 hist.clear()
 for(let j=y;j<y1;j++)for(let i=j*w+x;i<j*w+x1;i++){
 let v=p[i],num=(hist.get(v)||0)+1
 hist.set(v,num);if(num>freq){freq=num;bg=v}
 }
 if(freq<(x1-x)*(y1-y)*.48)continue
 let r=bg&255,g=(bg>>>8)&255,b=(bg>>>16)&255
 let ar=(155-r)*.04,ag=(155-g)*.04,ab=(155-b)*.04,power=ar*ar+ag*ag+ab*ab
 if(power<1.5)continue
 for(let j=y;j<y1;j++)for(let i=j*w+x;i<j*w+x1;i++){
 if(p[i]===bg){known[i]=1;continue}
 let k=i*4,dr=raw[k]-r,dg=raw[k+1]-g,db=raw[k+2]-b
 let a=(dr*ar+dg*ag+db*ab)/power
 if(a<.09||a>1.35||Math.max(Math.abs(dr-a*ar),Math.abs(dg-a*ag),Math.abs(db-a*ab))>.96)continue
 known[i]=1;ink[i]=Math.min(255,Math.round(a*470))
 }
 }
 // Recover pixels split by a grid, window edge or text using horizontal samples.
 for(let y=0;y<h;y++)for(let x=12;x<w-12;x++){
 let i=y*w+x
 if(known[i])continue
 let color=0,votes=0
 for(let j=i-12;j<=i+12;j+=2){
 if(!votes)color=p[j]
 votes+=color===p[j]?1:-1
 }
 if(votes<3)continue
 if(p[i]===color){known[i]=1;continue}
 let r=color&255,g=(color>>>8)&255,b=(color>>>16)&255
 let ar=(155-r)*.04,ag=(155-g)*.04,ab=(155-b)*.04,power=ar*ar+ag*ag+ab*ab
 if(power<1.5)continue
 let dr=raw[4*i]-r,dg=raw[4*i+1]-g,db=raw[4*i+2]-b
 let a=(dr*ar+dg*ag+db*ab)/power
 if(a<.09||a>1.35||Math.max(Math.abs(dr-a*ar),Math.abs(dg-a*ag),Math.abs(db-a*ab))>.96)continue
 known[i]=1;ink[i]=Math.min(255,Math.round(a*470))
 }
 // Use frequent flat colors to fill thin bands between adjacent controls.
 const counts=new Map()
 for(let i=0;i<n;i+=7)counts.set(p[i],(counts.get(p[i])||0)+1)
 const palette=Array.from(counts).filter(a=>a[1]>n/1400).sort((a,b)=>b[1]-a[1]).slice(0,24)
 if(!palette.length||palette[0][1]<n/280)return
 const lookup=new Map()
 for(let [bg] of palette){
 let r=bg&255,g=bg>>>8&255,b=bg>>>16&255
 for(let t=1;t<=10;t++){
 let red=Math.round(r+(155-r)*.004*t),green=Math.round(g+(155-g)*.004*t),blue=Math.round(b+(155-b)*.004*t)
 let color=(red|(green<<8)|(blue<<16)|0xff000000)>>>0
 if(color===bg)continue
 if(!lookup.has(color))lookup.set(color,[bg,0])
 let pair=lookup.get(color)
 if(pair[0]===bg)pair[1]=Math.min(255,t*50)
 }
 }
 for(let i=0;i<n;i++){
 if(ink[i])continue
 let pair=lookup.get(p[i]);if(!pair)continue
 let votes=0
 for(let k=1;k<=14;k++)votes+=(p[i-k]===pair[0])+(p[i+k]===pair[0])
 if(votes>=4){known[i]=1;ink[i]=pair[1]}
 }
 // Ignore long axis-aligned rules and boundaries.
 function trim(from,step,len){
 let run=0
 for(let i=0,k=from;i<=len;i++,k+=step){
 if(i<len&&ink[k])run++
 else {if(run>=27)for(let a=1;a<=run;a++)ink[k-step*a]=0;run=0}
 }
 }
 for(let y=0;y<h;y++)trim(y*w,1,w)
 for(let x=0;x<w;x++)trim(x,w,h)
 let count=0
 for(let i=0;i<n;i++)if(ink[i]>=65)count++
 if(count<130||count>n*.21)return
 const compact=()=>shortText(ink,count,known)
 let rows=findLines(ink,count)
 if(!rows.length)return compact()
 for(let l of rows){
 let len=Math.hypot(l.X-l.x,l.Y-l.y),dx=(l.X-l.x)/len,dy=(l.Y-l.y)/len
 let bins=new Float32Array(25),sum=0,tiles=0,off=0
 for(let j=0;j<len;j++){
 let stem=0
 for(let k=-12;k<=12;k++){
 let u=Math.round(l.x+dx*j-dy*k),v=Math.round(l.y+dy*j+dx*k)
 if(u<0||u>=w||v<0||v>=h)continue
 if(ink[v*w+u]>=65){bins[k+12]++;sum++;stem++}
 }
 if(stem>=3)tiles++
 if(!stem)off++
 }
 let spread=0
 for(let a of bins)if(a>len*.09)spread++
 if(spread<5||tiles<len*.14||off>len*.6||Math.max(...bins)>len*.91)l.score=0
 else l.score*=Math.sqrt(len)*(1+Math.min(4,rows.filter(r=>Math.abs(r.angle-l.angle)<2).length)*.28)
 }
 rows=rows.filter(l=>l.score).sort((a,b)=>b.score-a.score)
 if(!rows.length)return compact()
 for(let l of rows.slice(0,3)){
 l.strong=true
 if(Math.hypot(l.X-l.x,l.Y-l.y)<128)continue
 extendLine(l,ink,known)
 if(l.copies){
 if(Math.hypot(l.X-l.x,l.Y-l.y)<180){let small=compact();if(small&&small.rows[0].copies.length>=l.copies.length*1.5)return small}
 l.known=known;fuse(l,ink)
 return {ink,rows:[l,...rows.filter(x=>x!==l)]}
 }
 }
 return compact()||{ink,rows}
}

// Local flat-block contrast and a second estimator for thin, uniform UI borders.
function residuals(g,w,h){
 const n=w*h, R=new Float32Array(n), T=new Uint8Array(n), support=new Uint8Array(n)
 const W=w>>3,H=h>>3,M=new Float32Array(W*H),range=new Uint8Array(W*H)
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  let a=255,b=0,z=0
  for(let j=0;j<8;j++)for(let i=(8*y+j)*w+x*8,k=0;k<8;k++,i++){
   let v=g[i];a=Math.min(a,v);b=Math.max(b,v);z+=v
  }
  M[y*W+x]=z/64;range[y*W+x]=b-a
 }
 for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){
  const k=y*W+x,m=M[k],sign=Math.sign(155-m)
  if(range[k]>10||Math.abs(m-155)<13)continue
  let bg=m
  for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
   let t=k+j*W+i
   if(range[t]<=8&&(bg-M[t])*sign>0&&Math.abs(M[t]-m)<6)bg=M[t]
  }
  for(let j=0;j<8;j++)for(let i=(8*y+j)*w+8*x,r=0;r<8;r++,i++){
   R[i]=Math.min(6,Math.max(0,(g[i]-bg)*sign));support[i]=1
  }
 }
 for(let i=w*8;i<n-w*8;i++){
  for(let d=8;d<=8*w;d*=w){
   const a=g[i-d],v=g[i]-a
   if(v&&g[i+d]===a&&Math.abs(a-155)>12&&Math.abs(v)<7&&v*(155-a)>0)T[i]++
   if(w<=1)break
  }
 }
 return {R,T,support}
}
// Harmonic sum on the projection. Spectrum via radix-2 FFT.
function spectrum(v){
 let N=1;while(N<Math.max(16384,v.length))N*=2
 const a=new Float64Array(N),b=new Float64Array(N);a.set(v)
 for(let i=1,j=0;i<N;i++){
  let k=N>>1;while(j&k){j^=k;k>>=1}j|=k
  if(i<j){let z=a[i];a[i]=a[j];a[j]=z}
 }
 for(let m=2;m<=N;m*=2){
  let u=Math.cos(2*Math.PI/m),v=Math.sin(2*Math.PI/m)
  for(let i=0;i<N;i+=m){
   let c=1,s=0
   for(let j=i;j<i+m/2;j++){
    let k=j+m/2,p=a[k]*c-b[k]*s,q=a[k]*s+b[k]*c
    a[k]=a[j]-p;b[k]=b[j]-q;a[j]+=p;b[j]+=q
    let t=c*u-s*v;s=s*u+c*v;c=t
   }
  }
 }
 for(let i=0;i<N/2;i++)a[i]=Math.hypot(a[i],b[i])
 return a
}
function periodic(f,w,h,angle){
 const t=angle*Math.PI/180,c=Math.cos(t),s=Math.sin(t),D=Math.ceil(Math.hypot(w,h))+2
 let row=new Float64Array(2*D),mass=0
 for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++,k++)if(f[k]){
  row[D+Math.round(y*c-x*s)]+=f[k];mass+=f[k]
 }
 if(mass<100)return
 let a=spectrum(row),peak=0,P=0
 for(let j=55;j<220;j+=.25){
  let score=0
  for(let i=1;i<=6;i++)score+=a[Math.round(a.length*i/j)]/mass
  if(score>peak){P=j;peak=score}
 }
 let sy=peak/6
 if(sy<.014)return
 let C=0,S=0
 for(let i=0;i<row.length;i++){
  let ph=2*Math.PI*(i-D)/P
  C+=row[i]*Math.cos(ph);S+=row[i]*Math.sin(ph)
 }
 const phase=P*Math.atan2(S,C)/(2*Math.PI)
 let plus=new Float64Array(2*D),minus=new Float64Array(2*D),total=0,num=0,rows=new Map()
 for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++,k++)if(f[k]){
  let v=(y*c-x*s-phase)/P,r=Math.round(v)
  if(Math.abs(v-r)>.12)continue
  const i=D+Math.round(x*c+y*s)
  plus[i]+=f[k];minus[i]+=r%2?-f[k]:f[k];total+=f[k];num++
  rows.set(r,(rows.get(r)||0)+f[k])
 }
 if(total<70)return
 let odds=spectrum(minus),even=spectrum(plus),sx=0,L=0
 for(let j=82;j<=600;j+=.25){
  let q=0
  for(let i=1;i<=8;i++)q+=(i%2?odds:even)[Math.round(odds.length*i/j)]/total
  if(q>sx){L=j;sx=q}
 }
 let dx=0,dy=0
 for(let i=0;i<minus.length;i++){
  dx+=minus[i]*Math.cos((i-D)*2*Math.PI/L);dy+=minus[i]*Math.sin((i-D)*2*Math.PI/L)
 }
 return {P,L,sy,sx:sx/8,frac:total/mass,phase,center:L*Math.atan2(dy,dx)/(2*Math.PI),nr:[...rows.values()].filter(a=>a>total*.018).length,angle}
}
// Refine the two periods by aligning distant copies. Use row parity for stagger.
function weakAngle(){
 const a=$('tilt').valueAsNumber
 return Number.isFinite(a)?-Math.min(80,Math.max(-80,a)):-30
}
function recover(angle){
 const g=new Uint8Array(w*h)
 for(let i=0;i<g.length;i++)g[i]=Math.round(.299*raw[4*i]+.587*raw[4*i+1]+.114*raw[4*i+2])
 const {R,T,support}=residuals(g,w,h)
 const r=periodic(R,w,h,angle),t=periodic(T,w,h,angle)
 const agree=r&&t&&Math.abs(r.P-t.P)<2.5
 if(!t||t.sx<.065)return
 const harmonic=r&&Math.abs(t.P-2*r.P)<.09*r.P&&r.sy>.3&&t.sy>.18&&r.nr>=4
 if(!(agree&&r.sy>.05&&t.sy>.06&&t.nr>=4||t.sy>.22&&t.frac>.48&&t.nr>=7||harmonic))return
 let {P,L,center,phase}=harmonic?r:t
 const c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180)
 // Cross-check phase in separated parts of the image.
 let hit=[0,0,0,0],all=[0,0,0,0],n=0
 for(let i=0;i<T.length;i++)if(T[i]){
  const x=i%w,y=Math.floor(i/w),v=(y*c-x*s-phase)/P,k=Math.floor(x*4/w)
  all[k]++;n++
  if(Math.abs(v-Math.round(v))<.12)hit[k]++
 }
 if(n<100||hit.filter((v,k)=>v>=10&&v>all[k]*.285).length<3)return
 // Sparse edge-only evidence supports detection but cannot justify transcription.
 let coverage=0
 for(let i=0;i<support.length;i+=7)coverage+=support[i]
 let sparse=coverage*7<g.length*.07||t.nr<7||(!agree&&t.sy<.3)
 if(!sparse){
  if(agree&&r.sy>t.sy*.8)P=r.P
  // Fractional periods are important after a resize. Prefer integer geometry only
  // where distant repetitions actually support it.
  const points=[]
  for(let i=0;i<T.length;i++)if(T[i]){
   let x=i%w,y=Math.floor(i/w),v=y*c-x*s,u=x*c+y*s
   points.push([u,v])
  }
  let step=Math.max(1,Math.floor(points.length/8000))
  function refine(p,vertical){
   let best=-Infinity,res=p,origin=0
   for(let j=-12;j<=12;j++){
    let a=p+j/16,A=0,B=0
    for(let k=0;k<points.length;k+=step){
     let [x,y]=points[k],row=Math.round((y-phase)/P)
     if(!vertical&&Math.abs(y-phase-row*P)>.12*P)continue
     let q=2*Math.PI*(vertical?y/a:x/a-row*.5)
     A+=Math.cos(q);B+=Math.sin(q)
    }
    let score=A*A+B*B
    if(score>best){best=score;res=a;origin=a*Math.atan2(B,A)/(2*Math.PI)}
   }
   return [res,origin]
  }
  // Minimize subpixel drift across the field. Integer-spaced repetitions
  // are common on source-resolution screens, fractional ones after resizing.
  const savedP=P,savedL=L
  ;[P,phase]=refine(P,true);[L,center]=refine(L,false)
  if(Math.abs(savedP-Math.round(savedP))<.1&&Math.abs(t.P-savedP)<.35){
   P=savedP
   if(Math.abs(savedL-Math.round(savedL))<=.25)L=Math.round(savedL)
  }else if(Math.abs(P-savedP)>.28)P=savedP
  if(Math.abs(L-savedL)>.32)L=savedL
  if(agree&&Math.abs(t.L-r.L)<.45&&Math.abs(t.P-r.P)<.35){
   L=(t.L+r.L)/2
   if(Math.abs(L-Math.round(L))<.16)L=Math.round(L)
  }
  let cx=0,cy=0,vx=0,vy=0
  for(let [x,y] of points){
   let q=2*Math.PI*y/P
   vx+=Math.cos(q);vy+=Math.sin(q)
  }
  phase=P*Math.atan2(vy,vx)/(2*Math.PI)
  for(let [x,y] of points){
   let row=Math.round((y-phase)/P)
   if(Math.abs(y-phase-row*P)>P*.12)continue
   let q=2*Math.PI*(x/L-row*.5)
   cx+=Math.cos(q);cy+=Math.sin(q)
  }
  center=L*Math.atan2(cy,cx)/(2*Math.PI)
 }
 const width=Math.round(L*.78),height=48,M=width*height
 const z=new Float32Array(M),cnt=new Float32Array(M),ink=new Uint8Array(g.length)
 let bins=new Map()
 for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++,k++){
  if(!support[k]&&!T[k])continue
  let v=y*c-x*s-phase,j=Math.round(v/P),a=v-j*P
  if(Math.abs(a)>=22)continue
  let u=x*c+y*s-center-j%2*L/2,i=Math.round(u/L),b=u-i*L
  if(Math.abs(b)>=width/2-2)continue
  let value=support[k]?R[k]:0
  if(sparse)value=T[k]?2:value
  else if(!support[k])continue
  if(value>.35){
   ink[k]=Math.min(255,value*135)
   let key=j*65536+i,p=bins.get(key)
   if(!p){p={x:0,y:0,n:0};bins.set(key,p)}
   p.x+=x;p.y+=y;p.n++
  }
  let X=b+width/2,Y=a+24,I=Math.floor(X),J=Math.floor(Y)
  for(let l=0;l<4;l++){
   let xx=I+(l&1),yy=J+(l>>1),q=yy*width+xx
   let weight=(1-Math.abs(X-xx))*(1-Math.abs(Y-yy))
   z[q]+=weight*value;cnt[q]+=weight
  }
 }
 let regions=[...bins.values()].filter(p=>p.n>=10).sort((a,b)=>b.n-a.n)
 if(regions.length<3)return
 for(let p of regions){p.x/=p.n;p.y/=p.n}
 let p=regions[0],len=Math.min(width*.42,Math.max(30,Math.sqrt(p.n)*2))
 const line={x:p.x-c*len,y:p.y-s*len,X:p.x+c*len,Y:p.y+s*len,angle,period:[L,P],score:t.sy,
   spectral:true,sparse,regions:regions.length,known:true}
 const out=canvas();out.width=width*3;out.height=height*3
 let ctx=out.getContext('2d'),img=ctx.createImageData(out.width,out.height)
 let vals=[]
 for(let i=0;i<M;i++){z[i]/=Math.max(sparse?1:4,cnt[i]);vals.push(z[i])}
 vals.sort((a,b)=>a-b)
 const base=vals[Math.floor(M*.55)],high=vals[Math.floor(M*.992)]
 if(high<=base+.04)return
 const smooth=new Float32Array(M)
 // Regularized sharpening on the folded plane. Estimate local leakage
 // with a symmetric kernel and suppress background far from the baseline.
 const planes=[]
 for(let strength of (sparse?[0]:[.5,1.4,2.8])){
 smooth.fill(0)
 for(let j=2;j<height-2;j++)for(let i=2;i<width-2;i++){
  let k=j*width+i,sum=0
  for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++)sum+=z[k+y*width+x]
  smooth[k]=sparse?z[k]:z[k]+strength*(z[k]-sum/25)
  if(!sparse&&Math.abs(j-24)>Math.min(18,P*.105+2))smooth[k]=0
 }
 for(let y=0,k=0;y<out.height;y++)for(let x=0;x<out.width;x++,k+=4){
  let pos=Math.floor(y/3)*width+Math.floor(x/3),f=x%3/3,b=y%3/3
  let v=((1-f)*smooth[pos]+f*smooth[pos+1])*(1-b)+((1-f)*smooth[pos+width]+f*smooth[pos+width+1])*b
  let val=255*((v-base)/(high-base)-(.13+strength*.08))*1.45
  if(strength===1.4)val=255*((v-base)/(high-base)-.17)*1.28
  img.data[k]=img.data[k+1]=img.data[k+2]=val;img.data[k+3]=255
 }
 const plane=canvas();plane.width=out.width;plane.height=out.height
 plane.getContext('2d').putImageData(img,0,0);planes.push(plane)
 }
 line.planes=planes;line.fused=planes[1]||planes[0]
 return {ink,line}
}

function detect(){
 let n=w*h,[a,c]=params(),f=field(3),avg=mean(f,7),edges=new Uint8Array(n)
 mask=new Uint8Array(n);jpeg=new Uint8Array(n)
 let m=0,q=0
 for(let i=0,j=0;i<n;i++,j+=4){
 let r=raw[j],g=raw[j+1],b=raw[j+2]
 if(!allowed[(r-g+255)*511+b-g+255]){jpeg[i]=255;q++}
 if(Math.abs(f[i]-avg[i])>Math.max(14,a*150))edges[i]=1
 }
 let clutter=mean(edges,4)
 for(let k=0;k<3;k++){
 for(let i=0;i<n;i++)f[i]=raw[i*4+k]
 avg=mean(f,7)
 for(let i=0;i<n;i++){
 let delta=f[i]-avg[i],target=(c[k]-avg[i])*a
 if(Math.abs(delta)>Math.abs(target)*1.4+1.4||delta*Math.sign(target)<-1.25||clutter[i]>.025)mask[i]=255
 else if(mask[i]!==255&&Math.abs(delta)>=Math.max(1.02,.18*Math.abs(target))&&delta*target>0)mask[i]=Math.max(mask[i],Math.min(250,Math.round(260*Math.abs(delta)/Math.max(1,Math.abs(target)))))
 }}
 for(let i=0;i<n;i++)if(mask[i]===255)mask[i]=0;else if(mask[i]>=65)m++
 if(reference){
 m=0
 let changed=0
 for(let i=0;i<n;i++){
 let dot=0,norm=0,power=0
 for(let k=0;k<3;k++){
 let j=4*i+k,delta=raw[j]-reference[j],expected=a*(c[k]-reference[j])
 dot+=delta*expected;norm+=expected*expected;power+=delta*delta
 }
 if(power>0)changed++
 let strength=dot/Math.max(.5,norm)
 mask[i]=strength>.08&&strength<1.65&&power-dot*strength<4?Math.min(255,Math.round(280*strength)):0
 if(mask[i]>=65)m++
 }
 lines=m/n<.35?findLines(mask,m):[]
 mode.selectedIndex=0
 $('reason').textContent='双图中 '+(100*changed/n).toFixed(2)+'% 的像素有变化。'+(changed/n>.45?'差异较大，请检查画面对齐情况。':'仅显示与水印混色方向相符的变化。')
 }else{
 let clean=jpeg.slice(),cnt=0;for(let i=0;i<n;i++){if(clutter[i]>.025)clean[i]=0;if(clean[i])cnt++}
 let adaptive=flatInk()
 let normal=m/n<.35?findLines(mask,m):[],special=q/n<.35&&cnt/n<.14?findLines(clean,cnt):[]
 if((adaptive?.rows[0].short&&!special.some(l=>Math.hypot(l.X-l.x,l.Y-l.y)>170))||adaptive?.rows[0].copies&&(!special.length||adaptive.rows[0].copies.length>=5||adaptive.rows[0].X-adaptive.rows[0].x>180)){
 mask=adaptive.ink;normal=adaptive.rows;special=[]
 }else if(adaptive&&!normal.length&&!special.length&&adaptive.rows[0].score>13000&&q/n<.4){
 mask=adaptive.ink;normal=adaptive.rows
 }
 lines=normal.length?normal:special
 if(special.length&&(!normal.length||special[0].score>normal[0].score*.5)) {
 extendLine(special[0],jpeg)
 if(special[0].copies){normal=[];lines=special}
 }
 if(normal.length&&!normal[0].copies&&normal[0].angle!==0){normal[0].strong=true;extendLine(normal[0],mask.map(x=>x>=65?255:0))}
 mode.selectedIndex=normal.length?0:special.length?2:0
 $('status').textContent=lines.length?'发现疑似文字区域':'未检出明确文字行'
 $('reason').textContent=(lines.length?'已自动提取水印，见图下方。':'可切换视图，沿疑似文字拖线核对。')+'JPEG 色差异常占 '+(100*q/n).toFixed(2)+'%。'+(q/n>.35?' 色差噪声过多，已停用该通道自动定位。建议在水印所在电脑直接截取原尺寸 PNG，避开远程画面缩放。':'')
 }
 // The default inclination of the watermark is upward-right.
 if(!reference&&w>=400&&h>=250&&(!lines.length||!lines[0].known&&!(lines[0].copies?.length>=3))){
   const rec=recover(weakAngle())
   if(rec&&(!lines[0]?.known||Math.abs(lines[0].angle)<10||!rec.line.sparse)){
    mask=rec.ink;lines=[rec.line,...lines];mode.selectedIndex=0
   }
 }
 const reviewCandidates=lines.slice()
 // Isolated edges are poor evidence. Retain repeated or aligned strokes.
 if(!reference&&lines.length&&!lines[0].known&&!(lines[0].copies?.length>=3)){
   lines=[];$('reason').textContent='仅有弱候选，未确认重复笔画。展开“复核候选区域”查看。'
 }
 $('status').textContent=lines.length?'发现疑似文字区域':'未检出明确文字行'
 if(lines[0]?.spectral){
  $('status').textContent='发现重复水印特征'
  $('reason').textContent='已检测到多处同相位弱信号。'+(lines[0].sparse?'残留不足以还原完整文字，请复核局部。':'请核对周期叠加图。')
 }else if(lines[0]?.known){
 $('status').textContent='发现重复水印特征'
 $('reason').textContent='已根据局部底色分离浅色笔画，自动对齐 '+lines[0].copies.length+' 处相似文字。请核对下方水印图。'
 }
 $('hits').replaceChildren()
 reviewCandidates.forEach((l,i)=>{let btn=document.createElement('button');btn.textContent='区域 '+(i+1)+'　('+Math.round(l.x)+', '+Math.round(l.y)+')　'+l.angle+'°';btn.region=l;btn.onclick=()=>{$('review').open=true;choose(l)};$('hits').append(btn)})
 selected=lines[0];if(selected)selected.channel=mode.selectedIndex;render();$('review').open=false;audit()
}
// Project candidate pixels onto possible text baselines and compare adjacent bands.
function findLines(map,count){
 if(count<45)return []
 let step=Math.max(1,Math.ceil(count/90000)),xs=[],ys=[],j=0
 for(let i=0;i<map.length;i++)if(map[i]>=65&&j++%step===0){xs.push(i%w);ys.push(Math.floor(i/w))}
 let len=Math.ceil(Math.hypot(w,h))+100,best=[]
 for(let angle=-75;angle<=75;angle+=3){
 let t=angle*Math.PI/180,s=Math.sin(t),c=Math.cos(t),bins=new Int32Array(len*2)
 for(let i=0;i<xs.length;i++)bins[len+Math.floor(ys[i]*c-xs[i]*s)]++
 for(let i=1;i<bins.length;i++)bins[i]+=bins[i-1]
 let peaks=[]
 for(let k=35;k<bins.length-35;k++){
 let mid=bins[k+9]-bins[k-9],side=bins[k+29]-bins[k-29]-mid
 if(mid*step>=45&&mid>side*1.25+9)peaks.push([k-len,mid-side*.55])
 }
 let used=[]
 for(let [v] of peaks.sort((a,b)=>b[1]-a[1])){
 if(used.some(e=>Math.abs(e-v)<18))continue
 if(used.length>=15)break
 used.push(v)
 let cols=new Int32Array(2*len),low=new Int32Array(2*len),high=new Int32Array(2*len)
 for(let i=0;i<xs.length;i++){
 let d=ys[i]*c-xs[i]*s-v,u=len+Math.round(xs[i]*c+ys[i]*s)
 if(Math.abs(d)<=11){cols[u]++;if(d<-2)low[u]++;if(d>2)high[u]++}
 }
 let first=-1,last=-1,total=0,lo=0,hi=0,occupied=0
 for(let i=0;i<cols.length;i++){
 if(cols[i]){if(first<0)first=i;last=i;total+=cols[i];lo+=low[i];hi+=high[i];occupied++}
 if(first>=0&&i-last>15){
 let width=last-first+1,density=total*step/width
 if(width>=54&&density>.65&&density<12&&occupied>width*.27&&Math.min(lo,hi)>total*.12){
 let a=first-len-5,b=last-len+5
 let cx=(a+b)*.5*c-v*s,cy=(a+b)*.5*s+v*c
 let thick=0
 for(let z=first;z<=last;z++)if(cols[z]>=3)thick++
 if(thick>=width*.12&&(angle!==0||Math.min(cy,h-cy)>13))best.push({x:a*c-v*s,y:a*s+v*c,X:b*c-v*s,Y:b*s+v*c,angle,score:total+Math.min(lo,hi)})
 }
 first=-1;total=lo=hi=occupied=0
 }}
 }}
 let result=[]
 for(let l of best.sort((a,b)=>b.score-a.score)){
 if(result.every(o=>Math.hypot(l.x+l.X-o.x-o.X,l.y+l.Y-o.y-o.Y)>58))result.push(l)
 if(result.length===12)break
 }
 return result
}
function render(){
 let k=mode.selectedIndex,ctx=view.getContext('2d'),gain=40
 if(k===1)ctx.drawImage(src,0,0)
 else{
 let img=ctx.createImageData(w,h),d=img.data,f=k>2&&field(k),avg=f&&mean(f,7)
 for(let i=0,j=0;i<w*h;i++,j+=4){
 d[j]=d[j+1]=d[j+2]=k===0?255-mask[i]*gain/32:k===2?jpeg[i]:128+gain*(f[i]-avg[i]);d[j+3]=255
 }
 ctx.putImageData(img,0,0)
 }
 choose(selected)
}
function draw(line=selected){
 let ctx=screenEl.getContext('2d');ctx.drawImage(view,0,0)
 if(!line)return
 let {x,y,X,Y}=line
 ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(Y-y,X-x));ctx.lineWidth=Math.max(1,w/(screenEl.clientWidth||w)*1.6);ctx.strokeStyle='#ff752b';ctx.strokeRect(-4,-19,Math.hypot(X-x,Y-y)+8,38);ctx.restore()
}
function choose(line){
 selected=line;draw()
 Array.from($('hits').children).forEach((b,i)=>b.classList.toggle('active',b.region===line))
 $('detail').hidden=$('crop').hidden=!line;$('info').textContent=''
 if(!line)return
 let {x,y,X,Y}=line,t=Math.atan2(Y-y,X-x),width=Math.ceil(Math.hypot(X-x,Y-y))+16,patch=$('detail')
 patch.width=Math.min(12000,width*3);patch.height=144
 let ctx=patch.getContext('2d')
 ctx.scale(patch.width/width,3);ctx.translate(8,24);ctx.rotate(-t);ctx.drawImage(view,-x,-y)
 patch.style.maxWidth=patch.width+'px'
 $('info').textContent='旋正预览　'+(t*180/Math.PI).toFixed(1)+'°'
 if(!line.spectral&&lines.includes(line)&&[0,2].includes(mode.selectedIndex))alignCopies(line,width,t)
}
function alignCopies(line,width,t){
 let target=$('detail'),ctx=target.getContext('2d'),single=ctx.getImageData(0,0,target.width,target.height)
 let temp=canvas();temp.width=width;temp.height=48
 let g=temp.getContext('2d',{willReadFrequently:true})
 function strip(l){
 g.setTransform(1,0,0,1,0,0);g.fillStyle=mode.selectedIndex===0?'white':'black';g.fillRect(0,0,width,48)
 g.translate(8,24);g.rotate(-t);g.drawImage(view,-l.x,-l.y)
 let pixels=g.getImageData(0,0,width,48).data
 return Uint8Array.from({length:width*48},(_,i)=>mode.selectedIndex===0?255-pixels[i*4]:pixels[i*4])
 }
 let base=strip(line),sum=Float32Array.from(base),points=[],copies=1
 for(let i=6*width;i<42*width;i++)if(base[i]>125&&i%width>=6&&i%width<width-6)points.push(i)
 if(points.length<35&&!line.short&&!line.fused)return
 if(line.copies&&mode.selectedIndex===line.channel){
 for(let {dx,dy} of line.copies.slice(1)){
 let f=strip({x:line.x+dx,y:line.y+dy})
 for(let i=0;i<sum.length;i++)sum[i]+=f[i]
 copies++
 }
 }else for(let l of lines){
 if(l===line||l.angle!==line.angle||Math.abs(Math.hypot(l.X-l.x,l.Y-l.y)+16-width)>12||Math.hypot(l.x-line.x,l.y-line.y)<38)continue
 let f=strip(l),best=.42*points.length,offset
 for(let y=-5;y<=5;y++)for(let x=-5;x<=5;x++){
 let off=y*width+x,score=0
 for(let i of points)if(f[i+off]>125)score++
 if(score>best){best=score;offset=off}
 }
 if(offset===undefined)continue
 for(let i=0;i<sum.length;i++)sum[i]+=f[i+offset]||0
 copies++
 }
 if(copies<2)return
 let img=g.createImageData(width,48)
 for(let i=0;i<sum.length;i++){
 let z=Math.min(255,Math.max(0,(sum[i]/copies-18)*(line.copies?2.15:1.4)))
 img.data.set([z,z,z,255],4*i)
 }
 g.putImageData(img,0,0)
 if(line.fused&&mode.selectedIndex===0){
 target.width=Math.max(target.width,line.fused.width);target.height=156+line.fused.height
 ctx.putImageData(single,0,0);ctx.drawImage(line.fused,0,156)
 }else{target.height=300;ctx.putImageData(single,0,0);ctx.drawImage(temp,0,156,target.width,144)}
 $('info').textContent+='　上图为单处，下图为 '+copies+' 处相似区域叠加，请核对差异'
}
function fit(){
 if(!raw)return
 screenEl.style.width=Math.round(w*(+$('zoom').value||Math.min((stage.clientWidth-4)/w,(stage.clientHeight-4)/h)))+'px'
 screenEl.style.flex='none';screenEl.style.height='auto';screenEl.style.alignSelf='center';draw()
}
function point(e){let r=screenEl.getBoundingClientRect();return [Math.max(0,Math.min(w-1,(e.clientX-r.left)*w/r.width)),Math.max(0,Math.min(h-1,(e.clientY-r.top)*h/r.height))]}
screenEl.onpointerdown=e=>{screenEl.setPointerCapture(e.pointerId);$('review').open=true;start=point(e)}
screenEl.onpointermove=e=>{if(start){let [x,y]=start,[X,Y]=point(e);draw({x,y,X,Y})}}
screenEl.onpointerup=e=>{if(!start)return;let [x,y]=start,[X,Y]=point(e);start=null;choose(Math.hypot(X-x,Y-y)>5?{x,y,X,Y}:undefined)}
screenEl.onpointercancel=()=>{start=null;draw()}
$('compare').onpointerdown=e=>{$('compare').setPointerCapture(e.pointerId);screenEl.getContext('2d').drawImage(src,0,0)}
$('compare').onlostpointercapture=()=>draw()
$('zoom').onchange=window.onresize=fit
mode.onchange=()=>{if(raw)render()}
function save(can,tag){can.toBlob(b=>{let link=document.createElement('a');link.href=URL.createObjectURL(b);link.download=tag+'-'+mode.selectedOptions[0].text+'.png';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000)})}
$('save').onclick=()=>save(view,'检测');$('crop').onclick=()=>save($('detail'),'旋正')
function sample(mark=true){
 let im=canvas();im.width=1160;im.height=700;let ctx=im.getContext('2d')
 ctx.fillStyle='white';ctx.fillRect(0,0,1160,700);ctx.fillStyle='#22324d';ctx.font='bold 26px sans-serif';ctx.fillText('项目周报   /   示例文档',60,70)
 for(let y=130;y<650;y+=55){ctx.fillStyle='#f2f5f8';ctx.fillRect(60,y,1040,1)}
 if(mark)for(let y=190;y<710;y+=205)for(let x=65;x<1100;x+=365){
 ctx.save();ctx.translate(x,y);ctx.rotate(-Math.PI/6);ctx.fillStyle='rgba(155,155,155,.04)';ctx.font='bold 19px sans-serif';ctx.fillText('TEAM-0286  2026-12-21   10:32',0,0);ctx.restore()
 }
 return im
}
async function load(input,title){
 resetAudit();let ticket=++serial
 $('status').textContent='正在分析像素…'
 try{
 let im=input instanceof Blob?await createImageBitmap(input):input
 if(ticket!==serial)return
 if(im.width*im.height>18000000||Math.max(im.width,im.height)>16000)throw Error('图片过大，请裁剪到 1800 万像素以内，单边不超过 16000。')
 setRef(null,'');$('ref').disabled=false
 w=im.width;h=im.height
 for(let el of [src,view,screenEl]){el.width=w;el.height=h}
 let ctx=src.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(im,0,0);im.close?.()
 raw=ctx.getImageData(0,0,w,h).data;selected=null
 $('empty').hidden=true;for(let id of ['screen','change','clear','hint'])$(id).hidden=false
 for(let id of ['save','compare','run'])$(id).disabled=false
 $('name').textContent=title+' · '+w+' × '+h;$('zoom').value=0;fit()
 await new Promise(r=>setTimeout(r,25));if(ticket===serial)detect()
 }catch(e){$('status').textContent='导入失败';$('reason').textContent=e.message+' 请使用 PNG、JPEG 或 WebP 截图。'}
}
$('pick').onclick=$('change').onclick=()=>$('file').click()
$('file').onchange=e=>{let f=e.target.files[0];if(f)load(f,f.name);e.target.value=''}
$('demo').onclick=()=>load(sample(),'示例 · 透明度 96%')
document.onpaste=e=>{let f=e.clipboardData.files[0];if(f)load(f,'粘贴的截图')}
document.ondragover=e=>{e.preventDefault();document.body.classList.add('over')}
document.ondragleave=()=>document.body.classList.remove('over')
document.ondrop=e=>{e.preventDefault();document.ondragleave();let f=e.dataTransfer.files[0];if(f)load(f,f.name)}
$('clear').onclick=()=>location.reload()
$('run').onclick=()=>{if(raw)detect()}
let job=0,ocr,caption=''
function resetAudit(){
 $('method').textContent=''
 job++;caption=''
 $('audit').hidden=true;$('copyText').disabled=true;$('readout').textContent=''
 $('evidence').width=1
}
function report(event){
 const id=event.data.id
 readOCR(event)
 if(id!==job||reference||!selected||event.data.error||selected!==lines[0])return
 if(!selected.spectral&&Math.abs(selected.angle)<6&&!caption){
   $('status').textContent='未检出明确文字行'
   $('reason').textContent='近水平候选缺少文字佐证，可能来自界面元素。可在下方手动复核。'
   $('audit').hidden=true;lines=[];selected=null;draw()
 }
}
// Verify only strings proposed by OCR. Fit their rendered ink to the measured
// plane, allowing displacement and differences between available system fonts.
function verifyInk(results,plane){
 let W=plane.width,H=plane.height
 const px=plane.getContext('2d').getImageData(0,0,W,H).data
 let x0=W,y0=H,x1=0,y1=0
 for(let x=2;x<W-2;x++){
  let count=0
  for(let y=3;y<H-3;y++)if(px[4*(y*W+x)]>145)count++
  if(count<6)continue
  x0=Math.min(x0,x);x1=x
 }
 for(let y=0;y<H;y++){
  let count=0
  for(let x=x0;x<=x1;x++)if(px[4*(y*W+x)]>145)count++
  if(count<Math.max(6,(x1-x0)*.055))continue
  y0=Math.min(y0,y);y1=y
 }
 const X=x1-x0+1,Y=y1-y0+1
 if(X<20||Y<12)return
 const glyph=canvas();glyph.width=X+48;glyph.height=Y+32
 let ctx=glyph.getContext('2d',{willReadFrequently:true})
 let scores=new Map()
 for(let r of results){
  if(r.conf<24||r.text.length>60)continue
  if(scores.has(r.text)){r.fit=scores.get(r.text);continue}
  let best=0
  for(let family of ['Arial,"Hiragino Sans GB","Microsoft YaHei",sans-serif','system-ui,sans-serif']){
   ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,glyph.width,glyph.height)
   ctx.font='48px '+family
   let m=ctx.measureText(r.text),a=m.actualBoundingBoxLeft+m.actualBoundingBoxRight,b=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent
   if(!a||!b||Math.abs(Math.log(a*Y/(b*X)))>.45)continue
   ctx.translate(24,16);ctx.scale(X/a,Y/b)
   ctx.fillText(r.text,m.actualBoundingBoxLeft,m.actualBoundingBoxAscent)
   let mask=ctx.getImageData(0,0,glyph.width,glyph.height).data
   for(let dy=-4;dy<=4;dy+=2)for(let dx=-5;dx<=5;dx++){
    let ab=0,aa=0,bb=0
    for(let y=0;y<Y;y+=2)for(let x=0;x<X;x+=2){
     let v=px[4*((y+y0)*W+x+x0)],k=4*((y+16+dy)*glyph.width+x+24+dx)+3
     let u=mask[k]*2+mask[k-8]+mask[k+8]+mask[k-glyph.width*8]+mask[k+glyph.width*8]
     ab+=u*v;aa+=u*u;bb+=v*v
    }
    best=Math.max(best,ab/Math.sqrt(aa*bb+1))
   }
  }
  r.fit=best;scores.set(r.text,best)
 }
}

// Longest repeated prefix/suffix; never fill in characters from a dictionary.
function sharedFragment(pool){
 if(pool.length<5)return ''
 let best='',quality=0
 for(let reverse of [false,true]){
  const counts=new Map()
  for(let r of pool){
   let s=r.text.trim().slice(0,72)
   if(reverse)s=Array.from(s).reverse().join('')
   for(let n=4;n<s.length;n++){
    let token=s.slice(0,n)
    if(!/[一-鿿A-Za-z0-9]{3}/.test(token))continue
    counts.set(token,1+(counts.get(token)||0))
   }
  }
  for(let [k,count] of counts){
   if(count<Math.max(4,pool.length*.65))continue
   let q=count*k.length
   if(q>quality){quality=q;best=reverse?'…'+Array.from(k).reverse().join(''):k+'…'}
  }
 }
 return best
}
function readOCR({data}){
 if(data.id!==job)return
 let results=data.results||[]
 const folded=selected?.spectral&&!selected.sparse
 if(folded){
  verifyInk(results,selected.planes[1])
  // Require repeatable evidence before displaying a whole low-signal string.
  const plausible=results.filter(x=>x.fit>.48&&x.conf>=25)
  const votes=new Map()
  for(const x of plausible)votes.set(x.text,(votes.get(x.text)||0)+1)
  const strong=plausible.filter(x=>x.conf>=60&&votes.get(x.text)>=3&&
    (x.conf>=80||votes.get(x.text)>=Math.max(4,plausible.length*.35)))
  if(!strong.length){
   const fragment=sharedFragment(plausible)
   if(fragment){
    caption=fragment
    $('readout').textContent=caption
    $('method').textContent='局部读数 · 请核对'
    $('check').textContent='省略号表示未能确认的内容。仅保留多次识别一致的片段，无法确认完整身份。'
    $('check').style.color='#974300';$('copyText').disabled=false
   }else{
    $('readout').textContent='文字不够清晰，请核对下方图像'
    $('check').textContent='多次识别未能确认相同内容。'
   }
   return
  }
  results=plausible.filter(x=>strong.some(y=>y.text===x.text))
 }
 const quality=r=>folded?
   .43*r.conf+140*(r.fit||0)+3*Math.min(5,results.filter(z=>z.text===r.text).length-1):r.conf+Math.min(2,results.filter(z=>z.text===r.text).length-1)*4-(r.lang==='zh'&&!/[一-鿿]/.test(r.text)?6:0)
 let best=results.sort((a,b)=>quality(b)-quality(a))[0]
 if(!best||best.conf<40||best.text.length<((data.short||/^[一-鿿]{2}$/.test(best.text))?2:3)){
 $('readout').textContent=data.error?'文字识别不可用，请核对下方图像':'文字不够清晰，请核对下方图像'
 return
 }
 let same=results.filter(x=>x.text===best.text).length
 if(!folded&&same===1&&results.length>=3&&results[1].text===results[2].text&&best.conf-results[1].conf<=9){best=results[1];same=2}
 if((folded&&(best.fit<.53||!best.fit||best.conf<50||same<2&&best.conf<65))||(!folded&&best.conf<55)||/^[一丨_—–\s-]+$/.test(best.text)){$("readout").textContent="文字不够清晰，请核对下方图像";return}
 caption=best.text
 $('readout').textContent=caption;$('copyText').disabled=false
 const caution=(best.conf<75||$('method').textContent.includes('单处')||parseInt($('method').textContent)<=4)
 if(caution||same<3||folded)$('check').style.color='#974300'
 $('check').textContent=(folded?'低对比度恢复，可能有错字。请逐字核对。':caution?'请逐字核对增强图。':'')+(same>=3?'多次识别一致':'部分识别结果有差异，请核对')+' · 文字识别仅供参考，审计以图像为准'
 if(same<3||folded){let alternatives=[...new Set(results.filter(r=>r.text!==caption&&r.conf>=45).map(r=>r.text))];if(alternatives.length)$('check').textContent+='。其他识别结果为 '+alternatives.join(' 或 ')}
}
async function audit(){
 resetAudit()
 if(!selected)return
 $('check').style.color='';let id=job,patch=$('detail'),out=$('evidence'),multi=patch.height>=300
 $('audit').hidden=false;$('readout').textContent='正在离线识别…'
 $('check').textContent='请核对编号、日期和时间'
 $('method').textContent=selected.spectral?(selected.sparse?'稀疏残留 · 需复核':'周期对齐增强'):multi?$('info').textContent.match(/\d+ 处/)[0]+'对齐叠加':'单处旋正 · 可能不完整'
 out.style.maxWidth=selected.short?'340px':'100%';out.width=selected.fused?.width||patch.width;out.height=selected.fused?.height||144
 if(selected.fused)out.getContext('2d').drawImage(selected.fused,0,0);else out.getContext('2d').drawImage(patch,0,multi?156:0,out.width,144,0,0,out.width,144)
 try{
 if(selected.sparse){
  report({data:{id,results:[]}})
  $('check').textContent='周期性残留只支持人工复核，不代表已确认水印内容。'
  return
 }
 if(!ocr){
 let url=URL.createObjectURL(new Blob([$('engine').textContent],{type:'text/javascript'}))
 ocr=new Worker(url);URL.revokeObjectURL(url)
 ocr.onmessage=event=>{
  if(event.data.id!==job)return
  if(!event.data.error&&!reference&&selected===lines[0]&&selected&&!selected.spectral&&w>=400&&h>=250){
   readOCR(event)
   if(!caption){
    const rec=recover(weakAngle())
    if(rec){
     mask=rec.ink;lines=[rec.line,...lines];selected=rec.line;mode.selectedIndex=0
     $('status').textContent='发现重复水印特征'
     $('reason').textContent='多个位置存在相同周期的弱信号，建议核对增强图。'
     render();audit();return
    }
   }
  }
  report(event)
 };ocr.onerror=()=>{ocr=null;report({data:{id:job,error:true}})}
 }
 let input=out
 if(selected.fused&&!selected.block&&!selected.spectral){
  let W=out.width,H=out.height,p=out.getContext('2d').getImageData(0,0,W,H).data,spans=[]
  for(let i=0;i<W;i++){
   let n=0
   for(let j=0;j<H;j++)if(p[4*(j*W+i)]>120)n++
   if(n<4)continue
   let last=spans.at(-1)
   if(!last||i-last.b>72)spans.push({a:i,b:i,sum:n})
   else{last.b=i;last.sum+=n}
  }
  if(spans.length>1){
   let {a,b}=spans.sort((u,v)=>v.sum-u.sum)[0]
   if(b-a>=36){
    input=canvas();input.width=b-a+49;input.height=H
    const ctx=input.getContext('2d');ctx.fillStyle='black';ctx.fillRect(0,0,input.width,H);ctx.drawImage(out,24-a,0)
   }
  }
 }
 let images=[],isStack=selected.fused,isWhite=selected.spectral||multi||selected.channel===2
 let limited=isStack&&selected.copies?.length<=5
 for(let scale of (selected.spectral?[.55,.75,.95,.48,.68,.83,.85,.57,.63,.44,1,.51]:selected.short?[.42,.55,.88]:[.58,.8,.45])){
 if(selected?.spectral)input=selected.planes[images.length%3]
 let img=canvas();img.width=Math.round(input.width*scale);img.height=Math.round(out.height*scale)
 let ctx=img.getContext('2d');ctx.imageSmoothingQuality='high'
 ctx.filter=(isWhite?'invert(1)':'none')+(lines[0]?.short?' blur(0.5px)':isStack?' blur(0.65px)':'');if(selected?.spectral&&images.length>=6){
  ctx.filter=images.length<9?'invert(1) blur(1.2px) contrast(1.7)':'invert(1) contrast(1.35)'
 }
 ctx.drawImage(input,0,0,img.width,img.height)
 let blob=await new Promise(r=>img.toBlob(r));if(id!==job)return
 images.push(await blob.arrayBuffer())
 }
 ocr.postMessage({id,images,block:selected.block,short:!!lines[0]?.short},images)
 }catch(err){report({data:{id,error:true}})}
}
$('copyText').onclick=async()=>{
 try{await navigator.clipboard.writeText(caption);$('copyText').textContent='已复制'}
 catch{let range=document.createRange();range.selectNodeContents($('readout'));let sel=getSelection();sel.removeAllRanges();sel.addRange(range);$('copyText').textContent=document.execCommand('copy')?'已复制':'请按 Ctrl+C'}
 setTimeout(()=>$('copyText').textContent='复制文字',1400)
}
$('saveEvidence').onclick=()=>save($('evidence'),'水印证据')
