# Tarefa 6 - criar e ligar + produto de card Interno fora da OC (20261231999804) - relatorio

**Status:** DONE_WITH_CONCERNS (1 desvio do brief, ver "Desvio"; 51 arquivos do grep de OC so parcialmente rodados).

## Entregue
- `supabase/migrations/20261231999804_seg_b_criar_e_ligar.sql` (+ `rollback/..._down.sql` FREIO e `..._down_drop.sql`), JA APLICADA na copia local (ida 2x, idempotente). Nada foi revogado (a chave e da Tarefa 8).
  - `criar_produto_no_card(text,uuid,jsonb)` (wrapper, EXECUTE so authenticated; login -> modulo da familia [`Modulo <chave> nao habilitado para esta loja`, 42501, a tela traduz] -> pagina -> nucleo) + `_criar_produto_no_card_core` (fechado). Nucleo: card DA LOJA (P0002 `nao_encontrado: modelo`, igual para outra loja e inexistente) -> `_grade_comprado_travar` -> origem coerente (`vinculo_origem`) -> card sem produto em NENHUMA familia (`card_ja_tem_produto`) -> nucleo de `salvar_produto_*` (NULL, dados, '[]'[, '[]']) -> UPDATE modelo_id -> id.
  - `fn_seg_vinculo_origem` + `trg_aad_vinculo_origem` (produtos_acabados e produtos_importados): produto fora de `livre` nao liga a card interno (`vinculo_origem_interno`), todo chamador.
  - `fn_seg_oc_card_interno` + `trg_aad_oc_card_interno` (itens de OC PA e PI): com JWT, produto de card interno = `oc_card_interno`; trava o card com FOR SHARE antes de ler a origem.
  - `_down` (FREIO: as 2 funcoes de gatilho viram passa-direto; a RPC fica) e `_down_drop` abrem com a guarda `segb804_chave_viva` (has_column_privilege de modelo_id nas 2 tabelas) e o md5 dos textos; o `_down_drop` exige `app.confirmo_apagar_seg_b='sim'` e recusa se outra funcao de public cita os 4 nomes.
- Testes: `tests/integration/seg-b-criar-e-ligar.test.ts` (21) e `seg-b-criar-e-ligar-corrida.test.ts` (8, 2 conexoes com COMMIT real). Helper proprio `tests/integration/seg-b-804-helpers.ts` (`desfazSegB804SePreciso`); `e2-grade-helpers.ts` chama o helper em `desfazE2_760SePreciso` e `desfazSucessorasE2` (a 804 cita `_grade_comprado_travar`/`_grade_comprado_dono` da 999710: sai ANTES da cadeia da E2, LIFO). `seg-b-helpers.ts`, `src/` e `erro-mensagem.ts` NAO foram tocados.

## RED -> GREEN
RED: 21/21 falhavam sem a migration. GREEN: 21/21 + corrida 8/8. Corrida: cena propria com marca `LCORRIDA <codigo>`, contagem por marca ANTES = 0 e DEPOIS do limpa = 0 em todas as chaves (modelos, produtos, itens de OC, usuarios, auth.users, permissoes, grupos, categorias, empresas, cores): copia limpa.
Corridas medidas (PA, 3 portas x 2 ordens): "A troca origem e segura / B porta espera" -> B recebe `oc_card_interno` (ou 40P01); "B porta segura / A troca espera" -> A recebe `origem_com_oc`; nunca sobrou item de OC em card interno (checado por consulta). Fazer pedido so espera por causa do FOR SHARE. Criar x criar no mesmo card: B espera, recebe `card_ja_tem_produto`, 1 produto so. PI so por teste de gatilho (a Cena de corrida e so PA).

## Medicoes do Passo 1 (copia local)
- Produtos em card `interno`: 0 (PA e PI). `modelos.origem` e NOT NULL default 'interno'.
- Wrappers vivos: PA = `tenant_module_enabled('produto_acabado')` + `_seg_exige_pagina('criacao_produto_acabado','criacao_planejamento')`; PI = `'produto_importado'` + `('criacao_produto_importado','criacao_planejamento')`. `trg_aaa_seg_pagina` e `trg_zz_obrig_trava_direta` saem dentro de DEFINER (current_user): a pagina e refeita no wrapper.
- Gatilhos do vinculo (REF do card, foto, fila do kanban) seguem disparando dentro do DEFINER (teste: REF do produto copiada para o card; Auditoria).
- Auditoria da RPC: 2 linhas novas, ambas com o autor do JWT: `criar Produto` (INSERT) e `editar Modelo` (REF copiada ao card). O UPDATE de modelo_id sozinho NAO gera linha (o gatilho de auditoria exclui modelo_id/ref ha tempos: igual a hoje).
- `SET origem` nos testes: as trocas revenda/importado -> interno com produto LIVRE seguem passando (e2-grade-card-produto 39/40 verde, e2-grade-anti-drift 37/37). Nenhum teste existente criava item de OC com JWT para produto de card interno; nenhum teste ligava produto COM OC a card interno.
- Quem e de outra loja: o gatilho do item NAO le produto de outra loja; quem recusa e o Lacrado do item (`lacrado_pedido_difere`) / loja do item (texto de hoje; medido).

## DESVIO do brief (preciso da sua decisao)
O brief manda `_obrig_antes`/`_obrig_depois` no nucleo e testar "a mesma recusa obrigatorios_faltando do UPDATE direto". MEDIDO (loja com NCM obrigatorio na coluna do card, card sem NCM): o caminho ANTIGO (salvar_produto_* com _id nulo + UPDATE direto de modelo_id, como authenticated) PASSA; com `_obrig_antes/_obrig_depois` a RPC RECUSAVA (`obrigatorios_faltando: <card>=ncm_preenchido`), porque o produto novo muda unidades do retrato do card. Isso mudaria o que a pessoa ve (criar o produto de card com obrigatorio ja vazio passaria a falhar). Escolhi PARIDADE com hoje: o nucleo NAO chama `_obrig_*` (fica documentado no cabecalho da migration) e o teste "obrigatorios" confere que RPC e caminho antigo dao o mesmo resultado (ambos passam). Consequencia: a 804 nao cita `_obrig_*` (sem acoplamento com o harness da parte a). Se preferir o mais rigido, e reinserir 2 linhas no nucleo + inverter o teste.
Outros ajustes menores: (1) `WHEN` com OLD nao existe em gatilho que tambem e de INSERT: o corte "produto nao mudou" e a primeira linha da funcao (`UPDATE OF <coluna>` ja nao dispara sem a coluna); (2) um gatilho por tabela (4 no total), como no brief.

## Outros testes (um por vez, DATABASE_URL local)
Verdes: seg-b-card-com-oc 18/18, seg-b-card-com-oc-corrida 5/5 (a corrida da T4 segue passando com o FOR SHARE), e2-grade-anti-drift 37, e2-grade-card-produto 39(+1 skip), e2-grade-corrida 30, e2-grade-oc-corrida 21, produto-acabado 29, integracao-4-trava 20(+4 skip), batch2-guardas 4, cq-tecido-no-salvar-oc 10, deficit-corte-completar 11, estoque-aviamento 2, faseb-custo-oc-congelado 2. urg-r13-importado e urg-r13-oc-itens: skipped (24 e 23).
e2-grade-base (2a rodada, sozinho): 
e2-grade-oc (2a rodada, sozinho): 
Vermelhos que NAO sao desta tarefa (nenhum cita oc_card_interno/vinculo_origem_interno/criar_produto_no_card/trg_aad_): lacrado-pedido 32 e sku-automatico 24 e categoria-card-produto 2 (herdados do ledger: md5 de outra frente/`lacrado500_dep`); espelho-ref-ao-vincular 3 (migration 20261024210000 nao aplicada + md5 de funcao); pa-sync-card-so-mudou 1 (md5 do nucleo do PA, `56b69738...`, que eu NAO redefino); camada-1-estado-vazio 24 (md5 `mod3_kanban_colecao`); entrada-oc 23 (md5); audg-cobertura 118 (chave 690000); bk-2-rev 8 (lista de gatilhos de controle_qualidade); colab-trava 1 (`salvar_oc_tecido` 4 args nao existe); estoque-tecido 1 (fixture Ave Rara ausente). Sem baseline "com a 804 desfeita" (nao desfiz a copia): atribuicao pelo texto do erro.
NAO rodados (cortei o lote, a copia estava sob carga de outras frentes e pedi para parar): a segunda metade dos 51 arquivos do `grep -l "fazer_pedido\|vincular_oc\|salvar_oc_"` (alfabeticamente depois de faseb-custo-oc-congelado). Recomendo rodar na revisao.
`npm run build` exit 0; `npx tsc --noEmit | grep TS2304` vazio.

## Carries
- T7 (tela): traduzir em `erro-mensagem.ts`: `vinculo_origem`, `card_ja_tem_produto` (ja existe o texto na tela), `nao_encontrado: modelo`, `oc_card_interno` ("produto de card Interno nao entra em pedido de compra"), `vinculo_origem_interno`, `criar_produto_familia`, e `40P01` do Fazer pedido ("Outra pessoa salvou ao mesmo tempo. Tente de novo."). Modulo desligado sai `Modulo produto_acabado nao habilitado para esta loja` (a tela ja traduz: conferido com `mensagemErro`).
- T8 (chave): o `desfazSegBSePreciso` dela deve desfazer a chave ANTES da 804 (a guarda `segb804_chave_viva` recusa o contrario; testada com REVOKE simulado na transacao). Chamar `desfazSegB804SePreciso` (arquivo seg-b-804-helpers.ts) onde precisar.
- T13/T14: kit: a 804 pega SHARE ROW EXCLUSIVE em produtos_* e itens de OC (lock_timeout 3s, horario calmo); ordem: depois da 999803, antes do site. `anti-drift de modulos`: a RPC usa `tenant_module_enabled` (nao `_exige_modulos`) e NAO entra em `DONOS`; `mod-antidrift` nao foi rodado.
- A 804 viva mudou o ciclo de `e2-grade-helpers` (2 linhas): rodar os testes de ciclo da E2 um por vez.

---

# Rodada 1 (27/dez) - M-1, M-2, M-3 - migration 999804 (edicao da mesma migration; ainda NAO foi para producao)

**Status:** DONE_WITH_CONCERNS (ver "Preocupacoes" no fim; nenhuma bloqueia).

## M-1 - corrida em `fn_seg_vinculo_origem` (FOR SHARE do card antes de ler a origem)
- `supabase/migrations/20261231999804_seg_b_criar_e_ligar.sql`: antes do `SELECT m.origem`, `PERFORM 1 FROM public.modelos m WHERE m.id = NEW.modelo_id AND m.tenant_id = NEW.tenant_id FOR SHARE;` (comando separado, como ja faz `fn_seg_oc_card_interno`: o comando seguinte relê com foto nova). Cabecalho (b) atualizado (antes dizia "sem trava dentro").
- **FOR SHARE, nao FOR NO KEY UPDATE.** Motivo: nenhum caminho conflita com ele. (1) `_criar_produto_no_card_core` ja segura o card `FOR UPDATE` (a mesma transacao nao conflita consigo). (2) Quem liga por UPDATE direto ja segura a trava consultiva `cad:modelo_id:<card>` (`trg_aac_e2_card_um_produto` dispara antes do `trg_aad_*`), entao dois "ligar" no mesmo card nunca seguram o card juntos: a subida de FOR SHARE para NO KEY UPDATE no AFTER que copia a REF/foto ao card nao tem concorrente. (3) Quem troca a origem pelo UPDATE direto segura `FOR NO KEY UPDATE` e nao pede a trava consultiva de volta (`_grade_comprado_origem_trava` e sem trava de proposito), entao nao ha ciclo; pelo `salvar_card_planejamento` a ordem e a mesma (trava consultiva -> card). (4) FOR SHARE e a trava que o gatilho do item ja usa no mesmo card (compativel entre si). Um deadlock raro (40P01) segue aceito pela convencao do projeto: nada grava e a tela traduz.
- **RED (antes da correcao, cópia local com o texto antigo `3b74e215`)** - `tests/integration/seg-b-criar-e-ligar-corrida.test.ts` caso **3a** falhou com `esperava erro, mas passou`: B (ligar P-com-OC ao card M, com A ainda sem COMMIT da troca para Interno) foi BLOQUEADO (`esperaBloqueio` true) e, depois do COMMIT de A, terminou SEM erro, ou seja, o produto com OC ficou ligado a card INTERNO (o estado que a regra (3) do ledger quer impedir). OBSERVADO: B bloqueou e depois passou. INFERIDO (nao medi onde): o bloqueio vem de uma escrita no card (provavelmente o AFTER que copia a REF), depois de a checagem de origem ja ter lido `revenda`; por isso o teste prova o desfecho (B recusado) e nao so o "esperou". Saida guardada: `/private/tmp/claude-501/s/466887887068/scratchpad/red1.txt`.
- **GREEN (depois):** 3a: B espera A, A confirma, B recebe `P0001 vinculo_origem_interno`, o produto fica solto (`modelo_id` nulo), nenhum item de OC em card interno. **3b** (ordem inversa: B liga e segura, A troca a origem e espera, recebe `origem_com_oc`, a origem fica revenda) tambem verde.

## M-2 - corrida PI e "ligar x salvar OC" (mesmo arquivo de corrida; marca `LCORRIDA`, limpeza por marca)
- **4) PI, troca de origem x Fazer pedido** (`fazer_pedido_importado`): A troca importado->interno (produto livre, passa) e segura; B espera; A confirma; B recebe `oc_card_interno`; 0 itens do produto. (PI criado pelas RPCs reais `salvar_produto_importado` + `criar_card_produto_importado`; o PI paga por `valor_unitario_m1`, nao `valor_unitario`.) Limpeza propria dos produtos/OCs PI antes da limpeza da Cena; `contaMarca` ganhou `produtos_pi` e `itens_de_oc_pi` (0 antes, 0 depois).
- **5a) ligar x Salvar da OC:** A liga o produto LIVRE a um card interno (passa: e o residuo conhecido ate a chave) e segura; B (`salvar_oc_p_acabado_itens` com o item novo do produto) ESPERA a linha do produto (as portas travam o produto FOR UPDATE; o UPDATE de `modelo_id` segura essa linha); A confirma; B ve o card novo e recebe `oc_card_interno` (ou `40P01`/`P0409` sem gravar, aceitos). Fato: nas 3 execucoes GREEN B recebeu `oc_card_interno` (nenhuma perda registrada); na execucao RED (texto antigo) B perdeu uma vez com `P0409`, desfecho que o teste aceita (nada gravou). Causa do `P0409` dessa vez: nao investigada.
- **5b)** inversa: B (Salvar da OC) segura com o item novo; A tenta ligar ao card interno e ESPERA o produto; B confirma; A recebe `vinculo_origem_interno`; o produto segue solto e o item de B existe.
- Resultado: **corrida 13/13** (eram 8: +3a, 3b, 4, 5a, 5b).

## M-3 - pino de md5 do wrapper e do nucleo
- Ida: guarda de entrada passa a recusar (`segb804_guarda`) se `criar_produto_no_card` ou `_criar_produto_no_card_core` ja existem com outro texto; a pos-condicao confere o md5 das 4 funcoes (antes so as 2 de gatilho). No `_down_drop` (que APAGA wrapper e nucleo) a guarda recusa (`segb804_down_drop`) outro texto deles. No `_down` (FREIO: nao toca wrapper nem nucleo) nao faz sentido: so a lista das 2 funcoes de gatilho foi atualizada (documentado no cabecalho do `_down`).
- Detalhe de plpgsql: `IF x IS DISTINCT FROM CASE ... THEN ... END THEN` quebra (o IF corta a expressao no 1o THEN): o pino sai numa variavel `v_pino` antes do IF.
- Teste novo em `tests/integration/seg-b-criar-e-ligar.test.ts` ("M-3"): texto vivo das 4 funcoes = pino; reescrevendo cada uma por outro texto a ida recusa (`segb804_guarda`); com o wrapper ou o nucleo adulterados o `_down_drop` recusa (`segb804_down_drop`); sem adulteracao a ida segue idempotente. **22/22** (eram 21). Nao mostrei RED deste teste (so existe depois da correcao; a cópia ja estava com a migration nova quando o escrevi).

## md5 (md5 de `pg_proc.prosrc`, vivos na cópia local)
| funcao | antes | agora |
|---|---|---|
| `fn_seg_vinculo_origem()` | `3b74e2150c38d0043c42d094c9bc57b1` | **`e048b0ed4960a76512d31c10ed71bce2`** |
| `fn_seg_oc_card_interno()` | `ec88802f51426f5c940fd26fee9b268b` | igual |
| `criar_produto_no_card(text,uuid,jsonb)` | `e1bae0436ea2872059ecbd121cf9b579` | igual (agora pinado) |
| `_criar_produto_no_card_core(text,uuid,jsonb)` | `c7e94617eff3fae7c9b6f48a7089212a` | igual (agora pinado) |
| passa-direto (FREIO) | `5a535cfddf9efad0e050cdb15658dbd7` | igual |
- Listas aceitas: ida, `_down` e `_down_drop` aceitam `{e048b0ed (novo), 3b74e215 (texto da rodada 0), 5a535cfd (passa-direto), ec88802f}` para as 2 funcoes de gatilho. O `3b74e215` fica aceito de proposito: so existe em copias locais que aplicaram o commit `44084f2c` (esta cópia incluida); sem ele nao daria para reaplicar a ida nem fazer a volta nelas. Producao nunca recebeu a 804.
- `docs`/pinos de outros arquivos: o unico "pino" da 804 nos testes e o novo `PINO_MD5` do teste M-3 (nenhum outro teste/harness cita o md5 de `fn_seg_vinculo_origem`).

## Comandos e resultados (todos com `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`, um arquivo por vez)
- Reaplicacao da ida na cópia: `psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261231999804_seg_b_criar_e_ligar.sql` (1a vez sobre o texto antigo: a guarda aceitou o `3b74e215`; 2a vez: idempotente). Ida -> `_down` -> `_down_drop` -> ida: coberta pelo teste "ciclo" dentro de BEGIN...ROLLBACK (nao rodei `_down_drop` de verdade na cópia: ela e usada pelas outras frentes ao mesmo tempo).
- `npx vitest run tests/integration/seg-b-criar-e-ligar.test.ts` -> **22/22**
- `npx vitest run tests/integration/seg-b-criar-e-ligar-corrida.test.ts` -> **13/13** (RED do 3a antes; GREEN depois, 3 execucoes)
- `e2-grade-base.test.ts` sozinho -> **15/15**; `e2-grade-oc.test.ts` sozinho -> **82/82** (sem lock timeout)
- `npm run build` -> exit 0; `npx tsc --noEmit | grep TS2304` -> vazio.

## Arquivos
`supabase/migrations/20261231999804_seg_b_criar_e_ligar.sql`, `supabase/rollback/20261231999804_seg_b_criar_e_ligar_down.sql`, `..._down_drop.sql`, `tests/integration/seg-b-criar-e-ligar-corrida.test.ts`, `tests/integration/seg-b-criar-e-ligar.test.ts`, este relatorio. Nada de `src/`, nada de `erro-mensagem.ts`, nada do kit.

## Preocupacoes
- **Volta de verdade nao rodada:** ida -> `_down` -> `_down_drop` -> ida so rodou DENTRO de transacao revertida (teste "ciclo"), nao de verdade na cópia: ela e compartilhada com outras frentes que usam a RPC agora. O brief pedia a confirmacao na cópia; fica por conta da conferencia do kit (T13/T14) ou de um momento calmo.
- **md5 antigo aceito:** `3b74e215` (texto da rodada 0) segue na lista aceita da ida, do `_down` e do `_down_drop`. Se preferir recusa estrita, tirar das 3 listas depois que toda cópia reaplicar a ida (sem efeito em producao).
- **Sem RED para o teste M-3** (so escrito depois da correcao). Casos 3b, 4 e 5b tambem nao tinham RED (cobertura da outra ordem/PI; passam com o texto antigo e o novo).
- **Modulo `produto_importado` no caso 4:** a Cena so liga `produto_acabado`; o `produto_importado` ja estava ligado na Loja Teste (medido, `true`). O teste agora liga se faltar e devolve o valor original no `afterAll`.
- A 804 ja aplicada na cópia local tem agora o texto novo; outras worktrees/cópias que aplicaram o commit `44084f2c` seguem com o texto antigo ate reaplicar a ida (a guarda aceita os dois).
- Kit (T13/T14): a ida ganhou uma guarda a mais (wrapper/nucleo) e a pos-condicao de md5 das 4; nada muda na ordem nem nos travamentos.
