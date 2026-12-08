// @vitest-environment happy-dom
// Direcionamento · drawer de configuração das regras (reforma, Task 5).
//   Parte 1 — helper puro (`regras-editor`): catálogo (anti-drift com tipos.ts), condição (eh_repeticao booleano, texto só `=`),
//             percent_lojas (Σ=100 por tamanho, chaves canônicas, loja órfã), frase gerada, serialização (blocos inline) e payload CAS.
//   Parte 2 — render real (react-dom + happy-dom) do drawer com supabase/permissões mockados: adicionar, reordenar, editar,
//             Σ=100 trava o Salvar, Salvar → `salvar_config_loja` (`_mudancas`/`_base`), P0409, leitor só-leitura.
//   Parte 3 — asserções de FONTE (o que o render não alcança): o plug no índice e o caminho de gravação único.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import {
  CAMPOS_CONDICAO, TIPOS_REGRA, normalizarCondicao, normalizarRegra, LEITURA_PADRAO,
  type Condicao, type ParamsPercentLojas,
} from "@/lib/direcionamento/tipos";
import {
  GRUPOS_CATALOGO, TIPO_META, CAMPO_META, regraNova, blocoNovo, condicaoNova, trocarCampoCondicao, operadoresDoCampo,
  fraseRegra, fraseCondicoes, errosRegra, errosPercentLojas, colunasTamanho, canonicalizarPesosDetalhados,
  serializarRegra, serializarItens, contarReferenciasOrfas, montarPayloadRegras, carregarItens, trocarOperador, fraseCondicao,
} from "@/lib/direcionamento/regras-editor";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};
(Element.prototype as any).hasPointerCapture ??= () => false;
(Element.prototype as any).releasePointerCapture ??= () => {};

const L1 = "11111111-1111-4111-8111-111111111111";
const L2 = "22222222-2222-4222-8222-222222222222";
const L3 = "33333333-3333-4333-8333-333333333333";
const ORFA = "99999999-9999-4999-8999-999999999999";
const NOMES: Record<string, string> = { [L1]: "E-commerce", [L2]: "Moema", [L3]: "Diamond" };
const existe = (id: string) => id in NOMES;
const ctx = { lojaExiste: existe, tamanhos: ["P", "M", "G"] as readonly string[] };
const nomeLoja = (id: string) => NOMES[id] ?? "loja removida";

// ───────────────────────────── Parte 1 — helper puro ─────────────────────────────
describe("regras-editor — catálogo (anti-drift com tipos.ts)", () => {
  it("os grupos cobrem TODOS os tipos de tipos.ts (menos 'blocos') uma vez só: 8 + 4 + 1 + 3", () => {
    const todos = GRUPOS_CATALOGO.flatMap((g) => [...g.tipos]);
    expect([...todos].sort()).toEqual([...TIPOS_REGRA].filter((t) => t !== "blocos").sort());
    expect(new Set(todos).size).toBe(todos.length);
    expect(GRUPOS_CATALOGO.map((g) => [g.id, g.tipos.length])).toEqual([["quantidade", 8], ["limites", 4], ["condicao", 1], ["ajustes", 3]]);
    for (const t of todos) expect(TIPO_META[t].rotulo.length).toBeGreaterThan(3);
  });

  it("todo campo de condição de tipos.ts tem rótulo e natureza (texto/booleano/número derivados, não digitados à mão)", () => {
    for (const c of CAMPOS_CONDICAO) expect(CAMPO_META[c].rotulo.length).toBeGreaterThan(2);
    expect(CAMPO_META.eh_repeticao.natureza).toBe("booleano");
    for (const c of ["categoria", "linha", "colecao", "tipo_produto"] as const) expect(CAMPO_META[c].natureza).toBe("texto");
    for (const c of ["total", "sobra", "peca_tamanho", "num_cores", "faixa_preco"] as const) expect(CAMPO_META[c].natureza).toBe("numero");
  });

  it("regraNova de cada tipo vira regra válida para o motor (percent_lojas só depois de ter pesos)", () => {
    for (const g of GRUPOS_CATALOGO) {
      for (const t of g.tipos) {
        const r = regraNova(t, [L1]);
        if (t === "percent_lojas") {
          expect(normalizarRegra(serializarRegra(r, existe, ["P"]))).toBeNull(); // sem pesos: fail-closed (a UI bloqueia o Salvar)
          continue;
        }
        const s = serializarRegra(r, existe, ["P", "M"]);
        expect(normalizarRegra(s), `tipo ${t}`).not.toBeNull();
      }
    }
  });
});

describe("regras-editor — condição", () => {
  it("eh_repeticao grava BOOLEAN JSON (nunca 'sim'/'não'), só `=`, sem valor2/margem", () => {
    const c = trocarCampoCondicao({ campo: "total", op: "entre", valor: 5, valor2: 9, margem: 2 }, "eh_repeticao");
    expect(c).toEqual({ campo: "eh_repeticao", op: "=", valor: true });
    expect(operadoresDoCampo("eh_repeticao")).toEqual(["="]);
    const r = regraNova("condicao");
    (r.params as any).condicoes = [{ ...c, valor: false }];
    const s = serializarRegra(r, existe, []) as any;
    expect(s.params.condicoes[0].valor).toBe(false);
    expect(typeof s.params.condicoes[0].valor).toBe("boolean");
    expect(JSON.stringify(s)).not.toMatch(/sim|não|nao/i);
    expect(normalizarCondicao(s.params.condicoes[0])).not.toBeNull();
  });

  it("campos TEXTUAIS só oferecem `=`; os numéricos oferecem os 6 operadores", () => {
    for (const c of ["categoria", "linha", "colecao", "tipo_produto"] as const) expect(operadoresDoCampo(c)).toEqual(["="]);
    for (const c of ["total", "sobra", "peca_tamanho", "num_cores", "faixa_preco"] as const) expect(operadoresDoCampo(c)).toEqual([">", ">=", "<", "<=", "=", "entre"]);
  });

  it("trocar o campo reajusta operador/valor à natureza do campo (texto → '=' + string; tipo_produto nasce 'interno')", () => {
    expect(trocarCampoCondicao({ campo: "total", op: ">", valor: 24 }, "categoria")).toEqual({ campo: "categoria", op: "=", valor: "" });
    expect(trocarCampoCondicao({ campo: "total", op: ">", valor: 24 }, "tipo_produto")).toEqual({ campo: "tipo_produto", op: "=", valor: "interno" });
    expect(trocarCampoCondicao({ campo: "eh_repeticao", op: "=", valor: true }, "sobra")).toEqual({ campo: "sobra", op: ">=", valor: 0 });
    expect(trocarCampoCondicao({ campo: "total", op: ">", valor: 24 }, "num_cores")).toEqual({ campo: "num_cores", op: ">", valor: 24 });
    expect(trocarCampoCondicao(condicaoNova(), "peca_tamanho")).toMatchObject({ campo: "peca_tamanho", tamanho: 0 });
  });

  it("condição de texto vazia é erro; preenchida passa", () => {
    const r = regraNova("condicao");
    (r.params as any).condicoes = [trocarCampoCondicao(condicaoNova(), "categoria")];
    expect(errosRegra(r, ctx).join(" ")).toMatch(/condi/i);
    (r.params as any).condicoes = [{ campo: "categoria", op: "=", valor: "Vestido" }];
    expect(errosRegra(r, ctx)).toEqual([]);
  });
});

describe("regras-editor — percent_lojas (Σ=100, chaves canônicas, órfã)", () => {
  const det = (pesos: Record<string, Record<string, number>>): ParamsPercentLojas => ({
    modo: "detalhado", pesos: Object.entries(pesos).map(([loja, porTamanho]) => ({ loja, porTamanho })),
  });

  it("detalhado: EXIGE Σ=100 em cada tamanho (aponta qual não fecha)", () => {
    const ruim = det({ [L2]: { P: 60, M: 50, G: 50 }, [L3]: { P: 40, M: 40, G: 50 } });
    const e = errosPercentLojas(ruim, ctx);
    expect(e.length).toBe(1);
    expect(e[0]).toContain("M");
    expect(e[0]).toContain("90");
    const bom = det({ [L2]: { P: 60, M: 50, G: 50 }, [L3]: { P: 40, M: 50, G: 50 } });
    expect(errosPercentLojas(bom, ctx)).toEqual([]);
  });

  it("detalhado: 33,33 + 33,33 + 33,34 fecha (decimais), 99,9 não", () => {
    const tres = det({ [L1]: { P: 33.33 }, [L2]: { P: 33.33 }, [L3]: { P: 33.34 } });
    expect(errosPercentLojas(tres, { lojaExiste: existe, tamanhos: ["P"] })).toEqual([]);
    const quase = det({ [L1]: { P: 33.3 }, [L2]: { P: 33.3 }, [L3]: { P: 33.3 } });
    expect(errosPercentLojas(quase, { lojaExiste: existe, tamanhos: ["P"] }).length).toBe(1);
  });

  it("simples: não exige Σ=100 (pesos relativos), só pelo menos uma loja com % > 0", () => {
    expect(errosPercentLojas({ modo: "simples", pesos: [{ loja: L2, percent: 60 }, { loja: L3, percent: 20 }] }, ctx)).toEqual([]);
    expect(errosPercentLojas({ modo: "simples", pesos: [{ loja: L2, percent: 0 }] }, ctx).length).toBe(1);
    expect(errosPercentLojas({ modo: "simples", pesos: [] }, ctx).length).toBe(1);
  });

  it("chaves de tamanho CANÔNICAS: 'M' e ' m ' viram UMA coluna (a do cadastro), última vence como no motor", () => {
    expect(colunasTamanho(["P", "M", " m ", "G"], [])).toEqual(["P", "M", "G"]);
    const sujo = [{ loja: L2, porTamanho: { P: 10, "M": 20, " m ": 30, "gg": 5 } }];
    const [limpo] = canonicalizarPesosDetalhados(sujo, colunasTamanho(["P", "M", "G"], sujo));
    expect(Object.keys(limpo.porTamanho).sort()).toEqual(["M", "P", "gg"]);
    expect(limpo.porTamanho.M).toBe(30);
  });

  it("loja órfã não conta na soma: Σ só das lojas que existem (a UI manda remover a linha e redistribuir)", () => {
    const p = det({ [L2]: { P: 50, M: 50, G: 50 }, [ORFA]: { P: 50, M: 50, G: 50 } });
    expect(errosPercentLojas(p, ctx).length).toBe(3);
  });

  it("serializa: órfã sai de pesos e de lojas; lojas = pesos; chaves canônicas", () => {
    const r = regraNova("percent_lojas", []);
    r.params = det({ [L2]: { P: 50, " m ": 100 }, [ORFA]: { P: 50 } }) as any;
    const s = serializarRegra(r, existe, ["P", "M"]) as any;
    expect(s.params.pesos.map((p: any) => p.loja)).toEqual([L2]);
    expect(Object.keys(s.params.pesos[0].porTamanho).sort()).toEqual(["M", "P"]);
    expect(s.lojas).toEqual([L2]);
  });
});

describe("regras-editor — frase gerada e blocos", () => {
  it("frase da condição: operadores, margem, conectores E/OU (esquerda → direita)", () => {
    const f = fraseCondicoes([
      { campo: "total", op: ">=", valor: 24 },
      { campo: "num_cores", op: "<", valor: 3, conect: "E" },
      { campo: "eh_repeticao", op: "=", valor: false, conect: "OU" },
    ]);
    expect(f).toContain("o total recebido da cor for pelo menos 24");
    expect(f).toContain(" e o número de cores for menor que 3");
    expect(f).toContain(" ou o produto não for repetição");
    expect(fraseCondicoes([{ campo: "sobra", op: "entre", valor: 8, valor2: 16, margem: 2 }])).toContain("entre 8 e 16");
    expect(fraseCondicoes([{ campo: "categoria", op: "=", valor: "Vestido" }])).toContain('"Vestido"');
  });

  it("construtor por blocos: a frase nasce da composição quantidade + limites + condições", () => {
    const b = blocoNovo();
    b.lojas = [L1];
    (b.quantidade.params as any).min = 8;
    b.limites = [regraNova("maxtotal") as any];
    (b.limites[0].params as any).teto = 16;
    b.condicoes = [{ campo: "total", op: ">=", valor: 24 }];
    const f = fraseRegra(b, { nomeLoja, tamanhos: ["P", "M", "G"] });
    expect(f).toContain("E-commerce");
    expect(f).toContain("guarda 8 peças por cor");
    expect(f).toContain("no máximo 16 peças por cor");
    expect(f).toContain("só quando o total recebido da cor for pelo menos 24");
    // mudou a composição → mudou a frase (determinística)
    b.condicoes = [];
    expect(fraseRegra(b, { nomeLoja, tamanhos: [] })).not.toContain("só quando");
    expect(fraseRegra(b, { nomeLoja, tamanhos: [] })).toBe(fraseRegra(b, { nomeLoja, tamanhos: [] }));
  });

  it("loja removida aparece como 'loja removida' na frase", () => {
    const r = regraNova("minimo", [ORFA]);
    expect(fraseRegra(r, { nomeLoja, tamanhos: [] })).toMatch(/loja removida/i);
  });

  it("serializa o composto com quantidade/limites INLINE (o banco valida percent_lojas na quantidade) e o motor lê de volta", () => {
    const b = blocoNovo();
    b.lojas = [L1];
    b.limites = [regraNova("maxmais") as any];
    b.limites[0].params = { ref: L2, margem: 2 } as any;
    b.condicoes = [{ campo: "eh_repeticao", op: "=", valor: true }];
    const s = serializarRegra(b, existe, []) as any;
    expect(s).toMatchObject({ tipo: "blocos", lojas: [L1], quantidade: { tipo: "minimo", min: 8 }, limites: [{ tipo: "maxmais", ref: L2, margem: 2 }], condicoes: [{ campo: "eh_repeticao", op: "=", valor: true }] });
    expect(s.quantidade.params).toBeUndefined();
    const volta = normalizarRegra(s) as any;
    expect(volta.tipo).toBe("blocos");
    expect(volta.limites[0].params).toEqual({ ref: L2, margem: 2 });
  });

  it("blocos com percent_lojas: pesos inline no objeto de quantidade; lojas = lojas dos pesos", () => {
    const b = blocoNovo();
    b.quantidade = regraNova("percent_lojas") as any;
    b.quantidade.params = { modo: "simples", pesos: [{ loja: L2, percent: 60 }, { loja: L3, percent: 40 }] } as any;
    const s = serializarRegra(b, existe, []) as any;
    expect(s.quantidade).toEqual({ tipo: "percent_lojas", modo: "simples", pesos: [{ loja: L2, percent: 60 }, { loja: L3, percent: 40 }] });
    expect(s.lojas).toEqual([L2, L3]);
  });
});

describe("regras-editor — validação, órfãs e payload CAS", () => {
  it("quantidade sem loja é erro; limite sem loja não; espelhar/maxmais exigem a loja de referência", () => {
    expect(errosRegra(regraNova("minimo", []), ctx).join()).toMatch(/loja/i);
    expect(errosRegra(regraNova("minimo", [L1]), ctx)).toEqual([]);
    expect(errosRegra(regraNova("maxtotal"), ctx)).toEqual([]);
    expect(errosRegra(regraNova("espelhar", [L1]), ctx).join()).toMatch(/refer/i);
    expect(errosRegra(regraNova("maxmais"), ctx).join()).toMatch(/refer/i);
  });

  it("conta e remove as referências a loja removida ao serializar (o servidor recusa loja inexistente)", () => {
    const itens = carregarItens([
      { tipo: "minimo", lojas: [L1, ORFA], params: { min: 8 } },
      { tipo: "percent_lojas", lojas: [], params: { modo: "simples", pesos: [{ loja: L2, percent: 50 }, { loja: ORFA, percent: 50 }] } },
    ], ["P"], (() => { let n = 0; return () => `k${n++}`; })());
    expect(contarReferenciasOrfas(itens, existe)).toBe(2); // 2 REGRAS citam loja removida
    const s = serializarItens(itens, existe, ["P"]) as any[];
    expect(s[0].lojas).toEqual([L1]);
    expect(s[1].lojas).toEqual([L2]);
    expect(JSON.stringify(s)).not.toContain(ORFA);
  });

  it("item inválido vindo do banco é PRESERVADO como veio (não some em silêncio ao salvar)", () => {
    const itens = carregarItens([{ tipo: "tipo_do_futuro", x: 1 }, { tipo: "central" }], [], (() => { let n = 0; return () => `k${n++}`; })());
    expect(itens[0].regra).toBeNull();
    expect(serializarItens(itens, existe, [])[0]).toEqual({ tipo: "tipo_do_futuro", x: 1 });
  });

  it("payload: só as colunas TOCADAS, com a base CRUA do servidor (CAS por coluna)", () => {
    const baseRaw = { direcionamento_regras: [{ tipo: "central" }], direcionamento_leitura: { margem: 5 } };
    const igualAoInicial = montarPayloadRegras({
      regras: [{ tipo: "central", lojas: [], params: {} }], regrasInicial: [{ tipo: "central", lojas: [], params: {} }],
      leitura: { ...LEITURA_PADRAO, margem: 5 }, leituraInicial: { ...LEITURA_PADRAO, margem: 5 }, baseRaw,
    });
    expect(igualAoInicial).toEqual({ mudancas: {}, base: {} });

    const soRegras = montarPayloadRegras({
      regras: [{ tipo: "central", lojas: [], params: {} }, { tipo: "maxtotal", lojas: [], params: { teto: 16 } }],
      regrasInicial: [{ tipo: "central", lojas: [], params: {} }],
      leitura: LEITURA_PADRAO, leituraInicial: LEITURA_PADRAO, baseRaw,
    });
    expect(Object.keys(soRegras.mudancas)).toEqual(["direcionamento_regras"]);
    expect(soRegras.base).toEqual({ direcionamento_regras: [{ tipo: "central" }] }); // CRU, não o normalizado

    const soLeitura = montarPayloadRegras({
      regras: [], regrasInicial: [], leitura: { margem: 4, limiar: 0.1, opcao4x: false }, leituraInicial: LEITURA_PADRAO, baseRaw: {},
    });
    expect(soLeitura.mudancas).toEqual({ direcionamento_leitura: { margem: 4, limiar: 0.1, opcao4x: false } });
    expect(soLeitura.base).toEqual({ direcionamento_leitura: null }); // loja sem linha/coluna = base null
  });
});

describe("regras-editor — achados da revisão T5 (I1, I2, M2)", () => {
  it("I1: modificadora (limite/condição/ajuste) que só apontava para loja removida BLOQUEIA o Salvar (nunca vira lojas:[] calado)", () => {
    const soOrfa = regraNova("maxtotal", [ORFA]);
    const e = errosRegra(soOrfa, ctx);
    expect(e.length).toBe(1);
    expect(e[0]).toMatch(/loja removida/i);
    // parcial: ainda sobra loja viva -> sem erro, e o serializador limpa só a órfã
    const parcial = regraNova("maxtotal", [L1, ORFA]);
    expect(errosRegra(parcial, ctx)).toEqual([]);
    expect((serializarRegra(parcial, existe, []) as any).lojas).toEqual([L1]);
    // sem lojas desde o início (global/anterior) continua válida
    expect(errosRegra(regraNova("maxtotal", []), ctx)).toEqual([]);
    // condicao e ajuste também
    expect(errosRegra(regraNova("condicao", [ORFA]), ctx).length).toBe(1);
    expect(errosRegra(regraNova("arredonda", [ORFA]), ctx).length).toBe(1);
    // percent_lojas deriva as lojas dos pesos: lojas velhas órfãs não geram este erro
    const pl = regraNova("percent_lojas", [ORFA]);
    pl.params = { modo: "simples", pesos: [{ loja: L2, percent: 100 }] } as any;
    expect(errosRegra(pl, ctx)).toEqual([]);
  });

  it("I2: a posição do tamanho NÃO crava o nome do cadastro (peca_tamanho e substtam)", () => {
    const f = fraseCondicao({ campo: "peca_tamanho", op: ">=", valor: 2, tamanho: 1 }, ["P", "M", "G"]);
    expect(f).toContain("2º tamanho da grade do produto");
    expect(f).not.toMatch(/\(M\)|\bM\b/);
    const r = regraNova("substtam");
    r.params = { trocas: [[0, 1]] } as any;
    const fs = fraseRegra(r, { nomeLoja, tamanhos: ["P", "M", "G"] });
    expect(fs).toContain("1º → 2º");
    expect(fs).not.toMatch(/\bP\b|\bM\b/);
  });

  it("M2: trocar para 'entre' já preenche o 2º valor; 'entre' com ordem invertida é erro", () => {
    const c = trocarOperador({ campo: "total", op: ">=", valor: 10 }, "entre");
    expect(c).toMatchObject({ op: "entre", valor: 10, valor2: 10 });
    expect(trocarOperador(c, ">")).not.toHaveProperty("valor2");
    const r = regraNova("condicao");
    (r.params as any).condicoes = [{ campo: "total", op: "entre", valor: 10, valor2: 5 }];
    expect(errosRegra(r, ctx).join(" ")).toMatch(/menor ou igual|ordem/i);
    (r.params as any).condicoes = [{ campo: "total", op: "entre", valor: 5, valor2: 10 }];
    expect(errosRegra(r, ctx)).toEqual([]);
    (r.params as any).condicoes = [{ campo: "total", op: "entre", valor: 5 }];
    expect(errosRegra(r, ctx).length).toBe(1);
  });
});

// ───────────────────────────── Parte 2 — render do drawer ─────────────────────────────
const db = vi.hoisted(() => ({
  cfg: null as any,
  lojas: [] as any[],
  tamanhos: ["P", "M", "G"] as string[],
  rpc: [] as { name: string; args: any }[],
  rpcErro: null as any,
  cfgLeituras: 0,
}));
const perm = vi.hoisted(() => ({ readOnly: false, admin: true }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => {
  const builder = (tabela: string) => {
    let cols = "";
    const b: any = new Proxy({}, {
      get(_, prop: string) {
        if (prop === "select") return (c: string) => { cols = c; return b; };
        if (prop === "maybeSingle") {
          return () => {
            if (tabela !== "tenant_config") return Promise.resolve({ data: null, error: null });
            if (cols.includes("tamanhos_grade")) return Promise.resolve({ data: { tamanhos_grade: db.tamanhos }, error: null });
            db.cfgLeituras++;
            return Promise.resolve({ data: db.cfg, error: null });
          };
        }
        if (prop === "then") {
          return (res: any, rej: any) => Promise.resolve({ data: tabela === "lojas_direcionamento" ? db.lojas : [], error: null }).then(res, rej);
        }
        return () => b;
      },
    });
    return b;
  };
  const rpc = vi.fn(async (name: string, args: any) => {
    db.rpc.push({ name, args });
    return { data: db.rpcErro ? null : { valores: {} }, error: db.rpcErro };
  });
  return { supabase: { from: builder, rpc } };
});
vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@/components/RequirePermission", () => ({ useReadOnly: () => perm.readOnly }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isTenantAdmin: perm.admin, isSuperAdmin: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("@/components/shared/UnsavedChangesGuard", () => ({
  useUnsavedGuard: (o: { onClose: () => void }) => ({ requestClose: o.onClose, confirm: null }),
  UnsavedChangesGuard: () => null,
}));

const { RegrasDrawer } = await import("@/components/direcionamento/RegrasDrawer");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

let root: Root | null = null;
let host: HTMLElement | null = null;
let qc: InstanceType<typeof QueryClient>;
const fechou = vi.fn();
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
async function montar() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => {
    root!.render(createElement(QueryClientProvider, { client: qc }, createElement(RegrasDrawer, { open: true, onOpenChange: fechou })));
  });
  await tick(40);
}
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T | null;
const qa = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const clicar = async (el: Element | null | undefined) => {
  if (!el) throw new Error("elemento não encontrado");
  await act(async () => { (el as HTMLElement).click(); });
  await tick(10);
};
const digitar = async (el: HTMLInputElement | null, v: string) => {
  if (!el) throw new Error("input não encontrado");
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await tick(5);
};
const tipos = () => qa('[data-testid="regra-linha"]').map((r) => r.getAttribute("data-tipo"));
const salvar = () => q<HTMLButtonElement>('[data-testid="regras-salvar"]');
const expandir = async (i: number) => clicar(qa('[data-testid="regra-expandir"]')[i]);

const SEED = () => [
  { tipo: "minimo", lojas: [L1, ORFA], params: { min: 8 } },
  { tipo: "condicao", lojas: [], params: { condicoes: [{ campo: "eh_repeticao", op: "=", valor: true }] } },
  { tipo: "percent_lojas", lojas: [L2, L3], params: { modo: "detalhado", pesos: [
    { loja: L2, porTamanho: { P: 50, M: 50, G: 50 } },
    { loja: L3, porTamanho: { P: 50, M: 50, G: 40 } },
  ] } },
];

beforeEach(() => {
  db.cfg = { direcionamento_regras: SEED(), direcionamento_leitura: {} };
  db.lojas = [
    { id: L1, nome: "E-commerce", ativo: true, is_default: true, ordem: 1 },
    { id: L2, nome: "Moema", ativo: true, is_default: false, ordem: 2 },
    { id: L3, nome: "Diamond", ativo: true, is_default: false, ordem: 3 },
  ];
  db.tamanhos = ["P", "M", "G"];
  db.rpc = [];
  db.rpcErro = null;
  db.cfgLeituras = 0;
  perm.readOnly = false;
  perm.admin = true;
  fechou.mockReset();
  Object.values(toastMock).forEach((f) => f.mockReset());
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe("RegrasDrawer — lista, catálogo e edição", () => {
  it("lista as regras na ordem (prioridade) com a frase de cada uma", async () => {
    await montar();
    expect(tipos()).toEqual(["minimo", "condicao", "percent_lojas"]);
    const frases = qa('[data-testid="regra-frase"]').map((f) => f.textContent ?? "");
    expect(frases[0]).toContain("E-commerce");
    expect(frases[0]).toContain("guarda 8 peças");
    expect(frases[1]).toContain("repetição");
    expect(salvar()?.disabled).toBe(true); // nada mudou
  });

  it("o catálogo oferece os 4 grupos e os 16 tipos (+ criar jeito novo = blocos); adicionar entra no FIM da lista e abre para editar", async () => {
    await montar();
    expect(qa('[data-testid^="catalogo-tipo-"]').length).toBe(16);
    expect(q('[data-testid="catalogo-novo-jeito"]')).not.toBeNull();
    await clicar(q('[data-testid="catalogo-tipo-maxtotal"]'));
    expect(tipos()).toEqual(["minimo", "condicao", "percent_lojas", "maxtotal"]);
    expect(salvar()?.disabled).toBe(true); // maxtotal sozinho + Σ da regra 3 não fecha
  });

  it("reordenar (Subir/Descer) troca a prioridade", async () => {
    await montar();
    await clicar(q('[aria-label="Descer regra 1"]'));
    expect(tipos()).toEqual(["condicao", "minimo", "percent_lojas"]);
    await clicar(q('[aria-label="Subir regra 3"]'));
    expect(tipos()).toEqual(["condicao", "percent_lojas", "minimo"]);
    expect(q('[aria-label="Subir regra 1"]')?.hasAttribute("disabled")).toBe(true);
  });

  it("quantidade sem loja mostra o erro e trava o Salvar", async () => {
    db.cfg = { direcionamento_regras: [], direcionamento_leitura: {} };
    await montar();
    await clicar(q('[data-testid="catalogo-tipo-minimo"]'));
    expect(tipos()).toEqual(["minimo"]);
    expect(q('[data-testid="regras-erros"]')?.textContent).toMatch(/loja/i);
    expect(salvar()?.disabled).toBe(true);
  });

  it("loja removida aparece como 'loja removida' e NÃO impede salvar; o Salvar a retira", async () => {
    db.cfg = { direcionamento_regras: [SEED()[0]], direcionamento_leitura: {} };
    await montar();
    await expandir(0);
    expect(document.body.textContent).toContain("loja removida");
    await clicar(q('[data-testid="catalogo-tipo-maxtotal"]'));
    expect(salvar()?.disabled).toBe(false);
    await clicar(salvar());
    const args = db.rpc[0].args;
    expect(args._mudancas.direcionamento_regras[0].lojas).toEqual([L1]); // órfã fora
    expect(JSON.stringify(args._mudancas)).not.toContain(ORFA);
    expect(args._base.direcionamento_regras[0].lojas).toEqual([L1, ORFA]); // base CRUA do servidor
  });
});

describe("RegrasDrawer — percent_lojas e condição", () => {
  it("detalhado: Σ≠100 trava o Salvar e mostra o tamanho; corrigir libera", async () => {
    await montar();
    await clicar(q('[aria-label="Subir regra 3"]')); // tira do caminho: só para a ordem mudar e o Salvar poder habilitar
    await expandir(1);
    const erros = q('[data-testid="regras-erros"]')?.textContent ?? "";
    expect(erros).toContain("G");
    expect(erros).toContain("90");
    expect(salvar()?.disabled).toBe(true);
    await digitar(q<HTMLInputElement>(`[data-testid="pl-peso-${L3}-G"]`), "50");
    expect(q('[data-testid="regras-erros"]')).toBeNull();
    expect(salvar()?.disabled).toBe(false);
  });

  it("eh_repeticao: o seletor Sim/Não grava BOOLEAN; Salvar monta `_mudancas`/`_base` do salvar_config_loja", async () => {
    db.cfg = { direcionamento_regras: [SEED()[1]], direcionamento_leitura: {} };
    await montar();
    await expandir(0);
    expect(q('[data-testid="cond-operador"]')).toBeNull(); // sem operador/valor2/margem para sim/não
    expect(q('[data-testid="cond-margem"]')).toBeNull();
    await clicar(q('[data-testid="cond-bool-nao"]'));
    expect(salvar()?.disabled).toBe(false);
    await clicar(salvar());
    expect(db.rpc.length).toBe(1);
    expect(db.rpc[0].name).toBe("salvar_config_loja");
    const { _tenant_id, _mudancas, _base } = db.rpc[0].args;
    expect(_tenant_id).toBe("t1");
    expect(Object.keys(_mudancas)).toEqual(["direcionamento_regras"]);
    expect(_mudancas.direcionamento_regras[0].params.condicoes[0]).toEqual({ campo: "eh_repeticao", op: "=", valor: false });
    expect(typeof _mudancas.direcionamento_regras[0].params.condicoes[0].valor).toBe("boolean");
    expect(Object.keys(_base)).toEqual(["direcionamento_regras"]);
    expect(_base.direcionamento_regras).toEqual([SEED()[1]]);
    expect(fechou).toHaveBeenCalledWith(false); // salvou → fecha
  });

  it("jeito novo por blocos: o diálogo mostra a frase gerada ao vivo e só deixa adicionar com loja", async () => {
    db.cfg = { direcionamento_regras: [], direcionamento_leitura: {} };
    await montar();
    await clicar(q('[data-testid="catalogo-novo-jeito"]'));
    const frase = q('[data-testid="frase-blocos"]');
    expect(frase?.textContent).toContain("guarda 8 peças por cor");
    expect(q<HTMLButtonElement>('[data-testid="blocos-adicionar"]')?.disabled).toBe(true);
  });

  it("edita um composto existente: a frase mostra quantidade + limite + condição", async () => {
    db.cfg = {
      direcionamento_regras: [{ tipo: "blocos", lojas: [L1], quantidade: { tipo: "minimo", min: 8 }, limites: [{ tipo: "maxtotal", teto: 16 }], condicoes: [{ campo: "total", op: ">=", valor: 24 }] }],
      direcionamento_leitura: {},
    };
    await montar();
    expect(tipos()).toEqual(["blocos"]);
    await expandir(0);
    const f = q('[data-testid="frase-blocos"]')?.textContent ?? "";
    expect(f).toContain("guarda 8 peças por cor");
    expect(f).toContain("no máximo 16 peças por cor");
    expect(f).toContain("só quando o total recebido da cor for pelo menos 24");
  });
});

describe("RegrasDrawer — parâmetros da leitura, conflito e leitor", () => {
  it("parâmetros da leitura: editar margem grava só `direcionamento_leitura` (cru da base)", async () => {
    db.cfg = { direcionamento_regras: [], direcionamento_leitura: { margem: 3 } };
    await montar();
    await digitar(q<HTMLInputElement>('[data-testid="leitura-margem"]'), "5");
    expect(salvar()?.disabled).toBe(false);
    await clicar(salvar());
    const { _mudancas, _base } = db.rpc[0].args;
    expect(_mudancas).toEqual({ direcionamento_leitura: { margem: 5, limiar: LEITURA_PADRAO.limiar, opcao4x: true } });
    expect(_base).toEqual({ direcionamento_leitura: { margem: 3 } });
  });

  it("P0409 (outra pessoa gravou): mostra o conflito com as opções, não grava por cima e não é erro genérico", async () => {
    db.cfg = { direcionamento_regras: [], direcionamento_leitura: {} };
    db.rpcErro = { code: "P0409", message: "conflito_versao: config_loja", details: "direcionamento_regras" };
    await montar();
    await clicar(q('[data-testid="catalogo-tipo-maxtotal"]'));
    await clicar(salvar());
    expect(q('[data-testid="regras-conflito"]')).not.toBeNull();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(fechou).not.toHaveBeenCalled();
    // "usar a versão nova" → descarta o rascunho, volta a limpo
    db.cfg = { direcionamento_regras: [{ tipo: "central" }], direcionamento_leitura: {} };
    await clicar(q('[data-testid="conflito-usar-novo"]'));
    expect(tipos()).toEqual(["central"]);
    expect(q('[data-testid="regras-conflito"]')).toBeNull();
  });

  it("leitor (useReadOnly) vê a lista e as frases, mas não edita nem salva", async () => {
    perm.readOnly = true;
    await montar();
    expect(tipos()).toEqual(["minimo", "condicao", "percent_lojas"]);
    expect(qa('[data-testid="regra-frase"]').length).toBe(3);
    expect(salvar()?.disabled).toBe(true);
    for (const b of qa('[data-testid^="catalogo-tipo-"]')) expect((b as HTMLButtonElement).disabled).toBe(true);
    expect(q<HTMLButtonElement>('[data-testid="catalogo-novo-jeito"]')?.disabled).toBe(true);
    expect(document.body.textContent).toMatch(/somente leitura|só leitura/i);
  });

  it("quem edita o Direcionamento mas NÃO é administrador da loja também fica só-leitura (o servidor exige admin)", async () => {
    perm.admin = false;
    await montar();
    expect(salvar()?.disabled).toBe(true);
    expect(q<HTMLButtonElement>('[data-testid="catalogo-tipo-maxtotal"]')?.disabled).toBe(true);
    expect(document.body.textContent).toMatch(/administrador/i);
  });
});

describe("RegrasDrawer — achados da revisão T5", () => {
  it("I1: limite só de loja removida bloqueia o Salvar com erro visível; parcial limpa só a órfã", async () => {
    db.cfg = { direcionamento_regras: [{ tipo: "maxtotal", lojas: [ORFA], params: { teto: 16 } }], direcionamento_leitura: {} };
    await montar();
    await clicar(q('[data-testid="catalogo-tipo-maxtam"]')); // suja o rascunho
    expect(salvar()?.disabled).toBe(true);
    expect(q('[data-testid="regras-erros"]')?.textContent).toMatch(/loja removida/i);
    expect(db.rpc.length).toBe(0);
  });

  it("I1: limite com [viva, removida] salva retirando só a removida", async () => {
    db.cfg = { direcionamento_regras: [{ tipo: "maxtotal", lojas: [L1, ORFA], params: { teto: 16 } }], direcionamento_leitura: {} };
    await montar();
    await clicar(q('[data-testid="catalogo-tipo-maxtam"]'));
    expect(salvar()?.disabled).toBe(false);
    await clicar(salvar());
    expect(db.rpc[0].args._mudancas.direcionamento_regras[0].lojas).toEqual([L1]);
  });

  it("I2: seletores de tamanho (peca_tamanho e substtam) rotulam por POSIÇÃO, sem o nome do cadastro", async () => {
    db.cfg = {
      direcionamento_regras: [
        { tipo: "condicao", lojas: [], params: { condicoes: [{ campo: "peca_tamanho", op: ">=", valor: 1, tamanho: 1 }] } },
        { tipo: "substtam", lojas: [], params: { trocas: [[0, 1]] } },
      ],
      direcionamento_leitura: {},
    };
    await montar();
    await expandir(0);
    const t1 = document.body.textContent ?? "";
    expect(t1).toContain("grade do produto");
    expect(q('[data-testid="cond-tamanho"]')?.textContent).toBe("2º");
    await expandir(1);
    const t2 = document.body.textContent ?? "";
    expect(t2).toContain("grade do produto");
    expect(t2).not.toMatch(/[1-3]º · [PMG]/);
  });
});

// ───────────────────────────── Parte 3 — asserções de FONTE ─────────────────────────────
describe("fonte — plug e caminho único de gravação", () => {
  const lerSrc = (p: string) => readFileSync(p, "utf8");

  it("o índice do Direcionamento tem o botão que abre o drawer", () => {
    const src = lerSrc("src/routes/_authenticated/expedicao.direcionamento.index.tsx");
    expect(src).toContain("RegrasDrawer");
    expect(src).toContain("Regras de distribuição");
  });

  it("o drawer grava SÓ por `salvar_config_loja` (sem UPDATE direto em tenant_config, sem RPC nova)", () => {
    const src = lerSrc("src/components/direcionamento/RegrasDrawer.tsx");
    expect(src).toMatch(/rpc\(\s*"salvar_config_loja"/);
    expect(src).not.toMatch(/from\("tenant_config"\)[^;]*\.(update|upsert|insert)\(/s);
  });

  it("M1: a hidratação espera as lojas assentarem (cache velho não vira 'loja removida')", () => {
    const src = lerSrc("src/components/direcionamento/RegrasDrawer.tsx");
    expect(src).toMatch(/lojasQ\.isSuccess\s*&&[\s\S]{0,120}!lojasQ\.isFetching/);
  });

  it("os catálogos vêm de tipos.ts (nenhuma lista de campos/operadores digitada à mão nos componentes)", () => {
    for (const f of ["CondicaoBuilder", "CatalogoTipos", "ConstrutorBlocos", "ParamsRegra", "ParamsLeitura"]) {
      const src = lerSrc(`src/components/direcionamento/${f}.tsx`);
      expect(src, f).not.toMatch(/["']peca_tamanho["']\s*,\s*["']num_cores["']/);
      expect(src, f).not.toMatch(/\[\s*["']>["']\s*,\s*["']>=["']/);
    }
    const ed = lerSrc("src/lib/direcionamento/regras-editor.ts");
    expect(ed).toContain('from "./tipos"');
    expect(ed).toContain("CAMPOS_TEXTO");
    expect(ed).toContain("CAMPOS_BOOLEANO");
  });
});

export type _Cond = Condicao;
