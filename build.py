"""Build a standalone offline page and, optionally, a Windows x64 NSIS installer."""
import argparse
import base64
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
DIST = ROOT / 'dist'
ELECTRON_SHA256 = '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'


def page():
    src, vendor = ROOT / 'src', ROOT / 'vendor'
    worker = (src / 'ocr-worker.js').read_text(encoding='utf8')
    for asset in ['tesseract-core-lstm.wasm', 'eng.traineddata', 'chi_sim.traineddata']:
        data = base64.b64encode((vendor / asset).read_bytes()).decode('ascii')
        worker = worker.replace('{{' + asset + '}}', data)
    loader = (vendor / 'tesseract-core-lstm.js').read_text(encoding='utf8')
    html = (src / 'index.html').read_text(encoding='utf8')
    html = html.replace('{{detector}}', (src / 'detector.js').read_text(encoding='utf8'))
    DIST.mkdir(exist_ok=True)
    target = DIST / 'WatermarkDetector-3.8.0.html'
    target.write_bytes(html.replace('{{engine}}', loader + worker).encode('utf8'))
    print(target)
    return target


def windows(archive, engine):
    if hashlib.sha256(archive.read_bytes()).hexdigest() != ELECTRON_SHA256:
        raise ValueError('Expected the official electron-v45.8.2-win32-x64.zip')
    with tempfile.TemporaryDirectory(dir=ROOT) as folder:
        stage = Path(folder)
        app = stage / 'app'
        with zipfile.ZipFile(archive) as z:
            z.extractall(app)
        (app / 'electron.exe').rename(app / 'WatermarkDetector.exe')
        (app / 'resources/default_app.asar').unlink()
        code = app / 'resources/app'
        code.mkdir()
        for name in ['main.js', 'package.json']:
            shutil.copyfile(ROOT / 'desktop' / name, code / name)
        for name in ['LICENSE', 'THIRD_PARTY.md', 'vendor/Apache-2.0.txt']:
            (code / name).parent.mkdir(exist_ok=True)
            shutil.copyfile(ROOT / name, code / name)
        for item in ('python.exe','ml/models/tuned.onnx','ml/models/unet.pt','ml/models/fbcnn_gray.pth','ml/app.py','src/ml.js'):
            if not (engine / item).is_file():
                raise ValueError('Incomplete Windows runtime: '+item)
        shutil.copytree(engine, app / 'resources/engine')
        lines = []
        for p in sorted(app.rglob('*'), key=lambda f: (-len(f.parts), str(f))):
            path = str(p.relative_to(app)).replace('/', chr(92)).replace('$','$$')
            op = 'Delete' if p.is_file() else 'RMDir'
            lines.append(f' {op} "$INSTDIR{chr(92)}{path}"')
        (stage / 'uninstall.nsh').write_text('\n'.join(lines)+'\n', encoding='utf-8-sig')
        shutil.copyfile(ROOT / 'installer/setup.nsi', stage / 'setup.nsi')
        subprocess.run([os.getenv('MAKENSIS', 'makensis'), 'setup.nsi'], cwd=stage, check=True)
        verify_payload(app)


def verify_payload(app):
    """Match the decompressed NSIS zlib blocks against every staged file."""
    import struct
    import zlib
    exe = (DIST / 'WatermarkDetector-3.9.0-win-x64-Setup.exe').read_bytes()
    pos = exe.index(bytes.fromhex('efbeadde') + b'NullsoftInst') + 24
    pending = {hashlib.sha256(p.read_bytes()).digest(): p for p in app.rglob('*') if p.is_file()}
    while pos < len(exe)-4:
        n, = struct.unpack_from('<I', exe, pos)
        size = n & 0x7fffffff
        block = exe[pos+4:pos+4+size]
        pos += 4 + size
        if n != size:
            block = zlib.decompress(block, -15)
        pending.pop(hashlib.sha256(block).digest(), None)
    if pending:
        raise ValueError(list(pending.values()))
    print('Verified installer payload', hashlib.sha256(exe).hexdigest())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--electron', type=Path, help='official Windows x64 Electron zip')
    parser.add_argument('--engine', type=Path)
    args = parser.parse_args()
    html = page()
    if args.electron:
        if not args.engine:
            parser.error('--engine is required for the ML installer')
        windows(args.electron, args.engine)
