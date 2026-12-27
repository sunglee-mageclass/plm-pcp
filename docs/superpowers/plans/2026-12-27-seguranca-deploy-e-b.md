# Segurança do Deploy E, parte (b) — Plano de construção

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: `superpowers:subagent-driven-development` (recomendada) ou `superpowers:executing-plans`, tarefa a tarefa. Os passos usam caixas (`- [ ]`).

**Objetivo:** fechar os furos confirmados no levantamento de 27/dez sem mudar o que a pessoa vê: backups sem cadeado, cadastro de outra loja em card/produto, card excluído com produto em pedido de compra, vínculo produto ↔ card por UPDATE direto e presença ao vivo aberta a qualquer loja.

**Arquitetura:** tudo que é regra mora no banco, em gatilho ou RPC (a tela só evita oferecer o que o banco recusaria). Três gatilhos novos pequenos em vez de redefinir núcleos fixados por md5; uma RPC "criar e ligar" que troca os 2 passos da tela por 1 transação; o REVOKE do UPDATE direto é uma CHAVE ligada depois do site; a presença passa a canais privados com policy por loja em `realtime.messages`, com o tópico montado num lugar só.

**Stack:** Postgres (plpgsql; migrations 100% ASCII, `BEGIN … COMMIT`, idempotentes; corpo de função existente gerado do texto VIVO com guarda de md5), Supabase Realtime (Authorization), Vitest (integração na cópia local + unit), React + TanStack Query.

**Autoridade:** `.superpowers/sdd/2026-12-27-seguranca-b/progress.md` (decisões do dono e rulings) e os 3 relatórios em `levantamento/` (L1, L2, L3). Quem executa lê o ledger, a tarefa e as regras que a tarefa cita.

**Worktree / branch:** `deploy-e` (`deploy-e/integra`, base `7feb9eb4`). Banco: cópia local com a `20261231999760` viva (última migration; conferido em `supabase/migrations/`).

---

## Decisões do dono e rulings (valem como requisito)

- **Dono, 27/dez 10h24:** excluir card cujo produto está numa OC = BLOQUEAR. Texto exato: "Este card tem produto em pedido de compra (OC nº <n>). Para excluir o card, tire antes o produto da OC." Vale OC encomendada e recebida.
- **Continuam valendo (NÃO reperguntar, NÃO trancar):** P-230 = D1 A (custo/preço escondido na tela, não trancado no banco) e P-231 = D2 A (leitura por RLS de loja/módulo). Parcelas legíveis sem a página Financeiro entram em D2 A. O plano só registra o tamanho medido.
- **Rulings do ledger:** (1) `_bkp_*` com ENABLE RLS sem policy, DROP só na faxina; (2) presença em canais privados, nome vindo do banco, canal da Identidade só super admin, sem e-mail de reserva, provar ponta a ponta antes de propor desligar "Allow public access"; (3) produto em OC não liga a card Interno, e produto ligado a card Interno não entra em OC (os dois lados, obrigatório na Tarefa 6, R-8); (4) ligar produto ao card só por RPC "criar e ligar"; (5) checagem de loja por FK nas 5 tabelas + as 3 funções que leem cadastro; (6) Auditoria: só texto; (7) `.gitignore` cobre `.env.*`; (8) produção desconhecida vai para o Passo 0.
- **Dono, 27/dez (carry 3):** A, BLOQUEAR a exclusão do PRODUTO (Acabado e Importado) enquanto ele tiver grade real (recebido ou CQ confirmado), mesmo sem OC. É a regra "a grade real manda", a mesma que já bloqueia a troca de origem. A Tarefa 12 é obrigatória.

## Rulings deste plano (o coordenador pode corrigir)

- **R-1 (item 2, "recusa nos `_core`"):** a recusa de cor, apelido, grupo, categoria, empresa e coleção de outra loja nas RPCs `salvar_produto_acabado`/`_importado` é entregue pelo gatilho de loja (que dispara dentro do núcleo e desfaz a transação inteira), NÃO por redefinir os 2 núcleos. Motivo medido: os núcleos não leem esses cadastros antes da primeira gravação (só `categorias_tecido`, `materiais_aviamento` e `linhas`, que já conferem loja) e são fixados por md5 em 7 lugares pela E2. O teste prova a recusa campo a campo PELA RPC.
- **R-2 (item 3, cascata):** o gatilho novo recusa todo DELETE de card com JWT, super admin inclusive, como o do Lacrado. Sem JWT passa. Não há cascata de OC de PRODUTO a decidir: o item da OC aponta para o produto, `produtos_*.modelo_id` é SET NULL e as 15 FKs que saem de `modelos` são NO ACTION/SET NULL (medido); excluir coleção já recusa `colecao_com_cards`, e o reset/exclusão de loja roda em `session_replication_role = replica` (gatilho não dispara). As 24 FKs que ENTRAM em `modelos` com CASCADE (filhas do card) apagam junto, como sempre; uma delas é `modelo_tecido_oc_links` (vínculo do TECIDO com OC: dúvida 9). Fica escrito no cabeçalho da migration e em `lacrado.md`.
- **R-3 (item 4, como tirar o UPDATE direto):** na cópia, `authenticated` NÃO tem UPDATE na tabela dos produtos; tem só por coluna (`attacl` de `modelo_id` e `mix_id`). Então `REVOKE UPDATE (modelo_id)` vale. A migration confere o formato antes (se achar UPDATE de tabela, converte: revoga o da tabela e regranteia por coluna todas menos `modelo_id`, só nas colunas que a pessoa já podia) e prova depois com `has_column_privilege` e um UPDATE real.
- **R-4 (item 4, ordem):** o REVOKE é a `999809`, uma CHAVE aplicada DEPOIS do site novo conferido (como a 690000 e a 450000). Motivo: o site antigo e as abas abertas ligam por UPDATE direto; com a coluna revogada o produto novo ficaria sem card. Na volta, o `_down` dela sai ANTES do site.
- **R-5 (item 6, dois canais):** `useColabRegistro` passa a abrir DOIS canais: o de dados (`postgres_changes`, como hoje) e o de presença (privado). Se a presença falhar, o aviso ao vivo de mudança alheia continua. Os canais de dados só viram privados neste deploy se a prova P5b da Tarefa 11 passar.
- **R-6 (item 5, onde mora):** a trava do carry 3 é um gatilho BEFORE DELETE nos produtos, não uma troca nos `_excluir_produto_*_core` (fixados por md5 em `urg-r13`). Fica numa migration só dela.
- **R-7 (numeração):** `20261231999800 … 999809`. A parte (e) usa números acima de `999809`, mas é aplicada ANTES da chave `999809`.
- **R-8 (I-4: card revenda com produto livre → Interno → produto entra em OC; ruling do ledger, agora NÃO condicional):** a revisão confirmou o caminho (nenhuma função solta o produto na troca de origem; `_fazer_pedido_*`, `_vincular_oc_*` e `_salvar_oc_*_itens_core` não olham a origem do card). O gatilho vai no ITEM da OC (a entrada do produto em pedido), na Tarefa 6, e NÃO na troca de origem: revenda → interno com produto LIVRE é regra testada da E2 (`e2-grade-card-produto.test.ts` ~468) e a tela a libera (`comprado.ts`, D1 (i): só com OC o comprado não volta a Interno); recusar a troca mudaria o que a pessoa vê. Custo: produto de card Interno não faz pedido (cópia: 0 produtos em card Interno) e o gatilho precisa travar o card (`FOR SHARE`; ver a Tarefa 6), porque o Fazer pedido não trava o card (medido). Alternativa da revisão: gatilho na troca para `interno` com produto ligado em qualquer estado: sem essa corrida e sem lock, mas muda a E2, a tela e o que a pessoa vê (dúvida 10).

## Global Constraints

- Banco só a cópia local (`postgresql://postgres:postgres@127.0.0.1:54422/postgres`); **nunca** `/tmp/dburl.txt`. Testes de integração com `DATABASE_URL` local fixo, caminho literal, um arquivo por vez. Vitest nunca sem caminho.
- RPC = wrapper + `_core`; `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` em todo `_core` e em toda função de gatilho nova. Pós-condição da migration confere `has_function_privilege` = falso para os três.
- `RAISE` só ASCII; a tela traduz em `src/lib/erro-mensagem.ts`. Nunca decidir "vazio" de `data ?? []` de consulta que pode falhar.
- Toda gravação importante deixa autor e hora na Auditoria (`auditoria.md`): o que grava pelo `fn_audit` da tabela não precisa de evento a mais; o teste confere o autor.
- Sem oráculo: id que não existe e id de outra loja dão a MESMA recusa; portão de permissão antes de qualquer busca.
- Migrations `20261231999800 … 999809`, cada uma com `_down` (FREIO: as funções viram passa-direto por `CREATE OR REPLACE`, sem trava de tabela) e, se cria objeto, `_down_drop` separado, que exige `SET app.confirmo_apagar_seg_b='sim'` (SET de sessão: `psql -v ON_ERROR_STOP=1 -c "SET …" -f arquivo`) e recusa enquanto outra função de `public` citar o objeto. ⚠️ O `_down_drop` varre o texto de TODAS as funções, comentários inclusive: comentário de função nova não cita nome de função, tabela ou coluna que ela não usa.
- Corpo de função EXISTENTE só pelo gerador `.superpowers/sdd/2026-12-27-seguranca-b/mig/gerar-segb.mjs` (molde: `.superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs`): md5 ANTES, trocas exatas 1×, md5 DEPOIS lido em transação revertida. Nunca editar corpo gerado à mão.
- `CREATE TRIGGER` em `modelos`, `produtos_*`, variantes e itens de OC (`ocs_p_acabado_itens`, `ocs_importado_itens`, na `999804`) pega SHARE ROW EXCLUSIVE; `DROP TRIGGER` pega ACCESS EXCLUSIVE. Toda migration com gatilho abre com `SET LOCAL lock_timeout = '3s'`. Teste que faz o ciclo `ida → _down → _down_drop → ida` para a prévia 5190 por instantes: rodar um por vez.
- **Processo A em cada tarefa de banco:** o passo 1 é "sondar o real" (gatilhos, chamadores, quem cria a linha), e a tarefa tem a linha "Como alguém fura esta trava?" com o teste que tenta furar.
- Commits: `git add -- <arq> && git commit --only -m "..." -- <arq>`; antes, `npm run build` e `npx tsc --noEmit 2>&1 | grep TS2304` vazio. Rodapé `Co-Authored-By` do executor.
- **LIFO cruzado com as outras partes do Deploy E:** função nova que cita objeto de outra frente faz o `_down_drop` daquela frente RECUSAR e quebra o ciclo de ida e volta dos testes dela. Cada tarefa lista o que cita; a (b) entra nos harnesses das frentes citadas (`aplicaE2`/`desfazE2SePreciso` em `tests/integration/e2-grade-helpers.ts`, o bloco "partes seguintes do Deploy E" de `obrig-helpers.ts`, `LOSSG_SUCESSORAS` em `lossg-helpers.ts`) para ser desfeita ANTES delas. Exceção: a `999802` só redefine funções que esses blocos não rastreiam (Regra da Tarefa 3, na Sondagem).
- RPC nova de módulo desligável segue `docs/regras/modulos-e-papeis.md`: portão `_exige_modulos(...)` e o dono acrescentado em `DONOS` do teste anti-drift (ler a seção T1 antes; comentário de função não cita o nome do portão). Quem usa só `tenant_module_enabled` (`criar_produto_no_card`) não entra em `DONOS` (Tarefa 6).
- Lista de "rodar também": a de cada tarefa é o mínimo. No passo 1 de toda tarefa de banco, derive o resto por `grep` em `tests/` (listas de gatilhos das 5 tabelas, listas de escritores da E2, funções executáveis por `authenticated`, pinos de privilégio de coluna: `has_column_privilege`, `column_privileges`, `attacl`) e rode cada arquivo achado.
- Manual (`src/lib/manual/conteudo/`) e `docs/regras/` junto (Tarefa 13).
- Modelos: Sonnet constrói; Opus (`equipe:revisor-forte`) revisa toda tarefa de banco/segurança e a revisão final; tarefa só de tela, `equipe:revisor-de-tarefa`.
- Fora de escopo: trancar custo/preço por coluna, policy de leitura de `parcelas`, senha (pedir a atual, admin da loja redefinir), storage, kits antigos, DROP das `_bkp_*`.

## Review Focus

1. **O REVOKE quebra testes de gatilho por UPDATE direto** (32 linhas, 15 arquivos) e pinos de privilégio de coluna (3 arquivos): destino de cada um na Tarefa 8; nenhuma asserção de gatilho é apagada.
2. **Ligar dentro de DEFINER desliga 2 guardas** (`trg_aaa_seg_pagina`, `trg_zz_obrig_trava_direta`): a RPC da Tarefa 6 as refaz, com teste.
3. **Gatilho de loja em `modelos` roda em todo Salvar:** custo zero sem FK mudada (`WHEN`); depois do portão de página, antes dos gatilhos que leem cadastro; as 3 colunas com gatilho próprio ficam fora dos pares (I-3).
4. **Corrida excluir card × "Fazer pedido"** e **trocar origem × "Fazer pedido"**: nunca sobra card apagado com item comitado, nem item de OC em card Interno.
5. **Presença fail-closed sem levar o aviso de mudança alheia** (R-5); a prova inclui "mesma loja ENTRA" e o canal público de mesmo nome (P2b).
6. **Cadeia de md5 de `fn_modelo_ref_auto`** (999700, 20261201110000, 20261027130000/140000): todo harness que aplica migration antiga chama `desfazSegB802SePreciso` (Tarefa 3).

---

## Sondagem do sistema real (cópia local, 27/dez; base das tarefas de banco)

**RLS:** 191 tabelas em `public`, 186 com RLS. As 5 sem (todas com o prefixo `_bkp_`): `_bkp_msm_dup_20261113`, `_bkp_vagas_fantasma_2026_11_09_ids`, `_bkp_vagas_fantasma_2026_11_09_materiais`, `_bkp_vagas_fantasma_2026_11_09_slots` e `_bkp_vagas_fantasma_2026_11_09_variantes`; todas com SELECT para `authenticated`. `_bkp_e2_grade_acerto` (da `999760`) já nasce com RLS e sem grants.

**FKs das 5 tabelas** (coluna única, alvo com `tenant_id`; nenhum alvo tem `tenant_id` nulo):
- `modelos` (15): `ano_id`→`anos`, `categoria_principal_id` e `categoria_secundaria_id`→`categorias_produto`, `colecao_id`→`colecoes`, `estilista_id`, `modelista_id`, `piloteiro1_id`, `piloteiro2_id`, `piloteiro3_id`→`colaboradores`, `linha_id`→`linhas`, `mes_id`→`meses`, `mix_id`→`colecao_mixes`, `modelo_base_id`→`modelos`, `subcategoria1_id`→`subcategorias1_produto`, `subcategoria2_id`→`subcategorias2_produto`.
- `produtos_acabados` e `produtos_importados` (12 cada): `categoria_id`, `categoria_tecido_id`, `colecao_id`, `empresa_id`, `grupo_id`, `linha_id`, `material_aviamento_id`, `mix_id`, `modelo_id`, `representante_id`, `subcategoria1_id`, `subcategoria2_id`.
- `produto_acabado_variantes` e `produto_importado_variantes` (3 cada): `cor_id`, `cor_apelido_id`, `produto_*_id`.
- Total 45 = **39 pares do gatilho genérico** (modelos 15; produtos 9 + 9; variantes 3 + 3) + **6 que já têm gatilho próprio de loja e ficam fora dos pares (I-3)**: `modelo_id` (`trg_pa_modelo_tenant`/`trg_pi_modelo_tenant`), `categoria_tecido_id` e `material_aviamento_id` (`trg_pa_cat_material_tenant`/`trg_pi_cat_material_tenant`), todos `BEFORE INSERT OR UPDATE OF <coluna>` (medido). `linha_id` é conferida só dentro dos 2 núcleos (fica nos pares). Linhas cruzadas hoje: 0 (L1); `tenant_id` dos alvos aceita nulo (medido).

**Gatilhos BEFORE em `modelos`, na ordem em que disparam (ordem alfabética do nome):** `set_tenant_id_trg` (INSERT) → `trg_aaa_seg_pagina` (I/U/D) → `trg_aab_lacrado_card_excluir` (D) → `trg_aab_lacrado_so_rpc` → `trg_aab_seg_fechamento` → `trg_aac_e2_origem_oc` → `trg_colab_rev` → `trg_etapas_pl_status_guard` → `trg_kanban_status_guard` → `trg_modelo_00_nasce_dev` (I) → `trg_modelo_custo_derivado` → `trg_modelo_markup_congela` (I/U) → `trg_modelo_mo_flag` → `trg_modelo_preco_venda_gate` → `trg_modelo_ref_auto` (I/U) → `trg_modelo_versao_congelar_captura` (D) → `trg_ncm_digitos` → `trg_zz_integracao_trava` / `_del` → `trg_zz_obrig_criacao_*`. Nos produtos: `set_tenant_id_trg` (I) → `trg_aaa_seg_pagina` (só U) → `trg_aab_lacrado_produto` / `_excluir` → `trg_aac_e2_card_um_produto` → `trg_aac_e2_vinculo_oc` (U) → … → `trg_pa_ref`/`trg_pi_ref` (I) → `trg_zz_integracao_trava`. Variantes: `set_tenant_id_trg`, `trg_aab_lacrado_var_antes`. Itens de OC (`ocs_p_acabado_itens`, `ocs_importado_itens`): `trg_aab_lacrado_pedido` (I/U/D) → `trg_ocpa_item_produto_unico`/`trg_oci_item_produto_unico` → `trg_ocpa_item_tenant`/`trg_oci_item_tenant` (os 2 últimos em `INSERT`/`UPDATE OF` produto, oc, tenant); o gatilho novo da Tarefa 6 (`trg_aad_…`) cai entre o Lacrado e esses.

**Quem lê cadastro por id sem filtrar loja:** `fn_modelo_markup_congela()` (DEFINER; 2 leituras de `linhas.markup`), `fn_modelo_ref_auto()` (DEFINER; `categorias_produto` e `subcategorias1_produto`), `_ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid)` (INVOKER; já recebe `_tenant`; 4 leituras de nome: grupo, categoria, sub1, sub2). Chamam `_ref_montar_sigla`: `fn_modelo_ref_auto`, `fn_modelo_nasce_desenvolvimento`, `fn_produto_acabado_ref`, `fn_produto_importado_ref`, `_regerar_ref_calcular`.

**Quem apaga card:** só DELETE direto das 3 telas (`PlanejamentoDetail.tsx:1716`, `criacao.planejamento.tsx:260` via `excluirCardsEmLote`, `plan-tecido/ModelCard.tsx:494`); em `pg_proc` só `otb_excluir_colecao` cita o DELETE (em comentário). O item da OC aponta para o PRODUTO; `fn_lacrado_card_excluir` é o molde.

**`modelo_id` dos produtos:** `relacl` = `authenticated=r`; `attacl` de `modelo_id` e de `mix_id` = `authenticated=w`. Gravam `modelo_id` em função (DEFINER, sem EXECUTE para `authenticated`): `_criar_card_produto_*_core` e `_replicar_produtos_*_core`. No `src/`, o único UPDATE é `produto-sem-card.ts:63` (`ligarProdutoNovoAoCard`), chamado por `usePlanejamentoSave.ts` e `useRevendaPlanejamento.ts`; nenhum `modelo_id: null`. `mix_id` é gravado direto pelos Sheets do PA e do PI (fica).

**Guardas que saem dentro de DEFINER:** `fn_seg_pagina_produtos_acabados` (exige EDITAR `criacao_produto_acabado` OU `criacao_planejamento`) e `fn_obrig_trava_direta` começam com `IF current_user NOT IN ('authenticated','anon') THEN RETURN`. Módulo, `_seg_exige_pagina` e `_obrig_antes`/`_obrig_depois` moram no WRAPPER `salvar_produto_*`, não no núcleo. `_grade_comprado_vinculo_trava` sai cedo com `OLD.modelo_id` nulo (não cobre ligar).

**Realtime:** `realtime.messages` existe, RLS ligada, dono `supabase_realtime_admin`, 0 policies no esquema `realtime`; `authenticated` e `anon` têm SELECT/INSERT de tabela nela; `_realtime.tenants` tem `private_only`. `get_user_tenant_id()` e `is_super_admin()` são executáveis por `authenticated`, não por `anon`. `users`: leitura da própria loja, ou tudo para super admin (o nome de um super admin de outra loja NÃO é legível por RLS). 5 chamadas `supabase.channel(` em `src/`: `useColabRegistro.ts:99`, `useColabPresencaPagina.ts:75`, `useCursoresAoVivo.ts:103`, `useRealtimeInvalidation.ts:50`, `integracao/useIntegracao.ts:244`; os 3 hooks de presença dividem a queryKey `["colab-meu-nome", user.id]`. Lojas descartáveis: `Loja Debugger 64-A/64-C/64-D` e `Loja Teste` (a Ave Rara é a da prévia do dono: nunca em prova de Realtime).

**md5 vivos (ANTES) e quem os fixa:**

| Função | md5 ANTES | Fixado em |
|---|---|---|
| `fn_modelo_markup_congela()` | `0bff70c5a8911ebf0cc9dc3ce829d3ad` | só `supabase/migrations/20261019300000_custo_previsto_servidor.sql:90` (como `dep`; grep de 27/dez). Quem REAPLICAR essa migration (`integracao-helpers.ts`, `ncm-helpers.ts`, `custo-previsto-*.test.ts`: a lista sai do grep da Tarefa 3) precisa da 802 desfeita antes |
| `fn_modelo_ref_auto()` | `6d68b20b0e5086a9a9dc0c87a8b42c69` | `20261231999700_card_nasce_desenvolvimento.sql` (guarda, linha 67, e pós-condição, linha 864), `20261201110000_regerar_ref_card.sql:36`, `20261027130000` e `20261027140000` (ida e `_down`), `supabase/consultas/regerar_passo0.sql`, `tests/integration/regerar-ref-card.test.ts:368,376`, `tests/integration/card-nasce-desenvolvimento.test.ts:32` (`refAutoFixo`, usado em 78 e 116, dentro do ciclo da 999700; a `garantirIda` reaplica a 999700 em todo teste do arquivo e a guarda da linha 67 recusa md5 diferente), `tests/integration/leves-l3.test.ts:82` (loop da linha 304; o ciclo aplica os `_down` de `20261027130000`/`140000`) |
| `_ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid)` | `8b6ec6bb734dffef19bdc7dd5b5622be` | ninguém (grep de 27/dez: 0 ocorrências em `tests/`, `supabase/` e `src/`) |
| `_grade_comprado_vinculo_trava()` | `b52bda423fc26cc22337a380425f9b1f` | `999755` e o `_down_drop` dela, `e2_grade_passo0.sql`, `e2-grade-helpers.ts` (NÃO redefinir) |
| `_salvar_produto_acabado_core(uuid,jsonb,jsonb)` / `_importado_core(uuid,jsonb,jsonb,jsonb)` | `56b69738…` / `bed58cba…` | `999720` + `_down`, `e2_grade_passo0.sql`, `e2-grade-helpers.ts`, `e2-grade-produto-card.test.ts`, `lossg-helpers.ts` (NÃO redefinir, R-1) |
| `_excluir_produto_acabado_core(uuid)` / `_importado_core(uuid)` | `d70fee66…` / `44472997…` | `20261105100000` (+ `_down`), `urg-r13-helpers.ts` (NÃO redefinir, R-6) |

Regra para a Tarefa 3 (a única que redefine função existente; I-1): (1) o pino que só LÊ o estado vivo aceita ANTES **ou** DEPOIS (constante `SEGB802_MD5` de `seg-b-helpers.ts`); (2) todo harness ou teste que APLICA migration ou `_down` da coluna "Fixado em" chama antes `desfazSegB802SePreciso(c)` (aplica a `999802_down` dentro da transação do teste, que é revertida; sem efeito se a 802 não estiver viva); (3) a 999802 NÃO entra em `LOSSG_SUCESSORAS` nem em `SUCESSORAS_POS_OBRIG`: esses blocos só desfazem quem redefine `salvar_config_loja` ou função que eles rastreiam, e a 802 não redefine nenhuma; (4) os `_down` antigos da coluna "Fixado em" passam a RECUSAR com a 999802 viva (anotar na Tarefa 13).

---

## Estrutura de arquivos

- `supabase/migrations/20261231999800_seg_b_rls_bkp.sql`, `999801_seg_b_loja_fk.sql`, `999802_seg_b_loja_leituras.sql`, `999803_seg_b_card_com_oc.sql`, `999804_seg_b_criar_e_ligar.sql`, `999805_seg_b_presenca_privada.sql`, `999807_seg_b_produto_grade_real.sql`, `999809_seg_b_vinculo_so_rpc.sql` (chave) + `supabase/rollback/<mesmo nome>_down.sql` e `_down_drop.sql` onde indicado.
- `.superpowers/sdd/2026-12-27-seguranca-b/mig/gerar-segb.mjs` (só o alvo 802).
- `tests/integration/seg-b-helpers.ts` — palco transacional (2 lojas descartáveis, admin e usuário comum de cada, card revenda com produto e OC, `comoUsuario(c, id, fn)`), `aplicaSegB`/`desfazSegBSePreciso`, `comVinculoDireto` (só casos de gatilho), `desfazSegB802SePreciso`/`SEGB802_MD5` (Tarefa 3), `segbChaveViva` (Tarefa 8), `exigeParticaoRealtimeHoje` (Tarefa 9).
- `tests/integration/seg-b-<tema>.test.ts` — um por tarefa de banco.
- `src/lib/realtime/topico.ts`, `src/hooks/useNomesColab.ts` — interface da presença (a parte (e) usa).
- `supabase/consultas/seg_b_passo0.sql` — Passo 0.

---

### Task 1: `_bkp_*` com RLS e anti-drift "toda tabela tem RLS" (`999800`)

**Modelo:** Sonnet constrói; Opus revisa.
**Arquivos:** criar `supabase/migrations/20261231999800_seg_b_rls_bkp.sql`, `supabase/rollback/20261231999800_seg_b_rls_bkp_down.sql` (só comentário: a volta NÃO reabre tabela); criar `tests/integration/seg-b-helpers.ts`, `tests/integration/seg-b-rls-todas.test.ts`; editar `supabase/consultas/etapas_pl_passo3_limpar_dup_mo.sql`.

**Interfaces — Produz:** nenhuma função. A migration: (a) laço em `pg_class` de `public`, `relkind IN ('r','p')`, `relname LIKE '\_bkp\_%'`, `NOT relrowsecurity` → `ALTER TABLE … ENABLE ROW LEVEL SECURITY` (por padrão, não por 5 nomes: a produção é desconhecida; tabela ausente não é erro); (b) pós-condição: nenhuma tabela de `public` sem RLS; se sobrar alguma que não é `_bkp_`, `RAISE 'segb800_tabela_sem_rls: <lista>'` (a migration não tranca às cegas tabela que não conhece: PARE e olhar).

- [ ] **Passo 1 — sondar o real:** repetir a consulta das tabelas sem RLS; conferir que nenhuma `_bkp_*` é lida por função (`pg_proc` com `_bkp_` no texto) nem pelo `src/`; conferir como a `999760` cria `_bkp_e2_grade_acerto` (já com RLS).
- [ ] **Passo 2 — teste que falha** (`seg-b-rls-todas.test.ts`):
  - anti-drift: `SELECT relname FROM pg_class … WHERE NOT relrowsecurity` em `public` devolve lista vazia (a mensagem de erro lista os nomes);
  - usuário comum de OUTRA loja, como `authenticated`: `SELECT count(*)` em cada `_bkp_%` que existir = 0; `DELETE` e `UPDATE` afetam 0 linhas;
  - a migration reaplicada não falha; com uma `_bkp_teste_segb` criada sem RLS dentro da transação do teste, a migration a tranca; com uma tabela `teste_segb_aberta` (sem o prefixo) criada na transação, a migration recusa `segb800_tabela_sem_rls`.
- [ ] **Passo 3 — rodar e ver falhar:** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/seg-b-rls-todas.test.ts`.
- [ ] **Passo 4 — migration + inverso;** no script `etapas_pl_passo3_limpar_dup_mo.sql`, o `CREATE TABLE _bkp_…` ganha `ENABLE ROW LEVEL SECURITY` e `REVOKE ALL … FROM PUBLIC, anon, authenticated` na mesma transação.
- [ ] **Passo 5 — rodar e ver passar;** rodar também `tests/integration/seg-s5.test.ts`.
- [ ] **Passo 6 — commit** (`fix(seg-b): backups com RLS e anti-drift de RLS em toda tabela (999800)`).

**Como alguém fura esta trava?** Criando outra tabela de backup por script de consulta, sem RLS. O anti-drift pega na cópia; em produção, o Passo 0 de todo kit passa a listar tabelas sem RLS (regra nova em `seguranca.md` e `deploys-e-volta.md`, Tarefa 13).

---

### Task 2: Checagem de loja por FK nas 5 tabelas (`999801`)

**Modelo:** Sonnet constrói; Opus revisa.
**Arquivos:** criar `20261231999801_seg_b_loja_fk.sql`, `_down.sql`, `_down_drop.sql`; `tests/integration/seg-b-loja-fk.test.ts`, `tests/integration/seg-b-loja-fk-drift.test.ts`, `tests/integration/seg-b-loja-fk-pendentes.ts`.

**Interfaces — Produz:**
- `fn_seg_loja_fk() RETURNS trigger` — DEFINER, `search_path = public`, EXECUTE revogado dos três. Argumentos (`TG_ARGV`) = pares `'coluna:tabela_alvo'`. Para cada par cuja coluna em `NEW` não é nula e (INSERT, ou mudou em relação a `OLD`, ou `NEW.tenant_id` mudou): exige `EXISTS (SELECT 1 FROM public.<alvo> WHERE id = <valor> AND tenant_id = NEW.tenant_id)`; senão `RAISE EXCEPTION 'loja_diferente: <coluna>' USING ERRCODE = 'P0001'`. `NEW.tenant_id` nulo = mesma recusa (falha fechado). Id inexistente e id de outra loja dão o MESMO erro. Vale para todo chamador (com ou sem JWT, DEFINER inclusive).
- Em cada uma das 5 tabelas, 2 gatilhos: `trg_aab_loja_fk_ins` (`BEFORE INSERT`) e `trg_aab_loja_fk_upd` (`BEFORE UPDATE … WHEN (OLD.tenant_id IS DISTINCT FROM NEW.tenant_id OR OLD.<c1> IS DISTINCT FROM NEW.<c1> OR …)`). A lista de pares e o `WHEN` são GERADOS de `pg_constraint` dentro da migration (toda FK de coluna única cujo alvo tem `tenant_id`), não escritos à mão, **MENOS as 3 colunas que já têm gatilho próprio de loja nos 2 produtos** (`modelo_id`, `categoria_tecido_id`, `material_aviamento_id`; lista fixa na geração): o genérico dispararia antes ('aab' < 'pa_'/'pi_') e trocaria o texto dessas 3 recusas, que 5 testes conferem (`tamanho-em-cards`, `integracao-9-tres-campos`, `sku-automatico`, `integracao-4-trava`, `integracao-5-salvar`). Ficam 39 pares + 6 'coberta por gatilho próprio' (I-3).
- A tela já traduz `loja_diferente:` (`erro-mensagem.ts:769`); nada novo.

- [ ] **Passo 1 — sondar o real:** (a) confirmar a ordem: `set_tenant_id_trg` < `trg_aaa_seg_pagina` < `trg_aab_loja_fk_*` < `trg_modelo_00_nasce_dev`/`trg_modelo_markup_congela`/`trg_modelo_ref_auto`/`trg_pa_ref`/`trg_pi_ref`; (b) algum gatilho BEFORE que dispara DEPOIS grava coluna de FK em `NEW` (`grep "NEW\.<coluna> :="` nos textos vivos)? Se sim, PARE e avise; (c) quem grava essas tabelas sem JWT com cadastro de outra loja de propósito (replicar, importar, Mural)? Esperado: ninguém; (d) medir o tempo de `UPDATE modelos SET observacoes = observacoes` em 1.000 cards antes e depois (o `WHEN` tem de manter a diferença dentro do ruído); (e) listar de `pg_trigger` os gatilhos de loja que já existem nas 5 tabelas (esperado: os 4 da sondagem, em `UPDATE OF` as 3 colunas).
- [ ] **Passo 2 — testes que falham:**
  - `seg-b-loja-fk.test.ts`, admin da loja A com ids da loja B: `UPDATE modelos SET linha_id` recusa `loja_diferente: linha_id` **e `markup_editado` não muda** (o furo provado no ledger); idem `colecao_id`, `estilista_id`, `mix_id`, `categoria_principal_id`; `INSERT` de card com `linha_id` de B recusa; id que não existe dá o mesmo texto; id da PRÓPRIA loja passa; `UPDATE` que não toca em FK passa e não chama a função (provar com as linhas de gatilho do `EXPLAIN (ANALYZE)`: `trg_aab_loja_fk_upd` com 0 chamadas);
  - pela RPC (R-1): `salvar_produto_acabado(NULL, …)` com `grupo_id`, `categoria_id`, `empresa_id`, `colecao_id`, `representante_id`, `subcategoria1_id` de B, um por vez, recusa e NÃO sobra produto; variante com `cor_id` de B recusa `loja_diferente: cor_id`; com `cor_apelido_id` de B, `loja_diferente: cor_apelido_id`; o mesmo para `salvar_produto_importado`;
  - usuário sem EDITAR Planejamento recebe `42501 sem_permissao_pagina` (o portão vence, sem oráculo);
  - as 3 colunas por gatilho próprio seguem com o texto de hoje ('Modelo de outra loja…', 'Categoria do tecido de outra loja…', 'Material do aviamento de outra loja…') e não chamam o genérico;
  - mudar o `tenant_id` da linha (como dono do banco) com as FKs antigas (das 39) recusa;
  - EXECUTE: `has_function_privilege` falso para `PUBLIC`/`anon`/`authenticated`; ciclo `ida → _down (passa-direto) → _down_drop → ida`.
  - `seg-b-loja-fk-drift.test.ts`: (1) cobertura exata: para as 5 tabelas, as FKs de `pg_constraint` = (pares em `tgargs` dos gatilhos genéricos) + (lista fixa das 6 'coberta por gatilho próprio', cada uma com o gatilho vivo em `pg_trigger` pelo nome e a coluna em `UPDATE OF`); cada coluna dos pares aparece no `WHEN` (`pg_get_triggerdef`); (2) catraca: toda FK de `public` de tabela com `tenant_id` para alvo com `tenant_id`, fora das 5 tabelas e sem checagem, tem de estar na lista congelada `SEG_B_LOJA_FK_PENDENTES` (`seg-b-loja-fk-pendentes.ts`, gerada agora); FK nova fora da lista = falha com o nome.
- [ ] **Passo 3 — rodar e ver falhar** (os 2 arquivos, um por vez).
- [ ] **Passo 4 — migration e inversos** (guardas `segb801_*`; pós-condição: 10 gatilhos, cobertura = `pg_constraint` menos as 6 por gatilho próprio, 0 linhas cruzadas nas 39 colunas; a contagem usa `alvo.tenant_id IS DISTINCT FROM origem.tenant_id`, NUNCA `<>` (M-3): `tenant_id` aceita nulo, e alvo com loja nula conta como cruzado, porque o gatilho o recusaria e o Salvar do produto, que regrava todas as variantes, travaria; se houver, `RAISE` com a contagem).
- [ ] **Passo 5 — rodar e ver passar;** rodar também, um por vez: `produto-acabado.test.ts`, `e2-grade-produto-card.test.ts`, `e2-grade-card-produto.test.ts`, `categoria-card-produto.test.ts`, `sku-automatico.test.ts`, `regerar-ref-card.test.ts`, `seg-s3d.test.ts`, `obrig-trava-direta.test.ts`, `integracao-5-salvar.test.ts`, `exportar-editavel.test.ts`, `tamanho-em-cards.test.ts`, `integracao-9-tres-campos.test.ts`, `integracao-4-trava.test.ts` (os textos das 3 travas próprias não mudam) e os testes do Mural que trocam coleção.
- [ ] **Passo 6 — commit** (`fix(seg-b): checagem de loja por FK em card, produto e variantes (999801)`).

**Como alguém fura esta trava?** (1) Por uma FK nova: a catraca pega. (2) Por tabela filha fora das 5 (`modelo_tecidos.artigo_id`…): fica na lista de pendentes, visível, para frente futura. (3) Por linha antiga: a trava não revalida; o Passo 0 conta (cópia = 0). (4) Pelas 3 colunas por gatilho próprio: o teste de cobertura exige o gatilho vivo cobrindo a coluna; apagá-lo faz a catraca acusar.

---

### Task 3: As 3 funções que leem cadastro passam a filtrar loja (`999802`)

**Modelo:** Sonnet constrói; Opus revisa.
**Arquivos:** criar `.superpowers/sdd/2026-12-27-seguranca-b/mig/gerar-segb.mjs` (alvo 802), `20261231999802_seg_b_loja_leituras.sql`, `_down.sql`; `tests/integration/seg-b-loja-leituras.test.ts`; atualizar `tests/integration/regerar-ref-card.test.ts`, `tests/integration/card-nasce-desenvolvimento.test.ts`, `tests/integration/leves-l3.test.ts`, `supabase/consultas/regerar_passo0.sql`, `tests/integration/seg-b-helpers.ts` (`desfazSegB802SePreciso`, `SEGB802_MD5`) e o que o grep do passo 1 achar (`regerar-helpers.ts`; quem reaplica a `20261019300000`). `lossg-helpers.ts` e `obrig-helpers.ts` NÃO mudam (Regra para a Tarefa 3, na Sondagem).

**Trocas (texto vivo, exatas, 1× cada, assinaturas iguais):**
- `fn_modelo_markup_congela()`: as 2 leituras `FROM public.linhas l WHERE l.id = NEW.linha_id` ganham `AND l.tenant_id = NEW.tenant_id`.
- `fn_modelo_ref_auto()`: a leitura de `categorias_produto` e a de `subcategorias1_produto` ganham `AND <alias>.tenant_id = NEW.tenant_id`.
- `_ref_montar_sigla(...)`: as 4 leituras de `nome` (grupo, categoria, sub1, sub2) ganham `AND tenant_id = _tenant`.
ACL, `SECURITY`, `search_path` e volatilidade preservados (a pós-condição compara antes e depois).

- [ ] **Passo 1 — sondar o real:** ler os 3 corpos; confirmar os 5 chamadores de `_ref_montar_sigla` (todos passam o `tenant_id` da própria linha); listar por `grep` todo arquivo que cita os 3 md5 de ANTES (de 27/dez: `6d68b20b` em `regerar-ref-card.test.ts:368,376`, `card-nasce-desenvolvimento.test.ts:32` e `leves-l3.test.ts:82`, mais as guardas das migrations da tabela da Sondagem; `0bff70c5` só na guarda `dep` da `20261019300000`; `8b6ec6bb` em lugar nenhum; refazer o grep e anexar o resultado) e todo teste que APLICA uma migration ou `_down` dessa tabela.
- [ ] **Passo 2 — teste que falha** (`seg-b-loja-leituras.test.ts`; os casos gravam como dono do banco com `session_replication_role = replica` só para MONTAR a linha cruzada, dentro da transação revertida, porque a Tarefa 2 já recusa o caminho normal):
  - markup (com o FREIO da `999801` aplicado na transação do teste, `999801_down`, porque o ramo que copia o markup só roda quando `linha_id` MUDA no próprio UPDATE/INSERT e a `999801` recusaria antes): `UPDATE modelos SET linha_id = <linha de B>` em card de A com `markup_editado` nulo deixa `markup_editado` nulo (antes: copiava o markup de B); `INSERT` de card com `linha_id` de B idem; linha da própria loja segue copiando;
  - REF: card de A com categoria/sub1 de B não ganha letra do nome de B na sigla; card normal de A gera a MESMA REF de antes (comparar com o valor calculado antes da migration, na mesma transação);
  - `_ref_montar_sigla(tenantA, 'interno', grupoB, catB, sub1B, NULL)` não devolve trecho de nome de B;
  - md5 DEPOIS dos 3, ACL preservada, ciclo `ida → _down → ida`.
- [ ] **Passo 3 — rodar e ver falhar.**
- [ ] **Passo 4 — gerador + migration + `_down`;** criar o helper e a constante em `seg-b-helpers.ts` e atualizar os pinos pela Regra da Sondagem: `regerar-ref-card.test.ts` (368 e 376 aceitam ANTES ou DEPOIS; o ciclo que reaplica a `20261201110000` chama `desfazSegB802SePreciso` antes), `card-nasce-desenvolvimento.test.ts` (`garantirIda` e o ciclo chamam `desfazSegB802SePreciso` antes de reaplicar a 999700; os `expect` de `refAutoFixo` aceitam ANTES ou DEPOIS, conforme a 802 esteja viva no ponto), `leves-l3.test.ts` (loop da 304 aceita os dois; o ciclo dos `_down` 130000/140000 desfaz a 802 antes), `regerar_passo0.sql` (aceita os dois md5) e o que o grep achou. NÃO registrar a 999802 em `LOSSG_SUCESSORAS` nem em `SUCESSORAS_POS_OBRIG`.
- [ ] **Passo 5 — rodar e ver passar;** rodar também, um por vez: `regerar-ref-card.test.ts`, os testes da `999700` (`card-nasce-*.test.ts`, os nomes saem do `ls tests/integration | grep nasce`), `sku-automatico.test.ts`, `produto-acabado.test.ts`, `leves-l3.test.ts` e, só para provar que nada quebrou, `kanban-reprovado-gate.test.ts`, `kanban-auto.test.ts`, `config-loja-salvar.test.ts`, `urg-a2-insumos-padrao.test.ts`.
- [ ] **Passo 6 — commit** (`fix(seg-b): markup e REF leem cadastro so da propria loja (999802)`).

**Como alguém fura esta trava?** Chamando outra função DEFINER que leia cadastro por id sem loja. O passo 1 lista as que achar (`pg_proc` com `WHERE … id = NEW.` sem `tenant_id`) no relatório da tarefa; fora destas 3, vira pendência, não trabalho desta tarefa.

---

### Task 4: Card com produto em OC não se exclui (`999803`)

**Modelo:** Sonnet constrói; Opus revisa.
**Arquivos:** criar `20261231999803_seg_b_card_com_oc.sql`, `_down.sql`, `_down_drop.sql`; `tests/integration/seg-b-card-com-oc.test.ts`, `tests/integration/seg-b-card-com-oc-corrida.test.ts`.

**Interfaces — Produz:**
- `fn_seg_card_com_oc() RETURNS trigger` — DEFINER, `search_path = public`, EXECUTE revogado. Gatilho `trg_aac_oc_card_excluir BEFORE DELETE ON public.modelos` (depois do portão de página e do Lacrado; antes da Integração). Corpo: `auth.uid() IS NULL` → `RETURN OLD` (migration, servidor, cron; o reset de loja nem dispara). Senão: `SELECT id … FROM produtos_acabados WHERE modelo_id = OLD.id FOR UPDATE` e o mesmo em `produtos_importados` (a trava vem ANTES de olhar o item: quem está criando o item espera, e a leitura seguinte já o enxerga); se o produto tem item em `ocs_p_acabado_itens`/`ocs_importado_itens` (qualquer status): `RAISE EXCEPTION 'card_com_oc' USING ERRCODE = '42501', DETAIL = <numero da OC>, HINT = <nome do card>`; `DETAIL` e `HINT` vazios se `OLD.tenant_id` não é a loja de quem chama e não é super admin (cópia do Lacrado). Sem produto: passa. Vale para super admin (R-2).
- `cards_com_oc(_modelo_ids uuid[]) RETURNS TABLE(modelo_id uuid, oc_numero text)` (wrapper; EXECUTE `authenticated`) + `_cards_com_oc_core(uuid[])` (revogado). Só leitura: login obrigatório; devolve só cards da loja de `get_user_tenant_id()`; no máximo 2.000 ids por chamada (`P0001 cards_com_oc_muitos`; a maior loja da cópia tem 661 cards; a tela manda em blocos se passar). É a fonte da tela: o embed de `produtos_acabados` devolve vazio SEM erro com o módulo Produto Acabado desligado (`modgate_sel` RESTRICTIVE).

- [ ] **Passo 1 — sondar o real:** repetir `pg_constraint` das FKs que saem de `modelos` (nenhuma CASCADE) e a busca de `DELETE FROM modelos` em `pg_proc`; ler `fn_oc_item_produto_unico` e os `_fazer_pedido_*_core`, `_vincular_oc_*_core` e `_salvar_oc_p_acabado_itens_core`/`_salvar_oc_importado_itens_core` (estes também CRIAM item: no PA o produto é travado na linha 190 antes do INSERT na 201; o do PI não foi lido na revisão: ler) para confirmar que travam o produto e em que ordem (M-4); ler `fn_lacrado_card_excluir` (molde).
- [ ] **Passo 2 — testes que falham:**
  - `seg-b-card-com-oc.test.ts`: card revenda com produto em OC ENCOMENDADA → `DELETE` recusa `42501 card_com_oc`, `DETAIL` = número da OC, card, grade e produto intactos; com item RECEBIDO → a mesma recusa (vence o `23503` do CAD); card importado idem; card sem produto, card interno e card com produto SEM OC → excluem; lote com 1 card com OC recusa o comando inteiro; super admin recusado; sem JWT passa; usuário de outra loja não recebe número nem nome; usuário sem EDITAR Planejamento recebe `sem_permissao_pagina`; card lacrado E com OC → vence `lacrado_card_excluir`; tirar o produto da OC e excluir → passa; `cards_com_oc` devolve o número para card da loja, nada para card de outra loja e nada sem login; EXECUTE e ciclo `ida → _down → _down_drop → ida`.
  - `seg-b-card-com-oc-corrida.test.ts` (molde `lacrado-corrida-excluir.test.ts`, 2 conexões): A faz "Fazer pedido" do produto e segura; B manda o DELETE do card → B espera; A confirma → B recebe `card_com_oc`. Ordem inversa: B exclui e segura; A faz o pedido → depois do COMMIT de B o pedido existe num produto SEM card e o card não existe. Em nenhuma ordem sobra card apagado com item comitado; `40P01` ou `P0409` num dos dois é aceito se nada gravou errado. Repetir as duas ordens com `salvar_oc_p_acabado_itens` (item novo): esse caminho também faz o INSERT na fila do kanban (FK para `modelos`, KEY SHARE), que pode dar `40P01` contra o DELETE do card; aceito, desde que nada tenha gravado errado (M-4).
- [ ] **Passo 3 — rodar e ver falhar** (um arquivo por vez).
- [ ] **Passo 4 — migration e inversos** (cabeçalho com a decisão R-2 sobre cascata, em ASCII; pós-condição de EXECUTE; o comentário de `_grade_comprado_vinculo_trava` NÃO é tocado, a correção do texto vai para `lacrado.md`).
- [ ] **Passo 5 — rodar e ver passar;** rodar também `lacrado-corrida-excluir.test.ts`, `lacrado-trava.test.ts`, `integracao-4-trava.test.ts`, `e2-grade-anti-drift.test.ts`.
- [ ] **Passo 6 — commit** (`fix(seg-b): card com produto em pedido de compra nao se exclui (999803)`).

**Como alguém fura esta trava?** (1) Desligando o produto do card antes de excluir: `vinculo_com_oc` (E2) já recusa, e a Tarefa 8 tira o UPDATE direto. (2) Trocando a origem do card: `origem_com_oc` já recusa. (3) Pela corrida: o teste de 2 conexões. (4) Pelo reset de loja: de propósito (apaga a OC junto).

---

### Task 5: Telas do Excluir card (Sheet, lote, Plan. Tecido)

**Modelo:** Sonnet constrói; `equipe:revisor-de-tarefa` com a lente `equipe:lente-react` (a revisão do plano leu esta tarefa só pelo texto).
**Arquivos:** editar `src/lib/lacrado-excluir.ts`, `src/lib/erro-mensagem.ts`, `src/components/planejamento/PlanejamentoDetail.tsx` (~1716 e ~2885), `src/routes/_authenticated/criacao.planejamento.tsx` (~256–264, ~575, ~894), `src/components/plan-tecido/ModelCard.tsx` (~494–525); criar `src/hooks/useCardsComOc.ts`, `tests/unit/excluir-card-com-oc.test.ts`.

**Interfaces — Consome:** `cards_com_oc` (Tarefa 4). **Produz:**
- `textoCardComOc(numero: string | null): string` → com número: "Este card tem produto em pedido de compra (OC nº <n>). Para excluir o card, tire antes o produto da OC."; sem número: a mesma frase sem o parêntese. `mensagemErro` traduz `42501 card_com_oc` lendo o `DETAIL`.
- `motivoExcluirTravado({ integracao, fechado, comOc?: string | null, leitura? })`: ordem só leitura → Integração → Lacrado → OC.
- `dividirParaExcluir`/`excluirCardsEmLote` ganham `comOc: (id) => boolean` e o grupo `comOc: string[]`; `textoNaoExcluidos` e `textoConfirmarExclusaoEmLote` contam "N com produto em pedido de compra (tire antes o produto da OC)".
- `useCardsComOc(ids: string[]): { porId: Map<string, string>; pronto: boolean; erro: boolean }` — queryKey própria `["cards-com-oc", tenantId, <ids ordenados>]`; erro de leitura LANÇA (nunca vira "sem OC").

- [ ] **Passo 1 — teste que falha** (`excluir-card-com-oc.test.ts`): o texto exato do dono (com e sem número); a ordem dos motivos; a divisão do lote (um card lacrado e com OC conta só como fechado; cada card uma vez); os 2 textos do lote; `mensagemErro({ code: "42501", message: "card_com_oc", details: "DMARVE-00002" })` = a frase com o número; leitura com erro não libera o Excluir (o botão do lote fica desabilitado com "Não foi possível conferir os pedidos de compra." e "Tentar de novo").
- [ ] **Passo 2 — rodar e ver falhar:** `npx vitest run tests/unit/excluir-card-com-oc.test.ts`.
- [ ] **Passo 3 — implementar:** Sheet e lista: Excluir desabilitado com o motivo (`InfoHover`); lote: separa ANTES do DELETE; `ModelCard`: "Limpar slot" desabilitado com o motivo e, na recusa `card_com_oc`, mostra a frase e relê (como já faz com o Lacrado). Em toda recusa `card_com_oc` a tela invalida `["cards-com-oc"]`.
- [ ] **Passo 4 — rodar e ver passar;** rodar também `tests/unit/lacrado-excluir.test.ts` (se o nome for outro, `grep -l "dividirParaExcluir" tests/unit`).
- [ ] **Passo 5 — commit** (`feat(seg-b): Excluir card avisa do pedido de compra`).

---

### Task 6: RPC "criar e ligar" e recusa de card Interno (`999804`)

**Modelo:** Sonnet constrói; Opus revisa.
**Arquivos:** criar `20261231999804_seg_b_criar_e_ligar.sql`, `_down.sql`, `_down_drop.sql`; `tests/integration/seg-b-criar-e-ligar.test.ts`.

**Interfaces — Consome:** `_salvar_produto_acabado_core(uuid,jsonb,jsonb)`, `_salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)` (sem mexer), `_grade_comprado_travar`, `_grade_comprado_dono`, `_obrig_antes`/`_obrig_depois`, `_seg_exige_pagina`.
**Produz:**
- `criar_produto_no_card(_familia text, _modelo_id uuid, _dados jsonb) RETURNS uuid` (wrapper; EXECUTE `authenticated`) + `_criar_produto_no_card_core(text, uuid, jsonb)` (revogado). `_familia` = `'pa'` ou `'pi'`. Ordem do wrapper, copiada do texto vivo do wrapper `salvar_produto_*` da família: login → módulo da família → `_seg_exige_pagina(<as mesmas páginas do wrapper da família>)` → só então busca. O núcleo: card da loja (senão `P0002 nao_encontrado: modelo`) → `_grade_comprado_travar(ARRAY[_modelo_id], _familia, NULL)` → origem do card coerente com a família (`revenda` ↔ `pa`, `importado` ↔ `pi`; senão `P0001 vinculo_origem`) → card sem produto em NENHUMA família (`P0001 card_ja_tem_produto`) → `v := _obrig_antes(ARRAY[_modelo_id])` → `_salvar_produto_*_core(NULL, _dados, '[]'[, '[]'])` → `UPDATE produtos_* SET modelo_id = _modelo_id WHERE id = <novo>` → `_obrig_depois(v)` → devolve o id. Qualquer recusa desfaz tudo: não existe mais produto novo sem card.
- `fn_seg_vinculo_origem() RETURNS trigger` — DEFINER, revogado. Gatilho `trg_aad_vinculo_origem BEFORE INSERT OR UPDATE OF modelo_id` em `produtos_acabados` e `produtos_importados`: quando `NEW.modelo_id` não é nulo e mudou, e o card é de origem `interno`, e `_grade_comprado_dono(<fam>, NEW.id) ->> 'estado'` ≠ `livre` → `P0001 vinculo_origem_interno`. Sem trava dentro (a linha do produto já está travada por quem grava). Vale para todo chamador. É gatilho novo de propósito: não entra na cadeia de md5 da `999755`.
- `fn_seg_oc_card_interno() RETURNS trigger` — DEFINER, `search_path = public`, EXECUTE revogado (I-4, R-8: **obrigatório**). Gatilho `trg_aad_oc_card_interno` em `ocs_p_acabado_itens` (`BEFORE INSERT OR UPDATE OF produto_acabado_id`, `WHEN` no UPDATE: o produto mudou) e em `ocs_importado_itens` (idem, `produto_importado_id`); `TG_ARGV` = `'pa'`/`'pi'`. Corpo: `auth.uid() IS NULL` ou produto nulo → `RETURN NEW`; senão, se `modelos.origem` do card do produto (lido com `p.tenant_id = NEW.tenant_id`: produto de outra loja não é lido, quem recusa é o gatilho de loja do item) é `interno` → `P0001 oc_card_interno`. Trava o card (`SELECT 1 FROM modelos WHERE id = <card do produto> FOR SHARE`) ANTES de ler a origem. Medido em 27/dez: `_vincular_oc_*_core` e `_salvar_oc_*_itens_core` já travam o card (`_grade_comprado_travar`: o `FOR SHARE` não muda nada para eles); `_fazer_pedido_p_acabado_core`/`_fazer_pedido_importado_core` travam só o PRODUTO (`FOR UPDATE`), e sem o `FOR SHARE` a corrida 'trocar a origem × Fazer pedido' deixaria item de OC em card Interno (o pedido leria a origem antiga, ainda não comitada). Custo: no Fazer pedido a ordem passa a produto → card (inverte a ordem única card → produto): `40P01` possível contra quem trava card → produto, aceito (nada grava; repetir). O `FOR SHARE` também faz a troca de origem esperar um pedido em curso. Dispara depois do Lacrado do item (`aab`) e antes dos de loja/unicidade (`ocpa`/`oci`). Cobre as 3 portas de entrada em OC (`fazer_pedido_*`, `salvar_oc_*_itens`, `vincular_oc_*`) sem redefinir núcleo fixado por md5 da E2. A troca de origem para Interno NÃO é recusada aqui (R-8).
- Autoria: o INSERT do produto e o UPDATE do vínculo saem pelo `fn_audit` das tabelas, com o autor do JWT.
- **Módulo (M-1):** o wrapper usa o MESMO portão do wrapper `salvar_produto_*` vivo, medido: `public.tenant_module_enabled('produto_acabado')` / `('produto_importado')`, NÃO `_exige_modulos` (por isso o dono NÃO entra em `DONOS`). O `RAISE` vivo tem acento ('Módulo Produto Acabado não habilitado…'), que a regra 'RAISE só ASCII' proíbe: o novo diz `Modulo <chave> nao habilitado para esta loja` (`42501`), forma que `erro-mensagem.ts` (~1157, o regex do 'legado') já traduz; o teste confere a frase em português. O anti-drift de módulos (a) só confere que a chave existe em `ModuleKey`. `cards_com_oc` (Tarefa 4) e `colab_nomes` (Tarefa 9) são leitura sem módulo: confirmar no anti-drift que função sem portão não o quebra.
- **Citam objeto de outra frente:** `_criar_produto_no_card_core` cita `_grade_comprado_travar` (E2, `999710`), `_obrig_antes`/`_obrig_depois` (parte a) e os 2 núcleos de produto; `fn_seg_vinculo_origem` cita `_grade_comprado_dono` (E2); `fn_seg_oc_card_interno` só lê `modelos` e `produtos_*` (o comentário dela não cita nome de função nem de coluna que ela não usa). Registrar a `999804` nos harnesses dessas frentes (Global Constraints).

- [ ] **Passo 1 — sondar o real:** ler os 4 wrappers `salvar_produto_*` (módulo e páginas exatas de cada família) e `_obrig_antes`/`_obrig_depois`; confirmar o que os gatilhos do vínculo fazem dentro de DEFINER (`fn_espelho_ref_ao_vincular`, `_sync_foto_modelo_do_produto`, fila do kanban: seguem disparando); o que a E2 faz quando um produto novo e vazio é ligado a card com grade (manter igual ao de hoje; se houver diferença, PARE e avise); contar na cópia produtos ligados a card `interno` em QUALQUER estado (esperado 0, medido em 27/dez; produção é do Passo 0); `grep -rn "SET origem" tests/integration` e classificar cada linha (a troca de origem NÃO é recusada por esta tarefa: os testes que trocam a origem com produto livre, como `e2-grade-card-produto.test.ts` ~468, seguem valendo); conferir se a tela do Produto Acabado/Importado oferece 'Fazer pedido' para produto de card Interno e se algum teste cria item de OC COM JWT para produto de card Interno (se houver, o teste é que muda, com nota).
- [ ] **Passo 2 — teste que falha** (`seg-b-criar-e-ligar.test.ts`), por PA e PI:
  - caminho feliz: 1 produto novo ligado ao card, REF do card copiada como hoje, 2 linhas na Auditoria com o autor do JWT;
  - card que já tem produto (da mesma ou da OUTRA família): `card_ja_tem_produto` e 0 produtos novos;
  - card de outra loja e id inexistente: o mesmo `nao_encontrado: modelo`; `_dados` com grupo de outra loja: `loja_diferente: grupo_id` e 0 produtos novos;
  - card `interno` com `'pa'`: `vinculo_origem`;
  - **guardas que o DEFINER desligaria (Review Focus 2):** usuário sem EDITAR nenhuma das páginas → `42501 sem_permissao_pagina` antes de qualquer busca; módulo da família desligado → `42501`; loja com campo obrigatório que o card não cumpre → a mesma recusa `obrigatorios_faltando…` que o UPDATE direto dá hoje (comparar com o caminho antigo na mesma transação, usando `comVinculoDireto`);
  - 2 conexões criando para o mesmo card: 1 produto, a outra recebe `card_ja_tem_produto` (ou `23505`), nunca 2;
  - gatilho: como dono do banco, ligar produto com OC a card `interno` → `vinculo_origem_interno`; a card `revenda` passa; produto livre a card `interno` passa; `criar_card_produto_acabado` de produto com OC segue funcionando;
  - **revenda → interno → pedido (I-4, R-8):** card revenda (PA) e importado (PI) com produto LIVRE: trocar a origem para `interno` PASSA (regra da E2 mantida); com JWT, `fazer_pedido_*`, `salvar_oc_*_itens` (item novo) e `vincular_oc_*` do produto → `P0001 oc_card_interno`, 0 itens novos, OC e produto intactos; voltar a origem para `revenda`/`importado` e o pedido passa; sem JWT (dono do banco, o palco da E2) passa; produto de card revenda/importado passa; produto de outra loja: recusa o gatilho de loja do item (texto de hoje); `UPDATE` do item sem trocar o produto não chama a função; 2 conexões (A troca a origem para `interno` e segura, B faz o pedido): B espera e recebe `oc_card_interno`, ou A recebe `origem_com_oc` se B comitou antes; repetir com cada uma das 3 portas (o Fazer pedido é a que só espera por causa do `FOR SHARE`); nunca sobra item de OC em card `interno` (`40P01` sem gravar é aceito); se sobrar, PARE e avise;
  - **volta com a chave viva (M-2):** a `999809` só nasce na Tarefa 8: aqui a chave é simulada com `REVOKE UPDATE (modelo_id) ON <produtos_*> FROM authenticated` dentro da transação; o `_down` e o `_down_drop` da `999804` RECUSAM (`segb804_chave_viva`); devolvido o GRANT, passam. O caso com o arquivo REAL da `999809` fica em `seg-b-vinculo-so-rpc.test.ts` (Tarefa 8). Com a chave real viva na cópia, `desfazSegBSePreciso` desfaz a `999809` ANTES da `999804` (LIFO), para o ciclo `ida → _down → _down_drop → ida` da 804 não esbarrar na própria guarda;
  - EXECUTE e ciclo `ida → _down → _down_drop → ida`.
- [ ] **Passo 3 — rodar e ver falhar.**
- [ ] **Passo 4 — migration e inversos** (pós-condição de EXECUTE; 3 funções de gatilho novas e 4 gatilhos novos: 2 em produtos e 2 nos itens de OC; o `_down` e o `_down_drop` abrem com a guarda `segb804_chave_viva` (M-2): se `has_column_privilege('authenticated', '<produtos_*>', 'modelo_id', 'UPDATE')` for falso (a `999809` ainda aplicada), `RAISE 'segb804_chave_viva: rode a 999809_down antes'`, porque sem isso não sobraria nem a RPC nem o GRANT da coluna).
- [ ] **Passo 5 — rodar e ver passar;** rodar também, um por vez: `produto-acabado.test.ts`, `urg-r13-importado.test.ts`, `espelho-ref-ao-vincular.test.ts`, `sku-automatico.test.ts`, `integracao-helpers.ts` via `integracao-4-trava.test.ts`, `e2-grade-anti-drift.test.ts`, `pa-sync-card-so-mudou.test.ts`, `categoria-card-produto.test.ts`, `e2-grade-card-produto.test.ts`, `lacrado-pedido.test.ts`, `urg-r13-oc-itens.test.ts` e os que `grep -l "fazer_pedido\|vincular_oc\|salvar_oc_" tests/integration` achar (alguns ligam produto a card como dono do banco: se algum liga produto COM OC a card interno, o teste é que muda, com nota no relatório).
- [ ] **Passo 6 — commit** (`feat(seg-b): criar produto ja ligado ao card numa transacao (999804)`).

**Como alguém fura esta trava?** (0) Pelo outro lado (I-4, R-8): card revenda com produto LIVRE vira Interno (troca permitida de propósito) e o produto entra numa OC: fechado pelo gatilho do item (`trg_aad_oc_card_interno`, com o `FOR SHARE` do card) nas 3 portas; o teste 'revenda → interno → pedido' tenta cada uma, inclusive a corrida. Resíduo: ligar produto livre a card Interno por UPDATE direto passa até a `999809`, mas esse produto não entra em OC. (1) Ligando por UPDATE direto: até a chave `999809`, os gatilhos de hoje + `trg_aad_vinculo_origem` seguram; depois dela, não há mais o caminho. (2) Pela RPC com card de outra loja ou dados de outra loja: testes acima. (3) Criando o produto pela RPC antiga e ligando depois: sem a coluna, não liga.

---

### Task 7: Telas passam a usar a RPC "criar e ligar"

**Modelo:** Sonnet constrói; `equipe:revisor-de-tarefa` com a lente `equipe:lente-react` (a revisão do plano leu esta tarefa só pelo texto).
**Arquivos:** editar `src/components/planejamento/planejamento-detail/produto-sem-card.ts`, `usePlanejamentoSave.ts` (~921–1030), `useRevendaPlanejamento.ts` (~126–160), `src/lib/erro-mensagem.ts`; reescrever `tests/unit/produto-sem-card.test.ts`; ajustar `tests/unit/preco-comprado-no-nucleo-hook.test.ts` (o comentário e o que ele fixa do passo antigo); criar `tests/unit/erro-mensagem-seg-b.test.ts`.

**Interfaces — Produz:** `criarProdutoNoCard(familia: FamiliaProduto, modeloId: string, dados: Record<string, unknown>): Promise<string>` (chama `criar_produto_no_card`; erro sobe como veio). Saem: `ligarProdutoNovoAoCard`, `DesfechoVinculo`, `VinculoProdutoNovo`, `avisoDoVinculoRecusado`, a exclusão compensatória e os textos "criado sem card". Ficam: `outraFamiliaTemProduto` (evita a chamada inútil) e `TEXTO_CARD_JA_TEM_PRODUTO`. Mensagens novas: `vinculo_origem` → "A origem do card não combina com este tipo de produto. Recarregue o card."; `vinculo_origem_interno` → "Produto que está em pedido de compra não pode ser ligado a um card de origem Interno."; `oc_card_interno` → "Este produto está ligado a um card de origem Interno e não entra em pedido de compra. Mude a origem do card para Revenda ou Importado e tente de novo."

- [ ] **Passo 1 — teste que falha** (`produto-sem-card.test.ts`): os 3 chamadores não têm mais `.update({ modelo_id` nem `salvar_produto_*` com `_id: null` seguido de vínculo (leitura do fonte, como o teste de hoje faz); `criarProdutoNoCard` manda `_familia` certo e os `_dados` de hoje (inclusive `ref` quando o card já tem); falha da RPC no Salvar do card mantém o card salvo e mostra "O card foi salvo, mas o produto não foi criado." com o motivo traduzido; `card_ja_tem_produto` mostra o texto de sempre; (`erro-mensagem-seg-b.test.ts`) `mensagemErro` devolve em português as 3 mensagens novas e a recusa ASCII de módulo desligado de `criar_produto_no_card` (`Modulo produto_acabado nao habilitado para esta loja`, `42501`, M-1); conferir no código que o caminho do 'Fazer pedido' mostra o erro por `mensagemErro`.
- [ ] **Passo 2 — rodar e ver falhar:** `npx vitest run tests/unit/produto-sem-card.test.ts`.
- [ ] **Passo 3 — implementar** (os `toast` e o `autoProduto` de hoje ficam; some só o 2º passo).
- [ ] **Passo 4 — rodar e ver passar;** `npm run build` e `tsc`.
- [ ] **Passo 5 — commit** (`feat(seg-b): Sheet cria o produto ja ligado ao card`).

---

### Task 8: Chave — `authenticated` sem UPDATE de `modelo_id` (`999809`)

**Modelo:** Sonnet constrói; Opus revisa.
**Arquivos:** criar `20261231999809_seg_b_vinculo_so_rpc.sql`, `_down.sql` (devolve o GRANT da coluna); `tests/integration/seg-b-vinculo-so-rpc.test.ts`; editar `tests/integration/seg-b-helpers.ts` (`comVinculoDireto`) e os testes da lista abaixo.

**Interfaces — Produz:** nenhuma função. A migration, para `produtos_acabados` e `produtos_importados`: (a) guarda: `criar_produto_no_card` existe (senão `segb809_dep`); (b) se `has_table_privilege('authenticated', tabela, 'UPDATE')` (formato com GRANT de tabela): `REVOKE UPDATE ON tabela FROM authenticated` e `GRANT UPDATE (<cada coluna menos modelo_id>)`; senão (formato da cópia): `REVOKE UPDATE (modelo_id) ON tabela FROM authenticated`; o mesmo para `PUBLIC` e `anon` se tiverem; (c) pós-condição: `has_column_privilege('authenticated', tabela, 'modelo_id', 'UPDATE')` = falso e `has_column_privilege(…, 'mix_id', 'UPDATE')` = verdadeiro, senão `RAISE`.

- [ ] **Passo 1 — sondar o real:** repetir `relacl`/`attacl`; varrer de novo `src/` (`modelo_id` em `.update(` e `modelo_id: null`), funções INVOKER de `public` que gravam a coluna (hoje: nenhuma) e `tests/` (32 linhas de UPDATE direto em 15 arquivos, mais os 3 arquivos que PINAM o privilégio de coluna: `seg-s3d-dados.ts`/`seg-s3d.test.ts`, `e2-grade-anti-drift.test.ts` 311-316 e `lacrado-pedido.test.ts` 700-701). Para cada linha de teste, anotar o papel real do helper (`passoAuth`, `chama(c, U.ed, …)`, `comum`, `ok`, `falha`, `tentaSp` = `authenticated`? `c.query` cru = dono do banco).
- [ ] **Passo 2 — teste que falha** (`seg-b-vinculo-so-rpc.test.ts`), como admin da loja e como usuário comum, `SET LOCAL ROLE authenticated`, por PA e PI: `UPDATE … SET modelo_id = <card da loja>` em produto sem card → `42501` "permission denied for table"; `SET modelo_id = NULL` em produto com card → `42501`; `SET modelo_id = modelo_id` → `42501`; `UPDATE … SET mix_id = …` segue passando; `criar_produto_no_card` e `criar_card_produto_*` seguem ligando; ciclo `ida → _down → ida` (com o `_down`, o UPDATE direto volta a passar pelos gatilhos); com a chave real viva, `999804_down` e `_down_drop` recusam `segb804_chave_viva` e passam depois do `999809_down` (M-2).
- [ ] **Passo 3 — rodar e ver falhar.**
- [ ] **Passo 4 — migration + `_down`;** `comVinculoDireto(c)`: dá `GRANT UPDATE (modelo_id)` a `authenticated` DENTRO da transação do teste (revertida; só na cópia, `ehBancoLocal`), com comentário dizendo que o caminho não existe mais em produção e que o gatilho segue sendo a 2ª barreira. `comVinculoDireto` é SÓ para casos de gatilho; pino de privilégio nunca o usa. `segbChaveViva(c)` = `criar_produto_no_card` existe E `has_column_privilege('authenticated','produtos_acabados','modelo_id','UPDATE')` é falso.
- [ ] **Passo 5 — destino de cada teste existente** (nenhuma asserção de gatilho some):
  - **pinos de PRIVILÉGIO de coluna (I-2): separar dos casos de gatilho; com a chave viva esperam exatamente `["mix_id"]` e NÃO usam `comVinculoDireto`** (o helper dá o GRANT dentro da transação: o pino passaria a conferir o GRANT do próprio teste, não o estado real). Três arquivos: `seg-s3d-dados.ts:118` (`S3D_COLUNAS_PRODUTO`, lido em `seg-s3d.test.ts:405`) e `S3D_ACL` (as entradas dos 2 produtos, se a ACL listar a coluna), `e2-grade-anti-drift.test.ts:311-316` (`esperado` de `authenticated` em UPDATE de produto) e `lacrado-pedido.test.ts:700-701` (`cols` de `authenticated`). O esperado NÃO é lista fixa: sai de `segbChaveViva(c)` (`["mix_id"]` com a chave viva; `["mix_id","modelo_id"]` sem), e o pino confere SEMPRE que `mix_id` está e que nenhuma outra coluna aparece. Cuidado no `seg-s3d.test.ts`: o `prepara` chama `aplicaS3d`, que reaplica `20261101200000` e seu `GRANT UPDATE (mix_id, modelo_id)` DENTRO da transação (devolveria a coluna): ler `segbChaveViva` ANTES do `aplicaS3d` e, se estava viva, reaplicar a `999809` logo depois (vale para todo teste que reaplique a S3d; o grep do passo 1 lista `aplicaS3d` e `20261101200000`);
  - provam gatilho por UPDATE direto como `authenticated` → passam a chamar `comVinculoDireto` antes: `e2-grade-anti-drift.test.ts` (linhas 401–700; as 311–316 são pino, acima), `lacrado-pedido.test.ts:661,665,674` (a 700-701 é pino, acima), `integracao-4-trava.test.ts:173,192`, `sku-automatico.test.ts:470`, `seg-s3d.test.ts:643`, `obrig-trava-direta.test.ts:1415`;
  - ligam como dono do banco só para montar o palco (`c.query` cru) → não mudam: `integracao-helpers.ts:478,498`, `urg-r13-importado.test.ts:60`, `categoria-card-produto.test.ts:191`, `pa-sync-card-so-mudou.test.ts:313`, `e2-grade-produto-card.test.ts:503`, `sku-automatico.test.ts:846,871,911`; conferir linha a linha os outros 5 (`espelho-ref-ao-vincular`, `produto-acabado-hardening`, `integracao-5-salvar`, `exportar-editavel`, `urg-r13-oc-itens`);
  Rodar cada arquivo tocado, um por vez.
- [ ] **Passo 6 — commit** (`fix(seg-b): vinculo produto x card so por RPC (999809, chave pos-site)`).

**Como alguém fura esta trava?** (1) Por outra coluna com UPDATE (`mix_id`): não muda vínculo; o gatilho de loja confere o mix. (2) Por RPC que aceite `modelo_id` do cliente: a sondagem lista as que gravam a coluna; nenhuma recebe o card do cliente além de `criar_produto_no_card`. (3) Pela ordem do deploy: se a chave entrar ANTES do site, o site antigo deixa produto sem card; por isso ela é o último passo do kit (Tarefa 14).

---

### Task 9: Presença — policies em `realtime.messages` e nomes pelo banco (`999805`)

**Modelo:** Sonnet constrói; Opus revisa.
**Arquivos:** criar `20261231999805_seg_b_presenca_privada.sql`, `_down.sql` (apaga as 2 policies), `_down_drop.sql` (apaga as 2 funções); `tests/integration/seg-b-presenca-policy.test.ts`.

**Interfaces — Produz:**
- Policies em `realtime.messages`, `TO authenticated` (nada para `anon`): `segb_canal_loja_sel` (`FOR SELECT USING`) e `segb_canal_loja_ins` (`FOR INSERT WITH CHECK`), o mesmo predicado: `split_part(realtime.topic(), ':', 1) = 't' AND ( public.is_super_admin() OR ( split_part(realtime.topic(), ':', 2) = public.get_user_tenant_id()::text AND public.get_user_tenant_id() <> '00000000-0000-0000-0000-000000000000'::uuid ) )`. O tópico `t:global:<canal>` só casa para super admin. Sem filtro por `extension` (a prova P5b decide se algum dia entra).
- `colab_nomes(_user_ids uuid[]) RETURNS TABLE(user_id uuid, nome text)` (wrapper; EXECUTE `authenticated`) + `_colab_nomes_core(uuid[])` (revogado). Login obrigatório; no máximo 200 ids; devolve `left(nome, 80)` só de (a) usuário da loja de quem chama, (b) qualquer super admin, (c) qualquer um, se quem chama é super admin. Id desconhecido e nome com "@" não voltam (a tela mostra "Alguém"). Nunca devolve e-mail.

- [ ] **Passo 1 — sondar o real:** confirmar 0 policies no esquema `realtime`; se `postgres` consegue criar policy em tabela do `supabase_realtime_admin` (na cópia: sim, L2); como `realtime.topic()` lê o tópico (`current_setting('realtime.topic')`); o texto das policies de `users`.
- [ ] **Passo 2 — teste que falha** (`seg-b-presenca-policy.test.ts`, transação revertida, `SET LOCAL ROLE authenticated` + claims + `set_config('realtime.topic', …)`, com 1 linha-modelo em `realtime.messages` por tópico; M-7: `realtime.messages` é PARTICIONADA POR DIA e o INSERT sem a partição do dia falha com 'no partition' (Realtime local parado). Antes de tudo, `exigeParticaoRealtimeHoje(c)` (em `seg-b-helpers.ts`) confere em `pg_inherits` + `pg_get_expr(relpartbound)` que há partição para `now()` e, se não houver, FALHA com 'PARE: Realtime local parado, sem partição de realtime.messages para hoje; suba o Realtime da cópia (banco-local) e repita'; o teste nunca cria a partição (na cópia de 27/dez há até 30/dez)):
  - usuário da loja X em `t:<X>:qualquer`: lê 1 e insere; usuário da loja Y: lê 0 e o INSERT dá violação de RLS; `anon`: lê 0;
  - tópico sem o prefixo (`colab-canvas:planejamento:<X>`), `t:<X>` sem canal, `T:<X>:…`, `t:<Y>:<X>`: usuário de X não lê;
  - `t:global:admin-identidade`: super admin lê e insere; usuário comum e admin de loja não;
  - super admin lê `t:<X>:…` de qualquer loja; usuário de loja INATIVA (sentinela nil) não lê `t:00000000-…:x`;
  - `colab_nomes`: colega da loja → nome; usuário de outra loja → não volta; super admin de outra loja → nome; 201 ids → `P0001`; nome de 200 caracteres volta com 80; sem login → recusa; nome com "@" (e-mail gravado como nome) NÃO volta, e a tela mostra "Alguém" (a mesma regra do `nomeParaPublicar` do Mural);
  - EXECUTE e ciclo `ida → _down → _down_drop → ida` (depois do `_down`, 0 policies no esquema `realtime`).
- [ ] **Passo 3 — rodar e ver falhar.**
- [ ] **Passo 4 — migration e inversos** (guarda: se já existir policy em `realtime.messages` que não é uma das 2, `RAISE 'segb805_policy_desconhecida'`).
- [ ] **Passo 5 — rodar e ver passar.**
- [ ] **Passo 6 — commit** (`feat(seg-b): canais de presenca por loja no banco (999805)`).

**Como alguém fura esta trava?** (1) Entrando em canal PÚBLICO com o nome antigo: continua possível enquanto "Allow public access" estiver ligado; o site novo não usa mais esses nomes, então não há ninguém lá. Fecha de vez quando o dono desligar a opção (depois da prova P8). Canal público com o MESMO nome do privado (`t:<X>:…` sem `private`): a P2b da Tarefa 11 mede se divide espaço com o privado; se dividir, desligar a opção vira pré-requisito do deploy (dúvida 2). (2) Colega da MESMA loja usando o id de outro colega na chave de presença: o Realtime não amarra a chave ao login; resíduo aceito, documentado. (3) Forjando o prefixo: testes acima.

---

### Task 10: Presença nas telas — tópico único, 2 canais, nome do banco

**Modelo:** Sonnet constrói; Opus revisa (segurança) com a lente `equipe:lente-react` (a revisão do plano leu esta tarefa só pelo texto).
**Arquivos:** criar `src/lib/realtime/topico.ts`, `src/hooks/useNomesColab.ts`, `tests/unit/realtime-topico.test.ts`, `tests/unit/realtime-canais-drift.test.ts`; editar `src/hooks/useColabRegistro.ts`, `useColabPresencaPagina.ts`, `useCursoresAoVivo.ts`, `useRealtimeInvalidation.ts`, `src/components/integracao/useIntegracao.ts`, `src/routes/_authenticated/admin/identidade.tsx`, `lojas.tsx`, `usuarios.tsx`; ajustar `tests/unit/use-cursores-ao-vivo.test.ts`, `mural-cursores.test.ts`, `*-presenca-campo.test.ts` no que fixarem do nome do canal.

**Interface (é a que a parte (e), setas em todas as telas, deve usar):**
```ts
// src/lib/realtime/topico.ts
export function topicoDaLoja(tenantId: string, canal: string): string; // "t:<tenantId>:<canal>"; lança se tenantId vazio/nil ou se canal começar com "t:"
export function topicoGlobal(canal: string): string;                   // "t:global:<canal>" (só super admin entra)
export function opcoesCanalPresenca(presenceKey: string): { config: { private: true; presence: { key: string }; broadcast: { self: false } } };
export const CANAL_DADOS_PRIVADO: boolean;                              // decidido pela prova P5b (Tarefa 11); nasce false
export function opcoesCanalDados(): { config: { private: boolean } };
// src/hooks/useNomesColab.ts
export function useNomesColab(userIds: string[]): Map<string, string>; // nome pelo banco (colab_nomes); quem não resolve = "Alguém"
```
Regras da interface: ninguém chama `supabase.channel(` fora dos 5 arquivos de hoje; quem usa passa o canal LÓGICO (`colab:modelo:<id>`, `colab-cursor:mural`…) e o hook monta o tópico com a loja ativa (`useActiveTenantId`; sem loja resolvida não abre canal); o nome exibido NUNCA vem do payload; a parte (e) só chama `useCursoresAoVivo({ canal })`/`useColabPresencaPagina({ canal })` e não precisa de migration de policy nova.

**Mudanças:**
- Os 3 hooks de presença: tópico = `topicoDaLoja(tenantId, canal)` com `opcoesCanalPresenca`; o `find` do canal remanescente usa o tópico real; `track({})` (sem nome); nomes por `useNomesColab` a partir do `userId` da chave (validada por `chavePresencaValida`); some o `?? user.email`; a queryKey `colab-meu-nome` sai dos 3 juntos. Aceitam `escopo?: "loja" | "global"`.
- `useColabRegistro`: canal de dados (`postgres_changes`, tópico `topicoDaLoja(tenantId, "dados:" + canal)`, `opcoesCanalDados()`) separado do canal de presença (R-5). `useRealtimeInvalidation` e `useIntegracao` passam a usar `topicoDaLoja` + `opcoesCanalDados()` (só muda o nome; privado ou não sai da constante).
- Telas só de super admin (`identidade.tsx`, `lojas.tsx`, `usuarios.tsx`): `escopo: "global"`. Conferir no passo 1 se `lojas.tsx`/`usuarios.tsx` são mesmo só de super admin; se a do admin da loja usa o hook, fica em `"loja"`.

- [ ] **Passo 1 — sondar o real:** os 49 arquivos que usam os 3 hooks (nenhum deve precisar mudar a chamada, salvo os 3 de admin); como o `supabase-js` 2.108 entrega o token ao Realtime em canal privado (`realtime.setAuth`), inclusive depois de renovar a sessão; quem lê `presentes[].nome`.
- [ ] **Passo 2 — testes que falham:**
  - `realtime-topico.test.ts`: `topicoDaLoja` monta e recusa (vazio, nil, canal com `t:`); `topicoGlobal`; `opcoesCanalPresenca` tem `private: true`;
  - `realtime-canais-drift.test.ts` (leitura do fonte): `.channel(` só aparece nos 5 arquivos; em cada um o 1º argumento vem de `topicoDaLoja`/`topicoGlobal`; nenhum hook de presença tem `user.email` nem `track({ nome`; nenhum arquivo de `src/` tem tópico de presença montado à mão (`"colab-canvas:admin-identidade:global"` some);
  - hooks (testes de unidade existentes, com o cliente simulado): nome no payload é ignorado (payload com `nome: "Diretor Falso"` aparece com o nome do banco ou "Alguém"); nome com mais de 80 caracteres vindo de `useNomesColab` é cortado; `CHANNEL_ERROR` na presença não derruba o `onMudancaServidor` do canal de dados; sem loja resolvida nenhum canal abre.
- [ ] **Passo 3 — rodar e ver falhar** (cada arquivo, caminho literal).
- [ ] **Passo 4 — implementar.**
- [ ] **Passo 5 — rodar e ver passar;** `npm run build`, `tsc`; rodar `tests/unit/use-cursores-ao-vivo.test.ts`, `mural-cursores.test.ts`, `cursores-ao-vivo-render.test.ts`, `admin-presenca-campo.test.ts`, `cadastro-presenca-campo.test.ts`, `listas-presenca-campo.test.ts`, `oficina-presenca-campo.test.ts`, `realtime-invalidation-map.test.ts`, `colab-coedicao.test.ts`.
- [ ] **Passo 6 — commit** (`feat(seg-b): presenca ao vivo em canal privado por loja`).

---

### Task 11: Prova ponta a ponta no Realtime local

**Modelo:** Sonnet constrói; Opus revisa. Depende das Tarefas 9 e 10.
**Arquivos:** criar `tests/integration/seg-b-realtime-e2e.test.ts`; editar `src/lib/realtime/topico.ts` (só a constante, conforme P5b) e o relatório da tarefa em `.superpowers/sdd/2026-12-27-seguranca-b/`.

**Exceção declarada às regras de teste (só nesta tarefa, só na cópia local):** a prova precisa da `999805` COMITADA na cópia (é o estado normal depois da Tarefa 9) e de UMA gravação comitada: `UPDATE modelos SET nome = nome WHERE id = <card de loja descartável>` com `session_replication_role = replica` (não muda dado, não dispara gatilho, não deixa Auditoria; o Realtime enxerga pelo WAL). Lojas: só `Loja Debugger 64-A`/`64-C`/`64-D` e `Loja Teste`, nunca a Ave Rara (a prévia 5190 do dono está nela). Tópicos de prova com nome próprio (`segb-prova:<uuid aleatório>`), que nenhuma aba real usa. O teste só roda com `SEGB_REALTIME=1`; a URL do Realtime (`http://127.0.0.1:54321`), a chave pública e o segredo de assinatura vêm de variáveis de ambiente lidas de `supabase status -o env` em `banco-local/` na hora, nunca escritos em arquivo do repositório. Sem as variáveis com `SEGB_REALTIME=1` = FALHA (não pula).

- [ ] **Passo 1 — escrever o teste** (cliente `@supabase/supabase-js` do projeto, tokens de teste assinados na hora; tópicos montados por `topicoDaLoja`/`topicoGlobal`):
  - **P1 mesma loja entra:** 2 usuários da loja X em canal privado `t:<X>:segb-prova:…` → `SUBSCRIBED` nos dois; cada um vê a presença do outro; broadcast de um chega ao outro. (É o caso que valida `realtime.topic()` e o `split_part`; sem ele a prova não vale.)
  - **P2 outra loja e sem login não entram:** usuário de Y e cliente só com a chave pública → `CHANNEL_ERROR`; não recebem presença nem broadcast; quem está dentro não os vê.
  - **P2b canal PÚBLICO de mesmo nome (I-5):** com "Allow public access" LIGADO (estado da cópia), usuário de Y e cliente só com a chave pública entram em `t:<X>:segb-prova:…` SEM `private`: NÃO recebem a presença nem o broadcast de quem está no canal privado, e quem está no privado não os vê. Se receberem (ou se quem está no privado ver os dois), PARE: o desenho só fecha com "Allow public access" desligado, e isso vira decisão do dono ANTES do deploy (dúvida 2) e item obrigatório do kit; o relatório diz isso na 1ª linha.
  - **P3 super admin:** entra em `t:<X>:…` e em `t:global:…`; usuário comum e admin de loja em `t:global:…` → erro.
  - **P4 loja inativa e prefixo forjado:** tópico sem `t:`, `t:<Y>:<X>`, loja nil → erro.
  - **P5a dados em canal público (estado deste deploy):** usuário de X em `topicoDaLoja(X, "dados:segb-prova")` sem `private` recebe o UPDATE do card de X; usuário de Y, no MESMO tópico, não recebe (RLS do `postgres_changes`).
  - **P5b dados em canal privado:** o mesmo com `private: true`. Resultado A (entra e o evento chega só para X): `CANAL_DADOS_PRIVADO = true` neste deploy e o teste passa a fixar isso. Resultado B (não entra ou o evento não chega): fica `false`, o teste fixa o comportamento medido e o caso vai para as dúvidas.
  - **P6 `tenant-sync` e `useColabRegistro` de verdade:** com os nomes de tópico que os hooks montam, o evento de dados chega com a presença privada ligada E com a presença em erro (canal de dados independente).
  - **P7 convivência:** canal público com nome ANTIGO (`colab-canvas:planejamento:<X>`) ainda entra (o site antigo segue funcionando durante a troca).
  - **P8 "Allow public access" desligado: NÃO entra no teste automático.** `_realtime.tenants.private_only` existe na cópia, mas trocá-la é gravação comitada num serviço que a prévia 5190 do dono usa, fora da exceção acima, e o Realtime pode guardar a configuração em memória (o `finally` não garante a volta). Por padrão o relatório diz "P8 não provado na cópia". Só roda com `SEGB_REALTIME_P8=1`, numa janela combinada com o coordenador e sem a prévia do dono em uso: ligar, repetir P1, P5a e P7 (esperado: canal público recusado) e P5b, desligar e conferir que voltou.
- [ ] **Passo 2 — rodar:** `SEGB_REALTIME=1 SEGB_REALTIME_URL=… SEGB_ANON_KEY=… SEGB_JWT_SECRET=… DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/seg-b-realtime-e2e.test.ts`. Colar a saída inteira no relatório, com o resultado de P2b, P5b e P8 em destaque (P2b falhando = 1ª linha do relatório: 'PARE').
- [ ] **Passo 3 — aplicar o resultado de P5b** na constante e rodar de novo os 2 testes de unidade da Tarefa 10.
- [ ] **Passo 4 — conferência na prévia 5190 (com o coordenador):** 2 navegadores na mesma loja descartável veem o anel um do outro; 1 de outra loja não aparece; o card aberto recebe o aviso de mudança alheia.
- [ ] **Passo 5 — commit** (`test(seg-b): prova ponta a ponta da presenca privada no Realtime local`).

**Como alguém fura esta trava?** A própria tarefa é a tentativa de furo: outra loja, sem login, prefixo forjado, loja inativa, canal antigo, canal público de mesmo nome (P2b). O que a cópia não simula fica escrito como não provado.

---

### Task 12: Produto com grade real não se exclui (`999807`)

**Decisão do dono (27/dez):** bloquear, no Acabado e no Importado, com item recebido OU CQ confirmado, mesmo sem OC.
**Modelo:** Sonnet constrói; Opus revisa.
**Arquivos:** criar `20261231999807_seg_b_produto_grade_real.sql`, `_down.sql`, `_down_drop.sql`; `tests/integration/seg-b-produto-grade-real.test.ts`; editar `src/lib/erro-mensagem.ts`, `tests/unit/excluir-card-com-oc.test.ts` (1 caso de texto).

**Interfaces — Produz:** `fn_seg_produto_grade_real() RETURNS trigger` (DEFINER, revogado); gatilho `trg_aac_real_produto_excluir BEFORE DELETE` em `produtos_acabados` e `produtos_importados`: sem JWT passa; `_grade_comprado_dono(<fam>, OLD.id) ->> 'estado' = 'real'` → `RAISE EXCEPTION 'produto_com_grade_real' USING ERRCODE = 'P0001', HINT = <nome do produto>`. Os `_excluir_produto_*_core` não mudam (R-6). Vale para todo chamador com JWT, super admin inclusive. Mensagem PT em `erro-mensagem.ts` (`P0001 produto_com_grade_real`, com o nome do produto do `HINT` na frente quando vier): "Este produto já tem grade real (recebido ou com CQ confirmado) e não pode ser excluído." As telas do Produto Acabado e do Importado mostram a frase no erro do Excluir (hoje mostram `mensagemErro`; conferir no passo 1 que o caminho passa por ela).
**Cita objeto de outra frente:** `_grade_comprado_dono` (E2, `999710`).

- [ ] **Passo 1 — sondar o real:** todo caminho que apaga produto (`_excluir_produto_*_core`, `_limpar_produto_*_core`, reset de loja em `replica`); que `_grade_comprado_dono` devolve `real` para CQ confirmado sem item; contar na cópia produtos em estado `real` sem OC (L1: 0 com CQ confirmado).
- [ ] **Passo 2 — teste que falha**, tentando furar pelos 3 caminhos, por PA e PI, em produto com CQ confirmado e sem OC: (a) pelo WRAPPER `excluir_produto_*` como usuário da loja → `produto_com_grade_real`; (b) pelo `_core` direto, como dono do banco com o JWT da pessoa nas claims (o `_core` não é executável por `authenticated`: provar também o `42501` de EXECUTE) → a mesma recusa; (c) por `DELETE FROM produtos_*` direto: como `authenticated` → `42501` de tabela (não tem DELETE), e como dono do banco com JWT nas claims → `produto_com_grade_real`. Nos 3, produto e variantes intactos. Mais: `mensagemErro` devolve a frase em português; com item recebido → vence a recusa de sempre ("Desvincule a OC …"); grade real só provisória da Explosão (sem recebimento nem CQ) → exclui como hoje; produto sem card → exclui; sem JWT passa; PI idem; EXECUTE e ciclo.
- [ ] **Passo 3 — rodar e ver falhar.**
- [ ] **Passo 4 — migration, inversos e mensagem.**
- [ ] **Passo 5 — rodar e ver passar;** rodar `urg-r13-oc-itens.test.ts`, `lacrado-corrida-excluir.test.ts`, `produto-acabado-hardening.test.ts`.
- [ ] **Passo 6 — commit** (`feat(seg-b): produto com grade real nao se exclui (999807)`).

**Como alguém fura esta trava?** (1) Pelo `_core`, pelo wrapper ou por DELETE direto: os 3 testes acima. (2) Desfazendo o CQ e excluindo em seguida: é o caminho legítimo (deixa autor na Auditoria). (3) Desligando o produto do card antes, para o estado deixar de ser `real`: `vinculo_com_oc` recusa com estado ≠ livre, e a chave `999809` tira o UPDATE direto. (4) Excluindo o CARD primeiro (o produto fica sem card e sem "real"): card com CAD ou lançamento já não se exclui (FK); o passo 1 confirma que CQ confirmado implica CAD. (5) Corrida (M-5): o gatilho lê `_grade_comprado_dono` sem trava e `_excluir_produto_importado_core` não trava a linha, então 'confirmar CQ' e 'excluir produto' ao mesmo tempo podem deixar o CQ confirmado num card sem produto. Saída escolhida: NOTA DE RESÍDUO (sem teste de 2 conexões) em `produto-acabado-importado.md` (Tarefa 13); raro, dano baixo.

---

### Task 13: Regras, Manual, `.gitignore`

**Modelo:** Sonnet; `equipe:revisor-de-tarefa` com a lente `equipe:lente-react` (a revisão do plano leu esta tarefa só pelo texto).
**Arquivos:** `docs/regras/seguranca.md`, `auditoria.md`, `colaboracao-e-carga.md`, `produto-acabado-importado.md`, `planejamento-sheet.md`, `lacrado.md`, `cadastro-e-importar.md`, `deploys-e-volta.md`; `src/lib/manual/conteudo/colaboracao.ts`, `criacao.ts`; `.gitignore`; criar `tests/unit/manual-seguranca-b.test.ts`.

- [ ] **`seguranca.md`:** (a) admin lendo `audit_log` direto NÃO é furo (o admin já vê custo; a RPC não lhe nega nada); (b) `modelo_servico_mo` está FECHADA (RLS ligada, zero policies): corrigir a frase que diz que a coluna `valor` segue legível, com a nota "produção a confirmar no Passo 0"; (c) tamanho medido do D1 A na cópia de 27/dez: 24 tabelas, 50 colunas de custo/preço legíveis por quem não vê custo, e `parcelas` legível sem a página Financeiro (coberto por D2 A); decisão mantida; (d) regras novas: tabela de backup nasce com RLS e sem grants; toda FK de card/produto para cadastro tem checagem de loja (e a catraca); vínculo produto ↔ card só por RPC; canais do Realtime só pelo montador de tópico, presença privada; Passo 0 de todo kit lista tabela sem RLS.
- [ ] **`auditoria.md`:** a frase "Limite conhecido" passa a dizer que não é limite (mesmo dado que a RPC entrega ao admin).
- [ ] **`colaboracao-e-carga.md`:** tópico `t:<loja>:<canal>`, 2 canais no `useColabRegistro`, nome pelo banco, resíduo "colega da mesma loja pode usar o id de outro", o que a prova P5b/P8 mediu.
- [ ] **`produto-acabado-importado.md`:** "criar e ligar" (sai a exclusão compensatória), `vinculo_origem_interno`, `loja_diferente`, e produto com grade real não se exclui, `oc_card_interno` (produto de card Interno não entra em pedido; a troca de origem com produto livre segue permitida, R-8) e o resíduo da corrida CQ × excluir produto (M-5). **`planejamento-sheet.md` e `lacrado.md`:** excluir card com produto em OC (texto do dono, ordem dos motivos, lote, cascata R-2; corrigir a nota que dizia que a exclusão do card não era coberta). **`cadastro-e-importar.md`:** id de cadastro de outra loja é recusado.
- [ ] **`deploys-e-volta.md`:** a seção do kit da Tarefa 14, a guarda `segb804_chave_viva` da volta (M-2) e a lista dos `_down` antigos que passam a recusar com a `999802` viva (`20261027130000_down`, `20261027140000_down`; refazer a ida da `20261019300000`, `20261201110000` e `999700` só com a `999802` desfeita).
- [ ] **Manual:** Colaboração (quem aparece na presença: só gente da própria loja) e Criação (não dá para excluir card com produto em pedido de compra; como tirar o produto da OC; produto de card de origem Interno não entra em pedido de compra: mude a origem do card antes). `manual-seguranca-b.test.ts` fixa as frases.
- [ ] **`.gitignore`:** `.env.*` com `!.env.example`; conferir com `git check-ignore .env.staging .env.test` e que `.env.example` segue rastreado.
- [ ] **Commit** (`docs(seg-b): regras, Manual e gitignore`).

---

### Task 14: Passo 0 e seção do kit

**Modelo:** Sonnet constrói; Opus revisa.
**Arquivos:** criar `supabase/consultas/seg_b_passo0.sql`; editar `docs/regras/deploys-e-volta.md` (seção "Deploy E — parte (b) segurança"). O kit em si sai no fim do Deploy E, herdando o `lib-kit.sh` de `savepoints/deploy-mural-perm/kit/` (o último com `verify-full`).

**Passo 0 (só leitura; `PGOPTIONS='-c default_transaction_read_only=on' psql -X -v ON_ERROR_STOP=1 -P pager=off -f …`), com VEREDITO na última linha:**
1. Tabelas de `public` sem RLS (nome, linhas estimadas, grants de `authenticated`/`anon`). Fora do prefixo `_bkp_` = PARE (a `999800` recusaria).
2. Policies e `relrowsecurity` de `modelos`, `parcelas` e `modelo_servico_mo` (texto de cada policy). `modelo_servico_mo` com policy = a cópia derivou: avisar e NÃO publicar a frase nova de `seguranca.md`.
3. `relacl` e `attacl` de `produtos_acabados`/`produtos_importados`: qual dos 2 formatos (R-3) a chave `999809` vai encontrar.
4. Linhas com cadastro de outra loja OU de loja nula nas 39 colunas dos pares (por coluna; `alvo.tenant_id IS DISTINCT FROM origem.tenant_id`, nunca `<>`: `tenant_id` aceita nulo, M-3). Qualquer número > 0 = PARE (a `999801` recusaria): levar a lista ao dono. As 6 colunas com gatilho próprio entram à parte, só informativas.
5. md5 vivo das 3 funções da `999802` e das dependências que as tarefas só consomem (`_grade_comprado_dono`, `_grade_comprado_travar`, `_salvar_produto_*_core`, `_obrig_antes`, `_obrig_depois`, `_seg_exige_pagina`); outro valor = PARE.
6. Informativas: cards com produto em OC que hoje seriam excluíveis; produtos em OC sem card; produtos ligados a card `interno` em QUALQUER estado (> 0 = levar ao dono: passam a não entrar em pedido; linha antiga não é revalidada); produtos em estado `real` sem OC (passam a não excluir).
7. Realtime Authorization: `to_regclass('realtime.messages')`, RLS ligada, nº de policies no esquema `realtime` (≠ 0 = olhar antes), `to_regprocedure('realtime.topic()')`, a maior versão de `realtime.schema_migrations`, o dono de `realtime.messages` e se quem roda o kit pode criar policy nela (`pg_has_role`), md5 de `realtime.apply_rls`, e `private_only` de `_realtime.tenants` se for legível. Sem a tabela ou sem a função = PARE só para a `999805` e o site da presença (o resto da (b) segue; decisão do coordenador).
8. Gatilhos `trg_aab_loja_fk_%`, `trg_aac_oc_card_excluir`, `trg_aad_vinculo_origem`, `trg_aad_oc_card_interno`, `trg_aac_real_produto_excluir` já existentes com a (b) não aplicada por inteiro = PARE (aplicação pela metade).

**Seção do kit (texto a gravar em `deploys-e-volta.md`):**
- **Ida:** `… 999760 → ACERTO da E2 → 999800 → 999801 → 999802 → 999803 → 999804 → 999805 → 999807 → migrations da parte (e) → SITE → conferências → 999809 (CHAVE)`. A `999801`, a `999803`, a `999804` e a `999807` criam gatilho (SHARE ROW EXCLUSIVE em `modelos`, produtos, variantes e, na `999804`, itens de OC): horário calmo, `lock_timeout` de 3 s, `55P03` = nada gravou, repetir.
- **Conferências antes da chave:** criar produto pelo Sheet de um card revenda (nasce ligado); excluir card com produto em OC (aviso do dono); produto de card Interno não faz pedido; 2 pessoas da mesma loja veem a presença; pessoa de outra loja não vê.
- **Chave `999809`:** só depois do site novo conferido e de as abas antigas terem recarregado. Aba antiga que tentar criar produto pelo Sheet depois da chave recebe o aviso "não deu para confirmar se foi ligado" e deixa produto sem card: avisar a equipe para recarregar.
- **Volta (LIFO):** `999809_down` (devolve a coluna; ANTES do site) → SITE anterior → `_down` da parte (e) → `999807_down → 999805_down → 999804_down → 999803_down → 999802_down → 999801_down`. A `999800` não tem volta (não reabre backup). Os `_down` das 801/803/804/807 são FREIO (passa-direto, sem trava de tabela); os `_down_drop` são opcionais, depois, em horário calmo, em LIFO, com `SET app.confirmo_apagar_seg_b='sim'` de sessão; o kit nunca roda `_down_drop`. A `999802_down` sai ANTES da `999700_down`. **LIFO cruzado dos `_down_drop`:** os da `999807` e da `999804` vêm ANTES dos `_down_drop` da E2 (`999710`, que tem `_grade_comprado_dono`/`_travar`) e dos da parte (a) que têm `_obrig_antes`/`_obrig_depois`; sem isso eles recusam. A `999804_down` e o `_down_drop` dela também recusam enquanto `modelo_id` estiver revogada (`segb804_chave_viva`): o `999809_down` sai antes (M-2).
- **Painel do Supabase (dono, depois da conferência):** desligar "Allow public access" do Realtime só se a prova P8 passou e `CANAL_DADOS_PRIVADO` é verdadeiro; senão, fica ligado e vira pendência. **Exceção (I-5):** se a P2b da Tarefa 11 mostrou que canal público e privado de mesmo nome dividem espaço, desligar a opção deixa de ser opcional: vira pré-requisito da ida da `999805`/site, com janela combinada (afeta a prévia 5190) e decisão do dono ANTES do deploy.

- [ ] **Passo 1 — escrever o Passo 0** e rodar na cópia (somente leitura); colar o resultado no relatório, com o veredito.
- [ ] **Passo 2 — ensaio de ciclo na cópia:** ida completa da (b) → volta completa em LIFO → ida de novo, com os testes de cada tarefa passando no fim.
- [ ] **Passo 3 — gravar a seção** em `deploys-e-volta.md`.
- [ ] **Passo 4 — commit** (`docs(seg-b): Passo 0 e ordem de ida e volta`).

---

## Verificação final da frente

- [ ] Cada `tests/integration/seg-b-*.test.ts` e cada teste de unidade novo, um por vez, com caminho literal e `DATABASE_URL` local.
- [ ] Os arquivos existentes tocados (lista das Tarefas 2, 3, 6 e 8), um por vez.
- [ ] `npm run build`; `npx tsc --noEmit 2>&1 | grep TS2304` vazio; `npm run lint`.
- [ ] `seg-s1.test.ts` e `seg-s5.test.ts` (nenhuma função nova executável por `anon`; `_core` e funções de gatilho sem EXECUTE).
- [ ] Revisão final por Opus (`equipe:revisor-forte`) sobre o diff inteiro, com o Review Focus.
- [ ] Prévia 5190 com o roteiro: excluir card com OC, criar produto pelo Sheet, presença em 2 navegadores e de outra loja.

## Dúvidas — DECIDIDAS pelo coordenador (27/dez)

Todas as 10 dúvidas foram decididas; as rulings (D1–D10) estão no ledger `.superpowers/sdd/2026-12-27-seguranca-b/progress.md`, seção "dúvidas 1-10 decididas". Valem como requisito. Em especial: a chave `999809` passa a ser numerada DEPOIS da faixa da parte (e) (ex. `999890`); Passo 0 ganha o bloco só leitura de Storage; tecido em OC fica fora da trava de excluir card; o gatilho do I-4 fica no item da OC e o `40P01` vira "Outra pessoa salvou ao mesmo tempo. Tente de novo.".
