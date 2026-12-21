# Mural — roteiro de teste da Parte 1 (prévia)

**Para:** o dono do produto · **Data:** 21/dez/2026 · **Endereço:** http://localhost:5190

Esta é a **Parte 1 do Mural**: o quadro só para **olhar**. Ele se monta sozinho com os cards que já existem no Planejamento de Produto. Nada que você fizer aqui muda os cards.

A prévia usa a **cópia local** do banco (uma cópia antiga dos dados). Nada vai para o site de verdade. Entre com o **mesmo e-mail e a mesma senha** das prévias anteriores. Os números abaixo (quantas peças tem cada coleção) são da cópia local de hoje e podem variar um pouco.

Marque cada caixa ao terminar o passo. Se algo não sair como está escrito em **"O que você deve ver"**, anote qual passo foi.

---

## Antes de começar

- [ ] **A.** Abra http://localhost:5190 e entre com o seu usuário de sempre.
  **O que você deve ver:** a tela inicial do sistema. Os exemplos deste roteiro são da loja **Ave Rara** (é nela que estão as coleções FALL 27, WINTER 27, RESORT 27 e SUMMER 27). Se você entra em outra loja, me avise que eu troco os exemplos.
- [ ] **B.** Use o Chrome para quase tudo. O Safari tem um passo só dele (passo 7).
- [ ] **C.** Se a primeira abertura do Mural demorar, é normal: a prévia está se preparando. **Não conte esse tempo.** Feche e abra de novo antes de medir (passo 11).

---

## Parte 1 — Abrir o Mural

- [ ] **1. Pelo menu.** No menu da esquerda, abra **Estilo & Engenharia** e clique em **Mural**.
  **O que você deve ver:** a página **Mural** com o texto "A coleção como na parede: peças por lançamento e tecido." e duas abas: **Quadro** e **Aprovações**. Sem nenhuma coleção marcada, o quadro mostra **todas** as coleções (o texto ao lado do filtro diz "Coleção: todas"), uma faixa ao lado da outra.
- [ ] **2. Pela página do setor.** Clique em **Estilo & Engenharia** (no menu, ou no caminho que fica no alto da página do Mural). Ache o cartão **Mural**, logo depois do cartão do Planejamento de Produto, e clique nele.
  **O que você deve ver:** o mesmo Mural.
- [ ] **3. Aba Aprovações.** Clique em **Aprovações**.
  **O que você deve ver:** "Em construção". É esperado: ela chega na Parte 3. Volte para **Quadro**.

---

## Parte 2 — Escolher coleções

- [ ] **4. Uma coleção.** Clique em **Filtros**, marque **FALL 27** e feche a janelinha.
  **O que você deve ver:**
  - O texto "Coleção: FALL 27" ao lado do filtro.
  - Uma **faixa** com o nome **FALL 27** em letras grandes.
  - Dentro dela, um **painel por subcoleção** (Fall 1 e Fall 2), com o nome e o **mês** em cima (o mês sai das datas dos lançamentos).
  - Em cada painel, as **fotos de referência** dos cards numa área de **altura fixa** (igual em todos os painéis): com muitas fotos, elas encolhem para caber. Sem legenda em cima da foto; passe o mouse para ver de qual card ela veio.
  - Dentro do painel, um **bloco por lançamento** ("Lançamento 1", "Lançamento 2", com a data ao lado).
  - Em cada bloco, **NOVIDADES** (verde, versão 1) e **REPETIÇÕES** (vermelho, versão 2 em diante).
  - Em cada grupo, **uma fila por tecido**, com o nome do tecido em cima das peças, com **até 5 peças por linha** (da 6ª em diante, desce para a linha de baixo).
  - Cada peça: foto, etiqueta no canto de cima (**INT**, **PA** ou **PI**), a **REF** em amarelo e, embaixo, "Lanç. dd/mm" e "Lacre dd/mm" (ou "sem lacre").
  - Uma legenda embaixo do filtro explicando as cores e as etiquetas.
- [ ] **5. Duas coleções.** Marque também **WINTER 27**.
  **O que você deve ver:** duas faixas **lado a lado**, FALL 27 e WINTER 27. O texto do filtro mostra "Coleção: FALL 27 · WINTER 27". Desmarque uma delas e confira que só uma faixa fica.

---

## Parte 3 — Casos especiais (nada pode sumir sem aviso)

Use a coleção que for mais fácil de achar cada caso. Se não achar um caso, anote "não achei" e siga.

- [ ] **6a. Subcoleção ou grupo sem peça.** Uma subcoleção sem nenhuma peça tem de aparecer mesmo assim. Na Ave Rara não existe uma assim; na **Loja Teste**, a coleção **Teste 1** tem 3 subcoleções e só 2 peças. Se não conseguir entrar nessa loja, confira o parente próximo: na **WINTER 27**, o grupo **REPETIÇÕES** quase não tem peça, e a **RESORT 27** tem a subcoleção **Repetições** com só 1 peça.
  **O que você deve ver:** o painel aparece mesmo vazio, e o grupo sem peça mostra "**Sem peças**". Nada some do quadro por falta de dado.
- [ ] **6b. Peça sem lançamento.** Marque **RESORT 27** (tem cerca de 70 peças sem lançamento).
  **O que você deve ver:** no painel, um bloco chamado **Sem lançamento**, no fim. As peças não somem.
- [ ] **6c. Produtos comprados.** Ainda na RESORT 27, olhe as filas de um grupo.
  **O que você deve ver:** depois das filas de tecido, as filas **Acabado** (etiqueta **PA**, marrom) e **Importado** (etiqueta **PI**, roxa). Elas ficam no mesmo lançamento e no mesmo grupo das peças internas.
- [ ] **6d. Repetição.** Procure uma peça no grupo **REPETIÇÕES**.
  **O que você deve ver:** um selo redondo **↻ v2** (ou v3…) no canto da peça.
- [ ] **6e. Sem subcoleção.** Marque **SUMMER 27**.
  **O que você deve ver:** um painel **Sem subcoleção** com as peças dela.
- [ ] **6f. Avisos amarelos.** Se aparecer "subcoleção não cadastrada" ou "lançamento fora da lista", confira que a peça está lá e que o aviso explica o motivo ao passar o mouse.
- [ ] **6g. Reprovados.** Marque só **FALL 27**. Ligue o interruptor **Mostrar reprovados**.
  **O que você deve ver:** aparecem mais peças (na cópia local, cerca de 9). Desligue, e elas somem de novo. Por padrão, reprovados ficam escondidos.
- [ ] **6h. Datas nas peças.** Desligue **Mostrar datas nas peças**.
  **O que você deve ver:** as linhas "Lanç. …" e "Lacre …" somem das peças. Ligue de novo e elas voltam.

---

## Parte 4 — Zoom e mover

Marque **FALL 27** de novo. Existem várias formas de aproximar e de mover. Teste todas.

- [ ] **7a. Botões.** Na barra pequena do canto de cima do quadro, use **+**, **−** e **Tudo**.
  **O que você deve ver:**
  - **+** aproxima e **−** afasta, um passo de cada vez.
  - O número **%** entre os botões mostra o zoom atual. O mínimo é 10% e o máximo é 200%.
  - **Tudo** afasta e centraliza para o quadro **caber na tela**. Ele nunca passa de 100% (não aumenta) e nunca fica abaixo de 10%. Numa coleção muito grande (a RESORT 27), mesmo em 10% pode sobrar um pedaço fora da tela: isso é esperado, não é erro.
- [ ] **7b. Pinça no trackpad.** Faça o movimento de pinça sobre o quadro.
  **O que você deve ver:** só o **quadro** aproxima ou afasta, sempre em volta do ponto onde estão seus dedos. **O resto da página (menu, título) não pode mudar de tamanho.**
- [ ] **7c. Ctrl (ou ⌘) + roda do mouse.** Segure **Ctrl** (no Mac, pode ser **⌘**) e gire a roda.
  **O que você deve ver:** o quadro aproxima ou afasta em volta do ponteiro, em passos suaves (um giro não pode "pular" de 100% para 14%).
- [ ] **7d. Mover.** Faça cada um:
  - Dois dedos no trackpad, para os lados e para cima/baixo.
  - Roda do mouse, sem Ctrl.
  - Segurar o botão do mouse no fundo do quadro e arrastar.
  **O que você deve ver:** o quadro anda junto com a mão, nas duas direções. O cursor vira uma mãozinha enquanto você arrasta.
- [ ] **7e. Arrastar por cima de uma peça.** Comece o arrasto com o mouse em cima de uma peça e solte.
  **O que você deve ver:** o quadro se move e **o painel da peça NÃO abre** (só um clique de verdade abre).
- [ ] **7f. Soltar fora da janela.** Arraste o quadro e solte o botão do mouse **fora da janela do navegador**. Volte com o mouse para dentro.
  **O que você deve ver:** o quadro **não fica grudado** no cursor.
- [ ] **7h. Tela cheia.** Na barra do quadro, clique no botão **Tela cheia** (o de quadrado com setas).
  **O que você deve ver:** o quadro ocupa a tela inteira, sem menu e sem topo. Clique numa peça: o painel dela abre por cima. Aperte **Esc** (ou o mesmo botão) para voltar ao normal.
- [ ] **7g. Safari.** Repita 7b, 7c e 7d no **Safari** (a pinça usa outros sinais lá).
  **O que você deve ver:** o mesmo que no Chrome. Anote qualquer diferença.

---

## Parte 5 — Fechar e abrir de novo (a vista fica guardada)

- [ ] **8.** Aproxime o quadro (uns 60%) e mova-o para ver outro canto. **Espere 2 segundos parado.** Depois feche a aba e abra o Mural de novo pelo menu. (Pode também apertar F5.) **Não** marque a coleção outra vez.
  **O que você deve ver:** a coleção **já vem marcada** no filtro (o filtro também fica guardado) e o quadro volta **no mesmo zoom e no mesmo lugar**.
  Teste também: marque outra coleção (ou duas). Cada combinação de coleções guarda a sua própria vista.

---

## Parte 6 — Clicar numa peça

- [ ] **9. Abrir a peça.** Clique em uma peça.
  **O que você deve ver:** um painel desliza pela direita com:
  - **foto maior**, com uma etiqueta "foto: modelo" (ou croqui, desenho técnico, referência) dizendo de onde ela veio;
  - **REF, nome, versão e origem** (Interno, Acabado ou Importado);
  - **Tecido 1** (só nas peças internas; Acabado e Importado não têm essa linha) e **Lançamento** (coleção · subcoleção · lançamento, com a data);
  - as **4 datas**: Desenho técnico, Aprovação, Piloto 1 e Lacre (fechado em). Data que não existe aparece como "—"; peça lacrada antes de o sistema guardar a data aparece como "Lacrado (sem data)";
  - o botão **Abrir card no Planejamento**.
  - no quadro, a peça aberta fica com a **borda azul**; ao fechar o painel, a borda volta ao normal.
- [ ] **10. Abrir o card.** Clique em **Abrir card no Planejamento**.
  **O que você deve ver:** uma pergunta: "Sair do Mural e abrir o card no Planejamento?". Se clicar em **Cancelar**, nada acontece e o painel continua. Se clicar em **Abrir o card**, você vai para o Planejamento de Produto com aquele card aberto. O Mural **nunca** sai sozinho.
  Feche o painel (X ou Esc) e confira que o quadro fica como estava.

---

## Parte 7 — A medição: ~300 peças em menos de 2 segundos

Use um cronômetro (o do celular serve). Como o filtro de coleção fica guardado, o quadro abre sozinho depois de recarregar. Por isso, **antes de cada medida**: marque só a coleção que vai medir, recarregue a página com **Ctrl + Shift + R** (no Mac, **⌘ + Shift + R**) e dispare o cronômetro no momento em que apertar as teclas. Faça cada medida 3 vezes e anote o pior tempo.

| Coleção | Peças (cópia local) |
|---|---|
| FALL 27 | cerca de 230 |
| RESORT 27 | cerca de 400 |
| todas (nenhuma marcada) | cerca de 600 (o caso mais pesado) |

- [ ] **11a. Abrir a coleção.** Conte do momento em que você marca a coleção no filtro até o quadro aparecer **com as peças e as REFs** (as fotos podem chegar um pouco depois).
  **Resultado esperado:** **menos de 2 segundos**.
- [ ] **11b. Apertar Tudo.** Com a RESORT 27, aperte **Tudo** (isso coloca todas as peças na tela de uma vez).
  **Resultado esperado:** a tela **não congela**, e as fotos vão aparecendo em poucos segundos. Depois disso, arrastar e dar zoom continuam suaves.
- [ ] **11c. Arrastar sem travar.** Com o zoom em uns 50%, arraste o quadro por todo o comprimento.
  **Resultado esperado:** o movimento acompanha a mão, sem engasgar.

**Se não fechar (passou de 2 segundos, ou travou no Tudo):** não precisa fazer nada. Me diga os tempos. Isso vira uma tarefa de correção **antes da Parte 2**: o sistema passa a pedir no máximo 12 fotos por vez, em fila, e, abaixo de 35% de zoom, mostra um bloco com a REF no lugar da foto.

---

## Parte 8 — Usuário que só pode ler

- [ ] **12.** Saia e entre com um usuário que **só tem permissão de leitura** no Planejamento de Produto. (Se você não tiver um na cópia local, me avise que eu preparo.)
  **O que você deve ver:**
  - O Mural abre e mostra o **mesmo quadro**.
  - No alto, o aviso âmbar "**Modo somente leitura** — você não tem permissão de edição nesta área."
  - Filtro, interruptores, zoom, arrastar, clicar na peça e **Abrir card no Planejamento** funcionam normalmente. Nesta parte não existe nada para editar, então nada deve aparecer travado de forma estranha.
  - Repita rapidinho o passo 8 com ele: o filtro e a vista (zoom e posição) também devem ficar guardados para esse usuário. Se não ficarem, anote.
  - Um usuário **sem** permissão de ver o Planejamento não vê o item **Mural** no menu. Se entrar pelo endereço, vê "Acesso negado".

---

## Parte 9 — No celular

A prévia só existe no seu computador, então o celular de verdade fica para depois que o Mural estiver no ar. Para testar o que dá agora, use o **modo celular do navegador**: no Chrome, aperte **F12** e clique no ícone de celular (ou tablet) no canto de cima do painel que abriu. Escolha um aparelho, por exemplo "iPhone 12".

- [ ] **13a. Arrastar e tocar.** No modo celular, arraste com o mouse (faz o papel do dedo) e dê um clique rápido numa peça.
  **O que você deve ver:** arrastar move o quadro; um toque curto numa peça abre o painel; arrastar por cima de uma peça não abre o painel.
- [ ] **13b. Tamanhos.** Escolha um aparelho pequeno (uns 360 px de largura).
  **O que você deve ver:** a barra de **+ / % / − / Tudo** cabe na tela e os botões são fáceis de tocar; o painel da peça ocupa a largura toda e dá para fechar; a página não ganha uma barra de rolagem lateral estranha.
- **Pinça com dois dedos:** não conte com o modo celular do computador para isso (ele pode simular a pinça do próprio navegador, e não a do Mural; se a página inteira aumentar em vez do quadro, **não é defeito do Mural**, ignore). A pinça com o dedo fica para um celular de verdade depois que o Mural estiver no ar. A pinça do quadro você já testou no trackpad (passo 7b).

---

## O que AINDA NÃO existe nesta parte (não estranhe)

Estas coisas chegam nas **Partes 2 e 3**:

- **Vagas** (o "+ vaga" no fim de cada fila) e o botão de criar card a partir de uma vaga.
- **Adesivos** (post-its de anotação).
- **Fotos de referência subidas** no Mural (por enquanto só aparecem as que já estão nos cards).
- **Presença ao vivo** (seta e nome de quem está no quadro).
- **Mover peça de lançamento** (pedido de troca, borda vermelha da peça com pedido pendente).
- A aba **Aprovações** (hoje mostra "Em construção").

Nesta parte o quadro **não edita nada**: nenhuma peça muda de lugar.

---

## Achou algo?

**Me diga o que viu e em qual passo.** Pode ser só o número do passo e uma frase. Um achado vira uma tarefa de correção **antes** de eu começar a Parte 2. As Partes 2 e 3 só começam quando você disser para seguir.
