// Motor do Relatório personalizável (Task 3) — relatorio_executar / _relatorio_executar_core.
// Migration 20261125100000_relatorio_personalizavel.sql. SÓ na cópia local (Docker 54422), txn revertida (withTx).
// Se a cópia ainda não tem o motor, a migration é aplicada DENTRO da txn pelo harness (mig-txn, nunca \i).
// Review Focus coberto: não inflar por BOM (3 aviamentos = 1 produto), custo/preço mascarados no servidor (usuário COMUM,
// não o super admin que fura), config inválida → P0001 ASCII sem ecoar o texto do cliente, teto 2000, ROLLUP,
// reprovado, versões, revenda sem tecido, ACL.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { DIMENSOES, MEDIDAS } from "@/lib/relatorio/catalogo";
import {
  hasDb,
  withTx,
  comoUsuario,
  semUsuario,
  semJwt,
  um,
  ehBancoLocal,
  TENANT_TESTE,
  USER_TESTE,
} from "./db";
import { aplicarArquivo } from "./mig-txn";
import { catalogoRelatorioNoDepoisDoLancamento } from "./lanc-helpers"; // rótulo "Lançamento" da dimensão semana (20261230100000, passo 6b)

const LOCAL = ehBancoLocal();
const MIG = "supabase/migrations/20261125100000_relatorio_personalizavel.sql";
const TAG = "ZZ-REL-T3";
const OUTRA_LOJA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979"; // Ave Rara (só p/ provar isolamento)
const SEM = (x: string) => `— (sem ${x})`; // rótulo
const SK = "__sem__"; // chave do "sem X"

async function viva(c: Client): Promise<void> {
  const tem = (
    await um<{ ok: boolean }>(
      c,
      "SELECT to_regprocedure('public.relatorio_executar(jsonb)') IS NOT NULL AS ok",
    )
  ).ok;
  if (!tem) {
    try {
      await aplicarArquivo(c, MIG);
    } finally {
      await c.query("SET LOCAL transaction_timeout = 0");
      await c.query("SET LOCAL lock_timeout = '3s'");
    }
  }
  // o rótulo da dimensão 'semana' que o motor devolve vem do catálogo SQL: só vira "Lançamento" (= o TS) com a migration do Lançamento
  await catalogoRelatorioNoDepoisDoLancamento(c);
}

type Cfg = Record<string, unknown>;
/** Config base: coleção de teste (isola dos 16 cards da Loja Teste), sem reprovados, sem subtotais. */
function cfg(over: Cfg = {}, filtros: Cfg = {}): Cfg {
  return {
    v: 1,
    eixos: [],
    medidas: ["n_produtos"],
    filtros: { colecoes: [TAG], incluir_reprovados: false, ...filtros },
    periodo: { base: "mes_ano_card" },
    grafico: { tipo: "barras" },
    opcoes: { subtotais: false },
    ...over,
  };
}
async function run(c: Client, config: unknown): Promise<any> {
  return (await um(c, "select public.relatorio_executar($1::jsonb) j", [JSON.stringify(config)])).j;
}
/** Roda dentro de um SAVEPOINT e devolve o erro do pg (code/message), sem abortar a txn do teste. */
async function erro(
  c: Client,
  config: unknown,
): Promise<{ code?: string; message: string } | null> {
  await c.query("SAVEPOINT rel_err");
  try {
    await run(c, config);
    await c.query("RELEASE SAVEPOINT rel_err");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT rel_err");
    return { code: e.code, message: String(e.message) };
  }
}
const leaf = (r: any) => r.linhas.filter((l: any) => l.nivel === 0);
const porNivel = (r: any, n: number) => r.linhas.filter((l: any) => l.nivel === n);
const achar = (r: any, nivel: number, ...chaves: string[]) =>
  r.linhas.find(
    (l: any) => l.nivel === nivel && JSON.stringify(l.chaves) === JSON.stringify(chaves),
  );

type Ids = Record<string, string>;
/**
 * Semeia (txn revertida) na Loja Teste, coleção TAG:
 *  M1 interno, cat A, linha L, 3 aviamentos, Tecido 1 com 2 variantes (Azul, Rosa Pink[apelido]), grade 64+64, custo 50, preço 120/80
 *  M2 interno, cat A, sem aviamento, Tecido 1 (1 variante), grade 10, custo 30, preço 80/60
 *  M3 interno, cat B, REPROVADO, grade 7
 *  M4 REVENDA, cat B, SEM tecido, cor via produto acabado, grade 5
 *  [versoes] M5 = versão 2 da família de M1 (cat A, custo 60)
 */
async function semear(c: Client, opts: { versoes?: boolean } = {}): Promise<Ids> {
  const T = TENANT_TESTE;
  const id = async (sql: string, p: unknown[] = []) => (await um<{ id: string }>(c, sql, p)).id;
  const ids: Ids = {};
  const grupo = await id(
    "insert into grupos_produto(tenant_id,nome) values ($1,'ZZ Grupo') returning id",
    [T],
  );
  const catA = await id(
    "insert into categorias_produto(tenant_id,nome,grupo_id) values ($1,'ZZ Cat A',$2) returning id",
    [T, grupo],
  );
  const catB = await id(
    "insert into categorias_produto(tenant_id,nome,grupo_id) values ($1,'ZZ Cat B',$2) returning id",
    [T, grupo],
  );
  const linha = await id("insert into linhas(tenant_id,nome) values ($1,'ZZ Linha') returning id", [
    T,
  ]);
  const estil = await id(
    "insert into colaboradores(tenant_id,nome,tipo) values ($1,'ZZ Estilista','estilista') returning id",
    [T],
  );
  const azul = await id("insert into cores(tenant_id,nome) values ($1,'ZZ Azul') returning id", [
    T,
  ]);
  const rosa = await id("insert into cores(tenant_id,nome) values ($1,'ZZ Rosa') returning id", [
    T,
  ]);
  const temTon = (await um<{ ok: boolean }>(c,
    "select exists (select 1 from information_schema.columns where table_schema='public' and table_name='cores_apelido' and column_name='tonalidade') as ok")).ok;
  const apel = await id(
    temTon
      ? "insert into cores_apelido(tenant_id,nome,cor_base_id,tonalidade) values ($1,'ZZ Rosa Pink',$2,'claro') returning id"
      : "insert into cores_apelido(tenant_id,nome,cor_base_id) values ($1,'ZZ Rosa Pink',$2) returning id",
    [T, rosa],
  );
  const catTec = await id(
    "insert into categorias_tecido(tenant_id,nome) values ($1,'ZZ CatTecido') returning id",
    [T],
  );
  const forn = await id(
    "insert into empresas(tenant_id,nome_fantasia) values ($1,'ZZ Fornecedor') returning id",
    [T],
  );
  const artigo = await id(
    "insert into artigos(tenant_id,nome,empresa_id,categoria_tecido_id) values ($1,'ZZ Tecido',$2,$3) returning id",
    [T, forn, catTec],
  );
  const vAzul = await id(
    "insert into variantes_tecido(tenant_id,artigo_id,cor_id) values ($1,$2,$3) returning id",
    [T, artigo, azul],
  );
  const vRosa = await id(
    "insert into variantes_tecido(tenant_id,artigo_id,cor_id,cor_apelido_id) values ($1,$2,$3,$4) returning id",
    [T, artigo, rosa, apel],
  );
  const catAv = await id(
    "insert into categorias_aviamento(tenant_id,nome) values ($1,'ZZ CatAv') returning id",
    [T],
  );
  const avs: string[] = [];
  for (const n of [1, 2, 3]) {
    avs.push(
      await id(
        "insert into aviamentos(tenant_id,codigo_nome,categoria_aviamento_id) values ($1,$2,$3) returning id",
        [T, `ZZ-AV-${n}`, catAv],
      ),
    );
  }
  const tipoIns = await id(
    "insert into tipos_insumo(tenant_id,nome) values ($1,'ZZ TipoIns') returning id",
    [T],
  );
  const etiq = await id(
    "insert into etiquetas(tenant_id,nome,tipo_insumo_id) values ($1,'ZZ Etiqueta',$2) returning id",
    [T, tipoIns],
  );

  const mod = async (nome: string, extra: Record<string, unknown>) => {
    const cols = ["tenant_id", "nome", "colecao", ...Object.keys(extra)];
    const vals = [T, nome, TAG, ...Object.values(extra)];
    return id(
      `insert into modelos(${cols.join(",")}) values (${vals.map((_, i) => `$${i + 1}`).join(",")}) returning id`,
      vals,
    );
  };
  const m1 = (ids.m1 = await mod("ZZ M1", {
    origem: "interno",
    categoria_principal_id: catA,
    linha_id: linha,
    estilista_id: estil,
    custo_peca_previsto: 50,
    preco_venda: 120,
    preco_atacado: 80,
    status_desenvolvimento: "em_pilotagem",
    versao: 1,
  }));
  const m2 = (ids.m2 = await mod("ZZ M2", {
    origem: "interno",
    categoria_principal_id: catA,
    custo_peca_previsto: 30,
    preco_venda: 80,
    preco_atacado: 60,
    versao: 1,
    lancado: true,
  }));
  ids.m3 = await mod("ZZ M3", {
    origem: "interno",
    categoria_principal_id: catB,
    status_desenvolvimento: "reprovado",
    versao: 1,
  });
  const m4 = (ids.m4 = await mod("ZZ M4", {
    origem: "revenda",
    categoria_principal_id: catB,
    versao: 1,
  }));
  for (const [i, a] of avs.entries())
    await c.query(
      "insert into modelo_aviamentos(modelo_id,aviamento_id,numero) values ($1,$2,$3)",
      [m1, a, i + 1],
    );
  await c.query(
    "insert into modelo_etiquetas(tenant_id,modelo_id,etiqueta_id,numero) values ($1,$2,$3,1)",
    [T, m1, etiq],
  );
  for (const [m, vs] of [
    [m1, [vAzul, vRosa]],
    [m2, [vAzul]],
  ] as const) {
    const mt = await id(
      "insert into modelo_tecidos(modelo_id,artigo_id,numero,tipo,consumo) values ($1,$2,1,'tecido',1.5) returning id",
      [m, artigo],
    );
    for (const [o, v] of vs.entries())
      await c.query(
        "insert into modelo_tecido_variantes(modelo_tecido_id,variante_tecido_id,ordem) values ($1,$2,$3)",
        [mt, v, o + 1],
      );
  }
  await c.query(
    "insert into modelo_grades(modelo_id,variante_numero,grades,grade_total) values ($1,1,jsonb_build_object('34|PPP',64),64),($1,2,jsonb_build_object('34|PPP',64),64)",
    [m1],
  );
  await c.query(
    "insert into modelo_grades(modelo_id,variante_numero,grades,grade_total) values ($1,1,jsonb_build_object('34|PPP',10),10)",
    [m2],
  );
  await c.query(
    "insert into modelo_grades(modelo_id,variante_numero,grades,grade_total) values ($1,1,jsonb_build_object('34|PPP',7),7)",
    [ids.m3],
  );
  await c.query(
    "insert into modelo_grades(modelo_id,variante_numero,grades,grade_total) values ($1,1,jsonb_build_object('34|PPP',5),5)",
    [m4],
  );
  const pa = await id(
    "insert into produtos_acabados(tenant_id,modelo_id,nome) values ($1,$2,'ZZ PA') returning id",
    [T, m4],
  );
  await c.query(
    "insert into produto_acabado_variantes(tenant_id,produto_acabado_id,ordem,cor_id) values ($1,$2,1,$3)",
    [T, pa, azul],
  );
  if (opts.versoes) {
    ids.m5 = await mod("ZZ M5 v2", {
      origem: "interno",
      categoria_principal_id: catA,
      custo_peca_previsto: 60,
      versao: 2,
      modelo_base_id: m1,
    });
    await c.query(
      "insert into modelo_grades(modelo_id,variante_numero,grades,grade_total) values ($1,1,jsonb_build_object('34|PPP',20),20)",
      [ids.m5],
    );
  }
  Object.assign(ids, { catA, catB, linha, estil, artigo, forn, catTec, azul, rosa, apel });
  return ids;
}

/** Vira usuário COMUM: sem papel de admin; só a permissão da página do relatório (+ as extras pedidas). */
async function viraComum(c: Client, extras: string[] = []): Promise<void> {
  await semJwt(c, async () => {
    await c.query("DELETE FROM public.user_roles WHERE user_id = $1", [USER_TESTE]);
    for (const p of ["dashboard_relatorios", ...extras]) {
      await c.query(
        "INSERT INTO public.user_permissions(user_id,tenant_id,pagina,pode_ver,pode_editar) VALUES ($1,$2,$3,true,false) ON CONFLICT (user_id,pagina) DO UPDATE SET pode_ver = true",
        [USER_TESTE, TENANT_TESTE, p],
      );
    }
  });
}

describe.skipIf(!hasDb || !LOCAL)("relatorio: motor relatorio_executar", () => {
  it("anti-inflar: produto com 3 aviamentos conta 1 em n_produtos e em pecas_planejadas (folha x subtotal x total)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semear(c);
      await comoUsuario(c);
      const base = cfg({
        eixos: ["aviamento"],
        medidas: ["n_produtos", "pecas_planejadas"],
        opcoes: { subtotais: true },
      });
      const r = await run(c, base);
      // 3 folhas (uma por aviamento) com o MESMO produto, cada uma com as 128 peças dele
      for (const n of [1, 2, 3]) {
        const l = achar(r, 0, `ZZ-AV-${n}`);
        expect(l.m.n_produtos).toBe(1);
        expect(Number(l.m.pecas_planejadas)).toBe(128);
      }
      const sem = achar(r, 0, SK);
      expect(sem.m.n_produtos).toBe(2); // M2 + M4 (M3 reprovado fica fora)
      expect(Number(sem.m.pecas_planejadas)).toBe(15);
      // a soma das folhas inflaria (5 produtos / 399 peças); o total geral é DISTINCT: 3 produtos / 143 peças
      const soma = leaf(r).reduce((s: number, l: any) => s + l.m.n_produtos, 0);
      expect(soma).toBe(5);
      const total = porNivel(r, 1)[0];
      expect(total.m.n_produtos).toBe(3);
      expect(Number(total.m.pecas_planejadas)).toBe(143);
      expect(r.total_base).toBe(3);
      // sem eixo: o mesmo produto não vira 3
      const t = await run(c, { ...base, eixos: [], opcoes: { subtotais: false } });
      expect(t.linhas).toHaveLength(1);
      expect(t.linhas[0].nivel).toBe(0);
      expect(t.linhas[0].chaves).toEqual([]);
      expect(t.linhas[0].m.n_produtos).toBe(3);
    });
  });

  it("custo/preço: null + aviso p/ usuário COMUM (nunca 0); presente p/ quem tem; admin não fura preço", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semear(c);
      await comoUsuario(c); // super admin de teste
      const med = [
        "n_produtos",
        "custo_previsto_medio",
        "custo_tecido_medio",
        "preco_varejo_medio",
        "preco_atacado_medio",
        "preco_sobre_custo",
      ];
      const adm = await run(c, cfg({ medidas: med }));
      expect(adm.avisos).toEqual([]);
      expect(Number(adm.linhas[0].m.custo_previsto_medio)).toBe(40); // (50+30)/2; revenda sem valor não entra
      expect(Number(adm.linhas[0].m.preco_varejo_medio)).toBe(100);
      expect(Number(adm.linhas[0].m.preco_atacado_medio)).toBe(70);
      expect(Number(adm.linhas[0].m.preco_sobre_custo)).toBe(2.5); // (120+80)/(50+30)

      await viraComum(c); // só dashboard_relatorios
      const r = await run(c, cfg({ medidas: med }));
      const m = r.linhas[0].m;
      expect(m.n_produtos).toBe(3);
      for (const k of [
        "custo_previsto_medio",
        "custo_tecido_medio",
        "preco_varejo_medio",
        "preco_atacado_medio",
        "preco_sobre_custo",
      ]) {
        expect(m).toHaveProperty(k);
        expect(m[k]).toBeNull(); // null, NUNCA 0
      }
      expect(r.avisos.some((a: string) => /custo/.test(a))).toBe(true);
      expect(r.avisos.some((a: string) => /preço/.test(a))).toBe(true);

      // com a chave de custo: custo vem; preço continua mascarado
      await viraComum(c, ["dashboard_custos"]);
      const r2 = await run(c, cfg({ medidas: med }));
      expect(Number(r2.linhas[0].m.custo_previsto_medio)).toBe(40);
      expect(r2.linhas[0].m.preco_varejo_medio).toBeNull();
      expect(r2.linhas[0].m.preco_sobre_custo).toBeNull(); // exige custo E preço de venda
      expect(r2.avisos.some((a: string) => /preço/.test(a))).toBe(true);
      expect(r2.avisos.some((a: string) => /custo/.test(a))).toBe(false);

      // a chave de preço de venda (Leitor) libera o varejo, não o atacado; custo+varejo liberam preço ÷ custo
      await viraComum(c, ["dashboard_custos", "criacao_planejamento:preco_venda"]);
      const r3 = await run(c, cfg({ medidas: med }));
      expect(Number(r3.linhas[0].m.preco_varejo_medio)).toBe(100);
      expect(r3.linhas[0].m.preco_atacado_medio).toBeNull();
      expect(Number(r3.linhas[0].m.preco_sobre_custo)).toBe(2.5);

      // tenant_admin SEM a chave de preço: custo vem (user_can_view), preço NÃO (admin não fura — mesma regra das telas)
      await semJwt(c, async () => {
        await c.query("DELETE FROM public.user_permissions WHERE user_id = $1", [USER_TESTE]);
        await c.query("DELETE FROM public.user_roles WHERE user_id = $1", [USER_TESTE]);
        await c.query("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'tenant_admin')", [
          USER_TESTE,
        ]);
      });
      const r4 = await run(c, cfg({ medidas: med }));
      expect(Number(r4.linhas[0].m.custo_previsto_medio)).toBe(40);
      expect(r4.linhas[0].m.preco_varejo_medio).toBeNull();
      expect(r4.linhas[0].m.preco_atacado_medio).toBeNull();
    });
  });

  it("config inválida → P0001 ASCII (chave fora do catálogo, eixos demais, sem medida, datas, tipos) sem ecoar o texto do cliente", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const casos: [string, unknown, RegExp][] = [
        ["eixo fora do catálogo", cfg({ eixos: ["nao_existe"] }), /relatorio_config_invalida/],
        ["eixo prototype", cfg({ eixos: ["constructor"] }), /relatorio_config_invalida/],
        ["eixo repetido", cfg({ eixos: ["categoria", "categoria"] }), /relatorio_config_invalida/],
        ["eixo não-string", cfg({ eixos: [1] }), /relatorio_config_invalida/],
        ["medida fora do catálogo", cfg({ medidas: ["x"] }), /relatorio_config_invalida/],
        [
          "medida repetida",
          cfg({ medidas: ["n_produtos", "n_produtos"] }),
          /relatorio_config_invalida/,
        ],
        ["filtro desconhecido", cfg({}, { foo: ["a"] }), /relatorio_config_invalida/],
        ["periodo dentro de filtros", cfg({}, { periodo: {} }), /relatorio_config_invalida/],
        ["chave de topo desconhecida", cfg({ extra: 1 }), /relatorio_config_invalida/],
        ["v errado", cfg({ v: 2 }), /relatorio_config_invalida/],
        ["config não-objeto", [1, 2], /relatorio_config_invalida/],
        [
          "incluir_reprovados string",
          cfg({}, { incluir_reprovados: "true" }),
          /relatorio_config_invalida/,
        ],
        ["lancado fora do enum", cfg({}, { lancado: "talvez" }), /relatorio_config_invalida/],
        ["versoes fora do enum", cfg({}, { versoes: "primeira" }), /relatorio_config_invalida/],
        ["filtro lista com não-string", cfg({}, { origens: [1] }), /relatorio_config_invalida/],
        ["base do período inválida", cfg({ periodo: { base: "x" } }), /relatorio_config_invalida/],
        [
          "de > ate",
          cfg({ periodo: { base: "created_at", de: "2026-06-01", ate: "2026-01-01" } }),
          /relatorio_config_invalida/,
        ],
        [
          "data de ano 0 (Postgres recusa com 22008)",
          cfg({ periodo: { base: "created_at", de: "0000-01-01" } }),
          /relatorio_config_invalida/,
        ],
        [
          "data impossível",
          cfg({ periodo: { base: "created_at", ate: "2026-02-30" } }),
          /relatorio_config_invalida/,
        ],
        [
          "data com formato livre",
          cfg({ periodo: { base: "created_at", de: "hoje" } }),
          /relatorio_config_invalida/,
        ],
        ["grafico ausente", { ...cfg(), grafico: undefined }, /relatorio_config_invalida/],
        ["grafico.tipo inválido", cfg({ grafico: { tipo: "radar" } }), /relatorio_config_invalida/],
        [
          "grafico.medida fora das medidas",
          cfg({ grafico: { tipo: "barras", medida: "pecas_planejadas" } }),
          /relatorio_config_invalida/,
        ],
        [
          "grafico linha sem eixo de tempo",
          cfg({ eixos: ["categoria"], grafico: { tipo: "linha" } }),
          /relatorio_config_invalida/,
        ],
        [
          "ordenar_por fora das medidas",
          cfg({ opcoes: { ordenar_por: "pecas_planejadas" } }),
          /relatorio_config_invalida/,
        ],
        [
          "subtotais não-booleano",
          cfg({ opcoes: { subtotais: "sim" } }),
          /relatorio_config_invalida/,
        ],
        [
          "mais de 5 eixos",
          cfg({ eixos: ["grupo", "categoria", "linha", "colecao", "origem", "estilista"] }),
          /relatorio_eixos_demais/,
        ],
        ["sem medida", cfg({ medidas: [] }), /relatorio_sem_medida/],
      ];
      for (const [nome, config, re] of casos) {
        const e = await erro(c, config);
        expect(e, nome).not.toBeNull();
        expect(e!.code, nome).toBe("P0001");
        expect(e!.message, nome).toMatch(re);
        expect(e!.message, `${nome} (ASCII)`).toMatch(/^[\x20-\x7e]*$/);
      }
      // o texto do cliente NUNCA volta na mensagem (nem acentuado/SQL)
      const hostil = "açaí'); drop table modelos;--";
      const e = await erro(c, cfg({ eixos: [hostil] }));
      expect(e!.code).toBe("P0001");
      expect(e!.message).not.toContain("drop table");
      expect(e!.message).toMatch(/^[\x20-\x7e]*$/);
    });
  });

  it("injeção: valor de filtro hostil entra por parâmetro (zero linhas, sem erro, tabela intacta)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semear(c);
      await comoUsuario(c);
      const antes = (await um<{ n: string }>(c, "select count(*) n from public.modelos")).n;
      const hostil = "x'); delete from public.modelos; --";
      const r = await run(
        c,
        cfg(
          { eixos: ["categoria"] },
          {
            colecoes: [hostil],
            origens: [hostil],
            linhas: [hostil],
            etapas: [hostil],
            estilistas: [hostil],
          },
        ),
      );
      expect(r.total_base).toBe(0);
      expect((await um<{ n: string }>(c, "select count(*) n from public.modelos")).n).toBe(antes);
    });
  });

  it("reprovado: fora por padrão (e quando a flag está AUSENTE), dentro com incluir_reprovados; pct_reprovados null+aviso sem a flag", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semear(c);
      await comoUsuario(c);
      const med = ["n_produtos", "pct_reprovados"];
      const padrao = await run(c, cfg({ medidas: med }));
      expect(padrao.linhas[0].m.n_produtos).toBe(3);
      expect(padrao.linhas[0].m.pct_reprovados).toBeNull();
      expect(padrao.avisos.some((a: string) => /reprovad/.test(a))).toBe(true);
      // flag AUSENTE (não false) = fora
      const ausente = await run(c, { ...cfg({ medidas: med }), filtros: { colecoes: [TAG] } });
      expect(ausente.linhas[0].m.n_produtos).toBe(3);
      const com = await run(c, cfg({ medidas: med }, { incluir_reprovados: true }));
      expect(com.linhas[0].m.n_produtos).toBe(4);
      expect(Number(com.linhas[0].m.pct_reprovados)).toBe(25);
      expect(com.avisos).toEqual([]);
      // reprovado no PLANEJAMENTO também sai (predicado canônico: Dev OU Planejamento)
      await c.query("update public.modelos set status_planejamento='reprovado' where nome='ZZ M2'");
      const r = await run(c, cfg({ medidas: ["n_produtos"] }));
      expect(r.linhas[0].m.n_produtos).toBe(2);
    });
  });

  it("versoes: 'ultima' fica com a última versão da família; n_versoes_medio e n_familias", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semear(c, { versoes: true });
      await comoUsuario(c);
      const med = ["n_produtos", "n_familias", "n_versoes_medio"];
      const todas = await run(
        c,
        cfg({ eixos: ["versao"], medidas: med, opcoes: { subtotais: true } }, { versoes: "todas" }),
      );
      expect(porNivel(todas, 1)[0].m.n_produtos).toBe(4); // M1 v1, M2, M4, M5 v2
      expect(porNivel(todas, 1)[0].m.n_familias).toBe(3);
      expect(Number(porNivel(todas, 1)[0].m.n_versoes_medio)).toBeCloseTo(1.33, 2); // famílias: 2, 1, 1
      expect(achar(todas, 0, "0002").m.n_produtos).toBe(1);
      const ult = await run(
        c,
        cfg(
          { eixos: ["versao"], medidas: med, opcoes: { subtotais: true } },
          { versoes: "ultima" },
        ),
      );
      expect(porNivel(ult, 1)[0].m.n_produtos).toBe(3); // M1 sai (M5 é a última da família)
      expect(achar(ult, 0, "0002").rotulos).toEqual(["v2"]);
      expect(achar(ult, 0, "0001").m.n_produtos).toBe(2); // M2 e M4
      expect(ult.total_base).toBe(3);
    });
  });

  it("ROLLUP: subtotais somam os filhos (dimensões 1:1) e contam DISTINCT nas 1:N; nivel/chaves; total primeiro", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semear(c);
      await comoUsuario(c);
      const r = await run(
        c,
        cfg({
          eixos: ["categoria", "origem"],
          medidas: ["n_produtos", "pecas_planejadas"],
          opcoes: { subtotais: true },
        }),
      );
      expect(r.linhas[0].nivel).toBe(2); // total geral primeiro
      expect(r.linhas[0].chaves).toEqual([]);
      for (const l of leaf(r)) expect(l.chaves).toHaveLength(2);
      for (const l of porNivel(r, 1)) expect(l.chaves).toHaveLength(1);
      // subtotal de cada categoria = soma das folhas dela; total = soma dos subtotais
      for (const sub of porNivel(r, 1)) {
        const filhos = leaf(r).filter((l: any) => l.chaves[0] === sub.chaves[0]);
        expect(filhos.length).toBeGreaterThan(0);
        expect(sub.m.n_produtos).toBe(filhos.reduce((s: number, l: any) => s + l.m.n_produtos, 0));
        expect(Number(sub.m.pecas_planejadas)).toBe(
          filhos.reduce((s: number, l: any) => s + Number(l.m.pecas_planejadas), 0),
        );
      }
      const tot = porNivel(r, 2)[0];
      expect(tot.m.n_produtos).toBe(
        porNivel(r, 1).reduce((s: number, l: any) => s + l.m.n_produtos, 0),
      );
      expect(achar(r, 1, "ZZ Cat A").m.n_produtos).toBe(2);
      expect(achar(r, 1, "ZZ Cat B").m.n_produtos).toBe(1); // M3 reprovado fora; M4 revenda
      expect(achar(r, 0, "ZZ Cat B", "revenda").rotulos).toEqual(["ZZ Cat B", "Revenda"]);

      // 1:N: o subtotal da categoria (2 produtos) NÃO é a soma das folhas de aviamento (4) — DISTINCT por nível
      const av = await run(
        c,
        cfg({
          eixos: ["categoria", "aviamento"],
          medidas: ["n_produtos"],
          opcoes: { subtotais: true },
        }),
      );
      const folhasA = leaf(av).filter((l: any) => l.chaves[0] === "ZZ Cat A");
      expect(folhasA.reduce((s: number, l: any) => s + l.m.n_produtos, 0)).toBe(4);
      expect(achar(av, 1, "ZZ Cat A").m.n_produtos).toBe(2);
      expect(porNivel(av, 2)[0].m.n_produtos).toBe(3);

      // ordenação pela medida (desc por padrão) entre as folhas do mesmo nível
      const ord = await run(
        c,
        cfg({
          eixos: ["categoria"],
          medidas: ["n_produtos", "pecas_planejadas"],
          opcoes: { ordenar_por: "pecas_planejadas", desc: true },
        }),
      );
      expect(leaf(ord).map((l: any) => l.chaves[0])).toEqual(["ZZ Cat A", "ZZ Cat B"]); // 138 > 5
      const asc = await run(
        c,
        cfg({
          eixos: ["categoria"],
          medidas: ["n_produtos", "pecas_planejadas"],
          opcoes: { ordenar_por: "pecas_planejadas", desc: false },
        }),
      );
      expect(leaf(asc).map((l: any) => l.chaves[0])).toEqual(["ZZ Cat B", "ZZ Cat A"]);
    });
  });

  it("teto 2000: truncado=true, 2000 linhas, total_base real; abaixo do teto truncado=false", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      await c.query(
        `insert into public.modelos(tenant_id, nome, colecao, semana, origem)
         select $1, 'ZZ massa ' || g, $2, 'S' || lpad(g::text, 5, '0'), 'interno' from generate_series(1, 2100) g`,
        [TENANT_TESTE, TAG],
      );
      const r = await run(c, cfg({ eixos: ["semana"], opcoes: { subtotais: true } }));
      expect(r.truncado).toBe(true);
      expect(r.linhas).toHaveLength(2000);
      expect(r.total_base).toBe(2100);
      expect(r.linhas[0].nivel).toBe(1); // o total geral sobrevive ao corte (vem primeiro)
      expect(r.linhas[0].m.n_produtos).toBe(2100);
      const pequeno = await run(c, cfg({ eixos: ["origem"] }));
      expect(pequeno.truncado).toBe(false);
    });
  });

  it("revenda/importado sem tecido: dimensões de tecido = '— (sem tecido)'; cor vem do produto acabado", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semear(c);
      await comoUsuario(c);
      for (const dim of [
        "tecido_principal",
        "tecido_qualquer",
        "categoria_tecido",
        "subcategoria_tecido",
        "fornecedor_tecido",
      ]) {
        const r = await run(
          c,
          cfg(
            { eixos: [dim], medidas: ["n_produtos"], opcoes: { subtotais: true } },
            { origens: ["revenda"] },
          ),
        );
        expect(leaf(r), dim).toHaveLength(1);
        expect(leaf(r)[0].rotulos, dim).toEqual([SEM("tecido")]);
        expect(leaf(r)[0].m.n_produtos, dim).toBe(1);
      }
      const t = await run(c, cfg({ eixos: ["tecido_principal"], opcoes: { subtotais: true } }));
      expect(achar(t, 0, "ZZ Tecido").m.n_produtos).toBe(2); // M1 + M2
      expect(achar(t, 0, SK).m.n_produtos).toBe(1); // M4 (revenda)
      const cor = await run(
        c,
        cfg({
          eixos: ["cor"],
          medidas: ["n_produtos", "n_cores_medio"],
          opcoes: { subtotais: true },
        }),
      );
      expect(achar(cor, 0, "ZZ Azul").m.n_produtos).toBe(3); // M1, M2 (Tecido 1) e M4 (produto acabado)
      expect(achar(cor, 0, "ZZ Rosa Pink").m.n_produtos).toBe(1); // apelido tem precedência sobre a cor
      expect(Number(porNivel(cor, 1)[0].m.n_cores_medio)).toBeCloseTo(1.33, 2); // M1=2, M2=1, M4=1
      const base = await run(
        c,
        cfg({ eixos: ["cor_base", "cor_apelido"], opcoes: { subtotais: false } }),
      );
      expect(achar(base, 0, "ZZ Rosa", "ZZ Rosa Pink").m.n_produtos).toBe(1);
      expect(achar(base, 0, "ZZ Azul", SK).m.n_produtos).toBe(3);
    });
  });

  it("todas as 34 dimensões e as 30 medidas executam; o total independe do eixo; 5 eixos 1:N juntos", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semear(c);
      await comoUsuario(c);
      for (const d of DIMENSOES) {
        const r = await run(
          c,
          cfg({ eixos: [d.key], medidas: ["n_produtos"], opcoes: { subtotais: true } }),
        );
        expect(porNivel(r, 1)[0].m.n_produtos, `total com eixo ${d.key}`).toBe(3);
        expect(r.colunas[0]).toMatchObject({
          key: d.key,
          rotulo: d.rotulo,
          tipo: d.tipo,
          papel: "eixo",
        });
      }
      const todas = MEDIDAS.map((m) => m.key);
      const r = await run(
        c,
        cfg({ eixos: ["categoria"], medidas: todas, opcoes: { subtotais: true } }),
      );
      expect(r.avisos).toEqual(["Para ver % de reprovados, inclua os reprovados nos filtros"]); // super admin: só a regra do pct_reprovados
      const r2 = await run(
        c,
        cfg(
          { eixos: ["categoria"], medidas: todas, opcoes: { subtotais: true } },
          { incluir_reprovados: true },
        ),
      );
      expect(r2.avisos).toEqual([]);
      expect(Object.keys(r2.linhas[0].m).sort()).toEqual([...todas].sort());
      expect(r2.colunas.slice(1).map((x: any) => x.key)).toEqual(todas);
      const cinco = await run(
        c,
        cfg({
          eixos: [
            "aviamento",
            "categoria_aviamento",
            "material_aviamento",
            "cor_aviamento",
            "insumo",
          ],
          opcoes: { subtotais: true },
        }),
      );
      expect(porNivel(cinco, 5)[0].m.n_produtos).toBe(3);
      const cinco2 = await run(
        c,
        cfg({
          eixos: ["cor", "cor_base", "tecido_qualquer", "tipo_insumo", "loja_direcionamento"],
          medidas: ["n_produtos", "pecas_direcionadas"],
          opcoes: { subtotais: true },
        }),
      );
      expect(porNivel(cinco2, 5)[0].m.n_produtos).toBe(3);
    });
  });

  it("outros eixos 1:1: grupo/linha/estilista/origem/etapa/lancado/coleção/mes_lancamento com rótulos corretos", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semear(c);
      await comoUsuario(c);
      await c.query(
        "update public.modelos set data_lancamento = '2026-03-15' where nome = 'ZZ M2'",
      );
      const r = await run(
        c,
        cfg({ eixos: ["grupo", "linha", "estilista", "colecao"], opcoes: { subtotais: false } }),
      );
      expect(achar(r, 0, "ZZ Grupo", "ZZ Linha", "ZZ Estilista", TAG).m.n_produtos).toBe(1); // M1
      expect(achar(r, 0, "ZZ Grupo", SK, SK, TAG).m.n_produtos).toBe(2); // M2 + M4
      const o = await run(
        c,
        cfg({
          eixos: ["origem", "lancado", "etapa_kanban", "mes_lancamento"],
          opcoes: { subtotais: false },
        }),
      );
      expect(achar(o, 0, "interno", "sim", SK, "2026-03").rotulos).toEqual([
        "Interno",
        "Sim",
        SEM("etapa"),
        "03/2026",
      ]);
      expect(achar(o, 0, "interno", "nao", "em_pilotagem", "__sem__").rotulos).toEqual([
        "Interno",
        "Não",
        "Em Pilotagem",
        SEM("lançamento"),
      ]);
    });
  });

  it("filtros: origem, lançado, linha/categoria/grupo/estilista (por nome ou id), etapa, coleção", async () => {
    await withTx(async (c) => {
      await viva(c);
      const s = await semear(c);
      await comoUsuario(c);
      const n = async (f: Cfg) => (await run(c, cfg({}, f))).linhas[0].m.n_produtos;
      expect(await n({})).toBe(3);
      expect(await n({ origens: ["revenda"] })).toBe(1);
      expect(await n({ origens: ["interno", "revenda"] })).toBe(3);
      expect(await n({ lancado: "sim" })).toBe(1);
      expect(await n({ lancado: "nao" })).toBe(2);
      expect(await n({ lancado: "todos" })).toBe(3);
      expect(await n({ categorias: ["ZZ Cat A"] })).toBe(2);
      expect(await n({ categorias: [s.catB] })).toBe(1);
      expect(await n({ grupos: ["ZZ Grupo"] })).toBe(3);
      expect(await n({ linhas: ["ZZ Linha"] })).toBe(1);
      expect(await n({ linhas: [s.linha] })).toBe(1);
      expect(await n({ estilistas: ["ZZ Estilista"] })).toBe(1);
      expect(await n({ etapas: ["em_pilotagem"] })).toBe(1);
      expect(await n({ etapas: ["Em Pilotagem"] })).toBe(1);
      expect(await n({ colecoes: ["outra"] })).toBe(0);
      expect(await n({ colecoes: [] })).toBeGreaterThanOrEqual(3); // lista vazia = sem filtro (toda a loja)
    });
  });

  it("período: 3 bases (mes_ano_card, data_lancamento, created_at)", async () => {
    await withTx(async (c) => {
      await viva(c);
      const s = await semear(c);
      await comoUsuario(c);
      const ano = (
        await um<{ id: string }>(
          c,
          "insert into public.anos(tenant_id, ano) values ($1,'2091') returning id",
          [TENANT_TESTE],
        )
      ).id;
      const mesRow = await um<{ id: string; mes: string; ordem: number }>(
        c,
        "select id, mes, ordem::int as ordem from public.meses where tenant_id = $1 order by ordem limit 1",
        [TENANT_TESTE],
      );
      const mes = mesRow.id;
      await c.query("update public.modelos set mes_id=$1, ano_id=$2 where id=$3", [mes, ano, s.m1]);
      await c.query(
        "update public.modelos set data_lancamento='2091-05-10', created_at='2091-04-01T12:00:00Z' where id=$1",
        [s.m2],
      );
      const n = async (periodo: Cfg) => (await run(c, cfg({ periodo }))).linhas[0].m.n_produtos;
      expect(await n({ base: "mes_ano_card", de: "2091-01-01", ate: "2091-12-31" })).toBe(1); // só M1 tem mês/ano
      expect(await n({ base: "mes_ano_card", de: "2091-04-01", ate: "2091-12-31" })).toBe(0);
      expect(await n({ base: "mes_ano_card" })).toBe(3);
      expect(await n({ base: "data_lancamento", de: "2091-05-01", ate: "2091-05-31" })).toBe(1); // M2
      expect(await n({ base: "data_lancamento", de: "2091-06-01" })).toBe(0);
      expect(await n({ base: "created_at", de: "2091-04-01", ate: "2091-04-30" })).toBe(1); // M2
      expect(await n({ base: "created_at", de: "2091-04-02" })).toBe(0);
      const tempo = await run(
        c,
        cfg({ eixos: ["mes", "ano"], opcoes: { subtotais: false }, grafico: { tipo: "linha" } }),
      );
      expect(achar(tempo, 0, String(mesRow.ordem).padStart(2, "0"), "2091").rotulos).toEqual([
        mesRow.mes,
        "2091",
      ]);
    });
  });

  it("pecas_direcionadas: por loja quando a loja é eixo; total do produto sem o eixo; sem direcionamento = 0", async () => {
    await withTx(async (c) => {
      await viva(c);
      const s = await semear(c);
      await comoUsuario(c);
      const cad = (
        await um<{ id: string }>(
          c,
          "insert into public.cad(tenant_id, modelo_id) values ($1,$2) returning id",
          [TENANT_TESTE, s.m1],
        )
      ).id;
      const la = (
        await um<{ id: string }>(
          c,
          "insert into public.lojas_direcionamento(tenant_id, nome) values ($1,'ZZ Loja A') returning id",
          [TENANT_TESTE],
        )
      ).id;
      const lb = (
        await um<{ id: string }>(
          c,
          "insert into public.lojas_direcionamento(tenant_id, nome) values ($1,'ZZ Loja B') returning id",
          [TENANT_TESTE],
        )
      ).id;
      await c.query(
        'insert into public.direcionamento_lojas(tenant_id,cad_id,loja_id,variante_numero,grades) values ($1,$2,$3,1,\'{"38|P":10,"40|M":5}\'),($1,$2,$3,2,\'{"38|P":3}\'),($1,$2,$4,1,\'{"38|P":7}\')',
        [TENANT_TESTE, cad, la, lb],
      );
      const r = await run(
        c,
        cfg({
          eixos: ["loja_direcionamento"],
          medidas: ["pecas_direcionadas", "n_produtos"],
          opcoes: { subtotais: true },
        }),
      );
      expect(Number(achar(r, 0, "ZZ Loja A").m.pecas_direcionadas)).toBe(18);
      expect(Number(achar(r, 0, "ZZ Loja B").m.pecas_direcionadas)).toBe(7);
      expect(Number(achar(r, 0, SK).m.pecas_direcionadas)).toBe(0);
      expect(Number(porNivel(r, 1)[0].m.pecas_direcionadas)).toBe(25); // soma das lojas
      expect(porNivel(r, 1)[0].m.n_produtos).toBe(3);
      expect(achar(r, 0, "ZZ Loja A").m.n_produtos).toBe(1);
      // loja como 2º eixo: o subtotal do 1º eixo continua somando as lojas (não perde peças)
      const r2 = await run(
        c,
        cfg({
          eixos: ["categoria", "loja_direcionamento"],
          medidas: ["pecas_direcionadas"],
          opcoes: { subtotais: true },
        }),
      );
      expect(Number(achar(r2, 1, "ZZ Cat A").m.pecas_direcionadas)).toBe(25);
      // sem a loja como eixo: total do produto
      const r3 = await run(c, cfg({ eixos: ["categoria"], medidas: ["pecas_direcionadas"] }));
      expect(Number(achar(r3, 0, "ZZ Cat A").m.pecas_direcionadas)).toBe(25);
    });
  });

  it("pecas_reais só com CQ liberado; consumo previsto de tecido; lead time de planejamento", async () => {
    await withTx(async (c) => {
      await viva(c);
      const s = await semear(c);
      await comoUsuario(c);
      const cad = (
        await um<{ id: string }>(
          c,
          "insert into public.cad(tenant_id, modelo_id) values ($1,$2) returning id",
          [TENANT_TESTE, s.m1],
        )
      ).id;
      await c.query(
        "insert into public.cad_grades(cad_id, variante_numero, grades_planejadas, grade_total_planejada, grade_total_real) values ($1,1,'{}',64,60),($1,2,'{}',64,50)",
        [cad],
      );
      const q = (m: string[]) => run(c, cfg({ medidas: m }));
      expect(Number((await q(["pecas_reais"])).linhas[0].m.pecas_reais)).toBe(0); // sem CQ
      await c.query(
        "insert into public.controle_qualidade(cad_id, tenant_id, status) values ($1,$2,'confirmado')",
        [cad, TENANT_TESTE],
      );
      expect(Number((await q(["pecas_reais"])).linhas[0].m.pecas_reais)).toBe(110);
      // consumo: M1 = 1.5 x (64 + 64) ; M2 = 1.5 x 10 -> 207
      expect(
        Number((await q(["consumo_tecido_previsto_m"])).linhas[0].m.consumo_tecido_previsto_m),
      ).toBe(207);
      // lead time: planejamento = ordem_criacao_enviada_at - created_at (M1: 10 dias)
      await c.query(
        "update public.modelos set created_at = now() - interval '10 days', ordem_criacao_enviada_at = now() where id = $1",
        [s.m1],
      );
      const lt = await q(["leadtime_planejamento_dias", "leadtime_total_dias", "leadtime_cq_dias"]);
      expect(Number(lt.linhas[0].m.leadtime_planejamento_dias)).toBe(10);
      expect(Number(lt.linhas[0].m.leadtime_total_dias)).toBeGreaterThanOrEqual(10);
      expect(lt.linhas[0].m.leadtime_cq_dias).toBeNull(); // ninguém tem etapa de CQ medida: média de nada = null
    });
  });

  it("isolamento de loja: card de OUTRA loja com a mesma coleção não entra", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semear(c);
      await comoUsuario(c);
      await c.query(
        "insert into public.modelos(tenant_id, nome, colecao, origem) values ($1,'ZZ outra loja',$2,'interno')",
        [OUTRA_LOJA, TAG],
      );
      const t = (
        await um<{ t: string }>(
          c,
          "select tenant_id::text t from public.modelos where nome='ZZ outra loja'",
        )
      ).t;
      expect(t).toBe(OUTRA_LOJA); // o gatilho não reescreveu: a prova vale
      // sem filtro de coleção: a LOJA TESTE inteira (nunca o card da outra loja, que tem a mesma coleção)
      const r = await run(c, cfg({ eixos: [], medidas: ["n_produtos"] }, { colecoes: undefined }));
      const esperado = Number(
        (
          await um<{ n: string }>(
            c,
            "select count(*) n from public.modelos where tenant_id = $1 and lower(coalesce(status_desenvolvimento,'')) <> 'reprovado' and lower(coalesce(status_planejamento,'')) <> 'reprovado'",
            [TENANT_TESTE],
          )
        ).n,
      );
      expect(r.linhas[0].m.n_produtos).toBe(esperado);
      expect(r.total_base).toBe(esperado);
      const so = await run(c, cfg({}));
      expect(so.linhas[0].m.n_produtos).toBe(3);
      expect(so.total_base).toBe(3);
    });
  });

  it("wrapper: exige login, módulo dashboard e a página dashboard_relatorios", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semear(c);
      await semUsuario(c);
      const e0 = await erro(c, cfg());
      expect(e0).toMatchObject({ code: "42501" });
      expect(e0!.message).toMatch(/relatorio_nao_autenticado/);
      await comoUsuario(c);
      await semJwt(c, async () => {
        await c.query("DELETE FROM public.user_roles WHERE user_id = $1", [USER_TESTE]); // comum, SEM a permissão
      });
      const e1 = await erro(c, cfg());
      expect(e1).toMatchObject({ code: "42501" });
      expect(e1!.message).toMatch(/sem_permissao_pagina: dashboard_relatorios/);
      await viraComum(c);
      expect((await run(c, cfg())).linhas[0].m.n_produtos).toBe(3);
      // módulo dashboard desligado na loja (escrita de preparação sem JWT) → 42501 modulo_desligado
      await semJwt(c, async () => {
        await c.query(
          "update public.tenant_config set modules = modules || '{\"dashboard\": false}'::jsonb where tenant_id = $1",
          [TENANT_TESTE],
        );
      });
      const e2 = await erro(c, cfg());
      expect(e2).toMatchObject({ code: "42501" });
      expect(e2!.message).toMatch(/modulo_desligado/);
    });
  });

  it("ACL: _core e helpers fechados (anon/authenticated sem EXECUTE); só o wrapper é do authenticated; chamada real como authenticated", async () => {
    await withTx(async (c) => {
      await viva(c);
      const fechadas = [
        "public._relatorio_executar_core(uuid,jsonb)",
        "public._relatorio_dim_sql(text)",
        "public._relatorio_base_sql(text)",
        "public._relatorio_medida_sql(text)",
        "public._relatorio_filtro_lista(jsonb,text)",
        "public._relatorio_data(jsonb,text)",
        "public._relatorio_catalogo()",
      ];
      for (const f of fechadas) {
        for (const role of ["anon", "authenticated", "public"]) {
          const ok = (
            await um<{ ok: boolean }>(c, `select has_function_privilege($1, $2, 'EXECUTE') ok`, [
              role,
              f,
            ])
          ).ok;
          expect(ok, `${role} em ${f}`).toBe(false);
        }
      }
      expect(
        (
          await um<{ ok: boolean }>(
            c,
            `select has_function_privilege('anon','public.relatorio_executar(jsonb)','EXECUTE') ok`,
          )
        ).ok,
      ).toBe(false);
      expect(
        (
          await um<{ ok: boolean }>(
            c,
            `select has_function_privilege('authenticated','public.relatorio_executar(jsonb)','EXECUTE') ok`,
          )
        ).ok,
      ).toBe(true);
      // só existe UMA assinatura de cada função do motor (guarda de sobrecarga) e todas DEFINER/pinadas em search_path
      const n = await c.query(
        `select proname, count(*) n, bool_and(prosecdef) def from pg_proc where pronamespace='public'::regnamespace
          and proname in ('relatorio_executar','_relatorio_executar_core') group by 1 order by 1`,
      );
      expect(n.rows.map((r) => [r.proname, Number(r.n), r.def])).toEqual([
        ["_relatorio_executar_core", 1, true],
        ["relatorio_executar", 1, true],
      ]);
      const core = (
        await um<{ c: string[] }>(
          c,
          `select proconfig c from pg_proc where proname='_relatorio_executar_core'`,
        )
      ).c;
      expect(core).toEqual(expect.arrayContaining(["search_path=public", "statement_timeout=8s"]));
      // chamada REAL como o role authenticated: o wrapper passa; o core é recusado
      await semear(c);
      await comoUsuario(c);
      await c.query("SET LOCAL ROLE authenticated");
      try {
        const j = (
          await um(c, "select public.relatorio_executar($1::jsonb) j", [JSON.stringify(cfg())])
        ).j;
        expect(j.linhas[0].m.n_produtos).toBe(3);
        await c.query("SAVEPOINT acl");
        await expect(
          c.query("select public._relatorio_executar_core($1::uuid, $2::jsonb)", [
            TENANT_TESTE,
            JSON.stringify(cfg()),
          ]),
        ).rejects.toMatchObject({ code: "42501" });
        await c.query("ROLLBACK TO SAVEPOINT acl");
        await c.query("SET LOCAL ROLE anon");
        await c.query("SAVEPOINT acl2");
        await expect(
          c.query("select public.relatorio_executar($1::jsonb)", [JSON.stringify(cfg())]),
        ).rejects.toMatchObject({ code: "42501" });
        await c.query("ROLLBACK TO SAVEPOINT acl2");
      } finally {
        await c.query("RESET ROLE");
      }
    });
  });

  it("o core recusa loja diferente da do usuário (os cores de custo/lead time leem get_user_tenant_id)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      await c.query("SAVEPOINT x");
      await expect(
        c.query("select public._relatorio_executar_core($1::uuid,$2::jsonb)", [
          OUTRA_LOJA,
          JSON.stringify(cfg()),
        ]),
      ).rejects.toMatchObject({ code: "42501" });
      await c.query("ROLLBACK TO SAVEPOINT x");
    });
  });
});
