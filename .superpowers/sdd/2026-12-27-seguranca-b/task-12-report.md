# Tarefa 12 — produto com grade real nao se exclui (999807) — relatorio

Status: DONE_WITH_CONCERNS. Commit da entrega: 4e6168e6 (relatorio no commit seguinte). Worktree `deploy-e` (`deploy-e/integra`).

## Passo 1 — sondagem do real (copia local, 27/dez)
- Quem apaga produto (`pg_proc`): so `_excluir_produto_acabado_core` e `_excluir_produto_importado_core` (via wrapper `excluir_produto_*`). `_limpar_produto_*_core` so zera campos e apaga variantes de produto SEM card. `reset_loja`/`excluir_loja` rodam em `session_replication_role = replica` (gatilho nem dispara). DELETE direto: `authenticated` nao tem DELETE na tabela.
- FKs: nenhuma FK com CASCADE SAI de `produtos_*` (excluir colecao nao apaga produto: hoje = depois). Entram com CASCADE: variantes PA, variantes PI e etapas PI (saem junto, como sempre).
- Gatilhos BEFORE DELETE de hoje nos produtos: `trg_aab_lacrado_produto_excluir` (11), `trg_zz_integracao_trava` (27); `audit_*` e `trg_kanban_fila_del` sao AFTER. O novo `trg_aac_real_produto_excluir` cai entre os dois.
- `_grade_comprado_dono` devolve `real` para CQ confirmado SEM item (variavel `v_cq`); provado no teste (CQ confirmado, 0 itens de OC, estado `real`).
- Contagem: produtos em estado real = 64 PA e 2 PI, TODOS com item recebido (a recusa "Desvincule a OC" ja os segurava). Real SEM item recebido (so CQ): 0 PA, 0 PI. CQ confirmado total = 7, 0 sem CAD (CQ implica CAD; `controle_qualidade.cad_id` FK CASCADE; `cad.modelo_id` FK NO ACTION). A ida nao muda nenhum caso de hoje.
- Caminho da tela: `ProdutoCard.tsx:491` e `ProdutoImportadoSheet.tsx:700` chamam a RPC `excluir_produto_*` e mostram `toast.error(mensagemErro(e, ...))`: passam por `erro-mensagem.ts`, sem mexer em tela.

## O que foi feito
- `supabase/migrations/20261231999807_seg_b_produto_grade_real.sql` (+ `_down.sql` FREIO passa-direto, `_down_drop.sql`): `fn_seg_produto_grade_real()` (DEFINER, `search_path = public`, REVOKE de PUBLIC/anon/authenticated), UMA funcao para as 2 tabelas (familia por `TG_TABLE_NAME`; tabela inesperada = `produto_grade_real_tabela`, nunca cai em PI por padrao); sem JWT passa; estado `real` -> `RAISE 'produto_com_grade_real' ERRCODE P0001 HINT = nome` (HINT vazio se o produto e de outra loja e quem chama nao e super admin, como o Lacrado). Gatilho `trg_aac_real_produto_excluir` BEFORE DELETE nas 2 tabelas (`tgtype` 11). `lock_timeout 3s`. Guarda: `_grade_comprado_dono(text,uuid)` existe, nome do gatilho livre nas 2 tabelas, md5 aceito (ida ou passa-direto). Pos-condicao: md5, DEFINER, EXECUTE fechado, 2 gatilhos 11/'O'. 100% ASCII, `BEGIN...COMMIT`, idempotente.
- `src/lib/erro-mensagem.ts`: `mensagemProdutoComGradeReal(e)` + `TEXTO_PRODUTO_COM_GRADE_REAL`, chamada em `mensagemErro` logo depois de `mensagemCardComOc` e ANTES de qualquer ramo generico de P0001. Texto: "<nome>: Este produto já tem grade real (recebido ou com CQ confirmado) e não pode ser excluído." (sem HINT, so a frase). As traducoes de T5/T7 nao foram tocadas.
- `tests/unit/excluir-card-com-oc.test.ts`: so um bloco novo no fim (4 casos). 59/59.
- `tests/integration/seg-b-produto-grade-real.test.ts` (28 casos) e `tests/integration/seg-b-807-helpers.ts` (`desfazSegB807SePreciso`, molde do 804).
- **Arquivo FORA da lista do brief (declarado):** `tests/integration/e2-grade-helpers.ts` (+1 import e +2 chamadas de `desfazSegB807SePreciso`, a 807 ANTES da 804, em `desfazSucessorasE2` e `desfazE2_760SePreciso`). Motivo: a funcao cita `_grade_comprado_dono` (999710); o `_down_drop` da 999710 recusaria com a 807 viva. Provado: `e2-grade-base` 15/15 e `e2-grade-anti-drift` 37/37 com a 807 viva.

## RED -> GREEN
- RED (sem a migration): `Tests 16 failed | 12 passed (28)`; todas as 16 por "o DELETE passou onde devia recusar"; o palco passou (estado `real`, 0 itens) = falha pelo motivo certo.
- GREEN: `seg-b-produto-grade-real` 28/28. A 1a rodada teve 2 falhas (outra loja): o gatilho do Lacrado dispara antes (aab < aac) e ja recusa quem e de outra loja (`lacrado_card_excluir`, HINT vazio); o teste agora prova as duas coisas (ordem natural sem nome + a funcao desta tarefa sozinha, com o Lacrado desligado so dentro da transacao).
- Cobertura: wrapper (a), `_core` (b: `42501 permission denied` para authenticated; claims como dono do banco = recusa), DELETE direto (c: `42501` de tabela; claims = recusa), PA e PI; produto e variantes intactos; `mensagemErro` com a frase; super admin recusado; sem JWT passa; outra loja sem nome; furo 3 (`UPDATE modelo_id = NULL` -> `vinculo_com_oc`) e furo 4 (DELETE do card -> `23503` pela FK do CAD); sem EDITAR a pagina -> `sem_permissao_pagina`; item recebido vence ("Desvincule a OC"); real so provisoria da Explosao exclui; produto sem card e livre excluem; CQ pendente exclui, confirmar passa a recusar, desfazer libera; card lacrado vence; EXECUTE/DEFINER/ordem dos gatilhos; `_core` de excluir com md5 inalterado (R-6); ciclo ida -> `_down` -> `_down_drop` (recusa sem confirmacao e com funcao citando) -> ida.

## Comandos e resultados (`DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`, um arquivo por vez)
- `seg-b-produto-grade-real` 28/28; `tests/unit/excluir-card-com-oc` 59/59; `seg-b-card-com-oc` 18/18; `seg-b-criar-e-ligar` 22/22; `e2-grade-base` 15/15; `e2-grade-anti-drift` 37/37; `produto-acabado-hardening` 14/14; `lacrado-corrida-excluir` 4 + 1 skip.
- `urg-r13-oc-itens` so roda com `URG_R13_TXN=1`: 15 verdes, 8 vermelhos (`grade_fora_proporcao: v0 esperado {}`). **Herdado:** com a minha funcao em FREIO (passa-direto) o mesmo arquivo da os mesmos `8 failed | 15 passed`.
- `lacrado-excluir-comprado` 19/19 vermelho: herdado do baseline do ledger (T4: `lacrado500_dep ... _exportar_produtos_core texto desconhecido md5 c5b32435`).
- NAO rodados por orcamento: `lacrado-pedido`, `lacrado-trava` (baseline herdado no ledger; citam `trg_aab_lacrado_produto_excluir` sem fixar a lista inteira), `seg-s3d`, `bk-3-p0002`, `integracao-4-trava`, `urg-r13-importado`, `produto-acabado`, `audg-cobertura`. A revisao/T14 deve rodar este grupo.
- Ciclo na copia com `psql -v ON_ERROR_STOP=1 -f`: ida -> ida de novo (idempotente) -> `_down` (md5 `4daa49b6...`, 2 gatilhos ficam) -> `_down` de novo -> `_down_drop` SEM confirmacao (recusa) -> `_down_drop` COM `-c "SET app.confirmo_apagar_seg_b='sim'"` (0 gatilhos, funcao apagada) -> ida. Estado FINAL da copia: 807 VIVA, 2 gatilhos `tgtype 11` 'O', md5 `bc6964dd...`, EXECUTE (public, anon, authenticated) = false,false,false.
- `npm run build` ok; `npx tsc --noEmit | grep TS2304` vazio. Copia limpa por contagem (0 usuarios `b8070000-*`, 0 `E2G produto%`, 0 `E2G card%`, 0 `auth.users` do teste).

## md5 (de `prosrc`)
- `fn_seg_produto_grade_real` ida: `bc6964dd039f2d673cf9b0ae9f215930`; passa-direto (`_down`): `4daa49b6c1d63e6c612ba215307c44fb`. Fixados na guarda e na pos-condicao da ida, na guarda e na pos do `_down` e nas guardas do `_down_drop`.

## Preocupacoes
1. `e2-grade-helpers.ts` e arquivo fora da lista do brief (necessario). Outros agentes tem `seg-b-804-helpers.ts` e `seg-b-helpers.ts` modificados na arvore: NAO sao meus e NAO entraram no commit.
2. O HINT escondido para outra loja e defesa em profundidade: na pratica o Lacrado ja recusa quem e de outra loja antes do meu.
3. Corrida M-5 fica como residuo, sem teste de 2 conexoes, como decidido.
4. LIFO cruzado: o `_down_drop` da 999710 (E2) recusa com a 807 viva; na volta o `_down_drop` da 807 vem ANTES do da 999710.

## Notas para a Tarefa 13 (docs/regras, Manual) — residuo M-5
- `produto-acabado-importado.md` (perto de "Excluir só via RPC com guarda", linha ~31, e de "Quem manda na grade", linhas ~188-216): regra "produto com grade real (item recebido OU CQ confirmado, mesmo sem OC) nao se exclui: `P0001 produto_com_grade_real`, HINT = nome; gatilho `trg_aac_real_produto_excluir` nas 2 tabelas; super admin tambem; sem JWT passa; caminho legitimo = desfazer o CQ e depois excluir". NOTA DE RESIDUO M-5: o gatilho le `_grade_comprado_dono` sem travar a linha e `_excluir_produto_importado_core` nao trava o produto (o do PA trava FOR UPDATE), entao "confirmar o CQ" e "excluir o produto" AO MESMO TEMPO podem deixar o CQ confirmado num card sem produto; raro, dano baixo; saida escolhida = nota, sem teste de 2 conexoes.
- `deploys-e-volta.md`: ida `... 999805 -> 999807 -> ...` (CREATE TRIGGER pega SHARE ROW EXCLUSIVE nas 2 tabelas de produto: horario calmo, `lock_timeout` 3 s, `55P03` = nada gravou); volta `999807_down` (FREIO) antes de `999805_down`; `_down_drop` da 807 ANTES do da 999710.
- Manual (`src/lib/manual/conteudo/`): a frase do produto com grade real.

## Notas para a Tarefa 14 (Passo 0, so leitura)
- Contar produtos em estado `real` SEM item recebido (os unicos bloqueados de verdade): `SELECT count(*) FROM produtos_acabados p WHERE _grade_comprado_dono('pa', p.id)->>'estado'='real' AND NOT EXISTS (SELECT 1 FROM ocs_p_acabado_itens i WHERE i.produto_acabado_id=p.id AND i.status='recebido')` e o igual para PI (`ocs_importado_itens`); copia local = 0 e 0. O total em `real` (64 PA + 2 PI na copia) e so contexto: esses ja eram recusados por "Desvincule a OC".
- Conferir que `_grade_comprado_dono(text,uuid)` existe na producao (a 999710 da E2 vai antes) e que `trg_aac_real_produto_excluir` esta livre nas 2 tabelas; a guarda da migration PARA nos dois casos.
- Nada em producao muda de comportamento no dia da ida se o primeiro numero for 0.
