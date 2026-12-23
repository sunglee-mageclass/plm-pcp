// MURAL em Estilo & Engenharia (Parte 2, Tarefa 8, BANCO) — migration 20261231940000_mural_vagas (+ _down e _down_drop em supabase/rollback/).
// A tabela `mural_vagas` (a vaga que a pessoa abre no Mural: "Novidade" = vai virar card; "Repeticao" = vai virar uma versao 2 de um card que ja existe) e as 5 RPCs:
//   mural_criar_vaga · mural_excluir_vaga · mural_vagas_plano (as vagas do Plan. Tecido que a vaga pode ocupar) · mural_vaga_virar_card · mural_vaga_concluir (+ o auxiliar `_mural_data_lancamento` e os 4 `_core`).
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); a migration entra DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i): a copia NAO a recebe de forma permanente.
// Usuario COMUM (so o `admin` e tenant_admin) onde o plano pede. Erros P0001 ASCII `prefixo: detalhe`; a corrida (2 conexoes) fica em mural-vagas-corrida.test.ts.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, MARCA_NEUTRO, aplicaMural, voltaMuralSePreciso, muralViva, semeiaMural, semeiaVagaPlano, chama, erro, sucesso, type CenaMural, type Res } from "./mural-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const A = MURAL_ARQ["940000"];

const SIG = {
  criar: "public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)",
  excluir: "public.mural_excluir_vaga(uuid)",
  plano: "public.mural_vagas_plano(uuid,uuid)",
  virar: "public.mural_vaga_virar_card(uuid,uuid)",
  concluir: "public.mural_vaga_concluir(uuid,uuid)",
} as const;
const CORES = {
  data: "public._mural_data_lancamento(uuid,uuid,text)",
  criar: "public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)",
  excluir: "public._mural_excluir_vaga_core(uuid)",
  plano: "public._mural_vagas_plano_core(uuid,uuid)",
  virar: "public._mural_vaga_virar_card_core(uuid,uuid)",
  concluir: "public._mural_vaga_concluir_core(uuid,uuid)",
} as const;

/** Cada caso: txn nova, a migration viva NESTA txn e a cena semeada. */
async function cena(fn: (c: Client, k: CenaMural) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c, "940000");
    await voltaMuralSePreciso(c, "992000"); // a 992000 (permissao propria) so e testada em mural-permissao*; aqui sai da txn (ela e a ultima da LIFO: com ela viva, a ida e o `_down` antigos recusam). No-op se nao esta viva
    const k = await semeiaMural(c);
    await fn(c, k);
  });
}

type CriarArgs = { colecao?: string; sub?: string | null; semana?: string | null; grupo?: string; artigo?: string | null; nome?: string | null };
const criar = (c: Client, user: string | null, k: CenaMural, o: CriarArgs = {}): Promise<Res> =>
  chama(c, user, `SELECT public.mural_criar_vaga($1::uuid,$2::uuid,$3::text,$4::text,$5::uuid,$6::text) AS id`, [
    o.colecao ?? k.colecao,
    o.sub === undefined ? k.subA : o.sub,
    o.semana === undefined ? "2" : o.semana,
    o.grupo ?? "novidade",
    o.artigo === undefined ? k.artigo : o.artigo,
    o.nome === undefined ? null : o.nome,
  ]);
/** Cria a vaga como `user` e devolve o id (lanca se falhar). */
async function vaga(c: Client, user: string, k: CenaMural, o: CriarArgs = {}): Promise<string> {
  return sucesso<string>(await criar(c, user, k, o));
}
const excluir = (c: Client, user: string | null, id: string): Promise<Res> => chama(c, user, `SELECT public.mural_excluir_vaga($1::uuid)`, [id]);
const plano = (c: Client, user: string | null, colecao: string, artigo: string): Promise<Res> =>
  chama(c, user, `SELECT public.mural_vagas_plano($1::uuid,$2::uuid) AS j`, [colecao, artigo], false);
const virar = (c: Client, user: string | null, id: string, slot: string | null = null): Promise<Res> =>
  chama(c, user, `SELECT public.mural_vaga_virar_card($1::uuid,$2::uuid) AS id`, [id, slot]);
const concluir = (c: Client, user: string | null, id: string, modelo: string): Promise<Res> =>
  chama(c, user, `SELECT public.mural_vaga_concluir($1::uuid,$2::uuid)`, [id, modelo]);

const nVagas = async (c: Client, filtro = "true", p: unknown[] = []): Promise<number> =>
  (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.mural_vagas WHERE ${filtro}`, p)).n;
const dia = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;
/** Desliga um modulo da Loja Teste NESTA txn (sem JWT: com JWT so o super admin muda `modules`). */
const modulo = (c: Client, chave: string, ligado: boolean) =>
  semJwt(c, () => c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, $3::boolean) WHERE tenant_id = $1`, [T, chave, ligado]));
const msgDe = (r: Res): string => erro(r).msg;

type CardDupOpts = {
  colecao?: string;
  versao?: number;
  origem?: "interno" | "revenda";
  /** card de origem (modelo_base_id); `null` = nasceu do zero */
  base?: string | null;
  semana?: string | null;
  /** NOME da subcolecao gravado no card */
  sub?: string | null;
  /** criado ANTES da vaga */
  antigo?: boolean;
};
/**
 * Um card como o que o Duplicar cria no lugar da vaga: interno, versao 2, filho de `k.card` (modelo_base_id), na colecao, semana "2" e subcolecao "A" que o `criar()` usa por padrao, criado AGORA.
 * `o` troca UM campo por vez para provar cada recusa. `antigo`: o `now()` da txn de teste e o mesmo para tudo (a vaga e este card), entao so retrocedendo o `created_at` ele fica ANTERIOR a vaga.
 */
async function cardDuplicado(c: Client, k: CenaMural, o: CardDupOpts = {}): Promise<string> {
  return semJwt(c, async () => {
    const r = await um<{ id: string }>(
      c,
      `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao, modelo_base_id, semana, subcolecao, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $9::boolean THEN now() - interval '1 day' ELSE now() END) RETURNING id`,
      [
        T, `MURAL dup ${randomUUID()}`, o.origem ?? "interno", o.colecao ?? k.colecao, o.versao ?? 2,
        o.base === undefined ? k.card : o.base, o.semana === undefined ? "2" : o.semana, o.sub === undefined ? "A" : o.sub, o.antigo ?? false,
      ],
    );
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [r.id]);
    return r.id;
  });
}

describe.skipIf(!RODA)("Mural (banco): vagas — criar", () => {
  it("o editor cria a vaga: grava loja, autor, nome do autor e os campos pedidos", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { semana: "2", nome: "Vestido X" });
      const v = await um(c, `SELECT * FROM public.mural_vagas WHERE id = $1`, [id]);
      expect(v).toMatchObject({
        tenant_id: T, colecao_id: k.colecao, subcolecao_id: k.subA, semana: "2", grupo: "novidade", artigo_id: k.artigo,
        nome_provisorio: "Vestido X", criado_por: k.editor, criado_por_nome: "Mural editor",
      });
      expect(v.criado_em).toBeTruthy();
    });
  });

  it("a Repeticao tambem se cria; semana vazia vira NULL; sem subcolecao vale", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { grupo: "repeticao", semana: "  ", sub: null });
      expect(await um(c, `SELECT grupo, semana, subcolecao_id FROM public.mural_vagas WHERE id = $1`, [id])).toMatchObject({ grupo: "repeticao", semana: null, subcolecao_id: null });
    });
  });

  it("o admin da loja tambem cria (e quem cria fica registrado)", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.admin, k);
      expect((await um(c, `SELECT criado_por FROM public.mural_vagas WHERE id = $1`, [id])).criado_por).toBe(k.admin);
    });
  });

  it("o leitor (so VER o Planejamento) recebe 42501 sem_permissao_pagina e nada e gravado", async () => {
    await cena(async (c, k) => {
      const e = erro(await criar(c, k.leitor, k));
      expect(e.code).toBe("42501");
      expect(e.msg).toContain("sem_permissao_pagina");
      expect(await nVagas(c, "colecao_id = $1", [k.colecao])).toBe(0);
    });
  });

  it("sem login = 42501 Nao autenticado", async () => {
    await cena(async (c, k) => {
      const e = erro(await criar(c, null, k));
      expect(e.code).toBe("42501");
      expect(e.msg).toContain("Nao autenticado");
    });
  });

  it("modulo Criacao desligado = 42501 modulo_desligado: criacao (antes da checagem de pagina)", async () => {
    await cena(async (c, k) => {
      await modulo(c, "criacao", false);
      for (const u of [k.editor, k.leitor]) {
        const e = erro(await criar(c, u, k));
        expect(e.code).toBe("42501");
        expect(e.msg).toContain("modulo_desligado: criacao");
      }
      expect(await nVagas(c, "colecao_id = $1", [k.colecao])).toBe(0);
    });
  });

  it("NAO exige o modulo OTB (so o Plan. Tecido, na lista do plano, depende dele)", async () => {
    await cena(async (c, k) => {
      await modulo(c, "otb", false);
      expect(sucesso(await criar(c, k.editor, k))).toBeTruthy();
    });
  });

  it.each([
    ["grupo desconhecido", { grupo: "outro" }, "mural_vaga_invalida: grupo"],
    ["grupo vazio", { grupo: "" }, "mural_vaga_invalida: grupo"],
    ["artigo nulo (obrigatorio)", { artigo: null }, "mural_vaga_invalida: artigo"],
    ["semana que nao e numero", { semana: "abc" }, "mural_vaga_invalida: semana"],
    ["semana com zero a esquerda", { semana: "02" }, "mural_vaga_invalida: semana"],
    ["nome provisorio com mais de 200 letras", { nome: "x".repeat(201) }, "mural_vaga_invalida: nome"],
  ] as const)("recusa P0001 — %s", async (_n, over, msg) => {
    await cena(async (c, k) => {
      const e = erro(await criar(c, k.editor, k, over as CriarArgs));
      expect(e.code).toBe("P0001");
      expect(e.msg).toBe(msg);
      expect(await nVagas(c, "colecao_id = $1", [k.colecao])).toBe(0);
    });
  });

  it("recusa colecao inexistente, colecao de OUTRA loja, subcolecao de OUTRA colecao e tecido de OUTRA loja (sem dizer qual existe)", async () => {
    await cena(async (c, k) => {
      const inexistente = "0b0b0b0b-0000-4000-8000-0000009499ff";
      for (const [over, msg] of [
        [{ colecao: inexistente }, "mural_vaga_invalida: colecao"],
        [{ colecao: k.colecaoOutraLoja, sub: null }, "mural_vaga_invalida: colecao"],
        [{ sub: k.subOutra }, "mural_vaga_invalida: subcolecao"],
        [{ sub: inexistente }, "mural_vaga_invalida: subcolecao"],
        [{ artigo: k.artigoOutraLoja }, "mural_vaga_invalida: artigo"],
        [{ artigo: inexistente }, "mural_vaga_invalida: artigo"],
      ] as const) {
        const e = erro(await criar(c, k.editor, k, over as CriarArgs));
        expect(e.code, JSON.stringify(over)).toBe("P0001");
        expect(e.msg, JSON.stringify(over)).toBe(msg);
      }
      expect(await nVagas(c, "tenant_id = $1", [T])).toBe(0);
    });
  });

  it("a pessoa de OUTRA loja nao cria vaga na colecao desta loja", async () => {
    await cena(async (c, k) => {
      const e = erro(await criar(c, k.outraLoja, k));
      expect(e.code).toBe("P0001");
      expect(e.msg).toBe("mural_vaga_invalida: colecao");
      expect(await nVagas(c, "colecao_id = $1", [k.colecao])).toBe(0);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): vagas — leitura (RLS) e escrita so pelas RPCs", () => {
  it("a loja le as proprias vagas; a OUTRA loja nao ve nenhuma; o leitor da loja ve", async () => {
    await cena(async (c, k) => {
      await vaga(c, k.editor, k);
      const le = (u: string) => chama(c, u, `SELECT count(*)::int AS n FROM public.mural_vagas WHERE colecao_id = $1`, [k.colecao], false);
      expect(sucesso(await le(k.editor))).toBe(1);
      expect(sucesso(await le(k.leitor))).toBe(1);
      expect(sucesso(await le(k.outraLoja))).toBe(0);
    });
  });

  it("INSERT/UPDATE/DELETE direto como authenticated = 42501 (a escrita e so pelas RPCs); anon nem le", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      for (const sql of [
        `INSERT INTO public.mural_vagas (tenant_id, colecao_id, grupo) VALUES ('${T}', '${k.colecao}', 'novidade')`,
        `UPDATE public.mural_vagas SET semana = '9' WHERE id = '${id}'`,
        `DELETE FROM public.mural_vagas WHERE id = '${id}'`,
        `TRUNCATE public.mural_vagas`,
      ]) {
        expect(erro(await chama(c, k.admin, sql)).code, sql).toBe("42501");
      }
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
      await c.query("SAVEPOINT anon_le");
      await c.query("SET LOCAL ROLE anon");
      let anonErro = "";
      try {
        await c.query(`SELECT 1 FROM public.mural_vagas LIMIT 1`);
      } catch (e) {
        anonErro = String((e as { code?: string }).code);
      }
      await c.query("ROLLBACK TO SAVEPOINT anon_le");
      await c.query("RESET ROLE");
      expect(anonErro).toBe("42501");
    });
  });

  it("apagar a SUBCOLECAO deixa a vaga viva sem subcolecao; apagar a COLECAO leva as vagas junto", async () => {
    await cena(async (c, k) => {
      const v1 = await vaga(c, k.editor, k, { sub: k.subB });
      const colTemp = await semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, 'MURAL TEMP', 'poder_venda') RETURNING id`, [T])).id);
      const v2 = await vaga(c, k.editor, k, { colecao: colTemp, sub: null });
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.colecao_subcolecoes WHERE id = $1`, [k.subB]);
        await c.query(`DELETE FROM public.colecoes WHERE id = $1`, [colTemp]);
      });
      expect(await um(c, `SELECT subcolecao_id FROM public.mural_vagas WHERE id = $1`, [v1])).toMatchObject({ subcolecao_id: null });
      expect(await nVagas(c, "id = $1", [v2])).toBe(0);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): vagas — excluir", () => {
  it("o autor exclui a propria vaga", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      expect((await excluir(c, k.editor, id)).ok).toBe(true);
      expect(await nVagas(c, "id = $1", [id])).toBe(0);
    });
  });

  it("o admin da loja exclui a vaga de outra pessoa", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      expect((await excluir(c, k.admin, id)).ok).toBe(true);
      expect(await nVagas(c, "id = $1", [id])).toBe(0);
    });
  });

  it("OUTRO editor (nao admin) = 42501 mural_sem_permissao_autor e a vaga fica", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      const e = erro(await excluir(c, k.editor2, id));
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("mural_sem_permissao_autor");
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
    });
  });

  it("o leitor recebe sem_permissao_pagina; vaga inexistente e vaga de OUTRA loja = o MESMO P0002 nao_encontrado: mural_vaga", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      expect(msgDe(await excluir(c, k.leitor, id))).toContain("sem_permissao_pagina");
      const naoAchou = erro(await excluir(c, k.editor, "0b0b0b0b-0000-4000-8000-0000009499ff"));
      expect(naoAchou).toEqual({ code: "P0002", msg: "nao_encontrado: mural_vaga" });
      const outra = erro(await excluir(c, k.outraLoja, id));
      expect(outra).toEqual({ code: "P0002", msg: "nao_encontrado: mural_vaga" });
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
    });
  });

  it("sem login = 42501; modulo Criacao desligado = modulo_desligado", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      expect(erro(await excluir(c, null, id)).msg).toContain("Nao autenticado");
      await modulo(c, "criacao", false);
      expect(erro(await excluir(c, k.editor, id)).msg).toContain("modulo_desligado: criacao");
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): _mural_data_lancamento", () => {
  it("Poder de Venda: a data do lancamento (datas_semanas) > a data da subcoleção; sem semana = NULL", async () => {
    await cena(async (c, k) => {
      const d = async (col: string, sub: string | null, sem: string | null) =>
        (await um<{ d: string | null }>(c, `SELECT ${dia("public._mural_data_lancamento($1::uuid,$2::uuid,$3::text)")} AS d`, [col, sub, sem])).d;
      expect(await d(k.colecao, k.subA, "1")).toBe("2027-02-18");
      expect(await d(k.colecao, k.subA, "2")).toBe("2027-03-04");
      expect(await d(k.colecao, k.subA, "9")).toBe("2027-02-01"); // lancamento sem data propria: a da subcolecao
      expect(await d(k.colecao, k.subB, "1")).toBe("2027-05-05"); // subcolecao sem datas_semanas
      expect(await d(k.colecao, k.subA, null)).toBeNull();
      expect(await d(k.colecao, k.subA, "")).toBeNull();
      expect(await d(k.colecao, null, "1")).toBeNull(); // PV sem subcolecao: nao ha de onde tirar
    });
  });

  it("Orcamento: colecao_semanas.data da colecao/semana (com ou sem subcolecao)", async () => {
    await cena(async (c, k) => {
      const d = async (col: string, sub: string | null, sem: string | null) =>
        (await um<{ d: string | null }>(c, `SELECT ${dia("public._mural_data_lancamento($1::uuid,$2::uuid,$3::text)")} AS d`, [col, sub, sem])).d;
      expect(await d(k.colecaoOrc, null, "1")).toBe("2027-04-01");
      expect(await d(k.colecaoOrc, null, "2")).toBeNull();
      expect(await d(k.colecaoOrc, null, null)).toBeNull();
      // linha propria da subcolecao ganha da linha sem subcolecao
      await semJwt(c, async () => {
        await c.query(`INSERT INTO public.colecao_semanas (tenant_id, colecao_id, semana, qtd_planejada, subcolecao_id, data) VALUES ($1, $2, '1', 5, $3, '2027-04-15')`, [T, k.colecaoOrc, k.subA]);
      });
      expect(await d(k.colecaoOrc, k.subA, "1")).toBe("2027-04-15");
      expect(await d(k.colecaoOrc, k.subB, "1")).toBe("2027-04-01");
    });
  });

  it("data de lancamento que nao e data valida nao derruba a conta (vira NULL)", async () => {
    await cena(async (c, k) => {
      await semJwt(c, async () => {
        await c.query(`UPDATE public.colecao_subcolecoes SET data_lancamento = NULL, datas_semanas = '{"1": "amanha"}'::jsonb WHERE id = $1`, [k.subB]);
      });
      const r = await um<{ d: string | null }>(c, `SELECT ${dia("public._mural_data_lancamento($1::uuid,$2::uuid,'1')")} AS d`, [k.colecao, k.subB]);
      expect(r.d).toBeNull();
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): vagas — virar card (Novidade)", () => {
  it("o card nasce na colecao/subcolecao/semana da vaga, versao 1, interno, com a data do lancamento e o Tecido 1; a vaga some", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { semana: "2", nome: "Vestido Mural" });
      const card = sucesso<string>(await virar(c, k.editor, id));
      const m = await um(
        c,
        `SELECT nome, colecao_id, subcolecao, semana, versao, origem, status_planejamento, ${dia("data_lancamento")} AS data FROM public.modelos WHERE id = $1`,
        [card],
      );
      expect(m).toMatchObject({ nome: "Vestido Mural", colecao_id: k.colecao, subcolecao: "A", semana: "2", versao: 1, origem: "interno", status_planejamento: "em_planejamento", data: "2027-03-04" });
      const tec = (await c.query(`SELECT tipo, numero, artigo_id FROM public.modelo_tecidos WHERE modelo_id = $1`, [card])).rows;
      expect(tec).toEqual([{ tipo: "tecido", numero: 1, artigo_id: k.artigo }]);
      expect(await nVagas(c, "id = $1", [id])).toBe(0);
    });
  });

  it("sem nome provisorio o card se chama 'Novo — <tecido>'", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      const card = sucesso<string>(await virar(c, k.editor, id));
      const nome = (await um<{ nome: string }>(c, `SELECT nome FROM public.modelos WHERE id = $1`, [card])).nome;
      const tecido = (await um<{ nome: string }>(c, `SELECT nome FROM public.artigos WHERE id = $1`, [k.artigo])).nome;
      expect(nome).toBe(`Novo — ${tecido}`);
    });
  });

  it("subcolecao sem data propria do lancamento usa a data da subcolecao; sem semana o card fica sem data", async () => {
    await cena(async (c, k) => {
      const a = sucesso<string>(await virar(c, k.editor, await vaga(c, k.editor, k, { sub: k.subB, semana: "1" })));
      expect((await um(c, `SELECT ${dia("data_lancamento")} AS d, semana FROM public.modelos WHERE id = $1`, [a]))).toMatchObject({ d: "2027-05-05", semana: "1" });
      const b = sucesso<string>(await virar(c, k.editor, await vaga(c, k.editor, k, { semana: null })));
      expect((await um(c, `SELECT data_lancamento, semana FROM public.modelos WHERE id = $1`, [b]))).toMatchObject({ data_lancamento: null, semana: null });
    });
  });

  it("colecao de Orcamento sem subcolecao: o card pega a data de colecao_semanas e fica sem subcolecao", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { colecao: k.colecaoOrc, sub: null, semana: "1" });
      const card = sucesso<string>(await virar(c, k.editor, id));
      expect(await um(c, `SELECT colecao_id, subcolecao, semana, ${dia("data_lancamento")} AS d FROM public.modelos WHERE id = $1`, [card])).toMatchObject({
        colecao_id: k.colecaoOrc, subcolecao: null, semana: "1", d: "2027-04-01",
      });
    });
  });

  it("virar DUAS vezes a mesma vaga: a 2a recebe P0002 nao_encontrado: mural_vaga e existe 1 card so", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { nome: "Card unico" });
      expect((await virar(c, k.editor, id)).ok).toBe(true);
      expect(erro(await virar(c, k.editor, id))).toEqual({ code: "P0002", msg: "nao_encontrado: mural_vaga" });
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.modelos WHERE nome = 'Card unico' AND colecao_id = $1`, [k.colecao])).n).toBe(1);
    });
  });

  it("Repeticao nao vira card: P0001 mural_vaga_invalida: repeticao e a vaga fica", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { grupo: "repeticao" });
      expect(erro(await virar(c, k.editor, id))).toEqual({ code: "P0001", msg: "mural_vaga_invalida: repeticao" });
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
    });
  });

  it("o leitor (sem_permissao_pagina), sem login e vaga de OUTRA loja (P0002) nao viram card", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      expect(msgDe(await virar(c, k.leitor, id))).toContain("sem_permissao_pagina");
      expect(msgDe(await virar(c, null, id))).toContain("Nao autenticado");
      expect(erro(await virar(c, k.outraLoja, id))).toEqual({ code: "P0002", msg: "nao_encontrado: mural_vaga" });
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.modelos WHERE tenant_id = $1 AND nome LIKE 'Novo — %'`, [T])).n).toBe(0);
    });
  });

  it("vaga cujo tecido foi apagado nao vira card: P0001 mural_vaga_invalida: artigo (a vaga fica)", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.artigos WHERE id = $1`, [k.artigo]);
      });
      expect(await um(c, `SELECT artigo_id FROM public.mural_vagas WHERE id = $1`, [id])).toMatchObject({ artigo_id: null }); // ON DELETE SET NULL
      expect(erro(await virar(c, k.editor, id))).toEqual({ code: "P0001", msg: "mural_vaga_invalida: artigo" });
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
    });
  });

  it("auditoria: o card criado pela vaga deixa uma linha 'criou' (entidade Mural) com o autor", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      const card = sucesso<string>(await virar(c, k.editor, id));
      const rows = (await c.query(`SELECT verbo, entidade, tabela, descricao, user_id, modelo_id FROM public.audit_log WHERE registro_id = $1 AND entidade = 'Mural'`, [card])).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ verbo: "criou", tabela: "modelos", descricao: "Card criado pela vaga do Mural", user_id: k.editor, modelo_id: card });
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): vagas do Plan. Tecido (mural_vagas_plano) e ocupar uma delas", () => {
  const lista = async (c: Client, user: string | null, k: CenaMural, artigo = k.artigo, colecao = k.colecao): Promise<any[]> => sucesso<any[]>(await plano(c, user, colecao, artigo));

  it("lista so a vaga SIMPLES e livre: sem card, sem OC, sem distribuicao, sem cor sem variante, nao reprovada, do tecido e da colecao pedidos", async () => {
    await cena(async (c, k) => {
      const boa = await semeiaVagaPlano(c, k, { nome: "Vaga boa", indice: 0 });
      await semeiaVagaPlano(c, k, { nome: "com OC", comOc: true, indice: 1 });
      await semeiaVagaPlano(c, k, { nome: "com distribuicao", cores: [{ grade_total: 30, distribuicao: { loja1: 10 } }], indice: 2 });
      await semeiaVagaPlano(c, k, { nome: "cor sem variante", cores: [{ grade_total: 30 }, { grade_total: 10, semVariante: true }], indice: 3 });
      await semeiaVagaPlano(c, k, { nome: "com card", modelo: k.card, indice: 4 });
      await semeiaVagaPlano(c, k, { nome: "reprovada", status: "reprovado", indice: 5 });
      const outroArtigo = await semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'MURAL outro tecido', 'metro', 5) RETURNING id`, [T])).id);
      await semeiaVagaPlano(c, k, { nome: "outro tecido", artigo: outroArtigo, indice: 6 });
      await semeiaVagaPlano(c, k, { nome: "outra colecao", colecao: k.colecaoOutra, sub: k.subOutra, indice: 7 });
      const l = await lista(c, k.editor, k);
      expect(l).toEqual([{ slot_id: boa.slot, nome: "Vaga boa", subcolecao_id: k.subA, subcolecao_nome: "A", posicao: 1 }]);
      // a pergunta pelo outro tecido / outra colecao devolve so a vaga de la
      expect((await lista(c, k.editor, k, outroArtigo)).map((x) => x.nome)).toEqual(["outro tecido"]);
      expect((await lista(c, k.editor, k, k.artigo, k.colecaoOutra)).map((x) => x.nome)).toEqual(["outra colecao"]);
    });
  });

  it("D10: forro com 'atende a' escolhido a mao (ou Tecido 2 com ele) tira a vaga do plano da lista e o virar a RECUSA; a vaga sem isso segue valendo e ocupa", async () => {
    await cena(async (c, k) => {
      const livre = await semeiaVagaPlano(c, k, { nome: "forro automatico", forro: true, indice: 0 });
      const ligada = await semeiaVagaPlano(c, k, { nome: "forro ligado a mao", forro: true, indice: 1 });
      const tecido2 = await semeiaVagaPlano(c, k, { nome: "tecido 2 ligado a mao", indice: 2 });
      // a escolha feita a mao no Plan. Tecido: a cor do forro atende a 2a cor do Tecido 1 (lista dos ids das variantes de tecido do Tecido 1)
      const atendeT2 = [tecido2.vts[1]];
      await semJwt(c, async () => {
        await c.query(
          `UPDATE public.plan_tecido_variantes SET atende = $2::jsonb WHERE material_id = (SELECT id FROM public.plan_tecido_materiais WHERE slot_id = $1 AND tipo = 'forro')`,
          [ligada.slot, JSON.stringify([ligada.vts[1]])],
        );
        const m2 = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_materiais (tenant_id, slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem) VALUES ($1, $2, $3, 'tecido', 2, 1, 0, 1) RETURNING id`, [T, tecido2.slot, k.artigo])).id;
        await c.query(`INSERT INTO public.plan_tecido_variantes (tenant_id, material_id, variante_tecido_id, ordem, multiplicador, grade_total, atende) VALUES ($1, $2, $3, 1, 1, 0, $4::jsonb)`, [T, m2, tecido2.vts[0], JSON.stringify(atendeT2)]);
      });
      expect((await lista(c, k.editor, k)).map((x) => x.slot_id)).toEqual([livre.slot]);
      const id = await vaga(c, k.editor, k);
      for (const s of [ligada.slot, tecido2.slot]) expect(erro(await virar(c, k.editor, id, s)), s).toEqual({ code: "P0001", msg: "mural_plano_vaga_indisponivel" });
      // nada mudou: a vaga do Mural fica, a vaga do plano segue sem card e a escolha feita a mao continua la
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
      expect((await c.query(`SELECT modelo_id FROM public.plan_tecido_slots WHERE id = ANY($1::uuid[])`, [[ligada.slot, tecido2.slot]])).rows).toEqual([{ modelo_id: null }, { modelo_id: null }]);
      expect((await um(c, `SELECT pv.atende FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id WHERE pm.slot_id = $1 AND pm.tipo = 'tecido' AND pm.numero = 2`, [tecido2.slot])).atende).toEqual(atendeT2);
      // a vaga sem isso (forro automatico) continua valendo
      expect((await virar(c, k.editor, id, livre.slot)).ok).toBe(true);
      expect(await nVagas(c, "id = $1", [id])).toBe(0);
    });
  });

  it("vaga numa subcolecao sem nome aparece sem subcolecao; a ordem e a do plano (subcolecao, linha, posicao)", async () => {
    await cena(async (c, k) => {
      const a2 = await semeiaVagaPlano(c, k, { nome: "A segunda", indice: 1 });
      const a1 = await semeiaVagaPlano(c, k, { nome: "A primeira", indice: 0 });
      const b = await semeiaVagaPlano(c, k, { nome: "B", sub: k.subB, indice: 0 });
      const sem = await semeiaVagaPlano(c, k, { nome: "Sem sub", sub: null, indice: 0 });
      const l = await lista(c, k.editor, k);
      expect(l.map((x) => x.slot_id).sort()).toEqual([a1.slot, a2.slot, b.slot, sem.slot].sort());
      expect(l.find((x) => x.slot_id === sem.slot)).toMatchObject({ subcolecao_id: null, subcolecao_nome: null, posicao: 1 });
      const dentroA = l.filter((x) => x.subcolecao_id === k.subA).map((x) => [x.nome, x.posicao]);
      expect(dentroA).toEqual([["A primeira", 1], ["A segunda", 2]]);
    });
  });

  it("sem o modulo OTB, sem editar o Plan. Tecido, na OUTRA loja e sem permissao nenhuma = lista vazia (nunca erro)", async () => {
    await cena(async (c, k) => {
      await semeiaVagaPlano(c, k, { nome: "V" });
      expect((await lista(c, k.editor, k)).length).toBe(1);
      expect(await lista(c, k.semPlano, k)).toEqual([]);
      expect(await lista(c, k.leitor, k)).toEqual([]);
      expect(await lista(c, k.outraLoja, k)).toEqual([]);
      expect((await lista(c, k.admin, k)).length).toBe(1);
      await modulo(c, "otb", false);
      expect(await lista(c, k.editor, k)).toEqual([]);
    });
  });

  it("modulo Criacao desligado = 42501; sem login = 42501", async () => {
    await cena(async (c, k) => {
      expect(msgDe(await plano(c, null, k.colecao, k.artigo))).toContain("Nao autenticado");
      await modulo(c, "criacao", false);
      expect(msgDe(await plano(c, k.editor, k.colecao, k.artigo))).toContain("modulo_desligado: criacao");
    });
  });

  it("ocupar a vaga do plano: o card herda a vaga, as cores do plano NAO mudam e a vaga do Mural some", async () => {
    await cena(async (c, k) => {
      const v = await semeiaVagaPlano(c, k, { nome: "Vaga do plano", cores: [{ grade_total: 30 }, { grade_total: 20 }], preco: 199.9, forro: true });
      const coresDoPlano = async () =>
        (await c.query(
          `SELECT pv.variante_tecido_id, pv.grade_total FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id
            WHERE pm.slot_id = $1 AND pm.tipo = 'tecido' AND pm.numero = 1 ORDER BY pv.ordem`, [v.slot])).rows;
      const coresAntes = await coresDoPlano();
      expect(coresAntes.map((r) => r.grade_total)).toEqual([30, 20]);
      const id = await vaga(c, k.editor, k, { semana: "1", nome: "Mural ocupa" });
      const card = sucesso<string>(await virar(c, k.editor, id, v.slot));
      // o plano ficou como estava, e a vaga agora tem o card
      expect(await coresDoPlano()).toEqual(coresAntes);
      expect((await um(c, `SELECT modelo_id FROM public.plan_tecido_slots WHERE id = $1`, [v.slot])).modelo_id).toBe(card);
      // o card: do Mural (nome, semana, subcolecao, data) + do plano (preco, cores e totais, forro)
      expect(await um(c, `SELECT nome, semana, subcolecao, versao, origem, preco_venda::float AS preco, ${dia("data_lancamento")} AS d FROM public.modelos WHERE id = $1`, [card])).toMatchObject({
        nome: "Mural ocupa", semana: "1", subcolecao: "A", versao: 1, origem: "interno", preco: 199.9, d: "2027-02-18",
      });
      const tec = (await c.query(`SELECT tipo, numero FROM public.modelo_tecidos WHERE modelo_id = $1 ORDER BY tipo DESC, numero`, [card])).rows;
      expect(tec).toEqual([{ tipo: "tecido", numero: 1 }, { tipo: "forro", numero: 1 }]);
      const cores = (await c.query(
        `SELECT mtv.variante_tecido_id FROM public.modelo_tecido_variantes mtv JOIN public.modelo_tecidos mt ON mt.id = mtv.modelo_tecido_id
          WHERE mt.modelo_id = $1 AND mt.tipo = 'tecido' AND mt.numero = 1 ORDER BY mtv.ordem`, [card])).rows.map((r) => r.variante_tecido_id);
      expect(cores).toEqual(v.vts);
      const grade = (await c.query(`SELECT variante_numero, grade_total FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero`, [card])).rows;
      expect(grade.map((r) => r.grade_total)).toEqual([30, 20]);
      expect(await nVagas(c, "id = $1", [id])).toBe(0);
      // e a vaga do plano sai da lista (agora tem card)
      expect(await lista(c, k.editor, k)).toEqual([]);
    });
  });

  it("vaga do plano que JA ganhou card (ou que sumiu da lista) = P0001 mural_plano_vaga_indisponivel; a vaga do Mural fica", async () => {
    await cena(async (c, k) => {
      const v = await semeiaVagaPlano(c, k, { nome: "Vaga do plano" });
      const id1 = await vaga(c, k.editor, k);
      const id2 = await vaga(c, k.editor, k);
      expect((await virar(c, k.editor, id1, v.slot)).ok).toBe(true);
      expect(erro(await virar(c, k.editor, id2, v.slot))).toEqual({ code: "P0001", msg: "mural_plano_vaga_indisponivel" });
      expect(await nVagas(c, "id = $1", [id2])).toBe(1);
      // vaga que nunca coube (com OC) e de outro tecido
      const comOc = await semeiaVagaPlano(c, k, { nome: "com OC", comOc: true, indice: 3 });
      expect(msgDe(await virar(c, k.editor, id2, comOc.slot))).toBe("mural_plano_vaga_indisponivel");
      expect(msgDe(await virar(c, k.editor, id2, "0b0b0b0b-0000-4000-8000-0000009499ff"))).toBe("mural_plano_vaga_indisponivel");
    });
  });

  it("quem edita o Planejamento mas NAO o Plan. Tecido = 42501 mural_plano_sem_permissao; sem o modulo OTB a vaga do plano fica indisponivel", async () => {
    await cena(async (c, k) => {
      const v = await semeiaVagaPlano(c, k, { nome: "Vaga do plano" });
      const id = await vaga(c, k.semPlano, k);
      expect(erro(await virar(c, k.semPlano, id, v.slot))).toEqual({ code: "42501", msg: "mural_plano_sem_permissao" });
      // sem slot, a mesma pessoa vira card normalmente
      expect((await virar(c, k.semPlano, id)).ok).toBe(true);
      const id2 = await vaga(c, k.editor, k);
      await modulo(c, "otb", false);
      expect(msgDe(await virar(c, k.editor, id2, v.slot))).toBe("mural_plano_vaga_indisponivel");
      expect((await um(c, `SELECT modelo_id FROM public.plan_tecido_slots WHERE id = $1`, [v.slot])).modelo_id).toBeNull();
    });
  });

  it("a vaga do plano de OUTRA colecao ou de outro tecido que a vaga do Mural nao e aceita", async () => {
    await cena(async (c, k) => {
      const outraCol = await semeiaVagaPlano(c, k, { nome: "outra colecao", colecao: k.colecaoOutra, sub: k.subOutra });
      const id = await vaga(c, k.editor, k);
      expect(msgDe(await virar(c, k.editor, id, outraCol.slot))).toBe("mural_plano_vaga_indisponivel");
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): vagas — concluir (Repeticao)", () => {
  it("a Repeticao concluida some e deixa o registro 'criou' na auditoria", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { grupo: "repeticao" });
      const card = await cardDuplicado(c, k);
      expect((await concluir(c, k.editor, id, card)).ok).toBe(true);
      expect(await nVagas(c, "id = $1", [id])).toBe(0);
      const rows = (await c.query(`SELECT verbo, descricao, user_id, modelo_id FROM public.audit_log WHERE registro_id = $1 AND entidade = 'Mural'`, [card])).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ verbo: "criou", descricao: "Repeticao criada pela vaga do Mural", user_id: k.editor, modelo_id: card });
    });
  });

  it("OUTRO editor (que nao criou a vaga) conclui com o card que acabou de duplicar no lugar dela: o autor nao e exigido", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { grupo: "repeticao" });
      const card = await cardDuplicado(c, k);
      expect((await concluir(c, k.editor2, id, card)).ok).toBe(true);
      expect(await nVagas(c, "id = $1", [id])).toBe(0);
      expect((await um(c, `SELECT user_id FROM public.audit_log WHERE registro_id = $1 AND entidade = 'Mural'`, [card])).user_id).toBe(k.editor2);
    });
  });

  it("OUTRO editor com um card v2 ANTIGO (anterior a vaga) = P0001 mural_vaga_invalida: card e a vaga FICA; o card certo depois passa", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { grupo: "repeticao" });
      // `antigo` e igual ao bom em TUDO (base, semana, subcolecao): so o created_at anterior a vaga o recusa
      const antigo = await cardDuplicado(c, k, { antigo: true });
      expect(erro(await concluir(c, k.editor2, id, antigo))).toEqual({ code: "P0001", msg: "mural_vaga_invalida: card" });
      // o v2 da cena (mesma colecao, sem card de origem, sem semana, sem subcolecao) tambem nao e o lugar dela
      expect(erro(await concluir(c, k.editor2, id, k.cardV2))).toEqual({ code: "P0001", msg: "mural_vaga_invalida: card" });
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
      expect(await um(c, `SELECT count(*)::int AS n FROM public.audit_log WHERE entidade = 'Mural' AND registro_id = ANY($1::uuid[])`, [[antigo, k.cardV2]])).toEqual({ n: 0 });
      expect((await concluir(c, k.editor2, id, await cardDuplicado(c, k))).ok).toBe(true);
      expect(await nVagas(c, "id = $1", [id])).toBe(0);
    });
  });

  it("cada diferenca recusa SOZINHA (o resto igual ao card bom): sem card de origem, outra semana, outra subcolecao, sem subcolecao, sem semana", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { grupo: "repeticao", semana: "2", sub: k.subA });
      const diferentes: [string, CardDupOpts][] = [
        ["sem modelo_base_id", { base: null }],
        ["outra semana", { semana: "1" }],
        ["sem semana", { semana: null }],
        ["semana vazia", { semana: "" }],
        ["outra subcolecao", { sub: "B" }],
        ["sem subcolecao", { sub: null }],
        ["subcolecao vazia", { sub: "" }],
      ];
      for (const [quem, o] of diferentes) {
        expect(erro(await concluir(c, k.editor2, id, await cardDuplicado(c, k, o))), quem).toEqual({ code: "P0001", msg: "mural_vaga_invalida: card" });
      }
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
      // e, de espaco em volta, so o texto conta (btrim): semana " 2 " e subcolecao " A " valem
      expect((await concluir(c, k.editor2, id, await cardDuplicado(c, k, { semana: " 2 ", sub: " A " }))).ok).toBe(true);
    });
  });

  it("vazio = vazio: a vaga sem semana e sem subcolecao aceita o card com semana '' (ha cards assim) e subcolecao vazia ou nula, e recusa o card que TEM semana ou subcolecao", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { grupo: "repeticao", semana: null, sub: null });
      expect(erro(await concluir(c, k.editor2, id, await cardDuplicado(c, k, { semana: "2", sub: null }))).msg).toBe("mural_vaga_invalida: card");
      expect(erro(await concluir(c, k.editor2, id, await cardDuplicado(c, k, { semana: null, sub: "A" }))).msg).toBe("mural_vaga_invalida: card");
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
      expect((await concluir(c, k.editor2, id, await cardDuplicado(c, k, { semana: "", sub: "" }))).ok).toBe(true);
      const id2 = await vaga(c, k.editor, k, { grupo: "repeticao", semana: null, sub: null });
      expect((await concluir(c, k.editor2, id2, await cardDuplicado(c, k, { semana: null, sub: null }))).ok).toBe(true);
    });
  });

  it("a subcolecao vale pelo nome de AGORA: renomeada, o card com o nome antigo e recusado e o com o nome novo passa; apagada (a vaga fica sem subcolecao), so o card sem subcolecao passa", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { grupo: "repeticao" });
      await semJwt(c, () => c.query(`UPDATE public.colecao_subcolecoes SET nome = 'A2' WHERE id = $1`, [k.subA]));
      expect(msgDe(await concluir(c, k.editor2, id, await cardDuplicado(c, k, { sub: "A" })))).toBe("mural_vaga_invalida: card");
      expect((await concluir(c, k.editor2, id, await cardDuplicado(c, k, { sub: "A2" }))).ok).toBe(true);
      const id2 = await vaga(c, k.editor, k, { grupo: "repeticao", sub: k.subB });
      await semJwt(c, () => c.query(`DELETE FROM public.colecao_subcolecoes WHERE id = $1`, [k.subB]));
      expect((await um(c, `SELECT subcolecao_id FROM public.mural_vagas WHERE id = $1`, [id2])).subcolecao_id).toBeNull();
      expect(msgDe(await concluir(c, k.editor2, id2, await cardDuplicado(c, k, { sub: "B" })))).toBe("mural_vaga_invalida: card");
      expect((await concluir(c, k.editor2, id2, await cardDuplicado(c, k, { sub: null }))).ok).toBe(true);
    });
  });

  it("recusa P0001 mural_vaga_invalida: card — versao 1, card de outra colecao, de revenda ou inexistente, mesmo ligados ao lugar da vaga (a vaga fica)", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { grupo: "repeticao" });
      const ligados = [
        await cardDuplicado(c, k, { versao: 1 }),
        await cardDuplicado(c, k, { colecao: k.colecaoOutra }),
        await cardDuplicado(c, k, { origem: "revenda" }),
      ];
      for (const m of [...ligados, k.card, k.cardV2Outra, k.cardRevendaV2, "0b0b0b0b-0000-4000-8000-0000009499ff"]) {
        expect(erro(await concluir(c, k.editor, id, m)), m).toEqual({ code: "P0001", msg: "mural_vaga_invalida: card" });
      }
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
    });
  });

  it("vaga de Novidade nao se conclui assim (P0001 mural_vaga_invalida: novidade): ela vira card", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { grupo: "novidade" });
      expect(erro(await concluir(c, k.editor, id, await cardDuplicado(c, k)))).toEqual({ code: "P0001", msg: "mural_vaga_invalida: novidade" });
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
    });
  });

  it("concluir 2x = P0002 na 2a; leitor e sem login recusados; vaga de OUTRA loja = P0002", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k, { grupo: "repeticao" });
      const card = await cardDuplicado(c, k);
      expect(msgDe(await concluir(c, k.leitor, id, card))).toContain("sem_permissao_pagina");
      expect(msgDe(await concluir(c, null, id, card))).toContain("Nao autenticado");
      expect(erro(await concluir(c, k.outraLoja, id, card))).toEqual({ code: "P0002", msg: "nao_encontrado: mural_vaga" });
      expect((await concluir(c, k.editor, id, card)).ok).toBe(true);
      expect(erro(await concluir(c, k.editor, id, card))).toEqual({ code: "P0002", msg: "nao_encontrado: mural_vaga" });
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): auditoria da propria vaga (gatilho fn_audit)", () => {
  it("criar e excluir a vaga ficam na Auditoria, com o autor", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      await excluir(c, k.admin, id);
      const rows = (await c.query(`SELECT acao, user_id FROM public.audit_log WHERE tabela = 'mural_vagas' AND registro_id = $1 ORDER BY created_at, id`, [id])).rows;
      expect(rows.map((r) => r.acao).sort()).toEqual(["criar", "excluir"]);
      expect(rows.find((r) => r.acao === "criar").user_id).toBe(k.editor);
      expect(rows.find((r) => r.acao === "excluir").user_id).toBe(k.admin);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): privilegios", () => {
  it("as 6 funcoes internas: sem EXECUTE para PUBLIC, anon e authenticated; DEFINER com search_path=public", async () => {
    await cena(async (c) => {
      for (const sig of Object.values(CORES)) {
        const r = await um(
          c,
          `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect(r, sig).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: false, pub: false });
      }
    });
  });

  it("as 5 RPCs: authenticated e service_role executam; anon e PUBLIC nao; DEFINER com search_path=public", async () => {
    await cena(async (c) => {
      for (const sig of Object.values(SIG)) {
        const r = await um(
          c,
          `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') AS srv, EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect(r, sig).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: true, srv: true, pub: false });
      }
    });
  });

  it("o anon chamando a RPC = 42501 permission denied; authenticated chamando o _core = 42501", async () => {
    await cena(async (c, k) => {
      await c.query("SAVEPOINT anon_rpc");
      await c.query("SET LOCAL ROLE anon");
      let code = "";
      try {
        await c.query(`SELECT public.mural_criar_vaga($1::uuid, NULL, '1', 'novidade', $2::uuid, NULL)`, [k.colecao, k.artigo]);
      } catch (e) {
        code = String((e as { code?: string }).code);
      }
      await c.query("ROLLBACK TO SAVEPOINT anon_rpc");
      await c.query("RESET ROLE");
      expect(code).toBe("42501");
      const r = await chama(c, k.editor, `SELECT public._mural_criar_vaga_core($1::uuid, NULL, '1', 'novidade', $2::uuid, NULL)`, [k.colecao, k.artigo]);
      expect(erro(r).code).toBe("42501");
    });
  });

  it("a tabela: authenticated so le (SELECT); anon nada; RLS ligada; publicada no Realtime; sem policy RESTRICTIVE", async () => {
    await cena(async (c) => {
      const p = await um(
        c,
        `SELECT has_table_privilege('authenticated','public.mural_vagas','SELECT') AS s,
                (has_table_privilege('authenticated','public.mural_vagas','INSERT') OR has_table_privilege('authenticated','public.mural_vagas','UPDATE')
                 OR has_table_privilege('authenticated','public.mural_vagas','DELETE') OR has_table_privilege('authenticated','public.mural_vagas','TRUNCATE')
                 OR has_table_privilege('authenticated','public.mural_vagas','REFERENCES') OR has_table_privilege('authenticated','public.mural_vagas','TRIGGER')) AS escreve,
                (has_table_privilege('anon','public.mural_vagas','SELECT') OR has_table_privilege('anon','public.mural_vagas','INSERT')) AS anon,
                (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.mural_vagas'::regclass) AS rls,
                EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_vagas') AS rt`,
      );
      expect(p).toEqual({ s: true, escreve: false, anon: false, rls: true, rt: true });
      const pol = (await c.query(`SELECT policyname, cmd, permissive FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_vagas'`)).rows;
      expect(pol).toHaveLength(1);
      expect(pol[0]).toMatchObject({ cmd: "SELECT", permissive: "PERMISSIVE" });
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): inversos (_down neutraliza; _down_drop apaga)", () => {
  const fnDef = async (c: Client, sig: string): Promise<string | null> => (await um<{ d: string | null }>(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [sig])).d;
  const tabela = async (c: Client): Promise<boolean> => (await um<{ t: boolean }>(c, `SELECT to_regclass('public.mural_vagas') IS NOT NULL AS t`)).t;
  const confirma = (c: Client) => c.query(`SET LOCAL app.confirmo_apagar_mural_vagas = 'sim'`);
  const tenta = async (c: Client, arq: string): Promise<{ code: string; msg: string } | null> => {
    await c.query("SAVEPOINT inv");
    try {
      await aplicarArquivo(c, arq);
      await c.query("RELEASE SAVEPOINT inv");
      return null;
    } catch (e) {
      await c.query("ROLLBACK TO SAVEPOINT inv");
      await c.query("RELEASE SAVEPOINT inv");
      return { code: String((e as { code?: string }).code), msg: String((e as Error).message) };
    }
  };

  it("_down NEUTRALIZA: as 5 RPCs recusam (mural_desativado), a leitura do plano devolve [], a tabela e as linhas FICAM; reaplicar a ida revive", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      expect(await muralViva(c, "940000")).toBe(true);
      await aplicarArquivo(c, A.down);
      expect(await muralViva(c, "940000")).toBe(false);
      for (const sig of Object.values(SIG)) expect(await fnDef(c, sig), sig).toContain(MARCA_NEUTRO);
      expect(await tabela(c)).toBe(true);
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
      expect(erro(await criar(c, k.editor, k))).toMatchObject({ code: "P0001", msg: "mural_desativado" });
      expect(erro(await excluir(c, k.editor, id)).msg).toBe("mural_desativado");
      expect(erro(await virar(c, k.editor, id)).msg).toBe("mural_desativado");
      expect(erro(await concluir(c, k.editor, id, k.cardV2)).msg).toBe("mural_desativado");
      expect(sucesso(await plano(c, k.editor, k.colecao, k.artigo))).toEqual([]);
      // as funcoes internas seguem fechadas
      for (const sig of Object.values(CORES)) {
        expect(await um(c, `SELECT has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') AS x`, [sig])).toEqual({ x: false });
      }
      // reaplicar a ida revive (a tabela ja existe: nada se perde)
      await aplicarArquivo(c, A.mig);
      expect(await muralViva(c, "940000")).toBe(true);
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
      expect((await virar(c, k.editor, id)).ok).toBe(true);
    });
  });

  it("_down e idempotente (2x) e recusa texto inesperado de uma das funcoes (outra frente mexeu)", async () => {
    await cena(async (c) => {
      await aplicarArquivo(c, A.down);
      await aplicarArquivo(c, A.down);
      await aplicarArquivo(c, A.mig);
      await c.query(
        `CREATE OR REPLACE FUNCTION public._mural_data_lancamento(_colecao_id uuid, _subcolecao_id uuid, _semana text) RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT NULL::date $f$`,
      );
      const e = await tenta(c, A.down);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_down/);
    });
  });

  it("reaplicar a ida 2x nao muda nada: mesmo md5 das 11 funcoes, mesma ACL, 1 gatilho de auditoria, 1 policy, 1 publicacao, linhas intactas", async () => {
    await cena(async (c, k) => {
      const id = await vaga(c, k.editor, k);
      const retrato = async (): Promise<unknown> =>
        um(
          c,
          `SELECT (SELECT string_agg(p.oid::regprocedure::text || '=' || md5(pg_get_functiondef(p.oid)) || '=' || coalesce(p.proacl::text, ''), ';' ORDER BY p.oid::regprocedure::text)
                     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'mural\\_%' OR p.proname LIKE '\\_mural\\_%')) AS fns,
                  (SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.mural_vagas'::regclass AND NOT tgisinternal) AS gatilhos,
                  (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_vagas') AS policies,
                  (SELECT count(*)::int FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_vagas') AS pub,
                  (SELECT relacl::text FROM pg_class WHERE oid = 'public.mural_vagas'::regclass) AS acl,
                  (SELECT relreplident::text FROM pg_class WHERE oid = 'public.mural_vagas'::regclass) AS replident,
                  (SELECT count(*)::int FROM public.mural_vagas WHERE tenant_id = '${T}') AS linhas`,
        );
      const antes = await retrato();
      // so as linhas da loja da cena: a copia local tem vagas de outras lojas (do dono) que nao sao desta txn
      expect(antes).toMatchObject({ gatilhos: 1, policies: 1, pub: 1, replident: "f", linhas: 1 });
      await aplicarArquivo(c, A.mig);
      await aplicarArquivo(c, A.mig);
      expect(await retrato()).toEqual(antes);
      expect(await nVagas(c, "id = $1", [id])).toBe(1);
    });
  });

  it("a tabela: authenticated tambem nao tem MAINTAIN (PG17+)", async () => {
    await cena(async (c) => {
      const v = (await um<{ n: number }>(c, `SELECT current_setting('server_version_num')::int AS n`)).n;
      if (v < 170000) return; // MAINTAIN so existe a partir do PG17
      expect(await um(c, `SELECT has_table_privilege('authenticated','public.mural_vagas','MAINTAIN') AS m, has_table_privilege('anon','public.mural_vagas','MAINTAIN') AS a`)).toEqual({ m: false, a: false });
    });
  });

  it("a ida RECUSA (mural_vagas_dep) se o criar card do Plan. Tecido mudou ou se uma funcao do Mural ja existe com texto inesperado", async () => {
    await cena(async (c) => {
      const sig = "public._plan_tecido_criar_card_core(uuid,uuid,jsonb)";
      const def = (await um<{ d: string }>(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [sig])).d;
      const fim = def.lastIndexOf("$function$"); // o texto da funcao termina antes do ultimo delimitador: um comentario ali muda o md5 sem mudar o comportamento
      const mexida = fim > 0 ? `${def.slice(0, fim)}\n-- mexida pelo teste\n${def.slice(fim)}` : def;
      expect(mexida).not.toBe(def);
      await c.query(mexida);
      const e1 = await tenta(c, A.mig);
      expect(e1?.code).toBe("P0001");
      expect(e1?.msg).toMatch(/^mural_vagas_dep: _plan_tecido_criar_card_core com texto inesperado/);
      await c.query(def); // volta o texto original
      expect(await tenta(c, A.mig)).toBeNull();
      // uma funcao do Mural alterada por outra frente
      await c.query(`CREATE OR REPLACE FUNCTION public._mural_data_lancamento(_colecao_id uuid, _subcolecao_id uuid, _semana text) RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT NULL::date $f$`);
      const e2 = await tenta(c, A.mig);
      expect(e2?.code).toBe("P0001");
      expect(e2?.msg).toMatch(/^mural_vagas_dep: public\._mural_data_lancamento/);
    });
  });

  it("_down_drop RECUSA enquanto as funcoes nao estao neutras (a ida viva) e enquanto outra funcao citar a tabela", async () => {
    await cena(async (c) => {
      await confirma(c);
      const vivo = await tenta(c, A.downDrop);
      expect(vivo?.code).toBe("P0001");
      expect(vivo?.msg).toMatch(/^mural_down_drop/);
      await aplicarArquivo(c, A.down);
      await c.query(`CREATE FUNCTION public._mural_teste_cita() RETURNS bigint LANGUAGE sql AS $f$ SELECT count(*) FROM public.mural_vagas $f$`);
      await confirma(c);
      const cita = await tenta(c, A.downDrop);
      expect(cita?.code).toBe("P0001");
      expect(cita?.msg).toMatch(/^mural_down_drop/);
      expect(await tabela(c)).toBe(true);
    });
  });

  it("_down_drop (depois do _down): apaga as 11 funcoes; a tabela so cai com a confirmacao; reaplicar a ida funciona", async () => {
    await cena(async (c, k) => {
      await aplicarArquivo(c, A.down);
      // sem a confirmacao: funcoes caem, a tabela FICA
      await aplicarArquivo(c, A.downDrop);
      for (const sig of [...Object.values(SIG), ...Object.values(CORES)]) expect(await fnDef(c, sig), sig).toBeNull();
      expect(await tabela(c)).toBe(true);
      // com a confirmacao: a tabela cai
      await confirma(c);
      await aplicarArquivo(c, A.downDrop);
      expect(await tabela(c)).toBe(false);
      // a ida volta limpa
      await aplicarArquivo(c, A.mig);
      expect(await muralViva(c, "940000")).toBe(true);
      expect(await tabela(c)).toBe(true);
      expect((await criar(c, k.editor, k)).ok).toBe(true);
    });
  });
});
