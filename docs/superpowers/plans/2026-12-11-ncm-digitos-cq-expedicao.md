# NCM só 8 números + página CQ → "Expedição" — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Todo NCM do sistema passa a ter só números, exatamente 8 quando preenchido (tela + banco + limpeza do legado), e a página "Controle de Qualidade" passa a se chamar "Expedição" na navegação.

**Architecture:** Gatilho BEFORE INSERT/UPDATE OF ncm nas 3 tabelas (normaliza e valida só quando o NCM muda) + correção única com backup; no front, um helper único `src/lib/ncm.ts` usado por todo campo/colagem/importação, com validação "8 números" só quando o valor mudou; rename = rótulo do catálogo + textos fixos de navegação.

**Tech Stack:** Vite + React + TS, TanStack Query, Supabase (Postgres 17), Vitest (unit + integração na cópia local 127.0.0.1:54422).

**Spec:** `docs/superpowers/specs/2026-12-11-ncm-digitos-cq-expedicao-design.md`

## Global Constraints
- Base de código = 58º no ar (`dd1efe19`/`dbc6892a`). Branch `fix/ncm-digitos-cq-expedicao`, worktree `.claude/worktrees/ncm-cq-expedicao`.
- Regra do NCM: só `[0-9]`, no máximo 8; preenchido ⇒ exatamente 8 (`^[0-9]{8}$`); vazio/só espaço ⇒ NULL. Valida SÓ quando o valor muda (o antigo inválido intocado não bloqueia nada).
- Erro do servidor: `RAISE EXCEPTION 'ncm_invalido: precisa ter 8 numeros' USING ERRCODE = 'P0001'` (ASCII). Texto na tela (fonte única `src/lib/ncm.ts`): **"O NCM precisa ter exatamente 8 números (sem ponto, letra ou outro caractere)."**
- Nome novo da página `producao_cq`: **"Expedição"**. O grupo continua "Expedição & Logística". Subtítulo do hub: **"Expedição, direcionamento e lançamentos."**
- Não mudam: "Confirmar Controle de Qualidade", "CQ Pré/Pós", grupo "Controle de Qualidade" de `kanban-condicoes.ts`, conteúdo do Manual, `audit_log` e o filtro de `admin/auditoria.tsx`.
- Banco ANTES do site. Migrations: `20261229100000_ncm_oito_digitos.sql` (gatilho), `20261229110000_ncm_oito_digitos_limpeza.sql` (correção única), `20261229120000_ncm_exemplo_api.sql` (exemplo da API); inversos em `supabase/rollback/` (`_down` neutro sem DROP; `_down_drop` separado). Função nova de gatilho: `SET search_path = public`, `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` (inv. 9). Toda troca de função existente = troca de texto exata sobre o `pg_get_functiondef` vivo da cópia, com guarda md5 antes/depois.
- Testes de banco SÓ na cópia local (`DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`), em transação revertida; NUNCA produção. Baseline da suíte unit: as 26 falhas de `/private/tmp/claude-501/-Users-sunglee-PLM---Cria--o/15d48244-713d-414d-8189-5d6fde82559d/scratchpad/ifc/ifc-base-falhas.txt` (nenhuma nova).
- Commits com `git commit --only`; última linha `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. `npm run build` + `npx tsc --noEmit 2>&1 | grep TS2304` (vazio) antes de cada commit de código.

## Review Focus
1. Produto **Integrável/Integrado com NCM travado e valor antigo com ponto**: editar outro campo do card tem de salvar (o gatilho não pode reescrever NCM que não mudou, senão a trava `integracao_travado: ncm` dispara).
2. **Importar planilha** com NCM "6109.10.00" → grava "61091000"; com "abc" ou 7 números → a linha vira erro na análise (e o servidor recusa), nunca apaga o NCM existente.
3. **Valor antigo curto** ("111111") num card: salvar outro campo funciona; mexer no NCM exige 8.
4. **Colar** na grade (produto/tecido/aviamento) "6104.43.00" → "61044300"; colar texto com 9+ números → o filtro guarda só os 8 primeiros (teste fixa).
5. **Tela velha (site antigo) + banco novo**: NCM com ponto de 8 números grava normalizado; o resto recusa com P0001 (nada grava pela metade).

---

### Task 1: Banco — gatilho, correção única, exemplo da API

**Files:**
- Create: `supabase/migrations/20261229100000_ncm_oito_digitos.sql`, `supabase/rollback/20261229100000_ncm_oito_digitos_down.sql` (neutraliza a função: `RETURN NEW`), `supabase/rollback/20261229100000_ncm_oito_digitos_down_drop.sql` (DROP TRIGGER ×3 + DROP FUNCTION; exige a função NEUTRA; horário calmo — DROP TRIGGER prende auth/storage até o COMMIT)
- Create: `supabase/migrations/20261229110000_ncm_oito_digitos_limpeza.sql`, `supabase/rollback/20261229110000_ncm_oito_digitos_limpeza_down.sql`
- Create: `supabase/migrations/20261229120000_ncm_exemplo_api.sql`, `supabase/rollback/20261229120000_ncm_exemplo_api_down.sql`
- Test: `tests/integration/ncm-oito-digitos.test.ts`

**Interfaces:**
- Produces: função `public.fn_ncm_oito_digitos()` (trigger, INVOKER); gatilhos `trg_ncm_digitos` BEFORE INSERT OR UPDATE OF ncm em `modelos`, `artigos`, `aviamentos` (nome ordena ANTES de `trg_zz_integracao_trava`); tabela `public._bkp_ncm_digitos(tabela text, registro_id uuid, tenant_id uuid, antes text, depois text, em timestamptz default now())` com RLS ligada sem policy + `REVOKE ALL … FROM PUBLIC, anon, authenticated`.

- [ ] **Step 1: testes que falham** (`tests/integration/ncm-oito-digitos.test.ts`, txn revertida, padrão `aplicarArquivo` dos testes existentes):
  - `"6104.43.00"` em `modelos`/`artigos`/`aviamentos` (UPDATE e INSERT) grava `"61044300"`;
  - `"6104430"` (7) e `"abc"` → erro `P0001` com mensagem começando por `ncm_invalido:` e o NCM anterior intacto;
  - `""`/`"  "` → NULL;
  - linha com NCM antigo `"111111"`: UPDATE de OUTRA coluna passa e o NCM continua `"111111"`; UPDATE com `ncm` no SET igual ao antigo passa;
  - modelo Integrável com `'ncm'` em `campos` e NCM antigo `"6104.4300"`: UPDATE de outra coluna (com `ncm` repetido no SET) passa; mudar o NCM → `integracao_travado: ncm`;
  - limpeza: aplica a 110000 numa txn com 1 modelo `"6104.4300"`, 1 artigo `"5212.15.00"`, 1 aviamento `"9606.22.00"`, 1 modelo travado com ponto, 1 com `"5806200"` → os 3 primeiros viram 8 números com linha no backup; travado e curto ficam iguais; 2ª aplicação = 0 mudanças (idempotente); `_down` da 110000 devolve só quem ainda está igual ao "depois";
  - `has_function_privilege('authenticated','public.fn_ncm_oito_digitos()','EXECUTE') = false`;
  - API modo teste: `_integracao_exemplo(...)` devolve `ncm = '61091000'`.
- [ ] **Step 2: rodar e ver falhar** — `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/ncm-oito-digitos.test.ts` → FAIL.
- [ ] **Step 3: 100000** — função de gatilho: UPDATE com `NEW.ncm IS NOT DISTINCT FROM OLD.ncm` ⇒ `RETURN NEW`; NULL/só espaço ⇒ NULL; senão `d := regexp_replace(NEW.ncm,'[^0-9]','','g')`; `d !~ '^[0-9]{8}$'` ⇒ RAISE (regra e texto das Global Constraints); `NEW.ncm := d`. Criar os 3 gatilhos com `lock_timeout = '1500ms'` (55P03 = nada mudou, rodar de novo). `COMMENT ON COLUMN modelos.ncm/artigos.ncm/aviamentos.ncm` = "NCM: so 8 numeros (gatilho trg_ncm_digitos)". Idempotente (`CREATE OR REPLACE`, `DROP TRIGGER IF EXISTS` só dentro da ida antes de criar).
- [ ] **Step 4: 110000** — BEGIN…COMMIT; cria o backup; para cada tabela, só linhas com `ncm ~ '[^0-9]'` cujo `regexp_replace(ncm,'[^0-9]','','g') ~ '^[0-9]{8}$'`; em `modelos` exclui os travados (`EXISTS integracao_produtos ip WHERE ip.modelo_id = m.id AND ip.estado IN ('integravel','integrado') AND 'ncm' = ANY(ip.campos)`); grava backup (antes/depois) e faz o UPDATE; `RAISE NOTICE` com contagens (limpos por tabela, travados pulados, curtos pulados). Sem JWT (o `trg_aaa_seg_pagina` não morde). `_down`: devolve `antes` só onde o valor atual = `depois`; o backup FICA.
- [ ] **Step 5: 120000** — troca de texto exata `'ncm', '6109.10.00'` → `'ncm', '61091000'` em `_integracao_exemplo` (pegar o texto vivo da cópia; guarda md5 antes/depois; `_down` devolve o texto de antes com guarda do md5 de depois).
- [ ] **Step 6: rodar e ver passar** — mesmo comando → PASS. Rodar também `tests/integration/integracao-4-trava.test.ts` (fixa `'0000.00.00'`: ajustar para 8 números se ele falhar por causa do gatilho, mantendo o que o teste prova).
- [ ] **Step 7: commit** — só os arquivos desta task.

### Task 2: Front — NCM só 8 números em todos os campos + rename da página

**Files:**
- Create: `src/lib/ncm.ts` — `filtrarNcm(s: string | null | undefined): string` (= `(s ?? "").replace(/\D/g, "").slice(0, 8)`), `ncmValido(s: string | null | undefined): boolean` (vazio ⇒ true; senão `/^\d{8}$/`), `ncmMudouInvalido(novo, antigo): boolean` (true só se mudou E não é válido), `MSG_NCM_INVALIDO` (texto das Global Constraints), `PLACEHOLDER_NCM = "8 números, ex.: 61091000"`.
- Modify (filtro + `inputMode="numeric"` + placeholder): `planejamento-detail/helpers.ts:179` (reexporta de `@/lib/ncm`), `InfoGeraisSecao.tsx:192-198`, `grade/CelulaProduto.tsx:177`, `produto-grade/colar-tsv.ts:145`, `produto-grade/salvar.ts:143`, `produto-grade/colunas.ts:88-91` (descrição), `integracao/CelulaCampo.tsx:616-621`, `cadastro.tecidos.index.tsx:675-680` e `:266`, `cadastro.tecidos.$artigoId.tsx:735-740` e `:463`, `cadastro.aviamentos.tsx:1148-1153` e `:996`, `tecido/grade/CelulaTecido.tsx:178` + `tecido-grade/colunas.ts:33` + `colar-tsv.ts:269` + `salvar.ts:155` + `linha-nova.ts:231`, `aviamento/grade/CelulaAviamento.tsx:239` + `aviamento-grade/colunas.ts:35` + `colar-tsv.ts:215` + `salvar.ts:106` + `linha-nova.ts:259`, `exportar/PreviaTabela.tsx:422-427` (coluna `ncm`), `import/entities/{produto,tecido,aviamento}.descriptor.ts` (parse com `filtrarNcm`; não vazio e inválido ⇒ erro da linha com `MSG_NCM_INVALIDO`, no padrão de erro de linha já usado pelos descriptors; exemplo da planilha `"61091000"`/`"60063200"`/`"96071100"`, hint "8 números, sem ponto").
- Modify (validação ao salvar, só se o NCM mudou): Sheet do Planejamento (Salvar), cadastros de tecido/aviamento, células das grades (estado inválido + Salvar travado com o aviso), Integração › Produtos, Exportar › Visão Geral. Erro do servidor: `src/lib/erro-mensagem.ts` traduz `ncm_invalido:` → `MSG_NCM_INVALIDO`.
- Modify (textos): Manual `src/lib/manual/conteudo/criacao.ts:69`, `cadastro.ts:315` e `:396`; `src/components/integracao/manual-conteudo.ts:104,108` (exemplos "62045200"/"61091000").
- Modify (rename): `src/lib/permissions-catalog.ts:228` (`label: "Expedição"`), `src/components/home/HomeLogado.tsx:44`, `src/routes/_authenticated/expedicao.cq.index.tsx:145` (h1), `src/routes/_authenticated/expedicao.cq.$modeloId.tsx:1352` (breadcrumb), `src/routes/_authenticated/expedicao.index.tsx:10` (subtítulo). Conferir por grep que nenhuma lógica compara o rótulo "Controle de Qualidade" da página.
- Test: `tests/unit/ncm.test.ts` (novo) + ajustar `tests/unit/planejamento-detail-helpers.test.ts:350-363,390-396,425-439`, `tests/unit/planejamento-info-gerais.test.ts:21-32`, testes de import/grades que fixam NCM com ponto, e testes que fixam o rótulo da página.

**Interfaces:**
- Consumes: erro `P0001 ncm_invalido:` do Task 1.
- Produces: `src/lib/ncm.ts` (assinaturas acima).

- [ ] **Step 1: testes que falham** — `tests/unit/ncm.test.ts`: `filtrarNcm("6104.43.00") === "61044300"`, `filtrarNcm("NCM: 6109,10-00 ") === "61091000"`, `filtrarNcm("123456789") === "12345678"`, `filtrarNcm(null) === ""`; `ncmValido("") === true`, `ncmValido("6104430") === false`, `ncmValido("61044300") === true`; `ncmMudouInvalido("111111","111111") === false`, `ncmMudouInvalido("1111112","111111") === true`, `ncmMudouInvalido("","111111") === false`. Testes de componente/fonte: cada campo listado usa `filtrarNcm` de `@/lib/ncm` (teste de fonte varrendo os arquivos listados); import: linha com NCM "abc" vira erro, "6109.10.00" vira "61091000"; rename: o catálogo dá "Expedição" para `producao_cq` e o h1/breadcrumb/Home mostram "Expedição".
- [ ] **Step 2: rodar e ver falhar** — `npx vitest run tests/unit/ncm.test.ts` (+ os novos) → FAIL.
- [ ] **Step 3: implementar** conforme Files.
- [ ] **Step 4: rodar e ver passar** — testes tocados; depois `npx vitest run tests/unit` (26 falhas = baseline), `npx tsc --noEmit 2>&1 | grep TS2304` vazio, `npm run build`.
- [ ] **Step 5: commit(s)** — `git commit --only` por assunto (helper+campos; importação; rename).

### Task 3: Kit de deploy (banco antes do site)

**Files:** `savepoints/deploy-ncm-cq-2026-12-11/kit/` — README.md, lib-kit.sh, backup.sh, passo0.sql (só leitura: por tabela/loja, NCM com não-número, quantos ficam com 8, travados com ponto LISTADOS, curtos LISTADOS, md5 das funções tocadas = "antes"), ida.sh (100000 → 110000 → 120000, guarda md5, horário calmo, 55P03 = rodar de novo), portao-site.sh + repin.sh + pins.txt (molde: `savepoints/deploy-ficha-tecnica-2026-12-11/kit/`, AGORA COM banco: `FILE` das 3 migrations e os md5 esperados), volta.sh (SITE → 120000_down → 110000_down → 100000_down; `_down_drop` separado), painel-roteiro.json. Versão ativa esperada = 58º `5cf83723-82bd-44cc-ac12-1d7f4e99c8be`.

- [ ] **Step 1:** montar o kit no molde do kit anterior + do kit das Fotos por cor (`savepoints/deploy-fotos-por-cor-2026-12-10/kit` na worktree `importar-fotos-cor`), sem rodar nada em produção.
- [ ] **Step 2:** `bash -n` nos scripts; ensaio completo da ida/volta na CÓPIA LOCAL (num clone descartável do banco, nunca a cópia principal); `./repin.sh`; simulação do portão com `.env` de mentira até o `wrangler deploy --dry-run`.
- [ ] **Step 3: commit** — só `savepoints/deploy-ncm-cq-2026-12-11/`.
