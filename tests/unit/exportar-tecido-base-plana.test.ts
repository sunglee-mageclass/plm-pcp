// @vitest-environment happy-dom
// Deploy D Item 1 — Exportar dados › Tecido: nível "3" ("Base plana (por pedido)") + filtro por Entrada (só na Base plana).
// Testa:
//  - catálogo/visibilidade: Estoque (est_fisico_m, est_previsto_m, est_reservado_m) fora do nível "3" (oculto no Configurar e removido da aba "Base plana");
//    variante (cor_base, cor_apelido, tonalidade, codigo_variante) visível nos níveis "2" e "3";
//  - `argsRpcTecido`: `_entrada` só vai quando "3" está nos níveis e há texto; fora de "3" nunca envia `_entrada`;
//  - `extrairOpcoesEntrada`: deduplicação sem acento/caixa e ordenação natural;
//  - `tecido-por-mes`: `linhasDaPreviaTecido` e `avisoPreviaTecido` nunca achatam nem avisam de falso na Base plana (a aba "3" sai como o servidor manda);
//  - tela (`ExportarDados`): filtro Entrada aparece SÓ quando nível "3" está marcado, oculta grupo Estoque quando SÓ "3" está marcado, envia `_entrada` à RPC e baixa CSV/Excel limpo (sem Estoque e sem achatamento na aba "Base plana").
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as XLSX from "xlsx";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
const opcoes = vi.hoisted(() => ({} as Record<string, unknown[]>));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: (tabela: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { tenant_id: "t1" }, error: null }),
          order: async () => ({ data: opcoes[tabela] ?? [], error: null }),
        }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false, canView: () => true, canEdit: () => true }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const writeFile = vi.hoisted(() => vi.fn());
vi.mock("xlsx-js-style", async (orig) => {
  const m = (await orig()) as { default?: Record<string, unknown> };
  const real = m.default ?? (m as Record<string, unknown>);
  return { default: { ...real, writeFile } };
});

import { ExportarDados } from "@/components/exportar/ExportarDados";
import { argsRpcTecido, extrairOpcoesEntrada, NIVEIS_TECIDO, NOME_ABA_TECIDO } from "@/components/exportar/drivers/tecido";
import { CAMPOS_TECIDO, keysValidasDoTipo, rotulosDoTipo } from "@/lib/exportar/campos-por-tipo";
import { camposVisiveis, colunasDoNivel, dicaOutroNivel } from "@/lib/exportar/visibilidade";
import { achatarTecidoPorMes, avisoPreviaTecido, linhasDaPreviaTecido } from "@/lib/exportar/tecido-por-mes";
import { baixarExport } from "@/lib/integracao/export";

beforeAll(async () => { await import("xlsx-js-style"); }, 30_000);

const ESTOQUE = ["est_fisico_m", "est_previsto_m", "est_reservado_m"];
const VARIANTE = ["cor_base", "cor_apelido", "tonalidade", "codigo_variante"];
const N123 = ["1", "2", "3"];
const PREFIXO = "wish360:uipref:export:anon:";
const semear = (tela: string, chave: string, valor: string[]) => localStorage.setItem(`${PREFIXO}${tela}:${chave}`, JSON.stringify(valor));
const lerPref = (tela: string, chave: string): string[] | null => {
  const raw = localStorage.getItem(`${PREFIXO}${tela}:${chave}`);
  return raw === null ? null : JSON.parse(raw);
};

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  montados.push({ unmount: () => root.unmount(), el: container });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExportarDados, {})));
  });
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return container;
}
async function folgar(n = 4) {
  for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const botaoPorTexto = (raiz: ParentNode, re: RegExp) =>
  Array.from(raiz.querySelectorAll("button")).find((b) => re.test(b.textContent ?? "")) as HTMLButtonElement | undefined;
async function abrirConfig(c: HTMLElement): Promise<HTMLElement> {
  await act(async () => { botaoPorTexto(c, /configurar/i)!.click(); });
  await folgar(2);
  return document.body;
}
const caixaNivel = (d: ParentNode, valor: string) => d.querySelector(`#exportar-nivel-${valor}`) as HTMLButtonElement | null;
async function clicar(el: HTMLElement | null | undefined) {
  expect(el).toBeTruthy();
  await act(async () => { el!.click(); });
  await folgar(3);
}
const chamadasTecido = () => rpc.mock.calls.filter((a) => a[0] === "exportar_tecidos");
const ultimaChamadaTecido = () => chamadasTecido().pop()?.[1] as Record<string, unknown> | undefined;

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});
beforeEach(() => {
  rpc.mockReset();
  writeFile.mockReset();
  for (const k of Object.keys(opcoes)) delete opcoes[k];
  localStorage.clear();
  rpc.mockResolvedValue({ data: null, error: null });
});

describe("funções puras — Base plana (nível 3) e filtro por Entrada", () => {
  it("NIVEIS_TECIDO e NOME_ABA_TECIDO expõem o nível 3 sem alterar 1 e 2", () => {
    expect(NIVEIS_TECIDO.map((n) => n.valor)).toEqual(["1", "2", "3"]);
    expect(NIVEIS_TECIDO[2].rotulo).toBe("3. Base plana (por pedido)");
    expect(NOME_ABA_TECIDO).toEqual({ "1": "Cabeçalho", "2": "Até variante", "3": "Base plana" });
  });

  it("visibilidade: só nível 3 oculta Estoque (32 colunas), mantém Variante e aponta Estoque na dica do outro nível", () => {
    const vis3 = camposVisiveis(CAMPOS_TECIDO, ["3"], N123).map((c) => c.key);
    expect(vis3).toHaveLength(32);
    for (const k of ESTOQUE) expect(vis3, k).not.toContain(k);
    for (const k of VARIANTE) expect(vis3, k).toContain(k);
    expect(vis3).toContain("oc_recebido_m");
    expect(vis3).toContain("oc_a_receber_m");
    expect(vis3).toContain("oc_cancelado_m");
    expect(vis3).toContain("cq_ok_m");
    expect(vis3).toContain("oc_numero_pedido");
    expect(vis3).toContain("oc_entrada");
    expect(dicaOutroNivel(CAMPOS_TECIDO, ["3"], N123)).toEqual(["Estoque físico (m)", "Estoque previsto (m)", "Reservado (m)"]);
  });

  it("colunasDoNivel('3') remove Estoque mesmo quando a RPC recebeu união de colunas (ex.: níveis 2 + 3)", () => {
    const cols = ["nome", "cor_base", "est_fisico_m", "est_previsto_m", "est_reservado_m", "oc_recebido_m", "cq_ok_m"];
    expect(colunasDoNivel(cols, "3", CAMPOS_TECIDO)).toEqual(["nome", "cor_base", "oc_recebido_m", "cq_ok_m"]);
    expect(colunasDoNivel(cols, "2", CAMPOS_TECIDO)).toEqual(cols);
  });

  it("argsRpcTecido: envia `_entrada` SOMENTE quando nível '3' está marcado e há texto não vazio", () => {
    expect(argsRpcTecido({ categoria: "__todos__", entrada: "Verão 27" }, ["nome"], ["1"], 50)).toEqual({
      _categoria: null, _campos: ["nome"], _niveis: ["1"], _limite: 50,
    });
    expect(argsRpcTecido({ categoria: "__todos__", entrada: "Verão 27" }, ["nome"], ["2"], 50)).toEqual({
      _categoria: null, _campos: ["nome"], _niveis: ["2"], _limite: 50,
    });
    expect(argsRpcTecido({ categoria: "__todos__", entrada: "   " }, ["nome"], ["3"], 50)).toEqual({
      _categoria: null, _campos: ["nome"], _niveis: ["3"], _limite: 50,
    });
    expect(argsRpcTecido({ categoria: "__todos__", entrada: " Verão 27 " }, ["nome"], ["3"], 50)).toEqual({
      _categoria: null, _campos: ["nome"], _niveis: ["3"], _limite: 50, _entrada: "Verão 27",
    });
    expect(argsRpcTecido({ categoria: "cat-1", entrada: "Resort 27" }, ["nome"], ["2", "3"], null)).toEqual({
      _categoria: "cat-1", _campos: ["nome"], _niveis: ["2", "3"], _limite: null, _entrada: "Resort 27",
    });
  });

  it("extrairOpcoesEntrada: deduplica sem acento/caixa e ordena naturalmente", () => {
    expect(extrairOpcoesEntrada([
      { entrada: "Resort 27 R2", entrada_colecao: "Resort 27", entrada_subcolecao: "R2", entrada_ano: "2027" },
      { entrada: "  resort 27 r2 ", entrada_colecao: "RESORT 27", entrada_subcolecao: "R10", entrada_ano: "2026" },
      { entrada: null, entrada_colecao: "Verão", entrada_subcolecao: null, entrada_ano: "" },
    ])).toEqual(["2026", "2027", "R2", "R10", "Resort 27", "Resort 27 R2", "Verão"]);
  });

  it("tecido-por-mes: nível '3' nunca é achatado nem ganha avisos falsos de Nº do pedido/Entrada (a Base plana sai como o servidor manda, mesmo com o modo por mês marcado)", () => {
    const linhas = [
      { nome: "Viscose", cor_base: "Azul", oc_numero_pedido: "OC-1", oc_recebido_m: 100, _linha: "variante", _tipo: "Tecido" },
      { nome: "Forro X", cor_base: "Preto", oc_numero_pedido: "OC-2", oc_recebido_m: 40, _linha: "variante", _tipo: "Forro" },
    ];
    // a prévia da aba "3" mostra as linhas como vieram (o achatamento é só da aba do nível 2) — com o nível 3 sozinho ou junto do 2
    expect(linhasDaPreviaTecido({ nivel: "3", linhas, colunas: ["nome", "mes", "ano", "oc_recebido_m"], niveis: ["2", "3"] })).toEqual(linhas);
    expect(linhasDaPreviaTecido({ nivel: "3", linhas, colunas: ["nome", "mes", "ano", "oc_recebido_m"], niveis: ["3"] })).toEqual(linhas);
    expect(avisoPreviaTecido(["nome", "oc_numero_pedido", "oc_entrada"], ["3"])).toBeNull();
    expect(avisoPreviaTecido(["nome", "mes", "ano", "oc_recebido_m", "oc_numero_pedido", "oc_entrada"], ["3"])).toBeNull();
    // sem nenhuma linha de mês no servidor, o achatamento do nível 2 não toca em linhas sem a meta `_linha` (a Base plana não tem `_linha`)
    const planas = [{ nome: "Viscose", oc_numero_pedido: "OC-10", oc_recebido_m: 100 }];
    expect(achatarTecidoPorMes(planas)).toEqual(planas);
  });
});

describe("tela Configurar e Baixar — Base plana + filtro por Entrada", () => {
  const LINHAS_N3 = [
    { nome: "Viscose", cor_base: "Azul", oc_numero_pedido: "OC-10", oc_entrada: "Verão 27 R1", oc_recebido_m: 100, oc_a_receber_m: 0, est_fisico_m: null },
    { nome: "Viscose", cor_base: "Azul", oc_numero_pedido: "OC-11", oc_entrada: "Verão 27 R1", oc_recebido_m: 0, oc_a_receber_m: 50, est_fisico_m: null },
  ];

  it("filtro de Entrada NÃO aparece nos níveis 1/2 e APARECE ao marcar nível 3; grupo Estoque some quando só 3 está marcada", async () => {
    opcoes.ocs_tecido = [{ entrada: "Verão 27 R1", entrada_colecao: "Verão 27", entrada_subcolecao: "R1", entrada_ano: "2027" }];
    semear("tipo", "tipo", ["tecido"]);
    semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "colunas", ["nome", "cor_base", "est_fisico_m", "oc_recebido_m", "oc_numero_pedido", "oc_entrada"]);
    semear("tecido", "niveis", ["2"]);
    rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) =>
      nome === "exportar_tecidos"
        ? { data: { colunas: args._campos as string[], total: 1, niveis: { "2": [{ nome: "Viscose" }], "3": LINHAS_N3 } }, error: null }
        : { data: null, error: null });

    const c = await montar();
    const d = await abrirConfig(c);
    // Só nível 2: sem filtro de Entrada, grupo Estoque visível
    expect(d.querySelector('[data-testid="filtro-entrada-base-plana"]')).toBeNull();
    expect(Array.from(d.querySelectorAll("h3")).map((h) => h.textContent)).toContain("Estoque");

    // Marca nível 3 e desmarca nível 2 -> só Base plana
    await clicar(caixaNivel(d, "3"));
    expect(d.querySelector('[data-testid="filtro-entrada-base-plana"]')).toBeTruthy();
    await clicar(caixaNivel(d, "2"));
    expect(Array.from(d.querySelectorAll("h3")).map((h) => h.textContent)).not.toContain("Estoque");
    // Pref preservou est_fisico_m (ocultar != apagar), mas a RPC não a recebeu
    expect(lerPref("tecido", "colunas")).toContain("est_fisico_m");
    expect(ultimaChamadaTecido()?._campos).not.toContain("est_fisico_m");
    expect(ultimaChamadaTecido()?._campos).toContain("cor_base");
    expect(ultimaChamadaTecido()?._niveis).toEqual(["3"]);
    // Datalist carregou as entradas da loja
    const opts = Array.from(d.querySelectorAll("#exportar-tecido-entrada-opcoes option")).map((o) => o.getAttribute("value"));
    expect(opts).toContain("Verão 27 R1");
    expect(opts).toContain("Verão 27");
  });

  it("Entrada preenchida vai em `_entrada` na Base plana e some ao desmarcar o nível 3", async () => {
    semear("tipo", "tipo", ["tecido"]);
    semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "entrada", ["Verão 27"]);
    semear("tecido", "colunas", ["nome", "oc_numero_pedido", "oc_recebido_m"]);
    semear("tecido", "niveis", ["3"]);
    rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) =>
      nome === "exportar_tecidos"
        ? { data: { colunas: args._campos as string[], total: 1, niveis: { "1": [{ nome: "Viscose" }], "3": LINHAS_N3 } }, error: null }
        : { data: null, error: null });

    const c = await montar();
    expect(ultimaChamadaTecido()).toEqual({
      _categoria: null,
      _campos: ["nome", "oc_recebido_m", "oc_numero_pedido"],
      _niveis: ["3"],
      _limite: 50,
      _entrada: "Verão 27",
    });
    expect(c.querySelector('[data-testid="aviso-previa"]')).toBeNull();

    // Troca para nível 1: filtro some e `_entrada` não é mais enviado (pref guardada)
    const d = await abrirConfig(c);
    await clicar(caixaNivel(d, "1"));
    await clicar(caixaNivel(d, "3"));
    expect(d.querySelector('[data-testid="filtro-entrada-base-plana"]')).toBeNull();
    expect(ultimaChamadaTecido()).not.toHaveProperty("_entrada");
    expect(lerPref("tecido", "entrada")).toEqual(["Verão 27"]);
  });

  it("baixarExport com níveis 2 + 3 no modo por mês: aba 'Até variante' sai achatada (1 linha por variante × mês, com Estoque e sem total); aba 'Base plana' sai 100% plana (sem Estoque e sem achatar)", async () => {
    let escrito: { wb: XLSX.WorkBook; nome: string } | null = null;
    writeFile.mockImplementation((wb: XLSX.WorkBook, nome: string) => { escrito = { wb, nome }; });
    const cols = ["nome", "mes", "ano", "est_fisico_m", "oc_recebido_m", "oc_numero_pedido"];
    const dados = {
      colunas: cols,
      niveis: {
        "2": [
          { nome: "Viscose", mes: null, ano: null, est_fisico_m: 80, oc_recebido_m: 100, oc_numero_pedido: null, _linha: "artigo", _tipo: "Tecido" },
          { nome: "Viscose", mes: null, ano: null, est_fisico_m: 80, oc_recebido_m: 100, oc_numero_pedido: null, _linha: "variante", _tipo: "Tecido" },
          { nome: null, mes: "Janeiro", ano: "2026", est_fisico_m: null, oc_recebido_m: 100, oc_numero_pedido: null, _linha: "mes", _tipo: "Tecido" },
        ],
        "3": [
          { nome: "Viscose", mes: "Janeiro", ano: "2026", est_fisico_m: null, oc_recebido_m: 100, oc_numero_pedido: "OC-10" },
        ],
      },
    };
    // o que o `prepararArquivo` do driver faz no modo por mês: acha a aba "2" (e só ela) antes do `baixarExport`
    const preparados = { ...dados, niveis: { ...dados.niveis, "2": achatarTecidoPorMes(dados.niveis["2"]) } };
    await baixarExport(preparados, ["2", "3"], "tecidos-20261221-1000", {
      rotulos: rotulosDoTipo("tecido"),
      nomeAba: NOME_ABA_TECIDO,
      keysValidas: keysValidasDoTipo("tecido"),
      catalogo: CAMPOS_TECIDO,
    });
    expect(escrito!.nome).toBe("tecidos-20261221-1000.xlsx");
    expect(escrito!.wb.SheetNames).toEqual(["Até variante", "Base plana"]);
    const aba2 = XLSX.utils.sheet_to_json(escrito!.wb.Sheets["Até variante"], { header: 1, raw: true }) as unknown[][];
    const aba3 = XLSX.utils.sheet_to_json(escrito!.wb.Sheets["Base plana"], { header: 1, raw: true }) as unknown[][];
    // Aba 2 tem Estoque físico, 1 linha (a variante × Janeiro, com o nome e o estoque dela) e NENHUM total
    expect(aba2[0]).toContain("Estoque físico (m)");
    expect(aba2).toHaveLength(2);
    expect(aba2[1]).toEqual(["Viscose", "Janeiro", "2026", 80, 100, ""]);
    expect(aba2.some((r) => String(r[0] ?? "").startsWith("Total"))).toBe(false);
    // Aba 3 NÃO tem Estoque físico nem Total geral (1 cabeçalho + 1 linha plana)
    expect(aba3[0]).not.toContain("Estoque físico (m)");
    expect(aba3).toHaveLength(2);
    expect(aba3[1]).toEqual(["Viscose", "Janeiro", "2026", 100, "OC-10"]);
  });
});
