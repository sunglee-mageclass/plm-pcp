// @vitest-environment happy-dom
// Deploy D Item 4 (E3): Exportar dados › Produto — nível "4" (Movimentações) + colunas de resumo no nível "1" (SKU).
// Cobre: driver (níveis 1, 2, 4 sem 3; aba "Movimentações"), catálogo/visibilidade (mov_* só nível 4; resumo só nível 1; grade só níveis 1/2),
// etiquetas ("só Movimentações" / "só SKU"), colunas editáveis (todas somente leitura), MAPA_EXPORT (reimport sem coluna desconhecida),
// Visão Geral (mantém apenas níveis 1 e 2; pref só com "4" cai para "1"), baixarExport (3 abas limpas, células numéricas), e Manual.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { driverProduto, NIVEIS_PRODUTO, NOME_ABA_PRODUTO } from "@/components/exportar/drivers/produto";
import { CAMPOS_EXPORT, CAMPO_EXPORT_BY_KEY } from "@/lib/integracao/campos-export";
import { camposVisiveis, colunasDoNivel, dicaOutroNivel, niveisSemColuna } from "@/lib/exportar/visibilidade";
import { etiquetaDaColuna, ETIQUETA_SO_MOV, ETIQUETA_SO_SKU } from "@/components/exportar/etiqueta-coluna";
import { EDITAVEL_BY_KEY, ehEditavel } from "@/lib/exportar/colunas-editaveis";
import { MAPA_EXPORT, adaptarExportProdutoDetalhado } from "@/lib/import/export-adapter";
import { montarMatriz } from "@/lib/integracao/export";
import { rotulosDoTipo } from "@/lib/exportar/campos-por-tipo";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { tenant_id: "t1" }, error: null }),
          order: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false, canView: () => true, canEdit: () => true }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/integracao/export", async (orig) => {
  const real = await orig<typeof import("@/lib/integracao/export")>();
  return { ...real, baixarExport: vi.fn(() => true) };
});

import { ExportarDados } from "@/components/exportar/ExportarDados";

const CHAVES_MOV = [
  "mov_etapa",
  "mov_entrou_em",
  "mov_saiu_em",
  "mov_dias",
  "mov_quem_moveu",
  "mov_tipo",
  "mov_em_aberto",
] as const;

const CHAVES_RESUMO = ["tempo_total_etapas_dias", "qtd_movimentacoes"] as const;

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function montar(modo?: "exportar" | "visao-geral") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  montados.push({ unmount: () => root.unmount(), el: container });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExportarDados, modo ? { modo } : {})));
  });
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return container;
}

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});

beforeEach(() => {
  rpc.mockReset();
  localStorage.clear();
  rpc.mockImplementation(async (nome: string) => {
    if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
    if (nome === "exportar_subcolecoes") return { data: [], error: null };
    if (nome === "exportar_produtos") {
      return {
        data: {
          colunas: ["nome", "mov_etapa", "mov_dias"],
          total: 1,
          niveis: {
            "1": [{ nome: "Vestido A", _modelo_id: "m1", _rev: 1, _origem: "interno", _integracao_estado: "nao_integravel" }],
            "4": [{ nome: "Vestido A", mov_etapa: "Em Modelagem", mov_dias: 2.5 }],
          },
        },
        error: null,
      };
    }
    if (nome === "exportar_obrigatorios") return { data: [], error: null };
    return { data: null, error: null };
  });
});

describe("Exportar Produto › Movimentações (nível 4 + resumo SKU)", () => {
  it("driver oferece níveis 1, 2, 4 e 5 (preserva 3 oculto) e aba 'Movimentações' (o 5, SLA por etapa, é da Task 6 do pós-F)", () => {
    expect(NIVEIS_PRODUTO.map((n) => n.valor)).toEqual(["1", "2", "4", "5"]);
    expect(NIVEIS_PRODUTO[2].rotulo).toBe("4. Movimentações");
    expect(NIVEIS_PRODUTO[3].rotulo).toBe("5. SLA por etapa");
    expect(NOME_ABA_PRODUTO).toEqual({ "1": "SKU", "2": "Até cor", "4": "Movimentações", "5": "SLA por etapa" });
    expect(driverProduto.niveis).toBe(NIVEIS_PRODUTO);
    expect(driverProduto.nomeAba).toBe(NOME_ABA_PRODUTO);
  });

  it("catálogo define as 7 colunas mov_* no nível 4 e as 2 de resumo no nível 1, todas no grupo 'Movimentações' e só leitura", () => {
    for (const k of CHAVES_MOV) {
      const c = CAMPO_EXPORT_BY_KEY.get(k)!;
      expect(c, k).toBeTruthy();
      expect(c.grupo, k).toBe("Movimentações");
      expect(c.niveis, k).toEqual(["4"]);
      expect(c.soVariante, k).toBe(false);
      expect(etiquetaDaColuna(c, "produto"), k).toEqual(ETIQUETA_SO_MOV);
      expect(EDITAVEL_BY_KEY.get(k), k).toMatchObject({ escopo: "derivado", editavel: false });
      expect(ehEditavel(k, "interno", "nao_integravel", true, true), k).toBe(false);
    }
    for (const k of CHAVES_RESUMO) {
      const c = CAMPO_EXPORT_BY_KEY.get(k)!;
      expect(c, k).toBeTruthy();
      expect(c.grupo, k).toBe("Movimentações");
      expect(c.niveis, k).toEqual(["1"]);
      expect(c.soVariante, k).toBe(false);
      expect(etiquetaDaColuna(c, "produto"), k).toEqual(ETIQUETA_SO_SKU);
      expect(EDITAVEL_BY_KEY.get(k), k).toMatchObject({ escopo: "derivado", editavel: false });
      expect(ehEditavel(k, "interno", "nao_integravel", true, true), k).toBe(false);
    }
  });

  it("visibilidade e colunasDoNivel no nível 4: só produto + mov_* (sem cor, shooting, serviço-linha, resumo SKU nem grade)", () => {
    const N124 = ["1", "2", "4"];
    const vis4 = camposVisiveis(CAMPOS_EXPORT, ["4"], N124).map((c) => c.key);
    for (const k of ["nome", "ref_sku", "colecao", ...CHAVES_MOV]) expect(vis4, k).toContain(k);
    for (const k of [
      "cor_base", "cor_apelido", "tonalidade", "tamanho",
      "shooting_status", "shooting_data",
      "servico_nome", "servico_fornecedor", "servico_valor", "servico_status",
      "grade_qtd_planejada", "grade_qtd_real",
      ...CHAVES_RESUMO,
    ]) {
      expect(vis4, k).not.toContain(k);
    }

    // colunasDoNivel para aba "Movimentações" remove também colunas dinâmicas gplan__/greal__
    const misto = ["nome", "cor_base", "servico_nome", "tempo_total_etapas_dias", "qtd_movimentacoes", "gplan__40|M", "greal__40|M", "mov_etapa", "mov_dias"];
    expect(colunasDoNivel(misto, "1", CAMPOS_EXPORT)).toEqual(["nome", "servico_nome", "tempo_total_etapas_dias", "qtd_movimentacoes", "gplan__40|M", "greal__40|M"]);
    expect(colunasDoNivel(misto, "2", CAMPOS_EXPORT)).toEqual(["nome", "cor_base", "gplan__40|M", "greal__40|M"]);
    expect(colunasDoNivel(misto, "4", CAMPOS_EXPORT)).toEqual(["nome", "mov_etapa", "mov_dias"]);

    // só colunas mov_* com níveis 1 e 4: o nível 1 fica sem coluna
    expect(niveisSemColuna(["mov_etapa", "mov_dias"], ["1", "4"], CAMPOS_EXPORT)).toEqual(["1"]);
    // dica do outro nível no nível 4 cita grade, cor, serviço e resumo SKU — nunca tamanho nem preco_conjunto
    const dica4 = dicaOutroNivel(CAMPOS_EXPORT, ["4"], N124);
    expect(dica4).toContain("Cor base");
    expect(dica4).toContain("Tempo total nas etapas (dias)");
    expect(dica4).toContain("Quantidade planejada (por tamanho)");
    expect(dica4).not.toContain("Tamanho");
    expect(dica4).not.toContain("Preço do conjunto");
  });

  it("MAPA_EXPORT mapeia todas as 9 colunas novas como null (reimport sem aviso de coluna desconhecida)", () => {
    for (const k of [...CHAVES_RESUMO, ...CHAVES_MOV]) {
      const rotulo = CAMPO_EXPORT_BY_KEY.get(k)!.rotulo;
      expect(Object.prototype.hasOwnProperty.call(MAPA_EXPORT, rotulo), rotulo).toBe(true);
      expect(MAPA_EXPORT[rotulo], rotulo).toBeNull();
    }
    const rot = rotulosDoTipo("produto");
    const campos = ["nome", "ref_sku", "origem", "tempo_total_etapas_dias", "qtd_movimentacoes"];
    const matriz = montarMatriz(
      [{ nome: "Camisa X", ref_sku: "REF01", origem: "revenda", tempo_total_etapas_dias: 5.5, qtd_movimentacoes: 3 }],
      campos,
      rot,
    );
    const res = adaptarExportProdutoDetalhado({ SKU: matriz });
    expect(res.colunasDesconhecidas).toEqual([]);
    expect(res.linhas).toHaveLength(1);
    expect(res.linhas[0]._exportSoLeitura).toMatchObject({
      "Tempo total nas etapas (dias)": "5.5",
      "Nº de movimentações": "3",
    });
  });

  it("montarMatriz mantém mov_dias, tempo_total_etapas_dias e qtd_movimentacoes como células numéricas", () => {
    const rot = rotulosDoTipo("produto");
    const matriz = montarMatriz(
      [{ nome: "Vestido A", mov_etapa: "Em Modelagem", mov_dias: 2.5, mov_em_aberto: "Sim" }],
      ["nome", "mov_etapa", "mov_dias", "mov_em_aberto"],
      rot,
    );
    expect(matriz[0]).toEqual(["Nome", "Etapa", "Dias na etapa", "Etapa atual"]);
    expect(matriz[1]).toEqual(["Vestido A", "Em Modelagem", 2.5, "Sim"]);
    expect(typeof matriz[1][2]).toBe("number");
  });

  it("Visão Geral NÃO oferece nível '4' e cai para nível '1' se a pref compartilhada só tiver ['4']", async () => {
    const k = (chave: string) => `wish360:uipref:export:anon:integracao:${chave}`;
    localStorage.setItem(k("colecao"), JSON.stringify(["Verão"]));
    localStorage.setItem(k("colunas"), JSON.stringify(["nome", "mov_etapa"]));
    localStorage.setItem(k("niveis"), JSON.stringify(["4"]));

    const c = await montar("visao-geral");
    const chamada = rpc.mock.calls.find((a) => a[0] === "exportar_produtos");
    // Caiu para nível "1" (SKU) e não mandou `mov_etapa` (que é só nível 4)!
    expect(chamada?.[1]).toMatchObject({ _niveis: ["1"], _campos: ["nome"] });

    const btnConfig = Array.from(c.querySelectorAll("button")).find((b) => /configurar/i.test(b.textContent ?? "")) as HTMLButtonElement;
    await act(async () => { btnConfig.click(); });
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(document.body.querySelector("#exportar-nivel-1")).toBeTruthy();
    expect(document.body.querySelector("#exportar-nivel-2")).toBeTruthy();
    expect(document.body.querySelector("#exportar-nivel-4")).toBeNull();
    expect(document.body.querySelector("#exportar-col-mov_etapa")).toBeNull();
  });

  it("Exportar dados no nível '4' envia _niveis: ['4'] e exibe prévia das movimentações", async () => {
    const k = (chave: string) => `wish360:uipref:export:anon:integracao:${chave}`;
    localStorage.setItem(k("colecao"), JSON.stringify(["Verão"]));
    localStorage.setItem(k("colunas"), JSON.stringify(["nome", "mov_etapa", "mov_dias"]));
    localStorage.setItem(k("niveis"), JSON.stringify(["4"]));

    const c = await montar("exportar");
    const chamada = rpc.mock.calls.find((a) => a[0] === "exportar_produtos");
    expect(chamada?.[1]).toMatchObject({ _niveis: ["4"], _campos: ["nome", "mov_etapa", "mov_dias"] });
    expect(c.textContent).toContain("4. Movimentações");
    expect(c.textContent).toContain("Em Modelagem");
    expect(c.textContent).toContain("2.5");
  });

  it("Manual do Exportar dados documenta o nível '4. Movimentações' e as colunas de tempo por etapa", () => {
    const texto = JSON.stringify(conteudoDaTela("exportar_dados"));
    expect(texto).toContain("4. Movimentações");
    expect(texto).toContain("Tempo total nas etapas (dias)");
    expect(texto).toContain("Nº de movimentações");
    expect(texto).toContain("Dias na etapa");
    expect(texto).toContain("Quem moveu");
  });
});
