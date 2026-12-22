// @vitest-environment happy-dom
// Mural — `useMuralColecoes` (Task 4): as OPÇÕES do filtro de coleção como hook. O que se trava aqui:
//  • queryKey ["mural-dados", "opcoes", loja] (o token que o Realtime de modelos/colecoes invalida; o 2º elemento a separa da key do quadro);
//  • `opcoes === null` enquanto carrega OU com erro — nunca "loja sem coleção" (o convite só vale com a lista carregada);
//  • 1ª carga com erro = `erro` + "Tentar de novo"; refetch que falha MANTÉM a última lista boa.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MuralColecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const tenant = { tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: vi.fn() };
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenant: () => tenant }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
const opcoesDeColecao = vi.fn();
vi.mock("@/lib/mural/consulta", async (original) => ({ ...(await original<typeof import("@/lib/mural/consulta")>()), opcoesDeColecao: (...a: unknown[]) => opcoesDeColecao(...a) }));

import { chaveOpcoesMural, useMuralColecoes } from "@/hooks/useMuralColecoes";

const OPCOES: MuralColecao[] = [{ chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null }];

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: Infinity } } });
  const saida: { atual: ReturnType<typeof useMuralColecoes> } = { atual: undefined as never };
  function Probe() {
    saida.atual = useMuralColecoes();
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe))); });
  return {
    saida, qc,
    esperar: (cond: () => boolean) => act(async () => { await vi.waitFor(() => { if (!cond()) throw new Error("ainda não"); }); }),
    desmontar: () => { act(() => { root.unmount(); }); container.remove(); qc.clear(); },
  };
}
beforeEach(() => {
  opcoesDeColecao.mockReset();
  Object.assign(tenant, { tenantId: "loja-1", resolvido: true, erro: false, tentando: false });
  tenant.tentarDeNovo = vi.fn();
});

describe("chaveOpcoesMural", () => {
  it("começa pelo token do quadro e se separa dele pelo 2º elemento", () => {
    expect(chaveOpcoesMural("loja-1")).toEqual(["mural-dados", "opcoes", "loja-1"]);
  });
});

describe("useMuralColecoes", () => {
  it("carrega: carregando → opções; nunca devolve lista vazia enquanto carrega", async () => {
    opcoesDeColecao.mockResolvedValue(OPCOES);
    const h = montar();
    expect(h.saida.atual).toMatchObject({ opcoes: null, carregando: true, erro: false });
    await h.esperar(() => h.saida.atual.opcoes !== null);
    expect(h.saida.atual).toMatchObject({ opcoes: OPCOES, carregando: false, erro: false });
    h.desmontar();
  });

  it("loja ainda não resolvida: não lê e fica carregando", async () => {
    Object.assign(tenant, { tenantId: "", resolvido: false });
    const h = montar();
    await act(async () => { await Promise.resolve(); });
    expect(opcoesDeColecao).not.toHaveBeenCalled();
    expect(h.saida.atual).toMatchObject({ opcoes: null, carregando: true, erro: false });
    h.desmontar();
  });

  it("falha ao ler a loja = erro, com o 'Tentar de novo' da loja", () => {
    Object.assign(tenant, { tenantId: "", resolvido: true, erro: true });
    const h = montar();
    expect(h.saida.atual).toMatchObject({ opcoes: null, carregando: false, erro: true });
    act(() => h.saida.atual.tentarDeNovo());
    expect(tenant.tentarDeNovo).toHaveBeenCalledTimes(1);
    h.desmontar();
  });

  it("1ª carga com erro = erro (opções null, não lista vazia); 'Tentar de novo' lê de novo e recupera", async () => {
    opcoesDeColecao.mockRejectedValueOnce(new Error("rede")).mockRejectedValueOnce(new Error("rede")).mockResolvedValue(OPCOES);
    const h = montar();
    await h.esperar(() => h.saida.atual.erro);
    expect(h.saida.atual).toMatchObject({ opcoes: null, carregando: false, erro: true });
    act(() => h.saida.atual.tentarDeNovo());
    await h.esperar(() => h.saida.atual.opcoes !== null);
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    h.desmontar();
  });

  it("refetch que falha MANTÉM a última lista boa (sem erro na tela)", async () => {
    opcoesDeColecao.mockResolvedValueOnce(OPCOES).mockRejectedValue(new Error("rede"));
    const h = montar();
    await h.esperar(() => h.saida.atual.opcoes !== null);
    await act(async () => { await h.qc.refetchQueries({ queryKey: ["mural-dados"] }); });
    expect(h.saida.atual.opcoes).toEqual(OPCOES);
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    h.desmontar();
  });
});
