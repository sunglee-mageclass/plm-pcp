// @vitest-environment happy-dom
// NCM só com 8 números (dono, 11/12) — Review Focus 1: produto Integrável/Integrado com o NCM TRAVADO e valor ANTIGO com ponto ("6104.4300").
// Monta o `PlanejamentoDetail` real (mesmo harness do `planejamento-info-hidratacao`) com a Integração travando o NCM e prova: o campo aparece
// DESABILITADO com o valor como veio (nunca reescrito), e salvar OUTRO campo funciona SEM mandar o NCM no cabeçalho (nada de
// `integracao_travado: ncm`), sem aviso de "8 números" (o NCM não mudou — e nem pode mudar).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("./fake-supabase")).FAKE.supabase }));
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
// A Integração trava o NCM deste produto (estado Integrável, campo `ncm` marcado).
vi.mock("@/hooks/useIntegracaoEstado", async (orig) => {
  const m: any = await orig();
  const ESTADO = { estado: "integravel", campos: ["ncm"], marcadoEm: "2026-12-01T12:00:00Z", integradoEm: null };
  return { ...m, useIntegracaoEstado: () => ESTADO, useIntegracaoEstados: () => ({ m1: ESTADO }) };
});
vi.mock("@tanstack/react-router", async (orig) => {
  const m: any = await orig();
  const { createElement } = await import("react");
  return {
    ...m,
    createFileRoute: () => (opts: any) => ({ options: opts }),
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
import { montar, aguardar, digitar, clicar } from "./dom-helpers";
import { PlanejamentoDetail } from "@/components/planejamento/PlanejamentoDetail";
import { SidebarProvider } from "@/components/ui/sidebar";
import { MSG_NCM_INVALIDO } from "@/lib/ncm";

const linhaModelo = () => ({
  id: "m1", tenant_id: "t1", nome: "BLUSA TESTE", ref: "", origem: "interno", status_planejamento: "planejado", versao: 1,
  titulo_pagina: null, ncm: "6104.4300", peso_kg: null, rev: 5, ordem_criacao_enviada: false, enviado_cad: false, lancado: false,
  tamanho_tipo: "letra", tecidos_planejados: [], fotos_modelo: [], fotos_referencia: [],
});
const campo = (path: string) => document.querySelector<HTMLInputElement>(`[data-colab-path="${path}"]`);
const chamadasNucleo = () => FAKE.chamadas.filter((c) => c.tabela === "rpc:salvar_card_planejamento");
const headerGravado = () => (chamadasNucleo().at(-1)!.payload as { _header: Record<string, unknown> })._header;
const botaoSalvar = () => document.querySelector<HTMLButtonElement>('button[aria-label="Salvar"]');

let desmontar: (() => Promise<void>) | null = null;
beforeEach(() => {
  FAKE.reset();
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.tenants = [{ id: "t1", nome: "Loja Teste" }];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", status_kanban: ["Em Modelagem", "Aprovado"] }];
  FAKE.linhas.modelos = [linhaModelo()];
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

describe("NCM travado pela Integração com valor ANTIGO com ponto (Review Focus 1)", () => {
  it("o NCM aparece como veio, desabilitado; salvar OUTRO campo NÃO manda o NCM e não acusa '8 números'", async () => {
    const qc = new QueryClient();
    const m = await montar(createElement(QueryClientProvider, { client: qc },
      createElement(SidebarProvider, null,
        createElement(PlanejamentoDetail, { modeloId: "m1", onClose: () => {}, onSaved: () => {} }))));
    desmontar = m.desmontar;
    await aguardar(() => campo("ncm")?.value === "6104.4300", "seed");
    expect((campo("ncm")!.closest("fieldset") as HTMLFieldSetElement).disabled).toBe(true); // travado: o `fieldset disabled` ao redor desabilita o input
    expect(document.body.textContent).not.toContain(MSG_NCM_INVALIDO);

    await digitar(campo("titulo_pagina")!, "Só o título");
    await clicar(botaoSalvar()!);
    await aguardar(() => toastMock.success.mock.calls.some((c) => c[0] === "Modelo salvo"), "toast Modelo salvo");
    const header = headerGravado();
    expect(header.titulo_pagina).toBe("Só o título");
    expect(header).not.toHaveProperty("ncm"); // coluna travada OMITIDA do payload (nunca reenviada — nem reformatada)
    expect(campo("ncm")!.value).toBe("6104.4300"); // o rascunho segue com o valor do servidor
  });
});
