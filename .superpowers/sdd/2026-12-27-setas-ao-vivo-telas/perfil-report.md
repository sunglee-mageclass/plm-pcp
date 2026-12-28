# Perfil do custo das setas ao vivo no Plan. Tecido (Deploy E, parte e)

Data: 27/dez/2026; piloto 21h55, rodada cheia 21h59–22h10 (hora local). Quem mediu: agente de perfil (Sonnet 5.5). **Só mediu**: nenhum código do app nem `docs/regras` foi editado. Banco: só a cópia local (127.0.0.1:54422), só a loja do palco "Loja Debugger 20261227-2101", "Coleção Medida Setas" e a subcoleção "Sub M3" (a semente já existia; não semeei de novo). Servidor 5199 com a worktree `deploy-e` (config conferido: importa `deploy-e`), modo dev, Chromium 149 headless, Mac M4. Portas 5190, 5173 e 5191 não foram tocadas. No fim: `servidor.sh descer` ("parado") e nenhum navegador aberto.

Dados: `perfil-dados.json` (todas as janelas), `perfil-resumo.json` (resumo agregado), `perfil-dados/*.cpuprofile.gz` (12 perfis crus, 1 por fase × cenário × repetição), `perfil-w9c-com-rep2.cpuprofile` e `perfil-w8c-com-rep2.cpuprofile` (2 perfis crus sem compactar, abrem no DevTools > Performance > Load profile). Script: `medida-perfil.mjs` (`node medida-perfil.mjs`; `--rapido` = piloto; `--resumir` = só reagrega os perfis salvos). Auxiliares que só leem os perfis salvos: `medida-perfil-corridas.mjs` (corridas por segundo de uma função, ex.: `calcular` 58,6/s na 9c) e `medida-perfil-corridas-strict.mjs` (separa o caminho normal da passagem repetida do StrictMode, ex.: `CursoresAoVivo2` 20,0 + 19,4 por segundo). `node medida-perfil.mjs --micro` refaz só a micro-medida das âncoras de contêiner (sobe o 5199 antes).

## Resumo (o que decide a próxima tentativa)

1. **Delta de script, sem perfil, mediana de 3 repetições alternadas (com setas − base):** **9c (quem ENVIA) +89,5 ms/s** (80,7 a 90,3; 1,48 ms/quadro) e **8c (quem RECEBE, âncoras de campo) +101,7 ms/s** (99,5 a 118,1; 1,69 ms/quadro). A base da 8c que faltava é **7,5 ms/s** (com setas 109,2 ms/s). Nenhuma tarefa longa (> 50 ms) em nenhuma janela.
2. **9c: o custo de JS é todo `campoDoPath`.** No perfil, de cada 36 ms/s que o ponteiro de A gasta em `calcular`/`ancoraDoPonteiro`, **34,4 ms/s (95 %) são `campoDoPath`**: `querySelectorAll('[data-colab-path]')` (+22,9 ms/s líquidos), o laço de `getAttribute` (+3,4) e o laço em JS (+7,2). Roda **60 vezes por segundo** (1 por quadro, não 8), e cada chamada devolve e percorre **1.108 nós**.
3. **8c: o resolver da seta (`pontoDaAncora`) é 85 de ~120 ms/s de tempo ocupado a mais (71 %):** `campoDoPath` 44,9 ms/s (37 %), `elementFromPoint` 36,4 ms/s (30 %), React fora do resolver ~22 ms/s (18 %), `(program)` + GC ~13 ms/s (11 %). `pontoDaAncora` roda **78 vezes por segundo em dev para 15,8 mensagens por segundo**: 2 setas × ~20 renders por segundo (15,8 de mensagens + 4 do relógio de 250 ms) × 2 passagens do StrictMode (só dev, e a passagem repetida é mais barata: ~24 % do tempo do resolver, ~50 % das chamadas); em produção ≈ 39 por segundo e ≈ 64 dos 85 ms/s do resolver (equivalente, não medido).
4. **Não é custo aqui:** `getComputedStyle` (0,03 ms/s no envio, 0,15 ms/s no recebimento, ~150 ns por chamada, mesmo com ~1.000 chamadas por segundo), layout e recálculo de estilo forçados (LayoutDuration Δ ≈ 0; RecalcStyle Δ 0 no envio e +1 ms/s no recebimento), envio da mensagem (`supabase/realtime` ≤ 1,2 ms/s).
5. **Hipóteses sustentadas pelos números:** (H1) a varredura do `scope` inteiro por chamada em `campoDoPath`; (H2, só no recebimento) o resolver refeito para as 2 setas a cada render, com `elementFromPoint` por seta. H1 domina as duas pontas; H2 só existe na 8c. **A 8c está inflada pelo StrictMode de dev (~24 % do tempo do resolver); a 9c não** (o cálculo dela roda em `requestAnimationFrame`, fora do render do React).

## 1. Como medi (resumo; o método completo está em `medida-report.md`)

- Mesmo palco, mesma coleção, mesma Sub M3 (DOM do `<main>` 26.076 nós, 1.108 `[data-colab-path]`), 3 usuários (A = `dbg-editor-a` é o medido; B = `dbg-editor-b`; C = `dbg-leitor`), viewport 1440×900, 2 setas (B e C). Duas fases alternadas entre as repetições (base→com, com→base, base→com): **com** = B e C na mesma coleção que A; **base** = B e C na coleção "(estacionamento)" (mesmo movimento, mesma CPU, A sozinho no registro). Portão antes de cada fase (seta de B aparece em A na fase com e não na base): **6/6 ok**.
- **9c (quem envia):** A passa o ponteiro pelos centros dos campos marcados (2 quadros por campo, ~30 campos/s, 100 % sobre campo; 60 movimentos/s), B e C parados fora da área. **8c (quem recebe):** A parado; B e C passam pelos centros dos campos marcados sem parar (C no sentido inverso). 10 s por janela, 1 janela de aquecimento descartada por fase e 3 s de aquecimento da mesma atividade antes das 3 janelas de cada cenário; a ordem dos tipos gira entre as repetições (perfil, sem, conta / sem, conta, perfil / conta, perfil, sem), para a 1ª janela não ser sempre a fria.
- Cada janela existe em 3 tipos: **perfil** (CDP `Profiler` ligado, amostragem de 100 µs, `.cpuprofile` cru salvo), **sem** (sem Profiler: **daqui sai o delta de `ScriptDuration`**, igual à medida anterior) e **conta** (contadores nas chamadas nativas do DOM: `querySelectorAll`, `getAttribute`, `getComputedStyle`, `getBoundingClientRect`, `elementFromPoint`, `contains`, `closest`; só contagem, restaurados no fim da janela; mais os commits do React, por um gancho mínimo do DevTools instalado antes do app carregar na página de A).
- Mais uma **micro-medida** das funções reais de `ancora-dom.ts` (import dinâmico do módulo, só leitura) em laço apertado no DOM real e limpo: é o piso do custo por chamada. A micro-medida das âncoras de **contêiner** foi **refeita** (`node medida-perfil.mjs --micro`): a 1ª versão usava um ponto fora da caixa visível do `scope` no recebimento e um alvo igual ao próprio `scope` no envio (sem subida de ancestrais), e dava 1,5–1,7 µs, o que não era custo de resolução de verdade.
- Agregação do perfil: **self** = tempo da própria função (as chamadas nativas do DOM aparecem como funções próprias, `querySelectorAll`, `elementFromPoint` etc.); **total** = inclusivo (cada função conta uma vez por amostra). "Ocupado" = tudo que não é ocioso (JS, nativas, `(program)`, GC). **10 ms/s = 1 % da linha de execução.** Os números do perfil são a média das 3 repetições (min–max ao lado).

## 2. Delta de script sem perfil (a linha de base que faltava para a 8c)

| medida | base (B e C no estacionamento) | com setas (B e C na coleção) | delta mediana (menor a maior) | ms/quadro (delta) | observação |
|---|---|---|---|---|---|
| **9c** A passa pelos campos, B e C parados | 15,52 ms/s | 105,32 ms/s | **+89,52** (+80,66 a +90,28) | +1,48 (1,34 a 1,50) | A envia 7,9 msg/s; 0 tarefas longas; bate com a 9c anterior (+92,3; 83,3 a 92,9) |
| **8c** A parado, B e C varrendo campos | **7,51 ms/s** | 109,21 ms/s | **+101,69** (+99,46 a +118,05) | +1,69 (1,65 a 1,97) | A recebe 15,8 msg/s (campo 11,5/s + contêiner 4,4/s); setas desenhadas em 120/120 amostras; 0 tarefas longas; quadros perdidos ≤ 1 |

Para comparar: a medida 8 da 1ª rodada (B e C quase só em âncoras de contêiner) deu +81,6 ms/s; com âncoras de campo, +101,7. As âncoras de campo acrescentam ~+20 ms/s sobre o que já existe com contêiner (ver a ressalva na seção 7).

## 3. 9c: em quem ENVIA, onde vai o tempo

Perfil de A com B e C parados na mesma coleção (média de 3; ocupado **99,65 ms/s** na fase com e **36,95 ms/s** na base, ou seja **+62,7 ms/s** de tempo ocupado a mais; 880 ms/s ocioso).

Delta de tempo ocupado por parte (com − base, ms/s e % de +62,7):

| parte | ms/s | % |
|---|---|---|
| `campoDoPath` (inclusivo) | **+34,4** | **55 %** |
| · `querySelectorAll('[data-colab-path]')` (nativa) | +22,9 | 37 % |
| · laço em JS dentro de `campoDoPath` (self) | +7,2 | 11 % |
| · `getAttribute` (nativa, 48 mil chamadas/s) | +3,4 | 5 % |
| resto de `ancoraDoPonteiro`/`calcular` (self 1,0; `ancestralInstavelNoEnvio` 0,3; `getBoundingClientRect` 0,2; …) | +1,9 | 3 % |
| React (despacho do evento do mouse, ouvintes) | +0,9 | 1 % |
| `(program)` (nativo fora de JS: o perfil não atribui) | +25,1 | 40 % |
| GC | +1,2 | 2 % |

`calcular` (inclusivo) = 36,3 ms/s e `ancoraDoPonteiro` = 36,1 ms/s: **o JS da seta no envio é `campoDoPath` e quase nada além**. Funções do `ancora-dom` que rodam por quadro: `ancoraDoPonteiro` 60/s, `campoDoPath` 60/s (1 por quadro com ponteiro em campo; 29 % das chamadas saem antes do fim do laço, provavelmente porque o path está repetido, e a âncora cai no contêiner: 23 de 80 mensagens por janela são de contêiner), `ancestralInstavelNoEnvio` nas âncoras de contêiner (272 `getComputedStyle`/s = 4,5 por quadro, custo desprezível).

**Top 20 por SELF (9c, fase com):**

| # | função | ms/s (média de 3) | min–max | % do tempo ocupado |
|---|---|---|---|---|
| 1 | querySelectorAll (nativa) | 26.15 | 25.5–27.45 | 26.2 % |
| 2 | campoDoPath (src/lib/colab/ancora-dom.ts:16) | 7.17 | 6.9–7.54 | 7.2 % |
| 3 | getAttribute (nativa) | 3.37 | 3.06–3.64 | 3.4 % |
| 4 | ancoraDoPonteiro (src/lib/colab/ancora-dom.ts:65) | 1.01 | 0.91–1.12 | 1.0 % |
| 5 | getClosestInstanceFromNode (deps/react-dom_client.js:4) | 0.88 | 0.79–1.02 | 0.9 % |
| 6 | (anônima) (deps/react-dom_client.js:6) | 0.83 | 0.69–0.99 | 0.8 % |
| 7 | SyntheticBaseEvent (deps/react-dom_client.js:4) | 0.52 | 0.47–0.62 | 0.5 % |
| 8 | batchedUpdates$1 (deps/react-dom_client.js:4) | 0.48 | 0.36–0.63 | 0.5 % |
| 9 | getBoundingClientRect (nativa) | 0.32 | 0.22–0.38 | 0.3 % |
| 10 | getListener (deps/react-dom_client.js:4) | 0.32 | 0.24–0.39 | 0.3 % |
| 11 | ancestralInstavelNoEnvio (src/lib/colab/ancora-dom.ts:39) | 0.29 | 0.22–0.39 | 0.3 % |
| 12 | StoreClock (src/components/shared/StoreClock.tsx:7) | 0.27 | 0.22–0.35 | 0.3 % |
| 13 | requestAnimationFrame (nativa) | 0.21 | 0.2–0.23 | 0.2 % |
| 14 | getEventTarget (deps/react-dom_client.js:4) | 0.19 | 0.18–0.19 | 0.2 % |
| 15 | dispatchEventForPluginEventSystem (deps/react-dom_client.js:6) | 0.17 | 0.13–0.19 | 0.2 % |
| 16 | dispatchContinuousEvent (deps/react-dom_client.js:6) | 0.15 | 0.08–0.23 | 0.2 % |
| 17 | calcular (src/components/shared/CursoresDoRegistro.tsx:31) | 0.09 | 0.08–0.11 | 0.1 % |
| 18 | exports.createElement (deps/chunk-D53TB4SX.js:761) | 0.06 | 0.02–0.1 | 0.1 % |
| 19 | getParent (deps/react-dom_client.js:6) | 0.05 | 0.02–0.1 | 0.1 % |
| 20 | loop (nativa) | 0.05 | 0.03–0.07 | 0.1 % |

**Top 20 por TOTAL (inclusivo; 9c, fase com):**

| # | função | ms/s (média de 3) | min–max | % do tempo ocupado |
|---|---|---|---|---|
| 1 | calcular (src/components/shared/CursoresDoRegistro.tsx:31) | 36.33 | 34.97–38.35 | 36.5 % |
| 2 | ancoraDoPonteiro (src/lib/colab/ancora-dom.ts:65) | 36.09 | 34.81–38.03 | 36.2 % |
| 3 | campoDoPath (src/lib/colab/ancora-dom.ts:16) | 34.44 | 33.33–36.29 | 34.6 % |
| 4 | querySelectorAll (nativa) | 26.15 | 25.5–27.45 | 26.2 % |
| 5 | dispatchContinuousEvent (deps/react-dom_client.js:6) | 3.78 | 3.6–4.05 | 3.8 % |
| 6 | dispatchEvent (deps/react-dom_client.js:6) | 3.64 | 3.54–3.82 | 3.7 % |
| 7 | getAttribute (nativa) | 3.37 | 3.06–3.64 | 3.4 % |
| 8 | dispatchEventForPluginEventSystem (deps/react-dom_client.js:6) | 2.56 | 2.33–2.79 | 2.6 % |
| 9 | batchedUpdates$1 (deps/react-dom_client.js:4) | 2.39 | 2.2–2.61 | 2.4 % |
| 10 | loop (nativa) | 2.21 | 2.07–2.3 | 2.2 % |
| 11 | (anônima) (deps/react-dom_client.js:6) | 1.94 | 1.78–2.23 | 1.9 % |
| 12 | findInstanceBlockingEvent (deps/react-dom_client.js:6) | 1.03 | 0.92–1.16 | 1.0 % |
| 13 | getClosestInstanceFromNode (deps/react-dom_client.js:4) | 0.88 | 0.79–1.02 | 0.9 % |
| 14 | findInstanceBlockingTarget (deps/react-dom_client.js:6) | 0.88 | 0.79–1.01 | 0.9 % |
| 15 | performWorkUntilDeadline (deps/react-dom_client.js:2) | 0.81 | 0.73–0.92 | 0.8 % |
| 16 | performWorkOnRoot (deps/react-dom_client.js:6) | 0.76 | 0.71–0.84 | 0.8 % |
| 17 | performWorkOnRootViaSchedulerTask (deps/react-dom_client.js:6) | 0.76 | 0.71–0.85 | 0.8 % |
| 18 | runWithFiberInDEV (deps/react-dom_client.js:4) | 0.7 | 0.61–0.77 | 0.7 % |
| 19 | renderRootSync (deps/react-dom_client.js:6) | 0.67 | 0.61–0.77 | 0.7 % |
| 20 | run (nativa) | 0.65 | 0.56–0.74 | 0.7 % |

**Delta com − base, top 10 por TOTAL:**

| # | função | com | base | delta (com − base) |
|---|---|---|---|---|
| 1 | calcular (src/components/shared/CursoresDoRegistro.tsx:31) | 36.33 | 0 | **36.33** |
| 2 | ancoraDoPonteiro (src/lib/colab/ancora-dom.ts:65) | 36.09 | 0 | **36.09** |
| 3 | campoDoPath (src/lib/colab/ancora-dom.ts:16) | 34.44 | 0 | **34.44** |
| 4 | querySelectorAll (nativa) | 26.15 | 3.22 | **22.93** |
| 5 | getAttribute (nativa) | 3.37 | 0 | **3.37** |
| 6 | dispatchContinuousEvent (deps/react-dom_client.js:6) | 3.78 | 2.86 | **0.92** |
| 7 | dispatchEvent (deps/react-dom_client.js:6) | 3.64 | 2.78 | **0.86** |
| 8 | findInstanceBlockingEvent (deps/react-dom_client.js:6) | 1.03 | 0.31 | **0.71** |
| 9 | getClosestInstanceFromNode (deps/react-dom_client.js:4) | 0.88 | 0.27 | **0.61** |
| 10 | batchedUpdates$1 (deps/react-dom_client.js:4) | 2.39 | 1.97 | **0.42** |

**Somas por arquivo (ms/s; self e inclusivo; fase com e delta com − base):**

| arquivo / categoria | self com | total (inclusivo) com | delta self | delta total |
|---|---|---|---|---|
| ancora-dom.ts | 8.52 | 36.11 | 8.52 | 36.11 |
| CursoresDoRegistro.tsx | 0.14 | 36.58 | 0.14 | 36.58 |
| CursoresAoVivo.tsx | 0 | 0 | 0 | 0 |
| useCursoresAoVivo.ts | 0.04 | 0.16 | 0.04 | 0.16 |
| lib/mural (cursor.ts, ancora.ts) | 0.05 | 0.14 | 0.05 | 0.14 |
| react-dom | 4.09 | 4.61 | 0.93 | 0.91 |
| react (jsxDEV, hooks) | 0.05 | 0.05 | -0.01 | -0.01 |
| tanstack-query | 0.02 | 0.02 | -0.01 | -0.02 |
| supabase/realtime | 0.06 | 0.08 | 0.06 | 0.07 |
| app (outros arquivos de src) | 0.27 | 0.35 | -0.01 | -0.02 |
| outros (node_modules/chunks) | 0.1 | 0.11 | 0.03 | 0.04 |
| nativo | 30.42 | — | 26.72 | — |
| program | 52.39 | — | 25.06 | — |
| gc | 3.51 | — | 1.19 | — |
| idle | 879.41 | — | -53.7 | — |

**Por operação nativa (a própria nativa, self; ms/s):**

| operação nativa | self com (ms/s) | delta com − base |
|---|---|---|
| querySelectorAll | 26.15 | 22.93 |
| getAttribute | 3.37 | 3.37 |
| getComputedStyle | 0.03 | 0.03 |
| getBoundingClientRect | 0.32 | 0.18 |
| contains | 0.04 | 0.04 |
| closest | 0.04 | 0.04 |

## 4. 8c: em quem RECEBE, onde vai o tempo

Perfil de A parado com B e C varrendo campos (média de 3; ocupado **135,65 ms/s** na fase com e **15,78 ms/s** na base, **+119,9 ms/s** a mais; 839 ms/s ocioso).

Delta de tempo ocupado por parte (com − base, ms/s e % de +119,9):

| parte | ms/s | % |
|---|---|---|
| `campoDoPath` dentro de `pontoDaAncora` (inclusivo) | **+44,9** | **37 %** |
| · `querySelectorAll('[data-colab-path]')` (nativa) | +29,6 | 25 % |
| · laço em JS dentro de `campoDoPath` (self) | +10,2 | 8 % |
| · `getAttribute` (nativa, 63 mil chamadas/s) | +4,4 | 4 % |
| **`elementFromPoint`** (nativa, 78 chamadas/s) | **+36,4** | **30 %** |
| resto de `pontoDaAncora` (self 1,6; `rolado`, `recortaOConteudo`, `getBoundingClientRect` 0,7, `getComputedStyle` 0,15…) | +3,9 | 3 % |
| **`pontoDaAncora` inclusivo (soma das 3 linhas acima)** | **+85,1** | **71 %** |
| React fora do resolver (`jsxDEV`, `useBaseQuery`, escalonador, `prepareFreshStack`…) | ~+22 | 18 % |
| `(program)` | +9,7 | 8 % |
| GC | +3,3 | 3 % |

O resolver é chamado de dentro do render de `CursoresAoVivo` (`CursoresDoRegistro.tsx:106` → `pontoDaAncora`): inclusivo `CursoresAoVivo` 89,2 ms/s, `performWorkUntilDeadline` (todo o trabalho do React) 106,7 ms/s. Pela pilha do perfil (rep. 2; as outras duas são iguais ±1), o `CursoresAoVivo` roda **20,0 vezes por segundo pelo caminho normal e 19,4 por um caminho que passa por `setIsStrictModeForDevtools`**: ~20 renders por segundo (15,8 mensagens + 4 do relógio de 250 ms), cada um executado 2 vezes, que é a execução dobrada do StrictMode (só existe em dev; o entry padrão do `@tanstack/react-start` embrulha o app em `StrictMode`). A passagem repetida é mais barata (1,07 ms contra 3,30 ms por render; `elementFromPoint` quase não aparece nela: 1,3 contra 30 corridas por segundo; DOM e cache de hit-test já quentes), por isso fica com **~24 % do tempo** de `pontoDaAncora` (19,1 de 82,8 ms/s nessa repetição) mas com **~50 % das chamadas**. Em produção essa passagem não existe: ≈ 39 resoluções/s e ≈ 64 dos 85 ms/s do resolver (equivalente estimado; não medi build de produção).

**Top 20 por SELF (8c, fase com):**

| # | função | ms/s (média de 3) | min–max | % do tempo ocupado |
|---|---|---|---|---|
| 1 | elementFromPoint (nativa) | 36.35 | 34.83–38.63 | 26.8 % |
| 2 | querySelectorAll (nativa) | 33.5 | 32.67–34.2 | 24.7 % |
| 3 | campoDoPath (src/lib/colab/ancora-dom.ts:16) | 10.18 | 9.42–10.88 | 7.5 % |
| 4 | exports.jsxDEV (deps/react_jsx-dev-runtime.js:217) | 4.4 | 4.2–4.57 | 3.2 % |
| 5 | getAttribute (nativa) | 4.38 | 3.56–5.94 | 3.2 % |
| 6 | run (nativa) | 2.39 | 2.23–2.59 | 1.8 % |
| 7 | pontoDaAncora (src/lib/colab/ancora-dom.ts:94) | 1.57 | 1.46–1.7 | 1.2 % |
| 8 | prepareFreshStack (deps/react-dom_client.js:6) | 1.42 | 1.22–1.54 | 1.0 % |
| 9 | runWithFiberInDEV (deps/react-dom_client.js:4) | 1.04 | 0.91–1.14 | 0.8 % |
| 10 | now (nativa) | 0.81 | 0.75–0.86 | 0.6 % |
| 11 | getBoundingClientRect (nativa) | 0.72 | 0.64–0.85 | 0.5 % |
| 12 | useBaseQuery (deps/@tanstack_react-query.js:3345) | 0.69 | 0.55–0.76 | 0.5 % |
| 13 | propagateParentContextChanges (deps/react-dom_client.js:4) | 0.52 | 0.37–0.64 | 0.4 % |
| 14 | rolado (src/lib/colab/ancora-dom.ts:34) | 0.52 | 0–0.84 | 0.4 % |
| 15 | loop (nativa) | 0.45 | 0.06–1.15 | 0.3 % |
| 16 | ReactElement (deps/react_jsx-dev-runtime.js:109) | 0.43 | 0.4–0.49 | 0.3 % |
| 17 | updatedAncestorInfoDev (deps/react-dom_client.js:4) | 0.38 | 0.32–0.43 | 0.3 % |
| 18 | recortaOConteudo (src/lib/colab/ancora-dom.ts:53) | 0.36 | 0.19–0.66 | 0.3 % |
| 19 | beginWork (deps/react-dom_client.js:6) | 0.35 | 0.23–0.51 | 0.3 % |
| 20 | createTask (nativa) | 0.34 | 0.33–0.35 | 0.3 % |

**Top 20 por TOTAL (inclusivo; 8c, fase com):**

| # | função | ms/s (média de 3) | min–max | % do tempo ocupado |
|---|---|---|---|---|
| 1 | performWorkUntilDeadline (deps/react-dom_client.js:2) | 106.68 | 104.01–111.11 | 78.6 % |
| 2 | performWorkOnRootViaSchedulerTask (deps/react-dom_client.js:6) | 104.63 | 101.97–109.08 | 77.1 % |
| 3 | performWorkOnRoot (deps/react-dom_client.js:6) | 104.55 | 101.91–108.98 | 77.1 % |
| 4 | renderRootSync (deps/react-dom_client.js:6) | 101.99 | 99.58–106.18 | 75.2 % |
| 5 | runWithFiberInDEV (deps/react-dom_client.js:4) | 101.03 | 98.33–105.19 | 74.5 % |
| 6 | run (nativa) | 100.86 | 98.11–105.4 | 74.4 % |
| 7 | workLoopSync (deps/react-dom_client.js:6) | 100.1 | 97.58–104.14 | 73.8 % |
| 8 | performUnitOfWork (deps/react-dom_client.js:6) | 100.04 | 97.56–104.04 | 73.7 % |
| 9 | beginWork (deps/react-dom_client.js:6) | 97.09 | 94.52–101.28 | 71.6 % |
| 10 | updateFunctionComponent (deps/react-dom_client.js:6) | 94.42 | 92.02–98.76 | 69.6 % |
| 11 | renderWithHooks (deps/react-dom_client.js:4) | 94.34 | 92–98.57 | 69.5 % |
| 12 | updateSimpleMemoComponent (deps/react-dom_client.js:4) | 89.62 | 87.22–93.69 | 66.1 % |
| 13 | CursoresAoVivo2 (src/components/shared/CursoresAoVivo.tsx:6) | 89.23 | 86.84–93.32 | 65.8 % |
| 14 | (anonymous) (src/components/shared/CursoresDoRegistro.tsx:106) | 85.14 | 82.86–89.1 | 62.8 % |
| 15 | pontoDaAncora (src/lib/colab/ancora-dom.ts:94) | 85.08 | 82.81–89.06 | 62.7 % |
| 16 | campoDoPath (src/lib/colab/ancora-dom.ts:16) | 44.85 | 44.03–46.46 | 33.1 % |
| 17 | elementFromPoint (nativa) | 36.35 | 34.83–38.63 | 26.8 % |
| 18 | querySelectorAll (nativa) | 33.5 | 32.67–34.2 | 24.7 % |
| 19 | setIsStrictModeForDevtools (deps/react-dom_client.js:4) | 23.98 | 22.58–26.19 | 17.7 % |
| 20 | exports.jsxDEV (deps/react_jsx-dev-runtime.js:217) | 5.51 | 5.34–5.72 | 4.1 % |

**Delta com − base, top 10 por TOTAL** (são os nós da pilha do React que chegam ao resolver; o 11º em diante já é o resolver):

| # | função | com | base | delta (com − base) |
|---|---|---|---|---|
| 1 | performWorkUntilDeadline (deps/react-dom_client.js:2) | 106.68 | 0.86 | **105.82** |
| 2 | performWorkOnRootViaSchedulerTask (deps/react-dom_client.js:6) | 104.63 | 0.81 | **103.82** |
| 3 | performWorkOnRoot (deps/react-dom_client.js:6) | 104.55 | 0.81 | **103.74** |
| 4 | renderRootSync (deps/react-dom_client.js:6) | 101.99 | 0.71 | **101.29** |
| 5 | runWithFiberInDEV (deps/react-dom_client.js:4) | 101.03 | 0.71 | **100.32** |
| 6 | run (nativa) | 100.86 | 0.71 | **100.15** |
| 7 | workLoopSync (deps/react-dom_client.js:6) | 100.1 | 0.65 | **99.45** |
| 8 | performUnitOfWork (deps/react-dom_client.js:6) | 100.04 | 0.65 | **99.38** |
| 9 | beginWork (deps/react-dom_client.js:6) | 97.09 | 0.64 | **96.45** |
| 10 | updateFunctionComponent (deps/react-dom_client.js:6) | 94.42 | 0.38 | **94.04** |

**Somas por arquivo (ms/s; self e inclusivo; fase com e delta com − base):**

| arquivo / categoria | self com | total (inclusivo) com | delta self | delta total |
|---|---|---|---|---|
| ancora-dom.ts | 13.23 | 85.14 | 13.23 | 85.14 |
| CursoresDoRegistro.tsx | 0.12 | 89.7 | 0.12 | 89.7 |
| CursoresAoVivo.tsx | 0.2 | 89.23 | 0.2 | 89.23 |
| useCursoresAoVivo.ts | 0.17 | 2.72 | 0.17 | 2.72 |
| lib/mural (cursor.ts, ancora.ts) | 0.17 | 0.17 | 0.17 | 0.17 |
| react-dom | 9.73 | 107.39 | 9.44 | 106.53 |
| react (jsxDEV, hooks) | 5.16 | 5.51 | 5.09 | 5.44 |
| tanstack-query | 1.52 | 1.81 | 1.46 | 1.75 |
| supabase/realtime | 0.54 | 1.19 | 0.54 | 1.18 |
| app (outros arquivos de src) | 0.68 | 2.7 | 0.42 | 2.32 |
| outros (node_modules/chunks) | 0.4 | 0.6 | 0.28 | 0.48 |
| nativo | 80.25 | — | 75.78 | — |
| program | 20.16 | — | 9.68 | — |
| gc | 3.31 | — | 3.28 | — |
| idle | 839.38 | — | -124.48 | — |

**Por operação nativa (self; ms/s):**

| operação nativa | self com (ms/s) | delta com − base |
|---|---|---|
| querySelectorAll | 33.5 | 29.56 |
| getAttribute | 4.38 | 4.38 |
| getComputedStyle | 0.15 | 0.15 |
| getBoundingClientRect | 0.72 | 0.72 |
| elementFromPoint | 36.35 | 36.35 |
| contains | 0.03 | 0.03 |

## 5. Quantas vezes por segundo rodam, e quanto custa cada chamada

Contagens da janela "conta" (mediana de 3 repetições; base ≈ 0 em tudo, exceto as 111 `getBoundingClientRect`/s e 0,1 `querySelectorAll`/s da própria sonda) e custo por chamada (perfil: self ÷ chamadas por segundo, **inflado pelo Profiler**; micro: laço apertado, DOM limpo, **piso**).

| o quê | 9c (envia) | 8c (recebe) |
|---|---|---|
| mensagens | 7,9 enviadas/s (campo 5,7 + contêiner 2,2) | 15,8 recebidas/s (campo 11,5 + contêiner 4,4) |
| commits do React por segundo (base 1) | 1 (não mexe) | **38,6** (2,4 por mensagem; só ~20 por segundo re-renderizam o `CursoresAoVivo`) |
| `campoDoPath` = `querySelectorAll('[data-colab-path]')` por segundo | **60** (1 por quadro) | **57,3** (5 por mensagem de campo) |
| nós devolvidos por chamada | 1.108 | 1.108 |
| `getAttribute` por segundo | 48,1 mil (802 por chamada; saída antecipada se o path repete) | 63,5 mil (1.108 por chamada) |
| `pontoDaAncora` por segundo | — | **≈ 78 em dev** (= `elementFromPoint`/s; 4,96 por mensagem) = 2 setas × 20 renders/s × 2 passagens do StrictMode; **≈ 39 em produção** (≈ 2,5 por mensagem) |
| `elementFromPoint` por segundo | 0 | 78,4 |
| `getComputedStyle` por segundo | 272 (4,5 por quadro) | 1.004 (12,8 por `pontoDaAncora`; os campos têm 12 a 17 ancestrais até o `scope`, mediana 12) |
| `getBoundingClientRect` por segundo (acima da base) | +103 | 308 |
| `contains` / `closest` por segundo | 137 / 60 | 136 / 0 |

| custo por chamada | perfil, 9c | perfil, 8c | micro (piso) |
|---|---|---|---|
| `querySelectorAll('[data-colab-path]')` (1.108 nós) | 383 µs | 516 µs | 237 µs |
| `getAttribute` | 70 ns (≈ 56–78 µs por varredura de 1.108) | 69 ns | — |
| `campoDoPath` inteiro | 574 µs | 783 µs | 377 µs (qsa + laço) |
| `ancoraDoPonteiro`, âncora de **campo** | 601 µs | — | **404 µs** |
| `ancoraDoPonteiro`, âncora de **contêiner** | — | — | **6 µs** (256 alvos válidos, 3 a 17 ancestrais até o `scope`, mediana 5) |
| `pontoDaAncora`, âncora de **campo** | — | 1,09 ms (média das 2 setas, inclui `elementFromPoint`) | **617 µs** |
| `pontoDaAncora`, âncora de **contêiner** | — | — | **250 µs** (≈ o `elementFromPoint`; 256 de 256 resolvem) |
| `elementFromPoint` | — | 464 µs | 262 µs |
| `getComputedStyle` (1 chamada) | 110 ns | 149 ns | 0,4 µs |
| `getBoundingClientRect` | 1,7 µs | 2,3 µs | 0,8 µs |

Leitura: **no envio** uma âncora de campo custa ~67 vezes a de contêiner (404 µs contra 6 µs), e a diferença inteira é a varredura de 1.108 nós em `campoDoPath`. **No recebimento** a de campo custa ~2,5 vezes a de contêiner (617 µs contra 250 µs): a de contêiner já paga `elementFromPoint` e a subida de ancestrais, e `campoDoPath` acrescenta ~370 µs por chamada. No uso real as chamadas custam de 1,5 a ~2 vezes o piso do laço apertado (DOM sujo, caches frios, perfil ligado).

## 6. O que os números descartam

- **`getComputedStyle` na subida de ancestrais:** ~1.000 chamadas/s no recebimento custam **0,15 ms/s** (~150 ns cada; 12 a 17 por resolução); no envio, 0,03 ms/s. Não aparece em nenhum top 20.
- **Layout e recálculo de estilo forçados:** `LayoutDuration` Δ ≈ 0 (0,02 ms/s) e `RecalcStyleDuration` Δ 0 (envio) e +1,06 ms/s (recebimento).
- **`getBoundingClientRect`, `contains`, `closest`:** ≤ 0,7 ms/s cada.
- **Envio/recebimento da mensagem em si** (codificar, `ch.send`, decodificar): `supabase/realtime` 0,06 ms/s (9c) e 0,5 ms/s (8c); o limite de 8/s por pessoa se confirma (7,9 enviadas, 15,8 recebidas de 2 pessoas).
- **Tarefa longa e quadro perdido:** nenhuma tarefa > 50 ms em nenhuma das 36 janelas; ≤ 1 quadro perdido nas janelas sem perfil (0 a 17 nas janelas com o Profiler ligado).

## 7. Hipóteses sustentadas pelos números (não proponho código)

**H1: `campoDoPath` varre o `scope` inteiro a cada chamada** (`querySelectorAll('[data-colab-path]')` → 1.108 elementos → `Array.from` → `getAttribute` em cada um, parando só se achar um 2º igual). Sustentação: é 95 % do JS da 9c (34,4 de 36,3 ms/s), 55 % do tempo ocupado a mais; na 8c é 37 % (44,9 de 120); roda 57–60 vezes por segundo; o custo é por chamada (404–617 µs em âncora de campo contra 1,5 µs em âncora de contêiner), não por mensagem enviada: roda 1 vez **por quadro** no envio (60/s, contra o limite de 8 mensagens por segundo, que só limita o envio da rede).

**H2 (só quem recebe): a cada render o resolver refaz as 2 setas, não só a que mexeu, e cada resolução de campo paga `campoDoPath` + `elementFromPoint`.** Sustentação: ~20 renders/s do `CursoresAoVivo` (15,8 mensagens + 4 do relógio de 250 ms) × 2 setas = ~40 resoluções/s em produção (78 em dev, com a passagem repetida do StrictMode); cada resolução de campo custa 0,6–1,1 ms (piso 617 µs) e `elementFromPoint` sozinho é 36,4 ms/s (30 %). Há também 38,6 commits/s para ~20 renders do `CursoresAoVivo`: os outros ~19 commits/s não re-renderizam o `CursoresAoVivo`; a conta fecha com um re-render do `CursoresDoRegistro` depois de cada atualização (o `setScopeEl(scopeRef.current)` do efeito sem lista de dependências), mas isso é leitura de código, **não medi**.

**Ressalva para a escolha da ordem:** se a H1 for resolvida, o ganho esperado é ~todo o JS da 9c (−34 ms/s dos +63 ocupados do perfil, 55 %; o perfil explica 70 a 100 % do delta sem perfil, ver limite 2) e uma parte menor da 8c: o perfil atribui 45 ms/s a `campoDoPath`, mas a 8 da 1ª rodada (âncoras de contêiner, sem `campoDoPath`) já custava +82 ms/s, o que sugere (estimativa por diferença de duas medidas, não medida direta) que **o ganho da H1 na 8c fica entre ~20 e ~45 ms/s** de +102. O que sobra na 8c (re-render + `elementFromPoint` + subida de ancestrais) é a H2.

## 8. Limites (o que esta medida NÃO diz)

1. **Modo dev** (React em desenvolvimento, StrictMode ativo, sem minificação): o absoluto de produção ficaria menor. **A 8c é inflada pelo StrictMode** (metade das chamadas do resolver, ~24 % do tempo dele, mais o resto do render dobrado: `setIsStrictModeForDevtools` inclusivo 24 ms/s); **a 9c não é** (o cálculo roda em `requestAnimationFrame`, fora do render do React). Não medi build de produção.
2. **O Profiler muda a conta da 9c.** O valor absoluto de `ScriptDuration` é menor que o de `TaskDuration` em todas as janelas (105 < 225; 15,5 < 155), mas os deltas se cruzam: delta de `ScriptDuration` sem perfil +89,5 contra delta de `TaskDuration` +65,2 das mesmas janelas. A anomalia maior está na base: **com o Profiler ligado, as janelas de mouse de A caem de 155 para 40 ms/s de tarefa (e de 15,5 para 7,3 ms/s de script) sem nenhum código de seta rodando**; não descobri o motivo. Com perfil, o `ScriptDuration` da 9c é 44,5 ms/s (delta +37,8) e o ocupado do perfil (+62,7) concorda com o `TaskDuration` (+65 sem perfil, +64 com perfil), não com o `ScriptDuration` sem perfil: **o perfil explica 70 a 100 % do delta oficial de +89,5**. O delta oficial segue sendo o sem perfil (mesmo método da medida anterior); o perfil vale como **proporções**. Conferi o divisor das contas por chamada: nos 3 perfis da 9c `calcular` roda 58,4–58,8 vezes por segundo (mediana da corrida 0,50 ms), igual aos 60/s da contagem; a diferença de `campoDoPath` entre a 9c (574 µs) e a 8c (783 µs) vem da execução (DOM e caches mais frios no meio do render do React: 0,98 ms por chamada no caminho normal e 0,75 ms na passagem repetida do StrictMode), não do divisor. Na 8c os dois métodos concordam (114,8 com perfil, 109,2 sem; delta +109,4 contra +101,7).
3. **Amostragem efetiva do Profiler: ~5.800 amostras por segundo (~170 µs), não 100 µs** (o V8 não amostra mais denso que isso aqui): funções de menos de ~0,2 ms por chamada entram por estatística.
4. **`(program)` +25,1 ms/s na 9c** (40 % do ocupado a mais) é tempo nativo fora de JS que o perfil não atribui a ninguém (candidatos: criação dos 66 mil objetos-DOM por segundo que `querySelectorAll` + `Array.from` geram, coleta de lixo de apoio, despacho de eventos); a H1 provavelmente o inclui, mas **não medi**.
5. **Custo por chamada do perfil está inflado** pelo Profiler (100 µs) e pelo DOM sujo: use o micro (piso) e o perfil como faixa, não como valor exato.
6. As contagens usam funções nativas embrulhadas (`getAttribute` a 48–63 mil/s): o embrulho pode tirar alguns quadros de processamento; as contagens por quadro (60/s) batem com o esperado, então o efeito é pequeno, e a janela de contagem não entra no delta de script.
7. **Headless, M4, 2 setas, 1 subcoleção (112 itens), 3 repetições**; mouse a 60 movimentos/s sobre 100 % campos é teto, não uso típico (limites 11 e 13 da medida anterior). Console: 2 (A) e 12 (B, C) mensagens de erro, só os ruídos conhecidos (logo bloqueado pelo ORB, aviso do Radix); nenhum `pageerror` e nenhum 4xx/5xx.
8. O gancho do DevTools do React em A só incrementa um contador por commit; não medi o custo dele (desprezível por construção, mas está nas três janelas de A).

## 9. O que ficou no banco

Nada novo nas tabelas de negócio: a loja do palco e a semente já existiam (as 2 coleções, 386 modelos); só leitura de `tenants`, `colecoes` e `colecao_subcolecoes` para achar os ids. O login dos 3 usuários do palco grava sessão no Auth local, como em toda medida anterior. Não apaguei o palco (decisão do coordenador). O 5199 foi descido e os navegadores fecharam ao fim da rodada.
