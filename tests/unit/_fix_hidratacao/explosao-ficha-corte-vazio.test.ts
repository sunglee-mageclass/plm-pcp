// @vitest-environment happy-dom
// [loss-geral T16 · §12.7] Ficha de Corte IMPRESSA pela Explosão (o `CadFichaCorte` que a Explosão deixa montado e oculto para o botão Imprimir):
// o "a separar" que ninguém conferiu sai em BRANCO (para preencher à mão), 0 conferido sai "0,00" e o número sai o número — igual ao que a tela da
// Explosão mostra, inclusive o que a pessoa acabou de digitar (a ficha impressa espelha a tela, com as edições).
//   - NULL = branco; 0 = "0,00"; 164,32 = "164,32"; grupo SEM linha no CAD = branco (nada a conferir ainda);
//   - a "Quantidade Planejada" ao lado segue a necessária com a perda;
//   - digitar 0 num campo vazio vira "0,00" na ficha; apagar um campo conferido volta a branco (nunca 0).
// (A Explosão não passa `etiquetas` ao `CadFichaCorte`: a ficha dela não imprime insumos — os insumos são cobertos em tests/unit/ficha-a-enviar-vazio.test.ts.)
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));

vi.mock("@/integrations/supabase/client", async () => {
  const { FAKE } = await import("./fake-supabase");
  const { rpcExplosao } = await import("./explosao-fake");
  return { supabase: { ...FAKE.supabase, rpc: (nome: string, args: unknown) => rpcExplosao(nome, args) } };
});
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: true, isSuperAdmin: false, isTenantAdmin: true, permissions: [],
    canView: () => true, canEdit: () => true, loading: false, signOut: async () => {},
  };
  return { useAuth: () => AUTH };
});
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("@/hooks/useTenantModules", () => {
  const modules = { cadastro: true, criacao: true, entrada_saida: true, producao: true, financeiro: true, dashboard: true, otb: false, produto_acabado: false, produto_importado: false, etapas_pl: false };
  return { useTenantModules: () => ({ modules, isModuleEnabled: (k: string) => !!(modules as any)[k], isStockOnly: false, firstActiveModulePath: "/", isLoading: false }) };
});
vi.mock("@tanstack/react-router", async (orig) => {
  const m: any = await orig();
  const { createElement } = await import("react");
  return {
    ...m,
    Link: (p: any) => createElement("a", { href: String(p.to ?? "") }, p.children),
    Navigate: () => null,
    useNavigate: () => () => {},
    useBlocker: () => ({ status: "idle", proceed() {}, reset() {} }),
  };
});
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { resetCtl } from "./explosao-fake";
import { montar, aguardar, digitar } from "./dom-helpers";
import { ExplosaoDetail } from "@/components/producao/explosao/ExplosaoDetail";
import { SidebarProvider } from "@/components/ui/sidebar";

let desmontar: (() => Promise<void>) | null = null;
beforeEach(() => {
  FAKE.reset();
  resetCtl();
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{ id: "m1", nome: "BLUSA", ref: "R1", colecao: "C", origem: "interno", tenant_id: "t1" }];
  FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1", rev: 1, enviado_corte: false }];
  FAKE.linhas.cad_tecidos = [{
    id: "t1", cad_id: "c1", numero: 1, tipo: "tecido", artigo_id: "a1", consumo_cad: 1, loss_percent_cad: 0, tamanho_folha: 1,
    artigos: { nome: "Linho", preco_por_metro: 5, unidade_medida: "m" },
    cad_tecido_variantes: [{ id: "v1", variante_tecido_id: "vt1", ordem: 1, multiplicador: 1, quantidade_folhas: 2, metragem_planejada: 10, metragem_enviada: 3 }],
  }];
  // grade total 100: o consumo 1 com perda de 5% dá necessária 105 (base 100)
  FAKE.linhas.cad_grades = [{ cad_id: "c1", variante_numero: 1, grades_planejadas: { P: 100 }, grade_total_planejada: 100 }];
  FAKE.linhas.modelo_aviamentos = [
    { id: "ma1", modelo_id: "m1", numero: 1, consumo: 1, loss_percent: 5, aviamento_id: "av1", variante_aviamento_id: null, aviamentos: { codigo_nome: "Botao" } },
    { id: "ma2", modelo_id: "m1", numero: 2, consumo: 1, loss_percent: 0, aviamento_id: "av2", variante_aviamento_id: null, aviamentos: { codigo_nome: "Ziper" } },
    { id: "ma3", modelo_id: "m1", numero: 3, consumo: 1, loss_percent: 0, aviamento_id: "av3", variante_aviamento_id: null, aviamentos: { codigo_nome: "Linha" } },
    { id: "ma4", modelo_id: "m1", numero: 4, consumo: 1, loss_percent: 0, aviamento_id: "av4", variante_aviamento_id: null, aviamentos: { codigo_nome: "Fita" } },
  ];
  FAKE.linhas.cad_aviamentos = [
    { id: "ca1", cad_id: "c1", aviamento_id: "av1", variante_aviamento_id: null, quantidade_separar: null }, // vazio
    { id: "ca2", cad_id: "c1", aviamento_id: "av2", variante_aviamento_id: null, quantidade_separar: 164.32 }, // conferido
    // av3 (Linha): SEM linha no CAD
    { id: "ca4", cad_id: "c1", aviamento_id: "av4", variante_aviamento_id: null, quantidade_separar: 0 }, // conferido 0
  ];
  FAKE.linhas.cad_etiquetas = [
    { id: "ce1", cad_id: "c1", etiqueta_id: "e1", consumo: 1, quantidade_planejada: 100, quantidade_enviar: null, etiquetas: { nome: "Marca" } },
    { id: "ce2", cad_id: "c1", etiqueta_id: "e2", consumo: 1, quantidade_planejada: 100, quantidade_enviar: 5, etiquetas: { nome: "Lavagem" } },
    { id: "ce3", cad_id: "c1", etiqueta_id: "e3", consumo: 1, quantidade_planejada: 100, quantidade_enviar: 0, etiquetas: { nome: "Cartela" } },
  ];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", tamanhos_grade: ["P"] }];
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });


const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const salvarBtn = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter((b) => (b.textContent ?? "").includes("Salvar rascunho") || b.getAttribute("aria-label") === "Salvar rascunho");
const avi = (id: string) => document.querySelector<HTMLInputElement>(`input[data-colab-path="expl-avi-sep:${id}:__sem__"]`);
const eti = (id: string) => document.querySelector<HTMLInputElement>(`input[data-colab-path="expl-eti-env:${id}"]`);
const celulas = (tr: Element) => Array.from(tr.querySelectorAll("td")).map((td) => (td.textContent ?? "").trim());
/** A Ficha de Corte oculta que a Explosão deixa no documento (só aparece no @media print). */
const fichaImpressa = () => document.querySelector(".print-area");
/** Linha do aviamento na ficha impressa: [Aviamento, Variante, Consumo, Quantidade Planejada, Quantidade a Enviar]. */
const linhaImpressa = (nome: string) => Array.from(fichaImpressa()?.querySelectorAll("tr") ?? []).map(celulas).find((c) => c[0] === nome);

async function abrir() {
  const m = await montar(createElement(QueryClientProvider, { client: novoQc() }, createElement(SidebarProvider, null,
    createElement(ExplosaoDetail, { modeloId: "m1", onEnviado: () => {}, onClose: () => {} }))));
  desmontar = m.desmontar;
  await aguardar(() => !!avi("av1") && !!eti("ce1") && !salvarBtn().every((b) => b.disabled), "Explosão carregada e editável", 5000);
}

describe("[loss-geral T16] Ficha de Corte impressa pela Explosão — vazio sai em branco", () => {
  it("imprime 1 ficha: NULL = branco; 0 = '0,00'; 164,32 = '164,32'; grupo sem linha no CAD = branco; a planejada (com a perda) fica", async () => {
    await abrir();
    expect(fichaImpressa()).not.toBeNull();
    expect(fichaImpressa()!.textContent).toContain("FICHA DE CORTE");
    expect(linhaImpressa("Botao")).toEqual(["Botao", "—", "1,00", "105,00", ""]); // vazio: nem a base (100) nem a necessária (105)
    expect(linhaImpressa("Ziper")).toEqual(["Ziper", "—", "1,00", "100,00", "164,32"]);
    expect(linhaImpressa("Linha")).toEqual(["Linha", "—", "1,00", "100,00", ""]); // grupo sem linha no CAD
    expect(linhaImpressa("Fita")).toEqual(["Fita", "—", "1,00", "100,00", "0,00"]); // 0 é conferido
  });

  it("a ficha espelha o que está na tela: digitar 0 no campo vazio vira '0,00'; apagar o campo conferido volta a branco (nunca 0)", async () => {
    await abrir();
    await digitar(avi("av1")!, "0");
    await digitar(avi("av2")!, "");
    await aguardar(() => linhaImpressa("Botao")?.[4] === "0,00", "ficha com o 0 digitado", 2000);
    expect(linhaImpressa("Ziper")![4]).toBe("");
    await digitar(avi("av1")!, "12,5");
    await aguardar(() => linhaImpressa("Botao")?.[4] === "12,50", "ficha com o 12,5 digitado", 2000);
  });
});
