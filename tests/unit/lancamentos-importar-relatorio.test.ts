// Lançamento configurável — IMPORTAR (aceita NOME ou NÚMERO e grava o NÚMERO; nome desconhecido = erro da linha) e RELATÓRIO (o eixo `semana`
// do motor volta com o número; o rótulo vira o NOME). Puros + o carregador do lookup com o `supabase` mockado.
import { describe, it, expect } from "vitest";
import { modeloDescriptor } from "@/lib/import/entities/modelo.descriptor";
import { carregarLookups, carregarOpcoes } from "@/lib/import/lookup";
import type { LookupMaps, RawRow } from "@/lib/import/types";
import { aplicarNomesLancamento, temEixoLancamento } from "@/lib/relatorio/nomes-lancamento";
import type { ResultadoRelatorio } from "@/lib/relatorio/resultado";
import type { LancamentoOpcao } from "@/lib/lancamentos-opcoes";

const L = (numero: number, nome: string): LancamentoOpcao => ({ id: `id-${numero}`, numero, nome });
// 1 → "A", 2 → "Verão", 3 → "2" (nome que é o número de outro)
const LISTA = [L(1, "A"), L(2, "Verão"), L(3, "2")];

/** O `supabase` mínimo do carregador: `from(tabela).select(cols).order(col)` → { data, error }. */
function sbDe(resp: { data: unknown; error: unknown }) {
  return { from: (t: string) => ({ select: () => ({ order: async () => (t === "lancamento_opcoes" ? resp : { data: [], error: null }) }) }) } as any;
}
const SPEC = [{ id: "lancamentos", table: "lancamento_opcoes", lancamentos: true }];

async function mapa(lista: LancamentoOpcao[]): Promise<LookupMaps> {
  return carregarLookups(sbDe({ data: lista, error: null }), SPEC);
}

const maps = async (lista = LISTA): Promise<LookupMaps> => ({
  categorias: new Map([["camisa", "cat-camisa"]]),
  sub1: new Map(), sub2: new Map(), colecoes: new Map(), linhas: new Map(), meses: new Map(), anos: new Map(), tamanhos: new Map(),
  ...(await mapa(lista)),
});
const row = (semana?: string): RawRow => ({ __linha: 2, nome: "Camisa X", categoria: "Camisa", ...(semana === undefined ? {} : { semana }) }) as RawRow;
const resolve = async (semana?: string, lista = LISTA) => modeloDescriptor.resolve(row(semana), await maps(lista));

describe("Importar modelo — Lançamento por NOME ou NÚMERO (grava o NÚMERO)", () => {
  it("pelo nome (sem acento/caixa) e pelo número", async () => {
    expect((await resolve("Verão")).cabecalho.semana).toBe("2");
    expect((await resolve("verao")).cabecalho.semana).toBe("2");
    expect((await resolve(" a ")).cabecalho.semana).toBe("1");
    expect((await resolve("1")).cabecalho.semana).toBe("1");
    expect((await resolve("01")).cabecalho.semana).toBe("1");
  });

  it("o NOME vale antes do número (o 3 se chama '2')", async () => {
    expect((await resolve("2")).cabecalho.semana).toBe("3");
  });

  it("vazio = sem lançamento, sem problema", async () => {
    for (const v of [undefined, "", "  "]) {
      const r = await resolve(v);
      expect(r.cabecalho.semana).toBeNull();
      expect(r.problemas.some((p) => p.campo === "semana")).toBe(false);
    }
  });

  it("nome ou número desconhecido = ERRO da linha (nada é gravado como texto solto)", async () => {
    for (const v of ["Outono", "9", "007"]) {
      const r = await resolve(v);
      expect(r.cabecalho.semana).toBeNull();
      const e = r.problemas.find((p) => p.campo === "semana");
      expect(e?.nivel).toBe("erro");
      expect(e?.mensagem).toContain(`"${v}"`);
    }
  });

  it("2 nomes que normalizam igual (Verão × Verao): o MENOR número vence, qualquer que seja a ordem em que o banco devolve (M4)", async () => {
    const dupla = [L(1, "A"), L(5, "Verao"), L(2, "Verão")];
    expect((await resolve("verao", dupla)).cabecalho.semana).toBe("2");
    expect((await resolve("VERÃO", [...dupla].reverse())).cabecalho.semana).toBe("2");
    expect((await resolve("5", dupla)).cabecalho.semana).toBe("5"); // o número 5 continua valendo (nenhum NOME é "5")
  });

  it("o padrão 1..5 (banco SEM a tabela) aceita '1'..'5' como sempre; tabela que existe e está vazia não tem lançamento algum", async () => {
    const sb = sbDe({ data: null, error: { code: "42P01", message: 'relation "lancamento_opcoes" does not exist' } });
    const m = { ...(await maps()), ...(await carregarLookups(sb, SPEC)) };
    for (const n of ["1", "2", "3", "4", "5"]) expect(modeloDescriptor.resolve(row(n), m).cabecalho.semana).toBe(n);
    expect(modeloDescriptor.resolve(row("6"), m).problemas.some((p) => p.campo === "semana" && p.nivel === "erro")).toBe(true);
    // lista VAZIA (tabela existe): nenhum nome/número é válido (I1b: vazio não vira o padrão)
    const vazia = { ...(await maps()), ...(await mapa([])) };
    expect(modeloDescriptor.resolve(row("1"), vazia).problemas.some((p) => p.campo === "semana" && p.nivel === "erro")).toBe(true);
  });

  it("o descritor declara o lookup e mantém o cabeçalho 'Semana' (planilha antiga continua entrando)", () => {
    expect(modeloDescriptor.lookups.find((l) => l.id === "lancamentos")).toMatchObject({ table: "lancamento_opcoes", lancamentos: true });
    expect(modeloDescriptor.colunas.find((c) => c.key === "semana")?.header).toBe("Semana");
  });
});

describe("carregador do lookup de Lançamento", () => {
  it("erro de leitura que NÃO é tabela ausente SOBE (nunca vira lista vazia)", async () => {
    await expect(carregarLookups(sbDe({ data: null, error: { code: "42501", message: "permission denied" } }), SPEC)).rejects.toThrow(/Falha ao carregar lançamentos/);
  });
  it("as opções do dropdown vêm como número → nome; falha vira lista vazia (a análise é quem lança)", async () => {
    const ok = await carregarOpcoes(sbDe({ data: LISTA, error: null }), SPEC);
    expect(ok.lancamentos).toEqual([{ id: "1", nome: "A" }, { id: "2", nome: "Verão" }, { id: "3", nome: "2" }]);
    const falha = await carregarOpcoes(sbDe({ data: null, error: { code: "42501", message: "x" } }), SPEC);
    expect(falha.lancamentos).toEqual([]);
  });
});

// ───────────────────────── Relatório ─────────────────────────
const dados = (eixos: string[], linhas: ResultadoRelatorio["linhas"]): ResultadoRelatorio => ({
  colunas: [
    ...eixos.map((key) => ({ key, rotulo: key, tipo: "texto", papel: "eixo" as const })),
    { key: "n_produtos", rotulo: "Nº de produtos", tipo: "inteiro", papel: "medida" as const },
  ],
  linhas, total_base: 3, truncado: false, avisos: [], gerado_em: "x",
});

describe("Relatório — o eixo Lançamento (semana) mostra o NOME", () => {
  it("troca o rótulo só no índice do eixo `semana` (o `categoria` e a chave ficam)", () => {
    const r = dados(["categoria", "semana"], [
      { nivel: 0, chaves: ["Vestido", "2"], rotulos: ["Vestido", "2"], m: { n_produtos: 3 } },
      { nivel: 1, chaves: ["Vestido"], rotulos: ["Vestido"], m: { n_produtos: 3 } }, // subtotal do 1º eixo: sem semana
      { nivel: 0, chaves: ["Saia", "__sem__"], rotulos: ["Saia", "Sem informação"], m: { n_produtos: 1 } },
      { nivel: 2, chaves: [], rotulos: [], m: { n_produtos: 4 } },
    ]);
    const out = aplicarNomesLancamento(r, LISTA);
    expect(out.linhas[0].rotulos).toEqual(["Vestido", "Verão"]);
    expect(out.linhas[0].chaves).toEqual(["Vestido", "2"]);
    expect(out.linhas[1]).toBe(r.linhas[1]);
    expect(out.linhas[2].rotulos).toEqual(["Saia", "Sem informação"]); // __sem__ fica como o motor mandou
    expect(out.linhas[3]).toBe(r.linhas[3]);
    expect(r.linhas[0].rotulos).toEqual(["Vestido", "2"]); // o original não é tocado
  });

  it("semana como 1º eixo; número fora da lista fica o próprio número", () => {
    const r = dados(["semana"], [
      { nivel: 0, chaves: ["1"], rotulos: ["1"], m: {} },
      { nivel: 0, chaves: ["9"], rotulos: ["9"], m: {} },
    ]);
    expect(aplicarNomesLancamento(r, LISTA).linhas.map((l) => l.rotulos[0])).toEqual(["A", "9"]);
  });

  it("sem o eixo `semana` devolve o MESMO objeto e não pede a lista", () => {
    const r = dados(["categoria"], [{ nivel: 0, chaves: ["Saia"], rotulos: ["Saia"], m: {} }]);
    expect(temEixoLancamento(r)).toBe(false);
    expect(aplicarNomesLancamento(r, LISTA)).toBe(r);
    expect(temEixoLancamento(dados(["semana"], []))).toBe(true);
  });
});
