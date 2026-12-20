# Product Requirements Documents (PRDs)

Especificações orientadas a produto e critérios de aceitação testáveis do **Text2Chart** (SDD). Consulte o fluxo completo em [../SDD.md](../SDD.md).

## Índice de PRDs

| ID | Título | Release | Status | ADRs Relacionados |
| :--- | :--- | :--- | :--- | :--- |
| [PRD-0001](./PRD-0001-v1-core-studio-and-embed.md) | Motor Determinístico v1.0, API Configurável, Studio Web & Iframe Embed | `v1.0` | Implemented | [ADR-0001](../adr/ADR-0001-deterministic-no-ai-engine.md), [ADR-0002](../adr/ADR-0002-rust-backend-react-vite-frontend.md), [ADR-0003](../adr/ADR-0003-five-canonical-data-shapes-and-plugins.md), [ADR-0004](../adr/ADR-0004-pure-rust-svg-resvg-png-rendering.md), [ADR-0005](../adr/ADR-0005-iframe-auth-hs256-jwt-locked-params-csp.md) |
| [PRD-0002](./PRD-0002-v2-pluggable-data-sources-gcp-http-mcp.md) | Conectores Plugáveis: HTTP/REST, GCP (BigQuery, Firestore, Cloud SQL, GCS) e MCP | `v2.0` | Draft | [ADR-0002](../adr/ADR-0002-rust-backend-react-vite-frontend.md), [ADR-0003](../adr/ADR-0003-five-canonical-data-shapes-and-plugins.md), [ADR-0005](../adr/ADR-0005-iframe-auth-hs256-jwt-locked-params-csp.md) |
| [PRD-0003](./PRD-0003-v2-production-hardening-and-packaging.md) | Hardening de Produção: JWKS/SSO, Otimização de Bundle, Observabilidade e `cargo-zigbuild` | `v2.1` | Draft | [ADR-0002](../adr/ADR-0002-rust-backend-react-vite-frontend.md), [ADR-0004](../adr/ADR-0004-pure-rust-svg-resvg-png-rendering.md), [ADR-0005](../adr/ADR-0005-iframe-auth-hs256-jwt-locked-params-csp.md), [ADR-0006](../adr/ADR-0006-zig-only-as-cross-compiler-linker.md) |
| [PRD-0004](./PRD-0004-v1.1-plug-and-play-dash-and-text-v2.md) | Plug & Play Value Editor, Dash Builder Multi-Widget & Motor de Texto v2 | `v1.1` | Implemented | [ADR-0001](../adr/ADR-0001-deterministic-no-ai-engine.md), [ADR-0002](../adr/ADR-0002-rust-backend-react-vite-frontend.md), [ADR-0003](../adr/ADR-0003-five-canonical-data-shapes-and-plugins.md) |
| [PRD-0005](./PRD-0005-v1.2-guided-chat-json-binding-and-route-separation.md) | Chat Guiado (Árvore de Decisões), Coluna `Campo no JSON` & Separação Rotas vs Plug & Play | `v1.2` | Implemented | [ADR-0001](../adr/ADR-0001-deterministic-no-ai-engine.md), [ADR-0002](../adr/ADR-0002-rust-backend-react-vite-frontend.md), [ADR-0003](../adr/ADR-0003-five-canonical-data-shapes-and-plugins.md) |
| [PRD-0006](./PRD-0006-v1.3-data-transform-pipeline-and-operators.md) | Pipeline Determinística de Tratamento de Dados & Operadores (`TransformPipeline`) | `v1.3` | Implemented | [ADR-0001](../adr/ADR-0001-deterministic-no-ai-engine.md), [ADR-0002](../adr/ADR-0002-rust-backend-react-vite-frontend.md), [ADR-0003](../adr/ADR-0003-five-canonical-data-shapes-and-plugins.md) |
| [PRD-0007](./PRD-0007-v1.4-ux-flow-3-steps-and-readonly-api-data.md) | Fluxo UX em 3 Passos & Dados de API Estritamente Somente Leitura | `v1.4` | Implemented | [ADR-0001](../adr/ADR-0001-deterministic-no-ai-engine.md), [ADR-0002](../adr/ADR-0002-rust-backend-react-vite-frontend.md), [ADR-0003](../adr/ADR-0003-five-canonical-data-shapes-and-plugins.md) |
| [PRD-0008](./PRD-0008-v1.5-advanced-chart-styling-visual-pro.md) | Estilização Avançada Visual Pro (`StyleOverride` v2, Presets Completos & Destaques) | `v1.5` | Implemented | [ADR-0001](../adr/ADR-0001-deterministic-no-ai-engine.md), [ADR-0002](../adr/ADR-0002-rust-backend-react-vite-frontend.md), [ADR-0003](../adr/ADR-0003-five-canonical-data-shapes-and-plugins.md) |

## Como criar um novo PRD
1. Copie [0000-template.md](./0000-template.md) para `PRD-0004-slug-curto.md`.
2. Preencha requisitos (`RF-XX`, `RNF-XX`), contratos e critérios de aceitação (`CA-XX`) verificáveis.
3. Adicione uma linha na tabela acima.
4. Ao finalizar a implementação e passar no DoD, mude o status para `Implemented` e registre as evidências.
