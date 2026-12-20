import { Check, Sparkles } from 'lucide-react';
import type { ChartMetadata, ChartRecommendation, DataShapeKind } from '../api/types';

interface CompatibleStripProps {
  recommendations: ChartRecommendation[];
  activeChartId: string;
  overrideChartId: string | null;
  onSelect: (chartId: string | null) => void;
}

export function CompatibleChartStrip({
  recommendations,
  activeChartId,
  overrideChartId,
  onSelect,
}: CompatibleStripProps) {
  return (
    <div className="compat-strip">
      <button
        type="button"
        className={`pill ${overrideChartId === null ? 'pill-active' : ''}`}
        onClick={() => onSelect(null)}
        title="Usar inferência automática determinística"
      >
        <Sparkles size={13} />
        Auto
      </button>
      {recommendations.map((rec) => {
        const isActive = activeChartId === rec.chart_id;
        return (
          <button
            key={rec.chart_id}
            type="button"
            className={`pill ${isActive ? 'pill-active' : ''}`}
            onClick={() => onSelect(rec.chart_id)}
            title={`${rec.reason} (score ${rec.score})`}
          >
            {isActive && overrideChartId !== null && <Check size={12} />}
            <span>{rec.name}</span>
            <span className="pill-score">{rec.score}</span>
          </button>
        );
      })}
    </div>
  );
}

interface FullCatalogProps {
  charts: ChartMetadata[];
  activeShape: DataShapeKind | null;
  compatibleIds: string[];
  onPickChart: (chartId: string) => void;
}

const FAMILY_ORDER = ['Séries', 'Proporção', 'Distribuição', 'Fluxo', 'Hierarquia', 'Indicador'];

export function FullCatalogView({
  charts,
  activeShape,
  compatibleIds,
  onPickChart,
}: FullCatalogProps) {
  const compatibleSet = new Set(compatibleIds);

  return (
    <div className="catalog-view">
      <div className="catalog-header">
        <div>
          <h2>Catálogo Completo ({charts.length} gráficos)</h2>
          <p className="muted">
            Todos os tipos plugáveis registrados no motor Rust, organizados pelos 5 Data Shapes canônicos.
            {activeShape ? ` Dados atuais no editor: shape "${activeShape}".` : ''}
          </p>
        </div>
      </div>

      {FAMILY_ORDER.map((family) => {
        const items = charts.filter((c) => c.family === family);
        if (items.length === 0) return null;
        return (
          <section key={family} className="catalog-section">
            <h3>
              {family} <span className="badge badge-subtle">{items.length}</span>
            </h3>
            <div className="catalog-grid">
              {items.map((chart) => {
                const isCompatible = compatibleSet.has(chart.id);
                return (
                  <button
                    key={chart.id}
                    type="button"
                    className={`catalog-card ${isCompatible ? 'catalog-card-compat' : ''}`}
                    onClick={() => onPickChart(chart.id)}
                    disabled={!isCompatible && activeShape !== null}
                    title={
                      isCompatible
                        ? 'Clique para renderizar os dados atuais neste formato'
                        : `Requer shape: ${chart.supported_shapes.join(', ')}`
                    }
                  >
                    <div className="catalog-card-top">
                      <strong>{chart.name}</strong>
                      <code className="code-chip">{chart.id}</code>
                    </div>
                    <p>{chart.description}</p>
                    <div className="catalog-card-footer">
                      <span className="badge badge-subtle">
                        {chart.supported_shapes.join(' / ')}
                      </span>
                      {isCompatible && <span className="badge badge-ok">compatível</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
