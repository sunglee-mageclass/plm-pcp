# Hierarquia de foto — Plano de construção (Deploy A)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Toda tela e impressão interna que mostra a foto de um produto escolhe a foto pela MESMA regra — foto do modelo > croqui > desenho técnico > referência (vazio pula para a próxima) — a partir de UMA função (`fotoPrincipal`), com as 2 exceções do dono (foto por COR segue a da cor; card/picker/OC de Produto Acabado/Importado mostram a foto do PRÓPRIO produto e caem para a hierarquia do espelho), PDF pela imagem-irmã `.jpg`, OC de PI lendo o bucket certo, e um anti-drift que pega tela nova montando a ordem à mão. Integração/API/Gerar JSON/Exportar (coluna Foto) continuam só com a foto do modelo (decisão A do dono, 17/dez).

**Architecture:** `src/lib/foto-principal.ts` (já existe, já na ordem do dono) vira a ÚNICA porta: ganha `fontesDeProduto` (PA/PI) e `fontesDaVaga` (Plan. Tecido) e um hook `useFotoUrl` (assina a irmã `.jpg` quando o caminho é PDF). Os componentes compartilhados (`ModeloResumoFoto`, `ModeloFotoHover*`, `ModeloThumb`, `EtapaPlCard`) deixam de receber uma LISTA montada pelo chamador e passam a receber as 4 colunas cruas (`FontesFoto`) ou um caminho já escolhido por helper — a regra mora dentro do componente. Cada SELECT que alimenta uma foto pede as 4 colunas. **Sem migration** (opção A, recomendada): as funções SQL que escolhem foto não mudam (o TS tem as colunas cruas onde importa; residual documentado no desenho §3.2); a opção B (migration `20261231380000`) fica como tarefa OPCIONAL no fim, só se o dono a escolher.

**Tech Stack:** TypeScript/React (Vite), TanStack Query, Supabase Storage (bucket `modelos`), Vitest (unit; integração SÓ se B), pdf.js (irmã já existe, 55º).

**Spec:** `docs/superpowers/specs/2026-12-17-foto-hierarquia-design.md` + leitura conferida `.superpowers/sdd/2026-12-17-foto-hierarquia/leitura-conferente.md`. Molde: `docs/superpowers/plans/2026-12-17-loss-tecido.md`.

## Global Constraints

- **Banco: SÓ a cópia local** `postgresql://postgres:postgres@127.0.0.1:54422/postgres`, e SÓ para `SELECT` (medições) — este plano não tem migration (salvo T8 opcional). **NUNCA** `/tmp/dburl.txt`, `~/.sistrama/producao-db-url`, `.env` do repo, produção. Nunca `\i` dentro de `BEGIN…ROLLBACK`.
- **Vitest:** `DATABASE_URL` local fixada e **caminho LITERAL** do arquivo: `DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres" npx vitest run tests/unit/<arquivo>.test.ts`; integração (só T8) **um arquivo por vez** com `--no-file-parallelism` e a cópia quieta. Unit inteiro = **baseline de 20 falhas em 6 arquivos** (`armario-montagem` 13, `insumos-padrao` 1, `integracao-tela-fonte` 2, `modularidade-f2-puras` 1, `plan-tecido-distribuicao-fonte` 2, `ui-padroes-antidrift` 1) — nenhuma falha nova; `armario-montagem` muda nesta frente (T3) mas os 13 vermelhos pré-existentes NÃO são desta frente — anotar quais ficam.
- **Build/tsc:** antes de cada commit `npm run build` (vite não roda tsc) e `npx tsc --noEmit` sem erro novo (hoje 0).
- **Git:** branch `grade/e1-grade-unica` na worktree `.claude/worktrees/grade-e1`; **`git commit --only <arquivos>`** (nunca `git add -A`, nunca `git stash`); trailer em TODO commit: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Arquivo novo: `git add <esse arquivo>` antes do `--only`. ⚠️ A worktree pode ter alterações alheias NÃO commitadas (`git status --short` antes de começar): `--only` leva TODO hunk pendente do arquivo — antes de cada commit, `git diff -- <arquivo>` e PARE se aparecer hunk que não é desta frente.
- **Fonte única:** NENHUM arquivo fora de `src/lib/foto-principal.ts` compara/ordena `fotos_modelo`/`croqui_url`/`desenho_tecnico_url`/`fotos_referencia` para escolher foto; os componentes compartilhados recebem `FontesFoto` (objeto) ou `string` (caminho escolhido por helper). Lista branca do anti-drift (decisão A do dono): `src/lib/integracao/**`, `src/components/integracao/**`, `src/lib/import/**`, `src/components/exportar/**`, `src/lib/exportar/**`; escritores de anexo (`ModeloAnexosSection.tsx`; `PlanejamentoDetail.tsx` só nas linhas de upload/remover). Exceção nova = justificar por escrito no teste.
- **Não mexer:** `_integracao_retrato_core`, `_exportar_produtos_core`, `_sync_foto_modelo_do_produto`, as 4 funções SQL (§3.2 do desenho) — salvo T8 se o dono escolher B; `src/components/ui/**`; `useSignedUrl` (o hook novo o embrulha).
- **PDF:** irmã `caminhoImagemIrma(path)` só quando `ehPdfPath(path)`; irmã ausente = placeholder, **nunca** cai para a próxima fonte.
- **Selects:** acrescentar `fotos_referencia` (e `croqui_url`/`desenho_tecnico_url` onde faltam) DEPOIS de `croqui_url` — a sequência `subcategoria2_id, status_planejamento, fotos_modelo` continua proibida (`tests/unit/produto-grade-toggle*.test.ts`).
- **Revisão (cadeia de modelos):** telas (T1–T6) revisadas pelo **Sonnet**, uma revisão por tarefa; **Opus** revisa T8 (banco, se B) e faz a revisão FINAL da frente (T7). Nada vai ao painel do dono sem a revisão final.
- **Idioma:** comentários, textos de tela, Manual e commits em português.
- **Só site:** não há ordem banco/site; a volta é a volta do site do kit do Deploy A (`portao-site.sh` anota o Version ID anterior). O README do kit ganha 1 linha (T6).

## Review Focus

Casos que o desenho implica mas nenhum teste cobre de saída — cada um ganha teste na tarefa dona (marcado `[RF-n]`):

1. **[RF-1] Tela nova montando a ordem à mão** — o anti-drift (T1) varre `src/` por literais (`fotos_modelo?.[0]`, `fotos_modelo[0]`, `fontes={[`, `.desenho_tecnico_url ||`, `.croqui_url ??` …) fora da lista branca; baseline de telas VAZIA ao fim da T5 (até lá o teste lista os arquivos ainda pendentes como `it.todo`, não como exceção).
2. **[RF-2] PDF sem irmã** — `useFotoUrl` assina `<pdf>.jpg`; se o Storage não tiver a irmã, o componente mostra o placeholder e NÃO tenta a próxima fonte (mock de `useSignedUrl` devolvendo `null`). → T1.
3. **[RF-3] `thumb_path` saved × seed** — `engine.ts` passa a preferir o seed vivo; slot salvo cujo card NÃO está na lista viva mantém o `saved.thumb_path`. → T3 (`plan-tecido-engine.test.ts`).
4. **[RF-4] PA/PI com `foto_url` vazio/espaços** — `fontesDeProduto("  ", espelho)` cai para a hierarquia do espelho; PA sem espelho e sem `foto_url` = null. → T1 (unit) + T4 (render do `OcPaItem`/picker).
5. **[RF-5] Ficha Técnica impressa** — com `fotos_modelo` imprime TODAS (como hoje); sem nenhuma, imprime UMA pela hierarquia; sem nada, "sem foto". → T5.
6. **[RF-6] Seleção de colunas** — cada SELECT tocado continua passando no `produto-grade-toggle` (sequência proibida) e o `colecao-rotulo-antidrift` (quem lê `colecao` pede `colecoes(nome)`): rodar os 2 testes depois de T2/T5.

---

### Task 0: Leitura, baseline e medição (só leitura)

**Files:**
- Create (fora do git): `.superpowers/sdd/2026-12-17-foto-hierarquia/t0-baseline.md`
- Read: desenho (inteiro), leitura conferida, `src/lib/foto-principal.ts`, `tests/unit/foto-principal.test.ts`, `src/components/shared/ModeloResumoFoto.tsx`, `ModeloFotoHover.tsx`, `src/components/plan-tecido/ModeloThumb.tsx`, `src/lib/pdf-para-imagem.ts:1-30`, `src/components/producao/cad/shared.tsx:17-70`, `tests/unit/r13-sem-ponteiro-cabecalho.test.ts` (molde do anti-drift por literal).

**Interfaces:**
- Produces: `t0-baseline.md` com (a) `git status --short` (hunks alheios); (b) baseline unit (total + os 20 vermelhos); (c) números da cópia (§2 do desenho) reconferidos; (d) lista dos ~35 pontos da tabela §3.3 com `grep -n` atual (as linhas podem ter andado).

- [ ] **Step 1: Estado da worktree** — `git status --short`, `git rev-parse --abbrev-ref HEAD` (= `grade/e1-grade-unica`). Anotar arquivos com hunk pendente.
- [ ] **Step 2: Baseline unit** — `DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres" npx vitest run tests/unit 2>&1 | tail -8` → `20 failed` em 6 arquivos.
- [ ] **Step 3: Reconferir os números (só leitura)**:
```bash
psql "postgresql://postgres:postgres@127.0.0.1:54422/postgres" -At -c "with m as (select nullif(btrim(coalesce(fotos_modelo[1],'')),'') fm, nullif(btrim(coalesce(croqui_url,'')),'') c, nullif(btrim(coalesce(desenho_tecnico_url,'')),'') d, nullif(btrim(coalesce(fotos_referencia[1],'')),'') r from modelos) select count(*) filter (where fm is null and c is not null) croqui_sem_fm, count(*) filter (where fm is null and c is not null and d is not null) ordem_muda, count(*) filter (where fm is null and c is null and d is null and r is not null) so_ref, count(*) filter (where fm is null and c is null and d is null and r is null) nenhuma from m;"
```
Expected: `17|0|1|8`. Diferente = anotar (dados da cópia mudaram), não é erro.
- [ ] **Step 4: Mapa dos pontos** — `grep -rn "fotos_modelo?.\[0\]\|fotos_modelo\[0\]\|fontes={\[\|fotoFontes\|fotoDoModelo\|modeloThumbFontes\|thumb_path\|useSignedUrl(path, \"oc-tecido\")" src --include='*.ts' --include='*.tsx' | grep -v "src/integrations\|src/lib/integracao\|src/components/integracao\|src/lib/import"` → colar no `t0-baseline.md` (é a lista que a T1–T5 zera e que o anti-drift fixa).
- [ ] **Step 5: Classificar os acertos do anti-drift ANTES da T1** — rodar o grep com os literais EXATOS do teste (`LITERAIS` da T1) em `src/` e classificar CADA acerto em "migrar (tarefa T1–T5)" × "lista branca justificada" (ex.: `admin/manutencao-pdf.tsx` varre as 3 colunas para achar PDFs, não escolhe foto; `audit-legivel.ts:80` só rotula; `helpers.ts:154`/`usePlanejamentoSave.ts:503`/`ModeloDetailPanel` gravam o anexo). O que for "lista branca" entra no teste com 1 linha de justificativa; o resto vira `PENDENTES`. Sem isto o `PENDENTES = []` da T5 não fecha.
- [ ] **Step 6: Ler `useSignedUrlBucket`** (`modelo-shared.ts:71`): bucket FIXO `BUCKET = "modelos"` + cache de 1 h — `useFotoUrl` (T1) cobre o mesmo bucket via `useSignedUrl`; conferir que o `useSignedUrl` já tem cache/dedupe equivalente (senão o card do Planejamento, que renderiza dezenas de capas, pode assinar mais vezes — se for o caso, `useFotoUrl` embrulha `useSignedUrlBucket` em vez de `useSignedUrl`). Anotar a decisão.
- [ ] **Step 7: Gravar `t0-baseline.md`** (sem commit — fora do git).

**Estimativa:** 0,5 h.

---

### Task 1: Fonte única + componentes compartilhados + PDF irmã + anti-drift

**Files:**
- Modify: `src/lib/foto-principal.ts` (+ `fontesDeProduto`, `fontesDaVaga`, `fonteParaCaminho`)
- Create: `src/hooks/useFotoUrl.ts`
- Modify: `src/components/shared/ModeloResumoFoto.tsx`, `src/components/shared/ModeloFotoHover.tsx`, `src/components/plan-tecido/ModeloThumb.tsx`, `src/components/producao/etapas/EtapaPlCard.tsx`, `src/lib/pcp-etapas-pl-board.ts`
- Modify: `tests/unit/foto-principal.test.ts` (cabeçalho + casos novos), `tests/unit/pcp-etapas-pl.test.ts:29-33`, `tests/unit/etapas-pl-card.test.ts`
- Create: `tests/unit/foto-hierarquia-antidrift.test.ts`, `tests/unit/foto-url-pdf-irma.test.ts`

**Interfaces:**
- `src/lib/foto-principal.ts`:
  - `export type FonteFoto = FontesFoto | string | null | undefined;` (objeto = aplica a hierarquia; string = caminho já escolhido).
  - `export const fonteParaCaminho = (f: FonteFoto): string | null` — string → `caminho(f)`; objeto → `fotoPrincipal(f)`; nulo → null.
  - `export const fontesDeProduto = (fotoUrl: unknown, espelho: FontesFoto | null | undefined): string | null` = `caminho(fotoUrl) ?? (espelho ? fotoPrincipal(espelho) : null)`.
  - `export const fontesDaVaga = (slot: { referencia_paths?: string[] | null }, modelo: FontesFoto | null | undefined): string | null` = `modelo ? fotoPrincipal(modelo) : fotoPrincipal({ fotos_referencia: slot.referencia_paths })`.
- `src/hooks/useFotoUrl.ts`: `export function useFotoUrl(fonte: FonteFoto): { url: string | null; path: string | null; pdf: boolean }` — `path = fonteParaCaminho(fonte)`; `pdf = !!path && ehPdfPath(path)`; `url = useSignedUrl(pdf ? caminhoImagemIrma(path) : path, "modelos")`.
- `ModeloResumoFoto`: prop `fontes: (string|null|undefined)[]` → **`fonte: FonteFoto`**; usa `useFotoUrl`; PDF = irmã (sem o ramo `isPdf → ícone`); `url` null = placeholder. `ModeloFotoHoverRow`/`ModeloResumoLinhaMobile`: `fontes` → `fonte`. `ModeloThumb`: a prop **continua a se chamar `path`**, só o tipo alarga para `FonteFoto` (string = caminho já escolhido; objeto = aplica a hierarquia) — assim `VariantesDialog:418,443`, `OcVinculadaDialog:86`, `ModelCard:544` e os pickers de OC que já passam um caminho NÃO mudam; usa `useFotoUrl`.
- `EtapaPlCard`: `produto.fotoFontes` → `produto.fonte: FontesFoto`; `pcp-etapas-pl-board.ts:76`: `fonte: { fotos_modelo: m.fotos_modelo, croqui_url: m.croqui_url, desenho_tecnico_url: m.desenho_tecnico_url, fotos_referencia: m.fotos_referencia }` (tipo `ModeloPl` ganha `fotos_referencia`).
- Anti-drift `foto-hierarquia-antidrift.test.ts`: lê `src/**/*.{ts,tsx}` (fs + glob manual, como `r13-sem-ponteiro-cabecalho`), `LITERAIS = ["fotos_modelo?.[0]", "fotos_modelo[0]", "fotos_modelo)[1]", "fontes={[", "fotoFontes: [", ".desenho_tecnico_url ||", ".desenho_tecnico_url ??", ".croqui_url ||", ".croqui_url ??", "modeloThumbFontes", "useSignedUrl(path, \"oc-tecido\")"]`, `LISTA_BRANCA` (prefixos da Global Constraint) + `PENDENTES` (arquivos ainda não migrados — começa com a lista do T0 Step 4 e **tem de estar VAZIA ao fim da T5**; cada entrada vira `it.todo`).

- [ ] **Step 1: Testes RED** — em `foto-principal.test.ts`: `fontesDeProduto("p.jpg", {croqui_url:"c.jpg"}) === "p.jpg"`; `fontesDeProduto("  ", {croqui_url:"c.jpg"}) === "c.jpg"` **[RF-4]**; `fontesDeProduto(null, null) === null`; `fontesDaVaga({referencia_paths:["r.jpg"]}, null) === "r.jpg"`; `fontesDaVaga({referencia_paths:["r.jpg"]}, {desenho_tecnico_url:"d.jpg"}) === "d.jpg"` (com card a referência da VAGA não entra); `fonteParaCaminho`. Em `foto-url-pdf-irma.test.ts` (render com `vi.mock("@/hooks/useSignedUrl")`): `ModeloResumoFoto fonte={{desenho_tecnico_url:"a/b.pdf"}}` pede `useSignedUrl("a/b.pdf.jpg","modelos")`; mock devolve `null` → placeholder (ícone), **não** chama com outra fonte **[RF-2]**; `ModeloThumb fonte="x.pdf"` idem; `fonte={{croqui_url:"c.jpg", desenho_tecnico_url:"d.jpg"}}` pede `c.jpg`. Em `pcp-etapas-pl.test.ts:29-33`: `expect(p.fonte).toEqual({ fotos_modelo: [...], croqui_url: "cr.png", desenho_tecnico_url: "dt.png", fotos_referencia: undefined })` e, sem fotos, objeto com nulos. `etapas-pl-card.test.ts`: o card com `fonte` só-croqui renderiza `<img>` do croqui. Anti-drift com `PENDENTES` = lista do T0.
- [ ] **Step 2: Rodar e ver falhar**: `DATABASE_URL=… npx vitest run tests/unit/foto-principal.test.ts tests/unit/foto-url-pdf-irma.test.ts tests/unit/pcp-etapas-pl.test.ts tests/unit/etapas-pl-card.test.ts tests/unit/foto-hierarquia-antidrift.test.ts` → FAIL (exports/props inexistentes; anti-drift verde só nos `it.todo`).
- [ ] **Step 3: Implementar** `foto-principal.ts` (+ cabeçalho do arquivo: "fonte ÚNICA; Integração/API/Exportar = só foto do modelo por decisão do dono 17/dez"), `useFotoUrl.ts`, os 4 componentes, `pcp-etapas-pl-board.ts`. Atualizar o cabeçalho de `foto-principal.test.ts` (a nota "NÃO a do EditarMixDialog/ModeloResumoFoto" deixa de valer).
- [ ] **Step 4: Rodar e ver passar** (Step 2). `npx tsc --noEmit` vai acusar TODOS os chamadores de `fontes=` (esperado — são T2–T5): anotar a contagem no `t0-baseline.md`; **NÃO commitar com tsc vermelho** → a T1 e a T2 commitam JUNTAS (Step 6 da T2), ou, se o executor preferir commit separado, manter temporariamente `fontes?: (string|null|undefined)[]` como prop LEGADA deprecada que o componente converte (`fontes.find(Boolean)` → string) e removê-la na T2. **Escolha padrão: prop legada temporária** (commit por tarefa, tsc verde sempre).
- [ ] **Step 5: Build + tsc + commit**
```bash
npm run build && npx tsc --noEmit
git add src/hooks/useFotoUrl.ts tests/unit/foto-hierarquia-antidrift.test.ts tests/unit/foto-url-pdf-irma.test.ts
git commit --only src/lib/foto-principal.ts src/hooks/useFotoUrl.ts src/components/shared/ModeloResumoFoto.tsx src/components/shared/ModeloFotoHover.tsx src/components/plan-tecido/ModeloThumb.tsx src/components/producao/etapas/EtapaPlCard.tsx src/lib/pcp-etapas-pl-board.ts tests/unit/foto-principal.test.ts tests/unit/pcp-etapas-pl.test.ts tests/unit/etapas-pl-card.test.ts tests/unit/foto-hierarquia-antidrift.test.ts tests/unit/foto-url-pdf-irma.test.ts -m "feat(foto): fonte unica da foto principal nos componentes compartilhados + PDF pela imagem-irma + anti-drift" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
- [ ] **Step 6: Revisão Sonnet da T1** (report-only): a hierarquia não está duplicada em nenhum componente; `useFotoUrl` não chama `useSignedUrl` condicionalmente (regra dos hooks); irmã ausente não cai para a próxima.

**Estimativa:** 2,0 h.

---

### Task 2: Listas e detalhes das telas de produção/expedição (chamadores de `fontes=` + selects)

**Files:**
- Modify: `src/routes/_authenticated/expedicao.cq.index.tsx:54,84,196,204`, `expedicao.cq.$modeloId.tsx:143,1361`, `pcp.servicos.index.tsx:69,121,279,289`, `pcp.servicos.$modeloId.tsx:188,1657`, `entrada-saida.explosao.index.tsx:122,149,334,345`, `expedicao.direcionamento.index.tsx:58,69`, `expedicao.direcionamento.$modeloId.tsx:123,960`, `src/components/direcionamento/DirecionamentoLupa.tsx:76` (+ o select que a alimenta), `src/components/producao/etapas/useEtapasPlProdutos.ts:16`
- Modify: `tests/unit/direcionamento-indice-abas.test.ts` (fixture com as 4 colunas), remover `fontes` legada de `ModeloResumoFoto`/`ModeloFotoHover` se T1 a criou
- Modify: `tests/unit/foto-hierarquia-antidrift.test.ts` (tirar estes arquivos de `PENDENTES`)

**Interfaces:**
- Cada lista: o `select` ganha `fotos_referencia` logo após `croqui_url`; o objeto da linha passa a carregar as 4 colunas (`fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia`); `<ModeloFotoHoverRow fonte={r} …>` / `<ModeloResumoLinhaMobile fonte={r} …>` / `<ModeloResumoFoto fonte={modelo} …>` — nunca array.
- `useEtapasPlProdutos.ts:16`: select ganha `fotos_referencia` (o board já monta `fonte`, T1).

- [ ] **Step 1: Teste RED** — `direcionamento-indice-abas.test.ts`: linha com só `croqui_url` mostra o croqui (mock `useSignedUrl` capturando o path) e linha com `fotos_referencia` só → referência. Anti-drift: tirar os 9 arquivos de `PENDENTES` → fica RED até o Step 3.
- [ ] **Step 2: Rodar e ver falhar** (`npx vitest run tests/unit/direcionamento-indice-abas.test.ts tests/unit/foto-hierarquia-antidrift.test.ts`).
- [ ] **Step 3: Implementar** os 9 arquivos (select + objeto + JSX). Em `DirecionamentoLupa` conferir de onde vem `p` (a lista do índice) e levar as 4 colunas.
- [ ] **Step 4: Rodar e ver passar** + `npx vitest run tests/unit/produto-grade-toggle*.test.ts tests/unit/colecao-rotulo-antidrift.test.ts` **[RF-6]** → PASS.
- [ ] **Step 5: Build + tsc + commit** (`git commit --only` dos 11 arquivos; mensagem `feat(foto): listas e detalhes de CQ/Servicos/Explosao/Direcionamento/Etapas pela foto principal (4 colunas no select)`; trailer).
- [ ] **Step 6: Revisão Sonnet da T2**: nenhum array de fontes sobrou; nenhum select perdeu coluna; `colecoes(nome)` presente onde `colecao` é lido.

**Estimativa:** 1,5 h.

---

### Task 3: Plan. Tecido, Mix, Markup e Armário (TS)

**Files:**
- Modify: `src/lib/plan-tecido/modelos-reais.ts:88-99`, `src/lib/plan-tecido/engine.ts:721`, `src/components/plan-tecido/ModelCard.tsx:125,544`, `src/components/plan-tecido/PlanTecidoSheet.tsx:752-758`, `src/components/plan-tecido/EditarMixDialog.tsx:114` (+ JSX que usa `fotoFontes`), `src/components/cadastro/markup/markup-data.ts:168-171`, `src/components/armario/ArmarioMontagem.tsx:71,107`
- Modify: `tests/unit/plan-tecido-engine.test.ts` (**[RF-3]**), `tests/unit/plan-tecido-lista-cards.test.ts`, `tests/unit/plan-tecido-sobra.test.ts`/`planejamento-sobra.test.ts` (se citam a montagem à mão), `tests/unit/armario-montagem.test.ts` (caso novo: capa pela hierarquia; os 13 vermelhos pré-existentes ficam e são listados), anti-drift (`PENDENTES`)

**Interfaces:**
- `modelos-reais.ts`: `thumb_path: fotoPrincipal({ fotos_modelo: m.fotos_modelo, croqui_url: m.croqui_url, desenho_tecnico_url: m.desenho_tecnico_url, fotos_referencia: m.fotos_referencia })`.
- `engine.ts:721`: `thumb_path: slot.thumb_path ?? saved.thumb_path` (comentário: o seed vivo vem das 4 colunas cruas pela hierarquia do dono; o `saved` vem do SQL `_plan_tecido_arvore_core`, ordem antiga, e só vale para slot sem card vivo).
- `ModelCard.tsx:125,544`: `fontesDaVaga(slot, null)` quando `slot.thumb_path` nulo → na prática `slot.thumb_path ?? fotoPrincipal({fotos_referencia: slot.referencia_paths})` (mesma ordem de hoje; só centraliza).
- `PlanTecidoSheet.tsx:753-758`: `fotoDoSlotSobra = (slot) => fontesDaVaga(slot, modeloDb(slot))`.
- `EditarMixDialog.tsx:114`: `fotoFontes` some; JSX passa `fonte={m}` ao `ModeloResumoFoto`.
- `markup-data.ts:168-171`: `fotoDoModelo = (m) => fotoPrincipal(m)` (comentário: a RPC `_markup_matriz_core` não devolve `fotos_referencia` — residual documentado no desenho §3.2).
- `ArmarioMontagem.tsx:71` select ganha `fotos_referencia`; `:107` `capa = fotoPrincipal(mo)`; a foto da cor segue `fotosVariante.get(...) ?? capa`.

- [ ] **Step 1: Testes RED** — `plan-tecido-engine.test.ts`: (a) seed com `thumb_path:"novo.jpg"` + saved com `thumb_path:"velho.jpg"` → slot final `"novo.jpg"`; (b) saved com card fora da lista viva → mantém `"velho.jpg"` **[RF-3]**. `plan-tecido-lista-cards.test.ts`/`modelos-reais`: modelo só com croqui+desenho → `thumb_path` = croqui (hoje = desenho). `armario-montagem.test.ts`: cor sem foto própria e modelo só com croqui → `foto_path` = croqui; cor com foto → foto da cor. Anti-drift: tirar os 7 arquivos de `PENDENTES`.
- [ ] **Step 2: Rodar e ver falhar** (caminhos literais dos 4 arquivos de teste + anti-drift).
- [ ] **Step 3: Implementar** os 7 arquivos.
- [ ] **Step 4: Rodar e ver passar**; `armario-montagem`: contar vermelhos = os 13 da baseline (anotar os nomes).
- [ ] **Step 5: Build + tsc + commit** (`git commit --only` dos 7 + testes; `feat(foto): Plan. Tecido (vaga/mix/sobra), Markup avancado e Armario pela foto principal; thumb do seed vivo vence o do SQL`; trailer).
- [ ] **Step 6: Revisão Sonnet da T3**: `thumb_path` nunca é gravado (grep em `salvar-cards.ts`); a referência da VAGA só entra sem card; a foto da COR do Armário não mudou.

**Estimativa:** 1,5 h.

---

### Task 4: Produto Acabado / Importado — card, Sheet, picker e OC (+ bucket da OC de PI)

**Files:**
- Modify: `src/components/produto-acabado/ProdutoAcabadoSheet.tsx:167-171,189`, `src/components/produto-acabado/shared.ts` (tipo `modeloThumbFontes` → `espelhoFoto: FontesFoto | null`), `src/components/produto-acabado/ProdutoCard.tsx:316,514-520`, `src/components/produto-importado/ProdutoImportadoSheet.tsx:85` (embed do espelho ganha as 4 colunas), `src/components/produto-importado/shared.ts`, `src/components/produto-importado/ProdutoImportadoCard.tsx:242,374,470`
- Modify: `src/components/oc-p-acabado/queries.ts:7`, `ProdutoAcabadoPicker.tsx:19,38-44,88,120`, `oc-p-acabado/itens.ts:83-111`, `OcPaDialog.tsx:85`; `src/components/oc-p-importado/queries.ts:10`, `ProdutoImportadoPicker.tsx:46-52,123,170`, `oc-p-importado/itens.ts:91-122`, `OcImpDialog.tsx:91`
- Modify: `tests/unit/produto-acabado-shared.test.ts`, `tests/unit/produto-importado-shared.test.ts`, `tests/unit/produto-card-*.test.ts` (fixtures com `espelhoFoto`), `tests/unit/r13-*.test.ts` (fixtures dos itens com `fotoPath` vindo de `fontesDeProduto`), anti-drift (`PENDENTES`)

**Interfaces:**
- PA: `modeloThumbFontes: (string|null)[]` → **`espelhoFoto: FontesFoto | null`** (as 4 colunas do embed `modelo:modelo_id(…, fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia, …)`); `ProdutoCard` thumb = `fontesDeProduto(produto.foto_url, produto.espelhoFoto)` (a imagem grande do card `:514` usa `useFotoUrl` do mesmo caminho — hoje `useSignedUrl(produto.foto_url)` só mostra a própria; passa a cair para o espelho também na imagem grande).
- PI: embed `modelo:modelo_id(…)` do Sheet `:85` ganha as 4 colunas → `espelhoFoto` no draft (só leitura, fora do `chaveDirty`); `ProdutoImportadoCard:374` e a imagem `:470` = `fontesDeProduto(draft.foto_url, draft.espelhoFoto)`.
- OC de PA: embed `produto:produto_acabado_id(ref, foto_url, modelo:modelo_id(fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia))` em `queries.ts:7` e no picker `:88`; `itens.ts:111` e picker `:120`: `fotoPath: fontesDeProduto(p.foto_url, p.modelo)`; `Thumb` do picker/`OcPaDialog` segue bucket `modelos`.
- OC de PI: embed `produto:produto_importado_id(ref, foto_url, modelo:modelo_id(4 colunas))`; `fotoPath: fontesDeProduto(p.foto_url, p.modelo)`; **bucket `"modelos"`** em `ProdutoImportadoPicker.tsx:52` e `OcImpDialog.tsx:91` (exceção iv) — comentário: o card sobe em `modelos/fotos_modelo` (`ProdutoImportadoCard:247`).

- [ ] **Step 1: Testes RED** — `produto-acabado-shared.test.ts`: linha do Sheet com `foto_url:null` e espelho só-croqui → thumb = croqui; com `foto_url` → a própria; `produto-importado-shared.test.ts` idem (espelho novo); `r13-*` (itens): `linhaParaItem` com `produto.foto_url` null e `produto.modelo.croqui_url` → `fotoPath` = croqui **[RF-4]**; render do `Thumb` da OC de PI pede bucket `"modelos"` (mock de `useSignedUrl` capturando o 2º argumento). Anti-drift: tirar os arquivos de `PENDENTES` (incl. `useSignedUrl(path, "oc-tecido")`).
- [ ] **Step 2: Rodar e ver falhar**.
- [ ] **Step 3: Implementar** os 14 arquivos. ⚠️ `ProdutoAcabadoSheet`/`ProdutoImportadoSheet`: `espelhoFoto` FORA do `chaveDirty` e FORA do payload de salvar (`produtoDataParaSalvar`/`resolverTrava*` não o veem) — conferir que nenhum teste de "dirty" acende.
- [ ] **Step 4: Rodar e ver passar** + `npx vitest run tests/unit/produto-card-copiar.test.ts tests/unit/produto-card-distribuir.test.ts tests/unit/produto-card-preco-cruzamentos.test.ts tests/unit/pedido-oc-lote-adaptadores.test.ts tests/unit/pedido-em-lote-render.test.ts` → PASS (ou os mesmos vermelhos da baseline).
- [ ] **Step 5: Build + tsc + commit** (`feat(foto): Produto Acabado/Importado e suas OCs mostram a foto do produto e caem para a do espelho; OC de PI le o bucket modelos`; trailer).
- [ ] **Step 6: Revisão Sonnet da T4**: `espelhoFoto` não entra em dirty/payload; a trava da Integração (`travaIntegracao.has("fotos_modelo")`) nos botões de anexar/remover não mudou; embeds novos não quebram o `r13-sem-ponteiro-cabecalho` (nenhum `ocs:ocs_p_acabado(` a partir do produto).

**Estimativa:** 2,0 h.

---

### Task 5: Impressões e cards do Planejamento/Desenvolvimento, Sheet, Explosão, Lançamentos, Produto relacionado

**Files:**
- Modify: `src/components/producao/FichaTecnica.tsx:25,40-42`, `src/components/producao/cad/useFichaData.ts:81`, `src/routes/_authenticated/pcp.oficina.$modeloId.tsx:101,380,540`, `src/components/producao/explosao/ExplosaoDetail.tsx:1022,1074` (+ select do modelo; `ModeloPhoto` de `cad/shared.tsx:17` passa a usar `useFotoUrl`/irmã), `src/routes/_authenticated/expedicao.lancamentos.tsx:72,127,214,554-558,586`, `src/components/planejamento/ProdutoRelacionadoSetor.tsx:23,33-40,68,105,124,200,218`
- Modify: `src/components/planejamento/PlanejamentoDetail.tsx:1883,2422`, `src/routes/_authenticated/criacao.planejamento.tsx:1519-1522` (+ `useSignedUrlBucket` → `useFotoUrl`), `src/routes/_authenticated/criacao.desenvolvimento.tsx:316,1233-1236,1299-1301,1362-1364` (`CardCover` sem `<iframe>`: PDF pela irmã)
- Modify: `tests/unit/ficha-sheet-igual-servicos.test.ts` (se fixa a fonte da foto), novo `tests/unit/ficha-tecnica-foto.test.ts` **[RF-5]**, anti-drift (`PENDENTES` → VAZIA)

**Interfaces:**
- `FichaTecnica`: `const fotos = (m.fotos_modelo ?? []).filter(naoVazio); const capa = fotos.length ? null : fotoPrincipal(m); ` → imprime `fotos.map(ModeloPhotoPrint)` OU `capa && <ModeloPhotoPrint path={capa}/>` OU "sem foto". `useFichaData.ts:81` select ganha `croqui_url, desenho_tecnico_url, fotos_referencia`.
- Oficina `:540`: `const capa = fotoPrincipal(modelo)`; select `:101` ganha C/D/R.
- Explosão `:1022`: `firstPhoto = fotoPrincipal(modelo)`; `ModeloPhoto` (shared.tsx) usa a irmã quando PDF (hoje assina o PDF cru).
- Lançamentos: tipo `Membro`/linha ganha as 4 colunas; `RelThumb path={fotoPrincipal(m)}`; select `:127` ganha C/D/R.
- Produto relacionado: `Membro` ganha as 4; `Thumb path={fotoPrincipal(r)}`; 3 selects ganham C/D/R.
- `PlanejamentoDetail:1883` `fonte={draft}`; `:2422` `capaModelo={fotoPrincipal(draft)}`.
- `criacao.planejamento.tsx:1520`: `const cover = fotoPrincipal(modelo); const { url } = useFotoUrl(cover)` (PDF pela irmã; `coverIsPdf` some ou vira só informativo). `criacao.desenvolvimento.tsx`: idem nos 2 cards; `CardCover` perde o ramo `<iframe>` (irmã ou placeholder); select `:316` ganha `fotos_referencia`.

- [ ] **Step 1: Testes RED** — `ficha-tecnica-foto.test.ts` (render com mocks de `useFichaData`/Storage): (a) `fotos_modelo` 2 fotos → 2 `ModeloPhotoPrint`; (b) sem fotos e com croqui → 1 (croqui); (c) nada → "sem foto" **[RF-5]**. Anti-drift com `PENDENTES = []`.
- [ ] **Step 2: Rodar e ver falhar**.
- [ ] **Step 3: Implementar** os 10 arquivos.
- [ ] **Step 4: Rodar e ver passar** + `npx vitest run tests/unit/ficha-sheet-igual-servicos.test.ts tests/unit/dev-sheet-oculto.test.ts tests/unit/produto-grade-toggle*.test.ts tests/unit/colecao-rotulo-antidrift.test.ts` **[RF-6]** → PASS. Remover a prop legada `fontes` (T1 Step 4) se ainda existir → tsc verde sem ela.
- [ ] **Step 5: Build + tsc + commit** (`feat(foto): impressoes (Ficha Tecnica, Oficina), Explosao, Lancamentos, Produto relacionado e cards do Planejamento/Desenvolvimento pela foto principal; PDF pela irma`; trailer).
- [ ] **Step 6: Revisão Sonnet da T5**: Ficha imprime TODAS as fotos do modelo quando existem (nenhuma perda); `printWithImages` ainda espera as imagens; `CardCover` sem iframe não quebra o zoom/lightbox; anti-drift com `PENDENTES` vazia.

**Estimativa:** 2,0 h.

---

### Task 6: Manual, testes velhos restantes, CLAUDE.md e kit (1 linha)

**Files:**
- Modify: `src/lib/manual/conteudo/criacao.ts:265` (+ Plan. Tecido ~`:153`, Armário, PA/PI), `src/lib/manual/conteudo/outros.ts` (Integração/Exportar: 1 frase "só a foto do modelo")
- Create: `tests/unit/manual-foto-hierarquia.test.ts`
- Modify: `CLAUDE.md` (parágrafo curto no bloco Deploy A: "Hierarquia de foto (dez/2026)" com a regra, as exceções, a decisão A e o anti-drift), `savepoints/deploy-a-2026-12/kit/README.md` (1 linha: "hierarquia de foto = só site, sem migration; nada no Passo 0")
- Modify: qualquer teste da lista §8 do desenho ainda vermelho por esta frente

**Interfaces:**
- Manual: as frases do §5 do desenho, em português simples; teste lê `CRIACAO_CONTEUDO` como o teste do LOSS (`conteudoDaTela(...)` se não for iterável) e exige `/foto do modelo.*croqui.*desenho técnico.*referência/s` no texto dos anexos e `/só a foto do modelo/` na seção da Integração/Exportar.

- [ ] **Step 1: Teste RED do Manual** → FAIL.
- [ ] **Step 2: Editar o Manual** → PASS.
- [ ] **Step 3: CLAUDE.md** (bloco Deploy A; citar `src/lib/foto-principal.ts` como fonte única, lista branca do anti-drift, exceções i–v, residual SQL §3.2; se o dono escolher B, acrescentar a 380000 à ordem da ida/volta).
- [ ] **Step 4: Kit** — só o README (1 linha); `pins.txt`/`passo0` NÃO mudam (sem migration).
- [ ] **Step 5: Unit inteiro** — `… npx vitest run tests/unit 2>&1 | tail -8` → 20 falhas / 6 arquivos (baseline) — nenhuma nova; total = T0 + novos.
- [ ] **Step 6: Build + tsc + commit** (`docs(foto): Manual (ordem da foto; API/Exportar so a do modelo), CLAUDE.md e README do kit`; trailer).

**Estimativa:** 1,0 h.

---

### Task 7: Verificação final e revisão Opus

**Files:**
- Read: `git diff eb0cb099..HEAD --stat` (tudo que a frente tocou)
- Create (fora do git): `.superpowers/sdd/2026-12-17-foto-hierarquia/relatorio-final.md`

- [ ] **Step 1: Cópia intacta** — nenhuma migration aplicada; `select count(*) from modelos` == T0 (só leitura).
- [ ] **Step 2: Unit inteiro** = baseline (Step 5 da T6) + os novos verdes; `npx vitest run tests/unit/foto-hierarquia-antidrift.test.ts` com `PENDENTES = []`.
- [ ] **Step 3: Build + tsc + lint dos arquivos tocados** (`npx eslint <arquivos>`; débito pré-existente registrado, nenhum erro novo).
- [ ] **Step 4: Prévia 5190** (portão do dono): roteiro de conferência visual (não automatizado): produto SÓ com croqui (ex.: um dos 17 da Ave Rara) aparece com foto em CQ/Serviços/Explosão/Direcionamento/Etapas/Ficha impressa/Oficina/Lançamentos; PA com `foto_url` ≠ capa mostra a MESMA foto no card e na OC; OC de PI mostra a foto; Armário: cor com foto própria inalterada; Integração › Produtos e Exportar inalterados.
- [ ] **Step 5: Revisão FINAL pelo Opus** (report-only, checklist): (a) decisão A do dono respeitada (Integração/API/Exportar byte a byte: `git diff -- src/lib/integracao src/components/integracao src/components/exportar src/lib/exportar` vazio); (b) nenhuma função SQL tocada (`git diff -- supabase/` vazio, salvo T8); (c) exceções i–iv no código; (d) anti-drift com lista branca só da decisão A; (e) PDF irmã nos 3 componentes, irmã ausente = placeholder; (f) selects (RF-6); (g) Manual/CLAUDE.md; (h) nenhuma referência a produção/`/tmp/dburl.txt` nos testes novos. Achados → corrigir na tarefa dona, re-rodar, commit `fix(foto): …`.
- [ ] **Step 6: Relatório final** (`relatorio-final.md`): commits, nº de pontos corrigidos, testes novos/atualizados, vermelhos pré-existentes, texto do card do painel (5 linhas para o dono: "toda tela e impressão interna escolhe a foto na ordem foto do modelo › croqui › desenho técnico › referência; 17 produtos da Ave Rara que apareciam 'sem foto' passam a mostrar o croqui; a OC de Produto Acabado/Importado mostra a mesma foto do card (21+14 casos); API/Exportar seguem só com a foto do modelo; só site, sem mudança no banco").

**Estimativa:** 1,5 h.

---

### Task 8 (OPCIONAL — só se o dono escolher B no §10 do desenho): migration `20261231380000_foto_hierarquia_sql`

**Files:**
- Create: `supabase/migrations/20261231380000_foto_hierarquia_sql.sql` + `supabase/rollback/20261231380000_foto_hierarquia_sql_down.sql` (gerador fora do git em `.superpowers/sdd/2026-12-17-foto-hierarquia/mig-380000/`, padrão `c05x-fix-report.md`: texto VIVO da cópia, troca exata, md5 ANTES/DEPOIS provado em txn revertida)
- Create: `tests/fixtures/foto-hierarquia-casos.ts`, `tests/integration/foto-hierarquia.test.ts`, `tests/integration/foto-helpers.ts` (gancho `FOTO_TXN=1` em `db.ts`, após a cadeia E1/LOSS)
- Modify: pinos de md5 de `armario_variantes_disponiveis` (`tests/integration/armario-variantes*.test.ts`, `modelo-variante-fotos.test.ts`, `tamanho-em-cards.test.ts`, `tests/unit/armario-variantes-dialog.test.ts` se pinar) via `md5FotoSucessor`; kit (`pins.txt`, `passo0.sql`, `ida.sh`, `volta.sh`, `README.md`: 17 → 18 migrations; ordem `… 350000 → 370000 → 380000 → SITE`; volta `380000_down` ANTES do `370000_down`)

**Interfaces:**
- `public._foto_principal(_fotos_modelo text[], _croqui text, _desenho text, _referencia text[]) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public` = `coalesce((select nullif(btrim(x),'') from unnest(_fotos_modelo) x where nullif(btrim(x),'') is not null limit 1), nullif(btrim(_croqui),''), nullif(btrim(_desenho),''), (select nullif(btrim(x),'') from unnest(_referencia) x where nullif(btrim(x),'') is not null limit 1))`; `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated`.
- `_plan_tecido_modelos_da_oc_core`: `thumb_path` = `public._foto_principal(m.fotos_modelo, m.croqui_url, m.desenho_tecnico_url, m.fotos_referencia)`. `armario_variantes_disponiveis`: `foto` idem (só o FALLBACK; `coalesce(fv.foto_path, mo.foto)` fica). `_plan_tecido_arvore_core` e `_peca_teste_quadro_core` FORA (desenho §3.2).
- Guarda `foto380_fn` (as 2 no ANTES ou no DEPOIS; helper ausente ou no DEPOIS), pós `foto380_pos` (md5/ACL/1 assinatura), `_down` `foto380_down` (devolve os 2 textos; DROP do helper só se nenhum `prosrc` o cita). Mensagens só ASCII. ⚠️ O desenho do LOSS passa a reservar `20261231390000` para a validação opcional do loss.

- [ ] **Step 1:** fixture + teste unit SQL⇄TS RED (`fotoPrincipal` × `_foto_principal`, casos de `''`/espaços/buraco no `[0]`) e teste de integração (ida idempotente, guarda recusa texto estranho, pós, `_down`, LIFO com `20261206100000_down`, ACL do helper).
- [ ] **Step 2:** gerar a migration; rodar `foto-hierarquia.test.ts --no-file-parallelism` → PASS; `deriva-pins.pl` da cadeia sem `PARE`.
- [ ] **Step 3:** pinos + kit + CLAUDE.md (ordem/volta) + Manual sem mudança + **editar `docs/superpowers/specs/2026-12-17-loss-tecido-design.md` §3.5/§6 e o plano do LOSS (Global Constraints): a validação opcional do loss passa de `20261231380000` para `20261231390000`** (a 380000 fica com a hierarquia).
- [ ] **Step 4:** Build + tsc + commit (`feat(foto): migration 380000 — _foto_principal no SQL (OC vinculada e fallback do Armario)`; trailer). **Revisão Opus (banco).**

**Estimativa:** 3,0 h (só se B).

---

## Estimativa total

| Tarefa | Horas de agente |
|---|---|
| T0 leitura/baseline/medição | 0,5 |
| T1 fonte única + componentes + PDF irmã + anti-drift | 2,0 |
| T2 listas/detalhes de produção e expedição | 1,5 |
| T3 Plan. Tecido, Mix, Markup, Armário | 1,5 |
| T4 PA/PI + OCs + bucket | 2,0 |
| T5 impressões, Explosão, Lançamentos, relacionado, cards Plan./Dev | 2,0 |
| T6 Manual + testes velhos + CLAUDE.md + kit | 1,0 |
| T7 verificação final + revisão Opus | 1,5 |
| **Total (opção A)** | **≈ 12 h** (+ revisões Sonnet por tarefa ~1,5 h) |
| T8 migration (SÓ se B) | +3,0 (+ revisão Opus de banco) |

## Auto-revisão do plano (feita ao escrever)

- **Cobertura do desenho:** §1 (decisão A → lista branca T1/T6; exceções i–iv → T3/T4/T1/T4), §2 (T0 reconfere), §3.1 (T1), §3.2 (T3 engine/modelos-reais; T8 opcional), §3.3 tabela (T1–T5, cada linha com tarefa dona), §3.4 PDF (T1 + T5 `CardCover`/`ModeloPhoto`), §3.5 vazio (T1 testes), §3.6 exceções (T3 Armário, T4 PA/PI/OC, T1 PDF, T4 bucket, T6 Manual), §4 impacto (T6 CLAUDE.md), §5 Manual (T6), §6 anti-drift (T1, `PENDENTES` zera em T5), §7 riscos (RF-3/RF-5/RF-6), §8 testes velhos (T1/T2/T3/T4/T6), §9 (T7 revisão a/b), §10 (T8).
- **Tipos coerentes:** `FonteFoto`/`fonteParaCaminho`/`fontesDeProduto`/`fontesDaVaga` (T1) usados em T2–T5; `espelhoFoto` (T4) é `FontesFoto | null`; `useFotoUrl` (T1) usado em T4 (imagem grande do card) e T5 (covers).
- **Review Focus:** RF-1 → T1 (+ `PENDENTES` → [] em T5); RF-2 → T1; RF-3 → T3; RF-4 → T1/T4; RF-5 → T5; RF-6 → T2/T5.
- **Proporção:** só site, sem migration (opção A); a migration B fica isolada numa tarefa opcional para não contaminar a cadeia de pinos do Deploy A se o dono mantiver A.
