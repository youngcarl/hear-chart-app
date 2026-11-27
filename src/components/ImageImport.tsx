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
  valueNeedsReview: boolean;
  valueReviewReason: ValueReviewReason | null;
  valueCandidate: number | null;
  valueConfirmed: boolean;
}

export function ImageImport({ onCreate }: { onCreate: (data: Dataset) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [rows, setRows] = useState<DraftRow[]>([]);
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
    setRows((previous) => previous.map((row, i) => {
      if (i !== index) return row;
      if (field === 'label') {
        return { ...row, label: value, needsReview: false, reviewReason: null, labelCandidate: null };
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

  const confirmValue = (index: number, confirmed: boolean) => {
    setRows((previous) => previous.map((row, i) => i === index ? { ...row, valueConfirmed: confirmed } : row));
  };

  const labelHint = (row: DraftRow) => {
    const base = row.reviewReason === 'placeholder'
      ? '识别证据不足，请对照原图填写'
      : row.reviewReason === 'year-pattern'
        ? '与图中其他年份格式不一致，请核对'
        : row.reviewReason === 'conflict'
          ? '两次识别结果不一致，请核对'
          : '字模把握不足，请核对';
    return row.labelCandidate ? `${base}；放大重试读到 ${row.labelCandidate}` : base;
  };

  const valueHint = (row: DraftRow) => {
    const base = row.valueReviewReason === 'decimal-conflict'
      ? '两次读数的小数点位置不同，请核对'
      : row.valueReviewReason === 'conflict'
        ? '原尺寸与放大重试读数不一致，请核对'
        : row.valueReviewReason === 'decimal'
          ? '小数点可能遗漏，请核对'
          : '字模把握不足，请核对';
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
        支持浅底、同色的单系列竖向柱状图，柱顶需要有数字。纯数字横轴会尝试识别，其他标签可以手填。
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
      {preview && <img className="image-import-preview" src={preview} alt="待核对的图表截图" />}
      <p role="status" className="hint">{status}</p>
      <div role="alert" className="err">{error}</div>

      {rows.length > 0 && (
        <>
          <label htmlFor="image-title">截图图表标题</label>
          <input id="image-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="截图柱状图" />
          <label htmlFor="image-unit">数值单位（可选）</label>
          <input id="image-unit" value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="如：千瓦" />
          <table className="image-review">
            <caption>识别结果核对</caption>
            <thead><tr><th scope="col">序号</th><th scope="col">标签</th><th scope="col">标签状态</th><th scope="col">数值</th><th scope="col">数值状态</th></tr></thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  <th scope="row">{i + 1}</th>
                  <td>
                    <input required aria-label={`第 ${i + 1} 项标签`} value={row.label}
                      onChange={(event) => updateRow(i, 'label', event.target.value)} />
                  </td>
                  <td>
                    {row.needsReview && (
                      <span className="review-flag" title={labelHint(row)}>待核对</span>
                    )}
                  </td>
                  <td>
                    <input type="number" step="any" required placeholder="待填"
                      aria-label={`第 ${i + 1} 项数值`} value={row.value}
                      onChange={(event) => updateRow(i, 'value', event.target.value)} />
                  </td>
                  <td>
                    {row.valueNeedsReview && (
                      <div className="value-review">
                        {row.valueConfirmed
                          ? <span className="review-ok">已核对</span>
                          : <span className="review-flag" title={valueHint(row)}>待核对</span>}
                        <label className="review-check">
                          <input type="checkbox" checked={row.valueConfirmed}
                            onChange={(event) => confirmValue(i, event.target.checked)}
                            aria-label={`确认第 ${i + 1} 项数值`} />
                          确认
                        </label>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">
            带「待核对」的标签或数值表示识别证据不足、字模把握不足或两次读数冲突，请对照原图确认；
            待核对的数值确认或修改后才能生成图表。
          </p>
          <button className="go wide" type="submit">用识别结果生成可听图表</button>
        </>
      )}
    </form>
  );
}
