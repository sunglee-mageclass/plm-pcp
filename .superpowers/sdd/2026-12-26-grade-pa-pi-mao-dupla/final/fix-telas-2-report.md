# Correção residual da onda (d) — Explosão + 1 teste — relatório

Status: **DONE_WITH_CONCERNS** (as ressalvas são os itens 1 e 5; os itens 2-4 são só registro). Base FIX_BASE 4b0fc556, branch deploy-e/integra.

| Item | Commit | Teste (todos provados VERMELHOS por mutação, arquivo restaurado e conferido com `cmp`) |
|---|---|---|
| I-A `grade-comprado-oc-render.test.ts:270` espera "uma das cores" (+ `not /Cor \d/`) | 7249e8e7 | o próprio teste; os 13 arquivos do `grep` (3 códigos + "Cor 1") ficam verdes |
| I-B clique duplo no Confirmar com a releitura no ar: `ev.preventDefault()` ANTES do `return` | ae67488b | 2 testes "I-B" (2 cliques no mesmo instante, releitura segurada: janela segue aberta, 0 gravação antes, 1 depois; e Cancelar depois: 0) + guarda de estrutura em `manual-baixa-salvar-explosao` |
| m-1 `!gradeCardPronta`: o Confirmar relê TAMBÉM a planejada (`fetchQuery` na mesma chave); falhou = "Não foi possível conferir a grade do card." (não "mudou") | ae67488b | "m-1 (a)" (planejada segue falhando: só o aviso de não conferiu, 0 gravação) e "m-1 (b)" (volta: a janela passa a mostrar a diferença e o próximo Confirmar manda) |
| m-2 `retry: 1` na leitura do card (`explosao-grade-card`) e na releitura da planejada do Confirmar; janela mostra "Conferindo a grade do card…" com o botão desabilitado | ae67488b | "m-2" ×3: texto+botão desabilitado; falha termina e solta o botão; UMA falha só é recuperada pela 2ª tentativa |

Mutações (5): sem `preventDefault` → 3 vermelhos (2 I-B + guarda); `relerPlanejada=false` → m-1 (a)(b); sem `retry:1` do card → 5 vermelhos; sem texto/`disabled` → 2 m-2; sem `retry:1` da planejada → m-1 (b).

## Decisões e ressalvas
1. **`retry: 1` da planejada NÃO foi posto no `useQuery` de `explosao-cad-grades`.** Foi a 1ª tentativa e quebrou `_fix_hidratacao/camada-c4-explosao-f6a.test.ts` ("cad_grades falha…", teste de CARGA DA TELA: `falhar("cad_grades",1)` passa a ser recuperada). Voltei atrás: a planejada é relida no Confirmar por `qc.fetchQuery({…, retry: 1})` na mesma chave (a tela vê o dado novo e o erro no mesmo cache), e a carga da tela segue com o padrão. Só `explosao-grade-card` ganhou `retry: 1` no `useQuery` (por consequência, a carga inicial dele também). `router.tsx` intacto.
2. Os testes que simulavam 1 falha do card (T12-e (b), (b2), "a releitura FALHA ao confirmar") passaram a simular 2 (`falhar("modelo_grades", 2)`), porque agora 1 falha só é recuperada pela 2ª tentativa (a nova "m-2 UMA falha só" prova isso). Edição só em `tests/unit/grade-comprado-explosao-render.test.ts`.
3. `manual-baixa-salvar-explosao.test.ts` (guarda de estrutura) ganhou 1 expectativa do `preventDefault` antes do `return`; o resto do guarda segue literal (mantive `await relerGradeCard()`; a planejada sai junto, antes do `await`).
4. Enquanto confere, o "Não foi possível conferir…" da janela some (aparece "Conferindo…"); se a conferência falha, volta.
5. Não alterei `docs/regras/explosao-cad-loss.md` (linha 92) nem o Manual (`entrada-saida.ts:147`) — fora do escopo do brief. Li as duas: nenhuma frase ficou FALSA, mas as duas calam sobre (i) o Confirmar reler também a planejada quando ela falhou e (ii) a linha "Conferindo a grade do card…". Decisão do coordenador: 1 linha em cada na próxima passada de docs (o Manual tem teste de texto: `manual-e2-grade`).

## Verificação
vitest com caminhos literais, DATABASE_URL local 127.0.0.1:54422: os 13 arquivos do grep + `ls tests/unit | grep -i explos` + `manual-baixa-salvar-explosao` + todos os que citam `ExplosaoDetail`/`explosao-cad-grades`/`explosao-grade-card` = **43 arquivos, 1135/1135**. Mais os 34 testes que varrem `src/` por pasta (`readdirSync`/`glob`, anti-drift de UI incluído) + `manual-e2-grade`: **34 arquivos, 863/863**. `npm run build` OK; `npx tsc --noEmit | grep TS2304` vazio.
