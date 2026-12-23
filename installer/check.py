"""Exercise both neural paths inside the staged private interpreter."""
from PIL import Image
from pipeline import Pipeline
from app import page
import sys
from pathlib import Path

assert all(Path(p).resolve().is_relative_to(Path(sys.executable).parent) for p in sys.path)
html = page()
assert b'ctcJson' in html and b'{{engine}}' not in html
model = Pipeline()
im = Image.new('L', (160, 48), 180)
assert model.enhance.predict(im).shape == (48,160)
assert model.enhance.deblock(im).size == im.size
assert isinstance(model.reader.run(im),list)
print('Isolated runtime, U-Net, FBCNN and RapidOCR OK')
