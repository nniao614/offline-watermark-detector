"""Materialize the offline model directory from pinned weights and local heads."""
import argparse,hashlib,shutil,subprocess,tempfile,zipfile
from pathlib import Path
import numpy as np
import onnx

BASE=Path(__file__).resolve().parent
MODELS=BASE/'models'
RAPID='https://files.pythonhosted.org/packages/ba/12/1e5497183bdbe782dbb91bad1d0d2297dba4d2831b2652657f7517bfc6df/rapidocr_onnxruntime-1.4.4-py3-none-any.whl'
FB='https://github.com/jiaxi-jiang/FBCNN/releases/download/v1.0/fbcnn_gray.pth'
def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for b in iter(lambda:f.read(1048576),b''):h.update(b)
    return h.hexdigest()
def download(url,dest,expected,local):
    if dest.exists() and digest(dest)==expected:return
    if local:raise ValueError(f'Missing or corrupt model: {dest.name}')
    tmp=dest.with_suffix('.part')
    subprocess.run(['curl','-fL','--retry','3','-o',str(tmp),url],check=True)
    if digest(tmp)!=expected:raise ValueError(f'Unexpected SHA256 for {url}')
    tmp.replace(dest)
def prepare(local):
    MODELS.mkdir(exist_ok=True)
    download(FB,MODELS/'fbcnn_gray.pth','7beec25b883a6c3bd7d103429b78a2371f7e85c1f5261a6e2e5d0702d9e9f977',local)
    raw=MODELS/'rec.onnx'
    checksum='48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b'
    if not raw.exists() or digest(raw)!=checksum:
        with tempfile.TemporaryDirectory() as d:
            whl=Path(d)/'rapid.whl'
            download(RAPID,whl,'971d7d5f223a7a808662229df1ef69893809d8457d834e6373d3854bc1782cbf',local)
            with zipfile.ZipFile(whl) as z:
                raw.write_bytes(z.read('rapidocr_onnxruntime/models/ch_PP-OCRv4_rec_infer.onnx'))
    if digest(raw)!=checksum:raise ValueError('OCR weights failed verification')
    model=onnx.load(raw)
    with np.load(BASE/'checkpoints/ctc.npz',allow_pickle=False) as data:
        for n in model.graph.node:
            if n.op_type=='Constant' and n.output[0] in data:
                n.attribute[0].t.CopyFrom(onnx.numpy_helper.from_array(data[n.output[0]]))
    onnx.checker.check_model(model)
    onnx.save(model,MODELS/'tuned.onnx')
    shutil.copyfile(BASE/'checkpoints/unet.pt',MODELS/'unet.pt')
    print('Restored',digest(MODELS/'tuned.onnx'))
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--offline',action='store_true')
    prepare(p.parse_args().offline)
