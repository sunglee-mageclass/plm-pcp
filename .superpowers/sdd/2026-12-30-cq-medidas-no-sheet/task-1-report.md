# Task 1 — alinhamento da linha Tecido 1 / Consumo / % Loss / Custo Previsto — relatório

Status: **DONE_WITH_CONCERNS** (a linha do print está alinhada em todos os blocos medidos a 1280 e 1024 px; fica 1 caso de largura estreita, descrito em "Preocupações").

## Causa encontrada (difere da hipótese do brief)

O brief supunha (a) rótulo do `ArtigoComEstoqueSelect` com espaçamento diferente do `Field` e (b) o "i" mais alto que a caixa do Consumo. **Nenhuma das duas é a causa.** Medido no DOM (`diag.mjs`):

- O rótulo do Tecido e o do `Field` têm a mesma altura (16 px) e o mesmo `gap-1` até a caixa; o "i" (14 px) é menor que o rótulo e não empurra nada. Prova: o Tecido 2 (sem "i" no Consumo) tinha exatamente o mesmo desvio que o Tecido 1 (com "i").
- A causa é o **esticamento da grade externa**. A coluna do Tecido é mais alta (tem a linha "Categoria › Subcategoria" embaixo do select: 76 px contra 56). A grade `grid sm:grid-cols-[2fr_1fr_1fr_1fr]` usa `align-items: stretch` (padrão), então as 3 outras colunas são esticadas até 76 px. Cada `Field` é um `grid gap-1` com 2 faixas automáticas e **reparte os 20 px de sobra entre rótulo e caixa**: rótulo 16→26 px e área da caixa 36→46 px. Resultado: % Loss e Custo Previsto descem 10 px em relação ao Tecido.
- No Consumo, o contêiner `flex flex-wrap items-center` (que guarda a caixa + "i") também foi esticado a 46 px e o `items-center` **centralizou a caixa** nele: mais 5 px para baixo (15 px abaixo do Tecido no total).

É por isso que no print o Tecido está mais alto, o Consumo mais baixo e % Loss/Custo "no meio".

## O que mudou (1 classe, sem px, sem mexer em `Field`, no `ArtigoComEstoqueSelect` nem em `src/components/ui/`)

- `src/components/planejamento/planejamento-detail/ficha/TecidosBomSecao.tsx:427` — `items-start` na grade externa de 4 colunas (+ comentário com a causa).
- `src/components/desenvolvimento/modelo-detail/ModeloTecidosSection.tsx:363` — o mesmo `items-start`, por paridade (o brief pede). ⚠️ Esse componente só é montado pelo `ModeloDetailPanel`, que hoje está **oculto** atrás de `SHEET_DEV_SOMENTE_LEITURA = false` (`criacao.desenvolvimento.tsx:56`); o kanban do Desenvolvimento abre o Sheet do Planejamento (`PlanejamentoDetail`, que usa `TecidosBomSecao`). Por isso **não deu para medir `ModeloTecidosSection` no navegador**; a mudança nele é a mesma classe e não altera nada visível.
- Fluxo interno do Consumo (`items-center`) **não foi mexido**: sem o esticamento, a altura do contêiner = altura da caixa (36 px; 44 px no celular), o "i" (14 px) e o "Reutilizar" (16 px) são sempre menores, então a caixa fica no topo e o ícone centrado na altura da caixa automaticamente.

## Medidas — `getBoundingClientRect().top` das 4 caixas (Tecido | Consumo | % Loss | Custo), viewport 1280 px, Loja Teste, modelo "Blusa Teste" (1cf428ba…)

Rótulo "Tecido 1": top = 658,81 nos quatro, antes e depois.

| Bloco | "i" no Consumo | ANTES | DEPOIS |
|---|---|---|---|
| Planejamento, Tecido 1 | sim (CAD) | 678,81 / 693,81 / 688,81 / 688,81 | **678,81 / 678,81 / 678,81 / 678,81** |
| Planejamento, Tecido 2 | não | 1374,81 / 1389,81 / 1384,81 / 1384,81 | **1374,81 ×4** |
| Planejamento, Tecido 3 | sim | 1899,31 / 1914,31 / 1909,31 / 1909,31 | **1899,31 ×4** |
| Planejamento, Forro 1 e 2, Entretela 1 e 2 (todos com "i") | sim | mesmo padrão −10 / +5 / 0 / 0 em cada um | **4 tops iguais em todos** |
| Desenvolvimento ("Winter Blusa Teste"), Tecido 1 | sim | 632,94 / 647,94 / 642,94 / 642,94 | **632,94 ×4** |
| Desenvolvimento ("Vestido Teste"), Tecido 1 / Forro 1 / Entretela 1 | não | 632,81 / 647,81 / 642,81 / 642,81 (idem nos demais) | **4 tops iguais nos 3 blocos** |

Diferença máxima entre as 4 caixas: **15 px antes → 0,00 px depois** (limite do brief: ≤ 1 px), nos 11 blocos medidos (7 Planejamento + 4 Desenvolvimento). Altura das caixas: 36 px nas quatro, antes e depois.

"Desenvolvimento" = o Sheet aberto pelo card do kanban do Desenvolvimento, que é o mesmo `PlanejamentoDetail`/`TecidosBomSecao`, com `contexto="desenvolvimento"` (não é o `ModeloTecidosSection`; ver acima). Nesse Sheet o "i" do Consumo aparece quando há CAD preenchido, então deu para medir com e sem.

Todos os blocos medidos tinham a linha de categoria (`temCategoria = true`), que é o que dispara o esticamento; não consegui medir um bloco sem categoria no ANTES (todos os tecidos da Loja Teste têm categoria). O diagnóstico acima explica por que esse caso já estaria alinhado.

Outras larguras (depois): a 1024 px todos os 7 blocos de Planejamento alinhados e sem rótulo quebrado; a **360 px** a grade é de 1 coluna (sem `sm:`), `items-start` não tem efeito; maior borda direita de coluna = 323 px, `scrollWidth − clientWidth` = 0 no documento, no body e no Sheet (nada estoura).

## Preocupações (não corrigidas, fora do pedido)

1. **Sheet estreito (viewport ≈ 768–900 px, Sheet ≈ 540–630 px)**: o rótulo "Custo Previsto" (~80 px) quebra em 2 linhas quando a coluna fica < ~80 px, e então a caixa dessa coluna fica 16 px abaixo das outras. A 768 px isso acontece nos blocos Tecido 2 e 3 (colunas de 77 px) e a 900 px no Forro 1 e 2. Causa: o `[2fr_1fr_1fr_1fr]` tem mínimo `auto`, então um nome de tecido longo no select (`whitespace-nowrap`) alarga a coluna do Tecido (até 340 px) e espreme as outras (no Forro a 768 px: Consumo 52, % Loss 26, Custo 44 px — colunas inutilizáveis). Isso já existia antes da correção e é outro problema (largura de coluna, não esticamento). Sugestão para depois, se o dono quiser: `minmax(0,…)` nas 4 colunas e/ou rótulos em linha única. Não mexi porque muda a proporção das colunas e não é o que o print mostra.
2. **Mesma família, outra linha** (Informações Gerais, seção 1), medido no mesmo card: o botão "Fechar" do Lacrado tem 30 px de altura contra 36 px dos selects vizinhos (top 208,5 contra 205,5) — centros iguais, topos 3 px diferentes; e o rótulo "Origem" fica 0,5 px mais baixo por causa do "i". Pode ser o que o dono vê como "um campo acima do outro" nessa linha; não estava no escopo da Task 1.
3. "Reutilizar" (`ConsumoSugestao`): nenhum card da Loja Teste tem consumo planejado no Plan. Tecido > 0 com Consumo vazio, então a variante com a sugestão **não foi medida**. Pelo cálculo (itens de 14/16 px dentro de uma linha de 36 px) não muda a conclusão.

## Verificações

- `npm run build`: ok. `npx tsc --noEmit 2>&1 | grep TS2304`: vazio.
- Vitest (`--no-file-parallelism`, caminhos literais): `tests/unit/ui-padroes-antidrift.test.ts` (8/8) + `loss-padrao-nascimento`, `consumo-bom-trava-cad`, `planejamento-info-gerais` (os 3 que citam `TecidosBomSecao`/`ModeloTecidosSection`): **62/62 passaram**.
- Prévia: vite pelo molde copiado (`banco-local/app-teste/vite.config.previa-posf-5196.mjs` + `subir-previa-posf-5196.sh`, porta 5196, `--mode local-copia`, `--strictPort`, guarda `guarda-copia-local` OK), usuário de teste na Loja Teste, nada gravado (só leitura/navegação). 5173/5190/5191/5199 intocadas.

## Arquivos

- Código (commitado): os 2 acima.
- Prints (nesta pasta, não commitados): `task-1-planejamento-antes.png`, `-depois.png`, `-depois-768.png`, `-depois-360.png`; `task-1-desenvolvimento-com-i-antes|depois.png`, `task-1-desenvolvimento-sem-i-antes|depois.png` (+ `-768`).
- Números brutos: `task-1-medidas-antes.json`, `task-1-medidas-depois.json`; scripts de medição em `scripts-task-1/` (leem E2E_EMAIL/E2E_PASSWORD do `.env` em tempo de execução, nada embutido).

---

# Rodada 1 (correção das preocupações 1 e 2)

Status: **DONE** para os itens 1 e 2. (O item 3 da rodada 0, o caso "Reutilizar", segue "não medido".)

## 1) Linha Tecido/Consumo/% Loss/Custo em Sheet estreito

**Causas medidas** (além do esticamento da rodada 0):
- O select do tecido é `whitespace-nowrap`; o `grid gap-1` do `ArtigoComEstoqueSelect` tem coluna implícita `auto`, então o botão alargava a célula do Tecido (até 340 px no Forro) e, como o gabarito era `2fr_1fr_1fr_1fr` (mínimo `auto`), espremia as outras 3 colunas (a 768 px: Consumo 52, % Loss 26, Custo 44 px).
- Com a coluna < ~80 px, o rótulo "Custo Previsto"/"% Loss" quebrava em 2 linhas (`labelH` 16→32) e a caixa daquela coluna descia 16 px.

**O que mudou**
- `TecidosBomSecao.tsx` e `ModeloTecidosSection.tsx`: gabarito `sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]` (a proporção 2:1:1:1 passa a ser garantida em qualquer largura; sem `lg:` separado).
- `modelo-detail/shared.tsx`: `Field` e `FieldSelectOpt` ganham a prop opcional `compacto` (rótulo em 1 linha com `truncate` + `title` com o texto inteiro; coluna do `Field` = `grid-cols-1`, ou seja `minmax(0,1fr)`). Sem a prop nada muda para os outros usos (o `Field` é usado em várias telas). Usada só nas 4 colunas desta linha.
- `ArtigoComEstoqueSelect` (local de `TecidosBomSecao`, não usado em outra tela): raiz `grid-cols-1`, rótulo `truncate` + `title`, nome do tecido no botão com `truncate` (reticências; antes `line-clamp-1` + `nowrap` só cortava ou alargava).

**Medidas** (Planejamento, "Blusa Teste", 7 blocos; diferença entre os 4 `top` = máx − mín; `task-1r1-tecido-antes.json` / `-depois.json`):

| Largura | Diferença ANTES (estado da rodada 0) | Diferença DEPOIS | Larguras de coluna (Tecido/Consumo/Loss/Custo) |
|---|---|---|---|
| 1280 | 0 nos 7 | **0 nos 7** | Forro 1 e 2: 340/152/152/152 → **319/159/159/159** (os outros 5 blocos já eram 319/159/159/159) |
| 1024 | 0 nos 7 | **0 nos 7** | Forro: 340/93/93/93 → **247/124/124/124** (os outros já eram 247/124) |
| 900 | **16** no Forro 1 e 2 (Custo 64 px, rótulo em 2 linhas) | **0 nos 7** | todos 212/106/106/106 |
| 768 | **16** em Tecido 2, 3, Forro 1, 2 (Forro: 340/52/26/44) | **0 nos 7** | todos 175/88/88/88 |
| 700 | (não medido antes) | **0 nos 7** | 156/78/78/78 |
| 640 | (não medido antes) | **0 nos 7** (rótulo "Custo Previsto" cortado com reticências, 70 px) | 140/70/70/70 |
| 360 | 1 coluna (não se aplica); Tecido do Forro vazava 54 px da célula | 1 coluna; **sem vazamento** (overflow interno 0; documento/body/Sheet = 0) | 286 |

Desenvolvimento (Sheet aberto pelo kanban, mesmo `TecidosBomSecao`; "Winter Blusa Teste" com "i", "Vestido Teste" sem "i"): 1280 e 768, os 4 `top` iguais nos 4 blocos medidos (a 768 o Forro 1 estava 1643,88/1643,88/**1659,88/1659,88** e ficou **1643,88 ×4**). `ModeloTecidosSection` recebeu as mesmas mudanças e segue **não medível** (oculto atrás de `SHEET_DEV_SOMENTE_LEITURA`).

⚠️ Efeito visível, esperado: nos blocos de Forro cujo nome do tecido é longo, a coluna do Tecido deixa de crescer além de 2fr (1280: 340 → 319 px; 1024: 340 → 247 px) e o nome aparece truncado com reticências no botão (o nome inteiro continua na lista ao abrir). Os blocos de Tecido e Entretela, que já eram 2:1:1:1, não mudaram um px (Tecido 1: tops 678,81 ×4 antes e depois).

## 2) Seção 1, linha Status / Lacrado / Estilista / Origem

**Causas medidas** (`task-1r1-l1-antes-*.json`)
- Mesma do esticamento: a célula do Lacrado é a "mais alta" (rótulo estava com 16,5 px em vez de 13,5 px) e a grade `lg:grid-cols-4` esticava as outras; no Lacrado o `grid gap-1` repartia a sobra e o botão descia.
- O botão Fechar/Reabrir é `size="sm"` = 30 px contra 36 px dos selects (44 px abaixo de 768 px em ambos).
- Origem: o "i" (14 px) em linha com o rótulo (13 px) alargava a faixa do rótulo em 1 px e o Select descia.
- Pior caso (não medível na Loja Teste, nenhum card "Fechado"): com o card fechado ou com motivo, a célula do Lacrado ganha uma linha de texto e a mesma regra de esticamento descia os 3 selects.

**O que mudou**
- `InfoGeraisSecao.tsx`: `items-start` na grade da L1 (a ordem das classes foi mantida para o teste `planejamento-info-gerais`, que procura o texto `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`); o "i" da Origem passa a ficar ao lado do rótulo **sem ocupar altura** (`relative grid w-fit` + `absolute left-full top-1/2 -translate-y-1/2`).
- `LacradoBotao.tsx`: `h-9` no botão (só neste uso; `size="sm"` mantém `px-3 text-xs` e o `max-md:h-11`). `src/components/ui/` intocado.

**Medidas** (`top` do botão/caixa de cada célula; `task-1r1-l1-*.json`):

| Largura | ANTES | DEPOIS |
|---|---|---|
| 1280 | Status 205,5 · Lacrado **208,5** (h 30) · Estilista 205,5 · Origem **206** → diferença **3,0** | **205 · 205 · 205 · 205**, todas h 36 → diferença **0** |
| 768 (2 colunas) | Status 205 · Lacrado **208** (diferença 3) · Estilista 270,5 · Origem 271 (0,5) | 205 · 205 · 270 · 270 → **0** nas duas linhas |
| 360 (1 coluna) | alturas 44 ×4 (botão já era `max-sm:h-11`) | alturas **44 ×4**, sem overflow |

Varredura do resto da seção 1 (`scan-s1.mjs`: todas as linhas com 2+ campos, a 1280, 1024 e 768): **diferença 0** em todas (L2 Nome/Versão/NCM, Grupo/Categoria/Subcategorias, Coleção/Subcoleção/Linha/Lançamento, Mês/Ano, Peso/Comprimento/Largura/Altura). Nenhuma outra linha estava desalinhada.

## Verificações da rodada

- `npm run build` ok; `npx tsc --noEmit 2>&1 | grep TS2304` vazio.
- Vitest (`--no-file-parallelism`, caminhos literais): `ui-padroes-antidrift` (8), `planejamento-info-gerais`, `lacrado-sheet` (77 testes nos 3) + a bateria `loss-padrao-nascimento`, `consumo-bom-trava-cad`, `planejamento-leitor-navega` (render real, leitor/editor), `seg-s3d-tela`, `integracao-trava-tela`, `planejamento-dev-equipe-disabled`, `obrigatorios-produto-pi-render`: 325/326 na 1ª passada; o 1 que falhou era `planejamento-info-gerais` (procura o texto `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`, eu tinha posto `items-start` no meio) — corrigido reordenando as classes, depois 18/18 verde.
- Prévia 5196 pelo molde, derrubada ao fim pelo PID; 5190/5191 intocadas; nada gravado no banco (só navegação).
- Prints desta rodada nesta pasta: `task-1r1-tecido-{antes,depois}-{1280,1024,900,768,360}.png` (+ `depois-700/640`), `task-1r1-linha1-{antes,depois}-{1280,768,360}.png`, `task-1-desenvolvimento-*-depois-r1*.png`. Scripts em `scripts-task-1/` (`medir-t.mjs`, `medir-l1.mjs`, `scan-s1.mjs`).

---

# Rodada 2 (revisão: `title` do nome do tecido + varredura das outras linhas da ficha)

Status: **DONE**.

## 1) Nome do tecido truncado ganha `title` (inclusive com o campo travado)

- `TecidosBomSecao.tsx` (`ArtigoComEstoqueSelect`): o `Popover` do seletor ficou dentro de um `div title={artigoLabel(sel)}`. O `title` **não** está no `<button>`: travado ("Enviado à Explosão…") o botão fica `disabled`, e o mesmo motivo do `LacradoBotao` (o `title` mora no `<span>` em volta do botão desabilitado) vale aqui. Sem tecido escolhido, sem `title`.
- `modelo-detail/shared.tsx` (`FieldSelectOpt`), por paridade com o `ModeloTecidosSection`: só com `compacto`, o Select vai num `div title={nome da opção escolhida}`; sem `compacto` o DOM é o de sempre (sem `div`).
- **Conferido no navegador** (`title.mjs`, 768 px, prévia 5196): em cada bloco a 4 caixas, `document.elementFromPoint` no centro do botão e `closest('[title]')` devolve o nome inteiro:
  - card **travado** (Blusa Teste v5, "Enviado à Explosão"; os 7 botões `disabled`): Tecido 1 "Malha Tessa [kg]", Tecido 2/3 "251803LCN (Fiore) [metro]", Forro 1/2 "KOLONA SPANDEX (FORRO POLICREPE) [metro]", Entretela 1/2 "Entretela Fina [metro]" — 6 dos 7 truncados e todos com `title`;
  - card **livre** (Vestido Teste, aberto pelo kanban do Desenvolvimento; botões habilitados): Tecido 1, Forro 1 e Entretela 1 truncados e com `title` correto.
  - Ressalva: o tooltip nativo do navegador não aparece em Chromium headless; a prova é o `title` no elemento que está sob o ponteiro, que é o que o navegador usa. Não vi o balão com os olhos.

## 2) Varredura das outras linhas de campos da ficha

Método (`scan-ficha.mjs`): abre TODAS as seções do Sheet, pareia cada `input/textarea/select/combobox` com o seu `<label>` e, para cada grupo de rótulos com o MESMO topo (±0,6 px), compara o topo das caixas (diferença > 1 px = "um campo acima do outro"). Cobre seção 1 (todas as linhas), Datas/Modelista/Códigos, Tecidos/Forros/Entretelas, **Aviamentos**, **Insumos**, **Etiquetas**, **Grade** (PPP…GG), **CAD**, Anexos/Shooting e Lançamento: 160–170 campos pareados e 41–58 linhas com 2+ campos por passada. Modelos: `f68de1f4` (7 aviamentos, 1 insumo, etiqueta), `1cf428ba` (4 aviamentos, 2 etiquetas), `537d98e9`; e os cards "Vestido Teste" e "Winter Blusa Teste" abertos pelo kanban do Desenvolvimento.

**ANTES** (`task-1r2-ficha-*_antes.json` e a saída da varredura):

| Largura | Resultado |
|---|---|
| 1280, 1024, 900, 360 | **0 linhas com diferença > 1 px** (Aviamentos, Insumos, Etiquetas, Grade, CAD e o resto já estavam alinhados) |
| 768 | **CAD (seção 10)**: `Consumo CAD (m)` e `Tamanho da folha (m)` 24 px mais baixos que `% Loss CAD` e `Custo CAD (R$)`, em **8 blocos** (f68de1f4) e **7 blocos** (1cf428ba). Causa: grade `md:grid-cols-4` com colunas de ~94 px; os dois rótulos quebram em 3 linhas (altura 38 px contra 14 px) |
| 640 | **Seção 1, linha Nome/Versão/NCM**: NCM 6,5 px mais baixo. Causa: coluna de ~94 px, "NCM do Produto" quebra em 2 linhas (26 px contra 19,5 px) |

**O que mudou** (mesmo padrão):
- `producao/cad/shared.tsx` + `CadTecidosSection.tsx`: o `Field` do CAD ganha a prop opcional `compacto` (rótulo `block truncate` + `title` com o texto inteiro); usada nas 4 colunas de cada tecido. Sem a prop, nada muda (o `Field` do CAD também é usado em outras partes da Explosão/CAD, que não passam `compacto`). Vale também para a Explosão, que reusa o `CadTecidosSection`.
- `InfoGeraisSecao.tsx`, L2 (Nome/Versão/NCM): `items-start` (a ordem `sm:grid-cols-[2fr_1fr_1fr]` foi mantida, o teste procura esse texto) e o rótulo do NCM com `truncate` + `title`.

**DEPOIS** (`task-1r2-ficha-*_depois.json`): **0 linhas com diferença > 1 px** em todas as passadas:
- `f68de1f4`: 1280, 1024, 900, 768, 640, 360;
- `1cf428ba`: 1280, 768, 640;
- `537d98e9`: 1280, 768, 640;
- Dev "Vestido Teste" e "Winter Blusa Teste": 1280, 768.
Overflow horizontal do Sheet = 0 em todas. Reconferido depois das mudanças: linha do tecido (7 blocos, 1280 e 768, dif 0) e L1 da seção 1 (205 ×4 a 1280).

Prints: `task-1r2-cad-depois-768.png` (rótulos "Consumo CAD …" e "Tamanho da fol…" truncados, 4 caixas no mesmo topo), `task-1r2-l2-depois-640.png`.

## Verificações da rodada

- `npm run build` ok; `npx tsc --noEmit 2>&1 | grep TS2304` vazio.
- Vitest (`--no-file-parallelism`, caminhos literais): 11 arquivos / **269 testes verdes** — `ui-padroes-antidrift`, `planejamento-info-gerais`, `planejamento-keywords-secao`, `lacrado-sheet`, `consumo-sugestao-ui`, `consumo-bom-trava-cad`, `loss-padrao-nascimento`, `ficha-tecnica-foto`, `foto-hierarquia-telas-impressoes`, `imprimiveis-pdf-irma`, `manual-loss-geral`.
- Prévia 5196 pelo molde, derrubada ao fim pelo PID; 5190/5191 intocadas; nada gravado.
- Não varrido: ficha de produto sem dados em aviamento/insumo (as seções vazias não têm campos), Peça Teste com tentativas e telas fora do Sheet (Plan. Tecido, OCs). Caso "Reutilizar" segue não medido.
