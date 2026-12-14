// Manual × lote "Exportar + lupa + copiar + histórico" (dez/2026, Task 13 do 61º deploy). O texto do Manual descreve o que as telas e o servidor FAZEM de verdade:
//  - Exportar › Produto: "Destacar em vermelho" (obrigatórios da Integração, .xlsx, nada baixado se a lista falhar);
//  - Exportar › Tecido: Tipo, tecido por mês (Recebido/A receber por mês, Sem data, Ajuste de rolo), Nº do pedido, totais, "Pedido" que saiu da lista;
//  - Plan. Tecido / Produto Acabado / Produto Importado: lupa de produto (localiza, NÃO filtra) e copiar nome/REF (alça de arraste só no Plan. Tecido: os cards
//    de PA/PI não têm dnd, então a alça NÃO é afirmada para eles);
//  - Planejamento › menu ⋯ › Histórico: quem moveu, "Automático — disparado por", filtros e o interruptor "Ocultar recálculos automáticos".
// Padrão de `manual-status-lacrado-molde.test.ts`. Plano: .superpowers/sdd/2026-12-14-exportar-lupa-copiar-historico/ (Task 13).
import { describe, it, expect } from "vitest";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";

const txt = (pageKey: string) => JSON.stringify(conteudoDaTela(pageKey));
const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);
const ajuda = (pageKey: string, secaoId: string, campo: string): string => JSON.stringify(verbete(pageKey, secaoId, campo)?.ajuda ?? null);

describe("Manual — Exportar › Produto: destacar em vermelho o que falta preencher", () => {
  it("o verbete 'destacar_obrigatorios' existe na seção 'previa-baixar'", () => {
    const v = verbete("exportar_dados", "previa-baixar", "destacar_obrigatorios");
    expect(v).toBeTruthy();
    expect(v!.rotulo).toMatch(/vermelho/i);
  });

  it("explica: caixa marcada por padrão, vermelho nos obrigatórios da Integração vazios, sai em .xlsx mesmo com 1 nível", () => {
    const t = ajuda("exportar_dados", "previa-baixar", "destacar_obrigatorios");
    expect(t).toMatch(/vermelho/);
    expect(t).toMatch(/obrigatórios da Integração/);
    expect(t).toMatch(/\.xlsx/);
    expect(t).toMatch(/marcada por padrão/);
    expect(t).toMatch(/Destacar em vermelho o que falta preencher/);
    expect(t).toMatch(/mesmo com um nível só/);
    expect(t).toMatch(/4\. Arquivo/);
  });

  it("explica o que NÃO é pintado (colunas sem coluna no arquivo ou não cobradas; Cor base só na linha de cor) e que 0 conta como preenchido", () => {
    const t = ajuda("exportar_dados", "previa-baixar", "destacar_obrigatorios");
    expect(t).toMatch(/Foto/);
    expect(t).toMatch(/Cor apelido/);
    expect(t).toMatch(/Cor base[^"]*linhas de cor/);
    expect(t).toMatch(/0 conta como preenchido|zero conta como preenchido/);
  });

  it("se a lista de obrigatórios não carregar: o erro aparece e NADA é baixado (e como baixar mesmo assim)", () => {
    const t = ajuda("exportar_dados", "previa-baixar", "destacar_obrigatorios");
    expect(t).toMatch(/Não foi possível ler os campos obrigatórios da Integração\. Nada foi baixado\./);
    expect(t).toMatch(/desmarque a caixa/);
  });

  it("os textos antigos 'um nível só gera CSV' agora trazem a exceção do Produto com o vermelho ligado (montar, niveis e prévia)", () => {
    for (const [sec, campo] of [["como-usar", "montar"], ["niveis", "niveis"]] as const) {
      const t = ajuda("exportar_dados", sec, campo);
      expect(t, `${sec}/${campo}`).toMatch(/Destacar em vermelho/);
    }
    expect(JSON.stringify(secao("exportar_dados", "previa-baixar")!.intro)).toMatch(/Destacar em vermelho/);
    expect(ajuda("exportar_dados", "como-usar", "montar")).toMatch(/4\. Arquivo/);
  });

  it("não quebra o verbete do lote anterior (colunas Status/Lacrado/Molde)", () => {
    expect(verbete("exportar_dados", "colunas", "colunas_status_lacrado_molde")).toBeTruthy();
  });
});

describe("Manual — Exportar › Tecido: Tipo, por mês, Nº do pedido, totais e a coluna 'Pedido' que saiu", () => {
  const t = () => ajuda("exportar_dados", "colunas", "colunas_tecido");

  it("a coluna Tipo: Tecido/Forro/Entretela = o papel mais usado nas fichas; sem uso = 'Sem uso nas fichas'", () => {
    expect(t()).toMatch(/Tipo/);
    expect(t()).toMatch(/Sem uso nas fichas/);
    expect(t()).toMatch(/Tecido, Forro ou Entretela/);
    expect(t()).toMatch(/mais aparece|mais usado/);
  });

  it("tecido por mês: uma linha por mês sob a cor, Recebido e A receber, 'Sem data' (inclusive data fora de 1900–2100) e 'Ajuste de rolo'", () => {
    expect(t()).toMatch(/mês/);
    expect(t()).toMatch(/Recebido/);
    expect(t()).toMatch(/A receber/);
    expect(t()).toMatch(/Sem data/);
    expect(t()).toMatch(/1900/);
    expect(t()).toMatch(/2100/);
    expect(t()).toMatch(/Ajuste de rolo/);
    expect(t()).toMatch(/uma linha por mês/);
  });

  it("(R21) por mês: só os meses com valor nas colunas MARCADAS (nunca 0 · 0, 'Sem data' só com valor); a linha da cor/artigo fica sem Mês/Ano e o mês fica nas linhas de baixo; fora do modo por mês o Mês/Ano do cadastro continua", () => {
    expect(t()).toMatch(/Aparecem só os meses com valor nas colunas marcadas/);
    expect(t()).toMatch(/se você marcou só “Recebido”, um mês em que só houve pedido também não aparece/);
    expect(t()).toMatch(/com as duas marcadas, só some o mês em que as duas dão 0/);
    // o texto do 1º commit (olhava sempre as duas colunas) não existe mais
    expect(t()).not.toMatch(/Aparecem só os meses com movimento/);
    expect(t()).not.toMatch(/nenhuma linha sai com Recebido e A receber ambos em 0/);
    expect(t()).toMatch(/do mais antigo ao mais recente/);
    expect(t()).toMatch(/“Sem data”[^"]*só aparece quando tem algum valor/);
    // o texto antigo (meses em sequência, com 0 nos meses sem nada) não existe mais
    expect(t()).not.toMatch(/Os meses vêm em sequência/);
    expect(t()).not.toMatch(/com 0 nos meses sem nada/);
    expect(t()).not.toMatch(/primeiro ao último mês/);
    // Mês/Ano em branco na linha da cor (e do artigo) no modo por mês; o do cadastro só fora dele
    expect(t()).toMatch(/as colunas Mês e Ano ficam em branco na linha de cada cor e na do tecido \(nos dois níveis\)/);
    expect(t()).toMatch(/o mês fica nas linhas de baixo/);
    expect(t()).toMatch(/Mês e o Ano do cadastro do tecido/);
    expect(t()).toMatch(/Fora do modo por mês/);
    // a mesma regra nas linhas de Nº do pedido: dentro do mês E, sem Mês/Ano, sob a cor
    expect(t()).toMatch(/sem linha de pedido com todas as colunas marcadas em 0/);
    expect(t()).toMatch(/Também aqui não aparece linha de pedido com todas as colunas marcadas em 0/);
  });

  it("(decisão A do dono) no mês, A receber = o que AINDA FALTA CHEGAR dos pedidos feitos naquele mês e Recebido = o que CHEGOU: a linha da cor é a soma exata dos meses, nos dois", () => {
    expect(t()).toMatch(/“A receber” é o que ainda falta chegar dos pedidos feitos naquele mês/);
    expect(t()).toMatch(/“Recebido” é o que chegou naquele mês/);
    expect(t()).toMatch(/um pedido que já chegou deixa de aparecer como “a receber” no mês dele/);
    expect(t()).toMatch(/a linha da cor é a soma exata dos meses, no “Recebido” \(contando a linha “Ajuste de rolo”, quando existir\) e no “A receber”/);
    // o texto antigo (A receber = o pedido do mês; a soma dos meses "não precisa bater") não existe mais
    expect(t()).not.toMatch(/não precisa bater/);
    expect(t()).not.toMatch(/“A receber” é o que foi pedido naquele mês/);
    expect(t()).not.toMatch(/seja qual for a situação dela hoje/);
    // nas linhas de Nº do pedido o A receber de cada pedido é o que falta chegar DAQUELE pedido
    expect(t()).toMatch(/o A receber \(o que ainda falta chegar\) daquele pedido/);
  });

  it("totais na PRÉVIA e no arquivo: 'Total geral', 'Total <Tipo>' só com 2 ou mais Tipos, somam só as linhas de cor (nunca Sem data / Ajuste de rolo / pai)", () => {
    expect(t()).toMatch(/Total geral/);
    expect(t()).toMatch(/Total <Tipo>|Total Forro/);
    expect(t()).toMatch(/2 ou mais Tipos/);
    expect(t()).toMatch(/linhas de cada cor|linhas das cores/);
    expect(t()).toMatch(/na prévia e no arquivo/);
    expect(t()).toMatch(/cinza claro/);
    // o texto antigo (totais SÓ no arquivo, "a prévia é paginada") não vale mais
    expect(t()).not.toMatch(/só no arquivo baixado/);
    expect(t()).not.toMatch(/um total parcial enganaria/);
  });

  it("a prévia mostra os primeiros tecidos: o total dela soma só esses (e avisa quando a prévia é cortada), os subtotais por Tipo podem não aparecer; o arquivo traz o total de todos", () => {
    expect(t()).toMatch(/soma só esses/);
    expect(t()).toMatch(/o arquivo traz o total de todos/);
    expect(t()).toMatch(/com a prévia cortada, os subtotais por Tipo podem não aparecer/);
  });

  it("o rolo derivado fica fora das linhas de mês e de pedido SÓ no Recebido (chegada física); o A receber segue a regra da cor, que não o tira", () => {
    expect(t()).toMatch(/nas linhas de mês e de pedido descritas abaixo, ele fica fora só do “Recebido”/);
    expect(t()).toMatch(/o “A receber” segue a mesma regra da linha da cor, que não o tira/);
    expect(t()).not.toMatch(/e também das linhas de mês e de pedido descritas abaixo/);
  });

  it("cor e negrito do arquivo só no Excel (.xlsx): azul nas cores com meses, cinza claro nos totais; com 1 nível o tecido sai CSV com as mesmas linhas, sem cor", () => {
    expect(t()).toMatch(/azul/);
    expect(t()).toMatch(/cinza claro e negrito/);
    expect(t()).toMatch(/negrito/);
    expect(t()).toMatch(/\.xlsx/);
    expect(t()).toMatch(/sem cor/);
  });

  it("Nº do pedido: uma linha por pedido dentro de cada mês; sem Mês/Ano, uma linha por pedido sob a cor; '(sem nº)'; só no nível Até variante e com Recebido/A receber; ±0,01", () => {
    expect(t()).toMatch(/Nº do pedido/);
    expect(t()).toMatch(/\(sem nº\)/);
    expect(t()).toMatch(/uma linha por pedido/);
    expect(t()).toMatch(/Até variante/);
    expect(t()).toMatch(/Recebido e\/ou A receber/);
    expect(t()).toMatch(/0,01/);
    expect(t()).toMatch(/a prévia avisa/);
  });

  it("a prévia avisa (revisão final): cor/negrito só no Excel (1 nível = CSV sem cor); com os 2 níveis ela mostra o Cabeçalho; Nº do pedido vazio também com o Cabeçalho marcado", () => {
    expect(t()).toMatch(/a prévia avisa disso/);
    expect(t()).toMatch(/Com os dois níveis marcados, a prévia mostra o nível “Cabeçalho”/);
    expect(t()).toMatch(/elas estão no nível “Até variante” do arquivo/);
    expect(t()).toMatch(/quando o nível Cabeçalho está marcado junto/);
  });

  it("a coluna “Pedido” saiu da lista (era o mesmo que A receber) e o texto antigo que a listava no grupo OC não existe mais", () => {
    expect(t()).toMatch(/“Pedido” saiu da lista/);
    expect(t()).not.toMatch(/OC \(Pedido/);
    expect(t()).not.toMatch(/fora de Pedido/);
    expect(t()).not.toMatch(/Pedido − Recebido/);
  });
});

describe("Manual — Plan. Tecido: lupa de produto, copiar nome/REF e a alça de arraste", () => {
  it("lista de coleções: o bloco 'Produtos' (2 letras ou mais, até 30, nome · REF · coleção) e o campo de busca de sempre", () => {
    const v = verbete("criacao_plan_tecido", "lista", "produtos_lista");
    expect(v).toBeTruthy();
    const t = JSON.stringify(v!.ajuda);
    expect(t).toMatch(/Produtos/);
    expect(t).toMatch(/2 letras ou mais/);
    expect(t).toMatch(/até 30/);
    expect(t).toMatch(/REF/);
    expect(t).toMatch(/Reprovado/);
    expect(t).toMatch(/Modo Plano/);
    expect(JSON.stringify(verbete("criacao_plan_tecido", "lista", "busca_filtros")!.ajuda)).toMatch(/produtos/);
  });

  it("M3: com produtos no bloco 'Produtos' e nenhuma coleção com aquele nome, o aviso da grade diz “veja os produtos abaixo”", () => {
    expect(JSON.stringify(verbete("criacao_plan_tecido", "lista", "produtos_lista")!.ajuda)).toMatch(/Nenhuma coleção com esse nome — veja os produtos abaixo/);
  });

  it("dentro da coleção: 'Localizar produto' localiza e destaca, NÃO filtra; leva à subcoleção certa e ao Modo Plano", () => {
    const v = verbete("criacao_plan_tecido", "modo-plano", "lupa");
    expect(v).toBeTruthy();
    const t = JSON.stringify(v!.ajuda);
    expect(t).toMatch(/Localizar produto/);
    expect(t).toMatch(/não filtra/);
    expect(t).toMatch(/Descartar alterações\?/);
    expect(t).toMatch(/Modo Plano/);
    expect(t).toMatch(/recolhidas/); // só a faixa do produto fica aberta
    expect(t).toMatch(/filtro de exibição|filtro[^"]*solto/); // solta só o filtro que escondia o card, avisando qual
    expect(t).toMatch(/acento/);
    expect(t).toMatch(/Reprovado/);
    expect(t).toMatch(/oficial/); // REF oficial: só depois de revelada
    expect(t).toMatch(/vaga/i);
  });

  it("copiar: nome e REF do card selecionáveis com o mouse; clique simples abre depois de ~0,2 s e o duplo clique só seleciona; arrasto pela alça (ao lado do ⋯)", () => {
    const v = verbete("criacao_plan_tecido", "modo-plano", "copiar");
    expect(v).toBeTruthy();
    const t = JSON.stringify(v!.ajuda);
    expect(t).toMatch(/selecionad/);
    expect(t).toMatch(/copiad/);
    expect(t).toMatch(/duplo clique/);
    expect(t).toMatch(/0,2 segundo/);
    expect(t).toMatch(/alça/);
    expect(t).toMatch(/ao lado do “⋯”/);
  });
});

describe.each([
  ["criacao_produto_acabado", "Produto Acabado"],
  ["criacao_produto_importado", "Produto Importado"],
])("Manual — %s: lupa de produto e copiar nome/REF", (pageKey) => {
  it("lupa: localiza (não filtra), na lista de coleções (bloco Produtos) e dentro da coleção; leva à subcoleção, rola até o card e destaca ~10 s", () => {
    const v = verbete(pageKey, "como-usar", "lupa");
    expect(v).toBeTruthy();
    const t = JSON.stringify(v!.ajuda);
    expect(t).toMatch(/Localizar produto/);
    expect(t).toMatch(/não filtra/);
    expect(t).toMatch(/Produtos/);
    expect(t).toMatch(/2 letras ou mais/);
    expect(t).toMatch(/até 30/);
    expect(t).toMatch(/rola até ele/);
    expect(t).toMatch(/10 segundos/);
    expect(t).toMatch(/anel/);
    expect(t).toMatch(/Reprovado/);
  });

  it("troca de subcoleção pela lupa: o Produto Acabado pergunta “Descartar alterações?”; o Importado (R20) NÃO pergunta — a edição das outras subcoleções fica pendente até o Salvar", () => {
    const t = JSON.stringify(verbete(pageKey, "como-usar", "lupa")!.ajuda);
    if (pageKey === "criacao_produto_acabado") {
      expect(t).toMatch(/Descartar alterações\?/);
    } else {
      expect(t).not.toMatch(/Descartar alterações/);
      expect(t).toMatch(/sem perguntar nada e sem descartar nada/);
      expect(t).toMatch(/continuam pendentes até o Salvar/);
    }
  });

  it("M3: com produtos no bloco 'Produtos' e nenhuma coleção com aquele nome, o aviso da grade diz “veja os produtos abaixo”", () => {
    expect(JSON.stringify(verbete(pageKey, "como-usar", "lupa")!.ajuda)).toMatch(/Nenhuma coleção com esse nome — veja os produtos abaixo/);
  });

  it("copiar: nome e REF do card podem ser selecionados e copiados; o duplo clique só seleciona", () => {
    const v = verbete(pageKey, "como-usar", "copiar");
    expect(v).toBeTruthy();
    const t = JSON.stringify(v!.ajuda);
    expect(t).toMatch(/selecionad/);
    expect(t).toMatch(/copiad/);
    expect(t).toMatch(/duplo clique/);
    expect(t).toMatch(/0,2 segundo/);
    // os cards de PA/PI não se arrastam: nada de "alça" prometida aqui
    expect(t).not.toMatch(/alça/);
  });
});

describe("Manual — Planejamento: copiar o nome/REF na lista e o Histórico do card (menu ⋯)", () => {
  it("o passo 'Como desenvolver' diz que dá para selecionar o nome/REF sem abrir o card (clique simples abre)", () => {
    expect(ajuda("criacao_planejamento", "como-usar", "desenvolver")).toMatch(/selecione o texto/);
  });

  it("o menu ⋯ lista o Histórico (na tela e na seção de ações)", () => {
    expect(ajuda("criacao_planejamento", "como-usar", "menu")).toMatch(/Histórico/);
    expect(verbete("criacao_planejamento", "acoes", "menu_mais")!.rotulo).toMatch(/Histórico/);
  });

  it("o verbete 'historico' existe na seção 'acoes' (Ações do card)", () => {
    expect(verbete("criacao_planejamento", "acoes", "historico")).toBeTruthy();
  });

  it("mostra quem moveu o card entre as etapas (antes só “Manual”) e o movimento automático como “Automático — disparado por <pessoa>”", () => {
    const t = ajuda("criacao_planejamento", "acoes", "historico");
    expect(t).toMatch(/quem moveu/);
    expect(t).toMatch(/Manual/);
    expect(t).toMatch(/Automático — disparado por/);
    expect(t).toMatch(/a mesma pessoa|mesma pessoa/); // o filtro de pessoa reúne os movimentos dela e os automáticos que ela disparou
  });

  it("filtros: Pessoa, Tipo (todos/etapa/edição), Seção e período De/Até; os filtros zeram ao fechar", () => {
    const t = ajuda("criacao_planejamento", "acoes", "historico");
    expect(t).toMatch(/filtros/);
    for (const nome of ["Pessoa", "Tipo", "Seção", "De", "Até"]) expect(t, nome).toContain(nome);
    expect(t).toMatch(/Movimentos de etapa/);
    expect(t).toMatch(/Edições/);
    expect(t).toMatch(/ao fechar o Histórico[^"]*voltam[^"]*padrão/);
  });

  it("o interruptor 'Ocultar recálculos automáticos' vem desligado e esconde só os 7 custos recalculados; edição digitada (custo simulado) nunca some", () => {
    const t = ajuda("criacao_planejamento", "acoes", "historico");
    expect(t).toMatch(/Ocultar recálculos automáticos/);
    expect(t).toMatch(/desligado/);
    expect(t).toMatch(/7 custos/);
    expect(t).toMatch(/custo simulado/);
    expect(t).toMatch(/nunca some/);
  });

  it("coluna que saiu do quadro: o histórico mostra o nome que ficou gravado", () => {
    expect(ajuda("criacao_planejamento", "acoes", "historico")).toMatch(/saiu do quadro[^"]*nome que ficou gravado/);
  });
});

describe("Manual — texto do Manual não promete o que as telas não fazem", () => {
  it("nenhum verbete novo usa o termo 'Manual' do histórico como se fosse o texto de hoje para quem moveu", () => {
    // “Manual” só aparece para dizer o que era ANTES / movimentos antigos sem autor — nunca como o valor de quem moveu agora.
    const t = ajuda("criacao_planejamento", "acoes", "historico");
    expect(t).toMatch(/antes aparecia só “Manual”|antes aparecia só/);
    expect(txt("criacao_planejamento")).not.toMatch(/Automático, disparado por/); // o texto da tela leva o travessão
  });
});
