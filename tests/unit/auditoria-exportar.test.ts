// Libs puras da tela da Auditoria (Task 8): exportar (teto de 5.000 linhas, cursor opaco, avisos, matriz do Excel), ficha (antes → depois) e referências (UUID → nome).
// O comportamento da tela inteira (render, filtros, exportar de ponta a ponta) está em `auditoria-tela.test.ts`; aqui ficam as regras sem React.
import { describe, expect, it } from "vitest";
import {
  COLUNAS_EXCEL,
  GRUPOS_POR_PAGINA_EXPORTAR,
  LIMITE_EXPORTAR,
  avisosDaExportacao,
  celulaSegura,
  coletarParaExportar,
  descreverFiltros,
  linhasDoExcel,
  resumoDoExcel,
  type ColetaExportar,
} from "@/lib/auditoria/exportar";
import { modoDaFicha, textoDoPar, valorDoPar } from "@/lib/auditoria/ficha";
import { TAMANHO_BLOCO_REFERENCIAS, emBlocos, paresDeReferencia } from "@/lib/auditoria/referencias";
import { RespostaAuditoriaInvalida, lerDado, type GrupoAuditoria, type LinhaAuditoria, type PaginaAuditoria } from "@/lib/auditoria/leitor";
import { FILTROS_TELA_VAZIOS, PESSOA_SISTEMA } from "@/lib/auditoria/filtros";
import { TEXTO_VALOR_OCULTO } from "@/lib/audit-legivel";

const ID_COR = "11111111-1111-4111-8111-111111111111";

function linha(n: number, extra: Partial<LinhaAuditoria> = {}): LinhaAuditoria {
  return {
    id: n,
    quando: "2026-12-18T15:00:00Z",
    acao: "editar",
    entidade: "Produto",
    tabela: "modelos",
    registroId: "m1",
    descricao: `linha ${n}`,
    dados: { quantidade: { tipo: "troca", de: 10, para: 12 } },
    verbo: "editou",
    area: "planejamento",
    rotulo: "Vestido Suelen",
    modeloId: "m1",
    origem: "pessoa",
    motivo: null,
    userId: "u1",
    userNome: "Ana",
    tenantId: "t1",
    oculto: false,
    descricaoResumida: false,
    ...extra,
  };
}

function grupo(chave: string, qtdLinhas: number, extra: Partial<GrupoAuditoria> = {}): GrupoAuditoria {
  return {
    chave,
    quando: "2026-12-18T15:00:00Z",
    pessoa: { userId: "u1", nome: "Ana", removida: false },
    origem: "pessoa",
    motivo: null,
    verbo: "editou",
    area: "planejamento",
    rotulo: "Vestido Suelen",
    modeloId: "m1",
    tenantId: "t1",
    lojaNome: "Loja A",
    qtd: qtdLinhas,
    linhasTruncadas: false,
    linhas: Array.from({ length: qtdLinhas }, (_, i) => linha(i + 1)),
    ...extra,
  };
}

function pagina(grupos: GrupoAuditoria[], proximoCursor: PaginaAuditoria["proximoCursor"], extra: Partial<PaginaAuditoria> = {}): PaginaAuditoria {
  return { grupos, proximoCursor, mascarado: false, sistemaOcultas: false, buscaTruncada: false, ...extra };
}

const CTX = { nomes: {}, fuso: "America/Sao_Paulo" };

describe("coletarParaExportar — teto de 5.000 linhas e cursor opaco", () => {
  it("o teto vale 5.000 linhas e a página pede o máximo de grupos que a RPC aceita (500)", () => {
    expect(LIMITE_EXPORTAR).toBe(5000);
    expect(GRUPOS_POR_PAGINA_EXPORTAR).toBe(500);
  });

  it("junta as páginas na ordem e devolve o cursor EXATAMENTE como chegou (mesmo objeto, sem reescrever)", async () => {
    const c1 = { q: "opaco-1", c: [1, 2], t: "x" };
    const c2 = { q: "opaco-2", c: [3, 4], t: "y" };
    const recebidos: unknown[] = [];
    const paginas = [pagina([grupo("a", 2)], c1), pagina([grupo("b", 3)], c2), pagina([grupo("c", 1)], null)];
    let i = 0;
    const r = await coletarParaExportar(async (cursor) => {
      recebidos.push(cursor);
      return paginas[i++];
    });
    expect(recebidos).toEqual([null, c1, c2]);
    expect(recebidos[1]).toBe(c1);
    expect(recebidos[2]).toBe(c2);
    expect(r.grupos.map((g) => g.chave)).toEqual(["a", "b", "c"]);
    expect(r.totalLinhas).toBe(6);
    expect(r.parouNoTeto).toBe(false);
  });

  it("no teto: corta a última linha que passa de 5.000, marca `parouNoTeto` e não pede mais páginas", async () => {
    let pedidas = 0;
    const r = await coletarParaExportar(async () => {
      pedidas++;
      return pagina([grupo(`g${pedidas}`, 3000)], { q: "mais", c: [pedidas], t: "z" });
    });
    expect(pedidas).toBe(2);
    expect(r.totalLinhas).toBe(5000);
    expect(r.parouNoTeto).toBe(true);
    expect(r.grupos).toHaveLength(2);
    expect(r.grupos[1].linhas).toHaveLength(2000);
  });

  it("chegou EXATAMENTE em 5.000 e o banco acabou: não é corte (nada ficou de fora)", async () => {
    const r = await coletarParaExportar(async () => pagina([grupo("a", 5000)], null));
    expect(r.totalLinhas).toBe(5000);
    expect(r.parouNoTeto).toBe(false);
  });

  it("chegou em 5.000 e o banco ainda tem mais: é corte", async () => {
    const r = await coletarParaExportar(async () => pagina([grupo("a", 5000)], { q: "mais", c: [1], t: "z" }));
    expect(r.totalLinhas).toBe(5000);
    expect(r.parouNoTeto).toBe(true);
  });

  it("erro de qualquer página SOBE: não se entrega arquivo pela metade como se fosse completo", async () => {
    let i = 0;
    await expect(
      coletarParaExportar(async () => {
        i++;
        if (i === 2) throw new Error("rede caiu");
        return pagina([grupo("a", 1)], { q: "mais", c: [1], t: "z" });
      }),
    ).rejects.toThrow("rede caiu");
  });

  it("página vazia com próximo cursor é resposta inválida (nunca laço sem fim)", async () => {
    await expect(coletarParaExportar(async () => pagina([], { q: "mais", c: [1], t: "z" }))).rejects.toBeInstanceOf(RespostaAuditoriaInvalida);
  });

  it("guarda os avisos do banco (valores escondidos, busca truncada, automáticos fora) e os grupos que o banco cortou", async () => {
    const r = await coletarParaExportar(async () =>
      pagina([grupo("a", 2, { qtd: 640, linhasTruncadas: true, rotulo: "Grade grande" })], null, { mascarado: true, buscaTruncada: true, sistemaOcultas: true }),
    );
    expect(r.mascarado).toBe(true);
    expect(r.buscaTruncada).toBe(true);
    expect(r.sistemaOcultas).toBe(true);
    expect(r.gruposCortados).toEqual([{ rotulo: "Grade grande", mostradas: 2, qtd: 640 }]);
  });
});

describe("avisosDaExportacao — corte nunca some em silêncio", () => {
  const base: ColetaExportar = { grupos: [], totalLinhas: 0, parouNoTeto: false, mascarado: false, buscaTruncada: false, sistemaOcultas: false, gruposCortados: [] };

  it("sem corte e sem aviso: nada", () => {
    expect(avisosDaExportacao(base)).toEqual({ cortes: [], notas: [] });
  });

  it("teto, grupo cortado e busca truncada são CORTES (o arquivo não traz tudo)", () => {
    const a = avisosDaExportacao({ ...base, parouNoTeto: true, buscaTruncada: true, gruposCortados: [{ rotulo: "Grade", mostradas: 500, qtd: 640 }] });
    expect(a.cortes).toHaveLength(3);
    expect(a.cortes[0]).toContain("5.000");
    expect(a.cortes[1]).toContain("500 de 640");
    expect(a.cortes[2]).toContain("200 primeiros produtos");
    expect(a.notas).toEqual([]);
  });

  it("valores escondidos e automáticos de fora são NOTAS (a tela já avisa; o arquivo repete)", () => {
    const a = avisosDaExportacao({ ...base, mascarado: true, sistemaOcultas: true });
    expect(a.cortes).toEqual([]);
    expect(a.notas).toHaveLength(2);
    expect(a.notas[0]).toContain(TEXTO_VALOR_OCULTO);
    expect(a.notas[1]).toContain("Mostrar automáticos");
  });

  it("lista só os 3 primeiros grupos cortados e conta o resto", () => {
    const grupos = Array.from({ length: 5 }, (_, i) => ({ rotulo: `G${i + 1}`, mostradas: 500, qtd: 600 }));
    const a = avisosDaExportacao({ ...base, gruposCortados: grupos });
    expect(a.cortes[0]).toContain("G1");
    expect(a.cortes[0]).toContain("G3");
    expect(a.cortes[0]).not.toContain("G4");
    expect(a.cortes[0]).toContain("e mais 2");
  });
});

describe("celulaSegura — fórmula no Excel", () => {
  it.each(["=SOMA(A1)", "+1", "-1", "@cmd", "\tX", "\rX"])("%j ganha apóstrofo (não vira fórmula)", (t) => {
    expect(celulaSegura(t)).toBe(`'${t}`);
  });
  it("texto comum fica igual; vazio/null/undefined viram texto vazio", () => {
    expect(celulaSegura("Vestido")).toBe("Vestido");
    expect(celulaSegura("")).toBe("");
    expect(celulaSegura(null)).toBe("");
    expect(celulaSegura(undefined)).toBe("");
  });
  it("texto maior que o limite do Excel é cortado com reticências", () => {
    const t = celulaSegura("a".repeat(40000));
    expect(t.length).toBeLessThan(32767);
    expect(t.endsWith("…")).toBe(true);
  });
});

describe("linhasDoExcel — 1 linha do Excel por linha da Auditoria", () => {
  it("tem as 11 colunas na ordem e os textos legíveis (antes → depois)", () => {
    expect(COLUNAS_EXCEL).toHaveLength(11);
    const [l] = linhasDoExcel([grupo("a", 1)], CTX);
    expect(l).toHaveLength(COLUNAS_EXCEL.length);
    expect(l[1]).toBe("Ana");
    expect(l[3]).toBe("Loja A");
    expect(l[4]).toBe("Editou");
    expect(l[6]).toBe("Vestido Suelen");
    expect(l[9]).toContain("→");
    expect(l[9]).toContain("10");
    expect(l[9]).toContain("12");
  });

  it("M-2: várias alterações na mesma célula são separadas por \" | \" VISÍVEL (o `xlsx` comum não grava quebra de linha: um \\n viraria uma linha só, emendada)", () => {
    const g = grupo("a", 1);
    g.linhas[0] = linha(1, { dados: { quantidade: { tipo: "troca", de: 10, para: 12 }, status: { tipo: "troca", de: "aberto", para: "pago" } } });
    const [l] = linhasDoExcel([g], CTX);
    expect(l[9]).not.toContain("\n");
    expect(l[9].split(" | ")).toHaveLength(2);
    expect(l[9]).toContain("10");
    expect(l[9]).toContain("pago");
  });

  it("um grupo com 3 linhas gera 3 linhas no Excel", () => {
    expect(linhasDoExcel([grupo("a", 3), grupo("b", 2)], CTX)).toHaveLength(5);
  });

  it("valor escondido pelo banco sai como aviso, nunca como número nem como vazio", () => {
    const g = grupo("a", 1);
    g.linhas[0] = linha(1, { oculto: true, dados: { custo_total: { tipo: "oculto" } } });
    const [l] = linhasDoExcel([g], CTX);
    expect(l[9]).toContain(TEXTO_VALOR_OCULTO);
    expect(l[10]).toContain("valores escondidos");
  });

  it("campos obrigatórios (998800): a entrada `preco_*` escondida DENTRO do mapa sai no Excel como \"Preço para venda → sem permissão para ver valores\", com o NCM visível e o aviso da linha", () => {
    const OC = { de: null, para: null, oculto: true };
    const g = grupo("a", 1);
    g.linhas[0] = linha(1, {
      oculto: true,
      dados: { obrig_colunas: lerDado({ de: { proprio: {}, comprado: {} }, para: { proprio: { ncm_preenchido: "aprovado", preco_venda_preenchido: OC }, comprado: {} } }) },
    });
    const [l] = linhasDoExcel([g], CTX);
    expect(l[9]).toContain("Próprios: nenhum · Comprados: nenhum → Próprios: NCM → Aprovado, Preço para venda → sem permissão para ver valores · Comprados: nenhum");
    expect(l[10]).toContain("valores escondidos");
  });

  it("descrição que começa com `=` ganha apóstrofo", () => {
    const g = grupo("a", 1);
    g.linhas[0] = linha(1, { descricao: "=SOMA(1;2)" });
    const [l] = linhasDoExcel([g], CTX);
    expect(l[8]).toBe("'=SOMA(1;2)");
  });

  it("linha de pessoa removida mostra o nome com “(removida)”", () => {
    const g = grupo("a", 1, { pessoa: { userId: "u9", nome: "Bia", removida: true } });
    const [l] = linhasDoExcel([g], CTX);
    expect(l[1]).toContain("Bia");
    expect(l[1]).toContain("removida");
  });
});

describe("descreverFiltros e resumoDoExcel", () => {
  const nomes = { pessoa: (id: string) => (id === "u1" ? "Ana" : null), loja: (id: string) => (id === "t1" ? "Loja A" : null) };

  it("sem filtro: lista vazia", () => {
    expect(descreverFiltros(FILTROS_TELA_VAZIOS, nomes)).toEqual([]);
  });

  it("descreve cada filtro em português, com o período em dia/mês/ano", () => {
    const r = descreverFiltros(
      { ...FILTROS_TELA_VAZIOS, busca: " 123 ", pessoa: "u1", deDia: "2026-12-01", ateDia: "2026-12-18", verbos: ["editou"], areas: ["planejamento"], tenantId: "t1", mostrarSistema: true },
      nomes,
    );
    const m = new Map(r);
    expect(m.get("Busca")).toBe("123");
    expect(m.get("Pessoa")).toBe("Ana");
    expect(m.get("Período")).toBe("01/12/2026 até 18/12/2026");
    expect(m.get("Ação")).toBe("Editou");
    expect(m.get("Área")).toBeTruthy();
    expect(m.get("Loja")).toBe("Loja A");
    expect(m.get("Ações automáticas do sistema")).toBe("incluídas");
  });

  it("I-1: o produto filtrado aparece no Resumo como \"Produto\" (rótulo do grupo; sem rótulo, \"sem nome\")", () => {
    expect(new Map(descreverFiltros({ ...FILTROS_TELA_VAZIOS, modeloId: "5a1e0000-0000-4000-8000-0000000000aa", modeloRotulo: "REF 4821" }, nomes)).get("Produto")).toBe("REF 4821");
    expect(new Map(descreverFiltros({ ...FILTROS_TELA_VAZIOS, modeloId: "5a1e0000-0000-4000-8000-0000000000aa", modeloRotulo: "" }, nomes)).get("Produto")).toBe("sem nome");
    expect(descreverFiltros({ ...FILTROS_TELA_VAZIOS, modeloRotulo: "sobra" }, nomes)).toEqual([]);
  });

  it("pessoa sem nome conhecido mostra o id; 'Sistema' tem texto próprio", () => {
    expect(new Map(descreverFiltros({ ...FILTROS_TELA_VAZIOS, pessoa: "u7" }, nomes)).get("Pessoa")).toBe("u7");
    expect(new Map(descreverFiltros({ ...FILTROS_TELA_VAZIOS, pessoa: PESSOA_SISTEMA }, nomes)).get("Pessoa")).toContain("Sistema");
  });

  it("o resumo traz geradoEm, total, filtros e os avisos de corte", () => {
    const coleta: ColetaExportar = { grupos: [], totalLinhas: 5000, parouNoTeto: true, mascarado: true, buscaTruncada: false, sistemaOcultas: false, gruposCortados: [] };
    const r = resumoDoExcel({ coleta, filtros: [["Pessoa", "Ana"]], geradoEm: "18/12/2026 12:00" });
    const texto = r.map((l) => l.join(" | ")).join("\n");
    expect(texto).toContain("18/12/2026 12:00");
    expect(texto).toContain("5.000");
    expect(texto).toContain("Pessoa | Ana");
    expect(texto).toContain("Arquivo incompleto");
    expect(texto).toContain("Atenção");
  });

  it("sem filtro e sem avisos, o resumo diz isso e não inventa 'Avisos'", () => {
    const coleta: ColetaExportar = { grupos: [], totalLinhas: 3, parouNoTeto: false, mascarado: false, buscaTruncada: false, sistemaOcultas: false, gruposCortados: [] };
    const texto = resumoDoExcel({ coleta, filtros: [], geradoEm: "x" }).map((l) => l.join(" | ")).join("\n");
    expect(texto).toContain("Nenhum filtro");
    expect(texto).not.toContain("Avisos");
  });
});

describe("ficha — antes → depois, criado, excluído", () => {
  it("modo pelo verbo gravado", () => {
    expect(modoDaFicha("excluir")).toBe("excluido");
    expect(modoDaFicha("criar")).toBe("criado");
    expect(modoDaFicha("editar")).toBe("alterado");
    expect(modoDaFicha(null)).toBe("alterado");
    expect(modoDaFicha(undefined)).toBe("alterado");
  });

  const par = { campo: "quantidade", rotulo: "Quantidade", de: "10", para: "12", oculto: false };

  it("alterado mostra de → para", () => {
    expect(textoDoPar("alterado", par)).toBe("Quantidade: 10 → 12");
    expect(valorDoPar("alterado", par)).toEqual({ antes: "10", depois: "12" });
  });
  it("criado mostra só o que passou a valer", () => {
    expect(textoDoPar("criado", par)).toBe("Quantidade: 12");
  });
  it("excluído mostra o que o registro TINHA (o 'de'; sem 'de', o valor solto)", () => {
    expect(textoDoPar("excluido", par)).toBe("Quantidade: 10");
    expect(textoDoPar("excluido", { ...par, de: null, para: "7" })).toBe("Quantidade: 7");
  });
  it("valor escondido diz que falta permissão — em qualquer modo, nunca vazio nem o número", () => {
    const o = { campo: "custo", rotulo: "Custo", de: TEXTO_VALOR_OCULTO, para: TEXTO_VALOR_OCULTO, oculto: true };
    for (const modo of ["alterado", "criado", "excluido"] as const) {
      expect(textoDoPar(modo, o)).toBe(`Custo: ${TEXTO_VALOR_OCULTO}`);
    }
  });
});

describe("referências — nomes por trás dos UUIDs", () => {
  it("coleta os UUIDs de troca e de valor solto, sem repetir", () => {
    const a = linha(1, { dados: { cor_id: { tipo: "troca", de: ID_COR, para: null }, qtd: { tipo: "troca", de: 1, para: 2 } } });
    const b = linha(2, { dados: { cor_id: { tipo: "valor", valor: ID_COR } } });
    const pares = paresDeReferencia([a, b]);
    expect(pares).toHaveLength(1);
    expect(pares[0]).toEqual({ campo: "cor_id", id: ID_COR });
  });
  it("valor escondido não entra (nada a resolver)", () => {
    expect(paresDeReferencia([linha(1, { dados: { custo: { tipo: "oculto" } } })])).toEqual([]);
  });
  it("sem linhas: nada", () => {
    expect(paresDeReferencia([])).toEqual([]);
  });
  it("emBlocos respeita o tamanho e não perde item", () => {
    expect(TAMANHO_BLOCO_REFERENCIAS).toBe(500);
    const itens = Array.from({ length: 1203 }, (_, i) => i);
    const blocos = emBlocos(itens);
    expect(blocos.map((b) => b.length)).toEqual([500, 500, 203]);
    expect(blocos.flat()).toEqual(itens);
    expect(emBlocos([], 10)).toEqual([]);
    expect(emBlocos([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });
});

describe("M-10b: escrita e leitura REAL com xlsx (sem mock)", () => {
  it("gera um .xlsx válido com 2 abas (Auditoria e Resumo), 11 colunas, separador ' | ' e fórmula neutralizada como texto", async () => {
    const XLSX = await import("xlsx");
    const g = grupo("g1", 1);
    g.linhas[0] = linha(1, {
      descricao: "=SOMA(A1:A2)",
      dados: { quantidade: { tipo: "troca", de: 10, para: 12 }, status: { tipo: "troca", de: "aberto", para: "pago" } },
    });
    const linhas = linhasDoExcel([g], CTX);
    const coleta: ColetaExportar = { grupos: [g], totalLinhas: 1, parouNoTeto: false, mascarado: false, buscaTruncada: false, sistemaOcultas: false, gruposCortados: [] };
    const resumo = resumoDoExcel({ coleta, filtros: [["Busca", "camisa"]], geradoEm: "19/12/2026 10:00" });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[...COLUNAS_EXCEL], ...linhas]), "Auditoria");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumo), "Resumo");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const lido = XLSX.read(buf, { type: "buffer" });

    expect(lido.SheetNames).toEqual(["Auditoria", "Resumo"]);
    const rows = XLSX.utils.sheet_to_json<string[]>(lido.Sheets.Auditoria, { header: 1 });
    expect(rows[0]).toEqual([...COLUNAS_EXCEL]);
    expect(rows[1]).toHaveLength(11);
    expect(rows[1][8]).toBe("'=SOMA(A1:A2)");
    expect(lido.Sheets.Auditoria["I2"]?.f).toBeUndefined(); // não é fórmula
    expect(rows[1][9]).toContain(" | ");
    const resRows = XLSX.utils.sheet_to_json<string[]>(lido.Sheets.Resumo, { header: 1 });
    expect(resRows.flat().join(" ")).toContain("camisa");
  });
});
