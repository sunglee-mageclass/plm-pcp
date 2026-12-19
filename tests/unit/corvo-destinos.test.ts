/**
 * corvo T1 — `destinosDoCorvo` (src/lib/corvo/destinos.ts): para onde o card pode ir e o que falta para cada destino.
 * O corvo só CONSOME `faltandoPara`/`destinoDrop`/`podeEntrarHoje` (nenhum requisito recalculado) — aqui se prova que a conta
 * dele é a MESMA do quadro (`opcoesMoverAuto`/`opcoesMoverHoje`, o "Mover para…" do selo da etapa).
 */
import { describe, expect, it } from "vitest";
import { destinosDoCorvo } from "@/lib/corvo/destinos";
import { normalizarTransicoes } from "@/lib/corvo/transicoes";
import { destinoDrop, entradaParaDerivacao, faltandoPara } from "@/lib/kanban-auto";
import { opcoesMoverAuto } from "@/components/planejamento/planejamento-detail/ficha/etapa-mover";
import { opcoesMoverHoje, podeEntrarHoje } from "@/components/planejamento/planejamento-detail/ficha/etapa-kanban";
import { FLUXO_A, REQS_A } from "../fixtures/kanban-auto-casos";
import { BOARD_CORVO, CASOS_DESTINOS, cfgCorvo, modeloDoCaso, type CasoDestinos } from "../fixtures/corvo-destinos-casos";

function rodar(c: CasoDestinos) {
  const cfg = cfgCorvo(c.cfg);
  const modelo = modeloDoCaso(c);
  const r = destinosDoCorvo({ modelo, cfg, cond: c.cond, statusEfetivo: c.status, transicoes: c.transicoes });
  return { r, cfg, modelo };
}

describe("destinosDoCorvo — fixture (casos do desenho §5.1, RF-1, RF-2)", () => {
  it("o board do exemplo bate com o FLUXO_A do quadro (a fixture reusa a mesma régua)", () => {
    expect(BOARD_CORVO.map((c) => c.key)).toEqual(FLUXO_A);
  });

  it.each(CASOS_DESTINOS)("destinosDoCorvo: $nome", (c) => {
    const { r } = rodar(c);
    expect(r.seguir.map((d) => ({ key: d.key, faltando: d.faltando, acao: d.acao }))).toEqual(c.esperado.seguir);
    expect(r.manuais.map((d) => d.key)).toEqual(c.esperado.manuais);
    expect(r.seguir.filter((d) => d.estrela).length).toBe(r.seguir.length ? 1 : 0);
    expect(r.seguir.length ? r.seguir[0].estrela : false).toBe(r.seguir.length > 0);
    expect(r.manuais.some((d) => d.estrela)).toBe(false);
    expect(r.atual).toBe(c.status);
  });

  it("os destinos não repetem coluna nem incluem a atual, e `seguir` vem por faltando.length crescente", () => {
    for (const c of CASOS_DESTINOS) {
      const { r } = rodar(c);
      const keys = [...r.seguir, ...r.manuais].map((d) => d.key);
      expect(new Set(keys).size, c.nome).toBe(keys.length);
      expect(keys, c.nome).not.toContain(c.status);
      const tamanhos = r.seguir.map((d) => d.faltando.length);
      expect(tamanhos, c.nome).toEqual([...tamanhos].sort((a, b) => a - b));
    }
  });

  it("label vem do board da loja (labelDaColuna)", () => {
    const { r } = rodar(CASOS_DESTINOS[0]);
    expect(r.seguir.map((d) => d.label)).toEqual(["Etapa A", "Etapa B", "Etapa C", "Etapa D"]);
    expect(r.manuais.map((d) => d.label)).toEqual(["Stand By", "Reprovado"]);
  });
});

describe("destinosDoCorvo — mesma conta do quadro", () => {
  it("chave ligada: faltando de cada destino de 'seguir' == faltandoPara(entrada, key) e acao == destinoDrop(entrada, key).acao", () => {
    let conferidos = 0;
    for (const c of CASOS_DESTINOS) {
      const { r, cfg, modelo } = rodar(c);
      if (!cfg.kanban_automatico) continue;
      const entrada = entradaParaDerivacao(modelo, cfg, c.cond);
      for (const d of [...r.seguir, ...r.manuais]) {
        expect(d.acao, `${c.nome} · ${d.key}`).toBe(destinoDrop(entrada, d.key).acao);
        if (r.seguir.includes(d)) {
          expect(d.faltando, `${c.nome} · ${d.key}`).toEqual(faltandoPara(entrada, d.key));
          conferidos++;
        }
      }
    }
    expect(conferidos).toBeGreaterThan(10);
  });

  it("chave ligada: destino que o quadro ACEITA (soltar/fixar/nada) tem faltando []; só bloquear_faltando carrega a lista (manual não 'exige' nada)", () => {
    let manuaisFixar = 0;
    for (const c of CASOS_DESTINOS) {
      const { r, cfg } = rodar(c);
      if (!cfg.kanban_automatico) continue;
      for (const d of [...r.seguir, ...r.manuais]) {
        if (d.acao === "bloquear_faltando") expect(d.faltando.length, `${c.nome} · ${d.key}`).toBeGreaterThan(0);
        else expect(d.faltando, `${c.nome} · ${d.key}`).toEqual([]);
      }
      // stand_by/reprovado da fixture 1: o card ainda não cumpriu a/b, mas o quadro deixa fixar o card ali sem requisito
      manuaisFixar += r.manuais.filter((d) => d.acao === "fixar").length;
    }
    expect(manuaisFixar).toBeGreaterThan(0);
  });

  it("chave ligada: coincide com o 'Mover para…' do quadro (opcoesMoverAuto) — bloqueada ⇔ bloquear_faltando", () => {
    for (const c of CASOS_DESTINOS) {
      const { r, cfg, modelo } = rodar(c);
      if (!cfg.kanban_automatico) continue;
      const menu = new Map(opcoesMoverAuto({ modelo, statusEfetivo: c.status, cfg, cond: c.cond }).map((o) => [o.key, o]));
      for (const d of [...r.seguir, ...r.manuais]) {
        const o = menu.get(d.key);
        expect(o, `${c.nome} · ${d.key} existe no menu`).toBeDefined();
        expect(o!.bloqueada, `${c.nome} · ${d.key}`).toBe(d.acao === "bloquear_faltando");
      }
    }
  });

  it("chave desligada: faltando == podeEntrarHoje(...).faltando e coincide com opcoesMoverHoje (bloqueada ⇔ falta algo)", () => {
    let conferidos = 0;
    for (const c of CASOS_DESTINOS) {
      const { r, cfg, modelo } = rodar(c);
      if (cfg.kanban_automatico) continue;
      const menu = new Map(opcoesMoverHoje({ origem: modelo.origem, statusEfetivo: c.status, cfg, cond: c.cond }).map((o) => [o.key, o]));
      for (const d of [...r.seguir, ...r.manuais]) {
        const chk = podeEntrarHoje({ origem: modelo.origem, para: d.key, cfg, cond: c.cond });
        expect(d.faltando, `${c.nome} · ${d.key}`).toEqual(chk.faltando.map((f) => f.key));
        expect(d.acao, `${c.nome} · ${d.key}`).toBe(chk.ok ? "fixar" : "bloquear_faltando");
        expect(menu.get(d.key)?.bloqueada, `${c.nome} · ${d.key}`).toBe(!chk.ok);
        conferidos++;
      }
    }
    expect(conferidos).toBeGreaterThan(5);
  });
});

describe("destinosDoCorvo — regras do desenho", () => {
  it("[RF-1] card fixado em coluna manual: soltar fica em 'seguir' com faltando [] (nunca 'faltam 0')", () => {
    const c = CASOS_DESTINOS.find((x) => x.nome.startsWith("3."))!;
    const { r } = rodar(c);
    const soltar = r.seguir.filter((d) => d.acao === "soltar");
    expect(soltar.map((d) => d.key)).toEqual(["b"]);
    for (const d of soltar) expect(d.faltando).toEqual([]);
    expect(r.atual).toBe("stand_by");
    expect([...r.seguir, ...r.manuais].some((d) => d.key === "stand_by")).toBe(false);
  });

  it("[I-2] soltar sobre a e sobre b pousam em b: UM destino 'b' (★, rótulo da coluna de pouso); 'a' não é oferecida", () => {
    const { r } = rodar(CASOS_DESTINOS.find((x) => x.nome.startsWith("3."))!);
    expect(r.seguir.map((d) => d.key)).toEqual(["b", "c", "d"]);
    expect(r.seguir[0]).toMatchObject({ key: "b", label: "Etapa B", acao: "soltar", faltando: [], pousa_em: "b", estrela: true });
    expect([...r.seguir, ...r.manuais].map((d) => d.key)).not.toContain("a");
  });

  it("[I-2] o corvo nunca oferece uma coluna onde o card não pousa: pousa_em === key em TODO destino, e o quadro confirma (destinoDrop.status)", () => {
    let soltar = 0;
    for (const c of CASOS_DESTINOS) {
      const { r, cfg, modelo } = rodar(c);
      const entrada = cfg.kanban_automatico ? entradaParaDerivacao(modelo, cfg, c.cond) : null;
      for (const d of [...r.seguir, ...r.manuais]) {
        expect(d.pousa_em, `${c.nome} · ${d.key}`).toBe(d.key);
        // ligada: soltar/fixar são arrastes aceitos — o status resultante do quadro é a própria coluna oferecida
        if (entrada && (d.acao === "soltar" || d.acao === "fixar")) {
          expect(destinoDrop(entrada, d.key).status, `${c.nome} · ${d.key}`).toBe(d.key);
          if (d.acao === "soltar") soltar++;
        }
      }
    }
    expect(soltar).toBeGreaterThan(0);
  });

  it("[I-2] as colunas de origem de um soltar que pousa noutro lugar existem no quadro com status ≠ origem (a razão de juntar)", () => {
    // sonda do cenário do caso 3: soltar sobre `a` ou sobre `b` devolve o card a `b`
    const c = CASOS_DESTINOS.find((x) => x.nome.startsWith("3."))!;
    const { cfg, modelo } = rodar(c);
    const entrada = entradaParaDerivacao(modelo, cfg, c.cond);
    expect(destinoDrop(entrada, "a")).toMatchObject({ acao: "soltar", status: "b" });
    expect(destinoDrop(entrada, "b")).toMatchObject({ acao: "soltar", status: "b" });
  });

  it("a `entrada` (piso do fluxo) NUNCA aparece em `manuais` — em nenhum caso, chave ligada ou desligada; 'mover à mão' é saída lateral", () => {
    for (const c of CASOS_DESTINOS) {
      const { r } = rodar(c);
      expect(r.manuais.map((d) => d.key), c.nome).not.toContain("entrada");
    }
    // card parado em stand_by (o caso em que ela era candidata): ligada e desligada
    for (const nome of ["3.", "5b."]) {
      const { r } = rodar(CASOS_DESTINOS.find((x) => x.nome.startsWith(nome))!);
      expect(r.manuais.map((d) => d.key), nome).toEqual(["reprovado"]);
      expect(r.seguir.map((d) => d.key), nome).not.toContain("entrada");
    }
  });

  it("entrada COM requisito próprio não é manual: segue em `seguir` (só a entrada SEM requisito sai da lista)", () => {
    // card fixado em stand_by e o requisito da própria entrada (q) ainda não cumprido: a posição derivada é a entrada; soltar nela pousa nela
    const cfg = cfgCorvo({ kanban_requisitos: { ...REQS_A, entrada: ["q"] } });
    const r = destinosDoCorvo({
      modelo: { origem: null, status_desenvolvimento: "stand_by", ordem_criacao_enviada: true, lancado: false },
      cfg, cond: {}, statusEfetivo: "stand_by",
    });
    expect(r.seguir.find((d) => d.key === "entrada")).toMatchObject({ acao: "soltar", faltando: [], pousa_em: "entrada" });
    expect(r.seguir[0].key).toBe("entrada"); // faltando [] e 1º do fluxo ⇒ ★
    expect(r.manuais.map((d) => d.key)).toEqual(["reprovado"]);
  });

  it("[RF-2] bloquear_ja_cumprida nunca aparece (nem em 'seguir' nem em 'manuais') em nenhum caso da fixture", () => {
    for (const c of CASOS_DESTINOS) {
      const { r } = rodar(c);
      for (const d of [...r.seguir, ...r.manuais]) {
        expect(d.acao, `${c.nome} · ${d.key}`).not.toBe("bloquear_ja_cumprida");
        expect(d.acao, `${c.nome} · ${d.key}`).not.toBe("fora_do_fluxo");
      }
    }
  });

  it("[RF-2] o quadro de fato recusa as colunas que o corvo escondeu (card atrasado em a, tudo cumprido)", () => {
    const c = CASOS_DESTINOS.find((x) => x.nome.startsWith("4b."))!;
    const { cfg, modelo } = rodar(c);
    const entrada = entradaParaDerivacao(modelo, cfg, c.cond);
    for (const k of ["entrada", "b", "c"]) expect(destinoDrop(entrada, k).acao, k).toBe("bloquear_ja_cumprida");
  });

  it("coluna removida do board / fora do fluxo nunca aparece (transições, board enxuto, comprado)", () => {
    // transições citando coluna inexistente
    const t = rodar(CASOS_DESTINOS.find((x) => x.nome.startsWith("6b."))!);
    expect([...t.r.seguir, ...t.r.manuais].map((d) => d.key)).not.toContain("zzz");
    // coluna `d` removida do board da loja (mesmo citada nas transições)
    const semD = BOARD_CORVO.filter((c) => c.key !== "d");
    const cfg = cfgCorvo({ status_kanban: semD });
    const r = destinosDoCorvo({
      modelo: { origem: null, status_desenvolvimento: "a", ordem_criacao_enviada: true, lancado: false },
      cfg, cond: { x: true }, statusEfetivo: "a", transicoes: { a: ["b", "d"] },
    });
    expect([...r.seguir, ...r.manuais].map((d) => d.key)).toEqual(["b"]);
    const r2 = destinosDoCorvo({
      modelo: { origem: null, status_desenvolvimento: "a", ordem_criacao_enviada: true, lancado: false },
      cfg, cond: { x: true }, statusEfetivo: "a",
    });
    expect([...r2.seguir, ...r2.manuais].map((d) => d.key)).not.toContain("d");
    // comprado: só o fluxo da revenda
    const c7 = rodar(CASOS_DESTINOS.find((x) => x.nome.startsWith("7."))!);
    for (const d of [...c7.r.seguir, ...c7.r.manuais]) expect(["entrada", "b", "d"]).toContain(d.key);
  });

  it("reprovado é SEMPRE manual: requisito configurado nele não o põe em 'seguir'", () => {
    const cfg = cfgCorvo({ kanban_requisitos: { ...REQS_A, reprovado: ["q"] } });
    const r = destinosDoCorvo({
      modelo: { origem: null, status_desenvolvimento: "a", ordem_criacao_enviada: true, lancado: false },
      cfg, cond: { x: true }, statusEfetivo: "a",
    });
    expect(r.seguir.map((d) => d.key)).not.toContain("reprovado");
    expect(r.manuais.map((d) => d.key)).toContain("reprovado");
  });

  it("transicoes vazias ou de outra coluna não valem: cai na regra padrão", () => {
    const base = CASOS_DESTINOS.find((x) => x.nome.startsWith("2."))!;
    for (const transicoes of [{ a: [] as string[] }, { b: ["c"] }, {}]) {
      const { r } = rodar({ ...base, transicoes });
      expect(r.seguir.map((d) => d.key)).toEqual(["b", "c", "d"]);
    }
  });

  it("coluna com nome de propriedade do Object (`constructor`, `hasOwnProperty`, `toString`, `__proto__`…) não herda lista do protótipo: não estoura e cai na regra padrão, igual a sem `transicoes`", () => {
    const base = CASOS_DESTINOS.find((x) => x.nome.startsWith("2."))!;
    for (const status of ["constructor", "hasOwnProperty", "toString", "valueOf", "__proto__", "isPrototypeOf"]) {
      const semConfig = rodar({ ...base, status, transicoes: undefined }).r;
      expect(() => rodar({ ...base, status, transicoes: {} }), status).not.toThrow();
      expect(rodar({ ...base, status, transicoes: {} }).r, status).toEqual(semConfig);
    }
    // a lista PRÓPRIA continua valendo (inclusive vinda de JSON.parse, onde `__proto__` é chave comum)
    const propria = JSON.parse('{"constructor":["b"],"__proto__":["c"]}') as Record<string, string[]>;
    expect(rodar({ ...base, status: "constructor", transicoes: propria }).r.seguir.map((d) => d.key)).toEqual(["b"]);
    expect(rodar({ ...base, status: "__proto__", transicoes: propria }).r.seguir.map((d) => d.key)).toEqual(["c"]);
  });

  it("[RF-1] lista 100% órfã: normalizada = o mesmo card SEM transicoes; crua deixaria o corvo sem destino (por isso todo leitor normaliza)", () => {
    const base = CASOS_DESTINOS.find((x) => x.nome.startsWith("2."))!;
    const c6c = CASOS_DESTINOS.find((x) => x.nome.startsWith("6c."))!;
    const crua = { a: ["zzz"] };
    const semConfig = rodar({ ...base, transicoes: undefined }).r;
    // o caso 6c carrega o valor JÁ normalizado: é o próprio `{}` da regra padrão
    expect(c6c.transicoes).toEqual({});
    expect(rodar(c6c).r).toEqual(semConfig);
    expect(rodar({ ...base, transicoes: normalizarTransicoes(crua, BOARD_CORVO.map((c) => c.key)) }).r).toEqual(semConfig);
    // controle: SEM normalizar, `destinos.ts` obedece a lista (não vazia) e devolve zero destinos — é o buraco que a normalização fecha
    const muda = rodar({ ...base, transicoes: crua }).r;
    expect(muda.seguir).toEqual([]);
    expect(muda.manuais).toEqual([]);
  });

  it("sem status efetivo (card fora do kanban): não quebra e lista o fluxo todo menos a entrada (piso)", () => {
    const cfg = cfgCorvo();
    const r = destinosDoCorvo({
      modelo: { origem: null, status_desenvolvimento: null, ordem_criacao_enviada: false, lancado: false },
      cfg, cond: {}, statusEfetivo: null,
    });
    expect(r.atual).toBeNull();
    expect(r.seguir.length + r.manuais.length).toBe(FLUXO_A.length - 1);
  });
});
