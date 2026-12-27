# Tarefa 2 — `CursoresDoRegistro` — relatório do executor

**Status: DONE_WITH_CONCERNS** (concerns = desvios do brief por ordem do coordenador + 2 custos a medir na Tarefa 5; nada bloqueia).

## Commits (branch `deploy-e/integra`, base `251628e6`)
- `b4d605f1` fix(setas-e): `ancora-dom.ts`, todo ancestral que recorta corta o campo (decisão 4) + `tests/unit/colab-ancora-dom.test.ts`
- `2bc93004` feat(setas-e): `src/components/shared/CursoresDoRegistro.tsx` + `tests/unit/cursores-do-registro.test.ts`
- (este relatório, commit à parte)

## Testes
`cursores-do-registro` 25/25 (16 mutantes mortos, 0 sobreviventes); `colab-ancora-dom` 101/101 (eram 99; +3 novos, 1 controle reescrito); e, um por vez, sem mudança: `realtime-canais-drift` 19, `use-cursores-ao-vivo` 38, `cursores-ao-vivo-render` 7, `mural-cursores` 27, `ui-padroes-antidrift` 8, todos passam. `npm run build` OK, `npx tsc --noEmit | grep TS2304` vazio, `tsc` sem erro nos 4 arquivos.

## O que foi feito
**Componente** (`CursoresDoRegistro({ tela, registroId, scopeRef })`, sem `memo`, sem importar o Supabase — há teste que lê a fonte):
- Canal = `useEhCelular() ? null : canalDoRegistro(tela, registroId)`. Canal `null` = nada escuta nem desenha (o componente se protege sozinho, mesmo se o hook devolvesse companhia).
- Ponteiro: `pointermove` passivo + `pointerleave` no scope, só com `outros > 0`. O ouvinte guarda `{ alvo: event.target, x, y }` e pede 1 rAF; no quadro: `ancoraDoPonteiro(scopeRef.current, alvo, x, y)` → `mover(âncora)`; âncora `null` (ou alvo fora do scope de agora) → `mover(null)`. `pointerleave` cancela o quadro pendente e chama `mover(null)`. Dedo ignorado. Nunca `preventDefault`/`stopPropagation`/`setPointerCapture` (teste).
- Seta dos outros: `resolver` = `pontoDaAncora(scopeRef.current, a)`, lido na hora; identidade muda a cada reposição **e quando o elemento do scope muda**. Reposição: `scroll` em captura + `resize` + `ResizeObserver` no scope + `setInterval` 250 ms, todos por UM `requestAnimationFrame` pendente, só ligados com seta na tela, tudo desligado/cancelado ao sumir a última seta e ao desmontar.
- Elemento do scope: `useState` + `useEffect` SEM lista de dependências (`setScopeEl(scopeRef.current)`; mesmo valor não re-renderiza) → ouvintes e `ResizeObserver` são refeitos se o elemento mudar. Efeitos comuns, não de layout (montado como filho do scope funciona; teste).
- Saída: `createPortal(<div data-cursores-do-registro class="pointer-events-none fixed inset-0 z-[60] …"><CursoresAoVivo … className="[&>[data-cursor-ao-vivo]]:transition-none"/></div>, document.body)`.

## Desvios do brief (todos por decisão do coordenador ou defeito do brief) — para o revisor
1. **Teste "no máximo 1 conta por 125 ms" reescrito** (carries 1–3): o componente NÃO conta 125 ms (isso é do `criarEmissorCursor` dentro do hook) e não importa `INTERVALO_CURSOR_MS`. 5 `pointermove` no mesmo quadro → 0 chamadas antes do quadro, 1 depois, com a âncora do ÚLTIMO ponto; avançar 1000 ms depois não gera chamada atrasada. Testes novos: âncora com `event.target` (filho de campo → `c:…`), âncora `null` → `mover(null)` (barra sticky; controle fora da barra envia).
2. **Classe `[&>[data-cursor-ao-vivo]]:transition-none`**: no brief ela vai só no div do portal, mas `CursoresAoVivo` envolve as setas em `div[data-cursores-ao-vivo]`, então a seta é NETA do portal e o `>` não casa (confirmado no CSS gerado: `.[&>[data-cursor-ao-vivo]]:transition-none>[data-cursor-ao-vivo]{transition-property:none}`). Mantive a string no div do portal (como o brief manda) E passei a mesma classe por `className` do `CursoresAoVivo` (a camada, mãe direta da seta), onde casa. O teste confere o pai direto da seta, não só a string.
3. **Portal só quando há seta** (`cursores.length > 0`, com canal): sem seta não há `div fixed inset-0 z-[60]` cobrindo a tela. Satisfaz "nada no body".
4. **Decisão 4 em `ancora-dom.ts`**: novo predicado `recortaOConteudo` (`overflow-x`/`overflow-y` ≠ `visible`, ou rolado; `""` = visível porque o happy-dom devolve `""`) só em `cortadoPorAreaComRolagem`; `temRolagemPropria` ficou como estava (o recebimento do contêiner ainda o usa). **O controle antigo "área `overflow-x:auto` que ainda cabe não corta" (desenhava em x=530, fora da caixa de 400) passou a `null` DE PROPÓSITO** — reescrito para "overflow visível/sem valor não corta"; +3 testes (hidden/clip/auto/scroll/overlay em x e y, controle visível, recorte em qualquer nível e scope não conta).

## Preocupações
- **Custo da conta por quadro (medir na T5)**: com companhia, cada quadro com o mouse mexendo roda `ancoraDoPonteiro` (`querySelectorAll('[data-colab-path]')` do scope inteiro + `getComputedStyle` por ancestral até o scope), até 60×/s; o envio é que fica em 8/s. Não adiei a conta (carry 2 proíbe). Se a medida na ficha dos Sheets grandes (Plan. Tecido) pesar, a saída é limitar a conta a ~1 por quadro SÓ quando o alvo mudou de campo, ou pular quadros. Idem o redesenho: com seta na tela, a cada 250 ms o componente re-renderiza e chama `pontoDaAncora` por seta (1 `querySelectorAll` cada).
- **1 render extra ao montar** (scope `null` → elemento) pelo `useState`+efeito sem dependências; o `eslint-disable react-hooks/exhaustive-deps` dessa linha é consciente.
- Lint do projeto: `eslint` acusa só `prettier/prettier` (ruído do projeto todo) nos meus arquivos; em `ancora-dom.ts:39` há `no-control-regex` já da Tarefa 1 (a regex de controle é de propósito). Não mexi.
- Seta hoje não aparece até alguém montar o componente (Tarefas 3 e 4): nenhuma tela o importa ainda, então o CSS da classe só foi verificado no `dist` (existe) e a prova no navegador fica para a prévia.
- `pointermove` sobre campo desabilitado (alguns navegadores não entregam) segue como roteiro da T5, como o plano diz.
- Observação do task-observer registrada (nº 660): teste de classe CSS que só confere a string não pega seletor `>` que não casa.
