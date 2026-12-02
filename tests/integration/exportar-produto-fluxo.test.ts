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
  const CAMPOS = ["nome", "custo_previsto", "custo_real", "mao_obra_total", "servicos_total"];
  const sql =
    "select public._exportar_produtos_core($1::uuid, null, null, $2::text[], $3::text[], null) as j";

  it("com permissao: custo_previsto/custo_real batem com o motor de custo; mao_obra_total = soma dos servicos APROVADOS (servicos_total = todos)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      expect((await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok")).ok).toBe(true);
      const s = Math.random().toString(36).slice(2, 8);
      // modelo com 2 servicos: 10 (APROVADO) + 5.5 (pendente) => servicos_total 15.5 (todos), mao_obra_total 10 (so aprovados)
      // (modelo criado em SAVEPOINT; filhas fora dele)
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
        const sid = (
          await um<{ id: string }>(
            c,
            "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, $4) RETURNING id",
            [TENANT_TESTE, m, cat, v],
          )
        ).id;
        if (i === 0) await c.query("UPDATE public.modelo_servico_mo SET aprovado = true WHERE id = $1", [sid]); // so o de 10 aprovado
      }
      // 2o modelo: so 1 servico PENDENTE (valor 4) => nenhum aprovado: mao_obra_total null, servicos_total 4
      await c.query("SAVEPOINT exp_fluxo_t3c");
      const mPend = (
        await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'interno') RETURNING id", [
          TENANT_TESTE,
          `ZZ T3 pendente ${s}`,
        ])
      ).id;
      await c.query("RELEASE SAVEPOINT exp_fluxo_t3c");
      const catPend = (
        await um<{ id: string }>(c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome) VALUES ($1, $2) RETURNING id", [
          TENANT_TESTE,
          `T3P ${s}`,
        ])
      ).id;
      await c.query("INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, 4)", [
        TENANT_TESTE,
        mPend,
        catPend,
      ]);

      const linhas: any[] = (await um<{ j: any }>(c, sql, [TENANT_TESTE, CAMPOS, ["1"]])).j.niveis["1"];
      const lm = linhas.find((l) => l.nome === `ZZ T3 mo ${s}`);
      expect(lm).toBeDefined();
      expect(lm.servicos_total).toBe(15.5); // todos os servicos
      expect(lm.mao_obra_total).toBe(10); // so o APROVADO
      expect(lm.mao_obra_total).not.toBe(lm.servicos_total);
      const lp = linhas.find((l) => l.nome === `ZZ T3 pendente ${s}`);
      expect(lp.servicos_total).toBe(4);
      expect(lp.mao_obra_total).toBeNull(); // nenhum aprovado => vazio honesto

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
      const sid = (
        await um<{ id: string }>(
          c,
          "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, 9) RETURNING id",
          [TENANT_TESTE, m, cat],
        )
      ).id;
      await c.query("UPDATE public.modelo_servico_mo SET aprovado = true WHERE id = $1", [sid]); // MO so conta servico APROVADO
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

/** Modelo da Loja Teste criado num SAVEPOINT (filhas entram FORA dele); `extra` = colunas adicionais de modelos. */
async function criaModelo(c: Client, nome: string, extra: Record<string, unknown> = {}): Promise<string> {
  const cols = ["tenant_id", "nome", "origem", ...Object.keys(extra)];
  const vals = [TENANT_TESTE, nome, "interno", ...Object.values(extra)];
  await c.query("SAVEPOINT exp_fluxo_m45");
  const r = await um<{ id: string }>(
    c,
    `INSERT INTO public.modelos (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
    vals,
  );
  await c.query("RELEASE SAVEPOINT exp_fluxo_m45");
  return r.id;
}
const sufixo = () => Math.random().toString(36).slice(2, 8);

describe.skipIf(!ehBancoLocal())("exportar_produtos - etapa kanban + lancado", () => {
  it("status_kanban traduz a chave pelo board da loja (senao initcap da chave); lancado vira Sim/Nao", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const s = sufixo();
      // board da loja = fonte do rotulo esperado
      const board = (await c.query("select key, lbl from public._kanban_status_rows($1::uuid)", [TENANT_TESTE])).rows as { key: string; lbl: string }[];
      const lbl = (k: string) => board.find((b) => b.key === k)?.lbl;
      expect(lbl("desenho_tecnico")).toBe("Desenho Técnico"); // chave do board com acento: prova que o rotulo vem do BOARD
      expect(lbl("em_modelagem")).toBeDefined();
      expect(board.find((b) => b.key === "zz_etapa_nova")).toBeUndefined();

      await criaModelo(c, `ZZ T4 board ${s}`, { status_desenvolvimento: "desenho_tecnico", lancado: true });
      await criaModelo(c, `ZZ T4 modelagem ${s}`, { status_desenvolvimento: "em_modelagem", lancado: false });
      await criaModelo(c, `ZZ T4 fora ${s}`, { status_desenvolvimento: "zz_etapa_nova", lancado: false });
      await criaModelo(c, `ZZ T4 sem ${s}`, { lancado: false });

      const r = await um<{ j: any }>(c, "select exportar_produtos(null, null, $1::text[], $2::text[], null) as j", [
        ["nome", "status_kanban", "lancado"],
        ["1"],
      ]);
      expect(r.j.colunas).toEqual(["nome", "status_kanban", "lancado"]);
      const linhas: any[] = r.j.niveis["1"];
      const f = (n: string) => linhas.find((l) => l.nome === `ZZ T4 ${n} ${s}`);

      expect(f("board").status_kanban).toBe("Desenho Técnico"); // rotulo do board (nao o initcap "Desenho Tecnico")
      expect(f("board").lancado).toBe("Sim");
      expect(f("modelagem").status_kanban).toBe(lbl("em_modelagem"));
      expect(f("modelagem").lancado).toBe("Não");
      expect(f("fora").status_kanban).toBe("Zz Etapa Nova"); // chave fora do board: initcap com _ virando espaco
      expect(f("sem").status_kanban).toBeNull(); // sem etapa: vazio honesto
      expect(f("sem").lancado).toBe("Não");
    });
  });
});

describe.skipIf(!ehBancoLocal())("exportar_produtos - CQ, direcionamento, datas", () => {
  it("status_cq/direcionamento/datas vem do cad+CQ+modelo; sem cad/data => null sem quebrar", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const s = sufixo();
      const mCom = await criaModelo(c, `ZZ T5 completo ${s}`, {
        data_desenho_tecnico: "2026-03-05",
        data_aprovacao: "2026-05-07",
        data_lancamento: "2026-12-09",
      });
      // [equipe dinamica] data_piloto vem da 1a linha tipo='piloteiro' COM data da filha (nao mais de modelos.data_piloto1)
      await c.query(
        "INSERT INTO public.modelo_colaboradores (tenant_id, modelo_id, tipo, data, ordem) VALUES ($1, $2, 'piloteiro', '2026-04-06', 1)",
        [TENANT_TESTE, mCom],
      );
      const mSemAcab = await criaModelo(c, `ZZ T5 sem acabamento ${s}`);
      const mSemCq = await criaModelo(c, `ZZ T5 cad sem cq ${s}`);
      await criaModelo(c, `ZZ T5 nada ${s}`);

      const cadCom = (
        await um<{ id: string }>(
          c,
          "INSERT INTO public.cad (tenant_id, modelo_id, direcionamento_status) VALUES ($1, $2, 'separado') RETURNING id",
          [TENANT_TESTE, mCom],
        )
      ).id;
      await c.query("INSERT INTO public.controle_qualidade (tenant_id, cad_id, status, status_pos) VALUES ($1, $2, 'confirmado', 'pendente')", [
        TENANT_TESTE,
        cadCom,
      ]);
      const cadSa = (
        await um<{ id: string }>(
          c,
          "INSERT INTO public.cad (tenant_id, modelo_id, sem_acabamento) VALUES ($1, $2, true) RETURNING id",
          [TENANT_TESTE, mSemAcab],
        )
      ).id;
      await c.query("INSERT INTO public.controle_qualidade (tenant_id, cad_id, status) VALUES ($1, $2, 'pendente')", [TENANT_TESTE, cadSa]);
      await c.query("INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2)", [TENANT_TESTE, mSemCq]);

      const campos = ["nome", "status_cq", "direcionamento", "data_desenho_tecnico", "data_piloto", "data_aprovacao", "data_lancamento"];
      const r = await um<{ j: any }>(c, "select exportar_produtos(null, null, $1::text[], $2::text[], null) as j", [campos, ["1"]]);
      expect(r.j.colunas).toEqual(campos);
      const linhas: any[] = r.j.niveis["1"];
      const f = (n: string) => linhas.find((l) => l.nome === `ZZ T5 ${n} ${s}`);

      // completo: CQ pre confirmado / pos pendente; direcionamento gravado; 4 datas em dd/mm/aaaa
      expect(f("completo")).toMatchObject({
        status_cq: "Pré: confirmado; Pós: pendente",
        direcionamento: "separado",
        data_desenho_tecnico: "05/03/2026",
        data_piloto: "06/04/2026",
        data_aprovacao: "07/05/2026",
        data_lancamento: "09/12/2026",
      });
      // sem acabamento: nao ha Pos
      expect(f("sem acabamento").status_cq).toBe("Pré: pendente; sem acabamento");
      expect(f("sem acabamento").direcionamento).toBe("pendente"); // default do cad
      // cad sem linha de CQ: pendente nos dois
      expect(f("cad sem cq").status_cq).toBe("Pré: pendente; Pós: pendente");
      // sem cad e sem datas: tudo null (nao quebra)
      expect(f("nada")).toMatchObject({
        status_cq: null,
        direcionamento: null,
        data_desenho_tecnico: null,
        data_piloto: null,
        data_aprovacao: null,
        data_lancamento: null,
      });
    });
  });
});

describe.skipIf(!ehBancoLocal())("exportar_produtos - mascara coerente de custo", () => {
  const CUSTO = ["preco_custo", "servicos_total", "custo_previsto", "custo_real", "mao_obra_total"];
  // os 16 campos de fluxo (+ nome e preco_custo, que ja existia): tudo numa chamada so
  const TODOS = [
    "nome",
    "preco_custo",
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
  // o _core recebe a loja por parametro (recorte nao depende do JWT); so a MASCARA depende de _pode_ver_custos() (JWT do chamador)
  const core = "select public._exportar_produtos_core($1::uuid, null, null, $2::text[], $3::text[], null) as j";
  const exporta = async (c: Client): Promise<any[]> => (await um<{ j: any }>(c, core, [TENANT_TESTE, TODOS, ["1"]])).j.niveis["1"];
  const podeVerCustos = async (c: Client) => (await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok")).ok;
  /** Usuario AUTENTICADO sem nenhum papel/permissao (nao e super admin; nenhuma das 5 permissoes de custo). */
  const comoUsuarioSemPermissoes = (c: Client) =>
    c.query("SELECT set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: "00000000-0000-4000-8000-000000000abc", role: "authenticated" }),
    ]);

  it("sem permissao de custos: os 5 campos de custo null em TODA linha, e os de nao-custo preenchidos - numa so chamada", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const s = Math.random().toString(36).slice(2, 8);
      // modelo semeado: 2 servicos (A 12 pendente, B 8 aprovado), etapa conhecida e data de lancamento (modelo em SAVEPOINT; filhas fora)
      await c.query("SAVEPOINT exp_fluxo_t7");
      const m = (
        await um<{ id: string }>(
          c,
          "INSERT INTO public.modelos (tenant_id, nome, origem, status_desenvolvimento, lancado, data_lancamento) VALUES ($1, $2, 'interno', 'desenho_tecnico', true, '2026-12-09') RETURNING id",
          [TENANT_TESTE, `ZZ T7 mascara ${s}`],
        )
      ).id;
      await c.query("RELEASE SAVEPOINT exp_fluxo_t7");
      // 2 servicos: A = 12 (pendente) e B = 8 (APROVADO) => servicos_total 20 (todos) e mao_obra_total 8 (so aprovados)
      for (const [letra, valor] of [
        ["A", 12],
        ["B", 8],
      ] as const) {
        const cat = (
          await um<{ id: string }>(c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome) VALUES ($1, $2) RETURNING id", [
            TENANT_TESTE,
            `T7${letra} ${s}`,
          ])
        ).id;
        const sid = (
          await um<{ id: string }>(
            c,
            "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, $4) RETURNING id",
            [TENANT_TESTE, m, cat, valor],
          )
        ).id;
        if (letra === "B") await c.query("UPDATE public.modelo_servico_mo SET aprovado = true WHERE id = $1", [sid]);
      }

      // CONTRASTE: quem ve custos (super admin) - os custos APARECEM
      expect(await podeVerCustos(c)).toBe(true);
      const com = await exporta(c);
      const comSeed = com.find((l) => l.nome === `ZZ T7 mascara ${s}`);
      expect(comSeed.servicos_total).toBe(20);
      expect(comSeed.mao_obra_total).toBe(8);
      // ha custo de verdade nos produtos da loja (senao a mascara nao provaria nada)
      expect(com.some((l) => typeof l.preco_custo === "number")).toBe(true);
      expect(com.some((l) => typeof l.custo_previsto === "number")).toBe(true);

      // 2 contextos SEM custos: (A) usuario autenticado sem permissoes; (B) sem JWT nenhum
      const contextos: [string, () => Promise<void>][] = [
        ["usuario autenticado sem permissoes", async () => void (await comoUsuarioSemPermissoes(c))],
        ["sem JWT", async () => void (await c.query("SELECT set_config('request.jwt.claims', '', true)"))],
      ];
      for (const [nomeCtx, entra] of contextos) {
        await entra();
        expect(await podeVerCustos(c), nomeCtx).toBe(false);
        const sem = await exporta(c);
        expect(sem.length, nomeCtx).toBe(com.length); // o recorte e o mesmo (nao depende do JWT)
        for (const l of sem) {
          for (const k of CUSTO) expect(l[k], `${nomeCtx}: ${k}`).toBeNull();
        }
        // os NAO-custo continuam preenchidos no modelo semeado
        const l = sem.find((x) => x.nome === `ZZ T7 mascara ${s}`);
        expect(l.servicos, nomeCtx).toBe(`T7A ${s}; T7B ${s}`);
        expect(l.servicos_fornecedores, nomeCtx).toBe(`T7A ${s}: —; T7B ${s}: —`);
        expect(l.servicos_status, nomeCtx).toBe(`T7A ${s}: pendente; T7B ${s}: aprovado`);
        expect(l.servico_status_geral, nomeCtx).toBe("pendente");
        expect(l.status_kanban, nomeCtx).toBe("Desenho Técnico");
        expect(l.lancado, nomeCtx).toBe("Sim");
        expect(l.data_lancamento, nomeCtx).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
        expect(l.data_lancamento, nomeCtx).toBe("09/12/2026");
        // e nos demais produtos da loja tambem ha nao-custo preenchido (a mascara nao zera o resto)
        expect(sem.some((x) => x.status_kanban !== null), nomeCtx).toBe(true);
      }
    });
  });
});
