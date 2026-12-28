# Tentativa 1 — cache de quem ENVIA (ajuste (a) da revisao da Tarefa 2)

Hipotese (escrita antes): em 9c, `campoDoPath` (querySelectorAll de 1.108 nos + getAttribute em todos) roda 60x/s so para conferir que o campo sob o ponteiro e UNICO; guardando essa conferencia por (elemento, path) por ~250 ms, o JS de quem envia cai de ~34 ms/s para perto de zero. Leia melhoria-peso.md (linha de base, restricoes, linha de aprovacao) e perfil-report.md.

## Fazer
- `src/lib/colab/ancora-dom.ts`: `ancoraDoPonteiro(scope, alvo, x, y, cache?)` ganha um 5o argumento OPCIONAL, um objeto de cache de quem envia (tipo exportado, ex. `CacheEnvio = { el: Element | null; path: string | null; ate: number }`; e uma funcao `criarCacheEnvio()`). Sem o argumento, o comportamento e IDENTICO ao de hoje (os 101 testes de colab-ancora-dom passam SEM mudanca: essa e a prova das restricoes duras).
  - Com cache: se o candidato (o mesmo elemento) e o mesmo path ja foram conferidos como unicos e `performance.now() < ate`, pula `campoDoPath` e usa o candidato (ainda confere `scope.contains(candidato)` e `getAttribute(ATRIBUTO) === path`); senao chama `campoDoPath` como hoje e, se for unico, grava `{el, path, ate: agora + 250}`; se NAO for unico, zera o cache (nunca guarda "nao unico" como unico).
  - Todo o resto do calculo (fracao dx/dy, sticky/rolagem, recorte, faixas, MAX_CHAVE, PREFIXOS_PATH_SEM_ANCORA, controle) roda a CADA chamada, como hoje. So a checagem de unicidade e guardada.
  - Constante `RECHECA_UNICO_MS = 250` com comentario: quem RECEBE confere a unicidade sozinho a cada render (regra 6), entao um duplicado que aparece dentro dos 250 ms faz a seta SUMIR no outro lado, nunca cair em lugar errado.
  - O cache NUNCA fica em estado de modulo.
- `src/components/shared/CursoresDoRegistro.tsx`: cria o cache dentro do efeito "o meu ponteiro" (`criarCacheEnvio()`), passa a `ancoraDoPonteiro` no `calcular`, e o zera em aoSair/aoRolar/limpeza.
- Quem RECEBE (`pontoDaAncora`) NAO muda nesta tentativa.

## Testes (TDD, em tests/unit/colab-ancora-dom.test.ts — so ACRESCENTAR casos; nao mudar os existentes)
1. com cache, 2a chamada no mesmo campo dentro de 250 ms nao chama querySelectorAll (espiao em `scope.querySelectorAll`), e devolve a mesma chave `c:` com a fracao NOVA do novo ponto;
2. depois de 250 ms (relogio falso com performance), confere de novo (querySelectorAll chamado);
3. trocar de candidato (outro campo) confere de novo na hora;
4. campo NAO unico (2 com o mesmo path): com cache, volta contêiner e o cache fica vazio (a chamada seguinte confere de novo);
5. duplicado ACRESCENTADO depois de o cache gravar, dentro dos 250 ms: quem envia ainda manda `c:path` (aceito), e `pontoDaAncora` do lado de quem recebe, com o duplicado no DOM, devolve null (prova de que nunca cai em lugar errado);
6. path do candidato mudou (setAttribute) dentro dos 250 ms: confere de novo;
7. candidato removido do scope dentro dos 250 ms: nao usa o cache (contains falso) → contêiner ou null como hoje;
8. sem o 5o argumento: querySelectorAll chamado em toda chamada (comportamento de hoje).
E em tests/unit/cursores-do-registro.test.ts: o componente passa o mesmo cache em quadros seguidos (espiao/mok de ancoraDoPonteiro recebe o mesmo objeto) e o cache e zerado no aoSair/aoRolar.

## Regras
- Vitest so caminho literal + DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres, um arquivo por vez. Rode: colab-ancora-dom, cursores-do-registro, cursores-do-registro-telas, realtime-canais-drift, ui-padroes-antidrift.
- Build + `npx tsc --noEmit 2>&1 | grep TS2304` vazio antes do commit.
- Nao mude useCursoresAoVivo.ts, CursoresAoVivo.tsx, src/lib/mural/*, ColabPresenceOverlay.tsx.
- NAO meça (a medida e feita por outro agente). NAO suba aplicacao. Nao toque as portas 5190, 5173, 5191.
- Commit: `git add -- <arqs> && git commit --only -m "perf(setas-e): quem envia guarda a conferencia de campo unico por 250 ms" -- <arqs>`, rodape Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Relatorio em tentativa-1-report.md (git add -f, commit proprio, de primeira).
