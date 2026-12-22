// @vitest-environment happy-dom
// Mural — `useMuralEtapas` (Task 16E): a config da loja que dá nome às 2 linhas de etapa da peça, lida UMA vez para o quadro todo (não por peça). O que se trava aqui:
//  • queryKey ["tenant-mural-etapas", loja]: o "tenant" no começo é o que o Realtime de `tenant_config` e o salvar da Config da Loja invalidam (`matchTenantConfig`);
//  • lê `tenant_config` da loja ativa com `select("*")` (a coluna que ainda não existe só vem ausente, como `useKanbanConfig`) e o `modules` da própria linha decide o PL;
//  • o ERRO sobe (nunca "vazio" por `data ?? []`): 1ª carga com erro = `erro` + "Tentar de novo"; refetch que falha MANTÉM a última config boa;
//  • loja sem linha em `tenant_config` (sem erro) é SUCESSO: o quadro padrão do Desenvolvimento e o PL desligado.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { linhaDev, linhaPl } from "@/lib/mural/etapas";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const tenant = { tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: vi.fn() };
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenant: () => tenant }));
const lido = vi.hoisted(() => ({ tabela: "", colunas: "", filtros: [] as Array<[string, unknown]>, resposta: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => {
      lido.tabela = tabela;
      const b: any = {
        select(c: string) { lido.colunas = c; return b; },
        eq(col: string, v: unknown) { lido.filtros.push([col, v]); return b; },
        maybeSingle: () => lido.resposta(),
      };
      return b;
    },
  },
}));

import { chaveEtapasMural, useMuralEtapas } from "@/hooks/useMuralEtapas";

const LINHA = {
  status_kanban: ["Em Modelagem", "Aprovado"], etapas_pl_kanban: ["Corte", "Costura"], modules: { etapas_pl: true },
};

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: Infinity } } });
  const saida: { atual: ReturnType<typeof useMuralEtapas>; renders: number; redesenhar: () => void } = { atual: undefined as never, renders: 0, redesenhar: () => {} };
  function Probe() {
    const [, setVez] = useState(0);
    saida.redesenhar = () => setVez((v) => v + 1);   // força um redesenho do Probe SEM mexer na query (o que o pai de um quadro faz a cada gravação da vista)
    saida.atual = useMuralEtapas();
    saida.renders += 1;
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
const card = (over: Record<string, unknown> = {}) => ({ origem: "interno" as const, lancado: false, statusDesenvolvimento: null as string | null, statusEtapaPl: null as string | null, ...over });

beforeEach(() => {
  lido.tabela = ""; lido.colunas = ""; lido.filtros = []; lido.resposta.mockReset();
  Object.assign(tenant, { tenantId: "loja-1", resolvido: true, erro: false, tentando: false });
  tenant.tentarDeNovo = vi.fn();
});

describe("chaveEtapasMural", () => {
  it("começa por 'tenant-' (o Realtime e o salvar da Config da Loja a refazem) e leva a loja", () => {
    expect(chaveEtapasMural("loja-1")).toEqual(["tenant-mural-etapas", "loja-1"]);
    expect(String(chaveEtapasMural("loja-1")[0])).toContain("tenant");
  });
});

describe("useMuralEtapas", () => {
  it("lê a config da loja ativa UMA vez e entrega as etapas prontas (Dev com o nome da loja; PL com o módulo ligado)", async () => {
    lido.resposta.mockResolvedValue({ data: LINHA, error: null });
    const h = montar();
    expect(h.saida.atual).toMatchObject({ etapas: null, carregando: true, erro: false });
    await h.esperar(() => h.saida.atual.etapas !== null);
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    expect(lido.tabela).toBe("tenant_config");
    expect(lido.colunas).toBe("*");
    expect(lido.filtros).toEqual([["tenant_id", "loja-1"]]);
    expect(lido.resposta).toHaveBeenCalledTimes(1);
    const e = h.saida.atual.etapas!;
    expect(linhaDev(card({ statusDesenvolvimento: "aprovado" }), e)).toBe("Dev: Aprovado");
    expect(linhaPl(card({ statusEtapaPl: "costura" }), e)).toBe("PL: Costura");
    h.desmontar();
  });

  it("módulo etapas_pl desligado (ou ausente) na linha: o PL não aparece", async () => {
    lido.resposta.mockResolvedValue({ data: { ...LINHA, modules: { etapas_pl: false } }, error: null });
    const h = montar();
    await h.esperar(() => h.saida.atual.etapas !== null);
    expect(linhaPl(card({ statusEtapaPl: "costura" }), h.saida.atual.etapas!)).toBeNull();
    h.desmontar();
    lido.resposta.mockResolvedValue({ data: { ...LINHA, modules: null }, error: null });
    const h2 = montar();
    await h2.esperar(() => h2.saida.atual.etapas !== null);
    expect(linhaPl(card({ statusEtapaPl: "costura" }), h2.saida.atual.etapas!)).toBeNull();   // `etapas_pl` vem desligado de fábrica
    h2.desmontar();
  });

  it("loja SEM linha em tenant_config (sem erro) = sucesso: quadro padrão do Desenvolvimento, PL desligado (não é 'erro' nem 'carregando')", async () => {
    lido.resposta.mockResolvedValue({ data: null, error: null });
    const h = montar();
    await h.esperar(() => h.saida.atual.etapas !== null);
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    expect(linhaDev(card({ statusDesenvolvimento: "em_modelagem" }), h.saida.atual.etapas!)).toBe("Dev: Em Modelagem");
    expect(linhaPl(card({ statusEtapaPl: "costura" }), h.saida.atual.etapas!)).toBeNull();
    h.desmontar();
  });

  it("o valor é ESTÁVEL entre renders: o pai redesenha e as etapas são o MESMO objeto (o contexto do quadro não redesenha as peças à toa)", async () => {
    lido.resposta.mockResolvedValue({ data: LINHA, error: null });
    const h = montar();
    await h.esperar(() => h.saida.atual.etapas !== null);
    const primeiro = h.saida.atual.etapas;
    const rendersAntes = h.saida.renders;
    act(() => { h.saida.redesenhar(); });
    act(() => { h.saida.redesenhar(); });
    expect(h.saida.renders, "o Probe redesenhou de verdade").toBeGreaterThanOrEqual(rendersAntes + 2);
    expect(h.saida.atual.etapas).toBe(primeiro);   // sem o `useMemo` do hook, cada redesenho refaria `etapasDoQuadro` e a referência mudaria
    expect(lido.resposta).toHaveBeenCalledTimes(1);   // e o redesenho não leu a config de novo
    h.desmontar();
  });

  it("loja ainda não resolvida: não lê e fica carregando", async () => {
    Object.assign(tenant, { tenantId: "", resolvido: false });
    const h = montar();
    await act(async () => { await Promise.resolve(); });
    expect(lido.resposta).not.toHaveBeenCalled();
    expect(h.saida.atual).toMatchObject({ etapas: null, carregando: true, erro: false });
    h.desmontar();
  });

  it("falha ao ler a loja = erro, com o 'Tentar de novo' da loja", () => {
    Object.assign(tenant, { tenantId: "", resolvido: true, erro: true });
    const h = montar();
    expect(h.saida.atual).toMatchObject({ etapas: null, carregando: false, erro: true });
    act(() => h.saida.atual.tentarDeNovo());
    expect(tenant.tentarDeNovo).toHaveBeenCalledTimes(1);
    h.desmontar();
  });

  it("1ª carga com erro = erro (etapas null, NUNCA 'sem etapas'); 'Tentar de novo' lê de novo e recupera", async () => {
    lido.resposta
      .mockResolvedValueOnce({ data: null, error: { message: "rede" } })
      .mockResolvedValueOnce({ data: null, error: { message: "rede" } })
      .mockResolvedValue({ data: LINHA, error: null });
    const h = montar();
    await h.esperar(() => h.saida.atual.erro);
    expect(h.saida.atual).toMatchObject({ etapas: null, carregando: false, erro: true });
    act(() => h.saida.atual.tentarDeNovo());
    await h.esperar(() => h.saida.atual.etapas !== null);
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    h.desmontar();
  });

  it("refetch que falha MANTÉM a última config boa (sem erro na tela)", async () => {
    lido.resposta.mockResolvedValueOnce({ data: LINHA, error: null }).mockResolvedValue({ data: null, error: { message: "rede" } });
    const h = montar();
    await h.esperar(() => h.saida.atual.etapas !== null);
    const boa = h.saida.atual.etapas;
    await act(async () => { await h.qc.refetchQueries({ queryKey: ["tenant-mural-etapas"] }); });
    expect(h.saida.atual.etapas).toBe(boa);
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    h.desmontar();
  });
});
