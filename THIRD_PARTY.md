# Third-party notices

The MIT license at the repository root applies to original project code.

- [Tesseract.js Core 7.0.0](https://github.com/naptha/tesseract.js-core) provides the LSTM JavaScript loader and WebAssembly runtime, under Apache-2.0.
- [Tesseract OCR](https://github.com/tesseract-ocr/tesseract) and the English and Simplified Chinese trained data are distributed under Apache-2.0. The models are the decompressed 4.0.0_best_int resources from @tesseract.js-data/eng and @tesseract.js-data/chi_sim 1.0.0. No npm wrapper code is included.
- The Apache-2.0 license text is in vendor/Apache-2.0.txt and embedded in the standalone HTML.
- The Windows build uses [Electron 45.8.2](https://github.com/electron/electron/releases/tag/v45.8.2). The installer includes Electron's LICENSE and LICENSES.chromium.html at the installation root. The application license and OCR notices are under resources/app.

## Local ML runtime

- [FBCNN](https://github.com/jiaxi-jiang/FBCNN) by Jiang et al., Apache-2.0. The modified network definition in ml/fbcnn.py omits the demo and an unused import. The grayscale v1.0 weights are downloaded separately by ml/prepare.py.
- [RapidOCR](https://github.com/RapidAI/RapidOCR) and [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), Apache-2.0. The Chinese PP-OCRv4 recognition graph is extracted from rapidocr_onnxruntime 1.4.4 during setup. ml/checkpoints/ctc.npz contains the modified output projection from this model, fine-tuned on synthetic text. Its upstream license applies.
- See [Apache License 2.0](vendor/Apache-2.0.txt). The Windows package includes CPython (see resources/engine/LICENSE.txt), PyTorch CPU, ONNX Runtime, NumPy, SciPy, Pillow and their dependencies. See resources/engine/packages for their respective distribution notices.
