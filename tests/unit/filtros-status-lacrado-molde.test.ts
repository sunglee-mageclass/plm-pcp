// Filtros Status / Lacrado / Molde no Planejamento e no Desenvolvimento (dez/2026, Task 4 da frente status-lacrado-modelista-molde).
// Parte 1: regra PURA (`@/lib/filtros-status-lacrado-molde`). Parte 2: asserções de FONTE sobre as 2 rotas (a página inteira é pesada demais para
// montar num teste de unidade — mesmo recurso de `fechamento-filtro.test.ts`/`produto-grade-toggle.test.ts`): falham se a fiação for apagada.
// Desenho: docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md (decisão 6).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { STATUS_OPTS } from "@/components/planejamento/modelo-shared";
import { OPCOES_LACRADO, chaveLacrado, opcoesMolde, passaStatusLacradoMolde } from "@/lib/filtros-status-lacrado-molde";

const f = (o: Partial<{ status: string[]; lacrado: string[]; molde: string[] }>) => ({ status: [], lacrado: [], molde: [], ...o });

describe("opcoesMolde / OPCOES_LACRADO / chaveLacrado", () => {
  it("opcoesMolde: valores aparados, distintos, sem vazio, ordenados (pt-BR)", () => {
    expect(opcoesMolde([{ molde: " B-2 " }, { molde: "A-1" }, { molde: "" }, { molde: "   " }, { molde: null }, { molde: "A-1" }]))
      .toEqual([{ id: "A-1", nome: "A-1" }, { id: "B-2", nome: "B-2" }]);
  });
  it("opcoesMolde: sem cards / sem a chave = lista vazia; ordem pt-BR (acento e maiúscula não bagunçam)", () => {
    expect(opcoesMolde([])).toEqual([]);
    expect(opcoesMolde([{}, { molde: undefined }])).toEqual([]);
    expect(opcoesMolde([{ molde: "Zeta" }, { molde: "álamo" }, { molde: "Beta" }]).map((o) => o.id)).toEqual(["álamo", "Beta", "Zeta"]);
  });
  it("OPCOES_LACRADO = Sim / Não, nessa ordem", () => {
    expect(OPCOES_LACRADO).toEqual([{ id: "sim", nome: "Sim" }, { id: "nao", nome: "Não" }]);
  });
  it("chaveLacrado: só true é 'sim'; false/null/undefined = 'nao'", () => {
    expect(chaveLacrado(true)).toBe("sim");
    expect(chaveLacrado(false)).toBe("nao");
    expect(chaveLacrado(null)).toBe("nao");
    expect(chaveLacrado(undefined)).toBe("nao");
  });
});

describe("passaStatusLacradoMolde", () => {
  it("status: o card com status NULL (ou vazio/só espaço) conta como 'Em planejamento', como a tela o mostra", () => {
    expect(passaStatusLacradoMolde({ status_planejamento: null }, f({ status: ["em_planejamento"] }))).toBe(true);
    expect(passaStatusLacradoMolde({}, f({ status: ["em_planejamento"] }))).toBe(true);
    expect(passaStatusLacradoMolde({ status_planejamento: "   " }, f({ status: ["em_planejamento"] }))).toBe(true);
    expect(passaStatusLacradoMolde({ status_planejamento: null }, f({ status: ["planejado"] }))).toBe(false);
  });
  it("status: compara pelo valor efetivo (aparado); vários marcados = OU", () => {
    expect(passaStatusLacradoMolde({ status_planejamento: "aprovado" }, f({ status: ["planejado"] }))).toBe(false);
    expect(passaStatusLacradoMolde({ status_planejamento: " aprovado " }, f({ status: ["aprovado"] }))).toBe(true);
    expect(passaStatusLacradoMolde({ status_planejamento: "reprovado" }, f({ status: ["planejado", "reprovado"] }))).toBe(true);
  });
  it("lacrado: sim/nao; NULL conta como Não", () => {
    expect(passaStatusLacradoMolde({ lacrado: true }, f({ lacrado: ["sim"] }))).toBe(true);
    expect(passaStatusLacradoMolde({ lacrado: false }, f({ lacrado: ["sim"] }))).toBe(false);
    expect(passaStatusLacradoMolde({ lacrado: null }, f({ lacrado: ["nao"] }))).toBe(true);
    expect(passaStatusLacradoMolde({}, f({ lacrado: ["nao"] }))).toBe(true);
    expect(passaStatusLacradoMolde({ lacrado: true }, f({ lacrado: ["sim", "nao"] }))).toBe(true);
  });
  it("molde: compara o valor APARADO; card sem Molde (null, vazio, só espaço) nunca passa num filtro de Molde não vazio", () => {
    expect(passaStatusLacradoMolde({ molde: " A-1 " }, f({ molde: ["A-1"] }))).toBe(true);
    expect(passaStatusLacradoMolde({ molde: "B-2" }, f({ molde: ["A-1"] }))).toBe(false);
    expect(passaStatusLacradoMolde({ molde: null }, f({ molde: ["A-1"] }))).toBe(false);
    expect(passaStatusLacradoMolde({}, f({ molde: ["A-1"] }))).toBe(false);
    expect(passaStatusLacradoMolde({ molde: "" }, f({ molde: ["A-1"] }))).toBe(false);
    expect(passaStatusLacradoMolde({ molde: "   " }, f({ molde: ["A-1", ""] }))).toBe(false);
  });
  it("listas vazias não filtram nada; os 3 filtros se somam (E)", () => {
    expect(passaStatusLacradoMolde({}, f({}))).toBe(true);
    expect(passaStatusLacradoMolde({ status_planejamento: "reprovado", lacrado: true, molde: "X" }, f({}))).toBe(true);
    const card = { status_planejamento: "aprovado", lacrado: true, molde: "A-1" };
    expect(passaStatusLacradoMolde(card, f({ status: ["aprovado"], lacrado: ["sim"], molde: ["A-1"] }))).toBe(true);
    expect(passaStatusLacradoMolde(card, f({ status: ["aprovado"], lacrado: ["nao"], molde: ["A-1"] }))).toBe(false);
    expect(passaStatusLacradoMolde(card, f({ status: ["planejado"], lacrado: ["sim"], molde: ["A-1"] }))).toBe(false);
    expect(passaStatusLacradoMolde(card, f({ status: ["aprovado"], lacrado: ["sim"], molde: ["B-2"] }))).toBe(false);
  });
});

/** Tudo entre `ini` e a 1ª ocorrência de `fim` depois dele (recorte de um bloco da fonte). */
function trecho(fonte: string, ini: string, fim: string): string {
  const a = fonte.indexOf(ini);
  expect(a, `âncora "${ini}" não achada`).toBeGreaterThanOrEqual(0);
  const b = fonte.indexOf(fim, a + ini.length);
  expect(b, `âncora "${fim}" não achada depois de "${ini}"`).toBeGreaterThan(a);
  return fonte.slice(a, b);
}

describe("fiação na lista do Planejamento (âncoras de fonte)", () => {
  const fonte = readFileSync("src/routes/_authenticated/criacao.planejamento.tsx", "utf8");

  it("o select ganha `lacrado, molde` DEPOIS de status_planejamento, sem tocar a sequência que o produto-grade-toggle proíbe", () => {
    expect(fonte).toMatch(/\.select\("[^"]*status_planejamento, lacrado, molde, fotos_modelo/);
    expect(fonte).not.toContain("subcategoria2_id, status_planejamento, fotos_modelo");
  });

  it("2 filtros novos persistidos por rótulo (Lacrado e Molde), junto do 'Status' que já existia", () => {
    expect(fonte).toContain('useFilterState("planejamento", "Status", [])');
    expect(fonte).toContain('useFilterState("planejamento", "Lacrado", [])');
    expect(fonte).toContain('useFilterState("planejamento", "Molde", [])');
  });

  it("o filtro usa passaStatusLacradoMolde (NULL = Em planejamento) e o predicado antigo, que perdia o card sem status, saiu", () => {
    expect(fonte).toContain("passaStatusLacradoMolde(m, { status: fStatus, lacrado: fLacrado, molde: fMolde })");
    expect(fonte).not.toContain('fStatus.includes(m.status_planejamento ?? "")');
  });

  it("FilterButton: Lacrado e Molde logo depois de Status, cada onChange pela guarda, opções da lib", () => {
    const bloco = trecho(fonte, '<FilterButton\n            screen="planejamento"', "/>");
    const rotulos = [...bloco.matchAll(/label: ("[^"]+"|fl\("[^"]+"\))/g)].map((m) => m[1]);
    const i = rotulos.indexOf('"Status"');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(rotulos.slice(i, i + 3)).toEqual(['"Status"', '"Lacrado"', '"Molde"']);
    expect(bloco).toContain('{ label: "Lacrado", value: fLacrado, onChange: guarda.proteger(setFLacrado), options: OPCOES_LACRADO }');
    expect(bloco).toContain('{ label: "Molde", value: fMolde, onChange: guarda.proteger(setFMolde), options: opcoesMolde(modelos) }');
  });

  it("o tipo do card traz lacrado e molde", () => {
    const tipo = trecho(fonte, "type Modelo = {", "\n};");
    expect(tipo).toMatch(/lacrado: boolean \| null;/);
    expect(tipo).toMatch(/molde\??: string \| null;/);
  });
});

describe("fiação no quadro do Desenvolvimento (âncoras de fonte)", () => {
  const fonte = readFileSync("src/routes/_authenticated/criacao.desenvolvimento.tsx", "utf8");

  it("o select de modelos-desenvolvimento traz status_planejamento, lacrado e molde", () => {
    const sel = fonte.match(/\.select\("([^"]*)"\)\s*\.eq\("ordem_criacao_enviada", true\)/)?.[1] ?? "";
    expect(sel).not.toBe("");
    for (const col of ["status_planejamento", "lacrado", "molde"]) expect(sel, col).toMatch(new RegExp(`(^|, )${col}(,|$)`));
  });

  it("filtro novo 'Status (Planejamento)' (o 'Status' desta tela é a coluna do KANBAN e continua), Lacrado e Molde", () => {
    expect(fonte).toContain('useFilterState("desenvolvimento", "Status (Planejamento)", [])');
    expect(fonte).toContain('useFilterState("desenvolvimento", "Lacrado", [])');
    expect(fonte).toContain('useFilterState("desenvolvimento", "Molde", [])');
    expect(fonte).toContain('useFilterState("desenvolvimento", "Status", [])'); // o do kanban, intacto
    expect(fonte).toContain('{ label: "Status", value: fStatus, onChange: setFStatus, options: statusKanban.map(');
  });

  it("o quadro filtra por passaStatusLacradoMolde com os 3 estados novos (o card sem status entra em Em planejamento)", () => {
    expect(fonte).toContain("passaStatusLacradoMolde(m, { status: fStatusPlan, lacrado: fLacrado, molde: fMolde })");
  });

  it("FilterButton: os 3 novos logo depois de 'Explosão'; opções STATUS_OPTS / OPCOES_LACRADO / opcoesMolde", () => {
    const bloco = trecho(fonte, '<FilterButton\n            screen="desenvolvimento"', "/>");
    const rotulos = [...bloco.matchAll(/label: ("[^"]+")/g)].map((m) => m[1]);
    const i = rotulos.indexOf('"Explosão"');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(rotulos.slice(i, i + 4)).toEqual(['"Explosão"', '"Status (Planejamento)"', '"Lacrado"', '"Molde"']);
    expect(bloco).toContain('label: "Status (Planejamento)", value: fStatusPlan, onChange: setFStatusPlan, options: STATUS_OPTS.map((s) => ({ id: s.value, nome: s.label }))');
    expect(bloco).toContain('{ label: "Lacrado", value: fLacrado, onChange: setFLacrado, options: OPCOES_LACRADO }');
    expect(bloco).toContain('{ label: "Molde", value: fMolde, onChange: setFMolde, options: opcoesMolde(modelos) }');
  });

  it("o tipo do card traz status_planejamento, lacrado e molde; o filtro 'Modelista' antigo não foi mexido", () => {
    const tipo = trecho(fonte, "type Modelo = {", "\n};");
    expect(tipo).toMatch(/status_planejamento: string \| null;/);
    expect(tipo).toMatch(/lacrado: boolean \| null;/);
    expect(tipo).toMatch(/molde: string \| null;/);
    expect(fonte).toContain('useFilterState("desenvolvimento", "Modelista", [])');
    expect(fonte).toContain("fModelista.includes(m.modelista_id ?? \"\")");
  });
});

describe("STATUS_OPTS (a lista das opções do filtro) segue a fonte única", () => {
  it("são os 4 status, na ordem do Select da seção 1", () => {
    expect(STATUS_OPTS.map((s) => s.value)).toEqual(["em_planejamento", "planejado", "aprovado", "reprovado"]);
    expect(STATUS_OPTS.map((s) => s.label)).toEqual(["Em planejamento", "Em desenvolvimento", "Aprovado", "Reprovado"]);
  });
});
