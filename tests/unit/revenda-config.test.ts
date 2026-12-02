import { describe, it, expect } from "vitest";
import {
  REVENDA_CAMPOS_DEFAULT_OFF,
  REVENDA_CAMPO_KEYS,
  REVENDA_SECAO_KEYS,
  revendaCampoVisivel,
  revendaColunaPermitida,
  revendaRequisitos,
  lerRevendaConfig,
  type RevendaConfig,
} from "@/lib/revenda-config";
import { CHAVES_VISIBILIDADE_EQUIPE, equipeVisivel } from "@/lib/equipe/colaboradores";

const LEGADAS_EQUIPE = ["modelista_id", "piloteiro1_id", "piloteiro2_id", "piloteiro3_id", "data_piloto1", "data_piloto2", "data_piloto3"];

describe("REVENDA_CAMPOS_DEFAULT_OFF", () => {
  it('tem exatamente "equipe" + 2 datas de marco + 3 seções (6 no total)', () => {
    expect(REVENDA_CAMPOS_DEFAULT_OFF).toHaveLength(6);
    expect(REVENDA_CAMPOS_DEFAULT_OFF).toEqual(
      expect.arrayContaining(["equipe", "data_desenho_tecnico", "data_aprovacao", "prova", "s2", "s-cad"]),
    );
  });

  it("as 7 chaves antigas de pessoa/piloto (modelista, piloteiro1-3, data_piloto1-3) saíram", () => {
    for (const k of LEGADAS_EQUIPE) expect(REVENDA_CAMPOS_DEFAULT_OFF).not.toContain(k);
  });
});

describe("REVENDA_CAMPO_KEYS / REVENDA_SECAO_KEYS", () => {
  it('REVENDA_CAMPO_KEYS tem 3 chaves: o toggle "equipe" + as 2 datas de marco', () => {
    expect(REVENDA_CAMPO_KEYS).toEqual(["equipe", "data_desenho_tecnico", "data_aprovacao"]);
  });

  it("REVENDA_CAMPO_KEYS não tem mais nenhuma das 7 chaves antigas de pessoa/piloto", () => {
    for (const k of LEGADAS_EQUIPE) expect(REVENDA_CAMPO_KEYS).not.toContain(k);
  });

  it("REVENDA_SECAO_KEYS tem as 9 seções do Sheet, na ordem do accordion", () => {
    expect(REVENDA_SECAO_KEYS).toEqual(["s1", "prova", "s2", "s-cad", "s3", "s3e", "s4", "s5", "s6"]);
  });
});

describe("revendaCampoVisivel", () => {
  it("os campos configuráveis (equipe + 2 marcos) default-OFF ficam invisíveis sem override (cfg undefined)", () => {
    for (const key of REVENDA_CAMPO_KEYS) {
      expect(revendaCampoVisivel(undefined, key)).toBe(false);
    }
  });

  it("as 3 seções default-OFF (prova, s2, s-cad) ficam invisíveis sem override", () => {
    expect(revendaCampoVisivel(undefined, "prova")).toBe(false);
    expect(revendaCampoVisivel(undefined, "s2")).toBe(false);
    expect(revendaCampoVisivel(undefined, "s-cad")).toBe(false);
  });

  it('"nome" e "s1" são SEMPRE visíveis, mesmo com override explícito false e cfg null', () => {
    expect(revendaCampoVisivel(null, "nome")).toBe(true);
    expect(revendaCampoVisivel(null, "s1")).toBe(true);
    const cfg: RevendaConfig = { colunas: [], requisitos: {}, campos: { nome: false, s1: false } };
    expect(revendaCampoVisivel(cfg, "nome")).toBe(true);
    expect(revendaCampoVisivel(cfg, "s1")).toBe(true);
  });

  it("campo não-listado (fora do default-OFF) fica visível por padrão", () => {
    expect(revendaCampoVisivel(undefined, "s3")).toBe(true);
    expect(revendaCampoVisivel(undefined, "s4")).toBe(true);
    expect(revendaCampoVisivel(undefined, "algum_campo_qualquer")).toBe(true);
  });

  it("override explícito é respeitado nos dois sentidos", () => {
    const cfgLiga: RevendaConfig = { colunas: [], requisitos: {}, campos: { equipe: true } };
    expect(revendaCampoVisivel(cfgLiga, "equipe")).toBe(true);

    const cfgDesliga: RevendaConfig = { colunas: [], requisitos: {}, campos: { s3: false } };
    expect(revendaCampoVisivel(cfgDesliga, "s3")).toBe(false);
  });
});

describe('revendaCampoVisivel — chave única "equipe"', () => {
  it("config vazia: equipe fica OFF (default de fábrica, como as 7 antigas)", () => {
    expect(revendaCampoVisivel({ colunas: [], requisitos: {}, campos: {} }, "equipe")).toBe(false);
    expect(revendaCampoVisivel(null, "equipe")).toBe(false);
  });

  it("override {equipe:true} liga; {equipe:false} explícito mantém desligado", () => {
    expect(revendaCampoVisivel({ colunas: [], requisitos: {}, campos: { equipe: true } }, "equipe")).toBe(true);
    expect(revendaCampoVisivel({ colunas: [], requisitos: {}, campos: { equipe: false } }, "equipe")).toBe(false);
  });

  it('as 2 datas de marco seguem a visibilidade PRÓPRIA (não dependem do toggle "equipe")', () => {
    const cfg: RevendaConfig = { colunas: [], requisitos: {}, campos: { equipe: true } };
    expect(revendaCampoVisivel(cfg, "data_desenho_tecnico")).toBe(false);
    expect(revendaCampoVisivel(cfg, "data_aprovacao")).toBe(false);
    const cfg2: RevendaConfig = { colunas: [], requisitos: {}, campos: { data_aprovacao: true } };
    expect(revendaCampoVisivel(cfg2, "data_aprovacao")).toBe(true);
    expect(revendaCampoVisivel(cfg2, "equipe")).toBe(false);
  });

  it("chave antiga (só o Dev oculto ainda a consulta) segue o toggle único: nunca fica ON por 'chave desconhecida'", () => {
    for (const k of LEGADAS_EQUIPE) {
      expect(revendaCampoVisivel(undefined, k)).toBe(false);
      expect(revendaCampoVisivel({ colunas: [], requisitos: {}, campos: { equipe: true } }, k)).toBe(true);
    }
  });
});

describe("equipeVisivel (gate do bloco de equipe) × config de revenda", () => {
  it('a lista de visibilidade do bloco é UMA chave: "equipe"', () => {
    expect([...CHAVES_VISIBILIDADE_EQUIPE]).toEqual(["equipe"]);
  });

  it("revenda sem override: bloco escondido; com {equipe:true}: aparece; marco ligado sozinho NÃO mostra a lista", () => {
    const vis = (campos: Record<string, boolean>) => equipeVisivel((k) => revendaCampoVisivel({ colunas: [], requisitos: {}, campos }, k));
    expect(vis({})).toBe(false);
    expect(vis({ equipe: true })).toBe(true);
    expect(vis({ data_aprovacao: true, data_desenho_tecnico: true })).toBe(false);
  });
});

describe("revendaColunaPermitida", () => {
  it("colunas vazio/ausente = todas permitidas", () => {
    expect(revendaColunaPermitida(undefined, "qualquer_coluna")).toBe(true);
    expect(revendaColunaPermitida(null, "aprovado")).toBe(true);
    const cfg: RevendaConfig = { colunas: [], requisitos: {}, campos: {} };
    expect(revendaColunaPermitida(cfg, "em_modelagem")).toBe(true);
  });

  it("lista não-vazia = só as listadas são permitidas", () => {
    const cfg: RevendaConfig = { colunas: ["em_modelagem", "aprovado"], requisitos: {}, campos: {} };
    expect(revendaColunaPermitida(cfg, "em_modelagem")).toBe(true);
    expect(revendaColunaPermitida(cfg, "aprovado")).toBe(true);
    expect(revendaColunaPermitida(cfg, "corte_piloto")).toBe(false);
  });
});

describe("revendaRequisitos", () => {
  it("ausente (sem cfg, sem coluna, ou objeto vazio) = []", () => {
    expect(revendaRequisitos(undefined, "aprovado")).toEqual([]);
    expect(revendaRequisitos(null, "aprovado")).toEqual([]);
    const cfg: RevendaConfig = { colunas: [], requisitos: {}, campos: {} };
    expect(revendaRequisitos(cfg, "aprovado")).toEqual([]);
  });

  it("retorna a lista configurada para a coluna", () => {
    const cfg: RevendaConfig = {
      colunas: [],
      requisitos: { aprovado: ["preco_venda_preenchido", "lancado"] },
      campos: {},
    };
    expect(revendaRequisitos(cfg, "aprovado")).toEqual(["preco_venda_preenchido", "lancado"]);
    expect(revendaRequisitos(cfg, "outra_coluna")).toEqual([]);
  });
});

describe("lerRevendaConfig", () => {
  it("tenant_config nulo/undefined → RevendaConfig vazio válido", () => {
    expect(lerRevendaConfig(null)).toEqual({ colunas: [], requisitos: {}, campos: {} });
    expect(lerRevendaConfig(undefined)).toEqual({ colunas: [], requisitos: {}, campos: {} });
    expect(lerRevendaConfig({})).toEqual({ colunas: [], requisitos: {}, campos: {} });
  });

  it("parse robusto de tenant_config parcial (só uma das 3 chaves presente)", () => {
    expect(lerRevendaConfig({ revenda_kanban_colunas: ["aprovado"] })).toEqual({
      colunas: ["aprovado"],
      requisitos: {},
      campos: {},
    });
    expect(
      lerRevendaConfig({ revenda_campos: { equipe: true, s2: false } }),
    ).toEqual({
      colunas: [],
      requisitos: {},
      campos: { equipe: true, s2: false },
    });
  });

  it("parse robusto de tipos errados/malformados (ignora silenciosamente, não quebra)", () => {
    expect(
      lerRevendaConfig({
        revenda_kanban_colunas: "nao-e-array",
        revenda_kanban_requisitos: ["nao-e-objeto"],
        revenda_campos: null,
      }),
    ).toEqual({ colunas: [], requisitos: {}, campos: {} });

    // valores de tipo errado dentro de um objeto correto são filtrados, não quebram o parse
    expect(
      lerRevendaConfig({
        revenda_kanban_colunas: ["ok", 123, null],
        revenda_kanban_requisitos: { aprovado: ["a", 1, "b"], outra: "nao-e-array" },
        revenda_campos: { s1: true, s2: "sim" },
      }),
    ).toEqual({
      colunas: ["ok"],
      requisitos: { aprovado: ["a", "b"] },
      campos: { s1: true },
    });
  });

  it("monta o objeto completo quando as 3 chaves estão presentes e válidas", () => {
    const tc = {
      revenda_kanban_colunas: ["em_modelagem", "aprovado"],
      revenda_kanban_requisitos: { aprovado: ["lancado"] },
      revenda_campos: { equipe: true, prova: false },
    };
    expect(lerRevendaConfig(tc)).toEqual({
      colunas: ["em_modelagem", "aprovado"],
      requisitos: { aprovado: ["lancado"] },
      campos: { equipe: true, prova: false },
    });
  });
});
