// Exportar dados > Produto EDITAVEL - Task 1 (LEITURA): chaves reservadas por linha do NIVEL 1 + _offset. Roda SO na copia local
// (DDL/migration nunca em producao).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";
import { modeloInterno, revenda, comoUsuarioCom, T } from "./integracao-helpers";
import { ocPaSalvar } from "./oc-itens-helpers";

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

  it("nivel 3 e o PAI do nivel 2 NAO levam as chaves reservadas; a linha de COR do nivel 2 leva (+ _variante_ordem)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 50, 0) as j", [["nome", "cor_base", "tamanho", "ref_sku"], ["1", "2", "3"]]);
      const chaves = ["_modelo_id", "_rev", "_origem", "_integracao_estado", "_variante_ordem"];
      for (const l of r.j.niveis["3"]) for (const k of chaves) expect(l).not.toHaveProperty(k);
      // nivel 2: o pai (sem cor_base) nao e editavel; a linha de cor (com cor_base ou variante) traz a identidade
      let nPai = 0, nCor = 0;
      for (const l of r.j.niveis["2"]) {
        if (Object.prototype.hasOwnProperty.call(l, "_variante_ordem")) {
          nCor++;
          for (const k of chaves) expect(l).toHaveProperty(k);
        } else {
          nPai++;
          for (const k of chaves) expect(l).not.toHaveProperty(k);
        }
      }
      expect(nPai).toBeGreaterThan(0);
      expect(nCor).toBeGreaterThan(0);
      for (const l of r.j.niveis["1"]) expect(l).toHaveProperty("_modelo_id");
      expect(r.j.colunas.filter((k: string) => k.startsWith("_"))).toEqual([]);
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

  it("segurança: _core 8 args (7 + _agrupar_conjunto) nao executavel por anon/authenticated; wrapper nao por anon; sem sobrecarga velha", async () => {
    await withTx(async (c) => {
      const s = await um<{ a: boolean; b: boolean; w_anon: boolean; w_auth: boolean; n_w: number; n_c: number }>(c, `
        select has_function_privilege('anon', 'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)', 'EXECUTE') as a,
               has_function_privilege('authenticated', 'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)', 'EXECUTE') as b,
               has_function_privilege('anon', 'public.exportar_produtos(text,text,text[],text[],integer,integer,boolean)', 'EXECUTE') as w_anon,
               has_function_privilege('authenticated', 'public.exportar_produtos(text,text,text[],text[],integer,integer,boolean)', 'EXECUTE') as w_auth,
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

// ---------------------------------------------------------------------------------------------------------------------
// Task 2 (ESCRITA): exportar_salvar_produtos - relato parcial por item; as TRAVAS do servidor recusam sozinhas.
// ---------------------------------------------------------------------------------------------------------------------
describe.skipIf(!ehBancoLocal())("exportar_salvar_produtos", () => {
  const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
  const SALVAR = "select public.exportar_salvar_produtos($1::jsonb) as j";
  type Item = { modelo_id: string; status: string; rev_novo?: number; motivo?: string };

  async function rev(c: Client, id: string): Promise<number> {
    return (await um<{ rev: number }>(c, "select rev from public.modelos where id = $1", [id])).rev;
  }
  async function salva(c: Client, itens: unknown[]): Promise<Item[]> {
    return (await um<{ j: Item[] }>(c, SALVAR, [JSON.stringify(itens)])).j;
  }
  const por = (r: Item[], id: string): Item => {
    const x = r.find((i) => i.modelo_id === id);
    if (!x) throw new Error(`sem item ${id} no relato`);
    return x;
  };
  async function tenta(c: Client, itens: unknown): Promise<string> {
    await c.query("SAVEPOINT tenta_salvar");
    try {
      await c.query(SALVAR, [JSON.stringify(itens)]);
      await c.query("RELEASE SAVEPOINT tenta_salvar");
      return "ok";
    } catch (e: any) {
      await c.query("ROLLBACK TO SAVEPOINT tenta_salvar");
      return `${e.code} ${e.message}`;
    }
  }

  it("grava campo editavel e avanca o rev", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Salvar A" });
      const r0 = await rev(c, a.id);
      const r = await salva(c, [{ modelo_id: a.id, rev: r0, campos: { ncm: "61091000", nome: "  ZZ Salvar A2  ", preco_atacado: 99.5, peso_kg: 0.25 } }]);
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ modelo_id: a.id, status: "salvo" });
      const d = await um<{ ncm: string; nome: string; preco_atacado: string; peso_kg: string; rev: number }>(c,
        "select ncm, nome, preco_atacado, peso_kg, rev from public.modelos where id = $1", [a.id]);
      expect(d.ncm).toBe("61091000");
      expect(d.nome).toBe("ZZ Salvar A2");
      expect(Number(d.preco_atacado)).toBe(99.5);
      expect(Number(d.peso_kg)).toBe(0.25);
      expect(d.rev).toBeGreaterThan(r0);
      expect(r[0].rev_novo).toBe(d.rev);
    });
  });

  it("campo ausente do item NAO e tocado (so as chaves enviadas); null explicito limpa", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Parcial" });
      const antes = await um<{ ncm: string; titulo_pagina: string }>(c, "select ncm, titulo_pagina from public.modelos where id = $1", [a.id]);
      await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { ncm: null } }]);
      const d = await um<{ ncm: string | null; titulo_pagina: string }>(c, "select ncm, titulo_pagina from public.modelos where id = $1", [a.id]);
      expect(d.ncm).toBeNull();
      expect(d.titulo_pagina).toBe(antes.titulo_pagina);
    });
  });

  it("rev divergente -> conflito para ESSE item; o outro item e salvo (relato parcial) e o conflitante nao muda", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Conf A" });
      const b = await modeloInterno(c, { nome: "ZZ Conf B" });
      const ra = await rev(c, a.id);
      const rb = await rev(c, b.id);
      // "outra pessoa" salva A antes: o rev de A avanca e o que a grade tem fica velho
      await c.query("update public.modelos set ncm = '11111111' where id = $1", [a.id]);
      const ra2 = await rev(c, a.id);
      expect(ra2).toBeGreaterThan(ra);
      const r = await salva(c, [
        { modelo_id: a.id, rev: ra, campos: { ncm: "99999999" } },
        { modelo_id: b.id, rev: rb, campos: { ncm: "22222222" } },
      ]);
      expect(r).toHaveLength(2);
      expect(por(r, a.id).status).toBe("conflito");
      expect(por(r, a.id).rev_novo).toBeUndefined();
      expect(por(r, b.id).status).toBe("salvo");
      expect((await um<{ ncm: string }>(c, "select ncm from public.modelos where id = $1", [a.id])).ncm).toBe("11111111");
      expect(await rev(c, a.id)).toBe(ra2);
      expect((await um<{ ncm: string }>(c, "select ncm from public.modelos where id = $1", [b.id])).ncm).toBe("22222222");
    });
  });

  it("rev ausente/null tambem e conflito (nunca grava sem base)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Sem Rev" });
      const r = await salva(c, [{ modelo_id: a.id, campos: { ncm: "33333333" } }]);
      expect(por(r, a.id).status).toBe("conflito");
      expect((await um<{ ncm: string }>(c, "select ncm from public.modelos where id = $1", [a.id])).ncm).not.toBe("33333333");
    });
  });

  it("modelo_id de OUTRA loja -> erro nao_encontrado_nesta_loja (nao vaza, nao grava, nao muda o rev)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Minha" });
      const outro = await um<{ id: string; rev: number }>(c,
        "insert into public.modelos (tenant_id, nome, ref, origem) values ($1, 'ZZ De Outra Loja', 'XL00000002', 'interno') returning id, rev", [AVE_RARA]);
      const r = await salva(c, [
        { modelo_id: outro.id, rev: outro.rev, campos: { ncm: "44444444" } },
        { modelo_id: a.id, rev: await rev(c, a.id), campos: { ncm: "55555555" } },
      ]);
      expect(por(r, outro.id)).toMatchObject({ status: "erro", motivo: "nao_encontrado_nesta_loja" });
      expect(por(r, a.id).status).toBe("salvo");
      const d = await um<{ ncm: string | null; rev: number; nome: string }>(c, "select ncm, rev, nome from public.modelos where id = $1", [outro.id]);
      expect(d.ncm).toBeNull();
      expect(d.rev).toBe(outro.rev);
      expect(d.nome).toBe("ZZ De Outra Loja");
      // um id que nem existe da o mesmo relato (nao distingue "de outra loja" de "inexistente")
      const r2 = await salva(c, [{ modelo_id: "00000000-0000-4000-8000-000000000001", rev: 1, campos: { ncm: "1" } }]);
      expect(r2[0]).toMatchObject({ status: "erro", motivo: "nao_encontrado_nesta_loja" });
    });
  });

  it("tenant NAO vem do cliente: chave tenant_id no item e rejeitada como campo desconhecido", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Tenant" });
      expect(await tenta(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { tenant_id: AVE_RARA } }])).toMatch(/^P0001 exportar_campo_desconhecido/);
    });
  });

  it("campo fora da lista fechada -> P0001 exportar_campo_desconhecido (a chamada inteira aborta, nada grava)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Lista A" });
      const b = await modeloInterno(c, { nome: "ZZ Lista B" });
      for (const campo of ["lancado", "ref", "status_desenvolvimento", "rev", "origem", "custo_peca_previsto", "fotos_modelo", "enviado_cad"]) {
        expect(await tenta(c, [
          { modelo_id: a.id, rev: await rev(c, a.id), campos: { ncm: "66666666" } },
          { modelo_id: b.id, rev: await rev(c, b.id), campos: { [campo]: "x" } },
        ]), campo).toMatch(/^P0001 exportar_campo_desconhecido/);
      }
      expect((await um<{ ncm: string | null }>(c, "select ncm from public.modelos where id = $1", [a.id])).ncm).not.toBe("66666666");
    });
  });

  it("estrutura: >50 itens, nao-array, modelo_id ausente/invalido/repetido, rev nao-inteiro -> P0001", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Estrutura" });
      const ra = await rev(c, a.id);
      const muitos = Array.from({ length: 51 }, (_, i) => ({ modelo_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, rev: 1, campos: { ncm: "1" } }));
      expect(await tenta(c, muitos)).toMatch(/^P0001 /);
      expect(await tenta(c, [{ rev: ra, campos: { ncm: "1" } }])).toMatch(/^P0001 /);
      expect(await tenta(c, [{ modelo_id: "nao-e-uuid", rev: ra, campos: { ncm: "1" } }])).toMatch(/^P0001 /);
      expect(await tenta(c, [
        { modelo_id: a.id, rev: ra, campos: { ncm: "1" } },
        { modelo_id: a.id.toUpperCase(), rev: ra, campos: { ncm: "2" } },
      ])).toMatch(/^P0001 /);
      expect(await tenta(c, [{ modelo_id: a.id, rev: "x", campos: { ncm: "1" } }])).toMatch(/^P0001 /);
      expect(await tenta(c, [{ modelo_id: a.id, rev: 1.5, campos: { ncm: "1" } }])).toMatch(/^P0001 /);
      expect(await tenta(c, { a: 1 })).toMatch(/^P0001 /);
      // lista vazia / null = relato vazio
      expect((await um<{ j: unknown }>(c, "select public.exportar_salvar_produtos('[]'::jsonb) as j")).j).toEqual([]);
      expect((await um<{ j: unknown }>(c, "select public.exportar_salvar_produtos(null) as j")).j).toEqual([]);
    });
  });

  it("item sem campos ({}): pulado por inteiro (sem rev novo, sem linha no relato)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Vazio" });
      const ra = await rev(c, a.id);
      expect(await salva(c, [{ modelo_id: a.id, rev: ra, campos: {} }])).toEqual([]);
      expect(await rev(c, a.id)).toBe(ra);
    });
  });

  it("validacao de valor vira erro do ITEM (nada gravado, rev igual) e nao derruba os outros", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const ok = await modeloInterno(c, { nome: "ZZ Val OK" });
      const casos: Array<[string, Record<string, unknown>]> = [
        ["nome vazio", { nome: "   " }],
        ["nome nao-texto", { nome: 5 }],
        ["nome > 255", { nome: "x".repeat(256) }],
        ["peso negativo", { peso_kg: -1 }],
        ["peso texto", { peso_kg: "abc" }],
        ["peso fora da faixa", { peso_kg: 1e12 }],
        ["preco_atacado negativo", { preco_atacado: -0.01 }],
        ["preco_venda fora da faixa", { preco_venda: 1e12 }],
        ["comprimento fora da faixa", { comprimento_cm: 1e12 }],
        ["uuid invalido", { categoria_principal_id: "xyz" }],
        ["ncm nao-texto", { ncm: 123 }],
      ];
      const ids: string[] = [];
      for (const [rotulo] of casos) ids.push((await modeloInterno(c, { nome: `ZZ Val ${rotulo}` })).id);
      const antesRev: number[] = [];
      for (const id of ids) antesRev.push(await rev(c, id));
      const itens = casos.map(([, campos], i) => ({ modelo_id: ids[i], rev: antesRev[i], campos }));
      const r = await salva(c, [...itens, { modelo_id: ok.id, rev: await rev(c, ok.id), campos: { ncm: "77777777" } }]);
      casos.forEach(([rotulo], i) => {
        expect(por(r, ids[i]).status, rotulo).toBe("erro");
        expect(por(r, ids[i]).motivo, rotulo).toBeTruthy();
      });
      for (let i = 0; i < ids.length; i++) expect(await rev(c, ids[i]), casos[i][0]).toBe(antesRev[i]);
      expect(por(r, ok.id).status).toBe("salvo");
    });
  });

  it("taxonomia/colecao de OUTRA loja -> erro do item (sem referencia cruzada entre lojas)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Tax" });
      const cat = await um<{ id: string }>(c, "select id from public.categorias_produto where tenant_id = $1 limit 1", [AVE_RARA]);
      const col = await um<{ id: string }>(c, "select id from public.colecoes where tenant_id = $1 limit 1", [AVE_RARA]);
      expect(cat?.id, "a copia local precisa ter categoria da Ave Rara").toBeTruthy();
      expect(col?.id, "a copia local precisa ter colecao da Ave Rara").toBeTruthy();
      for (const campos of [{ categoria_principal_id: cat.id }, { colecao_id: col.id }]) {
        const antes = await rev(c, a.id);
        const r = await salva(c, [{ modelo_id: a.id, rev: antes, campos }]);
        expect(r[0].status).toBe("erro");
        expect(await rev(c, a.id)).toBe(antes);
      }
      // da PROPRIA loja: passa
      const meu = await um<{ id: string }>(c, "select id from public.colecoes where tenant_id = $1 limit 1", [T]);
      if (meu) {
        const r = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { colecao_id: meu.id } }]);
        expect(r[0].status).toBe("salvo");
        expect((await um<{ colecao_id: string }>(c, "select colecao_id from public.modelos where id = $1", [a.id])).colecao_id).toBe(meu.id);
      }
    });
  });

  it("TRAVA: produto integrado com ncm travado -> erro integracao_travado so nesse item; campo nao travado do mesmo produto passa", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const travado = await modeloInterno(c, { nome: "ZZ Travado" });
      const livre = await modeloInterno(c, { nome: "ZZ Livre" });
      await c.query("insert into public.integracao_produtos (tenant_id, modelo_id, estado, campos) values ($1, $2, 'integrado', ARRAY['ncm'])", [T, travado.id]);
      const rt = await rev(c, travado.id);
      const r = await salva(c, [
        { modelo_id: travado.id, rev: rt, campos: { ncm: "88888888" } },
        { modelo_id: livre.id, rev: await rev(c, livre.id), campos: { ncm: "88888888" } },
      ]);
      expect(por(r, travado.id).status).toBe("erro");
      expect(por(r, travado.id).motivo).toMatch(/integracao_travado/);
      expect(por(r, livre.id).status).toBe("salvo");
      // o erro desfez o UPDATE do item (rev e ncm iguais)
      expect(await rev(c, travado.id)).toBe(rt);
      expect((await um<{ ncm: string }>(c, "select ncm from public.modelos where id = $1", [travado.id])).ncm).not.toBe("88888888");
      // campo que a Integracao NAO travou naquele produto segue editavel
      const r2 = await salva(c, [{ modelo_id: travado.id, rev: rt, campos: { titulo_pagina: "Novo titulo" } }]);
      expect(r2[0].status).toBe("salvo");
    });
  });

  it("TRAVA do comprado: preco_venda de revenda e derivado (preco_comprado_derivado) - a GUC do sistema NAO e ligada pela RPC", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const rv = await revenda(c, { nome: "ZZ Revenda Preco" });
      const interno = await modeloInterno(c, { nome: "ZZ Interno Preco" });
      const antes = await um<{ preco_venda: string; rev: number }>(c, "select preco_venda, rev from public.modelos where id = $1", [rv.id]);
      const r = await salva(c, [
        { modelo_id: rv.id, rev: antes.rev, campos: { preco_venda: 1 } },
        { modelo_id: interno.id, rev: await rev(c, interno.id), campos: { preco_venda: 123.45 } },
      ]);
      expect(por(r, rv.id).status).toBe("erro");
      expect(por(r, rv.id).motivo).toMatch(/preco_comprado_derivado/);
      expect(por(r, interno.id).status).toBe("salvo");
      expect(Number((await um<{ preco_venda: string }>(c, "select preco_venda from public.modelos where id = $1", [interno.id])).preco_venda)).toBe(123.45);
      const dep = await um<{ preco_venda: string; rev: number }>(c, "select preco_venda, rev from public.modelos where id = $1", [rv.id]);
      expect(dep).toEqual(antes);
      // outros campos do comprado seguem editaveis
      expect((await salva(c, [{ modelo_id: rv.id, rev: antes.rev, campos: { ncm: "12345678" } }]))[0].status).toBe("salvo");
      // a RPC nao deixou GUC de sistema ligada
      const g = await um<{ a: string | null; b: string | null }>(c,
        "select current_setting('app.preco_comprado_sistema', true) as a, current_setting('app.custo_sistema', true) as b");
      expect(g.a ?? "").not.toBe("on");
      expect(g.b ?? "").not.toBe("on");
    });
  });

  it("PORTAO: sem permissao de editar nenhuma das paginas -> 42501; com exportar_dados (editar) passa; preco exige a secao de preco", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Portao" });
      const ra = await rev(c, a.id);
      const U1 = "e0000000-0000-4000-8000-0000000000f1";
      const U2 = "e0000000-0000-4000-8000-0000000000f2";
      const U3 = "e0000000-0000-4000-8000-0000000000f3";
      // so VER (sem editar)
      await comoUsuarioCom(c, U1, [["exportar_dados", true, false]]);
      expect(await tenta(c, [{ modelo_id: a.id, rev: ra, campos: { ncm: "1" } }])).toMatch(/^42501 /);
      // pagina que nao conta
      await comoUsuarioCom(c, U2, [["armario", true, true]]);
      expect(await tenta(c, [{ modelo_id: a.id, rev: ra, campos: { ncm: "1" } }])).toMatch(/^42501 /);
      expect((await um<{ ncm: string | null }>(c, "select ncm from public.modelos where id = $1", [a.id])).ncm).not.toBe("1");
      // exportar_dados com EDITAR: salva campo comum; o preco de venda mantem a trava de preco do servidor (secao propria)
      await comoUsuarioCom(c, U3, [["exportar_dados", true, true]]);
      const r = await salva(c, [{ modelo_id: a.id, rev: ra, campos: { ncm: "31313131" } }]);
      expect(r[0].status).toBe("salvo");
      const rp = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { preco_venda: 7 } }]);
      expect(rp[0].status).toBe("erro");
      expect(rp[0].motivo).toMatch(/permiss/i);
    });
  });

  it("ACL: authenticated e service_role executam; anon/PUBLIC nao; DEFINER com search_path fixo", async () => {
    await withTx(async (c) => {
      const s = await um<{ auth: boolean; anon: boolean; pub: boolean; svc: boolean; def: boolean; cfg: string[] | null }>(c, `
        select has_function_privilege('authenticated', 'public.exportar_salvar_produtos(jsonb)', 'EXECUTE') as auth,
               has_function_privilege('anon', 'public.exportar_salvar_produtos(jsonb)', 'EXECUTE') as anon,
               has_function_privilege('public', 'public.exportar_salvar_produtos(jsonb)', 'EXECUTE') as pub,
               has_function_privilege('service_role', 'public.exportar_salvar_produtos(jsonb)', 'EXECUTE') as svc,
               p.prosecdef as def, p.proconfig as cfg
          from pg_proc p where p.oid = 'public.exportar_salvar_produtos(jsonb)'::regprocedure`);
      expect(s.auth).toBe(true);
      expect(s.svc).toBe(true);
      expect(s.anon).toBe(false);
      expect(s.pub).toBe(false);
      expect(s.def).toBe(true);
      expect(s.cfg).toContain("search_path=public");
    });
  });

  it("o relato e um array com 1 objeto por item, ordenado por modelo_id; salvo traz rev_novo, conflito/erro nao", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Relato A" });
      const b = await modeloInterno(c, { nome: "ZZ Relato B" });
      const r = await salva(c, [
        { modelo_id: b.id, rev: await rev(c, b.id), campos: { ncm: "11111111" } },
        { modelo_id: a.id, rev: 999999, campos: { ncm: "22222222" } },
      ]);
      expect(r.map((x) => x.modelo_id)).toEqual([a.id, b.id].sort());
      expect(Object.keys(por(r, a.id)).sort()).toEqual(["modelo_id", "status"]);
      expect(Object.keys(por(r, b.id)).sort()).toEqual(["modelo_id", "rev_novo", "status"]);
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Task 8 (VERIFICACAO DE PONTA A PONTA): as travas do servidor recusam SO o item travado; os outros itens do mesmo payload
// salvam (relato parcial). Cada asserção confere o status/motivo REAL devolvido pela RPC e o estado REAL gravado.
// ---------------------------------------------------------------------------------------------------------------------
describe.skipIf(!ehBancoLocal())("exportar_salvar_produtos — travas de ponta a ponta (relato parcial)", () => {
  const SALVAR = "select public.exportar_salvar_produtos($1::jsonb) as j";
  type Item = { modelo_id: string; status: string; rev_novo?: number; motivo?: string };
  const rev = async (c: Client, id: string) => (await um<{ rev: number }>(c, "select rev from public.modelos where id = $1", [id])).rev;
  const salva = async (c: Client, itens: unknown[]): Promise<Item[]> => (await um<{ j: Item[] }>(c, SALVAR, [JSON.stringify(itens)])).j;
  const por = (r: Item[], id: string): Item => {
    const x = r.find((i) => i.modelo_id === id);
    if (!x) throw new Error(`sem item ${id} no relato`);
    return x;
  };
  const ins = async (c: Client, sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;

  it("(a) INTEGRADO: nome e preco_venda travados -> erro integracao_travado so nesse item; integravel idem; os livres no MESMO payload salvam; nada muda no travado", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const integrado = await modeloInterno(c, { nome: "ZZ8 Integrado" });
      const integravel = await modeloInterno(c, { nome: "ZZ8 Integravel" });
      const livre1 = await modeloInterno(c, { nome: "ZZ8 Livre 1" });
      const livre2 = await modeloInterno(c, { nome: "ZZ8 Livre 2" });
      await c.query("insert into public.integracao_produtos (tenant_id, modelo_id, estado, campos) values ($1, $2, 'integrado', ARRAY['nome','preco_venda'])", [T, integrado.id]);
      await c.query("insert into public.integracao_produtos (tenant_id, modelo_id, estado, campos) values ($1, $2, 'integravel', ARRAY['nome','preco_venda'])", [T, integravel.id]);
      const antes = async (id: string) => um<{ nome: string; preco_venda: string; rev: number }>(c, "select nome, preco_venda, rev from public.modelos where id = $1", [id]);
      const a1 = await antes(integrado.id);
      const a2 = await antes(integravel.id);

      const r = await salva(c, [
        { modelo_id: integrado.id, rev: a1.rev, campos: { nome: "ZZ8 Renomeado", preco_venda: 999 } },
        { modelo_id: livre1.id, rev: await rev(c, livre1.id), campos: { nome: "ZZ8 Livre 1 novo", preco_venda: 111 } },
        { modelo_id: integravel.id, rev: a2.rev, campos: { preco_venda: 888 } },
        { modelo_id: livre2.id, rev: await rev(c, livre2.id), campos: { ncm: "12121212" } },
      ]);
      expect(r).toHaveLength(4);
      for (const t of [integrado.id, integravel.id]) {
        expect(por(r, t).status).toBe("erro");
        expect(por(r, t).motivo).toMatch(/integracao_travado/);
        expect(por(r, t).rev_novo).toBeUndefined();
      }
      expect(por(r, livre1.id).status).toBe("salvo");
      expect(por(r, livre2.id).status).toBe("salvo");
      // o item travado nao mudou em nada (nem rev): o UPDATE do item foi desfeito
      expect(await antes(integrado.id)).toEqual(a1);
      expect(await antes(integravel.id)).toEqual(a2);
      // o livre gravou de verdade
      const l1 = await antes(livre1.id);
      expect(l1.nome).toBe("ZZ8 Livre 1 novo");
      expect(Number(l1.preco_venda)).toBe(111);
      expect(l1.rev).toBe(por(r, livre1.id).rev_novo);
    });
  });

  it("(b) COMPRADO com pedido: trocar Acessorios -> outro grupo = erro categoria_acessorio_com_pedido (so o item); comprado com pedido sem cruzar grupo e sem pedido salvam", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const g = (nome: string) => ins(c, "insert into public.grupos_produto (tenant_id, nome) values ($1, $2) returning id", [T, nome]);
      const cat = (nome: string, grupo: string) =>
        ins(c, "insert into public.categorias_produto (tenant_id, nome, grupo_id) values ($1, $2, $3) returning id", [T, nome, grupo]);
      const gA = await g("ZZ8 Acessorios"), gV = await g("ZZ8 Vestidos");
      const catA1 = await cat("ZZ8 Bolsa", gA);
      const catV1 = await cat("ZZ8 Longo", gV), catV2 = await cat("ZZ8 Midi", gV);
      // produto acabado + card espelho (revenda) com a MESMA taxonomia, direto nas tabelas (precedente: categoria-card-produto.test.ts)
      const par = async (nome: string, grupo: string, categoria: string) => {
        const pid = await ins(c, "insert into public.produtos_acabados (tenant_id, nome, grupo_id, categoria_id) values ($1, $2, $3, $4) returning id", [T, nome, grupo, categoria]);
        const mid = await ins(c, "insert into public.modelos (tenant_id, nome, origem, categoria_principal_id) values ($1, $2, 'revenda', $3) returning id", [T, nome, categoria]);
        await c.query("update public.produtos_acabados set modelo_id = $2 where id = $1", [pid, mid]);
        return { pid, mid };
      };
      const acessorio = await par("ZZ8 Acessorio com OC", gA, catA1);
      const vestido = await par("ZZ8 Vestido com OC", gV, catV1);
      const semOc = await par("ZZ8 Acessorio sem OC", gA, catA1);
      await ocPaSalvar(c, null, { nome_produto: "ZZ8 Acessorio com OC", produto_acabado_id: acessorio.pid }, {});
      await ocPaSalvar(c, null, { nome_produto: "ZZ8 Vestido com OC", produto_acabado_id: vestido.pid }, {});
      const cardAntes = await um<{ cat: string; rev: number }>(c, "select categoria_principal_id as cat, rev from public.modelos where id = $1", [acessorio.mid]);

      const r = await salva(c, [
        { modelo_id: acessorio.mid, rev: cardAntes.rev, campos: { categoria_principal_id: catV2 } }, // Acessorios -> Vestidos, COM pedido: recusa
        { modelo_id: vestido.mid, rev: await rev(c, vestido.mid), campos: { categoria_principal_id: catV2 } }, // mesmo grupo, COM pedido: passa
        { modelo_id: semOc.mid, rev: await rev(c, semOc.mid), campos: { categoria_principal_id: catV1 } }, // cruza grupo mas SEM pedido: passa
      ]);
      expect(por(r, acessorio.mid).status).toBe("erro");
      expect(por(r, acessorio.mid).motivo).toMatch(/categoria_acessorio_com_pedido/);
      expect(por(r, vestido.mid).status).toBe("salvo");
      expect(por(r, semOc.mid).status).toBe("salvo");
      // o card recusado ficou como estava; os permitidos gravaram
      expect(await um(c, "select categoria_principal_id as cat, rev from public.modelos where id = $1", [acessorio.mid])).toEqual(cardAntes);
      expect((await um<{ cat: string }>(c, "select categoria_principal_id as cat from public.modelos where id = $1", [vestido.mid])).cat).toBe(catV2);
      expect((await um<{ cat: string }>(c, "select categoria_principal_id as cat from public.modelos where id = $1", [semOc.mid])).cat).toBe(catV1);
      // o produto espelho do recusado nao foi arrastado para o grupo novo
      expect((await um<{ grupo_id: string }>(c, "select grupo_id from public.produtos_acabados where id = $1", [acessorio.pid])).grupo_id).toBe(gA);
    });
  });

  it("(c) SEM permissao de preco de venda: preco_venda -> erro (42501, so o item); o mesmo usuario salva ncm de outro item; COM a secao de preco o preco grava", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ8 Preco A" });
      const b = await modeloInterno(c, { nome: "ZZ8 Preco B" });
      const d = await modeloInterno(c, { nome: "ZZ8 Preco D" });
      const pv = async (id: string) => Number((await um<{ preco_venda: string }>(c, "select preco_venda from public.modelos where id = $1", [id])).preco_venda);
      const pa0 = await pv(a.id);
      const ra = await rev(c, a.id);
      // editar exportar_dados, mas SEM a secao criacao_planejamento:preco_venda
      await comoUsuarioCom(c, "e0000000-0000-4000-8000-0000000000e1", [["exportar_dados", true, true]]);
      const r = await salva(c, [
        { modelo_id: a.id, rev: ra, campos: { preco_venda: 321 } },
        { modelo_id: b.id, rev: await rev(c, b.id), campos: { ncm: "42424242" } },
      ]);
      expect(por(r, a.id).status).toBe("erro");
      expect(por(r, a.id).motivo).toMatch(/permiss/i);
      expect(por(r, b.id).status).toBe("salvo");
      expect(await pv(a.id)).toBe(pa0);
      expect(await rev(c, a.id)).toBe(ra);
      // preco_atacado tem o MESMO tipo de portao (secao propria)
      const ratac = await salva(c, [{ modelo_id: d.id, rev: await rev(c, d.id), campos: { preco_atacado: 55 } }]);
      expect(ratac[0].status).toBe("erro");
      expect(ratac[0].motivo).toMatch(/permiss/i);
      // COM a secao de preco de venda (editar), o MESMO caminho grava
      await comoUsuarioCom(c, "e0000000-0000-4000-8000-0000000000e2", [["exportar_dados", true, true], ["criacao_planejamento:preco_venda", true, true]]);
      const ok = await salva(c, [{ modelo_id: a.id, rev: ra, campos: { preco_venda: 321 } }]);
      expect(ok[0].status).toBe("salvo");
      expect(await pv(a.id)).toBe(321);
    });
  });

  it("(d) conflito de rev, erro de trava e salvo convivem no mesmo relato; so o salvo avanca o rev", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const conf = await modeloInterno(c, { nome: "ZZ8 Conflito" });
      const trav = await modeloInterno(c, { nome: "ZZ8 Travado 2" });
      const ok = await modeloInterno(c, { nome: "ZZ8 Salva" });
      await c.query("insert into public.integracao_produtos (tenant_id, modelo_id, estado, campos) values ($1, $2, 'integrado', ARRAY['ncm'])", [T, trav.id]);
      const rc = await rev(c, conf.id), rt = await rev(c, trav.id), ro = await rev(c, ok.id);
      await c.query("update public.modelos set ncm = '10101010' where id = $1", [conf.id]); // outra pessoa salvou: rev velho
      const rc2 = await rev(c, conf.id);
      const r = await salva(c, [
        { modelo_id: conf.id, rev: rc, campos: { ncm: "20202020" } },
        { modelo_id: trav.id, rev: rt, campos: { ncm: "30303030" } },
        { modelo_id: ok.id, rev: ro, campos: { ncm: "40404040" } },
      ]);
      expect(por(r, conf.id).status).toBe("conflito");
      expect(por(r, trav.id).status).toBe("erro");
      expect(por(r, trav.id).motivo).toMatch(/integracao_travado/);
      expect(por(r, ok.id).status).toBe("salvo");
      expect(await rev(c, conf.id)).toBe(rc2);
      expect(await rev(c, trav.id)).toBe(rt);
      expect(await rev(c, ok.id)).toBeGreaterThan(ro);
    });
  });
});
