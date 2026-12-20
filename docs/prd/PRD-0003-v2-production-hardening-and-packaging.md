# PRD-0003: Hardening de Produção — JWKS, Bundle Frontend, Observabilidade & `cargo-zigbuild`

- **Status:** Draft
- **Release Alvo:** v2.1
- **Data:** 2026-12-20
- **ADRs Relacionados:** [ADR-0002](../adr/ADR-0002-rust-backend-react-vite-frontend.md), [ADR-0004](../adr/ADR-0004-pure-rust-svg-resvg-png-rendering.md), [ADR-0005](../adr/ADR-0005-iframe-auth-hs256-jwt-locked-params-csp.md), [ADR-0006](../adr/ADR-0006-zig-only-as-cross-compiler-linker.md)

## 1. Contexto & Problema
A `v1.0` está funcional para desenvolvimento e MVPs, mas apresenta 4 lacunas claras antes de operar em produção de alto tráfego:
1. Autenticação `jwks` (RS256/ES256 para Firebase Auth, Auth0, Clerk, Keycloak e Google IAP) ainda não está implementada em `chart-auth`.
2. O bundle JS do `frontend/` ficou em **~1,3 MB** (426 KB gzip) por importar o pacote completo de `echarts`.
3. Faltam métricas de observabilidade (latência por rota, taxa de hit/miss do cache `moka`, uso de LTTB, erros por conector) e rate limiting por IP/rota.
4. Ainda não há pipeline automatizado de build/empacotamento Linux (`cargo-zigbuild` + Docker multi-stage para Cloud Run/GKE).

## 2. Objetivos
- Adicionar `JwksAuthProvider` (RS256/ES256 com cache de chaves públicas e rotação por `kid`).
- Reduzir o bundle inicial do `frontend/` em pelo menos **55%** (especialmente na rota leve `/embed/:route`).
- Expor métricas estruturadas e rate-limiting configurável no `chart-api`.
- Documentar e testar o deploy em container Linux enxuto via `cargo-zigbuild` / Docker multi-stage.

## 3. Não-Objetivos
- Mudar o motor determinístico ou reescrever `chart-render` em Node/Puppeteer.
- Introduzir código Zig de negócio (mantém [ADR-0006](../adr/ADR-0006-zig-only-as-cross-compiler-linker.md)).

## 4. Requisitos Funcionais
- **RF-01 (`JwksAuthProvider`):** validar JWTs externos via URL JWKS (`jwks_url_env`), `issuer` e `audience` configuráveis em `routes.yaml`, mantendo cache TTL das chaves públicas com refresh automático quando chegar um `kid` desconhecido.
- **RF-02 (Otimização de Bundle Frontend):** usar `echarts/core` com registro seletivo de módulos e/ou `manualChunks` no Vite, além de `React.lazy` separando `StudioPage` de `EmbedPage`.
- **RF-03 (Rate Limit & CORS restritivo):** adicionar rate-limit configurável por rota/IP (`server.rate_limit_rpm`) e substituir `CorsLayer::allow_origin(Any)` por allowlist derivada das origens configuradas em `routes.yaml` em produção.
- **RF-04 (Observabilidade):** adicionar `GET /metrics` (formato Prometheus) reportando contagem de requisições, latência (parse/render), `cache_hits`/`cache_misses` e ativações de `lttb_downsampled`.
- **RF-05 (Packaging Linux / Cloud Run):** criar `Dockerfile` multi-stage (servindo `frontend/dist` ou CDN separada + binário `chart-api`) e script/doc opcional para `cargo-zigbuild` (`x86_64-unknown-linux-musl` / `aarch64-unknown-linux-gnu`).
- **RF-06 (Guardrail de produção):** impedir boot do `chart-api` quando `allow_dev_secret: false` e `T2C_EMBED_JWT_SECRET` / `T2C_ADMIN_API_KEY` estiverem vazias ou com valor padrão de dev.

## 5. Requisitos Não-Funcionais & Segurança
- **RNF-01:** rota `/embed/:route` não deve baixar o código do `StudioPage`, `EmbedModal` nem `RoutesPanel`.
- **RNF-02:** `GET /metrics` deve poder ser protegido por porta interna ou `X-API-Key`.
- **RNF-03:** imagem Docker final do backend < 40 MB (distroless/alpine com fontes básicas para `resvg`).

## 6. Critérios de Aceitação (Testáveis)
- [ ] **CA-01:** `JwksAuthProvider` valida token RS256 assinado por chave de teste servida em JWKS mock e rejeita `kid` desconhecido/issuer inválido.
- [ ] **CA-02:** `npm run build` gera chunks separados (`embed`, `studio`, `echarts`) com chunk inicial de `/embed/:route` **< 450 KB** (minificado).
- [ ] **CA-03:** Boot com `allow_dev_secret: false` sem env vars falha imediatamente com mensagem explícita (fail-closed).
- [ ] **CA-04:** Requisições excedendo `rate_limit_rpm` recebem `HTTP 429 Too Many Requests`.
- [ ] **CA-05:** `GET /metrics` incrementa corretamente `t2c_cache_hits_total` e `t2c_cache_misses_total`.
- [ ] **CA-06:** Build Docker (ou `cargo zigbuild --release`) produz binário Linux funcional servindo `/health` e `/api/render?format=png`.
