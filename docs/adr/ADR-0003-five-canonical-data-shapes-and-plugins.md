# ADR-0003: 5 Data Shapes Canônicos e 6 Traits Plugáveis

- **Status:** Accepted
- **Data:** 2026-12-20
- **PRD Relacionado:** [PRD-0001](../prd/PRD-0001-v1-core-studio-and-embed.md)

## Contexto
O requisito exige **grande variedade de gráficos** (34 tipos na `v1`) e **base plugável** para adicionar novos parsers, gráficos, temas, fontes de dados (`GCP`, `HTTP`, `MCP`), modos de autenticação e renderizadores sem modificar o núcleo do motor.

## Decisão
1. **Desacoplar formato de dados da visualização** via **5 Data Shapes canônicos** (`CanonicalData`):
   - `Series` (`labels`, `series[]`, `unit?`, `x_axis_kind`)
   - `Matrix` (`Points`, `Grid`, `Calendar`, `Ohlc`, `Boxplot`)
   - `Flow` (`nodes[]`, `links[]`, `unit?`)
   - `Hierarchy` (`roots[]`, `unit?`)
   - `Metric` (`items[{ label, value, min, max, target?, unit? }]`)
2. **Definir 6 traits `Send + Sync`** em `chart-core::traits`:
   - `ParserPlugin`, `ChartPlugin`, `ThemePlugin`, `DataSourcePlugin`, `AuthPlugin`, `ImageRendererPlugin`.
3. O `ChartEngine` expõe métodos `use_parser`, `use_chart` e `use_theme`, permitindo registro/substituição em runtime sem alterar `chart-core`.

## Alternativas Consideradas
- **Um parser dedicado por tipo de gráfico (34 parsers):** alta duplicação, manutenção cara e impossibilidade de alternar instantaneamente entre gráficos compatíveis (ex: `bar` ↔ `line` ↔ `donut` ↔ `pareto`).

## Consequências
### Positivas
- Adicionar um novo gráfico compatível com um *Data Shape* existente exige apenas 1 `ChartPlugin` — todos os parsers e fontes já o alimentam automaticamente.
- A UI mostra em tempo real todos os gráficos compatíveis ordenados por score determinístico.
- Futuras crates (`chart-sources`, `chart-mcp`) encaixam sem reescrever `chart-core`.

### Trade-offs / Riscos
- Casos muito especializados (ex: diagramas Gantt ou UML) exigirão um novo *Data Shape* em uma revisão futura (com novo ADR).

## Referências no Código
- `backend/crates/chart-core/src/shapes.rs`
- `backend/crates/chart-core/src/traits.rs`
- `backend/crates/chart-plugins/src/lib.rs`
