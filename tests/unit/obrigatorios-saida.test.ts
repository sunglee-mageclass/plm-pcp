/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 7: o LIMITE da saída de coluna (D9) no cliente.
 * Roda a MESMA fixture do banco (`tests/fixtures/obrigatorios-casos.json`, lista `saida`) em `limiteObrig`, `destinoOk` e `caparDerivacao`: o esperado é o do SQL
 * (`_obrig_limite_puro`, `_obrig_destino_ok`, `_obrig_capar_derivacao`), inclusive os casos `capar_teto_manual_*` da R6. Os `reqs` do kanban saem do campo `manuais` do caso do mesmo jeito
 * que o teste do banco (`reqsDe` em obrig-regua.test.ts): um requisito qualquer em cada coluna do fluxo que não está em `manuais`; o Reprovado é sempre manual.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Derivacao } from "@/lib/kanban-auto";
import { caparDerivacao, destinoOk, limiteObrig } from "@/lib/obrigatorios/saida";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
interface CasoSaida {
  nome: string; fluxo: string[]; colunas: Record<string, string>; cond: Record<string, boolean>; status: string; limite: string | null; faltam: string[];
  manuais?: string[]; para?: string; destinoOk?: boolean; destinos?: Record<string, boolean>;
  derivacao?: { alvo: string; resultado?: string; fixado?: boolean }; capado?: Record<string, unknown>;
}
const casos = (): CasoSaida[] => JSON.parse(readFileSync(ROOT + "tests/fixtures/obrigatorios-casos.json", "utf8")).saida;

/** `_reqs` do kanban como o teste do banco os monta (obrig-regua.test.ts, `reqsDe`). */
const reqsDe = (c: { fluxo: string[]; manuais?: string[] }): Record<string, string[]> =>
  Object.fromEntries(c.fluxo.filter((k) => !(c.manuais ?? []).includes(k) && k !== "reprovado").map((k) => [k, ["x"]]));
/** A derivação completa do caso, como o teste do banco a monta. */
const derivacaoDe = (c: CasoSaida): Derivacao =>
  ({ derivavel: true, entrada: c.fluxo[0], resultado: c.derivacao!.alvo, fixado: false, primeiraFalha: null, faltando: [], ...c.derivacao }) as Derivacao;

describe("obrigatórios — limiteObrig (fixture `saida`, mesmos esperados do SQL)", () => {
  it("a fixture tem os 31+ casos", () => expect(casos().length).toBeGreaterThanOrEqual(31));
  for (const c of casos()) {
    it(`${c.nome}: limite e o que falta`, () => {
      expect(limiteObrig(c.fluxo, c.colunas, c.cond, c.status)).toEqual({ limite: c.limite, faltam: c.faltam });
    });
  }
});

describe("obrigatórios — destinoOk (fixture `saida`)", () => {
  it("os destinos dos casos (25+ conferências)", () => {
    let n = 0;
    for (const c of casos()) {
      const lim = limiteObrig(c.fluxo, c.colunas, c.cond, c.status);
      const pares: [string, boolean][] = [...(c.para !== undefined ? [[c.para, c.destinoOk!] as [string, boolean]] : []), ...Object.entries(c.destinos ?? {})];
      for (const [para, ok] of pares) {
        n++;
        expect(destinoOk(c.fluxo, lim.limite, para), `${c.nome}: destino ${para}`).toBe(ok);
      }
    }
    expect(n).toBeGreaterThanOrEqual(25);
  });
  it("sem limite, destino vazio, Reprovado (qualquer caixa) e destino ou limite fora do fluxo: livre", () => {
    const fl = ["a", "b", "c"];
    expect(destinoOk(fl, null, "c")).toBe(true);
    expect(destinoOk(fl, "a", "")).toBe(true);
    expect(destinoOk(fl, "a", " Reprovado ")).toBe(true);
    expect(destinoOk(fl, "a", "zzz")).toBe(true);
    expect(destinoOk(fl, "zzz", "c")).toBe(true);
    expect(destinoOk(fl, "b", " C ")).toBe(false);
    expect(destinoOk(fl, " B ", "b")).toBe(true);
  });
});

describe("obrigatórios — caparDerivacao (fixture `saida`, inclusive os casos da R6)", () => {
  it("todos os casos com derivação: o que muda na saída é exatamente `capado`", () => {
    let n = 0;
    for (const c of casos()) {
      if (!c.derivacao) continue;
      n++;
      const d = derivacaoDe(c);
      const lim = limiteObrig(c.fluxo, c.colunas, c.cond, c.status);
      const r = caparDerivacao(d, c.fluxo, lim, reqsDe(c));
      expect(Object.entries(r).sort(), c.nome).toEqual(Object.entries({ ...d, ...(c.capado ?? {}) }).sort());
    }
    expect(n).toBeGreaterThanOrEqual(13);
  });
  it("R6: a coluna manual do teto só muda onde o MOTOR para; o limite e o destino continuam apontando a coluna manual", () => {
    const manuais = casos().filter((c) => c.nome.startsWith("capar_teto_manual"));
    expect(manuais.length).toBeGreaterThanOrEqual(6);
    for (const nome of ["capar_teto_manual_para_antes", "capar_teto_manual_ja_na_ultima_automatica", "capar_teto_manual_sem_automatica_antes"]) {
      const c = casos().find((x) => x.nome === nome)!;
      const lim = limiteObrig(c.fluxo, c.colunas, c.cond, c.status);
      expect(lim.limite, nome).toBe("c");
      expect(destinoOk(c.fluxo, lim.limite, "c"), nome).toBe(true);
    }
  });
  it("derivação intacta volta o MESMO objeto; a de entrada nunca é alterada", () => {
    const c = casos().find((x) => x.nome === "capar_sem_limite_nao_mexe")!;
    const d = derivacaoDe(c);
    expect(caparDerivacao(d, c.fluxo, { limite: null, faltam: [] }, reqsDe(c))).toBe(d);
    const c2 = casos().find((x) => x.nome === "capar_derivacao")!;
    const d2 = derivacaoDe(c2);
    const antes = JSON.stringify(d2);
    const r = caparDerivacao(d2, c2.fluxo, limiteObrig(c2.fluxo, c2.colunas, c2.cond, c2.status), reqsDe(c2));
    expect(r).not.toBe(d2);
    expect(JSON.stringify(d2)).toBe(antes);
  });
  it("não derivável e limite fora do fluxo: devolve a mesma derivação", () => {
    const base: Derivacao = { derivavel: false, entrada: "a", alvo: null, resultado: "b", fixado: false, primeiraFalha: null, faltando: [] };
    expect(caparDerivacao(base, ["a", "b"], { limite: "a", faltam: ["x"] }, {})).toBe(base);
    const der: Derivacao = { ...base, derivavel: true, alvo: "b" };
    expect(caparDerivacao(der, ["a", "b"], { limite: "zzz", faltam: ["x"] }, {})).toBe(der);
  });
});

describe("obrigatórios — limiteObrig com entrada ruim (nunca lança)", () => {
  it("colunas ou condições nulas e valor que não é texto", () => {
    const fl = ["a", "b", "c"];
    expect(limiteObrig(fl, null as unknown as Record<string, string>, {}, "a")).toEqual({ limite: null, faltam: [] });
    expect(limiteObrig(fl, { ncm_preenchido: "b" }, null as unknown as Record<string, boolean>, "a")).toEqual({ limite: "b", faltam: ["ncm_preenchido"] });
    expect(limiteObrig(fl, { ncm_preenchido: 5 as unknown as string }, {}, "a")).toEqual({ limite: null, faltam: [] });
  });
  it("condição só conta como cumprida se for exatamente true", () => {
    const fl = ["a", "b", "c"];
    expect(limiteObrig(fl, { ncm_preenchido: "b" }, { ncm_preenchido: 1 as unknown as boolean }, "a").limite).toBe("b");
    expect(limiteObrig(fl, { ncm_preenchido: "b" }, { ncm_preenchido: true }, "a").limite).toBeNull();
  });
  it("faltam sai na ordem do catálogo, não na da config", () => {
    const fl = ["a", "b", "c"];
    expect(limiteObrig(fl, { peso_preenchido: "a", ncm_preenchido: "a", categoria_definida: "a" }, {}, "a").faltam).toEqual(["categoria_definida", "ncm_preenchido", "peso_preenchido"]);
  });
});
