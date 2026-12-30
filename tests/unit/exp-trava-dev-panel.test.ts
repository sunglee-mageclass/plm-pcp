// @vitest-environment happy-dom
// Deploy F / 71º — Tarefa 3, rodada 1, I-1: o Salvar do painel do Desenvolvimento FECHA NA DÚVIDA.
// O banco TAMBÉM recusa a escrita direta de `authenticated` em `modelo_etiquetas` (gatilho `trg_zz_exp_trava_modelo_etiquetas`, 999930), mas o Salvar do painel grava em
// chamadas SEPARADAS (cabeçalho, BOM, etiquetas, CAD): a decisão "pular o material" não pode vir da leitura da tela (carregando, em erro ou velha), senão o Salvar sai
// pela metade com a recusa crua do banco. `persistModelo` relê a trava no servidor ANTES de gravar qualquer coisa:
//   • trava ligada          → o cabeçalho segue, mas NADA de salvar_modelo_bom / modelo_etiquetas / salvar_cad_completo;
//   • leitura com ERRO      → o Salvar INTEIRO é abortado (nem o cabeçalho), com o aviso em português;
//   • trava desligada       → grava tudo como sempre (controle: prova que o teste enxerga as escritas);
//   • trava ainda carregando → o botão Salvar fica desligado.
// Monta o COMPONENTE REAL `ModeloDetailPanel` (react-dom + happy-dom) com o Supabase FALSO de tests/unit/_fix_hidratacao (mesma base do f5-dev-somente-leitura).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("./_fix_hidratacao/fake-supabase")).FAKE.supabase }));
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
    createFileRoute: () => (opts: any) => ({ options: opts }),
    Link: (p: any) => createElement("a", { href: String(p.to ?? "") }, p.children),
    Navigate: () => null,
    useNavigate: () => vi.fn(),
    useBlocker: () => ({ status: "idle", proceed() {}, reset() {} }),
  };
});
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./_fix_hidratacao/fake-supabase";
import { montar, esperar, aguardar, clicar, digitar } from "./_fix_hidratacao/dom-helpers";
import { ModeloDetailPanel } from "@/components/desenvolvimento/ModeloDetailPanel";
import { TEXTO_EXP_TRAVA_NAO_CONFERIDA } from "@/lib/exp-trava";

const RPC_LEITURA = new Set([
  "avaliar_condicoes_kanban", "modelo_mo_resumo", "precos_tecido_congelado", "modelo_etapas_afetadas", "ocs_disponiveis_variante", "get_user_tenant_id",
]);
const escritas = () =>
  FAKE.chamadas.filter((c) => ["insert", "update", "delete", "upsert"].includes(c.op) || (c.op === "rpc" && !RPC_LEITURA.has(c.tabela.replace(/^rpc:/, ""))));
const nomes = () => escritas().map((c) => `${c.op}:${c.tabela}`);
/** As 3 escritas de MATERIAL: o BOM, as etiquetas (escrita direta) e o CAD. */
const escritasDeMaterial = () =>
  nomes().filter((n) => n === "rpc:rpc:salvar_modelo_bom" || n === "rpc:rpc:salvar_cad_completo" || /:modelo_etiquetas$/.test(n)
    || n === "rpc:salvar_modelo_bom" || n === "rpc:salvar_cad_completo");
const chamouRpc = (rpc: string) => FAKE.chamadas.some((c) => c.op === "rpc" && c.tabela.replace(/^rpc:/, "") === rpc);
const escreveuEtiquetas = () => FAKE.chamadas.some((c) => ["insert", "update", "delete", "upsert"].includes(c.op) && c.tabela === "modelo_etiquetas");
const escreveuModelos = () => FAKE.chamadas.some((c) => c.op === "update" && c.tabela === "modelos");

/** `cq`: status do CQ do CAD do modelo (null = sem CAD/CQ); `origem` do modelo. */
function seed({ cq, origem = "interno" }: { cq: "confirmado" | "pendente" | null; origem?: string }) {
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1", nome: "QA" }];
  FAKE.linhas.tenant_config = [{
    tenant_id: "t1", status_kanban: ["Em Modelagem", "Aprovado"], tamanhos_grade: ["38|P", "40|M"],
    explosao_envio_status: "aprovado", ref_exibir_status: "aprovado", kanban_requisitos: {}, timezone: "America/Sao_Paulo",
  }];
  FAKE.linhas.modelos = [{
    id: "m1", tenant_id: "t1", nome: "BLUSA TESTE", ref: "BT10000001", versao: 1, rev: 3, origem,
    status_desenvolvimento: "aprovado", enviado_cad: false, estilista_id: null, linha_id: null,
    categoria_principal_id: null, observacoes_gerais: "obs gerais", observacoes_tecnicas: "obs técnicas",
    observacoes_mao_obra: "obs mo", custos_adicionais: [{ descricao: "Frete", valor: 2 }], proporcoes: { "38|P": 1, "40|M": 1 },
    fotos_modelo: ["t1/fotos_modelo/a.jpg"], fotos_referencia: [], croqui_url: "t1/croqui/c.jpg", desenho_tecnico_url: "",
    ficha_medida_url: "", tecidos_planejados: [], data_piloto1: "2026-09-01", data_desenho_tecnico: "2026-09-01",
  }];
  FAKE.linhas.aviamentos = [{ id: "av1", codigo_nome: "Botão", preco: 1, variantes: [] }];
  FAKE.linhas.modelo_aviamentos = [{ id: "ma1", modelo_id: "m1", aviamento_id: "av1", variante_aviamento_id: null, numero: 1, consumo: 2, loss_percent: 0, custo_previsto: 2 }];
  FAKE.linhas.etiquetas = [{ id: "e1", nome: "Etiqueta", formato_tamanho: "ambos", preco: 1, variantes_etiqueta: [] }];
  FAKE.linhas.modelo_etiquetas = [{ id: "me1", modelo_id: "m1", etiqueta_id: "e1", cor_id: null, numero: 1, consumo: 1, loss_percent: 0, custo_previsto: 1 }];
  FAKE.linhas.modelo_grades = [{ modelo_id: "m1", variante_numero: 1, grades: { "38|P": 2, "40|M": 2 }, grade_total: 4 }];
  FAKE.linhas.categorias_terceirizado = [{ id: "ct1", nome: "Costura", ativo: true }];
  if (cq) {
    // O CAD do modelo + 1 tecido no CAD (é o que faz o Salvar de um interno chamar `salvar_cad_completo`) + o CQ.
    FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1" }];
    FAKE.linhas.cad_tecidos = [{
      id: "ctec1", cad_id: "c1", artigo_id: "a1", numero: 1, tipo: "tecido", consumo_cad: 1, loss_percent_cad: 0, custo_cad: 0, tamanho_folha: 0,
      artigos: { nome: "Tecido X", preco_por_metro: 10, unidade_medida: "m", etiqueta_lavagem_urls: [], largura_estimada: 1.4 }, cad_tecido_variantes: [],
    }];
    FAKE.linhas.controle_qualidade = [{ id: "q1", cad_id: "c1", status: cq }];
  }
}

let desmontar: (() => Promise<void>) | null = null;
let qcAtual: QueryClient | null = null;
async function abrir({ esperarTrava = true }: { esperarTrava?: boolean } = {}) {
  const qc = new QueryClient();
  qcAtual = qc;
  const m = await montar(createElement(QueryClientProvider, { client: qc },
    createElement(ModeloDetailPanel, { modeloId: "m1", onClose: vi.fn() })));
  desmontar = m.desmontar;
  await aguardar(() => !!document.querySelector('[data-acc="s1"]'), "seed do modelo");
  if (esperarTrava) await aguardar(() => !botaoSalvar()?.disabled, "Salvar habilitado (a trava foi lida)");
  await esperar(50);
}
const botaoSalvar = () =>
  (Array.from(document.querySelectorAll("button")) as HTMLButtonElement[]).find((b) => (b.textContent ?? "").trim() === "Salvar") ?? null;
async function clicarSalvar() {
  const b = botaoSalvar();
  expect(b).not.toBeNull();
  await clicar(b!);
  await esperar(150);
}

beforeEach(() => {
  FAKE.reset();
  Object.values(toastMock).forEach((f) => f.mockClear());
  (window as any).print = vi.fn();
});
afterEach(async () => { await desmontar?.(); desmontar = null; qcAtual = null; document.body.innerHTML = ""; });

describe("I-1 — Salvar do painel do Dev fecha na dúvida (o banco também recusa modelo_etiquetas, mas o Salvar grava em chamadas separadas: não pode sair pela metade)", () => {
  it("CONTROLE — sem recebimento confirmado (CQ pendente) o Salvar grava o material: BOM, etiquetas e CAD", async () => {
    seed({ cq: "pendente" });
    await abrir();
    await clicarSalvar();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(chamouRpc("salvar_modelo_bom")).toBe(true);
    expect(escreveuEtiquetas()).toBe(true);
    expect(chamouRpc("salvar_cad_completo")).toBe(true);
    expect(escreveuModelos()).toBe(true);
  });

  it("recebimento CONFIRMADO (interno) — o cabeçalho segue, mas nada de BOM, modelo_etiquetas nem CAD", async () => {
    seed({ cq: "confirmado" });
    await abrir();
    await clicarSalvar();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(escreveuModelos()).toBe(true); // o cabeçalho (datas, textos, custos adicionais…) segue livre
    expect(chamouRpc("salvar_modelo_bom")).toBe(false);
    expect(escreveuEtiquetas()).toBe(false);
    expect(chamouRpc("salvar_cad_completo")).toBe(false);
    expect(escritasDeMaterial()).toEqual([]);
  });

  it("a LEITURA DA TRAVA FALHA na hora do Salvar (tela tinha lido 'destravado') — fecha na dúvida: NENHUMA escrita, nem o cabeçalho, e aviso em português", async () => {
    seed({ cq: "pendente" }); // a tela leu "destravado" ao abrir…
    await abrir();
    FAKE.linhas.controle_qualidade = [{ id: "q1", cad_id: "c1", status: "confirmado" }]; // …e depois o recebimento foi confirmado em outra aba
    FAKE.falhar("controle_qualidade", 5); // …e a releitura na hora de gravar dá erro de rede
    await clicarSalvar();
    expect(escritas()).toEqual([]); // nada gravado: nem modelos, nem BOM, nem modelo_etiquetas, nem CAD, nem M.O.
    expect(chamouRpc("salvar_modelo_bom")).toBe(false);
    expect(escreveuEtiquetas()).toBe(false);
    expect(chamouRpc("salvar_cad_completo")).toBe(false);
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(String(toastMock.error.mock.calls[0][0])).toContain(TEXTO_EXP_TRAVA_NAO_CONFERIDA);
    expect(TEXTO_EXP_TRAVA_NAO_CONFERIDA).toMatch(/^Não foi possível conferir se o recebimento deste produto está confirmado\. Tente salvar de novo\.$/);
  });

  it("depois do erro, salvar de novo (a leitura voltou) funciona: com o recebimento confirmado grava só o cabeçalho", async () => {
    seed({ cq: "pendente" });
    await abrir();
    FAKE.linhas.controle_qualidade = [{ id: "q1", cad_id: "c1", status: "confirmado" }];
    FAKE.falhar("controle_qualidade", 1);
    await clicarSalvar();
    expect(escritas()).toEqual([]);
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    toastMock.error.mockClear();
    await clicarSalvar();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(escreveuModelos()).toBe(true);
    expect(escritasDeMaterial()).toEqual([]); // a releitura nova viu "confirmado" (e não o cache velho de "pendente")
  });

  it("o botão Salvar fica DESLIGADO enquanto a leitura da trava carrega, e liga quando ela chega", async () => {
    seed({ cq: "pendente" });
    const soltar = FAKE.segurar("controle_qualidade");
    await abrir({ esperarTrava: false });
    await esperar(100);
    expect(botaoSalvar()).not.toBeNull();
    expect(botaoSalvar()!.disabled).toBe(true);
    expect(botaoSalvar()!.getAttribute("title")).toMatch(/Conferindo o recebimento/);
    await clicar(botaoSalvar()!); // clicar no desligado não faz nada
    expect(escritas()).toEqual([]);
    await act_soltar(soltar);
    await aguardar(() => !botaoSalvar()?.disabled, "Salvar habilitado depois da leitura");
    expect(botaoSalvar()!.disabled).toBe(false);
  });
});

/** Abre os acordeões fechados (o conteúdo só monta aberto). */
async function abrirTodasSecoes() {
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-acc] > h3 > button[aria-expanded="false"]'))) await clicar(b);
  await esperar(50);
}
const filtroRev = (c: { filtros: { col: string; val: unknown }[] }) => c.filtros.find((f) => f.col === "rev")?.val;
const updatesModelos = () => FAKE.chamadas.filter((c) => c.op === "update" && c.tabela === "modelos");

describe("I-1 (acréscimo) — o await da releitura da trava não pode deixar o UPDATE usar uma `rev` mais nova que o rascunho", () => {
  /** Salvar clicado com a releitura da trava SEGURADA; enquanto espera, "outra pessoa" salva (rev 3 → 4) e o canal colab avança a `rev` da tela. */
  async function salvarComRevAvancandoDuranteAEspera(campoAlheio: Record<string, unknown>) {
    const soltar = FAKE.segurar("controle_qualidade");
    await clicar(botaoSalvar()!); // persistModelo lê o rascunho e a rev (3) e fica esperando a releitura
    await esperar(60);
    Object.assign(FAKE.linhas.modelos[0], { rev: 4, ...campoAlheio });
    const { act } = await import("react");
    await act(async () => { await qcAtual!.invalidateQueries({ queryKey: ["modelo-detail", "m1"] }); });
    await esperar(80); // o efeito de merge adota a mudança alheia e avança `revRef` para 4
    await act_soltar(soltar);
    await esperar(300);
  }

  it("rev avançou DURANTE o await: o UPDATE do cabeçalho usa a `rev` CONGELADA (3), não a nova (4) — dá P0409 e o retry mescla, nunca apaga a mudança alheia", async () => {
    seed({ cq: "pendente" });
    await abrir();
    await salvarComRevAvancandoDuranteAEspera({ observacoes_gerais: "escrito pela outra pessoa" });
    const ups = updatesModelos();
    expect(ups.length).toBeGreaterThanOrEqual(1);
    expect(filtroRev(ups[0])).toBe(3); // a rev do rascunho que foi lido, não a que o canal colab trouxe no meio da espera
    if (ups.length > 1) expect(filtroRev(ups[1])).toBe(4); // o retry (depois do merge) usa a nova
  });

  it("conflito que surge DURANTE o await (a outra pessoa mexeu no MESMO campo que eu): o Salvar aborta sem gravar nada", async () => {
    seed({ cq: "pendente" });
    await abrir();
    await abrirTodasSecoes();
    const nome = Array.from(document.querySelectorAll<HTMLInputElement>("input")).find((i) => i.value === "BLUSA TESTE");
    expect(nome).toBeTruthy();
    await digitar(nome!, "MEU NOME");
    await salvarComRevAvancandoDuranteAEspera({ nome: "NOME DA OUTRA PESSOA" });
    expect(escritas()).toEqual([]); // nem cabeçalho, nem BOM, nem etiquetas, nem CAD
    expect(toastMock.error).toHaveBeenCalled();
    expect(String(toastMock.error.mock.calls[0][0])).toContain("Resolva os conflitos");
  });
});

async function act_soltar(soltar: () => void) {
  const { act } = await import("react");
  await act(async () => { soltar(); await Promise.resolve(); });
  await esperar(50);
}
