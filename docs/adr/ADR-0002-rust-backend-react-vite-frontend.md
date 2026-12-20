# ADR-0002: Backend em Rust e Frontend em React + Vite + TypeScript

- **Status:** Accepted
- **Data:** 2026-12-20
- **PRD Relacionado:** [PRD-0001](../prd/PRD-0001-v1-core-studio-and-embed.md)

## Contexto
Além de converter texto em gráficos, a plataforma precisa lidar com **grandes volumes de dados** (séries temporais com centenas de milhares ou milhões de pontos vindas de bancos GCP/APIs na `v2`) sem estourar memória nem travar o navegador, mantendo ao mesmo tempo uma interface web moderna, interativa e rica visualmente.

## Decisão
Adotar arquitetura desacoplada:
- **Backend em Rust** (Cargo Workspace):
  - `axum 0.8` + `tokio` para HTTP concorrente.
  - `moka` para cache in-memory assíncrono por rota/parâmetros.
  - Downsampling determinístico **LTTB** em `chart-core::transform::lttb` (validado em **1.000.000 → 1.500 pontos em 1,63 ms** preservando picos).
  - Crates modulares (`chart-core`, `chart-plugins`, `chart-cli`, `chart-auth`, `chart-render`, `chart-api`).
- **Frontend em TypeScript + React 19 + Vite 6 + Apache ECharts 5**:
  - Studio interativo + galeria dos 34 gráficos + Embed Lab + rota zero-chrome `/embed/:route`.
  - No dev server Vite (`:5173`), proxy encaminha `/api`, `/charts` e `/health` para `:8080`, **sem** proxiar `/embed` para preservar o embed interativo React.

## Alternativas Consideradas
- **Full-stack TypeScript (Node/Fastify):** compartilharia tipos diretamente, mas sofreria com pausas de GC e alto consumo de RAM para processar milhões de linhas ou Apache Arrow no futuro.
- **Python (FastAPI):** ótimo ecossistema de dados, porém maior overhead de memória/latência e pior empacotamento em binário único para embed de alta concorrência.

## Consequências
### Positivas
- Desempenho previsível e baixíssimo consumo de memória no backend.
- Possibilidade futura de compilar `chart-core` para WASM se desejado parsing offline no browser.
- Frontend com DX rápida (Vite HMR) e visualizações ricas (Apache ECharts Canvas/SVG).

### Trade-offs / Riscos
- Contratos JSON precisam ficar sincronizados entre structs Rust e `frontend/src/api/types.ts`.
- No Windows local, a compilação usa `cargo +stable-x86_64-pc-windows-msvc` porque a toolchain padrão `gnullvm` não tem `x86_64-w64-mingw32-clang` no `PATH`.

## Referências no Código
- `backend/Cargo.toml`
- `backend/crates/chart-core/src/transform/lttb.rs`
- `backend/crates/chart-api/src/lib.rs`
- `frontend/vite.config.ts`
- `frontend/src/api/types.ts`
