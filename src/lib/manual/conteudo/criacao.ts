// Conteúdo do Manual — módulo CRIAÇÃO (Estilo & Engenharia).
// Formato GUIA DE USO (como fazer, passo a passo, com o fio do processo): cada tela abre situando-se no FLUXO,
// traz um "Como usar esta tela" com passos numerados ({tipo:"passos"}) e, por fim, os campos como referência.
// Fiel aos componentes reais (src/routes/_authenticated/criacao.*.tsx, src/components/{planejamento,plan-tecido,
// produto-acabado,produto-importado,armario,desenvolvimento}), aos InfoHover do Sheet e às regras do CLAUDE.md.
import { p, type CampoManual, type ConteudoTelas, type SecaoConteudoManual } from "./tipos";

// Verbete do "pode ir para" (Config da Loja › Status do Kanban e Fluxo de Revenda; corvo, Fase 2). Mora na parte das fases do kanban das 2 telas que mostram o quadro
// (Planejamento e Desenvolvimento): o Manual não tem tela da Config da Loja (é só do administrador da loja). Um texto só, para as duas telas não se afastarem.
// Fiel ao código: `RequisitosStatusDialog` (bloco "Depois desta coluna, pode ir para:"), `configuracoes.tsx` (remover coluna: `removerColunaDasTransicoes`; renomear não tem
// tratamento: a key muda e a lista antiga é ignorada pelo leitor), `transicoes.ts` (comprado lê só a lista do Fluxo de Revenda) e `destinos.ts` (regra padrão e "já cumpre").
const PODE_IR_PARA: CampoManual = {
  campo: "pode_ir_para",
  rotulo: "“Depois desta coluna, pode ir para” (Config da Loja)",
  quando: "definido em Config da Loja, pelo administrador da loja",
  ajuda: [
    p("“Pode ir para” é uma lista que a loja monta para cada coluna: para onde o card pode ir depois dela. O corvo, o mascote do card aberto, usa essa lista para sugerir o destino."),
    p("Fica na janela do botão “Requisitos” de cada coluna, em Config da Loja › Status do Kanban, no bloco “Depois desta coluna, pode ir para:”. O botão só se chama “Pode ir para” em dois casos. Um é a coluna Reprovado, com o Kanban automático ligado. O outro é o Fluxo de Revenda, enquanto a loja ainda não escolheu por quais colunas a revenda passa. Nos demais casos ele se chama “Requisitos”, mesmo na coluna sem requisito. A lista só vale depois do Salvar da página."),
    { tipo: "lista", itens: [
      "Nenhuma marcada: tudo como antes. O corvo sugere as colunas à frente e as de mover à mão, como Ajuste, Stand By e Cancelado. Se a coluna não tem requisito, ele sugere todas as outras, também as de trás (menos a primeira coluna do quadro, quando ela não tem requisito).",
      "Alguma marcada: o corvo sugere só as marcadas. Para limitar, basta marcar só as colunas que valem. Marque também as saídas feitas à mão que valem para essa coluna.",
      "A primeira coluna do quadro só é sugerida se tiver requisito. Na revenda, vale a primeira coluna do fluxo da revenda. Por isso a caixa dela, nas listas das outras colunas, só aparece nesse caso, ou se ela já estava marcada.",
      "Não trava o arraste nem o “Mover para”. Quem trava são os requisitos de entrada de cada coluna.",
      "Com o Kanban automático ligado, o corvo também não sugere uma coluna que o card já cumpre, porque o quadro não deixaria arrastar para ela.",
      "Produtos comprados (revenda e importado) têm lista própria, no card Fluxo de Revenda, também em Config da Loja. A lista do Status do Kanban não vale para eles. Esse card só aparece nas lojas com o módulo Produto Acabado.",
      "Quem salvou fica na Auditoria, com o dia e a hora. A linha se chama “Pode ir para (kanban)”. A do Fluxo de Revenda leva o nome do fluxo na frente.",
    ] },
    p("Remover uma coluna do quadro tira essa coluna de todas as listas, no Status do Kanban e no Fluxo de Revenda, e apaga a lista dela. Quando uma lista só tinha essa coluna, ela some e a coluna dona da lista volta à regra de antes. Se outra linha do quadro tem o mesmo nome, nada é tirado."),
    p("Renomear uma coluna conta como criar outra. O nome novo começa sem lista, e a lista do nome antigo deixa de valer. Nas outras listas, só a marca do nome antigo deixa de valer; as demais ficam. Se uma lista ficar sem nenhuma marca, a coluna dela volta à regra de antes. Marque de novo depois de renomear. Trocar só maiúsculas, minúsculas ou acentos não muda a coluna."),
  ],
};

// Verbete dos requisitos de entrada cobrindo todos os campos do card e a regra "não se aplica" dos comprados (PA/PI; Deploy D Item 3).
const REQUISITOS_COMPRADOS: CampoManual = {
  campo: "requisitos_comprados",
  rotulo: "Requisitos de entrada e produtos comprados (Produto Acabado e Importado)",
  quando: "definido em Config da Loja, pelo administrador da loja",
  ajuda: [
    p("A loja pode exigir qualquer campo do card como requisito de entrada de uma coluna do quadro. Entram informações gerais, fornecedor, REF e SKUs, equipe, materiais, insumos, preços, fechamentos, anexos, shooting e etapas de produção."),
    p("No Fluxo de Revenda (que vale para Produto Acabado e Produto Importado), a lista de requisitos mostra todos os campos do card. Os itens que não existem em produtos comprados (tecido, CAD, grade cortada e molde) aparecem como “não se aplica” e contam como cumpridos automaticamente."),
    p("Entre os requisitos está o “Ajustes resolvidos”. Ele só passa quando não há nenhum ajuste da prova em aberto. Card sem nenhum comentário também passa. Com o kanban automático ligado, o card com ajuste em aberto fica parado (ou volta) até alguém marcar “Resolver” em Ajustes na Prova. Quem resolve é quem edita o Desenvolvimento. Comentar, resolver, reabrir e excluir um ajuste ficam na Auditoria, com quem fez e quando (inclusive quando o autor exclui um ajuste ainda em aberto)."),
    p("Em card já enviado à Explosão, use “Editar” para liberar a seção e poder resolver. Em produto comprado (Produto Acabado e Importado), a seção Ajustes na Prova pode estar escondida pelo Fluxo de Revenda: se houver ajuste em aberto, mostre a seção lá, em Config da Loja, para poder resolver."),
  ],
};

const PLANEJAMENTO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Onde o produto nasce",
    intro: [
      p("O Planejamento de Produto é o coração da Criação: é aqui que cada produto nasce e é desenvolvido de ponta a ponta — identidade, classificação, preço, ficha de materiais (BOM), grade, corte (CAD) e mão de obra — até ser enviado ao corte e lançado. Cada produto é um card que avança pelas fases do quadro à medida que fica completo."),
      p("No fio do processo: quando a loja usa o OTB, o Planejamento vem DEPOIS de o OTB orçar a coleção (o produto se encaixa numa coleção/subcoleção já planejada). Daqui o produto segue para o Desenvolvimento (o mesmo card, acompanhado no quadro), para a Explosão/Produção (ao Enviar à Explosão) e, por fim, para o Lançamento. Esta tela (o “Sheet”) edita TUDO — é o único editor do card; o Desenvolvimento só o acompanha e o abre."),
      p("As seções que aparecem no card dependem da ORIGEM do produto (Interno, que você fabrica; Revenda; ou Importado) e dos módulos que a sua loja usa."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [p("O quadro mostra os produtos da coleção; cada um é um card. Criar é um diálogo rápido; desenvolver é no Sheet do card.")],
    campos: [
      { campo: "criar", rotulo: "Como criar produtos", ajuda: [
        { tipo: "passos", itens: [
          "Clique em “Novo Modelo”. O diálogo cria vários cards de uma vez.",
          "Defina os campos compartilhados (Coleção, Subcoleção, Mês/Ano, Linha, Lançamento) e, em “Categorias”, uma ou mais linhas de Categoria + Qtd — cada linha cria aquela quantidade de cards.",
          "Confirme em “Criar N card(s)”. Os cards nascem no início do quadro (o Nome de cada um você preenche depois, ao abrir o card).",
        ] },
      ] },
      { campo: "desenvolver", rotulo: "Como desenvolver (preencher o card)", ajuda: [
        { tipo: "passos", itens: [
          "Clique no card para abrir o Sheet (a ficha completa). Para copiar o nome ou a REF, selecione o texto com o mouse (arraste sobre ele, ou dê duplo clique numa palavra): o card só abre com um clique simples, depois de uma pequena pausa.",
          "Preencha as seções de cima para baixo: Informações Gerais (que inclui a Coleção), equipe/datas, Preço, Ficha de materiais (tecidos, aviamentos, insumos e grade) e Mão de obra.",
          "Clique em “Salvar”. A REF e os SKUs aparecem conforme o produto avança; o custo é recalculado pelo sistema a partir do que você preencheu.",
        ] },
      ] },
      { campo: "explosao", rotulo: "Como enviar à Explosão (ao corte)", ajuda: [
        { tipo: "passos", itens: [
          "Primeiro, com o produto em desenvolvimento, use “Enviar Ordem de Criação” (a barra de baixo lista “Para enviar, falta:” se houver pendência) — ou, se a loja ativou “Nascer direto no Desenvolvimento” para o tipo do produto (PP, PA ou PI) em Configurações da Loja, o card já nasce automaticamente na 1ª coluna do kanban.",
          "Com a ficha completa, clique em “Enviar à Explosão”. Se faltar requisito, a barra mostra “Para enviar, falta:” com os itens clicáveis — complete e confirme.",
          "Enviado, os campos vindos do Desenvolvimento ficam travados (o botão “Editar” os destrava) e o produto segue para o PCP/corte.",
        ] },
      ] },
      { campo: "lancar", rotulo: "Como lançar o produto", ajuda: [
        { tipo: "passos", itens: [
          "Na seção Lançamento, preencha manualmente a Data de Lançamento Real.",
          "Garanta os requisitos: mão de obra aprovada e — nas lojas com Produção — a Expedição liberada (o recebimento confirmado; o aviso do botão a chama de “CQ liberado”). O botão mostra “Para lançar, falta:” quando algo pendência.",
          "Clique no botão-foguete “Lançar”. O produto vai para a coluna final e passa a aparecer em Lançamentos.",
        ] },
      ] },
      { campo: "menu", rotulo: "Outras ações (menu ⋯)", ajuda: [
        p("No menu “⋯” do card: Duplicar (cria uma cópia ou nova versão), Importar dados (copia a ficha de outro produto como rascunho), Ficha Técnica (abre a impressão), Histórico (mostra o que mudou no produto e quem mexeu) e Cancelar Ordem (devolve o produto ao planejamento). Excluir fica no rodapé."),
      ] },
      { campo: "filtros", rotulo: "Como buscar e filtrar a lista", ajuda: [
        p("A lupa busca pelo nome ou pela REF. O botão “Filtros” reúne os recortes da lista: eles se somam, e marcar mais de uma opção no mesmo filtro mostra os produtos de qualquer uma delas. A sua escolha fica lembrada para a próxima vez."),
        { tipo: "lista", itens: [
          "Status: Em planejamento, Em desenvolvimento, Aprovado, Lacrado ou Reprovado. Produto sem status conta como “Em planejamento”. O produto fechado (lacrado) aparece só em “Lacrado”, ou em “Reprovado” se estiver reprovado. Se o seu filtro lembrado estava em “Aprovado”, os produtos fechados deixam de aparecer nele: marque também “Lacrado”.",
          "Lacrado: Sim ou Não.",
          "Molde: a lista traz os moldes já digitados nos produtos; o produto sem molde não aparece quando você escolhe um molde.",
          "Etapa do kanban é outro filtro: é a coluna do quadro em que o produto está, não o Status.",
        ] },
        p("Os demais filtros (Lançamento, Estilista, Coleção, Categoria, Origem…) funcionam do mesmo jeito."),
      ] },
    ],
  },
  {
    id: "info",
    titulo: "Informações Gerais do Produto",
    intro: [p("A identidade do produto: quem desenhou, como ele entra na loja, nome, classificação, onde ele se encaixa no calendário comercial (Coleção, Subcoleção, Linha, Lançamento, Mês e Ano) e os dados que vão para a página do e-commerce.")],
    campos: [
      { campo: "status", rotulo: "Status", ajuda: [
        p("A situação do produto no Planejamento, escolhida por você na lista: Em planejamento, Em desenvolvimento, Aprovado ou Reprovado. O produto novo nasce Em planejamento (ou já Em desenvolvimento, na 1ª coluna do kanban, quando a loja liga “Nascer direto no Desenvolvimento” para PP, PA ou PI em Configurações da Loja; card que nasce Reprovado nunca entra no kanban). Este campo não é a coluna do quadro: a etapa do quadro aparece no selo do card (e no filtro “Etapa do kanban”) e muda conforme o produto avança."),
        p("“Em desenvolvimento” e “Aprovado” liberam o “Enviar Ordem de Criação”; Em planejamento e Reprovado não liberam (a barra de baixo, em “Para enviar, falta:”, pede para definir o Status como Em desenvolvimento ou Aprovado). Ao enviar a Ordem, o produto passa a Em desenvolvimento; se já estava Aprovado, continua Aprovado. Só quem edita o Planejamento muda o Status."),
        p("Há ainda uma quinta situação, “Lacrado”. Ela não está na lista: aparece sozinha quando o produto é fechado pelo botão do campo Lacrado, logo abaixo, e some quando ele é reaberto."),
      ] },
      { campo: "lacrado", rotulo: "Lacrado", quando: "botão Fechar / Reabrir", ajuda: [
        p("Lacrado é o sinal para o PCP começar: a partir daí a grade planejada do produto é definitiva. Ao lado do Status há o botão “Fechar”. Com o produto fechado, o botão vira “Reabrir” e, embaixo dele, aparece “Fechado por Fulano, dd/mm hh:mm” (produto fechado antes de o botão existir mostra só “Fechado”)."),
        p("Fechar e Reabrir perguntam antes de agir e gravam na hora, sem esperar o Salvar. O produto nasce aberto (Lacrado: Não). A cópia feita por Duplicar (inclusive como nova versão) e a feita por Replicar, no Plan. Tecido, também nascem abertas."),
        p("Quem pode: o super admin e quem tem a permissão “Fechar/reabrir lacrado” (na janela de permissões, em Estilo & Engenharia › Planejamento de Produto). É a mesma para fechar e para reabrir. O administrador da loja também precisa recebê-la. Ela é dada a cada pessoa ou a um papel, pelo super admin ou por quem já a tem. Quem não tem vê o botão em cinza, com o motivo escrito embaixo."),
        p("O botão também fica em cinza quando:"),
        { tipo: "lista", itens: [
          "há alteração que você ainda não salvou no card: salve antes, porque Fechar e Reabrir valem para o que está salvo;",
          "o produto está reprovado: produto reprovado não pode ser fechado (reabrir um lacrado que foi reprovado funciona);",
          "o produto ainda não tem grade: preencha a grade antes de fechar;",
          "você só pode ler o Planejamento, sem poder editar.",
        ] },
        p("O Status passa a mostrar “Lacrado” (a caixa do Status vira só leitura). Reabrir devolve o Status que o produto tinha antes. Ele fica guardado por baixo (Em planejamento, Em desenvolvimento ou Aprovado) e é ele que vale para liberar o “Enviar Ordem de Criação”. Se o produto foi fechado ainda em planejamento, reabra o lacrado para definir o Status antes de enviar."),
        p("O “Definir em massa” também muda esse Status guardado. A tela segue mostrando “Lacrado”, e o Status novo só aparece quando o produto é reaberto."),
        p("Reprovado vence: se um produto lacrado for reprovado, ele aparece como Reprovado. O lacre continua e a grade segue travada até reabrir. Lacrado e custo fechado são independentes: reabrir um não reabre o outro."),
        p("O que o botão faz: ele trava a grade. Com o produto lacrado, a grade planejada e a grade Programada (em “Grade por fase”) não mudam mais: as cores que têm grade, os tamanhos, as quantidades, o total e a proporção (inclusive o “Cálculo automático pela proporção”). O sistema trava a grade planejada e a Programada em todas as telas onde elas aparecem e recusa a mudança mesmo que alguém tente por outro caminho. Onde ela aparece, a grade fica em cinza, com o aviso “Grade travada: produto lacrado por Fulano. Para mudar a grade, reabra o lacrado.” Isso vale neste card, no Plan. Tecido, no Produto Acabado, no Produto Importado e na visão “Lista” do Planejamento (a grade do produto de revenda)."),
        p("No Tecido 1, as cores que têm grade também travam: não dá para trocar nem tirar a cor, nem trocar o tecido principal ou tirar um tecido substituto se isso apagar uma cor com grade. Cor nova, sem peças, ainda pode entrar. Também não dá para tirar uma cor sem peças que vem antes de uma cor com peças: a grade lacrada mudaria de posição. Em “Importar dados”, a Grade e o Artigo e as Variantes do tecido aparecem como “travado: produto lacrado” e não são copiados."),
        p("Fica livre: a grade real (o que vem depois do lacre, como a Expedição, o recebimento da OC, o corte e o Direcionamento) e o resto do produto: consumo do tecido, % loss, aviamentos, insumos, preços e os demais campos. Salvar o card com a mesma grade funciona normalmente."),
        p("No produto comprado (Produto Acabado e Importado), o lacrado trava também o pedido: dentro da Ordem de Compra, a grade pedida e a quantidade total desse produto não mudam mais, ele não sai da OC e a OC não pode ser excluída. Para mudar o pedido, reabra o lacrado, mude e feche de novo. Receber o produto, lançar as quantidades recebidas e com defeito, a nota e os valores continuam livres. Um produto já lacrado ainda pode entrar num pedido novo, desde que o pedido saia igual à grade lacrada; se sair diferente, o sistema avisa e pede para reabrir e acertar. O lacrado é do card: produto que ainda não tem card no Planejamento não pode ser fechado e segue livre."),
        p("Produto comprado numa OC: o pedido da OC não muda enquanto o card está lacrado. Se você reabrir o custo com o card ainda lacrado, a tela avisa “O card está lacrado: a grade da OC só chega ao produto quando o Lacrado for reaberto.”; ao reabrir o lacrado, a grade da OC passa ao produto e ao card, se o custo não estiver fechado. Como a grade do produto e a do card andam juntas, a trava do lacre vale para as duas pontas: mudar a grade pela tela do produto também é recusado."),
        p("Produto fechado não pode ser excluído: o botão Excluir fica em cinza, com o motivo, no card e na lista do Planejamento; o Excluir em lote deixa os produtos fechados de fora e avisa quantos ficaram; e o “Limpar slot” de um card no Plan. Tecido também fica bloqueado. No produto comprado (Produto Acabado e Importado) vale o mesmo na tela do próprio produto, mesmo sem Ordem de Compra: o “Excluir produto” do menu “Mais ações” fica em cinza, com o motivo. Se o lacre chegar depois de a tela abrir, o sistema não apaga nada e avisa quem fechou. Reabra o lacrado antes."),
        p("Se outra pessoa fechar o produto enquanto você edita, só o que o lacrado trava volta ao valor salvo (a grade e, no Tecido 1, as cores e a OC do tecido), e a tela avisa quem fechou; o resto do que você digitou continua na tela."),
        p("O Status “Lacrado” aparece nos filtros de Status, no Exportar dados e no Relatório (eixo “Etapa (Planejamento)”). A lista do Planejamento e o quadro do Desenvolvimento têm ainda o filtro “Lacrado” (Sim ou Não), que também sai como coluna no Exportar dados. Fechar e Reabrir ficam no Histórico do produto e na Auditoria, com quem fez e a hora."),
        p("Na lista do Planejamento e no quadro do Desenvolvimento, a borda em volta do card lacrado fica toda verde (lacrado vem depois de aprovado): faixa grossa à esquerda e fina nos outros lados; na lista do Planejamento ela substitui a faixa colorida do Status, e o selo do card passa a dizer “Lacrado”. Ao parar o mouse sobre o card da lista, a dica mostra “Lacrado” e “Fechado por Fulano, dd/mm hh:mm”."),
      ] },
      { campo: "estilista", rotulo: "Estilista", quando: "opcional", ajuda: [p("Quem desenhou o produto. Pode ficar em branco (“— Nenhum —”).")] },
      { campo: "origem", rotulo: "Origem", ajuda: [
        p("Define como o produto entra na loja: Interno (você fabrica), Revenda (compra pronto para revender) ou Importado. Começa em Interno."),
        p("Algumas origens podem aparecer travadas — por exemplo, Importado só existe se a loja tem o módulo, e trocar de origem depois que o produto já tem dados pode ser bloqueado. O “i” ao lado do campo explica o motivo quando isso acontece."),
        p("Com o recebimento confirmado na Expedição, a origem não troca mais, em nenhuma direção e em qualquer origem (interno, revenda ou importado): o campo mostra o aviso em âmbar “O recebimento deste produto já foi confirmado na Expedição. Para mudar, desmarque antes a confirmação na Expedição.” com o atalho “Abrir na Expedição” (abre em outra aba). Depois de desmarcar a confirmação, a origem volta a trocar."),
      ] },
      { campo: "nome", rotulo: "Nome do Modelo", quando: "obrigatório", ajuda: [p("O nome do produto. É a base de vários automáticos: a REF, o Título para a página e os SKUs partem dele. O mesmo produto também pode ser aberto a partir do Desenvolvimento.")] },
      { campo: "versao", rotulo: "Versão", quando: "obrigatório", ajuda: [p("O número da versão do produto (começa em 1). Da versão 2 em diante, o card ganha um selo “↻ v2” — é uma releitura do mesmo produto, que herda alguns automáticos da versão anterior (como o Título e o Preço anterior).")] },
      { campo: "ncm", rotulo: "NCM do Produto", quando: "opcional", ajuda: [p("O código fiscal (NCM) do produto, se você usa: exatamente 8 números, sem ponto, letra ou outro caractere (ex.: 61091000) — o campo não deixa digitar o resto, e com menos de 8 números não salva. Não há tabela nem sugestão. Em branco, fica sem NCM.")] },
      { campo: "taxonomia", rotulo: "Grupo · Categoria · Subcategoria 1 · Subcategoria 2", ajuda: [
        p("A classificação do produto, em até quatro níveis encadeados: o Grupo abre as Categorias, a Categoria abre as Subcategorias."),
        p("Trocar o Grupo limpa a Categoria e as subcategorias; trocar a Categoria reseta as subcategorias. As opções mostradas são sempre as do nível acima. Nem toda categoria usa a Subcategoria 2."),
      ] },
      { campo: "colecao", rotulo: "Coleção · Subcoleção · Linha · Lançamento · Mês de Planejamento · Ano", ajuda: [
        p("Onde o produto se encaixa no calendário comercial; ficam logo depois das Subcategorias e antes do Título para a página. Com o OTB ligado, Coleção e Subcoleção você escolhe de uma lista (as coleções planejadas); sem OTB, digita. Ao escolher uma coleção do OTB, o Mês e o Ano vêm preenchidos pelos dela, se ainda estavam em branco."),
        p("O Lançamento é sempre uma lista da loja, cadastrada em Cadastro › Atributos › Lançamentos: o produto guarda o número do lançamento e a tela mostra o nome configurado — renomear lá muda aqui sem mexer no produto. As datas de lançamento (planejada e real) não ficam aqui — elas estão na seção Lançamento."),
      ] },
      { campo: "titulo_pagina", rotulo: "Título para a página", quando: "automático se vazio", ajuda: [
        p("É o título que o produto terá na página do e-commerce. Deixando em branco, o sistema preenche sozinho: na versão 1, o Nome do Modelo em Iniciais Maiúsculas + “ | ” + o nome da loja; da versão 2 em diante, herda o título da versão anterior enquanto ninguém editar."),
        p("Se você digitar um título diferente, ele fica fixo (manual). Para voltar ao automático, apague o campo ou clique no botão “↺” ao lado."),
      ] },
      { campo: "keywords", rotulo: "Keywords (SEO)", quando: "padrão da loja se vazio", ajuda: [
        p("As palavras-chave do produto para busca (SEO). Por padrão, o produto usa as Keywords da Config da Loja: o campo mostra esse padrão, com o selo “padrão da loja”. Se você mudar o padrão na Config, todos os produtos que não têm keywords próprias passam a usar o novo."),
        p("Para ter keywords só deste produto, digite no campo. Para voltar ao padrão da loja, apague o campo ou clique no botão “↺” ao lado. Se o produto já está Integrável ou Integrado com Keywords marcado, o campo fica travado."),
      ] },
      { campo: "descricao_produto", rotulo: "Descrição do produto", quando: "opcional", ajuda: [p("Um texto livre com a descrição do produto. É um campo do Planejamento — não aparece na Ficha Técnica.")] },
      { campo: "medidas", rotulo: "Peso (kg) · Comprimento · Largura · Altura (cm)", quando: "opcional", ajuda: [p("As medidas físicas do produto, úteis para frete e logística no e-commerce. Em branco, a medida fica vazia (não conta como zero). O peso aceita 3 casas decimais; as medidas, 2.")] },
      { campo: "medidas_cq_pcp", rotulo: "Medidas do CQ do PCP", quando: "só leitura", ajuda: [p("No fim desta seção, abaixo do Peso, Comprimento, Largura e Altura, aparece a tabela de medidas da peça que o CQ do PCP registrou (uma linha por medida, uma coluna por tamanho, “—” onde não há medida), assim que existe pelo menos uma medida salva. A marca ao lado do título diz “Pendente” enquanto as medidas ainda podem mudar e passa a “Confirmado por (nome) em (data)” quando alguém confirma. É só para ler — para corrigir, use PCP › CQ — e some para quem não tem acesso ao CQ do PCP. Este bloco só aparece na ficha aberta pela página do Planejamento; ele não aparece na ficha aberta pelo quadro do Desenvolvimento. Quem salvou, confirmou ou reabriu as medidas aparece no Histórico do produto, na Seção “CQ do PCP”.")] },
    ],
  },
  {
    id: "desenvolvimento",
    titulo: "Desenvolvimento (equipe e cronograma)",
    intro: [p("A equipe e as datas do produto. São os campos que antes ficavam na tela de Desenvolvimento e hoje são editados aqui mesmo. Quem fez a modelagem não fica aqui: tem a seção “Modelista”, logo abaixo.")],
    campos: [
      { campo: "piloteiros", rotulo: "Equipe (piloteiro ou outro tipo)", ajuda: [
        p("A lista de quem trabalhou no produto. Cada linha tem o tipo (piloteiro ou outro tipo da loja), o colaborador daquele tipo e — só no piloteiro — a data do piloto. Use “Adicionar” para incluir uma linha; pode haver quantas precisar, inclusive mais de um piloteiro. Os nomes “Piloteiro 1”, “Piloteiro 2”… vêm da ordem da lista."),
        p("O tipo Modelista não aparece nesta lista: a modelagem é da seção “Modelista”."),
      ] },
      { campo: "datas_dev", rotulo: "Datas (Desenho Técnico · Piloto I/II/III · Aprovação)", quando: "opcional", ajuda: [p("As datas do cronograma de desenvolvimento. Nem todo produto passa por 2ª ou 3ª pilotagem — preencha só as que se aplicam.")] },
    ],
  },
  {
    id: "modelista",
    titulo: "Modelista",
    intro: [p("Quem fez a modelagem do produto e o molde usado. É uma seção própria, logo depois do Desenvolvimento. As pessoas guardadas aqui são da mesma lista da Equipe: a Equipe mostra as linhas dos outros tipos e esta seção mostra só as do tipo modelista.")],
    campos: [
      { campo: "modelistas", rotulo: "Modelista(s)", ajuda: [
        p("Para incluir uma modelista, use “Adicionar modelista” e escolha o colaborador (a lista traz as pessoas cadastradas com o tipo modelista). “Remover” tira só aquela linha. Pode haver 2 ou mais modelistas no mesmo produto; elas aparecem como “Modelista 1”, “Modelista 2”… pela ordem da lista."),
        p("A seção tem a mesma trava da Equipe: depois de Enviar à Explosão — ou para quem só pode ver o Desenvolvimento — ela fica travada, e o botão “Editar” a destrava junto com a Equipe."),
        p("Em produto de revenda, a seção segue o que a loja escolheu para a Equipe no Fluxo de Revenda (Config da Loja): se a Equipe está escondida, a Modelista também."),
      ] },
      { campo: "molde", rotulo: "Molde", quando: "opcional", ajuda: [
        p("O molde usado no produto, digitado como texto livre — por exemplo, o código do molde (B-2). Em branco, o produto fica sem molde; espaços no começo e no fim são ignorados. Tem a mesma trava da Modelista."),
        p("Duplicar copia o molde para a cópia. Replicar (no Plan. Tecido) não leva o molde: o produto novo nasce vazio, sem molde. Dá para filtrar a lista do Planejamento e o quadro do Desenvolvimento pelo Molde, e ele sai como coluna no Exportar dados."),
      ] },
    ],
  },
  {
    id: "codigos",
    titulo: "Códigos (REF e SKU)",
    intro: [p("Os códigos do produto: a REF (referência) e os SKUs por cor e tamanho, usados no e-commerce e no estoque.")],
    campos: [
      { campo: "ref", rotulo: "REF", ajuda: [p("A referência do produto. É gerada automaticamente pelo sistema e só aparece a partir da etapa que a loja configura (em Config da Loja). Antes dessa etapa, o campo ainda não é mostrado nem editável.")] },
      { campo: "tamanho_tipo", rotulo: "Tamanho em (Letra ou Número)", quando: "obrigatório", ajuda: [p("Define se os tamanhos do produto são por letra (P, M, G) ou por número (38, 40, 42). Nasce em Letra; troque para Número se o produto usa numeração. É o mesmo valor do Plan. Tecido, Produto Acabado e Importado — mudar aqui reflete lá. Em Acessórios, não aparece (a grade é única).")] },
      { campo: "skus", rotulo: "Tabela de SKUs · botão Regerar", ajuda: [
        p("A lista de SKUs, um por cor × tamanho, montada pelo Formato de SKU que a loja configurou. O botão “Regerar” não grava na hora: mostra uma prévia; os SKUs só são gravados quando você Salva o card."),
        p("Se faltar a sigla de uma cor, de um tamanho ou o código do fornecedor (quando o Formato do SKU inclui Fornecedor — Tecido 1 no produto interno, ou o fornecedor do Produto Acabado/Importado), a linha correspondente fica bloqueada até o cadastro ser preenchido."),
      ] },
      { campo: "regerar_ref", rotulo: "Regerar REF", quando: "só produto interno", ajuda: [p("Recalcula a REF pelo Formato atual da loja (reaproveitando o número). É uma prévia no rascunho — a REF nova só é gravada quando você Salva. REF digitada à mão pede confirmação antes de ser trocada.")] },
    ],
  },
  {
    id: "bom",
    titulo: "Ficha de materiais (Tecidos, Aviamentos, Insumos e Grade)",
    intro: [p("O que o produto consome: tecidos (e forros/entretelas), aviamentos, insumos e a grade de quantidades por cor e tamanho. É a partir daqui que o custo e a necessidade de compra são calculados.")],
    campos: [
      { campo: "travado_expedicao", rotulo: "Recebimento confirmado na Expedição", quando: "produto interno", ajuda: [
        p("Depois que o recebimento é confirmado na Expedição, o material do produto (tecidos, aviamentos, insumos e CAD) e a grade planejada ficam travados, também no modo “Editar”, e a origem não troca (em revenda e importado, a origem também fica travada). A tela mostra o aviso em âmbar com o atalho “Abrir na Expedição” (abre em outra aba). Para mudar, desmarque a confirmação na Expedição; depois de mudar, confirme de novo."),
        p("O resto do card segue livre e o Salvar leva só isso: datas, preço, fotos, textos, mão de obra e custos (depois de clicar em Editar). O Salvar nunca regrava o material de um produto com o recebimento confirmado, então salvar sem mexer em material funciona normalmente. O mesmo vale para a ficha aberta pelo Desenvolvimento."),
      ] },
      { campo: "tecidos", rotulo: "Tecidos / Forros / Entretelas", ajuda: [p("Os tecidos do produto. Ao escolher um tecido, o card mostra o preço por metro e o estoque (físico e disponível) — disponível negativo (reservado maior que o físico) aparece em vermelho. O Tecido 1 é o principal: é dele que saem as cores do produto."),
        p("A perda (campo “% Loss”) é a sobra de tecido que se perde no corte. Ela entra no custo do produto E na necessidade e na compra de tecido do Plan. Tecido, que usa consumo × (1 + perda): com perda de 5 %, o consumo vale 1,05 vez. Mudou a perda aqui? A compra de tecido muda junto."),
      ] },
      { campo: "aviamentos", rotulo: "Aviamentos", ajuda: [
        p("Os aviamentos do produto (zíperes, botões, linhas…), com o consumo de cada um."),
        p("A perda (campo “% Loss”) é a sobra que se perde. Ela entra no custo do produto e na “Qtd necessária” da Explosão: consumo por peça × peças × (1 + perda). A “Quantidade Planejada” das fichas impressas e a reserva do Estoque de Aviamento também contam a perda."),
      ] },
      { campo: "insumos", rotulo: "Insumos", ajuda: [
        p("Insumos como etiquetas e embalagens. Um insumo pode ser vinculado a um tamanho específico. Nesse caso, ele conta só nas peças daquele tamanho."),
        p("A perda (campo “% Loss”) entra no custo do produto e na “Qtd necessária” da Explosão: consumo por peça × peças × (1 + perda). No insumo vinculado a um tamanho, as peças são só as daquele tamanho. A “Quantidade Planejada” das fichas impressas também conta a perda."),
      ] },
      { campo: "loss_padrao", rotulo: "% Loss padrão da loja", quando: "definido em Config da Loja, pelo administrador", ajuda: [
        p("Na Config da Loja, o administrador da loja define o “% Loss padrão” no card que tem esse nome, logo acima de “Insumos padrão”. O card só aparece nas lojas com a Criação ligada. O padrão vale para a linha nova de tecido, de aviamento e de insumo: a linha já nasce com esse “% Loss”, e você pode mudar em cada linha."),
        p("Só linhas novas. O que já existe não muda. Vazio ou 0: a linha nova nasce com 0."),
        p("A linha nasce com o padrão nestes casos:"),
        { tipo: "lista", itens: [
          "Todo aviamento ou insumo acrescentado à ficha do produto.",
          "O primeiro tecido escolhido num bloco que estava vazio.",
          "Os tecidos e os insumos que já vêm num produto novo.",
          "Os insumos padrão dos cards criados em “Criar vários cards”.",
          "Tecido ou forro acrescentado no Plan. Tecido (“+ tecido” e “+ forro”).",
          "Os insumos padrão que entram num card criado pelo Plan. Tecido ou num produto vindo de importação de planilha.",
        ] },
        p("No Plan. Tecido, quando a vaga já tinha material, “Aplicar tecido” e “Aplicar forro” mantêm o % Loss que ela tinha. O padrão só entra quando a vaga não tinha material."),
        p("Copiar não é criar. Duplicar, Importar dados (menu ⋯) e Replicar (Plan. Tecido) levam o % Loss que a linha tinha na origem. No Importar dados, o % Loss do tecido vem junto com o consumo."),
        p("O “% Loss CAD” (a perda do tecido no CAD) não recebe o padrão. A peça teste também não recebe o padrão, e a perda não entra na quantidade de aviamento e de insumo dela. O tecido da peça teste usa o “% Loss” do produto."),
      ] },
      { campo: "grade", rotulo: "Grade", ajuda: [
        p("As quantidades por cor × tamanho. Cada cor tem o total que você digita (a “Grade Total”) e as peças de cada tamanho. A soma dos totais de todas as cores é a quantidade de peças do produto e alimenta o custo e a necessidade de tecido."),
        p("Com o “Cálculo automático pela proporção” ligado, ao digitar a Grade Total de uma cor o sistema calcula cada tamanho pela proporção, e a sobra não é repartida: ele usa a proporção na menor forma (2-4-6-6 vale como 1-2-3-3) e reparte o total em lotes inteiros dela — 1-2-3-3 é um lote de 9 peças (1 + 2 + 3 + 3). Exemplo: 74 peças na proporção 1-2-3-3 são 8 lotes e ficam 8/16/24/24 (72 peças); sobram 2 peças, que aparecem no aviso vermelho “Sobram 2 peças pela proporção nesse total”, e o total digitado (74) continua gravado — é ele que conta no pedido de tecido, na reserva e no custo. A sobra é sempre menor que um lote: 80 peças também são 8 lotes (8/16/24/24) e sobram 8."),
        p("Se o total é menor que um lote (5 peças em 1-2-3-3, que soma 9), nenhum tamanho recebe peça e as 5 sobram. Sem proporção, o total é dividido por igual entre os tamanhos e não sobra nada. Mudar a proporção refaz os tamanhos pela proporção nova e mantém o total que você digitou."),
        p("Total e tamanhos têm de bater, com uma única exceção: a sobra pela proporção que você confirma (veja “Sobra pela proporção”). A mesma conta vale no Plan. Tecido. Já o Produto Acabado, o Produto Importado, a OC de Produto Acabado, a distribuição por loja e a divisão por % do Direcionamento não deixam sobra: nesses lugares as peças que sobram da divisão vão, uma a uma, para os tamanhos (ou as lojas) de maior fração e a soma sempre fecha com o total."),
      ] },
      { campo: "grade_sobra", rotulo: "Sobra pela proporção: aviso e confirmação", ajuda: [
        p("Quando o total que você digitou não se divide exato pela proporção, a sobra não é repartida entre os tamanhos: ela fica de fora e aparece em vermelho, por cor — por exemplo, “Sobram 2 peças pela proporção nesse total” (74 peças em 1-2-3-3 = 8/16/24/24). O total digitado fica gravado e é ele que conta no pedido de tecido, na reserva e no custo."),
        p("Para gravar uma sobra, o Salvar abre antes o diálogo “Confirmar a sobra pela proporção?”, com todas as cores que estão com sobra. Para cada uma ele mostra a foto do produto (a do modelo; se não houver, o croqui, depois o desenho técnico e depois a referência), o nome do modelo, o SKU (por enquanto, a REF do produto), a proporção, o total — que você pode editar ali mesmo, e a grade é refeita na hora — e a grade com a mensagem da sobra. A cor que deixa de ter sobra ao editar o total sai da lista. “Confirmar” grava tudo; “Cancelar” (ou Esc, ou clicar fora do diálogo) não grava nada e você volta para a edição."),
        p("O diálogo aparece nos dois caminhos de Salvar — o do Sheet do Planejamento e o do Plan. Tecido — e antes de “Criar card(s)”, no Plan. Tecido. No Salvar, ele abre só para as cores em vermelho — a cor em âmbar que o sistema já tinha repartido antes e que você não mexeu não pergunta nada; no “Criar card(s)” do Plan. Tecido a cor em âmbar também entra, porque o card novo é calculado pela regra nova."),
        p("Depois de confirmada, a cor mostra em cinza “Confirmado por NOME em dd/mm/aaaa · sobram 2”. A confirmação vale só para aquele total e aquela proporção: se o total ou a proporção mudarem (ou se os tamanhos forem digitados à mão), o “Confirmado por” some e o aviso vermelho volta — o próximo Salvar pede a confirmação de novo. Duplicar um produto com sobra confirmada grava a confirmação em nome de quem duplicou; Replicar, no Plan. Tecido, leva a confirmação original (quem e quando)."),
        p("Cada confirmação fica na Auditoria com o rótulo “Confirmou sobra” ao abrir o detalhe (quem, quando, a cor, o total e a sobra), na entidade “Grade” (produto que já tem card) ou “Plan. Tecido” (vaga ainda sem card). Para achá-las, filtre pela área “Planejamento e Desenvolvimento” e pela ação “Editou”, além da pessoa, do período ou da busca."),
      ] },
      { campo: "grade_avisos", rotulo: "As mensagens da cor: do “não fecha” ao “fora da proporção”", ajuda: [
        p("Cada cor mostra no máximo um aviso, o primeiro que valer nesta ordem:"),
        { tipo: "lista", itens: [
          "“não fecha” (vermelho): o total da cor é diferente da soma dos tamanhos e não é a sobra pela proporção — por exemplo, tamanhos digitados à mão que não somam o total, ou — com o cálculo automático desligado — a proporção que mudou depois de uma confirmação (com ele ligado, mudar a proporção refaz os tamanhos e a sobra volta a aparecer em vermelho). O Salvar recusa e diz a cor e os dois números (“A grade de Azul não fecha: total 91, tamanhos somam 90”): ajuste a Grade Total ou os tamanhos.",
          "“Sobram 2 peças pela proporção nesse total” (vermelho): a sobra pela proporção ainda não confirmada; o Salvar pede a confirmação.",
          "“Confirmado por NOME em dd/mm/aaaa · sobram 2” (cinza): a sobra já confirmada, com quem confirmou e quando.",
          "“NOME, esta cor está com total que não se encaixa na proporção, sobrando 2 peças.” (âmbar): o total fecha com a soma dos tamanhos, mas não se encaixa na proporção — é o caso das cores que o sistema já tinha repartido antes da regra da sobra (por exemplo, 74 = 8/16/25/25). NOME é quem colocou esse total; quando o nome não é conhecido, o aviso começa em “Esta cor está com total…”. Pode salvar e nada é perguntado: essas cores não mudam sozinhas, só são refeitas quando alguém muda o total ou a proporção — e aí vale a regra nova (a sobra aparece em vermelho e espera a confirmação).",
          "“fora da proporção” (âmbar): o total se encaixa na proporção, mas os tamanhos foram digitados à mão e não são os da proporção (por exemplo, 12/18/30/30 na proporção 1-2-3-3, total 90). É só um aviso: pode salvar, e o total é a soma. Se o Plan. Tecido mudar o pç dessa cor, os tamanhos dela serão refeitos pela proporção.",
        ] },
        p("Em cor distribuída por loja nunca há sobra (a soma das lojas fecha com o total): o aviso “fora da proporção” só aparece quando alguma célula da distribuição foi corrigida à mão."),
      ] },
      { campo: "grade_espera", rotulo: "Salvar e a distribuição por loja ainda carregando", ajuda: [
        p("O Sheet precisa conhecer a distribuição por loja para calcular a grade certa (a cor distribuída por loja nunca fica com sobra). Enquanto ela carrega, a seção da grade e o botão Salvar esperam, com o aviso “Carregando a distribuição por loja… A grade e o Salvar esperam.”. Se a leitura falhar, aparece “Não foi possível carregar os dados. O Salvar fica travado até carregar.” com o botão “Tentar de novo”: o Salvar só volta depois de uma leitura bem-sucedida. Se ela já tinha carregado e uma releitura falha depois, o sistema mantém o último dado bom e nada trava."),
      ] },
      { campo: "grade_cor_nova", rotulo: "Cor nova e cor sem grade", ajuda: [
        p("Uma cor que ainda não tem linha de grade abre vazia (0 / 0): o sistema não copia a grade de outra cor para ela. Já a cor que você acrescenta agora, nesta tela, acompanha a grade da 1ª cor (o total e os tamanhos dela) até você editar a linha dela ou salvar; ao digitar na linha dessa cor, ou depois do Salvar, ela passa a ser só sua e para de acompanhar."),
      ] },
      { campo: "grade_quem_le", rotulo: "Onde vale o total digitado e onde valem os tamanhos", ajuda: [
        p("Numa cor com sobra confirmada (por exemplo, total 74 e tamanhos 8/16/24/24 = 72 peças), cada parte do sistema lê o número que combina com o que ela faz:"),
        { tipo: "lista", itens: [
          "O total digitado (74) vale para o que é da cor inteira: a necessidade e a reserva de tecido, o Resumo e o pedido (OC) do Plan. Tecido, o custo previsto, a conta de “grade preenchida” dos requisitos do kanban, o planejado dos dashboards, do OTB e do poder de venda e o total da cor na linha expandida da Lista tipo Excel.",
          "Os tamanhos (72) valem para tudo o que é por tamanho: a Explosão e o CAD (a quantidade necessária de aviamento e de insumo sai de consumo × a soma dos tamanhos × (1 + perda)), a Ficha Técnica e a Ficha de Corte (o total da cor e o “Geral” mostram 72), a referência “Grade planejada no CAD” da Expedição, os SKUs (um por tamanho com peça), o corte e o Direcionamento, o insumo vinculado a um tamanho, as colunas por tamanho do Exportar dados e as sublinhas da Integração.",
          "A reserva de aviamento usa o total digitado (74) até o produto ser enviado para o PCP, e conta a perda. Depois do envio a reserva some e o estoque baixa pela quantidade informada na Explosão, cuja “Qtd necessária” sai dos tamanhos (72).",
        ] },
        p("Por isso, depois de confirmar uma sobra, o que se compra de tecido (74) é um pouco mais do que o que se corta (72): a diferença é a sobra, que fica visível no aviso da cor e na Auditoria."),
      ] },
      { campo: "grade_por_fase", rotulo: "Grade por fase (Programada · CAD · PCP · CQ)", ajuda: [
        p("A Programada é a meta oficial, congelada quando a Ordem de Criação foi enviada — mudar a grade planejada depois não altera a Programada. Quando o produto está fechado (Lacrado), a Programada também fica travada até reabrir o lacrado. As outras colunas mostram a grade em cada etapa: CAD (planejada no corte), PCP (cortada) e CQ (real, recebida menos defeito). A fase que diferir da Programada fica em destaque."),
        p("A Programada das cores que continuam no card nunca some: salvar a grade pelo Planejamento, pelo Plan. Tecido, pelo CAD ou pelo produto de revenda não a apaga (a cor que sai do card leva a Programada dela). Se o produto só ganha a primeira grade com peças depois de a Ordem de Criação ter sido enviada, a Programada é guardada nesse momento."),
        p("O CAD, as fichas de corte e de produção e a referência da Expedição usam a soma dos tamanhos: numa cor com sobra confirmada (total 74, tamanhos 8/16/24/24), elas mostram 72."),
      ] },
      { campo: "grade_comprado", rotulo: "Grade do produto comprado (Produto Acabado e Importado)", quando: "card de revenda ou importado", ajuda: [
        p("No card de um produto comprado (Produto Acabado e Importado), a grade é a mesma da tela do produto: mudou de um lado, o outro acompanha ao Salvar. Quem manda nela, por ordem: a grade real (recebimento ou Controle de Qualidade), depois a OC encomendada e só então o card e o produto, em mão dupla."),
        { tipo: "lista", itens: [
          "Com OC encomendada, a grade do card fica só para leitura, com o aviso “Ajuste pela OC nº X.”. Produto recebido: a planejada não muda mais e o card mostra “Planejada × Real”.",
          "Cor fora da proporção do produto: o Salvar é recusado com “Verifique a proporção.” (no Sheet, na visão “Lista” e no Exportar dados). No card, a coluna “Total” de cada cor é um campo: digitar o total ali refaz a linha da cor pela proporção. Uma cor fora da proporção fica marcada com “A linha desta cor não segue a proporção do produto.”, a linha certa para o mesmo total e o botão “Usar sugestão”. Produto sem proporção: “Defina a proporção no produto antes de preencher a grade.”",
          "O Salvar em lote da Lista mostra o resultado de cada produto e nomeia a linha que falhou como “REF – Nome”.",
          "Trocar a Origem do card (Interno ↔ comprado) é recusado quando o produto já tem OC ou grade recebida. Trocar a Origem e a grade no mesmo Salvar pede dois passos: primeiro salve a Origem, depois a grade.",
          "Um card tem no máximo um produto ligado (Acabado ou Importado). Desligar o produto do card, ou trocá-lo de card, também é recusado quando ele já tem OC ou grade recebida.",
          "Quando o Salvar do card cria o produto sozinho e o produto não nasce, a tela avisa: “O card foi salvo, mas o produto não foi criado.” O produto é criado já ligado ao card, numa operação só: se o sistema não puder ligá-lo (por exemplo, o card já tem outro produto ou a Origem do card não combina com o tipo do produto), nada é criado e a tela mostra o motivo da recusa. Não sobra produto solto sem card. Se o card tiver sido excluído por outra pessoa, a tela avisa e pede para recarregar.",
          "Se a OC chegar enquanto você edita a grade, a sua edição da grade é desfeita e a tela avisa.",
          "A meta Programada nunca é mexida por essa troca, a não ser quando a cor é zerada: a Programada dessa cor some junto. Cor nova só se cria no produto ou na OC.",
        ] },
      ] },
    ],
  },
  {
    id: "cad",
    titulo: "CAD (corte)",
    intro: [p("Os dados de corte do produto. A maioria é preenchida depois de Enviar à Explosão, na tela do PCP.")],
    campos: [
      { campo: "cad", rotulo: "Tamanho da folha · Qtd Folhas · Metragem Planejada", ajuda: [p("Os dados do encaixe/corte. São preenchidos após o produto ser enviado à Explosão — até lá, ficam zerados.")] },
    ],
  },
  {
    id: "custos",
    titulo: "Preço e Custos",
    intro: [p("Os preços e custos do produto. O custo é calculado pelo sistema a partir da ficha de materiais e da mão de obra; o preço de venda é definido por você (ou sugerido pelo markup da Linha).")],
    campos: [
      { campo: "preco_anterior", rotulo: "Preço anterior", quando: "automático se vazio", ajuda: [
        p("O preço do produto antes desta versão — usado no e-commerce para mostrar “de / por”. Deixando em branco, o sistema usa o preço de venda da versão anterior. Se a versão anterior ainda não tem preço, o campo fica vazio (“aguardando preço da vN”)."),
        p("Qualquer valor digitado fixa o campo; o botão “↺” volta ao automático."),
      ] },
      { campo: "preco_venda", rotulo: "Preço de venda", ajuda: [p("O preço de venda (varejo) do produto. Nasce vazio, com o valor sugerido pelo markup como dica. É um requisito para lançar. Editar o preço de venda é uma permissão à parte — nem todo usuário a tem.")] },
      { campo: "custos", rotulo: "Custos (estimado e real)", ajuda: [p("O custo do produto, calculado pelo sistema: materiais + mão de obra. O custo de tecido vem sempre da soma dos tecidos da ficha (previsto) ou do corte (real). Enquanto o produto não é cortado, vale o estimado/previsto; depois, o real. Ver custos e preços é uma permissão — quem não a tem vê “—” no lugar dos valores.")] },
    ],
  },
  {
    id: "preco_venda",
    titulo: "Editar preço de venda",
    intro: [p("É a permissão específica para mexer no preço de venda (varejo) do produto, separada do resto do Preço. Quem tem só a visão de custos vê os valores, mas não edita o preço de venda sem esta permissão.")],
  },
  {
    id: "mao_obra",
    titulo: "Mão de obra",
    intro: [p("Os serviços de confecção do produto e seus valores. A mão de obra entra no custo e precisa estar aprovada para o produto ser lançado.")],
    campos: [
      { campo: "mo_linhas", rotulo: "Serviços (tipo · fornecedor · valor · aprovação)", ajuda: [
        p("Cada linha é um serviço: o tipo, o fornecedor, o valor e a decisão (aprovada, reprovada ou pendente). Aprovar ou reprovar é feito por linha e pode ser uma permissão à parte."),
        p("Trocar o valor, o serviço ou o fornecedor de uma linha já decidida faz ela voltar a “pendente” — a tela avisa em âmbar antes de salvar."),
      ] },
      { campo: "mo_liberado_auto", rotulo: "Custo liberado automaticamente", quando: "às vezes", ajuda: [p("Quando a versão não ficou mais cara que a anterior, o custo é liberado sem precisar aprovar a mão de obra — o produto pode ser lançado mesmo assim. O “i” na seção explica quando isso acontece.")] },
    ],
  },
  {
    id: "peca_teste",
    titulo: "Peça Teste",
    intro: [
      p("Quando aparece: a seção Peça Teste só existe no card quando o produto tem um serviço cujo tipo está marcado com “Exige peça teste” (em Cadastro › Serviço). Sem nenhum serviço desse tipo na mão de obra, a trilha de peça teste não aparece. Ligar “Exige peça teste” num tipo de serviço faz esse tipo ganhar uma trilha de peça teste em todo card cuja mão de obra o inclua."),
      p("O acompanhamento das peças-teste do produto, por serviço: cada tentativa registra o fornecedor, as datas e a aprovação. Ver e lançar peças-teste é uma permissão à parte — o Leitor vê a seção, o Editor lança tentativas, datas e aprovação."),
      p("A peça teste só movimenta o estoque (tecidos, aviamentos e insumos). Não entra no custo do produto, não gera conta a pagar e não tem valor — é só controle."),
    ],
    campos: [
      { campo: "pt_fornecedor", rotulo: "Fornecedor da tentativa", ajuda: [p("O fornecedor de cada tentativa de peça teste. Depois que a peça é aprovada, o fornecedor fica travado. Se o tipo de serviço não tem fornecedor vinculado, a tela avisa — vincule em Cadastro › Serviço.")] },
    ],
  },
  {
    id: "fases-kanban",
    titulo: "Fases do kanban (o que falta para avançar)",
    intro: [
      p("As fases que a sua loja usa e o que cada uma exige — configurado em Config da Loja. Para cada fase, a lista abaixo mostra os requisitos de entrada que a loja escolheu; uma fase sem requisito é movida à mão."),
      p("Cada coluna também pode ter uma lista de “pode ir para” (para onde o card pode ir depois dela), que só orienta o corvo e não trava o quadro."),
    ],
    componente: "requisitos-fases",
    campos: [PODE_IR_PARA, REQUISITOS_COMPRADOS],
  },
  {
    id: "corvo",
    titulo: "O corvo: o que falta para o card seguir",
    intro: [
      p("O corvo é um mascote que fica no card aberto. Ele diz o que falta para o card seguir e leva você até o campo. Ele só orienta: não salva nada no card, não move o card e não trava campo nem botão."),
    ],
    campos: [
      { campo: "onde", rotulo: "Onde ele fica", ajuda: [
        p("No computador, o corvo fica na área escura que sobra à esquerda do card aberto. Ele fica ao lado do card, embaixo, perto dos botões de baixo. Assim ele não cobre nenhum campo e não sai do lugar quando você rola o card."),
        p("No celular, o card ocupa a tela toda e não há área escura. Lá o corvo fica no alto do card, abaixo da foto do produto. O balão abre embaixo dele, na largura da tela."),
        p("É um botão redondo com um número âmbar. O número diz quantos itens faltam para o passo que vem agora. Sem número, nada falta para esse passo. A exceção é quando o corvo ainda está conferindo o card ou não conseguiu conferir: aí a janela explica."),
        p("O passo que vem agora é o que destrava o card. Antes de enviar a Ordem de Criação, são os itens dela. Depois, se ainda falta algo para enviar à Explosão, são os dessa etapa. Em seguida, são os da coluna para onde você quer levar o card. A janela mostra também o que falta para Lançar."),
      ] },
      { campo: "fala", rotulo: "O que ele diz sozinho", quando: "ao abrir o card e depois do Salvar", ajuda: [
        p("Ao abrir o card, o corvo mostra um balão curto. Se falta algo, ele diz o que é. Por exemplo: “Faltam 2 para enviar à Explosão: Estilista e Categoria.” O balão some em uns 6 segundos. Se você clicar no corvo, o balão sai e a janela abre."),
        p("Se nada falta para a coluna escolhida, o balão diz “Pronto! Pode arrastar o card para Aprovado.” Com o Kanban automático ligado, diz “Pronto! O card já está indo para Aprovado.”"),
        p("Depois de cada Salvar, ele espera o card terminar de atualizar. Só então fala, e só se o número de itens que faltam mudou."),
        p("Se o card pode ir para mais de uma coluna, o balão faz a pergunta: “Este card pode seguir para 3 lugares. Toque em mim e me diga para onde vai!”"),
        p("Quando a REF passa a poder ser escrita e nada mais falta, ele avisa: “Agora é hora de escrever a REF.”"),
        p("Ele nunca fala enquanto você digita: se o cursor está num campo, o balão espera você sair. Quando você sai do campo, o balão volta com a conta de agora, não com a de antes de você digitar. Ele nunca abre a janela sozinho."),
      ] },
      { campo: "janela", rotulo: "Clicar no corvo", ajuda: [
        p("Clique no corvo (no celular, toque). A janela pergunta: “Precisa de ajuda?” Escolha “Sim” para ver a lista do que falta, ou “Agora não” para fechar."),
        p("A lista tem um bloco para cada coisa que falta: “Para enviar a Ordem de Criação”, “Para enviar à Explosão”, “Para ir para” a coluna escolhida e “Para lançar”. Cada item traz uma frase: se você pode preencher, se está travado e por quê, ou quem pode no seu lugar."),
        p("O que se resolve em outra tela (Explosão, Serviços, Expedição ou Direcionamento) traz um link, como “abrir Serviços”, que leva até a tela certa."),
        p("A lista usa a mesma conta do quadro. Se o corvo diz que falta, o quadro também exige."),
      ] },
      { campo: "item", rotulo: "Clicar num item da lista", ajuda: [
        p("Clique no nome do item. A janela fecha, o card abre a seção (se estiver fechada), rola até o campo e circula o campo com um anel âmbar por uns 3 segundos. Se o campo aceita, o cursor já fica nele."),
        p("Se o item é de uma seção que este card não tem, o corvo mostra só o nome e a frase."),
      ] },
      { campo: "destinos", rotulo: "Quando o card pode ir para mais de uma coluna", ajuda: [
        p("Muitas vezes o card pode ir para mais de uma coluna. Aí o corvo pergunta: “Para qual coluna você quer levar o card?”"),
        p("A janela mostra duas listas. Em “Seguir para” ficam as colunas que têm requisitos, com uma estrela na que falta menos. Em “Mover à mão” ficam as colunas sem requisito, como Ajuste ou Stand By. Cada coluna diz “falta 1”, “faltam 3” ou “pronto”."),
        p("A sua escolha fica guardada para este card, só para você, enquanto ele estiver na mesma coluna. Para escolher outra, use “trocar destino”."),
        p("Quem decide as colunas que o corvo oferece é a Config da Loja. O administrador pode marcar, em cada coluna, para onde o card pode ir depois dela (“pode ir para”). Sem nenhuma marcada, o corvo oferece as colunas à frente e as de mover à mão. Se o card está numa coluna sem requisito, oferece todas as outras, também as de trás (menos a primeira coluna do quadro, quando ela não tem requisito). Para limitar, o administrador marca só as colunas que valem. Veja mais em “Fases do kanban”, logo acima."),
        p("Se aparecer “Nenhuma coluna está liberada como destino a partir daqui.”, a lista da loja não deixa nenhuma coluna para este card agora. Fale com o administrador da loja."),
      ] },
      { campo: "obrigatorios", rotulo: "Quando a loja exige um campo", ajuda: [
        p("Quando a loja exige um campo a partir de uma coluna, o corvo mostra “Preencher: NCM” (ou o campo que a loja exige) na lista do que falta para o card seguir. Toque no item e ele leva até o campo. Ele só avisa: quem impede o card de avançar é a regra dos campos obrigatórios."),
        p("Na lista da coluna escolhida, os campos obrigatórios vêm primeiro e depois os requisitos da coluna. Se você não tem permissão para o campo, o corvo diz quem pode preencher. Se o campo está travado, ele diz o motivo."),
        p("Se o card não tem para onde seguir e ainda falta campo obrigatório, o corvo mostra a lista “Para sair desta etapa”. Ele mostra o campo obrigatório que falta para sair da coluna em que o card está. Preencha e salve: quando o número muda, o corvo fala de novo."),
        p("O Fornecedor é uma exceção. No produto interno, o fornecedor vem do cadastro do Tecido 1, e não de um campo do card. Por isso o item aparece como “Preencher: Fornecedor”, mas não leva até um campo: preencha o fornecedor no cadastro do tecido."),
      ] },
      { campo: "permissao", rotulo: "Quando você não tem permissão para o campo", ajuda: [
        p("Se o campo é de outra pessoa, o corvo diz quem pode preencher. Por exemplo: “Você não tem permissão para esse campo, mas Ana tem, pede para a Ana!” Com duas pessoas: “Você não tem permissão para esse campo, mas Ana ou Marina podem, pede para uma das duas!” Com três, a frase termina em “pede para uma delas!”."),
        p("Ele cita no máximo 3 nomes e repete o nome em vez de usar “ela” ou “ele”."),
        p("Se ninguém aparece, ele diz: “Você não tem permissão para esse campo. Peça a um administrador da loja.” Em campos que nem o administrador da loja libera, como o preço de venda, a frase é: “Você não tem permissão para esse campo. Só o administrador do sistema pode liberar esse acesso.”"),
        p("Enquanto o corvo ainda está descobrindo quem pode, ou se não conseguiu descobrir, ele diz só: “Você não tem permissão para esse campo.”"),
        p("Para reabrir um produto lacrado, nem o administrador da loja libera por si. Quem não tem essa permissão lê que deve pedir ao administrador do sistema ou a quem tem a permissão “Fechar/reabrir lacrado”. Nesse caso o corvo não cita nomes."),
        p("Quando o campo está travado por outro motivo, ele diz o motivo em vez de falar de permissão. Por exemplo: “travado porque o custo está fechado” ou “travado porque o card já foi enviado à Explosão”."),
        p("Se o aviso só informa e não há campo para preencher, como a grade desligada na loja, ele diz: “não há o que preencher nesta tela”."),
      ] },
      { campo: "silenciar", rotulo: "Silenciar e voltar a falar", ajuda: [
        p("Na janela do corvo, no rodapé, fica o botão “Silenciar”. Silenciado, o corvo não solta mais balão. Isso vale para todos os cards, só para você. Ele continua no mesmo lugar, apagado, com o número. A janela segue abrindo quando você clica nele."),
        p("Para ligar de novo, clique no corvo e use “Voltar a falar”. Silenciar não muda nada no produto."),
      ] },
      { campo: "nao_aparece", rotulo: "Quando o corvo não aparece", ajuda: [
        { tipo: "lista", itens: [
          "No diálogo de criar cards (“Novo Modelo”). O corvo só existe no card que já foi criado.",
          "No card lançado. Depois do Lançar, o corvo some.",
          "Nos primeiros instantes, enquanto o card ainda está carregando.",
          "Nas outras telas. Ele só existe no card do Planejamento, o mesmo que abre pelo quadro do Desenvolvimento.",
        ] },
      ] },
      { campo: "so_consulta", rotulo: "Se você só consulta o card", ajuda: [
        p("Para quem só consulta, o corvo funciona do mesmo jeito: você clica, lê a lista e pode usar Silenciar. Clicar num item rola até o campo e circula o campo, mas o campo continua bloqueado para você. A frase do item diz quem pode preencher."),
        p("Se você também não vê o Desenvolvimento, veja o item abaixo."),
      ] },
      { campo: "sem_desenvolvimento", rotulo: "Se você não vê o Desenvolvimento", ajuda: [
        p("Quem não vê o Desenvolvimento também tem o corvo. Ele mostra só o que consegue conferir: o que falta para enviar a Ordem de Criação, os requisitos da coluna e o Lançar."),
        p("Os itens que moram no Desenvolvimento, como tecidos, aviamentos, grade e CAD, aparecem como itens que você não tem permissão para preencher. Nunca aparecem como “você pode preencher”."),
        p("Ele também não confere o que falta para enviar à Explosão. A janela avisa: “Você não vê o Desenvolvimento, então não consigo conferir o que falta para enviar à Explosão.” Nesse caso o corvo nunca diz “Pronto!”."),
      ] },
      { campo: "conferindo", rotulo: "Quando o corvo ainda confere ou não consegue conferir", ajuda: [
        p("Logo depois de abrir o card, o corvo ainda está lendo os dados. Se a leitura deu erro, ele também não sabe o que falta. Nos dois casos ele fica calado: não mostra balão, não mostra número e não diz que nada falta."),
        p("Na janela, ele diz “Estou conferindo o card. Em instantes mostro o que falta.” enquanto lê. Se a leitura falhou, diz “Não consegui conferir agora. Tente de novo daqui a pouco.” O que ele já sabe continua na lista."),
        p("Isso vale também para a leitura dos campos obrigatórios da loja: sem ela, o corvo não diz “Pronto!”."),
        p("Quando a leitura termina, o corvo fala como de costume."),
      ] },
      { campo: "so_orienta", rotulo: "O corvo só orienta", ajuda: [
        p("O corvo só orienta. Ele não salva nada no card, não move o card e não trava campo nem botão. Quem salva é o botão Salvar. Quem move o card é você, arrastando ou usando “Mover para”. Quem trava são os requisitos de entrada de cada coluna."),
        p("Ele guarda só duas preferências suas: se está silenciado e a coluna que você escolheu para cada card."),
      ] },
    ],
  },
  {
    id: "campos-obrigatorios",
    titulo: "Campos obrigatórios (o que a loja exige para o card andar)",
    intro: [
      p("A loja pode exigir que certos campos do card estejam preenchidos a partir de uma coluna do quadro. Isso é diferente dos requisitos de entrada das fases (que dizem o que falta para ENTRAR numa coluna) e dos obrigatórios da Integração (outra lista, em outra tela). Cada um tem a sua configuração e eles não se misturam."),
      p("Para ligar, são quatro passos, feitos por pessoas diferentes, nesta ordem. Tudo em Config da Loja."),
      { tipo: "passos", itens: [
        "Quem administra o sistema (super admin) marca os campos. No bloco “Campos obrigatórios da loja”, marque os campos que a loja vai exigir: marcou, é obrigatório. Depois clique em “Salvar lista” (esse bloco tem o botão dele; o Salvar da página não grava essa lista).",
        "Quem cuida da Config da Loja liga o botão “Exigir campos obrigatórios a partir daqui” (um ícone de prancheta com o texto escrito; no celular aparece só o ícone) numa coluna de cada quadro: em “Status do Kanban” (cards fabricados) e em “Fluxo de Revenda” (produtos comprados). Os campos marcados passam a ser exigidos dessa coluna em diante. A coluna ligada mostra “Ligado — a partir daqui” e as colunas seguintes mostram “incluída”. Só uma coluna por quadro fica ligada: ligar outra troca a anterior. Reprovado e as colunas que não estão no fluxo não têm o botão. Depois, Salvar a página.",
        "Se quiser, escolha uma coluna própria para um campo. No card “Campos obrigatórios”, cada campo marcado vem em “Seguir o kanban (a partir de …)”, isto é, vale a partir da coluna do botão. Escolhendo outra coluna no seletor “A partir de” (ou “Comprados: a partir de”), só aquele campo passa a valer a partir dela. Não existe “Não exigir”: campo marcado é obrigatório. Depois, Salvar a página.",
        "Para frear, o super admin desmarca tudo na lista do passo 1 e clica em “Salvar lista”. A loja deixa de exigir qualquer campo, e o botão e as colunas que a loja escolheu ficam guardados para quando marcarem de novo. A tela solta no próximo carregamento da página.",
      ] },
      p("Dois campos são calculados pelo sistema e ninguém os digita: “REF / SKU” (o SKU só é gravado depois do Salvar, com o botão Regerar) e “Preço de custo” (o custo previsto só aparece depois que a lista de materiais é salva). Por isso eles NÃO impedem o Salvar do card. O que eles impedem é o card sair da coluna (mover, arrastar, avanço automático) e o envio à Explosão e ao PCP; a mensagem diz o que falta. Para liberar: salve o card, use Regerar e salve de novo (REF / SKU), ou lance o custo (Preço de custo)."),
      p("Quatro campos vêm da Integração: “REF / SKU”, “Preço de custo”, “Cor base” e “Cor apelido” (valem para produto fabricado e comprado). Ao lado do nome de cada campo que a Integração (a API que leva o produto ao sistema de gestão) também exige, a lista do super admin mostra o selo “Integração”; a Cor apelido não leva o selo, porque a Integração não confere o apelido. Os quatro são calculados pelo sistema, nunca pela tela: quem decide é o servidor, na hora de salvar, mover ou enviar."),
      { tipo: "lista", itens: [
        "REF / SKU: igual à Integração, isto é, REF, SKU de cada cor e tamanho, SKU atualizado e “Tamanho em”. Vale a partir da coluna em que a REF nasce: se a coluna escolhida vier antes dela, o card “Campos obrigatórios” avisa “Vale a partir da coluna da REF (…)”. Card com SKU desatualizado salva, mas não sai da coluna até alguém clicar Regerar e salvar.",
        "Preço de custo: confere o custo previsto (depois do corte, a Integração usa o custo real). Não impede o Salvar; impede sair da coluna sem custo previsto e o envio.",
        "Cor base e Cor apelido: vêm do cadastro do tecido (produto fabricado) ou das variantes do produto (produto comprado). A lista de faltas diz onde preencher: “(no cadastro do tecido)” ou “(nas variantes do produto)”. O corvo mostra o aviso, sem levar a um campo do card.",
        "Na ficha do card, o aviso “Para enviar, falta” e o botão Enviar continuam contando REF / SKU e Preço de custo, mesmo sem impedir o Salvar: o servidor recusa o envio por elas.",
      ] },
      p("Quem decide o quê: a lista do super admin manda. Campo que não está marcado nunca é exigido, mesmo que haja botão ligado ou coluna própria para ele. Por isso o botão aparece mesmo quando a lista está vazia, e nesse caso nada é exigido. Se duas pessoas salvam a lista ao mesmo tempo, vale a de quem salvou por último, e a lista só atualiza na tela quando você reabre a Config da Loja."),
    ],
    campos: [
      { campo: "obrig_config", rotulo: "Botão da coluna e coluna própria do campo (Config da Loja)", quando: "definido em Config da Loja, por quem cuida da loja", ajuda: [
        p("O botão “Exigir campos obrigatórios a partir daqui” (no celular, só o ícone de prancheta) fica na linha de cada coluna. A coluna com o botão ligado (“Ligado — a partir daqui”) é o ponto de partida do quadro; nela e nas seguintes (“incluída”) valem os campos marcados pelo super admin. O card só salva com o campo preenchido e não avança de coluna enquanto ele estiver vazio. Veja “O que acontece ao salvar”, logo abaixo."),
        { tipo: "lista", itens: [
          "A coluna própria de um campo vale no lugar do botão, mesmo que fique antes ou depois da coluna ligada.",
          "Se o campo está em “Seguir o kanban” e nenhum botão está ligado, o campo ainda não vale, e o card “Campos obrigatórios” avisa “Nenhuma coluna exige ainda”. Ligue o botão numa coluna ou escolha uma coluna para o campo.",
          "Se a coluna do botão foi removida ou renomeada, os campos que seguem o kanban deixam de ser exigidos e a Config avisa. Ligue o botão em outra coluna. A exigência não passa para outra coluna sozinha. O mesmo vale para a coluna própria de um campo.",
          "Reprovado não pode ser a coluna do botão nem a coluna própria de um campo.",
          "Na loja que tem Produto Importado mas não tem Produto Acabado, a lista “Fluxo de Revenda” não aparece. Nessa loja os produtos comprados não têm o botão: para exigir um campo neles, escolha a coluna própria do campo (“Comprados: a partir de”).",
          "O botão aparece mesmo que a lista do super admin esteja vazia. Nesse caso nada é exigido.",
        ] },
      ] },
      { campo: "obrig_salvar", rotulo: "O que acontece ao salvar", ajuda: [
        p("O card entra na coluna normalmente, mesmo com o campo vazio. Dali em diante o Salvar só funciona se você preencher o que falta: salvar mudando um campo que não é obrigatório é recusado enquanto houver obrigatório vazio."),
        p("Mexer só em campos obrigatórios sempre salva, mesmo que outros obrigatórios continuem vazios. Isso vale também para corrigir um campo obrigatório que já tinha valor. Não salva: esvaziar um campo obrigatório, preencher só uma das três Dimensões e mexer em qualquer campo que não seja obrigatório."),
        p("Antes de salvar, a tela mostra o aviso “Campos obrigatórios nesta etapa: …” logo acima dos botões. O botão Salvar continua no lugar, porque preencher só o obrigatório tem de poder salvar. Se o Salvar for recusado, o aviso fica com a lista do que falta e o que você digitou não se perde."),
        p("Cada pessoa salva só os campos em que mexeu: duas pessoas preenchendo campos obrigatórios diferentes ao mesmo tempo não se travam. Quem não tem permissão para editar o campo que falta também não salva outras mudanças até alguém do setor certo preencher. Não há exceção por pessoa nem por papel."),
      ] },
      { campo: "obrig_avancar", rotulo: "O card não avança de coluna com obrigatório vazio", ajuda: [
        p("O campo exigido a partir de uma coluna também impede o card de SAIR dela, e de passar por cima dela, enquanto estiver vazio. Vale ao arrastar, ao escolher em “Mover para…” e no kanban automático. Você não configura isso à parte. Em “Mover para…”, a coluna fica desligada, com “Preencha antes: …” e o nome do campo."),
        { tipo: "lista", itens: [
          "Voltar o card para uma coluna anterior e mandá-lo para Reprovado são sempre livres.",
          "Um card que já estava adiante da coluna exigida não é puxado para trás: ele só deixa de avançar, e a próxima edição cai na regra do Salvar.",
          "Com o kanban automático ligado e o campo exigido a partir de uma coluna manual (sem requisito), o card que anda sozinho para na última coluna automática antes dela e volta a andar sozinho quando o campo é preenchido. Quem quiser pode arrastá-lo até a coluna manual; dali ele só sai com o campo preenchido.",
          "Um card preso à mão na coluna exigida não é solto enquanto faltar o campo, e a tela diz qual campo falta.",
          "Quando um arraste é bloqueado, a tela confere de novo com o card como ele está agora. Se essa leitura falhar, quem decide é o servidor. O quadro do Desenvolvimento se atualiza ao vivo.",
          "Ao restaurar o kanban automático (desligar a chave), cada card volta até a coluna que tinha, mas nunca além da coluna em que um obrigatório vazio o segura. A prévia mostra “fica em <coluna> — falta: <campos>”.",
        ] },
      ] },
      { campo: "obrig_recusas", rotulo: "O que também pode ser recusado (e os avisos)", ajuda: [
        p("Alguns gestos fazem o card ganhar posição no quadro e por isso são conferidos: tirar o card de Reprovado, ligar de novo a Ordem de Criação e trocar a origem (interno ↔ comprado). Se o card está além da coluna exigida com o campo vazio, o gesto é recusado e a mensagem diz qual campo falta. Dentro da coluna exigida, ou antes dela, nada é recusado."),
        p("A conferência é do que o Salvar deixa pronto no fim. Sair do Reprovado e preencher o campo no mesmo Salvar passa. Sair do Reprovado e esvaziar uma seção exigida no mesmo Salvar é recusado."),
        p("Atenção ao card Lançado: voltá-lo ao kanban (desfazer o lançamento pela Expedição, pelo Corte ou em Lançar) NÃO é recusado, mesmo que o card esteja além da coluna exigida com o campo vazio. Ele volta como está e, dali em diante, só salva e só anda para a frente depois de você preencher o campo. Enquanto o card está Lançado, mudar a coluna dele além da coluna exigida com o campo vazio é recusado, como em qualquer card."),
        p("Aviso: voltar o card para uma coluna anterior, mandá-lo para Reprovado ou cancelar a Ordem de Criação tira a exigência enquanto o card estiver lá. Dá para editar e avançar de novo até a coluna exigida. A Auditoria mostra quem moveu e quem editou."),
        p("Aviso: um card parado pelo campo obrigatório só ganha a REF automática, e só fica integrável, quando chegar à coluna."),
      ] },
      { campo: "obrig_onde", rotulo: "Onde vale e onde não vale", ajuda: [
        p("Vale nas telas que editam os dados do produto: o Sheet do Planejamento e do Desenvolvimento, o Produto Acabado, o Produto Importado, a mão de obra dos cartões do produto, o Editar em massa e a Lista tipo Excel."),
        { tipo: "lista", itens: [
          "Editar em massa e Definir em massa: tudo ou nada, até 300 cards por vez. Se algum card ficaria travado, nada é gravado e a prévia mostra quais cards e quais campos bloqueiam.",
          "Lista tipo Excel: só salva com tudo preenchido, inclusive a grade do produto comprado editada ali. Nela não vale a exceção de salvar só o obrigatório.",
          "Importar dados em um item que já existe: a conferência é por linha. A planilha tem de trazer todos os obrigatórios que faltam; a linha recusada aparece no relatório e as outras gravam. Criar um item novo não trava.",
          "Salvar da Integração: vale também para apagar NCM, título ou descrição que sejam obrigatórios. Com vários produtos de uma vez, um produto bloqueado segura todos.",
        ] },
        p("NÃO trava: o Salvar da Explosão sem enviar, o PCP, a Expedição, Lançar e desfazer o lançamento, o preço de venda na lista do Planejamento, o Exportar dados, o OTB e o Produto relacionado (conjunto)."),
      ] },
      { campo: "obrig_envio", rotulo: "Envio à Explosão e ao PCP", ajuda: [
        p("Com o interruptor de envio ligado no card “Campos obrigatórios” (ele vem ligado), “Enviar à Explosão” e, na Explosão, “Enviar para PCP” e “Reenviar para PCP” exigem os obrigatórios que o card já alcançou, e a tela mostra a lista do que falta. O botão Salvar da Explosão NÃO confere, nem quando refaz a baixa de um produto que já foi enviado: só os botões de enviar conferem. Um card em Reprovado não vai ao PCP."),
        p("Com o interruptor desligado, o envio deixa de conferir os obrigatórios. Mesmo assim ele continua impedido quando a coluna exigida vem antes da coluna do envio, porque nesse caso o card ainda não chegou lá."),
      ] },
      { campo: "obrig_produtos", rotulo: "Produto Acabado, Produto Importado e card comprado", ajuda: [
        p("O Salvar de cada produto confere o card como ele está agora. O aviso mostra o produto e os campos que faltam, acima dos botões, e os outros produtos do lote seguem salvando. Na mão de obra dos cartões, o aviso diz “preencha no card do produto”."),
        p("No Produto Acabado, o preço e o produto salvam numa gravação só: se algo falta, aparece “Nada foi salvo” e nada fica gravado. Um canal de preço fechado, com preço alterado, recusa o Salvar inteiro. Se você esvaziar um preço exigido, a tela não barra: quem decide é o servidor."),
        p("No card comprado (Produto Acabado ou Importado vindo do Sheet), o Salvar grava o preço e o card juntos. Se o card ainda não tem cadastro do produto, o Salvar salva o card, cria o cadastro do produto (precisa da categoria preenchida) e grava o preço logo em seguida, tudo no mesmo Salvar (em passos seguidos, não numa gravação só). Se o Preço é obrigatório nessa etapa e o card ainda não tem cadastro, com a Categoria escolhida o Salvar cria o cadastro primeiro e grava o preço no mesmo Salvar (Produto Importado). No Produto Acabado os campos de preço só aparecem depois que o cadastro existe: o primeiro Salvar cria o cadastro, o card continua aberto e você digita o Preço e salva de novo. Sem a Categoria, o aviso pede para escolhê-la; se a Categoria escolhida não tem Grupo, pede para ligá-la a um Grupo no cadastro de Categorias. No Produto Importado, com o preço digitado e sem Categoria, o Salvar para antes de gravar (“Nada foi salvo”) e diz o mesmo."),
        p("Coleção, Subcoleção e Lançamento (e, no Importado, a Categoria e as Subcategorias) se preenchem pelo Sheet do card. Mexer neles pela tela do produto, com obrigatório vazio, não salva."),
      ] },
      { campo: "obrig_corvo_isentas", rotulo: "O corvo e os campos que nunca são julgados", ajuda: [
        p("O corvo mostra “Preencher: <campo>” para cada obrigatório que falta, e leva você até o campo. Veja a seção “O corvo”."),
        p("Só aparecem para escolher os campos do produto. Não entram: ações com botão (fechar, lacrar, enviar a Ordem, lançar), aprovações de outra pessoa, a REF e os SKUs gerados pelo sistema. Outros campos são digitados mas nunca julgados: REF digitada à mão, markup, custo simulado, status do Planejamento, modelo base, motivo do cancelamento, Lacrado e proporções."),
      ] },
      { campo: "obrig_recusou", rotulo: "O que fazer quando o Salvar recusar", ajuda: [
        { tipo: "lista", itens: [
          "Leia o aviso: ele diz o produto e o campo que falta. Preencha esse campo (ou só os obrigatórios) e salve de novo.",
          "Campo exigido travado pela Integração: destrave na Integração (quem administra o sistema desfaz a integração).",
          "Mão de obra com custo fechado: reabra o custo.",
          "Grade de um card Lacrado: reabra o Lacrado.",
          "Fornecedor do produto interno: preencha no cadastro do Tecido.",
          "Subcategoria 2 em categoria que não usa: veja o aviso da própria Config da Loja.",
          "Se a regra atrapalha a loja inteira, quem administra o sistema pode tirar campos da lista dela: no banco a exigência some na hora; nas telas que já estavam abertas, só depois de recarregar a página.",
        ] },
      ] },
    ],
  },
  {
    id: "anexos",
    titulo: "Anexos e Shooting",
    intro: [p("Os arquivos do produto: croqui, desenho técnico, foto do modelo e ficha de medida. Alguns podem ser requisitos de fase, conforme a loja configurar. Aqui também ficam a foto por cor (vitrine do Armário) e o shooting por cor: marcar a foto feita e a data de shooting de cada cor.")],
    campos: [
      { campo: "foto_do_produto", rotulo: "Qual foto aparece para o produto", ajuda: [
        p("O sistema mostra uma só foto para representar o produto. Ele escolhe nesta ordem: a foto do modelo; se não houver, o croqui; depois o desenho técnico; por fim a foto de referência. A foto de referência é o último recurso."),
        p("A mesma ordem vale nas telas e nas impressões internas: nos cards do Planejamento e do Desenvolvimento, no topo do card, no Plan. Tecido, no Direcionamento, na Expedição, nos Serviços, na Explosão, na Oficina, na Ficha Técnica, nos Lançamentos e no Produto relacionado."),
        p("A Ficha Técnica impressa tem uma diferença: se o produto tem fotos do modelo, ela imprime todas. Sem elas, imprime só uma, pela ordem acima."),
        p("Em Foto por cor, a cor que não tem foto própria mostra a capa do produto, escolhida pela mesma ordem."),
        p("Croqui ou desenho técnico em PDF: a tela mostra a imagem gerada a partir do PDF. Se essa imagem ainda não existe, aparece o ícone de sem foto. O sistema não passa para a próxima foto. Em PDF enviado agora, a imagem é gerada na hora do envio. Se um PDF antigo aparecer sem foto, envie o arquivo de novo ou peça ao administrador do sistema para gerar as imagens que faltam."),
        p("Só a foto do modelo sai para fora: a API da Integração e o Gerar JSON entregam só a foto do modelo, que é a foto da loja virtual. O croqui, o desenho técnico e a referência ficam só dentro do sistema."),
        p("O Markup avançado não usa a foto de referência. Ele mostra a foto do modelo, o croqui ou o desenho técnico, nessa ordem."),
        p("Há dois lugares pequenos que ainda seguem a ordem antiga (modelo, desenho técnico e croqui, sem a referência): a lista do diálogo “OC vinculada”, no Plan. Tecido, e a foto de reserva das cores no painel “Variantes disponíveis”, do Armário."),
      ] },
    ],
  },
  {
    id: "lancamento",
    titulo: "Lançamento",
    intro: [p("A etapa final: definir a data e lançar o produto.")],
    campos: [
      { campo: "data_lancamento", rotulo: "Data de Lançamento (planejada)", ajuda: [
        p("A data prevista para o lançamento do produto. Fica separada da data real e nunca é alterada pelo botão Lançar."),
        p("Nas lojas com coleções cadastradas, ela acompanha o destino do produto: ao trocar a Coleção, a Subcoleção ou o Lançamento no Sheet, a data passa sozinha a ser a data desse lançamento na coleção e na subcoleção escolhidas, e a tela avisa. A nova data só é gravada quando você salva. Em Definir em massa, ao trocar a Coleção, a Subcoleção ou o Lançamento, a data de cada produto escolhido acompanha o destino dele do mesmo jeito (quem já está nesse destino, ou ainda não tem lançamento, não muda); para escolher outra data, marque “Aplicar data de lançamento (planejada)”. É a mesma regra da aprovação de uma troca no Mural."),
        p("Se a coleção não tem data cadastrada para aquele lançamento na subcoleção do produto (por exemplo, ao trocar só a Coleção e a subcoleção que o produto já tinha não existir na coleção nova), a data fica como estava e a tela avisa. Você pode digitar outra data depois da troca. Quem não pode editar essa data (sem a permissão do Planejamento) não a vê mudar sozinha."),
      ] },
      { campo: "data_lancamento_real", rotulo: "Data de Lançamento Real", ajuda: [p("A data real em que o produto é lançado. Nasce vazia e é sempre digitada manualmente (também disponível em Definir em massa e na Tabela/Grade). É ela quem o botão Lançar exige.")] },
      { campo: "lancar", rotulo: "Lançar / Cancelar Lançamento", ajuda: [p("O botão-foguete lança o produto. Para lançar, é preciso ter a Data de Lançamento Real preenchida, a mão de obra aprovada e — nas lojas que usam Produção — a Expedição liberada (o aviso do botão a chama de “CQ liberado”). Lançar grava a Data de Lançamento Real sem alterar a planejada; cancelar o lançamento mantém as datas intactas. Se faltar algo, o botão mostra “Para lançar, falta:” com a lista. Lançado, o produto vai para a coluna final e aparece em Lançamentos.")] },
    ],
  },
  {
    id: "acoes",
    titulo: "Ações do card (rodapé e menu ⋯)",
    intro: [p("As ações que não são campos, na barra de baixo e no menu “⋯”.")],
    campos: [
      { campo: "enviar_explosao", rotulo: "Enviar à Explosão", ajuda: [
        p("Envia o produto para o corte/estoque. A partir daí, os campos vindos do Desenvolvimento ficam travados (o botão “Editar” os destrava de novo). Se faltar algum requisito, o “i” ao lado mostra o que falta."),
        p("Mudar a ficha com “Editar” depois do envio não apaga o que já foi informado na Explosão nas linhas que continuam na ficha. As linhas novas chegam vazias e precisam ser informadas lá."),
        p("Há uma exceção. Se o mesmo aviamento ou insumo, na mesma cor, está em mais de uma linha e a quantidade de linhas dele muda, elas voltam vazias para conferir de novo, e o número antigo fica na Auditoria. Se o produto já foi cortado, o total vai para a primeira linha."),
        p("Veja “Mudou o produto depois de ele chegar à Explosão”, no Manual da Explosão."),
      ] },
      { campo: "menu_mais", rotulo: "Menu ⋯ (Duplicar · Importar dados · Ficha Técnica · Histórico · Cancelar Ordem)", ajuda: [p("Duplicar cria uma cópia (ou nova versão) do produto; Importar dados copia a ficha de outro produto como rascunho; Ficha Técnica abre a impressão; Histórico abre a linha do tempo do produto (veja “Histórico do card”, logo abaixo); Cancelar Ordem devolve o produto ao planejamento. Num produto lacrado, “Importar dados” não copia a Grade nem o Artigo e as Variantes do tecido: os dois aparecem como “travado: produto lacrado”. Os outros itens (aviamentos, insumos, consumo, custos…) copiam normalmente.")] },
      { campo: "historico", rotulo: "Histórico do card (menu ⋯)", ajuda: [
        p("No menu “⋯”, “Histórico” abre a linha do tempo do produto, do mais recente para o mais antigo: cada movimento do card entre as etapas do quadro (“Moveu → coluna”) e cada edição (criou, editou, excluiu…), com quem fez e quando. Numa edição, dá para abrir os detalhes e ver o antes e o depois de cada campo."),
        p("Nos movimentos entre etapas, o histórico mostra quem moveu o card (antes aparecia só “Manual”). Quando foi o próprio sistema que moveu o card, e não uma pessoa arrastando ou escolhendo a coluna, a linha mostra “Automático — disparado por <pessoa>”: a pessoa cuja ação provocou o movimento. Movimentos antigos, de quando o sistema ainda não guardava quem moveu, seguem mostrando só a origem (“Manual”, “Sistema (automático)”…). O nome da coluna é o que a loja usa no quadro; se o card passou por uma coluna que depois saiu do quadro, o histórico mostra o nome que ficou gravado."),
        p("O botão “Filtros” afunila a lista (os filtros se somam) e um contador mostra “X de Y eventos”:"),
        { tipo: "lista", itens: [
          "Pessoa: uma ou mais pessoas. A mesma pessoa reúne os movimentos que ela fez à mão e os automáticos que ela disparou.",
          "Tipo: Todos, Movimentos de etapa ou Edições.",
          "Seção: a parte do card a que o evento se refere (o nome em destaque em cada linha).",
          "De e Até: o período, por dia (os dois dias entram), no fuso da loja.",
        ] },
        p("Ao lado do botão fica o interruptor “Ocultar recálculos automáticos (custo)”, sempre à vista. Ele vem desligado — nada some sem você pedir — e, ligado, esconde só os eventos em que mudaram apenas os 7 custos que o sistema recalcula sozinho (o custo previsto da peça, os totais de tecido, forro, entretela e aviamentos e os dois da mão de obra). Uma edição digitada por uma pessoa, como o custo simulado da Tabela de Preço, nunca some; um recálculo que veio junto de qualquer outra alteração também não."),
        p("Nada é apagado: o filtro só decide o que aparece na tela. Os filtros não ficam guardados — ao fechar o Histórico, voltam todos ao padrão (sem filtro e com os recálculos à mostra)."),
      ] },
      { campo: "trava_integracao", rotulo: "Trava da Integração", quando: "quando integrado", ajuda: [p("Quando o produto é marcado na Integração, os campos marcados ficam travados para não divergir do que já foi enviado ao e-commerce. BOM, CAD, grade de produção, custos e PCP continuam editáveis. Para destravar, o super admin desfaz a integração.")] },
      { campo: "excluir", rotulo: "Excluir", ajuda: [p("Apaga o produto. Fica travado se o produto é integrável ou integrado — nesse caso é preciso desfazer a integração antes (ação do super admin). Produto lacrado (fechado) também não pode ser excluído: o botão fica em cinza, com o motivo, no card e na lista; o “Excluir em lote” deixa os fechados de fora e avisa quantos ficaram; e o “Limpar slot” de um card no Plan. Tecido também fica bloqueado. No produto comprado (Produto Acabado e Importado) o “Excluir produto” do menu “Mais ações” também fica em cinza, mesmo sem Ordem de Compra: reabra o lacrado antes de excluir."),
        p("Card com produto em pedido de compra também não pode ser excluído, e isso vale para todo mundo, inclusive o super admin. O botão Excluir fica em cinza e o “i” ao lado mostra o motivo: “Este card tem produto em pedido de compra (OC nº X). Para excluir o card, tire antes o produto da OC.” Vale para o pedido encomendado e para o já recebido. Para liberar um pedido ainda encomendado, tire o produto da OC: com vários produtos na OC use “Tirar da OC”; com um produto só, use “Desvincular OC”, no bloco “OC vinculada” do card do produto. Se a tela da OC não deixar tirar o produto, o motivo aparece nela. Produto já recebido não sai da OC, nem com um produto só nem numa OC de vários produtos: na tela da OC aparece “Já recebido — não sai da OC” e, no card do produto, o botão “Desvincular OC” fica em cinza e o “i” ao lado explica “Este item da OC já foi recebido e não pode ser desligado do produto.” Numa OC de vários produtos o card do produto não tem esse botão: no lugar de “Abra a OC para tirar o produto.” ele mostra essa mesma frase do recebido. Enquanto ele estiver na OC, o card não pode ser excluído, e não há como liberar. Produto lacrado: reabra o lacrado antes."),
        p("O “Excluir em lote” deixa esses cards de fora e avisa quantos ficaram, e o “Limpar slot” de um card no Plan. Tecido também fica em cinza, com o mesmo motivo. Enquanto a tela confere os pedidos, o botão do lote fica em cinza com “Conferindo os pedidos de compra…”; se a conferência falhar, aparece “Não foi possível conferir os pedidos de compra.” com o botão “Tentar de novo”. O “Limpar slot” também espera essa conferência: fica em cinza com o mesmo motivo (no “i” ao lado) e, se a conferência falhar, o menu dele mostra o botão “Tentar de novo”. Se o pedido chegar depois de a tela abrir, o sistema não apaga nada e mostra o mesmo aviso."),
      ] },
    ],
  },
];

const PLAN_TECIDO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Planejar o tecido antes de comprar",
    intro: [
      p("O Planejamento de Tecido é onde você decide a compra de tecido de uma coleção inteira ANTES de comprar: ele compara o que os produtos precisam (a necessidade) com o que você já tem (estoque e OCs a chegar) e mostra, por cor, quanto falta comprar."),
      p("Quando aparece: é um módulo opcional — a tela só existe quando a loja tem o OTB ligado (a lista de coleções vem do OTB). Sem OTB, o Planejamento de Tecido não aparece no menu."),
      p("No fio do processo: ele fica ACIMA do Planejamento de Produto e depende do OTB (a lista de coleções é a do OTB). Depois de ver o que falta, você gera as ordens de compra de tecido daqui mesmo, e pode distribuir as peças por loja — que vira a base do Direcionamento."),
      p("Você começa escolhendo uma coleção na lista; cada card já adianta quantos modelos tem e um resumo (“a comprar X m”, “tecido coberto” ou “sem plano de tecido”). Ao abrir, o planejamento aparece organizado por tecido, com os produtos que o usam."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [p("Primeiro escolha a coleção; dentro dela você lê a conta de tecido (necessidade × estoque × OC), decide o que comprar e, se usar, distribui as peças por loja.")],
    campos: [
      { campo: "abrir", rotulo: "Como abrir uma coleção", ajuda: [
        { tipo: "passos", itens: [
          "Na lista, use a busca (pelo nome da coleção ou de uma subcoleção) e os filtros (Mês, Ano, Status, Tipo) para achar a coleção.",
          "Confira o resumo do card (“a comprar X m”, “tecido coberto” ou “sem plano de tecido”).",
          "Clique para abrir — o planejamento da coleção aparece organizado por tecido.",
        ] },
      ] },
      { campo: "comprar", rotulo: "Como ver o que falta e fazer o pedido", ajuda: [
        { tipo: "passos", itens: [
          "Para cada tecido, leia a conta: necessidade (PLAN) menos estoque (EST) e OCs a chegar = o que falta comprar (COMPR).",
          "Use o Modo Plano para ver, por cor, EST · PLAN · SOB · COMPR lado a lado; o resumo recalcula ao vivo enquanto você edita.",
          "No canvas, selecione os cards que vai pedir (o pedido é sempre por seleção) e clique em “Fazer pedido” na barra de seleção.",
          "O assistente agrupa o que falta por fornecedor e cria uma OC por fornecedor (uma página “OC X de Y”, com datas, prazo e parcelas; “aplicar este cabeçalho a todas” copia os campos). Confirme em “Gerar N OC(s)”.",
        ] },
      ] },
      { campo: "distribuir-passos", rotulo: "Como distribuir as peças por loja", ajuda: [
        { tipo: "passos", itens: [
          "No card de um produto, abra “Distribuir por loja”.",
          "A grade reparte a quantidade por cor × loja × tamanho pela proporção; corrija à mão onde precisar (a célula vira “manual” até você clicar em “↺ voltar ao calculado”).",
          "O total por cor preenche a quantidade de peças do card; o resumo também aparece no Direcionamento. Um card lançado, na Explosão, lacrado ou com o custo fechado abre o dialog só para leitura.",
        ] },
      ] },
      { campo: "replicar-passos", rotulo: "Como replicar cards para outra coleção", ajuda: [
        { tipo: "passos", itens: [
          "No canvas, selecione um ou mais cards internos (já materializados) e clique em “Replicar” na barra de seleção.",
          "Escolha a Coleção e a Subcoleção de destino.",
          "Confirme em “Replicar (N)”. A cópia leva tecido, forro, grade, variantes, foto, consumo, medidas, NCM e “Tamanho em”, MANTÉM a mesma REF e nasce como nova versão do original; Título e Preço anterior nascem no automático. Toda cor do tecido vem para o novo card: a cor com 0 pç vem sem a linha de grade (sem peças). Uma sobra já confirmada no original vai junto, com a confirmação original (quem e quando). Uma vaga sem card que já tem dados seus (plano de tecido, nome, preço, categoria…) não é reaproveitada: a cópia vai para a próxima vaga vazia e, se não houver nenhuma, o Replicar cria uma vaga a mais — então o total de vagas do grupo pode passar do alvo do OTB. O card novo nasce aberto (não lacrado), mesmo que o original esteja lacrado.",
        ] },
      ] },
      { campo: "criar-cards", rotulo: "Como criar cards a partir das vagas", ajuda: [
        { tipo: "passos", itens: [
          "No canvas, selecione as vagas e clique em “Criar cards” na barra de seleção; o aviso de confirmação diz quantas serão puladas por já terem card.",
          "O plano é salvo antes de criar. Se uma cor que você editou está com sobra em vermelho, o Salvar para no diálogo “Confirmar a sobra pela proporção?” e ainda nada foi gravado: “Confirmar” salva e cria; “Cancelar” não grava nem cria nada. Se o plano já estava salvo (ou foi salvo sem pergunta), o diálogo ainda pode abrir antes de criar — ele também lista as cores em âmbar que o sistema já tinha repartido, porque o card novo é calculado pela regra nova: aí o plano já está salvo, “Confirmar” cria os cards e “Cancelar” não cria nenhum (o plano salvo continua salvo). Em qualquer caso a seleção continua, para você tentar de novo.",
          "Cada card nasce com as cores e o pç da vaga (a cor com 0 pç não vai) e leva junto a confirmação da sobra que você acabou de dar.",
        ] },
      ] },
      { campo: "salvar-passos", rotulo: "Como salvar (um Salvar só)", ajuda: [
        { tipo: "passos", itens: [
          "Edite à vontade: as peças por cor, a proporção, o forro e o Tecido 2, a distribuição por loja. Nada é gravado até você clicar em “Salvar”.",
          "Se alguma cor ficou com sobra pela proporção (aviso vermelho “Sobram 2 peças pela proporção nesse total”), o Salvar abre antes o diálogo “Confirmar a sobra pela proporção?”, com foto, nome, SKU (por enquanto, a REF do produto), proporção, total (que você pode editar) e grade de cada cor. Nada foi gravado ainda: “Confirmar” grava, “Cancelar” volta para a edição sem gravar nada. Trocar a proporção de um card pergunta de novo por toda cor dele que ficar com sobra.",
          "O Salvar grava o plano e os cards juntos, numa gravação só — tudo ou nada: se algum card der erro (por exemplo, uma grade que não fecha: “A grade de Azul não fecha: total 91, tamanhos somam 90”), nada é gravado e o seu rascunho continua na tela. Não existe um segundo passo para gravar nos cards.",
          "Card lançado, na Explosão ou com o custo fechado fica só leitura (a faixa “Só leitura” no card diz o motivo) e o Salvar nem o envia ao banco. Se o card travar só depois de você abrir a tela (alguém o lançou, o mandou à Explosão ou fechou o custo enquanto você editava), o banco o pula sem erro e o Salvar mostra um aviso neutro (“Só leitura, não gravado no card: …”): o plano desse card volta a ser o do card.",
          "Card lacrado não fica só leitura: só a grade dele fica travada (as peças por cor, a proporção e as cores que já têm peças). Salvar o plano com outros cards continua funcionando, desde que a grade do card lacrado não tenha mudado.",
          "Se todas as cores de um card ficarem com 0 peças, o sistema pergunta antes (“Tirar todas as cores do card?”). Nada foi salvo ainda: “Cancelar” volta para a edição e “Salvar mesmo assim” tira as cores do card.",
          "Os avisos em destaque que aparecem depois do Salvar do Plan. Tecido dizem o que o sistema refez por conta própria, com o nome do card e da cor: “Grade refeita pela proporção: VESTIDO X · AZUL (era 10/20/30/31, agora 10/20/30/30)” (vale para a cor cujos tamanhos estavam fora da proporção e também para a que o sistema já tinha repartido antes, a do aviso âmbar “não se encaixa na proporção”, como esta de 10/20/30/31) e “Distribuição por loja refeita: …”.",
        ] },
      ] },
      { campo: "grade-cor", rotulo: "Peças por cor, proporção e cor não usada", ajuda: [
        p("O Tecido 1 é o tecido de número 1 da ficha de materiais do produto: é dele que saem as cores do card, o pç (peças) e os tamanhos de cada cor."),
        p("O pç da cor é o total que você digita. Quando você muda o pç de uma cor, ou muda a proporção do card, o sistema refaz os tamanhos pela proporção na hora, pela mesma conta do Planejamento, sem repartir a sobra: 74 peças na proporção 1-2-3-3 ficam 8/16/24/24, sobram 2 peças e o pç continua 74 (a necessidade e o pedido de tecido contam as 74 peças, com a perda: 74 × consumo × (1 + perda)). Digitar de novo o mesmo pç não refaz nada."),
        p("O estado de cada cor aparece como um ícone ao lado do pç, na cor do aviso: “Sobram 2 peças pela proporção nesse total” (vermelho), “Confirmado por NOME em dd/mm/aaaa · sobram 2” (cinza) e “NOME, esta cor está com total que não se encaixa na proporção, sobrando 2 peças.” (âmbar). Esses três também aparecem por extenso, com o nome da cor, abaixo da lista de cores; o “fora da proporção” (âmbar) aparece só na dica do ícone. Quando o pç da cor e a soma dos tamanhos não batem de outro jeito (o “não fecha” do Planejamento), o Plan. Tecido avisa abaixo da lista: “AZUL: 91 pç, mas os tamanhos somam 90 — ajuste no Planejamento”. O Salvar pede a confirmação da sobra no mesmo diálogo do Planejamento (veja “Sobra pela proporção” no Manual do Planejamento de Produto)."),
        p("Se os tamanhos de uma cor foram digitados à mão no Planejamento e não seguem a proporção (aviso âmbar), pode salvar; mas, se você mudar o pç (ou a proporção) dessa cor aqui, os tamanhos são refeitos pela proporção — e o aviso depois do Salvar diz quais."),
        p("Cor com 0 peças (0 pç) é uma cor “não usada”: fica na vaga, esmaecida e editável, mas não vai para o card — digite um pç maior que 0 para trazê-la de volta. O “x” faz o mesmo e ainda a esconde da lista. Quando uma cor deixa o card, as cores seguintes são renumeradas e a grade acompanha cada cor; se a cor já tem recebimento na Expedição ou Direcionamento e tirá-la mudaria o número das outras, o Salvar recusa com “Esta cor já tem CQ/Direcionamento — tire-a pelo Planejamento”; se o card já foi enviado ao corte, recusa com “Este card já foi enviado ao corte — as cores dele não podem ser tiradas nem trocadas de lugar”."),
      ] },
      { campo: "foto_card", rotulo: "Foto do card e da vaga", ajuda: [
        p("A foto pequena do card segue a mesma ordem da foto do produto: foto do modelo, croqui, desenho técnico e referência."),
        p("A vaga que ainda não virou card mostra a foto de referência que está na própria vaga."),
      ] },
      { campo: "lacrado", rotulo: "Produto lacrado (fechado)", quando: "card com o botão Fechar acionado", ajuda: [
        p("Quando o produto é fechado no Planejamento (botão “Fechar”, campo Lacrado), só a grade dele trava aqui. O card continua aberto para o resto: consumo, % loss, “+ tecido”, “+ forro” e “+ adicionar cor” (a cor nova entra sem peças) seguem livres."),
        p("O que fica em cinza: o pç de cada cor, a proporção e o “x” que tira ou esconde uma cor com peças. As cores que já têm peças ficam como estão. O “x” de uma cor sem peças que vem antes de uma cor com peças também fica bloqueado, porque a grade lacrada mudaria de posição. Quem fechou aparece no aviso: “Grade travada: produto lacrado por Fulano. Para mudar a grade, reabra o lacrado.”"),
        p("“Distribuir por loja” abre só para leitura num produto lacrado. O “Limpar slot” de um card criado também fica em cinza (“Produto fechado: reabra o lacrado para excluir”): reabra o lacrado antes."),
        p("Salvar o plano com outros cards funciona: o card lacrado só entra no Salvar se a grade dele não mudou. Replicar um card lacrado gera um card novo aberto, sem lacre."),
        p("Se outra pessoa lacrar o produto enquanto você edita, só o que o lacrado trava volta ao valor salvo (o pç das cores e, no Tecido 1, as cores) e a tela avisa quem lacrou; o resto do que você digitou continua na tela. Se o aviso aparecer quando você clicar em Salvar, nada foi gravado ainda: confira e clique em Salvar de novo."),
      ] },
    ],
  },
  {
    id: "lista",
    titulo: "Lista de coleções",
    intro: [p("A tela de entrada: os cards das coleções planejadas (as mesmas do OTB). É um módulo que depende do OTB estar ligado — sem coleções, o atalho leva você ao OTB para criar.")],
    campos: [
      { campo: "busca_filtros", rotulo: "Buscar · Ordenar · Filtros", ajuda: [p("A busca encontra pelo nome da coleção OU de uma subcoleção dentro dela e, com 2 letras ou mais, também os produtos (veja “Produtos achados na busca”, logo abaixo). Os filtros (Mês, Ano, Status, Tipo) e a ordenação A–Z ajudam a achar a coleção certa. Tipo é Orçamento ou Poder de venda (vem do OTB); Status é Rascunho ou Confirmada.")] },
      { campo: "resumo_card", rotulo: "Resumo do card (modelos · a comprar)", ajuda: [p("Cada card mostra quantos modelos a coleção já tem e o resumo de tecido: “a comprar X m” (em vermelho) quando falta tecido, “tecido coberto” quando o estoque e as OCs cobrem, ou “sem plano de tecido” quando ainda não há necessidade calculada.")] },
      { campo: "produtos_lista", rotulo: "Produtos achados na busca (lupa)", quando: "2 letras ou mais", ajuda: [
        p("O mesmo campo de busca da lista (“Buscar coleção ou subcoleção…”) também localiza produtos, mesmo os que estão em outra coleção: com 2 letras ou mais, aparece abaixo dos cards de coleção o bloco “Produtos”, com até 30 resultados (nome · REF · coleção › subcoleção; o produto reprovado leva o selo “Reprovado”). A busca é pelo nome e pela REF, sem diferenciar acento, e aceita mais de uma palavra. Entram os produtos internos (os que consomem tecido) das coleções da loja."),
        p("Clicar num produto abre a coleção dele já na subcoleção certa, no Modo Plano, com o card destacado. Os cards de coleção, acima, continuam filtrando pelo nome da coleção ou da subcoleção, como sempre; o bloco só acrescenta os produtos. Quando nenhuma coleção tem aquele nome mas há produtos no bloco, o aviso da grade diz “Nenhuma coleção com esse nome — veja os produtos abaixo.”"),
      ] },
    ],
  },
  {
    id: "coberturas",
    titulo: "Necessidade × estoque × OCs",
    intro: [p("Dentro da coleção, cada tecido mostra o que os produtos precisam dele e o que já está coberto. É a conta que diz quanto comprar: necessidade menos o que você já tem ou já pediu.")],
    campos: [
      { campo: "necessidade", rotulo: "Necessidade (PLAN)", ajuda: [
        p("Quanto de tecido os produtos da coleção consomem, por cor. A conta usa a ficha de materiais (consumo × (1 + perda)) e a grade de cada produto. A perda é a do produto: o campo “% Loss” do card. Produto reprovado sai da necessidade."),
        p("Produto já enviado ao corte conta pelo que foi enviado ao corte, não pela grade. Vale para toda cor enviada e também para um material do corte que não está no plano, como a entretela. Se o produto foi enviado ao corte mas nenhuma cor tem metragem enviada ainda, ele segue contando pela grade, com a perda, até a primeira metragem ser enviada."),
      ] },
      { campo: "estoque", rotulo: "Estoque (EST) e a chegar", ajuda: [p("O que você já tem do tecido: o físico disponível mais o que está a chegar pelas OCs. A reserva de outras coleções que usam o mesmo tecido é descontada — por isso o EST pode ficar menor do que o físico puro.")] },
      { campo: "ocs", rotulo: "OCs vinculadas", ajuda: [p("As ordens de compra ligadas à coleção abatem a necessidade. Você pode ver a situação por OC — como a demanda se reparte entre as OCs vinculadas, na mesma ordem em que o corte as consome. Essa demanda também usa a perda e, no produto já cortado, o que foi enviado ao corte.")] },
      { campo: "comprar", rotulo: "A comprar (COMPR)", ajuda: [p("Quanto falta comprar = o que não está coberto por estoque nem por OC. O que um produto cortado já tirou do estoque é descontado: nada é pedido duas vezes. É daqui que sai o botão de fazer o pedido do que falta.")] },
    ],
  },
  {
    id: "modo-plano",
    titulo: "Modo Plano",
    intro: [p("Uma visão alternativa, por nome de tecido (uma faixa por tecido), que mostra lado a lado EST · PLAN · SOB · COMPR por cor — “quanto tenho, quanto pretendo usar, quanto sobra, quanto comprar”.")],
    campos: [
      { campo: "est_plan_sob_compr", rotulo: "EST · PLAN · SOB · COMPR", ajuda: [
        p("Por cor do tecido: EST é o estoque (disponível + a chegar − reserva de outras coleções), PLAN é a necessidade do seu rascunho, SOB é o que sobra e COMPR é o que falta comprar (nunca negativo)."),
        p("O resumo recalcula AO VIVO enquanto você edita — mexer no consumo, nas cores ou na grade muda os números na hora, sem precisar salvar. O “i” ao lado do EST abre o detalhe das 3 parcelas (físico, a chegar e reservado por outras coleções)."),
        p("O PLAN já traz a perda (consumo × (1 + perda)). Na cor de um produto já cortado, o PLAN mostra o que foi enviado ao corte. Esse produto já tirou o tecido do estoque; por isso o SOB e o COMPR só contam o que ainda falta cortar. Passe o mouse no número para ver “já cortado (baixado)”."),
      ] },
      { campo: "perda", rotulo: "% Loss (perda do tecido)", quando: "no bloco do tecido", ajuda: [
        p("O campo “% Loss”, na linha abaixo do consumo, é a sobra de tecido que se perde no corte. Ela conta na necessidade: consumo × (1 + perda). Exemplo: consumo de 1,72 m e perda de 5 % viram 1,806 m por peça."),
        p("É a mesma do card: mudou aqui e salvou, muda no Planejamento; mudou lá, muda aqui. Vale de 0 a 100 (vazio vale 0). Em vaga sem card, ela vai para o card quando ele for criado. O campo trava junto com o consumo: produto lançado, na Explosão ou com o custo fechado. Produto que já tem CAD: ao mudar a perda aqui e salvar, a “% Loss CAD” muda junto, enquanto o produto não foi para a Explosão."),
        p("O custo do tecido da vaga também conta a perda, igual ao card. Por isso o poder de venda do Resumo usa o mesmo custo do card."),
        p("“Aplicar tecido” e “Aplicar forro” mantêm o % de quem já tinha material. Só o material que entra numa vaga sem material nasce com o “% Loss padrão” da loja. Replicar leva o % da origem."),
      ] },
      { campo: "cortado", rotulo: "Selo “CORTADO · X m”", quando: "produto já cortado", ajuda: [
        p("Quando o produto já foi enviado ao corte, a cor mostra “CORTADO · X m”. A necessidade dessa cor é a metragem enviada ao corte (a que está na Explosão), não consumo × peças."),
        p("Mesmo com a cor oculta no card, a metragem enviada ao corte continua contando."),
      ] },
      { campo: "lupa", rotulo: "Localizar produto (lupa)", quando: "dentro da coleção", ajuda: [
        p("Na barra de ferramentas da coleção aberta, o botão “Localizar produto” (a lupa) busca pelo nome ou pela REF — sem diferenciar acento e com mais de uma palavra — em todas as subcoleções da coleção. Ele só serve para localizar: não filtra nem esconde nada, só leva você até o produto."),
        p("Ao escolher um resultado:"),
        { tipo: "lista", itens: [
          "a tela vai para a subcoleção do produto (se houver alterações não salvas, antes pergunta “Descartar alterações?”);",
          "o planejamento entra no Modo Plano e deixa aberta só a faixa do tecido daquele produto — as outras faixas ficam recolhidas;",
          "se algum filtro de exibição (Status, Linha ou Categoria de tecido) estivesse escondendo o card, só esse filtro é solto, e um aviso diz qual;",
          "o card ganha um anel laranja por cerca de 10 segundos e a tela rola até ele.",
        ] },
        p("O produto reprovado aparece com o selo “Reprovado” (ele continua achável). A REF mostrada é a oficial: um produto cuja REF ainda não foi revelada aparece sem REF e só se acha pelo nome. A vaga sem produto criado também se acha, só pelo nome e só dentro da coleção aberta, e leva o selo “Vaga”."),
      ] },
      { campo: "copiar", rotulo: "Copiar nome e REF do card · arrastar pela alça", quando: "no card", ajuda: [
        p("No card do produto, o nome e a REF podem ser selecionados com o mouse e copiados — por exemplo, para colar a REF numa busca ou numa planilha: arraste sobre o texto ou dê duplo clique numa palavra. O clique simples no cabeçalho do card continua abrindo e recolhendo, mas só depois de uma pequena pausa (cerca de 0,2 segundo); o duplo clique só seleciona a palavra, sem abrir nem recolher, e com texto selecionado o clique também não faz nada."),
        p("Para mover o card de categoria no canvas, arraste-o pela alça (o ícone de pontinhos, com a dica “Arraste para outra categoria”), ao lado do “⋯”, no canto do card — não é mais segurando o nome. No Modo Plano o card não se arrasta, então não tem alça."),
      ] },
      { campo: "cor_do_grupo", rotulo: "Cor “do grupo” que vira cor do card", quando: "no card", ajuda: [
        p("No Modo Plano, as cores que outros cards do mesmo tecido têm e este não aparecem esmaecidas, com o selo “do grupo”. Ao digitar as peças numa delas, ela vira cor do card — e nasce limpa: só o pç que você digitou, com os tamanhos pela proporção do card. Ela não leva os tamanhos, a distribuição nem o “atende a” do card vizinho."),
      ] },
    ],
  },
  {
    id: "pedido",
    titulo: "Fazer pedido",
    intro: [p("O pedido é sempre por SELEÇÃO: marque os cards no canvas e clique em “Fazer pedido” na barra de seleção. O assistente transforma o que falta (COMPR) em ordens de compra de tecido, uma por fornecedor. Você percorre as OCs (“OC X de Y”), preenche datas/prazo/parcelas de cada uma e pode copiar o cabeçalho para todas. A prévia é a mesma conta do resumo da coleção.")],
  },
  {
    id: "distribuir",
    titulo: "Distribuir por loja",
    intro: [p("No card de um produto, o dialog “Distribuir por loja” reparte a quantidade de peças entre as lojas, por cor e tamanho. A célula é calculada pela proporção, mas você pode corrigir à mão (vira “manual” até você voltar ao calculado). O resumo também aparece no Direcionamento.")],
    campos: [
      { campo: "distribuir", rotulo: "Distribuir por loja", quando: "só Tecido 1", ajuda: [p("Reparte por cor × loja × tamanho; o total por cor preenche a quantidade de peças do card. Um card lançado, na Explosão ou com o custo fechado abre o dialog SÓ para leitura — o card mostra “Só leitura” e o motivo.")] },
      { campo: "distribuir_refeita", rotulo: "Quando o total ou os tamanhos da cor mudam (distribuição refeita)", ajuda: [
        p("Se o total ou os tamanhos de uma cor que já está distribuída por loja mudam (por exemplo, no Planejamento), o sistema refaz a distribuição dela sozinho, mantendo a parte de cada loja: AZUL 100 pç distribuída 60/40 entre duas lojas, mudada para 120 pç, passa a 72/48; dentro de cada loja, os tamanhos seguem a proporção. Aqui a sobra não fica de fora: as peças que sobram da divisão vão, uma a uma, para as lojas de maior fração, e a soma das lojas é sempre o total da cor — numa cor distribuída por loja nunca há “Sobram X peças”."),
        p("O aviso “Distribuição por loja refeita”, com o card e a cor, aparece depois do Salvar do próprio Plan. Tecido; quando a mudança é feita pelo Planejamento, a distribuição é refeita sem aviso lá, e você a vê atualizada ao abrir “Distribuir por loja”. Uma célula que você tinha corrigido à mão nessa cor se perde."),
        p("Digitar a Base de uma loja muda só a distribuição daquela loja (as outras ficam como estão), e a Base que você digitou passa a valer para ela. Isso não é para sempre: quando o total ou os tamanhos da cor mudarem de novo, a distribuição é refeita de novo, a partir do que cada loja tiver naquela hora."),
        p("Na cor distribuída, o triângulo âmbar “fora da proporção” só aparece se alguma célula foi corrigida à mão."),
      ] },
      { campo: "atende_a", rotulo: "Forro e Tecido 2: “Atende a”", quando: "com a Distribuição por produto ligada", ajuda: [
        p("O forro e o Tecido 2 não têm tamanhos próprios: o pç de cada cor deles é a soma dos totais das cores do Tecido 1 que ela atende (o pç digitado de cada uma, com a sobra), e acompanha sozinho quando o pç de uma cor do Tecido 1 muda (aqui ou no Planejamento). Esse acompanhamento já vem gravado pelo sistema: não existe mais o aviso “recalculada pela amarração” nem um passo à parte para gravar de novo. Em “Atende a” você escolhe quais cores do Tecido 1 aquela cor atende; no automático, ela atende as cores de mesma cor base."),
        p("Quando o “Atende a” inclui cor de outra cor base, ele fica como lista escolhida à mão; enquanto as cores atendidas são todas da mesma cor base do forro, ele continua no automático — e uma cor nova do Tecido 1 dessa cor base passa a ser atendida sozinha. Se uma cor do Tecido 1 que o forro atendia passa a 0 peça (“não usada”), ela continua na conta do forro, com 0: um forro que só atendia essa cor também fica com 0."),
      ] },
    ],
  },
  {
    id: "replicar",
    titulo: "Replicar card(s)",
    intro: [p("A partir da seleção de cards no canvas, replica um ou mais produtos internos para outra coleção/subcoleção: copia tecido, forro, grade, variantes, foto, consumo, medidas, NCM e “Tamanho em”, MANTÉM a mesma REF e cria uma nova versão do original. Título e Preço anterior NÃO são copiados — a cópia nasce com os dois no automático. Toda cor do tecido vem para o novo card: a cor com 0 pç vem sem a linha de grade (sem peças). Uma sobra já confirmada no original vai junto, com a confirmação original (quem e quando). Uma vaga sem card que já tem dados seus (plano de tecido, nome, preço, categoria…) não é reaproveitada: a cópia vai para a próxima vaga vazia e, se não houver nenhuma, o Replicar cria uma vaga a mais — então o total de vagas do grupo pode passar do alvo do OTB.")],
  },
];

const PRODUTO_ACABADO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Planejar o que você compra pronto",
    intro: [
      p("O Produto Acabado (Revenda) é onde você planeja produtos que compra PRONTOS de um fornecedor para revender — você não fabrica. O planejamento é por coleção e subcoleção, num canvas de cards, igual ao Plan. Tecido."),
      p("Quando aparece: é um módulo opcional — a tela só existe quando a loja tem os módulos Produto Acabado E OTB ligados. Com qualquer um desligado, o Produto Acabado não aparece no menu."),
      p("No fio do processo: cada produto de revenda ganha um card espelho no Planejamento, então ele também aparece no quadro de produtos e segue o fluxo de cores, grade e lançamento. A compra vira uma Ordem de Compra de Produto Acabado; ao receber, o produto entra na Expedição e no Direcionamento como qualquer outro."),
      p("Campos obrigatórios: a sua loja pode exigir que certos campos do produto estejam preenchidos a partir de uma coluna do quadro. Se faltar algum, o Salvar avisa qual é e o que fazer. A explicação completa está na seção “Campos obrigatórios” do Manual do Planejamento."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [p("Você abre a coleção, escolhe a subcoleção e, no canvas, cria os produtos; depois faz o pedido e, quando quiser, transforma o produto num card do quadro.")],
    campos: [
      { campo: "criar", rotulo: "Como criar um produto de revenda", ajuda: [
        { tipo: "passos", itens: [
          "Abra a coleção e escolha a subcoleção; no canvas dela, clique em “Novo produto”.",
          "Preencha a identidade: Nome, classificação, composição e “Tamanho em”. A REF é gerada automaticamente.",
          "Adicione as variantes (cores) e a proporção da grade, e defina os preços (markup ou valor fixo, atacado e varejo). Salve.",
        ] },
      ] },
      { campo: "pedido", rotulo: "Como fazer o pedido (OC)", ajuda: [
        { tipo: "passos", itens: [
          "Garanta que cada produto tem fornecedor e valor unitário.",
          "Use “Fazer pedido” (no rodapé, para todos os produtos sem OC da subcoleção, ou “Fazer pedido dos N selecionados” na barra de seleção).",
          "O assistente agrupa os produtos por fornecedor e cria as OCs de uma vez. Um produto que já está numa OC mostra em qual (e com quantos outros a divide).",
        ] },
      ] },
      { campo: "criar-card", rotulo: "Como virar um card no Planejamento", ajuda: [
        { tipo: "passos", itens: [
          "Enquanto o produto não tem card, marque a situação dele no seletor Pendente/Reprovado.",
          "Clique em “Criar card” (ou “Criar card em Planejamento”, no card do produto) para materializar o produto no quadro.",
          "Produto reprovado é recusado: o sistema avisa e pula os reprovados do lote.",
        ] },
      ] },
      { campo: "lupa", rotulo: "Localizar um produto (lupa)", ajuda: [
        p("A lupa serve para localizar um produto — ela não filtra nem esconde nada. Há duas:"),
        { tipo: "lista", itens: [
          "Na lista de coleções: com 2 letras ou mais no campo de busca, aparece abaixo dos cards o bloco “Produtos”, com até 30 produtos da loja (nome · REF · coleção › subcoleção; o reprovado leva o selo “Reprovado”). Clicar num deles abre a coleção e leva direto ao card dele. Quando nenhuma coleção tem aquele nome mas há produtos no bloco, o aviso da grade diz “Nenhuma coleção com esse nome — veja os produtos abaixo.”",
          "Dentro da coleção aberta: o botão “Localizar produto”, na barra do canvas (ao lado de Filtros), busca em todas as subcoleções da coleção.",
        ] },
        p("A busca é pelo nome ou pela REF, sem diferenciar acento, e aceita mais de uma palavra (cada palavra digitada precisa aparecer). Ao escolher um produto, a tela vai para a subcoleção dele (se houver alteração sem salvar, antes pergunta “Descartar alterações?”), abre a seção e o card, rola até ele e o destaca com um anel por cerca de 10 segundos. Se o filtro de Status estava escondendo o card (por exemplo, um produto reprovado), só esse filtro é solto, e um aviso diz isso."),
      ] },
      { campo: "copiar", rotulo: "Copiar nome e REF do card", ajuda: [
        p("O nome e a REF do card do produto podem ser selecionados com o mouse e copiados: arraste sobre o texto ou dê duplo clique numa palavra. O clique simples no cabeçalho do card continua abrindo e recolhendo, mas só depois de uma pequena pausa (cerca de 0,2 segundo); o duplo clique só seleciona a palavra, sem abrir nem recolher, e com texto selecionado o clique também não faz nada."),
      ] },
    ],
  },
  {
    id: "identidade",
    titulo: "Identidade do produto",
    intro: [p("O nome, a classificação e os dados do produto comprado. A REF é gerada automaticamente quando o produto é criado.")],
    campos: [
      { campo: "nome", rotulo: "Nome", ajuda: [p("O nome do produto de revenda. É copiado para o card espelho no Planejamento.")] },
      { campo: "taxonomia", rotulo: "Grupo · Categoria · Subcategoria 1 · Subcategoria 2", ajuda: [p("A classificação, em até quatro níveis. No grupo Acessórios, a grade é única (“UN”, sem tamanho) e algumas regras mudam.")] },
      { campo: "categoria_tecido", rotulo: "Categoria do tecido / Material do aviamento", quando: "pelo grupo", ajuda: [p("Um campo informativo que depende do grupo: Acessórios mostra “Material do aviamento”; os demais, “Categoria do tecido”. É usado pela Integração com o e-commerce.")] },
      { campo: "ref_fornecedor", rotulo: "Ref. Fornecedor", quando: "opcional", ajuda: [p("O código do produto no catálogo do fornecedor, para você se achar na hora do pedido.")] },
      { campo: "composicao", rotulo: "Composição", quando: "opcional", ajuda: [p("A composição do produto (ex.: 100% algodão). É texto livre.")] },
      { campo: "tamanho_tipo", rotulo: "Tamanho em (Letra ou Número)", ajuda: [p("Define se os tamanhos são por letra (P, M, G) ou por número. É o mesmo valor do Planejamento — mudar aqui reflete lá. Em Acessórios, não aparece (a grade é única).")] },
      { campo: "foto", rotulo: "Foto", ajuda: [
        p("A foto do próprio produto, a que você envia no campo Foto do card, vence. Ela aparece no card e na OC."),
        p("Se o produto não tem foto própria, vale a foto do card espelho dele no Planejamento, pela mesma ordem de sempre: foto do modelo, croqui, desenho técnico e referência."),
      ] },
    ],
  },
  {
    id: "variantes-grade",
    titulo: "Variantes e grade",
    intro: [p("As cores do produto e a proporção da grade (quantas peças por cor e tamanho). É a base da quantidade e do pedido.")],
    campos: [
      { campo: "variantes", rotulo: "Variantes (cores)", ajuda: [p("As cores do produto comprado. Cada variante pode ter cor base e cor apelido.")] },
      { campo: "grade_proporcao", rotulo: "Proporção da grade · Quantidade total", ajuda: [p("A proporção por tamanho e a quantidade total. O sistema distribui a quantidade pelos tamanhos pela proporção informada: cada tamanho recebe a parte inteira da sua fatia e as peças que sobram da divisão vão, uma a uma, para os tamanhos de maior fração, então a soma dos tamanhos é sempre a quantidade total. Aqui a sobra não fica de fora, ao contrário do Planejamento de Produto (onde ela aparece em vermelho e pede confirmação).")] },
      { campo: "grade_mao_dupla", rotulo: "A grade do produto e a do card andam juntas", quando: "produto com card", ajuda: [
        p("Quando o produto tem card no Planejamento, a grade do produto (a quantidade de cada cor e o total) e a grade do card são uma só: a grade do produto e a do card andam juntas. Mudou de um lado, o outro acompanha ao Salvar, sem botão. Mudar a quantidade de uma cor aqui muda a grade no card; mudar a grade no card (no Sheet, na visão “Lista” ou no Exportar dados) muda a quantidade da cor aqui e o total do produto. As duas gravações são uma só: ou as duas valem, ou nenhuma."),
        { tipo: "lista", itens: [
          "O peso da cor não muda quando a quantidade vem do card ou da OC. Se depois você pedir “Redistribuir por peso”, as quantidades voltam a sair do peso e a mudança que veio do card se perde. É uma ação sua, e a tela mostra o resultado antes de salvar.",
          "Zerar uma cor no card (todos os tamanhos em 0, ou a linha sem peças) vale como quantidade 0: a cor continua no produto, só que sem peças, e a meta Programada dessa cor some junto. Tirar a cor de vez se faz no produto ou na OC.",
          "Cor nova não nasce pelo card: as cores se criam no produto (ou na OC). A proporção também só muda no produto ou na OC, nunca pelo card.",
          "A meta Programada das outras cores e a grade real não são mexidas por essa troca.",
          "Produto sem proporção definida: um Salvar que muda a grade é recusado com “Defina a proporção no produto antes de preencher a grade.”",
          "Um card tem no máximo um produto ligado (Acabado ou Importado). Produto sem card, ou card sem produto, só tem o próprio lado: não há o que acompanhar.",
        ] },
      ] },
      { campo: "grade_proporcao_confere", rotulo: "“Verifique a proporção”", quando: "ao salvar a grade", ajuda: [
        p("Cada cor da grade precisa seguir a proporção do produto: a quantidade da cor, repartida pela proporção, dá a linha certa de tamanhos. Se uma cor foge dessa conta, o Salvar é recusado com “Verifique a proporção.”: a tela marca a cor e mostra como a linha ficaria certa para o mesmo total, com a opção “Usar sugestão”. Uma cor que segue a proporção mas tem outra quantidade é aceita: mudam a quantidade da cor e o total do produto."),
        { tipo: "lista", itens: [
          "Vale em todo lugar que edita a grade: no Sheet do card, na visão “Lista” do Planejamento, no Exportar dados e na OC.",
          "No card, a coluna “Total” da grade do produto comprado é um campo em cada cor: digitar o total refaz a linha da cor pela proporção. Digitar um tamanho solto quase sempre sai da proporção: a tela mostra a sugestão certa antes de salvar.",
          "Em Acessórios a grade é única (UN) e sempre passa.",
        ] },
      ] },
      { campo: "grade_com_oc", rotulo: "Produto com OC: a OC manda na grade", quando: "produto numa OC encomendada", ajuda: [
        p("Enquanto o produto está numa OC encomendada, quem manda na grade é a OC. Aqui e no card, a quantidade total, a proporção, as cores, o peso e a quantidade de cada cor ficam só para leitura, com o aviso “Ajuste pela OC nº X.”. O nome, o preço, a foto e a distribuição por loja continuam editáveis."),
        { tipo: "lista", itens: [
          "Ao salvar a OC, a grade dela chega ao produto e ao card, as cores incluídas: cor acrescentada na OC vira cor do produto, cor trocada troca a cor do produto e cor tirada na OC sai do produto e do card. Produto integrável ou integrado não aceita cor acrescentada, trocada ou tirada pela OC: o Salvar da OC é recusado, com o aviso de que o produto está travado pela Integração. Produto lacrado: a tela da OC trava a grade pedida, a quantidade total, as cores e a proporção do item ainda não recebido, e o Salvar é recusado se a pedida ou o total mudarem.",
          "O peso de uma cor que já existe no produto não muda pela OC; uma cor nova nasce com o peso do item da OC. Com OC ou recebimento, o peso fica só para leitura.",
          "Numa OC com vários produtos, cada item manda só na grade do próprio produto.",
          "“Fazer pedido” e “Adicionar produto” nascem iguais ao produto: nada muda. Vincular uma OC avulsa antiga a um produto passa a mandar na grade dele; se a OC estiver fora da proporção, o vínculo é recusado com “Verifique a proporção.”",
          "“Tirar da OC”: o produto volta a ser livre e mantém a grade que tinha.",
          "Produto ligado a um card de origem Interno não entra em pedido de compra: “Fazer pedido”, “Adicionar produto” e o vínculo com uma OC são recusados com o aviso “Este produto está ligado a um card de origem Interno e não entra em pedido de compra. Mude a origem do card para Revenda ou Importado e tente de novo.” Mude a Origem do card antes. Trocar a Origem do card para Interno com o produto ainda livre continua permitido; o aviso aparece só quando alguém tenta pedir esse produto. Produto que já está em pedido de compra também não liga a um card de origem Interno.",
          "Produto com grade real (recebido numa OC ou com CQ confirmado) não pode ser excluído, nem pelo administrador do sistema. O que a tela diz depende do caso. Produto em pedido de compra ainda encomendado: é preciso desvincular a OC antes de excluir. O diálogo de Excluir avisa “Este produto tem a OC X vinculada — desvincule antes…”, e a recusa diz “Desvincule a OC X antes de excluir.” Numa OC de vários produtos o produto sai pela tela da OC, e o que já foi recebido não sai: a tela da OC avisa “Já recebido — não sai da OC”. Não existe “desfazer o recebimento” para produto de OC: depois de recebido, o item não se desliga mais do produto (o botão “Desvincular OC” fica em cinza, com o “i” ao lado explicando “Este item da OC já foi recebido e não pode ser desligado do produto.”, e a troca do produto no item é recusada com a mesma frase), e o produto não pode ser excluído: o diálogo de Excluir avisa “Este produto já tem grade real (recebido ou com CQ confirmado) e não pode ser excluído.” e não oferece o botão Excluir. Produto com CQ confirmado e sem OC: a tela avisa “Este produto já tem grade real (recebido ou com CQ confirmado) e não pode ser excluído.” Para excluir, desfaça antes a confirmação do CQ: na tela de Controle de Qualidade (Expedição), abra o modelo e use “Desmarcar confirmação” (a tela pede confirmação, e o CQ Pós e o Direcionamento voltam a pendente junto).",
          "Custo fechado: a OC segue editável, mas a grade dela não chega ao produto nem ao card, que ficam como estão. A tela mostra “O custo deste produto está fechado: a mudança na OC não chegou ao produto nem ao card. Ela passa a valer quando o custo for reaberto.” Ao reabrir o custo, a grade da OC passa a valer na hora, com registro na Auditoria. Reabrir o custo nunca é barrado por causa da grade da OC: se a grade não puder passar, o custo reabre mesmo assim e o aviso diz o motivo.",
          "Card lacrado: a tela da OC trava a grade pedida, a quantidade total, as cores e a proporção do item ainda não recebido, com o aviso “Pedido travado: produto lacrado por Fulano. Para mudar o pedido, reabra o lacrado.”. Se o lacre chegar depois de a tela abrir e você salvar um pedido diferente, o Salvar é recusado com esse mesmo aviso e nada é gravado. Se você reabrir o custo do produto com o card ainda lacrado, o custo reabre, mas a grade da OC não é aplicada, e a tela avisa: “O card está lacrado: a grade da OC só chega ao produto quando o Lacrado for reaberto.” Ao reabrir o lacrado, a grade da OC passa ao produto e ao card (se o custo não estiver fechado).",
          "Se a OC chegar enquanto você edita a grade (na tela do produto, na Lista ou no Sheet do card), a sua edição da grade é desfeita e a tela avisa. No Exportar dados a prévia não fica sabendo da OC na hora: se o Salvar for recusado por causa dela, a célula volta ao valor salvo e a tela avisa.",
        ] },
      ] },
      { campo: "grade_real", rotulo: "Produto recebido: Planejada × Real", quando: "produto recebido ou Controle de Qualidade confirmado", ajuda: [
        p("Depois que o produto é recebido na OC (ou que o Controle de Qualidade do card é confirmado), existe a grade real e a grade planejada não muda mais: “Este produto já foi recebido: a grade planejada não muda mais.” Nem a OC, nem o produto, nem o card mudam a planejada. O Controle de Qualidade confirmado conta mesmo sem item de OC recebido."),
        p("Nesse estado, a tela mostra o bloco “Planejada × Real”: cada número aparece como planejada / real. A coluna Real vem só do CAD (recebida menos defeito); enquanto ela não existe lá, a tela mostra “—” e a frase “A grade real ainda não foi lançada.” Se só algumas cores já têm a real lançada, a cor que ainda não tem mostra “—” (e não “0”), com a frase ““—” = grade real ainda não lançada nesta cor.”"),
      ] },
      { campo: "lacrado", rotulo: "Produto lacrado (fechado)", quando: "card com o botão Fechar acionado", ajuda: [
        p("Quando o produto é fechado no Planejamento (botão “Fechar”, campo Lacrado), a grade dele trava aqui também: a proporção, a quantidade total e a quantidade de cada cor ficam em cinza. “Redistribuir por peso” fica desabilitado, e uma cor que já tem quantidade não pode ser trocada nem tirada."),
        p("Como a grade do produto e a do card andam juntas a cada Salvar, a trava vale para as duas: a quantidade das cores também não muda pelo card. “Distribuir por loja” abre só para leitura. Quem fechou aparece no aviso: “Grade travada: produto lacrado por Fulano. Para mudar a grade, reabra o lacrado.”"),
        p("O botão “Fazer pedido” continua funcionando quando o pedido sai igual à grade lacrada. Se sair diferente, o sistema avisa e pede para reabrir o lacrado e acertar a grade."),
        p("Depois do pedido, a trava segue na OC de Produto Acabado: lá a grade pedida do produto também não muda (veja o verbete “Produto lacrado” daquela tela). Para mudar a grade, reabra o lacrado no Planejamento, mude e feche de novo."),
      ] },
    ],
  },
  {
    id: "precos",
    titulo: "Preços e custo",
    intro: [p("O produto de revenda tem preço de atacado e de varejo, cada um por markup ou por valor fixo. O custo vem do valor de compra. Ver custos e preços é uma permissão à parte.")],
    campos: [
      { campo: "markups", rotulo: "Markup Atacado · Markup Varejo", ajuda: [p("O multiplicador que calcula o preço a partir do custo. Editar o markup limpa o valor fixo daquele canal.")] },
      { campo: "fixos", rotulo: "Valor atacado · Valor varejo", ajuda: [p("O preço fixo (quando você digita o preço direto em vez de usar o markup). Mexer no markup do mesmo canal apaga o fixo.")] },
    ],
  },
  {
    id: "oc",
    titulo: "Pedido e OC",
    intro: [p("A compra do produto pronto vira uma Ordem de Compra de Produto Acabado. Uma OC pode reunir vários produtos do mesmo fornecedor, mas cada produto fica em uma OC por vez.")],
    campos: [
      { campo: "fornecedor", rotulo: "Fornecedor", ajuda: [p("A empresa (ou o representante dela) de quem você compra. O assistente “Fazer pedido” agrupa os produtos por fornecedor e cria as OCs de uma vez.")] },
      { campo: "fazer_pedido", rotulo: "Fazer pedido · Na OC", ajuda: [p("O rodapé “Fazer pedido” abre o assistente para pedir os produtos da subcoleção que ainda não têm OC. Um produto que já está numa OC mostra em qual (e com quantos outros produtos a divide).")] },
    ],
  },
  {
    id: "status",
    titulo: "Status do produto",
    intro: [p("Enquanto o produto de revenda não vira um card no quadro, você marca a situação dele direto no planejamento.")],
    campos: [
      { campo: "status", rotulo: "Status (Pendente / Reprovado)", quando: "sem card", ajuda: [p("O seletor Pendente/Reprovado aparece só enquanto o produto não tem card no Planejamento. Com card, quem manda é a etapa do quadro (o selo da etapa aparece no lugar). “Criar card” recusa produto reprovado — avisa e pula os reprovados do lote.")] },
    ],
  },
];

const PRODUTO_IMPORTADO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Planejar o que você importa",
    intro: [
      p("O Produto Importado é onde você planeja produtos que compra do exterior — como a revenda, mas com cotação de moeda e etapas de pagamento (mercadoria, frete, impostos). O planejamento é por coleção e subcoleção, num canvas de cards."),
      p("Quando aparece: é um módulo opcional — a tela só existe quando a loja tem o módulo Produto Importado ligado. Desligado, o Produto Importado não aparece no menu."),
      p("No fio do processo: como na revenda, cada produto importado tem um card espelho no Planejamento e segue o mesmo fluxo; a diferença é o cálculo do custo em reais, que passa pela cotação e pelas etapas de pagamento (daí saem as parcelas a pagar)."),
      p("Campos obrigatórios: a sua loja pode exigir que certos campos do produto estejam preenchidos a partir de uma coluna do quadro. Se faltar algum, o Salvar avisa qual é e o que fazer. A explicação completa está na seção “Campos obrigatórios” do Manual do Planejamento."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [p("É igual ao Produto Acabado, com dois passos a mais: registrar a moeda/cotação e as etapas de pagamento que compõem o custo em reais.")],
    campos: [
      { campo: "criar", rotulo: "Como criar um produto importado", ajuda: [
        { tipo: "passos", itens: [
          "Abra a coleção, escolha a subcoleção e, no canvas, clique em “Novo produto”.",
          "Preencha a identidade (Nome, classificação, composição, “Tamanho em”), as variantes (cores) e a proporção da grade. A REF é gerada automaticamente.",
          "Defina os preços (markup ou valor fixo, atacado e varejo). Salve.",
        ] },
      ] },
      { campo: "moeda", rotulo: "Como registrar moeda, cotação e etapas", ajuda: [
        { tipo: "passos", itens: [
          "Escolha a Moeda de compra (e a intermediária, se houver) e informe o valor unitário, o transporte e o desconto.",
          "Registre a Cotação de referência (para prever o custo) e a Cotação final (a efetiva).",
          "Confira as Etapas de pagamento (mercadoria, frete, impostos…): cada uma com base, percentual, vencimento e cotação. Delas saem as parcelas a pagar.",
        ] },
      ] },
      { campo: "lupa", rotulo: "Localizar um produto (lupa)", ajuda: [
        p("A lupa serve para localizar um produto — ela não filtra nem esconde nada. Há duas:"),
        { tipo: "lista", itens: [
          "Na lista de coleções: com 2 letras ou mais no campo de busca, aparece abaixo dos cards o bloco “Produtos”, com até 30 produtos da loja (nome · REF · coleção › subcoleção; o reprovado leva o selo “Reprovado”). Clicar num deles abre a coleção e leva direto ao card dele. Quando nenhuma coleção tem aquele nome mas há produtos no bloco, o aviso da grade diz “Nenhuma coleção com esse nome — veja os produtos abaixo.”",
          "Dentro da coleção aberta: o botão “Localizar produto”, na barra do canvas (ao lado de Filtros), busca em todas as subcoleções da coleção.",
        ] },
        p("A busca é pelo nome ou pela REF, sem diferenciar acento, e aceita mais de uma palavra (cada palavra digitada precisa aparecer). Ao escolher um produto, a tela vai para a subcoleção dele (sem perguntar nada e sem descartar nada: as alterações não salvas das outras subcoleções continuam pendentes até o Salvar, como ao clicar no card da subcoleção), abre a seção e o card, rola até ele e o destaca com um anel por cerca de 10 segundos. Se o filtro de Status estava escondendo o card (por exemplo, um produto reprovado), só esse filtro é solto, e um aviso diz isso."),
      ] },
      { campo: "copiar", rotulo: "Copiar nome e REF do card", ajuda: [
        p("O nome e a REF do card do produto podem ser selecionados com o mouse e copiados: arraste sobre o texto ou dê duplo clique numa palavra. O clique simples no cabeçalho do card continua abrindo e recolhendo, mas só depois de uma pequena pausa (cerca de 0,2 segundo); o duplo clique só seleciona a palavra, sem abrir nem recolher, e com texto selecionado o clique também não faz nada."),
      ] },
    ],
  },
  {
    id: "identidade",
    titulo: "Identidade do produto",
    intro: [p("Nome, classificação e dados do produto importado. A REF é gerada automaticamente.")],
    campos: [
      { campo: "nome", rotulo: "Nome", ajuda: [p("O nome do produto importado. É copiado para o card espelho no Planejamento.")] },
      { campo: "taxonomia", rotulo: "Grupo · Categoria · Subcategoria 1 · Subcategoria 2", ajuda: [p("A classificação, em até quatro níveis. Em Acessórios a grade é única (“UN”).")] },
      { campo: "categoria_tecido", rotulo: "Categoria do tecido / Material do aviamento", quando: "pelo grupo", ajuda: [p("Campo informativo que muda com o grupo (Acessórios mostra “Material do aviamento”; os demais, “Categoria do tecido”); usado pela Integração.")] },
      { campo: "ref_composicao", rotulo: "Ref. Fornecedor · Composição", quando: "opcional", ajuda: [p("O código do produto no fornecedor e a composição (texto livre).")] },
      { campo: "tamanho_tipo", rotulo: "Tamanho em (Letra ou Número)", ajuda: [p("Define se os tamanhos são por letra ou por número. É o mesmo valor do Planejamento. Escondido em Acessórios.")] },
      { campo: "foto", rotulo: "Foto", ajuda: [
        p("A foto do próprio produto, a que você envia no campo Foto do card, vence. Ela aparece no card e na OC."),
        p("Se o produto não tem foto própria, vale a foto do card espelho dele no Planejamento, pela mesma ordem de sempre: foto do modelo, croqui, desenho técnico e referência."),
      ] },
    ],
  },
  {
    id: "variantes-grade",
    titulo: "Variantes e grade",
    intro: [p("As cores e a proporção da grade do produto importado.")],
    campos: [
      { campo: "variantes", rotulo: "Variantes (cores)", ajuda: [p("As cores do produto, cada uma com cor base e cor apelido.")] },
      { campo: "grade_proporcao", rotulo: "Proporção da grade · Quantidade total", ajuda: [p("A proporção por tamanho e a quantidade total; o sistema reparte a quantidade pelos tamanhos: cada tamanho recebe a parte inteira da sua fatia e as peças que sobram da divisão vão, uma a uma, para os tamanhos de maior fração, então a soma dos tamanhos é sempre a quantidade total. Aqui a sobra não fica de fora, ao contrário do Planejamento de Produto (onde ela aparece em vermelho e pede confirmação).")] },
      { campo: "grade_mao_dupla", rotulo: "A grade do produto e a do card andam juntas", quando: "produto com card", ajuda: [
        p("Quando o produto tem card no Planejamento, a grade do produto (a quantidade de cada cor e o total) e a grade do card são uma só: a grade do produto e a do card andam juntas. Mudou de um lado, o outro acompanha ao Salvar, sem botão. Mudar a quantidade de uma cor aqui muda a grade no card; mudar a grade no card (no Sheet, na visão “Lista” ou no Exportar dados) muda a quantidade da cor aqui e o total do produto. As duas gravações são uma só: ou as duas valem, ou nenhuma."),
        { tipo: "lista", itens: [
          "O peso da cor não muda quando a quantidade vem do card ou da OC. Se depois você pedir “Redistribuir por peso”, as quantidades voltam a sair do peso e a mudança que veio do card se perde. É uma ação sua, e a tela mostra o resultado antes de salvar.",
          "Zerar uma cor no card (todos os tamanhos em 0, ou a linha sem peças) vale como quantidade 0: a cor continua no produto, só que sem peças, e a meta Programada dessa cor some junto. Tirar a cor de vez se faz no produto ou na OC.",
          "Cor nova não nasce pelo card: as cores se criam no produto (ou na OC). A proporção também só muda no produto ou na OC, nunca pelo card.",
          "A meta Programada das outras cores e a grade real não são mexidas por essa troca.",
          "Produto sem proporção definida: um Salvar que muda a grade é recusado com “Defina a proporção no produto antes de preencher a grade.”",
          "Um card tem no máximo um produto ligado (Acabado ou Importado). Produto sem card, ou card sem produto, só tem o próprio lado: não há o que acompanhar.",
        ] },
      ] },
      { campo: "grade_proporcao_confere", rotulo: "“Verifique a proporção”", quando: "ao salvar a grade", ajuda: [
        p("Cada cor da grade precisa seguir a proporção do produto: a quantidade da cor, repartida pela proporção, dá a linha certa de tamanhos. Se uma cor foge dessa conta, o Salvar é recusado com “Verifique a proporção.”: a tela marca a cor e mostra como a linha ficaria certa para o mesmo total, com a opção “Usar sugestão”. Uma cor que segue a proporção mas tem outra quantidade é aceita: mudam a quantidade da cor e o total do produto."),
        { tipo: "lista", itens: [
          "Vale em todo lugar que edita a grade: no Sheet do card, na visão “Lista” do Planejamento, no Exportar dados e na OC.",
          "No card, a coluna “Total” da grade do produto comprado é um campo em cada cor: digitar o total refaz a linha da cor pela proporção. Digitar um tamanho solto quase sempre sai da proporção: a tela mostra a sugestão certa antes de salvar.",
          "Em Acessórios a grade é única (UN) e sempre passa.",
          "No Importado, a soma das cores também tem de bater com a quantidade total; se não bater, o Salvar é recusado.",
        ] },
      ] },
      { campo: "grade_com_oc", rotulo: "Produto com OC: a OC manda na grade", quando: "produto numa OC encomendada", ajuda: [
        p("Enquanto o produto está numa OC encomendada, quem manda na grade é a OC. Aqui e no card, a quantidade total, a proporção, as cores, o peso e a quantidade de cada cor ficam só para leitura, com o aviso “Ajuste pela OC nº X.”. O nome, o preço, a foto e a distribuição por loja continuam editáveis."),
        { tipo: "lista", itens: [
          "Ao salvar a OC, a grade dela chega ao produto e ao card, as cores incluídas: cor acrescentada na OC vira cor do produto, cor trocada troca a cor do produto e cor tirada na OC sai do produto e do card. Produto integrável ou integrado não aceita cor acrescentada, trocada ou tirada pela OC: o Salvar da OC é recusado, com o aviso de que o produto está travado pela Integração. Produto lacrado: a tela da OC trava a grade pedida, a quantidade total, as cores e a proporção do item ainda não recebido, e o Salvar é recusado se a pedida ou o total mudarem.",
          "O peso de uma cor que já existe no produto não muda pela OC; uma cor nova nasce com o peso do item da OC. Com OC ou recebimento, o peso fica só para leitura.",
          "Numa OC com vários produtos, cada item manda só na grade do próprio produto.",
          "“Fazer pedido” e “Adicionar produto” nascem iguais ao produto: nada muda. Vincular uma OC avulsa antiga a um produto passa a mandar na grade dele; se a OC estiver fora da proporção, o vínculo é recusado com “Verifique a proporção.”",
          "“Tirar da OC”: o produto volta a ser livre e mantém a grade que tinha.",
          "Produto ligado a um card de origem Interno não entra em pedido de compra: “Fazer pedido”, “Adicionar produto” e o vínculo com uma OC são recusados com o aviso “Este produto está ligado a um card de origem Interno e não entra em pedido de compra. Mude a origem do card para Revenda ou Importado e tente de novo.” Mude a Origem do card antes. Trocar a Origem do card para Interno com o produto ainda livre continua permitido; o aviso aparece só quando alguém tenta pedir esse produto. Produto que já está em pedido de compra também não liga a um card de origem Interno.",
          "Produto com grade real (recebido numa OC ou com CQ confirmado) não pode ser excluído, nem pelo administrador do sistema. O que a tela diz depende do caso. Produto em pedido de compra ainda encomendado: é preciso desvincular a OC antes de excluir, e a recusa diz “Desvincule a OC X antes de excluir.” Numa OC de vários produtos o produto sai pela tela da OC, e o que já foi recebido não sai: a tela da OC avisa “Já recebido — não sai da OC”. Não existe “desfazer o recebimento” para produto de OC: depois de recebido, o item não se desliga mais do produto (o botão “Desvincular OC” fica em cinza, com o “i” ao lado explicando “Este item da OC já foi recebido e não pode ser desligado do produto.”, e a troca do produto no item é recusada com a mesma frase), e o produto não pode ser excluído: o diálogo de Excluir avisa “Este produto já tem grade real (recebido ou com CQ confirmado) e não pode ser excluído.” e não oferece o botão Excluir. Produto com CQ confirmado e sem OC: a tela avisa “Este produto já tem grade real (recebido ou com CQ confirmado) e não pode ser excluído.” Para excluir, desfaça antes a confirmação do CQ: na tela de Controle de Qualidade (Expedição), abra o modelo e use “Desmarcar confirmação” (a tela pede confirmação, e o CQ Pós e o Direcionamento voltam a pendente junto).",
          "Custo fechado: a OC segue editável, mas a grade dela não chega ao produto nem ao card, que ficam como estão. A tela mostra “O custo deste produto está fechado: a mudança na OC não chegou ao produto nem ao card. Ela passa a valer quando o custo for reaberto.” Ao reabrir o custo, a grade da OC passa a valer na hora, com registro na Auditoria. Reabrir o custo nunca é barrado por causa da grade da OC: se a grade não puder passar, o custo reabre mesmo assim e o aviso diz o motivo.",
          "Card lacrado: a tela da OC trava a grade pedida, a quantidade total, as cores e a proporção do item ainda não recebido, com o aviso “Pedido travado: produto lacrado por Fulano. Para mudar o pedido, reabra o lacrado.”. Se o lacre chegar depois de a tela abrir e você salvar um pedido diferente, o Salvar é recusado com esse mesmo aviso e nada é gravado. Se você reabrir o custo do produto com o card ainda lacrado, o custo reabre, mas a grade da OC não é aplicada, e a tela avisa: “O card está lacrado: a grade da OC só chega ao produto quando o Lacrado for reaberto.” Ao reabrir o lacrado, a grade da OC passa ao produto e ao card (se o custo não estiver fechado).",
          "Se a OC chegar enquanto você edita a grade (na tela do produto, na Lista ou no Sheet do card), a sua edição da grade é desfeita e a tela avisa. No Exportar dados a prévia não fica sabendo da OC na hora: se o Salvar for recusado por causa dela, a célula volta ao valor salvo e a tela avisa.",
        ] },
      ] },
      { campo: "grade_real", rotulo: "Produto recebido: Planejada × Real", quando: "produto recebido ou Controle de Qualidade confirmado", ajuda: [
        p("Depois que o produto é recebido na OC (ou que o Controle de Qualidade do card é confirmado), existe a grade real e a grade planejada não muda mais: “Este produto já foi recebido: a grade planejada não muda mais.” Nem a OC, nem o produto, nem o card mudam a planejada. O Controle de Qualidade confirmado conta mesmo sem item de OC recebido."),
        p("Nesse estado, a tela mostra o bloco “Planejada × Real”: cada número aparece como planejada / real. A coluna Real vem só do CAD (recebida menos defeito); enquanto ela não existe lá, a tela mostra “—” e a frase “A grade real ainda não foi lançada.” Se só algumas cores já têm a real lançada, a cor que ainda não tem mostra “—” (e não “0”), com a frase ““—” = grade real ainda não lançada nesta cor.”"),
      ] },
      { campo: "lacrado", rotulo: "Produto lacrado (fechado)", quando: "card com o botão Fechar acionado", ajuda: [
        p("Quando o produto é fechado no Planejamento (botão “Fechar”, campo Lacrado), a grade dele trava aqui também: a proporção, a quantidade total, a quantidade e o peso de cada cor ficam em cinza. “Redistribuir por peso” fica desabilitado, e uma cor que já tem quantidade não pode ser trocada nem tirada."),
        p("“Distribuir por loja” abre só para leitura. Quem fechou aparece no aviso: “Grade travada: produto lacrado por Fulano. Para mudar a grade, reabra o lacrado.”"),
        p("O botão “Fazer pedido” continua funcionando quando o pedido sai igual à grade lacrada. Se sair diferente, o sistema avisa e pede para reabrir o lacrado e acertar a grade."),
        p("Depois do pedido, a trava segue na OC de Produto Importado: lá a grade pedida do produto também não muda (veja o verbete “Produto lacrado” daquela tela). Para mudar a grade, reabra o lacrado no Planejamento, mude e feche de novo."),
      ] },
    ],
  },
  {
    id: "moeda-cotacao",
    titulo: "Moeda e cotação",
    intro: [p("O que diferencia o importado: o valor de compra é em outra moeda, e você registra a cotação para converter em reais.")],
    campos: [
      { campo: "moedas", rotulo: "Moeda de compra · Moeda intermediária", ajuda: [p("A moeda em que você paga o fornecedor (ex.: RMB) e, se houver, a moeda intermediária do câmbio.")] },
      { campo: "cotacoes", rotulo: "Cotação de referência · Cotação final", ajuda: [p("A cotação de referência (usada para prever o custo) e a cotação final (a efetiva). O preço do importado é tratado como preço fixo, convertido pela cotação.")] },
      { campo: "valor_unitario", rotulo: "Valor unitário (M1) · Transporte · Desconto", ajuda: [p("O valor unitário da mercadoria na moeda de compra, o transporte e o desconto — as parcelas que, com as cotações, compõem o custo em reais.")] },
    ],
  },
  {
    id: "etapas",
    titulo: "Etapas de pagamento",
    intro: [p("O pagamento do importado é dividido em etapas (mercadoria, frete, impostos…), cada uma com a sua base, percentual, vencimento e cotação. É daqui que saem as parcelas a pagar.")],
    campos: [
      { campo: "etapas", rotulo: "Etapas (base · percentual · vencimento · cotação)", ajuda: [p("Cada etapa é uma parte do pagamento: sobre qual base incide, o percentual, quando vence e com que cotação. Um produto novo nasce com as etapas padrão.")] },
    ],
  },
  {
    id: "precos",
    titulo: "Preços",
    intro: [p("Como na revenda, atacado e varejo por markup ou valor fixo. Ver preços é uma permissão à parte.")],
    campos: [
      { campo: "markups", rotulo: "Markup Atacado · Markup Varejo", ajuda: [p("O multiplicador do preço. Editar o markup limpa o valor fixo do mesmo canal.")] },
      { campo: "fixos", rotulo: "Valor atacado · Valor varejo", ajuda: [p("O preço fixo digitado direto; mexer no markup do mesmo canal o apaga.")] },
    ],
  },
];

const DESENVOLVIMENTO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Acompanhar os produtos pelo quadro",
    intro: [
      p("O Desenvolvimento é o quadro (kanban) dos produtos: um card por produto, em colunas que representam a etapa de cada um. É onde você ACOMPANHA o andamento e move os produtos pelas fases."),
      p("No fio do processo: o card nasce no Planejamento; o Desenvolvimento é a visão de quadro do mesmo produto. Clicar num card abre o MESMO editor do Planejamento (a ficha completa). Ou seja: o quadro mostra ONDE cada produto está; a edição é a mesma do Planejamento, só aberta a partir daqui."),
      p("Campos obrigatórios: a sua loja pode exigir que certos campos do card estejam preenchidos para ele avançar de coluna, e o quadro avisa qual falta quando você tenta mover. A explicação completa está na seção “Campos obrigatórios” do Manual do Planejamento."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [p("Você lê o quadro, move os cards pelas etapas e abre a ficha quando precisa editar.")],
    campos: [
      { campo: "mover", rotulo: "Como mover um produto de etapa", ajuda: [
        { tipo: "passos", itens: [
          "Arraste o card para a coluna desejada, ou use o menu “Mover para…”.",
          "A coluna que ainda não pode receber o card fica esmaecida — passe o mouse para ver o que falta (os requisitos de entrada daquela etapa).",
          "Nas lojas com Kanban automático, o card avança sozinho à medida que cumpre os requisitos.",
        ] },
      ] },
      { campo: "editar", rotulo: "Como editar a ficha do produto", ajuda: [
        { tipo: "passos", itens: [
          "Clique no card para abrir a ficha completa — o mesmo editor do Planejamento.",
          "Edite as seções e Salve; as ações do quadro (arrastar, “Mover para…”) continuam valendo por fora da ficha.",
        ] },
      ] },
    ],
  },
  {
    id: "quadro",
    titulo: "O quadro (colunas e cards)",
    intro: [p("As colunas são as etapas que a sua loja configurou (mais a coluna final “Lançado”). Cada card é um produto; ele avança quando cumpre os requisitos da próxima coluna.")],
    campos: [
      { campo: "colunas", rotulo: "Colunas (etapas)", ajuda: [p("Cada coluna é uma etapa do desenvolvimento, na ordem do fluxo da loja. A coluna “Lançado” é a final e aparece sempre. A coluna Reprovado nasce recolhida.")] },
      { campo: "mover", rotulo: "Mover o card · requisitos", ajuda: [p("Você move um card arrastando ou pelo menu “Mover para…”. A coluna que ainda não pode receber o card fica esmaecida — passe o mouse para ver o que falta (os requisitos de entrada daquela etapa).")] },
      { campo: "selo_etapa", rotulo: "Selo da etapa", ajuda: [p("O card mostra em que etapa está. Quando a loja usa o Kanban automático, o card avança sozinho à medida que cumpre os requisitos.")] },
      { campo: "abrir_card", rotulo: "Abrir o card (ficha)", ajuda: [p("Clicar no card abre a ficha completa do produto — o mesmo editor do Planejamento. As ações do quadro (arrastar, “Mover para…”) continuam valendo por fora da ficha.")] },
      { campo: "filtros", rotulo: "Filtros do quadro", ajuda: [
        p("O botão “Filtros” recorta o quadro; os recortes se somam e ficam lembrados para a próxima vez. Cuidado com os dois “status”: o filtro “Status” é a coluna do quadro (a etapa do desenvolvimento), e o filtro “Status (Planejamento)” é o Status do Sheet: Em planejamento, Em desenvolvimento, Aprovado, Lacrado ou Reprovado. Produto sem status conta como “Em planejamento”. O produto fechado (lacrado) aparece só em “Lacrado”, ou em “Reprovado” se estiver reprovado. Se o seu filtro lembrado estava em “Aprovado”, os produtos fechados deixam de aparecer nele: marque também “Lacrado”."),
        p("Também há o filtro “Lacrado” (Sim ou Não) e o filtro “Molde” (os moldes já digitados nos produtos; o produto sem molde não aparece quando você escolhe um molde). Os três ficam logo depois do filtro “Explosão”."),
      ] },
    ],
  },
  {
    id: "fases-kanban",
    titulo: "Fases do kanban (o que falta para avançar)",
    intro: [
      p("As fases que a sua loja usa e o que cada uma exige — configurado em Config da Loja. Para cada coluna do quadro, a lista abaixo mostra os requisitos de entrada que a loja escolheu; uma coluna sem requisito é movida à mão."),
      p("Cada coluna também pode ter uma lista de “pode ir para” (para onde o card pode ir depois dela), que só orienta o corvo e não trava o quadro."),
    ],
    componente: "requisitos-fases",
    campos: [PODE_IR_PARA, REQUISITOS_COMPRADOS],
  },
];

const ARMARIO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Montar a vitrine do e-commerce",
    intro: [
      p("O Armário é onde você monta a vitrine do e-commerce: escolhe quais variantes (produto × cor) aparecem e em que ordem, arrastando-as para uma grade. É assim que a loja decide como os produtos se apresentam na loja virtual."),
      p("Quando aparece: é um módulo opcional — a tela só existe quando a loja tem o módulo Armário ligado. Desligado, o Armário não aparece no menu."),
      p("No fio do processo: cada armário é organizado por Ano e Mês (não por coleção) e você pode ter vários no mesmo período, numa ordem que é a ordem em que a vitrine os mostra. O armário passa por três situações — rascunho → pronto → publicado —; ao publicar, ele vai para a vitrine e fica somente leitura."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [p("Você cria o armário (Ano/Mês), monta a grade arrastando variantes e, quando estiver pronto, publica.")],
    campos: [
      { campo: "criar", rotulo: "Como criar um armário", ajuda: [
        { tipo: "passos", itens: [
          "Clique em “Novo armário”.",
          "Dê um Nome e escolha o Ano e o Mês (os três são obrigatórios; o Ano e o Mês organizam o armário).",
          "Confirme em “Criar”. O armário nasce vazio e como rascunho.",
        ] },
      ] },
      { campo: "montar", rotulo: "Como montar a vitrine", ajuda: [
        { tipo: "passos", itens: [
          "Abra o armário clicando nele.",
          "Clique em “Adicionar variantes” para abrir o painel “Variantes disponíveis” (de qualquer coleção da loja; use busca e filtros).",
          "Arraste uma variante para a grade (ou use o “+” do card, que a põe no fim). Arraste os itens da grade para reordenar — a ordem (esquerda→direita, cima→baixo) é a ordem da vitrine.",
          "Ajuste o campo “Colunas” para mudar só a disposição da grade (não reordena) e clique em “Salvar”.",
        ] },
      ] },
      { campo: "publicar", rotulo: "Como publicar o armário", ajuda: [
        { tipo: "passos", itens: [
          "Na lista, no menu “⋯” do armário, clique em “Marcar como pronto”.",
          "Depois, em “Publicar” (pede confirmação, porque liga o armário na loja virtual).",
          "Para tirar do ar, use “Despublicar” (também confirma) e depois “Voltar para rascunho”. Armário publicado é somente leitura — despublique antes de editar ou excluir.",
        ] },
      ] },
    ],
  },
  {
    id: "lista",
    titulo: "Lista de armários",
    intro: [p("Os armários da loja, organizados por Ano e Mês. A lista é reordenável por período — a ordem aqui é a ordem na vitrine.")],
    campos: [
      { campo: "filtros", rotulo: "Ano · Mês", ajuda: [p("Os dois filtros da lista. Para reordenar arrastando, filtre por um único Ano e Mês (o sistema reordena dentro de um período por vez).")] },
      { campo: "novo", rotulo: "Novo armário · Duplicar", ajuda: [p("“Novo armário” cria um armário vazio (Nome + Ano + Mês) para montar. Duplicar copia um armário existente (leva as variantes e as colunas, herda o Ano/Mês) — a cópia nasce como rascunho.")] },
    ],
  },
  {
    id: "montagem",
    titulo: "Montar a vitrine",
    intro: [p("Dentro de um armário, você arrasta variantes (produto × cor) para a grade e as organiza na ordem que quiser. O número de colunas controla só a disposição da grade.")],
    campos: [
      { campo: "variantes", rotulo: "Variantes disponíveis", ajuda: [p("O painel “Adicionar variantes” lista as variantes (produto × cor) de qualquer coleção da loja, com busca e filtros, para você arrastar para a grade. Uma variante cuja cor foi removida do cadastro aparece marcada em âmbar; um produto sem cor cadastrada aparece como “Em desenvolvimento” e não pode ser adicionado. O filtro “Planejamento” usa o Status que o produto tem guardado e não tem a opção “Lacrado”: um produto fechado aparece no Status que tinha antes de ser fechado (Em planejamento, Em desenvolvimento, Aprovado, ou Reprovado se o Status foi mudado para Reprovado).")] },
      { campo: "grade", rotulo: "Grade · Colunas", ajuda: [p("A grade ordenada da vitrine. Arraste um item para outra posição para reordenar; o campo “Colunas” muda em quantas colunas a grade se dispõe (só a disposição, não a ordem). Salvar grava a ordem e o formato.")] },
      { campo: "foto_cor", rotulo: "Foto de cada cor", ajuda: [
        p("Cada variante mostra a foto da própria cor, a que você envia no card do produto, em Anexos › Foto por cor. Cor sem foto própria mostra a capa do produto."),
      ] },
    ],
  },
  {
    id: "status",
    titulo: "Status (rascunho → pronto → publicado)",
    intro: [p("O armário passa por três situações. Enquanto está em rascunho ou pronto, você edita; ao publicar, ele vai para a vitrine e fica somente leitura.")],
    campos: [
      { campo: "status", rotulo: "Rascunho · Pronto · Publicado", ajuda: [
        p("Rascunho é o armário em montagem; “Pronto” sinaliza que está fechado; Publicado é o que está no ar na vitrine. As transições (no menu “⋯” da lista) são “Marcar como pronto”, “Voltar para rascunho”, “Publicar” e “Despublicar”."),
        p("Publicar e Despublicar pedem confirmação (ligam/desligam o armário na loja virtual); as outras são diretas. Armário publicado não é editável nem excluível — despublique antes."),
      ] },
    ],
  },
];

// Mural em Estilo & Engenharia (dez/2026; Task 17): as 6 seções abaixo moram em `criacao_mural`, o item PRÓPRIO do Mural na tela de permissões (desde 23/dez; antes moravam em `criacao_planejamento`). A tela do Manual
// aparece para quem vê o Mural (rota /criacao/mural, logo depois do Planejamento no menu). Fiel às telas em `src/components/mural/` e aos textos de `src/lib/mural/` e `src/lib/erro-mensagem.ts`; regras de negócio e ordem das travas: `docs/regras/mural.md`.
// Quem lê é a equipe de estilo e engenharia: português simples, sem palavra marcada por gênero ("quem", "a pessoa", "a equipe") e sem termo de programação. `tests/unit/manual-mural.test.ts` guarda o texto.
const MURAL: SecaoConteudoManual[] = [
  {
    id: "mural",
    titulo: "Mural",
    intro: [
      p("O Mural é um quadro grande, em Estilo & Engenharia › Mural, que mostra as peças da coleção como um painel de inspiração. Cada coleção vira uma faixa, cada subcoleção vira um painel dentro da faixa, e cada lançamento vira um bloco dentro do painel. As peças ficam no bloco do lançamento em que estão. O que se vê ali são os mesmos cards do Planejamento, só que organizados para olhar a coleção inteira de uma vez."),
      p("O quadro tem duas abas. “Quadro” é o painel. “Aprovações” lista os pedidos de troca de lançamento (veja “Mural: troca de lançamento”); quando há pedidos esperando, o nome da aba traz o número deles entre parênteses."),
    ],
    campos: [
      { campo: "quem-ve-edita-aprova", rotulo: "Quem vê, quem edita e quem aprova", ajuda: [
        p("O Mural é um item próprio da tela de permissões de cada pessoa, com Ver e Editar, e começa fechado. Só quem administra a loja vê o Mural até dar acesso a cada pessoa. Quem administra a loja passa por todas as opções, sem precisar recebê-las, e o super admin também."),
        p("Ver abre o Mural para olhar. Além do Ver, há 6 opções de ligar e desligar: “Mover card para outro lançamento”, “Aprovar troca de lançamento”, “Vagas”, “Adesivos”, “Fotos de referência” e “Aparência”. Sem a opção, o botão dela some."),
        { tipo: "lista", itens: [
          "Ver ou editar o Mural não basta para pedir troca: é preciso a permissão “Mover card para outro lançamento”. Ela serve para pedir e cancelar a troca de lançamento, inclusive arrastando a peça, e para confirmar o resultado. Sem ela, arrastar a peça não faz nada e a tela mostra um aviso.",
          "Pedir a troca e aprovar a troca são duas permissões separadas. A pessoa pode ter uma, a outra ou as duas. Aprovar ou recusar um pedido é a permissão “Aprovar troca de lançamento”. Sem ela, a aba Aprovações mostra os pedidos, mas não tem os botões de decidir. Nenhuma das duas exige poder editar o Planejamento de Produto nem o Desenvolvimento.",
          "“Vagas”, “Adesivos”, “Fotos de referência” e “Aparência” pedem a opção e também poder editar o Planejamento de Produto ou o Desenvolvimento. Com a opção e sem poder editar nenhum dos dois, o botão fica à vista, desligado, com um aviso.",
          "Duplicar (criar a repetição de uma vaga de Repetição) é o “Editar” do Mural. Duplicar exige também poder editar o Planejamento de Produto: poder editar só o Desenvolvimento não basta.",
          "A ficha do card (o botão “Abrir card no Planejamento”) abre só para quem tem o Planejamento de Produto. Quem não o tem vê a peça no quadro, mas o botão fica desligado, com um aviso.",
        ] },
        p("Quem pediu uma troca pode aprovar o próprio pedido, se tiver as duas permissões. Quem tem permissão de editar o Planejamento não ganha nada no Mural por isso: cada opção é dada à parte."),
      ] },
      { campo: "celular", rotulo: "Computador, tablet e celular", ajuda: [
        p("O Mural abre no computador e no tablet. No celular a tela mostra “O Mural só abre no computador ou no tablet.” e um botão Voltar: o quadro é grande demais para uma tela pequena. Os cards continuam todos no Planejamento."),
      ] },
      { campo: "cabecalho", rotulo: "Filtro, interruptores e legenda", ajuda: [
        p("No alto do quadro, o filtro “Coleção” escolhe quais coleções aparecem; com nada marcado, aparecem todas. Dois interruptores mudam o que as peças mostram: “Mostrar datas nas peças” (as datas de cada peça) e “Mostrar reprovados” (peças reprovadas, que ficam escondidas por padrão)."),
        p("A legenda explica as marcas do quadro:"),
        { tipo: "lista", itens: [
          "NOVIDADES = peça na versão 1. REPETIÇÕES = peça na versão 2 ou mais, com o selo ↻ e o número da versão.",
          "INT, PA e PI dizem a origem da peça: produzida na casa, produto acabado (comprado) e produto importado.",
          "Contorno Amarelo = pedido de troca esperando aprovação. Contorno Verde = troca aprovada. Contorno Vermelho = pedido recusado. Verde e vermelho ficam na peça até quem pediu clicar em “Confirmar” (veja “Mural: troca de lançamento”).",
          "Borda verde grossa à esquerda = peça lacrada.",
          "Tracejado = vaga: um lugar guardado para uma peça que ainda não existe (veja “Mural: vagas”).",
        ] },
      ] },
      { campo: "barra-do-quadro", rotulo: "Mover, zoom e tela cheia", ajuda: [
        p("A barra do quadro tem “Mover” (para arrastar o quadro com o mouse ou o dedo), “Adesivo” (só para quem tem a opção “Adesivos”), os botões de aproximar e afastar com a porcentagem de zoom no meio, “Ver o quadro inteiro” e “Tela cheia”. O zoom vai de 5% a 200%. Ctrl (ou ⌘) com a roda do mouse, ou o gesto de pinça no trackpad, também muda o zoom; a roda comum e dois dedos rolam o quadro."),
        p("Abaixo de 35% de zoom as peças deixam de carregar as fotos, para o quadro continuar leve, e arrastar uma peça passa a mover o quadro. Aproxime o quadro para voltar a ver as fotos e a arrastar peças. O quadro lembra, para cada pessoa, o zoom e o ponto em que ela deixou cada conjunto de coleções."),
        p("Na tela cheia, a legenda fica fixa no alto, numa faixa acima do quadro: ela não anda com o zoom nem com o arrasto, e o quadro usa o resto da altura da tela."),
      ] },
      { campo: "peca", rotulo: "O que a peça mostra", ajuda: [
        p("Cada peça mostra a foto, a etiqueta de origem (INT, PA ou PI), a REF e a data do lançamento (“Lanç.”). Quando a data é a do lançamento real, aparece o selo “real”. Peça lacrada mostra “Lacre” e a borda verde. As linhas “Dev:” e “PL:” dizem em que etapa a peça está: “Dev: Piloto 1”, por exemplo, é a coluna do Desenvolvimento; a linha “PL:” só aparece quando a loja usa as Etapas PL e a peça já tem etapa preenchida. Abaixo de 35% de zoom essas linhas somem."),
        p("A foto segue a mesma ordem de preferência do resto do sistema: foto de modelo, croqui, desenho técnico e, por último, referência."),
        p("Clicar na peça abre o painel lateral dela, com a foto, a REF, o nome, a versão, o tecido principal (só nas peças da casa), o lançamento, a etapa no Desenvolvimento, a etapa PL e as datas de desenho técnico, aprovação, piloto 1 e lacre. O botão “Abrir card no Planejamento” leva ao card completo, só para quem tem o Planejamento de Produto (para as outras pessoas ele fica desligado, com um aviso); ele pergunta antes de sair, para não perder o que estiver aberto."),
      ] },
      { campo: "setas-ao-vivo", rotulo: "Setas ao vivo: quem está no Mural", ajuda: [
        p("Quando mais de uma pessoa está com o Mural aberto, cada uma aparece para as outras como uma seta com o nome. Vale para todo mundo que abre o Mural, inclusive quem só pode ver o Mural. A seta fica presa ao painel (ou à coleção) sobre o qual a pessoa está, então cada pessoa a vê no lugar certo, mesmo com zoom e posição diferentes no quadro."),
        p("Você só vê a seta de quem está sobre uma coleção que também aparece no seu quadro: se você filtrou outra coleção, a seta de quem está nela não aparece. Quando o ponteiro passa pelo fundo, entre as coleções, ou sai do quadro, a seta some para as outras pessoas. No tablet, o dedo move o quadro e não mostra seta; mouse e caneta mostram."),
        p("A seta se mexe várias vezes por segundo e some depois de uns 5 segundos parada, quando a pessoa deixa o Mural em segundo plano ou quando ela sai. Nada disso fica gravado: não existe histórico das setas nem registro na Auditoria."),
        p("O quadro também se atualiza sozinho quando outra pessoa cria uma vaga, cola um adesivo, pede uma troca ou decide um pedido: não precisa recarregar a página."),
      ] },
      { campo: "auditoria", rotulo: "Auditoria do Mural", ajuda: [
        p("Tudo o que muda no Mural fica na Auditoria (Admin › Auditoria), na área do Planejamento, com a pessoa, o dia e a hora: criar e excluir vaga, o card ou a repetição criado pela vaga, colar, editar e excluir adesivo, arrumar as fotos de referência, mudar a aparência e cada pedido de troca, com quem pediu, quem decidiu, o motivo e o “de → para”."),
        p("As linhas do Mural aparecem com nomes fáceis de ler, e não com o nome interno das tabelas. “Adesivo do Mural”, “Vaga do Mural”, “Fotos de referência do Mural” e “Aparência do Mural” são o título da linha, e o texto dentro dela diz o que foi feito (por exemplo, “Aparência do Mural alterada”)."),
        p("O pedido de troca fica registrado no card: o título da linha é a REF do card (ou o nome dele, enquanto não tem REF) e, dentro dela, o texto diz “Pedido de troca de lançamento”, “Troca de lançamento aprovada” ou “Troca de lançamento recusada”. O card e a repetição criados pela vaga também levam a REF (ou o nome) no título, e o texto diz “Card criado pela vaga do Mural” ou “Repetição criada pela vaga do Mural”. No Excel da Auditoria, a coluna Entidade traz o nome da ação (o pedido de troca sai como “Pedido de troca de lançamento”). No Histórico do produto, o pedido de troca e as decisões aparecem na seção “Pedido de troca de lançamento”, e o card e a repetição criados pela vaga, na seção “Mural”."),
      ] },
    ],
  },
  {
    id: "mural-vagas",
    titulo: "Mural: vagas",
    intro: [
      p("Vaga é um lugar guardado no quadro para uma peça que ainda não virou card. Ela aparece com contorno tracejado e serve para planejar a coleção: dá para ver onde falta peça antes de o card existir. Vaga não é card: ela não entra na conta do Plan. Tecido, nem na do OTB, do estoque ou do custo."),
      p("Criar, excluir e transformar a vaga em card pede a opção “Vagas” e também poder editar o Planejamento de Produto ou o Desenvolvimento. Quem tem a opção e não pode editar nenhum dos dois vê o “+ vaga” desligado, com um aviso."),
    ],
    campos: [
      { campo: "criar-vaga", rotulo: "Criar uma vaga", quando: "quem tem “Vagas”", ajuda: [
        p("Há dois lugares com “+ vaga”. No fim da fila de cada tecido, o botão “+ vaga” já traz aquele tecido. No fim de cada grupo (Novidades ou Repetições) de um lançamento, o botão “+ vaga em outro tecido” faz a pergunta: a janela pede para escolher o tecido. As filas de Acabado, Importado e Sem tecido não têm “+ vaga”: a vaga é sempre de um tecido."),
        p("O grupo onde a vaga nasce decide o que ela vira depois: no grupo Novidades, a vaga vira um card novo; no grupo Repetições, vira uma repetição de um card que já existe (veja “Transformar a vaga em card”)."),
        p("A janela “Nova vaga” mostra o lugar da vaga (coleção, subcoleção, lançamento e grupo) e pede o “Nome provisório” (opcional). Sem nome, o card nasce chamado “Novo — <tecido>”. A coleção e a subcoleção precisam estar cadastradas (ou a vaga ficar em “Sem subcoleção”): coleção ou subcoleção que só existe como texto no card não recebe vaga."),
      ] },
      { campo: "virar-card", rotulo: "Transformar a vaga em card", quando: "quem tem “Vagas”; na repetição, também quem pode duplicar", ajuda: [
        p("Clicar na vaga abre a pergunta “Deseja criar este card?”. Quem tem o módulo OTB e a permissão de editar o Plan. Tecido vê a lista das vagas do plano para aquele tecido e pode escolher ocupar uma delas. Se não quiser, escolha “Criar sem usar vaga do plano”. Só entram nessa lista as vagas do plano sem OC ligada, sem divisão por loja e com todas as cores já definidas."),
        p("Para uma repetição, a pergunta é “Deseja criar esta repetição?”. Escolha o card base entre os cards da casa que não estão reprovados; os do mesmo tecido aparecem primeiro. A repetição é uma cópia do card base e vai para a fila do tecido dele. Criar a repetição é o Duplicar: pede o “Editar” do Mural e também poder editar o Planejamento de Produto; sem isso o botão fica desligado, com um aviso."),
        p("Quando a criação termina, a janela “Card criado” (ou “Repetição criada”) oferece “Ficar no Mural” ou “Ir para o Plan. Tecido”; a segunda só aparece para quem tem o módulo OTB e a permissão de abrir o Plan. Tecido."),
      ] },
      { campo: "excluir-vaga", rotulo: "Excluir uma vaga", ajuda: [
        p("O “×” da vaga pergunta “Excluir esta vaga?” e, confirmando, exclui. Só quem criou a vaga ou quem administra a loja pode excluir, e é preciso ter a opção “Vagas”. Quem não a tem enxerga as vagas, mas não cria nem exclui e não abre a vaga de Novidades; a vaga de Repetição também abre para quem pode duplicar (veja “Transformar a vaga em card”)."),
      ] },
    ],
  },
  {
    id: "mural-adesivos",
    titulo: "Mural: adesivos",
    intro: [
      p("Adesivo é uma nota colada no quadro, como um post-it, para deixar um recado sobre uma coleção. Ele fica preso ao painel da subcoleção em que foi colado; fora de qualquer painel, fica na faixa da coleção. Coleção que só existe como texto no card não recebe adesivo."),
      p("Colar, editar, mover, esticar e excluir adesivo pede a opção “Adesivos” e também poder editar o Planejamento de Produto ou o Desenvolvimento. Sem a opção, a ferramenta “Adesivo” some; com a opção e sem poder editar nenhum dos dois, ela fica à vista, desligada, com um aviso."),
      p("As fotos de referência são outra coisa: ficam no alto de cada painel e têm a seção “Mural: fotos de referência”, logo abaixo."),
    ],
    campos: [
      { campo: "colar", rotulo: "Colar e editar um adesivo", quando: "quem tem “Adesivos”", ajuda: [
        p("Ligue “Adesivo” na barra do quadro e clique no ponto onde quer colar. A janela “Novo adesivo” pede a cor e o texto, e o botão “Colar adesivo” cola. As cores são Amarelo, Rosa, Azul, Verde e Laranja. O texto tem de 1 a 500 caracteres: o campo para em 500 e um contador (por exemplo, “480/500”) mostra quanto já foi usado. Ao chegar no limite a janela avisa, e se o texto colado passava de 500 ela diz que foi cortado: nada é cortado calado. A janela “Editar adesivo” tem Voltar, Excluir adesivo (que pergunta antes de apagar) e Salvar; se algo foi mudado, Voltar pergunta “Descartar alterações?”."),
        p("Com “Adesivo” ligado, o clique cola um adesivo no ponto clicado, inclusive sobre a área das fotos de referência: ali ele cola o adesivo em vez de abrir a janela das fotos. Desligue “Adesivo” para voltar a abrir a janela."),
        p("Só o nome de quem colou aparece no adesivo. Editar e excluir é para quem colou (e ainda tem a opção “Adesivos”) ou para quem administra a loja; quem não pode editar abre o adesivo em leitura."),
      ] },
      { campo: "tamanho-e-lugar", rotulo: "Tamanho, lugar e recolher", ajuda: [
        p("A alça no canto inferior direito estica o adesivo: de 128 a 480 pixels de largura e de 96 a 480 pixels de altura. O adesivo novo nasce com o tamanho padrão. Se o texto não cabe, o adesivo ganha rolagem."),
        p("Adesivos nunca se sobrepõem: sempre há uma folga entre eles. Ao colar ou soltar, o adesivo vai para o lugar livre mais perto; ao esticar, ele para quando encontra o vizinho. Se o painel não tem mais espaço, o quadro avisa “Não há espaço livre para o adesivo aqui.”. Para mudar um adesivo de lugar, basta arrastá-lo: a mudança grava na hora, sem janela, e só vale dentro da mesma coleção. Arrastar e esticar o adesivo, como arrastar uma peça, só funcionam com o zoom em 35% ou mais; abaixo disso o gesto move o quadro. Mover, esticar, editar e excluir é só de quem colou o adesivo (com a opção “Adesivos”) ou de quem administra a loja; para as outras pessoas o adesivo fica parado e abre em leitura."),
        p("O botão “−” recolhe o adesivo e ele vira uma etiqueta só com o nome. Recolher vale só para quem recolheu: é uma preferência da pessoa, e as outras continuam vendo o adesivo aberto."),
      ] },
    ],
  },
  {
    id: "mural-fotos-referencia",
    titulo: "Mural: fotos de referência",
    intro: [
      p("No alto de cada painel há uma área com as fotos de referência da subcoleção: as fotos dos próprios cards (aparecem sozinhas) e as que a equipe sobe. Clicar nessa área abre a janela “Fotos de referência — <painel>”, onde se arruma tudo de uma vez (com a ferramenta “Adesivo” ligada, o clique cola um adesivo em vez de abrir a janela)."),
      p("Ordenar, esconder, adicionar e excluir fotos pede a opção “Fotos de referência” e também poder editar o Planejamento de Produto ou o Desenvolvimento."),
    ],
    campos: [
      { campo: "ordenar", rotulo: "Ordenar as fotos", quando: "quem tem “Fotos de referência”", ajuda: [
        p("Arraste uma foto para mudar a ordem. No computador, arraste a própria foto (ou use o teclado). No tablet, arraste pela alça no canto da foto: o resto da lista rola com o dedo. A ordem vale para toda a equipe: quem abrir o Mural depois vê as fotos na ordem que você deixou."),
      ] },
      { campo: "esconder-excluir", rotulo: "Esconder, mostrar de novo e excluir", quando: "quem tem “Fotos de referência”", ajuda: [
        { tipo: "lista", itens: [
          "Foto que veio de um card tem o botão “Esconder do Mural”. O card continua com a foto no Planejamento; só o Mural deixa de mostrá-la. As escondidas ficam na lista “Escondidas (n)”, cada uma com “Mostrar de novo”.",
          "Foto subida pela equipe tem o botão “Excluir foto”. Ela fica na lista “A excluir ao salvar (n)”, com “Desfazer”, até o Salvar apagar de verdade.",
          "“Adicionar fotos” sobe imagens novas (o botão ou arrastar os arquivos para a janela; só JPG, PNG ou WebP). PDF e outros formatos são recusados, e também o arquivo que tem nome de imagem mas não é uma imagem de verdade (um “.png” estragado, por exemplo): a mensagem diz o nome do arquivo recusado. A foto nova tem o botão “Tirar”, para desistir antes de salvar.",
        ] },
        p("Tudo isso só grava no Salvar. Enquanto não salvar, a janela mostra “alterações não salvas”, Voltar pergunta “Descartar alterações?” e nada muda para as outras pessoas. As fotos novas são reduzidas para o quadro carregar rápido. Cada Salvar aceita até 50 fotos novas; se precisar de mais, salve e adicione o resto em seguida."),
      ] },
      { campo: "conflito-e-leitura", rotulo: "Duas pessoas ao mesmo tempo e quem só olha", ajuda: [
        p("Se outra pessoa arrumou o mesmo painel enquanto a janela estava aberta, o Salvar avisa, refaz a janela com o que ficou salvo e mantém as fotos novas que ainda não tinham sido gravadas. Nada é sobrescrito sem aviso."),
        p("Quem não tem a opção “Fotos de referência” abre a janela só para olhar, sem os botões de ordenar, esconder, excluir, adicionar e Salvar. Quem tem a opção mas não pode editar o Planejamento de Produto nem o Desenvolvimento também abre só para olhar, e a janela mostra um aviso no alto. Painel de subcoleção que não está cadastrada, e coleção só em texto, não têm essa área para arrumar."),
      ] },
    ],
  },
  {
    id: "mural-aparencia",
    titulo: "Mural: aparência das coleções",
    intro: [
      p("Cada faixa de coleção e cada painel de subcoleção pode ter a sua aparência: cor de fundo e fonte, tamanho e cor do título. É só enfeite para o quadro ficar fácil de reconhecer; não muda nada nos cards."),
      p("Mudar a aparência pede a opção “Aparência” e também poder editar o Planejamento de Produto ou o Desenvolvimento. Sem a opção, o pincel some; com a opção e sem poder editar nenhum dos dois, ele fica à vista, desligado, com um aviso."),
    ],
    campos: [
      { campo: "pincel", rotulo: "Mudar a aparência", quando: "quem tem “Aparência”", ajuda: [
        p("O pincel ao lado do título da faixa ou do painel abre a janela “Aparência — <nome>”. Ali se escolhe:"),
        { tipo: "lista", itens: [
          "a cor de fundo, numa paleta de 12 cores, ou “Outra cor” para qualquer outra;",
          "a cor do título, numa paleta de 8 cores;",
          "a fonte do título, entre 8 opções, das mais sóbrias às mais soltas;",
          "o tamanho do título: P, M, G ou GG.",
        ] },
        p("A prévia aparece na hora no próprio quadro, mas só grava no Salvar; se fechar a janela sem salvar, o quadro volta ao que estava. A janela fica ao lado do quadro e não escurece a tela: dá para clicar, aproximar e arrastar o quadro com ela aberta. Com mudança não salva, Voltar, o “×”, a tecla Esc, o menu, as abas e a troca do filtro de coleção perguntam “Descartar alterações?”. A aparência vale para toda a equipe: quem abrir o Mural depois vê as cores e a fonte que você escolheu."),
        p("A cor de fundo e a cor do título andam em par. Se escolher só uma, o sistema completa a outra sozinho (um título que contrasta com o fundo, ou um fundo branco para o título). Com as duas escolhidas, trocar uma não mexe na outra. “Padrão”, em qualquer uma das duas, volta as duas ao padrão."),
      ] },
      { campo: "contraste", rotulo: "Aviso de contraste", ajuda: [
        p("Se a cor do título é parecida com a do fundo, a janela avisa que o título pode ficar difícil de ler. O aviso é só uma ajuda: não impede de salvar."),
      ] },
      { campo: "duas-pessoas", rotulo: "Duas pessoas ao mesmo tempo", ajuda: [
        p("Se outra pessoa salvou a aparência do mesmo painel (ou da mesma faixa) enquanto a sua janela estava aberta, o seu Salvar não grava por cima sem avisar: aparece “Outra pessoa mudou esta aparência agora há pouco. Confira no quadro e salve de novo.” A janela continua aberta, com as suas escolhas. Confira o que a outra pessoa deixou e, se quiser mesmo as suas escolhas, clique em Salvar de novo: aí elas valem por cima."),
      ] },
      { campo: "voltar-ao-padrao", rotulo: "Voltar ao padrão", quando: "quem tem “Aparência”", ajuda: [
        p("“Voltar ao padrão” limpa as quatro escolhas (cor de fundo, cor do título, fonte e tamanho) e mostra no quadro o visual padrão do sistema, mesmo que antes houvesse uma aparência salva. Como tudo na janela, só vale de verdade depois do Salvar: se fechar sem salvar, a aparência que estava gravada continua. O botão fica apagado quando as escolhas já são o padrão."),
      ] },
    ],
  },
  {
    id: "mural-troca",
    titulo: "Mural: troca de lançamento",
    intro: [
      p("A troca de lançamento muda uma peça de bloco: de um lançamento para outro, de uma subcoleção para outra, de uma coleção para outra, ou para “Sem lançamento”. No Mural a troca é sempre um pedido: quem tem a permissão “Mover card para outro lançamento” escolhe o destino e escreve o motivo, e quem tem a permissão “Aprovar troca de lançamento” decide. São duas permissões separadas. Só quando o pedido é aprovado o card muda."),
    ],
    campos: [
      { campo: "pedir", rotulo: "Pedir a troca", quando: "quem tem “Mover card para outro lançamento”", ajuda: [
        { tipo: "passos", itens: [
          "Faça o gesto de arrastar a peça: no computador, clique na peça e mova o mouse um pouco (uns 5 pixels já contam); no tablet, é preciso segurar a peça com o dedo por uns instantes antes de arrastar, para não confundir com rolar o quadro.",
          "Solte a peça sobre o bloco do lançamento de destino. Abre a janela “Pedir troca de lançamento”, com o lugar de onde ela sai (De) e o de destino (Para).",
          "Escreva o “Motivo (obrigatório)” e clique em “Enviar pedido”.",
        ] },
        p("A peça também tem esse caminho no painel lateral, na área “Mover para outro lançamento”: escolha a coleção, a subcoleção e o lançamento, escreva o motivo e clique em “Pedir troca”. Enquanto o pedido espera, a peça fica com contorno amarelo; “Cancelar pedido” desfaz o pedido, e só quem pediu (ou quem administra a loja) pode cancelar."),
        p("Arrastar a peça só funciona com o zoom em 35% ou mais; abaixo disso o arrasto move o quadro. As bordas do quadro rolam sozinhas quando a peça é levada até elas."),
        p("Sem essa permissão, arrastar a peça não faz nada e a tela mostra um aviso; no painel da peça também não há “Pedir troca” nem “Cancelar pedido”. Ver ou editar o Mural não substitui a permissão."),
      ] },
      { campo: "destinos", rotulo: "Para onde dá para trocar", ajuda: [
        p("Os destinos são os lançamentos de qualquer subcoleção das coleções do filtro, o “Sem subcoleção” e o “Sem lançamento”. Soltar a peça num bloco de lançamento pede aquele lançamento; soltar sobre o painel de uma subcoleção, fora dos blocos, pede “Sem lançamento” naquela subcoleção; soltar sobre a faixa da coleção, fora dos painéis, pede “Sem subcoleção” e “Sem lançamento”. Escolher “Sem lançamento” tira da peça o lançamento e a data de lançamento. Coleção que só existe como texto, sem cadastro, não serve de destino."),
      ] },
      { campo: "quem-pode", rotulo: "Quais peças podem pedir", ajuda: [
        p("A peça lacrada pode pedir a troca: lacrar fecha a grade, e a troca não mexe na grade nem nas quantidades. A peça lançada não pode. Peça lançada é a que tem a marca de lançada ou a data de lançamento real preenchida; nela a tela avisa “Peça já lançada: não dá para trocar de lançamento.”."),
        { tipo: "lista", itens: [
          "Peça com pedido ainda esperando: “Esta peça já tem um pedido de troca esperando aprovação.” Cancele o pedido ou espere a decisão.",
        ] },
        p("A Integração só é conferida na hora de enviar o pedido (“Enviar pedido” na janela, ou “Pedir troca” no painel da peça): se a peça já foi enviada à Integração, o aviso “Esta peça já foi enviada à Integração. Desfaça o envio antes de pedir a troca.” aparece e o pedido não é criado. Na janela, ela continua aberta."),
      ] },
      { campo: "aprovacoes", rotulo: "Aba Aprovações", quando: "quem tem “Aprovar troca de lançamento”", ajuda: [
        p("A aba Aprovações separa os pedidos em Esperando, Aprovados e Recusados, cada um com a peça, o de → para, o motivo e quem pediu. Em Esperando há dois botões:"),
        { tipo: "lista", itens: [
          "“Aprovar a troca” pede uma confirmação (“Aprovar a troca de lançamento?”) e então muda o card: coleção, subcoleção e lançamento passam para os do destino, e a data de lançamento passa a ser a do destino. Se o destino não tem data, a peça fica com a que já tinha e a tela avisa. Card comprado leva junto o produto acabado ou importado dele.",
          "“Recusar” abre a janela “Recusar o pedido de troca”, que exige o “Motivo da recusa” e termina no botão “Recusar pedido”.",
        ] },
        p("Quem pediu pode aprovar o próprio pedido, se tiver as duas permissões (a de pedir e a de aprovar); a Auditoria registra que foi a mesma pessoa. Se o card mudou de lugar por outro caminho enquanto o pedido esperava (pelo Planejamento, pela edição em massa, pelo OTB ou pelo Importar), o pedido é cancelado sozinho. Esses outros caminhos não pedem aprovação."),
      ] },
      { campo: "resultado", rotulo: "Resultado do pedido e o botão Confirmar", ajuda: [
        p("Depois da decisão, a peça fica com contorno verde (aprovada) ou vermelho (recusada), e o painel dela mostra “Troca aprovada” ou “Troca recusada”, com o “Motivo da recusa”. O contorno só sai quando quem pediu (ou quem administra a loja) clica em “Confirmar”. Se a mesma pessoa pedir outra troca antes de confirmar, o resultado anterior é confirmado sozinho."),
        p("Quem não tem “Mover card para outro lançamento” vê os blocos e os contornos, mas não pede nem confirma; quem não tem “Aprovar troca de lançamento” não decide."),
      ] },
      { campo: "auditoria-troca", rotulo: "O que a Auditoria guarda", ajuda: [
        p("Cada pedido, cada decisão e cada confirmação ficam na Auditoria, com quem fez, quando, o motivo e o “de → para” (coleção, subcoleção e lançamento). Na troca para “Sem lançamento”, a linha “Lançamento” mostra o número de antes e “—” no lugar do novo."),
        p("As trocas também aparecem no “Histórico do produto” do card (item “Histórico” do menu ⋯ do card no Planejamento), na seção “Pedido de troca de lançamento” (no cabeçalho da linha e no filtro “Seção”), com o mesmo “de → para” campo a campo: coleção, subcoleção e lançamento."),
      ] },
    ],
  },
];

/** Telas do módulo Criação documentadas à mão. */
export const CRIACAO_CONTEUDO: ConteudoTelas = {
  criacao_planejamento: [...PLANEJAMENTO],
  criacao_mural: [...MURAL],
  criacao_plan_tecido: PLAN_TECIDO,
  criacao_produto_acabado: PRODUTO_ACABADO,
  criacao_produto_importado: PRODUTO_IMPORTADO,
  criacao_desenvolvimento: DESENVOLVIMENTO,
  criacao_armario: ARMARIO,
};
