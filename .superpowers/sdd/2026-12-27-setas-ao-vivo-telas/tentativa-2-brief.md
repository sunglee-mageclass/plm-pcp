# Tentativa 2 — indice de quem RECEBE, montado 1 vez por render e dividido por todas as setas

Hipotese (escrita antes): em 8c (quem recebe; +101,7 ms/s), `pontoDaAncora` e 71% do tempo e, dentro dele, `campoDoPath` 37% (querySelectorAll de 1.108 nos por SETA por render; ~78 chamadas/s em dev por causa do StrictMode). Montando o indice do scope UMA vez por render e dividindo por todas as setas, a varredura cai de N por render para 1 por render. Leia melhoria-peso.md (linha: 8c <= +75 ms/s), perfil-report.md e tentativa-1b-report.md (o indice de quem envia ja existe: reaproveite a montagem `montarIndice`/AMBIGUO).

## Fazer
- `src/lib/colab/ancora-dom.ts`: `pontoDaAncora(scope, a, indice?)` ganha um 3o argumento OPCIONAL (o indice ja montado, tipo exportado ex. `IndiceCampos = Map<string, Element | typeof AMBIGUO>`; exporte tambem `indiceDosCampos(scope): IndiceCampos | null` que usa a MESMA montagem do envio, com try/catch → null). Sem o argumento: comportamento IDENTICO ao de hoje (campoDoPath). Com o argumento: a busca do campo usa o indice (AMBIGUO ou ausente → null, como "0 ou 2+ elementos" hoje) e ainda confere `scope.contains(el)` e `el.getAttribute(ATRIBUTO) === path`. Todo o resto (faixas, area, recorte, elementFromPoint, contains, controle, RE_TELA) roda como hoje. `pontoDaAncora` continua NUNCA lancando.
- `src/components/shared/CursoresDoRegistro.tsx`: o `resolver` monta o indice NA PRIMEIRA chamada de cada passada de render e o reaproveita nas setas seguintes da MESMA passada sincrona; ao montar, agenda `queueMicrotask(() => indice = null)` (ou equivalente) para que a proxima passada monte de novo. O indice NUNCA sobrevive entre renders (cada mensagem recebida, cada reposicao: indice novo). Guarde a variavel num ref do componente; nada em estado de modulo. Se `indiceDosCampos` devolver null, chame `pontoDaAncora` sem indice (comportamento de hoje).
- Quem ENVIA nao muda.

## Testes (TDD; so ACRESCENTAR; os originais de colab-ancora-dom e cursores-do-registro nao mudam)
ancora-dom: (1) com indice, pontoDaAncora nao chama querySelectorAll; (2) AMBIGUO → null; (3) path ausente → null; (4) elemento do indice que saiu do scope ou mudou de path → null; (5) mesmo resultado (ponto igual) com e sem indice em 3 ancoras de campo validas e 1 de contêiner; (6) indiceDosCampos com scope que lanca → null.
CursoresDoRegistro: (7) com 3 setas de campo no mesmo render, querySelectorAll do scope roda 1 vez (espiao); (8) no render seguinte (nova mensagem / reposicao) roda de novo (indice nao reaproveitado entre renders); (9) duplicado acrescentado entre 2 renders → a seta daquele path some no 2o render.

## Regras
- Vitest so caminho literal + DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres, um arquivo por vez, sem laco de shell. Rode: colab-ancora-dom, cursores-do-registro, cursores-do-registro-telas, realtime-canais-drift, ui-padroes-antidrift.
- Build + `npx tsc --noEmit 2>&1 | grep TS2304` vazio antes do commit.
- Nao mude useCursoresAoVivo.ts, CursoresAoVivo.tsx, src/lib/mural/*, ColabPresenceOverlay.tsx. NAO meça. Nao suba aplicacao. Nao toque as portas 5190, 5173, 5191.
- Uma revisao Opus da tentativa 1b roda em paralelo, so leitura: nao mexa no codigo de quem ENVIA (ancoraDoPonteiro, CacheEnvio); se precisar refatorar a montagem compartilhada, mantenha o comportamento identico e diga no relatorio.
- Commit: `perf(setas-e): quem recebe monta o indice dos campos 1 vez por render para todas as setas`, rodape Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Relatorio tentativa-2-report.md (git add -f, commit proprio, de primeira).
