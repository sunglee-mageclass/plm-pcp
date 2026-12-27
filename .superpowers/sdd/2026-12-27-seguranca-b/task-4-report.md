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

---

## Rodada 1 (correcao do achado I-1 + menores M-1 e M-2) - 27/dez

**Status:** DONE. Commit de codigo + commit deste relatorio (hashes no fim da resposta ao coordenador). Nada novo na migration alem do texto de um comentario de cabecalho (md5 de `fn_seg_card_com_oc` segue `e4169028baed5fa9e6b615cab54b833c`; ida reaplicada na copia local, sem erro).

### I-1 - `tests/integration/lacrado-pedido.test.ts`, caso 21 ([pa] e [pi])
- Reescrito. O revisor apontou os DELETE das linhas 942-952; a prova abaixo mostrou que a quebra comecava ANTES: o **lote** `[card aberto com OC, card lacrado]` (linha ~939) tambem caia em `card_com_oc` (o card aberto e visitado primeiro, a 999803 vem depois do Lacrado so por LINHA, nao por comando). Corrigido junto.
- O que o caso faz agora: (a) 1 lacrado com OC = `lacrado_card_excluir` (o Lacrado vence o `card_com_oc`); (b) lote `[card LIVRE (produto fora de qualquer OC), lacrado]` = recusa tudo com `lacrado_card_excluir` e o livre fica (lote deterministico, sem depender da ordem de visita das linhas); (c) card ABERTO com produto na OC = `42501 card_com_oc` (DETAIL = n da OC, HINT = nome do card), card/vinculo/item intactos; (d) controle: card LIVRE exclui com JWT (a recusa e da OC, nao de excluir card em geral); (e) card REABERTO com produto na OC = `card_com_oc` (prova que o Lacrado nao barra mais); (f) SEM JWT: exclui o card com OC (a FK solta o vinculo, o item da OC fica) e o lacrado, como antes.
- **Prova (o arquivo inteiro morre na montagem por `lacrado500_dep`, md5 de `_exportar_produtos_core` de outra frente):** gerei, so no scratchpad e fora do git, uma copia de `lacrado-pedido.test.ts` com UMA linha trocada (`await aplicaLacrado(c, ate);` -> no-op; a cadeia 469000/470000/480000/510000/520000 ja esta viva na copia local, so a 500000 nao reaplica) e rodei so o caso 21 (`-t "21\)"`):
  - ANTES (arquivo sem a correcao): 2 falhas ([pa] e [pi]) em `recusa()` do lote: recebido `{msg:'card_com_oc', detail:'FORVVE-00001', hint:'Prod LP 1 ...'}` onde o teste esperava `lacrado_card_excluir`. Isto prova o I-1 (e que ele era maior que o relatado).
  - DEPOIS (correcao): 2 passed / 30 skipped, 4 execucoes seguidas verdes.
  - A copia temporaria foi apagada (`git status` limpo dela). Na rodada completa dessa copia (32 casos) 4 falharam por motivos alheios a esta tarefa e ao caso 21: casos 2 [pa]/[pi] (`grade_fora_proporcao`/`lacrado_grade_travada`, estado da copia sem a 500000), caso 20 (ciclo `_down`/`_down_drop` da 510000), e uma execucao isolada do 21 [pa] deu `55P03 lock timeout` (DDL de outras tarefas em paralelo; nao repetiu nas 4 rodadas seguintes).
- O arquivo REAL continua vermelho na montagem ate resolverem o `lacrado500_dep` (herdado, de outra frente); o caso 21 ja esta certo para quando isso acontecer.

### M-1 - comentario "(testado)" do 40P01 (cabecalho da migration, linha 22)
- Esta no CABECALHO (fora do `$fn$`): md5 da funcao nao muda, nenhum teste fixa o texto do arquivo, e nenhum nome de funcao novo foi citado (o `_down_drop` varre so o corpo das funcoes). Texto novo: "(por analise: o ciclo nao foi forcado; as 6 ordens da corrida, PA e PI, nao deram 40P01)". ASCII conferido; `psql -v ON_ERROR_STOP=1 -f` reaplicado sem erro; md5 da funcao igual.

### M-2 - `seg-b-card-com-oc-corrida.test.ts`: casos PI (agora 7 testes: 1-4 PA, **5 e 6 PI**, limpeza)
- 5) PI, Fazer pedido (A) segura x DELETE do card (B): B ESPERA e recebe `42501 card_com_oc` com o numero da OC (`ocs_importado.numero`) e o nome do card; card, produto e item ficam. Sem deadlock.
- 6) PI, ordem inversa: B segura o DELETE, A (`fazer_pedido_importado`) espera o produto; apos o COMMIT de B, A recebe **ok** (medido; igual ao PA: pedido num produto SEM card, card nao existe). `40P01`/`P0409` seriam aceitos.
- O auxiliar compartilhado `lacrado-corrida-helpers.ts` so conhece o PA e NAO foi tocado (usado por ~18 arquivos, varios de outras tarefas em paralelo): o PI tem criacao e limpeza proprias dentro do teste (`criaProdutoPi`, `limpaPi`, rodada ANTES da `Cena.limpa`, no teste de limpeza e no `afterAll`). Liga o modulo `produto_importado` da Loja Teste so se faltar e devolve.
- **Copia limpa, provada por contagem:** `count(*)` exato de TODAS as tabelas de `public` e `auth` (214 tabelas, `query_to_xml`) ANTES e DEPOIS de 2 rodadas completas do arquivo: `diff` vazio; alem disso, linhas com a marca `LCORRIDA` na copia: modelos 0, produtos_importados 0, produtos_acabados 0, audit_log 0; `tenant_config.modules.produto_importado` = true (como antes). O teste de limpeza do proprio arquivo tambem confere 0 em todas as chaves (agora com `produtos_pi`, `itens_de_oc_pi`, `ocs_pi`).

### Testes (todos com DATABASE_URL local, um arquivo por vez)
`seg-b-card-com-oc-corrida` 7/7 (3 rodadas); `seg-b-card-com-oc` 18/18; caso 21 de `lacrado-pedido` 2/2 pela montagem isolada (acima). `npm run build` e `tsc | grep TS2304`: ver linha final da resposta ao coordenador.

### Carries (inalterados)
Tarefa 13: documentar `cards_com_oc` sem portao de pagina/modulo (M-3 do revisor) e o texto de `_grade_comprado_vinculo_trava` em `lacrado.md`. O item 4 do brief (nota da T13) nao foi mexido.
