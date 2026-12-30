# Sheet do Planejamento e Desenvolvimento

> Leia ao mexer em: `PlanejamentoDetail`, quadro do Desenvolvimento, seções do card, versão, título, preço anterior, fotos/PDF, lupa e histórico.

- **criacao**: **plan-tecido** (Plan. Tecido — planejamento de TECIDO por coleção, acima de Plan. Produto;
  ver [[project_plan_tecido]] e docs/mapeamento §2C (no ar — a antiga branch `feature/plan-tecido-a1` já foi publicada, 49º/50º);
  ganhou o dialog **"Distribuir por loja"** por produto, set/2026 — ver `otb-plan-tecido.md`
  e docs/mapeamento §17.5),
  **produto-acabado** (Produto Acabado/Revenda — planejador por coleção→subcoleção, canvas de
  cards com espelho `modelos.origem='revenda'`; página `criacao_produto_acabado`, exige
  módulos `produto_acabado` E `otb`; ver docs/mapeamento §2D e invariante 13; no ar),
  planejamento, desenvolvimento (kanban dinâmico, ficha técnica, observações). **R7 (05/out): o card do kanban do
  Desenvolvimento abre o `PlanejamentoDetail` (`SHEET_DEV_SOMENTE_LEITURA = false`); o `ModeloDetailPanel` só leitura descrito abaixo
  fica oculto (não apagado) até a faxina.**
  No card (`ModeloDetailPanel`), a seção **"2. Ajustes na Prova"** é um FIO DE COMENTÁRIOS
  (tabela `modelo_prova_comentarios`, RPCs `prova_comentar`/`prova_resolver`/`prova_excluir`;
  fio de 2 níveis via `parent_id`, abas Abertos/Resolvidos, excluir só-autor, badge nº abertos).
  A coluna `modelos.ajustes_prova` virou LEGADA (dropar depois). Ver [[project_ajustes_prova_comentarios]].
  O card tem **"Importar dados"** (cabeçalho, só com card editável): copia de outro modelo por áreas/itens
  (obs técnicas manual, obs bloco, tecidos/forros/entretelas granular, aviamentos, insumos, grade, custos
  adicionais). É **staging** — preenche o rascunho (realce amarelo que some ao editar; só o Salvar grava via
  `salvar_modelo_bom`), com AlertDialog de sobrescrita. Regras: **sem OC-links**, **Grade só com Variantes do
  Tecido**, anexos/identidade/Ajustes fora. Exceção: **obs bloco grava na hora** (substitui, idempotente) por o
  `ModeloObservacoes` ser auto-save. `src/components/desenvolvimento/importar/` (`construirCopia` pura + testes).

## Sheet unificado do Planejamento (F3, set/2026)

O Sheet do Planejamento de Produto (`src/components/planejamento/PlanejamentoDetail.tsx`, seções
em `src/components/planejamento/planejamento-detail/` + `ficha/`) passou a editar TUDO do
Desenvolvimento: equipe/cronograma, Ajustes na Prova, BOM (tecidos/aviamentos/insumos/grade),
**CAD** (seção nova, reusa `CadTecidosSection` do Dev sem modificar), **Enviar à Explosão**
(`enviar_modelo_para_cad`), **Ficha Técnica** (imprime `PrintFicha` do Dev), **Importar dados**
(staging no rascunho/BOM/CAD — só o Salvar grava; Observações do bloco grava na hora), menu **⋯**
(Duplicar/Importar/Ficha Técnica/Cancelar Ordem) e as seções de revenda/importado. "Ver no
Desenvolvimento" **SAIU** (abria um 2º editor do mesmo BOM por cima do card — o Sheet já tem as
seções do Dev). **O Sheet do Dev (`src/components/desenvolvimento/`, `ModeloDetailPanel.tsx`) fica
INTACTO até a F5** (decisão 8 travada da campanha) — gate reproduzível: `git diff --name-only
savepoint-pre-unificacao-2026-09-22 -- src/components/desenvolvimento/
src/components/producao/cad/CadTecidosSection.tsx` dava vazio até a F5 (a F5a mexeu no Dev só para
o modo leitura — ver abaixo). Com **2 editores do mesmo BOM**
agora possíveis (Sheet do Planejamento e Sheet do Dev, cada um aberto por uma pessoa), a proteção
é a de sempre: `modelos.rev` otimista (P0409 se o outro salvou primeiro) + **conflito de SEÇÃO**
(ex.: `secao:bom` — "manter meu" fecha o aviso, "usar o novo" descarta e recarrega do servidor).
⚠️ **Regra operacional (não é travada pelo código): não editar o mesmo card nas duas telas ao
mesmo tempo** — o canal Realtime do Sheet do Planejamento escuta UPDATE em `modelos`, mas as
edições da Explosão/CAD feitas ali só bumpam o `rev` do `cad` (`trg_colab_rev_cad`), que o Sheet
do Dev aberto em paralelo não escuta; o Dev não recarrega o CAD sozinho. A etapa do kanban
("Mover para…") fica **FORA do Salvar** — muda na hora, direto pela RPC do kanban. Campo novo
`modelos.descricao_produto` (seção 1, migration `20260930180000`) editável nos dois Sheets.

**Sheet do Dev SÓ LEITURA + trava por seção (P-53 → F5a P-104/P-110/P-113, set/2026):**
**R7 (05/out, P-48 A de volta): HOJE `const SHEET_DEV_SOMENTE_LEITURA = false` em `criacao.desenvolvimento.tsx` — o card do kanban do
Desenvolvimento abre o MESMO `PlanejamentoDetail` do Planejamento (único editor do card; montado SÓ com `openId`, senão abriria o Dialog de
"Novo"), com `contexto="desenvolvimento"` (`planejamento-detail/contexto.ts`): o contexto SÓ troca o rótulo do breadcrumb para
"Desenvolvimento" (`rotuloTelaBreadcrumb`; antes saía "Planejamento de Produto" — fix L-1, `452d876d`); `abertoPorCima` e o resto agem
como "planejamento". Fechar/salvar invalida o quadro (`invalidarQuadro`). A trava por seção pelas 2 permissões ("nem ganha nem perde")
vale. O ramo `ModeloDetailPanel somenteLeitura` segue no código ATRÁS da chave, OCULTO (NÃO apagado — faxina depois): o texto abaixo
descreve esse Sheet antigo e só volta a valer se a chave for religada para `true` (teste `tests/unit/dev-sheet-oculto.test.ts` fixa a
chave `false` + os 2 ramos).**
o Sheet antigo do Dev (`ModeloDetailPanel`) VOLTOU a abrir ao clicar no card do kanban do
Desenvolvimento, mas SÓ PARA LEITURA: `criacao.desenvolvimento.tsx` passa
`somenteLeitura` (`const SHEET_DEV_SOMENTE_LEITURA = true`; substitui o antigo
`SHEET_DEV_ATIVO=false` que o escondia). Em modo leitura TODO caminho de escrita do Sheet é
bloqueado na UI E no handler (save/BOM/CAD/MO/etiquetas/Enviar à Explosão/aprovar MO/Importar/
uploads/Ajustes na Prova/Observações) — testes `tests/unit/f5-dev-somente-leitura*.test.ts`
(inclui asserções de fonte que falham se uma guarda for apagada); a seção CAD re-carrega a cada
mudança do servidor (não há rascunho a proteger). Rodapé = SÓ **Voltar · Imprimir · Ir para P.
Produto** (`/criacao/planejamento?modelo=<id>`; some sem `canView("criacao_planejamento")`);
Imprimir = mesma Ficha Técnica, só no computador (P-36 B) e só após Enviar à Explosão (P-113 A).
O arraste/"Mover para…" do QUADRO seguem valendo (são ações do board, não do Sheet). Com
`somenteLeitura=false` o componente é byte a byte o de antes. O Sheet do Planejamento é o ÚNICO
editor de card. Com um só editor, `PlanejamentoDetail.tsx` decide
POR SEÇÃO, pelas DUAS permissões (`criacao_planejamento`/`criacao_desenvolvimento`), o que cada
usuário edita — não herda mais uma permissão só: preço de venda é seção à parte
(`criacao_planejamento:preco_venda`); campos compartilhados (coleção/subcoleção/linha/semana/mês/
ano, croqui/anexos, aviamentos/M.O., grade do comprado) seguem editáveis por QUALQUER um dos dois
papéis, espelhando o que o Dev antigo permitia; ações de ciclo (Lançar, Duplicar, Cancelar Ordem,
Enviar Ordem de Criação, Excluir) são só do Planejamento. A leitura pelas 2 permissões NÃO trava mais o `SheetContent`
inteiro (C-056/C-057, 17/dez) — ver "Somente leitura que NAVEGA" em `ui-edicao.md`.

**Status (4 opções), Lacrado, seção Modelista e Molde (dez/2026; banco `20261230110000_status_lacrado_molde`, ver invariante 14 ›
"Status/Lacrado/Molde"; desenho `docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md`):** na seção 1 (L1 =
Status · Lacrado · Estilista · Origem) o **Status** tem 4 opções — Em planejamento · Em desenvolvimento · Aprovado · Reprovado — e o valor
gravado `planejado` NÃO mudou, só o NOME na tela ("Em desenvolvimento"); `aprovado` é escolhido à mão, libera o "Enviar Ordem de Criação"
(`statusLiberaOrdem`) e o Enviar NÃO o rebaixa (`statusAoEnviarOrdem`). **Fonte única `src/lib/status-planejamento.ts` ⇄ os 2 `CASE` do SQL**
(`_exportar_produtos_core` e `_relatorio_dim_sql`; anti-drift em `tests/integration/status-lacrado-molde.test.ts`) — mexer na lista = os dois
lados + o Manual. **Lacrado** (`modelos.lacrado`, Sim/Não, nasce Não, Duplicar nasce Não) mora na MESMA trava do Status (`planBloqueado`:
só quem edita o Planejamento) e não trava nada nem vira requisito do kanban — ATÉ o 63º: desde o 64º o Select vira o botão Fechar/Reabrir com a permissão própria `criacao_planejamento:fechar_lacrado` e o card fechado TRAVA a grade planejada (ver "Deploy 64º" › (b)). A seção **Modelista** (`ModelistaSecao`, id `modelista`, entre
Desenvolvimento e Códigos) edita as linhas `tipo = 'modelista'` da MESMA `draft.colaboradores` da Equipe — nada migra: a Equipe passa a
mostrar os outros tipos e o Select de tipo dela não oferece "modelista" (`ehLinhaModelista`/`pilotosCompletos`, `src/lib/equipe/colaboradores.ts`);
o produto de revenda segue a chave `equipe` do Fluxo de Revenda. **Molde** (`modelos.molde`, texto livre aparado, vazio = NULL) mora na seção
Modelista, na trava do Dev (`devBloqueado`, a mesma da Equipe); Duplicar copia, Replicar nasce vazio. **Filtros** Status/Lacrado/Molde na lista
do Planejamento e no quadro do Desenvolvimento (lá o filtro se chama "Status (Planejamento)", porque o "Status" daquela tela é a coluna do
kanban) pela regra única `src/lib/filtros-status-lacrado-molde.ts` (`passaStatusLacradoMolde`: status pelo valor EFETIVO — NULL = Em
planejamento —, Molde pelo texto aparado, lista vazia = não filtra); o filtro "Modelista" do Desenvolvimento segue lendo a coluna LEGADA
`modelos.modelista_id` (que a equipe dinâmica já não atualiza) — fora desta frente. O select de `modelos-planejamento` ganhou `lacrado, molde`
logo depois de `status_planejamento` (a sequência `subcategoria2_id, status_planejamento, fotos_modelo` segue proibida pelo `produto-grade-toggle`).
**Banco ANTES do site** (site novo + banco velho: o Salvar do Sheet recusa `header_campo_invalido: lacrado,molde` e as 2 telas quebram no select).

**Medidas do CQ do PCP no fim da seção 1 (pós-F, só tela, sem migration; desenho `docs/superpowers/specs/2026-12-30-cq-medidas-no-sheet-design.md`):** `CqMedidasBloco` (`planejamento-detail/`, entra pelo slot `cqMedidas` de `InfoGeraisSecao`, depois e FORA do fieldset do Peso/Comprimento/Largura/Altura) mostra SÓ PARA LER a tabela que o CQ do PCP gravou (`producao_cq_pcp`; leitura própria `useSheetCqMedidas`, queryKey `["sheet-cq-pcp-medidas", modeloId]`, também no mapa de Realtime), com a marca "Pendente" ou "Confirmado por (nome) em (data, fuso da loja)" (`estadoDoCq`: o `status` manda, registro reaberto mostra "Pendente"). Só aparece com card SALVO, no Sheet aberto pela página do Planejamento (`mostraMedidasCq(contexto)` em `contexto.ts`: não no Desenvolvimento, na Integração, no Produto Acabado nem no PCP › Etapas) e com pelo menos 1 medida; quem não pode ver o CQ do PCP recebe lista vazia do banco = nada, sem erro; falha de leitura mostra "Não consegui carregar as medidas do CQ." + "Tentar de novo" (nunca "sem bloco"). Colunas = os tamanhos que têm medida, na ordem da grade da loja (o que a loja tirou vai ao fim); linha sem medida fica com "—". Regras em `src/lib/sheet-cq-medidas.ts`; testes `tests/unit/sheet-cq-medidas.test.ts`. Quem mexeu nas medidas está no Histórico do produto (Seção "CQ do PCP").

**Reorganização do Sheet F3.6 (set/2026, migration `20261005100000`, deploy 26/set):** a seção 1
"Informações Gerais do Produto" (`InfoGeraisSecao.tsx`) ganhou layout novo — L2 Nome do Modelo
(50%) | Versão (25%) | **NCM do Produto** (25%, `modelos.ncm`, sem tabela/sugestão; desde o 59º só 8 números — ver `cadastro-e-importar.md`) ·
L4 **Título para a página** (`modelos.titulo_pagina`; `NULL` = automático — **v1/órfã**: Nome em "Iniciais
Maiúsculas" + `" | "` + `tenants.nome`, `_titulo_pagina_calculado`/`src/lib/titulo-pagina.ts`; **v2+**: o título EFETIVO da
versão anterior, de forma RECURSIVA, selo "herdado da vN" — P-155 B; digitar igual ao automático (o HERDADO na v2+) mantém
`NULL`) · L6 **Peso (kg)/
Comprimento/Largura/Altura (cm)** (`modelos.peso_kg`/`comprimento_cm`/`largura_cm`/`altura_cm`,
nullable, `MoneyInput` com casas fixas). **Preço anterior** (`modelos.preco_anterior`) entra na
seção Preço. **Keywords (SEO) por produto (nov-dez/2026, frente "keywords por produto";
migrations `20261217100000` escrita + `20261217110000` leitura; plano `docs/superpowers/plans/2026-11-26-keywords-por-produto.md`):**
o PADRÃO da loja segue em `tenant_config.keywords` (Config da Loja e diálogo "Keywords da loja" da Integração); cada produto pode ter as
PRÓPRIAS em `modelos.keywords` — **NULL/'' = herda AO VIVO** (nada é copiado para o card; mudar o padrão muda só quem herda). O efetivo
`coalesce(nullif(btrim(m.keywords),''), nullif(btrim(tc.keywords),''))` é calculado NO SERVIDOR (retrato da Integração, produto E sublinhas,
+ `_exportar_produtos_core`, que também devolve a chave reservada `_keywords_proprio` = o próprio aparado/null; testar herdado SEMPRE com
`nullif(btrim(...),'')`, nunca `IS NULL` — `salvar_card_planejamento` grava '' sem normalizar). Campo compartilhado no Sheet (`KeywordsCampo`
+ `useKeywordsLoja`; seção 1, depois do Título; Planejamento OU Dev edita; **travado até o padrão da loja carregar**, senão digitar "igual ao
padrão" gravaria o padrão como próprio); ↺ volta a herdar. A trava da Integração cobre `keywords` (`ColunaTravavel`: travável por campo
marcado, mas NÃO editável por produto na aba Integração; `42501 integracao_travado: keywords`; o Salvar omite a coluna e usa o valor do
servidor na base do merge). A Visão Geral (Exportar dados) edita o próprio (`exportar_salvar_produtos`, `''` volta a herdar). Duplicar copia
as keywords; Replicar (Plan. Tecido) nasce herdando. Banco ANTES do site. **Volta LIFO:** `20261217110000_down` → `20261217100000_down`
(a COLUNA e o dado FICAM) → `_down_drop` (opcional, só com `app.confirmo_apagar_keywords_produto='sim'`); esses `_down` rodam ANTES dos da R8
(`20261103191000/190000`) e do `20261216170000_down` (shooting por cor). Testes: `tests/integration/keywords-produto.test.ts` (inclui o ponta a
ponta), `tests/unit/{keywords-produto,planejamento-keywords-secao,integracao-trava-tela}`. Os 4 campos de medida + NCM + `tamanho_tipo`
são replicados pelo "Replicar card(s)" do Plan. Tecido; **Título e Preço anterior NÃO** (release 6, P-150 A/P-155 B): a
nova versão nasce com os dois `NULL` (automáticos).
**Preço anterior e Título por versão (release 6, P-146..P-159, migrations `20261018100000` + `20261018110000`):** o
Preço anterior automático (`NULL`) = o `preco_venda` DIGITADO da **versão anterior** (P-146 A; só varejo, P-148 A);
anterior = a maior `versao` MENOR na família `coalesce(modelo_base_id, id)` da mesma loja (P-149 A; empate: `created_at` mais
novo, depois `id`). **Anterior sem `preco_venda` > 0 → campo VAZIO, selo "aguardando preço da vN"** (P-158; NÃO usa o
sugerido nem o próprio preço) e conta como falta na Integração (P-159 A); v1 e órfãs (raiz excluída → `SET NULL`) usam o
PRÓPRIO preço digitado (P-147 A/M4; sem ele, vazio "aguardando preço de venda" — o Sheet não mostra mais o sugerido aqui).
Valor digitado fixa; ↺ volta ao automático; v2+ automáticas seguem a regra nova na hora, digitados ficam (P-151 A).
Fonte única SQL: helpers `_modelo_versao_anterior`/`_modelo_automaticos` + RPC `modelos_versao_anterior`; espelho TS
`src/lib/versao-anterior.ts` (+ `useVersaoAnterior`, fixture anti-drift); retrato de integráveis (`_integracao_retrato_core`,
`'v',2` mantido) e `_replicar_cards_plan_tecido_core` trocados por REPLACE exato guardado por md5. **Congelar ao excluir**
(P-154 A): apagar um modelo grava o valor automático CONGELADO (preço e título) nas versões que dependiam dele e mudariam —
BEFORE DELETE só anota na fila `modelo_versao_congelar_fila`; CONSTRAINT TRIGGER adiado aplica no COMMIT (pula linhas que
sumiram, ex. v1+v2 apagadas juntas); NÃO congela Integrável/Integrado (retrato já guarda; trava #14); **falha fechada**;
sobe o `rev` e audita em nome de quem excluiu. Não há backfill. **Aviso de versões (P-152)** no Replicar/Duplicar:
`VersoesExistentesAviso.tsx` + `src/lib/versoes-familia*.ts` lista a família (1 checkbox por lote, agrupada por família;
Duplicar sem diálogo se não há outras versões; erro na consulta = falha fechada, sem replicar). **O corpo do Duplicar mora em `src/lib/duplicar-card.ts`** (`duplicarCard`, o `mutationFn` do Sheet só o chama e mantém `onSuccess`/`onError`;
`duplicarCardPorId` lê o card pelo id): o Mural (card branco) usa a MESMA lib com `destino` (coleção/subcoleção/semana/lançamento da vaga, gravados como vierem; `modelo_base_id` = raiz da família).
`destino.mes_id`/`destino.ano_id` (opcionais) trocam o mês/ano do card base quando a chave vem (o Mural manda os da coleção de destino, como Criar card/Replicar); sem elas, ficam os do base. No Mural, o Duplicar da vaga de Repetição exige Editar do Mural E Editar do Planejamento (gatilho de `modelos`; 992000, NO AR no 69º: `modulos-e-papeis.md` › "Mural: permissão PRÓPRIA"); quem só tem o Desenvolvimento não duplica.
A leitura do BOM da origem (`buscarModeloParaCopia`, também usada pelo Importar) confere o `.error` das 6 consultas e LANÇA: falha de leitura = erro ANTES do INSERT (nenhum card nasce), nunca ficha vazia com "Card duplicado".
Falha do BOM depois do INSERT sobe com `etapaFalha = "tecidos"` e `cardCriadoId`; testes: `tests/unit/duplicar-card.test.ts`, `tests/unit/buscar-modelo-para-copia-erro.test.ts`. Integração › Produtos:
"vN já integrada" (invariante 14). Volta LIFO: os inversos de `20261018110000` e `20261018100000` rodam ANTES dos de
`20261014100000`/`20261013100000` (o retrato/replicar de antes é exigido pelas guardas md5); valores congelados por exclusões
depois do deploy ficam gravados. Plano e revisões:
`.claude/worktrees/preco-anterior/.superpowers/sdd/2026-09-30-preco-anterior/`. Detalhe de fórmulas: `mapeamento-campos-
calculos.md` §17.3.

**Release 5 — 2 bugs antigos de perda de dado corrigidos (P-135 B/P-136 A, set/2026):**
(1) **Plan. Tecido Salvar não apaga mais slot órfão de bucket.** `mergeArvore`
(`src/lib/plan-tecido/engine.ts`) iterava só pelos buckets do SEED atual — uma categoria/linha/
subcoleção que saiu do mix/split/OTB, mas tinha um slot salvo com dado real (preço, proporções,
materiais…), era descartada em silêncio no próximo Salvar (a RPC faz delete-and-reinsert
completo). Fix: `mesclarSlot`/`slotOrfaoTemDados` preservam esses slots órfãos (com `id` intacto,
sem duplicar modelo vivo); um modelo que MOVEU de bucket mantém seus dados de plano, e a
categoria só segue o bucket novo (seed) quando o modelo de fato moveu — card parado no mesmo
bucket continua com a categoria editável pelo usuário. Regra geral: **"Salvar nunca apaga o que o
usuário não apagou".** Report: `.claude/worktrees/fix-plan-tecido-orfaos/.superpowers/sdd/
2026-09-29-fix-orfaos/report.md`.
(2) **Salvar em lote do Produto Acabado/Importado manda só os produtos EDITADOS**
(`produtosParaSalvar`, filtra pelo mesmo `chaveDirty` que já pintava o selo "não salvo") — antes
reenviava TODOS os produtos carregados na subcoleção a cada clique, e o UPDATE incondicional de
nome/categoria do `_salvar_produto_acabado_core` (ver invariante #13, P-136 A) anulava edições
feitas em paralelo pelo Sheet do Planejamento. A base do baseline pós-P0409/merge agora vem
SEMPRE do SERVIDOR (nunca do resultado do merge nem do rascunho local — senão um campo não
persistido por um P0409 sumia do próximo lote calado). Importado passou a reler a REF do
servidor depois do INSERT (o trigger gera a REF; o cliente mandava `ref:null` e achava que o
produto tinha mudado). O blur do preço fixo do card do Produto Acabado (Preço atacado/varejo)
também foi corrigido — lia o texto MASCARADO do input (vírgula decimal) com `Number()`, que dá
`NaN` pra qualquer valor com centavos, e ou zerava o preço fixo ou não salvava nada. Reports:
`.claude/worktrees/fix-pa-salvar-editados/.superpowers/sdd/2026-09-29-fix-pa-salvar/report.md`.

**Release 9, front (R9, achados médios):** (1) **Revenda/importado — blur do markup** manda o valor do SERVIDOR/último enviado
para o canal NÃO tocado (`markupCanalIntocado`, substitui `markupVarejoParaBlurAtacado`): nunca apaga o preço fixo do outro
canal (A2). (2) **Importado** — base do markup = (`real` ‖ `previsto`) + M.O. AO VIVO (helper `baseMarkupComMO`, M6); o
`real`/`previsto` do importado NÃO incluem a M.O. (3) **Plan. Tecido, Sobra da OC** = Σ por cor menos a demanda "Sem cor
definida" (`sobraOc`/`demandaSemCor`), o MESMO helper no Resumo e no Drawer por-OC (D-1; desde a leves L7 a visão "oc" da
gaveta, coleção inteira, também abate: `contaOcColecao` sobre o mesmo `detalheOcColecao`, linha "Sem cor definida", total =
Σ `sobraOc` = Resumo). (4) Financeiro › Serviços: totais Pago / A pagar (fin #7).

- **PDF → imagem nos imprimíveis (55º, só site):** ao subir um PDF o navegador gera a "imagem-irmã" `<path>.jpg` da 1ª página
  (`src/lib/pdf-para-imagem.ts`, pdf.js por import dinâmico, chunk separado; TOLERANTE: falha devolve `null` e nunca bloqueia o upload);
  as impressões usam a irmã. Backfill dos PDFs antigos em `/admin/manutencao-pdf` (só super admin; só mexe no Storage; `src/lib/pdf-backfill.ts`; 5 fontes em `FONTES_BACKFILL`: etiqueta, fotos do modelo, croqui, desenho técnico e referência — coluna texto OU lista).

- **Lupa, copiar e histórico (61º; `20261231120000_historico_quem_moveu`):** lupa de produto por nome/REF no Plan. Tecido, Produto Acabado
  e Produto Importado (`LupaProduto`; LOCALIZA e destaca, nunca filtra — `src/lib/plan-tecido/foco.ts`, deep-link `?focoModelo=`); nome e
  REF selecionáveis com o mouse nos cards. Histórico do Planejamento (`HistoricoProdutoSheet.tsx`): `historico_modelo` passa a mostrar QUEM
  moveu o card (o `user_nome` do "Editou Modelo" gêmeo no `audit_log`, mesma transação; retroativo) e omite o gêmeo que só repete a etapa;
  filtros (pessoa, tipo, seção, período) no CLIENTE (`src/lib/historico-filtros.ts`). Volta: `120000_down` (devolve `historico_modelo` 0962a09b).

**Hierarquia de foto (dez/2026; TELA, só site, SEM migration; desenho `docs/superpowers/specs/2026-12-17-foto-hierarquia-design.md`, plano/relatórios `.superpowers/sdd/2026-12-17-foto-hierarquia-plans/`, branch `foto/hierarquia`):**
a foto que representa o produto nas TELAS e IMPRESSÕES internas = **foto do modelo > croqui > desenho técnico > referência** (CORREÇÃO pedida pelo dono em 16/dez; havia 6 regras diferentes). **Fonte ÚNICA em TS:**
`src/lib/foto-principal.ts` (`fotoPrincipal`, `fontesDeProduto`, `fontesDaVaga`, `fotosDoModelo`, `espelhoFotoDoModelo`) + o hook `useFotoUrl` (`src/hooks/useFotoUrl.ts`). Os componentes compartilhados (`ModeloResumoFoto`, `ModeloThumb`,
`ModeloFotoHoverRow`, `ModeloResumoLinhaMobile`, `EtapaPlCard`) recebem `fonte: FonteFoto` (objeto com as 4 colunas = aplica a hierarquia; string = caminho já escolhido por um helper; `null` = sem foto) e resolvem tudo por dentro — **tela nova NÃO monta a
ordem à mão**; todo SELECT que alimenta uma foto pede as 4 colunas (`fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia`; a sequência `subcategoria2_id, status_planejamento, fotos_modelo` segue proibida pelo `produto-grade-toggle`). Vazio, só espaços, nulo
ou tipo torto pulam; nas listas vale a 1ª foto NÃO vazia. **Exceções (desenho §3.6, fechadas):** (i) foto por COR (Armário, `FotoPorCorSecao`) = a da cor; sem ela, a capa pela hierarquia (a miniatura da Foto por cor assina por `useFotoUrl`, T5-M2); (ii) Produto Acabado/Importado =
`foto_url` do PRÓPRIO produto > hierarquia do card espelho (`fontesDeProduto`; `foto_url` legada no bucket antigo `produto-acabado/`/`produto-importado/` conta como ausente), igual em card, picker e OC — a OC de PA passou a preferir a foto própria; (iii) PDF = a imagem-irmã
`<pdf>.jpg` (`useFotoUrl`/`ModeloPhotoPrint`), **irmã ausente = ícone/placeholder, NUNCA cai para a próxima fonte**, sem `<iframe>`; (iv) a OC de Produto Importado e o picker assinam no bucket `modelos` (antes `oc-tecido`, errado: o card sobe em `modelos`); (v) **Integração/API/Gerar JSON/Exportar =
SÓ `fotos_modelo`** (decisão A do dono, 17/dez; é a foto da loja virtual; a tela do Exportar nem oferece coluna de foto). Não é exceção, é regra da impressão (§3.3): a Ficha Técnica imprime TODAS as `fotos_modelo` quando há, senão UMA pela hierarquia. **Decisão A = sem migration:** as 4 funções SQL
seguem como estão (`_plan_tecido_arvore_core.thumb_path` vira só fallback — o TS usa o thumb do seed vivo; `_plan_tecido_modelos_da_oc_core`, `armario_variantes_disponiveis` e `_peca_teste_quadro_core.fotos_fontes` não mudam). **Residual aceito (0 miniaturas mudam hoje):** o
diálogo "OC vinculada" do Plan. Tecido e a foto de reserva por cor do painel "Variantes disponíveis" do Armário seguem modelo > desenho > croqui (SQL); o Markup avançado usa `fotoPrincipal` SEM a referência (a RPC `_markup_matriz_core` não devolve `fotos_referencia`);
`fotos_fontes` da peça-teste não tem leitor. Se o dono trocar para a opção B: migration de catálogo `foto_hierarquia_sql` (o nº `20261231380000` já é da `corvo_quem_pode` do 64º: usar o próximo livre) (cascata de pinos de md5 + kit + Passo 0) e a validação opcional do LOSS passa a `390000`. **Anti-drift:**
`tests/unit/foto-hierarquia-antidrift.test.ts` varre `src/**/*.{ts,tsx}` (LITERAIS + GRAFIAS por regex, 2 camadas) e falha se uma tela escolher foto à mão fora de `foto-principal.ts` e da LISTA BRANCA (`src/lib/integracao/`, `src/components/integracao/`, `src/lib/import/`,
`src/components/exportar/`, `src/lib/exportar/` e os escritores de anexo); `PENDENTES = []` — exceção nova = justificar por escrito no teste. **Manual:** Planejamento › Anexos (verbete "Qual foto aparece para o produto"), Plan. Tecido, Armário, Produto Acabado/Importado,
OCs de PA/PI e Integração (teste `tests/unit/manual-foto-hierarquia.test.ts`). **Mudança visível:** o card do Planejamento/Desenvolvimento, o cabeçalho do Sheet e a Foto por cor passaram de "modelo > desenho > croqui" para "modelo > croqui > desenho > referência".
**Deploy:** só SITE (nenhuma migration; nada no Passo 0, nada na ordem da ida/volta; a volta é a volta do site do kit). **Backlog (nada disto está feito):** T4-M1 (PI legado sem espelho vira placeholder na OC de PI — depende de contagem em produção); T5-M3..M5; mover os objetos legados de `produto-acabado/`/`produto-importado/` para o bucket `modelos`. T5-M1 FEITO na T6b (17/dez): o backfill cobre croqui, desenho técnico e referência, e o upload novo dessas fontes já gera a irmã.

**Data planejada acompanha o DESTINO (Task 21, Deploy do Mural; TELA, SEM migration; dono 23/dez: "a data deve mudar sozinha"):** no Sheet, trocar a Coleção, a Subcoleção OU o Lançamento (os 3 Selects de `ColecaoCampos` com OTB, nunca o texto livre → `criarAoTrocarDestino` em `planejamento-detail/dataAoTrocarDestino.ts`; só a troca, nunca efeito sobre o rascunho; vale também no Dialog "Novo Modelo") refaz a `data_lancamento` do RASCUNHO pela data do destino INTEIRO (coleção + subcoleção + lançamento; nada grava antes do Salvar) — a ordem das trocas não importa (A/2 → B vira B/2). No "Definir em massa" (`BulkEditDialog`, quando o diálogo troca Coleção, Subcoleção e/ou Lançamento e sem "Aplicar data de lançamento (planejada)"; 1 UPDATE por data, `gravarPlano`) a data de cada card segue o destino FINAL dele (o do diálogo ou, no que ele não troca, o do card), igual ao Sheet; card que já está nesse destino ou sem lançamento no destino não tem a data mexida. A regra é a MESMA da aprovação do Mural (`src/lib/data-do-lancamento.ts` = espelho de `_mural_data_lancamento` + `coalesce`): sem data no destino = fica a que tinha + aviso; sem lançamento no card = a data não se mexe; a digitada à mão depois vale; no Definir em massa card que já está no MESMO destino, coleção só em texto ou data travada por `planBloqueado` = não muda. A LEGENDA do bloco do Mural (`organizar.ts` `dataDoLancamento`) usa o MESMO helper (`colecaoDoMural`; a leitura do Orçamento não leva `datas_semanas`). Paridade com o SQL: `tests/integration/data-do-lancamento-paridade.test.ts` (helper e legenda × função do banco) e `tests/unit/mural-data-legenda-paridade.test.ts`; mexeu em `_mural_data_lancamento` ou no `coalesce` da decisão: mexa no helper junto. FORA do pedido (a data NÃO acompanha ainda): grade/Excel de Produtos (`produto-grade/salvar.ts`), Importar de cards (`modelo.descriptor.ts`) e o painel antigo do Dev (`ModeloInfoSection`, oculto desde a R7); telas de Produto Acabado/Importado: a conferir.

**Preço do card COMPRADO no Salvar do Sheet (Deploy E, Task 9B, turno 2; TELA; a função é a `20261231998900`):** o card comprado EXISTENTE com preço a gravar chama `salvar_card_comprado_com_preco` NO LUGAR de `salvar_card_planejamento` (`ficha/persistir-bom.ts` `salvarCardPlanejamento({ preco })`: os 11 argumentos do núcleo + `_preco`), preço e card na MESMA transação — o preço fica gravado ANTES de o banco julgar os obrigatórios (o preço pode ser um deles) e uma recusa do núcleo (outro obrigatório vazio, P0409 de verdade) desfaz o preço junto. O montador é `montarPrecoComprado` (`usePlanejamentoSave.ts`; PURO e síncrono, roda no ponto que congelou `d`/`revCongelado`, antes da prévia): só o que MUDOU vs a base congelada, canal não fechado nem travado pela Integração, com a chave de preço (varejo e atacado, cada um pela sua); `tocar_*: true` leva SEMPRE o valor junto (`null` explícito ao esvaziar — sem a chave o banco esvazia por engano); importado só leva preço fixo (nunca markup), revenda leva markups (os 2 canais) e fixo no mesmo objeto. Sem preço a gravar = o núcleo, como antes. A prévia dos obrigatórios conta o canal que vai no `_preco` como cumprido (`precoNoSalvar`), SEM virar mudança de dado; se o `_preco` ESVAZIA um canal (`tocar_*` com o valor `null`), a prévia não decide (`precoEsvaziaCanal`, `src/lib/obrigatorios/preco-esvazia.ts`) e o banco julga (revisão final N6). O importado relê `preco_venda`/`preco_atacado` depois (o recompute pode devolver outro valor). O card NOVO (`!isEdit`) segue pelo passo separado das RPCs de preço (`gravarPrecoSeparado`, depois do INSERT e da auto-criação do Produto): ali não há núcleo nem a função nova. Retry do P0409: reentra e manda tudo de novo, numa chamada só (nada gravou antes). A falha da chamada única leva `etapaFalha: "nucleo"`; textos em `erro-mensagem.ts` (`mensagemPrecoComprado`; "Produto não encontrado" só pela via do preço = "Troque a loja ativa…", super admin com outra loja ativa). Testes: `tests/unit/preco-comprado-no-nucleo-hook.test.ts`, `erro-mensagem-preco-comprado.test.ts`; banco: `tests/integration/obrig-preco-comprado*.test.ts`.

## Campos obrigatórios no Sheet, no card comprado e em "Editar/Definir em massa" (Deploy E, no ar desde o 70º (28/dez); regras em `campos-obrigatorios.md`)

- **Salvar do Sheet** (`salvar_card_planejamento`, núcleo atômico): julga o estado DEPOIS da gravação contra a posição de ANTES; faltando obrigatório, recusa a gravação inteira com `obrigatorios_faltando`, e só passa quem só mexe em campo obrigatório (D8/R3). Com exigido vazio, o Sheet manda SÓ as chaves de cabeçalho que mudaram em relação ao carregado (um valor regravado já normalizado não vira "outra mudança"). A tela calcula o que falta antes de enviar e mostra o aviso no lugar do Salvar, com a lista; a prévia nunca recusa o que o banco aceitaria. O corvo mostra "Preencher: <campo>" (`corvo.md`). Criar card, Duplicar e o passo de criação passam pelas portas de criação (`salvar_card_planejamento_inicial` etc.).
- **Card comprado:** o Salvar grava preço + card numa transação (`salvar_card_comprado_com_preco`); card importado/revenda ainda sem cadastro do produto volta ao jeito antigo (núcleo sem preço, preço depois); a revenda manda só o canal que mudou. Sem cadastro do produto, a tela refaz sozinha no mesmo Salvar (núcleo sem `_preco`, auto-criação do produto com a categoria preenchida, preço pelo passo separado). Com o Preço obrigatório na etapa, o núcleo do caminho de volta julga com o preço ainda vazio (a prévia NÃO é refeita: `tests/unit/preco-comprado-no-nucleo-hook.test.ts`, "decisão: NÃO refaz a prévia"): Salvar que mexe em outra coisa junto volta com "Para salvar, preencha: Preço" e nada é salvo (é o que o Manual diz). **Saída do caso Preço obrigatório + card sem cadastro do produto (correção 2 do Deploy E):** `cadastro-antes-do-preco.ts` (`decidirCadastroAntesDoSalvar`, pura) + o passo logo antes da prévia em `usePlanejamentoSave.ts`: com o Preço exigido e ainda vazio no card salvo, o card comprado sem cadastro, grupo e Categoria no RASCUNHO e sem grade gravada no mesmo Salvar, o Salvar CRIA O CADASTRO ANTES (`criar_produto_no_card`, leitura de conferência que lança) e segue com o `rev` RELIDO depois da criação, só se a REF do card for a do produto criado E o `rev` for exatamente o esperado (+1 se o card não tinha REF, +0 se tinha: `conferirCardDepoisDeCriarCadastro`; qualquer outra coisa = P0409, e no Salvar seguinte o card já tem cadastro e sai pelo caminho normal); o Importado grava Categoria + preço no mesmo Salvar. No Produto Acabado os campos de preço só existem com o cadastro: o 1º Salvar cria o cadastro, o Sheet fica aberto e a recusa traz "O cadastro … foi criado. Agora digite o Preço e salve de novo."; sem Categoria a recusa traz `TEXTO_ESCOLHA_CATEGORIA_PARA_PRECO`. Criação que falha para o Salvar (etapa `cadastro`); leitura de conferência que falha também (etapa `cadastro-leitura`, texto "não foi possível conferir"); a dica sem a permissão de Preço não manda digitar o Preço. Rodada 2: Importado com Preço DIGITADO e sem como criar o cadastro PARA antes do servidor (`RecusaEsperadaError`: "Nada foi salvo. …"), em vez do "o card foi salvo, mas o preço NÃO" que vinha do caminho de volta; Categoria ESCOLHIDA sem Grupo (`motivo: sem_grupo`) pede para ligá-la a um Grupo (a criação continua exigindo Grupo e Categoria). Prova: `tests/integration/obrig-comprado-sem-cadastro-sem-categoria.test.ts` ("nova_ordem_da_tela") + `tests/unit/cadastro-antes-do-preco.test.ts`. A tradução de `card_sem_produto_comprado` (`erro-mensagem.ts`) só aparece se a recusa escapar do caminho de volta (hoje não escapa: só o Sheet chama a função). Coleção, Subcoleção e Lançamento do comprado só se preenchem por este Sheet.
- **Editar em massa / Definir em massa** (`BulkEditDialog`): UMA RPC, `editar_cards_em_massa` (tudo ou nada, até 300 cards por vez); a prévia (`previa-massa.ts`, `ler-massa.ts`) mostra quais cards e campos bloqueiam e nada é gravado. Card Lacrado: a grade fica intacta.

## Excluir card com produto em pedido de compra (Deploy E, parte (b) segurança, no ar desde o 70º (28/dez); banco: `lacrado.md`)

- **Frase (dono, 27/dez):** "Este card tem produto em pedido de compra (OC nº <n>). Para excluir o card, tire antes o produto da OC." (`textoCardComOc`, `src/lib/lacrado-excluir.ts`; sem número, a mesma frase sem o parêntese). Vale OC encomendada e recebida. Aparece no "i" (`InfoHover`) do Excluir desabilitado do Sheet, na lista, no Excluir em lote e no "Limpar slot" do Plan. Tecido (`ModelCard`); a recusa `card_com_oc` do banco volta pela mesma frase (`mensagemErro` lê o DETAIL).
- **Ordem dos motivos e lote:** só leitura → Integração → Lacrado → OC. No lote (`dividirParaExcluir`/`excluirCardsEmLote`) cada card conta uma vez e lacrado + OC conta só como fechado; os textos dizem "N com produto em pedido de compra (tire antes o produto da OC)". O banco recusa o comando inteiro se um card do lote tiver OC, por isso a tela separa ANTES do DELETE.
- **Leitura `cards_com_oc`** (`useCardsComOc`, `src/hooks/`): blocos de 1.000 ids (o banco aceita 2.000, mas o PostgREST corta a resposta em 1.000 linhas SEM erro); bloco com erro, ou resposta que não é lista, LANÇA. O Excluir e o botão do lote só habilitam com a leitura em dia ("Conferindo os pedidos de compra…"); com erro: "Não foi possível conferir os pedidos de compra." e "Tentar de novo". O mesmo vale para o "Limpar slot" de um card do Plan. Tecido (T18): carregando ou com erro ele fica em cinza, com o motivo no "i" (e o "Tentar de novo" em linha própria no menu, no erro, só quando é a leitura o motivo que vale: com lacre, lançado, integrado ou OC já lida o botão não aparece); a vaga sem card não depende da leitura. A barra de ações do lote no celular quebra linha (`flex-wrap`) para caber em 360 px. O Plan. Tecido faz UMA leitura no `PlanTecidoSheet` e passa o resultado por prop ao `ModelCard` (nada de 1 consulta por card). Mutações de OC não invalidam `["cards-com-oc"]`: foco da janela, remontagem e toda recusa `card_com_oc` a renovam.
- **Manual:** Planejamento › Ações › "Excluir"; `tests/unit/manual-seguranca-b.test.ts`.

## Salvar do card de produto RECEBIDO na Expedição (Deploy F / 71º, `20261231999930`; EM CONSTRUÇÃO, NÃO está no ar; ⚠️ TROCAR NO DIA DO DEPLOY; regra completa em `cq-e-direcionamento.md`)

- **Card de produto INTERNO com o recebimento confirmado:** `salvar_card_planejamento` (e `salvar_cad_completo` e `salvar_modelo_bom`, que o Salvar do card e a Explosão chamam) RECUSAM com `P0001 exp_recebimento_confirmado:` o que mudar **material e grade planejada**, os da Explosão (CAD) E os do próprio card. A conferência é um RETRATO (md5 de tecidos e variantes, aviamentos, etiquetas e grade planejada do CAD e do card; sem id, sem Grade Real, sem separar/enviar, sem preço/custo) tirado ANTES e DEPOIS do Salvar: mudou = recusa, a transação inteira volta. **O resto do card passa** (nome, fotos, datas, texto, preço...). A tela travada manda os blocos de material (`_bom`, `_etiquetas`, `_cad`) **nulos**; o servidor só olha o retrato, então mandar o mesmo material também passa.
- **Etiquetas do card gravadas direto e a simulação da OTB também recusam** (itens 6 e 7 de `cq-e-direcionamento.md` › "Expedição confirmada trava as etapas anteriores"): a gravação direta de `modelo_etiquetas` pela tela (`ModeloDetailPanel`) cai no gatilho `trg_zz_exp_trava_modelo_etiquetas` (só para `authenticated`/`anon`; `custo_previsto` livre) e `aplicar_simulacao_modelo` chama a trava antes de gravar. O Salvar do card (RPC) segue pelo retrato, sem passar pelo gatilho.
- **A origem não troca**, em qualquer origem (revenda e importado também) enquanto o recebimento estiver confirmado: nem pelo Salvar do card (`header.origem`) nem por `UPDATE` direto (gatilho `trg_zz_exp_trava_origem`). Para trocar, desmarque a confirmação na Expedição.
- **"Devolver ao Desenvolvimento"** (`voltar_modelo_desenvolvimento`) idem, só produto interno.
- Quando você muda o que o retrato lê (coluna nova de material ou de grade planejada em `cad_*` ou `modelo_*`), mude também `_exp_explosao_retrato` na migration (o teste `exp-trava.test.ts`, caso `card_material_recusa`, cobre um material só do card e um só da Explosão). Testes: `tests/integration/exp-trava.test.ts`, `exp-trava-corrida.test.ts` (card × Confirmar nos 2 sentidos, com COMMIT).
- **Tela do card travado (Tarefa 3):** `PlanejamentoDetail` lê a trava por `useExpTrava("card", modeloId)` (origem e status do CQ do SERVIDOR; nunca a origem do rascunho). `trava` (interno confirmado) entra em `useFichaTecnica({ expedicaoTrava })` como motivo `exp_trava` (depois de `permissao`, antes de `enviado`: o "Editar" NÃO destrava) ⇒ `podeEditar` falso ⇒ BOM, insumos, CAD e a grade planejada só-leitura e **`_bom`, `_etiquetas` e `_cad` NULOS no Salvar** (R2; o Salvar leva só o cabeçalho, então salvar sem mexer em material passa). Os **Custos adicionais seguem LIVRES** (o dono travou só material, grade e origem; o banco não recusa a coluna): `useFichaTecnica` expõe `podeEditarCustosAdicionais` (= `podeEditar` SEM o motivo `exp_trava`; permissão, custo fechado, enviado e carregando continuam valendo) e `FichaSave.podeGravarCustosAdicionais` faz `aplicarColunasFicha` manter `custos_adicionais` no UPDATE (as `proporcoes` continuam fora). A Grade Programada (`GradeComparativoBloco`) fica livre. `congelada` (CQ confirmado em QUALQUER origem) desliga as opções de Origem diferentes da salva (`opcoesOrigem({ congelada })`, motivo `TEXTO_EXP_TRAVA` no "i"), com o aviso âmbar no topo de Informações Gerais (`avisoExpTrava`); as seções do material mostram a linha curta do motivo. `ModeloDetailPanel` (Desenvolvimento): seções s2/s-cad/s3/s3e/s4 e o "Importar dados" desligados; `persistModelo` RELÊ a trava no servidor (`reLerExpTrava`, sem cache) antes de gravar e NÃO chama `salvar_modelo_bom`, a escrita direta em `modelo_etiquetas` nem `salvar_cad_completo` com a trava (o cabeçalho e a M.O. seguem); **fecha na dúvida**: se a leitura falhar, o Salvar inteiro é interrompido (nada é gravado) com `TEXTO_EXP_TRAVA_NAO_CONFERIDA`, e o botão Salvar fica desligado enquanto a trava carrega (o banco NÃO recusa `modelo_etiquetas`, então esta é a única guarda dessa tabela). Essa releitura é um `await` novo: por isso a `rev` (`revCongelado`, usada no `.eq("rev", …)` do UPDATE) e a M.O. são congeladas no MESMO passo síncrono em que o rascunho é lido, antes dele, e os conflitos do colab são conferidos de novo depois (conflito novo ⇒ aborta sem gravar); sem isso um evento colab no meio da espera avançaria a `rev` e o rascunho velho apagaria a mudança alheia sem P0409; a Origem do painel já era só-leitura. O Corvo (mascote) ainda não conhece este motivo.
