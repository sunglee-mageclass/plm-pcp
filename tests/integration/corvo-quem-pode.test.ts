// CORVO (Fase 1) T3 - banco: migration 20261231380000_corvo_quem_pode (+ `_down` em supabase/rollback/) = as 2 funcoes NOVAS (so catalogo):
//   public._corvo_mapa_permissao()                        - o mapa condicao -> permissao (3 pernas + 2 variantes por contexto), ESPELHO de `src/lib/corvo/permissao.ts`;
//   public.corvo_quem_pode(_modelo_id uuid, _condicoes text[]) -> jsonb { "<condicao>": ["Nome", ...] } - quem (NOMES, ate 3) da MESMA loja pode no lugar do chamador.
// SO na copia local (ehBancoLocal), cada caso em txn revertida (withTx); a migration e aplicada DENTRO da txn pelo harness (aplicarArquivo: sem BEGIN/COMMIT, NUNCA \i) e a copia NAO a recebe
// de forma permanente por este arquivo. Palco 100% semeado na txn (usuarios, permissoes, modelo novo com a pendencia forcada e conferida pelo core do kanban) - nada depende de id da copia.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semUsuario, semJwt, um, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { sem999600 } from "./obrig-helpers";
import { MAPA_999940 } from "./posf-helpers";
import { PAGINA_DA_CONDICAO, PAGINAS_SEM_BYPASS_ADMIN, regraDoItem, type RegraPagina } from "@/lib/corvo/permissao";
import { CONDICAO_KEYS } from "@/lib/kanban-condicoes";

const RODA = hasDb && ehBancoLocal();
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
export const CORVO_MIG = "supabase/migrations/20261231380000_corvo_quem_pode.sql";
export const CORVO_DOWN = "supabase/rollback/20261231380000_corvo_quem_pode_down.sql";
const SIG_Q = "public.corvo_quem_pode(uuid,text[])";
const SIG_M = "public._corvo_mapa_permissao()";
const lerArq = (rel: string) => readFileSync(ROOT + rel, "utf8");
const ASCII = /^[\x00-\x7F]*$/;

const PLAN = "criacao_planejamento";
const DEV = "criacao_desenvolvimento";
const PRECO = "criacao_planejamento:preco_venda";
const CUSTOS = "criacao_planejamento:custos";

const uid = (n: number) => `c3800000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const U = {
  chama: uid(1), // so VE Planejamento e Desenvolvimento (abre o Sheet), nao edita nada
  gleice: uid(2), // edita DEV + producao_explosao
  marina: uid(3), // edita DEV + PLAN + preco_venda + producao_servico_aprovacao; VE custos do Planejamento
  paulo: uid(4), // tenant_admin
  davi: uid(5), // edita DEV
  plano: uid(6), // edita PLAN (so)
  sem: uid(7), // nenhuma permissao
  gleiceMaiusc: uid(8), // nome "GLEICE" (repetido sem diferenciar caixa), edita DEV
  vazio: uid(9), // nome so de espacos, edita DEV
  zuleica: uid(10), // INATIVA, com tudo
  sup: uid(11), // super_admin da loja, com tudo
  outra: uid(12), // de OUTRA loja, com tudo
  papel: uid(13), // permissao so pelo PAPEL (DEV)
  negada: uid(14), // papel com DEV + excecao do usuario que nega
  sup2: uid(15), // super_admin da loja que so VE PLAN/DEV (a porta abre; so o `eh_super` o faz poder)
  lanca: uid(16), // edita so `producao_lancamentos` (Lancar pelo servidor, sem Planejamento)
  etapas: uid(17), // edita so `producao_etapas` (PCP > Etapas)
  aprova: uid(18), // edita `producao_servico_aprovacao` e NAO abre o Sheet (nao ve Planejamento nem Desenvolvimento)
  inativo: uid(19), // INATIVO, so VE Planejamento e Desenvolvimento (como o Chamador)
} as const;

type Pg = Client;

async function semeia(c: Pg): Promise<{ outroTenant: string }> {
  const outroTenant = (await um<{ id: string }>(c, "SELECT id FROM public.tenants WHERE id <> $1 LIMIT 1", [T])).id;
  await semJwt(c, async () => {
    // isola a loja de teste: ninguem da copia entra na conta (so quem este teste semeia)
    await c.query("UPDATE public.users SET ativo = false WHERE tenant_id = $1", [T]);
    // modulos que as condicoes de outra tela/Explosao exigem (a txn reverte)
    await c.query(
      `UPDATE public.tenant_config SET modules = modules || '{"criacao":true,"entrada_saida":true,"producao":true,"otb":true}'::jsonb WHERE tenant_id = $1`,
      [T],
    );
    const mk = async (id: string, nome: string, tenant: string, ativo = true) => {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role, ativo) VALUES ($1, $2, $3, $4, 'user', $5)
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome, ativo = excluded.ativo`,
        [id, tenant, `${id}@teste.corvo`, nome, ativo],
      );
    };
    await mk(U.chama, "Chamador", T);
    await mk(U.gleice, "Gleice", T);
    await mk(U.marina, "Marina", T);
    await mk(U.paulo, "Paulo", T);
    await mk(U.davi, "Davi", T);
    await mk(U.plano, "Plano", T);
    await mk(U.sem, "Semacesso", T);
    await mk(U.gleiceMaiusc, "GLEICE", T);
    await mk(U.vazio, "   ", T);
    await mk(U.zuleica, "Zuleica", T, false);
    await mk(U.sup, "Superior", T);
    await mk(U.outra, "Outraloja", outroTenant);
    await mk(U.papel, "Papelao", T);
    await mk(U.negada, "Negada", T);
    await mk(U.sup2, "Superdois", T);
    await mk(U.lanca, "Lancador", T);
    await mk(U.etapas, "Etapista", T);
    await mk(U.aprova, "Aprovador", T);
    await mk(U.inativo, "Inativo", T, false);
    const perm = async (u: string, pagina: string, ver: boolean, editar: boolean) =>
      c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, (SELECT tenant_id FROM public.users WHERE id = $1), $2, $3, $4)`,
        [u, pagina, ver, editar],
      );
    await perm(U.chama, PLAN, true, false);
    await perm(U.chama, DEV, true, false);
    await perm(U.sup2, PLAN, true, false);
    await perm(U.sup2, DEV, true, false);
    await perm(U.inativo, PLAN, true, false);
    await perm(U.inativo, DEV, true, false);
    await perm(U.lanca, "producao_lancamentos", true, true);
    await perm(U.etapas, "producao_etapas", true, true);
    await perm(U.aprova, "producao_servico_aprovacao", true, true);
    for (const u of [U.gleice, U.davi, U.gleiceMaiusc, U.vazio]) await perm(u, DEV, true, true);
    await perm(U.gleice, "producao_explosao", true, true);
    for (const p of [DEV, PLAN, PRECO, "producao_servico_aprovacao"]) await perm(U.marina, p, true, true);
    await perm(U.marina, CUSTOS, true, false);
    await perm(U.plano, PLAN, true, true);
    for (const u of [U.zuleica, U.sup, U.outra]) for (const p of [DEV, PLAN, PRECO, "producao_explosao", "producao_cq"]) await perm(u, p, true, true);
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin')`, [U.paulo]);
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'super_admin')`, [U.sup]);
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'super_admin')`, [U.sup2]);
  });
  return { outroTenant };
}

/** Modelo NOVO da loja de teste, sem nada preenchido (todas as condicoes pendentes), da origem pedida. */
async function criaModelo(c: Pg, origem: "interno" | "revenda" | "importado" = "interno", tenant: string = T): Promise<string> {
  return semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'Corvo T3', $2) RETURNING id`, [tenant, origem])).id);
}

/** O mapa de condicoes do core do kanban para o modelo (como postgres): a fonte da pendencia. */
async function cond(c: Pg, modelo: string, tenant: string = T): Promise<Record<string, boolean>> {
  return (await um<{ v: Record<string, boolean> }>(c, `SELECT public._avaliar_condicoes_kanban_core($1::uuid, ARRAY[$2::uuid]) -> $2::text AS v`, [tenant, modelo])).v;
}
/** Falha ALTO se o palco nao montou: toda chave pedida tem de estar pendente (false) no core. */
async function exigePendentes(c: Pg, modelo: string, chaves: string[]): Promise<void> {
  const m = await cond(c, modelo);
  for (const k of chaves) expect(m[k], `palco: ${k} deveria estar PENDENTE no core do kanban`).toBe(false);
}

/** Chama a RPC como `authenticated` (PostgREST real) com o JWT de `quem` (null = sem JWT). Sempre volta ao savepoint. */
async function quemPode(c: Pg, quem: string | null, modelo: string | null, chaves: string[] | null): Promise<Record<string, string[]>> {
  await c.query("SAVEPOINT corvo_q");
  try {
    if (quem) await comoUsuario(c, quem);
    else await semUsuario(c);
    await c.query("SET LOCAL ROLE authenticated");
    return (await um<{ r: Record<string, string[]> }>(c, "SELECT public.corvo_quem_pode($1::uuid, $2::text[]) AS r", [modelo, chaves])).r;
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT corvo_q");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT corvo_q");
  }
}

type Res<T> = { ok: true; v: T } | { ok: false; code: string; msg: string };
async function tenta<R>(c: Pg, fn: () => Promise<R>): Promise<Res<R>> {
  await c.query("SAVEPOINT corvo_t");
  try {
    const v = await fn();
    await c.query("RELEASE SAVEPOINT corvo_t");
    return { ok: true, v };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT corvo_t");
    await c.query("RELEASE SAVEPOINT corvo_t");
    return { ok: false, code: e.code, msg: e.message };
  }
}

const MD5_MAPA_POS_840 = "de4777887b0c2c383768f1126f79a1d7";
const MD5_MAPA_POS_910 = "a87d9ea9b4394d0d127f048595b61a4e";
/** O mapa com as 4 chaves da Integracao (999600, Task 16): a copia local o tem; o `aplica` o trata como "ja vivo" (a 380000 nao reaplica por cima). */
const MD5_MAPA_999600 = "e898ff8e56a713f43c57f321d782c492";
/** O mapa com `ajustes_prova_resolvidos` (999940, pos-F): por cima da 999600; o `aplica` tambem o trata como "ja vivo". */
const MD5_MAPA_999940 = MAPA_999940;
const DOWN_910 = "supabase/rollback/20261231910000_requisitos_kanban_todos_campos_pa_pi_down.sql";
const DOWN_850 = "supabase/rollback/20261231850000_data_lancamento_real_exportar_relatorio_down.sql";
const DOWN_840 = "supabase/rollback/20261231840000_modelos_data_lancamento_real_down.sql";
const DOWN_930 = "supabase/rollback/20261231930000_exportar_produto_movimentacoes_down.sql";
const MD5_EXPORTAR_930 = "c5b32435187427cea1953014b563891e";

async function voltar840SeViva(c: Pg): Promise<void> {
  // a 999600 redefine o mapa (910000) e o avaliador do kanban POR CIMA: o `_down` da 910000 recusa com ela viva. Sai ANTES (LIFO). NAO ha "reaplicar depois" nos 2 testes que chamam isto (a cadeia desce ate a 380000 e a guarda da
  // 999600 exige os textos da 910000): o ROLLBACK da txn do `withTx` devolve a copia ao estado vivo.
  await sem999600(c);
  if ((await md5Fn(c, SIG_M)) === MD5_MAPA_POS_910) {
    await aplicarArquivo(c, DOWN_910);
  }
  if ((await md5Fn(c, SIG_M)) !== MD5_MAPA_POS_840) return;
  // a 930000 (Exportar: movimentacoes do produto) redefine `_exportar_produtos_core` POR CIMA da 850000: com ela viva o `_down` da 850000 recusa (texto desconhecido). Sai ANTES (LIFO); no-op se nao esta viva (o `_down` aceita o texto da 850000).
  if ((await md5Fn(c, "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)")) === MD5_EXPORTAR_930) await aplicarArquivo(c, DOWN_930);
  await c.query("SAVEPOINT sp_corvo_850");
  try {
    await aplicarArquivo(c, DOWN_850);
    await c.query("RELEASE SAVEPOINT sp_corvo_850");
  } catch {
    await c.query("ROLLBACK TO SAVEPOINT sp_corvo_850");
    await c.query("RELEASE SAVEPOINT sp_corvo_850");
  }
  await aplicarArquivo(c, DOWN_840);
}

/** `SET LOCAL` da migration vale para a txn inteira: devolve ao normal da suite (como os helpers das outras frentes). */
async function aplica(c: Pg, forcar380 = false): Promise<void> {
  try {
    const m = await md5Fn(c, SIG_M);
    if (!forcar380 && (m === MD5_MAPA_POS_840 || m === MD5_MAPA_POS_910 || m === MD5_MAPA_999600 || m === MD5_MAPA_999940)) return;
    await aplicarArquivo(c, CORVO_MIG);
  } finally {
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
  }
}
async function aplicaDown(c: Pg): Promise<void> {
  try {
    await aplicarArquivo(c, CORVO_DOWN);
  } finally {
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
  }
}

const md5Fn = async (c: Pg, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;

/** Os md5 DEPOIS do cabecalho ACCEPTED-MD5 de um arquivo: { assinatura -> depois }. Cada funcao NOVA tem `ANTES  (ausente: funcao NOVA)`. */
function cabecalhoMd5(texto: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /^--   (public\.\S+)\n--     ANTES  \(ausente: funcao NOVA\)\n--     DEPOIS ([0-9a-f]{32})$/gm;
  for (const m of texto.matchAll(re)) out[m[1]] = m[2];
  return out;
}

// ----------------------------------------------------------------------------------------------------------------------------------
// o lado TS do anti-drift: as regras de `permissao.ts` normalizadas e o contexto
// ----------------------------------------------------------------------------------------------------------------------------------
type RegraN = { qualquer: string[]; todas: string[]; verQualquer: string[] };
const ord = (a?: readonly string[]) => [...(a ?? [])].sort();
const norm = (r: RegraPagina | undefined): RegraN | undefined => (r ? { qualquer: ord(r.qualquer), todas: ord(r.todas), verQualquer: ord(r.verQualquer) } : undefined);

type MapaLinha = { condicao: string; variante: string; perna: string; pagina: string };
function regraDoMapa(linhas: MapaLinha[], key: string, variante: string): RegraN {
  const r: RegraN = { qualquer: [], todas: [], verQualquer: [] };
  for (const l of linhas) {
    if (l.condicao !== key || l.variante !== variante) continue;
    if (l.perna === "qualquer") r.qualquer.push(l.pagina);
    else if (l.perna === "todas") r.todas.push(l.pagina);
    else if (l.perna === "ver_qualquer") r.verQualquer.push(l.pagina);
    else throw new Error(`perna desconhecida no mapa: ${l.perna}`);
  }
  r.qualquer.sort();
  r.todas.sort();
  r.verQualquer.sort();
  return r;
}
/** A variante que o servidor escolhe para (key, contexto): a de revenda vence a sem_otb; sem variante ativa = a base (''). */
function varianteAtiva(linhas: MapaLinha[], key: string, origem: string | null | undefined, otb: boolean | undefined): string {
  const tem = (v: string) => linhas.some((l) => l.condicao === key && l.variante === v);
  if (origem === "revenda" && tem("revenda")) return "revenda";
  if (otb === false && tem("sem_otb")) return "sem_otb";
  return "";
}

describe.skipIf(!RODA)("Corvo T3 - corvo_quem_pode / _corvo_mapa_permissao (so a copia local, txn revertida)", () => {
  // ================================================================================================================================
  // 1) ANTI-DRIFT SQL x TS
  // ================================================================================================================================
  it("anti-drift: o mapa SQL == `regraDoItem` do TS para TODA chave em TODO contexto (origem x OTB); as variantes so existem onde o TS difere; mesmas chaves (catalogo + 4 da Integracao + 3 pseudo)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const linhas = (await c.query<MapaLinha>(`SELECT condicao, variante, perna, pagina FROM public._corvo_mapa_permissao()`)).rows;
      expect(linhas.length).toBeGreaterThan(40);
      // sem linha repetida
      const ids = linhas.map((l) => `${l.condicao}|${l.variante}|${l.perna}|${l.pagina}`);
      expect(new Set(ids).size, "linha repetida no mapa").toBe(ids.length);
      // as chaves: as do TS, e as do catalogo do kanban (37) + as 3 pseudo-chaves
      const chavesSql = [...new Set(linhas.map((l) => l.condicao))].sort();
      expect(chavesSql).toEqual(Object.keys(PAGINA_DA_CONDICAO).sort());
      expect(CONDICAO_KEYS.length).toBe(62); // pos-F: + `ajustes_prova_resolvidos` (o mapa SQL dela vem da 999940: rode com `POSF_TXN=1`)
      for (const k of CONDICAO_KEYS) expect(chavesSql, `condicao do catalogo sem regra no mapa: ${k}`).toContain(k);
      // fora do catalogo do kanban: as 3 pseudo-chaves e as 4 campos da Integracao (999600, Task 16: o mapa SQL ganhou as 4; a RPC as ignorava)
      expect(chavesSql.filter((k) => !CONDICAO_KEYS.includes(k)).sort()).toEqual(["__sheet_compartilhado", "__sheet_dev", "__sheet_plan", "cor_apelido_definida", "cor_base_definida", "preco_custo_calculado", "ref_sku_definidos"].sort());
      // variantes: so `revenda` e `sem_otb`; nunca as 2 na mesma chave (a escolha seria ambigua)
      const variantes = [...new Set(linhas.map((l) => l.variante))].sort();
      expect(variantes).toEqual(["", "revenda", "sem_otb"]);
      for (const k of chavesSql) {
        expect(regraDoMapa(linhas, k, "").qualquer.length + regraDoMapa(linhas, k, "").todas.length, `${k} sem regra base`).toBeGreaterThan(0);
        const vs = ["revenda", "sem_otb"].filter((v) => linhas.some((l) => l.condicao === k && l.variante === v));
        expect(vs.length, `${k}: 2 variantes ao mesmo tempo`).toBeLessThanOrEqual(1);
      }
      // a regra que o servidor aplicaria == a do TS, em cada contexto
      const origens: (string | null | undefined)[] = [undefined, null, "interno", "revenda", "importado"];
      const otbs: (boolean | undefined)[] = [undefined, true, false];
      for (const k of chavesSql) {
        for (const origem of origens) {
          for (const otb of otbs) {
            const v = varianteAtiva(linhas, k, origem, otb);
            expect(regraDoMapa(linhas, k, v), `${k} origem=${String(origem)} otb=${String(otb)}`).toEqual(norm(regraDoItem(k, { origem, otb })));
          }
        }
      }
      // toda linha de variante tem de MUDAR a regra (nada de variante fantasma/redundante)
      for (const l of linhas.filter((x) => x.variante !== "")) {
        const base = regraDoMapa(linhas, l.condicao, "");
        const v = regraDoMapa(linhas, l.condicao, l.variante);
        expect(v, `variante ${l.variante} de ${l.condicao} igual a base`).not.toEqual(base);
      }
      // as 2 variantes conhecidas
      expect(regraDoMapa(linhas, "grade_preenchida", "revenda").qualquer).toEqual([DEV, PLAN].sort());
      expect(regraDoMapa(linhas, "colecao_preenchida", "sem_otb").qualquer).toEqual([PLAN]);
      // Task 16: Cor base / Cor apelido na revenda = quem edita o Produto Acabado ou o Importado; interno = o cadastro do tecido
      for (const k of ["cor_base_definida", "cor_apelido_definida"]) {
        expect(regraDoMapa(linhas, k, "revenda").qualquer, k).toEqual(["criacao_produto_acabado", "criacao_produto_importado"]);
        expect(regraDoMapa(linhas, k, "").qualquer, k).toEqual(["cadastro_tecidos"]);
      }
    });
  });

  it("anti-drift: a lista de paginas SEM bypass de admin no texto da RPC == PAGINAS_SEM_BYPASS_ADMIN (TS); admin so passa fora dela", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const src = (await um<{ s: string }>(c, `SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG_Q])).s;
      const m = src.match(/v_sem_bypass\s+text\[\]\s*:=\s*ARRAY\[([^\]]*)\]/);
      expect(m, "v_sem_bypass nao encontrado no corpo").not.toBeNull();
      const lista = [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
      expect(lista).toEqual([...PAGINAS_SEM_BYPASS_ADMIN].sort());
      expect(src).toMatch(/LIKE 'integracao:%'/); // as secoes da Integracao: mesmo prefixo do `ehPaginaSemBypassAdmin`
    });
  });

  // ================================================================================================================================
  // 2) A RPC: quem aparece
  // ================================================================================================================================
  it("devolve ate 3 NOMES distintos (sem repetir por caixa, sem nome vazio), ordenados, so de usuarios ATIVOS da MESMA loja; sem inativo, super admin, outra loja, nem o chamador", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      const m = await criaModelo(c);
      await exigePendentes(c, m, ["modelista_definido", "data_lancamento_preenchida", "categoria_definida", "enviado_para_pcp", "cq_confirmado"]);
      // DEV (qualquer): Davi, Gleice, GLEICE(repetido), Marina, Paulo(admin da loja), vazio(nome so de espacos) -> 4 distintos, corte em 3
      const r = await quemPode(c, U.chama, m, ["modelista_definido"]);
      expect(Object.keys(r)).toEqual(["modelista_definido"]);
      expect(r.modelista_definido.map((n) => n.toLowerCase())).toEqual(["davi", "gleice", "marina"]);
      for (const proibido of ["Zuleica", "Superior", "Superdois", "Outraloja", "Chamador", "Plano", "Semacesso", "Papelao", "Negada"]) expect(r.modelista_definido).not.toContain(proibido);
      // PLAN (qualquer): Marina, Paulo (admin), Plano - exatamente 3, ordenados
      expect((await quemPode(c, U.chama, m, ["data_lancamento_preenchida"])).data_lancamento_preenchida).toEqual(["Marina", "Paulo", "Plano"]);
      // PLAN ou DEV: 5 distintos (Davi, Gleice, Marina, Paulo, Plano) -> 3
      expect((await quemPode(c, U.chama, m, ["categoria_definida"])).categoria_definida.map((n) => n.toLowerCase())).toEqual(["davi", "gleice", "marina"]);
      // outra tela: so quem tem a pagina da tela (+ admin da loja)
      expect((await quemPode(c, U.chama, m, ["enviado_para_pcp"])).enviado_para_pcp).toEqual(["Gleice", "Paulo"]);
      // pagina que so o admin da loja alcanca (Zuleica/Superior/Outraloja tem producao_cq mas estao fora)
      expect((await quemPode(c, U.chama, m, ["cq_confirmado"])).cq_confirmado).toEqual(["Paulo"]);
      // varias chaves de uma vez; chave duplicada na entrada nao duplica nada
      const varias = await quemPode(c, U.chama, m, ["enviado_para_pcp", "data_lancamento_preenchida", "enviado_para_pcp"]);
      expect(Object.keys(varias).sort()).toEqual(["data_lancamento_preenchida", "enviado_para_pcp"]);
    });
  });

  it("privacidade: o resultado so tem NOMES (nada de e-mail nem id); a funcao nao le e-mail", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      const m = await criaModelo(c);
      const r = await quemPode(c, U.chama, m, ["modelista_definido", "data_lancamento_preenchida", "enviado_para_pcp", "categoria_definida"]);
      const txt = JSON.stringify(r);
      expect(txt).not.toContain("@");
      expect(txt).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
      for (const v of Object.values(r)) for (const n of v) expect(typeof n).toBe("string");
      const src = (await um<{ s: string }>(c, `SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG_Q])).s;
      expect(src).not.toMatch(/\bemail\b/i);
    });
  });

  it("admin e tenant_admin (user_roles) contam; papel e excecao do usuario resolvem AO VIVO por _perm_efetiva (o papel concede, a excecao do usuario vence)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      const m = await criaModelo(c);
      await semJwt(c, async () => {
        // sai Davi/Gleice/GLEICE/vazio da conta: sobram Marina e Paulo (tenant_admin) na DEV
        await c.query("UPDATE public.users SET ativo = false WHERE id = ANY($1)", [[U.davi, U.gleice, U.gleiceMaiusc, U.vazio]]);
      });
      expect((await quemPode(c, U.chama, m, ["modelista_definido"])).modelista_definido).toEqual(["Marina", "Paulo"]);
      // `admin` (nao so tenant_admin) tambem passa: Davi volta como admin da loja
      await semJwt(c, async () => {
        await c.query("UPDATE public.users SET ativo = true WHERE id = $1", [U.davi]);
        await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'admin')`, [U.davi]);
      });
      expect((await quemPode(c, U.chama, m, ["data_lancamento_preenchida"])).data_lancamento_preenchida).toEqual(["Davi", "Marina", "Paulo"]);
      // papel: concede DEV a quem nao tem linha propria; a excecao do usuario (ver=false, editar=false) vence o papel
      await semJwt(c, async () => {
        const papel = (await um<{ id: string }>(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1, 'Corvo T3 papel') RETURNING id`, [T])).id;
        await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [papel, T, DEV]);
        await c.query(`UPDATE public.users SET papel_id = $1 WHERE id = ANY($2)`, [papel, [U.papel, U.negada]]);
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, false, false)`, [U.negada, T, DEV]);
        await c.query("UPDATE public.users SET ativo = false WHERE id = ANY($1)", [[U.davi, U.marina, U.paulo]]);
      });
      expect((await quemPode(c, U.chama, m, ["modelista_definido"])).modelista_definido).toEqual(["Papelao"]);
    });
  });

  it("condicao JA cumprida no core do kanban NAO aparece, mesmo pedida (ninguem enumera quem tem a permissao)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      const m = await criaModelo(c);
      await semJwt(c, async () => c.query(`UPDATE public.modelos SET data_lancamento = current_date WHERE id = $1`, [m]));
      const antes = await cond(c, m);
      expect(antes.data_lancamento_preenchida).toBe(true);
      expect(antes.modelista_definido).toBe(false);
      const r = await quemPode(c, U.chama, m, ["data_lancamento_preenchida", "modelista_definido"]);
      expect(Object.keys(r)).toEqual(["modelista_definido"]);
      // a mesma chave pendente volta a aparecer (so a pendencia liga a resposta)
      await semJwt(c, async () => c.query(`UPDATE public.modelos SET data_lancamento = NULL WHERE id = $1`, [m]));
      expect(Object.keys(await quemPode(c, U.chama, m, ["data_lancamento_preenchida"]))).toEqual(["data_lancamento_preenchida"]);
    });
  });

  it("chamador que PODE o item (ou e admin da loja / super admin) recebe a chave AUSENTE, mesmo pendente; o admin sem a chave de preco RECEBE nomes no preco", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      const m = await criaModelo(c);
      await exigePendentes(c, m, ["modelista_definido", "data_lancamento_preenchida", "preco_venda_preenchido", "enviado_para_pcp"]);
      // Marina edita DEV e PLAN e tem a chave de preco: nada a pedir a ninguem
      expect(await quemPode(c, U.marina, m, ["modelista_definido", "data_lancamento_preenchida", "preco_venda_preenchido"])).toEqual({});
      // Gleice edita DEV (nao PLAN): a DEV some, a PLAN e o preco ficam
      const g = await quemPode(c, U.gleice, m, ["modelista_definido", "data_lancamento_preenchida", "preco_venda_preenchido"]);
      expect(Object.keys(g).sort()).toEqual(["data_lancamento_preenchida", "preco_venda_preenchido"]);
      // Paulo (tenant_admin): passa em tudo MENOS na chave de preco, que so tem quem a recebeu explicitamente
      const p = await quemPode(c, U.paulo, m, ["modelista_definido", "data_lancamento_preenchida", "enviado_para_pcp", "preco_venda_preenchido"]);
      expect(p).toEqual({ preco_venda_preenchido: ["Marina"] });
      // Plano edita PLAN mas nao tem a chave de preco: a regra e `todas`, entao ele recebe o nome de quem tem as duas
      expect(await quemPode(c, U.plano, m, ["data_lancamento_preenchida", "preco_venda_preenchido"])).toEqual({ preco_venda_preenchido: ["Marina"] });
      // super admin: tudo ausente (e ele nunca e listado)
      expect(await quemPode(c, U.sup, m, ["modelista_definido", "preco_venda_preenchido", "enviado_para_pcp"])).toEqual({});
      // super admin que so VE o Planejamento/Desenvolvimento (sem editar nada): pode TUDO pelo papel, entao recebe {} (e nunca e listado)
      expect(await quemPode(c, U.sup2, m, ["modelista_definido", "data_lancamento_preenchida", "preco_venda_preenchido", "enviado_para_pcp", "__sheet_plan", "__sheet_dev"])).toEqual({});
      const comoChama = await quemPode(c, U.chama, m, ["modelista_definido", "data_lancamento_preenchida", "preco_venda_preenchido"]);
      for (const nomes of Object.values(comoChama)) expect(nomes).not.toContain("Superdois");
    });
  });

  it("preco_venda_preenchido = a chave de preco E o Planejamento (todas); o admin da loja nao entra (sem bypass); [RF-3] sem ninguem = [] (nunca null, chave presente)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      const m = await criaModelo(c);
      await exigePendentes(c, m, ["preco_venda_preenchido"]);
      expect((await quemPode(c, U.chama, m, ["preco_venda_preenchido"])).preco_venda_preenchido).toEqual(["Marina"]);
      // so a chave de preco, sem o Planejamento: nao conta
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [U.marina, PLAN]);
        await c.query(
          `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true) ON CONFLICT (user_id, pagina) DO UPDATE SET pode_editar = true`,
          [U.davi, T, PRECO],
        );
      });
      const r = await quemPode(c, U.chama, m, ["preco_venda_preenchido"]);
      expect(r).toEqual({ preco_venda_preenchido: [] });
      expect(r.preco_venda_preenchido).not.toBeNull();
    });
  });

  it("servico_mo_preenchido = editar o Planejamento E VER algum custo (a perna de ver); quem so edita o Planejamento nao conta", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      const m = await criaModelo(c);
      await exigePendentes(c, m, ["servico_mo_preenchido"]);
      // Marina (edita PLAN, ve custos) e Paulo (admin: edita PLAN e ve tudo); Plano edita PLAN mas nao ve custo
      expect((await quemPode(c, U.chama, m, ["servico_mo_preenchido"])).servico_mo_preenchido).toEqual(["Marina", "Paulo"]);
      // ver custos de OUTRA chave da lista tambem vale
      await semJwt(c, async () =>
        c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'dashboard_custos', true, false)`, [U.plano, T]),
      );
      expect((await quemPode(c, U.chama, m, ["servico_mo_preenchido"])).servico_mo_preenchido).toEqual(["Marina", "Paulo", "Plano"]);
    });
  });

  it("[L3/M-B] lancado = (Planejamento OU Lancamentos) E VER o Planejamento: quem so tem Lancamentos, sem ver o Planejamento, NAO e citado (nao tem a tela do botao); com ver, e citado e, como chamador, ja PODE", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      await semJwt(c, async () => {
        await c.query("UPDATE public.users SET ativo = false WHERE id = ANY($1)", [[U.marina, U.plano]]); // sobram na PLAN so Paulo (admin)
      });
      const m = await criaModelo(c);
      await exigePendentes(c, m, ["lancado"]);
      // Lancador tem `producao_lancamentos` e NAO ve o Planejamento: o servidor aceitaria, mas a tela do botao e do Planejamento -> nao e citado
      expect((await quemPode(c, U.chama, m, ["lancado"])).lancado).toEqual(["Paulo"]);
      // com ver o Planejamento, e citado
      await semJwt(c, async () => c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, false)`, [U.lanca, T, PLAN]));
      expect((await quemPode(c, U.chama, m, ["lancado"])).lancado).toEqual(["Lancador", "Paulo"]);
      // como chamador (ve o Planejamento) ele ja PODE Lancar: nada a pedir a ninguem; o Etapista (so ve o Planejamento, sem Lancamentos) nao pode
      expect(await quemPode(c, U.lanca, m, ["lancado"])).toEqual({});
      await semJwt(c, async () => c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, false)`, [U.etapas, T, PLAN]));
      expect(Object.keys(await quemPode(c, U.etapas, m, ["lancado"]))).toEqual(["lancado"]);
      // so VER Lancamentos (sem editar) nao conta
      await semJwt(c, async () => c.query(`UPDATE public.user_permissions SET pode_editar = false WHERE user_id = $1 AND pagina = 'producao_lancamentos'`, [U.lanca]));
      expect((await quemPode(c, U.chama, m, ["lancado"])).lancado).toEqual(["Paulo"]);
    });
  });

  it("[L3/M-A] servico_finalizado/grade_cortada_lancada = SO producao_terceirizados: quem so tem producao_etapas nao abre a tela (com etapas_pl desligado nao ha tela; ligado, o link do corvo /pcp/servicos nega) = NAO e citado, com o modulo ligado ou desligado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      await semJwt(c, async () => {
        await c.query("UPDATE public.users SET ativo = false WHERE id = ANY($1)", [[U.marina, U.plano]]);
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'producao_terceirizados', true, true)`, [U.davi, T]);
        // `etapas_pl` e opt-in (default OFF): so com JWT ausente o gatilho deixa mudar `modules`
        await c.query(`UPDATE public.tenant_config SET modules = modules || '{"etapas_pl": false}'::jsonb WHERE tenant_id = $1`, [T]);
      });
      const m = await criaModelo(c);
      await exigePendentes(c, m, ["servico_finalizado", "grade_cortada_lancada"]);
      for (const k of ["servico_finalizado", "grade_cortada_lancada"]) {
        // etapas_pl DESLIGADO: Etapista (so Etapas) nao e citado; Davi (Servicos) e Paulo (admin) sim
        expect((await quemPode(c, U.chama, m, [k]))[k], `${k} etapas_pl off`).toEqual(["Davi", "Paulo"]);
      }
      await semJwt(c, async () => c.query(`UPDATE public.tenant_config SET modules = modules || '{"etapas_pl": true}'::jsonb WHERE tenant_id = $1`, [T]));
      for (const k of ["servico_finalizado", "grade_cortada_lancada"]) {
        // etapas_pl LIGADO: continua fora (o quadro de Etapas so lista card com status_etapa_pl e o link do corvo leva a /pcp/servicos)
        expect((await quemPode(c, U.chama, m, [k]))[k], `${k} etapas_pl on`).toEqual(["Davi", "Paulo"]);
        // o Etapista como CHAMADOR (ve o Planejamento, sem Servicos) recebe os nomes: nao pode o item
        await semJwt(c, async () => c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, false) ON CONFLICT (user_id, pagina) DO NOTHING`, [U.etapas, T, PLAN]));
        expect((await quemPode(c, U.etapas, m, [k]))[k], `${k} Etapista chamador`).toEqual(["Davi", "Paulo"]);
        expect(await quemPode(c, U.davi, m, [k]), `${k} Davi`).toEqual({});
      }
    });
  });

  it("[L4] aprovar/decidir M.O.: o candidato citado tambem tem de ABRIR o Sheet (ver Planejamento ou Desenvolvimento) alem da permissao propria", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      const m = await criaModelo(c);
      // sem linha de M.O. o flag e vacuamente verdadeiro: cria 1 linha PENDENTE (aprovado NULL) para as 2 condicoes ficarem pendentes
      await semJwt(c, async () => c.query(`INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, valor) VALUES ($1, $2, 10)`, [T, m]));
      await exigePendentes(c, m, ["servico_aprovado", "servico_mo_decidido"]);
      // Aprovador tem a permissao propria mas nao abre o Sheet: nao e citado. Marina (permissao + Sheet) e Paulo (admin) sim
      for (const k of ["servico_aprovado", "servico_mo_decidido"]) {
        expect((await quemPode(c, U.chama, m, [k]))[k], k).toEqual(["Marina", "Paulo"]);
        // ele mesmo, sem abrir o Sheet, nao recebe nada (a porta)
        expect(await quemPode(c, U.aprova, m, [k]), `${k} Aprovador`).toEqual({});
      }
      // B-A (aceito de proposito): a porta e Planejamento OU Desenvolvimento - quem aprova M.O. e so VE o Desenvolvimento continua citado
      await semJwt(c, async () =>
        c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, false)`, [U.aprova, T, DEV]),
      );
      expect((await quemPode(c, U.chama, m, ["servico_aprovado"])).servico_aprovado).toEqual(["Aprovador", "Marina", "Paulo"]);
      await semJwt(c, async () => c.query(`DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [U.aprova, DEV]));
      // com o Sheet aberto (ver o Planejamento) ele passa a ser citado
      await semJwt(c, async () =>
        c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, false)`, [U.aprova, T, PLAN]),
      );
      expect((await quemPode(c, U.chama, m, ["servico_aprovado"])).servico_aprovado).toEqual(["Aprovador", "Marina", "Paulo"]);
    });
  });

  it("[L1] chamador INATIVO da loja recebe {} (mesmo vendo o Sheet); o mesmo pedido de um ativo com a mesma permissao responde; reativar volta a responder", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      const m = await criaModelo(c);
      const chaves = ["modelista_definido", "data_lancamento_preenchida", "__sheet_dev"];
      expect(await quemPode(c, U.inativo, m, chaves)).toEqual({});
      expect(Object.keys(await quemPode(c, U.chama, m, chaves)).sort()).toEqual([...chaves].sort());
      await semJwt(c, async () => c.query("UPDATE public.users SET ativo = false WHERE id = $1", [U.chama]));
      expect(await quemPode(c, U.chama, m, chaves)).toEqual({});
      await semJwt(c, async () => c.query("UPDATE public.users SET ativo = true WHERE id = ANY($1)", [[U.chama, U.inativo]]));
      expect(Object.keys(await quemPode(c, U.inativo, m, chaves)).sort()).toEqual([...chaves].sort());
    });
  });

  it("[L2] a permissao efetiva e lida UMA vez por chamada, ANTES do laco das chaves (nao dentro do predicado por chave x usuario x pagina); o resultado de varias chaves = o de cada uma sozinha", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      const src = (await um<{ s: string }>(c, `SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG_Q])).s;
      const chamadas = [...src.matchAll(/_perm_efetiva\(/g)];
      expect(chamadas.length, "_perm_efetiva( chamada mais de uma vez").toBe(1);
      expect(chamadas[0].index!, "a leitura tem de vir antes do FOREACH").toBeLessThan(src.indexOf("FOREACH"));
      const m = await criaModelo(c);
      const chaves = ["modelista_definido", "data_lancamento_preenchida", "preco_venda_preenchido", "servico_mo_preenchido", "enviado_para_pcp", "lancado", "servico_finalizado", "cq_confirmado", "__sheet_dev", "__sheet_plan", "__sheet_compartilhado"];
      const juntas = await quemPode(c, U.chama, m, chaves);
      const sozinhas: Record<string, string[]> = {};
      for (const k of chaves) Object.assign(sozinhas, await quemPode(c, U.chama, m, [k]));
      expect(juntas).toEqual(sozinhas);
      expect(Object.keys(juntas).length).toBeGreaterThan(8);
    });
  });

  // ================================================================================================================================
  // 3) as 2 variantes por contexto, pela RPC (alem do mapa)
  // ================================================================================================================================
  it("variante GRADE da revenda: card revenda lista tambem quem so edita o Planejamento; card interno/importado so a Desenvolvimento", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      await semJwt(c, async () => {
        // sobram na conta so Davi (DEV) e Plano (PLAN)
        await c.query("UPDATE public.users SET ativo = false WHERE id = ANY($1)", [[U.gleice, U.gleiceMaiusc, U.vazio, U.marina, U.paulo]]);
      });
      const interno = await criaModelo(c, "interno");
      const revenda = await criaModelo(c, "revenda");
      const importado = await criaModelo(c, "importado");
      for (const m of [interno, revenda, importado]) await exigePendentes(c, m, ["grade_preenchida"]);
      expect((await quemPode(c, U.chama, interno, ["grade_preenchida"])).grade_preenchida, "grade_preenchida interno").toEqual(["Davi"]);
      expect((await quemPode(c, U.chama, importado, ["grade_preenchida"])).grade_preenchida, "grade_preenchida importado").toEqual(["Davi"]);
      expect((await quemPode(c, U.chama, revenda, ["grade_preenchida"])).grade_preenchida, "grade_preenchida revenda").toEqual(["Davi", "Plano"]);
      // Deploy D Item 3: grade_todas_variantes nao se aplica (true) em revenda/importado -> nao aparece como pendencia; no interno segue pendente (DEV)
      await exigePendentes(c, interno, ["grade_todas_variantes"]);
      expect((await quemPode(c, U.chama, interno, ["grade_todas_variantes"])).grade_todas_variantes, "grade_todas_variantes interno").toEqual(["Davi"]);
      expect(await quemPode(c, U.chama, revenda, ["grade_todas_variantes"])).toEqual({});
      expect(await quemPode(c, U.chama, importado, ["grade_todas_variantes"])).toEqual({});
      // o chamador que so edita o Planejamento: na revenda ele PODE (ausente), no interno nao (recebe Davi)
      expect(await quemPode(c, U.plano, revenda, ["grade_preenchida"])).toEqual({});
      expect(await quemPode(c, U.plano, interno, ["grade_preenchida"])).toEqual({ grade_preenchida: ["Davi"] });
    });
  });

  it("Task 16 - os 4 campos da Integracao no mapa: a RPC deixa de ignora-los (precisam estar LIBERADOS na loja); REF / SKU = Plan ou Dev; Preco de custo = Plan E ver custo; cores = cadastro do tecido (interno e importado) e Produto Acabado/Importado (revenda)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      expect([MD5_MAPA_999600, MD5_MAPA_999940], "o mapa com as 4 esta vivo (o da 999600 ou o da 999940, que o refaz por cima com 1 linha a mais)").toContain(await md5Fn(c, SIG_M));
      await semJwt(c, async () => {
        // ficam na conta: o chamador, Davi (DEV), Plano (PLAN), Gleice (cadastro_tecidos) e Marina (DEV+PLAN+ver custos + Produto Acabado)
        await c.query("UPDATE public.users SET ativo = false WHERE tenant_id = $1 AND id <> ALL($2)", [T, [U.chama, U.davi, U.plano, U.gleice, U.marina]]);
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $3, 'cadastro_tecidos', true, true), ($2, $3, 'criacao_produto_acabado', true, true)`, [U.gleice, U.marina, T]);
        // a loja libera as 4 (sem isso o core do kanban nem as emite)
        await c.query(`INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[]) ON CONFLICT (tenant_id) DO UPDATE SET campos = EXCLUDED.campos`,
          [T, ["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"]]);
      });
      const nome = async (id: string) => (await um<{ n: string }>(c, "SELECT nome AS n FROM public.users WHERE id = $1", [id])).n;
      const ord = (ns: string[]) => [...ns].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
      const interno = await criaModelo(c, "interno");
      const revenda = await criaModelo(c, "revenda");
      const importado = await criaModelo(c, "importado");
      const QUATRO = ["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"];
      for (const m of [interno, revenda, importado]) await exigePendentes(c, m, QUATRO);
      const r = await quemPode(c, U.chama, interno, QUATRO);
      // ate 3 nomes (LIMIT 3 da RPC): quem edita o Planejamento OU o Desenvolvimento = Davi, Gleice, Marina e Plano; sobram os 3 primeiros da ordem
      expect(r.ref_sku_definidos, "REF / SKU").toEqual(ord([await nome(U.davi), await nome(U.gleice), await nome(U.marina), await nome(U.plano)]).slice(0, 3));
      expect(r.preco_custo_calculado, "Preco de custo = Planejamento E ver custo (so a Marina)").toEqual([await nome(U.marina)]);
      expect(r.cor_base_definida, "cor base interno").toEqual([await nome(U.gleice)]);
      expect(r.cor_apelido_definida, "cor apelido interno").toEqual([await nome(U.gleice)]);
      const rv = await quemPode(c, U.chama, revenda, ["cor_base_definida", "cor_apelido_definida"]);
      expect(rv.cor_base_definida, "cor base revenda = Produto Acabado/Importado").toEqual([await nome(U.marina)]);
      expect(rv.cor_apelido_definida, "cor apelido revenda").toEqual([await nome(U.marina)]);
      // importado: o servidor so tem a variante `revenda` (como na grade): cai na regra do interno (limite conhecido, no relatorio)
      expect((await quemPode(c, U.chama, importado, ["cor_base_definida"])).cor_base_definida, "cor base importado (regra base)").toEqual([await nome(U.gleice)]);
      // chave NAO liberada na loja: o core nem a emite e a RPC devolve {}
      await semJwt(c, async () => {
        await c.query("UPDATE public.tenant_config_obrig_permitidos SET campos = ARRAY['ncm_preenchido'] WHERE tenant_id = $1", [T]);
      });
      expect(await quemPode(c, U.chama, interno, ["cor_base_definida"])).toEqual({});
    });
  });

  it("variante COLECAO sem OTB: texto livre = so o Planejamento edita; com OTB = Planejamento ou Desenvolvimento (a loja decide, no servidor)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      await semJwt(c, async () => {
        await c.query("UPDATE public.users SET ativo = false WHERE id = ANY($1)", [[U.gleice, U.gleiceMaiusc, U.vazio, U.marina, U.paulo]]);
      });
      const m = await criaModelo(c);
      await exigePendentes(c, m, ["colecao_preenchida"]);
      expect((await quemPode(c, U.chama, m, ["colecao_preenchida"])).colecao_preenchida).toEqual(["Davi", "Plano"]); // com OTB
      // OTB desligado: so com JWT ausente o gatilho deixa mudar `modules` (semJwt)
      await semJwt(c, async () => c.query(`UPDATE public.tenant_config SET modules = modules || '{"otb": false}'::jsonb WHERE tenant_id = $1`, [T]));
      expect((await quemPode(c, U.chama, m, ["colecao_preenchida"])).colecao_preenchida).toEqual(["Plano"]); // sem OTB
      // quem so edita a Desenvolvimento deixa de poder o item (recebe o nome do Planejamento); o do Planejamento passa a poder
      expect(await quemPode(c, U.davi, m, ["colecao_preenchida"])).toEqual({ colecao_preenchida: ["Plano"] });
      expect(await quemPode(c, U.plano, m, ["colecao_preenchida"])).toEqual({});
    });
  });

  // ================================================================================================================================
  // 4) pseudo-chaves, loja, login, limites
  // ================================================================================================================================
  it("porta do Sheet + pseudo-chave __sheet_*: so responde a quem ABRE o Sheet (ve Planejamento ou Desenvolvimento) e, nas pseudo-chaves, so a quem nao tem a permissao; quem nao ve nenhum recebe {}", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await semeia(c);
      const m = await criaModelo(c);
      const r = await quemPode(c, U.chama, m, ["__sheet_dev", "__sheet_plan", "__sheet_compartilhado"]);
      expect(r.__sheet_dev.map((n) => n.toLowerCase())).toEqual(["davi", "gleice", "marina"]);
      expect(r.__sheet_plan).toEqual(["Marina", "Paulo", "Plano"]);
      expect(r.__sheet_compartilhado.map((n) => n.toLowerCase())).toEqual(["davi", "gleice", "marina"]);
      // so o chamador SEM a permissao recebe nomes: Davi edita DEV (nao PLAN)
      const d = await quemPode(c, U.davi, m, ["__sheet_dev", "__sheet_plan", "__sheet_compartilhado"]);
      expect(Object.keys(d)).toEqual(["__sheet_plan"]);
      // admin da loja e super admin: tudo ausente
      expect(await quemPode(c, U.paulo, m, ["__sheet_dev", "__sheet_plan", "__sheet_compartilhado"])).toEqual({});
      expect(await quemPode(c, U.sup, m, ["__sheet_dev", "__sheet_plan", "__sheet_compartilhado"])).toEqual({});
      // sem permissao de VER o Planejamento/Desenvolvimento = sem porta do Sheet: nao enumera ninguem (nem pseudo-chave, nem condicao do catalogo)
      expect(await quemPode(c, U.sem, m, ["__sheet_dev", "__sheet_plan"])).toEqual({});
      expect(await quemPode(c, U.sem, m, ["enviado_para_pcp", "modelista_definido"])).toEqual({});
      // so VER ja abre a porta (o Chamador nao edita nada)
      expect((await quemPode(c, U.chama, m, ["enviado_para_pcp"])).enviado_para_pcp).toEqual(["Gleice", "Paulo"]);
    });
  });

  it("loja: modelo de OUTRA loja, inexistente, sem condicoes, mais de 40 chaves, chave desconhecida, sem JWT e chamador de outra loja = {} (sem erro, sem oraculo)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { outroTenant } = await semeia(c);
      const m = await criaModelo(c);
      const mOutra = await criaModelo(c, "interno", outroTenant);
      expect(await quemPode(c, U.chama, mOutra, ["modelista_definido"])).toEqual({});
      // pseudo-chaves nao tem checagem de pendencia: so o filtro de LOJA do modelo as segura (nada do modelo/loja alheios vaza)
      const mOutraRev = await criaModelo(c, "revenda", outroTenant);
      expect(await quemPode(c, U.chama, mOutra, ["__sheet_plan", "__sheet_dev", "__sheet_compartilhado"])).toEqual({});
      expect(await quemPode(c, U.chama, mOutraRev, ["__sheet_plan", "__sheet_dev", "__sheet_compartilhado", "grade_preenchida"])).toEqual({});
      // o mesmo pedido num modelo da PROPRIA loja responde (a ausencia acima e pela loja, nao pela chave)
      expect(Object.keys(await quemPode(c, U.chama, m, ["__sheet_dev"]))).toEqual(["__sheet_dev"]);
      expect(await quemPode(c, U.chama, "33333333-3333-4333-8333-333333333333", ["modelista_definido"])).toEqual({});
      expect(await quemPode(c, U.chama, null, ["modelista_definido"])).toEqual({});
      expect(await quemPode(c, U.chama, m, [])).toEqual({});
      expect(await quemPode(c, U.chama, m, null)).toEqual({});
      const muitas = ["modelista_definido", ...Array.from({ length: 40 }, (_, i) => `x_${i}`)];
      expect(muitas.length).toBe(41);
      expect(await quemPode(c, U.chama, m, muitas)).toEqual({});
      // exatamente 40 passa (a chave real + 39 desconhecidas ignoradas)
      expect(Object.keys(await quemPode(c, U.chama, m, muitas.slice(0, 40)))).toEqual(["modelista_definido"]);
      // desconhecida: ignorada (nao erra; casa com o `regraDoItem` do TS, que nao trava o que nao conhece)
      expect(await quemPode(c, U.chama, m, ["nao_existe", "OUTRA"])).toEqual({});
      expect(Object.keys(await quemPode(c, U.chama, m, ["nao_existe", "modelista_definido"]))).toEqual(["modelista_definido"]);
      // sem JWT (auth.uid() nulo) e chamador de OUTRA loja
      expect(await quemPode(c, null, m, ["modelista_definido"])).toEqual({});
      expect(await quemPode(c, U.outra, m, ["modelista_definido"])).toEqual({});
    });
  });

  // ================================================================================================================================
  // 5) ACL, atributos, idempotencia, volta, arquivos
  // ================================================================================================================================
  it("ACL e atributos: corvo_quem_pode = DEFINER + search_path=public + STABLE, authenticated/service_role executam, anon e PUBLIC nao; _corvo_mapa_permissao sem EXECUTE para PUBLIC/anon/authenticated; nada de DDL de tabela", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const priv = async (sig: string, role: string) => (await um<{ p: boolean }>(c, `SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS p`, [role, sig])).p;
      expect(await priv(SIG_Q, "authenticated")).toBe(true);
      expect(await priv(SIG_Q, "service_role")).toBe(true);
      expect(await priv(SIG_Q, "anon")).toBe(false);
      expect(await priv(SIG_M, "authenticated")).toBe(false);
      expect(await priv(SIG_M, "anon")).toBe(false);
      for (const sig of [SIG_Q, SIG_M]) {
        const publico = await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = to_regprocedure($1) AND a.grantee = 0`, [sig]);
        expect(Number(publico.n), `${sig} PUBLIC`).toBe(0);
      }
      const q = await um<any>(c, `SELECT prosecdef, provolatile, proconfig, prosrc FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG_Q]);
      expect(q.prosecdef).toBe(true);
      expect(q.provolatile).toBe("s");
      expect(q.proconfig).toEqual(["search_path=public"]);
      expect(q.prosrc).toContain("_avaliar_condicoes_kanban_core(");
      expect(q.prosrc).toMatch(/auth\.uid\(\)/);
      const m = await um<any>(c, `SELECT provolatile, proconfig FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG_M]);
      expect(m.provolatile).toBe("i");
      expect(m.proconfig).toEqual(["search_path=public"]);
      // de verdade, pelo papel: anon nao executa; authenticated nao le o mapa
      await semeia(c);
      const modelo = await criaModelo(c);
      const anon = await tenta(c, async () => {
        await c.query("SET LOCAL ROLE anon");
        return c.query("SELECT public.corvo_quem_pode($1::uuid, ARRAY['modelista_definido'])", [modelo]);
      });
      await c.query("RESET ROLE");
      expect(anon).toMatchObject({ ok: false, code: "42501" });
      const mapaAuth = await tenta(c, async () => {
        await comoUsuario(c, U.chama);
        await c.query("SET LOCAL ROLE authenticated");
        return c.query("SELECT * FROM public._corvo_mapa_permissao()");
      });
      await c.query("RESET ROLE");
      expect(mapaAuth).toMatchObject({ ok: false, code: "42501" });
    });
  });

  it("ida idempotente (2a aplicacao = no-op, md5 igual ao cabecalho ACCEPTED-MD5); a guarda recusa texto estranho (corvo380_fn) e dependencia ausente (corvo380_dep)", async () => {
    await withTx(async (c) => {
      const cab = cabecalhoMd5(lerArq(CORVO_MIG));
      expect(Object.keys(cab).sort()).toEqual([SIG_M, SIG_Q].sort());
      await voltar840SeViva(c);
      if ((await md5Fn(c, SIG_Q)) !== null) await aplicaDown(c); // a copia ja recebeu a ida (o coordenador aplicou): volta nesta txn para provar o "ausente -> DEPOIS"
      expect(await md5Fn(c, SIG_Q)).toBeNull();
      expect(await md5Fn(c, SIG_M)).toBeNull();
      await aplica(c, true);
      expect(await md5Fn(c, SIG_Q)).toBe(cab[SIG_Q]);
      expect(await md5Fn(c, SIG_M)).toBe(cab[SIG_M]);
      await aplica(c, true); // 2a: no-op
      expect(await md5Fn(c, SIG_Q)).toBe(cab[SIG_Q]);
      expect(await md5Fn(c, SIG_M)).toBe(cab[SIG_M]);
      // texto estranho em uma das 2 -> P0001 corvo380_fn e nada muda
      await c.query(`CREATE OR REPLACE FUNCTION public._corvo_mapa_permissao() RETURNS TABLE(condicao text, variante text, perna text, pagina text) LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $f$ SELECT 'x'::text, ''::text, 'qualquer'::text, 'y'::text $f$`);
      const estranho = await md5Fn(c, SIG_M);
      expect(estranho).not.toBe(cab[SIG_M]);
      const r1 = await tenta(c, () => aplica(c, true));
      expect(r1).toMatchObject({ ok: false, code: "P0001", msg: expect.stringContaining("corvo380_fn") });
      expect(await md5Fn(c, SIG_M)).toBe(estranho);
    });
    await withTx(async (c) => {
      await voltar840SeViva(c);
      if ((await md5Fn(c, SIG_Q)) !== null) await aplicaDown(c); // a copia ja recebeu a ida: volta nesta txn para a 'dependencia ausente' recusar com a funcao ausente
      // dependencia ausente: renomeia o core do kanban nesta txn (revertida)
      await c.query("ALTER FUNCTION public._tenant_modulo_ligado(uuid,text) RENAME TO _tenant_modulo_ligado_x");
      const r = await tenta(c, () => aplica(c, true));
      expect(r).toMatchObject({ ok: false, code: "P0001", msg: expect.stringContaining("corvo380_dep") });
      expect(await md5Fn(c, SIG_Q)).toBeNull();
    });
  });

  it("_down: dropa as 2 funcoes (idempotente); a guarda recusa texto estranho (corvo380_down); o texto do _down e da ida carregam o MESMO ACCEPTED-MD5", async () => {
    await withTx(async (c) => {
      const cabMig = cabecalhoMd5(lerArq(CORVO_MIG));
      const cabDown = cabecalhoMd5(lerArq(CORVO_DOWN));
      expect(cabDown).toEqual(cabMig);
      await voltar840SeViva(c);
      await aplica(c, true);
      expect(await md5Fn(c, SIG_Q)).toBe(cabMig[SIG_Q]);
      await aplicaDown(c);
      expect(await md5Fn(c, SIG_Q)).toBeNull();
      expect(await md5Fn(c, SIG_M)).toBeNull();
      await aplicaDown(c); // 2a: no-op
      // volta a aplicar a ida (a volta nao deixa rastro), e uma funcao com texto estranho barra o _down
      await aplica(c, true);
      await c.query(`CREATE OR REPLACE FUNCTION public._corvo_mapa_permissao() RETURNS TABLE(condicao text, variante text, perna text, pagina text) LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $f$ SELECT 'x'::text, ''::text, 'qualquer'::text, 'y'::text $f$`);
      const r = await tenta(c, () => aplicaDown(c));
      expect(r).toMatchObject({ ok: false, code: "P0001", msg: expect.stringContaining("corvo380_down") });
      expect(await md5Fn(c, SIG_Q)).toBe(cabMig[SIG_Q]); // nada foi dropado
    });
  });

  it("arquivos: so ASCII (comentarios e RAISE), 1 BEGIN/1 COMMIT, NOTIFY pgrst, nenhum DDL de tabela/indice/gatilho/policy, nenhum caminho de producao; o _down so tem DROP FUNCTION", () => {
    for (const rel of [CORVO_MIG, CORVO_DOWN]) {
      const t = lerArq(rel);
      expect(ASCII.test(t), `${rel} nao-ASCII`).toBe(true);
      expect((t.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
      expect((t.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
      expect(t, `${rel} NOTIFY`).toMatch(/^NOTIFY pgrst, 'reload schema';$/m);
      const semComentario = t.replace(/--[^\n]*/g, "");
      expect(semComentario, `${rel} DDL`).not.toMatch(/\b(CREATE\s+(UNIQUE\s+)?(TABLE|INDEX|TRIGGER|POLICY|TYPE|VIEW|SEQUENCE|EXTENSION)|ALTER\s+(TABLE|TYPE|SEQUENCE|POLICY)|DROP\s+(TABLE|INDEX|TRIGGER|POLICY|TYPE|VIEW|SEQUENCE|EXTENSION))\b/i);
      expect(t, `${rel} cabecalho`).toMatch(/ACCEPTED-MD5/);
      expect(t).not.toMatch(/dburl|\.sistrama|producao-db-url/i);
      // toda RAISE EXCEPTION cita um codigo corvo380_ (ASCII) e o ERRCODE
      for (const m of semComentario.matchAll(/RAISE EXCEPTION\s+'([^']*)'/g)) expect(m[1], `${rel} RAISE`).toMatch(/^corvo380_(fn|dep|pos|down)/);
    }
    const down = lerArq(CORVO_DOWN).replace(/--[^\n]*/g, "");
    expect(down).toMatch(/DROP FUNCTION IF EXISTS public\.corvo_quem_pode\(uuid, text\[\]\)/);
    expect(down).toMatch(/DROP FUNCTION IF EXISTS public\._corvo_mapa_permissao\(\)/);
    expect(down).not.toMatch(/CREATE OR REPLACE/i);
  });
});
