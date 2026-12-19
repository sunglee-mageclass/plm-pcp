// @vitest-environment happy-dom
// [loss-geral T5 · decisões E1–E4] Explosão REAL em happy-dom: o "a separar" (aviamento) e o "a enviar" (insumo) NASCEM VAZIOS; vazio é vazio, 0 é 0.
//   - o que o CAD tem sai igual na tela (NULL = campo em branco; 0 = "0,00"; 164,32 = "164,32") e a necessária (com perda) fica ao lado, sem entrar no campo;
//   - grupo de aviamento SEM linha no CAD: campo desabilitado (sem data-colab-path: Enter/Tab pulam) e fora do payload;
//   - o Salvar manda `null` para vazio, `0` para 0, o número para o número, e `fmt: 2` (o site novo); apagar um campo conferido volta a `null`, nunca a 0;
//   - depois do Salvar o servidor devolve NULL e a tela continua em branco (não vira 0).
// O RPC falso (explosao-fake.ts) já tem a semântica do servidor NOVO (Task 6): null grava NULL.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";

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
import { montar, esperar, aguardar, digitar, clicar } from "./dom-helpers";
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
const rpcs = (nome: string) => FAKE.chamadas.filter((c) => c.tabela === `rpc:${nome}`);
/** Necessária (célula "Qtd necessária") da MESMA linha do campo. */
const necessariaDe = (campo: HTMLInputElement | null) => campo?.closest("tr")?.querySelector('td[data-label="Qtd necessária"]')?.textContent?.trim() ?? null;
/** Campos DESABILITADOS da coluna "a separar/enviar" (só o grupo sem linha no CAD). */
const desabilitados = () => Array.from(document.querySelectorAll<HTMLInputElement>('td[data-label="A separar/enviar"] input:disabled'));

async function abrir() {
  const m = await montar(createElement(QueryClientProvider, { client: novoQc() }, createElement(SidebarProvider, null,
    createElement(ExplosaoDetail, { modeloId: "m1", onEnviado: () => {}, onClose: () => {} }))));
  desmontar = m.desmontar;
  await aguardar(() => !!avi("av1") && !!eti("ce1") && !salvarBtn().every((b) => b.disabled), "Explosão carregada e editável", 5000);
}
async function salvar() { await clicar(salvarBtn().find((b) => !b.disabled)!); await aguardar(() => rpcs("salvar_explosao").length > 0, "salvar_explosao chamado", 4000); }
const ultimoPayload = () => rpcs("salvar_explosao").at(-1)!.payload as { _aviamentos: any[]; _etiquetas: any[] };
const doAvi = (p: { _aviamentos: any[] }, id: string) => p._aviamentos.find((x) => x.aviamento_id === id);
const doEti = (p: { _etiquetas: any[] }, id: string) => p._etiquetas.find((x) => x.id === id);

describe("[loss-geral T5] Explosão — vazio é vazio, 0 é 0", () => {
  it("o CAD aparece como está: NULL = campo em branco (nunca a necessária), 0 = '0,00', número = o número; a necessária (com perda) fica ao lado", async () => {
    await abrir();
    expect(avi("av1")!.value).toBe(""); // vazio: nem a base (100) nem a necessária (105)
    expect(necessariaDe(avi("av1"))).toBe("105,00"); // consumo 1 × 100 × 1,05
    expect(avi("av2")!.value).toBe("164,32"); // [RF-3] valor gravado sai idêntico
    expect(avi("av4")!.value).toBe("0,00"); // 0 é conferido
    expect(eti("ce1")!.value).toBe("");
    expect(eti("ce2")!.value).toBe("5,00");
    expect(eti("ce3")!.value).toBe("0,00");
  });

  it("grupo SEM linha no CAD: campo desabilitado e FORA da navegação por Enter/Tab; o aviso 'Salve o card no Planejamento' existe", async () => {
    await abrir();
    expect(avi("av3")).toBeNull(); // sem data-colab-path
    expect(desabilitados()).toHaveLength(1);
    const campo = desabilitados()[0];
    expect(campo.value).toBe("");
    expect(necessariaDe(campo)).toBe("100,00"); // a necessária do grupo segue calculada
    expect(campo.closest("tr")!.querySelector('[aria-label="Por que não dá para preencher"]')).not.toBeNull();
  });

  it("Salvar sem mexer: vazio vai como null, 0 como 0, o número como o número, com fmt 2; o grupo sem linha no CAD não vai", async () => {
    await abrir();
    await salvar();
    const p = ultimoPayload();
    expect(doAvi(p, "av1")).toMatchObject({ quantidade_separar: null, fmt: 2 });
    expect(doAvi(p, "av2")).toMatchObject({ quantidade_separar: 164.32, fmt: 2 });
    expect(doAvi(p, "av4")).toMatchObject({ quantidade_separar: 0, fmt: 2 });
    expect(doAvi(p, "av3")).toBeUndefined();
    expect(doEti(p, "ce1")).toMatchObject({ quantidade_enviar: null, fmt: 2 });
    expect(doEti(p, "ce2")).toMatchObject({ quantidade_enviar: 5, fmt: 2 });
    expect(doEti(p, "ce3")).toMatchObject({ quantidade_enviar: 0, fmt: 2 });
    // o servidor devolveu NULL e a tela segue em branco
    await aguardar(() => FAKE.linhas.cad_aviamentos.find((r) => r.id === "ca1")!.quantidade_separar === null, "gravou NULL", 2000);
    await esperar(150);
    expect(avi("av1")?.value ?? "").toBe("");
  });

  it("digitar 0 num campo vazio grava 0 (conferido); apagar um campo conferido volta a null (vazio), nunca a 0", async () => {
    await abrir();
    await digitar(avi("av1")!, "0");
    await digitar(eti("ce1")!, "0");
    await digitar(avi("av2")!, "");
    await digitar(eti("ce2")!, "");
    await salvar();
    const p = ultimoPayload();
    expect(doAvi(p, "av1")!.quantidade_separar).toBe(0);
    expect(doEti(p, "ce1")!.quantidade_enviar).toBe(0);
    expect(doAvi(p, "av2")!.quantidade_separar).toBeNull();
    expect(doEti(p, "ce2")!.quantidade_enviar).toBeNull();
    expect(FAKE.linhas.cad_aviamentos.find((r) => r.id === "ca1")!.quantidade_separar).toBe(0);
    expect(FAKE.linhas.cad_aviamentos.find((r) => r.id === "ca2")!.quantidade_separar).toBeNull();
  });

  it("digitar vírgula e negativo: '12,5' grava 12,5; '-3' grava 0 (o campo nunca guardou negativo)", async () => {
    await abrir();
    await digitar(avi("av1")!, "12,5");
    await digitar(eti("ce1")!, "-3");
    await salvar();
    const p = ultimoPayload();
    expect(doAvi(p, "av1")!.quantidade_separar).toBe(12.5);
    expect(doEti(p, "ce1")!.quantidade_enviar).toBe(0);
  });
});

describe("[loss-geral T5] anti-regressão (fonte): nada pré-preenche o campo", () => {
  const src = (p: string) => readFileSync(p, "utf8");
  const SRC = src("src/components/producao/explosao/ExplosaoDetail.tsx");

  it("ExplosaoDetail: nenhum `?? quantidade` / `?? 0` nos caminhos do 'a separar' e do 'a enviar'; blobs e estados aceitam null", () => {
    expect(SRC).not.toMatch(/init\[l\.id\] = l\.aEnviar \?\? 0/);
    expect(SRC).not.toMatch(/quantidade_enviar: l\.aEnviar \?\? 0/);
    expect(SRC).not.toMatch(/\?\? l\.quantidade\b/);
    expect(SRC).not.toMatch(/Number\(c\.quantidade_separar \?\? 0\)/);
    expect(SRC).not.toMatch(/Number\(e\.quantidade_enviar \?\? 0\)/);
    expect(SRC).toContain("useState<Record<string, Conferido>>({})");
    expect(SRC).toContain("separarPorGrupoDoCad(");
    expect(SRC).toMatch(/quantidade_separar: l\.aSeparar,\s+fmt: 2/);
    expect(SRC).toContain("quantidade_enviar: l.aEnviar, fmt: 2");
    expect(SRC).toMatch(/\.filter\(\(l\) => !l\.semLinhaCad\)/);
  });

  it("as 2 seções: sem blankZero, com keepEmpty e conferidoDeTexto no onChange", () => {
    for (const f of ["src/components/producao/explosao/ExplosaoAviamentosSection.tsx", "src/components/producao/explosao/ExplosaoInsumosSection.tsx"]) {
      const s = src(f);
      expect(s, f).not.toContain("blankZero");
      expect(s, f).toContain("keepEmpty");
      expect(s, f).toContain("conferidoDeTexto(e.target.value)");
    }
  });
});
