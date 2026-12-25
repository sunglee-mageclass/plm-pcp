// Achados MÉDIOS — release R14, kanban #7 (P-190 A, dono 01/out). Migration 20261024100000_kanban_reprovado_nao_passa_gate.sql.
//   Reprovado é EXCEÇÃO à decisão 10: com a chave do Kanban automático LIGADA, card em 'reprovado' NUNCA revela a REF nem
//   passa no gate da Explosão (a posição DERIVADA não vale para ele) — SQL _kanban_status_gate / revela_ref do
//   _kanban_aplicar / kanban_previa_recalculo e TS statusParaGate (anti-drift pela fixture GATE_CASOS). Outras colunas
//   manuais seguem pela posição derivada.
// Txn revertida (BEGIN…ROLLBACK): nada é gravado. Reescreve a config da Loja Teste DENTRO da txn → só na CÓPIA LOCAL.
// Fixture ausente = FALHA (nunca passa calado).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, comoUsuario, um, TENANT_TESTE, ehBancoLocal } from "./db";
import { BOARD_GATE, GATE_CASOS, REQS_GATE } from "../fixtures/kanban-auto-casos";
import { statusParaGate, type Derivacao } from "../../src/lib/kanban-auto";
import { OBRIG_998500_MD5 } from "./obrig-saida-dados";

const LOCAL = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const HOJE = "2026-09-01";
// condição do kanban -> coluna de `modelos` que a satisfaz (a equipe saiu do kanban por data: data_piloto1/2 deram lugar a 2 condições
// de coluna simples — Data de Lançamento e Coleção — só para dar etapas distintas ao board sintético)
const CAMPOS_COND: Record<string, string> = {
  data_desenho_tecnico: "data_desenho_tecnico",
  data_lancamento_preenchida: "data_lancamento",
  colecao_preenchida: "colecao",
  data_aprovacao: "data_aprovacao",
};

// [leves L3 fix round 1] a 20261027140000 (reprovado no PLANEJAMENTO, P-213 A) redefine as 3 por cima desta — aceita o texto
// da R14 OU o da L3 (a L3 só ACRESCENTA a regra do Planejamento; o resto é o da R14).
const MD5_DEPOIS: Record<string, string[]> = {
  "_kanban_status_gate(uuid,uuid,text)": ["635c7bbad3a3db2779f68fd1c5c8a954", "44a0ebe16970322eefa949dce8c2f38f"],
  "_kanban_aplicar(uuid,uuid[],text,uuid)": ["9c50c6700d5bedc22b53ee95466d43f4", "d20c6f9404028c20f8336799743f234a"],
  "kanban_previa_recalculo(jsonb)": ["1ed117822a5dc7b5a3f54559ba68b89b", "fdbc2039870d90a0277c20f859084259"],
  // a 20261231998500 (campos obrigatórios, Task 6B) capa a derivação pelo teto do card: aceita o texto da R14 OU o dela
  "_kanban_derivar_lote(uuid,uuid[],jsonb)": ["0755d9ad499379295ba24c7a669daa76", OBRIG_998500_MD5.derivarLote.depois],
};

async function chave(c: Client, ligada: boolean) {
  await c.query(`SELECT set_config('app.kanban_chave', 'rpc', true)`);
  try {
    await c.query(`UPDATE public.tenant_config SET kanban_automatico = $2 WHERE tenant_id = $1`, [
      T,
      ligada,
    ]);
  } finally {
    await c.query(`SELECT set_config('app.kanban_chave', '', true)`);
  }
}
/** Board sintético da Loja Teste NA TXN: 'reprovado' DEPOIS de etapa_c (a etapa da REF e da Explosão). */
type OptsBoard = {
  board?: string[];
  reqs?: Record<string, string[]>;
  revCols?: string[];
  revReqs?: Record<string, string[]>;
};
async function configurarBoard(c: Client, o: OptsBoard = {}) {
  await chave(c, false);
  const r = await c.query(
    `UPDATE public.tenant_config
        SET status_kanban = $2::jsonb, kanban_requisitos = $3::jsonb, kanban_requisitos_excecoes = '{}'::jsonb,
            revenda_kanban_colunas = $4::jsonb, revenda_kanban_requisitos = $5::jsonb,
            ref_exibir_status = 'etapa_c', explosao_envio_status = 'etapa_c'
      WHERE tenant_id = $1`,
    [
      T,
      JSON.stringify(o.board ?? BOARD_GATE),
      JSON.stringify(o.reqs ?? REQS_GATE),
      JSON.stringify(o.revCols ?? []),
      JSON.stringify(o.revReqs ?? {}),
    ],
  );
  if (r.rowCount !== 1) throw new Error("fixture ausente: tenant_config da Loja Teste");
}
async function comoSistema<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  await c.query(`SELECT set_config('app.kanban_sistema', 'teste', true)`);
  try {
    return await fn();
  } finally {
    await c.query(`SELECT set_config('app.kanban_sistema', '', true)`);
  }
}
async function novoModelo(c: Client, campos: Record<string, unknown> = {}): Promise<string> {
  const base = await um<{ c: string | null; s: string | null } | undefined>(
    c,
    `SELECT categoria_principal_id AS c, subcategoria1_id AS s FROM public.modelos
      WHERE tenant_id = $1 AND categoria_principal_id IS NOT NULL AND subcategoria1_id IS NOT NULL LIMIT 1`,
    [T],
  );
  if (!base?.c || !base?.s)
    throw new Error("fixture ausente: modelo com categoria+subcategoria na Loja Teste");
  const cols: Record<string, unknown> = {
    tenant_id: T,
    nome: "R14 reprovado gate",
    ordem_criacao_enviada: true,
    status_desenvolvimento: "entrada",
    categoria_principal_id: base.c,
    subcategoria1_id: base.s,
    ...campos,
  };
  const nomes = Object.keys(cols);
  const r = await um<{ id: string }>(
    c,
    `INSERT INTO public.modelos (${nomes.join(", ")}) VALUES (${nomes.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
    Object.values(cols),
  );
  return r.id;
}
async function setar(c: Client, id: string, campos: Record<string, unknown>) {
  const nomes = Object.keys(campos);
  await c.query(
    `UPDATE public.modelos SET ${nomes.map((n, i) => `${n} = $${i + 2}`).join(", ")} WHERE id = $1`,
    [id, ...Object.values(campos)],
  );
}
async function lerModelo(c: Client, id: string) {
  return um<{ status: string | null; ref: string | null; ref_auto: string | null }>(
    c,
    `SELECT status_desenvolvimento AS status, ref, ref_auto FROM public.modelos WHERE id = $1`,
    [id],
  );
}
/** Simula o COMMIT p/ o constraint trigger adiado (fila do motor) e volta ao modo adiado. */
async function imediato(c: Client) {
  await c.query("SET CONSTRAINTS ALL IMMEDIATE");
  await c.query("SET CONSTRAINTS ALL DEFERRED");
}
async function gate(c: Client, M: string, status: string): Promise<string | null> {
  return (
    await um<{ g: string | null }>(c, `SELECT public._kanban_status_gate($1, $2, $3) AS g`, [
      T,
      M,
      status,
    ])
  ).g;
}
/** Card com as condições dadas, REF escondida (ref = '' com ref_auto), já fixado no status pedido SEM passar pelo motor. */
async function cardFixado(
  c: Client,
  cond: Record<string, boolean>,
  status: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const campos: Record<string, unknown> = { ...extra };
  for (const [k, col] of Object.entries(CAMPOS_COND)) if (cond[k]) campos[col] = HOJE;
  const M = await comoSistema(c, () => novoModelo(c, campos));
  await comoSistema(c, () =>
    c.query(`UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1`, [M, status]),
  );
  // 2º UPDATE só de ref: fn_modelo_ref_auto não age (nada relevante mudou) → a REF fica escondida
  await comoSistema(c, () => c.query(`UPDATE public.modelos SET ref = '' WHERE id = $1`, [M]));
  const m = await lerModelo(c, M);
  if ((m.ref ?? "") !== "" || (m.ref_auto ?? "") === "")
    throw new Error("fixture: card de teste sem ref_auto ou com REF já revelada");
  return M;
}
async function erroDe(p: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await p;
  } catch (e: unknown) {
    const pe = e as { code?: string; message?: string };
    return { code: String(pe.code), message: String(pe.message) };
  }
  throw new Error("esperava recusa, mas a chamada passou");
}

describe.skipIf(!hasDb)("R14 kanban #7 — md5 e ACL (20261024100000)", () => {
  it("as 3 funções estão com o texto da migration e _kanban_derivar_lote intocada", async () => {
    await withTx(async (c) => {
      for (const [sig, md5] of Object.entries(MD5_DEPOIS)) {
        const r = await um<{ m: string | null }>(
          c,
          `SELECT CASE WHEN to_regprocedure($1) IS NULL THEN NULL ELSE md5(pg_get_functiondef(to_regprocedure($1))) END AS m`,
          ["public." + sig],
        );
        expect(md5, sig).toContain(r.m);
      }
    });
  });
  it("inv. #9: internos sem EXECUTE p/ PUBLIC/anon/authenticated; a prévia com authenticated e sem anon/PUBLIC", async () => {
    await withTx(async (c) => {
      for (const sig of [
        "_kanban_status_gate(uuid,uuid,text)",
        "_kanban_aplicar(uuid,uuid[],text,uuid)",
        "_kanban_derivar_lote(uuid,uuid[],jsonb)",
      ]) {
        const r = await um<{ a: boolean; u: boolean; p: boolean }>(
          c,
          `SELECT has_function_privilege('anon', $1::regprocedure, 'EXECUTE') a,
                  has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') u,
                  EXISTS (SELECT 1 FROM pg_proc p, aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) x
                           WHERE p.oid = $1::regprocedure AND x.grantee = 0 AND x.privilege_type = 'EXECUTE') p`,
          ["public." + sig],
        );
        expect([r.a, r.u, r.p], sig).toEqual([false, false, false]);
      }
      const p = await um<{ a: boolean; u: boolean; pub: boolean }>(
        c,
        `SELECT has_function_privilege('anon', 'public.kanban_previa_recalculo(jsonb)'::regprocedure, 'EXECUTE') a,
                has_function_privilege('authenticated', 'public.kanban_previa_recalculo(jsonb)'::regprocedure, 'EXECUTE') u,
                EXISTS (SELECT 1 FROM pg_proc p, aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) x
                         WHERE p.oid = 'public.kanban_previa_recalculo(jsonb)'::regprocedure AND x.grantee = 0
                           AND x.privilege_type = 'EXECUTE') pub`,
      );
      expect([p.a, p.u, p.pub]).toEqual([false, true, false]);
    });
  });
});

describe.skipIf(!LOCAL)(
  "R14 kanban #7 — anti-drift GATE_CASOS: SQL _kanban_status_gate × TS statusParaGate",
  () => {
    it("fixture não está vazia (anti-calado)", () => {
      expect(GATE_CASOS.length).toBeGreaterThanOrEqual(7);
    });
    for (const g of GATE_CASOS) {
      it(g.nome, async () => {
        await withTx(async (c) => {
          await c.query("SET LOCAL lock_timeout = '3s'");
          await configurarBoard(c);
          const M = await cardFixado(c, g.cond, g.status);
          if (g.plan) await comoSistema(c, () => c.query(`UPDATE public.modelos SET status_planejamento = $2 WHERE id = $1`, [M, g.plan]));
          await chave(c, g.ligado);
          const sql = await gate(c, M, g.status);
          // a derivação vem do SQL (mesma que o card recebe na tela); o TS decide o gate em cima dela
          const d = await um<{
            derivavel: boolean;
            entrada: string | null;
            alvo: string | null;
            resultado: string | null;
            fixado: boolean;
            primeira_falha: string | null;
            faltando: string[];
          }>(
            c,
            `SELECT derivavel, entrada, alvo, resultado, fixado, primeira_falha, faltando FROM public._kanban_derivar_lote($1, ARRAY[$2]::uuid[])`,
            [T, M],
          );
          const der: Derivacao = {
            derivavel: d.derivavel,
            entrada: d.entrada,
            alvo: d.alvo,
            resultado: d.resultado,
            fixado: d.fixado,
            primeiraFalha: d.primeira_falha,
            faltando: d.faltando,
          };
          expect(sql).toBe(g.esperado);
          expect(statusParaGate(g.ligado, der, g.status, g.plan)).toBe(sql);
        });
      });
    }
  },
);

describe.skipIf(!LOCAL)(
  "R14 kanban #7 — reprovado fixado com a posição derivada ≥ etapa (chave ligada)",
  () => {
    it("motor (_kanban_aplicar no COMMIT) NÃO revela a REF e a Explosão é RECUSADA; stand_by na mesma situação revela e libera (controle)", async () => {
      await withTx(async (c) => {
        await c.query("SET LOCAL lock_timeout = '3s'");
        await comoUsuario(c);
        await configurarBoard(c);
        const tudoAteC = { data_desenho_tecnico: true, data_lancamento_preenchida: true, colecao_preenchida: true };
        const R = await cardFixado(c, tudoAteC, "reprovado");
        const S = await cardFixado(c, tudoAteC, "stand_by");
        await chave(c, true);
        // o motor (o mesmo _kanban_aplicar que a fila roda no COMMIT)
        await um(c, `SELECT public._kanban_aplicar($1, ARRAY[$2, $3]::uuid[], 'auto') AS n`, [
          T,
          R,
          S,
        ]);
        const r = await lerModelo(c, R);
        const s = await lerModelo(c, S);
        expect(r.status).toBe("reprovado"); // continua fixado
        expect(r.ref ?? "").toBe(""); // P-190 A: nunca revela
        expect(s.status).toBe("stand_by");
        expect(s.ref).toBe(s.ref_auto); // controle: outra manual segue a posição derivada (decisão 10)
        await c.query("SAVEPOINT sp");
        const err = await erroDe(c.query(`SELECT public.enviar_modelo_para_cad($1)`, [R]));
        expect(err.code).toBe("P0001");
        // Leves L3 (R14 msg reprovado, 20261027100000): o motivo é o reprovado, não a etapa (que o card já passou)
        expect(err.message).toBe("reprovado_explosao: Card reprovado nao vai a Explosao");
        await c.query("ROLLBACK TO SAVEPOINT sp");
        expect(
          (await um<{ id: string }>(c, `SELECT public.enviar_modelo_para_cad($1) AS id`, [S])).id,
        ).toBeTruthy();
      });
    });

    it("Mover para 'reprovado' à mão (fn_modelo_ref_auto) com a posição derivada = aprovado não revela; 1 UPDATE que fixa em reprovado e limpa um campo também não (risco 4 fechado p/ reprovado)", async () => {
      await withTx(async (c) => {
        await c.query("SET LOCAL lock_timeout = '3s'");
        await configurarBoard(c);
        // chave ligada ANTES dos cards (ligar com o card na entrada já o moveria e revelaria pela posição derivada);
        // os cards nascem pelo GUC de sistema (sem motor) e a REF é escondida à mão
        await chave(c, true);
        const A = await cardFixado(
          c,
          {
            data_desenho_tecnico: true,
            data_lancamento_preenchida: true,
            colecao_preenchida: true,
            data_aprovacao: true,
          },
          "entrada",
        );
        const B = await cardFixado(
          c,
          { data_desenho_tecnico: true, data_lancamento_preenchida: true, colecao_preenchida: true },
          "entrada",
        );
        await setar(c, A, { status_desenvolvimento: "reprovado" });
        await setar(c, B, { status_desenvolvimento: "reprovado", colecao: null });
        expect((await lerModelo(c, A)).ref ?? "").toBe("");
        expect((await lerModelo(c, B)).ref ?? "").toBe("");
        await imediato(c);
        const a = await lerModelo(c, A);
        expect([a.status, a.ref ?? ""]).toEqual(["reprovado", ""]);
        expect((await lerModelo(c, B)).ref ?? "").toBe("");
        // saindo de Reprovado o card volta a seguir a posição derivada (P-190 A só vale enquanto está em reprovado)
        await setar(c, A, { status_desenvolvimento: "stand_by" });
        await imediato(c);
        const a2 = await lerModelo(c, A);
        expect(a2.status).toBe("stand_by");
        expect(a2.ref).toBe(a2.ref_auto);
      });
    });

    // Leves L3 fix round 2 (ruling do controlador, P-213/P-190): reprovado não tem posição em QUALQUER chave — com a chave
    // desligada também (era "nada muda" na R14).
    it("chave DESLIGADA: reprovado também SEM posição ('reprovado' depois de etapa_c NÃO passa — L3 fix 2)", async () => {
      await withTx(async (c) => {
        await c.query("SET LOCAL lock_timeout = '3s'");
        await comoUsuario(c);
        await configurarBoard(c);
        const R = await cardFixado(c, {}, "reprovado");
        expect(await gate(c, R, "reprovado")).toBeNull();
        expect(
          (
            await um<{ ok: boolean }>(
              c,
              `SELECT public._ref_exibir_gate($1, public._kanban_status_gate($1, $2, 'reprovado')) AS ok`,
              [T, R],
            )
          ).ok,
        ).toBe(false);
      });
    });
  },
);

describe.skipIf(!LOCAL)(
  "R14 kanban #7 — prévia (kanban_previa_recalculo) não lista REF de reprovado",
  () => {
    it("ligar a chave: refs_reveladas tem o stand_by (controle) e NÃO tem o reprovado; revelam_ref conta igual", async () => {
      await withTx(async (c) => {
        await c.query("SET LOCAL lock_timeout = '3s'");
        await comoUsuario(c);
        await configurarBoard(c);
        const tudoAteC = { data_desenho_tecnico: true, data_lancamento_preenchida: true, colecao_preenchida: true };
        const R = await cardFixado(c, tudoAteC, "reprovado");
        const S = await cardFixado(c, tudoAteC, "stand_by");
        const p = await um<{
          p: {
            revelam_ref: number;
            refs_reveladas: { modelo_id: string }[];
            cards_fixados: { modelo_id: string }[];
          };
        }>(c, `SELECT public.kanban_previa_recalculo('{"kanban_automatico": true}'::jsonb) AS p`);
        const ids = p.p.refs_reveladas.map((x) => x.modelo_id);
        const fixados = p.p.cards_fixados.map((x) => x.modelo_id);
        expect(fixados).toEqual(expect.arrayContaining([R, S])); // os dois estão na prévia (fixados)
        expect(ids).toContain(S);
        expect(ids).not.toContain(R);
        expect(p.p.revelam_ref).toBe(ids.length);
      });
    });
  },
);

// ───────────── fix round 1 (G-MIGRATION B4): bordas do P-190 A ─────────────
async function derivacao(c: Client, M: string): Promise<Derivacao> {
  const d = await um<{
    derivavel: boolean;
    entrada: string | null;
    alvo: string | null;
    resultado: string | null;
    fixado: boolean;
    primeira_falha: string | null;
    faltando: string[];
  }>(
    c,
    `SELECT derivavel, entrada, alvo, resultado, fixado, primeira_falha, faltando FROM public._kanban_derivar_lote($1, ARRAY[$2]::uuid[])`,
    [T, M],
  );
  if (!d) throw new Error("fixture: derivação não encontrada");
  return {
    derivavel: d.derivavel,
    entrada: d.entrada,
    alvo: d.alvo,
    resultado: d.resultado,
    fixado: d.fixado,
    primeiraFalha: d.primeira_falha,
    faltando: d.faltando,
  };
}
const TUDO = {
  data_desenho_tecnico: true,
  data_lancamento_preenchida: true,
  colecao_preenchida: true,
  data_aprovacao: true,
};
const ATE_C = { data_desenho_tecnico: true, data_lancamento_preenchida: true, colecao_preenchida: true };

describe.skipIf(!LOCAL)("R14 kanban #7 — bordas (fix round 1, B4)", () => {
  it("board SEM 'reprovado' (status órfão): sem posição até o motor tirar o card; a prévia já lista a REF; aplicado, sai do reprovado e revela", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL lock_timeout = '3s'");
      await comoUsuario(c);
      await configurarBoard(c, { board: BOARD_GATE.filter((b) => b !== "Reprovado") });
      await chave(c, true);
      const M = await cardFixado(c, TUDO, "reprovado"); // pelo GUC do sistema: o motor não age
      const d = await derivacao(c, M);
      expect(d.fixado).toBe(false); // fora do fluxo: não é coluna manual do board
      expect(d.alvo).toBe("aprovado");
      expect(await gate(c, M, "reprovado")).toBeNull();
      expect(statusParaGate(true, d, "reprovado")).toBeNull(); // anti-drift TS×SQL
      const p = await um<{ p: { refs_reveladas: { modelo_id: string }[] } }>(
        c,
        `SELECT public.kanban_previa_recalculo('{}'::jsonb) AS p`,
      );
      expect(p.p.refs_reveladas.map((x) => x.modelo_id)).toContain(M); // o motor vai tirá-lo do reprovado
      await um(c, `SELECT public._kanban_aplicar($1, ARRAY[$2]::uuid[], 'config') AS n`, [T, M]);
      const m = await lerModelo(c, M);
      expect(m.status).toBe("aprovado");
      expect(m.ref).toBe(m.ref_auto);
      expect(await gate(c, M, "aprovado")).toBe("aprovado");
    });
  });

  it("fluxo de REVENDA com 'reprovado': card comprado fixado em reprovado não tem posição (SQL = TS), Explosão recusada; na entrada vale a derivada", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL lock_timeout = '3s'");
      await comoUsuario(c);
      await configurarBoard(c, {
        revCols: ["entrada", "etapa_c", "reprovado", "aprovado"],
        revReqs: { etapa_c: ["data_desenho_tecnico"], aprovado: ["data_aprovacao"] },
      });
      await chave(c, true);
      const R = await cardFixado(c, TUDO, "reprovado", { origem: "revenda" });
      const d = await derivacao(c, R);
      expect([d.derivavel, d.fixado, d.alvo]).toEqual([true, true, "aprovado"]);
      expect(await gate(c, R, "reprovado")).toBeNull();
      expect(statusParaGate(true, d, "reprovado")).toBeNull();
      expect(await gate(c, R, "entrada")).toBe("aprovado"); // controle: fora do reprovado, a posição derivada
      await c.query("SAVEPOINT sp");
      const err = await erroDe(c.query(`SELECT public.enviar_modelo_para_cad($1)`, [R]));
      expect(err.code).toBe("P0001");
      await c.query("ROLLBACK TO SAVEPOINT sp");
      await um(c, `SELECT public._kanban_aplicar($1, ARRAY[$2]::uuid[], 'auto') AS n`, [T, R]);
      expect((await lerModelo(c, R)).ref ?? "").toBe("");
    });
  });

  it("Integração: o gate 'ref' de _integracao_gates fica FECHADO para reprovado fixado (aberto para stand_by na mesma posição derivada)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL lock_timeout = '3s'");
      await comoUsuario(c);
      await configurarBoard(c);
      await chave(c, true);
      const R = await cardFixado(c, ATE_C, "reprovado");
      const S = await cardFixado(c, ATE_C, "stand_by");
      const g = async (id: string) =>
        (
          await um<{ g: { ok: boolean; motivo: string | null } }>(
            c,
            `SELECT public._integracao_gates($1) -> 'ref' AS g`,
            [id],
          )
        ).g;
      expect((await g(S)).ok).toBe(true);
      const gr = await g(R);
      expect(gr.ok).toBe(false);
      expect(gr.motivo ?? "").not.toBe("");
    });
  });

  it("risco 4 (caracterização) em OUTRA coluna manual adiante da etapa ('Pausa'): segue a posição DERIVADA — 1 UPDATE que fixa e limpa um campo revela pela posição pré-UPDATE; no COMMIT a derivada recua e a REF fica", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL lock_timeout = '3s'");
      await configurarBoard(c, {
        board: [
          "Entrada",
          "Etapa A",
          "Etapa B",
          "Stand By",
          "Etapa C",
          "Pausa",
          "Reprovado",
          "Aprovado",
        ],
      });
      await chave(c, true);
      const M = await cardFixado(c, ATE_C, "entrada");
      expect(await gate(c, M, "pausa")).toBe("etapa_c");
      await setar(c, M, { status_desenvolvimento: "pausa", colecao: null });
      let m = await lerModelo(c, M);
      expect(m.status).toBe("pausa");
      expect(m.ref).toBe(m.ref_auto); // decisão 10 intacta para manuais ≠ reprovado (limitação conhecida)
      await imediato(c);
      m = await lerModelo(c, M);
      expect(m.status).toBe("pausa");
      expect(await gate(c, M, "pausa")).toBe("etapa_b");
      expect(m.ref).toBe(m.ref_auto);
    });
  });
});
