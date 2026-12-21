import { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts';
import type { NumberFormatConfig } from '../api/types';

export interface DatumClickEvent {
  name?: string;
  seriesName?: string;
  value?: unknown;
  dataIndex?: number;
}

interface EChartViewProps {
  option: Record<string, unknown> | null;
  height?: number | string;
  minHeight?: number;
  renderer?: 'canvas' | 'svg';
  numberFormat?: NumberFormatConfig;
  onDatumClick?: (event: DatumClickEvent) => void;
}

export function buildNumberFormatter(nf: NumberFormatConfig): (val: unknown) => string {
  const locale = nf.locale || 'pt-BR';
  const hasDecimals = typeof nf.decimals === 'number' && Number.isFinite(nf.decimals);
  const decimals = hasDecimals ? Math.max(0, Math.min(4, Math.round(nf.decimals!))) : undefined;
  const prefix = nf.prefix ?? '';
  const suffix = nf.suffix ?? '';

  let intlFmt: Intl.NumberFormat;
  if (nf.mode === 'brl' || nf.mode === 'usd' || nf.mode === 'eur') {
    const currency = nf.mode === 'brl' ? 'BRL' : nf.mode === 'usd' ? 'USD' : 'EUR';
    intlFmt = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: decimals ?? 2,
      maximumFractionDigits: decimals ?? 2,
    });
  } else if (nf.mode === 'compact') {
    intlFmt = new Intl.NumberFormat(locale, {
      notation: 'compact',
      compactDisplay: 'short',
      minimumFractionDigits: decimals ?? 0,
      maximumFractionDigits: decimals ?? 1,
    });
  } else if (nf.mode === 'percent') {
    intlFmt = new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals ?? 0,
      maximumFractionDigits: decimals ?? 1,
    });
  } else {
    intlFmt = new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals ?? 0,
      maximumFractionDigits: decimals ?? 2,
    });
  }

  return (raw: unknown): string => {
    const num = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(num)) return String(raw ?? '');
    const core = nf.mode === 'percent' ? `${intlFmt.format(num)}%` : intlFmt.format(num);
    return `${prefix}${core}${suffix}`;
  };
}

export function applyNumberFormatToOption(
  rawOption: Record<string, unknown>,
  nf?: NumberFormatConfig,
): Record<string, unknown> {
  if (!nf || (nf.mode === 'auto' && !nf.prefix && !nf.suffix && nf.decimals === undefined)) {
    return rawOption;
  }

  const cloned = structuredClone(rawOption) as Record<string, unknown>;
  const fmt = buildNumberFormatter(nf);

  const patchAxis = (axis: unknown) => {
    if (!axis) return;
    const list = Array.isArray(axis) ? axis : [axis];
    list.forEach((item) => {
      if (item && typeof item === 'object' && (item as Record<string, unknown>).type === 'value') {
        const obj = item as Record<string, unknown>;
        const lbl =
          obj.axisLabel && typeof obj.axisLabel === 'object'
            ? (obj.axisLabel as Record<string, unknown>)
            : {};
        lbl.formatter = (v: number) => fmt(v);
        obj.axisLabel = lbl;
      }
    });
  };

  patchAxis(cloned.xAxis);
  patchAxis(cloned.yAxis);

  if (cloned.tooltip && typeof cloned.tooltip === 'object') {
    const tip = cloned.tooltip as Record<string, unknown>;
    tip.valueFormatter = (v: unknown) => fmt(v);
  }

  if (Array.isArray(cloned.series)) {
    cloned.series.forEach((s) => {
      if (!s || typeof s !== 'object') return;
      const sObj = s as Record<string, unknown>;
      if (sObj.silent) return;
      const sType = String(sObj.type ?? '');

      if (sType === 'gauge' && sObj.detail && typeof sObj.detail === 'object') {
        (sObj.detail as Record<string, unknown>).formatter = (v: number) => fmt(v);
      } else if (sObj.label && typeof sObj.label === 'object') {
        const lbl = sObj.label as Record<string, unknown>;
        if (lbl.show === true) {
          if (sType === 'pie' || sType === 'funnel') {
            lbl.formatter = (params: { name?: string; value?: unknown; percent?: number }) => {
              const pct =
                typeof params.percent === 'number' ? ` (${params.percent.toFixed(1)}%)` : '';
              return `${params.name ?? ''}: ${fmt(params.value)}${nf.mode === 'percent' ? '' : pct}`;
            };
          } else if (sType === 'bar' || sType === 'line' || sType === 'scatter') {
            lbl.formatter = (params: { value?: unknown }) => fmt(params.value);
          }
        }
      }
    });
  }

  return cloned;
}

export function EChartView({
  option,
  height = '100%',
  minHeight = 240,
  renderer = 'canvas',
  numberFormat,
  onDatumClick,
}: EChartViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);
  const clickHandlerRef = useRef<typeof onDatumClick>(onDatumClick);
  clickHandlerRef.current = onDatumClick;

  const finalOption = useMemo(() => {
    if (!option) return null;
    return applyNumberFormatToOption(option, numberFormat);
  }, [option, numberFormat]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = echarts.init(el, undefined, { renderer });
    instanceRef.current = chart;

    chart.on('click', (params) => {
      if (clickHandlerRef.current) {
        clickHandlerRef.current({
          name: typeof params.name === 'string' ? params.name : undefined,
          seriesName: typeof params.seriesName === 'string' ? params.seriesName : undefined,
          value: params.value,
          dataIndex: typeof params.dataIndex === 'number' ? params.dataIndex : undefined,
        });
      }
    });

    const observer = new ResizeObserver(() => {
      chart.resize();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.dispose();
      instanceRef.current = null;
    };
  }, [renderer]);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart || !finalOption) return;
    chart.setOption(finalOption as echarts.EChartsOption, { notMerge: true, lazyUpdate: true });
  }, [finalOption]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: typeof height === 'number' ? `${height}px` : height,
        minHeight,
      }}
    />
  );
}
