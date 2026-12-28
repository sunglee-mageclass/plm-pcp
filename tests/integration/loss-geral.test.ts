// Quantidade COM PERDA de aviamento e insumo + % Loss padrão da loja (frente `loss-geral`; desenho
// docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md, plano docs/superpowers/plans/2026-12-18-loss-planejado-e-padrao.md).
// T1 — "fonte única": a conta SQL que o servidor já usa (`public._plan_tecido_metros_variante`, da 370000) = a mesma conta do TS (`src/lib/loss-qtd.ts`),
// contra os MESMOS casos: tests/fixtures/loss-qtd-casos.ts. Nenhuma função nova: esta tarefa só PROVA a equivalência.
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx). Rodar UM arquivo por vez, com `--no-file-parallelism`.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um } from "./db";
import { CASOS_QTD, CASOS_PAR } from "../fixtures/loss-qtd-casos";
import {
  LOSSG_ORDEM, LOSSG_ARQUIVOS, LOSSG_REG, LOSSG_SUCESSORAS, lossgBlocos, lossgViva, aplicaLossg, voltaLossgSePreciso, md5LossgSucessor,
  lossgSucessoras, voltaSucessorasSePreciso, ordemDropLossg, blocoViva, type LossgSucessora,
} from "./lossg-helpers";

const RODA = hasDb && ehBancoLocal();

describe.skipIf(!RODA)("loss-geral T1 — fonte única: _plan_tecido_metros_variante(consumo, loss, pecas, 1) == fixture", () => {
  it.each(CASOS_QTD)("SQL $nome", async (c) => {
    await withTx(async (cx) => {
      const r = await um<{ m: string }>(cx, `SELECT public._plan_tecido_metros_variante($1::numeric, $2::numeric, $3::numeric, 1)::text AS m`, [
        c.consumo,
        c.loss,
        c.pecas,
      ]);
      expect(Number(r.m)).toBeCloseTo(c.esperado, 9);
    });
  });

  it.each(CASOS_PAR.filter((c) => c.linhas.reduce((s, l) => s + l.consumo, 0) > 0))(
    "SQL fator do par $nome = Σ(consumo × (1 + perda/100)) ÷ Σ consumo (a mesma conta do TS, linha a linha pela função da fonte única)",
    async (c) => {
      await withTx(async (cx) => {
        const r = await um<{ f: string }>(
          cx,
          `SELECT (sum(public._plan_tecido_metros_variante(x.consumo, x.loss, 1, 1)) / sum(x.consumo))::text AS f
             FROM jsonb_to_recordset($1::jsonb) AS x(consumo numeric, loss numeric)`,
          [JSON.stringify(c.linhas)],
        );
        expect(Number(r.f)).toBeCloseTo(c.fator, 12);
      });
    },
  );

  it("a função da fonte única existe, é IMMUTABLE e não arredonda (1,333333 × 3 × 1,07 = 4,27999...)", async () => {
    await withTx(async (cx) => {
      const r = await um<{ m: string; v: string }>(
        cx,
        `SELECT public._plan_tecido_metros_variante(1.333333, 7, 3, 1)::text AS m,
                (SELECT provolatile::text FROM pg_proc WHERE oid = 'public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)'::regprocedure) AS v`,
      );
      expect(Number(r.m)).toBeCloseTo(1.333333 * 1.07 * 3, 9);
      expect(r.v).toBe("i");
    });
  });
});

// ======================================================================================================================================
// T7 (Step 1) — HARNESS `lossg-helpers.ts` + gancho `LOSSG_TXN=1` do db.ts: as migrations da frente (400000 → 450000) que EXISTIREM no disco são aplicadas DENTRO da txn do teste.
// Aqui só o contrato do harness (independe de qual migration já nasceu); o que cada migration faz é testado no `describe` dela.
// ======================================================================================================================================
const SIG_SCL = "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)";

describe("loss-geral T7 — harness lossg (puro, sem banco)", () => {
  it("a ordem de aplicação é 400000 → 410000 → 420000 → 430000 → 440000 → 450000, cada uma com ida e `_down` em pastas certas", () => {
    expect([...LOSSG_ORDEM]).toEqual(["400000", "410000", "420000", "430000", "440000", "450000"]);
    for (const id of LOSSG_ORDEM) {
      const a = LOSSG_ARQUIVOS[id];
      expect(a.mig, id).toMatch(new RegExp(`^supabase/migrations/20261231${id}_[a-z0-9_]+\\.sql$`));
      expect(a.down, id).toBe(a.mig.replace("supabase/migrations/", "supabase/rollback/").replace(/\.sql$/, "_down.sql"));
    }
    expect(LOSSG_ARQUIVOS["400000"].drop).toBe("supabase/rollback/20261231400000_loss_padrao_config_down_drop.sql");
  });

  it("bloco registrado tem md5 de 32 hex, ANTES ≠ DEPOIS e uma sentinela que está nas funções dele", () => {
    for (const [id, b] of Object.entries(LOSSG_REG)) {
      expect(Object.keys(b!.MD5), id).toContain(b!.sentinela);
      for (const [sig, m] of Object.entries(b!.MD5)) {
        expect(m.depois, `${id} ${sig}`).toMatch(/^[0-9a-f]{32}$/);
        if (m.antes !== null) expect(m.antes, `${id} ${sig}`).toMatch(/^[0-9a-f]{32}$/);
        expect(m.antes, `${id} ${sig}`).not.toBe(m.depois);
      }
    }
  });

  it("`lossgBlocos`: só entram os blocos cujo arquivo existe; sem nenhum no disco = lista vazia", () => {
    expect(lossgBlocos(() => false)).toEqual([]);
    const reg = { "400000": { sentinela: "public.f()", MD5: { "public.f()": { antes: null, depois: "a".repeat(32) } } } };
    const so400 = lossgBlocos((rel) => rel === LOSSG_ARQUIVOS["400000"].mig, reg);
    expect(so400.map((b) => b.id)).toEqual(["400000"]);
  });

  it("`lossgBlocos`: migration NO DISCO sem registro de md5 = erro que manda registrar (nunca aplica às cegas)", () => {
    expect(() => lossgBlocos((rel) => rel === LOSSG_ARQUIVOS["420000"].mig, {})).toThrow(/420000.*LOSSG_REG/);
  });

  it("`md5LossgSucessor`: pino ANTIGO do md5 de uma função da frente aceita também o DEPOIS; outra função ou outro md5 = só o pinado (nunca troca o pino)", () => {
    const antes = LOSSG_REG["400000"]!.MD5[SIG_SCL].antes!;
    const depois = LOSSG_REG["400000"]!.MD5[SIG_SCL].depois;
    // com as sucessoras REGISTRADAS que redefinem esta função (hoje só a 460000 do corvo, por cima da 400000; a 700000 da Explosão mexe em OUTRAS funções) a cadeia continua: antes → depois da 400000 → depois de cada sucessora; sem elas, só o par da 400000
    const naCadeia = LOSSG_SUCESSORAS.filter((s) => s.MD5[SIG_SCL]).map((s) => s.MD5[SIG_SCL].depois);
    expect(md5LossgSucessor(SIG_SCL, antes, [])).toEqual([antes, depois]);
    expect(md5LossgSucessor(SIG_SCL, antes)).toEqual([antes, depois, ...naCadeia]);
    expect(md5LossgSucessor(SIG_SCL.replace("public.", ""), antes)).toEqual([antes, depois, ...naCadeia]); // com ou sem `public.`
    expect(md5LossgSucessor(SIG_SCL, "0".repeat(32))).toEqual(["0".repeat(32)]);
    expect(md5LossgSucessor("public.outra_funcao()", antes)).toEqual([antes]);
  });
});

// ----- SUCESSORAS (outra frente que redefine, POR CIMA, uma função desta — ex.: o corvo, 460000, sobre `salvar_config_loja`). O registro de verdade tem hoje a 460000 do corvo: tudo abaixo usa sucessoras FALSAS injetadas (e tira a real do caminho). -----
const M64 = (c: string) => c.repeat(32);
const fakeSuc = (id: string, sig: string, antes: string, depois: string, mig = LOSSG_ARQUIVOS["400000"].mig): LossgSucessora => ({
  id, sentinela: sig, MD5: { [sig]: { antes, depois } },
  arq: { mig, down: `supabase/rollback/FAKE_${id}_down.sql`, drop: `supabase/rollback/FAKE_${id}_down_drop.sql` }, dropGuc: `app.fake_${id}`,
});

describe("loss-geral T7 — harness lossg: SUCESSORAS (puro, sem banco)", () => {
  it("`md5LossgSucessor` segue a cadeia: pino antigo da 400000 → DEPOIS da 400000 → DEPOIS da sucessora (e só se o ANTES da sucessora for um md5 já aceito)", () => {
    const antes = LOSSG_REG["400000"]!.MD5[SIG_SCL].antes!;
    const depois = LOSSG_REG["400000"]!.MD5[SIG_SCL].depois;
    const corvo = fakeSuc("460000", SIG_SCL, depois, M64("c"));
    expect(md5LossgSucessor(SIG_SCL, antes, [corvo])).toEqual([antes, depois, M64("c")]);
    expect(md5LossgSucessor(SIG_SCL, depois, [corvo])).toEqual([depois, M64("c")]); // pino já no DEPOIS da 400000
    expect(md5LossgSucessor(SIG_SCL, antes, [fakeSuc("460000", SIG_SCL, M64("9"), M64("c"))])).toEqual([antes, depois]); // ANTES de outro texto: não entra
    expect(md5LossgSucessor("public.outra_funcao()", antes, [corvo])).toEqual([antes]);
    expect(md5LossgSucessor(SIG_SCL, antes, [])).toEqual([antes, depois]); // sem sucessora = o de sempre
  });

  it("`lossgSucessoras`: só as cujo arquivo da ida existe no disco, na ordem do registro", () => {
    const a = fakeSuc("460000", SIG_SCL, M64("a"), M64("b"), "supabase/migrations/FAKE_a.sql");
    const b = fakeSuc("470000", SIG_SCL, M64("b"), M64("c"), "supabase/migrations/FAKE_b.sql");
    expect(lossgSucessoras(() => false, [a, b])).toEqual([]);
    expect(lossgSucessoras((rel) => rel === b.arq.mig, [a, b]).map((s) => s.id)).toEqual(["470000"]);
    expect(lossgSucessoras(() => true, [a, b]).map((s) => s.id)).toEqual(["460000", "470000"]);
    expect(lossgSucessoras(() => true).map((s) => s.id)).toEqual(["460000", "700000", "993000", "995700", "998000", "998700", "999500", "999600", "999700", "999720", "999730", "999740", "999750", "999900"]); // registro de verdade (a ordem do `LOSSG_SUCESSORAS`): a 460000 do corvo (Task 3 da Fase 2), a 700000 da Explosão (Deploy B, `foraDoGancho`), a 993000 dos campos obrigatórios (Deploy E, Task 1, `foraDoGancho`; por cima da 460000), a 995700 deles (Task 3C, `foraDoGancho`; redefine os insumos iniciais da 410000), a 998000 e a 998700 (Tasks 6 e 6C, `foraDoGancho`; o envio e o Reprovado no envio ao PCP), a 999500 e a 999600 (ponto de partida do kanban e as 4 condições da Integração), a 999700 (card nasce no Desenvolvimento, parte c), as 4 da grade PA/PI ↔ card (E2, parte d: 999720, 999730, 999740, 999750) e a 999900 (CQ do PCP, Deploy F, `foraDoGancho`; `salvar_config_loja` por cima da 999700); quem registrar outra atualiza esta linha
  });

  it("`ordemDropLossg` (LIFO): a sucessora sai PRIMEIRO; depois os blocos, do último para o primeiro", () => {
    const blocos = (["400000", "420000"] as const).map((id) => ({ id, arq: LOSSG_ARQUIVOS[id], reg: LOSSG_REG[id]! }));
    const corvo = fakeSuc("460000", SIG_SCL, M64("a"), M64("b"));
    expect(ordemDropLossg([corvo], blocos).map((x) => x.id)).toEqual(["460000", "420000", "400000"]);
    const dois = [corvo, fakeSuc("470000", SIG_SCL, M64("b"), M64("c"))];
    expect(ordemDropLossg(dois, blocos).map((x) => x.id)).toEqual(["470000", "460000", "420000", "400000"]);
    expect(ordemDropLossg([], blocos).map((x) => x.id)).toEqual(["420000", "400000"]);
  });
});

describe.skipIf(!RODA)("loss-geral T7 — harness lossg: SUCESSORAS dentro da txn (aplicador injetado, nada além do harness é executado)", () => {
  const md5De = async (cx: Client, sig: string) =>
    (await um<{ m: string }>(cx, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;

  it("`voltaSucessorasSePreciso`: desfaz só as vivas, em ordem inversa do registro, e é no-op sem sucessora ou com a função fora do texto dela", async () => {
    await withTx(async (cx) => {
      await aplicaLossg(cx);
      const sigB = "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)";
      const viva1 = fakeSuc("460000", SIG_SCL, M64("1"), await md5De(cx, SIG_SCL));
      const viva2 = fakeSuc("470000", sigB, M64("2"), await md5De(cx, sigB));
      const morta = fakeSuc("480000", SIG_SCL, M64("3"), M64("f")); // a função NÃO está no texto dela
      const chamadas: string[] = [];
      const espia = async (_c: unknown, rel: string) => { chamadas.push(rel); };
      await voltaSucessorasSePreciso(cx, [], espia);
      expect(chamadas).toEqual([]);
      await voltaSucessorasSePreciso(cx, [viva1, morta, viva2], espia);
      expect(chamadas).toEqual([viva2.arq.down, viva1.arq.down]); // a última registrada sai primeiro; a morta não
    });
  });

  it("`aplicaLossg`: a sucessora (arquivo no disco, ainda não viva) entra DEPOIS de todos os blocos e só na frente inteira; viva = não reaplica; bloco no texto da sucessora conta como vivo", async () => {
    await withTx(async (cx) => {
      await voltaSucessorasSePreciso(cx); // a 460000 REAL (registro de verdade) fora: aqui só as sucessoras falsas injetadas
      await aplicaLossg(cx, "450000", []); // os blocos de verdade, até a chave (o padrão para no 1º tempo, 440000: Task 17)
      const nenhuma = fakeSuc("460000", SIG_SCL, LOSSG_REG["400000"]!.MD5[SIG_SCL].depois, M64("e")); // ninguém tem este md5 = ainda não aplicada
      const chamadas: string[] = [];
      const espia = async (_c: unknown, rel: string) => { chamadas.push(rel); };
      await aplicaLossg(cx, "450000", [nenhuma], espia);
      expect(chamadas).toEqual([nenhuma.arq.mig]); // blocos já vivos: pulados; só a sucessora
      chamadas.length = 0;
      await aplicaLossg(cx, "400000", [nenhuma], espia); // ida parcial: sucessora não entra
      expect(chamadas).toEqual([]);
      const viva = fakeSuc("460000", SIG_SCL, LOSSG_REG["400000"]!.MD5[SIG_SCL].depois, await md5De(cx, SIG_SCL));
      await aplicaLossg(cx, "450000", [viva], espia); // já no texto dela: não reaplica
      expect(chamadas).toEqual([]);
      // um bloco segue "vivo" mesmo com a função no texto da sucessora (cadeia antes → depois); sem a sucessora registrada, não
      expect(await blocoViva(cx, { sentinela: SIG_SCL, MD5: { [SIG_SCL]: { antes: M64("0"), depois: M64("d") } } }, [])).toBe(false);
      expect(await blocoViva(cx, { sentinela: SIG_SCL, MD5: { [SIG_SCL]: { antes: M64("0"), depois: M64("d") } } }, [fakeSuc("460000", SIG_SCL, M64("d"), await md5De(cx, SIG_SCL))])).toBe(true);
    });
  });

  it("`aplicaLossg`: sucessora com OUTRA viva por cima (cadeia de 2 sucessoras) não é reaplicada; a de cima só entra se for ela a pendente", async () => {
    await withTx(async (cx) => {
      await voltaSucessorasSePreciso(cx); // as reais (460000, 993000...) fora: aqui só as falsas injetadas
      await aplicaLossg(cx, "450000", []); // os blocos de verdade, até a chave
      const dep400 = LOSSG_REG["400000"]!.MD5[SIG_SCL].depois;
      const baixa = fakeSuc("460000", SIG_SCL, dep400, M64("e")); // a de baixo: o DEPOIS dela NÃO é o texto vivo
      const cima = fakeSuc("470000", SIG_SCL, M64("e"), await md5De(cx, SIG_SCL)); // a de cima (ANTES = DEPOIS da de baixo): o DEPOIS dela É o texto vivo
      const chamadas: string[] = [];
      const espia = async (_c: unknown, rel: string) => { chamadas.push(rel); };
      // a de baixo está viva pela cadeia (a de cima, registrada depois, já está no texto): reaplicá-la faria a guarda da migration recusar
      await aplicaLossg(cx, "450000", [baixa, cima], espia);
      expect(chamadas, "nenhuma das duas é reaplicada").toEqual([]);
      // contraprova: sem a de cima registrada, a de baixo NÃO está viva e entra
      await aplicaLossg(cx, "450000", [baixa], espia);
      expect(chamadas).toEqual([baixa.arq.mig]);
    });
  });
});

describe.skipIf(!RODA)("loss-geral T7 — harness lossg: aplica / desfaz DENTRO da txn", () => {
  it("`aplicaLossg` é idempotente e `lossgViva` acompanha o que há no disco; `voltaLossgSePreciso` devolve ao ANTES (e é no-op se já está)", async () => {
    await withTx(async (cx) => {
      const nBlocos = lossgBlocos().length;
      await voltaLossgSePreciso(cx);
      expect(await lossgViva(cx)).toBe(false);
      await aplicaLossg(cx);
      expect(await lossgViva(cx)).toBe(nBlocos > 0);
      await aplicaLossg(cx); // 2ª vez: no-op
      expect(await lossgViva(cx)).toBe(nBlocos > 0);
      await voltaLossgSePreciso(cx);
      expect(await lossgViva(cx)).toBe(false);
      await voltaLossgSePreciso(cx); // no-op
      expect(await lossgViva(cx)).toBe(false);
    });
  });
});
