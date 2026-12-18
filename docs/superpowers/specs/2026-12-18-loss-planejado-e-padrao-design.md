# Loss na quantidade necessária (aviamento/insumo) + % Loss padrão da loja — desenho (18/dez/2026)

Worktree `loss-geral`, branch `loss/planejado-e-padrao` (nasce do Deploy A2, `d2335799`). Cópia local 54422 (só leitura), já com a `20261231370000`. Entra no deploy SEGUINTE ao A2.
Números da cópia = loja Ave Rara (`20c84a36…`), consultas no §11. md5 = `md5(pg_get_functiondef(oid))`, como as guardas das migrations.

## 1. Pedidos e decisões já fechadas pelo dono (18/dez)
- **P1.** "qtd necessária em explosão está vindo com as unidades certas e sem considerar o loss, é aí que tem que considerar o loss, a separar/enviar é digitado na mão." → a **Qtd necessária** de aviamentos e insumos passa a `consumo × peças × (1 + loss/100)`. O "a separar/a enviar" **salvo não é mexido**.
- **P2.** Campo na Config da Loja com o **% Loss padrão** (um valor por loja) para tecidos, aviamentos e insumos. **Só linha NOVA** nasce com ele; as existentes ficam; cópia mantém o loss da origem ("isso mesmo").
- O loss do custo NÃO muda (`_custo_linha`, invariante 15). A baixa NÃO muda (continua = "a separar/a enviar" gravado).

## 2. Hoje — todos os pontos que calculam ou exibem a quantidade necessária/planejada

| # | Onde | Conta hoje | Muda? |
|---|---|---|---|
| 1 | Explosão › Aviamentos — `src/lib/explosao-aviamentos.ts:108` (`quantidade = Σconsumo × gradeTotalGeral`), exibida em `ExplosaoAviamentosSection.tsx:87`; BOM lido em `ExplosaoDetail.tsx:258-268` (sem `loss_percent`) | sem loss | **SIM** |
| 2 | Explosão › Insumos — `src/lib/insumo-tamanho.ts:189` (`consumo × pecasDoInsumo`), exibida em `ExplosaoInsumosSection.tsx:113`; base = `cad_etiquetas` (`ExplosaoDetail.tsx:291-303`) | sem loss | **SIM** |
| 3 | Ficha de Corte impressa PELA Explosão — `ExplosaoDetail.tsx:739-753` (`quantidade_enviar: l.quantidade`) → `CadFichaCorte` (`:1286`) | herda 1 e 2 | **SIM** (herda) |
| 4 | Fichas impressas (Ficha Técnica, Ficha de Corte, `PrintFicha`, `BotaoFichaTecnica`, `pcp.servicos.$modeloId.tsx:1830`) — `useFichaData.ts:380` (aviamento "Quantidade Planejada" = `cad_aviamentos.quantidade_enviar` GRAVADA) e `:385` (insumo); a planejada do insumo é calculada no componente: `FichaTecnica.tsx:161/168` e `CadFichaCorte.tsx:258/266` (`e.consumo × grade`), `insumo-tamanho.ts:209` (vinculado) | sem loss | **SIM** |
| 5 | Ficha ANTES da Explosão / comprado — `src/lib/ficha-comprado.ts:102` (`linhasEtiquetaDoBom`) e `:116` (`linhasAviamentoDoBom`); selects do BOM em `useFichaData.ts:245/255` (sem loss) | sem loss | **SIM** |
| 6 | Semente gravada pelo Salvar do Sheet — `ficha-cad.ts:432` (`quantidade_enviar` = `quantidade_separar` = `round4(consumo × Σtamanhos)`) e `:436-437` (`quantidade_planejada` = `quantidade_enviar`) → `_salvar_cad_completo_core` (DELETE + INSERT, linhas 99-100/186-200 do corpo) | sem loss | **decisão D1** |
| 7 | Semente gravada pelo envio — `_enviar_modelo_para_cad_core` (md5 `8127c969…`): só quando o CAD ainda NÃO existe; grava `cad_aviamentos.quantidade_enviar/separar = ROUND(consumo × v_grade_total, 4)`. **Não cria `cad_etiquetas`** (os comentários que dizem o contrário estão velhos); card interno ganha `cad_etiquetas` só pelo Salvar do Sheet (#6) | sem loss | **decisão D1** |
| 8 | Comprado (revenda/importado) — `_receber_oc_p_acabado_core`, `_receber_item_oc_p_acabado_core`, `_receber_item_oc_importado_core` materializam `cad_etiquetas` (planejada = a enviar = consumo × peças recebidas) | sem loss | NÃO (a tela mostra a necessária com loss; a semente do comprado fica — 1 linha com loss na cópia: 60 → 63) |
| 9 | Peça teste — `src/lib/peca-teste-mini.ts:209` (aviamento) e `:240` (insumo): `necessaria = consumo × 1`; espelho SQL `_peca_teste_mini_linhas` (md5 `3d73d0db…`); o tecido da mini já tem loss (`:185`) | sem loss | **decisão D3** (recomendado: não) |
| 10 | Reserva de aviamento — `_estoque_aviamento_core.reserva_modelo` (md5 `439093c8…`): `SUM(consumo × Σgrade_total)` | sem loss | **decisão D2** |
| 11 | Reserva de insumo — **não existe**: `_estoque_etiqueta_core` (md5 `de6eeb18…`) só tem `rec`, `prev` e baixas; nenhuma CTE de reserva | — | nada a fazer |
| 12 | Tela CAD do Dev antigo — `ModeloDetailPanel.tsx:2146-2154`: só é montado com `somenteLeitura` (`criacao.desenvolvimento.tsx:1210`); o Salvar dele não é alcançável | sem loss | NÃO |
| 13 | Requisito do kanban "explosão" (`kanban-condicoes.ts:118`, `_avaliar_condicoes_kanban_core`): só testa `a separar/a enviar > 0` | — | NÃO |
| 14 | Baixa — `baixa_cad` = `COALESCE(NULLIF(quantidade_separar,0), quantidade_enviar, 0)` (`_estoque_aviamento_core`; cópia por texto em `fn_estoque_mov_log`, teste `urg-a3-mov-log`); insumo = `quantidade_enviar`/`enviar_por_tamanho` | — | **NÃO** (por isso a coluna gravada `cad_aviamentos.quantidade_enviar` NUNCA recebe loss — ver 3.3) |

Já contam o loss e ficam: custo (`_custo_linha`, `recomputeAviamento/Etiqueta`), reserva de tecido (`_estoque_tecido_core.reserva_mod`), Plan. Tecido (370000).

**De onde sai o loss:** `cad_aviamentos` e `cad_etiquetas` não têm a coluna (consulta `\d`). O loss mora em `modelo_aviamentos.loss_percent` (numeric 5,2) e `modelo_etiquetas.loss_percent` (numeric 10,2), ambos anuláveis e sem default; na cópia **nenhum NULL** (1.180 / 2.864 linhas, todas 0 ou valor).

**Estado dos dados (cards internos com CAD ainda não cortado: 330 CADs):** `cad_aviamentos` 1.033 linhas em 250 CADs, todas com `quantidade_separar = quantidade_enviar` (nunca digitado diferente); `cad_etiquetas` 2.118 linhas em 265 CADs, 234 com "a enviar" ≠ planejada (232 menores, 2 zeradas), nenhuma NULL. 0 linhas de CAD sem par no BOM e 0 do BOM sem par no CAD. Em CAD cortado: 98 linhas de aviamento, nenhuma com `separar = 0` e `enviar > 0` (o fallback da baixa não está em uso).

## 3. Pedido 1 — a regra

### 3.1 Fonte única da conta (SQL ⇄ TS) e fixture
- **SQL: nenhuma função nova.** A expressão já existe e já é a fonte da 370000: `public._plan_tecido_metros_variante(_consumo, _loss, _grade, _mult)` = `coalesce(consumo,0) × (1 + coalesce(loss,0)/100.0) × coalesce(grade,0) × coalesce(mult,1)`, IMMUTABLE, sem arredondar, EXECUTE revogado. Para unidades: `_plan_tecido_metros_variante(consumo, loss, pecas, 1)`. Só é chamada se D1 e/ou D2 forem aprovadas (3.4, 3.5).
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
- Não salvo de verdade (grupo do BOM sem linha no CAD; `quantidade_enviar` NULL; tamanho sem chave em `enviar_por_tamanho`, o `?? planej` das fichas): o default da tela passa a ser a necessária NOVA (com loss) — não há valor do usuário ali.

### 3.4 "A separar/a enviar" que ainda não foi digitado (decisão D1)
Fato: para o aviamento **não existe estado "não salvo"** — a linha nasce gravada igual à necessária (itens 6 e 7) e o Salvar/Enviar da Explosão regrava o que está na tela (`ExplosaoDetail.tsx:733`, `:828-834`). E **todo Salvar do Sheet num card com CAD regrava a semente** (`deveGravarCad`, `ficha-cad.ts:529-536`; `persistir-bom.ts:42`: "apaga os ajustes da Explosão — decisão F3 #7"), hoje já sem loss.
- Linha JÁ gravada: fica como está (decisão do dono). A tela mostra a Qtd necessária maior ao lado.
- **D1-A (recomendado): a semente nova = necessária com loss.** Só os 2 gravadores vivos mudam, e só no "a separar/a enviar": `montarCadPayload` (`quantidade_separar` do aviamento e `quantidade_enviar` do insumo) e `_enviar_modelo_para_cad_core` (`quantidade_separar`). Nenhum UPDATE em linha existente. Consequência a dizer ao dono: card com CAD que ainda NÃO foi enviado à Explosão (294 CADs, 844 + 1.729 linhas) é re-semeado no próximo Salvar do Sheet, como já é hoje — agora com loss; card já na Explosão (36 CADs, 189 + 389 linhas) fica travado no Sheet e mantém o número gravado.
- D1-B: a semente fica sem loss; todo card novo chega à Explosão com "a separar" menor que a "Qtd necessária" e a pessoa digita linha a linha.

### 3.5 Reserva de estoque (decisão D2)
- **Insumo:** não há reserva em `_estoque_etiqueta_core` — nada muda, com qualquer decisão.
- **Aviamento — D2 (recomendado: sim, em migration própria e ÚLTIMA, para poder ficar de fora):** `reserva_modelo` passa a `SUM(public._plan_tecido_metros_variante(ma.consumo, ma.loss_percent, mg.gt, 1))`, espelhando o tecido. Lê o core: tela Estoque de Aviamento, `_dashboard_estoque_core`, `_peca_teste_mini_estoque_core`/`_baixar`, `baixar_os`, extrato. **Não precisa regerar a 177000:** `_estoque_extrato_aviamento_core` CHAMA o core e não copia a reserva (consulta §11-e; corrige a nota da memória). `fn_estoque_mov_log` copia só o `baixa_cad`, que não muda.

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
- **Muda:** Explosão (Qtd necessária dos 2 blocos + ficha impressa), Ficha Técnica e Ficha de Corte (planejada), Config da Loja, nascimento de linha em Plan. Tecido / Sheet / "+ Novo" / "Criar vários cards" / card criado pelo Plan. Tecido / importador; com D1, a semente do "a separar/a enviar"; com D2, Reservado e Previsto do Estoque de Aviamento e do Dashboard de estoque; Manual.
- **Não muda:** custo e preço, baixa, extrato, kanban, Plan. Tecido (compra), reserva de tecido, Exportar, Relatório, OTB, Integração/API (contrato igual), peça teste.
- **Site × banco:** banco ANTES do site. Site novo + banco velho quebra a Config da Loja (coluna/chave desconhecida) e o `useLossPadrao`; site velho + banco novo funciona (ignora a coluna; com D2 a reserva já sobe).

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
| `20261231420000_loss_semente_explosao.sql` (**só com D1-A**) | `_enviar_modelo_para_cad_core`: `quantidade_separar` pela conta com loss | só catálogo | `8127c969…` |
| `20261231430000_loss_reserva_aviamento.sql` (**só com D2**) | `_estoque_aviamento_core.reserva_modelo` | só catálogo | `439093c8…` |
Todas: guarda idempotente ANTES/DEPOIS (outro texto = P0001, nada muda), pós-condição (md5, ACL e atributos iguais, 1 assinatura por nome), `client_encoding=UTF8`, `transaction_timeout` 30 s, `psql -v ON_ERROR_STOP=1 -f` (nunca `\i` em txn), RAISE 5xx só ASCII. Nenhum dado muda na ida nem na volta.
`_down` em `supabase/rollback/`: `430000_down` e `420000_down` e `410000_down` devolvem o texto ANTES; `400000_down` devolve o `salvar_config_loja` ANTES e deixa a coluna inerte; `400000_down_drop` (separado) apaga CHECK e coluna. **Ordem:** `400000 → 410000 → [420000] → [430000] → SITE`. Volta LIFO: `SITE → 430000_down → 420000_down → 410000_down → 400000_down (→ _down_drop)`; todas antes do `370000_down` (com D1/D2 as funções citam `_plan_tecido_metros_variante` e o `370000_down` recusaria apagá-lo — `loss370_down`).

**md5 pinados por terceiros (o que passa a recusar / o que atualizar):**
- `salvar_config_loja` `b8a42330`: `20261224100000/120000/130000` (ida e `_down`) → com a 400000 viva os 3 inversos recusam (desfazer a nossa antes); `tests/integration/config-loja-salvar.test.ts` → aceitar o sucessor.
- `_enviar_modelo_para_cad_core` `8127c969` (D1): `20261231176000` (ida e `_down`), `tests/integration/e1-dados.ts`, `savepoints/*/kit/pins.txt` (os kits antigos não mudam; o kit deste deploy nasce com os pinos novos).
- `_estoque_aviamento_core` `439093c8` (D2): `20261103199200/199300` (ida, `_down`, `_down_drop`), `20261224200000` ("espelhado; exigido" na ida), `tests/integration/urgd-dados.ts` → sucessor. A 430000 repina os 3 cores no cabeçalho ("espelhado; exigido"), lido por `tests/integration/urg-a3-extrato.test.ts:505-527`; varredura do extrato = 0 esperado (reservado fica fora do extrato).
- Sem pino: `_insumos_padrao_aplicar`, `salvar_insumos_iniciais`.

## 8. Manual
`entrada-saida.ts:26-27` e `:57-58` (Explosão: a Qtd necessária conta a perda; o "a separar/a enviar" é o que você digita e é o que dá baixa), `criacao.ts:156` (a perda do aviamento e do insumo entra no custo E na Qtd necessária), `criacao.ts:194-195` (reserva de aviamento — só com D2), `cadastro.ts:460/490` (insumo vinculado: consumo × peças do tamanho × (1 + perda)), `entrada-saida.ts` Estoque de Aviamento "Reservado" (D2), seção da Config da Loja (campo novo; "só linhas novas"). Teste `tests/unit/manual-loss-geral.test.ts`.

## 9. Testes que provam
a. Fixture nos 2 lados (3.1). b. `explosao-aviamentos.test.ts`: soma linha a linha, par com loss misto, default do grupo sem CAD = necessária nova, valor salvo intocado. c. `explosao-insumo-tamanho.test.ts`: fator do par, vinculado a tamanho, sem par = fator 1, BOM carregando = "—". d. Fichas: planejada × fator nos 3 ramos e no BOM antes da Explosão; "a enviar" gravado intocado. e. Integração 400000: ida idempotente, guarda, pós, CAS/P0409, validação (texto, −1, 100,01, 3 casas), NULL × 0, CHECK contra UPDATE cru, `_down`/LIFO. f. 410000: card criado pelo Plan. Tecido e pelo importador nasce com o padrão; `salvar_insumos_iniciais` ausente = padrão, 0 = 0; loja sem padrão = 0 (igual a hoje). g. **Linhas existentes não mudam:** foto de `(loss, count)` das 4 tabelas antes/depois de gravar o padrão. h. Cópias: Replicar e Duplicar com padrão 7 e origem 5 → destino 5. i. Cliente: cada ponto do 4.3 nasce com o padrão; carga não reescreve 0; CAD nasce 0. j. D1: `montarCadPayload` (planejada base, "a separar" com loss) e `_enviar…` (CAD novo). k. D2: reservado = Σ da conta com loss; `recebido/baixa/fisico` idênticos ao ANTES; extrato reconcilia; números do §6.

## 10. Riscos e fora do escopo
- **Riscos:** cascata de pinos (§7); ADD COLUMN em `tenant_config` (a tabela que todo portão lê — horário calmo, tentativa curta); a ficha passa a depender da leitura do BOM (falha = aviso e "Tentar de novo", não número errado); card ainda não enviado é re-semeado com loss no próximo Salvar do Sheet (D1-A — comportamento de re-semear já existe); com D2 o Previsto de aviamento cai 16,3 mil un de uma vez (mais itens negativos na tela); par repetido com loss diferente usa fator médio do par (total exato, linha aproximada); unidade fracionada (172,54) — sem arredondar para cima, como o tecido.
- **Fora:** baixa e extrato; coluna de loss no CAD; semente do comprado (3 `_receber…`); peça teste (D3); validação de 0..100 nas linhas do BOM no servidor (segue como no A2); `_aplicar_sim_no_modelo_core`; atualizar em massa linhas antigas com 0 (o dono disse que ficam).

## 11. Consultas (cópia 54422, só leitura)
a. Loss por tabela: `select loss_percent, count(*) from modelo_aviamentos group by 1` (idem `modelo_etiquetas`, `modelo_tecidos`, `plan_tecido_materiais`).
b. Explosão aviamento: `cad` não cortado de modelo `interno` ⨝ `modelo_aviamentos` ⨝ `Σ cad_grades.grade_total_planejada` → `Σ consumo × gt` e `× (1 + loss/100)`.
c. Explosão insumo: `cad_etiquetas.quantidade_planejada × fator do par` (fator = `Σ consumo × (1 + loss/100) / Σ consumo` por `(modelo, etiqueta, cor)`).
d. Reserva: réplica das CTEs `mod_grade`/`aprovado_nao_cad`/`reserva_modelo` do core; conferida com `select sum(reservado) from _estoque_aviamento_core(tenant)` = 338.801,03.
e. Quem chama/copia o core: `select proname from pg_proc where prosrc ~* '_estoque_aviamento_core'` → `_dashboard_estoque_core`, `_estoque_extrato_aviamento_core`, `_peca_teste_mini_baixar`, `_peca_teste_mini_estoque_core`, `baixar_os`, `estoque_aviamento`; nenhuma contém `reserva_modelo`.
f. Pinos: `grep -rl <md5> supabase tests savepoints`.
