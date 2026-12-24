# Mural com permissão própria — roteiro da prévia (`http://localhost:5190`)

**Para:** você · **Loja:** Ave Rara · **Chrome**, tema claro.

A prévia é a **cópia local** do banco, com a permissão própria do Mural **já aplicada**. Nada vai para o site de verdade. Antes o Mural usava a permissão do Planejamento. Agora ele tem **item próprio** na tela de permissões e **nasce fechado**: só quem administra a loja o vê, até receber acesso.

Se algo sair diferente de **Deve ver**, anote só o **número do passo** (e da letra, se houver). Se a cópia não permitir o teste, escreva "não deu". O passo **(2 janelas)** pede duas janelas do Chrome **lado a lado** (aba escondida não recebe atualização ao vivo). Cada conta de teste entra numa janela anônima diferente.

## As contas de teste (todas da loja Ave Rara)

Já dei as permissões abaixo **pela tela de permissões**, como quem administra a loja. Aqui estão só os e-mails, sem senha. Se você não souber a senha de alguma conta, use **Admin › Usuários › ⋯ › Redefinir senha** (só na cópia local; nada sai de lá).

| Conta | Mural | Planejamento / Desenvolvimento |
|---|---|---|
| `iris.sung@mageteam.com.br` (Iris Sung) | administra a loja: vê e faz tudo | — |
| `jose.neto@averarabrand.com.br` (José Neto) | **nada** | lê os dois; ainda tem a linha antiga "Aprovar troca de lançamento" do Planejamento (de propósito, passo 11d) |
| `sonia@magestory.com.br` (Sonia Hwang) | **só Ver** | **não tem** o Planejamento de Produto nem o Desenvolvimento |
| `ester.sung@averarabrand.com.br` (Ester Sung) | Ver + Editar do Mural, **sem nenhuma das 6 opções** | edita os dois |
| `fernando.santiago@averarabrand.com.br` (Fernando Santiago) | Ver + **Mover card** | só lê os dois |
| `kaue.alves@averarabrand.com.br` (Kaue Alves) | Ver + **Aprovar troca** | só lê os dois |
| `silene.silva@averarabrand.com.br` (Silene Silva) | Ver + Editar do Mural + **Vagas, Adesivos, Fotos e Aparência** | só lê os dois (**não edita**) |
| `alan.lima@averarabrand.com.br` (Alan Lima) | Ver + **só Vagas** (sem Editar do Mural) | edita o Desenvolvimento, só lê o Planejamento |
| `igor.frascarelli@averarabrand.com.br` (Igor Cuaio) | **tudo**: Ver, Editar e as 6 opções | edita os dois |

Em todos os passos com o quadro, marque a coleção **WINTER 27** (é pequena: 2 lançamentos) e deixe o zoom em **35% ou mais** para poder arrastar uma peça.

## 1. A tela de permissões

- [ ] **1a. Mural na grade.** *Faça:* entre com `iris.sung@mageteam.com.br` (ou com a sua conta) → **Admin › Usuários da Minha Loja** → **Permissões** da Sonia Hwang → procure **Mural**, logo abaixo de **Planejamento de Produto**.
  *Deve ver:* a linha **Mural** com **Leitor** e **Editor**, e embaixo **6 opções**, cada uma com **um liga/desliga só** (a coluna Leitor mostra "—"): **Mover card para outro lançamento**, **Aprovar troca de lançamento**, **Vagas**, **Adesivos**, **Fotos de referência**, **Aparência**. Ligue uma opção: o **Leitor do Mural liga junto**. Tire o Leitor do Mural: **todas as opções desligam**. Ligue só o **Editor** do Mural: **nenhuma opção liga**. (Feche com **Voltar** e **Descartar** para não mudar nada.)
- [ ] **1b. Saiu do Planejamento.** *Faça:* na mesma janela, olhe as seções de **Planejamento de Produto**.
  *Deve ver:* Custos, Preço de venda, Preço de atacado, Fechar custo, Fechar preço, Fechar/reabrir lacrado e Peça Teste. **"Aprovar troca de lançamento" não aparece mais ali.**

## 2. Pessoa sem nada

- [ ] **2a. Sem acesso.** *Faça:* com `jose.neto@averarabrand.com.br`, abra **Estilo & Engenharia** no menu e depois digite `localhost:5190/criacao/mural`.
  *Deve ver:* no menu **não há "Mural"** (só Plan. Tecido, Plan. Produto e Desenvolvimento). A URL direta mostra **Acesso negado**. Isso vale **mesmo com a linha antiga** de aprovação que ele ainda tem.

## 3. Só Ver

- [ ] **3a. Vê tudo, não mexe em nada.** *Faça:* com `sonia@magestory.com.br`, abra o Mural, marque WINTER 27. Procure o botão **Adesivo**, o **+ vaga** no fim de uma fila e o **pincel** do painel. Clique na área de fotos de um painel. Arraste uma peça. Abra a aba **Aprovações**.
  *Deve ver:* o **Mural está no menu** e o quadro aparece completo (peças, contornos, adesivos). **Não há** botão Adesivo, **+ vaga** nem pincel. As fotos abrem **só para olhar** (só o botão Voltar). Ao arrastar uma peça aparece o aviso **"Você não tem a permissão “Mover card para outro lançamento”. Peça a quem administra a loja."** e **nada muda**. Aprovações não tem botões e diz que só quem tem "Aprovar troca de lançamento" vê Aprovar e Recusar.
- [ ] **3b. Ficha desligada.** *Faça:* ainda com a Sonia, clique numa peça.
  *Deve ver:* o painel da peça abre, mas o botão **Abrir card no Planejamento** fica **desligado**, com o aviso de que a ficha só abre para quem tem o Planejamento de Produto.

## 4. Editar do Mural, mas sem "Mover card"

- [ ] **4a. Arrastar não faz nada.** *Faça:* com `ester.sung@averarabrand.com.br` (WINTER 27), arraste uma peça do Lançamento 1 para o Lançamento 2. Depois clique numa peça.
  *Deve ver:* aparece o aviso **"Você não tem a permissão “Mover card para outro lançamento”…"**. **A peça não muda de lugar, o quadro não anda e nenhum pedido nasce.** No painel da peça **não há** "Mover para outro lançamento" nem **Pedir troca**.
- [ ] **4b. Pergunta.** Sem "Mover card", arrastar em cima de uma peça só avisa e **não arrasta o quadro**. Quem só lê perde o "arrastar o quadro pegando numa peça" (com zoom de 35% ou mais). Está bom assim?

## 5. Ver + Mover

- [ ] **5a. Pede, não aprova.** *Faça:* com `fernando.santiago@averarabrand.com.br`, arraste uma peça para o outro lançamento; tente enviar **sem motivo** e depois **com motivo**. Abra a aba **Aprovações**. Depois abra a peça e use **Cancelar pedido**.
  *Deve ver:* a janela **Pedir troca de lançamento** (De / Para); **sem motivo não envia**; ao enviar, a peça ganha **contorno amarelo** e **continua no lugar**. Em Aprovações o pedido aparece em **Esperando**, **sem botões** Aprovar e Recusar. **Cancelar pedido** funciona.
  *(Deixei a Aprovações vazia; os pedidos que eu fiz no teste já foram cancelados.)*

## 6. Ver + Aprovar

- [ ] **6a. Aprova e recusa, não pede.** *Faça:* com a Fernando, deixe **2 pedidos** esperando (passo 5). Depois entre com `kaue.alves@averarabrand.com.br`: arraste uma peça, abra a aba **Aprovações**, **aprove** um pedido (confirme) e **recuse** outro (o motivo é obrigatório). Abra uma peça.
  *Deve ver:* arrastar só **avisa** (ele não tem "Mover card") e no painel da peça **não há Pedir troca**. Em Aprovações aparecem **Aprovar** e **Recusar**. A peça aprovada **só muda de lugar na aprovação**; recusar não mexe no card.

## 7. Opções sem Planejamento ou Desenvolvimento

- [ ] **7a. Botão à vista, desligado, com aviso.** *Faça:* com `silene.silva@averarabrand.com.br` (RESORT 27 tem pinceis e "+ vaga" de sobra), olhe o botão **Adesivo**, os **+ vaga**, o **pincel** de um painel e clique em cada um. Clique também na área de **fotos** de um painel.
  *Deve ver:* os botões **aparecem, mas desligados** (cinza). Ao clicar sai o aviso **"Para isto é preciso também poder editar o Planejamento de Produto ou o Desenvolvimento. Peça a quem administra a loja."** e **nada abre nem grava**. As fotos abrem **só para olhar**, com o mesmo aviso no alto.
- [ ] **7b. Contraste.** *Faça:* com a Silene, olhe os **botões desligados** sobre painéis de cores diferentes. Em RESORT 27, o painel **R1** já está **preto**. Para ver **Navy** e **Branco**, entre com a Igor, mude a aparência de um painel (pincel) e volte a olhar com a Silene.
  *Deve ver:* o texto do **+ vaga** desligado e do botão **Adesivo** continua **legível** em fundo **Navy, Preto e Branco** (o botão desligado é um quadradinho cinza-claro com letra cinza). Anote qual fundo ficou difícil de ler.
- [ ] **7c. Vaga desligada sem tracejado.** *Faça:* ainda na Silene, compare o **+ vaga** desligado com o da Igor (ligado).
  *Deve ver:* o desligado **perde a borda tracejada** e vira um quadradinho cinza liso. Isso incomoda? (É de propósito: sem tracejado ele não parece um botão que funciona.)

## 8. Vagas só com Desenvolvimento, e o Duplicar

- [ ] **8a. Pode virar card.** *Faça:* com `alan.lima@averarabrand.com.br` (ele tem **só Vagas** e **edita o Desenvolvimento**, mas **não** o Planejamento), em RESORT 27 abra a vaga **Blusinha** (card branco tracejado) e **não confirme** (use Cancelar).
  *Deve ver:* a janela **Deseja criar este card?** com **Sim, criar o card** **ligado**. Ou seja: quem tem **Vagas + Desenvolvimento** **pode** transformar a vaga em card. É a sua regra ("a opção E editar o Planejamento OU o Desenvolvimento"). **Está certo assim?**
- [ ] **8b. Duplicar desligado, com aviso.** *Faça:* com o Alan, em WINTER 27, clique em **+ vaga** dentro de **REPETIÇÕES**, crie a vaga e clique nela.
  *Deve ver:* a janela **Deseja criar esta repetição?** abre, mas **Sim, criar a repetição** fica **desligado**, com o aviso **"Duplicar exige poder editar o Mural e o Planejamento de Produto. Peça a quem administra a loja."** (Apague a vaga de teste no **×**.) Mesma regra para quem tem o Mural mas **não** o Planejamento.

## 9. Com tudo

- [ ] **9a. Igual a hoje.** *Faça:* com `igor.frascarelli@averarabrand.com.br`, use o botão **Adesivo**, **+ vaga**, o pincel, a área de fotos, arraste uma peça (pede troca) e abra **Aprovações**.
  *Deve ver:* **tudo liga e funciona** como na prévia anterior: nenhum botão desligado, nenhum aviso de falta de permissão.

## 10. Ao vivo **(2 janelas)**

- [ ] **10a. Quem tem Ver recebe.** *Faça:* na janela 1, entre com a Igor, WINTER 27; na janela 2, com a Sonia (só Ver), WINTER 27. Na 1, cole um **adesivo** novo e depois **exclua**.
  *Deve ver:* na janela 2 o adesivo **aparece sozinho, em cerca de 1 segundo, sem recarregar**, e **some sozinho** quando a Igor exclui. A Sonia abre o adesivo em **leitura** (sem Excluir).
- [ ] **10b. Quem não tem Ver não recebe.** *(Eu já conferi por um script, com 4 contas ao mesmo tempo.)* *Faça:* se quiser ver na tela, abra o Mural com a Igor numa janela e o menu do `jose.neto@averarabrand.com.br` em outra; cole um adesivo.
  *Deve ver:* o José **não vê o Mural** e **não recebe o conteúdo** de nada. Detalhe técnico: se alguém **exclui** um adesivo, a conta sem Ver recebe só um aviso interno com o **número** do adesivo (sem texto, cor nem autor). É assim em todo o sistema; não dá para evitar.

## 11. Celular

- [ ] **11a. Sem atalho vazio.** *Faça:* com a Sonia (ela só tem o Mural, nada mais de Criação), **F12**, ícone de celular, **iPhone 12**, recarregue: veja a **Home**. Depois digite `localhost:5190/criacao/mural`.
  *Deve ver:* a **Home não mostra** o atalho **Estilo & Engenharia** (ele cairia numa tela vazia). A URL direta mostra **"O Mural só abre no computador ou no tablet."** com **Voltar**.
- [ ] **11b. Limite conhecido.** *Faça:* no mesmo iPhone, abra o **menu lateral**.
  *Deve ver:* o grupo **Estilo & Engenharia** ainda aparece e, ao abrir, diz **"Nenhuma tela disponível neste setor para o seu acesso."** É um limite que já sabíamos (só o atalho da Home foi tratado). Atrapalha?

## 12. Auditoria e a linha antiga

- [ ] **12a. Quem mudou a permissão.** *Faça:* com a Iris, **Admin › Auditoria**, procure **Permissões de Usuário** e abra uma linha.
  *Deve ver:* **EDITOU · Permissões de Usuário**, com **a pessoa que mudou**, o dia e a hora, e a frase **"Alterou permissões de … : +N, −M"** com o "de → para" de cada item (ex.: **sem acesso → ver e editar**). Os nomes das chaves aparecem do jeito antigo, sem acento e com `:` (ex.: "Criacao mural:aprovar troca lancamento"); é o padrão da tela para todas as permissões.
- [ ] **12b. Quem pediu e quem aprovou.** *Faça:* depois dos passos 5 e 6, procure na Auditoria o card da peça (título = REF).
  *Deve ver:* **Pedido de troca de lançamento**, **Troca de lançamento aprovada** ou **recusada**, cada linha com **o nome de quem fez**, "de → para" e o motivo.
- [ ] **12c. Mural na Auditoria.** *Faça:* procure **Adesivo do Mural** e **Vaga do Mural**.
  *Deve ver:* criou/excluiu, com o nome de quem fez.
- [ ] **12d. Salvar apaga a linha antiga.** *Faça:* com a Iris, abra as **Permissões do José Neto** e clique em **Salvar** **sem mudar nada**. Depois olhe a Auditoria.
  *Deve ver:* a linha **"Alterou permissões de José Neto: +0, −1"**. A linha antiga **"Aprovar troca de lançamento" do Planejamento** foi apagada (a chave saiu do catálogo; o 1º Salvar da pessoa a remove). Para repetir, peça que eu devolva a linha.

---

## Avisos (decisões já tomadas; só para você saber)

1. **Ninguém herda nada.** Quem tinha "Aprovar troca de lançamento" no Planejamento **perde** essa aprovação: a linha antiga fica sem efeito. Quem administra a loja dá o acesso do Mural a cada pessoa.
2. **Mover e Aprovar são duas opções separadas**; **nenhuma** exige editar o Planejamento. Vagas, Adesivos, Fotos e Aparência exigem a opção **e** editar o Planejamento **ou** o Desenvolvimento. O **Duplicar** (repetição pela vaga) exige Editar do Mural **e** editar o Planejamento.
3. **Ver o Mural vem antes de tudo:** opção ligada sem o Ver do Mural não faz nada.
4. **O Mural só abre em computador e tablet** (como antes).
5. **Deploy (README do kit):** o banco entra **antes** do site; a ida pede horário calmo; o Mural fica fechado para todos, menos para quem administra a loja, até alguém dar acesso (passo 1). Avise as pessoas antes.

Fim do roteiro.

Deu tudo certo e posso agendar o deploy?
