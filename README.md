# Text2Chart

> Motor determinístico de geração de gráficos (**100% sem IA**) com backend em **Rust** otimizado para grandes volumes de dados, arquitetura totalmente plugável, **34 tipos de gráficos** sobre **5 Data Shapes canônicos**, rotas configuráveis via `routes.yaml` e **embed autenticado via `<iframe>`**.

- Guia completo para agentes e contribuidores: [AGENTS.md](AGENTS.md)
- Blueprint técnico da arquitetura: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Fluxo Spec-Driven Development (SDD): [docs/SDD.md](docs/SDD.md)
- Decisões Arquiteturais (ADRs): [docs/adr/README.md](docs/adr/README.md)
- Especificações de Produto (PRDs): [docs/prd/README.md](docs/prd/README.md)

## Estrutura Atual (Fases 1, 2 e 3)

```text
text2chart/
├── AGENTS.md                    # Convenções, traits, invariantes de segurança e roadmap
├── docs/
│   ├── ARCHITECTURE.md          # Blueprint completo da arquitetura
│   ├── SDD.md                   # Playbook SDD (PRD -> ADR -> Implementação -> Verificação)
│   ├── adr/                     # 6 ADRs fundacionais + índice e template
│   └── prd/                     # PRDs v1.0 (Implemented), v2.0 e v2.1 (Draft) + template
├── backend/                     # Cargo Workspace (Rust)
│   ├── Cargo.toml
│   ├── config/
│   │   └── routes.yaml          # Rotas declarativas configuráveis
│   └── crates/
│       ├── chart-core/          # [Fase 1] 5 Data Shapes, Lexer PT/EN, 7 Parsers, LTTB, Agregações, Inferência e 6 Traits
│       ├── chart-plugins/       # [Fase 1] 34 ChartPlugins (Apache ECharts option) + 4 ThemePlugins
│       ├── chart-cli/           # [Fase 1] CLI (types, demo, parse, bench-lttb)
│       ├── chart-auth/          # [Fase 2] HS256 JWT puro Rust, locked_params, ApiKey, OriginAllowlist, CSP headers
│       ├── chart-render/        # [Fase 2] NativeSvgRenderer (SVG + PNG via resvg)
│       └── chart-api/           # [Fase 2] Servidor Axum 0.8 + routes.yaml + cache moka + /embed/{route_id}
└── frontend/                    # [Fase 3] TypeScript + React + Vite + Apache ECharts (Studio + Embed Lab + /embed/:route)
```

## Comandos Rápidos

A partir de `backend/` (no Windows, usando `+stable-x86_64-pc-windows-msvc`):

```powershell
# Rodar todos os testes das 6 crates
cargo +stable-x86_64-pc-windows-msvc test --workspace

# Subir a API HTTP (default: http://127.0.0.1:8080)
cargo +stable-x86_64-pc-windows-msvc run -p chart-api

# CLI: listar os 34 tipos de gráficos e 4 temas
cargo +stable-x86_64-pc-windows-msvc run -p chart-cli -- types

# CLI: demo dos 5 Data Shapes
cargo +stable-x86_64-pc-windows-msvc run -p chart-cli -- demo

# CLI: benchmark LTTB com 1.000.000 de pontos
cargo +stable-x86_64-pc-windows-msvc run --release -p chart-cli -- bench-lttb
```

## Endpoints Principais (`chart-api`)

- `GET /health` — status e métricas básicas
- `GET /api/types` — catálogo dos 34 gráficos, 4 temas e 7 parsers
- `GET /api/routes` — rotas configuradas em `config/routes.yaml`
- `POST /api/parse` — texto (incluindo intenções naturais PT/EN, `ranking`, `top N`, `tema escuro`) → `ChartSpec` JSON
- `POST /api/parse-dashboard` — múltiplos blocos separados por `---` → `{ count, widgets }`
- `POST /api/render?format=json|svg|png&width=800&height=450` — texto → JSON, SVG ou PNG
- `POST /api/embed/token` — emite JWT HS256 efêmero com `locked_params` (exige `X-API-Key`)
- `GET /embed/{route_id}` — página HTML leve para `<iframe>` com `CSP: frame-ancestors`, `Referrer-Policy: no-referrer`, `#token=...` e handshake `postMessage`

## Comandos Rápidos (Frontend Studio)

Em outro terminal, a partir de `frontend/`:

```powershell
npm install
npm run dev       # http://localhost:5173 (faz proxy de /api, /charts e /health para :8080)
npm run typecheck # tsc --noEmit
npm run build     # gera frontend/dist
```

## Próximas Fases

- **Fase 4:** Conectores plugáveis `chart-sources` (HTTP/REST, GCP BigQuery/Firestore/Cloud SQL/GCS, MCP Client), MCP Server opcional e pipeline `cargo-zigbuild` para deploy Linux.
