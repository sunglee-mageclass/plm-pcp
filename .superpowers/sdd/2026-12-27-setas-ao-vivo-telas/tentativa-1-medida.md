# Tentativa 1 — medida (cache de quem ENVIA, commit `2088992f`)

Data: 27/dez/2026, 22h36–22h46 (hora local). Quem mediu: agente de medida (Sonnet 5.5), separado de quem construiu. Nenhum código do app nem `docs/regras` foi editado.
Worktree `deploy-e` em `10cd177d` (contém `2088992f`). Servidor 5199 (modo dev) servindo essa worktree: conferi que o `vite.config.palco-5199.mjs` importa `deploy-e` e que o servidor entregava `ancora-dom.ts` com `RECHECA_UNICO_MS`/`criarCacheEnvio` e `CursoresDoRegistro.tsx` com `criarCacheEnvio`.
Medida CONGELADA, igual à da linha de base: mesmo comando (`node medida-setas.mjs --campos`: 9c e 6c, 3 repetições alternadas base→com, com→base, base→com, janelas de 10 s), mesma loja ("Loja Debugger 20261227-2101"), mesma coleção ("Coleção Medida Setas"), mesma subcoleção ("Sub M3"; DOM 26.076 nós / 1.108 `[data-colab-path]`), mesmos 3 usuários, Chromium 149 headless, 1440×900. Semente não refeita (as 2 coleções e as 5 subcoleções cada continuavam lá). Portões das 6 fases: seta de B desenhada em A na fase "com" e ausente na "base" (6/6 ok). Nenhum `pageerror`, nenhum 4xx/5xx; console igual ao da linha de base (A 2, B 12, C 12: o ruído conhecido do logo/ORB e do Radix).

## Resultado em uma frase
**A 9c NÃO passou na linha de aprovação**: delta mediano **+63,44 ms/s** (61,33 a 63,88) contra a linha **≤ +55**, mesmo a melhor das 3 repetições (61,33) fica acima. O ganho é real e acima do ruído (baseline +92,31 → +63,44; −28,9 ms/s, −31 %; as faixas das duas medidas não se tocam), e a 6c não ficou pior de forma mensurável.

## Tabela: linha de base × tentativa 1 (mediana de 3 repetições; delta = com setas − base, repetição a repetição; entre parênteses o menor e o maior)

| medida | linha de base (`medida-dados-campos.json`, commit b3e8a9d3) | tentativa 1 (`tentativa-1-dados-campos.json`) | diferença | linha de aprovação |
|---|---|---|---|---|
| **9c** delta ms/s | **+92,31** (83,26 a 92,87) · base 16,34 → com 108,72 | **+63,44** (61,33 a 63,88) · base 15,90 → com 79,19 | **−28,87 ms/s (−31 %)**; faixas sem sobreposição (maior da tent. 1 = 63,88 < menor da base = 83,26) | **≤ +55 e acima do ruído: NÃO passou** (63,44 > 55; as 3 repetições > 55; acima do ruído: sim) |
| 9c ms/quadro (com) | 1,81 (base 0,27) | 1,32 (base 0,26) | −0,49 | — |
| 9c tarefas > 50 ms / quadros perdidos (base / com) | 0 / 2 e 2 | 0 / 2 e 2 | igual | — |
| 9c mensagens enviadas por A | 7,89/s (175 de campo + 62 de contêiner em 30 s) | 7,89/s (173 de campo + 64 de contêiner em 30 s) | igual (as setas que os outros veem são as mesmas) | limite 8/s inalterado |
| **6c** delta ms/s | **+228,19** (222,83 a 229,43) · base 9,94 → com 238,13 | **+232,34** (223,04 a 251,10) · base 9,66 → com 242,00 | **+4,15 ms/s (+1,8 %)** | "6c sem piorar" |
| 6c ms/quadro (com) | 3,96 (base 0,17) | 4,03 (base 0,16) | +0,07 | (ref. do alvo: ≤ 4 na tentativa 2) |
| 6c tarefas > 50 ms | 0 | 0 | igual | 0 |
| 6c quadros perdidos (base / com) | 2 / 1 | 1 / 2 | igual (ruído) | — |
| 6c mensagens que A recebe | 15,78/s | 15,86/s | igual | — |
| 8c (rajada recebida, delta oficial sem Profiler) | +101,7 (99,5 a 118,1) (`melhoria-peso.md`) | **NÃO medida** (ver abaixo) | — | (é da tentativa 2) |
| **`querySelectorAll('[data-colab-path]')` por segundo** na página de A, janela 9c | **60,0/s** (601, 600, 601 chamadas em ~10 s; `perfil-dados.json`, janelas "conta" da 9c "com") | **38,4/s** (38,1; 38,65; 38,45; 382/387/385 chamadas em ~10 s) | **−21,6/s (−36 %)** | — |

Leitura da 6c: a 6c é "eu rolando, B e C varrendo campos"; A envia só 0,20 msg/s (3 "pos" + 3 "saí" em 30 s), então o cache de quem envia quase não entra e a diferença de +4 ms/s é ruído. A faixa da tentativa 1 (223,04 a 251,10) se sobrepõe à da linha de base (222,83 a 229,43); a repetição 1 (251,10) é a única acima da maior da base (229,43), e as duas outras (232,34 e 223,04) caem dentro da faixa da base ou a menos de 4 ms/s dela. Não afirmo piora nem melhora na 6c; afirmo que não houve mudança além do ruído, e que 0 tarefas > 50 ms se manteve.

## Por repetição (script ms/s, base → com; delta)
- 9c, tentativa 1: base [15,90; 15,75; 16,51] → com [79,78; 79,19; 77,84] → delta [63,88; 63,44; 61,33].
- 9c, linha de base: base [16,01; 16,34; 16,41] → com [108,88; 99,60; 108,72] → delta [92,87; 83,26; 92,31].
- 6c, tentativa 1: base [9,61; 9,66; 10,37] → com [260,71; 242,00; 233,41] → delta [251,10; 232,34; 223,04].
- 6c, linha de base: base [10,24; 9,68; 9,94] → com [233,07; 239,11; 238,13] → delta [222,83; 229,43; 228,19].

Observação: `melhoria-peso.md` anota a base da 9c como +89,5 (80,7 a 90,3), que veio das janelas "sem Profiler" de `medida-perfil.mjs`; o comando congelado desta tentativa é o `medida-setas.mjs --campos`, cuja base é +92,31 (a tabela acima usa esta). Contra os +89,5 o ganho seria −26,1 ms/s; a conclusão (não passou) é a mesma.

## Prova de que o cache age: `querySelectorAll` por segundo
Script novo `tentativa-1-conta-qsa.mjs` (só conta, contador no protótipo antes da janela e restaurado depois; não é a medida de tempo, o contador custa um pouco). Mesma loja/coleção/subcoleção, A passa o ponteiro pelos centros dos campos visíveis com B e C na mesma coleção, parados fora da área, mesmo `varrerCampos` (60 movimentos/s), 3 janelas de 10 s depois de 1 aquecimento de 3 s. Portão: seta de B visível em A (1 seta).

| repetição | duração | `querySelectorAll` (todos) | com `[data-colab-path]` | por segundo | nós devolvidos por segundo |
|---|---|---|---|---|---|
| 1 | 10,03 s | 383 | 382 | **38,1** | 42.220 |
| 2 | 10,01 s | 388 | 387 | **38,65** | 42.820 |
| 3 | 10,01 s | 386 | 385 | **38,45** | 42.607 |
| linha de base (`perfil-dados.json`, 3 janelas "conta" 9c "com") | ~10,01 s | 601 / 600 / 601 | 601 / 600 / 601 | **60,0** | ~66.500 |

Cada chamada devolve 1.108 nós (os `[data-colab-path]` do scope). Tentativa 1: **~38,4 chamadas/s contra 60/s**, 36 % a menos. `elementFromPoint` = 0 em ambos (o lado que envia usa o alvo do evento).
Ressalvas: (a) a contagem da linha de base vem de outra rodada (`medida-perfil.mjs`, janelas "conta"), com o mesmo movimento mas outro script de coleta, e lá o contador só envolvia `Element.prototype.querySelectorAll`; o desta tentativa envolve também `Document.prototype` (sem efeito sobre a contagem com `data-colab-path`: 382 de 383). (b) Meu script achou 8 campos visíveis no laço; a micro-medida da rodada de perfil tinha 9. Muda pouco (o candidato continua trocando a cada ~2 quadros), mas não é idêntico.
Leitura: 38,4/s é maior que os ~30/s que o construtor previu (acerto de ~50 %). Não investiguei a causa. Hipótese NÃO verificada (inferência, não medida): como o candidato muda a cada ~2 quadros (~33 ms), a janela de 250 ms quase não vence sozinha; a diferença pode vir dos pontos que dão âncora de contêiner (64 de 237 mensagens = 27 % nas janelas 9c), se nesses o campo não é conferido como único e então o cache não é gravado e os 2 quadros varrem (30 × 1,27 ≈ 38,1/s, perto dos 38,4 medidos). Só uma contagem por tipo de âncora confirmaria.

## Inferência (NÃO é medida): quanto custa cada varredura
Dois pontos (60 → 38,4 chamadas/s; +92,31 → +63,44 ms/s) dão ≈ **1,34 ms de script por chamada/s** retirada (28,87 ÷ 21,6). Se fosse linear, sobrariam ≈ +12 ms/s com a varredura zerada e a linha de +55 pediria ≲ 32 chamadas/s. São duas medições de rodadas diferentes e a linearidade é suposta: serve só para orientar a próxima ideia, não para prever resultado. (O perfil anterior atribuía ~34 ms/s ao `campoDoPath`; o que se retirou aqui, 28,9 ms/s, é da mesma ordem.)

## 8c (rajada recebida): não medida
O delta oficial da 8c sem Profiler sai de `medida-perfil.mjs`, mas o script não deixa isolar essa parte sem editá-lo: não há opção para pular o Profiler e a janela "conta" nem para rodar só a 8c (as únicas opções são `--rapido`, `--resumir` e `--micro`; ele sempre roda 9c e 8c × (perfil, sem, conta) × (base, com) × 3 repetições). Pela regra do pedido não rodei e não editei. A tentativa 1 mexe só em quem ENVIA (`ancoraDoPonteiro`); quem RECEBE (`pontoDaAncora`, o que a 8c mede) não foi tocado, então a 8c é da tentativa 2.

## Limites desta medida
1. Modo dev, headless, máquina rápida, 2 setas, uma subcoleção (os limites 1–3, 5, 11–13 de `medida-report.md` continuam valendo). A varredura congelada (centro de campo a campo, ~30 campos/s, indo e voltando) troca de candidato a cada ~2 quadros: é o pior caso para um cache de UMA entrada; um usuário real que fica parado em cada campo ganharia mais do que aqui.
2. 3 repetições; a dispersão da tentativa 1 na 9c (2,6 ms/s) é menor que a da base (9,6 ms/s); a da 6c é maior na tentativa 1 (28,1 ms/s) que na base (6,6 ms/s).
3. O contador de `querySelectorAll` é de outra rodada que a da linha de base (ressalva (a) acima).
4. Pelo orçamento de `melhoria-peso.md`: o ganho NÃO caiu no ruído (a 9c melhorou 31 %), então a regra "se o ganho cair no ruído, parar" não é acionada; a decisão sobre uma tentativa a mais é de quem coordena.

## Arquivos desta medida
`tentativa-1-dados-campos.json` (dados crus, 18 janelas; cópia do `medida-dados-campos.json` gerado, que foi restaurado ao do commit com `git checkout --`), `tentativa-1-campos.log` (saída do comando), `tentativa-1-conta-qsa.mjs` / `.json` / `.log` (a contagem de `querySelectorAll`). Resumo gerado por `node medida-resumo.mjs tentativa-1-dados-campos.json`.

## Ao fim
`servidor.sh descer` rodado (5199 parado, sem PID, porta livre); nenhum Chromium/Playwright sobrando. Portas 5190 e 5191 não tocadas (seguem de quem as subiu); 5173 não toquei. Banco: só a cópia local, só a loja do palco (somente leitura de ids; a página gravou apenas o que o próprio uso normal grava). Palco NÃO apagado. `melhoria-peso.md` aparece modificado no `git status` (1 linha acrescentada na tabela de tentativas, linha 1 "PENDENTE") por outra sessão: não é meu e não entrou no commit.
