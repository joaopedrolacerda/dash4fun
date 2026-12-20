# ADR-0006: Zig Apenas como Cross-Compiler/Linker (`cargo-zigbuild`)

- **Status:** Accepted
- **Data:** 2026-12-20
- **PRD Relacionado:** [PRD-0003](../prd/PRD-0003-v2-production-hardening-and-packaging.md)

## Contexto
Foi avaliado se faria sentido misturar código **Zig** com **Rust** via FFI para lidar com grandes volumes de dados, ou usar Zig para facilitar compilação cruzada a partir do Windows rumo a produção Linux (ex: GCP Cloud Run / GKE).

## Decisão
- **Código do backend:** **100% Rust** (sem módulos Zig nem fronteiras `extern "C"` / `unsafe`).
- **Build / Empacotamento (opcional):** usar **Zig apenas como linker/cross-compiler (`zig cc`)** via **`cargo-zigbuild`** quando for gerar binários Linux (`x86_64-unknown-linux-musl` / `aarch64-unknown-linux-gnu`) direto do Windows ou simplificar imagens Docker mínimas.

## Alternativas Consideradas
- **Híbrido Rust + Zig via FFI:** mesma faixa de performance (ambas compilam via LLVM sem GC), mas adicionaria complexidade de build, debug, dois ecossistemas e blocos `unsafe` na fronteira FFI sem ganho real.
- **Reescrever o backend inteiro em Zig:** perderia o ecossistema maduro do Rust (`axum`, `tokio`, `moka`, `resvg`, drivers GCP/Arrow, `sqlx`, MCP).

## Consequências
### Positivas
- Zero custo de FFI e zero `unsafe` desnecessário no código de negócio.
- Aproveita todo o ecossistema Rust e ainda permite cross-compile ergonômico Windows → Linux/GCP quando necessário.

### Trade-offs / Riscos
- Requer instalação opcional de `zig` e `cargo-zigbuild` na máquina/CI que fizer cross-compile (não necessário para desenvolvimento local).

## Referências no Código
- `docs/ARCHITECTURE.md`
- `docs/prd/PRD-0003-v2-production-hardening-and-packaging.md`
