import { useRef, useState } from 'react';
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, X } from 'lucide-react';
import { chartColumns, GRID_COLUMNS, MIN_COLUMNS, widthPatch, widthLabel, chartHeight, MIN_HEIGHT, MAX_HEIGHT, type Move } from './DashboardLayout';
import type { DashboardWidget } from './DashboardsStore';

interface LayoutProps {
  widget: DashboardWidget;
  first: boolean;
  last: boolean;
  firstRow: boolean;
  lastRow: boolean;
  onMove: (move: Move) => void;
  onPatch: (layout: Pick<Partial<DashboardWidget>, 'span' | 'height' | 'columns'>) => void;
  onClose: () => void;
}

export function CardLayoutControls({
  widget, first, last, firstRow, lastRow, onMove, onPatch, onClose,
}: LayoutProps) {
  const height = chartHeight(widget.height);
  return (
    <div className="card-layout" role="group" aria-label="Tamanho e posição"
      onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
      <div className="card-layout-row">
        <strong>Tamanho e posição</strong>
        <button className="icon-btn" aria-label="Fechar ajustes" onClick={onClose}><X size={15} /></button>
      </div>
      <div className="card-layout-row">
        <span>Largura no computador</span>
        <WidthPicker widget={widget} onChange={onPatch} />
      </div>
      <div className="card-layout-row">
        <span>Altura · {height} px</span>
        <div className="segmented">
          {([180, undefined, 440] as const).map((size, i) => (
            <button key={i} className={`seg-btn ${height === chartHeight(size) ? 'seg-btn-active' : ''}`}
              aria-pressed={height === chartHeight(size)} onClick={() => onPatch({ height: size })}>
              {['Baixa', 'Padrão', 'Alta'][i]}
            </button>
          ))}
        </div>
      </div>
      <div className="card-layout-row">
        <span>Posição</span>
        <div className="card-moves">
          <button className="btn btn-secondary btn-sm" disabled={first} onClick={() => onMove('top')}><ArrowUpToLine size={13} />Topo</button>
          <button className="btn btn-secondary btn-sm" disabled={firstRow} onClick={() => onMove('up')}><ArrowUp size={13} />Subir</button>
          <button className="btn btn-secondary btn-sm" disabled={lastRow} onClick={() => onMove('down')}><ArrowDown size={13} />Descer</button>
          <button className="btn btn-secondary btn-sm" disabled={last} onClick={() => onMove('bottom')}><ArrowDownToLine size={13} />Fim</button>
        </div>
      </div>
      {firstRow && lastRow && !(first && last) && (
        <small className="muted">Escolha 100% de largura para colocar um gráfico acima do outro.</small>
      )}
    </div>
  );
}

export function HeightHandle({ height, onSave }: { height: number; onSave: (height?: number) => void }) {
  const start = useRef<{ y: number; height: number } | null>(null);
  const [preview, setPreview] = useState<number>();
  return (
    <div className="card-height-handle" role="slider" tabIndex={0} aria-label="Altura do gráfico"
      aria-orientation="vertical" aria-valuemin={MIN_HEIGHT} aria-valuemax={MAX_HEIGHT}
      aria-valuenow={preview ?? height} title="Arraste para ajustar a altura ou clique duas vezes para restaurar"
      onDoubleClick={() => onSave(undefined)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 50 : 10;
        const sizes: Record<string, number> = {
          ArrowUp: height + step, ArrowDown: height - step, Home: MIN_HEIGHT, End: MAX_HEIGHT,
        };
        if (Object.hasOwn(sizes, event.key)) {
          event.preventDefault();
          onSave(chartHeight(sizes[event.key]));
        }
      }}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { y: event.clientY, height };
      }}
      onPointerMove={(event) => {
        if (!start.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const next = chartHeight(start.current.height + event.clientY - start.current.y);
        event.currentTarget.parentElement?.style.setProperty('--drag-height', `${next}px`);
        setPreview(next);
      }}
      onPointerUp={(event) => {
        if (start.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
          const next = chartHeight(start.current.height + event.clientY - start.current.y);
          if (next !== height) onSave(next);
        }
      }}
      onLostPointerCapture={(event) => {
        start.current = null;
        event.currentTarget.parentElement?.style.removeProperty('--drag-height');
        setPreview(undefined);
      }}>
      {preview !== undefined && <span>{preview} px</span>}
    </div>
  );
}

export function WidthPicker({ widget, onChange }: {
  widget: DashboardWidget;
  onChange: (size: ReturnType<typeof widthPatch>) => void;
}) {
  const columns = chartColumns(widget);
  return (
    <label className="card-width-picker">
      <input type="range" min={MIN_COLUMNS} max={GRID_COLUMNS} value={columns}
        aria-label="Largura no computador" aria-valuetext={widthLabel(columns)}
        onChange={(e) => onChange(widthPatch(e.target.valueAsNumber))} />
      <span>{widthLabel(columns)}</span>
    </label>
  );
}

export function WidthHandle({ columns, onSave }: {
  columns: number;
  onSave: (columns: number) => void;
}) {
  const drag = useRef<{ start: number; step: number; columns: number } | null>(null);
  const [preview, setPreview] = useState<number>();
  const measure = (x: number) => {
    const initial = drag.current;
    if (!initial) return columns;
    return widthPatch(initial.columns + (x - initial.start) / initial.step).columns;
  };

  return (
    <div className="card-width-handle" role="slider" tabIndex={0} aria-label="Largura do gráfico"
      aria-valuemin={MIN_COLUMNS} aria-valuemax={GRID_COLUMNS} aria-valuenow={preview ?? columns}
      aria-valuetext={widthLabel(preview ?? columns)}
      title="Arraste para mudar a largura ou clique duas vezes para restaurar 50%"
      onDoubleClick={() => onSave(GRID_COLUMNS / 2)}
      onKeyDown={(e) => {
        const sizes: Record<string, number> = {
          ArrowLeft: columns - 1, ArrowRight: columns + 1, Home: MIN_COLUMNS, End: GRID_COLUMNS,
        };
        if (Object.hasOwn(sizes, e.key)) {
          e.preventDefault();
          onSave(sizes[e.key]);
        }
      }}
      onPointerDown={(e) => {
        const grid = e.currentTarget.closest('.dash-grid');
        if (!grid || !e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const gap = parseFloat(getComputedStyle(grid).columnGap);
        drag.current = { start: e.clientX, columns, step: (grid.clientWidth + gap) / GRID_COLUMNS };
      }}
      onPointerMove={(e) => {
        if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const next = measure(e.clientX);
        e.currentTarget.parentElement?.style.setProperty('--drag-columns', String(next));
        setPreview(next);
      }}
      onPointerUp={(e) => {
        if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const next = measure(e.clientX);
        if (next !== columns) onSave(next);
      }}
      onLostPointerCapture={(e) => {
        drag.current = null;
        e.currentTarget.parentElement?.style.removeProperty('--drag-columns');
        setPreview(undefined);
      }}>
      {preview !== undefined && <span>{widthLabel(preview)}</span>}
    </div>
  );
}
