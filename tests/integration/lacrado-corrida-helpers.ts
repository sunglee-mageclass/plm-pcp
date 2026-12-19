/**
 * Lacrado — material de apoio de `lacrado-corrida.test.ts` (CORRIDA REAL: 2 conexões, COMMIT de verdade, na cópia local).
 *
 * Diferente dos outros testes `lacrado-*` (que aplicam a migration DENTRO de uma transação revertida), a corrida precisa de 2 conexões que ESPERAM uma na outra, e uma
 * conexão não vê a migration que outra aplicou numa transação nunca confirmada. Por isso este material trabalha com a migration JÁ APLICADA de verdade na cópia
 * (quem aplica é o dono, fora do teste) e com dados COMMITADOS, criados aqui e apagados no fim.
 *
 * REGRAS DE SEGURANÇA (todas conferidas ANTES de abrir qualquer conexão):
 *   • só roda em 127.0.0.1:54422 (host EXATAMENTE 127.0.0.1, porta 54422): qualquer outra URL (inclusive `localhost`, `::1`, remota, ilegível) é RECUSADA;
 *   • só roda com a frente VIVA na cópia (469000, 470000, 480000 e 510000; `lacradoViva`): senão o teste PULA com aviso claro e NÃO cria nada;
 *   • todo dado criado leva a MARCA `LCORRIDA <código da rodada>` no nome (a rodada é única), na Loja Teste, e fica anotado: `limpa()` apaga tudo, mesmo quando um
 *     passo falha (continua nos outros e, no fim, diz o que não conseguiu apagar);
 *   • a Loja Teste só é mexida se faltar módulo ou tamanho de grade: o valor de antes é guardado e DEVOLVIDO no `limpa()`.
 * Nada aqui aplica migration.
 */
import { Client } from "pg";
import { parse as parseConnectionString } from "pg-connection-string";
import { randomUUID } from "node:crypto";
import { dbUrl, TENANT_TESTE } from "./db";
import { CHAVE_FECHAR_LACRADO, lacradoViva, type LacradoId } from "./lacrado-helpers";

export const T = TENANT_TESTE;
export const HOST_UNICO = "127.0.0.1";
export const PORTA_UNICA = "54422";
export const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
export const GRADE6 = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
export const PROP = { "38|P": 1, "40|M": 1 };
const MODULOS = ["criacao", "entrada_saida", "producao", "otb", "produto_acabado"];
// paginas do editor (`ed`): cada RPC exige as suas (ver `_seg_exige_pagina` / `user_can_edit`) — as mesmas dos testes lacrado-trava/lacrado-pedido
const PAGINAS_ED = [
  "criacao_planejamento", "criacao_desenvolvimento", "criacao_plan_tecido", "criacao_produto_acabado", "criacao_produto_importado",
  "entrada_oc_p_acabado", "entrada_oc_p_importado", "producao_cq", "producao_terceirizados", "producao_direcionamento", "exportar_dados", "importar",
];
/** A frente inteira que a corrida exige VIVA (a 500000 — Exportar — não entra na corrida). */
const EXIGE_VIVA: LacradoId[] = ["469000", "470000", "480000", "510000"];

// ───────────────────────────────────────────── destino e estado do banco ─────────────────────────────────────────────
/** A URL só vale se o host for EXATAMENTE 127.0.0.1 e a porta 54422 (a cópia local). Pura: não abre conexão. */
export function destinoDaCorrida(url: string = dbUrl()): { ok: boolean; motivo: string } {
  try {
    const { host, port } = parseConnectionString(url);
    if (host === HOST_UNICO && port === PORTA_UNICA) return { ok: true, motivo: `${host}:${port}` };
    return {
      ok: false,
      motivo: `recusado: a corrida faz COMMIT de verdade e so roda em ${HOST_UNICO}:${PORTA_UNICA} (a URL aponta para ${host || "(sem host)"}${port ? `:${port}` : ""})`,
    };
  } catch {
    return { ok: false, motivo: "recusado: URL do banco ilegivel" };
  }
}

/** Abre uma conexão (autocommit) na cópia local. Recusa (lança) se o destino não for 127.0.0.1:54422. */
export async function conecta(): Promise<Client> {
  const d = destinoDaCorrida();
  if (!d.ok) throw new Error(`conecta ${d.motivo}`);
  const c = new Client({ connectionString: dbUrl(), ssl: false });
  await c.connect();
  return c;
}

/** O gatilho de exclusão do card existe, está ligado e tem a trava (o FREIO o deixa passa-direto, sem o texto da recusa). */
async function gatilhoDeExclusaoVivo(c: Client): Promise<boolean> {
  const r = await c.query(
    `SELECT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
                     WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_aab_lacrado_card_excluir' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                       AND position('''lacrado_card_excluir''' in pg_get_functiondef(p.oid)) > 0) AS ok`,
  );
  return r.rows[0].ok === true;
}

/**
 * A corrida pode rodar? Destino certo + a frente aplicada de verdade na cópia. Nunca cria nada. `ok: false` traz o motivo (o teste o imprime e PULA).
 * Devolve também quando a conexão falha (banco fora do ar = pula, com o motivo).
 */
export async function avaliaBancoAplicado(): Promise<{ ok: boolean; motivo: string }> {
  const d = destinoDaCorrida();
  if (!d.ok) return d;
  let c: Client | null = null;
  try {
    c = await conecta();
    const faltam = new Set<string>();
    for (const id of EXIGE_VIVA) if (!(await lacradoViva(c, id))) faltam.add(id);
    if (!(await gatilhoDeExclusaoVivo(c))) faltam.add("480000"); // a 480000 inclui o gatilho de exclusao do card
    if (faltam.size > 0) {
      return {
        ok: false,
        motivo: `falta aplicar de verdade na copia (${d.motivo}): ${[...faltam].sort().join(", ")} - aplique 469000, 470000, 480000 e 510000 (so voce, fora do teste) e rode de novo`,
      };
    }
    return { ok: true, motivo: `frente viva em ${d.motivo}` };
  } catch (e) {
    return { ok: false, motivo: `sem conexao com ${d.motivo}: ${(e as Error).message}` };
  } finally {
    await c?.end().catch(() => {});
  }
}

// ───────────────────────────────────────────── chamadas ─────────────────────────────────────────────
export type Res = { ok: true; rows: any[] } | { ok: false; code: string; msg: string; detail: string; hint: string };

/** Dispara a consulta e NUNCA rejeita (devolve `Res`): a conexão fica esperando uma trava enquanto o teste mexe na outra. */
export function dispara(c: Client, sql: string, params: unknown[] = []): Promise<Res> {
  return c.query(sql, params as any[]).then(
    (r): Res => ({ ok: true, rows: r.rows }),
    (e: { code?: string; message?: string; detail?: string; hint?: string }): Res => ({
      ok: false, code: String(e.code ?? ""), msg: String(e.message ?? ""), detail: String(e.detail ?? ""), hint: String(e.hint ?? ""),
    }),
  );
}

/** Entra como o usuário na SESSÃO inteira (JWT + papel `authenticated`), como o PostgREST: vale para as transações seguintes dessa conexão. */
export async function entra(c: Client, user: string): Promise<void> {
  await c.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: user, role: "authenticated" })]);
  await c.query("SET ROLE authenticated");
}
export async function sai(c: Client): Promise<void> {
  await c.query("RESET ROLE");
  await c.query("SELECT set_config('request.jwt.claims', '', false)");
}
async function comoUser<R>(c: Client, user: string, fn: () => Promise<R>): Promise<R> {
  await entra(c, user);
  try {
    return await fn();
  } finally {
    await sai(c);
  }
}

export const pidDe = async (c: Client): Promise<number> => (await c.query("SELECT pg_backend_pid() AS p")).rows[0].p as number;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Espera até `pid` ficar BLOQUEADO numa trava (vista por outra conexão, a observadora) ou estourar o tempo. */
export async function esperaBloqueio(obs: Client, pid: number, ms = 8000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = await obs.query(
      `SELECT 1 FROM pg_locks WHERE pid = $1 AND NOT granted
         UNION ALL
       SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND wait_event_type = 'Lock' LIMIT 1`,
      [pid],
    );
    if (r.rows.length > 0) return true;
    await sleep(50);
  }
  return false;
}

// ───────────────────────────────────────────── SQL das RPCs e payloads ─────────────────────────────────────────────
export const SQL = {
  fechar: `SELECT public.fechar_lacrado($1::uuid, $2::integer) AS r`,
  reabrir: `SELECT public.reabrir_lacrado($1::uuid) AS r`,
  salvarCard: `select public.salvar_card_planejamento($1::uuid, null::jsonb, null::int, $2::jsonb, null::jsonb, $3::jsonb, null::jsonb, null::jsonb, null::jsonb, null::jsonb) as r`,
  gradeRevenda: `SELECT public.salvar_grade_revenda($1::uuid, $2::jsonb, null) AS r`,
  salvarOcPa: `SELECT public.salvar_oc_p_acabado_itens($1::uuid, $2::jsonb, $3::jsonb, $4::int) AS r`,
  apagarCard: `DELETE FROM public.modelos WHERE id = $1 RETURNING id AS r`,
};

export type Fx = { art: string; avi: string; cor: Record<string, string>; vt: Record<string, string> };
export type GradeIn = { variante_numero: number; grades: Record<string, number>; grade_total: number };
/** O `_bom` do Salvar do card (Tecido 1 com as variantes dadas + 1 aviamento + a grade). */
export const bomDe = (fx: Fx, cores: string[], grades: GradeIn[]) => ({
  tecidos: [{ artigo_id: fx.art, numero: 1, tipo: "tecido", consumo: 1.2, loss_percent: 5, custo_previsto: 12, variantes: cores.map((n) => fx.vt[n]) }],
  aviamentos: [{ aviamento_id: fx.avi, numero: 1, consumo: 1, loss_percent: 0, custo_previsto: 2 }],
  grades,
});
/** O `_cad` (Explosão): o mesmo Tecido 1 e as MESMAS grades (o Salvar do Planejamento manda os dois). */
export const cadDe = (fx: Fx, cores: string[], grades: GradeIn[]) => ({
  tecidos: [
    {
      artigo_id: fx.art, numero: 1, tipo: "tecido", consumo_cad: 1.4, loss_percent_cad: 6, custo_cad: 14, tamanho_folha: 1.8,
      variantes: cores.map((n, i) => ({ variante_tecido_id: fx.vt[n], ordem: i + 1, multiplicador: 1, quantidade_folhas: 1, metragem_planejada: 1, metragem_enviada: 0 })),
    },
  ],
  grades, aviamentos: [], etiquetas: [], proporcoes: { "38|P": 1, "40|M": 1 }, observacoes_molde: null, data_previsao_corte: null,
});

// ───────────────────────────────────────────── leituras (conexão sem JWT: o dono dos dados, como o psql) ─────────────────────────────────────────────
export const revDe = async (c: Client, m: string): Promise<number> => (await c.query(`SELECT rev FROM public.modelos WHERE id = $1`, [m])).rows[0].rev as number;
export const lacradoDe = async (c: Client, m: string): Promise<boolean> => (await c.query(`SELECT lacrado FROM public.modelos WHERE id = $1`, [m])).rows[0].lacrado as boolean;
export const existeCard = async (c: Client, m: string): Promise<boolean> => (await c.query(`SELECT 1 FROM public.modelos WHERE id = $1`, [m])).rowCount === 1;
export const nomeDoCard = async (c: Client, m: string): Promise<string> => (await c.query(`SELECT nome FROM public.modelos WHERE id = $1`, [m])).rows[0].nome as string;
/** A grade PLANEJADA do card: {variante_numero: {t, g (só tamanhos > 0)}}. */
export async function gradeCard(c: Client, m: string): Promise<Record<number, { t: number | null; g: Record<string, number> }>> {
  const r = await c.query(`SELECT variante_numero AS v, grade_total AS t, grades AS g FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY 1`, [m]);
  return Object.fromEntries(r.rows.map((x) => [x.v, { t: x.t, g: Object.fromEntries(Object.entries(x.g as Record<string, number>).filter(([, n]) => n > 0)) }]));
}
/** Cabeçalho da OC de PA (o que o Salvar manda de volta junto dos itens). */
export async function cabecalhoPa(c: Client, oc: string): Promise<Record<string, any>> {
  return (
    await c.query(
      `SELECT empresa_id, representante_id, data_pedido::text AS data_pedido, data_prevista::text AS data_prevista, prazo_pagamento, parcelas_entrega,
              data_nota_entrada::text AS data_nota_entrada, anexo_pedido_url FROM public.ocs_p_acabado WHERE id = $1`,
      [oc],
    )
  ).rows[0];
}

// ───────────────────────────────────────────── a cena (dados COMMITADOS com marca própria) ─────────────────────────────────────────────
export type Prod = { id: string; modelo: string; nome: string };
export type CardInterno = { m: string; nome: string; fx: Fx; cores: string[]; g0: GradeIn[] };
type Rastro = {
  users: string[]; grupos: string[]; cats: string[]; emps: string[]; cores: string[]; artigos: string[]; avis: string[]; vts: string[];
  modelos: string[]; prods: string[]; ocs: string[]; cads: string[];
  /** ids de linhas derivadas (permissões, parcelas) que só servem para achar a auditoria delas */
  derivados: string[];
};

export class Cena {
  /** `LCORRIDA <código>`: toda linha criada pela rodada leva isto no nome (a rodada é única). */
  readonly marca = `LCORRIDA ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  readonly u = { ed: randomUUID(), lacra: randomUUID() };
  readonly nomeLacra = `Lacrador ${this.marca}`;
  private r: Rastro = { users: [], grupos: [], cats: [], emps: [], cores: [], artigos: [], avis: [], vts: [], modelos: [], prods: [], ocs: [], cads: [], derivados: [] };
  private tcAntes: { modules: unknown; tamanhos: unknown } | null = null;
  private base: { grupo: string; cat: string; emp: string; cor: string[] } | null = null;
  private fxInterno: Fx | null = null;
  private seq = 0;

  private async id(c: Client, sql: string, p: unknown[], lista: keyof Rastro): Promise<string> {
    const id = (await c.query(sql, p as any[])).rows[0].id as string;
    this.r[lista].push(id); // anotado NA HORA: se o passo seguinte falhar, o limpa() ainda apaga
    return id;
  }

  /** Loja Teste (módulos e grade de tamanhos), 2 usuários e os cadastros-base. `c` = conexão SEM JWT (dono dos dados). */
  async prepara(c: Client): Promise<void> {
    const tc = (await c.query(`SELECT modules, tamanhos_grade FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0];
    if (!tc) throw new Error("a Loja Teste nao tem linha em tenant_config");
    const modulos = (tc.modules ?? {}) as Record<string, unknown>;
    const faltaModulo = MODULOS.filter((m) => modulos[m] !== true);
    const tams = Array.isArray(tc.tamanhos_grade) ? (tc.tamanhos_grade as string[]) : [];
    const faltaTamanho = Object.keys(PROP).filter((t) => !tams.includes(t));
    if (faltaModulo.length > 0 || faltaTamanho.length > 0) {
      this.tcAntes = { modules: tc.modules, tamanhos: tc.tamanhos_grade };
      await c.query(
        `UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || $2::jsonb, tamanhos_grade = $3::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(Object.fromEntries(MODULOS.map((m) => [m, true]))), JSON.stringify(faltaTamanho.length > 0 ? GRADE6 : tams)],
      );
    }
    // usuários COMUNS da Loja Teste (nunca super admin): `ed` edita tudo e NÃO tem a chave do lacrado; `lacra` só tem o Planejamento + a chave
    for (const [k, id] of Object.entries(this.u)) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [id, `${id}@lcorrida.teste`]);
      this.r.users.push(id);
      await c.query(`INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')`, [id, T, `${id}@lcorrida.teste`, k === "lacra" ? this.nomeLacra : `${this.marca} ${k}`]);
    }
    const perm = (u: string, pagina: string) =>
      c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [u, T, pagina]);
    for (const p of PAGINAS_ED) await perm(this.u.ed, p);
    await perm(this.u.lacra, "criacao_planejamento");
    await perm(this.u.lacra, CHAVE_FECHAR_LACRADO);
    // cadastros-base do produto comprado
    const m = this.marca;
    this.base = {
      grupo: await this.id(c, `INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${m} grupo`], "grupos"),
      cat: await this.id(c, `INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${m} cat`], "cats"),
      emp: await this.id(c, `INSERT INTO public.empresas (tenant_id, nome_fantasia, tipo) VALUES ($1, $2, 'material') RETURNING id`, [T, `${m} fornecedor`], "emps"),
      cor: [
        await this.id(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${m} cor A`], "cores"),
        await this.id(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${m} cor B`], "cores"),
      ],
    };
  }

  /** Produto Acabado (2 cores, qtd 10 e 6, proporção 1:1) COM o card criado pela RPC real: a grade do card nasce da repartição das quantidades. */
  async criaProdutoPa(c: Client, rotulo: string, qtds: number[] = [10, 6]): Promise<Prod> {
    const b = this.base!;
    const nome = `${this.marca} ${rotulo} ${++this.seq}`;
    const total = qtds.reduce((a, x) => a + x, 0);
    const variantes = qtds.map((q, i) => ({ ordem: i, peso: 1, qtd: q, cor_id: b.cor[i], cor_apelido_id: null }));
    const dados = { nome, grupo_id: b.grupo, categoria_id: b.cat, empresa_id: b.emp, qtd_total: total, grade_proporcao: PROP, valor_unitario: 20 };
    const id = await comoUser(c, this.u.ed, async () => (await c.query(`SELECT public.salvar_produto_acabado(null, $1::jsonb, $2::jsonb) AS r`, [J(dados), J(variantes)])).rows[0].r as string);
    this.r.prods.push(id);
    await comoUser(c, this.u.ed, () => c.query(`SELECT public.criar_card_produto_acabado($1::uuid) AS r`, [id]));
    const modelo = (await c.query(`SELECT modelo_id AS m FROM public.produtos_acabados WHERE id = $1`, [id])).rows[0].m as string;
    this.r.modelos.push(modelo);
    return { id, modelo, nome };
  }

  /** "Fazer pedido" em lote (RPC real): 1 OC com os produtos dados. Devolve o id da OC. */
  async fazPedidoPa(c: Client, prods: Prod[]): Promise<string> {
    const ped = { empresa_id: this.base!.emp, data_pedido: "2026-02-01", data_prevista: "2026-03-01", prazo_pagamento: "30", produto_ids: prods.map((p) => p.id) };
    const oc = await comoUser(c, this.u.ed, async () => (await c.query(`SELECT public.fazer_pedido_p_acabado($1::jsonb) AS r`, [J([ped])])).rows[0].r[0].oc_id as string);
    this.r.ocs.push(oc);
    return oc;
  }

  /** Card INTERNO (Tecido 1 com 3 cores, aviamento e a grade: cor 2 = 4 pç, cor 3 = 6 pç), gravado pelo Salvar real. Aberto. Sem CAD se `semCad`. */
  async criaCardInterno(c: Client, rotulo: string, o: { semCad?: boolean } = {}): Promise<CardInterno> {
    const fx = this.fxInterno ?? (this.fxInterno = await this.criaFixtureInterno(c));
    const cores = ["a", "b", "c"];
    const nome = `${this.marca} ${rotulo} ${++this.seq}`;
    const m = await this.id(c, `INSERT INTO public.modelos (tenant_id, nome, origem, status_planejamento, ordem_criacao_enviada) VALUES ($1, $2, 'interno', 'planejado', true) RETURNING id`, [T, nome], "modelos");
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [m]);
    const g0: GradeIn[] = [
      { variante_numero: 2, grades: { "40|M": 4 }, grade_total: 4 },
      { variante_numero: 3, grades: { "38|P": 6 }, grade_total: 6 },
    ];
    await comoUser(c, this.u.ed, () => c.query(SQL.salvarCard, [m, J(bomDe(fx, cores, g0)), J(o.semCad ? null : cadDe(fx, cores, g0))]));
    return { m, nome, fx, cores, g0 };
  }
  private async criaFixtureInterno(c: Client): Promise<Fx> {
    const mk = this.marca;
    const art = await this.id(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `${mk} tecido`], "artigos");
    const avi = await this.id(c, `INSERT INTO public.aviamentos (tenant_id, codigo_nome, preco) VALUES ($1, $2, 2) RETURNING id`, [T, `${mk} aviamento`], "avis");
    const cor: Record<string, string> = {};
    const vt: Record<string, string> = {};
    for (const n of ["a", "b", "c"]) {
      cor[n] = await this.id(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${mk} cor ${n}`], "cores");
      vt[n] = await this.id(c, `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, `v${n}`, cor[n]], "vts");
    }
    return { art, avi, cor, vt };
  }

  /** Os passos da limpeza, em ordem (a ordem respeita as FKs). Público só para o ensaio dentro de uma transação revertida executá-los com savepoint. */
  passosDeLimpeza(): { nome: string; sql: string; p: unknown[] }[] {
    const r = this.r;
    const passos: { nome: string; sql: string; p: unknown[] }[] = [];
    const add = (nome: string, sql: string, p: unknown[] = []) => passos.push({ nome, sql, p });
    // 1) as OCs (a cascata leva os itens e as parcelas) — as anotadas e qualquer uma que tenha item de produto da rodada
    add("ocs", `DELETE FROM public.ocs_p_acabado WHERE id = ANY($1::uuid[])`, [r.ocs]);
    add("ocs dos produtos", `DELETE FROM public.ocs_p_acabado WHERE id IN (SELECT oc_id FROM public.ocs_p_acabado_itens WHERE produto_acabado_id = ANY($1::uuid[]))`, [r.prods]);
    // 2) o CAD dos cards (a FK cad.modelo_id nao tem cascata; a cascata do CAD leva as grades, tecidos e o resto), depois os cards (lacrados ou não: sem JWT passa) e os produtos
    add("cad dos cards", `DELETE FROM public.cad WHERE modelo_id = ANY($1::uuid[]) OR modelo_id IN (SELECT modelo_id FROM public.produtos_acabados WHERE id = ANY($2::uuid[]) AND modelo_id IS NOT NULL)`, [r.modelos, r.prods]);
    add("cards", `DELETE FROM public.modelos WHERE id = ANY($1::uuid[])`, [r.modelos]);
    add("cards dos produtos", `DELETE FROM public.modelos WHERE id IN (SELECT modelo_id FROM public.produtos_acabados WHERE id = ANY($1::uuid[]) AND modelo_id IS NOT NULL)`, [r.prods]);
    add("produtos", `DELETE FROM public.produtos_acabados WHERE id = ANY($1::uuid[])`, [r.prods]);
    // 3) cadastros
    add("variantes de tecido", `DELETE FROM public.variantes_tecido WHERE id = ANY($1::uuid[])`, [r.vts]);
    add("artigos", `DELETE FROM public.artigos WHERE id = ANY($1::uuid[])`, [r.artigos]);
    add("aviamentos", `DELETE FROM public.aviamentos WHERE id = ANY($1::uuid[])`, [r.avis]);
    add("cores", `DELETE FROM public.cores WHERE id = ANY($1::uuid[])`, [r.cores]);
    add("empresas", `DELETE FROM public.empresas WHERE id = ANY($1::uuid[])`, [r.emps]);
    add("categorias", `DELETE FROM public.categorias_produto WHERE id = ANY($1::uuid[])`, [r.cats]);
    add("grupos", `DELETE FROM public.grupos_produto WHERE id = ANY($1::uuid[])`, [r.grupos]);
    // 4) rastros que os gatilhos deixam, só das linhas da rodada: fotos do BOM e filas de recalculo (garantia, a FK em cascata ja leva as filas com o card)
    add("fotos do BOM", `DELETE FROM public.modelo_bom_snapshots WHERE modelo_id = ANY($1::uuid[]) OR user_id = ANY($2::uuid[])`, [r.modelos, r.users]);
    add("filas do custo", `DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [r.modelos]);
    add("filas do kanban", `DELETE FROM public.kanban_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [r.modelos]);
    // 5) usuários
    add("permissoes", `DELETE FROM public.user_permissions WHERE user_id = ANY($1::uuid[])`, [r.users]);
    add("users", `DELETE FROM public.users WHERE id = ANY($1::uuid[])`, [r.users]);
    add("auth.users", `DELETE FROM auth.users WHERE id = ANY($1::uuid[])`, [r.users]);
    // 6) a Loja Teste volta ao que era
    if (this.tcAntes) {
      add("tenant_config", `UPDATE public.tenant_config SET modules = $2::jsonb, tamanhos_grade = $3::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(this.tcAntes.modules), JSON.stringify(this.tcAntes.tamanhos)]);
    }
    // 7) por ultimo: a propria limpeza (apagar card, usuario...) tambem deixa linhas na auditoria
    add(
      "auditoria",
      `DELETE FROM public.audit_log WHERE tenant_id = $1
          AND (user_id = ANY($2::uuid[]) OR registro_id = ANY($3::uuid[]) OR coalesce(descricao, '') LIKE $4 OR dados::text LIKE $4)`,
      [T, r.users, [...r.modelos, ...r.prods, ...r.ocs, ...r.cads, ...r.derivados, ...r.users, ...r.artigos, ...r.avis, ...r.cores, ...r.vts, ...r.emps, ...r.cats, ...r.grupos], `%${this.marca}%`],
    );
    return passos;
  }

  /** Anota os ids derivados (cards e OCs dos produtos, CAD, parcelas e permissões) ANTES da limpeza apagá-los: servem para achar a auditoria deles. */
  async registraDerivados(c: Client): Promise<void> {
    const r = this.r;
    const junta = (alvo: string[], linhas: { id?: string; modelo_id?: string; oc_id?: string }[], campo: "id" | "modelo_id" | "oc_id") => {
      for (const x of linhas) {
        const v = x[campo];
        if (v && !alvo.includes(v)) alvo.push(v);
      }
    };
    if (r.prods.length > 0) {
      junta(r.modelos, (await c.query(`SELECT modelo_id FROM public.produtos_acabados WHERE id = ANY($1::uuid[]) AND modelo_id IS NOT NULL`, [r.prods])).rows, "modelo_id");
      junta(r.ocs, (await c.query(`SELECT oc_id FROM public.ocs_p_acabado_itens WHERE produto_acabado_id = ANY($1::uuid[])`, [r.prods])).rows, "oc_id");
    }
    if (r.modelos.length > 0) junta(r.cads, (await c.query(`SELECT id FROM public.cad WHERE modelo_id = ANY($1::uuid[])`, [r.modelos])).rows, "id");
    if (r.ocs.length > 0) junta(r.derivados, (await c.query(`SELECT id FROM public.parcelas WHERE oc_p_acabado_id = ANY($1::uuid[])`, [r.ocs])).rows, "id");
    if (r.users.length > 0) junta(r.derivados, (await c.query(`SELECT id FROM public.user_permissions WHERE user_id = ANY($1::uuid[])`, [r.users])).rows, "id");
  }

  /** Apaga TUDO que a rodada criou (sem JWT: o gatilho do lacrado só barra quem tem usuário). Passo que falha não impede os outros; o que sobrar vem no erro final. */
  async limpa(c: Client): Promise<void> {
    const falhas: string[] = [];
    await sai(c).catch(() => {});
    await this.registraDerivados(c).catch((e) => falhas.push(`derivados: ${(e as Error).message}`));
    for (const x of this.passosDeLimpeza()) {
      try {
        await c.query(x.sql, x.p as any[]);
      } catch (e) {
        falhas.push(`${x.nome}: ${(e as Error).message}`);
      }
    }
    if (falhas.length > 0) throw new Error(`limpeza da corrida incompleta (marca ${this.marca}): ${falhas.join(" | ")}`);
  }
}
