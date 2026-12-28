/**
 * CQ do PCP (Deploy F, Tarefa 3) - Auditoria "Salvou / Confirmou / Reabriu CQ do PCP" (achado I3).
 *
 * Defeito antigo: `salvar_cq_pcp` e `reabrir_cq_pcp` escreviam a tabela e o gatilho de campo gravava "Criou producao_cq_pcp" / "Editou producao_cq_pcp"
 * com o jsonb cru (status, confirmado_por, ...) e SEM dizer qual foi a acao. Agora as 2 `_core` calam o gatilho SO desta tabela (`app.audit_silencio`, restaurado
 * no fim) e gravam UMA linha por acao com `_audit_acao` (critica = true):
 *   - verbo `salvou` (Salvar rascunho) e `editou` (Confirmar e Reabrir; nenhum verbo novo); entidade `CQ do PCP`; tabela `producao_cq_pcp`;
 *   - `registro_id` = o id do MODELO (a tabela e 1:1 por modelo; e isso que faz a Auditoria preencher `modelo_id` e o rotulo = REF);
 *   - descricao fixa e so ASCII: `Salvou CQ do PCP` / `Confirmou CQ do PCP` / `Reabriu CQ do PCP`;
 *   - dados so com o que mudou: `{status:{de,para}, linhas:{de,para}}`. No primeiro gravar o `de` e null. O rascunho nunca leva `status` (nunca muda o
 *     estado: a linha nasce `pendente`); Confirmar leva `status` sempre e `linhas` so se mudaram; Reabrir leva so `status`.
 * Salvar rascunho IDENTICO (mesmas linhas, linha ja existente) nao grava nada: `rev` fica, 0 linha na Auditoria.
 *
 * Cada `it` roda em `withTx` (BEGIN...ROLLBACK): nada fica gravado. A frente e aplicada DENTRO da transacao quando ainda nao esta viva (`aplicaCqPcp`).
 * Rodar UM arquivo por vez, com caminho literal:
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/cq-pcp-auditoria.test.ts --no-file-parallelism
 */
import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, ehBancoLocal, um, comoUsuario as comoUsuarioDb, semUsuario, USER_TESTE as SUPER, TENANT_TESTE as T } from "./db";
import { LINHA_OK, aplicaCqPcp, comoUsuario, md5Fn, palcoCqPcp, type PalcoCqPcp } from "./cq-pcp-helpers";
import { aplicaAudg, comoLogin, criaUsuario, setClaims, setHeaders, UID } from "./audg-helpers";

const RODA = hasDb && ehBancoLocal();
const T_MAX = 90_000;
const VER = UID(7301);
const CORE_SALVAR = "public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)";
const CORE_REABRIR = "public._reabrir_cq_pcp_core(uuid,uuid,integer)";
/** `_audit_exige_ator()` no texto "ligada" (690000): a gravacao critica pela chave de servico sem autor e recusada. */
const MD5_CHAVE_LIGADA = "fafd37b7ffdfbeccd2c04fb39a207c9a";

interface LinhaLog {
  id: string;
  verbo: string | null;
  acao: string;
  entidade: string;
  tabela: string;
  registro_id: string | null;
  modelo_id: string | null;
  rotulo: string | null;
  user_id: string | null;
  user_nome: string | null;
  origem: string | null;
  descricao: string | null;
  dados: any;
}

interface Cena {
  c: Client;
  p: PalcoCqPcp;
  /** salva como o `editor`; devolve o jsonb da RPC */
  salvar: (linhas: unknown, o?: { confirmar?: boolean; rev?: number | null }) => Promise<any>;
  reabrir: (rev: number | null) => Promise<any>;
  /** TODAS as linhas da Auditoria da tabela do CQ do PCP deste modelo (a ordem entre elas nao e conhecida: a txn tem um `created_at` so) */
  log: () => Promise<LinhaLog[]>;
  /** so as linhas que apareceram DEPOIS da ultima chamada desta funcao */
  novas: () => Promise<LinhaLog[]>;
  estado: () => Promise<{ status: string; rev: number; ctid: string; updated_at: string } | null>;
}

async function cena(fn: (x: Cena) => Promise<void>, palco: Parameters<typeof palcoCqPcp>[1] = {}): Promise<void> {
  await withTx(async (c) => {
    await aplicaCqPcp(c);
    const p = await palcoCqPcp(c, palco);
    const rpc = async (sql: string, params: unknown[]) => comoUsuario(c, p.editor, async () => (await c.query(sql, params)).rows[0].r);
    const log: Cena["log"] = async () =>
      (
        await c.query(
          `SELECT id, verbo, acao, entidade, tabela, registro_id, modelo_id, rotulo, user_id, user_nome, origem, descricao, dados
             FROM public.audit_log WHERE tabela = 'producao_cq_pcp' AND modelo_id = $1 ORDER BY descricao, id`,
          [p.modeloId],
        )
      ).rows;
    const vistos = new Set<string>((await log()).map((l) => l.id));
    const novas: Cena["novas"] = async () => {
      const novas = (await log()).filter((l) => !vistos.has(l.id));
      for (const l of novas) vistos.add(l.id);
      return novas;
    };
    await fn({
      c,
      p,
      salvar: (linhas, o = {}) => rpc("SELECT public.salvar_cq_pcp($1, $2::jsonb, $3, $4) AS r", [p.modeloId, JSON.stringify(linhas), o.confirmar ?? false, o.rev ?? null]),
      reabrir: (rev) => rpc("SELECT public.reabrir_cq_pcp($1, $2) AS r", [p.modeloId, rev]),
      log,
      novas,
      estado: async () =>
        (await c.query("SELECT status, rev, ctid::text AS ctid, updated_at::text AS updated_at FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId])).rows[0] ?? null,
    });
  });
}

const rotuloDoModelo = async (c: Client, modeloId: string) =>
  (await um<{ r: string }>(c, "SELECT coalesce(nullif(ref, ''), nome) AS r FROM public.modelos WHERE id = $1", [modeloId])).r;

describe.skipIf(!RODA)("cq-pcp-auditoria (I3): uma linha por acao, com autor e medidas de/para", () => {
  it(
    "confirmar_no_primeiro_gravar: 1 linha, verbo 'editou', 'Confirmou CQ do PCP', autor = editor, modelo_id e rotulo do modelo, status de null para confirmado, linhas = as medidas",
    () =>
      cena(async ({ c, p, salvar, novas }) => {
        const r = await salvar([LINHA_OK], { confirmar: true });
        const l = await novas();
        expect(l).toHaveLength(1);
        expect(l[0]).toMatchObject({
          verbo: "editou",
          acao: "editar",
          entidade: "CQ do PCP",
          tabela: "producao_cq_pcp",
          descricao: "Confirmou CQ do PCP",
          registro_id: p.modeloId,
          modelo_id: p.modeloId,
          user_id: p.editor,
          user_nome: "cq editor",
          origem: "pessoa",
        });
        expect(l[0].rotulo).toBe(await rotuloDoModelo(c, p.modeloId));
        expect(l[0].dados).toEqual({ status: { de: null, para: "confirmado" }, linhas: { de: null, para: [LINHA_OK] } });
        expect(r.linhas).toEqual([LINHA_OK]);
      }),
    T_MAX,
  );

  it(
    "salvar_rascunho: o 2o Salvar tem 1 linha, verbo 'salvou', 'Salvou CQ do PCP', linhas de antes e de depois, sem status",
    () =>
      cena(async ({ p, salvar, novas }) => {
        const r1 = await salvar([LINHA_OK]);
        await novas();
        const depois = [{ ...LINHA_OK, medidas: [{ tam: "38", cm: 93 }] }];
        const r2 = await salvar(depois, { rev: r1.rev });
        const l = await novas();
        expect(l).toHaveLength(1);
        expect(l[0]).toMatchObject({ verbo: "salvou", acao: "editar", entidade: "CQ do PCP", tabela: "producao_cq_pcp", descricao: "Salvou CQ do PCP", registro_id: p.modeloId, modelo_id: p.modeloId, user_id: p.editor });
        expect(l[0].dados).toEqual({ linhas: { de: r1.linhas, para: r2.linhas } });
        expect(l[0].dados).not.toHaveProperty("status");
        expect(r2.linhas).toEqual(depois);
      }),
    T_MAX,
  );

  it(
    "rascunho_no_primeiro_gravar: 'Salvou CQ do PCP' com linhas de null para as medidas, SEM status (o rascunho nao muda o estado)",
    () =>
      cena(async ({ salvar, novas }) => {
        const r = await salvar([LINHA_OK]);
        const l = await novas();
        expect(l).toHaveLength(1);
        expect(l[0]).toMatchObject({ verbo: "salvou", descricao: "Salvou CQ do PCP" });
        expect(l[0].dados).toEqual({ linhas: { de: null, para: r.linhas } });
      }),
    T_MAX,
  );

  it(
    "confirmar_depois_de_salvar: 'Confirmou CQ do PCP' com status de pendente para confirmado; linhas iguais ao rascunho NAO entram; linhas mudadas entram",
    () =>
      cena(async ({ p, salvar, novas }) => {
        const r1 = await salvar([LINHA_OK]);
        await novas();
        const r2 = await salvar([LINHA_OK], { confirmar: true, rev: r1.rev });
        const l = await novas();
        expect(l).toHaveLength(1);
        expect(l[0]).toMatchObject({ verbo: "editou", descricao: "Confirmou CQ do PCP", registro_id: p.modeloId, user_id: p.editor });
        expect(l[0].dados).toEqual({ status: { de: "pendente", para: "confirmado" } });
        expect(r2.status).toBe("confirmado");
      }),
    T_MAX,
  );

  it(
    "confirmar_com_linhas_mudadas: status e linhas (de/para) na mesma linha",
    () =>
      cena(async ({ salvar, novas }) => {
        const r1 = await salvar([LINHA_OK]);
        await novas();
        const mudada = [{ ...LINHA_OK, medidas: [{ tam: "38", cm: 94 }] }];
        const r2 = await salvar(mudada, { confirmar: true, rev: r1.rev });
        const l = await novas();
        expect(l).toHaveLength(1);
        expect(l[0].dados).toEqual({ status: { de: "pendente", para: "confirmado" }, linhas: { de: r1.linhas, para: r2.linhas } });
      }),
    T_MAX,
  );

  it(
    "reabrir: verbo 'editou', 'Reabriu CQ do PCP', status de confirmado para pendente, sem linhas",
    () =>
      cena(async ({ p, salvar, reabrir, novas }) => {
        const r1 = await salvar([LINHA_OK], { confirmar: true });
        await novas();
        const r2 = await reabrir(r1.rev);
        const l = await novas();
        expect(l).toHaveLength(1);
        expect(l[0]).toMatchObject({
          verbo: "editou",
          acao: "editar",
          entidade: "CQ do PCP",
          tabela: "producao_cq_pcp",
          descricao: "Reabriu CQ do PCP",
          registro_id: p.modeloId,
          modelo_id: p.modeloId,
          user_id: p.editor,
          user_nome: "cq editor",
        });
        expect(l[0].dados).toEqual({ status: { de: "confirmado", para: "pendente" } });
        expect(l[0].dados).not.toHaveProperty("linhas");
        expect(r2.status).toBe("pendente");
      }),
    T_MAX,
  );

  it(
    "uma_linha_por_acao: 5 acoes (rascunho, confirmar, reabrir, rascunho, confirmar) = 5 linhas; nenhuma 'Criou' nem 'Editou' nem 'Excluiu producao_cq_pcp'",
    () =>
      cena(async ({ salvar, reabrir, log }) => {
        const a = await salvar([LINHA_OK]);
        const b = await salvar([LINHA_OK], { confirmar: true, rev: a.rev });
        const d = await reabrir(b.rev);
        const e = await salvar([{ ...LINHA_OK, medidas: [{ tam: "38", cm: 91 }] }], { rev: d.rev });
        await salvar([{ ...LINHA_OK, medidas: [{ tam: "38", cm: 91 }] }], { confirmar: true, rev: e.rev });
        const todas = await log();
        expect(todas.map((l) => l.descricao).sort()).toEqual(["Confirmou CQ do PCP", "Confirmou CQ do PCP", "Reabriu CQ do PCP", "Salvou CQ do PCP", "Salvou CQ do PCP"]);
        for (const l of todas) {
          expect(l.descricao).not.toMatch(/producao_cq_pcp/);
          expect(l.entidade).toBe("CQ do PCP");
          expect(["salvou", "editou"]).toContain(l.verbo);
        }
      }),
    T_MAX,
  );

  it(
    "rascunho_identico_nao_grava: o 2o Salvar igual devolve o mesmo rev, a linha nao e reescrita e a Auditoria nao ganha nada; Confirmar igual ao rascunho GRAVA",
    () =>
      cena(async ({ salvar, novas, estado }) => {
        const r1 = await salvar([LINHA_OK]);
        await novas();
        const e1 = await estado();
        const r2 = await salvar([LINHA_OK], { rev: r1.rev });
        expect(r2.rev).toBe(r1.rev);
        expect(r2.status).toBe("pendente");
        expect(r2.linhas).toEqual(r1.linhas);
        expect(r2.id).toBe(r1.id);
        expect(await novas()).toHaveLength(0);
        const e2 = await estado();
        expect(e2).toEqual(e1); // `ctid` igual = nenhum UPDATE (a txn do teste tem um `now()` so, entao `updated_at` sozinho nao provaria nada)
        // texto DIFERENTE que fica igual depois de normalizar (o tamanho "38\t" vira "38") tambem e identico
        const r3 = await salvar([{ ...LINHA_OK, medidas: [{ tam: "38\t", cm: 92.5 }] }], { rev: r2.rev });
        expect(r3.rev).toBe(r1.rev);
        expect(await novas()).toHaveLength(0);
        // confirmar com as mesmas linhas muda o estado: grava
        const r4 = await salvar([LINHA_OK], { confirmar: true, rev: r3.rev });
        expect(r4.rev).toBe(r1.rev + 1);
        expect(await novas()).toHaveLength(1);
      }),
    T_MAX,
  );

  it(
    "rascunho_identico_com_rev_velho: o Salvar igual, mas com o rev de outra pessoa, ainda da P0409 (o atalho nao esconde o conflito)",
    () =>
      cena(async ({ salvar, novas }) => {
        const r1 = await salvar([LINHA_OK]);
        const r2 = await salvar([{ ...LINHA_OK, medidas: [{ tam: "38", cm: 93 }] }], { rev: r1.rev });
        await novas();
        await expect(salvar([{ ...LINHA_OK, medidas: [{ tam: "38", cm: 93 }] }], { rev: r1.rev })).rejects.toMatchObject({ code: "P0409" });
        expect(r2.rev).toBe(r1.rev + 1);
        expect(await novas()).toHaveLength(0);
      }),
    T_MAX,
  );

  it(
    "recusa_nao_audita: salvar com linhas invalidas, com o rev errado ou com a Expedicao pendente nao deixa nenhuma linha na Auditoria",
    () =>
      cena(async ({ salvar, novas }) => {
        await expect(salvar([{}])).rejects.toMatchObject({ code: "P0001" });
        await expect(salvar([LINHA_OK], { rev: 7 })).rejects.toMatchObject({ code: "P0409" });
        expect(await novas()).toHaveLength(0);
      }),
    T_MAX,
  );

  it(
    "recusa_nao_audita_expedicao: com a Expedicao pendente o Salvar recusa e a Auditoria fica vazia",
    () =>
      cena(
        async ({ salvar, novas }) => {
          await expect(salvar([LINHA_OK])).rejects.toMatchObject({ code: "P0001", message: "cq_pcp_expedicao_pendente" });
          expect(await novas()).toHaveLength(0);
        },
        { expedicao: "pendente" },
      ),
    T_MAX,
  );

  it(
    "area_e_mascara: a tabela e da area 'pcp_servicos'; quem NAO ve custo le dados.linhas com os cm visiveis (a 999910)",
    () =>
      cena(async ({ c, p, salvar, reabrir, log }) => {
        expect((await um<{ a: string }>(c, "SELECT public._auditoria_area('producao_cq_pcp') AS a")).a).toBe("pcp_servicos");
        const r1 = await salvar([LINHA_OK, { chave: "m-gola", rotulo: "GOLA", manual: true, medidas: [{ tam: "38", cm: 10.5 }] }], { confirmar: true });
        await reabrir(r1.rev);
        // so a permissao `auditoria` (concedida como o super admin, a unica forma de a chave entrar): nao e admin e nao ve custo
        await criaUsuario(c, VER, T, "Vera Leitora");
        await comoUsuarioDb(c, SUPER);
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', true, false)`, [VER, T]);
        await semUsuario(c);
        await comoLogin(c, VER);
        let linhas: any[];
        let mascarado: unknown;
        try {
          const r = await c.query(`SELECT public.auditoria_listar($1::jsonb, NULL, 200) AS j`, [JSON.stringify({ modelo_id: p.modeloId })]);
          mascarado = r.rows[0].j.mascarado;
          linhas = (r.rows[0].j.grupos as any[]).flatMap((g) => g.linhas);
        } finally {
          await semUsuario(c);
        }
        expect(mascarado, "quem nao ve custo recebe a Auditoria MASCARADA (e ainda assim le os cm)").toBe(true);
        const cru = await log();
        expect(cru).toHaveLength(2);
        const conf = linhas.find((l) => l.descricao === "Confirmou CQ do PCP");
        const reab = linhas.find((l) => l.descricao === "Reabriu CQ do PCP");
        expect(conf, "a linha do Confirmar chega a quem so ve a Auditoria").toBeDefined();
        expect(reab).toBeDefined();
        // as medidas (cm) NAO sao custo: chegam inteiras, sem `oculto`
        expect(conf.dados.linhas.para).toEqual(r1.linhas);
        expect(conf.dados.linhas.para[0].medidas[0].cm).toBe(92.5);
        expect(conf.dados.status).toEqual({ de: null, para: "confirmado" });
        expect(JSON.stringify(conf.dados)).not.toContain("oculto");
        expect(reab.dados).toEqual({ status: { de: "confirmado", para: "pendente" } });
      }),
    T_MAX,
  );

  it(
    "silencio_restaurado: depois da RPC o app.audit_silencio volta ao valor de antes (vazio ou nao); o DELETE em cascata do modelo ainda gera a linha do gatilho de campo",
    () =>
      cena(async ({ c, p, salvar, reabrir, log }) => {
        const silencio = async () => (await um<{ v: string | null }>(c, "SELECT coalesce(current_setting('app.audit_silencio', true), '') AS v")).v;
        // 1) sem nada antes
        await c.query("SELECT set_config('app.audit_silencio', '', true)");
        const r1 = await salvar([LINHA_OK]);
        expect(await silencio()).toBe("");
        // 2) com OUTRA tabela calada antes: continua so ela
        await c.query("SELECT set_config('app.audit_silencio', 'outra_tabela', true)");
        const r2 = await salvar([LINHA_OK], { confirmar: true, rev: r1.rev });
        expect(await silencio()).toBe("outra_tabela");
        await reabrir(r2.rev);
        expect(await silencio()).toBe("outra_tabela");
        await c.query("SELECT set_config('app.audit_silencio', '', true)");
        // as 3 acoes deixaram so as 3 linhas nomeadas (o gatilho de campo ficou calado durante a escrita)
        expect((await log()).map((l) => l.descricao).sort()).toEqual(["Confirmou CQ do PCP", "Reabriu CQ do PCP", "Salvou CQ do PCP"]);
        // 3) fora das RPCs o gatilho de campo segue ligado: apagar o modelo apaga o CQ do PCP em cascata e isso deixa a linha de exclusao
        await c.query("DELETE FROM public.controle_qualidade WHERE cad_id = $1", [p.cadId]);
        await c.query("DELETE FROM public.cad WHERE id = $1", [p.cadId]);
        await c.query("DELETE FROM public.modelos WHERE id = $1", [p.modeloId]);
        const exclusoes = (
          await c.query("SELECT descricao, verbo, acao FROM public.audit_log WHERE tabela = 'producao_cq_pcp' AND acao = 'excluir' AND modelo_id = $1", [p.modeloId])
        ).rows;
        expect(exclusoes).toHaveLength(1);
        expect(exclusoes[0].descricao).toMatch(/^Excluiu producao_cq_pcp/);
      }),
    T_MAX,
  );

  it(
    "filtro_aceita: a Auditoria lida com o filtro de acao 'editou' e 'salvou' devolve as linhas do CQ do PCP (nenhum verbo fora da lista fechada); a area 'pcp_servicos' tambem",
    () =>
      cena(async ({ c, p, salvar, reabrir }) => {
        const r1 = await salvar([LINHA_OK]);
        const r2 = await salvar([LINHA_OK], { confirmar: true, rev: r1.rev });
        await reabrir(r2.rev);
        await comoLogin(c, SUPER);
        const listar = async (f: Record<string, unknown>): Promise<string[]> => {
          const r = await c.query(`SELECT public.auditoria_listar($1::jsonb, NULL, 200) AS j`, [JSON.stringify({ modelo_id: p.modeloId, ...f })]);
          return (r.rows[0].j.grupos as any[]).flatMap((g) => g.linhas).filter((l: any) => l.tabela === "producao_cq_pcp").map((l: any) => l.descricao).sort();
        };
        try {
          expect(await listar({ verbos: ["salvou"] })).toEqual(["Salvou CQ do PCP"]);
          expect(await listar({ verbos: ["editou"] })).toEqual(["Confirmou CQ do PCP", "Reabriu CQ do PCP"]);
          expect(await listar({ verbos: ["salvou", "editou"] })).toEqual(["Confirmou CQ do PCP", "Reabriu CQ do PCP", "Salvou CQ do PCP"]);
          expect(await listar({ areas: ["pcp_servicos"] })).toEqual(["Confirmou CQ do PCP", "Reabriu CQ do PCP", "Salvou CQ do PCP"]);
        } finally {
          await semUsuario(c);
        }
      }),
    T_MAX,
  );

  it(
    "critica: o texto das 2 _core chama _audit_acao UMA vez, com o ultimo argumento true",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        for (const sig of [CORE_SALVAR, CORE_REABRIR]) {
          const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
          const chamadas = [...def.matchAll(/PERFORM public\._audit_acao\(([\s\S]*?)\);/g)];
          expect(chamadas, sig).toHaveLength(1);
          expect(chamadas[0][1].trim(), sig).toMatch(/,\s*true$/);
          expect(def, sig).toContain("'CQ do PCP'");
          expect(def, sig).toContain("'producao_cq_pcp'");
        }
      }),
    T_MAX,
  );

  it(
    "critica_recusa_sem_autor: com a chave de autor obrigatorio ligada, a chave de servico SEM cabecalho nao grava (auditoria_sem_autor) nem em salvar nem em reabrir; o estado fica como estava",
    () =>
      cena(async ({ c, p, salvar, estado, novas }) => {
        // a chave de autor obrigatorio (no ar desde o 65o): so aplica se a copia nao a tem ligada
        if ((await md5Fn(c, "public._audit_exige_ator()")) !== MD5_CHAVE_LIGADA) await aplicaAudg(c, "690000");
        expect(await md5Fn(c, "public._audit_exige_ator()")).toBe(MD5_CHAVE_LIGADA);
        // salvar: a RPC nao e chamavel pela chave de servico sem JWT de pessoa; o `_core` e (e e ele quem audita)
        const direto = async (sql: string, params: unknown[]) => {
          await c.query("SAVEPOINT cq_crit");
          await setClaims(c, { role: "service_role" });
          try {
            return { ok: (await c.query(sql, params)).rows[0].r, erro: null as null | { code: string; message: string } };
          } catch (e: any) {
            await c.query("ROLLBACK TO SAVEPOINT cq_crit");
            return { ok: null, erro: { code: e.code, message: String(e.message) } };
          } finally {
            await setClaims(c, null);
            await c.query("RELEASE SAVEPOINT cq_crit");
          }
        };
        const s = await direto("SELECT public._salvar_cq_pcp_core($1, $2, $3::jsonb, false, NULL) AS r", [T, p.modeloId, JSON.stringify([LINHA_OK])]);
        expect(s.erro).toEqual({ code: "P0001", message: "auditoria_sem_autor: producao_cq_pcp" });
        expect(await estado()).toBeNull();
        expect(await novas()).toHaveLength(0);
        // com um ator conhecido a mesma chamada passa e deixa a linha com o nome dele
        await setClaims(c, { role: "service_role" });
        await setHeaders(c, { "x-sistrama-ator": p.editor });
        const ok = (await c.query("SELECT public._salvar_cq_pcp_core($1, $2, $3::jsonb, true, NULL) AS r", [T, p.modeloId, JSON.stringify([LINHA_OK])])).rows[0].r;
        await setHeaders(c, null);
        await setClaims(c, null);
        expect(ok.status).toBe("confirmado");
        const l = await novas();
        expect(l).toHaveLength(1);
        expect(l[0]).toMatchObject({ descricao: "Confirmou CQ do PCP", user_id: p.editor, user_nome: "cq editor" });
        // reabrir sem autor: nada muda
        const r = await direto("SELECT public._reabrir_cq_pcp_core($1, $2, $3) AS r", [T, p.modeloId, ok.rev]);
        expect(r.erro).toEqual({ code: "P0001", message: "auditoria_sem_autor: producao_cq_pcp" });
        expect(await estado()).toMatchObject({ status: "confirmado", rev: ok.rev });
        expect(await novas()).toHaveLength(0);
      }),
    T_MAX,
  );
});
