// E1 / Debugger O-1 (Deploy A): migration 20261231330000_e1_replicar_vaga_com_dados (+ inverso em supabase/rollback/). O "Replicar card(s)" do Plan. Tecido escolhia a 1ª vaga SEM card do bucket e APAGAVA os materiais
// dela — o plano que a pessoa digitou (tecido, cor, peças e a confirmação da sobra) sumia. Agora a vaga com DADOS da pessoa não conta como livre: a réplica vai para a próxima vaga VAZIA e, sem nenhuma vazia, para uma
// vaga NOVA (o "sem vaga livre" de sempre). Só catálogo (1 CREATE OR REPLACE).
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx); a migration é aplicada DENTRO da txn pelo harness (aplicarArquivo: sem BEGIN/COMMIT, NUNCA \i) e a cópia NÃO a recebe de forma permanente.
import { describe, it, expect } from "vitest";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { E1_MIGS, aplicaE1, voltaE1SePreciso, e1Viva } from "./e1-helpers";
import { E1_MD5 } from "./e1-dados";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const M330 = E1_MIGS.find((m) => m.id === "330000")!;
const MIG = M330.mig;
const DOWN = M330.down;
const SIG = "public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)";
const ANTES = E1_MD5["330000"][SIG].antes!;
const DEPOIS = E1_MD5["330000"][SIG].depois;
const ACL = ["postgres=X/postgres", "service_role=X/postgres"];

const md5Fn = async (c: PgClient, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const aclDe = async (c: PgClient, sig: string): Promise<string[]> =>
  (await um<{ a: string[] | null }>(c, "SELECT ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [sig])).a ?? [];

async function falha(c: PgClient, fn: () => Promise<unknown>): Promise<{ code: string; msg: string } | null> {
  await c.query("SAVEPOINT o1_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT o1_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT o1_t");
    await c.query("RELEASE SAVEPOINT o1_t");
    const er = e as { code?: string; message?: string };
    return { code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}

/** A 176000 (a base: o texto de HOJE da função) + a 330000 vivas NESTA txn. */
async function prepara(c: PgClient): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '240s'");
  await aplicaE1(c, "176000");
  await voltaE1SePreciso(c, "180000"); // se a cópia já tiver a 330000 viva, volta primeiro (LIFO) — e a aplica de novo abaixo
  await aplicarArquivo(c, MIG);
  expect(await md5Fn(c, SIG)).toBe(DEPOIS);
}

// ───────────────────────────────────────────── cenário: 1 bucket (coleção destino) com N vagas + 1 card origem ─────────────────────────────────────────────
/** `fk`: a coluna é uma FK do slot (categoria do produto, categoria do tecido, família): o `cenario` cria o pai e grava o id gerado — o `cols` resolvido volta em `Cenario.cols` para o assert. */
type FkVaga = "categoria_id" | "categoria_tecido_id" | "mix_id";
type Vaga = { idx: number; cols?: Record<string, unknown>; material?: boolean; oc?: boolean; fk?: FkVaga };
type Cenario = { col: string; origem: string; slots: string[]; cols: Record<string, unknown>[] };
const COLS_JSON = new Set(["proporcoes", "custo_simulado", "custos_adicionais"]);
async function cenario(c: PgClient, vagas: Vaga[]): Promise<Cenario> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const suf = Math.random().toString(36).slice(2, 8);
    const col = await id(`INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST-O1 col ${suf}`]);
    const plan = await id(`INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, col]);
    const sub = await id(`INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 0) RETURNING id`, [T, plan]);
    const lin = await id(`INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 0) RETURNING id`, [T, sub]);
    const slots: string[] = [];
    const colsResolvidas: Record<string, unknown>[] = [];
    for (const v of vagas) {
      const resolvidas: Record<string, unknown> = { ...(v.cols ?? {}) };
      if (v.fk === "categoria_id") resolvidas.categoria_id = await id(`INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST-O1 cat ${suf} ${v.idx}`]);
      if (v.fk === "categoria_tecido_id") resolvidas.categoria_tecido_id = await id(`INSERT INTO public.categorias_tecido (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST-O1 cat tecido ${suf} ${v.idx}`]);
      if (v.fk === "mix_id") resolvidas.mix_id = await id(`INSERT INTO public.colecao_mixes (tenant_id, colecao_id, nome) VALUES ($1, $2, $3) RETURNING id`, [T, col, `ITEST-O1 familia ${suf} ${v.idx}`]);
      colsResolvidas.push(resolvidas);
      const cols = Object.entries(resolvidas);
      const nomes = ["tenant_id", "linha_ref_id", "slot_index", ...cols.map(([k]) => k)];
      const ph = nomes.map((_, i) => `$${i + 1}${i >= 3 && COLS_JSON.has(cols[i - 3][0]) ? "::jsonb" : ""}`);
      const vals = [T, lin, v.idx, ...cols.map(([k, x]) => (COLS_JSON.has(k) ? JSON.stringify(x) : x))];
      const s = await id(`INSERT INTO public.plan_tecido_slots (${nomes.join(", ")}) VALUES (${ph.join(", ")}) RETURNING id`, vals);
      if (v.material) await c.query(`INSERT INTO public.plan_tecido_materiais (tenant_id, slot_id, tipo, numero, consumo, loss_percent, ordem) VALUES ($1, $2, 'tecido', 1, 1, 0, 0)`, [T, s]);
      if (v.oc) {
        const oc = await id(`INSERT INTO public.ocs_tecido (tenant_id, numero_pedido) VALUES ($1, $2) RETURNING id`, [T, `ITEST-O1-${suf}`]);
        await c.query(`INSERT INTO public.plan_tecido_slot_oc (tenant_id, colecao_id, slot_id, oc_tecido_id) VALUES ($1, $2, $3, $4)`, [T, col, s, oc]);
      }
      slots.push(s);
    }
    const origem = await id(`INSERT INTO public.modelos (tenant_id, nome, origem, tamanho_tipo) VALUES ($1, $2, 'interno', 'letra') RETURNING id`, [T, `ITEST-O1 origem ${suf}`]);
    return { col, origem, slots, cols: colsResolvidas };
  });
}
type Replica = { origem_modelo_id: string; novo_modelo_id: string; slot_id: string };
async function replica(c: PgClient, k: Cenario): Promise<Replica> {
  await comoUsuario(c); // os gatilhos da loja leem o usuário (get_user_tenant_id); o core roda como o servidor
  const r = (await um<{ r: Replica[] }>(c, "SELECT public._replicar_cards_plan_tecido_core($1, $2, NULL::uuid, ARRAY[$3]::uuid[], NULL::integer) AS r", [T, k.col, k.origem])).r;
  expect(r).toHaveLength(1);
  return r[0];
}
const vagaDe = async (c: PgClient, slot: string) =>
  um<{ modelo_id: string | null; materiais: number; ocs: number; slot_index: number }>(
    c,
    `SELECT modelo_id, (SELECT count(*)::int FROM public.plan_tecido_materiais WHERE slot_id = s.id) AS materiais, (SELECT count(*)::int FROM public.plan_tecido_slot_oc WHERE slot_id = s.id) AS ocs, slot_index FROM public.plan_tecido_slots s WHERE id = $1`,
    [slot],
  );
const nSlots = async (c: PgClient, col: string): Promise<number> =>
  (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.plan_tecido_slots s JOIN public.plan_tecido_linhas l ON l.id = s.linha_ref_id JOIN public.plan_tecido_subcolecoes sc ON sc.id = l.sub_id JOIN public.plan_tecido p ON p.id = sc.plan_id WHERE p.colecao_id = $1`, [col])).n;

// "dado da pessoa": cada um, SOZINHO, tira a vaga da lista de livres
const DADOS: { nome: string; v: Omit<Vaga, "idx"> }[] = [
  { nome: "material do plano", v: { material: true } },
  { nome: "vínculo de OC", v: { oc: true } },
  { nome: "nome", v: { cols: { nome: "Vestido da Ana" } } },
  { nome: "preço de venda", v: { cols: { preco_venda: 199.9 } } },
  { nome: "proporção", v: { cols: { proporcoes: { "34|PPP": 1, "36|PP": 2 } } } },
  { nome: "custo simulado", v: { cols: { custo_simulado: { tecido: 12 } } } },
  { nome: "custo de terceirizados", v: { cols: { custo_terceirizados_previsto: 15 } } },
  { nome: "custos adicionais", v: { cols: { custos_adicionais: [{ descricao: "botão", valor: 3 }] } } },
  { nome: "fotos de referência", v: { cols: { referencia_paths: ["ref/a.jpg"] } } },
  { nome: "'Tamanho em'", v: { cols: { tamanho_tipo: "numero" } } },
  { nome: "status reprovado", v: { cols: { status: "reprovado" } } },
  // as 3 FKs do slot (Debugger re-revisão M-2): cada uma, SOZINHA, também conta como dado da pessoa
  { nome: "categoria do produto (categoria_id)", v: { fk: "categoria_id" } },
  { nome: "categoria do tecido (categoria_tecido_id)", v: { fk: "categoria_tecido_id" } },
  { nome: "família (mix_id)", v: { fk: "mix_id" } },
];
// sem dado de verdade: seguem LIVRES (reaproveitáveis)
const SEM_DADO: { nome: string; v: Omit<Vaga, "idx"> }[] = [
  { nome: "vaga pura", v: {} },
  { nome: "nome só com espaços", v: { cols: { nome: "   " } } },
  { nome: "proporção {}", v: { cols: { proporcoes: {} } } },
  { nome: "custo simulado {}", v: { cols: { custo_simulado: {} } } },
  { nome: "custos adicionais []", v: { cols: { custos_adicionais: [] } } },
  { nome: "custo de terceirizados 0", v: { cols: { custo_terceirizados_previsto: 0 } } },
  { nome: "referencia_paths vazio", v: { cols: { referencia_paths: [] } } },
  { nome: "usar_estoque (flag inerte)", v: { cols: { usar_estoque: true } } },
];

describe.skipIf(!RODA)("E1 / Debugger O-1 — o Replicar não reaproveita vaga com dados da pessoa (20261231330000)", () => {
  // ───────────────────────────────────────────── o COMPORTAMENTO ─────────────────────────────────────────────
  it("vaga COM material (a do O-1) + vaga vazia: a réplica vai para a VAZIA; a vaga com dados fica intacta (materiais e sem card)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const k = await cenario(c, [{ idx: 0, material: true, cols: { nome: "Plano da Ana" } }, { idx: 1 }]);
      const r = await replica(c, k);
      expect(r.slot_id).toBe(k.slots[1]);
      expect(await vagaDe(c, k.slots[0])).toMatchObject({ modelo_id: null, materiais: 1 });
      expect((await vagaDe(c, k.slots[1])).modelo_id).toBe(r.novo_modelo_id);
      expect(await nSlots(c, k.col)).toBe(2); // nenhuma vaga nova
    });
  });

  it("SÓ vagas com dados (nenhuma vazia): cria uma vaga NOVA em max+1 (o 'sem vaga livre' de sempre) e NENHUMA vaga com dados é tocada", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const k = await cenario(c, [{ idx: 0, material: true }, { idx: 3, cols: { preco_venda: 50 } }]);
      const r = await replica(c, k);
      expect(k.slots).not.toContain(r.slot_id);
      const nova = await vagaDe(c, r.slot_id);
      expect(nova).toMatchObject({ modelo_id: r.novo_modelo_id, slot_index: 4 });
      expect(await vagaDe(c, k.slots[0])).toMatchObject({ modelo_id: null, materiais: 1 });
      expect(await vagaDe(c, k.slots[1])).toMatchObject({ modelo_id: null });
      expect(await nSlots(c, k.col)).toBe(3);
    });
  });

  it("vaga VAZIA é usada (a 1ª por slot_index, como antes): sem vaga nova; as 2 vazias — a de menor slot_index", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const k = await cenario(c, [{ idx: 5 }, { idx: 2 }]);
      const r = await replica(c, k);
      expect(r.slot_id).toBe(k.slots[1]); // idx 2 < idx 5
      expect(await nSlots(c, k.col)).toBe(2);
    });
  });

  for (const d of DADOS) {
    it(`dado da pessoa = ${d.nome}: a vaga NÃO é reaproveitada (vai para a próxima vazia) e o dado fica`, async () => {
      await withTx(async (c) => {
        await prepara(c);
        const k = await cenario(c, [{ idx: 0, ...d.v }, { idx: 1 }]);
        const r = await replica(c, k);
        expect(r.slot_id, d.nome).toBe(k.slots[1]);
        const v0 = await vagaDe(c, k.slots[0]);
        expect(v0.modelo_id).toBeNull();
        if (d.v.material) expect(v0.materiais).toBe(1);
        if (d.v.oc) expect(v0.ocs).toBe(1);
        for (const [col, valor] of Object.entries(k.cols[0])) {
          const got = (await um<{ v: unknown }>(c, `SELECT to_jsonb(s)->$2 AS v FROM public.plan_tecido_slots s WHERE id = $1`, [k.slots[0], col])).v;
          expect(got, `${d.nome}: ${col}`).toEqual(valor);
        }
        if (d.v.fk) expect(k.cols[0][d.v.fk], `${d.nome}: o pai da FK foi criado`).toEqual(expect.any(String));
      });
    });
  }

  for (const d of SEM_DADO) {
    it(`sem dado de verdade (${d.nome}): a vaga segue LIVRE — é reaproveitada (nenhuma vaga nova)`, async () => {
      await withTx(async (c) => {
        await prepara(c);
        const k = await cenario(c, [{ idx: 0, ...d.v }]);
        const r = await replica(c, k);
        expect(r.slot_id).toBe(k.slots[0]);
        expect(await nSlots(c, k.col)).toBe(1);
      });
    });
  }

  // ───────────────────────────────────────────── a MIGRATION: ACL, só catálogo, idempotente, volta, guarda ─────────────────────────────────────────────
  it("ida: a função sai do md5 ANTES (o DEPOIS da 176000) para o DEPOIS registrado; ACL/atributos iguais (só service_role); só catálogo (nenhuma trava de tabela nova); e1Viva; 2ª ida no-op", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '240s'");
      await aplicaE1(c, "176000");
      await voltaE1SePreciso(c, "180000");
      expect(await md5Fn(c, SIG)).toBe(ANTES);
      expect(await e1Viva(c, M330)).toBe(false);
      const aclAntes = await aclDe(c, SIG);
      expect(aclAntes).toEqual(ACL);
      const attr = async () => (await um<{ a: string }>(c, "SELECT p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [SIG])).a;
      const atributosAntes = await attr();
      const locks = async (): Promise<string[]> =>
        (await c.query(`SELECT cl.relname || ':' || l.mode AS x FROM pg_locks l JOIN pg_class cl ON cl.oid = l.relation WHERE l.pid = pg_backend_pid() AND cl.relnamespace = 'public'::regnamespace AND cl.relkind IN ('r','p','i') AND l.mode <> 'AccessShareLock'`)).rows.map((r) => r.x as string);
      const antes = await locks();
      await aplicarArquivo(c, MIG);
      expect((await locks()).filter((x) => !antes.includes(x))).toEqual([]); // só função: nenhuma trava de tabela
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      expect(await aclDe(c, SIG)).toEqual(aclAntes);
      expect(await attr()).toBe(atributosAntes);
      expect(await e1Viva(c, M330)).toBe(true);
      await aplicarArquivo(c, MIG); // 2ª ida: idempotente
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      // o texto novo cita o predicado e a tabela dos vínculos de OC
      const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG])).s;
      expect(src).toContain("exists (select 1 from plan_tecido_slot_oc so where so.slot_id = sl.id)");
    });
  });

  it("volta: o _down devolve o ANTES (md5 6fd60697, o DEPOIS da 176000) e é idempotente; ida de novo; o harness desfaz LIFO (voltaE1SePreciso) e e1Viva acompanha", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, DOWN);
      expect(await md5Fn(c, SIG)).toBe(ANTES);
      expect(await aclDe(c, SIG)).toEqual(ACL);
      await aplicarArquivo(c, DOWN); // _down idempotente
      expect(await md5Fn(c, SIG)).toBe(ANTES);
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG)).toBe(DEPOIS);
      expect(await e1Viva(c, M330)).toBe(true);
      await voltaE1SePreciso(c, "180000"); // a 330000 sai (LIFO); a trava/176000 ficam
      expect(await e1Viva(c, M330)).toBe(false);
      expect(await md5Fn(c, SIG)).toBe(ANTES);
    });
  });

  it("comportamento antigo na volta: com o _down aplicado a vaga com dados volta a ser reaproveitada (é o que o _down devolve — a regra nova some junto)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, DOWN);
      const k = await cenario(c, [{ idx: 0, material: true }, { idx: 1 }]);
      const r = await replica(c, k);
      expect(r.slot_id).toBe(k.slots[0]); // o ANTES: a 1ª vaga sem card, com ou sem dados
    });
  });

  it("guarda: texto desconhecido da função = P0001 replicar330_fn (ida) e replicar330_down (volta); nada muda", async () => {
    await withTx(async (c) => {
      await prepara(c);
      // uma versão "de outra frente": a função com um comentário a mais (md5 diferente de ANTES e DEPOIS)
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG])).d;
      await c.query(def.replace("begin\n", "begin\n  -- outra frente\n"));
      const estranho = await md5Fn(c, SIG);
      expect(estranho).not.toBe(DEPOIS);
      expect(await falha(c, () => aplicarArquivo(c, MIG))).toMatchObject({ code: "P0001", msg: expect.stringContaining("replicar330_fn") });
      expect(await falha(c, () => aplicarArquivo(c, DOWN))).toMatchObject({ code: "P0001", msg: expect.stringContaining("replicar330_down") });
      expect(await md5Fn(c, SIG)).toBe(estranho);
    });
  });

  it("registro: E1_MD5['330000'] tem o ANTES = o DEPOIS da 176000 e o DEPOIS = o texto do arquivo; md5E1Sucessor dos pinos antigos acompanha a cadeia até a 330000", async () => {
    const { md5E1Sucessor } = await import("./e1-helpers");
    expect(ANTES).toBe(E1_MD5["176000"][SIG].depois);
    expect(md5E1Sucessor(SIG, E1_MD5["140000"][SIG].antes!).at(-1)).toBe(DEPOIS);
    expect(md5E1Sucessor(SIG, ANTES)).toEqual([ANTES, DEPOIS]);
  });
});
