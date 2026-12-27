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
