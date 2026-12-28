# Tentativa 1b — medida (índice de quem ENVIA, commit `43ecd953`)

Data: 27/dez/2026, 23h00–23h12 (hora local; primeira janela medida 23h05). Quem mediu: agente de medida (Sonnet 5.5), separado de quem construiu. Nenhum código do app, nenhum `docs/regras` e nem `melhoria-peso.md` foi editado.
Worktree `deploy-e` em `398992b1` (`git log --oneline -4`: `398992b1` relatório da 1b, `43ecd953` o índice, `ac44e891`, `e0686d7d`; contém `43ecd953`). Servidor 5199 (modo dev) servindo essa worktree: o `vite.config.palco-5199.mjs` importa `.../worktrees/deploy-e/vite.config.ts` e tem `REPO = .../worktrees/deploy-e`; o `ancora-dom.ts` entregue por `http://localhost:5199/src/lib/colab/ancora-dom.ts` traz `montarIndice` (3 linhas), `AMBIGUO` (3 linhas) e `mapa` (14 linhas), isto é, o código novo.
Medida CONGELADA, igual à da linha de base e à da tentativa 1: mesmo comando (`node medida-setas.mjs --campos`: 9c e 6c, 3 repetições alternadas base→com, com→base, base→com, janelas de 10 s), mesma loja ("Loja Debugger 20261227-2101"), mesma coleção ("Coleção Medida Setas"), mesma subcoleção ("Sub M3"; DOM 26.076 nós / 1.108 `[data-colab-path]`, igual), mesmos 3 usuários, Chromium 149 headless, 1440×900. Semente não refeita (a loja, a coleção e a Sub M3 continuavam lá). Portões das 6 fases: seta de B desenhada em A na fase "com" e ausente na "base" (6/6 ok). Nenhum `pageerror`, nenhum 4xx/5xx; console igual ao da linha de base e da tentativa 1 (A 2, B 12, C 12: ruído conhecido do logo/ORB e do Radix).

## Resultado em uma frase
**A 9c PASSOU na linha de aprovação**: delta mediano **+10,68 ms/s** (10,20 a 12,23) contra a linha **≤ +55**; as 3 repetições ficam abaixo de 55 e abaixo do menor delta da linha de base (83,26), isto é, acima do ruído (as faixas não se tocam). **A 6c não piorou**: +211,39 ms/s (209,85 a 212,11) contra +228,19 (222,83 a 229,43) da base; 3,69 ms/quadro contra 3,96; 0 tarefas > 50 ms. `querySelectorAll('[data-colab-path]')` na janela 9c: **4,0/s** (contra 60/s na base e 38,4/s na tentativa 1).

## Tabela: linha de base × tentativa 1 × tentativa 1b (mediana de 3 repetições; delta = com setas − base, repetição a repetição; entre parênteses o menor e o maior)

| medida | linha de base (`medida-dados-campos.json`, b3e8a9d3) | tentativa 1 (`tentativa-1-dados-campos.json`, 2088992f) | **tentativa 1b** (`tentativa-1b-dados-campos.json`, 43ecd953) | linha de aprovação / leitura |
|---|---|---|---|---|
| **9c** delta ms/s | **+92,31** (83,26 a 92,87) · base 16,34 → com 108,72 | **+63,44** (61,33 a 63,88) · base 15,90 → com 79,19 | **+10,68** (10,20 a 12,23) · base 16,28 → com 27,00 | **≤ +55 e acima do ruído: PASSOU** (10,68 ≤ 55; maior repetição 12,23 < menor da base 83,26). Ganho contra a base: −81,63 ms/s (−88 %); contra a tentativa 1: −52,76 (−83 %) |
| 9c ms/quadro (com) | 1,81 (base 0,27) | 1,32 (base 0,26) | **0,45** (base 0,27) | — |
| 9c tarefas > 50 ms | 0 | 0 | 0 | 0 |
| 9c quadros perdidos (base / com) | 2 / 2 | 2 / 2 | 3 / 0 | igual (ruído) |
| **6c** delta ms/s | **+228,19** (222,83 a 229,43) · base 9,94 → com 238,13 | **+232,34** (223,04 a 251,10) · base 9,66 → com 242,00 | **+211,39** (209,85 a 212,11) · base 10,15 → com 221,68 | "6c sem piorar": **não piorou** (−16,80 ms/s contra a base, −7,4 %; faixa da 1b abaixo da faixa da base, sem tocar: 212,11 < 222,83) |
| 6c ms/quadro (com) | 3,96 (base 0,17) | 4,03 (base 0,16) | **3,69** (base 0,17) | (ref. do alvo da tentativa 2: ≤ 4) |
| 6c tarefas > 50 ms | 0 | 0 | 0 | 0 |
| 6c quadros perdidos (base / com) | 2 / 1 | 1 / 2 | 1 / 1 | igual (ruído) |
| **`querySelectorAll('[data-colab-path]')` por segundo** na página de A, janela 9c | **60,0/s** (601, 600, 601 chamadas em ~10 s; `perfil-dados.json`) | **38,4/s** (382/387/385 em ~10 s) | **4,0/s** (40, 40, 40 em 10,01 s; todas as `querySelectorAll`: 41 = 4,1/s; `tentativa-1b-conta-qsa.json`) | previsão do construtor: ≲ 4/s. **Bateu** (1 varredura a cada 250 ms) |
| nós devolvidos por `querySelectorAll` por segundo (9c) | ~66.500 | ~42.600 | **~4.426** | — |
| `elementFromPoint` por segundo (9c) | 0 | 0 | 0 | — |
| msg/s enviadas por A na 9c "com" (limite 8/s) | 7,89 (175 de campo + 62 de contêiner em 30 s) | 7,89 (173 de campo + 64 de contêiner) | **7,89** (**176** de campo + **61** de contêiner; 74 % campo / 26 % contêiner) | igual; limite 8/s inalterado |
| msg/s enviadas por B e por C na 6c "com" | 7,90 e 7,87 (165+73 e 177+60) | 7,93 e 7,93 (172+67 e 181+58) | 7,94 e 7,90 (177+62 e 174+64) | igual |
| msg/s que A recebe na 6c "com" | 15,78 (342 campo + 133 contêiner) | 15,86 (353 + 125) | 15,84 (351 + 126) | igual |
| 8c (rajada recebida, delta oficial sem Profiler) | +101,7 (99,5 a 118,1) (`melhoria-peso.md`) | não medida | **NÃO medida** | é da tentativa 2 (quem RECEBE não mudou) |

Nota sobre as linhas de msg: "campo" = âncora `c:…` (`cursor_pos_campo`), "contêiner" = âncora de tela/contêiner (`cursor_pos_tela`), como o `medida-resumo.mjs` as separa; as mesmas setas chegam aos outros, então a mistura campo × contêiner ficou igual à da base. Na 1b, com essa mesma mistura, a contagem deu 1 varredura por prazo de 250 ms (contagem total; NÃO contei por tipo de âncora). Isto não confirma nem refuta a hipótese da tentativa 1 sobre o que explicava os 38/s do cache de 1 entrada.

## Por repetição (script ms/s, base → com; delta)
- 9c, tentativa 1b: base [16,22; 16,32; 16,28] → com [26,42; 27,00; 28,51] → delta [10,20; 10,68; 12,23].
- 9c, tentativa 1: base [15,90; 15,75; 16,51] → com [79,78; 79,19; 77,84] → delta [63,88; 63,44; 61,33].
- 9c, linha de base: base [16,01; 16,34; 16,41] → com [108,88; 99,60; 108,72] → delta [92,87; 83,26; 92,31].
- 6c, tentativa 1b: base [9,54; 10,15; 10,29] → com [219,39; 222,26; 221,68] → delta [209,85; 212,11; 211,39].
- 6c, tentativa 1: base [9,61; 9,66; 10,37] → com [260,71; 242,00; 233,41] → delta [251,10; 232,34; 223,04].
- 6c, linha de base: base [10,24; 9,68; 9,94] → com [233,07; 239,11; 238,13] → delta [222,83; 229,43; 228,19].

## Contagem de `querySelectorAll` (prova de que o índice age)
Script `tentativa-1-conta-qsa.mjs` (o mesmo da tentativa 1, sem alteração): contador no protótipo antes da janela e restaurado depois; mesma loja/coleção/subcoleção; A passa o ponteiro pelos centros dos campos visíveis (8 campos no laço) com B e C parados fora da área, `varrerCampos` a ~60 movimentos/s, 1 aquecimento de 3 s e 3 janelas de 10 s. Portão: seta de B visível em A (1 seta).

| repetição | duração | `querySelectorAll` (todos) | com `[data-colab-path]` | por segundo | nós devolvidos por segundo | `getBoundingClientRect` |
|---|---|---|---|---|---|---|
| 1 | 10,01 s | 41 | 40 | **4,0** | 4.428 | 2.132 |
| 2 | 10,01 s | 41 | 40 | **3,99** | 4.426 | 2.138 |
| 3 | 10,01 s | 41 | 40 | **3,99** | 4.426 | 2.138 |
| tentativa 1 | ~10,01 s | 383 / 388 / 386 | 382 / 387 / 385 | 38,1 / 38,65 / 38,45 | ~42.600 | — |
| linha de base | ~10,01 s | 601 / 600 / 601 | 601 / 600 / 601 | 60,0 | ~66.500 | — |

Cada chamada devolve 1.108 nós (40 × 1.108 = 44.320 por janela). 40 chamadas em 10,01 s = exatamente 1 varredura por prazo de 250 ms, e a diferença de 1 chamada (41 contra 40) é uma `querySelectorAll` que não pede `data-colab-path`. Os movimentos de cada janela foram 596/600/600 (campos 8). Ressalva herdada da tentativa 1: a contagem da linha de base vem de outra rodada/script de coleta (`medida-perfil.mjs`), e o contador custa um pouco de tempo; a tentativa 1 e a 1b usam o mesmo script, o mesmo movimento e 8 campos no laço; a linha de base vem de outro script de coleta, com 9 campos no laço (ressalva (b) da `tentativa-1-medida.md`), e o mesmo DOM de 1.108 `[data-colab-path]`.

## Inferência (NÃO é medida)
A tentativa 1 extrapolou ≈ 1,34 ms de script por chamada/s retirada e ≈ +12 ms/s com a varredura zerada; nessa linha, 4 chamadas/s dariam ≈ +17 ms/s. A 9c deu **+10,68**, abaixo disso: a linearidade suposta não vale em detalhe (uma varredura do índice faz 1 `querySelectorAll` + 1.108 `getAttribute`, e o ponto de comparação veio de rodadas diferentes). Não tiro conclusão sobre o que compõe os +10,68 ms/s restantes (0,18 ms/quadro); o `medida-resumo.mjs` ainda os classifica como "diferença real" entre ter e não ter companhia.

## 6c: o que dá e o que não dá para afirmar
- A 6c não piorou além do ruído; veio mais baixa que a base (+211,39 contra +228,19; as faixas não se tocam) e que a tentativa 1 (+232,34).
- NÃO atribuo essa queda de ~17 ms/s à 1b: na 6c o A só envia 0,20 msg/s (3 "pos" + 3 "saí" em 30 s), então o índice de quem envia quase não entra na conta; quem trabalha na 6c é o lado que recebe (A recebe ~15,8 msg/s), que não mudou. A queda pode ser deriva entre rodadas (outra hora, outra carga da máquina); não investiguei. Para a decisão basta: sem piora, 0 tarefas > 50 ms, 3,69 ms/quadro.

## Limites desta medida
1. Modo dev, headless, máquina rápida, 2 setas, uma subcoleção (os limites 1–3, 5, 11–13 de `medida-report.md` continuam valendo). A varredura congelada (centro de campo a campo, ~30 campos/s, 8 campos visíveis no laço de contagem) troca de campo a cada ~2 quadros: favorece o índice (todos os 8 campos estão no mesmo mapa por 250 ms); não medi um usuário que fica parado em cada campo.
2. 3 repetições; dispersão do delta da 9c na 1b: 2,03 ms/s (10,20 a 12,23); a da base foi 9,6 ms/s; da 6c na 1b: 2,26 ms/s (contra 6,6 na base e 28,1 na tentativa 1).
3. A linha de base e a tentativa 1 foram medidas em outras rodadas (outro horário); a comparação é entre rodadas do mesmo comando e da mesma loja, não entre fases da mesma rodada.
4. Não medi quem RECEBE (8c) nem o custo de uma tela que recria campos a cada render (preocupação 2 do relatório do construtor): a 1b nunca fica pior que a tentativa 0 nessas chamadas, mas isto não foi medido aqui.
5. Esta medida diz só o peso de script; que a seta nunca caia em lugar errado é assunto dos testes e da revisão (`colab-ancora-dom` 120, `cursores-do-registro` 46 foram rodados pelo construtor, não por mim).

## Arquivos desta medida
`tentativa-1b-dados-campos.json` (dados crus, 18 janelas; cópia do `medida-dados-campos.json` gerado, que foi restaurado ao do commit com `git checkout --`), `tentativa-1b-campos.log` (saída do comando), `tentativa-1b-conta-qsa.json` / `.log` (a contagem; o `tentativa-1-conta-qsa.json` que o script sobrescreve foi restaurado com `git checkout --`). Resumo gerado por `node medida-resumo.mjs tentativa-1b-dados-campos.json`.

## Ao fim
`servidor.sh descer` rodado ("Servidor 5199 parado (PID 87551)"; sem PID, porta 5199 livre); nenhum navegador meu aberto. Portas 5190, 5173 e 5191 não tocadas. Banco: só a cópia local, só a loja do palco (somente leitura de ids; a página gravou apenas o que o próprio uso normal grava). Palco NÃO apagado.
