# Tentativa 3 (a ÚLTIMA do orçamento): quem recebe resolve só a seta que mudou

Pasta: `.superpowers/sdd/2026-12-27-setas-ao-vivo-telas/` (worktree `deploy-e`, branch `deploy-e/integra`). Você CONSTRÓI. Não mede: a medida é de outro agente. Não despache agentes.

## Leia antes
- `melhoria-peso.md`: restrições duras, linha de aprovação, regra de parada.
- `tentativa-2-report.md` e `tentativa-2-review.md`: o índice por render, que fica.
- `src/components/shared/CursoresDoRegistro.tsx`: o `resolver` e a reposição.
- `src/lib/colab/ancora-dom.ts`: as regras 1 a 11 do cabeçalho, sobretudo a 6 (`elementFromPoint`).

## Hipótese (uma ideia só)
Hoje uma mensagem de B muda `cursores` e o `CursoresAoVivo` (memo) chama o `resolver` para TODAS as setas, então a seta de C é recalculada sem que nada dela tenha mudado. O `resolver` só troca de identidade a cada tique de reposição (`reposicao`: relógio de 250 ms, `scroll`, `resize` e `ResizeObserver`, juntados num `requestAnimationFrame`) e quando o `scopeEl` troca.

Ideia: dentro de UM tique, guardar o resultado do `resolver` por âncora, com a chave `chave + dx + dy`, num `Map` criado junto com o `resolver`. A mesma âncora no mesmo tique devolve o mesmo ponto, ou o mesmo `null`. Âncora nova, ou novo tique, calcula de novo com tudo o que existe hoje: o índice da tentativa 2, `pontoDaAncora` e a regra 6.

## Por que não piora a garantia (escreva isso no comentário do código)
O ponto de C já pode ficar parado até o próximo tique hoje, quando ninguém manda mensagem. A garantia de hoje é "refeito no máximo em 250 ms, e na hora em rolagem, resize e mudança de tamanho do scope". Continua a mesma. O que se perde é a revisão de carona que a mensagem de B dava à seta de C. Essa revisão nunca foi garantida.

Diga isso no relatório como mudança DELIBERADA da restrição "nenhum dado de render anterior decide onde a seta aparece". O dado agora pode vir de um render anterior DO MESMO tique, nunca de um tique anterior. O Opus vai julgar.

## Restrições
- `elementFromPoint` / regra 6 continua sendo conferido a cada cálculo novo. Nunca guarde só a resposta dele separada do ponto.
- Não mude `useCursoresAoVivo.ts`, `CursoresAoVivo.tsx`, `src/lib/mural/*`, `ColabPresenceOverlay.tsx`, nem o código de quem ENVIA. Sem banco.
- O `Map` vive no máximo 1 tique: um novo a cada identidade nova do `resolver`. Nunca em estado de módulo. Ele tem teto de tamanho, porque as âncoras vêm da rede: um número pequeno de entradas, e ao passar dele, limpa.
- Entrada malformada, aquela que hoje não chega ao `pontoDaAncora` com índice, continua como hoje. Não guarde nada que dependa de `a` não ser string.
- Testes originais intactos; `git diff --numstat` dos arquivos de teste com 0 linhas removidas.

## Testes novos (escreva antes, veja falhar)
Em `tests/unit/cursores-do-registro.test.ts`:
1. Duas setas, só a âncora de B muda dentro do mesmo tique: `pontoDaAncora`, ou um espião do cálculo, roda 1 vez para B e 0 para C.
2. Um tique novo recalcula as duas.
3. A âncora de C muda: recalcula C.
4. Um scope trocado recalcula.
5. Âncora igual com `dx` diferente é outra entrada.
6. O teto do `Map` é respeitado.

## Efeito esperado (escreva no relatório, com conta)
Em produção: na 8c, ~15,8 mensagens/s, cada uma recalculando 2 setas, passam a recalcular 1. Os tiques continuam recalculando as 2.

Em dev, o StrictMode faz a 2ª passada achar o `Map` cheio. O ganho medido em dev vai EXAGERAR o de produção. Dê os dois números esperados: chamadas de `pontoDaAncora`/s em dev e em produção, antes e depois.

## Entrega
- `npm run build` com saída 0. `npx tsc --noEmit 2>&1 | grep TS2304` vazio.
- Vitest só com caminho literal e `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`, um arquivo por vez:
  - `tests/unit/colab-ancora-dom.test.ts`
  - `tests/unit/cursores-do-registro.test.ts`
  - `tests/unit/cursores-do-registro-telas.test.ts`
  - `tests/unit/realtime-canais-drift.test.ts`
  - `tests/unit/ui-padroes-antidrift.test.ts`
  - os de `mural-cursores` e `use-cursores-ao-vivo` (`ls tests/unit | grep -E "mural-cursores|use-cursores"`).
- Commit: `git add -- <arq> && git commit --only -m "perf(setas-e): ..." -- <arq>`, com rodapé `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Nunca stash, `add -A`, reset, amend ou push.
- Relatório `tentativa-3-report.md`, commitado com `git add -f`. Não toque em `melhoria-peso.md` nem em `progress.md`.
- Nunca toque nas portas 5190/5173/5191. Não suba servidor. Não use `/tmp/dburl.txt` nem `~/.sistrama/`.
- Para o coordenador: status, hashes, uma linha de testes, preocupações.
