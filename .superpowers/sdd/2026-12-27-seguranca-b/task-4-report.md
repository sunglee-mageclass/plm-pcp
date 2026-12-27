# Tarefa 4 — card com produto em OC nao se exclui (20261231999803) — relatorio

**Status:** DONE_WITH_CONCERNS (concerns = 3 arquivos de teste herdados vermelhos que nao dependem desta tarefa; 1 duvida de uma linha; carries abaixo).

## Entregue (commit de codigo + commit deste relatorio)
- `supabase/migrations/20261231999803_seg_b_card_com_oc.sql` (+ `rollback/..._down.sql` FREIO e `..._down_drop.sql`), JA APLICADA na copia local (md5 vivo de `fn_seg_card_com_oc` = `e4169028baed5fa9e6b615cab54b833c`; passa-direto do `_down` = `5c969f3d56e5800d28af838ba827d1ea`). Ida aplicada 2x (idempotente), `_down`, ida de novo, `_down_drop` sem GUC (recusa): conferidos por psql. A copia termina com a ida VIVA.
- `fn_seg_card_com_oc()` + gatilho `trg_aac_oc_card_excluir` (BEFORE DELETE em `modelos`; ordem: `trg_aaa_seg_pagina` < `trg_aab_lacrado_card_excluir` < ele < `trg_modelo_versao_congelar_captura` < `trg_zz_integracao_trava_del`, provado em teste). Sem JWT passa; com JWT trava produto PA e depois PI (`ORDER BY id FOR UPDATE`, comandos separados) e SO ENTAO le o item (decide por EXISTENCIA do item, nao por `numero IS NOT NULL`; sem atalho por `OLD.origem`). `42501 card_com_oc`, DETAIL = n da OC, HINT = nome do card; vazios se card de outra loja e quem chama nao e super admin. Vale para super admin (R-2).
- `cards_com_oc(uuid[])` (wrapper, EXECUTE so `authenticated`) + `_cards_com_oc_core(uuid[])` (fechado). Login obrigatorio; so cards da loja; max 2.000 ids (`P0001 cards_com_oc_muitos`); sem portao de modulo/pagina (como `opcoes_colecao_modelos`). Mesma consulta/ordem do numero do gatilho (teste: DETAIL == oc_numero).
- Nenhuma funcao cita `_grade_comprado_*`, nem nomes varridos por outros `_down_drop` (LIFO ok). Sem acento nos 3 arquivos SQL.
- Testes: `tests/integration/seg-b-card-com-oc.test.ts` (18) e `tests/integration/seg-b-card-com-oc-corrida.test.ts` (5, 2 conexoes). Nao usam `seg-b-helpers.ts` (so `db.ts`, `mig-txn`, `e2-grade-helpers`, `lacrado-corrida-helpers`).
- Teste LEGADO alterado: `e2-grade-anti-drift.test.ts` (caso "excluir o card COM OC"): ANTES afirmava "excluir o card com OC segue passando" (`{erro:null,n:1}`) com JWT; DEPOIS afirma recusa `42501 card_com_oc` com JWT (produto segue ligado) e mantem o que o caso provava (o gatilho de vinculo PULA a exclusao do card) apagando o card SEM JWT. 37/37 verdes.

## RED -> GREEN
RED (antes da migration): 15 de 18 falhavam (23503 do CAD, 42883 funcao inexistente...). GREEN: 18/18 + corrida 5/5.

## Resultados medidos da corrida (cobre o M-4)
1. Fazer pedido (A segura) x DELETE (B): B ESPERA e recebe `card_com_oc` com o numero da OC; card, produto e item ficam. Sem 40P01.
2. DELETE (B segura) x Fazer pedido (A): A espera o produto; apos o COMMIT de B, A recebe **ok** (pedido criado num produto SEM card; card nao existe) — igual ao brief.
3. Salvar da OC com item NOVO (A segura) x DELETE (B): B espera e recebe `card_com_oc`.
4. DELETE (B segura) x Salvar da OC com item novo (A): A recebe **P0409 conflito_versao: produto** (a trava de card/produto relê o vinculo) e nenhum item grava; card nao existe.
Nenhum caso deu 40P01. Nao forcei o ciclo de deadlock (A com lock do produto sem tocar o card) — o brief aceita 40P01 e a analise de codigo diz que sai desfeito pelo Postgres.
**Limpeza provada por contagem pela marca `LCORRIDA <rodada>`:** antes = 0 em todas as chaves (modelos, produtos, itens de OC, OCs, CAD, users, auth.users, permissoes, grupos, categorias, empresas, cores, auditoria); depois do `limpa` = 0 em todas (teste final do arquivo) e `SELECT count(*) ... LIKE '%LCORRIDA%'` na copia = 0/0/0/0/0.

## Outros testes rodados (com a 999803 viva)
Verdes: `e2-grade-anti-drift` 37/37, `integracao-4-trava` 20 (+4 skip herdados), `lacrado-corrida-excluir` 4 (+1 skip), `lacrado-corrida` 5/5, `e2-grade-base` 15/15, `e2-grade-oc-corrida` 21/21, `seg-b-card-com-oc` 18/18, `seg-b-card-com-oc-corrida` 5/5.
Vermelhos, IDENTICOS com a 999803 em FREIO (baseline medido): `lacrado-trava` 1/29 (caso 3), `lacrado-excluir-comprado` 19/19, `lacrado-pedido` 32/32 — todos por `lacrado500_dep: _exportar_produtos_core ... texto desconhecido (md5 c5b32435...)` = md5 de OUTRA frente (Exportar), herdado, nao tem relacao com esta tarefa. Nao rodei `e2-grade-corrida`, `audg-gravadores`, `fechamento-trava-estrutural`, `e2-grade-acerto`, `mod-antidrift` (limite de uso de ferramentas): ficam para a revisao / Tarefa 13.
`npm run build` exit 0; `npx tsc --noEmit | grep TS2304` vazio.

## Duvida (1 linha)
`cards_com_oc` SEM login: escolhi **recusar** (`42501 nao_autenticado`), nao devolver vazio ("login obrigatorio"; mesma frase dos `_fazer_pedido_*_core`); `anon` nem executa (permission denied). Testado. Se o dono preferir vazio, e 1 linha.

## Carries
- **Tarefa 5 (tela):** consumir `cards_com_oc` em blocos de <= 2.000; traduzir `card_com_oc` em `erro-mensagem.ts` com DETAIL (n da OC): "Este card tem produto em pedido de compra (OC n <n>). Para excluir o card, tire antes o produto da OC."; tela deve tratar tambem `40P01`/`P0409` do Fazer pedido/Salvar da OC (perdedor da corrida).
- **Tarefa 13 (docs):** NAO editei `lacrado.md`/`seguranca.md`/Manual; o comentario de `_grade_comprado_vinculo_trava` ("NAO cobre ... exclusao do card") NAO foi tocado (a correcao do texto vai para `lacrado.md`). Registrar: tecido em OC (`modelo_tecido_oc_links`) fora da trava (D9); `mod-antidrift` nao foi rodado (RPC nova de leitura sem `_exige_modulos`, nao entra em `DONOS`).
- **Tarefa 14 (Passo 0/kit):** a 999803 pega SHARE ROW EXCLUSIVE em `modelos` por instantes (lock_timeout 3s); aplicar em horario calmo; entra na ordem de ida/volta depois da 999801 e antes do site; `_down` (FREIO) sem trava de tabela.
- Revisor: confirmar o ciclo `ida -> _down -> _down_drop -> ida` (teste) e que o gatilho nao cita nada de outras frentes.
