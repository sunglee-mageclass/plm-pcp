// Exportar dados > Produto: campos de FLUXO (Task 1 = base: catalogo + mascara do preco_custo).
// Roda SO na copia local (DDL/migration nunca em producao). As chaves novas entram no catalogo ainda INERTES (null);
// as Tasks 2-5 preenchem cada WHEN.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, comoUsuario, semJwt, um, USER_TESTE, TENANT_TESTE, ehBancoLocal } from "./db";

const CHAVES_NOVAS = [
  "servicos",
  "servicos_fornecedores",
  "servicos_status",
  "servico_status_geral",
  "servicos_total",
  "status_kanban",
  "lancado",
  "status_cq",
  "direcionamento",
  "data_desenho_tecnico",
  "data_piloto",
  "data_aprovacao",
  "data_lancamento",
  "custo_previsto",
  "custo_real",
  "mao_obra_total",
];

describe.skipIf(!ehBancoLocal())("exportar_produtos - campos de fluxo", () => {
  it("aceita as 16 chaves novas no catalogo (sem exportar_campo_invalido)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const campos = ["nome", ...CHAVES_NOVAS];
      const r = await um<{ j: any }>(
        c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 5) as j",
        [campos, ["1"]],
      );
      const resp = r.j;
      expect(Array.isArray(resp.colunas)).toBe(true);
      expect(resp.colunas).toEqual(campos);
      const linhas: any[] = resp.niveis?.["1"] ?? [];
      // toda linha traz TODAS as chaves pedidas (as novas ainda null nesta task: WHENs inertes)
      for (const l of linhas) {
        for (const k of campos) expect(Object.prototype.hasOwnProperty.call(l, k)).toBe(true);
      }
    });
  });

  it("rejeita chave fora do catalogo (guarda anti-drift continua valendo)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await expect(
        um(c, "select exportar_produtos(null, null, $1::text[], $2::text[], 1) as j", [["nome", "chave_que_nao_existe"], ["1"]]),
      ).rejects.toThrow(/exportar_campo_invalido: chave_que_nao_existe/);
    });
  });

  it("preco_custo: coerente com o perfil do USER_TESTE (super admin: ve custos => numero ou null)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const ve = await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok");
      const r = await um<{ j: any }>(
        c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 3) as j",
        [["nome", "preco_custo"], ["1"]],
      );
      const linhas: any[] = r.j.niveis?.["1"] ?? [];
      expect(linhas.length).toBeGreaterThan(0);
      for (const l of linhas) expect(Object.prototype.hasOwnProperty.call(l, "preco_custo")).toBe(true);
      if (ve.ok) {
        // perfil que ve custos: o valor sai como numero JSON ou null (sem custo calculavel)
        expect(linhas.every((l) => l.preco_custo === null || typeof l.preco_custo === "number")).toBe(true);
      } else {
        expect(linhas.every((l) => l.preco_custo === null)).toBe(true);
      }
    });
  });

  it("preco_custo MASCARADO (null em toda linha) quando _pode_ver_custos() e false (sem JWT)", async () => {
    await withTx(async (c) => {
      // com permissao: referencia (para provar que ha custo calculavel que a mascara esconde)
      await comoUsuario(c, USER_TESTE);
      const ref = await um<{ j: any }>(
        c,
        "select public._exportar_produtos_core($1::uuid, null, null, $2::text[], $3::text[], null) as j",
        [TENANT_TESTE, ["nome", "preco_custo"], ["1"]],
      );
      const linhasRef: any[] = ref.j.niveis["1"];
      expect(linhasRef.length).toBeGreaterThan(0);
      // ha custo calculavel para quem pode ver (senao o teste da mascara nao provaria nada)
      expect(linhasRef.some((l) => typeof l.preco_custo === "number")).toBe(true);

      await semJwt(c, async () => {
        const ve = await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok");
        expect(ve.ok).toBe(false); // sem JWT nao ha usuario => sem permissao de custos
        const r = await um<{ j: any }>(
          c,
          "select public._exportar_produtos_core($1::uuid, null, null, $2::text[], $3::text[], null) as j",
          [TENANT_TESTE, ["nome", "preco_custo"], ["1"]],
        );
        const linhas: any[] = r.j.niveis["1"];
        expect(linhas.length).toBe(linhasRef.length);
        for (const l of linhas) {
          expect(Object.prototype.hasOwnProperty.call(l, "preco_custo")).toBe(true);
          expect(l.preco_custo).toBeNull();
        }
      });
    });
  });
});

describe.skipIf(!ehBancoLocal())("exportar_produtos - servicos achatados", () => {
  const suf = () => Math.random().toString(36).slice(2, 8);

  async function novoModelo(c: Client, nome: string): Promise<string> {
    // o modelo nasce num SAVEPOINT; as linhas filhas (modelo_servico_mo) entram FORA dele (txn de teste, revertida no fim)
    await c.query("SAVEPOINT exp_fluxo_modelo");
    const r = await um<{ id: string }>(
      c,
      "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'interno') RETURNING id",
      [TENANT_TESTE, nome],
    );
    await c.query("RELEASE SAVEPOINT exp_fluxo_modelo");
    return r.id;
  }
  async function novaCategoria(c: Client, nome: string): Promise<string> {
    return (
      await um<{ id: string }>(
        c,
        "INSERT INTO public.categorias_terceirizado (tenant_id, nome) VALUES ($1, $2) RETURNING id",
        [TENANT_TESTE, nome],
      )
    ).id;
  }
  async function novoServico(c: Client, modelo: string, cat: string, valor: number): Promise<string> {
    return (
      await um<{ id: string }>(
        c,
        "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, $4) RETURNING id",
        [TENANT_TESTE, modelo, cat, valor],
      )
    ).id;
  }

  it("achata nomes/status e deriva o estado; sem servico => null + sem_servico", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const s = suf();
      const nomeA = `T2A ${s}`;
      const nomeB = `T2B ${s}`;
      const mDois = await novoModelo(c, `ZZ T2 dois servicos ${s}`);
      await novoModelo(c, `ZZ T2 sem servico ${s}`);
      const mOk = await novoModelo(c, `ZZ T2 tudo aprovado ${s}`);
      // cria B antes de A de proposito: a ordem da saida tem de ser por NOME, nao por insercao
      const catB = await novaCategoria(c, nomeB);
      const catA = await novaCategoria(c, nomeA);
      await novoServico(c, mDois, catB, 5.5); // fica pendente (aprovado null)
      const sA = await novoServico(c, mDois, catA, 10);
      await c.query("UPDATE public.modelo_servico_mo SET aprovado = true WHERE id = $1", [sA]); // A aprovado, B pendente
      const sOk = await novoServico(c, mOk, catA, 7);
      await c.query("UPDATE public.modelo_servico_mo SET aprovado = true WHERE id = $1", [sOk]);

      const campos = ["nome", "servicos", "servicos_fornecedores", "servicos_status", "servico_status_geral", "servicos_total"];
      const r = await um<{ j: any }>(
        c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], null) as j",
        [campos, ["1"]],
      );
      const linhas: any[] = r.j.niveis["1"];
      const lDois = linhas.find((l) => l.nome === `ZZ T2 dois servicos ${s}`);
      const lSem = linhas.find((l) => l.nome === `ZZ T2 sem servico ${s}`);
      const lOk = linhas.find((l) => l.nome === `ZZ T2 tudo aprovado ${s}`);
      expect(lDois).toBeDefined();
      expect(lSem).toBeDefined();
      expect(lOk).toBeDefined();

      // 2 servicos (um aprovado, um pendente): ordem por nome, status por servico, estado pendente
      expect(lDois.servicos).toBe(`${nomeA}; ${nomeB}`);
      expect(lDois.servicos_fornecedores).toBe(`${nomeA}: —; ${nomeB}: —`); // sem empresa => travessao
      expect(lDois.servicos_status).toBe(`${nomeA}: aprovado; ${nomeB}: pendente`);
      expect(lDois.servico_status_geral).toBe("pendente");
      // o USER_TESTE (super admin) ve custos: total = soma dos valores como numero JSON
      expect((await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok")).ok).toBe(true);
      expect(lDois.servicos_total).toBe(15.5);

      // sem servico: textos null e estado sem_servico (total null)
      expect(lSem.servicos).toBeNull();
      expect(lSem.servicos_fornecedores).toBeNull();
      expect(lSem.servicos_status).toBeNull();
      expect(lSem.servico_status_geral).toBe("sem_servico");
      expect(lSem.servicos_total).toBeNull();

      // todos aprovados => aprovada
      expect(lOk.servico_status_geral).toBe("aprovada");
      expect(lOk.servicos_total).toBe(7);
    });
  });

  it("servicos_total e MASCARADO (null) quando _pode_ver_custos() e false (sem JWT)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const s = suf();
      const m = await novoModelo(c, `ZZ T2 mascara ${s}`);
      const cat = await novaCategoria(c, `T2M ${s}`);
      await novoServico(c, m, cat, 12);
      const campos = ["nome", "servicos", "servicos_total"];
      const chamar = () =>
        um<{ j: any }>(
          c,
          "select public._exportar_produtos_core($1::uuid, null, null, $2::text[], $3::text[], null) as j",
          [TENANT_TESTE, campos, ["1"]],
        );
      const com = (await chamar()).j.niveis["1"].find((l: any) => l.nome === `ZZ T2 mascara ${s}`);
      expect(com.servicos_total).toBe(12);
      await semJwt(c, async () => {
        const sem = (await chamar()).j.niveis["1"].find((l: any) => l.nome === `ZZ T2 mascara ${s}`);
        expect(sem.servicos).toBe(`T2M ${s}`); // o nome do servico nao e custo: continua
        expect(sem.servicos_total).toBeNull(); // o valor e custo: mascarado
      });
    });
  });
});

describe.skipIf(!ehBancoLocal())("exportar_produtos - custo e MO", () => {
  const CAMPOS = ["nome", "custo_previsto", "custo_real", "mao_obra_total"];
  const sql =
    "select public._exportar_produtos_core($1::uuid, null, null, $2::text[], $3::text[], null) as j";

  it("com permissao: custo_previsto/custo_real batem com o motor de custo e mao_obra_total = soma dos servicos", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      expect((await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok")).ok).toBe(true);
      const s = Math.random().toString(36).slice(2, 8);
      // modelo com 2 servicos (10 + 5.5): MO total esperada 15.5 (modelo criado em SAVEPOINT; filhas fora dele)
      await c.query("SAVEPOINT exp_fluxo_t3");
      const m = (
        await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'interno') RETURNING id", [
          TENANT_TESTE,
          `ZZ T3 mo ${s}`,
        ])
      ).id;
      await c.query("RELEASE SAVEPOINT exp_fluxo_t3");
      for (const [i, v] of [10, 5.5].entries()) {
        const cat = (
          await um<{ id: string }>(
            c,
            "INSERT INTO public.categorias_terceirizado (tenant_id, nome) VALUES ($1, $2) RETURNING id",
            [TENANT_TESTE, `T3${i} ${s}`],
          )
        ).id;
        await c.query(
          "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, $4)",
          [TENANT_TESTE, m, cat, v],
        );
      }

      const linhas: any[] = (await um<{ j: any }>(c, sql, [TENANT_TESTE, CAMPOS, ["1"]])).j.niveis["1"];
      const lm = linhas.find((l) => l.nome === `ZZ T3 mo ${s}`);
      expect(lm).toBeDefined();
      expect(lm.mao_obra_total).toBe(15.5);

      // oraculo: o proprio motor de custo, para TODOS os produtos da loja (round 2 casas como o export)
      // (nomes de modelo se repetem: casa por POSICAO, na mesma ordem do recorte = ORDER BY nome, id)
      const ids = (await c.query("select id, nome from public.modelos where tenant_id = $1 order by nome, id", [TENANT_TESTE]))
        .rows as { id: string; nome: string }[];
      const motor = (await um<{ j: any }>(c, "select public._custo_unitario_modelos_core($1::uuid[]) as j", [ids.map((x) => x.id)])).j;
      const r2 = (v: unknown) => (v === null || v === undefined || Number(v) <= 0 ? null : Math.round(Number(v) * 100) / 100);
      expect(linhas.length).toBe(ids.length);
      let comPrevisto = 0;
      for (const [i, l] of linhas.entries()) {
        expect(l.nome).toBe(ids[i].nome);
        const id = ids[i].id;
        const esperadoPrev = r2(motor[id]?.previsto);
        const esperadoReal = r2(motor[id]?.real);
        expect(l.custo_previsto).toBe(esperadoPrev);
        expect(l.custo_real).toBe(esperadoReal);
        if (l.custo_previsto !== null) comPrevisto++;
      }
      expect(comPrevisto).toBeGreaterThan(0); // ha custo previsto de verdade para o teste provar algo
    });
  });

  it("sem permissao de custos (sem JWT): os 3 campos saem null em toda linha", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const s = Math.random().toString(36).slice(2, 8);
      await c.query("SAVEPOINT exp_fluxo_t3b");
      const m = (
        await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'interno') RETURNING id", [
          TENANT_TESTE,
          `ZZ T3 mask ${s}`,
        ])
      ).id;
      await c.query("RELEASE SAVEPOINT exp_fluxo_t3b");
      const cat = (
        await um<{ id: string }>(c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome) VALUES ($1, $2) RETURNING id", [
          TENANT_TESTE,
          `T3M ${s}`,
        ])
      ).id;
      await c.query("INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, 9)", [
        TENANT_TESTE,
        m,
        cat,
      ]);
      // referencia: com permissao a MO do modelo existe (senao a mascara nao provaria nada)
      const com: any[] = (await um<{ j: any }>(c, sql, [TENANT_TESTE, CAMPOS, ["1"]])).j.niveis["1"];
      expect(com.find((l) => l.nome === `ZZ T3 mask ${s}`).mao_obra_total).toBe(9);

      await semJwt(c, async () => {
        expect((await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok")).ok).toBe(false);
        const sem: any[] = (await um<{ j: any }>(c, sql, [TENANT_TESTE, CAMPOS, ["1"]])).j.niveis["1"];
        expect(sem.length).toBe(com.length);
        for (const l of sem) {
          expect(l.custo_previsto).toBeNull();
          expect(l.custo_real).toBeNull();
          expect(l.mao_obra_total).toBeNull();
        }
      });
    });
  });
});
