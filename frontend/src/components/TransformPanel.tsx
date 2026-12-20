import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import type {
  AggOp,
  CompareOp,
  FillStrategy,
  LabelMatchOp,
  SeriesMathOp,
  TransformStep,
} from '../api/types';

interface TransformPanelProps {
  steps: TransformStep[];
  seriesNames: string[];
  onChange: (next: TransformStep[]) => void;
}

const AGG_LABELS: { value: AggOp; label: string }[] = [
  { value: 'sum', label: 'SUM (Soma)' },
  { value: 'count', label: 'COUNT (Contagem)' },
  { value: 'avg', label: 'AVG (Média)' },
  { value: 'median', label: 'MEDIAN (Mediana)' },
  { value: 'min', label: 'MIN (Mínimo)' },
  { value: 'max', label: 'MAX (Máximo)' },
  { value: 'first', label: 'FIRST (Primeiro)' },
  { value: 'last', label: 'LAST (Último)' },
];

const CMP_LABELS: { value: CompareOp; label: string }[] = [
  { value: 'gt', label: '>' },
  { value: 'gte', label: '>=' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '<=' },
  { value: 'eq', label: '==' },
  { value: 'neq', label: '!=' },
];

const LABEL_MODE_LABELS: { value: LabelMatchOp; label: string }[] = [
  { value: 'contains', label: 'Contém' },
  { value: 'starts_with', label: 'Começa com' },
  { value: 'equals', label: 'Igual a' },
  { value: 'not_equals', label: 'Diferente de' },
];

const MATH_LABELS: { value: SeriesMathOp; label: string }[] = [
  { value: 'sub', label: 'A - B' },
  { value: 'add', label: 'A + B' },
  { value: 'mul', label: 'A × B' },
  { value: 'div', label: 'A ÷ B' },
  { value: 'pct_of', label: 'A ÷ B × 100 (%)' },
];

function stepTitle(step: TransformStep): string {
  switch (step.op) {
    case 'group_by':
      return 'Agrupar por rótulo (GROUP BY)';
    case 'filter_value':
      return 'Filtrar por valor';
    case 'filter_label':
      return 'Filtrar por rótulo';
    case 'drop_nulls':
      return 'Remover vazios / nulos';
    case 'fill_nulls':
      return 'Preencher vazios / nulos';
    case 'normalize_pct':
      return 'Converter para % do total';
    case 'cumulative_sum':
      return 'Soma acumulada (YTD)';
    case 'moving_average':
      return 'Média móvel';
    case 'pct_change':
      return 'Variação % período a período';
    case 'diff':
      return 'Diferença absoluta (Δ)';
    case 'scale':
      return 'Multiplicar / Escalar';
    case 'round':
      return 'Arredondar casas decimais';
    case 'derive_series':
      return 'Série calculada (A op B)';
    case 'sort':
      return 'Ordenar';
    case 'top_n':
      return 'Top N + Outros';
  }
}

export function TransformPanel({ steps, seriesNames, onChange }: TransformPanelProps) {
  const addStep = (step: TransformStep) => onChange([...steps, step]);

  const patchStep = (idx: number, next: TransformStep) => {
    onChange(steps.map((s, i) => (i === idx ? next : s)));
  };

  const removeStep = (idx: number) => {
    onChange(steps.filter((_, i) => i !== idx));
  };

  const moveStep = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= steps.length) return;
    const copy = [...steps];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    onChange(copy);
  };

  const s1 = seriesNames[0] || '1';
  const s2 = seriesNames[1] || seriesNames[0] || '2';

  return (
    <div className="transform-panel">
      <div className="style-section-head">
        <span className="style-section-title">Adicionar operador</span>
        {steps.length > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([])}>
            <Trash2 size={12} /> Limpar regras
          </button>
        )}
      </div>

      <div className="transform-add-bar">
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'group_by', agg: 'sum' })}
        >
          + Agrupar (SUM/COUNT)
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'filter_value', cmp: 'gt', value: 0 })}
        >
          + Filtrar Valor
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'filter_label', mode: 'contains', pattern: '' })}
        >
          + Filtrar Rótulo
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'normalize_pct' })}
        >
          + % do Total
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'cumulative_sum' })}
        >
          + Acumulado
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'moving_average', window: 3 })}
        >
          + Média Móvel
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'pct_change' })}
        >
          + Variação %
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() =>
            addStep({ op: 'derive_series', name: 'Calculada', left: s1, right: s2, math: 'sub' })
          }
        >
          + Série (A ± B)
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'scale', factor: 0.001 })}
        >
          + Escalar
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'round', decimals: 1 })}
        >
          + Arredondar
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'fill_nulls', strategy: 'zero' })}
        >
          + Preencher Vazios
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'sort', order: 'desc' })}
        >
          + Ordenar
        </button>
        <button
          type="button"
          className="cmd-chip"
          onClick={() => addStep({ op: 'top_n', limit: 5 })}
        >
          + Top N
        </button>
      </div>

      {steps.length === 0 ? (
        <div className="qve-empty">
          <p>
            Nenhum tratamento ativo. Clique em um operador acima para aplicar{' '}
            <strong>SUM</strong>, <strong>COUNT</strong>, <strong>AVG</strong>, filtros,
            média móvel ou séries calculadas na hora (100% determinístico no Rust).
          </p>
        </div>
      ) : (
        <div className="transform-list">
          {steps.map((step, idx) => (
            <div key={idx} className="transform-step-card">
              <div className="transform-step-head">
                <strong>
                  {idx + 1}. {stepTitle(step)}
                </strong>
                <div className="style-inline-btns">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => moveStep(idx, -1)}
                    disabled={idx === 0}
                    title="Subir passo"
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => moveStep(idx, 1)}
                    disabled={idx === steps.length - 1}
                    title="Descer passo"
                  >
                    <ArrowDown size={12} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => removeStep(idx)}
                    title="Remover passo"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>

              {step.op === 'group_by' && (
                <div className="transform-step-fields">
                  <select
                    value={step.agg}
                    onChange={(e) => patchStep(idx, { op: 'group_by', agg: e.target.value as AggOp })}
                  >
                    {AGG_LABELS.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {step.op === 'filter_value' && (
                <div className="transform-step-fields transform-two-col">
                  <select
                    value={step.cmp}
                    onChange={(e) =>
                      patchStep(idx, { ...step, cmp: e.target.value as CompareOp })
                    }
                  >
                    {CMP_LABELS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="any"
                    value={step.value}
                    onChange={(e) =>
                      patchStep(idx, { ...step, value: Number(e.target.value) || 0 })
                    }
                  />
                </div>
              )}

              {step.op === 'filter_label' && (
                <div className="transform-step-fields transform-two-col">
                  <select
                    value={step.mode}
                    onChange={(e) =>
                      patchStep(idx, { ...step, mode: e.target.value as LabelMatchOp })
                    }
                  >
                    {LABEL_MODE_LABELS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <input
                    value={step.pattern}
                    placeholder="ex: SP"
                    onChange={(e) => patchStep(idx, { ...step, pattern: e.target.value })}
                  />
                </div>
              )}

              {step.op === 'fill_nulls' && (
                <div className="transform-step-fields">
                  <select
                    value={step.strategy}
                    onChange={(e) =>
                      patchStep(idx, {
                        op: 'fill_nulls',
                        strategy: e.target.value as FillStrategy,
                      })
                    }
                  >
                    <option value="zero">Preencher com 0</option>
                    <option value="avg">Preencher com a média</option>
                    <option value="prev">Repetir valor anterior</option>
                  </select>
                </div>
              )}

              {step.op === 'moving_average' && (
                <div className="transform-step-fields">
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={step.window}
                    onChange={(e) =>
                      patchStep(idx, {
                        op: 'moving_average',
                        window: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                  />
                </div>
              )}

              {step.op === 'scale' && (
                <div className="transform-step-fields">
                  <input
                    type="number"
                    step="any"
                    value={step.factor}
                    onChange={(e) =>
                      patchStep(idx, { op: 'scale', factor: Number(e.target.value) || 1 })
                    }
                  />
                </div>
              )}

              {step.op === 'round' && (
                <div className="transform-step-fields">
                  <input
                    type="number"
                    min={0}
                    max={6}
                    value={step.decimals}
                    onChange={(e) =>
                      patchStep(idx, {
                        op: 'round',
                        decimals: Math.min(6, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                  />
                </div>
              )}

              {step.op === 'sort' && (
                <div className="transform-step-fields">
                  <select
                    value={step.order}
                    onChange={(e) =>
                      patchStep(idx, {
                        op: 'sort',
                        order: e.target.value as 'asc' | 'desc',
                      })
                    }
                  >
                    <option value="desc">Maior → Menor (DESC)</option>
                    <option value="asc">Menor → Maior (ASC)</option>
                  </select>
                </div>
              )}

              {step.op === 'top_n' && (
                <div className="transform-step-fields">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={step.limit}
                    onChange={(e) =>
                      patchStep(idx, {
                        op: 'top_n',
                        limit: Math.max(1, Number(e.target.value) || 5),
                      })
                    }
                  />
                </div>
              )}

              {step.op === 'derive_series' && (
                <div className="transform-derive-grid">
                  <input
                    value={step.name}
                    placeholder="Nome (ex: Lucro)"
                    onChange={(e) => patchStep(idx, { ...step, name: e.target.value })}
                  />
                  <input
                    value={step.left}
                    placeholder="Série A"
                    onChange={(e) => patchStep(idx, { ...step, left: e.target.value })}
                  />
                  <select
                    value={step.math}
                    onChange={(e) =>
                      patchStep(idx, { ...step, math: e.target.value as SeriesMathOp })
                    }
                  >
                    {MATH_LABELS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <input
                    value={step.right}
                    placeholder="Série B"
                    onChange={(e) => patchStep(idx, { ...step, right: e.target.value })}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
