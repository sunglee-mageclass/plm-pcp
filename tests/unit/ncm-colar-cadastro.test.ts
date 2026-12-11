// @vitest-environment happy-dom
// NCM — colar num campo que JÁ tem valor (re-review I-1b), no Cadastro › Tecidos (Sheet real, `TecidoDetailSheet`): o navegador junta o colado ao
// que já está no campo; `aoColarNcm` cancela o colar nativo quando o colado traz um NCM de 8 números e o campo inteiro VIRA esse NCM.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createContext, createElement, useContext } from "react";
import { createRoot } from "react-dom/client";
import { PLACEHOLDER_NCM } from "@/lib/ncm";
import { colar } from "./colar-ncm-helper";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let NCM_DO_SERVIDOR: string | null = "6104.4300";
const artigo = () => ({
  id: "art1", nome: "Tecido Teste", empresa_id: null, representante_id: null, largura_estimada: null, categoria_tecido_id: null,
  composicao: null, mes_id: null, ano_id: null, preco: 10, rendimento: null, preco_por_metro: null, unidade_medida: "metro",
  ncm: NCM_DO_SERVIDOR, historico_precos: [], rev: 1,
});
function chain(dados: () => unknown) {
  const c: any = {
    select: () => c, eq: () => c, order: () => c, update: () => c, insert: () => c, single: () => c, maybeSingle: () => c,
    then: (res: (v: unknown) => unknown) => res({ data: dados(), error: null }),
  };
  return c;
}
const supabaseMock = {
  rpc: async () => ({ data: null, error: null }),
  from: (t: string) => chain(() => (t === "artigos" ? artigo() : [])),
  storage: { from: () => ({ upload: vi.fn(), remove: vi.fn() }) },
  channel: () => ({ on: () => ({ subscribe: () => ({}) }), subscribe: () => ({}), unsubscribe: vi.fn() }),
  removeChannel: vi.fn(),
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const flush = (ms = 40) => act(async () => { await sleep(ms); });

async function montar() {
  vi.resetModules();
  vi.doMock("@/integrations/supabase/client", () => ({ supabase: supabaseMock }));
  vi.doMock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
  vi.doMock("@tanstack/react-router", () => ({
    createFileRoute: () => () => ({ useParams: () => ({ artigoId: "art1" }) }),
    Link: (p: any) => createElement("a", null, p.children),
    useNavigate: () => vi.fn(),
    useBlocker: () => ({ status: "idle" as const, proceed: vi.fn(), reset: vi.fn() }),
  }));
  vi.doMock("@/hooks/useSignedUrl", () => ({ useSignedUrl: () => null, VARIANT_BUCKET: "variantes" }));
  vi.doMock("@/hooks/useColabRegistro", () => ({ useColabRegistro: () => ({ presentes: [] }) }));
  vi.doMock("@/components/shared/ColabPresenceOverlay", () => ({ ColabPresenceOverlay: () => null }));
  vi.doMock("@/components/shared/Breadcrumb", () => ({ Breadcrumb: () => null }));
  vi.doMock("@/components/shared/FornecedorSelect", () => ({ FornecedorSelect: () => null }));
  vi.doMock("@/components/shared/EtiquetaLavagemArtigo", () => ({ EtiquetaLavagemArtigoEditor: () => null }));
  vi.doMock("@/components/tecido/EnderecoEditor", () => ({ EnderecoConsolidadoEditor: () => null, useEnderecosRollup: () => ({ data: new Map() }) }));
  vi.doMock("@/components/ui/select", () => {
    const Ctx = createContext<{ onValueChange?: (v: string) => void }>({});
    return {
      Select: (p: any) => createElement(Ctx.Provider, { value: { onValueChange: p.onValueChange } }, createElement("div", { "data-select": "" }, p.children)),
      SelectTrigger: () => null, SelectValue: () => null,
      SelectContent: (p: any) => createElement("div", null, p.children),
      SelectItem: (p: any) => { const c = useContext(Ctx); return createElement("button", { type: "button", onClick: () => c.onValueChange?.(p.value) }, p.children); },
    };
  });
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { TecidoDetailSheet } = await import("@/routes/_authenticated/cadastro.tecidos.$artigoId");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(TecidoDetailSheet, { openId: "art1", onClose: vi.fn() })));
  });
  for (let i = 0; i < 40 && !campoNcm(); i++) await flush(50);
  return { desmontar: async () => { await act(async () => { root.unmount(); }); container.remove(); } };
}
// O Sheet é portal no <body>: tudo é consultado em `document`.
const campoNcm = () => document.querySelector<HTMLInputElement>(`input[placeholder="${PLACEHOLDER_NCM}"]`);
const digitar = (el: HTMLInputElement, valor: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  return act(async () => { set.call(el, valor); el.dispatchEvent(new Event("input", { bubbles: true })); });
};

beforeEach(() => { document.body.innerHTML = ""; NCM_DO_SERVIDOR = "6104.4300"; });

describe("Cadastro › Tecidos (Sheet): colar NCM num campo que já tem valor", () => {
  it("campo com NCM legado ('6104.4300'): colar '6204.43.00' faz o campo virar '62044300' (antes juntava: '43006204')", async () => {
    const t = await montar();
    expect(campoNcm()!.value).toBe("6104.4300"); // o valor antigo aparece como veio
    const prevenido = await colar(campoNcm()!, "6204.43.00");
    expect(prevenido).toBe(true);
    expect(campoNcm()!.value).toBe("62044300");
    expect(campoNcm()!.getAttribute("aria-invalid")).toBeNull();
    await t.desmontar();
  });

  it("campo com NCM de 8 números e colar com REF junto: o NCM com ponto ganha; colar parcial ('43.00' num '6104') segue o fluxo normal", async () => {
    NCM_DO_SERVIDOR = "61044300";
    const t = await montar();
    await colar(campoNcm()!, "VECM10000123 5806.20.00");
    expect(campoNcm()!.value).toBe("58062000");
    await digitar(campoNcm()!, "6104");
    const prevenido = await colar(campoNcm()!, "43.00");
    expect(prevenido).toBe(false);
    expect(campoNcm()!.value).toBe("61044300");
    await t.desmontar();
  });
});
