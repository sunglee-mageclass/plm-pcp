# Tarefa 1 — Âncora de DOM (`ancora-dom.ts`): relatório do executor

**Status: DONE_WITH_CONCERNS** (concerns são decisões de borda, nada bloqueia; ver o fim)

Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e`, branch `deploy-e/integra`.

## Commits

- `35c3a5e3` feat(setas-e): ancora de DOM das setas ao vivo (campo em fracao, tela igual fora de campo, entrada hostil nunca lanca), com `src/lib/colab/ancora-dom.ts` e `tests/unit/colab-ancora-dom.test.ts` (só esses 2 arquivos, `git commit --only`).
- Este relatório (`add -f`).

## O que foi feito (na ordem do TDD)

1. **Vermelho:** teste escrito antes, `npx vitest run tests/unit/colab-ancora-dom.test.ts` falhou com
   `Failed to resolve import "@/lib/colab/ancora-dom" ... Does the file exist?` (0 testes rodaram).
2. **Verde:** implementação; 59 testes passam. `tests/unit/colab-field-path-explicito.test.ts` segue verde (8/8), nada mudou ali.
3. **Mutação (conferir que os testes pegam a falha de verdade):** na cópia de trabalho, 7 estragos um a um na implementação, cada um derrubou exatamente 1 teste e o arquivo foi restaurado (`diff` vazio contra o backup):
   - sem `scope.contains(topo)` → cai "elemento FORA do scope (modal)…";
   - sem a checagem "campo contém topo ou topo contém campo" → cai "barra fixa";
   - sem a faixa `dx/dy` do contêiner → cai "a faixa segura mesmo quando a rolagem deixaria o ponto visível";
   - sem a faixa 0 a 1 da fração → cai "frações fora de 0 a 1";
   - tolerância 2 → 3 → cai "tolerância de 2 px";
   - sem a unicidade (`if (achado) return null`) → cai "path repetido";
   - sem o `try/catch` de `campoDoPath` → cai "scope.querySelectorAll que lança".
4. **Build e tipos:** `npm run build` saiu 0 (`✓ built in 25.17s`); `npx tsc --noEmit` saiu 0 com saída vazia (então `grep TS2304` vazio e `grep ancora-dom` vazio).

## Entrega (contrato do brief)

`src/lib/colab/ancora-dom.ts` exporta `TelaCursor`, `PREFIXO_TELA = "tela:"`, `PREFIXO_CAMPO = "c:"`, `canalDoRegistro`, `ancoraDoPonteiro`, `pontoDaAncora`. O ajudante `campoDoPath` é interno (igualdade de atributo, exatamente 1, `try/catch` dentro dele). Só importa o tipo `Ancora`/`Ponto` (`import type`, sem puxar o código do Mural); não importa `elementoDoPath`. Nenhum arquivo proibido foi tocado (nada em `supabase/`, `useCursoresAoVivo`, `CursoresAoVivo`, `mural/*`, `ColabPresenceOverlay`).

Cabeçalho do arquivo em português explica as duas chaves (`c:` e `tela:W:H`) e as 6 regras de segurança.

### Os testes (59) cobrem todos os casos nomeados no brief
`canalDoRegistro`; campo marcado (alvo e filho); sem marcação; ida e volta (140, 520); path repetido (nos dois elementos e quem recebe); fora de campo em px com rolagem (`tela:800:2000`, 420, 400); mesmo tamanho (420, 50); altura e largura diferentes; tolerância de 2 px (2002/798 desenha, 2003 e 797 não); chave longa demais; campo fechado e inexistente; ponto fora da área visível; as 15 chaves hostis (cada uma com um elemento na tela com EXATAMENTE aquele texto em `data-colab-path`, para o `null` vir da validação e não da ausência; as de `lbl:`/`id:`/`name:` com `<label>x</label>`, `id="x"` e `name="x"` na tela); frações fora de 0 a 1 e as faixas de contêiner (cada uma com um controle que desenha no MESMO cenário); `querySelectorAll` que lança; regra 7 em todas as combinações pedidas (próprio campo, filho, grupo que envolve, barra irmã, fora do scope inclusive `body` e `documentElement`, `null`); ponteiro sem sentido; scope com largura 0.

Extras que acrescentei (nada contradiz o brief): `elementFromPoint` ausente → desenha; `elementFromPoint` que lança → `null` sem lançar; `elementFromPoint` é chamado COMO MÉTODO de `document` (guarda contra "Illegal invocation" no navegador real, que o happy-dom não reproduz); `getBoundingClientRect` do campo que lança; `NaN`/`Infinity`/texto em `dx`/`dy`; chave de contêiner com `\n` no fim ou espaço; a faixa de contêiner segurando mesmo quando a rolagem deixaria o ponto visível (`dy = scrollHeight + 1` com `scrollTop = 1500`, `dx = scrollWidth + 1` com `scrollLeft = 20` e caixa mais larga); bordas 0 e 1 valem; limite de 200 caracteres (198 vale como campo, 199 cai no contêiner); tela grande demais para a chave; marcação fora do scope não vale.

## Preocupações / decisões de borda (para o revisor)

1. **Fração fora de 0 a 1 quem ENVIA não corrige.** Se o ponteiro está num filho que vaza da caixa do campo marcado (elemento absoluto, por exemplo), `ancoraDoPonteiro` devolve `c:<path>` com `dx` ou `dy` fora de 0 a 1 e quem recebe descarta (regra 5). Segui o brief à letra (campo vale se único, caixa com área e chave até 200). Se o revisor preferir que o envio caia no contêiner nesse caso, é uma linha em `ancoraDoPonteiro`. Mesma ideia para `path` com caractere de controle: quem recebe recusa; quem envia não filtra (os `data-colab-path` do código são constantes, não há caso real).
2. **`alvo` nulo com ponto válido** devolve a âncora de contêiner (o brief só fixa `NaN` → `null`). Está coberto por teste, para a decisão ficar registrada.
3. **A Tarefa 2 precisa saber:** `ancoraDoPonteiro` devolve `null` para scope sem tamanho (caixa sem área, `clientWidth` ou `scrollHeight` ≤ 0, largura > 99999 ou altura > 9999999). Nos testes da Tarefa 2 o scope tem de ter caixa e as medidas definidas (o happy-dom devolve 0 para tudo), senão `mover` nunca recebe âncora. Quem recebe usa `scope.scrollWidth` na faixa de `dx`, então esse também tem de estar definido lá.
4. **`W` e `H` são arredondados** ao montar a chave (`Math.round`); quem recebe compara os inteiros da chave com os valores crus do scope, dentro da tolerância de 2 px.
5. **Ambiente:** o `node_modules` desta worktree vem da worktree `grade-e1` (aparece nos caminhos do vitest); não afeta o resultado. O vitest imprime "banco de teste = cópia local" mas este teste não usa banco.
6. **Checagem do tópico (sugerida pelo advisor):** `conferirCanal` em `src/lib/realtime/topico.ts` só recusa canal vazio ou começando com `t:`; não há limite de tamanho. `colab-cursor:oc-tecido:<id de 64>` (≈ 89 caracteres) passa. A policy 999805 casa só o 1º/2º/3º pedaço; não conferi o tamanho máximo do tópico no Realtime em si (fora do escopo da tarefa).
7. Nada foi deixado rodando; nenhuma porta tocada; sem banco, sem migration.

## Rodada 1 (correção da revisão Opus) — `task-1-fix-1-brief.md`

**Status: DONE** (arquivos: `src/lib/colab/ancora-dom.ts` e `tests/unit/colab-ancora-dom.test.ts`; nada mais tocado; sem banco, sem porta, nada deixado rodando).

### O que mudou em `ancora-dom.ts`

1. **IMPORTANTE (âncora de contêiner com sticky/rolagem interna), tudo dentro do `try/catch` das duas funções:**
   - **Envio:** `ancestralInstavelNoEnvio(scope, alvo)` sobe de `alvo` (inclusive) até o `scope` (exclusive); ancestral com `scrollLeft`/`scrollTop` ≠ 0 ou `getComputedStyle(...).position` = `sticky` (também `-webkit-sticky`) ou `fixed` → `ancoraDoPonteiro` devolve `null` (não envia). Alvo nulo ou fora do `scope` não tem ancestral a conferir (segue como antes; o teste antigo "marcação fora do scope" continua valendo).
   - **Recebimento:** `ancestralInstavelNoRecebimento(scope, topo)` sobe de `topo` (o `elementFromPoint`) até o `scope` (exclusive); sticky/fixed ou rolagem própria (`scrollLeft`/`scrollTop` ≠ 0, ou `scrollWidth > clientWidth` com `overflow-x` auto/scroll, ou `scrollHeight > clientHeight` com `overflow-y` auto/scroll) → `null`. Só na âncora de contêiner; `topo` nulo/ausente segue "não dá para saber = desenha".
   - **M3:** `cortadoPorAreaComRolagem(scope, campo, ponto)` no recebimento da âncora de campo: o ponto tem de cair na caixa de cada ancestral com rolagem própria entre o campo (exclusive) e o `scope` (exclusive); fora de alguma (ou área sem caixa) = `null`. Ancestral comum, sem rolagem própria, não recorta.
   - O `scope` nunca entra na subida (a rolagem dele já está na conta).
   - `getComputedStyle` sem janela (`defaultView` nulo) ou que lança cai no `try/catch` = `null` (na dúvida, não desenha).
2. **M1:** no envio, fração do campo fora de [0,1] (filho que vaza) cai no contêiner, com as regras acima.
3. **M2:** no envio, `path` com caractere de controle (`RE_CONTROLE`) cai no contêiner.
4. **Decisão do coordenador:** `export const PREFIXOS_PATH_SEM_ANCORA = ["custo-descricao:", "custo-valor:"]` (com comentário: texto livre do custo; o anel de presença já publica esse path ao focar, exposição pré-existente coberta pela decisão D1 do dono; a seta não amplia). No envio, path que COMEÇA com um desses prefixos cai no contêiner (os mesmos prefixos existem em `PrecoTabela.tsx:487,500` e `ModeloCustosSection.tsx:74,81`). Só o envio foi mudado: quem recebe `c:custo-...` segue como qualquer `c:`.
5. Cabeçalho do arquivo ganhou as regras 7, 8 e 9 (contêiner estável, campo cortado, envio).

### Testes (`tests/unit/colab-ancora-dom.test.ts`: 59 → 98)

- Teste antigo "barra fixa → âncora de contêiner desenha" renomeado para "barra NÃO sticky" (só o título; a barra do cenário não tem posição) e ganhou irmãos sticky nos blocos novos.
- Envio: barra sticky/fixed/-webkit-sticky (ela e filho) → `null`; comum/relative/absolute desenha; fileira com `scrollLeft ≠ 0` ou `scrollTop ≠ 0` → `null`, com 0 desenha (controle); neto da fileira; scope rolado não conta; alvo nulo/fora do scope; `getComputedStyle` que lança.
- Recebimento: barra sticky/fixed por cima (ela e filho) → `null`, comum desenha; área rolada, com overflow-x/overflow-y auto/scroll e conteúdo maior → `null`; controles (cabe; overflow visible/hidden sem rolagem; scope com rolagem própria não conta); avô; `getComputedStyle` que lança; barra irmã do campo (campo cai, contêiner desenha; sticky derruba os dois).
- M3: ponto cortado → `null`, parte visível desenha; os quatro lados; área rolada com overflow hidden; controles (área que cabe, overflow visible, invólucro comum não corta); área sem caixa (com o ponto exatamente nela) e `getBoundingClientRect` da área que lança; scope com rolagem própria não corta.
- M1 (quatro lados fora, bordas 0 e 1 valem; fração fora sob ancestral sticky = `null`); M2 (6 caracteres de controle + controle com espaço/acento); paths de custo (lista exportada, 4 paths, 3 controles de prefixo parecido ou no meio, e campo de custo sob barra sticky = `null`).
- **Mutação (conferir que os testes pegam):** 15 estragos diferentes, um a um na implementação (cada ramo novo, mais o gate de overflow-x e o de overflow-y, "só compara tamanho", `includes` no lugar de `startsWith`, sem `comArea` no recorte); 14 derrubaram pelo menos 1 teste de primeira. O que sobrou (recorte sem `comArea`) revelou um teste fraco (a caixa 0×0 do teste caía fora do ponto por outro motivo), corrigido com a caixa 0×0 exatamente no ponto, e esse mutante passou a cair. Na conferência final do executor, o gate do overflow-y (`rolaPeloUsuario(e.overflowY) &&`) não tinha teste de controle (conteúdo mais alto com `overflow-y` visible/hidden/clip): ver o teste "o mesmo na vertical" e o mutante dele, que agora cai. Arquivo restaurado a cada rodada (`diff` vazio contra o backup).

### Comandos e saídas

- `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/unit/colab-ancora-dom.test.ts tests/unit/colab-field-path-explicito.test.ts` → `Test Files 2 passed (2)`, `Tests 106 passed (106)` (98 + 8).
- `npm run build` → saiu 0, `✓ built in 25.28s`.
- `npx tsc --noEmit` → saiu 0, saída vazia (nenhum TS2304; nada sobre `ancora-dom`). O tsconfig só inclui `src/**`, então o arquivo de teste não passa pelo tsc (o vitest não checa tipos).

### Preocupações (para o revisor)

1. **O contêiner agora recusa tudo sobre áreas com rolagem própria** (recebimento) e sobre ancestral sticky/fixed/rolado (envio). É o pedido, e é a escolha segura, mas em telas com muitas áreas `overflow-auto` com conteúdo maior que a caixa, a seta fora de campo some quando o ponteiro passa por elas. Só a medida no navegador real (Tarefa de medição com o coordenador) mostra quanto isso pesa.
2. `scrollWidth > clientWidth` pode dar falso positivo por arredondamento de 1 px em área com barra de rolagem; o efeito é conservador (a seta não desenha), nunca desenha no lugar errado.
3. `overflow: hidden` SEM rolagem própria (nem `scrollLeft ≠ 0`) não recorta o campo (M3 segue a letra do brief: "ancestrais com rolagem própria"). Um acordeão em transição com `overflow-hidden` poderia mostrar a seta por um instante sobre parte já cortada; o `elementFromPoint` da regra 6 cobre quando o que está por cima não é o campo nem o envolve, mas não quando é um invólucro que o envolve. Se o revisor quiser, é trocar `temRolagemPropria` por "overflow ≠ visible" só no `cortadoPorAreaComRolagem`.
4. Só o ENVIO recusa os paths de custo; o recebimento de `c:custo-...` segue como qualquer chave de campo (a seta não carrega o texto: a chave é que carregava, e quem a envia é este módulo).
5. **Outros paths de texto livre?** Conferido com `grep -rnE 'data-colab-path=\{`' src` (menos os dois prefixos do custo): todos os demais interpolam só ids (`variante_tecido_id`, `produto.id`, `l.id`, `b.id ?? b._key`, `item.id ?? item.tempId`), `ordem`, números e chaves de código (`m.key`, `nom:campo:${k}`, `${tipo}:${numero}`); o rótulo de TAMANHO (`${t}`, vem do cadastro de tamanhos, não digitado na tela) aparece em `grade-cell:`, `grade-prop:`, `grade:` etc. Só os dois prefixos do custo (`PrecoTabela.tsx:487,500` e `ModeloCustosSection.tsx:74,81`) carregam texto digitado na tela. Nada acrescentado à constante (decisão do coordenador). Paths que chegam por prop (`colabPath`, `path`, `cp(...)`, `caminho(...)`) foram vistos nas definições: `item:<id>:<campo>`, `pt:<categoriaId>:<campo>`, `card:<id>:<campo>`.
6. **Para a Tarefa 2:** `ancoraDoPonteiro` agora devolve `null` também em uso normal (ponteiro sobre barra sticky/fixed ou sobre fileira rolada), não só para scope degenerado. O hook decide o que quem recebe vê nesse caso: esconder a seta ou deixá-la parada no último ponto enviado.
7. **Navegador × happy-dom:** no happy-dom só o `overflow-x` aparece no estilo calculado (`overflow-y` vem `""`); no navegador, `overflow-x: auto` com `overflow-y: visible` computa `overflow-y: auto`. Então no app real o teste do eixo Y também vale para toda fileira `overflow-x-auto` (conservador). Só a medida no navegador mostra quanto a seta some por isso, e o custo de `getComputedStyle` por ancestral no render das setas.
8. **Numeração:** a "regra 7" dos testes (a do `elementFromPoint`, do brief) é a regra 6 do cabeçalho do arquivo; a "regra 7" do cabeçalho agora é a do contêiner estável (sticky/rolagem). Só nomes; nenhum efeito.
9. **Regras do arquivo `REGRAS.md`:** lido ao final; a regra 8 diz "tsc, build e suíte grande só pela fila indicada" e este brief não indicou fila, mandou rodar `npm run build` + `tsc` direto; foi o que fiz (um build e um tsc, nada deixado rodando).
