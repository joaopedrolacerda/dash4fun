# ADR-0005: Autenticação de Iframe Embed com JWT HS256, `locked_params` e CSP Dinâmico

- **Status:** Accepted
- **Data:** 2026-12-20
- **PRD Relacionado:** [PRD-0001](../prd/PRD-0001-v1-core-studio-and-embed.md)

## Contexto
Usuários precisam incorporar gráficos em portais de clientes, ERPs e intranets via `<iframe>` protegendo dados multi-tenant privados. Navegadores modernos bloqueiam cookies de terceiros dentro de iframes, e credenciais nunca podem ser expostas no HTML da página pai.

## Decisão
Adotar arquitetura sem cookies com `AuthPlugin` plugável em `chart-auth`:
1. **4 modos built-in:** `public`, `api-key`, `origin-allowlist` (+ chave pública opcional) e **`embed-jwt`** (recomendado).
2. **JWT RFC 7519 HS256 em Rust puro** (`hmac` + `sha2` + `base64`), sem OpenSSL/NASM, com verificação em tempo constante (`Mac::verify_slice` e `constant_time_eq`).
3. **Precedência absoluta de `locked_params`:** parâmetros travados vindos do JWT assinado **sempre sobrescrevem** parâmetros enviados em query string ou body pelo cliente.
4. **Proteção anti-clickjacking e anti-vazamento:**
   - Header dinâmico `Content-Security-Policy: frame-ancestors ...` (interseção entre origens da rota e do token no modo `embed-jwt`).
   - `Referrer-Policy: no-referrer`.
   - Token aceito via **hash fragment** (`#token=...`, nunca enviado no HTTP/Referer) ou **handshake `postMessage`** (`t2c:ready` → `t2c:auth`, enviando `Authorization: Bearer <token>`).
5. **Zero segredos em `routes.yaml`:** `T2C_EMBED_JWT_SECRET` e `T2C_ADMIN_API_KEY` vêm de variáveis de ambiente (fallback de dev só é ativado explicitamente com `allow_dev_secret: true` e emite `warn`).

## Alternativas Consideradas
- **Cookies de sessão (`SameSite=None; Secure`):** bloqueados/restringidos por navegadores modernos (Safari, Chrome Privacy Sandbox, Brave) e exigem HTTPS + CSRF extra.
- **Crate `jsonwebtoken` com backend OpenSSL:** adiciona dependência C nativa desnecessária para HS256. (Pode ser reavaliado no futuro ao adotar RS256/JWKS em [PRD-0003](../prd/PRD-0003-v2-production-hardening-and-packaging.md).)

## Consequências
### Positivas
- Funciona em qualquer navegador moderno sem cookies de terceiros.
- Isolamento multi-tenant garantido criptograficamente (`locked_params`).
- Build 100% Rust portável sem dependências OpenSSL.

### Trade-offs / Riscos
- HS256 usa segredo simétrico compartilhado; para cenários de federação SSO externa (Firebase/Auth0/Keycloak/Google IAP), será necessário adicionar `JwksAuthProvider` (especificado no `PRD-0003`).
- `EmbedModal` do Studio pré-preenche a chave de dev apenas para testes locais — em produção `allow_dev_secret` deve ser `false` e tokens devem ser emitidos exclusivamente pelo backend do cliente.

## Referências no Código
- `backend/crates/chart-auth/src/jwt.rs`
- `backend/crates/chart-auth/src/headers.rs`
- `backend/crates/chart-auth/src/providers.rs`
- `backend/crates/chart-api/src/handlers.rs`
- `backend/crates/chart-api/src/embed_html.rs`
- `frontend/src/pages/EmbedPage.tsx`
