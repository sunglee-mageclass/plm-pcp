// Conteúdo do Manual — módulo CRIAÇÃO (Estilo & Engenharia).
// Formato GUIA DE USO (como fazer, passo a passo, com o fio do processo): cada tela abre situando-se no FLUXO,
// traz um "Como usar esta tela" com passos numerados ({tipo:"passos"}) e, por fim, os campos como referência.
// Fiel aos componentes reais (src/routes/_authenticated/criacao.*.tsx, src/components/{planejamento,plan-tecido,
// produto-acabado,produto-importado,armario,desenvolvimento}), aos InfoHover do Sheet e às regras do CLAUDE.md.
import { p, type ConteudoTelas, type SecaoConteudoManual } from "./tipos";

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
          "Primeiro, com o produto em desenvolvimento, use “Enviar Ordem de Criação” (a barra de baixo lista “Para enviar, falta:” se houver pendência).",
          "Com a ficha completa, clique em “Enviar à Explosão”. Se faltar requisito, a barra mostra “Para enviar, falta:” com os itens clicáveis — complete e confirme.",
          "Enviado, os campos vindos do Desenvolvimento ficam travados (o botão “Editar” os destrava) e o produto segue para o PCP/corte.",
        ] },
      ] },
      { campo: "lancar", rotulo: "Como lançar o produto", ajuda: [
        { tipo: "passos", itens: [
          "Na seção Lançamento, preencha a Data de Lançamento.",
          "Garanta os requisitos: mão de obra aprovada e — nas lojas com Produção — o CQ liberado. O botão mostra “Para lançar, falta:” quando algo pendência.",
          "Clique no botão-foguete “Lançar”. O produto vai para a coluna final e passa a aparecer em Lançamentos.",
        ] },
      ] },
      { campo: "menu", rotulo: "Outras ações (menu ⋯)", ajuda: [
        p("No menu “⋯” do card: Duplicar (cria uma cópia ou nova versão), Importar dados (copia a ficha de outro produto como rascunho), Ficha Técnica (abre a impressão), Histórico (mostra o que mudou no produto e quem mexeu) e Cancelar Ordem (devolve o produto ao planejamento). Excluir fica no rodapé."),
      ] },
      { campo: "filtros", rotulo: "Como buscar e filtrar a lista", ajuda: [
        p("A lupa busca pelo nome ou pela REF. O botão “Filtros” reúne os recortes da lista: eles se somam, e marcar mais de uma opção no mesmo filtro mostra os produtos de qualquer uma delas. A sua escolha fica lembrada para a próxima vez."),
        { tipo: "lista", itens: [
          "Status: Em planejamento, Em desenvolvimento, Aprovado ou Reprovado. Produto sem status conta como “Em planejamento”.",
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
        p("A situação do produto no Planejamento, escolhida por você na lista: Em planejamento, Em desenvolvimento, Aprovado ou Reprovado. O produto novo nasce Em planejamento. Este campo não é a coluna do quadro — a etapa do quadro aparece no selo do card (e no filtro “Etapa do kanban”) e muda conforme o produto avança."),
        p("“Em desenvolvimento” e “Aprovado” liberam o “Enviar Ordem de Criação”; Em planejamento e Reprovado não liberam (a barra de baixo, em “Para enviar, falta:”, pede para definir o Status como Em desenvolvimento ou Aprovado). Ao enviar a Ordem, o produto passa a Em desenvolvimento; se já estava Aprovado, continua Aprovado. Só quem edita o Planejamento muda o Status."),
      ] },
      { campo: "lacrado", rotulo: "Lacrado", quando: "Sim ou Não", ajuda: [
        p("Sim ou Não: marca que o produto está lacrado — o sinal para o PCP começar. Nasce Não (a cópia feita por Duplicar também nasce Não). É só uma marca: não trava nada, não é requisito de nenhuma etapa do quadro e não impede enviar nem lançar o produto."),
        p("Como o Status, só quem edita o Planejamento muda o Lacrado. A lista do Planejamento e o quadro do Desenvolvimento têm o filtro “Lacrado”, e ele sai como coluna no Exportar dados."),
        p("Na lista do Planejamento e no quadro do Desenvolvimento, a borda em volta do card lacrado fica toda verde (lacrado vem depois de aprovado): faixa grossa à esquerda e fina nos outros lados; na lista do Planejamento ela substitui a faixa colorida do Status, que continua escrito no card. Ao parar o mouse sobre o card da lista, a dica também diz “Lacrado”."),
      ] },
      { campo: "estilista", rotulo: "Estilista", quando: "opcional", ajuda: [p("Quem desenhou o produto. Pode ficar em branco (“— Nenhum —”).")] },
      { campo: "origem", rotulo: "Origem", ajuda: [
        p("Define como o produto entra na loja: Interno (você fabrica), Revenda (compra pronto para revender) ou Importado. Começa em Interno."),
        p("Algumas origens podem aparecer travadas — por exemplo, Importado só existe se a loja tem o módulo, e trocar de origem depois que o produto já tem dados pode ser bloqueado. O “i” ao lado do campo explica o motivo quando isso acontece."),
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
        p("O Lançamento é sempre uma lista da loja, cadastrada em Cadastro › Atributos › Lançamentos: o produto guarda o número do lançamento e a tela mostra o nome configurado — renomear lá muda aqui sem mexer no produto. A Data de Lançamento não fica aqui — ela está na seção Lançamento."),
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
        p("Se faltar a sigla de uma cor ou de um tamanho, a linha correspondente fica bloqueada até a sigla ser cadastrada."),
      ] },
      { campo: "regerar_ref", rotulo: "Regerar REF", quando: "só produto interno", ajuda: [p("Recalcula a REF pelo Formato atual da loja (reaproveitando o número). É uma prévia no rascunho — a REF nova só é gravada quando você Salva. REF digitada à mão pede confirmação antes de ser trocada.")] },
    ],
  },
  {
    id: "bom",
    titulo: "Ficha de materiais (Tecidos, Aviamentos, Insumos e Grade)",
    intro: [p("O que o produto consome: tecidos (e forros/entretelas), aviamentos, insumos e a grade de quantidades por cor e tamanho. É a partir daqui que o custo e a necessidade de compra são calculados.")],
    campos: [
      { campo: "tecidos", rotulo: "Tecidos / Forros / Entretelas", ajuda: [p("Os tecidos do produto. Ao escolher um tecido, o card mostra o preço por metro e o estoque (físico e disponível) — disponível negativo (reservado maior que o físico) aparece em vermelho. O Tecido 1 é o principal: é dele que saem as cores do produto.")] },
      { campo: "aviamentos", rotulo: "Aviamentos", ajuda: [p("Os aviamentos do produto (zíperes, botões, linhas…), com o consumo de cada um.")] },
      { campo: "insumos", rotulo: "Insumos", ajuda: [p("Insumos como etiquetas e embalagens. Um insumo pode ser vinculado a um tamanho específico — nesse caso ele conta só nas peças daquele tamanho.")] },
      { campo: "grade", rotulo: "Grade", ajuda: [
        p("As quantidades por cor × tamanho. Em cada cor, o total é a soma dos tamanhos: o sistema não deixa o total ficar diferente da soma. A soma de todas as cores é a quantidade de peças do produto e alimenta o custo e a necessidade de tecido."),
        p("Com o “Cálculo automático pela proporção” ligado, ao digitar a Grade Total de uma cor o sistema reparte o total pelos tamanhos pela proporção, pelo “maior resto”: cada tamanho recebe a parte inteira da sua fatia e as peças que sobram vão, uma a uma, para os tamanhos de maior fração; em caso de empate entre frações, a peça vai para o primeiro tamanho. Exemplo: 74 peças na proporção 1-2-3-3-0-0 ficam 8 / 16 / 25 / 25 / 0 / 0, e a soma continua 74. Ao mudar a proporção, a linha da cor é refeita pela mesma conta e o total continua sendo a soma dos tamanhos."),
        p("É a mesma conta em toda tela que divide um total pela proporção: Planejamento, Plan. Tecido, CAD, Produto Acabado, Produto Importado e a divisão por % do Direcionamento. Por isso o número que você vê aqui é o mesmo que o Plan. Tecido mostra."),
      ] },
      { campo: "grade_avisos", rotulo: "Avisos da cor: “fora da proporção” e “não fecha”", ajuda: [
        p("“Fora da proporção” (âmbar) aparece ao lado do nome da cor quando os tamanhos foram digitados à mão e não seguem a proporção. É só um aviso: pode salvar, e o total é a soma (por exemplo, tamanhos 10 / 20 / 30 / 31 dão total 91 — o Plan. Tecido também mostra 91). Se o Plan. Tecido mudar o pç dessa cor, os tamanhos dela serão refeitos pela proporção."),
        p("“Não fecha” (vermelho) aparece quando o total da cor é diferente da soma dos tamanhos. O total tem de ser a soma: ajuste a Grade Total ou os tamanhos antes de salvar; se uma cor que não fecha chegar ao Salvar, ele é recusado e diz qual cor e os dois números."),
        p("Em cor distribuída por loja, o aviso “fora da proporção” só aparece quando alguma célula da distribuição foi corrigida à mão — a soma das lojas arredonda por loja e isso, sozinho, não é erro."),
      ] },
      { campo: "grade_cor_nova", rotulo: "Cor nova, cor sem grade e cores depois de um buraco", ajuda: [
        p("Uma cor que ainda não tem linha de grade abre vazia (0 / 0): o sistema não copia a grade de outra cor para ela. Já a cor que você acrescenta agora, nesta tela, acompanha a grade da 1ª cor enquanto você não editar a linha dela; ao digitar na linha dessa cor, ela passa a ser só sua e para de acompanhar."),
        p("Todas as cores do Tecido 1 aparecem na grade, mesmo que a numeração pule um número (por exemplo, cores 1 a 7 e 9): nenhuma cor fica escondida."),
      ] },
      { campo: "grade_por_fase", rotulo: "Grade por fase (Programada · CAD · PCP · CQ)", ajuda: [
        p("A Programada é a meta oficial, congelada quando a Ordem de Criação foi enviada — mudar a grade planejada depois não altera a Programada. As outras colunas mostram a grade em cada etapa: CAD (planejada no corte), PCP (cortada) e CQ (real, recebida menos defeito). A fase que diferir da Programada fica em destaque."),
        p("A Programada nunca some: salvar a grade pelo Planejamento, pelo Plan. Tecido, pelo CAD ou pelo produto de revenda não a apaga. Se o produto só ganha a primeira grade com peças depois de a Ordem de Criação ter sido enviada, a Programada é guardada nesse momento."),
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
      { campo: "custos", rotulo: "Custos (estimado e real)", ajuda: [p("O custo do produto, calculado pelo sistema: materiais + mão de obra. Enquanto o produto não é cortado, vale o estimado; depois, o real. Ver custos e preços é uma permissão — quem não a tem vê “—” no lugar dos valores.")] },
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
    ],
    componente: "requisitos-fases",
  },
  {
    id: "anexos",
    titulo: "Anexos e Shooting",
    intro: [p("Os arquivos do produto: croqui, desenho técnico, foto do modelo e ficha de medida. Alguns podem ser requisitos de fase, conforme a loja configurar. Aqui também ficam a foto por cor (vitrine do Armário) e o shooting por cor: marcar a foto feita e a data de shooting de cada cor.")],
  },
  {
    id: "lancamento",
    titulo: "Lançamento",
    intro: [p("A etapa final: definir a data e lançar o produto.")],
    campos: [
      { campo: "data_lancamento", rotulo: "Data de Lançamento", ajuda: [p("A data em que o produto é lançado. Preencha antes de lançar.")] },
      { campo: "lancar", rotulo: "Lançar / Cancelar Lançamento", ajuda: [p("O botão-foguete lança o produto. Para lançar, é preciso ter a Data de Lançamento, a mão de obra aprovada e — nas lojas que usam Produção — o CQ liberado. Se faltar algo, o botão mostra “Para lançar, falta:” com a lista. Lançado, o produto vai para a coluna final e aparece em Lançamentos.")] },
    ],
  },
  {
    id: "acoes",
    titulo: "Ações do card (rodapé e menu ⋯)",
    intro: [p("As ações que não são campos, na barra de baixo e no menu “⋯”.")],
    campos: [
      { campo: "enviar_explosao", rotulo: "Enviar à Explosão", ajuda: [p("Envia o produto para o corte/estoque. A partir daí, os campos vindos do Desenvolvimento ficam travados (o botão “Editar” os destrava de novo). Se faltar algum requisito, o “i” ao lado mostra o que falta.")] },
      { campo: "menu_mais", rotulo: "Menu ⋯ (Duplicar · Importar dados · Ficha Técnica · Histórico · Cancelar Ordem)", ajuda: [p("Duplicar cria uma cópia (ou nova versão) do produto; Importar dados copia a ficha de outro produto como rascunho; Ficha Técnica abre a impressão; Histórico abre a linha do tempo do produto (veja “Histórico do card”, logo abaixo); Cancelar Ordem devolve o produto ao planejamento.")] },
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
      { campo: "excluir", rotulo: "Excluir", ajuda: [p("Apaga o produto. Fica travado se o produto é integrável ou integrado — nesse caso é preciso desfazer a integração antes (ação do super admin).")] },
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
          "O total por cor preenche a quantidade de peças do card; o resumo também aparece no Direcionamento. Um card lançado, na Explosão ou com o custo fechado abre o dialog só para leitura.",
        ] },
      ] },
      { campo: "replicar-passos", rotulo: "Como replicar cards para outra coleção", ajuda: [
        { tipo: "passos", itens: [
          "No canvas, selecione um ou mais cards internos (já materializados) e clique em “Replicar” na barra de seleção.",
          "Escolha a Coleção e a Subcoleção de destino.",
          "Confirme em “Replicar (N)”. A cópia leva tecido, forro, grade, variantes, foto, consumo, medidas, NCM e “Tamanho em”, MANTÉM a mesma REF e nasce como nova versão do original; Título e Preço anterior nascem no automático. Cor com 0 pç (“não usada”) não vai para o novo card.",
        ] },
      ] },
      { campo: "salvar-passos", rotulo: "Como salvar (um Salvar só)", ajuda: [
        { tipo: "passos", itens: [
          "Edite à vontade: as peças por cor, a proporção, o forro e o Tecido 2, a distribuição por loja. Nada é gravado até você clicar em “Salvar”.",
          "Clique em “Salvar”. O Salvar grava o plano e os cards juntos, numa gravação só — tudo ou nada: se algum card der erro (por exemplo, uma grade que não fecha), nada é gravado e o seu rascunho continua na tela. Não existe um segundo passo para gravar nos cards.",
          "Card lançado, na Explosão ou com o custo fechado fica só leitura (a faixa “Só leitura” no card diz o motivo). O Salvar passa por ele sem dar erro: aparece um aviso neutro (“Só leitura, não gravado no card”) e o plano desse card volta a ser o do card.",
          "Se todas as cores de um card ficarem com 0 peças, o sistema pergunta antes (“Tirar todas as cores do card?”). Nada foi salvo ainda: “Cancelar” volta para a edição e “Salvar mesmo assim” tira as cores do card.",
          "Depois de salvar, um aviso lista o que o sistema refez pela proporção, com o nome do card e da cor: “Grade feita à mão no Planejamento refeita pela proporção: VESTIDO X · AZUL (era 10/20/30/31, agora 10/20/30/30)” e “Distribuição por loja refeita: …” — cada distribuição refeita diz o card e a cor.",
        ] },
      ] },
      { campo: "grade-cor", rotulo: "Peças por cor, proporção e cor não usada", ajuda: [
        p("O Tecido 1 é o tecido de número 1 da ficha de materiais do produto: é dele que saem as cores do card, o pç (peças) e os tamanhos de cada cor."),
        p("Quando você muda o pç de uma cor, ou muda a proporção do card, o sistema refaz os tamanhos pela proporção na hora, e o total da cor é sempre a soma dos tamanhos. A conta é a do “maior resto”: cada tamanho recebe a parte inteira da sua fatia e as peças que sobram vão para os tamanhos de maior fração (em caso de empate, para o primeiro tamanho); por exemplo, 74 peças na proporção 1-2-3-3-0-0 ficam 8 / 16 / 25 / 25 / 0 / 0. Digitar de novo o mesmo pç não refaz nada."),
        p("Se os tamanhos de uma cor foram digitados à mão no Planejamento e não seguem a proporção, o card mostra um triângulo âmbar “fora da proporção” ao lado do pç dela. Pode salvar; mas, se você mudar o pç (ou a proporção) dessa cor aqui, os tamanhos são refeitos pela proporção — e o aviso depois do Salvar diz quais."),
        p("Cor com 0 peças (0 pç) é uma cor “não usada”: fica na vaga, esmaecida e editável, mas não vai para o card — digite um pç maior que 0 para trazê-la de volta. O “x” faz o mesmo e ainda a esconde da lista. Quando uma cor deixa o card, as cores seguintes são renumeradas e a grade acompanha cada cor."),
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
      { campo: "necessidade", rotulo: "Necessidade (PLAN)", ajuda: [p("Quanto de tecido os produtos da coleção consomem, por cor. É calculada a partir da ficha de materiais e da grade de cada produto. Produto reprovado sai da necessidade; o que já foi enviado ao corte continua contando.")] },
      { campo: "estoque", rotulo: "Estoque (EST) e a chegar", ajuda: [p("O que você já tem do tecido: o físico disponível mais o que está a chegar pelas OCs. A reserva de outras coleções que usam o mesmo tecido é descontada — por isso o EST pode ficar menor do que o físico puro.")] },
      { campo: "ocs", rotulo: "OCs vinculadas", ajuda: [p("As ordens de compra ligadas à coleção abatem a necessidade. Você pode ver a situação por OC — como a demanda se reparte entre as OCs vinculadas, na mesma ordem em que o corte as consome.")] },
      { campo: "comprar", rotulo: "A comprar (COMPR)", ajuda: [p("Quanto falta comprar = o que não está coberto por estoque nem por OC. É daqui que sai o botão de fazer o pedido do que falta.")] },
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
        p("Se o total ou os tamanhos de uma cor que já está distribuída por loja mudam (por exemplo, no Planejamento), o sistema refaz a distribuição dela sozinho, mantendo a parte de cada loja: AZUL 100 pç distribuída 60 / 40 entre duas lojas, mudada para 120 pç, passa a 72 / 48; dentro de cada loja, os tamanhos seguem a proporção. A conta é a do “maior resto”, a mesma do resto do sistema."),
        p("Depois do Salvar, o aviso “Distribuição por loja refeita” diz o card e a cor — é a distribuição refeita. Uma célula que você tinha corrigido à mão nessa cor se perde. Já digitar a Base de uma loja cancela esse refazer automático para aquela loja: a distribuição dela deixa de acompanhar o total da cor e a Base que você digitou passa a valer, como antes."),
        p("Na cor distribuída, o triângulo âmbar “fora da proporção” só aparece se alguma célula foi corrigida à mão."),
      ] },
      { campo: "atende_a", rotulo: "Forro e Tecido 2: “Atende a”", quando: "com a Distribuição por produto ligada", ajuda: [
        p("O forro e o Tecido 2 não têm tamanhos próprios: o pç de cada cor deles é a soma das cores do Tecido 1 que ela atende, e acompanha sozinho quando o pç de uma cor do Tecido 1 muda (aqui ou no Planejamento), sem nenhum aviso para salvar de novo. Em “Atende a” você escolhe quais cores do Tecido 1 aquela cor atende; no automático, ela atende as cores de mesma cor base."),
        p("Se a cor do Tecido 1 que o forro atendia saiu do card (por exemplo, ficou com 0 peças), a lista dele vira manual: escolha à mão em “Atende a” quais cores ele atende. Ele não se liga sozinho a uma cor nova da mesma cor base."),
      ] },
    ],
  },
  {
    id: "replicar",
    titulo: "Replicar card(s)",
    intro: [p("A partir da seleção de cards no canvas, replica um ou mais produtos internos para outra coleção/subcoleção: copia tecido, forro, grade, variantes, foto, consumo, medidas, NCM e “Tamanho em”, MANTÉM a mesma REF e cria uma nova versão do original. Título e Preço anterior NÃO são copiados — a cópia nasce com os dois no automático. Linhas de cor com 0 pç (“não usada”) não vão para o novo card: a cópia leva só as cores com peças.")],
  },
];

const PRODUTO_ACABADO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Planejar o que você compra pronto",
    intro: [
      p("O Produto Acabado (Revenda) é onde você planeja produtos que compra PRONTOS de um fornecedor para revender — você não fabrica. O planejamento é por coleção e subcoleção, num canvas de cards, igual ao Plan. Tecido."),
      p("Quando aparece: é um módulo opcional — a tela só existe quando a loja tem os módulos Produto Acabado E OTB ligados. Com qualquer um desligado, o Produto Acabado não aparece no menu."),
      p("No fio do processo: cada produto de revenda ganha um card espelho no Planejamento, então ele também aparece no quadro de produtos e segue o fluxo de cores, grade e lançamento. A compra vira uma Ordem de Compra de Produto Acabado; ao receber, o produto entra no CQ/Direcionamento como qualquer outro."),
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
    ],
  },
  {
    id: "variantes-grade",
    titulo: "Variantes e grade",
    intro: [p("As cores do produto e a proporção da grade (quantas peças por cor e tamanho). É a base da quantidade e do pedido.")],
    campos: [
      { campo: "variantes", rotulo: "Variantes (cores)", ajuda: [p("As cores do produto comprado. Cada variante pode ter cor base e cor apelido.")] },
      { campo: "grade_proporcao", rotulo: "Proporção da grade · Quantidade total", ajuda: [p("A proporção por tamanho e a quantidade total. O sistema distribui a quantidade pelos tamanhos pela proporção informada, pelo “maior resto”: cada tamanho recebe a parte inteira da sua fatia e as peças que sobram vão para os tamanhos de maior fração (em caso de empate, para o primeiro tamanho). A soma dos tamanhos é sempre a quantidade total.")] },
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
    ],
  },
  {
    id: "variantes-grade",
    titulo: "Variantes e grade",
    intro: [p("As cores e a proporção da grade do produto importado.")],
    campos: [
      { campo: "variantes", rotulo: "Variantes (cores)", ajuda: [p("As cores do produto, cada uma com cor base e cor apelido.")] },
      { campo: "grade_proporcao", rotulo: "Proporção da grade · Quantidade total", ajuda: [p("A proporção por tamanho e a quantidade total; o sistema reparte a quantidade pelos tamanhos pelo “maior resto”: cada tamanho recebe a parte inteira da sua fatia e as peças que sobram vão para os tamanhos de maior fração (em caso de empate, para o primeiro tamanho). A soma dos tamanhos é sempre a quantidade total.")] },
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
        p("O botão “Filtros” recorta o quadro; os recortes se somam e ficam lembrados para a próxima vez. Cuidado com os dois “status”: o filtro “Status” é a coluna do quadro (a etapa do desenvolvimento), e o filtro “Status (Planejamento)” é o Status do Sheet — Em planejamento, Em desenvolvimento, Aprovado ou Reprovado. Produto sem status conta como “Em planejamento”."),
        p("Também há o filtro “Lacrado” (Sim ou Não) e o filtro “Molde” (os moldes já digitados nos produtos; o produto sem molde não aparece quando você escolhe um molde). Os três ficam logo depois do filtro “Explosão”."),
      ] },
    ],
  },
  {
    id: "fases-kanban",
    titulo: "Fases do kanban (o que falta para avançar)",
    intro: [
      p("As fases que a sua loja usa e o que cada uma exige — configurado em Config da Loja. Para cada coluna do quadro, a lista abaixo mostra os requisitos de entrada que a loja escolheu; uma coluna sem requisito é movida à mão."),
    ],
    componente: "requisitos-fases",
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
      { campo: "variantes", rotulo: "Variantes disponíveis", ajuda: [p("O painel “Adicionar variantes” lista as variantes (produto × cor) de qualquer coleção da loja, com busca e filtros, para você arrastar para a grade. Uma variante cuja cor foi removida do cadastro aparece marcada em âmbar; um produto sem cor cadastrada aparece como “Em desenvolvimento” e não pode ser adicionado.")] },
      { campo: "grade", rotulo: "Grade · Colunas", ajuda: [p("A grade ordenada da vitrine. Arraste um item para outra posição para reordenar; o campo “Colunas” muda em quantas colunas a grade se dispõe (só a disposição, não a ordem). Salvar grava a ordem e o formato.")] },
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

/** Telas do módulo Criação documentadas à mão. */
export const CRIACAO_CONTEUDO: ConteudoTelas = {
  criacao_planejamento: PLANEJAMENTO,
  criacao_plan_tecido: PLAN_TECIDO,
  criacao_produto_acabado: PRODUTO_ACABADO,
  criacao_produto_importado: PRODUTO_IMPORTADO,
  criacao_desenvolvimento: DESENVOLVIMENTO,
  criacao_armario: ARMARIO,
};
