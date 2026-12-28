# A/B no mesmo horário: 1b × 2 (setas ao vivo, Deploy E parte e)

Data: 28/dez/2026, 00h11 a 01h48 (hora local). Quem mediu: agente de medida (Sonnet 5.5), separado de quem construiu. Nenhum código do app, nenhum `docs/regras`, nem `melhoria-peso.md`/`progress.md` foi editado. Nada rodou na worktree `deploy-e`.

## Veredito (uma das três frases do brief)
**"Inconclusivo."** A dispersão larga do 6c que apareceu na tentativa 2 **não reproduziu em nenhuma das duas versões**: a **2** ficou **estreita nas 2 rodadas** (faixa do delta 5,9 e 7,4 ms/s; 9,2 nas 6 repetições juntas) e a **1b** teve uma rodada intermediária (22,6) e uma estreita (6,4). Pela regra escrita ANTES dos números (seção "Regra do veredito"), isso não é "vem da 2" (a 2 não ficou larga) nem "é do ambiente (aparece nas duas)" (a 1b não passou de 22,6). **Não reproduzir não prova nenhuma das duas hipóteses.** O que o A/B mostra é que, neste horário, **a 2 não tem cauda pior que a 1b** e tem mediana melhor.

## Commits e código servido
| | A = 1b | B = 2 |
|---|---|---|
| commit (worktree destacada, scratchpad) | `eb0326cb` | `887350c6` |
| `git diff 43ecd953 eb0326cb -- src` | vazio (0 bytes) | — |
| `git diff eb0326cb 887350c6 --stat` | — | 4 arquivos: `ancora-dom.ts`, `CursoresDoRegistro.tsx` e 2 testes (345 linhas a mais, 11 a menos) |
| `package-lock.json` | igual nos dois (md5 igual) | |
| prova, lida DO SERVIDOR (`curl` em 5199, a cada subida) de `ancora-dom.ts` + `CursoresDoRegistro.tsx`, contagem de `indiceDosCampos` | **0 e 0** nas 3 subidas (r1, r2, passada GC) | **1 e 2** nas 3 subidas |
| `servidor.worktree` = a worktree esperada (conferido antes de medir e antes de cada `descer`) | sim | sim |

## Método (o que fiz, para repetir)
- **2 worktrees destacadas** (`git worktree add --detach`) em `/private/tmp/claude-501/s/466887887068/scratchpad/ab/wt-1b` e `.../wt-2`. Nenhum `.env` criado nelas: o `servidor.sh` e o molde do vite leem o ambiente SÓ de `banco-local/app-teste` (`.env.local-copia`, `.dev.vars`, `wrangler.jsonc`), com a guarda `guarda-copia-local`; uma worktree sem `.env` é o estado seguro (um `.env` no repo apontaria para produção). Só faltava `node_modules/.bin/vite`: usei o mesmo link simbólico que a `deploy-e` já usa (para `grade-e1/node_modules`). `servidor.sh` aceitou as pastas, não precisei parar.
- **Cargas congeladas, cópias com SÓ o nome de saída mudado** (prefixo vem de `AB_PREFIX`, `ab-1b-r1`, `ab-2-r1`, `ab-1b-r2`, `ab-2-r2`); não rodei os originais (o `medida-setas.mjs` sobrescreveria o `medida-dados-campos.json` versionado):
```
tentativa-2-medida-8c.mjs -> ab-medida-8c.mjs   (linhas 21 a 23: PASTA/SAIDA/RESUMO passam a usar `${AB}-perfil-...`; +1 linha que exige AB_PREFIX)
medida-setas.mjs          -> ab-medida-campos.mjs (linha 19: SAIDA passa a usar `${AB}-medida-dados-campos.json`; +1 linha que exige AB_PREFIX)
```
  O script da 8c **não tem opção de pular o Profiler** (a ordem `perfil/sem/conta` é fixa e mexer nela muda a carga): rodei **inteiro** e só as janelas "sem" valem para o delta; as janelas "perfil" (Profiler ligado) só servem à pista de memória.
- **Ordem A B A B**: `1b r1 → 2 r1 → 1b r2 → 2 r2`, cada rodada = `subir <worktree>` → prova do código → aquecimento (8c `--rapido`, 1 repetição, descartado, prefixo `ab-warm`, não commitado) → **8c completa** → **`--campos` (9c/6c)** → copiar o log do vite → `descer` (só depois de conferir que `servidor.worktree` era o meu). 6 subidas e 6 descidas (as 4 rodadas + as 2 da passada GC).
- **Mesma loja/coleção/subcoleção** ("Loja Debugger 20261227-2101", "Coleção Medida Setas", "Sub M3"), mesmos 3 usuários, Chromium 149 headless, 1440×900, 2 setas, 3 repetições com a ordem das fases girando (base→com, com→base, base→com), janelas de 10 s. DOM igual nas 4 rodadas (26.076 nós, 1.108 `[data-colab-path]`), portões **6/6 e 6/6 em todas**, 0 `pageerror` e 0 respostas 4xx/5xx em A, B e C, em todas.
- **Sem reotimização do vite no meio de janela**: o log do vite tinha 14 linhas depois do aquecimento e 14 no fim, nas 4 rodadas (e nas 2 da passada GC). Nenhuma janela foi descartada ou refeita.
- **Registrador de ambiente** (meu, morto no fim): a cada 5 s, hora, `loadavg` e os 5 processos com mais CPU (`ab-dados/logs/ambiente.log`, 1.137 amostras, 00h11 a 01h48). Cada janela foi casada com as amostras do seu intervalo (hora de fim lida do log do script menos a duração).

## Regra do veredito (escrita às 00h11, ANTES de qualquer número; cópia em `ab-dados/regra-veredito.txt`)
Métrica: faixa (máx − mín) do delta do 6c (script ms/s, com − base) nas 3 repetições de uma rodada, e juntando as 6 de cada versão. **estreita** ≤ 15; **larga** ≥ 40; entre os dois, intermediária (referências antigas: 1b 2,3; base 6,6; tentativa 2: 44 e 122).
1. "dispersão vem da 2": 1b estreita nas 2 rodadas **e** 2 larga nas 2 rodadas, sem coincidir com CPU externa nem base alta.
2. "dispersão é do ambiente (aparece nas duas)": 1b larga em alguma rodada, ou as janelas altas da 2 coincidem com CPU externa/base alta.
3. "inconclusivo": todo o resto (2 larga em só 1 rodada, não reproduz, faixas intermediárias).
Resultado: 1b = 22,6 (intermediária) e 6,4 (estreita); 2 = 5,9 e 7,4 (estreitas nas duas). Não cai na 1 nem na 2 → **3**.

## 1. Tabela A × B (mediana; mín a máx; juntando as 6 repetições, 2 rodadas × 3)
| medida | **A = 1b** | **B = 2** | diferença (B − A) |
|---|---|---|---|
| **8c** delta ms/s (sem Profiler, com − base) | **+116,03** (114,51 a 121,66) | **+93,58** (90,68 a 100,48) | **−22,45 (−19,3 %)** |
| 8c por rodada (r1; r2) | +119,37 (115,20 a 121,66); +115,88 (114,51 a 116,17) | +91,09 (90,68 a 93,98); +95,30 (93,18 a 100,48) | |
| 8c base → com ms/s | 8,15 → 124,53 | 8,86 → 101,82 | |
| 8c ms/quadro (com) | 2,07 (2,03 a 2,13) | 1,69 (1,66 a 1,83) | −0,38 |
| **6c** delta ms/s | **+210,43** (201,32 a 223,91) | **+150,90** (148,05 a 157,23) | **−59,53 (−28,3 %)** |
| 6c por rodada (r1; r2) | +217,18 (201,32 a 223,91); +209,77 (204,73 a 211,09) | +148,54 (148,05 a 153,97); +152,02 (149,79 a 157,23) | |
| 6c base → com ms/s | 9,57 → 220,00 | 9,88 → 160,68 | |
| **6c ms/quadro (com)** | **3,66** (3,50 a 3,89) | **2,67** (2,63 a 2,78) | −0,99 |
| 6c janelas "com" > 4 ms/quadro | **0 de 6** | **0 de 6** | igual |
| tarefas longas (> 50 ms), soma das janelas medidas | **0** (6c, 9c, 8c/9c) | **0** (6c, 9c, 8c/9c) | igual |
| 6c quadros perdidos (soma das 6 janelas "com" / "base") | 6 / 4 | 3 / 2 | ruído |
| **9c** delta ms/s (corrida do 6c) | +10,96 (7,69 a 11,80) | +10,98 (10,18 a 11,62) | igual (quem envia não mudou) |
| 9c delta ms/s (corrida da 8c, "sem") | +10,47 (9,19 a 16,64) | +11,35 (11,00 a 13,81) | igual |
| 8c commits do React/s (com) / msg/s recebidas por A | 37,8 a 39,3 / 15,76 a 15,87 | 38,0 a 39,7 / 15,76 a 15,87 | mesma carga |
| `querySelectorAll('[data-colab-path]')` em quem recebe, por s (janelas "conta", com) | 56,7 e 55,7 | 17,5 e 18,8 | a 2 age (−68 %), como na tentativa 2 |

Leitura direta (lado a lado, mesma hora): a **2 é melhor que a 1b nas duas medidas de quem recebe** (8c −19 %, 6c −28 %), e **a 8c da 2 (+93,6) continua acima da linha ≤ +75**. 6c ≤ 4 ms/quadro e 0 tarefas > 50 ms passam nas duas versões.
Conta de referência, **não medida**: se a razão 2/1b da 8c (0,807) valesse no horário da linha de base (+101,69), a 2 daria ≈ +82; a medida de ontem da tentativa 2 (+85,78) é coerente com isso. Os números absolutos desta rodada (1b +116) são mais altos que os do outro horário (ver "Ambiente"): só vale a comparação lado a lado.

## 2. Dispersão do 6c por versão, janela a janela (script ms/s; ms/quadro "com"; quadros perdidos base/com)
| rodada | rep (ordem) | base | com | delta | com ms/quadro | perdidos b/c | ambiente na janela "com" |
|---|---|---|---|---|---|---|---|
| 1b r1 | 1 (base→com) | 9,57 | 233,48 | 223,91 | 3,89 | 1 / 2 | load 12,5; VS Code 760 %; outros 22 % |
| 1b r1 | 2 (com→base) | 9,57 | 226,75 | 217,18 | 3,77 | 1 / 1 | load 12,5; VS Code 725 %; outros 0 % |
| 1b r1 | 3 (base→com) | 8,86 | 210,18 | 201,32 | 3,50 | 1 / 1 | load 15,0; VS Code 826 %; outros 4 % |
| 2 r1 | 1 (base→com) | 10,31 | 164,28 | 153,97 | 2,73 | 0 / 0 | load 12,8; VS Code 853 %; outros 0 % |
| 2 r1 | 2 (com→base) | 9,90 | 158,44 | 148,54 | 2,64 | 0 / 1 | load 12,6; VS Code 827 %; outros 0 % |
| 2 r1 | 3 (base→com) | 9,86 | 157,91 | 148,05 | 2,63 | 0 / 0 | load 13,0; VS Code 714 %; outros 16 % |
| 1b r2 | 1 (base→com) | 9,62 | 220,71 | 211,09 | 3,67 | 0 / 1 | load 12,4; VS Code 821 %; outros 0 % |
| 1b r2 | 2 (com→base) | 10,36 | 215,09 | 204,73 | 3,58 | 0 / 0 | load 12,9; VS Code 504 %; outros 23 % |
| 1b r2 | 3 (base→com) | 9,53 | 219,30 | 209,77 | 3,65 | 1 / 1 | load 13,6; VS Code 836 %; outros 0 % |
| 2 r2 | 1 (base→com) | 9,76 | 166,99 | 157,23 | 2,78 | 1 / 2 | load 12,6; VS Code 650 %; outros 14 % |
| 2 r2 | 2 (com→base) | 9,58 | 161,60 | 152,02 | 2,69 | 0 / 0 | load 12,1; VS Code 663 %; outros 10 % |
| 2 r2 | 3 (base→com) | 9,97 | 159,76 | 149,79 | 2,66 | 1 / 0 | load 14,0; VS Code 847 %; outros 1 % |

| rodada | faixa do delta 6c | classe | faixa do 6c "com" ms/s | faixa do ms/quadro | faixa da base |
|---|---|---|---|---|---|
| 1b r1 | 22,59 | intermediária | 23,30 | 0,39 | 0,71 |
| 2 r1 | 5,92 | estreita | 6,37 | 0,10 | 0,45 |
| 1b r2 | 6,36 | estreita | 5,62 | 0,09 | 0,83 |
| 2 r2 | 7,44 | estreita | 7,23 | 0,12 | 0,39 |
| **1b, 6 repetições juntas** | **22,59** | intermediária | | | |
| **2, 6 repetições juntas** | **9,18** | estreita | | | |

Pontos para a decisão:
- **A cauda da 2 não é pior que a da 1b**: o pior ms/quadro da 2 é 2,78; o da 1b é 3,89. Nenhuma janela "com" > 4 em nenhuma versão (na tentativa 2 houve uma de 4,88).
- **A repetição 2 (única na ordem com→base) NÃO foi a alta** em nenhuma das 4 rodadas (1b r1: 217,18, no meio; 2 r1: 148,54, quase o mínimo (148,05 é a rep 3); 1b r2: 204,73, o mínimo; 2 r2: 152,02, no meio). O padrão "rep 2 alta" da tentativa 2 não voltou, nem na 2 nem na 1b.
- A rodada intermediária da 1b (r1) cai de 223,91 para 217,18 e para 201,32 ao longo da rodada, sem janela de base alta (8,86 a 9,57) e com CPU externa baixa (outros 0 a 22 %): não achei causa.
- As bases do 6c ficaram todas entre 8,86 e 10,36 ms/s nas 12 janelas, sem janela fora de padrão.

### 8c, janela a janela (script ms/s "sem Profiler"; base e com de cada repetição)
| rodada | rep | base | com | delta | com ms/quadro |
|---|---|---|---|---|---|
| 1b r1 | 1 | 6,21 | 127,87 | 121,66 | 2,13 |
| 1b r1 | 2 | 7,01 | 122,21 | 115,20 | 2,03 |
| 1b r1 | 3 | 8,75 | 128,12 | 119,37 | 2,13 |
| 2 r1 | 1 | 7,70 | 101,68 | 93,98 | 1,69 |
| 2 r1 | 2 | 9,32 | 100,41 | 91,09 | 1,67 |
| 2 r1 | 3 | 8,93 | 99,61 | 90,68 | 1,66 |
| 1b r2 | 1 | 10,02 | 124,53 | 114,51 | 2,07 |
| 1b r2 | 2 | 7,96 | 123,84 | 115,88 | 2,06 |
| 1b r2 | 3 | 8,35 | 124,52 | 116,17 | 2,07 |
| 2 r2 | 1 | 8,78 | 101,96 | 93,18 | 1,70 |
| 2 r2 | 2 | 8,35 | 103,65 | 95,30 | 1,72 |
| 2 r2 | 3 | 9,30 | 109,78 | 100,48 | 1,83 |
Faixa do delta da 8c por rodada: 1b 6,5 e 1,7; 2 3,3 e 7,3 (todas estreitas).

## 3. Pista de coleta de memória (só pista)
**(a) Perfil da 8c (Profiler ligado: infla; só leitura)**, categoria `(garbage collector)`, em ms/s, janelas "com" (3 repetições por rodada):
| versão | r1 | r2 | janelas com GC ≥ 5 ms/s |
|---|---|---|---|
| 1b | 7,25; 7,52; 0,87 | 7,89; 0,83; 0,93 | 3 de 6 |
| 2 | 8,17; 5,98; 7,40 | 7,60; 6,79; 7,14 | 6 de 6 |
Quando aparece, é por volta de 6 a 8 ms/s (menos de 1 quando não aparece); nas janelas "base" quase sempre ~0 (exceção: 2 r1 rep 2, 7,74). A 2 tem GC em todas as janelas e a 1b em metade; **amostra pequena e com Profiler ligado**.

**(b) Passada EXTRA do 6c/9c com o heap lido a cada 50 ms (script `ab-medida-campos-gc.mjs`; 1 passada por versão, 3 repetições; separada das 4 rodadas, que NÃO foram instrumentadas)**: contei "queda de heap" (queda ≥ 100 KB entre duas leituras) como coleta; é limite inferior (duas coletas dentro de 50 ms contam uma). "Alocação aprox." é a SOMA das subidas do heap entre leituras (não é crescimento líquido: o líquido, fim − início da janela, foi de 0,23 a 0,36 MB/s na 1b e de 0,48 a 0,78 MB/s na 2, com o heap em dente de serra, então é ruidoso e não conclui).
| versão | janela | quedas de heap/s | queda média (KB) | alocação aprox. (MB/s) | ms/quadro |
|---|---|---|---|---|---|
| 1b | 6c com | 5,3; 6,1; 5,6 | 1.288; 1.217; 1.355 | 7,2; 7,6; 7,8 | 3,5; 3,6; 3,7 |
| 2 | 6c com | 2,5; 2,5; 2,4 | 2.526; 2.500; 2.503 | 7,1; 6,7; 6,7 | 2,8; 2,7; 2,6 |
| 1b | 6c base | 0,2; 0,2; 0,2 | ~740 | 0,1 | 0,2 |
| 2 | 6c base | 0,2; 0,0; 0,2 | ~720 | 0,1 | 0,2 |
(9c "com": 0,7 a 0,8/s nas duas versões; 9c "base": 0 a 0,5/s.) **A 2 aloca tanto quanto a 1b (ou um pouco menos: 6,7 a 7,1 contra 7,2 a 7,8 MB/s) e tem MENOS coletas por segundo (2,5 contra 5,6), cada uma maior.** A suspeita do brief (o `Map` de ~1.108 entradas por render gerando lixo e cauda pior) **não se confirmou no 6c**, mas **não está descartada**: o perfil da 8c aponta para o outro lado (GC em 6 de 6 janelas na 2, 3 de 6 na 1b) e o líquido da 2 foi um pouco maior. Pista fraca (1 passada, leitura a cada 50 ms). As 3 repetições do 6c dessa passada também ficaram estreitas (delta da 1b 200,7 a 209,8; da 2 148,1 a 155,8); não as juntei às oficiais por serem instrumentadas.

## 4. Ambiente (o que o registrador mostrou)
- A máquina tem 10 núcleos (4 de desempenho + 6 de eficiência) e esteve com **`loadavg` de 11,4 a 18,5 (mediana 13,4)** durante todo o A/B. A causa que o registrador mostra é constante: **3 processos do VS Code do dono**, que **não são meus e não toquei**: PID 47304 (`chrome_crashpad_handler`, ~380 a 410 % de CPU), PID 48458 (`Code Helper (Plugin)`, ~310 a 340 %) e PID 1367 (`chrome_crashpad_handler`, ~170 %). Somados: **mediana 857 % de CPU** (p10 480 %, máx 953 %), com CPU acumulada de 659 h, 549 h e 286 h. Isso parece um laço descontrolado do VS Code (vale o dono reiniciar o VS Code) e disputa núcleo com o navegador medido, o vite e o worker nas duas versões por igual. Não sei quanto ele pesa nos absolutos: não havia registrador nas medidas de ontem (a base do 6c e a da 8c ficaram iguais às de ontem, 9,9 e 8,7 ms/s; o "com" da 2 foi mais alto na 8c, 101,8 contra 93,8, e mais baixo no 6c, 160,7 contra 171,4, ou seja, não sobe tudo junto).
- Outros consumidores nas amostras: a máquina virtual do Docker (o Supabase local, normal; mais de 50 % em 101 de 1.137 amostras) e, em 35 de 1.137 amostras, um `node` da `deploy-e` com mais de 50 % (o outro agente rodando `tsc`/testes). **Limite do registrador:** ele só vê os 5 processos com mais CPU, e o VS Code ocupa 3 vagas fixas; "outros 0 %" quer dizer "fora dos 5 primeiros", não "sem CPU externa", e parte dos "outros" (workerd/esbuild em `grade-e1/node_modules`) pode ser do meu próprio vite. Por isso apoio a leitura no `loadavg`: nas janelas do 6c ele ficou entre 12,1 e 15,2, **sem relação visível com o delta** (a janela de maior delta da 1b, 223,91, teve load 12,5; a de menor, 201,32, teve 15,0; as janelas da 2 ficaram entre 12,1 e 14,0 nas "com").
- **Sem registrador no horário da tentativa 2**, não dá para dizer se a dispersão larga de ontem foi esse consumo variando. É a hipótese mais barata de testar: se ela voltar, comparar com o `loadavg` do mesmo instante.

## 5. Anomalias e limites
1. **Não reproduziu a dispersão larga.** Por isso o veredito é "inconclusivo": 2 rodadas por versão (6 repetições) foi o combinado, e nenhuma teve faixa ≥ 40.
2. Modo dev (`vite dev`, StrictMode), headless, 2 setas, uma subcoleção, ponteiro varrendo campos (pior caso). Produção não medida.
3. Os absolutos desta rodada não comparam com os de outro horário: a 1b deu +116 na 8c, contra +101,7 da linha de base de ontem (que é o código anterior à 1b, não a 1b); a 2 deu +93,6 na 8c e +150,9 no 6c, contra +85,8 e +161,6 ontem. Só vale a comparação lado a lado.
4. O aquecimento (8c `--rapido`) foi o mesmo nas 4 subidas e fica fora dos dados.
5. A passada GC adiciona ~20 chamadas de CDP por segundo ao navegador de A, igual nas duas versões; por isso ficou separada.
6. Console igual ao de ontem (A 2, B 12, C 12: ruído do logo/ORB e do Radix). 0 `pageerror`, 0 4xx/5xx.
7. Nenhuma interrupção, nenhuma janela refeita, nenhum portão falhou.
8. Em cada subida o log do vite traz "Re-optimizing dependencies because vite config has changed" (a config do palco é regenerada a cada `subir`): acontece na subida, antes do aquecimento; depois dele o log não ganhou nenhuma linha em nenhuma rodada.
9. A instrução global do dono pede o skill `task-observer` no início da sessão; eu o invoquei só no fim.

## Arquivos (todos em `ab-dados/`, nesta pasta)
`regra-veredito.txt`; `run/`: `ab-medida-8c.mjs`, `ab-medida-campos.mjs`, `ab-medida-campos-gc.mjs`, `ab-analise.mjs` (gera as tabelas; `ab-analise.json` é a saída), `rodada.sh`, `rodada-gc.sh`, `monitor.sh`, `medida-resumo.mjs` (cópia do original, não usado nas tabelas), os dados `ab-{1b,2}-r{1,2}-perfil-dados.json`, `-perfil-resumo.json`, `-medida-dados-campos.json`, as pastas `ab-*-perfil-dados/` (12 perfis `.cpuprofile.gz` por rodada) e `ab-gc-{1b,2}-medida-dados-campos.json`; `logs/`: log de cada passo (`-rodada`, `-8c`, `-campos`, `-aquecimento`), `vite-ab-*.log` e `ambiente.log`. Os scripts citam caminhos do scratchpad desta sessão (`rodada*.sh`): servem de registro do que rodou; `node ab-analise.mjs`, dentro de `ab-dados/run/`, reproduz as tabelas.

## Ao fim
`servidor.sh descer` rodado em cada rodada (6 descidas); `status`: parado, sem PID; porta 5199 livre; o registrador foi morto (PID meu, 19014); nenhum script, navegador ou vite meu rodando. As 2 worktrees foram removidas (`git worktree remove`, conferido que o link `node_modules` apontava para `grade-e1/node_modules`, o desfiz com `unlink` e `grade-e1/node_modules/.bin/vite` continua lá). Portas 5190, 5173 e 5191 não tocadas (só `lsof` de leitura; 5190 e 5191 têm processo de outros donos; não conectei em nenhuma). Banco: só a cópia local, só a loja do palco (os scripts leem ids; a página grava só o que o próprio uso grava). Palco NÃO apagado. Processos que não são meus (VS Code, outros agentes, Docker) não foram tocados.
