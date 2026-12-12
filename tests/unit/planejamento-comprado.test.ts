import { describe, it, expect } from "vitest";
import {
  opcoesOrigem, motivoTrocaOrigem, espelhosDoCard, SEM_ESPELHOS, MOTIVO_EDICAO_PENDENTE, secoesFicha, SECOES_FICHA_INTERNO,
  requeridasPorOrigem, seloGradeComprado, desenvolvimentoCompleto, normalizarGradeComprado, gradeCompradoMudouNoServidor,
  gradesParaBomComprado, linhasGradeComprado,
} from "@/components/planejamento/planejamento-detail/comprado";

// F3.4 — produto COMPRADO (revenda/importado) no Sheet unificado do Planejamento. Decisões F3 #3 (Origem "Importado"),
// #4 (a grade cor × tamanho é a fonte única), #8 (seções pelo "Fluxo de Revenda"), D1 do plano F3.4 (troca de Origem) e as
// ressalvas R3 (nunca dois espelhos — invariante #13) e R7 (edição pendente) do G-plano F3.4.
describe("opcoesOrigem / motivoTrocaOrigem (D1 + R3/R7 do G-plano F3.4)", () => {
  const nenhum = { existe: false, temPedido: false };
  const base = { isEdit: true, salva: "interno", atual: "interno", piOn: true, temTecidos: false, espelhos: SEM_ESPELHOS, edicaoPendente: false };
  it("interno sem tecido: as 3 origens liberadas", () => {
    expect(opcoesOrigem(base).map((o) => [o.value, o.disabled])).toEqual([["interno", false], ["revenda", false], ["importado", false]]);
  });
  it("interno COM tecido no BOM: Revenda e Importado travados, com o motivo", () => {
    const out = opcoesOrigem({ ...base, temTecidos: true });
    expect(out.find((o) => o.value === "revenda")?.disabled).toBe(true);
    expect(out.find((o) => o.value === "importado")?.motivo).toMatch(/^Tire os tecidos/);
    expect(out.find((o) => o.value === "interno")?.disabled).toBe(false);
  });
  it("módulo Produto Importado desligado: 'Importado' não aparece; 'Revenda' segue como hoje (sem regressão)", () => {
    expect(opcoesOrigem({ ...base, piOn: false, espelhos: { acabado: nenhum, importado: null } }).map((o) => [o.value, o.disabled]))
      .toEqual([["interno", false], ["revenda", false]]);
  });
  it("R3 — card JÁ importado com o módulo desligado: a opção aparece (é a atual) e a SAÍDA trava (produto ilegível = indeterminado)", () => {
    const out = opcoesOrigem({ ...base, piOn: false, salva: "importado", atual: "importado", espelhos: { acabado: nenhum, importado: null } });
    expect(out.map((o) => o.value)).toEqual(["interno", "revenda", "importado"]);
    expect(out.find((o) => o.value === "importado")?.disabled).toBe(false);
    expect(out.find((o) => o.value === "revenda")?.motivo).toMatch(/desligado/);
    expect(out.find((o) => o.value === "interno")?.disabled).toBe(true);
  });
  it("R3 — Revenda → Importado com o módulo desligado: travada", () => {
    expect(motivoTrocaOrigem({ de: "revenda", para: "importado", piOn: false, temTecidos: false, espelhos: { acabado: nenhum, importado: null } }))
      .toMatch(/desligado/);
  });
  it("revenda com pedido (OC): a origem não muda mais (D1 (i))", () => {
    const out = opcoesOrigem({ ...base, salva: "revenda", atual: "revenda", espelhos: { acabado: { existe: true, temPedido: true }, importado: nenhum } });
    expect(out.find((o) => o.value === "interno")?.motivo).toMatch(/pedido \(OC\)/);
    expect(out.find((o) => o.value === "revenda")?.disabled).toBe(false);
  });
  it("R3 — revenda com produto e sem pedido: volta p/ interno, mas não vira importado (dois espelhos)", () => {
    const out = opcoesOrigem({ ...base, salva: "revenda", atual: "revenda", espelhos: { acabado: { existe: true, temPedido: false }, importado: nenhum } });
    expect(out.find((o) => o.value === "interno")?.disabled).toBe(false);
    expect(out.find((o) => o.value === "importado")?.motivo).toMatch(/Produto Acabado/);
  });
  it("R3 — interno que JÁ foi comprado (o produto segue vinculado na tela dele) não vira da OUTRA família; da mesma, pode", () => {
    const soPa = { acabado: { existe: true, temPedido: false }, importado: nenhum };
    expect(motivoTrocaOrigem({ de: "interno", para: "importado", piOn: true, temTecidos: false, espelhos: soPa })).toMatch(/Produto Acabado/);
    expect(motivoTrocaOrigem({ de: "interno", para: "revenda", piOn: true, temTecidos: false, espelhos: soPa })).toBeNull();
    const soPi = { acabado: nenhum, importado: { existe: true, temPedido: false } };
    expect(motivoTrocaOrigem({ de: "interno", para: "revenda", piOn: true, temTecidos: false, espelhos: soPi })).toMatch(/Produto Importado/);
    expect(motivoTrocaOrigem({ de: "interno", para: "importado", piOn: true, temTecidos: false, espelhos: soPi })).toBeNull();
  });
  it("R3 — com o módulo desligado, a Revenda de um card interno segue livre (lojas sem Produto Importado não regridem)", () => {
    expect(motivoTrocaOrigem({ de: "interno", para: "revenda", piOn: false, temTecidos: false, espelhos: { acabado: nenhum, importado: null } })).toBeNull();
  });
  it("espelhos ainda carregando (ou com erro): nenhuma troca no escuro", () => {
    expect(motivoTrocaOrigem({ de: "revenda", para: "interno", piOn: true, temTecidos: false, espelhos: null })).toMatch(/Conferindo/);
    expect(motivoTrocaOrigem({ de: "interno", para: "revenda", piOn: true, temTecidos: false, espelhos: null })).toMatch(/Conferindo/);
  });
  it("R7 — edição pendente (ficha tocada ou grade editada): a Origem não muda, em NENHUM sentido, até salvar ou descartar", () => {
    const out = opcoesOrigem({ ...base, salva: "interno", atual: "importado", edicaoPendente: true });
    expect(out.find((o) => o.value === "interno")?.motivo).toBe(MOTIVO_EDICAO_PENDENTE);
    expect(out.find((o) => o.value === "revenda")?.disabled).toBe(true);
    expect(out.find((o) => o.value === "importado")?.disabled).toBe(false); // o valor atual nunca trava
  });
  it("card novo (Dialog): sem regra de troca", () => {
    expect(opcoesOrigem({ ...base, isEdit: false, temTecidos: true, espelhos: null, edicaoPendente: true }).every((o) => !o.disabled)).toBe(true);
  });

  // Fix round 1 (I3) — `produtos_acabados` TAMBÉM tem `modgate_sel` RESTRICTIVE (premissa da R3 estava errada); com o
  // módulo Produto Acabado desligado, `acabado` fica INDETERMINADO (null), igual ao `importado`.
  describe("I3 — acabado indeterminado (módulo Produto Acabado desligado)", () => {
    const acabadoIndet = { acabado: null, importado: nenhum } as const;
    it("nunca permite criar o Importado com o acabado indeterminado (falha fechada, mesmo sentido de 'espelhos null')", () => {
      expect(motivoTrocaOrigem({ de: "interno", para: "importado", piOn: true, temTecidos: false, espelhos: acabadoIndet }))
        .toMatch(/Produto Acabado.*desligado/);
      expect(motivoTrocaOrigem({ de: "revenda", para: "importado", piOn: true, temTecidos: false, espelhos: acabadoIndet }))
        .toMatch(/Produto Acabado.*desligado/);
    });
    it("trava a SAÍDA de um card revenda com o acabado indeterminado (Revenda → Interno e Revenda → Importado)", () => {
      expect(motivoTrocaOrigem({ de: "revenda", para: "interno", piOn: true, temTecidos: false, espelhos: acabadoIndet }))
        .toMatch(/Produto Acabado.*desligado/);
    });
    it("NÃO trava Interno → Revenda com o acabado indeterminado (card que nunca foi revenda não tem produto acabado por construção)", () => {
      expect(motivoTrocaOrigem({ de: "interno", para: "revenda", piOn: true, temTecidos: false, espelhos: acabadoIndet })).toBeNull();
    });
    it("Importado → Revenda com o acabado indeterminado: trava (não dá pra confirmar que não há Produto Acabado vinculado)", () => {
      const espelhos = { acabado: null, importado: { existe: true, temPedido: false } };
      expect(motivoTrocaOrigem({ de: "importado", para: "revenda", piOn: true, temTecidos: false, espelhos }))
        .toMatch(/Produto Importado/); // trava primeiro pela checagem de `importado.existe` (dois espelhos), mesma ordem de antes
    });
    it("opcoesOrigem propaga o motivo do acabado indeterminado para a opção 'Importado'", () => {
      const out = opcoesOrigem({ ...base, salva: "interno", atual: "interno", espelhos: acabadoIndet });
      expect(out.find((o) => o.value === "importado")?.motivo).toMatch(/Produto Acabado.*desligado/);
      expect(out.find((o) => o.value === "importado")?.disabled).toBe(true);
    });
  });
});

describe("espelhosDoCard (R3 — invariante #13)", () => {
  it("lê cada família; pedido = alguma OC; importados null = INDETERMINADO (módulo desligado — a RLS esconde as linhas)", () => {
    expect(espelhosDoCard({ acabados: [{ ocs: [{ id: "o" }] }], importados: [] }))
      .toEqual({ acabado: { existe: true, temPedido: true }, importado: { existe: false, temPedido: false } });
    expect(espelhosDoCard({ acabados: [], importados: null }))
      .toEqual({ acabado: { existe: false, temPedido: false }, importado: null });
    expect(espelhosDoCard({ acabados: [{ ocs: null }], importados: [{ ocs: [] }] }))
      .toEqual({ acabado: { existe: true, temPedido: false }, importado: { existe: true, temPedido: false } });
  });
  // Fix round 1 (I3) — `acabados: null` ganhou o MESMO tratamento de `importados: null`: `produtos_acabados` também
  // tem policy RESTRICTIVE por módulo (`modgate_sel`), então sem `paOn` o SELECT some sem erro — indeterminado.
  it("acabados null = INDETERMINADO (módulo Produto Acabado desligado); os dois null ao mesmo tempo", () => {
    expect(espelhosDoCard({ acabados: null, importados: [] }))
      .toEqual({ acabado: null, importado: { existe: false, temPedido: false } });
    expect(espelhosDoCard({ acabados: null, importados: null }))
      .toEqual({ acabado: null, importado: null });
  });
});

describe("secoesFicha (decisões F3 #4/#8)", () => {
  it("interno: tudo, com a grade por variante do Tecido 1 e sem a cor × tamanho", () => {
    expect(secoesFicha(false, () => false)).toEqual(SECOES_FICHA_INTERNO);
    expect(SECOES_FICHA_INTERNO.gradeTecido).toBe(true);
    expect(SECOES_FICHA_INTERNO.gradeComprado).toBe(false);
  });
  it("comprado: pelo Fluxo de Revenda (s2/s3/s3e/s-cad/s4); NUNCA a grade do Tecido 1", () => {
    const cv = (k: string) => ["s3", "s3e", "s4"].includes(k);
    expect(secoesFicha(true, cv)).toEqual({ tecidos: false, aviamentos: true, insumos: true, gradeTecido: false, cad: false, gradeComprado: true, equipe: false });
  });
  it("F3.4 acréscimo — equipe: comprado com s1 escondido ⇒ false", () => {
    expect(secoesFicha(true, () => false).equipe).toBe(false);
  });
  it("F3.4 acréscimo — equipe: comprado com s1 visível ⇒ true", () => {
    expect(secoesFicha(true, (k) => k === "s1").equipe).toBe(true);
  });
});

describe("requeridasPorOrigem", () => {
  it("comprado ignora as condições impossíveis p/ comprado (REVENDA_COND_NA); interno fica igual", () => {
    expect([...requeridasPorOrigem(true, new Set(["grade_preenchida", "tecido_com_variante", "cad_preenchido"]))]).toEqual(["grade_preenchida"]);
    expect([...requeridasPorOrigem(false, new Set(["tecido_com_variante"]))]).toEqual(["tecido_com_variante"]);
  });
});

// Decisão do dono (25/set): grade sem nenhuma quantidade (`totalGeral===0`) é "vazia" — sem selo, exceto o aviso
// âmbar de um requisito do kanban NÃO satisfeito (`seloDeSecao`, mesma regra da Grade do BOM interno).
describe("seloGradeComprado", () => {
  it("requisito grade_preenchida vence; sem requisito ⇒ informativo", () => {
    // MUDOU (25/set): era { tone: "ok", texto: "ok" } — grade vazia (totalGeral===0) com requisito SATISFEITO
    // não acende mais "ok" vácuo.
    expect(seloGradeComprado({ requeridas: new Set(["grade_preenchida"]), satisfeitas: { grade_preenchida: true }, totalGeral: 0, nVariantes: 2 })).toBeUndefined();
    expect(seloGradeComprado({ requeridas: new Set(["grade_preenchida"]), satisfeitas: { grade_preenchida: false }, totalGeral: 0, nVariantes: 2 })?.tone).toBe("warn");
    expect(seloGradeComprado({ requeridas: new Set(), satisfeitas: null, totalGeral: 150, nVariantes: 2 })).toEqual({ tone: "ok", texto: "150 peças" });
    expect(seloGradeComprado({ requeridas: new Set(), satisfeitas: null, totalGeral: 1, nVariantes: 1 })).toEqual({ tone: "ok", texto: "1 peça" });
    // F3.4 acréscimo (fix Lote A) — milhar formatado, mas peça é inteiro: "1.500 peças", nunca "1.500,00 peças".
    expect(seloGradeComprado({ requeridas: new Set(), satisfeitas: null, totalGeral: 1500, nVariantes: 2 })).toEqual({ tone: "ok", texto: "1.500 peças" });
    // MUDOU (25/set): era { tone: "warn", texto: "falta preencher" } — grade vazia, sem requisito do kanban ⇒ sem selo.
    expect(seloGradeComprado({ requeridas: new Set(), satisfeitas: null, totalGeral: 0, nVariantes: 2 })).toBeUndefined();
    // MUDOU (25/set): era { tone: "muted", texto: "sem variantes" } — idem (totalGeral===0 é vazia, independente de nVariantes).
    expect(seloGradeComprado({ requeridas: new Set(), satisfeitas: null, totalGeral: 0, nVariantes: 0 })).toBeUndefined();
  });
  it("condições ainda não carregadas ⇒ só o informativo (nunca 'falta' no escuro)", () => {
    expect(seloGradeComprado({ requeridas: new Set(["grade_preenchida"]), satisfeitas: null, totalGeral: 10, nVariantes: 1 })).toEqual({ tone: "ok", texto: "10 peças" });
  });
});

describe("desenvolvimentoCompleto", () => {
  const lm = (id: string, tipo: string, colaborador_id: string | null, data: string | null = null) => ({ id, tipo, colaborador_id, data, ordem: 0 });
  const cheia = [lm("1", "modelista", "m"), lm("2", "piloteiro", "p", "2026-09-01")];
  it("exige só o que está visível (interno = tudo, o mesmo de antes)", () => {
    const d = { colaboradores: [], data_desenho_tecnico: "" };
    expect(desenvolvimentoCompleto(d, () => true)).toBe(false);
    expect(desenvolvimentoCompleto(d, () => false)).toBe(true);
    expect(desenvolvimentoCompleto({ colaboradores: cheia, data_desenho_tecnico: "2026-09-01" }, () => true)).toBe(true);
  });
  it("equipe: ≥1 piloteiro COM pessoa e TODA linha de piloteiro com data — a modelista saiu do selo do Desenvolvimento (tem seção e selo próprios)", () => {
    const ok = (colaboradores: any[]) => desenvolvimentoCompleto({ colaboradores, data_desenho_tecnico: "2026-09-01" }, () => true);
    expect(ok(cheia)).toBe(true);
    expect(ok([lm("1", "modelista", null), lm("2", "piloteiro", "p", "2026-09-01")])).toBe(true); // modelista sem pessoa NÃO conta mais aqui
    expect(ok([lm("2", "piloteiro", "p", "2026-09-01")])).toBe(true); // sem modelista nenhuma: o Desenvolvimento fecha
    expect(ok([lm("1", "modelista", "m")])).toBe(false); // sem piloteiro
    expect(ok([...cheia, lm("3", "piloteiro", "q", null)])).toBe(false); // 2º piloteiro sem data
    expect(ok([...cheia, lm("3", "modelista", null)])).toBe(true); // 2º modelista (rascunho) não interfere
  });
  it("a Data do Desenho Técnico só conta se visível; a equipe só se o bloco está visível", () => {
    expect(desenvolvimentoCompleto({ colaboradores: [], data_desenho_tecnico: "" }, (k) => k === "data_desenho_tecnico")).toBe(false);
    expect(desenvolvimentoCompleto({ colaboradores: [], data_desenho_tecnico: "" }, (k) => k === "equipe")).toBe(false); // bloco de equipe visível + vazio ⇒ NÃO completo (a chave que governa é "equipe", não a legada "modelista_id")
    expect(desenvolvimentoCompleto({ colaboradores: [], data_desenho_tecnico: "2026-09-01" }, (k) => k === "data_desenho_tecnico")).toBe(true);
    // chave LEGADA por-campo não governa mais o bloco: equipe invisível (só "modelista_id" visível) e desenho oculto ⇒ nada exigido ⇒ completo
    expect(desenvolvimentoCompleto({ colaboradores: [], data_desenho_tecnico: "" }, (k) => k === "modelista_id")).toBe(true);
  });
});

describe("grade cor × tamanho do comprado — o que o salvar_modelo_bom recebe (ele APAGA todas)", () => {
  const servidor = [{ variante_numero: 1, grades: { "38|P": 34, "40|M": 33 }, grade_total: 67 }];
  it("editada ⇒ o rascunho; não editada ⇒ o do SERVIDOR (o rascunho é semeado 1× e pode estar velho)", () => {
    const rascunho = [{ variante_numero: 1, grades: { "38|P": 40, "40|M": 33 }, grade_total: 73 }];
    expect(gradesParaBomComprado({ editada: true, rascunho, servidor })).toEqual(rascunho);
    expect(gradesParaBomComprado({ editada: false, rascunho, servidor })).toEqual(servidor);
  });
  it("normalizar ignora linha/célula zerada e a ordem das chaves", () => {
    expect(normalizarGradeComprado({ 2: { "40|M": 1, "38|P": 0 }, 1: { "38|P": 2 }, 3: { "38|P": 0 } }))
      .toBe(normalizarGradeComprado({ 1: { "38|P": 2 }, 2: { "40|M": 1 } }));
  });
  it("mudou no servidor? baseline semeado × linhas atuais (JSON inválido ⇒ mudou)", () => {
    const baseJson = JSON.stringify({ 1: { "38|P": 34, "40|M": 33 } });
    expect(gradeCompradoMudouNoServidor(baseJson, servidor)).toBe(false);
    expect(gradeCompradoMudouNoServidor(baseJson, [{ variante_numero: 1, grades: { "38|P": 35, "40|M": 33 }, grade_total: 68 }])).toBe(true);
    expect(gradeCompradoMudouNoServidor("não é json", servidor)).toBe(true);
  });
  it("F3.4 acréscimo (fix Lote A) — baseline SINTATICAMENTE válido mas não-objeto ⇒ mudou (conservador)", () => {
    expect(gradeCompradoMudouNoServidor("null", servidor)).toBe(true);
    expect(gradeCompradoMudouNoServidor("42", servidor)).toBe(true);
    expect(gradeCompradoMudouNoServidor('"texto"', servidor)).toBe(true);
    expect(gradeCompradoMudouNoServidor("[1,2,3]", servidor)).toBe(true);
  });
  it("linhas: total = soma das células (mesma conta do antigo buildLinhasGradeRevenda)", () => {
    expect(linhasGradeComprado({ 1: { "38|P": 2, "40|M": 3 } })).toEqual([{ variante_numero: 1, grades: { "38|P": 2, "40|M": 3 }, grade_total: 5 }]);
  });
});
