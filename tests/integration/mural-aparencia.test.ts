// MURAL em Estilo & Engenharia (Parte 2, Tarefa 11, BANCO) — a APARENCIA da faixa de cada colecao e do painel de cada subcolecao: `mural_aparencia` + `mural_salvar_aparencia` / `mural_limpar_aparencia`
// (migration 20261231950000_mural_adesivos_referencias; desenho 5.9 e 6.6; D35-D37 e D43). A corrida (2 conexoes) fica em mural-aparencia-corrida.test.ts.
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); a migration entra DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i). Usuario COMUM (so o `admin` e tenant_admin).
// Contagens pelos ids da cena. `created_at` da Auditoria e o now() da txn: acha-se cada registro pela descricao/acao, nunca pela ordem.
import { describe, it, expect } from "vitest";
import { hasDb, ehBancoLocal, um } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, MARCA_NEUTRO, muralViva, chama, erro } from "./mural-helpers";
import { T, cena950, salvaApar, limpaApar, direto, modulo, jDe, linhas, nDe, aparenciaDe, auditoriaDe, privilegios, SIG, CORES, GATILHOS, TABELAS, FONTES, TAMANHOS } from "./mural-adesivos-helpers";

const RODA = hasDb && ehBancoLocal();
const A = MURAL_ARQ["950000"];
const INVALIDA = (detalhe: string) => ({ code: "P0001", msg: `mural_aparencia_invalida: ${detalhe}` });

describe.skipIf(!RODA)("Mural (banco): aparencia - salvar", () => {
  it("1o salvar (rev_base 0) cria a linha com rev 1 e devolve { id, rev: 1 }; o 2o (rev_base 1) edita a MESMA linha e devolve rev 2", async () => {
    await cena950(async (c, k) => {
      const r1 = jDe<{ id: string; rev: number }>(await salvaApar(c, k.editor, k, { alvo: "painel", fundo: "#112233", titulo: "#ffeedd", fonte: "playfair", tamanho: "G" }));
      expect(r1.rev).toBe(1);
      const lin = await aparenciaDe(c, k.colecao, k.subA, "painel");
      expect(lin).toMatchObject({ id: r1.id, tenant_id: T, alvo: "painel", cor_fundo: "#112233", cor_titulo: "#ffeedd", fonte_titulo: "playfair", tamanho_titulo: "G", rev: 1, atualizado_por: k.editor, atualizado_por_nome: "Mural editor" });
      const r2 = jDe<{ id: string; rev: number }>(await salvaApar(c, k.editor2, k, { alvo: "painel", fundo: "#000000", titulo: "#ffffff", fonte: "bebas", tamanho: "GG", rev: 1 }));
      expect(r2).toEqual({ id: r1.id, rev: 2 });
      expect(await linhas(c, `SELECT id, cor_fundo, fonte_titulo, tamanho_titulo, rev, atualizado_por FROM public.mural_aparencia WHERE colecao_id = $1`, [k.colecao])).toEqual([
        { id: r1.id, cor_fundo: "#000000", fonte_titulo: "bebas", tamanho_titulo: "GG", rev: 2, atualizado_por: k.editor2 },
      ]);
    });
  });

  it("os 3 alvos da mesma colecao tem linha propria: faixa, painel da subcolecao e painel Sem subcolecao (subcolecao NULL)", async () => {
    await cena950(async (c, k) => {
      const f = jDe<any>(await salvaApar(c, k.editor, k, { alvo: "faixa", sub: null, fundo: "#111111", titulo: "#eeeeee" }));
      const pa = jDe<any>(await salvaApar(c, k.editor, k, { alvo: "painel", sub: k.subA, fundo: "#222222", titulo: "#dddddd" }));
      const pn = jDe<any>(await salvaApar(c, k.editor, k, { alvo: "painel", sub: null, fundo: "#333333", titulo: "#cccccc" }));
      expect(new Set([f.id, pa.id, pn.id]).size).toBe(3);
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(3);
      // mudar a faixa NAO toca o painel "Sem subcolecao" (mesmo colecao_id e subcolecao_id NULL)
      expect(jDe<any>(await salvaApar(c, k.editor, k, { alvo: "faixa", sub: null, fundo: "#999999", titulo: "#888888", rev: 1 })).rev).toBe(2);
      expect((await aparenciaDe(c, k.colecao, null, "painel")).cor_fundo).toBe("#333333");
      expect((await aparenciaDe(c, k.colecao, null, "painel")).rev).toBe(1);
      expect((await aparenciaDe(c, k.colecao, null, "faixa")).cor_fundo).toBe("#999999");
      expect((await aparenciaDe(c, k.colecao, k.subA, "painel")).cor_fundo).toBe("#222222");
      // o painel da outra subcolecao e o de outra colecao sao outros alvos
      jDe(await salvaApar(c, k.editor, k, { alvo: "painel", sub: k.subB, fonte: "caveat", fundo: null, titulo: null }));
      jDe(await salvaApar(c, k.editor, k, { colecao: k.colecaoOutra, alvo: "painel", sub: null, fonte: "outfit", fundo: null, titulo: null }));
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(4);
      expect(await nDe(c, "mural_aparencia", [k.colecaoOutra])).toBe(1);
    });
  });

  it("campo nulo = padrao: salvar so a fonte grava cor_fundo, cor_titulo e tamanho_titulo NULL; vazio e espaco tambem viram nulo", async () => {
    await cena950(async (c, k) => {
      jDe(await salvaApar(c, k.editor, k, { fundo: null, titulo: null, fonte: "cormorant", tamanho: null }));
      expect(await aparenciaDe(c, k.colecao, k.subA, "painel")).toMatchObject({ cor_fundo: null, cor_titulo: null, fonte_titulo: "cormorant", tamanho_titulo: null });
      // editar: so o tamanho (a fonte volta ao padrao = nulo); vazio e so espacos valem nulo
      jDe(await salvaApar(c, k.editor, k, { fundo: "", titulo: "   ", fonte: "  ", tamanho: " M ", rev: 1 }));
      expect(await aparenciaDe(c, k.colecao, k.subA, "painel")).toMatchObject({ cor_fundo: null, cor_titulo: null, fonte_titulo: null, tamanho_titulo: "M", rev: 2 });
    });
  });

  it("cor so #rrggbb: '#abc', 'red', 'rgb(0,0,0)', '#12345g', '#11223344' e 'fff' = mural_aparencia_invalida: cor_fundo (ou cor_titulo); '#AABBCC' e ' #aabbcc ' sao gravados '#aabbcc'", async () => {
    await cena950(async (c, k) => {
      for (const ruim of ["#abc", "red", "rgb(0,0,0)", "#12345g", "#11223344", "fff", "112233", "#11 2233", "#1122", "hsl(1,1%,1%)"]) {
        expect(erro(await salvaApar(c, k.editor, k, { fundo: ruim, titulo: "#ffffff" })), `fundo ${ruim}`).toMatchObject(INVALIDA("cor_fundo"));
        expect(erro(await salvaApar(c, k.editor, k, { fundo: "#000000", titulo: ruim })), `titulo ${ruim}`).toMatchObject(INVALIDA("cor_titulo"));
      }
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(0);
      jDe(await salvaApar(c, k.editor, k, { fundo: "#AABBCC", titulo: " #DdEeFf " }));
      expect(await aparenciaDe(c, k.colecao, k.subA, "painel")).toMatchObject({ cor_fundo: "#aabbcc", cor_titulo: "#ddeeff" });
      jDe(await salvaApar(c, k.editor, k, { alvo: "faixa", sub: null, fundo: " #aabbcc ", titulo: "#010203" }));
      expect((await aparenciaDe(c, k.colecao, null, "faixa")).cor_fundo).toBe("#aabbcc");
    });
  });

  it("cores em par: so cor_fundo ou so cor_titulo = mural_aparencia_invalida: cores", async () => {
    await cena950(async (c, k) => {
      expect(erro(await salvaApar(c, k.editor, k, { fundo: "#112233", titulo: null, fonte: "outfit" }))).toMatchObject(INVALIDA("cores"));
      expect(erro(await salvaApar(c, k.editor, k, { fundo: null, titulo: "#112233", tamanho: "P" }))).toMatchObject(INVALIDA("cores"));
      expect(erro(await salvaApar(c, k.editor, k, { fundo: "", titulo: "#112233" }))).toMatchObject(INVALIDA("cores"));
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(0);
    });
  });

  it("fonte fora da lista ('arial', 'Outfit') e tamanho fora da lista ('XL', 'm') = mural_aparencia_invalida: fonte / tamanho; as 8 fontes e os 4 tamanhos sao aceitos", async () => {
    await cena950(async (c, k) => {
      for (const f of ["arial", "Outfit", "OUTFIT", "dm-serif", "caveat2", "serif"]) expect(erro(await salvaApar(c, k.editor, k, { fundo: null, titulo: null, fonte: f, tamanho: "M" })), f).toMatchObject(INVALIDA("fonte"));
      for (const t of ["XL", "m", "g", "GGG", "pequeno", "1"]) expect(erro(await salvaApar(c, k.editor, k, { fundo: null, titulo: null, fonte: "outfit", tamanho: t })), t).toMatchObject(INVALIDA("tamanho"));
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(0);
      let rev = 0;
      for (const f of FONTES) rev = jDe<any>(await salvaApar(c, k.editor, k, { fundo: null, titulo: null, fonte: f, tamanho: null, rev })).rev;
      expect(rev).toBe(FONTES.length);
      for (const t of TAMANHOS) rev = jDe<any>(await salvaApar(c, k.editor, k, { fundo: null, titulo: null, fonte: null, tamanho: t, rev })).rev;
      expect(rev).toBe(FONTES.length + TAMANHOS.length);
      expect(await aparenciaDe(c, k.colecao, k.subA, "painel")).toMatchObject({ fonte_titulo: null, tamanho_titulo: "GG" });
    });
  });

  it("as chaves de fonte e de tamanho do CHECK da tabela sao as da lista da RPC (e as 8 + 4 deste teste)", async () => {
    await cena950(async (c) => {
      const def = async (nome: string) => (await um(c, `SELECT string_agg(pg_get_constraintdef(k.oid), ' ') AS d FROM pg_constraint k WHERE k.conrelid = 'public.mural_aparencia'::regclass AND k.contype = 'c' AND pg_get_constraintdef(k.oid) LIKE $1`, [`%${nome}%`])).d as string;
      const fontes = [...(await def("fonte_titulo")).matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]).sort();
      const tams = [...(await def("tamanho_titulo")).matchAll(/'([A-Z]+)'::text/g)].map((m) => m[1]).sort();
      expect(fontes).toEqual([...FONTES].sort());
      expect(tams).toEqual([...TAMANHOS].sort());
      const fn = (await um(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [CORES.aparencia])).d as string;
      for (const f of FONTES) expect(fn, f).toContain(`'${f}'`);
      for (const t of TAMANHOS) expect(fn, t).toContain(`'${t}'`);
    });
  });

  it("os 4 campos nulos = mural_aparencia_invalida: vazia (a tela usa mural_limpar_aparencia)", async () => {
    await cena950(async (c, k) => {
      expect(erro(await salvaApar(c, k.editor, k, { fundo: null, titulo: null, fonte: null, tamanho: null }))).toMatchObject(INVALIDA("vazia"));
      expect(erro(await salvaApar(c, k.editor, k, { fundo: " ", titulo: "", fonte: "", tamanho: "  " }))).toMatchObject(INVALIDA("vazia"));
      // editar tambem nao zera tudo
      jDe(await salvaApar(c, k.editor, k));
      expect(erro(await salvaApar(c, k.editor, k, { fundo: null, titulo: null, fonte: null, tamanho: null, rev: 1 }))).toMatchObject(INVALIDA("vazia"));
      expect((await aparenciaDe(c, k.colecao, k.subA, "painel")).rev).toBe(1);
    });
  });

  it("alvo fora da lista e faixa com subcolecao = mural_aparencia_invalida: alvo; subcolecao de outra colecao = ...: subcolecao; colecao de outra loja = ...: colecao", async () => {
    await cena950(async (c, k) => {
      for (const alvo of ["Painel", "FAIXA", "capa", "", null]) expect(erro(await salvaApar(c, k.editor, k, { alvo, sub: null })), String(alvo)).toMatchObject(INVALIDA("alvo"));
      expect(erro(await salvaApar(c, k.editor, k, { alvo: "faixa", sub: k.subA }))).toMatchObject(INVALIDA("alvo")); // a faixa e da colecao, nao da subcolecao
      expect(erro(await limpaApar(c, k.editor, k, { alvo: "faixa", sub: k.subA }))).toMatchObject(INVALIDA("alvo"));
      expect(erro(await limpaApar(c, k.editor, k, { alvo: "capa" }))).toMatchObject(INVALIDA("alvo"));
      expect(erro(await salvaApar(c, k.editor, k, { alvo: "painel", sub: k.subOutra }))).toMatchObject(INVALIDA("subcolecao"));
      expect(erro(await limpaApar(c, k.editor, k, { alvo: "painel", sub: k.subOutra }))).toMatchObject(INVALIDA("subcolecao"));
      expect(erro(await salvaApar(c, k.editor, k, { colecao: k.colecaoOutraLoja, alvo: "faixa", sub: null }))).toMatchObject(INVALIDA("colecao"));
      expect(erro(await limpaApar(c, k.editor, k, { colecao: k.colecaoOutraLoja, alvo: "faixa", sub: null }))).toMatchObject(INVALIDA("colecao"));
      expect(erro(await salvaApar(c, k.editor, k, { colecao: "00000000-0000-4000-8000-0000000000ee", alvo: "faixa", sub: null }))).toMatchObject(INVALIDA("colecao"));
      expect(erro(await salvaApar(c, k.editor, k, { colecao: null, alvo: "faixa", sub: null }))).toMatchObject(INVALIDA("colecao"));
      // quem e de outra loja nao alcanca a colecao desta
      expect(erro(await salvaApar(c, k.outraLoja, k, { alvo: "faixa", sub: null }))).toMatchObject(INVALIDA("colecao"));
      expect(await nDe(c, "mural_aparencia", [k.colecao, k.colecaoOutra, k.colecaoOutraLoja])).toBe(0);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): aparencia - versao e limpar", () => {
  it("rev velho = P0409 conflito_versao: mural_aparencia e nada muda; rev_base diferente de 0 sem linha tambem (salvar e limpar)", async () => {
    await cena950(async (c, k) => {
      const P409 = { code: "P0409", msg: "conflito_versao: mural_aparencia" };
      // sem linha: so rev_base 0
      for (const rev of [1, 7, null]) {
        expect(erro(await salvaApar(c, k.editor, k, { rev })), `salvar ${rev}`).toMatchObject(P409);
        expect(erro(await limpaApar(c, k.editor, k, { rev })), `limpar ${rev}`).toMatchObject(P409);
      }
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(0);
      jDe(await salvaApar(c, k.editor, k, { fundo: "#101010", titulo: "#202020" }));
      jDe(await salvaApar(c, k.editor, k, { fundo: "#303030", titulo: "#404040", rev: 1 })); // rev 2
      const antes = await aparenciaDe(c, k.colecao, k.subA, "painel");
      for (const rev of [0, 1, 3, null]) {
        expect(erro(await salvaApar(c, k.editor2, k, { fundo: "#ffffff", titulo: "#000000", fonte: "bebas", rev })), `salvar ${rev}`).toMatchObject(P409);
        expect(erro(await limpaApar(c, k.editor2, k, { rev })), `limpar ${rev}`).toMatchObject(P409);
      }
      expect(await aparenciaDe(c, k.colecao, k.subA, "painel")).toEqual(antes);
    });
  });

  it("limpar: apaga a linha e devolve { removida: true }; sem linha e rev_base 0 devolve { removida: false } e nao audita", async () => {
    await cena950(async (c, k) => {
      const { id } = jDe<any>(await salvaApar(c, k.editor, k));
      expect(jDe<any>(await limpaApar(c, k.editor2, k, { rev: 1 }))).toEqual({ removida: true });
      expect(await aparenciaDe(c, k.colecao, k.subA, "painel")).toBeUndefined();
      // de novo, sem linha e rev_base 0: nada a limpar (sem gravar e sem auditar)
      const n = async () => (await linhas(c, `SELECT 1 FROM public.audit_log WHERE tabela = 'mural_aparencia' AND registro_id = $1`, [id])).length;
      const antes = await n();
      expect(jDe<any>(await limpaApar(c, k.editor, k, { rev: 0 }))).toEqual({ removida: false });
      expect(await n()).toBe(antes);
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(0);
      // criar de novo depois de limpar recomeca no rev 1
      expect(jDe<any>(await salvaApar(c, k.editor, k)).rev).toBe(1);
      // limpar a faixa e o painel Sem subcolecao (subcolecao NULL) tambem
      jDe(await salvaApar(c, k.editor, k, { alvo: "faixa", sub: null }));
      jDe(await salvaApar(c, k.editor, k, { alvo: "painel", sub: null }));
      expect(jDe<any>(await limpaApar(c, k.editor, k, { alvo: "faixa", sub: null, rev: 1 }))).toEqual({ removida: true });
      expect((await aparenciaDe(c, k.colecao, null, "painel")).rev).toBe(1); // o painel Sem subcolecao nao foi tocado
    });
  });

  it("editor que nao criou a aparencia muda e limpa (vale para todos; nao ha 'so o autor')", async () => {
    await cena950(async (c, k) => {
      jDe(await salvaApar(c, k.editor, k));
      expect(jDe<any>(await salvaApar(c, k.editor2, k, { fonte: "dm_serif", rev: 1 })).rev).toBe(2);
      expect(jDe<any>(await salvaApar(c, k.semPlano, k, { fonte: "bodoni", rev: 2 })).rev).toBe(3);
      expect(jDe<any>(await limpaApar(c, k.editor2, k, { rev: 3 }))).toEqual({ removida: true });
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(0);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): aparencia - a tabela segura a escrita direta", () => {
  it("unicidade por alvo sem UNIQUE: 2o INSERT direto no mesmo alvo (com subcolecao e com subcolecao NULL) = mural_aparencia_duplicada; pg_constraint nao tem UNIQUE em mural_aparencia", async () => {
    await cena950(async (c, k) => {
      jDe(await salvaApar(c, k.editor, k, { alvo: "painel", sub: k.subA }));
      jDe(await salvaApar(c, k.editor, k, { alvo: "painel", sub: null }));
      jDe(await salvaApar(c, k.editor, k, { alvo: "faixa", sub: null }));
      const dup = (alvo: string, sub: string | null) =>
        direto(c, k.admin, `INSERT INTO public.mural_aparencia (tenant_id, colecao_id, subcolecao_id, alvo, fonte_titulo) VALUES ($1, $2, $3, $4, 'outfit')`, [T, k.colecao, sub, alvo]);
      for (const [alvo, sub] of [["painel", k.subA], ["painel", null], ["faixa", null]] as const) {
        const e = await dup(alvo, sub);
        expect(e.ok ? "passou" : `${e.code} ${e.msg}`, `${alvo} ${sub}`).toBe("P0001 mural_aparencia_duplicada");
      }
      // outro alvo do mesmo escopo entra (o painel da B nunca existiu)
      expect((await dup("painel", k.subB)).ok).toBe(true);
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(4);
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'public.mural_aparencia'::regclass AND contype = 'u'`)).toEqual({ n: 0 });
      // so o indice plano do escopo (a regra do embed: sem UNIQUE INDEX alem da PK)
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mural_aparencia' AND indexdef LIKE 'CREATE UNIQUE%' AND indexname <> 'mural_aparencia_pkey'`)).toEqual({ n: 0 });
      expect((await um(c, `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mural_aparencia' AND indexname = 'mural_aparencia_alvo_idx'`)).indexdef).toContain("(colecao_id, subcolecao_id, alvo)");
    });
  });

  it("CHECKs da tabela seguram escrita direta: cor '#ABC', cores sem par, faixa com subcolecao e linha toda nula sao recusadas (23514)", async () => {
    await cena950(async (c, k) => {
      const ins = (cols: string, vals: string, p: unknown[]) => direto(c, k.admin, `INSERT INTO public.mural_aparencia (tenant_id, colecao_id, ${cols}) VALUES ($1, $2, ${vals})`, [T, k.colecao, ...p]);
      const casos: Array<[string, string, string, unknown[], string]> = [
        ["cor '#ABC'", "alvo, cor_fundo, cor_titulo", "'painel', '#ABC', '#112233'", [], "cor_fundo"],
        ["cor maiuscula '#AABBCC'", "alvo, cor_fundo, cor_titulo", "'painel', '#AABBCC', '#112233'", [], "cor_fundo"],
        ["cor_titulo 'red'", "alvo, cor_fundo, cor_titulo", "'painel', '#aabbcc', 'red'", [], "cor_titulo"],
        ["so cor_fundo", "alvo, cor_fundo, fonte_titulo", "'painel', '#aabbcc', 'outfit'", [], "mural_aparencia_cores_em_par"],
        ["so cor_titulo", "alvo, cor_titulo, fonte_titulo", "'painel', '#aabbcc', 'outfit'", [], "mural_aparencia_cores_em_par"],
        ["faixa com subcolecao", "subcolecao_id, alvo, fonte_titulo", "$3, 'faixa', 'outfit'", [k.subA], "mural_aparencia_faixa_sem_sub"],
        ["linha toda nula", "alvo", "'painel'", [], "mural_aparencia_nao_vazia"],
        ["alvo fora da lista", "alvo, fonte_titulo", "'capa', 'outfit'", [], "alvo"],
        ["fonte fora da lista", "alvo, fonte_titulo", "'painel', 'arial'", [], "fonte_titulo"],
        ["tamanho fora da lista", "alvo, tamanho_titulo", "'painel', 'XL'", [], "tamanho_titulo"],
      ];
      for (const [nome, cols, vals, p, quem] of casos) {
        const e = await ins(cols, vals, p);
        expect(e.ok, nome).toBe(false);
        expect(e.ok ? "" : e.code, nome).toBe("23514");
        expect(e.ok ? "" : e.msg, nome).toContain(quem);
      }
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(0);
      // as 3 CHECKs de linha existem com os nomes do desenho (alem das de coluna, que o Postgres nomeia sozinho)
      const nomes = (await linhas(c, `SELECT conname FROM pg_constraint WHERE conrelid = 'public.mural_aparencia'::regclass AND contype = 'c' AND conname IN ('mural_aparencia_cores_em_par', 'mural_aparencia_faixa_sem_sub', 'mural_aparencia_nao_vazia') ORDER BY 1`)).map((r) => r.conname);
      expect(nomes).toEqual(["mural_aparencia_cores_em_par", "mural_aparencia_faixa_sem_sub", "mural_aparencia_nao_vazia"]);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): aparencia - permissao, modulo e RLS", () => {
  it("leitor = 42501 sem_permissao_pagina (salvar e limpar); modulo criacao desligado = 42501 modulo_desligado: criacao; outra loja nao le a tabela (RLS) nem muda a aparencia desta", async () => {
    await cena950(async (c, k) => {
      jDe(await salvaApar(c, k.editor, k));
      for (const f of [() => salvaApar(c, k.leitor, k, { rev: 1 }), () => limpaApar(c, k.leitor, k, { rev: 1 })]) {
        const e = erro(await f());
        expect(e.code).toBe("42501");
        expect(e.msg).toContain("sem_permissao_pagina");
      }
      expect(erro(await salvaApar(c, null, k))).toMatchObject({ code: "42501", msg: "Nao autenticado" });
      expect(erro(await limpaApar(c, null, k))).toMatchObject({ code: "42501", msg: "Nao autenticado" });
      // o leitor LE (so VER basta); a outra loja nao le nada
      const ler = (quem: string) => chama(c, quem, `SELECT count(*)::int AS n FROM public.mural_aparencia WHERE colecao_id = $1`, [k.colecao]);
      for (const [quem, n] of [[k.leitor, 1], [k.editor2, 1], [k.outraLoja, 0]] as const) {
        const r = await ler(quem);
        expect(r.ok && r.rows[0].n, quem).toBe(n);
      }
      // a outra loja nao muda nem limpa a desta (a colecao nem aparece para ela)
      expect(erro(await salvaApar(c, k.outraLoja, k, { rev: 1 }))).toMatchObject(INVALIDA("colecao"));
      expect(erro(await limpaApar(c, k.outraLoja, k, { rev: 1 }))).toMatchObject(INVALIDA("colecao"));
      expect((await aparenciaDe(c, k.colecao, k.subA, "painel")).rev).toBe(1);
      await modulo(c, "criacao", false);
      for (const user of [k.editor, k.leitor]) {
        for (const f of [() => salvaApar(c, user, k, { rev: 1 }), () => limpaApar(c, user, k, { rev: 1 })]) {
          const e = erro(await f());
          expect(e.code).toBe("42501");
          expect(e.msg).toContain("modulo_desligado: criacao");
        }
      }
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(1);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): aparencia - a subcolecao e a colecao apagadas", () => {
  it("apagar a subcolecao (salvar do OTB nao falha): a aparencia DELA some; a do painel Sem subcolecao e a da faixa ficam intactas; apagar a colecao apaga as 3", async () => {
    await cena950(async (c, k) => {
      jDe(await salvaApar(c, k.editor, k, { alvo: "painel", sub: k.subA, fundo: "#111111", titulo: "#222222" }));
      jDe(await salvaApar(c, k.editor, k, { alvo: "painel", sub: k.subB, fundo: "#333333", titulo: "#444444" }));
      jDe(await salvaApar(c, k.editor, k, { alvo: "painel", sub: null, fundo: "#555555", titulo: "#666666" }));
      jDe(await salvaApar(c, k.editor, k, { alvo: "faixa", sub: null, fundo: "#777777", titulo: "#888888" }));
      const nulo = await aparenciaDe(c, k.colecao, null, "painel");
      const faixa = await aparenciaDe(c, k.colecao, null, "faixa");
      const del = await direto(c, k.admin, `DELETE FROM public.colecao_subcolecoes WHERE id = $1`, [k.subA]);
      expect(del.ok ? "ok" : del.msg).toBe("ok");
      expect(await aparenciaDe(c, k.colecao, k.subA, "painel")).toBeUndefined();
      expect(await aparenciaDe(c, k.colecao, null, "painel")).toEqual(nulo);
      expect(await aparenciaDe(c, k.colecao, null, "faixa")).toEqual(faixa);
      expect((await aparenciaDe(c, k.colecao, k.subB, "painel")).cor_fundo).toBe("#333333");
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(3);
      // apagar a colecao apaga as 3 (colecao so deste caso: a da cena tem cards)
      const nova = (await um(c, `INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, 'MURAL aparencia cascata', 'poder_venda') RETURNING id`, [T])).id as string;
      const subN = (await um(c, `INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem, semanas, datas_semanas) VALUES ($1, $2, 'N', 0, '{1}', '{}'::jsonb) RETURNING id`, [T, nova])).id as string;
      jDe(await salvaApar(c, k.editor, k, { colecao: nova, alvo: "faixa", sub: null }));
      jDe(await salvaApar(c, k.editor, k, { colecao: nova, alvo: "painel", sub: null }));
      jDe(await salvaApar(c, k.editor, k, { colecao: nova, alvo: "painel", sub: subN }));
      expect(await nDe(c, "mural_aparencia", [nova])).toBe(3);
      const del2 = await direto(c, k.admin, `DELETE FROM public.colecoes WHERE id = $1`, [nova]);
      expect(del2.ok ? "ok" : del2.msg).toBe("ok");
      expect(await nDe(c, "mural_aparencia", [nova])).toBe(0);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): aparencia - auditoria", () => {
  it("auditoria: 1 registro por salvar e 1 por limpar, entidade Mural, autor = o usuario, com alvo, de e para; nenhum registro extra do gatilho", async () => {
    await cena950(async (c, k) => {
      const { id } = jDe<any>(await salvaApar(c, k.editor, k, { fundo: "#AA0000", titulo: "#00BB00", fonte: "outfit", tamanho: null }));
      jDe(await salvaApar(c, k.editor2, k, { fundo: null, titulo: null, fonte: "bebas", tamanho: "G", rev: 1 }));
      jDe(await limpaApar(c, k.admin, k, { rev: 2 }));
      const rows = await auditoriaDe(c, "mural_aparencia", [id]);
      expect(rows).toHaveLength(3); // nada do gatilho (calado dentro das RPCs)
      expect(rows.every((r) => r.entidade === "Mural" && r.acao === "editar" && r.verbo === "editou" && r.registro_id === id)).toBe(true);
      const por = (d: string) => rows.find((r) => r.descricao === d);
      const criou = por("Aparencia do Mural alterada") && rows.find((r) => r.descricao === "Aparencia do Mural alterada" && r.dados.de === null);
      const editou = rows.find((r) => r.descricao === "Aparencia do Mural alterada" && r.dados.de !== null);
      const limpou = por("Aparencia do Mural voltou ao padrao");
      expect(criou.user_id).toBe(k.editor);
      expect(criou.dados).toEqual({ alvo: "painel", colecao_id: k.colecao, subcolecao_id: k.subA, de: null, para: { cor_fundo: "#aa0000", cor_titulo: "#00bb00", fonte_titulo: "outfit", tamanho_titulo: null } });
      expect(editou.user_id).toBe(k.editor2);
      expect(editou.dados).toEqual({
        alvo: "painel", colecao_id: k.colecao, subcolecao_id: k.subA,
        de: { cor_fundo: "#aa0000", cor_titulo: "#00bb00", fonte_titulo: "outfit", tamanho_titulo: null },
        para: { cor_fundo: null, cor_titulo: null, fonte_titulo: "bebas", tamanho_titulo: "G" },
      });
      expect(limpou.user_id).toBe(k.admin);
      expect(limpou.dados).toEqual({ alvo: "painel", colecao_id: k.colecao, subcolecao_id: k.subA, de: { cor_fundo: null, cor_titulo: null, fonte_titulo: "bebas", tamanho_titulo: "G" } });
      // o `limpar` que nao tinha nada (sem linha, rev 0) nao audita
      jDe(await limpaApar(c, k.admin, k, { rev: 0 }));
      expect(await auditoriaDe(c, "mural_aparencia", [id])).toHaveLength(3);
    });
  });

  it("o silencio da auditoria nao vaza: depois do salvar, um UPDATE direto em mural_aparencia na mesma transacao gera registro do gatilho; a exclusao em cascata pela subcolecao tambem", async () => {
    await cena950(async (c, k) => {
      await c.query(`SELECT set_config('app.audit_silencio', 'outra_tabela_qualquer', true)`);
      const { id } = jDe<any>(await salvaApar(c, k.editor, k));
      expect((await um(c, `SELECT current_setting('app.audit_silencio', true) AS v`)).v).toBe("outra_tabela_qualquer");
      await c.query(`SELECT set_config('app.audit_silencio', '', true)`);
      jDe(await salvaApar(c, k.editor, k, { fonte: "outfit", rev: 1 }));
      expect((await um(c, `SELECT coalesce(current_setting('app.audit_silencio', true), '') AS v`)).v).toBe("");
      jDe(await limpaApar(c, k.editor, k, { alvo: "painel", sub: k.subA, rev: 2 }));
      expect((await um(c, `SELECT coalesce(current_setting('app.audit_silencio', true), '') AS v`)).v).toBe("");
      // 2 salvar + 1 limpar = 3 registros nomeados e NENHUM do gatilho
      expect(await auditoriaDe(c, "mural_aparencia", [id])).toHaveLength(3);
      // UPDATE direto: o gatilho registra (com o autor do JWT)
      const outra = jDe<any>(await salvaApar(c, k.editor, k, { alvo: "painel", sub: k.subB }));
      expect((await direto(c, k.admin, `UPDATE public.mural_aparencia SET fonte_titulo = 'caveat' WHERE id = $1`, [outra.id])).ok).toBe(true);
      const dir = (await auditoriaDe(c, "mural_aparencia", [outra.id])).filter((r) => r.descricao !== "Aparencia do Mural alterada");
      expect(dir).toHaveLength(1);
      expect(dir[0]).toMatchObject({ acao: "editar", user_id: k.admin });
      // a exclusao em cascata pela subcolecao (o OTB) tambem e registrada
      expect((await direto(c, k.admin, `DELETE FROM public.colecao_subcolecoes WHERE id = $1`, [k.subB])).ok).toBe(true);
      const cas = (await auditoriaDe(c, "mural_aparencia", [outra.id])).filter((r) => r.acao === "excluir");
      expect(cas).toHaveLength(1);
      expect(cas[0].user_id).toBe(k.admin);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): aparencia - privilegios", () => {
  it("_mural_salvar_aparencia_core e _mural_limpar_aparencia_core sem EXECUTE para PUBLIC, anon, authenticated; anon nao executa os wrappers; authenticated nao escreve direto", async () => {
    await cena950(async (c, k) => {
      for (const sig of [CORES.aparencia, CORES.limpar, GATILHOS.aparencia]) expect(await privilegios(c, sig), sig).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: false, pub: false });
      for (const sig of [SIG.aparencia, SIG.limpar]) expect(await privilegios(c, sig), sig).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: true, srv: true, pub: false });
      for (const [sql, p] of [
        [`SELECT public._mural_salvar_aparencia_core($1::uuid,$2::uuid,NULL,'faixa','#112233','#445566',NULL,NULL,0)`, [T, k.colecao]],
        [`SELECT public._mural_limpar_aparencia_core($1::uuid,$2::uuid,NULL,'faixa',0)`, [T, k.colecao]],
      ] as const) {
        const r = await chama(c, k.admin, sql, [...p]);
        expect(r.ok ? "passou" : r.code, sql).toBe("42501");
      }
      for (const sql of [`INSERT INTO public.mural_aparencia (tenant_id, colecao_id, alvo, fonte_titulo) VALUES ($1, $2, 'faixa', 'outfit')`, `UPDATE public.mural_aparencia SET rev = 9`, `DELETE FROM public.mural_aparencia`]) {
        const e = await chama(c, k.admin, sql, sql.startsWith("INSERT") ? [T, k.colecao] : []);
        expect(e.ok ? "passou" : e.code, sql).toBe("42501");
      }
      // anon: nem os wrappers (42501 permission denied)
      for (const sql of [`SELECT public.mural_salvar_aparencia($1::uuid,NULL,'faixa','#112233','#445566',NULL,NULL,0)`, `SELECT public.mural_limpar_aparencia($1::uuid,NULL,'faixa',0)`]) {
        await c.query("SAVEPOINT anon");
        await c.query("SET LOCAL ROLE anon");
        const r = await c.query(sql, [k.colecao]).then(() => "passou", (e: { code: string }) => e.code);
        await c.query("ROLLBACK TO SAVEPOINT anon");
        expect(r, sql).toBe("42501");
      }
      expect(TABELAS).toContain("mural_aparencia");
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): aparencia - o _down e o _down_drop", () => {
  it("_down neutraliza mural_salvar_aparencia e mural_limpar_aparencia (mural_desativado) e a linha gravada continua la; _down_drop apaga a tabela (com a confirmacao) e as funcoes; reaplicar a ida funciona", async () => {
    await cena950(async (c, k) => {
      jDe(await salvaApar(c, k.editor, k, { fonte: "caveat", fundo: "#101010", titulo: "#fafafa" }));
      await aplicarArquivo(c, A.down);
      for (const sig of [SIG.aparencia, SIG.limpar, CORES.aparencia, CORES.limpar]) expect((await um(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [sig])).d, sig).toContain(MARCA_NEUTRO);
      expect(erro(await salvaApar(c, k.editor, k, { rev: 1 }))).toMatchObject({ code: "P0001", msg: "mural_desativado" });
      expect(erro(await limpaApar(c, k.editor, k, { rev: 1 }))).toMatchObject({ code: "P0001", msg: "mural_desativado" });
      expect(await aparenciaDe(c, k.colecao, k.subA, "painel")).toMatchObject({ fonte_titulo: "caveat", cor_fundo: "#101010", rev: 1 });
      // o gatilho de unicidade segue la mas passa direto: 2o INSERT no mesmo alvo ENTRA enquanto o inverso esta aplicado
      expect((await direto(c, k.admin, `INSERT INTO public.mural_aparencia (tenant_id, colecao_id, subcolecao_id, alvo, fonte_titulo) VALUES ($1, $2, $3, 'painel', 'outfit')`, [T, k.colecao, k.subA])).ok).toBe(true);
      await c.query(`DELETE FROM public.mural_aparencia WHERE colecao_id = $1 AND fonte_titulo = 'outfit'`, [k.colecao]);
      // _down_drop: as funcoes caem; sem a confirmacao a tabela FICA
      await aplicarArquivo(c, A.downDrop);
      for (const sig of [SIG.aparencia, SIG.limpar, CORES.aparencia, CORES.limpar, GATILHOS.aparencia]) expect((await um(c, `SELECT to_regprocedure($1) IS NULL AS ausente`, [sig])).ausente, sig).toBe(true);
      expect(await nDe(c, "mural_aparencia", [k.colecao])).toBe(1);
      // com a confirmacao a tabela cai (as 4 caem: so ha um arquivo de DROP)
      await aplicarArquivo(c, A.mig);
      await aplicarArquivo(c, A.down);
      await c.query(`SELECT set_config('app.confirmo_apagar_mural_adesivos_referencias', 'sim', true)`);
      await aplicarArquivo(c, A.downDrop);
      await c.query(`SELECT set_config('app.confirmo_apagar_mural_adesivos_referencias', '', true)`);
      expect((await um(c, `SELECT to_regclass('public.mural_aparencia') IS NULL AS ausente`)).ausente).toBe(true);
      // reaplicar a ida cria tudo do zero e funciona
      await aplicarArquivo(c, A.mig);
      expect(await muralViva(c, "950000")).toBe(true);
      expect(jDe<any>(await salvaApar(c, k.editor, k)).rev).toBe(1);
    });
  });
});
