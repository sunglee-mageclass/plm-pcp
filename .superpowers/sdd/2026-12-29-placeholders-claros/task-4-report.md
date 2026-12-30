# Tarefa 4 — "—" no lugar de "R$ 0,00" para valor vazio + ajustes acumulados — Relatório

Worktree `placeholders`, branch `placeholders/integra`, BASE `61965de7`. Executor: Sonnet 5.5. 29/dez/2026.

## Status

DONE_WITH_CONCERNS. Tudo do escopo feito, testado (suíte `tests/unit` inteira verde: 897 arquivos, 18.191 testes) e commitado. As preocupações (no fim) são decisões ou limites que o coordenador precisa ver; nenhuma bloqueia a prévia.

Commits: 19 de código/teste, de `b628c993` (1º) a `e291b936` (último de código), mais o commit do relatório (último de todos).

## O que a T4 entrega (e o que NÃO muda)

- **`brlOuTraco(n)`** em `src/lib/format.ts`: `null`, `undefined`, `""` (e só espaços) e `NaN` → "—"; qualquer número, inclusive 0 e -0 → `brl(n)`. `brl`, `fmtNum`, `fmtOuVazio` e os `fmtMoney` não mudaram (o teste fixa os três).
- **3 mudanças visíveis/de código em `src/`** (o resto da varredura foi classificação, não edição):
  1. `produto-acabado/ProdutoCard.tsx:1060` — pílula "Varejo … · Atacado …": `brlOuTraco(pillVarejo)` / `brlOuTraco(pillAtacado)`. Preço nunca preenchido sai "—" (o caso da calça Beth); zero gravado e `custo/pç` (calculado) seguem "R$ 0,00". Cadeia conferida até o fim: `precoAtacado(base, null)` devolve `null` (`lib/preco-revenda.ts:20-26`) e `modeloPrecoAtacado` é hidratado como `null` (`ProdutoAcabadoSheet.tsx:194`; coluna `modelos.preco_atacado numeric(12,2)` aceita NULL), então a ponta é mesmo nula.
  2. `entrada-saida.oc-aviamento.tsx:1327` — aviamento sem preço na lista de escolha: `fmtMoney(Number(a.preco ?? 0))` → `fmtMoney(a.preco)` (o `fmtMoney` local já devolve "—" para nulo). Era o critério 2 do plano (`?? 0` só para alimentar o formatador, campo único, não é soma).
  3. `entrada-saida.oc-insumo.tsx:128` — `fmtMoney` local: só o ramo do nulo vira "—"; o ramo do número é idêntico caractere por caractere. **Sem efeito visível hoje**: os 8 chamadores (linhas 229, 244, 310, 311, 340, 502, 503, 525, já com o +1 do comentário novo) passam número (`Number(...)`, soma ou `?? 0`). Fica como defesa e como pediu o brief.
- **NÃO tocados (R7), fixados por teste:** `ResumoVenda.tsx`, `ResumoVendaDuplo.tsx`, `ColecaoSheet.tsx:908` ("—" = sem permissão), `ResumoRevendaPanel.tsx:97,107` (poder de venda e custo previsto são `reduce`, nunca nulos), todas as OCs (soma dos itens), mão de obra (D2), impressos, exportações, totais, KPIs, toasts e dicas.
- Sem exceção do poder de venda: o poder de venda calculado que dá 0 segue "R$ 0,00" pela própria regra (número), e o `ColecaoSheet:908` entra em `EXCLUSOES` do teste só porque tem `|| 0`.

## Testes novos / alterados

- `tests/unit/format.test.ts`: 4 testes de `brlOuTraco` (vazio, zero gravado, número/string, `brl`/`fmtNum`/`fmtOuVazio` inalterados). Escrito primeiro, falhou (3 falhas), depois implementado.
- `tests/unit/zero-vazio-traco.test.ts` (novo, 13 testes):
  - (a) leitor de chamadas por **parênteses balanceados** (várias linhas, `reduce` aninhado, `?? 0` de outro atributo da mesma linha não engana, declaração `function brl(` ignorada): toda chamada `brl|brlOuTraco|fmtMoney|fmtMoeda(… ?? 0 | … || 0)` de `src/` está em `EXCLUSOES` (arquivo + trecho + quantidade + motivo); **exclusão que casa menos ou mais que o declarado falha** (nenhuma sobrando). São 10 entradas / 19 chamadas. Hoje a varredura achou 1 fora da lista (`oc-aviamento:1327`), que a T4 consertou.
  - (b) a pílula usa `brlOuTraco` para Varejo e Atacado, e o `custo/pç` segue `fmtMoney(base)`; import de `brlOuTraco` no ProdutoCard.
  - (c) `ResumoVenda`, `ResumoVendaDuplo`, `ColecaoSheet`, `ResumoRevendaPanel`, `ResumoImportadoPanel` não contêm `brlOuTraco`.
  - (d) leitura multilinha das tags (fim da tag achado pulando `{…}`, onde moram os `=>`): toda tag `blankZero` tem `placeholder=` e nenhuma tem `keepEmpty` (>50 campos achados); e **todo campo numérico `value={x || ""}` tem placeholder** (família que o plano chama de "zero = vazio"), salvo 2 exceções nomeadas (arquivo + trecho + motivo, cada uma tem de casar 1 vez): `otb/ColecaoPVSheet.tsx` "Poder de venda meta" e `pcp.servicos.$modeloId.tsx` célula Cortada/Recebida (ruling c, sem placeholder novo).
- `tests/unit/produto-card-preco-cruzamentos.test.ts`: `montarCard` ganhou 3º parâmetro (`produtoOver`, opcional) e 5 testes de **render de verdade** da pílula: atacado nunca preenchido → "Atacado —" e nunca "Atacado R$"; varejo idem; preço fixo 0 gravado → "R$ 0,00" nos dois canais; `custo/pç` com custo 0 → "R$ 0,00"; sem permissão de atacado → o mesmo "—" (com ou sem preço gravado). **Provei que pegam**: revertendo a pílula para `fmtMoney`, os 2 primeiros falham.
- `placeholder-ex-components.test.ts` e `placeholder-ex-rotas.test.ts`: motivo novo `D1=A (dono): célula estreita fica "0" (só a cor nova)` em todas as exceções "aguarda D1", inclusive `MaterialBlock:574` (`D1_A_TOTAL_DA_COR`); cabeçalhos reescritos sem a legenda A/B antiga e sem "apagadas quando o D1 vier" (a decisão agora é permanente; o terceiro teste de cada arquivo, "libera exatamente o que declara", segue acusando entrada sobrando); novo teste das 3 larguras `max-md:w-24`; lista nomeada de textos livres: `placeholder="WISH360"` e `"Moda & Confecção"` SEM "ex." (e conferência de `nome.trim() || "WISH360"` e `subtitulo || DEFAULTS.subtitulo`), e `"ex. empresa@dominio.com"` COM "ex."; o teste do Manual passou a exigir a pílula, "R$ 0,00", "mão de obra" e "permissão".
- `tests/unit/placeholder-ex-scan.ts`: só `export` em `fimDaString`, `fimDoTemplate`, `fimDaChave`, `mascararComentarios` (o teste novo reaproveita o mini-léxico; comportamento do scanner idêntico).
- Rulings mecânicos: `pedido-em-lote-render.test.ts:525-526` (filtro `"ex. 30/60/90"` + comentário), `tests/e2e/forms.spec.ts:103` (`getByPlaceholder(/Linho 100% premium/)`; e2e **não rodado**: baseURL é produção), fixtures `codigo-sku-auto.test.ts:112` (`"ex. AM"`) e `card-planejamento-preco-rascunho.test.ts:62` (`"ex. 0,00"`), comentário `MaoObraEditor.tsx:140`.

## Rulings aplicados (a–h)

(a) `admin/identidade.tsx` 208/212 voltam a `"WISH360"` / `"Moda & Confecção"` (estado, R3b); "empresa@dominio.com" segue "ex.". (b) `max-md:w-24`: `OrdemSaidaPage:596` só no ramo tecido (`tipo === "tecido" ? "w-20 max-md:w-24" : "w-20"`), `OcImpCabecalho:255`, `ProdutoImportadoCard:1035`. (c) `pcp.servicos:1962` = exceção nomeada no teste (d). (d) M7: já embutido (o 3º teste dos dois arquivos de exceções falha quando uma exceção libera ≠ `quantidade`, inclusive 0; o `EXCLUSOES` novo tem a mesma trava); lista nomeada atualizada. (e)(f)(g) feitos. (h) Manual abaixo.

## Manual (`src/lib/manual/conteudo/cadastro.ts`, verbete `campo-vazio`)

O 2º parágrafo agora diz exatamente o que a T4 entrega (opção A): "—" na pílula de preço (varejo e atacado) do card de Produto Acabado e no preço do aviamento na lista de escolha da OC de Aviamento; "R$ 0,00" quando o valor gravado é zero, nas somas e totais (OC sem itens soma R$ 0,00) e nos campos que guardam 0 quando ficam em branco, como a mão de obra (o campo em branco mostra "ex. 0,00" em cinza, o resumo mostra o 0 gravado). Um 3º parágrafo: na pílula, "—" pode ser "preço ainda não preenchido" ou "sem permissão para ver". Mantidas as palavras que o teste de Atributos exige ("cinza claro", "itálico", "ex.", "—"). Nenhum outro texto do Manual citava "R$ 0,00" (grep em `lib/manual`). `outros.ts` e `criacao.ts` NÃO tocados.

## Varredura (passo 3): tabela `arquivo:linha → decisão`

Fonte: o checador de tipos do TypeScript (script de varredura, fora do repositório) listou **292 chamadas** de `brl`, `fmtMoney`, `fmtMoeda`, `fmtBRL` em 65 arquivos de `src/` (sem `lib/manual`), com o TIPO do argumento; o script não conhece `brlOuTraco`, então anexei à mão 3 linhas (as 2 da pílula e o `fmtMoney` local da OC insumo): **295 linhas de dados** no TSV. A lista inteira, com a decisão por chamada, está em `.superpowers/sdd/2026-12-29-placeholders-claros/task-4-varredura-brl.tsv` (dados, 295 linhas). **Honestidade sobre a coluna "decisão":** as linhas MUDOU e as citadas abaixo foram lidas uma a uma; as demais foram classificadas por arquivo/família depois de abrir uma amostra de cada família (o tipo do argumento é fato do compilador, a família é leitura minha).

Na varredura de ANTES das edições, só 8 chamadas tinham argumento tipado `number | null` e 7 `any`; as outras eram `number` (49 delas com coerção `Number(…)`, `?? 0` ou `|| 0`).

| arquivo:linha | decisão |
|---|---|
| `ProdutoCard.tsx:1060` (pílula varejo, atacado) | **MUDOU** → `brlOuTraco` (critério 1: fonte `number\|null`) |
| `entrada-saida.oc-aviamento.tsx:1327` | **MUDOU** → `fmtMoney(a.preco)` (critério 2) |
| `entrada-saida.oc-insumo.tsx:128` | **MUDOU** só o ramo nulo (sem efeito hoje) |
| `OcTecidoList.tsx:249,295` (`valor_real_total` nulo) | FICA: valor de OC; o `fmtMoney` de `oc-tecido/shared.ts:192` já dá "—" para nulo |
| `entrada-saida.oc-p-acabado.tsx:327,359`, `entrada-saida.oc-p-importado.tsx:300` (`valor_total_desconto`, tipado `number\|null`) | FICA: valor de OC (soma). Conferido: a coluna é `numeric(14,2) NOT NULL DEFAULT 0` (`20260807140000_produto_acabado_tabelas.sql:67`, `20260905120000_ocs_importado_tabelas.sql:42`), então o `null` do tipo TS nunca chega; e o `fmtMoney` da OC de Acabado é o reexportado de `oc-tecido/shared` (`oc-p-acabado/shared.ts:9`), que já dá "—" para nulo |
| `cadastro.aviamentos.tsx:142,750` | FICA: `fmtBRL` já dá "—" para nulo |
| `cadastro.tecidos.index.tsx:592`, `cadastro.tecidos.$artigoId.tsx:856,1388,1481` | FICA: já protegidos por `!= null` / "(sem preço)" / "Sem preço" |
| `cadastro.tecidos.$artigoId.tsx:886,1622` (histórico de preço) | FICA: valor gravado do histórico |
| `pcp.servicos.$modeloId.tsx:1762,1775` | FICA: já `l.valor != null ? … : "—"` |
| `pcp.servicos.$modeloId.tsx:1745` | FICA: dica (`title`) |
| `criacao.planejamento.tsx:1678,1738,1742` | FICA: já `preco != null ? brl : "—"` |
| `PrecoTabela.tsx:290,327,372,470,545,563`, `campos.tsx:82,111`, `TecidosBomSecao.tsx:879,926`, `RevendaSetores.tsx:113-116`, `ProdutoImportadoCard.tsx:357-360`, `MarkupProdutos.tsx:91`, `MoListaSection.tsx:57` | FICA: já protegidos por `!= null` ou `> 0 ? brl : "—"` |
| `ColecaoSheet.tsx:908` | FICA: poder de venda CALCULADO; "—" da tela = permissão |
| `shared/ResumoVenda.tsx`, `ResumoVendaDuplo.tsx` | FICA: "—" = sem permissão; teste (c) |
| `ResumoRevendaPanel.tsx:97,107` | FICA: `reduce` (soma), nunca nulo; o plano dizia "só se a fonte puder ser nula" |
| `OcVinculadaProduto.tsx:293`, `OcTecidoList.tsx:143,180`, `oc-aviamento.tsx:395,424,482,511`, `oc-insumo.tsx:310,311,340` | FICA (R7 iii): soma dos itens da OC; OC sem itens = R$ 0,00 |
| `financeiro.tsx` (todas), `dashboard.tsx`, `HomeLogado.tsx`, `otb.index.tsx`, `otb/*` | FICA: totais/rodapés, KPIs, valor calculado (R7) |
| `ComprovantePagamentoPrint.tsx`, `oc-*/doc-modelo.ts`, `lib/integracao/*`, `lib/relatorio/formatar.ts` | FICA: impresso, documento, log, exportação |
| `produto-acabado/shared.ts:672` | FICA: definição do `fmtMoney` (R7: não muda) |
| `MaoObraEditor.tsx:144`, `MaoObraCardMini.tsx:92` | FICA: D2 (mão de obra 0 = null) |
| `lib/tecido-grade/celulas.ts:127` | FICA: valor calculado (preço ÷ rendimento) |

## D2 — lugares que MUDARIAM se o dono escolher a opção B

Construí a opção A (nada muda). Com B, "R$ 0,00" viraria "—" quando o valor é 0 nestes resumos (lista conferida linha a linha em 29/dez; os números de linha são os do HEAD desta tarefa). Cada item é o lado do RESUMO de um campo "zero = vazio" (`blankZero` ou `value={x || ""}`):

**Mão de obra (Planejamento e card):**
- `planejamento/MaoObraEditor.tsx:144` valor da linha (leitura); `:200` "Total aprovado"
- `planejamento/MaoObraCardMini.tsx:92` valor da linha (leitura); `:121` "Total"
- `planejamento/MoListaSection.tsx:105`, `:110` total da mão de obra (a linha `:57` já mostra "—" para valor nulo)

**Produto Acabado (card) — "Bruto", "Total c/ desconto", "V. unit. real", "Σ insumos", "Custo total da peça":**
- `produto-acabado/ProdutoCard.tsx:1023` Bruto; `:1024` Total c/ desconto; `:1025` V. unit. real; `:1069` V. unit. real; `:1070` Σ insumos; `:1071` Custo total da peça; `:1060` custo/pç da pílula
- `oc-p-acabado/OcPaItem.tsx:301-304` (Bruto, Desconto, Total, V. unit. real do item da OC de Acabado)

**Produto Importado (card e OC):**
- `produto-importado/ProdutoImportadoCard.tsx:884` consumo · total; `:960` Valor produto; `:987` Valor transp.; `:1059` Valor bruto (BRL); `:1154` Valor final (BRL). Obs.: `fmtMoeda` (`lib/moeda.ts:38`) faz `Number(valor) || 0`; para B seria preciso mexer nele ou trocar a chamada.
- `oc-p-importado/OcImpItem.tsx:319-324` (Valor produto, Valor transp., Bruto, Desconto, Total, V. unit. real do item da OC de Importado)

**Preço no Planejamento (materiais e custos adicionais):**
- `planejamento/planejamento-detail/PrecoTabela.tsx:412`, `:423` materiais; `:533` soma de custos adicionais (a linha `:545` de mão de obra já mostra "—" em 0)

**Plan. Tecido (candidato: são somas CALCULADAS a partir de campos zero = vazio; B só mexeria se o dono quiser "—" também nas somas):**
- `plan-tecido/CustoSection.tsx:66-70` (Custo de tecido, forro, entretela, aviamento, mão de obra), `:119-123`, `:146` (Custo total)

**Cadastros de Tecido e Aviamento (PREÇO) — conferido, ENTRAM na lista B** (o plano dizia "sem resumo ao lado"; há lista e etiqueta mostrando o preço): o campo de preço é `blankZero` (`cadastro.aviamentos.tsx:1191`, `cadastro.tecidos.$artigoId.tsx:825/839`) e o salvar distingue vazio de zero (Aviamento: `preco: form.preco ? Number(form.preco) : null`, linha 995, a string "0" é verdadeira e grava 0; Tecido: `"" → null`, senão `Number`). Ou seja, nulo e 0 existem de verdade nesses dados, e o campo mostra os dois como em branco. Com A (o que construí): nulo = "—", 0 gravado = "R$ 0,00". Com B: 0 também viraria "—" nestes lugares: `cadastro.aviamentos.tsx:142` (`fmtBRL`, usado em `:750`), `cadastro.tecidos.index.tsx:592`, `cadastro.tecidos.$artigoId.tsx:856`, `:1388`, `:1481` e o histórico `:886`, `:1622`, e `entrada-saida.oc-aviamento.tsx:1327` (preço do aviamento na lista de escolha da OC; por isso o `1327` que mudei vale tanto para o critério 2 quanto para esta lista: ele só é "—" quando o preço é nulo).

**Telas só com o campo, sem resumo ao lado hoje (B não muda nada nelas):** OC de Importado (campos), Revenda (`RevendaSetores.tsx`), CAD, Serviços, Oficina, CQ, Direcionamento, OTB (PV e padrão do mix), Desenvolvimento, cadastros de Linhas e Lojas (o plano também citava Tecido e Aviamento aqui, mas eles têm resumo, acima).

Se B vier, é uma tarefa pequena: trocar `brl`/`fmtMoney`/`fmtMoeda` por `brlOuTraco` (e tirar a coerção `|| 0`) nas linhas acima, tirar as entradas D2 do `EXCLUSOES` de `zero-vazio-traco.test.ts` e atualizar o Manual. Nada se refaz.

## Build, tsc, testes

- `npm run build` exit 0 e `npx tsc --noEmit` exit 0 (zero erro, não só TS2304), na árvore com todas as mudanças de `src/` da T4, antes dos commits (os commits seguintes mexeram só em testes, no relatório e no verbete do Manual já incluído).
- **Suíte `npx vitest run tests/unit --no-file-parallelism` inteira, na árvore FINAL (HEAD `e291b936` + relatório): 897 arquivos, 18.191 testes, TODOS passaram (exit 0, 1.249 s).** Primeira vez que a suíte inteira roda depois das T2/T3. Nenhuma falha, então não houve triagem de herdadas × minhas. Linha de base anterior às edições: NÃO existe (ver preocupação 4).
- Rodados isolados durante o trabalho (verdes): `format`, `zero-vazio-traco`, `produto-card-preco-cruzamentos` (30), `placeholder-ex-components/rotas/scan/token/ambar-cn` (61), `manual-*` + `servico-vencimento-manual-front` (19 arquivos, 451 testes com o `placeholder-ex-rotas`). `ui-padroes-antidrift`, `pedido-em-lote-render`, `codigo-sku-auto` e `card-planejamento-preco-rascunho` só rodaram dentro da suíte inteira (verdes lá).
- Conferência no navegador: **PULADA** (banco local sem disco; a ordem era pular se falhasse e não tentei subir). Os 5 itens do passo 5 ficam assim: pílula com atacado vazio e com zero gravado = render real (happy-dom) passando; "OC sem itens R$ 0,00", "poder de venda 0 R$ 0,00" e "sem permissão continua —" = nenhum código desses lugares mudou (`EXCLUSOES` + teste (c) fixam), e os testes de render existentes de permissão (`produto-card-preco-cruzamentos`) seguem verdes. Nada foi visto no navegador.

## Preocupações

1. **Letras do D1 invertidas entre o plano e a resposta do dono.** O plano diz "A = 'ex. 0' em todas, B = só '0'"; a resposta registrada diz "A — células estreitas ficam '0'". Segui a instrução literal (motivo `D1=A (dono): célula estreita fica "0"`) e NÃO apliquei a "receita A" do relatório da T2 (trocar as células e o seletor `lacrado-sheet.test.ts:603`). Se o dono quis o contrário (A do plano), falta trocar os 6 `placeholder="0"` + `MaterialBlock:574` e o seletor do `lacrado-sheet`.
2. **A pílula só mostra "—" se o dado for NULL no banco.** `precoAtacado`/hidratação devolvem `null`, mas se algum produto antigo tiver 0 gravado em `preco_atacado_fixo`/`modelos.preco_atacado`, continua "Atacado R$ 0,00" (R7: zero gravado). Não pude contar no banco (disco cheio, sem banco). Pista a favor: o salvar do card já converte 0 em NULL no preço de atacado (`NULLIF(…, 0)` em `supabase/migrations/20261231999720_e2_grade_produto_card.sql:1506`), então 0 gravado em `preco_atacado` é raro; mas dado antigo não foi conferido.
3. **`fmtMoeda` (`lib/moeda.ts`) não foi alterado** (fora do pedido): ele coage `null` para 0, então os resumos do Importado só mudariam com B se ele (ou a chamada) mudar.
4. **Linha de base da suíte não foi feita.** Comecei uma antes de editar, mas ela passou de 14 min sem saída parcial e a encerrei (processo que eu mesmo lancei) para não travar o trabalho; só rodei a suíte inteira no fim, na árvore final.
5. **e2e (`forms.spec.ts`) e conferência visual não rodados** (baseURL é produção; banco local sem disco).
6. **Aviamento sem preço aparece "nome — —" na lista de escolha da OC de Aviamento** (o separador " — " e o valor "—" são o mesmo traço). Efeito da mudança do `:1327`; fica para a prévia decidir (se incomodar, trocar o separador ou escrever "sem preço").
7. A coluna "decisão" do TSV por chamada é por família (ver acima), não leitura de cada uma das 295.
