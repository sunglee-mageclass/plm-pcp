// @vitest-environment happy-dom
// Lupa na LISTA de coleções do Plan. Tecido (T10): com 2+ caracteres no campo de busca aparece o bloco "Produtos" abaixo da grade,
// com os produtos da LOJA (até em outra coleção). Render real do bloco com os hooks REAIS (`useBuscaProdutos` + `useBuscaColecaoSub`)
// sobre um servidor de mentira. Clicar abre a coleção na sub do produto, em Modo Plano, com o foco: `?colecao=&sub=<uuid|none>&modo=plano&focoModelo=`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const S = vi.hoisted(() => ({
  modelos: [] as any[],
  subs: [] as any[],
  falhar: false,
  travar: false,
  chamadasModelos: 0,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => {
      const q: any = {
        select: () => q, or: () => q, order: () => q,
        range: (de: number, ate: number) => {
          S.chamadasModelos += 1;
          if (S.travar) return new Promise(() => {});
          if (S.falhar) return Promise.resolve({ data: null, error: { message: "queda" } });
          return Promise.resolve({ data: S.modelos.slice(de, ate + 1), error: null });
        },
        then: (res: any, rej?: any) => Promise.resolve({ data: tabela === "colecao_subcolecoes" ? S.subs : [], error: null }).then(res, rej),
      };
      return q;
    },
  },
}));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProdutosEncontrados } from "@/components/plan-tecido/ProdutosEncontrados";
import { TextoNenhumaColecao } from "@/components/shared/TextoNenhumaColecao";

const COLECOES = [{ id: "c1", nome: "Verão 27" }, { id: "c2", nome: "Inverno 27" }];
const SUB_A = "a0a0a0a0-0000-4000-8000-00000000000a"; // Sub "Linho" da coleção c1
const SUB_B = "b0b0b0b0-0000-4000-8000-00000000000b"; // Sub "Linho" da coleção c2 (mesmo NOME, outra coleção)
const modelo = (id: string, nome: string, ref: string | null, colecao_id: string | null, subcolecao: string | null, reprovado = false) =>
  ({ id, nome, ref, colecao_id, subcolecao, status_desenvolvimento: null, status_planejamento: reprovado ? "reprovado" : null });

let root: Root | null = null;
let host: HTMLElement | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const flush = (ms = 20) => act(async () => { await sleep(ms); });
const limpar = () => { while (document.body.firstChild) document.body.removeChild(document.body.firstChild); };

async function montar(termo: string, onAbrir = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const el = (t: string) => createElement(QueryClientProvider, { client: qc }, createElement(ProdutosEncontrados, { termo: t, colecoes: COLECOES, onAbrir }));
  await act(async () => { root!.render(el(termo)); });
  await flush(40);
  return { onAbrir, rerender: async (t: string) => { await act(async () => { root!.render(el(t)); }); await flush(40); } };
}
/** O texto do estado vazio da grade (a rota o mostra quando nenhuma coleção passa nos filtros) + o bloco "Produtos", juntos, como na tela. */
async function montarTexto(termo: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(createElement(QueryClientProvider, { client: qc }, createElement("div", null,
      createElement("p", { "data-testid": "sem-colecoes" }, createElement(TextoNenhumaColecao, { tela: "plan-tecido", termo, colecoes: COLECOES })),
      createElement(ProdutosEncontrados, { termo, colecoes: COLECOES, onAbrir: vi.fn() }))));
  });
  await flush(40);
}
const semColecoes = () => textoDe(document.querySelector('[data-testid="sem-colecoes"]'));
const secao = () => document.querySelector('section[aria-label="Produtos"]') as HTMLElement | null;
const itens = () => Array.from(document.querySelectorAll('[data-testid="produto-encontrado"]')) as HTMLElement[];
const textoDe = (e: Element | null) => e?.textContent?.replace(/\s+/g, " ").trim() ?? "";

beforeEach(() => {
  S.falhar = false; S.travar = false; S.chamadasModelos = 0;
  S.subs = [
    { id: SUB_A, colecao_id: "c1", nome: "Linho" },
    { id: SUB_B, colecao_id: "c2", nome: "Linho" },
  ];
  S.modelos = [
    modelo("m1", "Vestido Midi", "VM0001", "c1", "Linho"),
    modelo("m2", "Vestido Longo", "VL0002", "c2", "Linho"),
    modelo("m3", "Vestido Curto", "VC0003", "c1", "Sub que não existe"),
    modelo("m4", "Vestido Avulso", "VA0004", "c1", null),
    modelo("m5", "Vestido Sem Coleção", "VS0005", null, "Linho"),
    modelo("m6", "Vestido de Coleção Apagada", "VX0006", "c-apagada", "Linho"),
    modelo("m7", "Vestido Reprovado", "VR0007", "c1", "Linho", true),
    modelo("m8", "Blusa Crepe", "BC0008", "c1", "Linho"),
  ];
});
afterEach(async () => { await act(async () => { root?.unmount(); }); root = null; host?.remove(); host = null; limpar(); });

describe("ProdutosEncontrados — bloco 'Produtos' da lista de coleções (T10)", () => {
  it("1 caractere: o bloco nem aparece e a loja não é consultada", async () => {
    await montar("v");
    expect(secao()).toBeNull();
    expect(S.chamadasModelos).toBe(0);
  });

  it("com 'vest': <section aria-label='Produtos'> com o produto: nome · REF · coleção · sub", async () => {
    await montar("vest");
    expect(secao()).toBeTruthy();
    const m1 = itens().find((e) => e.textContent?.includes("Vestido Midi"))!;
    expect(textoDe(m1)).toContain("VM0001");
    expect(textoDe(m1)).toContain("Verão 27");
    expect(textoDe(m1)).toContain("Linho");
  });

  it("busca de OUTRA coleção também aparece (esse é o ponto), com o nome da coleção dela", async () => {
    await montar("vest");
    const m2 = itens().find((e) => e.textContent?.includes("Vestido Longo"))!;
    expect(textoDe(m2)).toContain("Inverno 27");
  });

  it("produto sem coleção ou de coleção que a loja não lista fica de fora (não há onde abrir)", async () => {
    await montar("vest");
    const textos = itens().map(textoDe).join("|");
    expect(textos).not.toContain("Sem Coleção");
    expect(textos).not.toContain("Coleção Apagada");
  });

  it("clicar abre a coleção na sub do produto, em Modo Plano, com o foco (sub = uuid DAQUELA coleção)", async () => {
    const t = await montar("vest");
    await act(async () => { itens().find((e) => e.textContent?.includes("Vestido Midi"))!.click(); });
    expect(t.onAbrir).toHaveBeenCalledWith({ colecao: "c1", sub: SUB_A, modo: "plano", focoModelo: "m1" });
    await act(async () => { itens().find((e) => e.textContent?.includes("Vestido Longo"))!.click(); });
    expect(t.onAbrir).toHaveBeenLastCalledWith({ colecao: "c2", sub: SUB_B, modo: "plano", focoModelo: "m2" }); // mesmo nome de sub, outra coleção → outro uuid
  });

  it("sub sem par na coleção (nome que não existe) ou produto sem sub → sub='none'", async () => {
    const t = await montar("vest");
    await act(async () => { itens().find((e) => e.textContent?.includes("Vestido Curto"))!.click(); });
    expect(t.onAbrir).toHaveBeenLastCalledWith({ colecao: "c1", sub: "none", modo: "plano", focoModelo: "m3" });
    await act(async () => { itens().find((e) => e.textContent?.includes("Vestido Avulso"))!.click(); });
    expect(t.onAbrir).toHaveBeenLastCalledWith({ colecao: "c1", sub: "none", modo: "plano", focoModelo: "m4" });
  });

  it("produto reprovado continua achável, com o selo", async () => {
    await montar("vest");
    const m7 = itens().find((e) => e.textContent?.includes("Vestido Reprovado"))!;
    expect(textoDe(m7)).toContain("Reprovado");
  });

  it("filtra por nome E REF, sem acento: 'blusa' acha só a blusa; por REF 'vl0002' acha só o vestido longo", async () => {
    const t = await montar("BLUSA");
    expect(itens().map((e) => textoDe(e)).join("|")).toContain("Blusa Crepe");
    expect(itens()).toHaveLength(1);
    await t.rerender("vl0002");
    expect(itens()).toHaveLength(1);
    expect(textoDe(itens()[0])).toContain("Vestido Longo");
  });

  it("digitar mais refina sem consultar a loja de novo (a lista fica no cache)", async () => {
    const t = await montar("ve");
    const antes = S.chamadasModelos;
    await t.rerender("vest");
    await t.rerender("vestido midi");
    expect(S.chamadasModelos).toBe(antes);
    expect(itens()).toHaveLength(1);
  });

  it("sem resultado: diz isso (em vez de sumir)", async () => {
    await montar("zzzzz");
    expect(textoDe(secao())).toContain("Nenhum produto com esse nome ou REF.");
  });

  it("carregando: 'Buscando produtos…'", async () => {
    S.travar = true;
    await montar("vest");
    expect(textoDe(secao())).toContain("Buscando produtos…");
  });

  it("falha: 'Não foi possível buscar produtos — Tentar de novo' e o botão refaz a consulta", async () => {
    S.falhar = true;
    await montar("vest");
    expect(textoDe(secao())).toContain("Não foi possível buscar produtos");
    const botao = Array.from(secao()!.querySelectorAll("button")).find((b) => b.textContent === "Tentar de novo") as HTMLButtonElement;
    expect(botao).toBeTruthy();
    expect(itens()).toHaveLength(0);
    S.falhar = false;
    await act(async () => { botao.click(); });
    await flush(60);
    expect(textoDe(secao())).not.toContain("Não foi possível");
    expect(itens().length).toBeGreaterThan(0);
  });
});

describe("M3 — o texto do estado vazio da grade de coleções (Plan. Tecido)", () => {
  it("com produtos achados abaixo: 'Nenhuma coleção com esse nome — veja os produtos abaixo.' (e o bloco mostra mesmo esses produtos)", async () => {
    await montarTexto("vest");
    expect(semColecoes()).toBe("Nenhuma coleção com esse nome — veja os produtos abaixo.");
    expect(itens().length).toBeGreaterThan(0);
  });
  it("sem produto nenhum que case: o texto de sempre", async () => {
    await montarTexto("zzzzz");
    expect(semColecoes()).toBe("Nenhuma coleção corresponde aos filtros.");
    expect(textoDe(secao())).toContain("Nenhum produto com esse nome ou REF.");
  });
  it("produto casa mas NÃO tem onde abrir (sem coleção / coleção que a loja não lista): o bloco não o mostra, então o texto NÃO manda olhar abaixo", async () => {
    await montarTexto("sem coleção");
    expect(itens()).toHaveLength(0);
    expect(semColecoes()).toBe("Nenhuma coleção corresponde aos filtros.");
  });
  it("termo curto (< 2 letras): o texto de sempre e a loja nem é consultada", async () => {
    await montarTexto("v");
    expect(semColecoes()).toBe("Nenhuma coleção corresponde aos filtros.");
    expect(S.chamadasModelos).toBe(0);
  });
  it("carregando (ou com falha na busca): o texto de sempre — não há produto abaixo para apontar", async () => {
    S.travar = true;
    await montarTexto("vest");
    expect(semColecoes()).toBe("Nenhuma coleção corresponde aos filtros.");
  });
  it("a rota usa o componente (e o texto simples saiu da rota)", () => {
    const r = readFileSync("src/routes/_authenticated/criacao.plan-tecido.tsx", "utf8");
    expect(r).toContain('<TextoNenhumaColecao tela="plan-tecido" termo={search} colecoes={colecoes} />');
    expect(r).not.toContain('"Nenhuma coleção corresponde aos filtros."');
  });
});

describe("rota do Plan. Tecido — a lista monta o bloco e navega com a busca (fonte)", () => {
  const rota = readFileSync("src/routes/_authenticated/criacao.plan-tecido.tsx", "utf8");
  it("o bloco recebe o texto da busca e TODAS as coleções (não só as filtradas) e navega com o search pronto", () => {
    expect(rota).toMatch(/<ProdutosEncontrados[\s\S]*?termo=\{search\}[\s\S]*?colecoes=\{colecoes\}[\s\S]*?onAbrir=\{\(destino\) => navigate\(\{ search: destino, resetScroll: false \}\)\}/);
  });
  it("o campo de busca de coleção/subcoleção continua como era", () => {
    expect(rota).toContain('<SearchToggle value={search} onChange={setSearch} placeholder="Buscar coleção ou subcoleção…" />');
  });
});
