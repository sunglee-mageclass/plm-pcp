// Segurança do Deploy E, parte (b) — Tarefa 9 (20261231999805): presença ao vivo PRIVADA por loja (policies em `realtime.messages`) e nome vindo do banco (`colab_nomes`).
// Furo medido em 27/dez (L2): nenhum canal do sistema era privado; só com a chave pública (sem login) dava para entrar em qualquer canal, ver nome+id de quem está lá e escrever presença falsa.
// SÓ na cópia local; tudo em BEGIN…ROLLBACK (`withTx`). A migration entra DENTRO da transação do teste (`aplicarArquivo`, sem BEGIN/COMMIT, nunca `\i`): com ela já aplicada na cópia a ida é idempotente
// (sem DDL); sem o arquivo (RED) o teste roda contra o banco SEM ela e falha pelo comportamento (lê 0 onde devia ler 1; função inexistente), não por "arquivo não achado".
//
// COMO O SERVIDOR DE REALTIME DECIDE (e como este teste imita): papel `authenticated` + claims do JWT + `set_config('realtime.topic', <tópico>)`, e a policy olha o TÓPICO DA CONEXÃO, não a coluna `topic` da linha.
// Por isso cada leitura semeia 1 linha-modelo para o tópico sob teste e conta SÓ o id dela (nunca `count(*)`: a cópia pode ter linhas de outros canais); e todo caso "lê 0"/"recusado" vem junto de um
// CONTROLE POSITIVO no mesmo `it` (a mesma pessoa lê 1 num tópico bom), senão passaria por GUC não ajustado ou por linha não inserida.
// `realtime.messages` é PARTICIONADA POR DIA: com o Realtime da cópia parado o INSERT de hoje falha ("no partition"); `exigeParticaoRealtimeHoje` para antes de tudo, com a instrução. O teste nunca cria partição.
// ATENÇÃO: só os 2 casos de DDL (ciclo ida→_down→_down_drop→ida e policy desconhecida) criam/apagam policy: o hook do Supabase pega ACCESS EXCLUSIVE em `realtime.messages` e em 16 tabelas de `auth`
// até o ROLLBACK de cada caso (a prévia 5190 espera o login por instantes). Rode este arquivo UM POR VEZ; um 55P03/40P01 ocasional é disputa de trava, não erro de lógica.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { withTx, um, RODA_SEGB, comoUsuarioRls, exigeParticaoRealtimeHoje } from "./seg-b-helpers";
import { aplicarArquivo } from "./mig-txn";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231999805_seg_b_presenca_privada.sql";
const DOWN = "supabase/rollback/20261231999805_seg_b_presenca_privada_down.sql";
const DROP = "supabase/rollback/20261231999805_seg_b_presenca_privada_down_drop.sql";
const NIL = "00000000-0000-0000-0000-000000000000";

/** Ids fixos (só existem dentro da transação do teste). */
const UID = (n: number): string => `a0d85805-0000-4000-8000-${String(n).padStart(12, "0")}`;
const U = { x1: UID(1), x2: UID(2), xadm: UID(3), y1: UID(4), sup: UID(5), z1: UID(6) } as const;
const NOMES = { x1: "Ana da X", x2: "Bia da X", xadm: "Caio Admin da X", y1: "Edu da Y", sup: "Dora Super da Y", z1: "Fabio da Z" } as const;

type Palco = { X: string; Y: string; Z: string };

const aplica = async (c: Client): Promise<void> => {
  if (existsSync(ROOT + MIG)) await aplicarArquivo(c, MIG);
};
const arq = (rel: string): string => readFileSync(ROOT + rel, "utf8");

/** Uma loja descartável do Debugger (`Loja Debugger 64-A/C/D ...`): nunca a loja do dono. Lança se não achar (nunca decide por lista vazia). */
async function lojaDebugger(c: Client, letra: string): Promise<string> {
  const r = await c.query(`SELECT id FROM public.tenants WHERE nome LIKE $1 AND coalesce(ativo, true) ORDER BY nome LIMIT 1`, [`Loja Debugger 64-${letra} %`]);
  if (r.rows.length !== 1) throw new Error(`seg-b presenca: a copia local nao tem a 'Loja Debugger 64-${letra}' ativa (achei ${r.rows.length})`);
  return r.rows[0].id as string;
}

async function criaUsuario(c: Client, uid: string, tenant: string, nome: string, papel?: "tenant_admin" | "super_admin"): Promise<void> {
  await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
  await c.query(`INSERT INTO public.users (id, tenant_id, email, nome) VALUES ($1, $2, $3, $4)`, [uid, tenant, `${uid}@teste`, nome]);
  if (papel) await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, $2)`, [uid, papel]);
}

/** Palco: partição de hoje, a migration viva nesta txn, 3 lojas descartáveis (X, Y, Z) e os usuários. Y tem o super admin (de OUTRA loja que a de quem consulta, em X). */
async function palco(c: Client): Promise<Palco> {
  await exigeParticaoRealtimeHoje(c);
  await aplica(c);
  const X = await lojaDebugger(c, "A");
  const Y = await lojaDebugger(c, "C");
  const Z = await lojaDebugger(c, "D");
  await criaUsuario(c, U.x1, X, NOMES.x1);
  await criaUsuario(c, U.x2, X, NOMES.x2);
  await criaUsuario(c, U.xadm, X, NOMES.xadm, "tenant_admin");
  await criaUsuario(c, U.y1, Y, NOMES.y1);
  await criaUsuario(c, U.sup, Y, NOMES.sup, "super_admin");
  await criaUsuario(c, U.z1, Z, NOMES.z1);
  return { X, Y, Z };
}

/** Semeia (como o dono do banco) 1 linha-modelo para o tópico e devolve o id. */
async function semeia(c: Client, topico: string, ext = "broadcast"): Promise<string> {
  const r = await c.query(`INSERT INTO realtime.messages (topic, extension, private) VALUES ($1, $2, true) RETURNING id`, [topico, ext]);
  return r.rows[0].id as string;
}

/** Quantas linhas (0 ou 1) a pessoa `uid` ENXERGA da linha-modelo do `topico`, com a conexão no `topico` (papel authenticated + claims + realtime.topic). */
async function le(c: Client, uid: string, topico: string): Promise<number> {
  const id = await semeia(c, topico);
  return comoUsuarioRls(c, uid, async () => {
    await c.query(`SELECT set_config('realtime.topic', $1, true)`, [topico]);
    return (await c.query(`SELECT count(*)::int AS n FROM realtime.messages WHERE id = $1`, [id])).rows[0].n as number;
  });
}

/** Tenta INSERT em realtime.messages como a pessoa, com a conexão no `topico`: 'ok' ou 'recusado' (42501, violação de RLS); qualquer outro erro sobe. */
async function insere(c: Client, uid: string, topico: string, ext = "presence"): Promise<"ok" | "recusado"> {
  try {
    await comoUsuarioRls(c, uid, async () => {
      await c.query(`SELECT set_config('realtime.topic', $1, true)`, [topico]);
      const r = await c.query(`INSERT INTO realtime.messages (topic, extension, private) VALUES ($1, $2, true)`, [topico, ext]);
      if (r.rowCount !== 1) throw new Error("INSERT sem linha afetada");
    });
    return "ok";
  } catch (e: any) {
    if (e.code === "42501" && /row-level security/.test(String(e.message))) return "recusado";
    throw e;
  }
}

/** Como o papel `anon` (só a chave pública do site, sem login): claims `{role:'anon'}` + SET LOCAL ROLE anon, dentro de um SAVEPOINT. (O `comoUsuarioRls` do helper fixa `authenticated`.) */
async function comoAnon<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  const antes = (await c.query(`SELECT coalesce(current_setting('request.jwt.claims', true), '') AS v`)).rows[0].v as string;
  await c.query("SAVEPOINT segb_anon");
  try {
    await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: "anon" })]);
    await c.query("SET LOCAL ROLE anon");
    const r = await fn();
    await c.query("RESET ROLE");
    await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [antes]);
    await c.query("RELEASE SAVEPOINT segb_anon");
    return r;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT segb_anon");
    await c.query("RELEASE SAVEPOINT segb_anon");
    throw e;
  }
}

/** `authenticated` SEM `sub` no JWT (token sem pessoa): o papel certo, mas `auth.uid()` nulo. */
async function semSub<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  const antes = (await c.query(`SELECT coalesce(current_setting('request.jwt.claims', true), '') AS v`)).rows[0].v as string;
  await c.query("SAVEPOINT segb_semsub");
  try {
    await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: "authenticated" })]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await fn();
    await c.query("RESET ROLE");
    await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [antes]);
    await c.query("RELEASE SAVEPOINT segb_semsub");
    return r;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT segb_semsub");
    await c.query("RELEASE SAVEPOINT segb_semsub");
    throw e;
  }
}

type Nome = { user_id: string; nome: string };
/** `colab_nomes(ids)` como a pessoa `uid`; devolve as linhas (ordenadas por user_id). */
const nomes = (c: Client, uid: string, ids: string[]): Promise<Nome[]> =>
  comoUsuarioRls(c, uid, async () => (await c.query(`SELECT * FROM public.colab_nomes($1::uuid[])`, [ids])).rows as Nome[]);
/** O erro (código + mensagem) de uma chamada que deve falhar; passou = lança. */
async function erroDe(c: Client, uid: string | null, ids: string[]): Promise<{ code: string; message: string }> {
  const chama = async () => {
    await c.query(`SELECT * FROM public.colab_nomes($1::uuid[])`, [ids]);
  };
  try {
    if (uid === null) await comoAnon(c, chama);
    else await comoUsuarioRls(c, uid, chama);
  } catch (e: any) {
    return { code: e.code, message: String(e.message) };
  }
  throw new Error("esperava erro em colab_nomes");
}
const porId = (rows: Nome[]): Record<string, string> => Object.fromEntries(rows.map((r) => [r.user_id, r.nome]));

const policiesDe = async (c: Client): Promise<{ policyname: string; cmd: string; roles: string[]; permissive: string }[]> =>
  (await c.query(`SELECT policyname, cmd, roles::text[] AS roles, permissive FROM pg_policies WHERE schemaname = 'realtime' ORDER BY policyname`)).rows;
const temFuncao = async (c: Client, assinatura: string): Promise<boolean> => (await um(c, `SELECT to_regprocedure($1) IS NOT NULL AS ok`, [assinatura])).ok as boolean;

describe.skipIf(!RODA_SEGB)("seg-b T9 (999805): presença privada por loja", () => {
  it("o arquivo da migration e os 2 inversos existem, são 100% ASCII, e as policies são o ÚLTIMO bloco antes do COMMIT", () => {
    for (const rel of [MIG, DOWN, DROP]) {
      expect(existsSync(ROOT + rel), `${rel} existe`).toBe(true);
      // eslint-disable-next-line no-control-regex
      expect(/[^\x00-\x7F]/.test(arq(rel)), `${rel} so ASCII`).toBe(false);
    }
    const sql = arq(MIG);
    const semComentario = sql.replace(/--[^\n]*/g, "");
    const corpo = semComentario.trimEnd();
    expect(corpo.endsWith("COMMIT;")).toBe(true);
    const antes = corpo.slice(0, corpo.lastIndexOf("COMMIT;")).trimEnd();
    expect(antes.slice(antes.lastIndexOf("DO $")).startsWith("DO $pol$")).toBe(true);
    expect(antes.endsWith("$pol$;")).toBe(true);
    expect(corpo.slice(corpo.indexOf("CREATE POLICY"))).not.toMatch(/\bCREATE OR REPLACE FUNCTION\b/);
    expect(sql).toContain("HORARIO CALMO");
    expect(sql).toContain("55P03");
    expect(sql).toMatch(/16 tabelas de `auth`/);
  });

  it("MESMA loja entra e escreve; OUTRA loja não lê nem escreve; anon (só a chave pública) não lê nem escreve — com controle positivo", async () => {
    await withTx(async (c) => {
      const { X, Y } = await palco(c);
      const t = `t:${X}:colab-canvas:planejamento`;
      // controle positivo: quem é da loja X lê a linha-modelo e escreve; o admin da loja e o colega também
      expect(await le(c, U.x1, t), "x1 lê o canal da própria loja").toBe(1);
      expect(await le(c, U.x2, t), "colega da mesma loja lê").toBe(1);
      expect(await le(c, U.xadm, t), "admin da loja lê").toBe(1);
      expect(await insere(c, U.x1, t), "x1 escreve no canal da própria loja").toBe("ok");
      expect(await insere(c, U.x1, t, "broadcast"), "broadcast também").toBe("ok");
      // a outra loja tem o seu canal (controle da loja Y) mas NÃO o da loja X
      expect(await le(c, U.y1, `t:${Y}:colab-canvas:planejamento`), "y1 lê o canal da própria loja").toBe(1);
      expect(await le(c, U.y1, t), "y1 NÃO lê o canal da loja X").toBe(0);
      expect(await le(c, U.x1, `t:${Y}:colab-canvas:planejamento`), "x1 NÃO lê o canal da loja Y").toBe(0);
      expect(await insere(c, U.y1, t), "y1 NÃO escreve no canal da loja X").toBe("recusado");
      expect(await insere(c, U.x1, `t:${Y}:colab-canvas:planejamento`), "x1 NÃO escreve no canal da loja Y").toBe("recusado");
      // anon: lê 0 e é recusado, no tópico mesmo da loja
      const id = await semeia(c, t);
      const anonLe = await comoAnon(c, async () => {
        await c.query(`SELECT set_config('realtime.topic', $1, true)`, [t]);
        return (await c.query(`SELECT count(*)::int AS n FROM realtime.messages WHERE id = $1`, [id])).rows[0].n as number;
      });
      expect(anonLe, "anon lê 0").toBe(0);
      expect(await insereAnon(c, t), "anon é recusado").toBe("recusado");
      // e o controle depois do anon: o mesmo x1 ainda lê (o estado do teste não ficou quebrado)
      expect(await le(c, U.x1, t)).toBe(1);
    });
  });

  it("tópico forjado ou fora do formato `t:<loja>:<canal>` não é lido nem escrito por quem é da loja X — com controle positivo", async () => {
    await withTx(async (c) => {
      const { X, Y } = await palco(c);
      const forjados = [
        `colab-canvas:planejamento:${X}`, // o nome ANTIGO (sem o prefixo `t:`)
        `colab:modelo:${X}`,
        `t:${X}`, // sem canal
        `t:${X}:`, // canal vazio
        `T:${X}:colab-canvas:x`, // `T` maiúsculo
        `tt:${X}:c`,
        `x:t:${X}:c`,
        ` t:${X}:c`,
        `t:${Y}:${X}`, // loja Y no lugar da loja, X como "canal"
        `t::c`,
        `t:global:c`,
        `t:${NIL}:c`,
        ...(X.toUpperCase() !== X ? [`t:${X.toUpperCase()}:c`] : []),
      ];
      expect(await le(c, U.x1, `t:${X}:controle`), "controle: o tópico certo lê 1").toBe(1);
      expect(await insere(c, U.x1, `t:${X}:controle`), "controle: o tópico certo escreve").toBe("ok");
      for (const t of forjados) {
        expect(await le(c, U.x1, t), `lê ${JSON.stringify(t)}`).toBe(0);
        expect(await insere(c, U.x1, t), `escreve ${JSON.stringify(t)}`).toBe("recusado");
      }
      // sem tópico na conexão (GUC vazio): nada é lido, nem pelo dono da loja
      const id = await semeia(c, `t:${X}:controle`);
      const semTopico = await comoUsuarioRls(c, U.x1, async () => {
        await c.query(`SELECT set_config('realtime.topic', '', true)`);
        return (await c.query(`SELECT count(*)::int AS n FROM realtime.messages WHERE id = $1`, [id])).rows[0].n as number;
      });
      expect(semTopico, "sem realtime.topic: 0").toBe(0);
      expect(await le(c, U.x1, `t:${X}:controle`), "controle depois: ainda lê 1").toBe(1);
    });
  });

  it("`t:global:<canal>` (Identidade) só o super admin; o super admin lê e escreve em qualquer loja; usuário comum e admin da loja não", async () => {
    await withTx(async (c) => {
      const { X, Y } = await palco(c);
      const g = "t:global:admin-identidade";
      expect(await le(c, U.sup, g), "super admin lê o canal global").toBe(1);
      expect(await insere(c, U.sup, g), "super admin escreve no canal global").toBe("ok");
      for (const quem of [U.x1, U.xadm, U.y1] as const) {
        expect(await le(c, quem, g), `${quem} NÃO lê o canal global`).toBe(0);
        expect(await insere(c, quem, g), `${quem} NÃO escreve no canal global`).toBe("recusado");
      }
      // o super admin (da loja Y) entra no canal da loja X e no da própria
      expect(await le(c, U.sup, `t:${X}:colab-canvas:planejamento`), "super admin lê loja X").toBe(1);
      expect(await le(c, U.sup, `t:${Y}:colab-canvas:planejamento`), "super admin lê loja Y").toBe(1);
      expect(await insere(c, U.sup, `t:${X}:colab-canvas:planejamento`), "super admin escreve na loja X").toBe("ok");
      // o super admin NÃO atravessa o formato: sem o prefixo ou sem o canal, nem ele lê
      expect(await le(c, U.sup, `colab-canvas:planejamento:${X}`)).toBe(0);
      expect(await le(c, U.sup, `t:${X}`)).toBe(0);
    });
  });

  it("loja INATIVA (sentinela nil): a pessoa não lê `t:<nil>:x` nem `t:<loja>:x` depois da suspensão — com controle da mesma pessoa com a loja ativa", async () => {
    await withTx(async (c) => {
      const { X, Z } = await palco(c);
      expect(await le(c, U.z1, `t:${Z}:c`), "controle: loja Z ativa, z1 lê").toBe(1);
      expect(await insere(c, U.z1, `t:${Z}:c`), "controle: loja Z ativa, z1 escreve").toBe("ok");
      await c.query(`UPDATE public.tenants SET ativo = false WHERE id = $1`, [Z]);
      expect((await um(c, `SELECT ativo FROM public.tenants WHERE id = $1`, [Z])).ativo).toBe(false);
      expect(await le(c, U.z1, `t:${NIL}:c`), "loja inativa: não lê o tópico da sentinela").toBe(0);
      expect(await le(c, U.z1, `t:${Z}:c`), "loja inativa: não lê nem o da própria loja").toBe(0);
      expect(await insere(c, U.z1, `t:${NIL}:c`)).toBe("recusado");
      expect(await insere(c, U.z1, `t:${Z}:c`)).toBe("recusado");
      expect(await le(c, U.x1, `t:${X}:c`), "controle: outra loja ativa segue lendo").toBe(1);
    });
  });

  it("as 2 policies: só `authenticated`, SELECT e INSERT, permissivas, nenhuma para anon/public; EXECUTE do wrapper e do núcleo", async () => {
    await withTx(async (c) => {
      await palco(c);
      const ps = await policiesDe(c);
      expect(ps.map((p) => `${p.policyname}:${p.cmd}:${p.permissive}:${p.roles.join(",")}`)).toEqual([
        "segb_canal_loja_ins:INSERT:PERMISSIVE:authenticated",
        "segb_canal_loja_sel:SELECT:PERMISSIVE:authenticated",
      ]);
      const f = await um(
        c,
        `SELECT has_function_privilege('anon', 'public.colab_nomes(uuid[])', 'EXECUTE') AS w_anon,
                has_function_privilege('authenticated', 'public.colab_nomes(uuid[])', 'EXECUTE') AS w_auth,
                has_function_privilege('anon', 'public._colab_nomes_core(uuid[])', 'EXECUTE') AS n_anon,
                has_function_privilege('authenticated', 'public._colab_nomes_core(uuid[])', 'EXECUTE') AS n_auth,
                EXISTS (SELECT 1 FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = 'public._colab_nomes_core(uuid[])'::regprocedure AND a.grantee = 0) AS n_public,
                EXISTS (SELECT 1 FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = 'public.colab_nomes(uuid[])'::regprocedure AND a.grantee = 0) AS w_public`,
      );
      expect(f).toEqual({ w_anon: false, w_auth: true, n_anon: false, n_auth: false, n_public: false, w_public: false });
      // na prática: authenticated chamando o núcleo direto = 42501
      const e = await comoUsuarioRls(c, U.x1, async () => {
        await c.query("SAVEPOINT segb_nucleo");
        try {
          await c.query(`SELECT * FROM public._colab_nomes_core($1::uuid[])`, [[U.x1]]);
          return null;
        } catch (err: any) {
          await c.query("ROLLBACK TO SAVEPOINT segb_nucleo");
          return err.code as string;
        }
      });
      expect(e).toBe("42501");
    });
  });
});

/** INSERT como anon (a chave pública do site): 'ok' ou 'recusado' (permissão ou RLS). */
async function insereAnon(c: Client, topico: string): Promise<"ok" | "recusado"> {
  try {
    await comoAnon(c, async () => {
      await c.query(`SELECT set_config('realtime.topic', $1, true)`, [topico]);
      await c.query(`INSERT INTO realtime.messages (topic, extension, private) VALUES ($1, 'presence', true)`, [topico]);
    });
    return "ok";
  } catch (e: any) {
    if (e.code === "42501") return "recusado";
    throw e;
  }
}

describe.skipIf(!RODA_SEGB)("seg-b T9 (999805): colab_nomes — o nome pelo banco", () => {
  it("colega da loja volta; super admin de OUTRA loja volta; usuário de outra loja, id desconhecido e quem nem tem loja ativa não — só `user_id` e `nome`, nunca e-mail", async () => {
    await withTx(async (c) => {
      await palco(c);
      const desconhecido = randomUUID();
      const rows = await nomes(c, U.x1, [U.x1, U.x2, U.xadm, U.sup, U.y1, U.z1, desconhecido]);
      expect(porId(rows)).toEqual({ [U.x1]: NOMES.x1, [U.x2]: NOMES.x2, [U.xadm]: NOMES.xadm, [U.sup]: NOMES.sup });
      for (const r of rows) expect(Object.keys(r).sort()).toEqual(["nome", "user_id"]);
      expect(JSON.stringify(rows)).not.toContain("@");
      // o outro lado: o super admin enxerga qualquer loja
      expect(porId(await nomes(c, U.sup, [U.x1, U.y1, U.z1, desconhecido]))).toEqual({ [U.x1]: NOMES.x1, [U.y1]: NOMES.y1, [U.z1]: NOMES.z1 });
      // o usuário comum da loja Y vê o colega da própria loja e o super admin, não a loja X
      expect(porId(await nomes(c, U.y1, [U.x1, U.y1, U.sup, U.xadm]))).toEqual({ [U.y1]: NOMES.y1, [U.sup]: NOMES.sup });
      // lista vazia e nula: nenhuma linha, sem erro
      expect(await nomes(c, U.x1, [])).toEqual([]);
      expect((await comoUsuarioRls(c, U.x1, async () => (await c.query(`SELECT * FROM public.colab_nomes(NULL)`)).rows)).length).toBe(0);
    });
  });

  it("no máximo 200 ids: 200 passa, 201 dá P0001; nome de 200 caracteres volta com 80", async () => {
    await withTx(async (c) => {
      await palco(c);
      const ids200 = Array.from({ length: 200 }, () => randomUUID());
      ids200[0] = U.x2;
      await c.query(`UPDATE public.users SET nome = $2 WHERE id = $1`, [U.x2, "a".repeat(200)]);
      const ok = await nomes(c, U.x1, ids200);
      expect(ok.length).toBe(1);
      expect(ok[0].user_id).toBe(U.x2);
      expect(ok[0].nome).toBe("a".repeat(80));
      const e = await erroDe(c, U.x1, [...ids200, randomUUID()]);
      expect(e.code).toBe("P0001");
      expect(e.message).toMatch(/^colab_nomes_ids_demais:/);
    });
  });

  it("nome com `@` (e-mail gravado como nome), em branco ou com `@` depois do caractere 80 NÃO volta (a tela mostra \"Alguém\") — nem para o super admin; o colega normal volta (controle)", async () => {
    await withTx(async (c) => {
      await palco(c);
      await c.query(`UPDATE public.users SET nome = 'bia@exemplo.com' WHERE id = $1`, [U.x2]);
      await c.query(`UPDATE public.users SET nome = $2 WHERE id = $1`, [U.xadm, "n".repeat(120) + "@exemplo.com"]);
      await c.query(`UPDATE public.users SET nome = '   ' WHERE id = $1`, [U.y1]);
      const ids = [U.x1, U.x2, U.xadm, U.y1, U.sup];
      expect(porId(await nomes(c, U.x1, ids))).toEqual({ [U.x1]: NOMES.x1, [U.sup]: NOMES.sup });
      expect(porId(await nomes(c, U.sup, ids))).toEqual({ [U.x1]: NOMES.x1, [U.sup]: NOMES.sup });
    });
  });

  it("sem login recusa: token sem pessoa = 42501 nao_autenticado; anon = 42501 (sem EXECUTE); o controle com pessoa funciona", async () => {
    await withTx(async (c) => {
      await palco(c);
      expect(porId(await nomes(c, U.x1, [U.x2]))).toEqual({ [U.x2]: NOMES.x2 });
      const semPessoa = await semSub(c, async () => {
        await c.query("SAVEPOINT segb_sl");
        try {
          await c.query(`SELECT * FROM public.colab_nomes($1::uuid[])`, [[U.x2]]);
          return null;
        } catch (e: any) {
          await c.query("ROLLBACK TO SAVEPOINT segb_sl");
          return { code: e.code as string, message: String(e.message) };
        }
      });
      expect(semPessoa?.code).toBe("42501");
      expect(semPessoa?.message).toMatch(/^nao_autenticado:/);
      const anon = await erroDe(c, null, [U.x2]);
      expect(anon.code).toBe("42501");
      expect(anon.message).toMatch(/permission denied for function/);
    });
  });

  it("quem chama de loja INATIVA só recebe super admin (nem a própria loja, nem as outras); a loja ativa de controle recebe o colega", async () => {
    await withTx(async (c) => {
      const { Z } = await palco(c);
      await criaUsuario(c, UID(7), Z, "Gil da Z");
      expect(porId(await nomes(c, U.z1, [U.z1, UID(7), U.x1, U.sup])), "controle: loja Z ativa").toEqual({ [U.z1]: NOMES.z1, [UID(7)]: "Gil da Z", [U.sup]: NOMES.sup });
      await c.query(`UPDATE public.tenants SET ativo = false WHERE id = $1`, [Z]);
      expect(porId(await nomes(c, U.z1, [U.z1, UID(7), U.x1, U.sup]))).toEqual({ [U.sup]: NOMES.sup });
    });
  });
});

describe.skipIf(!RODA_SEGB)("seg-b T9 (999805): ciclo de ida e volta (DDL na transação do teste)", () => {
  it("ida → _down (0 policies; funções ficam) → _down_drop recusa sem confirmação e enquanto outra função citar → confirma e apaga as 2 funções → ida de novo (e reaplicar)", async () => {
    await withTx(async (c) => {
      const { X } = await palco(c);
      expect((await policiesDe(c)).length).toBe(2);
      expect(await le(c, U.x1, `t:${X}:c`), "controle: com a ida a loja lê").toBe(1);
      // reaplicar sobre o estado pronto: idempotente, as mesmas 2 policies
      await aplicarArquivo(c, MIG);
      expect((await policiesDe(c)).map((p) => p.policyname)).toEqual(["segb_canal_loja_ins", "segb_canal_loja_sel"]);

      // _down: apaga as 2 policies e só elas; fail-closed (ninguém lê) e as funções ficam
      await aplicarArquivo(c, DOWN);
      expect(await policiesDe(c)).toEqual([]);
      expect(await temFuncao(c, "public.colab_nomes(uuid[])")).toBe(true);
      expect(await temFuncao(c, "public._colab_nomes_core(uuid[])")).toBe(true);
      expect(await le(c, U.x1, `t:${X}:c`), "sem as policies o canal privado fecha para todos").toBe(0);
      await aplicarArquivo(c, DOWN); // idempotente

      // _down_drop: exige confirmação; recusa enquanto outra função citar; depois apaga
      await expect(aplicarArquivo(c, DROP)).rejects.toThrow(/segb805_down_drop: confirme/);
      await c.query(`SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)`);
      await c.query(`CREATE FUNCTION public.zz_segb805_cita() RETURNS text LANGUAGE sql AS $$ SELECT 'colab_nomes' $$`);
      await expect(aplicarArquivo(c, DROP)).rejects.toThrow(/segb805_down_drop: funcoes ainda citam .*zz_segb805_cita/);
      expect(await temFuncao(c, "public.colab_nomes(uuid[])")).toBe(true);
      await c.query(`DROP FUNCTION public.zz_segb805_cita()`);
      await aplicarArquivo(c, DROP);
      expect(await temFuncao(c, "public.colab_nomes(uuid[])")).toBe(false);
      expect(await temFuncao(c, "public._colab_nomes_core(uuid[])")).toBe(false);
      await aplicarArquivo(c, DROP); // idempotente

      // ida outra vez: volta tudo
      await aplicarArquivo(c, MIG);
      expect((await policiesDe(c)).map((p) => p.policyname)).toEqual(["segb_canal_loja_ins", "segb_canal_loja_sel"]);
      expect(await temFuncao(c, "public.colab_nomes(uuid[])")).toBe(true);
      expect(await le(c, U.x1, `t:${X}:c`), "depois da ida de novo a loja lê").toBe(1);
      expect(porId(await nomes(c, U.x1, [U.x2]))).toEqual({ [U.x2]: NOMES.x2 });
    });
  });

  it("guarda: policy de OUTRO nome em realtime.messages → recusa `segb805_policy_desconhecida` e NADA muda (nem as funções); sem a estranha, a ida entra", async () => {
    await withTx(async (c) => {
      await palco(c);
      await aplicarArquivo(c, DOWN);
      await c.query(`SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)`);
      await aplicarArquivo(c, DROP);
      expect(await temFuncao(c, "public.colab_nomes(uuid[])")).toBe(false);
      await c.query(`CREATE POLICY zz_segb805_estranha ON realtime.messages FOR SELECT TO authenticated USING (false)`);
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/segb805_policy_desconhecida: .*zz_segb805_estranha/);
      expect((await policiesDe(c)).map((p) => p.policyname)).toEqual(["zz_segb805_estranha"]);
      expect(await temFuncao(c, "public.colab_nomes(uuid[])"), "tudo-ou-nada: a função não foi criada").toBe(false);
      await c.query(`DROP POLICY zz_segb805_estranha ON realtime.messages`);
      await aplicarArquivo(c, MIG);
      expect((await policiesDe(c)).map((p) => p.policyname)).toEqual(["segb_canal_loja_ins", "segb_canal_loja_sel"]);
      expect(await temFuncao(c, "public.colab_nomes(uuid[])")).toBe(true);
    });
  });
});
