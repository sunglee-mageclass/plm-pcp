# Revisão Opus: tentativa 3 (581c1813..4ffaf506), o ponto de cada seta guardado por âncora dentro de UM tique

Veredito: **APROVA (0C / 0I / 3M)**. Rodados aqui, um arquivo por vez, caminho literal e DATABASE_URL local: `cursores-do-registro` 66/66 e `colab-ancora-dom` 129/129. ESLint nos 2 arquivos de `src`: nenhum erro de `react-hooks` (sobram `prettier` e o `no-control-regex` que já existia). Build e tsc NÃO foram rodados de novo, porque outro agente está medindo; valem os números do executor (build 0, TS2304 vazio). Lente React aplicada (o `projeto.md` diz React): sem achado.

## 1. A troca de garantia é real e limitada?
Sim, com uma ressalva fora do caso visível (M1).

- **A chave basta.** `pontoDaAncora` (ancora-dom.ts:294-338) depende só de `scope`, `a.chave`, `a.dx`, `a.dy` e do DOM de agora. O índice dá o mesmo resultado que a busca sem índice (revisão da tentativa 2). `lerAncora` (mural/cursor.ts:110-116) só repassa `{ chave, dx, dy }` finitos, e nenhum outro campo de rede chega ao cálculo. O ponto não depende de quem mandou, então duas pessoas com a mesma âncora recebem o mesmo ponto, e isso é correto.
- **Não há colisão de chave.** Em `${chave}|${dx}|${dy}` (CursoresDoRegistro.tsx:194), `dx` e `dy` são números sem `|`; lida da direita para a esquerda, a chave volta a ser uma só tripla. `-0` e `0` viram o mesmo texto, mas o ponto é idêntico nos dois casos. NaN e Infinity não passam do `lerAncora`. Ninguém consegue envenenar o `Map`, porque o valor é sempre calculado localmente com o DOM de quem recebe.
- **O `Map` morre junto do `resolver`.** As deps são `[reposicao, scopeEl, temCursores, canal, scopeRef]` (:202), todas primitivas ou ref estável (`canal` é texto). Cenários traçados:
  - **Relógio parado (sem seta):** `temCursores` nas deps faz o `Map` nascer de novo quando a seta reaparece. O teste 10 prova isso, e a mutação que tira a dep mata esse teste.
  - **Troca de registro ou canal:** `canal` nas deps, e o hook ainda zera os cursores na limpeza.
  - **Troca de scope:** a guarda `doScope` (:193) limpa o `Map` no render que já lê o scope novo, antes de o efeito do `scopeEl` trocar o `resolver`. O teste 4 exige 4 chamadas, e sem a guarda seriam 2.
  - **StrictMode:** o React 19 chama a fábrica do `useMemo` duas vezes e usa uma só; a 2ª passada do render reaproveita o `Map` da 1ª, com o mesmo DOM. O teste 9 confirma.
  - **Render sem commit:** se as deps mudaram, a memo descartada leva junto o `Map` dela. Se não mudaram, o `Map` da memo que já valia recebe pontos calculados sem commit no meio, ou seja, com o mesmo DOM e dentro do mesmo tique.
  - **Prioridade de render:** um render síncrono do pai (clique) com o `setReposicao` ainda na fila usa o `resolver` velho, mas o `CursoresAoVivo` é `memo`, recebe os mesmos `cursores` e o mesmo `resolver`, e não chama nada.
  - **React descartar a memo por conta própria:** o resultado é recalcular, ou seja, a direção segura.
- **Cursores que saem e voltam:** se todos saem, `temCursores` vira `false` e o `Map` nasce de novo. Se só C sai e volta enquanto B fica, o ponto guardado vale só até o fim do tique.
- **Aba escondida:** é o único caminho em que o `Map` passa de um tique, e só é visível no 1º quadro depois de a aba voltar (M1).

**O tamanho real da troca** (o relatório, §8.3, diz "nunca num campo errado", e isso não é verdade; ver M2): C parada num campo, B mexendo, e uma seção que abre acima e empurra o campo de C sem disparar `scroll`, `resize` nem `ResizeObserver` (o scope tem altura fixa). Até o próximo tique, a seta de C fica no ponto velho, que agora pode estar sobre OUTRO campo. Antes da tentativa 3, a próxima mensagem de B corrigia C: na 8c, ~15,8 mensagens/s dão ~63 ms de espera típica. Agora a espera vai até 250 ms, mais 1 quadro e o render. O limite do pior caso é o mesmo de antes no caso quieto (ninguém mandando mensagem), e por isso a troca é a que o brief aceita. Num modal o efeito é o mesmo: o teste 7 fixa a seta de C desenhada por cima do modal até o tique.

## 2. `elementFromPoint` (regra 6) continua conferido em todo cálculo novo?
Sim. Toda falta no `Map` chama `calcular` → `pontoDaAncora` inteiro, e a regra 6 está em ancora-dom.ts:327-333. O `Map` guarda o ponto final, nunca a resposta de `elementFromPoint` separada dele. O teste 7 conta 1 chamada no render, para a seta recalculada, e +2 no tique. Mas o ponto guardado CARREGA o veredito da regra 6 dentro do tique, e isso contradiz o texto literal de `melhoria-peso.md` ("não se pula nem se reaproveita a resposta"); ver Perguntas.

## 3. O teto de 64 contra âncoras hostis
Ele se sustenta. A conta `if (size >= 64) clear()` vem antes do `set` (:198), então o `Map` nunca passa de 64 entradas de no máximo ~230 caracteres. Mesmo com até `MAX_POSICOES` = 100 cursores falsos (abas forjadas), o efeito é só recalcular tudo a cada render, o mesmo custo de antes da tentativa 3; não há crescimento nem ponto errado. O teste 6 cai sem o teto e também com `>` no lugar de `>=` (traçado: com `>`, o 2º render de 65 âncoras daria 0 chamadas em vez de 65).

## 4. A alteração dos 2 testes da tentativa 2 é legítima?
Sim, e não esconde regressão. As 6 linhas trocadas batem com o relatório (numstat 275/6). Os dois testes afirmavam exatamente a propriedade que a tentativa 3 retira de propósito: "a mesma âncora é refeita a cada render". O que eles PROVAVAM continua provado. No teste da linha 923, sem o efeito sem lista que zera o `indiceRef`, o 2º render (B com âncora nova) reaproveitaria o índice e a contagem de varreduras ficaria em 1. No teste da linha 944, o índice velho não veria o duplicado e a seta de P continuaria desenhada; logo, os dois ainda falham sem o zerar por commit. O comportamento novo está fixado por testes próprios (1b, 7 e 11). O "0 linhas removidas" do brief era incompatível com a hipótese, e o executor fez bem em não contornar.

## 5. Os testes novos provam o que dizem?
Sim. O espião em `pontoDaAncora` funciona (o `vi.mock` espalha `...real`; foram 10 falhas antes do código). As contagens batem com o traço: 1, 1b, 1c, 2, 3, 5, 6, 7, 9 e 11. O teste 4 depende da contagem 4 para pegar a guarda do scope, porque a posição final sai certa mesmo sem ela. O teste 8 prova que a entrada malformada não é guardada. Só `canal` fica sem teste isolado (M3).

## 6. Algum caso põe a seta em lugar ERRADO além do que já existia?
Não, enquanto a página está sendo pintada. Dentro de um tique, a seta guardada pode ficar sobre outro campo depois de uma mudança de layout, mas o limite é o mesmo que já existia para a seta parada (≤ 250 ms + 1 quadro). Não achei caminho com a aba visível em que um ponto de um tique ANTERIOR seja pintado. Por isso o resultado não reprova.

## Achados
Nenhum CRÍTICO. Nenhum IMPORTANTE.

### MENOR
- **M1** CursoresDoRegistro.tsx:136 e :165-202. **Aba escondida:** o relógio chama `pedir`, mas o `requestAnimationFrame` não roda com a aba escondida. Assim, `reposicao` não anda e o `Map` vive o período escondido inteiro (minutos). As mensagens continuam chegando, o hook só para de ENVIAR (`visibilitychange`) e a posição expira em 5 s. Se C voltar ao MESMO pixel do mesmo campo (a mesma `chave|dx|dy`), a seta de C recebe o ponto de antes de a aba esconder. Na volta, o rAF pendente roda no 1º quadro, mas o `setReposicao` vindo do rAF entra com prioridade normal: o 1º quadro pintado ainda mostra o ponto velho. Antes da tentativa 3, a última mensagem recebida com a aba escondida já tinha refeito C. Exposição: 1 a 2 quadros depois da volta, e só se o layout mudou com a aba escondida (por exemplo, dado recarregado). **Não verificado no navegador.** Correção (opcional): incluir `document.visibilityState` nas deps, ou zerar o `Map` no `visibilitychange`; ou só corrigir o limite escrito ("até 250 ms, ou o próximo quadro com a aba visível").
- **M2** tentativa-3-report.md §8.3 ("nunca num campo errado") e docs/regras/colaboracao-e-carga.md:132 ("Em todos os casos a seta SOME, nunca cai no card ou na linha errada"). Dentro do tique, a seta guardada de C pode ficar sobre outro campo (cenário da seção 1) ou sobre um modal (teste 7). A frase das regras já era aproximada antes, por causa do relógio de 250 ms com a seta parada, mas agora isso vale também com mensagens chegando. O código (comentário em :155-162) e a linha 131 das regras descrevem certo. Correção: uma frase em :132, "até o próximo tique (≤ 250 ms) a seta parada pode ficar no ponto de antes de uma mudança de layout". Não pede rodada.
- **M3** cursores-do-registro.test.ts:1222 (teste 10). A mutação do executor tirou `temCursores` e `canal` juntos, e o teste 10 só exercita `temCursores`. Tirar só `canal` não derruba nenhum teste. Na prática o hook zera os cursores na troca de canal, então `temCursores` também passa por `false`. É defesa em profundidade. Correção opcional: um teste que troca `registroId` mantendo as setas.

## O que verifiquei
- O diff inteiro 581c1813..4ffaf506 (4 arquivos) e o arquivo atual `CursoresDoRegistro.tsx` (efeito de reposição em :128-150, `resolver` em :165-202).
- `pontoDaAncora` e `lerAncora`, para saber se a chave basta; o `useCursoresAoVivo`, para recebimento, expiração de 5 s, `visibilitychange` e `MAX_POSICOES`; o `CursoresAoVivo`, que só lê `p.x`/`p.y` e não muda o ponto, logo devolver por referência é seguro.
- O cruzamento do cache de quem envia com o `Map` de quem recebe: quem envia sobre um 2º elemento de mesmo path remonta o índice (candidato ≠ índice) e cai em AMBIGUO/contêiner, então nunca manda `c:path` apontando o elemento 2 enquanto o `Map` aponta o 1. O caso que sobra é o de o elemento ser montado de novo em outra posição, que é a mesma classe de mudança de layout dentro do tique.
- As contas de efeito esperado (dev 79→24/s; produção 39,6→23,8/s): conferem com as premissas. O efeito em ms/s é estimativa e fica para a medida separada.
- Testes rodados: os dois arquivos acima. Não rodados por mim: os outros 4 arquivos, o build e o tsc (relatório do executor).
- Lente React: hooks no topo, antes da saída antecipada; deps completas e primitivas; a mutação do `Map` durante o render é um cache idempotente que não decide nada pela identidade da memo (descartar = recalcular). Seções 3 a 8 da lente: não se aplicam (sem SSR, sem lista longa, sem formulário).

## Perguntas
- `melhoria-peso.md` (regra de parada) diz que a resposta da regra 6 "não se pula nem se reaproveita". O brief da tentativa 3 autorizou guardar o ponto conferido dentro do tique, e assim o veredito da regra 6 é reaproveitado por até 250 ms. Quem coordena deve reescrever essa linha, para o registro não ficar contraditório.
