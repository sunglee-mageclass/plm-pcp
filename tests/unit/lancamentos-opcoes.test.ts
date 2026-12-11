// Lançamento configurável (Cadastro › Atributos › Lançamentos) — helpers puros, textos de erro e a permissão de seção.
// Desenho: docs/superpowers/specs/2026-12-11-lancamentos-atributo-design.md. O registro guarda o NÚMERO; a tela mostra o NOME.
import { describe, it, expect } from "vitest";
import {
  LANCAMENTOS_PADRAO,
  ehErroTabelaAusente,
  ehListaPadrao,
  nomeEhOutroNumero,
  nomeLancamento,
  nomearLancamentoNasLinhas,
  normalizarLancamentoOpcoes,
  opcoesLancamento,
  opcoesLancamentoComValores,
  resolverLancamento,
  type LancamentoOpcao,
} from "@/lib/lancamentos-opcoes";
import { mensagemErro, mensagemLancamentos, textoLancamentoEmUso } from "@/lib/erro-mensagem";
import { ALL_PAGE_KEYS, PAGES_CATALOG } from "@/lib/permissions-catalog";

const L = (numero: number, nome: string): LancamentoOpcao => ({ id: `id-${numero}`, numero, nome });
// 1 → "A", 2 → "Verão", 3 → "3", 4 → "2" (nome que colide com o NÚMERO de outro lançamento), 6 → "Resort"
const LISTA: LancamentoOpcao[] = [L(3, "3"), L(1, "A"), L(2, "Verão"), L(6, "Resort"), L(4, "2")];

describe("padrão 1..5", () => {
  it("5 itens, número = nome", () => {
    expect(LANCAMENTOS_PADRAO.map((o) => [o.numero, o.nome])).toEqual([[1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"]]);
    expect(ehListaPadrao(LANCAMENTOS_PADRAO)).toBe(true);
    expect(ehListaPadrao(LISTA)).toBe(false);
    expect(ehListaPadrao([])).toBe(false);
  });
  it("lista vazia da tabela que EXISTE = vazia de verdade (I1b: não é o padrão); linha ruim é descartada; sai ordenada por número", () => {
    expect(normalizarLancamentoOpcoes([])).toEqual([]);
    expect(normalizarLancamentoOpcoes(null)).toEqual([]);
    expect(normalizarLancamentoOpcoes([{ id: "x", numero: 0, nome: "zero" }, { numero: 2, nome: "sem id" }])).toEqual([]);
    const r = normalizarLancamentoOpcoes([{ id: "b", numero: "2", nome: "Dois" }, { id: "a", numero: 1, nome: "Um" }]);
    expect(r).toEqual([{ id: "a", numero: 1, nome: "Um" }, { id: "b", numero: 2, nome: "Dois" }]);
  });
});

describe("nomeLancamento — número gravado → nome exibido", () => {
  it("mostra o nome configurado", () => {
    expect(nomeLancamento(LISTA, "1")).toBe("A");
    expect(nomeLancamento(LISTA, 2)).toBe("Verão");
    expect(nomeLancamento(LISTA, " 6 ")).toBe("Resort");
  });
  it("número fora da lista cai no PRÓPRIO número; vazio/null → vazio", () => {
    expect(nomeLancamento(LISTA, "9")).toBe("9");
    expect(nomeLancamento(LISTA, null)).toBe("");
    expect(nomeLancamento(LISTA, undefined)).toBe("");
    expect(nomeLancamento(LISTA, "")).toBe("");
    expect(nomeLancamento([], "3")).toBe("3");
  });
  it("com o padrão nada muda na tela", () => {
    for (const n of ["1", "2", "3", "4", "5"]) expect(nomeLancamento(LANCAMENTOS_PADRAO, n)).toBe(n);
  });
});

describe("opcoesLancamento — selects e filtros", () => {
  it("id = número em texto (é o que se grava), na ordem do número", () => {
    expect(opcoesLancamento(LISTA).map((o) => `${o.id}:${o.nome}`)).toEqual(["1:A", "2:Verão", "3:3", "4:2", "6:Resort"]);
  });
  it("valor ATUAL órfão entra mesmo assim (o Select não fica em branco); valor já na lista não duplica", () => {
    expect(opcoesLancamento(LISTA, "9").at(-1)).toEqual({ id: "9", nome: "9" });
    expect(opcoesLancamento(LISTA, "1")).toHaveLength(5);
    expect(opcoesLancamento(LISTA, "")).toHaveLength(5);
    expect(opcoesLancamento(LISTA, null)).toHaveLength(5);
  });
});

describe("opcoesLancamentoComValores — filtros e select da grade (M6)", () => {
  it("lista + números que só aparecem nos DADOS (órfão pelo próprio número), na ordem do número, sem duplicar nem aceitar vazio", () => {
    const o = opcoesLancamentoComValores(LISTA, ["9", "1", null, undefined, "", "5", " 9 ", 7]);
    expect(o.map((x) => `${x.id}:${x.nome}`)).toEqual(["1:A", "2:Verão", "3:3", "4:2", "5:5", "6:Resort", "7:7", "9:9"]);
  });
  it("sem órfão = a mesma lista de opcoesLancamento; lista vazia + dados = só os números dos dados", () => {
    expect(opcoesLancamentoComValores(LISTA, ["1", "2"])).toEqual(opcoesLancamento(LISTA));
    expect(opcoesLancamentoComValores([], ["3", "1"])).toEqual([{ id: "1", nome: "1" }, { id: "3", nome: "3" }]);
    expect(opcoesLancamentoComValores([], [])).toEqual([]);
  });
});

describe("nomeEhOutroNumero — aviso do card (M5)", () => {
  it("só dígitos E número diferente do próprio nº interno", () => {
    expect(nomeEhOutroNumero({ numero: 1, nome: "3" })).toBe(true);
    expect(nomeEhOutroNumero({ numero: 4, nome: " 2 " })).toBe(true);
    expect(nomeEhOutroNumero({ numero: 3, nome: "3" })).toBe(false); // o padrão (nome = número)
    expect(nomeEhOutroNumero({ numero: 3, nome: "03" })).toBe(false); // mesmo número
  });
  it("letra, palavra ou misto não avisa", () => {
    for (const nome of ["A", "Verão", "3A", "2 meses", "-2", ""]) expect(nomeEhOutroNumero({ numero: 1, nome })).toBe(false);
  });
});

describe("resolverLancamento — nome OU número (Importar, colar na grade)", () => {
  it("por nome, sem diferenciar maiúscula/acento/espaço nas pontas", () => {
    expect(resolverLancamento(LISTA, "a")).toBe("1");
    expect(resolverLancamento(LISTA, " VERAO ")).toBe("2");
    expect(resolverLancamento(LISTA, "resort")).toBe("6");
  });
  it("por número quando existe na lista", () => {
    expect(resolverLancamento(LISTA, "1")).toBe("1");
    expect(resolverLancamento(LISTA, 6)).toBe("6");
    expect(resolverLancamento(LISTA, "06")).toBe("6");
  });
  it("o NOME vale primeiro: o que a pessoa vê na tela (o 4 se chama '2')", () => {
    expect(resolverLancamento(LISTA, "2")).toBe("4");
  });
  it("2 nomes que normalizam igual (Verão × Verao): o MENOR número vence, em qualquer ordem da lista (M4)", () => {
    const a = [L(5, "Verao"), L(2, "Verão")];
    expect(resolverLancamento(a, "verao")).toBe("2");
    expect(resolverLancamento([...a].reverse(), "VERÃO")).toBe("2");
    expect(resolverLancamento([L(2, "Verão"), L(5, "Verao")], "verao")).toBe("2");
  });
  it("desconhecido/vazio → null (nome desconhecido é erro da linha, nunca grava)", () => {
    expect(resolverLancamento(LISTA, "Outono")).toBeNull();
    expect(resolverLancamento(LISTA, "5")).toBeNull();
    expect(resolverLancamento(LISTA, "")).toBeNull();
    expect(resolverLancamento(LISTA, null)).toBeNull();
  });
});

describe("ehErroTabelaAusente — banco sem a migration", () => {
  it("42P01 e PGRST205; o resto não", () => {
    expect(ehErroTabelaAusente({ code: "42P01" })).toBe(true);
    expect(ehErroTabelaAusente({ code: "PGRST205", message: "Could not find the table 'public.lancamento_opcoes' in the schema cache" })).toBe(true);
    expect(ehErroTabelaAusente({ message: 'relation "public.lancamento_opcoes" does not exist' })).toBe(true);
    expect(ehErroTabelaAusente({ code: "42501", message: "permission denied" })).toBe(false);
    expect(ehErroTabelaAusente({ code: "PGRST301" })).toBe(false);
    expect(ehErroTabelaAusente(null)).toBe(false);
  });
});

describe("Exportar — o arquivo sai com o NOME", () => {
  it("troca o número pelo nome em todos os níveis, sem mexer na resposta original", () => {
    const dados = {
      colunas: ["nome", "lancamento"], total: 2,
      niveis: { "1": [{ nome: "P1", lancamento: "1" }, { nome: "P2", lancamento: "" }], "2": [{ nome: "P1", lancamento: "6" }, { nome: "P3", lancamento: null }] },
    };
    const r = nomearLancamentoNasLinhas(dados, LISTA);
    expect(r.niveis["1"]).toEqual([{ nome: "P1", lancamento: "A" }, { nome: "P2", lancamento: "" }]);
    expect(r.niveis["2"]).toEqual([{ nome: "P1", lancamento: "Resort" }, { nome: "P3", lancamento: null }]);
    expect(r.colunas).toEqual(dados.colunas);
    expect(dados.niveis["1"][0].lancamento).toBe("1");
  });
  it("número fora da lista sai como o próprio número", () => {
    expect(nomearLancamentoNasLinhas({ niveis: { "1": [{ lancamento: "9" }] } }, LISTA).niveis["1"][0].lancamento).toBe("9");
  });
});

describe("erros do servidor → texto PT (erro-mensagem.ts)", () => {
  it("os códigos P0001 (inclui a última opção e a lista desativada pelo _down)", () => {
    expect(mensagemErro({ code: "P0001", message: "lancamento_nome_vazio" })).toMatch(/Informe o nome/);
    expect(mensagemErro({ code: "P0001", message: "lancamento_nome_repetido" })).toMatch(/Já existe um lançamento com este nome/);
    expect(mensagemErro({ code: "P0001", message: "lancamento_nao_encontrado" })).toMatch(/não existe mais/);
    expect(mensagemErro({ code: "P0001", message: "lancamento_em_uso: 3" })).toBe(textoLancamentoEmUso(3));
    expect(mensagemErro({ code: "P0001", message: "lancamento_ultima_opcao" })).toMatch(/pelo menos um lançamento/);
    expect(mensagemErro({ code: "P0001", message: "lancamento_opcoes_desativado" })).toMatch(/temporariamente bloqueada/);
  });
  it("'em uso' conta OCORRÊNCIAS (uma subcoleção do OTB pode contar várias pelo mesmo lançamento), não registros (M13)", () => {
    expect(textoLancamentoEmUso(3)).toMatch(/em uso \(3 ocorrências\) e/);
    expect(textoLancamentoEmUso(1)).toMatch(/em uso \(1 ocorrência\) e/);
    expect(textoLancamentoEmUso(3)).not.toMatch(/em uso por/);
  });
  it("sem N legível ainda traduz; código desconhecido/outro SQLSTATE passa adiante", () => {
    expect(mensagemLancamentos("P0001", "lancamento_em_uso")).toMatch(/está em uso e não pode ser removido/);
    expect(mensagemLancamentos("P0001", "lancamento_outra_coisa")).toBeNull();
    expect(mensagemLancamentos("42501", "lancamento_em_uso: 2")).toBeNull();
    expect(mensagemLancamentos("P0001", "Nome do modelo é obrigatório.")).toBeNull();
  });
});

describe("permissão de seção cadastro_atributos:lancamentos — como as irmãs", () => {
  const pagina = PAGES_CATALOG.flatMap((m) => m.pages).find((p) => p.key === "cadastro_atributos")!;
  it("está nas sections de Atributos e em ALL_PAGE_KEYS", () => {
    expect(pagina.sections!.map((s) => s.key)).toContain("cadastro_atributos:lancamentos");
    expect(ALL_PAGE_KEYS).toContain("cadastro_atributos:lancamentos");
  });
  it("a chave bate com o `value` do atributo em cadastro.atributos.tsx", async () => {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const src = readFileSync(fileURLToPath(new URL("../../src/routes/_authenticated/cadastro.atributos.tsx", import.meta.url)), "utf8");
    expect(src).toMatch(/value: "lancamentos",[\s\S]{0,80}custom: "lancamentos"/);
  });
});
