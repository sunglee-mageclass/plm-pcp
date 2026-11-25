// @vitest-environment happy-dom
// [Relatório composto T9] RelatoriosTab vira editor de DOCUMENTO.
//  (A) funções PURAS de `documento-editor` (plano de geração, executar em sequência + época, salvar, filtros globais × por bloco, desatualizados);
//  (B) RENDER real (react-dom/client + happy-dom, supabase mockado): "Adicionar ao documento" anexa · Salvar envia `_config` com `blocos`
//      · "Gerar relatório todo" chama `relatorio_executar` 1× por bloco · filtro GLOBAL desatualiza os herdeiros, filtro "só este bloco" só ele.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CONFIG_PADRAO } from "@/lib/relatorio/config";
import { DOCUMENTO_PADRAO, MAX_BLOCOS, configEfetiva, novoBloco, validarDocumento, type DocumentoRelatorio } from "@/lib/relatorio/documento";
import {
  ErroDeBloco, alternarHerdaFiltros, alvoDeFiltros, anexarBloco, aplicarFiltros, aplicarPeriodo, desatualizadosDoDocumento, duplicarBloco,
  executarPlano, montarConfigParaSalvar, planoDeGeracao, removerBloco, renomearBloco, validarPlano,
} from "@/lib/relatorio/documento-editor";
import type { ResultadoGerado, ResultadoRelatorio } from "@/lib/relatorio/resultado";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.hoisted(() => vi.fn());
const store = vi.hoisted(() => ({ m: new Map<string, string[]>(), ls: new Set<() => void>() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: rpcMock } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false, canView: () => true, canEdit: () => true }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/lib/print", () => ({ printWithImages: vi.fn() }));
vi.mock("@/hooks/useFilterState", () => ({
  useFilterState: (_s: string, key: string, initial: string[]) => {
    const v = useSyncExternalStore((cb) => { store.ls.add(cb); return () => store.ls.delete(cb); }, () => store.m.get(key) ?? initial);
    return [v, (n: string[]) => { store.m.set(key, n); store.ls.forEach((f) => f()); }] as const;
  },
}));
vi.mock("@/components/shared/filters", () => ({
  FilterButton: ({ filters }: { filters: { label: string; value: unknown; onChange: (v: string[]) => void; single?: boolean }[] }) =>
    createElement("div", null, filters.filter((f) => !f.single).map((f) => createElement("span", { key: f.label },
      createElement("button", { "data-edit": f.label, onClick: () => f.onChange((f.value as string[]).includes("c2") ? ["c1"] : ["c2"]) }, `editar ${f.label}`),
      createElement("i", { "data-val": f.label }, (f.value as string[]).join(","))))),
}));
vi.mock("@/components/shared/PeriodoPicker", () => ({ PeriodoPicker: () => null }));

const { RelatoriosTab } = await import("@/components/dashboard/relatorio/RelatoriosTab");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

const dados = (): ResultadoRelatorio => ({ colunas: [], linhas: [], total_base: 0, truncado: false, avisos: [], gerado_em: "x" });
const doc2 = (): DocumentoRelatorio => {
  const d = structuredClone(DOCUMENTO_PADRAO);
  const b2 = novoBloco({ ...CONFIG_PADRAO, eixos: ["categoria"], medidas: ["n_produtos"] });
  return { ...d, titulo: "Doc", blocos: [d.blocos[0], b2] };
};

// ───────────────────────────────── (A) funções puras ─────────────────────────────────

describe("[T9 A] planoDeGeracao / validarPlano", () => {
  it("1 item por bloco, na ordem, com a config EFETIVA (herda período/filtros do documento; o bloco 'só dele' usa os próprios)", () => {
    const d = doc2();
    d.filtros = { colecoes: ["c1"] };
    d.blocos[1] = { ...d.blocos[1], herdaFiltros: false, config: { ...d.blocos[1].config, filtros: { colecoes: ["x9"] } } };
    const plano = planoDeGeracao(d);
    expect(plano.map((p) => p.blocoId)).toEqual(d.blocos.map((b) => b.id));
    expect(plano.map((p) => p.indice)).toEqual([0, 1]);
    expect(plano[0].config.filtros.colecoes).toEqual(["c1"]);
    expect(plano[1].config.filtros.colecoes).toEqual(["x9"]);
    expect(plano[0].config).toEqual(configEfetiva(d, d.blocos[0]));
  });
  it("com `ids` gera só esses blocos; nunca devolve o documento (config é uma ConfigRelatorio)", () => {
    const d = doc2();
    const plano = planoDeGeracao(d, [d.blocos[1].id]);
    expect(plano).toHaveLength(1);
    expect(plano[0].blocoId).toBe(d.blocos[1].id);
    expect(plano[0].config).not.toHaveProperty("blocos");
    expect(plano[0].config.v).toBe(1);
  });
  it("validarPlano recusa config inválida citando o bloco (só prefixa quando há vários)", () => {
    const d = doc2();
    d.blocos[1] = { ...d.blocos[1], config: { ...d.blocos[1].config, medidas: [] } };
    const r = validarPlano(planoDeGeracao(d), true);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/^Bloco 2: /);
    const r1 = validarPlano(planoDeGeracao(d), false);
    if (!r1.ok) expect(r1.erro).not.toMatch(/^Bloco/);
    expect(validarPlano(planoDeGeracao(doc2()), true).ok).toBe(true);
  });
});

describe("[T9 A] executarPlano (Gerar relatório todo)", () => {
  it("chama o motor 1× por bloco, EM SEQUÊNCIA e na ordem, entregando cada resultado com a config usada", async () => {
    const d = doc2();
    const ordem: string[] = [];
    let emVoo = 0; let maxVoo = 0;
    const executar = vi.fn(async (cfg) => {
      emVoo++; maxVoo = Math.max(maxVoo, emVoo);
      ordem.push(cfg.eixos.join(","));
      await new Promise((r) => setTimeout(r, 1));
      emVoo--;
      return dados();
    });
    const got: [string, ResultadoGerado][] = [];
    const prog: number[] = [];
    const r = await executarPlano(planoDeGeracao(d), executar, { onResultado: (id, res) => got.push([id, res]), onProgresso: (f) => prog.push(f) });
    expect(executar).toHaveBeenCalledTimes(2);
    expect(maxVoo).toBe(1); // nunca 2 em paralelo
    expect(got.map(([id]) => id)).toEqual(d.blocos.map((b) => b.id));
    expect(got[0][1].config).toEqual(configEfetiva(d, d.blocos[0]));
    expect(prog).toEqual([0, 1, 2]);
    expect(r).toEqual({ concluidos: 2, cancelado: false });
  });
  it("guarda de época: se `ativo()` cai no meio, NÃO chama os próximos nem entrega o resultado em voo", async () => {
    const d = { ...doc2() };
    d.blocos = [...d.blocos, novoBloco()];
    let ativo = true;
    const executar = vi.fn(async () => { ativo = false; return dados(); }); // "abriu outro relatório" durante a 1ª chamada
    const got: string[] = [];
    const r = await executarPlano(planoDeGeracao(d), executar, { ativo: () => ativo, onResultado: (id) => got.push(id) });
    expect(executar).toHaveBeenCalledTimes(1);
    expect(got).toEqual([]);
    expect(r).toEqual({ concluidos: 0, cancelado: true });
  });
  it("1ª falha interrompe, lança ErroDeBloco com o índice e mantém os blocos já entregues", async () => {
    const d = { ...doc2() };
    d.blocos = [...d.blocos, novoBloco()];
    const executar = vi.fn(async () => dados())
      .mockResolvedValueOnce(dados())
      .mockRejectedValueOnce({ message: "relatorio_sem_medida" });
    const got: string[] = [];
    const p = executarPlano(planoDeGeracao(d), executar, { onResultado: (id) => got.push(id) });
    await expect(p).rejects.toBeInstanceOf(ErroDeBloco);
    await p.catch((e: ErroDeBloco) => { expect(e.indice).toBe(1); expect(e.blocoId).toBe(d.blocos[1].id); expect(e.causa).toEqual({ message: "relatorio_sem_medida" }); });
    expect(executar).toHaveBeenCalledTimes(2); // o 3º nem foi chamado
    expect(got).toEqual([d.blocos[0].id]);
  });
});

describe("[T9 A] montarConfigParaSalvar (o `_config` de relatorio_salvar)", () => {
  it("é o envelope do documento com `blocos` e passa em validarDocumento; título vazio cai no nome do relatório", () => {
    const d = doc2();
    d.titulo = "";
    const env = montarConfigParaSalvar(d, "  Mix de inverno ");
    expect(env.v).toBe(1);
    expect(env.titulo).toBe("Mix de inverno");
    expect(env.blocos).toHaveLength(2);
    expect(env.blocos.map((b) => b.id)).toEqual(d.blocos.map((b) => b.id));
    expect(env).toHaveProperty("periodo");
    expect(env).toHaveProperty("filtros");
    const v = validarDocumento(env);
    expect(v.ok).toBe(true);
  });
  it("título do documento tem prioridade sobre o nome; não muta o documento de origem", () => {
    const d = doc2();
    const antes = JSON.stringify(d);
    expect(montarConfigParaSalvar(d, "outro nome").titulo).toBe("Doc");
    expect(JSON.stringify(d)).toBe(antes);
  });
  it("normaliza cada bloco (gráfico 'linha' sem eixo de tempo volta para barras)", () => {
    const d = doc2();
    d.blocos[0] = { ...d.blocos[0], config: { ...d.blocos[0].config, grafico: { tipo: "linha" } } };
    expect(montarConfigParaSalvar(d, "x").blocos[0].config.grafico.tipo).toBe("barras");
  });
});

describe("[T9 A] filtros globais × por bloco + desatualizados", () => {
  const gerado = (d: DocumentoRelatorio): Map<string, ResultadoGerado> =>
    new Map(planoDeGeracao(d).map((p) => [p.blocoId, { dados: dados(), config: p.config }]));

  it("recém-gerado = nada desatualizado", () => {
    const d = doc2();
    expect(desatualizadosDoDocumento(d, gerado(d)).size).toBe(0);
  });
  it("mudar período/filtros GLOBAIS marca só os blocos que herdam", () => {
    let d = doc2();
    d = { ...d, blocos: [d.blocos[0], { ...d.blocos[1], herdaFiltros: false }] };
    const res = gerado(d);
    const d1 = aplicarFiltros(d, d.blocos[0].id, { colecoes: ["c1"] });
    expect(d1.filtros.colecoes).toEqual(["c1"]); // foi para o DOCUMENTO
    expect(d1.blocos[0].config.filtros.colecoes).toBeUndefined();
    expect([...desatualizadosDoDocumento(d1, res)]).toEqual([d.blocos[0].id]);
    const d2 = aplicarPeriodo(d, d.blocos[0].id, { de: "2026-01-01" });
    expect(d2.periodo.de).toBe("2026-01-01");
    expect([...desatualizadosDoDocumento(d2, res)]).toEqual([d.blocos[0].id]);
  });
  it("filtrar SÓ UM bloco edita a config dele e não desatualiza os outros", () => {
    const d0 = doc2();
    const res = gerado(d0);
    const d = alternarHerdaFiltros(d0, d0.blocos[1].id, false);
    const d1 = aplicarFiltros(d, d.blocos[1].id, { colecoes: ["c7"] });
    expect(d1.filtros.colecoes).toBeUndefined();
    expect(d1.blocos[1].config.filtros.colecoes).toEqual(["c7"]);
    expect([...desatualizadosDoDocumento(d1, res)]).toEqual([d0.blocos[1].id]);
  });
  it("voltar ao valor antigo 'des-desatualiza' (derivado, não fica preso)", () => {
    const d = doc2();
    const res = gerado(d);
    const mudou = aplicarFiltros(d, d.blocos[0].id, { colecoes: ["c1"] });
    expect(desatualizadosDoDocumento(mudou, res).size).toBe(2);
    const voltou = aplicarFiltros(mudou, d.blocos[0].id, { colecoes: undefined });
    expect(desatualizadosDoDocumento(voltou, res).size).toBe(0);
  });
  it("aplicar o MESMO valor devolve o mesmo objeto (sem render à toa)", () => {
    const d = aplicarFiltros(doc2(), DOCUMENTO_PADRAO.blocos[0].id, { colecoes: ["c1"] });
    expect(aplicarFiltros(d, d.blocos[0].id, { colecoes: ["c1"] })).toBe(d);
  });
  it("desligar a herança começa com CÓPIA dos filtros do relatório; religar volta a usar os do relatório", () => {
    let d = doc2();
    d = aplicarFiltros(d, d.blocos[0].id, { colecoes: ["c1"] });
    const so = alternarHerdaFiltros(d, d.blocos[0].id, false);
    expect(so.blocos[0].herdaFiltros).toBe(false);
    expect(alvoDeFiltros(so, so.blocos[0].id).filtros.colecoes).toEqual(["c1"]);
    const so2 = aplicarFiltros(so, so.blocos[0].id, { colecoes: ["c9"] });
    expect(so2.filtros.colecoes).toEqual(["c1"]);
    const volta = alternarHerdaFiltros(so2, so2.blocos[0].id, true);
    expect(alvoDeFiltros(volta, volta.blocos[0].id).filtros.colecoes).toEqual(["c1"]);
  });
});

describe("[T9 A] blocos (anexar/duplicar/remover/renomear)", () => {
  it("anexar respeita MAX_BLOCOS", () => {
    let d = structuredClone(DOCUMENTO_PADRAO);
    for (let i = d.blocos.length; i < MAX_BLOCOS; i++) { const r = anexarBloco(d); expect(r).not.toBeNull(); d = r!.doc; }
    expect(d.blocos).toHaveLength(MAX_BLOCOS);
    expect(anexarBloco(d)).toBeNull();
    expect(duplicarBloco(d, d.blocos[0].id)).toBeNull();
  });
  it("anexar não muta o documento e o bloco novo herda os filtros do relatório", () => {
    const d = structuredClone(DOCUMENTO_PADRAO);
    const r = anexarBloco(d)!;
    expect(d.blocos).toHaveLength(1);
    expect(r.doc.blocos).toHaveLength(2);
    expect(r.doc.blocos[1].id).toBe(r.id);
    expect(r.doc.blocos[1].herdaFiltros).toBe(true);
  });
  it("duplicar insere logo abaixo, com id novo e sem copiar resultado; remover nunca deixa o documento vazio", () => {
    const d = doc2();
    const r = duplicarBloco(d, d.blocos[0].id)!;
    expect(r.doc.blocos.map((b) => b.id)).toEqual([d.blocos[0].id, r.id, d.blocos[1].id]);
    expect(r.id).not.toBe(d.blocos[0].id);
    const rem = removerBloco(r.doc, r.id)!;
    expect(rem.doc.blocos).toHaveLength(2);
    expect(rem.proximo).toBe(d.blocos[1].id);
    expect(removerBloco(structuredClone(DOCUMENTO_PADRAO), DOCUMENTO_PADRAO.blocos[0].id)).toBeNull();
  });
  it("renomear: vazio volta ao automático", () => {
    const d = doc2();
    const a = renomearBloco(d, d.blocos[0].id, "  Mix  ");
    expect(a.blocos[0].titulo).toBe("Mix");
    expect(renomearBloco(a, a.blocos[0].id, "  ").blocos[0].titulo).toBeUndefined();
  });
});

// ───────────────────────────────── (B) render real ─────────────────────────────────

const VAZIO = { colecoes: [], subcolecoes: [], linhas: [], grupos: [], categorias: [], estilistas: [], etapas: [], origens: [] };
let root: Root | null = null;
let host: HTMLElement | null = null;
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const botoes = () => Array.from(document.querySelectorAll("button")) as HTMLButtonElement[];
const botao = (txt: string) => botoes().find((b) => b.textContent?.trim().includes(txt));
const botaoExato = (txt: string) => botoes().find((b) => b.textContent?.trim() === txt);
const porAria = (txt: string) => botoes().find((b) => b.getAttribute("aria-label") === txt);
const clicar = async (b: Element | null | undefined) => {
  if (!b) throw new Error("elemento não encontrado");
  await act(async () => { (b as HTMLElement).click(); });
  await tick(10);
};
const chamadas = (nome: string) => rpcMock.mock.calls.filter((c) => c[0] === nome);

beforeEach(() => {
  store.m.clear();
  rpcMock.mockReset();
  rpcMock.mockImplementation(async (nome: string) => {
    if (nome === "relatorio_opcoes") return { data: { ...VAZIO, colecoes: [{ id: "c1", nome: "C1" }, { id: "c2", nome: "C2" }] }, error: null };
    if (nome === "relatorio_executar") return { data: dados(), error: null };
    if (nome === "relatorio_salvar") return { data: "novo-id", error: null };
    if (nome === "relatorios_listar") return { data: { apagados: 0, meus: [], da_loja: [] }, error: null };
    return { data: null, error: null };
  });
});
afterEach(async () => { if (root) await act(async () => root!.unmount()); host?.remove(); root = null; host = null; });

async function montar() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(RelatoriosTab, {}))); });
  await tick(20);
}

describe("[T9 B] RelatoriosTab como documento", () => {
  it("começa com 1 bloco e o botão 'Adicionar ao documento' anexa o 2º (que passa a ser o em edição)", async () => {
    await montar();
    expect(porAria("Editar Bloco 1")).toBeTruthy();
    expect(porAria("Editar Bloco 2")).toBeUndefined();
    expect(botao("Gerar relatório todo")).toBeUndefined(); // 1 bloco: "Gerar relatório" já é o todo
    const add = botao("Adicionar ao documento");
    expect(add).toBeTruthy();
    expect(document.body.textContent).toContain("Este relatório tem 1 bloco.");
    await clicar(add);
    expect(document.body.textContent).not.toContain("Este relatório tem 1 bloco.");
    expect(porAria("Editar Bloco 2")).toBeTruthy();
    expect(document.body.textContent).toContain("Editando: Bloco 2");
    expect(botao("Gerar relatório todo")).toBeTruthy();
  });

  it("Salvar envia `_config` com o envelope do documento (`blocos`)", async () => {
    await montar();
    await clicar(botao("Adicionar ao documento"));
    await clicar(botaoExato("Salvar"));
    const nome = document.querySelector("#rel-nome") as HTMLInputElement;
    expect(nome).toBeTruthy();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(nome, "Meu doc");
      nome.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const salvarDlg = botoes().filter((b) => b.textContent?.trim() === "Salvar").pop();
    await clicar(salvarDlg);
    const c = chamadas("relatorio_salvar");
    expect(c).toHaveLength(1);
    const cfg = (c[0][1] as any)._config;
    expect(cfg).toHaveProperty("blocos");
    expect(cfg.blocos).toHaveLength(2);
    expect(cfg.titulo).toBe("Meu doc");
    expect(cfg.v).toBe(1);
    expect((c[0][1] as any)._nome).toBe("Meu doc");
  });

  it("'Gerar relatório todo' chama relatorio_executar 1× por bloco, com a config de UM bloco (nunca o documento)", async () => {
    await montar();
    await clicar(botao("Adicionar ao documento"));
    await clicar(botao("Adicionar ao documento"));
    rpcMock.mockClear();
    await clicar(botao("Gerar relatório todo"));
    const c = chamadas("relatorio_executar");
    expect(c).toHaveLength(3);
    for (const x of c) {
      expect((x[1] as any)._config).not.toHaveProperty("blocos");
      expect((x[1] as any)._config.v).toBe(1);
    }
    // todos os blocos têm resultado → a prévia mostra um título por bloco
    expect(document.querySelectorAll('section[aria-label="Resultado do relatório"] h3')).toHaveLength(3);
  });

  it("'Gerar este bloco' gera só o bloco em edição (1 chamada)", async () => {
    await montar();
    await clicar(botao("Adicionar ao documento"));
    rpcMock.mockClear();
    await clicar(botao("Gerar este bloco"));
    expect(chamadas("relatorio_executar")).toHaveLength(1);
  });

  it("filtro GLOBAL marca os blocos como desatualizados; 'Filtrar só este bloco' marca só o dele", async () => {
    await montar();
    await clicar(botao("Adicionar ao documento")); // 2 blocos, o 2º em edição
    await clicar(botao("Gerar relatório todo"));
    const badges = () => document.querySelectorAll("ul li .border-warning").length;
    expect(badges()).toBe(0);

    await clicar(document.querySelector('[data-edit="Coleção"]')); // editando o 2º, que herda → filtro do RELATÓRIO
    expect(badges()).toBe(2);

    await clicar(botao("Gerar relatório todo"));
    expect(badges()).toBe(0);

    await clicar(botao("Filtrar só este bloco")); // o 2º passa a ter filtros próprios (cópia → nada muda ainda)
    expect(badges()).toBe(0);
    expect(document.querySelector('[data-val="Coleção"]')?.textContent).toBe("c2");
    await clicar(document.querySelector('[data-edit="Coleção"]')); // c2 → c1 SÓ no bloco 2
    expect(document.querySelector('[data-val="Coleção"]')?.textContent).toBe("c1");
    expect(badges()).toBe(1);
    const rotulos = Array.from(document.querySelectorAll("ul li .border-warning")).map((el) => el.closest("li")?.textContent ?? "");
    expect(rotulos[0]).toContain("Bloco 2");

    await clicar(botao("Filtros do relatório")); // volta a herdar → o filtro do relatório (c2) vale de novo → nada desatualizado
    expect(badges()).toBe(0);
  });
});
