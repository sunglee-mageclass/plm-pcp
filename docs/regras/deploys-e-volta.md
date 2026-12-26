# Deploys: ordem de ida, volta e inversos antigos

> Leia ao mexer em: montar kit, escrever `_down`, voltar um deploy; história dos deploys.

**Deploy da release 5:** os 3 passos de banco (Tamanho em nos cards, Config da Loja colaborativa,
PA sync card só mudou) vão ANTES do site, num kit único — `savepoints/pre-release5/`.

**Deploy da release 6:** banco ANTES do site (há front novo: pré-checagem P-137, versão anterior, aviso P-152, Integração ›
Produtos), num kit único — `savepoints/pre-release6/` (`kit/ida-release6.sh` e `kit/volta-release6.sh`). Ordem de ida: (1)
P-137 gatilho `20261017100000` → (2) P-137 backfill `20261017110000` → (3) `20261018100000` → (4) `20261018110000`.
Volta LIFO: `20261018110000` → `20261018100000` → backfill P-137 → gatilho P-137; o inverso do P-137 pode ser NEUTRALIZADO
antes (`_down_neutraliza.sql`, sem trava) e o `_down` completo (DROP TRIGGER → trava auth/storage, horário calmo) vem depois;
o kit tem ainda `emergencia-congelar.sh desliga` (DISABLE TRIGGER da fila de congelar, sem trava de login). A volta da release 5 e a de emergência da
Integração ganham um passo prévio (`volta-release6.sh`) — sem ele os inversos de `20261014100000`/`20261013100000` recusam
pelo md5. Site velho + banco novo por alguns minutos é aceitável (só muda o que o Sheet mostra).

**Deploy da release 8:** banco ANTES do site (há front novo: C3 para de mandar o custo previsto — com o banco velho nada o
derivaria). Ordem de ida: (1) `20261019300000` (fila + gatilhos; em horário calmo, pega ShareRowExclusive nas 13 tabelas) →
(2) `20261019310000` (só funções + tabela de backup) → (3) **correção única** com a lista aprovada pelo dono (Passo 0-CD
Rodada #2 regerada; o kit roda os passos seguidos porque R-CD7(c) aborta se alguém editar um card no meio) → (4)
`20261019400000` (RPC de leitura do Plan. Tecido). Volta **LIFO pela ordem de APLICAÇÃO**: `400000_down` → (restaurar custos
só se o dono mandar) → `310000_down` → `300000_down_neutraliza` → `300000_down` → `300000_down_drop` (separado, horário
calmo). Os inversos da release 7 continuam valendo depois de reverter a release 8.

**Deploy da release 9** (código `9562dacd`; no ar 01/out 13:15, worker `0f3d1d97`; kits `savepoints/pre-release9/` banco e
`pre-deploy-2026-10-02/` site): banco ANTES do site (o site novo lê `vencimento_manual` e chama a RPC nova; o roteiro do site
confere os 3 passos e PARA se faltar). Ordem de ida: `20261020100000` → `20261020110000` (ADD COLUMN pega AccessExclusive por um
instante em `parcelas_servico`: `lock_timeout`, 3 tentativas, horário calmo; CREATE TRIGGER não trava auth/storage) →
`20261020120000`, por `ida-release9.sh` (guarda por md5; PRÉ-VOO exige as 4 parcelas da Loja Teste). **Sem correção única**
(P-191 A: a `20261020110100` NÃO existe) e nenhuma migration muda valor gravado. Volta **LIFO**: **SITE primeiro** (o botão
"Voltar ao automático" usa a RPC que a volta apaga), depois `120000_down` → `110000_down` → `100000_down`
(`volta-release9.sh`), **ANTES dos inversos das releases 7/8**: a volta da release 7 PARA ("estado inesperado") e
`20261002100000_down` recusa (P0001, `gerar_parcelas_oc_p_acabado`) enquanto a release 9 estiver no banco; a volta da 8 é
independente. O `_down` NEUTRALIZA a função do gatilho (CREATE OR REPLACE, sem trava de tabela) — a coluna e o gatilho ficam
(inertes); `110000_down_drop` (DROP TRIGGER, trava auth/storage) é SEPARADO, em horário calmo e opcional. **Freio de
emergência** (`freio-release9.sh`): só troca a função do gatilho pela neutra (sem trava de tabela, qualquer hora; valores e
marcas ficam; nada novo é marcado); a volta completa depois do freio usa `volta-pos-freio-release9.sql` (= o `_down` com a
guarda aceitando a função neutra, md5 `d88bb1ed`). Nenhum valor gravado volta sozinho.

**Deploy da release 10** (só banco, R11; código `ec590d0d`; no ar 01/out 14:46; kit `savepoints/pre-release10/`): uma migration
(`20261021100000_saldo_item_regra_do_core`, 3 CREATE OR REPLACE: `saldo_oc_item_m`, `_plan_tecido_previa_pedido_core`,
`_plan_tecido_situacao_ocs_core`; chamadores intocados) por `ida-release10.sh`, que EXIGE backup completo (pg_dump public+auth via
container, ≤30 min, conferido) antes da ida e da volta. Nenhum valor gravado muda. Sem freio (a volta devolve os 3 textos na
hora). Volta **LIFO**: `20261021100000_down` ANTES dos inversos da release 9 e anteriores (por convenção — nenhum confere estas
funções). Efeito: 8 itens de 5 OCs ainda "encomendadas" com recebida digitada deixam de contar no corte até a loja marcar a OC
como recebida (P-197 A); 2 itens recebidos sem quantidade (Ave Rara) passam a contar a pedida.

## Achados MÉDIOS + LEVES (out/2026, R12–R16 + L1–L9; planos em `.superpowers/sdd/2026-10-01-achados-medios/` e `2026-10-02-leves/`)

- **Volta LIFO (só as chaves; desfaz na ordem INVERSA da aplicação):** L9 antes da R16 (`20261026100000_down` exige
  `_recalcular_parcelas_core` 3dcb59e6); L8 antes da R14 (`20261024200000_down` exige `_pa_recomputar_precos_modelo` 3782da3c); L5
  antes da release 8; L3 antes da R14; L4 antes da R12; R16 antes da R12; R15b antes da R11. **R15a × L6:** os downs da L6 vêm
  ANTES do `_down` e do `_down_drop` da R15a, e o `_down` da P-214 (`20261025310000`) entre eles. **Freio de P-203 = `_down` da L6
  (`20261028120000`) e DEPOIS o `_down` da R15a (`20261025300000`)** — este RECUSA (P0001) enquanto
  `fn_completar_deficit_corte_artigo`/`reprocessar_faltas_corte` não estiverem com o texto NEUTRO do `_down` da L6 (md5
  7e4b933c/cc00b41f; a L6 chama o mesmo helper `_completar_deficit_corte_variante` por 3 caminhos — sem isso o freio seria parcial
  e calado). **Inversos ANTIGOS que recusam (md5) enquanto o kit está no banco** — desfazer antes a release do kit indicada: R13
  antes de `20261006120000`; R14 antes de `20261013100000` e `20261018100000`; L3 antes de `20261008100000` (Integração delta 7) e
  `20261013100000`; R16, L8 e L9 antes de `20261002100000`; L8 antes de `20261014100000`, `20261016100000` e `20261017100000`; R16
  antes de `20261019100000`, `20261020110000` e `20261020120000` (a recusa é a proteção; a ordem certa sai da LIFO).
  **Soltar o freio da R15a ou REFAZER a ida depois de uma volta** com a L6 no banco exige ANTES o `_down_drop` da L6 (DROP TRIGGER →
  prende auth/storage até o COMMIT: horário calmo); o kit `savepoints/pre-deploy-combinado-2026-10-03/` faz isso em
  `soltar-freio.sh R15a` e a ida PARA indicando `volta-drops.sh L6`. Com a I3 no banco: o freio da L8 recusa (usar a volta da L8) e
  o da R14 só sai pela volta (I3 → drops da I3 → R14). **I3 e A2 (out/2026)** desfazem PRIMEIRO, nesta ordem: SITE → A2
  (`20261030130000_down`) → I3c → I3b → I3a — antes dos inversos da L9/L8/R14.

## Deploys 50º–64º (dez/2026) — mapa curto (detalhe nos cabeçalhos das migrations e dos inversos)

Todos no ar. Cada item dos 50º–61º está no arquivo da sua área. Regra comum: banco ANTES do site (site novo + banco velho quebra);
volta = SITE primeiro, depois os `_down` em LIFO; `_down_drop` só opcional, depois, em horário calmo. Lançamento configurável/Status/Lacrado/Molde (60º)
estão em `integracao-releases.md`; Importar fotos por cor (57º), em `cadastro-e-importar.md`.

- **Deploy 64º — LOSS de aviamento/insumo + LOSS padrão da loja + LACRADO que trava a grade + CORVO (2 fases) + faxina das 20 falhas; NO AR desde 19/dez/2026, com a `450000` LIGADA.** Regras: (a) `explosao-cad-loss.md`, (b) `lacrado.md`, (c) `corvo.md`. Pasta de integração `deploy-64` (branch `deploy-64/integra`); o kit de
  deploy está em `savepoints/deploy-64-loss-lacrado-corvo/`. **13 migrations `20261231…`:** `380000_corvo_quem_pode`, `400000_loss_padrao_config`, `410000_loss_padrao_insumos`, `420000_explosao_conferencia`, `430000_explosao_gravadores`,
  `440000_loss_estoque_aviamento`, `450000_explosao_semente_vazia_liga`, `460000_corvo_transicoes`, `469000_lacrado_permissao`, `470000_lacrado_colunas_rpcs`, `480000_lacrado_trava_grade`, `500000_lacrado_status_exportar_relatorio`, `510000_lacrado_trava_pedido_oc`. O
  CABEÇALHO de cada uma é a fonte de guardas, md5 e volta (inversos em `supabase/rollback/`; consultas do Passo 0 em `supabase/consultas/lossg_*.sql`).
  **Ordem da ida: `380000 → 400000 → 410000 → 420000 → 430000 → 440000 → 460000 → 469000 → 470000 → 480000 → 500000 → 510000 → SITE → 450000`** (banco ANTES do site; a `450000` é SEMPRE a última, DEPOIS do site). **Volta: `450000_down → SITE → 510000_down → 500000_down
  → 480000_down → 470000_down → 469000_down → 460000_down → 440000_down → 430000_down → 420000_down → 410000_down → 400000_down → 380000_down`**; os `_down_drop` são opcionais, vêm DEPOIS e também em LIFO: `510000 → 480000 → 470000 → 460000 → 420000 → 400000`. **Só
  catálogo (qualquer hora):** 380000, 410000, 420000, 430000, 440000, 450000, 469000, 500000. **Travam tabela (horário calmo; `lock_timeout` 1500 ms, 3 tentativas; 55P03/40P01 = nada mudou, é só rodar de novo):** 400000 e 460000 (`tenant_config`, AccessExclusive por
  ms), 470000 (`modelos`, AccessExclusive), 480000 (SHARE ROW EXCLUSIVE em `modelos` e `modelo_grades`), 510000 (SHARE ROW EXCLUSIVE nas 6 tabelas de OC/produto; o `DROP TRIGGER` do `_down_drop` dela pega ACCESS EXCLUSIVE nelas e em 23 tabelas de auth/storage/realtime,
  só em horário calmo — o FREIO `_down` basta para liberar a pedida).
  **Dependências (as guardas recusam e nada muda):** 410000 exige a 400000; 430000 exige a 420000 (md5 exato dos helpers); 440000 usa `_plan_tecido_metros_variante` (370000); 460000 mexe sobre o texto da 400000; 470000 exige a 469000; 480000 a 470000; 510000 a
  470000+480000; **450000 exige a 420000 + a 430000 FECHADA (5 funções por md5 exato; versão final = commit `c68132c4`, `_salvar_cad_completo_core` `bfdc3724` — as 2 versões anteriores da 430000 NÃO servem) + a 440000 (conferida pelo que a função FAZ)**; 380000 não
  depende de nada e a 500000 só lê `lacrado` do 60º. 410000 e 440000 aceitam DOIS textos ANTES por função (cópia local e produção oficial); o Passo 0 TEM de conferir, só leitura, que o vivo em produção é um deles. **`_down` ANTIGOS que passam a RECUSAR com a frente viva (só o
  que os cabeçalhos afirmam):** com a 400000, os 3 da Reforma do Direcionamento (`20261224100000`, `…120000`, `…130000`); com a 460000, o `_down` e o `_down_drop` da 400000 e os mesmos 3; com a 430000, `20261231176000_down` e `20261221150000_down`; com a 440000,
  `20261103199200_down` e reaplicar a `20261103199300`; com a 500000, `20261230110000_down`; com a 469000, reaplicar `20261221100000`/`20261221160000`; com a chave da 450000 LIGADA, `420000_down`, `430000_down` e `440000_down`. **Confirmação dos `_down`/`_down_drop` que
  pedem `app.confirmo_…='sim'`:** a guarda lê `current_setting` e o arquivo tem o PRÓPRIO `BEGIN`, então `SET LOCAL` antes dele NÃO vale — use `psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_…='sim'" -f <arquivo>` (SET de SESSÃO). ⚠️ Os cabeçalhos/mensagens de
  `400000_down_drop`, `420000_down_drop` e `470000_down_drop` ainda dizem `SET LOCAL`: está errado, vale esta regra.

**(d) Faxina das 20 falhas ANTIGAS da suíte unit** (merge `a6b62b3a`, sem migration): 2 correções de fonte (`MarkupProdutos.tsx` passa a usar o `brl()` central; `MaterialBlock.tsx` — os avisos da cor voltam com acento) e 5 testes atualizados (`armario-montagem`,
`insumos-padrao`, `integracao-tela-fonte`, `modularidade-f2-puras`, `plan-tecido-distribuicao-fonte`). **Harness/testes do 64º:** ganchos `LOSSG_TXN=1` (`lossg-helpers.ts`: `aplicaLossg(c, ate?)` aplica 400000…450000 que existam, a 450000 SÓ por
`aplicaLossg(c,"450000")`; `voltaLossgSePreciso`), `CORVO2_TXN=1` (`corvo2-helpers.ts`) e `LACRADO_TXN=1|470000` (`lacrado-helpers.ts`: `aplicaLacrado`, `md5LacradoSucessor`); integração `loss-geral*`, `explosao-*`, `corvo-quem-pode`, `corvo-transicoes`, `lacrado-*`
(`lacrado-corrida.test.ts` exige o DDL aplicado); Manual `manual-loss-geral.test.ts`.

## Deploy do Mural (7 migrations `20261231940000…991000`; kit `savepoints/deploy-mural/kit/`; NO AR desde 23/dez/2026, 68º, Version ID `928026a4`; volta = 67º `4364e4c4`)

Ida: `940000 → 950000 → 960000 → 970000 → 980000 → 990000 → 991000 → SITE` (banco ANTES do site). Volta LIFO: SITE → `991000_down → 990000_down → … → 940000_down`; o kit nunca roda `_down_drop`. **Desfazer a 650000 (Auditoria, 65º) exige ANTES o `991000_down` e o `950000_down`** (a `_auditoria_numjson_ok` e a `_auditoria_area` do Mural recusam o inverso da 650000). **`_down` e `_down_drop` só PAR A PAR em LIFO** (achado do ensaio): nunca "todos os `_down`, depois todos os `_down_drop`": o `980000_down_drop` recusa depois do `960000_down` e o `950000_down_drop` recusa com a 991000 viva. O estado da 991000 é dado só pelo md5 de `_auditoria_numjson_ok` (`auditoria.md`). **Tamanho dos adesivos na volta:** o `990000_down` é o ÚNICO `_down` que apaga dado (colunas `largura`/`altura`); a guarda do `volta.sh` (CSV conferido + `APAGAR-TAMANHOS`) roda ANTES de desfazer qualquer migration e em QUALQUER estado em que o `990000_down` vai rodar (tudo que não é `ANTES`/`NEUTRO`, inclusive parcial/`INESPERADO`), e o laço só roda o `990000_down` com a marca `TAM_GUARDA_OK` da guarda (2ª camada).

**md5 da Auditoria (o Mural redefine 2 funções da 650000):** `_auditoria_area(text)` ANTES `e961103c…` (650000) → DEPOIS `4d0254b7…` (950000); `_auditoria_numjson_ok(text,text)` ANTES `174c19ff…` (650000) → DEPOIS `af1eb242…` (991000; o texto anterior `d5137cad…`, sem a "Versão", só existiu na cópia local e na prévia, e a ida o aceita como ponto de partida). Com a 991000 viva o texto da função CITA `mural_adesivos` e `mural_referencias_arranjo`: por isso o `950000_down_drop` recusa até o `991000_down` rodar. Espelhos nos testes: `MD5_650_SUCESSORES` (`tests/integration/audg-sucessores-md5.ts`) e `desfazMuralAreaSePreciso` (`tests/integration/audg-helpers.ts`).

## Deploy da permissão do Mural (`20261231992000`; kit `savepoints/deploy-mural-perm/kit/`; NO AR desde 23/dez/2026, 69º, Version ID `45dc2f7e`; volta = 68º `928026a4`)

Migration única, SEM backfill e sem apagar dado (reescreve os 14 wrappers `mural_*` e troca o `USING` das 6 policies `<tabela>_sel`; os `_core` e `mural_vagas_plano` não mudam). Regras de permissão: `modulos-e-papeis.md` › "Mural: permissão PRÓPRIA".

**No ar** em 23/dez/2026: banco às 21h41, site às 21h43, Version ID `45dc2f7e-e9e5-4389-90b2-ed871399cf75`. **Volta pronta** = 68º `928026a4-e63a-4204-b942-90d0337caee0`, com `./volta.sh` do kit `savepoints/deploy-mural-perm/kit/` (site primeiro, depois o `992000_down`).

- **Ida:** `992000 → SITE` (banco ANTES do site). Aplicar DEPOIS da 991000 (depende das 940000..990000; a 991000 não é tocada). Aplicar FORA de transação (`psql -v ON_ERROR_STOP=1 -f`; nunca `\i` dentro de `BEGIN…ROLLBACK`). **HORÁRIO CALMO:** o `ALTER POLICY` pega `AccessExclusive` nas 23 tabelas de auth/storage/realtime e nas 6 do Mural até o `COMMIT` (as 6 policies são o ÚLTIMO bloco e pedem `LOCK TABLE` das tabelas do Mural que ainda têm `ALTER` a fazer ANTES do 1º `ALTER`, para a espera não prender o login: `lock_timeout` de 1 s no bloco e 1500 ms no arquivo, por trava; `55P03`/`40P01` = nada mudou, rode de novo). Idempotente: aceita reaplicar sobre o DEPOIS (sem `ALTER`, sem `LOCK TABLE`, sem trava) e sobre um estado misto. A guarda confere o md5 dos 14 wrappers (ANTES = texto do 68º; lista no cabeçalho, bloco `ACCEPTED-MD5`), o `qual` das 6 policies por IGUALDADE com o texto do 68º ou o da ida (sem `LIKE`: um `qual` alargado por `OR`/`NOT`/`IS NOT FALSE` é recusado) e que as 6 tabelas têm o MESMO dono, sem `FORCE ROW LEVEL SECURITY`, e o mesmo dono das funções DEFINER que as leem (e dos gatilhos do pedido); recusa texto de outra frente. O `_down` tem a mesma guarda dos md5 e do `qual` e o mesmo bloco de travas, mas NÃO confere dono nem `FORCE` (a volta só devolve o texto do 68º, que não depende do dono: recusá-la numa emergência custaria mais).
- **Efeito imediato:** o Mural nasce FECHADO: só o admin da loja e o super admin o veem e usam até concederem o Ver e as opções (a linha antiga `criacao_planejamento:aprovar_troca_lancamento` deixa de valer). Avisar o dono antes da ida.
- **Volta:** `SITE → 992000_down` (devolve os 14 wrappers ao texto EXATO do 68º e as 6 policies ao `USING (tenant_id = get_user_tenant_id())`; nenhum dado muda; mesmas travas do `ALTER POLICY`: HORÁRIO CALMO). **A volta REABRE o Mural a quem VÊ o Planejamento** (volta a valer `criacao_planejamento`: abrir exige ver; mexer, editar o Planejamento); as linhas `criacao_mural*` em `user_permissions`/`papel_permissoes` ficam sem leitura, e a linha antiga de aprovar troca que o Salvar do site novo apagou (de pessoa ou de papel) não volta.
- **LIFO:** com a 992000 viva, os `_down` das 940000, 950000, 960000, 970000 e 990000 RECUSAM (fixam o md5 de wrappers que ela troca); os da 980000 e da 991000 rodam (o `991000_down` roda mesmo com a 992000 viva). **Desfazer o 68º (Mural) exige ANTES o `992000_down`.**

## Deploy E (em construção) — campos obrigatórios em 2 níveis: as 17 migrations `20261231993000…999600`

> **Um deploy só (dono, 26/dez):** o kit do Deploy E sai no FIM da frente, com as partes (a) campos obrigatórios, (c) card nasce no Desenvolvimento (`20261231999700`), (d) grade PA/PI ↔ card em mão dupla, (b) revisão de segurança e (e) setas ao vivo, nesta ordem de construção. As migrations de (c), (d), (b) e (e) vão DEPOIS da `999600` na ida e saem ANTES dela na volta; o número 17 abaixo é só a parte (a). A parte (c) acrescenta a 18ª migration (`20261231999700_card_nasce_desenvolvimento.sql`: redefine `salvar_config_loja` `3ec8cdbd → e7133f6e`, cria 3 colunas booleanas `nasce_dev_pp/pa/pi` em `tenant_config` e 2 gatilhos/funções `fn_modelo_nasce_desenvolvimento` `71514351` / neutra `3a055122` e `fn_grade_programada_nasce_dev` `af7be622` / neutra `528fb74a`; volta LIFO: `999700_down` sai ANTES da `999600_down` e da `999500_down`; `_down_drop` opcional em horário calmo com `SET app.confirmo_apagar_nasce_dev='sim'`).

> **Task 16 (999600 também redefine `_auditoria_dados_mascarados` e `_corvo_mapa_permissao`; kit continua com 17 migrations).** Volta LIFO: com a 999600 viva (a) o `_down` da **650000** RECUSA (guarda de md5 de `_auditoria_dados_mascarados`; `audg650_down_texto`), (b) o `_down` da **910000** RECUSA (mapa do corvo e avaliador do kanban) e (c) o `_down_drop` da **993000** recusa (o texto novo da máscara cita `obrig_colunas`). Aceito: o `_down` da 999600 sai SEMPRE primeiro; ele devolve os 7 textos de ANTES (`_auditoria_dados_mascarados` `178a44ac…`, `_corvo_mapa_permissao` `a87d9ea9…`) e apaga as 3 funções novas. No harness: `sem999600` (obrig-helpers) é chamado por `voltaObrigAuditoriaSePreciso` (mural-helpers) e por `voltar840SeViva` (corvo-quem-pode).

Regras, ordem de ida e de volta (LIFO, pelo arquivo que existe em `supabase/rollback/`), freio em 2 degraus, as 4 regras do kit e os md5: `campos-obrigatorios.md` › "Para o kit". Ida: `993000 → … → 998500 → 998600 → 998700 → 998800 → 998900 → 999000 → 999500 → 999600 → SITE` (ao religar o freio, a `994000`, a `998600`, a `999500` e a `999600` vão EM SEQUÊNCIA, sem intervalo: no meio da sequência a loja com REF / SKU marcada a exige desde o `inicio`; a `999600` também refaz `_obrig_veredito`, que tira REF / SKU e Preço de custo do Salvar) (banco ANTES do site, numa janela só com o site novo). Volta (LIFO): SITE → `999600_down → 999500_down → 999000_down_drop → 998900_down_drop → 998800_down → … → 993000_down`; depois, opcionais, os `_down_drop` das 7 que os têm. **A 999500 (ponto de partida padrão por kanban, `inicio`) sai PRIMEIRO:** com ela viva, o `_down` da 998600 e o da 993000 RECUSAM (fixam o md5 de função que ela troca); ela só tem `_down` (nada novo é criado) e o `inicio` já gravado fica inerte em `obrig_colunas`. O `_down` da 994000 (freio geral) aceita o texto dela; soltar o freio = 994000, 998600, 999500 e depois 999600 (a 999600 = as 4 condições da Integração; só tem `_down`, que sai ANTES da 999500, aceita o NEUTRO de `_obrig_colunas_efetivas` sem desligar o freio e apaga as 3 funções `_obrig_cond_*`). **Nota do kit:** o gatilho adiado `trg_zz_obrig_zz_posicao_fim` deixa "pending trigger events" em `modelos`; `ALTER TABLE modelos` na MESMA transação de um `UPDATE` em `modelos` falha sem `SET CONSTRAINTS ALL IMMEDIATE` antes (cada migration tem `BEGIN…COMMIT` próprio: um `UPDATE` e um `ALTER TABLE modelos` na MESMA migration, ou numa conferência do kit, caem no caso). **Os `_down_drop` da 998900 e da 999000 esbarram na guarda da S3a:** os 2 wrappers novos (`salvar_card_comprado_com_preco` e `salvar_produto_acabado_com_preco`; o `_core` não casa nenhuma guarda) citam `_seg_exige_pagina` e `_pode_editar_preco`, então o `_down_drop` da S3a (`20261101100000`) e o `_down` de `20261211100000` recusam enquanto elas existirem; na volta os dois `_down_drop` do Deploy E saem antes.

## Deploy E (em construção) — `20261231998800` Auditoria dos campos obrigatórios (Task 8B)

Só troca o texto de `_auditoria_numjson_ok` (a Auditoria mostra `obrig_colunas` e `campos` a quem não vê custo; `docs/regras/auditoria.md`). Ida: aplicar DEPOIS da 991000 do Mural e da 993000; fora de transação (`psql -v ON_ERROR_STOP=1 -f`); sem trava de tabela; banco ANTES do site. Guarda por md5 (ANTES `af1eb242…`, DEPOIS `9f2df315…`; outro texto = PARE). Volta LIFO: SITE → `998800_down` (devolve o texto da 991000; nenhum dado muda) → os `_down` anteriores do Deploy E. **O `_down` da 991000 e o `_down_drop` da 993000 RECUSAM com a 998800 viva:** o texto novo cita a tabela e as colunas dos campos obrigatórios. Fila dos testes: `OBRIG_FILA` (`id: "998800"`).

## Deploy E (em construção) — `20261231998900` Preço do comprado + card numa transação (Task 9B)

Cria 2 funções NOVAS (nada existente é redefinido): `salvar_card_comprado_com_preco` (wrapper de 12 argumentos = os 11 do núcleo + `_preco jsonb`; EXECUTE só `authenticated`) e `_salvar_card_comprado_com_preco_core` (sem EXECUTE a ninguém). Com `_preco` vazio é o núcleo `salvar_card_planejamento`; com preço, grava o preço pelos `_core` de hoje e o card na MESMA transação (o preço entra antes do núcleo julgar os obrigatórios; se o núcleo recusa, nada fica). Ida: DEPOIS da 998800; fora de transação (`psql -v ON_ERROR_STOP=1 -f`); sem trava de tabela; banco ANTES do site (nada chama a função antes do site novo). Guardas: as 7 funções que ela chama existem; a pós-condição compara os md5 delas antes/depois da própria migration (não há literal que recuse por comentário). Volta LIFO: SITE → `998900_down_drop` (só DROP das 2; recusa enquanto outra função as citar; **não há `_down`**, nada foi redefinido). **Ordem de travas:** card (advisory) → CAD do card → linha do card → linha do produto; `salvar_produto_acabado/_importado` pegam produto → card, então em ordem oposta o banco desfaz UMA com 40P01 (provado em `obrig-preco-comprado-corrida.test.ts`). **O `_down` de `20261211100000` (gate do preço) RECUSA com a 998900 viva:** a função nova cita `_pode_editar_preco`. Lacuna herdada, não fechada: esvaziar um preço EXIGIDO por `_preco` passa se não há outra mudança no mesmo Salvar (igual aos 3 gravadores de preço; estacionada para a revisão de segurança). Fila dos testes: `OBRIG_FILA` (`id: "998900"`, só `drop`).

## Deploy E (em construção) — `20261231999000` Preço do Produto Acabado + produto numa transação (Task 10A)

Cria 2 funções NOVAS (nada existente é redefinido): `salvar_produto_acabado_com_preco(_id, _dados, _variantes, _rev_base, _preco jsonb DEFAULT NULL)` (retorna o id do produto, como `salvar_produto_acabado`; EXECUTE só `authenticated`) e `_salvar_produto_acabado_com_preco_core` (sem EXECUTE a ninguém). Com `_preco` vazio (`NULL`, `{}`, só `tocar_*` falso) é o `salvar_produto_acabado` de 4 argumentos; com preço, grava markups (se vierem) e preço fixo pelos `_core` de hoje e depois chama o `salvar_produto_acabado` com o `rev` do PRODUTO relido, tudo na MESMA transação (o preço entra antes de o lote julgar os obrigatórios; se o lote recusa, nada fica). O Produto Importado NÃO usa (o preço já vai em `_dados`). Ida: DEPOIS da 998900; fora de transação (`psql -v ON_ERROR_STOP=1 -f`); sem trava de tabela; banco ANTES do site (nada chama a função antes do site novo). Guardas: as 6 funções que ela chama existem; a pós-condição compara os md5 delas antes/depois da própria migration. Volta LIFO: SITE → `999000_down_drop` (só DROP das 2; recusa enquanto outra função as citar; **não há `_down`**) → 998900 → ... **Ordem de travas:** produto → card (a do `salvar_produto_acabado`); `salvar_card_planejamento`, `salvar_card_comprado_com_preco` e `integracao_salvar` pegam card → produto, então em ordem oposta o banco desfaz UMA com 40P01 (provado em `obrig-preco-produto-acabado-corrida.test.ts`). **O `_down` de `20261211100000` (gate do preço) RECUSA com a 999000 viva** (ela cita `_pode_editar_preco`, como a 998900).

**Contrato com a tela (a ordem inverteu: o preço entra ANTES do lote, e o lote grava os 2 markups de `_dados`, chave ausente = NULL, e markup não-nulo LIMPA o fixo do canal).** O banco RECUSA com `P0001 preco_invalido: ...`: (a) canal com preço fixo NÃO-nulo em `_preco` e `_dados.markup_<canal>` NÃO-nulo (o lote apagaria o preço digitado; a tela de hoje manda o markup do servidor nesse caso, porque lá o lote vinha primeiro: tem de mandar NULL); (b) `_preco.markup_<canal>` não-nulo com `_dados.markup_<canal>` diferente. `tocar_* = true` EXIGE a chave do valor (esvaziar = chave presente com null). Produto novo (`_id` NULL) com preço = `preco_invalido: produto novo ...` (a criação segue em 2 chamadas). Produto de outra loja ou inexistente = `P0002 nao_encontrado: produto` (com `rev` certo ou errado). Canal de preço fechado = `42501 preco_fechado` e o lote também não grava (tudo-ou-nada: a tela não deve mandar `_preco` de canal fechado). Lacuna herdada, não fechada: esvaziar um preço EXIGIDO por `_preco` passa se não há outra mudança no mesmo Salvar (igual aos gravadores de hoje; estacionada para a revisão de segurança). Fila dos testes: `OBRIG_FILA` (`id: "999000"`, só `drop`).
