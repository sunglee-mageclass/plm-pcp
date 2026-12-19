# Lacrado: botão Fechar/Fechado que trava a grade

Desenho aprovado pelo dono em 18/dez/2026 (opção A da permissão). Deploy: 64º se ficar pronto a tempo; não segura o corvo.

## Decisão do dono em 18/dez, 13h55 (PREVALECE sobre o resto deste arquivo)

Pergunta: no produto comprado (Acabado e Importado) lacrado, a grade PEDIDA dentro da OC continua editável? Resposta: **"se estiver lacrado, isso não deve ser editável"**. A grade pedida da OC também trava; para mudar o pedido, é preciso reabrir o lacrado. Continuam livres a recebida, o defeito, o recebimento e a grade real.

**Detalhado em 18/dez.** As regras estão no item "Pedido de compra do comprado" da seção Comportamento, abaixo; o mecanismo, os testes e o deploy estão no plano (`docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md`: D4, D12, D13, D14, D15, Task 2B, Task 8, Task 9 e Task 10). Este arquivo já está inteiro na versão nova.

## Pedido e motivo

Palavras do dono: "existe um campo lacrado sim ou não; ele deve ser um botão de fechar/fechado e se fechado, deve mudar o status para lacrado (ter mais uma opção em status) e quando está lacrado, a grade não poderá ser editada sendo possível apenas a grade real que vem depois só". Sobre a permissão: "ninguém reabre a grade por engano depois que o PCP começou".

Lacrado é o sinal para o PCP começar: a partir dali a grade planejada é definitiva.

## Como é hoje

- `modelos.lacrado` (boolean NOT NULL DEFAULT false) é um Select Não/Sim em `InfoGeraisSecao.tsx`, gravado pelo cabeçalho de `salvar_card_planejamento`. Só pinta a borda verde, filtra e sai no Exportar. Não trava nada.
- `modelos.status_planejamento` é outro campo, com 4 valores, lido por cerca de 30 funções SQL e 30 arquivos do front.
- O fechamento de custo (`fechar_custo`/`reabrir_custo`, `trg_aab_custo_fechado`, `fn_custo_fechado_composicao`) já tem o padrão de botão, nome, hora, permissão própria e trava por gatilho.

## Decisões do dono

1. O Select vira botão **Fechar / Fechado**.
2. Fechado mostra o status **Lacrado**.
3. Lacrado trava a grade; só a grade real continua editável.
4. Permissão própria **"Fechar/reabrir lacrado"**, a mesma para fechar e reabrir, dada pessoa a pessoa, como a de fechar custo.

## Propostas apresentadas ao dono junto com a pergunta, sem objeção

5. Reabrir devolve o status que o produto tinha antes.
6. "Lacrado" aparece no status e nos filtros, mas só o botão coloca ou tira.
7. Não fecha produto reprovado nem sem grade.
8. Lacrado e custo fechado são independentes: reabrir um não reabre o outro.
9. Auditoria registra quem fechou, quem reabriu e quando.

## Abordagens

- **Escolhida: `lacrado` continua sendo a verdade e o status é derivado na exibição.** `status_planejamento` fica intocado por baixo. Reabrir devolve o status anterior sem guardar nada a mais, e reserva, OTB, dashboards, Enviar Ordem e Integração continuam contando o produto.
- **Descartada: gravar `lacrado` como 5º valor de `status_planejamento`.** Cada leitor de "planejado/aprovado" teria de aprender o valor novo; um esquecido tiraria o produto da conta em silêncio. Exigiria também uma coluna para o status anterior.

## Comportamento

- **Botão:** ao lado do Status, com "por Fulano, dd/mm hh:mm" quando fechado. Fechar e Reabrir pedem confirmação (AlertDialog), gravam na hora por RPC própria e só funcionam sem alterações pendentes no Sheet, para não lacrar uma grade diferente da que está na tela. Sem a permissão, o botão aparece desabilitado com o motivo.
- **Status fechado:** o Select vira leitura com "Lacrado". Cor própria, coerente com a borda verde atual.
- **Reprovado vence:** produto lacrado que for reprovado depois aparece como Reprovado; o lacre permanece.
- **Grade travada:** a planejada do produto (cor × tamanho, total e grade programada, se ela mudar a planejada) em todas as portas: Sheet do Planejamento, Plan. Tecido (inclusive replicar/derivar do plano), Produto Acabado/Importado, importação, edição em massa e CAD/Explosão. Trava por gatilho no banco, atravessando RPC DEFINER; a tela só espelha. Salvar outros campos do produto continua funcionando com a mesma grade no payload.
- **Grade real livre:** CQ, PCP/Serviços, Direcionamento, recebimento de OC, corte e reversões funcionam como hoje.
- **Pedido de compra do comprado (decisão de 18/dez, 13h55):** no produto Acabado ou Importado lacrado, dentro da OC:
  - a grade PEDIDA e a quantidade total daquele produto não mudam; na tela ficam em cinza com "Pedido travado: produto lacrado por Fulano. Para mudar o pedido, reabra o lacrado.";
  - tirar o produto da OC e excluir a OC são recusados (é mudar o pedido); reabre-se o lacrado antes;
  - recebida, defeito, dados do recebimento, "Marcar como recebido", valor unitário e desconto continuam livres; o status da OC muda sozinho no recebimento, como hoje;
  - OC com vários produtos: só o produto lacrado trava; os outros continuam editáveis e o Salvar deles passa;
  - produto já lacrado ainda pode entrar num pedido ("Fazer pedido", "Adicionar produto", vincular) quando o pedido nasce igual à grade lacrada do card; se nasceria diferente, é recusado com o motivo (reabrir, acertar, fechar de novo). Bloquear o primeiro pedido tornaria o lacrado inútil para o comprado;
  - pedido que já existia e era diferente da grade do card na hora do lacre fica congelado como está;
  - na tela do produto (Produto Acabado/Importado), proporção, quantidade total e quantidade por cor também travam, na tela e no banco, porque é delas que o pedido nasce;
  - item de OC sem produto e produto sem card não têm lacrado: seguem livres.
- **Plan. Tecido:** a linha de card lacrado fica só leitura na grade e diz por quê. Salvar o plano com outros cards não pode falhar por causa de um card lacrado cuja grade não mudou.
- **Cores:** tirar cor que tem grade conta como mudar a grade e é recusado.
- **Duplicar, nova versão e replicar:** nascem abertos, como hoje.
- **Recusa:** mensagem ASCII no banco, traduzida em `erro-mensagem.ts`, dizendo quem lacrou.
- **Aba ou site antigo:** o cabeçalho que chega com `lacrado` igual ao gravado passa; se tentar mudar, é recusado, para ninguém contornar a permissão.
- **Filtros, Exportar, Relatório:** "Lacrado" entra como opção de Status; a coluna e o filtro Lacrado continuam.
- **Manual:** o texto que hoje diz "não trava nada" muda junto.

## Fora de escopo

Travar outros campos do produto, mudar a trava de custo, exigir Lacrado em etapa do kanban ou no envio ao PCP.

## Deploy

Produtos já marcados "Sim" em produção passam a ter a grade travada, e os comprados entre eles passam a ter o pedido em aberto travado. O Passo 0 conta quantos são (lacrados, e OCs em aberto com produto lacrado) e o dono vê os números antes de liberar (na cópia local: 0). Sem autor/hora retroativos: aparecem como "Fechado", sem nome inventado. A permissão nova nasce só para quem o dono escolher; super admin passa, como no fechamento de custo.

## A cargo de quem constrói

Nomes de colunas e funções, texto exato das mensagens, cor do selo e divisão em migrations.
