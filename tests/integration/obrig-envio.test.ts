/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 6 (banco): a conferência dos obrigatórios, com o liga/desliga da loja (`exige_envio`), nos 3 botões "Enviar à Explosão", "Enviar para PCP" e "Reenviar para PCP".
 * Migration `supabase/migrations/20261231998000_obrig_envio.sql` + inversos `_down` / `_down_drop` em `supabase/rollback/`. Plano: `docs/superpowers/plans/2026-12-24-campos-obrigatorios.md` (Task 6);
 * tarefa: `.superpowers/sdd/2026-12-24-campos-obrigatorios/task-6-brief.md` + `task-6-coordenador.md`. Decisões do dono: D6, R1, R4, R5 (+ D1/D2 do coordenador, I-1, MENOR 1/4, M-2).
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local, exceto o bloco `fura_duas_pessoas` (2+ conexões com COMMIT real, molde de obrig-trava-direta.test.ts): ele só roda com a migration aplicada DE VERDADE na
 * cópia (senão PULA) e devolve a Loja Teste ao que era. As 3 portas são chamadas como `authenticated` (o PostgREST), com JWT de um usuário COMUM da Loja Teste (ou do super admin, para a M-2).
 * Nomes: `fura_*` = tentativa de furar que TEM de ser recusada (Step 4b); `consequencia_*` = passa por decisão registrada (o que o teste prova é o que ESTÁ decidido, não um furo).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, semJwt, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { conecta, destinoDaCorrida, dispara, entra, esperaBloqueio, pidDe } from "./lacrado-corrida-helpers";
import { OBRIG_998000_MD5 as M } from "./obrig-envio-dados";
import { OBRIG_FILA, T, U_COMUM as U_DEV, U_SUPER, criarCard, dropObrigSePreciso, prepararLoja, salvarNucleo, sem999500, type OpcoesLoja } from "./obrig-helpers";
import { aplicaBxe, voltaBxeSePreciso, voltaObrigReprovadoSePreciso } from "./bxe-helpers";
import { MD5_700_ANTES, MD5_700_DEPOIS } from "./bxe-md5";
import {
  U_COMUM as U_EXPL, U_LEITOR, G_TEC, P_ESTAVEL, chama, comoQuem, enviadoDeVerdade, estado, falha, montaProduto, ok, payloadDe, preparo, rev, salva, usuarios as usuariosBxe,
  baixadoPorVariante, type PayloadDb, type Prod, type Res,
} from "./bxe-fixture";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231998000_obrig_envio.sql";
const DOWN = "supabase/rollback/20261231998000_obrig_envio_down.sql";
const DROP = "supabase/rollback/20261231998000_obrig_envio_down_drop.sql";
// Task 6B (20261231998500): redefine `_obrig_faltas_envio` e `_obrig_conferir_campos_envio` POR CIMA da 998000 (a mais adiantada entre a coluna gravada e o gate do kanban). Esta suíte é da 998000 EXATA: `garante` desfaz a 998500;
// os testes da 6B (e o do card fixado) a aplicam de volta com `com6B`. `T6B_RED=1` (a chave da obrig-saida) deixa a 998500 de fora também neles = a rodada vermelha.
const MIG6B = "supabase/migrations/20261231998500_obrig_saida_coluna.sql";
const DOWN6B = "supabase/rollback/20261231998500_obrig_saida_coluna_down.sql";
const MIG6C = "supabase/migrations/20261231998700_obrig_envio_reprovado.sql"; // Task 6C: por cima da 998000 (o `garante` a devolve; só o teste do Reprovado a aplica)
const RED6B = process.env.T6B_RED === "1";
const RODA = hasDb && ehBancoLocal();
const NCM1 = "61044300";
const ler = (rel: string): string => readFileSync(ROOT + rel, "utf8");

/** Fluxo a..e (sem o Reprovado): desenho_tecnico, em_negociacao, em_modelagem (c), em_pilotagem (d), aprovado (e = a etapa do envio à Explosão, o padrão da loja). */
const FLUXO5 = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "aprovado"] as const;
const [sa, sb, sc, sd, se] = FLUXO5;
void [sa, sd];
/** NCM exigido a partir da coluna `c`; liga/desliga LIGADO (o padrão de nascença). */
const LOJA: OpcoesLoja = { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: sc }, fluxo: FLUXO5, exigeEnvio: true };
/** Kanban automático LIGADO com as colunas c, d, e MANUAIS (só as 2 primeiras têm requisito): a derivação para em `b`, antes da coluna que exige o NCM (mesma loja do Step 4b (7) da 5B). */
const LOJA_MANUAL: OpcoesLoja = { ...LOJA, kanbanAuto: true, requisitos: { desenho_tecnico: ["ordem_criacao_enviada"], em_negociacao: ["ordem_criacao_enviada"] } };
/** Mesma loja com o liga/desliga DESLIGADO. */
const LOJA_DESLIGADA: OpcoesLoja = { ...LOJA, exigeEnvio: false };
/** Loja sem nenhum campo configurado (liga/desliga ligado de nascença: C5). */
const LOJA_SEM_CAMPO: OpcoesLoja = { permitidos: [], colunas: {}, fluxo: FLUXO5 };
/** Com o nível 1 liberado, mas SEM coluna escolhida para o NCM (nada exigido ainda). */
const LOJA_SEM_COLUNA: OpcoesLoja = { permitidos: ["ncm_preenchido"], colunas: {}, fluxo: FLUXO5 };

const SIG_ENVIAR = M.enviar.sig;
const SIG_SALVAR = M.salvar.sig;
const SIG_BAIXAR = M.baixar.sig;
const SIG_FALTAS = M.faltas.sig;
const SIG_EXIGIR = M.exigir.sig;
const SIG_CONFERIR = M.conferir.sig;
const SIG_BOTAO = M.botao.sig;
const SIG_CORE_BAIXA = "public._baixar_estoque_tecido_corte_core(uuid)";
const SQL_ENVIAR = "select public.enviar_modelo_para_cad($1::uuid, $2::text, $3::text) as r";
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
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
}
const existe = async (c: Client, sig: string): Promise<boolean> => (await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS ok", [sig])).ok;
const md5Vivo = async (c: Client, sig: string): Promise<string | null> => (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
const defVivo = async (c: Client, sig: string): Promise<string> => (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
/** As 3 RPCs trocadas citam a conferência (migration viva)? */
const VIVA_SQL = `SELECT to_regprocedure('${SIG_FALTAS}') IS NOT NULL
  AND (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('enviar_modelo_para_cad', 'salvar_explosao', 'baixar_estoque_tecido_corte') AND p.prosrc ~ '_obrig_exigir_envio') = 3 AS ok`;
const viva = async (c: Client): Promise<boolean> => (await um<{ ok: boolean }>(c, VIVA_SQL)).ok;
/** A 998500 está viva NESTA txn? (o motor do kanban cita o capador) */
const viva6B = async (c: Client): Promise<boolean> =>
  (await um<{ v: boolean }>(c, "SELECT coalesce((SELECT position('_obrig_capar_derivacao(' in prosrc) > 0 FROM pg_proc WHERE oid = to_regprocedure('public._kanban_derivar_lote(uuid,uuid[],jsonb)')), false) AS v")).v;
/** Garante a 998000 EXATA (sem a 998500 por cima) viva NESTA txn (a migration é idempotente). */
async function garante(c: Client): Promise<void> {
  await sem999500(c); // a 999500 (Task 12) redefine `_obrig_ativo`/`_obrig_colunas_efetivas` por cima: a guarda da ida da 998500 só aceita o texto de antes dela
  await voltaObrigReprovadoSePreciso(c); // Task 6C: a 998700 fica por cima da 998000 (e da 998500): sai primeiro (LIFO)
  if (await viva6B(c)) await aplica(c, DOWN6B);
  if (!(await viva(c))) await aplica(c, MIG);
}
/** Põe a 998500 por cima da 998000 NESTA txn (no RED não: o texto de antes). */
async function com6B(c: Client): Promise<void> {
  if (!RED6B) await aplica(c, MIG6B);
}
const tx = (fn: (c: Client) => Promise<void>): Promise<void> =>
  withTx(async (c) => {
    await garante(c);
    await fn(c);
  });

/** Liga os módulos que as 3 portas exigem (criação e entrada/saída) na Loja Teste, como o sistema (sem JWT: com JWT só o super admin muda os módulos). */
async function modulos(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": true, \"entrada_saida\": true, \"producao\": true}'::jsonb WHERE tenant_id = $1", [T]);
  });
}

// ───────────────────────── cena do ENVIO À EXPLOSÃO (card) ─────────────────────────
/** Loja pronta + um card em `aprovado` (a etapa do envio), NCM como pedido (NULL = vazio). */
async function cenaEnvio(c: Client, loja: OpcoesLoja = LOJA, o: { ncm?: string | null; status?: string; campos?: Record<string, unknown> } = {}): Promise<string> {
  await prepararLoja(c, loja);
  await modulos(c);
  return criarCard(c, { status: o.status ?? se, campos: { ncm: o.ncm === undefined ? null : o.ncm, ...(o.campos ?? {}) } });
}
/** `enviar_modelo_para_cad` como `authenticated` (usuário do Desenvolvimento por padrão), num savepoint: a recusa vira dado. */
async function enviar(c: Client, id: string, obs: string | null = null, ficha: string | null = null, uid: string = U_DEV): Promise<Res> {
  await comoQuem(c, uid);
  return chama(c, SQL_ENVIAR, [id, obs, ficha]);
}
const enviadoCad = async (c: Client, id: string): Promise<boolean> => (await um<{ e: boolean }>(c, "SELECT coalesce(enviado_cad, false) AS e FROM public.modelos WHERE id = $1", [id])).e;
const nCads = async (c: Client, modelo: string): Promise<number> => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.cad WHERE modelo_id = $1", [modelo])).n);
/** A chamada recusou com `obrigatorios_faltando_envio: <id>=<chaves>` (P0001). */
function recusaEnvio(r: Res, id: string, chaves: string[] = ["ncm_preenchido"]): void {
  const f = falha(r);
  expect({ code: f.code, msg: f.msg }).toEqual({ code: "P0001", msg: `obrigatorios_faltando_envio: ${id}=${chaves.join(",")}` });
}
/** A chamada recusou com a recusa da CONFERÊNCIA DE CAMPOS (prefixo de sempre, sem `_envio`). */
function recusaCampos(r: Res, id: string, chaves: string[] = ["ncm_preenchido"]): void {
  const f = falha(r);
  expect({ code: f.code, msg: f.msg }).toEqual({ code: "P0001", msg: `obrigatorios_faltando: ${id}=${chaves.join(",")}` });
}
const semRecusaDeObrig = (r: Res): void => {
  if (!r.ok) expect(r.msg, "não pode ser recusa de obrigatório").not.toMatch(/obrigatorios_faltando/);
};

// ───────────────────────── cena da EXPLOSÃO (CAD + produto) ─────────────────────────
interface SpecProd { enviado?: boolean; ncm?: string | null; status?: string; campos?: Record<string, unknown> }
/**
 * Produtos da Loja Teste (fixture do Deploy B) com o card em `aprovado` e o NCM pedido. A loja nasce INERTE (para montar/enviar de verdade sem conferência) e só depois recebe a regra.
 * `enviado: true` = o 1º envio feito DE VERDADE (o livro da baixa existe); `false` = nunca enviado, linhas conferidas. Devolve com o JWT do usuário da Explosão ativo.
 */
async function cenaExplosao(c: Client, loja: OpcoesLoja, specs: SpecProd[]): Promise<Prod[]> {
  await prepararLoja(c, LOJA_SEM_CAMPO);
  await usuariosBxe(c);
  const ps: Prod[] = [];
  for (const s of specs) {
    const p = s.enviado ? await enviadoDeVerdade(c) : await montaProduto(c, G_TEC, { enviado: false });
    await preparo(c, async () => {
      await c.query("UPDATE public.modelos SET status_desenvolvimento = $2, ordem_criacao_enviada = true, ncm = $3 WHERE id = $1", [p.modelo, s.status ?? se, s.ncm === undefined ? null : s.ncm]);
      for (const [k, v] of Object.entries(s.campos ?? {})) await c.query(`UPDATE public.modelos SET "${k}" = $2 WHERE id = $1`, [p.modelo, v]);
    });
    ps.push(p);
  }
  await prepararLoja(c, loja);
  await modulos(c);
  await comoQuem(c, U_EXPL);
  return ps;
}
const ncmDo = async (c: Client, p: Prod, ncm: string | null): Promise<void> => {
  await preparo(c, async () => {
    await c.query("UPDATE public.modelos SET ncm = $2 WHERE id = $1", [p.modelo, ncm]);
  });
};
/** `salvar_explosao` direto (o mesmo SQL de `salva`), `_enviar` à escolha, com a versão atual (ou a dada). Sempre como o usuário da Explosão. */
async function salvar(c: Client, p: Prod, pay: PayloadDb, enviarFlag: boolean, revBase: number | null | "atual" = "atual", uid: string = U_EXPL): Promise<Res> {
  await comoQuem(c, uid);
  if (enviarFlag) {
    const rb = revBase === "atual" ? await rev(c, p.cad) : revBase;
    return chama(c, SQL_SALVAR_ENVIAR, [p.cad, JSON.stringify(pay.variantes), JSON.stringify(pay.aviamentos), JSON.stringify(pay.etiquetas), rb]);
  }
  return salva(c, p, pay, false, revBase);
}
/** `enviar_explosao_pcp` (o botão), com a versão atual (ou a dada). Para o produto nunca enviado, a versão NULL (a tela não manda). */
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
const P_ESTAVEL_VAZIO: PayloadDb = { variantes: [], aviamentos: [], etiquetas: [] };
const cadDe = async (c: Client, p: Prod) => (await um<{ enviado_corte: boolean; status_corte: string; rev: string }>(c, "SELECT enviado_corte, status_corte, rev::text AS rev FROM public.cad WHERE id = $1", [p.cad]));
const nBaixas = async (c: Client, p: Prod): Promise<number> => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.estoque_tecido_baixas WHERE cad_id = $1", [p.cad])).n);
/** Metragem da cor v1 mudada (a "mudança de metragem" do Salvar que refaz a baixa). */
const PAY_MUDOU = (p: Prod): PayloadDb => payloadDe(p, { tecido: { v1: { metragem: 120, folhas: 10 } }, aviamentos: {}, insumos: {} });
const marca = async (c: Client): Promise<string> => (await um<{ v: string | null }>(c, "SELECT current_setting('app.obrig_botao_pcp', true) AS v")).v ?? "";

// ───────────────────────── a OUTRA loja ─────────────────────────
/** Loja nova com card em `aprovado` e CAD. `ligada`: a regra ligada (NCM exigido a partir de `c`, liga/desliga ligado). NCM vazio por padrão. */
async function lojaOutra(c: Client, ligada: boolean, ncm: string | null = null): Promise<{ loja: string; card: string; cad: string }> {
  return semJwt(c, async () => {
    const loja = (await um<{ id: string }>(c, "INSERT INTO public.tenants (nome) VALUES ('ITEST obrig envio outra loja') RETURNING id")).id;
    if (ligada) {
      await c.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[]) ON CONFLICT (tenant_id) DO UPDATE SET campos = excluded.campos", [loja, ["ncm_preenchido"]]);
      await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
      await c.query(
        "UPDATE public.tenant_config SET status_kanban = $2::jsonb, obrig_colunas = $3::jsonb, obrig_exige_envio = true WHERE tenant_id = $1",
        [loja, JSON.stringify(FLUXO5.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify({ proprio: { ncm_preenchido: sc }, comprado: {} })],
      );
      await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
    }
    const card = (
      await um<{ id: string }>(
        c,
        "INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento, ncm) VALUES ($1, 'ITEST obrig envio card Y', 'interno', true, $2, $3) RETURNING id",
        [loja, se, ncm],
      )
    ).id;
    const cad = (await um<{ id: string }>(c, "INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id", [loja, card])).id;
    return { loja, card, cad };
  });
}
const preenche = (c: Client, card: string, ncm: string | null): Promise<unknown> => semJwt(c, () => c.query("UPDATE public.modelos SET ncm = $2 WHERE id = $1", [card, ncm]));
/** Prod mínimo para os helpers de chamada (só `cad`/`modelo` são lidos). */
const prodDe = (y: { card: string; cad: string }): Prod => ({ modelo: y.card, cad: y.cad, v: {}, a: {}, e: {}, artigo: "", artigoNome: "", spareAvi: "" });

// ═══════════════════════════ 1) Enviar à Explosão (`enviar_modelo_para_cad`) ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio — Enviar à Explosão (enviar_modelo_para_cad): conferência + liga/desliga", () => {
  it("envio_ligado_recusa: NCM exigido vazio, card apto ao envio → obrigatorios_faltando_envio; nada enviado e nenhum CAD criado", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c);
      recusaEnvio(await enviar(c, id), id);
      expect(await enviadoCad(c, id), "enviado_cad segue false").toBe(false);
      expect(await nCads(c, id), "o envio recusado não criou CAD").toBe(0);
    });
  });

  it("envio_desligado_envia: com o liga/desliga DESLIGADO o mesmo card (NCM vazio) é enviado", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c, LOJA_DESLIGADA);
      ok(await enviar(c, id));
      expect(await enviadoCad(c, id)).toBe(true);
      expect(await nCads(c, id)).toBe(1);
    });
  });

  it("envio_ligado_completo_envia: liga/desliga ligado e NCM preenchido → envia", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c, LOJA, { ncm: NCM1 });
      ok(await enviar(c, id));
      expect(await enviadoCad(c, id)).toBe(true);
    });
  });

  it("envio_padrao_ligado_sem_config_envia (C5): liga/desliga ligado de nascença, mas nenhum campo configurado → nada muda (NCM vazio envia); idem com o nível 1 liberado e SEM coluna escolhida", async () => {
    await tx(async (c) => {
      const a = await cenaEnvio(c, LOJA_SEM_CAMPO);
      ok(await enviar(c, a));
      expect(await enviadoCad(c, a)).toBe(true);
      const b = await cenaEnvio(c, LOJA_SEM_COLUNA);
      ok(await enviar(c, b));
      expect(await enviadoCad(c, b)).toBe(true);
    });
  });

  it("envio_loja_sem_regra_envia: loja de ANTES do Deploy E (config de obrigatórios vazia e sem linha na lista do nível 1) envia como sempre; e a loja recém-criada, sem regra, idem", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c, LOJA_SEM_CAMPO);
      await semJwt(c, async () => {
        await c.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
        await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
        await c.query("UPDATE public.tenant_config SET obrig_colunas = '{}'::jsonb WHERE tenant_id = $1", [T]);
        await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
      });
      expect((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T])).n).toBe("0");
      ok(await enviar(c, id));
      expect(await enviadoCad(c, id)).toBe(true);
      // a loja nova, sem regra nenhuma (o super admin envia card de outra loja)
      const y = await lojaOutra(c, false);
      ok(await enviar(c, y.card, null, null, U_SUPER));
      expect(await enviadoCad(c, y.card)).toBe(true);
    });
  });

  it("consequencia_reenviar_card_ja_enviado_confere: o 'Enviar' de um card que JÁ foi enviado (idempotente) também confere (sem `IF NOT enviado_cad`); liga/desliga desligado, passa", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c, LOJA, { ncm: NCM1 });
      ok(await enviar(c, id));
      await semJwt(c, () => c.query("UPDATE public.modelos SET ncm = NULL WHERE id = $1", [id]));
      recusaEnvio(await enviar(c, id), id);
      await prepararLoja(c, LOJA_DESLIGADA);
      ok(await enviar(c, id));
    });
  });
});

// ═══════════════════════════ 2) Enviar para PCP — 1º envio (salvar_explosao / enviar_explosao_pcp / baixar_estoque_tecido_corte) ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio — Enviar para PCP: 1º envio confere pelas 3 chamadas", () => {
  it("pcp_ligado_recusa (pelo botão) + pcp_primeiro_envio_sem_sinal_recusa (salvar direto com _enviar = true, SEM a marca): NCM vazio → recusa; produto segue não enviado e nada gravado", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: null }]);
      const antes = await estado(c, p);
      recusaEnvio(await botao(c, p, PAY_MUDOU(p), null), p.modelo);
      recusaEnvio(await salvar(c, p, PAY_MUDOU(p), true, null), p.modelo);
      expect(await marca(c), "a marca do botão não ficou ligada depois da recusa").toBe("");
      const cad = await cadDe(c, p);
      expect(cad.enviado_corte, "cad.enviado_corte segue false").toBe(false);
      expect(await estado(c, p), "nada dos 3 blocos nem do livro foi gravado").toEqual(antes);
    });
  });

  it("pcp_desligado_envia: liga/desliga DESLIGADO, NCM vazio → o 1º envio passa (botão e salvar direto)", async () => {
    await tx(async (c) => {
      const [a, b] = await cenaExplosao(c, LOJA_DESLIGADA, [{ enviado: false }, { enviado: false }]);
      ok(await botao(c, a, PAY(a), null));
      expect((await cadDe(c, a)).enviado_corte).toBe(true);
      ok(await salvar(c, b, PAY(b), true, null));
      expect((await cadDe(c, b)).enviado_corte).toBe(true);
    });
  });

  it("pcp_ligado_completo_envia: liga/desliga ligado, NCM preenchido → envia (botão e salvar direto)", async () => {
    await tx(async (c) => {
      const [a, b] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: NCM1 }, { enviado: false, ncm: NCM1 }]);
      ok(await botao(c, a, PAY(a), null));
      expect((await cadDe(c, a)).enviado_corte).toBe(true);
      ok(await salvar(c, b, PAY(b), true, null));
      expect((await cadDe(c, b)).enviado_corte).toBe(true);
    });
  });

  it("pcp_salvar_sem_enviar_passa: _enviar = false com NCM exigido vazio grava (D5: Salvar comum nunca confere)", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: null }]);
      ok(await salvar(c, p, PAY_MUDOU(p), false, null));
      expect((await cadDe(c, p)).enviado_corte, "só salvou: não enviou").toBe(false);
    });
  });

  it("pcp_salvar_enviado_sem_enviar_passa: produto JÁ enviado, NCM vazio, _enviar = false sem mexer na baixa → grava", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: true, ncm: null }]);
      ok(await salvar(c, p, PAY(p), false, "atual"));
    });
  });

  it("pcp_primeiro_envio_por_baixar_recusa (I-1): baixar_estoque_tecido_corte direto no produto NUNCA enviado, NCM exigido vazio → recusa; enviado_corte/status_corte iguais e sem linha nova no livro; com o NCM preenchido, envia", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: null }]);
      const antes = await cadDe(c, p);
      expect(antes.enviado_corte).toBe(false);
      const n0 = await nBaixas(c, p);
      recusaEnvio(await baixar(c, p, null), p.modelo);
      const depois = await cadDe(c, p);
      expect({ e: depois.enviado_corte, s: depois.status_corte }).toEqual({ e: false, s: antes.status_corte });
      expect(await nBaixas(c, p), "nenhuma linha nova no livro da baixa").toBe(n0);
      await ncmDo(c, p, NCM1);
      ok(await baixar(c, p, null));
      expect((await cadDe(c, p)).enviado_corte).toBe(true);
      expect(await nBaixas(c, p)).toBeGreaterThan(n0);
    });
  });

  it("pcp_primeiro_envio_por_baixar_desligado_envia: mesmo produto, liga/desliga DESLIGADO, NCM vazio → envia (enviado_corte = true e a baixa feita)", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA_DESLIGADA, [{ enviado: false, ncm: null }]);
      ok(await baixar(c, p, null));
      expect((await cadDe(c, p)).enviado_corte).toBe(true);
      expect(await nBaixas(c, p)).toBeGreaterThan(0);
    });
  });

  it("pcp_baixar_ja_enviado_passa: produto JÁ enviado, liga/desliga ligado, NCM vazio → baixar_estoque_tecido_corte só refaz a baixa (a conferência é `IF NOT v_env`)", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: true, ncm: null }]);
      const r = await baixar(c, p, "atual");
      ok(r);
    });
  });

  it("pcp_primeiro_envio_so_duas_portas: só `_baixar_estoque_tecido_corte_core` grava enviado_corte = true; só salvar_explosao e baixar_estoque_tecido_corte o chamam (fora de comentário); o core sem EXECUTE para authenticated/anon; authenticated sem INSERT/UPDATE na coluna", async () => {
    await tx(async (c) => {
      const SEM_COMENTARIO = "regexp_replace(p.prosrc, '--[^\\n]*', '', 'g')";
      const gravadores = (
        await c.query(
          `SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
              AND ${SEM_COMENTARIO} ~* '(update\\s+(public\\.)?cad\\s+set[^;]*enviado_corte\\s*=\\s*true|insert\\s+into\\s+(public\\.)?cad\\b[^;]*enviado_corte)' ORDER BY 1`,
        )
      ).rows.map((r) => r.proname);
      expect(gravadores, "os gravadores de enviado_corte = true").toEqual(["_baixar_estoque_tecido_corte_core"]);
      const chamadores = (
        await c.query(
          `SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.proname <> '_baixar_estoque_tecido_corte_core'
              AND ${SEM_COMENTARIO} ~ '_baixar_estoque_tecido_corte_core\\s*\\(' ORDER BY 1`,
        )
      ).rows.map((r) => r.proname);
      expect(chamadores, "os chamadores do core da baixa").toEqual(["baixar_estoque_tecido_corte", "salvar_explosao"]);
      const priv = await um<Record<string, boolean>>(
        c,
        `SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS core_auth, has_function_privilege('anon', $1, 'EXECUTE') AS core_anon,
                has_column_privilege('authenticated', 'public.cad', 'enviado_corte', 'UPDATE') AS col_upd, has_column_privilege('authenticated', 'public.cad', 'enviado_corte', 'INSERT') AS col_ins,
                has_column_privilege('anon', 'public.cad', 'enviado_corte', 'UPDATE') AS anon_upd, has_column_privilege('anon', 'public.cad', 'enviado_corte', 'INSERT') AS anon_ins`,
        [SIG_CORE_BAIXA],
      );
      expect(priv).toEqual({ core_auth: false, core_anon: false, col_upd: false, col_ins: false, anon_upd: false, anon_ins: false });
    });
  });

  it("pcp_primeiro_envio_confere_antes_dos_gravadores: no texto das duas RPCs a conferência vem ANTES dos 3 gravadores / do _core da baixa, e a chave do card (D2) vem ANTES da trava do corte", async () => {
    await tx(async (c) => {
      const sal = await defVivo(c, SIG_SALVAR);
      const i = (t: string, s: string) => t.indexOf(s);
      expect(i(sal, "_obrig_exigir_envio"), "salvar_explosao confere").toBeGreaterThan(0);
      expect(i(sal, "_obrig_exigir_envio")).toBeLessThan(i(sal, "_salvar_explosao_metragem_core"));
      expect(i(sal, "_obrig_exigir_envio")).toBeLessThan(i(sal, "_salvar_explosao_aviamento_separar_core"));
      expect(i(sal, "_obrig_exigir_envio")).toBeLessThan(i(sal, "_salvar_explosao_etiqueta_enviar_core"));
      expect(i(sal, "cad:modelo_id:"), "a chave do card (D2) antes da trava do corte").toBeGreaterThan(0);
      expect(i(sal, "cad:modelo_id:")).toBeLessThan(i(sal, "corte_tenant:"));
      expect(i(sal, "corte_tenant:")).toBeLessThan(i(sal, "_explosao_check_rev"));
      const bx = await defVivo(c, SIG_BAIXAR);
      expect(i(bx, "cad:modelo_id:")).toBeGreaterThan(0);
      expect(i(bx, "cad:modelo_id:")).toBeLessThan(i(bx, "corte_tenant:"));
      expect(i(bx, "corte_tenant:")).toBeLessThan(i(bx, "_obrig_exigir_envio"));
      expect(i(bx, "_obrig_exigir_envio")).toBeLessThan(i(bx, "_explosao_exige_conferencia"));
      expect(i(bx, "_obrig_exigir_envio")).toBeLessThan(i(bx, "_baixar_estoque_tecido_corte_core"));
      const en = await defVivo(c, SIG_ENVIAR);
      expect(i(en, "Sem permissão para este modelo"), "D1: a loja do card primeiro").toBeGreaterThan(0);
      expect(i(en, "Sem permissão para este modelo")).toBeLessThan(i(en, "cad:modelo_id:"));
      expect(i(en, "cad:modelo_id:")).toBeLessThan(i(en, "_obrig_exigir_envio"));
      expect(i(en, "_obrig_exigir_envio")).toBeLessThan(i(en, "_obrig_conferir_campos_envio"));
      expect(i(en, "_obrig_conferir_campos_envio")).toBeLessThan(i(en, "_enviar_modelo_para_cad_core"));
    });
  });
});

// ═══════════════════════════ 3) Reenviar para PCP + o botão (enviar_explosao_pcp) ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio — Reenviar para PCP e o botão enviar_explosao_pcp (R4/R5)", () => {
  it("pcp_reenviar_recusa (R4+R5): produto JÁ enviado, o NCM exigido foi apagado → o botão recusa; a baixa NÃO foi refeita, rev do CAD igual, nada dos 3 blocos gravado", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: true, ncm: NCM1 }]);
      await ncmDo(c, p, null);
      const antes = await estado(c, p);
      const rv = await rev(c, p.cad);
      recusaEnvio(await botao(c, p, PAY_MUDOU(p)), p.modelo);
      expect(await rev(c, p.cad), "rev do CAD igual").toBe(rv);
      expect(await estado(c, p), "baixa e blocos intactos").toEqual(antes);
    });
  });

  it("pcp_reenviar_recusa_ncm_passou_a_ser_exigido: produto enviado com a regra ainda desligada, depois o NCM passa a ser exigido e está vazio → o botão recusa", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA_SEM_CAMPO, [{ enviado: true, ncm: null }]);
      ok(await botao(c, p, PAY(p)));
      await prepararLoja(c, LOJA);
      recusaEnvio(await botao(c, p, PAY(p)), p.modelo);
    });
  });

  it("pcp_reenviar_completo_envia: mesmo produto com o NCM preenchido → reenvia pelo botão, e o retorno tem a MESMA forma do de salvar_explosao", async () => {
    await tx(async (c) => {
      const [a, b] = await cenaExplosao(c, LOJA, [{ enviado: true, ncm: NCM1 }, { enviado: true, ncm: NCM1 }]);
      const rb = ok(await botao(c, a, PAY(a)))[0].r;
      const rs = ok(await salvar(c, b, PAY(b), true))[0].r;
      expect(Object.keys(rb).sort()).toEqual(Object.keys(rs).sort());
    });
  });

  it("pcp_reenviar_desligado_envia: liga/desliga desligado, NCM vazio, produto enviado → o botão reenvia", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA_DESLIGADA, [{ enviado: true, ncm: null }]);
      ok(await botao(c, p, PAY_MUDOU(p)));
    });
  });

  it("salvar_explosao_refaz_baixa_passa (R5): produto já enviado, NCM vazio, liga/desliga LIGADO, salvar_explosao direto com _enviar = true e mudança na metragem → grava, a baixa É refeita, rev sobe, sem recusa de obrigatório", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: true, ncm: null }]);
      const rv = await rev(c, p.cad);
      const b0 = await baixadoPorVariante(c, p);
      const r = await salvar(c, p, PAY_MUDOU(p), true);
      ok(r);
      expect(await rev(c, p.cad), "rev subiu").toBeGreaterThan(rv);
      expect(await baixadoPorVariante(c, p), "a baixa foi refeita com a metragem nova").not.toEqual(b0);
    });
  });

  it("pcp_sinal_nao_vaza: na MESMA transação o botão envia um produto completo e, depois, salvar_explosao com _enviar = true num produto JÁ enviado com NCM vazio grava; a marca volta vazia depois da 1ª chamada", async () => {
    await tx(async (c) => {
      const [a, b] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: NCM1 }, { enviado: true, ncm: null }]);
      ok(await botao(c, a, PAY(a), null));
      expect(await marca(c), "a marca é de transação e foi desligada ao fim do botão").toBe("");
      ok(await salvar(c, b, PAY_MUDOU(b), true));
    });
  });

  it("pcp_botao_mesmos_portoes: pessoa sem a página da Explosão, CAD de outra loja e _rev_base velho recusam no botão EXATAMENTE como em salvar_explosao, e nada fica gravado", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: true, ncm: NCM1 }]);
      const y = await lojaOutra(c, true, NCM1);
      const antes = await estado(c, p);
      const cmp = async (rb: Res, rs: Res, qual: string) => {
        const a = falha(rb);
        const s = falha(rs);
        expect({ code: a.code, msg: a.msg }, qual).toEqual({ code: s.code, msg: s.msg });
        return a;
      };
      const leitor = await cmp(await botao(c, p, PAY(p), "atual", U_LEITOR), await salvar(c, p, PAY(p), true, "atual", U_LEITOR), "sem a página da Explosão");
      expect(leitor.code).toBe("42501");
      const outra = await cmp(await botao(c, prodDe(y) as Prod, PAY(p), null), await salvar(c, prodDe(y) as Prod, PAY(p), true, null), "CAD de outra loja");
      expect(outra.code).toBe("42501");
      const velho = (await rev(c, p.cad)) - 1;
      const v = await cmp(await botao(c, p, PAY(p), velho), await salvar(c, p, PAY(p), true, velho), "versão velha");
      expect(v.code).toBe("P0409");
      expect(await estado(c, p)).toEqual(antes);
    });
  });

  it("pcp_botao_grants (MENOR 1): sem EXECUTE para anon e PUBLIC, com para authenticated; é SECURITY INVOKER (prosecdef = false) e proconfig tem search_path=public", async () => {
    await tx(async (c) => {
      const r = await um<Record<string, unknown>>(
        c,
        `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon, has_function_privilege('authenticated', $1, 'EXECUTE') AS auth, has_function_privilege('service_role', $1, 'EXECUTE') AS srv,
                (SELECT count(*) FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure($1) AND a.grantee = 0 AND a.privilege_type = 'EXECUTE')::int AS publico,
                p.prosecdef AS definer, p.proconfig AS cfg
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
        [SIG_BOTAO],
      );
      expect({ anon: r.anon, auth: r.auth, srv: r.srv, publico: r.publico, definer: r.definer }).toEqual({ anon: false, auth: true, srv: true, publico: 0, definer: false });
      expect((r.cfg as string[]) ?? []).toContain("search_path=public");
    });
  });

  it("execute_revogado: os 3 helpers (faltas, exigir, conferir campos) não têm EXECUTE para anon, authenticated nem PUBLIC; chamar como authenticated dá 42501", async () => {
    await tx(async (c) => {
      for (const sig of [SIG_FALTAS, SIG_EXIGIR, SIG_CONFERIR]) {
        const r = await um<Record<string, number | boolean>>(
          c,
          `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon, has_function_privilege('authenticated', $1, 'EXECUTE') AS auth,
                  (SELECT count(*) FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure($1) AND a.grantee = 0 AND a.privilege_type = 'EXECUTE')::int AS publico`,
          [sig],
        );
        expect(r, sig).toEqual({ anon: false, auth: false, publico: 0 });
      }
      const id = await cenaEnvio(c);
      await comoQuem(c, U_DEV);
      const f = falha(await chama(c, "select public._obrig_faltas_envio($1::uuid, $2::uuid)", [T, id]));
      expect(f.code).toBe("42501");
      expect(falha(await chama(c, "select public._obrig_exigir_envio($1::uuid, $2::uuid)", [T, id])).code).toBe("42501");
      expect(falha(await chama(c, "select public._obrig_conferir_campos_envio($1::uuid, $2::uuid, null, null)", [T, id])).code).toBe("42501");
    });
  });
});

// ═══════════════════════════ 4) MENOR 4: o envio direto com Obs. Técnicas / Ficha de Medida ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio — envio direto com Observações Técnicas / Ficha de Medida (MENOR 4)", () => {
  it("envio_direto_obs_recusa: liga/desliga DESLIGADO, NCM exigido vazio, Obs. Técnicas DIFERENTE da do card → obrigatorios_faltando (regra 3: 'outra mudança'); nada enviado e CAD intacto", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c, LOJA_DESLIGADA, { campos: { observacoes_tecnicas: "observação antiga" } });
      recusaCampos(await enviar(c, id, "observação NOVA"), id);
      expect(await enviadoCad(c, id), "enviado_cad segue false").toBe(false);
      expect(await nCads(c, id), "o CAD não foi criado nem mudou").toBe(0);
    });
  });

  it("envio_direto_igual_envia: mesma situação com Obs. Técnicas e Ficha IGUAIS às do card (inclusive com espaço no fim e '' no lugar de NULL) → envia", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c, LOJA_DESLIGADA, { campos: { observacoes_tecnicas: "igual", ficha_medida_url: null } });
      ok(await enviar(c, id, "igual  ", ""));
      expect(await enviadoCad(c, id)).toBe(true);
    });
  });

  it("envio_direto_ficha_diferente_recusa: NCM exigido vazio, _ficha_medida_url diferente da do card → obrigatorios_faltando", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c, LOJA_DESLIGADA, { campos: { ficha_medida_url: "tenant/ficha-antiga.pdf" } });
      recusaCampos(await enviar(c, id, null, "tenant/ficha-nova.pdf"), id);
      expect(await enviadoCad(c, id)).toBe(false);
    });
  });

  it("envio_direto_nulos_envia: os dois argumentos NULL (a tela de hoje), NCM exigido vazio, liga/desliga desligado → envia", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c, LOJA_DESLIGADA);
      ok(await enviar(c, id, null, null));
      expect(await enviadoCad(c, id)).toBe(true);
    });
  });

  it("envio_direto_sem_exigido_vazio_envia: card completo; Obs. Técnicas diferente → envia e o CAD recebe o valor", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c, LOJA, { ncm: NCM1, campos: { observacoes_tecnicas: "antiga" } });
      ok(await enviar(c, id, "nova do envio"));
      expect(await enviadoCad(c, id)).toBe(true);
      expect((await um<{ o: string }>(c, "SELECT observacoes_tecnicas AS o FROM public.cad WHERE modelo_id = $1", [id])).o).toBe("nova do envio");
    });
  });

  it("consequencia_ficha_anexada: a conferência por argumento NÃO depende do liga/desliga e segue a regra 3 do Sheet — uma Ficha nova só passa se `ficha_medida_anexada` é ELA MESMA exigida e já cumprida no card; com o card sem Ficha, recusa", async () => {
    await tx(async (c) => {
      const LOJA_FICHA: OpcoesLoja = { permitidos: ["ncm_preenchido", "ficha_medida_anexada"], colunas: { ncm_preenchido: sc, ficha_medida_anexada: sc }, fluxo: FLUXO5, exigeEnvio: false };
      // card SEM ficha e NCM vazio: mandar uma ficha nova não cumpre `ficha_medida_anexada` (a ficha do card segue vazia) → recusa
      const a = await cenaEnvio(c, LOJA_FICHA);
      recusaCampos(await enviar(c, a, null, "tenant/ficha-nova.pdf"), a, ["ncm_preenchido", "ficha_medida_anexada"]);
      // card COM ficha (cumprida) e NCM vazio: trocar a ficha por outra é mudar o próprio campo exigido e cumprido → passa pela regra 3 (liga/desliga desligado: o resto vazio é do desenho)
      const b = await cenaEnvio(c, LOJA_FICHA, { campos: { ficha_medida_url: "tenant/ficha-antiga.pdf" } });
      const rb = await enviar(c, b, null, "tenant/ficha-outra.pdf");
      semRecusaDeObrig(rb);
      // com o liga/desliga LIGADO o NCM vazio recusa de qualquer jeito (a conferência do envio vem antes)
      await prepararLoja(c, { ...LOJA_FICHA, exigeEnvio: true });
      const d = await cenaEnvio(c, { ...LOJA_FICHA, exigeEnvio: true }, { campos: { ficha_medida_url: "tenant/ficha-antiga.pdf" } });
      recusaEnvio(await enviar(c, d, null, "tenant/ficha-outra.pdf"), d, ["ncm_preenchido"]);
    });
  });
});

// ═══════════════════════════ 5) super admin, outra loja, oráculo (M-2, D1) ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio — loja do CARD (M-2) e portão de loja antes da conferência (D1)", () => {
  it("envio_super_admin_outra_loja_recusa (M-2/C14): super admin cuja loja própria NÃO tem obrigatório configurado; card de OUTRA loja com liga/desliga ligado e NCM vazio → recusa nas 3 portas; com o NCM preenchido, envia", async () => {
    await tx(async (c) => {
      await prepararLoja(c, LOJA_SEM_CAMPO);
      await modulos(c);
      const y1 = await lojaOutra(c, true);
      recusaEnvio(await enviar(c, y1.card, null, null, U_SUPER), y1.card);
      await preenche(c, y1.card, NCM1);
      ok(await enviar(c, y1.card, null, null, U_SUPER));
      // 1º salvar_explosao com _enviar = true e o botão
      const y2 = await lojaOutra(c, true);
      recusaEnvio(await salvar(c, prodDe(y2), P_ESTAVEL_VAZIO, true, null, U_SUPER), y2.card);
      recusaEnvio(await botao(c, prodDe(y2), P_ESTAVEL_VAZIO, null, U_SUPER), y2.card);
      await preenche(c, y2.card, NCM1);
      ok(await salvar(c, prodDe(y2), P_ESTAVEL_VAZIO, true, null, U_SUPER));
      // baixar_estoque_tecido_corte
      const y3 = await lojaOutra(c, true);
      recusaEnvio(await baixar(c, prodDe(y3), null, U_SUPER), y3.card);
      await preenche(c, y3.card, NCM1);
      ok(await baixar(c, prodDe(y3), null, U_SUPER));
    });
  });

  it("envio_super_admin_loja_propria_com_regra_outra_sem: a regra que vale é a do CARD, nunca a de quem chama — loja própria COM a regra e card de loja SEM ela envia com NCM vazio", async () => {
    await tx(async (c) => {
      await prepararLoja(c, LOJA);
      await modulos(c);
      const y = await lojaOutra(c, false);
      ok(await enviar(c, y.card, null, null, U_SUPER));
      expect(await enviadoCad(c, y.card)).toBe(true);
    });
  });

  it("faltas_usa_a_loja_do_card: _obrig_faltas_envio com `_tenant` DIFERENTE da loja do card julga a loja do card; modelo NULL ou inexistente = '{}'", async () => {
    await tx(async (c) => {
      await prepararLoja(c, LOJA);
      const y = await lojaOutra(c, true);
      const doT = await criarCard(c, { status: se, campos: { ncm: null } });
      const f = async (tenant: string, modelo: string | null) => (await um<{ f: string[] }>(c, "SELECT public._obrig_faltas_envio($1::uuid, $2::uuid) AS f", [tenant, modelo])).f;
      expect(await f(T, y.card), "card da loja Y julgado pela regra de Y, mesmo com `_tenant` = Teste").toEqual(["ncm_preenchido"]);
      expect(await f(y.loja, doT), "card da Loja Teste julgado pela regra da Teste").toEqual(["ncm_preenchido"]);
      expect(await f(T, null)).toEqual([]);
      expect(await f(T, randomUUID())).toEqual([]);
      await preenche(c, doT, NCM1);
      expect(await f(T, doT)).toEqual([]);
    });
  });

  it("fura_envio_outra_loja_sem_oraculo: usuário COMUM com o id de um card/CAD de OUTRA loja (regra ligada, NCM vazio) recebe a recusa de loja de sempre, NUNCA obrigatorios_faltando_envio — nas 3 portas e no botão", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: NCM1 }]);
      void p;
      const y = await lojaOutra(c, true);
      const e = falha(await enviar(c, y.card, null, null, U_DEV));
      expect({ code: e.code, msg: e.msg }).toEqual({ code: "P0001", msg: "Sem permissão para este modelo" });
      const s = falha(await salvar(c, prodDe(y), P_ESTAVEL_VAZIO, true, null, U_EXPL));
      expect({ code: s.code, msg: s.msg }).toEqual({ code: "42501", msg: "Sem permissao para este CAD" });
      const b = falha(await botao(c, prodDe(y), P_ESTAVEL_VAZIO, null, U_EXPL));
      expect({ code: b.code, msg: b.msg }).toEqual({ code: "42501", msg: "Sem permissao para este CAD" });
      const x = falha(await baixar(c, prodDe(y), null, U_EXPL));
      expect({ code: x.code, msg: x.msg }).toEqual({ code: "P0001", msg: "Sem permissão para este CAD" });
      // o que se mede aqui: nenhuma das 4 chamadas gravou nada no card da outra loja (segue não enviado); o que a conferência diria dele (o oráculo) é medido acima, pela mensagem de cada recusa
      expect(await enviadoCad(c, y.card)).toBe(false);
      // id que não existe: a recusa é a de sempre (a do _core), sem diferença para a conferência
      const n = falha(await enviar(c, randomUUID(), null, null, U_DEV));
      expect(n.msg).toBe("Modelo não encontrado");
    });
  });
});

// ═══════════════════════════ 6) I-2: criar já enviado (996000) ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio — envio_criado_ja_enviado_fechado (I-2, lado do envio)", () => {
  it("envio_criado_ja_enviado_fechado: com a trava direta (996000) aplicada, INSERT direto de card com enviado_cad = true como authenticated é recusado (obrig_criar_enviado): a lista da Explosão não ganha card que não passou pela RPC", async (ctx) => {
    await tx(async (c) => {
      const t = await um<{ ok: boolean }>(c, "SELECT to_regprocedure('public._obrig_conferir_direto(text,jsonb,jsonb)') IS NOT NULL AS ok");
      if (!t.ok) ctx.skip();
      await prepararLoja(c, LOJA);
      await comoQuem(c, U_DEV);
      const r = await chama(c, "INSERT INTO public.modelos (tenant_id, nome, origem, enviado_cad, ordem_criacao_enviada, status_desenvolvimento, ncm) VALUES ($1, 'ITEST obrig envio criado enviado', 'interno', true, true, $2, $3)", [T, se, NCM1]);
      const f = falha(r);
      expect(f.msg).toMatch(/^obrig_criar_enviado: /);
    });
  });
});

// ═══════════════════════════ 7) Step 4b — "como alguém fura esta trava?" ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio — Step 4b: fura_* e consequencia_*", () => {
  it("fura_api_direta_sem_a_tela: a API direta com argumentos que a tela nunca manda (sem versão no 1º envio, listas vazias, baixar direto) confere igual — NCM vazio recusa em salvar direto, botão e baixar", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: null }]);
      recusaEnvio(await salvar(c, p, P_ESTAVEL_VAZIO, true, null), p.modelo);
      recusaEnvio(await botao(c, p, P_ESTAVEL_VAZIO, null), p.modelo);
      recusaEnvio(await baixar(c, p, null), p.modelo);
      expect((await cadDe(c, p)).enviado_corte).toBe(false);
    });
  });

  it("fura_marca_a_mao_so_endurece: ligar a marca à mão só deixa a regra MAIS dura — com a marca (=1) o Reenviar por salvar direto confere; com valor que não é '1' não confere (R5); a marca NUNCA libera o 1º envio", async () => {
    await tx(async (c) => {
      const [env, nunca] = await cenaExplosao(c, LOJA, [{ enviado: true, ncm: null }, { enviado: false, ncm: null }]);
      // produto enviado + marca '1' à mão → confere (recusa)
      await c.query("SELECT set_config('app.obrig_botao_pcp', '1', true)");
      recusaEnvio(await salvar(c, env, PAY(env), true), env.modelo);
      // outros valores NÃO são a marca: o Salvar que refaz a baixa passa
      for (const v of ["0", "true", "on", "sim", ""]) {
        await c.query("SELECT set_config('app.obrig_botao_pcp', $1, true)", [v]);
        ok(await salvar(c, env, PAY(env), true));
      }
      // 1º envio: com qualquer valor da marca, recusa (a marca só endurece; nunca libera)
      for (const v of ["", "0", "1", "off"]) {
        await c.query("SELECT set_config('app.obrig_botao_pcp', $1, true)", [v]);
        recusaEnvio(await salvar(c, nunca, PAY(nunca), true, null), nunca.modelo);
      }
    });
  });

  it("fura_marca_nao_sobrevive_a_erro: depois de um botão recusado, a marca NÃO fica ligada — o Salvar seguinte que refaz a baixa de um produto enviado passa (R5)", async () => {
    await tx(async (c) => {
      const [env, nunca] = await cenaExplosao(c, LOJA, [{ enviado: true, ncm: null }, { enviado: false, ncm: null }]);
      recusaEnvio(await botao(c, nunca, PAY(nunca), null), nunca.modelo);
      expect(await marca(c)).toBe("");
      ok(await salvar(c, env, PAY_MUDOU(env), true));
    });
  });

  it("fura_gravacao_direta_enviado_flags: authenticated não consegue virar enviado_corte nem inserir CAD pela API (sem privilégio de coluna/tabela) nem virar enviado_cad = true por UPDATE (a guarda do servidor exige a RPC do sistema)", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: null }]);
      await comoQuem(c, U_EXPL);
      const a = falha(await chama(c, "UPDATE public.cad SET enviado_corte = true WHERE id = $1", [p.cad]));
      expect(a.code, "UPDATE da coluna é negado").toBe("42501");
      const b = falha(await chama(c, "INSERT INTO public.cad (tenant_id, modelo_id, enviado_corte) VALUES ($1, $2, true)", [T, p.modelo]));
      expect(b.code, "INSERT em cad é negado").toBe("42501");
      await comoQuem(c, U_DEV);
      const r = await chama(c, "UPDATE public.modelos SET enviado_cad = true WHERE id = $1", [p.modelo]);
      expect(r.ok === false || (await enviadoCad(c, p.modelo)) === false, "enviado_cad não vira true pelo PATCH direto").toBe(true);
      expect((await cadDe(c, p)).enviado_corte).toBe(false);
    });
  });

  it("fura_ordem_diferente_apagar_depois_de_enviar: enviar (NCM preenchido) → NCM apagado → o 'Enviar' de novo e o botão Reenviar recusam; o Salvar que só refaz a baixa passa (consequencia_salvar_refaz_baixa)", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: NCM1 }]);
      ok(await botao(c, p, PAY(p), null));
      await ncmDo(c, p, null);
      recusaEnvio(await botao(c, p, PAY(p)), p.modelo);
      ok(await salvar(c, p, PAY_MUDOU(p), true)); // consequencia_salvar_refaz_baixa: R5, decisão do dono
      recusaEnvio(await enviar(c, p.modelo), p.modelo);
    });
  });

  it("fura_liga_desliga_religa: desligar → enviar (NCM vazio passa) → religar → o Reenviar pelo botão recusa e o Salvar que refaz a baixa passa; mexer no liga/desliga não deixa o produto 'pré-aprovado'", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA_DESLIGADA, [{ enviado: false, ncm: null }]);
      ok(await botao(c, p, PAY(p), null));
      expect((await cadDe(c, p)).enviado_corte).toBe(true);
      await prepararLoja(c, LOJA);
      await comoQuem(c, U_EXPL);
      recusaEnvio(await botao(c, p, PAY(p)), p.modelo);
      ok(await salvar(c, p, PAY(p), true));
    });
  });

  it("consequencia_card_em_coluna_anterior_nao_exige: o card volta a uma coluna ANTES da exigida (b) → NCM não é exigido ali: o botão Reenviar passa (a posição é a de AGORA, C10)", async () => {
    await tx(async (c) => {
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: true, ncm: null, status: se }]);
      recusaEnvio(await botao(c, p, PAY(p)), p.modelo);
      await preparo(c, async () => {
        await c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [p.modelo, sb]);
      });
      ok(await botao(c, p, PAY(p)));
    });
  });

  it("fura_chave_ligada_card_fixado_em_coluna_manual (Step 4b (7), decidido na Task 6B): kanban automático LIGADO e as colunas c, d, e manuais → a posição julgada pelas 3 portas é a coluna GRAVADA do card fixado (e, a mesma da gravação direta): o Enviar à Explosão segue recusado pelo gate de etapa (que usa a derivação, b) e nunca aberto por isso; o botão Reenviar e o 1º envio PCP de produto fixado em e recusam com NCM vazio; chave DESLIGADA recusa igual", async () => {
    await tx(async (c) => {
      await com6B(c);
      const [enviado, novoP] = await cenaExplosao(c, LOJA_MANUAL, [{ enviado: true, ncm: null, status: se }, { enviado: false, ncm: null, status: se }]);
      const pos = async (id: string) => (await um<{ p: string | null }>(c, "SELECT public._obrig_posicoes($1::uuid, ARRAY[$2::uuid]) ->> $2::text AS p", [T, id])).p;
      expect(await pos(enviado.modelo), "a posição julgada é a coluna gravada (R6/D9: o card fixado vale pela coluna em que está)").toBe(se);
      expect((await um<{ s: string }>(c, "SELECT status_desenvolvimento AS s FROM public.modelos WHERE id = $1", [enviado.modelo])).s, "e a gravada continua sendo e").toBe(se);
      expect((await um<{ f: string[] }>(c, "SELECT public._obrig_faltas_envio($1::uuid, $2::uuid) AS f", [T, enviado.modelo])).f, "na posição e o NCM é exigido (a coluna que o exige é c)").toEqual(["ncm_preenchido"]);
      // porta 1: com o NCM vazio o card fixado em e é recusado pelo obrigatório (posição gravada = e); com o NCM preenchido ele AINDA não é enviado à Explosão: o gate de etapa do _core usa a derivação (b), então
      // a recusa passa a ser a de etapa. Nada abre o envio por este caminho.
      const id = await criarCard(c, { status: se, campos: { ncm: null } });
      const r1 = await enviar(c, id);
      expect(r1.ok, "o card fixado manualmente não é aberto por este caminho").toBe(false);
      expect(falha(r1).msg).toMatch(/obrigatorios_faltando/);
      expect(await enviadoCad(c, id)).toBe(false);
      await preparo(c, async () => {
        await c.query("UPDATE public.modelos SET ncm = $2 WHERE id = $1", [id, NCM1]);
      });
      const r1b = await enviar(c, id);
      expect(r1b.ok, "com o NCM preenchido o gate de etapa (derivação) segue recusando").toBe(false);
      expect(falha(r1b).msg).toMatch(/precisa estar na etapa/);
      expect(falha(r1b).msg).not.toMatch(/obrigatorios_faltando/);
      expect(await enviadoCad(c, id)).toBe(false);
      // portas 2 e 3 (produto já existente): julgam a coluna gravada, como o Sheet e a 5B → recusam com NCM vazio
      recusaEnvio(await botao(c, enviado, PAY(enviado)), enviado.modelo);
      recusaEnvio(await botao(c, novoP, PAY(novoP), null), novoP.modelo);
      // contra-prova: a chave DESLIGADA dá o mesmo resultado (posição gravada = e → NCM exigido) para o mesmo produto
      await prepararLoja(c, LOJA);
      await modulos(c);
      expect(await pos(enviado.modelo), "chave desligada: a posição é a gravada").toBe(se);
      await comoQuem(c, U_EXPL);
      recusaEnvio(await botao(c, enviado, PAY(enviado)), enviado.modelo);
    });
  });

  it("consequencia_chave_ligada_coluna_exigida_automatica_confere: kanban automático LIGADO e a coluna que exige o NCM AUTOMÁTICA (tem requisito): o card que chegou lá pela derivação é julgado nela → o botão Reenviar recusa com NCM vazio e passa com NCM preenchido", async () => {
    await tx(async (c) => {
      const loja: OpcoesLoja = { ...LOJA, kanbanAuto: true, requisitos: { desenho_tecnico: ["ordem_criacao_enviada"], em_negociacao: ["ordem_criacao_enviada"], em_modelagem: ["ordem_criacao_enviada"], em_pilotagem: ["ordem_criacao_enviada"], aprovado: ["ordem_criacao_enviada"] } };
      const [p] = await cenaExplosao(c, loja, [{ enviado: true, ncm: null, status: se }]);
      const pos = (await um<{ p: string | null }>(c, "SELECT public._obrig_posicoes($1::uuid, ARRAY[$2::uuid]) ->> $2::text AS p", [T, p.modelo])).p;
      expect(pos, "com todas as colunas automáticas a derivação chega até e").toBe(se);
      recusaEnvio(await botao(c, p, PAY(p)), p.modelo);
      await ncmDo(c, p, NCM1);
      ok(await botao(c, p, PAY(p)));
    });
  });

  it("fura_ordem_cancelada_envia: a pessoa desliga a Ordem de Criação do card por gravação DIRETA (o card sai do kanban, sem posição) com NCM vazio e a coluna gravada ainda 'aprovado' → o envio à Explosão recusa mesmo assim (vale a coluna gravada, a do portão do envio); idem a conferência por argumento e o 1º envio ao PCP", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c, LOJA, { ncm: null });
      await comoQuem(c, U_DEV);
      ok(await chama(c, "UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1 RETURNING ordem_criacao_enviada", [id]));
      expect((await um<{ o: boolean }>(c, "SELECT ordem_criacao_enviada AS o FROM public.modelos WHERE id = $1", [id])).o, "a gravação direta desligou a Ordem (é o caminho que a pessoa tem)").toBe(false);
      recusaEnvio(await enviar(c, id), id);
      expect(await enviadoCad(c, id)).toBe(false);
      // com o liga/desliga desligado a conferência por argumento (Obs. Técnicas nova) também enxerga a coluna gravada
      await prepararLoja(c, LOJA_DESLIGADA);
      recusaCampos(await enviar(c, id, "observação nova"), id);
      // o produto da Explosão (1º envio) com a Ordem desligada: o mesmo
      await prepararLoja(c, LOJA);
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: null }]);
      await preparo(c, async () => {
        await c.query("UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [p.modelo]);
      });
      recusaEnvio(await botao(c, p, PAY(p), null), p.modelo);
      recusaEnvio(await baixar(c, p, null), p.modelo);
    });
  });

  it("consequencia_reprovado_sem_exigidos (VIRADO na Task 6C, decisão do dono: card em Reprovado NÃO vai ao PCP): o Enviar à Explosão segue recusado pelo `reprovado_explosao` de sempre e, COM a 998700, o 1º envio ao PCP de um CAD já existente também é recusado (`card_reprovado_pcp`), antes dos obrigatórios; sem a 998700 (texto da 998000) ele passava sem conferir — o resto da conferência segue o que sempre foi (o card só volta ao kanban conferido: R8)", async () => {
    await tx(async (c) => {
      const id = await cenaEnvio(c, LOJA, { ncm: null, status: "reprovado" });
      const e = falha(await enviar(c, id));
      expect(e.msg).toMatch(/^reprovado_explosao: /);
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: null, status: "reprovado" }]);
      ok(await botao(c, p, PAY(p), null)); // texto da 998000, sem a 6C: o Reprovado não exigia campo e passava
      const [q] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: null, status: "reprovado" }]);
      await aplica(c, MIG6B); // a 998500 volta (a 6C só se aplica sobre ela: a guarda da migration exige o teto do arraste vivo)
      await aplica(c, MIG6C); // a 6C por cima: o mesmo gesto agora é recusado
      const r = falha(await botao(c, q, PAY(q), null));
      expect({ code: r.code, msg: r.msg }).toEqual({ code: "P0001", msg: `card_reprovado_pcp: ${q.modelo}` });
      expect(falha(await baixar(c, q, null)).msg).toBe(`card_reprovado_pcp: ${q.modelo}`);
    });
  });
});

// ═══════════════════════════ 8) fura_duas_pessoas: 2+ conexões, COMMIT real ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio — fura_duas_pessoas (conexões reais, COMMIT de verdade, cópia local) — D2", () => {
  it("a conferência lê o card SOB a chave do card (a do Salvar do Sheet): Sheet esvaziando o NCM × envio, nas duas ordens e nas 3 portas — nunca 'enviado com NCM vazio', sem 40P01; dois envios ao mesmo tempo passam os dois", async (ctx) => {
    const d = destinoDaCorrida();
    if (!d.ok) ctx.skip();
    const adm = await conecta();
    // OBRIG_ENVIO_VERMELHO=1 (SÓ para ver o teste vermelho com o texto de ANTES das 3 RPCs, depois do `_down`): não exige a migration viva
    const pronto = process.env.OBRIG_ENVIO_VERMELHO === "1" || ((await adm.query(VIVA_SQL)).rows[0].ok as boolean);
    if (!pronto) {
      await adm.end();
      ctx.skip(); // a migration não está aplicada DE VERDADE na cópia: só quem aplica é o dono / o executor, fora do teste
    }
    const rotulo = `T6CORRIDA ${Date.now().toString(36)}`;
    const u = randomUUID();
    const cards: string[] = [];
    let a: Client | null = null; // pessoa 1 (envia)
    let b: Client | null = null; // pessoa 2 (envia ao mesmo tempo)
    let s: Client | null = null; // o Sheet (grava como o dono: a chave do card + UPDATE do NCM)
    const COLS = "status_kanban, revenda_kanban_colunas, kanban_automatico, kanban_requisitos, obrig_colunas, obrig_exige_envio, modules";
    const cfgAntes = (await adm.query(`SELECT ${COLS} FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0];
    const permAntes = (await adm.query("SELECT campos FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T])).rows[0] ?? null;
    const guc = (on: boolean) => adm.query("SELECT set_config('app.kanban_chave', $1, false), set_config('app.kanban_sistema', $2, false)", [on ? "rpc" : "", on ? "teste" : ""]);
    const novoCard = async (ncm: string | null): Promise<string> => {
      const id = (
        await adm.query(
          "INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento, ncm) VALUES ($1, $2, 'interno', true, $3, $4) RETURNING id",
          [T, `${rotulo} card`, se, ncm],
        )
      ).rows[0].id as string;
      cards.push(id);
      return id;
    };
    const novoCad = async (card: string): Promise<string> => (await adm.query("INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id", [T, card])).rows[0].id as string;
    const estadoCard = async (id: string) => (await adm.query("SELECT enviado_cad, ncm FROM public.modelos WHERE id = $1", [id])).rows[0] as { enviado_cad: boolean; ncm: string | null };
    const tipoDaEspera = async (pid: number): Promise<string | null> => (await adm.query("SELECT locktype FROM pg_locks WHERE pid = $1 AND NOT granted LIMIT 1", [pid])).rows[0]?.locktype ?? null;
    const sheetSegura = async (card: string) => {
      await s!.query("BEGIN");
      await s!.query("SELECT pg_advisory_xact_lock(hashtext('cad:modelo_id:' || $1::text))", [card]);
      await s!.query("UPDATE public.modelos SET ncm = NULL WHERE id = $1", [card]);
    };
    try {
      // --- a cena (tudo COMMITADO e marcado) ---
      await adm.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [u, `${u}@t6corrida.teste`]);
      await adm.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')", [u, T, `${u}@t6corrida.teste`, `${rotulo} u`]);
      for (const pg of ["criacao_planejamento", "criacao_desenvolvimento", "producao_explosao"]) {
        await adm.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [u, T, pg]);
      }
      await adm.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
      await adm.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, ["ncm_preenchido"]]);
      await guc(true);
      await adm.query(
        `UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = '[]'::jsonb, kanban_automatico = false, kanban_requisitos = '{}'::jsonb,
                obrig_colunas = $3::jsonb, obrig_exige_envio = true, modules = coalesce(modules, '{}'::jsonb) || '{"criacao": true, "entrada_saida": true}'::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(FLUXO5.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify({ proprio: { ncm_preenchido: sc }, comprado: {} })],
      );
      await guc(false);
      a = await conecta();
      b = await conecta();
      s = await conecta();
      for (const x of [a, b, s]) await x.query("SET statement_timeout = '20s'");
      await entra(a, u);
      await entra(b, u);
      const pidA = await pidDe(a);
      const pidB = await pidDe(b);
      const pidS = await pidDe(s); // lido ANTES: a conexão ocupada enfileira consultas

      // --- ordem 1 (porta do envio): o Sheet esvaziou o NCM e AINDA NÃO commitou; a pessoa 1 envia e espera a CHAVE DO CARD; depois do COMMIT do Sheet o envio recusa ---
      const x1 = await novoCard(NCM1);
      await sheetSegura(x1);
      await a.query("BEGIN");
      const p1 = dispara(a, SQL_ENVIAR, [x1, null, null]);
      expect(await esperaBloqueio(adm, pidA), "o envio espera o Sheet").toBe(true);
      expect(await tipoDaEspera(pidA), "espera a trava advisory (a chave do card)").toBe("advisory");
      await s.query("COMMIT");
      const r1 = await p1;
      expect(r1.ok, "depois do COMMIT do Sheet o NCM está vazio: o envio recusa").toBe(false);
      if (!r1.ok) expect({ code: r1.code, msg: r1.msg }).toEqual({ code: "P0001", msg: `obrigatorios_faltando_envio: ${x1}=ncm_preenchido` });
      await a.query("ROLLBACK");
      expect(await estadoCard(x1)).toEqual({ enviado_cad: false, ncm: null });

      // --- ordem 2 (porta do envio): a pessoa 1 envia (card completo) e ainda não commitou; o Sheet pede a chave e espera; o envio commita e o Sheet (DEPOIS) esvazia ---
      const x2 = await novoCard(NCM1);
      await a.query("BEGIN");
      const r2 = await dispara(a, SQL_ENVIAR, [x2, null, null]);
      expect(r2.ok, "card completo envia").toBe(true);
      await s.query("BEGIN");
      const ps = dispara(s, "SELECT pg_advisory_xact_lock(hashtext('cad:modelo_id:' || $1::text))", [x2]);
      expect(await esperaBloqueio(adm, pidS), "o Sheet espera o envio").toBe(true);
      await a.query("COMMIT");
      expect((await ps).ok, "o Sheet passa depois do envio").toBe(true);
      await s.query("UPDATE public.modelos SET ncm = NULL WHERE id = $1", [x2]);
      await s.query("COMMIT");
      expect(await estadoCard(x2), "o envio saiu com NCM preenchido; o Sheet ficou DEPOIS").toEqual({ enviado_cad: true, ncm: null });

      // --- duas pessoas enviando o MESMO card ao mesmo tempo: a 2ª espera a chave, depois acha o CAD e segue o caminho idempotente; as duas passam, sem 40P01 ---
      const x3 = await novoCard(NCM1);
      await a.query("BEGIN");
      expect((await dispara(a, SQL_ENVIAR, [x3, null, null])).ok).toBe(true);
      await b.query("BEGIN");
      const pb = dispara(b, SQL_ENVIAR, [x3, null, null]);
      expect(await esperaBloqueio(adm, pidB), "o 2º envio espera o 1º").toBe(true);
      await a.query("COMMIT");
      const rb = await pb;
      expect(rb.ok, rb.ok ? "" : `${rb.code} ${rb.msg}`).toBe(true);
      await b.query("COMMIT");
      expect((await adm.query("SELECT count(*)::int AS n FROM public.cad WHERE modelo_id = $1", [x3])).rows[0].n, "um CAD só").toBe(1);

      // --- porta do salvar_explosao (1º envio) × Sheet ---
      const x4 = await novoCard(NCM1);
      const cad4 = await novoCad(x4);
      await sheetSegura(x4);
      await a.query("BEGIN");
      const p4 = dispara(a, SQL_SALVAR_ENVIAR, [cad4, "[]", "[]", "[]", null]);
      expect(await esperaBloqueio(adm, pidA), "salvar_explosao (_enviar) espera a chave do card").toBe(true);
      expect(await tipoDaEspera(pidA)).toBe("advisory");
      await s.query("COMMIT");
      const r4 = await p4;
      expect(r4.ok).toBe(false);
      if (!r4.ok) expect({ code: r4.code, msg: r4.msg }).toEqual({ code: "P0001", msg: `obrigatorios_faltando_envio: ${x4}=ncm_preenchido` });
      await a.query("ROLLBACK");
      expect((await adm.query("SELECT enviado_corte FROM public.cad WHERE id = $1", [cad4])).rows[0].enviado_corte).toBe(false);

      // --- porta do baixar_estoque_tecido_corte × Sheet ---
      const x5 = await novoCard(NCM1);
      const cad5 = await novoCad(x5);
      await sheetSegura(x5);
      await a.query("BEGIN");
      const p5 = dispara(a, SQL_BAIXAR, [cad5, null]);
      expect(await esperaBloqueio(adm, pidA), "baixar_estoque_tecido_corte espera a chave do card").toBe(true);
      expect(await tipoDaEspera(pidA)).toBe("advisory");
      await s.query("COMMIT");
      const r5 = await p5;
      expect(r5.ok).toBe(false);
      if (!r5.ok) expect({ code: r5.code, msg: r5.msg }).toEqual({ code: "P0001", msg: `obrigatorios_faltando_envio: ${x5}=ncm_preenchido` });
      await a.query("ROLLBACK");
      expect((await adm.query("SELECT enviado_corte FROM public.cad WHERE id = $1", [cad5])).rows[0].enviado_corte).toBe(false);
    } finally {
      const falhas: string[] = [];
      for (const x of [a, b, s]) {
        if (!x) continue;
        await x.query("ROLLBACK").catch(() => {});
        await x.end().catch(() => {});
      }
      const passo = async (nome: string, sql: string, p: unknown[] = []) => adm.query(sql, p as any[]).catch((e: Error) => falhas.push(`${nome}: ${e.message}`));
      await adm.query("SELECT set_config('request.jwt.claims', '', false)").catch(() => {});
      await passo("cad", "DELETE FROM public.cad WHERE modelo_id = ANY($1::uuid[])", [cards]);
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
  }, 90_000);
});

// ═══════════════════════════ 9) a migration, o _down e o _down_drop ═══════════════════════════
describe.skipIf(!RODA)("obrig-envio — migration, _down e _down_drop", () => {
  it("registro: os md5 de obrig-envio-dados.ts batem com o cabeçalho ACCEPTED-MD5 da migration e com o texto vivo (DEPOIS); o ANTES é o das 3 RPCs trocadas (o _down devolve exatamente ele)", async () => {
    const cab = ler(MIG).split("SET client_encoding")[0];
    for (const k of ["enviar", "salvar", "baixar"] as const) {
      expect(cab, `o cabeçalho cita o ANTES de ${k}`).toContain(M[k].antes);
      expect(cab, `o cabeçalho cita o DEPOIS de ${k}`).toContain(M[k].depois);
    }
    for (const k of ["faltas", "exigir", "conferir", "botao"] as const) expect(cab, `o cabeçalho cita o DEPOIS de ${k}`).toContain(M[k].depois);
    await tx(async (c) => {
      for (const k of ["enviar", "salvar", "baixar", "faltas", "exigir", "conferir", "botao"] as const) expect(await md5Vivo(c, M[k].sig), M[k].sig).toBe(M[k].depois);
      expect((await c.query("SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'salvar_explosao'")).rows[0].n, "uma assinatura só de salvar_explosao").toBe(1);
    });
  });

  it("migration_idempotente: reaplicar a migration (já viva) não muda nada (md5 igual) e as 3 RPCs trocadas só citam a conferência uma vez onde esperado", async () => {
    await tx(async (c) => {
      await aplica(c, MIG);
      for (const k of ["enviar", "salvar", "baixar", "faltas", "exigir", "conferir", "botao"] as const) expect(await md5Vivo(c, M[k].sig), M[k].sig).toBe(M[k].depois);
    });
  });

  it("down: devolve as 3 RPCs EXATAMENTE ao texto de ANTES (md5), as 4 novas FICAM (inertes), é idempotente (2x = no-op) e o botão segue funcionando como repasse; down_drop apaga as 4 e é idempotente", async () => {
    await tx(async (c) => {
      await aplica(c, DOWN);
      for (const k of ["enviar", "salvar", "baixar"] as const) expect(await md5Vivo(c, M[k].sig), `${M[k].sig} voltou ao ANTES`).toBe(M[k].antes);
      for (const k of ["faltas", "exigir", "conferir", "botao"] as const) expect(await existe(c, M[k].sig), `${M[k].sig} fica`).toBe(true);
      await aplica(c, DOWN);
      for (const k of ["enviar", "salvar", "baixar"] as const) expect(await md5Vivo(c, M[k].sig), `${M[k].sig} (2ª vez)`).toBe(M[k].antes);
      // sem a conferência, o botão só repassa a chamada: um produto completo e nunca enviado envia
      const [p] = await cenaExplosao(c, LOJA, [{ enviado: false, ncm: null }]);
      ok(await botao(c, p, PAY(p), null));
      await aplica(c, DROP);
      for (const k of ["faltas", "exigir", "conferir", "botao"] as const) expect(await existe(c, M[k].sig), `${M[k].sig} apagada`).toBe(false);
      await aplica(c, DROP);
      // a migration volta a aplicar do zero (ANTES → DEPOIS) e deixa tudo como estava
      await aplica(c, MIG);
      for (const k of ["enviar", "salvar", "baixar", "faltas", "exigir", "conferir", "botao"] as const) expect(await md5Vivo(c, M[k].sig), `${M[k].sig} (reaplicada)`).toBe(M[k].depois);
    });
  });

  it("down_drop_recusa_enquanto_alguem_cita: com a migration viva e outra função de public citando um helper, o _down_drop recusa (P0001) e nada é apagado", async () => {
    await tx(async (c) => {
      await c.query(`CREATE OR REPLACE FUNCTION public._itest_cita_envio() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN PERFORM public._obrig_faltas_envio(NULL, NULL); END $f$`);
      await expect(aplica(c, DROP)).rejects.toMatchObject({ code: "P0001" });
      expect(await existe(c, SIG_FALTAS)).toBe(true);
    });
  });

  it("harness_lifo: com a 998000 viva, `voltaBxeSePreciso` a desfaz ANTES da 700000 (salvar/baixar voltam ao texto de ANTES da 700000, o enviar ao de ANTES da 998000), `aplicaBxe` entrega a 700000 EXATA (a 998000 sai antes) e `dropObrigSePreciso` apaga as 4 funções novas; tudo repetível (no-op)", async () => {
    const sSalvar = "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)";
    const sBaixar = "public.baixar_estoque_tecido_corte(uuid,integer)";
    await tx(async (c) => {
      // 1) a volta da 700000 desfaz a 998000 primeiro (senão a guarda do _down da 700000 recusaria)
      await voltaBxeSePreciso(c);
      expect(await md5Vivo(c, sSalvar), "salvar_explosao = ANTES da 700000").toBe(MD5_700_ANTES[sSalvar]);
      expect(await md5Vivo(c, sBaixar), "baixar = ANTES da 700000").toBe(MD5_700_ANTES[sBaixar]);
      expect(await md5Vivo(c, SIG_ENVIAR), "enviar = ANTES da 998000").toBe(M.enviar.antes);
      await voltaBxeSePreciso(c); // 2ª vez = no-op
      expect(await md5Vivo(c, sSalvar)).toBe(MD5_700_ANTES[sSalvar]);
      // 2) `aplicaBxe` reaplica a 700000 (exata: DEPOIS dela, sem a 998000); a 998000 volta por cima; `aplicaBxe` de novo a tira (a 700000 EXATA)
      await aplicaBxe(c);
      expect(await md5Vivo(c, sSalvar), "700000 reaplicada").toBe(MD5_700_DEPOIS[sSalvar]);
      await aplica(c, MIG);
      expect(await md5Vivo(c, sSalvar), "998000 viva de novo").toBe(M.salvar.depois);
      await aplicaBxe(c);
      expect(await md5Vivo(c, sSalvar), "salvar_explosao = DEPOIS da 700000 (998000 fora)").toBe(MD5_700_DEPOIS[sSalvar]);
      expect(await md5Vivo(c, sBaixar), "baixar = DEPOIS da 700000").toBe(MD5_700_DEPOIS[sBaixar]);
      expect(await md5Vivo(c, SIG_ENVIAR), "enviar = ANTES da 998000").toBe(M.enviar.antes);
      // 3) a fila da trava desfaz a 998000 e apaga as 4 novas
      await aplica(c, MIG);
      await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "998000"));
      for (const k of ["faltas", "exigir", "conferir", "botao"] as const) expect(await existe(c, M[k].sig), `${M[k].sig} apagada pela fila`).toBe(false);
      expect(await md5Vivo(c, sSalvar)).toBe(MD5_700_DEPOIS[sSalvar]);
    });
  });
});

// ═══════════════════════════ 10) Task 6B (achado da revisão de segurança): o ENVIO julga a coluna mais adiantada ═══════════════════════════
// O portão do Enviar à Explosão (`_enviar_modelo_para_cad_core`) usa o gate do kanban: a coluna DERIVADA, já com o teto do card. A posição das portas de SALVAR é a GRAVADA (R6/D9). Card fixado à mão ANTES da coluna exigida
// (posição gravada antes dela, gate nela) passava o gate de etapa e a conferência do envio o julgava em `b`, onde nada é exigido: ia à Explosão com o NCM vazio. Para o ENVIO vale a mais adiantada das duas no fluxo do card.
/** Kanban LIGADO; `b` e `e` MANUAIS, `a`, `c` e `d` automáticas (requisito de entrada: a Ordem de Criação); NCM exigido a partir de `d` (automática): o card derivado para em `d`, e o fixado à mão em `b` tem a posição gravada antes dela. */
const LOJA_FIXADO_B: OpcoesLoja = {
  permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: sd }, fluxo: FLUXO5, exigeEnvio: true, kanbanAuto: true,
  requisitos: { desenho_tecnico: ["ordem_criacao_enviada"], em_modelagem: ["ordem_criacao_enviada"], em_pilotagem: ["ordem_criacao_enviada"] },
};
/** A etapa que libera o envio à Explosão (padrão `aprovado`): põe em `d`, a coluna do gate em que o card fixado em `b` cai. */
const etapaDoEnvio = (c: Client, etapa: string): Promise<unknown> =>
  preparo(c, async () => {
    await c.query("UPDATE public.tenant_config SET explosao_envio_status = $2 WHERE tenant_id = $1", [T, etapa]);
  });
const posicaoDe = async (c: Client, id: string): Promise<string | null> => (await um<{ p: string | null }>(c, "SELECT public._obrig_posicoes($1::uuid, ARRAY[$2::uuid]) ->> $2::text AS p", [T, id])).p;
const gateDe = async (c: Client, id: string): Promise<string | null> =>
  (await um<{ g: string | null }>(c, "SELECT public._kanban_status_gate($1::uuid, $2::uuid, (SELECT status_desenvolvimento FROM public.modelos WHERE id = $2::uuid)) AS g", [T, id])).g;

describe.skipIf(!RODA)("obrig-envio — Task 6B: o envio julga a mais adiantada entre a coluna gravada e o gate do kanban", () => {
  it("fura_fixado_antes_da_exigida_envia_explosao_recusa: fixado em b, NCM exigido a partir de d (automática), envio liberado a partir de d, NCM vazio → o gate deixa passar e a conferência recusa (obrigatorios_faltando_envio); nada enviado; com o NCM, envia", async () => {
    await tx(async (c) => {
      await com6B(c);
      const id = await cenaEnvio(c, LOJA_FIXADO_B, { status: sb, ncm: null });
      await etapaDoEnvio(c, sd);
      // as duas posições divergem de propósito: a das portas de SALVAR é a gravada (b: nada exigido), a do gate é a derivada com o teto (d)
      expect(await posicaoDe(c, id), "posição das portas de salvar = a coluna gravada").toBe(sb);
      expect(await gateDe(c, id), "o gate do kanban (o que o portão da etapa lê) = d, a coluna exigida").toBe(sd);
      const r = await enviar(c, id);
      recusaEnvio(r, id);
      expect(await enviadoCad(c, id), "nada foi enviado").toBe(false);
      // as 2 conferências do envio (a de agora e a por argumento, Obs. Técnicas diferente) seguem o mesmo critério
      await prepararLoja(c, { ...LOJA_FIXADO_B, exigeEnvio: false });
      recusaCampos(await enviar(c, id, "observação nova"), id);
      expect(await enviadoCad(c, id)).toBe(false);
      // sem Obs. nem Ficha novas e com o liga/desliga do envio desligado, nada é conferido: passa (o liga/desliga manda)
      await prepararLoja(c, LOJA_FIXADO_B);
      await preenche(c, id, NCM1);
      ok(await enviar(c, id));
      expect(await enviadoCad(c, id), "com o NCM preenchido o card vai à Explosão").toBe(true);
    });
  });

  it("fura_fixado_antes_da_exigida_primeiro_envio_pcp_recusa: o mesmo estado nas 3 chamadas do 1º envio para o PCP (botão, salvar_explosao com _enviar = true, baixar_estoque_tecido_corte): recusam com NCM vazio; com o NCM, enviam", async () => {
    await tx(async (c) => {
      await com6B(c);
      const [a, b, d, a2, b2, d2] = await cenaExplosao(c, LOJA_FIXADO_B, [
        { enviado: false, ncm: null, status: sb }, { enviado: false, ncm: null, status: sb }, { enviado: false, ncm: null, status: sb },
        { enviado: false, ncm: NCM1, status: sb }, { enviado: false, ncm: NCM1, status: sb }, { enviado: false, ncm: NCM1, status: sb },
      ]);
      await etapaDoEnvio(c, sd);
      expect(await posicaoDe(c, a.modelo), "posição gravada").toBe(sb);
      expect(await gateDe(c, a.modelo), "gate").toBe(sd);
      recusaEnvio(await botao(c, a, PAY_MUDOU(a), null), a.modelo);
      recusaEnvio(await salvar(c, b, PAY_MUDOU(b), true, null), b.modelo);
      recusaEnvio(await baixar(c, d, null), d.modelo);
      for (const p of [a, b, d]) expect((await cadDe(c, p)).enviado_corte, "segue não enviado").toBe(false);
      // controle: com o NCM preenchido as 3 passam
      ok(await botao(c, a2, PAY(a2), null));
      ok(await salvar(c, b2, PAY(b2), true, null));
      ok(await baixar(c, d2, null));
      for (const p of [a2, b2, d2]) expect((await cadDe(c, p)).enviado_corte, "enviado").toBe(true);
    });
  });

  it("fixado_antes_da_exigida_salvar_comum_segue_livre (a decisão R6/D9 não muda): o mesmo card fixado em b grava no núcleo do Sheet com o NCM vazio (posição gravada = b); só o envio exige", async () => {
    await tx(async (c) => {
      await com6B(c);
      const id = await cenaEnvio(c, LOJA_FIXADO_B, { status: sb, ncm: null });
      await etapaDoEnvio(c, sd);
      expect(await posicaoDe(c, id)).toBe(sb);
      expect(await gateDe(c, id)).toBe(sd);
      await salvarNucleo(c, id, { header: { semana: "S1" } });
      expect((await um<{ s: string | null }>(c, "SELECT semana AS s FROM public.modelos WHERE id = $1", [id])).s).toBe("S1");
      expect((await um<{ f: string[] }>(c, "SELECT public._obrig_faltas_envio($1::uuid, $2::uuid) AS f", [T, id])).f, "o ENVIO, esse sim, exige o NCM (a mais adiantada)").toEqual(["ncm_preenchido"]);
    });
  });

  it("fixado_depois_da_exigida_e_derivado_antes_nao_afrouxa: card fixado em e (depois de d), a derivação capada em d: vale a mais adiantada (e), NCM vazio recusa o envio; o card não fixado em d, também (posição = gate = d)", async () => {
    await tx(async (c) => {
      await com6B(c);
      const id = await cenaEnvio(c, LOJA_FIXADO_B, { status: se, ncm: null });
      await etapaDoEnvio(c, sd);
      expect(await posicaoDe(c, id), "fixado em e: a coluna gravada").toBe(se);
      recusaEnvio(await enviar(c, id), id);
      const livre = await criarCard(c, { status: sd, campos: { ncm: null } });
      expect(await posicaoDe(c, livre)).toBe(sd);
      recusaEnvio(await enviar(c, livre), livre);
    });
  });

  it("fixado_antes_da_exigida_envio_antes_da_etapa_continua_recusado: o envio só a partir de e (o padrão), o card fixado em b com derivada em d: com NCM vazio recusa o obrigatório (a mais adiantada = d, que exige), com NCM preenchido recusa a etapa; nada enviado nos dois", async () => {
    await tx(async (c) => {
      await com6B(c);
      const vazio = await cenaEnvio(c, LOJA_FIXADO_B, { status: sb, ncm: null });
      recusaEnvio(await enviar(c, vazio), vazio); // explosao_envio_status = aprovado (e): o obrigatório vem antes da etapa
      expect(await enviadoCad(c, vazio)).toBe(false);
      const cheio = await criarCard(c, { status: sb, campos: { ncm: "61091000" } });
      const r = await enviar(c, cheio);
      expect(r.ok).toBe(false);
      expect(falha(r).msg).toMatch(/precisa estar na etapa/);
      expect(await enviadoCad(c, cheio)).toBe(false);
    });
  });

  it("fixado_card_fora_do_kanban_segue_a_coluna_gravada (Ordem cancelada, intacto): sem Ordem de Criação o envio olha a coluna gravada; o card em e com NCM vazio recusa e o em b não é exigido", async () => {
    await tx(async (c) => {
      await com6B(c);
      const semOrdem = (id: string) => preparo(c, async () => { await c.query("UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [id]); });
      const id = await cenaEnvio(c, LOJA_FIXADO_B, { status: se, ncm: null });
      await semOrdem(id);
      expect(await posicaoDe(c, id), "fora do kanban: sem posição").toBeNull();
      recusaEnvio(await enviar(c, id), id);
      const fora = await criarCard(c, { status: sb, campos: { ncm: null } });
      await semOrdem(fora);
      expect((await um<{ f: string[] }>(c, "SELECT public._obrig_faltas_envio($1::uuid, $2::uuid) AS f", [T, fora])).f, "gravada = b: nada exigido").toEqual([]);
    });
  });
});
