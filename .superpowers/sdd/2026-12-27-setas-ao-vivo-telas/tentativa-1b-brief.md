# Tentativa 1b — indice de quem ENVIA (substitui o cache de 1 entrada da tentativa 1)

Hipotese (escrita antes): na varredura congelada o ponteiro troca de campo a cada ~2 quadros, entao o cache de 1 entrada (tentativa 1, 2088992f) so cortou querySelectorAll de 60 para 38/s (9c +63 ms/s; linha <= +55). Um INDICE do scope inteiro, feito numa varredura so e valido por 250 ms, responde "este path e unico?" em O(1) para QUALQUER campo, cortando querySelectorAll para <= ~4/s. Leia melhoria-peso.md, tentativa-1-report.md e tentativa-1-medida.md.

## Fazer (src/lib/colab/ancora-dom.ts e src/components/shared/CursoresDoRegistro.tsx)
- Trocar a estrutura do cache de quem envia (mantendo o 5o argumento OPCIONAL de `ancoraDoPonteiro` e os nomes `CacheEnvio`/`criarCacheEnvio`/`zerarCacheEnvio`/`RECHECA_UNICO_MS` se der; se mudar nome, diga) por: `{ scope: HTMLElement | null; mapa: Map<string, Element | typeof AMBIGUO> | null; ate: number }`.
  - Montagem: UMA chamada `scope.querySelectorAll("[data-colab-path]")` e, para cada elemento, `getAttribute`: primeiro elemento do path → guarda o elemento; segundo → marca AMBIGUO (simbolo/constante interna). O path NUNCA entra em seletor CSS (a busca continua por igualdade de atributo).
  - Validade: so se `cache.scope === scope` e `performance.now() < ate`; senao remonta e grava `ate = agora + RECHECA_UNICO_MS`.
  - Consulta para o candidato: `mapa.get(path)` tem de ser EXATAMENTE o candidato (nao AMBIGUO, nao outro elemento) e ainda `scope.contains(candidato)` e `candidato.getAttribute(ATRIBUTO) === path` (o elemento pode ter mudado de path ou saido). Se o mapa diz outro elemento ou nada (elemento NOVO que nao estava no indice), REMONTE o indice na hora uma vez e consulte de novo (nunca aceite um candidato que o indice nao conhece). AMBIGUO → contêiner (como hoje).
  - Sem o 5o argumento: comportamento IDENTICO ao de hoje (campoDoPath a cada chamada). Os 101 testes originais de colab-ancora-dom passam sem mudanca.
  - Quem RECEBE (`pontoDaAncora`) NAO muda.
  - Comentario: quem recebe confere a unicidade sozinho a cada render (regra 6); um duplicado que aparece dentro dos 250 ms faz a seta SUMIR do outro lado, nunca cair em lugar errado.
- Testes da tentativa 1 que dependem da estrutura de 1 entrada: ADAPTE para a nova (diga quais mudaram e por que no relatorio); os 101 originais nao mudam. Casos obrigatorios (TDD, falhar antes):
  1. varrer 8 campos diferentes dentro de 250 ms com o mesmo cache: querySelectorAll chamado 1 vez so;
  2. depois de 250 ms: chamado de novo;
  3. duplicado no DOM ANTES de montar: AMBIGUO → contêiner;
  4. duplicado ACRESCENTADO depois de montar, dentro dos 250 ms: quem envia ainda manda `c:path` (aceito) e `pontoDaAncora` com o duplicado devolve null;
  5. campo NOVO (nao estava no indice) dentro dos 250 ms: remonta na hora e ancora nele (se unico);
  6. path do candidato mudou (setAttribute) dentro dos 250 ms: nao usa a entrada velha;
  7. candidato removido: nao usa a entrada;
  8. outro scope com o mesmo cache: remonta;
  9. sem o 5o argumento: querySelectorAll a cada chamada.
- CursoresDoRegistro: igual a tentativa 1 (um cache por efeito; zerado em aoSair, aoRolar e limpeza).

## Regras
- Vitest so caminho literal + DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres, um arquivo por vez, SEM laco de shell e sem script de mutacao fora do vitest. Rode: colab-ancora-dom, cursores-do-registro, cursores-do-registro-telas, realtime-canais-drift, ui-padroes-antidrift.
- Build + `npx tsc --noEmit 2>&1 | grep TS2304` vazio antes do commit.
- Nao mude useCursoresAoVivo.ts, CursoresAoVivo.tsx, src/lib/mural/*, ColabPresenceOverlay.tsx. NAO meça. Nao suba aplicacao. Nao toque as portas 5190, 5173, 5191.
- Commit: `perf(setas-e): quem envia usa um indice dos campos do scope, refeito a cada 250 ms`, rodape Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>. Relatorio tentativa-1b-report.md (git add -f, commit proprio, de primeira).
