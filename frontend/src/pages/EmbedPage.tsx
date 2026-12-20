import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchRoutes, fetchRouteSpec } from '../api/client';
import type { ChartSpec } from '../api/types';
import { EChartView, type DatumClickEvent } from '../components/EChartView';

interface EmbedPageProps {
  routeId: string;
}

function readHashToken(): string | null {
  const hash = window.location.hash || '';
  const match = hash.match(/token=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function EmbedPage({ routeId }: EmbedPageProps) {
  const [spec, setSpec] = useState<ChartSpec | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('Carregando gráfico...');
  const [themeOverride, setThemeOverride] = useState<string | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const tokenRef = useRef<string | null>(null);

  const loadChart = useCallback(
    async (token: string | null, theme?: string) => {
      setError(null);
      setStatus('Carregando gráfico...');
      try {
        const params: Record<string, string> = {};
        if (theme) params.theme = theme;
        const data = await fetchRouteSpec(routeId, params, token);
        setSpec(data);
        setStatus('');
      } catch (err) {
        const e = err as Error & { status?: number };
        if (e.status === 401 || e.status === 403) {
          setError('Acesso não autorizado ou token expirado.');
          window.parent.postMessage({ type: 't2c:auth:expired', route: routeId }, '*');
        } else {
          setError(e.message || 'Erro ao carregar gráfico');
        }
      }
    },
    [routeId],
  );

  // Notifica altura real para a página pai via ResizeObserver
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      window.parent.postMessage(
        { type: 't2c:resize', route: routeId, height: el.scrollHeight },
        '*',
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [routeId]);

  // Suporta #token=<jwt> (hash fragment) e handshake postMessage (t2c:ready -> t2c:auth)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; token?: string; theme?: string } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 't2c:auth' && typeof data.token === 'string') {
        tokenRef.current = data.token;
        void loadChart(data.token, themeOverride);
      } else if (data.type === 't2c:theme' && typeof data.theme === 'string') {
        setThemeOverride(data.theme);
        void loadChart(tokenRef.current, data.theme);
      }
    };

    window.addEventListener('message', handleMessage);

    const hashToken = readHashToken();
    if (hashToken) {
      tokenRef.current = hashToken;
      void loadChart(hashToken, themeOverride);
    } else {
      // Descobre se a rota exige auth; se for pública carrega direto, senão pede token via postMessage
      fetchRoutes()
        .then((res) => {
          const found = res.routes.find((r) => r.id === routeId);
          if (found && found.auth_mode === 'public') {
            void loadChart(null, themeOverride);
          } else {
            setStatus('Aguardando autenticação da página pai...');
            window.parent.postMessage({ type: 't2c:ready', route: routeId }, '*');
          }
        })
        .catch(() => {
          window.parent.postMessage({ type: 't2c:ready', route: routeId }, '*');
        });
    }

    return () => window.removeEventListener('message', handleMessage);
  }, [routeId, loadChart, themeOverride]);

  const handleClick = (datum: DatumClickEvent) => {
    window.parent.postMessage({ type: 't2c:click', route: routeId, ...datum }, '*');
  };

  return (
    <div ref={rootRef} className="embed-root">
      {error ? (
        <div className="embed-status embed-error">{error}</div>
      ) : spec ? (
        <EChartView
          option={spec.option}
          numberFormat={spec.applied_style?.number_format}
          height="100%"
          onDatumClick={handleClick}
        />
      ) : (
        <div className="embed-status">{status}</div>
      )}
    </div>
  );
}
