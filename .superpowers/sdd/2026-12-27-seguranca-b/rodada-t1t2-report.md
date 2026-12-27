# Rodada pequena T1+T2 — relatório (executor Sonnet 5.5, 27/dez)

**Status: DONE_WITH_CONCERNS** — os 4 itens feitos; as falhas que sobram nos arquivos de fixture são HERDADAS de outra frente (mensagens abaixo). Duas notas de honestidade: (1) `legadoSemTravaDeLoja` NÃO estava em `seg-b-helpers.ts` como o brief dizia (só existia como cópia local em `categoria-card-produto` e `e2-grade-produto-card`); criei a versão exportada em `seg-b-helpers.ts` e o `categoria-card-produto` passou a importá-la; `e2-grade-produto-card` ficou com a cópia local (usa `SET CONSTRAINTS`, fora desta rodada). (2) `comoUsuario` NÃO foi renomeado (ordem do brief).

## O que mudou

### 1. 999800 — `REVOKE ALL` em toda `_bkp_%` (`supabase/migrations/20261231999800_seg_b_rls_bkp.sql`, `_down`)
- O laço agora varre TODA `_bkp_%` de `public` (`relkind IN ('r','p')`), não só as sem RLS (a 999800 já estava viva na cópia): liga a RLS se faltar **e** faz `REVOKE ALL ON TABLE … FROM PUBLIC, anon, authenticated` quando há grant direto desses três (checado por `aclexplode`). `service_role` e o dono não perdem nada.
- **Por que condicional:** a 1ª versão (REVOKE sempre) regravava a linha de `pg_class` das 29 tabelas mesmo sem efeito; 3 execuções simultâneas do teste deram `canceling statement due to lock timeout` (medi: 2 de 3 falharam). Com o `IF com_grant`, 3 simultâneas = 8/8 nas 3. Em produção a ida roda uma vez; o ganho é idempotência sem efeito colateral.
- Pós-condição nova: `RAISE 'segb800_bkp_com_grant: <lista>'` (P0001) se sobrar `_bkp_` com grant direto de PUBLIC/anon/authenticated. Já havia `segb800_tabela_sem_rls`. Tudo-ou-nada (BEGIN…COMMIT).
- Cabeçalho e `_down` (só comentário) atualizados: a volta não devolve grants.
- Reaplicada na cópia local 2× por `psql -v ON_ERROR_STOP=1 -f` (ok). Antes: `_bkp_msm_dup_20261113` tinha `authenticated=arwd`; depois: só `postgres` e `service_role`. 29 de 29 `_bkp_` com RLS.

### 2. `seg-b-rls-todas.test.ts`
- Caso novo **TRUNCATE**: `_bkp_teste_segb_trunc` criada na transação com os grants padrão; ANTES da migration, `authenticated` e `anon` truncam (prova que enxerga o furo); DEPOIS os dois recebem `42501`, o dono segue com 2 linhas; reaplicar não muda; consulta `aclexplode` prova que NENHUMA `_bkp_%` (as reais também) tem grant direto de PUBLIC/anon/authenticated.
- O caso `_bkp_teste_segb` passou a aceitar `fechado()` (42501 ou 0 linhas) em vez de exigir `{ok:true,n:0}` (com o REVOKE, SELECT/UPDATE/DELETE dão 42501).
- "Se existir": `confereBkpsFechadas` não exige mais `lista.length > 0`; o caso vivo agora faz `ctx.skip()` quando não há `_bkp_` real com linhas (FAXINA apagou) em vez de ficar vermelho. O anti-drift "toda tabela de public tem RLS" não depende de `_bkp_` e continua.

### 3. Fixtures de dado legado de outra loja (`legadoSemTravaDeLoja`, sem mudar asserção)
- `seg-b-helpers.ts`: `legadoSemTravaDeLoja(c, tabela, { esvaziaAdiados? })` exportada (desliga só `trg_aab_loja_fk_ins/upd` da tabela, dentro da txn; valida o nome da tabela; só cópia local).
- `categoria-card-produto.test.ts`: importa a do helper (apaga a cópia local) e chama antes do `p9` do backfill (~l.552).
- `integracao-9-tres-campos.test.ts` (~l.357, caso (e)), `exportar-dados.test.ts` (~l.182, taxonomia de outra loja), `armario-variantes-filtros.test.ts` (dentro de `semeia`, antes de `mVaza` — cobre os 3 casos `loja_diferente: ano_id`).
- Prova nos dois escondidos (psql, BEGIN…ROLLBACK, na cópia): o UPDATE de `modelos.linha_id`/`categoria_principal_id` com id de outra loja dá `loja_diferente: linha_id`; com os 2 gatilhos desligados passa (`UPDATE 1`).

### 4. `seg-b-loja-fk-drift.test.ts`
- `Promise.all` de consultas no mesmo client → laço sequencial (sem `DeprecationWarning`; `grep -ci deprecat` da saída = 0).
- Anti-drift do CORPO dos 6 gatilhos próprios (I-3): `corposProprios(c)` lê `prosrc` do gatilho vivo, tira comentários (`--` e `/* */`) e exige `NEW.<coluna>` + `tenant_id` + `RAISE`; entra no teste de cobertura. Caso novo prova que a versão NEUTRA (`RETURN NEW`, igual ao `_down` da I3a) é acusada nas 4 colunas de `fn_produto_cat_material_tenant`, depois nas 6 com a do modelo também, e que citar a coluna só em comentário continua acusado.

## Testes (cada arquivo sozinho; `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/<arquivo>.test.ts`)
RED → GREEN:
- `seg-b-rls-todas`: RED `Tests 1 failed | 7 passed (8)` — `AssertionError: depois, authenticated: expected { ok: true, n: -1 } to deeply equal { ok: false, code: '42501' }`. GREEN `8 passed (8)` (e 3 execuções simultâneas 8/8 cada, depois do `IF com_grant`).
- `seg-b-loja-fk-drift`: RED `1 failed | 3 passed` (`expected [] to deeply equal [ StringContaining… ]`, helper ainda vazio). GREEN `4 passed (4)`.
- `armario-variantes-filtros`: antes `3 failed | 1 passed` (`loja_diferente: ano_id`) → `4 passed (4)`.
- `seg-b-loja-fk` (não mexi; conferência): `24 passed (24)` com a máquina calma. Uma vez deu `22/24` enquanto o `npm run build` (2m24s) rodava junto — atribuo à carga; não repeti sob carga.

Continuam vermelhos por motivo HERDADO (outra frente), mensagens:
- `categoria-card-produto` `34/36` (era 34/36): (1) md5 `expected [ …(8) ] to include '56b6973824abe1deced20d8b023d5442'` (pino de `salvar_produto_*`); (2) o caso `backfill` ANDOU além do `loja_diferente` e agora cai em `o backfill deixa 1 registro de edição por produto (o gatilho não duplica): … "Editou Produto Acabado \"P137 Produto\"" … expected 2 to be 1` (auditoria global 630000, nada a ver com loja: o mesmo erro aparece com os gatilhos de loja desligados também em `produtos_acabados` e `produtos_importados`, teste temporário apagado).
- `integracao-9-tres-campos` `3/15` (era 3/15): `antes public._salvar_produto_acabado_core(uuid,jsonb,jsonb): expected '56b69738…' to be '77076d81…'`; `i3b: public._integracao_layout() com texto inesperado (md5 86e1bbc6…) - outra frente mexeu`; `e1b4_down: public.salvar_plan_tecido_cards(…) com texto inesperado (md5 9e71aba7…)`. O caso (e) com a minha linha continua escondido por esses erros (prova por psql acima).
- `exportar-dados` `0/14` (era 0/14): `exportar_sobrecarga: 1 sobrecarga(s) de public.exportar_produtos com outros argumentos`. Taxonomia de outra loja também escondida (prova por psql acima).

Build/portão: `npm run build` ok (`✓ built in 2m24s`, com mudanças não commitadas de outras tarefas na árvore); `npx tsc --noEmit | grep TS2304` vazio.

## Fora do escopo (só registro)
- Sequências das `_bkp_*` (ex.: `_bkp_consumo_limpeza_20261220_id_seq`, `_bkp_p137_backfill_id_seq`) ainda têm `anon=w`/`authenticated=w` (UPDATE = `setval`). Só altera o contador do backup; não está no brief. Vale uma linha na Tarefa 13/faxina.
- `e2-grade-produto-card.test.ts` mantém a cópia local de `legadoSemTravaDeLoja`.
