# ADR-0004: Renderização Server-Side Nativa em SVG + `resvg` PNG

- **Status:** Accepted
- **Data:** 2026-12-20
- **PRD Relacionado:** [PRD-0001](../prd/PRD-0001-v1-core-studio-and-embed.md)

## Contexto
A API (`POST /api/render?format=svg|png` e rotas configuráveis) precisa devolver imagens prontas para e-mail, PDF, WhatsApp, Slack, Notion e embeds leves sem exigir infraestrutura pesada.

## Decisão
Implementar `NativeSvgRenderer` em `chart-render` (100% Rust):
- Gera SVG vetorial autocontido respeitando `ThemeTokens` para todos os 5 Data Shapes e 34 tipos de gráfico (`src/svg.rs`).
- Rasteriza SVG → PNG usando **`resvg 0.45`** (`tiny_skia` + `usvg`), carregando fontes do sistema uma única vez via `OnceLock<Arc<usvg::fontdb::Database>>` (`src/png.rs`).
- Mantém o contrato **`ImageRendererPlugin`** plugável para permitir no futuro um segundo renderer (ex: sidecar ECharts SSR) caso se exija paridade pixel-a-pixel com efeitos avançados do ECharts.

## Alternativas Consideradas
- **Puppeteer / Chromium headless no backend:** paridade visual total com ECharts, porém adiciona centenas de MB na imagem Docker, cold-start lento, alto consumo de RAM e maior superfície de ataque.
- **Sidecar Node com ECharts SSR obrigatório:** exige manter dois runtimes (Rust + Node) no mesmo deploy desde a v1.

## Consequências
### Positivas
- Binário único ultra-leve, sem Chromium nem Node em produção.
- Geração de SVG/PNG em poucos milissegundos e segura (escape XML explícito).

### Trade-offs / Riscos
- Gráficos complexos no modo estático SVG/PNG (ex: Sankey multi-nível, Sunburst, Tree) têm representação vetorial simplificada comparada ao Apache ECharts interativo do navegador.
- **Mitigação:** no navegador e em `/embed/:route` do React, usa-se o Apache ECharts completo; no servidor, `RendererRegistry` permite plugar outro renderer quando necessário.

## Referências no Código
- `backend/crates/chart-render/src/lib.rs`
- `backend/crates/chart-render/src/svg.rs`
- `backend/crates/chart-render/src/png.rs`
