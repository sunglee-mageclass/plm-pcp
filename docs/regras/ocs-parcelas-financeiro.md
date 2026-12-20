# OCs, parcelas e Financeiro

> Leia ao mexer em: `/financeiro`, parcelas, vencimento manual, prazo, Data da Nota, itens de OC.

- **entrada-saida**: oc-tecido, oc-aviamento, rolos, estoque, **oc-p-acabado** (OC Produto
  Acabado/Revenda — abas Encomendadas · Recebidas · Estoque; página `entrada_oc_p_acabado`,
  gate `produto_acabado`; ver docs/mapeamento §2D e invariante 13; no ar)
- **financeiro**: calendário + lista + parcelas (a pagar) + serviços terceirizados. **Permissão
  POR ABA (F5c, P-112 A):** Calendário=`financeiro_calendario`, OCs=`financeiro_parcelas`,
  Resumo=`financeiro_resumo`, Serviços=`financeiro_servicos` (key nova; editar a aba Serviços =
  `canEdit("financeiro_servicos")`, as outras seguem `parcelas||calendario`); a página abre com
  qualquer uma; aba padrão = 1ª permitida; `?tab=` só se permitido; atalho do Calendário p/
  Serviços só com a permissão. Calendário/Resumo continuam mostrando/somando serviços (P-114 A).
  Backfill `20261009100000_financeiro_servicos_backfill.sql` roda LOGO DEPOIS do deploy (o front
  antigo apaga a linha nova ao salvar permissões). **Por aba também NO SERVIDOR** (Reforço de segurança S2, P-232 = D3 A,
  `20261031210000`): mudar parcela de OC exige editar `financeiro_parcelas` OU `financeiro_calendario` (gatilho
  `trg_parcela_permissao`) e parcela de serviço exige editar `financeiro_servicos` (`fn_servico_parcela_valor_pago`) — 42501
  `financeiro_sem_permissao:`/`financeiro_servicos_sem_permissao:` (ver seção "Reforço de segurança").

1. **Parcelas (OC)** — salvar itens ANTES de `status='recebido'` (comentário "CRITICAL"
   em `oc-aviamento.tsx`). `recalcular_parcelas` distribui `total − Σ(pagas)`; é automática
   via trigger p/ **tecido** (`recalc_parcelas_on_valor` em `ocs_tecido` ao mudar
   `valor_real_total`) E **aviamento** (`trg_recalc_parcelas_aviamento` em
   `ocs_aviamento_itens`, só quando a OC já está 'recebido'). **Parcela a pagar (prazo
   30/60/90) ≠ `parcelas_recebimento` (entrega).** Vencimento = `data_nota_entrada` (Data da
   Nota de Entrada, campo NF do fornecedor nas 5 OCs; `src/lib/nota-entrada.ts`) **+ N dias
   CORRIDOS** de cada prazo (`date + integer`, nunca meses); sem a Nota, cai em
   `COALESCE(data_entrega|data_pedido, hoje)` (provisório). `fn_oc_nota_entrada_valida` só
   bloqueia data **FUTURA** — a trava "anterior à data do pedido" foi **revogada pelo dono em
   25/set** (`20261004100000_nota_entrada_sem_trava_pedido.sql`, produção 25/set 13h08).
   **Total da OC de tecido pelo preço da COMPRA** (release 9, fin #4, `20261020100000`):
   `_aplicar_resolucao_alerta_tecido_core` (resolver alerta) e `_receber_reposicao_troca_core` (troca) refazem o total da
   OC com `COALESCE(ocs_tecido_itens.preco, artigos.preco, 0)` (= o `precoItem` do front), NUNCA o preço do catálogo —
   senão o alerta trocava o valor negociado e as parcelas. **Prazo da OC de Produto Acabado** (fin #9, `20261020120000`):
   parseado por `regexp_split_to_table(prazo, '[^0-9]+')` em `gerar_parcelas_oc_p_acabado` E no ramo p_acabado de
   `parcela_voltar_vencimento_automatico`, espelhado no TS `contarParcelasPrazo` (`oc-p-acabado/shared.ts`,
   `split(/[^0-9]+/)`): "30, 60" e "30-60" = 2 parcelas, como nas outras OCs.
   ⚠️ O cliente (`authenticated`) só tem
   UPDATE em `parcelas(data_vencimento,status,data_pagamento,comprovante_url)` — `valor`/
   `numero_parcela` são só-derivados das geradoras (DEFINER, owner=postgres). Vencimento de
   parcela PAGA é bloqueado no front (não muta conta quitada). **Vencimento ajustado À MÃO sobrevive ao recálculo**
   (contas certas A1, P-165 A, migration `20261019200000`): `parcelas.vencimento_manual` (o cliente NÃO ALTERA a coluna
   por UPDATE — permissão por coluna; INSERT/DELETE do cliente em `parcelas` FECHADOS desde a S2 do Reforço de
   Segurança, fin #11; o gatilho `trg_parcela_vencimento_manual` marca quando a PESSOA muda a data de parcela não paga — função do
   servidor que fizer UPDATE em `parcelas` TEM de ligar a GUC `app.parcelas_sistema='on'`, conferido por teste anti-drift
   em `parcelas-vencimento-manual.test.ts`). **Volta (P-171 A, `20261019220000`):** RPC
   `parcela_voltar_vencimento_automatico(_parcela_id)` (DEFINER; só quem edita o Financeiro — `user_can_edit` de
   `financeiro_parcelas`/`financeiro_calendario`; recusa paga) limpa a marca e recalcula a data pela regra da geradora
   da família (Nota + prazo / fallback); botão "Voltar ao cálculo automático" no detalhe da parcela. As regeradoras NÃO foram
   reescritas: `trg_parcela_vencimento_guarda` (BEFORE DELETE) guarda a data em `parcelas_vencimento_guardado` por
   (tipo_oc, OC, nº) e `trg_parcela_vencimento_reaplica` (BEFORE INSERT) devolve a data à parcela de mesmo nº que renasce
   — vale para recálculo, Nota/prazo mudando (a manual FICA) e desmarcar→re-receber (RA2); o valor segue redistribuído.
   Limpeza no COMMIT (gatilho adiado): OC excluída ou OC com parcela aberta sem aquele nº (prazo encurtou) → a data some.
   `servicos_financeiro` (DEFINER
   que sincroniza `parcelas_servico` na leitura) tem EXECUTE revogado de PUBLIC/anon; e
   `parcelas_servico` tem o modgate RESTRICTIVE do módulo `financeiro` (igual `parcelas`).

3. **Itens de OC** — diff incremental por id (update/insert/delete seletivo); IDs preservados.
