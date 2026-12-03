/**
 * Consumo CAD zerado - Etapa 2a: o CAD NASCE com consumo/perda/custo ZERADOS ao Enviar a Explosao (para a copia do BOM).
 * Migration `20261220110000_enviar_cad_consumo_zero` aplicada DENTRO da txn (aplicarArquivo, so na copia local; NUNCA \i).
 * Troca unica em `_enviar_modelo_para_cad_core` (caminho "CAD novo"): consumo_cad/loss_percent_cad/custo_cad = 0 em vez de copiar o BOM.
 * O resto NAO muda: aviamentos seguem copiados (consumo e quantidades derivadas da grade), grade e variantes idem, e o caminho
 * "CAD ja existia" nao reinsere cad_tecidos.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semJwt, um, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { kanbanChaveDesligada } from "./loja-fixture";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG = "supabase/migrations/20261220110000_enviar_cad_consumo_zero.sql";
const DOWN = "supabase/rollback/20261220110000_enviar_cad_consumo_zero_down.sql";
const SIG = "public._enviar_modelo_para_cad_core(uuid,text,text)";
const MD5_ANTES = "0b14d30b2c8f385ce4955de2fa369f2b";
const MD5_DEPOIS = "504267af311faa968294963834d49ac9";

const md5Vivo = async (c: Client) =>
  (await um<{ m: string }>(c, `select md5(pg_get_functiondef($1::regprocedure)) as m`, [SIG])).m;

type Fx = { modelo: string; art1: string; art2: string; avi: string };

/** Modelo interno da Loja Teste, pronto para enviar a Explosao: BOM de 2 tecidos (com consumo/perda/custo), 1 aviamento, grade total 10. */
async function semeia(c: Client, nome: string): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: any[]) => (await um<{ id: string }>(c, sql, p)).id;
    // so escreve em tenant_config se a Loja Teste da copia estiver diferente (menos disputa de linha com outras suites em paralelo)
    const cfg = await um<{ k: boolean | null; st: string | null; rq: any }>(
      c, `select kanban_automatico as k, explosao_envio_status as st, explosao_requisitos as rq from public.tenant_config where tenant_id = $1`, [T]);
    if (cfg?.k) await kanbanChaveDesligada(c);
    if (cfg?.st !== null || (Array.isArray(cfg?.rq) ? cfg.rq.length > 0 : cfg?.rq != null && cfg.rq !== "[]")) {
      await c.query(`update public.tenant_config set explosao_envio_status = null, explosao_requisitos = '[]'::jsonb where tenant_id = $1`, [T]);
    }
    const art1 = await id(`insert into artigos (tenant_id, nome, unidade_medida) values ($1, 'ITEST-CZ tecido 1', 'metro') returning id`, [T]);
    const art2 = await id(`insert into artigos (tenant_id, nome, unidade_medida) values ($1, 'ITEST-CZ forro', 'metro') returning id`, [T]);
    const v1 = await id(`insert into variantes_tecido (tenant_id, artigo_id, nome_variante) values ($1, $2, 'CZ-A') returning id`, [T, art1]);
    const avi = await id(`select id from aviamentos where tenant_id = $1 order by id limit 1`, [T]); // a Loja Teste da copia tem aviamentos
    const modelo = await id(
      `insert into modelos (tenant_id, nome, status_desenvolvimento) values ($1, $2, 'aprovado') returning id`, [T, `ITEST-CZ ${nome}`]);
    const mt1 = await id(
      `insert into modelo_tecidos (modelo_id, artigo_id, tipo, numero, consumo, loss_percent, custo_previsto) values ($1, $2, 'tecido', 1, 2.0, 5, 12.5) returning id`,
      [modelo, art1]);
    await c.query(
      `insert into modelo_tecidos (modelo_id, artigo_id, tipo, numero, consumo, loss_percent, custo_previsto) values ($1, $2, 'forro', 2, 1.5, 3, 7)`,
      [modelo, art2]);
    await c.query(`insert into modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) values ($1, $2, 1, 2)`, [mt1, v1]);
    await c.query(`insert into modelo_grades (modelo_id, variante_numero, grades, grade_total) values ($1, 1, '{"M": 10}'::jsonb, 10)`, [modelo]);
    await c.query(`insert into modelo_aviamentos (modelo_id, aviamento_id, numero, consumo) values ($1, $2, 1, 3)`, [modelo, avi]);
    return { modelo, art1, art2, avi };
  });
}

async function envia(c: Client, modelo: string): Promise<string> {
  await comoUsuario(c);
  return (await um<{ cad_id: string }>(c, `select public._enviar_modelo_para_cad_core($1) as cad_id`, [modelo])).cad_id;
}

const tecidosDoCad = async (c: Client, cad: string) =>
  (
    await c.query(
      `select numero, tipo, consumo_cad::float8 as consumo, loss_percent_cad::float8 as perda, custo_cad::float8 as custo
         from public.cad_tecidos where cad_id = $1 order by numero`, [cad])
  ).rows as { numero: number; tipo: string; consumo: number; perda: number; custo: number }[];

describe.skipIf(!RODA)("Enviar a Explosao: CAD nasce com consumo/perda/custo ZERADOS (Etapa 2a)", () => {
  it("cad_tecidos nasce com consumo_cad = loss_percent_cad = custo_cad = 0 (BOM com 2,0 / 5 / 12,50 NAO e copiado); o BOM fica intacto", async () => {
    await withTx(async (c) => {
      await comoUsuario(c); // ordem de travas igual a de explosao-envio (linha do usuario ANTES do objeto da funcao): sem deadlock em paralelo
      await aplicarArquivo(c, MIG);
      const fx = await semeia(c, "zero");
      const cad = await envia(c, fx.modelo);

      const ts = await tecidosDoCad(c, cad);
      expect(ts).toHaveLength(2);
      expect(ts.map((t) => [t.numero, t.tipo, t.consumo, t.perda, t.custo])).toEqual([
        [1, "tecido", 0, 0, 0],
        [2, "forro", 0, 0, 0],
      ]);
      // o BOM (modelo_tecidos) NAO muda: so a copia para o CAD parou
      const bom = (await c.query(`select numero, consumo::float8 as consumo, loss_percent::float8 as perda, custo_previsto::float8 as custo from public.modelo_tecidos where modelo_id = $1 order by numero`, [fx.modelo])).rows;
      expect(bom).toEqual([
        { numero: 1, consumo: 2, perda: 5, custo: 12.5 },
        { numero: 2, consumo: 1.5, perda: 3, custo: 7 },
      ]);
      // o modelo segue marcado como enviado
      expect((await um<{ e: boolean }>(c, `select enviado_cad as e from public.modelos where id = $1`, [fx.modelo])).e).toBe(true);
    });
  });

  it("nao regrediu: aviamentos seguem copiados e derivados da grade; grade e variantes (ordem/multiplicador, metragem 0) idem", async () => {
    await withTx(async (c) => {
      await comoUsuario(c); // ordem de travas igual a de explosao-envio (linha do usuario ANTES do objeto da funcao): sem deadlock em paralelo
      await aplicarArquivo(c, MIG);
      const fx = await semeia(c, "aviamento");
      const cad = await envia(c, fx.modelo);

      const avi = await um<{ consumo: number; enviar: number; separar: number; aviamento_id: string }>(
        c,
        `select consumo::float8 as consumo, quantidade_enviar::float8 as enviar, quantidade_separar::float8 as separar, aviamento_id
           from public.cad_aviamentos where cad_id = $1`, [cad]);
      expect(avi.aviamento_id).toBe(fx.avi);
      expect(avi.consumo).toBe(3); // consumo do BOM copiado
      expect(avi.enviar).toBe(30); // 3 x grade total 10 (NAO zerou)
      expect(avi.separar).toBe(30);

      const gr = await um<{ n: number; tot: number }>(c, `select count(*)::int as n, coalesce(sum(grade_total_planejada),0)::float8 as tot from public.cad_grades where cad_id = $1`, [cad]);
      expect(gr).toEqual({ n: 1, tot: 10 });

      const v = await um<{ ordem: number; mult: number; plan: number; env: number; folhas: number }>(
        c,
        `select v.ordem, v.multiplicador::float8 as mult, v.metragem_planejada::float8 as plan, v.metragem_enviada::float8 as env, v.quantidade_folhas::float8 as folhas
           from public.cad_tecido_variantes v join public.cad_tecidos t on t.id = v.cad_tecido_id where t.cad_id = $1 and t.numero = 1`, [cad]);
      expect(v).toEqual({ ordem: 1, mult: 2, plan: 0, env: 0, folhas: 0 });
    });
  });

  it("caminho 'CAD ja existia' fica intocado: nao reinsere nem mexe em cad_tecidos (consumo digitado pela pessoa permanece)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c); // ordem de travas igual a de explosao-envio (linha do usuario ANTES do objeto da funcao): sem deadlock em paralelo
      await aplicarArquivo(c, MIG);
      const fx = await semeia(c, "ja-existia");
      const cad = await semJwt(c, async () => {
        const id = (await um<{ id: string }>(c, `insert into public.cad (tenant_id, modelo_id) values ($1, $2) returning id`, [T, fx.modelo])).id;
        await c.query(
          `insert into public.cad_tecidos (cad_id, artigo_id, numero, tipo, consumo_cad, loss_percent_cad, custo_cad) values ($1, $2, 1, 'tecido', 7, 4, 99)`, [id, fx.art1]);
        return id;
      });
      expect(await envia(c, fx.modelo)).toBe(cad);
      const ts = await tecidosDoCad(c, cad);
      expect(ts).toEqual([{ numero: 1, tipo: "tecido", consumo: 7, perda: 4, custo: 99 }]);
    });
  });

  it("md5: depois da ida = DEPOIS fixado; aplicar de novo e idempotente; a volta devolve o ANTES e o CAD volta a copiar o BOM", async () => {
    await withTx(async (c) => {
      await comoUsuario(c); // ordem de travas igual a de explosao-envio (linha do usuario ANTES do objeto da funcao): sem deadlock em paralelo
      await aplicarArquivo(c, MIG);
      expect(await md5Vivo(c)).toBe(MD5_DEPOIS);
      await aplicarArquivo(c, MIG); // 2a vez: guarda aceita o DEPOIS, pos-condicao confere
      expect(await md5Vivo(c)).toBe(MD5_DEPOIS);

      await aplicarArquivo(c, DOWN);
      expect(await md5Vivo(c)).toBe(MD5_ANTES);
      await aplicarArquivo(c, DOWN); // idempotente tambem

      // com o texto de ANTES (a volta) o comportamento antigo reaparece: o CAD copia o BOM
      const fx = await semeia(c, "volta");
      const cad = await envia(c, fx.modelo);
      expect((await tecidosDoCad(c, cad)).map((t) => [t.consumo, t.perda, t.custo])).toEqual([
        [2, 5, 12.5],
        [1.5, 3, 7],
      ]);

      // e a ida de novo zera (outro card)
      await aplicarArquivo(c, MIG);
      const fx2 = await semeia(c, "volta-ida");
      const cad2 = await envia(c, fx2.modelo);
      expect((await tecidosDoCad(c, cad2)).every((t) => t.consumo === 0 && t.perda === 0 && t.custo === 0)).toBe(true);
    });
  });

  it("guarda: funcao em estado inesperado => a ida e a volta ABORTAM sem trocar nada", async () => {
    await withTx(async (c) => {
      await comoUsuario(c); // ordem de travas igual a de explosao-envio (linha do usuario ANTES do objeto da funcao): sem deadlock em paralelo
      await aplicarArquivo(c, MIG);
      await c.query(`alter function ${SIG} set statement_timeout = '45s'`); // muda o texto (md5) sem mudar o comportamento
      const alterado = await md5Vivo(c);
      expect(alterado).not.toBe(MD5_DEPOIS);

      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/enviar_cad_zero_guard/);
      await expect(aplicarArquivo(c, DOWN)).rejects.toThrow(/enviar_cad_zero_down/);
      expect(await md5Vivo(c)).toBe(alterado); // nada foi trocado
    });
  });
});
