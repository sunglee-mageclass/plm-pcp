/**
 * Ferramentas de teste da frente "salvar a Explosão depois de enviada refaz a baixa" (Deploy B, Task 1): monta, na txn do teste (SÓ cópia local), um produto da Loja Teste a partir do `Gravado` da fixture
 * `tests/fixtures/explosao-baixa-casos.ts` (cada chave "v1"/"a1"/"e1" vira uma linha real), converte o `Payload` da fixture no payload real do `salvar_explosao` e tira a foto do que está gravado.
 * Usado por bxe-salvar / bxe-corrida / bxe-detector. Usuário COMUM com editar `producao_explosao` (papel authenticated, como o PostgREST); a migration NÃO entra aqui (quem chama usa `aplicaBxe`).
 */
import type { Client } from "pg";
import { um, semJwt, TENANT_TESTE } from "./db";
import type { Gravado, Payload } from "../fixtures/explosao-baixa-casos";

export const T = TENANT_TESTE;
export const U_COMUM = "e7a0c1d0-0000-4000-8000-0000000000b1"; // usuário comum (não-admin) da Loja Teste, criado na txn
export const U_LEITOR = "e7a0c1d0-0000-4000-8000-0000000000b2"; // só VÊ a Explosão (não edita)
export const SQL_SALVAR = `select public.salvar_explosao($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, $5::integer, $6::boolean) as r`;

export type Res<R = any> = { ok: true; rows: R[] } | { ok: false; code: string; msg: string; detail: string };
/** Roda `sql` num SAVEPOINT (o erro volta ao savepoint e vira dado), opcionalmente no papel `authenticated` (o do PostgREST). */
export async function chama<R = any>(c: Client, sql: string, params: any[] = [], role: "authenticated" | "anon" | null = "authenticated"): Promise<Res<R>> {
  await c.query("SAVEPOINT bxe_sp");
  try {
    if (role) await c.query(`SET LOCAL ROLE ${role}`);
    const r = await c.query(sql, params);
    if (role) await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT bxe_sp");
    return { ok: true, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT bxe_sp");
    await c.query("RELEASE SAVEPOINT bxe_sp");
    return { ok: false, code: String(e.code ?? ""), msg: String(e.message ?? ""), detail: String(e.detail ?? "") };
  }
}
export function falha(r: Res): { code: string; msg: string; detail: string } {
  if (r.ok) throw new Error("esperava ERRO, mas passou: " + JSON.stringify(r.rows));
  return r;
}
export function ok<R = any>(r: Res<R>): R[] {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
  return r.rows;
}

/** Prepara dados COMO POSTGRES (sem JWT) num SAVEPOINT; deadlock/lock de FORA (40P01/55P03) volta ao savepoint e tenta de novo (até 5x). O erro de verdade sobe como veio. */
export async function preparo<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  for (let t = 1; ; t++) {
    await c.query("SAVEPOINT bxe_prep");
    let original: any = null;
    try {
      const r = await semJwt(c, async () => {
        try {
          return await fn();
        } catch (e) {
          original = e;
          throw e;
        }
      });
      await c.query("RELEASE SAVEPOINT bxe_prep");
      return r;
    } catch (e: any) {
      const err = original ?? e;
      await c.query("ROLLBACK TO SAVEPOINT bxe_prep");
      await c.query("RELEASE SAVEPOINT bxe_prep");
      if (t < 5 && (err?.code === "40P01" || err?.code === "55P03")) {
        await new Promise((r) => setTimeout(r, 400 * t));
        continue;
      }
      throw err;
    }
  }
}

/** Cria o usuário comum (editar `producao_explosao`) e o leitor (só ver), liga os módulos da Loja Teste e deixa o JWT do COMUM ativo. */
export async function usuarios(c: Client): Promise<void> {
  await preparo(c, async () => {
    for (const [uid, nome, edita] of [[U_COMUM, "BXE comum", true], [U_LEITOR, "BXE leitor", false]] as const) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
        [uid, T, `${uid}@teste`, nome]);
      await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
      await c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'producao_explosao', true, $3)`, [uid, T, edita]);
    }
    for (const m of ["criacao", "entrada_saida", "producao"]) {
      await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true::boolean) WHERE tenant_id = $1`, [T, m]);
    }
  });
  await comoQuem(c, U_COMUM);
}
export const comoQuem = (c: Client, uid: string | null) =>
  c.query("SELECT set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);

export type Prod = {
  modelo: string; cad: string;
  /** chave "v1" → { ctv: cad_tecido_variantes.id, variante: variantes_tecido.id, nome } */
  v: Record<string, { ctv: string; variante: string; nome: string }>;
  /** chave "a1" → { avi: aviamentos.id, rows: ids das linhas cad_aviamentos (ordem), nome } */
  a: Record<string, { avi: string; rows: string[]; nome: string }>;
  /** chave "e1" → { id: cad_etiquetas.id, etiqueta, nome } */
  e: Record<string, { id: string; etiqueta: string; nome: string }>;
  artigo: string; artigoNome: string; spareAvi: string;
};
/** Como a variante do tecido é cadastrada (default: só `nome_variante = "BXE-<chave>"`, sem cor). `nome: null` = `nome_variante` vazio (o caso real: 1431 das 1449 cores da cópia); `cor`/`apelido` criam as linhas de `cores`/`cores_apelido`. */
export type VarOpc = { nome?: string | null; cor?: string | null; apelido?: string | null };
export type Opc = { enviado?: boolean; estoque?: Record<string, number> | number; variantes?: Record<string, VarOpc> };
/** O rótulo que a Auditoria e o aviso mostram para a cor do tecido: a MESMA regra do aviamento (`_explosao_foto`): nome, cor e apelido que existirem, ligados por " - "; nada = "Sem cor". Nunca o UUID. */
export const rotuloCor = (v: VarOpc): string => [v.nome, v.cor, v.apelido].map((x) => (x ?? "").trim()).filter(Boolean).join(" - ") || "Sem cor";

/** Monta um produto da Loja Teste a partir do `Gravado` (tecido com estoque recebido, aviamentos e insumos). Default: ENVIADO (`enviado_corte = true`), estoque 1000 m por cor. */
export async function montaProduto(c: Client, g: Gravado, o: Opc = {}): Promise<Prod> {
  const enviado = o.enviado ?? true;
  return preparo(c, async () => {
    const id = async (sql: string, p: any[]) => (await um<{ id: string }>(c, sql, p)).id;
    const modelo = await id(`insert into public.modelos (tenant_id, nome) values ($1, 'ITEST-BXE card') returning id`, [T]);
    const cad = await id(`insert into public.cad (tenant_id, modelo_id) values ($1, $2) returning id`, [T, modelo]);
    const sfx = modelo.slice(0, 8); // dois produtos na MESMA txn não podem repetir nome (índices únicos por loja de aviamento/insumo/tecido)
    const p: Prod = { modelo, cad, v: {}, a: {}, e: {}, artigo: "", artigoNome: `BXE tecido ${sfx}`, spareAvi: "" };
    p.spareAvi = await id(`insert into public.aviamentos (tenant_id, codigo_nome) values ($1, $2) returning id`, [T, `BXE-spare-${sfx}`]);
    if (g.tecido.length) {
      p.artigo = await id(`insert into public.artigos (tenant_id, nome, unidade_medida) values ($1, $2, 'metro') returning id`, [T, p.artigoNome]);
      const oc = await id(`insert into public.ocs_tecido (tenant_id, status, numero_pedido, data_pedido, data_entrega) values ($1, 'recebido', 'ITEST-BXE-' || $2::text, '2026-01-01', '2026-01-01') returning id`, [T, sfx]);
      const ct = await id(`insert into public.cad_tecidos (cad_id, artigo_id, numero, tipo) values ($1, $2, 1, 'tecido') returning id`, [cad, p.artigo]);
      let ordem = 0;
      for (const t of g.tecido) {
        ordem++;
        const vo: VarOpc = o.variantes?.[t.chave] ?? { nome: `BXE-${t.chave}` };
        const nome = rotuloCor(vo); // o rótulo esperado da cor nos textos (registro e aviso)
        let corId: string | null = null;
        let apelidoId: string | null = null;
        if (vo.cor) {
          corId = await id(`insert into public.cores (tenant_id, nome) values ($1, $2) on conflict (tenant_id, nome) do update set nome = excluded.nome returning id`, [T, vo.cor]);
          if (vo.apelido) {
            apelidoId = await id(
              `insert into public.cores_apelido (tenant_id, nome, cor_base_id) values ($1, $2, $3) on conflict (tenant_id, cor_base_id, nome) do update set nome = excluded.nome returning id`,
              [T, vo.apelido, corId]);
          }
        }
        const variante = await id(
          `insert into public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id, cor_apelido_id) values ($1, $2, $3, $4, $5) returning id`,
          [T, p.artigo, vo.nome ?? null, corId, apelidoId]);
        const est = typeof o.estoque === "number" ? o.estoque : (o.estoque?.[t.chave] ?? 1000);
        await c.query(`insert into public.ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida) values ($1,$2,$3,$4,$4)`, [oc, p.artigo, variante, est]);
        const ctv = await id(`insert into public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, metragem_enviada, quantidade_folhas) values ($1,$2,$3,$4,$5) returning id`, [ct, variante, ordem, t.metragem, t.folhas]);
        p.v[t.chave] = { ctv, variante, nome };
      }
    }
    let numero = 0;
    for (const a of g.aviamentos) {
      const nome = `BXE-${a.chave}-${sfx}`;
      const avi = await id(`insert into public.aviamentos (tenant_id, codigo_nome) values ($1, $2) returning id`, [T, nome]);
      const rows: string[] = [];
      for (const q of a.linhas) {
        numero++;
        rows.push(await id(`insert into public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar) values ($1,$2,$3,1,4,$4) returning id`, [cad, avi, numero, q]));
      }
      p.a[a.chave] = { avi, rows, nome };
    }
    for (const e of g.insumos) {
      const nome = `BXE-${e.chave}-${sfx}`;
      const etiqueta = await id(`insert into public.etiquetas (tenant_id, nome) values ($1, $2) returning id`, [T, nome]);
      const row = await id(
        `insert into public.cad_etiquetas (cad_id, etiqueta_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho) values ($1,$2,1,5,$3,$4::jsonb) returning id`,
        [cad, etiqueta, e.enviar, JSON.stringify(e.porTamanho ?? {})]);
      p.e[e.chave] = { id: row, etiqueta, nome };
    }
    if (enviado) await c.query(`update public.cad set enviado_corte = true, status_corte = 'enviado' where id = $1`, [cad]);
    return p;
  });
}

const UUID_FANTASMA = "00000000-0000-4000-8000-00000000dead";
export type PayloadDb = { variantes: any[]; aviamentos: any[]; etiquetas: any[] };
/** O `Payload` da fixture vira o payload do banco: chave sem linha gravada vira id que não existe no CAD (o banco a ignora); `fmt: 2` = a tela atual (aba velha = `fmt: false`). */
export function payloadDe(p: Prod, r: Payload, fmt: boolean = true): PayloadDb {
  const f = fmt ? { fmt: 2 } : {};
  return {
    variantes: Object.entries(r.tecido).map(([k, t]) => ({ id: p.v[k]?.ctv ?? UUID_FANTASMA, metragem_enviada: t.metragem, quantidade_folhas: t.folhas })),
    aviamentos: Object.entries(r.aviamentos).map(([k, q]) => ({ aviamento_id: p.a[k]?.avi ?? p.spareAvi, variante_aviamento_id: null, quantidade_separar: q, ...f })),
    etiquetas: Object.entries(r.insumos).map(([k, q]) => ({ id: p.e[k]?.id ?? UUID_FANTASMA, quantidade_enviar: q, ...f })),
  };
}

export async function rev(c: Client, cad: string): Promise<number> {
  return Number((await um<{ rev: string }>(c, `select rev from public.cad where id = $1`, [cad])).rev);
}
/** `salvar_explosao` como o usuário comum (authenticated); `revBase` = a versão da tela (default: a atual do banco). */
export async function salva(c: Client, p: Prod, pay: PayloadDb, enviar: boolean, revBase: number | null | "atual" = "atual") {
  const rb = revBase === "atual" ? await rev(c, p.cad) : revBase;
  return chama<{ r: any }>(c, SQL_SALVAR, [p.cad, JSON.stringify(pay.variantes), JSON.stringify(pay.aviamentos), JSON.stringify(pay.etiquetas), rb, enviar]);
}

/** O que está gravado do produto (para comparar "nada mudou"): tecido, aviamentos, insumos, livro da baixa e o cad. Tudo como texto (numeric do pg). */
export async function estado(c: Client, p: Prod) {
  const q = async (sql: string, par: any[]) => (await c.query(sql, par)).rows;
  return {
    tecido: await q(`select ctv.id, ctv.metragem_enviada::text m, ctv.quantidade_folhas::text f from public.cad_tecido_variantes ctv join public.cad_tecidos ct on ct.id = ctv.cad_tecido_id where ct.cad_id = $1 order by ctv.id`, [p.cad]),
    aviamentos: await q(`select id, quantidade_separar::text q from public.cad_aviamentos where cad_id = $1 order by id`, [p.cad]),
    insumos: await q(`select id, quantidade_enviar::text q, enviar_por_tamanho m from public.cad_etiquetas where cad_id = $1 order by id`, [p.cad]),
    livro: await q(`select id, variante_tecido_id v, quantidade::text q, origem, oc_tecido_item_id i from public.estoque_tecido_baixas where cad_id = $1 order by id`, [p.cad]),
    cad: (await q(`select enviado_corte, status_corte, deficit_corte, rev from public.cad where id = $1`, [p.cad]))[0],
  };
}
/** Soma do livro da baixa por variante (m). */
export async function baixadoPorVariante(c: Client, p: Prod): Promise<Record<string, number>> {
  const r = await c.query(`select variante_tecido_id v, sum(quantidade)::float8 q from public.estoque_tecido_baixas where cad_id = $1 group by 1`, [p.cad]);
  const out: Record<string, number> = {};
  for (const x of r.rows) out[x.v] = Number(x.q);
  return out;
}
export const foto = async (c: Client, cad: string) => (await um<{ f: any }>(c, `select public._explosao_baixa_foto($1::uuid) f`, [cad])).f;
export const conta = async (c: Client, cad: string) => (await um<{ f: any }>(c, `select public._explosao_baixa_conta(ARRAY[$1::uuid]) f`, [cad])).f as any[];

/** Registros de Auditoria do produto na entidade Explosão (o do histórico), do mais antigo ao mais novo. */
export async function auditoriaExplosao(c: Client, p: Prod) {
  return (await c.query(
    `select id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, verbo from public.audit_log
      where registro_id = $1 and entidade = 'Explosão' order by created_at, id`, [p.modelo])).rows;
}
export const VERBOS_BAIXA = ["alterou_baixa", "refez_baixa"];
export const soBaixa = (rows: any[]) => rows.filter((r) => VERBOS_BAIXA.includes(r.verbo));

/** O produto padrão desta frente: 2 cores de tecido, 1 aviamento, 1 insumo. */
export const G_TEC: Gravado = {
  tecido: [{ chave: "v1", metragem: 100, folhas: 10 }, { chave: "v2", metragem: 50, folhas: 5 }],
  aviamentos: [{ chave: "a1", linhas: [20] }],
  insumos: [{ chave: "e1", enviar: 300, porTamanho: null }],
};
export const P_ESTAVEL: Payload = { tecido: {}, aviamentos: {}, insumos: {} };
/** Produto que fez o PRIMEIRO envio de verdade (o livro existe): nasce não enviado e a confirmação o envia (precisa do JWT do comum: `usuarios`). */
export async function enviadoDeVerdade(c: Client, g: Gravado = G_TEC, o: { estoque?: Record<string, number> | number; variantes?: Record<string, VarOpc> } = {}): Promise<Prod> {
  const p = await montaProduto(c, g, { enviado: false, ...o });
  ok(await salva(c, p, payloadDe(p, P_ESTAVEL), true));
  return p;
}
