# Placeholders claros — Plano de Construção

> **Para os agentes:** SUB-SKILL OBRIGATÓRIO: superpowers:subagent-driven-development (um Sonnet por tarefa + revisor por tarefa). Passos em caixas (`- [ ]`).

**Objetivo:** campo vazio nunca parece preenchido, e preenchido nunca parece vazio: "ex. " nos placeholders de exemplo, cor própria (bem mais clara + itálico) para todo placeholder, e "—" no lugar de "R$ 0,00" quando o valor é vazio.

**Arquitetura:** um token novo `--placeholder` em `styles.css` (claro e escuro), consumido por 4 componentes de `ui/`, por uma regra `::placeholder` dentro do `@layer base` (campos nativos) e por uma constante de classe para os botões de escolha. Os textos mudam no próprio lugar (sem camada nova). Para o zero, uma função nova `brlOuTraco` em `lib/format.ts`; `brl`/`fmtNum`/`fmtMoney` NÃO mudam. Três testes de varredura de fonte (vitest roda em `node`: os testes leem os arquivos, não renderizam).

**Stack:** React + Vite + Tailwind v4 (`@theme inline`) + shadcn; Vitest (`tests/unit`).

**Especificação:** `estudos/placeholders-claros/resumo.md`, `estilo-e-zeros-A.md`, `inventario-A.tsv` (569 linhas; colunas `arquivo · linha · componente · texto_atual · tipo · classe`; caminhos relativos a `src/`). O TSV é a lista de trabalho, mas os números de linha já derivaram (ex.: `criacao.planejamento.tsx:1727` hoje está perto da 1738; 6 linhas de `pcp.servicos.$modeloId.tsx` mudaram): todo número de linha deste plano e do TSV é recalculado na hora, procurando pelo TEXTO. Base: worktree nova `placeholders`, criada de `deploy-f/integra` (`8d031def` ou mais novo).

## Global Constraints

- Em `src/components/ui/` só se edita `input.tsx`, `textarea.tsx`, `command.tsx`, `select.tsx`. Nenhum banco, nenhuma migration.
- NÃO mexer em `--muted-foreground` (pinta ~2.400 textos).
- Formato exato do prefixo: `ex. ` (minúsculo, ponto, um espaço). `Ex:`, `Ex.:`, `ex.:` no INÍCIO do texto viram `ex. `. O valor do exemplo não muda (`2,50` → `ex. 2,50`).
- "ex. " só nas classes `EXEMPLO` (137: as 138 do TSV menos o "10" do Top N, ver R3b) e `JA_TEM_EX` (31) do TSV, mais as alternativas de exemplo das linhas `MISTO` (Ruling R3). Instrução, rótulo, estado, valor real e traço mantêm o texto de hoje.
- Antes de cada commit: `npm run build` e `npx tsc --noEmit | grep TS2304` (tem de sair vazio). Commit por arquivo: `git add -f -- <arq> && git commit --only -m "..." -- <arq>`.
- Todo teste que fixa um texto antigo é atualizado pela tarefa que troca o texto: antes de fechar, `grep -rn` do literal antigo em `tests/` inteiro (unit, integration, e2e).
- Não tocar em `src/lib/manual/conteudo/outros.ts` nem `criacao.ts` (a `pos-f/integra` mexe neles); nota de Manual vai em `cadastro.ts`.
- Portão de cada tarefa: os testes que ela criou ou tocou, verdes. A suíte inteira (`npx vitest run tests/unit`) roda verde no fim da Tarefa 1, depois das Tarefas 2+3 juntas e no fim da Tarefa 4.
- Conferência no navegador: o executor sobe um vite PRÓPRIO da worktree `placeholders` em porta livre (nunca 5190, que é a prévia do dono, nem 5199, do Debugger) e só encerra o processo que ele mesmo iniciou. "Conferir no navegador", abaixo, é sempre nesse vite. **Como subir (obrigatório):** NUNCA `vite`/`npm run dev` cru — o `.env` da worktree aponta para PRODUÇÃO. Suba pelo molde de `/Users/sunglee/PLM + Criação/banco-local/app-teste/subir-previa-deployf-5190.sh` (`--mode local-copia`, banco LOCAL `127.0.0.1:54321`), trocando só a pasta e a porta; porta livre fora de 5173, 5188, 5190, 5191 e 5199; usuários de teste do palco local. Se o molde não servir, PARE e pergunte ao coordenador.

## Rulings (decisões do planejador)

- **R1 — Token.** `--placeholder` em `:root` e `.dark`, exposto como `--color-placeholder: var(--placeholder)` no `@theme inline`. Valores de partida: claro `oklch(0.62 0.015 260)`, escuro `oklch(0.55 0.015 260)`. No tema ESCURO "mais clara" quer dizer L MENOR (mais perto do fundo), não maior. O teste de contraste manda: se não passar, ajusta-se só o L.
- **R2 — Faixa de contraste** (conta a partir dos tokens, molde `tests/unit/mural-pedido-contraste.test.ts`): placeholder contra `--card`, `--background` e `--muted` ≥ 3,0:1 e ≤ 4,5:1, nos dois temas; e sempre menor que o contraste de `--muted-foreground` contra a mesma superfície.
- **R3 — MISTO.** Decide-se por alternativa: a alternativa que é exemplo literal (`"0,00"`, `"0"`, `"Ex.: AM"`, `"Ex: 01"`) ganha "ex. "; as outras (`"…"`, `"—"`, `"Automático"`, `"Carregando…"`, valor real como `brl(preco)`) ficam como estão.
- **R3b — Número que VALE quando o campo fica vazio é ESTADO, não exemplo** (decisão do coordenador). `dashboard/relatorio/GraficoSeletor.tsx:71` (`placeholder="10"`): com o campo vazio o gráfico usa 10 de verdade (`ResultadoGrafico.tsx:36`, `lib/relatorio/exportar.ts:279`, `top ?? 10`), então fica "10", só com a cor nova, e entra em `EXCECOES` com esse motivo. Os demais exemplos numéricos que não são zero foram conferidos em 29/dez e continuam exemplo: "2,50" do markup ×6 (vazio grava `null`, `ProdutoCard.tsx:1092`), "30/60/90" ×2, CNPJ ×3, CEP, telefone. Os zeros (`0`, `0,00`, `0,000`) ganham "ex. " por decisão expressa do dono e ficam fora dessa conferência. Regra para qualquer caso novo: se o código cai no mesmo número quando o campo está vazio (`?? N`, `|| N`, default), é ESTADO.
- **R4 — "ex.:" no MEIO do texto é instrução e fica** (`lib/ncm.ts:13`, `otb/ColecaoSheet.tsx:906`, `pcp/cq-pcp-detail/TabelaMedidas.tsx:173`). `dd/mm/aaaa` e `#rrggbb` são rótulo de formato: ficam.
- **R5 — Âmbar do Direcionamento** (`expedicao.direcionamento.$modeloId.tsx:619`): fica (é estado "pendente", não cor de placeholder); o teste do token fixa que as classes `placeholder:text-amber-700 dark:placeholder:text-amber-400` continuam lá. A alternativa `"0"` da linha 620 vira `"ex. 0"`.
- **R6 — Campo "zero = vazio" FICA como está.** O sistema tem dois jeitos de mostrar o 0 gravado como campo vazio, e os dois valem igual: `blankZero` (59 usos) e `value={x || ""}` (≈40 usos em 18 arquivos, 23 deles em `NumberInput`/`MoneyInput`). Nesses campos o sistema grava 0 quando o campo está vazio (regra do dono de agosto, `ui-padroes.md` §D), então não há como separar "vazio" de "zero" no dado; a mão de obra documenta isso (`lib/mao-obra.ts:76-80`: 0 e `null` são o mesmo valor). O que muda: (a) todo campo desses tem placeholder (os de exemplo com "ex. "); (b) com "ex. " + cor clara + itálico o campo passa a ler claramente como vazio; (c) `blankZero` é proibido na mesma tag que `keepEmpty` (campo onde vazio ≠ 0). Conferido em 29/dez por leitura multilinha: os 59 `blankZero` já têm placeholder e nenhum tem `keepEmpty`; o teste da Tarefa 4 fixa as duas coisas. O itálico fica: faz parte da proposta aprovada pelo dono.
- **R7 — Zero vazio (letra da decisão 4, sem exceção).** Só `null`/`undefined`/`""`/`NaN` viram "—". Todo número continua "R$ 0,00", inclusive: (i) 0 gravado; (ii) valor CALCULADO que dá 0, como o poder de venda (preço × peças: `lib/plan-tecido/preco-vaga.ts:18-19`, `lib/produto-resumo.ts:58-59`); (iii) soma de lista vazia, como o valor previsto/real de uma OC sem itens (`entrada-saida.oc-aviamento.tsx:288-298`); (iv) 0 de campo "zero = vazio" do R6, até o dono responder o D2. Em `ResumoVenda.tsx`/`ResumoVendaDuplo.tsx` o "—" de hoje quer dizer "sem permissão" (`produto-card-preco-cruzamentos.test.ts:209`): esses dois arquivos NÃO são tocados. Fora do escopo, por escrito: impressos (lista `EXCECAO_IMPRESSAO` do anti-drift), arquivos exportados (`src/lib/exportar`, `src/lib/integracao`), totais/rodapés de lista e KPIs (`financeiro.tsx`, dashboards, `brlAbrev`), mensagens (toast) e dicas (`title`).
- **R8 — Anti-drift (`tests/unit/ui-padroes-antidrift.test.ts`) NÃO muda.** O token mora em `styles.css` e as classes em `ui/` (fora da regra a); a regra i é só relatório. Testes novos vão em arquivos próprios (a linha 268 conta as regras). Muda só o texto de `docs/design/ui-padroes.md` (§D linha ~181, checklist ~446/448, §N ~402, §Q11 ~658–663); o `ui-padroes.html` não cita a regra e não muda.

## Review Focus

1. Campo DESABILITADO (`disabled:opacity-50`): o valor digitado desabilitado fica com contraste parecido com o do placeholder (≈3,6:1 no claro), e o placeholder desabilitado cai para ≈1,8:1 nos dois temas. O itálico é a diferença. Não é pergunta ao dono nem teste (o R2 não cobre): é item de conferência na prévia, com print nos 2 temas, incluindo um usuário só-leitura (Tarefa 1, passo 5).
2. Célula de grade estreita (30–48 px, ex. `plan-tecido/GradeSection.tsx:56`): "ex. 0" em itálico pode cortar (Tarefas 2/3 medem e listam; ver D1).
3. Placeholder que chega por configuração, default de prop, `??` ou ternário (não é atributo literal): `MEDIDAS`, `extraNumber`/`extraText` de `cadastro.atributos.tsx`, `CelulaProduto.tsx:133`; e outro atributo numérico na MESMA linha (`step="0.01"`, ≥23 linhas), que o scanner não pode acusar nem o executor pode prefixar (teste do scanner, Tarefa 1).
4. `NaN` e `""` no formatador de vazio; soma de lista vazia (OC sem itens) e valor calculado que dá 0 (poder de venda) continuam "R$ 0,00"; "—" de falta de permissão não muda de sentido (Tarefa 4).
5. Placeholder novo que nasce depois (a `pos-f` e as próximas frentes): as varreduras rodam de novo na árvore juntada (seção "Juntar").

---

### Tarefa 1: Cor única do placeholder + scanner

**Files:**
- Modify: `src/styles.css` (token nos 2 temas, `@theme inline`, regra `::placeholder` DENTRO do bloco `@layer base` que já existe, `styles.css:352`), `src/components/ui/{input,textarea,command,select}.tsx`
- Create: `src/lib/placeholder.ts`, `tests/unit/placeholder-token.test.ts`, `tests/unit/placeholder-ex-scan.ts`, `tests/unit/placeholder-ex-scan.test.ts`
- Modify (botões): `produto-acabado/ReplicarAcabadoDialog.tsx:47`, `plan-tecido/ReplicarCardsDialog.tsx:48`, `produto-importado/ReplicarImportadoDialog.tsx:49`, `tecido/CategoriasTecidoMultiSelect.tsx:66`, `routes/_authenticated/cadastro.servico.tsx:1076`, `importar/CelulaLookup.tsx:75`, `cadastro/markup/MarkupMatrizPage.tsx:1105` (só o campo vazio; o item "limpar" da lista, `:1115`, não muda), `plan-tecido/OcRoloCombobox.tsx:50`
- Modify (`<select>` nativos com opção vazia de instrução, que `::placeholder` não alcança): `plan-tecido/MaterialBlock.tsx:351`, `plan-tecido/PaletaColecao.tsx:98`, `plan-tecido/PlanTecidoSheet.tsx:229`: recebem `CLASSE_PLACEHOLDER` só enquanto o valor escolhido é o vazio
- Modify (docs): `docs/design/ui-padroes.md`

**Interfaces — Produces:**
- Classes Tailwind `text-placeholder`, `placeholder:text-placeholder`, `data-[placeholder]:text-placeholder`.
- `export const CLASSE_PLACEHOLDER = "text-placeholder italic"` em `src/lib/placeholder.ts` (única forma permitida nos botões e nos `<select>` nativos; só quando está SEM valor escolhido).
- `tests/unit/placeholder-ex-scan.ts`: `export type Achado = { arquivo: string; linha: number; texto: string; regra: "forma-antiga" | "exemplo-sem-ex" }`; `export function varrerTexto(fonte: string, arquivo: string): Achado[]`; `export function varrer(pastas: string[], excecoes: { arquivo: string; texto: string; motivo: string }[]): Achado[]`.

- [ ] **1. Teste do token (falha primeiro)** — `placeholder-token.test.ts`: (a) `--placeholder` existe em `:root` e `.dark` e `--color-placeholder` no `@theme`; (b) faixa do R2 nos 2 temas, contra `card`, `background`, `muted`; (c) os 4 arquivos de `ui/` contêm `text-placeholder` e `italic` no seletor de placeholder e NÃO contêm `placeholder:text-muted-foreground` / `data-[placeholder]:text-muted-foreground`; (d) a regra `::placeholder` com `var(--placeholder)` e `font-style: italic` está DENTRO do bloco `@layer base` (fora de camada ela venceria as utilidades do Tailwind e apagaria o âmbar do Direcionamento, armadilha já registrada em `styles.css:697`), e `expedicao.direcionamento.$modeloId.tsx` continua com `placeholder:text-amber-700 dark:placeholder:text-amber-400`; (e) os 8 arquivos de botão e os 3 de `<select>` nativo importam `CLASSE_PLACEHOLDER`; (f) `--muted-foreground` continua `oklch(0.5 0.02 260)` / `oklch(0.7 0.015 260)`.
- [ ] **2. Rodar e ver falhar**, depois implementar: token (R1), troca nas 4 classes de `ui/` (`placeholder:text-placeholder placeholder:italic`; no select `data-[placeholder]:text-placeholder data-[placeholder]:italic`), regra no `@layer base` (cobre os 7 campos nativos), `CLASSE_PLACEHOLDER` nos 8 botões e nos 3 `<select>` nativos (nos 3 Replicar e nos 2 Categorias o texto vazio hoje sai na cor do valor: é o conserto principal).
- [ ] **3. Scanner + teste dele** — critério escrito no topo do arquivo: o scanner lê SÓ os literais da EXPRESSÃO do placeholder, nunca a linha inteira: o valor de `placeholder="…"`, o conteúdo de `placeholder={…}` até fechar a chave (pontas de `??` e de ternário, multilinha), o valor da chave `placeholder: …` até a vírgula, o valor de constante `PLACEHOLDER_*` e o default de prop `placeholder = …`. Comentário e declaração de tipo ficam fora. Regra `forma-antiga`: literal que COMEÇA com `Ex:`, `Ex.:`, `ex.:`, `Ex.`. Regra `exemplo-sem-ex`: literal só de número/máscara (`/^[\d(][\d.,\/\-() ]*$/`). Casos do teste: `placeholder="0,00"` → achado; `"ex. 0,00"` → nada; `{a ? "…" : "0,00"}` → 1 achado; `placeholder: "0"` → achado; `?? "0,00"` → achado; `"Ex: 01"` → achado; `"8 números, ex.: 61091000"`, `"—"`, `"dd/mm/aaaa"`, `"Selecione…"` → nada; `<X step="0.01" placeholder="ex. 0,00" />` → nada; `{ placeholder: "ex. 0,00", step: "0.01" }` → nada; `<X step="0.01" placeholder="0,00" />` → 1 achado (o do placeholder, não o do `step`); exceção nomeada é respeitada.
- [ ] **4. Docs** (R8): §D/§Q11 passam a dizer "placeholder de exemplo começa com `ex. `; cor pelo token `--placeholder`, em itálico".
- [ ] **5. Conferir no navegador** (temas claro e escuro, com print): campo vazio × digitado × desabilitado com valor × desabilitado vazio (inclusive como usuário só-leitura); Select vazio; botão Replicar vazio; `<select>` nativo vazio; célula pendente do Direcionamento continua âmbar. Os prints do desabilitado vão para o coordenador mostrar ao dono na prévia.
- [ ] **6. Build + tsc + suíte inteira + commits por arquivo.**

### Tarefa 2: "ex. " em `src/components/` (≈115 textos, ≈50 arquivos)

Pode rodar em paralelo com a Tarefa 3 (pastas disjuntas), depois da Tarefa 1. Enquanto as duas andam, a suíte inteira pode ficar vermelha pelo meio-caminho da outra: o portão de cada uma é a varredura própria + os testes que ela tocou.

**Files:**
- Modify: as linhas `EXEMPLO`/`JA_TEM_EX` do TSV com `arquivo` começando por `components/` (por pasta: planejamento 21, produto-importado 14, otb 13, plan-tecido 10, desenvolvimento 10, produto-acabado 8, oc-tecido 8, producao 7, oc-p-importado 7, demais 17) + alternativas de exemplo das `MISTO` de `components/` (R3): `planejamento-detail/PrecoTabela.tsx:282`, `RevendaSetores.tsx:149`, `integracao/CelulaCampo.tsx:585`, `plan-tecido/CustoSection.tsx:151`, `planejamento/grade/CelulaProduto.tsx:133`.
- Create: `tests/unit/placeholder-ex-components.test.ts`
- Modify (testes que fixam o texto antigo, lista inicial): `lacrado-sheet.test.ts:349,350,603,604`, `consumo-bom-trava-cad.test.ts:26`, `exp-trava-custos-adicionais.test.ts:147`, `plan-tecido-distribuicao-fonte.test.ts:434,441`, `oc-tecido-entrada-campo.test.ts:130`, `planejamento-info-gerais.test.ts`, e os de `tests/unit/_fix_hidratacao/*` que fixam "Ex: Em Produção" (o texto é de `admin/EtapasPlConfigCard.tsx:137`).

**Interfaces — Consumes:** `varrer` da Tarefa 1.

- [ ] **1. Teste (falha primeiro):** `expect(varrer(["src/components"], EXCECOES)).toEqual([])`, com `EXCECOES` explícita, cada entrada com motivo. Nasce com 1 entrada: `GraficoSeletor.tsx` "10" (R3b). Em `components/` todo exemplo é número ou máscara (conferido no TSV), então o scanner cobre tudo.
- [ ] **2. Trocar os textos**, pasta por pasta, pela ordem acima. Não usar substituição cega: `"0"`/`"0,00"` fora da expressão do placeholder não se toca (`step`, `min`, `value`). Para cada exemplo numérico que não é zero, conferir o R3b (o código cai nesse número com o campo vazio?): se cair, é ESTADO, fica e entra em `EXCECOES`.
- [ ] **3. Campos "zero = vazio" (R6a):** os 59 `blankZero` já têm placeholder; conferir que os de exemplo saíram com "ex. " (os 3 com `"—"` ficam) e que os `NumberInput`/`MoneyInput` com `value={x || ""}` de `components/` também têm placeholder.
- [ ] **4. Células estreitas:** medir no navegador (360 px e desktop) as grades por tamanho (`GradeSection`, `ProdutoLinhaExpandida`, grades de OC); listar no relatório as que cortam "ex. 0" (arquivo:linha + largura). As células de grade por tamanho ficam por ÚLTIMO e só são trocadas depois da resposta do D1; até lá entram em `EXCECOES` com o motivo "aguarda D1" (evita trocar 42 campos e desfazer).
- [ ] **5. Atualizar os testes que fixam literal** (`grep -rn` de cada texto antigo em `tests/`; para os zeros, buscar as formas `placeholder="0"` e `placeholder=\"0\"`, não o "0" solto), rodar tudo, build + tsc, commits por arquivo.

### Tarefa 3: "ex. " em `src/routes/`, `src/hooks/`, `src/lib/` (≈53 textos, 17 arquivos) + Manual

**Files:**
- Modify: linhas `EXEMPLO`/`JA_TEM_EX` do TSV em `routes/_authenticated/` (pcp.servicos 6, expedicao.cq 5, cadastro.tecidos.$artigoId 5, cadastro.servico 5, pcp.oficina 4, oc-insumo 4, cadastro.etiquetas 4, cadastro.aviamentos 4, oc-aviamento 3, demais 13) + `MISTO`: `cadastro.atributos.tsx:71,423` (alimenta `attribute-tab.tsx`), `cadastro.servico.tsx:1744`, `expedicao.direcionamento.$modeloId.tsx:620` (R5), `criacao.planejamento.tsx` (o `brl(preco) : "0,00"` do `PrecoVendaCell`, perto da linha 1738).
- Create: `tests/unit/placeholder-ex-rotas.test.ts` (`varrer(["src/routes","src/hooks","src/lib"], EXCECOES)` = `[]`; `src/lib/manual` fica fora do scanner; mais a lista fechada dos 3 exemplos que não são número, que o regex não pega: a fonte tem de conter `"ex. WISH360"` e `"ex. Moda & Confecção"` em `admin/identidade.tsx` e `"ex. empresa@dominio.com"` em `cadastro.servico.tsx`)
- Modify: `src/lib/manual/conteudo/cadastro.ts` (nota curta: "campo vazio mostra um exemplo em cinza claro e itálico, começando por `ex.`; valor que falta aparece como `—`") + o teste de Manual correspondente, se houver contagem fixa.

- [ ] **1. Teste (falha primeiro)**, **2. trocar os textos**, **3. conferir os `blankZero` de `routes/`** (`cadastro.lojas.tsx`, `cadastro.tecidos.$artigoId.tsx`, `cadastro.aviamentos.tsx`: os de exemplo com "ex. "), **4. medir no navegador as células estreitas** (Direcionamento, CQ) e listar; mesma regra da Tarefa 2 (ficam por último, `EXCECOES` "aguarda D1"), e a mesma conferência do R3b nos exemplos que não são zero.
- [ ] **5. Manual:** `grep` em `src/lib/manual/conteudo/` de cada texto de placeholder trocado nas Tarefas 2 e 3; onde o Manual cita o texto antigo, atualizar (exceto `outros.ts`/`criacao.ts`: anotar para depois de juntar). Incluir a nota em `cadastro.ts`.
- [ ] **6. `criacao.planejamento.tsx` em COMMIT ISOLADO, o último da tarefa** (a `pos-f` mexe no arquivo, em trechos distantes: linhas 31, 1190–1215 e 1342–1360; o git não deve acusar conflito, mas o commit isolado facilita refazer).
- [ ] **7. Testes que fixam literal** (inclui `tests/e2e/forms.spec.ts`; buscar `placeholder="0"` e `placeholder=\"0\"`, não o "0" solto), build + tsc, commits por arquivo.

### Tarefa 4: "—" no lugar de "R$ 0,00" para valor vazio

Depois das Tarefas 2 e 3 (mexe nos mesmos arquivos: `ProdutoCard.tsx`, `oc-insumo`).

**Files:**
- Modify: `src/lib/format.ts`, `tests/unit/format.test.ts`
- Create: `tests/unit/zero-vazio-traco.test.ts`
- Modify (lista inicial, curta de propósito): `produto-acabado/ProdutoCard.tsx:1060` (pílula Varejo/Atacado: `pillVarejo`/`pillAtacado` podem ser `null`), `produto-acabado/ResumoRevendaPanel.tsx:97,107` (só se a fonte puder ser nula), `entrada-saida.oc-insumo.tsx:127` (só o ramo do nulo).
- NÃO tocar (R7): `shared/ResumoVenda.tsx`, `shared/ResumoVendaDuplo.tsx`, `otb/ColecaoSheet.tsx:908` (poder de venda, calculado); `oc-tecido/OcTecidoList.tsx:143,180`, `entrada-saida.oc-aviamento.tsx:395,424,482,511`, `entrada-saida.oc-insumo.tsx:309,310,339`, `shared/OcVinculadaProduto.tsx:293` (valor de OC = soma dos itens); `planejamento/MaoObraEditor.tsx:144,200`, `MaoObraCardMini.tsx:92,121`, `MoListaSection.tsx:105,110` (mão de obra: 0 ≡ nulo, aguarda D2).

**Interfaces — Produces:** `export function brlOuTraco(n: number | string | null | undefined): string` em `src/lib/format.ts`: `null`, `undefined`, `""`, `NaN` → `"—"`; qualquer número (inclusive 0) → `brl(n)`.

- [ ] **1. Teste (falha primeiro)** em `format.test.ts`: `brlOuTraco(null|undefined|""|NaN)` = `"—"`; `brlOuTraco(0)` = `brl(0)`; `brlOuTraco(12.5)` = `brl(12.5)`; e `brl(null)` e `fmtNum(null)` continuam como hoje.
- [ ] **2. Implementar `brlOuTraco`.** Em `oc-insumo.tsx:127`, mudar SÓ o ramo do nulo do `fmtMoney` local (`null`/`undefined` → "—"); o ramo do número fica idêntico, caractere por caractere, porque a mesma função monta a OC impressa (linhas 228, 243, 501, 502, 524). Não copiar o de `oc-aviamento` (usa `brl`, com espaço diferente).
- [ ] **3. Varrer** os usos de `brl(`, `fmtMoney(`, `fmtMoeda(` em etiqueta/pílula/resumo com este critério, e entregar a tabela `arquivo:linha → decisão` no relatório:
  1. a fonte pode ser nula (coluna nula, cadeia de `??` que termina em `null`, objeto opcional) → `brlOuTraco`;
  2. há `?? 0`, `|| 0` ou `Number(x) || 0` só para alimentar o formatador, e o valor é um campo único que pode nunca ter sido preenchido (não é soma, não é calculado, não é campo "zero = vazio") → tirar a coerção e usar `brlOuTraco`;
  3. NÃO muda (R7), e vai para `EXCLUSOES` com o motivo: soma/total de lista (inclui OC sem itens), valor calculado (poder de venda), KPI, impresso, exportação, toast, dica (`title`, ex. `pcp.servicos.$modeloId.tsx:1745`), a própria definição do formatador (`produto-acabado/shared.ts:672`), e todo lugar onde "—" já quer dizer "sem permissão";
  4. valor de campo "zero = vazio" (R6: `blankZero` OU `value={x || ""}`, e a mão de obra) → NÃO muda agora; entra na lista do D2, com arquivo:linha e o nome da tela em português.
- [ ] **4. Teste de varredura** `zero-vazio-traco.test.ts`: (a) nenhuma chamada `(brl|brlOuTraco|fmtMoney|fmtMoeda)(… ?? 0)` / `(… || 0)` em `src/` fora de `EXCLUSOES` explícita (arquivo, trecho, motivo dos itens 3 e 4; hoje são ≈20 chamadas, todas classificadas na tabela do passo 3); (b) asserção de fonte: a pílula de `ProdutoCard.tsx` (trecho `Varejo … Atacado`) usa `brlOuTraco`, porque `fmtMoney(x)` nu esconde a coerção dentro de `shared.ts:672`; (c) `ResumoVenda.tsx` e `ResumoVendaDuplo.tsx` NÃO importam `brlOuTraco` (o "—" deles continua sendo só o de permissão); (d) leitura multilinha das tags `<NumberInput … />`: toda tag com `blankZero` tem `placeholder=` e nenhuma tem `keepEmpty` (R6a/R6c).
- [ ] **5. Conferir no navegador:** produto sem preço de atacado (pílula "Atacado —"); produto com preço 0 gravado continua "R$ 0,00"; OC sem itens continua "R$ 0,00"; poder de venda com preço e grade 0 continua "R$ 0,00"; usuário sem permissão de preço continua vendo "—" onde já via.
- [ ] **6. Manual:** se algum texto cita "R$ 0,00" para esses lugares, atualizar (mesma restrição de arquivos); e uma linha dizendo que, na pílula de preço, "—" pode ser "sem preço preenchido" ou "sem permissão para ver". Build + tsc + testes + commits por arquivo.

---

## Juntar à `pos-f/integra`

- **Arquivos com risco** (foto de 29/dez; recalcular na hora com `git diff --name-only deploy-f/integra...pos-f/integra` cruzado com `git diff --name-only deploy-f/integra...placeholders`):
  - `src/routes/_authenticated/criacao.planejamento.tsx` — único arquivo tocado pelas duas frentes (1 linha aqui, perto da 1738; a `pos-f` mexe longe dela).
  - `src/routes/_authenticated/criacao.plan-tecido.tsx`, `src/components/exportar/drivers/produto.tsx`, `drivers/tecido.tsx`, `desenvolvimento/modelo-detail/ModeloAjustesProvaSection.tsx` — a `pos-f` mexe; esta frente só toca se a Tarefa 4 achar zero ali (evitar; se precisar, commit isolado).
  - `src/lib/manual/conteudo/outros.ts`, `criacao.ts` e testes `manual-*` — não tocados aqui de propósito.
  - `ExportarDados.tsx`, `lib/exportar/*`, `kanban-condicoes.ts` — fora do escopo desta frente (R7).
- **Ordem:** (1) `pos-f/integra` fecha as partes dela; (2) `git merge placeholders` DENTRO da `pos-f/integra` (merge, não rebase); (3) resolver `criacao.planejamento.tsx` mantendo o código da `pos-f` e reaplicando só o "ex. "; (4) rodar na árvore juntada: os 3 testes de varredura + anti-drift + `manual-*` + build + tsc. Placeholder novo da `pos-f` que a varredura acusar é corrigido ali, em commit próprio; (5) só então atualizar `outros.ts`/`criacao.ts` do Manual, se o passo 5 da Tarefa 3 anotou algo.

## Só o dono decide

- **D1 — Células estreitas de grade (tamanhos, 30–48 px).** "ex. 0" pode não caber. Precisa da resposta ANTES de as Tarefas 2 e 3 trocarem essas células (até 42 campos "0" no total do TSV; as células estreitas são parte deles); enquanto não vem, elas ficam em `EXCECOES` "aguarda D1" e o resto anda. Opções: (A) "ex. 0" em todas, mesmo apertado; (B) nessas células fica só "0", já na cor clara e em itálico.
- **D2 — Zero de campo que grava 0 quando vazio.** Texto pronto para o painel:

> **Campo vazio ao lado de "R$ 0,00": como você quer ver?**
>
> Em vários campos de número, o sistema guarda 0 quando você deixa o campo em branco (é a regra de agosto: o campo nasce vazio e não mostra um "0" fixo). Por isso o sistema não sabe se aquele 0 foi digitado ou se o campo só ficou em branco.
>
> Com a mudança de agora, o campo em branco mostra "ex. 0,00" bem clarinho. Mas o resumo ao lado continua mostrando "R$ 0,00".
>
> Exemplo: na Mão de obra, uma linha sem valor mostra o campo vazio e, na leitura, "R$ 0,00"; o total também soma como R$ 0,00.
>
> Onde isso aparece:
> - Mão de obra (valor de cada linha e o total), no Planejamento e no card;
> - Produto Acabado e Produto Importado (resumos "Bruto", "Total c/ desconto", "V. unit. real", "Σ insumos", "Custo total da peça");
> - Preço no Planejamento (materiais e custos adicionais);
> - telas com campos desse tipo, sem resumo ao lado hoje: OC de Importado, Revenda, Plan. Tecido, CAD, Serviços, Oficina, CQ, Direcionamento, OTB (PV e padrão do mix), Desenvolvimento, e os cadastros de Tecido, Aviamento, Linhas e Lojas.
>
> **A)** Deixar como está: o resumo mostra "R$ 0,00" (o que está gravado). O "—" fica só para o que nunca foi preenchido de verdade, como o atacado da calça Beth. *(recomendado: nenhum zero digitado de propósito some)*
>
> **B)** Nesses campos, o resumo também mostra "—" quando o valor é 0. Fica igual ao campo vazio, mas um zero digitado de propósito (ex.: serviço sem custo) também aparece como "—".

  O plano constrói a opção A. A lista exata (arquivo:linha) sai da Tarefa 4, passo 3, item 4; se o dono escolher B, vira uma tarefa pequena depois, sem refazer nada.

## Ajustes da re-revisão (coordenador, 29/dez 20h55)
- **R5:** a troca do "0" da linha ~620 do Direcionamento (célula por tamanho) é **sujeita ao D1**, como as demais células estreitas.
- **Exceções "aguarda D1"** no scanner levam `arquivo` + `texto` + **trecho de contexto (ou nº da linha recalculado)** + `quantidade`: nunca liberam todos os "0" do arquivo. Quando o D1 for respondido, essas exceções são resolvidas e apagadas na mesma tarefa.
- **R6:** são 33 campos `value={x || ""}` (não 23). `otb/ColecaoPVSheet.tsx:647` ("Poder de venda meta") não tem placeholder: fica sem placeholder e entra como exceção nomeada (não é campo de exemplo).
- **`<select>` nativo:** na conferência no navegador, ver se a cor clara/itálico vaza para as opções da lista aberta; se vazar, aplicar a cor só quando o valor está vazio e restaurar a cor normal nas `<option>`.
