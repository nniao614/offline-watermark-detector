"""Seeded synthetic training. No benchmark files or network access."""
import argparse, io, random, string, os
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import torch
from torch import nn
from torch.nn import functional as F
from segment import UNet, features, ROOT

rng=random.Random(41707)
np.random.seed(41707)
torch.manual_seed(41707)
torch.set_num_threads(3)
fonts=[x for x in ['/System/Library/Fonts/Hiragino Sans GB.ttc','/System/Library/Fonts/STHeiti Light.ttc','C:/Windows/Fonts/msyh.ttc',os.environ.get('CJK_FONT','')] if Path(x).is_file()]
latin=[x for x in ['/System/Library/Fonts/Supplemental/Arial.ttf','C:/Windows/Fonts/arial.ttf'] if Path(x).is_file()]
assert fonts,'Set CJK_FONT to a Chinese font'
def text():
    # Draw Chinese strings from the general GB2312 level-one alphabet.
    def han():
        while True:
            try:return bytes([rng.randint(176,215),rng.randint(161,254)]).decode('gb2312')
            except UnicodeError:pass
    name=''.join(han() for _ in range(rng.randint(2,5)))
    code=''.join(rng.choices(string.digits,k=rng.randint(4,10)))
    word=''.join(rng.choices(string.ascii_letters,k=rng.randint(3,8)))
    return rng.choice([name,name+'-'+code,word+'.'+word[::-1],word+'-'+code,code,name+word,name+' '+code])
def sprite(t,size):
    font=ImageFont.truetype(rng.choice(fonts if not t.isascii() else latin+fonts),size)
    a,b,c,d=font.getbbox(t)
    m=Image.new('L',(c-a+4,d-b+4));ImageDraw.Draw(m).text((2-a,2-b),t,font=font,fill=255)
    return m
def jpeg(im,quality):
    buf=io.BytesIO()
    im.save(buf,'JPEG',quality=quality)
    return Image.open(io.BytesIO(buf.getvalue())).copy()
def sample():
    N=128; bg=Image.new('L',(N,N),rng.randrange(256));g=ImageDraw.Draw(bg)
    if rng.random()<.3:
        bg=Image.fromarray(np.random.randint(0,256,(16,16),dtype='uint8')).resize((N,N))
        g=ImageDraw.Draw(bg)
    for _ in range(rng.randrange(6)):
        x,y=rng.randrange(N),rng.randrange(N)
        g.rectangle((x,y,x+80,y+40),fill=rng.randrange(256))
    if rng.random()<.65:
        for y in range(0,N,rng.randrange(18,45)):
            g.line((0,y,N,y),fill=rng.randrange(256))
            g.text((rng.randrange(50),y+1),str(rng.random()),fill=rng.randrange(256))
    m=Image.new('L',(N,N))
    for _ in range(rng.choices([0,1,2],[.2,.6,.2])[0]):
        v=sprite(text(),rng.randrange(12,29)).rotate(rng.uniform(-62,62),Image.Resampling.BICUBIC,expand=True)
        layer=Image.new('L',m.size);layer.paste(v,(rng.randint(30,98)-v.width//2,rng.randint(30,98)-v.height//2))
        m=Image.fromarray(np.maximum(layer,m))
    a=np.asarray(m,np.float32)/255
    b=np.asarray(bg,np.float32)
    alpha=rng.uniform(.018,.065)*a
    marked=np.rint(b+(155-b)*alpha).astype('uint8')
    target=a*(np.abs(marked.astype(float)-b)>.2)
    im=Image.fromarray(marked)
    if rng.random()<.27:im=jpeg(im,rng.randint(62,95))
    elif rng.random()<.15:im=im.filter(ImageFilter.GaussianBlur(.65))
    return np.asarray(im),target.astype('float32')
def train_seg(steps):
    device='mps' if torch.backends.mps.is_available() else 'cuda' if torch.cuda.is_available() else 'cpu'
    model=UNet().to(device)
    opt=torch.optim.AdamW(model.parameters(),lr=.002)
    for i in range(steps):
        x,y=[torch.tensor(np.stack(a),device=device).float()[:,None] for a in zip(*(sample() for _ in range(12)))]
        z=model(features(x))
        p=z.sigmoid()
        loss=(F.binary_cross_entropy_with_logits(z,y,reduction='none')*(1+6*y)).mean()+.45*(1-(2*(p*y).sum()+1)/(p.sum()+y.sum()+1))
        opt.zero_grad();loss.backward();opt.step()
        if not (i+1)%50 or i==steps-1:
            print(device,i+1,loss.item(),flush=True)
            torch.save({k:v.cpu() for k,v in model.state_dict().items()},ROOT/'unet.pt')
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--steps',type=int,default=500)
    train_seg(parser.parse_args().steps)
