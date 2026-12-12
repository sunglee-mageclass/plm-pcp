// @vitest-environment happy-dom
// ModelistaSecao (dez/2026): seção NOVA do Sheet, logo depois de "Desenvolvimento" — a lista dos modelistas + o campo Molde.
// NÃO tem armazenamento próprio: é outra VISÃO das mesmas linhas de `draft.colaboradores` (tabela filha `modelo_colaboradores`, tipo
// 'modelista'). O estado é COMPLETO no Salvar e o merge por linha `colaboradores:{id}` segue intacto.
// Renderiza o componente de verdade (react-dom + act; sem testing-library neste repo) e aplica os `setDraftTracked` no rascunho.
// (O arquivo é `.test.ts`, não `.test.tsx`: o `include` do vitest só casa `*.test.ts` — igual aos outros testes de render do repo.)
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/integrations/supabase/client", () => {
  const dados: Record<string, any[]> = {
    colaboradores: [
      { id: "c-ana", nome: "Ana", tipo: "modelista" },
      { id: "c-bia", nome: "Bia", tipo: "piloteiro" },
    ],
  };
  const from = (t: string) => {
    const q: any = { select: () => q, order: () => q, then: (ok: any) => Promise.resolve({ data: dados[t] ?? [], error: null }).then(ok) };
    return q;
  };
  return { supabase: { from } };
});
vi.mock("@/hooks/useFieldLabels", () => ({
  useFieldLabels: () => (k: string) => ({ estilista: "Estilista", modelista: "Modelista", piloteiro: "Piloteiro", colecao: "Coleção", ref: "REF", linha: "Linha" } as any)[k],
}));

import { ModelistaSecao } from "@/components/planejamento/planejamento-detail/ficha/secoes/ModelistaSecao";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import type { LinhaColaborador } from "@/lib/equipe/colaboradores";

const L = (id: string, tipo: string, colaborador_id: string | null = null, data: string | null = null, ordem = 0): LinhaColaborador => ({ id, tipo, colaborador_id, data, ordem });

// (no happy-dom o `new URL(…, import.meta.url)` não vira caminho de arquivo — lê pelo cwd, como `colecao-na-info-gerais.test.ts`)
const ler = (rel: string) => readFileSync(process.cwd() + "/" + rel, "utf8");

let draft: Draft;
let root: Root;
let el: HTMLElement;
const setDraftTracked = (upd: any) => { draft = typeof upd === "function" ? upd(draft) : upd; };

async function montar(over: { colaboradores?: LinhaColaborador[]; molde?: string; bloqueado?: boolean; linhasEmConflito?: ReadonlySet<string> } = {}) {
  draft = { ...emptyDraft(), colaboradores: over.colaboradores ?? [], molde: over.molde ?? "" };
  el = document.createElement("div");
  document.body.appendChild(el);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = createRoot(el);
  const render = () => root.render(createElement(QueryClientProvider, { client: qc },
    createElement(ModelistaSecao, { draft, setDraftTracked: setDraftTracked as any, bloqueado: over.bloqueado ?? false, linhasEmConflito: over.linhasEmConflito })));
  await act(async () => { render(); });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  return { rerender: () => act(async () => { render(); }) };
}
const texto = () => el.textContent ?? "";
const botao = (rotulo: RegExp) => Array.from(el.querySelectorAll("button")).find((b) => rotulo.test(b.getAttribute("aria-label") ?? b.textContent ?? ""))!;
const campoMolde = () => el.querySelector('[data-colab-path="molde"]') as HTMLInputElement | null;

beforeEach(() => { document.body.innerHTML = ""; });

describe("ModelistaSecao — a lista de modelistas (visão das linhas de tipo modelista de `draft.colaboradores`)", () => {
  it("só as linhas de modelista aparecem, numeradas por tipo (denso); as dos outros tipos ficam de fora", async () => {
    await montar({ colaboradores: [L("p1", "piloteiro", "c-bia", "2026-12-20"), L("m1", "modelista", "c-ana"), L("m2", "modelista")] });
    expect(texto()).toContain("Modelista 1");
    expect(texto()).toContain("Modelista 2");
    expect(texto()).not.toContain("Piloteiro");
    expect(el.querySelector('[data-colab-path="colaboradores:p1"]')).toBeNull();
    // presença/merge por linha: wrapper `colaboradores:{id}` + o Colaborador por campo (igual à Equipe; modelista não tem Tipo nem Data)
    expect(el.querySelector('[data-colab-path="colaboradores:m1"]')).not.toBeNull();
    expect(el.querySelector('[data-colab-path="colaboradores:m1:colaborador_id"]')).not.toBeNull();
    expect(el.querySelector('[data-colab-path="colaboradores:m2"]')).not.toBeNull();
    expect(el.querySelector('[data-colab-path="colaboradores:m1:tipo"]')).toBeNull();
    expect(el.querySelector('[data-colab-path="colaboradores:m1:data"]')).toBeNull();
    // 1 Select "Colaborador" por linha
    expect(el.querySelectorAll('button[role="combobox"]')).toHaveLength(2);
    expect(Array.from(el.querySelectorAll("label")).filter((l) => l.textContent === "Colaborador")).toHaveLength(2);
  });

  it("sem nenhum modelista: texto de vazio, botão 'Adicionar modelista' e o campo Molde continuam lá", async () => {
    await montar({ colaboradores: [L("p1", "piloteiro", "c-bia", "2026-12-20")] });
    expect(texto()).toContain("Nenhum modelista ainda.");
    expect(botao(/Adicionar modelista/)).toBeTruthy();
    expect(campoMolde()).not.toBeNull();
  });

  it("'Adicionar modelista' acrescenta 1 linha tipo modelista no FIM da lista INTEIRA, com `ordem` reindexada — as linhas de piloteiro ficam intactas", async () => {
    const original = [L("m1", "modelista", "c-ana", null, 0), L("p1", "piloteiro", "c-bia", "2026-12-20", 1), L("p2", "piloteiro", null, null, 2)];
    const { rerender } = await montar({ colaboradores: original });
    await act(async () => { botao(/Adicionar modelista/).click(); });
    expect(draft.colaboradores).toHaveLength(4);
    expect(draft.colaboradores.slice(0, 3)).toEqual(original); // as 3 de antes, na mesma ordem, intactas (piloteiros inclusive)
    expect(draft.colaboradores[3]).toMatchObject({ tipo: "modelista", colaborador_id: null, data: null, ordem: 3 });
    expect(draft.colaboradores.map((l) => l.ordem)).toEqual([0, 1, 2, 3]);
    expect(draft.colaboradores[3].id).toBeTruthy();
    expect(new Set(draft.colaboradores.map((l) => l.id)).size).toBe(4); // id temporário único
    await rerender();
    expect(texto()).toContain("Modelista 2");
  });

  it("'Remover' tira SÓ aquela linha (pelo id): renumera as modelistas e não toca nas outras linhas; `ordem` reindexada", async () => {
    const { rerender } = await montar({ colaboradores: [L("m1", "modelista", "c-ana", null, 0), L("p1", "piloteiro", "c-bia", "2026-12-20", 1), L("m2", "modelista", null, null, 2)] });
    await act(async () => { botao(/Remover Modelista 1/).click(); });
    expect(draft.colaboradores.map((l) => l.id)).toEqual(["p1", "m2"]);
    expect(draft.colaboradores.map((l) => l.ordem)).toEqual([0, 1]);
    expect(draft.colaboradores[0]).toMatchObject({ tipo: "piloteiro", colaborador_id: "c-bia", data: "2026-12-20" });
    await rerender();
    expect(texto()).toContain("Modelista 1"); // a antiga "Modelista 2" renumera para 1
    expect(texto()).not.toContain("Modelista 2");
  });

  it("linha em conflito (merge por linha) ganha `data-conflito=\"true\"` e a borda âmbar; as outras não", async () => {
    await montar({ colaboradores: [L("m1", "modelista", "c-ana"), L("m2", "modelista")], linhasEmConflito: new Set(["m2"]) });
    const m1 = el.querySelector('[data-colab-path="colaboradores:m1"]') as HTMLElement;
    const m2 = el.querySelector('[data-colab-path="colaboradores:m2"]') as HTMLElement;
    expect(m2.getAttribute("data-conflito")).toBe("true");
    expect(m2.className).toContain("border-amber-400");
    expect(m1.getAttribute("data-conflito")).toBeNull();
    expect(m1.className).not.toContain("border-amber-400");
  });
});

describe("ModelistaSecao — o campo Molde (texto livre, `modelos.molde`)", () => {
  it("o Input Molde tem o rótulo 'Molde', `data-colab-path=\"molde\"` (presença) e mostra `draft.molde`", async () => {
    await montar({ molde: "M-1" });
    const input = campoMolde()!;
    expect(input).not.toBeNull();
    expect(input.tagName).toBe("INPUT");
    expect(input.value).toBe("M-1");
    expect(Array.from(el.querySelectorAll("label")).some((l) => l.textContent === "Molde")).toBe(true);
  });

  it("digitar grava em `draft.molde` (texto cru; o aparo é do Salvar)", async () => {
    await montar();
    const input = campoMolde()!;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { setter.call(input, " M-7 "); input.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(draft.molde).toBe(" M-7 ");
  });

  it("o Molde fica DEPOIS da lista de modelistas (no fim da seção)", async () => {
    await montar({ colaboradores: [L("m1", "modelista", "c-ana")] });
    const h = Array.from(el.querySelectorAll("[data-colab-path]")).map((n) => n.getAttribute("data-colab-path"));
    expect(h.indexOf("molde")).toBeGreaterThan(h.indexOf("colaboradores:m1:colaborador_id"));
  });
});

describe("ModelistaSecao — trava (a MESMA do Desenvolvimento: `bloqueado` = devBloqueado)", () => {
  it("bloqueado: o Select do Radix (que ignora o fieldset), 'Adicionar modelista', 'Remover' e o Molde ficam desabilitados", async () => {
    await montar({ colaboradores: [L("m1", "modelista", "c-ana")], molde: "M-1", bloqueado: true });
    const gatilhos = Array.from(el.querySelectorAll('button[role="combobox"]'));
    expect(gatilhos.length).toBe(1);
    for (const g of gatilhos) expect((g as HTMLButtonElement).disabled).toBe(true);
    expect((botao(/Adicionar modelista/) as HTMLButtonElement).disabled).toBe(true);
    expect((botao(/Remover Modelista 1/) as HTMLButtonElement).disabled).toBe(true);
    expect(campoMolde()!.disabled).toBe(true);
  });

  it("liberado: nada desabilitado", async () => {
    await montar({ colaboradores: [L("m1", "modelista", "c-ana")], molde: "M-1", bloqueado: false });
    for (const g of Array.from(el.querySelectorAll('button[role="combobox"]'))) expect((g as HTMLButtonElement).disabled).toBe(false);
    expect((botao(/Adicionar modelista/) as HTMLButtonElement).disabled).toBe(false);
    expect(campoMolde()!.disabled).toBe(false);
  });
});

describe("ModelistaSecao (fonte) — todo FieldSelect trava com `disabled={bloqueado}` e a tela cabe em 1 coluna no celular", () => {
  const src = ler("src/components/planejamento/planejamento-detail/ficha/secoes/ModelistaSecao.tsx");
  const usos = Array.from(src.matchAll(/<FieldSelect[\s\S]*?\/>/g)).map((m) => m[0]);
  it("achou o FieldSelect e ele recebe `disabled={bloqueado…}`", () => {
    expect(usos.length).toBeGreaterThanOrEqual(1);
    for (const u of usos) expect(u).toMatch(/disabled=\{bloqueado[\s}|]/);
  });
  it("a grade é 1 coluna no celular (`grid-cols-1`), sem largura fixa", () => {
    expect(src).toContain("grid-cols-1");
  });
});

describe("PlanejamentoDetail (fonte) — a seção Modelista entra logo depois de Desenvolvimento, com a mesma visibilidade e a mesma trava da Equipe", () => {
  const src = ler("src/components/planejamento/PlanejamentoDetail.tsx");

  it("`vis.modelista` = Desenvolvimento visível E o bloco de equipe visível (`equipeVisivel(campoVisivelDev)`; revenda segue a chave `equipe`)", () => {
    expect(src).toMatch(/\n\s*modelista:\s*[^\n]*visDesenvolvimento[^\n]*equipeVisivel\(campoVisivelDev\)/);
    expect(src).toMatch(/\n\s*desenvolvimento:\s*visDesenvolvimento,/);
    expect(src).toMatch(/const visDesenvolvimento = isEdit && podeVerDev && secFicha\.equipe;/);
  });

  it("a seção id=\"modelista\" vem DEPOIS da \"desenvolvimento\" e ANTES da \"codigos\"", () => {
    const iDev = src.indexOf('<Secao id="desenvolvimento"');
    const iMod = src.indexOf('<Secao id="modelista"');
    const iCod = src.indexOf('<Secao id="codigos"');
    expect(iDev).toBeGreaterThan(-1);
    expect(iMod).toBeGreaterThan(iDev);
    expect(iCod).toBeGreaterThan(iMod);
  });

  it("a seção Modelista: título, número e selo próprios, recolhida, com o aviso de trava e DENTRO de <fieldset disabled={devBloqueado}>", () => {
    const ini = src.indexOf('<Secao id="modelista"');
    const fim = src.indexOf("</Secao>", ini);
    const bloco = src.slice(ini, fim);
    expect(bloco).toContain('titulo="Modelista"');
    expect(bloco).toContain("numero={numeros.modelista}");
    expect(bloco).toContain('selo={seloDe("modelista")}');
    expect(bloco).toContain("defaultOpen={false}");
    expect(bloco).toContain("<AvisoCamposDev motivo={motivoTravaDev} />");
    const iFs = bloco.indexOf("<fieldset disabled={devBloqueado}");
    const iSec = bloco.indexOf("<ModelistaSecao");
    expect(iFs).toBeGreaterThan(-1);
    expect(iSec).toBeGreaterThan(iFs);
    expect(bloco).toContain("bloqueado={devBloqueado}");
    expect(bloco).toContain("linhasEmConflito=");
  });

  it("as entradas do selo: modelistaCompleto = alguma modelista COM pessoa; modelistaVazia = nenhuma linha modelista e Molde vazio; desenvolvimentoVazia ignora as linhas de modelista", () => {
    expect(src).toMatch(/modelistaCompleto:\s*equipeTemPessoa\(draft\.colaboradores,\s*TIPO_MODELISTA\)/);
    expect(src).toMatch(/modelistaVazia:\s*!\(draft\.colaboradores \?\? \[\]\)\.some\(ehLinhaModelista\)\s*&&\s*!\(draft\.molde \?\? ""\)\.trim\(\)/);
    expect(src).toMatch(/desenvolvimentoVazia:\s*equipeVazia\(\(draft\.colaboradores \?\? \[\]\)\.filter\(\(l\) => !ehLinhaModelista\(l\)\)\)/);
  });
});
