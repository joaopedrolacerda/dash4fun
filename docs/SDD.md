# Spec-Driven Development (SDD) — Text2Chart

> Processo oficial para evoluir o **Text2Chart** da `v1.0` em diante com clareza, rastreabilidade e segurança — tanto para desenvolvedores humanos quanto para agentes de IA.

---

## 1. Fluxo SDD no Text2Chart

Toda mudança relevante segue este ciclo curto e objetivo:

```text
1. PRD (o quê & por quê)
        │
        ▼
2. ADR (como & trade-offs — apenas se houver decisão arquitetural duradoura)
        │
        ▼
3. Implementação mínima que satisfaz os Critérios de Aceitação do PRD
        │
        ▼
4. Verificação automatizada (cargo test, typecheck, build, smoke tests)
        │
        ▼
5. Atualização de Status no PRD/ADR + atualização do AGENTS.md
```

---

## 2. Quando escrever um PRD vs. um ADR?

| Artefato | Responde a | Quando criar | Local |
| :--- | :--- | :--- | :--- |
| **PRD** (*Product Requirements Document*) | **O quê** e **por quê** | Nova funcionalidade, novo conector (`GCP`, `HTTP`, `MCP`), mudança de UX ou contrato de API/YAML. | `docs/prd/PRD-XXXX-slug.md` |
| **ADR** (*Architecture Decision Record*) | **Como** e **trade-offs** | Escolha de stack/dependência crítica, novo trait plugável, mudança de modelo de segurança/auth, formato canônico ou estratégia de renderização/deploy. | `docs/adr/ADR-XXXX-slug.md` |

> **Regra rápida:** correção de bug simples ou ajuste de CSS **não** precisa de PRD nem ADR. Mudou comportamento de produto? Crie/atualize um **PRD**. Mudou estrutura, segurança ou contrato técnico? Adicione um **ADR**.

---

## 3. Convenções de Nomenclatura & Ciclo de Vida

### Nomenclatura
- **PRDs:** `docs/prd/PRD-XXXX-slug-em-kebab-case.md` (numeração sequencial de 4 dígitos: `PRD-0001`, `PRD-0002`, ...).
- **ADRs:** `docs/adr/ADR-XXXX-slug-em-kebab-case.md` (numeração sequencial de 4 dígitos: `ADR-0001`, `ADR-0002`, ...).
- **Templates:** `docs/prd/0000-template.md` e `docs/adr/0000-template.md`.
- **Índices obrigatórios:** toda criação de PRD ou ADR deve atualizar imediatamente `docs/prd/README.md` ou `docs/adr/README.md`.

### Status válidos
- **PRD:** `Draft` → `Approved` → `Implemented` (ou `Deprecated`)
- **ADR:** `Proposed` → `Accepted` (ou `Rejected` / `Superseded by ADR-YYYY`)

### Imutabilidade de ADRs aceitos
ADRs com status `Accepted` são **registro histórico**. Nunca reescreva a decisão de um ADR aceito para mudar de ideia: crie um novo `ADR-YYYY` explicando o novo contexto e atualize apenas o cabeçalho de status do antigo para `Superseded by ADR-YYYY`.

### Links cruzados obrigatórios
- Todo PRD deve listar os **ADRs Relacionados** no cabeçalho.
- Todo ADR deve referenciar o **PRD Relacionado** (quando aplicável) e os **arquivos reais do código**.

---

## 4. Definition of Ready (DoR) — Antes de codar
Um PRD está pronto para implementação quando:
- [ ] **Contexto, Objetivos e Não-Objetivos** estão explícitos (evita *scope creep*).
- [ ] **Requisitos Funcionais** e **Não-Funcionais / Segurança** estão numerados (`RF-01`, `RNF-01`).
- [ ] **Contratos** (structs, YAML, HTTP, `postMessage`) estão especificados sem ambiguidade.
- [ ] **Critérios de Aceitação** (`CA-01`, ...) são objetivos e verificáveis por teste.
- [ ] Decisões arquiteturais novas têm `ADR` criado (mesmo que `Proposed` / `Accepted`).

## 5. Definition of Done (DoD) — Antes de fechar a entrega
Uma feature está concluída quando:
- [ ] Todos os critérios de aceitação do PRD foram atendidos e testados.
- [ ] Backend passa sem warnings:
  ```powershell
  Set-Location backend
  cargo +stable-x86_64-pc-windows-msvc test --workspace
  ```
- [ ] Frontend (quando tocado) passa sem erros:
  ```powershell
  Set-Location frontend
  npm run typecheck; npm run build
  ```
- [ ] Status do PRD foi movido para `Implemented` e a seção **Evidências de Verificação** preenchida.
- [ ] Índices (`docs/prd/README.md`, `docs/adr/README.md`) e `AGENTS.md` refletem o estado atual.
