# Lacrado: botão Fechar/Fechado que trava a grade — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o Select "Lacrado" vira um botão Fechar/Reabrir com permissão própria; fechado, o status mostra "Lacrado" e a grade planejada do produto fica travada no banco em todas as portas, com a grade real livre. No produto comprado (Acabado e Importado) lacrado, a grade PEDIDA dentro da OC também trava.

**Architecture:** `modelos.lacrado` continua sendo a verdade (o status é derivado só na exibição). A trava é um gatilho PRÓPRIO, por linha e imediato, em `modelo_grades` (critério `auth.uid()`, atravessa RPC DEFINER), que compara só as PEÇAS da linha; nenhuma função existente de grade/CAD/recebimento/OC é redefinida. A pedida da OC do comprado tem gatilho próprio nos ITENS da OC e no produto (migration `510000`, D12 a D14). A coluna `lacrado` só muda pelas 2 RPCs novas (gatilho em `modelos` com GUC ligada só pelos cores). As telas só espelham.

**Tech Stack:** Postgres (Supabase) + migrations SQL com guarda md5; React + TS + TanStack Query; Vitest (unit + integração em transação revertida na cópia local).

**Spec:** `docs/superpowers/specs/2026-12-18-lacrado-fechar-trava-grade-design.md` (ler junto; este plano não reabre nenhuma decisão dela).

## Decisão do dono em 18/dez, 13h55 (PREVALECE sobre o resto deste arquivo)

Pergunta: no produto comprado (Acabado e Importado) lacrado, a grade PEDIDA dentro da OC continua editável? Resposta: **"se estiver lacrado, isso não deve ser editável"**. A grade pedida da OC também trava; para mudar o pedido, é preciso reabrir o lacrado. Continuam livres a recebida, o defeito, o recebimento e a grade real.

**Detalhado em 18/dez (este arquivo já está inteiro na versão nova; não há trecho antigo valendo).** Onde está cada parte:
- regras e mecanismo: **D4** (comprado), **D12** (gatilho dos itens da OC), **D13** (proporção e quantidade por cor do produto), **D14** (tirar da OC, excluir a OC, adicionar e "Fazer pedido" de produto lacrado), **D6** (corrida) e **D11** (o que fica de fora);
- banco: **Task 2B** (migration própria `20261231510000`, testes `lacrado-pedido`);
- telas da OC e do produto: **Task 8**; Manual: **Task 9**; Passo 0 e ordem de ida e volta: **Task 10**.

Resumo da regra, em uma frase cada:
- item de OC cujo produto tem card lacrado: a PEDIDA e a quantidade total não mudam; recebida, defeito, recebimento, valores e status seguem livres;
- tirar esse produto da OC ou excluir a OC é recusado (é mudar o pedido): reabre-se o lacrado antes;
- "Fazer pedido" e "Adicionar produto" de produto já lacrado funcionam quando o pedido nasce IGUAL à grade lacrada do card; se nasceria diferente, é recusado com o motivo;
- OC com vários produtos: só o item do produto lacrado trava; o Salvar dos outros passa;
- no produto (Produto Acabado/Importado): proporção, quantidade total e quantidade por cor travadas no banco.

**Correção de 18/dez sobre os gatilhos (achado do executor do banco, conferido na cópia):** dentro de função `SECURITY DEFINER` o `current_user` é `postgres` mesmo quando quem chamou foi `authenticated`. O critério "API direta" (`current_user IN ('authenticated','anon')`) só funciona em gatilho `SECURITY INVOKER`. Ver **D15**; a Task 2 já está escrita assim.

## Global Constraints

- Banco de teste: SÓ a cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Nunca `/tmp/dburl.txt`, `~/.sistrama`, produção. Vitest com `DATABASE_URL` local e caminhos LITERAIS de arquivo. Nada de `git stash`; não tocar nas portas 5173/5190.
- Migrations: `20261231470000` em diante (400000–450000 são do loss; 460000+ do corvo fase 2); as desta frente são `470000`, `480000`, `490000`, `500000` e `510000` (trava do pedido da OC, a próxima livre depois da 500000). Cada uma com `_down` em `supabase/rollback/`, guarda md5 ANTES/DEPOIS (P0001 e nada muda), idempotente, pós-condição (md5, ACL, 1 assinatura por nome). `_down_drop` separado e opcional. Volta LIFO.
- Função existente só muda por **troca de texto exata** sobre o `pg_get_functiondef` vivo (gerador, como nas frentes anteriores). **Proibido redefinir** `_salvar_cad_completo_core`, `_enviar_modelo_para_cad_core`, os `_receber_*_core`, `salvar_explosao*`, `_e1_*`, `salvar_card_planejamento`, `salvar_config_loja`, `_estoque_aviamento_core` (o loss redefine vários; esta frente não precisa de nenhum).
- `_core` novo: `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated`. Função de gatilho idem. Conferir com `has_function_privilege`. **Duas exceções (D15):** `_lacrado_grade_canon` e `_lacrado_card` ficam com `REVOKE … FROM PUBLIC, anon` e `GRANT EXECUTE … TO authenticated`, porque os gatilhos INVOKER de `modelo_grades` e `cad_grades` as chamam como o usuário quando a escrita vem direto da API. As auxiliares da `510000` seguem a regra geral (revogadas dos 3): lá só RPC DEFINER grava.
- Mensagem de `RAISE` em ASCII. Códigos: 42501 (recusa de permissão/trava), P0001 (regra), P0002 `nao_encontrado: modelo`, P0409 `conflito_versao: modelo`.
- Testes de banco com **usuário comum** (nunca super admin, que fura a permissão) e com super admin só onde o caso é "super passa".
- Texto de tela, Manual, comentários e commits em português simples. `vite build` não roda tsc: `npx tsc --noEmit` antes de cada commit de tela.
- Modelos: **Sonnet** constrói tudo e revisa telas; **Opus** revisa as migrations (Tasks 1–4) e faz a revisão final da frente. O coordenador commita; o executor não faz `git push`.
- Texto exato das recusas no banco (o front traduz pelo prefixo):
  `lacrado_so_por_rpc` (42501) · `fechar_sem_permissao: lacrado` (42501) · `lacrado_grade_travada` (42501, `DETAIL` = nome de quem lacrou, vazio no lacrado antigo) · `lacrado_reprovado` (P0001) · `lacrado_sem_grade` (P0001) · `lacrado_pedido_travado` (42501, `DETAIL` = nome de quem lacrou, `HINT` = nome do produto) · `lacrado_pedido_difere` (P0001, `DETAIL` = nome de quem lacrou, `HINT` = nome do produto). Nome de pessoa e de produto vão só em `DETAIL`/`HINT`, nunca na mensagem.
- Chave da permissão: `criacao_planejamento:fechar_lacrado`, rótulo **"Fechar/reabrir lacrado"**.

## Decisões do plano (com evidência)

**D1. Mecanismo da trava = gatilho BEFORE por linha em `modelo_grades`, comparando só as peças.**
- Quase todo gravador de `modelo_grades` passa por `_e1_grade_gravar`, que escreve só a diferença ("conjunto igual = nenhuma DML", corpo :378-430): `_salvar_modelo_bom_core`, `_salvar_cad_completo_core` (:134), `_salvar_grade_revenda_core` (:69), `_e1_card_gravar_do_plano` (:436), `importar_modelo_linha`, `_replicar_cards_plan_tecido_core`, `_aplicar_plan_tecido_grade_core`. Salvar o card, o CAD ou o plano com a MESMA grade não gera DML em `modelo_grades`, então passa sem tocar em nenhuma dessas funções.
- Os ramos de UPDATE do `_e1_grade_gravar` regravam a linha com a grade igual para mexer em `variante_numero` (renumeração, campo `de`), `grades_programada` e nas marcas da sobra. Por isso o gatilho compara **só `grades` e `grade_total` normalizados**; o resto é neutro. Renumerar o Tecido 1 (`_e1_t1_compactar`, :405-408 do `_e1_card_gravar_do_plano`) passa.
- Descartado: gatilho adiado comparando com um retrato da grade tirado no fechamento. Cobre qualquer gravador, mas o erro só sai no COMMIT: o `exportar_salvar_grades` captura erro por item (bloco EXCEPTION :129-134) e perderia a resposta por item (o bloco de 50 cairia inteiro); exige coluna de retrato, correção dos lacrados antigos e 5 gatilhos.
- Único apaga-e-reinsere de `modelo_grades` por usuário: `_aplicar_produto_ao_modelo_core` (DELETE :33 + INSERT). É botão explícito do card de Produto Acabado (`ProdutoCard.tsx:440-447`, :577), não vem encadeado no Salvar. Em produto lacrado ele é **sempre recusado** (aplicar É mudar a grade) e a tela desabilita o botão. `_aplicar_sim_no_modelo_core` não tem tela (simulador removido).
- Tirar cor que tem grade: `_poda_variantes_cad` (:19), `_salvar_produto_acabado_core` (:310), `_salvar_produto_importado_core` (:408) e o `_e1_grade_gravar` (:384) apagam a linha da cor que saiu; DELETE de linha com peça é recusado. Linha sem peça nem é gravada (regra do `_e1_grade_gravar`), então tirar cor sem grade passa.

- Total da linha: o `_e1_grade_gravar` normaliza `grade_total` para a soma dos tamanhos quando a linha não tem sobra confirmada; uma linha antiga com total nulo ou diferente da soma geraria um UPDATE "sem mudança" que o gatilho recusaria. Medido na cópia: 1.428 linhas com peça, **0** com total nulo e **0** com total ≠ soma fora da sobra confirmada. O Passo 0 repete a conta em produção; se der > 0 **nos cards lacrados**, PARE e traga ao coordenador (saída: o canon passar a ignorar `t` quando a linha não tem `sobra_confirmada_em`).
- API direta: para `current_user IN ('authenticated','anon')` o `variante_numero` NÃO é neutro em linha com peça (a tela nunca grava `modelo_grades` direto; fecha a troca de número entre duas cores pela API). Esse critério exige que a função do gatilho seja **INVOKER** (D15).

**D2. Plan. Tecido nos dois sentidos, sem redefinir nada.** `_salvar_plan_tecido_cards_core` (:69-77, :126-129): card lacrado não está na lista de travados (lançado/Explosão/custo fechado), então vai a `_e1_card_gravar_do_plano` → `_e1_grade_gravar` modo `pc_vale`, que só refaz tamanhos se o pç ou a proporção mudou. Grade igual = nenhuma DML = passa, com quantos cards forem. Grade mudada (aba velha) = o gatilho recusa e a transação inteira cai: nem o plano nem o card mudam, logo o plano nunca fica diferente do card. Card fora de `_cards`: o plano dele é re-derivado do card (:152-165). `plan_tecido_variantes.grades` não ganha gatilho.

**D3. `cad_grades`: só a escrita DIRETA do cliente é barrada.** Todo gravador DEFINER das colunas planejadas deriva do card ou da OC: `_salvar_cad_completo_core` (copia `modelo_grades`, :137-145), `_enviar_modelo_para_cad_core` (copia), `_receber_item_oc_*_core` (pedida da OC, upsert :71-75), `_e1_*` (só renumera/apaga órfã). Os que mexem na real (`_salvar_cq_core`, `_desmarcar_cq_core`, `_voltar_cq_para_servico_core`, `_reverter_corte_tecido_core`, `_aplicar_reais_do_grade_detalhe`) não atribuem `grades_planejadas`. Comparar valor em `cad_grades` quebraria o recebimento e os 27 CADs que hoje já divergem do card (12 internos legados, 15 revendas; consulta no Passo 0). A policy `child_all_cad_grades` deixa o cliente gravar direto: o gatilho novo fecha só essa porta, e por isso é INVOKER (D15). Com a pedida da OC travada (D12), a planejada que o recebimento copia para o CAD também deixa de mudar depois do lacre.

**D4. Comprado.** A grade do produto comprado é `modelo_grades` (`useGradeComprado`), gravada por `salvar_grade_revenda`, pelo `_bom` (importado) e pelo Exportar: todas caem no gatilho da D1. O produto (`produtos_acabados`/`produtos_importados`) guarda outra coisa: `grade_proporcao`, `qtd_total` e a `qtd` por cor das variantes. Esses números só viram grade do card pelo "Aplicar ao card" e pelo "Criar card" (card novo nasce aberto), e só viram PEDIDA quando o item da OC nasce (`_ocpa_item_de_produto`/`_oci_item_de_produto` repartem a `qtd` de cada cor pela proporção). Com o card lacrado:
- a **pedida da OC trava** (decisão do dono, D12), junto com tirar o produto da OC e excluir a OC (D14);
- **proporção, quantidade total e quantidade por cor do produto travam no banco** (D13), e na tela ficam cinza com o motivo, assim como tirar cor e "Aplicar ao card";
- continuam livres: recebida, defeito, dados do recebimento (data, NF, responsável, devolução, revisão), "Marcar como recebido", valor unitário, desconto, nome, REF do fornecedor, composição e a grade real.
Medido na cópia (133 itens de OC de produto com card): a pedida é igual à grade do card em 109, diferente em 18 e o card não tem grade em 6. Ou seja, pedida e grade do card são dois dados que normalmente coincidem, mas nada os amarrava até aqui.

**D5. Coluna `lacrado` só pela RPC.** O critério `current_user` do `fn_seg_fechamento_direto` não serve: `salvar_card_planejamento` é DEFINER e repassa o `lacrado` do cabeçalho. Critério novo: `auth.uid()` presente E GUC `app.lacrado_rpc` ≠ `on` E valor mudou → `lacrado_so_por_rpc`. Cabeçalho com `lacrado` igual ao gravado passa (o UPDATE não muda o valor); `salvar_card_planejamento` não é redefinida. Cobre também INSERT/UPDATE direto pela API.

**D6. Corrida fechar × salvar grade.** O gatilho da grade lê o card com `FOR KEY SHARE` (a mesma trava que a FK já pega no INSERT; não conflita com o UPDATE do bump, conflita com o `FOR UPDATE` do fechar). `_fechar_lacrado_core` segue a ordem única: advisory do card (`hashtext('cad:modelo_id:'||id)`) → advisory do CAD (`hashtext(cad.id::text)`, em ordem de id) → `modelos … FOR UPDATE`. Quem chega depois enxerga o estado do outro.
- **Fechar × salvar a OC (mesma regra).** Os gatilhos da `510000` leem o card com o mesmo `FOR KEY SHARE`. O Salvar da OC trava o cabeçalho da OC (`FOR UPDATE`, `_salvar_oc_*_itens_core` :50) e depois, pelo gatilho, o card em `KEY SHARE`; o `fechar_lacrado` só trava as chaves advisory e a linha do card, e não toca em tabela de OC nem de produto. Não há ciclo: quem espera, espera só pela linha do card. Fechar primeiro: o Salvar da OC espera, relê o card já lacrado e é recusado. Salvar a OC primeiro: o fechar espera o COMMIT e lacra o pedido já mudado (a mudança foi feita antes do lacre). Aqui o fechar NÃO recebe P0409, porque mudar a pedida não sobe o `rev` do card; é aceito: o `_rev_base` protege a grade que está no Sheet, e o pedido não aparece no Sheet. Nenhum caminho da OC pega advisory de card (conferido: `_ocpa_aplicar_derivados`, `_pa_recomputar_precos_modelo*`, `_receber_item_oc_*_core` não têm; `gerar_parcelas_oc_p_acabado` tem advisory próprio da OC).
- **Status que muda sozinho no recebimento:** `status` do item (`_receber_item_oc_*_core` :48) e do cabeçalho (`_ocpa_aplicar_derivados`/`_oci_aplicar_derivados`) não entram na comparação; o cabeçalho da OC não ganha gatilho.

**D7. Fechar a grade que está na tela.** `fechar_lacrado` recebe `_rev_base` (o `rev` do card é `integer`) e devolve P0409 se outra pessoa salvou no meio; a tela relê e pede de novo. `reabrir_lacrado` não precisa.

**D8. Lacrado antigo.** O booleano é a verdade; `lacrado_em`/`lacrado_por_nome` nulos = "Fechado" sem nome. Não há correção de dados nem CHECK de par (data × nome); o único CHECK é "aberto não tem autor".

**D9. Permissão e rollout.** Chave nova entra nas 2 listas fixas do banco (`_exige_delegacao_preco` md5 `fd8ea531`, `fn_preco_perm_so_rpc` md5 `9ed7aa99`) e nas listas do front. Admin da loja NÃO fura; super admin passa. **Sem backfill** (a spec manda): o fechamento de custo deu a chave a quem editava custos e a todos os admins (`20261221100000` :119-152); aqui ninguém ganha. Efeito a avisar ao dono: quem hoje muda o Select perde o acesso, e os lacrados antigos só reabrem pelo super admin até ele conceder. Só quem tem a chave (ou o super admin) pode dá-la a outro; papel pode carregá-la, com a mesma regra de delegação.

**D10. Auditoria e Realtime.** `audit_modelos` já grava autor e hora de todo UPDATE do card (fechar e reabrir são UPDATE das 3 colunas). O UPDATE sobe o `rev` e o canal `colab:modelo:<id>` relê `["modelo", id]` na outra aba (`PlanejamentoDetail.tsx:1288-1301`); as listas relêem pelo `realtime-invalidation-map.ts:202-228`.

**D11. Furos de servidor que ficam, diante do "em todas as portas" da spec (a tela bloqueia; o banco não).** (a) Trocar a cor de uma variante que tem grade mantendo as quantidades (pergunta 1). Vale igual para a cor da variante dentro do item da OC (`variantes` do item) e do produto: a tela bloqueia, o banco só compara quantidades. (b) Chamada forjada de RPC que troca o campo `de` de duas cores no mesmo Salvar: as linhas não mudam de peça e passam (a API direta em `modelo_grades` está fechada, D1). (c) *(fechado pela decisão de 18/dez: D12 e D13.)* (d) `plan-tecido-modelos` não é relido pelo Realtime de `modelos`, e as telas da OC escutam só `ocs_p_acabado`/`ocs_importado`: aba do Plan. Tecido ou da OC aberta antes do lacre descobre o lacre pela recusa do Salvar, ou antes disso se a OC for relida por outro motivo (por exemplo, outra pessoa salvou a mesma OC). (e) Pedido que já existia e era DIFERENTE da grade do card na hora do lacre fica congelado como está: o lacre não iguala nada sozinho. O Passo 0 conta quantos são. (f) Item de OC avulso (sem produto) e produto sem card não têm card para olhar: seguem livres.

**D12. Pedida da OC do comprado = gatilho BEFORE por linha nos ITENS da OC (migration `510000`).** As linhas citadas são do `pg_get_functiondef` vivo na cópia, na função do Produto Acabado; o Importado segue a mesma regra, mas as linhas mudam: conferir na função do Importado antes de citar.
- **Quem grava `ocs_p_acabado_itens` e `ocs_importado_itens` (9 funções, todas DEFINER; md5 curto vivo):** `_salvar_oc_p_acabado_itens_core` (`b7965b2e`) e `_salvar_oc_importado_itens_core` (`bb1b85d5`): INSERT, UPDATE e DELETE; `_receber_item_oc_p_acabado_core` (`61928b34`) e `_receber_item_oc_importado_core` (`c7cc50cf`): chamam o Salvar acima com o estado completo (:25) e depois fazem UPDATE de status e dados de recebimento (:42-50); `_fazer_pedido_p_acabado_core` (`722167df`) e `_fazer_pedido_importado_core` (`f5cf91e6`): só INSERT; `_vincular_oc_p_acabado_core` (`68df0a09`) e `_vincular_oc_importado_core` (`191ea332`): UPDATE de `produto_*_id` (:35 desvincular, :60 vincular avulso) e INSERT (:79 adicionar); `_imp_recalcular_landed_real_oc` (`d9d8b3f8`): UPDATE só de `custo_unitario_landed_real`. Os `_salvar_oc_*_core`/`_receber_oc_*_core` antigos recusam `versao_antiga`. A exclusão da OC (`_excluir_oc_*_core` :37) apaga o cabeçalho e os itens saem pela FK `oc_id` (ON DELETE CASCADE): o gatilho de DELETE dispara também ali.
- **Escrita direta do front: não existe e não pode existir.** `authenticated` só tem SELECT em `ocs_p_acabado_itens`, `ocs_importado_itens`, `ocs_p_acabado`, `ocs_importado`, `produto_acabado_variantes` e `produto_importado_variantes` (`has_table_privilege` de INSERT/UPDATE/DELETE = false nas 6); em `produtos_acabados`/`produtos_importados` só UPDATE das colunas `mix_id` e `modelo_id`. As telas chamam `salvar_oc_p_acabado_itens`, `salvar_oc_importado_itens`, `receber_item_oc_*`, `fazer_pedido_*`, `excluir_oc_*` e `vincular_oc_*` (`OcPaDialog.tsx`, `OcImpDialog.tsx`, `produto-acabado/pedido.ts`, `produto-importado/pedido.ts`, `OcVinculadaProduto.tsx:32`). Por isso os gatilhos da `510000` usam só `auth.uid()` e podem ser DEFINER.
- **Formato real.** `grade_detalhe` = `{"<ordem da variante>": {"<tamanho>": {"pedida": n, "recebida": n, "defeito": n}}}`, com tamanho no formato da loja (`"38|P"`, ou `"UN"` em Acessórios) e valores numéricos (322 células na cópia: todas número, nenhuma sem a chave `pedida`, nenhuma com pedida 0; Σ pedida = `qtd_total` nos 135 itens). `grade_proporcao` = `{"<tamanho>": peso}` (número); vazio `{}` em 120 dos 135 itens (os que vieram do cabeçalho antigo) e em Acessórios. `variantes` = lista `[{ordem, cor_id, cor_apelido_id, qtd, …}]` (no Importado a tela grava chaves a mais, como `peso` e `_touched`).
- **Não há apaga-e-reinsere nos itens.** O Salvar da OC faz diff por `id`: primeiro um UPDATE só de `ordem` em todos os itens (:74, `ordem + 1000000`), depois um UPDATE por item (:121) e um DELETE só dos ausentes (:223). Um gatilho por linha que compara só a pedida deixa passar os dois UPDATEs de um Salvar sem mudança. O apaga-e-reinsere existe nas VARIANTES DO PRODUTO (D13) e nas etapas do Importado (que não têm peça).
- **Comparação = canon novo `_lacrado_pedida_canon(grade_detalhe)`**: `{"<ordem>": {"<tamanho>": n}}` só com `n > 0`, `n = greatest(round(pedida), 0)`, valor não numérico = 0, variante sem nenhuma célula > 0 some. Não usar `_pa_grade_pedida_only` (existente, mantém célula 0: uma célula vazia criada pela tela viraria "mudança"). Compara também `qtd_total` (`coalesce(…, 0)`). **Neutros:** `recebida`, `defeito`, `status`, `ordem`, `data_entrega`, `nota_fiscal`, `anexo_nf_url`, `responsavel_recebimento_id`, `devolucao`, `revisao`, valores e desconto, `custo_unitario_landed_real`, `peso_kg`, `transporte_m2`, nome, taxonomia, `ref_fornecedor`, `composicao`, `grade_proporcao` e `variantes` do item (proporção e variantes do item não mudam peça sozinhas; quem muda a peça é a pedida).
- **Como o item chega ao card:** `item.produto_acabado_id → produtos_acabados.modelo_id → modelos.lacrado` (Importado igual). Item sem produto (avulso): passa. Produto sem card (`modelo_id` nulo; 2 itens assim na cópia): passa. Produto apagado na mesma transação (cascata): passa. Produto ligado a mais de um card não existe: o produto tem UMA coluna `modelo_id` e o card aceita um só produto (gatilhos `trg_pa_unique_modelo`/`trg_pi_unique_modelo`); na cópia, 0 cards ligados a 2 produtos, contando Acabado + Importado juntos. A trava segue o card apontado por `modelo_id` naquele instante; versão nova ou duplicata do card é outro card e não trava nada.
- **Regra do gatilho** (`fn_lacrado_oc_item`, argumento `'pa'|'pi'`), com `P_old` = produto do OLD e `P_new` = produto do NEW:

```
auth.uid() IS NULL                                   -> passa (migration, psql, service_role)
(1) UPDATE com P_old = P_new (inclusive os dois nulos):
      canon(NEW) = canon(OLD) e qtd_total igual      -> passa, sem ler mais nada (todo Salvar sem mudanca, recebimento, landed)
      P nulo                                         -> passa
      card do P lacrado                              -> RAISE 'lacrado_pedido_travado' (42501)
(2) SAIDA do produto (DELETE; ou UPDATE com P_old <> P_new e P_old nao nulo):
      canon(OLD) vazio e qtd_total 0                 -> passa
      card do P_old lacrado                          -> RAISE 'lacrado_pedido_travado' (42501)
(3) ENTRADA do produto (INSERT; ou UPDATE com P_old <> P_new e P_new nao nulo):
      card do P_new lacrado e canon(NEW) <> grade do card -> RAISE 'lacrado_pedido_difere' (P0001)
card: _lacrado_card_do_produto(familia, produto) -> le o produto e o card com FOR KEY SHARE no card (D6);
      produto ausente ou sem card = "sem card" -> passa; DETAIL = lacrado_por_nome, HINT = nome do produto
```
  Um UPDATE que troca o produto do item passa pelos blocos (2) e (3). "Grade do card" = `_lacrado_card_grade_canon(modelo_id)`: `{"<variante_numero>": {"<tamanho>": n}}` das linhas de `modelo_grades` com `n > 0` (só os tamanhos; o total da linha não entra, para a sobra confirmada do interno não atrapalhar). `variante_numero` do card do comprado = `ordem` da variante do produto (inv. 13), a mesma chave da pedida.

**D13. Proporção e quantidade por cor do PRODUTO travadas no banco (mesma migration `510000`).**
- `produtos_acabados`/`produtos_importados`: gatilho BEFORE UPDATE por linha e imediato (`fn_lacrado_produto`). Com `auth.uid()` presente e card lacrado, recusa (`lacrado_grade_travada`) se mudar `qtd_total` ou o canon de `grade_proporcao` (`{"<tamanho>": peso}` só com peso > 0). Recusa também **soltar ou trocar o `modelo_id`** de um produto cujo card está lacrado (é a única coluna do vínculo que o cliente grava direto; sem isso bastaria desligar o produto do card para destravar o pedido). Ligar um produto a um card (nulo → card) passa: é o que o Sheet faz ao criar o produto (`usePlanejamentoSave.ts:857`, `useRevendaPlanejamento.ts:146`). Card apagado (a FK zera o `modelo_id`): card ausente, passa. O UPDATE de `valor_unitario`/`desconto_pct` que o Salvar da OC faz no produto (:230) e os de preço são neutros.
- `produto_acabado_variantes`/`produto_importado_variantes`: **aqui existe apaga-e-reinsere.** `_salvar_produto_acabado_core` (:294-295) e `_salvar_produto_importado_core` (:393-395) apagam todas as variantes e inserem de novo a cada Salvar, inclusive sem mudança. Um gatilho por linha imediato recusaria o Salvar do nome do produto. A grade do card não serve de referência (na cópia, a `qtd` por cor do produto difere do total da cor no card em 28 de 298 produtos com card). **Saída, sem redefinir nenhuma função: retrato na transação + conferência adiada.**
  - `fn_lacrado_variantes_antes` (BEFORE INSERT OR UPDATE OR DELETE, por linha): no PRIMEIRO toque daquele produto na transação, lê o card (`FOR KEY SHARE`) e guarda na GUC local `app.lacrado_var_antes` (jsonb, `set_config(…, true)`) a chave do produto com o canon das variantes como estão AGORA (`{"<ordem>": qtd}` só com `qtd > 0`), ou `null` se o card não está lacrado. Toques seguintes do mesmo produto não regravam. No DELETE de várias linhas, a primeira linha ainda enxerga todas.
  - `fn_lacrado_variantes_depois` (CONSTRAINT TRIGGER AFTER INSERT OR UPDATE OR DELETE, `DEFERRABLE INITIALLY DEFERRED`, por linha; mesmo molde do `trg_zz_integracao_trava_var` que já existe nessas tabelas): no COMMIT, se o retrato do produto não é `null` e o canon de agora é diferente, `RAISE 'lacrado_grade_travada'` (42501, `DETAIL` = nome). Salvar sem mudança: retrato = final, passa. Tirar cor com quantidade, mudar quantidade por cor ou acrescentar cor com quantidade: recusa e a transação inteira cai. Cor e `peso` da variante são neutros (D11a). Produto apagado: passa. **Depois de conferir, a função APAGA a chave daquele produto da GUC** (as outras linhas do mesmo produto acham a chave ausente e passam): assim o retrato vale por conferência, não fica preso de uma chamada para a outra.
  - Quem mais grava variantes: `_limpar_produto_*_core` (apaga; em produto lacrado com quantidade passa a ser recusado), `importar_produto_linha` e `_replicar_produtos_*_core` (inserem; replicar cria produto novo, sem card lacrado).
  - **Nos testes, que rodam várias chamadas numa transação só, o "commit simulado" é `SET CONSTRAINTS ALL IMMEDIATE` seguido de `SET CONSTRAINTS ALL DEFERRED`** (molde `urgc-r9-kanban.test.ts:71-72`), e roda depois de TODO passo que toca variantes: a montagem do palco e cada `salvar_produto_*`, `limpar_produto_*` e importação (fechar e reabrir o lacrado não tocam variantes). Sem o `DEFERRED` de volta, o gatilho conferiria logo depois do DELETE do Salvar seguinte, com zero variantes, e recusaria um Salvar sem mudança. Sem o commit simulado depois da montagem, o retrato "card aberto" tirado na montagem valeria para o teste seguinte.
- Por que os dois níveis: a D14 já impede que número mudado do produto vire pedido (o pedido só nasce igual à grade lacrada). A D13 existe para o banco não aceitar o que a tela mostra cinza.

**D14. Tirar da OC, excluir a OC, adicionar e "Fazer pedido" de produto lacrado.**
- **Tirar da OC um produto lacrado: RECUSADO.** Tirar o produto apaga o pedido dele; é a maior mudança de pedido que existe, e a decisão é "para mudar o pedido, reabre-se o lacrado". Vale para "Tirar da OC" (DELETE :223) e para "desvincular" (`vincular_oc_*` com produto nulo, :35). Item sem nenhuma peça pedida sai sem recusa.
- **Excluir a OC que tem produto lacrado: RECUSADO**, pelo mesmo motivo. Não precisa de regra nova: os itens saem pela cascata e o gatilho de DELETE recusa dentro do `excluir_oc_*`, que cai inteiro. Não existe "cancelar OC" no comprado: o status só aceita `encomendado` e `recebido` (CHECK nas 4 tabelas). Também não existe estorno de recebimento de item (nenhuma das 9 funções devolve `status` a `encomendado`); se um dia existir, passa, porque `status` é neutro.
- **Adicionar produto já lacrado e "Fazer pedido" de produto lacrado: PERMITIDO quando o pedido nasce IGUAL à grade lacrada do card; senão recusado (`lacrado_pedido_difere`).** Porquê: (i) bloquear o primeiro pedido tornaria o lacrado inútil para o comprado (lacrar e depois pedir é um caminho natural: "lacrado é o sinal para o PCP começar"); (ii) pedido que nasce igual à grade lacrada não muda grade nenhuma; (iii) "INSERT passa sempre" deixaria porta aberta: o ramo de item avulso do Salvar da OC (:199-209) e a troca de produto de um item (:93) aceitam pedida DIGITADA para um produto lacrado, e uma regra só ("nasce igual ou não nasce") fecha as três entradas (`fazer_pedido_*`, "Adicionar produto" :147-179, `vincular_oc_*`). O pedido nasce no servidor a partir do produto (`_oc*_item_de_produto`); se a quantidade do produto não bate com a grade do card, a recusa diz para reabrir, acertar e fechar de novo. Com o lacrado aberto tudo é editável: o caminho "reabrir → fazer o pedido → ajustar → fechar" sempre existe.
- **Os dados da cópia não dizem se o lacrado costuma vir antes ou depois do pedido:** há 0 cards lacrados e só 6 registros de Auditoria do campo, todos de 12/dez, em 3 liga-e-desliga de card interno em 10 minutos (teste). As duas ordens ficam cobertas: pedido antes do lacre = congela como está (D11e); lacre antes do pedido = nasce igual. Para medir o tamanho do segundo caso: dos 65 itens em aberto cujo card tem grade, 4 têm pedida diferente do card (6%).
- **OC com vários produtos:** o gatilho é por linha, então só o item do produto lacrado é olhado. O Salvar da OC continua tudo-ou-nada: se o payload muda a pedida do item lacrado, o Salvar inteiro é recusado (nada grava pela metade) com o nome do produto no `HINT`. Por isso a tela manda, para o item lacrado, a pedida e a quantidade total do servidor (Task 8), e o Salvar dos outros produtos passa.

**D15. Gatilho com critério "API direta" é INVOKER; a leitura do card fica numa auxiliar DEFINER.** Conferido na cópia: `current_user` devolve `postgres` dentro de função DEFINER chamada por `authenticated`, e `authenticated` dentro de função INVOKER. O molde certo é o `fn_seg_fechamento_direto` (INVOKER, `prosecdef = false`), não o `fn_custo_fechado_composicao` (DEFINER).
- `fn_lacrado_grade` (`modelo_grades`) e `fn_lacrado_cad_direto` (`cad_grades`) são **`SECURITY INVOKER`** com `SET search_path = public`. Dentro de RPC DEFINER rodam como `postgres` (o critério "API direta" não liga); em escrita direta rodam como `authenticated` (liga).
- Como INVOKER, elas não podem ler `modelos`/`cad` direto: a RLS do usuário poderia esconder a linha e a trava passaria calada. A leitura vai para **`_lacrado_card(_modelo_id uuid, _cad_id uuid DEFAULT NULL) RETURNS TABLE(estado text, por_nome text)`**, `SECURITY DEFINER`, `VOLATILE` (pega `FOR KEY SHARE` no card). Com `_cad_id`, resolve o card por `cad.modelo_id`. `estado`: `ausente` (card não existe: cascata da exclusão) · `aberto` · `lacrado` · `outra_loja`. `por_nome` só vem preenchido em `lacrado`.
- **Não vira porta de leitura:** a auxiliar devolve só essas 2 colunas e só responde `aberto`/`lacrado`/nome para card da loja de quem chama (`tenant_id = get_user_tenant_id()`, a mesma loja que toda RPC usa, inclusive para o super admin). Card de outra loja devolve `outra_loja` sem nome, e o gatilho **recusa** (falha fechado: `lacrado_grade_travada` com `DETAIL` vazio); nunca "passa". O que um usuário descobre com um id alheio é só "existe ou não", sem nenhum dado.
- `_lacrado_grade_canon` (IMMUTABLE, não lê tabela) e `_lacrado_card` têm EXECUTE para `authenticated` (exceção nas Global Constraints). `anon` não executa nenhuma das duas.
- **O outro lado do INVOKER:** uma função INVOKER que gravasse `modelo_grades`/`cad_grades` e fosse chamada direto pelo cliente passaria a contar como "API direta" (a renumeração dela seria recusada). Medido na cópia: **nenhuma** função de `public` com `prosecdef = false` grava essas 2 tabelas. A Task 2 ganha um anti-drift com essa consulta (função nova assim = decidir antes).
- Os gatilhos da `510000` (itens da OC, produto, variantes) usam só `auth.uid()`, sem `current_user`, e não têm porta direta (D12): ficam DEFINER, com as auxiliares revogadas dos 3. Se um dia alguém der INSERT/UPDATE/DELETE dessas tabelas ao `authenticated`, a trava continua valendo (o critério é `auth.uid()`); o anti-drift de privilégio da Task 2B avisa.

## Cruzamento com as outras frentes do 64º

- **Loss (400000–450000; plano reescrito, commit `2c76b10c`):** conferido por busca no plano dele: nenhuma das 4 funções que esta frente troca (`_exige_delegacao_preco`, `fn_preco_perm_so_rpc`, `_exportar_produtos_core`, `_relatorio_dim_sql`) aparece lá, nem `modelo_grades`/`cad_grades`. O loss redefine `_salvar_cad_completo_core`, `_enviar_modelo_para_cad_core`, os 3 `_receber_*_core` e mexe em `salvar_explosao`; esta frente não redefine nenhuma, só pendura gatilho próprio, então vale sobre o corpo antigo ou o novo (a `510000` também: gatilho nos itens da OC, no produto e nas variantes, sem tocar nos `_receber_*_core`). **Rodar as Tasks 2 e 2B de novo depois de juntar o loss** (os testes chamam essas RPCs). Arquivos de tela em comum (conflito só de texto): `PlanejamentoDetail.tsx`, `ModelCard.tsx`, `PlanTecidoSheet.tsx`, `erro-mensagem.ts`, `src/lib/manual/conteudo/criacao.ts`, `CLAUDE.md`. **Ordem de junção: loss → lacrado → corvo**; o Lacrado é rebaseado sobre o loss e a suíte roda de novo.
- **Corvo:** a 5ª chave sem bypass de admin entra em `useAuth.tsx:22-25`. O corvo espelha essa lista em `src/lib/corvo/permissao.ts:41` (`PAGINAS_SEM_BYPASS_ADMIN`) e no literal `v_sem_bypass` da `20261231380000` (:175), com md5 pinado e anti-drift TS×SQL (`corvo-quem-pode.test.ts:257`). Nenhuma condição do kanban usa a chave, então nada quebra se o corvo não mudar; para o espelho ficar literal, **a frente do corvo acrescenta a chave nos dois lados e repina a 380000** ao rebasear sobre o Lacrado (a 380000 ainda não foi a produção).
- **O que o corvo lê para avisar que a grade está travada** (Task 5 do corvo): do card já em cache (`["modelo", id]`, `select("*")`): `lacrado`, `lacrado_por_nome`, `lacrado_em`; de `src/lib/lacrado.ts`: `lacreDaLinha`, `textoGradeLacrada`, `CHAVE_FECHAR_LACRADO`. Quando `grade_preenchida`/`grade_todas_variantes` estiver pendente e o card lacrado, quem resolve é quem tem `criacao_planejamento:fechar_lacrado` (reabrir), não quem edita a grade.

## Review Focus

1. Aba velha (site novo, rascunho antigo) muda a grade de um card que outra pessoa acabou de lacrar e salva: o Salvar inteiro é recusado com "lacrado por Fulano", nada grava pela metade. Teste na Task 2 (`salvar_card_planejamento` com `_bom` de grade diferente).
2. Card lacrado em que se tira uma cor SEM grade que vem antes de uma cor COM grade (renumeração): passa. Teste na Task 2.
3. Lacrado antigo (sem nome/data): botão mostra "Fechado", a recusa diz "produto lacrado" sem nome, reabrir funciona. Testes nas Tasks 1 e 5.
4. Salvar do Plan. Tecido com 3 cards, 1 lacrado: grade igual passa; grade do lacrado mudada recusa tudo e nenhum dos 3 muda. Teste na Task 2.
5. Exportar em bloco com 1 produto lacrado no meio: esse item volta `status: erro` com o motivo, os outros gravam. Teste na Task 2.
6. OC com 3 produtos, 1 lacrado: salvar valor, recebida ou a pedida dos OUTROS passa; mudar a pedida do lacrado, tirá-lo da OC ou excluir a OC é recusado e nada grava; receber o produto lacrado passa. Teste na Task 2B.
7. Salvar o produto comprado lacrado SEM mudar nada (o Salvar apaga e reinsere as variantes) passa; mudar a quantidade de uma cor é recusado no fim da transação. Teste na Task 2B.
8. Escrita direta pela API como `authenticated` é recusada nas 3 portas: trocar `variante_numero` em `modelo_grades`, mudar `cad_grades.grades_planejadas` e mudar a pedida em `ocs_p_acabado_itens`. Testes nas Tasks 2 e 2B.

---

### Task 1: migration `470000` — colunas, RPCs e coluna só pela RPC (1 h 45; revisão Opus)

**Files:**
- Create: `supabase/migrations/20261231470000_lacrado_colunas_rpcs.sql`, `supabase/rollback/20261231470000_lacrado_colunas_rpcs_down.sql`, `supabase/rollback/20261231470000_lacrado_colunas_rpcs_down_drop.sql`
- Create: `tests/integration/lacrado-helpers.ts` (molde `tests/integration/loss-helpers.ts`: `lacradoViva(c)`, `aplicaLacrado(c)` aplica as migrations da frente que existirem no disco em ordem, `usuarioComumCom(c, chaves[])`, gancho `LACRADO_TXN=1`)
- Test: `tests/integration/lacrado-rpcs.test.ts`
- Modify: `tests/integration/status-lacrado-molde.test.ts` — os casos que ligam `lacrado: true` pelo cabeçalho com JWT (`salvaHeader`, :233-278, :348-349, :511) passam a receber `lacrado_so_por_rpc`. Reescrever: o que testa o `molde` segue pelo cabeçalho sem a chave `lacrado`; o que precisa de card lacrado usa `fechar_lacrado` (ou UPDATE sem JWT quando o caso é só leitura do Exportar/Relatório); o caso "cabeçalho com `lacrado` não booleano → `lacrado_invalido`" fica. Conferir outros com `grep -rn "lacrado" tests/integration tests/unit`.

**Interfaces — Produces:**
- Colunas `modelos.lacrado_em timestamptz NULL`, `modelos.lacrado_por_nome text NULL`.
- `fechar_lacrado(_modelo_id uuid, _rev_base integer) RETURNS jsonb` e `reabrir_lacrado(_modelo_id uuid) RETURNS jsonb`, ambos `{"lacrado": bool, "em": timestamptz|null, "por_nome": text|null, "rev": int}`. Wrappers no molde de `fechar_custo`: login → `tenant_module_enabled('criacao')` → `_seg_exige_pagina('criacao_planejamento')` → `_pode_editar_preco('criacao_planejamento:fechar_lacrado')` senão `fechar_sem_permissao: lacrado` → `_fechar_lacrado_core`/`_reabrir_lacrado_core`.
- `fn_lacrado_so_rpc()` + `trg_aab_lacrado_so_rpc BEFORE INSERT OR UPDATE ON modelos`.

- [ ] **Step 1: testes que falham** (`lacrado-rpcs.test.ts`, usuário comum com a chave salvo indicação):
  - fechar grava `lacrado = true`, `lacrado_em` e `lacrado_por_nome = users.nome`; `status_planejamento` não muda; `audit_log` ganha linha do card com o `user_id` de quem fechou;
  - fechar de novo = mesmo retorno, `lacrado_em` não muda; reabrir zera as 3 e devolve o `status_planejamento` de antes intacto; reabrir de novo = no-op;
  - sem a chave → 42501 `fechar_sem_permissao: lacrado` (inclusive `tenant_admin`); super admin sem a chave passa;
  - `_rev_base` diferente do `rev` → P0409 `conflito_versao: modelo`; card de outra loja/inexistente → P0002;
  - card reprovado (`status_planejamento` OU `status_desenvolvimento`) → P0001 `lacrado_reprovado`; card sem nenhuma linha de grade com peça → P0001 `lacrado_sem_grade`;
  - custo fechado não impede fechar/reabrir lacrado e vice-versa (spec item 8);
  - `UPDATE modelos SET lacrado = true` direto como `authenticated` → 42501 `lacrado_so_por_rpc`; idem `lacrado_em`/`lacrado_por_nome`; `INSERT` com `lacrado = true` idem; sem JWT passa;
  - `salvar_card_planejamento` com `_header.lacrado` IGUAL ao gravado passa; diferente → `lacrado_so_por_rpc` e nada grava;
  - lacrado antigo (`lacrado = true` gravado sem JWT, sem nome): reabrir funciona;
  - ACL: `anon` não executa nada; `authenticated` executa só os 2 wrappers.
- [ ] **Step 2:** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/lacrado-rpcs.test.ts` → falha por função/coluna inexistente.
- [ ] **Step 3: migration** (`BEGIN … COMMIT`; `lock_timeout 1500ms`).
  - `ALTER TABLE modelos ADD COLUMN IF NOT EXISTS` as 2 colunas (só metadados) + `CHECK (lacrado OR (lacrado_em IS NULL AND lacrado_por_nome IS NULL))` como `ADD CONSTRAINT … NOT VALID` seguido de `VALIDATE CONSTRAINT` (padrão da casa; AccessExclusive só de ms em `modelos`).
  - `fn_lacrado_so_rpc`: se `auth.uid() IS NULL` ou `current_setting('app.lacrado_rpc', true) = 'on'` → passa; INSERT com `lacrado` true ou as 2 colunas preenchidas, ou UPDATE que mude qualquer das 3 → `lacrado_so_por_rpc`.
  - `_fechar_lacrado_core(_modelo_id, _rev_base)`: travas na ordem D6; confere loja (`get_user_tenant_id()`), `rev`, `_modelo_eh_reprovado(sd, sp)`, existência de linha com peça (`_lacrado_grade_canon`, criado aqui: ver Task 2 Interfaces; o EXECUTE dele para `authenticated` é dado na 480000, D15); já lacrado = só devolve; senão liga a GUC, faz o UPDATE das 3 colunas, **restaura a GUC**.
  - `_reabrir_lacrado_core(_modelo_id)`: mesmas travas; zera as 3 com a GUC.
  - Guarda da ida: as 4 funções ausentes ou já no DEPOIS; `lacrado` existe e é `boolean NOT NULL`.
  - `_down`: `fn_lacrado_so_rpc` vira passa-direto (CREATE OR REPLACE, sem trava) e DROP das 4 funções de RPC; colunas e valores ficam. `_down_drop`: DROP do gatilho, do CHECK e das 2 colunas; com `lacrado_em` preenchido exige `SET LOCAL app.confirmo_apagar_lacrado_autor = 'sim'`.
- [ ] **Step 4:** o mesmo comando do Step 2 → verde. Rodar também `tests/integration/status-lacrado-molde.test.ts` (já reescrito) e `tests/integration/fechamento-rpcs.test.ts` (segue verde sem mudança).
- [ ] **Step 5:** entregar ao coordenador: `feat(banco): fechar/reabrir lacrado por RPC, coluna so pela RPC (470000)`.

### Task 2: migration `480000` — trava da grade (2 h 45; revisão Opus)

**Files:**
- Create: `supabase/migrations/20261231480000_lacrado_trava_grade.sql`, `…_down.sql` (FREIO), `…_down_drop.sql`
- Test: `tests/integration/lacrado-trava.test.ts`, `tests/integration/lacrado-corrida.test.ts`

**Interfaces:**
- Consumes: Task 1 (`fechar_lacrado`, `lacrado_por_nome`).
- Produces: `_lacrado_grade_canon(_grades jsonb, _total integer) RETURNS jsonb` IMMUTABLE (criada na 470000, usada aqui) = `{"t": greatest(coalesce(_total,0),0), "g": {<tamanho>: n}}` só com `n > 0`; célula número ou texto numérico → `greatest(round(x),0)`, qualquer outra coisa → 0 (a mesma leitura de célula do `_salvar_cad_completo_core` :137). "Tem peça" = `t > 0` ou `g <> '{}'`.
- `_lacrado_card(_modelo_id uuid, _cad_id uuid DEFAULT NULL) RETURNS TABLE(estado text, por_nome text)`: DEFINER, VOLATILE, `FOR KEY SHARE` no card; `estado` = `ausente | aberto | lacrado | outra_loja` (D15). EXECUTE: revogado de PUBLIC e anon, **concedido a `authenticated`**. A 480000 também dá `GRANT EXECUTE ON FUNCTION _lacrado_grade_canon(jsonb, integer) TO authenticated` (idempotente).
- `fn_lacrado_grade()` + `trg_aab_lacrado_grade BEFORE INSERT OR DELETE OR UPDATE ON modelo_grades FOR EACH ROW`.
- `fn_lacrado_cad_direto()` + `trg_aab_lacrado_cad BEFORE INSERT OR DELETE OR UPDATE ON cad_grades FOR EACH ROW`.
- As duas funções de gatilho são **`SECURITY INVOKER`** (D15; com DEFINER o `current_user` seria sempre `postgres` e o critério "API direta" nunca ligaria). Pós-condição da migration: `prosecdef = false` nas 2 e `true` em `_lacrado_card`; `has_function_privilege('authenticated', …)` = true para `_lacrado_card` e `_lacrado_grade_canon`, false para `anon`.

Regra do `fn_lacrado_grade` (**INVOKER**, `search_path = public`, EXECUTE revogado dos 3; o gatilho dispara mesmo assim):

```
auth.uid() IS NULL                          -> passa (migration, psql, service_role)
INSERT: NEW sem peca                        -> passa
DELETE: OLD sem peca                        -> passa
UPDATE: mesmo modelo_id e canon(NEW) = canon(OLD) -> passa   (variante_numero, grades_programada e marcas sao neutros)
        excecao: current_user IN ('authenticated','anon') e variante_numero mudou em linha com peca -> NAO passa aqui
le o card: SELECT estado, por_nome FROM _lacrado_card(<modelo_id de OLD e de NEW>)   (auxiliar DEFINER; nunca SELECT direto em modelos)
estado 'ausente' (cascata da exclusao do card) -> passa
estado 'aberto'                             -> passa
estado 'lacrado'                            -> RAISE 'lacrado_grade_travada' USING ERRCODE '42501', DETAIL = coalesce(por_nome,'')
estado 'outra_loja'                         -> RAISE 'lacrado_grade_travada' USING ERRCODE '42501', DETAIL = ''   (falha fechado)
```

Regra do `fn_lacrado_cad_direto` (**INVOKER**): só age com `current_user IN ('authenticated','anon')`; compara `_lacrado_grade_canon(grades_planejadas, grade_total_planejada)` de OLD/NEW como acima; resolve o card por `_lacrado_card(NULL, <cad_id de OLD e de NEW>)` (a auxiliar lê `cad.modelo_id`; o gatilho não lê `cad` nem `modelos` direto); mesma recusa, inclusive `outra_loja`. `grades_reais`/`grade_total_real` nunca são olhadas.

- [ ] **Step 1: testes que falham** (`lacrado-trava.test.ts`; card interno com 2 cores e grade, CAD, usuário comum que edita o Planejamento e NÃO tem a chave; cada caso roda com o card aberto [controle: passa] e lacrado):
  - `salvar_card_planejamento` com `_bom` + `_cad` e a MESMA grade, mudando o consumo de um aviamento → passa, consumo gravado, `cad_grades` regravadas iguais;
  - idem mudando 1 célula, o total, ou acrescentando peça a uma cor sem grade → `lacrado_grade_travada`, `DETAIL` = nome, nada grava (nem o consumo) [Review Focus 1];
  - tirar a cor que tem grade → recusa; tirar a cor SEM grade que vem antes da cor com grade (renumera) → passa e a grade segue a cor [Review Focus 2];
  - `salvar_grade_programada` → passa (a Programada não é a planejada);
  - `salvar_plan_tecido_cards` com 3 cards, 1 lacrado: mesma grade → passa e nenhum vem em `pulados`; pç do lacrado mudado → recusa e `modelo_grades` + `plan_tecido_variantes` dos 3 ficam como antes [Review Focus 4];
  - revenda: `salvar_grade_revenda` igual passa, diferente recusa; `aplicar_produto_ao_modelo` recusa sempre; `salvar_produto_acabado` mudando o nome com as mesmas variantes passa, tirando variante com grade recusa; importado: `_bom` com grade igual passa, `salvar_produto_importado` tirando variante com grade recusa;
  - `exportar_salvar_grades` com 3 itens, o do meio lacrado e mudado: itens 1 e 3 `ok`, o 2 `erro` com motivo começando por `lacrado_grade_travada` [Review Focus 5];
  - `importar_modelo_linha` complementando card lacrado com grade diferente → recusa; sem coluna de grade → passa;
  - grade real livre: `salvar_cq` confirmando com real ≠ planejada, `desmarcar_cq`, `salvar_terceirizados` com grade cortada, `salvar_direcionamento`, `receber_item_oc_p_acabado` (OC feita ANTES do lacre, com pedida ≠ grade do card e mandando no recebimento a MESMA pedida: passa e grava `cad_grades.grades_planejadas` = pedida), `reverter_corte_tecido` → todos passam em card lacrado;
  - `enviar_modelo_para_cad` de card lacrado sem CAD → passa e `cad_grades` nasce igual ao card;
  - linha com sobra confirmada (total 74, tamanhos somando 72): Salvar com a mesma grade passa; linha legada montada sem JWT com `grade_total` nulo: documentar no teste o que acontece (hoje não existe nenhuma na cópia);
  - **portas diretas** (cada uma com `SET LOCAL ROLE authenticated` + claims do usuário comum, card lacrado; o controle é o mesmo comando com o card aberto, que passa): UPDATE/DELETE/INSERT em `modelo_grades` → `lacrado_grade_travada`; **UPDATE só de `variante_numero` em linha com peça → `lacrado_grade_travada`** (é o caso que prova o INVOKER: com gatilho DEFINER ele passaria); UPDATE só de `grades_programada` → passa; **UPDATE de `cad_grades.grades_planejadas` → `lacrado_grade_travada`**; UPDATE só de `cad_grades.grades_reais` → passa. O mesmo UPDATE de `variante_numero` feito de dentro de uma RPC DEFINER (renumeração do Tecido 1) continua passando;
  - anti-drift: nenhuma função de `public` com `prosecdef = false` contém INSERT/UPDATE/DELETE em `modelo_grades` ou `cad_grades` (D15; hoje 0);
  - auxiliar: como `authenticated`, `_lacrado_card` de card da própria loja devolve `lacrado` + nome; de card de OUTRA loja devolve `outra_loja` e nome nulo; de id inexistente devolve `ausente`; `anon` não executa; a escrita direta em `modelo_grades` de card de outra loja segue barrada (RLS ou recusa, nunca grava);
  - Duplicar (insert de card novo + `_bom` com a grade copiada) e `replicar_cards_plan_tecido` a partir de card lacrado → o novo nasce `lacrado = false` e grava a grade;
  - reprovar o card lacrado (UPDATE direto de `status_planejamento`, como o `BulkEditDialog`, e `kanban_mover` para reprovado) → passa, `lacrado` continua true, a grade continua travada;
  - reabrir → a mesma mudança de grade passa; fechar de novo trava de novo;
  - sem JWT (psql) a mudança de grade passa.
  `lacrado-corrida.test.ts` (2 conexões, COMMIT de verdade em card descartável criado e apagado pelo teste). Mudar a grade sobe o `rev` do card, então: (a) A abre txn e muda a grade por `salvar_card_planejamento`; B chama `fechar_lacrado` com o `rev` que tinha e ESPERA; A dá COMMIT; B recebe **P0409** e o card segue aberto (é o que a spec quer: não lacrar grade diferente da tela); B relê o `rev`, fecha, e a grade lacrada é a de A. (b) para provar o `FOR KEY SHARE` sem o P0409 entrar na frente, A grava **direto em `modelo_grades`** como `authenticated` (sem `_rev_base`): B abre txn e fecha; A faz o UPDATE da célula e ESPERA; B dá COMMIT; A recebe `lacrado_grade_travada`. (c) o inverso de (b): A abre txn e faz o UPDATE direto; B chama `fechar_lacrado` e ESPERA; A dá COMMIT; B recebe P0409. Sem 40P01 em nenhum dos três.
- [ ] **Step 2:** `DATABASE_URL=… npx vitest run tests/integration/lacrado-trava.test.ts tests/integration/lacrado-corrida.test.ts` → falham (a grade muda).
- [ ] **Step 3: migration.** `_lacrado_card` + 2 funções de gatilho INVOKER + 2 `CREATE TRIGGER` (ShareRowExclusive em `modelo_grades` e `cad_grades`: horário calmo, `lock_timeout 1500ms`, 55P03 = nada mudou). Guarda: 470000 viva; gatilhos ausentes ou já no DEPOIS. `_down` = FREIO (as 2 funções viram passa-direto, sem trava de tabela). `_down_drop` = DROP dos 2 gatilhos, das 2 funções e de `_lacrado_card` (exige as funções neutras). A `510000` não usa `_lacrado_card`; usa `_lacrado_grade_canon`, que é da 470000: por isso o `510000_down_drop` vem antes do `470000_down_drop`.
- [ ] **Step 4:** verdes. Rodar a regressão de quem grava grade: `tests/integration/e1-trava.test.ts`, `e1-salvar-unico.test.ts`, `e1-proporcao-marca.test.ts`, `e1-plano-deriva-todos.test.ts`, `fechamento-trava-estrutural.test.ts`, `produto-acabado.test.ts`, `urg-r13-*.test.ts`, `mod-5-rev.test.ts`, `bk-2-rev.test.ts` com `LACRADO_TXN=1`.
- [ ] **Step 5:** medir o custo do gatilho: `EXPLAIN (ANALYZE)` de um `salvar_card_planejamento` de card NÃO lacrado com ~70 linhas, antes e depois (critério: diferença < 5 ms). Entregar: `feat(banco): lacrado trava a grade planejada (480000)`.

### Task 2B: migration `510000` — trava do pedido da OC do comprado (2 h 15; revisão Opus)

Decisão do dono de 18/dez, 13h55. Regras em D12, D13 e D14; não redefine nenhuma função existente.

**Files:**
- Create: `supabase/migrations/20261231510000_lacrado_trava_pedido_oc.sql`, `supabase/rollback/20261231510000_lacrado_trava_pedido_oc_down.sql` (FREIO), `…_down_drop.sql`
- Test: `tests/integration/lacrado-pedido.test.ts`; acrescentar 1 caso em `tests/integration/lacrado-corrida.test.ts`

**Interfaces:**
- Consumes: Task 1 (`fechar_lacrado`, `lacrado_por_nome`), Task 2 (`_lacrado_grade_canon`).
- Produces (todas com `SET search_path = public` e EXECUTE revogado de PUBLIC, anon e authenticated):
  - `_lacrado_pedida_canon(_grade_detalhe jsonb) RETURNS jsonb` IMMUTABLE (D12).
  - `_lacrado_prop_canon(_grade_proporcao jsonb) RETURNS jsonb` IMMUTABLE: `{"<tamanho>": peso}` só com peso > 0.
  - `_lacrado_card_grade_canon(_modelo_id uuid) RETURNS jsonb` STABLE DEFINER: grade do card por `variante_numero`, só tamanhos com `n > 0` (usa `_lacrado_grade_canon(grades, grade_total)->'g'`).
  - `_lacrado_card_do_produto(_familia text, _produto_id uuid) RETURNS TABLE(modelo_id uuid, lacrado boolean, por_nome text, produto_nome text)` DEFINER, VOLATILE: lê `produtos_acabados` (`'pa'`) ou `produtos_importados` (`'pi'`) e o card com `FOR KEY SHARE`; nenhuma linha = produto ausente; `modelo_id` nulo = sem card.
  - `fn_lacrado_oc_item()` DEFINER + `trg_aab_lacrado_pedido BEFORE INSERT OR UPDATE OR DELETE ON ocs_p_acabado_itens FOR EACH ROW EXECUTE FUNCTION fn_lacrado_oc_item('pa')` e o mesmo em `ocs_importado_itens` com `'pi'`. Regra: bloco de código da D12.
  - `fn_lacrado_produto()` DEFINER + `trg_aab_lacrado_produto BEFORE UPDATE ON produtos_acabados` e `ON produtos_importados` (D13).
  - `fn_lacrado_variantes_antes()` DEFINER + `trg_aab_lacrado_var_antes BEFORE INSERT OR UPDATE OR DELETE` e `fn_lacrado_variantes_depois()` DEFINER + `CONSTRAINT TRIGGER trg_zy_lacrado_var_depois AFTER INSERT OR UPDATE OR DELETE … DEFERRABLE INITIALLY DEFERRED FOR EACH ROW`, em `produto_acabado_variantes` e `produto_importado_variantes` (D13). GUC `app.lacrado_var_antes` (jsonb, local à transação).
- Todos os gatilhos começam por `IF auth.uid() IS NULL THEN RETURN …` e não usam `current_user` (D15).

- [ ] **Step 1: testes que falham** (`lacrado-pedido.test.ts`; usuário comum que edita a OC e o Produto Acabado e NÃO tem a chave do lacrado; loja com `produto_acabado`, `otb`, Criação e Produção; 3 produtos de revenda com card, 2 cores e grade, do mesmo fornecedor, numa OC só feita por `fazer_pedido_p_acabado`; cada caso roda com os cards abertos [controle: passa] e com o produto 2 lacrado por `fechar_lacrado`; repetir o núcleo marcado com (PI) para o Importado):
  - `salvar_oc_p_acabado_itens` com o estado completo e a MESMA pedida, mudando o valor unitário do produto 2 e a pedida do produto 1 → passa; os dois gravam (PI) [Review Focus 6];
  - idem mudando 1 célula da pedida do produto 2, ou só o `qtd_total` dele → 42501 `lacrado_pedido_travado`, `DETAIL` = nome de quem lacrou, `HINT` = nome do produto 2; nada grava, nem a mudança do produto 1 (PI);
  - mesma pedida com a célula escrita de outro jeito (tamanho com pedida 0 a mais, número como texto) → passa (canon);
  - mudar só `recebida`/`defeito`, data de entrega, NF, responsável do produto 2 pelo Salvar → passa;
  - `receber_item_oc_p_acabado` do produto 2 com a mesma pedida → passa: item `recebido`, `cad_grades.grades_planejadas` = pedida, CQ pendente criado, status do cabeçalho derivado; receber o último item deixa a OC `recebido` (PI, com o landed recalculado);
  - tirar o produto 2 da OC (payload sem o item) → `lacrado_pedido_travado`; tirar o produto 3 (aberto) → passa;
  - `excluir_oc_p_acabado` da OC → `lacrado_pedido_travado` e a OC continua inteira; com o produto 2 reaberto → exclui (PI);
  - `vincular_oc_p_acabado(oc, NULL)` numa OC de 1 produto lacrado → `lacrado_pedido_travado`;
  - **pedido que nasce igual:** produto 4 lacrado, sem OC, com quantidade por cor e proporção que repartem igual à grade do card: `fazer_pedido_p_acabado` → cria a OC; `salvar_oc_p_acabado_itens` com `{produto_acabado_id, do_produto: true}` numa OC aberta → entra; `vincular_oc_p_acabado(oc, produto 4)` → entra (PI);
  - **pedido que nasceria diferente:** produto 5 lacrado cuja grade do card foi editada à mão antes do lacre (tamanhos diferentes da repartição) → `fazer_pedido_p_acabado` → P0001 `lacrado_pedido_difere`, `HINT` = nome do produto 5, nenhuma OC criada (nem a dos outros produtos do mesmo pedido); idem "Adicionar produto" e vincular; item avulso digitado com `produto_acabado_id` do produto 5 e pedida diferente da grade → `lacrado_pedido_difere`; com pedida igual à grade → entra;
  - item avulso sem produto e item de produto SEM card: mudar pedida, tirar e excluir passam;
  - **produto:** `salvar_produto_acabado` do produto 2 mudando só o nome, com as mesmas variantes (apaga e reinsere) → passa no commit simulado (`IMMEDIATE` + `DEFERRED`, D13) [Review Focus 7], e um segundo Salvar igual logo depois também passa; mudando a `qtd` de uma cor mantendo o total → `lacrado_grade_travada` no commit simulado; reabrir e mudar a `qtd` → passa (o retrato não ficou preso); fechar de novo e mudar → recusa; mudando `qtd_total` ou um peso da `grade_proporcao` → `lacrado_grade_travada` na hora; `limpar_produto_acabado` → recusa; trocar só o `peso` ou a cor de uma variante → passa (D11a) (PI: `salvar_produto_importado`);
  - `UPDATE produtos_acabados SET modelo_id = NULL` do produto 2 como `authenticated` → `lacrado_grade_travada`; `SET mix_id = …` → passa; ligar produto novo a um card (nulo → card) → passa;
  - **porta direta da pedida:** como `authenticated`, `UPDATE ocs_p_acabado_itens SET grade_detalhe = …` → erro de permissão do Postgres (`42501 permission denied for table`); idem INSERT e DELETE; idem nas 2 tabelas de variantes. Anti-drift: `has_table_privilege('authenticated', t, 'INSERT'|'UPDATE'|'DELETE')` = false para `ocs_p_acabado_itens`, `ocs_importado_itens`, `ocs_p_acabado`, `ocs_importado`, `produto_acabado_variantes`, `produto_importado_variantes`, e em `produtos_acabados`/`produtos_importados` o UPDATE do cliente só nas colunas `mix_id` e `modelo_id` (se alguém abrir a porta, o teste falha e manda rever a D15);
  - reabrir o produto 2 → a mesma mudança de pedida passa; fechar de novo trava de novo; sem JWT (psql) a mudança passa;
  - ACL: nenhuma das funções novas é executável por `anon` nem por `authenticated`.
  `lacrado-corrida.test.ts`, caso (d) (2 conexões, COMMIT de verdade, OC e card descartáveis): B abre txn e fecha o lacrado; A chama `salvar_oc_p_acabado_itens` mudando a pedida e ESPERA; B dá COMMIT; A recebe `lacrado_pedido_travado`. Inverso: A abre txn e muda a pedida; B chama `fechar_lacrado` e ESPERA; A dá COMMIT; B fecha SEM P0409 (a pedida não sobe o `rev` do card, D6) e a pedida lacrada é a de A. Sem 40P01.
- [ ] **Step 2:** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/lacrado-pedido.test.ts tests/integration/lacrado-corrida.test.ts` → falham (a pedida muda).
- [ ] **Step 3: migration** (`BEGIN … COMMIT`; `lock_timeout 1500ms`; 55P03 = nada mudou). 4 auxiliares + 4 funções de gatilho + 8 `CREATE TRIGGER` em 6 tabelas (2 nos itens, 2 nos produtos, 4 nas variantes). **Horário calmo**: `CREATE TRIGGER` pega ShareRowExclusive em cada tabela. Antes de escrever, conferir na cópia se `CREATE TRIGGER` em `produtos_acabados`/`produtos_importados` prende tabelas de auth/storage, como já aconteceu com `DROP TRIGGER` em `modelos` (P-137); se prender, registrar no cabeçalho da migration. Guarda da ida: 470000 e 480000 vivas (`_lacrado_grade_canon` existe); os 8 gatilhos ausentes ou já no DEPOIS; `has_table_privilege` do `authenticated` nas 6 tabelas = false (senão P0001 e nada muda). Pós-condição: 8 gatilhos, `prosecdef = true` nas 4 funções de gatilho, EXECUTE negado a `anon` e `authenticated` nas 8 funções. `_down` = FREIO: as 4 funções de gatilho viram passa-direto (`CREATE OR REPLACE`, sem trava de tabela). `_down_drop` = DROP dos 8 gatilhos e das 8 funções (exige as funções neutras).
- [ ] **Step 4:** verdes. Regressão de quem grava OC e produto, com `LACRADO_TXN=1`: `tests/integration/urg-r13-*.test.ts`, `produto-acabado.test.ts`, `pa-linha-status.test.ts`, `pi-linha-status.test.ts`, `integracao-*.test.ts` que salvam produto comprado, e os testes de importado (`grep -rl "salvar_produto_importado\|salvar_oc_importado_itens" tests/integration`).
- [ ] **Step 5:** medir o custo: `EXPLAIN (ANALYZE)` de um `salvar_oc_p_acabado_itens` de OC com 10 produtos NÃO lacrados, antes e depois (critério: diferença < 5 ms; o caso comum sai no bloco (1) da regra sem ler nenhuma tabela). Entregar: `feat(banco): lacrado trava o pedido da OC do comprado (510000)`.

### Task 3: migration `490000` — permissão à prova de escalada (45 min; revisão Opus)

**Files:**
- Create: `supabase/migrations/20261231490000_lacrado_permissao.sql`, `…_down.sql`
- Test: `tests/integration/lacrado-permissao.test.ts`
- Modify (pinos): os testes que fixam o md5 de `_exige_delegacao_preco`/`fn_preco_perm_so_rpc` (`grep -rl "fd8ea531\|9ed7aa99" tests/`) passam a aceitar o sucessor (padrão `md5LossSucessor`); nunca trocar o número à mão.

- [ ] **Step 1: testes que falham:** `set_user_permissions`/`salvar_papel`/`definir_papel_usuario` dando `criacao_planejamento:fechar_lacrado` por quem NÃO a tem → 42501 `preco_sem_delegacao: criacao_planejamento:fechar_lacrado` (inclusive `tenant_admin`); por quem a tem → grava; super admin → grava; INSERT direto em `user_permissions`/`papel_permissoes` com a chave como `authenticated` → 42501; depois da ida nenhuma linha com a chave existe (sem backfill); as 4 chaves antigas seguem iguais.
- [ ] **Step 2:** rodar → falha (a chave nova passa sem delegação).
- [ ] **Step 3: migration:** troca exata da lista `ARRAY[…]` nas 2 funções (acrescenta a 5ª chave no fim). Guarda md5 ANTES `fd8ea531…`/`9ed7aa99…` (completos, lidos da cópia) ou DEPOIS. Só catálogo, qualquer hora. `_down` devolve os 2 textos (linhas com a chave nova ficam inertes).
- [ ] **Step 4:** verde + `tests/integration/fechamento-delegacao.test.ts` e `fechamento-colunas.test.ts`.
- [ ] **Step 5:** entregar: `feat(banco): permissao Fechar/reabrir lacrado com delegacao (490000)`.

### Task 4: migration `500000` — "Lacrado" como status no Exportar e no Relatório (1 h; revisão Opus)

**Files:**
- Create: `supabase/migrations/20261231500000_lacrado_status_exportar_relatorio.sql`, `…_down.sql`
- Modify: `src/lib/status-planejamento.ts`, `tests/integration/status-lacrado-molde.test.ts` (casos 10–12)
- Test: `tests/unit/status-planejamento.test.ts`

**Interfaces — Produces** (`src/lib/status-planejamento.ts`):
- `type StatusExibido = StatusPlanejamento | "lacrado"`
- `statusExibido(status: string | null | undefined, lacrado: boolean | null | undefined): StatusExibido` — efetivo `reprovado` → `"reprovado"`; senão `lacrado === true` → `"lacrado"`; senão o efetivo.
- `rotuloStatusExibido(status, lacrado): string` — "Lacrado" para `"lacrado"`.
- `STATUS_EXIBIDO`: ordem Em planejamento · Em desenvolvimento · Aprovado · Lacrado · Reprovado.
- `statusLiberaOrdem`/`statusAoEnviarOrdem` NÃO mudam (seguem o status gravado).

- [ ] **Step 1: testes que falham:** unit da tabela-verdade acima (lacrado + reprovado = Reprovado; lacrado + NULL = Lacrado); integração: `_exportar_produtos_core` devolve `status_planejamento = 'Lacrado'` para card lacrado não reprovado e `lacrado = 'Sim'` continua; `_relatorio_dim_sql('etapa_planejamento')` rotula "Lacrado"; anti-drift caso 12 compara os 2 `CASE` do SQL com `STATUS_EXIBIDO`.
- [ ] **Step 2:** rodar → falham.
- [ ] **Step 3:** lib TS + migration, por troca exata sobre o texto vivo (lido na cópia):
  - `_exportar_produtos_core` (md5 `894a1594`), ramo `WHEN 'status_planejamento' THEN to_jsonb(CASE coalesce(nullif(btrim(coalesce((r.mo).status_planejamento,'')),''),'em_planejamento') WHEN …` (:394): embrulhar em `CASE WHEN (r.mo).lacrado IS TRUE AND lower(btrim(coalesce((r.mo).status_planejamento,''))) <> 'reprovado' THEN 'Lacrado' ELSE <o CASE de hoje> END`. O ramo `WHEN 'lacrado'` (:395) não muda.
  - `_relatorio_dim_sql` (md5 `aee3188d`), ramo `WHEN 'etapa_planejamento'` (:50-52): o subselect que hoje monta `x.v` a partir de `m.status_planejamento` passa a devolver `'lacrado'` quando `m.lacrado IS TRUE` e o status não é reprovado, e o `CASE x.v` ganha `WHEN 'lacrado' THEN 'Lacrado'`. **A chave crua `k` muda para `lacrado` nesses cards** (sem isso o Relatório não agrupa nem filtra "Lacrado"; é o mesmo tipo de mudança de quando `aprovado` entrou). Efeito a registrar no Manual e no CLAUDE.md: relatório salvo que filtra "Em desenvolvimento"/"Aprovado" deixa de contar o card lacrado. Antes de fixar o texto, conferir quem lê a chave: `src/lib/relatorio/catalogo.ts:8,52` e os filtros de relatório salvos (`grep -rn "etapa_planejamento" src tests`).
  Só catálogo, qualquer hora. `_down` devolve os 2 textos.
- [ ] **Step 4:** verdes + `tests/unit/campos-export.test.ts`.
- [ ] **Step 5:** entregar: `feat(banco): Lacrado aparece como status no Exportar e no Relatorio (500000)`.

### Task 5: libs do front — lacre, permissão, mensagens (1 h; revisão Sonnet)

**Files:**
- Create: `src/lib/lacrado.ts`; Test: `tests/unit/lacrado.test.ts`
- Modify: `src/lib/permissions-catalog.ts:187` (seção nova logo depois de `fechar_preco`), `src/hooks/useAuth.tsx:22-25`, `src/lib/preco-permissao.ts:33-46`, `src/lib/erro-mensagem.ts` (junto de `mensagemFechamento` :832 e na cadeia de `mensagemErro` :957), `src/lib/audit-legivel.ts:46-47,113,134-137`
- Modify (testes que enumeram chaves): `tests/unit/cadastro-exige-peca-teste.test.ts:178-185`, `tests/integration/fechamento-colunas.test.ts:109-126`, `tests/unit/fechamento-ui.test.ts:188-212`, `tests/unit/preco-delegacao-editor.test.ts:86-92,189`, `tests/unit/manual-estrutura.test.ts:118`

**Interfaces — Produces** (`src/lib/lacrado.ts`, puro):
- `CHAVE_FECHAR_LACRADO = "criacao_planejamento:fechar_lacrado"`
- `type Lacre = { lacrado: boolean; em: string | null; porNome: string | null }`
- `lacreDaLinha(m: { lacrado?: boolean | null; lacrado_em?: string | null; lacrado_por_nome?: string | null } | null | undefined): Lacre`
- `textoLacre(l: Lacre, tz: string): string` — "Fechado por Fulano, dd/mm hh:mm" ou só "Fechado" (lacrado antigo) [Review Focus 3]
- `textoGradeLacrada(l: Lacre): string` — "Grade travada: produto lacrado por Fulano. Para mudar a grade, reabra o lacrado." (sem nome: "…produto lacrado. Para mudar…")
- `estadoBotaoLacrado(a: { lacre: Lacre; podeFechar: boolean; sujo: boolean; ocupado: boolean; reprovado: boolean; temGrade: boolean }): { rotulo: "Fechar" | "Reabrir"; desabilitado: boolean; motivo: string | null }` — sem permissão: desabilitado com "Você não tem a permissão Fechar/reabrir lacrado."; sujo bloqueia fechar E reabrir ("Salve as alterações do card antes."); reprovado/sem grade bloqueiam só fechar.
- `rpcLacrado(acao: "fechar" | "reabrir", modeloId: string, rev: number): { nome: string; args: Record<string, unknown> }`
- `aplicarRetornoLacre(linha, retorno)` — grava `lacrado`, `lacrado_em`, `lacrado_por_nome`, `rev` na linha do cache.
- Em `preco-permissao.ts`: `podeFecharLacrado(canEdit)`; a chave entra em `ehChavePreco` (é o que faz o `PermissoesModal` aplicar a trava de delegação, :49/:90/:492).
- Em `erro-mensagem.ts`: `mensagemLacrado(e): string | null` traduz as 5 recusas; `lacrado_grade_travada` usa `e.details` como nome (o `exportar_salvar_grades` devolve o motivo como texto: tratar também o prefixo no `textoMotivo` de `src/lib/exportar/salvar-grades.ts`).
- Em `audit-legivel.ts`: rótulos "Lacrado em" (data formatada) e "Lacrado por".

- [ ] **Step 1:** testes unit que falham para cada função acima (valores exatos dos textos) e a chave nova nas listas enumeradas.
- [ ] **Step 2:** `npx vitest run tests/unit/lacrado.test.ts tests/unit/erro-mensagem.test.ts tests/unit/audit-legivel.test.ts tests/unit/cadastro-exige-peca-teste.test.ts` → falham.
- [ ] **Step 3:** implementar. **Step 4:** verdes + `npx tsc --noEmit`. **Step 5:** entregar: `feat(lacrado): regras puras, permissao e mensagens`.

### Task 6: Sheet do Planejamento — botão, status e grade travada (2 h 30; revisão Sonnet)

**Files:**
- Create: `src/components/planejamento/planejamento-detail/LacradoBotao.tsx`, `…/useLacrado.ts` (molde `useFechamento.ts`)
- Modify: `…/InfoGeraisSecao.tsx:133-157`, `PlanejamentoDetail.tsx` (:292-298 leitura, :1397-1411 hook/permissão, :577-578 prop da ficha, :1609-1626 motivo do comprado), `…/helpers.ts:136-141,166-174,315-316`, `modelo-shared.ts:111-112,181,223-224`, `…/ficha/useFichaTecnica.ts:165-181`, `…/ficha/secoes/BomSecoes.tsx:126-131,205-218`, `…/useImportarDados.ts`, `…/usePlanejamentoSave.ts:500-509`
- Test: `tests/unit/lacrado-sheet.test.ts` (render); ajustar `tests/unit/planejamento-info-gerais.test.ts:21-51`, `planejamento-detail-helpers.test.ts:522-523,641-660`, `planejamento-draft.test.ts:137-150`, `salvar-card-nucleo.test.ts:119,137`

- [ ] **Step 1: testes de render que falham:** (a) o Select Não/Sim sumiu; no lugar, botão "Fechar" ao lado do Status; fechado mostra "Reabrir" + `textoLacre`; (b) clicar abre AlertDialog; confirmar chama `fechar_lacrado` com `_rev_base` = `rev` do card; (c) com rascunho sujo o botão fica desabilitado com o motivo; sem a permissão aparece desabilitado com o motivo (não some); (d) fechado: o Select de Status vira leitura com "Lacrado" (ou "Reprovado" se reprovado); (e) fechado: a grade fica desabilitada com `data-testid="aviso-grade-lacrada"` = `textoGradeLacrada`, e consumo/aviamentos seguem editáveis; proporção, total por cor e "Cálculo automático" desabilitados; cor do Tecido 1 que tem grade não troca nem sai; (f) o payload do cabeçalho NÃO leva a chave `lacrado`; (g) P0409 no fechar relê o card e mostra "Outra pessoa salvou; confira a grade e feche de novo"; (h) Duplicar/nova versão nasce sem `lacrado`, `lacrado_em`, `lacrado_por_nome`.
- [ ] **Step 2:** `npx vitest run tests/unit/lacrado-sheet.test.ts` → falha.
- [ ] **Step 3:** implementar. `lacrado` sai do Draft e do merge (vira leitura do card em cache, como os selos de fechamento); `useLacrado` no sucesso faz `setQueryData(["modelo", id])` com `aplicarRetornoLacre` e invalida `["modelo", id]`, `["modelos-planejamento"]`, `["modelos-desenvolvimento"]`, `["plan-tecido-modelos"]`; o diálogo fica fora de `<fieldset disabled>`. A trava da grade é um motivo PRÓPRIO (`gradeLacrada`), separado do `MotivoSomenteLeitura` da ficha inteira: só a grade, a proporção e as cores com grade. No comprado, `motivoGradeSomenteLeitura` ganha o ramo lacrado. "Importar dados" não oferece a área Grade em card lacrado; o prefill pendente não altera a grade.
- [ ] **Step 4:** verdes + `tests/unit/fechamento-ui.test.ts`, `tests/unit/_fix_hidratacao/planejamento-leitor-navega.test.ts`, `npx tsc --noEmit`.
- [ ] **Step 5:** entregar: `feat(lacrado): botao Fechar/Reabrir no Sheet e grade travada`.

### Task 7: listas, filtros e edição em massa (1 h 15; revisão Sonnet)

**Files:**
- Modify: `src/routes/_authenticated/criacao.planejamento.tsx` (:490 select, :725-726, :774, :1251, :1522-1566), `criacao.desenvolvimento.tsx` (:316, :488-489, :912), `src/lib/filtros-status-lacrado-molde.ts:44-55`, `src/components/planejamento/modelo-shared.ts:33-40`, `src/components/planejamento/grade/useProdutosGrade.ts:36-40`, `src/lib/produto-grade/celulas.ts:134,165-167`, `linhas.ts:128-132`, `src/lib/produto-grade/grade-revenda.ts:53-70`
- Test: `tests/unit/filtros-status-lacrado-molde.test.ts`, `tests/unit/produto-grade-toggle.test.ts`

- [ ] **Step 1: testes que falham:** `passaStatusLacradoMolde` filtra o Status pelo valor EXIBIDO (card lacrado com `planejado` aparece em "Lacrado" e não em "Em desenvolvimento"; lacrado + reprovado aparece em "Reprovado"); o filtro Lacrado Sim/Não segue igual; selo do card usa `rotuloStatusExibido` com cor própria coerente com a borda verde (`STATUS_TOM.lacrado`); a lista tipo Excel mostra "Lacrado" e `motivoGradeRevendaSomenteLeitura` devolve `textoGradeLacrada`.
- [ ] **Step 2:** rodar → falham. **Step 3:** implementar; os selects ganham `lacrado_em, lacrado_por_nome` logo depois de `lacrado` (a sequência proibida do `produto-grade-toggle` continua proibida). O `BulkEditDialog` não muda: `STATUS_OPTS` continua com 4 opções (só o botão coloca "Lacrado").
- [ ] **Step 4:** verdes + `npx tsc --noEmit`. **Step 5:** entregar: `feat(lacrado): status Lacrado nas listas e filtros`.

### Task 8: Plan. Tecido, Produto Acabado/Importado, OC do comprado e Exportar (3 h 15; revisão Sonnet)

**Files:**
- Modify: `src/components/plan-tecido/PlanTecidoSheet.tsx` (:545-558 select, :764-766, :1136, :1204 tratamento do erro, :2394), `src/components/plan-tecido/ModelCard.tsx` (:313-314, :435, :780-789, :819), `src/lib/plan-tecido/salvar-cards.ts:24-38`
- Modify: `src/components/produto-acabado/ProdutoCard.tsx` (:359, :440-447, :577, :880-910), `ProdutoAcabadoSheet.tsx` (select com embed `modelos(lacrado, lacrado_por_nome)`), `src/components/produto-importado/ProdutoImportadoCard.tsx` (:316-318, :712, :759-804), `ProdutoImportadoSheet.tsx`
- Modify: `src/lib/exportar/colunas-editaveis.ts:117-126`, `src/components/exportar/PreviaTabela.tsx:158-163`
- Modify (OC do comprado, D12 a D14): `src/lib/lacrado.ts`, `src/lib/erro-mensagem.ts` (`mensagemLacrado`), `src/lib/oc-multi-itens.ts` (`motivoNaoTirar` :29, `motivoNaoExcluirOc` :36), `src/components/oc-p-acabado/queries.ts:7-8` e `src/components/oc-p-importado/queries.ts:10-11` (embed), `…/oc-p-acabado/itens.ts` (`ItemOcPa` :22, `itemDeRow` :85, `itemParaPayload` :177) e o espelho em `…/oc-p-importado/itens.ts`, `OcPaItem.tsx` (:78, :101-107, :171-225, :245, :271-275), `OcImpItem.tsx`, `OcPaDialog.tsx` (:196 leitura, o erro do Salvar e do Receber, :664 `motivoNaoTira`), `OcImpDialog.tsx`, `src/routes/_authenticated/entrada-saida.oc-p-acabado.tsx` (:163, :290) e `entrada-saida.oc-p-importado.tsx`, `src/components/shared/OcVinculadaProduto.tsx` (desvincular), `src/components/shared/PedidoOcLoteWizard.tsx` (erro do pedido)
- Test: `tests/unit/lacrado-plan-tecido.test.ts`, `tests/unit/lacrado-comprado.test.ts`, `tests/unit/lacrado-oc.test.ts`, `tests/unit/colunas-editaveis.test.ts`; ajustar `tests/unit/r13-*.test.ts` que fixam o texto de `SELECT_OC` ou de `motivoNaoTirar`

**Interfaces — Produces (OC do comprado):**
- `src/lib/lacrado.ts`: `textoPedidoLacrado(l: Pick<Lacre, "porNome">): string` = "Pedido travado: produto lacrado por Fulano. Para mudar o pedido, reabra o lacrado." (sem nome: "Pedido travado: produto lacrado. Para mudar o pedido, reabra o lacrado."); `textoPedidoDifere(produto: string | null): string` = "O pedido de <produto> sairia diferente da grade lacrada. Reabra o lacrado, acerte a quantidade do produto ou a grade e feche de novo." (sem nome: "O pedido deste produto sairia…"); `MOTIVO_LACRADO_NAO_SAI_DA_OC = "Produto lacrado: reabra o lacrado para tirar da OC"`; `MOTIVO_LACRADO_NAO_EXCLUI_OC = "Há produto lacrado: reabra o lacrado para excluir a OC"`.
- `erro-mensagem.ts`: `mensagemLacrado` traduz `lacrado_pedido_travado` (usa `e.details` como nome) → `textoPedidoLacrado`, com o nome do produto (`e.hint`) na frente quando vier ("Vestido X: Pedido travado…"); `lacrado_pedido_difere` → `textoPedidoDifere(e.hint)`.
- `itens.ts` (Acabado e Importado): o item ganha `lacre: Lacre`, lido do embed `produto.modelo` por `lacreDaLinha`; item sem produto ou sem card = aberto. `itemParaPayload(i, base?)`: com `i.lacre.lacrado` e `base` (o item como veio do servidor), manda `grade_detalhe.pedida` e `qtd_total` da BASE (recebida e defeito continuam os do rascunho).
- `oc-multi-itens.ts`: `motivoNaoTirar(item, nItens)` devolve `MOTIVO_LACRADO_NAO_SAI_DA_OC` quando `item.lacre?.lacrado` e o item tem peça pedida (antes das regras de hoje); `motivoNaoExcluirOc(itens)` devolve `MOTIVO_LACRADO_NAO_EXCLUI_OC` quando algum item é assim.

- [ ] **Step 1: testes que falham:** Plan. Tecido: card lacrado mostra a faixa "Grade travada: produto lacrado por Fulano" e desabilita SÓ pç por cor, células da grade, proporção, distribuir por loja e tirar cor com grade; tecido, forro, preço e status seguem editáveis (não é o `soLeitura` do card inteiro); a recusa `lacrado_grade_travada` do Salvar vira toast com o texto traduzido e relê `["plan-tecido-modelos", colecaoId]`. Comprado: proporção, quantidade por cor, tirar variante com grade e "Aplicar ao card" desabilitados com o motivo. Além disso a quantidade total do produto fica cinza; **"Fazer pedido" e a seleção para o pedido em lote continuam habilitados** em produto lacrado (D14), e a recusa `lacrado_pedido_difere` do assistente vira toast com `textoPedidoDifere`. Exportar: `motivoGradeTravada` devolve `textoGradeLacrada` para linha com `lacrado = "Sim"` e a célula `gplan__*` fica só leitura.
  **OC do comprado** (`lacrado-oc.test.ts`, Acabado e Importado): (a) `SELECT_OC` pede `lacrado, lacrado_por_nome` dentro de `modelo:modelo_id(…)`; (b) item de produto lacrado mostra a faixa `data-testid="aviso-pedido-lacrado"` = `textoPedidoLacrado` e fica CINZA em: células da Grade pedida, Qtd total, "Redistribuir por peso", pesos da proporção por tamanho, e na tabela de variantes a quantidade, o peso, a cor, "adicionar variante" e remover; (c) no mesmo item seguem EDITÁVEIS: valor unitário, desconto, nome, REF do fornecedor, composição, categoria, e todo o bloco de recebimento (recebida, defeito, data, NF, responsável, devolução, revisão) com o botão "Marcar este produto como recebido"; (d) os OUTROS itens da mesma OC não mudam nada; (e) "Tirar da OC" do item lacrado desabilitado com o motivo, e Excluir OC (no Sheet e na lista) desabilitado com o motivo; (f) `itemParaPayload` do item lacrado manda a pedida e a quantidade total da base mesmo com o rascunho mexido; (g) **aba aberta antes do lacre:** quando a releitura da OC traz `lacre.lacrado = true` num item cuja pedida/quantidade o usuário tinha mexido, o rascunho dessas células volta ao servidor, as marcas de "tocado" delas são limpas e sai 1 toast "<produto> foi lacrado: as mudanças no pedido dele foram desfeitas"; o resto do rascunho (outros itens, valores, recebimento) fica; (h) recusa `lacrado_pedido_travado` no Salvar ou no Receber: toast com o texto traduzido, `invalidateQueries(["oc-p-acabado", ocId])` (Importado: a chave equivalente) e cai no caso (g); o usuário salva de novo e passa; (i) "Adicionar produto" lista produto lacrado normalmente; a recusa `lacrado_pedido_difere` vira toast e o item pendente continua na lista para ser removido; (j) card do produto (`OcVinculadaProduto`): "desvincular" desabilitado com `MOTIVO_LACRADO_NAO_SAI_DA_OC`; "Vincular" segue habilitado; (k) lacrado antigo (sem nome): textos sem "por Fulano".
- [ ] **Step 2:** rodar → falham. **Step 3:** implementar. Na OC, a trava do lacrado é um motivo PRÓPRIO (`pedidoLacrado`), separado do `valoresTravados` de hoje (`OcPaItem.tsx:78`, produto recebido, que também congela valor e desconto): produto lacrado e ainda não recebido congela só a pedida e a quantidade. As telas da OC não recebem aviso do lacre em tempo real (o canal escuta só a OC, D11d): descobrem quando a OC é relida por outro motivo (Salvar de outra pessoa na mesma OC) ou pela recusa. **Step 4:** verdes + `tests/unit/plan-tecido-card-travado.test.ts`, `plan-tecido-salvar-cards.test.ts`, `tests/unit/r13-*.test.ts`, `npx tsc --noEmit`.
- [ ] **Step 5:** entregar em 2 commits: `feat(lacrado): Plan. Tecido, comprado e Exportar espelham a grade travada` e `feat(lacrado): OC do comprado espelha o pedido travado`.

### Task 9: Manual (45 min; revisão Sonnet)

**Files:**
- Modify: `src/lib/manual/conteudo/criacao.ts` (:57-58, :71-79, :724-727; uma frase nos trechos do Plan. Tecido :351/:373; e nos do Produto Acabado :574 e Importado :603), `src/lib/manual/conteudo/entrada-saida.ts` (OC de Produto Acabado :272-293 e de Importado :360-388), `src/lib/manual/conteudo/outros.ts:258-261`
- Modify: `tests/unit/manual-status-lacrado-molde.test.ts:29`

- [ ] **Step 1:** o teste passa a exigir, no verbete `lacrado`: "Fechar", "Reabrir", "trava a grade", "grade real", "Fechar/reabrir lacrado", "pedido"; e a proibir "não trava nada". Exigir também, no texto da OC de Produto Acabado e no da OC de Importado, "lacrado" e "reabra". **Step 2:** rodar → falha.
- [ ] **Step 3:** reescrever o verbete: o que o botão faz, quem pode, o que trava (grade planejada em todas as telas) e o que continua livre (grade real, CQ, recebimento, demais campos), que o status mostra "Lacrado", que reprovado vence, que reabrir devolve o status de antes, que lacrado e custo fechado são independentes. Status: 5ª opção "Lacrado" (só pelo botão).
  Texto a acrescentar (pode ajustar a forma, não o conteúdo):
  - no verbete `lacrado`: "No produto comprado (Produto Acabado e Importado), o lacrado trava também o pedido: dentro da Ordem de Compra, a grade pedida e a quantidade total desse produto não mudam mais, ele não sai da OC e a OC não pode ser excluída. Para mudar o pedido, reabra o lacrado, mude e feche de novo. Receber o produto, lançar as quantidades recebidas e com defeito, a nota e os valores continuam livres. Um produto já lacrado ainda pode entrar num pedido novo, desde que o pedido saia igual à grade lacrada; se sair diferente, o sistema avisa e pede para reabrir e acertar."
  - na OC de Produto Acabado e na de Importado: "Produto lacrado: a grade pedida, a quantidade total, a proporção e as cores desse produto aparecem em cinza, com o nome de quem lacrou. Os outros produtos da mesma OC continuam editáveis. Tirar o produto da OC e excluir a OC ficam bloqueados enquanto ele estiver lacrado. O recebimento funciona normalmente."
  - no Produto Acabado e no Importado: "Com o produto lacrado, a proporção, a quantidade total, a quantidade por cor e o botão Aplicar ao card ficam em cinza. O botão Fazer pedido continua funcionando quando o pedido sai igual à grade lacrada."
- [ ] **Step 4:** `npx vitest run tests/unit/manual-status-lacrado-molde.test.ts tests/unit/manual-estrutura.test.ts` verdes. **Step 5:** entregar: `docs(manual): lacrado trava a grade`.

### Task 10: fecho — Passo 0, ensaio de ida e volta, documentação (1 h 50; Sonnet; revisão final Opus)

**Files:**
- Create: `supabase/consultas/lacrado_passo0.sql`
- Modify: `CLAUDE.md` (bloco "Status/Lacrado/Molde": Lacrado agora trava; invariante nova "grade lacrada"; na invariante 13, o pedido travado do comprado, D12 a D14; ordem de ida/volta), `tests/README.md` (gancho `LACRADO_TXN`)

- [ ] **Step 1: Passo 0** (só leitura, `BEGIN READ ONLY`), 1 linha por loja + totais: cards com `lacrado = true`; destes, reprovados; destes, sem linha de grade com peça; destes, já enviados à Explosão; linhas de grade com peça e `grade_total` nulo ou ≠ soma sem `sobra_confirmada_em` (total e só dos lacrados: > 0 nos lacrados = PARE, ver D1); CADs cuja planejada difere do card (informativo); md5 vivo de `_exige_delegacao_preco`, `fn_preco_perm_so_rpc`, `_exportar_produtos_core`, `_relatorio_dim_sql` = ANTES; gatilhos `trg_aab_lacrado_*` e `trg_zy_lacrado_*` ausentes; linhas de `user_permissions`/`papel_permissoes` com a chave nova = 0. **PARE** se algum md5 não bate. O número de lacrados vai ao dono antes da liberação (na cópia: 0).
  **Bloco do comprado (decisão de 18/dez), também 1 linha por loja + totais:** (a) cards lacrados de origem revenda e importado; (b) destes, com item de OC **em aberto** (`status = 'encomendado'`): **são os pedidos que ficam travados na hora do deploy**; listar nº da OC, produto e quantidade; (c) dos de (b), quantos têm pedida diferente da grade do card (ficam congelados diferentes, D11e; informativo); (d) OCs em aberto com pelo menos 1 produto lacrado (não poderão ser excluídas nem perder esse produto); (e) lacrados comprados SEM OC cujo pedido nasceria diferente da grade do card (comparar `_ocpa_item_de_produto`/`_oci_item_de_produto` com `modelo_grades`, só leitura): precisarão reabrir para fazer o primeiro pedido (informativo); (f) `has_table_privilege('authenticated', …)` de INSERT/UPDATE/DELETE nas 6 tabelas da D12 = false e, nos 2 produtos, UPDATE do cliente só em `mix_id`/`modelo_id` (**PARE** se diferente: a guarda da 510000 recusaria); (g) md5 vivo das 9 funções da D12 e dos 2 `_salvar_produto_*_core` (`dfe00a46`, `cdab2753`): informativo, nenhuma é redefinida; se algum mudou, reler o corpo antes de aplicar (o apaga-e-reinsere das variantes e o diff por id dos itens são premissas da D12/D13). Referência da cópia: 0 lacrados; 71 produtos de revenda com card e OC em aberto. **Os números (b) e (d) vão ao dono junto com o total de lacrados, antes da liberação.**
- [ ] **Step 2: ensaio** na cópia por transação revertida: `470000 → 480000 → 490000 → 500000 → 510000` e a volta `510000_down → 500000_down → 490000_down → 480000_down → 470000_down`; conferir md5 de volta ao ANTES, colunas presentes, nenhum dado mudado (`select count(*) filter (where lacrado), count(lacrado_em) from modelos`).
- [ ] **Step 3:** suíte: `npm test` com `DATABASE_URL` local (as 20 falhas antigas conhecidas da baseline não contam), `npx tsc --noEmit`, `npm run build`.
- [ ] **Step 4: documentação** (CLAUDE.md): ida `[loss 400000 … 440000] → 470000 (horário calmo) → 480000 (horário calmo) → 490000 → 500000 → 510000 (horário calmo) → SITE → [loss 450000, depois do site]`; a 460000+ (corvo fase 2) não tem dependência com esta frente; aplicar por NOME EXATO (a ordem numérica não é a ordem de aplicação por causa da 450000). **Banco ANTES do site**; volta `SITE → 510000_down (FREIO) → 500000_down → 490000_down → 480000_down (FREIO) → 470000_down`, `_down_drop` opcionais depois (`510000`, depois `480000`, depois `470000`). Efeitos de janela: site velho + banco novo = quem trocar o Select "Lacrado" e salvar recebe recusa no Salvar inteiro até o site subir (publicar logo depois); site novo + banco velho = o botão chama RPC inexistente. Site velho + banco novo na OC: a tela antiga deixa editar a pedida de produto lacrado e o Salvar da OC inteira é recusado com texto não traduzido até o site subir. Dados que não voltam sozinhos: `lacrado_em`/`lacrado_por_nome` ficam; os cards lacrados continuam `lacrado = true` e, com o `_down`, voltam a ser só uma marca.
- [ ] **Step 5:** prévia 5190 para o dono conferir: fechar, tentar mudar a grade em cada tela, reabrir, 2 abas; no comprado: OC com 2 produtos e 1 lacrado (pedida cinza, o outro editável, receber o lacrado, tentar tirar e excluir), e "Fazer pedido" de um produto já lacrado. Entregar: `chore(lacrado): passo 0, ensaio e documentacao`.

## Ordem de execução e tempo

| Task | O quê | Constrói | Revisa | Tempo |
|---|---|---|---|---|
| 1 | 470000 colunas + RPCs | Sonnet | Opus | 1 h 45 |
| 2 | 480000 trava da grade | Sonnet | Opus | 2 h 45 |
| 2B | 510000 trava do pedido da OC | Sonnet | Opus | 2 h 15 |
| 3 | 490000 permissão | Sonnet | Opus | 45 min |
| 4 | 500000 status Exportar/Relatório | Sonnet | Opus | 1 h |
| 5 | libs do front | Sonnet | Sonnet | 1 h |
| 6 | Sheet | Sonnet | Sonnet | 2 h 30 |
| 7 | listas e filtros | Sonnet | Sonnet | 1 h 15 |
| 8 | Plan. Tecido, comprado, OC do comprado, Exportar | Sonnet | Sonnet | 3 h 15 |
| 9 | Manual | Sonnet | Sonnet | 45 min |
| 10 | fecho | Sonnet | Opus (final) | 1 h 50 |

Total: cerca de 19 h de agente, mais 3 h 15 de revisão (a decisão de 18/dez sobre a OC acrescentou cerca de 4 h: Task 2B, a parte da OC na Task 8 e os acréscimos das Tasks 2, 9 e 10). Em paralelo (banco 1→2→2B→3 numa trilha; 4→5→6→7→8→9 na outra, a partir da interface da Task 1) cabe em 9 h 30 a 10 h 30 de relógio. As Tasks 3 e 4 não dependem da 2; a 2B depende da 1 e da 2; a parte da OC na Task 8 depende só dos textos de recusa da 2B.

## Perguntas ao dono (recomendação pronta; o plano segue a recomendação se não houver resposta)

1. **Trocar a cor sem mudar as quantidades.** Num produto lacrado, trocar "Preto" por "Branco" numa cor que já tem grade mantém os mesmos números (vale igual para a cor dentro da OC do comprado). A tela vai bloquear essa troca. O banco, nesta entrega, só recusa mudar quantidade ou tirar a cor. **Recomendo** assim: o bloqueio na tela resolve o uso normal, e fechar também no banco pede um mecanismo maior, que pode vir depois.
2. **Produto comprado (revenda/importado). RESPONDIDA em 18/dez, 13h55:** "se estiver lacrado, isso não deve ser editável". A grade pedida da OC trava junto. Sem pergunta em aberto; o detalhe está em D12 a D14.
3. **Quem começa com a permissão.** Ninguém ganha sozinho: no dia do deploy só você (super admin) fecha e reabre, até dar a permissão a quem quiser. Quem hoje troca o campo Lacrado deixa de conseguir. Os produtos já marcados "Sim" ficam com a grade travada na hora (o Passo 0 mostra quantos são antes de você liberar). Só para ficar avisado; não precisa decidir nada.
4. **Consequências da trava do pedido (só para ficar avisado; seguem direto da sua decisão, não precisa decidir nada).** Com o produto lacrado: (a) ele não sai da OC e a OC que o contém não pode ser excluída; para isso, reabre-se o lacrado; (b) um produto lacrado que ainda não tem pedido pode ser pedido normalmente quando o pedido sai igual à grade lacrada; se a quantidade do produto estiver diferente da grade, o sistema pede para reabrir e acertar antes; (c) pedidos que já existiam e estavam diferentes da grade na hora do lacre ficam como estão; (d) no dia do deploy, os pedidos em aberto de produtos já marcados "Sim" travam na hora: o Passo 0 mostra quantos são antes de você liberar.
