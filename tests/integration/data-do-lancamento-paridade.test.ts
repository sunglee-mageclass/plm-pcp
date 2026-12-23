// Task 21 — PARIDADE entre o helper da tela (`src/lib/data-do-lancamento.ts`) e o banco: a data planejada que acompanha o Lançamento trocado fora do Mural
// tem de ser a MESMA que a aprovação do Mural grava (`_mural_data_lancamento`, 940000, e o `coalesce` do `_mural_decidir_troca_core`, 980000).
// 1) a data do lançamento: o helper × a função SQL, em toda combinação de coleção (Poder de Venda e Orçamento) × subcoleção × lançamento;
// 1b) a LEGENDA do bloco do Mural (`organizar.ts`, o que o quadro escreve em "Lançamento 2 · 04/03") × a mesma função SQL, passando pelas linhas lidas do banco e por `montarEntradaMural`;
// 2) a aprovação de VERDADE (pedir + decidir como pessoas da loja): a data que o card fica no banco = a data que o helper manda, nos 3 ramos
//    (lançamento com data, lançamento sem data, "sem lançamento") e o aviso `sem_data_no_destino` também.
// Roda SÓ na cópia local, tudo em `withTx` (BEGIN…ROLLBACK); as migrations do Mural entram dentro da txn pelo harness (mig-txn), nada vai ao banco de verdade.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicaMural, chama, semeiaMural, sucesso, type CenaMural } from "./mural-helpers";
import { aplica980 } from "./mural-ajustes-helpers";
import { carregarColecoesParaData, dataDoLancamento, dataDoLancamentoPorId, dataNaTroca, type ClienteDatas } from "@/lib/data-do-lancamento";
import { montarEntradaMural, type BrutoMural, type LinhaSubcolecaoMural } from "@/lib/mural/consulta";
import { dataDoLancamento as dataDaLegenda, organizarMural } from "@/lib/mural/organizar";
import type { MuralCard } from "@/lib/mural/tipos";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const SECAO = "criacao_planejamento:aprovar_troca_lancamento";
const APROVA = "0b0b0b0b-0000-4000-8000-000000940007";

/** O `ClienteDatas` do helper em cima da conexão do teste (o PostgREST devolve as colunas `date` como texto `AAAA-MM-DD`: aqui o `to_char` faz o mesmo). */
function clientePg(c: Client): ClienteDatas {
  const DATAS = new Set(["data", "data_lancamento"]);
  let fila: Promise<unknown> = Promise.resolve(); // o helper pede as 3 tabelas ao mesmo tempo; a conexão do teste é uma só: uma consulta por vez
  return {
    from: (t) => ({
      select: (cols) => ({
        in: (col, vals) => {
          const sel = cols.split(",").map((k) => k.trim()).map((k) => (DATAS.has(k) ? `to_char(${k}, 'YYYY-MM-DD') AS ${k}` : k)).join(", ");
          const r = fila.then(() => c.query(`SELECT ${sel} FROM public.${t} WHERE ${col} = ANY($1::uuid[])`, [vals]));
          fila = r.catch(() => undefined);
          return r.then((x) => ({ data: x.rows as unknown[], error: null }));
        },
      }),
    }),
  };
}

type Cena = { pv: string; orc: string; subs: Record<string, string>; subDeFora: string };

/** Coleção Poder de Venda (A, B, C, D) e Orçamento (X, Y) com todos os casos de data: própria, da subcoleção, ilegível, vazia, dia que não existe, linha sem subcoleção… */
async function semeiaDatas(c: Client): Promise<Cena> {
  return semJwt(c, async () => {
    const suf = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const pv = await id(`INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, $2, 'poder_venda') RETURNING id`, [T, `PARIDADE PV ${suf}`]);
    const orc = await id(`INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, $2, 'orcamento') RETURNING id`, [T, `PARIDADE ORC ${suf}`]);
    const outra = await id(`INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, $2, 'poder_venda') RETURNING id`, [T, `PARIDADE OUTRA ${suf}`]);
    const sub = (col: string, nome: string, datas: string, data: string | null) =>
      id(`INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem, semanas, datas_semanas, data_lancamento) VALUES ($1, $2, $3, 0, '{1,2,3,4,5}', $4::jsonb, $5) RETURNING id`, [T, col, nome, datas, data]);
    const subs: Record<string, string> = {
      A: await sub(pv, "A", '{"1": "2027-02-18", "2": "2027-03-04", "3": "  2027-03-18 ", "4": "abc", "5": ""}', "2027-02-01"),
      B: await sub(pv, "B", "{}", "2027-05-05"),
      C: await sub(pv, "C", '{"1": "2027-02-31"}', "2027-06-06"),
      D: await sub(pv, "D", "{}", null),
      X: await sub(orc, "X", "{}", "2027-09-09"),
      Y: await sub(orc, "Y", "{}", null),
    };
    const subDeFora = await sub(outra, "F", '{"1": "2027-11-11"}', "2027-11-01");
    const linha = (sem: string, subId: string | null, data: string | null) =>
      c.query(`INSERT INTO public.colecao_semanas (tenant_id, colecao_id, semana, qtd_planejada, subcolecao_id, data) VALUES ($1, $2, $3, 1, $4, $5)`, [T, orc, sem, subId, data]);
    await linha("1", null, "2027-04-01");
    await linha("1", subs.X, "2027-04-15");
    await linha("2", subs.X, null);
    await linha("2", null, "2027-05-01");
    await linha("3", null, null);
    await linha("3", subs.Y, "2027-06-10");
    return { pv, orc, subs, subDeFora };
  });
}

const sqlData = async (c: Client, col: string | null, sub: string | null, semana: string | null): Promise<string | null> =>
  (await um<{ d: string | null }>(c, `SELECT to_char(public._mural_data_lancamento($1::uuid, $2::uuid, $3::text), 'YYYY-MM-DD') AS d`, [col, sub, semana])).d;

describe.skipIf(!RODA)("data do lançamento (banco × tela): o helper dá a MESMA data que `_mural_data_lancamento`", () => {
  it("toda combinação coleção × subcoleção × lançamento (Poder de Venda, Orçamento, subcoleção de fora, coleção que não existe)", async () => {
    await withTx(async (c) => {
      await aplicaMural(c, "940000");
      const k = await semeiaDatas(c);
      const colecoes = await carregarColecoesParaData(clientePg(c), [k.pv, k.orc]);
      const semanas = ["1", "2", "3", "4", "5", "9", " 1 ", "", "  ", null];
      const colecaoIds = [k.pv, k.orc, "00000000-0000-4000-8000-0000000000ff", null];
      const subIds = [...Object.values(k.subs), k.subDeFora, "00000000-0000-4000-8000-0000000000fe", null];
      let comparados = 0;
      let comData = 0;
      for (const col of colecaoIds) {
        for (const sub of subIds) {
          for (const sem of semanas) {
            const esperado = await sqlData(c, col, sub, sem);
            const doHelper = dataDoLancamentoPorId(col ? colecoes.get(col) : null, sub, sem);
            expect(doHelper, `col=${col} sub=${sub} semana=${JSON.stringify(sem)}`).toBe(esperado);
            comparados++;
            if (esperado) comData++;
          }
        }
      }
      expect(comparados).toBe(colecaoIds.length * subIds.length * semanas.length);
      expect(comData).toBeGreaterThan(20); // a matriz não é só "sem data": os ramos com data foram exercitados
    });
  });

  it("pelo NOME da subcoleção (o que o card guarda) dá o mesmo que pelo id", async () => {
    await withTx(async (c) => {
      await aplicaMural(c, "940000");
      const k = await semeiaDatas(c);
      const colecoes = await carregarColecoesParaData(clientePg(c), [k.pv, k.orc]);
      for (const [nome, subId] of Object.entries(k.subs)) {
        const col = ["X", "Y"].includes(nome) ? k.orc : k.pv;
        for (const sem of ["1", "2", "3", "9"]) {
          expect(dataDoLancamento(colecoes.get(col), nome, sem), `${nome}/${sem}`).toBe(await sqlData(c, col, subId, sem));
        }
      }
      expect(dataDoLancamento(colecoes.get(k.pv), "Nome que não existe", "1")).toBe(await sqlData(c, k.pv, null, "1"));
    });
  });
});

describe.skipIf(!RODA)("data do lançamento (banco × legenda do Mural): o bloco do quadro mostra a MESMA data que `_mural_data_lancamento`", () => {
  const NAO_CADASTRADA = "Nome de subcoleção que a coleção não tem";
  const card = (colecaoId: string, subcolecao: string | null, semana: string): MuralCard => ({
    id: `card-${subcolecao ?? "sem"}-${semana}`, nome: "Peça", ref: null, origem: "interno", versao: 1, colecaoChave: `id:${colecaoId}`, subcolecao, semana, artigoTecido1: null,
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: null, dataLancamentoReal: null, dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null,
    statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: {}, fotosReferencia: [],
  });

  it("toda combinação coleção × subcoleção (ou sem subcoleção) × lançamento, lida do banco e montada como o quadro monta", async () => {
    await withTx(async (c) => {
      await aplicaMural(c, "940000");
      const k = await semeiaDatas(c);
      // as linhas como o PostgREST as devolve ao Mural (`buscarMural`): datas `AAAA-MM-DD`, o embed `colecao_semanas` dentro da subcoleção e as linhas sem subcoleção à parte
      const ids = [k.pv, k.orc];
      const colecoes = (await c.query(`SELECT id, nome, tipo FROM public.colecoes WHERE id = ANY($1::uuid[])`, [[...ids, ...(await c.query(`SELECT colecao_id AS id FROM public.colecao_subcolecoes WHERE id = $1`, [k.subDeFora])).rows.map((r) => r.id)]])).rows;
      const semanasDb = (await c.query(`SELECT colecao_id, subcolecao_id, semana, to_char(data, 'YYYY-MM-DD') AS data FROM public.colecao_semanas WHERE colecao_id = ANY($1::uuid[])`, [colecoes.map((x) => x.id)])).rows;
      const subs = (await c.query(
        `SELECT id, colecao_id, nome, ordem, semanas, datas_semanas, to_char(data_lancamento, 'YYYY-MM-DD') AS data_lancamento FROM public.colecao_subcolecoes WHERE colecao_id = ANY($1::uuid[])`,
        [colecoes.map((x) => x.id)])).rows as Omit<LinhaSubcolecaoMural, "colecao_semanas">[];
      const bruto = {
        colecoes, textos: [], semanasSoltas: semanasDb.filter((w) => w.subcolecao_id === null), modelos: [], artigos: [], lancamentos: [], pedidos: [], resultados: [], vagas: [], adesivos: [], referencias: [], arranjos: [], aparencias: [],
        subcolecoes: subs.map((s) => ({ ...s, colecao_semanas: semanasDb.filter((w) => w.subcolecao_id === s.id).map((w) => ({ semana: w.semana, data: w.data })) })),
      } as unknown as BrutoMural;
      const entrada = montarEntradaMural(bruto, false);
      const semanas = ["1", "2", "3", "4", "5", "9"];
      let comparados = 0;
      let comData = 0;
      for (const col of colecoes.map((x) => x.id as string)) {
        // as subcoleções da coleção, "sem subcoleção" (null) e um NOME que a coleção não tem (a peça guarda o nome; sem cadastro o destino não tem id de subcoleção)
        for (const subId of [...subs.filter((s) => s.colecao_id === col).map((s) => s.id), null, NAO_CADASTRADA]) {
          const sub = subId && subId !== NAO_CADASTRADA ? entrada.subcolecoes.find((s) => s.id === subId)! : null;
          for (const sem of semanas) {
            const esperado = await sqlData(c, col, subId === NAO_CADASTRADA ? null : subId, sem);
            const faixas = organizarMural({ ...entrada, cards: [card(col, subId === NAO_CADASTRADA ? NAO_CADASTRADA : sub?.nome ?? null, sem)] });
            const painel = faixas.find((f) => f.colecaoId === col)!.paineis.find((p) => (subId === NAO_CADASTRADA ? p.tipo === "nao_cadastrada" : subId ? p.subcolecaoId === subId : p.tipo === "sem_subcolecao"))!;
            const onde = `col=${col} sub=${subId} semana=${sem}`;
            expect(painel.blocos.find((b) => b.semana === sem)!.data, `bloco: ${onde}`).toBe(esperado);
            if (subId !== NAO_CADASTRADA) expect(dataDaLegenda(sub, sem, entrada.colecoes.find((x) => x.id === col)), `função: ${onde}`).toBe(esperado);
            comparados++;
            if (esperado) comData++;
          }
        }
      }
      expect(comparados).toBe((subs.length + 2 * colecoes.length) * semanas.length);
      expect(comData).toBeGreaterThan(12);
    });
  });
});

describe.skipIf(!RODA)("data do lançamento (banco × tela): a aprovação do Mural grava a mesma data que a regra da tela", () => {
  type K = CenaMural & { aprova: string };
  async function cena(fn: (c: Client, k: K) => Promise<void>): Promise<void> {
    await withTx(async (c) => {
      await aplicaMural(c, "970000");
      await aplica980(c);
      const k = await semeiaMural(c);
      await semJwt(c, async () => {
        await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [APROVA, `${APROVA}@teste`]);
        await c.query(
          `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'Mural aprova', 'user')
           ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome, papel_id = NULL`,
          [APROVA, T, `${APROVA}@teste`],
        );
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [APROVA]);
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [APROVA, T, SECAO]);
        await c.query(`UPDATE public.modelos SET subcolecao = 'A', semana = '1', data_lancamento = '2027-02-18' WHERE id = $1`, [k.card]);
      });
      await fn(c, { ...k, aprova: APROVA });
    });
  }
  const trocaPeloMural = async (c: Client, k: K, o: { colecao: string; sub: string | null; semana: string | null }): Promise<{ data: string | null; aviso: string | null }> => {
    const id = sucesso<string>(await chama(c, k.editor, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id`, [k.card, o.colecao, o.sub, o.semana, "teste de paridade"]));
    const r = sucesso<{ status: string; aviso: string | null }>(await chama(c, k.aprova, `SELECT public.mural_decidir_troca($1::uuid,$2::boolean,$3::text) AS r`, [id, true, null]));
    const card = await um<{ d: string | null }>(c, `SELECT to_char(data_lancamento, 'YYYY-MM-DD') AS d FROM public.modelos WHERE id = $1`, [k.card]);
    return { data: card.d, aviso: r.aviso };
  };
  /** O que a tela decidiria para o mesmo destino, com o card em (A, lançamento 1, 2027-02-18). */
  const daTela = async (c: Client, col: string, subNome: string | null, semana: string | null) => {
    const colecoes = await carregarColecoesParaData(clientePg(c), [col]);
    return dataNaTroca({ semanaNova: semana, dataDoNovo: dataDoLancamento(colecoes.get(col), subNome, semana), dataAtual: "2027-02-18" });
  };

  it("lançamento COM data (própria ou da subcoleção): o card fica com a data do lançamento novo", async () => {
    await cena(async (c, k) => {
      const doMural = await trocaPeloMural(c, k, { colecao: k.colecao, sub: k.subB, semana: "2" });
      const tela = await daTela(c, k.colecao, "B", "2");
      expect(doMural).toEqual({ data: "2027-05-05", aviso: null });
      expect(tela).toEqual({ data: doMural.data, aviso: null });
    });
  });

  it("lançamento SEM data: o card fica com a que tinha, o Mural avisa `sem_data_no_destino` e a tela decide o mesmo", async () => {
    await cena(async (c, k) => {
      const doMural = await trocaPeloMural(c, k, { colecao: k.colecaoOutra, sub: k.subOutra, semana: "1" });
      const tela = await daTela(c, k.colecaoOutra, "X", "1");
      expect(doMural).toEqual({ data: "2027-02-18", aviso: "sem_data_no_destino" });
      expect(tela).toEqual({ data: doMural.data, aviso: doMural.aviso });
    });
  });

  it("\"Sem lançamento\": o card fica sem data (e a tela decide o mesmo)", async () => {
    await cena(async (c, k) => {
      const doMural = await trocaPeloMural(c, k, { colecao: k.colecao, sub: k.subA, semana: null });
      const tela = await daTela(c, k.colecao, "A", null);
      expect(doMural).toEqual({ data: null, aviso: null });
      expect(tela).toEqual({ data: null, aviso: null });
    });
  });
});
