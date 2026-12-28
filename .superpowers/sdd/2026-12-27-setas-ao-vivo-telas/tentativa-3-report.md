# Tentativa 3 — o ponto de cada seta guardado por âncora dentro de UM tique (relatório do construtor)

Status: **CONCLUÍDA e commitada** (construção; NÃO medida: a medida é de outro agente). Branch `deploy-e/integra`.

## Commits
- `4ffaf506` perf(setas-e): quem recebe guarda o ponto de cada ancora dentro de um tique e recalcula so a seta que mudou (4 arquivos: +340 −33).
- (este relatório: commit próprio "docs(setas-e): relatorio da tentativa 3")

## ⚠️ 1. Um requisito do brief NÃO pôde ser cumprido: `git diff --numstat` dos testes tem 6 linhas REMOVIDAS (275 / 6)
O brief pede "testes originais intactos, 0 linhas removidas". Isso é impossível junto com a hipótese: dois testes da tentativa 2 afirmam exatamente a propriedade que a tentativa 3 muda de propósito ("a unicidade é conferida de novo a CADA render"). Com o `Map` do tique, a mesma âncora num render seguinte do mesmo tique devolve o ponto guardado e não varre nada. Logo que o código entrou, **só esses 2 testes falharam** (62 de 64 passaram; os 2 falhos eram dois do bloco "o índice de quem RECEBE (tentativa 2)"):
- "o render SEGUINTE monta de novo: cada mensagem recebida e cada reposição varre 1 vez" — mandava `tres()` (âncoras iguais) em cada mensagem e esperava +1 varredura por mensagem.
- "duplicado acrescentado ENTRE 2 renders: no 2º render a seta daquele path some" — idem, esperava que a seta de P sumisse no render seguinte com a âncora igual.

Escolhi **não** contornar (por exemplo, avançando um tique entre os renders para as linhas antigas passarem sem mexer): isso esconderia a mudança de semântica do revisor. Em vez disso, o que cada teste TESTA (índice novo por render que calcula; duplicado visto por quem é recalculado) foi mantido, com a mensagem de B trazendo uma âncora nova (a única que é recalculada). As 6 linhas trocadas (verbatim, antes → depois no arquivo):
1. `it("o render SEGUINTE monta de novo: cada mensagem recebida e cada reposição varre 1 vez (o índice nunca é reaproveitado entre renders)"` → acrescenta "que traz âncora nova".
2. `definirEstado({ cursores: tres() });   // mensagem nova (mesmos campos, objetos novos)` → `definirEstado({ cursores: [cursor({ ...A_P, dx: 0.4 }, "u2"), ...tres().slice(1)] });` (+ comentário).
3. `definirEstado({ cursores: tres() });` (3ª mensagem) → idem com `dx: 0.3`.
4. (teste do duplicado) `definirEstado({ cursores: tres() });` com o duplicado → idem `dx: 0.4`.
5. (duplicado tirado) `definirEstado({ cursores: tres() });` → idem `dx: 0.3`.
6. `expect(transform()).toBe("translate(200px, 220px) scale(1)");` → `"translate(160px, 220px) scale(1)"` (o ponto de `dx 0.3`).
Todas as outras asserções desses dois testes (contagens de varredura 2, 3, 4, 5; `setas()` 3 ou 2; só P some) ficaram **iguais**. O comportamento novo que contradiz a velha garantia por render está fixado por testes NOVOS (7 e 11, abaixo). **Nenhum outro teste de nenhum arquivo foi tocado.** O Opus deve julgar esta troca.

## 2. A hipótese, em código
`src/components/shared/CursoresDoRegistro.tsx`: o `resolver` deixou de ser `useCallback` e virou `useMemo` que cria, junto da função, `const pontos = new Map<string, Ponto | null>()` (chave `` `${a.chave}|${a.dx}|${a.dy}` ``). Deps do `useMemo`: `[reposicao, scopeEl, temCursores, canal, scopeRef]`.
- **Hit:** a mesma âncora no mesmo tique devolve o MESMO ponto (ou o mesmo `null`: `Map.get` devolve `undefined` quando não há entrada, então `null` é um resultado guardado).
- **Miss:** calcula com tudo o que existe hoje, sem mudar uma linha da lógica: o índice da tentativa 2 (`indiceRef`, microtarefa, efeito sem lista), `pontoDaAncora` e a regra 6 (`elementFromPoint`). O que se guarda é o **ponto já conferido**; nunca a resposta de `elementFromPoint` separada do ponto.
- **Tique novo** = identidade nova do `resolver` = `Map` novo: `reposicao` (relógio de 250 ms, `scroll`, `resize`, `ResizeObserver`), `scopeEl`. Acrescentei **`temCursores` e `canal`** às deps (não estavam no brief): sem seta na tela o relógio está PARADO, então `reposicao` não anda; o `Map` da última vez ficaria vivo por minutos e uma âncora igual que voltasse (o mesmo B parado no mesmo campo) seria desenhada num ponto velho. Com `temCursores` nas deps o `Map` renasce quando a seta reaparece (e o relógio recomeça junto: o efeito dos timers tem a mesma lista `[temCursores, scopeEl]`). `canal` cobre a troca de registro (no hook as setas zeram na troca, mas não dependo disso).
- **Scope:** o `Map` guarda de qual scope saiu (`doScope`); se `scopeRef.current` já aponta outro elemento antes de o efeito do `scopeEl` trocar o `resolver`, o `Map` é limpo na hora.
- **Teto:** `MAX_PONTOS_DO_TIQUE = 64` (exportado de `ancora-dom.ts`): antes de inserir, `if (pontos.size >= teto) pontos.clear()`. Pelo `lerAncora` (≤ 200 caracteres) e por pessoa (≤ 8 mensagens/s, ~2 a 3 âncoras por tique), 64 sobra; âncora de rede em enxurrada só vira cálculo (como hoje) e memória limitada (64 × ≤ ~230 caracteres).
- **Entrada malformada** (chave que não é texto, `dx`/`dy` que não são número, chave com mais de `MAX_CHAVE` = 200 caracteres, `a` nulo) **não é guardada** e segue o caminho de hoje (`calcular` direto, que chama `pontoDaAncora`, que nunca lança). Para isso exportei `MAX_CHAVE` (era `const`, 1 palavra).
- Nada em estado de módulo. `useCursoresAoVivo.ts`, `CursoresAoVivo.tsx`, `src/lib/mural/*`, `ColabPresenceOverlay.tsx` e o código de quem ENVIA: **não tocados**. Sem banco.

### Em `ancora-dom.ts` (a pedido do revisor: o que mudou de fato)
Só 2 linhas de CÓDIGO: `export` em `MAX_CHAVE` e a constante nova `export const MAX_PONTOS_DO_TIQUE = 64`. O resto é comentário: regra 12 nova no cabeçalho e 3 frases da regra 10/11/JSDoc de `RECHECA_UNICO_MS` que diziam "confere a unicidade a cada render" (agora: "a cada cálculo"). Nenhuma linha de código de quem envia (`montarIndice`, `ehCampoUnico`, `ancoraDoPonteiro`, `criarCacheEnvio`, `zerarCacheEnvio`) mudou; `pontoDaAncora` e `indiceDosCampos` também não. As 3 frases trocadas estão no bloco do envio por história do arquivo, mas falam do receptor ("quem RECEBE confere a unicidade…").
`docs/regras/colaboracao-e-carga.md`: 1 linha (o item "Relógios") ganhou uma frase sobre o peso de quem recebe (índice por render + ponto por âncora por tique). Isso também fecha o M4 da revisão da tentativa 2.

## 3. A mudança DELIBERADA da restrição "nenhum dado de render anterior decide onde a seta aparece"
- **Antes:** cada render do `CursoresAoVivo` refazia TODAS as setas contra o DOM de agora.
- **Agora:** o dado pode vir de um render anterior **do mesmo tique**, nunca de um tique anterior.
- **Por que a garantia não piora** (também no comentário do código): o ponto de C já podia ficar parado até o próximo tique hoje, quando ninguém manda mensagem. A garantia de hoje é "refeito em no máximo 250 ms, e na hora em rolagem, `resize` e mudança de tamanho do scope". Continua a mesma. Perde-se a revisão de **carona** que a mensagem de B dava à seta de C, que nunca foi garantida.
- **O preço concreto** (teste 11): um duplicado de campo (ou um modal, teste 7) que surge no meio do tique só esconde a seta guardada de C no tique seguinte (até 250 ms); a de B, que mudou, é conferida na hora. Antes, a próxima mensagem de B podia pegar a de C mais cedo, por acaso.
- **Limite honesto do "no máximo 250 ms":** depende de `requestAnimationFrame` (como hoje). Em aba escondida não há tique e o `Map` vive além disso; a seta está escondida e o primeiro quadro ao voltar refaz. Não vejo efeito visível além de um quadro, mas é um limite.

## 4. Testes (TDD: vermelho antes, verde depois)
**Vermelho ANTES do código** (um arquivo por vez, a suíte de `cursores-do-registro` já com os testes novos): **10 falharam de 64** (os 52 anteriores passavam); 2 dos 12 testes novos de então passaram por natureza (2b `ResizeObserver` e 4 scope trocado: sem `Map` sempre recalcula, caracterização; no 4 as 4 chamadas já eram as de antes). Depois entraram o 10 e o 11 (66 no total). No teste 9 (StrictMode) o número ANTES foi medido: **4 chamadas por mensagem de B** (2 setas × 2 passadas).
**Verde DEPOIS:** `cursores-do-registro` **66/66** (52 + 14 novos; 2 dos 52 foram ajustados, ver seção 1).

Casos novos (todos em `tests/unit/cursores-do-registro.test.ts`, bloco "o ponto de cada seta é guardado por âncora dentro de UM tique"; espião = `vi.spyOn` no `pontoDaAncora` do módulo, 1 chamada = 1 cálculo de verdade):
1. duas setas, só B muda no tique: 1 cálculo (B), 0 para C; C no mesmo lugar; voltar a âncora já calculada do tique = 0.
1b. mesma âncora de novo: 0 cálculos.
1c. o `null` também é guardado (campo que não existe na tela de quem recebe).
2. tique novo (relógio de 250 ms, `scroll`, `resize`) recalcula as duas.
2b. o `ResizeObserver` também.
3. a âncora de C muda: só C recalcula.
4. scope trocado: o render que já lê o scope novo (guarda do `Map`) + o render do efeito `scopeEl` = 4 chamadas, todas com o scope novo.
5. `dx` ou `dy` diferente = outra entrada; (dx 1, dy 23) × (dx 12, dy 3) não se emendam na chave.
6. teto: com `MAX_PONTOS_DO_TIQUE` âncoras tudo cabe (0 no render seguinte); com +1 o `Map` limpa e o render seguinte calcula `teto + 1` de novo; as setas todas desenhadas.
7. regra 6: a seta recalculada some atrás do modal, a guardada fica até o tique, e o tique a refaz (`elementFromPoint` 1 vez no render, +2 no tique).
8. entrada malformada (5 formas) passa pelo `pontoDaAncora` a cada render, sem lançar e sem guardar.
9. StrictMode (React 19, `useMemo` reaproveitado na 2ª passada): mensagem de B = **1** cálculo, tique = **2**.
10. a seta que some e volta com a mesma âncora é calculada de novo, na posição de agora (prova as deps `temCursores`/`canal`).
11. o preço assumido: duplicado no meio do tique esconde a seta guardada só no tique seguinte.

**Mutações (cada uma desfeita; o arquivo voltou idêntico — `diff` limpo):** 6 de 6 mortas por exatamente 1 teste cada: sem a guarda do scope → teste 4; sem o teto → 6; sem `temCursores`/`canal` nas deps → 10; chave sem separador → 5; `null` não guardado (`if (visto)`) → 1c; malformada guardada → 8.

**Os outros arquivos (um por vez, caminho literal, `DATABASE_URL` local):** `colab-ancora-dom` **129**, `cursores-do-registro-telas` **33**, `realtime-canais-drift` **19**, `ui-padroes-antidrift` **8**, `mural-cursores` **27**, `use-cursores-ao-vivo` **38**: todos verdes e não tocados.

## 5. Build, tipos, lint
- `npm run build`: saída **0**, "✓ built in 28.75s". `npx tsc --noEmit 2>&1 | grep TS2304`: vazio (contagem 0); nenhum erro de tipo em `ancora-dom`, `CursoresDoRegistro` nem no teste.
- ESLint nos 2 arquivos de `src`: **nenhum erro de `react-hooks`**; só `prettier/prettier` (padrão de linhas largas do arquivo, já era assim: 37 → 49 avisos) e o `no-control-regex` que já existia em `ancora-dom.ts:57`. Não formatei (reescreveria o arquivo inteiro).

## 6. EFEITO ESPERADO (com a conta; ESTIMATIVA, não medida)
Base medida na 8c da tentativa 2 (`tentativa-2-medida.md`): A recebe **15,78 mensagens/s** (B e C, ~8/s cada, cada uma muda a âncora de UMA das duas); 2 setas; tique de reposição ≈ **4/s** (relógio de 250 ms); StrictMode de dev (2 passadas do filho); `elementFromPoint` medido **77,7/s**. Cada `pontoDaAncora` que chega ao fim faz 1 `elementFromPoint`, então ele é o contador de cálculos.
- **Dev, ANTES:** (15,78 msg × 2 setas × 2 passadas) + (4 tiques × 2 setas × 2 passadas) = 63,1 + 16 = **~79 cálculos/s** (medido 77,7 ✓).
- **Dev, DEPOIS:** msg: 1ª passada calcula só a seta que mudou, a 2ª acha o `Map` cheio = 15,78 × 1 = 15,8; tique: 4 × 2 setas × 1 = 8 → **~24 cálculos/s** (−70 %). O teste 9 fixa "1 por mensagem, 2 por tique" em dev.
- **Produção, ANTES:** (15,78 × 2) + (4 × 2) = **~39,6 /s**.
- **Produção, DEPOIS:** 15,78 × 1 + 4 × 2 = **~23,8 /s** (−40 %). Os tiques continuam recalculando as 2 setas.
- **O ganho medido em dev EXAGERA o de produção**: a base de dev paga 4 por mensagem (2 setas × 2 passadas), a de produção 2; depois, as duas ficam em 1. O mesmo número final (~24/s) em dev e em produção, e por isso o efeito percentual é −70 % em dev e −40 % em produção.
- **O que NÃO muda:** `querySelectorAll('[data-colab-path]')/s` em quem recebe fica ≈ **17,9/s** (medido na tentativa 2): cada render de mensagem ainda monta 1 índice (agora para 1 seta só) e cada tique também. O ganho se limita à parte de `pontoDaAncora` que não é índice (`elementFromPoint`, `getComputedStyle` ~998/s e `getBoundingClientRect` ~299/s, que devem cair na mesma proporção: ~ −70 % em dev).
- **ms/s esperado na 8c (delta, mediana de 3):** na tentativa 2, perfil: o resolver caiu 31,6 ms/s (Profiler ligado) e o delta sem Profiler caiu 15,9, ou seja, ~50 % de repasse. Se `pontoDaAncora` (33,6 ms/s com Profiler, quase todo `elementFromPoint`) cai ~69 %, são ~ −23 com Profiler, ~ **−11 a −12 sem**: de +85,8 para algo perto de **+74** (faixa plausível +68 a +80, ruído ±10). **Está colado na linha de ≤ +75: pode passar ou não.** Não prometo; só a medida diz. Se não passar, a regra de parada de `melhoria-peso.md` vale (melhor variante medida aceita, sem 3b).
- A ideia do revisor da tentativa 2 (montar o índice só a partir da 2ª seta de campo, ou não montar quando a mensagem só traz 1 seta a calcular) fica **mais relevante** agora (cada render monta 1 índice para 1 seta), mas é uma SEGUNDA ideia e está fora desta tentativa.

## 7. Não verificado
- **Nada medido** (nem tempo nem contagem em navegador); nenhum servidor subido; 5190/5173/5191 e 5199 não tocadas; nada meu rodando no fim.
- O comportamento do StrictMode vem de teste (React 19 reaproveita `useMemo` na 2ª passada) e bate com os 77,7 medidos; não medi em navegador.
- Aba escondida (sem `requestAnimationFrame`): descrito, não testado.
- Não rodei lint formatador (`--fix`).

## 8. Para quem revisa (foco sugerido)
1. A troca das 6 linhas de 2 testes da tentativa 2 (seção 1): o contrato mudou, o teste novo (11) e o 7 o fixam; a troca preservou o que cada teste verificava?
2. `temCursores` e `canal` nas deps: acréscimo meu, fora do brief; remover reabre o furo do teste 10 (o `Map` velho depois de a seta sumir e voltar).
3. O preço: dentro de um tique de reposição (no máximo 250 ms, ou até o próximo scroll/resize), a seta de quem NÃO mandou mensagem (C) reaproveita o ponto já conferido; depois de um duplicado ou de um modal que surge, ela só some no tique seguinte. A seta de C é desenhada num lugar que foi certo até o instante da mudança, e por isso pode ficar até 250 ms sobre o que agora é OUTRO campo (seção que abre acima sem disparar scroll/resize, ou modal que surge), o mesmo limite que já valia antes para a seta sem mensagem. Todo cálculo NOVO confere a regra 6 (nada por cima). (Corrigido na rodada da ficha, 28/dez: o texto anterior dizia "nunca num campo errado", o que prometia demais; M2 de `tentativa-3-review.md`.)
4. O `Map` é compartilhado pelas 2 passadas do StrictMode e por qualquer render do mesmo tique: nada nele depende de estado de render.
5. `Ponto` guardado é devolvido por referência (nada o muda: `CursoresAoVivo` só lê `x`/`y`).
