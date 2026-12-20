// Fake do cliente Supabase para os testes da Importação: `from(tabela).select().eq().order().range()` devolve as linhas
// fornecidas (com paginação por `range` e filtro `eq`), `maybeSingle()` devolve a 1ª, e `rpc(fn, args)` registra a chamada
// e devolve o que `respostaRpc` mandar (default `{ acao: "criado" }`). Sem rede, sem banco.
export type ChamadaRpc = { fn: string; args: Record<string, unknown> };

export function fakeSbTabelas(
  tabelas: Record<string, unknown[]>,
  opts: {
    respostaRpc?: (fn: string, args: Record<string, unknown>) => { data?: unknown; error?: unknown };
    chamadas?: ChamadaRpc[];
    /** quantas consultas `select` foram feitas por tabela (p/ provar leitura em lote, sem N+1). */
    consultas?: Record<string, number>;
  } = {},
) {
  const chamadas = opts.chamadas ?? [];
  const consultas = opts.consultas ?? {};
  return {
    from(tabela: string) {
      const rows = (tabelas[tabela] ?? []) as Record<string, unknown>[];
      const filtros: ((r: Record<string, unknown>) => boolean)[] = [];
      let de = 0;
      let ate = Infinity;
      const q: Record<string, unknown> = {
        select: () => {
          consultas[tabela] = (consultas[tabela] ?? 0) + 1;
          return q;
        },
        eq: (col: string, v: unknown) => {
          filtros.push((r) => r[col] === v);
          return q;
        },
        in: (col: string, vs: unknown[]) => {
          filtros.push((r) => vs.includes(r[col]));
          return q;
        },
        order: () => q,
        range: (a: number, b: number) => {
          de = a;
          ate = b;
          return q;
        },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
          Promise.resolve({ data: rows.filter((r) => filtros.every((f) => f(r))).slice(de, ate + 1), error: null }).then(res, rej),
      };
      return q;
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      chamadas.push({ fn, args });
      const r = opts.respostaRpc?.(fn, args);
      return { data: r?.data ?? { acao: "criado" }, error: r?.error ?? null };
    },
  } as never;
}
