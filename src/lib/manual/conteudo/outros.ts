// Conteúdo do Manual — OTB, Integração, Exportar, Importar e Auditoria.
import { p, type ConteudoTelas, type SecaoConteudoManual } from "./tipos";

const OTB: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "O orçamento antes de planejar",
    intro: [
      p("O OTB (Open To Buy) é o orçamento da coleção, montado ANTES do Planejamento: aqui você decide quanto pretende comprar ou produzir numa coleção — por subcoleção, por lançamento e por categoria — e só depois, no Planejamento, cria os produtos mirando esse alvo. Pense no OTB como a META e no Planejamento como a execução dela."),
      p("O plano é um ALVO FIXO: depois de confirmado, você cria, edita e exclui produtos no Planejamento livremente, e o OTB não se mexe sozinho. Ele só conta quantos cards já viraram realidade (o Realizado) e avisa quando você passa do combinado."),
      p("Há dois jeitos de montar uma coleção, escolhidos na hora de criar: por Orçamento (quantidade por lançamento e categoria) ou por Poder de Venda (metas de venda por linha, de cima para baixo). É um módulo opcional — depende de a loja ter o OTB ligado. Só quem tem permissão de editar o OTB consegue gravar."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como montar o orçamento de uma coleção",
    intro: [
      p("O caminho é: criar a coleção escolhendo o tipo, lançar as quantidades (ou as metas), e Confirmar para fechar o plano. Depois é só acompanhar o Planejado × Realizado."),
    ],
    campos: [
      { campo: "criar", rotulo: "Criar a coleção e escolher o tipo", ajuda: [
        { tipo: "passos", itens: [
          "Na lista de coleções, clique em “Nova coleção”.",
          "No diálogo “Como você quer montar esta coleção?”, escolha “Por Orçamento” (subcoleções, lançamentos e categorias) ou “Por Poder de Venda” (herda um Padrão do mix e mira a meta de venda).",
          "O editor da coleção se abre no tipo escolhido.",
        ] },
      ] },
      { campo: "orcamento", rotulo: "Montar por Orçamento", ajuda: [
        { tipo: "passos", itens: [
          "Preencha a identidade: “Nome de Coleção”, “Ano”, “Mês” e o “Orçamento” (valor de custo-alvo).",
          "Clique em “Subcoleção” para dividir a coleção (ex.: “Praia”, “Festa”) — ou deixe sem subcoleção e informe os modelos pelos lançamentos da coleção.",
          "Em cada subcoleção, informe a quantidade de peças por lançamento (até 5 por subcoleção; cada um aparece com o nome configurado em Cadastro › Atributos › Lançamentos). A soma dos lançamentos é o total planejado.",
          "Se quiser detalhar, clique no botão ao lado da quantidade do lançamento para abrir “Categorias da semana”, reparta a quantidade entre as categorias (a soma tem de fechar com a do lançamento) e clique em “Aplicar”. A distribuição pode ser parcial — o resto vira produtos sem categoria.",
          "Use o bloco “Não classificados” para selecionar cards sem subcoleção/lançamento e dar um destino de uma vez em “Atribuir”.",
          "Clique em “Salvar”.",
        ] },
      ] },
      { campo: "poder-venda", rotulo: "Montar por Poder de Venda", ajuda: [
        { tipo: "passos", itens: [
          "Antes, monte um “Padrão do mix” (botão na lista): por linha, defina o número de modelos, se é “à parte”, a profundidade de cor e a faixa de preço.",
          "Ao criar a coleção por Poder de Venda, ela herda esse padrão e distribui o número de modelos pelas subcoleções.",
          "Na árvore “Subcoleção ▸ Linha × Lançamento”, ajuste as quantidades e os atributos (profundidade, cores, preço) em cada lançamento (até 5 por subcoleção, com o nome configurado em Atributos) — tudo editável em cima do padrão.",
          "Defina a data de lançamento por semana (ou escolha a data e o sistema devolve a semana).",
          "Acompanhe o poder de venda e o “mix % real vs meta” enquanto edita, e Salve.",
        ] },
      ] },
      { campo: "confirmar", rotulo: "Confirmar e acompanhar", ajuda: [
        { tipo: "passos", itens: [
          "Clique em “Confirmar” para fechar o plano — a coleção passa de Rascunho a Confirmada.",
          "Confirmar NÃO cria, edita nem apaga nenhum produto: o plano vira só o alvo e o Planejamento segue livre.",
          "A partir daí, acompanhe o Realizado (contagem viva de cards) e os avisos de divergência quando passar do planejado.",
        ] },
      ] },
    ],
  },
  {
    id: "lista",
    titulo: "Lista de coleções",
    intro: [p("A tela de entrada: os cards das coleções planejadas, com busca, filtros e os botões para criar ou importar coleções.")],
    campos: [
      { campo: "busca", rotulo: "Buscar coleção ou subcoleção", ajuda: [p("Encontra pelo nome da coleção OU de uma subcoleção dentro dela.")] },
      { campo: "filtros", rotulo: "Ano · Mês", ajuda: [p("Reduzem a lista ao período que você quer ver.")] },
      { campo: "nova_colecao", rotulo: "Nova coleção", ajuda: [p("Cria uma coleção. Antes de abrir o editor, você escolhe o TIPO: Por Orçamento ou Por Poder de Venda — é essa escolha que define como a coleção é montada.")] },
      { campo: "importar", rotulo: "Importar coleções existentes", ajuda: [p("Traz para o OTB coleções que já existem na loja (pelos nomes já usados nos produtos), para você passar a planejá-las aqui.")] },
      { campo: "status_card", rotulo: "Rascunho · Confirmada", ajuda: [p("O selo do card mostra a situação da coleção: Rascunho enquanto você monta, Confirmada depois de fechar o plano. Confirmar não cria nem apaga produtos — só marca o plano como fechado.")] },
    ],
  },
  {
    id: "orcamento",
    titulo: "Coleção por Orçamento",
    intro: [p("No editor, a coleção se abre em subcoleções, cada uma com lançamentos e quantidades. É a conta de quantas peças você pretende por período.")],
    campos: [
      { campo: "identidade", rotulo: "Nome da coleção · Ano · Mês", ajuda: [p("A identidade da coleção no calendário comercial.")] },
      { campo: "subcolecoes", rotulo: "Subcoleções", quando: "opcional", ajuda: [p("Dividem a coleção (ex.: “Praia”, “Festa”). Sem subcoleção, você informa os modelos pelo lançamento da coleção; clique em “Subcoleção” para dividir.")] },
      { campo: "semanas", rotulo: "Lançamentos × quantidade", ajuda: [
        p("Por subcoleção, a quantidade planejada em cada lançamento (até 5 por subcoleção). A soma dos lançamentos é o total planejado daquela subcoleção."),
        p("Cada lançamento aparece com o nome configurado em Cadastro › Atributos › Lançamentos, e no OTB o nome segue a POSIÇÃO: o 1º lançamento da subcoleção mostra o nome do lançamento nº 1 da lista, o 2º o do nº 2, e assim por diante. Ao remover um lançamento do meio, os seguintes sobem e passam a mostrar o nome da posição nova."),
      ] },
      { campo: "categorias_semana", rotulo: "Categorias da semana", quando: "opcional", ajuda: [
        p("O botão ao lado da quantidade da semana abre a distribuição por categoria: quanto daquela semana vai para cada categoria. A soma das categorias tem de fechar com a quantidade da semana."),
        p("A distribuição pode ser PARCIAL: o que você não classificar vira o “resto”, que gera produtos sem categoria."),
      ] },
      { campo: "nao_classificados", rotulo: "Não classificados", ajuda: [p("Um bloco com os produtos que ainda não têm subcoleção/lançamento definidos. Você pode selecioná-los e atribuir um destino de uma vez pelo botão “Atribuir”.")] },
    ],
  },
  {
    id: "poder-venda",
    titulo: "Coleção por Poder de Venda",
    intro: [p("O caminho de cima para baixo: você parte de um “Padrão do mix” (quantos modelos por linha, profundidade de cor, faixa de preço) e o sistema distribui as metas pelas subcoleções e lançamentos, sempre editável.")],
    campos: [
      { campo: "padrao_mix", rotulo: "Padrão do mix", ajuda: [p("Um modelo reutilizável da loja: por linha, o número de modelos, se a linha é “à parte” (ex.: Acessórios), a profundidade de cor e a faixa de preço. O markup vem do cadastro da Linha — ele não é copiado. Cada linha entra uma vez só no padrão.")] },
      { campo: "arvore_pv", rotulo: "Subcoleção ▸ Linha × Lançamento", ajuda: [p("A árvore editável: por linha de cada subcoleção, os atributos (profundidade, cores, preço) e as quantidades em cada lançamento (até 5 por subcoleção; o nome mostrado segue a posição, como no orçamento). O número de modelos do padrão é distribuído entre as subcoleções e repartido nos lançamentos.")] },
      { campo: "a_parte", rotulo: "À parte (por linha)", ajuda: [p("Uma linha “à parte” conta 100% sozinha (não entra no mix das demais, que somam 100% entre si). É editável por linha na coleção.")] },
      { campo: "datas_semana", rotulo: "Data de lançamento por semana", ajuda: [p("Cada semana da subcoleção tem a sua data (seg–dom do mês/ano, derivada e editável). É de mão dupla: definir a data devolve a semana. Uma subcoleção nova nasce sem semanas selecionadas.")] },
      { campo: "poder_venda", rotulo: "Poder de venda · mix % real vs meta", ajuda: [p("O poder de venda é a soma, por linha, de preço médio × profundidade de cor × quantidade. O indicador “mix % real vs meta” compara a distribuição que você montou com a meta, respeitando as linhas à parte.")] },
    ],
  },
  {
    id: "realizado",
    titulo: "Planejado × Realizado",
    intro: [p("Depois de confirmada, a coleção vira um alvo fixo. O OTB conta ao vivo quantos cards já existem no Planejamento e compara com o plano.")],
    campos: [
      { campo: "realizado", rotulo: "Realizado", ajuda: [p("A contagem viva de cards que caem em cada parte do plano (coleção, subcoleção, categoria ou linha). Criar, editar ou excluir produtos no Planejamento atualiza esses números.")] },
      { campo: "divergencia", rotulo: "Divergência (passou do plano)", ajuda: [p("Quando o Realizado ultrapassa o planejado na coleção, a linha fica vermelha e o ícone do OTB na barra lateral ganha um aviso; partes internas estouradas aparecem em âmbar. É só aviso — nada é bloqueado.")] },
    ],
  },
  {
    id: "confirmar",
    titulo: "Confirmar coleção",
    intro: [p("Fechar o plano. Confirmar marca a coleção como Confirmada — e NÃO cria, edita nem apaga nenhum produto. A partir daí o plano é o alvo; o Planejamento segue livre.")],
  },
];

const INTEGRACAO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Para que serve",
    intro: [
      p("A Integração organiza os produtos que o programa externo (ERP ou e-commerce) vai ler pela API: você escolhe quais produtos estão prontos, confere os dados e marca-os para serem entregues. É assim que a loja controla o que sai para a loja virtual, sem que nada vaze por engano."),
      p("A tela é feita de abas. Produtos e Log ficam para o admin da loja (com a permissão de Integração dada pelo super admin); Campos da API, API e Manual da API são só do super admin. Cada produto caminha por três situações: não integrável → integrável → integrado."),
      p("Esta tela é usada no computador — no celular ela não aparece. Há uma aba “Manual da API” AQUI DENTRO, com a documentação técnica da API (endereços, parâmetros, exemplos); este Manual geral explica a tela, não repete aquela documentação."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como marcar um produto como integrável",
    intro: [
      p("A ação do dia a dia mora na aba Produtos: você confere a lista, acha o que está pronto e o marca para a API. As demais abas (Campos da API, API, Log) são do super admin e preparam/acompanham a integração."),
    ],
    campos: [
      { campo: "marcar", rotulo: "Deixar um produto integrável", ajuda: [
        { tipo: "passos", itens: [
          "Abra a aba “Produtos”. A lista carrega os produtos da loja com a Situação, o Estado e a Versão de cada um (ela abre em “Não integrados”).",
          "Use o filtro por Estado para achar os prontos: “Faltam dados” (vermelho — falta algum campo marcado, o produto ainda não pode ser marcado), “Pronto para integrar” (âmbar — completo), “Integrável” e “Integrado”.",
          "Se faltar algum dado, edite as células da linha (é rascunho) e clique em “Salvar” — só depois de salvo e completo o produto fica “Pronto para integrar”.",
          "Ligue o interruptor da coluna “Integrável” na linha (ou marque vários e use “Integrar selecionados”). Confirme no diálogo “Integrar produtos”, em “Tenho certeza — integrar”.",
          "Uma vez integrável, os campos marcados ficam TRAVADOS nas outras telas (Planejamento, cards, Plan. Tecido), para não divergir do que foi liberado. Ele fica à espera de a API o ler.",
          "Para desfazer enquanto ainda está Integrável, desligue o interruptor “Integrável” e confirme em “Voltar para não integrável”. De Integrado só o super admin volta, pelo “⋯” da linha → “Desfazer integração” (com um motivo obrigatório).",
        ] },
      ] },
      { campo: "entregar", rotulo: "Entregar à mão com Gerar JSON", ajuda: [
        { tipo: "passos", itens: [
          "Quando a entrega é manual (em vez de a API buscar), selecione os produtos e clique em “Gerar JSON” na barra de seleção.",
          "Confirme em “Tenho certeza — gerar JSON”: abre a janela “JSON gerado” com o conteúdo.",
          "Use “Copiar” ou “Baixar arquivo (.json)”. Gerar o JSON conta como a integração — os Integráveis passam a Integrado.",
          "A aba “Log” registra quem integrou, voltou ou desfez (e os reprocessos do sistema) para acompanhar.",
        ] },
      ] },
    ],
  },
  {
    id: "estados",
    titulo: "As três situações do produto",
    intro: [p("O ciclo que todo produto percorre antes de aparecer no programa externo. Mudar entre eles é a ação principal da aba Produtos.")],
    campos: [
      { campo: "nao_integravel", rotulo: "Não integrável", ajuda: [p("O produto ainda não foi liberado. Pode estar “Faltam dados” (vermelho — falta algum campo marcado) ou “Pronto para integrar” (âmbar — completo, só falta ligar o interruptor “Integrável”).")] },
      { campo: "integravel", rotulo: "Integrável", ajuda: [p("Você ligou o interruptor “Integrável”: o produto está liberado e à espera de que a API o leia. Nesse estado, os campos marcados ficam TRAVADOS nas telas (Planejamento, cards, Plan. Tecido) para não divergir do que foi liberado.")] },
      { campo: "integrado", rotulo: "Integrado", ajuda: [p("A API já confirmou a entrega do produto. Para voltar atrás a partir de Integrado, só o super admin desfaz (com um motivo); de Integrável, você consegue “Voltar”.")] },
    ],
  },
  {
    id: "produtos",
    titulo: "Aba Produtos",
    intro: [p("A lista de produtos da loja com o estado de cada um e as ações para editar, integrar e voltar. É a mão dupla da Integração: editar aqui também reflete no card do produto. Edições são rascunho até o “Salvar” do rodapé.")],
    campos: [
      { campo: "tabela", rotulo: "Tabela · Situação · Estado · Versão", ajuda: [p("A lista é ordenável por coluna e filtrável por Situação (não integrados / integrados / todos), por Estado (faltam dados / pronto / integrável / integrado) e por Versão. Há busca por Nome ou REF.")] },
      { campo: "marcar", rotulo: "Interruptor “Integrável”", ajuda: [p("Na coluna “Integrável” de cada linha, o interruptor leva um produto “Pronto para integrar” para Integrável (ou marque vários e use “Integrar selecionados”); confirma-se no diálogo “Integrar produtos”. É o que libera o produto para a API. Enquanto faltam dados, o interruptor fica desabilitado.")] },
      { campo: "voltar", rotulo: "Voltar · Desfazer integração", ajuda: [p("Desligar o interruptor “Integrável” devolve um produto Integrável para não integrável (destrava os campos). De Integrado só o super admin volta, pelo “⋯” da linha → “Desfazer integração”, com um motivo.")] },
      { campo: "gerar_json", rotulo: "Gerar JSON (entrega manual)", ajuda: [p("Para quem entrega o arquivo à mão em vez de a API buscar: na barra de seleção, gera um arquivo .json com os produtos selecionados, para baixar ou copiar. Gerar o arquivo conta como a integração (os Integráveis passam a Integrado).")] },
    ],
  },
  {
    id: "campos",
    titulo: "Aba Campos da API",
    intro: [p("Só super admin. Define QUAIS campos a API entrega e quais deles travam o produto quando ele vira integrável. A escolha vale para toda a loja.")],
    campos: [
      { campo: "layout", rotulo: "Lista de campos", ajuda: [p("Os campos na ordem fixa em que saem na API. Marcar/desmarcar um campo do núcleo pede confirmação, e Salvar pede “Confirmar mudança”. Campo não marcado não trava nem é entregue.")] },
      { campo: "foto", rotulo: "Foto", ajuda: [
        p("A foto que a API entrega, e que o Gerar JSON leva, é só a foto do modelo. É a foto da loja virtual."),
        p("O croqui, o desenho técnico e a foto de referência não saem pela Integração, mesmo quando o sistema os mostra nas telas e nas impressões."),
      ] },
    ],
  },
  {
    id: "api",
    titulo: "Aba API",
    intro: [p("Só super admin. As chaves de acesso e as configurações da API: por onde o programa externo se autentica e lê os produtos.")],
    campos: [
      { campo: "codigo_loja", rotulo: "Código da loja", ajuda: [p("O código (parâmetro “loja”) que toda chamada da API precisa informar. Tem botão para Copiar e um exemplo de chamada pronto.")] },
      { campo: "chaves", rotulo: "Chaves · Nova chave", ajuda: [p("As chaves de acesso (Bearer) que a API exige. Você cria uma Nova chave e pode revogar as que não usa mais.")] },
      { campo: "acessos", rotulo: "Acessos recentes", ajuda: [p("O histórico recente de chamadas, incluindo tentativas de “Loja não autorizada” (chave válida tentando ler outra loja).")] },
    ],
  },
  {
    id: "log",
    titulo: "Aba Log",
    intro: [p("O histórico de ações da Integração: marcou, voltou, desfez, e as mudanças feitas pelo próprio sistema (ex.: reprocessos). Quem não é super admin vê só as ações de produto.")],
  },
];

const EXPORTAR_DADOS: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Levar os produtos para fora",
    intro: [
      p("Exportar dados tira os produtos da loja numa planilha (CSV ou Excel): você escolhe o tipo, o recorte, os níveis de detalhe e as colunas, confere numa prévia e baixa o arquivo. É o jeito de levar o catálogo para fora do sistema — conferir em outra ferramenta, enviar a alguém ou alimentar outro programa."),
      p("É um item com permissão própria (“exportar dados”): só o super admin concede, e ela começa vazia. Quem não tem a permissão não vê o item."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como escolher níveis e colunas e baixar",
    intro: [
      p("Três decisões em sequência — o recorte, os níveis e as colunas —, uma prévia para conferir e o Baixar. Enquanto você não escolhe uma coleção, nada é consultado e o Baixar fica desabilitado."),
    ],
    campos: [
      { campo: "montar", rotulo: "Montar e baixar o arquivo", ajuda: [
        { tipo: "passos", itens: [
          "Clique em “Configurar” (a prévia fica no topo da tela; a janela traz, nesta ordem, Tipo, 1. Recorte, 2. Níveis, 3. Colunas e, no tipo Produto, 4. Arquivo). Em “Tipo”, escolha o que exportar (Produto, Tecido, Aviamento ou Insumo) — a lista de colunas muda conforme o tipo. Em “1. Recorte”, escolha a Coleção — uma específica ou “Todas as coleções” (a loja inteira). Com uma coleção escolhida, dá para afinar pela Subcoleção (com “Todas as coleções”, a subcoleção fica desabilitada).",
          "Em “2. Níveis”, escolha o detalhe: “SKU” (1 linha por produto), “Até cor” (pai + 1 linha por cor), “4. Movimentações” (1 linha plana por passagem do card pela etapa do kanban, pronta para Tabela Dinâmica), “5. SLA por etapa” (1 linha por produto, com os dias, o SLA ideal e o desvio de cada etapa — os números do Dashboard › Leadtime) ou combine mais de um. O tamanho não é mais um nível: a grade por tamanho vira colunas (uma por tamanho) — por variante nas linhas de cor e, na aba SKU, o total por tamanho.",
          "Em “3. Colunas”, marque os campos que viram colunas do arquivo. A lista mostra só as colunas que valem para os níveis marcados; as que não valem ficam ocultas (não apagadas).",
          "Confira a prévia: com um nível marcado, ela mostra as primeiras linhas dele; com dois ou mais, há uma aba por nível marcado (a mesma ordem do arquivo) e você escolhe qual ver. Cada aba traz só as colunas que valem para o nível dela.",
          "Clique em “Baixar”. Um nível só gera um CSV; dois ou mais níveis geram um Excel com uma aba por nível, cada aba só com as colunas que valem para o nível dela (se as colunas marcadas só valem em um dos níveis, sai um CSV só com ele — a prévia avisa). Exceção: no tipo Produto, com “Destacar em vermelho” ligado (o padrão, veja “Destacar em vermelho o que falta preencher” em “Prévia e Baixar”), o arquivo sai sempre em Excel, mesmo com um nível só. O arquivo baixado é completo, sem limite.",
        ] },
      ] },
    ],
  },
  {
    id: "recorte",
    titulo: "1. Recorte",
    intro: [p("Que produtos entram no arquivo.")],
    campos: [
      { campo: "colecao", rotulo: "Coleção", ajuda: [p("A coleção a exportar. Você pode escolher uma coleção específica OU “Todas as coleções” (a loja inteira). Enquanto nada é escolhido, nada é consultado e o botão Baixar fica desabilitado.")] },
      { campo: "subcolecao", rotulo: "Subcoleção", quando: "por coleção", ajuda: [p("Dentro da coleção escolhida, uma subcoleção ou “Todas”. Com “Todas as coleções”, a subcoleção fica desabilitada (ela é sempre de uma coleção).")] },
    ],
  },
  {
    id: "niveis",
    titulo: "2. Níveis",
    intro: [p("O nível de detalhe das linhas: até onde o produto é “aberto” no arquivo. Escolha os níveis antes das colunas — a lista de colunas se ajusta a eles.")],
    campos: [
      { campo: "niveis", rotulo: "SKU · Até cor · 4. Movimentações · 5. SLA por etapa", ajuda: [
        p("SKU = 1 linha por produto. Até cor = o pai e 1 linha por cor (a grade planejada/real por tamanho aparece como colunas: por cor nas linhas de cor e, no SKU, o total por tamanho). O SKU do nível Até cor é o mesmo SKU do pai da Integração/API: o Formato do SKU da loja sem a parte do tamanho. 4. Movimentações = tabela 100% plana com 1 linha por passagem do card em cada etapa do kanban (sem linha-pai, variante, grade ou serviço por linha), pronta para Tabela Dinâmica. 5. SLA por etapa = 1 linha por produto, com uma coluna de dias, de SLA ideal e de desvio para CADA etapa do Leadtime da loja, lado a lado (veja “5. SLA por etapa”, logo abaixo)."),
        p("Um nível só gera um arquivo CSV (no tipo Produto, com “Destacar em vermelho” ligado, o arquivo sai em Excel mesmo com um nível só); dois ou mais níveis geram um Excel com uma aba por nível (“SKU”, “Até cor”, “Movimentações” e “SLA por etapa”). Cada aba leva só as colunas que valem para o nível dela: a aba SKU sem Cor base, Cor apelido, Tonalidade, Shooting, Data de shooting e sem as colunas de passagem de Movimentações; a aba Até cor sem as colunas de Serviço por linha nem as de Movimentações; a aba Movimentações leva apenas colunas do produto e as 7 colunas próprias de Movimentações; a aba SLA por etapa leva as colunas de identificação do produto marcadas (Nome, REF / SKU…) e as colunas próprias do SLA por etapa. Se as colunas marcadas só têm valor em um dos níveis (ex.: só Cor base), a outra aba é pulada e o arquivo sai como CSV só com o nível que tem colunas — a prévia avisa."),
      ] },
    ],
  },
  {
    id: "colunas",
    titulo: "3. Colunas",
    intro: [p("Quais campos viram colunas do arquivo, na ordem do catálogo.")],
    campos: [
      { campo: "colunas", rotulo: "Colunas do produto", ajuda: [
        p("Marque os campos que quer na planilha. A lista mostra só as colunas que valem para os níveis marcados (com os dois níveis, a lista traz as colunas dos dois). No grupo Fluxo, Produto oferece separadamente Data de lançamento (planejada) e Data de lançamento real (somente leitura). Cor base, Cor apelido, Tonalidade (Claro, Médio ou Escuro, vinda da Cor apelido — somente leitura, também disponível em Tecido e Aviamento), Shooting e Data de shooting só têm valor nas linhas de cor/variante; as colunas de Serviço (1 linha por serviço) só na linha do SKU."),
        p("Coluna que não vale para o nível escolhido fica oculta, nunca apagada: a sua marcação fica guardada e volta quando você marca o outro nível. Uma dica abaixo dos níveis lista o que só aparece no outro nível."),
        p("Cada coluna traz uma etiqueta — “só SKU”, “só Cor”, “só Movimentações”, “só SLA por etapa” ou “SKU · Cor” — dizendo onde ela tem valor. “Lançamento” sai com o NOME configurado em Cadastro › Atributos › Lançamentos (um número que não está mais na lista sai como o próprio número) e se repete em todas as linhas do produto, no SKU e em cada cor."),
        p("Ao marcar um nível que tem colunas só dele (“4. Movimentações” ou “5. SLA por etapa”), o sistema marca essas colunas no mesmo clique — e, se você ainda não tinha marcado nenhuma coluna, também o Nome e a REF / SKU, para cada linha dizer de que produto é. Desmarcar o nível depois não desmarca nenhuma coluna. Se o nível está marcado e nenhuma coluna própria dele está, a prévia avisa e oferece o botão para marcá-las."),
      ] },
      { campo: "colunas_movimentacoes", rotulo: "Movimentações do card (tempo em cada etapa)", quando: "tipo Produto", ajuda: [
        p("No grupo “Movimentações” existem 2 colunas de resumo no nível “SKU” (etiqueta “só SKU”) e 7 colunas por passagem no nível “4. Movimentações” (etiqueta “só Movimentações”), todas somente leitura."),
        { tipo: "lista", itens: [
          "No nível SKU: “Tempo total nas etapas (dias)” soma todas as passagens do card em dias corridos (contando a etapa atual até o momento da exportação; em branco quando o card nunca entrou no kanban) e “Nº de movimentações” conta o total de passagens registradas.",
          "No nível 4. Movimentações (aba “Movimentações”): sai 1 linha por passagem do card pela etapa, trazendo as colunas do produto marcadas + “Etapa” (rótulo da coluna no kanban da loja), “Entrou em” e “Saiu em” (data e hora no fuso da loja; “Saiu em” vazio na etapa atual), “Dias na etapa” (numérico em dias corridos com 2 casas decimais), “Quem moveu” (autor do movimento ou Automático / Configuração / Restauração), “Tipo” (Manual, Automático, Configuração ou Restauração) e “Etapa atual” (Sim ou Não).",
          "Se o card passou mais de uma vez pela mesma etapa (por exemplo, 2 dias + 3 dias), cada passagem sai como uma linha própria — na Tabela Dinâmica do Excel, somar “Dias na etapa” por Produto × Etapa fecha exatamente 5 dias, e bate com “Tempo total nas etapas (dias)” do nível SKU.",
          "Ao marcar o nível “4. Movimentações”, as 7 colunas dele já vêm marcadas (e o Nome e a REF / SKU, se nada estava marcado) — veja o fim de “Colunas do produto”.",
        ] },
      ] },
      { campo: "colunas_sla_etapa", rotulo: "SLA por etapa (dias, SLA ideal e desvio de cada etapa)", quando: "tipo Produto · nível 5", ajuda: [
        p("O nível “5. SLA por etapa” traz 1 linha por produto e, para CADA etapa do Leadtime da loja (as etapas gerais — Planejamento, Explosão, Tempo em produção (ou as categorias de serviço, no lugar dele), CQ, Direcionamento e Lançamento —, as colunas do kanban e, nos produtos comprados, a Compra; se a loja escolheu etapas na Config da Loja, só essas, e a Compra dos comprados entra sempre), 3 colunas lado a lado: “<Etapa> — dias” (quanto tempo o produto ficou nela, em dias corridos), “<Etapa> — SLA ideal” (o prazo ideal da etapa) e “<Etapa> — desvio” (dias menos SLA ideal: positivo = passou do prazo). São os mesmos números do Excel do Dashboard › Leadtime, calculados pela mesma conta — por isso os dois sempre batem. Quem tem a permissão de exportar dados recebe esses números pelo Exportar, mesmo sem a permissão do Dashboard Leadtime."),
        p("No grupo “SLA por etapa” da lista de colunas há 7 opções (etiqueta “só SLA por etapa”): “Dias em cada etapa”, “SLA ideal de cada etapa” e “Desvio de cada etapa” — cada uma delas vira uma coluna por etapa no arquivo — e 4 totais do produto."),
        { tipo: "lista", itens: [
          "Totais: “Total (dias) — todas as etapas” soma os dias de todas as etapas medidas, inclusive as sem prazo (por exemplo, Compra); “Total nas etapas com prazo (dias)” soma só as etapas que têm SLA; “SLA total (dias)” soma o SLA dessas mesmas etapas; “Desvio total (dias)” = Total nas etapas com prazo − SLA total. Por isso o Total de todas as etapas, sozinho, não fecha com o desvio.",
          "As etapas (colunas) são as mesmas em toda a prévia e no arquivo — as medidas pelos produtos da loja, por origem (Interno, Acabado, Importado) —, então pode aparecer uma coluna sem nenhum valor (uma etapa que só outro produto da loja passou). Etapa que o produto ainda não percorreu fica com dias e desvio em branco, mas o SLA ideal da etapa aparece — só dentro da origem do produto (Interno, Acabado ou Importado): numa coluna que só outra origem mediu, o produto sai com a célula em branco.",
          "O arquivo traz só as linhas dos produtos, sem linha de média nem aba de resumo. “Destacar em vermelho” vale como nas outras abas (o campo da Integração que falta preencher fica vermelho).",
          "Ao marcar o nível “5. SLA por etapa” sem nenhuma coluna escolhida, o sistema já marca Nome, REF / SKU e as colunas do SLA por etapa; desmarcar o nível depois não desmarca nada. Se a seleção antiga não tiver nenhuma coluna do SLA por etapa, a prévia avisa e oferece o botão para marcá-las.",
        ] },
        p("Se o sistema não conseguir ler o SLA por etapa, aparece “Não foi possível ler o SLA por etapa.” (na prévia, com o botão “Tentar de novo”; o Baixar não gera arquivo sem esses números). Três motivos têm aviso próprio, em vez dessa frase: falta de permissão (“Você não tem permissão para esta ação.”), sessão vencida (“Sua sessão expirou. Entre novamente.”) e queda de conexão (“Falha de conexão. Verifique sua internet e tente novamente.”). Na Visão Geral só existem os níveis “SKU” e “Até cor”."),
      ] },
      { campo: "colunas_status_lacrado_molde", rotulo: "Status · Lacrado · Molde", quando: "tipo Produto", ajuda: [
        p("No grupo “Fluxo” das colunas do produto há 3 colunas do card: “Status”, “Lacrado” e “Molde”. “Status” sai com o nome que a tela mostra — Em planejamento, Em desenvolvimento, Aprovado, Lacrado ou Reprovado (produto sem status sai como Em planejamento; o produto fechado sai como Lacrado, a não ser que esteja reprovado); “Lacrado” sai como Sim ou Não; “Molde” sai com o texto do molde, e em branco quando o produto não tem."),
        p("As 3 são só leitura: aparecem na prévia e no arquivo, mas não dá para editá-las na prévia — para mudar o valor, abra o produto no Planejamento. Valem nos dois níveis (etiqueta “SKU · Cor”): o mesmo valor do produto se repete na linha de cada cor."),
        p("A grade planejada de um produto lacrado também não muda pelo Exportar: se você tentar mudá-la na prévia de um produto de revenda fechado, o Salvar recusa e pede para reabrir o lacrado no Planejamento."),
        p("Produto de revenda ou importado numa OC encomendada, ou já recebido, também tem a grade planejada travada: o Salvar da prévia não aceita a mudança, a célula volta ao valor salvo e a tela avisa (“Ajuste pela OC nº X.” ou “Este produto já foi recebido: a grade planejada não muda mais.”). Uma cor fora da proporção do produto também é recusada: “Verifique a proporção.” Cor sem nome sai como “Cor 1”, “Cor 2”…, pela posição na lista de cores do produto."),
      ] },
      { campo: "colunas_tecido", rotulo: "Colunas do tecido (Tipo, OC, estoque, CQ e compras · por mês e por pedido)", quando: "tipo Tecido", ajuda: [
        p("No tipo Tecido, além dos campos do cadastro, há 17 colunas de movimentação, em 4 grupos: OC (Recebido e A receber), Estoque (físico, previsto e reservado), CQ (OK, pendente e alerta) e Compras (Nº de OCs, Cancelado, Última entrega, Nº do pedido e as 5 colunas da Entrada, descritas mais abaixo). Os números são em metros (kg é convertido pelo rendimento do artigo) e saem pelas mesmas contas da tela de Estoque. Uma coluna só é calculada quando está marcada."),
        p("Valem nos dois níveis: no nível do artigo (o pai) a coluna mostra o TOTAL do artigo; no nível por variante, cada cor mostra o seu valor — e a linha do pai continua trazendo o total do artigo (menos no formato por mês, descrito abaixo, em que a linha do pai não existe). Por isso, ao somar a coluna no Excel, some só as linhas de variante (ou use o nível do artigo), senão o total entra em dobro. No arquivo Excel (.xlsx, com 2 níveis marcados) as colunas numéricas (metros, estoque, Nº de OCs) saem como número, então o Excel soma direto (o separador decimal segue a configuração regional); no CSV (1 nível) quem decide o tipo é o Excel ao abrir — para somar, use 2 níveis ou importe o CSV como dados. A soma das variantes pode diferir do total do artigo em alguns centésimos de metro, por arredondamento. “Nº de OCs” (OCs distintas) e “Última entrega” (a data mais recente) não são somas: no pai são a contagem e a data do artigo inteiro."),
        { tipo: "passos", itens: [
          "Recebido = o que entrou de OC recebida, já descontada a separação de rolo — é o mesmo “Recebido” da tela de Estoque. A receber = o pedido dos itens ainda em OC encomendada; numa OC já recebida a diferença entre pedido e recebido NÃO vira “a receber”.",
          "Só o rolo DERIVADO de separação (o que tem origem: foi separado de outra OC, uma transferência interna — inclusive o já cancelado) fica fora de Cancelado, Nº de OCs e Última entrega — e, nas linhas de mês e de pedido descritas abaixo, ele fica fora só do “Recebido” (chegada física: o rolo derivado é transferência interna); o “A receber” segue a mesma regra da linha da cor, que não o tira. O rolo AVULSO (estoque inicial lançado direto, sem origem) conta como compra normal.",
          "Cancelado também inclui o tecido substituído numa troca (o original da troca vira cancelado). A coluna “Pedido” saiu da lista: nas linhas de mês ela era o mesmo que “A receber”, então ficaram só “Recebido” e “A receber”; uma marcação antiga de “Pedido” é ignorada, sem erro.",
          "Estoque previsto pode ser negativo (reserva maior que o físico), como no Estoque. 0 é valor real: sem movimento a coluna mostra 0; “Última entrega” vazia = nenhuma OC recebida. Tecido em kg sem rendimento cadastrado mostra 0 m.",
        ] },
        p("“Tipo” (no grupo Cadastro, vale nos dois níveis) diz o papel em que o tecido mais aparece nas fichas técnicas dos produtos da loja: Tecido, Forro ou Entretela (em caso de empate vale nesta ordem: Tecido, Forro, Entretela). Um tecido que ainda não está em nenhuma ficha sai como “Sem uso nas fichas”."),
        p("Tecido por mês: marque o nível “Até variante”, as colunas “Mês” e “Ano” e “Recebido” e/ou “A receber”. A aba “Até variante” passa a ter uma linha por cor e mês, com todas as colunas preenchidas em todas as linhas (o nome do tecido, a cor, o Tipo, o Estoque… repetem em cada linha) — sem a linha do tecido, sem a linha da cor e sem linhas de total, então a tabela já serve direto para filtro e Tabela Dinâmica. Os tecidos saem agrupados por Tipo (Tecido, Forro, Entretela e, por último, Sem uso nas fichas), depois por categoria e subcategoria."),
        { tipo: "lista", itens: [
          "Em cada linha de mês, “Recebido” é o que chegou naquele mês (pela data de entrega das OCs já recebidas) e “A receber” é o que ainda falta chegar dos pedidos feitos naquele mês (pela data do pedido da OC, só das OCs ainda encomendadas): um pedido que já chegou deixa de aparecer como “a receber” no mês dele. Por isso a soma das linhas de mês de uma cor fecha com o “Recebido” da cor (contando a linha “Ajuste de rolo”, quando existir) e com o “A receber” da cor.",
          "Aparecem só os meses com valor nas colunas marcadas — um mês em que nada chegou nem falta chegar não vira linha; se você marcou só “Recebido”, um mês em que só houve pedido também não aparece (e, com só “A receber” marcado, o mês em que só houve recebimento — ou cujo pedido já chegou todo — não aparece); com as duas marcadas, só some o mês em que as duas dão 0 —, do mais antigo ao mais recente, por extenso (Janeiro, Fevereiro…). A soma do “Recebido” dos meses continua batendo com a cor, porque o mês que some tem Recebido 0. Em cada linha, Mês, Ano, Recebido e A receber são os do mês; o cadastro da cor e as demais colunas são os da própria cor.",
          "No modo por mês as colunas Mês e Ano trazem o mês de cada linha da aba “Até variante”; na aba “Cabeçalho” (1 linha por tecido) elas ficam em branco. Fora do modo por mês — por exemplo, sem Recebido nem A receber marcados, ou só com o nível Cabeçalho — as colunas Mês e Ano continuam trazendo o Mês e o Ano do cadastro do tecido.",
          "Pedido ou entrega sem data — ou com uma data fora de 1900–2100, quase sempre erro de digitação — vai para uma linha “Sem data” (escrito nas colunas Mês e Ano), que só aparece quando tem algum valor.",
          "Cor sem movimento nas colunas marcadas não some do arquivo (por exemplo, com só “Recebido” marcado, a cor que ainda não recebeu nada): sai uma linha com “Sem movimento” nas colunas Mês e Ano, com o Recebido e o A receber da própria cor. O mesmo vale para o tecido que ainda não tem nenhuma cor cadastrada.",
          "Em alguns tecidos o “Recebido” da cor e a soma dos meses não fecham, porque um rolo está com a quantidade diferente da baixa de separação. Nesse caso a diferença nunca fica escondida: aparece numa linha “Ajuste de rolo” (escrito nas colunas Mês e Ano) logo depois dos meses daquela cor, e a soma dos meses, com ela, volta a bater com o total da cor.",
        ] },
        p("Sem totais e sem cor: o arquivo do tecido por mês não tem linhas de subtotal nem de total geral e nenhuma célula pintada ou em negrito — cada linha é um dado, então a Tabela Dinâmica e o filtro do Excel leem a tabela inteira sem linha para excluir. O total você tira na própria Tabela Dinâmica (ou com SOMA)."),
        { tipo: "lista", itens: [
          "Recebido e A receber são os do mês: podem ser somados, e a soma dos meses de uma cor fecha com o Recebido e o A receber da cor.",
          "Estoque (físico, previsto e reservado), CQ (OK, pendente e alerta) e Compras (Nº de OCs, Cancelado e Última entrega) repetem em cada linha da cor o valor da cor inteira: não são do mês. NÃO some essas colunas na Tabela Dinâmica (somaria a cor uma vez por mês); use Máximo ou Média. A prévia avisa disso quando alguma delas está marcada.",
          "Com um nível só o arquivo sai em CSV, com as mesmas linhas; com 2 ou mais níveis, em Excel (.xlsx), cada nível numa aba. A aba “Cabeçalho” (1 linha por tecido) sai como sempre, sem totais.",
          "A prévia tem uma aba por nível marcado (quando são 2 ou mais): a aba “Até variante” mostra as mesmas linhas do arquivo, uma por cor e mês, e a aba “Cabeçalho”, 1 linha por tecido — a pessoa escolhe qual ver. A prévia mostra só os primeiros tecidos do recorte (a contagem “Mostrando N de M” logo acima da tabela); o arquivo traz todos. A contagem “Mostrando N” conta tecidos: as linhas por mês não entram.",
        ] },
        p("“Nº do pedido” (grupo Compras) traz o número da OC:"),
        { tipo: "lista", itens: [
          "Com Mês e Ano marcados (formato por mês): não há linha de pedido; cada linha de cor e mês traz o Nº dos pedidos que se moveram naquele mês (foi pedido ou chegou), separados por vírgula — por exemplo “P-10, P-11” — sem contar pedido com todas as colunas marcadas em 0. Na linha “Ajuste de rolo” o Nº do pedido é “Ajuste de rolo”; mês sem pedido fica em branco.",
          "Sem Mês e Ano (modo por pedido): uma linha por pedido logo abaixo da linha da cor, com o que chegou (Recebido) e o que falta chegar (A receber) daquele pedido — o A receber é sempre só o que ainda falta chegar, como na linha da cor e nos meses. Se houver “Ajuste de rolo”, ele aparece nesta coluna. Também aqui não aparece linha de pedido com todas as colunas marcadas em 0 (por exemplo, com só “Recebido” marcado, o pedido que ainda não chegou não aparece); a soma das linhas continua batendo com a cor.",
          "OC sem número aparece como “(sem nº)”.",
          "A coluna só tem valor no nível “Até variante” (no nível Cabeçalho ela sai em branco) e só aparece com Recebido e/ou A receber marcados; a prévia avisa quando o Nº do pedido vai sair em branco por um desses motivos — e também quando o nível Cabeçalho está marcado junto (no formato por mês ou no modo por pedido), porque na aba “Cabeçalho” a coluna é sempre vazia.",
          "Uma linha de pedido pode mostrar 0,01 m a mais ou a menos do que a OC, por arredondamento: o sistema reparte o arredondamento para que a soma dos pedidos sempre feche com o Recebido e o A receber do mês (ou da cor).",
        ] },
        p("“Entrada” (grupo Compras) são 5 colunas: “Entrada” (o texto digitado na OC de Tecido), “Entrada · Coleção”, “Entrada · Subcoleção”, “Entrada · Mês” e “Entrada · Ano” (o que a pessoa escolheu nas sugestões da OC). Elas ficam no mesmo lugar do Nº do pedido: só têm valor com o Nº do pedido marcado — no formato por mês, na linha do mês, com a Entrada dos pedidos daquele mês (várias, sem repetir, separadas por vírgula); no modo por pedido (sem Mês e Ano), nas linhas de pedido, com a Entrada daquela OC (a OC sem número, “(sem nº)”, também traz a sua):"),
        { tipo: "lista", itens: [
          "Para ver os valores no nível “Até variante”, marque o nível “Até variante”, o “Nº do pedido” e “Recebido” e/ou “A receber” (o modo por pedido, ou o formato por mês, descritos acima). A prévia avisa quando uma coluna de Entrada está marcada sem isso, porque então ela sairia vazia.",
          "A linha do artigo e a de cada cor ficam em branco nessas colunas — a Entrada é do pedido, não da cor —, e no formato por mês também ficam em branco as linhas “Sem movimento” e “Ajuste de rolo” (não há pedido nelas).",
          "A coleção sai pelo nome da coleção no OTB: renomear a coleção no OTB acompanha; com a coleção apagada, sai o nome que ficou gravado na OC. O mês sai pelo nome que a loja dá ao mês (na loja que escreve os meses como número, sai o número). Subcoleção e ano saem como foram escolhidos.",
          "As colunas de Entrada são texto: não somam e não mudam nenhuma conta das outras colunas. Sem nenhuma delas marcada, o arquivo sai igual ao de antes.",
          "Para separar os níveis “Cabeçalho” e “Até variante” por Entrada, use as próprias colunas no Excel (por exemplo, filtrando a coluna “Entrada · Coleção”). Para já baixar filtrado por Entrada, use o nível “3. Base plana (por pedido)” abaixo.",
        ] },
        p("Nível “3. Base plana (por pedido)” — tabela 100% plana para Tabela Dinâmica, Power BI e Excel:"),
        { tipo: "lista", itens: [
          "Cada linha representa um pedido (OC) de uma variante de tecido — sem linha-pai do artigo, sem linha de mês e sem linha de subtotal ou total geral. O cadastro completo do tecido e da variante (Nome, Tipo, Categoria, Fornecedor, Largura, Rendimento, Preço, Composição, NCM, Cor base, Cor apelido, Tonalidade, Código da variante, Nº do pedido, Mês e Ano do pedido e as 5 colunas da Entrada) vem repetido em toda linha.",
          "Recebido, A receber, Cancelado e CQ (OK, pendente e alerta) são calculados PARA AQUELE PEDIDO (e rolos derivados de separação ficam de fora), para que a soma na Tabela Dinâmica feche sem duplicar.",
          "As 3 colunas de Estoque (Estoque físico, Estoque previsto e Reservado) não entram na Base plana porque são saldos por variante (somá-las por pedido duplicaria o estoque): quando só a Base plana está marcada, o grupo Estoque fica oculto no seletor e, em arquivos com mais de uma aba, a aba “Base plana” sai sem essas 3 colunas.",
          "Filtro por Entrada (só na Base plana): ao marcar o nível “3. Base plana (por pedido)”, o bloco “1. Recorte” exibe o campo “Entrada (Base plana)” com sugestões das Entradas existentes nas OCs da loja — dá para filtrar por coleção, subcoleção, mês, ano ou texto livre (sem diferenciar acento ou maiúsculas). Esse filtro atua apenas na Base plana e não aparece nem altera os níveis “Cabeçalho” e “Até variante”.",
        ] },
      ] },
    ],
  },
  {
    id: "previa-baixar",
    titulo: "Prévia e Baixar",
    intro: [p("Antes de baixar, uma prévia mostra as primeiras linhas do recorte. Com um nível marcado, é a tabela dele; com dois ou mais, a prévia tem uma aba por nível marcado — a mesma ordem das abas do arquivo — e você escolhe qual ver; cada aba traz só as colunas que valem para o nível dela. O botão Baixar gera o arquivo completo, sem limite, com o nome no padrão <tipo>-AAAAMMDD-HHMM (data e hora no horário da loja — por exemplo, produtos-20261220-2215.xlsx ou tecidos-20261220-2215.csv). No arquivo Excel (.xlsx — 2 níveis, ou o tipo Produto com “Destacar em vermelho” ligado) os valores numéricos (preços, metros, quantidades) saem como número, para somar direto, e os códigos (NCM, REF, SKU) saem como texto, sem perder zeros à esquerda. No CSV (1 nível) é o Excel que decide o tipo ao abrir (um NCM com zeros à esquerda pode virar número, e o decimal pode ser mal lido no Excel em português): para somar ou preservar os zeros, use 2 níveis ou importe o CSV como texto/dados. Se o sistema não aceitar uma das colunas marcadas, a prévia avisa qual é e oferece “Desmarcar essa coluna”.")],
    campos: [
      { campo: "destacar_obrigatorios", rotulo: "Destacar em vermelho o que falta preencher", quando: "tipo Produto · ao baixar", ajuda: [
        p("Na janela “Configurar”, o tipo Produto tem a seção “4. Arquivo”, com a caixa “Destacar em vermelho o que falta preencher (obrigatórios da Integração)”. Ela vem marcada por padrão e a sua escolha fica lembrada. Com a caixa marcada, ao Baixar, toda célula vazia de uma coluna que a Integração da loja exige sai pintada de vermelho — assim você vê de uma vez o que ainda falta preencher nos produtos. Os valores do arquivo não mudam; muda só a cor das células."),
        { tipo: "lista", itens: [
          "O vermelho só vale para as colunas que estão no arquivo: coluna que você não marcou não é conferida. “Vazio” é a célula em branco (ou só com espaços); o número 0 conta como preenchido.",
          "A Cor base só é conferida nas linhas de cor, e o SKU só nas linhas do produto (na linha de cor o SKU não é cobrado). Alguns campos da Integração nunca ficam vermelhos: Foto, Aviamentos e Tamanho (não são colunas deste arquivo) e Cor apelido (a Integração não a cobra).",
          "Cor só existe em Excel. Por isso, com a caixa marcada o arquivo do Produto sai sempre em Excel (.xlsx), mesmo com um nível só — sem a caixa, um nível só continua saindo em CSV.",
          "Antes de gerar o arquivo, o sistema lê a lista de campos obrigatórios da Integração da loja. Se essa leitura falhar, aparece o aviso “Não foi possível ler os campos obrigatórios da Integração. Nada foi baixado.” e nenhum arquivo é gerado — para baixar mesmo assim, desmarque a caixa.",
        ] },
      ] },
    ],
  },
];

const IMPORTAR: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Trazer dados em massa por planilha",
    intro: [
      p("Importar Dados cadastra muitos itens de uma vez a partir de uma planilha: tecidos, aviamentos, insumos e produtos (e imagens em massa). Em vez de digitar item a item, você preenche o modelo de planilha da loja e envia tudo junto."),
      p("O fio do processo é sempre o mesmo: baixar o modelo → preencher → importar o arquivo → conferir a análise → Confirmar. NADA é gravado até você Confirmar — até lá é tudo prévia. A loja só oferece os tipos dos módulos que ela tem ligados."),
      p("Para colocar só as fotos de cada cor nos produtos, sem planilha, use a aba “Fotos por cor”, no alto desta tela (veja a seção “Importar fotos por cor (sem planilha)”, mais abaixo)."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como baixar o modelo, preencher e importar",
    intro: [
      p("Quatro passos: pegar a planilha certa, preencher, subir para análise e Confirmar. A análise é a hora de resolver pendências antes de gravar."),
    ],
    campos: [
      { campo: "fluxo", rotulo: "Do modelo à gravação", ajuda: [
        { tipo: "passos", itens: [
          "Clique em “Baixar Modelo” para pegar a planilha vazia no formato esperado (uma aba por tipo: tecido, aviamento, insumo, produto).",
          "Preencha só as abas dos tipos que você vai importar e salve a planilha.",
          "Se for importar imagens em massa, clique em “Selecionar imagens” e escolha os arquivos (nomeados pelo produto/cor).",
          "Clique em “Importar planilha” e envie o arquivo. O sistema lê todas as abas presentes e separa o que é de cada tipo; abas vazias são ignoradas e tipos de módulo desligado ficam de fora com aviso.",
          "Confira a Área de análise, em abas por tipo: resolva as pendências (fornecedor, cor, categoria ou apelido que não existem) escolhendo o valor certo nos campos em vermelho ou mandando cadastrar antes. Na coluna Identificação o sistema diz se cada item é Novo, Já existe, Parecido ou em Conflito, e você decide: complementar o que já existe, criar como novo ou “Não importar”.",
          "Havendo imagens, confira o match visual (as fotos são casadas pelo nome do arquivo e dá para trocar a correspondência à mão).",
          "Clique em “Confirmar importação” para gravar TODOS os tipos de uma vez, na ordem das dependências (tecido, depois aviamento, depois insumo). Só aqui o sistema grava, e mostra um relatório do que entrou. Se algum item ficou de fora, baixe a planilha “itens não importados” para revisar e importar de novo.",
        ] },
      ] },
    ],
  },
  {
    id: "baixar-modelo",
    titulo: "1. Baixar o modelo",
    intro: [p("A planilha-modelo com uma aba por tipo (tecido, aviamento, insumo, produto) e as colunas certas. Preencha nas abas e salve.")],
    campos: [
      { campo: "baixar", rotulo: "Baixar Modelo", ajuda: [p("Gera a planilha vazia no formato esperado. Preencha só as abas dos tipos que você vai importar.")] },
    ],
  },
  {
    id: "importar-planilha",
    titulo: "2. Importar a planilha",
    intro: [p("Envie o arquivo preenchido. O sistema lê TODAS as abas presentes (uma por tipo) e separa o que é de cada tipo.")],
    campos: [
      { campo: "enviar", rotulo: "Importar planilha", ajuda: [p("Sobe o arquivo e o analisa. Abas vazias são ignoradas; dados de um tipo que a loja não tem (módulo desligado) ficam de fora, com aviso. Sem nenhuma aba com dados, o sistema pede para baixar o modelo e tentar de novo.")] },
    ],
  },
  {
    id: "analise",
    titulo: "3. Conferir a análise",
    intro: [p("A área de análise mostra, em abas por tipo, o que será importado e o que precisa de ajuste antes de gravar.")],
    campos: [
      { campo: "lookups", rotulo: "Pendências e lookups", ajuda: [p("Linhas que apontam para algo que não existe (fornecedor, cor, categoria, apelido) ficam pendentes: você escolhe o valor certo ou manda cadastrar antes. Qualquer item pode ficar de fora do lote marcando “Não importar”.")] },
      { campo: "identificacao", rotulo: "Identificação (item já existente)", ajuda: [
        p("O sistema procura, no cadastro da loja, o item que cada linha da planilha representa: pelo nome, pelo código, pelo SKU, pela REF, pela REF do fornecedor ou pelo código da variante (a cor). O selo mostra o resultado: Novo (não achou nada), Já existe (achou o item), Parecido (achou um nome semelhante — confira se é o mesmo) ou Conflito (cada identificador aponta para um item diferente). Passe o mouse no “i” para ver por qual critério casou."),
        p("Você decide, linha a linha: complementar o item que já existe (só preenche o que a planilha traz; célula vazia NUNCA apaga o que já está no cadastro, e o nome do item existente nunca é trocado), criar como novo (quando é de fato outro item com nome igual) ou “Não importar”. Aviamento e insumo têm nome único no cadastro: para criar outro com nome igual, renomeie na planilha. Itens em Conflito, duplicados na planilha ou achados só pelo código da variante ficam pendentes até você escolher, e o Confirmar só libera sem pendências. Em Parecido o padrão é criar como novo, mas o aviso fica visível para você trocar por “Usar este” se for o mesmo item."),
        p("Se a mesma linha aparece duas vezes na planilha (mesmo SKU, REF ou nome), o sistema avisa “Duplicado na planilha”. Reimportar uma planilha já importada não duplica nada: os itens aparecem como Já existe e são apenas complementados."),
      ] },
      { campo: "reimportar_exportar", rotulo: "Reimportar a planilha do Exportar dados (produtos)", ajuda: [
        p("Você pode baixar os produtos em Exportar dados, corrigir na planilha (preços, peso e dimensões, título, descrição, NCM, keywords, taxonomia) e importar o mesmo arquivo de volta. O sistema reconhece que é uma planilha do Exportar (aparece o aviso “Planilha do Exportar — atualizando produtos existentes”) e acha cada produto pela REF, mesmo que você tenha mexido no nome — o nome do produto já cadastrado nunca é trocado. Nesse formato só os produtos são lidos; produtos de origem interna ficam de fora."),
        p("Em cada item que já existe, use “Ver comparação” para conferir, campo a campo, o que vai mudar (valor atual → valor novo) antes de Confirmar; “Nenhuma alteração” significa que a planilha não traz nada diferente do cadastro. Reimportar sem editar não muda nada: o título, o preço anterior e as keywords que o produto herda automaticamente continuam herdados — só viram valor próprio se você realmente digitar outro valor. Nos produtos comprados (revenda e importado), o preço de venda e o de atacado da planilha passam a ser o preço fixo do produto."),
        p("Os campos que o Importar não grava (preço de custo, custo previsto e real, mão de obra, etapa do kanban, CQ, direcionamento, serviços, grade, metatag e o SKU da cor) aparecem na comparação como “Não alterável pelo Importar” e são ignorados — para mudar a grade, por exemplo, use a Visão Geral."),
      ] },
      { campo: "shooting_por_cor", rotulo: "Shooting por cor (reimportar o Exportar)", ajuda: [
        p("Ao reimportar a planilha do Exportar, as colunas Shooting e Data de shooting gravam o shooting de cada cor nos produtos que já têm Controle de Qualidade; em “Ver comparação” aparece, por cor, o valor atual → o novo. Produto sem Controle de Qualidade é avisado no relatório (“shooting ignorado”) e o shooting dele não é gravado — o restante do produto é importado normalmente."),
      ] },
      { campo: "lancamento", rotulo: "Lançamento (coluna “Semana”)", quando: "aba Modelo", ajuda: [
        p("Na aba Modelo, a coluna “Semana” é o Lançamento do produto (o cabeçalho antigo foi mantido para as planilhas que você já tem). Ela aceita o NOME ou o NÚMERO do lançamento cadastrado em Cadastro › Atributos › Lançamentos — sem diferenciar maiúscula nem acento — e grava o número do lançamento. Vazio = sem lançamento."),
        p("Nome ou número que não existe na lista é erro da linha (nada é gravado como texto solto): cadastre o lançamento antes ou corrija a célula. O nome vale antes do número: se o lançamento 1 se chama “3”, a célula “3” entra como o lançamento 1. Se dois lançamentos têm nomes iguais depois de ignorar maiúscula e acento (ex.: Verão e Verao), vale o de menor número."),
      ] },
      { campo: "keywords", rotulo: "Keywords", ajuda: [p("A planilha de produto tem a coluna Keywords (palavras-chave do produto para a loja virtual). Quando preenchida, grava no produto; vazia, mantém o que já existe (e, se nunca foi preenchida, o produto herda o padrão da loja).")] },
      { campo: "fotos", rotulo: "Imagens", quando: "quando há fotos", ajuda: [p("As imagens enviadas junto são casadas pelo nome do arquivo; você pode corrigir a correspondência à mão no match visual.")] },
    ],
  },
  {
    id: "confirmar",
    titulo: "4. Confirmar",
    intro: [p("A gravação. “Confirmar importação” grava TODOS os tipos de uma vez, na ordem das dependências (tecido, depois aviamento, depois insumo), e mostra um relatório do que entrou (criados, complementados, pulados, com erro). Até aqui, nada foi gravado. O botão fica desabilitado enquanto houver pendências.")],
    campos: [
      { campo: "fora", rotulo: "Baixar itens não importados", quando: "quando algum item ficou de fora", ajuda: [p("Depois de confirmar, o botão “Baixar itens não importados” gera uma planilha só com o que não entrou — o que você marcou “Não importar”, o que deu erro e as variantes (cores) recusadas — com uma coluna “Motivo” explicando cada caso. Ela tem o mesmo formato do modelo e já reflete as correções que você fez na análise: ajuste o que for preciso e importe de novo. A coluna “Motivo” é ignorada na importação.")] },
    ],
  },
  {
    id: "fotos-por-cor",
    titulo: "Importar fotos por cor (sem planilha)",
    intro: [
      p("A aba “Fotos por cor” de Importar Dados põe a foto de cada cor dos produtos de uma vez, SEM planilha: você escolhe os arquivos de imagem e o sistema descobre, pelo NOME de cada arquivo, a qual produto e a qual cor a foto pertence. A foto gravada é a mesma do card do produto, em Anexos › Foto por cor. A aba fica ao lado de “Planilha”, no alto da tela, e só aparece para quem edita Importar Dados, tem o módulo Criação ligado na loja e pode editar o Planejamento ou o Desenvolvimento; para as demais pessoas Importar Dados abre direto no modo planilha, sem a barra de abas. É um modo separado: não usa a planilha, a análise nem o match visual de imagens do modo planilha."),
      { tipo: "passos", itens: [
        "No menu lateral, no grupo Sistema (o item aparece só para administradores), abra Importar Dados e, no alto da página, na alternância “Planilha | Fotos por cor”, escolha “Fotos por cor”. A tela mostra um exemplo de nome de arquivo montado com o SKU de um produto da loja.",
        "Clique em “Selecionar fotos” e escolha os arquivos (até 500 de uma vez), ou arraste as fotos (ou uma pasta) do computador para qualquer ponto da tela. O sistema lê o catálogo de SKUs da loja, casa o nome de cada arquivo e confere no cadastro quais cores ainda estão sem foto.",
        "Confira a prévia: o que vai receber foto e o que fica de fora. Troque a foto de uma cor com “Usar outra foto” ou desmarque “importar” nas que você não quer.",
        "Clique em “Confirmar” para gravar. Só aqui o sistema grava, foto a foto; no fim mostra o resultado e o botão “Baixar relatório”.",
        "Da conferência dos arquivos até o fim da gravação, a aba “Planilha” fica travada. “Recomeçar”, na barra de baixo, descarta a seleção e volta ao início (e libera as abas); só fica bloqueado enquanto as fotos estão sendo gravadas.",
      ] },
      p("A regra do nome: o nome do arquivo precisa COMEÇAR pelo SKU até a cor do produto — o SKU da loja sem a parte do tamanho (o mesmo que o Exportar dados mostra no nível “Até cor”). Depois do SKU só pode vir uma destas coisas: o fim do nome; um separador (espaço, hífen, sublinhado, ponto, parêntese…), e depois dele pode vir qualquer texto; ou um tamanho da loja, sozinho ou seguido de separador (por exemplo P, M, GG, 3P ou 40, conforme a grade e as siglas de tamanho da loja). Maiúsculas, minúsculas e acentos não fazem diferença, e a extensão (.jpg, .png, .webp) é ignorada."),
      p("Exemplos, para o SKU até a cor OPVL1497AZ042: OPVL1497AZ042.jpg e OPVL1497AZ042-P.jpg vão para a mesma cor, e OPVL1497AZ042P.jpg também, desde que P seja um dos tamanhos da loja (se a loja usa só tamanhos numéricos, o tamanho é o número: OPVL1497AZ042-34.jpg ou OPVL1497AZ04234.jpg); OPVL1497AZ042 (1).jpg também. Já OPVL1497AZ042P2.jpg e OPVL1497AZ042final.jpg ficam de fora: depois do SKU veio algo colado que não é tamanho, e o sistema prefere não adivinhar para nunca pôr a foto no produto errado. Nesse caso separe com hífen (OPVL1497AZ042-final.jpg)."),
      p("Só cores SEM foto recebem. Cor que já tem foto não é trocada: o arquivo aparece em “ficam de fora”, com o aviso de que ela já tem foto; para trocar a foto de uma cor, use o card do produto (Anexos › Foto por cor). E NADA é gravado antes do botão “Confirmar”: até lá é só prévia. Mesmo depois do Confirmar, se alguém pôs foto numa cor entre a prévia e a gravação, essa foto não é sobrescrita (a cor aparece como “Já tinha foto”)."),
      p("Cada cor recebe UMA foto. Se vários arquivos do lote servem para a mesma cor (por exemplo OPVL1497AZ042.jpg e OPVL1497AZ042-P.jpg), vale o de nome mais limpo, isto é, o que tem menos texto depois do SKU. Na prévia dá para trocar em “Usar outra foto”; os arquivos que não foram escolhidos ficam de fora com o motivo “Outra foto deste lote vai para …”."),
      p("Limites de cada lote: até 500 fotos por vez, no máximo 20 MB por foto, nos formatos JPG, PNG ou WEBP. Foto HEIC do iPhone é recusada: exporte como JPG. Ao gravar, o sistema reduz a foto (como faz no card) antes de guardar."),
      p("Dica — qual SKU usar no nome: o nome certo do arquivo é o SKU do Exportar dados, no nível “Até cor” (e o SKU do pai da Integração/API). É sempre ele que esta aba reconhece, mesmo em produto Integrável ou Integrado cujo SKU do card está travado: o sistema calcula esse SKU na hora, com a REF, as siglas de cor, o código do fornecedor (se estiver no formato) e o Formato do SKU de hoje, e não lê o SKU guardado no card. Se os nomes dos arquivos foram feitos com SKUs antigos (a REF, a cor ou o fornecedor mudou depois que o SKU foi gerado), eles ficam de fora com “Nenhum SKU da loja no começo do nome” — nunca vão para outro produto — e basta renomeá-los pelo SKU do Exportar dados."),
      p("Sobre o botão “Regerar todos os SKUs da loja” (Config da Loja, logo abaixo do Formato do SKU; essa tela é só do administrador da loja, então peça a ele): ele só refaz os SKUs guardados nos cards (os que não foram digitados à mão) com a REF, as siglas de cor e o Formato do SKU de hoje; quando o tamanho é a última parte do formato, o começo deles passa a ser esse mesmo nome. Não muda o que esta aba reconhece. Produto Integrável ou Integrado continua com o SKU travado (os que já foram integrados e depois desfeitos também são pulados)."),
      p("Quando a aba não funciona: ela depende do Formato do SKU da loja (Config da Loja). Nestes casos a aba mostra um aviso em âmbar, com “Conferir de novo”, e não deixa escolher fotos:"),
      { tipo: "lista", itens: [
        "a loja ainda não tem Formato do SKU (o aviso manda configurar em Config da Loja › Formato do SKU);",
        "o formato não usa a REF, e então o SKU até a cor se repetiria entre produtos;",
        "o formato não usa a cor, e então o SKU até a cor se repetiria entre as cores do produto;",
        "o formato está inválido (“O Formato do SKU da loja está inválido. Revise em Config da Loja.”);",
        "nenhum produto da loja tem SKU até a cor (faltam REF ou siglas de cor).",
      ] },
      p("Produto sem REF e cor sem sigla de cor não têm SKU: ficam fora do catálogo, e a linha “Catálogo: …” da prévia conta quantos. Se no formato o tamanho NÃO é a última parte do SKU (fica no meio ou no começo), o SKU até a cor deixa de ser o começo do SKU completo e a aba avisa: nomeie as fotos pelo SKU sem o tamanho (o do Exportar dados, nível “Até cor”)."),
    ],
    campos: [
      { campo: "previa", rotulo: "Prévia", ajuda: [
        p("Depois de escolher as fotos, o sistema lê o catálogo de SKUs e as cores de cada produto (“Conferindo as cores…”) e mostra a prévia em duas partes. Se uma leitura falhar, aparece “Não foi possível conferir o catálogo/as cores.” com “Tentar de novo”, e os arquivos escolhidos não se perdem."),
        { tipo: "lista", itens: [
          "“N vão receber foto”: uma linha por cor, com a miniatura, o produto, “REF · cor · SKU até a cor” e o nome do arquivo. Cada linha tem a caixa “importar” (desmarque para a foto não entrar: ela passa para as que ficam de fora, e marcar de novo a traz de volta) e, quando há mais de um arquivo para a mesma cor, o seletor “Usar outra foto”.",
          "“N ficam de fora”: os arquivos que não serão gravados, agrupados pelo motivo (veja “Ficam de fora (motivos)”). Quando nenhuma foto vai ser gravada, a prévia diz “Nenhuma foto vai ser gravada” e o “Confirmar” fica desabilitado.",
          "Acima das duas, a linha “Catálogo: …” diz com quantas cores com SKU o sistema trabalhou e quantos produtos sem REF e cores sem sigla ficaram fora.",
        ] },
        p("Na barra de baixo ficam “Recomeçar”, o resumo (“N vão receber · M ficam de fora”) e “Confirmar”. Ao confirmar, cada foto é reduzida, enviada e gravada separadamente das outras (“Gravando fotos… 3/40”); se uma falhar, as outras seguem. Da conferência até o fim da gravação as abas ficam travadas, e enquanto grava também não dá para recomeçar; se você tentar sair da página nesse momento o sistema pergunta antes: as fotos que faltam não seriam gravadas (as já gravadas ficam)."),
        p("O que deu certo e o que deu erro em cada foto aparece no resultado da gravação (veja “Baixar relatório”, abaixo)."),
      ] },
      { campo: "de-fora", rotulo: "Ficam de fora (motivos)", ajuda: [
        p("Cada arquivo que não vai ser gravado aparece com o seu motivo, em português. São estes:"),
        { tipo: "lista", itens: [
          "“Não é uma imagem.” — o arquivo não é uma foto (um PDF no meio da pasta, por exemplo). Tire-o da seleção.",
          "“Formato … não aceito” — só JPG, PNG e WEBP. Foto HEIC do iPhone: exporte como JPG e selecione de novo.",
          "“Arquivo de N MB — o limite é 20 MB por foto.” — reduza a foto e selecione de novo.",
          "“Nenhum SKU da loja no começo do nome.” — o nome não começa por nenhum SKU até a cor da loja. Confira a regra do nome (acima), o SKU no Exportar dados (nível “Até cor”) e se o nome não foi feito com um SKU antigo (veja a dica “qual SKU usar no nome”). Também cai aqui o nome com algo colado depois do SKU que não é tamanho (OPVL1497AZ042final.jpg).",
          "“Mais de um SKU serve para este nome: …” — o nome começa por mais de um SKU possível (por exemplo, um SKU é o começo do outro, ou um deles é de produto reprovado). O aviso lista os candidatos; renomeie deixando só um possível.",
          "“O SKU … pertence a N produtos: …” — o mesmo SKU até a cor está em 2 ou mais produtos (versões ou cadastro duplicado). Para não pôr a foto no produto errado, nenhum recebe. O aviso nomeia os produtos; corrija o cadastro (REF ou siglas) para importar.",
          "“O SKU … aparece em mais de uma cor de …” — duas cores do mesmo produto caem no mesmo SKU, porque a cor ou o apelido está sem sigla. Corrija as siglas no cadastro.",
          "“… está reprovado — não recebe foto.” — produto reprovado não recebe foto pela importação.",
          "“A cor … não está no produto …” — a cor deixou de estar no produto (confira o Tecido 1 ou as cores do produto comprado e salve o card).",
          "“A cor … aparece mais de uma vez no produto …” — a cor está repetida no produto; coloque a foto pelo card (Anexos › Foto por cor).",
          "“… já tem foto — a importação não troca foto.” — para trocar, use o card (Anexos › Foto por cor).",
          "“Outra foto deste lote vai para …” — outro arquivo do lote ficou com essa cor (o de nome mais limpo, ou o que você escolheu em “Usar outra foto”). Se preferir este arquivo, escolha-o em “Usar outra foto”, na linha da cor em “vão receber foto”. Se a foto vencedora estiver desmarcada em “importar”, a linha dela sai de “vão receber foto” e o seletor some junto: marque “importar” da vencedora de novo antes (desmarcar uma vencedora não passa a vez para outro arquivo).",
          "“Você marcou para não importar.” — você desmarcou “importar”. Marque a caixa de novo para a foto voltar à lista.",
        ] },
      ] },
      { campo: "relatorio", rotulo: "Baixar relatório", quando: "depois de Confirmar", ajuda: [
        p("Terminada a gravação, a tela mostra o “Resultado da importação”: selos com as contagens (gravadas, já tinham foto, com erro, de fora) e uma linha por foto, com as que deram erro primeiro e o motivo de cada uma. Um aviso na tela resume as mesmas contagens."),
        p("“Baixar relatório” gera uma planilha Excel com uma linha para CADA arquivo do lote, tanto os que o sistema tentou gravar quanto os que ficaram de fora. O arquivo se chama importacao-fotos-por-cor-AAAAMMDD-HHMM.xlsx (data e hora no horário da loja) e tem uma aba, “Fotos por cor”, com as colunas:"),
        { tipo: "lista", itens: [
          "Arquivo: o nome do arquivo escolhido;",
          "Resultado: Gravada, Já tinha foto, Erro ou Não importada (os que ficaram de fora desde a prévia);",
          "Produto, REF, Cor e SKU até a cor: para onde a foto foi (ou iria); ficam em branco quando o arquivo não casou com um único produto e cor;",
          "Motivo: o porquê, quando a foto não foi gravada (o mesmo texto da tela); vazio nas gravadas.",
        ] },
        p("Se uma foto der erro, o motivo aparece na linha dela. Se o motivo for “Não foi possível confirmar se a foto foi gravada. Confira a cor no produto antes de tentar de novo.”, a conexão caiu no meio: abra o produto, confira em Anexos › Foto por cor se a foto entrou e só então tente de novo. Rodar o mesmo lote outra vez é seguro: as cores que já têm foto ficam de fora e nada é trocado."),
        p("Use o relatório para conferir o que não entrou, corrigir os nomes (ou o cadastro) e importar de novo só essas fotos."),
      ] },
    ],
  },
];

const AUDITORIA: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Para que serve, onde fica e quem vê",
    intro: [
      p("A Auditoria mostra quem fez o quê e quando em todo o sistema: cada gravação, confirmação, aprovação, exclusão, baixa de estoque, pagamento e até a própria exportação da Auditoria. É o histórico oficial da loja para conferir mudanças, tirar dúvidas e rastrear qualquer ação."),
      p("Onde fica: no menu lateral, em Sistema › Auditoria (depois de Integração; não fica em Operação e o botão Admin não acende junto). O nome “Auditoria” não pode ser renomeado nas nomenclaturas da loja, para que o suporte e os administradores sempre a encontrem pelo mesmo nome."),
      p("Quem pode ver: o super admin, o admin da loja e qualquer usuário que tenha recebido a permissão “Ver Auditoria”."),
    ],
    campos: [
      { campo: "permissao", rotulo: "Permissão “Ver Auditoria” (só Leitor)", ajuda: [
        p("Só o super admin pode conceder “Ver Auditoria”, sempre individualmente no usuário — um papel nunca carrega essa permissão."),
        p("A permissão tem apenas Leitor (ver), sem opção de Editor, porque a Auditoria só consulta e exporta (não há nada para editar nela)."),
        p("Atenção: o papel antigo “admin” (diferente do admin da loja) não vê a Auditoria nem o item no menu."),
      ] },
    ],
  },
  {
    id: "como-usar",
    titulo: "Como consultar a Auditoria",
    intro: [
      p("Você encontra o que precisa combinando a lupa com o painel de Filtros, abre qualquer gravação para ver campo por campo o que mudou e, se precisar, exporta o recorte em Excel."),
    ],
    campos: [
      { campo: "consultar", rotulo: "Achar e abrir um registro", ajuda: [
        { tipo: "passos", itens: [
          "Abra o menu Sistema › Auditoria.",
          "Para achar um item específico, clique na lupa e digite a REF, o nome, o SKU, o nº de OC ou um trecho do texto (a partir de 3 letras). A busca roda sozinha após uma pequena pausa ou na hora ao apertar Enter.",
          "Clique em “Filtros” para estreitar por Pessoa, Período, Ação, Área, Loja (só super admin) ou ligar “Mostrar automáticos”.",
          "Clique em qualquer linha da lista para abrir o detalhe e ver cada campo alterado (de → para) ou a “Ficha do que foi excluído”.",
          "Dentro do detalhe, use “Ver tudo deste produto” ou “Ver tudo desta pessoa neste dia” para seguir o rastro sem preencher filtros à mão.",
          "Para baixar o recorte que está na tela, clique em “Exportar Excel”.",
        ] },
      ] },
    ],
  },
  {
    id: "busca-filtros",
    titulo: "Busca e filtros",
    intro: [
      p("Uma única lupa no cabeçalho e o painel recolhível “Filtros” controlam tudo o que entra na lista e no Excel. “Limpar filtros” zera o painel (e a etiqueta de produto), mas mantém o que você digitou na lupa."),
    ],
    campos: [
      { campo: "busca", rotulo: "Busca (lupa única)", ajuda: [
        p("Procura por REF, nome, SKU, nº de OC ou texto livre. Começa a valer a partir de 3 letras (com 1 ou 2 letras aparece o aviso “Digite pelo menos 3 letras para buscar.” e nenhuma consulta é feita)."),
        p("A busca espera uma pequena pausa depois de digitar — ou dispara na hora ao apertar Enter — para não recarregar a lista a cada letra."),
        p("Quando a busca encontra muitos itens, ela para nos 200 primeiros produtos e mostra um aviso no topo para você refinar por nome mais completo, período ou pessoa."),
      ] },
      { campo: "pessoa", rotulo: "Pessoa", ajuda: [
        p("Mostra quem já registrou ações na loja, incluindo pessoas que já saíram do cadastro — identificadas como “(removida)” — e a opção “Sistema (ações automáticas)”."),
        p("Para o super admin, trocar a Loja limpa a Pessoa escolhida (já que cada loja tem sua equipe)."),
      ] },
      { campo: "periodo", rotulo: "Período", ajuda: [
        p("Traz os atalhos “Hoje”, “7 dias” e “30 dias” e os campos “De” e “Até” para escolher datas livres (com “Limpar período” para tirar as datas)."),
        p("O dia vale sempre no horário (fuso) da loja, nunca no relógio do seu computador. Data inválida ou período invertido (De depois de Até) mostra aviso e bloqueia a consulta até você ajustar."),
      ] },
      { campo: "acao", rotulo: "Ação (35 verbos)", ajuda: [
        p("Permite marcar uma ou mais ações entre os 35 verbos do sistema (como Criou, Editou, Excluiu, Salvou, Enviou à Explosão, Enviou para PCP, Fechou o custo, Pagou, Confirmou o CQ, Exportou…)."),
        p("Ações agrupadas em “Editou”: “Confirmou sobra” e “Regerou SKUs” não têm opção separada no filtro de Ação — elas entram sob “Editou”. Continuam fáceis de achar por Área, Pessoa, Período ou busca, e ao abrir o detalhe mostram o rótulo exato (“Confirmou sobra” ou “Regerou SKUs”)."),
      ] },
      { campo: "area", rotulo: "Área (13 áreas)", ajuda: [
        p("Agrupa os registros nas 13 áreas do sistema: Planejamento e Desenvolvimento, Explosão, PCP e Serviços, CQ e Expedição, Estoque, Compras, Financeiro, Cadastros, Usuários e permissões, Configurações, Integração, Sistema e Outros."),
      ] },
      { campo: "loja", rotulo: "Loja", quando: "só super admin", ajuda: [
        p("Filtra uma loja específica ou “Todas as lojas”. Para os demais perfis este filtro não aparece — a tela mostra sempre a loja ativa."),
      ] },
      { campo: "automaticos", rotulo: "Mostrar automáticos", ajuda: [
        p("As ações automáticas do sistema (rotinas e manutenção) ficam ocultas por padrão para não poluir a lista do dia a dia."),
        p("Quando existem ações automáticas escondidas no recorte atual, aparece um aviso no topo com o botão “Mostrar automáticos” para exibi-las na hora; você também pode ligar ou desligar a chave dentro do painel de Filtros."),
      ] },
      { campo: "produto", rotulo: "Etiqueta “Produto”", quando: "ao clicar em “Ver tudo deste produto”", ajuda: [
        p("Quando você clica em “Ver tudo deste produto” dentro de um detalhe, aparece uma etiqueta “Produto: …” no topo da lista mostrando tudo o que aconteceu com aquele produto em qualquer área. Clique no “×” da etiqueta (ou em “Limpar filtros”) para voltar à lista geral."),
      ] },
    ],
  },
  {
    id: "lista-detalhe",
    titulo: "Lista em grupos e detalhe",
    intro: [
      p("Cada linha da lista representa 1 gravação (um grupo de alterações feitas juntas na mesma ação)."),
    ],
    campos: [
      { campo: "linha_grupo", rotulo: "1 linha = 1 gravação", ajuda: [
        p("Mostra o verbo (ação principal), o nome do produto ou registro, quem fez, a data e hora no fuso da loja, quantas alterações entraram naquela gravação e a área (e o nome da loja, para o super admin)."),
      ] },
      { campo: "detalhe", rotulo: "Abrir o detalhe (de → para e Ficha do que foi excluído)", ajuda: [
        p("Clicar na linha abre cada alteração campo por campo, mostrando o valor anterior e o novo (antes → depois)."),
        p("Quando um registro foi excluído, o detalhe mostra a “Ficha do que foi excluído” com os dados que ele tinha antes de sair."),
        p("O sistema troca códigos internos pelos nomes legíveis de pessoas, cores, fornecedores e demais cadastros. Se a busca desses nomes falhar na hora de abrir, aparece um aviso com “Tentar de novo” — uma falha de rede nunca é tratada como cadastro removido."),
      ] },
      { campo: "atalhos", rotulo: "Atalhos do detalhe", ajuda: [
        { tipo: "lista", itens: [
          "“Ver tudo deste produto”: aplica o filtro direto daquele produto (mostrando a etiqueta “Produto” no topo) e limpa os demais filtros, mantendo só a loja e a chave dos automáticos.",
          "“Ver tudo desta pessoa neste dia” (ou “Ver tudo do sistema neste dia” quando a ação foi automática): filtra tudo o que aquela pessoa (ou o sistema) fez naquele dia da loja.",
        ] },
      ] },
      { campo: "carregar_mais", rotulo: "Carregar mais", ajuda: [
        p("A lista carrega em páginas de 50 gravações. Quando há mais registros, o botão “Carregar mais” no fim da lista traz a página seguinte. Se houver erro ao carregar mais, tudo o que já estava na tela permanece visível com o botão “Tentar de novo”."),
      ] },
    ],
  },
  {
    id: "avisos-privacidade",
    titulo: "Avisos e privacidade de custo",
    intro: [
      p("A Auditoria nunca esconde um corte em silêncio e respeita o sigilo de custos e preços do seu perfil."),
    ],
    campos: [
      { campo: "custos_ocultos", rotulo: "Valores de custo e preço escondidos", ajuda: [
        p("Quem não tem permissão para ver custos continua vendo quem fez a ação e quando ela aconteceu, mas os valores de custo e preço ficam escondidos com o texto “sem permissão para ver valores” (nunca como traço ou campo vazio), e um aviso no topo explica isso."),
      ] },
      { campo: "texto_resumido", rotulo: "“(texto resumido)”", ajuda: [
        p("Quando o sistema encurta a frase da descrição para não expor valores escondidos, aparece a marca “(texto resumido)” ao lado dela. Os campos que você tem permissão para ver continuam completos logo abaixo."),
      ] },
      { campo: "limite_grupo", rotulo: "Gravações com mais de 500 alterações", ajuda: [
        p("O sistema mostra até 500 alterações por gravação. Se uma mesma gravação tiver mais do que isso, o detalhe avisa quantas de quantas estão sendo exibidas (“Mostrando N de M alterações”) para você refinar o filtro."),
      ] },
      { campo: "transacoes_longas", rotulo: "Operações muito longas", ajuda: [
        p("Uma operação muito longa (como uma importação ou atualização em massa) só entra na Auditoria depois que termina de gravar; se você já estava com a tela aberta, recarregue a lista para vê-la."),
      ] },
    ],
  },
  {
    id: "exportar-excel",
    titulo: "Exportar Excel",
    intro: [
      p("O botão “Exportar Excel” gera uma planilha (.xlsx) com o recorte exato dos filtros no momento do clique — busca, produto, pessoa, período, ação, área, loja e “Mostrar automáticos”. Enquanto houver algum filtro inválido, o botão fica desabilitado."),
    ],
    campos: [
      { campo: "limites_abas", rotulo: "Teto de 5.000 linhas e as 2 abas do arquivo", ajuda: [
        p("Cada exportação traz até 5.000 linhas da Auditoria. Se houver mais registros com os filtros atuais, o arquivo para nas 5.000 primeiras linhas e avisa na tela e na aba “Resumo” para você refinar o período, a pessoa ou a área e exportar de novo."),
        { tipo: "lista", itens: [
          "Aba “Auditoria”: 1 linha por alteração registrada, com 11 colunas (Quando, Quem, Origem, Loja, Ação, Área, Produto ou registro, Entidade, Descrição, Alterações e Avisos).",
          "Aba “Resumo”: data e hora da geração, número de linhas, todos os filtros aplicados e os avisos de corte ou sigilo (teto de 5.000 linhas, gravações com mais de 500 alterações, busca nos 200 produtos, valores escondidos e automáticos de fora).",
        ] },
        p("O arquivo baixa com o nome auditoria-AAAAMMDD-HHMM.xlsx (data e hora no horário da loja). Os valores de custo e preço escondidos para o seu acesso continuam escondidos no Excel como “sem permissão para ver valores”."),
      ] },
      { campo: "registro_exportacao", rotulo: "A própria exportação fica registrada na Auditoria", ajuda: [
        p("Toda exportação para Excel gera um registro na própria Auditoria com a ação “Exportou”, guardando quem exportou, a data e hora, os filtros usados e o número de linhas baixadas."),
        p("Sem registro, sem download: se o registro da exportação falhar (ou se falhar a leitura de alguma página ou dos nomes), nenhum arquivo é baixado e aparece um aviso de erro com “Tentar de novo”."),
      ] },
    ],
  },
  {
    id: "falhas-registro",
    titulo: "Alerta de falhas de registro e ações críticas",
    intro: [
      p("O sistema monitora se alguma tentativa de gravar na Auditoria falhou e protege as ações críticas para que nenhuma delas aconteça sem rastro."),
    ],
    campos: [
      { campo: "alerta_24h", rotulo: "Alerta de falhas nas últimas 24 horas", quando: "só super admin", ajuda: [
        p("Quando houve alguma falha ao gravar na Auditoria nas últimas 24 horas, o super admin vê o alerta “N falhas de registro nas últimas 24 horas” no topo da tela, com o botão “Ver as falhas” para abrir os detalhes (horário, área/operação, mensagem, pessoa e loja)."),
        p("Sem falhas nas últimas 24 horas, o alerta não aparece. Os demais perfis não veem esse alerta."),
      ] },
      { campo: "acoes_criticas", rotulo: "Ações críticas barradas se o registro falhar", ajuda: [
        p("Nas ações mais sensíveis do sistema, se o registro na Auditoria falhar, a própria ação é barrada e não conclui — assim nada crítico fica sem histórico. Isso vale para:"),
        { tipo: "lista", itens: [
          "baixa de estoque;",
          "pagar parcela ou desfazer pagamento;",
          "fechar ou reabrir custo, preço e lacrado;",
          "alterar permissões ou usuários;",
          "exportar a Auditoria para Excel.",
        ] },
      ] },
    ],
  },
];

/** Telas dos módulos OTB, Integração, Exportar, Importar e Auditoria documentadas à mão. */
export const OUTROS_CONTEUDO: ConteudoTelas = {
  otb: OTB,
  integracao: INTEGRACAO,
  exportar_dados: EXPORTAR_DADOS,
  importar: IMPORTAR,
  auditoria: AUDITORIA,
};
