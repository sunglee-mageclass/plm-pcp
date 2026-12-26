// CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E), Task 8B (BANCO) — a Auditoria passa a MOSTRAR, para quem NAO ve custo, o mapa campo -> coluna (`tenant_config.obrig_colunas`) e a lista dos campos que a loja pode exigir
// (`tenant_config_obrig_permitidos.campos`) (migration 20261231998800_obrig_auditoria_valores: so o texto da funcao `_auditoria_numjson_ok`, da 991000, ganha 2 chaves na lista permitida).
// "Como alguem fura isto?": a mudanca so pode DESMASCARAR essas 2 chaves (o booleano `obrig_exige_envio` nunca foi mascarado: este crivo so julga numero, JSON e lista). O que e custo, a mesma coluna em outra tabela e qualquer
// outra coluna JSON/lista continuam escondidos.
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); a migration entra DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i). Com ou sem a 998800 ja na copia, cada caso FORCA o estado "antes"
// (`voltaObrigAuditoriaSePreciso`, que desfaz antes a 999600 se viva) e so depois aplica a ida.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { createHash } from "node:crypto";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semUsuario, um, USER_TESTE as SUPER, TENANT_TESTE as T } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { aplicaMural, chama, sucesso, voltaObrigAuditoriaSePreciso, DOWN_OBRIG_AUDITORIA_998800 } from "./mural-helpers";
import { criaUsuario, comoLogin, zeraTravas, lerArquivo, UID } from "./audg-helpers";
import { MD5_650_SUCESSORES, MD5_998800_SUCESSORES, MD5_999600_SUCESSORES } from "./audg-sucessores-md5";
import { sem999600 } from "./obrig-helpers";
import { OBRIG_CAMPOS } from "../../src/lib/obrigatorios/catalogo";

const RODA = hasDb && ehBancoLocal();
const MIG = "supabase/migrations/20261231998800_obrig_auditoria_valores.sql";
const SIG = "public._auditoria_numjson_ok(text,text)";
const ANTES = MD5_650_SUCESSORES[SIG].depois; // a 991000 (no ar desde o 68o deploy)
const DEPOIS = MD5_998800_SUCESSORES[SIG].depois;
const OC = { de: null, para: null, oculto: true };
/** Quem so tem "Ver Auditoria" (SEM custos). */
const VER = UID(8801);
const md5Texto = (s: string): string => createHash("md5").update(s, "utf8").digest("hex");
const md5De = async (c: Client): Promise<string | null> => (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [SIG])).rows[0]?.m ?? null;
const defDe = async (c: Client): Promise<string> => (await c.query("SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG])).rows[0].d;
const ok = async (c: Client, t: string | null, k: string | null): Promise<boolean> => (await um<{ ok: boolean }>(c, `SELECT public._auditoria_numjson_ok($1, $2) AS ok`, [t, k])).ok;
const mascara = async (c: Client, tabela: string, dados: unknown): Promise<any> =>
  (await um<{ j: any }>(c, `SELECT public._auditoria_dados_mascarados($1, $2::jsonb, 0) AS j`, [tabela, JSON.stringify(dados)])).j;
/** Aplica um arquivo na txn e devolve o erro (ou null): `aplicarArquivo` protege a txn com savepoint, entao da para consultar depois. */
async function tenta(c: Client, arq: string): Promise<{ code: string; message: string } | null> {
  let e: any = null;
  try {
    await aplicarArquivo(c, arq);
  } catch (x) {
    e = x;
  }
  await zeraTravas(c);
  return e ? { code: e.code, message: String(e.message) } : null;
}
/** O texto da funcao como esta no `$texto$` do `_down` (o que ele devolve). */
const textoDoDown = (down: string): string => {
  const m = /EXECUTE \$texto\$([\s\S]*?)\$texto\$;/.exec(down);
  if (!m) throw new Error("_down sem o texto da 991000");
  return m[1] + "\n";
};
/** Os 2 itens que a 998800 acrescenta no fim da lista. */
const ACRESCIMO = ", 'tenant_config.obrig_colunas', 'tenant_config_obrig_permitidos.campos']";

/** Cada caso: txn nova, o Mural vivo ate a 991000 (a funcao no texto da 991000) e a 998800 FORCADA para "antes". */
async function antes(fn: (c: Client) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c, "991000");
    await sem999600(c); // a 999600 (Task 16) libera as 4 chaves `preco_*` no mapa: estes casos medem a 998800 SOZINHA (a volta LIFO tambem a desfaz, por via das duvidas)
    await voltaObrigAuditoriaSePreciso(c);
    expect(await md5De(c)).toBe(ANTES);
    await fn(c);
  });
}
const aplicaIda = async (c: Client) => {
  const e = await tenta(c, MIG);
  expect(e, e?.message).toBeNull();
};

// ───────────────────────────────────────────── os arquivos (texto) ─────────────────────────────────────────────
describe("Campos obrigatorios (Auditoria 998800): os arquivos", () => {
  const mig = lerArquivo(MIG);
  const down = lerArquivo(DOWN_OBRIG_AUDITORIA_998800);

  it("ASCII puro, 1 BEGIN e 1 COMMIT por arquivo, guarda e pos-condicao, RAISE so ASCII; sem \\i e so a funcao (nenhuma tabela, gatilho, politica, ALTER nem DROP)", () => {
    for (const [nome, s] of [["ida", mig], ["_down", down]] as const) {
      expect(/[^\x00-\x7F]/.test(s), nome).toBe(false);
      expect((s.match(/^BEGIN;$/gm) ?? []).length, nome).toBe(1);
      expect((s.match(/^COMMIT;$/gm) ?? []).length, nome).toBe(1);
      expect(s, nome).toContain("DO $guarda$");
      expect(s, nome).toContain("DO $pos$");
      expect(s, nome).toContain("SET LOCAL lock_timeout = '1500ms';");
      expect(s.replace(/--[^\n]*/g, ""), nome).not.toMatch(/\\i\s/);
      expect(s.replace(/--[^\n]*/g, ""), nome).not.toMatch(/\b(CREATE TABLE|ALTER TABLE|DROP |CREATE POLICY|CREATE TRIGGER|DELETE FROM|UPDATE public\.|INSERT INTO)\b/);
    }
  });
  it("os md5 do cabecalho sao os da guarda, da pos-condicao e do pino dos testes (ANTES = a 991000, DEPOIS = o texto da ida)", () => {
    expect(mig).toContain(`ANTES ${ANTES}`);
    expect(mig).toContain(`DEPOIS ${DEPOIS}`);
    expect(mig).toContain(`IN ('${ANTES}', '${DEPOIS}')`);
    expect(mig).toContain(`IS DISTINCT FROM '${DEPOIS}'`);
    expect(down).toContain(`IN ('${ANTES}', '${DEPOIS}')`);
    expect(down).toContain(`IS DISTINCT FROM '${ANTES}'`);
    expect(MD5_998800_SUCESSORES[SIG].antes).toBe(ANTES);
  });
  it("o texto da funcao na ida e o DEPOIS e o do `_down` e o ANTES; a unica diferenca entre os dois e a lista (2 chaves no fim)", () => {
    const i = mig.indexOf("CREATE OR REPLACE FUNCTION public._auditoria_numjson_ok");
    const f = mig.slice(i, mig.indexOf("$function$;", i) + "$function$".length) + "\n";
    const d = textoDoDown(down);
    expect(md5Texto(f)).toBe(DEPOIS);
    expect(md5Texto(d)).toBe(ANTES);
    expect(f.replace(ACRESCIMO, "]")).toBe(d);
    expect(f.split(ACRESCIMO)).toHaveLength(2);
  });
  it("a ida repete a ACL da funcao (so service_role) e nao cita nenhuma funcao nem tabela alem da lista", () => {
    expect(mig).toContain(`REVOKE EXECUTE ON FUNCTION ${SIG} FROM PUBLIC, anon, authenticated;`);
    expect(mig).toContain(`GRANT EXECUTE ON FUNCTION ${SIG} TO service_role;`);
  });
});

describe.skipIf(!RODA)("Campos obrigatorios (Auditoria 998800): a funcao, na copia local", () => {
  it("ida: do ANTES (991000) ao DEPOIS; mesma ACL, IMMUTABLE, search_path e dono; o texto so ganha as 2 chaves no fim da lista", async () => {
    await antes(async (c) => {
      const atributos = async () => (await c.query(
        `SELECT p.prosecdef, p.provolatile, p.proconfig, p.proowner::regrole::text AS dono, p.proacl::text AS acl, pg_get_function_result(p.oid) AS ret FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [SIG])).rows[0];
      const a0 = await atributos();
      const def0 = await defDe(c);
      expect(await ok(c, "tenant_config", "obrig_colunas")).toBe(false); // antes: escondido
      expect(await ok(c, "tenant_config_obrig_permitidos", "campos")).toBe(false);
      await aplicaIda(c);
      expect(await md5De(c)).toBe(DEPOIS);
      expect(await atributos()).toEqual(a0);
      expect(a0.provolatile).toBe("i");
      expect(a0.prosecdef).toBe(false);
      expect(a0.proconfig).toEqual(["search_path=public"]);
      expect((await defDe(c)).replace(ACRESCIMO, "]")).toBe(def0);
      expect(await ok(c, "tenant_config", "obrig_colunas")).toBe(true);
      expect(await ok(c, "tenant_config_obrig_permitidos", "campos")).toBe(true);
      // a funcao continua fechada: authenticated e anon nao a executam
      for (const papel of ["authenticated", "anon"]) {
        expect((await c.query(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS p`, [papel, SIG])).rows[0].p, papel).toBe(false);
      }
    });
  });

  it("idempotente (reaplicar nao muda nada); texto desconhecido = P0001 obrig_auditoria_valores_dep e NADA muda; funcao ausente = recusa", async () => {
    await antes(async (c) => {
      await aplicaIda(c);
      await aplicaIda(c);
      expect(await md5De(c)).toBe(DEPOIS);
    });
    await antes(async (c) => {
      await c.query(`CREATE OR REPLACE FUNCTION public._auditoria_numjson_ok(_tabela text, _chave text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$ SELECT true $$`);
      const m = await md5De(c);
      const e = await tenta(c, MIG);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("obrig_auditoria_valores_dep");
      expect(await md5De(c)).toBe(m);
    });
    await antes(async (c) => {
      await c.query(`DROP FUNCTION public._auditoria_numjson_ok(text, text)`);
      const e = await tenta(c, MIG);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("obrig_auditoria_valores_dep");
      expect(await c.query("SELECT to_regprocedure($1) AS f", [SIG])).toMatchObject({ rows: [{ f: null }] });
    });
  });

  it("_down: do DEPOIS devolve o texto EXATO da 991000; do ANTES e no-op; texto desconhecido recusa (P0001 obrig_auditoria_valores_down) sem mudar nada; sem a funcao = no-op", async () => {
    await antes(async (c) => {
      await aplicaIda(c);
      expect(await md5De(c)).toBe(DEPOIS);
      expect(await tenta(c, DOWN_OBRIG_AUDITORIA_998800)).toBeNull();
      expect(await md5De(c)).toBe(ANTES);
      expect(await ok(c, "tenant_config", "obrig_colunas")).toBe(false);
      expect(await tenta(c, DOWN_OBRIG_AUDITORIA_998800)).toBeNull(); // 2a vez: no-op
      expect(await md5De(c)).toBe(ANTES);
    });
    await antes(async (c) => {
      await c.query(`CREATE OR REPLACE FUNCTION public._auditoria_numjson_ok(_tabela text, _chave text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$ SELECT false $$`);
      const m = await md5De(c);
      const e = await tenta(c, DOWN_OBRIG_AUDITORIA_998800);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("obrig_auditoria_valores_down");
      expect(await md5De(c)).toBe(m);
    });
    await antes(async (c) => {
      await c.query(`DROP FUNCTION public._auditoria_numjson_ok(text, text)`);
      expect(await tenta(c, DOWN_OBRIG_AUDITORIA_998800)).toBeNull();
    });
  });

  it("LIFO: com a 998800 viva o `_down` da 991000 RECUSA (so aceita a 991000/650000); depois do `_down` da 998800 ele passa", async () => {
    await antes(async (c) => {
      await aplicaIda(c);
      const e = await tenta(c, "supabase/rollback/20261231991000_mural_auditoria_down.sql");
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("mural_auditoria_down");
      expect(await md5De(c)).toBe(DEPOIS);
      await voltaObrigAuditoriaSePreciso(c);
      expect(await md5De(c)).toBe(ANTES);
    });
  });

  it("o `_down_drop` da 993000 RECUSA enquanto a 998800 estiver viva: a guarda dele varre o texto das funcoes e a `_auditoria_numjson_ok` cita a tabela e a coluna; depois do `_down` da 998800 ela sai da lista", async () => {
    const drop = lerArquivo("supabase/rollback/20261231993000_obrig_config_down_drop.sql");
    // os 3 padroes da guarda (tabela, 2 colunas) estao no arquivo; a consulta abaixo repete EXATAMENTE esses padroes so para a funcao da Auditoria
    const padroes = ["tenant_config_obrig_permitidos", "obrig_colunas", "obrig_exige_envio"];
    for (const pad of padroes) expect(drop, pad).toContain(`p.prosrc ~ '${pad}'`);
    expect(drop).toContain("funcoes ainda citam");
    const guardaCita = async (c: Client): Promise<boolean> =>
      (await c.query(
        `SELECT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.proname = '_auditoria_numjson_ok'
                         AND (p.prosrc ~ 'tenant_config_obrig_permitidos' OR p.prosrc ~ 'obrig_colunas' OR p.prosrc ~ 'obrig_exige_envio')) AS cita`)).rows[0].cita;
    await antes(async (c) => {
      expect(await guardaCita(c), "antes da 998800 a funcao nao cita nada").toBe(false);
      await aplicaIda(c);
      expect(await guardaCita(c), "com a 998800 viva a guarda do _down_drop da 993000 acusa a funcao").toBe(true);
      await voltaObrigAuditoriaSePreciso(c);
      expect(await guardaCita(c), "depois do _down da 998800 ela sai da lista").toBe(false);
    });
  });

  it("so as 2 chaves passam: a mesma coluna em OUTRA tabela, outras colunas das mesmas tabelas, o booleano e o dinheiro seguem escondidos; o que ja passava segue passando", async () => {
    await antes(async (c) => {
      await aplicaIda(c);
      // as 2 que passam
      expect(await ok(c, "tenant_config", "obrig_colunas")).toBe(true);
      expect(await ok(c, "tenant_config_obrig_permitidos", "campos")).toBe(true);
      expect(await ok(c, "tenant_config", "  obrig_colunas ")).toBe(true); // btrim, como as demais
      // par EXATO tabela + coluna
      for (const [t, k] of [
        ["tenant_config", "campos"], ["integracao_config", "campos"], ["integracao_produtos", "campos"], ["modelos", "obrig_colunas"], ["modelos", "campos"],
        ["tenant_config_obrig_permitidos", "obrig_colunas"], ["tenant_config_obrig_permitidos", "tenant_id"], ["tenant_config_obrig_permitidos", "updated_at"],
        ["tenant_config", "obrig_colunas_novas"], ["tenant_config", "obrig_exige_envio"], ["tenant_config_obrig_permitidos", "obrig_exige_envio"],
        ["tabela_inventada", "obrig_colunas"], ["tenant_config", ""], ["tenant_config", "Obrig_colunas"],
        // dinheiro e colunas fora da lista
        ["modelos", "preco_venda"], ["produtos_acabados", "insumos_total"], ["parcelas", "valor"], ["tenant_config", "preco_markup"], ["tenant_config", "coluna_nova_qualquer"],
        // rotulo (linha de acao) com o final do nome das chaves: nao e coluna nem final conhecido
        ["tenant_config", "Campos obrigatorios · obrig_colunas"], ["tenant_config", "Total geral"],
      ] as const) {
        expect(await ok(c, t, k), `${t}.${k}`).toBe(false);
      }
      expect(await ok(c, null, "obrig_colunas")).toBe(false);
      expect(await ok(c, "tenant_config", null)).toBe(false);
      // o que ja passava (650000, 991000) segue
      for (const [t, k] of [["modelos", "peso_kg"], ["modelos", "versao"], ["tenant_config", "kanban_transicoes"], ["tenant_config", "loss_padrao"], ["mural_adesivos", "x"], ["mural_referencias_arranjo", "removeu"], ["modelos", "Vers\u00e3o"]] as const) {
        expect(await ok(c, t, k), `${t}.${k}`).toBe(true);
      }
      expect(await ok(c, "cad", "Algum item \u00b7 Consumo")).toBe(true);
    });
  });

  it("quem NAO ve custo, dados de verdade: as 2 chaves aparecem inteiras (com as 43 chaves do catalogo); dinheiro no mesmo registro some; o booleano aparece antes e depois", async () => {
    await antes(async (c) => {
      const chaves = OBRIG_CAMPOS.map((x) => x.key);
      expect(chaves).toHaveLength(43);
      const mapa = { proprio: Object.fromEntries(chaves.map((k) => [k, "em_ajuste"])), comprado: Object.fromEntries(chaves.slice(0, 5).map((k) => [k, "aprovado"])) };
      const outro = { proprio: { ncm_preenchido: "aprovado" }, comprado: {} };
      const lista = { de: ["ncm_preenchido"], para: chaves };
      const doc = (t: string) => ({
        ...(t === "tenant_config" ? { obrig_colunas: { de: outro, para: mapa }, obrig_exige_envio: { de: true, para: false } } : { campos: lista }),
        coluna_numerica_nova: { de: 1, para: 2.5 }, coluna_json_nova: { de: { a: 1 }, para: { a: 2 } }, nome: { de: "a", para: "b" },
      });
      // ANTES: as 2 somem, o booleano e o texto aparecem
      const a1 = await mascara(c, "tenant_config", doc("tenant_config"));
      const a2 = await mascara(c, "tenant_config_obrig_permitidos", doc("tenant_config_obrig_permitidos"));
      expect(a1.obrig_colunas).toEqual(OC);
      expect(a2.campos).toEqual(OC);
      expect(a1.obrig_exige_envio).toEqual({ de: true, para: false });
      await aplicaIda(c);
      const d1 = await mascara(c, "tenant_config", doc("tenant_config"));
      const d2 = await mascara(c, "tenant_config_obrig_permitidos", doc("tenant_config_obrig_permitidos"));
      // o booleano aparece igual (nunca foi mascarado): as 3 chaves aparecem a quem nao ve custo
      expect(d1.obrig_exige_envio).toEqual({ de: true, para: false });
      // a lista inteira (43 nomes, antes e depois) aparece
      expect(d2.campos).toEqual(lista);
      // o mapa aparece inteiro, de e para, com as colunas escolhidas; as UNICAS entradas escondidas sao as 4 chaves `preco_*` do catalogo (a `preco_custo_calculado`, da 999600, entra: nome de dinheiro) (o crivo por NOME de dinheiro vale dentro do JSON liberado: aviso ao coordenador)
      const PRECO = chaves.filter((k) => /preco/.test(k));
      expect(PRECO.sort()).toEqual(["preco_anterior_preenchido", "preco_atacado_preenchido", "preco_custo_calculado", "preco_venda_preenchido"]);
      const esperadoPara = { proprio: Object.fromEntries(chaves.map((k) => [k, PRECO.includes(k) ? OC : "em_ajuste"])), comprado: Object.fromEntries(chaves.slice(0, 5).map((k) => [k, PRECO.includes(k) ? OC : "aprovado"])) };
      expect(d1.obrig_colunas).toEqual({ de: outro, para: esperadoPara });
      // dinheiro / numero e JSON desconhecidos no MESMO registro seguem escondidos; o texto simples segue
      for (const d of [d1, d2]) {
        expect(d.coluna_numerica_nova).toEqual(OC);
        expect(d.coluna_json_nova).toEqual(OC);
        expect(d.nome).toEqual({ de: "a", para: "b" });
      }
      // a mesma chave `campos` em OUTRA tabela segue escondida, e `obrig_colunas` fora de `tenant_config` tambem
      expect((await mascara(c, "integracao_config", { campos: lista })).campos).toEqual(OC);
      expect((await mascara(c, "tenant_config", { campos: lista })).campos).toEqual(OC);
      expect((await mascara(c, "modelos", { obrig_colunas: { de: outro, para: mapa } })).obrig_colunas).toEqual(OC);
      // dinheiro de verdade de outras tabelas
      expect((await mascara(c, "produtos_acabados", { insumos_total: { de: 10, para: 12.5 }, qtd_total: { de: 3, para: 4 } }))).toEqual({ insumos_total: OC, qtd_total: { de: 3, para: 4 } });
      expect((await mascara(c, "modelos", { preco_venda: { de: 10, para: 12.5 } })).preco_venda).toEqual(OC);
    });
  });

  it("a Auditoria de verdade (auditoria_listar) para quem so tem 'Ver Auditoria': as 3 gravacoes aparecem com os valores; antes da 998800 os 2 valores JSON/lista ficam escondidos; quem ve custo recebe tudo cru nos dois casos", async () => {
    const lerLinhas = async (c: Client, quem: string): Promise<any[]> => {
      await comoLogin(c, quem);
      try {
        const f = { user_id: SUPER, de: new Date(Date.now() - 864e5).toISOString(), ate: new Date(Date.now() + 864e5).toISOString() };
        const r = await c.query(`SELECT public.auditoria_listar($1::jsonb, NULL, 200) AS j`, [JSON.stringify(f)]);
        return (r.rows[0].j.grupos as any[]).flatMap((g) => g.linhas);
      } finally {
        await semUsuario(c);
      }
    };
    const comChave = (ls: any[], chave: string): any => ls.find((l) => l.dados && Object.prototype.hasOwnProperty.call(l.dados, chave));
    await antes(async (c) => {
      await criaUsuario(c, VER, T, "Vera Leitora");
      await comoUsuario(c, SUPER);
      await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', true, false)`, [VER, T]);
      await semUsuario(c);
      // as 3 gravacoes de verdade: a lista do nivel 1 pela RPC do super admin (criar e depois editar) e o nivel 2 (mapa + interruptor) pelo UPDATE da config
      sucesso(await chama(c, SUPER, `SELECT public.obrig_definir_permitidos($1::uuid, $2::text[]) AS r`, [T, ["ncm_preenchido", "peso_preenchido"]]));
      sucesso(await chama(c, SUPER, `SELECT public.obrig_definir_permitidos($1::uuid, $2::text[]) AS r`, [T, ["ncm_preenchido", "molde_preenchido", "preco_venda_preenchido"]]));
      await comoUsuario(c, SUPER);
      await c.query(`UPDATE public.tenant_config SET obrig_colunas = $2::jsonb, obrig_exige_envio = NOT obrig_exige_envio WHERE tenant_id = $1`,
        [T, JSON.stringify({ proprio: { ncm_preenchido: "aprovado", preco_venda_preenchido: "aprovado" }, comprado: { peso_preenchido: "em_ajuste" } })]);
      await semUsuario(c);

      // ANTES da 998800
      const v0 = await lerLinhas(c, VER);
      expect(comChave(v0, "obrig_colunas")?.dados.obrig_colunas).toEqual(OC);
      expect(comChave(v0, "campos")?.dados.campos).toEqual(OC);
      expect(comChave(v0, "obrig_exige_envio")?.dados.obrig_exige_envio).toMatchObject({ de: expect.any(Boolean), para: expect.any(Boolean) });
      // quem ve custo (super admin) recebe tudo cru, antes e depois
      const s0 = comChave(await lerLinhas(c, SUPER), "obrig_colunas")!;
      expect(s0.dados.obrig_colunas.para).toEqual({ proprio: { ncm_preenchido: "aprovado", preco_venda_preenchido: "aprovado" }, comprado: { peso_preenchido: "em_ajuste" } });

      await aplicaIda(c);
      // DEPOIS: quem nao ve custo le o que foi gravado
      const v1 = await lerLinhas(c, VER);
      const cfg = comChave(v1, "obrig_colunas")!;
      expect(cfg.dados.obrig_colunas.de).toEqual({ proprio: {}, comprado: {} });
      expect(cfg.dados.obrig_colunas.para).toEqual({ proprio: { ncm_preenchido: "aprovado", preco_venda_preenchido: OC }, comprado: { peso_preenchido: "em_ajuste" } });
      expect(typeof cfg.dados.obrig_exige_envio.para).toBe("boolean"); // as 3 chaves aparecem
      const lst = v1.filter((l) => l.dados && Object.prototype.hasOwnProperty.call(l.dados, "campos"));
      expect(lst.length).toBeGreaterThan(0);
      const editou = lst.find((l) => l.dados.campos?.de && l.dados.campos?.para)!;
      // (o servidor grava a lista na ordem do catalogo: compara como conjunto)
      expect({ de: [...editou.dados.campos.de].sort(), para: [...editou.dados.campos.para].sort() }).toEqual({ de: ["ncm_preenchido", "peso_preenchido"], para: ["molde_preenchido", "ncm_preenchido", "preco_venda_preenchido"] });
      const s1 = comChave(await lerLinhas(c, SUPER), "obrig_colunas")!;
      expect(s1.dados.obrig_colunas.para.proprio.preco_venda_preenchido).toBe("aprovado"); // quem ve custo ve o `preco_*` cru
      // a linha da lista dos campos nao fica marcada como escondida; a do mapa so fica porque o mapa gravado aqui tem um `preco_*` (a entrada escondida acima)
      expect(editou.oculto).toBe(false);
      expect(cfg.oculto).toBe(true);

      // mapa SEM nenhum `preco_*` (nem no `de`, nem no `para`): a linha NAO fica marcada como escondida e o mapa aparece inteiro. 1a gravacao tira o `preco_*` (o `de` ainda o tem); a 2a nasce limpa dos dois lados.
      const grava = async (mapa: unknown) => {
        await comoUsuario(c, SUPER);
        await c.query(`UPDATE public.tenant_config SET obrig_colunas = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(mapa)]);
        await semUsuario(c);
      };
      const m1 = { proprio: { ncm_preenchido: "aprovado" }, comprado: {} };
      const m2 = { proprio: { ncm_preenchido: "aprovado", molde_preenchido: "em_ajuste" }, comprado: { peso_preenchido: "aprovado" } };
      await grava(m1);
      await grava(m2);
      const v2 = await lerLinhas(c, VER);
      const limpa = v2.find((l) => l.dados?.obrig_colunas?.para?.proprio?.molde_preenchido === "em_ajuste")!;
      expect(limpa, "a linha da 2a gravacao aparece").toBeDefined();
      expect(limpa.dados.obrig_colunas).toEqual({ de: m1, para: m2 });
      expect(limpa.oculto).toBe(false);
    });
  });
});

// ───────────────────────────────────── 999600 (Task 16): as 4 chaves `preco_*` do catalogo aparecem no mapa ─────────────────────────────────────
const MIG_999600 = "supabase/migrations/20261231999600_obrig_campos_integracao.sql";
const DOWN_999600 = "supabase/rollback/20261231999600_obrig_campos_integracao_down.sql";
const SIG_MAS = "public._auditoria_dados_mascarados(text,jsonb,integer)";
const MAS_ANTES = MD5_999600_SUCESSORES[SIG_MAS].antes; // a da 650000
const MAS_DEPOIS = MD5_999600_SUCESSORES[SIG_MAS].depois;
const md5Mas = async (c: Client): Promise<string | null> => (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [SIG_MAS])).rows[0]?.m ?? null;
const PRECO4 = ["preco_anterior_preenchido", "preco_atacado_preenchido", "preco_custo_calculado", "preco_venda_preenchido"];

/** Cada caso: txn nova, a 998800 viva (libera a coluna) e a 999600 VIVA (a ida dela e que isenta as 4 chaves). */
async function com999600(fn: (c: Client) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c, "991000");
    await sem999600(c);
    await voltaObrigAuditoriaSePreciso(c);
    await aplicaIda(c); // a 998800
    expect(await md5Mas(c)).toBe(MAS_ANTES);
    const e = await tenta(c, MIG_999600);
    expect(e, e?.message).toBeNull();
    expect(await md5Mas(c)).toBe(MAS_DEPOIS);
    await fn(c);
  });
}

describe.skipIf(!RODA)("Campos obrigatorios (Auditoria 999600, Task 16): a isencao estreita das 4 chaves de dinheiro do catalogo", () => {
  it("ida e _down: a mascara vai do texto da 650000 ao DEPOIS e volta EXATA; com a 999600 viva o `_down` da 650000 RECUSA (LIFO) e a volta da 999600 destrava; mesma ACL", async () => {
    await com999600(async (c) => {
      const acl = async () => (await c.query("SELECT p.proacl::text AS acl, p.provolatile AS v, p.prosecdef AS d FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [SIG_MAS])).rows[0];
      const a1 = await acl();
      const e = await tenta(c, "supabase/rollback/20261231650000_auditoria_leitura_down.sql");
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("audg650_down_texto");
      expect(await md5Mas(c)).toBe(MAS_DEPOIS);
      await sem999600(c);
      expect(await md5Mas(c)).toBe(MAS_ANTES);
      expect(await acl()).toEqual(a1);
      expect(await tenta(c, DOWN_999600)).toBeNull(); // 2a vez: no-op
      expect(await md5Mas(c)).toBe(MAS_ANTES);
    });
  });

  it("quem NAO ve custo: as 4 chaves preco_* aparecem no mapa `obrig_colunas` (inclusive `inicio`), no `de` e no `para`; a lista `campos` com as 4 aparece INTEIRA", async () => {
    await com999600(async (c) => {
      const chaves = OBRIG_CAMPOS.map((x) => x.key);
      const mapa = { proprio: { inicio: "em_modelagem", ...Object.fromEntries(chaves.map((k) => [k, "em_ajuste"])) }, comprado: Object.fromEntries(PRECO4.map((k) => [k, "aprovado"])) };
      const antigo = { proprio: { preco_custo_calculado: "aprovado", inicio: "aprovado" }, comprado: {} };
      const d1 = await mascara(c, "tenant_config", { obrig_colunas: { de: antigo, para: mapa }, obrig_exige_envio: { de: false, para: true } });
      expect(d1.obrig_colunas).toEqual({ de: antigo, para: mapa }); // nada escondido: o mapa inteiro, as 4 e o `inicio`
      expect(d1.obrig_exige_envio).toEqual({ de: false, para: true });
      // a lista de chaves (so texto: o crivo por nome olha chave de objeto) aparece inteira, com as 4
      const lista = { de: ["ncm_preenchido"], para: [...PRECO4, "ncm_preenchido", "ref_sku_definidos"] };
      expect((await mascara(c, "tenant_config_obrig_permitidos", { campos: lista })).campos).toEqual(lista);
      // numero (dinheiro) e JSON desconhecido no mesmo registro seguem escondidos
      const d2 = await mascara(c, "tenant_config", { obrig_colunas: { de: antigo, para: mapa }, preco_markup: { de: 1, para: 2.5 } });
      expect(d2.preco_markup).toEqual(OC);
    });
  });

  it("a isencao e ESTREITA: custo de verdade no mesmo mapa, a mesma chave em outra coluna/tabela, valor em reais e a lista da Integracao seguem escondidos", async () => {
    await com999600(async (c) => {
      // custo_x / valor_x NO MESMO mapa: escondidos um a um (as 4 ao lado aparecem)
      const m = await mascara(c, "tenant_config", { obrig_colunas: { de: { proprio: {}, comprado: {} }, para: { proprio: { preco_custo_calculado: "aprovado", custo_x: "aprovado", valor_y: "aprovado", markup: "aprovado" }, comprado: {} } } });
      expect(m.obrig_colunas.para.proprio).toEqual({ preco_custo_calculado: "aprovado", custo_x: OC, valor_y: OC, markup: OC });
      // a mesma chave em outra coluna da config, em outra tabela e no 1o nivel do registro
      expect((await mascara(c, "tenant_config", { kanban_requisitos: { de: {}, para: { proprio: { preco_custo_calculado: "aprovado" } } } })).kanban_requisitos.para.proprio.preco_custo_calculado).toEqual(OC);
      expect((await mascara(c, "modelos", { obrig_colunas: { de: {}, para: { proprio: { preco_custo_calculado: "aprovado" } } } })).obrig_colunas).toEqual(OC);
      expect((await mascara(c, "tenant_config", { preco_custo_calculado: { de: "a", para: "b" } })).preco_custo_calculado).toEqual(OC);
      expect((await mascara(c, "tenant_config", { obrig_colunas_novas: { de: { preco_custo_calculado: "a" }, para: { preco_custo_calculado: "b" } } })).obrig_colunas_novas).toEqual(OC);
      // valor em reais de outras tabelas
      expect((await mascara(c, "modelos", { custo_peca_previsto: { de: 10, para: 12.5 } })).custo_peca_previsto).toEqual(OC);
      expect((await mascara(c, "produtos_acabados", { valor_unitario: { de: 10, para: 12.5 } })).valor_unitario).toEqual(OC);
      // a lista da Integracao com chave de preco continua como hoje (escondida)
      expect((await mascara(c, "integracao_config", { campos: { de: [], para: ["preco_custo_calculado"] } })).campos).toEqual(OC);
    });
  });

  it("a Auditoria de verdade (auditoria_listar) para quem so tem 'Ver Auditoria': marcar 'Preco de custo' e 'Preco para venda' e dar uma coluna propria aparecem no de->para e a linha NAO fica marcada como escondida; quem ve custo recebe o mesmo; a lista campos aparece inteira", async () => {
    await com999600(async (c) => {
      await criaUsuario(c, VER, T, "Vera Leitora");
      await comoUsuario(c, SUPER);
      await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', true, false)`, [VER, T]);
      await semUsuario(c);
      const lerLinhas = async (quem: string): Promise<any[]> => {
        await comoLogin(c, quem);
        try {
          const f = { user_id: SUPER, de: new Date(Date.now() - 864e5).toISOString(), ate: new Date(Date.now() + 864e5).toISOString() };
          const r = await c.query(`SELECT public.auditoria_listar($1::jsonb, NULL, 200) AS j`, [JSON.stringify(f)]);
          return (r.rows[0].j.grupos as any[]).flatMap((g) => g.linhas);
        } finally {
          await semUsuario(c);
        }
      };
      const comChave = (ls: any[], chave: string): any => ls.find((l) => l.dados && Object.prototype.hasOwnProperty.call(l.dados, chave));
      sucesso(await chama(c, SUPER, `SELECT public.obrig_definir_permitidos($1::uuid, $2::text[]) AS r`, [T, ["ncm_preenchido"]]));
      sucesso(await chama(c, SUPER, `SELECT public.obrig_definir_permitidos($1::uuid, $2::text[]) AS r`, [T, ["ncm_preenchido", "preco_custo_calculado", "preco_venda_preenchido"]]));
      await comoUsuario(c, SUPER);
      await c.query(`UPDATE public.tenant_config SET obrig_colunas = $2::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify({ proprio: { ncm_preenchido: "aprovado", preco_custo_calculado: "em_modelagem", preco_venda_preenchido: "aprovado", inicio: "desenho_tecnico" }, comprado: {} })]);
      await semUsuario(c);
      const v = await lerLinhas(VER);
      const cfg = comChave(v, "obrig_colunas")!;
      expect(cfg.dados.obrig_colunas.para).toEqual({ proprio: { ncm_preenchido: "aprovado", preco_custo_calculado: "em_modelagem", preco_venda_preenchido: "aprovado", inicio: "desenho_tecnico" }, comprado: {} });
      expect(cfg.oculto).toBe(false);
      const editou = v.filter((l) => l.dados && Object.prototype.hasOwnProperty.call(l.dados, "campos")).find((l) => l.dados.campos?.de && l.dados.campos?.para)!;
      expect({ de: [...editou.dados.campos.de].sort(), para: [...editou.dados.campos.para].sort() }).toEqual({ de: ["ncm_preenchido"], para: ["ncm_preenchido", "preco_custo_calculado", "preco_venda_preenchido"] });
      expect(editou.oculto).toBe(false);
      // quem ve custo: a mesma coisa, crua
      const s = comChave(await lerLinhas(SUPER), "obrig_colunas")!;
      expect(s.dados.obrig_colunas.para).toEqual(cfg.dados.obrig_colunas.para);
    });
  });

  it("os md5 da migration e do `_down` sao os do pino (ANTES = a 650000, DEPOIS = o texto da ida)", () => {
    const mig = lerArquivo(MIG_999600);
    const down = lerArquivo(DOWN_999600);
    expect(mig).toContain(`'${MAS_ANTES}', '${MAS_DEPOIS}'`);
    expect(mig).toContain(`'${MAS_DEPOIS}'),`);
    expect(down).toContain(`'${MAS_ANTES}', '${MAS_DEPOIS}'`);
    expect(MAS_ANTES).toBe("178a44acc89ac8fa82e41a2b1d8ea017");
  });
});
