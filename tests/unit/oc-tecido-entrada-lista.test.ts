// @vitest-environment happy-dom
// OC Tecido › Entrada na LISTA de OCs (filtros) e na IMPRESSÃO da OC (T5 do plano 2026-12-16-oc-tecido-campo-entrada).
//   (1) helpers puros de `src/lib/entrada-sugestoes.ts`: `rotuloEntradaColecao` (nome ATUAL do OTB pelo embed, senão o texto), `filtrarOcsPorEntrada`
//       (coleção/subcoleção no cliente, comparação por `normNomeImport` — Ruling E7 —, lista vazia = não filtra), `opcoesFiltroEntrada` (formato `{id, nome}`
//       do FilterButton; mês `id = String(ordem)`; subcoleções distintas por nome, de TODAS as coleções — R10), `blocosObservacoesOc` (impressão).
//   (2) impressão: o documento REAL (`OcDocumentoPrint`) mostra o bloco "Entrada" ANTES de "Observações de entrega"; sem Entrada só as observações.
//   (3) fonte da tela: os 4 filtros nascem em `useFilterState("oc-tecido", …)` (hook próprio, para o Sheet seguir sem ler as opções — teste da T4),
//       entram na `queryKey`; mês/ano no servidor (`.in`), coleção/subcoleção no cliente; o `sel` das 2 abas pede o embed; os 2 montadores da impressão
//       usam `blocosObservacoesOc`.
// Nota (Ruling E9): `.test.ts` + `// @vitest-environment happy-dom` (o vitest só coleta `tests/**/*.test.ts`), padrão `createElement` + `act`.
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import {
  EMBED_ENTRADA_COLECAO,
  rotuloEntradaColecao,
  filtrarOcsPorEntrada,
  opcoesFiltroEntrada,
  blocosObservacoesOc,
  type OpcoesEntrada,
} from "@/lib/entrada-sugestoes";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("@/hooks/useTenantBranding", () => ({ useTenantBranding: () => ({ nome: "Loja X", cnpj: null, contato: null, logoUrl: null }) }));
const { OcDocumentoPrint } = await import("@/components/shared/OcDocumentoPrint");
import type { OcDocModelo } from "@/components/shared/OcDocumentoPrint";

const ROOT = process.cwd() + "/"; // (happy-dom: import.meta.url não é file:)
const ler = (rel: string) => readFileSync(ROOT + rel, "utf8");
const ROTA = "src/routes/_authenticated/entrada-saida.oc-tecido.tsx";
const HOOK = "src/components/oc-tecido/useFiltrosEntradaOc.ts";

type Oc = { id: string; entrada_colecao?: string | null; entrada_col?: unknown; entrada_subcolecao?: string | null };
const oc = (id: string, over: Partial<Oc> = {}): Oc => ({ id, ...over });
const ids = (l: { id: string }[]) => l.map((o) => o.id);

describe("rotuloEntradaColecao — o nome ATUAL do OTB (embed `entrada_col`), senão o texto guardado", () => {
  it("o embed (objeto ou array de 1) vence o texto: renomear a coleção no OTB acompanha", () => {
    expect(rotuloEntradaColecao({ entrada_colecao: "Resort 27", entrada_col: { nome: "Resort 28" } })).toBe("Resort 28");
    expect(rotuloEntradaColecao({ entrada_colecao: "Resort 27", entrada_col: [{ nome: "Resort 28" }] })).toBe("Resort 28");
  });
  it("sem embed (texto livre, ou coleção apagada = FK SET NULL): o texto com trim; vazio = null", () => {
    expect(rotuloEntradaColecao({ entrada_colecao: "  Verão 27 " })).toBe("Verão 27");
    expect(rotuloEntradaColecao({ entrada_colecao: "Verão 27", entrada_col: null })).toBe("Verão 27");
    expect(rotuloEntradaColecao({ entrada_colecao: "   " })).toBeNull();
    expect(rotuloEntradaColecao({ entrada_colecao: null })).toBeNull();
    expect(rotuloEntradaColecao({})).toBeNull();
    expect(rotuloEntradaColecao(null)).toBeNull();
  });
  it("o embed pedido à tela é o do plano e NÃO tem o token `colecao` isolado (anti-drift do rótulo da coleção)", () => {
    expect(EMBED_ENTRADA_COLECAO).toBe("entrada_col:colecoes!entrada_colecao_id(nome)");
  });
});

describe("filtrarOcsPorEntrada — coleção e subcoleção no cliente; lista vazia = não filtra", () => {
  const lista: Oc[] = [
    oc("otb-renomeada", { entrada_colecao: "Resort 27", entrada_col: { nome: "Resort 28" }, entrada_subcolecao: "R1" }),
    oc("texto-livre", { entrada_colecao: "Verão 27", entrada_subcolecao: "Semana 2" }),
    oc("r10", { entrada_colecao: "Resort 27", entrada_subcolecao: "R10" }),
    oc("sem-entrada"),
  ];

  it("lista vazia nos dois = não filtra (devolve todas, na mesma ordem e com os mesmos objetos)", () => {
    const r = filtrarOcsPorEntrada(lista, { colecoes: [], subcolecoes: [] });
    expect(ids(r)).toEqual(["otb-renomeada", "texto-livre", "r10", "sem-entrada"]);
    expect(r[0]).toBe(lista[0]);
  });

  it("OTB renomeado casa pelo nome NOVO (e o nome antigo deixa de casar)", () => {
    expect(ids(filtrarOcsPorEntrada(lista, { colecoes: ["Resort 28"], subcolecoes: [] }))).toEqual(["otb-renomeada"]);
    expect(ids(filtrarOcsPorEntrada(lista, { colecoes: ["Resort 27"], subcolecoes: [] }))).toEqual(["r10"]); // só a de texto livre com esse nome
  });

  it("texto livre casa sem acento e sem caixa; vários nomes = OU dentro do filtro", () => {
    expect(ids(filtrarOcsPorEntrada(lista, { colecoes: ["verao 27"], subcolecoes: [] }))).toEqual(["texto-livre"]);
    expect(ids(filtrarOcsPorEntrada(lista, { colecoes: ["VERÃO 27", "resort 28"], subcolecoes: [] }))).toEqual(["otb-renomeada", "texto-livre"]);
  });

  it("Ruling E7: o normalizador é o `normNomeImport` (junta espaços repetidos e NBSP), não o `semAcento`", () => {
    expect(ids(filtrarOcsPorEntrada(lista, { colecoes: ["  verão   27 "], subcolecoes: [] }))).toEqual(["texto-livre"]);
    expect(ids(filtrarOcsPorEntrada(lista, { colecoes: ["Verão 27"], subcolecoes: [] }))).toEqual(["texto-livre"]);
  });

  it("subcoleção casa o nome inteiro (R1 não pega R10), sem acento/caixa", () => {
    expect(ids(filtrarOcsPorEntrada(lista, { colecoes: [], subcolecoes: ["r1"] }))).toEqual(["otb-renomeada"]);
    expect(ids(filtrarOcsPorEntrada(lista, { colecoes: [], subcolecoes: ["SEMANA 2"] }))).toEqual(["texto-livre"]);
  });

  it("coleção E subcoleção juntas = E entre os dois filtros", () => {
    expect(ids(filtrarOcsPorEntrada(lista, { colecoes: ["Resort 27"], subcolecoes: ["R10"] }))).toEqual(["r10"]);
    expect(ids(filtrarOcsPorEntrada(lista, { colecoes: ["Resort 28"], subcolecoes: ["R10"] }))).toEqual([]);
  });

  it("OC sem Entrada some assim que há filtro ativo", () => {
    expect(ids(filtrarOcsPorEntrada([oc("sem-entrada")], { colecoes: ["Resort 28"], subcolecoes: [] }))).toEqual([]);
    expect(ids(filtrarOcsPorEntrada([oc("sem-entrada")], { colecoes: [], subcolecoes: ["R1"] }))).toEqual([]);
  });
});

describe("opcoesFiltroEntrada — as opções dos 4 filtros (formato `{id, nome}` do FilterButton)", () => {
  const opcoes: OpcoesEntrada = {
    colecoes: [
      { id: "c-resort", nome: "Resort 27", subcolecoes: ["R2", "R1"] },
      { id: null, nome: "Verão 27", subcolecoes: ["Semana 2", "r1"] }, // "r1" = a mesma R1 de outra coleção, com outra caixa
      { id: "c-vazia", nome: "Alto Verão", subcolecoes: [] },
    ],
    meses: [
      { ordem: 11, rotulo: "Novembro" },
      { ordem: 2, rotulo: "Fevereiro" },
    ],
    anos: ["2026", "2027", "2027"],
  };

  it("sem opções (carregando/erro) = 4 listas vazias", () => {
    const vazio = { colecoes: [], subcolecoes: [], meses: [], anos: [] };
    expect(opcoesFiltroEntrada(null)).toEqual(vazio);
    expect(opcoesFiltroEntrada(undefined)).toEqual(vazio);
  });

  it("mês: id = String(ordem), na ordem do ano; rótulo da loja (e, se numérico, com o nome em português)", () => {
    expect(opcoesFiltroEntrada(opcoes).meses).toEqual([
      { id: "2", nome: "Fevereiro" },
      { id: "11", nome: "Novembro" },
    ]);
    const frances = opcoesFiltroEntrada({ colecoes: [], anos: [], meses: [{ ordem: 11, rotulo: "11" }, { ordem: 1, rotulo: "01" }] });
    expect(frances.meses).toEqual([
      { id: "1", nome: "01 (Janeiro)" },
      { id: "11", nome: "11 (Novembro)" },
    ]);
  });

  it("subcoleção (R10): TODAS as subcoleções das opções, distintas por nome (sem acento/caixa), sem depender da coleção", () => {
    const subs = opcoesFiltroEntrada(opcoes).subcolecoes;
    expect(subs.map((s) => s.nome)).toEqual(["R1", "R2", "Semana 2"]); // R1 e r1 viram uma; ordem alfabética
    expect(subs.every((s) => s.id === s.nome)).toBe(true);
  });

  it("coleção: distintas por nome, ordem alfabética; id = o nome (o filtro compara por nome)", () => {
    expect(opcoesFiltroEntrada(opcoes).colecoes).toEqual([
      { id: "Alto Verão", nome: "Alto Verão" },
      { id: "Resort 27", nome: "Resort 27" },
      { id: "Verão 27", nome: "Verão 27" },
    ]);
  });

  it("ano: id = o próprio ano, na ordem do servidor, sem repetir", () => {
    expect(opcoesFiltroEntrada(opcoes).anos).toEqual([
      { id: "2026", nome: "2026" },
      { id: "2027", nome: "2027" },
    ]);
  });
});

describe("blocosObservacoesOc — a Entrada entra ANTES de 'Observações de entrega' (vazia = sem o bloco)", () => {
  it("com Entrada: 1º bloco 'Entrada' (texto aparado), 2º 'Observações de entrega'", () => {
    expect(blocosObservacoesOc("  entrada de Novembro, Resort 27 ", "Entregar no CD")).toEqual([
      { titulo: "Entrada", texto: "entrada de Novembro, Resort 27" },
      { titulo: "Observações de entrega", texto: "Entregar no CD" },
    ]);
  });
  it("sem Entrada (null, undefined, vazio ou só espaços): só 'Observações de entrega'", () => {
    for (const e of [null, undefined, "", "   "]) {
      expect(blocosObservacoesOc(e, "Entregar no CD")).toEqual([{ titulo: "Observações de entrega", texto: "Entregar no CD" }]);
    }
  });
});

let root: Root | null = null;
let host: HTMLElement | null = null;
async function imprimir(modelo: OcDocModelo) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(OcDocumentoPrint, { modelo })); });
  return (document.querySelector(".print-area")?.textContent ?? "").replace(/\u00a0/g, " ");
}
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});
const doc = (entrada: string | null, obs: string | null): OcDocModelo => ({
  numero: "T-1", familiaLabel: "Tecidos", emitidoEm: "16/12/2026", fornecedor: [], dados: [], observacoes: blocosObservacoesOc(entrada, obs),
});

describe("impressão da OC (documento real)", () => {
  it("com Entrada: o bloco 'Entrada' vem ANTES de 'Observações de entrega'", async () => {
    const t = await imprimir(doc("entrada de Novembro, Resort 27", "Entregar no CD"));
    expect(t).toContain("entrada de Novembro, Resort 27");
    expect(t.indexOf("Entrada")).toBeGreaterThanOrEqual(0);
    expect(t.indexOf("Entrada")).toBeLessThan(t.indexOf("Observações de entrega"));
    expect(t.indexOf("entrada de Novembro, Resort 27")).toBeLessThan(t.indexOf("Entregar no CD"));
  });
  it("sem Entrada: nenhum bloco 'Entrada' (só as observações)", async () => {
    const t = await imprimir(doc(null, "Entregar no CD"));
    expect(t).not.toContain("Entrada");
    expect(t).toContain("Observações de entrega");
  });
  it("só Entrada (observações vazias): o bloco 'Entrada' aparece e o das observações não", async () => {
    const t = await imprimir(doc("R1", ""));
    expect(t).toContain("Entrada");
    expect(t).not.toContain("Observações de entrega");
  });
  it("nada (sem Entrada e sem observações): nenhum dos dois blocos", async () => {
    const t = await imprimir(doc(null, null));
    expect(t).not.toContain("Entrada");
    expect(t).not.toContain("Observações de entrega");
  });
});

describe("fonte da tela: a lista de OCs e os 2 montadores da impressão", () => {
  const rota = ler(ROTA);
  const hook = ler(HOOK);

  it("os 4 filtros nascem em `useFilterState('oc-tecido', …)` com os rótulos exatos (no hook próprio)", () => {
    for (const r of ["Entrada · Coleção", "Entrada · Subcoleção", "Entrada · Mês", "Entrada · Ano"]) {
      expect(hook).toContain(`useFilterState("oc-tecido", "${r}", [])`);
      expect(hook).toContain(`label: "${r}"`);
    }
  });

  it("o hook dos filtros é o ÚNICO a ler as opções na lista: a rota (que tem o Sheet) não cita `useOpcoesEntradaOc` (teste da T4)", () => {
    expect(hook).toContain("useOpcoesEntradaOc()");
    expect(rota).not.toContain("useOpcoesEntradaOc");
    expect(rota).toContain("useFiltrosEntradaOc()");
  });

  it("os 4 arrays entram na queryKey da lista (trocar o filtro refaz a busca)", () => {
    const chave = rota.slice(rota.indexOf('queryKey: ["ocs_tecido", tab,'), rota.indexOf("enabled: tab !== \"estoque\""));
    for (const k of ["colecoes", "subcolecoes", "meses", "anos"]) expect(chave).toMatch(new RegExp(`entradaF\\.${k}\\.join\\(","\\)`));
  });

  it("o `sel` das 2 abas pede o embed da coleção da Entrada; mês e ano filtram no servidor; coleção/subcoleção no cliente", () => {
    const fn = rota.slice(rota.indexOf('queryKey: ["ocs_tecido", tab,'), rota.indexOf("// Badge de alerta por OC"));
    expect(fn).toMatch(/const sel =\s*tab === "recebido"\s*\?\s*`\*, ocs_tecido_itens!oc_tecido_id\(cq_alerta_status, cq_ok, cancelado\), \$\{EMBED_ENTRADA_COLECAO\}`\s*:\s*`\*, \$\{EMBED_ENTRADA_COLECAO\}`/);
    expect(fn).toContain('q = q.in("entrada_mes", entradaF.meses.map(Number))');
    expect(fn).toContain('q = q.in("entrada_ano", entradaF.anos)');
    expect(fn).toContain("rows = filtrarOcsPorEntrada(rows, { colecoes: entradaF.colecoes, subcolecoes: entradaF.subcolecoes })");
    // só quando há seleção (lista vazia nunca manda `.in()` vazio)
    expect(fn).toMatch(/if \(entradaF\.meses\.length\) q = q\.in\("entrada_mes"/);
    expect(fn).toMatch(/if \(entradaF\.anos\.length\) q = q\.in\("entrada_ano"/);
  });

  it("os 4 filtros ficam no FilterButton das abas Encomendadas/Recebidas, DEPOIS de Fornecedor/Responsável/Alerta; a lista não ganha coluna", () => {
    const ini = rota.indexOf('label: "Fornecedor", value: filterEmpresa');
    const bloco = rota.slice(ini, rota.indexOf("Nova OC", ini));
    expect(bloco).toContain("...entradaF.filtros");
    expect(bloco.indexOf("...entradaF.filtros")).toBeGreaterThan(bloco.indexOf('label: "Alerta"'));
    expect(ler("src/components/oc-tecido/OcTecidoList.tsx")).not.toMatch(/entrada_(col|sub|mes|ano)|\.entrada\b|rotuloEntrada/);
  });

  it("os 2 montadores da impressão (lista e Sheet) usam o MESMO helper, com a Entrada ANTES das observações", () => {
    expect(rota).toContain("observacoes: blocosObservacoesOc((oc as any)?.entrada, (oc as any)?.observacoes_entrega)");
    expect(rota).toContain("observacoes: blocosObservacoesOc(draft.entrada.texto, draft.observacoes_entrega)");
    expect(rota).not.toContain('{ titulo: "Observações de entrega"'); // o título só existe no helper
    expect(ler("src/lib/entrada-sugestoes.ts")).toContain('{ titulo: "Entrada", texto: entrada }');
  });
});
