import { describe, it, expect } from "vitest";
import { seloPorChaves, seloSecaoBom } from "@/components/planejamento/planejamento-detail/ficha/selos-bom";
import {
  CONDICOES_SECAO_SHEET, ORDEM_SECOES_SHEET, dataBR, numerarSecoes, seloCadSecao, seloObservacoes, seloProva, seloRelacionado, selosSecoesSheet,
  type EntradaSelosSheet, type SecaoSheetKey,
} from "@/components/planejamento/planejamento-detail/ficha/selos-secoes";

// F3.3 — numeração "N." e selos de TODAS as seções do Sheet unificado (adiados da F3.1, §7 T2), por MAPA PRÓPRIO
// (decisão travada 8 — o catálogo e `CondicaoSecao` não mudam). Regras do `reqBadge` e dos selos informativos do Dev.
describe("numerarSecoes", () => {
  it("1..N contínuo na ordem do mockup, pulando as ocultas", () => {
    const v = new Set<SecaoSheetKey>(["info", "tecidos", "cad", "preco", "anexos", "relacionado"]);
    expect(numerarSecoes(v)).toEqual({ info: 1, tecidos: 2, cad: 3, preco: 4, anexos: 5, relacionado: 6 });
  });
  it("Dialog 'Novo Modelo' (mockup gen_novo.py:13-20, R7): só '1. Informações Gerais' (a Coleção entrou nela em 11/dez/2026); Tecidos/Mão de obra/Anexos sem número", () => {
    const v = new Set<SecaoSheetKey>(["info", "tecidos_novo", "mao_obra_novo", "anexos"]);
    expect(numerarSecoes(v, { dialogNovo: true })).toEqual({ info: 1 });
  });
  it("numeração final (1–15) com a Coleção DENTRO da seção 1 (11/dez/2026) e a Modelista logo depois de Desenvolvimento: Desenvolvimento = 2, Modelista = 3, Códigos = 4, Preço e Custos = 11, sem Mão de obra", () => {
    const v = new Set<SecaoSheetKey>([
      "info", "desenvolvimento", "modelista", "codigos", "prova", "tecidos", "aviamentos", "insumos", "grade", "cad",
      "preco", "anexos", "observacoes", "lancamento", "relacionado",
    ]);
    expect(numerarSecoes(v)).toEqual({
      info: 1, desenvolvimento: 2, modelista: 3, codigos: 4, prova: 5, tecidos: 6, aviamentos: 7, insumos: 8, grade: 9, cad: 10,
      preco: 11, anexos: 12, observacoes: 13, lancamento: 14, relacionado: 15,
    });
  });
  it("Modelista: ORDEM = info, desenvolvimento, modelista, codigos…; numera 3 entre Desenvolvimento e Códigos e renumera o resto", () => {
    expect(ORDEM_SECOES_SHEET.slice(0, 4)).toEqual(["info", "desenvolvimento", "modelista", "codigos"]);
    expect(numerarSecoes(new Set<SecaoSheetKey>(["info", "desenvolvimento", "modelista", "codigos"]))).toEqual({ info: 1, desenvolvimento: 2, modelista: 3, codigos: 4 });
  });
  it("sem 'modelista' visível (bloco de equipe oculto no comprado), Códigos volta a ser 3 — a numeração segue o que está na tela", () => {
    expect(numerarSecoes(new Set<SecaoSheetKey>(["info", "desenvolvimento", "codigos"]))).toEqual({ info: 1, desenvolvimento: 2, codigos: 3 });
  });
  it("sem 'codigos' visível, tudo depois do 2 recua 1 (a numeração segue o que está na tela)", () => {
    const v = new Set<SecaoSheetKey>(["info", "desenvolvimento", "prova", "preco", "relacionado"]);
    expect(numerarSecoes(v)).toEqual({ info: 1, desenvolvimento: 2, prova: 3, preco: 4, relacionado: 5 });
  });
  it("a seção 'Coleção' não existe mais na ordem nem nas condições (os 6 campos moram na seção 1) e a numeração nunca pula", () => {
    expect((ORDEM_SECOES_SHEET as readonly string[]).includes("colecao")).toBe(false);
    expect(Object.keys(CONDICOES_SECAO_SHEET)).not.toContain("colecao");
    // todo conjunto visível (aqui, a ordem inteira) numera 1..N sem buraco
    const n = numerarSecoes(new Set(ORDEM_SECOES_SHEET));
    expect(Object.values(n).sort((a, b) => (a as number) - (b as number))).toEqual(ORDEM_SECOES_SHEET.map((_, i) => i + 1));
  });
  it("requisitos que eram da Coleção (linha_definida, colecao_preenchida) e demais campos da seção 1 são da seção 1 (info)", () => {
    expect(CONDICOES_SECAO_SHEET.info).toEqual([
      "categoria_definida", "subcategoria1_definida", "subcategoria2_definida", "estilista_definido", "linha_definida", "colecao_preenchida",
      "subcolecao_preenchida", "lancamento_semana_preenchido", "mes_definido", "ano_definido",
      "ncm_preenchido", "titulo_pagina_preenchido", "keywords_preenchidas", "descricao_produto_preenchida",
      "peso_preenchido", "dimensoes_preenchidas", "lacrado_fechado",
    ]);
  });
});

describe("CONDICOES_SECAO_SHEET — Modelista (dez/2026): `modelista_definido` e `molde_preenchido`", () => {
  it("modelista = ['modelista_definido', 'molde_preenchido']; desenvolvimento NÃO contém `modelista_definido` (as outras 3 ficam)", () => {
    expect(CONDICOES_SECAO_SHEET.modelista).toEqual(["modelista_definido", "molde_preenchido"]);
    expect(CONDICOES_SECAO_SHEET.desenvolvimento).toEqual(["piloteiro_definido", "data_desenho_tecnico", "data_aprovacao"]);
    expect(CONDICOES_SECAO_SHEET.desenvolvimento).not.toContain("modelista_definido");
  });
});

describe("seloPorChaves (selos-bom) — regra do reqBadge do Dev para qualquer lista", () => {
  it("sem requisito configurado ⇒ null; todos ok ⇒ 'ok'; falta 1 ⇒ 'falta x' com a condição", () => {
    expect(seloPorChaves(["modelista_definido"], new Set(), {})).toBeNull();
    expect(seloPorChaves(["modelista_definido"], new Set(["modelista_definido"]), { modelista_definido: true })).toEqual({ tone: "ok", texto: "ok" });
    const s = seloPorChaves(["modelista_definido", "data_lancamento_preenchida"], new Set(["modelista_definido", "data_lancamento_preenchida"]), { modelista_definido: true });
    expect(s?.texto).toBe("falta data de lançamento (planejada) preenchida");
    expect(s?.condicaoUnica?.key).toBe("data_lancamento_preenchida");
  });
  it("seloSecaoBom (F3.2) segue igual — requisito satisfeito numa seção NÃO vazia", () => {
    expect(seloSecaoBom("grade", new Set(["grade_preenchida"]), { grade_preenchida: true }, { nTecidos: 0, todosBlocosComArtigoTemVariante: true, nAviamentos: 0, nInsumos: 0, gradeTotalGeral: 5 })).toEqual({ tone: "ok", texto: "ok" });
  });
  it("seloSecaoBom — requisito satisfeito numa seção VAZIA (gradeTotalGeral===0) ⇒ sem selo (pedido do dono 25/set)", () => {
    expect(seloSecaoBom("grade", new Set(["grade_preenchida"]), { grade_preenchida: true }, { nTecidos: 0, todosBlocosComArtigoTemVariante: true, nAviamentos: 0, nInsumos: 0, gradeTotalGeral: 0 })).toBeUndefined();
  });
});

// Decisão do dono (25/set): seção sem NADA preenchido não mostra selo nenhum — exceto o aviso âmbar "falta …" de
// um requisito do kanban daquela seção (`seloDeSecao`, selos-bom.ts). Os `expect` marcados MUDOU abaixo antes
// esperavam um selo cinza ("faltam dados"/"vazio"/"sem serviço"/"sem data") para seção VAZIA; agora esperam
// `undefined`.
describe("selosSecoesSheet", () => {
  const base: EntradaSelosSheet = {
    requeridas: new Set(), satisfeitas: null, podeVerCustos: true,
    infoCompleta: true, infoVazia: false,
    desenvolvimentoCompleto: false, desenvolvimentoVazia: true,
    modelistaCompleto: false, modelistaVazia: true,
    preco: { efetivo: 289.9, markup: 2.91 }, maoObraAviso: null,
    anexos: { fotoModelo: true, fotoReferencia: true, desenho: true, croqui: true }, lancamento: { lancado: false, data: "2027-03-15" },
  };
  it("informativos (sem requisito da loja) — mockup gen_main.py", () => {
    const s = selosSecoesSheet(base);
    expect(s.info).toEqual({ tone: "ok", texto: "completa" });
    // 11/dez/2026: a seção "Coleção" saiu — não há mais selo (nem o resumo "Verão 2027 · Casual · lanç. 2 · mar/2027") para ela.
    expect("colecao" in s).toBe(false);
    // MUDOU: era { tone: "muted", texto: "faltam dados" } — `base.desenvolvimentoVazia=true` (nenhum campo da
    // equipe/cronograma preenchido) e sem requisito do kanban ⇒ sem selo.
    expect(s.desenvolvimento).toBeUndefined();
    expect(s.preco?.texto).toMatch(/^Preço de venda R\$\s?289,90 · markup 2,91×$/);
    expect(s.anexos).toEqual({ tone: "ok", texto: "anexos ok" });
    expect(s.lancamento).toEqual({ tone: "muted", texto: "15/03/2027" });
  });
  it("Desenvolvimento com dado preenchido mas incompleto (não vazio) → volta o informativo 'faltam dados'", () => {
    const s = selosSecoesSheet({ ...base, desenvolvimentoVazia: false });
    expect(s.desenvolvimento).toEqual({ tone: "muted", texto: "faltam dados" });
  });
  it("requisito da loja numa seção vazia NÃO satisfeito → mantém o aviso âmbar 'falta …'", () => {
    const s = selosSecoesSheet({ ...base, requeridas: new Set(["data_aprovacao"]), satisfeitas: { data_aprovacao: false } });
    expect(s.desenvolvimento?.tone).toBe("warn");
    expect(s.desenvolvimento?.texto).toBe("falta data de aprovação preenchida");
  });
  it("Modelista (dez/2026) — vazia sem requisito ⇒ sem selo; completa ⇒ 'completa'; com algo mas sem pessoa ⇒ 'faltam dados'", () => {
    expect(selosSecoesSheet(base).modelista).toBeUndefined(); // base: modelistaVazia = true
    expect(selosSecoesSheet({ ...base, modelistaVazia: false, modelistaCompleto: true }).modelista).toEqual({ tone: "ok", texto: "completa" });
    expect(selosSecoesSheet({ ...base, modelistaVazia: false, modelistaCompleto: false }).modelista).toEqual({ tone: "muted", texto: "faltam dados" });
  });
  it("Modelista — requisito `modelista_definido` exigido e NÃO satisfeito ⇒ âmbar 'falta …' (também com a seção vazia); satisfeito ⇒ 'ok'; o Desenvolvimento NÃO o herda", () => {
    const exige = { requeridas: new Set(["modelista_definido"]) };
    const falta = selosSecoesSheet({ ...base, ...exige, satisfeitas: { modelista_definido: false } });
    expect(falta.modelista?.tone).toBe("warn");
    expect(falta.modelista?.texto).toBe("falta modelista definido");
    expect(falta.desenvolvimento).toBeUndefined(); // o requisito é da seção Modelista, não do Desenvolvimento
    const naoVazia = selosSecoesSheet({ ...base, ...exige, modelistaVazia: false, satisfeitas: { modelista_definido: false } });
    expect(naoVazia.modelista?.tone).toBe("warn");
    const ok = selosSecoesSheet({ ...base, ...exige, modelistaVazia: false, modelistaCompleto: true, satisfeitas: { modelista_definido: true } });
    expect(ok.modelista).toEqual({ tone: "ok", texto: "ok" });
  });
  it("11/dez/2026 — requisito de Linha/Coleção da loja NÃO satisfeito vira o aviso âmbar do cabeçalho da seção 1; cumprido, 'ok'", () => {
    const falta = selosSecoesSheet({
      ...base, requeridas: new Set(["categoria_definida", "linha_definida"]),
      satisfeitas: { categoria_definida: true, linha_definida: false },
    });
    expect(falta.info?.tone).toBe("warn");
    expect(falta.info?.texto).toBe("falta linha definida");
    const duas = selosSecoesSheet({
      ...base, requeridas: new Set(["linha_definida", "colecao_preenchida"]),
      satisfeitas: { linha_definida: false, colecao_preenchida: false },
    });
    expect(duas.info).toMatchObject({ tone: "warn", texto: "faltam 2" });
    const ok = selosSecoesSheet({
      ...base, requeridas: new Set(["linha_definida", "colecao_preenchida"]),
      satisfeitas: { linha_definida: true, colecao_preenchida: true },
    });
    expect(ok.info).toEqual({ tone: "ok", texto: "ok" });
    // as regras de infoCompleta/infoVazia NÃO mudaram: com a seção 1 vazia (nome, estilista e categoria vazios) só o âmbar sobrevive
    expect(selosSecoesSheet({ ...base, infoCompleta: false, infoVazia: true }).info).toBeUndefined();
    expect(selosSecoesSheet({
      ...base, infoCompleta: false, infoVazia: true, requeridas: new Set(["colecao_preenchida"]), satisfeitas: { colecao_preenchida: false },
    }).info?.tone).toBe("warn");
  });
  it("requisito da loja SATISFEITO numa seção vazia → sem selo (não é mais 'ok' vácuo — pedido do dono)", () => {
    const s = selosSecoesSheet({ ...base, requeridas: new Set(["data_aprovacao"]), satisfeitas: { data_aprovacao: true } });
    // MUDOU: era { tone: "ok", texto: "ok" } — o requisito vacuamente satisfeito numa seção sem NADA preenchido
    // não deve mais acender "ok".
    expect(s.desenvolvimento).toBeUndefined();
  });
  it("condições ainda não carregadas ⇒ seção vazia sem selo (nunca 'falta' no escuro)", () => {
    // MUDOU: era { tone: "muted", texto: "faltam dados" }.
    expect(selosSecoesSheet({ ...base, requeridas: new Set(["data_aprovacao"]), satisfeitas: null }).desenvolvimento).toBeUndefined();
  });
  it("invariante #12: sem ver custos, nada em R$ no selo de Preço", () => {
    expect(selosSecoesSheet({ ...base, podeVerCustos: false }).preco).toBeUndefined();
  });
  it("estado do lançamento", () => {
    expect(selosSecoesSheet({ ...base, lancamento: { lancado: true, data: "2027-03-15" } }).lancamento).toEqual({ tone: "ok", texto: "lançado" });
  });
  it("lançamento vazio (não lançado e sem data) sem requisito ⇒ sem selo", () => {
    // MUDOU: era { tone: "muted", texto: "sem data" }.
    expect(selosSecoesSheet({ ...base, lancamento: { lancado: false, data: null } }).lancamento).toBeUndefined();
  });
  // Decisão do dono (25/set): são 4 anexos totais (foto do modelo, foto de referência, desenho técnico,
  // croqui — a Ficha de Medida NÃO conta). Substitui a regra antiga de "texto do 1º anexo presente".
  it("anexos: contagem de 4 (0/1/2/4 presentes)", () => {
    // MUDOU: era { tone: "muted", texto: "vazio" } — 0 de 4 anexos, sem requisito ⇒ sem selo.
    expect(selosSecoesSheet({ ...base, anexos: { fotoModelo: false, fotoReferencia: false, desenho: false, croqui: false } }).anexos)
      .toBeUndefined();
    const umSo = selosSecoesSheet({ ...base, anexos: { fotoModelo: true, fotoReferencia: false, desenho: false, croqui: false } }).anexos;
    expect(umSo).toEqual({
      tone: "muted", texto: "1 de 4 anexos",
      title: "Tem: foto do modelo · Faltam: foto de referência, desenho técnico, croqui",
    });
    const dois = selosSecoesSheet({ ...base, anexos: { fotoModelo: false, fotoReferencia: true, desenho: true, croqui: false } }).anexos;
    expect(dois).toEqual({
      tone: "muted", texto: "2 de 4 anexos",
      title: "Tem: foto de referência, desenho técnico · Faltam: foto do modelo, croqui",
    });
    expect(selosSecoesSheet({ ...base, anexos: { fotoModelo: true, fotoReferencia: true, desenho: true, croqui: true } }).anexos)
      .toEqual({ tone: "ok", texto: "anexos ok" });
  });
  it("anexos 0 de 4 com requisito do kanban NÃO satisfeito → mantém o aviso âmbar", () => {
    const s = selosSecoesSheet({
      ...base, anexos: { fotoModelo: false, fotoReferencia: false, desenho: false, croqui: false },
      requeridas: new Set(["anexo_croqui"]), satisfeitas: { anexo_croqui: false },
    });
    expect(s.anexos?.tone).toBe("warn");
  });
});

describe("selos auxiliares", () => {
  it("CAD: vazio (linhas===0) sem requisito ⇒ sem selo; com requisito NÃO satisfeito ⇒ aviso âmbar", () => {
    // MUDOU: era { tone: "muted", texto: "vazio" } — CAD vazio (linhas===0), sem requisito ⇒ sem selo.
    expect(seloCadSecao({ requeridas: new Set(), satisfeitas: null, linhas: 0, faltas: [], antesDaOrdem: false })).toBeUndefined();
    const s = seloCadSecao({ requeridas: new Set(["cad_preenchido"]), satisfeitas: { cad_preenchido: false }, linhas: 0, faltas: [], antesDaOrdem: false });
    expect(s?.tone).toBe("warn");
  });
  it("CAD não vazio: antes da Ordem / falta X / ok; requisito cad_preenchido vence", () => {
    expect(seloCadSecao({ requeridas: new Set(), satisfeitas: null, linhas: 2, faltas: [], antesDaOrdem: true })).toEqual({ tone: "muted", texto: "após a Ordem de Criação" });
    expect(seloCadSecao({ requeridas: new Set(), satisfeitas: null, linhas: 2, faltas: ["metragem planejada"], antesDaOrdem: false })?.texto).toBe("falta metragem planejada");
    expect(seloCadSecao({ requeridas: new Set(), satisfeitas: null, linhas: 2, faltas: [], antesDaOrdem: false })).toEqual({ tone: "ok", texto: "ok" });
    expect(seloCadSecao({ requeridas: new Set(["cad_preenchido"]), satisfeitas: { cad_preenchido: true }, linhas: 2, faltas: ["consumo"], antesDaOrdem: false })).toEqual({ tone: "ok", texto: "ok" });
  });
  it("Prova, Observações, Produto Relacionado — decisão do dono 25/set: vazio (0/sem conjunto) ⇒ sem selo (não têm requisito de kanban nessas seções)", () => {
    // MUDOU: era { tone: "muted", texto: "sem ajustes" }.
    expect(seloProva(0)).toBeUndefined();
    expect(seloProva(2)).toEqual({ tone: "info", texto: "2 abertos" });
    expect(seloObservacoes(1)).toEqual({ tone: "muted", texto: "1 observação" });
    // MUDOU: era { tone: "muted", texto: "nenhuma" }.
    expect(seloObservacoes(0)).toBeUndefined();
    // MUDOU: era { tone: "muted", texto: "nenhum" }.
    expect(seloRelacionado(false)).toBeUndefined();
  });
  it("datas", () => {
    expect(dataBR("2027-03-15")).toBe("15/03/2027");
    expect(dataBR(null)).toBe("");
  });
});

describe("selosSecoesSheet — F3.6: requisitos de Mão de obra no selo de Preço e Custos (Ruling R15)", () => {
  const base: EntradaSelosSheet = {
    requeridas: new Set(), satisfeitas: null, podeVerCustos: true,
    infoCompleta: true, infoVazia: false,
    desenvolvimentoCompleto: false, desenvolvimentoVazia: true,
    modelistaCompleto: false, modelistaVazia: true,
    preco: { efetivo: 289.9, markup: 2.91 }, maoObraAviso: null,
    anexos: { fotoModelo: false, fotoReferencia: false, desenho: false, croqui: false }, lancamento: { lancado: false, data: null },
  };
  it("CONDICOES_SECAO_SHEET.preco = preços, fechamentos e as 3 chaves de MO; a chave mao_obra não existe mais", () => {
    expect(CONDICOES_SECAO_SHEET.preco).toEqual([
      "preco_venda_preenchido", "preco_atacado_preenchido", "preco_anterior_preenchido",
      "custo_fechado", "preco_varejo_fechado", "preco_atacado_fechado",
      "servico_aprovado", "servico_mo_decidido", "servico_mo_preenchido",
    ]);
    expect(Object.keys(CONDICOES_SECAO_SHEET)).not.toContain("mao_obra");
  });
  it("preço preenchido + UMA condição de MO pendente ⇒ selo de Preço âmbar com a condição", () => {
    const s = selosSecoesSheet({
      ...base, requeridas: new Set(["preco_venda_preenchido", "servico_mo_decidido"]),
      satisfeitas: { preco_venda_preenchido: true, servico_mo_decidido: false },
    });
    expect(s.preco?.tone).toBe("warn");
    expect(s.preco?.condicaoUnica?.key).toBe("servico_mo_decidido");
  });
  it("preço vazio + requisito de MO NÃO satisfeito ⇒ mantém o âmbar; satisfeito ⇒ sem selo", () => {
    const vazio = { ...base, preco: { efetivo: 0, markup: 0 } };
    expect(selosSecoesSheet({ ...vazio, requeridas: new Set(["servico_aprovado"]), satisfeitas: { servico_aprovado: false } }).preco?.tone).toBe("warn");
    expect(selosSecoesSheet({ ...vazio, requeridas: new Set(["servico_aprovado"]), satisfeitas: { servico_aprovado: true } }).preco).toBeUndefined();
  });
  it("não existe mais selo 'mao_obra'", () => {
    expect(Object.keys(selosSecoesSheet(base))).not.toContain("mao_obra");
  });
  it("R15 (item 13) — MO pendente/reprovada com a seção FECHADA: âmbar no Preço mesmo SEM requisito (interno e comprado)", () => {
    expect(selosSecoesSheet({ ...base, maoObraAviso: "pendente" }).preco).toEqual({ tone: "warn", texto: "MO pendente" });
    expect(selosSecoesSheet({ ...base, maoObraAviso: "reprovada" }).preco).toEqual({ tone: "warn", texto: "MO reprovada" });
    // sem preço (seção 'vazia' de preço) o aviso de MO continua
    expect(selosSecoesSheet({ ...base, preco: { efetivo: 0, markup: 0 }, maoObraAviso: "pendente" }).preco?.texto).toBe("MO pendente");
    // requisito do kanban não satisfeito VENCE o aviso
    const s = selosSecoesSheet({
      ...base, maoObraAviso: "pendente", requeridas: new Set(["servico_aprovado"]), satisfeitas: { servico_aprovado: false },
    });
    expect(s.preco?.condicaoUnica?.key).toBe("servico_aprovado");
  });
  // RODADA DE CORREÇÃO 1 (I1) — um requisito do kanban CUMPRIDO não pode mais esconder o aviso de MO.
  it("(a) preco_venda_preenchido cumprido + MO pendente ⇒ aviso pendente", () => {
    const s = selosSecoesSheet({
      ...base, maoObraAviso: "pendente",
      requeridas: new Set(["preco_venda_preenchido"]), satisfeitas: { preco_venda_preenchido: true },
    });
    expect(s.preco).toEqual({ tone: "warn", texto: "MO pendente" });
  });
  it("(b) servico_mo_decidido cumprido + MO reprovada ⇒ aviso reprovada", () => {
    const s = selosSecoesSheet({
      ...base, maoObraAviso: "reprovada",
      requeridas: new Set(["servico_mo_decidido"]), satisfeitas: { servico_mo_decidido: true },
    });
    expect(s.preco).toEqual({ tone: "warn", texto: "MO reprovada" });
  });
  it("(c) requisito NÃO cumprido + MO pendente ⇒ o requisito (warn)", () => {
    const s = selosSecoesSheet({
      ...base, maoObraAviso: "pendente",
      requeridas: new Set(["preco_venda_preenchido"]), satisfeitas: { preco_venda_preenchido: false },
    });
    expect(s.preco?.tone).toBe("warn");
    expect(s.preco?.condicaoUnica?.key).toBe("preco_venda_preenchido");
  });
  it("(d) sem aviso de MO ⇒ o selo normal", () => {
    // sem requisito configurado nesta seção (`r("preco")` null): o selo normal é o informativo de preço.
    const s = selosSecoesSheet({ ...base, maoObraAviso: null });
    expect(s.preco?.texto).toMatch(/^Preço de venda/);
    expect(s.preco?.tone).not.toBe("warn");
  });
});
