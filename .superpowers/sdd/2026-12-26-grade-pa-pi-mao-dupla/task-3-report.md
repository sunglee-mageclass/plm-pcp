# Task 3 — Card -> produto (999730) — STATUS: BLOCKED por orcamento de ferramentas (commit 1 completo e verde; commit 2 PARCIAL)

Base df9cbc5b. Commits: **f6b5b6cb** (migration 730 + _down + _down_drop + teste 16/16 + E2_ARQ no helper) e **4f2049c3** (harness: parcial). A 730 JA ESTA APLICADA na copia local (54422).
Nao commitados (em disco, `.superpowers/`): `mig/gerar-e2.mjs` (parametrizado: alvo 730, deps 720, texto do cabecalho) e `mig/alvo-730.mjs` (novo: dados do alvo 730). Regerar: `node .superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs 730` (le o vivo; aceita ANTES, e o DEPOIS ja aplicado pelo texto guardado em `mig/antes-730/`).

## O que a 730 faz (md5 ANTES -> DEPOIS; 4 funcoes novas, EXECUTE fechado)
- redefinidas: `_salvar_grade_revenda_core` 5b28bacd->545af484; `_salvar_modelo_bom_core` 75c452b6->dbbcca49; `_salvar_cad_completo_core` bfdc3724->aad33578; `_aplicar_sim_no_modelo_core` 8cf90aad->3b665f6b; `salvar_grade_revenda` 2172a08c->14c47d17; `exportar_salvar_grades` 164a69f8->0758c950.
- novas: `_grade_comprado_card_para_produto(uuid,jsonb,text,boolean)` 7fa5019d (o espelho: compara canon antes x agora por cor, exige_livre, cor_sem_variante, confere so das linhas mudadas, UPDATE das variantes mudadas, UM UPDATE do produto com `app.audit_silencio` so em volta, recalculo de preco do proprio produto, Explosao se `_explosao`, 1 evento); ajudantes `_grade_comprado_foto_card(uuid)` f7af9065 (retrato de antes; NULO = card interno), `_grade_comprado_estado_card(uuid)` 04929fd0, `_grade_comprado_travar_card(uuid)` 19bfb629 (trava so card comprado da loja de quem chama; le o produto de novo depois da trava -> P0409; card interno/outra loja = nada). Os cores so ganham linhas condicionadas a `v_e2_antes IS NOT NULL` (card interno: texto identico fora dos trechos da troca).
- CAD: comprado NUNCA chama `_poda_variantes_cad`; estado `real` (recebido ou CQ) preserva `grades_reais`; comprado com `cad.enviado_corte` e estado <> real: `cad_grades` NAO e apagado nem regravado (P2); espelho chamado depois do bloco de cad_grades com `_explosao := false`.
- Exportar: `_grade_comprado_travar` do lote uma vez antes do laco, SO com cards de revenda da loja + PAs deles (nao 42501 para item de outra loja); `salvar_grade_revenda` chama `_grade_comprado_travar_card` antes do `_obrig_antes`. `_aplicar_sim_no_modelo_core`: comprado -> `P0001 sim_so_card_interno`.

## Testes
- `e2-grade-card-produto.test.ts` 16/16 (PA e PI): proporcao+total, rev do produto sobe EXATAMENTE 1 (medido; o recalculo de preco mexe so em `modelos`), Auditoria (autor, motivo, chaves, mascara com custo=0), troca 10 por 10, divergencia antiga nao zera outra cor, linha legada fora da proporcao passa, cor zerada/ausente = 0, `grade_cor_sem_variante: v9`, `grade_fora_proporcao` sem gravar, OC igual passa/diferente `grade_pela_oc: OC-...`, recebido `grade_real_existe`, custo fechado e lacrado sem nada pela metade, CAD (sem erro de chave, nao enviado = card; enviado = P2 planejada+real intactas; recebido preserva real), Exportar (item bom salva, item com OC volta erro sem derrubar o lote), sim recusa/interno passa, card interno nao toca produto, md5 + ACL + ciclo ida/_down/_down_drop(com e sem GUC)/ida. `e2-grade-base` 15/15 e `e2-grade-produto-card` 34/34 seguem verdes com a 730 no ar.
- build ok, `tsc | grep TS2304` vazio (antes do commit 1).

## Gate de regressao (62 arquivos: lista da Task 2 + 8 do brief + os que importam e1-dados/lossg-helpers/seg-s3d-helpers; um por vez; `task-3-apoio/`)
- Base nova no HEAD df9cbc5b (720 viva, sem 730): `baseline3.txt`. Depois da 730 + harness: `pos730.txt` (1a corrida: 105 nomes novos falhando, 95 deles = `e2g9972_down_drop ... ainda citam _grade_comprado_card_para_produto` em obrig-config/obrig-envio/obrig-regua: o `_down_drop` da 720 rodava com a 730 por cima) -> corrigido registrando a 730 na fila `SUCESSORAS_POS_OBRIG` (obrig-helpers) + `desfazE2SePreciso` desfaz a 730 antes + `LOSSG_SUCESSORAS` (commit 4f2049c3). Re-rodei SO esses 5 arquivos (`pos730b.txt`): obrig-config, obrig-regua, obrig-envio VOLTARAM ao verde.
- **RESTAM 10 nomes novos falhando (gate NAO fechado):** `exportar-grade.test.ts` 8 nomes ((a),(b),(c),(d),(e),(f),WB1,portao: o item volta `status:"erro"` onde o teste espera "salvo") e `lacrado-trava.test.ts` 2 (10 e 13): `grade_fora_proporcao: v1 esperado {}`. Causa provavel (NAO investigada a fundo): as fixtures criam card de revenda + produto sem proporcao (ou cor sem variante / quantidade que nao fecha) e salvam a grade pelo card: a mao dupla agora recusa (Review Focus 5, igual ao T2-c8). Conserto = fixtures ganham `grade_proporcao` e variantes coerentes (nao e bug da migration). Obs.: em `exportar-grade` o nome "mestre invalido ... ACL do _core" JA falha na base (`_exportar_produtos_core(...,boolean) does not exist`), nao conta.
- Os outros ~57 arquivos nao tiveram nome novo falhando na 1a corrida; a mudanca do obrig-helpers veio DEPOIS dessa corrida (so reexecutei 5). **Refazer a corrida completa antes de fechar.**

## Desvios / decisoes a revisar
1. Evento do produto: `tabela` = tabela do PRODUTO (`produtos_acabados`/`produtos_importados`), nao a das variantes (brief); motivo: `_auditoria_numjson_ok` esconde `qtd_total` e `v<ordem>` de quem nao ve custo sob a tabela das variantes (so `produtos_*.qtd_total` esta na lista). Chaves: `Grade v<n> <tam>` (casa) + `qtd_total` (so quando muda) + `Cores` (so cor/apelido da loja do produto). Mudar de volta e trivial (`v_tab` no gerador).
2. 4 funcoes novas (o brief previa 1) para manter as trocas nos nucleos curtas e o card interno intacto.
3. Chave nova de erro a traduzir na Task 8 (`erro-mensagem.ts`): `sim_so_card_interno`, `grade_cor_sem_variante`, e os ja listados.

## Nao coberto / pendente
- Portas `salvar_card_planejamento` e `salvar_grade_revenda_inicial` NAO testadas diretamente (so Lista=salvar_grade_revenda, Sheet=salvar_modelo_bom no PI, Exportar, CAD); "quem so edita o Planejamento (sem a pagina do produto)" nao testado; teste "diff-validar dos 3 nucleos so nos trechos da troca" so pela garantia do gerador (ancora exata 1x) + md5, sem teste de texto.
- Pinos `e1-dados.ts`/`seg-s3d-helpers.ts` NAO editados: as suites que os usam passam por `LOSSG_SUCESSORAS`/`desfazE2SePreciso`; confirmar na corrida completa.
- `_down` antigos que fixam os 6 md5 (140000, 176000, 430000/450000, 995500, custo_previsto 19300000) passam a RECUSAR com a 730 viva: anotar em `docs/regras/deploys-e-volta.md` (Task 13).

## Concerns
- Ordem de travas no caminho `salvar_modelo_bom`: o advisory do CAD (dentro de `_grade_comprado_travar`) sai DEPOIS de `modelos FOR UPDATE` do `_obrig_antes` e do bloco `_rev_base` do nucleo; nao testei concorrencia/deadlock. Idem `_salvar_grade_revenda_core` com `_rev_base` chamado por `salvar_grade_revenda_inicial`.
- `rev` do produto: UM UPDATE sobe 1 (medido); se algum gatilho futuro somar mais, o teste "exatamente 1" quebra de proposito.

## Proximo passo exato
1. Corrigir as fixtures de `exportar-grade.test.ts` (8) e `lacrado-trava.test.ts` (10, 13) (produto com proporcao e cores coerentes com o card); ver o motivo real do `erro` com o `motivo` do relato.
2. Refazer a corrida completa: `task-3-apoio/rodar3.sh task-3-apoio/pos730c.txt $(cat task-3-apoio/lista.txt|tr '\n' ' ')` e `task-3-apoio/comparar.sh baseline3.txt pos730c.txt` (meta: 0 nomes novos).
3. Fechar o commit 2 (harness + fixtures) e commitar `mig/gerar-e2.mjs` + `mig/alvo-730.mjs`.

---
# Continuação (regressão) — 26/dez — 2º executor — STATUS: DONE (gate fechado)

Commits: **b1ac9b56** + **da2d1348** (gerador `gerar-e2.mjs` parametrizado + `alvo-730.mjs`, rastreados com `git add -f`) e **679cd122** (fixtures de `exportar-grade` e `lacrado-trava`). A migration 730, o `_down` e o `_down_drop` NÃO mudaram (md5 `de311a1c…`, `93d5e690…`, `14d14576…` antes e depois de regerar).

## Gerador
- Regerar `730` pelo gerador reproduz a migration byte a byte (md5 igual, `git status` limpo em `supabase/`).
- Achado meu, corrigido: o cabeçalho padrão (`A.oQueFaz ?? ...`) deixava 1 linha em branco a mais no cabeçalho da **720** ao regerá-la (só comentário). Ajustei o template (sem a quebra a mais); agora **720 e 730 regeram byte a byte**. A 720 commitada não foi tocada.

## As 10 falhas (motivo lido com `console.log` numa cópia temporária, apagada) — todas DESIGN, zero BUG
Motivo comum: `grade_fora_proporcao: v1 esperado {}` = produto de revenda da fixture SEM `grade_proporcao`; a grade do card MUDA (spec 6.2/6.4) → `_grade_comprado_confere` calcula `_pa_grade_variante` = `{}` e recusa. É a regra do dono (produto sem proporção recusa só grade que muda). Nenhum caso de "mesma grade recusada", "grade dentro da proporção recusada" ou card interno afetado.

| Nome | Motivo | Classe | Mudança |
|---|---|---|---|
| exportar-grade (a) | `grade_fora_proporcao: v1 esperado {}` | DESIGN | produto com proporção `{40\|M:1}`; grade nova `40\|M:5` dentro |
| exportar-grade WB1 | idem | DESIGN | proporção `1:5:3` (v1 3/15/9 = 27 dentro); antes de zerar a célula da v2, proporção do produto vira `{40\|M:1}` (v2 só 40\|M); v2 inalterada no 1º save não é conferida |
| exportar-grade (b) | idem (item de revenda; interno/importado seguem `grade_so_revenda`) | DESIGN | proporção padrão = pesos da grade inicial (1 tamanho) |
| exportar-grade (c) | idem (item b; o item a continua `conflito`) | DESIGN | idem |
| exportar-grade (d) | idem (item a; outra loja segue `nao_encontrado_nesta_loja`) | DESIGN | idem |
| exportar-grade (e) | idem | DESIGN | proporção `{40\|M:1}`; antes do 2º save vira `{36\|PP:1}`; tudo zero não confere (soma 0) |
| exportar-grade (f) | idem | DESIGN | proporção padrão |
| exportar-grade portao | idem (com EDITAR; só ver segue 42501) | DESIGN | proporção padrão |
| lacrado-trava 10 | idem no controle (card aberto, `40\|M:9`) | DESIGN | aberta `{40\|M:1}`; lacrada `{38\|P:2,40\|M:3}` (coerente com o card) — e a recusa que vale no lacrado segue `lacrado_grade_travada` (o lacre vem ANTES da conferência: provado, pois a grade do lacrado `40\|M:9` estaria fora da proporção) |
| lacrado-trava 13 | idem nos itens 1 e 3 (o do meio segue `lacrado_grade_travada`) | DESIGN | 3 produtos com `{40\|M:1}` |

Mudança nos testes: `exportar-grade.test.ts` — `prod()` ganha `prop?` e, em revenda, grava `produtos_acabados.grade_proporcao` (padrão = pesos da grade inicial), helper `propDoProduto`; `lacrado-trava.test.ts` — helper `propProduto`. Comentários citam spec §6.2/§6.4. Resultado: `exportar-grade` 31/32 (o 1 que falha é o da base: `_exportar_produtos_core(...,boolean) does not exist`), `lacrado-trava` 28/29 (o 1 é o nome 3 da base: `lacrado500_dep ... _exportar_produtos_core md5 c5b32435…`).

## Gate de regressão (62 arquivos, um por vez, `pos730c.txt` × `baseline3.txt`)
- **0 nomes que passavam na base e falham agora.** Resumos por arquivo idênticos aos da base (0 mudaram). Também verde: `e2-grade-card-produto` 16/16 (fora da lista), `e2-grade-base` 15/15, `e2-grade-produto-card` 34/34, `salvar-revenda-no-save` 4/4, `blindagem-snapshots` 6/6.
- build ok; `npx tsc --noEmit | grep TS2304` vazio.

## Concerns
1. **8 arquivos vermelhos INTEIROS já na base** (causa idêntica antes e depois): `e1-correcao`, `e1-plano-deriva-todos`, `e1-sobra-regra`, `e1-trava` (`obrig9975_down ... importar_produto_linha md5 dcf34d60` = 720 por cima), `fechamento-guarda-preco` (`_salvar_produto_importado_core md5 bed58cba`), `fechamento-reforco-comprado` e `-round3` (pino do `_salvar_grade_revenda_core` — vivo era `5b28bacd` na base e é `545af484` agora, esperado `84c39b68`), `seg-s2` (450000 por cima). Não medem a 730; em especial os dois `fechamento-reforco-comprado*` seriam o teste de "custo fechado × grade de revenda". A 730 cobre custo fechado e lacrado no próprio teste (16/16), mas o harness desses 8 precisa de um passe próprio (já era dívida da Task 2).
2. Fora do que foi pedido (não mexi): `e1-gravar-grade` (26 nomes), `e1-grade-regra` (3), `fechamento-trava-estrutural` (6), `seg-s3d` (16) falham iguais na base.
3. Os concerns da 1ª rodada seguem abertos para a revisão Opus: ordem de travas no caminho `salvar_modelo_bom`/`_rev_base` (advisory do CAD depois de `modelos FOR UPDATE`), sem teste de concorrência.

---
# Correção — rodada 1 — 26/dez — executor Sonnet novo — STATUS: DONE_WITH_CONCERNS (T3-r1 NÃO implementada: NEEDS_CONTEXT)

Commit: **4b2ba41c** (base 679cd122). Migration 730, `_down`, `_down_drop` REGERADOS pelo gerador (`alvo-730.mjs`; reaplicado: `_down` HEAD → `_down_drop` antigo com GUC → gerar → ida 2×, sem erro).

## O que mudou por achado
- **I1 (ordem de travas):** `salvar_modelo_bom` e `salvar_grade_revenda_inicial` (wrappers) passam a redefinidos na 730 (6 → 8 funções redefinidas): `PERFORM _grade_comprado_travar_card(_modelo_id)` logo depois da trava do card e ANTES de `_obrig_antes` / `modelos FOR UPDATE`. As chamadas dos núcleos ficam (reentrantes). Teste: `e2-grade-card-produto-corrida.test.ts` (2 conexões reais, COMMIT real na cópia, semente apagada no fim): B segura a trava do CAD, A = `salvar_modelo_bom` com `_rev_base` (núcleo trava `modelos` cedo) espera; B roda `_voltar_cq_para_servico_core` (CAD → `modelos`). **Provado nos dois sentidos:** com a 730 do HEAD (679cd122) o teste dá `40P01 deadlock detected`; com a correção passa (B termina, A passa depois e o produto acompanha). `salvar_card_planejamento` como A já tinha a ordem certa: passa nos dois (controle). A regra de obrigatórios NÃO precisou ser ligada (o `_rev_base` já trava `modelos` no núcleo).
- **I2 (testes que faltavam), em `e2-grade-card-produto.test.ts` (16 → 25 passam + 1 pulado por desenho):**
  - a) `salvar_card_planejamento` com `_bom.grades` + `_grade_revenda` da MESMA grade (PA; PI só manda `_bom.grades`, porque `_grade_revenda`/`salvar_grade_revenda_inicial` recusam não-Revenda): livre → produto acompanha com 1 evento só, `qtd_total` {de:100, para:120} (nunca passa por zero), `rev` +1; `oc` com a mesma grade → passa sem tocar no produto (rev igual, 0 eventos); `oc` com grade diferente → `grade_pela_oc: OC-…`, card e produto intactos.
  - b) `salvar_grade_revenda_inicial` (PA): card sem linhas, produto acompanha, 1 evento. (PI pulado: a porta é só Revenda.)
  - c) usuário só com `criacao_planejamento` (sem `criacao_produto_acabado`; conferido por `user_can_edit`) salva pelo Sheet e o produto acompanha; autor na Auditoria = esse usuário. Limite: a conexão de teste é `postgres`, então o gatilho `fn_seg_pagina_produtos_*` (que só age para `authenticated`/`anon`) não é exercitado; prova o portão de página do wrapper + DEFINER.
  - d) CAD de card comprado: `direcionamento`, `direcionamento_lojas` e `cq_variantes` iguais antes/depois (PA e PI; semente garantida por `toHaveLength(1)`).
  - e) diff-validar por `pg_get_functiondef` ANTES (`_down` na txn) × DEPOIS (ida): núcleo da Lista +9/−0 linhas, núcleo do BOM +9/−0, núcleo do CAD +27/−3 (as 3 tiradas = DELETE, LOOP e poda, fixadas por prefixo; toda linha acrescentada tem a marca `[e2 grade]`/chama função nova ou fecha bloco), wrappers novos +2/−0 cada.
- **T3-r2 (M1):** `_grade_comprado_travar_card` agora trava (card, CAD, card, produto — as mesmas 4 travas, na mesma ordem) para `is_super_admin()` mesmo em card de OUTRA loja; como a trava comum (`_grade_comprado_travar`) recusa por posse da loja, o ramo super-admin-de-outra-loja faz as 4 travas direto no corpo. Demais usuários: igual a antes (comum de outra loja = nada). Teste `T3-r2`: comum de outra loja não segura o advisory do card; super admin (via `user_roles`) segura, sem 42501.
- **T3-r3 (M2):** `IF v_e2_estado = 'real' AND v_e2_antes IS NOT NULL` no núcleo do CAD. Teste `T3-r3` (diferencial): card interno com produto ligado (OC recebida = estado real) + CAD com `grades_reais` antigo roda o mesmo Salvar do CAD sob o texto de ANTES (`_down`) e sob o DEPOIS; resultado idêntico e sem erro.
- **T3-r1 (M4): NÃO IMPLEMENTADA — NEEDS_CONTEXT** (a condição de parada do ruling disparou). A tela TROCA a origem de card que tem produto: `comprado.ts` `opcoesOrigem`/`motivoTrocaOrigem` deixam **Revenda → Interno** (e Importado → Interno) para card com produto vinculado e SEM pedido (decisão D1(i) do dono, 24/set; o JSDoc diz que "essa volta MANTÉM o Produto Acabado vinculado"); o Select de Origem do Sheet (`InfoGeraisSecao.tsx:185`) manda isso no `_header.origem` do `salvar_card_planejamento`. Um `RAISE origem_com_produto` bloquearia essa troca legítima. Também há o editar em massa (`BulkEditDialog.tsx`, Origem Interno/Revenda), que NÃO passa por `salvar_card_planejamento` (RPC própria) — não é coberto por esta regra. Opções para o coordenador/dono: (1) recusar só com produto em estado ≠ livre (pedido/recebimento — hoje a tela já trava a origem com OC); (2) recusar só a combinação "origem muda para interno E a mesma chamada traz `_bom.grades`/`_grade_revenda`/`_cad`" (fecha o desvio "vira interno, muda a grade, volta" sem travar a troca simples); (3) a combinação de (1) e (2). Recomendo (2): é exatamente o desvio do M4 e não toca a regra D1(i). Nada foi mudado em `salvar_card_planejamento`.

## md5 novos (cópia local e migration)
`_salvar_cad_completo_core` aad33578 → **561354c514c10dfb190bb0c5dd7630a7**; `salvar_modelo_bom` ecd24d9a… → **52dea1d74aefeb293904fb22782ed541**; `salvar_grade_revenda_inicial` 6aa7dcfb… → **b0e134aa6f0081abd0a0053267669d97**; `_grade_comprado_travar_card` 19bfb629 → **e091c270bb729a698c24cde9974e579f**. Sem mudança: `_salvar_grade_revenda_core` 545af484, `_salvar_modelo_bom_core` dbbcca49, `_aplicar_sim_no_modelo_core` 3b665f6b, `salvar_grade_revenda` 14c47d17, `exportar_salvar_grades` 0758c950, `foto_card` f7af9065, `estado_card` 04929fd0, `card_para_produto` 7fa5019d.

## Quem fixa o md5 dos 2 wrappers
- `tests/integration/seg-s3c-helpers.ts:28` (`OBRIG_5700_MD5["salvar_modelo_bom"] = ecd24d9a…`): é o "3º elo" da cadeia S3c → 995700; com a 730 viva por cima, o 4º elo é `52dea1d7…`. NÃO editei (as suítes que o usam desfazem a 730 antes pelo `desfazE2SePreciso`/`SUCESSORAS_POS_OBRIG`; ver regressão abaixo). Candidato a passe de harness se a regressão apontar.
- Harness novo/ajustado: `e2-grade-helpers.ts` `MD5_730_DEPOIS` (8 entradas) e `lossg-helpers.ts` (entrada 730: cad core novo + 2 wrappers).
- **Carry → Task 13 (`_down` antigos, recusam com a 730 viva):** `20261231995700_obrig_portas_criacao_down.sql` e `_down_drop.sql` (pinam os 2 wrappers: `ecd24d9a…` e `6aa7dcfb…`), `20261231995000_obrig_trava_rpcs_down.sql` (pina `salvar_card_planejamento`, NÃO mudou aqui) e, como antes, os `_down` do E1/Explosão/S3d/995500 que pinam os núcleos. Registrar em `docs/regras/deploys-e-volta.md`.

## Testes (comandos)
`DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/e2-grade-card-produto.test.ts tests/integration/e2-grade-card-produto-corrida.test.ts` → 27 passam, 1 pulado (I2b no PI, por desenho). `npm run build` ok; `npx tsc --noEmit | grep TS2304` vazio.

## Gate de regressão (62 arquivos, um por vez; `task-3-apoio/pos730d.txt` × `baseline3.txt`)
- 1ª corrida: **1 arquivo piorou**: `loss-geral-410000` (17 nomes) — `obrig9957_down: salvar_modelo_bom com texto inesperado (md5 52dea1d7…)`: a 730 agora redefine um wrapper que o `_down` da 995700 pina, e a suíte só desfazia a sucessora "995700". Conserto de harness (commit seguinte): o filtro `sai995700` passa a incluir a sucessora `999730` (LIFO). Reexecutado: **22/22**. Os outros 61 arquivos: resumos idênticos à base, **0 nomes que passavam e falham agora**.
- Continuam vermelhos na base (não medem a 730, já listados na passagem anterior): `e1-correcao`, `e1-plano-deriva-todos`, `e1-sobra-regra`, `e1-trava`, `fechamento-guarda-preco`, `fechamento-reforco-comprado(+round3)`, `seg-s2`.
- NÃO testado: `salvar_card_planejamento` com `_header.origem` (T3-r1 não implementada); a corrida só cobre `salvar_modelo_bom` e `salvar_card_planejamento` (não `salvar_grade_revenda_inicial` em 2 conexões — o ramo é o mesmo texto de trava, provado por texto no diff-validar e pelo teste I2b); o gatilho de página dos produtos não é exercitado como `authenticated` (ver I2c).

## Concerns
1. **T3-r1 pendente (NEEDS_CONTEXT)** — ver a seção acima; precisa de decisão (recomendo a opção 2).
2. `seg-s3c-helpers.ts` `OBRIG_5700_MD5`: o pino do `salvar_modelo_bom` ganha um 4º elo (a 730) se alguma suíte fora da lista de 62 o comparar com a 730 viva; não apareceu na regressão.
3. Os `_down` antigos citados acima recusam com a 730 viva (Task 13).

---
# Correção — rodada 2 — 26/dez — executor Sonnet novo — STATUS: BLOCKED (T3-r1b FEITA e verde; adendo do coordenador (A) e (B) NÃO feito: sem orçamento de ferramentas)

Commit: **4bbc807d** (base 84dff0d5). Migration 730 e `_down` REGERADOS pelo gerador (`alvo-730.mjs`); `_down_drop` não mudou (as 4 novas são as mesmas). Aplicada na cópia local (54422): `salvar_card_planejamento` `c62fcd83…` → **`af92e30849f20c2875f8f0f220b149d0`**; as outras 12 funções com md5 IGUAL (545af484, dbbcca49, 561354c5, 3b665f6b, 14c47d17, 0758c950, 52dea1d7, b0e134aa, f7af9065, 04929fd0, e091c270, 7fa5019d). EXECUTE: authenticated sim, anon não (igual a antes). O ANTES guardado em `mig/antes-730/salvar_card_planejamento.sql` (e o DEPOIS em `mig/depois-730/`), rastreados com `git add -f`.

## O que a tela manda ao trocar só a origem (item 3 — conferido no código, sem STOP)
- `InfoGeraisSecao.tsx:185`: o Select de Origem só muda `draft.origem`; `opcoesOrigem`/`motivoTrocaOrigem` (`comprado.ts`) travam o Select com edição pendente (`ficha.tocado || gradeRevendaDirty`, R7), então a troca só nasce com a ficha e a grade sem edição.
- `usePlanejamentoSave.ts`: `montarHeaderDoSalvar` manda `origem` em TODO Salvar (valor igual ao salvo quando não mudou). Depois da troca o rascunho é `interno`: `isRevenda` é falso → `_grade_revenda` = null (linha 719); `isComprado` falso → `capturar` (useFichaTecnica.ts:744-830) não lê a grade do servidor e `gradesPayload` = null; `_bom` só vai se `bom.gravar` (ficha tocada, ou `prefillPendente` quando o card tem `tecidos_planejados` e o BOM está vazio), e então leva as grades JÁ hidratadas do próprio card (iguais); `_cad` só vai se o card tem CAD com linhas (um comprado não tem linhas de tecido).
- Conclusão: o Salvar só da origem manda `_bom`/`_grade_revenda`/`_cad` nulos, ou com a MESMA grade. A regra 2 não o recusa. NÃO TESTADOS no navegador: o caminho do `prefillPendente` (`_bom` com a grade hidratada) e o `_cad` presente — só o equivalente em banco (teste (a), caso 2: `_bom.grades` igual à do card passa).

## T3-r1b na `salvar_card_planejamento` (pelo gerador; bloco único antes do passo 3 "cabecalho")
- Roda só quando `_header` traz `origem` DIFERENTE da de agora (a tela manda `origem` em todo Salvar: o caminho normal custa 1 SELECT por chave primária). `modelos.origem` é NOT NULL com CHECK nos 3 valores: sem ruído de normalização.
- Trava: `_grade_comprado_travar_card` (card, CAD, modelos, produto: a ordem única; reentrante com o que o wrapper já segura; para card INTERNO é no-op) ANTES de ler o estado — não abre ordem nova de travas. Posição: depois do P0409 de `_rev_base` e antes do passo 3 (que muda a origem; depois dele o texto vivo já trata o card como outra origem).
- Regra 1: estado do produto ligado (`_grade_comprado_estado_card`) ≠ `livre` e ≠ nulo → `P0001 origem_com_oc` (vale em qualquer direção, como o ruling).
- Regra 2: origem atual revenda/importado e nova `interno`, e algum bloco enviado (`_bom.grades` e `_grade_revenda` = estado completo, lista vazia diferente de grade existente; `_cad.grades` só com lista não vazia, igual ao `v_has_grades` do núcleo) com canon por cor diferente da grade de agora (`_grade_comprado_canon`, só tamanhos) → `P0001 origem_e_grade_juntas`. Nada grava (antes do cabeçalho).
- Prova de que o desvio M4 existia: com o texto de ANTES de `salvar_card_planejamento` (arquivo guardado) a chamada `{origem:'interno'}` + grade 40/40 em vez de 30/30 PASSOU sem erro (temporário, apagado).

## Testes (`tests/integration/e2-grade-card-produto.test.ts`: 25 → 33 passam + 1 pulado por desenho)
- (a) troca só da origem passa (só cabeçalho; e cabeçalho + `_bom.grades` IGUAL) — PA e PI; origem muda, grade do card e produto intactos, sem evento.
- (b) com OC (`encomendado`) e com recebimento (`recebido`): `origem_com_oc` para `interno` e para a outra comprada; origem, cabeçalho (`nome`), grade e produto intactos.
- (c) chamada direta origem→interno + grade diferente: BOM com outra quantidade, sem uma cor, com cor nova, BOM vazio, CAD com outra quantidade, grade da revenda (PA): `origem_e_grade_juntas` em todos; nada gravado.
- (d) origem igual no cabeçalho: livre = produto acompanha (1 evento) e fora da proporção recusa `grade_fora_proporcao`; com OC a mesma grade passa (produto não tocado) e outra recusa `grade_pela_oc: OC-…`.
- Diff-validar (I2e) inclui `salvar_card_planejamento`: o DEPOIS sem as 2 declarações e sem o bloco é IGUAL ao ANTES, 0 linhas tiradas, bloco ASCII.
- md5: `MD5` do teste (9 funções), `MD5_730_DEPOIS` (`e2-grade-helpers.ts`) e a entrada 730 do `lossg-helpers.ts` ganharam `salvar_card_planejamento`.
- Comandos (`DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`): `npx vitest run tests/integration/e2-grade-card-produto.test.ts` → 33 passed | 1 skipped; `…e2-grade-card-produto-corrida.test.ts` → 2/2. `npm run build` ok; `npx tsc --noEmit | grep TS2304` vazio.

## Quem fixa o md5 de `salvar_card_planejamento` (item 6; hoje c62fcd83…)
- Nenhum teste fixa o literal `c62fcd83`. Fixam: `supabase/migrations/20261231995000_obrig_trava_rpcs.sql` (guarda de ida e pós-condição, linhas 64 e 670) e o `_down` dela (`supabase/rollback/20261231995000_obrig_trava_rpcs_down.sql:18,36`): com a 730 viva RECUSAM → **carry Task 13** (a ordem de volta é o `_down` da 730 antes do da 995000; a suíte já faz isso pela fila `SUCESSORAS_POS_OBRIG`/`desfazE2_730SePreciso`); comentário de cabeçalho da `998900` (só documental). Outros pinos antigos de gerações anteriores (`slm-helpers.ts`, `fechamento-travas.test.ts:421`, `obrig-trava-rpc.test.ts` f00b92ca) já não casavam com o c62fcd83 e seguem como estavam.
- Harness ajustado pelo mesmo "ANTES ou DEPOIS": as 3 tabelas acima. `.down` antigos para o Task 13: 995000 (acima) + os já listados na rodada 1.

## Gate de regressão (62 arquivos, um por vez; `task-3-apoio/pos730e.txt` × `baseline3.txt`)
`comparar.sh`: **0 nomes novos falhando, 0 resumos mudados**, 0 deixaram de falhar (idêntico à base). Nenhum teste ficou rodando em segundo plano.

## ADENDO DO COORDENADOR — NÃO IMPLEMENTADO (orçamento); levantamento já feito + passos exatos
### (A) origem_com_oc em TODO escritor de `modelos.origem` (gatilho)
- **Lista dos escritores (consulta no texto vivo de TODAS as funções de `public` + src):** `_editar_cards_em_massa_core(jsonb)` (`origem` está na lista fechada do patch; `EXECUTE format('UPDATE public.modelos m SET %s FROM jsonb_populate_record(...)')` nas linhas 116-117; **NÃO grava grade** → a regra 2 não se aplica ali) e `salvar_card_planejamento` (+ os 3 que delegam: `salvar_card_planejamento_inicial`, `salvar_card_comprado_com_preco`; o inicial já recusa comprado). Nenhuma outra função (criar/receber OC, Integração, Duplicar, Importar só fazem INSERT) escreve `origem`; no `src` só há a chamada `editar_cards_em_massa` (`BulkEditDialog.tsx:202`) e nenhum `.update({origem})` direto. **Sem caminho interno que troque a origem com OC → a condição de PARE (NEEDS_CONTEXT) NÃO disparou; o gatilho pode ser criado.** Resta o UPDATE direto de `authenticated` (RLS).
- **Desenho:** função de gatilho nova `_grade_comprado_origem_trava()` (DEFINER, `search_path` public, ASCII): `v := public._grade_comprado_estado_card(NEW.id); IF v IS NOT NULL AND v <> 'livre' THEN RAISE EXCEPTION 'origem_com_oc' USING ERRCODE='P0001'`. **Sem travas dentro do gatilho** (já roda com a linha de `modelos` travada; pegar o advisory do card ali inverteria a ordem). Gatilho `trg_aac_e2_origem_oc BEFORE UPDATE OF origem ON public.modelos FOR EACH ROW WHEN (OLD.origem IS DISTINCT FROM NEW.origem)`: o nome vem DEPOIS de `trg_aaa_seg_pagina`/`trg_aab_*` e ANTES de `trg_colab_rev` (BEFORE rodam em ordem alfabética).
- **Gerador:** `gerar-e2.mjs` NÃO tem suporte a gatilho: criar um campo `gatilhos` no alvo (CREATE TRIGGER depois das novas; `DROP TRIGGER IF EXISTS` no `_down` ANTES de devolver os textos; a função de gatilho entra nas `novas` e cai no `_down_drop`; ajustar a pós-condição/conferência). Atualizar `NOVAS`/contagens nos testes e o ciclo ida/volta (checar também que o gatilho some no `_down`).
- **Decisão que deixei:** mantive a regra 1 TAMBÉM no começo da `salvar_card_planejamento` (o coordenador pediu "mover"): assim `origem_com_oc` continua ganhando de `origem_e_grade_juntas` e a recusa vem antes de gravar; o gatilho é a rede para os outros escritores. Se preferir mover de verdade, tirar o trecho `v_e2_estado …RAISE 'origem_com_oc'` do bloco (a recusa passa a sair no passo 3, e o teste (b) segue valendo).
- **Cuidado nos testes existentes:** fixtures que fazem `UPDATE modelos SET origem=…` num card JÁ com OC/recebimento passam a levar `origem_com_oc` (ex.: o T3-r3 faz `UPDATE … origem='interno'` ANTES de `criaOc`, ok; conferir os demais com `grep -rn "SET origem" tests`).
- **Testes a escrever:** `editar_cards_em_massa` mudando a origem de card com OC → `origem_com_oc`, nada gravado (ler as linhas 100-117 da função para o formato de `_grupos`); `UPDATE public.modelos SET origem='interno'` como `authenticated` (usuário com a página, senão o `trg_aaa_seg_pagina` recusa antes) em card com OC → recusado; sem OC passa.
### (B) `variante_numero`: o filtro do gate engole linha que o `::integer` do escritor aceita (fail open)
- **Onde aparece:** só no meu bloco, `alvo-730.mjs:226` (`~ '^[0-9]+$'`, que PULA a linha). Os gates do 720 NÃO leem `variante_numero` do payload (leem a grade já gravada). Os escritores (`_salvar_modelo_bom_core`, `_salvar_grade_revenda_core`, `_salvar_cad_completo_core`) fazem `(x.value ->> 'variante_numero')::integer` sem guarda, e `salvar_grade_revenda`/`exportar_salvar_grades` passam por eles.
- **Passos:** (1) no bloco de `salvar_card_planejamento`, ANTES da comparação, se algum elemento de `_bom.grades`, `_grade_revenda` ou `_cad.grades` tiver `variante_numero` nulo ou fora de `^[0-9]{1,9}$` → `RAISE 'grade_linhas_invalidas' USING ERRCODE='P0001'` (e tirar o filtro `~ '^[0-9]+$'` do SELECT); decidir se esse teste também roda FORA do ramo "origem muda" (recomendo SIM: fail closed em todo Salvar do Sheet); (2) o mesmo teste no começo dos 3 núcleos (ponto onde montam `v_gr_linhas`), para cobrir Lista e Exportar (`salvar_grade_revenda`, `exportar_salvar_grades`) — hoje ' 2' e '+2' entram pelo `::integer`; (3) testes: `' 2'` e `'+2'` recusados com `grade_linhas_invalidas`, nada gravado; linha válida passa.
### Procedimento para regerar (vale para A e B juntos, UMA corrida de regressão no fim)
1. `psql <54422> -v ON_ERROR_STOP=1 -f supabase/rollback/20261231999730_e2_grade_card_produto_down.sql` (volta os 9 textos ao ANTES) → editar `alvo-730.mjs`/`gerar-e2.mjs` → `node .superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs 730` → `psql … -f supabase/migrations/20261231999730_e2_grade_card_produto.sql` (2×) → conferir md5 vivo × `mig/md5-730.txt`.
2. Atualizar os 3 mapas de md5 (teste `MD5`, `MD5_730_DEPOIS`, `lossg-helpers` 730) e as contagens; build + `tsc | grep TS2304`; os 2 arquivos e2-grade-card-produto*; `rodar3.sh` a partir da RAIZ da worktree (o script faz `cd` para lá: passar a saída como `task-3-apoio/…` cria a pasta na raiz — mova-a para o diretório de apoio da tarefa) e `comparar.sh`.

## Concerns
1. (A) e (B) abertos (acima). Até lá o UPDATE direto por `authenticated` e o `editar_cards_em_massa` ainda trocam a origem de card com OC, e `' 2'`/`'+2'` ainda entram pelos escritores.
2. A regra 1 também recusa Interno→Revenda com produto em OC/recebimento (qualquer direção, como o ruling); a tela hoje não olha isso nessa direção. Só alcança card interno cujo produto ganhou OC depois de voltar a interno (marginal).
3. Resíduo da regra 2: compara só tamanhos (canon). Linha só com `grade_total` (sem tamanhos) numa cor que o card não tinha não é vista como mudança. O mesmo vale para a Task 7 (acerto da ida): card que volta de interno a comprado fica divergente do produto até o próximo Salvar (carry do ruling).
4. Comprado→comprado (Revenda→Importado) com grade nova não é coberto pela regra 2 (cai no espelho normal do núcleo, com a origem nova).
5. `_cad` enviado junto da troca para interno rodaria a poda de variantes no núcleo (modo interno): a tela não manda `_cad` de comprado (sem linhas de tecido), mas não foi testado.
6. Carry → Task 8: traduzir `origem_com_oc` e `origem_e_grade_juntas` em `erro-mensagem.ts`. Carry → Task 13: `_down`/guarda da 995000 recusam com a 730 viva.
