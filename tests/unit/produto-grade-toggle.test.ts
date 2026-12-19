// Toggle Cards|Lista do Planejamento de Produto (PR-1): asserções de FONTE sobre `criacao.planejamento.tsx` (a rota inteira é pesada
// demais para montar num teste de unidade — mesmo recurso dos testes `f5-dev-somente-leitura*`). Falham se a fiação for apagada.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const fonte = readFileSync("src/routes/_authenticated/criacao.planejamento.tsx", "utf8");

describe("criacao.planejamento — toggle Cards|Lista", () => {
  it("a visão é preferência POR USUÁRIO (user_ui_prefs), padrão Cards", () => {
    expect(fonte).toContain('useUserPref("filtro", "planejamento", "visao", ["cards"])');
  });

  it("no celular força Cards e avisa quando a preferência salva era Lista", () => {
    expect(fonte).toMatch(/const visao: "cards" \| "lista" = isMobile \? "cards" : visaoSalva;/);
    expect(fonte).toContain("avisoListaMobile");
    expect(fonte).toContain("A lista tipo Excel é usada no computador");
  });

  it("a Lista recebe os produtos JÁ filtrados e ORDENADOS pela tela (`sorted`) e avisa o rascunho à guarda", () => {
    expect(fonte).toMatch(
      /<ProdutosGradeAba\s+modelos=\{sorted\}\s+isMobile=\{isMobile\}\s+onDirtyChange=\{guarda\.aoMudarSujo\}\s+onAbrirNoSheet=/,
    );
    expect(fonte).toContain("{guarda.dialog}");
  });

  it("trocar para Cards e a busca passam pela guarda de alterações não salvas", () => {
    expect(fonte).toContain('onClick={guarda.proteger(() => setVisaoPref(["cards"]))}');
    expect(fonte).toContain("onChange={guarda.proteger(setSearch)}");
  });

  it("controles só dos cards somem na Lista (Colunas, expandir/recolher grupos, legenda do kanban)", () => {
    expect(fonte).toContain('${visao === "cards" ? "hidden lg:flex" : "hidden"}');
    expect(fonte).toContain('visao === "cards" && groups && allGroupPaths.length > 0');
    expect(fonte).toContain('visao === "cards" && filtered.length > 0 && <EtapaKanbanLegenda');
  });

  it("a query do card NÃO foi tocada (a grade tem a PRÓPRIA consulta)", () => {
    expect(fonte).toContain('queryKey: ["modelos-planejamento"],');
    expect(fonte).not.toContain("subcategoria2_id, status_planejamento, fotos_modelo"); // select do card segue o de antes
  });
});

describe("Lista tipo Excel — Lacrado (dez/2026): a consulta da grade lê o lacre e a grade do comprado trava", () => {
  const consulta = readFileSync("src/components/planejamento/grade/useProdutosGrade.ts", "utf8");
  const expandida = readFileSync("src/components/planejamento/grade/ProdutoLinhaExpandida.tsx", "utf8");

  it("SELECT_MODELOS traz lacrado, lacrado_em e lacrado_por_nome (a lista sozinha não lia nem `lacrado`)", () => {
    const sel = consulta.match(/export const SELECT_MODELOS =([\s\S]*?);\n/)?.[1] ?? "";
    expect(sel).not.toBe("");
    const colunas = [...sel.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("").split(",").map((c) => c.trim());
    for (const c of ["lacrado", "lacrado_em", "lacrado_por_nome"]) expect(colunas, c).toContain(c);
    expect(sel).toContain("status_planejamento, lacrado, lacrado_em, lacrado_por_nome, status_desenvolvimento"); // M2: status_desenvolvimento junto (Reprovado vence o lacre)
    expect(sel).not.toContain("fotos_modelo"); // a consulta da grade continua sem o select do card
  });

  it("a linha expandida passa o lacre do card ao motivo da grade da revenda (sem isso o texto pronto nunca aparece)", () => {
    // o lacre é lido UMA vez (`const lacre = lacreDaLinha(modelo)`) e vai ao motivo E à matriz (que descarta o rascunho se o lacre chega ao vivo)
    expect(expandida).toContain("const lacre = lacreDaLinha(modelo);");
    const chamada = expandida.slice(expandida.indexOf("motivoGradeRevendaSomenteLeitura({"));
    expect(chamada.slice(0, chamada.indexOf("})") + 2)).toMatch(/\blacre\b/);
    expect(expandida).toContain("lacre={lacre}");
    expect(expandida).toMatch(/import \{[^}]*lacreDaLinha[^}]*\} from "@\/lib\/lacrado"/);
  });
});

describe("criacao.planejamento — guarda do rascunho da Lista (PR-2)", () => {
  const FILTROS = [
    "setFStatus",
    "setFLacrado",
    "setFMolde",
    "setFLancamento",
    "setFEtapaKanban",
    "setFCustoFechado",
    "setFPrecoVarejoFechado",
    "setFPrecoAtacadoFechado",
    "setFEstilista",
    "setFSemana",
    "setFMes",
    "setFAno",
    "setFGrupo",
    "setFCat",
    "setFSub1",
    "setFColecao",
    "setFSubcolecao",
    "setFOrigem",
    "setFRep",
  ];

  it("os 19 filtros do FilterButton passam pela guarda (rascunho sujo pede confirmação antes de filtrar)", () => {
    for (const f of FILTROS) {
      expect(fonte, f).toContain(`onChange: guarda.proteger(${f}),`);
      expect(fonte, `${f} sem guarda`).not.toContain(`onChange: ${f},`);
    }
    // o FilterButton do planejamento tem exatamente esses 19 (um filtro novo sem guarda reprova aqui)
    const bloco = fonte.slice(fonte.indexOf('<FilterButton\n            screen="planejamento"'));
    const ate = bloco.slice(0, bloco.indexOf("/>"));
    expect((ate.match(/onChange:/g) ?? []).length).toBe(FILTROS.length);
    expect((ate.match(/onChange: guarda\.proteger\(/g) ?? []).length).toBe(FILTROS.length);
  });

  it("'Editar Fam.' também filtra a tela (coleção/subcoleção): passa pela mesma guarda", () => {
    expect(fonte).toContain("const setEscopoCol = guarda.proteger(");
    expect(fonte).toContain("const setEscopoSub = guarda.proteger(");
  });

  it("busca e volta para Cards continuam guardadas; a guarda é a de 'produtos'", () => {
    expect(fonte).toContain('useGuardaTrocaLista("produtos")');
    expect(fonte).toContain("onChange={guarda.proteger(setSearch)}");
    expect(fonte).toContain('onClick={guarda.proteger(() => setVisaoPref(["cards"]))}');
    expect(fonte).toContain("onDirtyChange={guarda.aoMudarSujo}");
  });
});
