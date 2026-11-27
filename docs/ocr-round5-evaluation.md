# 第五轮：收紧小数点冲突判断（2026-11-27）

本轮只改一个判断：原尺寸与放大重试都读到数字、但对小数点位置判断不同时，旧逻辑只比较“去掉小数点后的数字序列”，把可能相差十倍或百倍的结果当成同一次读数。补丁改为用保留小数点位置的识别文本和字形证据区分三种方向。官方权重仍是第三轮模型（111,016 字节）；训练候选本轮不参与验收。

## 结论

- 合成用例 1（原尺寸 `6525`、放大 `65.25`）现在标记为 `decimal-conflict`：保留可编辑的原尺寸读数，把 `65.25` 列为核对候选，走现有“确认或修改后才能生成图表”的流程。
- 合成用例 2（原尺寸 `1.23`、放大 `12.3`）同样标记为 `decimal-conflict`：小数点位置不同，提供放大候选 `12.3`。
- 合成用例 3（原尺寸有小数点证据 `65.25`、放大丢点 `6525`）不新增冲突，继续采用原尺寸读数；这正是第四轮已修好的方向。
- dev-04 第 2 柱 `65.25`、dev-10 第 2 柱 `43.25`、dev-12 第 3 柱 `70.5` 保持正确，且不新增提示；旧图 `excel-dev-a-0.6x` 第 1 柱仍是整数 `12`，只保留原有「小数点可能遗漏」提示和候选 `1.2`。
- 用第三轮正式权重回归 67 张（60 张有标注、7 张应拒识）：旧 43 张柱值 **240 对 / 0 错 / 30 空**，新 dev **64/4/12**，新 blind **76/0/4**。与第四轮基线逐图逐字段比较 **0 处差异**；新增提示 **0**，新增误提示 **0**。
- 真实图中 12 处“只差小数点”的两次读数全部是“原尺寸有小数点、放大丢点”，补丁继续保留原读数；其中 11 处正确。`dev-12` 第 2 柱（答案 `118.25`，原尺寸 `119.25`、放大 `11925`）是两次都把 `8` 读成 `9` 的**数字分类问题**，单独列出，不属于本轮小数点冲突。
- `npm test` 133 项通过（新增 8 项小数点冲突边界测试）；`npm run test:e2e` 17 项通过；`npm run build` 通过。

## 三种方向

| 情况 | 原尺寸读数 | 放大读数 | 判断 | 最终可编辑值 | 核对候选 | 原因 |
| --- | --- | --- | --- | --- | --- | --- |
| 1（合成） | 6525 | 65.25 | 冲突，需核对 | 6525 | 65.25 | `decimal-conflict` |
| 2（合成） | 1.23 | 12.3 | 冲突，需核对 | 1.23 | 12.3 | `decimal-conflict` |
| 3（合成，也是真实图方向） | 65.25 | 6525 | 采用原尺寸 | 65.25 | — | 不新增提示 |
| 整数复测 | 12 | 12 | 一致 | 12 | — | 原点检测仍给候选 1.2，提示不变 |

- 判断使用两次识别各自的 `TextRead.text`（保留小数点）和数值：去点后数字序列相同、原尺寸有小数点而放大没有，判为“原尺寸小数证据”；去点后序列相同、原尺寸是整数而放大有小数点，或两次小数点所在位置不同，判为 `decimal-conflict`，候选取放大读数；数字序列不同仍走原有 `conflict`/低分提示。
- 情况 1 和 2 在 67 张真实图中没有对应样本，因此是合成的两次识别输出测试；情况 3 由真实图覆盖（见下）。

## 四个真实图表项前后对照

| 图/柱 | 答案 | 原尺寸 | 放大 | 第四轮结果 | 第五轮结果 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| dev-04 第 2 柱 | 65.25 | 65.25 | 6525 | 65.25，无提示 | 65.25，无提示 | 原尺寸小数证据，情况 3 |
| dev-10 第 2 柱 | 43.25 | 43.25 | 4325 | 43.25，无提示 | 43.25，无提示 | 情况 3 |
| dev-12 第 3 柱 | 70.5 | 70.5 | 705 | 70.5，无提示 | 70.5，无提示 | 情况 3 |
| excel-dev-a-0.6x 第 1 柱 | 12 | 12 | 12 | 12，待核对；候选 1.2 | 12，待核对；候选 1.2 | 原「小数点可能遗漏」提示保留，未改成 1.2 |

复盘脚本 `node round5-review/retry-dot-probe.mjs` 在本轮代码上仍输出 12 处“只差小数点”的两次读数；全部是原尺寸带点、放大丢点，最终采用原尺寸读数，`needsReview` 均为 `false`。除 dev-12 第 2 柱外，其余 11 处都与答案一致。

**单独列出：dev-12 第 2 柱**。答案 `118.25`；原尺寸读 `119.25`，放大读 `11925`。两次都把 `8` 判成 `9`，小数点判断本身没有分歧，因此本轮补丁不会改变它；它属于数字分类错误，仍是新 dev 的 3 个未提示错值之一。

## 67 张回归对照

| 集合 | 张数（有标注/拒识） | 柱值 对/错/空（第四轮 → 第五轮） | 第四轮值提示 | 第五轮值提示 | 新增提示 | 新增误提示 |
| --- | --- | --- | --- | --- | --- | --- |
| 旧 29 | 24 / 5 | 166/0/30 → 166/0/30 | 3 | 3 | 0 | 0 |
| 旧 14 | 12 / 2 | 74/0/0 → 74/0/0 | 1 | 1 | 0 | 0 |
| 旧 43 | 36 / 7 | 240/0/30 → 240/0/30 | 4 | 4 | 0 | 0 |
| 新 dev | 12 / 0 | 64/4/12 → 64/4/12 | 8 | 8 | 0 | 0 |
| 新 blind | 12 / 0 | 76/0/4 → 76/0/4 | 4 | 4 | 0 | 0 |
| 合计 | 60 / 7 | 380/4/46 → 380/4/46 | 16 | 16 | 0 | 0 |

- 结果文件 `test-data/results/round5-official-{29,14,dev,blind}.json`；与 `round4-official-*` 逐图比较 `values`、`labels`、四组复核/候选字段，0 处差异。
- 16 个值提示的构成：`decimal` 2、`low-score` 11、`conflict` 3；没有 `decimal-conflict`。其中 15 个落在正确值上（原已存在的保守提示），1 个落在错值上（dev-08 第 7 柱 `305.25`/`105.25`，原有冲突提示）。
- 新 dev 的 3 个未提示错值仍是 dev-07 第 2 柱 `773.25`/`113.25`、dev-12 第 2 柱 `119.25`/`118.25`、dev-12 第 9 柱 `129.75`/`128.75`；都不是小数点漏读，本轮没有新增或消除。
- 横轴、柱值与横轴同时全对（45/60）保持不变；拒识 7/7 保持不变。

## 代码与测试

- 新增 `src/lib/valueConflict.ts`：纯函数 `compareValueReadings(native, retry)`；只访问两次读数及其保留小数点的文本，返回 `conflict`、`reason`（`decimal-conflict`/`conflict`）和候选。原尺寸带点、放大丢点直接返回无冲突；原尺寸整数/放大带点或点位不同返回 `decimal-conflict`；数字不同返回 `conflict`。
- `src/lib/extract.ts`：删除原来的 `digitKey`/`dotOnly` 抑制；用两次 `TextRead.text` 调上述函数，冲突原因和放大候选进入现有 `valueNeedsReview`/`valueReviewReason`/`valueCandidate`；最终值仍按原合并规则取原尺寸非空读数。
- `src/lib/chartOcr.ts`：`ValueReviewReason` 增加 `decimal-conflict`。
- `src/components/ImageImport.tsx`：新增提示「两次读数的小数点位置不同，请核对；候选 …」；确认/编辑流程不变。
- 新增 `src/lib/valueConflict.test.ts` 8 项：情况 1、情况 2、情况 3、两次一致、数字冲突（带点/不带点）、数字不同时不用小数点原因、缺一侧、前导零的 `0.5`/`5` 仍按“原尺寸小数证据”保留。
- 未改模型权重、切分、标签定位或训练候选；`round4-audit/candidate-warm.json` 仅保留为对照材料。

## 执行结果

- `npm test`：8 个测试文件、133 项通过（原 125 + 新增 8）。
- `npm run test:e2e`：17 项在真实 Chrome 中通过，包含截图识别→核对→生成图表→听总结。
- `npm run build`：TypeScript 严格检查和 Vite 生产构建通过；48 个模块，模型分包 110.72 kB，入口 JS 273.15 kB（gzip 89.66 kB），CSS 6.15 kB。
- 环境：Windows 10.0.26300，Node 24.22.1，本机 Chrome；模型 `src/data/chart-digit-model.json` 保持第三轮官方权重 111,016 字节。

```bash
# 67 张回归（每组一次；官方权重位于 src/data/chart-digit-model.json）
node scripts/eval-chart-ocr.mjs --manifest test-data/charts.json --label round5-replay-29 --out .codex-cases/round5-replay-29.json
node scripts/eval-chart-ocr.mjs --manifest test-data/round3-audit.json --label round5-replay-14 --out .codex-cases/round5-replay-14.json
node scripts/eval-chart-ocr.mjs --manifest round4-audit/dev.json --label round5-replay-dev --out .codex-cases/round5-replay-dev.json
node scripts/eval-chart-ocr.mjs --manifest round4-audit/blind.json --label round5-replay-blind --out .codex-cases/round5-replay-blind.json

# 真实图小数点复盘
node round5-review/retry-dot-probe.mjs

# 合成边界测试与全量检查
npx vitest run src/lib/valueConflict.test.ts
npm test
npm run test:e2e
npm run build
```

## 建议

采用本轮补丁作为第四轮代码之后的稳定性修复：它只在“原尺寸整数/放大有小数”或“点位不同”的冲突方向新增核对，不改变真实回归图上的任何读数或既有提示。最终验收仍需新采集截图；本轮不把训练候选提升为正式权重。
