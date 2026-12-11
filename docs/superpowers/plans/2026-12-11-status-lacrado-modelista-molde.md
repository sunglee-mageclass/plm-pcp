# Status (Em desenvolvimento/Aprovado) + Lacrado + seção Modelista + Molde — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o Status do card ganha "Aprovado" (valor novo `aprovado`) e passa a mostrar "Em desenvolvimento" para o valor gravado `planejado`; o card ganha **Lacrado** (Sim/Não) e **Molde** (texto); os modelistas saem da Equipe para uma seção própria; Status/Lacrado/Molde entram nos filtros do Planejamento e do Desenvolvimento e no Exportar/Visão Geral.

**Architecture:** 1 migration (`20261230110000`) que acrescenta 2 colunas em `modelos` e redefine 5 funções por troca de texto EXATA sobre o texto vivo (guarda md5 antes/depois, como a irmã `20261230100000`). O resto é front: uma fonte única pura dos 4 status (`src/lib/status-planejamento.ts`), o Sheet do Planejamento (seção 1 + seção nova "Modelista" sobre a MESMA lista `draft.colaboradores`), os filtros das 2 telas e o Manual.

**Tech Stack:** Postgres/Supabase (plpgsql, cópia local 54422), Python 3 (gerador da migration, fora do git), Vite + React + TypeScript, TanStack Query, Vitest (unit + integração transacional).

**Spec:** `docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md` (APROVADO — é a autoridade). Molde da migration: `supabase/migrations/20261230100000_lancamento_opcoes.sql` + `supabase/rollback/20261230100000_lancamento_opcoes_down*.sql` + `.superpowers/sdd/2026-12-11-lancamentos-atributo/mig/gen.py` + `kit-notas.md` + `fix-round-review.md`.

## Global Constraints

- Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/lancamentos-atributo`, branch `feat/lancamentos-atributo`. Só nela.
- Banco = SÓ a cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. NUNCA `/tmp/dburl.txt` (é a PRODUÇÃO). A ida/volta só roda DENTRO de transação revertida do harness (`withTx` + `aplicarArquivo`); NUNCA `\i` de migration dentro de `BEGIN…ROLLBACK` (o `COMMIT` do arquivo vaza). Aplicar a ida na cópia (para a prévia 5190) é decisão do CONTROLADOR, não do executor.
- A prévia 5190 serve esta worktree ao vivo: não reiniciar nem matar vite, não rodar `npm run dev`.
- Linha de base unit = **26 falhas pré-existentes** em 7 arquivos (armario-montagem 13, integracao-trava-tela 6, integracao-tela-fonte 2, plan-tecido-distribuicao-fonte 2, insumos-padrao 1, modularidade-f2-puras 1, ui-padroes-antidrift 1). Nenhuma falha NOVA (por nome de teste).
- Integração: a cópia está ATRÁS da produção (faltam `20261221130000..170500`) e JÁ TEM a irmã `20261230100000` aplicada (seed `eb4068c2`, catálogo `453618c4`, tabela `lancamento_opcoes`). Suites vermelhas na base continuam vermelhas: compare por NOME do teste contra a base.
- Antes de cada commit: `npm run build` e `npx tsc --noEmit` (o build não roda tsc).
- Commit: `git add <arquivos novos>` e depois `git commit --only <todos os arquivos da tarefa> -m "<msg>"`; a mensagem termina com a linha `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- O valor gravado `planejado` NÃO muda (só o nome). Rótulos EXATOS e nesta ordem: **Em planejamento · Em desenvolvimento · Aprovado · Reprovado**.
- Lacrado não trava nada, não vira requisito de kanban, não vai a Dashboard. Molde é texto livre (aparado; vazio = NULL). Integração/API e Importar NÃO mudam.
- `RAISE` novo: `P0001`, mensagem ASCII.
- Mobile empilha (`grid-cols-1` no celular).

## Review Focus

1. **Card "Aprovado" que envia a Ordem de Criação continua "Aprovado"** — hoje o Enviar grava `status_planejamento: "planejado"` fixo e rebaixaria o card. Teste em T2 (`statusAoEnviarOrdem` + fonte do `PlanejamentoDetail`).
2. **Aba antiga ou payload torto no Salvar** — header sem `lacrado`/`molde` não mexe neles; `lacrado` `null`/texto é recusado (`P0001 lacrado_invalido`, nada grava; a coluna é NOT NULL). Testes em T1 (casos 6–8).
3. **Molde só com espaços** vira NULL no servidor e no front, e o filtro de Molde nunca oferece opção vazia. Testes em T1 (caso 6), T3 (helpers) e T4 (`opcoesMolde`).
4. **Comprado (revenda/importado) sem Ordem com status NULL** continua no balde Planejamento do Dashboard (a troca `IS NOT DISTINCT FROM 'planejado'` → `IN (...)` sem `COALESCE` faria o card SUMIR dos baldes). Teste em T1 (caso 9).
5. **Salvar só a seção Modelista (ou só a Equipe) não apaga as linhas da outra** — `_colaboradores` é estado COMPLETO; as 2 seções mexem na MESMA `draft.colaboradores`. E 2 pessoas, uma em cada seção, seguem no merge por linha. Testes em T3.

## Correções ao brief (com evidência)

- **`otb_excluir_colecao` NÃO muda.** O único `'planejado'` vivo dela está num COMENTÁRIO (`-- … (antes: so 'planejado'; …)`) e na variável `v_planejados`; desde a P-255 A ela conta TODO card da coleção (`where tenant_id = v_tenant and colecao_id = _colecao_id`). Nada a ensinar.
- **O `initcap` do Relatório mora em `_relatorio_dim_sql`** (dimensão `etapa_planejamento`), NÃO em `_relatorio_catalogo`. O catálogo (rótulo da dimensão "Etapa (Planejamento)") fica intocado → não há encadeamento de md5 com a irmã.
- **`salvar_card_planejamento` tem lista FECHADA** `c_header_ok` (chave fora = `P0001 header_campo_invalido`). Sem `lacrado`/`molde` nela, todo Salvar do Sheet novo quebra. Duplicar e "Novo" gravam por `INSERT` direto em `modelos` (grant de tabela do `authenticated` cobre coluna nova).
- **SQL que trata `planejado` como "passou do planejamento" = só os 2 Dashboards** (comprado sem Ordem). Todos os outros 33 leitores SQL de `status_planejamento` só comparam `reprovado` (medido: `regexp_split_to_table(prosrc)` filtrando linhas sem "reprovad").
- **A cópia JÁ TEM a irmã `20261230100000` aplicada** (o laudo da irmã dizia "sem"). Irrelevante para as 5 funções desta frente.

## Mapa de impacto (obrigatório)

Rodado: `mapa-impacto.py . 'status_planejamento'`, `"'planejado'|\"planejado\"|STATUS_OPTS|statusMeta"`, `'modelista'`, `'modelo_colaboradores'` + SQL vivo da cópia (só SELECT).

### Leitores do Status — o que acontece com "Aprovado" e com o nome "Em desenvolvimento"

| Leitor | "Aprovado" | Nome "Em desenvolvimento" | Tarefa |
|---|---|---|---|
| `STATUS_OPTS`/`statusMeta` (`modelo-shared.ts`) — Select da seção 1, card (borda), BulkEditDialog, "Criar vários cards" (`criacao.planejamento.tsx:1935`), filtro Status do Planejamento, `produto-grade` (`celulas.ts`/`linhas.ts`) | opção nova (verde) | rótulo novo (azul) | T2 (via SSOT) |
| Gate "Enviar Ordem" + payload do Enviar (`PlanejamentoDetail.tsx:1318,1551`) | libera; o Enviar NÃO rebaixa | texto novo do gate | T2 |
| `armario/VariantesDialog.tsx` `PLANEJAMENTO_ROTULO` (filtro + rótulo; **leitor que o desenho não previu**) | rótulo "Aprovado" | "Em desenvolvimento" | T2 |
| Auditoria `src/lib/audit-legivel.ts` (sem rótulo para `status_planejamento`; valor cru) | "Aprovado" | "Em desenvolvimento" | T2 |
| Conflito do merge `ROTULO_CONFLITO_PLAN` (`helpers.ts`) | — | — (já "Status"); + Lacrado/Molde | T2/T3 |
| `_dashboard_colecao_core` / `_dashboard_producao_core` (comprado SEM Ordem conta em Desenvolvimento quando `planejado`) | conta igual | n/a (SQL) | T1 |
| `_relatorio_dim_sql('etapa_planejamento')` (`initcap` → "Planejado") | "Aprovado" | "Em desenvolvimento" | T1 |
| `_exportar_produtos_core` (coluna nova `status_planejamento`) | "Aprovado" | "Em desenvolvimento" | T1 |
| `otb_excluir_colecao` | não precisa (conta todo card) | n/a | — |
| OTB (`_otb_orcamento_core`, `_otb_colecao_totais`, `otb-resumo.ts`), Dashboard Comercial (`dashboard-comercial.ts`), Plan. Tecido (`calc.ts`, `PlanTecidoSheet`, `useModelosDaOc`), kanban (`_kanban_*`, `kanban-card-selo.ts`, `useFichaKanban`, `etapa-kanban.ts`, `envio-explosao.ts`), REF (`fn_modelo_ref_auto`, `_ref_revelar_candidatos`, `_regerar_ref_calcular`), estoque, Integração (`_integracao_*`, só `reprovado` case-sensitive), PA/PI (`modeloStatusPlan`), Importar fotos (`fotos-cor/catalogo.ts`) | não precisa: só `reprovado` decide; `aprovado` ≠ reprovado = conta como hoje o `planejado` | n/a | — |
| Plan. Tecido `ModelCard` controle de status | não precisa: `onStatus` só existe na vaga SEM card (`PlanTecidoSheet.tsx:2333`); o ramo "com card" de `aplicarStatusVaga` é inalcançável | n/a | — |
| Filtro "Status" do Desenvolvimento (`criacao.desenvolvimento.tsx:163`) | — (é a COLUNA DO KANBAN) | — | T4: o filtro novo se chama **"Status (Planejamento)"** (chave própria do `useFilterState`) |
| `tests/e2e/forms.spec.ts:144-147` (rótulos antigos; o e2e roda contra a PRODUÇÃO) | — | troca os nomes | T2 |

### Leitores de `modelista` / `modelo_colaboradores`

| Leitor | Efeito | Tarefa |
|---|---|---|
| `DevEquipeSection` (Equipe) | mostra só linhas de OUTROS tipos; tira "modelista" do Select de tipo | T3 |
| Seção nova `ModelistaSecao` | só linhas `tipo='modelista'` + Molde | T3 |
| `salvar_card_planejamento._colaboradores` / `_salvar_modelo_colaboradores_core` / `salvar_colaboradores_iniciais` | não mudam (estado COMPLETO; a tela manda a lista inteira) | — |
| `_avaliar_condicoes_kanban_core` (`modelista_definido`), `kanban-condicoes.ts` | não mudam; o selo passa para a seção Modelista (`CONDICOES_SECAO_SHEET`) | T3 |
| `selos-secoes.ts`, `comprado.ts` `desenvolvimentoCompleto`, `equipeCompleta` | Desenvolvimento passa a exigir só pilotos; Modelista ganha selo próprio | T3 |
| `FichaHeader`/`useFichaData` (impressão: 1º modelista), `_relatorio_dim_sql('modelista')`, `_exportar_produtos_core` (`data_piloto`), `audit_resolver_referencias` | não mudam (leem a filha por tipo) | — |
| `_replicar_cards_plan_tecido_core`, `_plan_tecido_criar_card_core` (`INSERT` com lista de colunas explícita) | não precisam: Lacrado nasce `false` e Molde `NULL` pelo DEFAULT; teste de texto em T1 fixa | T1 |
| Filtro "Modelista" do Desenvolvimento (lê a coluna LEGADA `modelos.modelista_id`) | fora do escopo — ver "Riscos" | — |

### Exportar dados / Visão Geral — nível das 3 colunas novas

| Chave | Rótulo | Grupo ("3. Colunas") | Posição no catálogo | Nível | `soVariante` | `niveis` | Edição (Visão Geral) |
|---|---|---|---|---|---|---|---|
| `status_planejamento` | Status | Fluxo | logo ANTES de `status_kanban` | escalar do PRODUTO: nível 1 (SKU/pai), repetido no nível 2 (cor) | `false` | ausente | só leitura (`ro(…, "derivado")`) |
| `lacrado` | Lacrado | Fluxo | logo depois de `status_planejamento` | idem | `false` | ausente | só leitura |
| `molde` | Molde | Fluxo | logo ANTES de `data_desenho_tecnico` | idem | `false` | ausente | só leitura |

Molde exato no SQL: o `WHEN 'lancamento'` do `CASE` que monta `v_pai`; o nível 2 nasce de `v_fil := v_pai`, então o valor do produto se repete na linha de cor sem código extra. A Visão Geral é o MESMO `ExportarDados` (`modo="visao-geral"`) sobre o MESMO `CAMPOS_EXPORT`.

## Arquivos

- Create: `supabase/migrations/20261230110000_status_lacrado_molde.sql`, `supabase/rollback/20261230110000_status_lacrado_molde_down.sql`, `supabase/rollback/20261230110000_status_lacrado_molde_down_drop.sql` (os 3 GERADOS).
- Create (fora do git): `.superpowers/sdd/2026-12-11-status-lacrado-molde/mig/gen.py`, `mig/antes/*.sql`, `mig/md5.json`, `kit-notas.md`.
- Create: `src/lib/status-planejamento.ts` (fonte única dos 4 status), `src/components/planejamento/planejamento-detail/ficha/secoes/ModelistaSecao.tsx`, `src/lib/filtros-status-lacrado-molde.ts`.
- Create (testes): `tests/integration/slm-helpers.ts`, `tests/integration/status-lacrado-molde.test.ts`, `tests/unit/status-planejamento.test.ts`, `tests/unit/modelista-secao.test.tsx`, `tests/unit/filtros-status-lacrado-molde.test.ts`, `tests/unit/manual-status-lacrado-molde.test.ts`.
- Modify: ver cada tarefa.

---

### Task 1: Banco — colunas, 5 funções, volta, harness e espelho do catálogo do Exportar

**Files:**
- Create: os 3 SQL acima (gerados), `src/lib/status-planejamento.ts`, `tests/integration/slm-helpers.ts`, `tests/integration/status-lacrado-molde.test.ts`, `tests/unit/status-planejamento.test.ts`, os arquivos `.superpowers/…` (não entram no commit).
- Modify: `tests/integration/db.ts` (gancho `SLM_TXN`), `src/lib/integracao/campos-export.ts`, `src/lib/exportar/colunas-editaveis.ts`, `tests/unit/campos-export.test.ts`, `tests/unit/salvar-card-nucleo.test.ts`, `tests/integration/exportar-lancamento.test.ts`, os chamadores de downs guardados (lista no Step 9), `CLAUDE.md`.

**Interfaces:**
- Produces (SQL): `modelos.lacrado boolean NOT NULL DEFAULT false`, `modelos.molde text` (NULL = vazio). `salvar_card_planejamento` aceita no `_header` as chaves `lacrado` (só booleano JSON; senão `P0001 lacrado_invalido: esperado true ou false`) e `molde` (aparado nas pontas, `[[:space:]]`; vazio = NULL). `_exportar_produtos_core` aceita as chaves `status_planejamento`, `lacrado`, `molde`.
- Produces (TS, `src/lib/status-planejamento.ts`, puro, sem import de React/Supabase):
  - `STATUS_PLANEJAMENTO: readonly { value: StatusPlanejamento; label: string }[]` = `[{em_planejamento,"Em planejamento"},{planejado,"Em desenvolvimento"},{aprovado,"Aprovado"},{reprovado,"Reprovado"}]` (nesta ordem).
  - `type StatusPlanejamento = "em_planejamento" | "planejado" | "aprovado" | "reprovado"`.
  - `statusPlanejamentoEfetivo(v: string | null | undefined): string` — vazio/NULL ⇒ `"em_planejamento"`, senão o valor aparado.
  - `rotuloStatusPlanejamento(v: string | null | undefined): string` — pelo efetivo; valor desconhecido ⇒ cada palavra com inicial maiúscula e `_`→espaço (espelho do `initcap(replace(…))` do SQL).
  - `statusLiberaOrdem(v): boolean` — efetivo ∈ {`planejado`, `aprovado`}.
  - `statusAoEnviarOrdem(v): "planejado" | "aprovado"` — `aprovado` fica `aprovado`; qualquer outro vira `planejado`.
  - `TEXTO_GATE_ORDEM = 'Defina o Status como "Em desenvolvimento" ou "Aprovado".'`
- Produces (harness, `tests/integration/slm-helpers.ts`): `SLM_MIG`, `SLM_DOWN`, `SLM_DOWN_DROP`, `SLM_MD5: Record<string, { antes: string; depois: string }>` (as 5 assinaturas), `slmViva(c): Promise<boolean>` (sentinela = md5 de `salvar_card_planejamento` == DEPOIS — NÃO "a coluna existe": o `_down` deixa as colunas), `aplicaSlm(c)`, `voltaSlmSePreciso(c)`, `md5SlmSucessor(sig: string, pinado: string): string[]` (pino igual a um ANTES ⇒ `[ANTES, DEPOIS]`).

**Valores fixos (provados nesta sessão; a guarda "antes" = texto da PRODUÇÃO):** para cada função, o `md5(prosrc)` vivo da cópia == md5 do corpo na migration MAIS RECENTE do repo que a define, e nenhuma de `20261221130000..170500` (as que faltam na cópia) nem posterior a cita.

| Função (`to_regprocedure`) | md5 ANTES (`pg_get_functiondef`) | Fonte (migration mais recente) | ACL / atributos a preservar |
|---|---|---|---|
| `public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)` | `ca8207f3b83af07fe520bd3530ed8b15` | `20261221120000_fechamento_travas.sql` | `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}`, DEFINER, VOLATILE |
| `public._dashboard_colecao_core(date,date,text,uuid,uuid)` | `e216bde59e8da32b0415b1318cf9d461` | `20261103120000_mod_kanban_colecao.sql` | `{postgres=X/postgres,service_role=X/postgres}`, DEFINER, STABLE |
| `public._dashboard_producao_core(date,date,text,uuid)` | `2faa32104542259e36e50ff46a007eb7` | `20261103120000_mod_kanban_colecao.sql` | idem |
| `public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)` | `d98c7e5862b8b51cfcf6c4eaa9da29ab` | `20261226100000_exportar_lancamento.sql` | idem; sem sobrecarga residual |
| `public._relatorio_dim_sql(text)` | `6f090bc8f3b44279667605e6a95b6a79` | `20261219120000_relatorio_export_colaboradores.sql` | `{postgres=X/postgres,service_role=X/postgres}`, INVOKER, IMMUTABLE |

⚠️ NÃO mexer no wrapper `exportar_produtos`: o md5 vivo dele ≠ "arquivo mais novo" porque `20261219160000` (core de 8 args) é ARQUIVADA e não está em produção. NÃO mexer em `_relatorio_catalogo` nem `_seed_tenant_defaults`.

**Trocas de texto EXATAS (cada âncora ocorre 1× — conferido no vivo, exceto a do Dashboard Coleção, 2×):**
- `salvar_card_planejamento`:
  - (A1) `    'keywords' -- keywords por produto (NULL = herda o padrao da loja)\n  ];` → `    'keywords', -- keywords por produto (NULL = herda o padrao da loja)\n    'lacrado', 'molde' -- status lacrado molde: Lacrado (boolean NOT NULL) e Molde (texto livre; vazio = NULL)\n  ];` (comentário sem colchetes nem aspas)
  - (A2) logo DEPOIS de `      RAISE EXCEPTION 'header_campo_invalido: %', v_ruins USING ERRCODE = 'P0001';\n    END IF;\n  END IF;\n`, um bloco que: recusa `lacrado` cujo `jsonb_typeof` ≠ `'boolean'` (`P0001 lacrado_invalido: esperado true ou false`) e reescreve `_header->'molde'` como `to_jsonb(nullif(btrim(regexp_replace(coalesce(_header->>'molde',''), '^[[:space:]]+|[[:space:]]+$', '', 'g')), ''))` (NULL JSON quando vazio). Comentários sem acento.
- `_dashboard_colecao_core` (2×) `mo.status_planejamento IS NOT DISTINCT FROM 'planejado'` → `COALESCE(mo.status_planejamento, '') IN ('planejado', 'aprovado')`; `_dashboard_producao_core` (1×) o mesmo com `m.`. O `COALESCE` é obrigatório (Review Focus 4).
- `_exportar_produtos_core`:
  - (C1) `'tecido', 'shooting_status', 'shooting_data'];` → `'tecido', 'shooting_status', 'shooting_data',\n    -- status do planejamento com o nome da tela, lacrado Sim ou Nao e molde: escalares do produto (niveis 1 e 2)\n    'status_planejamento', 'lacrado', 'molde'];` — ⚠️ o comentário NÃO pode ter aspas simples nem `]` (o anti-drift `campos-export.test.ts` extrai todo `'…'` de dentro do `ARRAY[…]`).
  - (C2) depois da linha `        WHEN 'lancamento' THEN to_jsonb(nullif(btrim(coalesce((r.mo).semana, '')), ''))\n`: `WHEN 'status_planejamento'` = `to_jsonb(CASE coalesce(nullif(btrim(coalesce((r.mo).status_planejamento,'')),''),'em_planejamento') WHEN 'em_planejamento' THEN 'Em planejamento' WHEN 'planejado' THEN 'Em desenvolvimento' WHEN 'aprovado' THEN 'Aprovado' WHEN 'reprovado' THEN 'Reprovado' ELSE initcap(replace(btrim((r.mo).status_planejamento),'_',' ')) END)`; `WHEN 'lacrado'` = `to_jsonb(CASE WHEN (r.mo).lacrado IS TRUE THEN 'Sim' ELSE 'Não' END)` (mesmo molde do `lancado`); `WHEN 'molde'` = `to_jsonb(nullif(btrim(coalesce((r.mo).molde, '')), ''))`.
- `_relatorio_dim_sql`: no fragmento `$$SELECT x.v AS k, initcap(replace(x.v, '_', ' ')) AS r, NULL::numeric AS pd FROM (SELECT nullif(btrim(coalesce(m.status_planejamento, '')), '') AS v) x$$` troca SÓ o `r` por `CASE x.v WHEN 'em_planejamento' THEN 'Em planejamento' WHEN 'planejado' THEN 'Em desenvolvimento' WHEN 'aprovado' THEN 'Aprovado' WHEN 'reprovado' THEN 'Reprovado' ELSE initcap(replace(x.v, '_', ' ')) END`. A chave `k` (valor cru) e o NULL "— (sem etapa)" não mudam.

**Forma da ida** (`BEGIN … COMMIT`, como a irmã): `SET client_encoding='UTF8'`; `SET LOCAL lock_timeout='1500ms'`; `SET LOCAL transaction_timeout='30s'`; `SET LOCAL check_function_bodies=off` → `DO $guarda$` (5 md5 ∈ {ANTES, DEPOIS}, senão `P0001 slm_dep: <sig> com texto inesperado (md5 …) - outra frente mexeu; gere de novo`; `modelos.lacrado`, se existir, é `boolean NOT NULL DEFAULT false`; `modelos.molde`, se existir, é `text`) → UM `ALTER TABLE public.modelos ADD COLUMN IF NOT EXISTS lacrado boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS molde text` (+ `COMMENT ON COLUMN`) → os 5 `CREATE OR REPLACE` (texto DEPOIS) → `DO $pos$` (5 md5 = DEPOIS; `proacl::text`/`prosecdef`/`provolatile`/`proconfig` = tabela acima; colunas com tipo/NOT NULL/DEFAULT certos) → `NOTIFY pgrst, 'reload schema'` → `COMMIT`. Sem POLICY nem TRIGGER (nada em auth/storage). Cabeçalho do arquivo: ACCEPTED-MD5 dos 5, ordem de deploy, travas (AccessExclusive curto em `modelos`, metadata-only no PG11+: HORÁRIO CALMO; 55P03/40P01 = nada mudou, rodar de novo), "banco ANTES do site".
- `_down` (NEUTRO): guarda 5 md5 ∈ {ANTES, DEPOIS} (senão `slm_down: … desfaca-a antes`), devolve os 5 textos ANTES (de `mig/antes/`), pós-condição = 5 ANTES + ACL. As COLUNAS e os valores FICAM. Cabeçalho avisa: **SITE primeiro** — site novo + banco neutro = TODO Salvar do Sheet recusa `header_campo_invalido: lacrado,molde`.
- `_down_drop`: exige os 5 no ANTES (senão `slm_down_drop: rode o 20261230110000_status_lacrado_molde_down antes`); se existe `lacrado = true` ou `molde IS NOT NULL` em alguma linha, exige `SET LOCAL app.confirmo_apagar_lacrado_molde = 'sim'` (senão `P0001`); então `ALTER TABLE public.modelos DROP COLUMN IF EXISTS lacrado, DROP COLUMN IF EXISTS molde`.

- [ ] **Step 1: gerador e textos ANTES (fora do git).** Em `.superpowers/sdd/2026-12-11-status-lacrado-molde/mig/`, salvar `antes/<função>.sql` com `psql "postgresql://postgres:postgres@127.0.0.1:54422/postgres" -At -c "SELECT pg_get_functiondef('<sig>'::regprocedure)"` (só SELECT). Escrever `gen.py` no molde da irmã (`raw[:-1]` tira o `\n` do psql; `assert texto.count(âncora) == N` para cada troca; `assert md5(antes) == ANTES da tabela`; DEPOIS = md5 do texto gerado; grava `md5.json` e os 3 SQL do repo; nunca editar os SQL à mão).
Run: `python3 .superpowers/sdd/2026-12-11-status-lacrado-molde/mig/gen.py .`
Expected: sai sem `AssertionError`; `md5.json` tem os 5 DEPOIS; `git status` mostra os 3 SQL novos.

- [ ] **Step 2: fonte única dos status + teste unit.** Criar `src/lib/status-planejamento.ts` (Interfaces acima) e `tests/unit/status-planejamento.test.ts`:
```ts
expect(STATUS_PLANEJAMENTO.map((s) => s.value)).toEqual(["em_planejamento", "planejado", "aprovado", "reprovado"]);
expect(STATUS_PLANEJAMENTO.map((s) => s.label)).toEqual(["Em planejamento", "Em desenvolvimento", "Aprovado", "Reprovado"]);
expect(rotuloStatusPlanejamento(null)).toBe("Em planejamento");
expect(rotuloStatusPlanejamento("  ")).toBe("Em planejamento");
expect(rotuloStatusPlanejamento("planejado")).toBe("Em desenvolvimento");
expect(rotuloStatusPlanejamento("em_revisao")).toBe("Em Revisao");
expect(statusLiberaOrdem("aprovado")).toBe(true); expect(statusLiberaOrdem("planejado")).toBe(true);
expect(statusLiberaOrdem("em_planejamento")).toBe(false); expect(statusLiberaOrdem(null)).toBe(false); expect(statusLiberaOrdem("reprovado")).toBe(false);
expect(statusAoEnviarOrdem("aprovado")).toBe("aprovado"); expect(statusAoEnviarOrdem("planejado")).toBe("planejado"); expect(statusAoEnviarOrdem("em_planejamento")).toBe("planejado");
```
Run: `npx vitest run tests/unit/status-planejamento.test.ts` → PASS.

- [ ] **Step 3: harness.** `tests/integration/slm-helpers.ts` no molde de `lanc-helpers.ts` (aplica/volta pulando se já viva; zera `transaction_timeout` e volta `lock_timeout` a 3 s ao sair). Gancho em `tests/integration/db.ts` logo DEPOIS do `LANC_TXN`: `if (process.env.SLM_TXN === "1") { … await aplicaSlm(client); }`.

- [ ] **Step 4: escrever os testes de integração (falham antes da migration).** `tests/integration/status-lacrado-molde.test.ts`, `describe.skipIf(!ehBancoLocal())`, tudo em `withTx` (o card de teste: `comoUsuario(c)` + modelo da `TENANT_TESTE` criado num `SAVEPOINT … RELEASE`, receita da T5 para o `rev`):
  1. `ANTES = texto da migration-fonte`: para cada uma das 5, `md5(prosrc)` vivo == md5 do corpo `AS $function$…$function$` da fonte da tabela (lê o arquivo); e `md5(pg_get_functiondef)` == ANTES.
  2. `ida: colunas`: `lacrado` `boolean`, `is_nullable='NO'`, default `false`; `molde` `text` nulável. Se a ida NÃO estava viva antes (`slmViva` falso), logo depois dela nesta txn todo card tem `lacrado = false` e `molde IS NULL` (se a cópia já tem a ida, confere só tipo/default — a QA pode ter gravado valores).
  3. `ida: 5 md5 = DEPOIS e atributos/ACL iguais aos de antes` (captura `proacl::text, prosecdef, provolatile, proconfig` antes de aplicar, compara depois); sem sobrecarga nova de `_exportar_produtos_core`.
  4. `ida idempotente`: `aplicarArquivo` 2× sem erro; md5 iguais.
  5. `guarda`: depois de `voltaSlmSePreciso`, altera o texto de `_relatorio_dim_sql` na txn (`CREATE OR REPLACE` do def vivo com 1 linha de comentário a mais) → a ida rejeita `/slm_dep: public\._relatorio_dim_sql/` (num `SAVEPOINT`) e nada muda: os md5 das outras 4 seguem os de antes da tentativa.
  6. `salvar_card_planejamento grava lacrado e molde`: `_header {lacrado:true, molde:"  M-123  "}` ⇒ `lacrado=true`, `molde='M-123'`; depois `{molde:"   "}` ⇒ `molde IS NULL`; `{lacrado:false}` ⇒ false.
  7. `lacrado inválido`: `{lacrado:null}`, `{lacrado:"sim"}`, `{lacrado:1}` ⇒ cada um `P0001 lacrado_invalido: esperado true ou false`, nada grava (nem chave válida do mesmo header).
  8. `header sem as chaves`: `{nome:"X"}` não mexe em `lacrado`/`molde` já gravados; chave desconhecida segue `header_campo_invalido`.
  9. `dashboards`: card `origem='revenda'`, `ordem_criacao_enviada=false`, `lancado=false`, sem CAD; com `status_planejamento` = `planejado` → conta no total "Desenvolvimento" de `_dashboard_colecao_core` (e o `dev` de `_dashboard_producao_core`); `aprovado` → MESMA contagem; `em_planejamento` e NULL → saem do Desenvolvimento e ficam no "Planejamento" (o total geral não muda). Compare pela diferença antes/depois de cada UPDATE (filtro de coleção própria do teste).
  10. `exportar: 3 colunas`: `exportar_produtos`/`_core` com `_campos = ['nome','status_planejamento','lacrado','molde']`, níveis `['1','2']`, 4 cards (um por status) + 1 com `lacrado=true, molde='M-9'`: valores `Em planejamento`/`Em desenvolvimento`/`Aprovado`/`Reprovado`, `Sim`/`Não`, `M-9`/`null`; em cada card, TODA linha do nível 2 tem os 3 valores IGUAIS aos do nível 1; chave `xpto` segue `exportar_campo_invalido`.
  11. `Relatório`: pela RPC usada em `tests/integration/relatorio-motor.test.ts`, eixo `etapa_planejamento` devolve os rótulos `Em desenvolvimento`/`Aprovado` (chave crua `planejado`/`aprovado`) — nunca "Planejado".
  12. `anti-drift SQL×TS`: os 4 rótulos devolvidos nos casos 10 e 11 == `rotuloStatusPlanejamento(valor)` de `src/lib/status-planejamento.ts`.
  13. `Replicar/Criar card do Plan. Tecido`: `pg_get_functiondef` de `_replicar_cards_plan_tecido_core` e `_plan_tecido_criar_card_core` não citam `lacrado` nem `molde` (nascem pelo DEFAULT).
  14. `travas da ida`: diferença de `pg_locks` (só as NOVAS depois do `aplicarArquivo`, receita R6): nenhuma relação dos schemas `auth`, `storage`, `realtime`; `modelos` em `AccessExclusiveLock`.
  15. `_down`: com a ida viva, devolve os 5 ANTES; `lacrado`/`molde` gravados FICAM; 2ª vez = no-op; texto desconhecido = recusa `slm_down:`.
  16. `_down_drop`: sem o `_down` recusa `/rode o 20261230110000_status_lacrado_molde_down antes/`; depois do `_down`, com `lacrado=true` em algum card recusa sem a GUC; com `SET LOCAL app.confirmo_apagar_lacrado_molde='sim'` as 2 colunas somem.
  17. `LIFO`: com a ida viva, recusam (P0001, nada muda) `supabase/rollback/20261221120000_fechamento_travas_down.sql`, `20261103120000_mod_kanban_colecao_down.sql`, `20261226100000_exportar_lancamento_down.sql`, `20261219120000_relatorio_export_colaboradores_down.sql` — cada um num `SAVEPOINT` próprio.
Run: `npx vitest run tests/integration/status-lacrado-molde.test.ts --no-file-parallelism`
Expected: FAIL (arquivo da migration ausente ou valores ainda velhos) — exceto o caso 1, que já passa.

- [ ] **Step 5: gerar a migration e rodar os testes.** Rodar o `gen.py` (Step 1) e repetir o Run do Step 4.
Expected: PASS nos 17. Se o caso 3 acusar md5 DEPOIS ≠ `md5.json`, o texto gerado não está no formato do `pg_get_functiondef` — corrigir o gerador, nunca o SQL.

- [ ] **Step 6: espelho do catálogo do Exportar (TS) + Visão Geral só leitura.** Em `src/lib/integracao/campos-export.ts` inserir `{ key: "status_planejamento", rotulo: "Status", soVariante: false, grupo: "Fluxo" }` e `{ key: "lacrado", rotulo: "Lacrado", soVariante: false, grupo: "Fluxo" }` logo ANTES de `status_kanban`, e `{ key: "molde", rotulo: "Molde", soVariante: false, grupo: "Fluxo" }` logo ANTES de `data_desenho_tecnico`; atualizar o comentário de contagem (58 campos). Em `src/lib/exportar/colunas-editaveis.ts`, entradas explícitas `ro("status_planejamento","derivado")`, `ro("lacrado","derivado")`, `ro("molde","derivado")`. Atualizar `tests/unit/campos-export.test.ts`: 55→58; visíveis 54→57; `catalogo.size` = visíveis + 1 (`foto`); a asserção `keys.slice(-16, -4)` passa a esperar `["status_planejamento","lacrado","status_kanban","lancado","lancamento","status_cq","direcionamento","molde","data_desenho_tecnico","data_piloto","data_aprovacao","data_lancamento","custo_previsto","custo_real","mao_obra_total"]` (= `keys.slice(-19, -4)`); a lista de "o resto não declara `niveis`" não muda; novo `it`:
```ts
for (const k of ["status_planejamento", "lacrado", "molde"]) {
  const c = CAMPO_EXPORT_BY_KEY.get(k)!;
  expect(c.grupo, k).toBe("Fluxo"); expect(c.soVariante, k).toBe(false); expect(c.niveis, k).toBeUndefined();
  expect(EDITAVEL_BY_KEY.get(k)!.editavel, k).toBe(false);
}
```
Rodar `npx vitest run tests/unit/campos-export.test.ts tests/unit/export*.test.ts tests/unit/exportar-*.test.ts` e ajustar SÓ contagens/ordens que mudaram por causa das 3 chaves (nenhuma outra expectativa).

- [ ] **Step 7: pinos que leem a definição mais nova/viva.**
  - `tests/unit/salvar-card-nucleo.test.ts` (bloco "_header só leva colunas da lista fechada"): trocar o caminho fixo `20261203110000_colaboradores_rpc.sql` pela migration MAIS NOVA que contém `CREATE OR REPLACE FUNCTION public.salvar_card_planejamento` (mesma técnica do `migracaoMaisNova` de `campos-export.test.ts`) e acrescentar `expect(permitidas.has("lacrado")).toBe(true); expect(permitidas.has("molde")).toBe(true);`.
  - `tests/integration/exportar-lancamento.test.ts:49`: o filtro passa a tirar também `status_planejamento`, `lacrado`, `molde` (`CATALOGO_ANTES` segue com 54).

- [ ] **Step 8: volta/LIFO no harness.** Chamar `await voltaSlmSePreciso(c)` ANTES de aplicar cada inverso que a ida faz recusar, nos chamadores existentes: `tests/integration/fechamento-travas.test.ts` (`DOWN3`, `DOWN3_DROP`), `fechamento-fix-revisao.test.ts` (`DOWN120`), os testes da Mod T3 que aplicam `MOD_DOWN`/`MOD_DOWN_DROP` (`mod-3-*`, e `mod-1/2` onde chamam `voltaLancamentoSePreciso` antes dos `_down_drop` — mesma linha), `urgc-r9-kanban.test.ts` (`MOD3_DOWN`), `bk-f2-opcoes-colecao.test.ts:355-359`, `keywords-leitura-helpers.ts` (antes do `EQUIPE_LEITURA_DOWN`). Onde um teste compara o md5 vivo dos Dashboards com o `depois` pinado em `mod-3-dados.ts` (`e216…`/`2faa…`) com a ida possivelmente viva, usar `md5SlmSucessor`.
Run (3 configurações, cópia QUIETA, `--no-file-parallelism`), nas suites: `status-lacrado-molde`, `fechamento-travas`, `fechamento-fix-revisao`, `mod-1-gates`, `mod-2-regras`, `mod-3-kanban-colecao`, `urgc-r9-kanban`, `bk-f2-opcoes-colecao`, `keywords-produto`, `equipe-leitura-relatorio-export`, `exportar-lancamento`, `exportar-dados`, `exportar-produto-fluxo`, `relatorio-motor`, `relatorio-catalogo`, `salvar-card-planejamento`, `dashboards-fonte-unica`, `leves-l4-dashboards-otb`:
  (a) código-BASE (commit anterior à T1, via `git archive` num rascunho do scratchpad com `node_modules` por symlink); (b) código novo sem gancho; (c) código novo com `SLM_TXN=1`.
Expected: por NOME do teste, 0 falhas novas em (b) e em (c) contra (a).
⚠️ Em (b) a cópia NÃO tem a ida: teste de integração que importa `CAMPOS_EXPORT` e manda TODAS as chaves ao `_exportar_produtos_core`/`exportar_produtos` passa a receber `exportar_campo_invalido: status_planejamento`. Conserto: esse teste chama `await aplicaSlm(c)` antes (ou tira as 3 chaves quando `!(await slmViva(c))`). Procure com `grep -ln "CAMPOS_EXPORT" tests/integration`.

- [ ] **Step 9: documentação do deploy.** `CLAUDE.md`, no fim do parágrafo "Lançamento configurável" da invariante 14, um parágrafo novo "Status/Lacrado/Molde (`20261230110000`)": o que a ida faz, os 5 md5 ANTES/DEPOIS, banco ANTES do site, ⚠️ SITE antes do `_down` (header_campo_invalido), volta LIFO = SITE → `20261230110000_down` → `20261230100000_down` → …, e os 4 inversos antigos que recusam com ela viva (`20261221120000_down`, `20261103120000_down`, `20261226100000_down`, `20261219120000_down`), gancho `SLM_TXN=1`/`voltaSlmSePreciso`. `kit-notas.md` (fora do git): Passo 0 (SQL só-leitura dos 5 md5 + `lacrado`/`molde` ausentes em `information_schema.columns`), ida = `20261230100000` → `20261230110000` → SITE, travas/horário, volta, `_down_drop` com a GUC.

- [ ] **Step 10: verificação e commit.**
Run: `npx vitest run tests/unit` (espera 26 falhas, as da linha de base) ; `npm run build` ; `npx tsc --noEmit`.
```bash
git add supabase/migrations/20261230110000_status_lacrado_molde.sql supabase/rollback/20261230110000_status_lacrado_molde_down.sql supabase/rollback/20261230110000_status_lacrado_molde_down_drop.sql src/lib/status-planejamento.ts tests/integration/slm-helpers.ts tests/integration/status-lacrado-molde.test.ts tests/unit/status-planejamento.test.ts
git commit --only <os acima + todo arquivo modificado nos Steps 3, 6, 7, 8, 9> -m "feat(banco): Status aprovado, Lacrado e Molde em modelos (20261230110000) + espelho do Exportar

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Front — seção 1 (Status com 4 opções + Lacrado), gate da Ordem, Duplicar, auditoria e Armário

**Files:**
- Modify: `src/components/planejamento/modelo-shared.ts`, `src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx`, `src/components/planejamento/PlanejamentoDetail.tsx` (gate + payload do Enviar), `src/components/planejamento/planejamento-detail/helpers.ts`, `src/lib/audit-legivel.ts`, `src/components/armario/VariantesDialog.tsx`, `tests/e2e/forms.spec.ts`.
- Test: `tests/unit/planejamento-info-gerais.test.ts`, `tests/unit/planejamento-detail-helpers.test.ts`, `tests/unit/planejamento-draft.test.ts`, `tests/unit/audit-legivel.test.ts`, `tests/unit/armario-variantes-dialog.test.ts`, `tests/unit/produto-grade-edicao-aba.test.ts:122`, `tests/unit/produto-grade-salvar.test.ts:642`.

**Interfaces:**
- Consumes: `src/lib/status-planejamento.ts` (T1).
- Produces: `STATUS_OPTS` = os 4 de `STATUS_PLANEJAMENTO`, na mesma ordem, com `tone`/`border`: `em_planejamento` warning `border-l-amber-500`; `planejado` info `border-l-sky-500`; `aprovado` success `border-l-emerald-500`; `reprovado` danger `border-l-red-500` (índice 0 segue `em_planejamento`: `statusMeta` cai nele). `Draft.lacrado: boolean` (`emptyDraft` = `false`; `draftFromModeloRow` = `data.lacrado === true`), classificado em `CAMPOS_SO_PLANEJAMENTO_DRAFT`.

- [ ] **Step 1: testes que falham.**
  - `planejamento-info-gerais.test.ts`, novo `it("L1 = Status · Lacrado · Estilista · Origem; Lacrado Não/Sim na trava do Status")`: a fonte de `InfoGeraisSecao.tsx` tem a grade `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`; o rótulo `Lacrado` vem entre `Status` e o `FieldSelect` do Estilista; o Select do Lacrado fica DENTRO do `<fieldset disabled={planBloqueado}>` do Status E recebe `disabled={planBloqueado}`; `data-colab-path="lacrado"` num `div` em volta do Select (convenção do `DevEquipeSection`: o seletor de presença ignora o `button` do Radix); itens `Não`/`Sim`.
  - `planejamento-detail-helpers.test.ts`: a lista literal de `CAMPOS_SO_PLANEJAMENTO_DRAFT` (~:514) ganha `"lacrado"`; "toda chave de emptyDraft() está em EXATAMENTE uma das 3 listas" segue verde; `camposParaDuplicar({ ...emptyDraft(), lacrado: true }).lacrado === false`; `rotuloConflitoPlan("lacrado") === "Lacrado"`.
  - `planejamento-draft.test.ts`: `draftFromModeloRow({ lacrado: true }).lacrado === true`; `{}` ⇒ `false`; `emptyDraft().lacrado === false`.
  - Em `tests/unit/status-planejamento.test.ts`, `describe` novo sobre a FONTE de `PlanejamentoDetail.tsx`: contém `statusLiberaOrdem(draft.status_planejamento)`, `TEXTO_GATE_ORDEM` e `status_planejamento: statusAoEnviarOrdem(draft.status_planejamento)`; NÃO contém mais `status_planejamento: "planejado"` nem `Defina o Status como "Planejado"`; e `modelo-shared.ts` monta `STATUS_OPTS` de `STATUS_PLANEJAMENTO` (mesmos `value`/`label`, mesma ordem, índice 0 = `em_planejamento`).
  - `audit-legivel.test.ts`: `campoLabel("status_planejamento") === "Status"`, `campoLabel("lacrado") === "Lacrado"`, `campoLabel("molde") === "Molde"`; `valLegivel("status_planejamento","planejado",{}) === "Em desenvolvimento"`, `("status_planejamento","aprovado") === "Aprovado"`; `valLegivel("lacrado", true, {}) === "Sim"`, `false ⇒ "Não"`.
  - `armario-variantes-dialog.test.ts`: `PLANEJAMENTO_ROTULO.aprovado === "Aprovado"`, `.planejado === "Em desenvolvimento"`, `.em_planejamento === "Em planejamento"`.
Run: `npx vitest run tests/unit/planejamento-info-gerais.test.ts tests/unit/planejamento-detail-helpers.test.ts tests/unit/planejamento-draft.test.ts tests/unit/audit-legivel.test.ts tests/unit/armario-variantes-dialog.test.ts` → FAIL.

- [ ] **Step 2: implementar.**
  - `modelo-shared.ts`: `STATUS_OPTS` derivado de `STATUS_PLANEJAMENTO` + tons/bordas acima; `Draft.lacrado`, `emptyDraft`, `draftFromModeloRow`.
  - `InfoGeraisSecao.tsx`: L1 com 4 células (mobile 1 coluna); o Lacrado é `Select` `value={draft.lacrado ? "sim" : "nao"}` → `setDraftTracked((d) => ({ ...d, lacrado: v === "sim" }))`, rótulo "Lacrado", DENTRO do fieldset do Status.
  - `PlanejamentoDetail.tsx`: gate `if (!statusLiberaOrdem(draft.status_planejamento)) enviarBloqueios.push(TEXTO_GATE_ORDEM);` e payload do Enviar com `statusAoEnviarOrdem(draft.status_planejamento)`.
  - `helpers.ts`: `"lacrado"` em `CAMPOS_SO_PLANEJAMENTO_DRAFT`; `lacrado: "Lacrado"` em `ROTULO_CONFLITO_PLAN`; `camposParaDuplicar` devolve `lacrado: false`.
  - `audit-legivel.ts`: `CAMPO_LABEL` + `status_planejamento: "Status", lacrado: "Lacrado", molde: "Molde"`; em `valLegivel`, antes do ramo escalar: `campo === "status_planejamento"` ⇒ `rotuloStatusPlanejamento`; `campo === "lacrado"` e booleano ⇒ `Sim`/`Não` (os outros booleanos NÃO mudam).
  - `VariantesDialog.tsx`: `PLANEJAMENTO_ROTULO` montado de `STATUS_PLANEJAMENTO` (comentário: normalizado pela RPC; inclui `aprovado`).
  - Rótulos antigos nos testes de grade: `produto-grade-edicao-aba.test.ts:122` e `produto-grade-salvar.test.ts:642` passam a esperar `"Em desenvolvimento"`; `tests/e2e/forms.spec.ts:144-147` passa a usar `"Em planejamento"` (combobox) e `"Em desenvolvimento"` (opção) — o comentário avisa que o e2e roda contra a PRODUÇÃO e só casa depois do deploy.
Run: o mesmo do Step 1 + `npx vitest run tests/unit/produto-grade-*.test.ts` → PASS.

- [ ] **Step 3: verificação e commit.** `npx vitest run tests/unit` (26 da base) ; `npm run build` ; `npx tsc --noEmit`.
`git commit --only <arquivos da tarefa> -m "feat(planejamento): Status Em desenvolvimento/Aprovado + Lacrado na seção 1; Ordem aceita Aprovado

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

---

### Task 3: Front — seção "Modelista" (lista de modelistas + Molde) e Equipe sem modelista

**Files:**
- Create: `src/components/planejamento/planejamento-detail/ficha/secoes/ModelistaSecao.tsx`, `tests/unit/modelista-secao.test.tsx`.
- Modify: `src/lib/equipe/colaboradores.ts`, `src/components/planejamento/planejamento-detail/ficha/secoes/DevEquipeSection.tsx`, `src/components/planejamento/planejamento-detail/ficha/selos-secoes.ts`, `src/components/planejamento/planejamento-detail/comprado.ts`, `src/components/planejamento/modelo-shared.ts`, `src/components/planejamento/planejamento-detail/helpers.ts`, `src/components/planejamento/PlanejamentoDetail.tsx`.
- Test: `tests/unit/planejamento-selos-secoes.test.ts`, `tests/unit/equipe-dev-section.test.ts`, `tests/unit/equipe-colaboradores.test.ts`, `tests/unit/equipe-merge.test.ts`, `tests/unit/planejamento-detail-helpers.test.ts`, `tests/unit/planejamento-draft.test.ts`.

**Interfaces:**
- Consumes: `Draft.colaboradores`, `LinhaColaborador`, `novoIdLinhaColaborador`, `reindexarColaboradores`, `numeroPorTipo`, `useColaboradoresTodos` (exportado de `DevEquipeSection.tsx`), `FieldSelect`, `AvisoCamposDev`.
- Produces:
  - `colaboradores.ts`: `TIPO_MODELISTA = "modelista"`; `ehLinhaModelista(l: Pick<LinhaColaborador,"tipo">): boolean` (tipo aparado == `modelista`); `pilotosCompletos(linhas): boolean` (≥1 piloteiro com pessoa e TODA linha de piloteiro com data); `equipeCompleta` mantém o comportamento (= modelista com pessoa && `pilotosCompletos`).
  - `Draft.molde: string` (`""` = vazio; `draftFromModeloRow` = `data.molde ?? ""`), classificado em `CAMPOS_DEV_DRAFT`.
  - `SecaoSheetKey` ganha `"modelista"`; `ORDEM_SECOES_SHEET` = `info, desenvolvimento, modelista, codigos, …`; `CONDICOES_SECAO_SHEET.desenvolvimento = ["piloteiro_definido","data_desenho_tecnico","data_aprovacao"]`, `.modelista = ["modelista_definido"]`; `EntradaSelosSheet` ganha `modelistaCompleto: boolean` e `modelistaVazia: boolean`; `selosSecoesSheet` devolve `modelista` = `seloDeSecao(modelistaVazia, requisito, completo ? {ok,"completa"} : {muted,"faltam dados"})`.
  - `ModelistaSecao(props: { draft: Draft; setDraftTracked: Dispatch<SetStateAction<Draft>>; bloqueado: boolean; linhasEmConflito?: ReadonlySet<string> })`.

**Regras:**
- As 2 seções mexem na MESMA `draft.colaboradores` (estado COMPLETO no Salvar, merge por linha `colaboradores:{id}` intacto). Equipe = `linhas.filter((l) => !ehLinhaModelista(l))`; Modelista = as de `tipo` modelista. "Adicionar modelista" acrescenta `{ id: novoIdLinhaColaborador(), tipo: "modelista", colaborador_id: null, data: null, ordem }` no FIM da lista inteira e reindexa; Remover tira pelo `id`.
- `DevEquipeSection`: o Select de tipo NÃO oferece `modelista` (nem dos fixos, nem de linha); o texto vazio vira "Ninguém na equipe ainda. Use “Adicionar” para incluir piloteiro ou outro tipo."
- `ModelistaSecao`: 1 bloco por linha (`data-colab-path={`colaboradores:${id}`}`, borda âmbar se em conflito), rótulo `numeroPorTipo` ("Modelista 1", "Modelista 2"), `FieldSelect` "Colaborador" só com `colaboradores.tipo === "modelista"` (+ a pessoa já escolhida, como na Equipe) e `disabled={bloqueado}` explícito; botão "Adicionar modelista"; campo **Molde** (`Input`, rótulo "Molde", `data-colab-path="molde"`) no fim.
- `PlanejamentoDetail.tsx`: `vis.modelista = vis.desenvolvimento && equipeVisivel(campoVisivelDev)` (revenda segue a chave `equipe` do Fluxo de Revenda); render logo depois da seção Desenvolvimento, `<Secao id="modelista" titulo="Modelista" numero={numeros.modelista} selo={seloDe("modelista")} defaultOpen={false}>` com `<AvisoCamposDev motivo={motivoTravaDev} />` e `<fieldset disabled={devBloqueado} className="contents">` (mesma trava da Equipe); entradas do selo: `modelistaCompleto` = alguma linha modelista com pessoa; `modelistaVazia` = nenhuma linha modelista e Molde vazio; `desenvolvimentoVazia` passa a ignorar as linhas de modelista.
- `comprado.ts` `desenvolvimentoCompleto`: a parte da equipe usa `pilotosCompletos` (a modelista sai do selo do Desenvolvimento).
- `helpers.ts`: `"molde"` em `CAMPOS_DEV_DRAFT`; `aplicarRegrasCamposDev` (com `podeEditarDev`) põe `out.molde = textoOuNull(draft.molde.trim())`; `normalizarDraftSalvo` ecoa `molde: textoOuNull(d.molde.trim()) ?? ""`; `camposParaDuplicar` COPIA o Molde (exceção ao laço de `CAMPOS_DEV_DRAFT`, como `observacoes_gerais`) já aparado (`textoOuNull(...)`); `ROTULO_CONFLITO_PLAN.molde = "Molde"`.

- [ ] **Step 1: testes que falham.**
  - `planejamento-selos-secoes.test.ts`: numeração com `["info","desenvolvimento","modelista","codigos"]` visíveis = `{info:1, desenvolvimento:2, modelista:3, codigos:4}`; a numeração do conjunto completo (o `it` de :20-27) ganha `modelista` em 3 e renumera; `CONDICOES_SECAO_SHEET.modelista` = `["modelista_definido"]` e `desenvolvimento` NÃO contém `modelista_definido`; selo `modelista`: vazia sem requisito ⇒ `undefined`; `modelistaCompleto` ⇒ `{tone:"ok",texto:"completa"}`; requisito `modelista_definido` exigido e não satisfeito ⇒ `tone: "warn"`.
  - `equipe-colaboradores.test.ts`: `ehLinhaModelista({tipo:" modelista "}) === true`; `pilotosCompletos` (1 piloteiro com pessoa e data ⇒ true; piloteiro sem data ⇒ false; só modelista ⇒ false); `equipeCompleta` igual a antes.
  - `equipe-dev-section.test.ts`: com linhas `[modelista c1, piloteiro p1]` renderiza só o bloco do piloteiro; as opções de tipo não incluem "Modelista".
  - `modelista-secao.test.tsx` (render): só as linhas de modelista aparecem; "Adicionar modelista" chama `setDraftTracked` e a lista resultante = a original + 1 linha `tipo:"modelista"` no FIM, com `ordem` reindexada (as linhas de piloteiro intactas); Remover tira só aquela; o input Molde tem `data-colab-path="molde"` e grava `draft.molde`; com `bloqueado` o `FieldSelect` e o botão ficam desabilitados; linha em conflito ganha `data-conflito="true"`.
  - `planejamento-detail-helpers.test.ts`: `CAMPOS_DEV_DRAFT` contém `"molde"`; `aplicarRegrasCamposDev({...d}, {...d, molde:"  M1 "}, {podeEditarDev:true, refEditavel:false}).molde === "M1"`; `molde:"   "` ⇒ `null`; sem `podeEditarDev` ⇒ sem a chave; `camposParaDuplicar({...emptyDraft(), molde:" M1 "}).molde === "M1"`; `normalizarDraftSalvo({...emptyDraft(), molde:" M1 "}).molde === "M1"`; `rotuloConflitoPlan("molde") === "Molde"`.
  - `planejamento-draft.test.ts`: `draftFromModeloRow({ molde: "M-1" }).molde === "M-1"`; `{}` ⇒ `""`.
  - `equipe-merge.test.ts`: base com `[modelista A, piloteiro B]`; EU troco a pessoa do modelista A, o SERVIDOR troca a data do piloteiro B ⇒ o merge por linha adota as duas mudanças sem conflito (a lista da Modelista e a da Equipe são a mesma lista).
  - Em `tests/unit/modelista-secao.test.tsx`, `describe` sobre a FONTE de `PlanejamentoDetail.tsx`: `vis.modelista` usa `equipeVisivel(campoVisivelDev)`; a seção `id="modelista"` vem DEPOIS de `id="desenvolvimento"` e ANTES de `id="codigos"`; está dentro de `<fieldset disabled={devBloqueado}`.
Run: `npx vitest run tests/unit/planejamento-selos-secoes.test.ts tests/unit/equipe-colaboradores.test.ts tests/unit/equipe-dev-section.test.ts tests/unit/modelista-secao.test.tsx tests/unit/planejamento-detail-helpers.test.ts tests/unit/planejamento-draft.test.ts tests/unit/equipe-merge.test.ts` → FAIL.

- [ ] **Step 2: implementar** conforme Interfaces/Regras. Rodar o mesmo comando → PASS. Rodar também `npx vitest run tests/unit/planejamento-*.test.ts tests/unit/equipe-*.test.ts tests/unit/salvar-card-nucleo.test.ts` (o anti-drift do `c_header_ok`, já repontado na T1, tem de aceitar `molde`).

- [ ] **Step 3: verificação e commit.** `npx vitest run tests/unit` (26 da base) ; `npm run build` ; `npx tsc --noEmit`.
`git add src/components/planejamento/planejamento-detail/ficha/secoes/ModelistaSecao.tsx tests/unit/modelista-secao.test.tsx` e `git commit --only <arquivos da tarefa> -m "feat(planejamento): seção Modelista (modelistas + Molde); Equipe sem o tipo modelista

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

---

### Task 4: Front — filtros (Planejamento e Desenvolvimento) + Manual + nota do Sheet no CLAUDE.md

**Files:**
- Create: `src/lib/filtros-status-lacrado-molde.ts`, `tests/unit/filtros-status-lacrado-molde.test.ts`, `tests/unit/manual-status-lacrado-molde.test.ts`.
- Modify: `src/routes/_authenticated/criacao.planejamento.tsx`, `src/routes/_authenticated/criacao.desenvolvimento.tsx`, `src/lib/manual/conteudo/criacao.ts`, `src/lib/manual/conteudo/outros.ts`, `src/lib/manual/conteudo/financeiro-dashboard.ts`, `CLAUDE.md` (seção "Sheet unificado do Planejamento").

**Interfaces:**
- Consumes: `STATUS_OPTS` (T2), `statusPlanejamentoEfetivo` (T1), `Draft.lacrado`/`molde` (T2/T3).
- Produces (`src/lib/filtros-status-lacrado-molde.ts`, puro):
  - `OPCOES_LACRADO = [{ id: "sim", nome: "Sim" }, { id: "nao", nome: "Não" }]`; `chaveLacrado(v: boolean | null | undefined): "sim" | "nao"`.
  - `opcoesMolde(modelos: readonly { molde?: string | null }[]): { id: string; nome: string }[]` — valores aparados, distintos, sem vazio, ordenados com `localeCompare(…, "pt-BR")`.
  - `passaStatusLacradoMolde(m: { status_planejamento?: string | null; lacrado?: boolean | null; molde?: string | null }, f: { status: string[]; lacrado: string[]; molde: string[] }): boolean` — lista vazia = não filtra; status pelo `statusPlanejamentoEfetivo`; Molde pelo valor aparado (card sem Molde nunca passa num filtro de Molde não vazio).

**Regras:**
- Planejamento: o `select` de `modelos-planejamento` ganha `lacrado, molde` (inserir DEPOIS de `status_planejamento`, sem tocar a sequência `subcategoria2_id, status_planejamento, fotos_modelo` que o `produto-grade-toggle` proíbe); filtros novos "Lacrado" (`useFilterState("planejamento","Lacrado",[])`, `OPCOES_LACRADO`) e "Molde" (`useFilterState("planejamento","Molde",[])`, `opcoesMolde(modelos)`), logo depois de "Status"; o filtro "Status" existente passa a usar `passaStatusLacradoMolde` (o card com status NULL entra em "Em planejamento", como a tela o mostra). Cada `onChange` passa pelo `guarda.proteger` como os vizinhos.
- Desenvolvimento: o `select` de `modelos-desenvolvimento` ganha `status_planejamento, lacrado, molde`; filtros novos "Status (Planejamento)" (`useFilterState("desenvolvimento","Status (Planejamento)",[])`, opções `STATUS_OPTS` — **nome próprio porque o filtro "Status" desta tela é a coluna do KANBAN** e o estado persistido é por rótulo), "Lacrado" e "Molde", logo depois de "Explosão".
- Manual (`criacao.ts`): verbete `status` da seção `info` lista as 4 opções e diz que "Em desenvolvimento" e "Aprovado" liberam o "Enviar Ordem de Criação"; verbete novo `lacrado` (Sim/Não, nasce Não, sinal para o PCP começar, não trava nada, aparece no filtro e no Exportar); a seção `desenvolvimento` perde o verbete `modelista` e o texto de equipe diz "piloteiro ou outro tipo"; seção NOVA `modelista` (título "Modelista") com os verbetes `modelistas` (2+ permitidos; mesma trava da Equipe; card de revenda segue a visibilidade da Equipe) e `molde` (texto livre; vazio = sem molde; Duplicar copia, Replicar nasce vazio); o verbete de filtros das telas Planejamento e Desenvolvimento cita Status/Lacrado/Molde (no Desenvolvimento, "Status (Planejamento)"). `outros.ts` (Exportar): as colunas Status (nomes da tela), Lacrado (Sim/Não) e Molde, só leitura, no grupo Fluxo, repetidas na linha de cor. `financeiro-dashboard.ts` (Relatório): o eixo "Etapa (Planejamento)" mostra Em planejamento/Em desenvolvimento/Aprovado/Reprovado.
- `CLAUDE.md`, "Sheet unificado do Planejamento": 1 parágrafo — Status (4 opções; `planejado` = "Em desenvolvimento"; `aprovado` libera a Ordem e o Enviar não rebaixa), Lacrado (`modelos.lacrado`, trava do Status), seção Modelista sobre a mesma `draft.colaboradores` (Equipe sem o tipo), Molde (`modelos.molde`, trava do Dev), fonte única `src/lib/status-planejamento.ts` ⇄ os 2 CASE do SQL (anti-drift no `status-lacrado-molde.test.ts`).

- [ ] **Step 1: testes que falham.**
  - `filtros-status-lacrado-molde.test.ts`:
```ts
expect(opcoesMolde([{ molde: " B-2 " }, { molde: "A-1" }, { molde: "" }, { molde: "   " }, { molde: null }, { molde: "A-1" }]))
  .toEqual([{ id: "A-1", nome: "A-1" }, { id: "B-2", nome: "B-2" }]);
expect(chaveLacrado(true)).toBe("sim"); expect(chaveLacrado(null)).toBe("nao");
const f = (o: Partial<{ status: string[]; lacrado: string[]; molde: string[] }>) => ({ status: [], lacrado: [], molde: [], ...o });
expect(passaStatusLacradoMolde({ status_planejamento: null }, f({ status: ["em_planejamento"] }))).toBe(true);
expect(passaStatusLacradoMolde({ status_planejamento: "aprovado" }, f({ status: ["planejado"] }))).toBe(false);
expect(passaStatusLacradoMolde({ lacrado: true }, f({ lacrado: ["sim"] }))).toBe(true);
expect(passaStatusLacradoMolde({ lacrado: false }, f({ lacrado: ["sim"] }))).toBe(false);
expect(passaStatusLacradoMolde({ molde: " A-1 " }, f({ molde: ["A-1"] }))).toBe(true);
expect(passaStatusLacradoMolde({ molde: null }, f({ molde: ["A-1"] }))).toBe(false);
expect(passaStatusLacradoMolde({}, f({}))).toBe(true);
```
  - No mesmo arquivo, `describe` sobre a FONTE das 2 rotas: Planejamento — o select contém `lacrado, molde`; existem `useFilterState("planejamento", "Lacrado"` e `"Molde"`; o filtro usa `passaStatusLacradoMolde`. Desenvolvimento — o select contém `status_planejamento`, `lacrado` e `molde`; existem `useFilterState("desenvolvimento", "Status (Planejamento)"`, `"Lacrado"` e `"Molde"`; o `useFilterState("desenvolvimento", "Status"` do kanban continua.
  - `manual-status-lacrado-molde.test.ts` (padrão de `manual-lancamentos.test.ts`): a seção `info` tem o verbete `lacrado` e o `status` cita "Em desenvolvimento" e "Aprovado"; existe a seção `modelista` com os verbetes `modelistas` e `molde`; a seção `desenvolvimento` não tem mais o verbete `modelista`; o Exportar cita "Lacrado" e "Molde"; o Relatório cita "Em desenvolvimento".
Run: `npx vitest run tests/unit/filtros-status-lacrado-molde.test.ts tests/unit/manual-status-lacrado-molde.test.ts` → FAIL.

- [ ] **Step 2: implementar** conforme Interfaces/Regras. Mesmo comando → PASS; rodar também `npx vitest run tests/unit/manual-*.test.ts tests/unit/colecao-rotulo-antidrift.test.ts tests/unit/produto-grade-toggle.test.ts`.

- [ ] **Step 3: verificação e commit.** `npx vitest run tests/unit` (26 da base) ; `npm run build` ; `npx tsc --noEmit`.
`git add src/lib/filtros-status-lacrado-molde.ts tests/unit/filtros-status-lacrado-molde.test.ts tests/unit/manual-status-lacrado-molde.test.ts` e `git commit --only <arquivos da tarefa> -m "feat(filtros): Status, Lacrado e Molde no Planejamento e no Desenvolvimento + Manual

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

---

## Riscos e decisões para o controlador

- **Ordem do deploy:** banco (`20261230100000` → `20261230110000`) ANTES do site. Site novo + banco velho = o Salvar do Sheet recusa (`header_campo_invalido`), o Duplicar falha (coluna inexistente) e as 2 telas quebram no `select`. Site velho + banco novo = inofensivo. **Volta: SITE primeiro**, depois `20261230110000_down` (site novo + `_down` = mesmo `header_campo_invalido`).
- **Trava:** `ADD COLUMN` em `modelos` = AccessExclusive por instantes (metadata-only): horário calmo, `lock_timeout 1500ms`, 55P03/40P01 = rodar de novo. Sem POLICY/TRIGGER ⇒ nada em auth/storage (o caso 14 da T1 mede).
- **Passo 0 do kit:** conferir na produção os 5 md5 ANTES da tabela da T1 (a cópia está atrás da produção; provado só pelo texto do repo). Divergiu = a ida recusa inteira (falha segura) e o gerador roda de novo sobre o texto da produção.
- **Aplicar na cópia para a prévia 5190** fica com o controlador — e é PRÉ-REQUISITO da QA a partir da T2: sem a ida na cópia, o Salvar do Sheet na 5190 manda `lacrado` e recebe `header_campo_invalido` (o mesmo "site novo + banco velho", só que na prévia), e as 2 telas quebram no `select` de `lacrado`/`molde` desde a T4. Depois de aplicada, as suites de Mod/Fechamento/Exportar dependem do `voltaSlmSePreciso` (Step 8 da T1).
- **Fora do escopo (achado):** o filtro "Modelista" do Desenvolvimento lê a coluna LEGADA `modelos.modelista_id`, que a equipe dinâmica não atualiza mais (hoje bate com a filha porque o backfill é recente; cards novos/editados vão divergir). Não está no desenho; vale uma linha na fila do dono.
- **E2E:** `tests/e2e/forms.spec.ts` roda contra a PRODUÇÃO: com os rótulos novos ele só passa depois do deploy.

## Self-review

- Cobertura do desenho: decisões 1–2 (T1 SQL + T2 gate/rótulos), 3 (T1 coluna + T2 Lacrado + Duplicar), 4 (T3), 5 (T1 coluna + T3 Molde/Duplicar; Replicar fixado no caso 13), 6 (T4), 7 (T1 SQL + espelho TS/Visão Geral), 8 (T1 `_relatorio_dim_sql`), 9 (T4 Manual), 10 (T2 auditoria + rótulos de conflito em T2/T3). "Fora" respeitado (nada em Integração, Importar, kanban, Dashboard de Lacrado).
- Nomes cruzados conferidos: `statusLiberaOrdem`/`statusAoEnviarOrdem`/`TEXTO_GATE_ORDEM`/`rotuloStatusPlanejamento`/`statusPlanejamentoEfetivo` (T1 → T2/T4), `ehLinhaModelista`/`pilotosCompletos` (T3), `passaStatusLacradoMolde`/`opcoesMolde`/`OPCOES_LACRADO` (T4), chaves do Exportar `status_planejamento`/`lacrado`/`molde` (T1 SQL = T1 TS).
- Review Focus: os 5 itens têm teste na tarefa dona (T1 casos 6–9, T2 Enviar, T3 helpers/merge, T4 `opcoesMolde`).
