import { useMemo, useState } from 'react';
import { Check, Copy, Lock } from 'lucide-react';
import type { ChartSpec } from '../api/types';

type JsonViewMode = 'data' | 'spec' | 'option';

interface JsonPreviewPanelProps {
  spec: ChartSpec | null;
  sourceLabel?: string;
  jsonFieldMap?: Record<string, string>;
}

export function JsonPreviewPanel({
  spec,
  sourceLabel,
  jsonFieldMap,
}: JsonPreviewPanelProps) {
  const [mode, setMode] = useState<JsonViewMode>('data');
  const [copied, setCopied] = useState(false);

  const jsonText = useMemo(() => {
    if (!spec) return '';
    const target = mode === 'data' ? spec.data : mode === 'option' ? spec.option : spec;
    return JSON.stringify(target, null, 2);
  }, [spec, mode]);

  const fieldEntries = useMemo(
    () => (jsonFieldMap ? Object.entries(jsonFieldMap).filter(([, v]) => Boolean(v.trim())) : []),
    [jsonFieldMap],
  );

  if (!spec) {
    return (
      <div className="qve-empty">
        <p>Gere ou conecte um gráfico para inspecionar o JSON em modo somente leitura.</p>
      </div>
    );
  }

  const handleCopy = async () => {
    await navigator.clipboard.writeText(jsonText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="json-panel">
      <div className="json-panel-toolbar">
        <div className="segmented">
          <button
            type="button"
            className={`seg-btn ${mode === 'data' ? 'seg-btn-active' : ''}`}
            onClick={() => setMode('data')}
          >
            Dados (data)
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === 'spec' ? 'seg-btn-active' : ''}`}
            onClick={() => setMode('spec')}
          >
            ChartSpec
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === 'option' ? 'seg-btn-active' : ''}`}
            onClick={() => setMode('option')}
          >
            ECharts option
          </button>
        </div>

        <div className="json-readonly-meta">
          <span className="badge badge-subtle">
            <Lock size={11} /> Somente leitura{sourceLabel ? ` · ${sourceLabel}` : ''}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopy}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? 'Copiado!' : 'Copiar JSON'}
          </button>
        </div>
      </div>

      <pre className="json-panel-code">{jsonText}</pre>

      {mode === 'data' && fieldEntries.length > 0 && (
        <div className="json-field-summary">
          <span className="muted">Campos mapeados:</span>{' '}
          {fieldEntries.map(([label, field]) => (
            <code key={label} className="code-chip">
              {label} → {field}
            </code>
          ))}
        </div>
      )}
    </div>
  );
}
