// @vitest-environment happy-dom
// Importar — Fase B, Task 4: expandir a linha da análise e ver a comparação ANTES → DEPOIS (render real, react-dom + happy-dom).
//   • `ComparacaoItem` isolado: lista só os alterados (`atual → novo`), os não-alteráveis separados/discretos, "Nenhuma alteração", "—" p/ vazio.
//   • `TabelaAnalise`: item que casa (decisão `complementar` + alvo com `atual`) ganha o controle de expandir (aria-expanded); novo/parecido/
//     pular/pendente não têm; clicar mostra/esconde a comparação.
import { describe, it, expect, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { agregar, assinaturaVariante } from "@/lib/import/aggregate";
import { atualDoProduto, type CardAtualRow, type ProdutoAtualRow } from "@/lib/import/atual-produto";
import { produtoDescriptor } from "@/lib/import/entities/produto.descriptor";
import { tecidoDescriptor } from "@/lib/import/entities/tecido.descriptor";
import { ComparacaoItem, diffDaEntidade, resumoDoDiff } from "@/components/importar/ComparacaoItem";
import { TabelaAnalise } from "@/components/importar/TabelaAnalise";
import { RelatorioImportacao } from "@/components/importar/RelatorioImportacao";
import type { DiffCampo, EntidadeAgregada, ImportReportItem, ItemCitado, LookupMaps, RawRow, ShootingPorCor } from "@/lib/import/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});
function montar(el: ReturnType<typeof createElement>): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(el));
  return host;
}

// ── ComparacaoItem isolado ────────────────────────────────────────────────────────────────────────────────────────────
const DOIS_ALTERADOS: DiffCampo[] = [
  { campo: "preco_varejo", rotulo: "Preço de venda", de: "150,00", para: "199,90", alteravel: true },
  { campo: "ncm", rotulo: "NCM", de: null, para: "6109.10.00", alteravel: true },
  { campo: "Estoque", rotulo: "Estoque", de: null, para: "12", alteravel: false },
];

describe("ComparacaoItem — o diff renderizado", () => {
  it("lista os 2 campos alterados (atual → novo) e o não-alterável em separado", () => {
    const el = montar(createElement(ComparacaoItem, { diff: DOIS_ALTERADOS }));
    const itens = [...el.querySelectorAll("[data-alteraveis] li")];
    expect(itens.map((li) => li.getAttribute("data-campo"))).toEqual(["preco_varejo", "ncm"]);
    const preco = el.querySelector('[data-campo="preco_varejo"]')!;
    expect(preco.querySelector("[data-de]")!.textContent).toBe("150,00");
    expect(preco.querySelector("[data-para]")!.textContent).toBe("199,90");
    expect(preco.textContent).toContain("→");
    // não-alterável fora da lista dos alterados, em bloco discreto
    expect(el.querySelector("[data-alteraveis] [data-campo-fixo]")).toBeNull();
    const fixos = el.querySelector("[data-nao-alteraveis]")!;
    expect(fixos.textContent).toContain("Não alterável pelo Importar");
    expect(fixos.querySelector('[data-campo-fixo="Estoque"]')!.textContent).toContain("12");
    expect(el.querySelector("[data-sem-alteracao]")).toBeNull();
  });

  it("valor atual vazio (null) aparece como '—', nunca 'null'", () => {
    const el = montar(createElement(ComparacaoItem, { diff: DOIS_ALTERADOS }));
    expect(el.querySelector('[data-campo="ncm"] [data-de]')!.textContent).toBe("—");
    expect(el.textContent).not.toContain("null");
  });

  it("semAlteracao → 'Nenhuma alteração' (e os não-alteráveis continuam visíveis, separados)", () => {
    const so: DiffCampo[] = [{ campo: "Estoque", rotulo: "Estoque", de: null, para: "12", alteravel: false }];
    const el = montar(createElement(ComparacaoItem, { diff: so }));
    expect(el.querySelector("[data-sem-alteracao]")!.textContent).toBe("Nenhuma alteração");
    expect(el.querySelector("[data-alteraveis]")).toBeNull();
    expect(el.querySelector("[data-nao-alteraveis]")).not.toBeNull();
  });

  it("diff vazio → 'Nenhuma alteração' e sem bloco de não-alteráveis", () => {
    const el = montar(createElement(ComparacaoItem, { diff: [] }));
    expect(el.textContent).toContain("Nenhuma alteração");
    expect(el.querySelector("[data-nao-alteraveis]")).toBeNull();
  });

  it("resumoDoDiff conta só os alteráveis", () => {
    expect(resumoDoDiff(DOIS_ALTERADOS)).toBe("2 alterações");
    expect(resumoDoDiff(DOIS_ALTERADOS.slice(0, 1))).toBe("1 alteração");
    expect(resumoDoDiff(DOIS_ALTERADOS.slice(2))).toBe("sem mudança");
  });
});

// ── TabelaAnalise: o controle de expandir ─────────────────────────────────────────────────────────────────────────────
const maps: LookupMaps = {
  grupos: new Map([["roupas", "grp-roupas"]]), categorias: new Map([["camisa", "cat-camisa"]]),
  sub1: new Map(), sub2: new Map(), colecoes: new Map(), linhas: new Map(),
  categorias_tecido: new Map(), materiais_aviamento: new Map(),
  cores: new Map([["azul", "cor-azul"]]), apelidos: new Map(),
  fornecedores: new Map(), representantes: new Map(), tamanhos: new Map(),
  keywords_padrao: new Map(),
};
const PROD: ProdutoAtualRow = {
  id: "pa1", nome: "Vestido Suelen", modelo_id: "m1", tenant_id: "t1", empresa_id: null, empresas: null,
  ref_fornecedor: null, grupo_id: "grp-roupas", categoria_id: "cat-camisa", subcategoria1_id: null, subcategoria2_id: null,
  colecao_id: null, subcolecao: null, composicao: null, linha_id: null, categoria_tecido_id: null, material_aviamento_id: null, tamanho_tipo: "letra",
};
const CARD: CardAtualRow = { id: "m1", tenant_id: "t1", nome: "Vestido Suelen", titulo_pagina: null, preco_anterior: null, keywords: null, preco_venda: 150 };
const alvo = (): ItemCitado => ({
  id: "pa1", rotulo: "Vestido Suelen", nome: "Vestido Suelen", porQuais: ["ref"],
  atual: atualDoProduto(PROD, CARD, undefined, null, (_c, id) => id),
});

const linha = (over: Record<string, string> = {}): RawRow =>
  ({ __linha: 2, tipo: "revenda", nome: "Vestido Suelen", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul", preco_varejo: "199,90", ...over }) as RawRow;
const ent = (patch: Partial<EntidadeAgregada> = {}): EntidadeAgregada => ({
  ...agregar(produtoDescriptor, [linha()], maps).entidades[0],
  ...patch,
});
const props = (entidades: EntidadeAgregada[], descriptor: any = produtoDescriptor) => ({
  descriptor, entidades, opcoes: {}, arquivos: [] as File[], onPatch: () => {}, onCadastrar: () => {},
  fotosManuais: new Map<string, File>(), onTrocarFoto: () => {},
});
const botao = (el: HTMLElement) => el.querySelector<HTMLButtonElement>("[data-expandir-comparacao]");
const clicar = (b: HTMLElement) => act(() => { b.dispatchEvent(new MouseEvent("click", { bubbles: true })); });

describe("TabelaAnalise — expandir a comparação do item que casa", () => {
  it("item com alvo: botão de expandir fecha por padrão; clicar mostra o diff atual → novo, clicar de novo esconde", () => {
    const e = ent({ decisao: { tipo: "complementar", alvoId: "pa1" }, itensCitados: [alvo()] });
    const el = montar(createElement(TabelaAnalise, props([e])));
    const b = botao(el)!;
    expect(b).not.toBeNull();
    expect(b.getAttribute("aria-expanded")).toBe("false");
    // fechado: nada a controlar (o elemento nem existe) → sem aria-controls.
    expect(b.getAttribute("aria-controls")).toBeNull();
    // id HTML válido: a chave é normalizeCat (minúsculo COM espaços) e o id sai sem espaço.
    const idEsperado = `comparacao-${e.chave.replace(/[^a-z0-9_-]+/gi, "-")}`;
    expect(idEsperado).not.toMatch(/\s/);
    expect(el.querySelector("[data-comparacao]")).toBeNull();

    clicar(b);
    expect(botao(el)!.getAttribute("aria-expanded")).toBe("true");
    const comp = el.querySelector("[data-comparacao]")!;
    expect(comp.id).toBe(idEsperado);
    expect(botao(el)!.getAttribute("aria-controls")).toBe(idEsperado);
    expect(el.querySelector(`#${CSS.escape(idEsperado)}`)).toBe(comp);
    const preco = comp.querySelector('[data-campo="preco_varejo"]')!;
    expect(preco.querySelector("[data-de]")!.textContent).toBe("150,00");
    expect(preco.querySelector("[data-para]")!.textContent).toBe("199,90");

    clicar(botao(el)!);
    expect(botao(el)!.getAttribute("aria-expanded")).toBe("false");
    expect(el.querySelector("[data-comparacao]")).toBeNull();
  });

  it("o texto do botão traz o resumo (N alterações / sem mudança)", () => {
    const comMudanca = ent({ decisao: { tipo: "complementar", alvoId: "pa1" }, itensCitados: [alvo()] });
    const el = montar(createElement(TabelaAnalise, props([comMudanca])));
    expect(botao(el)!.textContent).toMatch(/alteraç/);
  });

  it("planilha igual ao cadastro → 'sem mudança' no botão e 'Nenhuma alteração' ao expandir", () => {
    const igual = ent({ decisao: { tipo: "complementar", alvoId: "pa1" }, itensCitados: [alvo()] });
    igual.cabecalho = { ...igual.cabecalho, preco_varejo: 150 };
    const el = montar(createElement(TabelaAnalise, props([igual])));
    expect(diffDaEntidade(igual, produtoDescriptor)!.some((d) => d.alteravel && d.campo === "preco_varejo")).toBe(false);
    expect(botao(el)!.textContent).toContain("sem mudança");
    clicar(botao(el)!);
    expect(el.querySelector("[data-sem-alteracao]")!.textContent).toBe("Nenhuma alteração");
  });

  it("sem alvo = sem botão: decisão criar / criar_novo / pular / pendente, ou alvo ausente nos itens citados", () => {
    const base = [alvo()];
    const casos: EntidadeAgregada[] = [
      ent({ decisao: { tipo: "criar" }, itensCitados: base }),
      ent({ decisao: { tipo: "criar_novo" }, itensCitados: base }),
      ent({ decisao: { tipo: "pular" }, itensCitados: base }),
      ent({ decisao: { tipo: "pendente", motivo: "escolha" }, itensCitados: base }),
      ent({ decisao: { tipo: "complementar", alvoId: "outro" }, itensCitados: base }),
      ent({ itensCitados: [] }),
    ];
    for (const c of casos) {
      const el = montar(createElement(TabelaAnalise, props([c])));
      expect(botao(el)).toBeNull();
      act(() => root!.unmount()); host!.remove(); root = null; host = null;
    }
  });

  it("alvo sem `atual` (análise não trouxe o cadastro) = sem botão (nunca 'Nenhuma alteração' falso)", () => {
    const semAtual: ItemCitado = { id: "pa1", rotulo: "X", nome: "X", porQuais: ["ref"] };
    const e = ent({ decisao: { tipo: "complementar", alvoId: "pa1" }, itensCitados: [semAtual] });
    const el = montar(createElement(TabelaAnalise, props([e])));
    expect(botao(el)).toBeNull();
  });

  it("tipo que não compara (sem `comparar` no descritor, ex.: tecido) = sem botão", () => {
    expect(tecidoDescriptor.comparar).toBeUndefined();
    const e = ent({ decisao: { tipo: "complementar", alvoId: "pa1" }, itensCitados: [alvo()] });
    const el = montar(createElement(TabelaAnalise, props([e], tecidoDescriptor)));
    expect(botao(el)).toBeNull();
  });
});


// ── Fase C, Task 4: shooting por cor na comparação e no relato ────────────────────────────────────────────────────────
const SH: ShootingPorCor = { "azul::": { rotulo: "Azul", foto: true, data: "2026-12-05" } };
const entComShooting = (shootingAtual: ItemCitado["shootingAtual"]): EntidadeAgregada => {
  const e = ent({ decisao: { tipo: "complementar", alvoId: "pa1" } });
  e.linhas = e.linhas?.map((l) => ({ ...l, _shootingImport: SH }));
  const a = alvo();
  a.ordemPorSig = { [assinaturaVariante(e.variantes[0] as Record<string, unknown>)]: 3 };
  a.shootingAtual = shootingAtual;
  e.itensCitados = [a];
  return e;
};

describe("Fase C — shooting por cor na comparação", () => {
  it("com CQ: 'Shooting (Azul): Não → Sim' e 'Data de shooting (Azul): — → 05/12/2026' no bloco ALTERÁVEL", () => {
    const e = entComShooting({ 3: { foto: false, data: null } });
    const diff = diffDaEntidade(e, produtoDescriptor)!;
    expect(resumoDoDiff(diff)).toMatch(/alteraç/);
    const el = montar(createElement(ComparacaoItem, { diff }));
    const foto = el.querySelector('[data-alteraveis] [data-campo="shooting_foto:azul::"]')!;
    expect(foto.querySelector("span")!.textContent).toBe("Shooting (Azul):");
    expect(foto.querySelector("[data-de]")!.textContent).toBe("Não");
    expect(foto.querySelector("[data-para]")!.textContent).toBe("Sim");
    const data = el.querySelector('[data-alteraveis] [data-campo="shooting_data:azul::"]')!;
    expect(data.querySelector("[data-de]")!.textContent).toBe("—");
    expect(data.querySelector("[data-para]")!.textContent).toBe("05/12/2026");
    expect(el.querySelector("[data-nao-alteraveis]")).toBeNull();
  });

  it("sem CQ: o shooting vai p/ 'Não alterável pelo Importar' com o motivo, nunca entre os alteráveis", () => {
    const e = entComShooting(null);
    const diff = diffDaEntidade(e, produtoDescriptor)!;
    expect(diff.filter((d) => d.campo.startsWith("shooting_")).every((d) => !d.alteravel)).toBe(true);
    const el = montar(createElement(ComparacaoItem, { diff }));
    expect(el.querySelector('[data-alteraveis] [data-campo^="shooting_"]')).toBeNull();
    const fixo = el.querySelector('[data-nao-alteraveis] [data-campo-fixo="shooting_foto:azul::"]')!;
    expect(fixo.textContent).toContain("Shooting (Azul)");
    expect(fixo.querySelector("[data-motivo]")!.textContent).toContain("sem Controle de Qualidade");
    expect(el.querySelector('[data-nao-alteraveis] [data-campo-fixo="shooting_data:azul::"] [data-motivo]')).not.toBeNull();
  });

  it("shooting igual ao atual não entra no diff", () => {
    const e = entComShooting({ 3: { foto: true, data: "2026-12-05" } });
    expect(diffDaEntidade(e, produtoDescriptor)!.some((d) => d.campo.startsWith("shooting_"))).toBe(false);
  });
});

describe("Fase C — aviso do shooting no relato final", () => {
  const item = (over: Partial<ImportReportItem>): ImportReportItem => ({ chave: "k", tipo: "produto", nome: "Vestido Suelen", status: "complementado", alvoId: "pa1", ...over });

  it("avisoShooting aparece (âmbar, não é erro) e o item segue 'gravado/complementado'", () => {
    const el = montar(createElement(RelatorioImportacao, { itens: [item({ avisoShooting: "shooting ignorado: sem Controle de Qualidade" })] }));
    const linha = el.querySelector("[data-relatorio]")!;
    expect(linha.getAttribute("data-relatorio")).toBe("gravado");
    expect(linha.textContent).toContain("complementado");
    expect(linha.querySelector("[data-aviso-shooting]")!.textContent).toBe("shooting ignorado: sem Controle de Qualidade");
    expect(linha.querySelector("[data-aviso-shooting]")!.className).not.toContain("destructive");
  });

  it("shootingCores > 0 sem aviso: 'shooting: N cores' discreto; sem nada, nenhuma linha extra", () => {
    const el = montar(createElement(RelatorioImportacao, { itens: [item({ shootingCores: 2 }), item({ chave: "k2" })] }));
    const [a, b] = [...el.querySelectorAll("[data-relatorio]")];
    expect(a.querySelector("[data-shooting-cores]")!.textContent).toBe("shooting: 2 cores");
    expect(a.querySelector("[data-aviso-shooting]")).toBeNull();
    expect(b.querySelector("[data-shooting-cores]")).toBeNull();
    expect(b.querySelector("[data-aviso-shooting]")).toBeNull();
  });
});

describe("Fase C — a planilha dos itens de fora NÃO recebe o shooting ignorado", () => {
  it("item gravado com avisoShooting não entra (o produto gravou; o aviso fica só no relato)", async () => {
    const { montarPlanilhaFora } = await import("@/lib/import/fora");
    const e = ent({ decisao: { tipo: "complementar", alvoId: "pa1" } });
    const it: ImportReportItem = { chave: e.chave, tipo: "produto", nome: "Vestido Suelen", status: "complementado", alvoId: "pa1", avisoShooting: "shooting ignorado: sem Controle de Qualidade" };
    const r = montarPlanilhaFora({ porTipo: [{ descritor: produtoDescriptor, entidades: [e], resultado: [it], opcoes: {} } as any], tiposIgnorados: [] });
    expect(r.total).toBe(0);
    expect(r.abas).toEqual([]);
  });
});
