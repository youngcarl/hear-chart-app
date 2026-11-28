# 截图 OCR 交付记录

这版支持有清晰柱顶数字的浅底、同色、单系列竖向柱状图。OCR 首先给出可编辑草稿，提交前需要核对原图柱数、标签、数值和顺序。遇到疑似漏柱、反向柱或两次定位不一致时，请从原始数据粘贴导入。

## 权重与复现

- 队友权重 `src/data/chart-digit-model.json`（`262f124`），SHA-256 `28d4910b0c5d2ffdab7beb654cf198915bb908212510aa42920c6a0137640086`。网页也用这份权重复核。
- 上一轮延续训练权重 `test-data/models/chart-digit-model-parent-b7f5a8.json`，SHA-256 `b7f5a8b3abe16e4407ee479dd3519bc64dc1d7384374af27848d721cced0ece0`。
- 本轮从上一步继续训练，以模拟浏览器裁切的 40,000 个字形与 12,000 个其他合成字形训练 18 轮。种子 44213，学习率 0.035。部署权重 `src/data/chart-digit-model-finetuned.json`，SHA-256 `3c6cd81010041b3600c5862bfff72716e35157806114081b237991c15020cd26`。复跑产物逐字节匹配。七个候选的历史数据表现见 [选模记录](../test-data/models/crop-training-selection.json)。

训练参考环境为 Windows、Python 3.12.8、NumPy 2.4.6、Pillow 12.2.0、脚本指定的 Windows 字体和 OpenBLAS 两线程。训练产物写到单独的路径，便于校验。

```powershell
py -3.12 -m venv .codex-cases/ocr-venv
$trainPython = '.codex-cases/ocr-venv/Scripts/python.exe'
& $trainPython -m pip install numpy==2.4.6 Pillow==12.2.0
$env:OPENBLAS_NUM_THREADS = '2'
& $trainPython scripts/finetune_chart_digits.py --checkpoint src/data/chart-digit-model.json --output .codex-cases/delivery-replay/parent.json
& $trainPython scripts/finetune_chart_crops.py --checkpoint .codex-cases/delivery-replay/parent.json --output .codex-cases/delivery-replay/final.json
Get-FileHash .codex-cases/delivery-replay/parent.json, .codex-cases/delivery-replay/final.json
```

## 整图验收

| 用途 | 图数 | 柱值正确 / 错误 / 留空 | 横轴正确 / 错误 / 留空 | 不支持的图已拦截 |
| --- | ---: | ---: | ---: | ---: |
| 上一轮历史结果 | 67 | 387 / 2 / 41 | 381 / 2 / 47 | 7/7 |
| 本轮冻结权重，沿用上一轮推理逻辑 | 67 | 390 / 2 / 38 | 387 / 1 / 42 | 7/7 |
| 本次交付代码，历史回归 | 67 | 392 / 2 / 36 | 387 / 1 / 42 | 7/7 |
| A 组，修复后回归 | 18 | 70 / 1 / 0 | 67 / 1 / 3 | 7/7 |
| B 组，首次独立确认 | 14 | 52 / 0 / 0 | 50 / 1 / 1 | 5/5 |

本次代码在上述 99 张图中，所有可识别的图柱数一致，所有非空错值和错标签均标记待核对。A 组首次发现 `mpl-dense-10` 第 2 柱将 118 读成 11.8。现在推断出的模糊小数点会提示复核并保留另一种读法。B 组在权重与识别代码冻结后首次运行。两组为分别标注的 Excel、PowerPoint 和 Matplotlib 导出样本，来源和复现方式见 [验收资料](../test-data/acceptance-nov28/README.md)。尚无外部用户截图或实机读屏验收证据。

历史回归中，`dev-12` 第 1 柱 59 读成 50，第 2 柱 118.25 读成 11825，生成前都须核对。旧有的两张 0.6 倍极小字号图 `web-dense-12-0.6x`、`web-narrow-16-0.6x` 分别找到了全部 12 根和 16 根柱子，但没有足够标签证据，应用会拒绝整图。检查仍把这 28 个未读值计入覆盖率，两张图如漏柱或出现未提示错误仍会失败。

`npm run test:ocr` 用系统 Chrome 测所有清单。每组要求正确柱值比例至少 80%，所有错值和错标签均提示核对、柱数完整、所有不支持的图被拦截，且无未预期的拒识。报告写入 `.codex-cases/delivery/`。GitHub Actions 同时执行单元测试、生产构建和基于生产构建的浏览器测试。通过后可以下载 `hear-chart-web` 静态构建产物。
