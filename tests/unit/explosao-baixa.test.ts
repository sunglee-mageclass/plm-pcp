// Salvar a Explosão de um produto JÁ ENVIADO refaz a baixa (Deploy B, Task 2): as funções PURAS do site.
//   • `mudancaDeEstoque` contra a fixture COMPARTILHADA com o banco (tests/fixtures/explosao-baixa-casos.ts ⇄ `salvar_explosao`, migration 700000): anti-drift TS ⇄ SQL.
//   • `resumoConfirmacao`, `avisosDaSituacao`, a tradução das 3 recusas novas, os rótulos do registro e o aviso "Baixa diferente da metragem".
// Mexeu na regra? Mexe no TS, no SQL e na fixture.
import { describe, it, expect } from "vitest";
import { CASOS_BAIXA, ANTES_PADRAO, IGUAL_AO_PADRAO, type CasoBaixa, type Gravado, type Payload } from "../fixtures/explosao-baixa-casos";
import { valorDoGrupo } from "@/lib/explosao-conferencia";
import {
  ROTULO_VERBO_BAIXA,
  avisosDaSituacao,
  emCentavos,
  linhasQueEsvaziam,
  mudaEstoque,
  mudancaDeEstoque,
  resumoConfirmacao,
  textoQtd,
  valorDoRegistroDaBaixa,
  type BaixaBase,
  type BaixaRascunho,
} from "@/lib/explosao-baixa";
import {
  PREFIXO_EXPLOSAO_MUDA_BAIXA,
  PREFIXO_EXPLOSAO_REV_OBRIGATORIA,
  PREFIXO_EXPLOSAO_USE_SALVAR,
  TEXTO_EXPLOSAO_MUDA_BAIXA,
  TEXTO_EXPLOSAO_REV_OBRIGATORIA,
  TEXTO_EXPLOSAO_USE_SALVAR,
  mensagemErro,
  mensagemExplosao,
} from "@/lib/erro-mensagem";
import { valLegivel } from "@/lib/audit-legivel";
import {
  ROTULO_BAIXA_DIFERENTE,
  baixaDiferenteDoCad,
  lerBaixaDivergencias,
  situacaoExplosao,
  temBaixaDiferente,
  textoBaixaDiferente,
} from "@/lib/explosao";

const tem = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** O gravado da fixture → a base da função (a tela monta o mesmo a partir do CAD CRU; aviamento = valor do GRUPO, como `separarPorGrupoDoCad`). */
function baseDe(g: Gravado): BaixaBase {
  return {
    tecido: g.tecido.map((t) => ({ chave: t.chave, rotulo: `Tecido ${t.chave}`, valor: t.metragem })),
    aviamentos: g.aviamentos.map((a) => ({ chave: a.chave, rotulo: `Aviamento ${a.chave}`, valor: valorDoGrupo(a.linhas) })),
    insumos: g.insumos.map((i) => ({ chave: i.chave, rotulo: `Insumo ${i.chave}`, valor: i.enviar, porTamanho: i.porTamanho })),
  };
}
/** O payload da fixture → o rascunho da função (a metragem vai sozinha; as folhas não fazem parte da regra). */
function rascunhoDe(p: Payload): BaixaRascunho {
  return {
    tecido: Object.fromEntries(Object.entries(p.tecido).map(([k, v]) => [k, v.metragem])),
    aviamentos: p.aviamentos,
    insumos: p.insumos,
    ...(p.insumosPorTamanho ? { insumosPorTamanho: p.insumosPorTamanho } : {}),
  };
}
/** Linhas de aviamento/insumo que ficam VAZIAS depois do Salvar (o portão `_explosao_exige_conferencia` do envio com `_enviar = true`). */
function ficamVazias(c: CasoBaixa): string[] {
  const out: string[] = [];
  for (const a of c.antes.aviamentos) {
    const v = tem(c.rascunho.aviamentos, a.chave) ? c.rascunho.aviamentos[a.chave] : valorDoGrupo(a.linhas);
    if (v === null) out.push(a.chave);
  }
  for (const i of c.antes.insumos) {
    const v = tem(c.rascunho.insumos, i.chave) ? c.rascunho.insumos[i.chave] : i.enviar;
    const mapaDepois = c.rascunho.insumosPorTamanho && tem(c.rascunho.insumosPorTamanho, i.chave) ? c.rascunho.insumosPorTamanho[i.chave] : i.porTamanho;
    const porTamanho = mapaDepois !== null && Object.keys(mapaDepois).length > 0;
    if (v === null && !porTamanho) out.push(i.chave);
  }
  return out;
}

describe("fixture explosao-baixa-casos: coerência interna (o banco lê o MESMO arquivo)", () => {
  it("nomes únicos e chaves de texto", () => {
    const nomes = CASOS_BAIXA.map((c) => c.nome);
    expect(new Set(nomes).size).toBe(nomes.length);
    expect(CASOS_BAIXA.length).toBeGreaterThanOrEqual(40);
  });
  it.each(CASOS_BAIXA.map((c) => [c.nome, c] as const))("%s — os campos derivados batem", (_n, c) => {
    const todas = c.mudam.tecido.length + c.mudam.aviamentos.length + c.mudam.insumos.length;
    expect(c.muda, "muda = alguma chave em `mudam`").toBe(todas > 0);
    for (const k of c.esvazia) expect([...c.mudam.aviamentos, ...c.mudam.insumos], `${k} esvazia, logo muda`).toContain(k);
    for (const k of Object.keys(c.tamanhos ?? {})) expect(c.mudam.insumos, `${k} tem tamanho que muda, logo o insumo muda`).toContain(k);
    expect(c.confirmaPassa, "confirmaPassa = nenhuma linha fica vazia depois do Salvar").toBe(ficamVazias(c).length === 0);
  });
  it("só números, null e texto: sobrevive a um JSON ida e volta (o teste de banco lê dados puros)", () => {
    // 0,1 + 0,2 é um número como outro qualquer: o ponto flutuante vai igual no JSON
    const volta = JSON.parse(JSON.stringify(CASOS_BAIXA));
    expect(volta).toEqual(CASOS_BAIXA);
  });
});

describe("mudancaDeEstoque × fixture (anti-drift TS ⇄ SQL)", () => {
  it.each(CASOS_BAIXA.map((c) => [c.nome, c] as const))("%s", (_n, c) => {
    const m = mudancaDeEstoque(baseDe(c.antes), rascunhoDe(c.rascunho));
    expect(m.tecido.map((l) => l.chave)).toEqual(c.mudam.tecido);
    expect(m.aviamentos.map((l) => l.chave)).toEqual(c.mudam.aviamentos);
    expect([...new Set(m.insumos.map((l) => l.chave))], "um insumo com total e tamanhos mudando conta 1 vez").toEqual(c.mudam.insumos);
    expect(mudaEstoque(m)).toBe(c.muda);
    expect(linhasQueEsvaziam(m).map((l) => l.chave)).toEqual(c.esvazia);
    // os tamanhos que mudam (ordem: a do mapa gravado, depois os que só existem no novo)
    const tamanhos: Record<string, string[]> = {};
    for (const l of m.insumos) if (l.tamanho !== undefined) (tamanhos[l.chave] ??= []).push(l.tamanho);
    expect(tamanhos).toEqual(c.tamanhos ?? {});
  });
});

describe("mudancaDeEstoque — o que cada linha devolve", () => {
  const base = baseDe(ANTES_PADRAO);
  it("de e para são os valores gravados com 2 casas; o rótulo vem da base", () => {
    const m = mudancaDeEstoque(base, { ...rascunhoDe(IGUAL_AO_PADRAO), tecido: { v1: 120 }, aviamentos: { a1: 25 }, insumos: { e1: 350 } });
    expect(m.tecido).toEqual([{ chave: "v1", rotulo: "Tecido v1", de: 100, para: 120, esvazia: false }]);
    expect(m.aviamentos).toEqual([{ chave: "a1", rotulo: "Aviamento a1", de: 20, para: 25, esvazia: false }]);
    expect(m.insumos).toEqual([{ chave: "e1", rotulo: "Insumo e1", de: 300, para: 350, esvazia: false }]);
  });
  it("o payload é arredondado como o banco (numeric(10,2), meio centavo SOBE): 100,005 → 100,01; 1,005 → 1,01", () => {
    const m = mudancaDeEstoque(base, { tecido: { v1: 100.005 } });
    expect(m.tecido[0]).toMatchObject({ de: 100, para: 100.01 });
    const g = mudancaDeEstoque({ tecido: [{ chave: "x", rotulo: "X", valor: 0 }], aviamentos: [], insumos: [] }, { tecido: { x: 1.005 } });
    expect(g.tecido[0].para).toBe(1.01);
  });
  it("ponto flutuante não é mudança: 0,1 + 0,2 vale 0,3", () => {
    const m = mudancaDeEstoque({ tecido: [{ chave: "x", rotulo: "X", valor: 0.3 }], aviamentos: [], insumos: [] }, { tecido: { x: 0.1 + 0.2 } });
    expect(mudaEstoque(m)).toBe(false);
  });
  it("sinal: a metragem não é limitada (-1,005 → -1,01, afastando do zero); aviamento e insumo viram 0", () => {
    const m = mudancaDeEstoque(
      { tecido: [{ chave: "t", rotulo: "T", valor: 5 }], aviamentos: [{ chave: "a", rotulo: "A", valor: 5 }], insumos: [{ chave: "i", rotulo: "I", valor: 5 }] },
      { tecido: { t: -1.005 }, aviamentos: { a: -1.005 }, insumos: { i: -1.005 } },
    );
    expect(m.tecido[0].para).toBe(-1.01);
    expect(m.aviamentos[0].para).toBe(0);
    expect(m.insumos[0].para).toBe(0);
  });
  it("o gravado pode vir como texto (numeric do banco): '100.00' × 100 não muda", () => {
    const m = mudancaDeEstoque({ tecido: [{ chave: "t", rotulo: "T", valor: "100.00" }], aviamentos: [{ chave: "a", rotulo: "A", valor: "20.00" }], insumos: [] }, { tecido: { t: 100 }, aviamentos: { a: 20 } });
    expect(mudaEstoque(m)).toBe(false);
  });
  it("vazio ≠ 0 nos dois sentidos, e a linha que esvazia vem marcada", () => {
    const b: BaixaBase = { tecido: [], aviamentos: [{ chave: "a", rotulo: "A", valor: null }, { chave: "b", rotulo: "B", valor: 0 }], insumos: [{ chave: "i", rotulo: "I", valor: 7 }] };
    const m = mudancaDeEstoque(b, { aviamentos: { a: 0, b: null }, insumos: { i: null } });
    expect(m.aviamentos).toEqual([
      { chave: "a", rotulo: "A", de: null, para: 0, esvazia: false },
      { chave: "b", rotulo: "B", de: 0, para: null, esvazia: true },
    ]);
    expect(m.insumos).toEqual([{ chave: "i", rotulo: "I", de: 7, para: null, esvazia: true }]);
    expect(linhasQueEsvaziam(m).map((l) => l.chave)).toEqual(["b", "i"]);
  });
  it("a chave é o id, nunca a posição: a ordem do rascunho e da base não importa; o resultado sai na ordem da base", () => {
    const b: BaixaBase = { tecido: [{ chave: "z", rotulo: "Z", valor: 10 }, { chave: "a", rotulo: "A", valor: 20 }], aviamentos: [], insumos: [] };
    const m = mudancaDeEstoque(b, { tecido: { a: 21, z: 11 } });
    expect(m.tecido.map((l) => l.chave)).toEqual(["z", "a"]);
    expect(m.tecido.map((l) => l.para)).toEqual([11, 21]);
  });
  it("chave do rascunho sem linha gravada é ignorada; linha gravada fora do rascunho é conservada", () => {
    const b: BaixaBase = { tecido: [{ chave: "t1", rotulo: "T1", valor: 10 }], aviamentos: [], insumos: [] };
    expect(mudaEstoque(mudancaDeEstoque(b, { tecido: { t9: 99 } }))).toBe(false);
    expect(mudaEstoque(mudancaDeEstoque(b, {}))).toBe(false);
  });
  it("chave com nome de propriedade do Object (constructor, __proto__) não confunde", () => {
    const b: BaixaBase = { tecido: [{ chave: "constructor", rotulo: "C", valor: 1 }], aviamentos: [{ chave: "__proto__", rotulo: "P", valor: 1 }], insumos: [] };
    expect(mudaEstoque(mudancaDeEstoque(b, { tecido: {}, aviamentos: {} }))).toBe(false);
  });
  it("undefined no rascunho = a chave nem vai no JSON: conserva (aviamento e insumo também); NaN vai como null", () => {
    const b: BaixaBase = { tecido: [{ chave: "t", rotulo: "T", valor: 5 }], aviamentos: [{ chave: "a", rotulo: "A", valor: 5 }], insumos: [{ chave: "i", rotulo: "I", valor: 5 }] };
    expect(mudaEstoque(mudancaDeEstoque(b, { tecido: { t: undefined }, aviamentos: { a: undefined }, insumos: { i: undefined } }))).toBe(false);
    // NaN → JSON null: metragem conserva; aviamento/insumo esvaziam
    const m = mudancaDeEstoque(b, { tecido: { t: Number.NaN }, aviamentos: { a: Number.NaN }, insumos: { i: Number.POSITIVE_INFINITY } });
    expect(m.tecido).toEqual([]);
    expect(m.aviamentos[0]).toMatchObject({ de: 5, para: null, esvazia: true });
    expect(m.insumos[0]).toMatchObject({ de: 5, para: null, esvazia: true });
  });
  it("nenhum bloco do rascunho: nada muda (os 3 blocos são opcionais)", () => {
    expect(mudancaDeEstoque(baseDe(ANTES_PADRAO), {})).toEqual({ tecido: [], aviamentos: [], insumos: [] });
  });
});

describe("emCentavos — a precisão do banco", () => {
  it("2 casas, meio para cima, pelo texto decimal", () => {
    expect(emCentavos(1.005, false)).toBe(101);
    expect(emCentavos(1.004, false)).toBe(100);
    expect(emCentavos(99.995, false)).toBe(10000);
    expect(emCentavos("12.345", false)).toBe(1235);
    expect(emCentavos(0.1 + 0.2, false)).toBe(30);
  });
  it("vazio, texto que não é número e não finito = null; 0 é 0", () => {
    for (const v of [null, undefined, "", "  ", "abc", Number.NaN, Number.POSITIVE_INFINITY]) expect(emCentavos(v as any, false)).toBeNull();
    expect(emCentavos(0, false)).toBe(0);
    expect(emCentavos("0", true)).toBe(0);
  });
  it("número minúsculo em notação exponencial não vira NaN", () => {
    expect(emCentavos(1e-9, false)).toBe(0);
    expect(emCentavos(1.5e-2, false)).toBe(2);
  });
  it("não negativo (aviamento, insumo): negativo vira 0; sem a trava o sinal fica (sem -0)", () => {
    expect(emCentavos(-3, true)).toBe(0);
    expect(emCentavos(-1.005, false)).toBe(-101);
    expect(Object.is(emCentavos(-0.001, false), 0)).toBe(true);
  });
});

describe("textoQtd e resumoConfirmacao", () => {
  it("vazio escrito 'vazio' (nunca 0,00); 0 é 0; até 2 casas, vírgula decimal", () => {
    expect(textoQtd(null)).toBe("vazio");
    expect(textoQtd(0)).toBe("0");
    expect(textoQtd(100)).toBe("100");
    expect(textoQtd(12.5)).toBe("12,5");
    expect(textoQtd(1234.56)).toBe("1.234,56");
    expect(textoQtd(100, " m")).toBe("100 m");
    expect(textoQtd(null, " m")).toBe("vazio");
  });
  it("só os blocos que mudaram; tecido em metros e com o aviso de que a baixa é refeita", () => {
    const m = mudancaDeEstoque(
      { tecido: [{ chave: "v1", rotulo: "Viscose · Preto", valor: 100 }], aviamentos: [{ chave: "a1", rotulo: "Botão · Preto", valor: 20 }], insumos: [{ chave: "e1", rotulo: "Etiqueta · Branco", valor: 300 }] },
      { tecido: { v1: 120.5 }, aviamentos: { a1: 20 }, insumos: { e1: 350 } },
    );
    expect(resumoConfirmacao(m)).toEqual([
      { bloco: "tecido", titulo: "Tecido", nota: "A baixa de tecido será refeita.", linhas: ["Viscose · Preto — de 100 m para 120,5 m"] },
      { bloco: "insumos", titulo: "Insumos", nota: null, linhas: ["Etiqueta · Branco — de 300 para 350"] },
    ]);
  });
  it("vazio aparece escrito 'vazio' nos dois lados; 0 como 0", () => {
    const m = mudancaDeEstoque(
      { tecido: [], aviamentos: [{ chave: "a", rotulo: "Fio · Azul", valor: null }, { chave: "b", rotulo: "Zíper", valor: 0 }], insumos: [{ chave: "i", rotulo: "Marca", valor: 8 }] },
      { aviamentos: { a: 0, b: null }, insumos: { i: null } },
    );
    expect(resumoConfirmacao(m)).toEqual([
      { bloco: "aviamentos", titulo: "Aviamentos", nota: null, linhas: ["Fio · Azul — de vazio para 0", "Zíper — de 0 para vazio"] },
      { bloco: "insumos", titulo: "Insumos", nota: null, linhas: ["Marca — de 8 para vazio"] },
    ]);
  });
  it("tecido gravado vazio e o payload 0: 'de vazio para 0 m'", () => {
    const m = mudancaDeEstoque({ tecido: [{ chave: "t", rotulo: "Cor", valor: null }], aviamentos: [], insumos: [] }, { tecido: { t: 0 } });
    expect(resumoConfirmacao(m)[0].linhas).toEqual(["Cor — de vazio para 0 m"]);
  });
  it("nada mudou: nenhum bloco", () => {
    expect(resumoConfirmacao({ tecido: [], aviamentos: [], insumos: [] })).toEqual([]);
  });
});

describe("insumo POR TAMANHO — a linha diz o tamanho que mudou", () => {
  const base: BaixaBase = {
    tecido: [],
    aviamentos: [],
    insumos: [{ chave: "e3", rotulo: "Etiqueta · Branco", valor: 200, porTamanho: { P: 50, M: 100, G: 50 } }],
  };
  it("só o mapa muda (troca entre tamanhos, total igual): uma linha por tamanho, 'Rótulo · Tamanho — a enviar: de X para Y'", () => {
    const m = mudancaDeEstoque(base, { insumos: { e3: 200 }, insumosPorTamanho: { e3: { P: 100, M: 50, G: 50 } } });
    expect(m.insumos).toEqual([
      { chave: "e3", rotulo: "Etiqueta · Branco · P", tamanho: "P", de: 50, para: 100, esvazia: false },
      { chave: "e3", rotulo: "Etiqueta · Branco · M", tamanho: "M", de: 100, para: 50, esvazia: false },
    ]);
    expect(resumoConfirmacao(m)).toEqual([
      { bloco: "insumos", titulo: "Insumos", nota: null, linhas: ["Etiqueta · Branco · P — a enviar: de 50 para 100", "Etiqueta · Branco · M — a enviar: de 100 para 50"] },
    ]);
  });
  it("tamanho a mais: 'de vazio para N'; tamanho a menos: 'de N para vazio'; ausente ≠ 0", () => {
    const m = mudancaDeEstoque(base, { insumosPorTamanho: { e3: { P: 50, M: 100, GG: 0 } } });
    expect(m.insumos.map((l) => [l.tamanho, l.de, l.para])).toEqual([["G", 50, null], ["GG", null, 0]]);
    expect(resumoConfirmacao(m)[0].linhas).toEqual(["Etiqueta · Branco · G — a enviar: de 50 para vazio", "Etiqueta · Branco · GG — a enviar: de vazio para 0"]);
  });
  it("total e mapa mudam juntos: a linha do total (formato de sempre) vem antes dos tamanhos", () => {
    const m = mudancaDeEstoque(base, { insumos: { e3: 250 }, insumosPorTamanho: { e3: { P: 60, M: 100, G: 50 } } });
    expect(resumoConfirmacao(m)[0].linhas).toEqual(["Etiqueta · Branco — de 200 para 250", "Etiqueta · Branco · P — a enviar: de 50 para 60"]);
  });
  it("a ordem das chaves do mapa não importa; o gravado pode vir em texto (numeric)", () => {
    const b: BaixaBase = { tecido: [], aviamentos: [], insumos: [{ chave: "e", rotulo: "E", valor: 1, porTamanho: { P: "50.00", M: "100.00" } }] };
    expect(mudaEstoque(mudancaDeEstoque(b, { insumosPorTamanho: { e: { M: 100, P: 50 } } }))).toBe(false);
  });
  it("esvazia vai em UMA linha só por insumo (a primeira), para a mensagem não contar o insumo duas vezes", () => {
    const m = mudancaDeEstoque(base, { insumos: { e3: null }, insumosPorTamanho: { e3: {} } });
    expect(m.insumos.map((l) => l.esvazia)).toEqual([true, false, false, false]);
    expect(linhasQueEsvaziam(m)).toHaveLength(1);
    // só o total vira vazio e o mapa fica: não esvazia (mapa preenchido já é conferência)
    expect(linhasQueEsvaziam(mudancaDeEstoque(base, { insumos: { e3: null } }))).toEqual([]);
  });
  it("o rótulo do registro termina em '— a enviar' e a tela escreve o valor (vazio = 'vazio', número com vírgula)", () => {
    expect(valorDoRegistroDaBaixa("Etiqueta · Branco · M — a enviar", 50)).toBe("50");
    expect(valorDoRegistroDaBaixa("Etiqueta · Branco · M — a enviar", 12.5)).toBe("12,5");
    expect(valorDoRegistroDaBaixa("Etiqueta · Branco · GG — a enviar", null)).toBe("vazio");
    expect(valLegivel("Etiqueta · Branco · M — a enviar", null, {})).toBe("vazio");
  });
});

describe("avisosDaSituacao — o produto já passou do corte (RF-8)", () => {
  it("um texto por situação, na ordem serviço, CQ Pré, CQ Pós, lançado", () => {
    expect(avisosDaSituacao({ servico: true, cqPre: true, cqPos: true, lancado: true })).toEqual([
      "Este produto já tem serviço lançado.",
      "O CQ Pré deste produto já está confirmado.",
      "O CQ Pós deste produto já está confirmado.",
      "Este produto já foi lançado.",
    ]);
  });
  it("só o que é verdade; nada = lista vazia (sem aviso)", () => {
    expect(avisosDaSituacao({ servico: false, cqPre: true, cqPos: false, lancado: false })).toEqual(["O CQ Pré deste produto já está confirmado."]);
    expect(avisosDaSituacao({})).toEqual([]);
    expect(avisosDaSituacao({ servico: null, cqPre: undefined })).toEqual([]);
  });
});

describe("as 3 recusas novas do banco viram texto em português", () => {
  const erro = (message: string) => ({ code: "P0001", message });
  it("nomes dos prefixos exportados", () => {
    expect(PREFIXO_EXPLOSAO_MUDA_BAIXA).toBe("explosao_muda_baixa");
    expect(PREFIXO_EXPLOSAO_REV_OBRIGATORIA).toBe("explosao_rev_obrigatoria");
    expect(PREFIXO_EXPLOSAO_USE_SALVAR).toBe("explosao_use_salvar");
  });
  it.each([
    ["explosao_muda_baixa: recarregue a pagina", TEXTO_EXPLOSAO_MUDA_BAIXA],
    ["explosao_rev_obrigatoria: recarregue a pagina", TEXTO_EXPLOSAO_REV_OBRIGATORIA],
    ["explosao_use_salvar: use salvar_explosao", TEXTO_EXPLOSAO_USE_SALVAR],
  ])("%s", (msg, texto) => {
    expect(mensagemErro(erro(msg))).toBe(texto);
    expect(mensagemExplosao("P0001", msg)).toBe(texto);
    expect(texto).not.toMatch(/explosao_|P0001/);
  });
  it("casa pelo NOME: com ou sem texto depois, e nunca por um nome mais comprido", () => {
    expect(mensagemErro(erro("explosao_muda_baixa"))).toBe(TEXTO_EXPLOSAO_MUDA_BAIXA);
    expect(mensagemErro(erro("explosao_muda_baixa: qualquer coisa que a Task 1 escrever"))).toBe(TEXTO_EXPLOSAO_MUDA_BAIXA);
    expect(mensagemExplosao("P0001", "explosao_muda_baixa_outra: x")).toBeNull();
  });
  it("só vale com P0001", () => {
    expect(mensagemExplosao("42501", "explosao_muda_baixa: x")).toBeNull();
  });
  it("os textos são curtos, em português e dizem o que fazer", () => {
    expect(TEXTO_EXPLOSAO_MUDA_BAIXA).toMatch(/Recarregue a página/);
    expect(TEXTO_EXPLOSAO_REV_OBRIGATORIA).toMatch(/Recarregue a página/);
    expect(TEXTO_EXPLOSAO_USE_SALVAR).toMatch(/Salvar/);
    for (const t of [TEXTO_EXPLOSAO_MUDA_BAIXA, TEXTO_EXPLOSAO_REV_OBRIGATORIA, TEXTO_EXPLOSAO_USE_SALVAR]) expect(t.length).toBeLessThan(160);
  });
  it("as recusas do 64º seguem iguais", () => {
    expect(mensagemErro(erro("explosao_sem_conferencia: aviamentos=1 insumos=0"))).toMatch(/^Falta conferir 1 aviamento/);
    expect(mensagemErro(erro("explosao_versao_antiga: recarregue a pagina"))).toMatch(/desatualizada/);
  });
});

describe("rótulos do registro da baixa (Auditoria e histórico do produto)", () => {
  it("o texto dos 2 verbos do registro (a Auditoria global ainda não os conhece)", () => {
    expect(ROTULO_VERBO_BAIXA).toEqual({ alterou_baixa: "Alterou a baixa de estoque", refez_baixa: "Refez a baixa de estoque" });
  });
  it("aviamento e insumo: vazio aparece 'vazio' (não '—'), 0 como 0, vírgula decimal", () => {
    expect(valLegivel("Botão · Preto — a separar", null, {})).toBe("vazio");
    expect(valLegivel("Botão · Preto — a separar", 0, {})).toBe("0");
    expect(valLegivel("Botão · Preto — a separar", 12.5, {})).toBe("12,5");
    expect(valLegivel("Etiqueta · Branco — a enviar", null, {})).toBe("vazio");
    expect(valLegivel("Etiqueta · Branco — a enviar", "300", {})).toBe("300");
  });
  it("par repetido ganha o sufixo ' (2)' do 64º e continua sendo reconhecido", () => {
    expect(valLegivel("Etiqueta — a enviar (2)", null, {})).toBe("vazio");
  });
  it("tecido: enviada, baixada e falta em metros com vírgula; sem valor continua '—'", () => {
    expect(valLegivel("Viscose · Preto — enviada (m)", 120.5, {})).toBe("120,5");
    expect(valLegivel("Viscose · Preto — baixada (m)", 100, {})).toBe("100");
    expect(valLegivel("Viscose · Preto — falta (m)", 0, {})).toBe("0");
    expect(valLegivel("Viscose · Preto — falta (m)", null, {})).toBe("—");
  });
  it("campo comum não muda: vazio segue '—' e número segue como texto", () => {
    expect(valLegivel("nome", null, {})).toBe("—");
    expect(valLegivel("quantidade", 12.5, {})).toBe("12.5");
    expect(valorDoRegistroDaBaixa("quantidade", 12)).toBeNull();
    expect(valorDoRegistroDaBaixa("Botão — a separar", "texto")).toBeNull();
  });
  it("'Situação do produto' do registro (texto livre) passa como está", () => {
    expect(valLegivel("Situação do produto", "serviço lançado, CQ confirmado", {})).toBe("serviço lançado, CQ confirmado");
  });
});

describe("Baixa diferente da metragem (detector D7 — `explosao_baixa_divergencias()`)", () => {
  const json = [
    { cad_id: "c1", modelo_id: "m1", cores: [{ variante: "Preto", enviada: 100, baixada: 80, falta: 10, diferenca: 10 }, { variante: "Azul", enviada: 50, baixada: 50, falta: 0, diferenca: 0 }] },
    { cad_id: "c2", modelo_id: "m2", cores: [{ variante: "Cru", enviada: "30.00", baixada: "30.00", falta: "0.00", diferenca: "0.00" }] },
  ];
  it("o rótulo do chip e da faixa", () => {
    expect(ROTULO_BAIXA_DIFERENTE).toBe("Baixa diferente da metragem");
  });
  it("lê o JSON do banco (números ou texto) sem lançar", () => {
    const l = lerBaixaDivergencias(json);
    expect(l).toHaveLength(2);
    expect(l[1].cores[0]).toEqual({ variante: "Cru", enviada: 30, baixada: 30, falta: 0, diferenca: 0 });
  });
  it("JSON ausente, de outro formato ou pela metade: lista vazia ou item descartado, nunca lança", () => {
    for (const x of [undefined, null, "x", 3, {}, [null, 1, "a"], [{ cad_id: 5 }], [{ cad_id: "c", cores: "x" }]]) expect(() => lerBaixaDivergencias(x)).not.toThrow();
    expect(lerBaixaDivergencias(null)).toEqual([]);
    expect(lerBaixaDivergencias({})).toEqual([]);
    expect(lerBaixaDivergencias([{ cad_id: "c", cores: [{ variante: "X", enviada: 1, baixada: 1, falta: 0 }, { variante: "Y", enviada: 1 }, { enviada: 2, baixada: 2, falta: 0 }] }])[0].cores).toHaveLength(1);
  });
  it("temBaixaDiferente: alguma cor com diferença de pelo menos 1 centavo (2 casas, não '!== 0')", () => {
    const [c1, c2] = lerBaixaDivergencias(json);
    expect(temBaixaDiferente(c1)).toBe(true);
    expect(temBaixaDiferente(c2)).toBe(false);
    const f = lerBaixaDivergencias([{ cad_id: "c", cores: [{ variante: "X", enviada: 10, baixada: 10, falta: 0, diferenca: 0.004 }] }])[0];
    expect(temBaixaDiferente(f)).toBe(false);
    const g = lerBaixaDivergencias([{ cad_id: "c", cores: [{ variante: "X", enviada: 10, baixada: 10, falta: 0, diferenca: 0.005 }] }])[0];
    expect(temBaixaDiferente(g)).toBe(true);
    expect(temBaixaDiferente(null)).toBe(false);
  });
  it("sem a diferença no JSON, vale enviada − (baixada + falta)", () => {
    const d = lerBaixaDivergencias([{ cad_id: "c", cores: [{ variante: "X", enviada: 100, baixada: 80, falta: 5 }] }])[0];
    expect(d.cores[0].diferenca).toBe(15);
  });
  it("baixaDiferenteDoCad: acha pelo cad_id e só devolve se há diferença", () => {
    const l = lerBaixaDivergencias(json);
    expect(baixaDiferenteDoCad(l, "c1")?.cad_id).toBe("c1");
    expect(baixaDiferenteDoCad(l, "c2")).toBeNull();
    expect(baixaDiferenteDoCad(l, "nao-existe")).toBeNull();
    expect(baixaDiferenteDoCad(null, "c1")).toBeNull();
    expect(baixaDiferenteDoCad(undefined, "c1")).toBeNull();
  });
  it("textoBaixaDiferente: uma linha por cor que difere", () => {
    expect(textoBaixaDiferente(lerBaixaDivergencias(json)[0])).toEqual(["Preto: metragem 100 m, baixada 80 m, falta 10 m"]);
  });
  it("situacaoExplosao continua igual (2 argumentos, 3 valores)", () => {
    expect(situacaoExplosao(false, null)).toBe("aguardando");
    expect(situacaoExplosao(true, [])).toBe("enviado");
    expect(situacaoExplosao(true, [{ variante: "Preto", deficit: 1 }])).toBe("faltou_estoque");
  });
});
