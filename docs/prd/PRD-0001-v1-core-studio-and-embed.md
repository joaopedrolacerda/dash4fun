# PRD-0001: Motor Determinístico v1.0, API Configurável, Studio Web & Iframe Embed

- **Status:** Implemented
- **Release Alvo:** v1.0 (Fases 1, 2 e 3)
- **Data:** 2026-12-20
- **ADRs Relacionados:** [ADR-0001](../adr/ADR-0001-deterministic-no-ai-engine.md), [ADR-0002](../adr/ADR-0002-rust-backend-react-vite-frontend.md), [ADR-0003](../adr/ADR-0003-five-canonical-data-shapes-and-plugins.md), [ADR-0004](../adr/ADR-0004-pure-rust-svg-resvg-png-rendering.md), [ADR-0005](../adr/ADR-0005-iframe-auth-hs256-jwt-locked-params-csp.md)

## 1. Contexto & Problema
Usuários e sistemas precisam transformar rapidamente texto (listas, tabelas CSV/Markdown, fluxos, hierarquias, KPIs e frases naturais simples) em gráficos variados e incorporáveis em páginas web — sem custo, latência ou imprevisibilidade de IA generativa.

## 2. Objetivos
- Entregar um motor **100% determinístico** em Rust com alta variedade visual (**34 gráficos** sobre **5 Data Shapes**).
- Suportar grandes séries via downsampling **LTTB** (`1M → 1.5k` em poucos ms).
- Expor uma **API HTTP configurável** (`routes.yaml`) com renderização `json | svg | png`, cache `moka` e **embed autenticado via `<iframe>`**.
- Fornecer um **Studio Web** em React + Vite + Apache ECharts com preview em tempo real, diagnóstico e laboratório de embed.

## 3. Não-Objetivos (Fora de Escopo da v1.0)
- Execução real dos conectores externos (`GCP BigQuery/Firestore/Cloud SQL/GCS`, `HTTP API`, `MCP`) — cobertos em [PRD-0002](./PRD-0002-v2-pluggable-data-sources-gcp-http-mcp.md).
- Autenticação federada `JWKS` (Firebase/Auth0/IAP) e code-splitting do ECharts — cobertos em [PRD-0003](./PRD-0003-v2-production-hardening-and-packaging.md).
- IA/LLM em qualquer etapa do pipeline.

## 4. Requisitos Funcionais Atendidos
- **RF-01:** Normalizador numérico PT-BR e EN (`R$`, `US$`, `%`, `mil`, `k`, `milhões`, `bi`, sinal negativo antes ou depois da moeda) e detecção temporal.
- **RF-02:** Cascata de 7 parsers plugáveis (`flow`, `hierarchy`, `matrix`, `metric`, `table`, `dsl`, `natural`).
- **RF-03:** 5 *Data Shapes* canônicos (`Series`, `Matrix[Points|Grid|Calendar|Ohlc|Boxplot]`, `Flow`, `Hierarchy`, `Metric`).
- **RF-04:** 34 `ChartPlugin`s (Apache ECharts option) + 4 `ThemePlugin`s (`default`, `corporate`, `dark`, `minimal-print`).
- **RF-05:** Transformações determinísticas: LTTB automático acima de `max_points`, Top-N + `"Outros"`, histograma (Sturges) e quartis para Boxplot.
- **RF-06:** API `axum 0.8` com `/health`, `/api/types`, `/api/routes`, `POST /api/parse`, `POST /api/render?format=json|svg|png`, `POST /api/embed/token`, `GET /embed/{route_id}` e rotas dinâmicas de `config/routes.yaml`.
- **RF-07:** Cache concorrente `moka` com header `X-Cache: HIT | MISS`.
- **RF-08:** Renderização server-side SVG puro + PNG via `resvg 0.45`.
- **RF-09:** Frontend Studio com 10 templates, editor debounced (`280ms`), seletor de gráficos compatíveis, catálogo completo (34), painel de diagnóstico/tabela, explorador de rotas, exportação SVG/PNG/JSON e `EmbedModal` com snippets (HTML `<iframe>`, `postMessage`, Node.js, Python, cURL).
- **RF-10:** Página `/embed/:routeId` interativa zero-chrome com `#token=` e handshake `postMessage` (`t2c:ready`, `t2c:auth`, `t2c:theme`, `t2c:resize`, `t2c:click`, `t2c:auth:expired`).

## 5. Requisitos Não-Funcionais & Segurança Atendidos
- **RNF-01:** Zero segredos em `routes.yaml` (sempre variáveis de ambiente; fallback dev apenas com `allow_dev_secret: true`).
- **RNF-02:** `locked_params` do JWT assinado HS256 **sempre sobrescrevem** parâmetros de query/body.
- **RNF-03:** Headers `Content-Security-Policy: frame-ancestors ...` dinâmico e `Referrer-Policy: no-referrer` em respostas de embed e rotas configuradas.
- **RNF-04:** Comparação em tempo constante para HMAC JWT e API Keys.

## 6. Critérios de Aceitação & Evidências de Verificação (v1.0)
- [x] **CA-01:** 34 gráficos e 4 temas registrados, todos gerando `series` não vazio no ECharts (`chart-plugins::engine_tests`).
- [x] **CA-02:** Normalização PT-BR/EN, todos os 7 parsers e registro de plugins customizados validados (**9/9** testes em `chart-plugins`).
- [x] **CA-03:** LTTB reduz `1.000.000 → 1.500` pontos preservando picos em **1,63 ms** (`chart-cli bench-lttb --release`).
- [x] **CA-04:** JWT HS256 rejeita expirado, rota errada, assinatura adulterada, origem inválida e ausência de `required_locked_params` (**4/4** testes em `chart-auth`).
- [x] **CA-05:** Renderização SVG e PNG gera bytes válidos (magic bytes PNG) para todos os 5 Data Shapes (**1/1** teste em `chart-render`).
- [x] **CA-06:** API valida `/health`, `/api/types`, `/api/routes`, `POST /api/parse`, `POST /api/render` (SVG/PNG), cache `MISS → HIT`, mint de JWT, precedência de `locked_params` sobre `?tenant_id=evil` e headers CSP/Referrer-Policy (**4/4** testes em `chart-api`).
- [x] **CA-07:** Frontend passa `npm run typecheck` (0 erros) e `npm run build` (`vite build` em **5.88s**).

### Comandos executados
- `cargo +stable-x86_64-pc-windows-msvc test --workspace` → **18/18 passaram**, 0 warnings.
- `npm run typecheck; npm run build` → **exit code 0**.
