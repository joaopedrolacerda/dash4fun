import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { ChartSpec, FlowData, MetricData, SeriesData } from '../api/types';

export function slugifyJsonField(label: string): string {
  const cleaned = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'item';
}

interface QuickValueEditorProps {
  spec: ChartSpec | null;
  currentText: string;
  defaultShowJsonFields?: boolean;
  jsonFieldMap?: Record<string, string>;
  onChangeJsonFieldMap?: (next: Record<string, string>) => void;
  onChangeText: (nextText: string) => void;
  onSwitchToText: () => void;
}

type EditorModel = Pick<ChartSpec, 'chart_type' | 'title' | 'data'>;

function buildHeaderLines(spec: EditorModel | null, fallbackKeyword?: string): string[] {
  const lines: string[] = [];
  const keyword = spec?.chart_type ?? fallbackKeyword;
  if (spec?.title && keyword) {
    lines.push(`${keyword} "${spec.title}"`);
  } else if (spec?.title) {
    lines.push(`@title ${spec.title}`);
  } else if (keyword) {
    lines.push(`@chart ${keyword}`);
  }
  return lines;
}

export function serializeSeries(spec: EditorModel, data: SeriesData): string {
  const lines = buildHeaderLines(spec);
  if (data.unit) lines.push(`@unit ${data.unit}`);
  if (data.series.length > 1 || data.series[0]?.name !== (spec.title || 'Valor')) {
    const names = data.series.map((s, i) => s.name.trim() || `Série ${i + 1}`);
    lines.push(`series: ${names.join(', ')}`);
  }
  const sep = data.series.length > 1 ? ' | ' : ', ';
  data.labels.forEach((lbl, rowIdx) => {
    const vals = data.series.map((s) => {
      const v = s.values[rowIdx];
      return v === null || v === undefined ? '0' : String(v);
    });
    lines.push(`${lbl.trim() || `Item ${rowIdx + 1}`}: ${vals.join(sep)}`);
  });
  return lines.join('\n');
}

export function serializeFlow(spec: EditorModel, data: FlowData): string {
  const lines = buildHeaderLines(spec, 'sankey');
  if (data.unit) lines.push(`@unit ${data.unit}`);
  data.links.forEach((l) => {
    lines.push(`${l.source} -> ${l.target}: ${l.value}`);
  });
  return lines.join('\n');
}

export function serializeMetric(spec: EditorModel, data: MetricData): string {
  const lines = buildHeaderLines(spec, 'bullet');
  data.items.forEach((it) => {
    const u = it.unit ?? '';
    const target = it.target !== undefined ? ` (meta ${it.target}${u})` : '';
    lines.push(`${it.label}: ${it.value}${u} / ${it.max}${u}${target}`);
  });
  return lines.join('\n');
}

export function QuickValueEditor({
  spec: preview,
  currentText,
  defaultShowJsonFields = true,
  jsonFieldMap,
  onChangeJsonFieldMap,
  onChangeText,
  onSwitchToText,
}: QuickValueEditorProps) {
  // Edits are synchronous. The chart preview can arrive late or be unavailable.
  const [draft, setDraft] = useState<{ text: string; model: EditorModel } | null>(null);
  const spec = draft?.text === currentText ? draft.model : preview;
  const commit = (model: EditorModel) => {
    const { data } = model;
    let text: string;
    switch (data.shape) {
      case 'series': text = serializeSeries(model, data); break;
      case 'metric': text = serializeMetric(model, data); break;
      case 'flow': text = serializeFlow(model, data); break;
      default: return;
    }
    setDraft({ text, model: { chart_type: model.chart_type, title: model.title, data } });
    onChangeText(text);
  };

  const createTable = () => commit({
    chart_type: 'bar',
    data: {
      shape: 'series',
      x_axis_kind: 'category',
      labels: ['Item 1', 'Item 2', 'Item 3'],
      series: [{ name: 'Valor', values: [null, null, null] }],
    },
  });

  const [showJsonFields, setShowJsonFields] = useState(defaultShowJsonFields);
  const getJsonField = (key: string) => jsonFieldMap?.[key] ?? slugifyJsonField(key);

  const setJsonField = (key: string, value: string) => {
    if (!onChangeJsonFieldMap) return;
    onChangeJsonFieldMap({ ...(jsonFieldMap ?? {}), [key]: value });
  };

  const migrateJsonField = (oldKey: string, newKey: string) => {
    if (!onChangeJsonFieldMap || oldKey === newKey) return;
    const next = { ...(jsonFieldMap ?? {}) };
    if (oldKey in next) {
      next[newKey] = next[oldKey];
      delete next[oldKey];
      onChangeJsonFieldMap(next);
    }
  };

  if (!spec) {
    return (
      <div className="qve-empty">
        <p>
          Use o <strong>Assistente</strong>, conecte uma <strong>API</strong>, cole um <strong>Texto</strong> ou crie uma tabela vazia abaixo.
        </p>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={createTable}
        >
          <Plus size={13} /> Criar Tabela Plug &amp; Play
        </button>
      </div>
    );
  }

  if (spec.data.shape === 'series') {
    const data = spec.data;

    const updateTable = (next: SeriesData) => commit({ ...spec, data: next });

    const updateLabel = (rowIdx: number, val: string) => {
      const oldLabel = data.labels[rowIdx];
      const labels = [...data.labels];
      labels[rowIdx] = val;
      migrateJsonField(oldLabel, val);
      updateTable({ ...data, labels });
    };

    const updateValue = (rowIdx: number, serIdx: number, raw: string) => {
      const num = Number(raw);
      const series = data.series.map((s, si) => {
        if (si !== serIdx) return s;
        const values = [...s.values];
        values[rowIdx] = raw.trim() && Number.isFinite(num) ? num : null;
        return { ...s, values };
      });
      updateTable({ ...data, series });
    };

    const addRow = () => {
      const labels = [...data.labels, `Item ${data.labels.length + 1}`];
      const series = data.series.map((s) => ({ ...s, values: [...s.values, null] }));
      updateTable({ ...data, labels, series });
    };

    const removeRow = (rowIdx: number) => {
      if (data.labels.length <= 1) return;
      const labels = data.labels.filter((_, i) => i !== rowIdx);
      const series = data.series.map((s) => ({
        ...s,
        values: s.values.filter((_, i) => i !== rowIdx),
      }));
      updateTable({ ...data, labels, series });
    };

    const addSeries = () => {
      const series = [
        ...data.series,
        {
          name: `Série ${data.series.length + 1}`,
          values: data.labels.map(() => null),
        },
      ];
      updateTable({ ...data, series });
    };

    const updateSeriesName = (serIdx: number, name: string) => {
      const series = data.series.map((s, si) => (si === serIdx ? { ...s, name } : s));
      updateTable({ ...data, series });
    };

    const removeSeries = (serIdx: number) => {
      if (data.series.length <= 1) return;
      const series = data.series.filter((_, si) => si !== serIdx);
      updateTable({ ...data, series });
    };

    return (
      <div className="qve-wrap">
        <div className="qve-header-row">
          <input
            className="qve-title-input"
            value={spec.title ?? ''}
            placeholder="Título do gráfico..."
            onChange={(e) =>
              commit({ ...spec, title: e.target.value || undefined })
            }
          />
          <input
            className="qve-unit-input"
            value={data.unit ?? ''}
            placeholder="Unid."
            title="Unidade (ex: R$, %, kg)"
            onChange={(e) =>
              updateTable({ ...data, unit: e.target.value || undefined })
            }
          />
        </div>

        <div className="qve-table-wrap">
          <table className="qve-table">
            <thead>
              <tr>
                <th>Rótulo</th>
                {showJsonFields && <th>Campo no JSON</th>}
                {data.series.map((s, si) => (
                  <th key={si}>
                    <div className="qve-th-wrap">
                      <input
                        className="qve-col-input"
                        value={s.name}
                        onChange={(e) => updateSeriesName(si, e.target.value)}
                      />
                      {data.series.length > 1 && (
                        <button
                          type="button"
                          className="swatch-remove"
                          onClick={() => removeSeries(si)}
                          title={`Remover campo "${s.name}"`}
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  </th>
                ))}
                <th className="qve-action-col" />
              </tr>
            </thead>
            <tbody>
              {data.labels.map((lbl, rowIdx) => (
                <tr key={rowIdx}>
                  <td>
                    <input
                      value={lbl}
                      onChange={(e) => updateLabel(rowIdx, e.target.value)}
                    />
                  </td>
                  {showJsonFields && (
                    <td>
                      <input
                        className="qve-json-input"
                        value={getJsonField(lbl)}
                        placeholder="ex: canais.organico"
                        onChange={(e) => setJsonField(lbl, e.target.value)}
                        title="Chave/caminho correspondente no JSON de origem"
                      />
                    </td>
                  )}
                  {data.series.map((s, si) => (
                    <td key={si}>
                      <input
                        type="number"
                        step="any"
                        value={s.values[rowIdx] ?? ''}
                        placeholder="0"
                        onChange={(e) => updateValue(rowIdx, si, e.target.value)}
                      />
                    </td>
                  ))}
                  <td className="qve-action-col">
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => removeRow(rowIdx)}
                      disabled={data.labels.length <= 1}
                      title="Remover linha"
                    >
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="qve-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={addRow}>
            <Plus size={13} /> Adicionar linha
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={addSeries}>
            <Plus size={13} /> Nova série
          </button>
          <label className="qve-json-toggle">
            <input
              type="checkbox"
              checked={showJsonFields}
              onChange={(e) => setShowJsonFields(e.target.checked)}
            />
            <span>Campo no JSON</span>
          </label>
        </div>
      </div>
    );
  }

  if (spec.data.shape === 'flow') {
    const data = spec.data;
    const updateLink = (
      idx: number,
      patch: Partial<{ source: string; target: string; value: number }>,
    ) => {
      const links = data.links.map((l, i) => (i === idx ? { ...l, ...patch } : l));
      commit({ ...spec, data: { ...data, links } });
    };
    const addLink = () => {
      const links = [...data.links, { source: 'Origem', target: 'Destino', value: 50 }];
      commit({ ...spec, data: { ...data, links } });
    };
    const removeLink = (idx: number) => {
      if (data.links.length <= 1) return;
      commit({ ...spec, data: { ...data, links: data.links.filter((_, i) => i !== idx) } });
    };

    return (
      <div className="qve-wrap">
        <div className="qve-table-wrap">
          <table className="qve-table">
            <thead>
              <tr>
                <th>Origem</th>
                <th>Destino</th>
                {showJsonFields && <th>Campo no JSON</th>}
                <th>Valor</th>
                <th className="qve-action-col" />
              </tr>
            </thead>
            <tbody>
              {data.links.map((l, idx) => {
                const key = `${l.source}->${l.target}`;
                return (
                  <tr key={idx}>
                    <td>
                      <input
                        value={l.source}
                        onChange={(e) => updateLink(idx, { source: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        value={l.target}
                        onChange={(e) => updateLink(idx, { target: e.target.value })}
                      />
                    </td>
                    {showJsonFields && (
                      <td>
                        <input
                          className="qve-json-input"
                          value={getJsonField(key)}
                          onChange={(e) => setJsonField(key, e.target.value)}
                        />
                      </td>
                    )}
                    <td>
                      <input
                        type="number"
                        step="any"
                        value={l.value}
                        onChange={(e) => updateLink(idx, { value: Number(e.target.value) || 0 })}
                      />
                    </td>
                    <td className="qve-action-col">
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => removeLink(idx)}
                        disabled={data.links.length <= 1}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="qve-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={addLink}>
            <Plus size={13} /> Adicionar fluxo
          </button>
          <label className="qve-json-toggle">
            <input
              type="checkbox"
              checked={showJsonFields}
              onChange={(e) => setShowJsonFields(e.target.checked)}
            />
            <span>Campo no JSON</span>
          </label>
        </div>
      </div>
    );
  }

  if (spec.data.shape === 'metric') {
    const data = spec.data;
    const item = data.items[0];
    if (!item) return null;

    const patchItem = (patch: Partial<typeof item>) => {
      commit({ ...spec, data: { ...data, items: [{ ...item, ...patch }, ...data.items.slice(1)] } });
    };

    return (
      <div className="qve-metric-grid">
        <label className="field">
          <span>Indicador</span>
          <input value={item.label} onChange={(e) => patchItem({ label: e.target.value })} />
        </label>
        {showJsonFields && (
          <label className="field">
            <span>Campo no JSON</span>
            <input
              className="qve-json-input"
              value={getJsonField(item.label)}
              onChange={(e) => setJsonField(item.label, e.target.value)}
              placeholder="ex: kpi.sla_atual"
            />
          </label>
        )}
        <label className="field">
          <span>Valor Atual</span>
          <input
            type="number"
            step="any"
            value={item.value}
            onChange={(e) => patchItem({ value: Number(e.target.value) || 0 })}
          />
        </label>
        <label className="field">
          <span>Máximo</span>
          <input
            type="number"
            step="any"
            value={item.max}
            onChange={(e) => patchItem({ max: Number(e.target.value) || 100 })}
          />
        </label>
        <label className="field">
          <span>Meta (opcional)</span>
          <input
            type="number"
            step="any"
            value={item.target ?? ''}
            onChange={(e) =>
              patchItem({ target: e.target.value === '' ? undefined : Number(e.target.value) })
            }
          />
        </label>
        <label className="field">
          <span>Unidade</span>
          <input
            value={item.unit ?? ''}
            placeholder="%, R$"
            onChange={(e) => patchItem({ unit: e.target.value || undefined })}
          />
        </label>
      </div>
    );
  }

  return (
    <div className="qve-empty">
      <p>
        Edição visual em grade está disponível para <strong>Series</strong>, <strong>Flow</strong> e{' '}
        <strong>Metric</strong>. Para <strong>{spec.data.shape}</strong>, edite diretamente no texto.
      </p>
      <button type="button" className="btn btn-secondary btn-sm" onClick={onSwitchToText}>
        Voltar para Texto
      </button>
    </div>
  );
}
