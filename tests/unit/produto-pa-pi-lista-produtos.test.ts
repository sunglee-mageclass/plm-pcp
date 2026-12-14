// @vitest-environment happy-dom
// T11 — Lupa na LISTA de coleções do Produto Acabado e do Produto Importado: com 2+ caracteres no campo de busca aparece o bloco
// "Produtos" abaixo da grade, com os produtos da LOJA (até em OUTRA coleção). Render real do bloco com o hook REAL (`useBuscaProdutos`)
// sobre um servidor de mentira. Clicar abre a coleção com `?colecao=&focoProduto=<id>` (a sub o Sheet resolve pelo NOME do produto).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const S = vi.hoisted(() => ({
  linhas: {} as Record<string, any[]>,
  falhar: false,
  travar: false,
  consultas: [] as string[],
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => {
      const q: any = {
        select: () => q, or: () => q, order: () => q,
        range: (de: number, ate: number) => {
          S.consultas.push(tabela);
          if (S.travar) return new Promise(() => {});
          if (S.falhar) return Promise.resolve({ data: null, error: { message: "queda" } });
          return Promise.resolve({ data: (S.linhas[tabela] ?? []).slice(de, ate + 1), error: null });
        },
      };
      return q;
    },
  },
}));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProdutosEncontradosPaPi } from "@/components/shared/ProdutosEncontradosPaPi";
import { TextoNenhumaColecao } from "@/components/shared/TextoNenhumaColecao";

const COLECOES = [{ id: "c1", nome: "Verão 27" }, { id: "c2", nome: "Inverno 27" }];
const linha = (id: string, nome: string, ref: string | null, colecao_id: string | null, subcolecao: string | null, status: string | null = null) =>
  ({ id, nome, ref, colecao_id, subcolecao, status });
const BANCO = () => [
  linha("p1", "Vestido Midi", "VM0001", "c1", "Linho"),
  linha("p2", "Vestido Longo", "VL0002", "c2", "Seda"),
  linha("p3", "Vestido Avulso", "VA0004", "c1", null),
  linha("p4", "Vestido Sem Coleção", "VS0005", null, "Linho"),
  linha("p5", "Vestido de Coleção Apagada", "VX0006", "c-apagada", "Linho"),
  linha("p6", "Vestido Reprovado", "VR0007", "c1", "Linho", "reprovado"),
  linha("p7", "Blusa Crepe", "BC0008", "c1", "Linho"),
];

let root: Root | null = null;
let host: HTMLElement | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const flush = (ms = 20) => act(async () => { await sleep(ms); });

async function montar(tela: "produto-acabado" | "produto-importado", termo: string, onAbrir = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const el = (t: string) => createElement(QueryClientProvider, { client: qc }, createElement(ProdutosEncontradosPaPi, { tela, termo: t, colecoes: COLECOES, onAbrir }));
  await act(async () => { root!.render(el(termo)); });
  await flush(40);
  return { onAbrir, rerender: async (t: string) => { await act(async () => { root!.render(el(t)); }); await flush(40); } };
}
/** O texto do estado vazio da grade (a rota o mostra quando nenhuma coleção passa nos filtros) + o bloco "Produtos", juntos, como na tela. */
async function montarTexto(tela: "produto-acabado" | "produto-importado", termo: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(createElement(QueryClientProvider, { client: qc }, createElement("div", null,
      createElement("p", { "data-testid": "sem-colecoes" }, createElement(TextoNenhumaColecao, { tela, termo, colecoes: COLECOES })),
      createElement(ProdutosEncontradosPaPi, { tela, termo, colecoes: COLECOES, onAbrir: vi.fn() }))));
  });
  await flush(40);
}
const semColecoes = () => textoDe(document.querySelector('[data-testid="sem-colecoes"]'));
const secao = () => document.querySelector('section[aria-label="Produtos"]') as HTMLElement | null;
const itens = () => Array.from(document.querySelectorAll('[data-testid="produto-encontrado"]')) as HTMLElement[];
const textoDe = (e: Element | null) => e?.textContent?.replace(/\s+/g, " ").trim() ?? "";

beforeEach(() => {
  S.falhar = false; S.travar = false; S.consultas = [];
  S.linhas = { produtos_acabados: BANCO(), produtos_importados: BANCO() };
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

const TELAS = [
  { tela: "produto-acabado", tabela: "produtos_acabados", rota: "src/routes/_authenticated/criacao.produto-acabado.tsx", sheet: "ProdutoAcabadoSheet" },
  { tela: "produto-importado", tabela: "produtos_importados", rota: "src/routes/_authenticated/criacao.produto-importado.tsx", sheet: "ProdutoImportadoSheet" },
] as const;

for (const T of TELAS) {
  describe(`${T.tela} — bloco 'Produtos' da lista de coleções`, () => {
    it("1 caractere: o bloco nem aparece e a loja não é consultada", async () => {
      await montar(T.tela, "v");
      expect(secao()).toBeNull();
      expect(S.consultas).toEqual([]);
    });

    it(`com 'vest': <section aria-label='Produtos'> com nome · REF · coleção › sub, lendo SÓ ${T.tabela}`, async () => {
      await montar(T.tela, "vest");
      expect(secao()).toBeTruthy();
      expect(new Set(S.consultas)).toEqual(new Set([T.tabela]));
      const p1 = itens().find((e) => e.textContent?.includes("Vestido Midi"))!;
      expect(textoDe(p1)).toContain("VM0001");
      expect(textoDe(p1)).toContain("Verão 27");
      expect(textoDe(p1)).toContain("Linho");
    });

    it("produto de OUTRA coleção aparece (esse é o ponto), com o nome da coleção dele", async () => {
      await montar(T.tela, "vest");
      expect(textoDe(itens().find((e) => e.textContent?.includes("Vestido Longo"))!)).toContain("Inverno 27");
    });

    it("produto sem coleção ou de coleção que a loja não lista fica de fora (não há onde abrir)", async () => {
      await montar(T.tela, "vest");
      const textos = itens().map(textoDe).join("|");
      expect(textos).not.toContain("Sem Coleção");
      expect(textos).not.toContain("Coleção Apagada");
    });

    it("clicar abre a coleção do produto com o foco: onAbrir({ colecao, focoProduto }) — sem sub (o Sheet resolve pelo nome)", async () => {
      const t = await montar(T.tela, "vest");
      await act(async () => { itens().find((e) => e.textContent?.includes("Vestido Midi"))!.click(); });
      expect(t.onAbrir).toHaveBeenCalledWith({ colecao: "c1", focoProduto: "p1" });
      await act(async () => { itens().find((e) => e.textContent?.includes("Vestido Longo"))!.click(); });
      expect(t.onAbrir).toHaveBeenLastCalledWith({ colecao: "c2", focoProduto: "p2" });
      await act(async () => { itens().find((e) => e.textContent?.includes("Vestido Avulso"))!.click(); }); // sem subcoleção também abre
      expect(t.onAbrir).toHaveBeenLastCalledWith({ colecao: "c1", focoProduto: "p3" });
    });

    it("produto reprovado continua achável, com o selo", async () => {
      await montar(T.tela, "vest");
      expect(textoDe(itens().find((e) => e.textContent?.includes("Vestido Reprovado"))!)).toContain("Reprovado");
      expect(textoDe(itens().find((e) => e.textContent?.includes("Vestido Midi"))!)).not.toContain("Reprovado");
    });

    it("filtra por nome E REF, sem acento; digitar mais refina SEM consultar a loja de novo", async () => {
      const t = await montar(T.tela, "BLUSA");
      expect(itens()).toHaveLength(1);
      expect(textoDe(itens()[0])).toContain("Blusa Crepe");
      const antes = S.consultas.length;
      await t.rerender("vl0002");
      expect(itens()).toHaveLength(1);
      expect(textoDe(itens()[0])).toContain("Vestido Longo");
      expect(S.consultas.length).toBe(antes);
    });

    it("sem resultado: diz isso; carregando: 'Buscando produtos…'", async () => {
      await montar(T.tela, "zzzzz");
      expect(textoDe(secao())).toContain("Nenhum produto com esse nome ou REF.");
    });

    it("carregando mostra 'Buscando produtos…'", async () => {
      S.travar = true;
      await montar(T.tela, "vest");
      expect(textoDe(secao())).toContain("Buscando produtos…");
    });

    it("falha: 'Não foi possível buscar produtos — Tentar de novo' e o botão refaz a consulta", async () => {
      S.falhar = true;
      await montar(T.tela, "vest");
      expect(textoDe(secao())).toContain("Não foi possível buscar produtos");
      const botao = Array.from(secao()!.querySelectorAll("button")).find((b) => b.textContent === "Tentar de novo") as HTMLButtonElement;
      expect(botao).toBeTruthy();
      S.falhar = false;
      await act(async () => { botao.click(); });
      await flush(60);
      expect(textoDe(secao())).not.toContain("Não foi possível");
      expect(itens().length).toBeGreaterThan(0);
    });

    describe("M3 — o texto do estado vazio da grade de coleções", () => {
      it("com produtos achados abaixo: 'Nenhuma coleção com esse nome — veja os produtos abaixo.' (e o bloco mostra mesmo esses produtos)", async () => {
        await montarTexto(T.tela, "vest");
        expect(semColecoes()).toBe("Nenhuma coleção com esse nome — veja os produtos abaixo.");
        expect(itens().length).toBeGreaterThan(0);
      });
      it("sem produto nenhum que case: o texto de sempre", async () => {
        await montarTexto(T.tela, "zzzzz");
        expect(semColecoes()).toBe("Nenhuma coleção corresponde aos filtros.");
        expect(textoDe(secao())).toContain("Nenhum produto com esse nome ou REF.");
      });
      it("produto casa mas NÃO tem onde abrir (sem coleção / coleção que a loja não lista): o bloco não o mostra, então o texto NÃO manda olhar abaixo", async () => {
        await montarTexto(T.tela, "sem coleção");
        expect(itens()).toHaveLength(0);
        expect(semColecoes()).toBe("Nenhuma coleção corresponde aos filtros.");
      });
      it("termo curto (< 2 letras) ou vazio: o texto de sempre e a loja nem é consultada", async () => {
        await montarTexto(T.tela, "v");
        expect(semColecoes()).toBe("Nenhuma coleção corresponde aos filtros.");
        expect(S.consultas).toEqual([]);
      });
      it("carregando ou com falha na busca: o texto de sempre (não há produto abaixo para apontar)", async () => {
        S.travar = true;
        await montarTexto(T.tela, "vest");
        expect(semColecoes()).toBe("Nenhuma coleção corresponde aos filtros.");
      });
      it("a rota usa o componente (e o texto simples saiu da rota)", () => {
        const r = readFileSync(T.rota, "utf8");
        expect(r).toMatch(new RegExp(`<TextoNenhumaColecao tela="${T.tela}" termo=\\{search\\} colecoes=\\{colecoes\\} />`));
        expect(r).not.toContain('"Nenhuma coleção corresponde aos filtros."');
      });
    });

    describe("a rota (fonte)", () => {
      const rota = readFileSync(T.rota, "utf8");
      it("aceita ?focoProduto= na URL e passa para o Sheet", () => {
        expect(rota).toMatch(/type \w+Search = \{ colecao\?: string; sub\?: string; focoProduto\?: string \}/);
        expect(rota).toContain('focoProduto: typeof s.focoProduto === "string" && s.focoProduto ? s.focoProduto : undefined');
        expect(rota).toMatch(new RegExp(`<${T.sheet}[\\s\\S]*?focoProduto=\\{focoProduto \\?\\? null\\}`));
      });
      it("monta o bloco com o texto da busca e TODAS as coleções, e navega com ?colecao=&focoProduto=", () => {
        expect(rota).toMatch(new RegExp(`<ProdutosEncontradosPaPi[\\s\\S]*?tela="${T.tela}"[\\s\\S]*?termo=\\{search\\}[\\s\\S]*?colecoes=\\{colecoes\\}[\\s\\S]*?onAbrir=\\{\\(destino\\) => navigate\\(\\{ search: destino, resetScroll: false \\}\\)\\}`));
      });
      it("o campo de busca de coleção/subcoleção continua como era", () => {
        expect(rota).toContain('<SearchToggle value={search} onChange={setSearch} placeholder="Buscar coleção ou subcoleção…" />');
      });
    });
  });
}
