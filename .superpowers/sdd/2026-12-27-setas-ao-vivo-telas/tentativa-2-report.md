# Tentativa 2 — índice de quem RECEBE (relatório do construtor)

Status: **CONCLUÍDA e commitada** (construção; NÃO medida: a medida é de outro agente). Branch `deploy-e/integra`.

## Commits
- `887350c6` perf(setas-e): quem recebe monta o indice dos campos 1 vez por render para todas as setas (4 arquivos: +345 −11).
- (este relatório: commit próprio "docs(setas-e): relatorio da tentativa 2")

## O que mudou
- `src/lib/colab/ancora-dom.ts`
  - `pontoDaAncora(scope, a, indice?: IndiceCampos | null)`: 3º argumento opcional. Sem ele (ou `null`): `campoDoPath`, como hoje. Com ele: `campoDoIndice(scope, indice, path)`, uma consulta ao `Map` sem varrer o scope. Ausente ou AMBIGUO = `null`; o elemento achado ainda tem de passar `el !== scope`, `scope.contains(el)` e `el.getAttribute("data-colab-path") === path`, senão `null`. O resto (faixas, caixa, recorte, `elementFromPoint`, contêiner, `RE_TELA`, `try/catch` externo) é o mesmo código. A variável `campo` passou de `HTMLElement | null` para `Element | null` (só tipo; os usos aceitam `Element`).
  - Exportados: `type IndiceCampos` (alias de `IndiceDeCampos`, que continua interno) e `indiceDosCampos(scope): IndiceCampos | null` = `montarIndice(scope, criarCacheEnvio(), 0)` dentro de `try/catch`. Ou seja, usa a MESMA montagem do envio (seletor fixo `[data-colab-path]`, 1º elemento ou AMBIGUO, `Map` novo, `null` se o DOM lança), com um `CacheEnvio` descartável.
  - **Código de quem ENVIA: nenhuma linha de código alterada** (`montarIndice`, `ehCampoUnico`, `ancoraDoPonteiro`, `criarCacheEnvio`, `zerarCacheEnvio` intocados). Só COMENTÁRIOS: regra 10 do cabeçalho (a frase "Quem RECEBE NÃO usa índice" agora remete às regras 4 e 11), JSDoc de `RECHECA_UNICO_MS` (mesma ideia) e a regra 11 nova (receptor). A diff tem uma linha de tipo nova (`export type IndiceCampos`) ao lado do alias do envio.
- `src/components/shared/CursoresDoRegistro.tsx`
  - O `resolver` só monta o índice quando a âncora é de CAMPO (`chave` começa com `c:`); âncora de contêiner chama `pontoDaAncora(scope, a)` como hoje (nenhuma varredura). `typeof a?.chave !== "string"` também cai nesse caminho (o resolver roda no render, fora do `try/catch` do `pontoDaAncora`).
  - 1ª seta de campo da passada: `indiceDosCampos(scope)`; guarda `{ scope, indice }` num `useRef` do componente (nada em estado de módulo); as demais setas da mesma passada o reaproveitam. Se `indiceDosCampos` devolve `null`: `pontoDaAncora(scope, a)` sem índice (comportamento de hoje; a próxima seta tenta montar de novo).
  - Só reaproveita se o scope guardado é o `scopeRef.current` de AGORA (troca de elemento = índice novo).
  - O índice morre de DUAS formas: (1) `useEffect(() => { indiceRef.current = null; })` sem lista de dependências (depois de todo commit; o React descarrega efeitos pendentes antes de qualquer render seguinte); (2) `queueMicrotask` (ou `Promise.resolve().then`) agendado ao montar, que só zera se o índice ainda for aquele.
  - `CursoresAoVivo.tsx`, `useCursoresAoVivo.ts`, `src/lib/mural/*`, `ColabPresenceOverlay.tsx`: não tocados. Nenhum banco.

## Três leituras deliberadas do brief (para o revisor Opus)
1. **Invalidação extra além da microtarefa.** O brief pede `queueMicrotask(() => indice = null)` "ou equivalente". Só a microtarefa não basta: o teste de `CursoresDoRegistro` renderiza por `act()` síncrono e nenhuma microtarefa roda entre dois `definirEstado`; o mesmo vale no app para um 2º render na mesma tarefa (o re-render do `setScopeEl`, por exemplo). **Prova:** com o efeito sem lista desligado (só a microtarefa), 3 testes falham: os 2 novos (render seguinte monta de novo; duplicado entre 2 renders) E um teste ORIGINAL ("campo que não está na tela de quem recebe: a seta não é desenhada"), porque herdaria o índice do render anterior. Voltei o efeito e rodei de novo: tudo verde. A microtarefa ficou como cinto (render que não chega a commitar, interrompido ou descartado, não deixa índice para o próximo); **ela não tem teste próprio** (um teste síncrono não a enxerga).
2. **Índice amarrado ao scope.** `{ scope, indice }`: só vale se o scope é o `scopeRef.current` do momento da chamada.
3. **Montagem preguiçosa só para âncora de campo.** Uma rajada só de contêiner não paga varredura (hoje também não paga).

## Testes (TDD: os casos novos falharam ANTES do código)
Vermelho antes do código (um arquivo por vez): `colab-ancora-dom` **9 falhas** de 129 (os 120 anteriores passaram; os 9 novos falharam por `indiceDosCampos is not a function` ou pelo `null` que o índice ainda não produzia); `cursores-do-registro` **5 falhas** de 52 (47 passaram). Entre os 6 casos novos de componente, **1 passou por natureza** (scope que troca de elemento: caracterização) e no caso do duplicado só as contagens de varredura estavam vermelhas (o sumiço da seta já valia sem índice: é caracterização do comportamento a preservar).
Verdes depois, um arquivo por vez, caminho literal, `DATABASE_URL` local, sem laço: `colab-ancora-dom` **129**, `cursores-do-registro` **52**, `cursores-do-registro-telas` **33**, `realtime-canais-drift` **19**, `ui-padroes-antidrift` **8**; também `mural-cursores` 27 e `use-cursores-ao-vivo` 38 (arquivos não tocados).
**Os originais não mudam:** `git diff --numstat HEAD` nos dois arquivos de teste = 180/0 e 102/0 (0 linhas removidas). Acrescentei só uma linha de import nova (`indiceDosCampos`, `IndiceCampos`) e dois blocos `describe` no fim.

Casos novos: ancora-dom 1 (com índice, 0 `querySelectorAll`; sem, 1 por chamada) · 2 (AMBIGUO → `null`; sem varrer; tirado o duplicado, SEM índice desenha e o índice velho continua `null`) · 3 (path ausente; campo que surgiu depois do índice) · 4a (removido; levado a outro scope; controle antes de sair) · 4b (`setAttribute` de outro path; nó trocado por outro com o mesmo path) · 5 (mesmo ponto com e sem índice, 3 de campo + 1 de contêiner; `null` no lugar do índice = sem índice) · 5b (faixa, chave malformada/controle/201 caracteres, caixa fechada, `elementFromPoint` fora/dentro do scope, cada um com controle) · 6 (`indiceDosCampos`: seletor fixo, `Map` com 4 entradas, path `a"]b`, scope que lança → `null`, scope vazio → `Map` vazio) · 7 (índice hostil que lança ou que não é `Map` → `null`, nunca lança). Componente: 3 setas no mesmo render = 1 varredura · render seguinte (mensagem, relógio de 250 ms, `scroll`) = +1 cada · duplicado acrescentado entre 2 renders → a seta do path some, as outras ficam, e volta quando o duplicado sai · só contêiner = 0 varreduras (com 1 de campo no meio = 1) · montar o índice falha uma vez → a seta desenha no ponto certo (2 varreduras) · scope trocado resolve no scope novo.

## Build e tipos
`npm run build`: saída 0, "✓ built in 21.90s". `npx tsc --noEmit 2>&1 | grep TS2304`: vazio (contagem 0); nenhum erro de tipo em `ancora-dom` nem `CursoresDoRegistro`. Não rodei lint.

## Não verificado
- **Nada medido** (nem tempo nem contagem em navegador); nenhuma aplicação nem navegador subidos; 5190/5173/5191 não tocadas; nada meu rodando no fim.
- A microtarefa não é observável nos testes (ver acima). A reconferência `el === scope` do `campoDoIndice` não tem caso próprio (o índice do `querySelectorAll` nunca contém o scope).
- Não rodei checagem de mutação além da do efeito sem lista.

## Preocupações para quem mede / revisa
1. **O ganho esperado na 8c é moderado; pode não chegar a ≤ +75 ms/s.** No perfil, a 8c tem 2 setas (B e C): a varredura cai de 2 por render para 1 (−50 % em produção), e em dev, com o StrictMode, de 4 (2 setas × 2 passagens) para 1, porque a 2ª passagem do render reaproveita o índice (nada acontece entre as duas). O perfil atribuía ~45 ms/s a `campoDoPath` na 8c: espero cortar algo entre ~15 e ~33 ms/s dos +101,7 (estimativa, não medida), perto da linha de +75. `elementFromPoint` (30 %, 36 ms/s) e o React ficam como estavam: é a hipótese da tentativa 3, se a medida mostrar que passou da linha.
2. **Com UMA seta por render o custo pode subir um pouco:** montar o `Map` (1.108 `set`) custa mais que o laço do `campoDoPath`, que só lê o atributo. Esperado pequeno frente aos ~400–600 µs da varredura; só a medida diz.
3. **Cada commit do `CursoresDoRegistro` roda o efeito de zerar** (trivial) e o relógio de 250 ms, o `scroll` e cada mensagem montam 1 índice (≈ 20 varreduras/s na 8c).
4. **Retenção:** o `Map` guarda referência forte a até ~1.108 elementos do fim do render até o próximo commit/microtarefa. Desprezível.
5. Há uma modificação **não commitada** de `melhoria-peso.md` na worktree que não é minha (a tabela de tentativas, linha da tentativa 2, ainda diz PENDENTE); não toquei nem commitei.
6. A medida a fazer é a congelada: 8c com `medida-perfil.mjs` (delta sem Profiler), mais 6c (≤ 4 ms/quadro, 0 tarefas > 50 ms) e, para conferir a hipótese, a contagem de `querySelectorAll` por segundo em quem RECEBE.
