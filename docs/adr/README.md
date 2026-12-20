# Architecture Decision Records (ADRs)

Registro imutável das decisões arquiteturais do **Text2Chart**. Consulte o fluxo completo em [../SDD.md](../SDD.md).

## Índice de ADRs

| ID | Título | Status | Data | PRD Relacionado |
| :--- | :--- | :--- | :--- | :--- |
| [ADR-0001](./ADR-0001-deterministic-no-ai-engine.md) | Motor 100% Determinístico (Sem IA) | Accepted | 2026-12-20 | [PRD-0001](../prd/PRD-0001-v1-core-studio-and-embed.md) |
| [ADR-0002](./ADR-0002-rust-backend-react-vite-frontend.md) | Backend em Rust e Frontend em React + Vite + TypeScript | Accepted | 2026-12-20 | [PRD-0001](../prd/PRD-0001-v1-core-studio-and-embed.md) |
| [ADR-0003](./ADR-0003-five-canonical-data-shapes-and-plugins.md) | 5 Data Shapes Canônicos e 6 Traits Plugáveis | Accepted | 2026-12-20 | [PRD-0001](../prd/PRD-0001-v1-core-studio-and-embed.md) |
| [ADR-0004](./ADR-0004-pure-rust-svg-resvg-png-rendering.md) | Renderização Server-Side Nativa em SVG + `resvg` PNG | Accepted | 2026-12-20 | [PRD-0001](../prd/PRD-0001-v1-core-studio-and-embed.md) |
| [ADR-0005](./ADR-0005-iframe-auth-hs256-jwt-locked-params-csp.md) | Autenticação de Iframe Embed com JWT HS256, `locked_params` e CSP Dinâmico | Accepted | 2026-12-20 | [PRD-0001](../prd/PRD-0001-v1-core-studio-and-embed.md) |
| [ADR-0006](./ADR-0006-zig-only-as-cross-compiler-linker.md) | Zig Apenas como Cross-Compiler/Linker (`cargo-zigbuild`) | Accepted | 2026-12-20 | [PRD-0003](../prd/PRD-0003-v2-production-hardening-and-packaging.md) |

## Como criar um novo ADR
1. Copie [0000-template.md](./0000-template.md) para `ADR-0007-slug-curto.md`.
2. Preencha contexto, decisão, alternativas e consequências reais.
3. Adicione uma linha na tabela acima.
4. Se substituir um ADR anterior, atualize o status do antigo para `Superseded by ADR-0007`.
