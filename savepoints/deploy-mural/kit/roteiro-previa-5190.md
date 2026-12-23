# Mural — roteiro da prévia (`http://localhost:5190`)

**Para:** você · **Loja:** Ave Rara · **Chrome**, tema claro · mesmo e-mail e senha das prévias anteriores.

A prévia é a **cópia local** do banco (as 7 migrations do Mural já aplicadas); nada vai para o site de verdade. Se algo sair diferente de **Deve ver**, anote só o **número do passo**; se a cópia não permitir (ex.: não há peça lançada), escreva "não deu". Passos **(2 janelas)**: duas janelas do Chrome **lado a lado** (aba escondida não manda seta nem atualiza). Onde disser **outra conta**, entre com outra conta numa janela anônima.

## 1. O quadro

- [ ] **1a. Abrir.** *Faça:* **Estilo & Engenharia › Mural**; marque uma coleção (ex.: FALL 27), depois duas; use **+**, **−**, **Tudo**.
  *Deve ver:* abas **Quadro** e **Aprovações**; faixa por coleção, painel por subcoleção, bloco por lançamento (**NOVIDADES** = versão 1; **REPETIÇÕES** = versão 2+, com ↻). Abaixo de **35%** as fotos somem e arrastar move o quadro.
- [ ] **1b. Dev e PL.** *Faça:* olhe abaixo da REF de uma peça da casa e de uma comprada; clique numa peça.
  *Deve ver:* **Dev:** = a **coluna do Desenvolvimento** da peça (a comprada usa o quadro de revenda); **PL:** só com Etapas PL ligadas e etapa preenchida; abaixo de 35% as duas linhas somem. O clique abre o painel lateral.

## 2. Troca de lançamento, Aprovações e cores

- [ ] **2a. Pedir.** *Faça:* arraste uma peça (zoom ≥ 35%) para outro lançamento; tente enviar sem motivo e com motivo. Depois use, no painel de outra peça, **Mover para outro lançamento › Pedir troca** e **Cancelar pedido**.
  *Deve ver:* a janela **Pedir troca de lançamento** (De / Para); **sem motivo não envia**; a peça fica com **contorno amarelo** e o card **não muda de lugar**.
- [ ] **2b. Lacrada, lançada, Integração.** *Faça:* peça a troca de uma peça **lacrada**, de uma **lançada** e de uma já na **Integração**.
  *Deve ver:* a lacrada **pode** (a borda verde grossa continua); lançada e Integração recebem aviso claro e **nenhum pedido nasce**.
- [ ] **2c. Aprovar, recusar, Confirmar.** *Faça:* em **Aprovações** (conta com a permissão, ou admin da loja) aprove um pedido (confirme) e recuse outro (motivo obrigatório); volte ao quadro com a conta de quem pediu e clique em **Confirmar**.
  *Deve ver:* listas **Esperando / Aprovados / Recusados**; a peça **só muda de lugar na aprovação** e ganha a data do lançamento de destino (destino sem data: fica a que tinha e a tela avisa; peça comprada leva o produto). Contorno **verde** = aprovada, **vermelho** = recusada (motivo no painel; a legenda explica as cores), até o **Confirmar** de quem pediu.
- [ ] **2d. Sem permissão e só leitura.** *Faça:* entre com uma conta **sem** "Aprovar troca de lançamento" e com uma que **só lê** o Planejamento.
  *Deve ver:* sem a permissão, Aprovações lista **sem** os botões de decidir. Quem só lê vê quadro, contornos, adesivos e setas, mas não pede, não decide, não confirma (arrastar peça só move o quadro).

## 3. Vagas (card branco)

- [ ] **3a. Criar e virar card.** *Faça:* no fim da fila de um tecido clique em **+ vaga** (ou **+ vaga em outro tecido**); depois clique na vaga: em **Novidades** ocupe uma vaga do plano, se a lista mostrar, ou **Criar sem usar vaga do plano**; em **Repetições** escolha o card base.
  *Deve ver:* card **branco tracejado** no lugar certo, que **não** aparece no Plan. Tecido; ao virar card, a vaga some, a peça nasce (a **repetição** vai para a fila do tecido do card base) e a janela **Card criado** (ou **Repetição criada**) oferece **Ficar no Mural** e **Ir para o Plan. Tecido** (onde o card agora aparece).
- [ ] **3b. Excluir.** *Faça:* **×** na vaga e confirme. *Deve ver:* ela some; só quem criou, ou quem administra a loja, exclui.

## 4. Adesivos

- [ ] **4a. Colar e editar.** *Faça:* ligue **Adesivo**, clique no quadro, escolha cor e escreva; cole um texto enorme; abra o adesivo, mude algo e use **Voltar**.
  *Deve ver:* só o **nome de quem colou**; o texto **para em 500**, com contador "n/500" e aviso (texto colado maior diz que foi cortado: nada calado); **Voltar** com mudança pergunta "Descartar alterações?".
- [ ] **4b. Mover, esticar, não sobrepor.** *Faça:* arraste um adesivo, estique pela **alça** do canto, cole ou solte um em cima de outro, encha um painel.
  *Deve ver:* mover grava na hora (só na mesma coleção); a alça **para ao encontrar o vizinho**; adesivos **nunca se encostam** (vão ao lugar livre mais perto); sem espaço: "Não há espaço livre para o adesivo aqui."
- [ ] **4c. Recolher e quem não é autor.** *Faça:* **−** num adesivo **(2 janelas, outra conta na 2ª)**. Na 2ª conta (não admin) tente editar o adesivo da 1ª; com a conta só de leitura abra um.
  *Deve ver:* vira etiqueta só com o nome, **só para quem recolheu** (na outra conta ele segue aberto); adesivo alheio abre em **leitura**, sem excluir; quem só lê nem vê o botão **Adesivo**.

## 5. Fotos de referência

- [ ] **5a. Subir e ordenar.** *Faça:* clique na área de fotos no alto de um painel (abre **Fotos de referência — nome**); suba 2 ou 3 fotos (JPG e PNG) por **Adicionar fotos**, solte mais uma em **qualquer ponto da janela**, **arraste um PDF** para a janela (pelo botão **Adicionar fotos** o PDF nem aparece para escolher; só dá para testar arrastando); arraste uma foto para outro lugar; **Salvar**. Para testar a imagem estragada, renomeie um arquivo de texto para `foto.png` e solte na janela.
  *Deve ver:* o **PDF** é recusado **na hora**, com o nome do arquivo. A **imagem estragada** entra na grade com a prévia quebrada e só é recusada **ao Salvar**, com o nome do arquivo, e o Salvar inteiro para: use **Tirar** nela e salve de novo para gravar as outras. Depois do Salvar as fotos aparecem no painel, na ordem (ficam gravadas em WebP). Computador: arrasta a própria foto; tablet: **pela alça** do canto (o resto rola).
- [ ] **5b. Esconder, excluir, sair.** *Faça:* **Esconder do Mural** (foto de card), **Excluir foto** (subida), **Tirar** (nova); depois **Voltar**.
  *Deve ver:* as escondidas ficam em **Escondidas (n)** (**Mostrar de novo**) e as marcadas em **A excluir ao salvar (n)** (**Desfazer**); o card mantém a foto no Planejamento; **nada grava antes do Salvar**, e **Voltar** com mudança pergunta "Descartar alterações?".
- [ ] **5c. Leitura e Adesivo ligado.** *Faça:* conta só de leitura abre a janela; com **Adesivo** ligado clique na área de fotos.
  *Deve ver:* sem botões para quem só lê; com **Adesivo** ligado o clique **cola um adesivo** e não abre a janela.

## 6. Aparência

- [ ] **6a. Mudar.** *Faça:* pincel da faixa e do painel; fundo (12 cores ou "Outra cor"), cor e fonte do título (8 fontes), tamanho P/M/G/GG; escolha fundo e título parecidos; use um fundo escuro.
  *Deve ver:* a mudança aparece **no quadro antes de salvar** (dá para mexer no quadro com a janela aberta); **aviso de contraste** que não impede salvar; escolher uma cor sugere a outra; em fundo escuro o "+ vaga" continua legível.
- [ ] **6b. Salvar, descartar, padrão.** *Faça:* feche sem salvar; mude e salve; **Voltar ao padrão** e salve; com mudança, tente Voltar, trocar de aba ou de filtro.
  *Deve ver:* sem salvar o quadro volta; com mudança pergunta **"Descartar alterações?"**; **Voltar ao padrão** mostra o visual padrão do sistema (mesmo com aparência salva) e só vale no Salvar.
- [ ] **6c. 2 janelas no mesmo painel.** *Faça:* abra a aparência do mesmo painel nas duas e **mude algo nas duas**; salve na 1ª e depois na 2ª.
  *Deve ver:* a 2ª **recebe aviso** de que outra pessoa mudou, **não grava por cima** e a janela continua aberta com as suas escolhas. Se clicar em **Salvar** de novo na 2ª janela, as suas escolhas **valem por cima, de propósito** (depois do aviso): isso **não é defeito**.

## 7. Ao vivo, tela cheia e celular

- [ ] **7a. Setas e exclusão. (2 janelas)** *Faça:* mexa o mouse num painel na 1ª; pare; leve-o ao fundo entre coleções; filtre outra coleção na 2ª. Depois exclua um adesivo e uma vaga na 1ª.
  *Deve ver:* na outra uma seta com **nome** que **desliza** e some com uns 5 s parada; fundo entre coleções = sem seta; quem filtrou outra coleção não vê a de quem está na que não tem; quem só lê também vê as setas e aparece nelas. Adesivo e vaga excluídos **somem na hora**, sem recarregar.
- [ ] **7b. Tela cheia.** *Faça:* **Tela cheia**, aproxime e arraste. *Deve ver:* a **legenda fica fixa** na 1ª linha da caixa, sem andar com zoom nem arrasto.
- [ ] **7c. Celular e tablet.** *Faça:* **F12**, ícone de celular, **iPhone 12**, recarregue; depois **iPad Air**; por fim estreite a janela no computador.
  *Deve ver:* iPhone: **"O Mural só abre no computador ou no tablet."** + **Voltar**; iPad: abre, segurar 0,3 s e arrastar pede troca; **dedo não mostra seta** (iPad numa janela e janela normal na outra: mexa o dedo e olhe a outra); janela estreita no computador **não** bloqueia.

## 8. Auditoria

- [ ] **8a. Nomes e autor.** *Faça:* **Admin › Auditoria** (área Planejamento), procure o que fez, abra cada linha e depois use **Exportar Excel**.
  *Deve ver no TÍTULO da linha:* **Vaga do Mural** e **Adesivo do Mural** (criar, editar, excluir), **Fotos de referência do Mural** (arrumar as fotos) e **Aparência do Mural** (mudar ou **Voltar ao padrão**). O **pedido de troca** e cada decisão ficam na linha do **card**: o título é a **REF do card** (ou o **nome** do card, se ele ainda não tem REF) e, ao abrir, o texto diz **Pedido de troca de lançamento**, **Troca de lançamento aprovada** ou **recusada** (e **cancelado** / **Resultado da troca de lançamento confirmado**), com "de → para" e motivo. O card e a repetição criados pela vaga também mostram a REF (ou o nome) no título e dizem **Card criado pela vaga do Mural** / **Repetição criada pela vaga do Mural**.
  *Em todas:* **pessoa, dia e hora**, frases **com acento** e nunca `mural_...`. No Excel, a coluna **Entidade** traz o nome da ação (**Aparência do Mural**, **Fotos de referência do Mural**, **Pedido de troca de lançamento**; card e repetição criados pela vaga ficam só **Mural**). No **Histórico** do card (menu ⋯ do Sheet), o pedido e as decisões aparecem na seção **Pedido de troca de lançamento** (no cabeçalho da linha e no filtro **Seção**); o card e a repetição criados pela vaga ficam na seção **Mural**.
- [ ] **8b. Sem custo.** *Faça:* com uma conta que tem **Ver Auditoria** mas **não vê custo** (não é admin da loja e não tem a seção de custos) abra o registro de um adesivo, o das fotos e o de uma **repetição criada pela vaga**.
  *Deve ver:* **posição e tamanho** do adesivo, a contagem e as listas das fotos e o **número da Versão** aparecem (sem "valor escondido"); dinheiro segue escondido.

## 9. Data planejada acompanha o Lançamento

*(OTB ligado, coleção cadastrada, conta que edita a data planejada.)*

- [ ] **9a. Sheet do Planejamento.** *Faça:* abra um card, anote a **Data de lançamento (planejada)**, troque o **Lançamento** e depois a subcoleção; feche **sem salvar**; repita e **salve**.
  *Deve ver:* a data **muda sozinha** para a do destino (com aviso); **só grava no Salvar**; lançamento **sem data** no destino: a data fica como estava e um aviso diz isso; sem permissão para a data, ela não muda.
- [ ] **9b. Definir em massa.** *Faça:* selecione 2+ cards › **Definir em massa**, troque o Lançamento **sem** marcar "Aplicar data de lançamento (planejada)" e confirme; repita marcando e digitando uma data.
  *Deve ver:* sem marcar, a janela diz que a data de cada card passa a ser a do lançamento na coleção dele, e ao confirmar muda, com aviso da quantidade; marcando, **vale a sua data**. No Mural a data da peça e a do bloco batem.

---

## Avisos (decisões já tomadas; só para você saber)

1. **Produto comprado muda junto:** aprovada a troca, o Produto Acabado/Importado também muda de coleção e subcoleção; pelo Sheet do Planejamento continua **não** mudando.
2. **Ninguém aprova até a permissão existir:** hoje ninguém tem "Aprovar troca de lançamento" (o Passo 0 espera 0). Quem administra a loja já aprova; às outras pessoas dê a seção em Planejamento de Produto.
3. **A aparência vale para a loja inteira** (fundo e título em par).
4. **A data planejada segue o destino inteiro:** data digitada à mão **antes** de trocar o destino é trocada pela do destino; Excel, Importar e a grade **não** a mudam sozinhos.
5. **Deploy (detalhes no README do kit):** desfazer perde o tamanho dos adesivos (o kit guarda um arquivo antes); as 3 primeiras migrations pedem horário calmo; antes do dia, baixe o certificado da Supabase (Database › SSL Configuration) e salve em `~/.sistrama/supabase-ca.crt`.
