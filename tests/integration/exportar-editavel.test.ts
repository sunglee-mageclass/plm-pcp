// Exportar dados > Produto EDITAVEL - Task 1 (LEITURA): chaves reservadas por linha do NIVEL 1 + _offset. Roda SO na copia local
// (DDL/migration nunca em producao).
import { describe, it, expect } from "vitest";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";

describe.skipIf(!ehBancoLocal())("exportar_produtos — meta por linha (nível 1)", () => {
  it("cada linha do nível 1 traz _modelo_id, _rev, _origem, _integracao_estado", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 3, 0) as j",
        [["nome"], ["1"]]);
      const linhas = r.j.niveis?.["1"] ?? [];
      expect(linhas.length).toBeGreaterThan(0);
      for (const l of linhas) {
        expect(typeof l._modelo_id).toBe("string");
        expect(typeof l._rev).toBe("number");
        expect(["interno", "revenda", "importado"]).toContain(l._origem);
        expect(["nao_integravel", "integravel", "integrado"]).toContain(l._integracao_estado);
      }
      // as reservadas NAO entram em colunas (o catalogo nao muda)
      expect(r.j.colunas).toEqual(["nome"]);
      expect(r.j.colunas).not.toContain("_modelo_id");
    });
  });

  it("_modelo_id/_rev batem com a tabela modelos", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 3, 0) as j", [["nome"], ["1"]]);
      for (const l of r.j.niveis["1"]) {
        const m = await um<{ rev: number; origem: string; nome: string }>(c,
          "select rev, coalesce(origem,'interno') as origem, nome from public.modelos where id = $1::uuid", [l._modelo_id]);
        expect(l._rev).toBe(m.rev);
        expect(l._origem).toBe(m.origem);
        expect(l.nome).toBe(m.nome);
      }
    });
  });

  it("niveis 2 e 3 NAO levam as chaves reservadas", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 50, 0) as j", [["nome", "cor_base", "tamanho", "ref_sku"], ["1", "2", "3"]]);
      for (const nv of ["2", "3"]) {
        for (const l of r.j.niveis[nv]) {
          expect(l).not.toHaveProperty("_modelo_id");
          expect(l).not.toHaveProperty("_rev");
          expect(l).not.toHaveProperty("_origem");
          expect(l).not.toHaveProperty("_integracao_estado");
        }
      }
      for (const l of r.j.niveis["1"]) expect(l).toHaveProperty("_modelo_id");
    });
  });

  it("com chave de servico (1 linha por servico) TODAS as linhas do nivel 1 do produto levam a meta", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 50, 0) as j",
        [["nome", "servico_nome", "servico_valor"], ["1"]]);
      expect(r.j.niveis["1"].length).toBeGreaterThan(0);
      for (const l of r.j.niveis["1"]) {
        expect(typeof l._modelo_id).toBe("string");
        expect(typeof l._rev).toBe("number");
      }
    });
  });

  it("_offset pagina: [0,2) ⊃ [1,2) e produtos diferentes entre offset 0 e 1", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const q = "select exportar_produtos(null,null,$1::text[],$2::text[],$3::int,$4::int) as j";
      const p02 = await um<{ j: any }>(c, q, [["nome"], ["1"], 2, 0]);
      const p11 = await um<{ j: any }>(c, q, [["nome"], ["1"], 1, 1]);
      const p01 = await um<{ j: any }>(c, q, [["nome"], ["1"], 1, 0]);
      const ids02 = p02.j.niveis["1"].map((l: any) => l._modelo_id);
      expect(ids02.length).toBe(2); // a Loja Teste tem 16 modelos
      expect(p01.j.niveis["1"].map((l: any) => l._modelo_id)).toEqual([ids02[0]]);
      expect(p11.j.niveis["1"].map((l: any) => l._modelo_id)).toEqual([ids02[1]]);
      expect(ids02[0]).not.toBe(ids02[1]);
      // total NAO e afetado pelo offset (recorte inteiro)
      expect(p11.j.total).toBe(p02.j.total);
    });
  });

  it("offset alem do fim = lista vazia; offset null = 0", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const q = "select exportar_produtos(null,null,$1::text[],$2::text[],$3::int,$4::int) as j";
      const fim = await um<{ j: any }>(c, q, [["nome"], ["1"], 5, 100000]);
      expect(fim.j.niveis["1"]).toEqual([]);
      const nulo = await um<{ j: any }>(c, q, [["nome"], ["1"], 2, null]);
      const zero = await um<{ j: any }>(c, q, [["nome"], ["1"], 2, 0]);
      expect(nulo.j.niveis["1"]).toEqual(zero.j.niveis["1"]);
    });
  });

  it("COMPAT: a chamada antiga de 5 args (sem offset) continua valida", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, ARRAY['nome'], ARRAY['1'], 3) as j");
      expect(r.j.niveis["1"].length).toBeGreaterThan(0);
      expect(r.j.niveis["1"].length).toBeLessThanOrEqual(3);
    });
  });

  it("COMPAT: chamada nomeada estilo PostgREST (so os 5 parametros antigos) funciona", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(_colecao => null, _subcolecao => null, _campos => ARRAY['nome'], _niveis => ARRAY['1'], _limite => 2) as j");
      expect(r.j.niveis["1"].length).toBeLessThanOrEqual(2);
    });
  });

  it("segurança: _core 7 args nao executavel por anon/authenticated; wrapper nao por anon; sem sobrecarga velha", async () => {
    await withTx(async (c) => {
      const s = await um<{ a: boolean; b: boolean; w_anon: boolean; w_auth: boolean; n_w: number; n_c: number }>(c, `
        select has_function_privilege('anon', 'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', 'EXECUTE') as a,
               has_function_privilege('authenticated', 'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', 'EXECUTE') as b,
               has_function_privilege('anon', 'public.exportar_produtos(text,text,text[],text[],integer,integer)', 'EXECUTE') as w_anon,
               has_function_privilege('authenticated', 'public.exportar_produtos(text,text,text[],text[],integer,integer)', 'EXECUTE') as w_auth,
               (select count(*)::int from pg_proc where proname = 'exportar_produtos') as n_w,
               (select count(*)::int from pg_proc where proname = '_exportar_produtos_core') as n_c`);
      expect(s.a).toBe(false);
      expect(s.b).toBe(false);
      expect(s.w_anon).toBe(false);
      expect(s.w_auth).toBe(true);
      expect(s.n_w).toBe(1);
      expect(s.n_c).toBe(1);
    });
  });
});
