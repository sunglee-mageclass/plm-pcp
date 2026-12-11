// Lançamento configurável (Cadastro › Atributos › Lançamentos) — helpers puros, textos de erro e a permissão de seção.
// Desenho: docs/superpowers/specs/2026-12-11-lancamentos-atributo-design.md. O registro guarda o NÚMERO; a tela mostra o NOME.
import { describe, it, expect } from "vitest";
import {
  LANCAMENTOS_PADRAO,
  ehErroTabelaAusente,
  ehListaPadrao,
  nomeLancamento,
  nomearLancamentoNasLinhas,
  normalizarLancamentoOpcoes,
  opcoesLancamento,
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
  it("lista vazia / malformada do banco = o padrão; linha ruim é descartada; sai ordenada por número", () => {
    expect(normalizarLancamentoOpcoes([])).toEqual([...LANCAMENTOS_PADRAO]);
    expect(normalizarLancamentoOpcoes(null)).toEqual([...LANCAMENTOS_PADRAO]);
    expect(normalizarLancamentoOpcoes([{ id: "x", numero: 0, nome: "zero" }, { numero: 2, nome: "sem id" }])).toEqual([...LANCAMENTOS_PADRAO]);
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
  it("os 4 códigos P0001", () => {
    expect(mensagemErro({ code: "P0001", message: "lancamento_nome_vazio" })).toMatch(/Informe o nome/);
    expect(mensagemErro({ code: "P0001", message: "lancamento_nome_repetido" })).toMatch(/Já existe um lançamento com este nome/);
    expect(mensagemErro({ code: "P0001", message: "lancamento_nao_encontrado" })).toMatch(/não existe mais/);
    expect(mensagemErro({ code: "P0001", message: "lancamento_em_uso: 3" })).toBe(textoLancamentoEmUso(3));
    expect(textoLancamentoEmUso(3)).toMatch(/em uso por 3 registros/);
    expect(textoLancamentoEmUso(1)).toMatch(/em uso por 1 registro e/);
  });
  it("sem N legível ainda traduz; código desconhecido/outro SQLSTATE passa adiante", () => {
    expect(mensagemLancamentos("P0001", "lancamento_em_uso")).toMatch(/em uso por registros/);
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
