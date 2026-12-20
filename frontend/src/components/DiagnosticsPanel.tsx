import { Activity, AlertTriangle, Database, Zap } from 'lucide-react';
import type { CanonicalData, ChartSpec, HierarchyNode } from '../api/types';

interface DiagnosticsPanelProps {
  spec: ChartSpec;
}

export function DiagnosticsPanel({ spec }: DiagnosticsPanelProps) {
  const d = spec.diagnostics;
  const topRec = spec.recommendations[0];

  return (
    <div className="diagnostics-panel">
      <div className="diag-metrics">
        <div className="diag-stat">
          <span className="diag-label">
            <Activity size={13} /> Parser
          </span>
          <strong>{d.parser_id}</strong>
        </div>
        <div className="diag-stat">
          <span className="diag-label">
            <Database size={13} /> Data Shape
          </span>
          <strong>
            {d.detected_shape}
            {d.detected_matrix_kind ? ` (${d.detected_matrix_kind})` : ''}
          </strong>
        </div>
        <div className="diag-stat">
          <span className="diag-label">
            <Zap size={13} /> Pontos
          </span>
          <strong>
            {d.rendered_points}
            {d.downsampled ? ` / ${d.original_points} (LTTB)` : ''}
          </strong>
        </div>
        {topRec && (
          <div className="diag-stat diag-stat-wide">
            <span className="diag-label">Motivo da Inferência</span>
            <strong className="diag-reason">{topRec.reason}</strong>
          </div>
        )}
      </div>

      {d.warnings.length > 0 && (
        <div className="diag-warnings">
          {d.warnings.map((w, i) => (
            <div key={i} className="diag-warning-item">
              <AlertTriangle size={14} />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      <div className="diag-table-wrap">{renderDataPreview(spec.data)}</div>
    </div>
  );
}

function renderDataPreview(data: CanonicalData) {
  switch (data.shape) {
    case 'series':
      return (
        <table className="data-table">
          <thead>
            <tr>
              <th>Rótulo ({data.x_axis_kind})</th>
              {data.series.map((s) => (
                <th key={s.name}>{s.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.labels.slice(0, 12).map((label, idx) => (
              <tr key={`${label}-${idx}`}>
                <td>{label}</td>
                {data.series.map((s) => (
                  <td key={s.name} className="num">
                    {s.values[idx] === null || s.values[idx] === undefined
                      ? '—'
                      : `${s.values[idx]}${data.unit ? ` ${data.unit}` : ''}`}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'flow':
      return (
        <table className="data-table">
          <thead>
            <tr>
              <th>Origem</th>
              <th>Destino</th>
              <th>Valor</th>
            </tr>
          </thead>
          <tbody>
            {data.links.map((l, i) => (
              <tr key={i}>
                <td>{l.source}</td>
                <td>{l.target}</td>
                <td className="num">
                  {l.value}
                  {data.unit ? ` ${data.unit}` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'hierarchy': {
      const rows: { path: string; value: number }[] = [];
      const walk = (node: HierarchyNode, prefix: string) => {
        const path = prefix ? `${prefix} > ${node.name}` : node.name;
        if (!node.children || node.children.length === 0) {
          rows.push({ path, value: node.value ?? 0 });
        } else {
          node.children.forEach((c) => walk(c, path));
        }
      };
      data.roots.forEach((r) => walk(r, ''));
      return (
        <table className="data-table">
          <thead>
            <tr>
              <th>Caminho</th>
              <th>Valor</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{r.path}</td>
                <td className="num">
                  {r.value}
                  {data.unit ? ` ${data.unit}` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    case 'metric':
      return (
        <table className="data-table">
          <thead>
            <tr>
              <th>Indicador</th>
              <th>Atual</th>
              <th>Meta</th>
              <th>Máximo</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((it, i) => (
              <tr key={i}>
                <td>{it.label}</td>
                <td className="num">
                  {it.value}
                  {it.unit ?? ''}
                </td>
                <td className="num">{it.target !== undefined ? `${it.target}${it.unit ?? ''}` : '—'}</td>
                <td className="num">
                  {it.max}
                  {it.unit ?? ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'matrix':
      if (data.matrix_kind === 'points') {
        return (
          <table className="data-table">
            <thead>
              <tr>
                <th>Rótulo</th>
                <th>X</th>
                <th>Y</th>
                <th>Tamanho</th>
              </tr>
            </thead>
            <tbody>
              {data.points.map((p, i) => (
                <tr key={i}>
                  <td>{p.label ?? `P${i + 1}`}</td>
                  <td className="num">{p.x}</td>
                  <td className="num">{p.y}</td>
                  <td className="num">{p.size ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      }
      if (data.matrix_kind === 'ohlc') {
        return (
          <table className="data-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Abertura</th>
                <th>Fechamento</th>
                <th>Mínima</th>
                <th>Máxima</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((e, i) => (
                <tr key={i}>
                  <td>{e.label}</td>
                  <td className="num">{e.open}</td>
                  <td className="num">{e.close}</td>
                  <td className="num">{e.low}</td>
                  <td className="num">{e.high}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      }
      return (
        <pre className="json-mini">
          {JSON.stringify(data, null, 2)}
        </pre>
      );
  }
}
