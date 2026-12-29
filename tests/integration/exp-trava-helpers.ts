/**
 * Recebimento confirmado trava as etapas anteriores (Deploy F / 71o, migration 20261231999930) - ferramentas dos testes `exp-trava*.test.ts`.
 * SO na copia local: tudo roda na transacao do `withTx` (BEGIN...ROLLBACK) e `aplicarArquivo` (mig-txn.ts) recusa banco que nao seja a copia. NUNCA `\i`.
 *
 * A 999930 e conferida pela SUA sentinela (o estado vivo de `fn_exp_trava_servico`), nunca pelo numero do arquivo: viva = a funcao existe e NAO esta no texto
 * NEUTRO que o `_down` deixa. ATENCAO: "viva" nao e "igual ao arquivo de hoje" (o teste `vivo_igual_ao_arquivo` do ciclo acusa o texto velho).
 * `voltaExpTravaSePreciso` deixa a 999930 NEUTRA ate o fim da transacao: os arquivos que a chamam tem de estar na lista da Tarefa 2 (suites antigas).
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { TENANT_TESTE, semJwt, um } from "./db";
import { aplicaArquivoCq, md5Fn, comoUsuario } from "./cq-pcp-helpers";
import { blocoDeLinha, blocoParaPayload } from "@/lib/servicos-payload";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export const EXP_TRAVA = {
  ida: "supabase/migrations/20261231999930_exp_trava_etapas_anteriores.sql",
  down: "supabase/rollback/20261231999930_exp_trava_etapas_anteriores_down.sql",
  drop: "supabase/rollback/20261231999930_exp_trava_etapas_anteriores_down_drop.sql",
} as const;

/** As 8 funcoes novas, na ordem do cabecalho ACCEPTED-MD5. As 4 primeiras de gatilho/trava ficam NEUTRAS no `_down`. */
export const EXP_FUNCOES_NEUTRAVEIS = [
  "public.fn_exp_trava_servico()",
  "public.fn_exp_trava_origem()",
  "public.fn_exp_trava_devolucao()",
  "public._exp_trava_exigir(uuid)",
] as const;
export const EXP_FUNCOES_AUXILIARES = [
  "public._exp_recebimento_confirmado_origem(uuid,text)",
  "public._exp_recebimento_confirmado(uuid)",
  "public._exp_pre_finalizado(uuid)",
  "public._exp_explosao_retrato(uuid)",
] as const;
export const EXP_FUNCOES_NOVAS = [...EXP_FUNCOES_NEUTRAVEIS, ...EXP_FUNCOES_AUXILIARES] as const;

/** As 6 funcoes que a 999930 redefine (assinatura -> md5 de ANTES, guardados em arquivos de outras frentes). */
export const EXP_REDEFINIDAS: Record<string, string> = {
  "public._explosao_check_rev(uuid,integer)": "8ebef8fdeafdc55fcb6d8616cd9b58c7",
  "public.reverter_corte_tecido(uuid)": "4d396d24df2de754981e39eac12a64ac",
  "public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)": "a8a4e3897521959ed703a3ed3334d2a1",
  "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)": "16e639b95b1c66c3d6120a4b951c0256",
  "public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)": "eba98c3bed577eedfdb5aad91a8a9b50",
  "public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)": "52dea1d74aefeb293904fb22782ed541",
};

/** md5 (pg_get_functiondef) do texto NEUTRO de `fn_exp_trava_servico` = o que o `_down` deixa (corpo fixado pelo plano, I2). */
export const NEUTRO_TRAVA_SERVICO = "8691626bedca81cf94f26edf42fb9092";
export const SENTINELA = "public.fn_exp_trava_servico()";

export const MSG_CONFIRMADO = /^exp_recebimento_confirmado:/;
export const MSG_PRE = /^exp_pre_nao_finalizado:/;

export const arquivosExpTravaExistem = (): boolean => existsSync(ROOT + EXP_TRAVA.ida) && existsSync(ROOT + EXP_TRAVA.down) && existsSync(ROOT + EXP_TRAVA.drop);

/** A 999930 esta viva? (a funcao sentinela existe e nao esta no NEUTRO.) */
export async function expTravaViva(c: Client): Promise<boolean> {
  const m = await md5Fn(c, SENTINELA);
  return m !== null && m !== NEUTRO_TRAVA_SERVICO;
}

/** Aplica a ida DENTRO da transacao do teste se a sentinela nao esta viva (sem o arquivo, nao faz nada: e o estado "antes" do TDD). */
export async function aplicaExpTrava(c: Client): Promise<void> {
  if (!existsSync(ROOT + EXP_TRAVA.ida)) return;
  if (!(await expTravaViva(c))) await aplicaArquivoCq(c, EXP_TRAVA.ida);
}

/** LIFO dentro da transacao do teste: se a 999930 esta viva, roda o `_down` (as 5 voltam ao ANTES, as 4 ficam NEUTRAS). */
export async function voltaExpTravaSePreciso(c: Client): Promise<void> {
  if (!existsSync(ROOT + EXP_TRAVA.down)) return;
  if (await expTravaViva(c)) await aplicaArquivoCq(c, EXP_TRAVA.down);
}

/** Ultima instrucao DENTRO do `withTx` de cada caso: um caso que rodou com a 999930 neutra nao prova nada. */
export async function exigeViva(c: Client): Promise<void> {
  if (!(await expTravaViva(c))) throw new Error("a 999930 nao esta VIVA (fn_exp_trava_servico ausente ou no NEUTRO): o caso nao prova nada");
}

// ---------------------------------------------------------------------------------------------------------------- resultado de uma chamada
export type R = { ok: true; rows: any[] } | { ok: false; code: string; msg: string };
const falhou = (e: any): R => ({ ok: false, code: String(e?.code ?? ""), msg: String(e?.message ?? e) });

/** Roda `sql` como o papel `authenticated` do PostgREST com o JWT de `userId` (RLS vale), num SAVEPOINT: erro vira dado e a transacao segue usavel. */
export async function como(c: Client, userId: string, sql: string, params: any[] = []): Promise<R> {
  try {
    const rows = await comoUsuario(c, userId, async () => (await c.query(sql, params)).rows);
    return { ok: true, rows };
  } catch (e) {
    return falhou(e);
  }
}

/** Roda `sql` como dono do banco, SEM claims (escrita direta, sem RPC), num SAVEPOINT (aberto DENTRO do `semJwt`: o `finally` dele ainda precisa de transacao viva para devolver os claims). */
export async function comoPostgres(c: Client, sql: string, params: any[] = []): Promise<R> {
  return semJwt(c, async () => {
    await c.query("SAVEPOINT exp_pg");
    try {
      const x = await c.query(sql, params);
      await c.query("RELEASE SAVEPOINT exp_pg");
      return { ok: true, rows: x.rows } as R;
    } catch (e) {
      await c.query("ROLLBACK TO SAVEPOINT exp_pg");
      await c.query("RELEASE SAVEPOINT exp_pg");
      return falhou(e);
    }
  });
}

/** Como dono do banco mas COM os claims de `userId` (sem trocar de papel): serve para chamar auxiliar interna que o `authenticated` nao executa. */
export async function comClaims(c: Client, userId: string, sql: string, params: any[] = []): Promise<R> {
  await c.query("SAVEPOINT exp_cl");
  const antes = (await c.query("SELECT coalesce(current_setting('request.jwt.claims', true), '') AS v")).rows[0].v as string;
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })]);
    const x = await c.query(sql, params);
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [antes]);
    await c.query("RELEASE SAVEPOINT exp_cl");
    return { ok: true, rows: x.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT exp_cl");
    await c.query("RELEASE SAVEPOINT exp_cl");
    return falhou(e);
  }
}

export const ok = (r: R): any[] => {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
  return r.rows;
};
export const recusou = (r: R): { code: string; msg: string } => {
  if (r.ok) throw new Error("esperava RECUSA, mas passou: " + JSON.stringify(r.rows).slice(0, 300));
  return r;
};

// ---------------------------------------------------------------------------------------------------------------- palco
export interface PalcoExp {
  T: string;
  modeloId: string;
  cadId: string;
  /** usuario COMUM da Loja Teste com Editar nas paginas das RPCs travadas */
  editor: string;
  /** usuario COMUM de OUTRA loja ativa */
  outraLoja: string;
  catPre: string;
  catPre2: string;
  catPos: string;
  /** bloco-fonte (ate a costura, destrinchado, finalizado) */
  preId: string | null;
  posId: string | null;
  /** servico ate a costura a mais (so com `preFinalizado: false`, `extras` ou `blocoAntigo`) */
  extraIds: string[];
  antigoId: string | null;
  artigo: string;
  v1: string;
  v2: string;
  avi: string;
  etq: string;
}

export interface OpcPalco {
  origem?: "interno" | "revenda" | "importado";
  /** `false` deixa um servico ate a costura sem `data_entregue` (o pre NAO esta finalizado) */
  preFinalizado?: boolean;
  /** acrescenta 1 servico ate a costura destrinchado ANTIGO, finalizado, com a quantidade gravada diferente da soma da grade */
  blocoAntigo?: boolean;
  /** sem NENHUM servico (nem pre nem pos): o interno cortado sem servico ate a costura (D3), ou o produto sem servico do reverter */
  semServicos?: boolean;
  /** `false` = o corte NAO foi enviado (`cad.enviado_corte`) */
  enviadoCorte?: boolean;
  /** servicos ate a costura a mais, ja finalizados: bloco NAO destrinchado com grade antiga gravada, e bloco interno */
  extras?: Array<"grade_antiga_nao_destrinchada" | "interno">;
  /** o bloco-fonte nasce SEM recebida/defeito (enviada e data entregue sim): so o Salvar do Confirmar traz a recebida */
  recebidaNoSalvar?: boolean;
  /** CQ da Expedicao: `pendente` (padrao), `nenhum` ou `confirmado` (gravado direto, como o caso Elara, sem passar pelo Confirmar) */
  cq?: "pendente" | "nenhum" | "confirmado";
}

const PAGINAS = ["producao_terceirizados", "producao_etapas", "producao_cq", "producao_explosao", "criacao_desenvolvimento", "criacao_planejamento", "producao_servico_aprovacao"];
const GRADE = '{"P":{"enviada":5,"recebida":5,"defeito":0},"M":{"enviada":5,"recebida":5,"defeito":0}}';
const GRADE_SO_ENVIADA = '{"P":{"enviada":5,"recebida":0,"defeito":0},"M":{"enviada":5,"recebida":0,"defeito":0}}';

/** Loja Teste, card, CAD com tecido (2 cores), aviamento, etiqueta e grade (CAD coerente com o card), servicos e CQ. Tudo como dono do banco, sem JWT. */
export async function palcoExpTrava(c: Client, o: OpcPalco = {}): Promise<PalcoExp> {
  const T = TENANT_TESTE;
  const origem = o.origem ?? "interno";
  const sfx = randomUUID().slice(0, 8);
  const outra = await um<{ id: string } | undefined>(c, "SELECT id FROM public.tenants WHERE id <> $1 AND coalesce(ativo, true) ORDER BY nome, id LIMIT 1", [T]);
  if (!outra) throw new Error("palcoExpTrava: preciso de uma 2a loja ativa na copia local");
  const editor = randomUUID();
  const outraLoja = randomUUID();
  return semJwt(c, async () => {
    const id = async (sql: string, p: any[]) => (await um<{ id: string }>(c, sql, p)).id;
    for (const [uid, tenant, nome] of [[editor, T, "exp editor"], [outraLoja, outra.id, "exp outra loja"]] as const) {
      await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [uid, `${uid}@teste`]);
      await c.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')", [uid, tenant, `${uid}@teste`, nome]);
      for (const pg of PAGINAS) {
        await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [uid, tenant, pg]);
      }
    }
    for (const t of [T, outra.id]) {
      for (const m of ["criacao", "entrada_saida", "producao"]) {
        await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true::boolean) WHERE tenant_id = $1", [t, m]);
      }
    }
    const artigo = await id("INSERT INTO public.artigos (tenant_id, nome, unidade_medida) VALUES ($1, $2, 'metro') RETURNING id", [T, `ITEST EXP artigo ${sfx}`]);
    const v1 = await id("INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante) VALUES ($1, $2, 'v1') RETURNING id", [T, artigo]);
    const v2 = await id("INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante) VALUES ($1, $2, 'v2') RETURNING id", [T, artigo]);
    const avi = await id("INSERT INTO public.aviamentos (tenant_id, codigo_nome) VALUES ($1, $2) RETURNING id", [T, `ITEST EXP avi ${sfx}`]);
    const etq = await id("INSERT INTO public.etiquetas (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `ITEST EXP etq ${sfx}`]);
    const modeloId = await id("INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, enviado_cad) VALUES ($1, $2, $3, true, true) RETURNING id", [T, `ITEST EXP ${sfx}`, origem]);
    // o card (BOM e grade do proprio card)
    const mt = await id("INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, 1, 'tecido', 1.5, 5) RETURNING id", [modeloId, artigo]);
    await c.query("INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 1, 1), ($1, $3, 2, 1)", [mt, v1, v2]);
    await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent) VALUES ($1, $2, 1, 2, 0)", [modeloId, avi]);
    await c.query("INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, numero, consumo, loss_percent) VALUES ($1, $2, $3, 1, 1, 0)", [T, modeloId, etq]);
    await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{"P":5,"M":5}', 10), ($1, 2, '{"P":5,"M":5}', 10)`, [modeloId]);
    // o CAD (a Explosao), igual ao card
    const cadId = await id("INSERT INTO public.cad (tenant_id, modelo_id, enviado_corte, status_corte) VALUES ($1, $2, $3, $4) RETURNING id", [T, modeloId, o.enviadoCorte ?? true, (o.enviadoCorte ?? true) ? "enviado" : "pendente"]);
    const ct = await id("INSERT INTO public.cad_tecidos (cad_id, artigo_id, numero, tipo, consumo_cad, loss_percent_cad, tamanho_folha) VALUES ($1, $2, 1, 'tecido', 1.5, 5, 0) RETURNING id", [cadId, artigo]);
    await c.query(
      "INSERT INTO public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, multiplicador, quantidade_folhas, metragem_planejada, metragem_enviada) VALUES ($1, $2, 1, 1, 10, 15, 15), ($1, $3, 2, 1, 10, 15, 15)",
      [ct, v1, v2],
    );
    await c.query("INSERT INTO public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_separar) VALUES ($1, $2, 1, 2, 5)", [cadId, avi]);
    await c.query("INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, consumo, quantidade_planejada, quantidade_enviar) VALUES ($1, $2, 1, 10, 10)", [cadId, etq]);
    await c.query(
      `INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
       VALUES ($1, 1, '{"P":5,"M":5}', '{"P":5,"M":5}', 10, 10), ($1, 2, '{"P":5,"M":5}', '{"P":5,"M":5}', 10, 10)`,
      [cadId],
    );
    // os servicos
    const catPre = await id("INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, $2, 'ate_costura') RETURNING id", [T, `ITEST EXP Oficina ${sfx}`]);
    const catPre2 = await id("INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, $2, 'ate_costura') RETURNING id", [T, `ITEST EXP Corte ${sfx}`]);
    const catPos = await id("INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, $2, 'pos_costura') RETURNING id", [T, `ITEST EXP Pos ${sfx}`]);
    const p: PalcoExp = { T, modeloId, cadId, editor, outraLoja: outraLoja, catPre, catPre2, catPos, preId: null, posId: null, extraIds: [], antigoId: null, artigo, v1, v2, avi, etq };
    if (!o.semServicos) {
      const gd = (g: string) => JSON.stringify({ [v1]: JSON.parse(g), [v2]: JSON.parse(g) });
      const recebida = o.recebidaNoSalvar ? 0 : 20;
      p.preId = await id(
        `INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo, interno, quantidade_enviada, quantidade_recebida, quantidade_defeito,
                                                    data_enviado, data_prevista, data_entregue, detalhado, grade_detalhe)
         VALUES ($1, $2, $3, true, false, 20, $4, 0, '2026-12-01', '2026-12-10', '2026-12-09', true, $5::jsonb) RETURNING id`,
        [cadId, T, catPre, recebida, gd(o.recebidaNoSalvar ? GRADE_SO_ENVIADA : GRADE)],
      );
      p.posId = await id("INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo, observacao) VALUES ($1, $2, $3, true, 'pos') RETURNING id", [cadId, T, catPos]);
      if (o.preFinalizado === false) {
        p.extraIds.push(
          await id(
            `INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo, interno, quantidade_enviada, data_enviado, data_prevista)
             VALUES ($1, $2, $3, true, false, 10, '2026-12-02', '2026-12-12') RETURNING id`,
            [cadId, T, catPre2],
          ),
        );
      }
      for (const ex of o.extras ?? []) {
        p.extraIds.push(
          await id(
            `INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo, interno, quantidade_enviada, quantidade_recebida, data_enviado, data_prevista, data_entregue, detalhado, grade_detalhe)
             VALUES ($1, $2, $3, true, $4, 8, 8, '2026-12-02', '2026-12-11', '2026-12-10', false, $5::jsonb) RETURNING id`,
            [cadId, T, catPre2, ex === "interno", ex === "grade_antiga_nao_destrinchada" ? JSON.stringify({ [v1]: { P: { enviada: 4, recebida: 4, defeito: 0 } } }) : "{}"],
          ),
        );
      }
      if (o.blocoAntigo) {
        // destrinchado, finalizado, mas a quantidade gravada (99) e DIFERENTE da soma da grade (8): o payload cru da tela (soma) muda a coluna e e recusado
        p.antigoId = await id(
          `INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo, interno, quantidade_enviada, quantidade_recebida, quantidade_defeito,
                                                      data_enviado, data_prevista, data_entregue, detalhado, grade_detalhe)
           VALUES ($1, $2, $3, true, false, 99, 99, 0, '2026-12-03', '2026-12-13', '2026-12-11', true, $4::jsonb) RETURNING id`,
          [cadId, T, catPre2, JSON.stringify({ [v1]: { P: { enviada: 4, recebida: 4, defeito: 0 }, M: { enviada: 4, recebida: 4, defeito: 0 } } })],
        );
      }
    }
    if ((o.cq ?? "pendente") !== "nenhum") {
      await c.query("INSERT INTO public.controle_qualidade (tenant_id, cad_id, status) VALUES ($1, $2, $3)", [T, cadId, o.cq === "confirmado" ? "confirmado" : "pendente"]);
    }
    return p;
  });
}

/** Tudo o que a trava protege, como linhas inteiras (com ids): depois de uma tentativa RECUSADA tem de estar IDENTICO. */
export async function foto(c: Client, p: PalcoExp): Promise<unknown> {
  const q = async (sql: string, par: any[]) => (await c.query(sql, par)).rows.map((r) => r.r);
  const cadFilho = (t: string) => `SELECT to_jsonb(x) AS r FROM public.${t} x WHERE x.cad_id = $1 ORDER BY x.id`;
  return {
    servicos: await q("SELECT to_jsonb(x) AS r FROM public.producao_terceirizados x WHERE x.cad_id = $1 ORDER BY x.id", [p.cadId]),
    cad: await q("SELECT to_jsonb(x) AS r FROM public.cad x WHERE x.id = $1", [p.cadId]),
    cad_tecidos: await q(cadFilho("cad_tecidos"), [p.cadId]),
    cad_tecido_variantes: await q("SELECT to_jsonb(v) AS r FROM public.cad_tecido_variantes v JOIN public.cad_tecidos t ON t.id = v.cad_tecido_id WHERE t.cad_id = $1 ORDER BY v.id", [p.cadId]),
    cad_aviamentos: await q(cadFilho("cad_aviamentos"), [p.cadId]),
    cad_etiquetas: await q(cadFilho("cad_etiquetas"), [p.cadId]),
    cad_grades: await q(cadFilho("cad_grades"), [p.cadId]),
    modelo_tecidos: await q("SELECT to_jsonb(x) AS r FROM public.modelo_tecidos x WHERE x.modelo_id = $1 ORDER BY x.id", [p.modeloId]),
    modelo_tecido_variantes: await q("SELECT to_jsonb(v) AS r FROM public.modelo_tecido_variantes v JOIN public.modelo_tecidos t ON t.id = v.modelo_tecido_id WHERE t.modelo_id = $1 ORDER BY v.id", [p.modeloId]),
    modelo_aviamentos: await q("SELECT to_jsonb(x) AS r FROM public.modelo_aviamentos x WHERE x.modelo_id = $1 ORDER BY x.id", [p.modeloId]),
    modelo_etiquetas: await q("SELECT to_jsonb(x) AS r FROM public.modelo_etiquetas x WHERE x.modelo_id = $1 ORDER BY x.id", [p.modeloId]),
    modelo_grades: await q("SELECT to_jsonb(x) AS r FROM public.modelo_grades x WHERE x.modelo_id = $1 ORDER BY x.id", [p.modeloId]),
    modelo: (await c.query("SELECT origem, enviado_cad, proporcoes FROM public.modelos WHERE id = $1", [p.modeloId])).rows,
    cq: await q("SELECT to_jsonb(x) AS r FROM public.controle_qualidade x WHERE x.cad_id = $1", [p.cadId]),
  };
}

// ---------------------------------------------------------------------------------------------------------------- escritores, como a tela chama
/** Os servicos ATIVOS do CAD como a tela PCP > Servicos le (`select *`, ativo, created_at, id) - `to_jsonb`: datas como texto, como o PostgREST entrega. */
export async function linhasAtivas(c: Client, cadId: string): Promise<any[]> {
  return (await c.query("SELECT to_jsonb(x) AS r FROM public.producao_terceirizados x WHERE x.cad_id = $1 AND x.ativo = true ORDER BY x.created_at, x.id", [cadId])).rows.map((r) => r.r);
}

/** O `_blocos` + `_rev_base` da tela (blocoDeLinha -> blocoParaPayload) para as linhas dadas, sem mudanca. */
export function payloadDaTela(linhas: any[]): { blocos: any[]; revBase: Record<string, number | boolean> } {
  return {
    blocos: linhas.map((r) => ({ ...blocoParaPayload(blocoDeLinha(r)), ativo: r.ativo !== false })),
    revBase: { ...Object.fromEntries(linhas.filter((r) => r.id).map((r) => [r.id as string, Number(r.rev ?? 0)])), _molde_tocado: false },
  };
}

/** `salvar_terceirizados` com o payload da tela (estado completo), `muda` mexe nos blocos antes de mandar. Como o usuario `quem` (padrao: o editor). */
export async function salvaServicos(c: Client, p: PalcoExp, muda?: (blocos: any[], linhas: any[]) => any[], quem?: string, cadId?: string): Promise<R> {
  const cad = cadId ?? p.cadId;
  const linhas = await linhasAtivas(c, cad);
  const { blocos, revBase } = payloadDaTela(linhas);
  const _blocos = muda ? muda(blocos, linhas) : blocos;
  return como(c, quem ?? p.editor, "SELECT public.salvar_terceirizados($1::uuid, $2::jsonb, $3::text, $4::jsonb)", [cad, JSON.stringify(_blocos), null, JSON.stringify(revBase)]);
}

/** Confirma (ou salva) o recebimento pelo `salvar_cq`, como a Expedicao. */
export async function confirma(c: Client, p: PalcoExp, o: { confirmar?: boolean; variantes?: any[]; reais?: any[]; quem?: string; cadId?: string } = {}): Promise<R> {
  return como(c, o.quem ?? p.editor, "SELECT public.salvar_cq($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, $5::boolean, $6::jsonb)", [
    o.cadId ?? p.cadId,
    JSON.stringify({ observacoes_cq: null }),
    JSON.stringify(o.variantes ?? []),
    JSON.stringify(o.reais ?? []),
    o.confirmar ?? true,
    null,
  ]);
}

export const HEADER_OK = [
  "nome", "ref", "estilista_id", "linha_id", "colecao", "colecao_id", "subcolecao", "semana", "mes_id", "ano_id", "categoria_principal_id", "subcategoria1_id", "subcategoria2_id",
  "origem", "preco_venda", "preco_atacado", "markup_editado", "data_lancamento", "data_lancamento_real", "tecidos_planejados", "status_planejamento", "croqui_url", "desenho_tecnico_url",
  "fotos_modelo", "fotos_referencia", "observacoes_gerais", "observacoes_mao_obra", "versao", "modelo_base_id", "custo_simulado", "data_desenho_tecnico", "data_aprovacao",
  "observacoes_tecnicas", "motivo_cancelamento", "ficha_medida_url", "descricao_produto", "proporcoes", "custos_adicionais", "tamanho_tipo", "titulo_pagina", "peso_kg",
  "comprimento_cm", "largura_cm", "altura_cm", "ncm", "preco_anterior", "keywords", "lacrado", "molde",
] as const;

export interface ArgsCard {
  header: Record<string, unknown> | null;
  bom: { tecidos: any[]; aviamentos: any[]; grades: any[] } | null;
  etiquetas: any[] | null;
  cad: Record<string, any> | null;
}

/** O BOM, os insumos e o CAD de um card, lidos das linhas do banco no formato que a RPC valida (como quem chama o servidor por fora da tela). */
export async function blocosDoBanco(c: Client, modeloId: string): Promise<{ bom: NonNullable<ArgsCard["bom"]>; etiquetas: any[]; cad: Record<string, any> }> {
  const j = async (sql: string, par: any[]) => (await c.query(sql, par)).rows[0].r;
  const bom = {
    tecidos: await j(
      `SELECT coalesce(jsonb_agg(jsonb_build_object('artigo_id', t.artigo_id, 'numero', t.numero, 'tipo', t.tipo, 'consumo', t.consumo, 'loss_percent', t.loss_percent,
                'custo_previsto', coalesce(to_jsonb(t) ->> 'custo_previsto', '0')::numeric,
                'variantes', (SELECT coalesce(jsonb_agg(v.variante_tecido_id ORDER BY v.ordem), '[]'::jsonb) FROM public.modelo_tecido_variantes v WHERE v.modelo_tecido_id = t.id),
                'multiplicadores', (SELECT coalesce(jsonb_agg(v.multiplicador ORDER BY v.ordem), '[]'::jsonb) FROM public.modelo_tecido_variantes v WHERE v.modelo_tecido_id = t.id)
              ) ORDER BY t.numero, t.tipo), '[]'::jsonb) AS r FROM public.modelo_tecidos t WHERE t.modelo_id = $1`, [modeloId]),
    aviamentos: await j(
      `SELECT coalesce(jsonb_agg(jsonb_build_object('aviamento_id', a.aviamento_id, 'variante_aviamento_id', a.variante_aviamento_id, 'numero', a.numero, 'consumo', a.consumo,
                'loss_percent', a.loss_percent, 'custo_previsto', coalesce(to_jsonb(a) ->> 'custo_previsto', '0')::numeric) ORDER BY a.numero), '[]'::jsonb) AS r
         FROM public.modelo_aviamentos a WHERE a.modelo_id = $1`, [modeloId]),
    grades: await j(
      `SELECT coalesce(jsonb_agg(jsonb_build_object('variante_numero', g.variante_numero, 'grade_total', g.grade_total, 'grades', g.grades, 'confirma_sobra', false) ORDER BY g.variante_numero), '[]'::jsonb) AS r
         FROM public.modelo_grades g WHERE g.modelo_id = $1`, [modeloId]),
  };
  const etiquetas = await j(
    `SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'etiqueta_id', x.etiqueta_id, 'cor_id', x.cor_id, 'consumo', x.consumo, 'loss_percent', x.loss_percent,
              'custo_previsto', coalesce(to_jsonb(x) ->> 'custo_previsto', '0')::numeric) ORDER BY x.numero), '[]'::jsonb) AS r
       FROM public.modelo_etiquetas x WHERE x.modelo_id = $1`, [modeloId]);
  const cad = await j(
    `SELECT jsonb_build_object(
       'tecidos', (SELECT coalesce(jsonb_agg(jsonb_build_object('artigo_id', t.artigo_id, 'numero', t.numero, 'tipo', t.tipo, 'consumo_cad', t.consumo_cad, 'loss_percent_cad', t.loss_percent_cad,
                      'custo_cad', t.custo_cad, 'tamanho_folha', t.tamanho_folha,
                      'variantes', (SELECT coalesce(jsonb_agg(jsonb_build_object('variante_tecido_id', v.variante_tecido_id, 'ordem', v.ordem, 'multiplicador', v.multiplicador,
                                   'quantidade_folhas', v.quantidade_folhas, 'metragem_planejada', v.metragem_planejada, 'metragem_enviada', v.metragem_enviada) ORDER BY v.ordem), '[]'::jsonb)
                                      FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = t.id)) ORDER BY t.numero, t.tipo), '[]'::jsonb) FROM public.cad_tecidos t WHERE t.cad_id = c.id),
       'grades', (SELECT coalesce(jsonb_agg(jsonb_build_object('variante_numero', g.variante_numero, 'grade_total', g.grade_total_planejada, 'grades', g.grades_planejadas, 'confirma_sobra', false) ORDER BY g.variante_numero), '[]'::jsonb)
                    FROM public.cad_grades g WHERE g.cad_id = c.id),
       'aviamentos', (SELECT coalesce(jsonb_agg(jsonb_build_object('aviamento_id', a.aviamento_id, 'variante_aviamento_id', a.variante_aviamento_id, 'numero', a.numero, 'consumo', a.consumo,
                        'quantidade_enviar', a.quantidade_enviar, 'quantidade_separar', a.quantidade_separar) ORDER BY a.numero, a.id), '[]'::jsonb) FROM public.cad_aviamentos a WHERE a.cad_id = c.id),
       'etiquetas', (SELECT coalesce(jsonb_agg(jsonb_build_object('etiqueta_id', e.etiqueta_id, 'cor_id', e.cor_id, 'consumo', e.consumo, 'quantidade_planejada', e.quantidade_planejada,
                        'quantidade_enviar', e.quantidade_enviar, 'enviar_por_tamanho', e.enviar_por_tamanho) ORDER BY e.id), '[]'::jsonb) FROM public.cad_etiquetas e WHERE e.cad_id = c.id),
       'proporcoes', m.proporcoes, 'observacoes_molde', c.observacoes_molde, 'data_previsao_corte', c.data_previsao_corte) AS r
       FROM public.cad c JOIN public.modelos m ON m.id = c.modelo_id WHERE c.modelo_id = $1`, [modeloId]);
  return { bom, etiquetas, cad };
}

/** O cabecalho que a tela manda: as colunas da lista do Salvar, lidas do banco. */
export async function cabecalhoDoBanco(c: Client, modeloId: string): Promise<Record<string, unknown>> {
  const r = (await c.query("SELECT to_jsonb(m) AS r FROM public.modelos m WHERE m.id = $1", [modeloId])).rows[0].r as Record<string, unknown>;
  return Object.fromEntries(HEADER_OK.filter((k) => k in r).map((k) => [k, r[k]]));
}

/**
 * `salvar_card_planejamento`. Padrao (R2): o payload da tela TRAVADA = cabecalho lido do banco + `_bom`, `_etiquetas` e `_cad` NULOS. `completo: true` preenche os blocos em JSON
 * a partir das linhas LIDAS (como quem chama o servidor por fora da tela). `muda` mexe nos argumentos antes de mandar. Como o usuario `quem` (padrao: o editor).
 */
export async function salvaCard(c: Client, p: PalcoExp, muda?: (a: ArgsCard) => ArgsCard | void, o: { completo?: boolean; quem?: string; modeloId?: string } = {}): Promise<R> {
  const modeloId = o.modeloId ?? p.modeloId;
  let a: ArgsCard = { header: await cabecalhoDoBanco(c, modeloId), bom: null, etiquetas: null, cad: null };
  if (o.completo) {
    const b = await blocosDoBanco(c, modeloId);
    a = { ...a, bom: b.bom, etiquetas: b.etiquetas, cad: b.cad };
  }
  if (muda) a = muda(a) ?? a;
  const rev = Number((await um<{ rev: string }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [modeloId])).rev);
  const j = (x: unknown) => (x == null ? null : JSON.stringify(x));
  return como(
    c,
    o.quem ?? p.editor,
    "SELECT public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::integer, $4::jsonb, $5::jsonb, $6::jsonb, NULL, NULL, NULL, '{}'::jsonb, NULL) AS r",
    [modeloId, j(a.header), rev, j(a.bom), j(a.etiquetas), j(a.cad)],
  );
}

/** `salvar_cad_completo` com o CAD lido das linhas do banco (`muda` mexe antes de mandar). */
/**
 * Chamada direta a `salvar_modelo_bom` (a RPC do BOM do card, com EXECUTE para o authenticated; `salvar_card_planejamento` chama o `_core` por dentro e nao passa por ela):
 * o BOM lido das linhas do banco, `muda` mexe no payload antes de mandar.
 */
export async function salvaBom(c: Client, p: PalcoExp, muda?: (bom: { tecidos: any[]; aviamentos: any[]; grades: any[] }) => void, o: { quem?: string; modeloId?: string } = {}): Promise<R> {
  const modeloId = o.modeloId ?? p.modeloId;
  const bom = { ...(await blocosDoBanco(c, modeloId)).bom };
  if (muda) muda(bom);
  const rev = Number((await um<{ rev: string }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [modeloId])).rev);
  const j = (x: unknown) => JSON.stringify(x);
  return como(c, o.quem ?? p.editor, "SELECT public.salvar_modelo_bom($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, $5::integer)", [modeloId, j(bom.tecidos), j(bom.aviamentos), j(bom.grades), rev]);
}

export async function salvaCad(c: Client, p: PalcoExp, muda?: (cad: Record<string, any>) => Record<string, any> | void, quem?: string): Promise<R> {
  let { cad } = await blocosDoBanco(c, p.modeloId);
  if (muda) cad = muda(cad) ?? cad;
  return como(c, quem ?? p.editor, "SELECT public.salvar_cad_completo($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7::text, $8::date) AS r", [
    p.modeloId, JSON.stringify(cad.tecidos), JSON.stringify(cad.grades), JSON.stringify(cad.aviamentos), JSON.stringify(cad.etiquetas), JSON.stringify(cad.proporcoes ?? {}), cad.observacoes_molde ?? null, cad.data_previsao_corte ?? null,
  ]);
}

/** Desmarca a confirmacao (a Expedicao), como o editor. */
export const desmarca = (c: Client, p: PalcoExp): Promise<R> => como(c, p.editor, "SELECT public.desmarcar_cq($1::uuid)", [p.cadId]);

/** Palco ja CONFIRMADO pelo Confirmar de verdade (a ida viva, `salvar_cq` como o editor). */
export async function palcoConfirmado(c: Client, o: OpcPalco = {}): Promise<PalcoExp> {
  await aplicaExpTrava(c);
  const p = await palcoExpTrava(c, o);
  ok(await confirma(c, p));
  return p;
}

/** Quantos servicos ATIVOS e PRE ha no CAD (ate a costura), para conferir que as linhas SUMIRAM. */
export async function contaServicos(c: Client, cadId: string): Promise<{ total: number; pre: number; pos: number }> {
  const r = (
    await c.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE coalesce(ct.etapa, 'ate_costura') <> 'pos_costura')::int AS pre,
              count(*) FILTER (WHERE ct.etapa = 'pos_costura')::int AS pos
         FROM public.producao_terceirizados pt LEFT JOIN public.categorias_terceirizado ct ON ct.id = pt.categoria_terceirizado_id WHERE pt.cad_id = $1`,
      [cadId],
    )
  ).rows[0];
  return { total: r.total, pre: r.pre, pos: r.pos };
}
