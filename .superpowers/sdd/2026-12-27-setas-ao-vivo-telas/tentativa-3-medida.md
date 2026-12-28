# Medida da tentativa 3, lado a lado com a 2 (setas ao vivo, Deploy E parte e)

Data: 28/dez/2026, 01h57 a 03h18 (hora local). Quem mediu: agente de medida (Sonnet 5.5), separado de quem construiu. Não mudei código do app, nem `docs/regras`, nem `melhoria-peso.md`, nem `progress.md`. Não rodei vitest. Não rodei `git revert` (o veredito é só relatado).

## Veredito
**ACEITA a 3** (`4ffaf506` vira a melhor variante medida), pela regra escrita antes dos números (`melhoria-peso.md`, "Regra do veredito da tentativa 3"):

| critério | resultado | |
|---|---|---|
| **(a)** 8c: mediana da 3 menor que a da 2 **e** max(3) < min(2) | mediana **+79,51** (3) contra **+93,75** (2); max(3) = **83,34** < min(2) = **85,35** | **PASSA** (folga de **2,0 ms/s** no pior ponto; ver observação abaixo) |
| **(b)** 6c ≤ 4 ms/quadro em todas as janelas da 3 | 6 janelas "com": 2,26; 2,23; 2,34; 2,24; 2,37; 2,37 (max **2,37**) | **PASSA** |
| **(c)** 0 tarefas > 50 ms | **0** (6c, 9c e 8c, todas as janelas, nas duas versões) | **PASSA** |
| **(d)** 9c da 3 sem piorar mais que +15 ms/s sobre a 2 | 9c do 6c (oficial): **+10,07** (3) contra **+10,64** (2): diferença **−0,57**. Conferência (corrida da 8c): +10,77 contra +11,41: −0,64 | **PASSA** (as duas medidas concordam) |

**Linha "8c ≤ +75" NÃO bateu:** absoluto desta sessão **+79,51** (faixa 70,46 a 83,34; só 1 das 6 repetições da 3 ficou ≤ 75). Na escala de ontem, a **estimativa** (razão 3/2 × 85,78 = 0,848 × 85,78) é **≈ +72,8**; é conta, não medida. Pela regra escrita, não bater a linha NÃO descarta a 3; como é a última tentativa do orçamento, vale "a melhor variante medida é aceita" (sem 3b).

Observação sobre (a): o critério é duro por ser sobre as 6 repetições juntas, e passou por 2,0 ms/s: o pior ponto da 3 é a rep 3 da rodada 1 (83,34) e o melhor da 2 é a rep 2 da rodada 1 (85,35). Rodada a rodada a separação é maior: rodada 1, 3 em 80,25 a 83,34 contra 2 em 85,35 a 96,49; rodada 2, 3 em 70,46 a 78,77 contra 2 em 89,86 a 95,31. A 3 deu menos na rodada 2 (77,30) que na 1 (80,67) enquanto a 2 ficou igual (93,57 e 93,93); não achei causa (a janela de menor delta da 3, 70,46, teve `loadavg` 15,6 na janela "com"); está dentro do ruído de ±10 ms/s que o `melhoria-peso.md` registra e não muda o veredito.

## Tabela curta B × C (2 × 3; 6 repetições = 2 rodadas × 3; mediana, mín a máx)
| medida | **B = 2** (`887350c6`) | **C = 3** (`4ffaf506`) | C − B |
|---|---|---|---|
| **8c** delta ms/s (sem Profiler, com − base) | **+93,75** (85,35 a 96,49) | **+79,51** (70,46 a 83,34) | **−14,24 (−15,2 %)** |
| 8c por rodada (r1; r2) | +93,57 (85,35 a 96,49); +93,93 (89,86 a 95,31) | +80,67 (80,25 a 83,34); +77,30 (70,46 a 78,77) | |
| 8c base → com ms/s | 8,77 → 102,59 | 8,82 → 88,14 | |
| 8c com ms/quadro | 1,71 (1,56 a 1,75) | 1,47 (1,33 a 1,53) | −0,24 |
| **6c** delta ms/s | **+146,51** (141,49 a 151,51) | **+128,12** (123,62 a 132,46) | **−18,39 (−12,6 %)** |
| **6c** ms/quadro (com) | **2,62** (2,52 a 2,70) | **2,30** (2,23 a 2,37) | −0,32 |
| 6c janelas "com" > 4 ms/quadro | **0 de 6** | **0 de 6** | igual |
| tarefas > 50 ms (6c, 9c, 8c; todas as janelas) | **0** | **0** | igual |
| 6c quadros perdidos (soma das 6 janelas "com" / "base") | 3 / 4 | 2 / 1 | ruído |
| **9c** delta ms/s (corrida do 6c, oficial) | +10,64 (9,06 a 11,68) | +10,07 (9,27 a 10,81) | −0,57 |
| 9c delta ms/s (corrida da 8c, conferência) | +11,41 (9,48 a 11,89) | +10,77 (10,13 a 11,95) | −0,64 |
| **`pontoDaAncora`/s** (proxy: `elementFromPoint`/s, 8c, janelas "conta", fase "com") | **78,9** (77,7 a 79,2) | **21,2** (19,2 a 21,8) | **−57,7 (−73 %)** |
| `querySelectorAll('[data-colab-path]')`/s em quem recebe | 18,1 | 13,3 | −27 % |
| msgs recebidas por A/s; commits do React/s (8c, "com") | 15,77 a 15,87; 37,8 | 15,76 a 15,87; 39,3 | mesma carga |

**Reprodução da 2:** a 2 desta sessão repete o A/B de 1h antes (mesmo arranjo, `tentativa-2-ab.md`): 8c +93,75 contra +93,58; 6c +146,5 contra +150,9; 6c 2,62 contra 2,67 ms/quadro; 9c +10,6 contra +11,0. Isso dá confiança de que o ambiente estava o mesmo e de que o lado a lado mede a mudança, não a máquina.

## `pontoDaAncora`/s, com o método da tentativa 2
- **Método** (o mesmo de "varreduras do resolver" em `tentativa-2-medida.md`): as janelas "conta" da 8c contam as chamadas nativas do DOM em quem recebe (A); cada `pontoDaAncora` que chega ao fim faz 1 `elementFromPoint`, então `elementFromPoint`/s é o contador de cálculos. É um **proxy**: o script congelado não conta a função em si (mudar isso mudaria a carga), e as saídas antecipadas de `pontoDaAncora` (campo ausente, fora da área) não chamam `elementFromPoint` e não entram. Na 8c todos os campos existem e estão na área, e na tentativa 2 o proxy (77,7/s) bateu com a conta do construtor (~79/s).
- **Medido** (mediana das 3 janelas "conta" "com" de cada rodada): **2: 78,8 (r1) e 79,2 (r2) → 78,9/s; 3: 21,2 (r1) e 21,1 (r2) → 21,2/s: −73 %.** Na fase "base" (A sozinho) e na 9c (quem envia) o contador é 0 nas duas versões.
- **Contra a estimativa do construtor** (`tentativa-3-report.md`, §6, em dev): antes ~79/s, depois ~24/s. O "antes" bateu (78,9); o "depois" veio **abaixo** (21,2 contra ~24). Hipótese, **não testada**: mensagens seguidas de B ou C com a mesma âncora (a pessoa parada no mesmo campo) acertam o `Map` do mesmo tique.
- **Em produção** (sem as 2 passadas do StrictMode) a estimativa do construtor é ~39,6 → ~23,8/s (−40 %). **Não medido**: esta medida é em modo dev, como todas as anteriores.
- **Outras nativas** (mesma janela "conta", mediana das 6): `getComputedStyle`/s 1.007 → 270; `getBoundingClientRect`/s 304 → 83; `contains`/s 192 → 52 (todas −73 %, como o `elementFromPoint`); `querySelectorAll('[data-colab-path]')`/s 18,1 → 13,3 (−27 %; o construtor esperava ≈ sem queda; hipótese, não testada: renders em que a única âncora a calcular já está no `Map` não montam índice).

## Commits e código servido
| | B = 2 | C = 3 |
|---|---|---|
| commit (worktree destacada, scratchpad) | `887350c6` (HEAD conferido em cada rodada) | `4ffaf506` |
| `git diff --stat 887350c6 4ffaf506 -- src` | — | 2 arquivos: `CursoresDoRegistro.tsx` (73 linhas) e `ancora-dom.ts` (17) |
| `package-lock.json` | md5 `f4e453a2…` | igual (md5 igual); `package.json` e `vite.config.ts` iguais |
| **prova lida DO SERVIDOR** (`curl` em 5199, a cada subida; linhas com o termo) `indiceDosCampos` em `ancora-dom.ts` / `CursoresDoRegistro.tsx` | **1 / 2** (r1 e r2) | **1 / 2** (r1 e r2) |
| `MAX_PONTOS_DO_TIQUE` em `ancora-dom.ts` / `CursoresDoRegistro.tsx` | **0 / 0** (r1 e r2) | **1 / 2** (r1 e r2) |
| `new Map` em `CursoresDoRegistro.tsx` | 0 | 1 |
| `servidor.worktree` = a worktree esperada | sim, conferido antes de medir e antes de cada `descer` | idem |

(O portão da subida exigia, na 3, `MAX_PONTOS_DO_TIQUE` em `ancora-dom.ts`; em `CursoresDoRegistro.tsx` era só informativo. Passou nas duas, com contagem > 0 nos dois arquivos.)

## Método (para repetir)
- **2 worktrees destacadas** (`git worktree add --detach`) em `/private/tmp/claude-501/s/466887887068/scratchpad/t3/wt-2` e `.../wt-3`. Nenhum `.env` criado nelas: o `servidor.sh` e o molde do vite leem o ambiente SÓ de `banco-local/app-teste` (`.env.local-copia`, `.dev.vars`, `wrangler.jsonc`), com a guarda `guarda-copia-local`; uma worktree sem `.env` é o estado seguro (um `.env` no repo apontaria para produção). Só faltava `node_modules/.bin/vite`: usei o mesmo link simbólico que a `deploy-e` usa (para `grade-e1/node_modules`), como no A/B. O `servidor.sh` aceitou as pastas.
- **Cargas congeladas**, cópias com SÓ o nome de saída mudado (prefixo vem de `AB_PREFIX`: `t3-2-r1`, `t3-3-r1`, `t3-2-r2`, `t3-3-r2`; a única linha diferente do A/B é a do teste do prefixo, `ab-` → `t3-`):
```
ab-medida-8c.mjs     -> t3-medida-8c.mjs      (= tentativa-2-medida-8c.mjs, so as linhas de saida)  linha 21: regex do prefixo
ab-medida-campos.mjs -> t3-medida-campos.mjs  (= medida-setas.mjs --campos, so a linha de saida)    linha 19: regex do prefixo
```
  O script da 8c **não tem opção de pular o Profiler**: rodei **inteiro** e só as janelas "sem" valem para o delta (as janelas "perfil" e "conta" só servem para pista e contagem).
- **Ordem B C B C**: `2 r1 → 3 r1 → 2 r2 → 3 r2` (02h00, 02h19, 02h38, 02h57), cada rodada = `subir <worktree>` → prova do código → aquecimento (`--rapido`, 1 repetição, descartado, prefixo `t3-warm`, não commitado) → **8c completa** → **`--campos` (9c/6c)** → cópia do log do vite → `descer` (só depois de conferir que `servidor.worktree` era o meu). 4 subidas e 4 descidas, ~19 min por rodada.
- **Mesma loja/coleção/subcoleção** ("Loja Debugger 20261227-2101", "Coleção Medida Setas", "Sub M3"), mesmos 3 usuários, Chromium headless, 1440×900, 2 setas, 3 repetições com a ordem das fases girando (base→com, com→base, base→com), janelas de 10 s. **DOM igual nas 4 rodadas** (26.076 nós, 1.108 `[data-colab-path]`), **portões 6/6 e 6/6 em todas**, **0 `pageerror` e 0 respostas 4xx/5xx** em A, B e C, em todas; `terminou: true`; nenhum script saiu com erro (os 3 códigos de saída de cada rodada foram 0).
- **Sem reotimização do vite no meio de janela**: o log do vite tinha 14 linhas depois do aquecimento e 14 no fim, nas 4 rodadas. Nenhuma janela foi descartada ou refeita; **nenhuma repetição foi refeita para melhorar número**. Olhei os números parciais duas vezes (depois da rodada 1, para testar o script de análise; depois da rodada 2, para ver a direção); nada foi decidido nem refeito por causa delas.
- **Registrador de ambiente** (meu, morto no fim): a cada 5 s, hora, `loadavg` e os 5 processos com mais CPU (`t3-dados/logs/ambiente.log`, 944 amostras, 01h57 a 03h17). Cada janela é casada com as amostras do seu intervalo (colunas "ambiente" no anexo).
- **Análise** (`t3-dados/run/t3-analise.mjs`, adaptada do `ab-analise.mjs`; só lê dados): aplica o veredito pela regra escrita e gera todas as tabelas; `node t3-analise.mjs`, dentro de `t3-dados/run/`, reproduz a saída (`t3-analise.txt`; conferi que a cópia commitada reproduz igual).

## Ambiente
- A máquina tem 10 núcleos e esteve com **`loadavg` de 11,2 a 18,9 (mediana 13,1; p10 12,0; p90 14,7)** durante toda a medida: o mesmo patamar do A/B (11,4 a 18,5; mediana 13,4).
- A causa que o registrador mostra é a mesma do A/B e constante: **3 processos do VS Code do dono**, que **não são meus e não toquei**: PID 47304 (`chrome_crashpad_handler`, mediana ~383 % de CPU), PID 48458 (`Code Helper (Plugin)`, ~317 %) e PID 1367 (`chrome_crashpad_handler`, ~172 %). Somados: **mediana 870 % de CPU** (p10 526 %, máx 951 %). Continua parecendo um laço descontrolado do VS Code (vale o dono reiniciá-lo) e disputa núcleo com o navegador medido, o vite e o worker nas duas versões por igual.
- Outros: a máquina virtual do Docker (Supabase local, normal) com > 50 % em 61 das 944 amostras; um processo `node` com > 50 % em 57 amostras (não identificado: pode ser o meu vite ou outro agente). **Limite do registrador:** só vê os 5 processos com mais CPU e o VS Code ocupa 3 vagas fixas; "outros 0 %" quer dizer "fora dos 5 primeiros". Algumas janelas "base" tiveram picos de "outros" (6c base de 2 r2 rep 3 e de 3 r2 rep 2, até 189 %; 8c base de 3 r2 rep 1, até 194 %); nenhuma teve a base fora do padrão (as bases da 8c ficaram em 8,02 a 9,49 ms/s, as do 6c em 9,85 a 11,55).
- A ordem B C B C e a repetição das medidas em duas rodadas por versão são o que protege contra deriva de ambiente; a 2 reproduziu o A/B (ver acima). A rodada 2 da 3 deu menos que a rodada 1 (ver observação do veredito), sem que o `loadavg` ou o "outros" expliquem.

## Limites e anomalias
1. Modo dev (`vite dev`, StrictMode), headless, 2 setas, uma subcoleção, ponteiro varrendo campos (pior caso). **Produção não medida.** O ganho em dev exagera o de produção (na 2ª passada do StrictMode a 3 acha o `Map` cheio); o construtor estimou −70 % em dev (79 → ~24/s) e −40 % em produção (~39,6 → ~23,8/s) nos cálculos de `pontoDaAncora`; medi −73 % em dev (78,9 → 21,2/s).
2. O critério (a) passou por 2,0 ms/s no pior ponto (ver o veredito). Com 6 repetições por versão e ruído de ±10 ms/s, não é uma separação folgada; a mediana, sim, é 14 ms/s melhor (para comparar: a 2 ganhou 22 ms/s da 1b no A/B).
3. `pontoDaAncora`/s é proxy (ver acima).
4. Os absolutos desta rodada servem só para a comparação lado a lado e com o A/B de 1h antes; não comparam com os de ontem (+85,78 da 2). A "escala de ontem" é estimativa.
5. Console igual ao dos relatórios anteriores (0 `pageerror`, 0 4xx/5xx).
6. Em cada subida o log do vite traz "Re-optimizing dependencies because vite config has changed" (a config do palco é regenerada a cada `subir`): acontece na subida, antes do aquecimento; depois dele o log não ganhou nenhuma linha em nenhuma rodada.
7. A pasta do scratchpad `.../scratchpad/t3/` já existia, com arquivos antigos de 26/dez (`*.sql`, `lista3*.txt`) que não são meus; não toquei neles. Os meus estão em `logs/` e `run/` da mesma pasta.

## Ao fim
- `servidor.sh descer` rodado 4 vezes (uma por rodada); `status`: parado, sem PID; porta 5199 livre; nenhum script, navegador ou vite meu rodando. O registrador (`kill 71362`, conferido que era o meu `monitor.sh`) foi encerrado.
- As 2 worktrees foram removidas com `git worktree remove` (literal, depois de `unlink` de cada link `node_modules`; `grade-e1/node_modules/.bin/vite` e `deploy-e/node_modules/.bin/vite` continuam lá); `git worktree list` não tem mais nenhuma entrada do scratchpad. Só essas duas.
- Portas 5190, 5173 e 5191: não toquei (só usei a 5199). Banco: só a cópia local 127.0.0.1:54422, só a loja do palco (os scripts leem ids; a página grava só o que o próprio uso grava). `/tmp/dburl.txt` e `~/.sistrama/` não foram lidos. Palco NÃO apagado. Processos que não são meus (VS Code, outros agentes, Docker) não foram tocados.

## Arquivos (todos em `t3-dados/`, nesta pasta)
`run/`: `t3-medida-8c.mjs`, `t3-medida-campos.mjs` (cargas), `t3-analise.mjs` + `t3-analise.txt`/`t3-analise.json` (análise e saída), `rodada3.sh`, `todas.sh`, `monitor.sh` (orquestração, citam caminhos do scratchpad desta sessão: servem de registro), os dados de cada rodada (`t3-{2,3}-r{1,2}-medida-dados-campos.json`, `-perfil-dados.json`, `-perfil-resumo.json` e as pastas `-perfil-dados/` com os 12 perfis `.cpuprofile.gz`); `logs/`: `-rodada`, `-8c`, `-campos`, `-aquecimento` de cada rodada, `vite-t3-*.log`, `todas.log`, `ambiente.log`.

---

## Anexo A: saída completa da análise (`t3-analise.txt`, vírgula decimal)
### Tabela B x C (2 x 3), por rodada (3 repeticoes cada) e juntando as 2 rodadas (6 repeticoes)

| medida | 2 r1 | 3 r1 | 2 r2 | 3 r2 | 2 (6 reps) | 3 (6 reps) |
|---|---|---|---|---|---|---|
| **8c** delta ms/s (sem Profiler; mediana, min a max) | 93,57 (85,35 a 96,49) | 80,67 (80,25 a 83,34) | 93,93 (89,86 a 95,31) | 77,30 (70,46 a 78,77) | 93,75 (85,35 a 96,49) | 79,51 (70,46 a 83,34) |
| 8c com ms/s | 102,51 (94,14 a 105,23) | 89,06 (88,69 a 91,66) | 102,68 (98,75 a 103,95) | 86,19 (79,95 a 87,60) | 102,59 (94,14 a 105,23) | 88,14 (79,95 a 91,66) |
| 8c base ms/s | 8,79 (8,74 a 8,94) | 8,32 (8,02 a 8,81) | 8,75 (8,64 a 8,89) | 8,89 (8,83 a 9,49) | 8,77 (8,64 a 8,94) | 8,82 (8,02 a 9,49) |
| 8c com ms/quadro | 1,70 (1,56 a 1,75) | 1,48 (1,48 a 1,53) | 1,71 (1,64 a 1,73) | 1,43 (1,33 a 1,46) | 1,71 (1,56 a 1,75) | 1,47 (1,33 a 1,53) |
| 8c commits/s (com) | 38,07 (37,62 a 38,92) | 39,41 (39,12 a 39,91) | 37,41 (36,13 a 40,02) | 38,61 (35,42 a 39,52) | 37,84 (36,13 a 40,02) | 39,27 (35,42 a 39,91) |
| 8c msgs rec/s (com) | 15,79 (15,77 a 15,87) | 15,87 (15,87 a 15,87) | 15,77 (15,76 a 15,77) | 15,76 (15,76 a 15,87) | 15,77 (15,76 a 15,87) | 15,87 (15,76 a 15,87) |
| **6c** delta ms/s | 148,15 (144,88 a 149,75) | 126,06 (123,62 a 130,18) | 142,67 (141,49 a 151,51) | 131,52 (123,91 a 132,46) | 146,51 (141,49 a 151,51) | 128,12 (123,62 a 132,46) |
| 6c com ms/s | 159,69 (155,27 a 159,70) | 135,91 (134,10 a 140,98) | 153,57 (151,50 a 162,22) | 142,28 (134,78 a 142,54) | 157,48 (151,50 a 162,22) | 138,44 (134,10 a 142,54) |
| 6c base ms/s | 10,39 (9,94 a 11,55) | 10,48 (9,85 a 10,80) | 10,71 (10,01 a 10,90) | 10,76 (10,08 a 10,87) | 10,55 (9,94 a 11,55) | 10,62 (9,85 a 10,87) |
| **6c** com ms/quadro | 2,66 (2,58 a 2,66) | 2,26 (2,23 a 2,34) | 2,56 (2,52 a 2,70) | 2,37 (2,24 a 2,37) | 2,62 (2,52 a 2,70) | 2,30 (2,23 a 2,37) |
| 6c base ms/quadro | 0,17 (0,17 a 0,19) | 0,17 (0,16 a 0,18) | 0,18 (0,17 a 0,18) | 0,18 (0,17 a 0,18) | 0,17 (0,17 a 0,19) | 0,17 (0,16 a 0,18) |
| **9c** delta ms/s (corrida do 6c: OFICIAL) | 10,15 (9,50 a 11,68) | 10,67 (9,45 a 10,74) | 11,14 (9,06 a 11,39) | 9,48 (9,27 a 10,81) | 10,64 (9,06 a 11,68) | 10,07 (9,27 a 10,81) |
| 9c delta ms/s (corrida da 8c, 'sem': conferencia) | 11,40 (9,48 a 11,72) | 10,40 (10,13 a 11,95) | 11,42 (10,64 a 11,89) | 11,05 (10,49 a 11,23) | 11,41 (9,48 a 11,89) | 10,77 (10,13 a 11,95) |

| contagem | 2 r1 | 3 r1 | 2 r2 | 3 r2 | 2 (soma) | 3 (soma) |
|---|---|---|---|---|---|---|
| 6c: janelas 'com' com ms/quadro > 4 (de 3) | 0 | 0 | 0 | 0 | 0 | 0 |
| 6c: tarefas > 50 ms (soma 6 janelas) | 0 | 0 | 0 | 0 | 0 | 0 |
| 9c: tarefas > 50 ms (soma 6 janelas) | 0 | 0 | 0 | 0 | 0 | 0 |
| 8c/9c(corrida da 8c): tarefas > 50 ms (janelas 'sem', soma) | 0 | 0 | 0 | 0 | 0 | 0 |
| 8c: tarefas > 50 ms (todas as janelas w8c, todos os tipos) | 0 | 0 | 0 | 0 | 0 | 0 |
| 6c: quadros perdidos (soma 'com') | 2 | 1 | 1 | 1 | 3 | 2 |
| 6c: quadros perdidos (soma 'base') | 1 | 1 | 3 | 0 | 4 | 1 |

### Chamadas por segundo em quem RECEBE (8c, janelas 'conta', fase 'com'; mediana das 3 repeticoes por rodada; cada `elementFromPoint` = 1 `pontoDaAncora` que chegou ao fim)

| contagem/s | 2 r1 | 3 r1 | 2 r2 | 3 r2 | 2 (6 reps) | 3 (6 reps) |
|---|---|---|---|---|---|---|
| **elementFromPoint/s** (= `pontoDaAncora`/s, proxy) | 78,8 (78,8; 77,7; 78,9) | 21,2 (21,2; 21,4; 20,0) | 79,2 (78,4; 79,2; 79,2) | 21,1 (21,1; 19,2; 21,8) | 78,9 | 21,2 |
| querySelectorAll('[data-colab-path]')/s (varreduras) | 18,0 (18,0; 18,5; 17,7) | 13,5 (13,5; 14,0; 12,6) | 18,3 (18,5; 17,7; 18,3) | 13,2 (13,2; 12,1; 14,0) | 18,1 | 13,3 |
| getComputedStyle/s | 1006,0 (1006,0; 994,8; 1008,0) | 270,9 (270,9; 272,7; 256,3) | 1013,4 (1002,6; 1014,4; 1013,4) | 269,9 (269,9; 243,7; 278,0) | 1007,0 | 270,4 |
| getBoundingClientRect/s | 304,8 (304,8; 297,5; 306,7) | 83,1 (83,1; 85,2; 79,5) | 303,6 (301,7; 309,2; 303,6) | 82,2 (82,2; 77,0; 85,7) | 304,2 | 82,6 |
| contains/s | 191,8 (191,8; 187,6; 192,8) | 52,1 (52,1; 53,3; 49,8) | 191,4 (190,0; 194,2; 191,4) | 51,6 (51,6; 48,1; 53,7) | 191,6 | 51,9 |
| commits do React/s (janela 'conta') | 38,9 (40,1; 38,1; 38,9) | 38,8 (38,8; 39,0; 38,6) | 39,3 (38,7; 39,3; 39,7) | 39,0 (39,0; 38,3; 39,1) | 39,1 | 38,9 |

Base (fase 'base', 8c 'conta'): elementFromPoint/s por versao = 2: 0,0; 3: 0,0. 9c 'conta' com (quem envia; deve ser ~0): elementFromPoint/s = 2: 0,0; 3: 0,0

### Dispersao do 6c por versao (janela a janela; script ms/s; rep 2 = unica na ordem com->base)

| rodada | rep | ordem | base ms/s | com ms/s | delta | com ms/quadro | base quadros perdidos | com quadros perdidos | ambiente (janela 'com') | ambiente (janela 'base') |
|---|---|---|---|---|---|---|---|---|---|---|
| 2 r1 | 1 | base->com | 10,39 | 155,27 | 144,88 | 2,58 | 0 | 1 | load 13,2, VSCode 799%, outros 8% (max 25%) | load 12,4, VSCode 879%, outros 3% (max 10%) |
| 2 r1 | 2 | com->base | 9,94 | 159,69 | 149,75 | 2,66 | 1 | 1 | load 12,6, VSCode 822%, outros 0% (max 0%) | load 13,0, VSCode 831%, outros 0% (max 0%) |
| 2 r1 | 3 | base->com | 11,55 | 159,70 | 148,15 | 2,66 | 0 | 0 | load 14,4, VSCode 859%, outros 9% (max 25%) | load 13,7, VSCode 461%, outros 42% (max 98%) |
| 3 r1 | 1 | base->com | 9,85 | 135,91 | 126,06 | 2,26 | 1 | 0 | load 14,2, VSCode 818%, outros 0% (max 0%) | load 13,4, VSCode 880%, outros 5% (max 15%) |
| 3 r1 | 2 | com->base | 10,48 | 134,10 | 123,62 | 2,23 | 0 | 1 | load 14,5, VSCode 821%, outros 0% (max 0%) | load 13,4, VSCode 803%, outros 0% (max 0%) |
| 3 r1 | 3 | base->com | 10,80 | 140,98 | 130,18 | 2,34 | 0 | 0 | load 13,6, VSCode 856%, outros 0% (max 0%) | load 14,1, VSCode 699%, outros 41% (max 123%) |
| 2 r2 | 1 | base->com | 10,01 | 151,50 | 141,49 | 2,52 | 0 | 0 | load 13,3, VSCode 800%, outros 0% (max 0%) | load 12,3, VSCode 880%, outros 2% (max 7%) |
| 2 r2 | 2 | com->base | 10,90 | 153,57 | 142,67 | 2,56 | 1 | 1 | load 13,4, VSCode 857%, outros 0% (max 0%) | load 13,1, VSCode 852%, outros 0% (max 0%) |
| 2 r2 | 3 | base->com | 10,71 | 162,22 | 151,51 | 2,70 | 2 | 0 | load 13,2, VSCode 846%, outros 0% (max 0%) | load 13,3, VSCode 645%, outros 63% (max 189%) |
| 3 r2 | 1 | base->com | 10,87 | 134,78 | 123,91 | 2,24 | 0 | 0 | load 13,7, VSCode 698%, outros 0% (max 0%) | load 13,6, VSCode 844%, outros 6% (max 18%) |
| 3 r2 | 2 | com->base | 10,08 | 142,54 | 132,46 | 2,37 | 0 | 0 | load 14,0, VSCode 666%, outros 0% (max 0%) | load 13,6, VSCode 673%, outros 63% (max 189%) |
| 3 r2 | 3 | base->com | 10,76 | 142,28 | 131,52 | 2,37 | 0 | 1 | load 13,0, VSCode 833%, outros 0% (max 0%) | load 12,0, VSCode 891%, outros 0% (max 0%) |

| rodada | faixa do delta 6c (max-min) | classe | faixa do 6c 'com' ms/s | faixa do 6c ms/quadro | faixa da base 6c |
|---|---|---|---|---|---|
| 2 r1 | 4,87 ([144,9; 149,8; 148,1]) | estreita | 4,43 | 0,08 | 1,61 |
| 3 r1 | 6,56 ([126,1; 123,6; 130,2]) | estreita | 6,88 | 0,11 | 0,95 |
| 2 r2 | 10,02 ([141,5; 142,7; 151,5]) | estreita | 10,72 | 0,18 | 0,89 |
| 3 r2 | 8,55 ([123,9; 132,5; 131,5]) | estreita | 7,76 | 0,13 | 0,79 |
| 2 (6 reps juntas) | 10,02 ([144,9; 149,8; 148,1; 141,5; 142,7; 151,5]) | estreita | - | - | - |
| 3 (6 reps juntas) | 8,84 ([126,1; 123,6; 130,2; 123,9; 132,5; 131,5]) | estreita | - | - | - |

### 8c (w8c, 'sem' Profiler), janela a janela

| rodada | rep | base ms/s | com ms/s | delta | com ms/quadro | commits/s (com) | msgs rec/s (com) | ambiente (com) | ambiente (base) |
|---|---|---|---|---|---|---|---|---|---|
| 2 r1 | 1 | 8,94 | 102,51 | 93,57 | 1,70 | 38,92 | 15,87 | load 12,3, VSCode 875%, outros 0% (max 0%) | load 12,7, VSCode 886%, outros 0% (max 0%) |
| 2 r1 | 2 | 8,79 | 94,14 | 85,35 | 1,56 | 37,62 | 15,77 | load 12,1, VSCode 818%, outros 17% (max 30%) | load 14,3, VSCode 892%, outros 3% (max 9%) |
| 2 r1 | 3 | 8,74 | 105,23 | 96,49 | 1,75 | 38,07 | 15,79 | load 12,5, VSCode 804%, outros 0% (max 0%) | load 12,9, VSCode 714%, outros 0% (max 0%) |
| 3 r1 | 1 | 8,02 | 88,69 | 80,67 | 1,48 | 39,91 | 15,87 | load 12,1, VSCode 858%, outros 13% (max 40%) | load 12,2, VSCode 882%, outros 0% (max 0%) |
| 3 r1 | 2 | 8,81 | 89,06 | 80,25 | 1,48 | 39,12 | 15,87 | load 12,4, VSCode 870%, outros 0% (max 0%) | load 12,0, VSCode 907%, outros 0% (max 0%) |
| 3 r1 | 3 | 8,32 | 91,66 | 83,34 | 1,53 | 39,41 | 15,87 | load 14,8, VSCode 864%, outros 0% (max 0%) | load 11,9, VSCode 756%, outros 0% (max 0%) |
| 2 r2 | 1 | 8,89 | 98,75 | 89,86 | 1,64 | 36,13 | 15,77 | load 11,5, VSCode 892%, outros 8% (max 20%) | load 12,9, VSCode 873%, outros 0% (max 0%) |
| 2 r2 | 2 | 8,64 | 103,95 | 95,31 | 1,73 | 37,41 | 15,76 | load 13,8, VSCode 824%, outros 23% (max 50%) | load 12,3, VSCode 783%, outros 27% (max 80%) |
| 2 r2 | 3 | 8,75 | 102,68 | 93,93 | 1,71 | 40,02 | 15,77 | load 12,8, VSCode 736%, outros 0% (max 0%) | load 12,2, VSCode 863%, outros 11% (max 33%) |
| 3 r2 | 1 | 8,83 | 87,60 | 78,77 | 1,46 | 39,52 | 15,87 | load 12,1, VSCode 894%, outros 2% (max 5%) | load 12,3, VSCode 485%, outros 105% (max 194%) |
| 3 r2 | 2 | 8,89 | 86,19 | 77,30 | 1,43 | 38,61 | 15,76 | load 13,3, VSCode 842%, outros 7% (max 22%) | load 12,9, VSCode 900%, outros 0% (max 0%) |
| 3 r2 | 3 | 9,49 | 79,95 | 70,46 | 1,33 | 35,42 | 15,76 | load 15,6, VSCode 865%, outros 14% (max 30%) | load 12,1, VSCode 702%, outros 8% (max 25%) |

### 9c (w9c; corrida do 6c = oficial), janela a janela

| rodada | rep | base ms/s | com ms/s | delta | com ms/quadro | tarefas>50ms (com) |
|---|---|---|---|---|---|---|
| 2 r1 | 1 | 15,99 | 27,67 | 11,68 | 0,46 | 0 |
| 2 r1 | 2 | 16,07 | 26,22 | 10,15 | 0,44 | 0 |
| 2 r1 | 3 | 16,31 | 25,81 | 9,50 | 0,43 | 0 |
| 3 r1 | 1 | 15,91 | 26,58 | 10,67 | 0,44 | 0 |
| 3 r1 | 2 | 16,48 | 25,93 | 9,45 | 0,43 | 0 |
| 3 r1 | 3 | 15,81 | 26,55 | 10,74 | 0,44 | 0 |
| 2 r2 | 1 | 15,76 | 26,90 | 11,14 | 0,45 | 0 |
| 2 r2 | 2 | 15,63 | 27,02 | 11,39 | 0,45 | 0 |
| 2 r2 | 3 | 16,59 | 25,65 | 9,06 | 0,43 | 0 |
| 3 r2 | 1 | 15,55 | 26,36 | 10,81 | 0,44 | 0 |
| 3 r2 | 2 | 16,39 | 25,87 | 9,48 | 0,43 | 0 |
| 3 r2 | 3 | 16,67 | 25,94 | 9,27 | 0,43 | 0 |

### 9c (corrida da 8c, janelas 'sem'; conferencia), janela a janela

| rodada | rep | base ms/s | com ms/s | delta |
|---|---|---|---|---|
| 2 r1 | 1 | 15,38 | 26,78 | 11,40 |
| 2 r1 | 2 | 15,84 | 27,56 | 11,72 |
| 2 r1 | 3 | 15,89 | 25,37 | 9,48 |
| 3 r1 | 1 | 16,21 | 26,61 | 10,40 |
| 3 r1 | 2 | 16,11 | 26,24 | 10,13 |
| 3 r1 | 3 | 15,92 | 27,87 | 11,95 |
| 2 r2 | 1 | 16,73 | 27,37 | 10,64 |
| 2 r2 | 2 | 15,99 | 27,41 | 11,42 |
| 2 r2 | 3 | 16,09 | 27,98 | 11,89 |
| 3 r2 | 1 | 16,11 | 27,34 | 11,23 |
| 3 r2 | 2 | 16,07 | 27,12 | 11,05 |
| 3 r2 | 3 | 16,06 | 26,55 | 10,49 |

### Integridade

| rodada | portoes 8c | portoes 6c/9c | DOM (nos / paths) 8c | DOM 6c | pageerror / rede 4xx-5xx (A, B, C) 8c | idem 6c | terminou 8c / 6c | falha |
|---|---|---|---|---|---|---|---|---|
| 2 r1 | 6/6 | 6/6 | 26076 / 1108 | 26076 / 1108 | 0/0, 0/0, 0/0 | 0/0, 0/0, 0/0 | true / true | - |
| 3 r1 | 6/6 | 6/6 | 26076 / 1108 | 26076 / 1108 | 0/0, 0/0, 0/0 | 0/0, 0/0, 0/0 | true / true | - |
| 2 r2 | 6/6 | 6/6 | 26076 / 1108 | 26076 / 1108 | 0/0, 0/0, 0/0 | 0/0, 0/0, 0/0 | true / true | - |
| 3 r2 | 6/6 | 6/6 | 26076 / 1108 | 26076 / 1108 | 0/0, 0/0, 0/0 | 0/0, 0/0, 0/0 | true / true | - |

### Veredito pela regra escrita (melhoria-peso.md, 'Regra do veredito da tentativa 3')

- (a) 8c: mediana 3 = 79,51 vs mediana 2 = 93,75; faixa 3 = 70,46 a 83,34; faixa 2 = 85,35 a 96,49; exige max(3) < min(2): **PASSA**
- (b) 6c com ms/quadro da 3 (6 janelas): [2,26; 2,23; 2,34; 2,24; 2,37; 2,37]; max 2,37 <= 4: **PASSA**
- (c) tarefas > 50 ms da 3 (6c + 9c + 8c): 0 (da 2: 0): **PASSA**
- (d) 9c da 3 (corrida do 6c): mediana 10,07 (9,27 a 10,81) vs 2: 10,64 (9,06 a 11,68); diferenca -0,57 <= 15: **PASSA**
- **Conjunto: ACEITA a 3**
- Linha '8c <= +75': 3 = 79,51 (nao bateu); 2 = 93,75. Estimativa na escala de ontem (razao 3/2 x 85,78) = 72,75 (ESTIMATIVA, nao medida).
