import { describe, it, expect } from "vitest";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import { CAMPOS_TECIDO, CAMPOS_AVIAMENTO, CAMPOS_INSUMO, type CampoExport } from "@/lib/exportar/campos-por-tipo";
import { RECURSOS } from "@/lib/exportar/recursos";
import { camposVisiveis, mesclarMarcacao, colunasDoNivel, dicaOutroNivel, niveisSemColuna } from "@/lib/exportar/visibilidade";
import { ordenarColunas } from "@/components/exportar/ordenar-colunas";

// Regras PURAS de visibilidade do "Configurar guiado" do Exportar dados: coluna que não vale para o nível escolhido (ou que depende de
// um recurso desligado) fica OCULTA — nunca apagada da preferência do usuário.

const keys = (cs: readonly Pick<CampoExport, "key">[]) => cs.map((c) => c.key);
const ORDEM = keys(CAMPOS_EXPORT);
const N12 = ["1", "2"]; // os níveis que o driver do produto (e dos outros tipos) oferece

const visiveisKeys = (niveisSel: string[]) => keys(camposVisiveis(CAMPOS_EXPORT, niveisSel, N12));

describe("recursos", () => {
  it("a frente do conjunto (Produto Relacionado) está ARQUIVADA: RECURSOS.conjunto = false", () => {
    expect(RECURSOS.conjunto).toBe(false);
  });
});

describe("camposVisiveis — produto", () => {
  it("nível 1 (SKU): serviço por linha e resumo de movimentações aparecem; cor, shooting, mov_*, tamanho e preço do conjunto ficam ocultos", () => {
    const v = visiveisKeys(["1"]);
    for (const k of ["nome", "ref_sku", "lancamento", "lancado", "servico_nome", "servico_fornecedor", "servico_valor", "servico_status",
      "servicos_total", "grade_qtd_planejada", "grade_qtd_real", "tempo_total_etapas_dias", "qtd_movimentacoes"]) expect(v, k).toContain(k);
    for (const k of ["cor_base", "cor_apelido", "shooting_status", "shooting_data", "tamanho", "preco_conjunto", "mov_etapa", "mov_dias"]) expect(v, k).not.toContain(k);
    expect(v).toHaveLength(55);
  });

  it("nível 2 (Até cor): cor e shooting aparecem; serviço por linha, tamanho e preço do conjunto ficam ocultos", () => {
    const v = visiveisKeys(["2"]);
    for (const k of ["nome", "lancamento", "cor_base", "cor_apelido", "tonalidade", "shooting_status", "shooting_data", "grade_qtd_planejada"]) expect(v, k).toContain(k);
    for (const k of ["servico_nome", "servico_fornecedor", "servico_valor", "servico_status", "tamanho", "preco_conjunto"]) expect(v, k).not.toContain(k);
    expect(v).toHaveLength(54);
  });

  it("2 níveis marcados = UNIÃO (visível se preenche em pelo menos um nível marcado)", () => {
    const v = visiveisKeys(["1", "2"]);
    for (const k of ["cor_base", "cor_apelido", "tonalidade", "shooting_status", "shooting_data", "servico_nome", "servico_status", "tempo_total_etapas_dias", "qtd_movimentacoes"]) expect(v, k).toContain(k);
    expect(v).not.toContain("tamanho");
    expect(v).not.toContain("preco_conjunto");
    expect(v).toHaveLength(60);
    // a ordem em que os níveis chegam não muda nada
    expect(visiveisKeys(["2", "1"])).toEqual(v);
  });

  it("nenhum nível marcado: usa os níveis do driver (= união)", () => {
    expect(visiveisKeys([])).toEqual(visiveisKeys(["1", "2"]));
  });

  it("nível que o driver não oferece (ex.: '3' salvo na pref) é ignorado: sem nada válido, cai nos níveis do driver; 'tamanho' nunca aparece", () => {
    expect(visiveisKeys(["3"])).toEqual(visiveisKeys(["1", "2"]));
    expect(visiveisKeys(["3"])).not.toContain("tamanho");
    // '3' junto de um nível válido: só o válido conta
    expect(visiveisKeys(["1", "3"])).toEqual(visiveisKeys(["1"]));
  });

  it("'tamanho' (só nível 3, que a tela não oferece) nunca é visível, em nenhuma combinação", () => {
    for (const sel of [[], ["1"], ["2"], ["1", "2"], ["3"]]) expect(visiveisKeys(sel)).not.toContain("tamanho");
  });

  it("'preco_conjunto' fica oculto em qualquer nível enquanto o recurso do conjunto está desligado", () => {
    for (const sel of [[], ["1"], ["2"], ["1", "2"]]) expect(visiveisKeys(sel)).not.toContain("preco_conjunto");
  });

  it("recurso ligado (4º parâmetro): 'preco_conjunto' volta a ser visível, em todos os níveis (a coluna não tem `niveis`)", () => {
    for (const sel of [["1"], ["2"], ["1", "2"]]) {
      expect(keys(camposVisiveis(CAMPOS_EXPORT, sel, N12, { conjunto: true }))).toContain("preco_conjunto");
    }
  });

  it("preserva a ordem do catálogo e não muta o catálogo", () => {
    const antes = JSON.stringify(CAMPOS_EXPORT);
    const v = visiveisKeys(["1", "2"]);
    expect(v).toEqual(ORDEM.filter((k) => v.includes(k)));
    expect(JSON.stringify(CAMPOS_EXPORT)).toBe(antes);
  });

  it("devolve os próprios objetos do catálogo (rótulo, grupo e soVariante intactos)", () => {
    const nome = camposVisiveis(CAMPOS_EXPORT, ["1"], N12).find((c) => c.key === "nome");
    expect(nome).toBe(CAMPOS_EXPORT.find((c) => c.key === "nome"));
  });
});

describe("camposVisiveis — tecido (3 níveis: Cabeçalho, Até variante, Base plana)", () => {
  const N123 = ["1", "2", "3"];
  const ESTOQUE = ["est_fisico_m", "est_previsto_m", "est_reservado_m"];
  const soCabecalho = keys(CAMPOS_TECIDO.filter((c) => !c.soVariante && !c.oculto));
  const soBasePlana = keys(CAMPOS_TECIDO.filter((c) => !ESTOQUE.includes(c.key) && !c.oculto));
  const todas = keys(CAMPOS_TECIDO.filter((c) => !c.oculto));
  const rotulosVariante = CAMPOS_TECIDO.filter((c) => c.soVariante).map((c) => c.rotulo);
  const rotulosEstoque = CAMPOS_TECIDO.filter((c) => ESTOQUE.includes(c.key)).map((c) => c.rotulo);

  it("`soVariante` vale em ['2','3']; Estoque vale em ['1','2'] (fora da Base plana); os demais não têm `niveis`", () => {
    for (const c of CAMPOS_TECIDO) {
      if (c.soVariante) expect(c.niveis, c.key).toEqual(["2", "3"]);
      else if (ESTOQUE.includes(c.key)) expect(c.niveis, c.key).toEqual(["1", "2"]);
      else expect(c.niveis, c.key).toBeUndefined();
    }
  });

  it("nível 1: saem exatamente as `soVariante`; Estoque aparece", () => {
    expect(keys(camposVisiveis(CAMPOS_TECIDO, ["1"], N123))).toEqual(soCabecalho);
  });

  it("nível 3 (Base plana): `soVariante` aparece e as 3 de Estoque ficam OCULTAS", () => {
    expect(keys(camposVisiveis(CAMPOS_TECIDO, ["3"], N123))).toEqual(soBasePlana);
  });

  it("nível 2, combinações com união total ou nenhum marcado: todas as 35 visíveis", () => {
    for (const sel of [["2"], ["1", "2"], ["1", "3"], ["2", "3"], ["1", "2", "3"], []]) {
      expect(keys(camposVisiveis(CAMPOS_TECIDO, sel, N123)), sel.join("+")).toEqual(todas);
    }
  });

  it("dica do outro nível: no nível 1 lista variantes; no nível 3 lista Estoque; no 2 ou união total não há dica", () => {
    expect(dicaOutroNivel(CAMPOS_TECIDO, ["1"], N123)).toEqual(rotulosVariante);
    expect(dicaOutroNivel(CAMPOS_TECIDO, ["3"], N123)).toEqual(rotulosEstoque);
    expect(dicaOutroNivel(CAMPOS_TECIDO, ["2"], N123)).toEqual([]);
    expect(dicaOutroNivel(CAMPOS_TECIDO, ["1", "2"], N123)).toEqual([]);
    expect(dicaOutroNivel(CAMPOS_TECIDO, ["1", "3"], N123)).toEqual([]);
  });

  it("colunasDoNivel: nível 1 sem variante; nível 2 com todas; nível 3 sem Estoque", () => {
    expect(colunasDoNivel(todas, "1", CAMPOS_TECIDO)).toEqual(soCabecalho);
    expect(colunasDoNivel(todas, "2", CAMPOS_TECIDO)).toEqual(todas);
    expect(colunasDoNivel(todas, "3", CAMPOS_TECIDO)).toEqual(soBasePlana);
  });
});

describe.each([
  ["aviamento", CAMPOS_AVIAMENTO],
  ["insumo", CAMPOS_INSUMO],
] as const)("camposVisiveis — %s (só as `soVariante` dependem do nível)", (_tipo, catalogo) => {
  // `oculto` (oc_pedido_m do tecido) nunca é visível, em nenhum nível: fica fora das listas "visíveis" abaixo
  const soCabecalho = keys(catalogo.filter((c) => !c.soVariante && !c.oculto));
  const todas = keys(catalogo.filter((c) => !c.oculto));
  const rotulosVariante = catalogo.filter((c) => c.soVariante).map((c) => c.rotulo);

  it("campo `soVariante` vale só no nível 2 (derivado na definição); os demais não têm `niveis`", () => {
    for (const c of catalogo) {
      if (c.soVariante) expect(c.niveis, c.key).toEqual(["2"]);
      else expect(c.niveis, c.key).toBeUndefined();
    }
  });

  it("nível 1: nenhuma coluna some sem querer — saem exatamente as `soVariante`", () => {
    expect(keys(camposVisiveis(catalogo, ["1"], N12))).toEqual(soCabecalho);
  });

  it("nível 2 e os dois níveis: todas as colunas", () => {
    expect(keys(camposVisiveis(catalogo, ["2"], N12))).toEqual(todas);
    expect(keys(camposVisiveis(catalogo, ["1", "2"], N12))).toEqual(todas);
    expect(keys(camposVisiveis(catalogo, [], N12))).toEqual(todas);
  });

  it("dica do outro nível: no nível 1 lista as colunas de variante; no 2 (ou nos dois) não há dica", () => {
    expect(dicaOutroNivel(catalogo, ["1"], N12)).toEqual(rotulosVariante);
    expect(dicaOutroNivel(catalogo, ["2"], N12)).toEqual([]);
    expect(dicaOutroNivel(catalogo, ["1", "2"], N12)).toEqual([]);
  });

  it("colunasDoNivel: o nível 1 leva só as de cabeçalho; o nível 2 leva todas", () => {
    expect(colunasDoNivel(todas, "1", catalogo)).toEqual(soCabecalho);
    expect(colunasDoNivel(todas, "2", catalogo)).toEqual(todas);
  });
});

describe("campo `oculto` — a coluna que o servidor aceita mas a tela nunca oferece (oc_pedido_m do tecido)", () => {
  const ordemTecido = keys(CAMPOS_TECIDO);
  const visTecido = (sel: string[]) => keys(camposVisiveis(CAMPOS_TECIDO, sel, N12));

  it("campo oculto nunca é visível, mas a marcação dele fica na pref", () => {
    const oc = CAMPOS_TECIDO.find((c) => c.key === "oc_pedido_m")!;
    expect(oc.oculto).toBe(true);
    // nunca visível, em nenhum nível (nem sem nível marcado); o contador do seletor = visíveis: 36 − 1 oculta = 35 nos 2 níveis
    for (const sel of [[], ["1"], ["2"], ["1", "2"]]) expect(visTecido(sel), sel.join()).not.toContain("oc_pedido_m");
    expect(visTecido(["1", "2"])).toHaveLength(35);
    // preferência antiga com o Pedido marcado: NÃO chega ao servidor (marcadas ∩ visíveis)...
    const pref = ["nome", "oc_pedido_m", "oc_recebido_m"];
    const vis = visTecido(["1", "2"]);
    expect(ordenarColunas(pref, [], vis)).toEqual(["nome", "oc_recebido_m"]);
    // ... e a marcação dele FICA na pref depois de "Marcar tudo" e de "Desmarcar tudo" (só quem a escondeu a muda)
    const marcaTudo = mesclarMarcacao(pref, vis, vis, ordemTecido);
    expect(marcaTudo).toContain("oc_pedido_m");
    expect(ordenarColunas(marcaTudo, [], vis)).not.toContain("oc_pedido_m");
    expect(mesclarMarcacao(marcaTudo, vis, [], ordemTecido)).toEqual(["oc_pedido_m"]);
    // tentar marcar o oculto pela tela (chave que não é visível) é ignorado
    expect(mesclarMarcacao(["nome"], vis, ["nome", "oc_pedido_m"], ordemTecido)).toEqual(["nome"]);
  });

  it("`oculto` vale para qualquer catálogo (campo sintético) e não depende de nível nem de recurso; os demais campos seguem as regras de sempre", () => {
    const cat: CampoExport[] = [
      { key: "a", rotulo: "A", soVariante: false, oculto: true },
      { key: "b", rotulo: "B", soVariante: false },
      { key: "c", rotulo: "C", soVariante: true, niveis: ["2"] },
    ];
    expect(keys(camposVisiveis(cat, ["1"], N12))).toEqual(["b"]);
    expect(keys(camposVisiveis(cat, ["2"], N12))).toEqual(["b", "c"]);
    expect(keys(camposVisiveis(cat, ["1", "2"], N12, { conjunto: true }))).toEqual(["b", "c"]);
    // dica do outro nível não cita a oculta
    expect(dicaOutroNivel(cat, ["1"], N12)).toEqual(["C"]);
  });
});

describe("mesclarMarcacao — ocultar não é apagar", () => {
  it("pref antiga com 'preco_conjunto' marcado NÃO vaza para o que vai ao servidor/arquivo, mas a pref continua guardando a chave", () => {
    const pref = ["nome", "preco_conjunto", "cor_base"];
    const vis = visiveisKeys(["1"]);
    // o que a tela manda ao servidor = marcadas ∩ visíveis (colunasSel)
    expect(ordenarColunas(pref, [], vis)).toEqual(["nome"]);
    // "Marcar tudo" (só nas visíveis) não perde as ocultas marcadas e não as manda
    const depois = mesclarMarcacao(pref, vis, vis, ORDEM);
    expect(depois).toContain("preco_conjunto");
    expect(depois).toContain("cor_base");
    expect(ordenarColunas(depois, [], vis)).not.toContain("preco_conjunto");
    expect(ordenarColunas(depois, [], vis)).not.toContain("cor_base");
  });

  it("'Marcar tudo' marca só as visíveis: oculta que NÃO estava marcada continua desmarcada", () => {
    const vis = visiveisKeys(["1"]);
    const depois = mesclarMarcacao(["nome"], vis, vis, ORDEM);
    expect(depois).toEqual(ORDEM.filter((k) => vis.includes(k)));
    for (const k of ["cor_base", "cor_apelido", "shooting_status", "shooting_data", "tamanho", "preco_conjunto"]) expect(depois, k).not.toContain(k);
  });

  it("desmarcar tudo que está visível deixa só as ocultas marcadas", () => {
    const vis = visiveisKeys(["1"]);
    expect(mesclarMarcacao(["nome", "servico_nome", "cor_base", "preco_conjunto"], vis, [], ORDEM)).toEqual(["preco_conjunto", "cor_base"]);
  });

  it("trocar de nível e voltar reapresenta a marcação (nada some pelo caminho)", () => {
    const marcadasVisiveis = (pref: string[], vis: string[]) => pref.filter((k) => vis.includes(k));

    let pref = ["nome", "cor_base", "servico_nome"];
    // nível 1: a pessoa acrescenta "Lançamento"
    const vis1 = visiveisKeys(["1"]);
    pref = mesclarMarcacao(pref, vis1, [...marcadasVisiveis(pref, vis1), "lancamento"], ORDEM);
    expect(pref).toEqual(["nome", "cor_base", "servico_nome", "lancamento"]);

    // vai para o nível 2: vê "nome", "cor_base" e "lancamento" marcadas (serviço fica oculto, mas guardado); acrescenta "Shooting"
    const vis2 = visiveisKeys(["2"]);
    expect(marcadasVisiveis(pref, vis2)).toEqual(["nome", "cor_base", "lancamento"]);
    pref = mesclarMarcacao(pref, vis2, [...marcadasVisiveis(pref, vis2), "shooting_status"], ORDEM);
    expect(pref).toContain("servico_nome");

    // volta ao nível 1: tudo o que estava marcado lá continua marcado
    expect(marcadasVisiveis(pref, vis1)).toEqual(["nome", "servico_nome", "lancamento"]);
    // e a marcação de cor/shooting também seguiu guardada
    expect(pref).toEqual(["nome", "cor_base", "servico_nome", "lancamento", "shooting_status"]);
  });

  it("2 níveis marcados (união): alternar uma coluna de um nível mantém as do outro", () => {
    const vis = visiveisKeys(["1", "2"]);
    const pref = ["nome", "cor_base", "servico_nome", "preco_conjunto"];
    // desmarca "cor_base"; "servico_nome" (outro nível) e "preco_conjunto" (oculta) seguem
    const depois = mesclarMarcacao(pref, vis, pref.filter((k) => vis.includes(k) && k !== "cor_base"), ORDEM);
    expect(depois).toEqual(["nome", "preco_conjunto", "servico_nome"]);
  });

  it("NUNCA perde chave oculta marcada, em nenhuma combinação de nível e de marcação", () => {
    const pref = ["nome", "cor_base", "shooting_data", "servico_valor", "tamanho", "preco_conjunto", "lancamento"];
    for (const sel of [[], ["1"], ["2"], ["1", "2"]]) {
      const vis = visiveisKeys(sel);
      const ocultasMarcadas = pref.filter((k) => !vis.includes(k));
      for (const novas of [[], vis, vis.slice(0, 5)]) {
        const depois = mesclarMarcacao(pref, vis, novas, ORDEM);
        for (const k of ocultasMarcadas) expect(depois, `${sel.join("+")}: ${k}`).toContain(k);
      }
    }
  });

  it("devolve na ordem do catálogo, sem duplicar, e não muta as entradas", () => {
    const pref = ["servico_nome", "nome", "nome"];
    const vis = ["nome", "ref_sku"];
    const novas = ["ref_sku", "nome", "ref_sku"];
    const antes = JSON.stringify([pref, vis, novas]);
    expect(mesclarMarcacao(pref, vis, novas, ORDEM)).toEqual(["nome", "ref_sku", "servico_nome"]);
    expect(JSON.stringify([pref, vis, novas])).toBe(antes);
  });

  it("chave que não é do catálogo (pref antiga/nova demais) é preservada, ao fim", () => {
    const vis = visiveisKeys(["1"]);
    expect(mesclarMarcacao(["nome", "chave_desconhecida"], vis, ["nome", "ref_sku"], ORDEM)).toEqual(["nome", "ref_sku", "chave_desconhecida"]);
  });

  it("marcada informada que não é visível é ignorada (a marcação oculta só muda por quem a escondeu)", () => {
    const vis = visiveisKeys(["1"]);
    expect(mesclarMarcacao(["nome"], vis, ["nome", "cor_base"], ORDEM)).toEqual(["nome"]);
  });
});

describe("colunasDoNivel — o ARQUIVO leva, em cada aba, só as colunas que valem para o nível", () => {
  const colunas = ["nome", "cor_base", "servico_nome", "shooting_status", "lancamento", "grade_qtd_planejada"];

  it("nível 1 (SKU): sem Cor base/Shooting; com Serviço por linha", () => {
    expect(colunasDoNivel(colunas, "1", CAMPOS_EXPORT)).toEqual(["nome", "servico_nome", "lancamento", "grade_qtd_planejada"]);
  });

  it("nível 2 (Cor): sem as 4 de Serviço por linha; com Cor base/Shooting", () => {
    expect(colunasDoNivel(colunas, "2", CAMPOS_EXPORT)).toEqual(["nome", "cor_base", "shooting_status", "lancamento", "grade_qtd_planejada"]);
    for (const k of ["servico_nome", "servico_fornecedor", "servico_valor", "servico_status"]) {
      expect(colunasDoNivel([k], "2", CAMPOS_EXPORT)).toEqual([]);
    }
  });

  it("'Lançamento' (sem `niveis`) vai nos dois níveis", () => {
    expect(colunasDoNivel(["lancamento"], "1", CAMPOS_EXPORT)).toEqual(["lancamento"]);
    expect(colunasDoNivel(["lancamento"], "2", CAMPOS_EXPORT)).toEqual(["lancamento"]);
  });

  it("colunas dinâmicas de grade (gplan__/greal__) passam, e a ordem recebida é mantida", () => {
    const cols = ["nome", "gplan__40|M", "greal__40|M", "gplan__42|G", "cor_base"];
    expect(colunasDoNivel(cols, "1", CAMPOS_EXPORT)).toEqual(["nome", "gplan__40|M", "greal__40|M", "gplan__42|G"]);
    expect(colunasDoNivel(cols, "2", CAMPOS_EXPORT)).toEqual(cols);
  });

  it("chave fora do catálogo passa (a RPC já valida; aqui só se filtra por nível)", () => {
    expect(colunasDoNivel(["nome", "chave_desconhecida"], "1", CAMPOS_EXPORT)).toEqual(["nome", "chave_desconhecida"]);
  });

  it("não muta a entrada", () => {
    const entrada = ["nome", "cor_base"];
    colunasDoNivel(entrada, "1", CAMPOS_EXPORT);
    expect(entrada).toEqual(["nome", "cor_base"]);
  });
});

describe("niveisSemColuna — níveis marcados cuja aba ficaria SEM nenhuma coluna (a aba é pulada no arquivo)", () => {
  it("só 'Cor base' com SKU + Até cor: o SKU fica sem coluna", () => {
    expect(niveisSemColuna(["cor_base"], ["1", "2"], CAMPOS_EXPORT)).toEqual(["1"]);
  });
  it("só serviço por linha com SKU + Até cor: o Até cor fica sem coluna", () => {
    expect(niveisSemColuna(["servico_nome", "servico_valor"], ["1", "2"], CAMPOS_EXPORT)).toEqual(["2"]);
  });
  it("coluna que vale nos dois níveis (ou grade dinâmica): nenhum nível fica sem coluna", () => {
    expect(niveisSemColuna(["nome"], ["1", "2"], CAMPOS_EXPORT)).toEqual([]);
    expect(niveisSemColuna(["cor_base", "lancamento"], ["1", "2"], CAMPOS_EXPORT)).toEqual([]);
    expect(niveisSemColuna(["gplan__40|M"], ["1", "2"], CAMPOS_EXPORT)).toEqual([]);
  });
  it("só olha os níveis marcados e mantém a ordem recebida", () => {
    expect(niveisSemColuna(["cor_base"], ["1"], CAMPOS_EXPORT)).toEqual(["1"]);
    expect(niveisSemColuna(["cor_base"], ["2"], CAMPOS_EXPORT)).toEqual([]);
    expect(niveisSemColuna(["nome"], [], CAMPOS_EXPORT)).toEqual([]);
    expect(niveisSemColuna(["x"], ["2", "1"], [{ key: "x", rotulo: "X", soVariante: false, niveis: ["9"] }])).toEqual(["2", "1"]);
  });
  it("tecido: só colunas de variante com os 2 níveis deixa o cabeçalho sem coluna", () => {
    expect(niveisSemColuna(["cor_base", "codigo_variante"], ["1", "2"], CAMPOS_TECIDO)).toEqual(["1"]);
  });
});

describe("dicaOutroNivel — 'Com o outro nível também aparecem: …'", () => {
  it("só SKU: avisa de Cor base, Cor apelido, Tonalidade, Shooting e Data de shooting (na ordem do catálogo)", () => {
    expect(dicaOutroNivel(CAMPOS_EXPORT, ["1"], N12)).toEqual(["Cor base", "Cor apelido", "Tonalidade", "Shooting", "Data de shooting"]);
  });

  it("só Até cor: avisa das 4 colunas de Serviço por linha e das 2 de resumo de movimentações (só SKU)", () => {
    expect(dicaOutroNivel(CAMPOS_EXPORT, ["2"], N12)).toEqual([
      "Serviço", "Serviço — fornecedor", "Serviço — valor (R$)", "Serviço — status",
      "Tempo total nas etapas (dias)", "Nº de movimentações",
    ]);
  });

  it("os dois níveis (ou nenhum): nada a avisar — a lista já é a união", () => {
    expect(dicaOutroNivel(CAMPOS_EXPORT, ["1", "2"], N12)).toEqual([]);
    expect(dicaOutroNivel(CAMPOS_EXPORT, [], N12)).toEqual([]);
  });

  it("nunca cita coluna que não aparece em nível nenhum (Tamanho; Preço do conjunto com o recurso desligado)", () => {
    for (const sel of [["1"], ["2"]]) {
      const dica = dicaOutroNivel(CAMPOS_EXPORT, sel, N12);
      expect(dica).not.toContain("Tamanho");
      expect(dica).not.toContain("Preço do conjunto");
    }
  });
});
