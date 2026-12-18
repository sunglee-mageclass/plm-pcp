/**
 * corvo T2 — `src/lib/corvo/permissao.ts`: quem pode cada item (`usuarioPodeItem`) e se o item está editável AGORA
 * (`itemEditavelAgora`). A tabela condição → página(s) é a da seção (c) do `t0-baseline.md` (que VENCE o plano nas
 * permissões: D1–D5, D7 + a Coleção sem OTB), copiada à mão abaixo — NÃO derivada de `PAGINA_DA_CONDICAO`.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CONDICAO_KEYS } from "@/lib/kanban-condicoes";
import { ALL_PAGE_KEYS } from "@/lib/permissions-catalog";
import {
  PAGINA_DA_CONDICAO,
  PAGINAS_SEM_BYPASS_ADMIN,
  itemEditavelAgora,
  regraDoItem,
  usuarioPodeItem,
  type TravasSheet,
} from "@/lib/corvo/permissao";

const PLAN = "criacao_planejamento";
const DEV = "criacao_desenvolvimento";
// as 5 de `CHAVES_VER_CUSTOS` (espelho de `_pode_ver_custos()`), copiadas à mão
const VER_CUSTOS = ["criacao_planejamento:custos", "criacao_desenvolvimento:custos", "producao_terceirizados:precos", "dashboard_custos", "dashboard_comercial"];

type Regra = { qualquer?: string[]; todas?: string[]; verQualquer?: string[] };
const Q = (...p: string[]): Regra => ({ qualquer: p });

/** Seção (c) do t0-baseline.md, coluna `pagina` (37 condições) + as 3 pseudo-chaves (§ "Pseudo-chaves"). */
const ESPERADO_T0: Record<string, Regra> = {
  categoria_definida: Q(PLAN, DEV),
  subcategoria1_definida: Q(PLAN, DEV),
  subcategoria2_definida: Q(PLAN, DEV),
  estilista_definido: Q(PLAN, DEV),
  linha_definida: Q(PLAN, DEV),
  colecao_preenchida: Q(PLAN, DEV), // com OTB (select); sem OTB = só Plan (variante, testada abaixo)
  tecido_planejado: Q(DEV), // D1
  ordem_criacao_enviada: Q(PLAN),
  preco_venda_preenchido: { todas: ["criacao_planejamento:preco_venda", PLAN] }, // D4
  data_lancamento_preenchida: Q(PLAN),
  lancado: Q(PLAN),
  servico_aprovado: Q("producao_servico_aprovacao"),
  servico_mo_decidido: Q("producao_servico_aprovacao"),
  servico_mo_preenchido: { todas: [PLAN], verQualquer: VER_CUSTOS }, // D5
  peca_teste_aprovada: Q("criacao_planejamento:peca_teste"),
  modelista_definido: Q(DEV),
  piloteiro_definido: Q(DEV),
  data_desenho_tecnico: Q(DEV),
  data_aprovacao: Q(DEV),
  grade_preenchida: Q(DEV), // interno/importado; revenda = Plan OU Dev (D7, variante abaixo)
  grade_todas_variantes: Q(DEV),
  tecido_com_variante: Q(DEV),
  aviamento_definido: Q(DEV),
  anexo_croqui: Q(PLAN, DEV),
  desenho_tecnico_anexado: Q(PLAN, DEV),
  anexo_modelo: Q(PLAN, DEV),
  ficha_medida_anexada: Q(DEV), // D2
  cad_preenchido: Q(DEV),
  enviado_cad: Q(DEV), // D3
  enviado_para_pcp: Q("producao_explosao"),
  separar_enviar_preenchido: Q("producao_explosao"),
  servico_finalizado: Q("producao_terceirizados"),
  grade_cortada_lancada: Q("producao_terceirizados"),
  cq_confirmado: Q("producao_cq"),
  cq_pos_confirmado: Q("producao_cq"),
  cq_liberado: Q("producao_cq"),
  direcionamento_feito: Q("producao_direcionamento"),
  __sheet_plan: Q(PLAN),
  __sheet_dev: Q(DEV),
  __sheet_compartilhado: Q(PLAN, DEV),
};

describe("PAGINA_DA_CONDICAO — a tabela da T0", () => {
  it("toda condição do catálogo e as 3 pseudo-chaves têm regra, e nada além disso", () => {
    for (const k of CONDICAO_KEYS) expect(PAGINA_DA_CONDICAO[k], k).toBeDefined();
    for (const k of ["__sheet_plan", "__sheet_dev", "__sheet_compartilhado"]) expect(PAGINA_DA_CONDICAO[k], k).toBeDefined();
    expect(Object.keys(PAGINA_DA_CONDICAO).sort()).toEqual([...CONDICAO_KEYS, "__sheet_plan", "__sheet_dev", "__sheet_compartilhado"].sort());
  });

  it("a tabela esperada (copiada da T0) cobre as 37 condições + 3 pseudo-chaves", () => {
    expect(Object.keys(ESPERADO_T0).sort()).toEqual([...CONDICAO_KEYS, "__sheet_plan", "__sheet_dev", "__sheet_compartilhado"].sort());
  });

  it.each(Object.keys(ESPERADO_T0))("%s = a linha da T0", (k) => {
    expect(PAGINA_DA_CONDICAO[k]).toEqual(ESPERADO_T0[k]);
  });

  it("toda regra tem ao menos uma perna não vazia, e toda página citada existe em ALL_PAGE_KEYS (ou é seção `pagina:secao` do catálogo)", () => {
    for (const [k, r] of Object.entries(PAGINA_DA_CONDICAO)) {
      const pernas = [r.qualquer, r.todas, r.verQualquer].filter((p) => p && p.length > 0);
      expect(pernas.length, `${k}: regra vazia vira "qualquer um pode"`).toBeGreaterThan(0);
      for (const p of [...(r.qualquer ?? []), ...(r.todas ?? []), ...(r.verQualquer ?? [])]) {
        expect(ALL_PAGE_KEYS, `${k} → ${p}`).toContain(p);
      }
    }
  });

  it("variantes: grade de REVENDA = Plan OU Dev (D7); interno/importado = Dev; Coleção sem OTB = só Plan", () => {
    for (const k of ["grade_preenchida", "grade_todas_variantes"]) {
      expect(regraDoItem(k, { origem: "revenda" })).toEqual(Q(PLAN, DEV));
      expect(regraDoItem(k, { origem: "importado" })).toEqual(Q(DEV));
      expect(regraDoItem(k, { origem: "interno" })).toEqual(Q(DEV));
      expect(regraDoItem(k, { origem: null })).toEqual(Q(DEV));
      expect(regraDoItem(k)).toEqual(Q(DEV));
    }
    expect(regraDoItem("colecao_preenchida", { otb: false })).toEqual(Q(PLAN));
    expect(regraDoItem("colecao_preenchida", { otb: true })).toEqual(Q(PLAN, DEV));
    expect(regraDoItem("colecao_preenchida")).toEqual(Q(PLAN, DEV));
    // a variante só vale para a própria chave
    expect(regraDoItem("categoria_definida", { origem: "revenda", otb: false })).toEqual(Q(PLAN, DEV));
    expect(regraDoItem("chave_que_nao_existe")).toBeUndefined();
  });
});

describe("PAGINAS_SEM_BYPASS_ADMIN — cópia literal de useAuth.tsx", () => {
  it("as 6 chaves aparecem no texto de `ehPaginaSemBypassAdmin` e não há outra", () => {
    const fonte = readFileSync("src/hooks/useAuth.tsx", "utf8");
    const m = fonte.match(/const ehPaginaSemBypassAdmin = [\s\S]*?;\n/);
    expect(m, "ehPaginaSemBypassAdmin não achada em useAuth.tsx").not.toBeNull();
    const literais = new Set([...m![0].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
    // `integracao:` é o prefixo (`startsWith`) das chaves de seção da Integração
    expect(m![0]).toContain('startsWith("integracao:")');
    literais.delete("integracao:");
    expect([...literais].sort()).toEqual([...PAGINAS_SEM_BYPASS_ADMIN].sort());
    expect(PAGINAS_SEM_BYPASS_ADMIN).toHaveLength(6);
  });
});

describe("usuarioPodeItem", () => {
  const editaSo = (...pags: string[]) => (p: string) => pags.includes(p);
  const veSo = (...pags: string[]) => (p: string) => pags.includes(p);
  const ninguem = () => false;

  it("qualquer página da lista basta", () => {
    expect(usuarioPodeItem("categoria_definida", editaSo(PLAN), ninguem)).toBe(true);
    expect(usuarioPodeItem("categoria_definida", editaSo(DEV), ninguem)).toBe(true);
    expect(usuarioPodeItem("categoria_definida", editaSo("producao_cq"), ninguem)).toBe(false);
    expect(usuarioPodeItem("tecido_planejado", editaSo(PLAN), ninguem)).toBe(false); // D1: só Dev
    expect(usuarioPodeItem("tecido_planejado", editaSo(DEV), ninguem)).toBe(true);
    expect(usuarioPodeItem("enviado_cad", editaSo(PLAN), ninguem)).toBe(false); // D3: só Dev
    expect(usuarioPodeItem("ficha_medida_anexada", editaSo(PLAN), ninguem)).toBe(false); // D2: só Dev
    expect(usuarioPodeItem("cq_liberado", editaSo("producao_cq"), ninguem)).toBe(true);
  });

  it("chave desconhecida = true (não trava)", () => {
    expect(usuarioPodeItem("chave_que_nao_existe", ninguem, ninguem)).toBe(true);
    expect(usuarioPodeItem("constructor", ninguem, ninguem)).toBe(true);
    expect(usuarioPodeItem("toString", ninguem, ninguem)).toBe(true);
  });

  it("D4: o preço de venda exige AS DUAS (a chave de preço E o Planejamento)", () => {
    const k = "preco_venda_preenchido";
    expect(usuarioPodeItem(k, editaSo("criacao_planejamento:preco_venda"), ninguem)).toBe(false);
    expect(usuarioPodeItem(k, editaSo(PLAN), ninguem)).toBe(false);
    expect(usuarioPodeItem(k, editaSo("criacao_planejamento:preco_venda", PLAN), ninguem)).toBe(true);
  });

  it("D5: o valor da M.O. exige editar o Planejamento E VER algum dos custos", () => {
    const k = "servico_mo_preenchido";
    expect(usuarioPodeItem(k, editaSo(PLAN), ninguem)).toBe(false);
    expect(usuarioPodeItem(k, ninguem, veSo("dashboard_custos"))).toBe(false);
    for (const v of VER_CUSTOS) expect(usuarioPodeItem(k, editaSo(PLAN), veSo(v)), v).toBe(true);
    // ver o Planejamento não é editar
    expect(usuarioPodeItem(k, editaSo(DEV), veSo("dashboard_custos"))).toBe(false);
  });

  it("variantes: grade revenda aceita Plan; Coleção sem OTB não aceita Dev", () => {
    expect(usuarioPodeItem("grade_preenchida", editaSo(PLAN), ninguem)).toBe(false);
    expect(usuarioPodeItem("grade_preenchida", editaSo(PLAN), ninguem, { origem: "revenda" })).toBe(true);
    expect(usuarioPodeItem("grade_preenchida", editaSo(PLAN), ninguem, { origem: "importado" })).toBe(false);
    expect(usuarioPodeItem("colecao_preenchida", editaSo(DEV), ninguem)).toBe(true);
    expect(usuarioPodeItem("colecao_preenchida", editaSo(DEV), ninguem, { otb: false })).toBe(false);
    expect(usuarioPodeItem("colecao_preenchida", editaSo(PLAN), ninguem, { otb: false })).toBe(true);
  });
});

describe("itemEditavelAgora", () => {
  const LIVRE: TravasSheet = {
    sheetSomenteLeitura: false, planBloqueado: false, devBloqueado: false, compartilhadoBloqueado: false,
    enviadoCad: false, reprovado: false, custoFechado: false, travaIntegracao: new Set<string>(),
  };
  const com = (o: Partial<TravasSheet>): TravasSheet => ({ ...LIVRE, ...o });

  it("sem nenhuma trava: editável, sem motivo", () => {
    for (const k of Object.keys(PAGINA_DA_CONDICAO)) expect(itemEditavelAgora(k, LIVRE), k).toEqual({ editavel: true, motivo: null });
  });

  it("enviadoCad trava a chave de Dev/BOM com o motivo 'enviado à Explosão' (devBloqueado já embute o envio)", () => {
    const t = com({ enviadoCad: true, devBloqueado: true });
    for (const k of ["modelista_definido", "piloteiro_definido", "data_desenho_tecnico", "data_aprovacao", "tecido_planejado", "tecido_com_variante", "aviamento_definido", "grade_preenchida", "cad_preenchido", "ficha_medida_anexada", "__sheet_dev"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: false, motivo: "travado porque o card já foi enviado à Explosão" });
    }
  });

  it("enviadoCad com `devBloqueado=false` (o usuário apertou 'Editar') NÃO trava: dizer 'travado' seria falso", () => {
    const t = com({ enviadoCad: true, devBloqueado: false });
    expect(itemEditavelAgora("modelista_definido", t)).toEqual({ editavel: true, motivo: null });
    expect(itemEditavelAgora("tecido_planejado", t)).toEqual({ editavel: true, motivo: null });
  });

  it("enviadoCad não toca o que é do Planejamento nem o compartilhado", () => {
    const t = com({ enviadoCad: true, devBloqueado: true });
    for (const k of ["data_lancamento_preenchida", "preco_venda_preenchido", "ordem_criacao_enviada", "categoria_definida", "anexo_croqui", "__sheet_plan", "__sheet_compartilhado"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: true, motivo: null });
    }
    // grade da revenda é compartilhada: o Planejamento segue editando
    expect(itemEditavelAgora("grade_preenchida", t, { origem: "revenda" })).toEqual({ editavel: true, motivo: null });
  });

  it("reprovado trava tudo do Sheet (campo, seção, botão, pseudo-chave), mas não a 'outra tela'", () => {
    const t = com({ reprovado: true });
    for (const k of ["categoria_definida", "tecido_planejado", "lancado", "enviado_cad", "peca_teste_aprovada", "servico_aprovado", "__sheet_plan", "ref"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: false, motivo: "travado porque o card está Reprovado" });
    }
    for (const k of ["enviado_para_pcp", "servico_finalizado", "cq_liberado", "direcionamento_feito"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: true, motivo: null });
    }
  });

  it("custoFechado trava a M.O. e o preço de venda (as 2 do plano)", () => {
    const t = com({ custoFechado: true });
    for (const k of ["servico_mo_preenchido", "preco_venda_preenchido"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: false, motivo: "travado porque o custo está fechado" });
    }
    for (const k of ["categoria_definida", "data_lancamento_preenchida"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: true, motivo: null });
    }
    // (o T0 também lista custoFechado/varejoFechado/Integração para BOM, aprovar M.O. e preço — decisão do coordenador; o plano só cita estes 2)
  });

  it("Integração trava a REF ('travado pela Integração'); outra coluna do Set não trava a REF", () => {
    expect(itemEditavelAgora("ref", com({ travaIntegracao: new Set(["ref"]) }))).toEqual({ editavel: false, motivo: "travado pela Integração" });
    expect(itemEditavelAgora("ref", com({ travaIntegracao: new Set(["nome"]) }))).toEqual({ editavel: true, motivo: null });
    expect(itemEditavelAgora("ref", LIVRE)).toEqual({ editavel: true, motivo: null });
  });

  it("permissão (plan/dev/compartilhado/somente leitura) devolve editavel=false SEM motivo, conforme a coluna `pagina`", () => {
    const sem = { editavel: false, motivo: null };
    // plan-only → planBloqueado
    for (const k of ["data_lancamento_preenchida", "lancado", "ordem_criacao_enviada", "preco_venda_preenchido", "servico_mo_preenchido", "__sheet_plan"]) {
      expect(itemEditavelAgora(k, com({ planBloqueado: true })), k).toEqual(sem);
      expect(itemEditavelAgora(k, com({ devBloqueado: true, compartilhadoBloqueado: true })), `${k} não olha dev/compartilhado`).toEqual({ editavel: true, motivo: null });
    }
    // dev-only → devBloqueado
    for (const k of ["modelista_definido", "tecido_planejado", "cad_preenchido", "enviado_cad", "ficha_medida_anexada", "ref", "__sheet_dev"]) {
      expect(itemEditavelAgora(k, com({ devBloqueado: true })), k).toEqual(sem);
      expect(itemEditavelAgora(k, com({ planBloqueado: true, compartilhadoBloqueado: true })), `${k} não olha plan/compartilhado`).toEqual({ editavel: true, motivo: null });
    }
    // as duas → compartilhadoBloqueado
    for (const k of ["categoria_definida", "estilista_definido", "anexo_croqui", "anexo_modelo", "__sheet_compartilhado"]) {
      expect(itemEditavelAgora(k, com({ compartilhadoBloqueado: true })), k).toEqual(sem);
      expect(itemEditavelAgora(k, com({ planBloqueado: true, devBloqueado: true })), `${k} não olha plan/dev`).toEqual({ editavel: true, motivo: null });
    }
    // sheetSomenteLeitura trava tudo que depende de Plan/Dev
    for (const k of ["categoria_definida", "modelista_definido", "data_lancamento_preenchida"]) {
      expect(itemEditavelAgora(k, com({ sheetSomenteLeitura: true })), k).toEqual(sem);
    }
  });

  it("variantes: a grade da revenda (Plan OU Dev) olha compartilhadoBloqueado; a Coleção sem OTB olha planBloqueado", () => {
    expect(itemEditavelAgora("grade_preenchida", com({ devBloqueado: true }))).toEqual({ editavel: false, motivo: null });
    expect(itemEditavelAgora("grade_preenchida", com({ devBloqueado: true }), { origem: "revenda" })).toEqual({ editavel: true, motivo: null });
    expect(itemEditavelAgora("grade_preenchida", com({ compartilhadoBloqueado: true }), { origem: "revenda" })).toEqual({ editavel: false, motivo: null });
    expect(itemEditavelAgora("colecao_preenchida", com({ planBloqueado: true }))).toEqual({ editavel: true, motivo: null });
    expect(itemEditavelAgora("colecao_preenchida", com({ planBloqueado: true }), { otb: false })).toEqual({ editavel: false, motivo: null });
    expect(itemEditavelAgora("colecao_preenchida", com({ compartilhadoBloqueado: true }), { otb: true })).toEqual({ editavel: false, motivo: null });
  });

  it("permissão que NÃO é Plan/Dev (Peça Teste, Serviços, aprovação de M.O.) ignora as travas de permissão do Sheet", () => {
    const t = com({ sheetSomenteLeitura: true, planBloqueado: true, devBloqueado: true, compartilhadoBloqueado: true });
    for (const k of ["peca_teste_aprovada", "servico_aprovado", "servico_mo_decidido"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: true, motivo: null });
    }
  });

  it("outra tela e chave desconhecida/texto: editável, sem motivo — qualquer trava", () => {
    const tudo = com({ sheetSomenteLeitura: true, planBloqueado: true, devBloqueado: true, compartilhadoBloqueado: true, enviadoCad: true, reprovado: true, custoFechado: true, travaIntegracao: new Set(["ref"]) });
    for (const k of ["enviado_para_pcp", "separar_enviar_preenchido", "servico_finalizado", "grade_cortada_lancada", "cq_confirmado", "cq_pos_confirmado", "cq_liberado", "direcionamento_feito", "chave_que_nao_existe", "constructor"]) {
      expect(itemEditavelAgora(k, tudo), k).toEqual({ editavel: true, motivo: null });
    }
  });

  it("precedência dos motivos: Reprovado > enviado à Explosão > custo fechado > Integração > permissão", () => {
    expect(itemEditavelAgora("tecido_planejado", com({ reprovado: true, enviadoCad: true, devBloqueado: true })).motivo).toBe("travado porque o card está Reprovado");
    expect(itemEditavelAgora("ref", com({ enviadoCad: true, devBloqueado: true, travaIntegracao: new Set(["ref"]) })).motivo).toBe("travado porque o card já foi enviado à Explosão");
    expect(itemEditavelAgora("preco_venda_preenchido", com({ custoFechado: true, planBloqueado: true })).motivo).toBe("travado porque o custo está fechado");
    expect(itemEditavelAgora("ref", com({ devBloqueado: true, travaIntegracao: new Set(["ref"]) })).motivo).toBe("travado pela Integração");
  });
});
