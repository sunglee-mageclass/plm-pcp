// Achados MÉDIOS R16 — preço M7 (P-186 A): no custo REAL do modelo interno cortado, a M.O. é POR SERVIÇO — o lançado
// quando existe o bloco externo (ativo), senão a M.O. prevista daquele serviço (linha de modelo_servico_mo); costura
// interna sempre a prevista; "Geral (legado)" substituída pelo lançado de serviço sem linha própria.
// + caronas na mesma função: R12 INFO 6 (compra recebida sem valor real → valor da compra/landed, nunca 0) e preço M1
// (insumos da revenda = Σ custo_previsto, sem multiplicar o consumo de novo; anti-drift com a ficha).
// Migration 20261026200000_custo_real_mo_prevista. Tudo em txn revertida (nada grava); só na cópia local.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, comoUsuario, um, TENANT_TESTE, ehBancoLocal, semJwt } from "./db";
import { totaisBom } from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";
import { recomputeEtiqueta, type EtiquetaInfo } from "@/components/desenvolvimento/modelo-detail/types";
import { md5CamadaSucessor } from "./camada-helpers";

const RODA = hasDb && ehBancoLocal();

/** (Deploy F, 71o) Produto INTERNO com o recebimento confirmado nao aceita servico novo (`exp_recebimento_confirmado:`): os testes que MEXEM nos servicos da VESTAL (fixture ja confirmada na copia) desmarcam a Expedicao dela antes. */
async function desmarcaExpedicao(c: Client, cadId: string): Promise<void> {
  await semJwt(c, async () => {
    await c.query("UPDATE public.controle_qualidade SET status = 'pendente', confirmado_at = NULL WHERE cad_id = $1 AND status = 'confirmado'", [cadId]);
  });
}
const SIG = "public._custo_unitario_modelos_core(uuid[])";
const MD5_DEPOIS = "4bf2770e4932d00914d5209a71ca6312";

type Custo = {
  previsto: number;
  real: number | null;
  confirmado: boolean;
  mao_obra_real: number;
  mao_obra_previsto: number;
};
async function custos(c: Client, ids: string[]): Promise<Record<string, Custo>> {
  const r = await um<{ j: Record<string, any> }>(c, `select public._custo_unitario_modelos_core($1::uuid[]) j`, [ids]);
  const out: Record<string, Custo> = {};
  for (const [k, v] of Object.entries(r.j ?? {}))
    out[k] = {
      previsto: Number(v.previsto),
      real: v.real == null ? null : Number(v.real),
      confirmado: v.confirmado,
      mao_obra_real: Number(v.mao_obra_real),
      mao_obra_previsto: Number(v.mao_obra_previsto),
    };
  return out;
}
async function custo(c: Client, id: string): Promise<Custo> {
  return (await custos(c, [id]))[id];
}

/** Modelo interno cortado sintético: cad enviado ao corte + grade 10 peças; sem material (materiais = 0). */
async function cortado(c: Client) {
  await comoUsuario(c);
  const m = await um<{ id: string }>(
    c,
    `insert into modelos (tenant_id, nome, origem) values ($1,'ITEST-R16-M7','interno') returning id`,
    [TENANT_TESTE],
  );
  const cad = await um<{ id: string }>(
    c,
    `insert into cad (tenant_id, modelo_id, enviado_corte, data_enviado_corte) values ($1,$2,true,'2026-09-01') returning id`,
    [TENANT_TESTE, m.id],
  );
  await c.query(
    `insert into cad_grades (cad_id, variante_numero, grades_planejadas, grade_total_planejada) values ($1, 1, '{"P":10}', 10)`,
    [cad.id],
  );
  const cat = async (nome: string) =>
    (
      await um<{ id: string }>(
        c,
        `insert into categorias_terceirizado (tenant_id, nome, etapa) values ($1,$2,'ate_costura') returning id`,
        [TENANT_TESTE, `${nome} R16-M7 ${m.id.slice(0, 8)}`],
      )
    ).id;
  return { modelo: m.id, cad: cad.id, cat };
}
async function linhaMo(c: Client, modelo: string, cat: string | null, valor: number) {
  await c.query(
    `insert into modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) values ($1,$2,$3,$4)`,
    [TENANT_TESTE, modelo, cat, valor],
  );
}
async function blocoPt(
  c: Client,
  cad: string,
  cat: string | null,
  o: { preco: number; qtd: number; interno?: boolean; ativo?: boolean },
) {
  await c.query(
    `insert into producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo, interno, preco_metro_unidade,
                                         quantidade_enviada)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [cad, TENANT_TESTE, cat, o.ativo ?? true, o.interno ?? false, o.preco, o.qtd],
  );
}

describe.skipIf(!RODA)("R16 preço M7 — custo real com M.O. por serviço (P-186 A)", () => {
  it("migration aplicada: md5 de depois; STABLE DEFINER; sem EXECUTE para PUBLIC/anon/authenticated (inv. #9)", async () => {
    await withTx(async (c) => {
      const r = await um<{ m: string; v: string; d: boolean; anon: boolean; auth: boolean; pub: boolean }>(
        c,
        `select md5(pg_get_functiondef(p.oid)) m, p.provolatile v, p.prosecdef d,
                has_function_privilege('anon', p.oid, 'EXECUTE') anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') auth,
                exists(select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                        where x.grantee = 0 and x.privilege_type = 'EXECUTE') pub
           from pg_proc p where p.oid = to_regprocedure($1)`,
        [SIG],
      );
      // [urg R1 T5] 20261103173000 redefine o _core por cima (custo REAL do insumo vinculado rateado, Ruling A5): aceita o
      // sucessor pela cadeia LIFO (md5CamadaSucessor continua em md5UrgASucessor), nunca troca o pino.
      expect(md5CamadaSucessor(SIG, MD5_DEPOIS)).toContain(r.m);
      expect({ ...r, m: MD5_DEPOIS }).toEqual({ m: MD5_DEPOIS, v: "s", d: true, anon: false, auth: false, pub: false });
      // o wrapper da tela segue chamável por authenticated
      const w = await um<{ a: boolean }>(
        c,
        `select has_function_privilege('authenticated','public.custo_unitario_modelos(uuid[])','EXECUTE') a`,
      );
      expect(w.a).toBe(true);
    });
  });

  it("Loja Teste (Passo 0: os 5 cortados): VESTAL 86,23 → 146,23 (CAD + M.O. prevista 60); Blusa do Teste 1 = Corte previsto + PL lançado ÷ grade", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const ids = {
        vestal: "1494e80b-554f-44c5-b848-6234e081e41f",
        blusaTeste1: "28072185-b00e-4362-bafa-5ff2aaac36e9",
        blusaTeste: "0c1ee839-0aa2-4826-aec3-6d507a52abeb",
        blusaTesteB: "1cf428ba-ce8f-4ed1-9c01-45b04e7dd8a1",
        blusaMaster: "537d98e9-42cf-46c5-a5b9-07e676fc1117",
      };
      const cu = await custos(c, Object.values(ids));
      for (const id of Object.values(ids)) {
        if (!cu[id]) throw new Error(`fixture ausente: cortado ${id} (Loja Teste)`);
        expect(cu[id].confirmado, id).toBe(true);
      }
      // VESTAL: só a linha "Geral (legado)" 60, nenhum bloco → M.O. prevista entra inteira; materiais do CAD 86,23
      expect(cu[ids.vestal].real).toBeCloseTo(146.23, 6);
      expect(cu[ids.vestal].mao_obra_real).toBeCloseTo(60, 6);
      expect(cu[ids.vestal].real! - cu[ids.vestal].mao_obra_real).toBeCloseTo(86.23, 6);
      // T1 (backend, 05/out): o "previsto 134,98 (materiais do BOM 74,98 + 60)" era FOTO do BOM da Loja Teste; o dono atualizou o BOM desse
      // card na cópia (hoje 146,23) e o número absoluto virou dado vivo. A regra — previsto = materiais do BOM + M.O. PREVISTA inteira (60),
      // sem olhar o lançado — fica checada aqui pela M.O. prevista (60) e pela âncora viva `custo_peca_previsto`; o número absoluto do BOM é dado vivo.
      expect(cu[ids.vestal].mao_obra_previsto).toBeCloseTo(60, 6);
      // Âncora AO VIVO exata (fix round 1 da T1): o previsto do interno é o derivado no servidor, `modelos.custo_peca_previsto` (invariante 15) —
      // pega regressão que zere os materiais do previsto ou o troque pelo real.
      const cpp = await um<{ v: string }>(c, `select custo_peca_previsto as v from public.modelos where id = $1`, [ids.vestal]);
      expect(cu[ids.vestal].previsto).toBeCloseTo(Number(cpp.v), 6);
      expect(cu[ids.vestal].previsto).toBeGreaterThanOrEqual(cu[ids.vestal].mao_obra_previsto); // materiais do BOM (≥ 0) + 60
      // Blusa do Teste 1: Corte sem bloco → a prevista da linha Corte; PL lançado (sem linha própria) substitui o "Geral".
      // [fix round 1, L2] âncoras AO VIVO (a grade real desse cad mudou na cópia compartilhada: 192 → 208)
      const bt1 = await um<{ lanc: string; corte: string; geral: string }>(
        c,
        `select (select coalesce(sum(coalesce(pt.preco_metro_unidade,0)*coalesce(pt.quantidade_enviada,0)
                                     - coalesce(pt.desconto_total,0) + coalesce(pt.multa_total,0)),0)
                   from producao_terceirizados pt where pt.cad_id = c.id and not coalesce(pt.interno,false))
                / nullif((select sum(coalesce(g.grade_total_real, g.grade_total_planejada, 0)) from cad_grades g
                           where g.cad_id = c.id), 0) lanc,
                (select sum(s.valor) from modelo_servico_mo s join categorias_terceirizado ct on ct.id = s.categoria_terceirizado_id
                  where s.modelo_id = c.modelo_id and ct.nome = 'Corte') corte,
                (select sum(s.valor) from modelo_servico_mo s where s.modelo_id = c.modelo_id and s.categoria_terceirizado_id is null) geral
           from cad c where c.modelo_id = $1 and c.enviado_corte`,
        [ids.blusaTeste1],
      );
      expect(Number(bt1.corte)).toBeGreaterThan(0);
      expect(Number(bt1.geral)).toBeGreaterThan(0); // o "Geral" existe e NÃO entra (substituído pelo PL lançado)
      expect(cu[ids.blusaTeste1].mao_obra_real).toBeCloseTo(Number(bt1.lanc) + Number(bt1.corte), 6);
      // sem mudança: os lançados cobrem tudo → M.O. = só o lançado ÷ grade (a conta de antes; grade lida ao vivo)
      for (const id of [ids.blusaTeste, ids.blusaTesteB, ids.blusaMaster]) {
        const l = await um<{ v: string }>(
          c,
          `select (select coalesce(sum(coalesce(pt.preco_metro_unidade,0)*coalesce(pt.quantidade_enviada,0)
                                       - coalesce(pt.desconto_total,0) + coalesce(pt.multa_total,0)),0)
                     from producao_terceirizados pt where pt.cad_id = c.id and not coalesce(pt.interno,false))
                  / nullif((select sum(coalesce(g.grade_total_real, g.grade_total_planejada, 0)) from cad_grades g
                             where g.cad_id = c.id), 0) v
             from cad c where c.modelo_id = $1 and c.enviado_corte`,
          [id],
        );
        expect(cu[id].mao_obra_real, id).toBeCloseTo(Number(l.v), 6);
      }
    });
  });

  it("por serviço: sem bloco = prevista; bloco externo = lançado/grade; interno = prevista; inativo não conta; 'Geral' sai só com lançado sem linha", async () => {
    await withTx(async (c) => {
      const f = await cortado(c);
      const corte = await f.cat("Corte");
      const costura = await f.cat("Costura");
      const bordado = await f.cat("Bordado");
      await linhaMo(c, f.modelo, corte, 5);
      await linhaMo(c, f.modelo, costura, 8);
      await linhaMo(c, f.modelo, null, 2); // Geral (legado)
      let k = await custo(c, f.modelo);
      expect(k.confirmado).toBe(true);
      expect(k.mao_obra_previsto).toBeCloseTo(15, 6);
      expect(k.mao_obra_real).toBeCloseTo(15, 6); // nada lançado: tudo previsto (antes: 0)
      expect(k.real).toBeCloseTo(15, 6);
      // Corte lançado externo: 3 × 10 / 10 peças = 3 (troca a prevista 5)
      await blocoPt(c, f.cad, corte, { preco: 3, qtd: 10 });
      k = await custo(c, f.modelo);
      expect(k.mao_obra_real).toBeCloseTo(3 + 8 + 2, 6);
      // Costura INTERNA: nunca tem lançado → segue a prevista 8
      await blocoPt(c, f.cad, costura, { preco: 20, qtd: 10, interno: true });
      expect((await custo(c, f.modelo)).mao_obra_real).toBeCloseTo(13, 6);
      // bloco externo INATIVO não conta (nem como lançado, nem tira a prevista)
      await blocoPt(c, f.cad, costura, { preco: 100, qtd: 10, ativo: false });
      expect((await custo(c, f.modelo)).mao_obra_real).toBeCloseTo(13, 6);
      // Bordado lançado SEM linha própria: entra o lançado (1) e sai o "Geral" 2
      await blocoPt(c, f.cad, bordado, { preco: 1, qtd: 10 });
      k = await custo(c, f.modelo);
      expect(k.mao_obra_real).toBeCloseTo(3 + 8 + 1, 6);
      // Costura lançada externa (além da interna): lançado 4 troca a prevista 8
      await blocoPt(c, f.cad, costura, { preco: 4, qtd: 10 });
      k = await custo(c, f.modelo);
      expect(k.mao_obra_real).toBeCloseTo(3 + 4 + 1, 6);
      // invariante do front: Materiais = real − mao_obra_real (aqui 0, sem material)
      expect(k.real! - k.mao_obra_real).toBeCloseTo(0, 6);
    });
  });

  // [fix round 1, M2 — P-186 A "o valor lançado quando ele existe"] bloco externo VAZIO (0 × 0) ainda não lançou:
  // vale a prevista daquele serviço (e o "Geral" não sai); só bloco com valor > 0 é "o lançado".
  it("bloco externo VAZIO (0 × 0) não conta como lançado: segue a prevista do serviço e o 'Geral'", async () => {
    await withTx(async (c) => {
      const f = await cortado(c);
      const corte = await f.cat("Corte");
      const bordado = await f.cat("Bordado");
      await linhaMo(c, f.modelo, corte, 5);
      await linhaMo(c, f.modelo, null, 2);
      await blocoPt(c, f.cad, corte, { preco: 0, qtd: 0 });
      await blocoPt(c, f.cad, bordado, { preco: 0, qtd: 0 });
      expect((await custo(c, f.modelo)).mao_obra_real).toBeCloseTo(5 + 2, 6);
      // lançou o Corte (3 × 10 / 10 peças = 3): troca a prevista 5; o Bordado vazio segue não tirando o "Geral"
      await c.query(
        `update producao_terceirizados set preco_metro_unidade = 3, quantidade_enviada = 10
          where cad_id = $1 and categoria_terceirizado_id = $2`,
        [f.cad, corte],
      );
      expect((await custo(c, f.modelo)).mao_obra_real).toBeCloseTo(3 + 2, 6);
    });
  });

  it("VESTAL com um bloco externo vazio continua 146,23 (antes do fix round 1 caía a 86,23)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const vestal = "1494e80b-554f-44c5-b848-6234e081e41f";
      const antes = await custo(c, vestal);
      if (!antes) throw new Error("fixture ausente: VESTAL 1494e80b (Loja Teste)");
      expect(antes.real).toBeCloseTo(146.23, 6);
      const cad = await um<{ id: string }>(c, `select id from cad where modelo_id = $1 and enviado_corte`, [vestal]);
      await desmarcaExpedicao(c, cad.id);
      const cat = await um<{ id: string }>(
        c,
        `insert into categorias_terceirizado (tenant_id, nome, etapa) values ($1,'Bordado R16-M2','ate_costura') returning id`,
        [TENANT_TESTE],
      );
      await blocoPt(c, cad.id, cat.id, { preco: 0, qtd: 0 });
      const depois = await custo(c, vestal);
      expect(depois.real).toBeCloseTo(146.23, 6);
      expect(depois.mao_obra_real).toBeCloseTo(60, 6);
    });
  });

  // [fix round 2, INFO R1] "lançado" = bruto (preço × qtd) > 0; soma o LÍQUIDO (pode ser 0): serviço feito e todo
  // descontado custa 0 (não volta à prevista).
  it("VESTAL com bloco bruto 20 e desconto 20: M.O. desse serviço = 0 → real = materiais do CAD 86,23 (+ demais serviços: nenhum)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const vestal = "1494e80b-554f-44c5-b848-6234e081e41f";
      const antes = await custo(c, vestal);
      if (!antes) throw new Error("fixture ausente: VESTAL 1494e80b (Loja Teste)");
      const materiais = antes.real! - antes.mao_obra_real;
      expect(materiais).toBeCloseTo(86.23, 6);
      const cad = await um<{ id: string }>(c, `select id from cad where modelo_id = $1 and enviado_corte`, [vestal]);
      await desmarcaExpedicao(c, cad.id);
      const cat = await um<{ id: string }>(
        c,
        `insert into categorias_terceirizado (tenant_id, nome, etapa) values ($1,'Bordado R16-R1','ate_costura') returning id`,
        [TENANT_TESTE],
      );
      await c.query(
        `insert into producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo, interno, preco_metro_unidade,
                                             quantidade_enviada, desconto_total)
         values ($1,$2,$3,true,false,2,10,20)`,
        [cad.id, TENANT_TESTE, cat.id],
      );
      const depois = await custo(c, vestal);
      // Bordado sem linha própria e LANÇADO (bruto 20) substitui o "Geral" 60; o líquido dele é 0
      expect(depois.mao_obra_real).toBeCloseTo(0, 6);
      expect(depois.real).toBeCloseTo(86.23, 6);
    });
  });

  it("serviço com linha própria lançado e todo descontado: custo 0 (não a prevista); bloco 0 × 0 segue a prevista", async () => {
    await withTx(async (c) => {
      const f = await cortado(c);
      const corte = await f.cat("Corte");
      await linhaMo(c, f.modelo, corte, 5);
      await blocoPt(c, f.cad, corte, { preco: 0, qtd: 0 });
      expect((await custo(c, f.modelo)).mao_obra_real).toBeCloseTo(5, 6);
      await c.query(
        `update producao_terceirizados set preco_metro_unidade = 2, quantidade_enviada = 10, desconto_total = 20
          where cad_id = $1 and categoria_terceirizado_id = $2`,
        [f.cad, corte],
      );
      expect((await custo(c, f.modelo)).mao_obra_real).toBeCloseTo(0, 6);
    });
  });

  it("modelo NÃO cortado: intocado (real = custo_peca_previsto; mao_obra_real 0)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const m = await um<{ id: string }>(
        c,
        `insert into modelos (tenant_id, nome, origem, custo_peca_previsto) values ($1,'ITEST-R16-M7-NC','interno',42.5) returning id`,
        [TENANT_TESTE],
      );
      await linhaMo(c, m.id, null, 7);
      const k = await custo(c, m.id);
      expect(k).toMatchObject({ confirmado: false, real: 42.5, mao_obra_real: 0, mao_obra_previsto: 7 });
    });
  });
});

describe.skipIf(!RODA)("R16 caronas na fonte única do custo: R12 INFO 6 + preço M1 (CTE pa)", () => {
  async function revenda(c: Client) {
    await comoUsuario(c);
    const r = await um<
      { modelo: string; oc: string; vu: string; dp: string; vur: string | null; ins: string } | undefined
    >(
      c,
      // R13: a OC e achada pelo ITEM (`ocs_p_acabado_itens.produto_acabado_id`) — o ponteiro do cabecalho foi zerado. `oc` = o ITEM:
      // status e valor_unitario_real (o que o custo real le) moram nele.
      `select m.id modelo, oc.id oc, p.valor_unitario::text vu, p.desconto_pct::text dp, oc.valor_unitario_real::text vur,
              (select coalesce(sum(coalesce(me.custo_previsto,0)),0) from modelo_etiquetas me where me.modelo_id = m.id)::text ins
         from produtos_acabados p join modelos m on m.id = p.modelo_id join ocs_p_acabado_itens oc on oc.produto_acabado_id = p.id
        where m.tenant_id = $1 and m.nome = 'Vestido Teste' and m.origem = 'revenda' limit 1`,
      [TENANT_TESTE],
    );
    if (!r) throw new Error("fixture ausente: Vestido Teste (revenda com OC) na Loja Teste");
    return r;
  }

  it("INFO 6 revenda: OC RECEBIDA sem valor real (coluna NOT NULL DEFAULT 0 → 0) → real = bruto × (1 − desconto) + insumos (antes: só insumos)", async () => {
    await withTx(async (c) => {
      const r = await revenda(c);
      const bruto = Number(r.vu) * (1 - Number(r.dp) / 100);
      const ins = Number(r.ins);
      expect((await custo(c, r.modelo)).real).toBeNull(); // encomendada: real nulo (intocado)
      await c.query(`update ocs_p_acabado_itens set status = 'recebido', valor_unitario_real = 0 where id = $1`, [r.oc]);
      let k = await custo(c, r.modelo);
      expect(k.confirmado).toBe(true);
      expect(k.real).toBeCloseTo(bruto + ins, 6);
      expect(k.real).toBeGreaterThan(0);
      // com valor real: ele manda (como antes)
      await c.query(`update ocs_p_acabado_itens set valor_unitario_real = 31.5 where id = $1`, [r.oc]);
      k = await custo(c, r.modelo);
      expect(k.real).toBeCloseTo(31.5 + ins, 6);
      // previsto intocado pela regra
      expect(k.previsto).toBeCloseTo(bruto + ins, 6);
    });
  });

  it("INFO 6 importado: OC RECEBIDA sem landed real (NOT NULL DEFAULT 0 → 0) → real = landed do card (antes: 0)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      // R13: `oc` = o ITEM da OC do produto importado (status e landed real moram nele; o ponteiro do cabecalho foi zerado)
      const r = await um<{ modelo: string; oc: string; pi: string } | undefined>(
        c,
        `select m.id modelo, oc.id oc, p.id pi from produtos_importados p join modelos m on m.id = p.modelo_id
           join ocs_importado_itens oc on oc.produto_importado_id = p.id
          where m.tenant_id = $1 and m.nome = 'QA T25 importado' limit 1`,
        [TENANT_TESTE],
      );
      if (!r) throw new Error("fixture ausente: QA T25 importado (com OC) na Loja Teste");
      const landed = Number((await um<{ l: string }>(c, `select public._imp_custo_landed($1)::text l`, [r.pi])).l);
      expect(landed).toBeGreaterThan(0);
      await c.query(`update ocs_importado_itens set status = 'recebido', custo_unitario_landed_real = 0 where id = $1`, [r.oc]);
      let k = await custo(c, r.modelo);
      expect(k.confirmado).toBe(true);
      expect(k.real).toBeCloseTo(landed, 6);
      await c.query(`update ocs_importado_itens set custo_unitario_landed_real = 99.5 where id = $1`, [r.oc]);
      k = await custo(c, r.modelo);
      expect(k.real).toBeCloseTo(99.5, 6);
    });
  });

  it("preço M1: insumo com consumo 2 entra UMA vez (Σ custo_previsto) — anti-drift com a ficha (recomputeEtiqueta + totaisBom)", async () => {
    await withTx(async (c) => {
      const r = await revenda(c);
      const etq = await um<{ id: string } | undefined>(
        c,
        `select id from etiquetas where tenant_id = $1 order by id limit 1`,
        [TENANT_TESTE],
      );
      if (!etq) throw new Error("fixture ausente: insumo na Loja Teste");
      const antes = await custo(c, r.modelo);
      // linha como a ficha grava: custo_previsto = preço 1,50 × consumo 2 × (1 + 10%) = 3,30
      const info: EtiquetaInfo = { id: etq.id, nome: "x", formato_tamanho: "nenhum", preco: 1.5, variantes: [] };
      const linha = recomputeEtiqueta(
        { etiqueta_id: etq.id, cor_id: null, consumo: 2, loss_percent: 10, custo_previsto: 0 },
        { [etq.id]: info },
      );
      expect(linha.custo_previsto).toBeCloseTo(3.3, 6);
      await c.query(
        `insert into modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto)
         values ($1,$2,$3,null,99,$4,$5,$6)`,
        [TENANT_TESTE, r.modelo, etq.id, linha.consumo, linha.loss_percent, linha.custo_previsto],
      );
      const depois = await custo(c, r.modelo);
      expect(depois.previsto - antes.previsto).toBeCloseTo(3.3, 6); // antes da R16: 6,60 (consumo contado 2×)
      // anti-drift: a parte de insumos do servidor = totaisBom(...).etiqueta da ficha para as MESMAS linhas
      const linhas = (
        await c.query(
          `select etiqueta_id, cor_id, consumo::float8 consumo, loss_percent::float8 loss_percent, custo_previsto::float8 custo_previsto
             from modelo_etiquetas where modelo_id = $1`,
          [r.modelo],
        )
      ).rows;
      const t = totaisBom({ blocks: [], aviamentos: [], etiquetas: linhas, custosAdicionais: [], maoObra: 0 });
      const bruto = Number(r.vu) * (1 - Number(r.dp) / 100);
      expect(depois.previsto - bruto).toBeCloseTo(t.etiqueta, 6);
    });
  });
});
