import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CAMPOS_EXPORT,
  CAMPO_EXPORT_BY_KEY,
  ordenarCamposExport,
  KEYS_VALIDAS,
} from "@/lib/integracao/campos-export";
import { RECURSOS } from "@/lib/exportar/recursos";
import { EDITAVEL_BY_KEY } from "@/lib/exportar/colunas-editaveis";

describe("campos-export", () => {
  it("tem 69 campos: os 20 da Integração (sem foto) + os 7 extras + tonalidade + versao + preco_conjunto + os 16 de fluxo + data_lancamento_real + lancamento + status_planejamento/lacrado/molde + os 4 de serviço-linha + os 2 mestres de grade + tecido/shooting_status/shooting_data + os 9 de movimentações", () => {
    const keys = CAMPOS_EXPORT.map((c) => c.key);
    expect(keys).toHaveLength(69);
    expect(new Set(keys).size).toBe(69);
    for (const k of [
      "nome", "ref_sku", "preco_anterior", "preco_venda", "peso", "ncm", "preco_custo",
      "cor_base", "cor_apelido", "tonalidade", "tamanho", "titulo", "descricao", "keywords", "metatag",
      "comprimento", "largura", "altura", "colecao", "categoria_tecido", "linha",
    ]) expect(keys).toContain(k);
    for (const k of ["preco_atacado", "subcolecao", "grupo", "categoria", "subcategoria1", "subcategoria2", "origem", "versao", "preco_conjunto", "lancamento", "status_planejamento", "lacrado", "molde"]) {
      expect(keys).toContain(k);
    }
  });
  it("NÃO tem 'foto' (decisão do dono)", () => {
    expect(CAMPOS_EXPORT.map((c) => c.key)).not.toContain("foto");
    expect(KEYS_VALIDAS.has("foto")).toBe(false);
    expect(CAMPO_EXPORT_BY_KEY.has("foto")).toBe(false);
  });
  it("soVariante só em cor_base, cor_apelido, tonalidade, tamanho (shooting_status é comum, grupo Shooting; _core preenche só no nível cor)", () => {
    const so = CAMPOS_EXPORT.filter((c) => c.soVariante).map((c) => c.key).sort();
    expect(so).toEqual(["cor_apelido", "cor_base", "tamanho", "tonalidade"]);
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

  describe("níveis em que a coluna TEM valor (`niveis`) e recurso (`recurso`)", () => {
    const niveisDe = (k: string) => CAMPO_EXPORT_BY_KEY.get(k)!.niveis;

    it("cor_base, cor_apelido, tonalidade, shooting_status e shooting_data só valem no nível 2 (cor)", () => {
      for (const k of ["cor_base", "cor_apelido", "tonalidade", "shooting_status", "shooting_data"]) expect(niveisDe(k), k).toEqual(["2"]);
    });
    it("as 4 colunas de serviço por linha só valem no nível 1 (SKU)", () => {
      for (const k of ["servico_nome", "servico_fornecedor", "servico_valor", "servico_status"]) expect(niveisDe(k), k).toEqual(["1"]);
    });
    it("tamanho é de um nível que a tela não oferece (3): nunca fica visível", () => {
      expect(niveisDe("tamanho")).toEqual(["3"]);
    });
    it("o resto não declara `niveis` (vale em todos os níveis)", () => {
      const comNiveis = CAMPOS_EXPORT.filter((c) => c.niveis !== undefined).map((c) => c.key).sort();
      expect(comNiveis).toEqual([
        "cor_apelido", "cor_base", "grade_qtd_planejada", "grade_qtd_real",
        "mov_dias", "mov_em_aberto", "mov_entrou_em", "mov_etapa", "mov_quem_moveu", "mov_saiu_em", "mov_tipo",
        "qtd_movimentacoes",
        "servico_fornecedor", "servico_nome", "servico_status", "servico_valor",
        "shooting_data", "shooting_status", "tamanho", "tempo_total_etapas_dias", "tonalidade",
      ]);
    });
    it("preco_conjunto depende do recurso 'conjunto' (frente arquivada); nenhum outro campo tem `recurso`", () => {
      expect(CAMPO_EXPORT_BY_KEY.get("preco_conjunto")!.recurso).toBe("conjunto");
      expect(CAMPOS_EXPORT.filter((c) => c.recurso !== undefined).map((c) => c.key)).toEqual(["preco_conjunto"]);
    });
    it("lancamento: rótulo 'Lançamento', grupo Fluxo, escalar (soVariante=false), logo depois de lancado", () => {
      const keys = CAMPOS_EXPORT.map((c) => c.key);
      expect(keys[keys.indexOf("lancado") + 1]).toBe("lancamento");
      const c = CAMPO_EXPORT_BY_KEY.get("lancamento")!;
      expect(c.rotulo).toBe("Lançamento");
      expect(c.grupo).toBe("Fluxo");
      expect(c.soVariante).toBe(false);
      expect(c.niveis).toBeUndefined(); // vale nos níveis 1 e 2 (como os outros escalares do produto)
    });
    it("status_planejamento, lacrado e molde: grupo Fluxo, escalares do produto (níveis 1 e 2), só leitura", () => {
      for (const k of ["status_planejamento", "lacrado", "molde"]) {
        const c = CAMPO_EXPORT_BY_KEY.get(k)!;
        expect(c.grupo, k).toBe("Fluxo");
        expect(c.soVariante, k).toBe(false);
        expect(c.niveis, k).toBeUndefined();
        expect(EDITAVEL_BY_KEY.get(k)!.editavel, k).toBe(false);
      }
      expect(CAMPO_EXPORT_BY_KEY.get("status_planejamento")!.rotulo).toBe("Status");
      expect(CAMPO_EXPORT_BY_KEY.get("lacrado")!.rotulo).toBe("Lacrado");
      expect(CAMPO_EXPORT_BY_KEY.get("molde")!.rotulo).toBe("Molde");
    });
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
      // depois vêm shooting_status/shooting_data, os 2 mestres de grade e as 9 colunas de movimentações; `lancamento` entra logo depois de `lancado`;
      // `status_planejamento` e `lacrado` entram logo ANTES de `status_kanban` e `molde` logo ANTES de `data_desenho_tecnico` (frente Status/Lacrado/Molde)
      expect(keys.slice(-29, -13)).toEqual([
        "status_planejamento", "lacrado", "status_kanban", "lancado", "lancamento", "status_cq", "direcionamento", "molde",
        "data_desenho_tecnico", "data_piloto", "data_aprovacao", "data_lancamento", "data_lancamento_real", "custo_previsto", "custo_real", "mao_obra_total",
      ]);
      for (const k of NOVAS) expect(CAMPO_EXPORT_BY_KEY.get(k)!.soVariante).toBe(false);
    });

    // A migration MAIS NOVA que define o `_exportar_produtos_core` (a frente do conjunto, 20261219160000, está ARQUIVADA e é mais antiga que a do
    // Lançamento; reativá-la = regerar sobre o core novo, com timestamp maior — este teste então passa a ler a nova).
    // A escolha é SÓ pelo `CREATE OR REPLACE FUNCTION public._exportar_produtos_core`: se a mais nova escrever o `v_catalogo` de outro jeito, o
    // `catalogoDoSql` FALHA ALTO (expect do match) em vez de este teste ignorá-la em silêncio e comparar com uma migration velha.
    let cache: { arquivo: string; sql: string } | null = null;
    const migracaoMaisNova = (): { arquivo: string; sql: string } => {
      if (cache) return cache;
      const dir = resolve(__dirname, "../../supabase/migrations");
      const candidatas = readdirSync(dir)
        // o `_core` nasceu na 20261122100000_exportar_dados: nada anterior pode defini-lo (poupa ler as ~900 migrations)
        .filter((f) => f.endsWith(".sql") && f >= "20261122100000")
        .sort()
        .map((f) => ({ arquivo: f, sql: readFileSync(resolve(dir, f), "utf8") }))
        .filter(({ sql }) => /CREATE OR REPLACE FUNCTION public\._exportar_produtos_core\b/.test(sql));
      expect(candidatas.length).toBeGreaterThan(0);
      cache = candidatas[candidatas.length - 1];
      return cache;
    };
    const catalogoDoSql = (sql: string): Set<string> => {
      const m = sql.match(/v_catalogo\s+constant\s+text\[\]\s*:=\s*ARRAY\[([^\]]+)\]/);
      expect(m).not.toBeNull();
      return new Set(Array.from(m![1].matchAll(/'([a-z0-9_]+)'/g)).map((x) => x[1]));
    };

    it("anti-drift front x SQL: o catálogo do front SEM os campos de recurso desligado == v_catalogo da migration mais recente (a menos de 'foto')", () => {
      const { arquivo, sql } = migracaoMaisNova();
      expect(arquivo >= "20261226100000_exportar_lancamento.sql", `migration mais nova lida: ${arquivo}`).toBe(true);
      const catalogo = catalogoDoSql(sql);
      expect(catalogo.has("lancamento")).toBe(true);
      for (const k of NOVAS) expect(catalogo.has(k)).toBe(true);
      for (const k of SERVICO) expect(catalogo.has(k)).toBe(true);
      // Contagem real hoje: o front tem 69 chaves, mas 'preco_conjunto' tem recurso desligado (o banco de produção não o conhece) → 68 visíveis;
      // o SQL tem 69 = essas 68 + 'foto' (que o front tira de propósito: caminho de storage é inútil no CSV).
      const visiveis = CAMPOS_EXPORT.filter((c) => !c.recurso || RECURSOS[c.recurso]).map((c) => c.key);
      expect(visiveis).toHaveLength(RECURSOS.conjunto ? 69 : 68);
      expect(catalogo.size).toBe(visiveis.length + 1);
      // front visível ⊆ SQL, e o SQL não tem NADA além disso + 'foto'
      expect(visiveis.every((k) => catalogo.has(k))).toBe(true);
      expect([...catalogo].filter((k) => !visiveis.includes(k))).toEqual(["foto"]);
    });

    it("campo com recurso desligado NÃO está no banco (preco_conjunto: migrations 20261219* arquivadas) — ligar o recurso exige a migration junto", () => {
      const { sql } = migracaoMaisNova();
      const catalogo = catalogoDoSql(sql);
      for (const c of CAMPOS_EXPORT.filter((x) => x.recurso)) {
        expect(catalogo.has(c.key), `${c.key} no SQL x RECURSOS.${c.recurso}`).toBe(RECURSOS[c.recurso!]);
      }
    });
  });
});
