"""Tune PP-OCRv4's CTC output head, retaining a frozen encoder."""
from train import *
import onnx
from onnx import numpy_helper,helper,TensorProto
from recognize import session,preprocess

def tune(n=768):
    model=onnx.load(ROOT/'rec.onnx')
    constants={node.output[0]:node.attribute[0] for node in model.graph.node if node.op_type=='Constant'}
    w,b=[constants[k] for k in ('linear_85.w_0','linear_85.b_0')]
    params=[nn.Parameter(torch.from_numpy(numpy_helper.to_array(v.t).copy())) for v in (w,b)]
    enc=onnx.ModelProto();enc.CopyFrom(model)
    del enc.graph.output[:]
    enc.graph.output.append(helper.make_tensor_value_info('transpose_51.tmp_0',TensorProto.FLOAT,[None,None,120]))
    net=session(enc.SerializeToString())
    abc=['']+net.get_modelmeta().custom_metadata_map['character'].splitlines()+[' ']
    ids={c:i for i,c in enumerate(abc)}
    opt=torch.optim.AdamW(params,lr=.0006,weight_decay=.01)
    data=[]
    while len(data)<n+96:
        t=text()
        if not all(c in ids for c in t):continue
        im=ImageOps.invert(sprite(t,rng.randint(12,26)))
        im=ImageOps.expand(im,rng.randint(1,4),255)
        if rng.random()<.75:im=im.filter(ImageFilter.GaussianBlur(rng.uniform(.2,1.25)))
        if rng.random()<.55:im=jpeg(im,rng.randint(42,91))
        x=preprocess(im)
        if x.shape[2]>=8*len(t)+16:data.append((x,[ids[c] for c in t]))
    def batches(a):
        a=sorted(a,key=lambda pair:pair[0].shape[2])
        for i in range(0,len(a),12):
            samples=a[i:i+12]
            width=(samples[-1][0].shape[2]+7)//8*8
            x=np.stack([np.pad(v,((0,0),(0,0),(0,width-v.shape[-1])),constant_values=1) for v,_ in samples])
            y=torch.from_numpy(net.run(None,{net.get_inputs()[0].name:x})[0])
            yield y,torch.tensor(sum([v for _,v in samples],[])),[len(v) for _,v in samples]
    def loss(batch):
        x,y,lengths=batch
        lp=(x@params[0]+params[1]).log_softmax(-1).transpose(0,1)
        return F.ctc_loss(lp,y,[lp.shape[0]]*len(lengths),lengths,zero_infinity=True)
    val=list(batches(data[n:]))
    train=list(batches(data[:n]));rng.shuffle(train)
    def score():return np.mean([loss(v).item() for v in val])
    print('held-out CTC before',score())
    for batch in train:
        opt.zero_grad();l=loss(batch);l.backward()
        nn.utils.clip_grad_norm_(params,1);opt.step()
    print('held-out CTC after',score())
    for attr,p in zip([w,b],params):attr.t.CopyFrom(numpy_helper.from_array(p.detach().numpy()))
    onnx.checker.check_model(model)
    onnx.save(model,ROOT/'tuned.onnx')
if __name__=='__main__':
    from PIL import ImageOps
    tune()
