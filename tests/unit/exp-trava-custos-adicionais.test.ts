// @vitest-environment happy-dom
// Deploy F / 71º — Tarefa 3, rodada 1, I-2: os "Custos adicionais" do card seguem LIVRES com o recebimento confirmado (`exp_trava`).
// O dono travou só material, grade e origem; o banco não recusa `modelos.custos_adicionais`; o Manual já diz "custos seguem livres".
//   • o Salvar do card LEVA `custos_adicionais` no cabeçalho (e NÃO leva `proporcoes`, que fica de fora com a ficha travada);
//   • os campos de custo adicional não ficam desligados por causa do `exp_trava` (nem o botão "Adicionar custo");
//   • as outras travas continuam valendo para eles: card enviado à Explosão (sem "Editar") deixa os campos desligados, com ou sem `exp_trava`.
// Parte A: as duas funções puras do Salvar (`aplicarColunasFicha`, `draftEnviadoComColunasDev`). Parte B: o `PlanejamentoDetail` REAL (harness do lacrado-sheet).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));
const PERFIL = vi.hoisted(() => ({ editar: new Set<string>() }));

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("./_fix_hidratacao/fake-supabase")).FAKE.supabase }));
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: false, isSuperAdmin: false, isTenantAdmin: false, permissions: [],
    canView: () => true, canEdit: (p: string) => PERFIL.editar.has(p), loading: false, signOut: async () => {},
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
    createFileRoute: () => (opts: any) => ({ options: opts }),
    Link: (p: any) => createElement("a", { href: String(p.to ?? "") }, p.children),
    Navigate: () => null,
    useNavigate: () => () => {},
    useBlocker: () => ({ status: "idle", proceed() {}, reset() {} }),
  };
});
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path?: string | null) => (path ? `https://img.test/${path}` : null) }));
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./_fix_hidratacao/fake-supabase";
import { montar, aguardar, esperar, clicar, digitar } from "./_fix_hidratacao/dom-helpers";
import { PlanejamentoDetail } from "@/components/planejamento/PlanejamentoDetail";
import { SidebarProvider } from "@/components/ui/sidebar";
import { aplicarColunasFicha, draftEnviadoComColunasDev } from "@/components/planejamento/planejamento-detail/save-ficha";

// ───────────────────────── Parte A — as funções puras do Salvar ─────────────────────────
const CUSTOS = [{ descricao: "Frete", valor: 2 }];
const novoPayload = () => ({ nome: "X", proporcoes: { "38|P": 1 }, custos_adicionais: CUSTOS, tecidos_planejados: ["velho"] }) as Record<string, unknown>;
const base = { isEdit: true, gravaBom: false, tecidosPlanejados: ["a"] };

describe("aplicarColunasFicha — custos adicionais com a trava do recebimento confirmado", () => {
  it("ficha travada pelo recebimento confirmado: `custos_adicionais` VAI no UPDATE; `proporcoes` fica de fora", () => {
    const p = aplicarColunasFicha(novoPayload(), { ...base, podeGravarColunasDev: false, podeGravarCustosAdicionais: true });
    expect(p.custos_adicionais).toEqual(CUSTOS);
    expect(p).not.toHaveProperty("proporcoes");
    expect(p).not.toHaveProperty("tecidos_planejados");
  });
  it("ficha travada por OUTRO motivo (permissão, custo fechado, enviado, carregando): os dois saem, como antes", () => {
    for (const custos of [false, undefined]) {
      const p = aplicarColunasFicha(novoPayload(), { ...base, podeGravarColunasDev: false, podeGravarCustosAdicionais: custos });
      expect(p).not.toHaveProperty("proporcoes");
      expect(p).not.toHaveProperty("custos_adicionais");
    }
  });
  it("ficha editável: os dois vão (e `tecidos_planejados` só quando o BOM grava)", () => {
    const p = aplicarColunasFicha(novoPayload(), { ...base, podeGravarColunasDev: true, podeGravarCustosAdicionais: true, gravaBom: true });
    expect(p.custos_adicionais).toEqual(CUSTOS);
    expect(p.proporcoes).toEqual({ "38|P": 1 });
    expect(p.tecidos_planejados).toEqual(["a"]);
  });
});

describe("draftEnviadoComColunasDev — o baseline do que FOI ao servidor", () => {
  const enviado = { proporcoes: { "38|P": 9 }, custos_adicionais: [{ descricao: "Frete novo", valor: 5 }] as unknown[] };
  const servidor = { proporcoes: { "38|P": 1 }, custos_adicionais: CUSTOS as unknown[] };
  it("recebimento confirmado (custos livres): os custos enviados valem; só as proporções voltam ao servidor", () => {
    const r = draftEnviadoComColunasDev(enviado, servidor, false, true);
    expect(r.custos_adicionais).toEqual(enviado.custos_adicionais);
    expect(r.proporcoes).toEqual(servidor.proporcoes);
  });
  it("outro motivo de trava: os dois voltam ao servidor (o servidor nunca os recebeu)", () => {
    for (const custos of [false, undefined]) {
      const r = draftEnviadoComColunasDev(enviado, servidor, false, custos);
      expect(r.custos_adicionais).toEqual(servidor.custos_adicionais);
      expect(r.proporcoes).toEqual(servidor.proporcoes);
    }
  });
  it("ficha editável: o enviado vale inteiro", () => {
    expect(draftEnviadoComColunasDev(enviado, servidor, true, true)).toBe(enviado);
  });
});

// ───────────────────────── Parte B — o PlanejamentoDetail real ─────────────────────────
const PLANEJAMENTO = "criacao_planejamento";
const DESENVOLVIMENTO = "criacao_desenvolvimento";
const TAMANHOS = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
const PROP = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const GRADE = { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30, "42|G": 0, "44|GG": 0 };

function semearCard({ cq, enviadoCad = false }: { cq: "confirmado" | "pendente" | null; enviadoCad?: boolean }) {
  FAKE.linhas.modelos = [{
    id: "m1", tenant_id: "t1", nome: "VESTIDO TESTE", ref: "", origem: "interno", status_planejamento: "planejado", versao: 1,
    titulo_pagina: null, ncm: "6104.4300", peso_kg: null, rev: 5, ordem_criacao_enviada: false, enviado_cad: enviadoCad, lancado: false,
    lacrado: false, lacrado_em: null, lacrado_por_nome: null, tamanho_tipo: "letra", tecidos_planejados: [], fotos_modelo: [], fotos_referencia: [],
    proporcoes: PROP, custos_adicionais: [{ descricao: "Frete", valor: 2 }],
  }];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", status_kanban: ["Em Modelagem", "Aprovado"], tamanhos_grade: TAMANHOS }];
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1", nome: "Editor QA" }];
  FAKE.linhas.artigos = [{ id: "a1", nome: "VISCOSE LISA", preco: 10, unidade_medida: "metro", categoria_tecido_id: null, largura_estimada: 1.5 }];
  FAKE.linhas.variantes_tecido = [{ id: "v1", artigo_id: "a1", nome_variante: "Azul", codigo_variante: "AZ", cor: { nome: "Azul", sigla_sku: "AZ" }, apelido: null }];
  FAKE.linhas.modelo_tecidos = [{ id: "mt1", modelo_id: "m1", artigo_id: "a1", numero: 1, tipo: "tecido", consumo: 1.2, loss_percent: 0, custo_previsto: 12 }];
  FAKE.linhas.modelo_tecido_variantes = [{
    modelo_tecido_id: "mt1", variante_tecido_id: "v1", ordem: 1, multiplicador: 1, complementa_variante_ids: [], variantes_tecido: { artigo_id: "a1" },
  }];
  FAKE.linhas.modelo_grades = [{ modelo_id: "m1", variante_numero: 1, grades: GRADE, grade_total: 90 }];
  if (cq) {
    FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1" }];
    FAKE.linhas.controle_qualidade = [{ id: "q1", cad_id: "c1", status: cq }];
  }
}

const campo = (path: string) => document.querySelector<HTMLInputElement>(`[data-colab-path="${path}"]`);
const cabecalho = (id: string) => document.querySelector<HTMLElement>(`[data-secao="${id}"] [aria-expanded]`);
const botaoSalvar = () => document.querySelector<HTMLButtonElement>('button[aria-label="Salvar"]');
const travado = (el: Element) => (el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null;
const chamadasRpc = (nome: string) => FAKE.chamadas.filter((c) => c.tabela === `rpc:${nome}`);
const botaoAdicionarCusto = () => (Array.from(document.querySelectorAll("button")) as HTMLButtonElement[]).find((b) => (b.textContent ?? "").includes("Adicionar custo")) ?? null;
const perfilEditor = () => { PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); };

let desmontar: (() => Promise<void>) | null = null;
async function abrirSheet() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  const m = await montar(createElement(QueryClientProvider, { client: qc },
    createElement(SidebarProvider, null, createElement(PlanejamentoDetail, { modeloId: "m1", onClose: () => {}, onSaved: () => {} }))));
  desmontar = m.desmontar;
  await aguardar(() => campo("ncm")?.value === "6104.4300", "seed do card");
  await aguardar(() => !!cabecalho("grade"), "seção Grade na tela");
  await esperar(50);
}
const abrirSecao = async (id: string) => {
  if (cabecalho(id)!.getAttribute("aria-expanded") !== "true") await clicar(cabecalho(id)!);
  await esperar(30);
};
const consumoTecido1 = () => document.querySelector<HTMLInputElement>('[data-secao="tecidos"] input[placeholder="ex. 0,000"]');
const headerSalvo = () => (chamadasRpc("salvar_card_planejamento").at(-1)!.payload as { _header: Record<string, unknown>; _bom: unknown; _cad: unknown })._header;

beforeEach(() => {
  FAKE.reset();
  PERFIL.editar.clear();
  FAKE.linhas.tenants = [{ id: "t1", nome: "Loja Teste" }];
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

describe("PlanejamentoDetail — Custos adicionais com o recebimento confirmado (exp_trava)", () => {
  it("interno com o recebimento CONFIRMADO: o material fica travado, mas os custos adicionais seguem livres e o Salvar os leva (e não leva `proporcoes`)", async () => {
    perfilEditor();
    semearCard({ cq: "confirmado" });
    await abrirSheet();
    await abrirSecao("tecidos");
    await abrirSecao("preco");
    await aguardar(() => !!campo("custo-descricao:Frete"), "custos adicionais na tela");
    // o material está travado (prova de que a trava está ligada neste teste)
    await aguardar(() => !!consumoTecido1() && travado(consumoTecido1()!), "consumo do Tecido 1 travado pela trava do recebimento");
    // …e os custos adicionais NÃO ficam desligados por causa dela
    expect(travado(campo("custo-descricao:Frete")!)).toBe(false);
    expect(travado(campo("custo-valor:Frete")!)).toBe(false);
    expect(botaoAdicionarCusto()).not.toBeNull();

    await digitar(campo("custo-descricao:Frete")!, "Frete novo");
    await aguardar(() => !botaoSalvar()!.disabled, "Salvar habilitado");
    await clicar(botaoSalvar()!);
    await aguardar(() => chamadasRpc("salvar_card_planejamento").length > 0, "RPC salvar_card_planejamento");
    expect(headerSalvo().custos_adicionais).toEqual([{ descricao: "Frete novo", valor: 2 }]);
    expect(headerSalvo()).not.toHaveProperty("proporcoes");
    await esperar(60);
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("CONTROLE — sem a trava (CQ pendente) os custos adicionais E as proporções vão no cabeçalho do Salvar", async () => {
    perfilEditor();
    semearCard({ cq: "pendente" });
    await abrirSheet();
    await abrirSecao("preco");
    await aguardar(() => !!campo("custo-descricao:Frete"), "custos adicionais na tela");
    expect(travado(campo("custo-descricao:Frete")!)).toBe(false);
    await digitar(campo("custo-descricao:Frete")!, "Frete novo");
    await aguardar(() => !botaoSalvar()!.disabled, "Salvar habilitado");
    await clicar(botaoSalvar()!);
    await aguardar(() => chamadasRpc("salvar_card_planejamento").length > 0, "RPC salvar_card_planejamento");
    expect(headerSalvo().custos_adicionais).toEqual([{ descricao: "Frete novo", valor: 2 }]);
    expect(headerSalvo()).toHaveProperty("proporcoes");
  });

  it("O ESTADO REAL do produto confirmado (enviado à Explosão + recebimento confirmado): depois do 'Editar' os custos adicionais ficam livres, o material segue travado e o Salvar leva só os custos (sem `proporcoes`)", async () => {
    perfilEditor();
    semearCard({ cq: "confirmado", enviadoCad: true });
    await abrirSheet();
    await abrirSecao("tecidos");
    await abrirSecao("preco");
    await aguardar(() => !!campo("custo-descricao:Frete"), "custos adicionais na tela");
    await esperar(80);
    // antes do "Editar": tudo travado pela regra de sempre do card enviado (custos inclusive)
    expect(travado(campo("custo-descricao:Frete")!)).toBe(true);
    const editar = document.querySelector<HTMLButtonElement>('button[aria-label="Editar"]');
    expect(editar).not.toBeNull();
    await clicar(editar!);
    await esperar(80);
    // depois do "Editar": os custos livres; o material NÃO destrava (a trava do recebimento vale também no modo Editar)
    await aguardar(() => !travado(campo("custo-descricao:Frete")!), "custos adicionais liberados pelo Editar");
    expect(travado(campo("custo-valor:Frete")!)).toBe(false);
    expect(botaoAdicionarCusto()).not.toBeNull();
    expect(consumoTecido1() && travado(consumoTecido1()!)).toBe(true);
    await digitar(campo("custo-descricao:Frete")!, "Frete novo");
    await aguardar(() => !botaoSalvar()!.disabled, "Salvar habilitado");
    await clicar(botaoSalvar()!);
    await aguardar(() => chamadasRpc("salvar_card_planejamento").length > 0, "RPC salvar_card_planejamento");
    expect(headerSalvo().custos_adicionais).toEqual([{ descricao: "Frete novo", valor: 2 }]);
    expect(headerSalvo()).not.toHaveProperty("proporcoes");
    const p = chamadasRpc("salvar_card_planejamento").at(-1)!.payload as { _bom?: unknown; _cad?: unknown };
    expect(p._bom ?? null).toBeNull(); // o material NUNCA vai com o recebimento confirmado (R2)
    expect(p._cad ?? null).toBeNull();
    await esperar(60);
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("card enviado à Explosão (sem 'Editar'): os custos adicionais seguem desligados — com e sem o recebimento confirmado (a outra trava não mudou)", async () => {
    for (const cq of ["pendente", "confirmado"] as const) {
      FAKE.reset();
      PERFIL.editar.clear();
      FAKE.linhas.tenants = [{ id: "t1", nome: "Loja Teste" }];
      perfilEditor();
      semearCard({ cq, enviadoCad: true });
      await abrirSheet();
      await abrirSecao("preco");
      await aguardar(() => !!campo("custo-descricao:Frete"), `custos adicionais na tela (cq=${cq})`);
      await esperar(80);
      expect(travado(campo("custo-descricao:Frete")!), `cq=${cq}`).toBe(true);
      expect(travado(campo("custo-valor:Frete")!), `cq=${cq}`).toBe(true);
      expect(botaoAdicionarCusto(), `cq=${cq}`).toBeNull();
      await desmontar?.(); desmontar = null; document.body.innerHTML = "";
    }
  });
});
