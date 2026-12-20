import type { CanonicalData } from '../api/types';

export interface KpiStat {
  label: string;
  value: string;
  sub?: string;
  tone?: 'default' | 'ok' | 'warn';
}

function fmtNum(v: number, unit?: string): string {
  const abs = Math.abs(v);
  let numStr: string;
  if (abs >= 1_000_000) {
    numStr = `${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}M`;
  } else if (abs >= 10_000) {
    numStr = `${(v / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}k`;
  } else {
    numStr = v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  }
  if (!unit) return numStr;
  if (unit === '%') return `${numStr}%`;
  return `${unit} ${numStr}`;
}

export function computeKpiStats(data: CanonicalData): KpiStat[] {
  switch (data.shape) {
    case 'series': {
      const first = data.series[0];
      if (!first) return [];
      const pairs = data.labels
        .map((label, i) => ({ label, value: first.values[i] }))
        .filter((p): p is { label: string; value: number } => typeof p.value === 'number');
      if (pairs.length === 0) return [];

      const total = pairs.reduce((acc, p) => acc + p.value, 0);
      const avg = total / pairs.length;
      const maxItem = pairs.reduce((a, b) => (b.value > a.value ? b : a), pairs[0]);
      const minItem = pairs.reduce((a, b) => (b.value < a.value ? b : a), pairs[0]);

      const stats: KpiStat[] = [
        { label: 'Total', value: fmtNum(total, data.unit), sub: `${pairs.length} itens` },
        { label: 'Média', value: fmtNum(avg, data.unit) },
        { label: 'Maior', value: fmtNum(maxItem.value, data.unit), sub: maxItem.label, tone: 'ok' },
      ];

      if (data.x_axis_kind === 'temporal' && pairs.length >= 2 && pairs[0].value !== 0) {
        const deltaPct = ((pairs[pairs.length - 1].value - pairs[0].value) / Math.abs(pairs[0].value)) * 100;
        const sign = deltaPct >= 0 ? '+' : '';
        stats.push({
          label: 'Variação',
          value: `${sign}${deltaPct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`,
          sub: `${pairs[0].label} → ${pairs[pairs.length - 1].label}`,
          tone: deltaPct >= 0 ? 'ok' : 'warn',
        });
      } else {
        stats.push({ label: 'Menor', value: fmtNum(minItem.value, data.unit), sub: minItem.label });
      }
      return stats;
    }

    case 'metric': {
      const it = data.items[0];
      if (!it) return [];
      const denom = it.target ?? it.max;
      const pct = denom > 0 ? (it.value / denom) * 100 : 0;
      const stats: KpiStat[] = [
        { label: 'Atual', value: fmtNum(it.value, it.unit), sub: it.label },
        { label: it.target !== undefined ? 'Meta' : 'Máximo', value: fmtNum(denom, it.unit) },
        {
          label: 'Atingimento',
          value: `${pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`,
          tone: pct >= 90 ? 'ok' : 'warn',
        },
      ];
      return stats;
    }

    case 'flow': {
      const total = data.links.reduce((acc, l) => acc + l.value, 0);
      return [
        { label: 'Volume Total', value: fmtNum(total, data.unit) },
        { label: 'Nós', value: String(data.nodes.length) },
        { label: 'Conexões', value: String(data.links.length) },
      ];
    }

    case 'hierarchy': {
      let leaves = 0;
      let total = 0;
      const walk = (n: { value?: number; children?: typeof data.roots }) => {
        if (!n.children || n.children.length === 0) {
          leaves += 1;
          total += n.value ?? 0;
        } else {
          n.children.forEach(walk);
        }
      };
      data.roots.forEach(walk);
      return [
        { label: 'Total Agregado', value: fmtNum(total, data.unit) },
        { label: 'Itens / Folhas', value: String(leaves) },
        { label: 'Grupos Raiz', value: String(data.roots.length) },
      ];
    }

    case 'matrix': {
      const count =
        data.matrix_kind === 'points'
          ? data.points.length
          : data.matrix_kind === 'grid'
            ? data.cells.length
            : data.entries.length;
      return [
        { label: 'Registros', value: String(count) },
        { label: 'Tipo de Matriz', value: data.matrix_kind },
      ];
    }
  }
}

interface KpiSummaryBarProps {
  data: CanonicalData;
}

export function KpiSummaryBar({ data }: KpiSummaryBarProps) {
  const stats = computeKpiStats(data);
  if (stats.length === 0) return null;

  return (
    <div className="kpi-bar">
      {stats.map((st) => (
        <div key={st.label} className={`kpi-card ${st.tone ? `kpi-${st.tone}` : ''}`}>
          <span className="kpi-label">{st.label}</span>
          <strong className="kpi-value">{st.value}</strong>
          {st.sub && <span className="kpi-sub">{st.sub}</span>}
        </div>
      ))}
    </div>
  );
}
