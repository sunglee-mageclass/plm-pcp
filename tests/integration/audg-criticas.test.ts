/**
 * Auditoria global — Task 2 (Deploy B), RF-5: a falha da auditoria NÃO é engolida quando a ação é CRÍTICA (D5) e NÃO derruba a gravação comum; e a chave do autor obrigatório (690000).
 * Como a falha é provocada: um CHECK temporário (NOT VALID, na txn do teste) em `audit_log` que recusa a linha daquela tabela/verbo — o INSERT do gravador falha de verdade e o bloco EXCEPTION decide.
 *   • COMUM: a gravação do negócio passa; a falha vai para `audit_falhas` (tabela, operação, sqlstate, mensagem, autor, loja); a linha de auditoria não existe.
 *   • CRÍTICA (tabelas de acesso/estoque; parcela paga/desfeita; fechar/reabrir custo, preço e lacrado): a gravação do negócio é RECUSADA (`auditoria_obrigatoria: <tabela>`, P0001, ASCII) e nada muda.
 *   • As duas tabelas quebradas ao mesmo tempo: a comum passa (sem registrar a falha), a crítica continua bloqueando — o erro do `audit_falhas` não esconde nem troca o da crítica.
 *   • 690000: com a chave ligada, escrita crítica pela chave de serviço SEM cabeçalho recusa (`auditoria_sem_autor`); com cabeçalho, sem claims ou comum, passa. Nasce DESLIGADA (610000) e só entra depois do site.
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local; as migrations entram dentro da txn (`aplicaAudg`). Enquanto os arquivos não existem a bateria roda contra o banco SEM elas.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { hasDb, withTx, um, ehBancoLocal, TENANT_TESTE as T } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { ROOT, AUDG_ARQUIVOS, AUDG_REG, SIG, aplicaAudg, voltaAudgSePreciso, zeraTravas, UID, criaUsuario, comoServico, comoLogin, semClaims, erroDe, tentaSql, lerArquivo } from "./audg-helpers";
import { CHAVE_FECHAR_LACRADO, aplicaLacrado } from "./lacrado-helpers";
import { TABELAS_CRITICAS_SEMPRE } from "../fixtures/audit-verbo-casos";

const RODA = hasDb && ehBancoLocal();
const MIG690 = AUDG_ARQUIVOS["690000"];
const temBase = () => existsSync(ROOT + AUDG_ARQUIVOS["610000"].mig) && existsSync(ROOT + AUDG_ARQUIVOS["620000"].mig);
const tem690 = () => existsSync(ROOT + MIG690.mig);

const UA = UID(1);
const UB = UID(2);
const SV = UID(90);
const CARD = UID(800);

async function aplica(c: Client): Promise<void> {
  if (!temBase()) return;
  await aplicaAudg(c, "620000", { pular600: true });
  await zeraTravas(c);
}
async function semeia(c: Client): Promise<void> {
  await semClaims(c);
  await criaUsuario(c, UA, T, "Pessoa AUDG A");
  await criaUsuario(c, UB, T, "Pessoa AUDG B");
}
async function cardNovo(c: Client, id = CARD): Promise<string> {
  await semClaims(c);
  await c.query(`INSERT INTO public.modelos (id, tenant_id, nome, origem, status_planejamento) VALUES ($1, $2, 'AUDG crítica', 'interno', 'planejado')`, [id, T]);
  return id;
}
const forca = (c: Client, tabela: "audit_log" | "audit_falhas", cond: string) =>
  c.query(`ALTER TABLE public.${tabela} ADD CONSTRAINT audg_forca_${tabela} CHECK (${cond}) NOT VALID`);
const nLinhas = async (c: Client, tabela: string, rid: string | null = null): Promise<number> =>
  (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.audit_log WHERE tabela = $1 AND ($2::uuid IS NULL OR registro_id = $2)`, [tabela, rid])).n;
const nFalhas = async (c: Client): Promise<number> => (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.audit_falhas`)).n;
const INS_PERM = `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'dashboard_colecao', true, false)`;
const nPerm = async (c: Client): Promise<number> =>
  (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.user_permissions WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UB])).n;

/** Troca (só nesta txn) UMA das 3 funções auxiliares por uma que dá erro: a falha vem ANTES do INSERT, antes de o verbo/autor existirem (I1 da revisão). */
const QUEBRA = {
  autor: `CREATE OR REPLACE FUNCTION public._audit_autor(OUT user_id uuid, OUT nome text, OUT origem text, OUT motivo text, OUT salvar_id uuid) RETURNS record LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ BEGIN RAISE EXCEPTION 'audg_quebrada_autor'; END $$`,
  verbo: `CREATE OR REPLACE FUNCTION public._audit_verbo(_tabela text, _op text, _dados jsonb) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $$ BEGIN RAISE EXCEPTION 'audg_quebrada_verbo'; END $$`,
  critica: `CREATE OR REPLACE FUNCTION public._audit_critica(_tabela text, _verbo text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $$ BEGIN RAISE EXCEPTION 'audg_quebrada_critica'; END $$`,
} as const;
/** Parcela a pagar nova da loja de teste (como postgres, sem claims); devolve o id. */
async function parcelaNova(c: Client, status = "a_pagar"): Promise<string> {
  await semClaims(c);
  return (await um<{ id: string }>(c, `INSERT INTO public.parcelas (tenant_id, tipo_oc, numero_parcela, valor, data_vencimento, status) VALUES ($1, 'tecido', 1, 100, current_date, $2) RETURNING id`, [T, status])).id;
}
const statusParcela = async (c: Client, id: string): Promise<string | null> =>
  (await c.query(`SELECT status FROM public.parcelas WHERE id = $1`, [id])).rows[0]?.status ?? null;
const campoCard = async (c: Client, campo: string, id = CARD): Promise<unknown> =>
  (await c.query(`SELECT ${campo} AS v FROM public.modelos WHERE id = $1`, [id])).rows[0]?.v ?? null;
const PAGAR = `UPDATE public.parcelas SET status = 'pago', data_pagamento = current_date WHERE id = $1`;
/** Fecha (ou recarimba) custo/preço pelo SQL direto: o CHECK exige o par `<campo>_por_nome` junto; só vale sem login de cliente (current_user postgres). */
const FECHA = (campo: string, data: string) => `UPDATE public.modelos SET ${campo} = '${data}', ${campo.replace(/_em$/, "_por_nome")} = 'Fechador AUDG' WHERE id = $1`;

describe.skipIf(!RODA)("auditoria global — falha crítica × comum (RF-5) e chave do autor (690000)", () => {
  describe("falha de auditoria (fn_audit)", () => {
    it("COMUM: o UPDATE do negócio passa, a linha de auditoria não existe e a falha fica em audit_falhas (tabela, operação, sqlstate, mensagem, autor, loja)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await cardNovo(c);
        await comoServico(c, { ator: UA });
        const antes = await nLinhas(c, "modelos", CARD);
        await forca(c, "audit_log", "tabela <> 'modelos'");
        expect(await tentaSql(c, `UPDATE public.modelos SET nome = 'Novo nome' WHERE id = $1`, [CARD])).toBeNull();
        expect((await um<{ nome: string }>(c, `SELECT nome FROM public.modelos WHERE id = $1`, [CARD])).nome).toBe("Novo nome");
        expect(await nLinhas(c, "modelos", CARD)).toBe(antes);
        const f = await c.query(`SELECT tabela, operacao, sqlstate, mensagem, user_id, tenant_id FROM public.audit_falhas`);
        expect(f.rows).toHaveLength(1);
        expect(f.rows[0]).toMatchObject({ tabela: "modelos", operacao: "UPDATE", sqlstate: "23514", user_id: UA, tenant_id: T });
        expect(f.rows[0].mensagem).toContain("audg_forca_audit_log");
      });
    });

    it("COMUM: INSERT e DELETE também passam (falha por operação, uma linha em audit_falhas cada)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UA });
        await forca(c, "audit_log", "tabela <> 'modelos'");
        await cardNovo(c);
        await comoServico(c, { ator: UA });
        await c.query(`DELETE FROM public.modelos WHERE id = $1`, [CARD]);
        expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.modelos WHERE id = $1`, [CARD])).n).toBe(0);
        const ops = (await c.query(`SELECT operacao FROM public.audit_falhas ORDER BY operacao`)).rows.map((r) => r.operacao);
        expect(ops).toEqual(["DELETE", "INSERT"]);
      });
    });

    it("CRÍTICA por tabela: gravar em user_permissions é RECUSADO com auditoria_obrigatoria (P0001, ASCII) e NADA muda; sem a falha, a mesma gravação passa", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UA });
        await forca(c, "audit_log", "tabela <> 'user_permissions'");
        const e = await erroDe(c, INS_PERM, [UB, T]);
        expect(e.code).toBe("P0001");
        expect(e.message).toBe("auditoria_obrigatoria: user_permissions");
        expect(e.message).toMatch(/^[\x20-\x7e]+$/);
        expect(await nPerm(c)).toBe(0);
        await c.query("ALTER TABLE public.audit_log DROP CONSTRAINT audg_forca_audit_log");
        expect(await tentaSql(c, INS_PERM, [UB, T])).toBeNull();
        expect(await nPerm(c)).toBe(1);
      });
    });

    it("CRÍTICA também no UPDATE e no DELETE da tabela crítica (a regra é da tabela, qualquer operação)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UA });
        await c.query(INS_PERM, [UB, T]);
        await forca(c, "audit_log", "tabela <> 'user_permissions'");
        const u = await erroDe(c, `UPDATE public.user_permissions SET pode_editar = true WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UB]);
        expect(u.message).toBe("auditoria_obrigatoria: user_permissions");
        const d = await erroDe(c, `DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UB]);
        expect(d.message).toBe("auditoria_obrigatoria: user_permissions");
        expect((await um<{ e: boolean }>(c, `SELECT pode_editar AS e FROM public.user_permissions WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UB])).e).toBe(false);
      });
    });

    it("CRÍTICA por verbo: fechar_lacrado (modelos + verbo fechou_lacrado) é recusado e o card NÃO fecha; editar o nome do MESMO card (comum) com a mesma falha passa e vai para audit_falhas", async () => {
      await withTx(async (c) => {
        await aplicaLacrado(c, "470000");
        await zeraTravas(c);
        await aplica(c);
        await semClaims(c);
        const U = UID(40);
        await criaUsuario(c, U, T, "Lacrador AUDG");
        for (const pagina of ["criacao_planejamento", CHAVE_FECHAR_LACRADO]) {
          await c.query(
            `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true) ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver = true, pode_editar = true`,
            [U, T, pagina],
          );
        }
        await cardNovo(c);
        await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{"P":10,"M":20}', 30)`, [CARD]);
        const rev = (await um<{ rev: number }>(c, `SELECT rev FROM public.modelos WHERE id = $1`, [CARD])).rev;
        await forca(c, "audit_log", "tabela <> 'modelos'"); // toda linha do card falha: quem decide é o VERBO (fechou_lacrado recusa; editou segue)
        const chama = async (sql: string, params: unknown[]) => {
          await c.query("SAVEPOINT lac");
          await comoLogin(c, U);
          await c.query("SET LOCAL ROLE authenticated");
          try {
            await c.query(sql, params);
            await c.query("RESET ROLE");
            await c.query("RELEASE SAVEPOINT lac");
            return null;
          } catch (e: any) {
            await c.query("ROLLBACK TO SAVEPOINT lac");
            await c.query("RESET ROLE");
            await c.query("RELEASE SAVEPOINT lac");
            return { code: e.code as string, message: e.message as string };
          } finally {
            await semClaims(c);
          }
        };
        const e = await chama(`SELECT public.fechar_lacrado($1::uuid, $2::integer)`, [CARD, rev]);
        expect(e).toEqual({ code: "P0001", message: "auditoria_obrigatoria: modelos" });
        expect((await um<{ l: boolean }>(c, `SELECT lacrado AS l FROM public.modelos WHERE id = $1`, [CARD])).l).toBe(false);
        // a mesma falha, num UPDATE comum do mesmo card: passa e é registrada
        await comoServico(c, { ator: UA });
        const f0 = await nFalhas(c);
        expect(await tentaSql(c, `UPDATE public.modelos SET nome = 'Outro' WHERE id = $1`, [CARD])).toBeNull();
        expect(await nFalhas(c)).toBe(f0 + 1);
        // sem a falha, fechar funciona e o verbo é fechou_lacrado
        await c.query("ALTER TABLE public.audit_log DROP CONSTRAINT audg_forca_audit_log");
        const rev2 = (await um<{ rev: number }>(c, `SELECT rev FROM public.modelos WHERE id = $1`, [CARD])).rev;
        expect(await chama(`SELECT public.fechar_lacrado($1::uuid, $2::integer)`, [CARD, rev2])).toBeNull();
        const l = await um<{ verbo: string; user_id: string }>(c, `SELECT verbo, user_id FROM public.audit_log WHERE tabela = 'modelos' AND registro_id = $1 AND dados ? 'lacrado' ORDER BY ctid DESC LIMIT 1`, [CARD]);
        expect(l).toEqual({ verbo: "fechou_lacrado", user_id: U });
      });
    });

    it("CRÍTICA por verbo: pagar uma parcela (parcelas + pagou) com a falha forçada é recusado e a parcela continua a pagar; editar só o vencimento passa", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        const p = await c.query(`SELECT id FROM public.parcelas WHERE tenant_id = $1 AND status = 'a_pagar' ORDER BY id LIMIT 1`, [T]);
        if (p.rows.length === 0) return; // a cópia não tem parcela a pagar da loja de teste: o caso por verbo da fixture (parcelas: pagou) já cobre a regra
        const id = p.rows[0].id;
        await comoServico(c, {});
        await c.query("SELECT set_config('app.audit_motivo', 'teste de parcela', true)");
        await forca(c, "audit_log", "NOT (tabela = 'parcelas' AND verbo = 'pagou')");
        const e = await erroDe(c, `UPDATE public.parcelas SET status = 'pago', data_pagamento = current_date WHERE id = $1`, [id]);
        expect(e.message).toBe("auditoria_obrigatoria: parcelas");
        expect((await um<{ s: string }>(c, `SELECT status AS s FROM public.parcelas WHERE id = $1`, [id])).s).toBe("a_pagar");
        expect(await tentaSql(c, `UPDATE public.parcelas SET data_vencimento = data_vencimento + 1 WHERE id = $1`, [id])).toBeNull();
      });
    });

    it("AS DUAS tabelas quebradas: a comum passa (sem erro do audit_falhas), a crítica continua bloqueando com o erro da CRÍTICA (não o do audit_falhas)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await cardNovo(c);
        await comoServico(c, { ator: UA });
        await forca(c, "audit_log", "false");
        await forca(c, "audit_falhas", "false");
        expect(await tentaSql(c, `UPDATE public.modelos SET nome = 'Duas quebradas' WHERE id = $1`, [CARD])).toBeNull();
        expect((await um<{ nome: string }>(c, `SELECT nome FROM public.modelos WHERE id = $1`, [CARD])).nome).toBe("Duas quebradas");
        expect(await nFalhas(c)).toBe(0);
        const e = await erroDe(c, INS_PERM, [UB, T]);
        expect(e).toEqual({ code: "P0001", message: "auditoria_obrigatoria: user_permissions" });
        expect(await nPerm(c)).toBe(0);
      });
    });

    it("o gravador de seção NUNCA derruba: com audit_log quebrado a função devolve normalmente e a falha vai para audit_falhas; com as duas quebradas também", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await cardNovo(c);
        await comoServico(c, { ator: UA });
        await forca(c, "audit_log", "tabela <> 'modelo_bom'");
        expect(await tentaSql(c, `SELECT public._audit_evento_secao($1, $2, 'Ficha', 'modelo_bom', '{"a":{"de":1,"para":2}}'::jsonb)`, [CARD, T])).toBeNull();
        expect(await nLinhas(c, "modelo_bom", CARD)).toBe(0);
        const f = await um<{ tabela: string; operacao: string }>(c, `SELECT tabela, operacao FROM public.audit_falhas`);
        expect(f).toEqual({ tabela: "modelo_bom", operacao: "SECAO" });
        await forca(c, "audit_falhas", "false");
        expect(await tentaSql(c, `SELECT public._audit_evento_secao($1, $2, 'Ficha', 'modelo_bom', '{"a":{"de":1,"para":3}}'::jsonb)`, [CARD, T])).toBeNull();
      });
    });

    it("_audit_acao: ação CRÍTICA com a falha forçada = auditoria_obrigatoria (quem chamou aborta); a comum devolve e registra em audit_falhas; o parâmetro _critica força", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UA });
        await forca(c, "audit_log", "tabela NOT IN ('parcelas', 'cad', 'modelo_bom')");
        const rid = UID(810);
        const e = await erroDe(c, `SELECT public._audit_acao('pagou', 'Parcela', 'parcelas', $1, $2, 'Pagou', NULL)`, [rid, T]);
        expect(e).toEqual({ code: "P0001", message: "auditoria_obrigatoria: parcelas" });
        expect(await tentaSql(c, `SELECT public._audit_acao('editou', 'CAD', 'cad', $1, $2, 'Editou', NULL)`, [rid, T])).toBeNull();
        expect(await nFalhas(c)).toBe(1);
        const f = await erroDe(c, `SELECT public._audit_acao('editou', 'Ficha', 'modelo_bom', $1, $2, 'Editou', NULL, true)`, [rid, T]);
        expect(f.message).toBe("auditoria_obrigatoria: modelo_bom");
      });
    });
  });

  describe("I1 + M5 — a decisão de CRÍTICA sai só das cópias em jsonb: não depende de nenhuma função auxiliar", () => {
    it("autor QUEBRADO: pagar a parcela e fechar o custo seguem recusados (auditoria_obrigatoria) e nada muda; a edição comum (vencimento, nome) passa", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await cardNovo(c);
        const pid = await parcelaNova(c);
        await comoServico(c, { ator: UA });
        await c.query(QUEBRA.autor);
        const e = await erroDe(c, PAGAR, [pid]);
        expect(e).toEqual({ code: "P0001", message: "auditoria_obrigatoria: parcelas" });
        expect(await statusParcela(c, pid)).toBe("a_pagar");
        const f = await erroDe(c, FECHA("custo_fechado_em", "2026-03-01T10:00:00Z"), [CARD]);
        expect(f).toEqual({ code: "P0001", message: "auditoria_obrigatoria: modelos" });
        expect(await campoCard(c, "custo_fechado_em")).toBeNull();
        // comum: passa mesmo com o autor quebrado (a falha vai para audit_falhas)
        expect(await tentaSql(c, `UPDATE public.parcelas SET data_vencimento = data_vencimento + 1 WHERE id = $1`, [pid])).toBeNull();
        expect(await tentaSql(c, `UPDATE public.modelos SET nome = 'Comum quebrado' WHERE id = $1`, [CARD])).toBeNull();
        expect(await nFalhas(c)).toBe(2);
      });
    });

    it("verbo QUEBRADO: pagar a parcela e fechar custo/preço varejo/preço atacado seguem recusados; comum passa", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await cardNovo(c);
        const pid = await parcelaNova(c);
        await comoServico(c, { ator: UA });
        await c.query(QUEBRA.verbo);
        expect((await erroDe(c, PAGAR, [pid])).message).toBe("auditoria_obrigatoria: parcelas");
        expect(await statusParcela(c, pid)).toBe("a_pagar");
        for (const campo of ["custo_fechado_em", "preco_varejo_fechado_em", "preco_atacado_fechado_em"]) {
          const e = await erroDe(c, FECHA(campo, "2026-03-01T10:00:00Z"), [CARD]);
          expect(e.message, campo).toBe("auditoria_obrigatoria: modelos");
          expect(await campoCard(c, campo), campo).toBeNull();
        }
        expect(await tentaSql(c, `UPDATE public.modelos SET nome = 'Comum' WHERE id = $1`, [CARD])).toBeNull();
      });
    });

    it("_audit_critica QUEBRADA: a tabela crítica (user_permissions) continua recusada pela lista interna; pagar e fechar custo também; a comum passa", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await cardNovo(c);
        const pid = await parcelaNova(c);
        await comoServico(c, { ator: UA });
        await c.query(QUEBRA.critica);
        // a gravação da auditoria também falha (nas 3 tabelas) - a função de criticidade quebrada não pode mudar a decisão: crítica = recusa, comum = passa
        await forca(c, "audit_log", "tabela NOT IN ('user_permissions', 'parcelas', 'modelos')");
        expect(await erroDe(c, INS_PERM, [UB, T])).toEqual({ code: "P0001", message: "auditoria_obrigatoria: user_permissions" });
        expect(await nPerm(c)).toBe(0);
        expect((await erroDe(c, PAGAR, [pid])).message).toBe("auditoria_obrigatoria: parcelas");
        expect((await erroDe(c, FECHA("custo_fechado_em", "2026-03-01T10:00:00Z"), [CARD])).message).toBe("auditoria_obrigatoria: modelos");
        expect(await tentaSql(c, `UPDATE public.modelos SET nome = 'Comum' WHERE id = $1`, [CARD])).toBeNull();
      });
    });

    it("M5: EXCLUIR parcela PAGA com a auditoria falhando é recusado (a parcela fica); excluir parcela NÃO paga passa (comum, vai para audit_falhas); desfazer o pagamento também é crítico", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        const paga = await parcelaNova(c);
        const aberta = await parcelaNova(c);
        await comoServico(c, { ator: UA });
        await c.query(PAGAR, [paga]);
        await forca(c, "audit_log", "tabela <> 'parcelas'");
        const e = await erroDe(c, `DELETE FROM public.parcelas WHERE id = $1`, [paga]);
        expect(e).toEqual({ code: "P0001", message: "auditoria_obrigatoria: parcelas" });
        expect(await statusParcela(c, paga)).toBe("pago");
        const d = await erroDe(c, `UPDATE public.parcelas SET status = 'a_pagar', data_pagamento = NULL WHERE id = $1`, [paga]);
        expect(d.message).toBe("auditoria_obrigatoria: parcelas");
        expect(await tentaSql(c, `DELETE FROM public.parcelas WHERE id = $1`, [aberta])).toBeNull();
        expect(await statusParcela(c, aberta)).toBeNull();
        expect(await nFalhas(c)).toBe(1);
      });
    });

    it("M5: RECARIMBAR um fechamento (trocar a data de custo/preço por outra) com a auditoria falhando é recusado; sem a falha passa e o verbo segue `editou` (não ganha verbo novo)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await cardNovo(c);
        await comoServico(c, { ator: UA });
        for (const campo of ["custo_fechado_em", "preco_varejo_fechado_em", "preco_atacado_fechado_em"]) {
          await c.query(FECHA(campo, "2026-01-10T10:00:00Z"), [CARD]); // fechar de verdade (verbo fechou_*)
          await forca(c, "audit_log", "tabela <> 'modelos'");
          const e = await erroDe(c, FECHA(campo, "2026-02-10T10:00:00Z"), [CARD]);
          expect(e.message, campo).toBe("auditoria_obrigatoria: modelos");
          await c.query("ALTER TABLE public.audit_log DROP CONSTRAINT audg_forca_audit_log");
          await c.query(FECHA(campo, "2026-02-10T10:00:00Z"), [CARD]);
          const l = await um<{ verbo: string; dados: Record<string, { de: unknown; para: unknown }> }>(c, `SELECT verbo, dados FROM public.audit_log WHERE tabela = 'modelos' AND registro_id = $1 ORDER BY ctid DESC LIMIT 1`, [CARD]);
          expect(l.verbo, campo).toBe("editou");
          expect(l.dados[campo].de, campo).not.toBeNull();
          expect(l.dados[campo].para, campo).not.toBeNull();
        }
        // mudar outro campo do card (nome) com a falha continua COMUM
        await forca(c, "audit_log", "tabela <> 'modelos'");
        expect(await tentaSql(c, `UPDATE public.modelos SET nome = 'Só o nome' WHERE id = $1`, [CARD])).toBeNull();
      });
    });

    it("anti-deriva: a lista de tabelas críticas escrita DENTRO do fn_audit (decisão por jsonb) é a MESMA de _audit_critica e da fixture; parcelas e parcelas_servico seguem a mesma regra de status", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const def = (await um<{ d: string }>(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [SIG.fnAudit])).d;
        const m = def.match(/v_crit := TG_TABLE_NAME IN \(([^)]*)\)/);
        expect(m, "lista interna de tabelas críticas no fn_audit").not.toBeNull();
        const interna = [...m![1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort();
        expect(interna).toEqual([...TABELAS_CRITICAS_SEMPRE].sort());
        for (const t of interna) expect((await um<{ k: boolean }>(c, `SELECT public._audit_critica($1, NULL) AS k`, [t])).k, t).toBe(true);
        for (const t of ["modelos", "parcelas", "parcelas_servico", "cad", "ocs_tecido"]) expect((await um<{ k: boolean }>(c, `SELECT public._audit_critica($1, NULL) AS k`, [t])).k, t).toBe(false);
        expect(def).toMatch(/TG_TABLE_NAME IN \('parcelas', 'parcelas_servico'\)/);
        expect(def).not.toMatch(/OLD\.status|NEW\.status|OLD\.lacrado|NEW\.lacrado/); // a decisão usa as cópias em jsonb, nunca OLD/NEW campo a campo (tabela sem o campo = erro dentro do tratamento)
      });
    });
  });

  describe("M2 — a causa da recusa de uma crítica fica no log do servidor (RAISE LOG), sem ir para o navegador", () => {
    const comLog = async (c: Client, fn: () => Promise<unknown>): Promise<string[]> => {
      const logs: string[] = [];
      const on = (n: { message?: string }) => logs.push(n.message ?? "");
      c.on("notice", on);
      await c.query("SET LOCAL client_min_messages = log");
      try {
        await fn();
      } finally {
        c.off("notice", on);
        await c.query("SET LOCAL client_min_messages = notice");
      }
      return logs;
    };

    it("fn_audit: crítica recusada manda `auditoria_obrigatoria: tabela=… sqlstate=… mensagem=…` ao log; o erro do negócio segue só com a tabela (ASCII)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UA });
        await forca(c, "audit_log", "tabela <> 'user_permissions'");
        let e: { code: string; message: string } | null = null;
        const logs = await comLog(c, async () => {
          e = await erroDe(c, INS_PERM, [UB, T]);
        });
        expect(e).toEqual({ code: "P0001", message: "auditoria_obrigatoria: user_permissions" });
        const l = logs.filter((m) => m.startsWith("auditoria_obrigatoria: tabela="));
        expect(l).toHaveLength(1);
        expect(l[0]).toMatch(/^auditoria_obrigatoria: tabela=user_permissions sqlstate=23514 mensagem=.*audg_forca_audit_log/);
        // comum: nada de LOG de crítica
        await cardNovo(c);
        await comoServico(c, { ator: UA });
        const logs2 = await comLog(c, async () => {
          await c.query(`UPDATE public.modelos SET nome = 'x' WHERE id = $1`, [CARD]);
        });
        expect(logs2.filter((m) => m.startsWith("auditoria_obrigatoria"))).toHaveLength(0);
      });
    });

    it("_audit_acao: a crítica recusada também manda a causa ao log", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UA });
        await forca(c, "audit_log", "tabela <> 'parcelas'");
        let e: { code: string; message: string } | null = null;
        const logs = await comLog(c, async () => {
          e = await erroDe(c, `SELECT public._audit_acao('pagou', 'Parcela', 'parcelas', $1, $2, 'Pagou', NULL)`, [UID(830), T]);
        });
        expect(e).toEqual({ code: "P0001", message: "auditoria_obrigatoria: parcelas" });
        const l = logs.filter((m) => m.startsWith("auditoria_obrigatoria: tabela="));
        expect(l).toHaveLength(1);
        expect(l[0]).toMatch(/^auditoria_obrigatoria: tabela=parcelas sqlstate=23514 mensagem=.*audg_forca_audit_log/);
      });
    });
  });

  describe("chave do autor obrigatório (690000)", () => {
    const aplica690 = async (c: Client): Promise<void> => {
      // só a base desta frente (610 + 620 + 690): não depende de as migrations das outras Tasks (630 em diante) estarem regeradas
      await aplicaAudg(c, "620000", { pular600: true });
      await aplicarArquivo(c, AUDG_ARQUIVOS["690000"].mig);
      await zeraTravas(c);
    };

    it("a chave NASCE desligada: escrita crítica pela chave de serviço sem cabeçalho passa (Sistema (servidor)); _audit_exige_ator é STABLE e devolve false", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        expect((await um<{ v: boolean }>(c, `SELECT public._audit_exige_ator() AS v`)).v).toBe(false);
        await comoServico(c, {});
        expect(await tentaSql(c, INS_PERM, [UB, T])).toBeNull();
        const l = await um<{ origem: string; motivo: string }>(c, `SELECT origem, motivo FROM public.audit_log WHERE tabela = 'user_permissions' ORDER BY ctid DESC LIMIT 1`);
        expect(l).toEqual({ origem: "sistema", motivo: "servidor" });
      });
    });

    it("com a chave LIGADA: crítica pela chave de serviço SEM cabeçalho (ou com ator desconhecido) = auditoria_sem_autor e nada grava; COM cabeçalho, sem claims, login e comum passam", async () => {
      await withTx(async (c) => {
        if (!tem690()) return;
        await aplica(c);
        await aplica690(c);
        await semeia(c);
        expect((await um<{ v: boolean }>(c, `SELECT public._audit_exige_ator() AS v`)).v).toBe(true);
        await cardNovo(c);
        // sem cabeçalho
        await comoServico(c, {});
        const e1 = await erroDe(c, INS_PERM, [UB, T]);
        expect(e1).toEqual({ code: "P0001", message: "auditoria_sem_autor: user_permissions" });
        expect(e1.message).toMatch(/^[\x20-\x7e]+$/);
        expect(await nPerm(c)).toBe(0);
        // ator que não existe em users
        await comoServico(c, { ator: UID(79) });
        expect((await erroDe(c, INS_PERM, [UB, T])).message).toBe("auditoria_sem_autor: user_permissions");
        // só o clique, sem ator
        await comoServico(c, { salvar: SV });
        expect((await erroDe(c, INS_PERM, [UB, T])).message).toBe("auditoria_sem_autor: user_permissions");
        // com cabeçalho válido
        await comoServico(c, { ator: UA, salvar: SV });
        expect(await tentaSql(c, INS_PERM, [UB, T])).toBeNull();
        expect(await nPerm(c)).toBe(1);
        // sem claims (manutenção/migration): passa
        await semClaims(c);
        expect(await tentaSql(c, `UPDATE public.user_permissions SET pode_editar = true WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UB])).toBeNull();
        // login comum
        await comoLogin(c, UA);
        expect(await tentaSql(c, `UPDATE public.user_permissions SET pode_editar = false WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UB])).toBeNull();
        // gravação COMUM pela chave de serviço sem cabeçalho passa mesmo com a chave ligada
        await comoServico(c, {});
        expect(await tentaSql(c, `UPDATE public.modelos SET nome = 'Comum' WHERE id = $1`, [CARD])).toBeNull();
        // o erro do autor não é engolido pelo bloco EXCEPTION nem vai para audit_falhas
        expect(await nFalhas(c)).toBe(0);
      });
    });

    it("com a chave ligada, _audit_acao crítica sem autor também recusa; comum passa; com `app.audit_motivo` declarado (rotina do servidor que diz quem é) ou sem claims a crítica passa", async () => {
      await withTx(async (c) => {
        if (!tem690()) return;
        await aplica(c);
        await aplica690(c);
        await semeia(c);
        await comoServico(c, {});
        const rid = UID(820);
        const e = await erroDe(c, `SELECT public._audit_acao('pagou', 'Parcela', 'parcelas', $1, $2, 'Pagou', NULL)`, [rid, T]);
        expect(e).toEqual({ code: "P0001", message: "auditoria_sem_autor: parcelas" });
        expect(await tentaSql(c, `SELECT public._audit_acao('editou', 'CAD', 'cad', $1, $2, 'Editou', NULL)`, [rid, T])).toBeNull();
        await c.query("SELECT set_config('app.audit_motivo', 'Rotina', true)");
        expect(await tentaSql(c, `SELECT public._audit_acao('pagou', 'Parcela', 'parcelas', $1, $2, 'Pagou', NULL)`, [rid, T])).toBeNull();
        await semClaims(c);
        expect(await tentaSql(c, `SELECT public._audit_acao('pagou', 'Parcela', 'parcelas', $1, $2, 'Pagou', NULL)`, [rid, T])).toBeNull();
      });
    });

    it("a 690000 só troca a constante: 1 função, STABLE (nunca IMMUTABLE), mesma ACL; guarda recusa sem a 620000 viva; _down devolve o texto da 610000; idempotente", async () => {
      await withTx(async (c) => {
        if (!tem690()) return;
        await aplica(c);
        const m610 = (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [SIG.exige])).m;
        const acl0 = (await um<{ a: string | null }>(c, `SELECT proacl::text AS a FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG.exige])).a;
        await aplica690(c);
        await aplica690(c); // idempotente
        const p = await um<{ vol: string; a: string | null; n: number }>(
          c,
          `SELECT provolatile::text AS vol, proacl::text AS a, (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = '_audit_exige_ator') AS n FROM pg_proc WHERE oid = to_regprocedure($1)`,
          [SIG.exige],
        );
        expect(p).toEqual({ vol: "s", a: acl0, n: 1 });
        expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [SIG.exige])).m).toBe(AUDG_REG["690000"]!.MD5[SIG.exige].depois);
        await aplicarArquivo(c, MIG690.down);
        await zeraTravas(c);
        expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [SIG.exige])).m).toBe(m610);
        expect((await um<{ v: boolean }>(c, `SELECT public._audit_exige_ator() AS v`)).v).toBe(false);
        // sem a 620000 viva a 690000 recusa (nada muda)
        await voltaAudgSePreciso(c);
        let recusou: { code?: string; message?: string } | null = null;
        try {
          await aplicarArquivo(c, MIG690.mig);
        } catch (x: any) {
          recusou = { code: x.code, message: x.message };
        }
        await zeraTravas(c);
        expect(recusou?.code).toBe("P0001");
        expect(recusou?.message).toMatch(/^audg690_/);
        expect(lerArquivo(MIG690.mig)).toMatch(/SELECT true|RETURN true/);
      });
    });
  });
});
