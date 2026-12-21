# Dash4Fun

> Motor determinístico de geração de gráficos (**100% sem IA**) com backend em **Rust** otimizado para grandes volumes de dados, arquitetura totalmente plugável, **35 tipos de gráficos** sobre **5 Data Shapes canônicos**, rotas configuráveis via `routes.yaml` e **embed autenticado via `<iframe>`**.

- Guia completo para agentes e contribuidores: [AGENTS.md](AGENTS.md)
- Blueprint técnico da arquitetura: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Fluxo Spec-Driven Development (SDD): [docs/SDD.md](docs/SDD.md)
- Decisões Arquiteturais (ADRs): [docs/adr/README.md](docs/adr/README.md)
- Especificações de Produto (PRDs): [docs/prd/README.md](docs/prd/README.md)

## Estrutura Atual (Fases 1, 2 e 3)

```text
dash4fun/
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
│       ├── chart-plugins/       # [Fase 1] 35 ChartPlugins (Apache ECharts option) + 5 ThemePlugins
│       ├── chart-cli/           # [Fase 1] CLI (types, demo, parse, bench-lttb)
│       ├── chart-auth/          # [Fase 2] HS256 JWT puro Rust, locked_params, ApiKey, OriginAllowlist, CSP headers
│       ├── chart-render/        # [Fase 2] NativeSvgRenderer (SVG + PNG via resvg)
│       └── chart-api/           # [Fase 2] Servidor Axum 0.8 + routes.yaml + cache moka + /embed/{route_id}
└── frontend/                    # [Fase 3] TypeScript + React + Vite + Apache ECharts (Studio + Embed Lab + /embed/:route)
```

## Comandos Rápidos (Tudo Junto pela Raiz)

Na raiz de `dash4fun/`, suba **backend Rust + frontend Vite** em um único terminal (Ctrl+C encerra os dois):

```bash
npm run dev       # Sobe API Rust (:8080) + Frontend Vite (:5173)
npm run dev:back  # Apenas backend Rust
npm run dev:front # Apenas frontend Vite
```

## Comandos Rápidos (Backend Individual)

A partir de `backend/` (no Windows, usando `+stable-x86_64-pc-windows-msvc`):

```powershell
# Rodar todos os testes das 6 crates
cargo +stable-x86_64-pc-windows-msvc test --workspace

# Subir a API HTTP (default: http://127.0.0.1:8080)
cargo +stable-x86_64-pc-windows-msvc run -p chart-api

# CLI: listar os 35 tipos de gráficos e 5 temas
cargo +stable-x86_64-pc-windows-msvc run -p chart-cli -- types

# CLI: demo dos 5 Data Shapes
cargo +stable-x86_64-pc-windows-msvc run -p chart-cli -- demo

# CLI: benchmark LTTB com 1.000.000 de pontos
cargo +stable-x86_64-pc-windows-msvc run --release -p chart-cli -- bench-lttb
```

## Endpoints Principais (`chart-api`)

- `GET /health` — status e métricas básicas
- `GET /api/types` — catálogo dos 35 gráficos, 5 temas e 8 parsers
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
