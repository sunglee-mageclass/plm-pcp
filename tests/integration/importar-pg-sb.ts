// Helper de teste (integracao): um "cliente Supabase" MINIMO apoiado numa conexao `pg` DENTRO da txn revertida do teste, para rodar o
// pipeline REAL da Importacao (carregarLookups -> agregar -> analisarBanco -> importar -> rpc) contra a copia local, sem rede/PostgREST.
// Cobre so os formatos de consulta que o motor usa: `.from(t).select(cols).in()/.eq().order().range()/.maybeSingle()` (com embed
// `rel(a,b)`, to-one ou to-many) e `.rpc(nome, args)` com argumentos nomeados. Toda consulta roda como o PAPEL `authenticated`
// (RLS da loja do JWT ja posto na txn), igual ao PostgREST.
import type { Client } from "pg";

const IDENT = /^[a-z_][a-z0-9_]*$/i;
const ident = (s: string): string => {
  if (!IDENT.test(s)) throw new Error(`identificador invalido no fake sb: ${s}`);
  return `"${s}"`;
};

// relacao embedada -> FK. `um` = to-one (a FK fica no PAI); senao to-many (a FK fica na filha apontando p/ `id` do pai).
const EMBEDS: Record<string, { fk: string; um?: boolean }> = {
  empresas: { fk: "empresa_id", um: true },
  produto_acabado_variantes: { fk: "produto_acabado_id" },
  produto_importado_variantes: { fk: "produto_importado_id" },
  controle_qualidade: { fk: "cad_id" }, // Fase C: `lerShootingPorModelo` embute o CQ no `cad`
};

function dividirTopo(cols: string): string[] {
  const out: string[] = [];
  let nivel = 0;
  let atual = "";
  for (const ch of cols) {
    if (ch === "(") nivel++;
    if (ch === ")") nivel--;
    if (ch === "," && nivel === 0) { out.push(atual.trim()); atual = ""; } else atual += ch;
  }
  if (atual.trim()) out.push(atual.trim());
  return out;
}

function colunasSql(cols: string): string {
  return dividirTopo(cols)
    .map((tok) => {
      const m = tok.match(/^([a-z_][a-z0-9_]*)\((.*)\)$/is);
      if (!m) return `t.${ident(tok)}`;
      const [, rel, interno] = m;
      const e = EMBEDS[rel];
      if (!e) throw new Error(`embed sem mapa no fake sb: ${rel}`);
      const pares = dividirTopo(interno).map((c) => `'${c}', r.${ident(c)}`).join(", ");
      if (e.um) return `(SELECT json_build_object(${pares}) FROM public.${ident(rel)} r WHERE r.id = t.${ident(e.fk)}) AS ${ident(rel)}`;
      return `(SELECT coalesce(json_agg(json_build_object(${pares})), '[]'::json) FROM public.${ident(rel)} r WHERE r.${ident(e.fk)} = t.id) AS ${ident(rel)}`;
    })
    .join(", ");
}

type Resp = { data: unknown; error: { code: string; message: string } | null };

// O motor dispara consultas em paralelo (`Promise.all`) na MESMA conexao: cada uma faz SAVEPOINT + SET ROLE + consulta + RESET ROLE,
// que nao podem se intercalar. Fila por conexao => uma de cada vez.
const filas = new WeakMap<Client, Promise<unknown>>();
function emFila<T>(c: Client, fn: () => Promise<T>): Promise<T> {
  const ant = filas.get(c) ?? Promise.resolve();
  const p = ant.then(fn, fn);
  filas.set(c, p.catch(() => undefined));
  return p;
}
const comoAuthenticated = (c: Client, sql: string, params: unknown[]) => emFila(c, () => comoAuthenticatedSerial(c, sql, params));

async function comoAuthenticatedSerial(c: Client, sql: string, params: unknown[]): Promise<{ rows: Record<string, unknown>[] }> {
  await c.query("SAVEPOINT fake_sb");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params as never[]);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT fake_sb");
    return { rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT fake_sb");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT fake_sb");
    throw e;
  }
}
const erro = (e: unknown): Resp => ({ data: null, error: { code: String((e as { code?: string }).code ?? ""), message: String((e as { message?: string }).message ?? e) } });

/** Registro das chamadas a `rpc` (nome + argumentos), p/ o teste conferir o que foi (ou nao foi) enviado ao banco. */
export type ChamadaPg = { fn: string; args: Record<string, unknown> };

export function sbSobrePg(c: Client, chamadas: ChamadaPg[] = []) {
  return {
    from(tabela: string) {
      let cols = "*";
      const onde: string[] = [];
      const params: unknown[] = [];
      let ordem = ""; // sem ordem implicita: o motor sempre pede `.order("id")` quando pagina
      let limite = "";
      const consulta = (unica: boolean): Promise<Resp> => {
        const sql =
          `SELECT ${cols === "*" ? "t.*" : colunasSql(cols)} FROM public.${ident(tabela)} t` +
          (onde.length ? ` WHERE ${onde.join(" AND ")}` : "") +
          (ordem ? ` ORDER BY ${ordem}` : "") + (unica ? " LIMIT 1" : limite);
        return comoAuthenticated(c, sql, params).then(
          (r) => ({ data: unica ? (r.rows[0] ?? null) : r.rows, error: null }),
          (e) => erro(e),
        );
      };
      const q: Record<string, unknown> = {
        select: (cs: string) => { cols = cs; return q; },
        eq: (col: string, v: unknown) => { params.push(v); onde.push(`t.${ident(col)} = $${params.length}`); return q; },
        in: (col: string, vs: unknown[]) => { params.push(vs); onde.push(`t.${ident(col)} = ANY($${params.length})`); return q; },
        order: (col: string) => { ordem = `t.${ident(col)}`; return q; },
        range: (de: number, ate: number) => { limite = ` LIMIT ${ate - de + 1} OFFSET ${de}`; return q; },
        maybeSingle: () => consulta(true),
        then: (res: (v: Resp) => unknown, rej?: (e: unknown) => unknown) => consulta(false).then(res, rej),
      };
      return q;
    },
    async rpc(fn: string, args: Record<string, unknown> = {}): Promise<Resp> {
      chamadas.push({ fn, args });
      const nomes = Object.keys(args);
      // jsonb: objeto/array vai como texto JSON; EXCETO `_modelo_ids` (uuid[]), que o node-pg ja manda como array nativo.
      const vals = nomes.map((n) => (n === "_modelo_ids" ? args[n] : args[n] !== null && typeof args[n] === "object" ? JSON.stringify(args[n]) : args[n]));
      const lista = nomes.map((n, i) => `${ident(n)} => $${i + 1}`).join(", ");
      try {
        // funcao que retorna SET (TABLE...) = o PostgREST devolve um ARRAY de linhas; escalar/jsonb = o valor.
        const set = (await emFila(c, () => c.query("SELECT bool_or(proretset) AS s FROM pg_proc WHERE proname = $1 AND pronamespace = 'public'::regnamespace", [fn]))).rows[0]?.s === true;
        if (set) {
          const r = await comoAuthenticated(c, `SELECT * FROM public.${ident(fn)}(${lista})`, vals);
          return { data: r.rows, error: null };
        }
        const r = await comoAuthenticated(c, `SELECT public.${ident(fn)}(${lista}) AS r`, vals);
        return { data: r.rows[0]?.r ?? null, error: null };
      } catch (e) {
        return erro(e);
      }
    },
  } as never;
}
