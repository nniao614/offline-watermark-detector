# 3.9 ML · 本机识别

建议使用独立的 Python 3.12 虚拟环境。在项目根目录执行 README 中的三条命令，模型下载需要 curl。内网部署可从已准备好的同版本项目复制 ml/models，再执行 `python ml/prepare.py --offline`。依赖也需预装。请使用可信模型文件。

应用打开一个随机的本机地址。保持终端开启，按 Ctrl+C 停止。推理使用本机 CPU，可用时分割和去块使用 MPS 或 CUDA。模型入口只接收像素和候选几何信息。浏览器保留原有周期增强，Python 端独立分析全屏分割图。底图对比模式只对差分证据行做 OCR，不生成全屏分割图。

- OCR 直接使用 RapidOCR 分发的 PP-OCRv4 ONNX 图和内嵌字符表。CTC 合并连续相同类别，跳过空白，取该字符时间段的最大概率。它未经校准，不能作为身份认定依据。遗漏字符无法用低置信标记表示。
- JSON 包含每层文字、方向和逐字概率。start 与 end 是左闭右开的 CTC 时间步。低于 0.85 的字符显示为橙色。字符掩码按层逐行排列，每个字符占一个像素，白色为低置信，黑色为其余字符，透明为行尾补位。
- 原图大小的灰度 PNG 表示 U-Net 输出，亮度越高表示越可能有水印笔画。它不包含周期增强和色度残差。角度以图像坐标记录，界面按视觉倾角显示。模型最多保留四个方向峰，输出至多两层文字，以 ` || ` 分隔。
- FBCNN 用于不确定的候选条带，限制残差并混入 25%，和原条带的识别结果择优。JSON 的 fbcnn 表示尝试过处理，不能据此判断处理是否改善结果。
- 单处候选可由 U-Net 和色度残差独立提出。低对比、强压缩和背景噪声可能带来漏读或错读。请核对增强图。

## 复现实验

```sh
python ml/tune.py
python ml/train.py --steps 500
```

以上两条命令分别改写 ml/models 中的 tuned.onnx 和 unet.pt。需预先准备基础模型及中文字体，可设置 CJK_FONT。训练只生成随机合成数据。字体和计算设备会影响结果。重新执行 prepare.py 会从 checkpoints 恢复本分支权重。

## 盲测

安装 Node.js 和 Playwright，准备 Chromium。激活 Python 环境，必要时设置 PYTHON 为解释器路径，CHROME 为浏览器路径。输出文件必须不存在。

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node ml/benchmark.cjs /path/to/images predictions.jsonl
python ml/score.py predictions.jsonl /path/to/ground_truth.csv > report.json
```

第一步推理只传匿名图片，浏览器仅允许访问进程自己的本机地址。推理全部完成后再单独评分。脚本拒绝重复、缺失或多余记录。按正样本计算整串匹配与字符错误率，漏检计入。标签中换行转义还原为换行，保留交叉层顺序、大小写、空格及标点。
