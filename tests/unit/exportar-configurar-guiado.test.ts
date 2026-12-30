// @vitest-environment happy-dom
// Exportar dados — "Configurar guiado" (Task 3): ordem do diálogo (Tipo, Recorte, NÍVEIS, COLUNAS), coluna que não vale para o nível fica OCULTA
// (nunca apagada da preferência), "Marcar tudo/grupo/Desmarcar" só nas visíveis, etiquetas "só SKU/só Cor/SKU · Cor", contador, dica do outro nível,
// Agrupados escondido enquanto `RECURSOS.conjunto=false`. Sem JSX (arquivo .ts: o vitest só coleta `tests/**/*.test.ts`).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
const opcoes = vi.hoisted(() => ({} as Record<string, { id: string; nome: string }[]>));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: (tabela: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { tenant_id: "t1" }, error: null }),
          order: async () => ({ data: opcoes[tabela] ?? [], error: null }),
        }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false, canView: () => true, canEdit: () => true }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
const baixarExport = vi.fn();
vi.mock("@/lib/integracao/export", () => ({ baixarExport: (...a: unknown[]) => baixarExport(...a) }));

import { ExportarDados } from "@/components/exportar/ExportarDados";
import { etiquetaDaColuna } from "@/components/exportar/etiqueta-coluna";
import { RECURSOS } from "@/lib/exportar/recursos";
import { CAMPOS_EXPORT, CAMPO_EXPORT_BY_KEY } from "@/lib/integracao/campos-export";
import { CAMPOS_TECIDO, catalogoDoTipo } from "@/lib/exportar/campos-por-tipo";

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function montar(modo?: "exportar" | "visao-geral") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  montados.push({ unmount: () => root.unmount(), el: container });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExportarDados, modo ? { modo } : {})));
  });
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return container;
}
async function folgar(n = 4) {
  for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const botaoPorTexto = (raiz: ParentNode, re: RegExp) =>
  Array.from(raiz.querySelectorAll("button")).find((b) => re.test(b.textContent ?? "")) as HTMLButtonElement | undefined;
async function abrirConfig(c: HTMLElement): Promise<HTMLElement> {
  await act(async () => { botaoPorTexto(c, /configurar/i)!.click(); });
  await folgar(2);
  return document.body;
}
const caixaColuna = (d: ParentNode, key: string) => d.querySelector(`button[role="checkbox"]#exportar-col-${key}`) as HTMLButtonElement | null;
const caixaNivel = (d: ParentNode, valor: string) => d.querySelector(`#exportar-nivel-${valor}`) as HTMLButtonElement | null;
async function clicar(el: HTMLElement | null | undefined) {
  expect(el).toBeTruthy();
  await act(async () => { el!.click(); });
  await folgar(3);
}

const PREFIXO = "wish360:uipref:export:anon:";
const lerPref = (tela: string, chave: string): string[] | null => {
  const raw = localStorage.getItem(`${PREFIXO}${tela}:${chave}`);
  return raw === null ? null : JSON.parse(raw);
};
const semear = (tela: string, chave: string, valor: string[]) => localStorage.setItem(`${PREFIXO}${tela}:${chave}`, JSON.stringify(valor));
/** Produto: coleção "Verão" + as colunas e níveis dados (a prévia só consulta com recorte, coluna e nível). */
const semearProduto = (colunas: string[], niveis: string[]) => {
  semear("integracao", "colecao", ["Verão"]);
  semear("integracao", "colunas", colunas);
  semear("integracao", "niveis", niveis);
};
const respostasProduto = (colunas: string[] = ["nome"]) => {
  rpc.mockImplementation(async (nome: string) => {
    if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
    if (nome === "exportar_subcolecoes") return { data: [], error: null };
    if (nome === "exportar_produtos") return { data: { colunas, total: 1, niveis: { "1": [{ nome: "Vestido A" }] } }, error: null };
    if (nome === "exportar_obrigatorios") return { data: [], error: null }; // "Destacar em vermelho" vem LIGADO: o Baixar busca a lista (aqui, loja sem obrigatório com coluna)
    return { data: null, error: null };
  });
};
const chamadasProduto = () => rpc.mock.calls.filter((a) => a[0] === "exportar_produtos");
const ultimaChamadaProduto = () => chamadasProduto().pop()?.[1] as Record<string, unknown> | undefined;

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});
beforeEach(() => {
  rpc.mockReset();
  baixarExport.mockReset();
  baixarExport.mockReturnValue(true); // o `baixarExport` real devolve se gerou arquivo (a tela só diz "Arquivo gerado" nesse caso)
  for (const k of Object.keys(opcoes)) delete opcoes[k];
  localStorage.clear();
  rpc.mockResolvedValue({ data: { colecoes: [], subcolecoes: [] }, error: null });
});

// A pref sai SEMPRE na ordem do catálogo (mesclarMarcacao): monta o esperado assim.
const ordem = (k: string) => CAMPOS_EXPORT.findIndex((c) => c.key === k);
const noCatalogo = (ks: string[]) => [...ks].sort((a, b) => ordem(a) - ordem(b));

// Colunas do produto que SÓ valem em um nível (catálogo: `niveis`).
const SO_COR = ["cor_base", "cor_apelido", "tonalidade", "shooting_status", "shooting_data"];
const SO_SKU = ["servico_nome", "servico_fornecedor", "servico_valor", "servico_status"];

describe("ordem do diálogo", () => {
  it("Tipo → 1. Recorte → 2. Níveis → 3. Colunas (níveis ANTES das colunas)", async () => {
    const d = await abrirConfig(await montar());
    const tipo = d.querySelector("#exportar-tipo")!;
    const recorte = d.querySelector("#exportar-colecao")!;
    const nivel = caixaNivel(d, "1")!;
    const coluna = caixaColuna(d, "nome")!;
    for (const el of [tipo, recorte, nivel, coluna]) expect(el).toBeTruthy();
    const antes = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(antes(tipo, recorte)).toBe(true);
    expect(antes(recorte, nivel)).toBe(true);
    expect(antes(nivel, coluna)).toBe(true);
    const titulos = Array.from(d.querySelectorAll("h2")).map((h) => h.textContent);
    // produto no modo exportar fecha com "4. Arquivo" (o checkbox "Destacar em vermelho"), DEPOIS das colunas
    expect(titulos.filter((t) => /^\d\./.test(t ?? ""))).toEqual(["1. Recorte", "2. Níveis", "3. Colunas", "4. Arquivo"]);
    expect(antes(coluna, d.querySelector("#exportar-destacar")!)).toBe(true);
  });

  it("Visão Geral: mesma ordem (Recorte, Nível, Colunas)", async () => {
    const d = await abrirConfig(await montar("visao-geral"));
    const titulos = Array.from(d.querySelectorAll("h2")).map((h) => h.textContent);
    expect(titulos.filter((t) => /^\d\./.test(t ?? ""))).toEqual(["1. Recorte", "2. Nível", "3. Colunas"]);
  });
});

describe("coluna que não vale para o nível fica OCULTA (a preferência guarda a chave)", () => {
  it("nível Até cor: serviço por linha some, cor/shooting aparecem; o servidor só recebe o que está visível; a pref continua com a oculta", async () => {
    semearProduto(["nome", "servico_nome", "cor_base"], ["2"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    expect(caixaColuna(d, "servico_nome")).toBeNull();
    for (const k of SO_SKU) expect(caixaColuna(d, k), k).toBeNull();
    for (const k of SO_COR) expect(caixaColuna(d, k), k).toBeTruthy();
    expect(caixaColuna(d, "cor_base")!.getAttribute("aria-checked")).toBe("true");
    expect(ultimaChamadaProduto()?._campos).toEqual(["nome", "cor_base"]); // "servico_nome" (oculta) NÃO vai
    expect(lerPref("integracao", "colunas")).toEqual(["nome", "servico_nome", "cor_base"]); // mas continua guardada
  });

  it("nível SKU: cor/shooting somem e serviço por linha aparece; 'Tamanho' e 'Preço do conjunto' nunca aparecem", async () => {
    semearProduto(["nome", "cor_base", "servico_nome"], ["1"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    for (const k of SO_COR) expect(caixaColuna(d, k), k).toBeNull();
    for (const k of SO_SKU) expect(caixaColuna(d, k), k).toBeTruthy();
    for (const k of ["tamanho", "preco_conjunto"]) expect(caixaColuna(d, k), k).toBeNull();
    expect(ultimaChamadaProduto()?._campos).toEqual(["nome", "servico_nome"]);
  });

  it("2 níveis marcados: a lista mostra a UNIÃO (as de SKU e as de Cor)", async () => {
    semearProduto(["nome"], ["1", "2"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    for (const k of [...SO_COR, ...SO_SKU]) expect(caixaColuna(d, k), k).toBeTruthy();
    expect(caixaColuna(d, "tamanho")).toBeNull();
    expect(caixaColuna(d, "preco_conjunto")).toBeNull();
  });

  it("desmarcar uma coluna visível não apaga a marcação oculta (e marcar outra também não)", async () => {
    semearProduto(["nome", "servico_nome", "preco_conjunto"], ["2"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    await clicar(caixaColuna(d, "nome")); // desmarca "nome"
    expect(lerPref("integracao", "colunas")).toEqual(noCatalogo(["servico_nome", "preco_conjunto"]));
    await clicar(caixaColuna(d, "lancamento")); // marca "Lançamento"
    expect(lerPref("integracao", "colunas")).toEqual(noCatalogo(["lancamento", "servico_nome", "preco_conjunto"]));
  });

  it("grupo sem nenhuma coluna visível não aparece (Cor/Shooting no nível SKU; Serviços por linha no nível Cor)", async () => {
    const titulosDosGrupos = (d: ParentNode) => Array.from(d.querySelectorAll("h3")).map((h) => h.textContent);
    semearProduto(["nome"], ["1"]);
    respostasProduto();
    const d1 = await abrirConfig(await montar());
    expect(titulosDosGrupos(d1)).not.toContain("Cor");
    expect(titulosDosGrupos(d1)).not.toContain("Shooting");
    expect(titulosDosGrupos(d1)).toContain("Serviços (1 linha por serviço)");
    await clicar(caixaNivel(d1, "2")); // + Até cor
    await clicar(caixaNivel(d1, "1")); // - SKU
    expect(titulosDosGrupos(d1)).toContain("Cor");
    expect(titulosDosGrupos(d1)).toContain("Shooting");
    expect(titulosDosGrupos(d1)).not.toContain("Serviços (1 linha por serviço)");
  });

  it("o bloco 'Campos de variante' saiu: Cor base/Cor apelido moram no grupo 'Cor'", async () => {
    semearProduto(["nome"], ["2"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    expect(d.textContent).not.toContain("Campos de variante");
    const grupoCor = Array.from(d.querySelectorAll("h3")).find((h) => h.textContent === "Cor")!.closest("div.grid")!;
    expect(grupoCor.querySelector("#exportar-col-cor_base")).toBeTruthy();
    expect(grupoCor.querySelector("#exportar-col-cor_apelido")).toBeTruthy();
  });
});

describe("trocar de nível (SKU ↔ Até cor) várias vezes não perde marcação", () => {
  it("a pref fica idêntica; cada nível reapresenta o que marquei; o servidor só leva o visível", async () => {
    semearProduto(["nome", "cor_base", "servico_nome", "shooting_status"], ["1"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    const prefInicial = lerPref("integracao", "colunas");
    for (let volta = 0; volta < 3; volta++) {
      await clicar(caixaNivel(d, "2")); // SKU + Cor
      expect(caixaColuna(d, "cor_base")!.getAttribute("aria-checked")).toBe("true");
      expect(caixaColuna(d, "servico_nome")!.getAttribute("aria-checked")).toBe("true");
      await clicar(caixaNivel(d, "1")); // só Cor
      expect(caixaColuna(d, "servico_nome")).toBeNull();
      expect(caixaColuna(d, "shooting_status")!.getAttribute("aria-checked")).toBe("true");
      expect(ultimaChamadaProduto()?._campos).toEqual(["nome", "cor_base", "shooting_status"]);
      // marcar e desmarcar uma coluna visível (a escrita da pref, com ocultas guardadas) devolve a pref ao que era
      await clicar(caixaColuna(d, "lancamento"));
      expect(lerPref("integracao", "colunas")).toContain("servico_nome");
      await clicar(caixaColuna(d, "lancamento"));
      expect(lerPref("integracao", "colunas")).toEqual(prefInicial);
      await clicar(caixaNivel(d, "1")); // SKU + Cor de novo
      await clicar(caixaNivel(d, "2")); // só SKU
      expect(caixaColuna(d, "cor_base")).toBeNull();
      expect(caixaColuna(d, "servico_nome")!.getAttribute("aria-checked")).toBe("true");
      expect(ultimaChamadaProduto()?._campos).toEqual(["nome", "servico_nome"]);
    }
    expect(lerPref("integracao", "colunas")).toEqual(prefInicial);
    expect(lerPref("integracao", "niveis")).toEqual(["1"]);
  });
});

describe("Marcar tudo / Marcar grupo / Desmarcar operam só nas visíveis", () => {
  const nivel1 = async () => {
    semearProduto(["nome"], ["1"]);
    respostasProduto();
    return abrirConfig(await montar());
  };
  const visiveisNaTela = (d: ParentNode) =>
    Array.from(d.querySelectorAll('button[role="checkbox"][id^="exportar-col-"]')).map((b) => b.id.replace("exportar-col-", ""));

  it("'Marcar tudo' nunca inclui 'Preço do conjunto' nem coluna fora do nível, e marca todas as visíveis", async () => {
    const d = await nivel1();
    await clicar(botaoPorTexto(d, /^marcar tudo$/i));
    const pref = lerPref("integracao", "colunas")!;
    expect(pref.slice().sort()).toEqual(visiveisNaTela(d).sort());
    for (const k of [...SO_COR, "tamanho", "preco_conjunto"]) expect(pref, k).not.toContain(k);
    expect([...(ultimaChamadaProduto()?._campos as string[])].sort()).toEqual(visiveisNaTela(d).sort()); // o que vai ao servidor = o visível
    expect(ultimaChamadaProduto()?._campos).not.toContain("preco_conjunto");
  });

  it("'Marcar tudo' no nível Até cor marca as de cor e não as de serviço por linha", async () => {
    semearProduto(["nome"], ["2"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    await clicar(botaoPorTexto(d, /^marcar tudo$/i));
    const pref = lerPref("integracao", "colunas")!;
    for (const k of SO_COR) expect(pref, k).toContain(k);
    for (const k of SO_SKU) expect(pref, k).not.toContain(k);
  });

  it("'Desmarcar tudo' tira só as visíveis: as ocultas que estavam marcadas continuam guardadas", async () => {
    semearProduto(["nome", "cor_base", "preco_conjunto"], ["1"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    await clicar(botaoPorTexto(d, /^marcar tudo$/i));
    await clicar(botaoPorTexto(d, /^desmarcar tudo$/i));
    expect(lerPref("integracao", "colunas")).toEqual(noCatalogo(["cor_base", "preco_conjunto"]));
  });

  it("'Marcar grupo' marca só o grupo e só as visíveis dele", async () => {
    const d = await nivel1();
    const cabecalho = Array.from(d.querySelectorAll("h3")).find((h) => h.textContent === "Taxonomia")!;
    await clicar(botaoPorTexto(cabecalho.parentElement!, /marcar grupo/i));
    expect(lerPref("integracao", "colunas")).toEqual(
      noCatalogo(["nome", "grupo", "categoria", "subcategoria1", "subcategoria2", "categoria_tecido", "tecido", "colecao", "subcolecao", "linha"]),
    );
    // o botão do grupo agora oferece desmarcar
    expect(botaoPorTexto(cabecalho.parentElement!, /desmarcar grupo/i)).toBeTruthy();
  });
});

describe("pref antiga com 'Preço do conjunto' marcado", () => {
  it("prévia e Baixar NÃO mandam a chave ao servidor (sem 'exportar_campo_invalido'), e a pref segue guardando a chave", async () => {
    semearProduto(["nome", "preco_conjunto"], ["1"]);
    respostasProduto();
    const c = await montar();
    expect(ultimaChamadaProduto()?._campos).toEqual(["nome"]);
    rpc.mockClear();
    await act(async () => { botaoPorTexto(c, /baixar/i)!.click(); });
    await folgar();
    expect(ultimaChamadaProduto()?._campos).toEqual(["nome"]);
    expect(ultimaChamadaProduto()?._limite).toBeNull(); // é o Baixar (sem limite)
    expect(baixarExport).toHaveBeenCalledTimes(1);
    expect(lerPref("integracao", "colunas")).toEqual(["nome", "preco_conjunto"]);
    // e mexer em outra coluna não a apaga
    const d = await abrirConfig(c);
    await clicar(caixaColuna(d, "lancamento"));
    expect(lerPref("integracao", "colunas")).toContain("preco_conjunto");
  });

  it("só 'Preço do conjunto' marcado = nenhuma coluna válida: pede para marcar uma coluna e não consulta", async () => {
    semearProduto(["preco_conjunto"], ["1"]);
    respostasProduto();
    const c = await montar();
    expect(chamadasProduto()).toHaveLength(0);
    expect(c.textContent).toContain("Marque ao menos uma coluna");
    expect(botaoPorTexto(c, /baixar/i)!.disabled).toBe(true);
  });
});

describe("Separados / Agrupados com o recurso do conjunto desligado", () => {
  it("RECURSOS.conjunto = false (frente arquivada)", () => {
    expect(RECURSOS.conjunto).toBe(false);
  });

  it("o toggle NÃO renderiza; pref ['1'] antiga não manda _agrupar e continua guardada; nenhum aviso de agrupado", async () => {
    semearProduto(["nome"], ["1"]);
    semear("integracao", "agrupar", ["1"]);
    respostasProduto();
    const c = await montar();
    expect(c.querySelector('[role="group"][aria-label="Conjuntos"]')).toBeNull();
    expect(botaoPorTexto(c, /agrupados/i)).toBeUndefined();
    expect(ultimaChamadaProduto()).not.toHaveProperty("_agrupar");
    expect(c.querySelector('[data-testid="aviso-agrupado"]')).toBeNull();
    expect(lerPref("integracao", "agrupar")).toEqual(["1"]);
    rpc.mockClear();
    await act(async () => { botaoPorTexto(c, /baixar/i)!.click(); });
    await folgar();
    expect(ultimaChamadaProduto()).not.toHaveProperty("_agrupar");
  });
});

describe("etiquetas ao lado do rótulo", () => {
  it("função pura: produto = só SKU / só Cor / SKU · Cor pelo `niveis`; o resto = só variante nos soVariante, nada nos demais", () => {
    const de = (k: string) => CAMPO_EXPORT_BY_KEY.get(k)!;
    expect(etiquetaDaColuna(de("servico_nome"), "produto")).toMatchObject({ texto: "só SKU", tom: "success" });
    expect(etiquetaDaColuna(de("cor_base"), "produto")).toMatchObject({ texto: "só Cor", tom: "info" });
    expect(etiquetaDaColuna(de("shooting_data"), "produto")).toMatchObject({ texto: "só Cor" });
    expect(etiquetaDaColuna(de("nome"), "produto")).toMatchObject({ texto: "SKU · Cor", tom: "neutral" });
    expect(etiquetaDaColuna(de("lancamento"), "produto")).toMatchObject({ texto: "SKU · Cor" });
    for (const tipo of ["tecido", "aviamento", "insumo"] as const) {
      expect(etiquetaDaColuna({ key: "x", rotulo: "X", soVariante: true, niveis: ["2"] }, tipo)).toMatchObject({ texto: "só variante" });
      expect(etiquetaDaColuna({ key: "y", rotulo: "Y", soVariante: false }, tipo)).toBeNull();
    }
  });

  it("produto: cada coluna visível traz a etiqueta certa, com legenda; o texto das etiquetas não vaza para os outros tipos", async () => {
    semearProduto(["nome"], ["1", "2"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    const chip = (k: string) => d.querySelector(`[data-testid="etiqueta-${k}"]`)?.textContent;
    expect(chip("servico_nome")).toBe("só SKU");
    expect(chip("cor_base")).toBe("só Cor");
    expect(chip("shooting_status")).toBe("só Cor");
    expect(chip("nome")).toBe("SKU · Cor");
    expect(chip("lancamento")).toBe("SKU · Cor");
    expect(d.textContent).toContain("onde a coluna tem valor");
  });

  it("a etiqueta é lida junto do checkbox (aria-describedby) e fica no MESMO bloco do rótulo: se não couber, quebra o chip, nunca separa o rótulo do checkbox", async () => {
    semearProduto(["nome"], ["1", "2"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    for (const [key, texto] of [["cor_base", "só Cor"], ["servico_nome", "só SKU"], ["nome", "SKU · Cor"]] as const) {
      const caixa = caixaColuna(d, key)!;
      const chip = d.querySelector(`[data-testid="etiqueta-${key}"]`) as HTMLElement;
      const rotulo = d.querySelector(`label[for="exportar-col-${key}"]`) as HTMLElement;
      expect(caixa.getAttribute("aria-describedby"), key).toBe(chip.id);
      expect(d.ownerDocument.getElementById(chip.id)?.textContent, key).toBe(texto);
      expect(chip.parentElement, key).toBe(rotulo.parentElement); // rótulo + chip no mesmo wrapper…
      expect(rotulo.parentElement, key).not.toBe(caixa.parentElement); // …que não é o do checkbox (o checkbox fica ao lado do bloco)
      expect(rotulo.parentElement!.className, key).toContain("min-w-0");
    }
  });

  it("coluna sem etiqueta (tecido de cabeçalho) não leva aria-describedby", async () => {
    semear("tipo", "tipo", ["tecido"]);
    semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "colunas", ["nome"]);
    semear("tecido", "niveis", ["1"]);
    rpc.mockImplementation(async (nome: string) => (nome === "exportar_tecidos" ? { data: { colunas: ["nome"], total: 1, niveis: { "1": [{ nome: "x" }] } }, error: null } : { data: null, error: null }));
    const d = await abrirConfig(await montar());
    expect(caixaColuna(d, "nome")!.hasAttribute("aria-describedby")).toBe(false);
  });

  it("tecido: 'só variante' nas colunas de variante, nenhuma etiqueta de SKU/Cor; legenda do driver aparece só com variante visível", async () => {
    semear("tipo", "tipo", ["tecido"]);
    semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "colunas", ["nome"]);
    semear("tecido", "niveis", ["1", "2"]);
    rpc.mockImplementation(async (nome: string) => (nome === "exportar_tecidos" ? { data: { colunas: ["nome"], total: 1, niveis: { "1": [{ nome: "x" }] } }, error: null } : { data: null, error: null }));
    const d = await abrirConfig(await montar());
    for (const k of CAMPOS_TECIDO.filter((c) => c.soVariante).map((c) => c.key)) {
      expect(d.querySelector(`[data-testid="etiqueta-${k}"]`)?.textContent, k).toBe("só variante");
    }
    expect(d.querySelector('[data-testid="etiqueta-nome"]')).toBeNull();
    expect(d.textContent).not.toContain("SKU");
    expect(d.textContent).toContain("vazios no cabeçalho"); // a legenda do driver (variante visível)
    // só o nível 1: as colunas de variante somem, e a legenda também
    await clicar(caixaNivel(d, "2"));
    expect(d.querySelector('[data-testid="etiqueta-cor_base"]')).toBeNull();
    expect(d.textContent).not.toContain("vazios no cabeçalho");
  });
});

describe("contador 'X de Y colunas marcadas' (só as visíveis)", () => {
  const contador = (d: ParentNode) => d.querySelector('[data-testid="contador-colunas"]')?.textContent;

  it("nada marcado: 0 de 74 (união dos 4 níveis do driver, com as 7 do SLA por etapa, sem Tamanho e sem Preço do conjunto)", async () => {
    const d = await abrirConfig(await montar());
    expect(contador(d)).toBe("0 de 74 colunas marcadas");
  });

  it("conta só as marcadas visíveis; a oculta marcada não entra nem em X nem em Y", async () => {
    semearProduto(["nome", "ref_sku", "cor_base", "preco_conjunto"], ["1"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    expect(contador(d)).toBe("2 de 55 colunas marcadas");
    await clicar(caixaNivel(d, "2")); // + Até cor: "cor_base" volta a ser visível e conta
    expect(contador(d)).toBe("3 de 60 colunas marcadas");
    await clicar(botaoPorTexto(d, /^marcar tudo$/i));
    expect(contador(d)).toBe("60 de 60 colunas marcadas");
  });
});

describe("dica sob os níveis: 'Com o outro nível também aparecem: …'", () => {
  const dica = (d: ParentNode) => d.querySelector('[data-testid="dica-outro-nivel"]')?.textContent ?? null;

  // As 7 colunas do nível 5 (SLA por etapa): aparecem na dica de qualquer combinação que não marque o nível 5.
  const SLA_TXT =
    "Dias em cada etapa, SLA ideal de cada etapa, Desvio de cada etapa, Total (dias) — todas as etapas, Total nas etapas com prazo (dias), SLA total (dias), Desvio total (dias)";

  it("só SKU lista cor/shooting/mov_*/SLA; só Até cor lista serviço/resumo/mov_*/SLA; com os 4 níveis não há dica", async () => {
    semearProduto(["nome"], ["1"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    expect(dica(d)).toBe(
      `Com o outro nível também aparecem: Cor base, Cor apelido, Tonalidade, Shooting, Data de shooting, Etapa, Entrou em, Saiu em, Dias na etapa, Quem moveu, Tipo, Etapa atual, ${SLA_TXT}.`,
    );
    await clicar(caixaNivel(d, "2"));
    expect(dica(d)).toBe(`Com o outro nível também aparecem: Etapa, Entrou em, Saiu em, Dias na etapa, Quem moveu, Tipo, Etapa atual, ${SLA_TXT}.`);
    await clicar(caixaNivel(d, "4"));
    expect(dica(d)).toBe(`Com o outro nível também aparecem: ${SLA_TXT}.`);
    await clicar(caixaNivel(d, "5"));
    expect(dica(d)).toBeNull();
    await clicar(caixaNivel(d, "4"));
    await clicar(caixaNivel(d, "5"));
    await clicar(caixaNivel(d, "1"));
    expect(dica(d)).toBe(
      `Com o outro nível também aparecem: Serviço, Serviço — fornecedor, Serviço — valor (R$), Serviço — status, Tempo total nas etapas (dias), Nº de movimentações, Etapa, Entrou em, Saiu em, Dias na etapa, Quem moveu, Tipo, Etapa atual, ${SLA_TXT}.`,
    );
  });

  it("nunca cita 'Tamanho' nem 'Preço do conjunto'", async () => {
    semearProduto(["nome"], ["1"]);
    respostasProduto();
    const d = await abrirConfig(await montar());
    expect(dica(d)).not.toContain("Tamanho");
    expect(dica(d)).not.toContain("Preço do conjunto");
  });

  it("tecido no nível 1 lista as colunas de variante do tecido", async () => {
    semear("tipo", "tipo", ["tecido"]);
    semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "colunas", ["nome"]);
    semear("tecido", "niveis", ["1"]);
    rpc.mockImplementation(async (nome: string) => (nome === "exportar_tecidos" ? { data: { colunas: ["nome"], total: 1, niveis: { "1": [{ nome: "x" }] } }, error: null } : { data: null, error: null }));
    const d = await abrirConfig(await montar());
    expect(dica(d)).toBe("Com o outro nível também aparecem: Cor base, Cor apelido, Tonalidade, Código da variante.");
  });
});

describe("avisos do corpo seguem coerentes com as colunas ocultas", () => {
  const aviso = (c: ParentNode, re: RegExp) => Array.from(c.querySelectorAll('[role="status"]')).some((e) => re.test(e.textContent ?? ""));

  it("F2 (serviço sem o nível SKU) não dispara mais: a coluna de serviço está OCULTA no nível Até cor — nem aviso, nem botão 'Mostrar SKU', nem a coluna no servidor", async () => {
    semearProduto(["nome", "servico_nome"], ["2"]);
    respostasProduto();
    const c = await montar();
    expect(aviso(c, /só aparecem no nível/i)).toBe(false);
    expect(botaoPorTexto(c, /mostrar sku/i)).toBeUndefined();
    expect(c.textContent).not.toContain("As colunas de Serviço só aparecem");
    expect(ultimaChamadaProduto()?._campos).toEqual(["nome"]);
    expect(lerPref("integracao", "colunas")).toEqual(["nome", "servico_nome"]);
  });

  it("F3 (resumo + serviço por linha): dispara com o nível SKU e some no nível Até cor (a por-linha fica oculta)", async () => {
    semearProduto(["nome", "servicos_total", "servico_nome"], ["1"]);
    respostasProduto();
    const c = await montar();
    expect(aviso(c, /colunas-resumo de serviço/)).toBe(true);
    const d = await abrirConfig(c);
    await clicar(caixaNivel(d, "2"));
    await clicar(caixaNivel(d, "1")); // só Até cor
    expect(aviso(c, /colunas-resumo de serviço/)).toBe(false);
    expect(lerPref("integracao", "colunas")).toContain("servico_nome");
  });
});

describe("aviso: nível marcado cuja aba ficaria sem coluna (o arquivo terá só a outra aba)", () => {
  const aviso = (c: ParentNode) => c.querySelector('[data-testid="aviso-nivel-sem-coluna"]')?.textContent ?? null;

  it("só 'Cor base' com SKU + Até cor: avisa que o arquivo terá só a aba 'Até cor'", async () => {
    semearProduto(["cor_base"], ["1", "2"]);
    respostasProduto();
    const c = await montar();
    expect(aviso(c)).toBe("As colunas marcadas só têm valor em “Até cor”; o arquivo terá só essa aba.");
  });

  it("só serviço por linha com SKU + Até cor: avisa que o arquivo terá só a aba 'SKU'", async () => {
    semearProduto(["servico_nome"], ["1", "2"]);
    respostasProduto();
    const c = await montar();
    expect(aviso(c)).toBe("As colunas marcadas só têm valor em “SKU”; o arquivo terá só essa aba.");
  });

  it("não aparece com coluna que vale nos dois níveis, com 1 nível só, nem com cor + serviço juntos", async () => {
    for (const [colunas, niveis] of [[["nome", "cor_base"], ["1", "2"]], [["cor_base"], ["2"]], [["cor_base"], ["1"]], [["cor_base", "servico_nome"], ["1", "2"]]] as const) {
      localStorage.clear();
      semearProduto([...colunas], [...niveis]);
      respostasProduto();
      const c = await montar();
      expect(aviso(c), `${colunas} / ${niveis}`).toBeNull();
    }
  });

  it("aparece e some ao mexer nos níveis/colunas", async () => {
    semearProduto(["cor_base"], ["2"]);
    respostasProduto();
    const c = await montar();
    expect(aviso(c)).toBeNull();
    const d = await abrirConfig(c);
    await clicar(caixaNivel(d, "1")); // + SKU: o SKU não tem nenhuma coluna válida
    expect(aviso(c)).toBe("As colunas marcadas só têm valor em “Até cor”; o arquivo terá só essa aba.");
    await clicar(caixaColuna(d, "nome")); // + Nome (vale nos dois)
    expect(aviso(c)).toBeNull();
  });

  it("a frase dos níveis na janela diz a exceção do CSV", async () => {
    const d = await abrirConfig(await montar());
    expect(d.textContent).toContain("dois ou mais níveis geram um Excel com uma aba por nível");
    expect(d.textContent).toContain("só valham em um deles");
  });
});

describe("Visão Geral usa a mesma visibilidade", () => {
  it("nível escolhido (radio): Cor mostra cor/shooting e esconde serviço por linha; SKU faz o inverso; a pref guarda tudo; há dica do outro nível", async () => {
    semearProduto(["nome", "servico_nome", "cor_base"], ["2"]);
    respostasProduto();
    const c = await montar("visao-geral");
    const d = await abrirConfig(c);
    expect(caixaColuna(d, "servico_nome")).toBeNull();
    expect(caixaColuna(d, "cor_base")).toBeTruthy();
    expect(d.querySelector('[data-testid="dica-outro-nivel"]')?.textContent).toContain("Serviço");
    expect(ultimaChamadaProduto()?._campos).toEqual(["nome", "cor_base"]);
    await clicar(caixaNivel(d, "1")); // radio: SKU
    expect(caixaColuna(d, "servico_nome")).toBeTruthy();
    expect(caixaColuna(d, "cor_base")).toBeNull();
    expect(lerPref("integracao", "niveis")).toEqual(["1"]);
    expect(lerPref("integracao", "colunas")).toEqual(["nome", "servico_nome", "cor_base"]);
    expect(ultimaChamadaProduto()?._campos).toEqual(["nome", "servico_nome"]);
  });

  it("não há toggle Separados/Agrupados na Visão Geral com o recurso desligado", async () => {
    semearProduto(["nome"], ["1"]);
    respostasProduto();
    const c = await montar("visao-geral");
    expect(c.querySelector('[role="group"][aria-label="Conjuntos"]')).toBeNull();
  });
});

describe("outros tipos: nenhuma coluna some do nível 1 sem querer (só as de variante)", () => {
  it.each([
    ["tecido", "exportar_tecidos", { categoria: ["__todos__"] }],
    ["aviamento", "exportar_aviamentos", { categoria: ["__todos__"] }],
    ["insumo", "exportar_insumos", { tipo_insumo: ["__todos__"] }],
  ] as const)("%s: no nível 1 as colunas de cabeçalho aparecem todas, as de variante só com o nível 2", async (tipo, rpcNome, filtro) => {
    semear("tipo", "tipo", [tipo]);
    for (const [k, v] of Object.entries(filtro)) semear(tipo, k, [...v]);
    semear(tipo, "colunas", ["nome"]);
    semear(tipo, "niveis", ["1"]);
    rpc.mockImplementation(async (nome: string) => (nome === rpcNome ? { data: { colunas: ["nome"], total: 1, niveis: { "1": [{ nome: "x" }] } }, error: null } : { data: null, error: null }));
    const d = await abrirConfig(await montar());
    const visiveis = () => Array.from(d.querySelectorAll('button[role="checkbox"][id^="exportar-col-"]')).map((b) => b.id.replace("exportar-col-", ""));
    const cat = catalogoDoTipo(tipo).filter((c) => !c.oculto); // `oculto` (oc_pedido_m do tecido) nunca aparece na tela
    expect(visiveis()).toEqual(cat.filter((c) => !c.soVariante).map((c) => c.key));
    await clicar(caixaNivel(d, "2"));
    expect(visiveis()).toEqual(cat.map((c) => c.key));
  });
});
