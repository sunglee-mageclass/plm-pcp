import { describe, it, expect, vi, afterEach } from "vitest";

// `gravarFotosPorCor` NUNCA rejeita e espera TODOS os trabalhadores antes de montar o resultado (onda final, M3).
// Um trabalhador só morre se algo inesperado lançar dentro dele; antes, o `Promise.all` rejeitava na hora e as fotos dos
// outros produtos, ainda em andamento, saíam como "erro" no resultado mesmo sendo gravadas logo depois (o relatório
// contradizia o banco). Este arquivo mocka `mensagemFotoCor` (que o trabalhador chama no `catch`) para poder fazê-lo lançar;
// o resto do módulo de textos é o de verdade. Fica separado de `fotos-cor-gravar.test.ts`, que testa o `mensagemFotoCor` real.

const h = vi.hoisted(() => ({ mensagem: null as null | ((e: unknown) => string) }));

vi.mock("@/lib/import/fotos-cor/textos", async (original) => {
  const real = await original<typeof import("@/lib/import/fotos-cor/textos")>();
  return {
    ...real,
    mensagemFotoCor: (e: unknown) => (h.mensagem ? h.mensagem(e) : real.mensagemFotoCor(e)),
  };
});

import { gravarFotosPorCor, type DepsGravacao } from "@/lib/import/fotos-cor/gravar";
import { TEXTO_FALHA_GRAVAR } from "@/lib/import/fotos-cor/textos";
import type { ItemCatalogo, LinhaAGravar } from "@/lib/import/fotos-cor/tipos";

afterEach(() => {
  h.mensagem = null;
});

type LinhaComArquivo = LinhaAGravar & { arquivo: File };

const item = (modeloId: string): ItemCatalogo => ({
  skuCor: `SKU-${modeloId}`,
  modeloId,
  familiaId: modeloId,
  versao: 1,
  nome: `Produto ${modeloId}`,
  ref: `REF-${modeloId}`,
  origem: "interno",
  corId: "c-az",
  corApelidoId: null,
  corNome: "Azul",
  apelidoNome: null,
  reprovado: false,
});

/** Uma foto do produto `modeloId` (cada uma é de um produto diferente, então cada uma tem o seu trabalhador). */
function linha(id: string, modeloId: string): LinhaComArquivo {
  return {
    arquivoId: id,
    nome: `${id}.jpg`,
    item: item(modeloId),
    alvo: {
      modeloId,
      varianteTecidoId: `vt-${id}`,
      produtoVarianteId: null,
      corId: "c-az",
      corApelidoId: null,
    },
    chaveAlvo: `chave-${id}`,
    alternativas: [],
    arquivo: new File(["x"], `${id}.jpg`, { type: "image/jpeg" }),
  };
}

const espera = (ms: number) => new Promise((res) => setTimeout(res, ms));

/** Cliente fake: a RPC grava e registra o `_foto_path` de cada chamada. */
function fakeSb() {
  const chamadas: string[] = [];
  const sb = {
    rpc: async (_fn: string, args: Record<string, unknown>) => {
      chamadas.push(String(args._foto_path));
      return { data: "gravado", error: null };
    },
  } as never;
  return { sb, chamadas };
}

/** `comprimir` devolve um JPEG novo (como o canvas); `subir` demora `atrasos[nome]` ms (0 por padrão). */
function deps(o: { atrasos?: Record<string, number>; comprimir?: DepsGravacao["comprimir"] } = {}) {
  const d: DepsGravacao = {
    comprimir: o.comprimir ?? (async (f) => new File([f], f.name, { type: "image/jpeg" })),
    subir: async (f, prefixo) => {
      await espera(o.atrasos?.[f.name] ?? 0);
      return `${prefixo}/up-${f.name}`;
    },
    remover: async () => {},
  };
  return d;
}

const ERRO_INESPERADO = new Error("explosão inesperada dentro do trabalhador");
const QUEBRADO = "mensagemFotoCor quebrou";

describe("gravarFotosPorCor — um trabalhador que morre não leva os outros junto (M3)", () => {
  it("o trabalhador do produto A morre (o `mensagemFotoCor` lança também no catch dele): a função espera os outros, não rejeita e preserva as fotos que gravaram", async () => {
    // Lança nas DUAS chamadas que o trabalhador faz para o mesmo erro (a de dentro da foto e a do `catch` dele); sem isso o
    // `catch` do trabalhador se recupera e o trabalhador não morre.
    h.mensagem = (e) => {
      if (e === ERRO_INESPERADO || (e instanceof Error && e.message === QUEBRADO)) {
        throw new Error(QUEBRADO);
      }
      return TEXTO_FALHA_GRAVAR;
    };
    const { sb, chamadas } = fakeSb();
    const d = deps({
      // A falha logo de saída; B e C ainda estão subindo quando A morre.
      comprimir: async (f) => {
        if (f.name === "a.jpg") throw ERRO_INESPERADO;
        return new File([f], f.name, { type: "image/jpeg" });
      },
      atrasos: { "b.jpg": 25, "c.jpg": 40 },
    });
    const r = await gravarFotosPorCor(
      sb,
      [linha("a", "mA"), linha("b", "mB"), linha("c", "mC")],
      d,
      {},
    );
    expect(r.map((x) => x.arquivoId)).toEqual(["a", "b", "c"]); // a ordem é a da entrada
    expect(r.map((x) => x.status)).toEqual(["erro", "gravada", "gravada"]);
    expect(r[0].mensagem).toBe(TEXTO_FALHA_GRAVAR);
    // As duas fotos que o resultado diz "gravada" foram mesmo gravadas, e a função só devolveu depois disso.
    expect(chamadas.sort()).toEqual(["variante-fotos/mB/up-b.jpg", "variante-fotos/mC/up-c.jpg"]);
  });

  it("o trabalhador do produto A morre: o último `onProgresso` é (n, n) (como a documentação promete) e nenhum passa do total", async () => {
    h.mensagem = (e) => {
      if (e === ERRO_INESPERADO || (e instanceof Error && e.message === QUEBRADO)) {
        throw new Error(QUEBRADO);
      }
      return TEXTO_FALHA_GRAVAR;
    };
    const { sb } = fakeSb();
    const d = deps({
      comprimir: async (f) => {
        if (f.name === "a.jpg") throw ERRO_INESPERADO;
        return new File([f], f.name, { type: "image/jpeg" });
      },
      atrasos: { "b.jpg": 25, "c.jpg": 40 },
    });
    const progresso: [number, number][] = [];
    const r = await gravarFotosPorCor(
      sb,
      [linha("a", "mA"), linha("b", "mB"), linha("c", "mC")],
      d,
      { onProgresso: (f, t) => progresso.push([f, t]) },
    );
    expect(r.map((x) => x.status)).toEqual(["erro", "gravada", "gravada"]);
    expect(progresso.at(-1)).toEqual([3, 3]);
    // B e C contam ao terminar; a foto do trabalhador que morreu é contada uma vez, no fim. Nunca passa do total.
    expect(progresso).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it("quando TODOS os trabalhadores morrem, a função não rejeita e devolve um erro por foto, na ordem", async () => {
    h.mensagem = () => {
      throw new Error(QUEBRADO);
    };
    const { sb, chamadas } = fakeSb();
    const d = deps({
      comprimir: async () => {
        throw ERRO_INESPERADO;
      },
    });
    const r = await gravarFotosPorCor(sb, [linha("a", "mA"), linha("b", "mB")], d, {});
    expect(r.map((x) => [x.arquivoId, x.status, x.mensagem])).toEqual([
      ["a", "erro", TEXTO_FALHA_GRAVAR],
      ["b", "erro", TEXTO_FALHA_GRAVAR],
    ]);
    expect(chamadas).toEqual([]);
  });

  it("uma linha malformada (sem `alvo`) não derruba o lote: vira erro, as outras gravam e a ordem é a da entrada", async () => {
    const { sb, chamadas } = fakeSb();
    const quebrada = { ...linha("b", "mB"), alvo: undefined } as unknown as LinhaComArquivo;
    const r = await gravarFotosPorCor(
      sb,
      [linha("a", "mA"), quebrada, linha("c", "mC"), linha("d", "mA")],
      deps(),
      {},
    );
    expect(r.map((x) => [x.arquivoId, x.status])).toEqual([
      ["a", "gravada"],
      ["b", "erro"],
      ["c", "gravada"],
      ["d", "gravada"],
    ]);
    expect(typeof r[1].mensagem).toBe("string");
    expect(chamadas).toHaveLength(3);
  });

  it("várias linhas malformadas e nenhuma boa: devolve um erro por linha, sem rejeitar", async () => {
    const { sb } = fakeSb();
    const r1 = { ...linha("a", "mA"), alvo: undefined } as unknown as LinhaComArquivo;
    const r2 = { ...linha("b", "mB"), alvo: null } as unknown as LinhaComArquivo;
    const r = await gravarFotosPorCor(sb, [r1, r2], deps(), {});
    expect(r.map((x) => [x.arquivoId, x.status])).toEqual([
      ["a", "erro"],
      ["b", "erro"],
    ]);
  });
});
