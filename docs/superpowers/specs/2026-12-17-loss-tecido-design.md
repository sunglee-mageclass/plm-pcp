# LOSS do tecido no Plan. Tecido — desenho (17/dez/2026, Deploy A)

Worktree `grade/e1-grade-unica`. Leitura conferida: `.superpowers/sdd/2026-12-17-loss-tecido/leitura-conferida.md`. Cópia local 54422 (só leitura) já com o Deploy A (…→ 350000).

## 1. Decisões do dono (fechadas)
1. Compra do Plan. Tecido (necessidade, Resumo, "A comprar", Modo Plano, prévia, "Fazer pedido") e custo mostrado no Plan. Tecido usam **consumo × (1 + loss/100)** — o MESMO loss do card. Vaga SEM card ganha o campo Loss.
2. **Baixa NÃO muda** = `cad_tecido_variantes.metragem_enviada` (`_baixar_estoque_tecido_corte_core`, intocada).
3. Card **já cortado** conta na compra pela **metragem ENVIADA** e a cobertura de TODA fonte desconta o que ele já baixou — nada 2×, nada faltando.

## 2. Hoje (fatos, com arquivo:linha / função viva na cópia)
- Necessidade: `_plan_tecido_nec_variante_core` (md5 825a4b1b) = Σ `mt.consumo × vv.grade_total × vv.multiplicador` — sem loss; card cortado entra pela grade do plano. Cliente: `calc.ts:35 necessidadeVariante`, `:39 slotMetros`, `:205 necessidadePorVarianteDaArvore`, `:264 necessidadePorTecido` (→ `necVivoPorVariante` → `aComprarVivoPorArtigo`, paridade com `deficit_m`).
- Prévia `_plan_tecido_previa_pedido_core` (149ccb37): `deficit_m = max(0, nec − max(0, own_m + rolo_own_m − nonsel) − nonown_m − rolo_nonown)`; `estoque_m` NÃO entra no déficit (só exibição); `reserva_desta`/`est` já têm loss (mistura de bases); `outras_col` recopia a conta sem loss; `owner_nec` chama o core.
- Custo da vaga: `calc.ts:22 custoMateriaisPrevisto` = Σ consumo × preço (sem loss); o card usa `_custo_linha` = round(preço × consumo × (1+loss), 2) e `recomputeBlock` (`desenvolvimento/modelo-detail/types.ts:95`).
- Loss: `modelo_tecidos.loss_percent` ↔ `plan_tecido_materiais.loss_percent` (default 0; na cópia 0..18, nenhum fora de 0..100, nenhum CHECK nas duas tabelas). Card→plano: `_e1_plano_derivar` (72688bd8) copia `loss`. Plano→card: `salvar-cards.ts:122` manda `loss_percent`; `_e1_card_gravar_do_plano` grava (`tem_loss`). Card criado da vaga: `_plan_tecido_criar_card_core` NÃO cria BOM; o Salvar único grava o BOM da vaga (com loss) via `_e1_card_gravar_do_plano` (`_salvar_plan_tecido_cards_core:130`). Replicar copia `loss_percent`. A tela não tem o campo (seeds 0 em `ModelCard.tsx:68`, `PlanTecidoSheet.tsx:187`); `_plan_tecido_arvore_core` já devolve `loss_percent`.
- Card cortado: 1 CAD por `modelo_id` (0 modelos com 2 CADs; `ref` repetido = versões). Baixa = `estoque_tecido_baixas` com `cad_id` (origens `vinculo`/`fifo`). Crédito hoje: OC em `oc_link` (própria ou `has_card`) = pedida bruta (fecha); rolo = saldo já sem a baixa (2×); fonte FORA de `oc_link` = nada (pede de novo). RESORT 27: 427,22 m em 4 baixas FIFO em ROLOS fora (OPVC1616: 96 + 64,22 + 46; OPVL1514: 221).
- `consumo_por_oc` (ab7259ca): viva só em `src/integrations/supabase/types.ts:8158`; nenhum chamador. Morta — fora.
- `_estoque_tecido_core` (f0090afb): reserva já com loss; **não mexer** (invariante 4; md5 pinado pelo extrato, `urg-a3-extrato-reconcilia`).

## 3. A regra (depois)

### 3.1 Fonte única da conta de metros (SQL ⇄ TS)
- SQL novo: `public._plan_tecido_metros_variante(_consumo numeric, _loss numeric, _grade numeric, _mult numeric) RETURNS numeric` LANGUAGE sql IMMUTABLE `SET search_path=public` = `coalesce(_consumo,0) * (1 + coalesce(_loss,0)/100.0) * coalesce(_grade,0) * coalesce(_mult,1)`; **sem arredondar** (a prévia arredonda o déficit a 4 casas, como hoje). ACL = a do `_custo_linha`: REVOKE de PUBLIC/anon/authenticated (quem chama é DEFINER).
- TS: `calc.ts` `metrosVariante(consumo, loss, grade, mult)` com a mesma expressão; `necessidadeVariante` passa a receber `loss` (4º parâmetro, default 0) e delega.
- Anti-drift: fixture `tests/fixtures/loss-tecido-casos.ts` (casos: loss 0 / 5 / 18 / consumo 0 / mult 2 / grade 0; e casos de custo preço×consumo×(1+loss) com meio centavo) consumida por `tests/unit/plan-tecido-loss.test.ts` (TS) e `tests/integration/loss-tecido.test.ts` (SQL: helper e `_custo_linha`; tolerância 0,01 só no custo, como a R-CD4).
- A reserva (`_estoque_tecido_core.reserva_mod`) já usa a mesma expressão inline — a prova de "os dois lados se refletem" é um teste (3.8-b), não uma mudança no core.

### 3.2 `_plan_tecido_nec_variante_core` (ANTES 825a4b1b1cca8e3309f10b272fc8c76d)
Mesma assinatura/retorno/ACL. Corpo = UNION ALL de 2 ramos, agregado por `(artigo_id, variante_tecido_id)`:
- **(a) vaga NÃO cortada** (mesmos joins/filtros de hoje — reprovado sai salvo se cortado; vaga sem card conta; `_slot_ids`): `_plan_tecido_metros_variante(mt.consumo, mt.loss_percent, vv.grade_total, vv.multiplicador)`, artigo = `coalesce(vt.artigo_id, mt.artigo_id)`.
- **(b) vaga CORTADA** (`exists cad enviado_corte` do `sl.modelo_id`): ignora o plano; `sl` → `cad c (enviado_corte)` → `cad_tecidos ct` → `cad_tecido_variantes ctv` (`metragem_enviada > 0`, `variante_tecido_id not null`) → `variantes_tecido vt`; metros = `ctv.metragem_enviada`, artigo = `vt.artigo_id` (real). Sem loss, sem multiplicador (a enviada já é total). Filtro `_slot_ids` em `sl.id` nos 2 ramos.
- Decisão do dono (§9, A): card cortado com TODAS as cores sem enviada (> 0) cai no ramo (a) enquanto `not exists ctv com enviada > 0`.
- Efeito: nec do cortado = exatamente o que a baixa usou; cor da Explosão fora do BOM conta; `cad.deficit_corte` (enviada − baixado) fica na nec e sem crédito → continua "a comprar" (coerente: `_completar_deficit_corte_variante` baixa quando chega).

### 3.3 `_plan_tecido_previa_pedido_core` (ANTES 149ccb37cd945baa9665fcb2217ecc51)
Mesma assinatura/ACL. Mudanças:
1. `necessidade`, `nonsel`, `owner_nec` já chamam o core → herdam loss e enviada.
2. CTE nova **`cortado`** (slots da seleção, mesma elegibilidade do core, só vagas cortadas): por `(vt.artigo_id, b.variante_tecido_id)`: `baixado_m` = Σ `estoque_tecido_baixas.quantidade` do CAD cortado do card; `credito_m` = Σ só das baixas cuja fonte NÃO é creditada pela pedida bruta: item de **rolo** (`oc.is_rolo`) OU OC **fora** de `oc_link` OU em `oc_link` **sem** `(owned or has_card)` (aplicada pura). OC normal própria/`has_card` → crédito 0 (a pedida bruta já contém o que saiu; nec subiu pelo enviado: fecha, nada 2×).
3. CTE **`cortado_nonsel`** (mesma conta para os slots NÃO selecionados; vazia com `_slot_ids` NULL): `nonsel_net = greatest(0, nonsel.nec_m − cortado_nonsel.credito_m)` antes de abater o pool próprio (senão, com seleção, a vaga cortada fora da seleção come o pool por metros que saíram de um rolo).
4. `deficit_m = round(greatest(0, nec − greatest(0, own_m + rolo_own_m − nonsel_net) − nonown_m − (rolo_m − rolo_own_m) − cortado.credito_m), 4)`.
5. `outras_col` (só exibição, cópia "exata" do core): os 2 ramos de 3.2 (helper + enviada do cortado), mantendo `papel`.
6. `cobertura` ganha 2 chaves aditivas: `cortado_baixado_m` (tudo que os cortados da seleção baixaram — para a conta do Resumo) e `cortado_credito_m` (o que entrou no déficit). `estoque_m`/`fisico_m`/`recebido_m`/`prev_receb_m`/`reserva_outras_m`/`qtd` (ceil/10 m, /5 kg) INTOCADOS.
- Resíduo documentado (fora): OC não própria com `greatest(0, pedida − owner_nec) < nossa baixa` — buraco pequeno e raro (0 casos na cópia).

### 3.4 Telas — cliente (`src/lib/plan-tecido/`, `src/components/plan-tecido/`)
- `calc.ts`: `metrosDaVariante(mat, v)` = `v.metragem_enviada != null ? v.metragem_enviada : metrosVariante(mat.consumo, mat.loss_percent, v.grade_total, v.multiplicador)`; usada por `slotMetros` (cabeçalho do card/faixas), `necessidadePorVarianteDaArvore` (Modo Plano), `necessidadePorTecido`/`necVivoPorVariante` (Resumo, Drawer "comprar") — assim a paridade `aComprarVivoVar(necVivo == nec_m) == deficit_m` continua valendo com card cortado. `custoMateriaisPrevisto` = Σ `round2(preco_por_metro × consumo × (1 + loss/100))` (espelho de `recomputeBlock`/`_custo_linha`); vale para vaga COM e SEM card (`custoDe` do `ResumoPanel:324` e `usePlanTecidoResumoVenda:63`): o poder de venda passa a usar o mesmo custo do card — alinhamento, dizer no Manual. `linhaResumoAoVivo` recebe `cortado_baixado_m`: `planAberto = max(0, plan − cortado)`, `sob = max(0, est − planAberto)`, `compr = max(0, planAberto − est)`; PLAN exibido continua o bruto (enviado). `CoberturaVarRow`/`estoqueDoArtigo`/`PreviaCoberturaRpc` ganham as 2 chaves. `clampLoss(n) = min(100, max(0, n||0))`.
- `types.ts`: `PtVariante.metragem_enviada?: number | null` (SÓ de tela, como `consumo_cad`; o Salvar não a manda — `salvar-cards.ts` monta objetos explícitos).
- `PlanTecidoSheet.tsx:556`: select ganha `cad(enviado_corte, cad_tecidos(tipo, numero, consumo_cad, cad_tecido_variantes(variante_tecido_id, metragem_enviada)))`; `modelos-reais.ts` monta o mapa `tipo|numero|variante → enviada` só quando `cad.enviado_corte`; `engine.ts` carrega o marcador nas variantes efetivas.
- `MaterialBlock.tsx` (ao lado de `consumo`, linha ~358): `perda` `NumberInput` `%` (`blankZero`, `clampLoss` no onChange), `data-colab-path="pt-loss:<id|tipo#numero>"`, `disabled` quando `comCard` (tooltip "a perda vem do card — edite no Planejamento") ou `readOnly`. Linha 547 (metros por cor) passa a `metrosDaVariante`. Chip "CORTADO · enviado" na cor com `metragem_enviada != null`.
- `ModoPlanoView`/`ResumoPanel`/`PlanTecidoDrawer`/`FazerPedidoWizard` (tipos): hover do COMPR/EST ganha a linha "já cortado (baixado) X m"; o wizard segue usando `deficit_m`/`qtd` do servidor.
- Colab: `colab-merge-arvore.ts` compara o material inteiro (`igual()`), o loss já viaja; conferir se o registro de prefixos de `data-colab-path` precisa de `pt-loss`.
- Seeds `loss_percent: 0` (`ModelCard.tsx:68`, `PlanTecidoSheet.tsx:187`) ficam (material novo nasce 0).
- Mão dupla: vaga sem card → Salvar grava `plan_tecido_materiais.loss_percent` (`_salvar_plan_tecido_core:142-145`, já faz); ao virar card, o Salvar único grava o BOM com esse loss (`_e1_card_gravar_do_plano`); com card, a derivação `_e1_plano_derivar` traz o loss do card e a tela mostra travado. Nenhuma RPC nova.

### 3.5 Validação 0..100
Cliente clampa (`clampLoss`) + teste de render. **Servidor: fora** (com o porquê): `plan_tecido_materiais` e `modelo_tecidos` não têm CHECK e o card (`TecidosBomSecao.tsx:445`) também não valida no servidor — paridade; `ADD CONSTRAINT` toma AccessExclusive; um RAISE em `_salvar_plan_tecido_core` (36c7e23f) quebraria o pino `deriva350_dep` da 350000 (cascata de pinos). Se o dono exigir, vira `20261231380000_loss_vaga_valida` (RAISE P0001 `loss_invalido` ASCII; ANTES 36c7e23f; LIFO `380000_down` antes do `350000_down`).

### 3.6 Quem NÃO muda (por função)
`_estoque_tecido_core` (reserva já com loss; md5 pinado), `_plan_tecido_situacao_ocs_core` (`comprometida_m` = Σ `quantidade_m` do vínculo, que já tem loss; pedida/entregue/usada sem consumo), `plan_tecido_vinculos_detalhe`, `_plan_tecido_fazer_pedido_core` (recebe `qtd` da prévia; vínculo nasce por `_plan_tecido_vincular_oc_nova_core`, já com loss), `_e1_card_vinculos_oc`/`_plan_tecido_reescrever_vinculo_oc_core` (quantidade_m com loss), `_baixar_estoque_tecido_corte_core` (decisão 2), `_completar_deficit_corte_variante`, `_e1_plano_derivar`/`_e1_card_gravar_do_plano`/`_salvar_plan_tecido_core`/`_salvar_plan_tecido_cards_core`, `_replicar_cards_plan_tecido_core`, `consumo_por_oc` (morta), Explosão planejada (`ficha-cad.ts:303`), `_custo_linha`.

## 4. Impacto cruzado
- Muda: Plan. Tecido (card/faixas, Resumo, Modo Plano, Drawer "comprar", prévia e quantidade do "Fazer pedido", custo da vaga/poder de venda, Situação por OC só pela demanda do cliente que agora alinha com `quantidade_m` do vínculo), Manual.
- Não muda: Exportar (produtos/tecido leem `modelo_tecidos`/core), Dashboard de estoque (core), Relatório (`consumo_m` do CAD), OTB (lê peças, não metros), Integração/API, fichas técnica/corte, Explosão e baixa, reserva/EST.
- Site velho + banco novo (minutos): o "a comprar ao vivo" do site velho subestima (nec viva sem loss × `deficit_m` com loss) até recarregar; chaves novas ignoradas. Site novo + banco velho: o inverso — **banco ANTES do site**.

## 5. Exemplo numérico real (cópia, Ave Rara)
- **BTCC0541** (CALÇA ANDREZA; JERSEY BASQUIAT VERMELHO-CEREJA, 1,72 m/pç, loss 5%, 104 pç): Plan. Tecido 178,88 m → **187,82 m** = reserva (187,82). Custo tecido/pç: 53,70 R$/kg ÷ 2,68 m/kg = 20,04 R$/m → 34,46 → **36,19** (= card).
- Essa cor (3 cards: BTCC0541 187,82 + OPVL1507 472,50 + TPML0893 143,64): nec 765,68 → **803,96 m**; sem cobertura → a comprar 765,68 → 803,96; pedido 290 kg → **300 kg** (ceil /5).
- **OPVC1596** (cortado; 2,5 m/pç, 80/96/64 pç): hoje 600 m pela grade (630 com loss); enviado 127,8 + 247 + 167 = **541,8 m**; baixou 541,8 da OC 000001654 (em `oc_link`, `has_card`) → `cortado_credito_m` 0, `cortado_baixado_m` 541,8; nada 2× (−58,2 m vs hoje).
- **OPVC1616** (cortado): enviado 432; baixado 288 = 206,22 de 3 rolos FORA + 81,78 de OCs vinculadas; déficit de corte 144 (3 cores × 48). Hoje: 405,12 pela grade e os 206,22 pedidos de novo. Depois: nec 432, crédito 206,22; os 144 seguem "a comprar".
- **RESORT 27** (réplica exata das CTEs da prévia, READ ONLY): nec 97.417,25 → **100.599,83 m** (+3.182,58, +3,3%: não cortados 89.402 → 93.209 com loss; cortados 8.015 pela grade → 7.390 pelo enviado); crédito novo 427,22 m; A comprar 29.247,66 → **30.289,15 m** (+1.041,49, +3,6%); 88 linhas hoje com déficit 0 sobem; cobertura 202 → 201 linhas (1 cor que só existia em card cortado sem enviada — conferir no teste). Diferença para o que o dono viu ("+4.208 / ≥ +1.524"): aquilo era loss em TUDO com cortados pela grade; este é a regra fechada.

## 6. Migrations (fim da cadeia; 360000 reservada)
**`20261231370000_loss_tecido_compra.sql`** + `supabase/rollback/20261231370000_loss_tecido_compra_down.sql` — SÓ catálogo (1 CREATE FUNCTION novo + 2 CREATE OR REPLACE), nenhuma trava de tabela, nada em auth/storage/realtime → **qualquer hora**. `SET LOCAL lock_timeout='1500ms'`, `transaction_timeout='30s'`, `client_encoding=UTF8`; aplicar com `psql -v ON_ERROR_STOP=1 -f`, nunca `\i` em txn.
- Guarda (idempotente): `_plan_tecido_nec_variante_core(uuid,uuid,uuid[])` e `_plan_tecido_previa_pedido_core(uuid,uuid,uuid[])` no ANTES (825a4b1b…/149ccb37…) ou no DEPOIS; helper ausente ou no DEPOIS; outro texto = P0001 `loss370_fn`, nada muda. Pós-condição: md5 DEPOIS das 3, ACL/atributos iguais (helper com REVOKE dos 3), 1 assinatura por nome, texto cita `metragem_enviada` e `cortado_credito_m`. md5 DEPOIS provados numa txn revertida pelo gerador.
- `_down`: devolve os 2 textos ANTES (guarda: DEPOIS ou ANTES; `loss370_down`), DROP do helper só se nenhum `prosrc` de `public` o cita (senão P0001). Nenhum dado muda (ida ou volta).
- Ordem: … 340000 → 350000 → **370000** → SITE. Volta LIFO: SITE → `370000_down` → `350000_down` → …; independente da 350000 por md5 (pinos diferentes), mas a LIFO manda. Com a 370000 viva **recusam** os inversos antigos que pinam a prévia/nec: `20261117100000_est_reserva_outras_down` (149ccb37), `20261116100000`/`20261115100000` (F3.1/F3), `20261025400000_plan_tecido_reprovado_down` (825a4b1b) — desfazer a 370000 antes.
- Harness: `tests/integration/loss-helpers.ts` (`lossViva` = md5 do sentinela = nec core DEPOIS; `aplicaLoss`, `voltaLossSePreciso`, `md5LossSucessor`) e gancho **`LOSS_TXN=1`** em `db.ts` (como `E1_DERIVA_TXN`), após a cadeia E1.
- Opcional (só se o dono exigir): `20261231380000_loss_vaga_valida` (§3.5).

## 7. Manual (`src/lib/manual/conteudo/criacao.ts`)
- :391 "Necessidade (PLAN)": "…a partir da ficha de materiais (consumo × (1 + perda)) e da grade… Produto já enviado ao corte conta pelo que foi enviado ao corte, não pela grade."
- :394 "A comprar (COMPR)": "…não coberto por estoque nem por OC; o que um produto cortado já tirou do estoque é descontado — nada é pedido duas vezes."
- :366 (pç/pedido) e :400 (Modo Plano): citar a perda; nova ajuda do campo "perda %" na vaga sem card ("a mesma do card; com card, edite no Planejamento"). Seção do card (~:153): "a perda entra no custo E na necessidade/compra de tecido". `entrada-saida.ts:196` já cita perda (fica).

## 8. Testes que provam
a. `loss-tecido.test.ts` (withTx, cópia): ida idempotente, guarda recusa texto estranho, pós-condição, `_down` volta aos ANTES, LIFO (inversos antigos recusam com ela viva), helper com REVOKE.
b. **Reflexo**: por variante de RESORT 27 cujas vagas são todas de cards NÃO cortados com plano == card, `nec_variante_core` == espelho de `reserva_mod` por coleção (reusar `SQL_RESERVA_POR_COLECAO` de `plan-tecido-reserva-outras.test.ts`).
c. Cortado: OPVC1596 nec = 541,8 e `cortado_credito_m` = 0 (OC vinculada); OPVC1616: crédito 206,22 (rolos fora), déficit desconta; déficit de corte segue na nec.
d. Seleção: `nonsel_net` com crédito; `_slot_ids` NULL = comportamento cheio.
e. `outras_col` Σ por (artigo, coleção) == Σ `nec_variante_core` da coleção.
f. Paridade ao vivo: `aComprarVivoPorArtigo(cobertura, necVivoPorVariante(árvore montada do banco com marcadores))` == Σ `deficit_m` por artigo (como `plan-tecido-reprovado` faz), em coleção COM corte.
g. Aditivo: `estoque_m/fisico_m/recebido_m/prev_receb_m/reserva_outras_m` iguais ao ANTES (cópia `pg_temp` do texto do `_down`, padrão `reserva-outras`).
h. Números do §5 (BTCC0541 187,82; RESORT 27 100.599,83 / 30.289,15).
i. Unit: fixture (§3.1), `slotMetros`/`necessidadePorTecido` com loss e cortado, `custoMateriaisPrevisto` = `recomputeBlock`, `linhaResumoAoVivo` com `cortado_baixado_m`, render do `MaterialBlock` (campo travado com card; clamp 0..100; `pt-loss`).
j. Pinos a atualizar: `plan-tecido-reprovado.test.ts` (MD5_DEPOIS NEC/PREVIA → sucessor), `plan-tecido-f3-transparencia` (MD5_EST), `saldo-item-regra-core.test.ts:404` (lista), `plan-tecido-reserva-outras.test.ts` (a asserção "déficit idêntico ao F3.1" só roda sem a 370000 viva; `reserva_outras_m` segue testada).

## 9. Decisão do dono sobre o desenho (17/dez 06h12 local, painel: A)
Desenho APROVADO. Card cortado SEM nenhuma metragem enviada (> 0) em nenhuma cor (ex.: ACBR0334, OPVL1520) continua no ramo (a) — grade × (1 + perda) — até a enviada existir; assim que alguma cor tiver enviada > 0, o card passa ao ramo (b) (pela enviada).

## 10. Riscos e fora do escopo
- Riscos: cascata de pinos de md5 (lista em 8.j); janela site/banco (§4); 88 linhas sobem de 0 → mais itens no wizard; `outras_col` com 2 ramos por coleção (medir a prévia na cópia; hoje ~ms); cor da Explosão fora do BOM aparece só no servidor até o Sheet recarregar (marcador vem do `cad`).
- Fora: baixa (decisão 2) e "Salvar refaz a baixa" (outra frente); validação no servidor (§3.5); `_estoque_tecido_core`; `consumo_por_oc` (morta — remover do `types.ts` noutra hora); Explosão planejada com loss; OC não própria com sobra < baixa (resíduo raro); Exportar/Dashboard/Relatório/OTB/Integração/fichas.

## Emenda do dono (18/dez)

O campo da vaga chama-se "% Loss", fica em 2ª linha própria (nunca quebra o "%") e é EDITÁVEL também com card — trava só com `readOnly`, junto do consumo. Substitui o "travado com card" acima.

## Emenda 2 do dono (18/dez) — a "% Loss CAD" acompanha; custo fechado trava consumo e perda

- **Problema achado na revisão final:** o Salvar do Planejamento sempre manda o CAD, e o CAD preenchido devolvia a perda antiga ao card e ao plano (na cópia: 226 cards editáveis).
- **Decisão (opção A):** "% Loss" MUDADA no Plan. Tecido vai também para `cad_tecidos.loss_percent_cad`, com `custo_cad` refeito, enquanto o produto não foi para a Explosão. Só o bloco cuja perda mudou neste Salvar e só com o CAD preenchido (consumo ou perda > 0; 13 cards da cópia tinham perda sem consumo); perda divergente antiga, consumo, folhas e metragem digitadas do CAD não são tocados. Migration `20261231375000_loss_plano_no_cad` (só catálogo).
- **Regra:** com o custo fechado, nem consumo nem perda são editáveis (tela e servidor; já valia e ficou provado em `e1-salvar-unico.test.ts`, "LOSS no CAD").
- **Auditoria:** consumo/perda mudados pelo plano viram 1 linha "Editou Tecidos" com o autor (e a perda antiga do CAD, quando era diferente da do card).
- **Não muda (avisar o dono):** o CONSUMO mudado no Plan. Tecido com o CAD preenchido continua voltando ao do CAD no Salvar da ficha (regra de 03/dez, o CAD manda); no Planejamento, a "% Loss" do bloco de tecidos com o CAD preenchido também é devolvida à do CAD.
