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
