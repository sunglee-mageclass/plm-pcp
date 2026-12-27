# Relatório — Tarefa 1: `_bkp_*` com RLS + anti-drift "toda tabela tem RLS" (`999800`)

Executor: Sonnet 5.5, 27/dez. Base `16f1ee73`, branch `deploy-e/integra`. Status: **DONE_WITH_CONCERNS** (concerns: `seg-s5` não passa nesta cópia, ver "Outros testes"; Passo 5 não cumprido como escrito).

## O que fez
- `supabase/migrations/20261231999800_seg_b_rls_bkp.sql` (100% ASCII, `BEGIN…COMMIT`, `lock_timeout 3s`, sem função criada/redefinida): (a) laço em `pg_class` de `public`, `relkind IN ('r','p')`, `relname LIKE '\_bkp\_%'`, `NOT relrowsecurity` → `ALTER TABLE … ENABLE ROW LEVEL SECURITY` (`format('%I.%I')`; por padrão do nome, não por 5 nomes; ausente não é erro; reaplicar não muda nada); (b) pós-condição: qualquer tabela de `public` ainda sem RLS (que, a essa altura, não é `_bkp_`) → `RAISE 'segb800_tabela_sem_rls: <lista>'` (P0001), e a migration inteira desfaz. Sem policy, sem REVOKE, sem FORCE (ruling 1: "ENABLE RLS sem policy"; os grants antigos ficam).
- `supabase/rollback/20261231999800_seg_b_rls_bkp_down.sql`: só comentário (a volta NÃO reabre tabela; nada criado, logo sem `_down_drop`).
- `supabase/consultas/etapas_pl_passo3_limpar_dup_mo.sql`: logo depois do `CREATE TABLE IF NOT EXISTS public._bkp_msm_dup_20261113` entram `ENABLE ROW LEVEL SECURITY` e `REVOKE ALL … FROM PUBLIC, anon, authenticated`, na mesma transação e antes do `INSERT`.
- `tests/integration/seg-b-helpers.ts` (pequeno e genérico): `RODA_SEGB`, re-export de `withTx`/`um`, `comoUsuario(c, id, fn)` (claims + `SET LOCAL ROLE authenticated` dentro de SAVEPOINT; erro de `fn` não aborta a txn; papel e claims voltam), `usuariosComunsDeDuasLojas(c)` (usuário `role='user'` SEM `tenant_admin`/`super_admin` em `user_roles`, loja ativa, 1 por loja, ordem fixa por nome da loja e id; lança se achar menos de 2). Na cópia hoje: Ave Rara × Delight.
- `tests/integration/seg-b-rls-todas.test.ts` (7 testes): anti-drift vivo; 2 usuários comuns de lojas diferentes em toda `_bkp_%` (SELECT=0, UPDATE/DELETE=0, ou 42501 onde a tabela nem dá o grant; UPDATE/DELETE de prova rodam num savepoint desfeito para um usuário não esconder o furo do outro); migration reaplicada; `_bkp_teste_segb` (com 2 linhas, sanidade: ANTES o usuário a lê) trancada, 0 policy, dono vê; `teste_segb_aberta` recusada com `^segb800_tabela_sem_rls: teste_segb_aberta$` e tudo-ou-nada (a `_bkp_` ao lado também fica sem RLS); anti-drift de texto: todo `CREATE TABLE _bkp_x` em `supabase/consultas/*.sql` tem `ENABLE RLS` + `REVOKE ALL` da `_bkp_x`, antes de qualquer `INSERT` (acrescentei: é o "como alguém fura" da tarefa pelo lado do script).

## Passo 1 — sondagem do real (cópia local)
- 191 tabelas em `public`; as 5 sem RLS = `_bkp_msm_dup_20261113` (3 linhas) e `_bkp_vagas_fantasma_2026_11_09_{ids 112, materiais 167, slots 112, variantes 326}`; todas com `authenticated=arwd`. As outras 24 `_bkp_*` já tinham RLS e nenhuma dá grant a `authenticated` (conferido na listagem de ACL).
- Nenhuma função lê essas 5: `pg_proc` com `_bkp_msm_dup`/`_bkp_vagas_fantasma` no texto = **0** (a busca larga por `_bkp_` acha 11 funções, todas de OUTRAS `_bkp_` com RLS). `src/` não cita `_bkp_`. As 5 não têm gatilho nem policy. `tests/` e `docs/` só citam as 5 no plano.
- `999760` cria `_bkp_e2_grade_acerto` já com `ENABLE RLS` + `REVOKE ALL … FROM PUBLIC, anon, authenticated, service_role` (linhas 93–95).

## Evidência RED → GREEN
Comando: `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/seg-b-rls-todas.test.ts`
- **RED** (sem migration): `Tests 6 failed | 1 passed (7)`. Dois vermelhos de verdade: anti-drift `tabelas de public SEM row level security: _bkp_msm_dup_20261113, _bkp_vagas_fantasma_2026_11_09_ids, …_materiais, …_slots, …_variantes`; e "usuário comum": `_bkp_msm_dup_20261113 SELECT/UPDATE/DELETE como usuario comum de Delight: 3 linha(s)` (e `de Ave Rara`), idem 112/167/112/326 nas `_vagas_fantasma_*`. **Os outros 4 vermelhos são por ENOENT** (arquivo da migration não existia) ou por o script ainda não ter o `ENABLE RLS`: não provam o furo, só que o arquivo faltava.
- Migration existindo mas ainda NÃO aplicada na cópia: `2 failed | 5 passed` (só os 2 testes de estado vivo falham, como esperado).
- Aplicada na cópia local: `psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261231999800_seg_b_rls_bkp.sql` (SET, BEGIN, SET, DO, COMMIT), reaplicada sem erro. `select count(*) filter (where not relrowsecurity)` em `public` = **0** de 191.
- **GREEN**: `Test Files 1 passed (1) / Tests 7 passed (7)`.

## Outros testes e checagens
- `npm run build`: `✓ built in 27.15s`. `npx tsc --noEmit 2>&1 | grep TS2304`: vazio.
- `tests/integration/seg-s5.test.ts` (Passo 5 pede rodar): **0 de 9 passam**, todos em `aplicaS5` → `s3a_gates: public.salvar_oc_tecido(uuid,jsonb,jsonb,integer) com texto inesperado (md5 ausente)`. **Não rodei a S5 ANTES da migration**, então não medi "já falhava"; o que tenho: a função com esses 4 argumentos não existe na cópia (só a de 5, `…,integer,jsonb`, da Entrada da OC Tecido, `20261231250000`), o erro sai antes de tocar qualquer `_bkp_`, e `ENABLE ROW LEVEL SECURITY` não muda assinatura de função. Causa independente desta tarefa, mas **o Passo 5 como escrito ("ver passar") não se cumpre**: o coordenador decide se isso é baseline aceito. Não alterei S5/S3a.
- Por derivação (grep de `relkind`/`pg_tables`/`_bkp_`/`relrowsecurity` em `tests/`; nenhum teste existente cita as 5 tabelas): `seguranca.test.ts` 6/6 verde; `kanban-pl-onda1.test.ts` 11/11 verde; `audg-leitura.test.ts` 102 falham por `audg610_chave_ligada` (chave 690000 ligada na cópia; também não rodei antes da migration, mas o erro é da chave e não de `_bkp_`).
- A prova de que o dono segue vendo os dados é o caso `_bkp_teste_segb` (2 linhas, `x,y` intactas para o `postgres` depois da trava). O contador antes/depois dentro de `confereBkpsFechadas` ficou inócuo (UPDATE/DELETE de prova rodam em savepoint desfeito) e não conta como evidência.

## Autorrevisão
- Idempotente, sem função (nada para o `_down_drop` varrer), ASCII conferido com `perl`; harness `aplicarArquivo` aceita (1 `BEGIN;`/1 `COMMIT;`).
- A migration não decide "vazio" por `data ?? []`; o helper lança se não achar 2 lojas.
- `LIKE '\_bkp\_%'` com `standard_conforming_strings` padrão; a ordem do laço é por nome (determinístico).
- Efeito no app: nenhum (o app nunca lê backup). Quem usa `service_role`/dono segue lendo.
- Nada em segundo plano; nenhuma porta mexida; `/tmp/dburl.txt` e `~/.sistrama/` intocados.

## Dúvidas / pontos para o revisor
1. **Grants antigos ficam** (`authenticated=arwd` nas 5): sem policy a RLS já devolve 0 linhas/0 afetadas, e o teste prova. Se o dono preferir cinto e suspensório (REVOKE ALL também na migration, como o script), é uma linha, mas muda o que `authenticated` recebe (42501 em vez de 0) e foge do ruling "ENABLE RLS sem policy"; não fiz.
2. **A pós-condição recusa QUALQUER tabela de `public` sem RLS que não seja `_bkp_`**, inclusive tabela de extensão (a cópia não tem nenhuma). Se a produção tiver uma, a migration para com a lista, que é o desenhado ("PARE e olhar"); o Passo 0 deve listar isso antes (Tarefa 13).
3. Se algum `_bkp_*` da produção tiver dono diferente de quem roda o kit, o `ALTER` falha alto com "must be owner" (não engoli o erro).
4. `seg-s5.test.ts` está 0/9 nesta cópia (guarda da S3a, ver acima): primeiro da lista para o coordenador.
6. `usuariosComunsDeDuasLojas` devolve Ave Rara × Delight: serve para testes transacionais de banco, mas a Ave Rara nunca entra em prova de Realtime (tarefas de presença devem escolher as lojas descartáveis).
5. Acrescentei o teste de texto sobre `supabase/consultas/` além do que o briefing pedia (pequeno, só leitura de arquivo, não precisa de banco).
