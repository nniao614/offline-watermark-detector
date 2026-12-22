from pathlib import Path
import torch
from torch import nn
from torch.nn import functional as F
ROOT=Path(__file__).resolve().parent/'models'
def features(x):
    b=F.avg_pool2d(x,9,1,4,count_include_pad=False)
    d=(x-b)*torch.sign(155-b)
    return torch.cat([d.clamp(-6,6)/5,(x-b).abs().clamp(0,24)/24,(b-155)/155],1)
def block(a,b):
    return nn.Sequential(nn.Conv2d(a,b,3,padding=1),nn.BatchNorm2d(b),nn.SiLU(),
                         nn.Conv2d(b,b,3,padding=1),nn.BatchNorm2d(b),nn.SiLU())
class UNet(nn.Module):
    def __init__(self):
        super().__init__()
        self.e=block(3,8);self.f=block(8,16);self.g=block(16,24)
        self.u=block(40,16);self.v=block(24,8);self.out=nn.Conv2d(8,1,1)
    def forward(self,x):
        a=self.e(x);b=self.f(F.max_pool2d(a,2));c=self.g(F.max_pool2d(b,2))
        d=self.u(torch.cat([F.interpolate(c,scale_factor=2),b],1))
        return self.out(self.v(torch.cat([F.interpolate(d,scale_factor=2),a],1)))

import numpy as np
from scipy import ndimage as nd
from PIL import Image
from fbcnn import FBCNN

class Enhancer:
    def __init__(self):
        torch.set_num_threads(3)
        self.device='cuda' if torch.cuda.is_available() else 'mps' if torch.backends.mps.is_available() else 'cpu'
        self.net=UNet()
        self.net.load_state_dict(torch.load(ROOT/'unet.pt',weights_only=True,map_location='cpu'))
        self.net.to(self.device).eval()
        self.fb=None

    @torch.inference_mode()
    def deblock(self,gray):
        if self.fb is None:
            self.fb=FBCNN(in_nc=1,out_nc=1)
            self.fb.load_state_dict(torch.load(ROOT/'fbcnn_gray.pth',weights_only=True,map_location='cpu'))
            self.fb.to(self.device).eval()
        x=torch.tensor(np.asarray(gray,dtype='float32'),device=self.device)[None,None]/255
        out,_=self.fb(x,torch.tensor([[.88]],device=self.device))
        # Limit the correction so a faint stroke cannot disappear in one step.
        out=x+.25*(out-x).clamp(-.025,.025)
        return Image.fromarray((out[0,0].clamp(0,1)*255).round().byte().cpu().numpy())

    @torch.inference_mode()
    def predict(self,gray):
        a=np.array(gray,dtype='float32');h,w=a.shape
        pad=24;tile=512
        a=np.pad(a,((pad,pad+(-h)%tile),(pad,pad+(-w)%tile)),mode='edge')
        prob=np.zeros_like(a)
        for y in range(0,h,tile):
            for x in range(0,w,tile):
                z=torch.tensor(a[y:y+tile+2*pad,x:x+tile+2*pad],device=self.device)
                q=self.net(features(z[None,None])).sigmoid()[0,0]
                prob[y:y+tile,x:x+tile]=q[pad:-pad,pad:-pad].cpu().numpy()
        return prob[:h,:w]

def orientations(p):
    # Non-maximum suppression in angle and projected row position. Keep separate
    # hypotheses even when the rows meet at the same image coordinates.
    y,x=np.where(p>.55)
    if len(y)<35:return []
    stride=max(1,len(x)//50000)
    x=x[::stride];y=y[::stride];weights=p[y,x]
    offset=int(np.hypot(*p.shape))+50
    peaks=[]
    for angle in range(-75,76,2):
        s,c=np.sin(np.deg2rad(angle)),np.cos(np.deg2rad(angle))
        hist=np.bincount(np.rint(y*c-x*s).astype(int)+offset,weights,minlength=offset*2)
        profile=nd.uniform_filter1d(hist,15)-nd.uniform_filter1d(hist,51)
        idx=np.flatnonzero((profile==nd.maximum_filter1d(profile,33))&(profile>1.6))
        idx=idx[np.argsort(-profile[idx])[:12]]
        if len(idx):
            peaks.append((float(np.linalg.norm(profile[idx])),angle,idx-offset))
    result=[]
    for score,angle,rows in sorted(peaks,reverse=True):
        if score<peaks_max(peaks)*.25:break
        if all(abs(angle-v[1])>=14 for v in result):result.append((score,angle,rows))
        if len(result)>=4:break
    return result

def peaks_max(peaks):
    return max(q[0] for q in peaks)

def extract(p,angle,rows):
    rad=np.deg2rad(angle);s,c=np.sin(rad),np.cos(rad)
    y,x=np.where(p>.52)
    u=x*c+y*s;v=y*c-x*s
    candidates=[]
    for row in rows[:8]:
        pos=np.sort(u[abs(v-row)<12])
        for group in np.split(pos,np.flatnonzero(np.diff(pos)>13)+1):
            if len(group)<45:continue
            width=int(group[-1]-group[0])+1
            if not 19<=width<=800 or not .85<len(group)/width<16:continue
            left=int(group[0])-5
            Y,X=np.mgrid[-19:20,left:left+width+11]
            X=X*c-(Y+row)*s
            Z=(X+(Y+row)*s)/c*s+(Y+row)*c
            im=nd.map_coordinates(p,[Z,X],order=1)
            contrast=im[11:28].mean()-np.concatenate([im[:6],im[-6:]]).mean()
            if contrast<.07:continue
            cand=Image.fromarray(np.uint8(255*np.clip((im-.08)*1.3,0,1)))
            candidates.append((float(contrast*np.sqrt(width)),cand,[int(left),int(row),width]))
    return sorted(candidates,key=lambda r:-r[0])


def chroma(rgb):
    """A neutral overlay attenuates channel spread even at equal luminance.
    Estimate local background along scanlines, excluding textured boundaries.
    """
    c=np.ptp(np.asarray(rgb,dtype=np.uint8),axis=2).astype(np.float32)
    base=nd.uniform_filter1d(c,15,axis=1)
    d=base-c
    err=nd.uniform_filter1d(d*d,21,axis=1)
    reliable=(base>45)&(err<(.03*base)**2)
    return np.where(reliable,np.clip((d/np.maximum(base,1)-.007)*43,0,1),0)
