// MURAL em Estilo & Engenharia (Parte 2, Tarefa 11, BANCO) — as FOTOS DE REFERENCIA: `mural_referencias` (so as fotos SUBIDAS no Mural), `mural_referencias_arranjo` (ordem + escondidas, 1 linha por escopo)
// e a unica porta de escrita `mural_salvar_referencias` (migration 20261231950000_mural_adesivos_referencias). A corrida (2 conexoes) fica em mural-referencias-corrida.test.ts.
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); a migration entra DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i). Usuario COMUM (so o `admin` e tenant_admin).
// Contagens pelos ids da cena (a copia pode ter dados reais da previa). `created_at` da Auditoria e o now() da txn (igual nos registros do caso): acha-se cada um pela acao/tabela, nunca pela ordem.
import { describe, it, expect } from "vitest";
import { hasDb, ehBancoLocal, um } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, MARCA_NEUTRO, muralViva, chama, erro } from "./mural-helpers";
import { T, cena950, salvaRef, direto, modulo, jDe, linhas, nDe, arranjoDe, auditoriaDe, auditoriaDeTodas, privilegios, SIG, CORES, GATILHOS, TABELAS } from "./mural-adesivos-helpers";
import type { CenaMural } from "./mural-helpers";

const RODA = hasDb && ehBancoLocal();
const A = MURAL_ARQ["950000"];

/** Caminho de foto subida DESTA coleção (a pasta que a RPC exige). */
const mp = (k: CenaMural, nome: string, colecao: string = k.colecao): string => `${T}/mural/${colecao}/${nome}`;
const fotosDe = (c: import("pg").Client, colecao: string, sub: string | null) =>
  linhas(c, `SELECT id, path, enviado_por, enviado_por_nome, subcolecao_id FROM public.mural_referencias WHERE colecao_id = $1 AND subcolecao_id IS NOT DISTINCT FROM $2 ORDER BY path`, [colecao, sub]);

describe.skipIf(!RODA)("Mural (banco): fotos de referencia - o salvar e a ordem", () => {
  it("1o salvar (rev_base 0) cria o arranjo com rev 1 e devolve { rev: 1, removidos: [], adicionados: [] }", async () => {
    await cena950(async (c, k) => {
      const r = jDe<any>(await salvaRef(c, k.editor, k, { ordem: ["cards/a.jpg"], rev: 0 }));
      expect(r).toEqual({ rev: 1, removidos: [], adicionados: [] });
      const arr = await arranjoDe(c, k.colecao, k.subA);
      expect(arr).toMatchObject({ tenant_id: T, ordem: ["cards/a.jpg"], escondidas: [], rev: 1, atualizado_por: k.editor, atualizado_por_nome: "Mural editor" });
      // o 2o (rev_base 1) edita a MESMA linha
      expect(jDe<any>(await salvaRef(c, k.editor2, k, { ordem: ["cards/b.jpg", "cards/a.jpg"], rev: 1 })).rev).toBe(2);
      expect((await linhas(c, `SELECT id, ordem, rev, atualizado_por FROM public.mural_referencias_arranjo WHERE colecao_id = $1`, [k.colecao]))).toEqual([{ id: arr.id, ordem: ["cards/b.jpg", "cards/a.jpg"], rev: 2, atualizado_por: k.editor2 }]);
      // as listas vazias tambem salvam (o arranjo existe so para guardar a ordem)
      expect(jDe<any>(await salvaRef(c, k.editor, k, { rev: 2 })).rev).toBe(3);
      expect(await nDe(c, "mural_referencias", [k.colecao])).toBe(0);
    });
  });

  it("ordem mistura as duas fontes: caminho de card e caminho subido ficam na ordem enviada", async () => {
    await cena950(async (c, k) => {
      const m1 = mp(k, "m1.jpg");
      const ordem = ["cards/antigo.jpg", m1, `${T}/ref/b.jpg`];
      const r = jDe<any>(await salvaRef(c, k.editor, k, { ordem, adicionar: [m1] }));
      expect(r.rev).toBe(1);
      expect(r.removidos).toEqual([]);
      expect(r.adicionados).toHaveLength(1);
      expect(r.adicionados[0].path).toBe(m1);
      expect((await arranjoDe(c, k.colecao, k.subA)).ordem).toEqual(ordem);
      const fotos = await fotosDe(c, k.colecao, k.subA);
      expect(fotos).toHaveLength(1);
      expect(fotos[0]).toMatchObject({ id: r.adicionados[0].id, path: m1, enviado_por: k.editor, enviado_por_nome: "Mural editor" });
      // foto de card NUNCA ganha linha: so a subida
      expect(await nDe(c, "mural_referencias", [k.colecao])).toBe(1);
    });
  });

  it("caminho de card nao e validado: caminho antigo sem a pasta da loja e caminho que nenhum card tem sao aceitos em ordem e em escondidas", async () => {
    await cena950(async (c, k) => {
      const esquisitos = ["modelos/2025/velho.png", "so-o-nome.jpg", "../fora.jpg", "nada/a/ver com cards (1).webp", `${T}/ref/nunca-existiu.jpg`];
      const r = jDe<any>(await salvaRef(c, k.editor, k, { ordem: esquisitos.slice(0, 3), escondidas: esquisitos.slice(3) }));
      expect(r.rev).toBe(1);
      const arr = await arranjoDe(c, k.colecao, k.subA);
      expect(arr.ordem).toEqual(esquisitos.slice(0, 3));
      expect(arr.escondidas).toEqual(esquisitos.slice(3));
      expect(await nDe(c, "mural_referencias", [k.colecao])).toBe(0);
    });
  });

  it("adicionar sem citar na ordem: o caminho novo vai para o fim de ordem (na ordem em que vieram)", async () => {
    await cena950(async (c, k) => {
      const [m1, m2, m3] = [mp(k, "1.jpg"), mp(k, "2.jpg"), mp(k, "3.jpg")];
      const r = jDe<any>(await salvaRef(c, k.editor, k, { ordem: ["cards/a.jpg", m2, "cards/b.jpg"], adicionar: [m1, m2, m3] }));
      expect((await arranjoDe(c, k.colecao, k.subA)).ordem).toEqual(["cards/a.jpg", m2, "cards/b.jpg", m1, m3]);
      expect(r.adicionados.map((x: any) => x.path)).toEqual([m1, m2, m3]);
      // sem ordem nenhuma tambem: vao todos, na ordem
      const k2 = await salvaRef(c, k.editor, k, { sub: null, ordem: [], adicionar: [mp(k, "z.jpg"), mp(k, "y.jpg")] });
      expect((await arranjoDe(c, k.colecao, null)).ordem).toEqual([mp(k, "z.jpg"), mp(k, "y.jpg")]);
      expect(jDe<any>(k2).rev).toBe(1);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): fotos de referencia - esconder e mostrar", () => {
  it("esconder NAO toca o card: modelos.fotos_referencia fica igual antes e depois", async () => {
    await cena950(async (c, k) => {
      const foto = `${T}/modelos/${k.card}/ref1.jpg`;
      await c.query(`UPDATE public.modelos SET fotos_referencia = ARRAY[$2]::text[] WHERE id = $1`, [k.card, foto]);
      // a LINHA INTEIRA do card (rev, datas, tudo) fica igual
      const linhaDo = async () => (await um(c, `SELECT to_jsonb(m) AS j FROM public.modelos m WHERE m.id = $1`, [k.card])).j;
      const antes = await linhaDo();
      expect(antes.fotos_referencia).toEqual([foto]);
      jDe(await salvaRef(c, k.editor, k, { ordem: [], escondidas: [foto] }));
      expect(await linhaDo()).toEqual(antes);
      expect(await linhas(c, `SELECT 1 FROM public.audit_log WHERE tabela = 'modelos' AND registro_id = $1 AND acao = 'editar' AND created_at >= now() - interval '1 second' AND user_id = $2`, [k.card, k.editor])).toHaveLength(0);
      expect((await arranjoDe(c, k.colecao, k.subA)).escondidas).toEqual([foto]);
    });
  });

  it("mostrar de novo: salvar sem o caminho em _escondidas tira da lista; a auditoria traz voltou_a_mostrar", async () => {
    await cena950(async (c, k) => {
      const [f1, f2] = ["cards/um.jpg", "cards/dois.jpg"];
      jDe(await salvaRef(c, k.editor, k, { ordem: [f1, f2], escondidas: [] }));
      jDe(await salvaRef(c, k.editor, k, { ordem: [f2], escondidas: [f1], rev: 1 }));
      expect((await arranjoDe(c, k.colecao, k.subA)).escondidas).toEqual([f1]);
      jDe(await salvaRef(c, k.editor, k, { ordem: [f1, f2], escondidas: [], rev: 2 }));
      const arr = await arranjoDe(c, k.colecao, k.subA);
      expect(arr).toMatchObject({ ordem: [f1, f2], escondidas: [], rev: 3 });
      const rows = await auditoriaDe(c, "mural_referencias_arranjo", [arr.id]);
      expect(rows).toHaveLength(3);
      const mostrou = rows.find((r) => (r.dados.voltou_a_mostrar ?? []).length > 0);
      expect(mostrou.dados).toMatchObject({ voltou_a_mostrar: [f1], escondeu: [], adicionou: [], removeu: [], fotos_na_ordem: 2 });
      const escondeu = rows.find((r) => (r.dados.escondeu ?? []).length > 0);
      expect(escondeu.dados).toMatchObject({ escondeu: [f1], voltou_a_mostrar: [], fotos_na_ordem: 1 });
    });
  });

  it("caminho nas duas listas fica so em escondidas; listas chegam aparadas e sem repetidos", async () => {
    await cena950(async (c, k) => {
      jDe(
        await salvaRef(c, k.editor, k, {
          ordem: ["  a.jpg ", "b.jpg", "", "   ", "a.jpg", "c.jpg", "b.jpg", "d.jpg"],
          escondidas: [" c.jpg", "d.jpg ", "c.jpg", "", "e.jpg", "e.jpg"],
        }),
      );
      const arr = await arranjoDe(c, k.colecao, k.subA);
      expect(arr.ordem).toEqual(["a.jpg", "b.jpg"]); // c e d estao nas duas: ficam so em escondidas
      expect(arr.escondidas).toEqual(["c.jpg", "d.jpg", "e.jpg"]);
    });
  });

  it("esconder foto subida = mural_referencia_invalida: escondida (foto subida se EXCLUI, nao se esconde); nada e gravado", async () => {
    await cena950(async (c, k) => {
      const m1 = mp(k, "subida.jpg");
      jDe(await salvaRef(c, k.editor, k, { adicionar: [m1] }));
      // esconder uma ja gravada
      expect(erro(await salvaRef(c, k.editor, k, { escondidas: [m1], rev: 1 }))).toMatchObject({ code: "P0001", msg: "mural_referencia_invalida: escondida" });
      // esconder uma que esta entrando agora
      const m2 = mp(k, "outra.jpg");
      expect(erro(await salvaRef(c, k.editor, k, { adicionar: [m2], escondidas: [m2], rev: 1 }))).toMatchObject({ msg: "mural_referencia_invalida: escondida" });
      // a foto subida de OUTRO escopo da loja tambem nao se esconde
      expect(erro(await salvaRef(c, k.editor, k, { sub: k.subB, escondidas: [m1] }))).toMatchObject({ msg: "mural_referencia_invalida: escondida" });
      expect(await nDe(c, "mural_referencias", [k.colecao])).toBe(1);
      expect(await nDe(c, "mural_referencias_arranjo", [k.colecao])).toBe(1);
      expect((await arranjoDe(c, k.colecao, k.subA)).rev).toBe(1);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): fotos de referencia - adicionar e remover", () => {
  it("adicionar: caminho fora de <tenant>/mural/<colecao>/, de outra loja, de outra colecao ou repetido = mural_path_invalido e nada e gravado", async () => {
    await cena950(async (c, k) => {
      const ruins = [
        "solto.jpg",
        `${T}/mural/solto.jpg`,
        `${T}/modelos/${k.card}/x.jpg`,
        `${k.outraLojaId}/mural/${k.colecao}/x.jpg`, // outra loja
        `${T}/mural/${k.colecaoOutra}/x.jpg`, // outra colecao
        `${T}/mural/${k.colecao}/`, // a pasta, sem arquivo
        `${T}/mural/${k.colecao}/../${k.colecaoOutra}/x.jpg`, // sobe de pasta
        `${T}/mural/${k.colecao}/a/../../x.jpg`,
        `${T}/mural/${k.colecao}`, // sem a barra
        `${T.toUpperCase()}/mural/${k.colecao}/x.jpg`,
      ];
      for (const p of ruins) {
        expect(erro(await salvaRef(c, k.editor, k, { ordem: ["cards/a.jpg"], adicionar: [p] })), p).toMatchObject({ code: "P0001", msg: "mural_path_invalido" });
      }
      // um caminho bom junto de um ruim: nada entra
      expect(erro(await salvaRef(c, k.editor, k, { adicionar: [mp(k, "bom.jpg"), "ruim.jpg"] }))).toMatchObject({ msg: "mural_path_invalido" });
      expect(await nDe(c, "mural_referencias", [k.colecao])).toBe(0);
      expect(await arranjoDe(c, k.colecao, k.subA)).toBeUndefined();
      // repetido: o MESMO caminho ja gravado (em qualquer escopo da loja) nao entra de novo
      const m1 = mp(k, "unica.jpg");
      jDe(await salvaRef(c, k.editor, k, { adicionar: [m1] }));
      expect(erro(await salvaRef(c, k.editor2, k, { adicionar: [m1], rev: 1 }))).toMatchObject({ msg: "mural_path_invalido" });
      expect(erro(await salvaRef(c, k.editor2, k, { sub: k.subB, adicionar: [m1] }))).toMatchObject({ msg: "mural_path_invalido" });
      expect(await nDe(c, "mural_referencias", [k.colecao])).toBe(1);
      // um nome com ponto e dois pontos que NAO e `..` e aceito
      expect((await salvaRef(c, k.editor, k, { adicionar: [mp(k, "foto..final.jpg"), mp(k, "v1.0.2.png")], rev: 1 })).ok).toBe(true);
    });
  });

  it("remover: apaga a linha, devolve o path em removidos e tira o caminho de ordem; id de outro escopo ou de outra loja = P0002 nao_encontrado: mural_referencia", async () => {
    await cena950(async (c, k) => {
      const [m1, m2] = [mp(k, "1.jpg"), mp(k, "2.jpg")];
      const ids = jDe<any>(await salvaRef(c, k.editor, k, { ordem: ["cards/a.jpg", m1, m2], adicionar: [m1, m2] })).adicionados as Array<{ id: string; path: string }>;
      const id1 = ids.find((x) => x.path === m1)!.id;
      // remover uma: sai da tabela, entra em removidos, sai da ordem
      const r = jDe<any>(await salvaRef(c, k.editor2, k, { ordem: ["cards/a.jpg", m1, m2], remover: [id1], rev: 1 }));
      expect(r).toEqual({ rev: 2, removidos: [m1], adicionados: [] });
      expect((await arranjoDe(c, k.colecao, k.subA)).ordem).toEqual(["cards/a.jpg", m2]);
      expect((await fotosDe(c, k.colecao, k.subA)).map((x) => x.path)).toEqual([m2]);
      // id inexistente, repetido na lista (conta uma vez) e o mesmo id de novo (ja removido)
      expect(erro(await salvaRef(c, k.editor, k, { remover: [id1], rev: 2 }))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_referencia" });
      expect(erro(await salvaRef(c, k.editor, k, { remover: ["00000000-0000-4000-8000-0000000000cc"], rev: 2 }))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_referencia" });
      // id de OUTRO escopo da mesma colecao
      const outro = jDe<any>(await salvaRef(c, k.editor, k, { sub: k.subB, adicionar: [mp(k, "b.jpg")] })).adicionados[0].id as string;
      expect(erro(await salvaRef(c, k.editor, k, { remover: [outro], rev: 2 }))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_referencia" });
      // id de OUTRA loja (a linha existe, mas nao e desta loja)
      const deOutra = (
        await um(c, `INSERT INTO public.mural_referencias (tenant_id, colecao_id, subcolecao_id, path) VALUES ($1, $2, NULL, $3) RETURNING id`, [k.outraLojaId, k.colecaoOutraLoja, `${k.outraLojaId}/mural/${k.colecaoOutraLoja}/o.jpg`])
      ).id as string;
      expect(erro(await salvaRef(c, k.editor, k, { remover: [deOutra], rev: 2 }))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_referencia" });
      expect(erro(await salvaRef(c, k.editor, k, { sub: null, remover: [deOutra], rev: 0 }))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_referencia" });
      // tudo isso nao mexeu em nada
      expect((await arranjoDe(c, k.colecao, k.subA)).rev).toBe(2);
      expect(await um(c, `SELECT count(*)::int AS n FROM public.mural_referencias WHERE id = ANY($1::uuid[])`, [[outro, deOutra, ids.find((x) => x.path === m2)!.id]])).toEqual({ n: 3 });
    });
  });

  it("remover e adicionar o MESMO caminho na mesma chamada: a linha nova substitui a velha; o caminho NAO sai em removidos (a tela nao apaga o arquivo) e fica onde a ordem enviada o poe", async () => {
    await cena950(async (c, k) => {
      const [m1, m2] = [mp(k, "volta.jpg"), mp(k, "sai.jpg")];
      const ini = jDe<any>(await salvaRef(c, k.editor, k, { ordem: ["cards/a.jpg", m1, "cards/b.jpg", m2], adicionar: [m1, m2] })).adicionados as Array<{ id: string; path: string }>;
      const id1 = ini.find((x) => x.path === m1)!.id;
      const id2 = ini.find((x) => x.path === m2)!.id;
      // m1 sai e volta na mesma chamada; m2 sai de vez
      const r = jDe<any>(await salvaRef(c, k.editor2, k, { ordem: ["cards/a.jpg", m1, "cards/b.jpg", m2], remover: [id1, id2], adicionar: [m1], rev: 1 }));
      // so o arquivo que ninguem mais usa vai para o bucket-apagar: o de m1 continua em uso pela linha nova
      expect(r.removidos).toEqual([m2]);
      expect(r.adicionados).toHaveLength(1);
      expect(r.adicionados[0].path).toBe(m1);
      expect(r.adicionados[0].id).not.toBe(id1);
      // a linha existe (so a nova); a velha de m1 e a de m2 se foram
      expect((await fotosDe(c, k.colecao, k.subA)).map((x) => x.id)).toEqual([r.adicionados[0].id]);
      // m1 NAO cai para o fim: fica na posicao que o arranjo enviado deu; m2 (removida de vez) sai da ordem
      expect((await arranjoDe(c, k.colecao, k.subA)).ordem).toEqual(["cards/a.jpg", m1, "cards/b.jpg"]);
      // a Auditoria conta a verdade: as duas linhas sairam e a m1 entrou
      const arr = await arranjoDe(c, k.colecao, k.subA);
      const reg = (await auditoriaDeTodas(c, [arr.id])).find((x) => x.user_id === k.editor2);
      expect([...reg.dados.removeu].sort()).toEqual([m1, m2].sort());
      expect(reg.dados.adicionou).toEqual([m1]);
    });
  });

  it("remover e adicionar o MESMO caminho sem citar na ordem: vai para o fim como qualquer adicionada; e uma foto subida continua sem poder ficar em escondidas", async () => {
    await cena950(async (c, k) => {
      const m1 = mp(k, "volta2.jpg");
      const id1 = jDe<any>(await salvaRef(c, k.editor, k, { ordem: [m1, "cards/a.jpg"], adicionar: [m1] })).adicionados[0].id as string;
      const r = jDe<any>(await salvaRef(c, k.editor, k, { ordem: ["cards/a.jpg"], remover: [id1], adicionar: [m1], rev: 1 }));
      expect(r.removidos).toEqual([]);
      expect((await arranjoDe(c, k.colecao, k.subA)).ordem).toEqual(["cards/a.jpg", m1]);
      const id2 = r.adicionados[0].id as string;
      // o caminho que fica (a linha nova) nao pode estar em escondidas: recusa e nada muda
      expect(erro(await salvaRef(c, k.editor, k, { escondidas: [m1], remover: [id2], adicionar: [m1], rev: 2 }))).toMatchObject({ code: "P0001", msg: "mural_referencia_invalida: escondida" });
      expect((await arranjoDe(c, k.colecao, k.subA)).rev).toBe(2);
      expect((await fotosDe(c, k.colecao, k.subA)).map((x) => x.id)).toEqual([id2]);
    });
  });

  it("remover tambem tira o caminho de escondidas (o arquivo nao existe mais)", async () => {
    await cena950(async (c, k) => {
      const m1 = mp(k, "x.jpg");
      const id1 = jDe<any>(await salvaRef(c, k.editor, k, { adicionar: [m1] })).adicionados[0].id as string;
      jDe(await salvaRef(c, k.editor, k, { escondidas: ["cards/a.jpg", m1], remover: [id1], rev: 1 }));
      expect((await arranjoDe(c, k.colecao, k.subA)).escondidas).toEqual(["cards/a.jpg"]);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): fotos de referencia - versao, limites e escopo", () => {
  it("rev velho = P0409 conflito_versao: mural_referencias e nada muda (nem ordem, nem linhas de foto); rev_base diferente de 0 sem arranjo tambem", async () => {
    await cena950(async (c, k) => {
      // sem arranjo: rev_base 0 e o unico valido
      for (const rev of [1, 5, null]) expect(erro(await salvaRef(c, k.editor, k, { adicionar: [mp(k, "n.jpg")], rev })), String(rev)).toMatchObject({ code: "P0409", msg: "conflito_versao: mural_referencias" });
      expect(await nDe(c, "mural_referencias", [k.colecao])).toBe(0);
      expect(await arranjoDe(c, k.colecao, k.subA)).toBeUndefined();
      const m1 = mp(k, "a.jpg");
      jDe(await salvaRef(c, k.editor, k, { ordem: ["x.jpg"], adicionar: [m1] }));
      jDe(await salvaRef(c, k.editor, k, { ordem: ["y.jpg", "x.jpg"], rev: 1 })); // rev 2
      const antes = { arr: await arranjoDe(c, k.colecao, k.subA), fotos: await fotosDe(c, k.colecao, k.subA) };
      for (const rev of [0, 1, 3, null]) {
        expect(erro(await salvaRef(c, k.editor2, k, { ordem: ["perdido.jpg"], escondidas: ["z.jpg"], adicionar: [mp(k, "novo.jpg")], remover: [antes.fotos[0].id], rev })), String(rev)).toMatchObject({ code: "P0409", msg: "conflito_versao: mural_referencias" });
      }
      expect({ arr: await arranjoDe(c, k.colecao, k.subA), fotos: await fotosDe(c, k.colecao, k.subA) }).toEqual(antes);
    });
  });

  it("501 caminhos em _ordem ou 51 em _adicionar = mural_referencias_limite (e 500 / 50 passam)", async () => {
    await cena950(async (c, k) => {
      const muitos = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i));
      expect(erro(await salvaRef(c, k.editor, k, { ordem: muitos(501, (i) => `cards/${i}.jpg`) }))).toMatchObject({ code: "P0001", msg: "mural_referencias_limite" });
      expect(erro(await salvaRef(c, k.editor, k, { escondidas: muitos(501, (i) => `cards/${i}.jpg`) }))).toMatchObject({ msg: "mural_referencias_limite" });
      expect(erro(await salvaRef(c, k.editor, k, { adicionar: muitos(51, (i) => mp(k, `${i}.jpg`)) }))).toMatchObject({ msg: "mural_referencias_limite" });
      expect(erro(await salvaRef(c, k.editor, k, { ordem: ["x/" + "a".repeat(1000) + ".jpg"] }))).toMatchObject({ msg: "mural_referencias_limite" }); // caminho gigante
      expect(erro(await salvaRef(c, k.editor, k, { ordem: muitos(5001, () => "mesmo.jpg") }))).toMatchObject({ msg: "mural_referencias_limite" }); // a lista crua tem teto
      expect(await nDe(c, "mural_referencias", [k.colecao])).toBe(0);
      expect(await arranjoDe(c, k.colecao, k.subA)).toBeUndefined();
      // repetidos viram um so ANTES de contar
      expect((await salvaRef(c, k.editor, k, { ordem: muitos(600, () => "mesmo.jpg") })).ok).toBe(true);
      // 500 e 50 passam
      const r = jDe<any>(await salvaRef(c, k.editor, k, { sub: k.subB, ordem: muitos(500, (i) => `cards/${i}.jpg`), escondidas: muitos(500, (i) => `outros/${i}.jpg`), adicionar: muitos(50, (i) => mp(k, `${i}.jpg`)) }));
      expect(r.adicionados).toHaveLength(50);
      expect((await arranjoDe(c, k.colecao, k.subB)).ordem).toHaveLength(550);
    });
  });

  it("escopo sem subcolecao (subcolecao_id NULL) tem arranjo proprio; 2a linha direta no mesmo escopo = mural_referencias_arranjo_duplicado", async () => {
    await cena950(async (c, k) => {
      jDe(await salvaRef(c, k.editor, k, { sub: k.subA, ordem: ["a.jpg"] }));
      jDe(await salvaRef(c, k.editor, k, { sub: null, ordem: ["sem-sub.jpg"] }));
      jDe(await salvaRef(c, k.editor, k, { sub: k.subB, ordem: ["b.jpg"] }));
      expect(await nDe(c, "mural_referencias_arranjo", [k.colecao])).toBe(3);
      expect((await arranjoDe(c, k.colecao, null)).ordem).toEqual(["sem-sub.jpg"]);
      // mexer no escopo NULL nao toca os outros
      jDe(await salvaRef(c, k.editor, k, { sub: null, ordem: ["so-no-nulo.jpg"], rev: 1 }));
      expect((await arranjoDe(c, k.colecao, k.subA)).ordem).toEqual(["a.jpg"]);
      // 2a linha direta: com subcolecao e com subcolecao NULL (o UNIQUE nao seguraria o nulo: o gatilho segura)
      for (const sub of [k.subA, null]) {
        const e = await direto(c, k.admin, `INSERT INTO public.mural_referencias_arranjo (tenant_id, colecao_id, subcolecao_id) VALUES ($1, $2, $3)`, [T, k.colecao, sub]);
        expect(e.ok, String(sub)).toBe(false);
        expect(e.ok ? "" : e.code + " " + e.msg).toBe("P0001 mural_referencias_arranjo_duplicado");
      }
      expect(await nDe(c, "mural_referencias_arranjo", [k.colecao])).toBe(3);
      // sem UNIQUE na tabela (a regra do embed): a unicidade e do gatilho
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'public.mural_referencias_arranjo'::regclass AND contype = 'u'`)).toEqual({ n: 0 });
      // outra colecao pode ter o mesmo escopo NULL
      expect((await direto(c, k.admin, `INSERT INTO public.mural_referencias_arranjo (tenant_id, colecao_id, subcolecao_id) VALUES ($1, $2, NULL)`, [T, k.colecaoOutra])).ok).toBe(true);
    });
  });

  it("subcolecao de outra colecao = mural_referencia_invalida: subcolecao; colecao de outra loja = mural_referencia_invalida: colecao", async () => {
    await cena950(async (c, k) => {
      expect(erro(await salvaRef(c, k.editor, k, { sub: k.subOutra }))).toMatchObject({ code: "P0001", msg: "mural_referencia_invalida: subcolecao" });
      expect(erro(await salvaRef(c, k.editor, k, { colecao: k.colecaoOutraLoja, sub: null }))).toMatchObject({ code: "P0001", msg: "mural_referencia_invalida: colecao" });
      expect(erro(await salvaRef(c, k.editor, k, { colecao: "00000000-0000-4000-8000-0000000000dd", sub: null }))).toMatchObject({ msg: "mural_referencia_invalida: colecao" });
      expect(erro(await salvaRef(c, k.editor, k, { colecao: null, sub: null }))).toMatchObject({ code: "P0001" });
      // a colecao de outra loja nao e alcancada nem por quem e dela: a RPC so enxerga a PROPRIA loja do usuario
      expect(erro(await salvaRef(c, k.outraLoja, k, { colecao: k.colecao, sub: null }))).toMatchObject({ msg: "mural_referencia_invalida: colecao" });
      expect(await nDe(c, "mural_referencias_arranjo", [k.colecao, k.colecaoOutra, k.colecaoOutraLoja])).toBe(0);
    });
  });

  it("apagar a subcolecao (salvar do OTB nao falha): as fotos subidas ficam com subcolecao_id NULL, o arranjo DELA some e o arranjo que ja existia no escopo NULL fica intacto", async () => {
    await cena950(async (c, k) => {
      const mA = mp(k, "da-a.jpg");
      const mB = mp(k, "da-b.jpg");
      jDe(await salvaRef(c, k.editor, k, { sub: k.subA, ordem: ["cards/a.jpg", mA], escondidas: ["cards/esc.jpg"], adicionar: [mA] }));
      jDe(await salvaRef(c, k.editor, k, { sub: k.subB, ordem: [mB], adicionar: [mB] }));
      jDe(await salvaRef(c, k.editor, k, { sub: null, ordem: ["sem-sub.jpg"] }));
      const nulo = await arranjoDe(c, k.colecao, null);
      const del = await direto(c, k.admin, `DELETE FROM public.colecao_subcolecoes WHERE id = $1`, [k.subA]);
      expect(del.ok ? "ok" : del.msg).toBe("ok");
      expect(await arranjoDe(c, k.colecao, k.subA)).toBeUndefined(); // o arranjo dela some
      expect(await arranjoDe(c, k.colecao, null)).toEqual(nulo); // o do escopo NULL fica intacto
      expect((await arranjoDe(c, k.colecao, k.subB)).ordem).toEqual([mB]);
      // a foto subida fica: sem subcolecao (vai para o painel "Sem subcolecao"); a da B segue na B
      const fotos = await linhas(c, `SELECT path, subcolecao_id FROM public.mural_referencias WHERE colecao_id = $1 ORDER BY path`, [k.colecao]);
      expect(fotos).toEqual([{ path: mA, subcolecao_id: null }, { path: mB, subcolecao_id: k.subB }]);
      // a foto orfa agora se remove pelo escopo NULL
      const idA = (await linhas(c, `SELECT id FROM public.mural_referencias WHERE path = $1`, [mA]))[0].id as string;
      expect(jDe<any>(await salvaRef(c, k.editor, k, { sub: null, ordem: ["sem-sub.jpg", mA], remover: [idA], rev: 1 })).removidos).toEqual([mA]);
      // apagar a colecao leva tudo (cascata); colecao so deste caso
      const nova = (await um(c, `INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, 'MURAL ref cascata', 'poder_venda') RETURNING id`, [T])).id as string;
      jDe(await salvaRef(c, k.editor, k, { colecao: nova, sub: null, ordem: ["q.jpg"], adicionar: [mp(k, "q.jpg", nova)] }));
      expect((await direto(c, k.admin, `DELETE FROM public.colecoes WHERE id = $1`, [nova])).ok).toBe(true);
      expect(await nDe(c, "mural_referencias", [nova])).toBe(0);
      expect(await nDe(c, "mural_referencias_arranjo", [nova])).toBe(0);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): fotos de referencia - permissao, modulo e RLS", () => {
  it("leitor = 42501 sem_permissao_pagina; modulo criacao desligado = 42501 modulo_desligado: criacao; outra loja nao le as 2 tabelas (RLS)", async () => {
    await cena950(async (c, k) => {
      const m1 = mp(k, "p.jpg");
      jDe(await salvaRef(c, k.editor, k, { ordem: [m1], adicionar: [m1] }));
      const e = erro(await salvaRef(c, k.leitor, k, { ordem: ["x.jpg"], rev: 1 }));
      expect(e.code).toBe("42501");
      expect(e.msg).toContain("sem_permissao_pagina");
      expect(erro(await salvaRef(c, null, k))).toMatchObject({ code: "42501", msg: "Nao autenticado" });
      // o leitor LE as 2 tabelas (so VER basta); a outra loja nao le nada
      for (const t of ["mural_referencias", "mural_referencias_arranjo"]) {
        const sql = `SELECT count(*)::int AS n FROM public.${t} WHERE colecao_id = $1`;
        for (const [quem, esperado] of [[k.leitor, 1], [k.editor2, 1], [k.outraLoja, 0]] as const) {
          const r = await chama(c, quem, sql, [k.colecao]);
          expect(r.ok && r.rows[0].n, `${t} ${quem}`).toBe(esperado);
        }
      }
      await modulo(c, "criacao", false);
      for (const user of [k.editor, k.leitor]) {
        const m = erro(await salvaRef(c, user, k, { rev: 1 }));
        expect(m.code).toBe("42501");
        expect(m.msg).toContain("modulo_desligado: criacao");
      }
      expect((await arranjoDe(c, k.colecao, k.subA)).rev).toBe(1);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): fotos de referencia - auditoria", () => {
  it("auditoria: 1 registro por salvar, entidade Mural, autor = o usuario, com escondeu/voltou_a_mostrar/adicionou/removeu; nenhum registro extra do gatilho", async () => {
    await cena950(async (c, k) => {
      const m1 = mp(k, "a.jpg");
      const r1 = jDe<any>(await salvaRef(c, k.editor, k, { ordem: ["cards/a.jpg", m1], escondidas: ["cards/esc.jpg"], adicionar: [m1] }));
      const arr = await arranjoDe(c, k.colecao, k.subA);
      const idFoto = r1.adicionados[0].id as string;
      const r2 = jDe<any>(await salvaRef(c, k.editor2, k, { ordem: ["cards/a.jpg"], escondidas: ["cards/outra.jpg"], remover: [idFoto], rev: 1 }));
      expect(r2.removidos).toEqual([m1]);
      const rows = await auditoriaDeTodas(c, [arr.id, idFoto]);
      // 2 salvamentos = 2 registros; nada do gatilho das 2 tabelas (que fica calado dentro da RPC)
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.entidade === "Mural" && r.tabela === "mural_referencias_arranjo" && r.registro_id === arr.id && r.acao === "editar" && r.verbo === "editou")).toBe(true);
      expect(rows.every((r) => r.descricao === "Fotos de referencia do Mural reorganizadas")).toBe(true);
      const primeiro = rows.find((r) => r.user_id === k.editor);
      const segundo = rows.find((r) => r.user_id === k.editor2);
      expect(primeiro.dados).toEqual({ colecao_id: k.colecao, subcolecao_id: k.subA, fotos_na_ordem: 2, escondeu: ["cards/esc.jpg"], voltou_a_mostrar: [], adicionou: [m1], removeu: [] });
      expect(segundo.dados).toEqual({ colecao_id: k.colecao, subcolecao_id: k.subA, fotos_na_ordem: 1, escondeu: ["cards/outra.jpg"], voltou_a_mostrar: ["cards/esc.jpg"], adicionou: [], removeu: [m1] });
      // nenhum registro por linha da tabela de fotos
      expect(await linhas(c, `SELECT 1 FROM public.audit_log WHERE tabela = 'mural_referencias' AND registro_id = $1`, [idFoto])).toHaveLength(0);
    });
  });

  it("o silencio da auditoria nao vaza: depois do salvar, um INSERT direto em mural_referencias na mesma transacao gera registro do gatilho (e a configuracao de antes volta)", async () => {
    await cena950(async (c, k) => {
      // com a configuracao ja preenchida por outro passo da transacao: o valor de antes volta inteiro
      await c.query(`SELECT set_config('app.audit_silencio', 'outra_tabela_qualquer', true)`);
      jDe(await salvaRef(c, k.editor, k, { ordem: ["a.jpg"], adicionar: [mp(k, "s.jpg")] }));
      expect((await um(c, `SELECT current_setting('app.audit_silencio', true) AS v`)).v).toBe("outra_tabela_qualquer");
      await c.query(`SELECT set_config('app.audit_silencio', '', true)`);
      jDe(await salvaRef(c, k.editor, k, { ordem: ["b.jpg"], rev: 1 }));
      expect((await um(c, `SELECT coalesce(current_setting('app.audit_silencio', true), '') AS v`)).v).toBe("");
      // INSERT e UPDATE e DELETE diretos agora SAO registrados pelo gatilho, com o autor
      const ins = await direto(c, k.admin, `INSERT INTO public.mural_referencias (tenant_id, colecao_id, subcolecao_id, path) VALUES ($1, $2, $3, $4) RETURNING id`, [T, k.colecao, k.subA, mp(k, "direta.jpg")]);
      const id = (ins.ok ? ins.rows[0].id : "") as string;
      expect(id).toBeTruthy();
      expect((await direto(c, k.admin, `UPDATE public.mural_referencias_arranjo SET ordem = ARRAY['direta']::text[] WHERE colecao_id = $1 AND subcolecao_id = $2`, [k.colecao, k.subA])).ok).toBe(true);
      expect((await direto(c, k.admin, `DELETE FROM public.mural_referencias WHERE id = $1`, [id])).ok).toBe(true);
      const f = await auditoriaDe(c, "mural_referencias", [id]);
      expect(f.map((r) => r.acao).sort()).toEqual(["criar", "excluir"]);
      expect(f.every((r) => r.user_id === k.admin)).toBe(true);
      const arr = await arranjoDe(c, k.colecao, k.subA);
      const a = await auditoriaDe(c, "mural_referencias_arranjo", [arr.id]);
      // 2 salvamentos nomeados (com a descricao propria da RPC) + 1 UPDATE direto (o do gatilho, sem essa descricao)
      expect(a.map((r) => r.acao)).toEqual(["editar", "editar", "editar"]);
      expect(a.filter((r) => r.descricao === "Fotos de referencia do Mural reorganizadas")).toHaveLength(2);
      expect(a.filter((r) => r.descricao !== "Fotos de referencia do Mural reorganizadas")).toHaveLength(1);
      // (o INSERT do arranjo dentro da RPC nao gerou o registro `criar` do gatilho: calado)
      expect(a.some((r) => r.acao === "criar")).toBe(false);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): fotos de referencia - privilegios, tabelas e RLS", () => {
  it("privilegios: os _core nao tem EXECUTE para PUBLIC, anon, authenticated; anon nao executa nenhum wrapper; authenticated nao escreve direto nas 4 tabelas", async () => {
    await cena950(async (c, k) => {
      for (const sig of [CORES.adesivo, CORES.excluir, CORES.referencias, CORES.aparencia, CORES.limpar, GATILHOS.arranjo, GATILHOS.aparencia]) {
        expect(await privilegios(c, sig), sig).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: false, pub: false });
      }
      for (const sig of [SIG.adesivo, SIG.excluir, SIG.referencias, SIG.aparencia, SIG.limpar]) {
        expect(await privilegios(c, sig), sig).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: true, srv: true, pub: false });
      }
      // chamar o _core direto como authenticated: sem permissao
      const r = await chama(c, k.editor, `SELECT public._mural_salvar_referencias_core($1::uuid,$2::uuid,NULL,'{}','{}','{}','{}',0)`, [T, k.colecao]);
      expect(r.ok ? "passou" : r.code).toBe("42501");
      // authenticated nao escreve direto em nenhuma das 4 tabelas
      const ins: Record<string, string> = {
        mural_adesivos: `INSERT INTO public.mural_adesivos (tenant_id, colecao_id, x, y, texto, cor) VALUES ($1, $2, 1, 1, 'x', 'rosa')`,
        mural_referencias: `INSERT INTO public.mural_referencias (tenant_id, colecao_id, path) VALUES ($1, $2, 'x')`,
        mural_referencias_arranjo: `INSERT INTO public.mural_referencias_arranjo (tenant_id, colecao_id) VALUES ($1, $2)`,
        mural_aparencia: `INSERT INTO public.mural_aparencia (tenant_id, colecao_id, alvo, fonte_titulo) VALUES ($1, $2, 'painel', 'outfit')`,
      };
      for (const t of TABELAS) {
        for (const sql of [ins[t], `UPDATE public.${t} SET tenant_id = tenant_id`, `DELETE FROM public.${t}`, `TRUNCATE public.${t}`]) {
          const e = await chama(c, k.admin, sql, sql.startsWith("INSERT") ? [T, k.colecao] : []);
          expect(e.ok ? "passou" : e.code, sql).toBe("42501");
        }
        expect(await um(c, `SELECT has_table_privilege('anon', $1, 'SELECT') AS a, has_table_privilege('authenticated', $1, 'SELECT') AS u, has_table_privilege('authenticated', $1, 'INSERT') AS i`, ["public." + t])).toEqual({ a: false, u: true, i: false });
      }
    });
  });

  it("as 4 tabelas estao na publicacao supabase_realtime e a policy de SELECT e permissiva (1 por tabela, por loja)", async () => {
    await cena950(async (c) => {
      for (const t of TABELAS) {
        expect((await um(c, `SELECT count(*)::int AS n FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = $1`, [t])).n, t).toBe(1);
        const pol = await linhas(c, `SELECT policyname, cmd, permissive, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = $1`, [t]);
        expect(pol, t).toHaveLength(1);
        expect(pol[0], t).toMatchObject({ policyname: `${t}_sel`, cmd: "SELECT", permissive: "PERMISSIVE" });
        expect(pol[0].qual, t).toContain("get_user_tenant_id()");
        expect(await um(c, `SELECT c.relrowsecurity AS rls, c.relreplident AS ri FROM pg_class c WHERE c.oid = $1::regclass`, ["public." + t]), t).toEqual({ rls: true, ri: "f" });
        expect((await um(c, `SELECT count(*)::int AS n FROM pg_trigger g WHERE g.tgrelid = $1::regclass AND g.tgname = $2 AND NOT g.tgisinternal AND g.tgenabled = 'O'`, ["public." + t, "audit_" + t])).n, t).toBe(1);
      }
    });
  });

  it("indices planos nas colunas de FK e de escopo (sem UNIQUE: a regra do embed)", async () => {
    await cena950(async (c) => {
      const idx = async (t: string) => (await linhas(c, `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = $1`, [t])).map((r) => r.indexdef as string).join("\n");
      expect(await idx("mural_referencias")).toContain("(colecao_id)");
      expect(await idx("mural_referencias")).toContain("(subcolecao_id)");
      expect(await idx("mural_referencias_arranjo")).toContain("(colecao_id, subcolecao_id)");
      for (const t of TABELAS) expect(await idx(t), t).not.toMatch(/UNIQUE INDEX (?!.*_pkey)/);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): fotos de referencia - a migration, o _down e o _down_drop", () => {
  it("_down neutraliza as 5 RPCs e deixa as tabelas; _down_drop apaga; reaplicar a ida funciona", async () => {
    await cena950(async (c, k) => {
      const m1 = mp(k, "d.jpg");
      jDe(await salvaRef(c, k.editor, k, { ordem: ["cards/a.jpg", m1], adicionar: [m1] }));
      await aplicarArquivo(c, A.down);
      expect(await muralViva(c, "950000")).toBe(false);
      for (const sig of [...Object.values(SIG), ...Object.values(CORES)]) {
        expect((await um(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [sig])).d, sig).toContain(MARCA_NEUTRO);
      }
      expect(erro(await salvaRef(c, k.editor, k, { rev: 1 }))).toMatchObject({ code: "P0001", msg: "mural_desativado" });
      // os gatilhos de unicidade ficam, mas passam direto; os dados e as 4 tabelas ficam
      expect((await arranjoDe(c, k.colecao, k.subA)).ordem).toEqual(["cards/a.jpg", m1]);
      expect(await nDe(c, "mural_referencias", [k.colecao])).toBe(1);
      for (const t of TABELAS) expect((await um(c, `SELECT to_regclass($1) IS NOT NULL AS ok`, ["public." + t])).ok, t).toBe(true);
      // a _auditoria_area volta ao texto de antes (md5 da 650000) e o prefixo mural_ deixa de valer
      expect((await um(c, `SELECT md5(pg_get_functiondef('public._auditoria_area(text)'::regprocedure)) AS m`)).m).toBe("e961103cf0f1f5c2ca0adcad6880dca4");
      expect((await um(c, `SELECT public._auditoria_area('mural_referencias') AS a`)).a).toBe("outros");
      // _down_drop: funcoes e gatilhos caem; sem a confirmacao as tabelas ficam
      await aplicarArquivo(c, A.downDrop);
      for (const sig of [...Object.values(SIG), ...Object.values(CORES), GATILHOS.arranjo, GATILHOS.aparencia]) expect((await um(c, `SELECT to_regprocedure($1) IS NULL AS ausente`, [sig])).ausente, sig).toBe(true);
      expect((await um(c, `SELECT count(*)::int AS n FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_mural_referencias_arranjo_unico','trg_mural_aparencia_unica')`)).n).toBe(0);
      expect(await nDe(c, "mural_referencias", [k.colecao])).toBe(1);
      // reaplicar a ida: tudo volta (as tabelas ja la), os dados seguem
      await aplicarArquivo(c, A.mig);
      expect(await muralViva(c, "950000")).toBe(true);
      expect((await um(c, `SELECT public._auditoria_area('mural_referencias') AS a`)).a).toBe("planejamento");
      expect(jDe<any>(await salvaRef(c, k.editor, k, { ordem: ["cards/z.jpg"], rev: 1 })).rev).toBe(2);
    });
  });
});
