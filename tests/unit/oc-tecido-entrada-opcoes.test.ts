// @vitest-environment happy-dom
// OC Tecido › Entrada: o hook das OPÇÕES (RPC `opcoes_entrada_oc_tecido`). Render real com QueryClient (react-query) e supabase mockado.
//   queryKey por loja · lê só com loja · erro SOBE (nunca "sem opções" por engano) · 1ª carga com falha = `erro` + "Tentar de novo" ·
//   falha de refetch mantém o último dado bom · a resposta crua é normalizada (listas ausentes = vazias; linha inválida descartada).
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.hoisted(() => vi.fn());
const tenant = vi.hoisted(() => ({ id: "t-1" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: rpcMock } }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => tenant.id }));

const { useOpcoesEntradaOc } = await import("@/components/oc-tecido/useOpcoesEntradaOc");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

const RESPOSTA = {
  colecoes: [{ id: "c1", nome: "Resort 27", subcolecoes: ["R1", "R2"] }, { id: null, nome: "Verão Livre", subcolecoes: [] }],
  meses: [{ ordem: 1, rotulo: "Janeiro" }, { ordem: 11, rotulo: "Novembro" }],
  anos: ["2026", "2027"],
};

let root: Root | null = null;
let host: HTMLElement | null = null;
let qc: InstanceType<typeof QueryClient>;
let ultimo: ReturnType<typeof useOpcoesEntradaOc>;
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
function Probe() {
  ultimo = useOpcoesEntradaOc();
  return null;
}
async function montar() {
  qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: Infinity }, mutations: { retry: false } } });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe))); });
  await tick(20);
}

beforeEach(() => { rpcMock.mockReset(); tenant.id = "t-1"; });
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe("useOpcoesEntradaOc", () => {
  it("chama a RPC opcoes_entrada_oc_tecido (sem argumentos), guarda na queryKey por loja e devolve as opções", async () => {
    rpcMock.mockResolvedValue({ data: RESPOSTA, error: null });
    await montar();
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("opcoes_entrada_oc_tecido");
    expect(ultimo.opcoes).toEqual(RESPOSTA);
    expect(ultimo.erro).toBe(false);
    expect(ultimo.carregando).toBe(false);
    expect(qc.getQueryData(["opcoes-entrada-oc-tecido", "t-1"])).toEqual(RESPOSTA);
  });

  it("sem loja (tenantId vazio) não consulta", async () => {
    tenant.id = "";
    rpcMock.mockResolvedValue({ data: RESPOSTA, error: null });
    await montar();
    expect(rpcMock).not.toHaveBeenCalled();
    expect(ultimo.opcoes).toBeUndefined();
    expect(ultimo.erro).toBe(false);
  });

  it("1ª carga com falha (depois do retry): erro=true, sem opções; 'Tentar de novo' relê e limpa o erro", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "57014", message: "statement timeout" } });
    await montar();
    expect(rpcMock.mock.calls.length).toBe(2); // 1 tentativa + 1 retry
    expect(ultimo.erro).toBe(true);
    expect(ultimo.opcoes).toBeUndefined();
    rpcMock.mockResolvedValue({ data: RESPOSTA, error: null });
    await act(async () => { ultimo.tentarDeNovo(); });
    await tick(20);
    expect(ultimo.erro).toBe(false);
    expect(ultimo.opcoes).toEqual(RESPOSTA);
  });

  it("falha de refetch com dado guardado MANTÉM o último dado bom (não vira erro)", async () => {
    rpcMock.mockResolvedValue({ data: RESPOSTA, error: null });
    await montar();
    rpcMock.mockResolvedValue({ data: null, error: { code: "500", message: "x" } });
    await act(async () => { ultimo.tentarDeNovo(); });
    await tick(20);
    expect(ultimo.opcoes).toEqual(RESPOSTA);
    expect(ultimo.erro).toBe(false);
  });

  it("resposta crua incompleta é normalizada: listas ausentes = vazias, linha inválida some, ordem fora de 1..12 some", async () => {
    rpcMock.mockResolvedValue({
      data: {
        colecoes: [{ id: "c1", nome: "  Resort 27 ", subcolecoes: ["R1", "", null, " R2 "] }, { id: "c2", nome: "" }, null, { nome: "Sem id" }],
        meses: [{ ordem: 11, rotulo: "Novembro" }, { ordem: 13, rotulo: "Treze" }, { ordem: "3", rotulo: "Março" }, { ordem: 2, rotulo: "" }],
        // anos ausente
      },
      error: null,
    });
    await montar();
    expect(ultimo.opcoes).toEqual({
      colecoes: [{ id: "c1", nome: "Resort 27", subcolecoes: ["R1", "R2"] }, { id: null, nome: "Sem id", subcolecoes: [] }],
      meses: [{ ordem: 11, rotulo: "Novembro" }, { ordem: 3, rotulo: "Março" }], // a ordem da RPC é mantida (as sugestões ordenam por `ordem` sozinhas)
      anos: [],
    });
  });

  it("data nulo (loja inativa/sem nada) = tudo vazio, nunca undefined nem erro", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });
    await montar();
    expect(ultimo.opcoes).toEqual({ colecoes: [], meses: [], anos: [] });
    expect(ultimo.erro).toBe(false);
  });
});
