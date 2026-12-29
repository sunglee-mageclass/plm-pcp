// Campos obrigatórios em 2 níveis — Config da Loja (Deploy E, Task 8): a parte PURA da tela (sem React, sem rede).
//  - o contrato com o Salvar da página (`COLUNAS_PAGINA`, `serializarColuna`, `montarMudancas`): só vai o que mudou, "Não exigir" REMOVE a chave, mexer num fluxo não toca o outro;
//  - as opções dos seletores (`opcoesColunaObrig`: nunca "Reprovado", coluna manual PODE — R6) e a edição do mapa (`definirColunaObrig`: copia, nunca perde o que a tela não mostra);
//  - o modelo de cada linha do card do nível 2 (`linhasObrig`: ok, "não se aplica", coluna que sumiu, Reprovado gravado por fora, dica da grade);
//  - a Auditoria legível das 3 gravações (rótulos, valores e o nome da tabela do nível 1).
import { describe, it, expect } from "vitest";
import {
  COLUNAS_PAGINA, montarMudancas, rotuloColuna, serializarColuna, type ConfigLojaColab,
} from "@/lib/config-loja-colab";
import { pickKanban } from "@/lib/kanban-auto-config";
import {
  SEGUIR_KANBAN, TEXTO_COLUNA_ORFA, TEXTO_COLUNA_REPROVADO, TEXTO_DICA_GRADE, TEXTO_SEM_CAMPOS,
  agruparLinhas, definirColunaObrig, linhasObrig, type InicioObrig, normalizarExigeEnvio, normalizarObrigColunas, opcoesColunaObrig, resumirObrigColunas, resumirObrigColunasDiferenca,
  type ColunaBoard,
} from "@/lib/obrigatorios/config-tela";
import { OBRIG_CAMPOS, OBRIG_NA_COMPRADO } from "@/lib/obrigatorios/catalogo";
import { CAMPO_LABEL, TEXTO_VALOR_OCULTO, descricaoLegivel, nomeDaEntidade, valLegivel } from "@/lib/audit-legivel";
import { paresDaLinha } from "@/lib/auditoria/agrupar";
import { lerDado } from "@/lib/auditoria/leitor";

const VAZIO = { proprio: {}, comprado: {} };
/** O ponto de partida de um fluxo SEM nenhuma coluna ligada, como o seletor o mostra. */
const SEM_INICIO: InicioObrig = { coluna: null, rotulo: null, estado: "ausente" };

function cfgBase(extra: Record<string, unknown> = {}): ConfigLojaColab {
  return {
    timezone: "America/Sao_Paulo", modo_baixa_estoque: "por_oc", modo_oc_rolo: "ambos", explosao_envio_status: "", ref_exibir_status: "",
    markup_analise_faixa: false, leadtime: { etapas: [], slaServico: null }, pcp_etapas: [], revenda_campos: {}, ref_config: null, keywords: "",
    status_kanban: ["Em Modelagem", "Aprovado"], kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [],
    revenda_kanban_requisitos: {}, insumos_padrao: [], aprovar_custo_auto_por_versao: "nenhum", plan_tecido_oc_bloqueia_lancado: true,
    markup_modo: "simples", explosao_requisitos: [], obrig_colunas: VAZIO, obrig_exige_envio: true, ...extra,
  } as ConfigLojaColab;
}
const monta = (cfg: ConfigLojaColab, baseUi: ConfigLojaColab, baseRaw: Record<string, unknown> = {}) =>
  montarMudancas({ cfg, baseUi, baseRaw, kanbanBaseCfg: pickKanban(baseUi) });

const BOARD: ColunaBoard[] = [
  { key: "em_modelagem", label: "Em Modelagem" }, { key: "corte_de_piloto", label: "Corte de Piloto" }, { key: "reprovado", label: "Reprovado" },
  { key: "stand_by", label: "Stand By" }, { key: "aprovado", label: "Aprovado" },
];
const BOARD_COMPRADO: ColunaBoard[] = [{ key: "em_modelagem", label: "Em Modelagem" }, { key: "reprovado", label: "Reprovado" }, { key: "aprovado", label: "Aprovado" }];

describe("COLUNAS_PAGINA / rótulos — as 2 colunas de obrigatórios na lista da página", () => {
  it("as 2 chaves estão na lista da página (a mesma da lista branca do banco, menos as 2 de Nomenclaturas)", () => {
    expect(COLUNAS_PAGINA).toHaveLength(39);
    expect(COLUNAS_PAGINA).toContain("obrig_colunas");
    expect(COLUNAS_PAGINA).toContain("obrig_exige_envio");
  });
  it("rótulo legível das 2 (banner de conflito e mensagens)", () => {
    expect(rotuloColuna("obrig_colunas")).toBe("Campos obrigatórios");
    expect(rotuloColuna("obrig_exige_envio")).toBe("Exigir também ao enviar");
  });
});

describe("serializarColuna — obrig_colunas / obrig_exige_envio", () => {
  it("sempre os DOIS fluxos, só chave do catálogo com coluna escrita (lixo e vazio saem; ordem do catálogo)", () => {
    expect(serializarColuna("obrig_colunas", undefined)).toEqual(VAZIO);
    expect(serializarColuna("obrig_colunas", null)).toEqual(VAZIO);
    expect(serializarColuna("obrig_colunas", { proprio: { peso_preenchido: "aprovado", ncm_preenchido: "em_modelagem", inventada: "x", categoria_definida: "" } }))
      .toEqual({ proprio: { ncm_preenchido: "em_modelagem", peso_preenchido: "aprovado" }, comprado: {} });
    expect(Object.keys((serializarColuna("obrig_colunas", { proprio: { peso_preenchido: "a", ncm_preenchido: "b" } }) as any).proprio)).toEqual(["ncm_preenchido", "peso_preenchido"]);
    expect(serializarColuna("obrig_colunas", JSON.parse('{"proprio":{"__proto__":"aprovado","constructor":"x"}}'))).toEqual(VAZIO);
  });
  it("o interruptor: só `false` desliga; ausente = ligado (o padrão do banco)", () => {
    expect(serializarColuna("obrig_exige_envio", false)).toBe(false);
    expect(serializarColuna("obrig_exige_envio", true)).toBe(true);
    expect(serializarColuna("obrig_exige_envio", undefined)).toBe(true);
    expect(normalizarExigeEnvio(null)).toBe(true);
    expect(normalizarExigeEnvio(false)).toBe(false);
  });
});

describe("montarMudancas — só o que mudou, com a base CRUA do servidor", () => {
  const baseRaw = { obrig_colunas: { proprio: { ncm_preenchido: "aprovado" }, comprado: {} }, obrig_exige_envio: true };
  const base = cfgBase({ obrig_colunas: { proprio: { ncm_preenchido: "aprovado" }, comprado: {} } });

  it("nada mexido: nenhuma das 2 vai (nem a base)", () => {
    expect(monta(base, base, baseRaw)).toEqual({ mudancas: {}, base: {} });
  });
  it("coluna escolhida mudou: vai SÓ obrig_colunas, com `_base` = o valor carregado (cru)", () => {
    const cfg = cfgBase({ obrig_colunas: definirColunaObrig(base.obrig_colunas as any, "proprio", "ncm_preenchido", "stand_by") });
    const r = monta(cfg, base, baseRaw);
    expect(r.mudancas).toEqual({ obrig_colunas: { proprio: { ncm_preenchido: "stand_by" }, comprado: {} } });
    expect(r.base).toEqual({ obrig_colunas: baseRaw.obrig_colunas });
  });
  it("interruptor mudou: vai SÓ obrig_exige_envio, com a base crua", () => {
    const r = monta(cfgBase({ obrig_colunas: base.obrig_colunas, obrig_exige_envio: false }), base, baseRaw);
    expect(r.mudancas).toEqual({ obrig_exige_envio: false });
    expect(r.base).toEqual({ obrig_exige_envio: true });
  });
  it('"Não exigir" REMOVE a chave do mapa (nunca grava texto vazio)', () => {
    const cfg = cfgBase({ obrig_colunas: definirColunaObrig(base.obrig_colunas as any, "proprio", "ncm_preenchido", null) });
    const r = monta(cfg, base, baseRaw);
    expect(r.mudancas).toEqual({ obrig_colunas: VAZIO });
    expect(JSON.stringify(r.mudancas)).not.toContain('""');
  });
  it("trocar a coluna do fluxo PRÓPRIO não toca o mapa `comprado` (e vice-versa)", () => {
    const b = cfgBase({ obrig_colunas: { proprio: { ncm_preenchido: "aprovado" }, comprado: { peso_preenchido: "em_modelagem" } } });
    const r1 = monta(cfgBase({ obrig_colunas: definirColunaObrig(b.obrig_colunas as any, "proprio", "ncm_preenchido", "stand_by") }), b, { obrig_colunas: b.obrig_colunas });
    expect((r1.mudancas.obrig_colunas as any).comprado).toEqual({ peso_preenchido: "em_modelagem" });
    const r2 = monta(cfgBase({ obrig_colunas: definirColunaObrig(b.obrig_colunas as any, "comprado", "peso_preenchido", "aprovado") }), b, { obrig_colunas: b.obrig_colunas });
    expect((r2.mudancas.obrig_colunas as any).proprio).toEqual({ ncm_preenchido: "aprovado" });
  });
  it("mapa lido sem `comprado` (ou ordem de chaves diferente) NÃO conta como mudança", () => {
    const lido = cfgBase({ obrig_colunas: normalizarObrigColunas({ proprio: { ncm_preenchido: "aprovado" } }) });
    expect(monta(lido, base, baseRaw).mudancas).toEqual({});
    const outraOrdem = cfgBase({ obrig_colunas: { comprado: {}, proprio: { ncm_preenchido: "aprovado" } } });
    expect(monta(outraOrdem, base, baseRaw).mudancas).toEqual({});
  });
  it("config montada sem as 2 chaves (código antigo) não gera mudança", () => {
    const antigo = cfgBase(); delete (antigo as any).obrig_colunas; delete (antigo as any).obrig_exige_envio;
    expect(monta(antigo, antigo).mudancas).toEqual({});
  });
});

describe("opcoesColunaObrig — as opções dos 2 seletores", () => {
  it("nunca devolve a coluna `reprovado` (no meio ou no fim do board); o resto na ordem", () => {
    expect(opcoesColunaObrig(BOARD).map((c) => c.key)).toEqual(["em_modelagem", "corte_de_piloto", "stand_by", "aprovado"]);
    const fim = [...BOARD.filter((c) => c.key !== "reprovado"), { key: "reprovado", label: "Reprovado" }];
    expect(opcoesColunaObrig(fim).map((c) => c.key)).toEqual(["em_modelagem", "corte_de_piloto", "stand_by", "aprovado"]);
  });
  it("filtra pela CHAVE (não pelo rótulo) e ignora caixa/espaço da chave", () => {
    expect(opcoesColunaObrig([{ key: " Reprovado ", label: "Qualquer" }, { key: "aprovado", label: "Reprovado" }]).map((c) => c.key)).toEqual(["aprovado"]);
  });
  it("R6: coluna MANUAL é opção como qualquer outra (só o Reprovado fica de fora)", () => {
    expect(opcoesColunaObrig(BOARD).some((c) => c.key === "stand_by")).toBe(true);
  });
  it("o valor que significa 'Seguir o kanban' nunca é uma chave de coluna", () => {
    expect(BOARD.some((c) => c.key === SEGUIR_KANBAN)).toBe(false);
  });
});

describe("definirColunaObrig — copia, nunca perde o que a tela não mostra", () => {
  const mapa = { proprio: { ncm_preenchido: "aprovado", peso_preenchido: "stand_by" }, comprado: { ncm_preenchido: "aprovado" } };
  it("escolher coluna grava SÓ aquele campo naquele fluxo e não muda o mapa recebido", () => {
    const novo = definirColunaObrig(mapa, "proprio", "ncm_preenchido", "em_modelagem");
    expect(novo.proprio).toEqual({ ncm_preenchido: "em_modelagem", peso_preenchido: "stand_by" });
    expect(novo.comprado).toBe(mapa.comprado); // o outro fluxo é o MESMO objeto: não foi tocado
    expect(mapa.proprio.ncm_preenchido).toBe("aprovado");
  });
  it("entrada de campo que a loja não pode mais exigir (ou que a tela não mostra) SOBREVIVE a uma edição de outro campo", () => {
    const novo = definirColunaObrig(mapa, "proprio", "categoria_definida", "aprovado");
    expect(novo.proprio).toEqual({ ncm_preenchido: "aprovado", peso_preenchido: "stand_by", categoria_definida: "aprovado" });
  });
  it("campo desconhecido, protótipo ou fluxo inválido: devolve o mapa sem mudar", () => {
    expect(definirColunaObrig(mapa, "proprio", "__proto__", "aprovado")).toBe(mapa);
    expect(definirColunaObrig(mapa, "proprio", "inventado", "aprovado")).toBe(mapa);
    expect(definirColunaObrig(mapa, "outro" as any, "ncm_preenchido", "aprovado")).toBe(mapa);
  });
  it("coluna vazia ou o valor de 'Seguir o kanban' remove a chave (o campo volta a seguir o ponto de partida)", () => {
    expect(definirColunaObrig(mapa, "proprio", "ncm_preenchido", null).proprio).toEqual({ peso_preenchido: "stand_by" });
    expect(definirColunaObrig(mapa, "proprio", "ncm_preenchido", "").proprio).toEqual({ peso_preenchido: "stand_by" });
    expect(definirColunaObrig(mapa, "proprio", "ncm_preenchido", SEGUIR_KANBAN).proprio).toEqual({ peso_preenchido: "stand_by" });
  });
});

describe("linhasObrig — o que o card do nível 2 mostra por campo", () => {
  const permitidos = ["ncm_preenchido", "grade_preenchida", "molde_preenchido", "peso_preenchido"];
  const args = { permitidos, colunas: VAZIO, fluxoProprio: BOARD, fluxoComprado: BOARD_COMPRADO };

  it("só os campos liberados no nível 1, na ordem do catálogo", () => {
    const l = linhasObrig({ ...args, permitidos: ["peso_preenchido", "ncm_preenchido", "inventado"] });
    expect(l.map((x) => x.key)).toEqual(["ncm_preenchido", "peso_preenchido"]);
  });
  it("lista vazia: nenhuma linha (a tela mostra o texto de lista vazia)", () => {
    expect(linhasObrig({ ...args, permitidos: [] })).toEqual([]);
    expect(TEXTO_SEM_CAMPOS).toBe("Nenhum campo obrigatório marcado para esta loja.");
  });
  it("campo de OBRIG_NA_COMPRADO: no fluxo comprado é 'não se aplica' (sem seletor); os outros têm seletor", () => {
    const l = linhasObrig(args);
    expect(OBRIG_NA_COMPRADO).toContain("molde_preenchido");
    expect(l.find((x) => x.key === "molde_preenchido")!.comprado).toBe("nao_se_aplica");
    expect(l.find((x) => x.key === "ncm_preenchido")!.comprado).toEqual({ gravada: null, estado: "segue_kanban", inicio: SEM_INICIO });
  });
  it("loja SEM Produto Acabado/Importado: sem 2º seletor (comprado = null) — e o mapa `comprado` gravado fica como está", () => {
    expect(linhasObrig({ ...args, fluxoComprado: null }).every((x) => x.comprado === null)).toBe(true);
  });
  it("estado: segue_kanban / ok (inclui coluna MANUAL e gravação com outra caixa) / coluna que sumiu / Reprovado gravado por fora", () => {
    const colunas = { proprio: { ncm_preenchido: "Stand_By", peso_preenchido: "coluna_apagada", grade_preenchida: "reprovado" }, comprado: {} };
    const l = linhasObrig({ ...args, colunas });
    expect(l.find((x) => x.key === "ncm_preenchido")!.proprio).toEqual({ gravada: "Stand_By", estado: "ok", inicio: SEM_INICIO });
    expect(l.find((x) => x.key === "peso_preenchido")!.proprio).toEqual({ gravada: "coluna_apagada", estado: "orfa", inicio: SEM_INICIO });
    expect(l.find((x) => x.key === "grade_preenchida")!.proprio).toEqual({ gravada: "reprovado", estado: "reprovado", inicio: SEM_INICIO });
    expect(l.find((x) => x.key === "molde_preenchido")!.proprio).toEqual({ gravada: null, estado: "segue_kanban", inicio: SEM_INICIO });
  });
  it("Reprovado gravado num board que NÃO tem a coluna Reprovado = coluna que sumiu (não o aviso do Reprovado)", () => {
    const l = linhasObrig({ ...args, colunas: { proprio: { ncm_preenchido: "reprovado" }, comprado: {} }, fluxoProprio: BOARD.filter((c) => c.key !== "reprovado") });
    expect(l.find((x) => x.key === "ncm_preenchido")!.proprio.estado).toBe("orfa");
  });
  it("o mesmo vale no fluxo comprado (a coluna vem da lista de colunas do Fluxo de Revenda)", () => {
    const colunas = { proprio: {}, comprado: { ncm_preenchido: "stand_by", peso_preenchido: "reprovado" } };
    const l = linhasObrig({ ...args, colunas });
    expect((l.find((x) => x.key === "ncm_preenchido")!.comprado as any).estado).toBe("orfa"); // stand_by não está no fluxo comprado
    expect((l.find((x) => x.key === "peso_preenchido")!.comprado as any).estado).toBe("reprovado");
  });
  it("a tela NÃO muda a config sozinha: montar as linhas nunca altera o mapa", () => {
    const colunas = { proprio: { ncm_preenchido: "reprovado" }, comprado: {} };
    const copia = JSON.parse(JSON.stringify(colunas));
    linhasObrig({ ...args, colunas });
    expect(colunas).toEqual(copia);
  });
  it("textos fixos dos avisos", () => {
    expect(TEXTO_COLUNA_ORFA).toBe("A coluna escolhida não existe mais: este campo não está sendo exigido.");
    expect(TEXTO_COLUNA_REPROVADO).toBe('Reprovado não pode ser a coluna de um campo obrigatório. Escolha outra coluna ou "Seguir o kanban".');
  });
  it("M-6: a dica da grade só aparece no fluxo comprado, só em `grade_preenchida` e só com a seção s4 desligada no Fluxo de Revenda", () => {
    const comS4Off = linhasObrig({ ...args, revendaCampos: { s4: false } });
    expect(comS4Off.find((x) => x.key === "grade_preenchida")!.dicaGrade).toBe(TEXTO_DICA_GRADE);
    expect(TEXTO_DICA_GRADE).toBe("A grade também pode ser preenchida pela Lista tipo Excel.");
    expect(comS4Off.filter((x) => x.dicaGrade).map((x) => x.key)).toEqual(["grade_preenchida"]);
    expect(linhasObrig({ ...args, revendaCampos: {} }).some((x) => x.dicaGrade)).toBe(false); // s4 ausente = ligada
    expect(linhasObrig({ ...args, revendaCampos: { s4: true } }).some((x) => x.dicaGrade)).toBe(false);
    expect(linhasObrig({ ...args, revendaCampos: { s4: false }, fluxoComprado: null }).some((x) => x.dicaGrade)).toBe(false); // sem comprados na loja
  });
  it("o aviso do catálogo acompanha o campo; os 43 campos caem em Planejamento ou Desenvolvimento", () => {
    const l = linhasObrig({ ...args, permitidos: OBRIG_CAMPOS.map((c) => c.key) });
    expect(l).toHaveLength(43);
    expect(l.find((x) => x.key === "dimensoes_preenchidas")!.aviso).toBe("Conta só com as três medidas.");
    const g = agruparLinhas(l);
    expect(g.map((x) => x.grupo)).toEqual(["Planejamento", "Desenvolvimento"]);
    expect(g.reduce((s, x) => s + x.linhas.length, 0)).toBe(43);
  });
});

describe("resumirObrigColunas — a Auditoria (lista tudo, sem corte)", () => {
  it("diz campo → coluna, por fluxo, curto", () => {
    expect(resumirObrigColunas(VAZIO)).toBe("Próprios: nenhum · Comprados: nenhum");
    expect(resumirObrigColunas({ proprio: { ncm_preenchido: "em_ajuste" }, comprado: { peso_preenchido: "aprovado" } }))
      .toBe("Próprios: NCM → Em ajuste · Comprados: Peso → Aprovado");
  });
  it("NÃO corta a lista: o 6º campo trocado muda o texto (antes só os 3 primeiros apareciam e 'de' e 'para' saíam iguais)", () => {
    const seis = OBRIG_CAMPOS.slice(0, 6).map((c) => c.key);
    const de = Object.fromEntries(seis.map((k) => [k, "aprovado"]));
    const para = { ...de, [seis[5]]: "stand_by" };
    const a = resumirObrigColunas({ proprio: de, comprado: {} });
    const b = resumirObrigColunas({ proprio: para, comprado: {} });
    expect(a).not.toBe(b);
    expect(a).not.toMatch(/\+\d/);
    for (const k of seis) expect(a).toContain(OBRIG_CAMPOS.find((c) => c.key === k)!.rotulo);
  });
});

describe("resumirObrigColunas — entrada ESCONDIDA pelo banco (998800, quem não vê custo)", () => {
  const ESC = (proprio: string[], comprado: string[] = []) => ({ proprio: new Set(proprio), comprado: new Set(comprado), texto: TEXTO_VALOR_OCULTO });
  it("a entrada escondida diz que falta permissão, no lugar da coluna, por fluxo e na ordem do catálogo (nunca 'nenhum')", () => {
    const r = resumirObrigColunas(VAZIO, undefined, ESC(["preco_venda_preenchido"]));
    expect(r).toBe("Próprios: Preço para venda → sem permissão para ver valores · Comprados: nenhum");
    expect(r).not.toMatch(/nenhum · Comprados: nenhum/);
    const dois = resumirObrigColunas({ proprio: { ncm_preenchido: "em_ajuste" }, comprado: { peso_preenchido: "aprovado" } }, undefined, ESC(["preco_venda_preenchido"], ["preco_atacado_preenchido"]));
    expect(dois).toContain("Próprios: NCM → Em ajuste, Preço para venda → sem permissão para ver valores");
    expect(dois).toContain("Comprados: Peso → Aprovado, Preço de atacado → sem permissão para ver valores");
  });
  it("controle: sem o 3º argumento (banner da Config da Loja e quem vê custo) nada muda", () => {
    expect(resumirObrigColunas({ proprio: { preco_venda_preenchido: "aprovado" }, comprado: {} })).toBe("Próprios: Preço para venda → Aprovado · Comprados: nenhum");
    expect(resumirObrigColunas(VAZIO)).toBe("Próprios: nenhum · Comprados: nenhum");
  });
});

describe("resumirObrigColunasDiferenca — banner de conflito: SÓ as entradas que diferem entre os 2 lados", () => {
  const seis = OBRIG_CAMPOS.slice(0, 6).map((c) => c.key);
  const rot = (k: string) => OBRIG_CAMPOS.find((c) => c.key === k)!.rotulo;
  const base = Object.fromEntries(seis.map((k) => [k, "aprovado"]));

  it("I-1: trocar o 6º campo configurado dá resumos DIFERENTES nos dois lados (e cada um cita só o campo que mudou)", () => {
    const meu = { proprio: base, comprado: {} };
    const dele = { proprio: { ...base, [seis[5]]: "stand_by" }, comprado: {} };
    const a = resumirObrigColunasDiferenca(meu, dele);
    const b = resumirObrigColunasDiferenca(dele, meu);
    expect(a).toBe(`Próprios: ${rot(seis[5])} → Aprovado`);
    expect(b).toBe(`Próprios: ${rot(seis[5])} → Stand by`);
    expect(a).not.toBe(b);
    for (const k of seis.slice(0, 5)) { expect(a).not.toContain(rot(k)); expect(b).not.toContain(rot(k)); } // o que é igual nos 2 lados fica de fora
  });
  it("campo que só um lado tem: o outro lado diz 'segue o kanban'", () => {
    const meu = { proprio: { ncm_preenchido: "em_ajuste" }, comprado: {} };
    expect(resumirObrigColunasDiferenca(meu, VAZIO)).toBe("Próprios: NCM → Em ajuste");
    expect(resumirObrigColunasDiferenca(VAZIO, meu)).toBe("Próprios: NCM → segue o kanban");
  });
  it("só entram os fluxos que diferem; usa o rótulo do quadro quando dado; lista todas as diferenças (sem '+N')", () => {
    const meu = { proprio: base, comprado: { peso_preenchido: "aprovado" } };
    const dele = { proprio: base, comprado: { peso_preenchido: "em_modelagem" } };
    expect(resumirObrigColunasDiferenca(meu, dele, (k) => k.toUpperCase())).toBe("Comprados: Peso → APROVADO");
    const muitas = Object.fromEntries(OBRIG_CAMPOS.slice(0, 10).map((c) => [c.key, "aprovado"]));
    const r = resumirObrigColunasDiferenca({ proprio: muitas, comprado: {} }, VAZIO)!;
    expect(r).not.toMatch(/\+\d/);
    expect(r.split(" → ")).toHaveLength(11); // 10 campos, nenhum cortado
  });
  it("sem diferença de verdade (só a ordem das chaves, ou chave que não é do catálogo): `undefined` — o banner cai no resumo genérico", () => {
    const a = { proprio: { ncm_preenchido: "a", peso_preenchido: "b" }, comprado: {} };
    const b = { proprio: { peso_preenchido: "b", ncm_preenchido: "a" }, comprado: {} };
    expect(resumirObrigColunasDiferenca(a, b)).toBeUndefined();
    expect(resumirObrigColunasDiferenca(a, { ...b, proprio: { ...b.proprio, inventado: "x" } })).toBeUndefined();
    expect(resumirObrigColunasDiferenca(null, undefined)).toBeUndefined();
  });
});

describe("Auditoria legível das 3 gravações do nível 1 e do nível 2", () => {
  it("rótulos das colunas da config e do campo da lista", () => {
    expect(CAMPO_LABEL.obrig_colunas).toBe("Campos obrigatórios (coluna de cada um)");
    expect(CAMPO_LABEL.obrig_exige_envio).toBe("Exigir também ao enviar (Explosão e PCP)");
    expect(CAMPO_LABEL.campos).toBe("Campos obrigatórios da loja");
  });
  it("valores: Sim/Não, mapa de colunas e lista de campos pelo NOME do campo", () => {
    expect(valLegivel("obrig_exige_envio", true, {})).toBe("Sim");
    expect(valLegivel("obrig_exige_envio", false, {})).toBe("Não");
    expect(valLegivel("obrig_colunas", { proprio: { ncm_preenchido: "em_ajuste" }, comprado: {} }, {})).toBe("Próprios: NCM → Em ajuste · Comprados: nenhum");
    expect(valLegivel("campos", ["ncm_preenchido", "peso_preenchido"], {})).toBe("NCM, Peso");
    expect(valLegivel("campos", [], {})).toBe("—");
    expect(valLegivel("campos", ["ncm_preenchido", "inventado"], {})).toBe("NCM, inventado");
  });
  it("valor ESCONDIDO pelo banco continua escondido (nunca vira lista)", () => {
    expect(valLegivel("obrig_colunas", { de: null, para: null, oculto: true }, {})).toBe("sem permissão para ver valores");
  });
  describe("entrada `preco_*` escondida DENTRO do mapa (998800): o mapa aparece e só a entrada diz que falta permissão", () => {
    // a marca EXATA que o banco deixa (`_auditoria_dados_mascarados`)
    const OC = { de: null, para: null, oculto: true };
    const ESCONDIDO = "Preço para venda → sem permissão para ver valores";
    it("só `preco_venda_preenchido` escondido: o texto cita o campo e a falta de permissão — não 'nenhum' nem o campo inteiro escondido", () => {
      const r = valLegivel("obrig_colunas", { proprio: { preco_venda_preenchido: OC }, comprado: {} }, {});
      expect(r).toBe(`Próprios: ${ESCONDIDO} · Comprados: nenhum`);
    });
    it("as entradas visíveis ficam (NCM → coluna) e as escondidas dos 2 fluxos aparecem, cada uma no seu lugar", () => {
      const r = valLegivel("obrig_colunas", { proprio: { ncm_preenchido: "aprovado", preco_venda_preenchido: OC, preco_anterior_preenchido: OC }, comprado: { peso_preenchido: "em_ajuste", preco_atacado_preenchido: OC } }, {});
      expect(r).toBe(
        "Próprios: NCM → Aprovado, Preço para venda → sem permissão para ver valores, Preço anterior → sem permissão para ver valores"
        + " · Comprados: Peso → Em ajuste, Preço de atacado → sem permissão para ver valores",
      );
    });
    it("controle: quem VÊ custo recebe a coluna crua e a vê (nenhum aviso de permissão)", () => {
      const r = valLegivel("obrig_colunas", { proprio: { ncm_preenchido: "aprovado", preco_venda_preenchido: "aprovado" }, comprado: {} }, {});
      expect(r).toBe("Próprios: NCM → Aprovado, Preço para venda → Aprovado · Comprados: nenhum");
      expect(r).not.toContain(TEXTO_VALOR_OCULTO);
    });
    it("falha FECHADO: marca em outro lugar que não é uma entrada do catálogo (o fluxo inteiro, chave inventada, mais fundo) esconde o campo todo", () => {
      const fora = [
        { proprio: OC, comprado: {} },
        { proprio: { preco_venda_preenchido: OC, inventada: OC }, comprado: {} },
        { proprio: { preco_venda_preenchido: OC, ncm_preenchido: { aninhado: OC } }, comprado: {} },
        { proprio: { preco_venda_preenchido: OC }, comprado: {}, extra: OC },
      ];
      for (const v of fora) expect(valLegivel("obrig_colunas", v, {}), JSON.stringify(v)).toBe(TEXTO_VALOR_OCULTO);
    });
    it("o valor INTEIRO escondido (antes da 998800) segue escondido, e a marca em outro campo não vira mapa", () => {
      expect(valLegivel("obrig_colunas", OC, {})).toBe(TEXTO_VALOR_OCULTO);
      expect(valLegivel("campos", { proprio: { preco_venda_preenchido: OC } }, {})).toBe(TEXTO_VALOR_OCULTO);
    });
    it("pelo caminho real da Auditoria (`paresDaLinha`): de e para trazem a entrada escondida e NÃO saem iguais nem 'sem mudança' quando outra entrada mudou", () => {
      const de = { proprio: { preco_venda_preenchido: OC }, comprado: {} };
      const para = { proprio: { ncm_preenchido: "aprovado", preco_venda_preenchido: OC }, comprado: {} };
      const [par] = paresDaLinha({ dados: { obrig_colunas: lerDado({ de, para }) } }, { nomes: {}, fuso: "America/Sao_Paulo" });
      expect(par.oculto).toBe(false); // o resumo aparece; o aviso da linha ("Alguns valores desta linha estão escondidos") continua pelo `oculto` da linha
      expect(par.de).toBe(`Próprios: ${ESCONDIDO} · Comprados: nenhum`);
      expect(par.para).toBe(`Próprios: NCM → Aprovado, ${ESCONDIDO} · Comprados: nenhum`);
      expect(par.de).not.toBe(par.para);
    });
    it("a entrada escondida dos DOIS lados (e a mesma coluna visível) segue dizendo que falta permissão nos dois: nunca 'nenhum' em silêncio", () => {
      const lado = { proprio: { ncm_preenchido: "aprovado", preco_venda_preenchido: OC }, comprado: {} };
      const [par] = paresDaLinha({ dados: { obrig_colunas: lerDado({ de: lado, para: lado }) } }, { nomes: {}, fuso: "America/Sao_Paulo" });
      for (const t of [par.de, par.para]) {
        expect(t).toContain(ESCONDIDO);
        expect(t).not.toContain("nenhum · Comprados: nenhum");
      }
    });
    it("a gravação que só criou o mapa (sem `de`): o valor solto também mostra a entrada escondida", () => {
      const [par] = paresDaLinha({ dados: { obrig_colunas: lerDado({ proprio: { preco_venda_preenchido: OC }, comprado: {} }) } }, { nomes: {}, fuso: "America/Sao_Paulo" });
      expect(par.de).toBeNull();
      expect(par.para).toBe(`Próprios: ${ESCONDIDO} · Comprados: nenhum`);
    });
  });
  it("a tabela do nível 1 ganha nome em português na entidade e na descrição", () => {
    expect(nomeDaEntidade("tenant_config_obrig_permitidos", null)).toBe("Campos obrigatórios da loja");
    expect(descricaoLegivel("Editou tenant_config_obrig_permitidos")).toBe("Editou Campos obrigatórios da loja");
    expect(nomeDaEntidade("Configuração da Loja", "tenant_config")).toBe("Configuração da Loja");
  });
});
