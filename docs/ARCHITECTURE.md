# Text2Chart — Blueprint de Arquitetura

> **Motor universal e determinístico de geração de gráficos (100% sem IA)**, com backend em **Rust** otimizado para grandes volumes de dados, frontend em **TypeScript + React + Vite + Apache ECharts**, sistema totalmente **plugável** (fontes, parsers, gráficos, temas, auth e renderizadores), **rotas configuráveis** (Texto, GCP, HTTP API, MCP) e **embed autenticado via `<iframe>`**.

---

## 1. Visão Geral & Princípios

| Princípio | Decisão Técnica | Benefício |
| :--- | :--- | :--- |
| **Zero IA / Determinístico** | Compilador léxico + parsers em cascata + motor de inferência por pontuação | Resposta em milissegundos, custo zero de API, 100% reproduzível e auditável |
| **Backend em Rust** | Cargo Workspace (`chart-core`, `chart-plugins`, `chart-sources`, `chart-auth`, `chart-render`, `chart-api`) | Alta vazão para milhões de linhas, zero pausas de GC, segurança de memória e baixo uso de RAM |
| **Frontend React + Vite** | TypeScript + React + Vite + Apache ECharts (Canvas/SVG/WebGL) | Preview ao vivo no Studio e `/embed/:route` leve para `<iframe>` |
| **Build / Cross-Compile com Zig** | Código **100% Rust**; uso opcional de `cargo-zigbuild` (`zig cc`) apenas como linker/cross-compiler | Gera binários Linux (`x86_64` / `ARM64` para Cloud Run/GKE) direto do Windows sem FFI `unsafe` |
| **Base Plugável** | 6 traits `Send + Sync` no `chart-core` | Novos parsers, gráficos, fontes de dados, temas e provedores de auth entram sem alterar o núcleo |
| **Alta Variedade de Gráficos** | **5 Data Shapes canônicos** destravando **34 tipos de gráficos** | Um parser alimenta dezenas de visualizações compatíveis automaticamente |

---

## 2. Diagrama de Arquitetura

```mermaid
flowchart LR
    subgraph Sources["1. Fontes Plugáveis (DataSourcePlugin)"]
        S1["Texto / DSL / CSV / Prose"]
        S2["GCP (BigQuery, Firestore, Cloud SQL, GCS)"]
        S3["API Externa (REST / GraphQL)"]
        S4["MCP Client (Tools / Resources)"]
    end

    subgraph Core["2. Motor Determinístico (Rust chart-core)"]
        N["Lexer & Normalizador (PT/EN, R$, %, mil/M, datas)"]
        P["ParserPipeline (7 Parsers) ou JSON Mapper"]
        T["Transformações (LTTB, Top-N, Binning, Quartis)"]
        I["Inferência por Pontuação (5 Data Shapes)"]
        SPEC["ChartSpec Canônico + ECharts Option"]
    end

    subgraph Auth["3. Segurança & Rotas"]
        A["AuthPlugin (JWT Embed, lockedParams, Origin/CSP, JWKS)"]
        C["Cache Concorrente (moka)"]
    end

    subgraph Outputs["4. Saídas"]
        O1["UI Studio (React + Vite)"]
        O2["Iframe Embed (/embed/:route)"]
        O3["API HTTP (SVG / PNG / JSON)"]
        O4["MCP Server (opcional)"]
    end

    S1 --> N
    S2 --> T
    S3 --> T
    S4 --> P
    N --> P --> T --> I --> SPEC
    A --> C --> SPEC
    SPEC --> O1
    SPEC --> O2
    SPEC --> O3
    SPEC --> O4
```

---

## 3. Arquitetura de Plugins (6 Traits em Rust)

Todos os contratos residem em `chart-core::traits` e são `Send + Sync` para execução concorrente no runtime `tokio`/`axum`:

```rust
/// 1. Extrai um dos 5 Data Shapes canônicos a partir de texto normalizado.
pub trait ParserPlugin: Send + Sync {
    fn id(&self) -> &str;
    fn priority(&self) -> u16; // menor executa primeiro
    fn parse(&self, ctx: &ParseContext) -> Option<ParsedInput>;
}

/// 2. Constrói a especificação visual (ECharts option) para um tipo de gráfico.
pub trait ChartPlugin: Send + Sync {
    fn id(&self) -> &str;
    fn meta(&self) -> &ChartMetadata; // nome, família, shape compatível, keywords
    fn can_render(&self, data: &CanonicalData) -> bool;
    fn build_option(&self, input: &ChartBuildInput, theme: &dyn ThemePlugin) -> Result<serde_json::Value, CoreError>;
}

/// 3. Define paleta de cores, tipografia, fundo e estilo de eixos.
pub trait ThemePlugin: Send + Sync {
    fn id(&self) -> &str;
    fn name(&self) -> &str;
    fn tokens(&self) -> &ThemeTokens;
}

/// 4. Conector de fonte externa (Texto, GCP, HTTP, MCP) — plugado nas Fases 2–4.
#[async_trait]
pub trait DataSourcePlugin: Send + Sync {
    fn source_type(&self) -> &str;
    async fn fetch(&self, req: &SourceRequest) -> Result<SourcePayload, CoreError>;
}

/// 5. Estratégia de autenticação/autorização para API e Iframe Embed — Fase 2.
#[async_trait]
pub trait AuthPlugin: Send + Sync {
    fn mode(&self) -> &str;
    async fn verify(&self, req: &AuthRequest) -> Result<AuthContext, CoreError>;
}

/// 6. Renderizador server-side de imagem estática (SVG / PNG via resvg) — Fase 2.
pub trait ImageRendererPlugin: Send + Sync {
    fn id(&self) -> &str;
    fn supports_format(&self, format: &str) -> bool;
    fn render(&self, spec: &ChartSpec, format: &str, width: u32, height: u32) -> Result<Vec<u8>, CoreError>;
}
```

---

## 4. Os 5 Data Shapes Canônicos & Catálogo de 34 Gráficos

Separar o **formato dos dados** da **representação visual** permite que poucos parsers alimentem **34 tipos de gráfico** sem duplicação:

1. **`SeriesData`** — rótulos + 1 ou mais séries numéricas (`AxisKind`: `Category`, `Temporal`, `Numeric`).
2. **`MatrixData`** — `Points` `(x, y, size?)`, `Grid` `(x, y, val)`, `Calendar` `(YYYY-MM-DD, val)`, `Ohlc`, `Boxplot`.
3. **`FlowData`** — nós + arestas direcionadas `(source -> target: value)`.
4. **`HierarchyData`** — árvore recursiva (`A > B > C: value` ou indentação).
5. **`MetricData`** — indicadores escalares com `min`, `max`, `value` e `target?`.

### Catálogo Completo (34 ChartPlugins)

| # | `id` | Nome | Família | Data Shape | Keywords de Ativação |
| ---: | :--- | :--- | :--- | :--- | :--- |
| 1 | `bar` | Barras Verticais | Séries | `Series` | `barra`, `barras`, `coluna`, `colunas`, `bar`, `column` |
| 2 | `bar-horizontal` | Barras Horizontais | Séries | `Series` | `barra horizontal`, `barras horizontais`, `ranking`, `hbar` |
| 3 | `bar-stacked` | Barras Empilhadas | Séries | `Series` | `empilhada`, `empilhadas`, `stacked`, `stacked bar` |
| 4 | `bar-stacked-100` | Barras Empilhadas 100% | Séries | `Series` | `empilhada 100%`, `100% stacked`, `proporcao empilhada` |
| 5 | `lollipop` | Lollipop (Pirulito) | Séries | `Series` | `lollipop`, `pirulito`, `haste` |
| 6 | `waterfall` | Cascata (Waterfall) | Séries | `Series` | `cascata`, `waterfall`, `ponte`, `bridge` |
| 7 | `line` | Linha | Séries | `Series` | `linha`, `linhas`, `line`, `evolucao`, `tendencia` |
| 8 | `spline` | Linha Suave (Spline) | Séries | `Series` | `spline`, `suave`, `curva`, `smooth` |
| 9 | `step-line` | Linha em Degraus | Séries | `Series` | `degrau`, `degraus`, `step`, `step-line` |
| 10 | `area` | Área | Séries | `Series` | `area`, `área`, `preenchido` |
| 11 | `area-stacked` | Área Empilhada | Séries | `Series` | `area empilhada`, `área empilhada`, `stacked area` |
| 12 | `combo` | Combinado (Barra + Linha) | Séries | `Series` | `combo`, `combinado`, `misto`, `barra e linha` |
| 13 | `pareto` | Pareto (80/20) | Séries | `Series` | `pareto`, `80/20`, `acumulado` |
| 14 | `pie` | Pizza | Proporção | `Series` | `pizza`, `pie`, `setores`, `torta` |
| 15 | `donut` | Rosca (Donut) | Proporção | `Series` | `rosca`, `donut`, `anel`, `doughnut` |
| 16 | `semi-donut` | Meia-Rosca | Proporção | `Series` | `meia rosca`, `semi-donut`, `semi donut`, `semicirculo` |
| 17 | `rose` | Rosa (Nightingale) | Proporção | `Series` | `rosa`, `rose`, `nightingale`, `polar` |
| 18 | `funnel` | Funil | Proporção | `Series` | `funil`, `funnel`, `conversao` |
| 19 | `radar` | Radar (Teia) | Proporção | `Series` | `radar`, `teia`, `aranha`, `spider` |
| 20 | `histogram` | Histograma | Distribuição | `Matrix`/`Series` | `histograma`, `histogram`, `distribuicao`, `frequencia` |
| 21 | `boxplot` | Boxplot (Quartis) | Distribuição | `Matrix(Boxplot)` | `boxplot`, `quartil`, `quartis`, `box` |
| 22 | `scatter` | Dispersão (Scatter) | Distribuição | `Matrix(Points)` | `dispersao`, `dispersão`, `scatter`, `pontos` |
| 23 | `bubble` | Bolhas (Bubble) | Distribuição | `Matrix(Points)` | `bolha`, `bolhas`, `bubble` |
| 24 | `heatmap` | Mapa de Calor (Heatmap) | Distribuição | `Matrix(Grid)` | `calor`, `heatmap`, `matriz` |
| 25 | `calendar-heatmap` | Calendário de Calor | Distribuição | `Matrix(Calendar)` | `calendario`, `calendário`, `calendar`, `contribuições` |
| 26 | `candlestick` | Candlestick (OHLC) | Distribuição | `Matrix(Ohlc)` | `candlestick`, `candle`, `ohlc`, `vela`, `velas` |
| 27 | `sankey` | Sankey (Fluxo) | Fluxo | `Flow` | `sankey`, `fluxo`, `flow` |
| 28 | `graph` | Grafo de Rede | Fluxo | `Flow` | `grafo`, `rede`, `graph`, `network` |
| 29 | `treemap` | Treemap | Hierarquia | `Hierarchy` | `treemap`, `mapa de arvore`, `blocos` |
| 30 | `sunburst` | Sunburst | Hierarquia | `Hierarchy` | `sunburst`, `explosao solar`, `aneis` |
| 31 | `tree` | Árvore (Tree) | Hierarquia | `Hierarchy` | `arvore`, `árvore`, `tree`, `organograma`, `hierarquia` |
| 32 | `gauge` | Velocímetro (Gauge) | Indicador | `Metric` | `gauge`, `velocimetro`, `velocímetro`, `medidor` |
| 33 | `progress-ring` | Anel de Progresso | Indicador | `Metric` | `progresso`, `progress`, `percentual`, `kpi` |
| 34 | `bullet` | Bullet Chart (Meta) | Indicador | `Metric` | `bullet`, `meta`, `alvo`, `target` |

---

## 5. Processamento de Grandes Volumes (Dados Massivos)

Para evitar travar o navegador ou estourar RAM no servidor quando fontes como BigQuery, Cloud SQL ou CSVs entregam centenas de milhares ou milhões de registros:

1. **Streaming & Arrow:** Leitura incremental de CSV/NDJSON e suporte futuro à *BigQuery Storage Read API* (Apache Arrow) em `chart-sources`.
2. **Downsampling LTTB (*Largest-Triangle-Three-Buckets*):**
   - Implementado em `chart-core::transform::lttb`.
   - Reduz séries de `1.000.000` de pontos para `500–2.000` pontos preservando primeiro/último ponto, picos e vales visuais em poucos milissegundos.
   - `ParseDiagnostics` registra `original_points`, `rendered_points` e `downsampled: true` para transparência total.
3. **Agregações Determinísticas (`chart-core::transform::aggregate`):**
   - **Top-N + "Outros"** para gráficos de categoria/pizza com dezenas de rótulos.
   - **Binning automático (Regra de Sturges)** para construção de histogramas.
   - **Cálculo de Quartis (min, Q1, mediana, Q3, max)** para Boxplot.
4. **Cache Concorrente (`moka` — Fase 2):**
   - Chave composta por `(route_id, canonical_locked_params, query_params, theme, chart_override)`.
   - Evita re-consultar BigQuery, APIs externas ou MCP em dashboards com múltiplos acessos simultâneos.

---

## 6. Rotas Configuráveis (`routes.yaml`)

Um único formato declarativo configura fontes, transformações, gráfico padrão, política de cache e autenticação:

```yaml
routes:
  # 1. Texto puro (sem banco externo)
  - path: "/charts/texto-livre"
    method: "POST"
    source:
      type: "text"
      parser: "auto"
    transform:
      maxPoints: 1500
      topN: 12
    chart:
      type: "auto"
      theme: "default"
      format: "json" # json | svg | png
    auth:
      mode: "public"

  # 2. GCP BigQuery com query parametrizada e Multi-Tenant via lockedParams
  - path: "/charts/vendas-regiao"
    method: "GET"
    source:
      type: "gcp-bigquery"
      connection: "bq-prod"
      query: |
        SELECT regiao, SUM(valor) AS total
        FROM `projeto.dataset.vendas`
        WHERE empresa_id = @empresa_id AND ano = @ano
        GROUP BY 1
      mapping:
        shape: "series"
        label: "regiao"
        value: "total"
    chart:
      type: "bar-horizontal"
      theme: "corporate"
      allowedTypes: ["bar-horizontal", "bar", "pie", "donut", "pareto"]
      cacheTtlSeconds: 300
    auth:
      mode: "embed-jwt"
      allowedOrigins: ["https://portal.cliente.com"]
      requiredLockedParams: ["empresa_id"]

  # 3. API HTTP externa com Bearer token vindo do ambiente
  - path: "/charts/funil-crm"
    method: "GET"
    source:
      type: "http"
      url: "https://api.exemplo.com/v1/funnel?period={{query.period}}"
      headers:
        Authorization: "Bearer {{env.CRM_TOKEN}}"
      mapping:
        shape: "flow"
        itemsPath: "stages"
        from: "source"
        to: "target"
        value: "count"
    chart:
      type: "sankey"
      theme: "dark"
      format: "svg"
      cacheTtlSeconds: 60
    auth:
      mode: "origin-allowlist"
      apiKeyEnv: "EMBED_PUBLIC_KEY"
      allowedOrigins: ["https://empresa.com.br"]

  # 4. Servidor MCP (como cliente)
  - path: "/charts/metricas-mcp"
    method: "GET"
    source:
      type: "mcp"
      server: "analytics-mcp"
      tool: "get_monthly_summary"
      args:
        team: "{{query.team}}"
      mode: "text-parser"
    chart:
      type: "area"
      theme: "default"
      format: "json"
    auth:
      mode: "jwks"
      jwksUrlEnv: "AUTH_JWKS_URL"
```

> **Segurança obrigatória:** credenciais nunca ficam em `routes.yaml` (sempre via `env` / Secret Manager) e queries SQL/BigQuery aceitam apenas parâmetros vinculados (`@param`), nunca concatenação de strings.

---

## 7. Autenticação & Embed via `<iframe>`

Como navegadores bloqueiam cookies de terceiros dentro de iframes, o `AuthPlugin` suporta **4 modos**:

| Modo | Cenário Ideal | Mecanismo |
| :--- | :--- | :--- |
| **`embed-jwt`** *(Recomendado)* | SaaS, ERPs e dados multi-tenant privados | Token JWT efêmero assinado (Ed25519/HS256) com `lockedParams`, `permissions`, `origin` e `exp` |
| **`origin-allowlist`** | Sites estáticos / CMS sem backend | Chave pública + validação estrita de `CSP: frame-ancestors` por domínio autorizado |
| **`public`** | Portais abertos | Acesso livre com rate-limit e cache |
| **`jwks`** | Integração SSO (Firebase, Auth0, Keycloak, IAP) | Validação do JWT externo via endpoint JWKS |

### Fluxo Seguro do Iframe (Zero Token em Logs / Referer)

```mermaid
sequenceDiagram
    participant App as Portal do Cliente (Página Pai)
    participant API as Text2Chart Backend (Rust)
    participant Frame as Iframe (/embed/:route)

    App->>API: POST /api/embed/token (lockedParams, origin, ttl)
    API-->>App: JWT efêmero (Ed25519 / HS256)
    App->>Frame: Carrega <iframe src=".../embed/vendas-regiao"> (Referrer-Policy: no-referrer)
    Note over Frame,API: Resposta inclui CSP: frame-ancestors https://portal.cliente.com
    Frame->>App: postMessage({ type: "t2c:ready" })
    App->>Frame: postMessage({ type: "t2c:auth", token }, exactOrigin)
    Note over Frame: Alternativa suportada: #token=... (hash fragment nunca sai no Referer/HTTP)
    Frame->>API: GET /api/routes/vendas-regiao (Authorization: Bearer <token>)
    API->>API: Valida assinatura, exp, origin e aplica lockedParams (ignora overrides da URL)
    API-->>Frame: ChartSpec + ECharts Option (com LTTB aplicado)
    Frame-->>App: postMessage({ type: "t2c:resize", height }) / postMessage({ type: "t2c:click", datum })
```

---

## 8. Estrutura do Monorepo & Roadmap em 4 Fases

```text
text2chart/
├── docs/
│   └── ARCHITECTURE.md          # Este blueprint versionado
├── backend/                     # Cargo Workspace (Rust)
│   ├── Cargo.toml
│   └── crates/
│       ├── chart-core/          # [Fase 1] Shapes, Lexer, 7 Parsers, LTTB, Agregações, Inferência, Traits
│       ├── chart-plugins/       # [Fase 1] 34 ChartPlugins (ECharts) + 4 ThemePlugins
│       ├── chart-cli/           # [Fase 1] CLI para testar parse, tipos, demo e benchmark LTTB
│       ├── chart-sources/       # [Fase 4] Texto, HTTP/REST, GCP (BigQuery/Firestore/SQL/GCS), MCP Client
│       ├── chart-auth/          # [Fase 2] JWT Embed, lockedParams, Origin/CSP, JWKS
│       ├── chart-render/        # [Fase 2] SVG/PNG server-side (resvg nativo + renderer plugável)
│       └── chart-api/           # [Fase 2] Servidor Axum + routes.yaml + MCP Server opcional
└── frontend/                    # [Fase 3] TypeScript + React + Vite + Apache ECharts
    └── src/
        ├── studio/              # Editor com highlight, galeria dos 34 gráficos e builder de rotas
        ├── embed/               # Entrypoint leve (/embed/:route) p/ Iframe + postMessage
        └── sdk/                 # Gerador de snippet <iframe> + exemplos JWT (Node, Python, Go, Rust)
```

### Roadmap

- **Fase 1 (Concluída agora):** `chart-core` (5 Data Shapes, 6 traits plugáveis, lexer PT/EN, 7 parsers, LTTB, agregações, inferência), `chart-plugins` (**34 gráficos** + 4 temas) e `chart-cli` com testes e benchmark.
- **Fase 2:** `chart-api` (`axum`), roteador dinâmico via `routes.yaml`, `chart-auth` (JWT Embed com `lockedParams` + `CSP frame-ancestors`), cache `moka` e `chart-render` (SVG/PNG via `resvg`).
- **Fase 3:** Frontend React + Vite + Apache ECharts (Studio interativo com preview ao vivo, galeria de gráficos compatíveis e `/embed/:route`).
- **Fase 4:** Conectores plugáveis `chart-sources` (HTTP/REST, GCP BigQuery/Cloud SQL/Firestore/GCS, MCP Client) + exposição opcional como MCP Server + pipeline `cargo-zigbuild` para deploy Linux.
