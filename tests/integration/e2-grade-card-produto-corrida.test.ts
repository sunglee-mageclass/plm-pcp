/**
 * E2, Tarefa 3, rodada de correcao 1 (I1 da revisao Opus): ORDEM UNICA DE TRAVAS nos wrappers `salvar_modelo_bom` e `salvar_card_planejamento` em card COMPRADO, contra quem pega a
 * trava do CAD e depois grava `modelos` (`_voltar_cq_para_servico_core`). 2 conexoes REAIS, COMMIT real na copia local (a 2a sessao nao enxerga txn aberta): semente committada e
 * APAGADA no fim. Usa a funcao VIVA da copia (a 999730 tem de estar aplicada com o texto do repositorio: o teste NUNCA aplica migration). Sem 40P01: B (CAD -> modelos) nao espera A
 * segurando `modelos`; A espera so a trava do CAD e passa depois. So na copia local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { hasDb, ehBancoLocal, dbUrl, um } from "./db";
import { T, criaCq, criaGrupo, criaProduto, md5Fn } from "./e2-grade-helpers";
import { EXP_TRAVA_REDEFINIDAS } from "./exp-trava-dados";

const RODA = hasDb && ehBancoLocal();
const J = JSON.stringify;
const g = (total: number) => ({ P: total / 2, M: total / 2 });
const linha = (vn: number, total: number) => ({ variante_numero: vn, grades: g(total) });
const MD5_WRAPPER_BOM = "52dea1d74aefeb293904fb22782ed541";
/** Deploy F (999930, trava das etapas anteriores): redefine `salvar_modelo_bom` POR CIMA da 999730 (o pino da 999730 em si nao muda: o ANTES da 999930 e `52dea1d7`). Com ela viva a funcao esta neste texto, que e o sucessor aceito. */
const MD5_WRAPPER_BOM_999930 = EXP_TRAVA_REDEFINIDAS.find((r) => r.sig === "public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)")!.depois;

describe.skipIf(!RODA)("E2 Tarefa 3 (I1): ordem unica de travas, 2 conexoes reais, COMMIT real na copia (limpo no fim)", () => {
  let admin: Client;
  let userLoja = "";
  const conectar = async (): Promise<Client> => {
    const c = new Client({ connectionString: dbUrl()!, ssl: false });
    await c.connect();
    return c;
  };
  async function abre(c: Client): Promise<number> {
    await c.query("BEGIN");
    await c.query("SET LOCAL lock_timeout = '20s'");
    await c.query("SET LOCAL statement_timeout = '60s'");
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userLoja, role: "authenticated" })]);
    return (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
  }
  async function esperaBloqueada(pid: number): Promise<void> {
    for (let i = 0; i < 100; i++) {
      const r = await um<{ n: number }>(admin, "SELECT count(*)::int AS n FROM pg_locks WHERE pid = $1 AND NOT granted", [pid]);
      if (r.n > 0) return;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error("a sessao nao ficou esperando a trava da outra");
  }
  async function fecha(...cs: Client[]): Promise<void> {
    for (const c of cs) {
      try {
        await c.query("ROLLBACK");
      } catch {
        /* ignore */
      }
      await c.end().catch(() => {});
    }
  }

  type Sem = { card: string; produto: string; grupo: string; cad: string; rev: number };
  /** Semente committada: card de revenda com a grade 60/40, o produto acompanhando, o CAD e o controle de qualidade pendente. */
  async function semeia(): Promise<Sem> {
    await admin.query("BEGIN");
    try {
      const grupo = await criaGrupo(admin);
      const p = await criaProduto(admin, { fam: "pa", grupo, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
      await admin.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userLoja, role: "authenticated" })]);
      await admin.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [p.card, J([linha(0, 60), linha(1, 40)])]);
      const cad = await criaCq(admin, p.card as string, "pendente");
      const rev = (await um<{ rev: number }>(admin, "SELECT rev FROM public.modelos WHERE id = $1", [p.card])).rev;
      await admin.query("COMMIT");
      return { card: p.card as string, produto: p.produto, grupo, cad, rev };
    } catch (e) {
      await admin.query("ROLLBACK");
      throw e;
    }
  }
  /** Erros da limpeza (nunca engolidos): o teste COMMITA de verdade, entao sobra na copia = falha. Tenta TODOS os DELETE mesmo se um falhar e o `afterAll` falha com a lista. */
  const errosLimpeza: string[] = [];
  async function limpa(s: Sem): Promise<void> {
    for (const q of [
      ["DELETE FROM public.cad WHERE id = $1", s.cad],
      ["DELETE FROM public.produto_acabado_variantes WHERE produto_acabado_id = $1", s.produto],
      ["DELETE FROM public.produtos_acabados WHERE id = $1", s.produto],
      ["DELETE FROM public.modelos WHERE id = $1", s.card],
      ["DELETE FROM public.grupos_produto WHERE id = $1", s.grupo],
    ] as const) {
      try {
        await admin.query(q[0], [q[1]]);
      } catch (e) {
        errosLimpeza.push(`${q[0]} [${q[1]}]: ${(e as Error).message}`);
      }
    }
    // a semente tem de ter sumido (um DELETE que nao apaga nada nao da erro)
    for (const [tab, id] of [["cad", s.cad], ["produtos_acabados", s.produto], ["modelos", s.card], ["grupos_produto", s.grupo]] as const) {
      try {
        const n = (await um<{ n: number }>(admin, `SELECT count(*)::int AS n FROM public.${tab} WHERE id = $1`, [id])).n;
        if (n !== 0) errosLimpeza.push(`sobrou em ${tab}: ${id}`);
      } catch (e) {
        errosLimpeza.push(`conferencia de ${tab} [${id}]: ${(e as Error).message}`);
      }
    }
  }

  beforeAll(async () => {
    admin = await conectar();
    const vivo = await md5Fn(admin, "public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)");
    if (vivo !== MD5_WRAPPER_BOM && vivo !== MD5_WRAPPER_BOM_999930) throw new Error(`a 20261231999730 nao esta aplicada na copia com o texto do repositorio (salvar_modelo_bom ${vivo}) - aplique-a (o teste nunca aplica migration)`);
    const u = await admin.query("SELECT id FROM public.users WHERE tenant_id = $1 ORDER BY created_at LIMIT 1", [T]);
    if (!u.rows[0]) throw new Error("precisa de um usuario da loja de teste em public.users");
    userLoja = u.rows[0].id as string;
  });
  afterAll(async () => {
    if (admin) await admin.end().catch(() => {});
    if (errosLimpeza.length) throw new Error(`a limpeza da semente (COMMIT real na copia local) falhou ou deixou sobra:\n${errosLimpeza.join("\n")}`);
  });

  for (const porta of ["salvar_modelo_bom", "salvar_card_planejamento"] as const) {
    it(`${porta} em card comprado (grade mudando) x _voltar_cq_para_servico_core do mesmo CAD (CAD -> modelos): nenhum 40P01; B termina primeiro e A passa depois`, async () => {
      const s = await semeia();
      const a = await conectar();
      const b = await conectar();
      try {
        await abre(b);
        await b.query("SELECT pg_advisory_xact_lock(hashtext($1::text))", [s.cad]); // B segura a trava do CAD (1o passo da RPC dele)
        const pidA = await abre(a);
        const pa =
          porta === "salvar_modelo_bom"
            ? a.query("SELECT public.salvar_modelo_bom($1::uuid, '[]'::jsonb, '[]'::jsonb, $2::jsonb, $3::integer)", [s.card, J([linha(0, 80), linha(1, 40)]), s.rev]) // _rev_base: o nucleo trava `modelos` cedo
            : a.query("SELECT public.salvar_card_planejamento($1::uuid, NULL, NULL, $2::jsonb, NULL, NULL, NULL, NULL, NULL, NULL, NULL)", [s.card, J({ tecidos: [], aviamentos: [], grades: [linha(0, 80), linha(1, 40)] })]);
        const ra = pa.then(() => null, (e) => e as { code?: string; message: string });
        await esperaBloqueada(pidA); // A esta parado na trava do CAD (antes de travar `modelos`)
        // B segue o caminho real dele: a funcao grava em `modelos` depois da trava do CAD; se A ja segurasse `modelos`, seria o AB/BA (40P01)
        const rb = await b.query("SELECT public._voltar_cq_para_servico_core($1::uuid)", [s.cad]).then(() => null, (e) => e as { code?: string; message: string });
        expect(rb?.code, `B: ${rb?.message}`).toBeUndefined();
        await b.query("COMMIT");
        const ea = await ra;
        expect(ea?.code, `A: ${ea?.message}`).not.toBe("40P01");
        if (porta === "salvar_card_planejamento") expect(ea, `A: ${ea?.message}`).toBeNull(); // sem _rev_base: nao ha conflito de versao possivel
        if (ea === null) {
          await a.query("COMMIT");
          expect((await admin.query("SELECT qtd FROM public.produto_acabado_variantes WHERE produto_acabado_id = $1 ORDER BY ordem", [s.produto])).rows.map((x) => x.qtd)).toEqual([80, 40]); // o produto acompanhou
        } else {
          expect(ea.code, `A so pode perder por conflito de versao (B subiu o rev do card): ${ea.message}`).toBe("P0409");
        }
      } finally {
        await fecha(a, b);
        await limpa(s);
      }
    }, 60_000);
  }
});
