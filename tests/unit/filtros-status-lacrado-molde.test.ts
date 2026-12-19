// Filtros Status / Lacrado / Molde no Planejamento e no Desenvolvimento (dez/2026, Task 4 da frente status-lacrado-modelista-molde).
// Parte 1: regra PURA (`@/lib/filtros-status-lacrado-molde`). Parte 2: asserções de FONTE sobre as 2 rotas (a página inteira é pesada demais para
// montar num teste de unidade — mesmo recurso de `fechamento-filtro.test.ts`/`produto-grade-toggle.test.ts`): falham se a fiação for apagada.
// Desenho: docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md (decisão 6).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { STATUS_OPTS, STATUS_TOM, bordaCardLacrado, statusMeta, statusMetaExibido } from "@/components/planejamento/modelo-shared";
import { OPCOES_LACRADO, OPCOES_STATUS_FILTRO, chaveLacrado, opcoesMolde, passaStatusLacradoMolde } from "@/lib/filtros-status-lacrado-molde";
import { STATUS_EXIBIDO } from "@/lib/status-planejamento";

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
    // card lacrado: o Status que a tela mostra é "Lacrado" (não "Aprovado")
    const card = { status_planejamento: "aprovado", lacrado: true, molde: "A-1" };
    expect(passaStatusLacradoMolde(card, f({ status: ["lacrado"], lacrado: ["sim"], molde: ["A-1"] }))).toBe(true);
    expect(passaStatusLacradoMolde(card, f({ status: ["lacrado"], lacrado: ["nao"], molde: ["A-1"] }))).toBe(false);
    expect(passaStatusLacradoMolde(card, f({ status: ["planejado"], lacrado: ["sim"], molde: ["A-1"] }))).toBe(false);
    expect(passaStatusLacradoMolde(card, f({ status: ["lacrado"], lacrado: ["sim"], molde: ["B-2"] }))).toBe(false);
    // card aberto: segue pelo status gravado
    const aberto = { status_planejamento: "aprovado", lacrado: false, molde: "A-1" };
    expect(passaStatusLacradoMolde(aberto, f({ status: ["aprovado"], lacrado: ["nao"], molde: ["A-1"] }))).toBe(true);
    expect(passaStatusLacradoMolde(aberto, f({ status: ["lacrado"] }))).toBe(false);
  });
});

describe("passaStatusLacradoMolde — o Status filtra pelo valor EXIBIDO (Lacrado derivado do booleano)", () => {
  it("card lacrado com 'planejado' aparece em 'Lacrado' e NÃO em 'Em desenvolvimento'", () => {
    const m = { status_planejamento: "planejado", lacrado: true };
    expect(passaStatusLacradoMolde(m, f({ status: ["lacrado"] }))).toBe(true);
    expect(passaStatusLacradoMolde(m, f({ status: ["planejado"] }))).toBe(false);
    expect(passaStatusLacradoMolde(m, f({ status: ["planejado", "lacrado"] }))).toBe(true); // OU
  });
  it("lacrado + status NULL/vazio: aparece em 'Lacrado', não em 'Em planejamento'", () => {
    for (const status_planejamento of [null, undefined, "", "   "]) {
      const m = { status_planejamento, lacrado: true };
      expect(passaStatusLacradoMolde(m, f({ status: ["lacrado"] })), String(status_planejamento)).toBe(true);
      expect(passaStatusLacradoMolde(m, f({ status: ["em_planejamento"] })), String(status_planejamento)).toBe(false);
    }
  });
  it("lacrado + reprovado: Reprovado vence (aparece em 'Reprovado', não em 'Lacrado'); o filtro Lacrado = Sim continua pegando", () => {
    const m = { status_planejamento: "reprovado", lacrado: true };
    expect(passaStatusLacradoMolde(m, f({ status: ["reprovado"] }))).toBe(true);
    expect(passaStatusLacradoMolde(m, f({ status: ["lacrado"] }))).toBe(false);
    expect(passaStatusLacradoMolde({ status_planejamento: " reprovado ", lacrado: true }, f({ status: ["reprovado"] }))).toBe(true);
    expect(passaStatusLacradoMolde(m, f({ lacrado: ["sim"] }))).toBe(true);
  });
  it("M2: lacrado e reprovado SÓ no kanban (status_desenvolvimento) aparece em 'Reprovado', não em 'Lacrado' nem em 'Aprovado'", () => {
    const m = { status_planejamento: "aprovado", status_desenvolvimento: "reprovado", lacrado: true };
    expect(passaStatusLacradoMolde(m, f({ status: ["reprovado"] }))).toBe(true);
    expect(passaStatusLacradoMolde(m, f({ status: ["lacrado"] }))).toBe(false);
    expect(passaStatusLacradoMolde(m, f({ status: ["aprovado"] }))).toBe(false);
    expect(passaStatusLacradoMolde(m, f({ lacrado: ["sim"] }))).toBe(true); // o lacre permanece
    expect(passaStatusLacradoMolde({ ...m, status_desenvolvimento: " Reprovado " }, f({ status: ["reprovado"] }))).toBe(true);
    expect(passaStatusLacradoMolde({ ...m, status_desenvolvimento: "modelagem" }, f({ status: ["lacrado"] }))).toBe(true); // outra etapa: segue Lacrado
    expect(passaStatusLacradoMolde({ ...m, status_desenvolvimento: null }, f({ status: ["lacrado"] }))).toBe(true);
  });
  it("M2: SEM lacre o kanban reprovado não muda o filtro (igual a hoje: vale o status gravado)", () => {
    for (const lacrado of [false, null, undefined]) {
      const m = { status_planejamento: "aprovado", status_desenvolvimento: "reprovado", lacrado };
      expect(passaStatusLacradoMolde(m, f({ status: ["aprovado"] }))).toBe(true);
      expect(passaStatusLacradoMolde(m, f({ status: ["reprovado"] }))).toBe(false);
    }
  });
  it("card aberto (false/NULL/ausente) nunca aparece em 'Lacrado'; o status gravado segue valendo", () => {
    for (const lacrado of [false, null, undefined]) {
      expect(passaStatusLacradoMolde({ status_planejamento: "planejado", lacrado }, f({ status: ["lacrado"] }))).toBe(false);
      expect(passaStatusLacradoMolde({ status_planejamento: "planejado", lacrado }, f({ status: ["planejado"] }))).toBe(true);
      expect(passaStatusLacradoMolde({ status_planejamento: null, lacrado }, f({ status: ["em_planejamento"] }))).toBe(true);
    }
  });
  it("o filtro Lacrado Sim/Não segue igual (olha o booleano, não o status)", () => {
    expect(passaStatusLacradoMolde({ status_planejamento: "reprovado", lacrado: true }, f({ lacrado: ["sim"] }))).toBe(true);
    expect(passaStatusLacradoMolde({ status_planejamento: "planejado", lacrado: true }, f({ lacrado: ["nao"] }))).toBe(false);
    expect(passaStatusLacradoMolde({ status_planejamento: "planejado", lacrado: null }, f({ lacrado: ["nao"] }))).toBe(true);
  });
});

describe("OPCOES_STATUS_FILTRO — as 5 opções do filtro de Status (Lacrado antes de Reprovado); o Select/BulkEdit seguem com 4", () => {
  it("vem de STATUS_EXIBIDO, nesta ordem e com estes nomes", () => {
    expect(OPCOES_STATUS_FILTRO).toEqual(STATUS_EXIBIDO.map((s) => ({ id: s.value, nome: s.label })));
    expect(OPCOES_STATUS_FILTRO.map((o) => o.id)).toEqual(["em_planejamento", "planejado", "aprovado", "lacrado", "reprovado"]);
    expect(OPCOES_STATUS_FILTRO.map((o) => o.nome)).toEqual(["Em planejamento", "Em desenvolvimento", "Aprovado", "Lacrado", "Reprovado"]);
  });
  it("STATUS_OPTS (Select da seção 1 e BulkEdit) NÃO ganha 'Lacrado': só o botão lacra", () => {
    expect(STATUS_OPTS.map((s) => s.value)).not.toContain("lacrado");
    expect(STATUS_OPTS).toHaveLength(4);
  });
});

describe("selo do card: statusMetaExibido / STATUS_TOM.lacrado (cor própria, coerente com a borda verde)", () => {
  it("lacrado não reprovado: rótulo 'Lacrado', borda verde do lacrado e cor DIFERENTE da do Aprovado", () => {
    const m = statusMetaExibido("planejado", true, null);
    expect(m.value).toBe("lacrado");
    expect(m.label).toBe("Lacrado");
    expect(m.border).toBe(bordaCardLacrado(true, "x")); // a MESMA borda verde do card lacrado, numa só fonte
    expect(m.border).toContain("emerald");
    expect(m.tone).toBe("success"); // verde, como a borda
    expect(m.className).toMatch(/bg-emerald-\d+/); // cheio, para não se confundir com o Aprovado (tom suave)
    expect(m.className).toMatch(/text-white/);
    expect(statusMetaExibido("aprovado", false, null).className ?? "").not.toBe(m.className);
    expect(STATUS_TOM.lacrado).toBeDefined();
  });
  it("lacrado + reprovado: Reprovado vence também no selo (rótulo e cor)", () => {
    const m = statusMetaExibido("reprovado", true, null);
    expect(m.label).toBe("Reprovado");
    expect(m.tone).toBe("danger");
    expect(m.className).toBeUndefined();
  });
  it("M2: lacrado e reprovado só no kanban: selo 'Reprovado' vermelho; sem lacre o selo é o do status gravado", () => {
    const m = statusMetaExibido("aprovado", true, "reprovado");
    expect([m.label, m.tone, m.value]).toEqual(["Reprovado", "danger", "reprovado"]);
    expect(m.className).toBeUndefined();
    expect(statusMetaExibido("aprovado", true, "modelagem").label).toBe("Lacrado");
    expect(statusMetaExibido("aprovado", false, "reprovado").label).toBe("Aprovado");
    expect(statusMetaExibido(null, true, "reprovado").label).toBe("Reprovado");
  });
  it("lacrado com status NULL: 'Lacrado' (não cai em 'Em planejamento')", () => {
    expect(statusMetaExibido(null, true, null).label).toBe("Lacrado");
    expect(statusMetaExibido("  ", true, null).label).toBe("Lacrado");
  });
  it("card aberto: exatamente o selo de antes (statusMeta), inclusive valor desconhecido → Em planejamento", () => {
    for (const s of ["em_planejamento", "planejado", "aprovado", "reprovado", null, "valor_desconhecido"]) {
      for (const lacrado of [false, null, undefined]) {
        const m = statusMetaExibido(s, lacrado, null);
        const antigo = statusMeta(s);
        expect([m.label, m.tone, m.border, m.value], `${s}/${lacrado}`).toEqual([antigo.label, antigo.tone, antigo.border, antigo.value]);
        expect(m.className).toBeUndefined();
      }
    }
  });
  it("STATUS_TOM tem os 5 status exibidos; nenhum dos 4 antigos mudou de tom/borda", () => {
    expect(Object.keys(STATUS_TOM).sort()).toEqual(["aprovado", "em_planejamento", "lacrado", "planejado", "reprovado"]);
    expect(STATUS_TOM.aprovado).toEqual({ tone: "success", border: "border-l-emerald-500" });
    expect(STATUS_TOM.reprovado).toEqual({ tone: "danger", border: "border-l-red-500" });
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

  it("o select ganha `lacrado, lacrado_em, lacrado_por_nome, molde` DEPOIS de status_planejamento, sem tocar a sequência que o produto-grade-toggle proíbe", () => {
    expect(fonte).toMatch(/\.select\("[^"]*status_planejamento, lacrado, lacrado_em, lacrado_por_nome, molde, fotos_modelo/);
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

  it("o tipo do card traz lacrado, quem/quando fechou e molde", () => {
    const tipo = trecho(fonte, "type Modelo = {", "\n};");
    expect(tipo).toMatch(/lacrado: boolean \| null;/);
    expect(tipo).toMatch(/lacrado_em\??: string \| null;/);
    expect(tipo).toMatch(/lacrado_por_nome\??: string \| null;/);
    expect(tipo).toMatch(/molde\??: string \| null;/);
  });

  it("Dez/2026 (Status Lacrado): o filtro de Status oferece as 5 opções; o BulkEdit e o Select do Sheet seguem com as 4 (só o botão lacra)", () => {
    const bloco = trecho(fonte, '<FilterButton\n            screen="planejamento"', "/>");
    expect(bloco).toContain('{ label: "Status", value: fStatus, onChange: guarda.proteger(setFStatus), options: OPCOES_STATUS_FILTRO }');
    expect(fonte).toContain('statusOpts={STATUS_OPTS.map((s) => ({ id: s.value, nome: s.label }))}');
    expect(fonte).toContain("{STATUS_OPTS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}");
  });

  it("o selo do card (badge do topo e o compacto), a ordenação por Status e a dica usam o status EXIBIDO e dizem quem fechou", () => {
    expect(fonte).toContain("const meta = statusMetaExibido(modelo.status_planejamento, modelo.lacrado, modelo.status_desenvolvimento);");
    expect(fonte).not.toContain("statusMeta(modelo.status_planejamento)");
    expect(fonte).toContain("status: (m: Modelo) => statusMetaExibido(m.status_planejamento, m.lacrado, m.status_desenvolvimento).label,");
    // os 2 badges de Status levam a cor própria do Lacrado (className do tom)
    const card = fonte.slice(fonte.indexOf("function ModeloCard("));
    expect((card.match(/<StatusBadge tone=\{meta\.tone\}[^>]*meta\.className/g) ?? []).length).toBe(2);
    // dica: "Fechado por Fulano, dd/mm hh:mm" (no fuso da loja) no lugar do antigo "Lacrado" solto
    expect(fonte).toContain("textoLacre(lacreDaLinha(modelo), tz)");
    expect(fonte).not.toContain("{modelo.lacrado === true && <div>Lacrado</div>}");
  });

  it("M2: o select do card traz status_desenvolvimento (Reprovado só no kanban vence o lacre) e o filtro recebe o card inteiro", () => {
    const sel = fonte.match(/\.select\("([^"]*lacrado_por_nome[^"]*)"\)/)?.[1] ?? "";
    expect(sel).toMatch(/(^|, )status_desenvolvimento(,|$)/);
    expect(trecho(fonte, "type Modelo = {", "\n};")).toMatch(/status_desenvolvimento: string \| null;/);
    expect(fonte).toContain("passaStatusLacradoMolde(m, { status: fStatus, lacrado: fLacrado, molde: fMolde })"); // `m` = o card com as 2 colunas de status
  });

  it("a borda do card lacrado segue a de antes (bordaCardLacrado), agora com a MESMA constante do selo", () => {
    expect(fonte).toContain("bordaCardLacrado(modelo.lacrado, `border-l-4 ${meta.border}`)");
  });
});

describe("fiação no quadro do Desenvolvimento (âncoras de fonte)", () => {
  const fonte = readFileSync("src/routes/_authenticated/criacao.desenvolvimento.tsx", "utf8");

  it("o select de modelos-desenvolvimento traz status_planejamento, lacrado e molde — e NÃO lê quem/quando fechou (o quadro não usa; M4 da revisão)", () => {
    const sel = fonte.match(/\.select\("([^"]*)"\)\s*\.eq\("ordem_criacao_enviada", true\)/)?.[1] ?? "";
    expect(sel).not.toBe("");
    for (const col of ["status_planejamento", "lacrado", "molde"]) expect(sel, col).toMatch(new RegExp(`(^|, )${col}(,|$)`));
    expect(sel).toContain("status_planejamento, lacrado, molde,");
    expect(sel).not.toMatch(/lacrado_em|lacrado_por_nome/);
    expect(sel).toMatch(/(^|, )status_desenvolvimento(,|$)/); // M2: Reprovado só no kanban vence o lacre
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

  it("FilterButton: os 3 novos logo depois de 'Explosão'; opções OPCOES_STATUS_FILTRO (5, com Lacrado) / OPCOES_LACRADO / opcoesMolde", () => {
    const bloco = trecho(fonte, '<FilterButton\n            screen="desenvolvimento"', "/>");
    const rotulos = [...bloco.matchAll(/label: ("[^"]+")/g)].map((m) => m[1]);
    const i = rotulos.indexOf('"Explosão"');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(rotulos.slice(i, i + 4)).toEqual(['"Explosão"', '"Status (Planejamento)"', '"Lacrado"', '"Molde"']);
    expect(bloco).toContain('label: "Status (Planejamento)", value: fStatusPlan, onChange: setFStatusPlan, options: OPCOES_STATUS_FILTRO');
    expect(bloco).not.toContain("STATUS_OPTS");
    expect(bloco).toContain('{ label: "Lacrado", value: fLacrado, onChange: setFLacrado, options: OPCOES_LACRADO }');
    expect(bloco).toContain('{ label: "Molde", value: fMolde, onChange: setFMolde, options: opcoesMolde(modelos) }');
  });

  it("o tipo do card traz status_planejamento, lacrado e molde (sem quem/quando fechou: ninguém lê no quadro); o filtro 'Modelista' antigo não foi mexido", () => {
    const tipo = trecho(fonte, "type Modelo = {", "\n};");
    expect(tipo).toMatch(/status_planejamento: string \| null;/);
    expect(tipo).toMatch(/lacrado: boolean \| null;/);
    expect(tipo).not.toMatch(/lacrado_em|lacrado_por_nome/);
    expect(fonte).not.toMatch(/\.lacrado_em|\.lacrado_por_nome/); // nenhum uso no quadro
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
