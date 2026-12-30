// Tarefa 9 do Deploy F (CQ do PCP) — regra PURA `src/lib/cq-pcp.ts` (sem React, sem Supabase).
// Plano: docs/superpowers/plans/2026-12-28-cq-pcp.md (Tarefa 9). O servidor (`_salvar_cq_pcp_core`, migration 20261231999900) é a
// autoridade: aqui só se confere que a regra do navegador diz o MESMO que ele (limites de cm, rótulo repetido, chave, acessório).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  CQ_PCP_CONFIRMAR_SEM_MEDIDA,
  CQ_PCP_LIMITES,
  CQ_PCP_LINHAS_PADRAO,
  CQ_PCP_SEM_TECIDO,
  CQ_PCP_TAM_UN,
  agrupar,
  chavesComRotuloRepetido,
  colunasDoSheet,
  comLinhasPadrao,
  limitesDoEnvio,
  entraNoCqPcp,
  familiaDaOrigem,
  filtrar,
  linhasIniciais,
  novaLinhaManual,
  paraRpc,
  parseCm,
  podeConfirmar,
  proporcaoLegivel,
  proporcaoPorColuna,
  temAlgumaMedida,
  type CqPcpConfig,
  type CqPcpItem,
  type CqPcpLinha,
} from "@/lib/cq-pcp";

const CHAVE_VALIDA = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const CHAVES_PADRAO = ["ombro_a_ombro", "busto", "cintura", "quadril", "comprimento_total"];

const CFG_FABRICA: CqPcpConfig = { cq_pcp_pp: true, cq_pcp_pa: true, cq_pcp_pi: true, cq_pcp_acessorios: false };
const CAD_LIBERADO = { controle_qualidade: [{ status: "confirmado", status_pos: "pendente" }], producao_terceirizados: [] };

const linha = (chave: string, rotulo: string, medidas: { tam: string; cm: number }[] = [], manual = false): CqPcpLinha => ({ chave, rotulo, manual, medidas });

describe("constantes", () => {
  it("as 5 linhas padrão, na ordem, com chave e rótulo canônicos", () => {
    expect(CQ_PCP_LINHAS_PADRAO.map((l) => l.chave)).toEqual(CHAVES_PADRAO);
    expect(CQ_PCP_LINHAS_PADRAO.map((l) => l.rotulo)).toEqual(["OMBRO A OMBRO", "BUSTO", "CINTURA", "QUADRIL", "COMPRIMENTO TOTAL"]);
  });
  it("UN e o rótulo do grupo sem tecido", () => {
    expect(CQ_PCP_TAM_UN).toBe("UN");
    expect(CQ_PCP_SEM_TECIDO).toBe("Sem tecido");
  });
  it("Confirmar sem nenhuma medida é RECUSADO (decisão do dono; o servidor recusa com cq_pcp_sem_medida)", () => {
    expect(CQ_PCP_CONFIRMAR_SEM_MEDIDA).toBe("recusado");
  });
  it("anti-drift com o servidor: as 5 chaves/rótulos e o teto de 9999 estão na migration", () => {
    const sql = readFileSync("supabase/migrations/20261231999900_cq_pcp_config_e_medidas.sql", "utf8");
    for (const l of CQ_PCP_LINHAS_PADRAO) expect(sql).toContain(`WHEN '${l.chave}' THEN '${l.rotulo}'`);
    expect(sql).toContain("v_cm_val > 9999");
    expect(sql).toContain("scale(v_cm_val) > 2");
  });
});

describe("parseCm", () => {
  it("vazio → null (célula sem medida)", () => {
    expect(parseCm("")).toBeNull();
    expect(parseCm("   ")).toBeNull();
    expect(parseCm("\t")).toBeNull();
  });
  it.each([
    ["38,5", 38.5],
    ["38.5", 38.5],
    ["38.50", 38.5],
    ["38,50", 38.5],
    ["0", 0],
    ["0,00", 0],
    ["9999", 9999],
    ["9999,00", 9999],
    [" 38,5 ", 38.5],
    ["40", 40],
    ["00038", 38],
    ["12,3", 12.3],
    ["12,34", 12.34],
    // Ajuste da prévia (dono, 29/dez): aceita "." OU "," como decimal e entende o ponto de milhar da forma BR. Com vírgula, ela é a decimal e os pontos antes dela são milhar; sem vírgula,
    // UM ponto + 1 ou 2 dígitos é decimal e ponto + exatamente 3 dígitos é milhar.
    ["92.5", 92.5],
    ["92.50", 92.5],
    ["1.234,5", 1234.5],
    ["1.234,50", 1234.5],
    ["1.234", 1234],
    ["9.999", 9999],
    ["9.999,00", 9999],
    ["1234,5", 1234.5],
    ["1234.5", 1234.5],
    ["0.5", 0.5],
    ["0,12", 0.12],
    ["0.12", 0.12],
    [" 1.234,5 ", 1234.5],
  ])("%j → %j", (texto, esperado) => {
    expect(parseCm(texto)).toBe(esperado);
  });
  it.each([
    "abc", "-1", "-0", "10000", "9999,01", "1,234", "12,345", "1.2.3", "1.234.5", "1.23,5", "1.234,567", "1,234.5", "1.234,5,6", "1,2,3", "1e3", "+5", ".5", "5.", "5,", "38 5", "NaN", "Infinity", "٣٨", "1,5cm",
    "10.000", "0.123", "01.234", "12.34.567", "1..234", "1.2345", "9.999,01", "92.500",
  ])(
    "%j → 'invalido'",
    (texto) => {
      expect(parseCm(texto)).toBe("invalido");
    },
  );
});

describe("familiaDaOrigem", () => {
  it("interno → pp, revenda → pa, importado → pi; ausente/desconhecida → pp", () => {
    expect(familiaDaOrigem("interno")).toBe("pp");
    expect(familiaDaOrigem("revenda")).toBe("pa");
    expect(familiaDaOrigem("importado")).toBe("pi");
    expect(familiaDaOrigem(null)).toBe("pp");
    expect(familiaDaOrigem(undefined)).toBe("pp");
    expect(familiaDaOrigem("")).toBe("pp");
    expect(familiaDaOrigem("outra")).toBe("pp");
  });
});

describe("entraNoCqPcp", () => {
  const base = { origem: "interno", grupoNome: "Vestuário", cad: [CAD_LIBERADO] };

  it("só com cqLiberado; PP usa cq_pcp_pp, revenda cq_pcp_pa, importado cq_pcp_pi", () => {
    expect(entraNoCqPcp(base, CFG_FABRICA)).toBe(true);
    expect(entraNoCqPcp({ ...base, origem: "interno" }, { ...CFG_FABRICA, cq_pcp_pp: false })).toBe(false);
    expect(entraNoCqPcp({ ...base, origem: "interno" }, { ...CFG_FABRICA, cq_pcp_pa: false, cq_pcp_pi: false })).toBe(true);
    expect(entraNoCqPcp({ ...base, origem: "revenda" }, CFG_FABRICA)).toBe(true);
    expect(entraNoCqPcp({ ...base, origem: "revenda" }, { ...CFG_FABRICA, cq_pcp_pa: false })).toBe(false);
    expect(entraNoCqPcp({ ...base, origem: "revenda" }, { ...CFG_FABRICA, cq_pcp_pp: false, cq_pcp_pi: false })).toBe(true);
    expect(entraNoCqPcp({ ...base, origem: "importado" }, CFG_FABRICA)).toBe(true);
    expect(entraNoCqPcp({ ...base, origem: "importado" }, { ...CFG_FABRICA, cq_pcp_pi: false })).toBe(false);
    expect(entraNoCqPcp({ ...base, origem: "importado" }, { ...CFG_FABRICA, cq_pcp_pp: false, cq_pcp_pa: false })).toBe(true);
  });

  it("o CAD chega como LISTA (embed de modelos) ou como objeto: as duas formas valem", () => {
    expect(entraNoCqPcp({ ...base, cad: [CAD_LIBERADO] }, CFG_FABRICA)).toBe(true);
    expect(entraNoCqPcp({ ...base, cad: CAD_LIBERADO }, CFG_FABRICA)).toBe(true);
  });

  it("sem Expedição liberada fica fora: sem CAD, lista vazia, CQ pendente, serviço pós-costura sem o Pós confirmado", () => {
    expect(entraNoCqPcp({ ...base, cad: null }, CFG_FABRICA)).toBe(false);
    expect(entraNoCqPcp({ ...base, cad: undefined }, CFG_FABRICA)).toBe(false);
    expect(entraNoCqPcp({ ...base, cad: [] }, CFG_FABRICA)).toBe(false);
    expect(entraNoCqPcp({ ...base, cad: [{ controle_qualidade: [{ status: "pendente" }] }] }, CFG_FABRICA)).toBe(false);
    expect(entraNoCqPcp({ ...base, cad: [{ controle_qualidade: [] }] }, CFG_FABRICA)).toBe(false);
    const comPos = (statusPos: string) => ({
      controle_qualidade: [{ status: "confirmado", status_pos: statusPos }],
      producao_terceirizados: [{ ativo: true, categorias_terceirizado: { etapa: "pos_costura" } }],
    });
    expect(entraNoCqPcp({ ...base, cad: [comPos("pendente")] }, CFG_FABRICA)).toBe(false);
    expect(entraNoCqPcp({ ...base, cad: [comPos("confirmado")] }, CFG_FABRICA)).toBe(true);
  });
});

describe("entraNoCqPcp_acessorios", () => {
  const acessorio = { origem: "interno", grupoNome: "Acessórios", cad: [CAD_LIBERADO] };

  it("grupo Acessórios exige cq_pcp_acessorios E o interruptor da família; padrão de fábrica (acessorios false) → fora", () => {
    expect(entraNoCqPcp(acessorio, CFG_FABRICA)).toBe(false);
    expect(entraNoCqPcp(acessorio, { ...CFG_FABRICA, cq_pcp_acessorios: true })).toBe(true);
    expect(entraNoCqPcp(acessorio, { ...CFG_FABRICA, cq_pcp_acessorios: true, cq_pcp_pp: false })).toBe(false);
    expect(entraNoCqPcp({ ...acessorio, origem: "revenda" }, { ...CFG_FABRICA, cq_pcp_acessorios: true })).toBe(true);
    expect(entraNoCqPcp({ ...acessorio, origem: "revenda" }, { ...CFG_FABRICA, cq_pcp_acessorios: true, cq_pcp_pa: false })).toBe(false);
    expect(entraNoCqPcp({ ...acessorio, origem: "importado" }, { ...CFG_FABRICA, cq_pcp_acessorios: true, cq_pcp_pi: false })).toBe(false);
  });

  it("acessório = o grupo da categoria PRINCIPAL (mesma regra do servidor: sem acento, minúsculo, contém 'acessor')", () => {
    const cfg = { ...CFG_FABRICA, cq_pcp_acessorios: false };
    for (const nome of ["Acessórios", "ACESSORIOS", "Acessório de couro", "acessorios"]) {
      expect(entraNoCqPcp({ ...acessorio, grupoNome: nome }, cfg)).toBe(false);
    }
    expect(entraNoCqPcp({ ...acessorio, grupoNome: "Calçados" }, cfg)).toBe(true);
  });

  it("produto sem categoria principal (grupoNome null/vazio) é ROUPA: não precisa do interruptor de acessórios", () => {
    expect(entraNoCqPcp({ ...acessorio, grupoNome: null }, CFG_FABRICA)).toBe(true);
    expect(entraNoCqPcp({ ...acessorio, grupoNome: "" }, CFG_FABRICA)).toBe(true);
  });

  it("acessório ligado mas sem Expedição liberada continua fora", () => {
    expect(entraNoCqPcp({ ...acessorio, cad: [] }, { ...CFG_FABRICA, cq_pcp_acessorios: true })).toBe(false);
  });
});

describe("linhasIniciais", () => {
  it("não-acessório = as 5 padrão nessa ordem, manual false, medidas []; acessório = []", () => {
    const l = linhasIniciais(false);
    expect(l.map((x) => x.chave)).toEqual(CHAVES_PADRAO);
    expect(l.map((x) => x.rotulo)).toEqual(CQ_PCP_LINHAS_PADRAO.map((x) => x.rotulo));
    expect(l.every((x) => x.manual === false && Array.isArray(x.medidas) && x.medidas.length === 0)).toBe(true);
    expect(linhasIniciais(true)).toEqual([]);
  });
  it("devolve objetos e listas NOVOS a cada chamada (a tela edita sem sujar a próxima)", () => {
    const a = linhasIniciais(false);
    const b = linhasIniciais(false);
    expect(a).not.toBe(b);
    expect(a[0]).not.toBe(b[0]);
    expect(a[0].medidas).not.toBe(b[0].medidas);
    a[0].medidas.push({ tam: "36", cm: 1 });
    expect(linhasIniciais(false)[0].medidas).toEqual([]);
  });
});

describe("novaLinhaManual", () => {
  const padrao = () => linhasIniciais(false);

  it("'Cós' → chave 'm-cos', manual, sem medidas, rótulo como digitado (aparado)", () => {
    expect(novaLinhaManual("Cós", padrao())).toEqual({ chave: "m-cos", rotulo: "Cós", manual: true, medidas: [] });
    expect(novaLinhaManual("  Cós  ", padrao()).rotulo).toBe("Cós");
  });

  it("chave repetida com rótulo DIFERENTE ('Cós' e 'Cos' têm o mesmo slug) → sufixo -2, -3…", () => {
    const a = novaLinhaManual("Cós", padrao());
    expect(a.chave).toBe("m-cos");
    const b = novaLinhaManual("Cos", [...padrao(), a]);
    expect(b.chave).toBe("m-cos-2");
    const c = novaLinhaManual("Cos?", [...padrao(), a, b]);
    expect(c.chave).toBe("m-cos-3");
  });

  it("nome vazio ou só espaço (inclusive tab, NBSP e NEL) → erro em português", () => {
    for (const v of ["", "   ", "\t", "\u00a0", "\u0085", " \u3000 "]) {
      expect(() => novaLinhaManual(v, padrao())).toThrow("Digite o nome da linha.");
    }
  });

  it("nunca gera a chave de uma das 5 padrão, nem a chave de qualquer linha existente", () => {
    // Acessório não tem as 5 linhas: 'Busto' é um nome válido, mas a chave é 'm-busto', nunca 'busto'.
    const l = novaLinhaManual("Busto", []);
    expect(l.chave).toBe("m-busto");
    expect(CHAVES_PADRAO).not.toContain(l.chave);
    const existentes = [...padrao(), linha("m-gola", "Gola A", [], true)];
    const g = novaLinhaManual("Gola-A", existentes);
    expect(existentes.map((x) => x.chave)).not.toContain(g.chave);
    expect(g.chave).toBe("m-gola-a");
    expect(novaLinhaManual("Gola", [...existentes, g, linha("m-gola", "Outra", [], true)]).chave).toBe("m-gola-2");
  });

  it("rótulo que repete o de QUALQUER linha existente (sem maiúscula, espaços aparados e juntos) → erro", () => {
    const erro = "Já existe uma linha com esse nome.";
    // contra as 5 padrão
    expect(() => novaLinhaManual("busto", padrao())).toThrow(erro);
    expect(() => novaLinhaManual("BUSTO", padrao())).toThrow(erro);
    expect(() => novaLinhaManual("Ombro a Ombro", padrao())).toThrow(erro);
    expect(() => novaLinhaManual("comprimento   total", padrao())).toThrow(erro);
    // contra outra manual
    const manual = linha("m-cos", "Cós", [], true);
    expect(() => novaLinhaManual("  Cós  ", [...padrao(), linha("m-x", "cós", [], true)])).toThrow(erro);
    expect(() => novaLinhaManual("CÓS", [...padrao(), manual])).toThrow(erro);
    // qualquer espaço Unicode: tab, NBSP, NEL, espaço largo, ideográfico
    expect(() => novaLinhaManual("ombro\ta\u00a0ombro", padrao())).toThrow(erro);
    expect(() => novaLinhaManual("\u0085quadril\u3000", padrao())).toThrow(erro);
    expect(() => novaLinhaManual("comprimento\u2003\u2009total", padrao())).toThrow(erro);
    expect(() => novaLinhaManual("Cós", [...padrao(), linha("m-y", "C\u00f3s\u00a0", [], true)])).toThrow(erro);
  });

  it("acento NÃO iguala rótulo (o servidor só tira maiúscula e espaço): 'Cos' ao lado de 'Cós' é aceito", () => {
    expect(() => novaLinhaManual("Cos", [...padrao(), linha("m-cos", "Cós", [], true)])).not.toThrow();
  });

  it("no acessório (sem as 5 padrão) o nome 'Busto' é livre; só repete contra outra manual", () => {
    expect(() => novaLinhaManual("Busto", [])).not.toThrow();
    expect(() => novaLinhaManual("busto", [linha("m-busto", "Busto", [], true)])).toThrow("Já existe uma linha com esse nome.");
  });

  it("a chave tem no máximo 80 caracteres e segue ^[a-z0-9][a-z0-9_-]{0,79}$ (rótulo vai a 120), inclusive com sufixo", () => {
    const longo = "a".repeat(119);
    const a = novaLinhaManual(`${longo}b`, padrao());
    const b = novaLinhaManual(`${longo}c`, [...padrao(), a]);
    expect(a.chave).toMatch(CHAVE_VALIDA);
    expect(b.chave).toMatch(CHAVE_VALIDA);
    expect(a.chave.length).toBeLessThanOrEqual(80);
    expect(b.chave.length).toBeLessThanOrEqual(80);
    expect(b.chave).not.toBe(a.chave);
    expect(b.chave.endsWith("-2")).toBe(true);
    expect(a.chave.startsWith("m-")).toBe(true);
  });

  it("rótulo com mais de 120 caracteres → erro (o servidor recusa)", () => {
    expect(() => novaLinhaManual("a".repeat(121), padrao())).toThrow("O nome da linha pode ter no máximo 120 caracteres.");
    expect(() => novaLinhaManual("a".repeat(120), padrao())).not.toThrow();
  });

  it("nome sem nenhuma letra ou número (só símbolo/emoji) ganha uma chave de reserva válida e única", () => {
    const a = novaLinhaManual("★★★", padrao());
    expect(a.chave).toBe("m-linha");
    const b = novaLinhaManual("☆☆", [...padrao(), a]);
    expect(b.chave).toBe("m-linha-2");
    expect(b.chave).toMatch(CHAVE_VALIDA);
  });

  it("slug: sem acento, minúsculo, símbolos viram '-' sem sobrar '-' nas pontas", () => {
    expect(novaLinhaManual("  Barra / Punho (Ç) ", padrao()).chave).toBe("m-barra-punho-c");
    expect(novaLinhaManual("Altura 2º bolso", padrao()).chave).toBe("m-altura-2-bolso");
  });
});

describe("colunasDoSheet", () => {
  it("acessório sem medida fora de 'UN' → ['UN']; senão as visíveis na ordem recebida", () => {
    expect(colunasDoSheet(["34|PPP", "36|PP"], [], true)).toEqual(["UN"]);
    expect(colunasDoSheet(["34|PPP"], [linha("m-x", "X", [{ tam: "UN", cm: 5 }], true)], true)).toEqual(["UN"]);
    expect(colunasDoSheet(["36|P", "38|M", "34|PP"], [], false)).toEqual(["36|P", "38|M", "34|PP"]);
    expect(colunasDoSheet([], [], false)).toEqual([]);
  });

  it("acessório com medida salva em outro tamanho ('38', produto que mudou de grupo) → ['UN','38']; paraRpc mantém essa medida", () => {
    const linhas = [
      linha("busto", "BUSTO", [{ tam: "38", cm: 90 }, { tam: "UN", cm: 1 }]),
      linha("m-x", "X", [{ tam: "40", cm: 0 }, { tam: "38", cm: 2 }, { tam: "42", cm: Number.NaN }], true),
    ];
    expect(colunasDoSheet(["34|PPP"], linhas, true)).toEqual(["UN", "38", "40"]);
    expect(colunasDoSheet([], [linha("busto", "BUSTO", [{ tam: "38", cm: 90 }])], true)).toEqual(["UN", "38"]);
    expect(paraRpc(linhas)[0].medidas).toEqual([{ tam: "38", cm: 90 }, { tam: "UN", cm: 1 }]);
  });

  it("tam_salvo_fora_da_grade_continua_visivel: medida em '50' e visíveis ['36','38'] → ['36','38','50']; paraRpc mantém a medida de '50'", () => {
    const linhas = [linha("busto", "BUSTO", [{ tam: "36", cm: 90 }, { tam: "50", cm: 120 }])];
    expect(colunasDoSheet(["36", "38"], linhas, false)).toEqual(["36", "38", "50"]);
    expect(paraRpc(linhas)[0].medidas).toEqual([{ tam: "36", cm: 90 }, { tam: "50", cm: 120 }]);
  });

  it("tamanhos fora da grade entram uma vez só, na ordem em que aparecem nas linhas; medida sem cm não abre coluna", () => {
    const linhas = [
      linha("busto", "BUSTO", [{ tam: "52", cm: 1 }, { tam: "50", cm: 0 }]),
      linha("cintura", "CINTURA", [{ tam: "50", cm: 2 }, { tam: "54", cm: Number.NaN }, { tam: "56", cm: null as unknown as number }]),
    ];
    expect(colunasDoSheet(["36"], linhas, false)).toEqual(["36", "52", "50"]);
  });

  it("não repete coluna visível e ignora duplicata nas visíveis", () => {
    const linhas = [linha("busto", "BUSTO", [{ tam: "36", cm: 90 }])];
    expect(colunasDoSheet(["36", "36", "38"], linhas, false)).toEqual(["36", "38"]);
  });
});

describe("proporcaoLegivel", () => {
  it("acessório → 'UN'", () => {
    expect(proporcaoLegivel({ "36|P": 1 }, "numero", true)).toBe("UN");
    expect(proporcaoLegivel(null, null, true)).toBe("UN");
  });

  it("tipo número mostra 36/38/40; tipo letra mostra P/M/G (mesma proporção, o lado muda)", () => {
    const prop = { "36|P": 1, "38|M": 2, "40|G": 1 };
    expect(proporcaoLegivel(prop, "numero", false)).toBe("36:1 · 38:2 · 40:1");
    expect(proporcaoLegivel(prop, "letra", false)).toBe("P:1 · M:2 · G:1");
  });

  it("não depende da ordem das chaves do jsonb (volta ordenada por tamanho, não pela grade)", () => {
    const embaralhada = { "40|G": 1, "36|P": 1, "38|M": 2 };
    expect(proporcaoLegivel(embaralhada, "letra", false)).toBe("P:1 · M:2 · G:1");
    expect(proporcaoLegivel(embaralhada, "numero", false)).toBe("36:1 · 38:2 · 40:1");
    expect(proporcaoLegivel({ "44|GG": 1, "34|PPP": 1, "42|G": 3, "36|PP": 2 }, "letra", false)).toBe("PPP:1 · PP:2 · G:3 · GG:1");
  });

  it("chave só-letra ou só-número (legado/solto): números primeiro, depois letras na ordem PPP…GG", () => {
    expect(proporcaoLegivel({ GG: 1, M: 2, P: 1, G: 3 }, "letra", false)).toBe("P:1 · M:2 · G:3 · GG:1");
    expect(proporcaoLegivel({ "44": 1, "36": 1, "40": 2, M: 1, P: 1 }, "numero", false)).toBe("36:1 · 40:2 · 44:1 · P:1 · M:1");
  });

  it("com a grade da loja (4º argumento) a ordem é a da grade", () => {
    const prop = { "36|P": 1, "38|M": 2, "40|G": 1 };
    expect(proporcaoLegivel(prop, "letra", false, ["40|G", "38|M", "36|P"])).toBe("G:1 · M:2 · P:1");
    // chave fora da grade vai depois, na ordem de tamanho
    expect(proporcaoLegivel(prop, "letra", false, ["38|M"])).toBe("M:2 · P:1 · G:1");
  });

  it("tamanho_tipo vazio/desconhecido = letra (como o resto do sistema)", () => {
    expect(proporcaoLegivel({ "36|P": 1 }, null, false)).toBe("P:1");
    expect(proporcaoLegivel({ "36|P": 1 }, "qualquer", false)).toBe("P:1");
  });

  it("peso 0, negativo ou que não é número fica de fora; sem nenhum peso → '—'", () => {
    expect(proporcaoLegivel({ "36|P": 1, "38|M": 0, "40|G": -1, "42|GG": "x", "44|XG": Number.NaN }, "letra", false)).toBe("P:1");
    expect(proporcaoLegivel({ "36|P": 0 }, "letra", false)).toBe("—");
    expect(proporcaoLegivel({}, "letra", false)).toBe("—");
    for (const v of [null, undefined, "", "abc", 3, [], [1, 2]]) expect(proporcaoLegivel(v, "letra", false)).toBe("—");
  });

  it("peso em texto numérico (jsonb que veio como string) conta; fracionário aparece como está", () => {
    expect(proporcaoLegivel({ "36|P": "2", "38|M": 1.5 }, "letra", false)).toBe("P:2 · M:1.5");
  });

  it("duas chaves que mostram o mesmo rótulo aparecem uma vez só", () => {
    expect(proporcaoLegivel({ "36|P": 1, P: 2 }, "letra", false)).toBe("P:1");
  });
});

describe("proporcaoPorColuna", () => {
  const COLS = ["36|P", "38|M", "40|G"];

  it("mapa normal: o peso de cada coluna pela chave cheia", () => {
    expect(proporcaoPorColuna({ "36|P": 1, "38|M": 2, "40|G": 1 }, COLS)).toEqual({ "36|P": 1, "38|M": 2, "40|G": 1 });
  });

  it("coluna sem peso (ausente, 0, negativo, texto não numérico, NaN) não entra no mapa", () => {
    expect(proporcaoPorColuna({ "36|P": 1, "38|M": 0, "40|G": -1 }, COLS)).toEqual({ "36|P": 1 });
    expect(proporcaoPorColuna({ "36|P": "x", "38|M": Number.NaN }, COLS)).toEqual({});
    expect(proporcaoPorColuna({ "36|P": 2 }, ["36|P", "42|GG"])).toEqual({ "36|P": 2 });
  });

  it("chave da proporção que não é coluna fica de fora (só o que a tabela mostra)", () => {
    expect(proporcaoPorColuna({ "36|P": 1, "44|XG": 3 }, COLS)).toEqual({ "36|P": 1 });
  });

  it("a conta é por chave CHEIA: 'P' solto não vale pela coluna '36|P'", () => {
    expect(proporcaoPorColuna({ P: 2 }, ["36|P"])).toEqual({});
    expect(proporcaoPorColuna({ "36|P": 1, P: 2 }, ["36|P", "P"])).toEqual({ "36|P": 1, P: 2 });
  });

  it("mesmo peso de proporcaoLegivel: texto numérico conta e fracionário vai com 2 casas", () => {
    expect(proporcaoPorColuna({ "36|P": "2", "38|M": 1.5, "40|G": 1.234 }, COLS)).toEqual({ "36|P": 2, "38|M": 1.5, "40|G": 1.23 });
  });

  it("proporcoes nulo, indefinido, array ou que não é objeto = {}", () => {
    for (const v of [null, undefined, "", "abc", 3, true, [], [1, 2]]) expect(proporcaoPorColuna(v, COLS)).toEqual({});
  });

  it("sem colunas = {}; coluna repetida não duplica; chave herdada do protótipo não conta", () => {
    expect(proporcaoPorColuna({ "36|P": 1 }, [])).toEqual({});
    expect(proporcaoPorColuna({ "36|P": 1 }, ["36|P", "36|P"])).toEqual({ "36|P": 1 });
    expect(proporcaoPorColuna({}, ["toString", "constructor", "__proto__"])).toEqual({});
  });
});

describe("paraRpc", () => {
  it("tira medida sem cm; mantém linha sem medida; cm = 0 é medida", () => {
    const entrada = [
      linha("busto", "BUSTO", [
        { tam: "36", cm: 90 },
        { tam: "38", cm: null as unknown as number },
        { tam: "40", cm: undefined as unknown as number },
        { tam: "42", cm: Number.NaN },
        { tam: "44", cm: 0 },
      ]),
      linha("cintura", "CINTURA", []),
    ];
    expect(paraRpc(entrada)).toEqual([
      { chave: "busto", rotulo: "BUSTO", manual: false, medidas: [{ tam: "36", cm: 90 }, { tam: "44", cm: 0 }] },
      { chave: "cintura", rotulo: "CINTURA", manual: false, medidas: [] },
    ]);
  });

  it("só as 4 chaves por linha e 2 por medida (o servidor recusa chave extra)", () => {
    const suja = [
      { chave: "m-cos", rotulo: "Cós", manual: true, extra: 1, medidas: [{ tam: "36", cm: 5, x: "y", cor: "azul" }] },
    ] as unknown as CqPcpLinha[];
    const [l] = paraRpc(suja);
    expect(Object.keys(l).sort()).toEqual(["chave", "manual", "medidas", "rotulo"]);
    expect(Object.keys(l.medidas[0]).sort()).toEqual(["cm", "tam"]);
  });

  it("apara o rótulo com o mesmo critério de espaço do servidor (tab, NBSP, NEL, espaço largo)", () => {
    const [l] = paraRpc([linha("m-cos", " \t\u00a0Cós\u0085\u3000 ", [], true)]);
    expect(l.rotulo).toBe("Cós");
    // espaço de dentro não é mexido
    expect(paraRpc([linha("m-a", "Altura  do bolso", [], true)])[0].rotulo).toBe("Altura  do bolso");
  });

  it("não mexe na entrada (a tela segue editando o mesmo estado)", () => {
    const entrada = [linha("busto", "BUSTO", [{ tam: "36", cm: 90 }, { tam: "38", cm: Number.NaN }])];
    const copia = JSON.parse(JSON.stringify(entrada));
    const saida = paraRpc(entrada);
    expect(JSON.parse(JSON.stringify(entrada))).toEqual(copia);
    expect(saida[0]).not.toBe(entrada[0]);
    expect(saida[0].medidas).not.toBe(entrada[0].medidas);
  });
});

describe("temAlgumaMedida / podeConfirmar", () => {
  const vazias = linhasIniciais(false);
  const comUma = linhasIniciais(false).map((l, i) => (i === 1 ? { ...l, medidas: [{ tam: "36", cm: 90 }] } : l));

  it("temAlgumaMedida: lista vazia e linhas sem medida → false; uma medida em qualquer linha → true; cm = 0 CONTA (igual ao servidor)", () => {
    expect(temAlgumaMedida([])).toBe(false);
    expect(temAlgumaMedida(vazias)).toBe(false);
    expect(temAlgumaMedida(comUma)).toBe(true);
    expect(temAlgumaMedida([linha("busto", "BUSTO", [{ tam: "36", cm: 0 }])])).toBe(true);
    expect(temAlgumaMedida([linha("busto", "BUSTO", [{ tam: "36", cm: Number.NaN }, { tam: "38", cm: null as unknown as number }])])).toBe(false);
  });

  it("podeConfirmar sem argumento usa a regra do dono (recusado): sem medida → false; com 1 medida → true", () => {
    expect(podeConfirmar([])).toBe(false);
    expect(podeConfirmar(vazias)).toBe(false);
    expect(podeConfirmar(comUma)).toBe(true);
    expect(podeConfirmar([linha("busto", "BUSTO", [{ tam: "36", cm: 0 }])])).toBe(true);
  });

  it("podeConfirmar: 'permitido' → sempre true; 'recusado' → só com temAlgumaMedida", () => {
    expect(podeConfirmar([], "permitido")).toBe(true);
    expect(podeConfirmar(vazias, "permitido")).toBe(true);
    expect(podeConfirmar(comUma, "permitido")).toBe(true);
    expect(podeConfirmar([], "recusado")).toBe(false);
    expect(podeConfirmar(vazias, "recusado")).toBe(false);
    expect(podeConfirmar(comUma, "recusado")).toBe(true);
  });
});

function item(over: Partial<CqPcpItem> & { modeloId: string }): CqPcpItem {
  return {
    ref: null, versao: null, nome: "Peça", origem: "interno", colecao: null, subcolecao: null, lancamento: null,
    categoria: null, subcategoria: null, grupoNome: null, tecido: null, status: "pendente", registro: null,
    ...over,
  };
}

describe("agrupar", () => {
  const itens: CqPcpItem[] = [
    item({ modeloId: "1", nome: "A", status: "confirmado", tecido: "Viscose" }),
    item({ modeloId: "2", nome: "B", status: "pendente", tecido: "Linho" }),
    item({ modeloId: "3", nome: "C", status: "pendente", tecido: null }),
    item({ modeloId: "4", nome: "D", status: "pendente", tecido: "Algodão" }),
    item({ modeloId: "5", nome: "E", status: "confirmado", tecido: "Linho" }),
    item({ modeloId: "6", nome: "F", status: "pendente", tecido: "Linho" }),
  ];
  const ids = (g: { itens: CqPcpItem[] }) => g.itens.map((i) => i.modeloId);

  it("'status' → [Pendente, Confirmado] nessa ordem; item na ordem de entrada", () => {
    const g = agrupar(itens, "status");
    expect(g.map((x) => x.titulo)).toEqual(["Pendente", "Confirmado"]);
    expect(ids(g[0])).toEqual(["2", "3", "4", "6"]);
    expect(ids(g[1])).toEqual(["1", "5"]);
  });

  it("'status': grupo vazio some", () => {
    expect(agrupar(itens.filter((i) => i.status === "confirmado"), "status").map((x) => x.titulo)).toEqual(["Confirmado"]);
    expect(agrupar(itens.filter((i) => i.status === "pendente"), "status").map((x) => x.titulo)).toEqual(["Pendente"]);
    expect(agrupar([], "status")).toEqual([]);
  });

  it("'tecido' → por tecido A–Z; null → 'Sem tecido' por último", () => {
    const g = agrupar(itens, "tecido");
    expect(g.map((x) => x.titulo)).toEqual(["Algodão", "Linho", "Viscose", CQ_PCP_SEM_TECIDO]);
    expect(ids(g[1])).toEqual(["2", "5", "6"]);
    expect(ids(g[3])).toEqual(["3"]);
  });

  it("'tecido': ordem A–Z sem ligar para caixa/acento; texto em branco e o rótulo literal caem no grupo 'sem tecido'", () => {
    const g = agrupar(
      [
        item({ modeloId: "a", tecido: "viscose" }),
        item({ modeloId: "b", tecido: "Ágata" }),
        item({ modeloId: "c", tecido: "   " }),
        item({ modeloId: "d", tecido: CQ_PCP_SEM_TECIDO }),
        item({ modeloId: "e", tecido: "Zibelina" }),
        item({ modeloId: "f", tecido: "Algodão" }),
      ],
      "tecido",
    );
    expect(g.map((x) => x.titulo)).toEqual(["Ágata", "Algodão", "viscose", "Zibelina", CQ_PCP_SEM_TECIDO]);
    expect(ids(g[4])).toEqual(["c", "d"]);
  });

  it("'status_tecido' → 'Pendente · <tecido>' primeiro (A–Z, sem tecido por último), depois 'Confirmado · <tecido>'", () => {
    const g = agrupar(itens, "status_tecido");
    expect(g.map((x) => x.titulo)).toEqual([
      "Pendente · Algodão",
      "Pendente · Linho",
      `Pendente · ${CQ_PCP_SEM_TECIDO}`,
      "Confirmado · Linho",
      "Confirmado · Viscose",
    ]);
    expect(ids(g[1])).toEqual(["2", "6"]);
    expect(ids(g[3])).toEqual(["5"]);
  });

  it("'lista' → 1 grupo sem título, na ordem de entrada; sem item → nenhum grupo", () => {
    const g = agrupar(itens, "lista");
    expect(g).toHaveLength(1);
    expect(g[0].titulo).toBe("");
    expect(ids(g[0])).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(agrupar([], "lista")).toEqual([]);
  });

  it("não altera a lista de entrada", () => {
    const antes = itens.map((i) => i.modeloId);
    agrupar(itens, "tecido");
    agrupar(itens, "status_tecido");
    expect(itens.map((i) => i.modeloId)).toEqual(antes);
  });

  // Tarefa 13: o modo pode vir de uma PREFERÊNCIA salva (texto livre) — modo inválido não pode quebrar a tela (antes: devolvia undefined).
  it("modo inválido (preferência velha ou estragada) → 1 grupo sem título com tudo, na ordem de entrada; sem item → nenhum grupo", () => {
    for (const modo of ["por-cor", "", "STATUS", undefined, null, 7]) {
      const g = agrupar(itens, modo as any);
      expect(Array.isArray(g), String(modo)).toBe(true);
      expect(g).toHaveLength(1);
      expect(g[0].titulo).toBe("");
      expect(ids(g[0])).toEqual(["1", "2", "3", "4", "5", "6"]);
      expect(agrupar([], modo as any)).toEqual([]);
    }
  });

  it("modo inválido devolve uma lista NOVA (não a mesma da entrada)", () => {
    const g = agrupar(itens, "xyz" as any);
    expect(g[0].itens).not.toBe(itens);
  });
});

describe("semAcento (fonte única)", () => {
  it("a regra pura usa o `semAcento` de @/lib/busca — sem cópia local", () => {
    const fonte = readFileSync("src/lib/cq-pcp.ts", "utf8");
    expect(fonte).toMatch(/import \{ semAcento \} from "@\/lib\/busca"/);
    expect(fonte).not.toMatch(/(const|function)\s+semAcento\b/);
  });
});

describe("filtrar", () => {
  const SEM_FILTRO = { busca: "", colecao: [], subcolecao: [], lancamento: [], categoria: [], subcategoria: [] };
  const itens: CqPcpItem[] = [
    item({ modeloId: "1", ref: "CAM-0001", nome: "Camisa Linho", colecao: "Verão 27", subcolecao: "Praia", lancamento: "S01", categoria: "Camisas", subcategoria: "Manga longa" }),
    item({ modeloId: "2", ref: "CAL-0002", nome: "Calça Alfaiataria", colecao: "Verão 27", subcolecao: "Cidade", lancamento: "S02", categoria: "Calças", subcategoria: "Reta" }),
    item({ modeloId: "3", ref: null, nome: "Vestido Midi", colecao: "Inverno 27", subcolecao: null, lancamento: "S01", categoria: "Vestidos", subcategoria: null }),
  ];
  const ids = (l: CqPcpItem[]) => l.map((i) => i.modeloId);

  it("sem filtro devolve tudo, na mesma ordem", () => {
    expect(ids(filtrar(itens, SEM_FILTRO))).toEqual(["1", "2", "3"]);
    expect(filtrar([], SEM_FILTRO)).toEqual([]);
  });

  it("busca por REF ou nome, sem acento e sem caixa", () => {
    expect(ids(filtrar(itens, { ...SEM_FILTRO, busca: "cam-0001" }))).toEqual(["1"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, busca: "CAL" }))).toEqual(["2"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, busca: "calca" }))).toEqual(["2"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, busca: "CALÇA alfa" }))).toEqual(["2"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, busca: "midi" }))).toEqual(["3"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, busca: "  linho  " }))).toEqual(["1"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, busca: "nada disso" }))).toEqual([]);
  });

  it("busca só de espaços não filtra; REF nula não quebra a busca", () => {
    expect(ids(filtrar(itens, { ...SEM_FILTRO, busca: "   " }))).toEqual(["1", "2", "3"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, busca: "vestido" }))).toEqual(["3"]);
  });

  it("cada filtro é OU dentro e E entre filtros; lista vazia de um filtro = não filtra", () => {
    expect(ids(filtrar(itens, { ...SEM_FILTRO, colecao: ["Verão 27"] }))).toEqual(["1", "2"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, colecao: ["Verão 27", "Inverno 27"] }))).toEqual(["1", "2", "3"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, colecao: ["Verão 27"], lancamento: ["S01"] }))).toEqual(["1"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, lancamento: ["S01", "S02"], categoria: ["Calças", "Vestidos"] }))).toEqual(["2", "3"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, subcolecao: ["Praia", "Cidade"], subcategoria: ["Reta"] }))).toEqual(["2"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, busca: "verao", colecao: ["Verão 27"], categoria: ["Camisas"] }))).toEqual([]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, busca: "calca", colecao: ["Verão 27"], categoria: ["Calças"] }))).toEqual(["2"]);
  });

  it("campo nulo do item fica fora quando o filtro daquele campo tem valor; não atrapalha quando o filtro está vazio", () => {
    expect(ids(filtrar(itens, { ...SEM_FILTRO, subcolecao: ["Praia", "Cidade"] }))).toEqual(["1", "2"]);
    expect(ids(filtrar(itens, { ...SEM_FILTRO, subcategoria: ["Reta", "Manga longa"] }))).toEqual(["1", "2"]);
    expect(ids(filtrar(itens, SEM_FILTRO))).toContain("3");
  });

  it("não altera a lista de entrada", () => {
    const antes = ids(itens);
    filtrar(itens, { ...SEM_FILTRO, colecao: ["Inverno 27"] });
    expect(ids(itens)).toEqual(antes);
  });
});


// ══ Tarefa 14: o que o Sheet "Medidas da Peça" precisa da regra pura ═══════════════════════════════════════════════════════════════════
describe("T14 comLinhasPadrao: o estado do Sheet SEMPRE tem as 5 padrão (senão `novaLinhaManual` não enxerga 'Busto' e o servidor recusa só no Salvar)", () => {
  it("peça comum sem registro (lista vazia): as 5 padrão vazias, na ordem", () => {
    const r = comLinhasPadrao([], false);
    expect(r.map((l) => l.chave)).toEqual(CHAVES_PADRAO);
    expect(r.every((l) => !l.manual && l.medidas.length === 0)).toBe(true);
  });

  it("registro antigo SEM elas: acrescenta as que faltam, na ordem, ANTES das manuais; as que já existem mantêm as medidas", () => {
    const guardado = [linha("m-cos", "Cós", [{ tam: "38|P", cm: 70 }], true), linha("busto", "BUSTO", [{ tam: "38|P", cm: 90 }])];
    const r = comLinhasPadrao(guardado, false);
    expect(r.map((l) => l.chave)).toEqual([...CHAVES_PADRAO, "m-cos"]);
    expect(r[1].medidas).toEqual([{ tam: "38|P", cm: 90 }]);
    expect(r[5].manual).toBe(true);
    expect(r[0].medidas).toEqual([]);
  });

  it("não mexe na entrada e devolve objetos novos (editar o resultado não suja o registro guardado)", () => {
    const guardado = [linha("busto", "BUSTO", [{ tam: "38|P", cm: 90 }])];
    const antes = JSON.stringify(guardado);
    const r = comLinhasPadrao(guardado, false);
    r[1].medidas.push({ tam: "40|M", cm: 1 });
    expect(JSON.stringify(guardado)).toBe(antes);
  });

  it("acessório: NÃO acrescenta nada; linhas guardadas (até as padrão de quando era roupa) continuam aparecendo", () => {
    expect(comLinhasPadrao([], true)).toEqual([]);
    const guardado = [linha("busto", "BUSTO", [{ tam: "UN", cm: 5 }]), linha("m-largura", "Largura", [], true)];
    expect(comLinhasPadrao(guardado, true).map((l) => l.chave)).toEqual(["busto", "m-largura"]);
  });

  it("rótulo da linha padrão volta a ser o canônico (o servidor também o regrava)", () => {
    expect(comLinhasPadrao([linha("busto", "bust0 velho")], false)[1].rotulo).toBe("BUSTO");
  });
});

describe("T14 chavesComRotuloRepetido: o que o servidor recusa com `cq_pcp_rotulo_repetido`, para destacar a linha", () => {
  it("manual com o nome de uma padrão (sem maiúscula, espaço juntado) é repetida; as padrão em si não", () => {
    const linhas = [...comLinhasPadrao([], false), linha("m-a", "  busto ", [], true), linha("m-b", "Cós", [], true)];
    expect([...chavesComRotuloRepetido(linhas, false)]).toEqual(["m-a"]);
  });

  it("duas manuais com o mesmo nome: as DUAS são destacadas", () => {
    const linhas = [linha("m-a", "Cós", [], true), linha("m-b", "CÓS\u00a0", [], true), linha("m-c", "Gola", [], true)];
    expect([...chavesComRotuloRepetido(linhas, true)].sort()).toEqual(["m-a", "m-b"]);
  });

  it("acessório: o nome de uma padrão é livre (o servidor só compara manual com manual), mas manual × manual vale", () => {
    expect(chavesComRotuloRepetido([linha("m-a", "Busto", [], true)], true).size).toBe(0);
    expect(chavesComRotuloRepetido([linha("m-a", "Busto", [], true), linha("m-b", "BUSTO", [], true)], true).size).toBe(2);
  });

  it("sem repetição = conjunto vazio; acento conta (Cós ≠ Cos)", () => {
    expect(chavesComRotuloRepetido(comLinhasPadrao([], false), false).size).toBe(0);
    expect(chavesComRotuloRepetido([linha("m-a", "Cós", [], true), linha("m-b", "Cos", [], true)], true).size).toBe(0);
  });
});

describe("T14 limitesDoEnvio: os limites do servidor com aviso ANTES do Salvar", () => {
  it("os números são os do servidor", () => {
    expect(CQ_PCP_LIMITES).toEqual({ linhas: 80, medidasPorLinha: 40, tam: 40, rotulo: 120 });
  });

  it("dentro dos limites = nenhum aviso (80 linhas exatas passam)", () => {
    const oitenta = Array.from({ length: 80 }, (_, i) => linha(`m-${i}`, `Linha ${i}`, [], true));
    expect(limitesDoEnvio(oitenta)).toEqual([]);
  });

  it("81 linhas → aviso de linhas", () => {
    const muitas = Array.from({ length: 81 }, (_, i) => linha(`m-${i}`, `Linha ${i}`, [], true));
    const r = limitesDoEnvio(muitas);
    expect(r).toHaveLength(1);
    expect(r[0]).toContain("80 linhas");
  });

  it("mais de 40 medidas numa linha → aviso com o nome da linha; célula vazia não conta", () => {
    const med = (n: number) => Array.from({ length: n }, (_, i) => ({ tam: `t${i}`, cm: 1 }));
    expect(limitesDoEnvio([linha("busto", "BUSTO", med(40))])).toEqual([]);
    const r = limitesDoEnvio([linha("busto", "BUSTO", med(41))]);
    expect(r).toHaveLength(1);
    expect(r[0]).toContain("BUSTO");
    expect(r[0]).toContain("40");
    expect(limitesDoEnvio([linha("busto", "BUSTO", [...med(40), { tam: "x", cm: Number.NaN }])])).toEqual([]);
  });

  it("tamanho com mais de 40 caracteres e rótulo vazio ou com mais de 120 → um aviso por problema", () => {
    const longo = "x".repeat(41);
    expect(limitesDoEnvio([linha("busto", "BUSTO", [{ tam: longo, cm: 1 }])])[0]).toContain("40 caracteres");
    expect(limitesDoEnvio([linha("m-a", "   ", [], true)])[0]).toContain("nome");
    expect(limitesDoEnvio([linha("m-a", "x".repeat(121), [], true)])[0]).toContain("120");
    expect(limitesDoEnvio([linha("m-a", "x".repeat(120), [], true)])).toEqual([]);
  });
});

describe("T14 novaLinhaManual: a recusa é de uma classe que o `mensagemErro` entrega como está (texto já em português)", () => {
  it("o erro é RecusaEsperadaError (mesma mensagem de antes)", async () => {
    const { RecusaEsperadaError } = await import("@/lib/categoria-card-produto");
    let erro: unknown;
    try { novaLinhaManual("busto", linhasIniciais(false)); } catch (e) { erro = e; }
    expect(erro).toBeInstanceOf(RecusaEsperadaError);
    expect((erro as Error).message).toBe("Já existe uma linha com esse nome.");
  });
});
