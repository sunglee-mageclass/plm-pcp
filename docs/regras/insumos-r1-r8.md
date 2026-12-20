# Urgentes R1–R8: insumo por tamanho, insumos padrão, extrato, M.O. com fornecedor

> Leia ao mexer em: `etiquetas.tamanho_vinculado`, insumos padrão, ida/volta e testes R1–R8.

## Urgentes R1–R8 (out/2026; plano/relatórios/kit em `.superpowers/sdd/2026-10-05-urgentes/`; branch `camada/lote`)

Pedidos urgentes do dono (05/out; spec `spec.md`, plano `plan-a.md` = R1–R3, `plan-b.md` = R4–R8, decisões em `progress.md`). **Kit por
migration (o que faz, travas, hora, Passo 0 em SQL só-leitura, pós-ida, volta, drops): `kit-a.md` (R1–R3) e `kit-b.md` (R4–R8) NA MESMA
PASTA, fora do git** (junto com geradores `mig/gerar-a1|a2|a3|b.mjs`, `md5-*.txt` e `mig/<bloco>/{antes,depois}`). Cada regra de negócio mora
no bloco que ela altera (R1 → "Cadastro › Insumos" + inv. 15; R2 → `config-da-loja.md` + abaixo; R3 → inv. 4; R4/R5 → inv. 8;
R6/R7 → `servicos-mao-de-obra-pcp.md` + "Sheet do Dev" (`planejamento-sheet.md`); R8 → inv. 14); aqui só o mapa de ida/volta.

- **R1** insumo vinculado a UM tamanho (`170000` colunas+helpers, `170500` correção única do legado, `171000` consumidores, `172000` fila da
  grade, `173000` custo real); **R2** insumos padrão da loja (`174000` coluna + `salvar_config_loja`, `175000` criação do card);
  **R3** extrato de estoque (`176000` `estoque_mov_log`, `177000` RPCs, `178000` índice); **R4** M.O. com fornecedor + blocos de Serviços
  (`180000`, `181000`); **R5** previsão da peça de foto (`185000`); **R6** campos fora do PCP › Serviços e **R7** card do Dev abre o Sheet do
  Planejamento (SÓ front); **R8** título das sublinhas (`190000` regra, `191000` reprocesso). Todas `20261103…`; cada uma com `_down`
  NEUTRO (sem DROP) e `_down_drop` separado em `supabase/rollback/`; geradas por troca de texto exata sobre o `pg_get_functiondef` vivo com
  guarda md5 antes/depois (o gerador PARA se o vivo divergir).
- **Ida (banco ANTES do site; RODA DEPOIS do deploy único — P-322 A; P-329 A: onda 1 = R1–R8 logo depois dele, R9 só depois em ramo
  próprio):** `170000 → 170500 → 171000 → 172000 → 173000 → 174000 → 175000 → 176000 → 177000 → 178000 → 180000 → 181000 → 185000 → 190000
  → 191000` → SITE. Nenhuma toca auth/storage/realtime na ida (medido, supautils carregado). **Horário calmo** (pegam trava de tabela):
  `170000` (AccessExclusive `etiquetas`, ~20 ms), `172000` (ShareRowExclusive `modelo_grades`: bloqueia ESCRITA de grade ≤1,5 s),
  **`174000` (AccessExclusive `tenant_config`, ~8 ms: TODA checagem de RLS/`tenant_module_enabled` lê esta tabela — fila de ≤1,5 s no app
  inteiro; laço de 3 tentativas)**, `176000` (ShareRowExclusive `cad_aviamentos`/`cad_etiquetas`), `178000` (CONCURRENTLY: espera
  transação aberta; `lock_timeout 60s`, `statement_timeout 15min`; rodar o Passo 0 `supabase/consultas/urg_r3_178000_passo0.sql` e conferir
  `indisvalid`), `180000` (AccessExclusive `modelo_servico_mo` + ShareRowExclusive `empresas`), `181000`/`185000` (AccessExclusive
  `producao_terceirizados`; mesma janela), `191000` (LOCK EXCLUSIVE `integracao_produtos`/`integracao_linhas`, `lock_timeout 500ms`) e a
  CORREÇÃO do `170500` (ShareLock `variantes_etiqueta`, ~25 ms). **55P03 (ou 40P01) = nada mudou, rodar o arquivo de novo — e a reexecução
  também em horário calmo.** `171000`/`173000`/`175000`/`177000`/`190000` = só catálogo. `178000` é arquivo SOZINHO, fora de txn
  (`psql -v ON_ERROR_STOP=1 -f`, nunca `-1`). `181000` EXIGE a `180000`; `172000` exige a `171000` viva; `191000` exige a `190000`.
- **Volta (LIFO pela aplicação):** SITE → `191000_down` → `190000_down` → `185000_down` → `181000_down` → `180000_down` → `178000_down`
  (no-op) → `177000_down` (no-op) → `176000_down` (neutraliza o gatilho) → `175000_down` → `174000_down` (devolve o texto 2d43c259;
  a coluna FICA) → `173000_down` → `172000_down` (neutraliza; sem trava) → `171000_down` → `170500_down` → `170000_down` (no-op) →
  inversos do deploy único. **`_down_drop` (opcionais, DEPOIS de todos os `_down`, SITE já voltado, horário calmo, LIFO):** `191000` →
  `190000` → `185000` → `181000` → `180000` → `178000` (`DROP INDEX CONCURRENTLY`, fora de txn) → `177000` (só catálogo) → `176000` →
  `175000` → `174000` → `172000` → `170500` → `170000`. Travas dos drops: `172000` e `176000` (DROP TRIGGER) prendem **~23 tabelas de
  auth/storage/realtime até o COMMIT** (supautils); `174000` AccessExclusive `tenant_config`; `170000` `etiquetas`; `180000` `modelo_servico_mo`
  + `empresas`; `181000`/`185000` `producao_terceirizados`. Ordem entre drops: **`177000_down_drop` ANTES dos `_down_drop` da `170000` e da
  Modularidade `20261103100000`** (os `_core` do extrato citam `_insumo_pecas…`/`_exige_modulos`) **e ANTES do `171000_down` se o SITE novo
  estiver no ar** (senão o Histórico de insumo vinculado da revenda mostra "não confere"); `176000_down_drop` recusa sozinho enquanto o
  extrato existir; `181000_down_drop` antes do `180000_down_drop` e do Mod `100000_down_drop`; `175000_down_drop` antes do `174000_down_drop`
  (e do S3a `20261101100000_down_drop`/Mod `100000_down_drop`, que recusam enquanto a RPC viva citar `_seg_exige_pagina`/`_exige_modulos`);
  `172000_down_drop` antes do `170000_down_drop` (este recusa com QUALQUER função citando `tamanho_vinculado`/helpers, e com vínculo gravado
  exige `SET LOCAL app.confirmo_apagar_vinculo_tamanho='sim'`). Dados só caem com GUC: `app.confirmo_apagar_insumos_padrao` (174000),
  `app.confirmo_apagar_backup_tamanho_legado` (170500), `app.confirmo_apagar_estoque_mov_log` (176000, a TABELA; sem ela fica).
- **Inversos ANTIGOS que RECUSAM (md5) com o lote vivo — desfazer o nosso antes:** com a `171000`: `20261019300000_down`/`_down_neutraliza`
  (`fn_custo_fila_preco`), `20261026300000_down` (`_estoque_etiqueta_core`) e reaplicar as idas `20261019300000`/`20261019310000`/
  `20261026300000`; ⚠️ **`_custo_backfill_rodar` (P-166, correção única do custo) recusa com a `171000` viva — se ainda tiver de rodar,
  rode ANTES**. Com a `173000`: `20261026200000_down` (`_custo_unitario_modelos_core` 4bf2770e) e reaplicar `20261026200000`/
  `20261028200000` (o `20261028200000_down` da L8 NÃO recusa). Com a `174000`: `20261027130000_down` (`salvar_config_loja` 2d43c259) e
  reaplicar `20261027110000`/`130000`. Com a `175000`: `20261014100000_down` (`_plan_tecido_criar_card_core` fceac02c) e
  `20261101190000_down` (S3d, `importar_modelo_linha` db0c3dcb) e reaplicar essas idas + a `20261019300000`. Com a `180000`:
  `20261019110000_down` (`enforce_servico_mo_aprovacao` a2115ce0); o `180000_down` recusa com a `181000` viva. Com a `181000`: S1
  `20261031120000_down` (`_enviar_modelo_para_cad_core` bf28796b), S3c `20261101160000_down` (`excluir_cad` ba41974b) e a L3
  `20261027100000_down`. Com a `185000`: Camada `20261103160000_down` (`salvar_terceirizados` fe253087; recusa provada) — atrás dele S3b
  `20261101130000_down` e `20261023100000_down`. Com a `190000`: I3b `20261030110000_down`, R14 `20261024200000_down` e reaplicar as idas da
  I3b/I3c; **I3a `100000_down` NÃO recusa** (só a LIFO protege). Regerar a `171000` ⇒ regerar a `172000` (a guarda exige `_custo_calcular`
  d10bf139). Quem nenhum inverso guarda: `_receber_oc_p_acabado_core`, `177000`, `176000`.
- **Correções únicas:** (1) **`170500` — tamanho LEGADO do insumo (P-305 A + P-307 B):** a migration só cria `_urg_r1_tamanho_legado_lista()`/
  `_rodar()` e o backup `_bkp_urg_r1_tamanho_legado` (NÃO liga nada sozinha). A coluna legada `etiquetas.tamanho` (18 insumos da Ave Rara
  no formato da grade, "34|PPP"…) é ligada a `tamanho_vinculado` SÓ item a item, com a **LISTA APROVADA pelo dono** (prévia
  `supabase/consultas/urg_r1_tamanho_legado_previa.sql` → `hash_lista`/`n`; regras: valor ∈ `tamanhos_grade` da loja, insumo sem variante
  com tamanho, número/sigla do NOME bate; aprovação pode ser PARCIAL), em `BEGIN; SET LOCAL app.confirmo_tamanho_legado='sim'; SELECT
  public._urg_r1_tamanho_legado_rodar('<array jsonb>', '<hash>', <n>); COMMIT;` — **rodar a prévia e a correção no MESMO passo** (o hash
  inclui nome e nº de modelos; `lista_mudou` não grava nada). Idempotente: 2ª rodada = 0 ligados (`ja_corrigido_antes`/`ja_vinculado`; o que
  a pessoa desligou depois não é religado); `_down` devolve só o que ainda é o "depois" e relata o que a pessoa mudou. **Rodando DEPOIS da
  `171000`, o gatilho enfileira o custo dos cards internos NÃO cortados que usam os insumos ligados (cópia: 106 modelos, 0 cortados)** →
  Passo 0 conta `custo_recalculo_fila` e os cortados. A prévia mostra POR INSUMO os modelos que cairiam a 0 peças (grade com total e sem
  células: cópia 23 pares/12 modelos, ex. SAIA MARY, VESTIDO BEATRIX). (2) **`191000` — reprocesso R8** (automático na ida; ver inv. 14).
  Nenhuma outra migration do lote muda valor gravado (a `175000`/`177000` só criam função; a `176000` começa com o log vazio).
- **Dados que NÃO voltam sozinhos:** vínculos de tamanho e listas de insumos padrão gravados (colunas inertes); custo previsto recalculado
  pela regra nova (fica até a próxima edição do card); `cad_etiquetas` regravado/materializado; linhas do `estoque_mov_log`; `empresa_id`/
  `mo_linha_id`/`peca_foto_previsao` e os blocos de Serviços criados da M.O.; backups `_bkp_urg_r1_tamanho_legado` e `_bkp_r8_titulo_sublinha`.
- **Site velho + banco novo: inofensivo** (colunas novas ignoradas; nenhuma RPC antiga mudou de assinatura; `empresa_id`/`peca_foto_previsao`
  ausentes = mantêm). **Site novo + banco velho: QUEBRA** (cadastro de insumo grava `tamanho_vinculado`; Histórico, Insumos padrão,
  fornecedor da M.O. e previsão da peça de foto chamam RPC/coluna que não existe) ⇒ banco ANTES do site. Aba aberta antes do deploy:
  RECARREGAR (a aba velha do PCP mantém a previsão porque não manda a chave; Config da Loja velha não manda `insumos_padrao` — nada se perde,
  CAS por coluna).
- **R2 — onde os insumos padrão entram (P-306 B; SÓ origem INTERNO; produto existente não muda):** (a) "+ Novo" do Planejamento: a seção
  "Insumos" (sem número, entre Tecidos e Mão de obra) nasce pré-preenchida com a lista da loja como RASCUNHO (não acende "não salvo"); o 1º
  Salvar grava via `salvar_insumos_iniciais(_modelo_id, _linhas)` logo após o INSERT (DEFINER; só card interno SEM nenhum insumo; ≤20 linhas,
  consumo 0..9999 ≤4 casas, `loss_percent` 0..100 ≤2 casas opcional (desde o 64º, ausente ou JSON null = o "% Loss padrão" da loja — 410000; antes null = 0); portão `_seg_exige_pagina('criacao_planejamento','criacao_desenvolvimento')`;
  nunca apaga); falha de rede ao carregar a lista TRAVA o Salvar ("Tentar de novo", P-57); falha da RPC deixa o card criado e o toast nomeia
  o passo (`etapaFalha="insumos"`, `criacao-card-passos.ts`). (b) "Criar vários cards": `insert(…).select("id")` + 1 RPC por card (falha de
  um não para os outros; 1 toast). (c) Plan. Tecido "Criar card(s)" e Importar (planilha, ramo `criado`): `_plan_tecido_criar_card_core` e
  `importar_modelo_linha` chamam o helper `_insumos_padrao_aplicar(modelo)` (RE-VALIDA a lista crua: insumo de outra loja/apagado, consumo
  inválido, par repetido → ignora; cor que não é variante do insumo → sem cor; ≤20; 3 SELECTs sem subtransação quando vazia; **NUNCA derruba a
  criação** — EXCEPTION vira WARNING ASCII e 0). Espelho TS `normalizarInsumosPadraoParaCard` (`insumos-padrao-normalizadores.ts`) ⇄ SQL,
  fixture `CASOS_APLICAR` (18 casos; `urg-a2-insumos-aplicar-casos.test.ts`). **NÃO recebem:** Duplicar/Nova versão (copiam o BOM da origem),
  Replicar do Plan. Tecido, Revenda/Importado, `criar_card_simulacao` (RPC morta) e a confirmação do OTB (`otb_confirmar*` só muda
  `colecoes.status` desde jul/2026 — "grava junto da criação" não tem caminho). Órfão (insumo apagado, cor que saiu do insumo, `reset_loja`
  mantém `tenant_config`) = ignorado no prefill (aviso âmbar com a contagem) e "Insumo removido" na Config.
- **R3 front:** Histórico por item nas 3 abas (inv. 4); `sem_permissao_ver:` traduzido em `mensagemSegS3`. **R6/R7:** só front (descritos no mapa
  de rotas e em "Sheet do Dev"); sem migration. **R8 front:** `titulo` da filha só leitura + "i"; Manual da API usa `tituloSublinha`.
- **Testes/harness:** ganchos `URG_A_TXN=1` (plan-a) e `URGB_TXN=1` (plan-b) em `tests/integration/db.ts`, cadeia LIFO camada → urg-a → urgb
  (`urg-a-helpers.ts`, `urgb-helpers.ts`; `md5UrgASucessor`/`md5UrgbSucessor` — pino antigo aceita o SUCESSOR, nunca trocar número à mão;
  `dropUrgAExtratoSePreciso`/`dropUrgbSePreciso` antes dos `_down_drop` de Mod/170000). `tests/integration/urg-a-dados.ts` é GERADO: a seção
  R3 fica DEPOIS de `URG_A_JSON_FIM` — rodar o `gerar-a1.mjs` de novo a APAGA (re-rodar `gerar-a3.mjs`). Testes R1 não dependem de vínculo
  pré-existente (`zeraVinculosTamanhoNaTxn`, só dentro da txn revertida: a QA no navegador grava vínculos na cópia). Teste de trava mede por
  DIFERENÇA de `pg_locks`. Cópia local: suíte de integração só com a cópia QUIETA (suítes simultâneas dão 55P03/40P01 falsos).
- **Avisos ao dono (ao ligar/deploy):** cards em curso — o 1º Salvar do Sheet num CAD ainda não enviado ao PCP regrava os insumos vinculados;
  card cortado fica com o previsto cheio (congelado, A4); grade com total e SEM células → insumo vinculado vai a 0 + aviso (não é bug);
  num integrável v=4 mudar o título acende `titulo` e `sublinhas`; aprovar a M.O. passa a esperar (ms) um Salvar do PCP aberto no mesmo card.
