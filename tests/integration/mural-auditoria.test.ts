// MURAL em Estilo & Engenharia (Tarefa 17D, BANCO) — a Auditoria passa a MOSTRAR, para quem NAO ve custo, a posicao e o tamanho do adesivo (x, y, largura, altura) e as listas das fotos de referencia
// (migration 20261231991000_mural_auditoria: so o texto da funcao `_auditoria_numjson_ok`, da 650000, ganha 9 chaves na lista permitida).
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); a migration entra DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i). Com ou sem a 991000 ja na copia e com ou sem
// `MURAL_TXN=1` o resultado e o mesmo: cada caso FORCA o estado "antes" (`voltaMuralSePreciso(c, "991000")`) e so depois aplica a ida. Contagens e linhas SEMPRE pelos ids/autor da cena.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { createHash } from "node:crypto";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semUsuario, semJwt, um, USER_TESTE as SUPER, TENANT_TESTE as T } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, aplicaMural, voltaMuralSePreciso, muralViva, semeiaMural, chama, sucesso, type CenaMural } from "./mural-helpers";
import { adesivo, criaAdesivo, salvaRef, jDe, linhas } from "./mural-adesivos-helpers";
import { AUDG_ARQUIVOS, criaUsuario, comoLogin, desfazMuralAreaSePreciso, zeraTravas, lerArquivo, UID } from "./audg-helpers";
import { MD5_650 } from "./audg-leitura-md5";
import { MD5_650_SUCESSORES, MD5_991_SUPERADO } from "./audg-sucessores-md5";

const RODA = hasDb && ehBancoLocal();
const M = MURAL_ARQ["991000"];
const SIG = "public._auditoria_numjson_ok(text,text)";
const MD_650 = MD5_650[SIG]; // 174c19ff...
const MD_991 = MD5_650_SUCESSORES[SIG].depois;
const OC = { de: null, para: null, oculto: true };
/** Quem so tem "Ver Auditoria" (SEM custos). */
const VER = UID(171);
const LISTA_9 = [
  ["mural_adesivos", "x"], ["mural_adesivos", "y"], ["mural_adesivos", "largura"], ["mural_adesivos", "altura"],
  ["mural_referencias_arranjo", "fotos_na_ordem"], ["mural_referencias_arranjo", "escondeu"], ["mural_referencias_arranjo", "voltou_a_mostrar"],
  ["mural_referencias_arranjo", "adicionou"], ["mural_referencias_arranjo", "removeu"],
] as const;

/** A UNICA condicao que a revisao final (A-M1) acrescentou ao texto da funcao: o par `modelos` + `Versao` (com til) exato. Sem ela o texto e o SUPERADO (md5 `d5137cad...`). */
const CONDICAO_VERSAO = "\n      OR (_tabela = 'modelos' AND v_k = U&'Vers\\00E3o')";
/** A chave que a Repeticao criada pela vaga grava para a versao do card (940000): "Versao" com til. */
const VERSAO = "Vers\u00e3o";
const md5Texto = (s: string): string => createHash("md5").update(s, "utf8").digest("hex");
const md5De = async (c: Client, sig: string): Promise<string | null> => (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
const ok = async (c: Client, t: string | null, k: string | null): Promise<boolean> => (await um<{ ok: boolean }>(c, `SELECT public._auditoria_numjson_ok($1, $2) AS ok`, [t, k])).ok;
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
  if (!m) throw new Error("_down sem o texto da 650000");
  return m[1] + "\n";
};

/**
 * Cada caso: txn nova, o Mural vivo ate a 990000, a 991000 FORCADA para "antes" (se a copia ou o MURAL_TXN=1 a trouxe, sai nesta txn), a cena semeada e a pessoa que so le a Auditoria criada.
 * `ver` so tem a pagina `auditoria` (concedida como o super admin, a unica forma de a chave entrar): nao e admin e nao enxerga custos.
 */
async function cena(fn: (c: Client, k: CenaMural) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c, "990000");
    await voltaMuralSePreciso(c, "992000"); // a 992000 (permissao propria) so e testada em mural-permissao*; aqui sai da txn (ela e a ultima da LIFO: com ela viva, a ida e o `_down` antigos recusam). No-op se nao esta viva
    await voltaMuralSePreciso(c, "991000");
    const k = await semeiaMural(c);
    await criaUsuario(c, VER, T, "Vera Leitora");
    await comoUsuario(c, SUPER);
    await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', true, false)`, [VER, T]);
    await semUsuario(c);
    expect(await muralViva(c, "991000")).toBe(false);
    expect(await md5De(c, SIG)).toBe(MD_650);
    await fn(c, k);
  });
}
/** As linhas da Auditoria de quem agiu (o editor da cena), como `quem` as le: o filtro de pessoa e a janela de hoje deixam so o que o caso fez. */
async function auditoria(c: Client, quem: string, k: CenaMural): Promise<any[]> {
  await comoLogin(c, quem);
  try {
    const f = { user_id: k.editor, de: new Date(Date.now() - 864e5).toISOString(), ate: new Date(Date.now() + 864e5).toISOString() };
    const r = await c.query(`SELECT public.auditoria_listar($1::jsonb, NULL, 200) AS j`, [JSON.stringify(f)]);
    return (r.rows[0].j.grupos as any[]).flatMap((g) => g.linhas);
  } finally {
    await semUsuario(c);
  }
}
const comChave = (ls: any[], chave: string): any => ls.find((l) => l.dados && Object.prototype.hasOwnProperty.call(l.dados, chave));
const redim = (c: Client, user: string, id: string, l: number, a: number, rev: number) =>
  chama(c, user, `SELECT public.mural_redimensionar_adesivo($1::uuid,$2::numeric,$3::numeric,$4::integer) AS j`, [id, l, a, rev]);
const mp = (k: CenaMural, nome: string): string => `${T}/mural/${k.colecao}/${nome}`;

// ───────────────────────────────────────────── os arquivos (texto) ─────────────────────────────────────────────
describe("Mural (Auditoria 991000): os 3 arquivos", () => {
  const mig = lerArquivo(M.mig);
  const down = lerArquivo(M.down);
  const drop = lerArquivo(M.downDrop);
  const sql650 = lerArquivo(AUDG_ARQUIVOS["650000"].mig);

  it("ASCII puro, 1 BEGIN e 1 COMMIT por arquivo, guarda, pos-condicao e RAISE so ASCII; sem \\i e sem comando fora do plano", () => {
    for (const [nome, s] of [["ida", mig], ["_down", down], ["_down_drop", drop]] as const) {
      expect(/[^\x00-\x7F]/.test(s), nome).toBe(false);
      expect((s.match(/^BEGIN;$/gm) ?? []).length, nome).toBe(1);
      expect((s.match(/^COMMIT;$/gm) ?? []).length, nome).toBe(1);
      expect(s, nome).toContain("DO $guarda$");
      expect(s, nome).toContain("SET LOCAL lock_timeout = '1500ms';");
      expect(s.replace(/--[^\n]*/g, ""), nome).not.toMatch(/\\i\s/);
    }
    expect(mig).toContain("DO $pos$");
    // so a funcao e o ACL: nenhuma tabela, gatilho, politica, ALTER nem DROP nas 3
    for (const [nome, s] of [["ida", mig], ["_down", down], ["_down_drop", drop]] as const) {
      expect(s.replace(/--[^\n]*/g, ""), nome).not.toMatch(/\b(CREATE TABLE|ALTER TABLE|DROP |CREATE POLICY|CREATE TRIGGER|DELETE FROM|UPDATE public\.|INSERT INTO)\b/);
    }
  });

  it("o texto da funcao na ida e a 650000 INTEIRA + 9 itens no fim da lista; o cabecalho pina o md5 de antes (650000) e o de depois", () => {
    const i = sql650.indexOf("-- _auditoria_numjson_ok\nCREATE OR REPLACE FUNCTION");
    const a650 = sql650.slice(i).replace(/^-- [^\n]*\n/, "");
    const f650 = a650.slice(0, a650.indexOf("\n$function$;") + 1) + "$function$\n";
    const j = mig.indexOf("-- _auditoria_numjson_ok\nCREATE OR REPLACE FUNCTION");
    const a991 = mig.slice(j).replace(/^-- [^\n]*\n/, "");
    const f991 = a991.slice(0, a991.indexOf("\n$function$;") + 1) + "$function$\n";
    expect(md5Texto(f650)).toBe(MD_650);
    expect(md5Texto(f991)).toBe(MD_991);
    // o texto vigente = o SUPERADO (a 650000 + as 9 chaves; o que a copia local teve) + UMA condicao (a Versao do card, no fim do RETURN)
    expect(f991.split(CONDICAO_VERSAO)).toHaveLength(2);
    expect(md5Texto(f991.replace(CONDICAO_VERSAO, ""))).toBe(MD5_991_SUPERADO);
    expect(f991.replace(CONDICAO_VERSAO, "").replace(/, 'mural_adesivos\.x'[^\]]*\]\)/, "])")).toBe(f650);
    expect(mig).toContain(`${SIG}   ANTES ${MD_650} (a da 650000)  DEPOIS ${MD_991}`);
  });

  it("o _down guarda o texto EXATO da 650000 (md5 de antes) e aceita so o DEPOIS, o SUPERADO (copia local) ou o ANTES; o _down_drop so confere", () => {
    expect(md5Texto(textoDoDown(down))).toBe(MD_650);
    expect(down).toContain(`'${MD_650}', '${MD_991}', '${MD5_991_SUPERADO}'`);
    expect(mig).toContain(`'${MD_650}', '${MD_991}', '${MD5_991_SUPERADO}'`);
    expect(down).toContain("mural_auditoria_down:");
    expect(drop).toContain("mural_auditoria_down_drop:");
    expect(mig).toContain("mural_auditoria_dep:");
  });
});

// ───────────────────────────────────────────── a ida ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (Auditoria 991000): a ida", () => {
  it("a funcao fica no md5 DEPOIS, pura, IMMUTABLE, sem DEFINER e com EXECUTE so para service_role (a mesma ACL de antes)", async () => {
    await cena(async (c) => {
      const antes = await um<any>(c, `SELECT p.proacl::text AS acl, p.prosecdef, p.provolatile, p.proconfig FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [SIG]);
      expect(await tenta(c, M.mig)).toBeNull();
      expect(await md5De(c, SIG)).toBe(MD_991);
      const depois = await um<any>(c, `SELECT p.proacl::text AS acl, p.prosecdef, p.provolatile, p.proconfig FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [SIG]);
      expect(depois).toEqual(antes);
      expect(depois).toMatchObject({ prosecdef: false, provolatile: "i", proconfig: ["search_path=public"] });
      const p = await um<any>(c, `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon, has_function_privilege('authenticated', $1, 'EXECUTE') AS auth,
                                         has_function_privilege('service_role', $1, 'EXECUTE') AS srv,
                                         EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure($1) AND a.grantee = 0) AS pub`, [SIG]);
      expect(p).toEqual({ anon: false, auth: false, srv: true, pub: false });
      expect(await muralViva(c, "991000")).toBe(true);
    });
  });

  it("as 9 chaves do Mural passam; o resto da lista segue (peso_kg), e o que NAO e do Mural continua fechado (rev, ordem, escondidas, dinheiro, a mesma chave em outra tabela)", async () => {
    await cena(async (c) => {
      for (const [t, k] of LISTA_9) expect(await ok(c, t, k), `${t}.${k} antes`).toBe(false);
      expect(await tenta(c, M.mig)).toBeNull();
      for (const [t, k] of LISTA_9) expect(await ok(c, t, k), `${t}.${k} depois`).toBe(true);
      expect(await ok(c, "mural_adesivos", "  x ")).toBe(true); // btrim, como antes
      expect(await ok(c, "modelos", "peso_kg")).toBe(true);
      // ficam escondidas
      for (const [t, k] of [["mural_adesivos", "rev"], ["mural_aparencia", "rev"], ["mural_referencias_arranjo", "rev"], ["mural_referencias_arranjo", "ordem"], ["mural_referencias_arranjo", "escondidas"]] as const) {
        expect(await ok(c, t, k), `${t}.${k}`).toBe(false);
      }
      // dinheiro e chave de outra tabela
      for (const [t, k] of [["modelos", "preco_venda"], ["modelos", "custo_peca_previsto"], ["produtos_acabados", "insumos_total"], ["parcelas", "valor"], ["modelos", "x"], ["modelos", "largura"],
        ["colecoes", "altura"], ["mural_vagas", "x"], ["mural_adesivos", "preco"], ["mural_adesivos", "X"], ["mural_adesivos", "largura_total"], ["mural_adesivos", ""], ["mural_adesivos", null], [null, "x"]] as const) {
        expect(await ok(c, t, k), `${t}.${k}`).toBe(false);
      }
    });
  });

  it("Versao do card (revisao final A-M1): a chave `Versao` de `modelos` deixa de sair oculta; so ela (outra tabela, outro rotulo e dinheiro seguem escondidos); o mascarador devolve o numero", async () => {
    await cena(async (c) => {
      const mascara = async (tabela: string, dados: unknown) => (await um<{ j: any }>(c, `SELECT public._auditoria_dados_mascarados($1, $2::jsonb) AS j`, [tabela, JSON.stringify(dados)])).j;
      // ANTES (texto da 650000): o numero da versao some
      expect(await ok(c, "modelos", VERSAO)).toBe(false);
      expect(await mascara("modelos", { [VERSAO]: { para: 2 } })).toEqual({ [VERSAO]: OC });
      expect(await tenta(c, M.mig)).toBeNull();
      // DEPOIS: a Versao do card aparece
      expect(await ok(c, "modelos", VERSAO)).toBe(true);
      expect(await ok(c, "modelos", `  ${VERSAO} `)).toBe(true); // btrim, como as outras
      expect(await mascara("modelos", { [VERSAO]: { para: 2 } })).toEqual({ [VERSAO]: { para: 2 } });
      // e o dinheiro na MESMA linha continua oculto
      expect(await mascara("modelos", { [VERSAO]: { para: 2 }, "Pre\u00e7o": { para: 49.9 }, Custo: { para: 12 }, preco_venda: { de: 10, para: 12.5 }, "Coleção": { para: "Verao" } })).toEqual({
        [VERSAO]: { para: 2 }, "Pre\u00e7o": OC, Custo: OC, preco_venda: OC, "Coleção": { para: "Verao" },
      });
      // o par e EXATO: outra tabela, outra grafia e outro rotulo continuam escondidos
      for (const [t, k] of [["produtos_acabados", VERSAO], ["mural_adesivos", VERSAO], ["modelo_grades", VERSAO], ["modelos", "Versao"], ["modelos", "VERS\u00c3O"], ["modelos", "versao_real"], ["modelos", `${VERSAO} do preco`],
        ["modelos", `Tecido 1 \u00b7 ${VERSAO}`], ["modelos", "Pre\u00e7o"], ["modelos", "Custo"], ["modelos", "Total"], [null, VERSAO], ["modelos", null]] as const) {
        expect(await ok(c, t, k), `${t}.${k}`).toBe(false);
      }
      // a coluna `versao` ja passava e segue passando; as 9 chaves do Mural nao mudaram
      expect(await ok(c, "modelos", "versao")).toBe(true);
      for (const [t, k] of LISTA_9) expect(await ok(c, t, k), `${t}.${k}`).toBe(true);
    });
  });

  it("o texto SUPERADO (md5 d5137cad, o da copia local): a ida o troca pelo DEPOIS e o _down o devolve ao ANTES da 650000 (nada precisa ser desfeito antes)", async () => {
    await cena(async (c) => {
      const mig = lerArquivo(M.mig);
      const j = mig.indexOf("-- _auditoria_numjson_ok\nCREATE OR REPLACE FUNCTION");
      const a = mig.slice(j).replace(/^-- [^\n]*\n/, "");
      const textoNovo = a.slice(0, a.indexOf("\n$function$;") + "\n$function$;".length);
      const poSuperado = async () => {
        await semUsuario(c);
        await c.query(textoNovo.replace(CONDICAO_VERSAO, "")); // CREATE OR REPLACE: a ACL e o dono ficam
        expect(await md5De(c, SIG)).toBe(MD5_991_SUPERADO);
        expect(await ok(c, "modelos", VERSAO)).toBe(false);
        expect(await ok(c, "mural_adesivos", "x")).toBe(true); // o superado ja tinha as 9 chaves
      };
      await poSuperado();
      expect(await tenta(c, M.mig)).toBeNull();
      expect(await md5De(c, SIG)).toBe(MD_991);
      expect(await ok(c, "modelos", VERSAO)).toBe(true);
      await poSuperado();
      expect(await tenta(c, M.down)).toBeNull();
      expect(await md5De(c, SIG)).toBe(MD_650);
      expect(await muralViva(c, "991000")).toBe(false);
      // o helper do harness tambem desfaz o superado (a copia local, ate o coordenador atualizar)
      await poSuperado();
      await desfazMuralAreaSePreciso(c);
      expect(await md5De(c, SIG)).toBe(MD_650);
    });
  });

  it("idempotente: reaplicar sobre o DEPOIS nao muda nada", async () => {
    await cena(async (c) => {
      expect(await tenta(c, M.mig)).toBeNull();
      expect(await tenta(c, M.mig)).toBeNull();
      expect(await md5De(c, SIG)).toBe(MD_991);
    });
  });

  it("recusa texto desconhecido (outra frente mexeu) e funcao ausente, sem mudar nada", async () => {
    await cena(async (c) => {
      await semUsuario(c);
      await c.query(`CREATE OR REPLACE FUNCTION public._auditoria_numjson_ok(_tabela text, _chave text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$ SELECT true $$`);
      const estranho = await md5De(c, SIG);
      expect(estranho).not.toBe(MD_650);
      const e = await tenta(c, M.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("mural_auditoria_dep");
      expect(e?.message).toContain("texto inesperado");
      expect(await md5De(c, SIG)).toBe(estranho);
      await c.query(`DROP FUNCTION public._auditoria_numjson_ok(text, text)`);
      const e2 = await tenta(c, M.mig);
      expect(e2?.code).toBe("P0001");
      expect(e2?.message).toContain("mural_auditoria_dep");
      expect(e2?.message).toContain("ausente");
      expect(await md5De(c, SIG)).toBeNull();
    });
  });
});

// ───────────────────────────────────────────── a Auditoria, como cada perfil ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (Auditoria 991000): o que cada perfil enxerga", () => {
  it("adesivo: mover e esticar - quem nao ve custo passa a ver x, y, largura e altura (antes: oculto); quem ve custo ve igual nas duas", async () => {
    await cena(async (c, k) => {
      const { id, rev } = await criaAdesivo(c, k.editor, k, { texto: "Botao da gola", x: 10, y: 20 });
      const mover = await adesivo(c, k.editor, k, { id, x: 33, y: 44, texto: "Botao da gola", rev });
      expect(mover.ok).toBe(true);
      expect((await redim(c, k.editor, id, 200, 150, rev + 1)).ok).toBe(true);

      // ANTES da 991000: a pessoa que so le a Auditoria ve "valor escondido" (o que o dono mandou corrigir); o admin da loja ve tudo
      let ver = await auditoria(c, VER, k);
      expect(comChave(ver, "x").dados.x).toEqual(OC);
      expect(comChave(ver, "y").dados.y).toEqual(OC);
      expect(comChave(ver, "largura").dados.largura).toEqual(OC);
      expect(comChave(ver, "altura").dados.altura).toEqual(OC);
      let adm = await auditoria(c, k.admin, k);
      expect(comChave(adm, "x").dados).toMatchObject({ x: { de: 10, para: 33 }, y: { de: 20, para: 44 } });
      expect(comChave(adm, "largura").dados).toMatchObject({ largura: { de: null, para: 200 }, altura: { de: null, para: 150 } });

      // DEPOIS: a MESMA linha, os mesmos valores para os dois
      expect(await tenta(c, M.mig)).toBeNull();
      ver = await auditoria(c, VER, k);
      expect(comChave(ver, "x").dados).toMatchObject({ x: { de: 10, para: 33 }, y: { de: 20, para: 44 } });
      expect(comChave(ver, "largura").dados).toMatchObject({ largura: { de: null, para: 200 }, altura: { de: null, para: 150 } });
      expect(comChave(ver, "x").oculto).toBe(false);
      expect(comChave(ver, "largura").oculto).toBe(false);
      adm = await auditoria(c, k.admin, k);
      expect(comChave(adm, "x").dados).toMatchObject({ x: { de: 10, para: 33 }, y: { de: 20, para: 44 } });
      expect(comChave(adm, "largura").dados).toMatchObject({ largura: { de: null, para: 200 }, altura: { de: null, para: 150 } });
    });
  });

  it("fotos de referencia: salvar - quem nao ve custo passa a ver a contagem e as listas (escondeu, voltou a mostrar, adicionou, removeu); antes: oculto", async () => {
    await cena(async (c, k) => {
      const m1 = mp(k, "m1.jpg");
      const m2 = mp(k, "m2.jpg");
      // 1o salvar: sobe m1 e m2, esconde uma foto de card; 2o: esconde outra, volta a mostrar a 1a, tira m1
      const r1 = jDe<any>(await salvaRef(c, k.editor, k, { ordem: ["cards/a.jpg", m1, m2, "cards/b.jpg"], escondidas: ["cards/a.jpg"], adicionar: [m1, m2] }));
      const m1id = r1.adicionados.find((x: any) => x.path === m1).id;
      jDe(await salvaRef(c, k.editor, k, { ordem: ["cards/a.jpg", m2, "cards/b.jpg"], escondidas: ["cards/b.jpg"], remover: [m1id], rev: r1.rev }));

      const eFoto = (ls: any[]) => ls.filter((l) => l.dados && Object.prototype.hasOwnProperty.call(l.dados, "fotos_na_ordem"));
      let ver = eFoto(await auditoria(c, VER, k));
      expect(ver).toHaveLength(2);
      for (const l of ver) {
        for (const chave of ["fotos_na_ordem", "escondeu", "voltou_a_mostrar", "adicionou", "removeu"]) expect(l.dados[chave], chave).toEqual(OC);
      }
      await tenta(c, M.mig);
      const adm = eFoto(await auditoria(c, k.admin, k));
      ver = eFoto(await auditoria(c, VER, k));
      expect(ver).toHaveLength(2);
      // a quem ve custo o registro e o mesmo de sempre; a quem nao ve passa a ser IGUAL ao dele
      expect(ver.map((l) => l.dados)).toEqual(adm.map((l) => l.dados));
      const [a, b] = adm.map((l) => l.dados).sort((x, y) => (x.adicionou.length < y.adicionou.length ? 1 : -1));
      // `fotos_na_ordem` conta as fotos que APARECEM (as escondidas saem da ordem): 1o salvar = m1, m2 e cards/b (cards/a escondida); 2o = cards/a e m2 (cards/b escondida, m1 removida)
      expect(a).toMatchObject({ fotos_na_ordem: 3, escondeu: ["cards/a.jpg"], voltou_a_mostrar: [], adicionou: [m1, m2], removeu: [] });
      expect(b).toMatchObject({ fotos_na_ordem: 2, escondeu: ["cards/b.jpg"], voltou_a_mostrar: ["cards/a.jpg"], adicionou: [], removeu: [m1] });
      expect(typeof a.colecao_id).toBe("string"); // a chave que ja aparecia continua aparecendo
    });
  });

  it("Repeticao criada pela vaga do Mural (revisao final A-M1): quem nao ve custo passa a ver a Versao do card (antes: oculto); quem ve custo ve igual nas duas", async () => {
    await cena(async (c, k) => {
      const vaga = sucesso<string>(await chama(c, k.editor, `SELECT public.mural_criar_vaga($1::uuid,$2::uuid,$3::text,$4::text,$5::uuid,$6::text) AS id`, [k.colecao, k.subA, "2", "repeticao", k.artigo, null]));
      // o card que o Duplicar cria no lugar da vaga: interno, versao 2, filho de k.card, mesma colecao, semana "2" e subcolecao "A"
      const card = await semJwt(c, async () => {
        const r = await um<{ id: string }>(
          c,
          `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao, modelo_base_id, semana, subcolecao) VALUES ($1, 'MURAL dup auditoria', 'interno', $2, 2, $3, '2', 'A') RETURNING id`,
          [T, k.colecao, k.card],
        );
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [r.id]);
        return r.id;
      });
      expect((await chama(c, k.editor, `SELECT public.mural_vaga_concluir($1::uuid,$2::uuid)`, [vaga, card])).ok).toBe(true);
      const daVersao = (ls: any[]) => ls.find((l) => l.dados && Object.prototype.hasOwnProperty.call(l.dados, VERSAO) && l.registro_id === card);

      // ANTES: o texto da 650000 esconde o numero (e so ele: a colecao e o lancamento ja apareciam)
      let ver = await auditoria(c, VER, k);
      expect(daVersao(ver).dados[VERSAO]).toEqual(OC);
      expect(daVersao(ver).dados["Lan\u00e7amento"]).toEqual({ para: "2" });
      let adm = await auditoria(c, k.admin, k);
      expect(daVersao(adm).dados[VERSAO]).toEqual({ para: 2 });
      // o Historico do produto (o que a estilista abre no card): a leitora do Planejamento, sem custos, tambem ve o numero escondido
      const historico = async (user: string) => {
        const evs = jDe<any[]>(await chama(c, user, `SELECT public.historico_modelo($1::uuid) AS j`, [card]));
        return evs.find((e) => e.dados && Object.prototype.hasOwnProperty.call(e.dados, VERSAO));
      };
      expect((await historico(k.leitor)).dados[VERSAO]).toEqual(OC);
      expect((await historico(k.admin)).dados[VERSAO]).toEqual({ para: 2 });

      // DEPOIS: a MESMA linha, o mesmo numero para os dois
      expect(await tenta(c, M.mig)).toBeNull();
      ver = await auditoria(c, VER, k);
      adm = await auditoria(c, k.admin, k);
      expect(daVersao(ver).dados[VERSAO]).toEqual({ para: 2 });
      expect(daVersao(ver).oculto).toBe(false);
      expect(daVersao(ver).dados).toEqual(daVersao(adm).dados);
      // e no Historico do produto: a leitora sem custos ve o mesmo que o admin (o banco devolve a linha ja mascarada; o site nao a esconde de novo: caso do mascara.ts)
      expect((await historico(k.leitor)).dados[VERSAO]).toEqual({ para: 2 });
      expect((await historico(k.leitor)).dados).toEqual((await historico(k.admin)).dados);
    });
  });

  it("dinheiro de verdade continua oculto: na MESMA linha, x passa e preco/valor/numero desconhecido somem; `x` de outra tabela nao passa; quem ve custo ve tudo", async () => {
    await cena(async (c, k) => {
      expect(await tenta(c, M.mig)).toBeNull();
      const ins = (tab: string, dados: unknown, min: number) =>
        c.query(
          `INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, created_at, verbo)
           VALUES ($1, $2, 'Mural editor', 'editar', 'Teste', $3, gen_random_uuid(), 'Editou Teste', $4::jsonb, now() + ($5 || ' minutes')::interval, 'editou')`,
          [T, k.editor, tab, JSON.stringify(dados), String(min)],
        );
      await ins("mural_adesivos", { x: { de: 1, para: 2 }, preco: { de: 5, para: 6 }, custo_total: { de: 7, para: 8 }, zz_numero_novo: { de: 1, para: 2 }, rev: { de: 1, para: 2 }, texto: { de: "a", para: "b" } }, 1);
      await ins("modelos", { x: { de: 1, para: 2 }, preco_venda: { de: 10, para: 12.5 }, custo_peca_previsto: { de: 30, para: 31 }, peso_kg: { de: 1, para: 2 } }, 2);
      await ins("parcelas", { valor: { de: 100, para: 120 }, numero_parcela: { de: 1, para: 2 } }, 3);
      const ver = await auditoria(c, VER, k);
      const doAdesivo = ver.find((l) => l.tabela === "mural_adesivos" && l.dados?.zz_numero_novo);
      expect(doAdesivo.dados).toEqual({ x: { de: 1, para: 2 }, preco: OC, custo_total: OC, zz_numero_novo: OC, rev: OC, texto: { de: "a", para: "b" } });
      const doModelo = ver.find((l) => l.tabela === "modelos" && l.dados?.preco_venda);
      expect(doModelo.dados).toEqual({ x: OC, preco_venda: OC, custo_peca_previsto: OC, peso_kg: { de: 1, para: 2 } });
      const daParcela = ver.find((l) => l.tabela === "parcelas");
      expect(daParcela.dados).toEqual({ valor: OC, numero_parcela: { de: 1, para: 2 } });
      expect(JSON.stringify(ver)).not.toMatch(/12\.5|"custo_peca_previsto":\{"de":30/);
      // quem ve custo recebe tudo, como antes
      const adm = await auditoria(c, k.admin, k);
      expect(adm.find((l) => l.tabela === "modelos" && l.dados?.preco_venda).dados).toMatchObject({ preco_venda: { de: 10, para: 12.5 }, custo_peca_previsto: { de: 30, para: 31 } });
      expect(adm.find((l) => l.tabela === "mural_adesivos" && l.dados?.zz_numero_novo).dados).toMatchObject({ preco: { de: 5, para: 6 }, rev: { de: 1, para: 2 } });
    });
  });
});

// ───────────────────────────────────────────── os inversos ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (Auditoria 991000): o _down e o _down_drop", () => {
  it("_down: devolve o texto EXATO da 650000 (md5, ACL), os adesivos voltam a sair ocultos para quem nao ve custo e nenhum registro muda; reaplicar a ida volta a mostrar", async () => {
    await cena(async (c, k) => {
      const { id, rev } = await criaAdesivo(c, k.editor, k, { x: 10, y: 20 });
      await adesivo(c, k.editor, k, { id, x: 33, y: 44, rev });
      const acl0 = (await um<any>(c, `SELECT proacl::text AS acl FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG])).acl;
      const reg0 = (await linhas(c, `SELECT count(*)::int AS n FROM public.audit_log WHERE user_id = $1`, [k.editor]))[0].n;
      expect(await tenta(c, M.mig)).toBeNull();
      expect(comChave(await auditoria(c, VER, k), "x").dados.x).toEqual({ de: 10, para: 33 });

      expect(await tenta(c, M.down)).toBeNull();
      expect(await md5De(c, SIG)).toBe(MD_650);
      expect((await um<any>(c, `SELECT proacl::text AS acl FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG])).acl).toBe(acl0);
      expect(await muralViva(c, "991000")).toBe(false);
      expect(comChave(await auditoria(c, VER, k), "x").dados.x).toEqual(OC); // a mesma linha volta a sair oculta
      expect((await linhas(c, `SELECT count(*)::int AS n FROM public.audit_log WHERE user_id = $1`, [k.editor]))[0].n).toBe(reg0);
      for (const [t, kk] of LISTA_9) expect(await ok(c, t, kk), `${t}.${kk}`).toBe(false);
      // idempotente (ja no antes) e a ida volta a funcionar
      expect(await tenta(c, M.down)).toBeNull();
      expect(await md5De(c, SIG)).toBe(MD_650);
      expect(await tenta(c, M.mig)).toBeNull();
      expect(comChave(await auditoria(c, VER, k), "x").dados.x).toEqual({ de: 10, para: 33 });
    });
  });

  it("_down: funcao ausente = nada a devolver (nao a recria); texto desconhecido = recusa P0001 mural_auditoria_down e nada muda", async () => {
    await cena(async (c) => {
      expect(await tenta(c, M.mig)).toBeNull();
      await c.query(`CREATE OR REPLACE FUNCTION public._auditoria_numjson_ok(_tabela text, _chave text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$ SELECT false $$`);
      const estranho = await md5De(c, SIG);
      const e = await tenta(c, M.down);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("mural_auditoria_down");
      expect(await md5De(c, SIG)).toBe(estranho);
      await c.query(`DROP FUNCTION public._auditoria_numjson_ok(text, text)`);
      expect(await tenta(c, M.down)).toBeNull();
      expect(await md5De(c, SIG)).toBeNull();
    });
  });

  it("_down_drop: so confere - recusa com a ida viva, passa depois do _down (e com a funcao ausente) e nunca muda a funcao", async () => {
    await cena(async (c) => {
      expect(await tenta(c, M.mig)).toBeNull();
      const e = await tenta(c, M.downDrop);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("mural_auditoria_down_drop");
      expect(await md5De(c, SIG)).toBe(MD_991);
      expect(await tenta(c, M.down)).toBeNull();
      expect(await tenta(c, M.downDrop)).toBeNull();
      expect(await md5De(c, SIG)).toBe(MD_650);
      await c.query(`DROP FUNCTION public._auditoria_numjson_ok(text, text)`);
      expect(await tenta(c, M.downDrop)).toBeNull();
    });
  });

  it("LIFO: com a ida viva o texto da funcao CITA as tabelas do Mural (o _down_drop da 950000 recusa ate o _down desta rodar) e o _down da 650000 recusa; depois do _down desta ambos seguem", async () => {
    await cena(async (c) => {
      expect(await tenta(c, M.mig)).toBeNull();
      const cita = async () => (await um<any>(c, `SELECT p.prosrc ~ '\\y(mural_adesivos|mural_referencias|mural_referencias_arranjo|mural_aparencia)\\y' AS cita FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [SIG])).cita;
      expect(await cita()).toBe(true);
      // o _down da 650000 so desfaz sobre o texto dela: com o Mural no texto (area E numjson) recusa e nada muda
      const down650 = AUDG_ARQUIVOS["650000"].down;
      const e = await tenta(c, down650);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("audg650_down_texto");
      // o helper do harness desfaz na ordem certa (991000, depois a 950000) e a 650000 volta a poder ser desfeita
      await desfazMuralAreaSePreciso(c);
      expect(await md5De(c, SIG)).toBe(MD_650);
      expect(await cita()).toBe(false);
      expect(await tenta(c, down650)).toBeNull();
      expect(await md5De(c, SIG)).toBeNull(); // a 650000 apagou as 21 funcoes
    });
  });
});
