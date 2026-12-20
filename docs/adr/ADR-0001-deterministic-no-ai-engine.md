# ADR-0001: Motor 100% Determinístico (Sem IA)

- **Status:** Accepted
- **Data:** 2026-12-20
- **PRD Relacionado:** [PRD-0001](../prd/PRD-0001-v1-core-studio-and-embed.md)

## Contexto
A aplicação precisa converter texto (DSL, CSV/TSV, Markdown Table, fluxos, hierarquias, KPIs e frases naturais simples em PT-BR/EN) em gráficos de forma instantânea, barata, auditável e reproduzível — inclusive em ambientes offline/privados onde não se pode enviar dados corporativos para APIs de LLMs.

## Decisão
Construir o motor central como um **compilador determinístico clássico** (sem redes neurais nem chamadas de LLM):
1. `lexer.rs`: pré-extração de diretivas (`@title`, `@theme`, `@unit`, `@max_points`), dicas de gráfico em cabeçalhos PT/EN e normalização numérica localizada (`R$`, `US$`, `%`, `mil`, `k`, `milhões`, `bi`, sinal negativo antes ou depois da moeda).
2. `parsers/`: cascata ordenada por prioridade (`flow` → `hierarchy` → `matrix` → `metric` → `table` → `dsl` → `natural`).
3. `inference.rs`: motor de pontuação explícito e explicável (cada recomendação retorna `score` e `reason`).
4. `ParseDiagnostics`: transparência total sobre parser escolhido, Data Shape, pontos originais vs. LTTB e avisos.

## Alternativas Consideradas
- **LLM/API de IA para parsing de texto:** ótima para textos caóticos, mas adiciona custo por requisição, latência de segundos, risco de alucinação de números, não-determinismo e vazamento de dados sensíveis.
- **Somente DSL rígida (ex: JSON/YAML):** determinística, porém ruim para quem quer colar listas, tabelas Markdown, mensagens ou frases naturais.

## Consequências
### Positivas
- Latência sub-milissegundo e custo zero de inferência.
- Mesmo texto **sempre** produz exatamente o mesmo `ChartSpec`.
- Totalmente privado e auditável (ideal para dados financeiros e multi-tenant).

### Trade-offs / Riscos
- Frases naturais muito longas, metafóricas ou ambíguas podem falhar ou extrair rótulos imperfeitos.
- **Mitigação:** `DiagnosticsPanel` no Studio exibe imediatamente o que o parser entendeu + avisos + templates rápidos ensinando os formatos suportados.

## Referências no Código
- `backend/crates/chart-core/src/lexer.rs`
- `backend/crates/chart-core/src/parsers/`
- `backend/crates/chart-core/src/inference.rs`
- `backend/crates/chart-core/src/engine.rs`
