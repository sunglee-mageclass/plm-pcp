// @vitest-environment happy-dom
// Exportar dados — prévia com UMA ABA POR NÍVEL + colunas PRÓPRIAS do nível marcadas ao ligá-lo (pos-f, Task 2).
// Parte 1: funções puras de `@/lib/exportar/previa-abas` e a marca `marcaColunasProprias` do driver Produto.
// Parte 2: a tela (`ExportarDados`): abas da prévia, aviso "nenhuma coluna do nível marcada" e marcação no mesmo clique ao ligar o nível. Sem JSX (arquivo .ts).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { tenant_id: "t1" }, error: null }),
          order: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false, canView: () => true, canEdit: () => true }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/integracao/export", () => ({ baixarExport: vi.fn(() => true) }));

import { CAMPOS_EXPORT, type CampoExport } from "@/lib/integracao/campos-export";
import { NIVEIS_PRODUTO } from "@/components/exportar/drivers/produto";
import { ExportarDados } from "@/components/exportar/ExportarDados";
import {
  colunasPropriasDoNivel,
  marcacaoAoLigarNivel,
  nivelDaPrevia,
  nivelSemColunaPropria,
} from "@/lib/exportar/previa-abas";

const MOV = ["mov_etapa", "mov_entrou_em", "mov_saiu_em", "mov_dias", "mov_quem_moveu", "mov_tipo", "mov_em_aberto"];

describe("nivelDaPrevia — a aba escolhida, se ainda marcada; senão o primeiro marcado", () => {
  it("sem aba escolhida = o primeiro nível marcado", () => {
    expect(nivelDaPrevia(["1", "4"], null)).toBe("1");
  });
  it("aba escolhida e ainda marcada = ela", () => {
    expect(nivelDaPrevia(["1", "4"], "4")).toBe("4");
  });
  it("aba escolhida que SAIU da marcação = volta ao primeiro marcado", () => {
    expect(nivelDaPrevia(["1"], "4")).toBe("1");
  });
  it("nada marcado = indefinido", () => {
    expect(nivelDaPrevia([], "4")).toBeUndefined();
    expect(nivelDaPrevia([], null)).toBeUndefined();
  });
});

describe("colunasPropriasDoNivel — chaves cujo `niveis` é EXATAMENTE [nivel], não ocultas, na ordem do catálogo", () => {
  it("nível 4 = as 7 colunas mov_*", () => {
    expect(colunasPropriasDoNivel(CAMPOS_EXPORT, "4")).toEqual(MOV);
  });
  it("coluna que vale em 1 e 2 NÃO é própria de nenhum dos dois", () => {
    expect(colunasPropriasDoNivel(CAMPOS_EXPORT, "1")).not.toContain("grade_qtd_planejada");
    expect(colunasPropriasDoNivel(CAMPOS_EXPORT, "2")).not.toContain("grade_qtd_planejada");
  });
  it("coluna sem `niveis` (vale em todos) não é própria", () => {
    expect(colunasPropriasDoNivel(CAMPOS_EXPORT, "1")).not.toContain("nome");
    expect(colunasPropriasDoNivel(CAMPOS_EXPORT, "4")).not.toContain("nome");
  });
  it("campo `oculto` fica de fora, mesmo com niveis = [nivel]", () => {
    const cat: CampoExport[] = [
      { key: "a", rotulo: "A", soVariante: false, niveis: ["9"] },
      { key: "b", rotulo: "B", soVariante: false, niveis: ["9"], oculto: true },
      { key: "c", rotulo: "C", soVariante: false, niveis: ["9", "8"] },
      { key: "d", rotulo: "D", soVariante: false, niveis: ["9"] },
    ];
    expect(colunasPropriasDoNivel(cat, "9")).toEqual(["a", "d"]);
  });
  it("nível sem coluna própria = lista vazia", () => {
    expect(colunasPropriasDoNivel(CAMPOS_EXPORT, "9")).toEqual([]);
  });
});

describe("marcacaoAoLigarNivel — pref atual ∪ colunas próprias, sem duplicar e sem tirar nada", () => {
  it("acrescenta as próprias que faltam e mantém o que já estava", () => {
    const r = marcacaoAoLigarNivel(["nome", "mov_dias"], CAMPOS_EXPORT, "4");
    expect(r).toEqual(expect.arrayContaining(["nome", "mov_etapa", "mov_dias", "mov_em_aberto"]));
    expect(r.length).toBe(8);
    expect(new Set(r).size).toBe(8);
  });
  it("mantém a ordem da pref e põe as novas no fim, na ordem do catálogo", () => {
    expect(marcacaoAoLigarNivel(["mov_dias", "nome"], CAMPOS_EXPORT, "4")).toEqual([
      "mov_dias", "nome", "mov_etapa", "mov_entrou_em", "mov_saiu_em", "mov_quem_moveu", "mov_tipo", "mov_em_aberto",
    ]);
  });
  it("nunca tira nada: chave fora do catálogo (pref de outra versão) e coluna de outro nível ficam", () => {
    const r = marcacaoAoLigarNivel(["coluna_que_nao_existe", "cor_base"], CAMPOS_EXPORT, "4");
    expect(r).toContain("coluna_que_nao_existe");
    expect(r).toContain("cor_base");
  });
  it("nível sem coluna própria devolve a pref como estava (cópia)", () => {
    const pref = ["nome"];
    const r = marcacaoAoLigarNivel(pref, CAMPOS_EXPORT, "9");
    expect(r).toEqual(["nome"]);
    expect(r).not.toBe(pref);
  });
  it("não muta a pref recebida", () => {
    const pref = Object.freeze(["nome"]) as readonly string[];
    expect(() => marcacaoAoLigarNivel(pref, CAMPOS_EXPORT, "4")).not.toThrow();
    expect(pref).toEqual(["nome"]);
  });
});

describe("nivelSemColunaPropria — o nível tem colunas próprias e nenhuma está marcada", () => {
  it("nenhuma própria marcada = true", () => {
    expect(nivelSemColunaPropria(["nome"], CAMPOS_EXPORT, "4")).toBe(true);
  });
  it("ao menos uma própria marcada = false", () => {
    expect(nivelSemColunaPropria(["nome", "mov_etapa"], CAMPOS_EXPORT, "4")).toBe(false);
  });
  it("nível sem colunas próprias = false (nada a avisar)", () => {
    expect(nivelSemColunaPropria(["nome"], CAMPOS_EXPORT, "9")).toBe(false);
  });
});

describe("driver Produto — `marcaColunasProprias` só no nível 4", () => {
  it("o nível 4 marca as próprias; 1 e 2 não", () => {
    const por = Object.fromEntries(NIVEIS_PRODUTO.map((n) => [n.valor, n.marcaColunasProprias === true]));
    expect(por).toEqual({ "1": false, "2": false, "4": true });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Parte 2 — a tela
// ---------------------------------------------------------------------------------------------------------------------
const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function folgar(n = 4) {
  for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
async function montar(modo?: "exportar" | "visao-geral") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  montados.push({ unmount: () => root.unmount(), el: container });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExportarDados, modo ? { modo } : {})));
  });
  await folgar(6);
  return container;
}
const botaoPorTexto = (raiz: ParentNode, re: RegExp) =>
  Array.from(raiz.querySelectorAll("button")).find((b) => re.test(b.textContent ?? "")) as HTMLButtonElement | undefined;
async function abrirConfig(c: HTMLElement): Promise<HTMLElement> {
  await act(async () => { botaoPorTexto(c, /configurar/i)!.click(); });
  await folgar(2);
  return document.body;
}
async function clicar(el: HTMLElement | null | undefined) {
  expect(el).toBeTruthy();
  await act(async () => { el!.click(); });
  await folgar(3);
}
const caixaNivel = (valor: string) => document.body.querySelector(`#exportar-nivel-${valor}`) as HTMLButtonElement | null;
/** O Radix troca de aba no `mousedown` (botão 0), não no `click`. */
async function escolherAba(c: HTMLElement, nome: string) {
  const aba = Array.from(c.querySelectorAll('[role="tab"]')).find((t) => t.textContent === nome) as HTMLElement | undefined;
  expect(aba, `aba "${nome}"`).toBeTruthy();
  await act(async () => { aba!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 })); });
  await folgar(3);
}
const abas = (c: HTMLElement) => Array.from(c.querySelectorAll('[role="tab"]')) as HTMLElement[];
const nomesDasAbas = (c: HTMLElement) => abas(c).map((t) => t.textContent);
const abaAtiva = (c: HTMLElement) => abas(c).find((t) => t.getAttribute("aria-selected") === "true")?.textContent;
const tablist = (c: HTMLElement) => c.querySelector('[role="tablist"]');
const aviso = (c: HTMLElement) => c.querySelector('[data-testid="aviso-nivel-sem-coluna-propria"]');
const cabecalhos = (c: HTMLElement) => Array.from(c.querySelectorAll("thead th")).map((th) => th.textContent ?? "").join("|");
const linhaMostrando = (c: HTMLElement) => Array.from(c.querySelectorAll("p")).map((p) => p.textContent ?? "").find((t) => /^Mostrando /.test(t)) ?? "";

const PREFIXO = "wish360:uipref:export:anon:";
const lerPref = (chave: string): string[] | null => {
  const raw = localStorage.getItem(`${PREFIXO}integracao:${chave}`);
  return raw === null ? null : JSON.parse(raw);
};
const semear = (chave: string, valor: string[]) => localStorage.setItem(`${PREFIXO}integracao:${chave}`, JSON.stringify(valor));
/** Produto: coleção "Verão" + as colunas e níveis dados (a prévia só consulta com recorte, coluna e nível). */
const semearProduto = (colunas: string[], niveis: string[]) => {
  semear("colecao", ["Verão"]);
  semear("colunas", colunas);
  semear("niveis", niveis);
};
/** Servidor de mentira: devolve as colunas pedidas e uma linha em cada nível (a do 4 é uma passagem pela etapa). */
const respostasProduto = () => {
  rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) => {
    if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
    if (nome === "exportar_subcolecoes") return { data: [], error: null };
    if (nome === "exportar_produtos") {
      return {
        data: {
          colunas: args._campos as string[],
          total: 1,
          niveis: {
            "1": [{ nome: "Vestido A", _modelo_id: "m1", _rev: 1 }],
            "2": [{ nome: "Vestido A", cor_base: "Preto" }],
            "4": [{ nome: "Vestido A", mov_etapa: "Em Modelagem", mov_dias: 2.5 }],
          },
        },
        error: null,
      };
    }
    if (nome === "exportar_obrigatorios") return { data: [], error: null };
    return { data: null, error: null };
  });
};
const chamadasProduto = () => rpc.mock.calls.filter((a) => a[0] === "exportar_produtos").map((a) => a[1] as Record<string, unknown>);

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});
beforeEach(() => {
  rpc.mockReset();
  localStorage.clear();
  respostasProduto();
});

describe("Exportar › prévia com uma aba por nível", () => {
  it("2 níveis marcados (SKU + Movimentações): duas abas, a 1ª ativa; a prévia mostra as linhas e as colunas do nível da aba", async () => {
    semearProduto(["nome", "mov_etapa", "mov_dias"], ["1", "4"]);
    const c = await montar();
    expect(tablist(c)).toBeTruthy();
    expect(nomesDasAbas(c)).toEqual(["SKU", "Movimentações"]);
    expect(abaAtiva(c)).toBe("SKU");
    // aba SKU: a linha do nível 1; as colunas mov_* NÃO valem nele
    expect(c.textContent).toContain("Vestido A");
    expect(c.textContent).not.toContain("Em Modelagem");
    expect(cabecalhos(c)).toContain("Nome");
    expect(cabecalhos(c)).not.toContain("Etapa");
    expect(linhaMostrando(c)).toContain("linhas do nível “SKU”");
    // a frase antiga (que existia porque a prévia só mostrava um nível) sai
    expect(c.textContent).not.toContain("o arquivo traz também os outros níveis marcados");
  });

  it("trocar de aba mostra o outro nível SEM consultar o servidor de novo", async () => {
    semearProduto(["nome", "mov_etapa", "mov_dias"], ["1", "4"]);
    const c = await montar();
    const antes = chamadasProduto().length;
    await escolherAba(c, "Movimentações");
    expect(abaAtiva(c)).toBe("Movimentações");
    expect(c.textContent).toContain("Em Modelagem");
    expect(c.textContent).toContain("2.5");
    expect(cabecalhos(c)).toContain("Etapa");
    expect(cabecalhos(c)).toContain("Dias na etapa");
    expect(linhaMostrando(c)).toContain("linhas do nível “4. Movimentações”");
    expect(chamadasProduto().length).toBe(antes); // a RPC já trouxe todos os níveis marcados; a chave da consulta não mudou
    await escolherAba(c, "SKU");
    expect(abaAtiva(c)).toBe("SKU");
    expect(c.textContent).not.toContain("Em Modelagem");
  });

  it("3 níveis marcados: uma aba por nível, na ordem do driver", async () => {
    semearProduto(["nome"], ["1", "2", "4"]);
    const c = await montar();
    expect(nomesDasAbas(c)).toEqual(["SKU", "Até cor", "Movimentações"]);
  });

  it("com 1 nível marcado NÃO há abas (a tela segue como era)", async () => {
    semearProduto(["nome"], ["1"]);
    const c = await montar();
    expect(tablist(c)).toBeNull();
    expect(c.textContent).toContain("Vestido A");
    expect(linhaMostrando(c)).toContain("linhas do nível “SKU”");
  });

  it("com 1 nível marcado e coluna do nível: sem abas e sem aviso", async () => {
    semearProduto(["nome", "mov_etapa"], ["4"]);
    const c = await montar();
    expect(tablist(c)).toBeNull();
    expect(aviso(c)).toBeNull();
    expect(c.textContent).toContain("Em Modelagem");
    expect(linhaMostrando(c)).toContain("linhas do nível “4. Movimentações”");
  });

  it("Visão Geral nunca mostra abas", async () => {
    semearProduto(["nome"], ["1", "2"]); // pref antiga com 2 níveis: a Visão Geral fica com 1
    const c = await montar("visao-geral");
    expect(tablist(c)).toBeNull();
  });

  it("a aba escolhida que SAI da marcação volta à primeira aba", async () => {
    semearProduto(["nome", "mov_etapa"], ["1", "2", "4"]);
    const c = await montar();
    await escolherAba(c, "Movimentações");
    expect(abaAtiva(c)).toBe("Movimentações");
    await abrirConfig(c);
    await clicar(caixaNivel("4")); // desmarca "4. Movimentações"
    expect(nomesDasAbas(c)).toEqual(["SKU", "Até cor"]);
    expect(abaAtiva(c)).toBe("SKU");
    expect(lerPref("niveis")).toEqual(["1", "2"]);
  });
});

describe("Exportar › colunas próprias do nível", () => {
  it("só o nível 4 marcado e nenhuma coluna mov_*: aviso âmbar com o texto e o botão; o botão marca as 7 colunas e o aviso some", async () => {
    semearProduto(["nome"], ["4"]);
    const c = await montar();
    const av = aviso(c);
    expect(av).toBeTruthy();
    expect(av!.textContent).toContain("Nenhuma coluna de “4. Movimentações” está marcada.");
    expect(av!.className).toMatch(/border-warning/);
    const botao = botaoPorTexto(av as HTMLElement, /marcar as colunas deste nível/i);
    expect(botao).toBeTruthy();
    await clicar(botao);
    expect(lerPref("colunas")).toEqual(["nome", ...MOV]);
    expect(chamadasProduto().pop()?._campos).toEqual(["nome", ...MOV]);
    expect(aviso(c)).toBeNull();
    expect(c.textContent).toContain("Em Modelagem");
  });

  it("2 níveis: o aviso só aparece NA ABA do nível que tem colunas próprias (não na aba SKU)", async () => {
    semearProduto(["nome"], ["1", "4"]);
    const c = await montar();
    expect(abaAtiva(c)).toBe("SKU");
    expect(aviso(c)).toBeNull();
    await escolherAba(c, "Movimentações");
    expect(aviso(c)).toBeTruthy();
    await escolherAba(c, "SKU");
    expect(aviso(c)).toBeNull();
  });

  it("com ao menos uma coluna própria marcada não há aviso", async () => {
    semearProduto(["nome", "mov_dias"], ["1", "4"]);
    const c = await montar();
    await escolherAba(c, "Movimentações");
    expect(aviso(c)).toBeNull();
  });

  it("nível sem colunas próprias (Até cor) nunca avisa, mesmo sem coluna de cor marcada", async () => {
    semearProduto(["nome"], ["1", "2"]);
    const c = await montar();
    await escolherAba(c, "Até cor");
    expect(aviso(c)).toBeNull();
  });

  it("MARCAR o nível 4 no Configurar marca as 7 colunas no MESMO clique (uma consulta já com elas) e leva a aba para ele", async () => {
    semearProduto(["nome"], ["1"]);
    const c = await montar();
    expect(tablist(c)).toBeNull();
    const antes = chamadasProduto().length;
    await abrirConfig(c);
    await clicar(caixaNivel("4"));
    expect(lerPref("niveis")).toEqual(["1", "4"]);
    expect(lerPref("colunas")).toEqual(["nome", ...MOV]);
    // nenhuma consulta intermediária com o nível 4 e sem as colunas dele
    const novas = chamadasProduto().slice(antes);
    expect(novas.length).toBeGreaterThan(0);
    for (const ch of novas) expect((ch._niveis as string[]).includes("4") && !(ch._campos as string[]).includes("mov_etapa")).toBe(false);
    expect(nomesDasAbas(c)).toEqual(["SKU", "Movimentações"]);
    expect(abaAtiva(c)).toBe("Movimentações");
    expect(c.textContent).toContain("Em Modelagem");
    expect(aviso(c)).toBeNull();
  });

  it("marcar o nível 4 mantém a marcação que já existia (inclusive colunas de outros níveis) sem duplicar", async () => {
    semearProduto(["nome", "mov_dias", "cor_base"], ["1"]);
    const c = await montar();
    await abrirConfig(c);
    await clicar(caixaNivel("4"));
    const colunas = lerPref("colunas")!;
    expect(new Set(colunas).size).toBe(colunas.length);
    expect(colunas).toEqual(expect.arrayContaining(["nome", "cor_base", ...MOV]));
    expect(colunas.length).toBe(2 + MOV.length); // nome, cor_base + as 7 (mov_dias já estava)
  });

  it("DESMARCAR o nível 4 não desmarca nenhuma coluna", async () => {
    semearProduto(["nome", ...MOV], ["1", "4"]);
    const c = await montar();
    await abrirConfig(c);
    await clicar(caixaNivel("4"));
    expect(lerPref("niveis")).toEqual(["1"]);
    expect(lerPref("colunas")).toEqual(["nome", ...MOV]);
    expect(tablist(c)).toBeNull();
  });

  it("marcar um nível SEM `marcaColunasProprias` (Até cor) não mexe nas colunas", async () => {
    semearProduto(["nome"], ["1"]);
    const c = await montar();
    await abrirConfig(c);
    await clicar(caixaNivel("2"));
    expect(lerPref("niveis")).toEqual(["1", "2"]);
    expect(lerPref("colunas")).toEqual(["nome"]);
    expect(abaAtiva(c)).toBe("SKU"); // só o nível com colunas próprias leva a aba
  });
});
