# Tentativa 2 — medida (índice de quem RECEBE, commit `887350c6`)

Data: 27/dez/2026, 23h30–23h59 (hora local). Quem mediu: agente de medida (Sonnet 5.5), separado de quem construiu. Nenhum código do app, nenhum `docs/regras`, nem `melhoria-peso.md`/`progress.md` foi editado.

## Resultado em uma frase
**A tentativa 2 NÃO PASSOU na linha de aprovação**, porque a 8c ficou em **+85,78 ms/s** (faixa 82,93 a 92,13) contra a linha **≤ +75**. Ela melhorou de verdade (a base era +101,69, faixa 99,46 a 118,05; as faixas não se tocam: o pior de agora, 92,13, é menor que o melhor de antes, 99,46; ganho de −15,9 ms/s, −16 %), mas as 3 repetições ficaram acima de 75. As outras duas linhas passaram: **6c ≤ 4 ms/quadro** (mediana **2,86** na corrida 2 e **3,44** na corrida 1, que terminou limpa mas pegou uma interrupção da sessão; 1 das 6 janelas 6c "com" ficou acima de 4: 4,88, na corrida 1) e **0 tarefas > 50 ms** (em todas as janelas das duas corridas).

## Commit e código servido
- `git log --oneline -3` no começo: `918b8c56`, `4ad1158c`, `887350c6`. Ao fim, HEAD = `d14a0b00` (entraram 2 commits de DOCUMENTO, a revisão Opus; `git diff --stat 887350c6 HEAD -- src` é vazio e `git status --short -- src` é vazio: o código servido não mudou durante a medida).
- Servidor 5199 (modo dev) subido por mim com `servidor.sh subir` na worktree `deploy-e`. Prova do código novo, lida DO SERVIDOR (`curl` em 5199): `ancora-dom.ts` traz `export function indiceDosCampos(scope)` e `campoDoIndice` (a chamada `indice ? campoDoIndice(scope, indice, path) : campoDoPath(scope, path)`); `CursoresDoRegistro.tsx` cita `indiceDosCampos` (2 linhas). Conferido de novo ao fim.
- Cópia da carga: `tentativa-2-medida-8c.mjs` = `medida-perfil.mjs` mudando SÓ as linhas 21 a 23 (pastas/arquivos de saída, prefixo `tentativa-2-perfil-...`):
```
21,23c21,23
< const PASTA = path.join(AQUI, RAPIDO ? "perfil-dados-rapido" : "perfil-dados");
< const SAIDA = path.join(AQUI, RAPIDO ? "perfil-dados-rapido.json" : "perfil-dados.json");
< const RESUMO = path.join(AQUI, RAPIDO ? "perfil-resumo-rapido.json" : "perfil-resumo.json");
> const PASTA = path.join(AQUI, RAPIDO ? "tentativa-2-perfil-dados-rapido" : "tentativa-2-perfil-dados");
> const SAIDA = path.join(AQUI, RAPIDO ? "tentativa-2-perfil-dados-rapido.json" : "tentativa-2-perfil-dados.json");
> const RESUMO = path.join(AQUI, RAPIDO ? "tentativa-2-perfil-resumo-rapido.json" : "tentativa-2-perfil-resumo.json");
```
- Antes da corrida oficial rodei 1 piloto `--rapido` (1 repetição, janelas de 3 s) para ver que o script roda sem mudança além da saída (gates 2/2, sem erro); os arquivos do piloto NÃO foram commitados (saíram da pasta).

## Medida CONGELADA (igual à base)
Mesma loja ("Loja Debugger 20261227-2101"), mesma coleção ("Coleção Medida Setas"), mesma subcoleção ("Sub M3"; DOM do scope 26.076 nós e 1.108 `[data-colab-path]`, igual), mesmos 3 usuários, Chromium 149 headless, 1440×900, 2 setas (B e C), 3 repetições com a ordem das fases girando (base→com, com→base, base→com), janelas de 10 s, aquecimento descartado. Portões das 6 fases: seta de B desenhada em A na fase "com" e ausente na "base" (6/6 ok na 8c; 6/6 ok em cada corrida da 9c/6c). 0 `pageerror` e 0 respostas 4xx/5xx em todas as corridas; console igual ao da linha de base (A 2, B 12, C 12: ruído conhecido do logo/ORB e do Radix).

## 1. A 8c (alvo principal): delta de `ScriptDuration` sem Profiler, mediana de 3 repetições (com companhia − base)

| medida | linha de base (`perfil-dados.json`, 227c532c) | **tentativa 2** (`tentativa-2-perfil-dados.json`) | linha de aprovação | veredito |
|---|---|---|---|---|
| **8c** delta ms/s | **+101,69** (99,46 a 118,05) · base 7,51 → com 109,21 | **+85,78** (82,93 a 92,13) · base 8,71 → com 93,84 | **≤ +75** | **NÃO PASSOU** (mediana 10,8 acima da linha; as 3 repetições acima de 75) |
| 8c ms/quadro (delta) | +1,69 (1,65 a 1,97) | +1,43 (1,38 a 1,54) | — | — |
| 8c setas desenhadas (amostras com seta, fase "com") | 120/120 | **120/120** (40/40 por repetição) | a seta continua desenhada | igual |
| 8c msg/s recebidas por A (fase "com") | 15,78 | **15,78** (15,76 a 15,79) | mesma carga | igual |
| 8c commits do React por segundo (com) | 37,6 | **38,1** | — | igual |
| 8c tarefas > 50 ms | 0 | **0** | 0 | PASSOU |
| 8c quadros perdidos (base / com, soma das 3 repetições) | ≤ 1 por janela | 1 / 3 | — | igual (ruído) |

Por repetição (script ms/s, base → com; delta): rep 1 9,13 → 92,06 (+82,93); rep 2 8,06 → 93,84 (+85,78); rep 3 8,71 → 100,84 (+92,13). Linha de base: delta [101,69; 118,05; 99,46].

### Como se lê isso (o que é medida e o que NÃO é)
- **Ganho acima do ruído**: o ruído da base é ~±10 ms/s; o ganho mediano é 15,9, as faixas não se tocam. Mas não chegou à linha: faltam ~11 ms/s na mediana e 7,9 ms/s na melhor repetição.
- **`querySelectorAll('[data-colab-path]')` em quem RECEBE, por segundo (janelas "conta" da 8c, fase "com")**: **17,9/s** contra **57,3/s** na linha de base (−69 %); nós devolvidos por segundo 19.813 contra 63.472. Era a previsão do construtor (4 varreduras por render em dev → 1). Isto prova que o índice age.
- **O que ficou igual** (do `contagens_por_s` da mesma corrida): `elementFromPoint` **77,7/s** contra 78,4/s; `getComputedStyle` 998/s contra 1.004/s; `getBoundingClientRect` 299/s contra 308/s.
- **Para onde foi o tempo (perfil, com Profiler ligado, que infla tudo; leitura, NÃO a medida da linha; delta com − base em ms/s, total/inclusivo):** o resolver da seta (a função anônima em `CursoresDoRegistro.tsx`) caiu de **85,1 para 53,5**. Dentro dele, na tentativa 2: `pontoDaAncora` 33,6 + `indiceDosCampos` 19,8 (`montarIndice` 18,9; a montagem do índice agora fica FORA de `pontoDaAncora`, por isso o 85,1 → 33,6 de `pontoDaAncora` sozinho NÃO é a comparação justa). Na base: `pontoDaAncora` 85,1 (dentro dele `campoDoPath` 44,9). Por nativa (self): `querySelectorAll` +29,6 → +13,2; `elementFromPoint` +36,4 → +30,7 (quase igual: 77,7 chamadas/s). O React fora do resolver ficou igual (~16,5 ms/s contra ~16,8: react-dom total 74,1 menos `CursoresDoRegistro` total 57,6, contra 106,5 menos 89,7). **O que sobra, em ordem: `elementFromPoint` ≈ 31, a montagem do índice ≈ 20, React ≈ 17 ms/s** (com Profiler). Decidir a tentativa 3 com isso é do coordenador.
- Perfil ligado × sem perfil: as janelas "perfil" da 8c deram 78,5 a 85,1 ms/s (Profiler ligado, não entra na linha); as janelas "conta" 93,8; 104,1; 101,2 (contadores ligados, não entram na linha). Só as janelas "sem" valem.

## 2. 9c e 6c (`node medida-setas.mjs --campos`, mesma carga da 1b)

Rodei esta medida **duas vezes inteiras** e as duas estão aqui. A **corrida 1** caiu no meio de uma interrupção da sessão do coordenador (a sessão fechou com o meu comando de espera; o processo da medida seguiu até o fim, os 6 portões passaram e os dados estão completos, mas não posso provar que a máquina ficou livre durante a interrupção; a repetição 2 teve uma janela 6c "com" mais alta, 4,88 ms/quadro, com 3 quadros perdidos). Por isso refiz tudo numa **corrida 2**, limpa, e **a corrida 2 é a oficial**. A conclusão por linha é a mesma nas duas. Não repeti para "achar número melhor": a corrida 1 terminou limpa e os dados dela estão aqui. A corrida 2 também teve a repetição 2 mais alta que as outras duas (3,51 ms/quadro, delta +199,46), então a repetição 2 alta NÃO foi da interrupção. **A dispersão do 6c é nova com a tentativa 2 e sem explicação**: o delta do 6c variou 6,6 ms/s na base (222,83 a 229,43) e 2,3 na 1b (209,85 a 212,11), contra ~44 na corrida 2 (155,80 a 199,46) e ~122 na corrida 1 (162,56 a 284,17). A ordem das fases é a mesma da base e da 1b, e lá a repetição 2 não subiu; não investiguei a causa.

| medida | linha de base (b3e8a9d3) | tentativa 1b (43ecd953) | **tentativa 2, corrida 2 (oficial)** | tentativa 2, corrida 1 (interrompida) | linha de aprovação | veredito |
|---|---|---|---|---|---|---|
| **6c** ms/quadro (com, mediana das 3) | 3,96 (base 0,17) | 3,69 | **2,86** (2,85; 3,51; 2,75) · base 0,17 | 3,44 (3,44; 4,88; 2,86) | **≤ 4** | **PASSOU** (mediana; pior repetição da corrida 2 = 3,51) |
| **6c** delta ms/s | +228,19 (222,83 a 229,43) | +211,39 (209,85 a 212,11) | **+161,59** (155,80 a 199,46) · base 9,94 → com 171,43 | +196,01 (162,56 a 284,17) · base 9,33 → com 206,50 | — (ref.) | queda de ~67 ms/s contra a base na mediana; faixas largas (repetição 2) |
| **6c tarefas > 50 ms** (soma das 3 janelas "com") | 0 | 0 | **0** (max 0 ms) | 0 | **0** | **PASSOU** |
| 6c quadros perdidos (base / com) | 2 / 1 | 1 / 1 | 1 / 1 | 2 / 3 | — | igual (ruído) |
| 6c setas desenhadas (amostras com seta) | — | — | 121/121 | 120/120 | — | seta desenhada em todas as amostras |
| **9c** delta ms/s (referência) | +92,31 (83,26 a 92,87) | +10,68 (10,20 a 12,23) | **+11,41** (3,81 a 11,80) · base 16,44 → com 27,21 | +9,08 (6,89 a 12,93) | ref. +10,7 | igual à 1b (quem envia não mudou); a repetição de 3,81 veio de uma base alta (23,35 ms/s, 5 quadros perdidos) |
| 9c ms/quadro (com) | 1,81 | 0,45 | 0,45 | 0,44 | — | igual |
| 9c tarefas > 50 ms | 0 | 0 | 0 | 0 | — | — |
| msg/s enviadas por A na 9c "com" | 7,89 | 7,89 | **7,99** (175 campo + 65 contêiner em 30 s) | 7,93 | limite 8/s | igual; limite 8/s inalterado |
| msg/s que A recebe na 6c "com" | 15,78 | 15,84 | **15,78** (350 campo + 128 contêiner) | 15,38 | — | igual |

Por repetição (script ms/s base → com; delta), corrida 2: 6c base [9,84; 11,77; 9,94] → com [171,43; 211,23; 165,74] → delta [161,59; 199,46; 155,80]; 9c base [16,44; 23,35; 15,41] → com [27,85; 27,16; 27,21] → delta [11,41; 3,81; 11,80]. Corrida 1: 6c base [10,49; 9,28; 9,33] → com [206,50; 293,45; 171,89] → delta [196,01; 284,17; 162,56]; 9c base [15,49; 17,13; 15,38] → com [22,38; 26,21; 28,31] → delta [6,89; 9,08; 12,93].

9c da mesma corrida da 8c (janela "sem" de `w9c`, referência): **+10,69** (10,12 a 11,26), base 15,76 → com 26,45. Igual à 1b.

## 3. Veredito por linha
| linha de aprovação (`melhoria-peso.md`) | resultado | veredito |
|---|---|---|
| 8c ≤ +75 ms/s | **+85,78** (82,93 a 92,13) | **NÃO PASSOU** |
| 6c ≤ 4 ms/quadro | **2,86** (corrida 2; 3,44 na corrida 1) | **PASSOU** |
| 0 tarefas > 50 ms | **0** (8c, 9c e 6c; duas corridas) | **PASSOU** |
| Conjunto da tentativa 2 | uma das três linhas falhou | **NÃO PASSOU** |

Segundo `melhoria-peso.md` ("Tentativa 3 SÓ se 6c ou 8c ainda passar da linha depois de 1 e 2"), a 8c ainda passa da linha. A decisão sobre aceitar a 2 como está, pedir a 3 ou fechar o deploy é do coordenador; não decidi.

## 4. Anomalias e limites desta medida
1. **Interrupção da sessão na corrida 1 da 9c/6c** (descrita na seção 2). A 8c (23h34 a 23h45) terminou ANTES dela e não foi tocada. Dados da corrida 1 ficam guardados (`...-corrida1`), a corrida 2 é a oficial.
2. **StrictMode de dev**: o ganho em dev vem de 4 varreduras por render (2 setas × 2 passagens) para 1; em produção seria de 2 para 1. O perfil mostra que a parte do StrictMode no resolver caiu (3,5 % contra 24 %). A linha de aprovação foi escrita sobre a medida em dev; o número de produção NÃO foi medido.
3. A "antes" da 8c (+101,69; base 7,51) foi medida em outro horário e antes das tentativas 1/1b; a base de agora é 8,71 (1,2 ms/s mais alta). Comparação entre rodadas do mesmo comando e da mesma loja, não entre fases da mesma rodada.
4. 3 repetições; dispersão do delta da 8c agora 9,2 ms/s (base: 18,6). A do 6c é MUITO maior que na base e na 1b nas duas corridas (ver a seção 2): dispersão nova e sem explicação.
5. Modo dev, headless, máquina rápida, 2 setas, uma subcoleção, ponteiro varrendo campos (pior caso). Esta medida só diz peso de script; que a seta nunca caia em lugar errado é assunto dos testes e da revisão.
6. Console/rede sem erro; nenhum 4xx/5xx; nenhum `pageerror`.

## Arquivos desta medida (todos nesta pasta)
`tentativa-2-medida-8c.mjs` (a carga da 8c), `tentativa-2-perfil-dados.json`, `tentativa-2-perfil-resumo.json`, `tentativa-2-perfil.log`, `tentativa-2-perfil-dados/` (12 perfis `.cpuprofile.gz`); 9c/6c corrida 2 (oficial): `tentativa-2-dados-campos.json`, `tentativa-2-campos.log`, `tentativa-2-campos-resumo.txt`; corrida 1: `tentativa-2-dados-campos-corrida1.json`, `tentativa-2-campos-corrida1.log`, `tentativa-2-campos-resumo-corrida1.txt`. Resumos gerados por `node medida-resumo.mjs <json>`. O `medida-dados-campos.json` que o script sobrescreve foi restaurado com `git checkout --` depois de cada corrida.

## Ao fim
`servidor.sh descer` rodado ("Servidor 5199 parado (PID 431)"; `status`: parado, sem PID; porta 5199 livre; nenhum navegador nem script de medida rodando). Nada meu ficou rodando. Portas 5190, 5173 e 5191 não tocadas (ao fim: 5190 e 5191 tinham processo seu escutando, de outros donos; 5173 não tinha ouvinte, e eu não a sondei antes, nada que rodei a toca). Banco: só a cópia local, só a loja do palco (leitura de ids; a página gravou apenas o que o próprio uso grava). Palco NÃO apagado.
