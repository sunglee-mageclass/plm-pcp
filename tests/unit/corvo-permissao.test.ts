/**
 * corvo T2 — `src/lib/corvo/permissao.ts`: quem pode cada item (`usuarioPodeItem`) e se o item está editável AGORA
 * (`itemEditavelAgora`). A tabela condição → página(s) é a da seção (c) do `t0-baseline.md` (que VENCE o plano nas
 * permissões: D1–D5, D7 + a Coleção sem OTB), copiada à mão abaixo — NÃO derivada de `PAGINA_DA_CONDICAO`.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CONDICAO_KEYS } from "@/lib/kanban-condicoes";

/** Os 4 campos da Integração (999600): têm regra no mapa do corvo mas NÃO são condição do catálogo do kanban. */
const OBRIG4 = ["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"];
import { ALL_PAGE_KEYS } from "@/lib/permissions-catalog";
import {
  PAGINA_DA_CONDICAO,
  PAGINAS_SEM_BYPASS_ADMIN,
  itemEditavelAgora,
  itemSemBypassAdmin,
  MOTIVO_SO_VER_AQUI,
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

/**
 * Seção (c) do t0-baseline.md, coluna `pagina` (37 condições) + as 3 pseudo-chaves (§ "Pseudo-chaves"), com 3 ajustes da revisão da T3 (18/dez):
 * o servidor aceita mais gente do que a T0 listou, mas a pessoa citada precisa ter a TELA onde resolve: `lancado` (+ `producao_lancamentos`, como `lancar_modelo`, E ver
 * o Planejamento: o botão só existe dentro dele) e quem aprova/decide a M.O. tem de abrir o Sheet (porta: ver Planejamento OU Desenvolvimento).
 * `servico_finalizado`/`grade_cortada_lancada` ficam SÓ com `producao_terceirizados` (o servidor também aceita `producao_etapas`, mas essa pessoa não abre PCP › Serviços).
 */
const ESPERADO_T0: Record<string, Regra> = {
  categoria_definida: Q(PLAN, DEV),
  subcategoria1_definida: Q(PLAN, DEV),
  subcategoria2_definida: Q(PLAN, DEV),
  estilista_definido: Q(PLAN, DEV),
  linha_definida: Q(PLAN, DEV),
  colecao_preenchida: Q(PLAN, DEV), // com OTB (select); sem OTB = só Plan (variante, testada abaixo)
  subcolecao_preenchida: Q(PLAN, DEV),
  lancamento_semana_preenchido: Q(PLAN, DEV),
  mes_definido: Q(PLAN, DEV),
  ano_definido: Q(PLAN, DEV),
  ncm_preenchido: Q(PLAN),
  titulo_pagina_preenchido: Q(PLAN),
  keywords_preenchidas: Q(PLAN, DEV),
  descricao_produto_preenchida: Q(PLAN),
  peso_preenchido: Q(PLAN),
  dimensoes_preenchidas: Q(PLAN),
  lacrado_fechado: { todas: ["criacao_planejamento:fechar_lacrado", PLAN] },
  fornecedor_definido: Q(PLAN, DEV),
  ref_preenchida: Q(DEV),
  skus_gerados: Q(PLAN),
  tecido_planejado: Q(DEV), // D1
  ordem_criacao_enviada: Q(PLAN),
  preco_venda_preenchido: { todas: ["criacao_planejamento:preco_venda", PLAN] }, // D4
  preco_atacado_preenchido: { todas: ["criacao_planejamento:preco_atacado", PLAN] },
  preco_anterior_preenchido: { todas: ["criacao_planejamento:preco_venda", PLAN] },
  custo_fechado: { todas: ["criacao_planejamento:fechar_custo", PLAN] },
  preco_varejo_fechado: { todas: ["criacao_planejamento:fechar_preco", PLAN] },
  preco_atacado_fechado: { todas: ["criacao_planejamento:fechar_preco", PLAN] },
  data_lancamento_preenchida: Q(PLAN),
  data_lancamento_real_preenchida: Q(PLAN),
  lancado: { qualquer: [PLAN, "producao_lancamentos"], verQualquer: [PLAN] }, // lancar_modelo: Planejamento OU Lançamentos, E ver o Planejamento (o botão mora nele)
  servico_aprovado: { qualquer: ["producao_servico_aprovacao"], verQualquer: [PLAN, DEV] }, // + a porta do Sheet (L4)
  servico_mo_decidido: { qualquer: ["producao_servico_aprovacao"], verQualquer: [PLAN, DEV] },
  servico_mo_preenchido: { todas: [PLAN], verQualquer: VER_CUSTOS }, // D5
  peca_teste_aprovada: Q("criacao_planejamento:peca_teste"),
  modelista_definido: Q(DEV),
  molde_preenchido: Q(DEV),
  piloteiro_definido: Q(DEV),
  data_desenho_tecnico: Q(DEV),
  data_aprovacao: Q(DEV),
  grade_preenchida: Q(DEV), // interno/importado; revenda = Plan OU Dev (D7, variante abaixo)
  grade_todas_variantes: Q(DEV),
  tecido_com_variante: Q(DEV),
  aviamento_definido: Q(DEV),
  insumo_definido: Q(DEV),
  anexo_croqui: Q(PLAN, DEV),
  desenho_tecnico_anexado: Q(PLAN, DEV),
  anexo_modelo: Q(PLAN, DEV),
  fotos_referencia_anexadas: Q(PLAN, DEV),
  ficha_medida_anexada: Q(DEV), // D2
  shooting_feito: Q(PLAN, "producao_lancamentos"),
  cad_preenchido: Q(DEV),
  enviado_cad: Q(DEV), // D3
  ajustes_prova_resolvidos: Q(DEV), // pós-F: quem resolve o ajuste é quem edita o Desenvolvimento (`prova_resolver` exige a página `criacao_desenvolvimento`)
  enviado_para_pcp: Q("producao_explosao"),
  separar_enviar_preenchido: Q("producao_explosao"),
  servico_finalizado: Q("producao_terceirizados"), // só Serviços: quem só tem `producao_etapas` não abre a tela (o link do corvo, /pcp/servicos, nega o acesso)
  grade_cortada_lancada: Q("producao_terceirizados"),
  cq_confirmado: Q("producao_cq"),
  cq_pos_confirmado: Q("producao_cq"),
  cq_liberado: Q("producao_cq"),
  direcionamento_feito: Q("producao_direcionamento"),
  __sheet_plan: Q(PLAN),
  __sheet_dev: Q(DEV),
  __sheet_compartilhado: Q(PLAN, DEV),
  // os 4 campos da Integração (999600, Task 16): fora do catálogo do kanban, dentro do mapa SQL `_corvo_mapa_permissao`
  ref_sku_definidos: Q(PLAN, DEV), // a seção Códigos é dividida: REF = Dev; "Tamanho em" e SKU = Plan
  preco_custo_calculado: { todas: [PLAN], verQualquer: VER_CUSTOS }, // = servico_mo_preenchido (vizinho na seção Preço e Custos)
  cor_base_definida: Q("cadastro_tecidos"), // interno; revenda = variante abaixo
  cor_apelido_definida: Q("cadastro_tecidos"),
};

describe("PAGINA_DA_CONDICAO — a tabela da T0", () => {
  it("toda condição do catálogo, os 4 campos da Integração e as 3 pseudo-chaves têm regra, e nada além disso", () => {
    for (const k of CONDICAO_KEYS) expect(PAGINA_DA_CONDICAO[k], k).toBeDefined();
    for (const k of [...OBRIG4, "__sheet_plan", "__sheet_dev", "__sheet_compartilhado"]) expect(PAGINA_DA_CONDICAO[k], k).toBeDefined();
    expect(Object.keys(PAGINA_DA_CONDICAO).sort()).toEqual([...CONDICAO_KEYS, ...OBRIG4, "__sheet_plan", "__sheet_dev", "__sheet_compartilhado"].sort());
  });

  it("a tabela esperada (copiada da T0) cobre as condições + os 4 da Integração + 3 pseudo-chaves", () => {
    expect(Object.keys(ESPERADO_T0).sort()).toEqual([...CONDICAO_KEYS, ...OBRIG4, "__sheet_plan", "__sheet_dev", "__sheet_compartilhado"].sort());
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
    // Cor base / Cor apelido (999600, Task 16): interno e importado = o cadastro do tecido; REVENDA = quem edita o Produto Acabado ou o Produto Importado (variante `revenda` do mapa do banco)
    for (const k of ["cor_base_definida", "cor_apelido_definida"]) {
      expect(regraDoItem(k, { origem: "revenda" }), k).toEqual(Q("criacao_produto_acabado", "criacao_produto_importado"));
      for (const o of ["interno", "importado", null, undefined]) expect(regraDoItem(k, { origem: o }), `${k} ${o}`).toEqual(Q("cadastro_tecidos"));
      expect(regraDoItem(k), k).toEqual(Q("cadastro_tecidos"));
    }
    expect(regraDoItem("ref_sku_definidos", { origem: "revenda" })).toEqual(Q(PLAN, DEV)); // sem variante
    expect(regraDoItem("chave_que_nao_existe")).toBeUndefined();
  });
});

describe("PAGINAS_SEM_BYPASS_ADMIN — cópia literal de useAuth.tsx", () => {
  it("as 7 chaves aparecem no texto de `ehPaginaSemBypassAdmin` e não há outra", () => {
    const fonte = readFileSync("src/hooks/useAuth.tsx", "utf8");
    const m = fonte.match(/const ehPaginaSemBypassAdmin = [\s\S]*?;\n/);
    expect(m, "ehPaginaSemBypassAdmin não achada em useAuth.tsx").not.toBeNull();
    const literais = new Set([...m![0].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
    // `integracao:` é o prefixo (`startsWith`) das chaves de seção da Integração
    expect(m![0]).toContain('startsWith("integracao:")');
    literais.delete("integracao:");
    expect([...literais].sort()).toEqual([...PAGINAS_SEM_BYPASS_ADMIN].sort());
    expect(PAGINAS_SEM_BYPASS_ADMIN).toHaveLength(7);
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

  it("Lançar = (Planejamento OU Lançamentos) E ver o Planejamento (o botão só existe dentro dele); Serviços finalizados/grade cortada = só Serviços (Etapas não abre a tela)", () => {
    expect(usuarioPodeItem("lancado", editaSo(PLAN), veSo(PLAN))).toBe(true);
    expect(usuarioPodeItem("lancado", editaSo("producao_lancamentos"), veSo(PLAN))).toBe(true);
    // Lançamentos SEM ver o Planejamento: o servidor aceita, mas a pessoa não tem a tela do botão
    expect(usuarioPodeItem("lancado", editaSo("producao_lancamentos"), ninguem)).toBe(false);
    expect(usuarioPodeItem("lancado", editaSo("producao_lancamentos"), veSo(DEV))).toBe(false);
    expect(usuarioPodeItem("lancado", editaSo(DEV), veSo(PLAN))).toBe(false);
    expect(usuarioPodeItem("lancado", ninguem, veSo("producao_lancamentos", PLAN))).toBe(false); // ver não é editar
    for (const k of ["servico_finalizado", "grade_cortada_lancada"]) {
      expect(usuarioPodeItem(k, editaSo("producao_terceirizados"), ninguem), k).toBe(true);
      expect(usuarioPodeItem(k, editaSo("producao_etapas"), veSo("producao_etapas")), `${k} só Etapas`).toBe(false);
      expect(usuarioPodeItem(k, editaSo(PLAN), ninguem), k).toBe(false);
    }
  });

  it("aprovar/decidir M.O. = a permissão própria E abrir o Sheet (ver Planejamento OU Desenvolvimento): a porta vale também para quem é citado", () => {
    for (const k of ["servico_aprovado", "servico_mo_decidido"]) {
      expect(usuarioPodeItem(k, editaSo("producao_servico_aprovacao"), ninguem), `${k} sem porta`).toBe(false);
      expect(usuarioPodeItem(k, editaSo("producao_servico_aprovacao"), veSo(PLAN)), `${k} vê Plan`).toBe(true);
      expect(usuarioPodeItem(k, editaSo("producao_servico_aprovacao"), veSo(DEV)), `${k} vê Dev`).toBe(true);
      expect(usuarioPodeItem(k, editaSo(PLAN, DEV), veSo(PLAN, DEV)), `${k} sem a permissão própria`).toBe(false);
      // B-A (aceito de propósito): a porta é Planejamento OU Desenvolvimento — quem aprova M.O. e só VÊ o Desenvolvimento continua citado (`veSo(DEV)` acima)
    }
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
    sheetSomenteLeitura: false, planBloqueado: false, devBloqueado: false, compartilhadoBloqueado: false, podeEditarDev: true,
    enviadoCad: false, reprovado: false, custoFechado: false, varejoFechado: false, travaIntegracao: new Set<string>(),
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

  it("reprovado trava SÓ a REF e o Enviar à Explosão (o que a tela barra: `gateEnvio.reprovado` e `refVisivelFicha`); o resto do Sheet segue editável", () => {
    const t = com({ reprovado: true });
    for (const k of ["ref", "enviado_cad"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: false, motivo: "travado porque o card está Reprovado" });
    }
    // a tela NÃO trava mais nada por Reprovado (`isReprovado` só abre o campo "Motivo do Cancelamento"): campo, seção, botão, pseudo-chave
    for (const k of ["categoria_definida", "tecido_planejado", "aviamento_definido", "grade_preenchida", "cad_preenchido", "modelista_definido", "lancado", "ordem_criacao_enviada", "data_lancamento_preenchida", "preco_venda_preenchido", "servico_mo_preenchido", "peca_teste_aprovada", "servico_aprovado", "servico_mo_decidido", "__sheet_plan", "__sheet_dev", "__sheet_compartilhado"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: true, motivo: null });
    }
    for (const k of ["enviado_para_pcp", "servico_finalizado", "cq_liberado", "direcionamento_feito"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: true, motivo: null });
    }
  });

  it("custoFechado trava M.O., BOM (tecidos/aviamentos), grade, CAD, aprovar M.O. e Enviar à Explosão — e NÃO o preço de venda", () => {
    const t = com({ custoFechado: true });
    const trava = { editavel: false, motivo: "travado porque o custo está fechado" };
    for (const k of ["servico_mo_preenchido", "tecido_planejado", "tecido_com_variante", "aviamento_definido", "grade_preenchida", "grade_todas_variantes", "cad_preenchido", "servico_aprovado", "servico_mo_decidido", "enviado_cad"]) {
      expect(itemEditavelAgora(k, t), k).toEqual(trava);
    }
    // a grade do comprado (revenda/importado) também é dado da composição: trava junto
    for (const origem of ["revenda", "importado"]) {
      for (const k of ["grade_preenchida", "grade_todas_variantes"]) expect(itemEditavelAgora(k, t, { origem }), `${k} ${origem}`).toEqual(trava);
    }
    // o preço de venda NÃO é da composição: só `varejoFechado`/Integração o travam (PrecoTabela.tsx:150, RevendaSetores.tsx:87)
    for (const k of ["preco_venda_preenchido", "categoria_definida", "data_lancamento_preenchida", "ficha_medida_anexada", "modelista_definido", "piloteiro_definido", "peca_teste_aprovada", "lancado", "ordem_criacao_enviada", "ref", "__sheet_dev"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: true, motivo: null });
    }
  });

  it("preço de venda: só `varejoFechado` ou a Integração (`preco_venda`) o travam — com os motivos próprios", () => {
    const k = "preco_venda_preenchido";
    expect(itemEditavelAgora(k, com({ varejoFechado: true }))).toEqual({ editavel: false, motivo: "travado porque o preço de venda está fechado" });
    expect(itemEditavelAgora(k, com({ travaIntegracao: new Set(["preco_venda"]) }))).toEqual({ editavel: false, motivo: "travado pela Integração" });
    // fechado vence a Integração (a Obs da tela mostra "preço fechado" antes de "travado pela Integração")
    expect(itemEditavelAgora(k, com({ varejoFechado: true, travaIntegracao: new Set(["preco_venda"]) })).motivo).toBe("travado porque o preço de venda está fechado");
    // outra coluna da Integração, o custo fechado e a Reprovação NÃO travam o preço
    expect(itemEditavelAgora(k, com({ travaIntegracao: new Set(["nome", "preco_anterior"]) }))).toEqual({ editavel: true, motivo: null });
    expect(itemEditavelAgora(k, com({ custoFechado: true, reprovado: true }))).toEqual({ editavel: true, motivo: null });
    // o preço do varejo fechado não trava mais nada (o ATACADO e o custo têm canais próprios)
    for (const o of ["servico_mo_preenchido", "tecido_planejado", "categoria_definida"]) {
      expect(itemEditavelAgora(o, com({ varejoFechado: true })), o).toEqual({ editavel: true, motivo: null });
    }
    // sem permissão (Planejamento bloqueado): editavel=false SEM motivo (a frase é a de permissão)
    expect(itemEditavelAgora(k, com({ planBloqueado: true }))).toEqual({ editavel: false, motivo: null });
    // a Integração do `preco_venda` só vale para esta chave
    expect(itemEditavelAgora("data_lancamento_preenchida", com({ travaIntegracao: new Set(["preco_venda"]) }))).toEqual({ editavel: true, motivo: null });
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
    for (const k of ["modelista_definido", "tecido_planejado", "cad_preenchido", "enviado_cad", "ficha_medida_anexada", "ref", "ajustes_prova_resolvidos", "__sheet_dev"]) {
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

  it("Peça Teste tem permissão própria: ignora as travas de permissão do Sheet", () => {
    const t = com({ sheetSomenteLeitura: true, planBloqueado: true, devBloqueado: true, compartilhadoBloqueado: true });
    expect(itemEditavelAgora("peca_teste_aprovada", t)).toEqual({ editavel: true, motivo: null });
  });

  it("aprovar M.O. (servico_aprovado/servico_mo_decidido): permissão PRÓPRIA, mas a trava do Sheet é a COMPARTILHADA (fieldset compartilhadoBloqueado, grupo só-leitura)", () => {
    const sem = { editavel: false, motivo: null };
    for (const k of ["servico_aprovado", "servico_mo_decidido"]) {
      // a permissão continua `producao_servico_aprovacao`, agora com a porta do Sheet (ver Planejamento OU Desenvolvimento)
      expect(regraDoItem(k), k).toEqual({ qualquer: ["producao_servico_aprovacao"], verQualquer: [PLAN, DEV] });
      // os botões Aprovar/Reprovar ficam desabilitados com o Sheet só-leitura e com a M.O. compartilhada bloqueada...
      expect(itemEditavelAgora(k, com({ sheetSomenteLeitura: true })), `${k} sheetSomenteLeitura`).toEqual(sem);
      expect(itemEditavelAgora(k, com({ compartilhadoBloqueado: true })), `${k} compartilhadoBloqueado`).toEqual(sem);
      // ...e não olham o que é só do Planejamento ou só do Desenvolvimento
      expect(itemEditavelAgora(k, com({ planBloqueado: true })), `${k} planBloqueado`).toEqual({ editavel: true, motivo: null });
      expect(itemEditavelAgora(k, com({ devBloqueado: true })), `${k} devBloqueado`).toEqual({ editavel: true, motivo: null });
    }
  });

  it("compartilhadoBloqueado COM permissão de Dev e card enviado = a trava pós-Explosão (a tela diz 'use o botão Editar'), não falta de permissão", () => {
    const enviado = { editavel: false, motivo: "travado porque o card já foi enviado à Explosão" };
    const t = com({ compartilhadoBloqueado: true, devBloqueado: true, podeEditarDev: true, enviadoCad: true });
    for (const k of ["categoria_definida", "anexo_croqui", "__sheet_compartilhado", "servico_aprovado", "servico_mo_decidido"]) {
      expect(itemEditavelAgora(k, t), k).toEqual(enviado);
    }
    expect(itemEditavelAgora("grade_preenchida", t, { origem: "revenda" })).toEqual(enviado);
    // sem permissão de Dev o bloqueio é de PERMISSÃO (motivo null); sem o card enviado também não é a trava do envio
    expect(itemEditavelAgora("categoria_definida", { ...t, podeEditarDev: false })).toEqual({ editavel: false, motivo: null });
    expect(itemEditavelAgora("categoria_definida", { ...t, enviadoCad: false })).toEqual({ editavel: false, motivo: null });
    // quem edita o Planejamento nunca cai aqui (compartilhadoBloqueado=false): editável
    expect(itemEditavelAgora("categoria_definida", com({ devBloqueado: true, podeEditarDev: true, enviadoCad: true }))).toEqual({ editavel: true, motivo: null });
  });

  it("devBloqueado por FALTA DE PERMISSÃO de Dev (`podeEditarDev=false`) com o card enviado: motivo null — a frase de permissão prevalece sobre 'enviado'", () => {
    const t = com({ enviadoCad: true, devBloqueado: true, podeEditarDev: false });
    for (const k of ["modelista_definido", "tecido_planejado", "grade_preenchida", "cad_preenchido", "ficha_medida_anexada", "enviado_cad", "ref", "ajustes_prova_resolvidos", "__sheet_dev"]) {
      expect(itemEditavelAgora(k, t), k).toEqual({ editavel: false, motivo: null });
    }
    // com a permissão (e o 'Editar' ainda não apertado) a causa é o envio
    expect(itemEditavelAgora("modelista_definido", { ...t, podeEditarDev: true })).toEqual({ editavel: false, motivo: "travado porque o card já foi enviado à Explosão" });
  });

  it("Ajustes resolvidos (seção Prova: `fieldset disabled={devBloqueado}`): só a classe Dev a trava — envio à Explosão (\"Editar\") e permissão; Reprovado, custo/preço fechado e as travas do Planejamento NÃO", () => {
    const k = "ajustes_prova_resolvidos";
    expect(itemEditavelAgora(k, com({ enviadoCad: true, devBloqueado: true, podeEditarDev: true }))).toEqual({ editavel: false, motivo: "travado porque o card já foi enviado à Explosão" });
    expect(itemEditavelAgora(k, com({ enviadoCad: true, devBloqueado: true, podeEditarDev: false }))).toEqual({ editavel: false, motivo: null });
    expect(itemEditavelAgora(k, com({ sheetSomenteLeitura: true }))).toEqual({ editavel: false, motivo: null });
    expect(itemEditavelAgora(k, com({ reprovado: true, custoFechado: true, varejoFechado: true, planBloqueado: true, compartilhadoBloqueado: true }))).toEqual({ editavel: true, motivo: null });
  });

  it("outra tela e chave desconhecida/texto: editável, sem motivo — qualquer trava", () => {
    const tudo = com({ sheetSomenteLeitura: true, planBloqueado: true, devBloqueado: true, compartilhadoBloqueado: true, podeEditarDev: false, enviadoCad: true, reprovado: true, custoFechado: true, varejoFechado: true, travaIntegracao: new Set(["ref", "preco_venda"]) });
    for (const k of ["enviado_para_pcp", "separar_enviar_preenchido", "servico_finalizado", "grade_cortada_lancada", "cq_confirmado", "cq_pos_confirmado", "cq_liberado", "direcionamento_feito", "chave_que_nao_existe", "constructor"]) {
      expect(itemEditavelAgora(k, tudo), k).toEqual({ editavel: true, motivo: null });
    }
  });

  it("precedência dos motivos: Reprovado > custo/preço fechado > enviado à Explosão > Integração > permissão", () => {
    // Reprovado só vale para REF e Enviar à Explosão; aí vence tudo
    expect(itemEditavelAgora("enviado_cad", com({ reprovado: true, custoFechado: true, enviadoCad: true, devBloqueado: true })).motivo).toBe("travado porque o card está Reprovado");
    expect(itemEditavelAgora("ref", com({ reprovado: true, enviadoCad: true, devBloqueado: true, travaIntegracao: new Set(["ref"]) })).motivo).toBe("travado porque o card está Reprovado");
    // custo fechado vence o envio: a ficha faz `custoFechado` antes de permissão e de "enviado" (`useFichaTecnica`), a grade do comprado idem
    expect(itemEditavelAgora("tecido_planejado", com({ custoFechado: true, enviadoCad: true, devBloqueado: true })).motivo).toBe("travado porque o custo está fechado");
    expect(itemEditavelAgora("grade_preenchida", com({ custoFechado: true, enviadoCad: true, devBloqueado: true }), { origem: "revenda" }).motivo).toBe("travado porque o custo está fechado");
    expect(itemEditavelAgora("servico_mo_preenchido", com({ custoFechado: true, planBloqueado: true })).motivo).toBe("travado porque o custo está fechado");
    // enviado vence a Integração; a Integração vence a permissão
    expect(itemEditavelAgora("ref", com({ enviadoCad: true, devBloqueado: true, travaIntegracao: new Set(["ref"]) })).motivo).toBe("travado porque o card já foi enviado à Explosão");
    expect(itemEditavelAgora("ref", com({ devBloqueado: true, travaIntegracao: new Set(["ref"]) })).motivo).toBe("travado pela Integração");
    // preço fechado vence a Integração
    expect(itemEditavelAgora("preco_venda_preenchido", com({ varejoFechado: true, travaIntegracao: new Set(["preco_venda"]), planBloqueado: true })).motivo).toBe("travado porque o preço de venda está fechado");
  });
});

describe("itemSemBypassAdmin — a permissão é de uma página em que o admin da loja NÃO passa (T5, contrato h)", () => {
  it("preços (varejo/atacado/anterior), fechamentos (custo/varejo/atacado) e lacrado são sem bypass; o resto do catálogo não", () => {
    expect(itemSemBypassAdmin("preco_venda_preenchido")).toBe(true);
    const sem = Object.keys(PAGINA_DA_CONDICAO).filter((k) => itemSemBypassAdmin(k)).sort();
    expect(sem).toEqual([
      "custo_fechado",
      "lacrado_fechado",
      "preco_anterior_preenchido",
      "preco_atacado_fechado",
      "preco_atacado_preenchido",
      "preco_varejo_fechado",
      "preco_venda_preenchido",
    ]);
  });

  it("chave desconhecida: false (o corvo não afirma o que não conhece)", () => {
    expect(itemSemBypassAdmin("chave_que_nao_existe")).toBe(false);
  });

  it("OU de páginas: só vale quando TODAS as alternativas são sem bypass (basta uma com bypass para o admin da loja passar)", () => {
    // `lancado` = (Planejamento OU Lançamentos): ambas com bypass
    expect(itemSemBypassAdmin("lancado")).toBe(false);
  });
});

describe("MOTIVO_SO_VER_AQUI — o caso editavel:false + motivo:null + permissão ok", () => {
  it("é um texto simples, sem travessão, e não fala em permissão", () => {
    expect(MOTIVO_SO_VER_AQUI).toBe("nesta tela você só consegue ver este item");
    expect(MOTIVO_SO_VER_AQUI).not.toMatch(/Sheet/); // o usuário não conhece esse termo (Menor 9)
    expect(MOTIVO_SO_VER_AQUI).not.toMatch(/—|–|permiss/i);
  });
});
