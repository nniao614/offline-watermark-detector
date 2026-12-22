"""All inputs are pixel arrays or evidence crops. No image identifiers."""
from io import BytesIO
import base64
import numpy as np
from PIL import Image, ImageOps
from recognize import Reader, infer, bands
from segment import Enhancer, orientations, extract, chroma

def png(im):
    f=BytesIO();im.save(f,'PNG',compress_level=1)
    return 'data:image/png;base64,'+base64.b64encode(f.getvalue()).decode()

def unpack(s,mode="L"):
    im=Image.open(BytesIO(base64.b64decode(s.split(',',1)[1],validate=True)),formats=['PNG'])
    if max(im.size)>18000 or im.width*im.height>18000000:raise ValueError('image size')
    return im.convert(mode)

def quality(lines):
    if not lines:return 0.
    return min(x['score'] for x in lines)

def result(lines,angle,source,im):
    return dict(text='\n'.join(r['text'] for r in lines),lines=lines,angle=angle,
                score=quality(lines),source=source,evidence=png(im))

class Pipeline:
    def __init__(self):
        self.reader=Reader();self.enhance=Enhancer()

    def recognize(self,im,deblock):
        # Keep raw readings as an alternative. Only denoise uncertain evidence,
        # bounded to a small strip to avoid applying FBCNN to a full 4K frame.
        a=infer(self.reader,im)
        if not deblock or quality(a)>.94 or min(im.size)<16:return a,im,False
        small=im.copy();small.thumbnail((640,96))
        filtered=self.enhance.deblock(small).resize(im.size,Image.Resampling.BICUBIC)
        b=infer(self.reader,filtered)
        if quality(b)>quality(a)+.025:return b,filtered,True
        return a,im,True

    def run(self,data):
        layers=[];used=False;angles=[];mask=None
        if data.get('evidence') and not data.get('sparse'):
            im=unpack(data['evidence'])
            lines,im,used=self.recognize(im,True)
            if quality(lines)>=.68:
                layers.append(result(lines,data['angle'],'CTC',im))
        if data.get('screen'):
            rgb=unpack(data['screen'],'RGB')
            screen=rgb.convert('L')
            p=self.enhance.predict(screen)
            mask=png(Image.fromarray((255*p).astype('uint8')))
            peaks=orientations(p)
            angles=[dict(deg=angle,strength=round(score,2)) for score,angle,_ in peaks]
            for score,angle,rows in peaks:
                if len(layers)>=2:break
                if layers and (abs(angle)<8 or any(abs(l['angle']-angle)<25 for l in layers)):continue
                if score<6:continue
                candidates=extract(p,angle,rows)
                choices=[]
                for _,crop,box in candidates[:3]:
                    im=crop.resize((crop.width*3,crop.height*3),Image.Resampling.BICUBIC)
                    lines=infer(self.reader,im)
                    if len(lines)!=1 or not (2<=len(lines[0]['text'])<=80):continue
                    if quality(lines)<.85:continue
                    choices.append((quality(lines),lines,im))
                if not choices:continue
                conf,lines,im=max(choices,key=lambda q:q[0])
                text=lines[0]['text']
                agree=sum(1 for _,ll,_ in choices if ll[0]['text']==text)
                if not layers and not data['detected'] and (conf<.96 or len(text)<4 or abs(angle)<6):continue
                if layers and (conf<.93 or len(text)<3 or text in layers[0]['text']):continue
                if agree<2 and conf<.94:continue
                layers.append(result(lines,angle,'U-Net + CTC',im))
            # Independent color evidence for isolated marks. Require a
            # coherent, high-confidence string without any repetition prior.
            if not layers:
                signal=chroma(rgb)
                for score,angle,rows in orientations(signal):
                    if score<8 or abs(angle)<6:continue
                    for _,crop,_ in extract(signal,angle,rows)[:3]:
                        im=crop.resize((crop.width*3,crop.height*3),Image.Resampling.BICUBIC)
                        lines=infer(self.reader,im)
                        if len(lines)!=1 or quality(lines)<.97:continue
                        if sum(c.isalnum() for c in lines[0]['text'])<4:continue
                        layers.append(result(lines,angle,'色度残差 + CTC',im))
                        break
                    if layers:break
        layers.sort(key=lambda row:row['angle'])
        return dict(layers=layers,peaks=angles,mask=mask,fbcnn=used)
