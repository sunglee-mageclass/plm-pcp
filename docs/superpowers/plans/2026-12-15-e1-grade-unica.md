# E1 — Grade única do card (Plan. Tecido × Planejamento) + amarração na origem — Plano de construção (RASCUNHO)

> **Para agentes executores:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans para executar tarefa a tarefa. Os passos usam checkbox (`- [ ]`).

**Goal:** em todo card interno, a qualquer momento: total da cor = soma dos tamanhos; Plan. Tecido e Planejamento mostram o mesmo número; mudar de um lado aparece do outro sem "salvar para gravar"; a Programada não some; forro/Tecido 2 sempre com o pç certo, sem aviso.

**Architecture:** 6 migrations em sequência (`20261231130000`…`180000`), todas geradas por troca de texto EXATA sobre o `pg_get_functiondef` vivo, com guarda md5 ANTES/DEPOIS e `_down` em `supabase/rollback/`. O banco ganha a conta única (espelho de `splitMaiorResto`, reaproveitando `_split_maior_resto` sem tocá-lo), UMA função de gravação da grade do card (`_e1_grade_gravar`) que todos os gravadores internos passam a usar, a derivação da cópia do plano a partir do card (`_e1_plano_derivar`), o Salvar único do Plan. Tecido (RPC nova, plano + cards numa transação), a correção única com lista aprovada e, por último, a trava (gatilho total = soma + unicidade do bloco). No front, a conta única TS delega a `splitMaiorResto`; o Plan. Tecido manda pç + proporção e recebe a árvore derivada; o Planejamento mostra "fora da proporção".

**Tech Stack:** Vite + React + TypeScript · TanStack Query · Supabase (Postgres plpgsql, DEFINER, RLS) · Vitest (unit + integração em transação revertida na CÓPIA LOCAL `127.0.0.1:54422`, harness `tests/integration/mig-txn.ts`).

**Spec:** `docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md` (seções 2 e 9 = decisões do dono, sem exceção; seção 11 = decisões técnicas já tomadas). Base de fatos: `investigacao.md`, `verificacao-invertidas.md` (worktree `lancamentos-atributo`, `.superpowers/sdd/2026-12-12-grade-plan-tecido/`) e `recon-banco.md` (scratchpad da sessão de 15/dez).

---

## Pontos para o coordenador (o plano segue a alternativa RECOMENDADA; as tarefas dependentes estão marcadas ⚑)

1. **P1 = A não cabe no formato atual da distribuição por loja.** `plan_tecido_variantes.distribuicao` guarda por loja `{base, grades, manuais, ocultas?}` e a célula calculada é `round(proporção × base)` com `base` INTEIRA (`src/lib/distribuicao-produto.ts:15,48,83`) — `base` é "nº de grades completas", então o pç de cada loja só pode ser múltiplo de Σproporção. Um total por loja vindo da conta única (ex.: 96 → 120 com A 75 / B 45 em 1-2-3-3-2-1) **não é representável**, e na carga `recalcularLinha` refaz toda célula não-manual a partir da `base`, apagando o que o banco gravasse. **Recomendado:** `DistLoja` ganha o campo opcional `pc?: number` ("pç da loja fixado pela redistribuição"); com `pc` presente, as células não-manuais daquela loja = `destrincharGrade(pc, proporção, tamanhos do tipo)` (conta única) e a Base aparece como ⌊pc/Σprop⌋ só informativa; digitar a Base no dialog apaga o `pc` (volta ao modelo de hoje). O Direcionamento não muda (lê `grades`, já resolvidas). Alternativas: (b) gravar as células refeitas como `manuais` (contradiz "ajuste à mão se perde" e deixa a cor toda com ponto); (c) Base fracionária (quebra `inteiro()` e o Direcionamento). ⚑ T3 (SQL) e T8 (TS) dependem disto.
2. **44 cores de forro/Tecido 2 não casam pela cor base.** Consulta só-leitura de 15/dez: das 155 linhas sem casamento gravado (61 cards), **111** casam pela cor base e **44** não têm nenhuma cor do Tecido 1 com o mesmo `cor_id`. Para essas, a tela mantém o pç digitado (`pcAtendido` = null) e a reserva liga hoje POR POSIÇÃO (`_estoque_tecido_core`, ramo `ELSE COALESCE(g.gt,0)` da CTE `grade`). "A reserva para de ligar por posição" (decisão 12 do desenho) deixaria essas 44 com reserva 0 — necessidade ≠ reserva do mesmo jeito. **Recomendado:** não tocar `_estoque_tecido_core` (o ramo posicional passa a valer SÓ para cor sem ligação nenhuma, nem à mão nem por cor base) e a lista da correção marca essas cores como "forro sem ligação — escolha 'atende a' no Plan. Tecido" para o dono resolver card a card. Alternativas: reserva 0 sem ligação (regra estrita); ou posição como 3º passo do automático na tela e no banco (reabre a decisão 12). ⚑ T3, T5.
3. **"`salvar_plan_tecido` passa a devolver a árvore + avisos" exigiria DROP + CREATE** (não dá `CREATE OR REPLACE` trocando o retorno `uuid` → `jsonb`, nem acrescentar `_cards` sem criar sobrecarga ambígua no PostgREST), e a assinatura `salvar_plan_tecido(uuid,jsonb,integer)` está pinada em `tests/integration/mod-1-dados.ts:27,67,107`, `seg-s3d-dados.ts:30,74`, `colab-trava.test.ts:233`, `seg-s3d.test.ts:458`, `mod-1-gates.test.ts:74`. **Recomendado (casa com o desenho 5.3, "funções antigas ficam no banco e seguem a regra"):** RPC NOVA `salvar_plan_tecido_cards` (mesmos portões do wrapper de hoje: `tenant_module_enabled('criacao')`, `_exige_modulos('otb')`, `_seg_exige_pagina('criacao_plan_tecido')`) + `_salvar_plan_tecido_cards_core`; `salvar_plan_tecido` e `_salvar_plan_tecido_core` ficam INTOCADOS (aba velha: Salvar antigo + auto-aplicar antigo, que passa pelas funções novas). T4.

## Global Constraints

- **Worktree:** `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/grade-e1`, branch `grade/e1-grade-unica` @ `2c74f345` (= 61º no ar + o desenho). Última migration em produção: `20261231120000_historico_quem_moveu`. As da E1: `20261231130000_e1_grade_regra`, `140000_e1_gravar_grade`, `150000_e1_derivar_plano`, `160000_e1_salvar_unico`, `170000_e1_correcao`, `180000_e1_trava` (arquivo próprio, o ÚLTIMO do kit).
- **Banco:** só a CÓPIA LOCAL `postgresql://postgres:postgres@127.0.0.1:54422/postgres`; leitura em `BEGIN READ ONLY; … ROLLBACK;`; ensaio de migration só em `withTx`/`aplicarArquivo` (`tests/integration/mig-txn.ts`); NUNCA `/tmp/dburl.txt`, nunca `\i` dentro de `BEGIN…ROLLBACK`, nunca DDL fora da cópia. Suíte de integração só com a cópia QUIETA. Aplicar na cópia de verdade (`psql -f`) só no fim de cada tarefa de banco, depois dos testes em txn passarem.
- **Migrations:** cada uma `SET client_encoding='UTF8'; BEGIN; SET LOCAL lock_timeout='1500ms'; SET LOCAL transaction_timeout='30s';` → guarda md5 (aceita ANTES ou DEPOIS = idempotente; dependências por md5 COMPLETO) → `CREATE OR REPLACE`/`CREATE FUNCTION` → ACL → pós-condição md5/ACL → `NOTIFY pgrst, 'reload schema'; COMMIT;`. GERADA por `.superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b<n>.py` (fora do git; molde `.claude/worktrees/exportar-vermelho-tecido/.superpowers/sdd/2026-12-14-exportar-lupa-copiar-historico/mig/gen_tecido_mes.py`: `troca()`/`recorta()` com âncora 1× no vivo, ANTES salvo em `mig/antes/<fn>.raw.txt` por `psql -At`, md5 DEPOIS em `mig/md5_b<n>.json`). Nunca editar SQL à mão. `_down` devolve o texto ANTES (ou DROP das funções novas) com a mesma guarda.
- **md5 vivos hoje (cópia = produção pós-61º):** `_salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)` b4a535dccfcdbe5d8875e42981a54806 · `_plan_tecido_gravar_bom_core(uuid,jsonb)` 697a00b7f2bfc6083a08c315124a7f2b · `_plan_tecido_aplicar_ao_modelo_core(uuid,jsonb,boolean)` b054524c2bd6cb6b9c538f889a9c5ae9 · `_plan_tecido_criar_card_core(uuid,uuid,jsonb)` 5814a5907981617a1b7c731941177143 · `_replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)` 243e4d913b2908d95159b509c88b6f84 · `_salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)` 85840bcf164eb3d5d0089e62e5db9cd3 · `_salvar_grade_revenda_core(uuid,jsonb,integer)` 32752fa9f75799b042773b0c44fd4029 · `_aplicar_plan_tecido_grade_core(uuid,jsonb)` e072c6a27dafbd037a956620406e54ca · `importar_modelo_linha(jsonb,jsonb,uuid,boolean)` 11f11d747f9062fa5b6c44e5d4a6b34c. **Dependências que NÃO mudam (guarda):** `_split_maior_resto(integer,jsonb)` 29e39014e3c099a2235452c9b8051524 · `_sku_tamanho_lados(text)` 5954698fe3c871589a3bbef15b638838 · `_salvar_plan_tecido_core(uuid,jsonb,integer)` 36c7e23f13c63474d32177d2226b9694 · `salvar_plan_tecido(uuid,jsonb,integer)` aa2d348e246d1f2c22a6605721a5d009 · `salvar_card_planejamento(…11 args)` a0a165eb97f9503422ccc209778f6c7a · `_estoque_tecido_core(uuid)` f0090afb2a8fb5dfedb7761f962e4d24 (intocado na alternativa recomendada do Ponto 2) · `_grade_soma_pares(uuid,uuid[])` 0366b1458fe23e1cca1be244433a93f8 · `fn_modelo_grade_programada()` 4aaba5cedb48c059577ae0360861a590 · `_plan_tecido_nec_variante_core(uuid,uuid,uuid[])` 825a4b1b1cca8e3309f10b272fc8c76d · `fn_colab_bump_plan()` 128de297e8065f4f2168132d66331b69.
- **Segurança (inv. 9):** função interna nova = `_core`/helper com `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` (os TRÊS) + `GRANT … TO service_role`; helpers puros `IMMUTABLE` INVOKER com o mesmo REVOKE. Wrapper novo sem PUBLIC/anon. `RAISE` com `ERRCODE` que o PostgREST devolve como 5xx só ASCII; `P0001` com código ASCII no início da mensagem (`grade_nao_fecha: …`), a frase em PT mora em `mensagemBackend` (`src/lib/erro-mensagem.ts:450`).
- **Escritas:** toda escrita com `IS DISTINCT FROM` (UPDATE sem mudança real sobe `rev` e enfileira custo/kanban à toa); gravar a grade de um card cujo conjunto final é IGUAL ao gravado = nenhuma DML. `plan_rev`/`otb_rev` sobem 1× por transação pelo `fn_colab_bump_plan` (nenhum UPDATE manual em `colecoes`). Escrita de usuário em card com custo fechado é recusada por `trg_aab_custo_fechado` (42501) — quem "pula travado" decide ANTES de tocar `modelo_grades`.
- **Ordem do deploy (desenho §10):** banco B1→B4 (sem trava) → site → B5 correção (lista aprovada) → B6 trava em horário calmo. **Volta LIFO:** `180000_down` (neutraliza o gatilho + `DROP INDEX`; o DROP TRIGGER vai num `_down_drop` separado, horário calmo) → `_e1_correcao_desfazer` (se o dono mandar) → `170000_down` → SITE → `160000_down` → `150000_down` → `140000_down` → `130000_down`.
- **Front:** PT-BR; cor só por token (`tests/unit/ui-padroes-antidrift.test.ts`); âmbar = os tokens de aviso já usados no `MaterialBlock` (`somaTamanhosDivergente`); toasts `sonner`. Antes de cada commit: `npx tsc --noEmit 2>&1 | grep TS2304` (vazio) e build em cópia separada só nas tarefas que pedem (a prévia 5190 vigia o checkout). Nunca matar 5173/5190/5199; nunca `rm -rf`; nunca `git stash`. Commit SEMPRE `git commit --only <arquivos> -m "…"` com o trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Testes que fixam o comportamento de hoje e MUDAM (dono = a tarefa):** `tests/unit/grade-proporcao.test.ts` (resto no maior peso) → T7; `tests/unit/plan-tecido-calc.test.ts` (`distribuirGrade`, `buildMateriaisAplicar`) → T7/T9; `tests/unit/plan-tecido-atendimento.test.ts` (`efeitoDaCarga` suja/conta, `materiaisParaAplicar`) → T9; `tests/unit/plan-tecido-auto-aplicar-custo-fechado.test.ts` → T9 (o arquivo sai junto com `auto-aplicar.ts`); `tests/unit/plan-tecido-distribuicao-fonte.test.ts` (falha pré-existente: 2) → T8 só confere que não piora; `tests/unit/usefichabom-tamanho-em.test.ts` (divisão igual "resto nos primeiros") → T10; integração: `plan-tecido-aplicar.test.ts`, `distribuicao-produto.test.ts`, `consumo-backsync-condicional.test.ts`, `blindagem-snapshots.test.ts`, `fechamento-trava-estrutural.test.ts`, `custo-previsto-servidor.test.ts`, `grade-programada.test.ts`, `exportar-grade.test.ts` → reexecutados com `E1_TXN=1` em T2/T4 (mudança de asserção só onde o desenho manda, citada no commit); pinos md5 de `_salvar_plan_tecido_core`/`importar_modelo_linha`/`_estoque_tecido_core` em `seg-s3d-dados.ts:27,31` e `urg-a-dados.ts:129` → padrão `md5…Sucessor` (aceitar o DEPOIS) na tarefa que redefine.
- **Revisão:** T1–T6 = BANCO (revisão Opus própria antes de seguir); T7–T11 = TELA (entram na revisão final do conjunto, T12).

## Review Focus

1. **Planejamento salva sem mudar pç nem proporção** (só consumo, ou uma célula à mão fora da proporção): `_e1_grade_gravar` não refaz os tamanhos e não dispara aviso; o card fica 10/20/30/31 = 91 e o Plan. Tecido mostra 91 com o âmbar. → T2 + T10.
2. **Empate de fração em chave cuja ordem difere entre `COLLATE "C"`/JS e o ICU `en_US` da cópia** (`datlocprovider = i`): o teste de collation enumera TODAS as chaves reais (`tamanhos_grade` + chaves de `proporcoes`) e prova ordem igual; caso sintético que diverge fica registrado como limite, não silenciado. → T1.
3. **Derivação SQL ≡ normalização da tela:** depois de qualquer gravação do card, `efeitoDaCarga` sobre a árvore recarregada devolve `sujo:false`, `recalculadasForaT1 = 0`, `recalculadasT1 = 0` (mesma fixture nos dois lados). → T3 + T9.
4. **Planejamento salva com o Plan. Tecido da mesma coleção aberto:** `plan_rev` sobe EXATAMENTE 1 e o Salvar seguinte do Plan. Tecido recebe P0409 (aviso por vaga de hoje), nunca grava por cima. → T3 + T4.
5. **Card cuja última cor vai a 0** (10 cards hoje): o Salvar pede a confirmação de hoje; confirmado, o card fica sem cores de tecido, o kanban "tecido com variante" pode regredir, nada quebra; sem confirmar, nada é gravado (tudo ou nada). → T4 + T9.

---

## Decisões do planejador (registradas; o executor aplica)

- **R1 Conjunto "sem proporção"** = `tamanhosDoTipo(grade da loja, tipoDoProduto(modelos.tamanho_tipo))` — é exatamente o `tamanhosVisiveisLista` do Planejamento (`useFichaBom.ts:255-270`, sem os esmaecidos). Leitura do peso por tamanho = regra de `proporcaoDoTamanho` (chave cheia → só-letra → só-número; `distribuicao-produto.ts:38`); no SQL o parse é `_sku_tamanho_lados` (espelho byte a byte de `src/lib/tamanho.ts`).
- **R2 Modos de linha na gravação:** linha com `grades` (objeto) = modo TAMANHOS (Planejamento, CAD, revenda, importar, cor distribuída); linha sem `grades` = modo PÇ (Plan. Tecido): destrincha só se o pç ou a proporção mudaram, ou com `refazer: true` (correção). `_incoerente`: `'recusa'` (P0001 `grade_nao_fecha`, só para linha que MUDOU — legado intocado passa até a correção) ou `'pc_vale'` (o pç manda e os tamanhos são refeitos: aba velha do Plan. Tecido, replicar).
- **R3 Programada:** preservar vale para todos (segue a cor na renumeração pelo campo `de`); capturar vale só interno, por CARD: card com Ordem de Criação enviada e NENHUMA linha com Programada que passa a ter grade com peças → Programada = grade gravada em todas as linhas com peças.
- **R4 Família Plan. Tecido numa função só:** `_e1_card_gravar_do_plano` (B4) é o corpo único de Salvar único, aplicar antigo e criar card; `_plan_tecido_gravar_bom_core` vira casca dela. Por isso a B2 NÃO redefine `_plan_tecido_gravar_bom_core` (um md5 a menos na cadeia).
- **R5 Derivação por chamada explícita**, não gatilho (sem `_down_drop`): `_e1_grade_gravar` chama `_e1_plano_derivar` no fim; os 3 cores de BOM (`_salvar_modelo_bom_core`, `_salvar_cad_completo_core`, `_e1_card_gravar_do_plano`) chamam também quando não regravam a grade. Sem foto do plano na derivação (o BOM já tem a foto).
- **R6 A cópia do plano derivada** (vaga com card): blocos na ordem (tipo, numero) do BOM; cores do T1 = as do card na ordem `ordem`, com pç/tamanhos do card; distribuição da mesma variante mantida (refeita se o total mudou — P1 A); depois das do card, as só-do-plano do MESMO artigo: ocultas, cor planejada sem variante real e cor com 0 pç ("não usada"); cor de artigo que saiu do bloco cai. Material só-do-plano sem artigo fica; com artigo e sem bloco no card cai. Forro/T2: ligação = `complementa_variante_ids` do card (o card manda); `atende` do plano = espelho de `atendeDoBom` (`engine.ts:82`: lista só quando ≠ automático); pç = Σ das cores atendidas; sem ligação = pç do plano mantido. `plan_tecido_slots.proporcoes` := `modelos.proporcoes`.
- **R7 Renumeração (só interno, só card não enviado à Explosão):** remapeia `modelo_grades`, `modelo_tecido_oc_links` (tecido nº1) e `cad_grades` de CAD não enviado ao corte; `modelo_skus` não precisa (chave = uuid da variante). Se o card tiver linha em `cq_variantes`, `cq_pos_variantes`, `direcionamento` ou `direcionamento_lojas` → `RAISE P0001 'renumerar_bloqueado: <tabela>'` (o Passo 0 conta; esperado 0 em card aberto).
- **R8 Avisos devolvidos pelo Salvar:** `{tipo:'grade_refeita', modelo_id, nome, variante_numero, cor, antes:{grades,total}, depois:{grades,total}}` (só quando a linha estava fora da proporção ANTES) e `{tipo:'distribuicao_refeita', modelo_id, nome, cor}`; a tela mostra 1 toast por Salvar listando "CARD · COR (era …, agora …)".

## Mapa de arquivos

- **Banco:** `supabase/migrations/20261231{130000,140000,150000,160000,170000,180000}_e1_*.sql` + `supabase/rollback/*_down.sql` (+ `20261231180000_e1_trava_down_drop.sql`); `supabase/consultas/e1_correcao_lista.sql`; geradores em `.superpowers/sdd/2026-12-15-e1-grade-unica/mig/` (fora do git).
- **Harness:** `tests/integration/db.ts` (ganchos `E1_TXN` = 130000…170000 e `E1_TRAVA_TXN` = + 180000, logo depois do `HISTQ_TXN`), `tests/integration/e1-helpers.ts` (`E1_MIGS`, `E1_DOWNS`, `aplicaE1(c, ate)`, `voltaE1SePreciso(c)`, `e1Viva(c, mig)`), `tests/integration/e1-dados.ts` (`E1_MD5`), `tests/fixtures/grade-unica-casos.ts` (`CASOS_GRADE_UNICA`, `CASOS_ATENDE`, `CASOS_DIST_REFAZER`).
- **Front:** `src/lib/grade-proporcao.ts`, `src/lib/plan-tecido/{calc.ts,atendimento.ts,oculta.ts,engine.ts,salvar-cards.ts (NOVO)}`, `src/lib/plan-tecido/auto-aplicar.ts` (sai), `src/lib/distribuicao-produto.ts`, `src/components/plan-tecido/{PlanTecidoSheet.tsx,MaterialBlock.tsx,GradeSection.tsx,ModoPlanoView.tsx,ModelCard.tsx,DistribuirPorLojaDialog.tsx}`, `src/components/planejamento/planejamento-detail/ficha/{useFichaBom.ts,ficha-calc.ts}`, `src/components/desenvolvimento/modelo-detail/ModeloGradeSection.tsx`, `src/lib/erro-mensagem.ts`, `src/lib/manual/conteudo/criacao.ts`.

---

### Task 0 (T0): Preparação — `.env`, baseline e Passo 0 só-leitura

**Files:** nenhum versionado. Scratch: `.superpowers/sdd/2026-12-15-e1-grade-unica/{baseline.txt,passo0.txt,passo0.sql}` (fora do git).

- [ ] **Passo 1:** `cp "/Users/sunglee/PLM + Criação/plm-pcp/.env" "<worktree>/.env" && chmod 600 "<worktree>/.env"`; conferir `git -C <worktree> check-ignore .env` → imprime `.env` (NUNCA commitar).
- [ ] **Passo 2: baseline unit** `npm ci && npm run test:unit 2>&1 | tee …/baseline.txt` → anotar as falhas PRÉ-EXISTENTES e conferir que são EXATAMENTE: `armario-montagem` 13, `insumos-padrao` 1, `integracao-tela-fonte` 2, `modularidade-f2-puras` 1, `plan-tecido-distribuicao-fonte` 2, `ui-padroes-antidrift` (g) 1. Qualquer outra = PARE e relate.
- [ ] **Passo 3: baseline integração** (cópia quieta): `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npm run test:int 2>&1 | tee -a …/baseline.txt` → anotar falhas pré-existentes.
- [ ] **Passo 4: Passo 0 (só leitura, `BEGIN READ ONLY; … ROLLBACK;`)**, gravando em `passo0.txt`: (a) md5 vivos da Global Constraints = os anotados (diferença = PARE); (b) `datcollate`/`datlocprovider` (hoje `en_US.UTF-8`/`i`); (c) duplicatas `(modelo_id,tipo,numero)` em `modelo_tecidos` (hoje 0) e vagas com `modelo_id` repetido (hoje 0); (d) por card aberto (não lançado, não `enviado_cad`) com linha em `cq_variantes`/`cq_pos_variantes`/`direcionamento`/`direcionamento_lojas` (esperado 0 — R7); (e) cards integráveis/integrados entre os 55 da recon (Apêndice B) e entre os 10 que ficam sem cor; (f) recontagem dos grupos do desenho §6 (G1 44, G2 44, G3 31, cor 0/0 86/30, forro sem casamento 155/61 → 111 casam + 44 não, buraco 11, T1/T2 trocados 3, Programada 156 + restaurável 168/48, CAD-sombra 62+54+7); (g) BLUSA MARIENE (`187bada1-…`): grade e `custo_fechado_em`; (h) funções que gravam `modelo_grades`/`plan_tecido_variantes` (lista da recon §10.1/10.2 — se apareceu outra, acrescentar à T2 antes de seguir); (i) testes que pinam md5 dos 9 cores tocados (`grep -rn "<md5>" tests/`) → lista vai para o commit da tarefa dona.
- [ ] **Passo 5:** registrar em "Rulings" (fim deste plano) qualquer número diferente do desenho. Sem commit (nada versionado).

---

### Task 1 (T1): Banco — conta única + "fora da proporção" + forro automático (`20261231130000_e1_grade_regra`) [BANCO · revisão Opus]

**Files:**
- Create: `supabase/migrations/20261231130000_e1_grade_regra.sql`, `supabase/rollback/20261231130000_e1_grade_regra_down.sql`, `tests/fixtures/grade-unica-casos.ts`, `tests/integration/e1-grade-regra.test.ts`, `tests/integration/e1-helpers.ts`, `tests/integration/e1-dados.ts`, `mig/gen_b1.py`
- Modify: `tests/integration/db.ts` (ganchos `E1_TXN`/`E1_TRAVA_TXN` depois do bloco `HISTQ_TXN`)

**Interfaces (todas `IMMUTABLE` INVOKER, `SET search_path TO 'public'`, REVOKE dos 3 + GRANT `service_role`, exceto a 1ª que é `STABLE`):**
- `public._e1_tamanhos_loja(_tenant uuid) RETURNS text[]` — `tenant_config.tamanhos_grade` da loja, na ordem gravada (mesmo fallback de `useFichaDados.ts:345` quando nulo; o executor confere e cita a linha).
- `public._e1_peso_tamanho(_proporcoes jsonb, _t text) RETURNS numeric` — espelho de `proporcaoDoTamanho` (≥ 0).
- `public._e1_pesos(_proporcoes jsonb, _tamanhos text[], _tamanho_tipo text) RETURNS jsonb` — Σ pesos > 0: `{t: peso}` para todo `t` de `_tamanhos`; Σ = 0: peso 1 só em `tamanhosDoTipo(_tamanhos, tipoDoProduto(_tamanho_tipo))` e 0 nos demais (R1).
- `public._e1_destrinchar(_total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text) RETURNS jsonb` — `_total <= 0` → `'{}'`; senão `public._split_maior_resto(_total, public._e1_pesos(...))` (sem alterar `_split_maior_resto`).
- `public._e1_fora_da_proporcao(_grades jsonb, _total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text) RETURNS boolean` — `_total > 0` e o mapa gravado (chave ausente = 0) ≠ `_e1_destrinchar(...)`.
- `public._e1_atende_auto(_t1 jsonb, _bloco jsonb) RETURNS jsonb` — espelho de `atendimentoDoBloco` (`atendimento.ts:35`): `_t1 = [{k, cor_id}]` na ordem do T1; `_bloco = [{k, cor_id, atende: [k]|null}]` na ordem do bloco; devolve `{"<k do bloco>": ["<k do T1>", …]}` (lista à mão primeiro, na ordem do bloco; depois automático pela cor base livre; cada cor do T1 atendida por no máximo 1; ordem do T1).
- Harness: `E1_MIGS`/`E1_DOWNS` (ordem 130000…180000; arquivo ausente = no-op), `aplicaE1(c, ate = "170000")`, `voltaE1SePreciso(c)` (LIFO), `e1Viva(c, mig)`; `E1_MD5` com as funções novas e os ANTES/DEPOIS de cada redefinição (preenchido pelos geradores).
- **Quem chama hoje:** ninguém (funções novas). Travas: só catálogo.

- [ ] **Passo 1: fixture** `tests/fixtures/grade-unica-casos.ts` exporta `CASOS_GRADE_UNICA: { nome; total; proporcoes; tamanhos; tipo; esperado }[]` com, no mínimo: MARIENE `74`, `{"34|PPP":1,"36|PP":2,"38|P":3,"40|M":3,"42|G":0,"44|GG":0}` → `{"34|PPP":8,"36|PP":16,"38|P":25,"40|M":25,"42|G":0,"44|GG":0}`; `104` em 1-2-3-3-2-1 → 9/17/26/26/17/9; empate puro (total 7 em 1-1-1-1-1-1 → resto aos menores pela chave); sem proporção com tipo `numero` e com `letra` (só os tamanhos do lado); vaga Ark `100`, `{"36":2,"38":2,"40":1,"G":0,"M":0,"P":0,"42":0,"44":0,"GG":0,"PP":0}`, tamanhos `["36","38","40","42","44","PP","P","M","G","GG"]` → `{"36":40,"38":40,"40":20,…0}`; Ark sem proporção em `letra` (resto por chave: G, GG, M, P, PP); total 0 → `{}`; chave legada só-letra numa grade `N|L`. E `CASOS_ATENDE` (manual vence; automático pela cor base; 2 cores do bloco com a mesma cor base → só a 1ª; cor do T1 nunca 2×; cor do bloco sem par → lista vazia).
- [ ] **Passo 2: teste (falha: funções inexistentes)** `tests/integration/e1-grade-regra.test.ts` (`describe.skipIf(!RODA)`, `withTx` + `aplicaE1(c,"130000")`): `it.each(CASOS_GRADE_UNICA)("_e1_destrinchar %s = fixture")`; `it("fora da proporção: 10/20/30/31 em 1-2-3-3 → true; MARIENE corrigida → false; total 0 → false")`; `it.each(CASOS_ATENDE)("_e1_atende_auto %s")`; `it("collation: chaves reais ordenam igual em ORDER BY k e ORDER BY k COLLATE \"C\"")` (todas as chaves de `tenant_config.tamanhos_grade` e de `modelos.proporcoes`/`plan_tecido_slots.proporcoes`; diferença = PARE e relate ao coordenador); `it("_split_maior_resto intocado: md5 29e39014…")`; `it("ACL: anon/authenticated sem EXECUTE nas 6")`; `it("trava: só catálogo")` (diferença de `pg_locks`, padrão `bk-1-lancado.test.ts:367`); `it("idempotente e volta")`.
- [ ] **Passo 3: rodar** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/e1-grade-regra.test.ts` → FAIL (42883).
- [ ] **Passo 4: gerador `gen_b1.py`** (só CREATE; guarda: as 6 ausentes ou todas no DEPOIS; dependências `_split_maior_resto` e `_sku_tamanho_lados` pelo md5 completo); `_down` = guarda + `DROP FUNCTION IF EXISTS` das 6. Harness e ganchos em `db.ts`.
- [ ] **Passo 5: rodar** → PASS. Aplicar na cópia (`psql … -v ON_ERROR_STOP=1 -f supabase/migrations/20261231130000_e1_grade_regra.sql`) e rodar de novo.
- [ ] **Passo 6: commit** `git commit --only supabase/migrations/20261231130000_e1_grade_regra.sql supabase/rollback/20261231130000_e1_grade_regra_down.sql tests/fixtures/grade-unica-casos.ts tests/integration/e1-grade-regra.test.ts tests/integration/e1-helpers.ts tests/integration/e1-dados.ts tests/integration/db.ts -m "feat(banco): E1 conta unica da grade (espelho do split maior resto) + fora da proporcao + forro automatico (20261231130000)"` (+ trailer).

---

### Task 2 (T2): Banco — gravação única da grade do card + Programada + renumeração (`20261231140000_e1_gravar_grade`) [BANCO · revisão Opus]

**Files:**
- Create: `supabase/migrations/20261231140000_e1_gravar_grade.sql`, `supabase/rollback/20261231140000_e1_gravar_grade_down.sql`, `tests/integration/e1-gravar-grade.test.ts`, `mig/gen_b2.py` + `mig/antes/{_salvar_modelo_bom_core,_salvar_cad_completo_core,_salvar_grade_revenda_core,_replicar_cards_plan_tecido_core,importar_modelo_linha,_aplicar_plan_tecido_grade_core}.raw.txt`
- Modify: `tests/integration/e1-dados.ts`, pinos md5 achados no T0 Passo 4(i)

**Interfaces:**
- `public._e1_grade_gravar(_modelo uuid, _linhas jsonb, _proporcoes jsonb DEFAULT NULL, _incoerente text DEFAULT 'recusa') RETURNS jsonb` (DEFINER; REVOKE dos 3). `_linhas` = CONJUNTO COMPLETO da grade do card: `[{variante_numero int, de int|null, grade_total int, grades object|null, refazer bool|null}]` (linha ausente = some; `de` = número antigo da mesma cor, default `variante_numero`). Regras: `_proporcoes` não nulo e ≠ gravado → `UPDATE modelos.proporcoes` (IS DISTINCT FROM) e "proporção mudou"; modo TAMANHOS/PÇ e `_incoerente` conforme R2 (`RAISE 'grade_nao_fecha: v% total % soma %' USING ERRCODE='P0001'`); linha com total 0 e sem peças não é gravada (regra de hoje dos cores); Programada preservada por `de` e capturada por R3; conjunto final igual ao gravado → nenhuma DML; no fim `PERFORM public._e1_plano_derivar(_modelo)`. Devolve `{"refeitas":[{variante_numero, antes:{grades,grade_total}, depois:{grades,grade_total}, fora_antes bool}], "avisos": <derivação>}`.
- `public._e1_t1_compactar(_modelo uuid) RETURNS jsonb` (DEFINER; REVOKE dos 3) — só `origem='interno'` e `enviado_cad` falso: renumera `modelo_tecido_variantes.ordem` do tecido nº1 para 1..n na ordem atual e remapeia por R7; devolve `{"<antigo>": <novo>}` (vazio = já contíguo, nenhuma DML).
- `public._e1_plano_derivar(_modelo uuid) RETURNS jsonb` — STUB (`RETURN '[]'::jsonb`), substituído na T3.
- Redefinições por troca de texto (o DELETE + INSERT de `modelo_grades` e a captura `v_prog` saem; entra a chamada): `_salvar_modelo_bom_core` (TAMANHOS, `'recusa'`), `_salvar_cad_completo_core` (TAMANHOS, `'recusa'`, `_proporcoes` = o parâmetro; `cad_grades` planejadas copiam o resultado da gravação), `_salvar_grade_revenda_core` (TAMANHOS, `'recusa'`), `_replicar_cards_plan_tecido_core` (TAMANHOS, `'pc_vale'`), `importar_modelo_linha` (TAMANHOS, `'recusa'`), `_aplicar_plan_tecido_grade_core` (TAMANHOS, `'pc_vale'`). PA/PI/simulação/produto (`_criar_card_produto_*`, `_salvar_produto_*`, `_replicar_produtos_*`, `_aplicar_produto_ao_modelo_core`, `_aplicar_sim_no_modelo_core`, `exportar_salvar_grades`) NÃO mudam — só são testados sob a trava na T6.
- **Quem chama:** `salvar_card_planejamento` (Sheet), `salvar_modelo_bom`, `salvar_cad_completo`, `salvar_grade_revenda`/`exportar_salvar_grades`/`_salvar_produto_importado_core` (revenda), replicar do Plan. Tecido, importar planilha, `aplicar_plan_tecido_grade` (sem chamador no front). Inversos antigos que passam a RECUSAR (guarda md5): o executor lista por `grep -ln "<md5 ANTES>" supabase/rollback/` e põe no cabeçalho. Travas: só catálogo.

- [ ] **Passo 1: testes (falham)** `tests/integration/e1-gravar-grade.test.ts` (`aplicaE1(c,"140000")`, JWT de usuário da Loja Teste com permissão de Planejamento): `it("tamanhos: total = Σ; 10/20/30/31 grava 91")`; `it("tamanhos incoerente em linha MUDADA → P0001 grade_nao_fecha: v1 total 74 soma 1044, nada gravado")`; `it("linha legada incoerente NÃO mexida passa (Salvar só de consumo)")`; `it("pç: só destrincha se pç ou proporção mudou; mesmo pç e proporção → tamanhos à mão ficam")`; `it("pç novo → conta única (MARIENE 74 → 8/16/25/25/0/0) e refeitas[].fora_antes")`; `it("pc_vale: total 74 + tamanhos de 1044 → 8/16/25/25/0/0")`; `it("Programada preservada; segue a cor quando de=3 vira 2")`; `it("captura: OC enviada, card sem meta ganha 1ª grade com peças → Programada = grade; revenda não captura")`; `it("conjunto igual → nenhuma DML (rev e fila de custo/kanban intactos)")`; `it("_e1_t1_compactar: cores 2 e 4 → 1 e 2 com grade, oc_links e cad_grades (CAD não enviado) acompanhando")`; `it("compactar com linha em cq_variantes → P0001 renumerar_bloqueado: cq_variantes")`; `it("salvar_card_planejamento ponta a ponta: BOM + CAD numa txn, Programada intacta")`; `it("replicar e importar: grade coerente na cópia")`; ACL, só catálogo, idempotente e volta.
- [ ] **Passo 2: rodar** → FAIL.
- [ ] **Passo 3: `gen_b2.py`** (3 CREATE + 6 redefinições; âncoras exatas sobre os `.raw.txt`; guarda por md5 de cada uma + dependências da T1 no DEPOIS); `_down` devolve os 6 ANTES e DROPa as 3 novas (guarda: só do DEPOIS).
- [ ] **Passo 4: rodar** o novo teste → PASS; depois `E1_TXN=1` nos testes de integração listados na Global Constraints + `grade-comparativo`, `importar-*`, `replicar-*`, `cad-*`, `revenda-*` (os que existirem por `ls tests/integration`): só mudam asserções que o desenho manda (citar cada uma no commit).
- [ ] **Passo 5:** aplicar na cópia, rodar de novo. **Commit** `feat(banco): E1 gravacao unica da grade do card (Programada preservada/capturada, total = soma, renumeracao) (20261231140000)` com `--only` nos arquivos da tarefa.

---

### Task 3 (T3): Banco — derivação da cópia do plano + P1 = A (`20261231150000_e1_derivar_plano`) [BANCO · revisão Opus] ⚑ Pontos 1 e 2

**Files:**
- Create: `supabase/migrations/20261231150000_e1_derivar_plano.sql`, `supabase/rollback/…_down.sql`, `tests/integration/e1-derivar-plano.test.ts`, `mig/gen_b3.py`
- Modify: `tests/fixtures/grade-unica-casos.ts` (`CASOS_DIST_REFAZER`), `tests/integration/e1-dados.ts`

**Interfaces:**
- `public._e1_plano_derivar(_modelo uuid) RETURNS jsonb` (substitui o stub; guarda ANTES = md5 do stub). Para cada vaga com `modelo_id = _modelo` reescreve materiais/variantes da cópia do plano por R6 (IS DISTINCT FROM: vaga já igual = nenhuma DML) e grava no card a ligação resolvida de cada cor de forro/T2 sem `complementa_variante_ids` (automático por `_e1_atende_auto`; sem par = fica NULL, Ponto 2). Devolve `[{"tipo":"distribuicao_refeita","modelo_id","variante_tecido_id","cor"}]`.
- `public._e1_dist_refazer(_dist jsonb, _total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text) RETURNS jsonb` (IMMUTABLE; REVOKE dos 3) — P1 A: pç por loja = `_split_maior_resto(_total, {loja: pç atual da loja})`; cada loja vira `{base: ⌊pc/Σprop⌋, pc, grades: _e1_destrinchar(pc,…), manuais: []}` (formato do Ponto 1); loja com pç 0 some.
- Redefinições: `_salvar_modelo_bom_core`, `_salvar_cad_completo_core` (DEPOIS da T2) ganham `PERFORM public._e1_plano_derivar(_modelo_id)` no fim quando não chamaram a gravação.
- **Quem lê a cópia do plano:** `_plan_tecido_nec_variante_core`, `_plan_tecido_fazer_pedido_core`, `_plan_tecido_previa_pedido_core`, `_direcionamento_plano_modelo_core`, `_plan_tecido_arvore_core` (intocados; passam a ler o número igual ao do card). Bump: `fn_colab_bump_plan` (1×/txn).

- [ ] **Passo 1: fixture** `CASOS_DIST_REFAZER` (AZUL 100 = A 60 / B 40 → 120 = A 72 / B 48; parte não múltipla de Σprop; loja com célula manual → manual zera; total 0).
- [ ] **Passo 2: testes (falham)** `e1-derivar-plano.test.ts` (`aplicaE1(c,"150000")`): `it("exemplo do desenho 5.4: AZUL 40 + VERDE 60, forro BRANCO atende os dois = 100; Planejamento muda AZUL p/ 50 → card 50, plano 50, forro 110")`; `it("T1/T2 trocados no plano (BLUSA MARIENE) → plano renumerado pelo BOM")`; `it("só-no-plano mantido: oculta, cor planejada sem variante, cor 0 pç do mesmo artigo")`; `it("cor de artigo que saiu do bloco cai")`; `it("forro sem complementa e com par de cor base → card ganha complementa; sem par → NULL e pç do plano mantido")`; `it("complementa ≠ automático → plano.atende = lista (espelho atendeDoBom)")`; `it.each(CASOS_DIST_REFAZER)("_e1_dist_refazer %s")`; `it("cor distribuída: Planejamento muda o total → distribuição refeita + aviso distribuicao_refeita")`; `it("plan_rev e otb_rev sobem exatamente 1 num salvar_card_planejamento de card com vaga; 0 quando nada muda")`; `it("necessidade (_plan_tecido_nec_variante_core) = consumo × pç do card depois da derivação")`; `it("proporcoes da vaga = do card")`; ACL, só catálogo, idempotente e volta.
- [ ] **Passo 3: rodar** → FAIL. **Passo 4: `gen_b3.py`** + `_down` (devolve o stub e os 2 cores ao DEPOIS da T2; DROP de `_e1_dist_refazer`).
- [ ] **Passo 5: rodar** → PASS; `E1_TXN=1` em `distribuicao-produto.test.ts`, `direcionamento-plano-comprado.test.ts`, `plan-tecido*.test.ts`, `bk-2-rev.test.ts`. Aplicar na cópia.
- [ ] **Passo 6: commit** `feat(banco): E1 copia do plano derivada do card (forro = soma das atendidas, ligacao gravada) + redistribuicao por loja P1=A (20261231150000)`.

---

### Task 4 (T4): Banco — Salvar único do Plan. Tecido + aplicar antigo na regra + "0 = x" (`20261231160000_e1_salvar_unico`) [BANCO · revisão Opus] ⚑ Ponto 3

**Files:**
- Create: `supabase/migrations/20261231160000_e1_salvar_unico.sql`, `supabase/rollback/…_down.sql`, `tests/integration/e1-salvar-unico.test.ts`, `mig/gen_b4.py` + `mig/antes/{_plan_tecido_gravar_bom_core,_plan_tecido_aplicar_ao_modelo_core,_plan_tecido_criar_card_core}.raw.txt`
- Modify: `tests/integration/mod-1-dados.ts` e `seg-s3d-dados.ts` (registrar a RPC nova: módulo `otb`, página `criacao_plan_tecido`), `tests/integration/e1-dados.ts`

**Interfaces:**
- `public.salvar_plan_tecido_cards(_colecao_id uuid, _arvore jsonb, _rev_base integer, _cards jsonb) RETURNS jsonb` (DEFINER; portões do Ponto 3; EXECUTE `authenticated`,`service_role`) → `public._salvar_plan_tecido_cards_core(…mesma assinatura…)` (REVOKE dos 3). `_cards = [{slot_id, modelo_id, proporcoes, confirmar bool, materiais:[{tipo, numero, artigo_id, consumo, loss_percent, variantes:[{variante_tecido_id, multiplicador, grade_total, grades?: object (SÓ cor distribuída = Σ lojas), complementa_variante_ids?: uuid[]}]}]}]`. Ordem: `_salvar_plan_tecido_core(_colecao_id,_arvore,_rev_base)` (trava otimista P0409 de hoje) → por card: travado (`lancado`, `enviado_cad`, `custo_fechado_em`) → `pulados += {modelo_id, motivo}` sem erro; `modelo_id` de outra loja/coleção → ignorado (IDOR, mesmo filtro do core); senão `_e1_card_gravar_do_plano` → derivação de todo card do `_cards` (inclusive pulados). Devolve `{"plan_rev": int, "arvore": _plan_tecido_arvore_core(_colecao_id), "pulados": [...], "avisos": [R8]}`. Tudo ou nada.
- `public._e1_card_gravar_do_plano(_modelo uuid, _materiais jsonb, _proporcoes jsonb, _confirmar boolean, _slot_id uuid) RETURNS jsonb` (REVOKE dos 3) — corpo ÚNICO (R4): foto do BOM (`_modelo_bom_snapshot(_modelo,'aplicar')`); tecido/forro do BOM como hoje (consumo/loss ausente preserva); **interno: cor do T1 com `grade_total <= 0` sai do BOM e da grade ("0 = x", sem exceção)**; T1 renumerado 1..n na ordem do payload com `de` = ordem antiga da mesma `variante_tecido_id`; guarda "tiraria todas as cores / zeraria a grade" sem `_confirmar` → `RAISE … USING ERRCODE='P0001', HINT='plan_tecido_sobrescrita'` (mesma de hoje); `_e1_grade_gravar(_modelo, linhas, _proporcoes, 'pc_vale')` (PÇ; TAMANHOS só na cor distribuída); vínculos de OC do slot como o aplicar faz hoje (trecho movido para `public._e1_card_vinculos_oc(_slot_id uuid, _modelo uuid) RETURNS void`); `tecidos_planejados` como hoje.
- Redefinições: `_plan_tecido_gravar_bom_core(uuid,jsonb)` = casca `_e1_card_gravar_do_plano(_modelo,_materiais,NULL,true,NULL)`; `_plan_tecido_aplicar_ao_modelo_core` passa a proporção da vaga como `_proporcoes` (e não por UPDATE depois) e soma a derivação; `_plan_tecido_criar_card_core` grava `modelos.proporcoes` = proporção da vaga ao criar.
- **Quem chama hoje:** `PlanTecidoSheet.tsx:1111` (auto-aplicar) e `ModelCard.tsx:536` (Aplicar ao modelo) → `plan_tecido_aplicar_ao_modelo`; `plan_tecido_reescrever_vinculo_oc`; criar card(s) do Plan. Tecido. Aba velha: Salvar antigo (`salvar_plan_tecido`, intocado) + auto-aplicar antigo (cai nas funções novas: par quebrado vira pç + conta única).

- [ ] **Passo 1: testes (falham)** `e1-salvar-unico.test.ts` (`aplicaE1(c,"160000")`, JWT de editor do Plan. Tecido): `it("1 chamada grava plano + 2 cards; plan_rev +1; devolve arvore e plan_rev novo")`; `it("pç 96 → 60: tamanhos refeitos pela conta única; Programada intacta")`; `it("proporção nova no slot → card.proporcoes e tamanhos de todas as cores refeitos")`; `it("card fora da proporção recebe pç novo → aviso grade_refeita com antes/depois")`; `it("card lançado / enviado_cad / custo fechado → pulado com motivo, plano re-derivado do card, demais gravados")`; `it("cor com 0 pç sai do card; seguintes renumeradas com a grade; forro que só a atendia → 0")`; `it("todas as cores a 0 sem confirmar → P0001 hint plan_tecido_sobrescrita e NADA gravado (nem o plano)")`; `it("todas as cores a 0 com confirmar → card sem cores")`; `it("cor distribuída: tamanhos = Σ lojas; total ≠ Σ → grade_nao_fecha")`; `it("P0409 com _rev_base velho: nada gravado")`; `it("aba velha: plan_tecido_aplicar_ao_modelo com 74 + tamanhos de 1044 grava 8/16/25/25/0/0")`; `it("criar card leva a proporção da vaga")`; `it("modelo de outra loja em _cards → ignorado")`; ACL (wrapper sem anon; core sem os 3), `mod-1-gates` e `seg-s3d` da RPC nova, idempotente e volta.
- [ ] **Passo 2: rodar** → FAIL. **Passo 3: `gen_b4.py`** + `_down` (3 ANTES; DROP das 4 novas).
- [ ] **Passo 4: rodar** → PASS; `E1_TXN=1` em `plan-tecido-aplicar`, `plan-tecido-vinculo-oc`, `plan-tecido-pedido-vinculo`, `consumo-backsync-condicional`, `blindagem-snapshots`, `fechamento-trava-estrutural`, `custo-previsto-servidor`, `colab-trava`, `mod-1-gates`, `seg-s3d`, `bk-2-rev`. Aplicar na cópia.
- [ ] **Passo 5: commit** `feat(banco): E1 Salvar unico do Plan. Tecido (plano + cards numa txn, travado pulado, 0 = x) e aplicar antigo na regra (20261231160000)`.

---

### Task 5 (T5): Banco — correção única com lista aprovada (`20261231170000_e1_correcao`) [BANCO · revisão Opus] ⚑ Ponto 2

**Files:**
- Create: `supabase/migrations/20261231170000_e1_correcao.sql`, `supabase/rollback/…_down.sql`, `supabase/consultas/e1_correcao_lista.sql`, `tests/integration/e1-correcao.test.ts`, `mig/gen_b5.py`

**Interfaces (molde `_urg_r1_tamanho_legado_rodar` e `_custo_backfill_rodar`):**
- Tabela `public._bkp_e1_grade(id bigserial pk, tenant_id uuid, modelo_id uuid, linha text, antes jsonb, depois jsonb, rodado_em timestamptz default now(), restaurado_em timestamptz)` — RLS ligada, sem policy, `REVOKE ALL` de `anon`/`authenticated`. `antes`/`depois` = `modelo_grades` (com Programada), T1/forro/T2 do BOM (ordem + complementa), `modelo_tecido_oc_links` do T1, `cad_grades` de CAD não enviado, materiais/variantes da vaga.
- `public._e1_correcao_lista() RETURNS TABLE(tenant_id uuid, loja text, modelo_id uuid, ref text, nome text, grupos text[], elegivel boolean, motivo text, antes_md5 text, efeitos jsonb, linha text)` (STABLE DEFINER; REVOKE dos 3). `grupos` ⊂ {`G1`,`G2`,`G3`,`ZERO`,`SEM_CORES`,`FORRO`,`FORRO_SEM_PAR`,`BURACO`,`T1T2`,`PROG_RESTAURA`,`PROG_GRAVA`,`CAD`,`PLANO`,`REPROVADO`}; não elegível: `custo_fechado` (BLUSA MARIENE, D5), `lancado`, `enviado_cad`, `integrado`. `efeitos` = `{kanban_pode_mover, custo_refeito, skus_orfaos, fica_sem_cores, reserva_muda}`. `linha` = `tenant|modelo_id|grupos|antes_md5`.
- `public._e1_correcao_hash(_aprovado jsonb) RETURNS text` (md5 das linhas ordenadas, `E'\n'`).
- `public._e1_correcao_rodar(_aprovado jsonb, _hash text, _n integer) RETURNS jsonb` — exige `SET LOCAL app.confirmo_correcao_grade = 'sim'` (`confirmacao_ausente:`); `lista_invalida:`/hash e `n` do APROVADO (`lista_mudou:`); por card, com `FOR UPDATE` em `modelos`: recalcula `antes_md5` — diferente do aprovado → `pulados += {modelo_id, motivo:'mudou_desde_aprovacao'}`; fora da lista de agora → `'fora_da_lista'`; já no backup sem `restaurado_em` → `'ja_corrigido'`; senão backup → G2/ZERO: cor sai (D3+D4) → BURACO: compactar + grade órfã casada pela cor da foto mais recente do BOM (sem foto = sai e relata) → G1/G3: `_e1_grade_gravar(…, refazer: true)` com a proporção atual → Programada restaurada da foto mais recente da MESMA variante com Σ > 0 (`modelo_bom_snapshots.payload->'modelo_grades'`), senão = grade corrigida → `cad_grades` de CAD não enviado recopiado (reais = planejadas quando eram iguais) → derivação da vaga (T1T2, PLANO, FORRO). Devolve `{corrigidos, pulados, hash, n}`.
- `public._e1_correcao_desfazer(_modelo_ids uuid[] DEFAULT NULL) RETURNS jsonb` (mesma GUC) — restaura do backup, marca `restaurado_em`.

- [ ] **Passo 1: testes (falham)** `e1-correcao.test.ts` (`aplicaE1(c,"170000")`, como postgres): `it("lista: recontagem = Passo 0 (G1 44, G2 44, G3 31, ZERO 86/30, FORRO 111, FORRO_SEM_PAR 44, BURACO 11, T1T2 3, PROG 156)")`; `it("BLUSA MARIENE não elegível: custo_fechado")`; `it("reprovados elegíveis com grupo REPROVADO")`; `it("sem a GUC → confirmacao_ausente")`; `it("hash/n errados → lista_mudou; linha repetida → lista_invalida")`; `it("card mexido depois da aprovação → pulado mudou_desde_aprovacao, intocado")`; `it("depois de rodar: 0 linha com total ≠ Σ em card elegível; 0 buraco; plano = card; 0 T1T2")`; `it("Programada: restaurada nos 48 com foto; gravada nos demais")`; `it("BLUSA ROBYN (cores 2 e 4) → 1 e 2 com grade")`; `it("rodar 2× → 2ª pula ja_corrigido")`; `it("desfazer devolve byte a byte o antes")`; ACL, `_bkp_e1_grade` sem acesso de `authenticated`, volta.
- [ ] **Passo 2: rodar** → FAIL. **Passo 3: `gen_b5.py`** + `_down` (DROP das 4 funções; MANTÉM `_bkp_e1_grade`, como o custo backfill) + `supabase/consultas/e1_correcao_lista.sql` (só leitura: gera o arquivo canônico + hash para o painel).
- [ ] **Passo 4: rodar** → PASS. Aplicar na cópia SÓ a migration (a função não roda sozinha). **Não rodar `_rodar` na cópia fora de txn.**
- [ ] **Passo 5: commit** `feat(banco): E1 correcao unica da grade com lista aprovada, backup e desfazer (20261231170000)`.

---

### Task 6 (T6): Banco — trava total = soma + unicidade do bloco (`20261231180000_e1_trava`) [BANCO · revisão Opus]

**Files:**
- Create: `supabase/migrations/20261231180000_e1_trava.sql`, `supabase/rollback/20261231180000_e1_trava_down.sql` (neutraliza + `DROP INDEX`), `supabase/rollback/20261231180000_e1_trava_down_drop.sql` (`DROP TRIGGER`, horário calmo), `tests/integration/e1-trava.test.ts`, `mig/gen_b6.py`

**Interfaces:**
- `public.fn_modelo_grade_fecha() RETURNS trigger` (DEFINER; REVOKE dos 3) — `grade_total` ≠ Σ valores numéricos de `grades` → `RAISE 'grade_nao_fecha: v% total % soma %' USING ERRCODE='P0001'`.
- `CREATE TRIGGER trg_aac_grade_fecha BEFORE INSERT OR UPDATE OF grades, grade_total ON public.modelo_grades FOR EACH ROW EXECUTE FUNCTION public.fn_modelo_grade_fecha();` (nome `aac` = depois do `trg_aab_custo_fechado`).
- `CREATE UNIQUE INDEX modelo_tecidos_modelo_tipo_numero_uq ON public.modelo_tecidos (modelo_id, tipo, numero);` (composta = segura para o embed; 0 duplicatas no Passo 0).
- Guarda da ida: aborta se existir linha com total ≠ Σ (`correcao_pendente: N linhas`) ou duplicata de bloco. Cabeçalho: `lock_timeout` curto, horário calmo (CREATE TRIGGER/INDEX pegam trava de tabela por um instante), volta = neutralizar (`RETURN NEW`), nunca DROP TRIGGER no `_down`.

- [ ] **Passo 1: testes (falham)** `e1-trava.test.ts` (`aplicaE1(c,"170000")` + correção rodada na txn com a lista inteira da cópia, depois `180000`): `it("INSERT incoerente → P0001 grade_nao_fecha; coerente passa; UPDATE só de grades_programada passa")`; `it("ida recusa com linha incoerente (sem correção) → correcao_pendente")`; `it("UNIQUE: 2º bloco tecido nº1 no mesmo card → 23505")`; `it("_down neutraliza: incoerente passa; índice some; sem DROP TRIGGER")`; `it("trava: diferença de pg_locks só em modelo_grades e modelo_tecidos")`.
- [ ] **Passo 2: rodar** → FAIL. **Passo 3: `gen_b6.py`** + os 2 inversos.
- [ ] **Passo 4: rodar** → PASS. **Gravadores sob a trava:** `E1_TRAVA_TXN=1 npm run test:int` INTEIRO (inclui PA/PI, simulação, exportar grades, revenda, importado, Programada, replicar, CAD) → zero falha nova contra o baseline do T0; cada gravador da recon §10.1 tem de aparecer em pelo menos 1 teste que passou (listar no commit; o que não tiver teste ganha um `it` em `e1-trava.test.ts`).
- [ ] **Passo 5:** NÃO aplicar na cópia (só ensaio em txn; a cópia segue sem trava até o ensaio do kit). **Commit** `feat(banco): E1 trava total = soma em modelo_grades e unicidade do bloco em modelo_tecidos (20261231180000, ultimo do kit)`.

---

### Task 7 (T7): Front — conta única TS (F1) [tela]

**Files:**
- Modify: `src/lib/grade-proporcao.ts`, `src/lib/plan-tecido/calc.ts` (sai `distribuirGrade`), `tests/unit/grade-proporcao.test.ts`, `tests/unit/plan-tecido-calc.test.ts`
- Create: `tests/unit/grade-unica.test.ts`

**Interfaces (puras):**
- `pesosDaGrade(proporcoes: Grade | null | undefined, tamanhos: string[], tipo: TamanhoTipo | null): Grade` (espelho de `_e1_pesos`).
- `destrincharGrade(total: number, proporcoes: Grade | null | undefined, tamanhos: string[], tipo: TamanhoTipo | null): Grade` = `total <= 0 ? {} : splitMaiorResto(total, pesosDaGrade(...))`.
- `foraDaProporcao(grades: Grade | null | undefined, total: number, proporcoes: Grade | null | undefined, tamanhos: string[], tipo: TamanhoTipo | null): boolean`.
- `distribuiTotal(total, tamanhos, proporcoes, visiveis?)` mantém a assinatura e delega (Σprop > 0 → `splitMaiorResto` sobre `tamanhos`; senão peso 1 só em `visiveis ?? tamanhos`); `splitMaiorResto` NÃO muda.

- [ ] **Passo 1: testes (falham)** `grade-unica.test.ts`: `it.each(CASOS_GRADE_UNICA)` (mesma fixture da T1 → TS = SQL); `it.each(CASOS_ATENDE)` contra `atendimentoDoBloco`; `it("distribuiTotal(74, grade, 1-2-3-3-0-0) = 8/16/25/25/0/0")`; `it("sem proporção com visiveis: resto pela chave, só nos visíveis")`. Atualizar `grade-proporcao.test.ts` (os casos de "resíduo no maior peso" viram maior resto — citar cada um no commit) e tirar os de `distribuirGrade` de `plan-tecido-calc.test.ts`.
- [ ] **Passo 2: rodar** `npm run test:unit -- grade-unica grade-proporcao plan-tecido-calc` → FAIL. **Passo 3: implementar.** **Passo 4: rodar** → PASS; `grep -rn "distribuirGrade" src` → só comentários removidos/atualizados.
- [ ] **Passo 5: commit** `feat(grade): conta unica TS (destrincharGrade delega a splitMaiorResto; distribuiTotal e Plan. Tecido sem conta propria)`.

---

### Task 8 (T8): Front — Plan. Tecido: edição da grade (F2a) [tela] ⚑ Ponto 1

**Files:**
- Modify: `src/components/plan-tecido/{MaterialBlock.tsx,GradeSection.tsx,ModoPlanoView.tsx,DistribuirPorLojaDialog.tsx}`, `src/lib/plan-tecido/{oculta.ts,engine.ts,atendimento.ts}`, `src/lib/distribuicao-produto.ts`
- Create: `tests/unit/plan-tecido-grade-unica.test.ts`

**Interfaces:**
- `src/lib/plan-tecido/grade-cor.ts` (NOVO, puro): `comPc(v: PtVariante, pc: number, slot: Pick<PtSlot,"proporcoes"|"tamanho_tipo">, tamanhos: string[]): PtVariante` (pç novo → tamanhos pela conta única; `pc <= 0` → `{grade_total:0, grades:{}}` = "não usada"); `comProporcao(slot: PtSlot, prop: Grade, tamanhos: string[]): PtSlot` (refaz os tamanhos de TODAS as cores do T1 não distribuídas); `promoverLimpa(v: PtVariante, pc: number, …): PtVariante` (só identidade da cor + pç; sem `grades`/`distribuicao`/`atende` do vizinho); `naoUsada(v): boolean` (= `grade_total <= 0 || oculta`).
- `MaterialBlock.setGrade` → `comPc`; `promoverFantasma` → `promoverLimpa`; cor "não usada" renderiza apagadinha e continua editável; `GradeSection.setProp` → `comProporcao`; sinal âmbar no pç quando `foraDaProporcao` (texto "fora da proporção").
- `engine.ts` (`slotDeModeloReal`): blocos agrupados e numerados pelo `numero` do BOM (ordenar `grupos` por `(tipo, numero)`), não pela ordem de chegada; Tecido 1 = `tecido` nº 1.
- `DistLoja.pc?: number` (Ponto 1): `recalcularLinha`/`linhaVista` usam `destrincharGrade(pc, …)` quando `pc` existe; `definirBase` apaga `pc`; anti-drift com `CASOS_DIST_REFAZER`.

- [ ] **Passo 1: testes (falham)** `plan-tecido-grade-unica.test.ts`: `it("pç 1044 → 104 refaz os tamanhos (fim do 104 × 1044)")`; `it("proporção 1-2-3-3-0-0 + pç 74 → 8/16/25/25/0/0")`; `it("0 pç = não usada, tamanhos vazios, cor fica na vaga")`; `it("pç > 0 numa cor não usada a devolve")`; `it("promover fantasma não leva grades/distribuição/atende do vizinho")`; `it("Tecido 1 = numero 1 mesmo com o bloco nº2 chegando primeiro (VESTIDO CLEO)")`; `it.each(CASOS_DIST_REFAZER)("linha com pc = SQL")`; `it("digitar a Base apaga pc")`.
- [ ] **Passo 2: rodar** → FAIL. **Passo 3: implementar.** **Passo 4: rodar** `npm run test:unit -- plan-tecido distribuicao` → PASS (fora as 2 falhas pré-existentes de `plan-tecido-distribuicao-fonte`, que não podem aumentar).
- [ ] **Passo 5: commit** `feat(plan-tecido): grade pela conta unica ao mudar pc/proporcao, 0 = nao usada, promover limpo, Tecido 1 pelo numero`.

---

### Task 9 (T9): Front — Plan. Tecido: Salvar único, travados e fim do aviso da amarração (F2b) [tela]

**Files:**
- Create: `src/lib/plan-tecido/salvar-cards.ts`, `tests/unit/plan-tecido-salvar-cards.test.ts`
- Modify: `src/components/plan-tecido/{PlanTecidoSheet.tsx,ModelCard.tsx}`, `src/lib/plan-tecido/atendimento.ts` (`efeitoDaCarga` sem sujar), `src/lib/erro-mensagem.ts`, `tests/unit/plan-tecido-atendimento.test.ts`
- Delete: `src/lib/plan-tecido/auto-aplicar.ts`, `tests/unit/plan-tecido-auto-aplicar-custo-fechado.test.ts` (o pular mora no banco)

**Interfaces:**
- `salvar-cards.ts`: `type MotivoTravado = "lancado" | "enviado_cad" | "custo_fechado"`; `motivoTravado(m: {lancado?: boolean|null; enviado_cad?: boolean|null; custo_fechado_em?: string|null}): MotivoTravado | null`; `rotuloTravado(m: MotivoTravado): string` ("lançado" / "na Explosão" / "custo fechado"); `cardsParaSalvar(arvore: PtArvore, tocados: ReadonlySet<string>, travado: (modeloId: string) => MotivoTravado | null, ligado: boolean, confirmados: ReadonlySet<string>): CardSalvar[]` (só vaga com card, tocada e não travada; T1 SEM `grades` salvo cor distribuída; cor não usada fora; `complementa_variante_ids` do `atendimentoDoBloco` com o módulo ligado); `type AvisoSalvar` (R8) e `textoAvisos(a: AvisoSalvar[]): string | null` ("Grade feita à mão no Planejamento refeita pela proporção: VESTIDO X · AZUL (era 10/20/30/31, agora 10/20/30/30)" / "Distribuição por loja refeita: …").
- `PlanTecidoSheet`: o `mutationFn` chama `salvar_plan_tecido_cards` (`_cards` = `cardsParaSalvar`), guarda o `plan_rev` devolvido no `revRef`, troca a árvore pela devolvida e mostra `textoAvisos`; saem `autoAplicarDirty`, `aplicarUmSlot` e o banner "N cor(es) de forro/Tecido 2 recalculada(s) pela amarração — salve para gravar" / "Distribuição recalculada — salve para gravar"; a confirmação "tiraria todas as cores" passa a acontecer ANTES do Salvar (marca `confirmados`); `efeitoDaCarga` deixa de sujar (a normalização ao vivo continua no `patch`).
- `ModelCard`: card travado = `readOnly` com o motivo (`rotuloTravado`) no lugar do "Aplicar ao modelo", que sai (botão, `AlertDialog` e `buildMateriais`).
- `mensagemBackend`: `grade_nao_fecha: vN total T soma S` → "A grade de {cor} não fecha: total {t}, tamanhos somam {s}" (o chamador resolve a cor por `vN`); `renumerar_bloqueado:` → "Esta cor já tem CQ/Direcionamento — tire-a pelo Planejamento".

- [ ] **Passo 1: testes (falham)** `plan-tecido-salvar-cards.test.ts`: payload sem `grades` no T1 comum; com `grades` = Σ lojas na distribuída; travado fora; não tocado fora; não usada fora; `textoAvisos` com 1 e 2 avisos; `motivoTravado` (precedência lançado > Explosão > custo). `plan-tecido-atendimento.test.ts`: `efeitoDaCarga` sobre árvore derivada → `sujo:false`, contadores 0 (Review Focus 3). `erro-mensagem`: os 2 códigos.
- [ ] **Passo 2: rodar** → FAIL. **Passo 3: implementar.** **Passo 4: rodar** `npm run test:unit -- plan-tecido erro-mensagem` → PASS; `grep -rn "plan_tecido_aplicar_ao_modelo\|autoAplicarDirty\|recalculada(s) pela amarração" src` → vazio (o tipo gerado em `types.ts` fica).
- [ ] **Passo 5: commit** `feat(plan-tecido): Salvar unico (plano + cards), cards travados so leitura com motivo, avisos de grade/distribuicao refeita; sai Aplicar ao modelo e aviso da amarracao`.

---

### Task 10 (T10): Front — Planejamento: "fora da proporção", conta única, cores após renumeração (F3) [tela]

**Files:**
- Modify: `src/components/desenvolvimento/modelo-detail/ModeloGradeSection.tsx`, `src/components/planejamento/planejamento-detail/ficha/{useFichaBom.ts,ficha-calc.ts}`, `tests/unit/usefichabom-tamanho-em.test.ts`
- Create: `tests/unit/planejamento-grade-unica.test.ts`

**Interfaces:**
- `ModeloGradeSection` recebe `foraDaProporcao: (variante_numero: number) => boolean` e mostra, na linha da cor, o aviso âmbar "fora da proporção" (InfoHover: "Os tamanhos não seguem a proporção. Pode salvar; o total é a soma. Se o Plan. Tecido mudar o pç desta cor, os tamanhos serão refeitos pela proporção."); linha com total ≠ Σ vinda do banco (legado antes da correção) mostra "não fecha" e o Salvar traduz `grade_nao_fecha`.
- `useFichaBom`: `updateGradeTotal` usa `distribuiTotal` (já delegado); `updateProporcao` (auto) mantém a escala do total (`T' = Σ round(unit × prop')`) e destrincha `T'` pela conta única (sem âmbar falso); `distribuiAncora` fica (célula digitada é manual legítima); `tecido1VarianteIds` não esconde cor depois de buraco (lista contígua após a renumeração; com buraco legado, mostra todas e não para no 1º).

- [ ] **Passo 1: testes (falham)**: `it("10/20/30/31 com auto desligado → âmbar, total 91")`; `it("74 em 1-2-3-3-0-0 → 8/16/25/25/0/0")`; `it("mudar proporção com auto: total = soma, sem âmbar")`; `it("card com cores 1–7 e 9 mostra as 8 cores")`; `it("grade_nao_fecha traduzida com o nome da cor")`; atualizar o caso de divisão igual de `usefichabom-tamanho-em.test.ts` (resto pela chave).
- [ ] **Passo 2: rodar** → FAIL. **Passo 3: implementar.** **Passo 4: rodar** `npm run test:unit -- planejamento usefichabom grade` → PASS.
- [ ] **Passo 5: commit** `feat(planejamento): aviso fora da proporcao, conta unica na grade e cores visiveis apos renumeracao`.

---

### Task 11 (T11): Manual + mapa de impacto (F4) [tela]

**Files:**
- Modify: `src/lib/manual/conteudo/criacao.ts` (Ficha de materiais › `grade` e `grade_por_fase` `:152-160`; Plan. Tecido "Como usar esta tela" `:272`, "Modo Plano" `:332`, "Distribuir por loja" `:363`, "Replicar card(s)" `:372`) e o que mais o mapa apontar
- Create: `tests/unit/manual-e1-grade.test.ts` (molde `manual-status-lacrado-molde.test.ts`)

- [ ] **Passo 1: mapa de impacto (só leitura)** `python3 "/Users/sunglee/PLM + Criação/ferramentas/mapa-impacto.py" "<worktree>" 'modelo_grades|grades_programada' 'plan_tecido_variantes|distribuicao' 'complementa_variante_ids' 'plan_tecido_aplicar_ao_modelo|salvar_plan_tecido' 'distribuirGrade|distribuiTotal|splitMaiorResto' --sem-testes`; veredito por área (as 12 do desenho §8); leitor NÃO previsto = acrescentar a tarefa dona antes de seguir; colar o veredito no commit.
- [ ] **Passo 2: teste (falha)**: os verbetes citam "total é a soma dos tamanhos", "fora da proporção", "Salvar grava o plano e os cards juntos", "0 peças", "não usada", "só leitura" + "custo fechado" + "lançado" + "Explosão", "refeita pela proporção", "distribuição refeita"; NÃO citam "Aplicar ao modelo" nem "salve para gravar".
- [ ] **Passo 3: escrever** (PT-BR simples, mesma voz dos vizinhos). **Passo 4: rodar** `npm run test:unit -- manual` → PASS.
- [ ] **Passo 5: commit** `docs(manual): E1 grade unica (total = soma, fora da proporcao, Salvar unico, cor nao usada, cards travados)`.

---

### Task 12 (T12): Revisão final (Opus) + prévia 5190

- [ ] **Passo 1:** `npm run test:unit` inteiro (só as falhas pré-existentes do T0) e `DATABASE_URL=… E1_TRAVA_TXN=1 npm run test:int` (cópia quieta) → sem falha nova; `npx tsc --noEmit 2>&1 | grep TS2304` → vazio; `npm run lint` sem erro novo.
- [ ] **Passo 2:** build em cópia separada (`git worktree add --detach ~/deploy-build/e1-revisao HEAD`, copiar `.env`, `npm ci && npm run build`; Worker < 2900 KiB, cálculo de `portao-site.sh:97`); `git worktree remove --force ~/deploy-build/e1-revisao` (só essa pasta).
- [ ] **Passo 3:** revisão Opus do conjunto (T7–T11 + os 5 itens do Review Focus + o impacto cruzado do T11); corrigir achados; commit `fix(e1): revisao final do conjunto`.
- [ ] **Passo 4: prévia 5190:** criar `"/Users/sunglee/PLM + Criação/banco-local/app-teste/subir-previa-e1-5190.sh"` + `vite.config.previa-e1-5190.mjs` copiando os do Exportar 61 (`REPO` = esta worktree, log `vite-e1-5190.log`); na cópia local aplicar 130000…170000 e rodar a correção com a lista inteira da cópia (backup da cópia antes: `~/backup-copia-local-antes-previa-e1-*.dump`) e a 180000; a 5190 só troca quando o dono liberar (nunca derrubar sem subir a nova logo em seguida). Roteiro de conferência para o dono no painel: BLUSA MARIENE fora; VESTIDO com forro (exemplo 5.4); cor a 0; card travado; aviso "fora da proporção".
- [ ] **Próxima etapa (fora deste plano):** kit de deploy (Passo 0 em produção com cópia NOVA, lista definitiva aprovada card a card no painel, ensaio, revisão do kit, roteiro no painel, horário calmo para a 180000).

---

## Rulings (preenchidos durante a execução)

- T0 — números do Passo 0 × desenho: _(iguais | diferenças)_.
- T1 — collation: _(chaves reais iguais em C e ICU | divergência levada ao coordenador)_.
- Pontos 1–3 — resposta do coordenador: _(…)_.

## Auto-revisão (planejador, 15/dez)

1. **Cobertura do desenho:** 5.1 regra/conta única/fora da proporção/trava → T1, T2, T6, T7, T10; 5.2 "0 = x"/renumeração/reverso → T2, T3, T4, T8; 5.3 Salvar único/cor distribuída/só o que mudou/travados/proporção do card/criar card/promover limpo/Tecido 1 pelo número/unicidade → T4, T6, T8, T9; 5.4 derivação/forro/fim do aviso/P1 A → T3, T8, T9; 5.5 Programada → T2, T5; §6 correção (todos os grupos, MARIENE fora, reprovados dentro, efeitos na lista) → T5; §8 Manual + impacto → T11; §10 ordem e volta → Global Constraints + T6.
2. **Nomes consistentes:** `_e1_destrinchar`/`destrincharGrade`, `_e1_pesos`/`pesosDaGrade`, `_e1_fora_da_proporcao`/`foraDaProporcao`, `_e1_atende_auto`/`atendimentoDoBloco`, `_e1_dist_refazer`/`DistLoja.pc`, `_e1_grade_gravar`, `_e1_t1_compactar`, `_e1_plano_derivar`, `_e1_card_gravar_do_plano`, `salvar_plan_tecido_cards`/`cardsParaSalvar`, ganchos `E1_TXN`/`E1_TRAVA_TXN`.
3. **Review Focus:** 1→T2/T10, 2→T1, 3→T3/T9, 4→T3/T4, 5→T4/T9.
4. **Proporção:** sem corpos de função; assinaturas, regras e asserções; o SQL sai dos geradores.
