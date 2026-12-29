/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — harness da FILA de migrations que CITAM o catálogo e as funções `_obrig_*`.
 *
 * A 993000 (Task 1: catálogo, tabela do nível 1, colunas) é a base; a 994000 (Task 2) e as seguintes (995000 … 998600) CITAM `_obrig_catalogo(` e as funções umas das outras. O `_down_drop` da
 * 993000 recusa enquanto QUALQUER outra função citar o catálogo (guarda de texto), então, para o teste dele (e para qualquer teste que precise da 993000 apagada), as de cima saem ANTES, em LIFO.
 *
 *   • `OBRIG_FILA` = a ORDEM DE APLICAÇÃO. Cada task nova acrescenta a entrada dela NO FIM (a volta é a ordem inversa) e o harness passa a desfazê-la sozinho.
 *   • `dropObrigSePreciso(c)` = aplica, DENTRO da txn do teste, o `_down_drop` de cada entrada VIVA, da última para a primeira. No-op se nenhuma está viva. Só a cópia local (DDL na txn).
 *
 * Quem a chama: `dropLossgSePreciso` (lossg-helpers) a roda PRIMEIRO, porque aplica o `_down_drop` da 993000 (registrada lá como sucessora `foraDoGancho`) e esse recusa enquanto a 994000+ estiver viva;
 * e o teste do `_down_drop` da própria 993000 (obrig-config.test.ts). Este arquivo só importa o `mig-txn` (sem ciclo com o lossg-helpers).
 */
import type { Client } from "pg";
import { expect } from "vitest";
import { TENANT_TESTE, USER_TESTE, um, semJwt } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { voltaExpTravaSePreciso } from "./exp-trava-volta"; // Deploy F (999930): a mais nova do banco sai primeiro (LIFO)
import { voltaPosfSePreciso } from "./posf-helpers"; // pos-F (999940, requisito Ajustes resolvidos): por cima da 999600 nas funcoes do kanban/corvo; a MAIS nova sai primeiro (LIFO)
import { desfazE2SePreciso } from "./e2-grade-helpers";

export interface ObrigEntrada {
  id: string;
  /** assinatura de uma função que SÓ existe com a migration viva (sentinela). A migration que só REDEFINE funções (a 995500: não cria nenhuma) usa `vivaSql` no lugar. */
  sentinela?: string;
  /** SELECT que devolve uma linha com a coluna booleana `v` = a migration está viva (para quem não cria função nova) */
  vivaSql?: string;
  /** o `_down_drop` (opcional na produção, mas é o que apaga as funções); sem ele (migration que não cria nada) só o `down` desfaz */
  drop?: string;
  /**
   * o `_down` (M-3, Task 2): quando a migration REDEFINE função de OUTRA frente (a 995000 põe `_obrig_antes/_obrig_depois` no texto de `salvar_card_planejamento`), o `_down_drop` recusa enquanto aquele
   * texto novo citar as funções que ele apaga. O harness aplica o `down` ANTES do `drop`. Idempotente nas migrations da fila (aceitam o texto de antes).
   */
  down?: string;
  /** GUC de confirmação que o `_down_drop` exige (padrão do corvo/Mural), ligada só em volta do `drop`. Nenhuma entrada de hoje usa. */
  dropGuc?: string;
}

/** ORDEM DE APLICAÇÃO (a mesma do deploy). Task 3 em diante: acrescente aqui a sua entrada, no fim. */
export const OBRIG_FILA: readonly ObrigEntrada[] = [
  {
    id: "994000",
    sentinela: "public._obrig_exigidos(uuid,boolean,text)",
    drop: "supabase/rollback/20261231994000_obrig_regua_veredito_down_drop.sql",
  },
  {
    id: "995000",
    sentinela: "public._obrig_antes(uuid[])",
    down: "supabase/rollback/20261231995000_obrig_trava_rpcs_down.sql",
    drop: "supabase/rollback/20261231995000_obrig_trava_rpcs_down_drop.sql",
  },
  {
    // Task 3B: redefine as 5 RPCs de produto (nada novo): viva = alguma delas cita o conferente. Só tem `down` (o `_down_drop` da 995000 só passa depois dele: LIFO)
    id: "995500",
    vivaSql:
      "SELECT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('salvar_produto_acabado', 'salvar_produto_importado', 'salvar_grade_revenda') AND p.prosrc ~ '_obrig_antes') AS v",
    down: "supabase/rollback/20261231995500_obrig_trava_pa_pi_down.sql",
  },
  {
    // Task 3C: M.O., BOM, equipe e insumos passam a conferir (4 RPCs redefinidas) e nascem as 3 portas de criação (RPCs novas: a sentinela é a da M.O.) e o marcador de criação (2 colunas de `modelos` + 2 gatilhos + a função deles).
    // O `down` devolve os 4 textos, deixa as portas recusando e a função dos gatilhos NEUTRA (colunas e gatilhos ficam); o `drop` apaga portas, gatilhos, função e colunas.
    // Fica POR CIMA da 995500: na volta sai primeiro (LIFO) e só depois o `_down_drop` da 995000 passa (os 3 wrappers citam os helpers dele).
    id: "995700",
    sentinela: "public.salvar_modelo_servico_mo_inicial(uuid,jsonb)",
    down: "supabase/rollback/20261231995700_obrig_portas_criacao_down.sql",
    drop: "supabase/rollback/20261231995700_obrig_portas_criacao_down_drop.sql",
  },
  {
    // Task 4: a trava nas gravações DIRETAS (conferente `_obrig_conferir_direto` + função e 7 gatilhos + `criar_card_simulacao` redefinida). O conferente cita as colunas do marcador da 995700 e as funções da 994000/995000:
    // fica POR CIMA de todas e sai PRIMEIRO na volta (LIFO). O `down` deixa as 2 funções neutras e devolve `criar_card_simulacao` ao texto de antes; o `drop` apaga os 7 gatilhos e as 2 funções.
    id: "996000",
    sentinela: "public._obrig_conferir_direto(text,jsonb,jsonb)",
    down: "supabase/rollback/20261231996000_obrig_trava_direta_down.sql",
    drop: "supabase/rollback/20261231996000_obrig_trava_direta_down_drop.sql",
  },
  {
    // Task 5: Editar em massa numa transação só (wrapper `editar_cards_em_massa` + `_editar_cards_em_massa_core`). O `_core` cita a foto de antes e a conferência de depois da 995000: fica POR CIMA e sai PRIMEIRO na volta (LIFO).
    // O `down` deixa o `_core` recusando (`massa_indisponivel`); o `drop` apaga as 2 funções.
    id: "997000",
    sentinela: "public._editar_cards_em_massa_core(jsonb)",
    down: "supabase/rollback/20261231997000_obrig_editar_em_massa_down.sql",
    drop: "supabase/rollback/20261231997000_obrig_editar_em_massa_down_drop.sql",
  },
  {
    // Task 5B: o Importar (complementar) e a Integração passam a conferir (3 RPCs redefinidas, nada novo: viva = as 3 citam o conferente). Só tem `down`: devolve os 3 textos de antes (md5 em `obrig-5b-md5.ts`).
    // Fica POR CIMA de tudo e sai PRIMEIRO na volta (LIFO), antes do `_down_drop` da 995000 (as 3 funções citam os helpers dele).
    id: "997500",
    vivaSql:
      "SELECT count(*) = 3 AS v FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('importar_modelo_linha', 'importar_produto_linha', 'integracao_salvar') AND position('public._obrig_antes(' in p.prosrc) > 0",
    down: "supabase/rollback/20261231997500_obrig_importar_integracao_down.sql",
  },
  {
    // Task 6: a conferência no Enviar à Explosão e no Enviar/Reenviar para PCP (3 RPCs redefinidas + 3 helpers + a RPC do botão). Fica POR CIMA de tudo e sai PRIMEIRO na volta (LIFO). O `down` devolve as 3 RPCs ao texto de antes
    // (as 4 funções novas ficam inertes); o `drop` apaga as 4. `salvar_explosao` e `baixar_estoque_tecido_corte` também estão em `LOSSG_SUCESSORAS` (cadeia de md5 da 700000 / 420000): o `_down` da 700000 só passa depois deste.
    id: "998000",
    sentinela: "public._obrig_faltas_envio(uuid,uuid)",
    down: "supabase/rollback/20261231998000_obrig_envio_down.sql",
    drop: "supabase/rollback/20261231998000_obrig_envio_down_drop.sql",
  },
  {
    // Task 6B: o card não sai da coluna com obrigatório vazio (5 funções redefinidas desde 567913f8, nada novo: `_kanban_derivar_lote` capa a derivação, `kanban_mover` confere o limite, `_obrig_posicoes` lê o card fixado em coluna
    // manual pela coluna dele, e as 2 do envio `_obrig_faltas_envio` e `_obrig_conferir_campos_envio` julgam pela mais adiantada). Viva = o `_kanban_derivar_lote` cita o capador. Só tem `down` (devolve os 5 textos de antes: md5 no cabeçalho da migration). Fica POR CIMA de tudo e sai PRIMEIRO na volta (LIFO),
    // antes dos `_down_drop` da 994000/995000 (a guarda deles varre o texto das funções e acharia o nome dos helpers no `_kanban_derivar_lote` novo).
    id: "998500",
    vivaSql:
      "SELECT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_kanban_derivar_lote' AND position('public._obrig_capar_derivacao(' in p.prosrc) > 0) AS v",
    down: "supabase/rollback/20261231998500_obrig_saida_coluna_down.sql",
  },
  {
    // Task 6B, correção 1 (desempenho): redefine UMA função da 994000 (`_obrig_colunas_efetivas`) só para a CTE da configuração ser MATERIALIZED (mesmo resultado, ~5x mais rápida; nada novo). Viva = o corpo dela tem `AS MATERIALIZED`.
    // Só tem `down` (devolve o texto da 994000). Fica POR CIMA da 998500 e sai PRIMEIRO na volta (LIFO). Sem o `down` dela, a ida da 994000 recusa (texto inesperado) e o `_down_drop` da 994000 passa de qualquer jeito.
    id: "998600",
    vivaSql:
      "SELECT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])') AND position('AS MATERIALIZED' in p.prosrc) > 0) AS v",
    down: "supabase/rollback/20261231998600_obrig_colunas_materialized_down.sql",
  },
  {
    // Task 6C: card em Reprovado não vai ao PCP (`salvar_explosao` e `baixar_estoque_tecido_corte` redefinidas por cima da 998000) e o restaurar do retrato do kanban respeita o teto (`kanban_restaurar`), com a prévia da restauração
    // (`kanban_previa_restauracao`) prometendo o mesmo: as duas chamam o helper interno `_kanban_restaurar_destinos` (o ÚNICO objeto novo; é a sentinela). Só tem `down` (devolve os 4 textos de antes e APAGA o helper: md5 no cabeçalho da
    // migration; sem `drop`). Fica POR CIMA de tudo e sai PRIMEIRO na volta (LIFO): o `_down` da 998000 só aceita o texto da 998000 e o `_down_drop` da 994000 recusa enquanto o helper (que cita as funções da régua dela) existir.
    id: "998700",
    sentinela: "public._kanban_restaurar_destinos(uuid,uuid)",
    down: "supabase/rollback/20261231998700_obrig_envio_reprovado_down.sql",
  },
  {
    // Task 8B: a Auditoria mostra os valores dos campos obrigatorios a quem nao ve custo (SO o texto de `_auditoria_numjson_ok`, que ganha `tenant_config.obrig_colunas` e `tenant_config_obrig_permitidos.campos` na lista permitida; nada novo).
    // O texto novo CITA a tabela e a coluna da 993000: o `_down_drop` da 993000 recusa enquanto ele estiver vivo, e o `_down` da 991000 do Mural so aceita o texto da 991000. Por isso fica POR CIMA de tudo e sai PRIMEIRO na volta (LIFO).
    // Viva = o texto da funcao cita a lista dos campos obrigatorios. Só tem `down` (devolve o texto da 991000: md5 no cabecalho da migration; sem `drop`).
    id: "998800",
    vivaSql:
      "SELECT coalesce(to_regprocedure('public._auditoria_numjson_ok(text,text)') IS NOT NULL AND position('tenant_config_obrig_permitidos.campos' in pg_get_functiondef(to_regprocedure('public._auditoria_numjson_ok(text,text)'))) > 0, false) AS v",
    down: "supabase/rollback/20261231998800_obrig_auditoria_valores_down.sql",
  },
  {
    // Task 9B: o preço do card COMPRADO e o card numa transação só (2 funções NOVAS: o wrapper `salvar_card_comprado_com_preco` e o interno; NADA existente é redefinido). Ela chama o núcleo da 995000 e os 3 `_core` de preço: fica POR CIMA de tudo e sai
    // PRIMEIRO na volta (LIFO). Só tem `drop` (sem `down`: não há texto de antes a devolver); a sentinela é o wrapper. O texto das 2 funções NÃO cita nenhum `_obrig_*` (as guardas dos `_down_drop` varrem o texto das funções).
    id: "998900",
    sentinela: "public.salvar_card_comprado_com_preco(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)",
    drop: "supabase/rollback/20261231998900_obrig_preco_comprado_card_down_drop.sql",
  },
  {
    // Task 10A: o preço do PRODUTO ACABADO e o produto numa transação só (2 funções NOVAS: o wrapper `salvar_produto_acabado_com_preco` e o interno; NADA existente é redefinido). Chama o `salvar_produto_acabado` de 4 argumentos e os 2 `_core` de preço da revenda:
    // fica POR CIMA de tudo (inclusive da 998900) e sai PRIMEIRO na volta (LIFO). Só tem `drop` (sem `down`: não há texto de antes a devolver); a sentinela é o wrapper. O texto das 2 funções NÃO cita nenhum `_obrig_*`.
    id: "999000",
    sentinela: "public.salvar_produto_acabado_com_preco(uuid,jsonb,jsonb,integer,jsonb)",
    drop: "supabase/rollback/20261231999000_obrig_preco_produto_acabado_down_drop.sql",
  },
  {
    // Task 12: o ponto de partida padrao por kanban (`inicio` dentro de `obrig_colunas`): REDEFINE 4 funcoes (`_obrig_cfg`, `_obrig_ativo` e `_obrig_colunas_efetivas` da 994000/998600 e `salvar_config_loja` da 993000), nada novo. Fica POR CIMA de tudo e sai PRIMEIRO na volta
    // (LIFO): o `_down` da 998600 e o da 993000 fixam o md5 que ela troca. Viva = `_obrig_cfg` devolve o `inicio`. Só tem `down` (devolve os 4 textos de antes: md5 no cabeçalho da migration; sem `drop`).
    // `dropObrigSePreciso` a desfaz SEMPRE que desfaz qualquer outra entrada (ver `TOPO_DA_FILA`): os testes que passam uma lista de ids própria não precisam citá-la.
    id: "999500",
    vivaSql:
      "SELECT coalesce(position('''inicio''' in pg_get_functiondef(to_regprocedure('public._obrig_cfg(uuid)'))) > 0, false) AS v",
    down: "supabase/rollback/20261231999500_obrig_inicio_kanban_down.sql",
  },
  {
    // Task 14b: as 4 condicoes da Integracao (REF / SKU, Preco de custo, Cor base, Cor apelido) entram no catalogo (39 -> 43): REDEFINE 4 funcoes (`_obrig_catalogo`, `_obrig_unidades`, `_obrig_colunas_efetivas` e `_avaliar_condicoes_kanban_core`) e cria 3
    // funcoes leves (`_obrig_cond_ref_sku`, `_obrig_cond_preco_custo`, `_obrig_cond_cor`). Fica POR CIMA da 999500 (a 999500 redefine `_obrig_colunas_efetivas` e esta a refaz): sai PRIMEIRO na volta (LIFO). A sentinela e a funcao da REF.
    // So tem `down` (devolve os 4 textos de antes e APAGA as 3 novas: md5 no cabecalho da migration; nao ha `_down_drop` porque as funcoes nao guardam dado).
    id: "999600",
    sentinela: "public._obrig_cond_ref_sku(uuid)",
    down: "supabase/rollback/20261231999600_obrig_campos_integracao_down.sql",
  },
];

/**
 * Migrations de partes seguintes do Deploy E (999700+) que redefinem `salvar_config_loja` por cima da 999500 mas NAO pertencem a `OBRIG_FILA` (mantendo os indices de `OBRIG_FILA` intactos):
 * `dropObrigSePreciso` as desfaz em LIFO antes de desfazer entradas de `OBRIG_FILA`.
 */
export const SUCESSORAS_POS_OBRIG: readonly ObrigEntrada[] = [
  {
    id: "999700",
    vivaSql:
      "SELECT coalesce(to_regprocedure('public.fn_modelo_nasce_desenvolvimento()') IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_nasce_desenvolvimento()'))) = '71514351746272af473e1c974abf23b6', false) OR coalesce(md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))) = 'e7133f6e7e2ae345b50598ba56ace974', false) AS v",
    down: "supabase/rollback/20261231999700_card_nasce_desenvolvimento_down.sql",
    drop: "supabase/rollback/20261231999700_card_nasce_desenvolvimento_down_drop.sql",
    dropGuc: "app.confirmo_apagar_nasce_dev",
  },
  {
    id: "999720",
    vivaSql:
      "SELECT coalesce(md5(pg_get_functiondef(to_regprocedure('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)'))) = '5ae9379a08a446a1c13ad3a1f6c2a3c6', false) OR coalesce(md5(pg_get_functiondef(to_regprocedure('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)'))) = 'dcf34d609f5c62dc5706981e026243ac', false) AS v",
    down: "supabase/rollback/20261231999720_e2_grade_produto_card_down.sql",
    drop: "supabase/rollback/20261231999720_e2_grade_produto_card_down_drop.sql",
    dropGuc: "app.confirmo_apagar_e2_grade",
  },
  {
    // 999730 (Deploy E parte d / E2, Tarefa 3): card -> produto; fica POR CIMA da 999720 (chama as funcoes novas dela): sai ANTES dela (LIFO). Viva = a funcao nova dela existe.
    id: "999730",
    sentinela: "public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)",
    down: "supabase/rollback/20261231999730_e2_grade_card_produto_down.sql",
    drop: "supabase/rollback/20261231999730_e2_grade_card_produto_down_drop.sql",
    dropGuc: "app.confirmo_apagar_e2_grade",
  },
  {
    // 999740 (Deploy E parte d / E2, Tarefa 4): OC -> produto -> card; fica POR CIMA da 999730: sai ANTES dela (LIFO). Viva = a funcao nova dela existe.
    id: "999740",
    sentinela: "public._grade_comprado_oc_para_produto(text,uuid,text,boolean)",
    down: "supabase/rollback/20261231999740_e2_grade_oc_down.sql",
    drop: "supabase/rollback/20261231999740_e2_grade_oc_down_drop.sql",
    dropGuc: "app.confirmo_apagar_e2_grade",
  },
  {
    // 999750 (Deploy E parte d / E2, Tarefa 5): aposenta o "Aplicar ao modelo" (so redefine o nucleo); fica POR CIMA da 999740: sai ANTES dela (LIFO). Viva = o nucleo no texto dela. Sem `_down_drop` (nao cria nada).
    id: "999750",
    vivaSql: "SELECT coalesce(md5(pg_get_functiondef(to_regprocedure('public._aplicar_produto_ao_modelo_core(uuid)'))) = 'e390be31844a06aa20e3ea92f2710567', false) AS v",
    down: "supabase/rollback/20261231999750_e2_aplicar_aposentado_down.sql",
  },
  {
    // 999755 (Deploy E parte d / E2, Tarefa 6, correcao F1): funcao nova do gatilho + 2 gatilhos (trg_aac_e2_vinculo_oc em produtos_acabados e produtos_importados); NAO redefine funcao. Por cima da 999750: sai ANTES (LIFO). Viva = o gatilho existe.
    // Sem `_down_drop` aqui (a funcao inerte fica; quem apaga e o ciclo da propria 755 em e2-grade-helpers).
    id: "999755",
    vivaSql: "SELECT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal) AS v",
    down: "supabase/rollback/20261231999755_e2_grade_vinculo_oc_down.sql",
  },
  {
    // 999760 (Deploy E parte d / E2, Tarefa 7): acerto unico da ida (5 funcoes novas + tabela de backup); NAO redefine funcao. Por cima da 999755: sai ANTES dela (LIFO). Viva = a funcao que grava existe.
    // O `_down` apaga as 5 funcoes (elas citam a base da E2: com elas no ar o `_down_drop` das de baixo recusa); a tabela fica e o `_down_drop` dela e do ciclo da propria 760 em e2-grade-helpers.
    id: "999760",
    vivaSql: "SELECT to_regprocedure('public._e2_grade_acerto_rodar(text)') IS NOT NULL AS v",
    down: "supabase/rollback/20261231999760_e2_grade_acerto_down.sql",
  },
  {
    // 999900 (Deploy F / CQ do PCP, Tarefa 2): redefine `salvar_config_loja` POR CIMA da 999700 (4 chaves `cq_pcp_*` a mais; `7bfbf743...`) e cria a tabela e as RPCs do CQ do PCP. Fica POR CIMA de tudo e sai PRIMEIRO na volta (LIFO):
    // a 999700_down recusa o texto dela em `salvar_config_loja` e a 999500_down tambem. Viva = `salvar_config_loja` no texto dela.
    // SEM `drop` e SEM `dropGuc`: o `_down_drop` recusa com a 999910/999920 vivas e o `_down` ja devolve a funcao a `e7133f6e`, que e o que as voltas de baixo precisam (tabela, colunas e RPCs ficam inertes).
    // Saem desta lista: a 999900 (aqui) e a 999910 (entrada logo abaixo, desfeita ANTES dela). A 999920 (`fn_rebaixa_cq_pcp` + 5 gatilhos) NAO tem entrada: as voltas desta fila nao precisam dela fora
    // (o `_down` da 999900 nao varre o texto de outras funcoes; `obrig-config` e `obrig-inicio-kanban` passam com ela viva). Quem precisa da frente inteira fora usa `voltaCqPcpSePreciso` (cq-pcp-helpers).
    id: "999900",
    vivaSql:
      "SELECT coalesce(md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))) = '7bfbf7431d63bddab711878ce6adefb5', false) AS v",
    down: "supabase/rollback/20261231999900_cq_pcp_config_e_medidas_down.sql",
  },
  {
    // 999910 (Deploy F / CQ do PCP): so o texto de `_auditoria_numjson_ok` (as medidas em cm na Auditoria). Por cima da 999900: sai ANTES dela (LIFO). Viva = a funcao no texto DEPOIS dela (`0562e18f...`).
    // Entra aqui porque o `_down` da 998800 (`obrig_auditoria_valores_down`) recusa esse texto: as voltas que descem ate a 998800 (ex.: `obrig-config`) precisam dela fora. Sem `drop`: so catalogo.
    id: "999910",
    vivaSql:
      "SELECT coalesce(md5(pg_get_functiondef(to_regprocedure('public._auditoria_numjson_ok(text,text)'))) = '0562e18ff1e07b580e26f0fa6b83721f', false) AS v",
    down: "supabase/rollback/20261231999910_cq_pcp_auditoria_valores_down.sql",
  },
];

/**
 * As ULTIMAS da fila (a 999500 e a 999600) redefinem funcoes de entradas de baixo (998600, 993000, 994000): qualquer volta de uma entrada ABAIXO delas as desfaz ANTES (LIFO), mesmo que a lista do teste nao as cite.
 * A 999600 fica acima da 999500 (refaz `_obrig_colunas_efetivas`): pedir so a 999500 desfaz tambem a 999600; pedir so a 999600 NAO toca na 999500.
 */
const TOPOS_DA_FILA = ["999500", "999600"];
const posNaFila = (id: string): number => OBRIG_FILA.findIndex((x) => x.id === id);

/** Desfaz NESTA txn a 999500 (ponto de partida do kanban) e, antes dela, a 999600, se vivas: as suítes que montam o estado ANTES/DEPOIS de uma função que a 999500 redefine (`_obrig_cfg`, `_obrig_ativo`, `_obrig_colunas_efetivas`, `salvar_config_loja`) partem do texto de antes dela. */
export const sem999500 = (c: Client): Promise<void> => dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "999500"));

/** Desfaz NESTA txn SO a 999600 (as 4 condicoes da Integracao), se viva: as suítes que montam o estado ANTES/DEPOIS de `_obrig_catalogo`, `_obrig_unidades`, `_obrig_colunas_efetivas` ou `_avaliar_condicoes_kanban_core` partem do texto de antes dela. */
export const sem999600 = (c: Client): Promise<void> => dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "999600"));

/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suíte. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/** A migration da entrada está viva NESTA txn? (função-sentinela criada por ela, ou `vivaSql` quando ela só redefine funções) */
export const obrigViva = async (c: Client, e: ObrigEntrada): Promise<boolean> =>
  e.vivaSql ? (await c.query(e.vivaSql)).rows[0].v === true : (await c.query("SELECT to_regprocedure($1) IS NOT NULL AS v", [e.sentinela])).rows[0].v === true;
const viva = obrigViva;

/** Desfaz NESTA txn, em LIFO, os `_down_drop` das migrations da fila que estão vivas (a 993000 fica: o teste dela decide). No-op se nenhuma está. */
export async function dropObrigSePreciso(c: Client, fila: readonly ObrigEntrada[] = OBRIG_FILA): Promise<void> {
  // Se a volta vai tocar a 999500 (ou entradas abaixo dela), desfaz primeiro as partes posteriores do Deploy E (999700+) que redefiniram `salvar_config_loja` por cima da 999500.
  const pos = fila.map((x) => posNaFila(x.id));
  const menor = pos.length > 0 && pos.every((p) => p >= 0) ? Math.min(...pos) : -1;
  const idx9995 = posNaFila("999500");
  const pre = menor >= 0 && menor <= idx9995 ? SUCESSORAS_POS_OBRIG : [];
  // pos-F (999940): redefine `_avaliar_condicoes_kanban_core` e `_corvo_mapa_permissao` POR CIMA da 999600 (o `_down` e a ida da 999600 so aceitam o texto da propria epoca). E a MAIS nova do banco: sai ANTES de qualquer outra volta,
  // inclusive da 999930 abaixo (LIFO). So quando a volta toca a 999600 ou entrada abaixo dela. No-op sem a 999940 viva (e sem o arquivo no disco).
  if (menor >= 0 && menor <= posNaFila("999600")) await voltaPosfSePreciso(c);
  // Deploy F (999930, trava das etapas anteriores): fica POR CIMA de todas as sucessoras abaixo (as 6 funcoes dela estao no texto novo, e o `_down` da 999730 recusa `salvar_modelo_bom`/`salvar_card_planejamento` nesse texto):
  // sai ANTES de qualquer uma delas (LIFO). Ate o fim da transacao do teste a trava fica NEUTRA (so o `exp-trava*.test.ts` a exercita). No-op sem ela viva.
  if (pre.length > 0) await voltaExpTravaSePreciso(c);
  // A 999720 (Deploy E parte d / E2) fica por cima das RPCs de produto (995500), do importar (997500) e da Explosao (998000/998700): as guardas dessas migrations so aceitam o texto da propria epoca.
  // Qualquer volta que toque a 998700 ou entrada abaixo dela desfaz a 720 (pelo `_down`: texto de ANTES; as 6 novas ficam inertes) ANTES, em LIFO. No-op sem a 720 no ar.
  if (menor >= 0 && menor <= posNaFila("998700")) await desfazE2SePreciso(c);
  // acrescenta, em ordem da fila, as ULTIMAS que ficam ACIMA da menor entrada pedida e a lista nao cita (so as da fila: entrada fora dela mantem a ordem recebida)
  const extras = menor < 0 ? [] : OBRIG_FILA.filter((x, i) => TOPOS_DA_FILA.includes(x.id) && i > menor && !fila.some((f) => f.id === x.id));
  const lista = [...(extras.length > 0 ? [...fila, ...extras].sort((a, b) => posNaFila(a.id) - posNaFila(b.id)) : fila), ...pre];
  for (const e of [...lista].reverse()) {
    if (!(await viva(c, e))) continue;
    exigeBancoLocal();
    try {
      if (e.down) await aplicarArquivo(c, e.down);
      if (e.dropGuc) await c.query("SELECT set_config($1, 'sim', true)", [e.dropGuc]);
      if (e.drop) await aplicarArquivo(c, e.drop);
    } finally {
      if (e.dropGuc) await c.query("SELECT set_config($1, '', true)", [e.dropGuc]);
      await zeraTravas(c);
    }
  }
}

// ─────────────────────────────── helpers da trava do núcleo do Sheet (Task 3) ───────────────────────────────
// Tudo na txn do teste (`withTx`), SÓ na cópia local. A Loja Teste ganha o fluxo do board abaixo, a lista do nível 1 e a escolha do nível 2 direto no banco (sem JWT de super admin: a gravação da
// config tem seus próprios testes na Task 1). O Salvar roda como `authenticated` com JWT de um usuário COMUM (ou do super admin, para o C14).
export const T = TENANT_TESTE;
export const U_SUPER = USER_TESTE;
export const U_COMUM = "0b17a000-0000-4000-8000-0000000000a3";
/** Fluxo do board da Loja Teste nos testes: o Reprovado fica DENTRO dele (penúltimo), como na cópia local. */
export const FLUXO = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "reprovado", "aprovado"] as const;

export const entraComo = (c: Client, uid: string | null): Promise<unknown> =>
  c.query("SELECT set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);

/**
 * R8: o julgamento de POSICAO (card que volta ao kanban ou troca a regra) e ADIADO ao fim da transacao (gatilho de restricao `trg_zz_obrig_zz_posicao_fim`). Em producao o fim e o COMMIT que o PostgREST
 * faz ao fim de cada requisicao; no teste (BEGIN...ROLLBACK) ele nunca chega, entao este helper o dispara agora (`SET CONSTRAINTS ... IMMEDIATE`) e volta ao modo adiado. Chame-o DENTRO do savepoint, depois da
 * chamada inteira (uma RPC ou uma sequencia de instrucoes que e uma requisicao so). No-op quando o gatilho nao existe (996000 desfeita).
 */
export async function fechaPosicao(c: Client): Promise<void> {
  const t = await c.query("SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_zz_obrig_zz_posicao_fim' AND NOT tgisinternal");
  if (t.rowCount === 0) return;
  await c.query("SET CONSTRAINTS trg_zz_obrig_zz_posicao_fim IMMEDIATE");
  await c.query("SET CONSTRAINTS trg_zz_obrig_zz_posicao_fim DEFERRED");
}

export interface OpcoesLoja {
  /** chaves do nível 1 (lista do super admin) */
  permitidos: string[];
  /** nível 2 do produto PRÓPRIO: { chave: coluna } */
  colunas: Record<string, string>;
  /** nível 2 do produto COMPRADO */
  colunasComprado?: Record<string, string>;
  exigeEnvio?: boolean;
  fluxo?: readonly string[];
  /** colunas do fluxo do card COMPRADO (`revenda_kanban_colunas`); padrão: vazio = o comprado usa o fluxo inteiro */
  fluxoComprado?: readonly string[];
  /** chave do kanban automático (padrão: desligada, para o status gravado valer) */
  kanbanAuto?: boolean;
  /** requisitos de entrada por coluna do fluxo próprio (só com `kanbanAuto`) */
  requisitos?: Record<string, string[]>;
}

/** Grava o nível 1 e o nível 2 (e o fluxo, a chave do kanban e o usuário comum) direto, sem JWT de super admin. Devolve o id do usuário comum. */
export async function prepararLoja(c: Client, o: OpcoesLoja): Promise<string> {
  await entraComo(c, U_SUPER);
  await c.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
  if (o.permitidos.length > 0) await c.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, o.permitidos]);
  // `trg_kanban_chave_protegida` mantém a chave do kanban se o UPDATE não vier da RPC (GUC `app.kanban_chave='rpc'`, como no kanban-auto.test.ts) e o `app.kanban_sistema` não vazio
  // segura o enfileirador/guard na preparação. Os dois GUCs são da transação e voltam ao vazio logo depois.
  await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
  try {
    await c.query(
      `UPDATE public.tenant_config
          SET status_kanban = $2::jsonb, revenda_kanban_colunas = $7::jsonb, kanban_automatico = $3, kanban_requisitos = $4::jsonb,
              obrig_colunas = $5::jsonb, obrig_exige_envio = $6
        WHERE tenant_id = $1`,
      [
        T,
        JSON.stringify((o.fluxo ?? FLUXO).map((k) => ({ key: k, label: k.toUpperCase() }))),
        o.kanbanAuto ?? false,
        JSON.stringify(o.requisitos ?? {}),
        JSON.stringify({ proprio: o.colunas, comprado: o.colunasComprado ?? {} }),
        o.exigeEnvio ?? true,
        JSON.stringify(o.fluxoComprado ?? []),
      ],
    );
  } finally {
    await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
  }
  expect((await um<{ k: boolean }>(c, "SELECT kanban_automatico AS k FROM public.tenant_config WHERE tenant_id = $1", [T])).k, "a chave do kanban ficou como pedido").toBe(o.kanbanAuto ?? false);
  await semJwt(c, async () => {
    await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [U_COMUM, `${U_COMUM}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'Obrig comum', 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [U_COMUM, T, `${U_COMUM}@teste`],
    );
    await c.query("DELETE FROM public.user_permissions WHERE user_id = $1", [U_COMUM]);
    for (const pagina of ["criacao_planejamento", "criacao_desenvolvimento"]) {
      await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [U_COMUM, T, pagina]);
    }
  });
  return U_COMUM;
}

export interface OpcoesCard {
  origem?: "interno" | "revenda" | "importado";
  /** `status_desenvolvimento` gravado (padrão `em_modelagem`) */
  status?: string | null;
  /** colunas extras do card (nome → valor) */
  campos?: Record<string, unknown>;
  /** padrão: true (o card está no kanban) */
  ordemEnviada?: boolean;
  /**
   * quem CRIA o card (o `auth.uid()` do INSERT): o gatilho do servidor grava nele o marcador de criação (`obrig_criacao_por`) e a janela de 10 minutos. Padrão: o super admin (`U_SUPER`).
   * `null` = INSERT sem login (gravação do próprio servidor): o marcador fica NULL e o card nunca ganha a isenção da criação.
   */
  autor?: string | null;
}

/** Cria um card da Loja Teste direto no banco (sem a trava: criar card não passa por ela) e devolve o id. */
export async function criarCard(c: Client, o: OpcoesCard = {}): Promise<string> {
  await entraComo(c, o.autor === undefined ? U_SUPER : o.autor);
  const campos: Record<string, unknown> = {
    tenant_id: T,
    nome: "ITEST obrig card",
    origem: o.origem ?? "interno",
    ordem_criacao_enviada: o.ordemEnviada ?? true,
    status_desenvolvimento: o.status === undefined ? "em_modelagem" : o.status,
    ...(o.campos ?? {}),
  };
  const cols = Object.keys(campos);
  return (
    await um<{ id: string }>(
      c,
      `INSERT INTO public.modelos (${cols.map((k) => `"${k}"`).join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
      cols.map((k) => campos[k]),
    )
  ).id;
}

/**
 * Faz o card virar "ANTIGO" para a trava: vence o marcador de criação (a janela de 10 minutos acabou). Só a cópia local: o gatilho do servidor devolve SEMPRE os valores antigos no UPDATE, então
 * a única forma de mexer é desligar os gatilhos da sessão (`session_replication_role = replica`, só superusuário) em volta do UPDATE. Dentro da txn do teste.
 */
export async function vencerMarcador(c: Client, idCard: string): Promise<void> {
  await entraComo(c, null);
  await c.query("SET LOCAL session_replication_role = 'replica'");
  try {
    await c.query("UPDATE public.modelos SET obrig_criacao_ate = now() - interval '1 minute' WHERE id = $1", [idCard]);
  } finally {
    await c.query("SET LOCAL session_replication_role = 'origin'");
  }
}

/** Grupo + categoria do grupo + subcategorias 1 e 2 da categoria (a Categoria SEM grupo não dispara o espelho card → produto: o gatilho sai antes de copiar). */
export interface CategoriaComGrupo { grupo: string; cat: string; sub1: string; sub2: string }
export async function criarCategoriaComGrupo(c: Client, rotulo: string): Promise<CategoriaComGrupo> {
  await entraComo(c, U_SUPER);
  const id = async (sql: string, args: unknown[]): Promise<string> => (await um<{ id: string }>(c, sql, args)).id;
  const grupo = await id("INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `ITEST OBR grupo ${rotulo}`]);
  const cat = await id("INSERT INTO public.categorias_produto (tenant_id, nome, grupo_id) VALUES ($1, $2, $3) RETURNING id", [T, `ITEST OBR categoria ${rotulo}`, grupo]);
  const sub1 = await id("INSERT INTO public.subcategorias1_produto (tenant_id, nome, categoria_id) VALUES ($1, $2, $3) RETURNING id", [T, `ITEST OBR sub1 ${rotulo}`, cat]);
  const sub2 = await id("INSERT INTO public.subcategorias2_produto (tenant_id, nome, categoria_id) VALUES ($1, $2, $3) RETURNING id", [T, `ITEST OBR sub2 ${rotulo}`, cat]);
  return { grupo, cat, sub1, sub2 };
}

export type OrigemComprada = "revenda" | "importado";
export const tabelaProduto = (o: OrigemComprada): string => (o === "revenda" ? "produtos_acabados" : "produtos_importados");

/** Card COMPRADO (revenda = Produto Acabado, importado = Produto Importado) com o produto ligado, ainda sem grupo, categoria nem subcategorias. */
export async function criarCardComprado(c: Client, origem: OrigemComprada, campos: Record<string, unknown> = {}, autor?: string | null): Promise<string> {
  const id = await criarCard(c, { origem, campos, autor });
  await ligarProdutoAoCard(c, origem, id);
  return id;
}

/**
 * Liga um produto (sem cor, sem variante) ao card comprado. No app real o produto nasce DEPOIS da grade inicial e das outras portas de criação (`usePlanejamentoSave`: `salvar_grade_revenda_inicial` roda
 * com o card ainda sem produto; `criarProdutoNoCard` vem em seguida): os testes das portas que provam a grade inicial de um card comprado criam o card com `criarCard({ origem })`, rodam a porta e só então chamam isto.
 * (Com o produto JÁ ligado e sem cor, a grade v1 esbarra em `grade_cor_sem_variante`, trava da 999730: `_grade_comprado_card_para_produto`.)
 */
export async function ligarProdutoAoCard(c: Client, origem: OrigemComprada, idCard: string): Promise<void> {
  await entraComo(c, null);
  await c.query(`INSERT INTO public.${tabelaProduto(origem)} (tenant_id, modelo_id, nome) VALUES ($1, $2, 'ITEST obrig produto')`, [T, idCard]);
}

/** Grupo, categoria e subcategorias do PRODUTO ligado ao card. */
export async function lerProduto(c: Client, origem: OrigemComprada, idCard: string): Promise<{ grupo_id: string | null; categoria_id: string | null; s1: string | null; s2: string | null }> {
  return (await c.query(`SELECT grupo_id, categoria_id, subcategoria1_id AS s1, subcategoria2_id AS s2 FROM public.${tabelaProduto(origem)} WHERE modelo_id = $1`, [idCard])).rows[0];
}

export interface BlocosNucleo {
  header?: Record<string, unknown>;
  bom?: unknown;
  etiquetas?: unknown;
  colaboradores?: unknown;
  /** bloco `_grade_revenda` (lista de linhas { variante_numero, grades, grade_total }) */
  gradeRevenda?: unknown;
  /** quem salva (padrão: o usuário comum) */
  como?: "comum" | "super";
  /** `rev` de base; padrão: o `rev` atual do card (o Sheet manda o que carregou) */
  rev?: number | null;
}
const j = (v: unknown): string | null => (v === undefined || v === null ? null : JSON.stringify(v));

/** Chama `salvar_card_planejamento` como `authenticated`, com o `rev` atual, num SAVEPOINT: a recusa volta ao savepoint (a txn do teste segue) e o erro do banco sobe para o teste. */
export async function salvarNucleo(c: Client, id: string, b: BlocosNucleo = {}): Promise<any> {
  const rev = b.rev === undefined ? (await um<{ rev: number }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [id])).rev : b.rev;
  await entraComo(c, b.como === "super" ? U_SUPER : U_COMUM);
  await c.query("SAVEPOINT obrig_nuc");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(
      "SELECT public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::int, $4::jsonb, $5::jsonb, NULL, NULL, $7::jsonb, NULL, NULL, $6::jsonb) AS r",
      [id, j(b.header), rev, j(b.bom), j(b.etiquetas), j(b.colaboradores), j(b.gradeRevenda)],
    );
    await fechaPosicao(c);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT obrig_nuc");
    return r.rows[0].r;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT obrig_nuc");
    await c.query("RELEASE SAVEPOINT obrig_nuc");
    throw e;
  }
}

/** A promessa tem de falhar com P0001 e a mensagem `<prefixo>: <id>=<chaves na ordem do catálogo>` (um card só; vários cards: monte a mensagem à mão). */
export async function esperaRecusa(promessa: Promise<unknown>, idCard: string, chaves: string[], prefixo = "obrigatorios_faltando"): Promise<void> {
  await expect(promessa).rejects.toMatchObject({ code: "P0001", message: `${prefixo}: ${idCard}=${chaves.join(",")}` });
}

/** Cadastros mínimos da Loja Teste para BOM, equipe e categoria (como postgres, sem JWT de usuário comum). */
export interface Cadastros {
  art1: string; v1a: string; v1b: string; art2: string; avi1: string; avi2: string; etq: string; cor: string; cat1: string; cat2: string; colab: string; linha: string;
}
export async function criarCadastros(c: Client): Promise<Cadastros> {
  await entraComo(c, U_SUPER);
  const id = async (sql: string): Promise<string> => (await um<{ id: string }>(c, sql, [T])).id;
  const art1 = await id("INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST OBR tecido 1', 'metro', 10) RETURNING id");
  const art2 = await id("INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST OBR tecido 2', 'metro', 20) RETURNING id");
  const v = async (a: string, n: string): Promise<string> =>
    (await um<{ id: string }>(c, "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante) VALUES ($1, $2, $3) RETURNING id", [T, a, n])).id;
  return {
    art1,
    art2,
    v1a: await v(art1, "OBR-1a"),
    v1b: await v(art1, "OBR-1b"),
    avi1: await id("INSERT INTO public.aviamentos (tenant_id, codigo_nome, preco) VALUES ($1, 'ITEST OBR avi 1', 1) RETURNING id"),
    avi2: await id("INSERT INTO public.aviamentos (tenant_id, codigo_nome, preco) VALUES ($1, 'ITEST OBR avi 2', 2) RETURNING id"),
    etq: await id("INSERT INTO public.etiquetas (tenant_id, nome) VALUES ($1, 'ITEST OBR etq') RETURNING id"),
    cor: await id("INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'ITEST OBR cor') RETURNING id"),
    cat1: await id("INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, 'ITEST OBR cat 1') RETURNING id"),
    cat2: await id("INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, 'ITEST OBR cat 2') RETURNING id"),
    colab: await id("INSERT INTO public.colaboradores (tenant_id, nome, tipo) VALUES ($1, 'ITEST OBR colab', 'modelista') RETURNING id"),
    linha: await id("INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, 'ITEST OBR linha') RETURNING id"),
  };
}
/** Bloco do BOM no formato da RPC (`tecidos`, `aviamentos`, `grades`). */
export const bom = (o: { tecidos?: unknown[]; aviamentos?: unknown[]; grades?: unknown[] } = {}) => ({ tecidos: o.tecidos ?? [], aviamentos: o.aviamentos ?? [], grades: o.grades ?? [] });

// ─────────────────────────────── helpers da trava no Produto Acabado, no Importado e na grade do comprado (Task 3B) ───────────────────────────────
/** Liga os módulos Produto Acabado e Produto Importado da Loja Teste (os wrappers `salvar_produto_*` e `salvar_grade_revenda` recusam sem eles). */
export async function ligaModulosComprados(c: Client): Promise<void> {
  await entraComo(c, null);
  await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object('produto_acabado', true, 'produto_importado', true) WHERE tenant_id = $1", [T]);
}

/** Colunas que o `_core` de cada produto LÊ do `_dados` (as demais, como `status`, `linha_id` e o preço fixo, têm sentido próprio quando a chave vem e ficam de fora). */
const COLUNAS_DADOS: Record<OrigemComprada, readonly string[]> = {
  revenda: ["nome", "ref", "grupo_id", "categoria_id", "subcategoria1_id", "subcategoria2_id", "colecao_id", "subcolecao", "semana", "empresa_id", "representante_id", "ref_fornecedor", "composicao", "grade_proporcao", "qtd_total", "valor_unitario", "desconto_pct", "markup_atacado", "markup_varejo", "foto_url"],
  importado: ["nome", "ref", "grupo_id", "categoria_id", "subcategoria1_id", "subcategoria2_id", "subcolecao", "semana", "empresa_id", "representante_id", "ref_fornecedor", "composicao", "grade_proporcao", "qtd_total", "foto_url", "data_pedido", "data_prevista", "data_entrega", "moeda_compra", "moeda_intermediaria", "valor_unitario_m1", "cotacao_ref", "peso_kg", "transporte_m2", "desconto_pct", "cotacao_final", "markup_atacado", "markup_varejo"],
};

/** Id do produto ligado ao card (`modelo_id`). */
export async function produtoDoCard(c: Client, origem: OrigemComprada, idCard: string): Promise<string> {
  return (await um<{ id: string }>(c, `SELECT id FROM public.${tabelaProduto(origem)} WHERE modelo_id = $1`, [idCard])).id;
}

/** Produto SEM card (ainda não virou card no Planejamento). */
export async function criarProdutoSemCard(c: Client, origem: OrigemComprada): Promise<string> {
  await entraComo(c, null);
  return (await um<{ id: string }>(c, `INSERT INTO public.${tabelaProduto(origem)} (tenant_id, nome) VALUES ($1, 'ITEST obrig produto sem card') RETURNING id`, [T])).id;
}

/** `_dados` de `salvar_produto_*`: o produto reenvia TUDO a cada Salvar, então a base é o que ele JÁ tem; `trocas` muda só o que a pessoa mexeu. */
export async function dadosProduto(c: Client, origem: OrigemComprada, idProduto: string, trocas: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const cols = COLUNAS_DADOS[origem];
  const linha = (await c.query(`SELECT ${cols.map((k) => `"${k}"`).join(", ")} FROM public.${tabelaProduto(origem)} WHERE id = $1`, [idProduto])).rows[0];
  return { ...linha, ...trocas };
}

export interface OpcoesProduto {
  /** variantes do produto (padrão: `[]`) */
  variantes?: unknown[];
  /** etapas do importado (padrão: `[]`) */
  etapas?: unknown[];
  /** com a trava otimista (a versão com `_rev_base`); padrão: sem (3 argumentos no Acabado, 4 no Importado) */
  revBase?: number;
}

/**
 * Chama `salvar_produto_acabado` / `salvar_produto_importado` como o usuário comum (`authenticated`), num SAVEPOINT: a recusa volta ao savepoint (a txn do teste segue) e o erro do banco sobe.
 * `trocas` = o que a pessoa mexeu no produto (o resto do `_dados` é o que o produto já tinha).
 */
export async function salvarProduto(c: Client, origem: OrigemComprada, idProduto: string, trocas: Record<string, unknown> = {}, o: OpcoesProduto = {}): Promise<string> {
  const dados = await dadosProduto(c, origem, idProduto, trocas);
  const fn = origem === "revenda" ? "salvar_produto_acabado" : "salvar_produto_importado";
  const args: unknown[] = [idProduto, JSON.stringify(dados), JSON.stringify(o.variantes ?? [])];
  let sql = `public.${fn}($1::uuid, $2::jsonb, $3::jsonb`;
  if (origem === "importado") {
    args.push(JSON.stringify(o.etapas ?? []));
    sql += `, $4::jsonb`;
  }
  if (o.revBase !== undefined) {
    args.push(o.revBase);
    sql += `, $${args.length}::int`;
  }
  await entraComo(c, U_COMUM);
  await c.query("SAVEPOINT obrig_prod");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(`SELECT ${sql}) AS r`, args);
    await fechaPosicao(c);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT obrig_prod");
    return r.rows[0].r;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT obrig_prod");
    await c.query("RELEASE SAVEPOINT obrig_prod");
    throw e;
  }
}

/** Chama `salvar_grade_revenda` como o usuário comum (`authenticated`), num SAVEPOINT, com o `rev` atual do card (o Sheet manda o que carregou). */
export async function salvarGradeRevenda(c: Client, idCard: string, grades: unknown[]): Promise<void> {
  const rev = (await um<{ rev: number }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [idCard])).rev;
  await entraComo(c, U_COMUM);
  await c.query("SAVEPOINT obrig_grade");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    await c.query("SELECT public.salvar_grade_revenda($1::uuid, $2::jsonb, $3::int)", [idCard, JSON.stringify(grades), rev]);
    await fechaPosicao(c);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT obrig_grade");
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT obrig_grade");
    await c.query("RELEASE SAVEPOINT obrig_grade");
    throw e;
  }
}

// ─────────────────────────────── helpers da Task 3C (M.O., BOM, equipe e portas de criação) ───────────────────────────────
/** O usuário comum passa a ver custos do Planejamento (a M.O. exige editar o Planejamento E ver custos; sem isso toda chamada dá 42501 mao_obra_sem_permissao). */
export async function darVerCustos(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query("DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = 'criacao_planejamento:custos'", [U_COMUM]);
    await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_planejamento:custos', true, false)", [U_COMUM, T]);
  });
}

/**
 * Chama UMA RPC como `authenticated` (usuário comum ou super admin) num SAVEPOINT: a recusa volta ao savepoint (a txn do teste segue) e o erro do banco sobe.
 * `sql` é a expressão da chamada com `$n` (ex.: `public.salvar_modelo_bom($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, NULL::int)`).
 */
export async function rpc(c: Client, sql: string, args: unknown[], como: "comum" | "super" = "comum"): Promise<any> {
  await entraComo(c, como === "super" ? U_SUPER : U_COMUM);
  await c.query("SAVEPOINT obrig_rpc");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(`SELECT ${sql} AS r`, args);
    await fechaPosicao(c);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT obrig_rpc");
    return r.rows[0].r;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT obrig_rpc");
    await c.query("RELEASE SAVEPOINT obrig_rpc");
    throw e;
  }
}
type Como = "comum" | "super";
export const salvarBom = (c: Client, id: string, b: { tecidos?: unknown[]; aviamentos?: unknown[]; grades?: unknown[] }, como: Como = "comum") =>
  rpc(c, "public.salvar_modelo_bom($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, NULL::int)", [id, JSON.stringify(b.tecidos ?? []), JSON.stringify(b.aviamentos ?? []), JSON.stringify(b.grades ?? [])], como);
export const salvarEquipe = (c: Client, id: string, linhas: unknown[], como: Como = "comum") => rpc(c, "public.salvar_colaboradores_iniciais($1::uuid, $2::jsonb)", [id, JSON.stringify(linhas)], como);
export const salvarMo = (c: Client, id: string, linhas: unknown[], como: Como = "comum") => rpc(c, "public.salvar_modelo_servico_mo($1::uuid, $2::jsonb)", [id, JSON.stringify(linhas)], como);
export const salvarMoInicial = (c: Client, id: string, linhas: unknown[], como: Como = "comum") => rpc(c, "public.salvar_modelo_servico_mo_inicial($1::uuid, $2::jsonb)", [id, JSON.stringify(linhas)], como);
export const salvarInsumosIniciais = (c: Client, id: string, linhas: unknown[], como: Como = "comum") => rpc(c, "public.salvar_insumos_iniciais($1::uuid, $2::jsonb)", [id, JSON.stringify(linhas)], como);
export const salvarGradeRevendaInicial = (c: Client, id: string, grades: unknown[], como: Como = "comum") =>
  rpc(c, "public.salvar_grade_revenda_inicial($1::uuid, $2::jsonb, NULL::int)", [id, JSON.stringify(grades)], como);

/** Os blocos da porta do Duplicar (os mesmos 11 argumentos do Salvar do núcleo; o que não vem é NULL). */
export interface BlocosPorta { header?: unknown; rev?: number | null; bom?: unknown; etiquetas?: unknown; cad?: unknown; mo?: unknown; gradeRevenda?: unknown; revisao?: unknown; flags?: unknown; colaboradores?: unknown }
export const portaDuplicar = (c: Client, id: string, b: BlocosPorta = {}, como: Como = "comum") =>
  rpc(
    c,
    "public.salvar_card_planejamento_inicial($1::uuid, $2::jsonb, $3::int, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb)",
    [id, j(b.header), b.rev ?? null, j(b.bom), j(b.etiquetas), j(b.cad), j(b.mo), j(b.gradeRevenda), j(b.revisao), j(b.flags), j(b.colaboradores)],
    como,
  );

/** Uma linha de serviço (M.O.) da loja de teste, ativa. */
export async function criarServico(c: Client, nome = "ITEST OBR servico"): Promise<string> {
  await entraComo(c, U_SUPER);
  return (await um<{ id: string }>(c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome, ativo) VALUES ($1, $2, true) RETURNING id", [T, nome])).id;
}
