// @vitest-environment happy-dom
// Ajuste da prévia do Deploy F (dono, 29/dez): "há um botão de oficina mesmo quando oficina não esteja selecionado em serviços". Na ficha da Expedição (CQ Pré) o botão "Oficina" só aparece quando
// `cq_oficina_servico` voltou COM serviço de Oficina:
//   · objeto (há serviço)            → botão;
//   · `null` (leitura OK, sem serviço) → SEM botão;
//   · ainda carregando               → SEM botão (não pisca);
//   · a leitura FALHOU               → botão (a pessoa abre o diálogo e lê "Não foi possível carregar o serviço de Oficina.", com "Tentar de novo").
// A leitura é a MESMA do diálogo (queryKey `["cq-oficina-servico", cadId]`): o teste confere que o cache dessa chave tem o serviço e que o diálogo aberto o mostra.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const oficina = vi.hoisted(() => ({
  fn: vi.fn(),
  chamadas: [] as unknown[],
}));

vi.mock("@/integrations/supabase/client", async () => {
  const f = (await import("./fake-supabase")).FAKE.supabase;
  return {
    supabase: {
      ...f,
      rpc: (nome: string, args?: unknown) => {
        if (nome === "cq_oficina_servico") { oficina.chamadas.push(args); return oficina.fn(args); }
        return f.rpc(nome, args);
      },
    },
  };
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
    createFileRoute: () => (opts: any) => ({ options: opts, useParams: () => ({ modeloId: "m1" }), useSearch: () => ({}) }),
    Link: (p: any) => createElement("a", { href: String(p.to ?? "") }, p.children),
    Navigate: () => null,
    useNavigate: () => () => {},
    useBlocker: () => ({ status: "idle", proceed() {}, reset() {} }),
  };
});
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }), Toaster: () => null }));

import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { montar, esperar, aguardar, clicar } from "./dom-helpers";
import { Route } from "@/routes/_authenticated/expedicao.cq.$modeloId";
import { SidebarProvider } from "@/components/ui/sidebar";
import { botaoOficinaVisivel } from "@/hooks/useCqOficinaServico";

const SERV = { responsavel: "Oficina X", custo_bruto: 1000, desconto: 10, multa: 5 };
let desmontar: (() => Promise<void>) | null = null;
beforeEach(() => {
  FAKE.reset();
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{ id: "m1", nome: "BLUSA", ref: "R1", colecao: "C", subcolecao: "", semana: 1, origem: "interno" }];
  FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1" }];
  FAKE.linhas.cad_tecidos = [{ cad_id: "c1", tipo: "tecido", numero: 1 }];
  FAKE.linhas.modelo_grades = [{ modelo_id: "m1", variante_numero: 1, grades: { P: 10, M: 10 }, grade_total: 20 }];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", tamanhos_grade: ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"] }];
  FAKE.linhas.producao_terceirizados = [];
  FAKE.linhas.categorias_terceirizado = [];
  FAKE.linhas.controle_qualidade = [{ id: "cq1", cad_id: "c1", status: "pendente", status_pos: "pendente" }];
  FAKE.linhas.cq_variantes = [{ id: "v1", controle_qualidade_id: "cq1", etapa: "recebimento", variante_numero: 1, grades: { P: 10, M: 10 }, grade_total: 20 }];
  oficina.fn.mockReset();
  oficina.chamadas = [];
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const botaoOficina = () => (Array.from(document.querySelectorAll("button")) as HTMLButtonElement[]).find((b) => (b.textContent ?? "").trim() === "Oficina") ?? null;
const salvar = () => document.querySelector<HTMLButtonElement>('button[aria-label="Salvar"]');
async function abrirPagina() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const C = (Route as any).options.component;
  const m = await montar(createElement(QueryClientProvider, { client: qc }, createElement(SidebarProvider, null, createElement(C))));
  desmontar = m.desmontar;
  // a ficha hidratou (Salvar liga) e o resto da barra de ações já está na tela
  await aguardar(() => !!salvar() && salvar()!.disabled === false, "ficha hidratada");
  return qc;
}

describe("Expedição (CQ Pré) › botão Oficina só com serviço de Oficina", () => {
  it("com serviço de Oficina: o botão aparece; o diálogo usa a MESMA leitura (mesma chave no cache) e mostra o serviço", async () => {
    oficina.fn.mockResolvedValue({ data: SERV, error: null });
    const qc = await abrirPagina();
    await aguardar(() => botaoOficina() !== null, "botão Oficina");
    expect(qc.getQueryData(["cq-oficina-servico", "c1"])).toEqual(SERV); // a leitura da barra caiu na chave do diálogo
    await clicar(botaoOficina()!);
    await aguardar(() => (document.body.textContent ?? "").includes("Oficina X"), "diálogo com o serviço");
    expect(document.body.textContent).toContain("Oficina — desconto / multa");
    expect(document.body.textContent).not.toContain("Nenhum serviço de Oficina");
    // sempre com o cad certo e pela mesma RPC
    expect(oficina.chamadas.every((a) => (a as any)._cad_id === "c1")).toBe(true);
  });

  it("sem serviço de Oficina (a leitura voltou null): NÃO há botão Oficina, mesmo com a ficha pronta e o resto da barra na tela", async () => {
    oficina.fn.mockResolvedValue({ data: null, error: null });
    const qc = await abrirPagina();
    await aguardar(() => oficina.chamadas.length > 0, "a leitura foi feita");
    await esperar(80);
    expect(qc.getQueryData(["cq-oficina-servico", "c1"])).toBeNull(); // leitura OK e vazia, não "ainda carregando"
    expect(botaoOficina()).toBeNull();
    // o resto da barra segue onde estava
    expect(salvar()).not.toBeNull();
    expect(document.querySelector('button[aria-label="Confirmar Recebimento"]')).not.toBeNull();
  });

  it("enquanto a leitura carrega: SEM botão (não pisca); quando chega com serviço, o botão aparece", async () => {
    let soltar!: (v: unknown) => void;
    oficina.fn.mockImplementation(() => new Promise((r) => { soltar = r; }));
    await abrirPagina();
    await aguardar(() => oficina.chamadas.length > 0, "a leitura começou");
    await esperar(50);
    expect(botaoOficina()).toBeNull();
    soltar({ data: SERV, error: null });
    await aguardar(() => botaoOficina() !== null, "botão depois de carregar");
  });

  it("a leitura FALHOU: o botão aparece; abrir mostra 'Não foi possível carregar o serviço de Oficina.' e 'Tentar de novo' (nada de 'Nenhum serviço')", async () => {
    oficina.fn.mockResolvedValue({ data: null, error: { message: "Failed to fetch" } });
    await abrirPagina();
    await aguardar(() => botaoOficina() !== null, "botão Oficina com a leitura falha", 6000);
    await clicar(botaoOficina()!);
    await aguardar(() => (document.body.textContent ?? "").includes("Não foi possível carregar o serviço de Oficina."), "aviso de erro no diálogo", 6000);
    expect(document.body.textContent).toContain("Tentar de novo");
    expect(document.body.textContent).not.toContain("Nenhum serviço de Oficina");
  });
});

describe("Expedição (CQ Pré) › refetch depois de uma falha", () => {
  it("refetch após erro mantém o botão: a nova leitura (sem dado) volta o status para 'pending' e zera o erro, mas o botão Oficina NÃO some enquanto ela corre", async () => {
    const falha = { data: null, error: { message: "Failed to fetch" } };
    oficina.fn.mockResolvedValueOnce(falha).mockResolvedValueOnce(falha); // o hook tem `retry: 1`: a 1ª leitura + 1 nova tentativa falham
    let soltar!: (v: unknown) => void;
    oficina.fn.mockImplementation(() => new Promise((r) => { soltar = r; })); // a 3ª leitura (o refetch) fica pendente
    const qc = await abrirPagina();
    await aguardar(() => botaoOficina() !== null, "botão Oficina com a leitura falha", 6000);
    const antes = qc.getQueryState(["cq-oficina-servico", "c1"])!;
    expect(antes.status).toBe("error");
    expect(antes.errorUpdatedAt).toBeGreaterThan(0);

    void qc.refetchQueries({ queryKey: ["cq-oficina-servico", "c1"] }); // o "Tentar de novo" do diálogo faz isto
    await aguardar(() => oficina.chamadas.length >= 3, "a leitura do refetch começou");
    await esperar(80);
    const durante = qc.getQueryState(["cq-oficina-servico", "c1"])!;
    expect(durante.status).toBe("pending"); // o react-query zerou o erro...
    expect(durante.error).toBeNull();
    expect(durante.errorUpdatedAt).toBeGreaterThan(0); // ...mas manteve o carimbo do erro
    expect(botaoOficina()).not.toBeNull(); // o botão fica (antes do ajuste sumia e voltava)

    soltar({ data: null, error: null }); // a leitura do refetch volta OK e SEM serviço de Oficina: agora sim o botão sai
    await aguardar(() => botaoOficina() === null, "botão some depois da leitura OK sem serviço", 6000);
  });
});

describe("botaoOficinaVisivel (a regra pura)", () => {
  it("objeto → sim; null → não; carregando (sem dado e sem erro) → não; erro sem dado → sim; erro de refetch com o último dado → vale o último dado", () => {
    expect(botaoOficinaVisivel({ data: SERV, isError: false })).toBe(true);
    expect(botaoOficinaVisivel({ data: null, isError: false })).toBe(false);
    expect(botaoOficinaVisivel({ data: undefined, isError: false })).toBe(false);
    expect(botaoOficinaVisivel({ data: undefined, isError: true })).toBe(true);
    expect(botaoOficinaVisivel({ data: SERV, isError: true })).toBe(true);
    expect(botaoOficinaVisivel({ data: null, isError: true })).toBe(false);
  });

  it("refetch após erro, sem dado: `isError` já voltou a false mas `errorUpdatedAt > 0` → continua erro → botão visível; sem erro nenhum (errorUpdatedAt 0 ou ausente) e sem dado → não", () => {
    expect(botaoOficinaVisivel({ data: undefined, isError: false, errorUpdatedAt: 1735000000000 })).toBe(true);
    expect(botaoOficinaVisivel({ data: undefined, isError: false, errorUpdatedAt: 0 })).toBe(false);
    expect(botaoOficinaVisivel({ data: undefined, isError: false })).toBe(false);
    // com dado, o carimbo do erro antigo não manda: vale o dado
    expect(botaoOficinaVisivel({ data: null, isError: false, errorUpdatedAt: 1735000000000 })).toBe(false);
    expect(botaoOficinaVisivel({ data: SERV, isError: false, errorUpdatedAt: 1735000000000 })).toBe(true);
  });
});
