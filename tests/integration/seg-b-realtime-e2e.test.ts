/**
 * Deploy E (b) segurança, Tarefa 11 — prova PONTA A PONTA da presença privada no Realtime LOCAL (127.0.0.1:54321), com clientes `@supabase/supabase-js` de verdade.
 *
 * SÓ roda com `SEGB_REALTIME=1`. Sem ele o arquivo inteiro é PULADO (é a única forma de pular). COM ele, falta de variável = FALHA (nunca pula):
 *   SEGB_REALTIME_URL  (ex.: http://127.0.0.1:54321; só localhost/127.0.0.1)
 *   SEGB_ANON_KEY      (chave pública do site, valor de demonstração da cópia local)
 *   SEGB_JWT_SECRET    (segredo que assina os tokens de teste, idem)
 * As 3 vêm de `supabase status -o env` em `banco-local/` (ANON_KEY e JWT_SECRET), lidas NA HORA para variáveis de ambiente do próprio comando (padrão no relatório da Tarefa 11): nunca em arquivo do repositório nem na saída.
 *
 * EXCEÇÃO declarada às regras de teste (só esta tarefa, só a cópia local; brief da Tarefa 11):
 *   - a `999805` tem de estar COMITADA na cópia (é o estado normal depois da Tarefa 9);
 *   - UMA gravação comitada, sempre a mesma: `UPDATE modelos SET nome = nome WHERE id = <card> AND tenant_id = <loja descartável>` com `session_replication_role = replica`
 *     (não muda dado, não dispara gatilho, não deixa Auditoria; o Realtime enxerga pelo WAL). Loja: só `Loja Debugger 64-A/64-C/64-D` ou `Loja Teste`, NUNCA a Ave Rara (a prévia 5190 do dono).
 *     Esta suíte faz essa gravação UMA vez por execução (`ESCRITAS_COMITADAS` confere);
 *   - tópicos de prova com nome próprio (`segb-prova:<uuid>`), que nenhuma aba real usa.
 * P8 ("Allow public access" desligado) NÃO está aqui: trocar `_realtime.tenants.private_only` é gravação comitada num serviço que a prévia do dono usa, fora da exceção.
 * O teste só LÊ `private_only` (premissa do P2b) e deixa o P8 como `it.skip` com o motivo.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient, type RealtimeChannel } from "@supabase/supabase-js";
import { createHmac, randomUUID } from "node:crypto";
import { Client } from "pg";
import { dbUrl, ehBancoLocal } from "./db";
import { comoUsuarioRls, exigeParticaoRealtimeHoje, withTx } from "./seg-b-helpers";
import { REALTIME_INVALIDATION_TABLES } from "@/lib/realtime-invalidation-map";
import {
  opcoesCanalDados, opcoesCanalPresenca, resolverTopico, topicoDaLoja, topicoGlobal,
} from "@/lib/realtime/topico";

const LIGADO = process.env.SEGB_REALTIME === "1";
const URL_RT = (process.env.SEGB_REALTIME_URL ?? "").trim();
const ANON = (process.env.SEGB_ANON_KEY ?? "").trim();
const SEGREDO = (process.env.SEGB_JWT_SECRET ?? "").trim();

/** Resultado MEDIDO do P5b ("A" = canal de dados PRIVADO entra e o evento chega só para a loja; "B" = não entra ou o evento não chega). Fixado pela execução da Tarefa 11.
 *  Só descreve o que o canal privado FAZ: a constante `CANAL_DADOS_PRIVADO` não segue este resultado (rodada 1: fica `false` de propósito) e nenhum caso abaixo a fixa. */
const P5B_MEDIDO: "A" | "B" = "A";

const NIL = "00000000-0000-0000-0000-000000000000";
const LOJA_PERMITIDA = /^(Loja Debugger 64-[ACD]( |$)|Loja Teste$)/;

// ---------- palco (lido do banco; nada criado) ----------
type Palco = {
  X: string; Y: string; C: string;                       // lojas: X (64-A), Y (64-D), C (64-C: casa do super admin)
  x1: string; x2: string; xAdmin: string; y1: string; sa: string;
  card: string;                                           // um card da loja X
};
let palco: Palco;
let leitor: Client;                                       // só SELECT
let ESCRITAS_COMITADAS = 0;

function exigeAmbiente(): void {
  const faltam = [["SEGB_REALTIME_URL", URL_RT], ["SEGB_ANON_KEY", ANON], ["SEGB_JWT_SECRET", SEGREDO]].filter(([, v]) => !v).map(([k]) => k);
  if (faltam.length) throw new Error(`FALHA: SEGB_REALTIME=1 sem as variaveis ${faltam.join(", ")} (leia de 'supabase status -o env' em banco-local/; nunca em arquivo)`);
  const u = new URL(URL_RT);
  if (!["127.0.0.1", "localhost"].includes(u.hostname) || u.port !== "54321") throw new Error(`FALHA: SEGB_REALTIME_URL tem de ser o Realtime LOCAL (127.0.0.1:54321), veio ${u.hostname}:${u.port}`);
  if (!ehBancoLocal()) throw new Error("FALHA: o banco de prova tem de ser a copia local (DATABASE_URL local)");
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
/** Token de teste assinado na hora com o segredo da cópia local (HS256), como o GoTrue local assinaria. */
function token(sub: string): string {
  const h = b64({ alg: "HS256", typ: "JWT" });
  const agora = Math.floor(Date.now() / 1000);
  const p = b64({ aud: "authenticated", role: "authenticated", sub, iat: agora, exp: agora + 20 * 60 });
  return `${h}.${p}.${createHmac("sha256", SEGREDO).update(`${h}.${p}`).digest("base64url")}`;
}
const dorme = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const sufixo = () => `segb-prova:${randomUUID()}`;

// ---------- clientes e canais ----------
type Ouvinte = {
  rotulo: string; cliente: SupabaseClient; canal: RealtimeChannel; key: string; temPg: boolean;
  status: string | null; erro: string | null; jaEntrou: boolean;
  primeiroStatus: string | null; errosAntesDeEntrar: number; msAteEntrar: number | null;
  vistas: Set<string>;                    // TODA chave de presença que apareceu algum dia (join/sync): vazamento transitório também conta
  broadcasts: any[]; eventos: any[]; sistema: any[];
  ativo: () => string[];                  // chaves na presença agora
  enviar: (payload: object) => Promise<string>;
};
const abertos: SupabaseClient[] = [];

type Abrir = {
  rotulo: string; topico: string; privado: boolean;
  jwt: string | null;                     // null = só a chave pública (sem login)
  via?: "setAuth" | "accessToken";        // accessToken = sem setAuth manual (o caminho que a Tarefa 10 deixou para provar)
  userId?: string; track?: boolean;
  pg?: Array<{ tabela: string; filtro?: string; evento?: "*" | "UPDATE" | "INSERT" | "DELETE" }>;
  cliente?: SupabaseClient;               // mesmo cliente/socket de outro canal
  opcoes?: { config: Record<string, unknown> };   // opções do canal prontas (as de topico.ts)
  esperaMs?: number;
  /** true = nao desiste no 1o CHANNEL_ERROR: espera ate `esperaMs` o rejoin da biblioteca (mede a corrida do token que chega depois). */
  persistir?: boolean;
};

function novoCliente(jwt: string | null, via: "setAuth" | "accessToken"): SupabaseClient {
  const opts: any = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  if (jwt && via === "accessToken") opts.accessToken = async () => jwt;
  const c = createClient(URL_RT, ANON, opts);
  abertos.push(c);
  return c;
}

async function abrir(o: Abrir): Promise<Ouvinte> {
  const via = o.via ?? "setAuth";
  const cliente = o.cliente ?? novoCliente(o.jwt, via);
  if (!o.cliente && o.jwt && via === "setAuth") await cliente.realtime.setAuth(o.jwt);
  // a chave de presenca e a das opcoes prontas de topico.ts (quando vierem), senao uma nova
  const key: string = (o.opcoes?.config as any)?.presence?.key ?? `${o.userId ?? "anon"}::${randomUUID()}`;
  const config = o.opcoes ? o.opcoes.config : { private: o.privado, presence: { key }, broadcast: { self: false } };
  const canal = cliente.channel(o.topico, { config } as any);
  const ouv: Ouvinte = {
    rotulo: o.rotulo, cliente, canal, key, temPg: !!o.pg?.length, status: null, erro: null, jaEntrou: false, primeiroStatus: null, errosAntesDeEntrar: 0, msAteEntrar: null, vistas: new Set(), broadcasts: [], eventos: [], sistema: [],
    ativo: () => Object.keys(canal.presenceState()),
    enviar: async (payload) => String(await canal.send({ type: "broadcast", event: "x", payload })),
  };
  canal.on("broadcast", { event: "x" }, (m: any) => ouv.broadcasts.push(m.payload));
  canal.on("presence", { event: "sync" }, () => { for (const k of Object.keys(canal.presenceState())) ouv.vistas.add(k); });
  canal.on("presence", { event: "join" }, (m: any) => { if (m?.key) ouv.vistas.add(m.key); });
  for (const p of o.pg ?? []) {
    canal.on("postgres_changes" as any, { event: p.evento ?? "*", schema: "public", table: p.tabela, ...(p.filtro ? { filter: p.filtro } : {}) } as any, (m: any) => ouv.eventos.push(m));
  }
  (canal as any).on("system", {}, (m: any) => ouv.sistema.push(m));
  const t0 = Date.now();
  await new Promise<void>((res) => {
    const t = setTimeout(res, o.esperaMs ?? 10_000);
    canal.subscribe(async (st: string, err?: Error) => {
      ouv.primeiroStatus ??= st;
      if (!ouv.jaEntrou) ouv.status ??= st;
      if (err) ouv.erro = String(err.message ?? err);
      if (st === "SUBSCRIBED") {
        if (!ouv.jaEntrou) ouv.msAteEntrar = Date.now() - t0;
        ouv.jaEntrou = true;
        if (o.track !== false && !(o.pg && o.pg.length)) await canal.track({});
        clearTimeout(t); res();
      } else if (st === "CHANNEL_ERROR" || st === "TIMED_OUT" || st === "CLOSED") {
        if (!ouv.jaEntrou) { ouv.status = st; ouv.errosAntesDeEntrar++; }
        if (!o.persistir) { clearTimeout(t); res(); }
      }
    });
  });
  return ouv;
}

let preservar = false;   // o bloco dos dados abre os clientes no beforeAll: nao fechar entre os `it` dele
afterEach(async () => {
  if (preservar) return;
  while (abertos.length) {
    const c = abertos.pop()!;
    try { await c.removeAllChannels(); } catch { /* já fechado */ }
    try { await c.realtime.disconnect(); } catch { /* já fechado */ }
  }
});

const vistos = (o: Ouvinte) => new Set([...o.vistas]);
const temKey = (o: Ouvinte, de: Ouvinte) => o.vistas.has(de.key);
const entrou = (o: Ouvinte) => o.jaEntrou;
const negado = (o: Ouvinte) => !o.jaEntrou && o.status === "CHANNEL_ERROR";
/** Recusado PELA POLICY (a mensagem do CHANNEL_ERROR e a de autorizacao), nao por erro de servidor, topico malformado ou queda: so este vale como "a policy negou" em P3/P4 (o P2 confere a mesma mensagem). */
const negadoPelaPolicy = (o: Ouvinte) => negado(o) && /Unauthorized|permission/i.test(o.erro ?? "");

// ---------- a ÚNICA gravação comitada ----------
async function gravacaoNeutra(cardId: string, tenantId: string): Promise<void> {
  const c = new Client({ connectionString: dbUrl() });
  await c.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL session_replication_role = replica");
    const r = await c.query(
      `UPDATE public.modelos m SET nome = m.nome
        WHERE m.id = $1 AND m.tenant_id = $2
          AND m.tenant_id IN (SELECT t.id FROM public.tenants t WHERE t.nome ~ '^(Loja Debugger 64-[ACD]( |$)|Loja Teste$)')`,
      [cardId, tenantId],
    );
    if (r.rowCount !== 1) throw new Error(`gravacao neutra tocou ${r.rowCount} linhas (esperado 1)`);
    await c.query("COMMIT");
    ESCRITAS_COMITADAS++;
  } catch (e) {
    try { await c.query("ROLLBACK"); } catch { /* nada */ }
    throw e;
  } finally {
    await c.end();
  }
}

beforeAll(async () => {
  if (!LIGADO) return;
  exigeAmbiente();
  leitor = new Client({ connectionString: dbUrl() });
  await leitor.connect();
  await exigeParticaoRealtimeHoje(leitor);
  const loja = async (prefixo: string) => {
    const r = await leitor.query("SELECT id, nome FROM public.tenants WHERE nome LIKE $1 AND coalesce(ativo, true) ORDER BY nome", [`${prefixo}%`]);
    if (r.rows.length !== 1) throw new Error(`palco: esperava 1 loja '${prefixo}%', achei ${r.rows.length}`);
    if (!LOJA_PERMITIDA.test(r.rows[0].nome)) throw new Error(`palco: loja '${r.rows[0].nome}' NAO e descartavel (nunca a Ave Rara)`);
    return r.rows[0].id as string;
  };
  const X = await loja("Loja Debugger 64-A");
  const Y = await loja("Loja Debugger 64-D");
  const C = await loja("Loja Debugger 64-C");
  const comuns = await leitor.query(
    `SELECT u.id FROM public.users u WHERE u.tenant_id = $1 AND u.role = 'user' AND coalesce(u.ativo, true)
        AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id AND ur.role IN ('tenant_admin','super_admin')) ORDER BY u.id LIMIT 2`, [X]);
  const comumY = await leitor.query(
    `SELECT u.id FROM public.users u WHERE u.tenant_id = $1 AND u.role = 'user' AND coalesce(u.ativo, true)
        AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id AND ur.role IN ('tenant_admin','super_admin')) ORDER BY u.id LIMIT 1`, [Y]);
  const adm = await leitor.query(
    `SELECT u.id FROM public.users u JOIN public.user_roles ur ON ur.user_id = u.id AND ur.role = 'tenant_admin'
       WHERE u.tenant_id = $1 AND NOT EXISTS (SELECT 1 FROM public.user_roles r2 WHERE r2.user_id = u.id AND r2.role = 'super_admin') ORDER BY u.id LIMIT 1`, [X]);
  const sup = await leitor.query(
    `SELECT u.id FROM public.users u JOIN public.user_roles ur ON ur.user_id = u.id AND ur.role = 'super_admin' WHERE u.tenant_id = $1 ORDER BY u.id LIMIT 1`, [C]);
  const card = await leitor.query("SELECT id FROM public.modelos WHERE tenant_id = $1 ORDER BY id LIMIT 1", [X]);
  if (comuns.rows.length < 2 || !comumY.rows.length || !adm.rows.length || !sup.rows.length || !card.rows.length) {
    throw new Error("palco: faltam usuarios/card nas lojas descartaveis da copia (2 comuns em 64-A, 1 em 64-D, admin de 64-A, super admin em 64-C, 1 card em 64-A)");
  }
  palco = { X, Y, C, x1: comuns.rows[0].id, x2: comuns.rows[1].id, xAdmin: adm.rows[0].id, y1: comumY.rows[0].id, sa: sup.rows[0].id, card: card.rows[0].id };

  // controle do palco: o usuário de X LÊ o card (RLS de `modelos`); o de Y lê 0 (sem isso, "Y não recebeu" não prova nada).
  await withTx(async (c) => {
    const lerCard = async (uid: string) => comoUsuarioRls(c, uid, async () => (await c.query("SELECT count(*)::int AS n FROM public.modelos WHERE id = $1", [palco.card])).rows[0].n as number);
    expect(await lerCard(palco.x1)).toBe(1);
    expect(await lerCard(palco.x2)).toBe(1);
    expect(await lerCard(palco.y1)).toBe(0);
  });
}, 60_000);

afterAll(async () => {
  if (leitor) await leitor.end();
});

const raiz = describe.skipIf(!LIGADO);

raiz("Tarefa 11 — presenca privada ponta a ponta no Realtime local", () => {
  it("palco: a prova roda so em loja descartavel e a premissa do P2b (Allow public access LIGADO) vale na copia", async () => {
    const lojas = await leitor.query("SELECT nome FROM public.tenants WHERE id = ANY($1::uuid[])", [[palco.X, palco.Y, palco.C]]);
    for (const l of lojas.rows) expect(l.nome).toMatch(LOJA_PERMITIDA);
    expect(lojas.rows.map((l) => l.nome).join("|")).not.toMatch(/Ave Rara/);
    // so LE (nao mexe): `private_only = false` e o "Allow public access" LIGADO do painel.
    const t = await leitor.query("SELECT private_only FROM _realtime.tenants");
    expect(t.rows.length).toBeGreaterThanOrEqual(1);
    expect(t.rows.every((r) => r.private_only === false), "P2b parte de 'Allow public access' LIGADO; se estiver desligado, a prova mudou de natureza").toBe(true);
    // as 2 policies da 999805 estao comitadas
    const p = await leitor.query("SELECT policyname FROM pg_policies WHERE schemaname = 'realtime' AND tablename = 'messages' ORDER BY policyname");
    expect(p.rows.map((r) => r.policyname)).toEqual(["segb_canal_loja_ins", "segb_canal_loja_sel"]);
  });

  // ============================================================ P1
  it("P1 mesma loja ENTRA: 2 usuarios da loja X em canal privado veem a presenca um do outro e o broadcast chega (token por setAuth, como o SIGNED_IN do app)", async () => {
    const topico = topicoDaLoja(palco.X, sufixo());
    const a1 = await abrir({ rotulo: "x1", topico, privado: true, jwt: token(palco.x1), via: "setAuth", userId: palco.x1, opcoes: opcoesCanalPresenca(`${palco.x1}::${randomUUID()}`) });
    const a2 = await abrir({ rotulo: "x2", topico, privado: true, jwt: token(palco.x2), via: "setAuth", userId: palco.x2, opcoes: opcoesCanalPresenca(`${palco.x2}::${randomUUID()}`) });
    expect(entrou(a1), `a1: ${a1.status} ${a1.erro}`).toBe(true);
    expect(entrou(a2), `a2: ${a2.status} ${a2.erro}`).toBe(true);
    expect([a1.errosAntesDeEntrar, a2.errosAntesDeEntrar], "com o token ja no cliente (setAuth), entram de primeira").toEqual([0, 0]);
    await dorme(1500);
    expect(a1.vistas.has(a2.key), "x1 ve x2").toBe(true);
    expect(a2.vistas.has(a1.key), "x2 ve x1").toBe(true);
    expect(await a1.enviar({ de: "x1" })).toBe("ok");
    expect(await a2.enviar({ de: "x2" })).toBe("ok");
    await dorme(1500);
    expect(a2.broadcasts).toContainEqual({ de: "x1" });
    expect(a1.broadcasts).toContainEqual({ de: "x2" });
  }, 60_000);

  it("P1c token SO pelo callback `accessToken` (sem setAuth) e subscribe logo na criacao: a corrida do 1o token. MEDE se o canal privado entra sozinho pelo rejoin da biblioteca", async () => {
    const topico = topicoDaLoja(palco.X, sufixo());
    const a1 = await abrir({ rotulo: "x1 (accessToken, sem setAuth)", topico, privado: true, jwt: token(palco.x1), via: "accessToken", userId: palco.x1, persistir: true, esperaMs: 30_000 });
    const a2 = await abrir({ rotulo: "x2 (setAuth)", topico, privado: true, jwt: token(palco.x2), via: "setAuth", userId: palco.x2 });
    console.info(`MEDIDO P1c: primeiro status=${a1.primeiroStatus}; erros antes de entrar=${a1.errosAntesDeEntrar}; entrou=${a1.jaEntrou}; ms ate entrar=${a1.msAteEntrar}; erro=${a1.erro ?? "-"}`);
    expect(entrou(a2), `${a2.status} ${a2.erro}`).toBe(true);
    expect(entrou(a1), `x1 so com accessToken NUNCA entrou: ${a1.status} ${a1.erro}`).toBe(true);
    await dorme(1500);
    expect(a1.vistas.has(a2.key) && a2.vistas.has(a1.key), "depois de entrar pelo rejoin, os dois se veem").toBe(true);
    await a2.enviar({ de: "x2" });
    await dorme(1500);
    expect(a1.broadcasts).toContainEqual({ de: "x2" });
  }, 90_000);

  it("P1b o admin da loja X tambem entra no canal da propria loja (controle positivo do tenant_admin)", async () => {
    const topico = topicoDaLoja(palco.X, sufixo());
    const a = await abrir({ rotulo: "x1", topico, privado: true, jwt: token(palco.x1), userId: palco.x1 });
    const adm = await abrir({ rotulo: "admin X", topico, privado: true, jwt: token(palco.xAdmin), userId: palco.xAdmin });
    expect(entrou(a) && entrou(adm)).toBe(true);
    await dorme(1200);
    expect(a.vistas.has(adm.key) && adm.vistas.has(a.key)).toBe(true);
  }, 60_000);

  // ============================================================ P2
  it("P2 outra loja e sem login NAO entram no canal privado de X: CHANNEL_ERROR, nao veem presenca nem broadcast, e quem esta dentro nao os ve (nem por REST)", async () => {
    const topico = topicoDaLoja(palco.X, sufixo());
    const d1 = await abrir({ rotulo: "x1", topico, privado: true, jwt: token(palco.x1), userId: palco.x1 });
    const d2 = await abrir({ rotulo: "x2", topico, privado: true, jwt: token(palco.x2), userId: palco.x2 });
    expect(entrou(d1) && entrou(d2)).toBe(true);
    const y = await abrir({ rotulo: "y1 (outra loja)", topico, privado: true, jwt: token(palco.y1), userId: palco.y1 });
    const anon = await abrir({ rotulo: "anon (so a chave publica)", topico, privado: true, jwt: null });
    expect(negado(y), `y: ${y.status} ${y.erro}`).toBe(true);
    expect(negado(anon), `anon: ${anon.status} ${anon.erro}`).toBe(true);
    expect(y.erro ?? "").toMatch(/Unauthorized|permission/i);
    // forja por REST (o caminho que o realtime-js usa quando o canal NAO esta entrado): nao pode chegar a quem esta dentro
    const respY = await y.enviar({ forjado: "y" }).catch((e) => `erro:${String(e?.message ?? e)}`);
    const respAnon = await anon.enviar({ forjado: "anon" }).catch((e) => `erro:${String(e?.message ?? e)}`);
    console.info(`MEDIDO P2 broadcast forjado por REST (canal negado): resposta de y1=${respY}; do anon=${respAnon}`);
    await d1.enviar({ legitimo: "x1" });
    await dorme(2500);
    expect(d2.broadcasts, `d2 recebeu so o legitimo (resp REST y=${respY}, anon=${respAnon})`).toEqual([{ legitimo: "x1" }]);
    expect(d1.broadcasts).toEqual([]);
    expect(y.broadcasts).toEqual([]);
    expect(anon.broadcasts).toEqual([]);
    expect(y.vistas.size + anon.vistas.size).toBe(0);
    for (const dentro of [d1, d2]) {
      expect(dentro.vistas.has(y.key) || dentro.vistas.has(anon.key), `${dentro.rotulo} nao ve y nem anon`).toBe(false);
    }
    expect(d1.vistas.has(d2.key) && d2.vistas.has(d1.key), "controle: x1 e x2 se veem").toBe(true);
  }, 90_000);

  // ============================================================ P2b (I-5)
  for (const ordem of ["privados primeiro", "publicos primeiro"] as const) {
    it(`P2b canal PUBLICO de mesmo nome (${ordem}): quem entra sem "private" no mesmo nome NAO ve a presenca/broadcast do canal privado, e o privado nao os ve`, async () => {
      const topico = topicoDaLoja(palco.X, sufixo());
      let p1: Ouvinte, p2: Ouvinte, u1: Ouvinte, u2: Ouvinte;
      const abrirPriv = async () => [
        await abrir({ rotulo: "x1 privado", topico, privado: true, jwt: token(palco.x1), userId: palco.x1 }),
        await abrir({ rotulo: "x2 privado", topico, privado: true, jwt: token(palco.x2), userId: palco.x2 }),
      ];
      const abrirPub = async () => [
        await abrir({ rotulo: "y1 publico", topico, privado: false, jwt: token(palco.y1), userId: palco.y1 }),
        await abrir({ rotulo: "anon publico", topico, privado: false, jwt: null }),
      ];
      if (ordem === "privados primeiro") { [p1, p2] = await abrirPriv(); [u1, u2] = await abrirPub(); }
      else { [u1, u2] = await abrirPub(); [p1, p2] = await abrirPriv(); }
      for (const o of [p1, p2]) expect(entrou(o), `${o.rotulo}: ${o.status} ${o.erro}`).toBe(true);
      // com "Allow public access" LIGADO o canal publico ENTRA (e isso e esperado: so existe um canal privado de mesmo nome, separado do publico)
      for (const o of [u1, u2]) expect(entrou(o), `${o.rotulo} (publico): ${o.status} ${o.erro}`).toBe(true);
      await dorme(1500);
      await p1.enviar({ segredo: "do-privado" });
      await u1.enviar({ forjado: "do-publico-y1" });   // o ataque do L2: quem so conhece o nome fala no canal
      await u2.enviar({ forjado: "do-publico-anon" });
      await dorme(2500);
      // dentro do PRIVADO: so os dois de X, e so o broadcast do privado
      expect(p2.broadcasts).toEqual([{ segredo: "do-privado" }]);
      expect(p1.broadcasts).toEqual([]);
      for (const dentro of [p1, p2]) {
        expect(dentro.vistas.has(u1.key) || dentro.vistas.has(u2.key), `${dentro.rotulo} NAO ve os publicos`).toBe(false);
      }
      expect(p1.vistas.has(p2.key) && p2.vistas.has(p1.key), "controle: os dois privados se veem").toBe(true);
      // dentro do PUBLICO: os 2 publicos se veem (controle positivo) e NAO veem o privado nem o segredo
      expect(u1.vistas.has(u2.key) && u2.vistas.has(u1.key), "controle: os 2 publicos se veem").toBe(true);
      for (const fora of [u1, u2]) {
        expect(fora.vistas.has(p1.key) || fora.vistas.has(p2.key), `${fora.rotulo} NAO ve os privados`).toBe(false);
        expect(JSON.stringify(fora.broadcasts)).not.toContain("do-privado");
      }
      expect(u2.broadcasts).toEqual([{ forjado: "do-publico-y1" }]);   // controle: o publico recebe o broadcast do outro publico
      expect(u1.broadcasts).toEqual([{ forjado: "do-publico-anon" }]);
    }, 120_000);
  }

  // ============================================================ P3
  it("P3 super admin entra em t:<X>:... e em t:global:...; usuario comum e admin de loja NAO entram em t:global:...", async () => {
    const tx = topicoDaLoja(palco.X, sufixo());
    const tg = topicoGlobal(sufixo());
    const sX = await abrir({ rotulo: "super admin em X", topico: tx, privado: true, jwt: token(palco.sa), userId: palco.sa });
    const x1 = await abrir({ rotulo: "x1 em X", topico: tx, privado: true, jwt: token(palco.x1), userId: palco.x1 });
    const sG1 = await abrir({ rotulo: "super admin global (1)", topico: tg, privado: true, jwt: token(palco.sa), userId: palco.sa });
    const sG2 = await abrir({ rotulo: "super admin global (2)", topico: tg, privado: true, jwt: token(palco.sa), userId: palco.sa });
    const comum = await abrir({ rotulo: "x1 em global", topico: tg, privado: true, jwt: token(palco.x1), userId: palco.x1 });
    const adm = await abrir({ rotulo: "admin de X em global", topico: tg, privado: true, jwt: token(palco.xAdmin), userId: palco.xAdmin });
    const y = await abrir({ rotulo: "y1 em global", topico: tg, privado: true, jwt: token(palco.y1), userId: palco.y1 });
    const anon = await abrir({ rotulo: "anon em global", topico: tg, privado: true, jwt: null });
    expect(entrou(sX) && entrou(x1)).toBe(true);
    expect(entrou(sG1) && entrou(sG2)).toBe(true);
    for (const o of [comum, adm, y, anon]) expect(negadoPelaPolicy(o), `${o.rotulo}: ${o.status} ${o.erro}`).toBe(true);
    await dorme(1500);
    expect(sX.vistas.has(x1.key) && x1.vistas.has(sX.key), "super admin e x1 se veem em X").toBe(true);
    expect(sG1.vistas.has(sG2.key) && sG2.vistas.has(sG1.key), "controle: 2 super admins se veem no global").toBe(true);
    for (const o of [comum, adm, y, anon]) {
      expect(sG1.vistas.has(o.key) || sG2.vistas.has(o.key), `${o.rotulo} nao aparece no global`).toBe(false);
      expect(o.vistas.size).toBe(0);
    }
  }, 120_000);

  // ============================================================ P4
  it("P4 prefixo forjado e loja nil: sem t:, T: maiusculo, t:<Y>:<X> (usuario de X), t:<X> e t:<X>: sem canal, t:<nil>:... nao entram; o controle positivo entra", async () => {
    const s = sufixo();
    const forjados: Array<[string, string]> = [
      ["sem t:", `${palco.X}:${s}`],
      ["T maiusculo", `T:${palco.X}:${s}`],
      ["t:<Y>:<X> (loja Y no 2o pedaco, X no 3o)", `t:${palco.Y}:${palco.X}`],
      ["t:<X> sem canal", `t:${palco.X}`],
      ["t:<X>: canal vazio", `t:${palco.X}:`],
      ["t:<nil>:canal (loja inativa/sem loja)", `t:${NIL}:${s}`],
      ["tt:<X>:canal", `tt:${palco.X}:${s}`],
    ];
    const tentativas = await Promise.all(forjados.map(([rot, topico]) => abrir({ rotulo: rot, topico, privado: true, jwt: token(palco.x1), userId: palco.x1 })));
    tentativas.forEach((o, i) => expect(negadoPelaPolicy(o), `${forjados[i][0]}: ${o.status} ${o.erro}`).toBe(true));
    // controle positivo: o mesmo usuario entra no formato certo da propria loja
    const ok = await abrir({ rotulo: "x1 em t:<X>:canal", topico: topicoDaLoja(palco.X, s), privado: true, jwt: token(palco.x1), userId: palco.x1 });
    expect(entrou(ok)).toBe(true);
    // o usuario de Y entra legitimamente em `t:<Y>:<X>` (o 2o pedaco e a loja DELE; o 3o e so o nome do canal): prova que a recusa acima era por loja, nao por formato.
    const yLegitimo = await abrir({ rotulo: "y1 em t:<Y>:<X>", topico: `t:${palco.Y}:${palco.X}`, privado: true, jwt: token(palco.y1), userId: palco.y1 });
    expect(entrou(yLegitimo), `${yLegitimo.status} ${yLegitimo.erro}`).toBe(true);
    // t:<nil>: nem o usuario de Y entra (so super admin atravessa qualquer loja)
    const yNil = await abrir({ rotulo: "y1 em t:<nil>", topico: `t:${NIL}:${s}`, privado: true, jwt: token(palco.y1), userId: palco.y1 });
    expect(negadoPelaPolicy(yNil), `y1 em t:<nil>: ${yNil.status} ${yNil.erro}`).toBe(true);
    // (a loja INATIVA de verdade nao e provada aqui: exigiria comitar `ativo=false`, fora da excecao; ela esta provada na Tarefa 9, em transacao revertida.)
  }, 120_000);

  // ============================================================ P7
  it("P7 convivencia: canal PUBLICO com nome ANTIGO (colab-canvas:planejamento:<X>...) ainda entra e funciona (o site antigo segue durante a troca)", async () => {
    const topico = `colab-canvas:planejamento:${palco.X}:${sufixo()}`;
    const a = await abrir({ rotulo: "x1 antigo", topico, privado: false, jwt: token(palco.x1), userId: palco.x1 });
    const b = await abrir({ rotulo: "x2 antigo", topico, privado: false, jwt: token(palco.x2), userId: palco.x2 });
    expect(entrou(a) && entrou(b), `${a.status}/${b.status} ${a.erro ?? ""}`).toBe(true);
    await dorme(1200);
    await a.enviar({ antigo: true });
    await dorme(1500);
    expect(a.vistas.has(b.key) && b.vistas.has(a.key)).toBe(true);
    expect(b.broadcasts).toContainEqual({ antigo: true });
  }, 60_000);

  // ============================================================ P8
  it.skip("P8 'Allow public access' DESLIGADO: NAO PROVADO na copia (trocar `_realtime.tenants.private_only` e gravacao comitada no servico que a previa do dono usa; so numa janela com o coordenador, SEGB_REALTIME_P8=1)", () => {});

  // ============================================================ P5a / P5b / P6 — UMA gravação comitada para todos
  describe("dados ao vivo (postgres_changes): P5a, P5b e P6 com UMA gravacao neutra comitada", () => {
    const g: Record<string, Ouvinte> = {};
    let linhasSubY1 = -1;
    let semSistema: string[] = [];
    const cardFiltro = () => `id=eq.${palco.card}`;

    beforeAll(async () => {
      if (!LIGADO) return;
      preservar = true;
      const pg = () => [{ tabela: "modelos", filtro: cardFiltro(), evento: "*" as const }];
      // P5a — canal de dados PUBLICO (o estado deste deploy: CANAL_DADOS_PRIVADO = false): o mesmo topico para X e para Y
      const dPub = topicoDaLoja(palco.X, `dados:${sufixo()}`);
      g.pubX1 = await abrir({ rotulo: "P5a x1 publico", topico: dPub, privado: false, jwt: token(palco.x1), userId: palco.x1, pg: pg(), opcoes: { config: { private: false } } });
      g.pubY1 = await abrir({ rotulo: "P5a y1 publico (mesmo topico)", topico: dPub, privado: false, jwt: token(palco.y1), userId: palco.y1, pg: pg(), opcoes: { config: { private: false } } });
      // P5b — canal de dados PRIVADO, montado a mao (sem a constante: o app NAO o usa; prova que ele funcionaria): x2 na loja dele; y1 na loja DELE (nao entra no de X) pedindo o card de X
      const dPriv = topicoDaLoja(palco.X, `dados:${sufixo()}`);
      g.privX2 = await abrir({ rotulo: "P5b x2 privado", topico: dPriv, privado: true, jwt: token(palco.x2), userId: palco.x2, pg: pg(), opcoes: { config: { private: true } } });
      g.privY1noX = await abrir({ rotulo: "P5b y1 privado no topico de X", topico: dPriv, privado: true, jwt: token(palco.y1), userId: palco.y1, pg: pg(), opcoes: { config: { private: true } } });
      g.privY1proprio = await abrir({ rotulo: "P5b y1 privado na propria loja pedindo o card de X", topico: topicoDaLoja(palco.Y, `dados:${sufixo()}`), privado: true, jwt: token(palco.y1), userId: palco.y1, pg: pg(), opcoes: { config: { private: true } } });

      // P6 — os hooks de verdade: nomes de topico e opcoes vindos de resolverTopico/opcoesCanalPresenca/opcoesCanalDados.
      // Socket A (x1): os 3 canais que o app abre juntos, todos permitidos. NENHUM canal negado no mesmo socket (ver "MEDIDO" no relatorio: negados com postgres_changes de mesmo filtro no mesmo socket derrubaram o evento dos que entraram, de forma intermitente).
      const sockA = novoCliente(token(palco.x1), "setAuth");
      await sockA.realtime.setAuth(token(palco.x1));
      const chave = `colab:modelo:${palco.card}`;
      const kA = `${palco.x1}::${randomUUID()}`;
      const kB = `${palco.x2}::${randomUUID()}`;
      const tPresenca = resolverTopico({ canal: chave, tenantId: palco.X })!;
      const tDados = resolverTopico({ canal: `dados:${chave}`, tenantId: palco.X })!;
      const tSync = resolverTopico({ canal: "tenant-sync", tenantId: palco.X })!;
      g.regPresenca = await abrir({ rotulo: "P6 useColabRegistro presenca (privada)", topico: tPresenca, privado: true, jwt: null, cliente: sockA, userId: palco.x1, opcoes: opcoesCanalPresenca(kA) });
      g.regDados = await abrir({ rotulo: "P6 useColabRegistro dados", topico: tDados, privado: false, jwt: null, cliente: sockA, userId: palco.x1, pg: pg(), opcoes: opcoesCanalDados() });
      g.syncDados = await abrir({
        rotulo: "P6 useRealtimeInvalidation (tenant-sync)", topico: tSync, privado: false, jwt: null, cliente: sockA, userId: palco.x1,
        pg: REALTIME_INVALIDATION_TABLES.map((tabela) => ({ tabela })), opcoes: opcoesCanalDados(),
      });
      g.regPar = await abrir({ rotulo: "P6 par (x2) na presenca", topico: tPresenca, privado: true, jwt: token(palco.x2), userId: palco.x2, opcoes: opcoesCanalPresenca(kB) });
      // Presenca EM ERRO: a policy recusa quem pede o escopo "global" sem ser super admin. Socket B (so UM negado, sem postgres_changes) + o canal de dados do mesmo escopo FORCADO a publico
      // (controle fixo, independente da constante). Socket C: o canal de dados com as opcoes REAIS (`opcoesCanalDados()`, seguem a constante, sem fixar o valor), sozinho.
      const tPresencaGlobal = resolverTopico({ canal: chave, escopo: "global", tenantId: palco.X })!;
      const tDadosGlobal = resolverTopico({ canal: `dados:${chave}`, escopo: "global", tenantId: palco.X })!;
      const sockB = novoCliente(token(palco.x1), "setAuth");
      await sockB.realtime.setAuth(token(palco.x1));
      g.regPresencaErro = await abrir({ rotulo: "P6 presenca em erro (global)", topico: tPresencaGlobal, privado: true, jwt: null, cliente: sockB, userId: palco.x1, opcoes: opcoesCanalPresenca(`${palco.x1}::${randomUUID()}`) });
      g.regDadosPublicoComPresencaErro = await abrir({ rotulo: "P6 dados PUBLICOS ao lado da presenca em erro", topico: tDadosGlobal, privado: false, jwt: null, cliente: sockB, userId: palco.x1, pg: pg(), opcoes: { config: { private: false } } });
      g.regDadosErro = await abrir({ rotulo: "P6 dados com as opcoes reais (global, nao super admin)", topico: tDadosGlobal, privado: false, jwt: token(palco.x1), userId: palco.x1, pg: pg(), opcoes: opcoesCanalDados() });
      // P1c dos dados: token so pelo callback `accessToken`; o canal privado de dados e negado na 1a tentativa e entra no rejoin: o evento chega?
      g.dadosCallback = await abrir({ rotulo: "P1c dados privados com token so por accessToken", topico: topicoDaLoja(palco.X, `dados:${sufixo()}`), privado: true, jwt: token(palco.x2), via: "accessToken", userId: palco.x2, pg: pg(), opcoes: { config: { private: true } }, persistir: true, esperaMs: 25_000 });

      // espera os `postgres_changes` ATIVOS no servidor (SUBSCRIBED sozinho nao basta: evento "system" ok e linha em realtime.subscription)
      const comPg = Object.values(g).filter((o) => o.temPg);
      const t0 = Date.now();
      while (Date.now() - t0 < 12_000) {
        const prontos = comPg.filter((o) => !o.jaEntrou || o.sistema.some((m) => m?.extension === "postgres_changes" && m?.status === "ok")).length;
        if (prontos === comPg.length) break;
        await dorme(250);
      }
      semSistema = comPg.filter((o) => o.jaEntrou && !o.sistema.some((m) => m?.extension === "postgres_changes" && m?.status === "ok")).map((o) => o.rotulo);
      await dorme(1000);
      linhasSubY1 = (await leitor.query("SELECT count(*)::int AS n FROM realtime.subscription WHERE claims->>'sub' = $1", [palco.y1])).rows[0].n;

      await gravacaoNeutra(palco.card, palco.X);
      await dorme(6000);
      // diagnostico (sem chave nem token): quem entrou, quantos eventos recebeu, quantas assinaturas o servidor guardou por usuario
      const sub = await leitor.query("SELECT claims->>'sub' AS sub, count(*)::int AS n FROM realtime.subscription GROUP BY 1 ORDER BY 1");
      const nomeDe: Record<string, string> = { [palco.x1]: "x1", [palco.x2]: "x2", [palco.y1]: "y1" };
      console.info("MEDIDO dados:\n" + Object.entries(g).map(([k, o]) => `  ${k.padEnd(15)} entrou=${o.jaEntrou} status=${o.status} eventos=${o.eventos.length} system=${o.sistema.map((m) => `${m?.extension}:${m?.status}`).join(",")}`).join("\n")
        + "\n  realtime.subscription depois da gravacao (por usuario): " + sub.rows.map((r) => `${nomeDe[r.sub] ?? "outro"}=${r.n}`).join(" "));
    }, 120_000);

    afterAll(async () => {
      preservar = false;
      // este bloco abriu clientes no beforeAll (fora do afterEach de cada `it`): fecha tudo aqui
      while (abertos.length) {
        const c = abertos.pop()!;
        try { await c.removeAllChannels(); } catch { /* ok */ }
        try { await c.realtime.disconnect(); } catch { /* ok */ }
      }
      expect(ESCRITAS_COMITADAS, "a excecao permite UMA gravacao comitada por execucao").toBe(1);
    }, 60_000);

    const recebeu = (o: Ouvinte) => o.eventos.some((m) => m?.new?.id === palco.card && (m?.eventType === "UPDATE" || m?.eventType === undefined));

    it("palco dos dados: os canais com postgres_changes entraram e o servidor registrou as assinaturas (y1 tem linhas em realtime.subscription = o 'nao recebeu' dele nao e canal quebrado)", () => {
      expect(entrou(g.pubX1) && entrou(g.pubY1), `${g.pubX1.status} ${g.pubY1.status} ${g.pubY1.erro ?? ""}`).toBe(true);
      expect(entrou(g.privY1proprio), `${g.privY1proprio.status} ${g.privY1proprio.erro ?? ""}`).toBe(true);
      expect(semSistema, "canais com postgres_changes que NAO receberam o evento system 'Subscribed to PostgreSQL' antes da gravacao").toEqual([]);
      expect(linhasSubY1, "linhas de assinatura de y1 em realtime.subscription antes da gravacao").toBeGreaterThanOrEqual(1);
    });

    it("P5a dados em canal PUBLICO (o estado deste deploy: a RLS do postgres_changes e quem filtra por loja): x1 recebe o UPDATE do card de X; y1, no MESMO topico, nao (RLS do postgres_changes)", () => {
      expect(recebeu(g.pubX1), "x1 publico recebeu o UPDATE (controle positivo, mesma gravacao do P5b)").toBe(true);
      expect(g.pubY1.eventos.length, "y1 publico: nenhum evento").toBe(0);
    });

    it("P5b dados em canal PRIVADO montado a mao (RESULTADO MEDIDO fixado; o app nao o usa, a constante fica false): " + (P5B_MEDIDO === "A" ? "A = entra e o evento chega so para X" : "B = nao entra ou o evento nao chega"), () => {
      // o controle do P5b e o publico de X da MESMA gravacao: se ele nao recebeu, o teste esta quebrado e nao mede nada
      expect(recebeu(g.pubX1), "controle: o publico de X recebeu na mesma gravacao").toBe(true);
      if (P5B_MEDIDO === "A") {
        expect(entrou(g.privX2), `privado de x2 entrou: ${g.privX2.status} ${g.privX2.erro ?? ""}`).toBe(true);
        expect(recebeu(g.privX2), "x2 PRIVADO recebeu o UPDATE").toBe(true);
        expect(negado(g.privY1noX), "y1 nao entra no privado de X").toBe(true);
        expect(g.privY1noX.eventos.length).toBe(0);
        expect(entrou(g.privY1proprio)).toBe(true);
        expect(g.privY1proprio.eventos.length, "y1 privado na propria loja pedindo o card de X: a RLS continua valendo").toBe(0);
      } else {
        const entrouEChegou = entrou(g.privX2) && recebeu(g.privX2);
        expect(entrouEChegou, "B: o privado nao entra ou o evento nao chega").toBe(false);
      }
    });

    it("P6 `useColabRegistro` e `tenant-sync` de verdade (nomes e opcoes dos hooks, mesmo socket): o evento de dados chega com a presenca privada LIGADA", () => {
      expect(entrou(g.regPresenca) && entrou(g.regPar), `${g.regPresenca.status} ${g.regPresenca.erro ?? ""}`).toBe(true);
      expect(g.regPresenca.canal.topic).toBe(`realtime:t:${palco.X}:colab:modelo:${palco.card}`);
      expect(g.regDados.canal.topic).toBe(`realtime:t:${palco.X}:dados:colab:modelo:${palco.card}`);
      expect(g.syncDados.canal.topic).toBe(`realtime:t:${palco.X}:tenant-sync`);
      expect(entrou(g.regDados), `${g.regDados.status} ${g.regDados.erro ?? ""}`).toBe(true);
      expect(entrou(g.syncDados), `${g.syncDados.status} ${g.syncDados.erro ?? ""}`).toBe(true);
      expect(recebeu(g.regDados), "useColabRegistro: aviso de mudanca alheia chegou").toBe(true);
      expect(g.syncDados.eventos.some((m) => m?.table === "modelos" && m?.new?.id === palco.card), "tenant-sync: o evento de modelos chegou").toBe(true);
      expect(g.regPresenca.vistas.has(g.regPar.key) && g.regPar.vistas.has(g.regPresenca.key), "a presenca privada funciona entre os dois").toBe(true);
    });

    it("P6 com a presenca em ERRO (policy recusa): com dados PUBLICOS o aviso continua (independente); com as opcoes REAIS (`opcoesCanalDados()`) o canal de dados do mesmo escopo SEGUE a opcao: privado = recusado pela MESMA policy, publico = entra e avisa", () => {
      expect(negado(g.regPresencaErro), `${g.regPresencaErro.status} ${g.regPresencaErro.erro ?? ""}`).toBe(true);
      expect(entrou(g.regDadosPublicoComPresencaErro), `${g.regDadosPublicoComPresencaErro.status}`).toBe(true);
      expect(recebeu(g.regDadosPublicoComPresencaErro), "dados publicos: o aviso chega mesmo com a presenca em erro").toBe(true);
      // opcoes reais: o `private` vem de `opcoesCanalDados()` (nao se fixa o valor aqui): privado = a policy recusa o mesmo escopo que recusou a presenca; publico = entra e o aviso chega
      const dadosPrivados = opcoesCanalDados().config.private === true;
      expect(entrou(g.regDadosErro), `${g.regDadosErro.status} ${g.regDadosErro.erro ?? ""}`).toBe(!dadosPrivados);
      expect(recebeu(g.regDadosErro)).toBe(!dadosPrivados);
    });

    it("P1c dos dados: canal de dados PRIVADO aberto so com `accessToken` (negado na 1a tentativa, entra no rejoin): o evento chega? (medido)", () => {
      console.info(`MEDIDO P1c dados: primeiro status=${g.dadosCallback.primeiroStatus}; erros antes de entrar=${g.dadosCallback.errosAntesDeEntrar}; entrou=${g.dadosCallback.jaEntrou}; ms ate entrar=${g.dadosCallback.msAteEntrar}; eventos=${g.dadosCallback.eventos.length}`);
      expect(entrou(g.dadosCallback), `${g.dadosCallback.status} ${g.dadosCallback.erro ?? ""}`).toBe(true);
      expect(recebeu(g.dadosCallback), "depois do rejoin o evento de dados chega").toBe(true);
    });
  });
});
