/**
 * CQ do PCP (Deploy F, Tarefa 1) - validacao FECHADA das medidas em `_salvar_cq_pcp_core` (achado I1 da revisao do rascunho).
 *
 * Defeito antigo: `jsonb_typeof(v_it -> 'chave') <> 'string'` e as outras comparacoes viram NULL quando a chave FALTA, e o `IF` nao dispara
 * (falha aberta): `salvar_cq_pcp(modelo, '[{}]')` gravava `[{"chave":null,...}]` e um `_confirmar = true` com lixo confirmava. Agora toda conferencia
 * de tipo e `IS DISTINCT FROM`, e o `_core` recusa o que nao e exatamente `[{chave, rotulo, manual, medidas:[{tam, cm}]}]`.
 * Tambem aqui: o rotulo da linha padrao e o canonico da chave (o servidor ignora o que o cliente mandou) e linha `manual: true` com chave de linha
 * padrao e recusada.
 *
 * Cada `it` roda em `withTx` (BEGIN...ROLLBACK): nada fica gravado. A frente e aplicada DENTRO da transacao quando ainda nao esta viva (`aplicaCqPcp`).
 * Rodar UM arquivo por vez, com caminho literal:
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/cq-pcp-validacao.test.ts --no-file-parallelism
 */
import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, ehBancoLocal, um } from "./db";
import { LINHA_OK, aplicaCqPcp, comoUsuario, palcoCqPcp, type PalcoCqPcp } from "./cq-pcp-helpers";

const RODA = hasDb && ehBancoLocal();
const T_MAX = 60_000;

/** Casa a mensagem INTEIRA (`chave` nao pode casar `chave_padrao`, `medida` nao pode casar `medidas`). */
const erroExato = (m: string) => ({ code: "P0001", message: expect.stringMatching(new RegExp(`^${m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)) });

interface Cena {
  c: Client;
  p: PalcoCqPcp;
  /** salva como o `editor`; devolve o jsonb da RPC */
  salvar: (linhas: unknown, o?: { confirmar?: boolean; rev?: number | null }) => Promise<any>;
  /** igual, mas com o TEXTO JSON pronto (para mandar numero que o `JSON.stringify` nunca gera: `38.500`, `38.5000...`) */
  salvarCru: (json: string, o?: { confirmar?: boolean; rev?: number | null }) => Promise<any>;
  conta: () => Promise<number>;
  linhasGravadas: () => Promise<any[] | null>;
}

async function cena(fn: (x: Cena) => Promise<void>, palco: Parameters<typeof palcoCqPcp>[1] = {}): Promise<void> {
  await withTx(async (c) => {
    await aplicaCqPcp(c);
    const p = await palcoCqPcp(c, palco);
    const salvarCru: Cena["salvarCru"] = (json, o = {}) =>
      comoUsuario(c, p.editor, async () => {
        const r = await c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, $3, $4) AS r", [p.modeloId, json, o.confirmar ?? false, o.rev ?? null]);
        return r.rows[0].r;
      });
    const salvar: Cena["salvar"] = (linhas, o = {}) => salvarCru(JSON.stringify(linhas), o);
    const conta = async () => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId])).n);
    const linhasGravadas = async () => (await c.query("SELECT linhas FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId])).rows[0]?.linhas ?? null;
    await fn({ c, p, salvar, salvarCru, conta, linhasGravadas });
  });
}

describe.skipIf(!RODA)("cq-pcp-validacao (I1): o servidor so aceita o formato fechado das medidas", () => {
  // uma chave omitida por vez: 6 casos
  it.each([
    ["chave", { rotulo: "X", manual: true, medidas: [] }, "cq_pcp_linhas_invalidas: chave"],
    ["rotulo", { chave: "m-x", manual: true, medidas: [] }, "cq_pcp_linhas_invalidas: rotulo"],
    ["manual", { chave: "m-x", rotulo: "X", medidas: [] }, "cq_pcp_linhas_invalidas: manual"],
    ["medidas", { chave: "m-x", rotulo: "X", manual: true }, "cq_pcp_linhas_invalidas: medidas"],
    ["tam", { chave: "m-x", rotulo: "X", manual: true, medidas: [{ cm: 5 }] }, "cq_pcp_linhas_invalidas: tam"],
    ["item {}", {}, "cq_pcp_linhas_invalidas: chave"],
  ])(
    "omitida_%s: recusa e nada grava",
    (_nome, linha, erro) =>
      cena(async ({ salvar, conta }) => {
        await expect(salvar([linha])).rejects.toMatchObject(erroExato(erro));
        expect(await conta()).toBe(0);
      }),
    T_MAX,
  );

  it(
    "omitida_cm: medida sem cm e aceita e some na normalizacao (grava medidas: [])",
    () =>
      cena(async ({ salvar, linhasGravadas }) => {
        const r = await salvar([{ chave: "m-x", rotulo: "X", manual: true, medidas: [{ tam: "38" }] }]);
        expect(r.linhas).toEqual([{ chave: "m-x", rotulo: "X", manual: true, medidas: [] }]);
        expect(await linhasGravadas()).toEqual([{ chave: "m-x", rotulo: "X", manual: true, medidas: [] }]);
      }),
    T_MAX,
  );

  it(
    "tipo_errado: chave numero, rotulo null, manual 'true', medidas {}, tam 38 (numero) -> o erro da propria chave",
    () =>
      cena(async ({ salvar, conta }) => {
        const casos: Array<[unknown, string]> = [
          [{ chave: 1, rotulo: "X", manual: true, medidas: [] }, "chave"],
          [{ chave: "m-x", rotulo: null, manual: true, medidas: [] }, "rotulo"],
          [{ chave: "m-x", rotulo: "X", manual: "true", medidas: [] }, "manual"],
          [{ chave: "m-x", rotulo: "X", manual: true, medidas: {} }, "medidas"],
          [{ chave: "m-x", rotulo: "X", manual: true, medidas: [{ tam: 38, cm: 5 }] }, "tam"],
        ];
        for (const [linha, chave] of casos) {
          await expect(salvar([linha]), `tipo errado em ${chave}`).rejects.toMatchObject(erroExato(`cq_pcp_linhas_invalidas: ${chave}`));
        }
        expect(await conta()).toBe(0);
      }),
    T_MAX,
  );

  it(
    "formato_do_pacote: _linhas que nao e lista, item que nao e objeto, chave extra no item e na medida",
    () =>
      cena(async ({ salvar, conta }) => {
        await expect(salvar({})).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: formato"));
        await expect(salvar(null)).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: formato"));
        await expect(salvar(["texto"])).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: item"));
        await expect(salvar([null])).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: item"));
        await expect(salvar([{ ...LINHA_OK, extra: 1 }])).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: item"));
        await expect(salvar([{ ...LINHA_OK, medidas: [{ tam: "38", cm: 1, extra: 1 }] }])).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: medida"));
        await expect(salvar([{ ...LINHA_OK, medidas: ["38"] }])).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: medida"));
        expect(await conta()).toBe(0);
      }),
    T_MAX,
  );

  it(
    "manual_null_nao_pula_chave_padrao: {chave:'qualquer', rotulo:'X', manual:null, medidas:[]} -> 'cq_pcp_linhas_invalidas: manual'",
    () =>
      cena(async ({ salvar, conta }) => {
        await expect(salvar([{ chave: "qualquer", rotulo: "X", manual: null, medidas: [] }])).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: manual"));
        expect(await conta()).toBe(0);
      }),
    T_MAX,
  );

  it(
    "chave_padrao: manual:false com chave fora das 5 -> chave_padrao; manual:true com chave 'busto' -> chave_padrao",
    () =>
      cena(async ({ salvar, conta }) => {
        await expect(salvar([{ chave: "m-x", rotulo: "X", manual: false, medidas: [] }])).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: chave_padrao"));
        await expect(salvar([{ chave: "busto", rotulo: "BUSTO", manual: true, medidas: [] }])).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: chave_padrao"));
        for (const k of ["ombro_a_ombro", "busto", "cintura", "quadril", "comprimento_total"]) {
          await expect(salvar([{ chave: k, rotulo: "X", manual: true, medidas: [] }]), `manual:true com ${k}`).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: chave_padrao"));
        }
        expect(await conta()).toBe(0);
      }),
    T_MAX,
  );

  it(
    "rotulo_canonico: {chave:'busto', rotulo:'CINTURA', manual:false} grava rotulo 'BUSTO' (as 5 chaves, o servidor ignora o rotulo do cliente)",
    () =>
      cena(async ({ salvar, linhasGravadas }) => {
        const r = await salvar([
          { chave: "ombro_a_ombro", rotulo: "qualquer", manual: false, medidas: [] },
          { chave: "busto", rotulo: "CINTURA", manual: false, medidas: [] },
          { chave: "cintura", rotulo: "BUSTO", manual: false, medidas: [] },
          { chave: "quadril", rotulo: "x", manual: false, medidas: [] },
          { chave: "comprimento_total", rotulo: "x", manual: false, medidas: [] },
          { chave: "gola-larga", rotulo: "  Gola larga  ", manual: true, medidas: [] },
        ]);
        const esperado = ["OMBRO A OMBRO", "BUSTO", "CINTURA", "QUADRIL", "COMPRIMENTO TOTAL", "Gola larga"];
        expect(r.linhas.map((l: any) => l.rotulo)).toEqual(esperado);
        expect(((await linhasGravadas()) ?? []).map((l: any) => l.rotulo)).toEqual(esperado);
      }),
    T_MAX,
  );

  it(
    "cm_fora_do_formato: -1, 10000, 1.234 e '38' (texto) -> 'cq_pcp_linhas_invalidas: cm'; 0, 9999 e 38.5 gravam",
    () =>
      cena(async ({ salvar, conta }) => {
        const com = (cm: unknown) => [{ chave: "busto", rotulo: "BUSTO", manual: false, medidas: [{ tam: "38", cm }] }];
        for (const cm of [-1, 10000, 1.234, "38", true, [1], {}]) {
          await expect(salvar(com(cm)), `cm=${JSON.stringify(cm)}`).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: cm"));
        }
        expect(await conta()).toBe(0);
        let rev: number | null = null;
        for (const cm of [0, 9999, 38.5]) {
          const r: any = await salvar(com(cm), { rev });
          expect(r.linhas[0].medidas).toEqual([{ tam: "38", cm }]);
          rev = r.rev;
        }
      }),
    T_MAX,
  );

  it(
    "cm_escala_gigante: 38.5 seguido de milhares de zeros, 38.500, 0.000 e 0.001 -> 'cq_pcp_linhas_invalidas: cm' (no maximo 2 casas, no TEXTO da entrada)",
    () =>
      cena(async ({ salvarCru, conta }) => {
        const com = (cmCru: string) => `[{"chave":"busto","rotulo":"BUSTO","manual":false,"medidas":[{"tam":"38","cm":${cmCru}}]}]`;
        for (const cmCru of ["38.5" + "0".repeat(5000), "38.500", "0.000", "0.001", "9999.990", "1" + "0".repeat(10) + ".5"]) {
          await expect(salvarCru(com(cmCru)), `cm=${cmCru.slice(0, 20)}... (${cmCru.length} caracteres)`).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: cm"));
        }
        expect(await conta()).toBe(0);
      }),
    T_MAX,
  );

  it(
    "cm_valor_canonico: 38.50 grava 38.5, 38.00 grava 38, 0.00 grava 0 e 100.0 grava 100 (sem zero a mais guardado)",
    () =>
      cena(async ({ c, p, salvarCru }) => {
        const linha = (chave: string, rotulo: string, cmCru: string) => `{"chave":"${chave}","rotulo":"${rotulo}","manual":false,"medidas":[{"tam":"38","cm":${cmCru}}]}`;
        const r = await salvarCru(`[${[linha("busto", "BUSTO", "38.50"), linha("cintura", "CINTURA", "38.00"), linha("quadril", "QUADRIL", "0.00"), linha("ombro_a_ombro", "OMBRO A OMBRO", "100.0")].join(",")}]`);
        expect(r.linhas.map((l: any) => l.medidas[0].cm)).toEqual([38.5, 38, 0, 100]);
        const t = await c.query(
          "SELECT m ->> 'cm' AS cm FROM public.producao_cq_pcp q, jsonb_array_elements(q.linhas) l, jsonb_array_elements(l -> 'medidas') m WHERE q.modelo_id = $1 ORDER BY l ->> 'chave'",
          [p.modeloId],
        );
        // ordem por chave: busto, cintura, ombro_a_ombro, quadril
        expect(t.rows.map((x: any) => x.cm)).toEqual(["38.5", "38", "100", "0"]);
        expect((await c.query("SELECT length(linhas::text) AS n FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId])).rows[0].n).toBeLessThan(600);
      }),
    T_MAX,
  );

  it(
    "payload_acima_do_teto: payload de mais de 128 KB (pg_column_size) -> 'cq_pcp_linhas_invalidas: limite' antes de olhar cada linha; abaixo do teto, com as 80 linhas, grava",
    () =>
      cena(async ({ c, salvar, conta }) => {
        const TETO = 131072;
        const tamanho = async (v: unknown) => Number((await c.query("SELECT pg_column_size($1::jsonb) AS n", [JSON.stringify(v)])).rows[0].n);
        const grade = (cols: number) =>
          Array.from({ length: 80 }, (_, i) => ({ chave: `m-${i}`, rotulo: `L${i}`, manual: true, medidas: Array.from({ length: cols }, (_, j) => ({ tam: `T${j}`, cm: 12.5 })) }));
        const grande = grade(40); // dentro das contagens (80 linhas, 40 medidas), mas acima do teto de bytes
        const cabe = grade(25);
        expect(await tamanho(grande), "precondicao: o grande passa do teto").toBeGreaterThan(TETO);
        expect(await tamanho(cabe), "precondicao: o que cabe fica abaixo do teto").toBeLessThan(TETO);
        await expect(salvar(grande)).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: limite"));
        expect(await conta()).toBe(0);
        const r = await salvar(cabe);
        expect(r.linhas).toHaveLength(80);
        expect(r.linhas[79].medidas).toHaveLength(25);
      }),
    T_MAX,
  );

  it(
    "limites: 81 linhas -> limite; 41 medidas -> medidas; chave repetida -> chave; tam repetido na linha -> tam",
    () =>
      cena(async ({ salvar, conta }) => {
        const linhas81 = Array.from({ length: 81 }, (_, i) => ({ chave: `m-${i}`, rotulo: `L${i}`, manual: true, medidas: [] }));
        await expect(salvar(linhas81)).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: limite"));
        const medidas41 = Array.from({ length: 41 }, (_, i) => ({ tam: `T${i}`, cm: 1 }));
        await expect(salvar([{ chave: "m-x", rotulo: "X", manual: true, medidas: medidas41 }])).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: medidas"));
        await expect(
          salvar([
            { chave: "m-x", rotulo: "X", manual: true, medidas: [] },
            { chave: "m-x", rotulo: "Y", manual: true, medidas: [] },
          ]),
        ).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: chave"));
        await expect(salvar([{ chave: "m-x", rotulo: "X", manual: true, medidas: [{ tam: "38", cm: 1 }, { tam: "38", cm: 2 }] }])).rejects.toMatchObject(
          erroExato("cq_pcp_linhas_invalidas: tam"),
        );
        expect(await conta()).toBe(0);
        // os limites exatos passam: 80 linhas e 40 medidas
        const linhas80 = Array.from({ length: 80 }, (_, i) => ({ chave: `m-${i}`, rotulo: `L${i}`, manual: true, medidas: [] }));
        const r = await salvar(linhas80);
        expect(r.linhas).toHaveLength(80);
      }),
    T_MAX,
  );

  it(
    "confirmar_com_lixo_nao_confirma: o 2o roteiro da revisao (I1) com _confirmar=true -> recusa, nada grava, status nao vira confirmado",
    () =>
      cena(async ({ salvar, conta }) => {
        // o roteiro da revisao: 3 itens sem chave/manual/tam, que o rascunho gravava como `confirmado` com nulos
        const lixo = [
          { chave: "qualquer_coisa", rotulo: "X", medidas: [{ cm: 5 }] },
          { rotulo: "Y", manual: true, medidas: [] },
          { chave: "z", rotulo: "Z", manual: true },
        ];
        await expect(salvar(lixo, { confirmar: true })).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/^cq_pcp_linhas_invalidas: /) });
        await expect(salvar([{}], { confirmar: true })).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: chave"));
        expect(await conta()).toBe(0);
      }),
    T_MAX,
  );

  it(
    "confirmar_ok: o formato certo confirma (status confirmado, sem nulo nenhum nas linhas)",
    () =>
      cena(async ({ salvar, linhasGravadas }) => {
        const r = await salvar([LINHA_OK, { chave: "m-gola", rotulo: "GOLA", manual: true, medidas: [{ tam: "38", cm: 10 }] }], { confirmar: true });
        expect(r.status).toBe("confirmado");
        const g = (await linhasGravadas()) ?? [];
        expect(g).toHaveLength(2);
        for (const l of g) {
          expect(Object.keys(l).sort()).toEqual(["chave", "manual", "medidas", "rotulo"]);
          for (const m of l.medidas) expect(Object.keys(m).sort()).toEqual(["cm", "tam"]);
        }
      }),
    T_MAX,
  );

  // ---------- Tarefa 3 (extra, 2 minors da revisao da Tarefa 1): espaco em branco de verdade e rotulo manual repetido ----------
  const manual = (chave: string, rotulo: string, medidas: Array<{ tam: string; cm?: number | null }> = []) => ({ chave, rotulo, manual: true, medidas });

  it(
    "rotulo_so_tab_ou_nbsp_recusado: rotulo que so tem tab, NBSP (U+00A0) ou outro espaco unicode some no trim e e recusado como o rotulo vazio; nas pontas, o trim tira tudo",
    () =>
      cena(async ({ salvar, conta, linhasGravadas }) => {
        for (const rot of ["\t", "\u00a0", " \t\u00a0 ", "\n\r", "\u2003", "\u3000", "\u202f\u2009"]) {
          await expect(salvar([manual("m-x", rot)]), `rotulo=${JSON.stringify(rot)}`).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: rotulo"));
        }
        // a linha padrao tambem valida o rotulo que o cliente mandou (fail-closed), mesmo que o servidor grave o canonico
        await expect(salvar([{ chave: "busto", rotulo: "\t", manual: false, medidas: [] }])).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: rotulo"));
        expect(await conta()).toBe(0);
        // o que sobra no meio fica; so as pontas saem
        const r = await salvar([manual("m-x", "\t\u00a0Manga  longa\u2003 "), manual("m-y", "\u00a0GOLA\t")]);
        expect(r.linhas.map((l: any) => l.rotulo)).toEqual(["Manga  longa", "GOLA"]);
        expect(((await linhasGravadas()) ?? []).map((l: any) => l.rotulo)).toEqual(["Manga  longa", "GOLA"]);
      }),
    T_MAX,
  );

  it(
    "tam_com_tab_igual_ao_sem: '38' e '38\\t' (ou com NBSP) sao o MESMO tamanho: grava '38', e os dois na mesma linha sao tamanho repetido; tamanho so de espaco e recusado",
    () =>
      cena(async ({ salvar, conta }) => {
        const com = (...medidas: Array<{ tam: string; cm: number }>) => [{ chave: "busto", rotulo: "BUSTO", manual: false, medidas }];
        for (const t of ["38\t", "\t38", "38\u00a0", "\u00a038", " 38\u3000"]) {
          await expect(salvar(com({ tam: "38", cm: 1 }, { tam: t, cm: 2 })), `tam=${JSON.stringify(t)}`).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: tam"));
        }
        for (const t of ["\t", "\u00a0", " \t\u00a0 ", "\u2003"]) {
          await expect(salvar(com({ tam: t, cm: 1 })), `tam=${JSON.stringify(t)}`).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: tam"));
        }
        expect(await conta()).toBe(0);
        const r = await salvar(com({ tam: "38\t", cm: 92.5 }, { tam: "\u00a040", cm: 94 }));
        expect(r.linhas[0].medidas).toEqual([
          { tam: "38", cm: 92.5 },
          { tam: "40", cm: 94 },
        ]);
      }),
    T_MAX,
  );

  it(
    "manual_igual_a_fixo_recusado: linha MANUAL com o rotulo de uma das 5 padrao ('busto ', 'Busto', 'comprimento  total', 'Ombro a\\tombro') da cq_pcp_rotulo_repetido, mesmo sem a linha padrao no pacote; rotulo parecido mas diferente passa",
    () =>
      cena(async ({ salvar, conta }) => {
        for (const rot of ["busto ", "Busto", "BUSTO", "cintura", "QUADRIL", "comprimento  total", "Comprimento\u00a0Total", "Ombro a\tombro", "\tOMBRO A OMBRO\t"]) {
          await expect(salvar([manual("m-x", rot)]), `rotulo=${JSON.stringify(rot)}`).rejects.toMatchObject(erroExato("cq_pcp_rotulo_repetido"));
        }
        // com a linha padrao no mesmo pacote tambem
        await expect(salvar([LINHA_OK, manual("m-x", "Busto")])).rejects.toMatchObject(erroExato("cq_pcp_rotulo_repetido"));
        expect(await conta()).toBe(0);
        // chave de linha padrao + manual continua sendo o erro da chave (a conferencia da chave vem antes)
        await expect(salvar([{ chave: "busto", rotulo: "BUSTO", manual: true, medidas: [] }])).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: chave_padrao"));
        // diferentes de verdade passam: 'BUSTO 2', 'Busto alto', 'Cintura baixa'
        const r = await salvar([LINHA_OK, manual("m-a", "BUSTO 2"), manual("m-b", "Busto alto"), manual("m-c", "Cintura baixa")]);
        expect(r.linhas.map((l: any) => l.rotulo)).toEqual(["BUSTO", "BUSTO 2", "Busto alto", "Cintura baixa"]);
      }),
    T_MAX,
  );

  it(
    "manual_repetido_recusado: dois rotulos manuais iguais depois de trim, maiuscula e espacos internos ('MANGA' e 'MANGA'; 'manga' e 'MANGA '; 'Gola  larga' e 'gola larga') da cq_pcp_rotulo_repetido; nada grava",
    () =>
      cena(async ({ salvar, conta }) => {
        const pares: Array<[string, string]> = [
          ["MANGA", "MANGA"],
          ["manga", "MANGA "],
          ["Gola  larga", "gola larga"],
          ["Gola\tlarga", "GOLA LARGA"],
          ["\u00a0Manga\u00a0", "manga"],
        ];
        for (const [a, b] of pares) {
          await expect(salvar([manual("m-a", a), manual("m-b", b)]), `${JSON.stringify(a)} x ${JSON.stringify(b)}`).rejects.toMatchObject(erroExato("cq_pcp_rotulo_repetido"));
        }
        // o repetido pode estar longe: 3a linha igual a 1a
        await expect(salvar([manual("m-a", "MANGA"), manual("m-b", "GOLA"), manual("m-c", "manga")])).rejects.toMatchObject(erroExato("cq_pcp_rotulo_repetido"));
        expect(await conta()).toBe(0);
        // rotulos diferentes passam, na mesma ordem
        const r = await salvar([manual("m-a", "MANGA"), manual("m-b", "MANGA LONGA"), manual("m-c", "GOLA")]);
        expect(r.linhas.map((l: any) => l.rotulo)).toEqual(["MANGA", "MANGA LONGA", "GOLA"]);
        // gravar de novo as MESMAS linhas manuais (agora com rev) nao e "repetido": o rotulo e comparado so dentro do pacote
        const r2 = await salvar([manual("m-a", "MANGA"), manual("m-b", "MANGA LONGA"), manual("m-c", "GOLA"), manual("m-d", "BARRA")], { rev: r.rev });
        expect(r2.linhas).toHaveLength(4);
      }),
    T_MAX,
  );

  // ---------- Tarefa 6 (decisoes do dono e do coordenador): Confirmar exige pelo menos uma medida; no Acessorio o rotulo manual so e comparado com as outras manuais ----------
  it(
    "confirmar_sem_medida_recusado: [] e linhas sem cm -> 'cq_pcp_sem_medida', nada grava (nem sobre um rascunho existente); com 1 cm em qualquer linha confirma; Salvar rascunho vazio segue aceito",
    () =>
      cena(async ({ c, p, salvar, conta, linhasGravadas }) => {
        const erro = erroExato("cq_pcp_sem_medida");
        const logs = async () => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log WHERE tabela = 'producao_cq_pcp' AND modelo_id = $1", [p.modeloId])).n);
        const gravado = async () => (await c.query("SELECT status, rev, linhas FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId])).rows[0] ?? null;
        const semCm: Array<[string, unknown[]]> = [
          ["lista vazia", []],
          ["linha padrao com medidas vazias", [{ ...LINHA_OK, medidas: [] }]],
          ["tamanhos sem cm (omitido e null)", [{ ...LINHA_OK, medidas: [{ tam: "38" }, { tam: "40", cm: null }] }]],
          ["varias linhas, nenhuma com cm", [{ ...LINHA_OK, medidas: [{ tam: "38", cm: null }] }, manual("m-gola", "GOLA"), manual("m-barra", "BARRA", [{ tam: "38" }])]],
        ];
        for (const [nome, linhas] of semCm) await expect(salvar(linhas, { confirmar: true }), nome).rejects.toMatchObject(erro);
        expect(await conta(), "nenhuma linha gravada").toBe(0);
        expect(await logs(), "nenhuma linha de Auditoria").toBe(0);

        // Salvar rascunho (sem confirmar) sem nenhuma medida segue aceito: a linha nasce pendente
        const r0 = await salvar([]);
        expect(r0).toMatchObject({ status: "pendente", rev: 1, linhas: [] });
        // o rascunho com uma medida por cima
        const r1 = await salvar([LINHA_OK], { rev: r0.rev });
        expect(r1).toMatchObject({ status: "pendente", rev: 2 });
        const logsDoRascunho = await logs();
        expect(logsDoRascunho).toBe(2);

        // Confirmar com as celulas esvaziadas: recusa e o rascunho fica como estava (status, rev, linhas e Auditoria)
        for (const [nome, linhas] of semCm) await expect(salvar(linhas, { confirmar: true, rev: r1.rev }), `sobre o rascunho: ${nome}`).rejects.toMatchObject(erro);
        expect(await gravado()).toEqual({ status: "pendente", rev: 2, linhas: [LINHA_OK] });
        expect(await logs(), "a recusa nao grava Auditoria").toBe(logsDoRascunho);
        expect(await linhasGravadas()).toEqual([LINHA_OK]);

        // uma medida em QUALQUER linha basta, as outras podem estar vazias
        const r2 = await salvar([{ ...LINHA_OK, medidas: [{ tam: "38" }] }, manual("m-gola", "GOLA", [{ tam: "38", cm: 10 }])], { confirmar: true, rev: r1.rev });
        expect(r2).toMatchObject({ status: "confirmado", rev: 3 });
        expect(await logs()).toBe(logsDoRascunho + 1);
      }),
    T_MAX,
  );

  it(
    "confirmar_cm_zero_conta_como_medida: cm = 0 e uma medida digitada (nao e celula vazia) e confirma",
    () =>
      cena(async ({ salvar }) => {
        const r = await salvar([{ ...LINHA_OK, medidas: [{ tam: "38", cm: 0 }] }], { confirmar: true });
        expect(r).toMatchObject({ status: "confirmado", linhas: [{ ...LINHA_OK, medidas: [{ tam: "38", cm: 0 }] }] });
      }),
    T_MAX,
  );

  it(
    "confirmar_acessorio_sem_linha_recusado: Acessorio sem nenhuma linha (lista vazia) ou so com linhas manuais sem cm -> 'cq_pcp_sem_medida'; com 1 cm na coluna UN confirma",
    () =>
      cena(
        async ({ salvar, conta }) => {
          await expect(salvar([], { confirmar: true })).rejects.toMatchObject(erroExato("cq_pcp_sem_medida"));
          await expect(salvar([manual("m-alca", "ALCA", [{ tam: "UN" }])], { confirmar: true })).rejects.toMatchObject(erroExato("cq_pcp_sem_medida"));
          expect(await conta()).toBe(0);
          expect((await salvar([], {})).status, "rascunho vazio de Acessorio segue aceito").toBe("pendente");
          const r = await salvar([manual("m-alca", "ALCA", [{ tam: "UN", cm: 25 }])], { confirmar: true, rev: 1 });
          expect(r.status).toBe("confirmado");
        },
        { categoria: "acessorio" },
      ),
    T_MAX,
  );

  it(
    "acessorio_manual_com_nome_de_fixa_aceito: Acessorio nao tem as 5 linhas padrao, entao a linha MANUAL 'COMPRIMENTO TOTAL' (ou 'Busto', 'cintura ') grava; a chave de linha padrao em linha manual segue recusada",
    () =>
      cena(
        async ({ salvar, linhasGravadas }) => {
          const r = await salvar([manual("m-ct", "COMPRIMENTO TOTAL", [{ tam: "UN", cm: 30 }]), manual("m-bu", "Busto"), manual("m-ci", "cintura "), manual("m-om", "Ombro  a ombro")]);
          expect(r.linhas.map((l: any) => l.rotulo)).toEqual(["COMPRIMENTO TOTAL", "Busto", "cintura", "Ombro  a ombro"]);
          expect(((await linhasGravadas()) ?? []).map((l: any) => l.rotulo)).toEqual(["COMPRIMENTO TOTAL", "Busto", "cintura", "Ombro  a ombro"]);
          // so o rotulo foi liberado: a chave continua reservada
          await expect(salvar([{ chave: "busto", rotulo: "BUSTO", manual: true, medidas: [] }], { rev: r.rev })).rejects.toMatchObject(erroExato("cq_pcp_linhas_invalidas: chave_padrao"));
        },
        { categoria: "acessorio" },
      ),
    T_MAX,
  );

  it(
    "acessorio_manual_repetido_recusado: duas linhas manuais 'ALCA' no Acessorio (tambem 'alca ' e 'Alca') da cq_pcp_rotulo_repetido; nada grava",
    () =>
      cena(
        async ({ salvar, conta }) => {
          for (const [a, b] of [["ALCA", "ALCA"], ["ALCA", "alca "], ["Alca", "ALCA\t"]] as Array<[string, string]>) {
            await expect(salvar([manual("m-a", a), manual("m-b", b)]), `${JSON.stringify(a)} x ${JSON.stringify(b)}`).rejects.toMatchObject(erroExato("cq_pcp_rotulo_repetido"));
          }
          expect(await conta()).toBe(0);
          // o repetido tambem vale quando o nome e o de uma linha fixa: 'COMPRIMENTO TOTAL' duas vezes
          await expect(salvar([manual("m-a", "COMPRIMENTO TOTAL"), manual("m-b", "comprimento  total")])).rejects.toMatchObject(erroExato("cq_pcp_rotulo_repetido"));
          expect(await conta()).toBe(0);
          expect((await salvar([manual("m-a", "ALCA"), manual("m-b", "ALCA 2")])).linhas).toHaveLength(2);
        },
        { categoria: "acessorio" },
      ),
    T_MAX,
  );

  it(
    "roupa_com_categoria_segue_recusando_nome_de_fixa: produto de roupa (categoria de grupo que nao e Acessorios) e produto sem categoria continuam recusando manual 'COMPRIMENTO TOTAL' (cq_pcp_rotulo_repetido); so o grupo Acessorios libera",
    async () => {
      await cena(
        async ({ salvar, conta }) => {
          await expect(salvar([manual("m-ct", "COMPRIMENTO TOTAL")])).rejects.toMatchObject(erroExato("cq_pcp_rotulo_repetido"));
          await expect(salvar([manual("m-bu", "busto ")])).rejects.toMatchObject(erroExato("cq_pcp_rotulo_repetido"));
          expect(await conta()).toBe(0);
        },
        { categoria: "roupa" },
      );
      await cena(async ({ salvar, conta }) => {
        await expect(salvar([manual("m-ct", "COMPRIMENTO TOTAL")])).rejects.toMatchObject(erroExato("cq_pcp_rotulo_repetido"));
        expect(await conta()).toBe(0);
      });
    },
    T_MAX,
  );
});
