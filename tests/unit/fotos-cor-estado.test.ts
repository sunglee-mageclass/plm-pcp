import { describe, it, expect } from "vitest";
import { carregarEstadoCores } from "@/lib/import/fotos-cor/estado-cores";
import { fakeSbTabelas, type ChamadaRpc } from "./import-fake-sb";

// Estado das cores do Importar fotos por cor: 1 chamada de `modelo_variante_fotos_listar` por produto casado, num pool
// com teto de chamadas em voo. Regra P-57: uma leitura que falhou NUNCA vira "sem foto": a promessa rejeita.

const RPC = "modelo_variante_fotos_listar";
const ids = (n: number) => Array.from({ length: n }, (_, i) => `modelo-${i + 1}`);

/** O que a RPC devolve para um produto: 1 cor, sem foto (as 8 chaves do jsonb_build_object). */
const linhaDoServidor = (modeloId: string) => ({
  variante_tecido_id: `vt-${modeloId}`,
  produto_variante_id: null,
  cor_id: `cor-${modeloId}`,
  cor_apelido_id: null,
  cor_nome: "AZUL",
  cor_apelido_nome: null,
  ordem: 1,
  foto_path: null,
});

type RespostaRpc = (
  fn: string,
  args: Record<string, unknown>,
) => { data?: unknown; error?: unknown };

const respostaPadrao: RespostaRpc = (_fn, args) => ({
  data: [linhaDoServidor(String(args._modelo_id))],
});

/**
 * O fake de `fakeSbTabelas` responde na hora; este embrulho o torna assíncrono (cede a vez a outros trabalhadores do
 * pool) e conta quantas chamadas estão em voo ao mesmo tempo.
 */
function sbComVoo(respostaRpc: RespostaRpc = respostaPadrao) {
  const chamadas: ChamadaRpc[] = [];
  const base = fakeSbTabelas({}, { respostaRpc, chamadas }) as unknown as {
    rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
  };
  const voo = { emVoo: 0, maximo: 0 };
  const sb = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      voo.emVoo++;
      voo.maximo = Math.max(voo.maximo, voo.emVoo);
      try {
        await Promise.resolve();
        await Promise.resolve();
        return await base.rpc(fn, args);
      } finally {
        voo.emVoo--;
      }
    },
  } as never;
  return { sb, chamadas, voo };
}

describe("carregarEstadoCores", () => {
  it("13 produtos com concorrencia 6: chega a 6 chamadas em voo e nunca passa disso", async () => {
    const { sb, voo } = sbComVoo();
    await carregarEstadoCores(sb, ids(13), { concorrencia: 6 });
    expect(voo.maximo).toBe(6);
    expect(voo.emVoo).toBe(0);
  });

  it.each([1, 2, 5, 13, 40])("o teto vale para qualquer concorrencia (%i)", async (c) => {
    const { sb, voo } = sbComVoo();
    await carregarEstadoCores(sb, ids(13), { concorrencia: c });
    expect(voo.maximo).toBe(Math.min(c, 13));
  });

  it("sem opção, o teto é 6", async () => {
    const { sb, voo } = sbComVoo();
    await carregarEstadoCores(sb, ids(13));
    expect(voo.maximo).toBe(6);
  });

  it("concorrencia 0, negativa ou NaN vira 1 (nunca trava sem trabalhador)", async () => {
    for (const c of [0, -3, Number.NaN]) {
      const { sb, voo } = sbComVoo();
      const mapa = await carregarEstadoCores(sb, ids(4), { concorrencia: c });
      expect(mapa.size).toBe(4);
      expect(voo.maximo).toBe(1);
    }
  });

  it("concorrencia Infinity = todas as leituras de uma vez (o teto é o total de produtos); -Infinity vira 1", async () => {
    const todas = sbComVoo();
    const mapa = await carregarEstadoCores(todas.sb, ids(13), {
      concorrencia: Number.POSITIVE_INFINITY,
    });
    expect(mapa.size).toBe(13);
    expect(todas.voo.maximo).toBe(13);
    const uma = sbComVoo();
    await carregarEstadoCores(uma.sb, ids(13), { concorrencia: Number.NEGATIVE_INFINITY });
    expect(uma.voo.maximo).toBe(1);
  });

  it("concorrencia fracionária arredonda para baixo (2,9 → 2)", async () => {
    const { sb, voo } = sbComVoo();
    await carregarEstadoCores(sb, ids(13), { concorrencia: 2.9 });
    expect(voo.maximo).toBe(2);
  });

  it("onProgresso chega a (13, 13), contando de 1 em 1", async () => {
    const { sb } = sbComVoo();
    const marcas: [number, number][] = [];
    await carregarEstadoCores(sb, ids(13), {
      concorrencia: 6,
      onProgresso: (f, t) => marcas.push([f, t]),
    });
    expect(marcas).toHaveLength(13);
    expect(marcas.map(([f]) => f)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
    expect(marcas.every(([, t]) => t === 13)).toBe(true);
    expect(marcas[marcas.length - 1]).toEqual([13, 13]);
  });

  it("o mapa tem as 13 chaves, cada uma com as cores do seu produto", async () => {
    const { sb, chamadas } = sbComVoo();
    const mapa = await carregarEstadoCores(sb, ids(13), { concorrencia: 6 });
    expect([...mapa.keys()].sort()).toEqual([...ids(13)].sort());
    for (const id of ids(13)) {
      expect(mapa.get(id)).toEqual([linhaDoServidor(id)]);
    }
    // 1 chamada por produto, com o nome e o argumento da RPC
    expect(chamadas).toHaveLength(13);
    expect(chamadas.every((c) => c.fn === RPC)).toBe(true);
    expect(chamadas.map((c) => c.args)).toEqual(
      expect.arrayContaining(ids(13).map((id) => ({ _modelo_id: id }))),
    );
    expect(new Set(chamadas.map((c) => c.args._modelo_id)).size).toBe(13);
  });

  it("produto repetido na lista é lido uma vez só, e o total do progresso conta os distintos", async () => {
    const { sb, chamadas } = sbComVoo();
    const marcas: [number, number][] = [];
    const mapa = await carregarEstadoCores(sb, ["a", "b", "a", "b", "a"], {
      onProgresso: (f, t) => marcas.push([f, t]),
    });
    expect(chamadas).toHaveLength(2);
    expect([...mapa.keys()].sort()).toEqual(["a", "b"]);
    expect(marcas[marcas.length - 1]).toEqual([2, 2]);
  });

  it("lista vazia: mapa vazio, nenhuma chamada", async () => {
    const { sb, chamadas } = sbComVoo();
    const mapa = await carregarEstadoCores(sb, []);
    expect(mapa.size).toBe(0);
    expect(chamadas).toEqual([]);
  });

  it("produto sem cores (a RPC devolve []) entra no mapa com lista vazia", async () => {
    const { sb } = sbComVoo(() => ({ data: [] }));
    const mapa = await carregarEstadoCores(sb, ["a"]);
    expect(mapa.get("a")).toEqual([]);
  });

  it("completa as chaves que a RPC não mandou com null (a RPC real manda as 8)", async () => {
    const { sb } = sbComVoo(() => ({
      data: [{ variante_tecido_id: "vt", cor_id: "c", ordem: 2, foto_path: "t/x.jpg" }],
    }));
    const mapa = await carregarEstadoCores(sb, ["a"]);
    expect(mapa.get("a")).toEqual([
      {
        variante_tecido_id: "vt",
        produto_variante_id: null,
        cor_id: "c",
        cor_apelido_id: null,
        cor_nome: null,
        cor_apelido_nome: null,
        ordem: 2,
        foto_path: "t/x.jpg",
      },
    ]);
  });
});

describe("carregarEstadoCores: leitura que falha nunca vira 'sem foto' (P-57)", () => {
  const erro = { code: "42501", message: "mvf_sem_loja: usuario sem loja ativa" };

  it("uma RPC com erro faz a promessa rejeitar com o erro dela", async () => {
    const { sb } = sbComVoo((fn, args) =>
      args._modelo_id === "modelo-5" ? { error: erro } : { data: [] },
    );
    await expect(carregarEstadoCores(sb, ids(13), { concorrencia: 6 })).rejects.toBe(erro);
  });

  it("depois do erro nenhuma chamada nova começa, e a promessa só rejeita quando as em voo terminam", async () => {
    const { sb, chamadas, voo } = sbComVoo((_fn, args) =>
      args._modelo_id === "modelo-1" ? { error: erro } : { data: [] },
    );
    await expect(carregarEstadoCores(sb, ids(13), { concorrencia: 6 })).rejects.toBe(erro);
    expect(voo.emVoo).toBe(0); // nada ficou rodando em segundo plano
    const n = chamadas.length;
    expect(n).toBeLessThan(13);
    await new Promise((r) => setTimeout(r, 20));
    expect(chamadas).toHaveLength(n);
  });

  it("falha na 1ª leitura: as chamadas em voo que terminam depois NÃO reportam progresso (onProgresso nunca roda)", async () => {
    const { sb, voo } = sbComVoo((_fn, args) =>
      args._modelo_id === "modelo-1" ? { error: erro } : { data: [] },
    );
    const marcas: [number, number][] = [];
    await expect(
      carregarEstadoCores(sb, ids(13), {
        concorrencia: 6,
        onProgresso: (f, t) => marcas.push([f, t]),
      }),
    ).rejects.toBe(erro);
    expect(voo.emVoo).toBe(0);
    expect(marcas).toEqual([]);
  });

  it("falha na 3ª leitura: só aparecem as leituras que terminaram ANTES (1, 2), em ordem, e nada depois do erro", async () => {
    const { sb } = sbComVoo((_fn, args) =>
      args._modelo_id === "modelo-3" ? { error: erro } : { data: [] },
    );
    const marcas: [number, number][] = [];
    await expect(
      carregarEstadoCores(sb, ids(13), {
        concorrencia: 6,
        onProgresso: (f, t) => marcas.push([f, t]),
      }),
    ).rejects.toBe(erro);
    const n = marcas.length;
    // o que veio é uma contagem 1..n, sempre com o mesmo total, e só as 2 leituras anteriores à falha terminam antes dela
    expect(marcas).toEqual(Array.from({ length: n }, (_, i) => [i + 1, 13]));
    expect(n).toBeLessThanOrEqual(2);
    await new Promise((r) => setTimeout(r, 20));
    expect(marcas).toHaveLength(n);
  });

  it("uma RPC que lança também faz a promessa rejeitar", async () => {
    const falha = new Error("rede caiu");
    const sb = {
      rpc: async (_fn: string, args: Record<string, unknown>) => {
        if (args._modelo_id === "b") throw falha;
        return { data: [], error: null };
      },
    } as never;
    await expect(carregarEstadoCores(sb, ["a", "b", "c"])).rejects.toBe(falha);
  });

  it("resposta que não é uma lista (null, objeto) rejeita: não vira lista vazia", async () => {
    for (const data of [null, undefined, { acao: "criado" }, "[]", 7]) {
      const sb = { rpc: async () => ({ data, error: null }) } as never;
      await expect(carregarEstadoCores(sb, ["a"])).rejects.toThrow(/modelo_variante_fotos_listar/);
    }
  });

  it("linha da lista que não é objeto rejeita", async () => {
    const sb = { rpc: async () => ({ data: [null], error: null }) } as never;
    await expect(carregarEstadoCores(sb, ["a"])).rejects.toThrow(/modelo_variante_fotos_listar/);
  });
});
