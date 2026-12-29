// Conteúdo do Manual — módulos Financeiro e Dashboard.
// Formato "guia de uso" (passo a passo + fio do processo), molde da tela Atributos (cadastro.ts):
// para-que-serve = o fluxo (de onde nascem as contas / como se lê o painel) + como-usar com blocos
// { tipo: "passos", itens: [...] } + os campos. Fiel aos componentes (financeiro.tsx, dashboard.tsx).
import { p, type ConteudoTelas, type SecaoConteudoManual } from "./tipos";

/* ===================================================================== */
/* FINANCEIRO — a mesma tela, com quatro abas (Calendário, OCs, Serviços, */
/* Resumo). São telas de PAGAR e acompanhar vencimentos.                 */
/* ===================================================================== */

const FINANCEIRO_CALENDARIO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "O fio do Financeiro",
    intro: [
      p("As contas a pagar não são digitadas aqui: elas NASCEM sozinhas das Ordens de Compra (tecidos, aviamentos, insumos, produto acabado e importado) e dos serviços de confecção. Cada parcela de uma OC ou de um serviço com vencimento vira uma conta. O Financeiro é onde você PAGA essas contas e ACOMPANHA os vencimentos — não é onde você as cria."),
      p("O Calendário espalha essas contas pelos dias do mês: cada conta aparece no seu dia de vencimento, com uma marca de cor. É a visão de QUANDO o dinheiro sai."),
      p("O Financeiro é uma tela só, com quatro abas no topo: Calendário (esta, a visão por dia), OCs (as contas de compra), Serviços (a mão de obra) e Resumo (o fechamento). Você troca de aba no topo; o que você vê e pode mexer em cada uma depende das suas permissões."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar o Calendário",
    intro: [p("A tela abre no mês atual. Use as setas para andar entre os meses; cada dia mostra as contas que vencem nele, com a marca de cor da situação.")],
    campos: [
      { campo: "ver_mes", rotulo: "Como ver o que vence no mês", ajuda: [
        { tipo: "passos", itens: [
          "Abra a aba Calendário (ela é a aba padrão de quem tem a permissão).",
          "Use as setas para a esquerda/direita no topo para trocar de mês.",
          "Leia os dias: cada conta aparece no seu dia de vencimento, colorida pela situação (pago, vence breve, vencido, a vencer — ver a legenda abaixo).",
          "O \"hoje\" é calculado no fuso da sua loja, não no do seu aparelho — então \"vencido\" e \"vence breve\" batem com o relógio da loja.",
        ] },
      ] },
      { campo: "abrir_conta", rotulo: "Como abrir e pagar uma conta pelo dia", ajuda: [
        { tipo: "passos", itens: [
          "Clique numa conta do dia (ou no próprio dia, que abre a lista das contas dele).",
          "No detalhe você confere os dados, ajusta o vencimento, marca como paga e vê o comprovante.",
          "Marcar como paga segue o mesmo diálogo das OCs (data do pagamento + comprovante opcional) — ver a aba OCs.",
          "Uma conta de SERVIÇO clicada no Calendário leva você para a aba Serviços, onde ela é tratada (só com a permissão de Serviços).",
        ] },
      ] },
    ],
  },
  {
    id: "estados",
    titulo: "As marcas do dia (pago, vence breve, vencido, a vencer)",
    intro: [p("Cada conta aparece no seu dia de vencimento com uma marca de cor e um ícone. São quatro situações, sempre com o mesmo ícone na legenda, no detalhe do dia e nas tabelas das outras abas.")],
    campos: [
      { campo: "pago", rotulo: "Pago", ajuda: [p("A parcela já foi paga. O status \"pago\" é definido quando você marca a conta como paga — não vem sozinho.")] },
      { campo: "vence_breve", rotulo: "Vence em ≤ 3 dias", ajuda: [p("A conta ainda não foi paga e vence nos próximos 3 dias. É um realce dentro de \"a vencer\" — serve de alerta, não muda o status.")] },
      { campo: "vencido", rotulo: "Vencido", ajuda: [p("A conta não foi paga e a data de vencimento já passou. O dia de hoje é calculado no fuso da sua loja.")] },
      { campo: "a_vencer", rotulo: "A vencer", ajuda: [p("A conta ainda não foi paga e o vencimento é mais de 3 dias à frente.")] },
    ],
  },
];

const FINANCEIRO_PARCELAS: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Para que serve a aba OCs",
    intro: [
      p("A aba OCs lista as parcelas a pagar das Ordens de Compra — tecidos, aviamentos, insumos, produto acabado e importado. É aqui que você quita as contas de COMPRA: vê o que vence, marca como pago e anexa o comprovante."),
      p("As parcelas chegam prontas da OC: quando a compra tem prazo (30/60/90…) e a Nota de Entrada, o sistema já distribui as parcelas e calcula os vencimentos. Você não digita parcela — você paga a que já existe."),
      p("Serviços de confecção têm aba própria (Serviços). Aqui só entram as parcelas das OCs."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar a aba OCs",
    intro: [p("A lista traz uma linha por parcela, com filtros (origem, fornecedor, status, período) no topo e os totais no rodapé. Pagar e desmarcar o pagamento são as duas ações centrais — e são permissão de EDIÇÃO do Financeiro (quem só tem a visão vê os valores, mas não mexe).")],
    campos: [
      { campo: "marcar_pago", rotulo: "Como marcar uma parcela como paga", ajuda: [
        { tipo: "passos", itens: [
          "Na linha da parcela, clique em \"Marcar pago\".",
          "No diálogo, confirme a data do pagamento (já vem preenchida com o dia de hoje, no fuso da loja).",
          "Se quiser, anexe o comprovante (imagem ou PDF) — é opcional e pode ser anexado depois também.",
          "Confirme. A parcela passa a \"pago\" e some das contas em aberto; a data do pagamento aparece na coluna Pagamento.",
        ] },
      ] },
      { campo: "comprovante_depois", rotulo: "Como anexar (ou trocar) o comprovante depois", ajuda: [
        { tipo: "passos", itens: [
          "Numa parcela já paga, clique no ícone de anexar na linha (ou no detalhe da parcela).",
          "Escolha o arquivo (imagem ou PDF). Se já havia um comprovante, o novo substitui o atual.",
          "Confirme. O comprovante-imagem abre ampliado ao clicar em \"Ver comprovante\".",
        ] },
      ] },
      { campo: "desmarcar", rotulo: "Como desmarcar um pagamento", ajuda: [
        { tipo: "passos", itens: [
          "Na linha (ou no detalhe), clique em \"Desmarcar\".",
          "Confirme no aviso \"Tem certeza?\" — desmarcar DESFAZ: a parcela volta a \"a pagar\" e a data do pagamento some.",
          "Atenção: numa parcela paga de uma OC de tecido CANCELADA, desmarcar fica bloqueado (a parcela sumiria da lista) — o botão explica o motivo.",
        ] },
      ] },
      { campo: "ajustar_vencimento", rotulo: "Como ajustar um vencimento à mão", ajuda: [
        { tipo: "passos", itens: [
          "Abra o detalhe da parcela (não paga — parcela paga não tem o vencimento editável).",
          "Edite a data de vencimento (é permissão do Financeiro).",
          "A partir daí essa data passa a ser RESPEITADA: recalcular as parcelas, mudar a Data da Nota ou o prazo não mexe mais nela — só as outras parcelas se ajustam. O valor não muda.",
          "Para voltar ao cálculo pela Nota + prazo, use \"Voltar ao cálculo automático\" no detalhe da parcela (confirme no aviso).",
        ] },
      ] },
    ],
  },
  {
    id: "colunas",
    titulo: "As colunas da lista",
    campos: [
      { campo: "status", rotulo: "Status (A pagar · Pago · Vencido)", ajuda: [p("A situação da parcela. \"Vencido\" e \"A pagar\" não são escolhidos à mão: saem da data de vencimento comparada com hoje. \"Pago\" aparece quando a conta é marcada como paga.")] },
      { campo: "vencimento", rotulo: "Vencimento", quando: "editável", ajuda: [
        p("A data em que a parcela vence. Por padrão é calculada pela OC: Data da Nota de Entrada mais o prazo do fornecedor; sem a Nota, vale a data de entrega ou do pedido."),
        p("Pode ser ajustada à mão (ver \"Como ajustar um vencimento\" acima). Parcela já paga não é editável."),
      ] },
      { campo: "provisoria", rotulo: "Vencimento provisório", quando: "quando falta a Nota", ajuda: [p("Quando a OC foi recebida mas ainda não tem a Data da Nota de Entrada, a parcela ganha a tag de vencimento provisório: a data mostrada é uma estimativa até a Nota chegar.")] },
      { campo: "valor", rotulo: "Valor", ajuda: [p("O valor da parcela. Não muda ao ajustar o vencimento.")] },
      { campo: "pagamento", rotulo: "Pagamento", ajuda: [p("A data em que a parcela foi paga, preenchida ao marcar como pago. Fica \"—\" enquanto a conta não foi paga.")] },
    ],
  },
];

const FINANCEIRO_SERVICOS: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Para que serve a aba Serviços",
    intro: [
      p("A aba Serviços lista as contas a pagar dos serviços de confecção (terceirizados): a mão de obra das oficinas e prestadores. É onde essas parcelas são quitadas, separadas das compras (OCs)."),
      p("Uma parcela de serviço só entra no Financeiro depois que a etapa correspondente é CONCLUÍDA (o serviço passa pelo seu fluxo antes de virar conta a pagar — oficina, por exemplo, entra após a Expedição). Ou seja: a conta nasce do serviço feito, você só paga."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar a aba Serviços",
    intro: [p("Funciona como a aba OCs, com os mesmos diálogos de pagar/desmarcar. Os filtros (fornecedor, status, período) encolhem a lista e os totais do rodapé junto.")],
    campos: [
      { campo: "marcar_pago", rotulo: "Como marcar um serviço como pago", ajuda: [
        { tipo: "passos", itens: [
          "Na linha da parcela do serviço, clique em \"Marcar pago\".",
          "Confirme a data do pagamento e, se quiser, anexe o comprovante (igual ao das OCs).",
          "Confirme. A parcela vira \"pago\".",
        ] },
      ] },
      { campo: "desmarcar", rotulo: "Como desmarcar o pagamento de um serviço", ajuda: [
        { tipo: "passos", itens: [
          "Clique em \"Desmarcar\" na linha ou no detalhe.",
          "Confirme no aviso \"Tem certeza?\" — a parcela volta a \"a pagar\".",
        ] },
      ] },
      { campo: "ajustar_vencimento", rotulo: "Como ajustar o vencimento à mão", ajuda: [
        { tipo: "passos", itens: [
          "Edite a data de vencimento de uma parcela não paga (permissão do Financeiro).",
          "A data ajustada passa a ser respeitada: mudar a entrega ou o prazo do serviço não mexe nela, só nas outras parcelas.",
          "Use \"Voltar ao automático\" para desfazer — a parcela ganha o selo \"ajustado à mão\" enquanto a data for manual.",
        ] },
      ] },
    ],
  },
  {
    id: "colunas",
    titulo: "As colunas da lista",
    campos: [
      { campo: "fornecedor", rotulo: "Fornecedor / Prestador", ajuda: [p("Quem presta o serviço. Serve de filtro para ver as contas de uma oficina específica.")] },
      { campo: "servico", rotulo: "Serviço · REF", ajuda: [p("O serviço e o produto (REF) a que a parcela se refere.")] },
      { campo: "vencimento", rotulo: "Vencimento", quando: "editável", ajuda: [p("A data em que a parcela vence, calculada pela entrega e pelo prazo do serviço. Pode ser ajustada à mão; parcela paga não é editável.")] },
      { campo: "valor", rotulo: "Valor", ajuda: [p("O valor da parcela do serviço.")] },
    ],
  },
  {
    id: "totais",
    titulo: "Totais do rodapé",
    intro: [p("No rodapé a aba mostra os totais do que está filtrado, separando Pago e A pagar, além do total geral. Os filtros (fornecedor, status, período) encolhem esses totais junto com a lista.")],
  },
];

const FINANCEIRO_RESUMO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Para que serve o Resumo",
    intro: [
      p("O Resumo é a visão de FECHAMENTO: soma o que você deve e o que já pagou, juntando as parcelas de OCs e de serviços num só lugar — totais a pagar, pago e vencido, com um gráfico por mês de vencimento para você ver em que meses o caixa aperta."),
      p("É uma tela de LEITURA (não se paga por aqui — isso é nas abas OCs e Serviços). Serve para enxergar o conjunto."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como ler o Resumo",
    intro: [p("Escolha o recorte no topo e leia os totais e o gráfico. No celular, o Resumo abre com as contagens e as próximas parcelas (as não pagas mais urgentes primeiro).")],
    campos: [
      { campo: "filtrar", rotulo: "Como filtrar o que entra no Resumo", ajuda: [
        { tipo: "passos", itens: [
          "Use o seletor de origem no topo para escolher que contas entram: só as de um tipo de OC (Tecidos, Aviamentos, Insumos, Produto Acabado, Produto Importado), só as de Serviços, ou todas.",
          "Afine ainda por fornecedor, mês e intervalo de datas.",
          "Os totais e o gráfico encolhem junto com o filtro — serve para olhar o investimento por tipo separadamente.",
        ] },
      ] },
      { campo: "ler_grafico", rotulo: "Como ler o gráfico por mês", ajuda: [p("O gráfico distribui os valores por mês de vencimento, separando pago, a pagar e vencido — você vê em que meses as contas se concentram.")] },
    ],
  },
  {
    id: "totais",
    titulo: "Os totais",
    campos: [
      { campo: "a_pagar", rotulo: "A pagar", ajuda: [p("A soma das parcelas em aberto que ainda não venceram, dentro do filtro.")] },
      { campo: "pago", rotulo: "Pago", quando: "conta pelo vencimento", ajuda: [
        p("A soma das parcelas pagas cujo VENCIMENTO cai no período filtrado."),
        p("Atenção: o Dashboard conta o pago pela data do PAGAMENTO, por isso os dois totais podem não bater — não é erro, é critério diferente."),
      ] },
      { campo: "vencido", rotulo: "Vencido", ajuda: [p("A soma das parcelas não pagas cujo vencimento já passou.")] },
    ],
  },
];

/* ===================================================================== */
/* DASHBOARD — abas por gestor + as permissões de DADOS ("Dados: …").     */
/* As abas por gestor são painéis de LEITURA: o Manual explica COMO LER.  */
/* ===================================================================== */

const DASHBOARD_DESENVOLVIMENTO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "O que a aba Desenvolvimento mostra",
    intro: [
      p("A aba Desenvolvimento é o painel do gestor de Criação — uma tela de LEITURA. Ela abre com a \"Ação de hoje\": o que está travado contra o prazo (SLA), o que está em atenção, o que já está pronto para lançar e qual é o maior gargalo — e sugere o que destravar primeiro."),
      p("Mostra também os produtos por etapa do quadro (kanban) e o funil da coleção. As listas longas viram top-N (os primeiros do ranking); clicar num item leva ao Desenvolvimento para ver o detalhe."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como ler esta aba",
    intro: [
      p("Comece pela \"Ação de hoje\" no topo: ela responde \"o que eu faço agora?\". Depois desça para os produtos por etapa e o funil."),
      p("Filtre por Coleção (e Subcoleção) no topo para focar numa coleção. Clique num cartão/linha para abrir aquele produto no Desenvolvimento. Os números dependem das permissões de Dados: Coleção e Dados: Produção (ver abaixo)."),
    ],
  },
];

const DASHBOARD_PRODUCAO_QUALIDADE: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "O que a aba Produção & Qualidade mostra",
    intro: [
      p("A aba Produção & Qualidade é o painel do gestor de PCP — tela de LEITURA. Abre com a \"Ação de hoje\": CQ pendente, Direcionamento a fazer, entregas no prazo e defeito médio."),
      p("Segue com o WIP na rua por idade (há quanto tempo cada lote está fora), o ranking de oficinas e a meta da coleção. As contagens de CQ e Direcionamento espelham exatamente o que as telas de Expedição e Direcionamento mostram, para o painel bater com a operação."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como ler esta aba",
    intro: [
      p("Leia a \"Ação de hoje\" para saber o que priorizar (CQ e Direcionamento pendentes). O WIP por idade mostra o que está parado há mais tempo; o ranking de oficinas, quem entrega melhor."),
      p("Filtre por Coleção/Subcoleção para focar. Depende da permissão de Dados: Produção."),
    ],
  },
];

const DASHBOARD_COMERCIAL_COLECAO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "O que a aba Comercial & Coleção mostra",
    intro: [
      p("A aba Comercial & Coleção é o painel do gestor comercial — tela de LEITURA. Abre com o resultado da coleção (poder de venda, margem, lucro e ticket) e detalha por linha: poder de venda (planejado × realizado) e margem contra a faixa cadastrada."),
      p("A matemática é a mesma do preço efetivo (custo → markup → venda). Para os números aparecerem preenchidos, precisa das permissões de Dados: Custos e Dados: Comercial."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como ler esta aba",
    intro: [
      p("Leia o resultado geral da coleção no topo e, na tabela, compare por linha o planejado × realizado e a margem contra a faixa (Mínimo/Ideal/Máximo) cadastrada."),
      p("Filtre por Coleção e Subcoleção para olhar uma coleção de cada vez. Sem as permissões de Dados: Custos/Comercial, as colunas de números ficam vazias mesmo com a aba liberada."),
    ],
  },
];

const DASHBOARD_CUSTO_FINANCEIRO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "O que a aba Custo & Financeiro mostra",
    intro: [
      p("A aba Custo & Financeiro é o painel do gestor de controladoria — tela de LEITURA. Abre com a \"Ação de hoje\": a pagar em aberto e vencendo em 30 dias, estoque parado em R$, investido em matéria-prima e % pago."),
      p("Compara custo previsto × real nos produtos mais divergentes e mostra o a pagar dos próximos meses. Atenção: o \"pago\" aqui conta pela data do PAGAMENTO (o Resumo do Financeiro conta pelo VENCIMENTO), então os dois podem divergir — não é erro, é critério diferente."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como ler esta aba",
    intro: [
      p("Comece pela \"Ação de hoje\" (quanto vence em 30 dias, quanto está parado em estoque). Depois veja os produtos onde o custo real mais se afastou do previsto e o a pagar dos próximos meses."),
      p("Use o seletor de período no topo. Depende das permissões de Dados: Financeiro e Dados: Custos."),
    ],
  },
];

const DASHBOARD_LEADTIME: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "O que a aba Leadtime mostra",
    intro: [
      p("A aba Leadtime é uma tela de LEITURA: mostra quanto TEMPO cada produto leva em cada etapa — as médias por fase nos cartões, o detalhamento por item e a tabela de SLA por produto e etapa —, para encontrar onde o processo demora."),
      p("As metas (SLA ideal em dias) vêm direto de Config da Loja › Leadtime (e do SLA da Subcategoria 1 na etapa de Serviços configurada) — sem precisar cadastrar duas vezes."),
      p("Traz ainda o SLA por prestador de serviço: tempo médio, atrasos, entregas e taxa de defeito."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como ler esta aba",
    intro: [
      p("Olhe as médias por fase nos cartões para achar a etapa mais lenta; desça para a seção \"SLA por produto e etapa\" para conferir os dias corridos de cada produto e baixar a planilha Excel."),
      p("Um filtro global (coleção, subcoleção, lançamento — mostrado com o nome configurado em Cadastro › Atributos — e origem Interno / Acabado / Importado) move os cartões, o resumo e as tabelas JUNTOS — ajuste ali para comparar o mesmo recorte em toda a aba."),
    ],
    campos: [
      { campo: "sla_resumo", rotulo: "Resumo por etapa (média e gargalos)", ajuda: [
        p("Mostra, para cada etapa na origem e filtro ativos, quantos produtos passaram por ela, a média real em dias, o SLA ideal, o desvio médio (média − SLA, positivo = atraso) e a % no prazo."),
        p("A lista vem ordenada pelo pior atraso médio (e depois menor % no prazo) e destaca em vermelho as etapas gargalo — para você enxergar imediatamente onde o fluxo está travando."),
        p("O resumo conta todos os produtos do filtro global e da busca. O botão \"Só com atraso\" NÃO muda estes números: ele só esconde produtos na tabela logo abaixo (se mudasse, o resumo olharia só os produtos atrasados e nunca mostraria uma etapa no prazo)."),
      ] },
      { campo: "sla_tabela_produtos", rotulo: "Tabela por produto × etapa", ajuda: [
        p("Lista cada produto (REF, Produto, Coleção), os dias corridos gastos em cada etapa na ordem do fluxo e o Total em dias. Células que ultrapassaram o SLA da etapa ganham destaque com ▲; passe o mouse para ver o SLA e o desvio em dias."),
        p("Use a busca rápida por REF/produto/coleção e o filtro \"Só com atraso\" para focar nos itens atrasados. O \"Só com atraso\" só esconde linhas desta tabela: o rodapé e o Resumo por etapa continuam com todos os produtos do recorte (a busca vale para os dois)."),
        p("O \"Total (dias)\" de cada produto soma TODAS as etapas mostradas, inclusive as que não têm SLA (por exemplo, a Compra dos produtos Acabado e Importado). Já o SLA ideal e o desvio só contam as etapas que têm prazo. Por isso o rodapé tem quatro linhas: Média (dias); Média nas etapas com prazo (dias), que é o total só das etapas com SLA; SLA ideal (dias); e Desvio médio (dias). A conta fecha em cada coluna: Média nas etapas com prazo − SLA ideal = Desvio médio. Exemplo: compra 20 dias + CQ feito em 7 dias com SLA de 5 dias dá Total de 27 dias, 7 dias nas etapas com prazo e desvio de +2 dias (7 − 5)."),
      ] },
      { campo: "sla_exportar_excel", rotulo: "Exportar Excel", ajuda: [
        { tipo: "passos", itens: [
          "Ajuste os filtros desejados (coleção, subcoleção, lançamento, origem, busca ou \"Só com atraso\").",
          "Clique em \"Exportar Excel\" no cabeçalho da seção SLA por produto e etapa.",
          "O sistema baixa um arquivo no padrão leadtime-sla-AAAAMMDD-HHMM.xlsx (no fuso da loja) com 2 abas: \"SLA por produto\" (dias numéricos por etapa + Total de todas as etapas + rodapé de Média, Média nas etapas com prazo, SLA ideal e Desvio médio) e \"Resumo por etapa\" (médias, % no prazo e coluna Gargalo Sim/Não).",
          "O \"Só com atraso\" esconde produtos só da aba \"SLA por produto\". A aba \"Resumo por etapa\" (e o rodapé da primeira aba) sempre usam todos os produtos do recorte, com ou sem esse botão.",
        ] },
      ] },
    ],
  },
];

const DASHBOARD_RELATORIOS: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "O que a aba Relatórios faz",
    intro: [
      p("A aba Relatórios é a mais livre do Dashboard: em vez de um painel pronto, VOCÊ monta o relatório. Você escolhe o que quer cruzar (até 5 eixos aninhados — por exemplo Coleção › Categoria › Cor) e o que quer medir (nº de produtos, peças, custo, preço, lead time…), e o sistema devolve uma tabela em árvore, um gráfico e os totais (KPIs). O resultado pode ser impresso e baixado."),
      p("O fio é: MONTAR (período + filtros + eixos + medidas + tipo de gráfico) → GERAR → ler o resultado → SALVAR se for útil de novo. A aba tem duas visões no topo: Montar e Salvos."),
      p("Um relatório pode ter VÁRIOS BLOCOS: cada bloco é um cruzamento (eixos + medidas + gráfico) e o conjunto forma um documento único, que você gera, imprime e baixa de uma vez — por exemplo mix, custo e prazo da mesma coleção juntos."),
      p("Os relatórios são só de LEITURA: gerar um relatório não altera nenhum produto, OC ou estoque."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como montar um relatório",
    intro: [p("Na visão Montar, preencha de cima para baixo. Nada é calculado até você clicar em Gerar relatório.")],
    campos: [
      { campo: "periodo_filtros", rotulo: "Período e filtros", ajuda: [
        { tipo: "passos", itens: [
          "Escolha o PERÍODO e a base de datas dele: o mês/ano do card, a data de lançamento (planejada), a data de lançamento real ou a data de criação do produto.",
          "Se quiser recortar, use os FILTROS: coleção, subcoleção, linha, grupo, categoria, estilista, etapa, origem, tonalidade (Claro, Médio, Escuro ou Sem tonalidade), lançado (sim/não), incluir reprovados e versões. Os filtros de lista aceitam várias opções ao mesmo tempo e a sua seleção é lembrada na próxima vez que você voltar.",
          "Sem filtro marcado, o relatório considera tudo o que cai no período.",
        ] },
      ] },
      { campo: "eixos", rotulo: "Eixos (o cruzamento)", ajuda: [
        p("Os eixos definem como os números se abrem: o 1º eixo é o nível de cima da árvore, o 2º abre dentro dele, e assim por diante, até 5 níveis. A lista de eixos vem agrupada por tipo: produto, material, cor, tempo e processo."),
        { tipo: "passos", itens: [
          "Adicione o 1º eixo (ex.: Coleção) e, se quiser abrir mais, o 2º, 3º… (ex.: Categoria, depois Cor).",
          "A ORDEM importa: Coleção › Categoria não é o mesmo que Categoria › Coleção. Reordene ou remova um eixo se o resultado não for o que você esperava.",
          "Eixos de material e cor (tecido, aviamento, cor, tonalidade) cruzam o produto com a composição dele; um mesmo produto pode aparecer em mais de uma linha (um por cor ou tonalidade, por exemplo), mas o total de produtos não é inflado. Variantes sem tonalidade cadastrada na Cor apelido caem em “— (sem tonalidade)”.",
        ] },
        p("O eixo “Etapa (Planejamento)” mostra o Status do produto no Planejamento, com os nomes da tela: Em planejamento, Em desenvolvimento, Aprovado, Lacrado e Reprovado (produto sem status cai em “— (sem etapa)”). O produto lacrado deixa de contar em “Em desenvolvimento” e “Aprovado” e vai para “Lacrado” (se estiver reprovado, conta em “Reprovado”). Não é o eixo “Etapa (Desenvolvimento)”, que mostra a coluna do quadro em que o produto está."),
      ] },
      { campo: "medidas", rotulo: "Medidas (o que contar)", ajuda: [
        p("As medidas são os números de cada linha da árvore: nº de produtos, peças, custo, preço, lead time e outras. Marque uma ou várias."),
        p("Medidas de CUSTO e de PREÇO só aparecem para quem tem a permissão de dados correspondente (Dados: Custos e as permissões de preço de venda). Sem ela, a medida aparece desabilitada, com o motivo (\"Sem permissão para ver custo\", por exemplo) e, se vier numa configuração salva por outra pessoa, o valor sai em branco com um aviso — a proteção vale no servidor, não só na tela."),
      ] },
      { campo: "grafico", rotulo: "Tipo de gráfico", ajuda: [
        { tipo: "lista", itens: [
          "Barras, Barras empilhadas, Barras horizontais: comparam valores entre categorias.",
          "Pizza e Rosca: mostram a participação de cada parte no todo (use com poucas fatias).",
          "Linha (evolução no tempo): só funciona quando o 1º eixo é de TEMPO (mês, ano, lançamento…). O eixo “Lançamento” mostra o NOME configurado em Cadastro › Atributos › Lançamentos.",
          "Só tabela: sem gráfico, apenas a árvore de números.",
        ] },
      ] },
      { campo: "gerar", rotulo: "Gerar relatório", ajuda: [
        { tipo: "passos", itens: [
          "Confira período, filtros, eixos, medidas e gráfico.",
          "Clique em Gerar relatório. Se o resultado passar de 2.000 linhas, aparece um aviso amarelo mostrando só as primeiras — refine o período ou os filtros para ver o restante.",
          "Mudou algo no construtor? Gere de novo: o resultado na tela é sempre o da última geração.",
        ] },
      ] },
    ],
  },
  {
    id: "composto",
    titulo: "Relatório com vários blocos",
    intro: [p("Para juntar mais de um cruzamento num só relatório, monte um bloco de cada vez e adicione ao relatório.")],
    campos: [
      { campo: "fluxo_composto", rotulo: "Montar, adicionar e repetir", ajuda: [
        { tipo: "passos", itens: [
          "Monte um bloco (eixos, medidas e gráfico) e clique em Adicionar ao relatório.",
          "Repita para cada cruzamento que quiser: o relatório aceita até 20 blocos.",
          "Reordene os blocos arrastando ou com as setas ↑ e ↓; a ordem da lista é a ordem do relatório impresso e das abas do arquivo baixado.",
          "Clique em Gerar relatório todo para calcular todos os blocos de uma vez (Gerar este bloco calcula só o que está em edição).",
          "Imprimir e Baixar passam a valer para o DOCUMENTO INTEIRO (todos os blocos, na ordem), não só para um bloco.",
        ] },
      ] },
      { campo: "filtros_composto", rotulo: "Filtros do relatório e do bloco", ajuda: [
        { tipo: "lista", itens: [
          "O período e os filtros do relatório valem para TODOS os blocos.",
          "Se um bloco precisar de um recorte só dele, escolha \"Filtrar só este bloco\" (acima dos filtros) e ajuste o período e os filtros dele — os outros blocos não mudam. Para voltar, escolha \"Filtros do relatório (todos os blocos)\".",
        ] },
      ] },
      { campo: "salvar_composto", rotulo: "Salvar o relatório composto", ajuda: [
        p("Ao salvar, o documento guarda TODOS os blocos, a ordem e os filtros de cada um. Ao abrir um relatório salvo, os blocos voltam como estavam. Relatórios salvos antes desta novidade abrem normalmente, como um relatório de 1 bloco."),
      ] },
    ],
  },
  {
    id: "resultado",
    titulo: "Lendo o resultado, imprimindo e baixando",
    intro: [
      p("O resultado traz três coisas: os KPIs do total (os números gerais do recorte), o gráfico e a tabela em árvore."),
    ],
    campos: [
      { campo: "arvore", rotulo: "Tabela em árvore", ajuda: [
        { tipo: "lista", itens: [
          "Cada linha do 1º eixo pode ser expandida para mostrar o 2º nível, e assim até o último.",
          "As linhas de cima trazem o SUBTOTAL do que há embaixo.",
          "Cada linha mostra também a % do pai: quanto ela representa dentro da linha acima dela.",
        ] },
      ] },
      { campo: "imprimir_baixar", rotulo: "Imprimir e Baixar", ajuda: [
        { tipo: "lista", itens: [
          "Imprimir gera uma folha A4 (KPIs, gráfico e tabela) para salvar em PDF ou imprimir. O botão só aparece no computador; no celular, use Baixar.",
          "Baixar entrega os números em arquivo de planilha (CSV ou Excel), com valores numéricos prontos para somar e filtrar, mais uma linha de Total geral.",
          "Os dois ficam desabilitados até você gerar um relatório e usam sempre o último resultado gerado (com o título do relatório aberto, se houver).",
        ] },
      ] },
    ],
  },
  {
    id: "salvos",
    titulo: "Salvar, abrir e prontos de fábrica",
    intro: [
      p("Um relatório que você vai querer de novo não precisa ser remontado: clique em Salvar. Na visão Salvos ficam três blocos: Prontos de fábrica, Da loja e Meus."),
    ],
    campos: [
      { campo: "salvar", rotulo: "Salvar um relatório", ajuda: [
        { tipo: "passos", itens: [
          "Monte o relatório e clique em Salvar. Dê um nome (e, se quiser, uma descrição).",
          "Escolha a visibilidade: Privado (só você vê) ou Da loja (todos da loja podem abrir).",
          "Salvar guarda a configuração (período, filtros, eixos, medidas e gráfico), não os números — ao abrir, você gera de novo e vê os dados de hoje.",
          "Se você abriu um relatório seu, Salvar atualiza o mesmo (ou use Salvar como novo para criar uma cópia). Se abriu um pronto de fábrica ou um da loja de outra pessoa, Salvar cria uma cópia sua.",
        ] },
      ] },
      { campo: "gerenciar", rotulo: "Abrir, renomear, compartilhar e excluir", ajuda: [
        { tipo: "lista", itens: [
          "Abrir devolve o construtor já preenchido com aquela configuração, pronto para ajustar e Gerar.",
          "Nos relatórios SEUS (bloco Meus) você pode Renomear, alternar entre Privado e Da loja (Compartilhar com a loja / Tornar privado) e Excluir.",
          "Os relatórios Da loja de outras pessoas você abre e copia, mas não altera; só o autor ou um administrador da loja pode excluí-los.",
          "Excluir pede confirmação.",
        ] },
      ] },
      { campo: "prontos", rotulo: "Prontos de fábrica", ajuda: [
        p("Vêm com o sistema, para você não começar do zero. Ficam agrupados em: Relatórios compostos (vários blocos), Mix de produtos, Material, Cor, Custo e preço, Processo e lead time e Produção. Cada um mostra o nome e uma descrição do que responde. Os relatórios compostos de fábrica são Panorama da coleção, Saúde de custo e Produção & prazo; os demais abrem como relatórios de 1 bloco."),
        { tipo: "lista", itens: [
          "Abrir: carrega o pronto no construtor (com todos os blocos, se for composto) para você gerar e, se quiser, ajustar.",
          "Salvar cópia: cria um relatório SEU a partir dele, que você pode editar à vontade.",
          "Os prontos são só de leitura (não dá para alterá-los nem excluí-los) e os de custo e preço respeitam a mesma regra de permissão das medidas.",
        ] },
      ] },
    ],
  },
  {
    id: "expurgo",
    titulo: "Quando um relatório salvo é apagado",
    intro: [
      p("Para a lista não virar um arquivo morto, relatórios salvos que ninguém abre há 6 meses são APAGADOS automaticamente. Abrir o relatório reinicia o prazo de 6 meses. A tela mostra um aviso fixo sobre isso e, se algum dos seus tiver sido apagado, informa quantos."),
      p("Os prontos de fábrica nunca expiram. Se um relatório é importante, o jeito de mantê-lo vivo é simplesmente abri-lo de vez em quando."),
    ],
  },
];

/* --- As seis permissões de DADOS ("Dados: …"): não são telas próprias --- */
// Rótulo "Dados: …" no editor de permissões. Cada uma libera os NÚMEROS de uma ou mais abas.

const DADOS_INTRO =
  "Esta não é uma tela: é uma permissão de DADOS do Dashboard. Ela controla QUAIS números aparecem nas abas por gestor. Sem ela, a aba abre, mas o gráfico/coluna que depende desses dados fica vazio ou sem permissão — mesmo com a aba liberada.";

const DASHBOARD_COLECAO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Dados: Coleção",
    intro: [p(DADOS_INTRO), p("Alimenta o funil e os números de coleção da aba Desenvolvimento.")],
  },
];

const DASHBOARD_ESTOQUE: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Dados: Estoque",
    intro: [p(DADOS_INTRO), p("Permissão de dados de estoque do Dashboard. Fica listada junto de Custo & Financeiro (vizinha do estoque parado), mas hoje nenhuma aba consome esses números diretamente.")],
  },
];

const DASHBOARD_PRODUCAO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Dados: Produção",
    intro: [p(DADOS_INTRO), p("Alimenta os números de produção das abas Desenvolvimento e Produção & Qualidade (kanban, WIP, ranking de oficinas).")],
  },
];

const DASHBOARD_FINANCEIRO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Dados: Financeiro",
    intro: [p(DADOS_INTRO), p("Alimenta os números financeiros da aba Custo & Financeiro (a pagar, investido, % pago).")],
  },
];

const DASHBOARD_CUSTOS: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Dados: Custos",
    intro: [
      p(DADOS_INTRO),
      p("Alimenta os números de custo das abas Comercial & Coleção e Custo & Financeiro. Junto com Dados: Comercial, também libera ver o custo no card do produto, fora do Dashboard."),
    ],
  },
];

const DASHBOARD_COMERCIAL: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Dados: Comercial",
    intro: [
      p(DADOS_INTRO),
      p("Alimenta os números comerciais (poder de venda, margem, lucro, ticket) da aba Comercial & Coleção. Junto com Dados: Custos, também libera ver o custo no card do produto, fora do Dashboard."),
    ],
  },
];

/** Telas dos módulos Financeiro e Dashboard documentadas à mão. */
export const FINANCEIRO_DASHBOARD_CONTEUDO: ConteudoTelas = {
  financeiro_calendario: FINANCEIRO_CALENDARIO,
  financeiro_parcelas: FINANCEIRO_PARCELAS,
  financeiro_servicos: FINANCEIRO_SERVICOS,
  financeiro_resumo: FINANCEIRO_RESUMO,
  dashboard_desenvolvimento: DASHBOARD_DESENVOLVIMENTO,
  dashboard_producao_qualidade: DASHBOARD_PRODUCAO_QUALIDADE,
  dashboard_comercial_colecao: DASHBOARD_COMERCIAL_COLECAO,
  dashboard_custo_financeiro: DASHBOARD_CUSTO_FINANCEIRO,
  dashboard_leadtime: DASHBOARD_LEADTIME,
  dashboard_relatorios: DASHBOARD_RELATORIOS,
  dashboard_colecao: DASHBOARD_COLECAO,
  dashboard_estoque: DASHBOARD_ESTOQUE,
  dashboard_producao: DASHBOARD_PRODUCAO,
  dashboard_financeiro: DASHBOARD_FINANCEIRO,
  dashboard_custos: DASHBOARD_CUSTOS,
  dashboard_comercial: DASHBOARD_COMERCIAL,
};
