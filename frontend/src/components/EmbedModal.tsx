import { useMemo, useState } from 'react';
import { Check, Copy, KeyRound, ShieldCheck, X } from 'lucide-react';
import { mintEmbedToken } from '../api/client';
import type { RouteSummary } from '../api/types';

interface EmbedModalProps {
  routes: RouteSummary[];
  initialRouteId?: string;
  onClose: () => void;
}

type CodeTab = 'iframe' | 'postmessage' | 'node' | 'python' | 'curl';

export function EmbedModal({ routes, initialRouteId, onClose }: EmbedModalProps) {
  const defaultRoute =
    routes.find((r) => r.id === initialRouteId) ??
    routes.find((r) => r.auth_mode === 'embed-jwt') ??
    routes[0];

  const [selectedRouteId, setSelectedRouteId] = useState(defaultRoute?.id ?? 'kpi-sla');
  const [embedKind, setEmbedKind] = useState<'interactive' | 'svg'>('interactive');
  const [adminKey, setAdminKey] = useState('dev-insecure-admin-key-change-in-production');
  const [tenantId, setTenantId] = useState('acme-corp');
  const [allowedOrigin, setAllowedOrigin] = useState(window.location.origin);
  const [ttlSeconds, setTtlSeconds] = useState(600);
  const [mintedToken, setMintedToken] = useState<string>('');
  const [mintError, setMintError] = useState<string | null>(null);
  const [mintLoading, setMintLoading] = useState(false);
  const [codeTab, setCodeTab] = useState<CodeTab>('iframe');
  const [copied, setCopied] = useState(false);

  const selectedRoute = routes.find((r) => r.id === selectedRouteId);
  const requiresAuth = selectedRoute ? selectedRoute.auth_mode !== 'public' : false;

  const baseUrl = embedKind === 'interactive' ? window.location.origin : 'http://127.0.0.1:8080';
  const iframeSrc = useMemo(() => {
    const path = `${baseUrl}/embed/${encodeURIComponent(selectedRouteId)}`;
    return mintedToken ? `${path}#token=${encodeURIComponent(mintedToken)}` : path;
  }, [baseUrl, selectedRouteId, mintedToken]);

  const handleMintToken = async () => {
    setMintError(null);
    setMintLoading(true);
    try {
      const res = await mintEmbedToken(adminKey, {
        sub: 'studio-preview',
        route: selectedRouteId,
        locked_params: tenantId.trim() ? { tenant_id: tenantId.trim() } : {},
        allowed_origins: allowedOrigin.trim() ? [allowedOrigin.trim()] : ['*'],
        ttl_seconds: ttlSeconds,
      });
      setMintedToken(res.token);
    } catch (err) {
      setMintError(err instanceof Error ? err.message : 'Erro ao gerar token JWT');
    } finally {
      setMintLoading(false);
    }
  };

  const snippet = useMemo(() => {
    const tokenPlaceholder = mintedToken ? mintedToken : 'SEU_JWT_EFEMERO';
    switch (codeTab) {
      case 'iframe':
        return `<iframe\n  src="${baseUrl}/embed/${selectedRouteId}${requiresAuth ? `#token=${tokenPlaceholder}` : ''}"\n  width="100%"\n  height="420"\n  style="border: 0; border-radius: 12px;"\n  referrerpolicy="no-referrer"\n  loading="lazy"\n></iframe>`;
      case 'postmessage':
        return `<iframe id="t2c-frame" src="${baseUrl}/embed/${selectedRouteId}" width="100%" height="420" style="border:0" referrerpolicy="no-referrer"></iframe>\n<script>\n  const frame = document.getElementById('t2c-frame');\n  window.addEventListener('message', (ev) => {\n    if (ev.data?.type === 't2c:ready') {\n      frame.contentWindow.postMessage(\n        { type: 't2c:auth', token: '${tokenPlaceholder}' },\n        '${baseUrl}'\n      );\n    }\n    if (ev.data?.type === 't2c:resize') {\n      frame.style.height = ev.data.height + 'px';\n    }\n    if (ev.data?.type === 't2c:click') {\n      console.log('Datum clicado:', ev.data);\n    }\n  });\n</script>`;
      case 'node':
        return `// Node.js — Gerar token efêmero no seu backend (nunca no browser)\nconst res = await fetch('http://127.0.0.1:8080/api/embed/token', {\n  method: 'POST',\n  headers: {\n    'Content-Type': 'application/json',\n    'X-API-Key': process.env.T2C_ADMIN_API_KEY,\n  },\n  body: JSON.stringify({\n    sub: 'user_42',\n    route: '${selectedRouteId}',\n    locked_params: { tenant_id: '${tenantId || 'acme-corp'}' },\n    allowed_origins: ['${allowedOrigin}'],\n    ttl_seconds: ${ttlSeconds},\n  }),\n});\nconst { token } = await res.json();`;
      case 'python':
        return `# Python — Gerar token efêmero no seu backend\nimport os, requests\n\nresp = requests.post(\n    "http://127.0.0.1:8080/api/embed/token",\n    headers={"X-API-Key": os.environ["T2C_ADMIN_API_KEY"]},\n    json={\n        "sub": "user_42",\n        "route": "${selectedRouteId}",\n        "locked_params": {"tenant_id": "${tenantId || 'acme-corp'}"},\n        "allowed_origins": ["${allowedOrigin}"],\n        "ttl_seconds": ${ttlSeconds},\n    },\n)\ntoken = resp.json()["token"]`;
      case 'curl':
        return `curl -X POST http://127.0.0.1:8080/api/embed/token \\\n  -H "Content-Type: application/json" \\\n  -H "X-API-Key: $T2C_ADMIN_API_KEY" \\\n  -d '{"route":"${selectedRouteId}","locked_params":{"tenant_id":"${tenantId || 'acme-corp'}"},"allowed_origins":["${allowedOrigin}"],"ttl_seconds":${ttlSeconds}}'`;
    }
  }, [codeTab, baseUrl, selectedRouteId, requiresAuth, mintedToken, tenantId, allowedOrigin, ttlSeconds]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <ShieldCheck size={20} className="accent-icon" />
            <div>
              <h2>Laboratório de Embed &amp; Autenticação Iframe</h2>
              <p className="muted">
                Token HS256 com <code>locked_params</code>, <code>CSP: frame-ancestors</code> e{' '}
                <code>Referrer-Policy: no-referrer</code>
              </p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="embed-controls">
            <label className="field">
              <span>Rota</span>
              <select
                value={selectedRouteId}
                onChange={(e) => {
                  setSelectedRouteId(e.target.value);
                  setMintedToken('');
                  setMintError(null);
                }}
              >
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} ({r.auth_mode} — {r.default_chart})
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Modo do Iframe</span>
              <select
                value={embedKind}
                onChange={(e) => setEmbedKind(e.target.value as 'interactive' | 'svg')}
              >
                <option value="interactive">Interativo (React + Apache ECharts)</option>
                <option value="svg">SVG Leve (Rust direto :8080)</option>
              </select>
            </label>

            {requiresAuth && (
              <>
                <label className="field">
                  <span>locked_params.tenant_id</span>
                  <input value={tenantId} onChange={(e) => setTenantId(e.target.value)} />
                </label>
                <label className="field">
                  <span>Origem permitida</span>
                  <input
                    value={allowedOrigin}
                    onChange={(e) => setAllowedOrigin(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>TTL (segundos)</span>
                  <input
                    type="number"
                    min={30}
                    max={86400}
                    value={ttlSeconds}
                    onChange={(e) => setTtlSeconds(Number(e.target.value) || 600)}
                  />
                </label>
                <label className="field field-wide">
                  <span>Admin API Key (apenas para teste local no Studio)</span>
                  <input
                    type="password"
                    value={adminKey}
                    onChange={(e) => setAdminKey(e.target.value)}
                  />
                </label>
                <div className="mint-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleMintToken}
                    disabled={mintLoading}
                  >
                    <KeyRound size={14} />
                    {mintLoading ? 'Assinando...' : 'Gerar Token JWT'}
                  </button>
                  {mintedToken && (
                    <span className="badge badge-ok">JWT HS256 gerado!</span>
                  )}
                  {mintError && <span className="badge badge-err">{mintError}</span>}
                </div>
              </>
            )}
          </div>

          <div className="embed-preview-box">
            <div className="embed-preview-label">
              <span>Preview ao vivo do &lt;iframe&gt;</span>
              <code className="code-chip">{embedKind === 'interactive' ? 'ECharts Interativo' : 'SVG Rust'}</code>
            </div>
            {requiresAuth && !mintedToken ? (
              <div className="empty-card">
                Esta rota exige autenticação (<code>{selectedRoute?.auth_mode}</code>). Clique em{' '}
                <strong>Gerar Token JWT</strong> acima para testar o iframe autenticado.
              </div>
            ) : (
              <iframe
                key={iframeSrc}
                src={iframeSrc}
                title="Text2Chart Live Embed Preview"
                className="embed-live-frame"
                referrerPolicy="no-referrer"
              />
            )}
          </div>

          <div className="snippet-box">
            <div className="snippet-tabs">
              {(['iframe', 'postmessage', 'node', 'python', 'curl'] as CodeTab[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={`tab-btn ${codeTab === tab ? 'tab-btn-active' : ''}`}
                  onClick={() => setCodeTab(tab)}
                >
                  {tab === 'iframe'
                    ? 'HTML <iframe>'
                    : tab === 'postmessage'
                      ? 'postMessage JS'
                      : tab === 'node'
                        ? 'Node.js'
                        : tab === 'python'
                          ? 'Python'
                          : 'cURL'}
                </button>
              ))}
              <button type="button" className="btn btn-secondary btn-sm copy-btn" onClick={handleCopy}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copiado!' : 'Copiar'}
              </button>
            </div>
            <pre className="code-block">{snippet}</pre>
          </div>
        </div>
      </div>
    </div>
  );
}
