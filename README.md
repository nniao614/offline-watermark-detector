# 明水印检测 · Offline Watermark Detector

本地检测截图中的浅色文字水印，旋正、对齐重复笔画，并用中英文 OCR 尝试读取内容。可保存增强图，支持手动复核和无水印底图对比。程序不需要在线 OCR 服务。

## Windows 3.9 ML

[下载 Windows x64 安装包](https://github.com/nniao614/offline-watermark-detector/releases/download/v3.9.0/WatermarkDetector-3.9.0-win-x64-Setup.exe) · [版本与校验值](https://github.com/nniao614/offline-watermark-detector/releases)

安装包内置私有 Python 和 CPU 模型。应用启动时会运行仅绑定本机的识别服务，首次加载可能需要几秒。应用关闭时服务退出。无需自行配置 Python 或联网下载模型。

[单文件兼容版 3.8.0](https://github.com/nniao614/offline-watermark-detector/releases/download/v3.8.0/WatermarkDetector-3.8.0.html) 使用 Tesseract，不含 ML 服务。

## 从源码运行 3.9 ML

使用 [本机模型版](ml/README.md) 源码请运行以下命令。首次配置需要联网下载并校验模型，之后可离线识别。

```sh
python -m pip install -r ml/requirements.txt
python ml/prepare.py
python ml/app.py
```

此入口采用 RapidOCR 的 PP-OCRv4 识别模型，提供逐字概率、低置信字符掩码与分割图。[回归结果与限制](ml/RESULTS.md)

## 使用

1. Windows 10/11 x64 用户先退出旧版，再运行安装包。安装在当前用户目录，提供桌面与开始菜单快捷方式。安装包未签名。也可以下载 HTML，用桌面版 Edge 或 Chrome 在本地打开。
2. 拖入截图，或按 Ctrl+V 粘贴。建议优先使用原尺寸 PNG。也可点击“试用示例图”。
3. 先看增强图，再核对识别文字。桌面版用橙色标出低置信字符，可导出概率及掩码。如果知道实际水印倾角，可修改弱信号倾角并重新检测。向右上倾斜为正，默认 30°。
4. 自动识别没有结果时，可展开复核区域，沿水印拖线。使用双图对比时，底图需要同尺寸、同位置且内容一致。

## 检测范围

针对屏幕明水印，基准为灰色 #9B9B9B、96% 透明度。普通路径搜索多种角度。弱信号路径沿给定方向估计周期，对平坦块和细边缘提取的残差做频谱分析，再对齐和叠加不同位置的笔画。

强压缩、缩放、单处水印及接近水印颜色的背景可能使文字无法恢复。周期性图案会造成误报。OCR 可能读错姓名或编号，不能仅凭自动读数认定身份，也不能依据阴性结果排除水印。

## 从源码构建

需要 Python 3.9 或更高版本。仓库已包含本地 OCR 资源，构建 HTML 无需下载依赖。

```sh
python3 build.py
```

Windows 安装包需 64 位 Windows、Python 3.12、 NSIS 3.13 和 [Electron 45.8.2 Windows x64 ZIP](https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip)。将 makensis 加入 PATH，或设置 MAKENSIS 为可执行文件的绝对路径。构建脚本核对运行包 SHA-256，并在编译后校验 NSIS 载荷。

```sh
python -m pip install numpy==2.2.6 onnx==1.18.0
python ml/prepare.py
python installer/runtime.py
python build.py --electron electron-v45.8.2-win32-x64.zip --engine dist/engine
```

输出位于 dist/。Windows 上可用 py -3 代替 python3。可用 PowerShell 的 Get-FileHash 对下载文件计算 SHA-256，与 Release 中的 SHA256SUMS.txt 比对。

## 目录

- src/ 包含页面模板、像素检测算法和 OCR Worker
- vendor/ 包含 Tesseract 加载器、WebAssembly 和中英文识别模型
- desktop/ 包含 Electron 入口和应用配置
- installer/ 包含 NSIS 安装脚本

原创代码采用 [MIT](LICENSE) 许可。第三方组件及模型见 [第三方声明](THIRD_PARTY.md)。
