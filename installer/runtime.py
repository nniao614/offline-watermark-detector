"""Stage a private, isolated CPython runtime on a Windows x64 build host."""
from pathlib import Path
import shutil
import subprocess
import sys
import os

root = Path(__file__).resolve().parents[1]
out = root / 'dist/engine'
home = Path(sys.base_prefix)
if sys.platform != 'win32' or sys.version_info[:2] != (3, 12):
    raise RuntimeError('Use Windows CPython 3.12 x64')
out.mkdir(parents=True)
for pattern in ['python.exe', 'python*.dll', 'vcruntime*.dll', 'LICENSE.txt']:
    for f in home.glob(pattern):
        shutil.copy2(f, out)
# Supply the x64 C++ runtime beside Python for PCs without Visual Studio.
vs = Path(os.environ['ProgramFiles'])/'Microsoft Visual Studio/2022'
crt = sorted(vs.glob('*/VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT'))
if not crt:
    raise RuntimeError('Visual C++ x64 redistributable files unavailable')
for f in crt[-1].glob('*.dll'):
    shutil.copy2(f,out)
skip = shutil.ignore_patterns('__pycache__', 'site-packages', 'test', 'idlelib', 'ensurepip', 'tkinter')
for name in ('DLLs', 'Lib'):
    shutil.copytree(home/name, out/name, ignore=skip)
(out/'python312._pth').write_text('python312.zip\n.\nDLLs\nLib\npackages\nml\n',encoding='ascii')
pip = [sys.executable,'-m','pip','install','--no-compile','--only-binary=:all:','--target',str(out/'packages')]
subprocess.run(pip+['--index-url','https://download.pytorch.org/whl/cpu','torch==2.8.0+cpu'],check=True)
subprocess.run(pip+['numpy==2.2.6','onnxruntime==1.22.1','scipy==1.15.3','Pillow==11.3.0'],check=True)
# C++ development headers and static import libraries are not used at runtime.
shutil.rmtree(out/'packages/torch/include',ignore_errors=True)
for f in (out/'packages/torch/lib').glob('*.lib'):
    f.unlink()
shutil.copytree(root/'src',out/'src')
(out/'ml/models').mkdir(parents=True)
for name in ('app','pipeline','segment','recognize','fbcnn'):
    shutil.copy2(root/f'ml/{name}.py',out/'ml')
for name in ('tuned.onnx','unet.pt','fbcnn_gray.pth'):
    shutil.copy2(root/'ml/models'/name,out/'ml/models')
subprocess.run([out/'python.exe','-B',root/'installer/check.py'],cwd=out,check=True)
