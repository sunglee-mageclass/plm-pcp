# Loss na quantidade necessária (aviamento/insumo) + % Loss padrão da loja — desenho (18/dez/2026)

Worktree `loss-geral`, branch `loss/planejado-e-padrao` (nasce do Deploy A2, `d2335799`). Cópia local 54422 (só leitura), já com a `20261231370000`. Entra no deploy SEGUINTE ao A2.
Números da cópia = loja Ave Rara (`20c84a36…`), consultas no §11. md5 = `md5(pg_get_functiondef(oid))`, como as guardas das migrations.

## 1. Pedidos e decisões já fechadas pelo dono (18/dez)
- **P1.** "qtd necessária em explosão está vindo com as unidades certas e sem considerar o loss, é aí que tem que considerar o loss, a separar/enviar é digitado na mão." → a **Qtd necessária** de aviamentos e insumos passa a `consumo × peças × (1 + loss/100)`. O "a separar/a enviar" **salvo não é mexido**.
- **P2.** Campo na Config da Loja com o **% Loss padrão** (um valor por loja) para tecidos, aviamentos e insumos. **Só linha NOVA** nasce com ele; as existentes ficam; cópia mantém o loss da origem ("isso mesmo").
- O loss do custo NÃO muda (`_custo_linha`, invariante 15).
- **Decisões da tarde de 18/dez (substituem a D1 e o que este documento dizia sobre semente e baixa; regra completa no §12):**
  - **E1.** "não, já existe um botão que utiliza o planejado, não é necessário já vir preenchido, isso dá abertura para falhas de conferência antes de enviar" → nos cards novos o "a separar/a enviar" de aviamentos e insumos **nasce VAZIO**.
  - **E2.** Enviar com linha vazia **bloqueia e mostra quais linhas faltam**; **0 digitado vale** ("vazio quer dizer ninguém conferiu e o 0 quer dizer conferi e não vai").
  - **E3.** O botão **"Usar planejada"** (hoje só no tecido) passa a existir em aviamentos e insumos, por linha e em tudo; copia a Qtd necessária COM loss. O tecido não muda.
  - **E4.** O estoque **baixa só o que foi informado**. Cards que já estão na Explosão ficam como estão.
  - **D2 decidida ("sim, pode"):** o Reservado do estoque de aviamentos conta o loss, como o tecido. **D3 mantida:** peça teste sem loss.

## 2. Hoje — todos os pontos que calculam ou exibem a quantidade necessária/planejada

| # | Onde | Conta hoje | Muda? |
|---|---|---|---|
| 1 | Explosão › Aviamentos — `src/lib/explosao-aviamentos.ts:108` (`quantidade = Σconsumo × gradeTotalGeral`), exibida em `ExplosaoAviamentosSection.tsx:87`; BOM lido em `ExplosaoDetail.tsx:258-268` (sem `loss_percent`) | sem loss | **SIM** |
| 2 | Explosão › Insumos — `src/lib/insumo-tamanho.ts:189` (`consumo × pecasDoInsumo`), exibida em `ExplosaoInsumosSection.tsx:113`; base = `cad_etiquetas` (`ExplosaoDetail.tsx:291-303`) | sem loss | **SIM** |
| 3 | Ficha de Corte impressa PELA Explosão — `ExplosaoDetail.tsx:739-753` (`quantidade_enviar: l.quantidade`) → `CadFichaCorte` (`:1286`) | herda 1 e 2 | **SIM** (herda) |
| 4 | Fichas impressas (Ficha Técnica, Ficha de Corte, `PrintFicha`, `BotaoFichaTecnica`, `pcp.servicos.$modeloId.tsx:1830`) — `useFichaData.ts:380` (aviamento "Quantidade Planejada" = `cad_aviamentos.quantidade_enviar` GRAVADA) e `:385` (insumo); a planejada do insumo é calculada no componente: `FichaTecnica.tsx:161/168` e `CadFichaCorte.tsx:258/266` (`e.consumo × grade`), `insumo-tamanho.ts:209` (vinculado) | sem loss | **SIM** |
| 5 | Ficha ANTES da Explosão / comprado — `src/lib/ficha-comprado.ts:102` (`linhasEtiquetaDoBom`) e `:116` (`linhasAviamentoDoBom`); selects do BOM em `useFichaData.ts:245/255` (sem loss) | sem loss | **SIM** |
| 6 | Semente gravada pelo Salvar do Sheet — `ficha-cad.ts:432` (`quantidade_enviar` = `quantidade_separar` = `round4(consumo × Σtamanhos)`) e `:436-437` (`quantidade_planejada` = `quantidade_enviar`) → `_salvar_cad_completo_core` (DELETE + INSERT, linhas 99-100/186-200 do corpo) | sem loss | **§12**: a semente do "a separar/a enviar" deixa de valer (o servidor é o dono das 2 colunas); a base planejada continua sem loss |
| 7 | Semente gravada pelo envio — `_enviar_modelo_para_cad_core` (md5 `8127c969…`): só quando o CAD ainda NÃO existe; grava `cad_aviamentos.quantidade_enviar/separar = ROUND(consumo × v_grade_total, 4)`. **Não cria `cad_etiquetas`** (os comentários que dizem o contrário estão velhos); card interno ganha `cad_etiquetas` só pelo Salvar do Sheet (#6) | sem loss | **§12**: `quantidade_separar` nasce NULL e o card que CHEGA à Explosão chega vazio |
| 8 | Comprado (revenda/importado) — `_receber_oc_p_acabado_core`, `_receber_item_oc_p_acabado_core`, `_receber_item_oc_importado_core` materializam `cad_etiquetas` (planejada = a enviar = consumo × peças recebidas) | sem loss | **§12**: a planejada fica; o "a enviar" nasce NULL e o recebimento repetido preserva o que já foi conferido (hoje faz DELETE + INSERT e repõe a planejada) |
| 9 | Peça teste — `src/lib/peca-teste-mini.ts:209` (aviamento) e `:240` (insumo): `necessaria = consumo × 1`; espelho SQL `_peca_teste_mini_linhas` (md5 `3d73d0db…`); o tecido da mini já tem loss (`:185`) | sem loss | **decisão D3** (recomendado: não) |
| 10 | Reserva de aviamento — `_estoque_aviamento_core.reserva_modelo` (md5 `439093c8…`): `SUM(consumo × Σgrade_total)` | sem loss | **SIM (D2 decidida)** — §3.5 |
| 11 | Reserva de insumo — **não existe**: `_estoque_etiqueta_core` (md5 `de6eeb18…`) só tem `rec`, `prev` e baixas; nenhuma CTE de reserva e o retorno nem tem a coluna (`recebido, prev_receb, baixa, fisico`) | — | nada a fazer (criar "Reservado" de insumo = pergunta ao dono, §12.11) |
| 12 | Tela CAD do Dev antigo — `ModeloDetailPanel.tsx:2146-2154`: só é montado com `somenteLeitura` (`criacao.desenvolvimento.tsx:1210`); o Salvar dele não é alcançável | sem loss | NÃO |
| 13 | Requisito do kanban "explosão" (`kanban-condicoes.ts:118`, `_avaliar_condicoes_kanban_core`): só testa `a separar/a enviar > 0` (vazio = falso, como 0) | — | NÃO (0 lojas usam `separar_enviar_preenchido` na cópia) |
| 14 | Baixa — `baixa_cad` = `COALESCE(NULLIF(quantidade_separar,0), quantidade_enviar, 0)` (`_estoque_aviamento_core`; cópia por texto em `fn_estoque_mov_log`, teste `urg-a3-mov-log`); insumo = `quantidade_enviar`/`enviar_por_tamanho` | — | **SIM (§12.5)**: a do aviamento passa a `COALESCE(quantidade_separar, 0)` nos 3 textos (core, extrato, log); a do insumo já é `coalesce(quantidade_enviar, 0)` e não muda. A coluna `cad_aviamentos.quantidade_enviar` continua a planejada SEM loss (3.3) |

Já contam o loss e ficam: custo (`_custo_linha`, `recomputeAviamento/Etiqueta`), reserva de tecido (`_estoque_tecido_core.reserva_mod`), Plan. Tecido (370000).

**De onde sai o loss:** `cad_aviamentos` e `cad_etiquetas` não têm a coluna (consulta `\d`). O loss mora em `modelo_aviamentos.loss_percent` (numeric 5,2) e `modelo_etiquetas.loss_percent` (numeric 10,2), ambos anuláveis e sem default; na cópia **nenhum NULL** (1.180 / 2.864 linhas, todas 0 ou valor).

**Estado dos dados (cards internos com CAD ainda não cortado: 330 CADs):** `cad_aviamentos` 1.033 linhas em 250 CADs, todas com `quantidade_separar = quantidade_enviar` (nunca digitado diferente); `cad_etiquetas` 2.118 linhas em 265 CADs, 234 com "a enviar" ≠ planejada (232 menores, 2 zeradas), nenhuma NULL. 0 linhas de CAD sem par no BOM e 0 do BOM sem par no CAD. Em CAD cortado: 98 linhas de aviamento, nenhuma com `separar = 0` e `enviar > 0` (o fallback da baixa não está em uso).

## 3. Pedido 1 — a regra

### 3.1 Fonte única da conta (SQL ⇄ TS) e fixture
- **SQL: nenhuma função nova.** A expressão já existe e já é a fonte da 370000: `public._plan_tecido_metros_variante(_consumo, _loss, _grade, _mult)` = `coalesce(consumo,0) × (1 + coalesce(loss,0)/100.0) × coalesce(grade,0) × coalesce(mult,1)`, IMMUTABLE, sem arredondar, EXECUTE revogado. Para unidades: `_plan_tecido_metros_variante(consumo, loss, pecas, 1)`. É chamada pela reserva de aviamento (3.5, migration 440000).
- **TS: `src/lib/loss-qtd.ts`** (puro): `qtdComLoss(consumo, pecas, loss)` (delega em `metrosVariante(consumo, loss, pecas, 1)` de `src/lib/plan-tecido/calc.ts` — não reescreve a conta), `fatorLoss(loss) = 1 + (loss||0)/100`, `fatorPorPar(linhasBom)` (3.2) e `lossInicial(padrao)` (4.3).
- **Fixture `tests/fixtures/loss-qtd-casos.ts`** (`CASOS_QTD`: loss 0 / 5 / 65 / 100, consumo 0, peças 0, consumo fracionado 0,44 × 104 × 1,05 = 48,048; `CASOS_PAR`: par repetido com loss diferente) consumida por `tests/unit/loss-qtd.test.ts` (TS) e `tests/integration/loss-geral.test.ts` (SQL: `_plan_tecido_metros_variante(c, l, p, 1)` exato a 1e-9). Sem arredondar na conta; a tela formata como hoje (`fmtNum`); a semente gravada arredonda a 4 casas como hoje (`round4` / `ROUND(…,4)`; a coluna guarda 2).

### 3.2 Loss de cada linha (inclusive do insumo, que o CAD não guarda)
- **Aviamento (Explosão):** a tela já lê o BOM. O agrupamento por aviamento × variante passa a somar **linha a linha**: `quantidade = Σ qtdComLoss(consumo_i, gradeTotalGeral, loss_i)`. Par repetido com loss diferente (1 grupo na cópia: 2,5 @5% + 0,98 @0%) sai certo. "Consumo/peça" continua o consumo puro.
- **Insumo (Explosão e fichas) e aviamento das fichas:** a linha vem do CAD. O loss vem do BOM do mesmo produto pelo par — insumo `(etiqueta_id, cor_id)`, aviamento `(aviamento_id, variante_aviamento_id)` — como **fator do par**: `fatorPorPar = Σ(consumo_i × (1 + loss_i/100)) / Σ consumo_i` (Σ consumo = 0 → `1 + maior loss/100`). Cada linha do CAD desse par multiplica a sua base pelo fator: o total do par fica exato mesmo com par repetido (21 pares repetidos de insumo, 5 com loss diferente; 4 deles com o MESMO consumo — só o fator resolve). Linha do CAD sem par no BOM → fator 1 (como hoje). Leitura do BOM que falhou → a necessária fica "—" e a falha entra no `falhaCarga` (padrão P-57; nunca "sem loss" calado).
- **Por que não uma coluna `loss_percent` no CAD:** DDL em 2 tabelas com 7 gatilhos cada + mexer em `_salvar_cad_completo_core`, `_enviar…` e nos 3 `_receber…` (todos com md5 pinado) para guardar uma cópia do que o BOM já tem. Fora.

### 3.3 O que muda nas telas e fichas (só leitura; nenhuma coluna gravada muda de sentido)
- `agruparAviamentosExplosao` (item 1) e `linhaInsumoExplosao` (item 2; ganha o parâmetro `fator`); `ExplosaoDetail` lê `loss_percent` do `modelo_aviamentos` e ganha a leitura de `modelo_etiquetas (etiqueta_id, cor_id, consumo, loss_percent)` com queryKey própria.
- Fichas (itens 4 e 5): `useFichaData` lê o loss do BOM sempre (hoje o BOM só é lido p/ comprado e sem CAD) e entrega `quantidade_enviar` (aviamento, "Quantidade Planejada") já × fator e `fatorLoss` em cada `EtiquetaRow`; `FichaTecnica`/`CadFichaCorte`/`linhaImpressaoInsumoVinculado` multiplicam a planejada do insumo pelo fator nos 3 ramos (vinculado, "Geral", por tamanho).
- **As colunas gravadas `cad_aviamentos.quantidade_enviar` e `cad_etiquetas.quantidade_planejada` continuam a BASE sem loss** (linha velha e nova com o mesmo sentido; o fallback da baixa — item 14 — não se move). O loss entra na LEITURA.
- ~~Não salvo de verdade: o default da tela passa a ser a necessária NOVA~~ **REVOGADO pela E1 (§12):** sem valor gravado, a tela e a ficha mostram VAZIO; a necessária só entra pelo botão "Usar planejada". (As Tasks 2–4 do plano foram escritas com o default antigo; a Task 5 e a 16 o invertem.)

### 3.4 "A separar/a enviar" que ainda não foi digitado — SUBSTITUÍDO pelo §12
As opções D1-A/D1-B caíram com as decisões E1–E4 do dono. Fatos que continuam valendo: para o aviamento não existia estado "não salvo" (a linha nascia gravada igual à necessária — itens 6 e 7) e todo Salvar do Sheet num card com CAD regrava as linhas (`deveGravarCad`, `ficha-cad.ts:529-536`; `persistir-bom.ts:42`: "apaga os ajustes da Explosão — decisão F3 #7"). O §12 troca as duas coisas.

### 3.5 Reserva de estoque (D2 — DECIDIDA pelo dono em 18/dez: sim)
- **Insumo:** não há reserva em `_estoque_etiqueta_core` — nada muda, com qualquer decisão.
- **Aviamento (obrigatório):** na MESMA redefinição de `_estoque_aviamento_core` que troca a baixa (§12.5, migration `440000`), `reserva_modelo` passa a `SUM(public._plan_tecido_metros_variante(ma.consumo, ma.loss_percent, mg.gt, 1))`, espelhando o tecido. Lê o core: tela Estoque de Aviamento, `_dashboard_estoque_core`, `_peca_teste_mini_estoque_core`/`_baixar`, `baixar_os`, extrato. **Não precisa regerar a 177000:** `_estoque_extrato_aviamento_core` CHAMA o core e não copia a reserva (consulta §11-e; corrige a nota da memória). `fn_estoque_mov_log` e o extrato copiam o `baixa_cad` — esse MUDA (§12.5) e os 3 textos mudam juntos.

### 3.6 Peça teste (decisão D3) — recomendado: fica como está
A mini é para 1 peça e a baixa dela é `a_enviar_ef = ajuste ?? necessaria`: pôr loss ali mexe na BAIXA de toda mini sem ajuste e em `_peca_teste_mini_linhas` (pinada por `199300`/`199400` e `urgd-dados.ts`). 1 botão × 1,05 também não faz sentido em unidade.

## 4. Pedido 2 — % Loss padrão da loja

### 4.1 Banco
- Coluna `tenant_config.loss_padrao numeric(5,2) NULL` + `CHECK (loss_padrao IS NULL OR loss_padrao BETWEEN 0 AND 100)` (`tenant_config_loss_padrao_chk`). O CHECK é necessário: admin da loja tem UPDATE cru na tabela (CLAUDE.md, "Insumos padrão": "todo leitor re-filtra"); os leitores também clampam (`lossInicial`).
- `salvar_config_loja(uuid,jsonb,jsonb,boolean)` (ANTES `b8a42330…`): `loss_padrao` entra na lista branca, na validação (JSON `null` ou número 0..100 com ≤ 2 casas; texto recusa com P0001 PT "% Loss padrão inválido: …"), no CAS por coluna (P0409 `conflito_versao: config_loja`, DETAIL `loss_padrao`) e no UPDATE.

### 4.2 "Não informado" × "0 digitado"
- **Config:** campo vazio = `NULL` = "sem padrão" (linha nova nasce 0, exatamente como hoje — nada muda numa loja que não configurar). `0` digitado = padrão zero, explícito. Sobe vazio em todas as lojas.
- **Linha:** o padrão é escrito NO CAMPO no instante em que a linha é criada (a pessoa vê "5" e pode trocar). Daí em diante é um valor comum: `0` digitado grava 0 e nunca é reinterpretado. **Nunca na carga** (`ficha-calc.ts:161/180/187` `Number(x ?? 0)` ficam) e **nunca "0 vira padrão"**.
- **Servidor:** só os pontos que criam linha SEM tela aplicam o padrão (4.4). Os gravadores de Salvar (`_salvar_modelo_bom_core`, `_salvar_etiquetas_modelo_core`, `_e1_card_gravar_do_plano`, `_salvar_plan_tecido_core`) **não mudam**: fazem DELETE + INSERT de todas as linhas a cada Salvar, então "insert = padrão" regravaria linha antiga; e as telas sempre mandam a chave (`persistir-bom.ts:36`, `salvar-cards.ts:122`). Resíduo documentado: chave ausente por chamada direta à API continua 0 / preserva o anterior.
- **CAD (`loss_percent_cad`) NÃO recebe o padrão:** regra de 03/dez — loss do CAD > 0 sobrescreve o do BOM no Salvar (`_salvar_cad_completo_core`, linhas 211-215); 0 = "não informado, vale o BOM".

### 4.3 Onde a linha nova nasce com 0 hoje — cliente (todos passam a `lossInicial(padrao)`)
| Tela | Ponto |
|---|---|
| Plan. Tecido — material novo da vaga | `src/components/plan-tecido/ModelCard.tsx:68` |
| Plan. Tecido — vaga nova pré-preenchida pelo artigo | `src/components/plan-tecido/PlanTecidoSheet.tsx:187` |
| Sheet › Aviamentos "+ linha" | `ficha/useFichaBom.ts:440` |
| Sheet › Insumos "+ linha" | `ficha/useFichaBom.ts:455` |
| Sheet › Tecidos — bloco vazio que recebe o 1º artigo (o bloco existe como vaga fixa; "nascer" = escolher artigo com `artigo_id` null) | `ficha/TecidosBomSecao.tsx` (`onChangeBlock` do artigo) |
| "+ Novo" — BOM inicial dos tecidos planejados | `ficha/ficha-calc.ts:594` (`blocosTecidosIniciais`) |
| "+ Novo" — insumos padrão no rascunho | `src/lib/insumos-iniciais.ts:41` |
| "+ Novo" — "+ insumo" | `PlanejamentoDetail.tsx:2209` |
| "Criar vários cards" — insumos padrão em lote | `src/lib/insumos-iniciais.ts:160` |
Ficam com 0: `TecidosBomSecao.tsx:186` (é o "ocultar bloco", não nascimento), `peca-teste-mini.ts:222/249` (linha da mini), `ModeloDetailPanel.tsx:2636/2647` e `ModeloTecidosSection.tsx:151` (Dev só leitura), `ficha-cad.ts` (CAD, 4.2).
Leitura do padrão: hook `useLossPadrao()` (queryKey `["tenant_config","loss_padrao",tenantId]`, entrada no `realtime-invalidation-map`). Ainda carregando ou com erro → a linha nasce 0 (como hoje) e o campo é editável; nunca trava a tela.

### 4.4 Onde a linha nova nasce com 0 hoje — banco
| Função | Hoje | Depois |
|---|---|---|
| `_insumos_padrao_aplicar(modelo)` (md5 `21ef2312…`, sem pino) — chamada por `importar_modelo_linha` (importador Excel) e `_plan_tecido_criar_card_core` | INSERT com loss `0` | loss = `coalesce(tenant_config.loss_padrao, 0)` |
| `salvar_insumos_iniciais` (md5 `c174ac10…`, sem pino) | chave ausente/null = 0 | ausente/null = padrão da loja; número (inclusive 0) = o número |
| `_salvar_modelo_bom_core`, `_e1_card_gravar_do_plano`, `_salvar_etiquetas_modelo_core`, `_salvar_plan_tecido_core` | ausente = 0 / preserva | **não mudam** (4.2) |
| `_aplicar_sim_no_modelo_core` (tecido 1 novo com 0,0,0) e `criar_card_simulacao` | 0 | fora: nenhum chamador em `src/` |
| Outros importadores | `importar_modelo_linha` só cria o card + insumos padrão (coberto acima); não há importador que crie linha de tecido/aviamento | — |

### 4.5 Cópias mantêm o loss da origem (não mudam; ganham teste)
`_replicar_cards_plan_tecido_core` (copia `loss_percent` de tecido, aviamento, insumo e do material da vaga), Duplicar / nova versão (`persistir-bom.ts` `gravarBomCompletoDuplicado`, lê por `useModeloParaCopia.ts:12-14`), Importar de modelo (`importar-copia.ts:47/51/70`), card ↔ plano (`_e1_plano_derivar`). `_replicar_produtos_acabados_core`/`_importados_core` não tocam em BOM.

### 4.6 Tela
Config da Loja › Planejamento: card "% Loss padrão" ao lado de "Insumos padrão" (`data-colab-path="cfg:loss_padrao"`, anel por bloco), `NumberInput` com "%" que distingue vazio de 0, ajuda: "Vale para linhas novas de tecido, aviamento e insumo. O que já existe não muda." `COLUNAS_PAGINA` (`src/lib/config-loja-colab.ts`) ganha `loss_padrao` (28ª), com rótulo e serialização `number | null`.

## 5. Impacto cruzado
- **Muda:** Explosão (Qtd necessária dos 2 blocos + ficha impressa), Ficha Técnica e Ficha de Corte (planejada), Config da Loja, nascimento de linha em Plan. Tecido / Sheet / "+ Novo" / "Criar vários cards" / card criado pelo Plan. Tecido / importador; o "a separar/a enviar" da Explosão (vazio ≠ 0, bloqueio do envio, "Usar planejada", Auditoria — §12); a baixa de aviamento (só o informado); Reservado e Previsto do Estoque de Aviamento e do Dashboard de estoque (D2); Manual.
- **Não muda:** custo e preço, baixa de tecido e de insumo, kanban, Plan. Tecido (compra), reserva de tecido, Exportar, Relatório, OTB, Integração/API (contrato igual), peça teste.
- **Site × banco:** banco ANTES do site. Site novo + banco velho quebra a Config da Loja (coluna/chave desconhecida) e o `useLossPadrao`; site velho + banco novo funciona (ignora a coluna; a reserva já sobe). A parte da Explosão tem ordem própria em 2 tempos — §12.8.

## 6. Efeito em números (cópia, Ave Rara)
- **Explosão, cards internos com CAD não cortado.** Aviamentos (250 CADs, 1.033 linhas): Qtd necessária **320.723,29 → 336.137,41 un** (+15.414; 244 CADs têm loss). Insumos (265 CADs, 2.118 linhas; 1.580 com loss): **343.589,00 → 355.879,41** (+12.290). O "a separar" gravado (326.136,60) e o "a enviar" gravado (309.885,00) não mudam.
- **Exemplo BTCC0541** (104 pç): ELÁSTICO 2CM 1,58 × 104 = 164,32 → **172,54**; LASTEX 312,00 → **327,60**; "a separar" gravado continua 164,32 / 312,00.
- **D2:** Reservado de aviamento **338.801,03 → 355.061,75 un** (+16.260,72; 211 cards, 922 linhas); o Previsto cai o mesmo tanto.
- **P2:** hoje 1.106 de 1.180 aviamentos, 2.124 de 2.864 insumos, 520 de 631 tecidos e 506 de 609 materiais de vaga têm 5 % digitado; 74 / 731 / 105 / 101 estão com 0. Nenhuma linha existente muda ao configurar o padrão.

## 7. Migrations (existentes até `20261231370000`; `360000` e `380000` reservadas e `390000` condicional no CLAUDE.md:2793 — começa em `400000`)
| Arquivo | Conteúdo | Trava / hora | Guarda (ANTES) |
|---|---|---|---|
| `20261231400000_loss_padrao_config.sql` | ADD COLUMN + CHECK + `salvar_config_loja` | AccessExclusive por ms em `tenant_config` → **horário calmo**; tentativa atômica LOCK + ALTER, `lock_timeout` 1500 ms, até 3× (padrão da `20261222100000`) | `b8a42330…` |
| `20261231410000_loss_padrao_insumos.sql` | `_insumos_padrao_aplicar` + `salvar_insumos_iniciais` | só catálogo, qualquer hora | `21ef2312…`, `c174ac10…` |
| `20261231420000_explosao_conferencia.sql` | os 2 `_salvar_explosao_*_core` aceitam vazio + `_explosao_exige_conferencia` + portão em `salvar_explosao` e `baixar_estoque_tecido_corte` + Auditoria + chave `_explosao_semente_vazia()` = false | só catálogo | `8a80a182…`, `3eae6b9b…`, `c64e79a7…`, `599d3e6f…` |
| `20261231430000_explosao_gravadores.sql` | `_salvar_cad_completo_core`, `_enviar_modelo_para_cad_core` e os 3 `_receber_*`: regra nova atrás da chave (desligada = igual a hoje) | só catálogo | `7a44c25f…`, `8127c969…`, `632059dd…`, `61928b34…`, `c7cc50cf…` |
| `20261231440000_loss_estoque_aviamento.sql` | `_estoque_aviamento_core` (baixa só o informado + reserva com loss, UMA redefinição) + `_estoque_extrato_aviamento_core` + `fn_estoque_mov_log` | só catálogo; a ida RECUSA se alguma baixa mudaria | `439093c8…`, `2c0a9988…`, `aa7c2693…` |
| `20261231450000_explosao_semente_vazia_liga.sql` (DEPOIS do site) | `_explosao_semente_vazia()` passa a true | só catálogo | md5 da chave da 420000 |
Todas: guarda idempotente ANTES/DEPOIS (outro texto = P0001, nada muda), pós-condição (md5, ACL e atributos iguais, 1 assinatura por nome), `client_encoding=UTF8`, `transaction_timeout` 30 s, `psql -v ON_ERROR_STOP=1 -f` (nunca `\i` em txn), RAISE 5xx só ASCII. Nenhum dado muda na ida nem na volta.
`_down` em `supabase/rollback/`: `450000_down` desliga a chave; `440000_down`, `430000_down`, `420000_down` e `410000_down` devolvem o texto ANTES; `400000_down` devolve o `salvar_config_loja` ANTES e deixa a coluna inerte; `400000_down_drop` (separado) apaga CHECK e coluna. **Ordem:** `400000 → 410000 → 420000 → 430000 → 440000 → SITE → 450000`. Volta LIFO: `450000_down → SITE → 440000_down → 430000_down → 420000_down → 410000_down → 400000_down (→ _down_drop)`; todas antes do `370000_down` (as funções citam `_plan_tecido_metros_variante` e o `370000_down` recusaria apagá-lo — `loss370_down`).

**md5 pinados por terceiros (o que passa a recusar / o que atualizar):**
- `salvar_config_loja` `b8a42330`: `20261224100000/120000/130000` (ida e `_down`) → com a 400000 viva os 3 inversos recusam (desfazer a nossa antes); `tests/integration/config-loja-salvar.test.ts` → aceitar o sucessor.
- `_enviar_modelo_para_cad_core` `8127c969` e `_salvar_cad_completo_core` `7a44c25f` (430000): `20261231176000` (ida e `_down`), `tests/integration/e1-dados.ts`, `savepoints/*/kit/pins.txt` (os kits antigos não mudam; o kit deste deploy nasce com os pinos novos).
- `_estoque_aviamento_core` `439093c8` (440000): `20261103199200/199300` (ida, `_down`, `_down_drop`), `20261224200000` ("espelhado; exigido" na ida), `tests/integration/urgd-dados.ts` → sucessor. A 440000 repina os 3 cores no cabeçalho ("espelhado; exigido"), lido por `tests/integration/urg-a3-extrato.test.ts:505-527`; varredura do extrato = 0 esperado (reservado fica fora do extrato; a baixa muda igual no core e no extrato).
- `_baixar_estoque_tecido_corte_core` `2a6f0ef2` **NÃO é tocado** (pinado por `20261021100000`, `20261025300000` e 2 testes): o bloqueio fica nos 2 embrulhos que o chamam.
- Os 3 `_receber_*` (`632059dd`, `61928b34`, `c7cc50cf`): `supabase/rollback/20261221150000_fechamento_guarda_preco_comprado_down.sql` e `tests/integration/fechamento-guarda-preco.test.ts` → com a 430000 viva aquele inverso recusa; o teste aceita o sucessor.
- Sem pino em `supabase/`, `tests/` e `savepoints/`: `_insumos_padrao_aplicar`, `salvar_insumos_iniciais`, os 2 `_salvar_explosao_*_core`, `salvar_explosao`, `_estoque_extrato_aviamento_core`, `fn_estoque_mov_log` (os 2 últimos são comparados por TEXTO nos testes `urg-a3-*`).

## 8. Manual
`entrada-saida.ts:26-27` e `:57-58` (Explosão: a Qtd necessária conta a perda; o "a separar/a enviar" é o que você digita e é o que dá baixa), `criacao.ts:156` (a perda do aviamento e do insumo entra no custo E na Qtd necessária), `criacao.ts:194-195` (reserva de aviamento conta a perda), `cadastro.ts:460/490` (insumo vinculado: consumo × peças do tamanho × (1 + perda)), `entrada-saida.ts` Estoque de Aviamento "Reservado"; Explosão `:26-27`, `:33`, `:57-58` reescritos pelo §12.9 (nasce vazio, 0 = não vai, "Usar planejada", o envio bloqueia), seção da Config da Loja (campo novo; "só linhas novas"). Teste `tests/unit/manual-loss-geral.test.ts`.

## 9. Testes que provam
a. Fixture nos 2 lados (3.1). b. `explosao-aviamentos.test.ts`: soma linha a linha, par com loss misto, default do grupo sem CAD = necessária nova, valor salvo intocado. c. `explosao-insumo-tamanho.test.ts`: fator do par, vinculado a tamanho, sem par = fator 1, BOM carregando = "—". d. Fichas: planejada × fator nos 3 ramos e no BOM antes da Explosão; "a enviar" gravado intocado. e. Integração 400000: ida idempotente, guarda, pós, CAS/P0409, validação (texto, −1, 100,01, 3 casas), NULL × 0, CHECK contra UPDATE cru, `_down`/LIFO. f. 410000: card criado pelo Plan. Tecido e pelo importador nasce com o padrão; `salvar_insumos_iniciais` ausente = padrão, 0 = 0; loja sem padrão = 0 (igual a hoje). g. **Linhas existentes não mudam:** foto de `(loss, count)` das 4 tabelas antes/depois de gravar o padrão. h. Cópias: Replicar e Duplicar com padrão 7 e origem 5 → destino 5. i. Cliente: cada ponto do 4.3 nasce com o padrão; carga não reescreve 0; CAD nasce 0. j. Explosão sem pré-preenchimento: lista no §12.10. k. Reserva: reservado = Σ da conta com loss; `recebido/baixa/fisico` idênticos ao ANTES; extrato reconcilia; números do §6.

## 10. Riscos e fora do escopo
- **Riscos:** cascata de pinos (§7); ADD COLUMN em `tenant_config` (a tabela que todo portão lê — horário calmo, tentativa curta); a ficha passa a depender da leitura do BOM (falha = aviso e "Tentar de novo", não número errado); os riscos da Explosão estão no §12.12; o Previsto de aviamento cai 16,3 mil un de uma vez (mais itens negativos na tela); par repetido com loss diferente usa fator médio do par (total exato, linha aproximada); unidade fracionada (172,54) — sem arredondar para cima, como o tecido.
- **Fora:** baixa de tecido e de insumo; coluna de loss no CAD; peça teste (D3); "Reservado" de insumo (não existe); validação de 0..100 nas linhas do BOM no servidor (segue como no A2); `_aplicar_sim_no_modelo_core`; atualizar em massa linhas antigas com 0 (o dono disse que ficam).

## 11. Consultas (cópia 54422, só leitura)
a. Loss por tabela: `select loss_percent, count(*) from modelo_aviamentos group by 1` (idem `modelo_etiquetas`, `modelo_tecidos`, `plan_tecido_materiais`).
b. Explosão aviamento: `cad` não cortado de modelo `interno` ⨝ `modelo_aviamentos` ⨝ `Σ cad_grades.grade_total_planejada` → `Σ consumo × gt` e `× (1 + loss/100)`.
c. Explosão insumo: `cad_etiquetas.quantidade_planejada × fator do par` (fator = `Σ consumo × (1 + loss/100) / Σ consumo` por `(modelo, etiqueta, cor)`).
d. Reserva: réplica das CTEs `mod_grade`/`aprovado_nao_cad`/`reserva_modelo` do core; conferida com `select sum(reservado) from _estoque_aviamento_core(tenant)` = 338.801,03.
e. Quem chama/copia o core: `select proname from pg_proc where prosrc ~* '_estoque_aviamento_core'` → `_dashboard_estoque_core`, `_estoque_extrato_aviamento_core`, `_peca_teste_mini_baixar`, `_peca_teste_mini_estoque_core`, `baixar_os`, `estoque_aviamento`; nenhuma contém `reserva_modelo`.
f. Pinos: `grep -rl <md5> supabase tests savepoints`.

## 12. Explosão sem pré-preenchimento (decisões E1–E4 do dono, 18/dez) — substitui a D1 e o §3.4

Linhas de código citadas = branch em `b24a7a02` (as Tasks 2–4 estão mexendo em `ExplosaoDetail.tsx`, `explosao-aviamentos.ts`, `insumo-tamanho.ts` e nas fichas: conferir a linha pelo trecho citado). Funções do banco = `pg_get_functiondef` da cópia 54422.

### 12.1 Mapa: quem grava e quem lê as 4 colunas
`cad_aviamentos.quantidade_enviar` = planejada (base, sem loss) · `cad_aviamentos.quantidade_separar` = "a separar" · `cad_etiquetas.quantidade_planejada` = planejada · `cad_etiquetas.quantidade_enviar` = "a enviar" (+ `enviar_por_tamanho`). As 4 aceitam NULL e não têm default. **Nenhum caminho consegue gravar NULL hoje** — todo gravador faz `COALESCE(…, 0)`.

| # | Gravador / leitor | Hoje (evidência) | Muda? |
|---|---|---|---|
| G1 | `_salvar_explosao_aviamento_separar_core` (md5 `8a80a182…`) | `GREATEST(COALESCE((it->>'quantidade_separar')::numeric, 0), 0)`; no grupo aviamento × variante grava o valor na 1ª linha e **0 nas demais** | **SIM** (420000) |
| G2 | `_salvar_explosao_etiqueta_enviar_core` (md5 `3eae6b9b…`) | `GREATEST(COALESCE(…, 0), 0)` por `id` | **SIM** (420000) |
| G3 | `salvar_explosao` (RPC única, md5 `c64e79a7…`): rev → metragem → G1 → G2 → se `_enviar`, `_baixar_estoque_tecido_corte_core` | nenhuma checagem de conferência; não grava Auditoria | **SIM** (420000) |
| G4 | `baixar_estoque_tecido_corte(_cad_id, _rev_base)` (md5 `599d3e6f…`) — 2ª porta do envio; nenhuma tela chama (`grep "rpc(" src` = só `salvar_explosao`), mas a API aceita | idem | **SIM** (420000) |
| G5 | `salvar_explosao_aviamento_separar` / `_etiqueta_enviar` (embrulhos estreitos; nenhuma tela chama) | usam G1/G2 | herdam G1/G2 |
| G6 | `_baixar_estoque_tecido_corte_core` (md5 `2a6f0ef2…`) — ÚNICO que faz `enviado_corte = true` (`fn_etapas_pl_entrada_cad` e `sidebar_badges` só LEEM) | não olha aviamento/insumo | NÃO (pinado; o portão fica em G3 e G4, com anti-drift) |
| G7 | `_salvar_cad_completo_core` (md5 `7a44c25f…`), corpo linhas 103-105 (`DELETE` das 3 filhas) e 193-205 (`INSERT` com `COALESCE(a->>'quantidade_separar', 0)`, `COALESCE(e->>'quantidade_enviar', 0)`, `COALESCE(e->'enviar_por_tamanho', '{}')`) | a cada Salvar do Sheet apaga e regrava com a semente que a tela manda (`ficha-cad.ts:430-437`) — inclusive em card já enviado, com "Editar" (`persistir-bom.ts:42`) | **SIM** (430000) |
| G8 | `_enviar_modelo_para_cad_core` (md5 `8127c969…`), corpo linhas 153-161 (CAD novo: `quantidade_enviar = quantidade_separar = ROUND(consumo × Σ tamanhos, 4)`) e 88-99 (CAD já existe: não toca nas linhas) | semente = planejada | **SIM** (430000) |
| G9 | `_receber_oc_p_acabado_core` (`632059dd…`, linhas 112-118), `_receber_item_oc_p_acabado_core` (`61928b34…`, linhas 80-85), `_receber_item_oc_importado_core` (`c7cc50cf…`, linha 81) | `DELETE FROM cad_etiquetas` + `INSERT` com planejada = a enviar, a CADA recebimento | **SIM** (430000) |
| G10 | Dev antigo `ModeloDetailPanel.tsx:2146-2155` | só montado com `somenteLeitura`; Salvar inalcançável | NÃO |
| G11 | API crua: `authenticated` tem a policy `child_all_cad_aviamentos`/`child_all_cad_etiquetas` (ALL, por loja) | pode gravar qualquer valor fora das RPCs | NÃO (exposição que já existe; a baixa nova trata NULL como 0) |
| G11b | `_urg_r1b_enviar_previa` / `_urg_r1b_enviar_rodar` (correção única da R1b; `_rodar` faz UPDATE em `cad_etiquetas.quantidade_enviar`) | EXECUTE só `service_role`; nenhuma função chama; nenhuma tela usa | NÃO (morta; anotar "não rodar de novo") |
| G12 | Importadores, OS de aviamento, peça teste/mini (`_peca_teste_mini_linhas` lê o BOM), dashboards | **não tocam** nas 4 colunas: `select proname from pg_proc where prosrc ~* 'cad_aviamentos|cad_etiquetas|quantidade_separar|enviar_por_tamanho'` devolve só 20 funções, nenhuma delas dessas famílias | NÃO |
| L1 | `_estoque_aviamento_core.baixa_cad` (linha 36), `_estoque_extrato_aviamento_core` (linha 62), `fn_estoque_mov_log` (6×: linhas 10, 12, 41, 43, 72, 74) | `COALESCE(NULLIF(quantidade_separar, 0), quantidade_enviar, 0)` — vazio OU 0 baixam a PLANEJADA | **SIM** (440000) |
| L2 | `_estoque_etiqueta_core` (linhas 30, 36, 50), `_estoque_extrato_insumo_core` (linha 52), `fn_estoque_mov_log` (insumo, 6×) | `coalesce(quantidade_enviar, 0)`; com `enviar_por_tamanho ≠ {}` vale o mapa (0 linhas assim na cópia) | NÃO (0 já baixa 0; vazio baixa 0) |
| L3 | `_avaliar_condicoes_kanban_core` linhas 75 e 79 + espelho `kanban-condicoes.ts:118` | `coalesce(x, 0) > 0` | NÃO |
| L4 | `_dashboard_estoque_core`, `_peca_teste_mini_estoque_core`/`_baixar`, `baixar_os`, `estoque_aviamento` | chamam o core (não copiam a conta) | herdam L1 |
| L5 | Explosão: `ExplosaoDetail.tsx:446`, `:449`, `:637` (`Number(x ?? 0)`), `:659` e `:716` (semente local = necessária quando vazio), `:733` e `:832` (payload `?? 0`), `:793` (`nadaASeparar`, única trava), `explosao-aviamentos.ts:106` (`salvo ?? quantidade`), `insumo-tamanho.ts:194` (`salvo ?? quantidade`), `blankZero` em `ExplosaoAviamentosSection.tsx:93` e `ExplosaoInsumosSection.tsx:121` (0 aparece como vazio) | pré-preenche e não distingue vazio de 0 | **SIM** (T5, T15) |
| L6 | Fichas: `useFichaData.ts:380/385` (`num()` vira 0), `FichaTecnica.tsx:116-117/163`, `CadFichaCorte.tsx:216-217/261`, `ficha-antes-explosao.ts:60/69` e `ficha-comprado.ts:104/116` (antes da Explosão imprimem 0) | vazio sai "0" | **SIM** (T16): vazio impresso em branco |
| L7 | Colaboração da Explosão: `aviBlob`/`etiBlob` (`ExplosaoDetail.tsx:443-449`), merge por seção | `number`; vazio vira 0 | **SIM** (T5): `number \| null`, vazio ≠ 0 no 3-vias |
| L8 | `_reverter_corte_tecido_core` (linhas 46-73) | não toca nas 2 tabelas | NÃO (a conferência fica) |
| L9 | `voltar_modelo_desenvolvimento` | só `modelos.enviado_cad = false` | NÃO (ver R4) |

### 12.2 Estado dos dados (cópia; consulta no §12.13-a)
| Tabela | CAD cortado | Na Explosão | Linhas / CADs | "a separar/a enviar" NULL | = 0 | 0 com planejada > 0 |
|---|---|---|---|---|---|---|
| aviamento | não | não | 852 / 216 | **0** | 162 | 0 |
| aviamento | não | sim | 192 / 38 | **0** | 1 | 0 |
| aviamento | sim | sim | 98 / 20 | **0** | 3 | 0 |
| insumo | não | não | 1.733 / 232 | **0** | 409 | — |
| insumo | não | sim | 389 / 36 | **0** | 6 | — |
| insumo | sim | sim | 193 / 21 | **0** | 2 | — |

- **Não existe NULL em nenhuma das 4 colunas.** Logo NULL pode ser o marcador de "ninguém conferiu" sem backfill e sem DDL: toda linha que já existe é número e continua valendo como hoje.
- Baixa de aviamento dos CADs cortados pelas 3 fórmulas: antiga `COALESCE(NULLIF(sep,0), env, 0)` = **28.663,92**; `COALESCE(sep, env, 0)` = 28.663,92; `COALESCE(sep, 0)` = **28.663,92** (98 linhas). Nenhuma baixa muda.
- Fora da Explosão, 66 linhas de insumo têm "a enviar" ≠ planejada: **as 66 são insumo vinculado a tamanho** (semente antiga), não digitação. Nos aviamentos fora da Explosão, 0 linhas diferem. Ou seja: fora da Explosão só há semente.
- Par repetido no CAD: 11 grupos de aviamento (26 linhas; 1 em CAD cortado) e 19 pares de insumo. 1 CAD cortado está fora da Explosão (voltou ao Desenvolvimento).
- `audit_log` com `tabela in ('cad_aviamentos','cad_etiquetas')`: 0 linhas — hoje a conferência não deixa rastro.

### 12.3 As regras
- **R1 — marcador.** `quantidade_separar` (aviamento) e `quantidade_enviar` (insumo) NULL = "ninguém conferiu". Número (inclusive 0) = conferido. **Grupo de aviamento** (aviamento × variante dentro do CAD, a unidade que a tela mostra): vazio = TODAS as linhas do grupo NULL; senão o valor é `Σ coalesce(quantidade_separar, 0)`. Gravar número no grupo = 1ª linha recebe o valor e as demais 0 (como hoje); gravar vazio = todas NULL. Insumo é por linha (`id`).
- **R2 — novo × antigo sem backfill.** Quem decide é a LINHA: nasceu depois da chave ligada (12.8) = NULL; já existia = número, fica como está (E4).
- **R3 — quem CHEGA à Explosão chega vazio.** No envio à Explosão (`_enviar_modelo_para_cad_core`), quando `modelos.enviado_cad` passa de false para true e o CAD NÃO está cortado: CAD novo nasce com `quantidade_separar` NULL; CAD que já existia tem as 2 colunas esvaziadas. Cobre os 216 + 232 CADs antigos que ainda não foram enviados (só têm semente — 12.2) sem tocar neles antes da hora. CAD cortado nunca é esvaziado.
- **R4 — card que VOLTOU ao Desenvolvimento e é reenviado:** chega vazio também, e o que tinha sido conferido vai para a Auditoria (autor = quem reenviou). Não é silencioso: a tela mostra as linhas vazias e o envio ao PCP bloqueia. É a única escolha com alternativa — pergunta P1 (12.11).
- **R5 — fora da Explosão ninguém mexe na conferência.** O Salvar do Sheet (`_salvar_cad_completo_core`) e o recebimento do comprado (3 `_receber_*`) passam a IGNORAR o que a tela manda nas 2 colunas e a preservar o que existe, por par: aviamento por grupo (aviamento, variante); insumo por (insumo, cor) — dentro do par repetido os valores são devolvidos na ordem `consumo, valor` (não existe ordem de linha estável: todo gravador faz DELETE + INSERT e o `created_at` é o mesmo para todas; 286 casos na cópia). Par novo = NULL. Par que saiu do BOM some (com registro na Auditoria se tinha número). Vale também para `enviar_por_tamanho`. Conserta a "decisão F3 #7": hoje o Salvar do Sheet num card já enviado apaga em silêncio o que a Explosão conferiu e, em CAD cortado, mexe na baixa.
- **R6 — bloqueio no servidor.** Todo caminho que envia ao PCP chama `_explosao_exige_conferencia(_cad_id)`: grupo de aviamento vazio ou insumo com `quantidade_enviar` NULL (e `enviar_por_tamanho = {}`) → `P0001`, nada grava, estoque não baixa. Salvar (sem enviar) aceita linha vazia: dá para conferir aos poucos.
- **R7 — baixa só do informado.** Aviamento: `COALESCE(quantidade_separar, 0)`. 0 digitado baixa 0 (hoje baixaria a planejada). Insumo já é assim.
- **R8 — "Usar planejada".** Por linha e "em tudo", nos 2 blocos, só em modo de edição: copia a Qtd necessária COM loss arredondada a 2 casas (a coluna é `numeric(10,2)`: 172,536 → 172,54). "Em tudo" sobrescreve todas as linhas do bloco, como o do tecido. Desabilitado enquanto a necessária é "—" (BOM carregando, RF-2). Tecido intocado.

### 12.4 Servidor da Explosão (migration 420000)
- **G1/G2 aceitam vazio.** Chave presente com JSON `null` = vazio; número = `GREATEST(n, 0)`. G1 grava o grupo conforme R1.
- **Formato novo do item** (`"fmt": 2`, mandado só pelo site novo). Item SEM `fmt` (aba velha) que traga número para grupo/linha que está VAZIO no banco → `RAISE 'explosao_versao_antiga: recarregue a pagina para conferir as quantidades desta Explosao' USING ERRCODE = 'P0001'` (a aba velha mostra a necessária como se estivesse preenchida e gravaria uma conferência que ninguém fez). Item sem `fmt` em linha que já tem número = como hoje.
- **`_explosao_exige_conferencia(_cad_id uuid)`** (plpgsql, `SET search_path`, EXECUTE revogado dos 3): conta os vazios de R6 e, se houver, `RAISE EXCEPTION 'explosao_sem_conferencia: aviamentos=% insumos=%' USING ERRCODE = 'P0001', DETAIL = <jsonb {aviamentos:[{aviamento_id, variante_aviamento_id}], insumos:[id]}>`. Mensagem só ASCII; a tela traduz e marca as linhas.
- **Portões:** `salvar_explosao` chama o helper quando `_enviar`, DEPOIS de gravar G1/G2 e ANTES do `_baixar…_core`; `baixar_estoque_tecido_corte` chama antes do core. Anti-drift por lista exata: das 5 funções cujo `prosrc` cita `_baixar_estoque_tecido_corte_core`, as 2 que o CHAMAM (`salvar_explosao`, `baixar_estoque_tecido_corte`) citam `_explosao_exige_conferencia`; `_peca_teste_tecido_baixar`, `_plan_tecido_vinculos_detalhe_core` e `_reverter_corte_tecido_core` só o mencionam (lista branca); nome novo = classificar.
- **Auditoria:** `salvar_explosao` fotografa os grupos/linhas antes e depois de G1/G2 e chama `_audit_evento_secao(modelo, loja, 'Explosão', 'cad', diff)` (o helper já grava autor e hora e nunca derruba o Salvar). Diff por linha: `"<aviamento> · <variante> — a separar": {de, para}`, `"<insumo> · <cor> — a enviar": {de, para}`; vazio = `null`. Sem mudança = sem registro.
- **Chave `_explosao_semente_vazia()`** (SQL IMMUTABLE, sem definer, EXECUTE revogado dos 3): nasce `false`; os gravadores do 12.6 só usam as regras R3/R5 com ela `true` (12.8).

### 12.5 Baixa e estoque de aviamento (migration 440000 — uma redefinição só do core)
- `_estoque_aviamento_core`: `baixa_cad` passa a `SUM(COALESCE(ca.quantidade_separar, 0))` **e** `reserva_modelo` passa a `SUM(public._plan_tecido_metros_variante(ma.consumo, ma.loss_percent, mg.gt, 1))` (D2). `_estoque_extrato_aviamento_core` (linha 62) e `fn_estoque_mov_log` (6×) recebem a MESMA expressão de baixa, no mesmo arquivo: o saldo final do extrato continua = físico da linha e o log continua espelhando o core (testes `urg-a3-extrato-reconcilia`, `urg-a3-extrato`, `urg-a3-mov-log`).
- **Por que `COALESCE(sep, 0)` e não `COALESCE(sep, enviar, 0)`:** uma linha NULL pode nascer em CAD cortado (card cortado que voltou ao Desenvolvimento e ganhou um aviamento no Sheet). Com o fallback ela baixaria a planejada sem ninguém ter conferido — contra a E4. Sem o fallback baixa 0 até alguém conferir, e o "Reenviar" bloqueia mostrando a linha.
- Em CAD cortado o Salvar do Sheet já gera hoje "sai/entra" no `estoque_mov_log` (o gatilho dispara no DELETE e no INSERT); com a R5 o par passa a se anular (mesmo valor), em vez de mover a baixa para a semente.
- CAD NÃO cortado com `quantidade_separar = 0` e planejada > 0: **0 linhas** na cópia. Em produção entra no Passo 0 — se houver, são zeros da época em que a tela mostrava 0 como vazio e a baixa caía na planejada; passam a baixar 0 e a lista vai ao dono.
- **Prova de que nada muda na ida:** 12.2 (28.663,92 nas 3 fórmulas; 0 NULL). A própria migration confere antes de trocar: `SELECT count(*) FROM cad_aviamentos ca JOIN cad c ON c.id = ca.cad_id AND c.enviado_corte WHERE COALESCE(NULLIF(ca.quantidade_separar,0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0)` > 0 → `RAISE 'lossg_baixa_mudaria: N linhas'`, nada muda. Em produção é o Passo 0: se der ≠ 0, PARAR e levar ao dono (seria baixa de estoque mudando sozinha).
- Insumo: baixa não muda (L2). **Reserva de insumo não existe** (`_estoque_etiqueta_core` devolve `recebido, prev_receb, baixa, fisico`; nenhuma CTE de reserva) — não há o que "contar o loss"; criar é pergunta P2.

### 12.6 Gravadores fora da Explosão (migration 430000, tudo atrás da chave; chave desligada = byte a byte o comportamento de hoje)
- `_salvar_cad_completo_core`: antes do `DELETE`, fotografa os valores por par (R5); no `INSERT`, com a chave ligada, usa a foto (par novo = NULL) e ignora `quantidade_separar` / `quantidade_enviar` do insumo / `enviar_por_tamanho` do payload. `quantidade_enviar` do aviamento e `quantidade_planejada` (as planejadas) continuam vindo do payload. Par com número que saiu → 1 linha no diff do `_audit_evento_secao` que a função já chama.
- `_enviar_modelo_para_cad_core`: R3/R4. Esvaziar um CAD que tinha número → Auditoria ("Explosão", de = número, para = vazio).
- 3 `_receber_*`: foto por par antes do `DELETE`; par que existia mantém o "a enviar"; par novo = NULL; a planejada é recalculada como hoje.
- A tela do Sheet (`montarCadPayload`) **não muda**: continua mandando as chaves (com a chave desligada o servidor ainda precisa delas; ligada, ignora). Aba velha do Sheet fica inofensiva.

### 12.7 Tela da Explosão e fichas
- Vazio de verdade: `aSeparar`/`aEnviar` = `number | null`; sem `?? quantidade`, sem `?? 0`; `NumberInput` sem `blankZero` (vazio = campo em branco, 0 = "0"); payload leva `null` e `fmt: 2`; totais tratam vazio como 0; blobs do 3-vias com `null` (vazio ≠ 0).
- Grupo do BOM sem linha no CAD (0 na cópia): campo desabilitado com a dica "Salve o card no Planejamento para criar esta linha" (hoje o valor digitado é descartado calado pelo servidor); não entra na conta do bloqueio.
- Bloqueio na tela: o diálogo "Enviar para PCP" lista as linhas vazias ("Faltam conferir: ELÁSTICO 2CM · Preto; ETIQUETA COMPOSIÇÃO…"; 0 = não vai) e não mostra o botão de enviar; as linhas ganham destaque âmbar. O servidor repete a checagem (R6).
- Fichas impressas: vazio sai em BRANCO (para preencher à mão), 0 sai "0" — inclusive antes da Explosão (`zerarAEnviar*` e `linhas*DoBom` passam a devolver vazio) e por tamanho.

### 12.8 Deploy em 2 tempos (para o site velho nunca gravar conferência falsa)
1. Banco: `420000 → 430000 → 440000` (chave desligada). Nenhuma linha NULL nasce; o site velho segue funcionando igual. Única mudança visível: 0 digitado em aviamento passa a baixar 0.
2. SITE novo. Sabe lidar com número e com vazio.
3. Banco: `450000` (liga a chave). A partir daqui os cards chegam vazios. Aba velha da Explosão ainda aberta num card novo recebe `explosao_versao_antiga` (texto legível mesmo sem tradução) e nada grava.
- **Site novo + banco velho é PROIBIDO** (o banco velho transforma `null` em 0 = "conferi e não vai" e baixa a planejada): banco antes; na volta, `450000_down` → SITE → o resto.
- Dados que não voltam sozinhos: linhas NULL criadas com a chave ligada ficam NULL; com o site antigo aparecem pré-preenchidas com a necessária (comportamento antigo) e, com o `440000_down`, baixam a planejada.

### 12.9 Auditoria e Manual
- Auditoria (autor e hora): conferência na Explosão (12.4), esvaziar no envio (12.6) e par conferido que saiu no Salvar do Sheet (12.6). Entidade "Explosão" no filtro da tela de Auditoria.
- Manual `entrada-saida.ts`: `:26-27` (o "a separar/a enviar" nasce vazio; "Usar planejada" copia a necessária já com a perda; 0 = conferi e não vai), `:33` (o envio bloqueia também com linha sem conferir e mostra quais), `:57-58` (ajuda dos 2 campos), Estoque de Aviamento (a baixa é só do que foi informado; Reservado conta a perda).

### 12.10 Testes
Fixture compartilhada `tests/fixtures/explosao-conferencia-casos.ts` (grupo vazio / 0 / número / par repetido) usada pelo TS e pelo SQL. Unit: libs sem default; payload com `null` e `fmt`; 3-vias vazio × 0; `linhasSemConferencia`; "Usar planejada" (2 casas, não roda com "—"); fichas com vazio. Integração (cópia, `withTx`, `LOSSG_TXN=1`): Salvar parcial grava NULL; 0 grava 0; envio com vazio = P0001 e estoque intacto; envio com tudo conferido passa; `baixar_estoque_tecido_corte` também bloqueia; aba velha (sem `fmt`) recusada só em linha vazia; Auditoria com autor; chave desligada = gravadores idênticos ao texto ANTES; chave ligada = R3, R4 e R5 (Sheet preserva número e vazio, par novo vazio, CAD cortado intocado; recebimento repetido preserva); baixa: 0 digitado baixa 0, total dos CADs cortados idêntico ao ANTES linha a linha, extrato reconcilia, log registra vazio → número; reserva com loss (números do §6); guarda `lossg_baixa_mudaria`; idas idempotentes, guardas, `_down` LIFO.

### 12.11 Perguntas ao dono
- **P1.** Um card que já estava na Explosão, teve as quantidades conferidas, **voltou ao Desenvolvimento e foi reenviado**: as quantidades de aviamentos e insumos chegam (A) vazias de novo, para conferir outra vez — recomendado: o card voltou justamente para mudar, e conferir de novo evita mandar número velho; o que tinha fica na Auditoria — ou (B) como estavam? O plano está com A. Com B, o servidor precisa de uma marca nova por CAD ("já foi conferido") — +1 h 30.
- **P2 (só registro).** Insumo não tem coluna "Reservado" no estoque (aviamento e tecido têm). Quer que passe a ter? Seria frente própria; nada muda agora.

### 12.12 Riscos
- Cascata de md5: `_salvar_cad_completo_core` e `_enviar…` (E1 `176000`, `e1-dados.ts`), os 3 `_receber_*` (`20261221150000_down`, `fechamento-guarda-preco.test.ts`), core de aviamento (R11 `199200/199300`, `20261224200000`, `urgd-dados.ts`). Todos pelo helper de sucessor.
- 8 funções redefinidas na 430000/440000 são das mais sensíveis do sistema (Salvar do Sheet, recebimento, estoque): a chave desligada tem de ser provada idêntica ao texto ANTES, por teste.
- Conferência preservada pode ficar VELHA: grade mudou no Sheet com "Editar" num card que está na Explosão → o número conferido fica e a Qtd necessária ao lado muda. Não bloqueia. (Em card que voltou ao Desenvolvimento a R4 resolve.)
- Revenda que aparece na Explosão sem "Enviar à Explosão" (`enviado_cad` nunca vira true): conferida e depois enviada pelo Sheet → R3 esvazia (com Auditoria).
- O 1º envio de cada um dos CADs antigos gera 1 registro de Auditoria "semente → vazio" (ruído esperado, 1 vez por card).
- Janela entre o passo 2 e o 3 do 12.8: cards chegam à Explosão ainda pré-preenchidos (minutos).
- Deixa pronto para o deploy seguinte ("salvar a Explosão depois de enviada pede confirmação e registra"): a baixa de aviamento e de insumo passa a ser exatamente o número gravado, o diff de/para já é calculado dentro de `salvar_explosao` e nada fora da Explosão altera esses números.

### 12.13 Consultas (cópia 54422, só leitura)
a. Estado: `select c.enviado_corte, m.enviado_cad, count(*), count(*) filter (where ca.quantidade_separar is null), count(*) filter (where ca.quantidade_separar = 0), count(*) filter (where coalesce(ca.quantidade_separar,0) = 0 and coalesce(ca.quantidade_enviar,0) > 0) from cad_aviamentos ca join cad c on c.id = ca.cad_id join modelos m on m.id = c.modelo_id group by 1, 2` (idem `cad_etiquetas` com `quantidade_enviar`).
b. Baixa nas 3 fórmulas: `select sum(coalesce(nullif(quantidade_separar,0), quantidade_enviar, 0)), sum(coalesce(quantidade_separar, quantidade_enviar, 0)), sum(coalesce(quantidade_separar, 0)) from cad_aviamentos ca join cad c on c.id = ca.cad_id where c.enviado_corte`.
c. Quem toca: `select proname from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* 'quantidade_separar|cad_etiquetas|cad_aviamentos|enviar_por_tamanho'` (20 funções) e `… prosrc ~* '_baixar_estoque_tecido_corte_core'`.
d. Kanban: `select count(*) from tenant_config where kanban_requisitos::text like '%separar_enviar_preenchido%' or revenda_kanban_requisitos::text like '%separar_enviar_preenchido%'` = 0.
e. Pinos: `grep -rl <md5> supabase tests savepoints`.
