// Conteúdo do Manual — módulos PCP e Expedição.
// Guia de uso (passo a passo + fio do processo), fiel às telas reais
// (Serviços, Oficina, Etapas PL, CQ, Direcionamento, Lançamentos, CQ do PCP) e às regras do CLAUDE.md.
// O "CQ do PCP" (Deploy F) é a tela PCP › CQ (`producao_cq_pcp`): as medidas da peça. NÃO é a Expedição (`producao_cq`, o antigo CQ): nunca escrever o nome antigo junto da Expedição.
import { p, lista, type ConteudoTelas, type SecaoConteudoManual } from "./tipos";

const SERVICOS: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Onde você controla a produção",
    intro: [
      p("Serviços é onde você acompanha a confecção de um produto depois que ele saiu da Explosão: cada serviço (corte, costura, acabamento…) com o fornecedor, o valor, a grade por tamanho × variante, as datas e a Ordem de Serviço (OS) impressa. É a primeira parada do fluxo de produção — depois dela vêm o Controle de Qualidade, o Direcionamento e os Lançamentos."),
      p("Os serviços ficam em duas abas — Pré (até a costura) e Pós (acabamento) — conforme a etapa de cada tipo de serviço. O produto fica “Finalizado” quando os serviços foram entregues e contados; só então ele segue para a Expedição."),
      p("A tela de entrada é uma lista dos produtos em confecção. Clicar numa linha abre o produto num painel lateral, onde você preenche tudo e, se precisar, imprime a OS."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [
      p("O trabalho é por BLOCO de serviço: você adiciona um bloco para cada serviço do produto (um para a costura, outro para o acabamento, etc.), escolhe quem faz, informa o valor e as quantidades, e acompanha as datas."),
    ],
    campos: [
      { campo: "abrir", rotulo: "Encontrar e abrir um produto", ajuda: [
        { tipo: "passos", itens: [
          "Use a busca (por REF ou nome) ou o botão “Filtrar” (coleção, mês, ano, status, peça teste) para achar o produto.",
          "Clique na linha do produto — ele abre num painel lateral à direita.",
          "No topo do painel, escolha a aba “Pré (até costura)” ou “Pós (acabamento)”.",
        ] },
      ] },
      { campo: "adicionar-bloco", rotulo: "Adicionar e preencher um bloco de serviço", ajuda: [
        { tipo: "passos", itens: [
          "No card “Categorias do Serviço”, clique na categoria que você quer (ex.: Costura) — isso cria um bloco para ela. Pode adicionar mais de um.",
          "No bloco, escolha “Interno” (feito em casa, mostra Responsável) ou “PL” (terceirizado, mostra o fornecedor).",
          "Se for PL, escolha a Empresa e, se houver, o Representante, e informe o Preço por metro/unidade.",
          "Preencha a Qtd Enviada e as datas (Data Enviado · Data Prevista · Data Entregue).",
          "Quando as peças voltarem, informe a Qtd Recebida e a Qtd Defeito.",
          "Se precisar da quantidade por tamanho e cor, ligue “Quantidade por tamanho e variante” — os totais passam a ser a soma da grade, que você preenche célula a célula.",
        ] },
      ] },
      { campo: "imprimir-os", rotulo: "Imprimir a Ordem de Serviço", ajuda: [
        p("O botão “Imprimir OS” (no topo do painel) gera o documento do fornecedor — com o que foi enviado, a grade e os dados do serviço. O botão “Ficha Técnica” imprime a ficha do produto."),
      ] },
      { campo: "salvar", rotulo: "Salvar", ajuda: [
        p("Clique em “Salvar” na barra de baixo. Se você fechar o painel com algo pendente, o sistema pergunta “Descartar alterações?”. O botão “Voltar uma etapa” devolve o produto para a Explosão (pede confirmação; fica bloqueado se já há parcela paga)."),
      ] },
      { campo: "travado-expedicao", rotulo: "Depois que o recebimento é confirmado na Expedição", quando: "produto interno", ajuda: [
        p("Depois que o recebimento é confirmado na Expedição, os serviços até a costura e a Explosão do produto ficam travados. Para mudar, desmarque a confirmação na Expedição; depois de mudar, confirme de novo."),
        p("Na aba Pré, a tela mostra o aviso em âmbar “O recebimento deste produto já foi confirmado na Expedição…” com o atalho “Abrir na Expedição” (abre em outra aba). Ficam desligados: a escolha do serviço (os botões de categoria e o “Remover bloco”), “Quantidade por tamanho e variante” e a grade, as três quantidades (Enviada, Recebida e Defeito), as três datas (Enviado, Prevista e Entregue) e o botão “Voltar uma etapa”. Seguem livres: o fornecedor ou responsável, o preço, o desconto, a multa, as notas, a observação, a peça de foto, a mão de obra e tudo da aba Pós. O que o sistema recusa fica sempre com o aviso em português, nunca com a mensagem técnica."),
        p("Se alguém confirmar (ou desmarcar) o recebimento com a tela aberta, ela trava (ou destrava) sozinha ao voltar para ela. Revenda e importado não têm essa trava nos serviços."),
      ] },
    ],
  },
  {
    id: "bloco-servico",
    titulo: "Campos de um bloco de serviço (referência)",
    intro: [p("Cada serviço do produto é um bloco: o fornecedor, o preço, as datas, a grade e o valor a pagar. O cabeçalho do bloco mostra a situação e o alerta de atraso quando a previsão passou sem entrega.")],
    campos: [
      { campo: "interno_pl", rotulo: "Interno · PL", ajuda: [p("“Interno” = feito na sua oficina (mostra o Responsável e esconde o fornecedor). “PL” = terceirizado (mostra Empresa e Representante).")] },
      { campo: "responsavel", rotulo: "Responsável", ajuda: [p("Quem é o responsável pelo serviço dentro da sua equipe (nos blocos Internos).")] },
      { campo: "empresa", rotulo: "Empresa · Representante (opcional)", ajuda: [p("O fornecedor do serviço: a empresa e, se for o caso, o representante dela. Trocar a empresa limpa o representante. Se não houver empresa cadastrada para o tipo de serviço, cadastre em Cadastro › Serviço.")] },
      { campo: "preco", rotulo: "Preço por metro/unidade", ajuda: [p("O valor combinado do serviço, por metro ou por peça. Multiplicado pela quantidade enviada, forma o custo bruto. Quando o preço entra sozinho pela aprovação da mão de obra no Planejamento, um selo “M.O. não aprovada” avisa enquanto a aprovação não acontece.")] },
      { campo: "qtd", rotulo: "Qtd Enviada · Qtd Recebida · Qtd Defeito", ajuda: [p("Quanto foi enviado, quanto voltou bom e quanto veio com defeito. Com “Quantidade por tamanho e variante” ligada, viram a soma da grade (Σ) e aparecem os campos “Qtd Cortada (Σ grade)” e “Saldo a receber (Σ)”.")] },
      { campo: "datas", rotulo: "Data Enviado · Data Prevista · Data Entregue", ajuda: [p("Quando o serviço foi enviado ao fornecedor, a previsão de volta e a data em que de fato voltou. A previsão sem entrega gera o alerta de atraso no cabeçalho.")] },
      { campo: "valores", rotulo: "Desconto total · Multa total · Prazo de Pagamento · Custo Total", ajuda: [p("O desconto e a multa ajustam o valor a pagar; o prazo (do fornecedor) define as parcelas que vão para o Financeiro; o Custo Total é o líquido (preço × enviada − desconto + multa). Ver valores é uma permissão à parte.")] },
      { campo: "observacao", rotulo: "Observação", ajuda: [p("Um texto livre sobre o serviço.")] },
      { campo: "nf", rotulo: "Notas Fiscais (NF de Saída · NF de Entrada)", quando: "serviço PL + módulo Etapas PL", ajuda: [p("Os números das notas de saída (ao enviar) e de entrada (ao receber). Aparecem nos serviços PL quando a loja usa as Etapas PL.")] },
      { campo: "peca_foto", rotulo: "Peça de foto (Previsão de entrega · Data entregue)", quando: "serviço PL + módulo Etapas PL", ajuda: [p("O acompanhamento da peça para foto: a previsão de entrega e a data em que ela chegou. Previsão vencida sem a data entregue acende o alerta de atraso.")] },
    ],
  },
  {
    id: "abas",
    titulo: "Abas Pré e Pós · Resumo",
    intro: [p("Os serviços são separados em duas abas pela etapa do tipo de serviço, e o cabeçalho resume a situação e o custo.")],
    campos: [
      { campo: "pre", rotulo: "Pré (até costura)", ajuda: [p("Os serviços até a costura (corte, costura…).")] },
      { campo: "pos", rotulo: "Pós (acabamento)", ajuda: [p("Os serviços de acabamento depois da costura. Se o produto “não tem acabamento” (marque o checkbox na aba Pós, quando não há blocos pós), ele é considerado Finalizado só com o Pré.")] },
      { campo: "status_resumo", rotulo: "Status Pré · Status Pós · Status Geral", ajuda: [p("A situação de cada etapa e a geral. O produto só fica Finalizado quando o Pré (e o Pós, se houver) estão prontos.")] },
      { campo: "custo_resumo", rotulo: "Custo real / peça · MO Aprovada (planejada)", ajuda: [p("O custo real por peça (incluindo serviços) e a mão de obra já aprovada. Ver custos é uma permissão à parte — quem não a tem vê “—”.")] },
      { campo: "molde", rotulo: "Observação de Partes do Molde", ajuda: [p("As instruções de corte / partes do molde, compartilhadas com a Oficina e a ficha de corte.")] },
    ],
  },
  {
    id: "peca-teste",
    titulo: "Peça Teste",
    intro: [p("O botão “Peça Teste”, no topo do painel, abre o acompanhamento das peças-teste do produto: cada tentativa registra o fornecedor, as datas e a aprovação, com Salvar próprio. A peça-teste movimenta só o estoque — não entra no custo, não gera conta a pagar.")],
  },
];

const APROVACAO_MO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "O portão do dinheiro da mão de obra",
    intro: [
      p("A Aprovação de mão de obra é a permissão (e a ação) de aprovar ou reprovar o custo da mão de obra de um produto, serviço por serviço. É um controle de dinheiro: enquanto a mão de obra não está aprovada, o produto não pode ser lançado."),
      p("Não é uma tela própria — os botões de aprovar/reprovar aparecem na mão de obra do produto, dentro do Sheet do Planejamento e nos cards de Produto Acabado/Importado. Quem não tem esta permissão vê os serviços, mas não aprova nem reprova."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar",
    intro: [
      p("Você decide cada serviço da mão de obra na própria linha, ali onde a mão de obra do produto é editada."),
    ],
    campos: [
      { campo: "aprovar-reprovar", rotulo: "Aprovar ou reprovar um serviço", ajuda: [
        { tipo: "passos", itens: [
          "Abra a mão de obra do produto (Sheet do Planejamento ou card de Produto Acabado/Importado).",
          "Na linha do serviço, clique em “Aprovar” para liberar o custo daquele serviço.",
          "Ou clique em “Reprovar” e informe o motivo — o serviço conta como decidido, mas mantém o produto fora do lançamento enquanto o custo não estiver aprovado.",
          "Com todos os serviços aprovados (e nada pendente), a mão de obra fica liberada e o produto pode ser lançado.",
        ] },
      ] },
      { campo: "reabre", rotulo: "Quando uma linha volta a pendente", ajuda: [
        p("Trocar o valor, o serviço ou o fornecedor de uma linha já decidida faz ela voltar sozinha a “pendente” — a tela avisa em âmbar antes de salvar. Voltar a pendente não exige esta permissão (apagar a linha, sim).")] },
    ],
  },
];

const OFICINA: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "A ficha da sua oficina interna",
    intro: [
      p("A Oficina é onde você acompanha a confecção feita na sua oficina interna: o responsável, o preço por peça, as quantidades enviadas/recebidas, as datas e as observações do molde. É o equivalente aos Serviços, mas para a produção de casa."),
      p("A tela de entrada lista os produtos em oficina; clicar na REF ou no nome abre a ficha do produto (em página inteira) para você preencher e, se precisar, imprimir."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [
      p("Você abre o produto, preenche quem executa, o preço e as quantidades, e salva."),
    ],
    campos: [
      { campo: "preencher", rotulo: "Preencher a ficha de oficina", ajuda: [
        { tipo: "passos", itens: [
          "Na lista, use a busca ou “Filtrar” (coleção, mês, ano) e clique na REF ou no nome do produto.",
          "Em “Oficina (responsável)”, escolha quem executa — a menos que a loja seja oficina interna (aí o selo “Oficina Interna” aparece e o campo some).",
          "Informe o Preço por Peça e as quantidades: Qtd Enviada, Qtd Recebida, Qtd Defeito.",
          "Preencha as datas (Data Enviado · Data Prevista · Data Entregue) e, se quiser, a Observação.",
          "Clique em “Salvar” na barra de baixo.",
        ] },
      ] },
      { campo: "imprimir", rotulo: "Imprimir a Ficha de Oficina", ajuda: [
        p("O botão “Imprimir Ficha de Oficina” (só no computador, habilitado quando a grade carrega) gera a ficha — com o modelo, a coleção, a grade por variante, as observações técnicas e as partes do molde.")] },
    ],
  },
  {
    id: "ficha",
    titulo: "Campos da ficha (referência)",
    intro: [p("Os dados da oficina para o produto.")],
    campos: [
      { campo: "oficina", rotulo: "Oficina (responsável)", ajuda: [p("Quem executa o serviço na oficina. Some quando a loja é oficina interna.")] },
      { campo: "preco", rotulo: "Preço por Peça · Custo Total", ajuda: [p("O valor por peça e o total do serviço (preço × qtd enviada). Ver valores é uma permissão à parte.")] },
      { campo: "quantidades", rotulo: "Qtd Enviada · Qtd Recebida · Qtd Defeito", ajuda: [p("Quantas peças foram enviadas à oficina, quantas voltaram boas e quantas vieram com defeito.")] },
      { campo: "datas", rotulo: "Data Enviado · Data Prevista · Data Entregue", ajuda: [p("Quando o serviço foi enviado, a previsão de volta e a data em que de fato voltou.")] },
      { campo: "observacoes", rotulo: "Observação · Observação de Partes do Molde", ajuda: [p("Um texto livre sobre o serviço e as instruções de corte / partes do molde (compartilhadas com os Serviços e a ficha de corte).")] },
    ],
  },
];

const ETAPAS: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "O quadro da produção PL",
    intro: [
      p("As Etapas são o quadro (kanban) da produção PL: um card por produto, em colunas que representam a etapa de cada um."),
      p("Quando aparece: é um módulo opcional (opt-in) — a tela Etapas só existe quando a loja liga as Etapas PL. Sem o módulo, a produção PL fica só na tela de Serviços, sem o quadro."),
      p("É onde você enxerga o andamento da produção e move os produtos pelas fases. Quando a loja usa o avanço automático, o card anda sozinho à medida que os serviços são concluídos; no modo manual, você move à mão."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [
      p("Você acompanha o quadro, move os cards de etapa e clica num card para preencher os dados do serviço."),
    ],
    campos: [
      { campo: "mover", rotulo: "Mover um produto de etapa", ajuda: [
        { tipo: "passos", itens: [
          "No computador, arraste o card e solte na coluna de destino — a coluna válida fica tracejada em azul (“Solte aqui para mover”).",
          "No celular (ou no toque), use o menu “Mover para…” do card e escolha a coluna.",
          "Se a coluna ainda não pode receber o produto, ela aparece bloqueada (tracejado vermelho) com “Faltam: …” — veja a seção “Requisitos da fase”.",
        ] },
      ] },
      { campo: "editar", rotulo: "Preencher os dados de um card", ajuda: [
        { tipo: "passos", itens: [
          "Clique no card — ele abre o Sheet de Serviços (o mesmo de PCP › Serviços).",
          "Preencha ali as datas, notas, aprovação, peça de foto e os demais dados do serviço, e salve.",
        ] },
      ] },
      { campo: "organizar", rotulo: "Encontrar e organizar", ajuda: [
        p("A busca encontra pelo nome ou REF; o “Filtrar” afina por etapa, coleção, fornecedor e origem. “Recolher cards” deixa só nome + REF + alerta, e “Recolher colunas” / “Ordenar por” ajudam a enxergar o quadro cheio.")] },
    ],
  },
  {
    id: "requisitos-fase",
    titulo: "Requisitos da fase (o que falta para avançar)",
    intro: [
      p("Cada coluna pode exigir que algumas coisas estejam prontas antes de o produto entrar nela — por exemplo: mão de obra aprovada, grade preenchida, peça teste aprovada, enviado aos Serviços, materiais separados, grade cortada retornada, oficina entregue ou CQ liberado. Quem escolhe os requisitos de cada coluna é a loja, em Config da Loja › Etapas PL."),
      p("O quadro mostra o que cada coluna exige e, quando você tenta mover um produto para uma coluna que ele ainda não pode entrar, avisa “Faltam: …” e deixa essa coluna indisponível. Com o avanço automático ligado, o card anda sozinho assim que os requisitos são cumpridos; no modo manual, você move à mão e os requisitos valem como aviso."),
    ],
    componente: "requisitos-fases-pl",
  },
  {
    id: "editar-servico",
    titulo: "Editar os dados do serviço",
    intro: [
      p("O card em si não tem campos editáveis — ele serve para acompanhar e mover o produto. Para preencher datas, notas, aprovação, peça de foto e os demais dados, clique no card: abre o Sheet de Serviços (o mesmo de PCP › Serviços)."),
      p("Depois que o recebimento é confirmado na Expedição, os serviços até a costura do produto ficam travados também aqui (é o mesmo Sheet): a escolha do serviço, as quantidades, as datas e a grade ficam desligadas, com o aviso e o atalho “Abrir na Expedição” (abre em outra aba). Para mudar, desmarque a confirmação na Expedição; depois de mudar, confirme de novo. Mover o card de coluna continua como sempre."),
    ],
  },
];

const CQ: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "O controle de qualidade do recebimento",
    intro: [
      p("A Expedição (antes chamada de Controle de Qualidade) é onde você confere as peças que voltaram da produção: conta o que foi recebido e o que veio com defeito, por cor e por tamanho, e registra conserto, lavagem e destino do defeito. Ela vem logo depois dos Serviços no fluxo."),
      p("Tem duas abas dentro do produto — Pré (costura) e Pós (acabamento). Confirmar o recebimento libera o produto para o Direcionamento e para o Lançamento."),
      p("A tela de entrada lista os produtos que aguardam conferência (os que já saíram da produção). Clicar numa linha abre o produto num painel lateral."),
      p("Depois que o produto é recebido e confirmado aqui, ele passa a aparecer em PCP › CQ, onde se registram as medidas da peça. Se esta confirmação for desfeita, o CQ do PCP do produto volta a Pendente (veja o Manual de PCP › CQ)."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [
      p("Você conta o que voltou (por cor e tamanho), registra os defeitos, confere a Grade Real que o sistema calcula e confirma o recebimento."),
    ],
    campos: [
      { campo: "conferir", rotulo: "Conferir e contar o recebimento", ajuda: [
        { tipo: "passos", itens: [
          "Clique na linha do produto e escolha a aba “Pré (costura)”.",
          "Em “1. Recebimento”, conte por variante e tamanho tudo que voltou da produção — inclusive as peças com defeito.",
          "Se passou por conserto ou lavagem, preencha as datas em “2. Conserto” e “3. Lavagem”.",
          "Em “4. Defeito”, registre o que veio ruim e para onde vai: “2º lote” (padrão) ou “Cancelado”.",
          "Confira a “Grade Real” (calculada = Recebimento − Defeito) — é ela que segue para o Direcionamento.",
          "Se quiser, informe Peças incompletas, faltantes e sem etiqueta.",
        ] },
      ] },
      { campo: "confirmar", rotulo: "Confirmar o recebimento", ajuda: [
        { tipo: "passos", itens: [
          "Clique em “Confirmar Recebimento” (ou “Confirmar CQ Pós”, na aba Pós).",
          "Não dá para confirmar com a grade zerada (sem nenhuma peça contada) — é preciso contar ao menos uma peça.",
          "Num produto interno, só dá para confirmar o recebimento com o corte enviado, o produto fora do Desenvolvimento e os serviços até a costura finalizados. Se faltar algum, a tela diz: “Para confirmar o recebimento, o corte precisa estar enviado, o produto não pode ter voltado ao Desenvolvimento e os serviços até a costura precisam estar finalizados.”",
          "Confirmado, o produto é liberado para o Direcionamento (aparece lá e nos Lançamentos).",
          "Para reabrir, use “Editar” / “Desmarcar confirmação” (pede confirmação; desmarcar o Pré também rebaixa o Pós).",
        ] },
        p("Com o recebimento confirmado, as etapas anteriores ficam travadas: os serviços até a costura, a Explosão e, no card (Planejamento e Desenvolvimento), o material e a grade. A origem do produto também não troca (em interno, revenda ou importado). “Desmarcar confirmação” é o que libera; depois de mudar o que precisava, confirme de novo. As telas travadas mostram o aviso em âmbar com o atalho “Abrir na Expedição”, que abre, em outra aba, a ficha do produto mesmo quando ele não aparece na lista da Expedição."),
      ] },
      { campo: "voltar", rotulo: "Devolver para Serviços ou ajustar a oficina", ajuda: [
        p("O botão “Voltar uma etapa” devolve o produto para os Serviços (ex.: faltou algo na produção; pede confirmação). O botão “Oficina” só aparece quando o produto tem um serviço de Oficina (externo) nos Serviços; ele abre o diálogo de desconto/multa da oficina, mostrando o custo bruto e o líquido.")] },
    ],
  },
  {
    id: "pre",
    titulo: "Pré (costura) — campos",
    intro: [p("A conferência da costura: o recebimento por cor e tamanho, os defeitos e a grade real que segue para o Direcionamento.")],
    campos: [
      { campo: "etapas", rotulo: "1. Recebimento · 2. Conserto · 3. Lavagem · 4. Defeito", ajuda: [p("As etapas da conferência, por cor e tamanho. No Recebimento você conta tudo que voltou (inclusive com defeito); no Defeito registra o que veio ruim e o destino (2º lote ou cancelado); Conserto e Lavagem acompanham as datas quando a peça passa por elas.")] },
      { campo: "grade_real", rotulo: "Grade Real", ajuda: [p("A grade que de fato vale = Recebimento − Defeito, por cor e tamanho (mínimo 0). É ela que segue para o Direcionamento e alimenta o custo real.")] },
      { campo: "grade_cortada", rotulo: "Grade Cortada", quando: "só leitura", ajuda: [p("A grade cortada vinda dos Serviços/PCP, mostrada para conferência (só editável lá). Um aviso em âmbar surge quando o Recebido é maior que o cortado.")] },
      { campo: "campos_gerais", rotulo: "Peças Incompletas · Peças Faltantes · Peças sem Etiqueta", ajuda: [p("Contagens gerais do lote, fora da grade.")] },
    ],
  },
  {
    id: "pos",
    titulo: "Pós (acabamento) — campos",
    intro: [p("A conferência do acabamento, por serviço pós-costura. Usa a mesma grade real do Pré (só para exibir) e não a altera.")],
    campos: [
      { campo: "grade_pos", rotulo: "Grade real (do CQ Pré)", ajuda: [p("A grade real que veio do Pré, mostrada para referência. O Pós não reconta a grade — só acompanha os serviços de acabamento.")] },
      { campo: "confirmar_pos", rotulo: "Confirmar CQ Pós", ajuda: [p("Fecha a conferência do Pós. Também não confirma com a soma zerada. É preciso o Pós confirmado (quando há serviço de acabamento ativo) para o produto ficar liberado.")] },
    ],
  },
];

// PCP › CQ (CQ do PCP, Deploy F). Fiel ao que a tela faz (`pcp.cq.index.tsx`, `CqPcpDetail.tsx`, `cq-pcp-detail/*`, `CqPcpConfigCard.tsx`, `src/lib/cq-pcp.ts`) e ao servidor (999900 e 999920):
// se a regra mudar lá, mude aqui junto (`tests/unit/manual-cq-pcp.test.ts`). Português simples, sem termo de programação e sem palavra marcada por gênero ("quem", "a pessoa", "a equipe").
// NUNCA escrever "CQ da Expedição": esse nome não existe (o CQ antigo virou "Expedição"; veja a seção do `producao_cq` acima).
const CQ_PCP: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "PCP › CQ: as medidas da peça",
    intro: [
      p("O CQ do PCP é onde você confere e registra as medidas da peça pronta, em centímetros, depois que o produto foi recebido na Expedição. Fica no menu PCP, no item “CQ”. Não é a tela “Expedição” (onde se conta o recebimento): são duas telas, cada uma com a sua permissão."),
      p("Só aparece na lista o produto que já foi recebido e confirmado na Expedição. Antes disso o produto não entra na lista. Se alguém abrir o endereço de um produto que não está na lista, a tela mostra o aviso “Produto indisponível” e deixa voltar."),
      p("Cada produto tem um CQ do PCP, que está Pendente (as medidas podem ser preenchidas e salvas) ou Confirmado (as medidas ficam travadas até alguém reabrir)."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [
      p("Você abre o produto na lista, preenche as medidas, salva e, quando estiver tudo certo, confirma."),
    ],
    campos: [
      { campo: "lista", rotulo: "Encontrar o produto na lista", ajuda: [
        { tipo: "passos", itens: [
          "Abra PCP › CQ. A lista mostra os produtos recebidos na Expedição, separados em Pendente e Confirmado.",
          "Procure pela lupa (por REF ou nome), escolha em “Agrupar por” como quer ver a lista (Pendente × Confirmado, Por tecido, os dois juntos ou Sem agrupar) e use o botão de filtros (Coleção, Subcoleção, Lançamento, Categoria e Subcategoria).",
          "Clique na linha do produto. Ele abre num painel lateral chamado “Medidas da Peça”, com o nome, a REF, a referência do molde e a Grade Real. A proporção por tamanho é a primeira linha da Grade Real, logo abaixo dos títulos e acima das cores (nos acessórios, que têm um tamanho só, ela não aparece).",
        ] },
      ] },
      { campo: "preencher", rotulo: "Preencher as medidas", ajuda: [
        { tipo: "passos", itens: [
          "A tabela “Medidas da Peça (cm)” já vem com as 5 medidas fixas (OMBRO A OMBRO, BUSTO, CINTURA, QUADRIL e COMPRIMENTO TOTAL) e uma coluna para cada tamanho do produto, as mesmas colunas da Grade Real que aparece logo acima, inclusive um tamanho que a grade da loja não tem mais, se o produto tem peça nele. Digite o valor em centímetros, de 0 a 9999, com vírgula ou ponto e até 2 casas depois dela (“92.5” e “92,5” valem o mesmo; “1.234” é mil duzentos e trinta e quatro). Ao sair do campo, o número válido aparece com vírgula nos decimais e ponto nos milhares (“92,5”, “1.234,5”); o número digitado não muda, só a forma de mostrar. Célula vazia fica sem medida.",
          "Para uma medida a mais, clique em “+ Adicionar linha”, escreva o nome (por exemplo, Cós) e clique em “Adicionar”. Só as linhas que você adicionou podem ser renomeadas ou removidas; as 5 fixas não. O nome não pode repetir o de outra linha, nem o de uma das 5 fixas. Ao adicionar um nome repetido, a tela responde “Já existe uma linha com esse nome.” e a linha não entra. Ao renomear uma linha para um nome que já existe, a linha renomeada fica marcada (e a outra de mesmo nome também, se for uma linha que você adicionou) e o rodapé mostra “Duas linhas têm o mesmo nome. Renomeie uma delas e salve de novo.”, com Salvar e Confirmar parados até você mudar um dos nomes.",
          "Um CQ aceita até 80 linhas. Com 80 linhas, o botão “+ Adicionar linha” fica desligado e aparece ao lado “Limite de 80 linhas atingido. Remova uma linha para adicionar outra.”",
          "Clique em “Salvar” para guardar o rascunho. O produto continua Pendente, e você pode voltar depois para terminar. Salvar sem ter mudado nada não grava de novo.",
          "Quando as medidas estiverem prontas, clique em “Confirmar”. É preciso ter pelo menos uma medida preenchida; 0 cm conta como medida. Sem nenhuma, o botão fica desabilitado e a tela mostra “Preencha pelo menos uma medida antes de confirmar.” Se alguma célula estiver marcada em vermelho, corrija antes: o aviso diz “Digite de 0 a 9999, com até 2 casas decimais.”",
          "Confirmado, o painel mostra “Confirmado por” com o nome de quem confirmou e a data e hora, e a tabela fica travada.",
        ] },
      ] },
      { campo: "acessorio", rotulo: "Acessório (tamanho único)", ajuda: [
        p("O produto do grupo Acessórios não tem as 5 medidas fixas nem os tamanhos da grade: a tabela tem uma só coluna, UN, e só as linhas que você adicionar com “+ Adicionar linha”. Quem decide o que é acessório é a categoria principal do produto (veja “Config da Loja” mais abaixo)."),
      ] },
      { campo: "reabrir", rotulo: "Reabrir um CQ confirmado", ajuda: [
        p("Para mudar uma medida depois de confirmar, clique em “Reabrir”. O CQ volta a Pendente, as medidas continuam lá e o painel mostra quem reabriu e quando. Salve ou confirme de novo quando terminar."),
      ] },
      { campo: "sair", rotulo: "Sair sem salvar", ajuda: [
        p("Se houver medida sem salvar e você sair do painel (pelo botão “Cancelar”, pelo “×”, pela tecla Esc, pelo item “CQ” no topo ou pelo botão Voltar do navegador), o sistema pergunta “Descartar alterações?”. Você escolhe entre continuar editando e descartar. Nada é descartado sem a sua resposta."),
      ] },
      { campo: "auditoria", rotulo: "O que fica registrado", ajuda: [
        p("Toda ação deixa quem fez e quando na Auditoria: salvar o rascunho, confirmar, reabrir e a volta a Pendente por Expedição desfeita. As medidas aparecem em centímetros, e a tela mostra só o que mudou (por exemplo, “BUSTO 38/P: 92 → 92,5 cm”, com o tamanho pelos dois nomes, número e letra). As 5 linhas fixas que ficam sem medida não aparecem como “linha adicionada”; uma linha que você adicionou, sim."),
      ] },
    ],
  },
  {
    id: "quem-pode",
    titulo: "Quem pode ver e quem pode editar",
    intro: [
      p("O CQ do PCP tem permissão própria, que se dá na tela de permissões, no item “CQ” do PCP. Ela não vem de nenhuma outra tela (ter acesso à Expedição não dá acesso ao CQ do PCP). E começa fechada: quem administra a loja sempre acessa, e as outras pessoas só entram depois de receber o acesso."),
      lista([
        "Ver: abre a lista e a ficha. Quem só vê o CQ do PCP aparece com o aviso “Somente leitura.”, não edita nada e não vê os botões Salvar, Confirmar e Reabrir; só consegue voltar.",
        "Editar: preenche, salva, confirma e reabre. É uma só permissão para as três ações: quem pode confirmar também pode reabrir.",
      ]),
      p("Se outra pessoa estiver com o mesmo produto aberto, a faixa no topo mostra o nome dela, e o campo em que ela está aparece com um anel colorido. Se ela salvar antes de você, a tela avisa “Outra pessoa alterou este CQ” e oferece “Recarregar”. Ao clicar em “Recarregar”, o que você digitou e não salvou é descartado e a ficha mostra a versão salva."),
    ],
  },
  {
    id: "volta-a-pendente",
    titulo: "Quando o CQ do PCP volta a Pendente sozinho",
    intro: [
      p("Se a Expedição do produto deixar de estar liberada, o CQ do PCP que estava Confirmado volta sozinho a Pendente, e as medidas continuam guardadas. Isso acontece quando:"),
      lista([
        "Expedição desfeita: alguém usa “Desmarcar confirmação” na tela da Expedição (no Pré ou no Pós), o produto volta para os Serviços (botão “Voltar uma etapa”) ou o CAD dele é apagado;",
        "entra um serviço de pós-costura novo no produto e o Pós ainda não está confirmado.",
      ]),
      p("Enquanto a Expedição não for confirmada de novo, o produto sai da lista PCP › CQ. Quando ele voltar a ser liberado, reaparece como Pendente, com as medidas que já estavam salvas: você só confere e confirma outra vez."),
      p("Ao abrir o produto de novo, o painel mostra que o CQ foi reaberto, e a Auditoria guarda quem desfez a Expedição e o motivo (“Reabriu CQ do PCP (Expedição desfeita)”)."),
      p("E se a ficha desse produto estiver aberta nessa hora? Ela não fecha sozinha e não perde o que você digitou. Assim que a lista se atualiza sem o produto, a ficha mostra o aviso em âmbar “Este produto saiu da lista do CQ: a Expedição foi desfeita ou o CQ deste tipo de produto foi desligado na Config da Loja. Feche a ficha.”. Salvar, Confirmar e Reabrir ficam parados, com o motivo no rodapé, e a tabela fica travada, mas o que você digitou continua na tela. Para sair, use “Cancelar” (ou “Voltar”, quando o CQ já está confirmado); se houver medida sem salvar, o sistema pergunta “Descartar alterações?”. Se o produto voltar para a lista com a ficha ainda aberta, o aviso some e a tela segue o caminho de sempre: se o CQ mudou nesse meio-tempo, aparece “Recarregar”."),
    ],
  },
  {
    id: "excecao-etapa",
    titulo: "Exceção: trocar a etapa de um serviço no cadastro",
    intro: [
      p("Há uma troca que NÃO faz o CQ do PCP voltar sozinho a Pendente: mudar, no cadastro (Cadastro › Atributos › Categoria do Serviço), o campo Etapa de um tipo de serviço de “Até costura” para “Pós costura”, depois de os produtos já terem sido recebidos na Expedição. Os CQs do PCP já confirmados NÃO voltam sozinhos a Pendente nesse caso."),
      p("Quem fizer essa troca precisa reabrir à mão os CQs afetados (um por um, com o botão “Reabrir”). O motivo: essa troca é rara e, se o sistema reabrisse tudo sozinho, mexeria nos CQs de muitos produtos de uma vez."),
    ],
  },
  {
    id: "config-da-loja",
    titulo: "Config da Loja: quais produtos entram na lista",
    intro: [
      p("Quem administra a loja escolhe quais produtos entram na lista PCP › CQ no card “CQ do PCP”, em Config da Loja (essa tela é só de quem administra a loja: peça a essa pessoa). O card tem quatro interruptores:"),
      lista([
        "“PP — Produção Própria”: os produtos que a loja fabrica.",
        "“PA — Produto Acabado”: os produtos acabados (comprados prontos). Só aparece se a loja usa Produto Acabado.",
        "“PI — Produto Importado”: os produtos importados. Só aparece se a loja usa Produto Importado.",
        "“Acessórios”: os produtos do grupo Acessórios.",
      ]),
      p("PP, PA e PI vêm ligados de fábrica. O interruptor Acessórios vem desligado de fábrica."),
      p("Um acessório só aparece na lista quando o de Acessórios e o do tipo dele (PP, PA ou PI) estão ligados; com um dos dois desligado, ele fica de fora. O que conta como acessório é o grupo da categoria principal do produto: produto sem categoria é tratado como roupa."),
      p("Desligar um interruptor só tira o produto da lista: não apaga nenhuma medida. As medidas já gravadas continuam guardadas e voltam a aparecer se o interruptor for ligado de novo."),
      p("Quem estiver com a ficha de um produto desse tipo aberta quando a lista se atualizar sem ele vê o aviso em âmbar “Este produto saiu da lista do CQ: a Expedição foi desfeita ou o CQ deste tipo de produto foi desligado na Config da Loja. Feche a ficha.” e não consegue salvar, confirmar nem reabrir; é só fechar a ficha."),
    ],
  },
];

const DIRECIONAMENTO: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "Para onde cada peça vai",
    intro: [
      p("O Direcionamento é onde você reparte a grade real do produto entre as suas lojas — por exemplo, E-commerce e Loja Física — por cor e por tamanho. É o passo que decide o destino de cada peça depois do Controle de Qualidade."),
      p("Só aparecem aqui os produtos com a Expedição liberada (o recebimento confirmado, com o Pós também quando há serviço de acabamento). Cada loja do cadastro vira uma linha digitável; para confirmar, a soma do que você distribuiu tem de bater com a grade real em cada tamanho."),
      p("A lista de entrada mostra os produtos prontos para distribuir, com a situação (Pendente ou Separado). Clicar numa linha abre o direcionamento do produto num painel lateral."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [
      p("Você digita, por variante, quanto vai para cada loja em cada tamanho; o total por tamanho tem de fechar com a Grade Real."),
    ],
    campos: [
      { campo: "distribuir", rotulo: "Distribuir a grade entre as lojas", ajuda: [
        { tipo: "passos", itens: [
          "Clique na linha do produto para abrir o painel.",
          "Para cada variante (cor), digite a quantidade por tamanho de cada loja — há uma linha por loja ativa do cadastro.",
          "Atalho: o botão “Preencher pelo plano” preenche um rascunho pela distribuição planejada onde ela bate com a Grade Real (as células vindas do plano aparecem destacadas). Nada é salvo até você Salvar.",
          "Confira: o total por tamanho de todas as lojas tem de ser igual à Grade Real — o rodapé mostra a diferença.",
        ] },
      ] },
      { campo: "confirmar", rotulo: "Confirmar e imprimir o romaneio", ajuda: [
        { tipo: "passos", itens: [
          "Clique em “Confirmar Direcionamento”. Ele só confirma com a soma por tamanho igual à Grade Real e com a Expedição liberada — senão o botão fica desabilitado, com aviso do tamanho que não bate com a Grade Real.",
          "Confirmado, o produto fica “Separado”. Para reabrir, use “Editar” / “Desmarcar” (pede confirmação).",
          "O botão “Imprimir Romaneio” gera o documento com o que vai para cada loja.",
        ] },
      ] },
    ],
  },
  {
    id: "distribuir-ref",
    titulo: "Campos da distribuição (referência)",
    intro: [p("Por variante (cor), uma linha por loja do cadastro.")],
    campos: [
      { campo: "grade_real", rotulo: "Grade Real", ajuda: [p("O que voltou da recepção dos serviços, já sem os defeitos registrados na Expedição. É o total que você precisa distribuir entre as lojas.")] },
      { campo: "linhas_loja", rotulo: "Linha por loja", ajuda: [p("Uma linha para cada loja ativa (as desativadas só aparecem onde já tinham distribuição salva, esmaecidas). Digite a quantidade por tamanho de cada loja.")] },
      { campo: "preencher", rotulo: "Preencher pelo plano", ajuda: [p("Preenche o rascunho pela distribuição planejada onde ela bate com a Grade Real. É só um rascunho — nada é salvo até você Salvar. Sem regras de distribuição na loja, o plano vem da distribuição por loja do Plan. Tecido; se o total ou os tamanhos da cor mudaram no Planejamento, essa distribuição é refeita mantendo a parte de cada loja.")] },
      { campo: "romaneio", rotulo: "Imprimir Romaneio", ajuda: [p("Gera o romaneio da distribuição — o documento com o que vai para cada loja.")] },
      { campo: "regras_percentual", rotulo: "Regras de distribuição · Repartir por % entre lojas", quando: "se a loja usa regras", ajuda: [
        p("Quando a loja monta regras em “Regras de distribuição”, uma regra do tipo “Repartir por % entre lojas” reparte entre as lojas o que ainda falta distribuir naquele ponto da lista — o que as regras anteriores ainda não mandaram — pelo percentual de cada uma (um % por loja, ou por tamanho). Cada loja recebe a parte inteira da sua fatia e as peças que sobram vão, uma a uma, para as lojas de maior fração, então a soma das lojas é sempre igual ao que ainda faltava distribuir."),
        p("Se duas lojas empatam na fração, a peça extra vai para a loja de maior prioridade (a que vem primeiro na lista de lojas da regra). Exemplo: 70 / 20 / 10 com 8 peças dão 6 / 1 / 1 — sobram 2 peças: uma vai para a loja de 10%, que tem a maior fração, e a outra, num empate de frações, para a loja de 70%, que tem a maior prioridade; com 2 peças, o resultado é 2 / 0 / 0."),
      ] },
    ],
  },
];

const LANCAMENTOS: SecaoConteudoManual[] = [
  {
    id: "para-que-serve",
    titulo: "A vista final da produção",
    intro: [
      p("Os Lançamentos reúnem os produtos finalizados: aqueles com o Controle de Qualidade confirmado. É a última parada do fluxo — o que já pode ser lançado ou já foi."),
      p("Aqui você também acompanha o registro de foto das peças, variante por variante, e enxerga o poder de venda do que está pronto."),
    ],
  },
  {
    id: "como-usar",
    titulo: "Como usar esta tela",
    intro: [
      p("A tela é uma galeria de cards dos produtos finalizados. Você filtra/agrupa para enxergar o conjunto e marca, por variante, o que já foi fotografado."),
    ],
    campos: [
      { campo: "organizar", rotulo: "Encontrar e organizar", ajuda: [
        { tipo: "passos", itens: [
          "Use a busca (REF ou nome) para achar um produto.",
          "O botão “Filtrar” afina por grupo, coleção, categoria, linha, mês/ano, lançamento e pelo período De / Até escolhendo a data base Real (padrão) ou Planejada.",
          "“Agrupar” (Linha, Categoria, Subcategoria, Repetição) e “Ordenar por” / “Colunas” ajustam a vista.",
        ] },
      ] },
      { campo: "fotografar", rotulo: "Marcar o que já foi fotografado", ajuda: [
        { tipo: "passos", itens: [
          "Clique no card para abrir “Fotos por variante”.",
          "Em cada cor, clique no botão-câmera para marcar/desmarcar “Fotografada”.",
          "O ícone de câmera no card mostra o progresso: sem foto, parcial (cinza) ou tudo pronto (verde).",
        ] },
      ] },
    ],
  },
  {
    id: "lista-ref",
    titulo: "O card de lançamento (referência)",
    intro: [p("Cada card resume o produto finalizado e o seu poder de venda.")],
    campos: [
      { campo: "datas_lancamento", rotulo: "Planejado e Real (selos de data)", ajuda: [p("Cada card mostra as duas datas de lançamento quando preenchidas: Planejado (com borda amarela) e Real (com borda verde), facilitando comparar o previsto com o efetivo.")] },
      { campo: "fotografado", rotulo: "Fotografado por variante", ajuda: [p("Para cada cor do produto, você marca se ela já foi fotografada. Quem não tem permissão de edição vê a tela, mas não altera as marcas.")] },
      { campo: "venda", rotulo: "Markup · Preço avulso · Poder de venda", ajuda: [p("O markup, o preço e o poder de venda (preço × grade) do produto, somados no resumo de venda por grupo e geral.")] },
      { campo: "relacionado", rotulo: "Produto relacionado", ajuda: [p("Quando o produto faz parte de um conjunto, os produtos relacionados aparecem para referência.")] },
    ],
  },
];

/** Telas dos módulos PCP e Expedição documentadas à mão. */
export const PCP_EXPEDICAO_CONTEUDO: ConteudoTelas = {
  producao_terceirizados: SERVICOS,
  producao_servico_aprovacao: APROVACAO_MO,
  producao_oficina: OFICINA,
  producao_etapas: ETAPAS,
  producao_cq: CQ,
  producao_cq_pcp: CQ_PCP,
  producao_direcionamento: DIRECIONAMENTO,
  producao_lancamentos: LANCAMENTOS,
};
