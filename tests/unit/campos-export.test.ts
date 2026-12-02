import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CAMPOS_EXPORT,
  CAMPO_EXPORT_BY_KEY,
  ordenarCamposExport,
  KEYS_VALIDAS,
} from "@/lib/integracao/campos-export";

describe("campos-export", () => {
  it("tem 54 campos: os 20 da Integração (sem foto) + os 7 extras + versao + preco_conjunto + os 16 de fluxo + os 4 de serviço-linha + os 2 mestres de grade + tecido/shooting_status/shooting_data", () => {
    const keys = CAMPOS_EXPORT.map((c) => c.key);
    expect(keys).toHaveLength(54);
    expect(new Set(keys).size).toBe(54);
    for (const k of [
      "nome", "ref_sku", "preco_anterior", "preco_venda", "peso", "ncm", "preco_custo",
      "cor_base", "cor_apelido", "tamanho", "titulo", "descricao", "keywords", "metatag",
      "comprimento", "largura", "altura", "colecao", "categoria_tecido", "linha",
    ]) expect(keys).toContain(k);
    for (const k of ["preco_atacado", "subcolecao", "grupo", "categoria", "subcategoria1", "subcategoria2", "origem", "versao", "preco_conjunto"]) {
      expect(keys).toContain(k);
    }
  });
  it("NÃO tem 'foto' (decisão do dono)", () => {
    expect(CAMPOS_EXPORT.map((c) => c.key)).not.toContain("foto");
    expect(KEYS_VALIDAS.has("foto")).toBe(false);
    expect(CAMPO_EXPORT_BY_KEY.has("foto")).toBe(false);
  });
  it("soVariante só em cor_base, cor_apelido, tamanho (shooting_status é comum, grupo Shooting; _core preenche só no nível cor)", () => {
    const so = CAMPOS_EXPORT.filter((c) => c.soVariante).map((c) => c.key).sort();
    expect(so).toEqual(["cor_apelido", "cor_base", "tamanho"]);
  });
  it("todo campo tem rótulo não vazio", () => {
    for (const c of CAMPOS_EXPORT) expect(c.rotulo.trim().length).toBeGreaterThan(0);
  });
  it("ordenarCamposExport preserva a ordem do catálogo", () => {
    const ordem = CAMPOS_EXPORT.map((c) => c.key);
    const embaralhado = [...ordem].reverse();
    expect(ordenarCamposExport(embaralhado)).toEqual(ordem);
    expect(ordenarCamposExport(["origem", "nome"])).toEqual(["nome", "origem"]);
  });
  it("ordenarCamposExport descarta chaves inválidas", () => {
    expect(ordenarCamposExport(["xpto", "nome", "foto"])).toEqual(["nome"]);
  });
  it("KEYS_VALIDAS filtra inválidas", () => {
    expect(KEYS_VALIDAS.has("nome")).toBe(true);
    expect(KEYS_VALIDAS.has("xpto")).toBe(false);
  });

  describe("campos de fluxo (Exportar Produto)", () => {
    const SERVICO = ["servico_nome", "servico_fornecedor", "servico_valor", "servico_status"];

    it("CAMPOS_EXPORT tem as 4 colunas de serviço (1 linha por serviço), soVariante=false, logo depois de servicos_total", () => {
      const keys = CAMPOS_EXPORT.map((c) => c.key);
      for (const k of SERVICO) {
        expect(keys).toContain(k);
        expect(CAMPO_EXPORT_BY_KEY.get(k)!.soVariante).toBe(false);
      }
      expect(keys.slice(keys.indexOf("servicos_total") + 1, keys.indexOf("servicos_total") + 5)).toEqual(SERVICO);
    });

    const NOVAS = ["servicos", "servicos_fornecedores", "servicos_status", "servico_status_geral", "servicos_total",
      "status_kanban", "lancado", "status_cq", "direcionamento",
      "data_desenho_tecnico", "data_piloto", "data_aprovacao", "data_lancamento",
      "custo_previsto", "custo_real", "mao_obra_total"];

    it("CAMPOS_EXPORT tem os 16 campos de fluxo, na ordem, todos soVariante=false", () => {
      const keys = CAMPOS_EXPORT.map((c) => c.key);
      for (const k of NOVAS) expect(keys).toContain(k);
      // os 16 mantêm a ordem relativa (as 4 colunas de serviço-linha entram logo depois de servicos_total)
      expect(keys.filter((k) => NOVAS.includes(k))).toEqual(NOVAS);
      expect(keys.slice(-15, -4)).toEqual(NOVAS.slice(-11)); // depois vêm shooting_status/shooting_data e os 2 mestres de grade
      for (const k of NOVAS) expect(CAMPO_EXPORT_BY_KEY.get(k)!.soVariante).toBe(false);
    });

    it("anti-drift front x SQL: as 16 chaves de fluxo + as 4 de serviço-linha estão no v_catalogo da migration mais recente", () => {
      const sql = readFileSync(
        resolve(__dirname, "../../supabase/migrations/20261219160000_exportar_agrupar_conjunto.sql"),
        "utf8",
      );
      const m = sql.match(/v_catalogo\s+constant\s+text\[\]\s*:=\s*ARRAY\[([^\]]+)\]/);
      expect(m).not.toBeNull();
      const catalogo = new Set(Array.from(m![1].matchAll(/'([a-z0-9_]+)'/g)).map((x) => x[1]));
      for (const k of NOVAS) expect(catalogo.has(k)).toBe(true);
      for (const k of SERVICO) expect(catalogo.has(k)).toBe(true);
      // reforço: TODAS as chaves do front (as 54) existem no v_catalogo da migration
      expect(CAMPOS_EXPORT.every((c) => catalogo.has(c.key))).toBe(true);
    });
  });
});
