# Medida de peso das setas ao vivo no Plan. Tecido (Deploy E, parte e)

Data: 27/dez/2026; rodada cheia das 21h22 às 21h37 (hora local). Quem mediu: agente de medida (Sonnet 5.5). Nada de código nem de `docs/regras` foi editado.
Dados crus: `medida-dados.json` (81 janelas). Scripts: `medida-semente.sql`/`.sh`, `medida-sonda.mjs`, `medida-setas.mjs`, `medida-resumo.mjs`.
Rodar de novo: `medida-semente.sh` e `medida-semente.sh "Coleção Medida Setas (estacionamento)"`, subir o 5199 em `deploy-e`, `node medida-setas.mjs`, `node medida-resumo.mjs`.

## Resultado em uma frase
As mensagens ficam dentro do combinado (≤ 8 por segundo por pessoa, 0 sozinho, 0 com a aba escondida). O custo de SCRIPT de quem recebe as setas é real e proporcional ao tamanho da tela: no pior caso medido (eu rolando + 2 setas mexendo) o script sobe de 10,5 para 118 ms/s (**1,97 ms por quadro**, nenhuma tarefa longa, nenhum quadro perdido a mais). Está abaixo do alvo de 4–8 ms/quadro, mas **em modo dev, numa máquina rápida e com 2 setas**: o número de produção não foi medido.

## Tabela da ficha (mediana de 3 repetições; delta = com setas − base, repetição a repetição; entre parênteses o menor e o maior delta)

| # | medida | base | com setas | delta | esperado | passou? |
|---|---|---|---|---|---|---|
| 1 | mensagens/s no WebSocket, 2 pessoas mexendo (B e C enviam; A só recebe) | A recebe 0 | B envia **7,89/s**, C envia **7,89/s**; A recebe **15,79/s** (só `cursor_pos`; 3 "saí" em 3 janelas) | — | até 8 por pessoa | **passou** |
| 2 | mensagens/s com UMA pessoa só no registro (A mexe o mouse 10 s, B e C no outro registro) | A envia **0,00/s**, recebe 0 | (com companhia, mesmo movimento: A envia 7,93/s) | 0 enviadas | 0 | **passou** |
| 3 | mensagens/s com a aba de quem envia escondida (A mexe 10 s com B e C na tela) | — | A envia **0,00/s** | — | 0 | **passou** (visibilidade SIMULADA, ver limites) |
| 4 | script/s em 10 s de movimento (A, B e C mexendo; 60 movimentos/s cada) | 13,55 ms/s | 76,27 ms/s | **+61,95** (61,20 a 65,06) | anotar | anotado: 1,27 ms/quadro (base 0,23) |
| 5 | script/s ao ROLAR com a seta de B desenhada (B mexe 1 px a cada 2 s) | 11,92 ms/s | 107,68 ms/s | **+94,86** (94,28 a 98,24) | anotar | anotado: 1,79 ms/quadro (base 0,20) |
| 6 | eu rolando 10 s + B e C mexendo (2 setas, não 3): script/s | 10,53 ms/s | 118,22 ms/s | **+107,90** (105,81 a 110,08) | ~4–8 ms/quadro, nenhuma > 50 ms | **passou**: 1,97 ms/quadro (base 0,18); tarefas longas > 50 ms: 0 em todas as janelas; quadros perdidos 2 base / 2 com (somando as 3 repetições: sem perda a mais); maior intervalo entre quadros 33–34 ms, igual na base e nas setas |
| 7 | 1 seta PARADA, ninguém mexendo (só o relógio de 250 ms) | 9,31 ms/s | 33,41 ms/s | **+24,27** (24,04 a 25,08) | anotar | anotado: 0,56 ms/quadro (base 0,15); 6 janelas de 3,5 s por repetição, dentro dos 5 s de validade |
| 8 | rajada recebida: A parado, B e C mexendo sem parar | 9,21 ms/s | 91,19 ms/s | **+81,61** (80,01 a 81,98) | anotar | anotado: 1,52 ms/quadro (base 0,15); conta derivada ≈ **5,2 ms de script por mensagem recebida** (81,61 ÷ 15,79) |
| 9 | ponteiro sobre a grade, o MESMO movimento de A com e sem companhia (B e C na tela, parados e fora da área) | 15,29 ms/s | 21,05 ms/s | **+5,76** (2,95 a 6,18) | anotar | anotado: 0,35 ms/quadro (base 0,25) |
| ref | ocioso (ninguém mexe, nenhuma seta): só presença na tela | 9,12 ms/s | 9,06 ms/s | +0,20 (−0,34 a +1,02) | — | sem diferença mensurável: **estar na tela com companhia, sem seta, não custa nada** |

Leitura rápida do delta em fração da linha de execução (1000 ms/s): +62 ms/s = 6 %, +95 = 9,5 %, +108 = 10,8 %, +24 = 2,4 %, +82 = 8 %, +6 = 0,6 %.
Todas as medidas com seta têm delta bem maior que a dispersão entre repetições (entre repetições a base varia de 0,5 a 1,8 ms/s e o delta, de 1,0 a 4,3 ms/s), exceto a de nº 9, cuja dispersão (3 a 6 ms/s) é maior em proporção: o custo de apontar sobre a grade com companhia é pequeno e da ordem de 3 a 6 ms/s.

### Mensagens do canal de setas (só o tópico do cursor da coleção; presença e heartbeat não entram)
| janela | quem | enviadas/s | recebidas/s | tipos |
|---|---|---|---|---|
| 2 pessoas mexendo (com) | A (parado) | 0,00 | 15,79 | `cursor_pos` 471, `cursor_sai` 3 em 30 s |
| 2 pessoas mexendo (com) | B | 7,89 | 7,89 (de C) | `cursor_pos` 234 + `cursor_sai` 3 |
| 2 pessoas mexendo (com) | C | 7,89 | 7,89 (de B) | `cursor_pos` 237 |
| A mexe sozinho no registro (base) | A | **0,00** | 0,00 | nada |
| A mexe com companhia, B e C parados (com) | A | 7,93 | 0,00 | `cursor_pos` 238 |
| A escondida mexendo (com) | A | **0,00** | 0,00 | nada |
| B com a seta "quase parada" (jitter 1 px/2 s) | B | 0,50 | — | `cursor_pos` 15 |
Como contar: o broadcast do cursor viaja em frame BINÁRIO do realtime; decodifiquei o formato do `realtime-js` (tipos 3 e 4) e conferi com a contagem: 20 mensagens por pessoa em 2,5 s na rodada rápida = 8/s.

## Tamanho do DOM (igual em todas as 81 janelas)
`<main>` que rola (o scope): **26.076 nós** (`scope.querySelectorAll('*').length`), **1.108** `[data-colab-path]`, `scrollHeight` 42.210 px, `clientWidth` 1.439 px (viewport 1440×900).

## A coleção semeada (loja do palco "Loja Debugger 20261227-2101")
Forma da maior coleção da cópia local (só contagem), por INSERT do cadastro + `salvar_plan_tecido` + `plan_tecido_criar_cards`, sob os claims do `dbg-editor-a` (os mesmos RPCs que a tela usa; uma transação só):
5 subcoleções · 32 linhas · **502 slots** (193 com card + 309 vagas, a mesma proporção da coleção de referência) · **328 materiais** (216 tecido + 112 forro) · **707 variantes** · 193 modelos. Conferido por consulta depois: tudo com o `tenant_id` do palco (0 linhas fora da loja).
O brief dizia "~500 slots (cards)": os 502 slots são 193 cards e 309 vagas; a tela abre UMA subcoleção por vez. **Medi a maior subcoleção da semente ("Sub M3": 42 cards + 70 vagas = 112 itens)**, que é o que o `<main>` mostra (a lista das 5 subcoleções soma 193 modelos). Renderiza completo, sem 4xx/5xx.
Há uma 2ª coleção idêntica ("Coleção Medida Setas (estacionamento)"), usada só para B e C ficarem numa tela do mesmo peso, mas FORA do canal da coleção medida.

## Método
- Playwright (Chromium 149.0.7827.55) **headless**, 1 contexto por usuário, viewport 1440×900 igual nos 3. A = `dbg-editor-a` (o medido), B = `dbg-editor-b`, C = `dbg-leitor`. **2 setas** (B e C), não 3. Mac M4, 10 núcleos, 16 GB.
- Servidor: vite dev na 5199 servindo a worktree `deploy-e` (conferido no `vite.config.palco-5199.mjs`). Modo dev: o absoluto vem inflado; o julgamento é pelo delta.
- Duas fases que se alternam entre as repetições (base→com, com→base, base→com): **com** = B e C abrem a mesma coleção que A; **base** = B e C abrem a coleção-irmã (mesmo peso de tela, mesmo laço de mouse, mesmo CPU), então A fica sozinho no registro. Assim o delta mede as setas, não a disputa por CPU.
- Por janela: `Performance.getMetrics` do CDP em A (delta de `ScriptDuration`, `TaskDuration`, `LayoutDuration`, `RecalcStyleDuration` ÷ tempo), `PerformanceObserver('longtask')`, contagem de quadros e de intervalos entre quadros com `requestAnimationFrame` dentro da página (quadro perdido = intervalo > 25 ms, contado em múltiplos de 16,7 ms), e a contagem de `[data-cursores-do-registro] [data-cursor-ao-vivo]` amostrada a cada 15 quadros (~4/s).
- Seta confirmada DESENHADA: portão antes de cada fase (a seta de B aparece em A na fase "com" e NÃO aparece na "base": 6/6 ok) e amostragem durante a janela: setas presentes em 120/120 amostras nas medidas 4, 5, 6 e 8 e 252/252 na 7; 0 amostras com seta na base e na medida 9 (B e C paradas fora da área, de propósito).
- Frames do WebSocket: CDP `Network.webSocketFrameSent/Received` nas 3 páginas, só o tópico `colab-cursor:plan-tecido:<coleção>`.
- Movimento: `page.mouse.move` ~60/s (Lissajous na área da grade), 10 s por janela (A: 60 movimentos/s medidos). Rolagem: `page.mouse.wheel` em vai-e-vem curto de ~200 px (a seta fica em quadro), **27–29 rodadas/s** reais (o limite do Playwright, não 60).
- Medida 7: B mexe UMA vez, A mede de +0,8 s a +4,3 s (3,5 s, dentro dos 5 s em que a posição vale) e B sai; 6 janelas por repetição, somadas.
- Medida 3: `Object.defineProperty(document, "visibilityState", { get: () => "hidden" })` + `visibilitychange`; restaurado depois.
- Antes de cada janela: topo da tela e os 3 mouses PARADOS FORA da área (rodapé), esperando a seta antiga sumir; uma janela de aquecimento descartada por fase. Medi o **ocioso** como referência.
- 3 repetições; mediana; dispersão = menor e maior delta.

## Limites (o que esta medida NÃO diz)
1. **Modo dev** (React em desenvolvimento, sem minificação): o absoluto de produção ficaria menor; não medi o build de produção.
2. **Headless**, máquina rápida (M4); em máquina mais fraca o número sobe (não medido).
3. **2 setas**, não 3; **uma subcoleção** (112 itens) por vez, não as 5 juntas (a tela não as mostra juntas).
4. **Aba escondida SIMULADA**: o `visibilityState` sobrescrito só testa o ramo do código; o `requestAnimationFrame` continua rodando, então o cálculo do ponteiro (`ancoraDoPonteiro`) ainda roda e só o envio é cortado (script/s na janela 3: 19,3 ms/s contra 21,1 ms/s na janela 9 com a aba visível). Aba escondida de verdade (navegador com janela) não foi medida.
5. **Rolagem a 27–29 rodadas/s**, abaixo de um trackpad real (60+); o custo por quadro vale (a reposição é limitada a 1 por quadro), mas o número de eventos de rolagem é menor que o real.
6. O CDP `Network.enable` fica ligado nas 3 páginas (preciso dele para contar frames); com setas chegam mais frames, então o delta pode estar levemente inflado por isso (não medido).
7. A medida 7 só existe dentro dos 5 s de validade da posição (depois a seta some sozinha).
8. O custo por mensagem (≈ 5,2 ms) é conta derivada do delta ÷ mensagens/s, não uma medição direta por chamada. Não perfilei qual parte (React, `campoDoPath`, `elementFromPoint`, estilo) domina; **não afirmo a causa**.
9. Não variei o tamanho do DOM, então não sei como o custo cresce com ele (a fórmula do código lê os 1.108 campos marcados a cada reposição, mas isso é leitura de código, não medida).
10. Pessoas diferentes veem telas de tamanhos diferentes: a âncora `tela:W:H` só desenha com o mesmo tamanho; todos os 3 usuários tinham a mesma janela.

## Erros de navegador observados
Nenhum `pageerror`, nenhum 4xx/5xx. Só os ruídos conhecidos: `ERR_BLOCKED_BY_ORB` do logo (Storage local vazio) e o aviso do Radix "DialogContent requires a DialogTitle".

## O que ficou no banco (cópia local, loja do palco; **não apaguei o palco**: o coordenador decide)
- Loja: **"Loja Debugger 20261227-2101"** (`tenant_id` `ca1b0a6f-1a51-496c-a349-9d98c154e579`), 3 usuários `dbg-editor-a/-b/-leitor` (`palco/atual.json`).
- Cadastro criado nela: 6 linhas, 4 categorias de produto, 3 categorias de tecido, 12 cores, 48 artigos, 144 variantes de tecido.
- 2 coleções ("Coleção Medida Setas" e "…(estacionamento)"), 386 modelos, 2 planos de tecido com 502 slots cada.
- Mais as linhas de auditoria e de versão que os RPCs e gatilhos do sistema gravam ao salvar. Nada fora dessa loja nas tabelas do plano e em `modelos` (conferido por consulta); o `audit_log` global não foi conferido linha a linha.
- O servidor 5199 foi descido e os navegadores fechados no fim.
