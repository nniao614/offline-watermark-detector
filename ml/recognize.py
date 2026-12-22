"""RapidOCR PP-OCRv4 CTC recognition. No test vocabulary or language correction."""
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
from pathlib import Path
ROOT=Path(__file__).resolve().parent/'models'
def session(model):
    ort.disable_telemetry_events()
    opt=ort.SessionOptions();opt.intra_op_num_threads=2;opt.inter_op_num_threads=1
    return ort.InferenceSession(model,opt,providers=['CPUExecutionProvider'])
def preprocess(im):
    width=max(12,min(1600,round(im.width*48/im.height)))
    gray=np.asarray(im.resize((width,48),Image.Resampling.BICUBIC),dtype=np.float32)/127.5-1
    return np.ascontiguousarray(np.broadcast_to(gray,(3,48,width)))
def decode(probs,alphabet,threshold=.85):
    ids=probs.argmax(1)
    chars=[]
    for idx in np.flatnonzero(np.r_[True,ids[1:]!=ids[:-1]]):
        k=ids[idx]
        if k==0:continue
        j=idx+1
        while j<len(ids) and ids[j]==k:j+=1
        prob=float(probs[idx:j,k].max())
        chars.append(dict(char=alphabet[k],p=round(prob,5),low=prob<threshold,
                          start=int(idx),end=int(j),steps=len(ids)))
    return chars
class Reader:
    def __init__(self,path=None):
        self.net=session(str(path or ROOT/'tuned.onnx'))
        self.alphabet=['']+self.net.get_modelmeta().custom_metadata_map['character'].splitlines()+[' ']
    def run(self,im):
        x=preprocess(im)[None]
        probs=self.net.run(None,{self.net.get_inputs()[0].name:x})[0][0]
        return decode(probs,self.alphabet)

def bands(gray):
    from scipy import ndimage as nd
    ink=np.asarray(gray,dtype=np.float32)
    if np.median(ink)>128:ink=255-ink
    high=np.percentile(ink,99.4)
    if high<15:return
    ink=np.clip(ink*(255/high),0,255)
    active=ink>100
    mask=active.sum(1)>max(3,gray.width*.019)
    spans=nd.find_objects(nd.label(nd.maximum_filter1d(mask,7))[0])
    for (s,) in spans:
        if s.stop-s.start<12:continue
        rows=ink[s]
        cols=(rows>100).sum(0)>=max(2,len(rows)*.06)
        groups=nd.find_objects(nd.label(nd.maximum_filter1d(cols,max(12,int(len(rows)*.85))))[0])
        if not groups:continue
        (r,)=max(groups,key=lambda rs:rows[:,rs[0]].sum())
        hits=np.where(cols[r])[0]
        if not len(hits):continue
        lo,hi=hits[0]+r.start,hits[-1]+r.start+1
        if hi-lo<14:continue
        area=Image.fromarray(255-ink[s,lo:hi].astype('uint8'))
        yield ImageOps.expand(area,(6,3),fill=255)

def infer(reader,gray):
    lines=[]
    for line in list(bands(gray))[:5]:
        chars=reader.run(line)
        if not chars:continue
        text=''.join(c['char'] for c in chars)
        score=float(np.mean([c['p'] for c in chars]))
        if score>=.55 and sum(c.isalnum() for c in text)>=2:
            lines.append(dict(text=text,chars=chars,score=score))
    return lines
