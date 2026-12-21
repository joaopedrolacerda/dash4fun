# AGENTS.md — Text2Chart

> Guia definitivo para agentes e desenvolvedores trabalhando no repositório **Text2Chart**.
> Mantém arquitetura, contratos plugáveis, invariantes de segurança, convenções de toolchain e roadmap atualizados em um único lugar.

---

## 1. Visão Geral & Princípios Inegociáveis

**Text2Chart** é um motor universal e **100% determinístico (sem IA)** de geração de gráficos a partir de texto, dados tabulares ou conectores externos.

1. **Zero IA / 100% Determinístico:** toda extração, normalização, agregação, downsampling e inferência é baseada em regras explícitas (lexer, parsers em cascata, pontuação determinística). O mesmo input **sempre** gera o mesmo `ChartSpec`.
2. **Backend 100% Rust para Dados Massivos:** processamento eficiente de memória, downsampling LTTB (`1M → 1.5k pontos` em ~1,6 ms), cache concorrente (`moka`) e renderização SVG/PNG nativa sem navegador headless (`resvg`).
3. **Frontend TypeScript + React + Vite + Apache ECharts (Fase 3):** consome o `ChartSpec.option` produzido pelo Rust e oferece o Studio interativo + rota `/embed/:route` leve para `<iframe>`.
4. **Zig apenas para cross-compile (opcional):** código do backend é **100% Rust** (sem FFI Zig/`unsafe`). Em produção, pode-se usar `cargo-zigbuild` (`zig cc`) apenas como linker/cross-compiler para gerar binários Linux (`x86_64` / `ARM64` para Cloud Run/GKE) a partir do Windows.
5. **Base Totalmente Plugável:** 6 traits `Send + Sync` em `chart-core::traits`. Novas fontes, parsers, gráficos, temas, estratégias de auth e renderizadores devem ser adicionados via plugin, sem quebrar o núcleo.
6. **Alta Variedade de Gráficos:** **5 Data Shapes canônicos** destravam **35 tipos de gráficos** sem multiplicar parsers.

---

## 1.1 Spec-Driven Development (SDD) — Fluxo Obrigatório

Antes de implementar qualquer feature ou mudança estrutural a partir da `v1.0`, siga [docs/SDD.md](docs/SDD.md):

1. **Consulte os PRDs:** [docs/prd/README.md](docs/prd/README.md) (ex: `PRD-0002` para conectores HTTP/GCP/MCP, `PRD-0003` para hardening/JWKS/bundle/deploy).
2. **Consulte os ADRs:** [docs/adr/README.md](docs/adr/README.md) (`ADR-0001` a `ADR-0006`) — não contradiga um ADR `Accepted` sem criar um novo `ADR-YYYY` marcando o antigo como `Superseded by ADR-YYYY`.
3. **Implemente contra os Critérios de Aceitação (`CA-XX`)** do PRD aprovado.
4. **Atualize o status do PRD** (`Implemented`), os índices e este `AGENTS.md` ao concluir.

---

## 2. Ambiente & Toolchain (Importante no Windows)

- **Shell no Windows:** PowerShell 5.1 — **não** use `&&` ou `||`; use `;` e verifique `$LASTEXITCODE`.
- **Toolchain Rust neste host Windows:** a toolchain default (`stable-x86_64-pc-windows-gnullvm`) está sem `x86_64-w64-mingw32-clang` no `PATH`, mas o **Visual Studio BuildTools 2022 (`msvc`)** está instalado e funcional.
  - Sempre execute no Windows com:
    ```powershell
    Set-Location C:\Users\deusn\.gemini\antigravity\scratch\text2chart\backend
    cargo +stable-x86_64-pc-windows-msvc test --workspace
    ```
  - Em Linux/macOS/CI, `cargo test --workspace` funciona diretamente.
- **Dependências C:** evitamos propositalmente crates que exijam OpenSSL/NASM/libclang (ex: JWT HS256 usa `hmac` + `sha2` + `base64` em Rust puro).
- **Axum 0.8:** **sempre** use sintaxe de parâmetro `{route_id}` (ex: `"/embed/{route_id}"`, `"/api/routes/{route_id}"`). Nunca use `:route_id` (causa panic no Axum 0.8).

---

## 3. Mapa Completo do Monorepo & Crates

```text
text2chart/
├── AGENTS.md                    # Este arquivo (contexto vivo para agentes e devs)
├── README.md                    # Resumo rápido e comandos principais
├── docs/
│   ├── ARCHITECTURE.md          # Blueprint técnico completo (Fases 1–4)
│   ├── SDD.md                   # Playbook de Spec-Driven Development (fluxo PRD -> ADR -> Código)
│   ├── adr/                     # ADRs imutáveis (README, 0000-template, ADR-0001..ADR-0006)
│   └── prd/                     # PRDs testáveis (README, 0000-template, PRD-0001..PRD-0003)
├── backend/                     # Cargo Workspace (Rust, edition 2021)
│   ├── Cargo.toml
│   ├── config/
│   │   └── routes.yaml          # Rotas declarativas configuráveis (source, chart, auth, cache)
│   └── crates/
│       ├── chart-core/          # [Fase 1] 5 Data Shapes, Lexer PT/EN, 7 Parsers, LTTB, Agregações, Inferência, 6 Traits
│       ├── chart-plugins/       # [Fase 1] 35 ChartPlugins (Apache ECharts option) + 5 ThemePlugins
│       ├── chart-cli/           # [Fase 1] CLI (types, demo, parse, bench-lttb)
│       ├── chart-auth/          # [Fase 2] JWT HS256 puro Rust, locked_params, ApiKey, OriginAllowlist, CSP/Referrer helpers
│       ├── chart-render/        # [Fase 2] NativeSvgRenderer (SVG p/ todos os 35 tipos + PNG via resvg)
│       ├── chart-api/           # [Fase 2] Servidor Axum 0.8, routes.yaml, cache moka, /api/embed/token, /embed/{route_id}
│       ├── chart-sources/       # [Planejado - Fase 4] HTTP/REST, GCP (BigQuery/Firestore/Cloud SQL/GCS), MCP Client
│       └── chart-mcp/           # [Planejado - Fase 4] MCP Server opcional
└── frontend/                    # [Fase 3] TypeScript + React 19 + Vite 6 + Apache ECharts 5
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts           # Proxy /api, /charts, /health -> :8080 (preserva /embed/:route no Vite)
    ├── index.html
    └── src/
        ├── main.tsx             # Roteamento por pathname (/embed/:route -> EmbedPage, resto -> StudioPage)
        ├── index.css            # Tema Dark Studio + layout responsivo
        ├── api/
        │   ├── types.ts         # Contratos TypeScript espelhando chart-core e chart-api
        │   └── client.ts        # Cliente HTTP (parse, render SVG/PNG, routes, embed token)
        ├── components/
        │   ├── SampleTemplates.ts
        │   ├── EChartView.tsx
        │   ├── ChartGallery.tsx
        │   ├── DiagnosticsPanel.tsx
        │   ├── RoutesPanel.tsx
        │   └── EmbedModal.tsx   # Lab de JWT Embed + preview iframe + snippets HTML/JS/Node/Python/cURL
        └── pages/
            ├── StudioPage.tsx   # Editor ao vivo + ECharts + export SVG/PNG/JSON + Rotas + Catálogo 34
            └── EmbedPage.tsx    # Iframe interativo zero-chrome (#token= + postMessage handshake)
```

---

## 4. Os 6 Traits Plugáveis (`chart-core::traits`)

Todos os plugins implementam traits `Send + Sync`:

| Trait | Arquivo | Propósito |
| :--- | :--- | :--- |
| `ParserPlugin` | `chart-core::traits` | Converte texto (`&ParseContext`) em `Option<ParsedInput>` com prioridade numérica (menor executa primeiro). |
| `ChartPlugin` | `chart-core::traits` | Verifica compatibilidade (`can_render`) e gera `echarts option` JSON (`build_option`). |
| `ThemePlugin` | `chart-core::traits` | Expõe `ThemeTokens` (background, text, grid, axis, tooltip, palette, font_family). |
| `DataSourcePlugin` | `chart-core::traits` | Conector assíncrono (`#[async_trait]`) para fontes externas (Texto, GCP, HTTP, MCP). |
| `AuthPlugin` | `chart-core::traits` | Verifica requisições HTTP/iframe e devolve `AuthContext` (`locked_params`, `allowed_frame_ancestors`, `permissions`). |
| `ImageRendererPlugin` | `chart-core::traits` | Converte `&ChartSpec` em bytes (`svg`, `png`, etc.). |

### Como estender cada camada
- **Novo `ParserPlugin`:** implemente `ParserPlugin`, escolha uma `priority()` adequada (1–70) e registre via `engine.use_parser(MeuParser)`.
- **Novo `ChartPlugin`:** implemente `ChartPlugin`, mapeando para um dos 5 Data Shapes, e registre via `engine.use_chart(MeuGrafico)`. (Para torná-lo built-in, adicione no módulo correspondente em `crates/chart-plugins/src/charts/` e adicione suporte visual em `crates/chart-render/src/svg.rs`.)
- **Novo `ThemePlugin`:** adicione em `crates/chart-plugins/src/themes.rs` ou registre via `engine.use_theme(MeuTema)`.
- **Novo `AuthPlugin`:** implemente `chart_core::AuthPlugin` em `crates/chart-auth/src/providers.rs` e conecte no builder de auth em `crates/chart-api/src/handlers.rs`.
- **Novo `ImageRendererPlugin`:** implemente `ImageRendererPlugin` e registre no `RendererRegistry` em `crates/chart-render`.
- **Nova rota configurável:** adicione uma entrada em `backend/config/routes.yaml` definindo `id`, `path`, `method`, `source`, `transform`, `chart` e `auth`.

---

## 5. Os 5 Data Shapes Canônicos, 34 Gráficos & 4 Temas

### Data Shapes (`chart-core::shapes::CanonicalData`)
1. `Series` (`SeriesData`): `labels`, `series[]`, `unit?`, `x_axis_kind` (`Category | Temporal | Numeric`).
2. `Matrix` (`MatrixData`):
   - `Points` `(x, y, size?, label?, group?)`
   - `Grid` `(x_labels, y_labels, cells[(xi, yi, v)])`
   - `Calendar` `(year?, entries[(YYYY-MM-DD, v)])`
   - `Ohlc` `(entries[{ label, open, close, low, high }])`
   - `Boxplot` `(entries[{ label, min, q1, median, q3, max }])`
3. `Flow` (`FlowData`): `nodes[]`, `links[{ source, target, value }]`, `unit?`.
4. `Hierarchy` (`HierarchyData`): `roots[{ name, value?, children[] }]`, `unit?`.
5. `Metric` (`MetricData`): `items[{ label, value, min, max, target?, unit? }]`.

### Os 35 Chart IDs (`chart-plugins`)
- **Séries (13):** `bar`, `bar-horizontal`, `bar-stacked`, `bar-stacked-100`, `lollipop`, `waterfall`, `line`, `spline`, `step-line`, `area`, `area-stacked`, `combo`, `pareto`.
- **Proporção (6):** `pie`, `donut`, `semi-donut`, `rose`, `funnel`, `radar`.
- **Distribuição (7):** `histogram`, `boxplot`, `scatter`, `bubble`, `heatmap`, `calendar-heatmap`, `candlestick`.
- **Fluxo (2):** `sankey`, `graph`.
- **Hierarquia (3):** `treemap`, `sunburst`, `tree`.
- **Indicador (4):** `big-number`, `gauge`, `progress-ring`, `bullet`.

### Os 4 Temas
`default`, `corporate`, `dark`, `minimal-print`.

---

## 6. Invariantes de Segurança (API, Rotas & Iframe Embed)

**Nunca viole estas regras ao alterar `chart-auth`, `chart-api` ou futuros conectores `chart-sources`:**

1. **Zero segredos em `routes.yaml`:** credenciais (JWT secret, API key admin, Service Account GCP, tokens HTTP/MCP) sempre vêm de variáveis de ambiente (`T2C_EMBED_JWT_SECRET`, `T2C_ADMIN_API_KEY`, etc.) ou Secret Manager.
   - Fallback de segredo de desenvolvimento **só** é permitido quando `embed.allow_dev_secret: true` (e sempre emite `tracing::warn!`).
2. **`locked_params` sempre vencem:** em qualquer rota autenticada, parâmetros travados vindos do JWT assinado (`auth_ctx.locked_params`) **sempre sobrescrevem** parâmetros enviados em query string ou body pelo cliente. Isso garante isolamento multi-tenant.
3. **Queries parametrizadas obrigatórias:** em conectores SQL/BigQuery (Fase 4), **nunca** interpole parâmetros do usuário em strings SQL. Use sempre bind parameters (`@param` / `$1`).
4. **Proteção de Iframe (`CSP` + `Referrer-Policy`):**
   - Toda resposta de `/embed/{route_id}` e `/api/routes/{route_id}` / rotas configuradas define:
     - `Content-Security-Policy: frame-ancestors <origens_permitidas>` (ou `'none'` se nenhuma origem for permitida).
     - `Referrer-Policy: no-referrer`.
5. **Token fora de logs / `Referer`:** a página `/embed/{route_id}` aceita:
   - **Hash fragment:** `/embed/kpi-sla#token=<jwt>` (nunca é enviado ao servidor HTTP nem no header `Referer`).
   - **Handshake `postMessage`:** iframe emite `{ type: "t2c:ready", route }` e recebe `{ type: "t2c:auth", token }` da página pai; depois busca `/api/routes/{route_id}?format=svg` enviando `Authorization: Bearer <token>`.
6. **Comparação em tempo constante:** validação de HMAC JWT (`Mac::verify_slice`) e chaves de API (`constant_time_eq`) sempre em tempo constante.

---

## 7. Referência de Endpoints HTTP (`chart-api`, Fase 2)

| Método | Rota | Auth | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Pública | Status do servidor e contagem de rotas carregadas. |
| `GET` | `/api/types` | Pública | Catálogo dos 35 gráficos, 5 temas e 8 parsers registrados. |
| `GET` | `/api/routes` | Pública | Lista de rotas configuradas (sem expor segredos nem queries sensíveis). |
| `POST` | `/api/parse` | Pública | Recebe `text/plain` ou JSON `{ text, chart_type?, theme?, title?, unit?, max_points?, top_n?, sort_order? }` e retorna `ChartSpec` JSON. |
| `POST` | `/api/parse-dashboard` | Pública | Divide blocos separados por `---` e retorna `{ count, widgets: ChartSpec[] }`. |
| `POST` | `/api/render` | Pública | Idem `/api/parse`, com `?format=json\|svg\|png&width=800&height=450&chart=...&theme=...`. |
| `POST` | `/api/embed/token` | `X-API-Key` (admin) | Emite JWT HS256 efêmero com `route`, `locked_params`, `allowed_origins`, `permissions` e `ttl_seconds`. |
| `GET` | `/embed/{route_id}` | Pública (frame protegido por CSP) | Página HTML leve para `<iframe>` com suporte a `#token=...`, `postMessage` e `ResizeObserver`. |
| `GET`/`POST` | `/api/routes/{route_id}` e `route.path` | Conforme `route.auth` | Executa a rota configurada com cache `moka` (`X-Cache: HIT\|MISS`), `locked_params` e CSP dinâmico. |

### Variáveis de Ambiente (`chart-api`)
- `T2C_CONFIG_PATH` — caminho do `routes.yaml` (default: `config/routes.yaml`).
- `T2C_EMBED_JWT_SECRET` — segredo HMAC-SHA256 para assinar/validar Embed JWTs.
- `T2C_ADMIN_API_KEY` — chave exigida em `X-API-Key` no endpoint `POST /api/embed/token`.
- `RUST_LOG` — nível de log (ex: `info,chart_api=debug`).

---

## 8. Checklist de Verificação & Status das Fases

### Verificação antes de concluir alterações
```powershell
Set-Location C:\Users\deusn\.gemini\antigravity\scratch\text2chart\backend
cargo +stable-x86_64-pc-windows-msvc test --workspace
cargo +stable-x86_64-pc-windows-msvc run -q -p chart-cli -- types
cargo +stable-x86_64-pc-windows-msvc run -q -p chart-cli -- demo
cargo +stable-x86_64-pc-windows-msvc run -q --release -p chart-cli -- bench-lttb
```

### Frontend (`frontend/`)
```powershell
Set-Location C:\Users\deusn\.gemini\antigravity\scratch\text2chart\frontend
npm install
npm run typecheck
npm run build
npm run dev   # http://localhost:5173 (proxy /api, /charts, /health -> :8080)
```
> **Dois modos de Iframe Embed:**
> - **Interativo (React + Apache ECharts):** `http://localhost:5173/embed/{route_id}` (não é proxiado pelo Vite; busca `/api/routes/{route_id}?format=json` com Bearer token).
> - **SVG Leve (Rust direto):** `http://127.0.0.1:8080/embed/{route_id}` (retornado por `chart-api` com `CSP: frame-ancestors` dinâmico e `Referrer-Policy: no-referrer`).

### Roadmap
- **Fase 1 (Concluída):** `chart-core` + `chart-plugins` (35 gráficos, 4 temas) + `chart-cli`.
- **Fase 2 (Concluída):** `chart-auth` + `chart-render` (SVG + PNG via `resvg`) + `chart-api` (`axum 0.8`, `routes.yaml`, cache `moka`, JWT Embed, `/embed/{route_id}`) + `AGENTS.md`.
- **Fase 3 (Concluída):** Frontend `TypeScript + React + Vite + Apache ECharts` (Studio + Rotas + Catálogo 34 + EmbedModal + `/embed/:route`).
- **v1.1 (Concluída — `PRD-0004`):** Motor de Texto v2 (`ranking`, `ordenado`, `top N`, `tema escuro`, pares inline/espaço, KPI natural, `POST /api/parse-dashboard`), `StyleOverride` (diretivas `@colors`/`@bg`/`@text`/`@grid`/`@font` + aba **`Cores`**), `KpiSummaryBar`, `QuickValueEditor`, `JsonPreviewPanel` e `DashBuilderView` (`localStorage`).
- **v1.2 (Concluída — `PRD-0005`):** `GuidedChatWizard` (chat guiado 100% determinístico com árvore de decisões), coluna **`Campo no JSON`** na aba `Valores` sincronizada com `json_field` no `JSON`, e separação limpa **`Rotas`** (configura bases/rotas via `CustomRoutesStore` + `routes.yaml`) vs **`Dash Plug & Play`** (apenas seleciona a rota, texto rápido ou chat guiado).
- **v1.3 (Concluída — `PRD-0006`):** `TransformPipeline` (`SUM`, `COUNT`, `AVG`, `MEDIAN`, `MIN`, `MAX`, `FIRST`, `LAST`, filtros, nulos, `% do total`, acumulado, média móvel, variação `%`, escala, arredondamento e séries derivadas `A ± B`), `FrequencyParser` (8º parser — contagem automática de listas sem números), diretivas `@agg`/`@filter`/`@pct`/`@cumsum`/`@avg`, `transform.steps` em `routes.yaml` e aba **`Tratar`** no Studio e Dash Plug & Play.
- **v1.4 (Concluída — `PRD-0007`):** Fluxo UX em 3 passos numerados (`1. Dados` → `2. Tratar` → `3. Visual`) no Studio e nos cards do Dashboard, navegação superior simplificada (`Criar Gráfico`, `Dashboard`, `Fontes & Rotas`, `Galeria`), `JsonPreviewPanel` estritamente somente leitura em toda a aplicação e bloqueio de edição de dados/JSON em cards vinculados a rotas/APIs (transformações e estilo aplicados de forma efêmera sem mutar a fonte).
- **v1.5 (Concluída — `PRD-0008`):** Estilização avançada **Visual Pro** (`StyleOverride` v2 + `chart-core::style::apply_style_to_option`): subtítulo/alinhamento/tamanhos, rótulos de dados, legenda, formatação numérica (`Intl.NumberFormat` BR/USD/EUR/%/compacto/decimal em clone imutável no `EChartView`), gradiente linear automático, cantos/largura de barras, linhas/área/pizza/rosca, sombra/glow, grade, animação, linha de meta/média/máx-mín, destaque por item + esmaecer demais, novas diretivas (`@subtitle`, `@labels`, `@legend`, `@radius`, `@gradient`, `@shadow`, `@grid_style`, `@ref`/`@meta`, `@mark_avg`, `@mark_minmax`, `@format`, `@pointer`), suporte a `chart.style` em `routes.yaml` e `StyleEditorPanel` com 4 sub-abas + 5 presets completos + presets customizados em `localStorage` (`t2c_style_presets_v1`).
- **Fase 4 (Próxima — `PRD-0002`):** `chart-sources` (HTTP/REST, GCP BigQuery/Firestore/Cloud SQL/GCS, MCP Client) + `chart-mcp` Server opcional.

A aba Dashboards abre a lista completa. A galeria de modelos fica na própria lista (PRD-0014).

O assistente mantém ajustes da última prévia na conversa. Teste com node --test frontend/src/components/__tests__/NlDashParser.test.ts.

A criação assistida usa auto_compatible e a prévia de séries já tratadas (PRD-0014). Mantenha a validação estrita para requisições sem essa opção.

A inspeção do MongoDB lista campos da amostra inteira. Os exemplos do seletor ficam em memória e não devem ser gravados no catálogo semântico.

Ver itens usa expandMongoLists para visualizar listas do MongoDB antes de aplicar a expansão. Testes em MongoLists.test.ts.

O layout de cards usa DashboardLayout.ts e 12 divisões na grade. A largura opcional columns preserva compatibilidade com span. Mantenha o cálculo de linhas sincronizado com o breakpoint de 980 px da grade.

Em Criar por texto, use parseSelectedSource com a escolha explícita do usuário. Não salve prévias sintéticas como cards do assistente.

Para totais no chat MongoDB, preserve os filtros da fonte e diferencie listas de métricas numéricas. Testes em NlDashParser.test.ts.

A busca aproximada de totais usa totalCandidates. Preserve a prioridade dos nomes exatos e a escolha explícita em caso de ambiguidade.

MongoCatalogPanel cadastra somente a referência de conexão e o banco em MongoDatabaseStore. O chat exige a escolha da coleção e mantém os campos em memória. Cada gráfico conserva sua consulta. Testes em MongoDatabaseStore.test.ts.

No chat, collectionTotalHint só sugere o assunto. Não presuma que um documento ou item de uma lista representa a entidade pedida.

Os cards carregam independentemente. Preserve a deduplicação por card, o cancelamento de consultas MongoDB e os limites de tempo. Testes em MongoQuery.test.ts.

Pedidos como "bids por clientName" usam groupedRequest. Assunto que não é campo vira pergunta (documentos ou itens de lista), nunca suposição. "Contar por X" sem assunto segue o parser genérico. Testes em NlDashParser.test.ts.

Filtros no chat MongoDB: extractMongoFilters lê "onde campo = valor", "por campo valor" e períodos (mês, ano, últimos N dias, este mês, entre datas) em campos de data. Eles entram depois do filtro da fonte. Períodos relativos usam $$NOW. Valor sem campo ("bids da randon") vira pergunta via withFilterValue. Testes em NlDashParser.test.ts.
O filtro do card (filterJson) vale também no modo aggregate, como $match antes do pipeline, e aparece no editor. Filtros do chat vão para o filterJson do card, não para o pipeline. Eles ficam salvos por coleção (loadCollectionFilters/saveCollectionFilters em MongoDatabaseStore) e valem nos próximos pedidos até serem removidos; um filtro novo no mesmo campo substitui o salvo.
O chat tem "Filtrar por campo": campos de data mostram períodos prontos ("<campo> nos últimos 7 dias") e campos de texto mostram os valores da amostra (MongoField.values, até 12, mais frequentes primeiro, sem campos sensíveis). Esses valores ficam em memória e não vão para o catálogo.
Valores de filtro no chat vêm de POST /api/sources/mongodb/values: campo com índice devolve todos os valores lidos do índice (até 50); sem índice, um $sample de 300 documentos da coleção inteira. Um valor solto no texto ("bids da kinross") que aparece em um único campo conhecido vira filtro sem pergunta; se aparece em mais de um campo ou em nenhum, o chat pergunta.
