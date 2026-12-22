# Mural — roteiro de teste da Parte 3 (prévia)

**Para:** o dono do produto · **Data:** 22/dez/2026 · **Endereço:** http://localhost:5190

Esta é a **Parte 3 do Mural**: **trocar uma peça de lançamento**. A peça **não muda na hora**. Você faz um **pedido de troca**, e alguém com a permissão certa **aprova** ou **recusa**. Só depois de aprovado o card muda de lugar.

A prévia usa a **cópia local** do banco. Nada vai para o site de verdade. **Diferente da Parte 1, aqui o que você fizer MUDA os cards da cópia local** (só dela). Pode fazer à vontade. Entre com o **mesmo e-mail e a mesma senha** das prévias anteriores. A loja de exemplo é a **Ave Rara**.

Marque cada caixa ao terminar o passo. Se algo não sair como está em **"O que você deve ver"**, anote o número do passo.

---

## Antes de começar

- [ ] **A.** Abra http://localhost:5190, entre e vá em **Estilo & Engenharia › Mural**. Use o **Chrome**. Use o **tema claro** (o padrão).
  **O que você deve ver:** o Mural com as abas **Quadro** e **Aprovações**. A aba Aprovações agora é de verdade (na Parte 1 ela dizia "Em construção").
- [ ] **B.** **Já existem 4 pedidos de troca antigos** na cópia local, feitos nos seus testes anteriores. Eles vão aparecer. São de **2 peças**, 2 pedidos em cada. Nenhum deles foi confirmado ainda:
  - **VESTIDO CAMADAS LUZIA** (REF OPVM0556), na **RESORT 27**: um pedido recusado e, depois, um aprovado. A peça fica **verde** (vale o resultado mais recente) e o painel dela mostra **2 quadros de resultado**.
  - **CLUTCH LILLY** (REF ACBO0142), na **SUMMER 27**: um pedido aprovado e, depois, um recusado. A peça fica **vermelha** e o painel mostra **2 quadros**. Atenção: a **CLUTCH CHIARA**, na RESORT 27, tem a mesma REF mas **não é essa**.
  - **Não confirme esses resultados antigos agora.** O passo 8 usa eles.
- [ ] **C.** Estas são as **peças de exemplo**. Todas estão na **FALL 27 › Fall 1 › Lançamento 1**, no grupo **NOVIDADES**:

| Nome aqui | REF | Peça | Onde achar | Para quê |
|---|---|---|---|---|
| **P1** | OPVC1637 | VESTIDO ISADORA | fila **00002202 MICHELANGELO** (5 peças numa linha), a 1ª | arrastar; vai ser **aprovada** |
| **P2** | OPVC1639 | VESTIDO CAROLINA | mesma fila, a 2ª | arrastar para outra coleção; vai ser **recusada** |
| **P3** | OPVC1641 | VESTIDO CONSUELO | fila **TELA ATELES** (2 peças), a 1ª | pedir pelo painel, sem motivo; depois cancelar |
| **P4** | OPVL1558 | VESTIDO BETH | mesma fila, a 2ª | pedir pelo painel, com motivo; fica esperando |
| **P5** | OPVL1547 | VESTIDO MARY | fila 00002202 MICHELANGELO, a 3ª | ser **lacrada** |

  Se não achar uma peça, use **qualquer outra do mesmo bloco**. O que importa é o caminho, não a peça. Passe o mouse sobre a peça para ver o nome.
- [ ] **D.** Seu login precisa poder **aprovar**. Se, no passo 5, os botões **Aprovar a troca** e **Recusar** não aparecerem, me avise: falta a permissão **"Aprovar troca de lançamento"** (fica em Planejamento de Produto, nas permissões da pessoa).

---

## 1. Ordem das coleções e o ano

- [ ] **1a. Todas as coleções.** Abra **Filtros**, clique em **Limpar filtros** (nada marcado) e feche. Use **Tudo** e aproxime com **+** para ler os nomes.
  **O que você deve ver:** o texto "Coleção: todas" e **4 faixas, da esquerda para a direita, em ordem de data**: **SUMMER 27**, **RESORT 27**, **FALL 27**, **WINTER 27**. Antes dessa correção a ordem era alfabética (FALL, RESORT, SUMMER, WINTER). A SUMMER 27 (agosto de 2026) e a WINTER 27 (março de 2027) têm pouca data, então entram pela data do cadastro delas. Se a ordem sair diferente, anote.
- [ ] **1b. O ano ao lado do mês.** Olhe o alto de cada painel de subcoleção.
  **O que você deve ver:** o mês **sempre com o ano**. Na RESORT 27: **R1 = SETEMBRO 2026**, **R2 = OUTUBRO 2026**, **R3 = NOVEMBRO 2026**. Na FALL 27, **Fall 1 = JANEIRO 2027**. Painéis sem data nenhuma (R4, Fall 2, Subcoleção 1) ficam sem mês.
  Os formatos com dois meses ("FEVEREIRO & MARÇO 2027" e "DEZEMBRO 2026 & JANEIRO 2027") só aparecem quando um painel tem lançamentos em meses diferentes. **Na cópia de hoje nenhum painel tem.** Se quiser ver isso na tela, me diga e eu preparo um caso.
- [ ] **1c. Deixar pronto para os próximos passos.** Em **Filtros**, marque só **FALL 27** e **WINTER 27**.
  **O que você deve ver:** "Coleção: FALL 27 · WINTER 27". Daqui até o passo 7 você fica nessas duas.

---

## 2. Arrastar uma peça

Antes: o zoom precisa estar em **35% ou mais** (o número fica entre o **+** e o **−**). Use **+** se precisar.

- [ ] **2a. A dica.** Passe o mouse sobre o botão da **mãozinha** (o de cima da barra do quadro).
  **O que você deve ver:** "Arraste o fundo para mover. Arraste uma peça até outro lançamento para pedir a troca. Pinça ou Ctrl/⌘ + roda para aproximar."
- [ ] **2b. Pegar a peça.** Aperte o botão do mouse sobre a **P1** e mova **mais que uns 5 pixels**, sem soltar.
  **O que você deve ver:**
  - uma **cópia da peça** (meio transparente) segue o mouse;
  - a peça de origem fica **apagada**;
  - quando o mouse passa sobre **outro lançamento da lista** (ex.: **Lançamento 2** da Fall 1, ou o **Lançamento 1/2** da Fall 2), esse bloco ganha uma **moldura azul**;
  - sobre o bloco de **origem**, sobre o **fundo** ou sobre o **título do painel**, **não** aparece moldura.
- [ ] **2c. Soltar num lugar que não vale.** Pegue a **P2** e solte no **fundo**. Repita soltando no **mesmo bloco** de onde ela saiu.
  **O que você deve ver:** **nada acontece**. A peça continua no lugar, sem janelinha e sem pedido. (É a pergunta 4.)
- [ ] **2d. Soltar num lugar que vale — com motivo.** Pegue a **P1** e solte no **Lançamento 2 da Fall 1** (moldura azul).
  **O que você deve ver:** uma janelinha **"Pedir troca de lançamento"**, com o texto "A peça só muda de lugar depois que o pedido for aprovado.", a foto e a REF da peça e:
  - **De:** Fall 1 · Lançamento 1
  - **Para:** Fall 1 · Lançamento 2 (com a data do bloco, se ele tiver)
  - **A coleção não aparece**, porque não muda. (É a pergunta 6.)
  - o campo **Motivo (opcional)** e os botões **Cancelar** e **Enviar pedido**.
  Aperte **Cancelar** uma vez: nada é criado. Arraste a P1 de novo, escreva no motivo **"Teste do roteiro: quero aprovar"** e aperte **Enviar pedido**.
  **O que você deve ver:** o aviso "Pedido de troca enviado para aprovação.", a janelinha fecha, a P1 **continua onde estava** e ganha um **contorno amarelo** fino (a REF já é amarela; o contorno é a borda em volta da peça toda). Passe o mouse sobre a P1: o texto que aparece diz o **estado** da peça, **"Troca pedida"**. O nome da aba vira **Aprovações (1)**. Olhe o contorno amarelo no tema claro: **está fácil de ver?** (É a pergunta 9.)
- [ ] **2e. Outra coleção, sem motivo.** Pegue a **P2** e solte em **WINTER 27 › Subcoleção 1 › Lançamento 1**.
  **O que você deve ver:** a janelinha agora **mostra a coleção** no De e no Para: **De:** FALL 27 · Fall 1 · Lançamento 1 e **Para:** WINTER 27 · Subcoleção 1 · Lançamento 1. Deixe o motivo **vazio** e envie. A P2 fica com contorno amarelo.
- [ ] **2f. Abaixo de 35% não pega.** Aperte **−** até o número mostrar **menos de 35%** (por exemplo 33%). Tente arrastar uma peça.
  **O que você deve ver:** as fotos viram só a REF, **nenhuma cópia da peça nasce** e o **quadro todo se move**. Um clique simples na peça ainda abre o painel. Aperte **+** até passar de 35% (por exemplo 41%) e a peça volta a ser pega.
- [ ] **2g. O fundo continua movendo o quadro.** Aperte o botão no **fundo** (onde não tem peça) e arraste.
  **O que você deve ver:** o quadro anda com a mão, o cursor vira mãozinha e **nenhuma janelinha** abre.
- [ ] **2h. O quadro anda sozinho na borda.** Com o zoom entre 40% e 60%, pegue uma peça e leve o mouse até **encostar na borda** da janela do quadro (uns 50 pixels ou menos). Segure parado. Teste as 4 bordas.
  **O que você deve ver:** o quadro **anda sozinho** para o lado da borda. **Quanto mais perto da borda, mais rápido**. Ao voltar para o meio, ele para. Solte a peça num lugar que não vale (nada acontece). Pegue de novo e aperte **Esc**: a cópia some e **nenhum pedido** é feito.
- [ ] **2i. Clique ainda é clique.** Dê um clique simples (sem mover) numa peça. Depois arraste uma peça e solte.
  **O que você deve ver:** o clique abre o painel da peça (a peça fica com a **borda azul**). Arrastar e soltar **não abre** o painel.
- [ ] **2j. Nitidez com zoom quebrado.** Use **Ctrl (ou ⌘) + roda** até um número "quebrado", como **73%**. Olhe as fotos e as letras (REF, nome do tecido, título do bloco).
  **O que você deve ver:** tudo **nítido**, sem borrar. (É a pergunta 8.)

---

## 3. Pedir a troca pelo painel da peça

- [ ] **3a. Sem motivo.** Clique na **P3** (abre o painel). Role até a seção **"Mover para outro lançamento"**.
  **O que você deve ver:** três campos, **Coleção**, **Subcoleção** e **Lançamento**, mais **Motivo (opcional)** e o botão **Pedir troca** (desligado). A Coleção e a Subcoleção já vêm com as da peça (FALL 27 e Fall 1). O Lançamento vem **vazio**.
  Escolha o **Lançamento 1** da Fall 1.
  **O que você deve ver:** "A peça já está nesse lançamento." e o botão continua desligado.
  Agora troque a Subcoleção para **Fall 2** e escolha **Lançamento 1**. **Não escreva motivo.** Aperte **Pedir troca**.
  **O que você deve ver:** o aviso "Pedido de troca enviado para aprovação.". O painel passa a mostrar **De**, **Para**, "Pedido por (seu nome) em (data e hora)" e o botão **Cancelar pedido**. **Não** aparece a linha "Motivo". A P3 fica com contorno amarelo.
- [ ] **3b. Peça com pedido não sai do lugar.** Feche o painel e tente **arrastar a P3**.
  **O que você deve ver:** o aviso "Esta peça já tem um pedido de troca esperando aprovação.". A peça **não é pega** e o **quadro não anda** nesse gesto.
- [ ] **3c. Cancelar.** Abra a P3 e aperte **Cancelar pedido**.
  **O que você deve ver:** o aviso "Pedido de troca cancelado.". O contorno amarelo some e o formulário volta. A aba **Aprovações** diminui em 1.
- [ ] **3d. Com motivo.** Abra a **P4**. Escolha **FALL 27 › Fall 2 › Lançamento 2**, escreva **"Teste do roteiro: peça fica esperando"** e aperte **Pedir troca**.
  **O que você deve ver:** o mesmo aviso de envio. O painel mostra o pedido e a linha **"Motivo: Teste do roteiro: peça fica esperando"**. **Deixe a P4 esperando até o fim.**

---

## 4. Peça lacrada

Na cópia local **nenhuma peça da Ave Rara está lacrada**, então você vai lacrar uma.

- [ ] **4a. Lacrar a P5.** Clique na **P5** › **Abrir card no Planejamento** › **Abrir o card**. No card, em **Informações Gerais**, ache **Lacrado** e aperte **Fechar** (confirme se aparecer pergunta).
  **O que você deve ver:** o botão vira **Reabrir**. Se o **Fechar** estiver desligado, o texto embaixo diz o motivo (por exemplo, falta salvar ou falta grade). Nesse caso use outra peça do bloco, como a OPVL1554 (VESTIDO LYDIA).
- [ ] **4b. A borda verde.** Volte ao **Mural** pelo menu (se a peça ainda não mudou, aperte F5).
  **O que você deve ver:** a **P5** com uma **borda verde mais grossa só no lado esquerdo**. Passe o mouse sobre ela: o texto que aparece diz **"Lacrada"**. Uma peça **aberta** (com o painel aberto) fica com a borda **azul** em volta de tudo, e a esquerda grossa continua. Fechado o painel, a borda azul sai.
- [ ] **4c. Arrastar a lacrada.** Tente **arrastar a P5**.
  **O que você deve ver:** o aviso "Peça lacrada: reabra o lacrado antes de pedir a troca de lançamento.". A peça **não é pega** e o **quadro não anda**. (É a pergunta 2.)
- [ ] **4d. Pelo painel.** Clique na P5.
  **O que você deve ver:** na seção "Mover para outro lançamento", o **mesmo aviso** no lugar do formulário. **Não** dá para pedir.
- [ ] **4e. Desfazer.** Volte ao card, aperte **Reabrir**, volte ao Mural e confira que a borda verde sumiu. (Se preferir manter a P5 lacrada, tudo bem.)

(Peça **já lançada** também não pode ser trocada, mas na cópia local não existe nenhuma na Ave Rara. Esse aviso fica sem teste aqui.)

---

## 5. Aba Aprovações: aprovar e recusar

- [ ] **5a. A lista.** Clique na aba **Aprovações**.
  **O que você deve ver:** três botões redondos, **Esperando (3)**, **Aprovados** e **Recusados**. O número do Esperando é a quantidade de pedidos esperando: **P1, P2 e P4**. A aba também mostra "Aprovações (3)". Só o **Esperando** tem número. (É a pergunta 7.)
  Cada pedido tem: foto, REF, nome, **de → para**, "Pedido por (nome) em (data e hora)" e "Motivo: …" (ou "Motivo: sem motivo"). A coleção só aparece no de → para quando **muda** (na **P2**, sim; na P1 e na P4, não). A etiqueta do "para" é **amarela**.
  Nos **Aprovados** e **Recusados** estão os 4 pedidos antigos.
- [ ] **5b. Aprovar a P1.** No pedido da P1, aperte **Aprovar a troca**.
  **O que você deve ver:** uma pergunta **"Aprovar a troca de lançamento?"** com o texto "A peça … vai de … para …. O card muda de lugar assim que você confirmar.". **Cancelar** não faz nada. Aperte **Aprovar a troca**.
  **O que você deve ver:** o aviso **"Troca aprovada."**. O pedido sai do Esperando (o número cai para 2). Em **Aprovados** ele aparece com "Aprovado por (nome) em (data e hora) — a peça já está no novo lançamento." e a linha **"Aguardando quem pediu confirmar"**. (Se o lugar novo não tiver data, o aviso diz que a peça ficou com a data que já tinha. Isso é esperado.)
- [ ] **5c. Você aprova o próprio pedido.** O pedido da P1 foi **seu**, e você pôde aprová-lo.
  **O que você deve ver:** funcionou, sem bloqueio. (Quem pede pode aprovar o próprio pedido.)
- [ ] **5d. Recusar a P2.** No pedido da P2, aperte **Recusar**.
  **O que você deve ver:** uma janelinha **"Recusar o pedido de troca"** com o campo **"Motivo da recusa (obrigatório)"**. O botão **Recusar pedido** fica **desligado enquanto o campo está vazio**. **Voltar** não faz nada. Escreva **"Teste da recusa: fica na Fall 1"** e aperte **Recusar pedido**.
  **O que você deve ver:** o aviso "Pedido de troca recusado.". O pedido sai do Esperando. Em **Recusados** aparece "Recusado por (nome) em (data e hora) — a peça ficou onde estava.", a linha **"Motivo da recusa: Teste da recusa: fica na Fall 1"** e "Aguardando quem pediu confirmar". (É a pergunta 3.)
- [ ] **5e. A permissão.** Se os botões não apareceram, o texto no alto diz: "Só quem tem a permissão "Aprovar troca de lançamento" vê os botões Aprovar e Recusar." Anote.

---

## 6. De volta ao quadro: verde, vermelho e Confirmar

- [ ] **6a. As cores.** Volte para a aba **Quadro** (FALL 27 + WINTER 27).
  **O que você deve ver:**
  - **P1:** contorno **verde**, e a peça **já no Lançamento 2 da Fall 1** (saiu do Lançamento 1). A data **"Lanç."** dela passa a ser a do bloco novo. Ao passar o mouse: **"Troca aprovada"**;
  - **P2:** contorno **vermelho**, **ainda no Lançamento 1** da Fall 1. Ao passar o mouse: **"Troca recusada"**;
  - **P4:** contorno **amarelo** (esperando). Ao passar o mouse: **"Troca pedida"**;
  - a **P5** (se ainda lacrada) com a borda verde **só do lado esquerdo**, que é outra coisa: a verde da aprovação é em volta de tudo.
  **Regra da cor:** se a peça tem pedido **esperando**, ela é **amarela**. Senão, vale a cor do **resultado mais recente** que ninguém confirmou ainda.
  Marque também **SUMMER 27** e **RESORT 27** no filtro para ver a **LUZIA verde** e a **LILLY vermelha** antigas. A legenda do quadro **não explica** essas cores (é a pergunta 10). Volte o filtro para FALL 27 e WINTER 27.
- [ ] **6b. O painel de cada uma.** Abra a **P1**, a **P2** e a **P4**.
  **O que você deve ver:** o painel mostra **um quadro para cada resultado ainda não confirmado** (e, havendo, o quadro do pedido esperando). Os **seus** vêm primeiro.
  - **P1:** um quadro verde **"Troca aprovada"**, com De, Para, "Por (nome) em (data e hora)" e o botão **Confirmar**;
  - **P2:** um quadro vermelho **"Troca recusada"**, com De, Para, quem recusou e **"Motivo da recusa: Teste da recusa: fica na Fall 1"**, e o botão **Confirmar**. Embaixo, o formulário para pedir de novo;
  - **P4:** o pedido esperando (De, Para, "Motivo: …", **Cancelar pedido**).
- [ ] **6c. Confirmar a P1.** Na **P1**, aperte **Confirmar**.
  **O que você deve ver:** o aviso **"Resultado confirmado."**. O quadro verde some do painel e a **cor verde sai da peça**: ela volta à borda normal. Em **Aprovações › Aprovados**, o pedido da P1 passa a dizer **"Confirmado por (nome) em (data e hora)"**.
- [ ] **6d. Quem confirma.** Só **quem pediu** (ou o administrador da loja) vê o botão **Confirmar**. Quem só lê vê o resultado sem o botão (você testa isso no passo 8).

---

## 7. Pedir de novo a mesma peça

- [ ] **7a. A P2 (vermelha).** Abra a **P2**. No formulário, peça **FALL 27 › Fall 2 › Lançamento 1**, sem motivo, e aperte **Pedir troca**.
  **O que você deve ver:** o aviso de envio. A P2 vira **amarela** e **o vermelho some sozinho**: como foi **a mesma pessoa** que pediu de novo, o resultado anterior dela se confirma sozinho. O painel mostra só o pedido novo.
  Em **Aprovações › Recusados**, o pedido antigo da P2 aparece como **"Confirmado"** (com a hora).
- [ ] **7b. (Só se você tiver um segundo login que edita o Planejamento.)** Entre com ele, marque **SUMMER 27** e **RESORT 27**, abra a **CLUTCH LILLY** (REF ACBO0142, a da SUMMER 27) e peça a troca para **RESORT 27 › R1 › Lançamento 1**. Volte ao seu login.
  **O que você deve ver:** a LILLY **fica amarela** (o pedido esperando vence na cor), e o painel mostra **tudo**: o pedido esperando **e** os **resultados antigos seus** (cada um num quadro, com **Confirmar**). O pedido de outra pessoa **não** apaga o seu resultado.
  Sem um segundo login, pule este item. Ele muda a LILLY, e o passo 8 usa a **LUZIA**.

---

## 8. Quem só pode ler, e o celular

- [ ] **8a. Usuário só leitura.** Saia e entre com um login que **só lê** o Planejamento de Produto. (Se não tiver, me avise.) Abra o Mural e marque **RESORT 27** e **FALL 27**.
  **O que você deve ver:**
  - o aviso âmbar **"Modo somente leitura — você não tem permissão de edição nesta área."**;
  - a **LUZIA verde**. No painel, **um quadro para cada resultado**: o **"Troca aprovada"** e o **"Troca recusada"** antigos, **sem o botão Confirmar**, cada um com o texto **"Aguardando (nome de quem pediu) confirmar o resultado."**;
  - a **P4 amarela** (se ainda esperando). No painel, o **quadro do pedido esperando** (De, Para, quem pediu, motivo) **sem o botão Cancelar pedido**;
  - **não** existe o formulário "Mover para outro lançamento";
  - **arrastar uma peça move o quadro** (a peça não é pega), e a dica da mãozinha não fala em arrastar peça;
  - em **Aprovações**, as listas aparecem **sem** os botões Aprovar e Recusar, e o texto 'Só quem tem a permissão "Aprovar troca de lançamento" vê os botões Aprovar e Recusar.'.
  (Quem **edita**, mas não tem a permissão de aprovar, vê o mesmo texto nas Aprovações e consegue pedir e arrastar.)
- [ ] **8b. Modo celular do computador.** Volte ao seu login. No Chrome aperte **F12** e clique no ícone de celular. Escolha "iPhone 12". Abra o Mural na FALL 27 com zoom acima de 35%.
  **O que você deve ver:**
  - **toque curto** numa peça: abre o painel;
  - **mover o dedo logo** (antes de 0,3 segundo) sobre uma peça: **o quadro anda**, a peça não é pega;
  - **segurar parado por 0,3 segundo** (300 ms) sobre uma peça livre, e depois mover: a **cópia da peça nasce** e segue o dedo; solte sobre outro lançamento e a janelinha do pedido abre;
  - **segurar a peça lacrada** (P5, se ainda lacrada): o **aviso** aparece;
  - a janelinha do pedido cabe na tela e os botões são fáceis de tocar.
  O celular de verdade só dá para testar depois que o Mural estiver no ar.

---

## 9. A peça trocada, no lugar novo

- [ ] **9a. No quadro.** Olhe a **P1** (aprovada no passo 5).
  **O que você deve ver:** ela está no **Lançamento 2 da Fall 1**, no grupo **NOVIDADES**, e **não** está mais no Lançamento 1. No painel, a linha **Lançamento** diz "FALL 27 · Fall 1 · Lançamento 2 (data)". A **P2** (recusada) segue no Lançamento 1, como estava.
- [ ] **9b. No Planejamento.** Na **P1**, aperte **Abrir card no Planejamento** › **Abrir o card**. Em **Informações Gerais**, olhe **Coleção**, **Subcoleção** e **Lançamento**.
  **O que você deve ver:** **FALL 27**, **Fall 1** e **Lançamento 2**. O card já está no lugar novo.
- [ ] **9c. Produto de revenda acompanha.** Em **Estilo & Engenharia › Produto Acabado**, abra a **RESORT 27**, a subcoleção **R1**, e procure **VESTIDO CAMADAS LUZIA** (trocado no pedido antigo). Depois abra a **SUMMER 27** e procure **CLUTCH LILLY**.
  **O que você deve ver:** a LUZIA está em **R1** (e não na SUMMER 27 de onde saiu). A LILLY está na **SUMMER 27**, sem subcoleção, no Lançamento 1. O produto de revenda **acompanha** o card.

---

## O que NÃO dá para testar aqui

- Peça **já lançada** (nenhuma na Ave Rara) e peça na **Integração** (o servidor recusa e a tela mostra o erro).
- O **celular de verdade** (só o modo celular do computador).
- O pedido de **outra pessoa** sobre o seu resultado (só com um segundo login, passo 7b).

---

## Perguntas para você

Responda **sim** ou **não** em cada uma. Em todas, **"sim" = pode deixar como está**.

1. **Zoom mínimo de 35% para pegar a peça. Está bom?** Abaixo disso as fotos nem carregam e a peça fica pequena demais para acertar o destino, então o arrasto move o quadro. **Minha recomendação: sim.**
2. **Peça lacrada: ao tentar arrastar, mostra um aviso e o quadro não anda. Está bom?** **Minha recomendação: sim.**
3. **O motivo do pedido é opcional. O motivo da recusa é obrigatório** (o botão "Recusar pedido" só liga com texto, e o servidor também recusa sem motivo). **Está bom assim?** Quem pediu precisa saber por que recusaram. **Minha recomendação: sim.**
4. **Soltar a peça fora de um lugar válido não faz nada (ela volta).** Está bom? **Minha recomendação: sim.**
5. **"Sem subcoleção" só aparece como destino onde já existe peça.** Para mandar uma peça para "Sem subcoleção" de uma coleção que ainda não tem nenhuma, hoje não dá. Pode ficar assim por enquanto? **Minha recomendação: sim** (é raro; se aparecer a necessidade, a gente cria).
6. **No cartão do pedido, a coleção só aparece quando muda** (o desenho mostrava sempre). Posso deixar assim? ("não" = mostrar sempre.) **Minha recomendação: sim**: a linha fica curta, e a coleção aparece justamente quando a troca é entre coleções.
7. **O número só aparece no botão "Esperando" (e na aba "Aprovações").** Basta? ("não" = número também em Aprovados e Recusados.) **Minha recomendação: sim**: o Esperando é o que pede ação; os outros só crescem.
8. **Com zoom quebrado (ex.: 73%), as fotos e as letras ficam nítidas?** ("sim" = nítidas.) Responda pelo que você viu no passo 2j. Se ficar borrado, vira correção. **Minha recomendação: olhe em 73% e em 41%; se borrar, me diga.**
9. **O contorno amarelo está fácil de ver no tema claro?** ("sim" = está fácil; "não" = eu escureço.) Olhe no passo 2d e no passo 6a. **Minha recomendação: escurecer se estiver fraco**: o contorno é fino e a REF da peça também é amarela.
10. **(Extra) A legenda do quadro não explica as cores novas.** Quer que eu acrescente: amarelo = esperando, verde = aprovada (até confirmar), vermelho = recusada (até confirmar), borda verde grossa na esquerda = lacrada? ("sim" = acrescentar.) **Minha recomendação: sim, acrescentar.**

---

**Me diga o número dos passos que não saíram como escrito e as respostas das perguntas.**
