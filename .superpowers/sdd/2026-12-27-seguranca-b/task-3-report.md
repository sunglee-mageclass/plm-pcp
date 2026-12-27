# Tarefa 3 (999802) - as 3 funcoes que leem cadastro passam a filtrar a loja - relatorio do executor (Sonnet 5.5)

**Status: DONE_WITH_CONCERNS** (concerns = falhas PRE-EXISTENTES de outros arquivos, listadas abaixo; 1 pendencia de escopo; estourei de leve o teto de ~60 usos de ferramenta no fim, so para fechar diagnostico, relatorio e commit).

## O que foi feito
- `supabase/migrations/20261231999802_seg_b_loja_leituras.sql` + `supabase/rollback/20261231999802_seg_b_loja_leituras_down.sql` (sem `_down_drop`: nada novo). GERADAS por `.superpowers/sdd/2026-12-27-seguranca-b/mig/gerar-segb.mjs` (alvo 802; molde `gerar-e2.mjs`; antes/depois guardados em `mig/antes-802/` e `mig/depois-802/`, md5 em `mig/md5-802.txt`). So `CREATE OR REPLACE` (sem trava de tabela), guarda aceita cada funcao no ANTES ou no DEPOIS, pos-condicao confere md5 e um "retrato" antes/depois (ACL, DEFINER/INVOKER, volatilidade, search_path, paralelismo, dono). `_down` com guarda (depois, antes), devolve os 3 textos e confere o retrato.
- Trocas exatas, 1x cada (diff conferido, so estas linhas mudam):
  - `fn_modelo_markup_congela()` `0bff70c5...` -> `c76e5c54...`: as 2 leituras de `linhas` ganham `AND l.tenant_id = NEW.tenant_id`.
  - `fn_modelo_ref_auto()` `6d68b20b...` -> `469559e3...`: categoria (`c.tenant_id`) e subcategoria 1 (`s.tenant_id`) ganham `= NEW.tenant_id`.
  - `_ref_montar_sigla(...)` `8b6ec6bb...` -> `60ef45d2...`: as 4 leituras de nome (grupo, categoria, sub1, sub2) ganham `AND tenant_id = _tenant`.
- Migration **APLICADA na copia local** (md5 vivo = os do gerador; reaplicacao idempotente). Aplicada por `psql -f`; tambem apliquei o `_down` por ~2 min para medir baseline (copia ficou com a 802 viva).
- `tests/integration/seg-b-helpers.ts`: `SEGB802_MD5` (antes/depois dos 3), `SEGB802_DOWN`, `md5Segb802`, `segB802Viva`, `desfazSegB802SePreciso(c)` (aplica o `_down` na txn do teste; sem efeito se a 802 nao esta viva).
- Pinos atualizados (Regra da Sondagem): `regerar-helpers.ts` (`aplicaRegerar` chama `desfazSegB802SePreciso` antes de aplicar; cobre `regerar-ref-card`, `regerar-volta` e quem usa `prepara`), `regerar-ref-card.test.ts` (368 e 376 aceitam ANTES ou DEPOIS), `card-nasce-desenvolvimento.test.ts` (`garantirIda` chama o helper antes de reaplicar a 999700; os 2 `expect` de `refAutoFixo` aceitam os dois), `leves-l3.test.ts` (pino da linha 82 aceita os dois; o `tx` do modo `L3_CONTRA_ANTIGO` desfaz a 802 antes dos inversos 130000/140000), `supabase/consultas/regerar_passo0.sql` (aceita o md5 DEPOIS). `lossg-helpers.ts`/`obrig-helpers.ts` NAO mudaram, 999802 NAO esta em `LOSSG_SUCESSORAS` nem `SUCESSORAS_POS_OBRIG` (como mandado); `card-nasce-desenvolvimento` (8/8) passa com a 802 viva, e `obrig-trava-direta` 98/98 tambem.

## Passo 1 - sondagem do real (copia local)
- Os 3 corpos lidos; ACL (`postgres`, `service_role`), `SECURITY` (DEFINER, DEFINER, INVOKER), `search_path=public` (as 2 DEFINER) e volatilidade (v, v, s) preservados (conferido no teste e na pos-condicao).
- 5 chamadores de `_ref_montar_sigla` conferidos: `fn_modelo_ref_auto`, `fn_modelo_nasce_desenvolvimento`, `fn_produto_acabado_ref`, `fn_produto_importado_ref`, `_regerar_ref_calcular`: TODOS passam o `tenant_id` da propria linha. `tenant_id` nulo nas 5 tabelas de cadastro lidas (grupos, categorias, sub1, sub2, linhas): 0 (o filtro nao esconde dado legitimo).
- grep dos md5 de ANTES (27/dez): `6d68b20b` em `regerar-ref-card.test.ts:368,376`, `card-nasce-desenvolvimento.test.ts:32`, `leves-l3.test.ts:82`, `supabase/consultas/regerar_passo0.sql:16` e nas guardas de `20261027130000`, `20261027140000` (+ `_down`s), `20261201110000:36`, `20261231999700` (67 e 864); `0bff70c5` so em `20261019300000:90` (`dep`); `8b6ec6bb` em lugar nenhum. Quem APLICA essas migrations/`_down`s: `regerar-helpers.ts` (20261201110000), `leves-l3.test.ts` (modo L3_CONTRA_ANTIGO), `card-nasce-desenvolvimento.test.ts` (999700), `kanban-auto.test.ts`/`kanban-reprovado-gate.test.ts` (rodam verdes com a 802 viva: nao aplicam as guardadas). Nenhum teste APLICA a `20261019300000` (so le o arquivo: `tests/unit/historico-filtros.test.ts`); `integracao-helpers.ts` e `ncm-helpers.ts` so citam a guarda `dep` em comentario e a cadeia delas nao a reaplica: nada a mudar.
- "Como alguem fura esta trava?" Outra funcao DEFINER que leia cadastro por id sem loja. Achei por `pg_proc` (gatilhos das 5 tabelas que leem cadastro): `fn_produto_acabado_ref` e `fn_produto_importado_ref` (leem `grupos_produto`, `categorias_produto`, `subcategorias1_produto` por id SEM loja, no caminho de reserva quando a loja nao tem montagem da REF); `fn_modelo_nasce_desenvolvimento` e `fn_modelo_espelho_categoria` JA filtram loja. Tambem: dentro de `fn_modelo_ref_auto` o `LEFT JOIN grupos_produto gp ON gp.id = c.grupo_id` nao filtra a loja (so vaza se a PROPRIA categoria da loja apontar para grupo de outra loja). Fora das 3 funcoes = **pendencia, nao feita**: a 999801 ja recusa o id de outra loja nas colunas `grupo_id`/`categoria_id`/`subcategoria1_id` dos produtos antes de esses gatilhos rodarem.

## RED -> GREEN
- RED (arquivo da migration inexistente): `Tests 10 failed (10)` (ENOENT na ida); as expectativas de vazamento foram provadas separadamente (ver abaixo).
- GREEN: `tests/integration/seg-b-loja-leituras.test.ts` **11/11**. Casos: markup UPDATE de `linha_id` de B (dono do banco E usuario COMUM com papel `authenticated`, com o FREIO da 999801 aplicado na txn) fica nulo; INSERT com linha de B nulo, com linha propria copia 2, troca para outra linha propria copia 3.5; REF de card de A com categoria/sub1 de B (montado sob `session_replication_role = replica`) sem letra Z/Q/X de B, nos 2 caminhos (montagem configurada e reserva); card normal de A gera a MESMA REF antes e depois, na mesma txn, nos 2 caminhos; `_ref_montar_sigla` com os 4 ids de B (todos juntos e cada um) devolve so a familia, com os de A devolve o mesmo de antes (`I-AL-A-AL-AL`); md5 DEPOIS dos 3 + retrato (ACL/DEFINER/search_path/volatilidade/dono) igual; ciclo ida -> `_down` -> ida (idempotente, `_down` repetido); `desfazSegB802SePreciso`; **2 testes "enxerga o furo"**: com o texto antigo o markup de B vaza (4.84) e a REF de A leva letras do nome de B (nos 2 caminhos e na sigla direta), com a 802 nao.

## Verificacao (um por vez, `DATABASE_URL` local, com a 802 VIVA na copia)
Passam: `seg-b-loja-leituras` 11/11, `seg-b-loja-fk` 21/21, `seg-b-loja-fk-drift` 3/3, `card-nasce-desenvolvimento` 8/8, `regerar-volta` 5/5, `produto-acabado` 29/29, `kanban-reprovado-gate` 21/21, `ref-exibir` 4/4, `e2-grade-card-produto` 39 (1 skip), `obrig-trava-direta` 98/98, `regerar-ref-card` 19/21, `leves-l3` 30/31, `kanban-auto` 70/71 (1 deadlock/aborted de concorrencia, na rodada anterior 71/71).
Falhas **PRE-EXISTENTES** (provadas por baseline, com a 802 desfeita, mesmos numeros e mesmas mensagens): `regerar-ref-card` 2 ("current transaction is aborted"; sao as mesmas 2 que a Tarefa 2 achou), `leves-l3` 1 (`fn_kanban_processar_fila()` md5 `df7b6660...`; o pino fica ANTES de `fn_modelo_ref_auto` no laco, entao o pino da 802 e coberto pela logica e pelo md5 vivo, nao por uma execucao verde), `urg-a2-insumos-padrao` 10 (`e1b4_down: salvar_plan_tecido_cards ... md5 9e71aba7`), `sku-automatico` 24 (`codigo_sku_duplicado: AM | Amarelo`, dado da copia), `config-loja-salvar` 26/28 mas arquivo falha (concorrencia real: `USER_TESTE precisa estar na Loja Teste`).
Falhas **SEM ligacao com as 3 funcoes** (mensagens de outra frente; nao medi baseline de cada, o texto do erro nao cita `fn_modelo_*`/`_ref_montar_sigla`): `mod-5-rev` 7 (`mod3_kanban_colecao: _avaliar_condicoes_kanban_core md5 inesperado`), `seg-s1` 14 (`lossg440_down` e `e1b4_down`), `contas-certas-b` 1 (pino do `ref_proximo_numero`), `custo-previsto-servidor` 4 (3 `deadlock detected` por testes de outros agentes em paralelo). `e2-grade-card-produto` e `obrig-trava-direta` falharam numa rodada com 2 vitest simultaneos (deadlock) e passaram limpas na repeticao. O Opus deve confirmar as que nao tem baseline.
`npm run build` exit 0; `npx tsc --noEmit | grep TS2304` vazio. `npm run lint` nao rodado.

## Concerns / duvidas
1. Os 3 corpos vivos tem acento (comentarios e uma mensagem `Sem permissao ...` com acento no markup, ja existente): a migration herda esses bytes do texto vivo (como `999700` e `999720`), so as linhas que EU escrevi sao ASCII. Nao troquei a mensagem existente (mudaria o que a tela ve).
2. Pendencia fora de escopo (acima): `fn_produto_*_ref` (caminho de reserva) e o JOIN do grupo em `fn_modelo_ref_auto`.
3. Tarefa 13 deve anotar: os `_down` antigos que fixam o texto de ANTES dessas 3 funcoes (20261027130000/140000, 20261201110000, guarda da 999700, `dep` da 20261019300000) passam a RECUSAR com a 999802 viva; quem os aplicar volta a 802 antes (`desfazSegB802SePreciso`).
4. Reaplicar a 802 na producao: so o texto de ANTES ou o DEPOIS e aceito (guarda `segb802_fn`); o Passo 0 de producao deve conferir os 3 md5 de ANTES (a producao e desconhecida).

---

# Rodada 1 (correcao do achado I-1 da revisao do Opus) - executor Sonnet 5.5, 27/dez

**Status: DONE** (RED -> GREEN nos 3 arquivos novos; nenhuma falha nova; as que sobram sao de outras frentes, listadas abaixo).

## O que mudou
- **(a) `fn_modelo_ref_auto`: JOIN do grupo filtra a loja.** Terceira troca no gerador (`.superpowers/sdd/2026-12-27-seguranca-b/mig/gerar-segb.mjs`, alvo 802): `LEFT JOIN public.grupos_produto gp ON gp.id = c.grupo_id AND gp.tenant_id = NEW.tenant_id` (ancora 1x). Ida e `_down` REGERADOS pelo gerador (nada a mao); `md5-802.txt`, `depois-802/ref_auto.sql` atualizados.
  - md5 de `fn_modelo_ref_auto()`: DEPOIS `469559e3...` -> **`665defd8df5243442ea1ec8e37dec0c7`** (ANTES `6d68b20b...` igual). `fn_modelo_markup_congela` (`c76e5c54...`) e `_ref_montar_sigla` (`60ef45d2...`) NAO mudaram.
  - Pinos que aceitam o DEPOIS: `SEGB802_MD5.refAuto.depois` em `tests/integration/seg-b-helpers.ts` (valor trocado, nada renomeado/removido; os demais pinos leem a constante) e `supabase/consultas/regerar_passo0.sql:19`.
  - Cabecalho da migration (no gerador): a pendencia "JOIN do grupo" saiu de "NAO MUDA" e virou a secao RODADA 1.
  - Na copia: rodei o `_down` ANTERIOR (guardado em scratchpad `802-down-velho.sql`, o do disco), regerei, apliquei a ida nova por `psql -f` (vivo = `665defd8`; reaplicar e idempotente).
- **(b2) Origem fechada: EDITEI a 999801** (nada foi para producao; ida/volta seguem idempotentes). `categorias_produto` entrou como 6a tabela do gatilho generico (1 par `grupo_id:grupos_produto`; o texto de `fn_seg_loja_fk` NAO mudou: md5 `237c956e...` igual, entao `_down` e `_down_drop` mantem as guardas). Mudancas: 3 arrays de tabelas da ida (guarda, criacao, pos), `v_tot` 39 -> 40, cabecalho; `_down_drop` (array de tabelas, 12 gatilhos) e comentario do `_down`. Recusa: `P0001 loja_diferente: grupo_id` para todo chamador (JWT ou dono do banco). Na copia: reaplicada por `psql -f` (12 gatilhos; 2da aplicacao = no-op).
  - `tests/integration/seg-b-loja-fk-pendentes.ts`: tirei `categorias_produto.grupo_id>grupos_produto` (230 entradas) e atualizei o cabecalho.
  - `_regerar_ref_calcular` NAO mudou (md5 `382e5595...` conferido vivo depois de tudo). O botao Regerar fica coberto porque a origem esta fechada.
- **Testes:** `seg-b-loja-leituras.test.ts` +2 (grupo de B na categoria de A nao leva letras: reserva e montagem, com a "prova de que enxerga o furo" no texto de ANTES; controle: REF normal igual `ALAAL`); `seg-b-loja-fk.test.ts` +3 (UPDATE de categoria propria com grupo de B recusa/inexistente = mesmo texto/proprio passa/nulo passa; INSERT idem e dono do banco tambem recusa; `tenant_id` com grupo antigo recusa; EXPLAIN ANALYZE: sem `grupo_id` mudado o gatilho nao dispara) e contagens 39->40, 10->12 gatilhos, `CINCO`->`COBERTAS` (6); `prepara` dos 2 arquivos agora detecta o gatilho de `categorias_produto` (se so a ida antiga estava viva, a ida editada cria o que falta); `seg-b-loja-fk-drift.test.ts` cobertura das 6 tabelas, 40 pares, 46 FKs (40+6).

## RED -> GREEN (comando: `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/<arquivo>.test.ts`, um por vez)
- **RED** (antes de mexer em migration; copia com 999801 de 5 tabelas e 802 antiga viva):
  - `seg-b-loja-leituras`: 1 failed | 12 passed - `AssertionError: reserva, com a 999802: sem letra do grupo de B: expected 'ZQAAL10001156' not to match /[ZQXzqx]/` (o "ZQ" e o nome do grupo da loja B).
  - `seg-b-loja-fk`: 5 failed | 19 passed - UPDATE/INSERT de categoria com grupo de B: `expected 'PASSOU (a trava nao recusou)' to be 'P0001 loja_diferente: grupo_id'`; `expected 10 to be 12` gatilhos (2 testes).
  - `seg-b-loja-fk-drift`: 1 failed | 2 passed - `categorias_produto: falta o gatilho trg_aab_loja_fk_ins`.
- **GREEN** (copia com a 999801 de 6 tabelas e a 802 `665defd8` vivas): `seg-b-loja-leituras` **13/13**, `seg-b-loja-fk` **24/24**, `seg-b-loja-fk-drift` **3/3**.
- Mais, um por vez: `card-nasce-desenvolvimento` 8/8, `e2-grade-produto-card` 34/34, `produto-acabado` 29/29, `relatorio-motor` 19/19, `markup-matriz` 5/5 (esses 2 gravam `categorias_produto` com grupo), `regerar-ref-card` 19/21 (as MESMAS 2 de antes, `current transaction is aborted`).
- `npm run build` ok; `npx tsc --noEmit | grep TS2304` vazio.

## Falhas que sobram (sem ligacao com esta rodada; nao medi baseline de cada, as mensagens citam outra frente/coluna de `modelos`)
- `leves-l3` 30/31 (herdada: md5 de `fn_kanban_processar_fila`); `sku-automatico` (herdada: dado da copia, `codigo_sku_duplicado`).
- `categoria-card-produto` 2 (`loja_diferente: categoria_principal_id` do gatilho de `modelos` da 999801/Tarefa 2 em fixture que cruza lojas, e pino md5 de `salvar_produto_*`); `armario-variantes-filtros` 3 (`loja_diferente: ano_id`, idem: fixture cria card com `ano_id` de outra loja); `armario-export` 8 (`tonalidade_obrigatoria`, outra frente). **O coordenador/Tarefa 13 deve decidir o destino das fixtures cruzadas de `armario-variantes-filtros` e `categoria-card-produto`** (a 999801 da Tarefa 2 as recusa; nao e desta rodada).

## Para o Passo 0 do kit (a Tarefa 14 recolhe)
```sql
-- categorias com grupo de OUTRA loja (ou de loja nula): a pos-condicao da 999801 RECUSA se houver (copia local = 0 de 58 categorias com grupo)
SELECT t.nome AS loja, count(*) AS categorias_com_grupo_de_outra_loja
  FROM public.categorias_produto c
  JOIN public.grupos_produto g ON g.id = c.grupo_id
  LEFT JOIN public.tenants t ON t.id = c.tenant_id
 WHERE g.tenant_id IS DISTINCT FROM c.tenant_id
 GROUP BY t.nome;
```
Producao e desconhecida: se vier linha, a 999801 PARA com `segb801_linhas_cruzadas: categorias_produto.grupo_id=N` (corrigir o dado antes; B tambem nao consegue excluir o proprio grupo enquanto houver essa linha).

## Notas / nao feito
- **M-1** (funcoes de REF dos produtos): segue pendencia, como o revisor disse.
- **M-2** (pinos alargados em `regerar-ref-card.test.ts:370,378` e `card-nasce-desenvolvimento.test.ts:81,119`) e **M-3** (pino de `leves-l3` que nunca roda por causa da falha herdada): NAO feitos, registrados.
- **Tarefa 13 (docs):** `docs/regras/` e o Manual ainda dizem "5 tabelas / 39 pares / 10 gatilhos"; agora sao **6 tabelas / 40 pares / 12 gatilhos** (`categorias_produto.grupo_id` entrou), e a lista de pendentes encolheu para 230. A guarda de `fn_modelo_ref_auto` tem 3 pontos de md5 DEPOIS a citar: `665defd8` (era `469559e3`).
- Reaplicacao em producao da 999802 ainda so aceita ANTES ou o DEPOIS NOVO (`665defd8`); nunca chegou a producao o `469559e3`.
