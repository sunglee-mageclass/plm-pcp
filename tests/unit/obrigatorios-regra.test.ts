/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 7: a régua, o veredito e a leitura da config no cliente.
 * Roda a MESMA fixture do banco (`tests/fixtures/obrigatorios-casos.json`, listas `regua` e `veredito`) em `exigidosNaPosicao` e `veredito`: o esperado é o do SQL
 * (`_obrig_exigidos`, `_obrig_veredito`). O anti-drift contra o banco vivo é `tests/integration/obrig-anti-drift.test.ts`.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OBRIG_CAMPOS, OBRIG_NA_COMPRADO, OBRIG_ROTULO, OBRIG_UNIDADES, condicoesDaUnidade } from "@/lib/obrigatorios/catalogo";
import {
  colunasEfetivas, colunasOrfas, exigidosNaPosicao, faltasDoEnvio, fluxoDaOrigem, lerObrigConfig, obrigAtivoNaTela, veredito, type Fluxo, type ObrigConfig,
} from "@/lib/obrigatorios/regra";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
interface CasoRegua { nome: string; fluxo: string[]; status: string | null; permitidos: string[]; colunas: Record<string, string>; comprado?: boolean; esperado: string[] }
interface CasoVeredito { nome: string; exigidos: string[]; depois: Record<string, boolean>; unidades: string[]; regra3: boolean; esperado: string[] }
interface CasoInicio { nome: string; fluxo: string[]; status: string; permitidos: string[]; obrigColunas: unknown; comprado: boolean; efetivas: Record<string, string>; esperado: string[] }
const fixture = (): { regua: CasoRegua[]; veredito: CasoVeredito[]; inicio: CasoInicio[] } => JSON.parse(readFileSync(ROOT + "tests/fixtures/obrigatorios-casos.json", "utf8"));

/** A config que a fixture descreve: lista do nível 1 e a coluna escolhida só no nível do produto (o outro fica vazio, como `montaLoja` do banco). */
function cfgDoCaso(c: { permitidos: string[]; colunas: Record<string, string>; comprado?: boolean }): ObrigConfig {
  const nivel: Fluxo = c.comprado ? "comprado" : "proprio";
  const outro: Fluxo = c.comprado ? "proprio" : "comprado";
  return { permitidos: OBRIG_CAMPOS.map((x) => x.key).filter((k) => c.permitidos.includes(k)), colunas: { [nivel]: { ...c.colunas }, [outro]: {} } as Record<Fluxo, Record<string, string>>, inicio: { proprio: null, comprado: null }, exigeEnvio: true };
}

describe("obrigatórios — catálogo", () => {
  it("43 campos (39 + as 4 da Integração, no fim), sem repetição, com rótulo; o mapa de rótulos cobre todos", () => {
    expect(OBRIG_CAMPOS.length).toBe(43);
    expect(new Set(OBRIG_CAMPOS.map((c) => c.key)).size).toBe(43);
    expect(OBRIG_CAMPOS.slice(39).map((c) => c.key)).toEqual(["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"]);
    for (const c of OBRIG_CAMPOS) expect(OBRIG_ROTULO.get(c.key), c.key).toBe(c.rotulo);
    expect(OBRIG_ROTULO.get("ncm_preenchido")).toBe("NCM");
    expect(OBRIG_ROTULO.get("categoria_definida")).toBe("Categoria");
  });

  it("os avisos do plano: fornecedor, dimensões e as duas subcategorias (o texto que o kanban já tem)", () => {
    const aviso = (k: string) => OBRIG_CAMPOS.find((c) => c.key === k)?.aviso;
    expect(aviso("fornecedor_definido")).toBe("No produto interno, o fornecedor vem do cadastro do Tecido 1.");
    expect(aviso("dimensoes_preenchidas")).toBe("Conta só com as três medidas.");
    expect(aviso("subcategoria2_definida")).toBe("Nem toda categoria usa a Subcategoria 2 — exigir aqui trava as que só usam a 1.");
    expect(aviso("subcategoria1_definida")).toBe(aviso("subcategoria2_definida"));
    expect(OBRIG_CAMPOS.filter((c) => c.aviso).length).toBe(8); // os 4 de antes + os 4 da Integração (999600)
  });

  it("toda condição citada em OBRIG_UNIDADES e em OBRIG_NA_COMPRADO existe (as NA que não são do catálogo ficam fora do seletor)", () => {
    const chaves = new Set(OBRIG_CAMPOS.map((c) => c.key));
    for (const [u, conds] of Object.entries(OBRIG_UNIDADES)) for (const c of conds) expect(chaves.has(c), `${u} -> ${c}`).toBe(true);
    expect(OBRIG_NA_COMPRADO.length).toBe(18);
  });

  it("condicoesDaUnidade: unidade conhecida, 'outra mudança' ([]) e nome do protótipo (nenhuma)", () => {
    expect(condicoesDaUnidade("col:ncm")).toEqual(["ncm_preenchido"]);
    expect(condicoesDaUnidade("col:nome")).toEqual([]);
    expect(condicoesDaUnidade("constructor")).toEqual([]);
    expect(condicoesDaUnidade("__proto__")).toEqual([]);
    expect(condicoesDaUnidade("col:xyz")).toEqual([]);
  });
});

describe("obrigatórios — exigidosNaPosicao (fixture `regua`, mesmos esperados do SQL)", () => {
  const casos = fixture().regua;
  it("a fixture tem os 17 casos", () => expect(casos.length).toBeGreaterThanOrEqual(17));
  for (const c of casos) {
    it(c.nome, () => {
      const cfg = cfgDoCaso(c);
      const fluxo: Fluxo = c.comprado ? "comprado" : "proprio";
      expect(exigidosNaPosicao(cfg, fluxo, c.fluxo, c.status)).toEqual(c.esperado);
    });
  }
});

describe("obrigatórios — o ponto de partida `inicio` (fixture `inicio`, mesmos esperados do SQL da 999500)", () => {
  const casos = fixture().inicio;
  it("a fixture tem os 18 casos (os 4 últimos novos: `inicio` no Reprovado)", () => expect(casos.length).toBeGreaterThanOrEqual(18));
  for (const c of casos) {
    it(c.nome, () => {
      const cfg = lerObrigConfig({ obrig_colunas: c.obrigColunas }, c.permitidos);
      const fluxo: Fluxo = c.comprado ? "comprado" : "proprio";
      expect(colunasEfetivas(cfg, fluxo, c.fluxo), "colunas efetivas").toEqual(c.efetivas);
      expect(exigidosNaPosicao(cfg, fluxo, c.fluxo, c.status), "exigidos").toEqual(c.esperado);
    });
  }
  it("lerObrigConfig lê o `inicio`: só texto não vazio, por fluxo; chave estranha, null, número e não-objeto = nenhum", () => {
    expect(lerObrigConfig({ obrig_colunas: { inicio: { proprio: "b", comprado: " c " } } }, []).inicio).toEqual({ proprio: "b", comprado: " c " });
    expect(lerObrigConfig({ obrig_colunas: { inicio: { proprio: "", comprado: null, outro: "x" } } }, []).inicio).toEqual({ proprio: null, comprado: null });
    for (const lixo of [null, [], "b", 7, true, ["b"]]) expect(lerObrigConfig({ obrig_colunas: { inicio: lixo } }, []).inicio, JSON.stringify(lixo)).toEqual({ proprio: null, comprado: null });
    expect(lerObrigConfig(null, null).inicio).toEqual({ proprio: null, comprado: null });
  });
  it("config montada à mão SEM `inicio` (testes e telas antigas) não quebra: nenhum ponto de partida", () => {
    const antiga = { permitidos: ["ncm_preenchido"], colunas: { proprio: { ncm_preenchido: "c" }, comprado: {} }, exigeEnvio: true } as unknown as ObrigConfig;
    expect(colunasEfetivas(antiga, "proprio", ["a", "b", "c"])).toEqual({ ncm_preenchido: "c" });
    expect(colunasEfetivas(antiga, "comprado", ["a", "b", "c"])).toEqual({});
  });
  it("campo com coluna própria órfã NÃO é órfão do ponto de partida: colunasOrfas segue listando só as próprias", () => {
    const cfg = lerObrigConfig({ obrig_colunas: { proprio: { ncm_preenchido: "sumiu" }, inicio: { proprio: "b" } } }, ["ncm_preenchido", "categoria_definida"]);
    expect(colunasOrfas(cfg, "proprio", ["a", "b", "c"])).toEqual(["ncm_preenchido"]);
    expect(colunasEfetivas(cfg, "proprio", ["a", "b", "c"])).toEqual({ categoria_definida: "b" });
  });
});

describe("obrigatórios — obrigAtivoNaTela (≡ `_obrig_ativo` da 999500: a loja PODE exigir algo?)", () => {
  const ativo = (obrigColunas: unknown, permitidos: string[]) => obrigAtivoNaTela(lerObrigConfig({ obrig_colunas: obrigColunas }, permitidos));
  it("coluna própria em algum fluxo, com campo permitido = ativo", () => {
    expect(ativo({ proprio: { ncm_preenchido: "c" }, comprado: {} }, ["ncm_preenchido"])).toBe(true);
    expect(ativo({ proprio: {}, comprado: { ncm_preenchido: "c" } }, ["ncm_preenchido"])).toBe(true);
  });
  it("SÓ o `inicio` (o botão 'Exigir campos obrigatórios a partir daqui', sem coluna própria) = ativo, nos dois fluxos", () => {
    expect(ativo({ proprio: {}, comprado: {}, inicio: { proprio: "b" } }, ["ncm_preenchido"])).toBe(true);
    expect(ativo({ proprio: {}, comprado: {}, inicio: { comprado: "b" } }, ["ncm_preenchido"])).toBe(true);
  });
  it("sem campo permitido = inativo, com ou sem `inicio` e com ou sem coluna própria (o freio do degrau 1)", () => {
    expect(ativo({ proprio: { ncm_preenchido: "c" }, comprado: {}, inicio: { proprio: "b" } }, [])).toBe(false);
    expect(ativo({ proprio: {}, comprado: {}, inicio: { proprio: "b" } }, [])).toBe(false);
  });
  it("sem coluna própria e sem `inicio` = inativo; `inicio` vazio, null ou lixo não conta", () => {
    expect(ativo({ proprio: {}, comprado: {} }, ["ncm_preenchido"])).toBe(false);
    expect(ativo({ proprio: {}, comprado: {}, inicio: { proprio: "  ", comprado: null } }, ["ncm_preenchido"])).toBe(false);
    expect(ativo({ proprio: {}, comprado: {}, inicio: { proprio: 7 } }, ["ncm_preenchido"])).toBe(false);
  });
  it("o `inicio` do comprado só conta para campo que se aplica ao comprado (o filtro do SQL); o do próprio conta para qualquer campo permitido", () => {
    const naoSeAplica = OBRIG_NA_COMPRADO[0];
    expect(ativo({ proprio: {}, comprado: {}, inicio: { comprado: "b" } }, [naoSeAplica])).toBe(false);
    expect(ativo({ proprio: {}, comprado: {}, inicio: { comprado: "b" } }, [naoSeAplica, "ncm_preenchido"])).toBe(true);
    expect(ativo({ proprio: {}, comprado: {}, inicio: { proprio: "b" } }, [naoSeAplica])).toBe(true);
  });
  it("coluna própria de campo NÃO permitido não ativa (o banco olha só os permitidos)", () => {
    expect(ativo({ proprio: { ncm_preenchido: "c" }, comprado: {} }, ["categoria_definida"])).toBe(false);
  });
  it("config montada à mão SEM `inicio` não quebra", () => {
    const antiga = { permitidos: ["ncm_preenchido"], colunas: { proprio: { ncm_preenchido: "c" }, comprado: {} }, exigeEnvio: true } as unknown as ObrigConfig;
    expect(obrigAtivoNaTela(antiga)).toBe(true);
    expect(obrigAtivoNaTela({ ...antiga, colunas: { proprio: {}, comprado: {} } })).toBe(false);
  });
});

describe("obrigatórios — colunasEfetivas e colunasOrfas", () => {
  const FLUXO = ["a", "b", "c", "d", "e"];
  const cfg: ObrigConfig = {
    permitidos: ["categoria_definida", "ncm_preenchido", "aviamento_definido", "peso_preenchido"],
    colunas: {
      proprio: { ncm_preenchido: "  C ", categoria_definida: "z", aviamento_definido: "b", estilista_definido: "a" },
      comprado: { ncm_preenchido: "d", aviamento_definido: "b", categoria_definida: "reprovado" },
    },
    inicio: { proprio: null, comprado: null },
    exigeEnvio: true,
  };
  it("só chaves permitidas, com coluna no fluxo (normalizada); o resto fica de fora", () => {
    expect(colunasEfetivas(cfg, "proprio", FLUXO)).toEqual({ ncm_preenchido: "c", aviamento_definido: "b" });
  });
  it("no fluxo do comprado as 'não se aplica' saem", () => {
    expect(colunasEfetivas(cfg, "comprado", FLUXO)).toEqual({ ncm_preenchido: "d" });
  });
  it("Reprovado dentro do fluxo vale como coluna (é o teto invisível de que o plano fala): a régua não exige nada nele", () => {
    expect(colunasEfetivas(cfg, "comprado", ["a", "reprovado", "d"])).toEqual({ categoria_definida: "reprovado", ncm_preenchido: "d" });
  });
  it("colunasOrfas: permitida e aplicável cuja coluna não está mais no fluxo (C7), na ordem do catálogo", () => {
    expect(colunasOrfas(cfg, "proprio", FLUXO)).toEqual(["categoria_definida"]);
    expect(colunasOrfas(cfg, "proprio", ["a", "b"])).toEqual(["categoria_definida", "ncm_preenchido"]);
    // não permitida (estilista) e "não se aplica" no comprado (aviamento) não contam: não valem de qualquer jeito
    expect(colunasOrfas(cfg, "comprado", ["a"])).toEqual(["categoria_definida", "ncm_preenchido"]);
    expect(colunasOrfas({ permitidos: [], colunas: { proprio: {}, comprado: {} }, exigeEnvio: true }, "proprio", FLUXO)).toEqual([]);
  });
});

describe("obrigatórios — veredito (fixture `veredito`, mesmos esperados do SQL)", () => {
  const casos = fixture().veredito;
  it("a fixture tem os 22 casos", () => expect(casos.length).toBeGreaterThanOrEqual(22));
  for (const c of casos) {
    it(c.nome, () => {
      expect(veredito(c.exigidos, c.depois, c.unidades, c.regra3)).toEqual(c.esperado);
    });
  }
  it("condição 'depois' só conta se for exatamente true (valor solto não vale)", () => {
    expect(veredito(["ncm_preenchido"], { ncm_preenchido: 1 as unknown as boolean }, ["col:nome"], true)).toEqual(["ncm_preenchido"]);
    expect(veredito(["ncm_preenchido"], { ncm_preenchido: "true" as unknown as boolean }, ["col:nome"], true)).toEqual(["ncm_preenchido"]);
  });
  it("exigido repetido e chave fora do catálogo: sem repetir; o que não é do catálogo vai depois, em ordem alfabética", () => {
    expect(veredito(["ncm_preenchido", "zzz", "categoria_definida", "ncm_preenchido", "aaa"], {}, ["col:nome"], true)).toEqual(["categoria_definida", "ncm_preenchido", "aaa", "zzz"]);
  });
  it("unidade com nome do protótipo não pertence a nenhuma condição (recusa)", () => {
    expect(veredito(["ncm_preenchido"], { ncm_preenchido: false }, ["constructor"], true)).toEqual(["ncm_preenchido"]);
  });
});

describe("obrigatórios — lerObrigConfig (forma inválida = vazio, nunca lança)", () => {
  const VAZIO: ObrigConfig = { permitidos: [], colunas: { proprio: {}, comprado: {} }, inicio: { proprio: null, comprado: null }, exigeEnvio: true };
  it("lixo: null, indefinido, lista no lugar de objeto, texto e número", () => {
    for (const lixo of [null, undefined, [], [1, 2], "x", 7, true]) {
      expect(lerObrigConfig(lixo, lixo)).toEqual(VAZIO);
    }
    expect(lerObrigConfig({ obrig_colunas: [] }, null)).toEqual(VAZIO);
    expect(lerObrigConfig({ obrig_colunas: "texto" }, {})).toEqual(VAZIO);
    expect(lerObrigConfig({ obrig_colunas: 5 }, "ncm_preenchido")).toEqual(VAZIO);
  });
  it("{ proprio: [] }, nível com lista, valor numérico, vazio ou só espaços: nada entra", () => {
    expect(lerObrigConfig({ obrig_colunas: { proprio: [] } }, ["ncm_preenchido"])).toEqual({ ...VAZIO, permitidos: ["ncm_preenchido"] });
    expect(lerObrigConfig({ obrig_colunas: { proprio: ["ncm_preenchido"], comprado: "x" } }, [])).toEqual(VAZIO);
    expect(lerObrigConfig({ obrig_colunas: { proprio: { ncm_preenchido: 3, categoria_definida: "", peso_preenchido: "   ", mes_definido: null, ano_definido: ["a"] } } }, [])).toEqual(VAZIO);
  });
  it("chave fora do catálogo e nome do protótipo não entram; ninguém ganha chave de protótipo", () => {
    const entrada = JSON.parse('{"obrig_colunas":{"proprio":{"__proto__":"c","constructor":"c","toString":"a","ncm_preenchido":"c"},"comprado":{"__proto__":{"x":"y"}}}}');
    const cfg = lerObrigConfig(entrada, ["ncm_preenchido", "__proto__", "constructor", 5, null, "zzz"]);
    expect(cfg.colunas.proprio).toEqual({ ncm_preenchido: "c" });
    expect(cfg.colunas.comprado).toEqual({});
    expect(cfg.permitidos).toEqual(["ncm_preenchido"]);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(Object.keys(cfg.colunas.proprio)).toEqual(["ncm_preenchido"]);
  });
  it("forma boa: permitidos na ordem do catálogo (sem repetir), colunas dos 2 níveis, liga/desliga do envio", () => {
    const cfg = lerObrigConfig(
      { obrig_colunas: { proprio: { ncm_preenchido: "c", categoria_definida: " b " }, comprado: { ncm_preenchido: "d" } }, obrig_exige_envio: false },
      ["ncm_preenchido", "categoria_definida", "ncm_preenchido"],
    );
    expect(cfg).toEqual({
      permitidos: ["categoria_definida", "ncm_preenchido"],
      colunas: { proprio: { ncm_preenchido: "c", categoria_definida: " b " }, comprado: { ncm_preenchido: "d" } },
      inicio: { proprio: null, comprado: null },
      exigeEnvio: false,
    });
  });
  it("a linha da tabela de permitidos ({ campos }) também serve; o liga/desliga só vale se for booleano (senão o padrão do banco: ligado)", () => {
    expect(lerObrigConfig({}, { campos: ["ncm_preenchido"] }).permitidos).toEqual(["ncm_preenchido"]);
    expect(lerObrigConfig({ obrig_exige_envio: false }, []).exigeEnvio).toBe(false);
    expect(lerObrigConfig({ obrig_exige_envio: "false" }, []).exigeEnvio).toBe(true);
    expect(lerObrigConfig({ obrig_exige_envio: null }, []).exigeEnvio).toBe(true);
  });
  it("não muta a entrada e devolve cópias (mexer no resultado não mexe na config crua)", () => {
    const cru = { obrig_colunas: { proprio: { ncm_preenchido: "c" }, comprado: {} } };
    const antes = JSON.stringify(cru);
    const cfg = lerObrigConfig(cru, ["ncm_preenchido"]);
    cfg.colunas.proprio.ncm_preenchido = "zzz";
    expect(JSON.stringify(cru)).toBe(antes);
  });
});

describe("obrigatórios — fluxoDaOrigem", () => {
  it("revenda e importado = comprado; o resto (inclusive vazio e desconhecido) = próprio", () => {
    expect(fluxoDaOrigem("revenda")).toBe("comprado");
    expect(fluxoDaOrigem("importado")).toBe("comprado");
    for (const o of ["interno", null, undefined, "", "xyz"]) expect(fluxoDaOrigem(o as string | null | undefined)).toBe("proprio");
  });
});

describe("obrigatórios — faltasDoEnvio (a conta do envio à Explosão/PCP, uma só para a tela e para o anti-drift)", () => {
  const cfg = (exigeEnvio: boolean): ObrigConfig => ({ permitidos: [], colunas: { proprio: {}, comprado: {} }, exigeEnvio });
  it("com o liga/desliga ligado: os exigidos que NÃO estão cumpridos (só `=== true` cumpre), na ordem recebida", () => {
    expect(faltasDoEnvio(cfg(true), ["ncm_preenchido", "categoria_definida", "peso_preenchido"], { ncm_preenchido: true, peso_preenchido: false })).toEqual(["categoria_definida", "peso_preenchido"]);
    expect(faltasDoEnvio(cfg(true), ["ncm_preenchido"], { ncm_preenchido: "true" as unknown as boolean })).toEqual(["ncm_preenchido"]);
  });
  it("com o liga/desliga DESLIGADO: nada falta (o envio não confere)", () => {
    expect(faltasDoEnvio(cfg(false), ["ncm_preenchido"], {})).toEqual([]);
  });
  it("sem exigidos: nada falta", () => {
    expect(faltasDoEnvio(cfg(true), [], {})).toEqual([]);
  });
});
