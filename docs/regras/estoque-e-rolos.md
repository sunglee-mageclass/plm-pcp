# Estoque, rolos, extrato e CQ do tecido

> Leia ao mexer em: `_estoque_*_core`, baixas, rolos, OS, extrato, alertas e CQ do tecido.

4. **Estoque** — físico = recebido − baixa POR ITEM; baixa **sempre** no ledger
   `estoque_tecido_baixas` (nunca subtrair de coluna agregada). Reserva por `grade_total`/
   `variante_numero`. "- Metragem" = baixa de ajuste. **Fonte única = `_estoque_tecido_core`**:
   a tela (`estoque_tecido`), `estoque_tecido_por_artigo`, o dashboard (`dashboard_estoque`,
   `_dashboard_estoque_parado_core`) e `detalhe_estoque_variante` TODOS rolam esse core — nenhum
   re-implementa a conta (senão dá drift). `previsto` NÃO é clampado (pode ficar negativo: reserva
   > físico é sinal legítimo, ex.: cortou mais que comprou); só `fisico` clampa em ≥0.
   **Saldo POR ITEM = a MESMA regra do core** (R11, out/2026, `20261021100000`): `saldo_oc_item_m` (corte/“- Metragem”/criar
   rolo), o `rolo_supply` da prévia do Plan. Tecido e o `entregue_m` da Situação por OC só contam item **não cancelado** de OC
   com `status='recebido'`; recebido = `quantidade_recebida`, senão a **pedida** (0 se é reposição de troca); kg→m; menos as baixas
   DO PRÓPRIO item. OC encomendada = 0 no corte (continua previsão/reserva no `previsto` e no Plan. Tecido, que usa a pedida). Rolo
   separado não conta 2× na prévia quando a OC de origem já credita a coleção. R15a (out/2026) fechou o backlog: picker e
   `ocs_para_rolo` seguem a regra do core (ver "Estoque (R15a)" abaixo).
   ⚠️ **Estoque de AVIAMENTO é POR VARIANTE (cor base + apelido)** (ago/2026, `20260820140000`),
   espelhando o tecido: **fonte única `_estoque_aviamento_core`** reagrupa por
   `aviamento_id × variante_aviamento_id` (recebido/prev ← `ocs_aviamento_itens.variante_aviamento_id`;
   baixa ← `cad_aviamentos`/`ordens_saida_aviamento_itens`; reserva ← `modelo_aviamentos.variante_aviamento_id`
   + OS). A tela (`estoque_aviamento`, agora 1 linha por aviamento×variante), o dashboard
   (`_dashboard_estoque_core`) e a trava de saldo da OS (`baixar_os`) TODOS rolam esse core — os dois
   últimos **SOMAM as variantes por aviamento** (mantêm a granularidade por-aviamento sem re-implementar
   a conta; número idêntico ao anterior, diff-validado). Clamp de `fisico` passou de por-aviamento p/
   **por-variante** (idêntico ao tecido). **Regra de atribuição do LEGADO** (decisão do dono): linha com
   `variante_aviamento_id` NULL é atribuída à ÚNICA variante do aviamento quando ele tem exatamente 1
   (cobre TODO o backfill — cada aviamento com cor virou 1 variante); 0 ou 2+ variantes → bucket
   **"Sem variante"** (variante_id NULL, NÃO some). Σ por aviamento ≡ Σ das variantes (provado
   byte-a-byte, ZERO perda). `_estoque_aviamento_core` segue com EXECUTE revogado dos TRÊS (invariante #9;
   já teve IDOR aqui). ⚠️ **A OS de aviamento é POR VARIANTE** (FF#3 ago/2026, `20260820180000`):
   `salvar_os` grava `ordens_saida_aviamento_itens.variante_aviamento_id`; a trava de saldo do
   `baixar_os` deixou de SOMAR por aviamento e passou a valer POR (aviamento × variante), espelhando
   o bucketing do `_estoque_aviamento_core` (COALESCE variante→variante única do legado; join
   `IS NOT DISTINCT FROM`) — item sem variante recai na variante única (ou bucket "Sem variante" NULL,
   fisico ~0, que barra). `_estoque_aviamento_core` NÃO mudou (já era por variante; até o 63º — no 64º a baixa conta só o número informado e a reserva do modelo conta o loss, 440000: ver "Deploy 64º" › (a)). Idem **PCP
   "aviamentos enviados" é POR VARIANTE** (FF#2, `20260820170000`):
   `producao_terceirizados.aviamentos_enviados` guarda `{aviamento_id, variante_aviamento_id}` (era
   array de `aviamento_id`); `salvar_terceirizados` grava o jsonb OPACO (sem mudança de RPC — era o
   único leitor). Ver memória `project_variantes_aviamento`.
   ⚠️ **`estoque_zerado` foi APOSENTADO** (jul/2026, migração `20260727000000`): a ação de "zerar
   lote" já não existia; o conceito foi removido do banco (4 funções: `_estoque_tecido_core`,
   `detalhe_estoque_variante`, `ocs_disponiveis_variante`, `ocs_para_rolo`) e do front (badge
   "Zerado"). Os lotes que estavam zerados viraram **write-off explícito no ledger** (baixa de
   ajuste = recebido → físico 0), preservando físico/previsto (verificado byte-a-byte). Para
   "encerrar" um lote hoje, dê uma baixa de ajuste (não há mais flag). A coluna
   `ocs_tecido_itens.estoque_zerado` fica como vestígio inerte (sempre false, sem leitor).
   ⚠️ Excluir tecido/cor (Cadastro > Tecidos) é **só via RPC com guarda** `excluir_tecido`/
   `excluir_variante_tecido` (contam uso em OC/estoque/modelo/CAD/ordem e bloqueiam; senão
   apagam e devolvem as fotos p/ limpar storage DEPOIS). `estoque_tecido_baixas.variante_tecido_id`
   é **NO ACTION** de propósito (era CASCADE — apagava o ledger em silêncio); NÃO voltar p/ CASCADE.
   Índice único parcial `(artigo,cor,apelido)` barra variante duplicada; categorias via
   `set_artigo_categorias` (atômico).
   ⚠️ **Histórico (extrato) de movimentação por item (R3, out/2026; `20261103176000`/`177000`/`178000`):** botão "Histórico" por linha
   nas 3 abas do Estoque (Tecido, Aviamento, Insumo) abre um Sheet SÓ LEITURA (`src/components/estoque/ExtratoEstoqueSheet.tsx` +
   `useExtratoEstoque`, queryKey `["estoque-extrato", família, item]`; lib pura `src/lib/estoque-extrato.ts` — `montarExtrato`, fuso da
   loja OBRIGATÓRIO; `ReadOnlyScope value={false}` por dentro para quem só VÊ a página da OC não herdar o fieldset desabilitado).
   **O extrato é DERIVADO — nenhum ledger novo no tecido** e nenhuma conta nova: as RPCs `estoque_extrato_tecido/_aviamento/_insumo`
   (wrapper STABLE DEFINER: login → `_exige_modulos('entrada_saida')` → `user_can_view(<página da aba>)` → `42501 sem_permissao_ver:`;
   `_estoque_extrato_*_core` com EXECUTE revogado dos 3) leem as MESMAS fontes dos cores `_estoque_tecido_core`/`_estoque_aviamento_core`/
   `_estoque_etiqueta_core` (a ida da 177000 confere o md5 dos 3: 9140c253/f6eea936/e7681ebd) e o **saldo final do extrato = físico da
   linha** (reconciliação por construção: linha-base por fonte absorve o que o log não explica; `core_*` repetidos em todas as linhas do
   bucket → `confere`). Tecido: recebimento de OC (kg × rendimento do artigo do ITEM) + ledger `estoque_tecido_baixas` (origem
   `separacao_rolo`/`corte`/`ajuste`; separação de rolo = 2 linhas, soma 0) + OS baixada. **Aviamento/Insumo NÃO têm ledger:** a baixa é
   a Explosão ("a separar/a enviar" do CAD enviado ao corte; desde o 64º a baixa de aviamento conta SÓ o número informado, ver "Deploy 64º" › (a)); mudanças DEPOIS do envio ficam na tabela nova **`estoque_mov_log`**
   (`fn_estoque_mov_log`, 6 gatilhos AFTER STATEMENT com transição em `cad_aviamentos`/`cad_etiquetas`, só CAD `enviado_corte`; troca de
   chave no UPDATE = 2 linhas, sai/entra; RLS sem policy + REVOKE ALL; sem FK; nada retroativo; append-only por convenção). Datas
   antigas: `audit_log` (OC recebida, envio ao PCP, OS baixada) → coluna de data → "sem data" honesto (OC Insumo só tem a data de
   entrega); data só-DIA = meia-noite **NO FUSO DA LOJA** (`(d::timestamp AT TIME ZONE tz)`, NUNCA `d::timestamptz`); "Quem" = só o
   NOME. Saldo negativo: o extrato mostra o calculado e explica que a tela mostra 0 (físico nunca negativo). Fora do extrato: reservado,
   previsto e OC encomendada. Índice `idx_audit_log_registro (registro_id) WHERE registro_id IS NOT NULL` (178000, `CREATE INDEX
   CONCURRENTLY`, arquivo SOZINHO fora de txn). **Mudou a conta de um dos 3 cores → o anti-drift `urg-a3-extrato-reconcilia` falha
   ("regere a 177000 e rode a varredura").** Kit/volta/`_down_drop`: ver "Urgentes R1–R8".
5. **Rolos** — `ocs_tecido.is_rolo` (estoque físico por rolo); RPC `criar_rolo`; separar =
   baixa `separacao_rolo` (reversível); `modo_oc_rolo` filtra o que aparece no Desenvolvimento.
   ⚠️ **Excluir rolo é SÓ via RPC com guarda** `excluir_rolo` (`_rolo_em_uso` = EXISTS baixa no
   item do rolo OU vínculo de Dev → RAISE). O `.delete()` cru em `ocs_tecido` cascateava
   `ocs_tecido_itens → estoque_tecido_baixas` (ON DELETE CASCADE) e apagava o LEDGER em silêncio
   p/ rolo consumido/vinculado (mesma classe do #4). Rolo livre exclui ok (a baixa `separacao_rolo`
   fica no item de ORIGEM e volta pra OC via cascade do `rolo_id`).

- **Estoque (R15a; Achados MÉDIOS + LEVES, out/2026):** o item de origem de um rolo conta recebido − baixas e separar é TRANSFERÊNCIA. O painel "Estoque por OC" =
  core (Σ por OC + sem OC); a reserva se reparte por prioridade de vínculo, o último vínculo leva o resto. Picker e
  `ocs_para_rolo` seguem a regra do core. P-203 A: quando um item de OC passa a contar, o banco completa o "Faltou estoque" dos
  cortes — só o déficit, do mais antigo, com try-lock + SKIP LOCKED + orçamento de 4 s, NUNCA abortando o COMMIT. L6: também
  completa ao trocar o ARTIGO do item da OC ou o RENDIMENTO/unidade do artigo (2 gatilhos adiados `trg_deficit_corte_item_artigo`/
  `trg_deficit_corte_artigo_rend`, até 50 variantes por evento), no estorno de "- Metragem" (`_reverter_ajuste_estoque_core`) e no
  botão admin "Reprocessar faltas" (`reprocessar_faltas_corte`); o REVERTER do corte NÃO completa outros. P-214 B:
  correção única dos déficits existentes no deploy, auditada como "Sistema".

- **CQ do tecido em 3 estados (55º; `20261224200000_cq_tecido_estoque_buckets`):** por item recebido: Alerta (alerta em aberto) > OK
  (`cq_ok`) > Pendente — regra pura `src/lib/cq-tecido-estado.ts` ⇄ SQL (anti-drift pela fixture `tests/fixtures/cq-tecido-estado-casos.ts`);
  selo na lista de OC Tecido e 3 colunas na aba Estoque (`recebido_cq_ok_m/_pendente_m/_alerta_m` de `_estoque_tecido_core`/`estoque_tecido`;
  soma = `recebido_m`; físico/previsto intocados). DROP + CREATE (o RETURNS TABLE mudou; md5 do core 9140c253 → f0090afb). **Volta:**
  `_down` recusa enquanto outra função citar `recebido_cq_*` (desfazer antes quem consome as colunas).
