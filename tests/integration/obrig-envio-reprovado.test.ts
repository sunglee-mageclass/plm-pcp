/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 6C (banco): (1) card em REPROVADO não vai ao PCP; (2) restaurar o retrato do kanban respeita o teto dos obrigatórios.
 * Migration `supabase/migrations/20261231998700_obrig_envio_reprovado.sql` + inverso `_down` em `supabase/rollback/`. Brief: `.superpowers/sdd/2026-12-24-campos-obrigatorios/task-6C-coordenador.md` (+ `task-6C-sondagem.md`).
 * Decisão do dono (painel m-pcp-reprovado, 25/dez, resposta "A"): `salvar_explosao(_enviar=true)` (1º envio e Reenviar PELO BOTÃO), `baixar_estoque_tecido_corte` (1º envio) e `enviar_explosao_pcp` recusam o card em Reprovado com
 * "Card está em Reprovado"; o Salvar comum e o Salvar confirmado de produto já enviado seguem LIVRES (D5/R5). C14: "ninguém passa por cima, nem super admin" → `kanban_restaurar` capa cada card no teto.
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local, exceto o bloco `fura_duas_pessoas` (2 conexões, COMMIT real: só roda com a migration aplicada DE VERDADE na cópia; devolve a Loja Teste ao que era).
 * `T6C_RED=1` deixa a 998700 de fora (o texto de ANTES na txn): a rodada VERMELHA. Nomes: `fura_*` = tentativa de furar que TEM de ser recusada; `consequencia_*` = passa por decisão registrada.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, semJwt, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { desfazE2SePreciso } from "./e2-grade-helpers";
import { conecta, destinoDaCorrida, dispara, entra, esperaBloqueio, pidDe } from "./lacrado-corrida-helpers";
import { OBRIG_998700_MD5 as M } from "./obrig-envio-dados";
import { md5BkSucessor } from "./bk-helpers";
import { FLUXO, T, U_SUPER, criarCard, entraComo, fechaPosicao, prepararLoja, rpc, type OpcoesLoja } from "./obrig-helpers";
import {
  U_COMUM as U_EXPL, G_TEC, P_ESTAVEL, chama, comoQuem, enviadoDeVerdade, estado, falha, montaProduto, ok, payloadDe, preparo, rev, salva, usuarios as usuariosBxe, type PayloadDb, type Prod, type Res,
} from "./bxe-fixture";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231998700_obrig_envio_reprovado.sql";
const DOWN = "supabase/rollback/20261231998700_obrig_envio_reprovado_down.sql";
const RED = process.env.T6C_RED === "1";
const RODA = hasDb && ehBancoLocal();
const NCM1 = "61044300";
const ler = (rel: string): string => readFileSync(ROOT + rel, "utf8");

const FLUXO5 = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "aprovado"] as const;
const [sa, sb, sc, sd, se] = FLUXO5;
void [sb, sd];
/** NCM exigido a partir da coluna `c`; liga/desliga LIGADO. */
const LOJA: OpcoesLoja = { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: sc }, fluxo: FLUXO5, exigeEnvio: true };
const LOJA_SEM_CAMPO: OpcoesLoja = { permitidos: [], colunas: {}, fluxo: FLUXO5 };

const SQL_BOTAO = "select public.enviar_explosao_pcp($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, $5::integer) as r";
const SQL_BAIXAR = "select public.baixar_estoque_tecido_corte($1::uuid, $2::integer) as r";
const SQL_SALVAR_ENVIAR = "select public.salvar_explosao($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, $5::integer, true) as r";

// ───────────────────────── infraestrutura ─────────────────────────
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}
async function aplica(c: Client, rel: string): Promise<void> {
  exigeBancoLocal();
  await desfazE2SePreciso(c); // a ida e o `_down` da 998700 so aceitam o texto dela: a 999720 (por cima de `salvar_explosao`) sai antes
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
}
const md5Vivo = async (c: Client, sig: string): Promise<string | null> => (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
const defVivo = async (c: Client, sig: string): Promise<string> => (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
/** As 4 funções que a 998700 redefine. */
const QUATRO = [M.salvar, M.baixar, M.restaurar, M.previa] as const;
/** As 4 + o helper novo (sem ANTES), para a mesma conta de md5 e ACL. */
const SIGS = [...QUATRO.map((f) => f.sig), M.helper.sig] as const;
const aclEmd5 = async (c: Client): Promise<Array<{ s: string; m: string; a: string | null }>> =>
  (await c.query("SELECT p.oid::regprocedure::text AS s, md5(pg_get_functiondef(p.oid)) AS m, p.proacl::text AS a FROM pg_proc p WHERE p.oid = ANY (ARRAY(SELECT to_regprocedure(x) FROM unnest($1::text[]) x WHERE to_regprocedure(x) IS NOT NULL)) ORDER BY 1", [SIGS])).rows;
/** A 998700 está viva NESTA txn? (as 4 funções no DEPOIS) */
const viva = async (c: Client): Promise<boolean> => {
  for (const f of QUATRO) if ((await md5Vivo(c, f.sig)) !== f.depois) return false;
  return true;
};
/** Garante o estado do teste NESTA txn: com `T6C_RED=1` o texto de ANTES; sem ele, a 998700 viva. A 998000, a 998500 e a 998600 TÊM de estar vivas na cópia local. */
async function garante(c: Client): Promise<void> {
  await desfazE2SePreciso(c); // a 999720 (Deploy E parte d) fica por cima de `salvar_explosao`: este arquivo testa a 998700 EXATA (sem a 720)
  const on = await viva(c);
  if (RED) {
    if (on) await aplica(c, DOWN);
    return;
  }
  if (!on) await aplica(c, MIG);
}
const tx = (fn: (c: Client) => Promise<void>): Promise<void> =>
  withTx(async (c) => {
    await garante(c);
    await fn(c);
  });

async function modulos(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": true, \"entrada_saida\": true, \"producao\": true}'::jsonb WHERE tenant_id = $1", [T]);
  });
}

// ───────────────────────── cena da EXPLOSÃO (CAD + produto) ─────────────────────────
interface SpecProd { enviado?: boolean; ncm?: string | null; dev?: string | null; plan?: string; ordem?: boolean }
/**
 * Produtos da Loja Teste (fixture do Deploy B). `dev` = `status_desenvolvimento` do card (padrão `aprovado`); `plan` = `status_planejamento` (padrão não mexe: `em_planejamento`). A loja nasce INERTE (para montar/enviar de verdade
 * sem conferência) e só depois recebe a regra. Devolve com o JWT do usuário da Explosão ativo.
 */
async function cenaExplosao(c: Client, loja: OpcoesLoja, specs: SpecProd[]): Promise<Prod[]> {
  await prepararLoja(c, LOJA_SEM_CAMPO);
  await usuariosBxe(c);
  const ps: Prod[] = [];
  for (const s of specs) {
    const p = s.enviado ? await enviadoDeVerdade(c) : await montaProduto(c, G_TEC, { enviado: false });
    await preparo(c, async () => {
      await c.query("UPDATE public.modelos SET status_desenvolvimento = $2, ordem_criacao_enviada = $3, ncm = $4 WHERE id = $1", [p.modelo, s.dev === undefined ? se : s.dev, s.ordem ?? true, s.ncm === undefined ? null : s.ncm]);
      if (s.plan) await c.query("UPDATE public.modelos SET status_planejamento = $2 WHERE id = $1", [p.modelo, s.plan]);
    });
    ps.push(p);
  }
  await prepararLoja(c, loja);
  await modulos(c);
  await comoQuem(c, U_EXPL);
  return ps;
}
/** Muda o status do card DEPOIS (como a gravação direta do Plan. Tecido / Sheet): sem JWT. */
const statusDo = async (c: Client, p: Prod, dev: string | null, plan: string): Promise<void> => {
  await preparo(c, async () => {
    await c.query("UPDATE public.modelos SET status_desenvolvimento = $2, status_planejamento = $3 WHERE id = $1", [p.modelo, dev, plan]);
  });
};
async function salvar(c: Client, p: Prod, pay: PayloadDb, enviarFlag: boolean, revBase: number | null | "atual" = "atual", uid: string = U_EXPL): Promise<Res> {
  await comoQuem(c, uid);
  if (enviarFlag) {
    const rb = revBase === "atual" ? await rev(c, p.cad) : revBase;
    return chama(c, SQL_SALVAR_ENVIAR, [p.cad, JSON.stringify(pay.variantes), JSON.stringify(pay.aviamentos), JSON.stringify(pay.etiquetas), rb]);
  }
  return salva(c, p, pay, false, revBase);
}
async function botao(c: Client, p: Prod, pay: PayloadDb, revBase: number | null | "atual" = "atual", uid: string = U_EXPL): Promise<Res> {
  await comoQuem(c, uid);
  const rb = revBase === "atual" ? await rev(c, p.cad) : revBase;
  return chama(c, SQL_BOTAO, [p.cad, JSON.stringify(pay.variantes), JSON.stringify(pay.aviamentos), JSON.stringify(pay.etiquetas), rb]);
}
async function baixar(c: Client, p: Prod, revBase: number | null | "atual" = "atual", uid: string = U_EXPL): Promise<Res> {
  await comoQuem(c, uid);
  const rb = revBase === "atual" ? await rev(c, p.cad) : revBase;
  return chama(c, SQL_BAIXAR, [p.cad, rb]);
}
const PAY = (p: Prod): PayloadDb => payloadDe(p, P_ESTAVEL);
const PAY_MUDOU = (p: Prod): PayloadDb => payloadDe(p, { tecido: { v1: { metragem: 120, folhas: 10 } }, aviamentos: {}, insumos: {} });
const cadDe = async (c: Client, p: Prod) => um<{ enviado_corte: boolean; status_corte: string; rev: string }>(c, "SELECT enviado_corte, status_corte, rev::text AS rev FROM public.cad WHERE id = $1", [p.cad]);
const marca = async (c: Client): Promise<string> => (await um<{ v: string | null }>(c, "SELECT current_setting('app.obrig_botao_pcp', true) AS v")).v ?? "";
/** A chamada recusou com `card_reprovado_pcp: <card>` (P0001). */
function recusaReprovado(r: Res, p: Prod): void {
  const f = falha(r);
  expect({ code: f.code, msg: f.msg }).toEqual({ code: "P0001", msg: `card_reprovado_pcp: ${p.modelo}` });
}
const semReprovado = (r: Res): void => {
  if (!r.ok) expect(r.msg, "não pode ser a recusa do Reprovado").not.toMatch(/card_reprovado_pcp/);
};

// ═══════════════════════════ 1) 1º envio ao PCP: as 3 portas recusam o card em Reprovado ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio-reprovado — 1º envio ao PCP: card em Reprovado (Dev, Plan ou os dois) é recusado nas 3 portas, sem gravar nada", () => {
  for (const [nome, spec] of [
    ["reprovado_dev_primeiro_envio_recusa", { dev: "reprovado" }],
    ["reprovado_plan_primeiro_envio_recusa", { plan: "reprovado" }],
    ["reprovado_dev_e_plan_primeiro_envio_recusa", { dev: "reprovado", plan: "reprovado" }],
  ] as const) {
    it(`${nome}: salvar_explosao(_enviar = true), o botão enviar_explosao_pcp e baixar_estoque_tecido_corte recusam com card_reprovado_pcp; cad.enviado_corte, os 3 blocos e o livro da baixa ficam iguais`, async () => {
      await tx(async (c) => {
        const [p] = await cenaExplosao(c, LOJA_SEM_CAMPO, [{ enviado: false, ...spec }]);
        const antes = await estado(c, p);
        recusaReprovado(await salvar(c, p, PAY_MUDOU(p), true, null), p);
        recusaReprovado(await botao(c, p, PAY_MUDOU(p), null), p);
        recusaReprovado(await baixar(c, p, null), p);
        expect(await marca(c), "a marca do botão não ficou ligada depois da recusa").toBe("");
        expect((await cadDe(c, p)).enviado_corte, "cad.enviado_corte segue false").toBe(false);
        expect(await estado(c, p), "nada dos 3 blocos nem do livro foi gravado").toEqual(antes);
      });
    });
  }

  it("reprovado_baixar_estoque_primeiro_envio_recusa: a porta baixar_estoque_tecido_corte, sozinha, num produto nunca enviado, com a regra dos obrigatórios LIGADA e o NCM vazio: a mensagem é a do Reprovado", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, dev: "reprovado", ncm: null }]);
      const antes = await estado(c, p);
      recusaReprovado(await baixar(c, p, null), p);
      expect((await cadDe(c, p)).enviado_corte).toBe(false);
      expect(await estado(c, p)).toEqual(antes);
    });
  });

  it("recusa_reprovado_antes_dos_obrigatorios: com NCM exigido vazio e a regra ligada, o card em Reprovado recebe a mensagem do Reprovado (nunca obrigatorios_faltando_envio) nas 3 portas; e no TEXTO das duas RPCs o Reprovado vem antes dos obrigatórios e dos gravadores", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, dev: "reprovado", ncm: null }]);
      recusaReprovado(await botao(c, p, PAY(p), null), p);
      recusaReprovado(await salvar(c, p, PAY(p), true, null), p);
      recusaReprovado(await baixar(c, p, null), p);
      const sal = await defVivo(c, M.salvar.sig);
      expect(sal.indexOf("card_reprovado_pcp"), "salvar_explosao: Reprovado antes dos obrigatórios").toBeGreaterThan(0);
      expect(sal.indexOf("card_reprovado_pcp")).toBeLessThan(sal.indexOf("_obrig_exigir_envio("));
      expect(sal.indexOf("card_reprovado_pcp")).toBeLessThan(sal.indexOf("_salvar_explosao_metragem_core("));
      const bai = await defVivo(c, M.baixar.sig);
      expect(bai.indexOf("card_reprovado_pcp"), "baixar_estoque_tecido_corte: Reprovado antes dos obrigatórios").toBeGreaterThan(0);
      expect(bai.indexOf("card_reprovado_pcp")).toBeLessThan(bai.indexOf("_obrig_exigir_envio("));
      expect(bai.indexOf("card_reprovado_pcp")).toBeLessThan(bai.indexOf("_baixar_estoque_tecido_corte_core("));
    });
  });

  it("nao_reprovado_envia_igual (controle): Dev e Plan fora de Reprovado — em_planejamento, outro status de Planejamento, Dev sem status — enviam pelas 3 portas como sempre", async () => {
    await tx(async (c) => {
      const [a, b, d] = await cenaExplosao(c, LOJA_SEM_CAMPO, [{ enviado: false }, { enviado: false, plan: "aprovado" }, { enviado: false, dev: null }]);
      ok(await botao(c, a, PAY(a), null));
      expect((await cadDe(c, a)).enviado_corte).toBe(true);
      ok(await salvar(c, b, PAY(b), true, null));
      expect((await cadDe(c, b)).enviado_corte).toBe(true);
      ok(await baixar(c, d, null));
      expect((await cadDe(c, d)).enviado_corte).toBe(true);
    });
  });

  it("reprovado_salvar_simples_passa: _enviar = false num produto nunca enviado em Reprovado grava (D5: o Salvar simples da Explosão é livre) e não envia", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, dev: "reprovado", plan: "reprovado" }]);
      ok(await salvar(c, p, PAY_MUDOU(p), false, null));
      expect((await cadDe(c, p)).enviado_corte).toBe(false);
    });
  });

  it("fura_card_sem_ordem: o Reprovado vale com ou sem Ordem de Criação (o card fora do kanban também é recusado)", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, dev: "reprovado", ordem: false }]);
      recusaReprovado(await botao(c, p, PAY(p), null), p);
      recusaReprovado(await baixar(c, p, null), p);
    });
  });

  it("fura_cad_sem_card_nao_e_furo: um CAD sem card (cad.modelo_id nulo) não tem status para reprovar: a recusa não se aplica e não aparece (nem como erro nem como oráculo); o resto da conferência segue o que sempre foi", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA_SEM_CAMPO, [{ enviado: false }]);
      const cad = await preparo(c, async () => (await um<{ id: string }>(c, "INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, NULL) RETURNING id", [T])).id);
      await comoQuem(c, U_EXPL);
      const sem: Prod = { ...p, cad };
      const rs = await chama(c, SQL_SALVAR_ENVIAR, [cad, "[]", "[]", "[]", null]);
      semReprovado(rs);
      semReprovado(await chama(c, SQL_BAIXAR, [cad, null]));
      void sem;
    });
  });

  it("fura_grafia_do_status: 'Reprovado', ' reprovado' ou 'REPROVADO' não chegam ao banco (CHECK lower(btrim) nas 2 colunas); a leitura normaliza do mesmo jeito (lower+btrim), então a grafia não é caminho", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA_SEM_CAMPO, [{ enviado: false }]);
      for (const col of ["status_desenvolvimento", "status_planejamento"]) {
        for (const v of ["Reprovado", " reprovado", "REPROVADO", "reprovado "]) {
          const r = await chama(c, `UPDATE public.modelos SET ${col} = $2 WHERE id = $1`, [p.modelo, v], null);
          expect(r.ok, `${col} = '${v}' tem de ser recusado pelo CHECK`).toBe(false);
          if (!r.ok) expect(r.code).toBe("23514");
        }
      }
      expect((await um<{ r: boolean }>(c, "SELECT public._kanban_norm('  Reprovado ') = 'reprovado' AS r")).r).toBe(true);
    });
  });

  it("fura_outra_loja_sem_oraculo: usuário COMUM com o id do CAD de OUTRA loja (card em Reprovado) recebe a recusa de loja de sempre (Sem permissão para este CAD), NUNCA card_reprovado_pcp (não descobre que o card existe nem o status dele)", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA_SEM_CAMPO, [{ enviado: false }]);
      const y = await semJwt(c, async () => {
        const loja = (await um<{ id: string }>(c, "INSERT INTO public.tenants (nome) VALUES ('ITEST reprovado outra loja') RETURNING id")).id;
        const card = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento) VALUES ($1, 'ITEST reprovado card Y', 'interno', true, 'reprovado') RETURNING id", [loja])).id;
        const cad = (await um<{ id: string }>(c, "INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id", [loja, card])).id;
        return { card, cad };
      });
      const alheio: Prod = { ...p, modelo: y.card, cad: y.cad };
      for (const r of [await salvar(c, alheio, PAY(p), true, null), await botao(c, alheio, PAY(p), null), await baixar(c, alheio, null)]) {
        const f = falha(r);
        expect(f.msg, "a recusa de loja de sempre (o CAD não é desta loja)").toMatch(/^Sem permiss.o para este CAD/);
        expect(f.msg).not.toMatch(/card_reprovado_pcp|reprovado/);
      }
      // o super admin passa pela recusa de loja e é julgado pelo status do card: TEM de receber a recusa do Reprovado (resultado fixo: sem `if` que deixe passar vazio nem passar sem recusar)
      await comoQuem(c, U_SUPER);
      const rs = await chama(c, SQL_BAIXAR, [y.cad, null]);
      const fs = falha(rs);
      expect({ code: fs.code, msg: fs.msg }).toEqual({ code: "P0001", msg: `card_reprovado_pcp: ${y.card}` });
    });
  });
});

// ═══════════════════════════ 2) Reenviar (R5): só o botão confere; o Salvar confirmado e o baixar de produto já enviado seguem livres ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio-reprovado — Reenviar para PCP e o Salvar confirmado de produto JÁ enviado que depois foi reprovado (R5/D5)", () => {
  it("reprovado_reenviar_pelo_botao_recusa: produto enviado e depois reprovado: o botão recusa (marca '1'); a baixa NÃO foi refeita, rev do CAD igual, nada dos 3 blocos gravado; a marca não fica ligada", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA_SEM_CAMPO, [{ enviado: true }]);
      await statusDo(c, p, "reprovado", "em_planejamento");
      const antes = await estado(c, p);
      const cad0 = await cadDe(c, p);
      recusaReprovado(await botao(c, p, PAY_MUDOU(p)), p);
      expect(await marca(c)).toBe("");
      expect(await cadDe(c, p)).toEqual(cad0);
      expect(await estado(c, p)).toEqual(antes);
    });
  });

  it("reprovado_reenviar_marca_a_mao_so_endurece: a marca ligada à mão (=1) faz o Reenviar por salvar direto conferir também o Reprovado; valor que não é '1' não confere (R5)", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA_SEM_CAMPO, [{ enviado: true }]);
      await statusDo(c, p, "aprovado", "reprovado");
      await c.query("SELECT set_config('app.obrig_botao_pcp', '1', true)");
      recusaReprovado(await salvar(c, p, PAY_MUDOU(p), true), p);
      await c.query("SELECT set_config('app.obrig_botao_pcp', '2', true)");
      semReprovado(await salvar(c, p, PAY_MUDOU(p), true));
      await c.query("SELECT set_config('app.obrig_botao_pcp', '', true)");
    });
  });

  it("reprovado_salvar_confirmado_ja_enviado_passa (R5): produto já enviado e depois reprovado, SEM a marca: salvar_explosao com _enviar = true (a janela 'Isto muda a baixa de estoque') grava e refaz a baixa; o Salvar simples também", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: true }]);
      await statusDo(c, p, "reprovado", "reprovado");
      const r0 = Number((await cadDe(c, p)).rev);
      ok(await salvar(c, p, PAY_MUDOU(p), true));
      expect(Number((await cadDe(c, p)).rev), "a baixa foi refeita: o CAD subiu de versão").toBeGreaterThan(r0);
      ok(await salvar(c, p, PAY_MUDOU(p), false));
    });
  });

  it("reprovado_baixar_ja_enviado_passa: baixar_estoque_tecido_corte em produto JÁ enviado e reprovado só refaz a baixa (a conferência é `IF NOT v_env`)", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: true }]);
      await statusDo(c, p, "reprovado", "em_planejamento");
      ok(await baixar(c, p));
    });
  });

  it("consequencia_reenviar_fora_do_reprovado_igual: o mesmo produto enviado, com o card FORA de Reprovado, reenvia pelo botão como sempre (controle)", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA_SEM_CAMPO, [{ enviado: true }]);
      ok(await botao(c, p, PAY(p)));
    });
  });
});

// ═══════════════════════════ 3) kanban_restaurar respeita o teto (C14) ═══════════════════════════
const statusCard = async (c: Client, id: string): Promise<string | null> => (await um<{ s: string | null }>(c, "SELECT status_desenvolvimento AS s FROM public.modelos WHERE id = $1", [id])).s;
/** Retrato `ligar` de UM lote com os cards (id, status de antes). Direto (sem JWT): é o que a RPC que liga a chave grava. */
async function retrato(c: Client, itens: Array<{ id: string; ant: string | null }>): Promise<string> {
  const lote = randomUUID();
  await semJwt(c, async () => {
    for (const it of itens) {
      await c.query("INSERT INTO public.kanban_snapshot (lote_id, tenant_id, modelo_id, status_anterior, motivo) VALUES ($1, $2, $3, $4, 'ligar')", [lote, T, it.id, it.ant]);
    }
  });
  return lote;
}
async function restaurar(c: Client, lote: string, role: "authenticated" | null = null): Promise<Res> {
  await entraComo(c, U_SUPER);
  return chama(c, "SELECT public.kanban_restaurar($1::uuid) AS r", [lote], role);
}
/** A prévia da restauração (o que o diálogo "Desligar" mostra ao administrador ANTES do gesto sem volta), chamada pelo administrador da Loja Teste como o navegador a chama: papel `authenticated` (prévia DEFINER → helper sem EXECUTE para o navegador). */
async function previa(c: Client, lote: string): Promise<any> {
  await entraComo(c, U_SUPER);
  return ok(await chama(c, "SELECT public.kanban_previa_restauracao($1::uuid) AS p", [lote]))[0].p;
}
/** Coluna (status_desenvolvimento) de cada card, por id. */
async function statusDe(c: Client, ids: string[]): Promise<Record<string, string | null>> {
  const r = await c.query("SELECT id, status_desenvolvimento AS s FROM public.modelos WHERE id = ANY($1::uuid[])", [ids]);
  return Object.fromEntries(r.rows.map((x) => [x.id as string, x.s as string | null]));
}
async function cenaRestaurar(c: Client, loja: OpcoesLoja): Promise<void> {
  await prepararLoja(c, loja);
  await semJwt(c, async () => {
    await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]);
  });
}
const cardK = (c: Client, status: string | null, ncm: string | null): Promise<string> =>
  criarCard(c, { autor: null, status, campos: { ncm } }).then(async (id) => {
    await entraComo(c, null);
    return id;
  });

describe.skipIf(!RODA)("obrig-envio-reprovado — kanban_restaurar capa cada card no teto dos obrigatórios (C14: ninguém passa por cima, nem o super admin)", () => {
  it("restaurar_capa_no_teto (a sequência P-1 da revisão da 6B): card completo em e → o retrato guarda e → o card vai ao Reprovado e o NCM é esvaziado → a chave fica desligada → restaurar: o card NÃO volta a e com o NCM vazio; vai até o limite (c) e o resto do lote segue", async () => {
    await tx(async (c) => {
      await cenaRestaurar(c, { ...LOJA, kanbanAuto: false });
      const x = await cardK(c, se, NCM1); // 1) completo em e
      const y = await cardK(c, se, NCM1); // companheiro do lote: segue completo
      const lote = await retrato(c, [{ id: x, ant: se }, { id: y, ant: se }]); // 2) o retrato guarda e
      await semJwt(c, async () => {
        await c.query("SELECT set_config('app.kanban_sistema', 'teste', true)");
        await c.query("UPDATE public.modelos SET status_desenvolvimento = 'reprovado', ncm = NULL WHERE id = $1", [x]); // 3) Reprovado (livre) e o NCM esvaziado
        await c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [y, sa]);
        await c.query("SELECT set_config('app.kanban_sistema', '', true)");
      });
      const r = await restaurar(c, lote); // 4) o administrador restaura
      const rr = ok(r)[0].r;
      expect(await statusCard(c, x), "capado no limite: a coluna que exige o NCM (c), não e").toBe(sc);
      expect(await statusCard(c, y), "o companheiro completo volta a e (o lote segue)").toBe(se);
      expect(rr.restaurados, "os 2 mudaram de coluna").toBe(2);
    });
  });

  it("restaurar_sem_obrigatorio_vazio_igual (controle): com o NCM preenchido o card volta à coluna do retrato mesmo vindo do Reprovado; e a loja SEM a regra também (nada mudou para quem não usa)", async () => {
    await tx(async (c) => {
      await cenaRestaurar(c, { ...LOJA, kanbanAuto: false });
      const x = await cardK(c, se, NCM1);
      const lote = await retrato(c, [{ id: x, ant: se }]);
      await preparo(c, async () => {
        await c.query("UPDATE public.modelos SET status_desenvolvimento = 'reprovado' WHERE id = $1", [x]);
      });
      ok(await restaurar(c, lote));
      expect(await statusCard(c, x)).toBe(se);
      // loja sem a regra: NCM vazio e o card volta a e
      await cenaRestaurar(c, { ...LOJA_SEM_CAMPO, kanbanAuto: false });
      const z = await cardK(c, se, null);
      const lote2 = await retrato(c, [{ id: z, ant: se }]);
      await preparo(c, async () => {
        await c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [z, sa]);
      });
      ok(await restaurar(c, lote2));
      expect(await statusCard(c, z), "sem a regra ligada nada muda").toBe(se);
    });
  });

  it("restaurar_destinos_livres: destino no Reprovado, sem etapa (NULL) e antes do limite voltam como estão; card já ALÉM do limite não é recuado nem avança (fica onde está)", async () => {
    await tx(async (c) => {
      await cenaRestaurar(c, { ...LOJA, kanbanAuto: false });
      const a = await cardK(c, sa, null); // retrato: Reprovado
      const b = await cardK(c, sa, null); // retrato: sem etapa
      const d = await cardK(c, sa, null); // retrato: b (antes do limite c)
      const e = await cardK(c, se, null); // já em e (além do limite), retrato: e
      const lote = await retrato(c, [{ id: a, ant: "reprovado" }, { id: b, ant: null }, { id: d, ant: sb }, { id: e, ant: se }]);
      await preparo(c, async () => {
        await c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [e, sd]);
      });
      ok(await restaurar(c, lote));
      expect(await statusCard(c, a)).toBe("reprovado");
      expect(await statusCard(c, b)).toBeNull();
      expect(await statusCard(c, d)).toBe(sb);
      expect(await statusCard(c, e), "o card já em d (além do limite c, NCM vazio) não avança a e (o arraste também não o deixaria): fica onde está").toBe(sd);
    });
  });

  it("restaurar_estado_inicial_nulo_ou_fora_do_fluxo: card cujo status ATUAL é nulo (sem etapa) ou não está no fluxo, NCM vazio, retrato = e: vai ao limite (c), como o card em Reprovado (a posição sem coluna conta a partir da 1ª). O arraste (kanban_mover) do card gêmeo nesse estado BLOQUEIA (bloquear_obrigatorio) e não o move: diferença de gesto, registrada no relatório", async () => {
    await tx(async (c) => {
      const visto: string[] = [];
      for (const inicio of [null, "status_fora_do_fluxo"]) {
        // o arraste (só existe com o Kanban automático ligado): card gêmeo no mesmo estado, mesma regra
        await cenaRestaurar(c, { ...LOJA, kanbanAuto: true });
        const y = await cardK(c, inicio, null);
        let viaArraste: string;
        try {
          const mv = await rpc(c, "public.kanban_mover($1::uuid, $2::text)", [y, se], "super");
          viaArraste = `${String(mv.status)}(${String(mv.acao)})`;
        } catch (e: any) {
          viaArraste = `erro:${String(e?.message ?? e)}`;
        }
        // o restaurar (só roda com a chave desligada)
        await cenaRestaurar(c, { ...LOJA, kanbanAuto: false });
        const x = await cardK(c, inicio, null);
        const lote = await retrato(c, [{ id: x, ant: se }]);
        ok(await restaurar(c, lote));
        const viaRestaurar = await statusCard(c, x);
        visto.push(`${inicio ?? "NULL"}: restaurar=${viaRestaurar} arraste=${viaArraste}`);
        expect(viaRestaurar, `${inicio ?? "NULL"}: o limite (c), não e`).toBe(sc);
        // o arraste do gêmeo: bloqueia e não move (só registrado, não é asserção: o gesto do arraste não é o do restaurar)
      }
      console.info(`[6C] estado inicial: ${visto.join(" | ")}`);
    });
  });

  it("restaurar_comprado_usa_o_fluxo_proprio: card de revenda (comprado) com o NCM exigido numa coluna do fluxo do comprado é capado pela coluna DELE (a conta é por origem)", async () => {
    await tx(async (c) => {
      await cenaRestaurar(c, { ...LOJA, colunasComprado: { ncm_preenchido: sb }, kanbanAuto: false });
      const x = await criarCard(c, { autor: null, status: se, origem: "revenda", campos: { ncm: null } });
      await entraComo(c, null);
      const lote = await retrato(c, [{ id: x, ant: se }]);
      await preparo(c, async () => {
        await c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [x, sa]);
      });
      ok(await restaurar(c, lote));
      expect(await statusCard(c, x), "o limite do comprado é b, não c").toBe(sb);
    });
  });

  // ───── a PRÉVIA da restauração (I-1 da revisão da 6C): o que ela promete é EXATAMENTE o que o restaurar faz ─────
  it("previa_igual_ao_restaurar (a sequência P-1 da revisão da 6B + o fixado em d + o comprado + o sem etapa): a prévia, chamada com a chave LIGADA, promete para cada card a coluna em que o restaurar o deixa DEPOIS (com a chave desligada); quem não está na lista não se move; voltam = restaurados; `capado` e `faltam` descrevem o corte", async () => {
    await tx(async (c) => {
      const loja: OpcoesLoja = { ...LOJA, colunasComprado: { ncm_preenchido: sb } };
      await cenaRestaurar(c, { ...loja, kanbanAuto: true }); // a cena NASCE com a chave LIGADA (ligar a chave com cards criados os re-derivaria): é como o diálogo "Desligar" encontra a loja
      const x = await cardK(c, se, NCM1); // P-1: completo em e, o retrato guarda e; depois vai ao Reprovado e o NCM é esvaziado
      const y = await cardK(c, se, NCM1); // companheiro do lote: segue completo (sai de a e volta a e)
      const z = await cardK(c, se, NCM1); // fixado em d com o NCM vazio: o limite (d) é a coluna em que ele já está
      const w = await cardK(c, se, NCM1); // controle: NCM preenchido, hoje em Reprovado
      const n = await cardK(c, se, NCM1); // sem etapa e NCM vazio
      const k = await criarCard(c, { autor: null, status: se, origem: "revenda", campos: { ncm: NCM1 } }); // comprado: o NCM é exigido em b (não em c)
      await entraComo(c, null);
      const todos = [x, y, z, w, n, k];
      const lote = await retrato(c, todos.map((id) => ({ id, ant: se })));
      await semJwt(c, async () => {
        await c.query("SELECT set_config('app.kanban_sistema', 'teste', true)");
        await c.query("UPDATE public.modelos SET status_desenvolvimento = 'reprovado', ncm = NULL WHERE id = $1", [x]);
        await c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [y, sa]);
        await c.query("UPDATE public.modelos SET status_desenvolvimento = $2, ncm = NULL WHERE id = $1", [z, sd]);
        await c.query("UPDATE public.modelos SET status_desenvolvimento = 'reprovado' WHERE id = $1", [w]);
        await c.query("UPDATE public.modelos SET status_desenvolvimento = NULL, ncm = NULL WHERE id = $1", [n]);
        await c.query("UPDATE public.modelos SET status_desenvolvimento = $2, ncm = NULL WHERE id = $1", [k, sa]);
        await c.query("SELECT set_config('app.kanban_sistema', '', true)");
      });
      const antes = await statusDe(c, todos);
      // o diálogo "Desligar": a prévia roda com a chave LIGADA; o restaurar só depois que o administrador a DESLIGA
      const p = await previa(c, lote);
      expect(p.chave_ligada, "a prévia foi chamada com a chave ligada").toBe(true);
      await cenaRestaurar(c, { ...loja, kanbanAuto: false });
      expect(await statusDe(c, todos), "desligar a chave na preparação não move card").toEqual(antes);
      const rr = ok(await restaurar(c, lote, "authenticated"))[0].r; // como o navegador (papel authenticated: restaurar DEFINER → helper sem EXECUTE para o navegador)
      const depois = await statusDe(c, todos);

      const lista = new Map<string, any>((p.cards as any[]).map((cd) => [cd.modelo_id as string, cd]));
      for (const id of todos) expect(depois[id], `card ${id}: o restaurar deixa o card onde a prévia prometeu`).toBe(lista.has(id) ? lista.get(id).para : antes[id]);
      expect(depois[x], "P-1: capado em c, não e").toBe(sc);
      expect(depois[y]).toBe(se);
      expect(depois[z], "fixado em d: o limite d é a coluna atual, não se move").toBe(sd);
      expect(depois[w]).toBe(se);
      expect(depois[n], "sem etapa: vai ao limite").toBe(sc);
      expect(depois[k], "comprado: o limite dele é b").toBe(sb);
      expect(lista.has(z), "o card que não se move NÃO aparece na lista").toBe(false);
      expect(p.total, "total = os 6 do lote").toBe(6);
      expect(p.voltam, "voltam conta pelo destino capado: o fixado em d fica de fora").toBe(5);
      expect((p.cards as any[]).length).toBe(p.voltam);
      expect(rr.restaurados, "voltam == restaurados").toBe(p.voltam);
      // o corte: capado + as chaves que faltam
      expect(lista.get(x)).toMatchObject({ de: "reprovado", para: sc, capado: true, faltam: ["ncm_preenchido"] });
      expect(lista.get(n)).toMatchObject({ de: null, para: sc, capado: true, faltam: ["ncm_preenchido"] });
      expect(lista.get(k)).toMatchObject({ de: sa, para: sb, capado: true, faltam: ["ncm_preenchido"] });
      expect(lista.get(y)).toMatchObject({ de: sa, para: se, capado: false, faltam: [] });
      expect(lista.get(w)).toMatchObject({ de: "reprovado", para: se, capado: false, faltam: [] });
    });
  });

  it("previa_fixado_em_d_nao_conta_em_voltam: card em d, NCM vazio (limite d = a coluna atual), retrato e: o restaurar não o move, então a prévia não o lista nem o conta em voltam/movidos_depois", async () => {
    await tx(async (c) => {
      await cenaRestaurar(c, { ...LOJA, kanbanAuto: true });
      const z = await cardK(c, sd, null);
      const lote = await retrato(c, [{ id: z, ant: se }]);
      const p = await previa(c, lote);
      expect({ total: p.total, voltam: p.voltam, movidos_depois: p.movidos_depois, cards: p.cards }).toEqual({ total: 1, voltam: 0, movidos_depois: 0, cards: [] });
      await cenaRestaurar(c, { ...LOJA, kanbanAuto: false });
      const rr = ok(await restaurar(c, lote))[0].r;
      expect(rr.restaurados).toBe(0);
      expect(await statusCard(c, z)).toBe(sd);
    });
  });

  it("previa_sem_obrigatorio_vazio_igual_a_de_antes (controle): sem obrigatório vazio — loja com a regra e NCM preenchido, ou loja SEM a regra e NCM vazio — a prévia promete a coluna do retrato (para = retrato, capado false, faltam []), como antes, e o restaurar cumpre; o formato antigo dos cards segue (as 6 chaves de antes)", async () => {
    await tx(async (c) => {
      for (const [rotulo, loja, ncm] of [["regra ligada e NCM preenchido", LOJA, NCM1], ["loja sem a regra e NCM vazio", LOJA_SEM_CAMPO, null]] as const) {
        await cenaRestaurar(c, { ...loja, kanbanAuto: true });
        const a = await cardK(c, sa, ncm);
        const b = await cardK(c, "reprovado", ncm);
        const d = await cardK(c, sc, ncm);
        const e = await cardK(c, se, ncm); // já na coluna do retrato: não entra na lista
        const lote = await retrato(c, [{ id: a, ant: se }, { id: b, ant: se }, { id: d, ant: sd }, { id: e, ant: se }]);
        const p = await previa(c, lote);
        await cenaRestaurar(c, { ...loja, kanbanAuto: false });
        const lista = new Map<string, any>((p.cards as any[]).map((cd) => [cd.modelo_id as string, cd]));
        expect({ rotulo, para: [a, b, d].map((id) => lista.get(id)?.para) }, rotulo).toEqual({ rotulo, para: [se, se, sd] });
        for (const cd of p.cards as any[]) {
          expect(Object.keys(cd), `${rotulo}: o formato antigo continua`).toEqual(expect.arrayContaining(["modelo_id", "nome", "ref", "de", "para", "movido_manual_depois"]));
          expect(cd.capado, rotulo).toBe(false);
          expect(cd.faltam, rotulo).toEqual([]);
        }
        expect({ rotulo, total: p.total, voltam: p.voltam }, rotulo).toEqual({ rotulo, total: 4, voltam: 3 });
        const rr = ok(await restaurar(c, lote))[0].r;
        expect(rr.restaurados, rotulo).toBe(3);
        expect(await statusDe(c, [a, b, d, e]), rotulo).toEqual({ [a]: se, [b]: se, [d]: sd, [e]: se });
      }
    });
  });

  it("tempo_restaurar_lote_da_loja_inteira: 400 cards no mesmo lote, regra ligada, metade capada: o restaurar roda numa conta por loja (não por card) — menos de 3 s", async () => {
    await tx(async (c) => {
      await cenaRestaurar(c, { ...LOJA, kanbanAuto: false });
      const ids: string[] = await semJwt(c, async () => {
        await c.query("SELECT set_config('app.kanban_sistema', 'teste', true)");
        const r = await c.query(
          `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento, ncm)
           SELECT $1, 'ITEST restaurar massa ' || g, 'interno', true, $2, CASE WHEN g % 2 = 0 THEN $3 ELSE NULL END FROM generate_series(1, 400) g RETURNING id`,
          [T, sa, NCM1],
        );
        await c.query("SELECT set_config('app.kanban_sistema', '', true)");
        return r.rows.map((x) => x.id as string);
      });
      const lote = await retrato(c, ids.map((id) => ({ id, ant: se })));
      const tp = Date.now();
      const pv = await previa(c, lote); // a prévia faz a MESMA conta, também uma vez por loja (o diálogo a pede antes do gesto)
      const msPrevia = Date.now() - tp;
      console.info(`[6C] kanban_previa_restauracao de 400 cards (200 capados): ${msPrevia} ms`);
      expect(msPrevia, `kanban_previa_restauracao de 400 cards levou ${msPrevia} ms`).toBeLessThan(3000);
      expect({ total: pv.total, voltam: pv.voltam, capados: (pv.cards as any[]).filter((cd) => cd.capado).length }).toEqual({ total: 400, voltam: 400, capados: 200 });
      const t0 = Date.now();
      const r = await restaurar(c, lote);
      const ms = Date.now() - t0;
      ok(r);
      console.info(`[6C] kanban_restaurar de 400 cards (200 capados): ${ms} ms`);
      expect(ms, `kanban_restaurar de 400 cards levou ${ms} ms`).toBeLessThan(3000);
      const n = await um<{ cap: string; cheio: string }>(c, "SELECT count(*) FILTER (WHERE status_desenvolvimento = $2) AS cap, count(*) FILTER (WHERE status_desenvolvimento = $3) AS cheio FROM public.modelos WHERE id = ANY($1::uuid[])", [ids, sc, se]);
      expect(Number(n.cap), "os sem NCM ficam no limite c").toBe(200);
      expect(Number(n.cheio), "os completos voltam a e").toBe(200);
    });
  });
});

// ═══════════════════════════ 4) a migration, o _down e a ordem de travas ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio-reprovado — migration, _down e a ordem de travas no texto", () => {
  it("registro: os md5 de obrig-envio-dados.ts batem com o cabeçalho ACCEPTED-MD5 da migration e do _down e com o texto vivo (DEPOIS)", async () => {
    const mig = ler(MIG);
    const down = ler(DOWN);
    for (const f of QUATRO) {
      expect(mig, `${f.sig} no cabeçalho da ida`).toContain(f.antes);
      expect(mig).toContain(f.depois);
      expect(down).toContain(f.antes);
      expect(down).toContain(f.depois);
    }
    expect(mig, "o helper (novo) no cabeçalho da ida").toContain(M.helper.depois);
    expect(down, "o helper (novo) no cabeçalho do _down").toContain(M.helper.depois);
    await tx(async (c) => {
      for (const f of QUATRO) expect(await md5Vivo(c, f.sig), f.sig).toBe(RED ? f.antes : f.depois);
      expect(await md5Vivo(c, M.helper.sig), M.helper.sig).toBe(RED ? null : M.helper.depois);
    });
  });

  it("cadeia_bk: a prévia e o restaurar (pinos da B3, 20261103147000) ganham um 2º elo: o DEPOIS da 998700 sucede o DEPOIS da B3 na cadeia dos testes antigos (md5BkSucessor)", () => {
    for (const f of [M.restaurar, M.previa]) expect(md5BkSucessor(f.sig, f.antes), f.sig).toEqual([f.antes, f.depois]);
  });

  it("migration_idempotente: reaplicar a ida (já viva) não muda nada (md5 e ACL iguais)", async () => {
    await withTx(async (c) => {
      await aplica(c, MIG); // (na rodada vermelha a ida ainda não vive: aplica-se primeiro, e a 2ª aplicação é a que se mede)
      const antes = await aclEmd5(c);
      await aplica(c, MIG);
      const depois = await aclEmd5(c);
      expect(depois).toEqual(antes);
      expect(depois.map((r) => r.m).sort()).toEqual([M.salvar.depois, M.baixar.depois, M.restaurar.depois, M.previa.depois, M.helper.depois].sort());
    });
  });

  it("down: devolve as 4 funções EXATAMENTE ao texto de ANTES (md5), com o ACL de antes, APAGA o helper, é idempotente (2x = no-op); a ida de novo volta ao DEPOIS (e recria o helper)", async () => {
    await withTx(async (c) => {
      await aplica(c, MIG);
      const acl = (await aclEmd5(c)).filter((r) => r.s !== "_kanban_restaurar_destinos(uuid,uuid)").map((r) => ({ s: r.s, a: r.a }));
      await aplica(c, DOWN);
      for (const f of QUATRO) expect(await md5Vivo(c, f.sig), `${f.sig} no ANTES`).toBe(f.antes);
      expect(await md5Vivo(c, M.helper.sig), "o helper foi apagado").toBeNull();
      await aplica(c, DOWN);
      for (const f of QUATRO) expect(await md5Vivo(c, f.sig)).toBe(f.antes);
      expect(await md5Vivo(c, M.helper.sig)).toBeNull();
      const acl2 = (await aclEmd5(c)).map((r) => ({ s: r.s, a: r.a }));
      expect(acl2).toEqual(acl);
      await aplica(c, MIG);
      for (const f of QUATRO) expect(await md5Vivo(c, f.sig)).toBe(f.depois);
      expect(await md5Vivo(c, M.helper.sig)).toBe(M.helper.depois);
    });
  });

  it("down_recusa_se_outra_funcao_cita_o_helper: uma frente por cima que citasse o helper faz a volta recusar (P0001) e nada muda (o helper não é apagado debaixo dela)", async () => {
    await tx(async (c) => {
      await c.query("SAVEPOINT g");
      await c.query("CREATE FUNCTION public._itest_cita_helper() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN PERFORM 1 FROM public._kanban_restaurar_destinos(NULL, NULL); END $f$");
      let msg = "";
      await c.query("SAVEPOINT g2");
      try {
        await aplicarArquivo(c, DOWN);
      } catch (e: any) {
        msg = String(e?.message ?? e);
        await c.query("ROLLBACK TO SAVEPOINT g2");
      }
      await zeraTravas(c);
      expect(msg).toMatch(/obrig9987_down: o helper _kanban_restaurar_destinos ainda e citado por .*_itest_cita_helper/);
      for (const f of QUATRO) expect(await md5Vivo(c, f.sig), `${f.sig} segue no DEPOIS`).toBe(f.depois);
      expect(await md5Vivo(c, M.helper.sig), "o helper segue vivo").toBe(M.helper.depois);
      await c.query("ROLLBACK TO SAVEPOINT g");
    });
  });

  it("guarda: texto inesperado numa das 4 recusa a ida e a volta (P0001, nada muda)", async () => {
    await withTx(async (c) => {
      await garante(c);
      // estranha a salvar_explosao: acrescenta um comentário (o md5 deixa de ser o ANTES e o DEPOIS)
      const def = await defVivo(c, M.salvar.sig);
      await c.query("SAVEPOINT g");
      await c.query(def.replace("BEGIN", "BEGIN\n  -- ITEST texto estranho"));
      for (const arq of [MIG, DOWN]) {
        await c.query("SAVEPOINT g2");
        let msg = "";
        try {
          await aplicarArquivo(c, arq);
        } catch (e: any) {
          msg = String(e?.message ?? e);
          await c.query("ROLLBACK TO SAVEPOINT g2");
        }
        expect(msg, arq).toMatch(/obrig9987_(fn|down)/);
        await zeraTravas(c);
      }
      await c.query("ROLLBACK TO SAVEPOINT g");
    });
  });

  it("guarda_do_helper: o helper com texto estranho (outra mudança por cima) faz a ida e a volta recusarem (P0001, nada muda)", async () => {
    await withTx(async (c) => {
      await garante(c);
      const def = await defVivo(c, M.helper.sig);
      await c.query("SAVEPOINT g");
      await c.query(def.replace("BEGIN", "BEGIN\n  -- ITEST texto estranho"));
      for (const arq of [MIG, DOWN]) {
        await c.query("SAVEPOINT g2");
        let msg = "";
        try {
          await aplicarArquivo(c, arq);
        } catch (e: any) {
          msg = String(e?.message ?? e);
          await c.query("ROLLBACK TO SAVEPOINT g2");
        }
        expect(msg, arq).toMatch(/obrig9987_(fn|down): public\._kanban_restaurar_destinos\(uuid,uuid\)/);
        await zeraTravas(c);
      }
      await c.query("ROLLBACK TO SAVEPOINT g");
    });
  });

  it("uma_conta_so: o restaurar e a prévia chamam o MESMO helper e nenhum dos dois repete a conta do limite (não podem divergir de novo); o helper tem a conta e só ele chama o avaliador", async () => {
    await tx(async (c) => {
      const rest = await defVivo(c, M.restaurar.sig);
      const prev = await defVivo(c, M.previa.sig);
      const help = await defVivo(c, M.helper.sig);
      for (const [nome, t] of [["kanban_restaurar", rest], ["kanban_previa_restauracao", prev]] as const) {
        expect(t, `${nome} chama o helper`).toMatch(/public\._kanban_restaurar_destinos\(v_tenant, /);
        expect(t, `${nome} não refaz a conta do limite`).not.toMatch(/_obrig_limite_puro\(|_obrig_destino_ok\(|_avaliar_condicoes_kanban_core\(|_obrig_colunas_efetivas\(/);
      }
      expect(help).toMatch(/_obrig_limite_puro\(/);
      expect(help).toMatch(/_obrig_destino_ok\(/);
      expect(help).toMatch(/_avaliar_condicoes_kanban_core\(/);
    });
  });

  it("ordem de travas no texto: card (chave) → corte da loja → linha do produto (cad) → linha do card (FOR NO KEY UPDATE), e a leitura do status é feita SOB a trava; baixar tranca o cad ANTES do card", async () => {
    await tx(async (c) => {
      const sal = await defVivo(c, M.salvar.sig);
      const iCard = sal.indexOf("'cad:modelo_id:'");
      const iCorte = sal.indexOf("'corte_tenant:'");
      const iCad = sal.indexOf("FOR UPDATE;");
      const iMod = sal.indexOf("FOR NO KEY UPDATE");
      expect(iCard).toBeGreaterThan(0);
      expect(iCorte).toBeGreaterThan(iCard);
      expect(iCad).toBeGreaterThan(iCorte);
      expect(iMod, "a linha do card é a ÚLTIMA trava").toBeGreaterThan(iCad);
      expect(sal.indexOf("m.status_desenvolvimento, m.status_planejamento INTO v_sd, v_sp"), "lê os dois status na MESMA consulta que tranca a linha").toBeGreaterThan(0);
      expect(iMod).toBeLessThan(sal.indexOf("_salvar_explosao_metragem_core("));
      const bai = await defVivo(c, M.baixar.sig);
      const bCard = bai.indexOf("'cad:modelo_id:'");
      const bCorte = bai.indexOf("'corte_tenant:'");
      const bCad = bai.indexOf("FROM public.cad k WHERE k.id = _cad_id FOR UPDATE");
      const bMod = bai.indexOf("FOR NO KEY UPDATE");
      expect(bCorte).toBeGreaterThan(bCard);
      expect(bCad, "baixar tranca o cad ANTES da linha do card (sem _rev_base ela ainda não estava trancada)").toBeGreaterThan(bCorte);
      expect(bMod).toBeGreaterThan(bCad);
      expect(bMod).toBeLessThan(bai.indexOf("_baixar_estoque_tecido_corte_core("));
      // o predicado é o canônico (nunca `_kanban_norm(coalesce(...))`)
      for (const t of [sal, bai]) {
        expect(t).toMatch(/_kanban_norm\(v_sd\) = 'reprovado' OR public\._kanban_norm\(v_sp\) = 'reprovado'/);
        expect(t).not.toMatch(/_kanban_norm\(coalesce/);
      }
    });
  });

  it("o envio ESCREVE na linha do card (por isso FOR NO KEY UPDATE e não FOR SHARE): o 1º envio real troca a versão física da linha de `modelos` (ctid) na mesma transação", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA_SEM_CAMPO, [{ enviado: false }]);
      const antes = (await um<{ x: string }>(c, "SELECT ctid::text AS x FROM public.modelos WHERE id = $1", [p.modelo])).x;
      ok(await botao(c, p, PAY(p), null));
      await c.query("SET CONSTRAINTS ALL IMMEDIATE"); // roda o que a fila do kanban deixa para o COMMIT
      await fechaPosicao(c);
      const depois = (await um<{ x: string }>(c, "SELECT ctid::text AS x FROM public.modelos WHERE id = $1", [p.modelo])).x;
      console.info(`[6C] ctid do card antes=${antes} depois=${depois} (o envio ${depois === antes ? "NÃO escreveu" : "ESCREVEU"} na linha do card)`);
      expect(depois, "o envio escreveu na linha do card (gatilhos de cad.enviado_corte / fila do kanban)").not.toBe(antes);
    });
  });

  it("grants: as 4 funções seguem SECURITY DEFINER, sem EXECUTE para anon/PUBLIC e com para authenticated; o helper novo é só de postgres e service_role; enviar_explosao_pcp NÃO mudou (INVOKER)", async () => {
    await tx(async (c) => {
      for (const sig of QUATRO.map((f) => f.sig)) {
        const r = await um<{ sd: boolean; anon: boolean; auth: boolean; pub: boolean }>(
          c,
          "SELECT p.prosecdef AS sd, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth, (SELECT bool_or(a.grantee = 0) FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) AS pub FROM pg_proc p WHERE p.oid = to_regprocedure($1)",
          [sig],
        );
        expect({ sig, ...r }).toEqual({ sig, sd: true, anon: false, auth: true, pub: false });
      }
      expect(await md5Vivo(c, "public.enviar_explosao_pcp(uuid,jsonb,jsonb,jsonb,integer)")).toBe("5bca70bb3ba90c97f5fea5c616e4374d");
      // o helper recebe a loja por parâmetro e não valida quem chama: DEFINER com search_path, e NINGUÉM do navegador (PUBLIC, anon, authenticated) o executa; só postgres e service_role
      const h = await um<{ sd: boolean; cfg: string[]; anon: boolean; auth: boolean; svc: boolean; pub: boolean; acl: string }>(
        c,
        "SELECT p.prosecdef AS sd, p.proconfig AS cfg, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth, has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc, (SELECT bool_or(a.grantee = 0) FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) AS pub, p.proacl::text AS acl FROM pg_proc p WHERE p.oid = to_regprocedure($1)",
        [M.helper.sig],
      );
      expect(h).toEqual({ sd: true, cfg: ["search_path=public"], anon: false, auth: false, svc: true, pub: false, acl: "{postgres=X/postgres,service_role=X/postgres}" });
      // e de verdade: o JWT de usuário comum NÃO consegue chamá-lo (42501), nem o do administrador
      for (const uid of [U_EXPL, U_SUPER]) {
        await entraComo(c, uid);
        const r = await chama(c, "SELECT * FROM public._kanban_restaurar_destinos($1::uuid, $2::uuid)", [T, randomUUID()]);
        expect({ uid, code: falha(r).code }, "só postgres e service_role").toEqual({ uid, code: "42501" });
      }
    });
  });
});

// ═══════════════════════════ 5) duas pessoas: 2 conexões, COMMIT de verdade ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio-reprovado — fura_duas_pessoas (conexões reais, COMMIT de verdade, cópia local)", () => {
  it("quem manda o card para Reprovado × o envio ao PCP, nas duas ordens e com os dois escritores (kanban_mover e a gravação direta do Plan. Tecido): o envio espera a linha (não a chave), recusa depois do COMMIT; sem 40P01; nunca 'enviado depois de reprovado'", async (ctx) => {
    if (RED) ctx.skip();
    const d = destinoDaCorrida();
    if (!d.ok) ctx.skip();
    const adm = await conecta();
    // aplicada DE VERDADE = as duas portas do envio já têm a recusa no texto vivo (o md5 exato é pinado no teste `registro`; aqui só o que a corrida precisa)
    const textoDe = async (sig: string): Promise<string> => (await adm.query("SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).rows[0]?.d ?? "";
    const pronto = (await textoDe(M.salvar.sig)).includes("card_reprovado_pcp") && (await textoDe(M.baixar.sig)).includes("card_reprovado_pcp");
    if (!pronto) {
      await adm.end();
      ctx.skip(); // a migration não está aplicada DE VERDADE na cópia: quem aplica é o executor, fora do teste
    }
    const rotulo = `T6CCORRIDA ${Date.now().toString(36)}`;
    const u = randomUUID();
    const cards: string[] = [];
    let a: Client | null = null; // pessoa 1 (manda para Reprovado)
    let b: Client | null = null; // pessoa 2 (envia ao PCP)
    const COLS = "status_kanban, revenda_kanban_colunas, kanban_automatico, kanban_requisitos, obrig_colunas, obrig_exige_envio, modules";
    const cfgAntes = (await adm.query(`SELECT ${COLS} FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0];
    const permAntes = (await adm.query("SELECT campos FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T])).rows[0] ?? null;
    const guc = (on: boolean) => adm.query("SELECT set_config('app.kanban_chave', $1, false), set_config('app.kanban_sistema', $2, false)", [on ? "rpc" : "", on ? "teste" : ""]);
    const novoCard = async (): Promise<{ card: string; cad: string }> => {
      const card = (await adm.query("INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento) VALUES ($1, $2, 'interno', true, $3) RETURNING id", [T, `${rotulo} card`, se])).rows[0].id as string;
      cards.push(card);
      const cad = (await adm.query("INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id", [T, card])).rows[0].id as string;
      return { card, cad };
    };
    const tipoDaEspera = async (pid: number): Promise<string | null> => (await adm.query("SELECT locktype FROM pg_locks WHERE pid = $1 AND NOT granted LIMIT 1", [pid])).rows[0]?.locktype ?? null;
    const estadoCard = async (card: string, cad: string) => (await adm.query("SELECT m.status_desenvolvimento AS dev, m.status_planejamento AS plan, k.enviado_corte AS env FROM public.modelos m JOIN public.cad k ON k.modelo_id = m.id WHERE m.id = $1 AND k.id = $2", [card, cad])).rows[0] as { dev: string | null; plan: string; env: boolean };
    try {
      await adm.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [u, `${u}@t6ccorrida.teste`]);
      await adm.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')", [u, T, `${u}@t6ccorrida.teste`, `${rotulo} u`]);
      for (const pg of ["criacao_planejamento", "criacao_desenvolvimento", "producao_explosao"]) {
        await adm.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [u, T, pg]);
      }
      await adm.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
      await guc(true);
      // Kanban automático LIGADO (para o kanban_mover real); sem campo obrigatório (o que se mede aqui é o Reprovado)
      await adm.query(
        `UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = '[]'::jsonb, kanban_automatico = true, kanban_requisitos = $3::jsonb,
                obrig_colunas = '{}'::jsonb, obrig_exige_envio = true, modules = coalesce(modules, '{}'::jsonb) || '{"criacao": true, "entrada_saida": true}'::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(FLUXO.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify(Object.fromEntries(FLUXO.filter((k) => k !== "reprovado").map((k) => [k, ["ordem_criacao_enviada"]])))],
      );
      await guc(false);
      a = await conecta();
      b = await conecta();
      for (const x of [a, b]) await x.query("SET statement_timeout = '20s'");
      await entra(a, u);
      await entra(b, u);
      const pidB = await pidDe(b);
      const manda = {
        mover: (id: string) => dispara(a!, "SELECT public.kanban_mover($1::uuid, 'reprovado') AS r", [id]),
        plantecido: (id: string) => dispara(a!, "UPDATE public.modelos SET status_planejamento = 'reprovado' WHERE id = $1", [id]),
      };
      const envia = {
        salvar: (cad: string) => dispara(b!, SQL_SALVAR_ENVIAR, [cad, "[]", "[]", "[]", null]),
        baixar: (cad: string) => dispara(b!, SQL_BAIXAR, [cad, null]),
      };
      const RECUSA = (card: string) => ({ code: "P0001", msg: `card_reprovado_pcp: ${card}` });
      for (const quem of ["mover", "plantecido"] as const) {
        for (const porta of ["salvar", "baixar"] as const) {
          // (a) A manda para Reprovado e SEGURA a transação; B envia: espera a LINHA do card (não a chave) e, depois do COMMIT de A, recusa
          const x = await novoCard();
          await a.query("BEGIN");
          const ra = await manda[quem](x.card);
          expect(ra.ok, `${quem}: manda para Reprovado: ${ra.ok ? "" : `${ra.code} ${ra.msg}`}`).toBe(true);
          expect((await adm.query("SELECT status_desenvolvimento AS d FROM public.modelos WHERE id = $1", [x.card])).rows[0].d, "visto de fora, antes do COMMIT, o card ainda não mudou").toBe(se);
          await b.query("BEGIN");
          const pb = envia[porta](x.cad);
          expect(await esperaBloqueio(adm, pidB), `(a) ${quem} × ${porta}: o envio espera a pessoa 1`).toBe(true);
          expect(await tipoDaEspera(pidB), "espera a linha do card (tupla/transação), não a chave advisory").not.toBe("advisory");
          await a.query("COMMIT");
          const rb = await pb;
          expect(rb.ok, `(a) ${quem} × ${porta}: depois do COMMIT o card está em Reprovado: recusa`).toBe(false);
          if (!rb.ok) expect({ code: rb.code, msg: rb.msg }).toEqual(RECUSA(x.card));
          await b.query("ROLLBACK");
          expect(await estadoCard(x.card, x.cad), `(a) ${quem} × ${porta}: nada enviado`).toMatchObject({ env: false });

          // (b) ordem inversa: B envia (card completo) e SEGURA; A tenta mandar para Reprovado: espera; depois do COMMIT do envio o card fica "enviado e depois reprovado"; sem deadlock
          const y = await novoCard();
          await b.query("BEGIN");
          const rb2 = await envia[porta](y.cad);
          expect(rb2.ok, `(b) ${quem} × ${porta}: card completo envia: ${rb2.ok ? "" : `${rb2.code} ${rb2.msg}`}`).toBe(true);
          await a.query("BEGIN");
          const pidA = await pidDe(a);
          const pa = manda[quem](y.card);
          expect(await esperaBloqueio(adm, pidA), `(b) ${quem} × ${porta}: quem manda para Reprovado espera o envio`).toBe(true);
          await b.query("COMMIT");
          const ra2 = await pa;
          expect(ra2.ok, `(b) ${quem} × ${porta}: sem 40P01: ${ra2.ok ? "" : `${ra2.code} ${ra2.msg}`}`).toBe(true);
          await a.query("COMMIT");
          const e2 = await estadoCard(y.card, y.cad);
          expect(e2.env, `(b) ${quem} × ${porta}: o envio terminou antes`).toBe(true);
          expect(quem === "mover" ? e2.dev : e2.plan, `(b) ${quem} × ${porta}: e depois o card foi reprovado`).toBe("reprovado");
        }
      }
    } finally {
      const falhas: string[] = [];
      for (const x of [a, b]) {
        if (!x) continue;
        await x.query("ROLLBACK").catch(() => {});
        await x.end().catch(() => {});
      }
      const passo = async (nome: string, sql: string, p: unknown[] = []) => adm.query(sql, p as any[]).catch((e: Error) => falhas.push(`${nome}: ${e.message}`));
      await adm.query("SELECT set_config('request.jwt.claims', '', false)").catch(() => {});
      await passo("baixas", "DELETE FROM public.estoque_tecido_baixas WHERE cad_id IN (SELECT id FROM public.cad WHERE modelo_id = ANY($1::uuid[]))", [cards]);
      await passo("cad", "DELETE FROM public.cad WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("historico", "DELETE FROM public.modelo_kanban_historico WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("cards", "DELETE FROM public.modelos WHERE id = ANY($1::uuid[])", [cards]);
      await passo("filas custo", "DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("filas kanban", "DELETE FROM public.kanban_recalculo_fila WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("permissoes", "DELETE FROM public.user_permissions WHERE user_id = $1", [u]);
      await passo("users", "DELETE FROM public.users WHERE id = $1", [u]);
      await passo("auth.users", "DELETE FROM auth.users WHERE id = $1", [u]);
      await guc(true).catch(() => {});
      await passo(
        "tenant_config",
        `UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = $3::jsonb, kanban_automatico = $4, kanban_requisitos = $5::jsonb, obrig_colunas = $6::jsonb, obrig_exige_envio = $7, modules = $8::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(cfgAntes.status_kanban), JSON.stringify(cfgAntes.revenda_kanban_colunas), cfgAntes.kanban_automatico, JSON.stringify(cfgAntes.kanban_requisitos), JSON.stringify(cfgAntes.obrig_colunas), cfgAntes.obrig_exige_envio, JSON.stringify(cfgAntes.modules)],
      );
      await guc(false).catch(() => {});
      await passo("permitidos", "DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
      if (permAntes) await passo("permitidos (volta)", "INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, permAntes.campos]);
      await passo("auditoria", "DELETE FROM public.audit_log WHERE tenant_id = $1 AND (user_id = $2 OR registro_id = ANY($3::uuid[]) OR coalesce(descricao, '') LIKE $4 OR dados::text LIKE $4)", [T, u, [...cards, u], `%${rotulo}%`]);
      const cfgDepois = (await adm.query(`SELECT ${COLS} FROM public.tenant_config WHERE tenant_id = $1`, [T]).catch(() => ({ rows: [null] }))).rows[0];
      const permDepois = (await adm.query("SELECT campos FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]).catch(() => ({ rows: [] }))).rows[0] ?? null;
      if (JSON.stringify(cfgDepois) !== JSON.stringify(cfgAntes)) falhas.push(`a configuracao da Loja Teste NAO voltou ao que era: antes=${JSON.stringify(cfgAntes)} depois=${JSON.stringify(cfgDepois)}`);
      if (JSON.stringify(permDepois) !== JSON.stringify(permAntes)) falhas.push(`a lista do nivel 1 da Loja Teste NAO voltou ao que era: antes=${JSON.stringify(permAntes)} depois=${JSON.stringify(permDepois)}`);
      await adm.end().catch(() => {});
      if (falhas.length > 0) throw new Error(`limpeza da corrida incompleta (rotulo ${rotulo}): ${falhas.join(" | ")}`);
    }
  }, 120_000);
});
