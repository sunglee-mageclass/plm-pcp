# Mural — roteiro de verificação na prévia local (`http://localhost:5190`)

> **Rascunho da Tarefa 19.** A Tarefa 20 fecha este roteiro com a prévia final (cópia local com as 7 migrations aplicadas, 940000 a 991000). Itens marcados **(se já entrou)** dependem de telas que, na hora em que este kit foi montado, ainda estavam em construção: se o item não existir na prévia, anote "não existe ainda" e siga.

**Para:** o dono do produto · **Loja de exemplo:** Ave Rara · **Navegador:** Chrome, tema claro.

A prévia usa a **cópia local** do banco; nada vai para o site de verdade, e o que você fizer aqui muda só a cópia. Entre com o mesmo e-mail e a mesma senha das prévias anteriores. Marque cada caixa; se algo não sair como está em **"O que você deve ver"**, anote o número do passo.

---

## 0. O que já está escrito (não repito aqui)

Faça primeiro, na ordem, os roteiros que já existem — eles continuam valendo:

- [ ] **Parte 1 — abrir o Mural, escolher coleções, casos especiais, zoom e mover:** `docs/superpowers/plans/2026-12-21-mural-roteiro-previa-parte1.md`
- [ ] **Parte 3 — ordem das coleções e ano, arrastar uma peça, pedir troca pelo painel, peça lacrada, aba Aprovações (aprovar e recusar), avisos do resultado:** `docs/superpowers/plans/2026-12-21-mural-roteiro-previa-parte3.md`
  - **Mudou depois dele** (decisões do dono de 22/dez): peça **lacrada não bloqueia mais** o pedido (só **lançada**/lançamento real bloqueia); o **motivo do pedido é obrigatório**; é possível pedir destino **sem lançamento** e **sem subcoleção**; o contorno da peça com pedido é mais escuro; a legenda explica as cores. Onde o roteiro da Parte 3 diz o contrário, vale esta linha.

## 1. Vagas (card branco) e virar card

- [ ] **1a. Criar uma vaga.** No Mural, use o botão de nova vaga e escolha coleção, subcoleção, grupo (novidade ou repetição), tecido do Plan. Tecido e (se pedir) card base.
  **Deve ver:** um card **branco com contorno tracejado** no lugar certo do quadro (a legenda diz "Tracejado = vaga").
- [ ] **1b. Vaga ocupando a vaga do plano.** Crie uma vaga num tecido que já tem vaga reservada no Plan. Tecido.
  **Deve ver:** o Plan. Tecido recarrega a lista e a vaga aparece lá também.
- [ ] **1c. Virar card.** Abra a vaga e crie o card dela.
  **Deve ver:** a vaga some e a peça nasce no Planejamento de Produto, no mesmo lugar do quadro. Teste os dois caminhos: **ficar no Mural** e **ir para o Plan. Tecido**.
- [ ] **1d. Excluir vaga.** Exclua uma vaga (**Excluir vaga**).
  **Deve ver:** ela some do quadro e do Plan. Tecido. Conferir na **Auditoria** (entidade Mural): criar, virar card e excluir aparecem com o seu nome e a hora.

## 2. Adesivos

- [ ] **2a. Colar.** Ligue **Adesivo**, clique no quadro e escreva a anotação.
  **Deve ver:** a anotação colada no ponto clicado, com autor.
- [ ] **2b. Editar e outra pessoa.** Edite o seu adesivo. Entre com **outra conta** (outra aba anônima) e tente editar/apagar o adesivo da primeira.
  **Deve ver:** a outra pessoa **vê** o adesivo (ao vivo, sem recarregar), mas **não apaga** o que não é dela.
- [ ] **2c. Tamanho do adesivo (se já entrou).** Redimensione o adesivo pela alça.
  **Deve ver:** o tamanho fica salvo, e vale para os outros. Tamanho fora dos limites é recusado.

## 3. Fotos de referência

- [ ] **3a. Subir.** Em um painel, abra **Fotos de referência** e suba uma foto (se puder, uma grande).
  **Deve ver:** a foto entra no painel, comprimida, e os outros a veem.
- [ ] **3b. Tirar.** Esconda/exclua uma foto (**Fotos escondidas** / **Fotos a excluir**).
  **Deve ver:** a foto sai do painel e não volta ao recarregar. Confira também na Auditoria.

## 4. Aparência por coleção/subcoleção **(se já entrou)**

- [ ] **4a. Pincel na faixa e num painel.** Clique no pincel da faixa da coleção e depois no de um painel de subcoleção.
  **Deve ver:** cor de fundo (paleta e cor livre), fonte (lista de 8), tamanho e cor do título; a mudança aparece **no quadro antes de salvar**.
- [ ] **4b. Cancelar × Salvar.** **Cancelar** descarta; **Salvar** grava.
  **Deve ver:** depois de salvar, **outra pessoa** (outra aba) vê a nova aparência.
- [ ] **4c. Voltar ao padrão.** Use **Voltar ao padrão**.
  **Deve ver:** o painel volta à aparência de antes.
- [ ] **4d. Aviso de contraste.** Escolha fundo e título muito parecidos.
  **Deve ver:** um aviso de contraste (cor de fundo e cor do título são escolhidas **juntas**: escolheu uma, a outra é sugerida).
- [ ] **4e. Auditoria.** Conferir que a mudança de aparência aparece na Auditoria com autor e hora.

## 5. Duas abas, com setas **(se já entrou)**

- [ ] Abra o Mural em **duas abas ou duas contas ao mesmo tempo**.
  **Deve ver:** as **setas** (ponteiros) de cada pessoa aparecem para a outra, e o adesivo colado por uma aparece para a outra. (Texto exato a confirmar na Tarefa 20.)

## 6. Linhas "Dev" e "PL" na peça

- [ ] Em qualquer card do Mural, olhe logo abaixo da **REF**.
  **Deve ver:** as linhas **Dev** e **PL** (quem desenvolve / quem planeja), em todos os cards — internos e comprados.

## 7. Peça lançada, lacrada e na Integração

- [ ] **Lacrada:** pode pedir troca (não bloqueia mais); a borda verde grossa na esquerda continua.
- [ ] **Lançada** (com lançamento real) **ou na Integração** (produto integrável/integrado): tentar arrastar ou pedir pelo painel. **Deve ver:** aviso claro, nenhum pedido criado.

## 8. Aprovar e recusar com duas contas

- [ ] **Conta SEM a permissão** "Aprovar troca de lançamento": **não** vê os botões Aprovar/Recusar.
- [ ] **Conta COM a permissão** (ou admin da loja): aprova um pedido e recusa outro (recusa exige motivo).
  **Deve ver:** a peça só muda de lugar na **aprovação**; a **Auditoria** mostra pedir, aprovar e recusar com autor e hora; quem pediu vê o resultado e o aviso some depois de visto.

---

## Avisos que você precisa ler (e dizer se concorda)

1. **Produto comprado muda junto.** Quando a troca de um **produto comprado** (Acabado/Importado) é aprovada, o produto muda de **coleção/subcoleção** também na tela de Produto Acabado/Importado. Pelo Sheet do Planejamento continua **não** mudando, como hoje. **Você confirma que é isso?**
2. **Ninguém aprova até a permissão existir.** Hoje **ninguém** tem a seção nova **"Aprovar troca de lançamento"** (o Passo 0 conta: esperado 0). Só os admins da loja aprovam até você dar a seção a alguém, em Planejamento de Produto, nas permissões da pessoa.
3. **A aparência vale para a loja inteira** (todo mundo vê a mesma), e fundo + título são escolhidos juntos. **Você confirma a lista de 8 fontes e a paleta?**
4. **Desfazer o deploy perde o tamanho dos adesivos** (o resto fica). O kit guarda um arquivo antes (veja o README).
5. **Horário do deploy:** as 3 primeiras migrations pedem **horário calmo** (prendem login/upload por milissegundos).
6. **Passo novo para você, antes do dia do deploy:** baixe o **certificado da Supabase** (painel da Supabase → Database → SSL Configuration → "Download certificate") e salve em `~/.sistrama/supabase-ca.crt`. Sem ele o kit para antes de conectar no banco de verdade.
