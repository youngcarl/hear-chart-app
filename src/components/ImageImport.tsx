import { useEffect, useRef, useState, type FormEvent } from 'react';
import { extractFromImage, IMAGE_TYPES } from '../lib/extract';
import type { Dataset } from '../lib/types';
import type { LabelReviewReason } from '../lib/labels';
import type { ValueReviewReason } from '../lib/chartOcr';

interface DraftRow {
  label: string;
  value: string;
  needsReview: boolean;
  reviewReason: LabelReviewReason | null;
  labelCandidate: string | null;
  labelConfirmed: boolean;
  valueNeedsReview: boolean;
  valueReviewReason: ValueReviewReason | null;
  valueCandidate: number | null;
  valueConfirmed: boolean;
}

export function ImageImport({ onCreate }: { onCreate: (data: Dataset) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [sourceCount, setSourceCount] = useState('');
  const [sourceReviewed, setSourceReviewed] = useState(false);
  const [title, setTitle] = useState('');
  const [unit, setUnit] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const request = useRef(0);

  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const choose = (chosen: File | null) => {
    request.current++;
    setFile(chosen);
    setRows([]);
    setSourceCount('');
    setSourceReviewed(false);
    setTitle('');
    setUnit('');
    setError('');
    setStatus('');
    setBusy(false);
  };

  const recognize = async () => {
    if (!file || busy) return;
    const current = ++request.current;
    setBusy(true);
    setError('');
    setRows([]);
    setSourceCount('');
    setSourceReviewed(false);
    setStatus('正在本机识别图表。');
    try {
      const extracted = await extractFromImage(file);
      if (current !== request.current) return;
      setRows(extracted.map((row) => ({
        label: row.label,
        value: row.value === null ? '' : String(row.value),
        needsReview: Boolean(row.labelNeedsReview),
        reviewReason: row.labelReviewReason ?? null,
        labelCandidate: row.labelCandidate ?? null,
        labelConfirmed: !row.labelNeedsReview,
        valueNeedsReview: Boolean(row.valueNeedsReview),
        valueReviewReason: row.valueReviewReason ?? null,
        valueCandidate: row.valueCandidate ?? null,
        valueConfirmed: !row.valueNeedsReview,
      })));
      const missing = extracted.filter((row) => row.value === null).length;
      const valueReview = extracted.filter((row) => row.valueNeedsReview).length;
      const labelReview = extracted.filter((row) => row.labelNeedsReview).length;
      const pending = [
        missing ? `${missing} 个数值待填` : '',
        valueReview ? `${valueReview} 个数值待核对` : '',
        labelReview ? `${labelReview} 个横轴标签待核对` : '',
      ].filter(Boolean);
      setStatus(`找到 ${extracted.length} 根柱子${pending.length ? `，其中 ${pending.join('、')}` : ''}。请和原图核对标签、数值及是否漏项。`);
    } catch (err) {
      if (current !== request.current) return;
      setStatus('');
      setError(err instanceof Error ? err.message : '识别失败，请换一张截图。');
    } finally {
      if (current === request.current) setBusy(false);
    }
  };

  const updateRow = (index: number, field: 'label' | 'value', value: string) => {
    setSourceReviewed(false);
    setRows((previous) => previous.map((row, i) => {
      if (i !== index) return row;
      if (field === 'label') {
        return { ...row, label: value, needsReview: false, reviewReason: null, labelCandidate: null, labelConfirmed: true };
      }
      return {
        ...row,
        value,
        valueNeedsReview: false,
        valueReviewReason: null,
        valueCandidate: null,
        valueConfirmed: true,
      };
    }));
  };

  const confirmReview = (index: number, field: 'labelConfirmed' | 'valueConfirmed', confirmed: boolean) => {
    setSourceReviewed(false);
    setRows((previous) => previous.map((row, i) => i === index ? { ...row, [field]: confirmed } : row));
  };

  const labelHint = (row: DraftRow) => {
    const base = row.reviewReason === 'placeholder'
      ? '识别证据不足，请对照原图填写'
      : row.reviewReason === 'year-pattern'
        ? '与图中其他年份格式不一致，请核对'
        : row.reviewReason === 'conflict'
          ? '两次识别结果不一致，请核对'
          : row.reviewReason === 'model-disagreement'
            ? '两套数字模型对标签的读数不一致，请核对'
            : '标签字形或识别把握不足，请核对';
    return row.labelCandidate ? `${base}；候选 ${row.labelCandidate}` : base;
  };

  const valueHint = (row: DraftRow) => {
    const base = row.valueReviewReason === 'decimal-conflict'
      ? '两次读数的小数点位置不同，请核对'
      : row.valueReviewReason === 'conflict'
        ? '原尺寸与放大重试读数不一致，请核对'
        : row.valueReviewReason === 'decimal'
          ? '小数点有无或位置不确定，请核对'
          : row.valueReviewReason === 'model-disagreement'
            ? '两套数字模型对数值的读数不一致，请核对'
            : row.valueReviewReason === 'height-conflict'
              ? '数值与相对柱高不一致，请核对'
              : '数值字形或识别把握不足，请核对';
    return row.valueCandidate !== null ? `${base}；候选 ${row.valueCandidate}` : base;
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (rows.length < 2 || busy) return;
    const labels = rows.map(({ label }) => label.trim());
    const values = rows.map(({ value }) => value.trim() ? Number(value) : NaN);
    if (labels.some((label) => !label) || values.some((value) => !Number.isFinite(value))) {
      setError('请填写每一项的标签和有效数值。');
      return;
    }
    const unconfirmed = rows.filter((row) => row.valueNeedsReview && !row.valueConfirmed);
    if (unconfirmed.length) {
      setError(`请先确认或修改 ${unconfirmed.length} 个待核对的数值。`);
      return;
    }
    if (!sourceCount.trim() || Number(sourceCount) !== rows.length) {
      setError('请填写并核对原图柱数。柱数与识别结果不符时，请改用粘贴数据。');
      return;
    }
    const unconfirmedLabels = rows.filter((row) => row.needsReview && !row.labelConfirmed);
    if (unconfirmedLabels.length) {
      setError(`请先确认或修改 ${unconfirmedLabels.length} 个待核对的横轴标签。`);
      return;
    }
    if (!sourceReviewed) {
      setError('请先对照原图核对每项标签、数值和顺序，再勾选确认。');
      return;
    }
    setError('');
    setStatus('');
    onCreate({
      id: 'mine',
      short: '我的数据',
      title: title.trim() || '截图柱状图',
      type: 'bar',
      unit: unit.trim(),
      labels,
      values,
    });
  };

  return (
    <form className="box image-import" onSubmit={submit}>
      <h2>识别图表截图</h2>
      <p id="image-scope" className="hint">
        支持浅底、同色、柱顶有数字的单系列竖向柱状图。含负值或无法分辨柱子方向的图表请用粘贴数据。纯数字横轴会尝试识别，其他标签可以手填。
        选图后在浏览器内识别。
      </p>
      <a href={`${import.meta.env.BASE_URL}labeled-bar-example.png`} download>下载示例截图</a>
      <label htmlFor="chart-image">选择截图</label>
      <input
        id="chart-image"
        type="file"
        accept={IMAGE_TYPES}
        aria-describedby="image-scope"
        onChange={(event) => choose(event.target.files?.[0] ?? null)}
      />
      <button type="button" disabled={!file || busy} onClick={() => void recognize()}>
        {busy ? '正在识别…' : '识别截图'}
      </button>
      {preview && (
        <>
          <img className="image-import-preview" src={preview} alt="待核对的图表截图" />
          <details key={preview}>
            <summary>查看原始尺寸以核对细节</summary>
            <div className="image-original" role="region" aria-label="原始尺寸截图，可滚动" tabIndex={0}>
              <img src={preview} alt="原始尺寸的图表截图" />
            </div>
          </details>
        </>
      )}
      <p role="status" className="hint">{status}</p>
      <div role="alert" className="err">{error}</div>
      {error && <a href="#mData">改用粘贴数据</a>}

      {rows.length > 0 && (
        <>
          <label htmlFor="image-title">截图图表标题</label>
          <input id="image-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="截图柱状图" />
          <label htmlFor="image-unit">数值单位（可选）</label>
          <input id="image-unit" value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="如：千瓦" />
          <div className="image-review-wrap" role="region" aria-label="截图核对表" tabIndex={0}>
            <table className="image-review">
              <caption>识别结果核对</caption>
              <thead><tr><th scope="col">序号</th><th scope="col">标签</th><th scope="col">标签状态</th><th scope="col">数值</th><th scope="col">数值状态</th></tr></thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i}>
                    <th scope="row">{i + 1}</th>
                    <td>
                      <input required aria-label={`第 ${i + 1} 项标签`} value={row.label}
                        aria-describedby={row.needsReview ? `image-label-review-${i}` : undefined}
                        onChange={(event) => updateRow(i, 'label', event.target.value)} />
                    </td>
                    <td>
                      {row.needsReview && (
                        <div className="value-review">
                          <span id={`image-label-review-${i}`} className={row.labelConfirmed ? 'review-ok' : 'review-flag'}>
                            {row.labelConfirmed ? '已核对' : `待核对：${labelHint(row)}`}
                          </span>
                          <label className="review-check">
                            <input type="checkbox" checked={row.labelConfirmed}
                              onChange={(event) => confirmReview(i, 'labelConfirmed', event.target.checked)}
                              aria-label={`确认第 ${i + 1} 项标签`} aria-describedby={`image-label-review-${i}`} />
                            确认
                          </label>
                        </div>
                      )}
                    </td>
                    <td>
                      <input type="number" step="any" required placeholder="待填"
                        aria-label={`第 ${i + 1} 项数值`} value={row.value}
                        aria-describedby={row.valueNeedsReview ? `image-value-review-${i}` : undefined}
                        onChange={(event) => updateRow(i, 'value', event.target.value)} />
                    </td>
                    <td>
                      {row.valueNeedsReview && (
                        <div className="value-review">
                          <span id={`image-value-review-${i}`} className={row.valueConfirmed ? 'review-ok' : 'review-flag'}>
                            {row.valueConfirmed ? '已核对' : `待核对：${valueHint(row)}`}
                          </span>
                          <label className="review-check">
                            <input type="checkbox" checked={row.valueConfirmed}
                              onChange={(event) => confirmReview(i, 'valueConfirmed', event.target.checked)}
                              aria-label={`确认第 ${i + 1} 项数值`} aria-describedby={`image-value-review-${i}`} />
                            确认
                          </label>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p id="image-count-help" className="hint">
            请数出原图柱数并填入。没有标出“待核对”的读数也可能有误。
            如果柱数不同，请改用粘贴数据。
          </p>
          <label htmlFor="image-source-count">原图柱数</label>
          <input id="image-source-count" type="number" min="2" step="1" value={sourceCount}
            aria-describedby="image-count-help" onChange={(event) => { setSourceCount(event.target.value); setSourceReviewed(false); }} />
          <label className="check">
            <input type="checkbox" checked={sourceReviewed} onChange={(event) => setSourceReviewed(event.target.checked)} />
            我已对照原图核对每项标签、数值和顺序
          </label>
          <button className="go wide" type="submit">用识别结果生成可听图表</button>
        </>
      )}
    </form>
  );
}
