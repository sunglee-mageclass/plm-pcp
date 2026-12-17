// Integração pai por cor — T2 (banco): migration `20261231310000_integracao_pai_cor_retrato`.
//   • `_integracao_retrato_core` v=6: UMA linha `pai` por cor (antes das filhas), `pais` irmã de `meta`, a falta "N cor(es) sem SKU até a cor" (decisão A do dono: loja sem Formato
//     do SKU / cor sem sigla = falta, SÓ com `ref_sku` marcado); filhas IGUAIS às de hoje (prova: o MESMO retrato rodado com o texto de ANTES, que o `_down` devolve).
//   • `integracao_marcar`: grava `variante_key`/`tamanho_key` (pai e variante), o Log `integrar` conta `pais` e `sublinhas` (só variantes).
//   • `_integracao_exemplo` (IMMUTABLE): por produto, pai + P + M com a MESMA `variante_key` (md5 estável).
//   • `_down`: apaga os pais, devolve os 3 textos ANTES; guarda md5 da ida.
// Integração pai por cor — T3 (banco, bloco "leitura" no fim do arquivo): migration `20261231320000_integracao_pai_cor_ler`.
//   • `_integracao_ler` e `integracao_gerar_json_ler`: cada linha ganha `variante_key`/`tamanho_key` (ESPELHO byte a byte das 2 CTEs); `integracao_listar`: `sublinhas` também pelo pai (retrato gravado v>=6)
//     e o objeto do produto ganha `pais`; `_down` devolve os 3 textos de ANTES. Nenhuma função nova, só catálogo.
// Tudo em transação revertida (withTx), SÓ na cópia local: a ida/inversos entram DENTRO da txn (mig-txn/paicor-helpers, nunca \i). Roda com ou sem `PAICOR_TXN=1` (a ida é idempotente).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, comoUsuario, um } from "./db";
import { aplicarArquivo, aplicarSql } from "./mig-txn";
import { aplicaPaiCor, paiCorViva, PAICOR_DOWN_DROP_300000, PAICOR_MD5, voltaPaiCorSePreciso } from "./paicor-helpers";
import { LOCAL, T, U, camposLoja, importado, keywordsLoja, modeloInterno, prepara, revenda, vRetratoVivo, type Fixture } from "./integracao-helpers";
import { CASOS_NOME_SUBLINHA } from "../fixtures/nome-sublinha-casos";

const MIG = "supabase/migrations/20261231310000_integracao_pai_cor_retrato.sql";
const DOWN = "supabase/rollback/20261231310000_integracao_pai_cor_retrato_down.sql";
const SIG_RETRATO = "public._integracao_retrato_core(uuid,text[],jsonb)";
const SIG_MARCAR = "public.integracao_marcar(jsonb)";
const SIG_EXEMPLO = "public._integracao_exemplo(text[],integer)";
const ANTES = {
  [SIG_RETRATO]: "6727ce082fb10711c43c146589c19b47",
  [SIG_MARCAR]: "da016da49706117fce6e5fdfa715a293",
  [SIG_EXEMPLO]: "31cfcae703023ea37125fec08a712280",
} as const;
const RODA = hasDb && LOCAL;

type Linha = { tipo: string; ordem: number; variante_key?: string | null; tamanho_key?: string | null; valores: Record<string, unknown>; fotos: string[] };
type Pai = { variante_key: string; variante_ordem: number; cor_nome: string | null; apelido_nome: string | null; sku_cor: string | null; nome: string | null; titulo: string | null };
type Ret = {
  retrato: { v: number; campos: string[]; linhas: Linha[] };
  faltas: { campo: string; texto: string }[];
  completo: boolean;
  meta: Record<string, unknown>[];
  pais: Pai[];
  variantes_chaves: string[] | null;
};

// ───────────────────────── harness ─────────────────────────
/** A ida da T2 (e a da T1 que ela exige) DENTRO da txn; as suítes antigas de integração usam `prepara(c, 3)` (só confere as marcas). Estado de partida = "só até a T2": sob `PAICOR_TXN=1` o
 *  gancho do db.ts traz as 3, e o `_down` da 310000 RECUSA com a 320000 viva (Ruling P7) — então a 320000 sai antes (LIFO; no-op sem o gancho). */
async function ida(c: Client): Promise<void> {
  await prepara(c, 3);
  await voltaPaiCorSePreciso(c, "310000");
  await aplicaPaiCor(c, "310000");
  await comoUsuario(c, U);
  await keywordsLoja(c, "k");
  await camposLoja(c, await padraoCampos(c)); // a config da Loja Teste = o padrão vivo (os testes contam `campos`)
}
/** aplicarArquivo que devolve "PASSOU" ou "<code> <message>"; zera as travas SET LOCAL que o arquivo deixa na txn. */
async function aplica(c: Client, rel: string): Promise<string> {
  try {
    await aplicarArquivo(c, rel);
    return "PASSOU";
  } catch (e) {
    const er = e as { code?: string; message?: string };
    return `${er.code} ${er.message}`;
  } finally {
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
    await c.query("SET LOCAL check_function_bodies = on");
  }
}
/** Igual a `aplica`, mas com o SQL em TEXTO (cenário que adultera o arquivo do inverso, só para montar um estado que a guarda nova já impede de alcançar). */
async function aplicaTexto(c: Client, sql: string, nome: string): Promise<string> {
  try {
    await aplicarSql(c, sql, nome);
    return "PASSOU";
  } catch (e) {
    const er = e as { code?: string; message?: string };
    return `${er.code} ${er.message}`;
  } finally {
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
    await c.query("SET LOCAL check_function_bodies = on");
  }
}
async function md5De(c: Client, sig: string): Promise<string | null> {
  return (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
}
async function aclDe(c: Client, sig: string): Promise<string> {
  return (await um<{ a: string }>(c, "SELECT coalesce((SELECT array_agg(x::text ORDER BY x::text) FROM unnest(p.proacl) x)::text, '') AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [sig])).a;
}
async function padraoCampos(c: Client): Promise<string[]> {
  return (await um<{ p: string[] }>(c, "SELECT public._integracao_padrao() AS p")).p;
}
async function retrato(c: Client, id: string, campos?: readonly string[]): Promise<Ret> {
  const cs = campos ?? (await padraoCampos(c));
  return (await um<{ r: Ret }>(c,
    `SELECT public._integracao_retrato_core($1, $2::text[], (public._custo_unitario_modelos_core(ARRAY[$1::uuid]) -> $1::text)) AS r`, [id, cs])).r;
}
async function chave(c: Client, corId: string | null, apelidoId: string | null): Promise<string> {
  return (await um<{ k: string }>(c, "SELECT public._sku_variante_key($1::uuid, $2::uuid)::text AS k", [corId, apelidoId])).k;
}
async function setFormato(c: Client, cfg: unknown): Promise<void> {
  await c.query("UPDATE public.tenant_config SET sku_config = $2::jsonb WHERE tenant_id = $1", [T, cfg === null ? null : JSON.stringify(cfg)]);
}
async function corDe(c: Client, id: string): Promise<{ nome: string; sigla: string | null }> {
  return um<{ nome: string; sigla: string | null }>(c, "SELECT nome, sigla_sku AS sigla FROM public.cores WHERE id = $1", [id]);
}
async function nomeModelo(c: Client, id: string): Promise<string> {
  return (await um<{ nome: string }>(c, "SELECT nome FROM public.modelos WHERE id = $1", [id])).nome;
}

let seq = 0;
const suf = (): string => `${Date.now().toString(36)}${(seq++).toString(36)}`.toUpperCase();

/** 2ª cor do produto interno `m` (Tecido 1): variante + grade P/M (se `grade`) + 2 SKUs gravados (manuais). `ordem` repetida = empate de variante_ordem (A8). */
async function corExtra(c: Client, m: Fixture, o: { ordem?: number; sigla?: string | null; grade?: boolean } = {}): Promise<{ corId: string; nome: string; sigla: string | null; ordem: number }> {
  const s = suf();
  const nome = `Cinza ${s}`;
  const sigla = o.sigla === undefined ? `Z${s.slice(-2)}` : o.sigla;
  const ordem = o.ordem ?? 2;
  const corId = (await um<{ id: string }>(c, "INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, $2, $3) RETURNING id", [T, nome, sigla])).id;
  const artigo = (await um<{ id: string }>(c, "SELECT id FROM public.artigos WHERE tenant_id = $1 ORDER BY id LIMIT 1", [T])).id;
  const vt = (await um<{ id: string }>(c,
    "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, cor_apelido_id, nome_variante) VALUES ($1, $2, $3, NULL, $4) RETURNING id", [T, artigo, corId, `Var ${s}`])).id;
  const mt = (await um<{ id: string }>(c, "SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 1", [m.id])).id;
  await c.query("INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, $3)", [mt, vt, ordem]);
  if (o.grade !== false) {
    await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, $2, '{"38|P": 1, "40|M": 4}', 5)`, [m.id, ordem]);
  }
  for (const tam of ["38|P", "40|M"]) {
    await c.query(
      `INSERT INTO public.modelo_skus (tenant_id, modelo_id, variante_key, tamanho_key, sku, manual) VALUES ($1, $2, public._sku_variante_key($3, NULL), $4, $5, true)`,
      [T, m.id, corId, tam, `${m.ref}-${s.slice(-2)}-${tam.split("|")[1]}`],
    );
  }
  return { corId, nome, sigla, ordem };
}

async function assinatura(c: Client, id: string): Promise<string> {
  return (await um<{ r: { produtos: { assinatura: string }[] } }>(c, "SELECT public.integracao_previa(ARRAY[$1::uuid]) AS r", [id])).r.produtos[0].assinatura;
}
async function marcar(c: Client, id: string): Promise<{ marcados: number }> {
  const a = await assinatura(c, id);
  return (await um<{ r: { marcados: number } }>(c,
    "SELECT public.integracao_marcar(jsonb_build_array(jsonb_build_object('modelo_id', $1::uuid, 'assinatura', $2::text))) AS r", [id, a])).r;
}

describe.skipIf(!RODA)("integracao pai por cor — T2: retrato v=6, marcar, exemplo, _down", () => {
  it("retrato v=6: produto 0 · pai A 1 · A×P 2 · A×M 3 · pai B 4 · …; pai sem tamanho, ref_sku = SKU sem tamanho, nome = nome + cor, titulo R8, cor igual às filhas, fotos []; pais[] com 2 entradas", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      const b = await corExtra(c, m);
      const r = await retrato(c, m.id);
      expect(r.completo).toBe(true);
      expect(r.faltas).toEqual([]);
      expect(r.retrato.v).toBe(6);
      expect(r.retrato.linhas.map((l) => l.tipo)).toEqual(["produto", "pai", "variante", "variante", "pai", "variante", "variante"]);
      expect(r.retrato.linhas.map((l) => l.ordem)).toEqual([0, 1, 2, 3, 4, 5, 6]);
      const [prod, paiA, a1, a2, paiB, b1, b2] = r.retrato.linhas;
      const corA = await corDe(c, m.corId);
      const nome = await nomeModelo(c, m.id);
      const kA = await chave(c, m.corId, m.apelidoId);
      const kB = await chave(c, b.corId, null);
      // produto: sem chaves de cor
      expect(prod.variante_key ?? null).toBeNull();
      expect(prod.tamanho_key ?? null).toBeNull();
      // pai A
      expect(paiA.variante_key).toBe(kA);
      expect(paiA.tamanho_key).toBeNull();
      expect(paiA.fotos).toEqual([]);
      expect(paiA.valores.tamanho).toBeNull();
      expect(paiA.valores.ref_sku).toBe(`${m.ref}${corA.sigla}`); // Formato da Loja Teste = ref + cor_base + tamanho, sem separador: sem o tamanho
      expect(paiA.valores.nome).toBe(`${nome} ${corA.nome}`);
      expect(paiA.valores.titulo).toBe(`${prod.valores.titulo} ${corA.nome}`); // R8: sem " | " a cor entra no fim
      expect(paiA.valores.titulo).toBe(a1.valores.titulo); // o MESMO título das filhas da cor
      expect(paiA.valores.cor_base).toBe(a1.valores.cor_base);
      expect(paiA.valores.cor_apelido).toBe(a1.valores.cor_apelido);
      expect(paiA.valores.cor_base).toBe(corA.nome);
      // filhas de A: chaves + dados de sempre
      expect([a1.variante_key, a2.variante_key]).toEqual([kA, kA]);
      expect([a1.tamanho_key, a2.tamanho_key]).toEqual(["38|P", "40|M"]);
      expect([a1.valores.tamanho, a2.valores.tamanho]).toEqual(["P", "M"]);
      expect(a1.valores.nome).toBe(`${nome} ${corA.nome} P`);
      expect(a1.valores.ref_sku).toBe(`${m.ref}-P`);
      // pai B (cor sem apelido) + filhas
      expect(paiB.variante_key).toBe(kB);
      expect(paiB.tamanho_key).toBeNull();
      expect(paiB.valores.ref_sku).toBe(`${m.ref}${b.sigla}`);
      expect(paiB.valores.nome).toBe(`${nome} ${b.nome}`);
      expect(paiB.valores.cor_apelido).toBeNull();
      expect([b1.variante_key, b2.variante_key]).toEqual([kB, kB]);
      expect([b1.tamanho_key, b2.tamanho_key]).toEqual(["38|P", "40|M"]);
      // pais[] (irmã de meta): 1 por cor, na ordem das linhas
      expect(r.pais).toEqual([
        { variante_key: kA, variante_ordem: 1, cor_nome: corA.nome, apelido_nome: a1.valores.cor_apelido, sku_cor: `${m.ref}${corA.sigla}`, nome: `${nome} ${corA.nome}`, titulo: `${prod.valores.titulo} ${corA.nome}` },
        { variante_key: kB, variante_ordem: 2, cor_nome: b.nome, apelido_nome: null, sku_cor: `${m.ref}${b.sigla}`, nome: `${nome} ${b.nome}`, titulo: `${prod.valores.titulo} ${b.nome}` },
      ]);
      expect(r.meta).toHaveLength(4); // meta = só as variantes (como hoje)
    });
  });

  it("filhas IGUAIS às de hoje: o retrato v=6 sem as linhas pai = o retrato de ANTES (texto devolvido pelo _down), nos 3 tipos de produto", async () => {
    await withTx(async (c) => {
      await ida(c);
      const interno = await modeloInterno(c);
      await corExtra(c, interno);
      const rv = await revenda(c);
      const im = await importado(c);
      const ids = [interno.id, rv.id, im.id];
      const novo: Ret[] = [];
      for (const id of ids) novo.push(await retrato(c, id));
      // a txn precisa estar sem pai gravado para o _down: nenhuma linha foi marcada aqui
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      const velho: Ret[] = [];
      for (const id of ids) velho.push(await retrato(c, id));
      expect(await aplica(c, MIG)).toBe("PASSOU");
      for (let i = 0; i < ids.length; i++) {
        const n = novo[i];
        const v = velho[i];
        expect(v.retrato.v).toBe(5);
        expect(n.retrato.v).toBe(6);
        const semOrdem = (ls: Linha[]) => ls.map(({ ordem: _o, ...resto }) => resto);
        expect(semOrdem(n.retrato.linhas.filter((l) => l.tipo !== "pai"))).toEqual(semOrdem(v.retrato.linhas));
        expect(n.retrato.campos).toEqual(v.retrato.campos);
        expect(n.faltas).toEqual(v.faltas);
        expect(n.completo).toBe(v.completo);
        expect(n.meta).toEqual(v.meta);
        expect(n.variantes_chaves).toEqual(v.variantes_chaves);
        expect(v.pais).toBeUndefined();
        // 1 pai por cor: nº de pais = nº de chaves distintas das filhas
        const pais = n.retrato.linhas.filter((l) => l.tipo === "pai");
        expect(pais.map((l) => l.variante_key)).toEqual([...new Set(n.retrato.linhas.filter((l) => l.tipo === "variante").map((l) => l.variante_key))]);
      }
    });
  });

  it("revenda e importado: 1 pai por cor do produto espelho, SKU do pai pelo mesmo Formato sem o tamanho", async () => {
    await withTx(async (c) => {
      await ida(c);
      for (const f of [await revenda(c), await importado(c)]) {
        const r = await retrato(c, f.id);
        expect(r.retrato.linhas.map((l) => l.tipo)).toEqual(["produto", "pai", "variante", "variante"]);
        const corF = await corDe(c, f.corId);
        expect(r.retrato.linhas[1].variante_key).toBe(await chave(c, f.corId, f.apelidoId));
        expect(r.retrato.linhas[1].valores.ref_sku).toBe(`${f.ref}${corF.sigla}`);
        expect(r.pais).toHaveLength(1);
      }
    });
  });

  it("herdados: preco_venda/ncm/descricao/… do pai = os do produto; aviamentos NÃO entra na linha pai (nem nas filhas) e o produto o leva", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      await corExtra(c, m);
      const campos = [...(await padraoCampos(c)), "aviamentos"];
      const r = await retrato(c, m.id, campos);
      const [prod, pai] = r.retrato.linhas;
      expect(pai.tipo).toBe("pai");
      for (const k of ["preco_anterior", "preco_venda", "peso", "ncm", "preco_custo", "descricao", "keywords", "metatag", "comprimento", "largura", "altura", "colecao", "categoria_tecido", "linha", "subcategoria_tecido"]) {
        if (!(k in prod.valores)) continue;
        expect(pai.valores[k], k).toEqual(prod.valores[k]);
      }
      expect(pai.valores.preco_venda).toBe("159.90");
      expect(pai.valores.ncm).toBe("61091000");
      expect(Object.keys(prod.valores)).toContain("aviamentos");
      for (const l of r.retrato.linhas.filter((x) => x.tipo !== "produto")) expect(Object.keys(l.valores), `${l.tipo} ${l.ordem}`).not.toContain("aviamentos");
    });
  });

  it("produto sem cor×tamanho: nenhuma linha pai, pais = []", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      await c.query("DELETE FROM public.modelo_grades WHERE modelo_id = $1", [m.id]);
      const r = await retrato(c, m.id);
      expect(r.retrato.linhas.map((l) => l.tipo)).toEqual(["produto"]);
      expect(r.pais).toEqual([]);
      expect(r.faltas).toEqual(expect.arrayContaining([{ campo: "variantes", texto: "variantes cor × tamanho" }]));
      expect(r.faltas.map((f) => f.texto).join("|")).not.toMatch(/cor\(es\) sem SKU/); // sem cor, sem falta nova
    });
  });

  it("Acessórios (grade UN): 1 pai + 1 filho com tamanho 'UN'", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      await c.query(`UPDATE public.modelo_grades SET grades = '{"UN": 5}', grade_total = 5 WHERE modelo_id = $1`, [m.id]);
      await c.query("DELETE FROM public.modelo_skus WHERE modelo_id = $1", [m.id]);
      await c.query(`INSERT INTO public.modelo_skus (tenant_id, modelo_id, variante_key, tamanho_key, sku, manual) VALUES ($1, $2, public._sku_variante_key($3, $4), 'UN', $5, true)`,
        [T, m.id, m.corId, m.apelidoId, `${m.ref}UN`]);
      const r = await retrato(c, m.id);
      expect(r.retrato.linhas.map((l) => l.tipo)).toEqual(["produto", "pai", "variante"]);
      expect(r.retrato.linhas[1].valores.tamanho).toBeNull();
      expect(r.retrato.linhas[2].valores.tamanho).toBe("UN");
      expect(r.retrato.linhas[2].tamanho_key).toBe("UN");
      expect(r.pais).toHaveLength(1);
      expect(r.faltas).toEqual([]);
    });
  });

  it("variante sem cor: pai com cor_base null e variante_key = _sku_variante_key(NULL,NULL); falta 'variante(s) sem cor base' como hoje + falta do pai", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      await c.query(`UPDATE public.variantes_tecido SET cor_id = NULL, cor_apelido_id = NULL
                      WHERE id = (SELECT mtv.variante_tecido_id FROM public.modelo_tecido_variantes mtv JOIN public.modelo_tecidos mt ON mt.id = mtv.modelo_tecido_id
                                   WHERE mt.modelo_id = $1 AND mt.tipo = 'tecido' AND mt.numero = 1)`, [m.id]);
      await c.query("UPDATE public.modelo_skus SET variante_key = public._sku_variante_key(NULL, NULL) WHERE modelo_id = $1", [m.id]);
      const r = await retrato(c, m.id);
      const kNula = await chave(c, null, null);
      expect(r.retrato.linhas.map((l) => l.tipo)).toEqual(["produto", "pai", "variante", "variante"]);
      expect(r.retrato.linhas[1].variante_key).toBe(kNula);
      expect(r.retrato.linhas[1].valores.cor_base).toBeNull();
      expect(r.retrato.linhas[1].valores.cor_apelido).toBeNull();
      expect(r.retrato.linhas[1].valores.nome).toBe(await nomeModelo(c, m.id));
      expect(r.faltas).toEqual(expect.arrayContaining([
        { campo: "cor_base", texto: "2 variante(s) sem cor base" },
        { campo: "ref_sku", texto: "1 cor(es) sem SKU até a cor (ex.: sem cor)" },
      ]));
      expect(r.completo).toBe(false);
      expect(r.pais[0]).toMatchObject({ variante_key: kNula, cor_nome: null, sku_cor: null });
    });
  });

  it("decisão A: loja sem Formato do SKU (partes NULL ou []) + ref_sku marcado → falta '2 cor(es) sem SKU até a cor (ex.: <1ª cor>)' e completo=false; ref_sku desmarcado → sem a falta", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      await corExtra(c, m);
      const nome1 = (await corDe(c, m.corId)).nome;
      const padrao = await padraoCampos(c);
      for (const cfg of [null, { partes: [], separadores: {} }]) {
        await setFormato(c, cfg);
        const r = await retrato(c, m.id);
        expect(r.faltas, JSON.stringify(cfg)).toEqual([{ campo: "ref_sku", texto: `2 cor(es) sem SKU até a cor (ex.: ${nome1})` }]);
        expect(r.completo).toBe(false);
        expect(r.pais.map((p) => p.sku_cor)).toEqual([null, null]);
        expect(r.retrato.linhas.filter((l) => l.tipo === "pai").map((l) => l.valores.ref_sku)).toEqual([null, null]);
        const sem = await retrato(c, m.id, padrao.filter((k) => k !== "ref_sku"));
        expect(sem.faltas.map((f) => f.texto).join("|"), JSON.stringify(cfg)).not.toMatch(/cor\(es\) sem SKU/);
        expect(sem.completo).toBe(true);
      }
    });
  });

  it("cor sem sigla → falta com N=1 e exemplo = essa cor; sem REF → a falta REF do produto (nenhuma falta nova: o SKU do pai é só a sigla da cor, A2)", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      const b = await corExtra(c, m, { sigla: null });
      const r = await retrato(c, m.id);
      expect(r.faltas).toEqual([{ campo: "ref_sku", texto: `1 cor(es) sem SKU até a cor (ex.: ${b.nome})` }]);
      expect(r.pais.map((p) => p.sku_cor)).toEqual([`${m.ref}${(await corDe(c, m.corId)).sigla}`, null]);
      const kB = await chave(c, b.corId, null);
      expect(r.retrato.linhas.find((l) => l.tipo === "pai" && l.variante_key === kB)?.valores.ref_sku).toBeNull();
      // sem REF (cor B volta a ter sigla): o pai fica só com a sigla; a falta é a REF que a linha do produto já dá
      await c.query("UPDATE public.cores SET sigla_sku = 'ZZ' WHERE id = $1", [b.corId]);
      await c.query("UPDATE public.modelos SET ref = NULL WHERE id = $1", [m.id]);
      const r2 = await retrato(c, m.id);
      expect(r2.faltas.filter((f) => f.campo === "ref_sku")).toEqual([{ campo: "ref_sku", texto: "REF" }]);
      expect(r2.pais.map((p) => p.sku_cor)).toEqual([(await corDe(c, m.corId)).sigla, "ZZ"]);
      expect(r2.completo).toBe(false);
    });
  });

  it("Formato com o tamanho no MEIO: o separador anda com a cor (REF_SIGLA); Formato com cor_apelido: nome e SKU do pai pelo apelido", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      const corA = await corDe(c, m.corId);
      await setFormato(c, { partes: ["ref", "tamanho", "cor_base"], separadores: { "ref|tamanho": "-", "tamanho|cor_base": "_" } });
      const r = await retrato(c, m.id);
      expect(r.retrato.linhas[1].valores.ref_sku).toBe(`${m.ref}_${corA.sigla}`);
      await setFormato(c, { partes: ["ref", "cor_apelido", "tamanho"], separadores: { "ref|cor_apelido": "." } });
      const r2 = await retrato(c, m.id);
      const apNome = (await um<{ nome: string; sigla: string }>(c, "SELECT nome, sigla_sku AS sigla FROM public.cores_apelido WHERE id = $1", [m.apelidoId]));
      const nome = await nomeModelo(c, m.id);
      expect(r2.retrato.linhas[1].valores.ref_sku).toBe(`${m.ref}.${apNome.sigla}`);
      expect(r2.retrato.linhas[1].valores.nome).toBe(`${nome} ${apNome.nome}`); // modo cor_apelido derivado das partes
      expect(r2.retrato.linhas[1].valores.nome).toBe(r2.pais[0].nome);
    });
  });

  it("A8: duas cores com a MESMA variante_ordem não intercalam — 1 pai por cor, filhas contíguas, desempate por variante_key; marcar não dá 23505", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      const b = await corExtra(c, m, { ordem: 1, grade: false }); // empata com a cor A (ordem 1), compartilha a grade da variante 1
      const r = await retrato(c, m.id);
      expect(r.retrato.linhas.map((l) => l.tipo)).toEqual(["produto", "pai", "variante", "variante", "pai", "variante", "variante"]);
      const [, paiX, x1, x2, paiY, y1, y2] = r.retrato.linhas;
      expect([x1.variante_key, x2.variante_key]).toEqual([paiX.variante_key, paiX.variante_key]);
      expect([y1.variante_key, y2.variante_key]).toEqual([paiY.variante_key, paiY.variante_key]);
      expect(paiX.variante_key).not.toBe(paiY.variante_key);
      expect((paiX.variante_key as string) < (paiY.variante_key as string)).toBe(true); // desempate por variante_key
      expect([x1.tamanho_key, x2.tamanho_key, y1.tamanho_key, y2.tamanho_key]).toEqual(["38|P", "40|M", "38|P", "40|M"]);
      expect(new Set(r.pais.map((p) => p.variante_key)).size).toBe(2);
      expect(r.pais.map((p) => p.variante_ordem)).toEqual([1, 1]);
      expect(await marcar(c, m.id)).toEqual({ marcados: 1 });
      expect(b.ordem).toBe(1);
    });
  });

  it("marcar grava integracao_linhas com variante_key/tamanho_key (pai e variante; produto NULL/NULL); Log 'integrar' = {campos, pais: 2, sublinhas: 4}", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      const b = await corExtra(c, m);
      const campos = (await padraoCampos(c)).length;
      expect(await marcar(c, m.id)).toEqual({ marcados: 1 });
      const rows = (await c.query(
        "SELECT tipo, ordem, variante_key::text AS vk, tamanho_key, ref_sku, tamanho, cor_base, fotos FROM public.integracao_linhas WHERE modelo_id = $1 ORDER BY ordem", [m.id])).rows;
      const kA = await chave(c, m.corId, m.apelidoId);
      const kB = await chave(c, b.corId, null);
      expect(rows.map((r) => [r.tipo, r.ordem, r.vk, r.tamanho_key])).toEqual([
        ["produto", 0, null, null],
        ["pai", 1, kA, null], ["variante", 2, kA, "38|P"], ["variante", 3, kA, "40|M"],
        ["pai", 4, kB, null], ["variante", 5, kB, "38|P"], ["variante", 6, kB, "40|M"],
      ]);
      expect(rows[1]).toMatchObject({ ref_sku: `${m.ref}${(await corDe(c, m.corId)).sigla}`, tamanho: null, fotos: [] });
      const log = await um<{ acao: string; d: Record<string, number> }>(c, "SELECT acao, detalhe AS d FROM public.integracao_log WHERE modelo_id = $1", [m.id]);
      expect(log.acao).toBe("integrar");
      expect(log.d).toEqual({ campos, pais: 2, sublinhas: 4 });
      // o retrato gravado (integracao_produtos) leva as 7 linhas e o marcador v=6
      const ip = await um<{ v: number; n: number }>(c, "SELECT (retrato ->> 'v')::int AS v, jsonb_array_length(retrato -> 'linhas') AS n FROM public.integracao_produtos WHERE modelo_id = $1", [m.id]);
      expect(ip).toEqual({ v: 6, n: 7 });
    });
  });

  it("índice pai único: 2º INSERT de pai da mesma cor → 23505 integracao_linhas_pai_unico; outra cor / filhas com a mesma chave passam", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      await marcar(c, m.id);
      const kA = await chave(c, m.corId, m.apelidoId);
      await c.query("SAVEPOINT pai_dup");
      let erro: { code?: string; constraint?: string } | null = null;
      try {
        await c.query("INSERT INTO public.integracao_linhas (tenant_id, loja_nome, modelo_id, tipo, ordem, variante_key) VALUES ($1, 'x', $2, 'pai', 90, $3)", [T, m.id, kA]);
      } catch (e) {
        erro = e as { code?: string; constraint?: string };
        await c.query("ROLLBACK TO SAVEPOINT pai_dup");
      }
      expect(erro?.code).toBe("23505");
      expect(erro?.constraint).toBe("integracao_linhas_pai_unico");
      // cor diferente passa
      await c.query("INSERT INTO public.integracao_linhas (tenant_id, loja_nome, modelo_id, tipo, ordem, variante_key) VALUES ($1, 'x', $2, 'pai', 91, public._sku_variante_key(NULL, NULL))", [T, m.id]);
    });
  });

  it("_integracao_exemplo (IMMUTABLE): 2 produtos × (produto, pai, P, M); variante_key igual no pai e nas 2 filhas = md5('exemplo-pai-N')::uuid, estável entre chamadas", async () => {
    await withTx(async (c) => {
      await ida(c);
      const layout = (await um<{ l: string[] }>(c, "SELECT public._integracao_layout() AS l")).l;
      const campos = await padraoCampos(c);
      const ordenados = layout.filter((k) => campos.includes(k));
      const ex = async () => (await um<{ r: { produtos: { modelo_id: string; linhas: { tipo: string; variante_key?: string | null; tamanho_key?: string | null; valores: unknown[] }[] }[] } }>(c,
        "SELECT public._integracao_exemplo($1::text[], 1) AS r", [campos])).r;
      const r1 = await ex();
      expect(r1.produtos).toHaveLength(2);
      const idx = (k: string) => ordenados.indexOf(k);
      for (const [i, p] of r1.produtos.entries()) {
        const n = i + 1;
        expect(p.linhas.map((l) => l.tipo)).toEqual(["produto", "pai", "variante", "variante"]);
        const esperada = (await um<{ k: string }>(c, "SELECT md5('exemplo-pai-' || $1::int)::uuid::text AS k", [n])).k;
        const [prod, pai, fp, fm] = p.linhas;
        expect(prod.variante_key ?? null).toBeNull();
        expect([pai.variante_key, fp.variante_key, fm.variante_key]).toEqual([esperada, esperada, esperada]);
        expect([pai.tamanho_key, fp.tamanho_key, fm.tamanho_key]).toEqual([null, "P", "M"]);
        expect(pai.valores[idx("nome")]).toBe(`Produto Exemplo ${n} Cor Exemplo`);
        expect(pai.valores[idx("ref_sku")]).toBe(`EXPL${String(n).padStart(4, "0")}-COR`);
        expect(pai.valores[idx("cor_base")]).toBe("Cor Exemplo");
        expect(pai.valores[idx("cor_apelido")]).toBe("Apelido Exemplo");
        expect(pai.valores[idx("tamanho")]).toBeNull();
        expect(pai.valores[idx("titulo")]).toBe(fp.valores[idx("titulo")]);
        expect(fp.valores[idx("tamanho")]).toBe("P");
        expect(pai.valores[idx("foto")]).toEqual(idx("foto") >= 0 ? [] : undefined);
      }
      expect(await ex()).toEqual(r1); // estável
      expect((await um<{ v: string }>(c, "SELECT provolatile::text AS v FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_EXEMPLO])).v).toBe("i");
    });
  });

  it("assinatura HMAC inclui o pai: mudar a sigla da cor muda a assinatura (só o pai muda; as filhas têm SKU manual)", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      const a1 = await assinatura(c, m.id);
      expect(await assinatura(c, m.id)).toBe(a1); // estável
      await c.query("UPDATE public.cores SET sigla_sku = 'QQ' WHERE id = $1", [m.corId]);
      const a2 = await assinatura(c, m.id);
      expect(a2).not.toBe(a1);
    });
  });

  it("fixture do nome: os casos SEM tamanho (o nome/título do PAI) = _integracao_nome_sublinha do banco (CASOS_NOME_SUBLINHA, o mesmo arquivo do lado TS)", async () => {
    await withTx(async (c) => {
      await ida(c);
      const semTam = CASOS_NOME_SUBLINHA.filter((k) => k.tam === null || k.tam === "");
      expect(semTam.length).toBeGreaterThanOrEqual(5);
      for (const k of semTam) {
        const r = await um<{ n: string | null }>(c, "SELECT public._integracao_nome_sublinha($1, $2, $3, $4, $5) AS n", [k.nome, k.base, k.apelido, k.tam, k.modo]);
        expect(r.n, JSON.stringify(k)).toBe(k.esperado);
      }
    });
  });

  it("ida: idempotente (2×), mantém ACL/atributos das 3 funções, recusa se uma dependência mudou (paicor2_dep) ou se a T1 não está aplicada", async () => {
    await withTx(async (c) => {
      await ida(c);
      const sigs = [SIG_RETRATO, SIG_MARCAR, SIG_EXEMPLO];
      const attrs = async (s: string) => (await um<{ a: string }>(c, "SELECT concat_ws('|', prosecdef, provolatile, proconfig::text, prorettype::regtype::text, proowner::regrole::text) AS a FROM pg_proc WHERE oid = to_regprocedure($1)", [s])).a;
      const antes = await Promise.all(sigs.map(async (s) => [await md5De(c, s), await aclDe(c, s), await attrs(s)]));
      expect(await aplica(c, MIG)).toBe("PASSOU");
      expect(await Promise.all(sigs.map(async (s) => [await md5De(c, s), await aclDe(c, s), await attrs(s)]))).toEqual(antes);
      for (const s of sigs) expect(await md5De(c, s), s).toBe(PAICOR_MD5["310000"]?.[s]?.depois);
      // ACL/atributos = os de ANTES (o _down devolve o texto antigo e CREATE OR REPLACE preserva): igual
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      expect(await Promise.all(sigs.map(async (s) => [await aclDe(c, s), await attrs(s)]))).toEqual(antes.map((a) => [a[1], a[2]]));
      expect(await aplica(c, MIG)).toBe("PASSOU");
      // dependência mudada: o texto de _integracao_titulo_sublinha ganha 1 comentário
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure('public._integracao_titulo_sublinha(text,text,text,text)')) AS d")).d;
      await c.query(def.replace("-- Titulo da sublinha", "-- (mexido) Titulo da sublinha"));
      const e1 = await aplica(c, MIG);
      expect(e1).toMatch(/^P0001 paicor2_dep: /);
      expect(/^[\x20-\x7E]*$/.test(e1)).toBe(true);
      await c.query(def);
      expect(await aplica(c, MIG)).toBe("PASSOU");
      // T1 ausente (CHECK de 2 valores, sem o pai): a ida recusa
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      expect(await aplica(c, "supabase/rollback/20261231300000_integracao_pai_cor_schema_down.sql")).toBe("PASSOU");
      const e2 = await aplica(c, MIG);
      expect(e2).toMatch(/^P0001 paicor2_/);
      expect(/^[\x20-\x7E]*$/.test(e2)).toBe(true);
    });
  });

  it("travas (pg_locks por DIFERENÇA): a ida é só catálogo (nenhuma trava de tabela pesada); o _down trava integracao_linhas em SHARE ROW EXCLUSIVE e mais nada", async () => {
    await withTx(async (c) => {
      await ida(c);
      const PESADAS = new Set(["ShareLock", "ShareRowExclusiveLock", "ExclusiveLock", "AccessExclusiveLock"]);
      const travas = async () =>
        new Map((await c.query(
          `SELECT l.relation::oid::text AS oid, l.relation::regclass::text AS rel, l.mode FROM pg_locks l WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation'`)).rows
          .map((x: { oid: string; rel: string; mode: string }) => [`${x.oid}|${x.mode}`, x]));
      const novas = async (fn: () => Promise<unknown>) => {
        const antes = await travas();
        await fn();
        return [...(await travas()).entries()].filter(([k, v]) => !antes.has(k) && PESADAS.has(v.mode)).map(([, v]) => `${v.rel.replace(/^public\./, "")} ${v.mode}`).sort();
      };
      expect(await novas(async () => expect(await aplica(c, DOWN)).toBe("PASSOU"))).toEqual(["integracao_linhas ShareRowExclusiveLock"]);
      expect(await novas(async () => expect(await aplica(c, MIG)).toBe("PASSOU"))).toEqual([]);
    });
  });

  it("_down: apaga os pais gravados, devolve os 3 md5 ANTES; a variante_key das variantes fica (coluna inerte); recusa se uma função está com texto de outra frente", async () => {
    await withTx(async (c) => {
      await ida(c);
      const m = await modeloInterno(c);
      await corExtra(c, m);
      await marcar(c, m.id);
      const cont = async () => (await um<{ p: number; v: number; vk: number }>(c,
        "SELECT count(*) FILTER (WHERE tipo = 'pai')::int AS p, count(*) FILTER (WHERE tipo = 'variante')::int AS v, count(*) FILTER (WHERE tipo = 'variante' AND variante_key IS NOT NULL)::int AS vk FROM public.integracao_linhas WHERE modelo_id = $1", [m.id]));
      expect(await cont()).toEqual({ p: 2, v: 4, vk: 4 });
      // texto de outra frente: recusa e nada muda
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_EXEMPLO])).d;
      await c.query(def.replace("-- P-82 A", "-- (outra frente) P-82 A"));
      const bloqueado = await aplica(c, DOWN);
      expect(bloqueado).toMatch(/^P0001 paicor2_down: /);
      expect(/^[\x20-\x7E]*$/.test(bloqueado)).toBe(true);
      expect(await cont()).toEqual({ p: 2, v: 4, vk: 4 });
      await c.query(def);
      // normal
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      expect(await cont()).toEqual({ p: 0, v: 4, vk: 4 });
      for (const [s, md5] of Object.entries(ANTES)) expect(await md5De(c, s), s).toBe(md5);
      // idempotente
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      for (const [s, md5] of Object.entries(ANTES)) expect(await md5De(c, s), s).toBe(md5);
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// T3 (banco) — LEITURA: `_integracao_ler`, `integracao_gerar_json_ler`, `integracao_listar` (migration `20261231320000_integracao_pai_cor_ler`)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const MIG3 = "supabase/migrations/20261231320000_integracao_pai_cor_ler.sql";
const DOWN3 = "supabase/rollback/20261231320000_integracao_pai_cor_ler_down.sql";
const SIG_LER = "public._integracao_ler(text,boolean,text,integer,text,text)";
const SIG_GERAR = "public.integracao_gerar_json_ler(uuid[],uuid)";
const SIG_LISTAR = "public.integracao_listar(text,jsonb,integer,integer)";
const ANTES3 = {
  [SIG_LER]: "1ac58b343e992fefe0062dac512e11eb",
  [SIG_GERAR]: "5ba46a17792ddaba7a6e13e1cb1a101d",
  [SIG_LISTAR]: "5fd15e4b95fc5555e055935a67af62e8",
} as const;
const SIGS3 = [SIG_LER, SIG_GERAR, SIG_LISTAR];
const SIG_VALORES = "public._integracao_valores(integracao_linhas,text[],text[])";

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
let seqIp = 0;
const ipNovo = (): string => `198.51.100.${(Date.now() + seqIp++) % 250}-pc3-${seqIp}`; // único por chamada (o bloqueio por IP só vale para chave errada)

/** A ida da T3 (e a da T2/T1 que ela exige) DENTRO da txn; Loja Teste com o padrão vivo de campos. */
async function idaLer(c: Client): Promise<void> {
  await prepara(c, 6);
  await aplicaPaiCor(c, "320000");
  await comoUsuario(c, U);
  await keywordsLoja(c, "k");
  await camposLoja(c, await padraoCampos(c));
}
/** Estado "só até a T2" (a 310000 viva, a 320000 NÃO): tira a 320000 se o gancho PAICOR_TXN a trouxe; é o ponto de partida dos testes da ida/volta da T3. */
async function soAteT2(c: Client): Promise<void> {
  await prepara(c, 6);
  await voltaPaiCorSePreciso(c, "310000");
  await aplicaPaiCor(c, "310000");
  await comoUsuario(c, U);
  await keywordsLoja(c, "k");
  await camposLoja(c, await padraoCampos(c));
}
/** Isola a Loja Teste: nenhum produto integrável/integrado além dos do teste (a página da API e o `n_total` contam os da loja inteira). */
async function isolaLoja(c: Client): Promise<void> {
  await c.query("UPDATE public.integracao_produtos SET estado = 'nao_integravel' WHERE tenant_id = $1", [T]);
}
async function chaveApi(c: Client): Promise<{ id: string; chave: string }> {
  return (await um<{ r: { id: string; chave: string } }>(c, "SELECT public.integracao_chave_criar($1) AS r", ["ERP pai-cor"])).r;
}
type LinhaLer = { tipo: string; loja_nome: string | null; variante_key: string | null; tamanho_key: string | null; valores: unknown[] };
type ProdLer = { modelo_id: string; estado: string; assinatura: string; integrado_em: string | null; linhas: LinhaLer[] };
type RespLer = { status: string; modo: string; chaves_colunas: string[]; produtos: ProdLer[]; proximo_cursor: string | null; pagina: { limite: number; maximo: number }; chave_id: string; acesso_id: string };
async function lerLoja(c: Client, k: string, o: { modo?: string; limite?: number | null; cursor?: string | null; incluir?: boolean } = {}): Promise<RespLer> {
  return (await um<{ r: RespLer }>(c, "SELECT public._integracao_ler_loja($1, $2::uuid, $3, $4, $5, $6, $7) AS r",
    [sha(k), T, o.incluir ?? false, o.cursor ?? null, o.limite === undefined ? 500 : o.limite, o.modo ?? "normal", ipNovo()])).r;
}
type ProdListar = {
  modelo_id: string; pais: Pai[]; sublinhas: unknown[]; retrato: { v: number } | null; retrato_difere: string[]; vivo: { v: number; linhas: Linha[] };
};
async function listar(c: Client, busca: string): Promise<ProdListar[]> {
  return (await um<{ r: { produtos: ProdListar[] } }>(c,
    "SELECT public.integracao_listar('todos', jsonb_build_object('busca', $1::text), 1, 50) AS r", [busca])).r.produtos;
}
const attrs = async (c: Client, s: string): Promise<string> =>
  (await um<{ a: string }>(c, "SELECT concat_ws('|', prosecdef, provolatile, proconfig::text, prorettype::regtype::text, proowner::regrole::text) AS a FROM pg_proc WHERE oid = to_regprocedure($1)", [s])).a;

describe.skipIf(!RODA)("integracao pai por cor — T3: leitura (_integracao_ler, gerar_json_ler, listar), ida/_down, LIFO", () => {
  it("_integracao_ler (normal, via _integracao_ler_loja): cada linha traz tipo/variante_key/tamanho_key; pai tamanho_key null; produto null/null; a página conta PRODUTOS (limite 1, produto de 2 cores = 7 linhas, proximo_cursor)", async () => {
    await withTx(async (c) => {
      await idaLer(c);
      await isolaLoja(c);
      const m = await modeloInterno(c);
      const b = await corExtra(c, m); // m = 2 cores → 7 linhas
      const q = await modeloInterno(c); // q = 1 cor → 4 linhas
      expect(await marcar(c, m.id)).toEqual({ marcados: 1 });
      expect(await marcar(c, q.id)).toEqual({ marcados: 1 });
      const k = await chaveApi(c);
      const kA = await chave(c, m.corId, m.apelidoId);
      const kB = await chave(c, b.corId, null);
      const kQ = await chave(c, q.corId, q.apelidoId);
      const p1 = await lerLoja(c, k.chave, { limite: 1 });
      expect(p1.status).toBe("ok");
      expect(p1.produtos).toHaveLength(1); // a página conta PRODUTOS, não linhas
      expect(p1.pagina.limite).toBe(1);
      expect(p1.proximo_cursor).toEqual(expect.any(String));
      const p2 = await lerLoja(c, k.chave, { limite: 1, cursor: p1.proximo_cursor });
      expect(p2.status).toBe("ok");
      expect(p2.produtos).toHaveLength(1);
      expect(p2.proximo_cursor).toBeNull();
      const todos = [...p1.produtos, ...p2.produtos];
      expect(todos.map((p) => p.modelo_id).sort()).toEqual([m.id, q.id].sort());
      for (const [pg, prod] of [[p1, p1.produtos[0]], [p2, p2.produtos[0]]] as const) {
        expect(prod.linhas, `${pg === p1 ? "pág. 1" : "pág. 2"} ${prod.modelo_id}`).toHaveLength(prod.modelo_id === m.id ? 7 : 4);
        for (const l of prod.linhas) expect(Object.keys(l).sort(), l.tipo).toEqual(["loja_nome", "tamanho_key", "tipo", "valores", "variante_key"]);
      }
      const pm = todos.find((p) => p.modelo_id === m.id)!;
      const pq = todos.find((p) => p.modelo_id === q.id)!;
      expect(pm.linhas.map((l) => [l.tipo, l.variante_key, l.tamanho_key])).toEqual([
        ["produto", null, null],
        ["pai", kA, null], ["variante", kA, "38|P"], ["variante", kA, "40|M"],
        ["pai", kB, null], ["variante", kB, "38|P"], ["variante", kB, "40|M"],
      ]);
      expect(pq.linhas.map((l) => [l.tipo, l.variante_key, l.tamanho_key])).toEqual([
        ["produto", null, null], ["pai", kQ, null], ["variante", kQ, "38|P"], ["variante", kQ, "40|M"],
      ]);
      // os valores continuam POSICIONAIS (chaves_colunas); o pai não tem tamanho, as filhas P/M
      const idxTam = p1.chaves_colunas.indexOf("tamanho");
      expect(idxTam).toBeGreaterThanOrEqual(0);
      expect(pm.linhas.map((l) => l.valores[idxTam])).toEqual([null, null, "P", "M", null, "P", "M"]);
      for (const l of pm.linhas) expect(l.valores).toHaveLength(p1.chaves_colunas.length);
    });
  });

  it("modo teste: o exemplo chega com pai + 2 variantes, as 3 com a mesma variante_key (md5 estável) e tamanho_key null/P/M", async () => {
    await withTx(async (c) => {
      await idaLer(c);
      const k = await chaveApi(c);
      const r = await lerLoja(c, k.chave, { modo: "teste", limite: null });
      expect(r.status).toBe("ok");
      expect(r.modo).toBe("teste");
      expect(r.produtos).toHaveLength(2);
      for (const [i, p] of r.produtos.entries()) {
        const esperada = (await um<{ k: string }>(c, "SELECT md5('exemplo-pai-' || $1::int)::uuid::text AS k", [i + 1])).k;
        // a linha `produto` do exemplo NÃO traz as 2 chaves (undefined; no modo normal vêm null explícito) — o site trata ausente como null
        expect(p.linhas.map((l) => [l.tipo, l.variante_key ?? null, l.tamanho_key ?? null])).toEqual([
          ["produto", null, null], ["pai", esperada, null], ["variante", esperada, "P"], ["variante", esperada, "M"],
        ]);
      }
    });
  });

  it("integracao_gerar_json_ler: mesmas linhas/chaves que _integracao_ler para os mesmos produtos; o trecho da CTE (com_linhas) é IDÊNTICO nas 2 funções", async () => {
    await withTx(async (c) => {
      await idaLer(c);
      await isolaLoja(c);
      const m = await modeloInterno(c);
      await corExtra(c, m);
      const q = await modeloInterno(c);
      await marcar(c, m.id);
      await marcar(c, q.id);
      const k = await chaveApi(c);
      const api = await lerLoja(c, k.chave);
      const g = (await um<{ r: RespLer & { fora: unknown[] } }>(c, "SELECT public.integracao_gerar_json_ler($1::uuid[], $2::uuid) AS r", [[m.id, q.id], T])).r;
      expect(g.status).toBe("ok");
      expect(g.fora).toEqual([]);
      expect(g.chaves_colunas).toEqual(api.chaves_colunas);
      expect(g.produtos).toEqual(api.produtos); // modelo_id, estado, assinatura, integrado_em e as linhas (inclusive variante_key/tamanho_key), na mesma ordem
      const pm = g.produtos.find((p) => p.modelo_id === m.id)!;
      expect(pm.linhas.map((l) => l.tipo)).toEqual(["produto", "pai", "variante", "variante", "pai", "variante", "variante"]);
      for (const p of g.produtos) for (const l of p.linhas) expect(Object.keys(l).sort(), l.tipo).toEqual(["loja_nome", "tamanho_key", "tipo", "valores", "variante_key"]);
      // anti-drift de TEXTO: o trecho que monta a linha é o mesmo nas 2 funções (mudou numa => muda na outra)
      const trecho = async (sig: string): Promise<string> => {
        const d = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
        const i = d.indexOf("SELECT jsonb_agg(jsonb_build_object('tipo', l.tipo");
        const j = d.indexOf("AS linhas", i);
        expect(i, sig).toBeGreaterThan(0);
        expect(j, sig).toBeGreaterThan(i);
        return d.slice(i, j + "AS linhas".length);
      };
      const tLer = await trecho(SIG_LER);
      expect(await trecho(SIG_GERAR)).toBe(tLer);
      expect(tLer).toContain("'variante_key', l.variante_key, 'tamanho_key', l.tamanho_key");
    });
  });

  it("formato REAL de `aviamentos` (A1, doc para a T4): fora de `linhas[]`; vai posicional em `valores` e em `chaves_colunas` — a correção é do SITE", async () => {
    await withTx(async (c) => {
      await idaLer(c);
      await isolaLoja(c);
      await camposLoja(c, [...(await padraoCampos(c)), "aviamentos"]);
      const m = await modeloInterno(c);
      await marcar(c, m.id);
      const k = await chaveApi(c);
      const r = await lerLoja(c, k.chave);
      const p = r.produtos.find((x) => x.modelo_id === m.id)!;
      const idx = r.chaves_colunas.indexOf("aviamentos");
      expect(idx).toBe(r.chaves_colunas.length - 1); // é a 23ª chave do layout, no fim da união
      for (const l of p.linhas) expect(Object.keys(l), `${l.tipo}: nenhuma chave 'aviamentos' na linha`).not.toContain("aviamentos");
      expect(Array.isArray(p.linhas[0].valores[idx])).toBe(true); // linha produto: o array jsonb na posição
      for (const l of p.linhas.slice(1)) expect(l.valores[idx], `${l.tipo} ${l.tamanho_key}`).toEqual([]); // pai/variante: coalesce(coluna, '[]')
    });
  });

  it("listar: pais[] = os 7 campos por cor ({variante_key, variante_ordem, cor_nome, apelido_nome, sku_cor, nome, titulo}), iguais aos do retrato vivo; sublinhas segue = meta", async () => {
    await withTx(async (c) => {
      await idaLer(c);
      const m = await modeloInterno(c);
      await corExtra(c, m);
      const ret = await retrato(c, m.id);
      const lista = await listar(c, m.ref);
      expect(lista).toHaveLength(1);
      const p = lista[0];
      expect(p.modelo_id).toBe(m.id);
      expect(p.pais).toHaveLength(2);
      for (const x of p.pais) expect(Object.keys(x).sort()).toEqual(["apelido_nome", "cor_nome", "nome", "sku_cor", "titulo", "variante_key", "variante_ordem"]);
      expect(p.pais).toEqual(ret.pais);
      expect(p.sublinhas).toEqual(ret.meta); // 'sublinhas' = meta (só as variantes), como hoje
      expect(p.sublinhas).toHaveLength(4);
      expect(p.vivo.v).toBe(6);
      expect(p.vivo.linhas.map((l) => l.tipo)).toEqual(["produto", "pai", "variante", "variante", "pai", "variante", "variante"]);
    });
  });

  it("listar: integrável v=6 + mudar sigla_sku da cor → retrato_difere contém 'sublinhas' (só o PAI muda: as filhas têm SKU manual); sem mudar nada, não contém", async () => {
    await withTx(async (c) => {
      await idaLer(c);
      const m = await modeloInterno(c);
      expect(await marcar(c, m.id)).toEqual({ marcados: 1 });
      const difere = async () => (await listar(c, m.ref))[0].retrato_difere;
      expect((await listar(c, m.ref))[0].retrato?.v).toBe(6);
      expect(await difere()).not.toContain("sublinhas");
      await c.query("UPDATE public.cores SET sigla_sku = 'QQ' WHERE id = $1", [m.corId]);
      expect(await difere()).toContain("sublinhas");
    });
  });

  it("listar: retrato GRAVADO v=5 (à mão, sem pais) contra o vivo v=6 → NÃO acende 'sublinhas' por causa do pai (guarda v>=6 nas 2 CTEs); v=6 gravado sem o pai → acende (o pai conta)", async () => {
    await withTx(async (c) => {
      await idaLer(c);
      const m5 = await modeloInterno(c);
      const m6 = await modeloInterno(c);
      await marcar(c, m5.id);
      await marcar(c, m6.id);
      // m5: retrato gravado como o de ANTES desta frente (v=5, nenhuma linha pai)
      await c.query(
        `UPDATE public.integracao_produtos
            SET retrato = jsonb_set(jsonb_set(retrato, '{v}', '5'::jsonb), '{linhas}',
                  (SELECT jsonb_agg(l.x ORDER BY l.n) FROM jsonb_array_elements(retrato -> 'linhas') WITH ORDINALITY AS l(x, n) WHERE l.x ->> 'tipo' <> 'pai'))
          WHERE modelo_id = $1`, [m5.id]);
      // m6: retrato v=6 do qual alguém tirou a linha pai (a v=6 compara o pai)
      await c.query(
        `UPDATE public.integracao_produtos
            SET retrato = jsonb_set(retrato, '{linhas}',
                  (SELECT jsonb_agg(l.x ORDER BY l.n) FROM jsonb_array_elements(retrato -> 'linhas') WITH ORDINALITY AS l(x, n) WHERE l.x ->> 'tipo' <> 'pai'))
          WHERE modelo_id = $1`, [m6.id]);
      const v5 = (await listar(c, m5.ref))[0];
      expect(v5.retrato?.v).toBe(5);
      expect(v5.vivo.v).toBe(6);
      expect(v5.retrato_difere).not.toContain("sublinhas"); // vivo tem o pai, o gravado v=5 não: NÃO é diferença
      await c.query("UPDATE public.cores SET sigla_sku = 'QQ' WHERE id = $1", [m5.corId]);
      expect((await listar(c, m5.ref))[0].retrato_difere).not.toContain("sublinhas"); // só o pai mudou, e o v=5 não o compara
      const v6 = (await listar(c, m6.ref))[0];
      expect(v6.retrato?.v).toBe(6);
      expect(v6.retrato_difere).toContain("sublinhas");
    });
  });

  it("ida: md5 DEPOIS das 3 = PAICOR_MD5; ACL/atributos iguais aos de antes; idempotente (2×); _down devolve os 3 md5 ANTES (e é idempotente)", async () => {
    await withTx(async (c) => {
      await soAteT2(c);
      const snap = async () => Promise.all(SIGS3.map(async (s) => [await md5De(c, s), await aclDe(c, s), await attrs(c, s)]));
      const antes = await snap();
      expect(antes.map((a) => a[0])).toEqual(SIGS3.map((s) => ANTES3[s as keyof typeof ANTES3]));
      expect(await aplica(c, MIG3)).toBe("PASSOU");
      const depois = await snap();
      for (const [i, s] of SIGS3.entries()) {
        expect(depois[i][0], s).toBe(PAICOR_MD5["320000"]?.[s]?.depois);
        expect(depois[i][0], s).not.toBe(antes[i][0]);
        expect([depois[i][1], depois[i][2]], `${s} ACL/atributos`).toEqual([antes[i][1], antes[i][2]]);
      }
      expect(await paiCorViva(c, "320000")).toBe(true);
      expect(await aplica(c, MIG3)).toBe("PASSOU"); // idempotente
      expect(await snap()).toEqual(depois);
      expect(await aplica(c, DOWN3)).toBe("PASSOU");
      expect(await snap()).toEqual(antes);
      expect(await paiCorViva(c, "320000")).toBe(false);
      expect(await aplica(c, DOWN3)).toBe("PASSOU"); // idempotente
      expect(await snap()).toEqual(antes);
      expect(await aplica(c, MIG3)).toBe("PASSOU");
      expect(await snap()).toEqual(depois);
    });
  });

  it("guardas: sem a T2 (retrato v=5) a ida recusa paicor3_t2; dependência mudada (_integracao_valores) recusa paicor3_dep; função com texto de outra frente recusa paicor3_fn; tudo ASCII e nada muda", async () => {
    await withTx(async (c) => {
      await soAteT2(c);
      // dependência com 1 comentário a mais
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_VALORES])).d;
      expect(def).toContain("[tecav v1]");
      await c.query(def.replace("[tecav v1]", "(mexido) [tecav v1]"));
      const e1 = await aplica(c, MIG3);
      expect(e1).toMatch(/^P0001 paicor3_dep: /);
      expect(/^[\x20-\x7E]*$/.test(e1)).toBe(true);
      await c.query(def);
      // texto de outra frente numa das 3
      const defLer = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_LER])).d;
      await c.query(defLer.replace("-- P-82 A", "-- (outra frente) P-82 A"));
      const e2 = await aplica(c, MIG3);
      expect(e2).toMatch(/^P0001 paicor3_fn: /);
      expect(/^[\x20-\x7E]*$/.test(e2)).toBe(true);
      await c.query(defLer);
      expect(await md5De(c, SIG_LER)).toBe(ANTES3[SIG_LER]);
      // sem a T2: a 310000 volta (o retrato v=5) e a ida da T3 recusa
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      const e3 = await aplica(c, MIG3);
      expect(e3).toMatch(/^P0001 paicor3_t2: /);
      expect(/^[\x20-\x7E]*$/.test(e3)).toBe(true);
      for (const s of SIGS3) expect(await md5De(c, s), s).toBe(ANTES3[s as keyof typeof ANTES3]);
      // e a T2 de volta: a ida da T3 passa
      expect(await aplica(c, MIG)).toBe("PASSOU");
      expect(await aplica(c, MIG3)).toBe("PASSOU");
    });
  });

  it("travas (pg_locks por DIFERENÇA): ida e _down são só catálogo — nenhuma trava de tabela pesada", async () => {
    await withTx(async (c) => {
      await soAteT2(c);
      const PESADAS = new Set(["ShareLock", "ShareRowExclusiveLock", "ExclusiveLock", "AccessExclusiveLock"]);
      const travas = async () =>
        new Map((await c.query(`SELECT l.relation::oid::text AS oid, l.relation::regclass::text AS rel, l.mode FROM pg_locks l WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation'`)).rows
          .map((x: { oid: string; rel: string; mode: string }) => [`${x.oid}|${x.mode}`, x]));
      const novas = async (fn: () => Promise<unknown>) => {
        const antes = await travas();
        await fn();
        return [...(await travas()).entries()].filter(([k, v]) => !antes.has(k) && PESADAS.has(v.mode)).map(([, v]) => `${v.rel.replace(/^public\./, "")} ${v.mode}`).sort();
      };
      expect(await novas(async () => expect(await aplica(c, MIG3)).toBe("PASSOU"))).toEqual([]);
      expect(await novas(async () => expect(await aplica(c, DOWN3)).toBe("PASSOU"))).toEqual([]);
    });
  });

  // Ruling P7 (revisão T3 / T8a): ANTES o `_down` da 310000 com a 320000 por cima PASSAVA e apagava os pais que a leitura da 320000 espera (aviso falso em `sublinhas`); agora RECUSA.
  it("LIFO guardado (P7): o _down da 310000 com a 320000 VIVA recusa (P0001 paicor2_down, ASCII) e NADA muda; desfeita a 320000 antes, ele passa", async () => {
    await withTx(async (c) => {
      await idaLer(c);
      const m = await modeloInterno(c);
      await marcar(c, m.id);
      const pais = async () => (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.integracao_linhas WHERE modelo_id = $1 AND tipo = 'pai'", [m.id])).n;
      const md5s = async () => Promise.all([SIG_RETRATO, SIG_MARCAR, SIG_EXEMPLO, ...SIGS3].map((s) => md5De(c, s)));
      expect(await pais()).toBe(1);
      const antes = await md5s();
      expect(antes[3]).toBe(PAICOR_MD5["320000"]?.[SIG_LER]?.depois); // a 320000 está viva (o sentinela dela)
      const e = await aplica(c, DOWN); // 310000_down direto, com a 320000 por cima
      expect(e).toMatch(/^P0001 paicor2_down: a 20261231320000 \(leitura\) ainda esta viva \(_integracao_ler com md5 adfa6a2b/);
      expect(/^[\x20-\x7E]*$/.test(e)).toBe(true);
      expect(await pais()).toBe(1); // nada apagado
      expect(await md5s()).toEqual(antes); // nenhuma função mexida
      expect(await paiCorViva(c, "310000")).toBe(true);
      expect(await paiCorViva(c, "320000")).toBe(true);
      // a ordem LIFO certa: 320000 → 310000
      expect(await aplica(c, DOWN3)).toBe("PASSOU");
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      expect(await pais()).toBe(0);
      const esperados = { ...ANTES, ...ANTES3 } as Record<string, string>;
      for (const sig of [SIG_RETRATO, SIG_MARCAR, SIG_EXEMPLO, ...SIGS3]) expect(await md5De(c, sig), sig).toBe(esperados[sig]);
    });
  });

  // O buraco que a guarda do `_down` da 310000 fecha, visto do outro lado: a 310000 desfeita FORA DE ORDEM (aqui montada com o arquivo adulterado, só neste teste — a guarda nova já impede de chegar
  // lá pelo caminho normal) + o `_down` da 300000 (CHECK de 2 valores) com a 320000 por cima. Sem a guarda própria, o `_down_drop` apagaria as colunas que o `_integracao_ler` da 320000 lê
  // (42703 na API e no Gerar JSON). Cada recusa tem de ser a PRÓPRIA guarda nova (não a do CHECK nem a da citação do helper, que aqui já estão satisfeitas).
  it("LIFO guardado (P7): o 300000_down_drop com a 320000 VIVA recusa (P0001 paicor_down_drop, ASCII) e as colunas FICAM; desfeita a 320000, ele passa e as colunas somem", async () => {
    await withTx(async (c) => {
      await idaLer(c);
      const raiz = fileURLToPath(new URL("../../", import.meta.url));
      const ler320 = PAICOR_MD5["320000"]?.[SIG_LER]?.depois as string;
      const texto = readFileSync(raiz + DOWN, "utf8");
      expect(texto.split(ler320)).toHaveLength(2); // o md5 da 320000 aparece 1× (na guarda LIFO nova)
      expect(await aplicaTexto(c, texto.replace(ler320, "0".repeat(32)), "310000_down sem a guarda LIFO (so teste)")).toBe("PASSOU");
      expect(await paiCorViva(c, "310000")).toBe(false); // a 310000 foi desfeita...
      expect(await paiCorViva(c, "320000")).toBe(true); // ...e a 320000 segue de pé por cima dela
      expect(await aplica(c, "supabase/rollback/20261231300000_integracao_pai_cor_schema_down.sql")).toBe("PASSOU"); // CHECK de 2 valores (sem pai)
      const colunas = async () => (await um<{ n: number }>(c,
        "SELECT count(*)::int AS n FROM pg_attribute WHERE attrelid = 'public.integracao_linhas'::regclass AND attname IN ('variante_key','tamanho_key') AND NOT attisdropped")).n;
      const ler = await md5De(c, SIG_LER);
      expect(await colunas()).toBe(2);
      const e = await aplica(c, PAICOR_DOWN_DROP_300000);
      expect(e).toMatch(/^P0001 paicor_down_drop: a 20261231320000 \(leitura\) ainda esta viva \(_integracao_ler com md5 adfa6a2b/);
      expect(/^[\x20-\x7E]*$/.test(e)).toBe(true);
      expect(await colunas()).toBe(2); // nada mudou
      expect(await md5De(c, SIG_LER)).toBe(ler);
      // desfeita a 320000, o drop passa
      expect(await aplica(c, DOWN3)).toBe("PASSOU");
      expect(await aplica(c, PAICOR_DOWN_DROP_300000)).toBe("PASSOU");
      expect(await colunas()).toBe(0);
    });
  });

  it("volta inteira LIFO (voltaPaiCorSePreciso): 320000 → 310000 → 300000 devolvem os 6 md5 ANTES e o CHECK de 2 valores; reaplicar tudo volta ao DEPOIS", async () => {
    await withTx(async (c) => {
      await idaLer(c);
      const todas = [SIG_RETRATO, SIG_MARCAR, SIG_EXEMPLO, ...SIGS3];
      const vivos = await Promise.all(todas.map((s) => md5De(c, s)));
      expect(await paiCorViva(c, "300000")).toBe(true);
      expect(await paiCorViva(c, "310000")).toBe(true);
      expect(await paiCorViva(c, "320000")).toBe(true);
      expect(await vRetratoVivo(c)).toBe(6); // o helper das suítes antigas conhece o marcador do pai por cor
      await voltaPaiCorSePreciso(c);
      expect(await vRetratoVivo(c)).toBe(5); // o retrato de volta é o da tecav (53º), marcador 5
      expect(await paiCorViva(c, "320000")).toBe(false);
      expect(await paiCorViva(c, "310000")).toBe(false);
      expect(await paiCorViva(c, "300000")).toBe(false);
      const esperados = { ...ANTES, ...ANTES3 } as Record<string, string>;
      for (const s of todas) expect(await md5De(c, s), s).toBe(esperados[s]);
      expect((await um<{ d: string }>(c, "SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = 'public.integracao_linhas'::regclass AND conname = 'integracao_linhas_tipo_chk'")).d)
        .toBe("CHECK ((tipo = ANY (ARRAY['produto'::text, 'variante'::text])))");
      // a volta parcial tira só o que vem depois: "310000" deixa a 300000 (schema) de pé
      await aplicaPaiCor(c);
      expect(await Promise.all(todas.map((s) => md5De(c, s)))).toEqual(vivos);
      await voltaPaiCorSePreciso(c, "310000");
      expect(await paiCorViva(c, "320000")).toBe(false);
      expect(await paiCorViva(c, "310000")).toBe(true);
      expect(await md5De(c, SIG_LER)).toBe(ANTES3[SIG_LER]);
    });
  });
});
