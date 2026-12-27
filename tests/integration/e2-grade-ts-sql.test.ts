/**
 * E2 (grade do Produto Acabado/Importado <-> card em mao dupla) - Tarefa 8: PARIDADE da regra pura da tela (`@/lib/grade-comprado`) com o banco
 * (`_grade_comprado_confere` / `_pa_grade_variante`, migration 20261231999710).
 *
 * 200 casos gerados com semente fixa (falha reproduz) + casos de borda escritos a mao. Cada caso e UMA cor (uma linha) conferida pelo banco E pela tela com as
 * MESMAS entradas cruas (peso/quantidade em numero, em texto, negativo, fracionario): o veredito (ok / fora / total invalido) e a linha `esperado` tem de ser
 * os mesmos. Alem disso `refazerLinhaPeloTotal` e comparada com a linha que o banco calcula para o mesmo total (inclusive nos casos que passam).
 *
 * Mecanica: uma conexao, BEGIN...ROLLBACK (nada grava); 2 grupos de produto nascem na transacao (um "Acessorios" e um comum); a recusa do banco desfaz so o caso
 * (SAVEPOINT / ROLLBACK TO). Chaves de tamanho so em maiusculas/digitos (o desempate do maior resto e pela chave, e o banco ordena por collation).
 */
import { describe, expect, it } from "vitest";
import { hasDb, withTx, ehBancoLocal, TENANT_TESTE } from "./db";
import { lerGradeForaProporcao } from "@/lib/erro-mensagem";
import { linhaNaProporcao, refazerLinhaPeloTotal } from "@/lib/grade-comprado";

const RODA = hasDb && ehBancoLocal();
const J = (v: unknown) => JSON.stringify(v);

// ── gerador com semente (mulberry32) ─────────────────────────────────────────────────────────────────────────────────
function prng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAMANHOS: string[][] = [
  ["PP", "P", "M", "G", "GG"],
  ["P", "M", "G"],
  ["34", "36", "38", "40", "42"],
  ["P", "M", "G", "GG", "EG"],
  ["UN"],
];

type Caso = { nome: string; grupo: "acessorio" | "comum" | "nulo"; proporcao: unknown; linha: unknown };

/** Referencia independente da `canon` do banco, so para conferir o `esperado` dos casos que passam (arredonda, tira o que e <= 0). */
function canonRef(l: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(l)) {
    const n = typeof v === "number" ? v : typeof v === "string" && /^\s*[+-]?(\d+(\.\d*)?|\.\d+)\s*$/.test(v) ? Number(v) : 0;
    const r = Math.round(n);
    if (r > 0) out[k] = r;
  }
  return out;
}

function proporcaoAleatoria(r: () => number, tam: string[]): unknown {
  const modo = Math.floor(r() * 12);
  if (modo === 0) return {}; // vazia
  if (modo === 1) return Object.fromEntries(tam.map((t) => [t, 0])); // so zeros
  const out: Record<string, unknown> = {};
  for (const t of tam) {
    if (r() < 0.15) continue; // tamanho sem peso
    const x = r();
    if (modo === 2) out[t] = [0.5, 1.5, 2.5, 1, 3][Math.floor(r() * 5)]; // pesos decimais
    else if (modo === 3) out[t] = String(1 + Math.floor(r() * 5)); // peso em texto
    else if (modo === 4) out[t] = x < 0.2 ? -1 : Math.floor(r() * 4); // negativo e zero no meio
    else out[t] = Math.floor(r() * 8); // inteiros 0..7 (o caso comum)
  }
  return out;
}

function linhaAleatoria(r: () => number, tam: string[]): Record<string, unknown> {
  const chaves = new Set<string>(tam);
  if (r() < 0.15) chaves.add("XG"); // tamanho que nao esta na proporcao
  const out: Record<string, unknown> = {};
  for (const k of chaves) {
    if (r() < 0.35) continue;
    const x = r();
    if (x < 0.08) out[k] = Math.floor(r() * 10) + 0.4 + (r() < 0.5 ? 0.2 : 0); // fracionario (arredonda)
    else if (x < 0.14) out[k] = String(Math.floor(r() * 20)); // quantidade em texto
    else if (x < 0.18) out[k] = -Math.floor(r() * 5) - 1; // negativo (vale 0)
    else out[k] = Math.floor(r() * (r() < 0.8 ? 12 : 80));
  }
  return out;
}

describe.skipIf(!RODA)("e2-grade-ts-sql (999710) - paridade TS x SQL da proporcao por cor", () => {
  it("200 casos gerados + bordas: linhaNaProporcao e refazerLinhaPeloTotal dao o MESMO que o banco", async () => {
    await withTx(async (c) => {
      const pronto = await c.query("SELECT to_regprocedure('public._grade_comprado_confere(uuid,jsonb,jsonb)') IS NOT NULL AS ok");
      expect(pronto.rows[0].ok, "999710 aplicada na copia local").toBe(true);

      const nome = (s: string) => `E2G paridade ${s} ${Math.floor(Math.random() * 1e9)}`;
      const grupos: Record<Caso["grupo"], string | null> = {
        acessorio: (await c.query("INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [TENANT_TESTE, nome("Acessorios")])).rows[0].id,
        comum: (await c.query("INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [TENANT_TESTE, nome("Roupas")])).rows[0].id,
        nulo: null,
      };
      // o banco acha que e acessorio so pelo nome: confere antes de confiar
      expect((await c.query("SELECT public._grupo_eh_acessorio($1::uuid) AS a, public._grupo_eh_acessorio($2::uuid) AS b", [grupos.acessorio, grupos.comum])).rows[0]).toEqual({ a: true, b: false });

      // ── casos de borda (escritos a mao) ─────────────────────────────────────────────────────────────────────────
      const casos: Caso[] = [
        { nome: "1/2/1 certo", grupo: "comum", proporcao: { P: 1, M: 2, G: 1 }, linha: { P: 1, M: 2, G: 1 } },
        { nome: "1/2/1 errado", grupo: "comum", proporcao: { P: 1, M: 2, G: 1 }, linha: { P: 2, M: 2, G: 0 } },
        { nome: "empate de resto (10 em 1/2/1)", grupo: "comum", proporcao: { P: 1, M: 2, G: 1 }, linha: { G: 3, M: 5, P: 2 } },
        { nome: "empate de resto, linha trocada", grupo: "comum", proporcao: { P: 1, M: 2, G: 1 }, linha: { G: 2, M: 5, P: 3 } },
        { nome: "acessorio certo", grupo: "acessorio", proporcao: { P: 1, M: 2 }, linha: { UN: 5 } },
        { nome: "acessorio com P", grupo: "acessorio", proporcao: { P: 1, M: 2 }, linha: { UN: 3, P: 2 } },
        { nome: "acessorio proporcao vazia", grupo: "acessorio", proporcao: {}, linha: { UN: 7 } },
        { nome: "proporcao vazia, linha cheia", grupo: "comum", proporcao: {}, linha: { P: 2 } },
        { nome: "proporcao vazia, linha vazia", grupo: "comum", proporcao: {}, linha: {} },
        { nome: "proporcao so zeros, linha cheia", grupo: "comum", proporcao: { P: 0, M: 0 }, linha: { P: 2 } },
        { nome: "grupo nulo e proporcao boa", grupo: "nulo", proporcao: { P: 1, M: 1 }, linha: { P: 2, M: 2 } },
        { nome: "linha toda zero", grupo: "comum", proporcao: { P: 1, M: 1 }, linha: { P: 0, M: 0 } },
        { nome: "linha so negativa", grupo: "comum", proporcao: { P: 1, M: 1 }, linha: { P: -3 } },
        { nome: "peso 0 ao lado de positivo", grupo: "comum", proporcao: { P: 1, M: 0, G: 1 }, linha: { P: 2, G: 2 } },
        { nome: "pesos em texto", grupo: "comum", proporcao: { P: "1", M: " 2 ", G: "1" }, linha: { P: 1, M: 2, G: 1 } },
        { nome: "quantidade em texto e fracionaria", grupo: "comum", proporcao: { P: 1, M: 2, G: 1 }, linha: { P: "1", M: 1.6, G: 1.4 } },
        { nome: "total acima do inteiro do banco", grupo: "comum", proporcao: { P: 1, M: 2, G: 1 }, linha: { P: 2147483648 } },
        { nome: "total no limite do inteiro", grupo: "acessorio", proporcao: {}, linha: { UN: 2147483647 } },
        { nome: "1000 em 1-4-7 (tres fracoes iguais)", grupo: "comum", proporcao: { P: 1, M: 4, G: 7 }, linha: { P: 83, M: 333, G: 584 } },
      ];

      // ── 200 gerados: metade a partir da linha CERTA do banco (com ou sem uma perturbacao), metade aleatoria ─────────────
      const r = prng(20261226);
      const sorteios: { tam: string[]; grupo: Caso["grupo"]; proporcao: unknown; total: number; modo: number }[] = [];
      for (let i = 0; i < 200; i++) {
        const tam = TAMANHOS[Math.floor(r() * TAMANHOS.length)];
        const grupo: Caso["grupo"] = r() < 0.15 ? "acessorio" : r() < 0.1 ? "nulo" : "comum";
        const proporcao = proporcaoAleatoria(r, tam);
        const total = 1 + Math.floor(r() * (r() < 0.85 ? 400 : 5000));
        sorteios.push({ tam, grupo, proporcao, total, modo: Math.floor(r() * 4) }); // 0,1 = aleatoria · 2 = certa · 3 = certa perturbada
      }
      for (const [i, s] of sorteios.entries()) {
        let linha: Record<string, unknown>;
        if (s.modo <= 1) {
          linha = linhaAleatoria(r, s.tam);
        } else {
          // a linha que o PROPRIO banco calcula para este total (independente da tela)
          const v = await c.query("SELECT public._grade_comprado_canon(public._pa_grade_variante($1::uuid, public._grade_comprado_prop_canon($2::jsonb), $3::int)) AS l", [grupos[s.grupo], J(s.proporcao), s.total]);
          linha = { ...(v.rows[0].l as Record<string, number>) };
          if (s.modo === 3) {
            const ks = Object.keys(linha);
            if (ks.length >= 2) {
              const de = ks[Math.floor(r() * ks.length)];
              const para = ks[Math.floor(r() * ks.length)];
              if (de !== para && (linha[de] as number) > 0) {
                linha[de] = (linha[de] as number) - 1;
                linha[para] = ((linha[para] as number) ?? 0) + 1; // mesma soma, uma peca em outro tamanho
              }
            } else {
              linha.XG = 1; // tamanho de fora
            }
          }
        }
        casos.push({ nome: `gerado ${i} (modo ${s.modo})`, grupo: s.grupo, proporcao: s.proporcao, linha });
      }

      // ── confere cada caso: banco x tela ─────────────────────────────────────────────────────────────────────────────
      const contagem = { ok: 0, fora: 0, soma0: 0, totalInvalido: 0 };
      const divergencias: string[] = [];
      let n = 0;
      for (const cs of casos) {
        n++;
        const acessorio = cs.grupo === "acessorio";
        const linhaCrua = cs.linha as Record<string, number>;
        const propCrua = cs.proporcao as Record<string, number>;

        // SQL: a conferencia
        let sql: { ok: boolean; esperado: Record<string, number>; total: boolean };
        await c.query("SAVEPOINT caso");
        try {
          await c.query("SELECT public._grade_comprado_confere($1::uuid, $2::jsonb, $3::jsonb)", [grupos[cs.grupo], J(cs.proporcao), J([{ variante_numero: 0, grades: cs.linha }])]);
          sql = { ok: true, esperado: canonRef(cs.linha as Record<string, unknown>), total: false };
          await c.query("RELEASE SAVEPOINT caso");
        } catch (e: any) {
          await c.query("ROLLBACK TO SAVEPOINT caso");
          await c.query("RELEASE SAVEPOINT caso");
          const msg = String(e?.message ?? "");
          if (/^grade_total_invalido: v0$/.test(msg)) sql = { ok: false, esperado: {}, total: true };
          else {
            const f = lerGradeForaProporcao(msg);
            if (!f) throw new Error(`caso "${cs.nome}": recusa inesperada do banco: ${msg}`);
            expect(f.varianteNumero, cs.nome).toBe(0);
            sql = { ok: false, esperado: f.esperado, total: false };
          }
        }

        // TS: a tela
        const ts = linhaNaProporcao(acessorio, propCrua, linhaCrua);

        const soma0 = Object.keys(canonRef(cs.linha as Record<string, unknown>)).length === 0;
        if (soma0) contagem.soma0++;
        else if (sql.total) contagem.totalInvalido++;
        else if (sql.ok) contagem.ok++;
        else contagem.fora++;

        if (ts.ok !== sql.ok || J(ordena(ts.esperado)) !== J(ordena(sql.esperado))) {
          divergencias.push(`#${n} ${cs.nome}\n   proporcao=${J(cs.proporcao)} grupo=${cs.grupo} linha=${J(cs.linha)}\n   banco: ok=${sql.ok} esperado=${J(sql.esperado)}\n   tela:  ok=${ts.ok} esperado=${J(ts.esperado)}`);
        }

        // TS: a linha refeita pelo total x a que o banco calcula para o MESMO total (so quando o banco aceita o total)
        const soma = Object.values(canonRef(cs.linha as Record<string, unknown>)).reduce((a, b) => a + b, 0);
        if (soma > 0 && soma <= 2147483647) {
          const v = await c.query("SELECT public._grade_comprado_canon(public._pa_grade_variante($1::uuid, public._grade_comprado_prop_canon($2::jsonb), $3::int)) AS l", [grupos[cs.grupo], J(cs.proporcao), soma]);
          const refeita = refazerLinhaPeloTotal(acessorio, propCrua, soma);
          if (J(ordena(refeita)) !== J(ordena(v.rows[0].l))) {
            divergencias.push(`#${n} ${cs.nome} (refazer)\n   proporcao=${J(cs.proporcao)} grupo=${cs.grupo} total=${soma}\n   banco: ${J(v.rows[0].l)}\n   tela:  ${J(refeita)}`);
          }
        }
      }

      expect(casos.length).toBeGreaterThanOrEqual(200);
      expect(divergencias, `divergencias TS x SQL:\n${divergencias.join("\n")}`).toEqual([]);
      // o gerador cobre os dois veredictos (se so desse "fora" o teste nao provaria o "ok") e as bordas
      expect(contagem.ok, JSON.stringify(contagem)).toBeGreaterThanOrEqual(40);
      expect(contagem.fora, JSON.stringify(contagem)).toBeGreaterThanOrEqual(40);
      expect(contagem.soma0, JSON.stringify(contagem)).toBeGreaterThanOrEqual(3);
      expect(contagem.totalInvalido, JSON.stringify(contagem)).toBeGreaterThanOrEqual(1);
    });
  });
});

/** Chaves em ordem fixa, para comparar linhas como texto. */
function ordena(l: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(l).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
