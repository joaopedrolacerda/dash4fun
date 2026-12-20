# PRD-0002: Conectores Plugáveis — HTTP/REST, GCP e MCP

- **Status:** Draft
- **Release Alvo:** v2.0 (Fase 4)
- **Data:** 2026-12-20
- **ADRs Relacionados:** [ADR-0002](../adr/ADR-0002-rust-backend-react-vite-frontend.md), [ADR-0003](../adr/ADR-0003-five-canonical-data-shapes-and-plugins.md), [ADR-0005](../adr/ADR-0005-iframe-auth-hs256-jwt-locked-params-csp.md)

## 1. Contexto & Problema
Na `v1.0`, o campo `source` em `routes.yaml` já aceita declarativamente `http`, `gcp-bigquery`, `gcp-firestore`, `gcp-cloud-sql` e `mcp`, mas apenas `source.type: "text"` é executado em runtime (os demais retornam `HTTP 501`). Para conectar dashboards corporativos em tempo real mantendo o processamento massivo em Rust, precisamos implementar a crate plugável `chart-sources` e, opcionalmente, expor o motor como servidor MCP (`chart-mcp`).

## 2. Objetivos
- Implementar o trait `chart_core::DataSourcePlugin` em uma nova crate `backend/crates/chart-sources`.
- Suportar mapeamento declarativo `JSON → CanonicalData` (para os 5 *Data Shapes*) **ou** entrega de texto bruto para o `ParserPipeline`.
- Entregar primeiro `HttpDataSource` e `GcpBigQueryDataSource` (com queries parametrizadas), seguidos de `GcpCloudSqlDataSource`, `GcpFirestoreDataSource`, `GcpStorageDataSource` (CSV/NDJSON streaming) e `McpClientDataSource`.
- Expor opcionalmente o motor como servidor MCP (`chart-mcp`) com tools determinísticas (`generate_chart`, `list_chart_types`, `run_chart_route`).

## 3. Não-Objetivos
- Execução de SQL arbitrário enviado pelo usuário final da URL/iframe.
- Escrita/mutação em bancos GCP ou APIs externas (conectores são **estritamente read-only**).
- Armazenamento de Service Accounts ou tokens em `routes.yaml`.

## 4. Requisitos Funcionais
- **RF-01 (Mapper Declarativo JSON → `CanonicalData`):** suportar `shape: series | matrix | flow | hierarchy | metric`, `items_path` (ex: `data.items`), nomes de campos (`label`, `value`, `series[]`, `from`/`to`, `x`/`y`/`size`), e fallback `mode: text-parser`.
- **RF-02 (`HttpDataSource`):** executar requisições GET/POST via `reqwest` (rustls, sem OpenSSL) com headers vindos de `{{env.VAR}}`, timeout configurável, limite de payload e cache `moka`.
- **RF-03 (`GcpBigQueryDataSource`):** autenticar via ADC (*Application Default Credentials* / `GOOGLE_APPLICATION_CREDENTIALS`), executar **exclusivamente queries parametrizadas** (`@param` vinculados a partir de `effective_params` onde `locked_params` já venceram) e converter linhas para `CanonicalData`. Desejável suporte à *Storage Read API* (Arrow) para grandes volumes.
- **RF-04 (`GcpCloudSqlDataSource` / `GcpFirestoreDataSource` / `GcpStorageDataSource`):** implementar atrás de Cargo features opcionais (`gcp-sql`, `gcp-firestore`, `gcp-gcs`) para manter o binário base enxuto.
- **RF-05 (`McpClientDataSource`):** invocar `tool` ou ler `resource` de servidor MCP configurado (stdio ou HTTP/SSE) passando `args` derivados de `effective_params`.
- **RF-06 (`chart-mcp` Server opcional):** expor `generate_chart`, `list_chart_types` e `run_chart_route` via MCP para clientes/IDEs consumirem gráficos SVG/PNG/JSON determinísticos.
- **RF-07 (Studio UI):** atualizar `RoutesPanel.tsx` para permitir testar também rotas conectadas (quando públicas ou com token fornecido no `EmbedModal`) e mostrar erro claro de timeout/conector.

## 5. Requisitos Não-Funcionais & Segurança
- **RNF-01 (SSRF Protection no `HttpDataSource`):** bloquear IPs privados/loopback/metadata (`169.254.169.254`, `10.0.0.0/8`, `127.0.0.0/8`) por padrão, com allowlist explícita de hosts configurável em `routes.yaml`.
- **RNF-02 (SQL Injection Zero):** nenhum parâmetro de query/JWT pode ser interpolado na string SQL do BigQuery/Cloud SQL — exclusivamente bind parameters tipados (`@tenant_id`, `$1`).
- **RNF-03 (Timeouts e Circuit Limits):** timeout padrão de 10s por conector e limite máximo de linhas lidas (ex: `max_rows: 100_000`) antes de agregação/LTTB.
- **RNF-04 (Zero vazamento em logs):** nunca logar headers `Authorization`, credenciais ADC ou tokens de ambiente.

## 6. Contratos YAML Esperados (`routes.yaml`)
```yaml
- id: "vendas-bigquery"
  path: "/charts/vendas-bigquery"
  method: "GET"
  source:
    type: "gcp-bigquery"
    connection: "bq-prod"
    query: |
      SELECT regiao, SUM(valor) AS total
      FROM `projeto.dataset.vendas`
      WHERE tenant_id = @tenant_id AND ano = @ano
      GROUP BY 1
    params:
      tenant_id: { from: "locked", type: "STRING" }
      ano: { from: "query", type: "INT64", default: "2026" }
    mapping:
      shape: "series"
      label: "regiao"
      series: [{ name: "Total", field: "total" }]
  chart:
    default_type: "bar-horizontal"
    theme: "corporate"
    cache_ttl_seconds: 300
  auth:
    mode: "embed-jwt"
    required_locked_params: ["tenant_id"]

- id: "funil-http"
  path: "/charts/funil-http"
  method: "GET"
  source:
    type: "http"
    url: "https://api.exemplo.com/v1/funnel"
    allowed_hosts: ["api.exemplo.com"]
    headers:
      Authorization: "Bearer {{env.CRM_TOKEN}}"
    timeout_ms: 5000
    mapping:
      shape: "flow"
      items_path: "stages"
      from: "source"
      to: "target"
      value: "count"
```

## 7. Critérios de Aceitação (Testáveis)
- [ ] **CA-01:** `SourceRegistry` em `chart-api` resolve o `DataSourcePlugin` por `source.type` e retorna erro `HTTP 502` / `504` estruturado em falhas/timeouts externos.
- [ ] **CA-02:** Teste de integração com servidor HTTP mock local (permitindo host de teste explicitamente) mapeia JSON → `SeriesData` e `FlowData` corretamente e gera SVG/PNG/JSON.
- [ ] **CA-03:** `HttpDataSource` rejeita URL apontando para `169.254.169.254` ou host fora de `allowed_hosts`.
- [ ] **CA-04:** `GcpBigQueryDataSource` compila sob feature flag, exige `params` tipados e recusa interpolação `{{...}}` dentro de `query`.
- [ ] **CA-05:** `McpClientDataSource` consegue chamar uma tool mockada que retorna texto livre PT-BR e renderizar o gráfico via `ParserPipeline`.
- [ ] **CA-06:** `locked_params` vindos do JWT sempre prevalecem sobre `query` antes de chamar qualquer conector.

## 8. Plano de Verificação
- Criar um **ADR-0007** caso seja necessário escolher biblioteca específica de BigQuery/Arrow ou MCP SDK em Rust.
- `cargo +stable-x86_64-pc-windows-msvc test --workspace --all-features`
- `npm run typecheck; npm run build` (após atualizar `RoutesPanel.tsx`).
