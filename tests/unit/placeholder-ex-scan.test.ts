// Placeholders claros — Tarefa 1: o scanner `placeholder-ex-scan.ts`. Aqui só se prova o scanner (casos sintéticos + 1 arquivo
// real que o plano manda ficar como está); o teste que liga o scanner sobre `src/` inteiro é da Tarefa 4, depois que as
// Tarefas 2 e 3 trocarem os textos (hoje `src/` ainda tem placeholder "0,00" sem "ex. "). Critério escrito no topo do scanner.
import { describe, it, expect } from "vitest";
import { aplicarExcecoes, varrer, varrerTexto } from "./placeholder-ex-scan";

const textos = (fonte: string) => varrerTexto(fonte, "x.tsx").map((a) => `${a.regra}:${a.texto}`);

describe("scanner de placeholders — forma antiga e exemplo sem `ex. `", () => {
  it("`placeholder=\"0,00\"` é achado; `\"ex. 0,00\"` não", () => {
    expect(varrerTexto('<Input placeholder="0,00" />', "x.tsx")).toEqual([
      { arquivo: "x.tsx", linha: 1, texto: "0,00", regra: "exemplo-sem-ex" },
    ]);
    expect(varrerTexto('<Input placeholder="ex. 0,00" />', "x.tsx")).toEqual([]);
  });

  it("ternário: só a alternativa que é exemplo vira achado (`{a ? \"…\" : \"0,00\"}` = 1)", () => {
    expect(textos('<Input placeholder={a ? "…" : "0,00"} />')).toEqual(["exemplo-sem-ex:0,00"]);
    expect(textos('<Input placeholder={a ? "Carregando…" : "ex. 0,00"} />')).toEqual([]);
    expect(textos('<Input placeholder={a ? "0" : b ? "Selecione…" : "0,00"} />')).toEqual(["exemplo-sem-ex:0", "exemplo-sem-ex:0,00"]);
  });

  it("chave de objeto `placeholder: \"0\"` é achado; `?? \"0,00\"` também", () => {
    expect(textos('const c = { placeholder: "0" };')).toEqual(["exemplo-sem-ex:0"]);
    expect(textos('<Input placeholder={config.extraNumber.placeholder ?? "0,00"} />')).toEqual(["exemplo-sem-ex:0,00"]);
    expect(textos('<Input placeholder={config.extraText.placeholder ?? "—"} />')).toEqual([]);
  });

  it("forma antiga: `Ex: 01`, `Ex.: AM`, `ex.: AM`, `Ex. algo` são achados; `ex. AM` não", () => {
    expect(textos('<Input placeholder="Ex: 01" />')).toEqual(["forma-antiga:Ex: 01"]);
    expect(textos('<Input placeholder="Ex.: AM" />')).toEqual(["forma-antiga:Ex.: AM"]);
    expect(textos("<Input placeholder='ex.: AM' />")).toEqual(["forma-antiga:ex.: AM"]);
    expect(textos('<Input placeholder="Ex. AM" />')).toEqual(["forma-antiga:Ex. AM"]);
    expect(textos('<Input placeholder="ex. AM" />')).toEqual([]);
    expect(textos("const PLACEHOLDER_ENTRADA = \"Ex.: entrada de Novembro\";")).toEqual(["forma-antiga:Ex.: entrada de Novembro"]);
  });

  it("máscaras e números: CNPJ, telefone, CEP, 30/60/90 são achados; com `ex. ` não", () => {
    expect(textos('<Input placeholder="00.000.000/0000-00" />')).toEqual(["exemplo-sem-ex:00.000.000/0000-00"]);
    expect(textos('<Input placeholder="(00) 0000-0000" />')).toEqual(["exemplo-sem-ex:(00) 0000-0000"]);
    expect(textos('<Input placeholder="00000-000" />')).toEqual(["exemplo-sem-ex:00000-000"]);
    expect(textos('<Input placeholder="30/60/90" />')).toEqual(["exemplo-sem-ex:30/60/90"]);
    expect(textos('<Input placeholder="ex. 30/60/90" />')).toEqual([]);
  });

  it("instrução, rótulo, traço e rótulo de formato NÃO são achados", () => {
    for (const t of ["8 números, ex.: 61091000", "—", "–", "dd/mm/aaaa", "#rrggbb", "Selecione…", "Buscar…", "Sem fornecedor", "R$ 0,00", "Cor base", ""]) {
      expect(varrerTexto(`<Input placeholder="${t}" />`, "x.tsx"), t).toEqual([]);
    }
    expect(varrerTexto("const PLACEHOLDER_NCM = \"8 números, ex.: 61091000\";", "x.ts")).toEqual([]);
  });
});

describe("scanner de placeholders — só a expressão do placeholder, nunca a linha inteira", () => {
  it("outro atributo na MESMA linha (`step=\"0.01\"`) não é lido: `step` antes ou depois, placeholder certo = nada", () => {
    expect(varrerTexto('<X step="0.01" placeholder="ex. 0,00" />', "x.tsx")).toEqual([]);
    expect(varrerTexto('<X placeholder="ex. 0,00" step="0.01" min="0" />', "x.tsx")).toEqual([]);
    expect(varrerTexto('<X min={0} placeholder={"ex. 0,00"} step="0.01" />', "x.tsx")).toEqual([]);
    expect(varrerTexto('const c = { placeholder: "ex. 0,00", step: "0.01" };', "x.ts")).toEqual([]);
    expect(varrerTexto('const c = { step: "0.01", placeholder: "ex. 0,00" };', "x.ts")).toEqual([]);
  });

  it("`<X step=\"0.01\" placeholder=\"0,00\" />` = 1 achado, o do placeholder (não o do step); o número da linha vale", () => {
    expect(varrerTexto('<X step="0.01" placeholder="0,00" />', "x.tsx")).toEqual([
      { arquivo: "x.tsx", linha: 1, texto: "0,00", regra: "exemplo-sem-ex" },
    ]);
    const multi = ["<X", '  step="0.01"', '  min="0"', '  placeholder="0,00"', '  className="h-8"', "/>"].join("\n");
    expect(varrerTexto(multi, "x.tsx")).toEqual([{ arquivo: "x.tsx", linha: 4, texto: "0,00", regra: "exemplo-sem-ex" }]);
    expect(varrerTexto('const c = { step: "0.01", placeholder: "0,00" };', "x.ts").map((a) => a.texto)).toEqual(["0,00"]);
  });

  it("expressão em várias linhas: acha a ponta certa e dá a linha do literal", () => {
    const fonte = [
      "<Input",
      "  placeholder={",
      "    carregando",
      '      ? "…"',
      '      : "0,00"',
      "  }",
      '  step="0.01"',
      "/>",
    ].join("\n");
    expect(varrerTexto(fonte, "x.tsx")).toEqual([{ arquivo: "x.tsx", linha: 5, texto: "0,00", regra: "exemplo-sem-ex" }]);
  });

  it("template literal: lê só o texto fixo (`Ex: ${x}` é forma antiga; `${x}` sozinho não é nada)", () => {
    expect(textos("<Input placeholder={`Ex: ${x}`} />")).toEqual(["forma-antiga:Ex: "]);
    expect(textos("<Input placeholder={`${x}`} />")).toEqual([]);
    expect(textos("<Input placeholder={`ex. ${x}`} />")).toEqual([]);
  });

  it("default de prop e atribuição: `placeholder = \"0,00\"` (com espaço) é lido; a prop `buscaPlaceholder` e o `data-placeholder` não são placeholders", () => {
    expect(textos('function F({ placeholder = "0,00", step = "0.01" }: P) {}')).toEqual(["exemplo-sem-ex:0,00"]);
    expect(textos('const placeholder = !auto ? "0,00" : carregando ? "…" : "—";')).toEqual(["exemplo-sem-ex:0,00"]);
    expect(varrerTexto('<X buscaPlaceholder="0,00" data-placeholder="0" />', "x.tsx")).toEqual([]);
  });
});

describe("scanner de placeholders — o que NÃO é ponta nem é código", () => {
  it("operando de comparação e argumento de chamada não são ponta (`x === \"0\" ? … : …`, `t(\"0,00\")`)", () => {
    expect(textos('<Input placeholder={x === "0" ? "ex. 0" : "Selecione…"} />')).toEqual([]);
    expect(textos('<Input placeholder={x !== "0,00" ? "Selecione…" : "—"} />')).toEqual([]);
    expect(textos('<Input placeholder={t("0,00")} />')).toEqual([]);
    expect(textos('<Input placeholder={f(a, "0,00")} />')).toEqual([]);
    expect(textos('<Input placeholder={x === "0" ? "ex. a" : "0,00"} />')).toEqual(["exemplo-sem-ex:0,00"]);
    expect(textos('<Input placeholder={["a", "b"].includes(x) ? "0,00" : "—"} />')).toEqual(["exemplo-sem-ex:0,00"]);
  });

  it("parênteses de agrupamento deixam a ponta passar; concatenação não é ponta", () => {
    expect(textos('<Input placeholder={(a ? "ex. 0" : "0,00")} />')).toEqual(["exemplo-sem-ex:0,00"]);
    expect(textos('<Input placeholder={"R$ " + valor} />')).toEqual([]);
  });

  it("comentário e declaração de tipo ficam fora", () => {
    expect(varrerTexto('// <Input placeholder="0,00" />\nconst a = 1;', "x.tsx")).toEqual([]);
    expect(varrerTexto('/* placeholder: "0,00" */\nconst a = 1;', "x.tsx")).toEqual([]);
    expect(varrerTexto('{/* <Input placeholder="0,00" /> */}', "x.tsx")).toEqual([]);
    expect(varrerTexto("type P = { placeholder?: string; step?: number };", "x.ts")).toEqual([]);
    expect(varrerTexto('type P = { placeholder?: "0,00" };', "x.ts")).toEqual([]);
    expect(varrerTexto("interface P {\n  placeholder: string;\n}", "x.ts")).toEqual([]);
    // um literal com "//" (URL) dentro de string NÃO esconde o placeholder que vem depois
    expect(textos('const u = "https://x.y"; const c = { placeholder: "0,00" };')).toEqual(["exemplo-sem-ex:0,00"]);
  });

  it("`a ? placeholder : \"0,00\"` (usa a prop, não declara) não é a chave `placeholder:` de um objeto", () => {
    expect(textos('const t = aberto ? placeholder : "0,00";')).toEqual([]);
  });
});

describe("scanner de placeholders — exceções (`varrer`)", () => {
  const GRAFICO = "src/components/dashboard/relatorio/GraficoSeletor.tsx";
  const alvo = ["src/components/dashboard/relatorio"];

  it("sem exceção, o \"10\" do Top N (que vale 10 de verdade com o campo vazio, R3b) aparece como achado", () => {
    const achados = varrer(alvo, []).filter((a) => a.arquivo === GRAFICO);
    expect(achados.map((a) => `${a.regra}:${a.texto}`)).toEqual(["exemplo-sem-ex:10"]);
  });

  it("exceção nomeada (arquivo + texto + motivo) é respeitada", () => {
    const excecoes = [{ arquivo: GRAFICO, texto: "10", motivo: "R3b: com o campo vazio o gráfico usa 10 de verdade (ESTADO, não exemplo)" }];
    expect(varrer(alvo, excecoes).filter((a) => a.arquivo === GRAFICO)).toEqual([]);
  });

  it("exceção de OUTRO arquivo ou de OUTRO texto não libera nada", () => {
    const motivo = "teste";
    expect(varrer(alvo, [{ arquivo: "src/components/outro.tsx", texto: "10", motivo }]).filter((a) => a.arquivo === GRAFICO)).toHaveLength(1);
    expect(varrer(alvo, [{ arquivo: GRAFICO, texto: "0", motivo }]).filter((a) => a.arquivo === GRAFICO)).toHaveLength(1);
  });

  it("exceção com `contexto` só libera a linha que tem o trecho (arquivo real)", () => {
    const base = { arquivo: GRAFICO, texto: "10", motivo: "R3b" };
    const sobra = (e: { contexto?: string; quantidade?: number }) => varrer(alvo, [{ ...base, ...e }]).filter((a) => a.arquivo === GRAFICO).length;
    expect(sobra({ contexto: 'placeholder="10"' })).toBe(0);
    expect(sobra({ contexto: "trecho que não existe na linha" })).toBe(1);
  });

  it("`quantidade` limita quantos achados a exceção libera (padrão 1): nunca libera \"todos os 0 do arquivo\"", () => {
    const fonte = ["<A placeholder=\"0\" />", "<B placeholder=\"0\" />", "<C placeholder=\"0\" />", "<D placeholder=\"0,00\" />"].join("\n");
    const achados = varrerTexto(fonte, "src/x.tsx").map((a) => ({ ...a, trecho: fonte.split("\n")[a.linha - 1] }));
    const motivo = "aguarda D1";
    const restam = (e: { contexto?: string; quantidade?: number }[]) =>
      aplicarExcecoes(achados, e.map((x) => ({ arquivo: "src/x.tsx", texto: "0", motivo, ...x }))).map((a) => `${a.linha}:${a.texto}`);
    expect(restam([{}])).toEqual(["2:0", "3:0", "4:0,00"]); // padrão 1
    expect(restam([{ quantidade: 2 }])).toEqual(["3:0", "4:0,00"]);
    expect(restam([{ quantidade: 3 }])).toEqual(["4:0,00"]); // o "0,00" é outro texto: nunca é liberado por uma exceção de "0"
    expect(restam([{ contexto: "<B ", quantidade: 5 }])).toEqual(["1:0", "3:0", "4:0,00"]); // só a linha que tem o trecho
    expect(restam([{ contexto: "<B " }, { contexto: "<C " }])).toEqual(["1:0", "4:0,00"]);
  });
});
