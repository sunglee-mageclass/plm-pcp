import { describe, it, expect } from "vitest";
import { produtoDescriptor } from "@/lib/import/entities/produto.descriptor";
import { agregar } from "@/lib/import/aggregate";
import type { EntidadeAgregada, LookupMaps, RawRow } from "@/lib/import/types";
import { descritorDaLoja } from "@/lib/import/oferta";

// grade tolerante: "38"/"P" → "38|P"
const gradeMap = new Map<string, string>();
for (const k of ["38|P", "40|M", "42|G"]) {
  const [n, s] = k.split("|");
  gradeMap.set(k.toLowerCase(), k);
  gradeMap.set(n.toLowerCase(), k);
  gradeMap.set(s.toLowerCase(), k);
}

const maps: LookupMaps = {
  grupos: new Map([["roupas", "grp-roupas"]]),
  categorias: new Map([["camisa", "cat-camisa"]]),
  sub1: new Map([["manga longa", "sub1-ml"]]),
  sub2: new Map(),
  colecoes: new Map([["verao", "col-verao"]]),
  cores: new Map([["azul", "cor-azul"], ["preto", "cor-preto"]]),
  apelidos: new Map([["cor-azul::royal", "ap-royal"]]),
  fornecedores: new Map([["silva", ["emp-silva"]]]),
  representantes: new Map(),
  tamanhos: gradeMap,
  linhas: new Map([["basica", "lin-basica"]]),
  categorias_tecido: new Map([["malha", "catec-malha"]]),
  materiais_aviamento: new Map([["metal", "mat-metal"]]),
};

function row(n: number, over: Partial<Record<string, string>> = {}): RawRow {
  return { __linha: n, nome: "", ...over } as RawRow;
}

describe("produtoDescriptor.resolve — ramo por tipo", () => {
  it("REVENDA: núcleo + preço BRL; sem campos de câmbio", () => {
    const r = produtoDescriptor.resolve(row(2, {
      tipo: "revenda", nome: "Camisa", grupo: "Roupas", categoria: "Camisa",
      grade: "P:1, M:2, G:1", qtd_total: "40", valor_unitario: "29,90", markup_varejo: "2,2",
      cor_base: "Azul", peso: "1", qtd: "40",
    }), maps);
    expect(r.problemas.some((p) => p.nivel === "erro")).toBe(false);
    expect(r.cabecalho.tipo).toBe("revenda");
    expect(r.cabecalho.grupo_id).toBe("grp-roupas");
    expect(r.cabecalho.categoria_id).toBe("cat-camisa");
    expect(r.cabecalho.valor_unitario).toBe(29.9);
    expect(r.cabecalho.markup_varejo).toBe(2.2);
    expect(r.cabecalho.grade_proporcao).toEqual({ "38|P": 1, "40|M": 2, "42|G": 1 });
    expect(r.cabecalho).not.toHaveProperty("moeda_compra");
    expect(r.variantes).toHaveLength(1);
    expect(r.variantes[0].cor_id).toBe("cor-azul");
    expect(r.variantes[0].qtd).toBe(40);
  });

  it("IMPORTADO: núcleo + câmbio; moeda resolvida; sem valor_unitario BRL", () => {
    const r = produtoDescriptor.resolve(row(2, {
      tipo: "importado", nome: "Bolsa", grupo: "Roupas", categoria: "Camisa",
      moeda_compra: "USD", valor_unitario_m1: "3,5", cotacao_ref: "5,10",
      data_pedido: "15/01/2026", cor_base: "Preto", qtd: "10",
    }), maps);
    expect(r.cabecalho.tipo).toBe("importado");
    expect(r.cabecalho.moeda_compra).toBe("USD");
    expect(r.cabecalho.valor_unitario_m1).toBe(3.5);
    expect(r.cabecalho.cotacao_ref).toBe(5.1);
    expect(r.cabecalho.data_pedido).toBe("2026-01-15");
    expect(r.cabecalho).not.toHaveProperty("valor_unitario");
  });

  it("moeda por NOME ('dólar') resolve para USD", () => {
    const r = produtoDescriptor.resolve(row(2, { tipo: "importado", nome: "X", grupo: "Roupas", categoria: "Camisa", moeda_compra: "Dólar americano" }), maps);
    expect(r.cabecalho.moeda_compra).toBe("USD");
  });

  it("tipo inválido = ERRO bloqueante", () => {
    const r = produtoDescriptor.resolve(row(2, { tipo: "modelo", nome: "X", grupo: "Roupas", categoria: "Camisa" }), maps);
    expect(r.problemas.some((p) => p.nivel === "erro" && p.campo === "tipo")).toBe(true);
  });

  it("grupo/categoria não resolvidos = ERRO", () => {
    const r = produtoDescriptor.resolve(row(2, { tipo: "revenda", nome: "X", grupo: "Inexistente", categoria: "Nada" }), maps);
    expect(r.problemas.some((p) => p.nivel === "erro" && p.campo === "grupo")).toBe(true);
    expect(r.problemas.some((p) => p.nivel === "erro" && p.campo === "categoria")).toBe(true);
  });

  it("apelido resolve pela cor base; apelido errado = ERRO", () => {
    const ok = produtoDescriptor.resolve(row(2, { tipo: "revenda", nome: "X", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul", cor_apelido: "Royal" }), maps);
    expect(ok.variantes[0].cor_apelido_id).toBe("ap-royal");
    const err = produtoDescriptor.resolve(row(2, { tipo: "revenda", nome: "X", grupo: "Roupas", categoria: "Camisa", cor_base: "Preto", cor_apelido: "Royal" }), maps);
    expect(err.problemas.some((p) => p.nivel === "erro" && p.campo === "cor_apelido")).toBe(true);
  });

  it("grade: tamanho fora da grade = aviso (ignorado)", () => {
    const r = produtoDescriptor.resolve(row(2, { tipo: "revenda", nome: "X", grupo: "Roupas", categoria: "Camisa", grade: "P:1, XG:3" }), maps);
    expect(r.cabecalho.grade_proporcao).toEqual({ "38|P": 1 });
    expect(r.problemas.some((p) => p.nivel === "aviso" && /XG/.test(p.mensagem))).toBe(true);
  });

  it("acessório sem grade: grade_proporcao vazia (usa só qtd)", () => {
    const r = produtoDescriptor.resolve(row(2, { tipo: "revenda", nome: "Cinto", grupo: "Roupas", categoria: "Camisa", qtd_total: "12" }), maps);
    expect(r.cabecalho.grade_proporcao).toEqual({});
    expect(r.cabecalho.qtd_total).toBe(12);
  });
});

describe("produtoDescriptor — agregação por nome (variantes de N linhas)", () => {
  it("mesmo produto, 2 cores em 2 linhas = 1 entidade, 2 variantes", () => {
    const linhas = [
      row(2, { tipo: "revenda", nome: "Camisa", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul", qtd: "20" }),
      row(3, { tipo: "revenda", nome: "Camisa", grupo: "Roupas", categoria: "Camisa", cor_base: "Preto", qtd: "20" }),
    ];
    const ag = agregar(produtoDescriptor, linhas, maps);
    expect(ag.entidades).toHaveLength(1);
    expect(ag.entidades[0].variantes).toHaveLength(2);
  });

  // Regressão da revisão (MEDIUM): mesmo NOME, TIPOS diferentes = 2 entidades separadas
  // (a chave natural inclui o tipo — sem isso, o 2º se perderia na fusão).
  it("mesmo nome, tipos diferentes = 2 entidades (não funde revenda com importado)", () => {
    const linhas = [
      row(2, { tipo: "revenda", nome: "Camisa X", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul", qtd: "10" }),
      row(3, { tipo: "importado", nome: "Camisa X", grupo: "Roupas", categoria: "Camisa", cor_base: "Preto", qtd: "10" }),
    ];
    const ag = agregar(produtoDescriptor, linhas, maps);
    expect(ag.entidades).toHaveLength(2);
    const tipos = ag.entidades.map((e) => e.cabecalho.tipo).sort();
    expect(tipos).toEqual(["importado", "revenda"]);
  });
});

// [modularidade R12] Bug pré-existente: o resolve gravava o fallback "revenda" no cabeçalho de um tipo inválido, então o
// `revalidar` (roda a cada edição de célula e SUBSTITUI `problemas`) deixava de ver o erro e a linha virava revenda.
describe("R12 — tipo inválido/sem módulo continua erro depois das edições de célula (nunca vira revenda)", () => {
  const base = { nome: "Camisa X", grupo: "Roupas", categoria: "Camisa" };
  const errosTipo = (ps: { nivel: string; campo?: string }[]) => ps.filter((p) => p.nivel === "erro" && p.campo === "tipo");
  /** Simula N edições de célula: cada uma refaz `problemas` pelo revalidar, como a tela de revisão faz. */
  const editaVezes = (desc: typeof produtoDescriptor, ent: EntidadeAgregada, n: number): EntidadeAgregada => {
    let atual = ent;
    for (let i = 0; i < n; i++) atual = { ...atual, problemas: desc.revalidar!(atual) };
    return atual;
  };
  const entidadeDe = (desc: typeof produtoDescriptor, tipo: string) => {
    const ag = agregar(desc, [row(2, { tipo, ...base })], maps);
    return ag.entidades[0];
  };

  it("tipo digitado inválido ('xyz', vazio, 'modelo'): o cabeçalho NÃO vira 'revenda' e o erro sobrevive a várias edições", () => {
    for (const tipo of ["xyz", "", "modelo"]) {
      const ent = entidadeDe(produtoDescriptor, tipo);
      expect(ent.cabecalho.tipo, `tipo='${tipo}'`).not.toBe("revenda");
      expect(errosTipo(ent.problemas), `resolve '${tipo}'`).toHaveLength(1);
      for (const n of [1, 2, 3]) expect(errosTipo(editaVezes(produtoDescriptor, ent, n).problemas), `'${tipo}' após ${n} edição(ões)`).toHaveLength(1);
    }
  });

  it("tipo válido segue limpo depois das edições (revenda e importado)", () => {
    for (const tipo of ["revenda", "Importado", " REVENDA "]) {
      const ent = entidadeDe(produtoDescriptor, tipo);
      expect(errosTipo(editaVezes(produtoDescriptor, ent, 3).problemas), tipo).toEqual([]);
    }
    expect(entidadeDe(produtoDescriptor, "Importado").cabecalho.tipo).toBe("importado");
  });

  it("loja só com Produto Acabado: linha 'Importado' guarda 'importado' (não 'revenda') e continua erro após as edições", () => {
    const d = descritorDaLoja(produtoDescriptor, { produto_acabado: true });
    const ent = entidadeDe(d, "Importado");
    expect(ent.cabecalho.tipo).toBe("importado");
    expect(errosTipo(ent.problemas)).toHaveLength(1);
    expect(errosTipo(editaVezes(d, ent, 3).problemas)).toHaveLength(1);
  });

  it("[I1] linha 'revenda' + linha de tipo inválido do MESMO nome: NÃO fundem; o inválido segue erro após 1–3 edições e nunca vira revenda", () => {
    for (const invalido of ["revneda", "", "xyz"]) {
      for (const ordem of ["valida-primeiro", "invalida-primeiro"]) {
        const v = row(2, { tipo: "revenda", ...base, cor_base: "Azul", qtd: "10" });
        const x = row(3, { tipo: invalido, ...base, cor_base: "Preto", qtd: "10" });
        const ag = agregar(produtoDescriptor, ordem === "valida-primeiro" ? [v, x] : [x, v], maps);
        const rotulo = `'${invalido}' ${ordem}`;
        expect(ag.entidades, rotulo).toHaveLength(2);
        const ruim = ag.entidades.find((e) => e.cabecalho.tipo !== "revenda")!;
        const boa = ag.entidades.find((e) => e.cabecalho.tipo === "revenda")!;
        expect(boa.variantes, rotulo).toHaveLength(1);
        expect(ruim.variantes, rotulo).toHaveLength(1);
        for (const n of [0, 1, 2, 3]) {
          expect(errosTipo(editaVezes(produtoDescriptor, ruim, n).problemas), `${rotulo} após ${n} edições`).toHaveLength(1);
          expect(errosTipo(editaVezes(produtoDescriptor, boa, n).problemas), `${rotulo} (válida) após ${n}`).toEqual([]);
        }
      }
    }
  });

  it("o resolve segue montando o ramo de revenda p/ tipo inválido (sem quebrar) e a RPC se recusa a importar tipo inválido", async () => {
    const ent = entidadeDe(produtoDescriptor, "xyz");
    expect(ent.cabecalho).toHaveProperty("valor_unitario"); // ramo revenda só p/ não quebrar o resolve
    let chamou = false;
    const sb = { rpc: async () => { chamou = true; return { data: { acao: "criado" }, error: null }; } };
    await expect(produtoDescriptor.rpc!(sb as never, ent)).rejects.toThrow(/inválido/);
    expect(chamou).toBe(false);
  });
});

describe("produtoDescriptor.resolve — 5 campos informativos (Linha, NCM, Tamanho em, Cat.Tecido, Material)", () => {
  it("NÃO-acessório: resolve Linha/NCM/Tamanho em/Cat.Tecido; Material fica null", () => {
    const r = produtoDescriptor.resolve(row(2, {
      tipo: "revenda", nome: "Camisa", grupo: "Roupas", categoria: "Camisa",
      linha: "Básica", ncm: "6109.10.00", tamanho_em: "Número",
      categoria_tecido: "Malha", material_aviamento: "Metal",
    }), maps);
    expect(r.problemas.some((p) => p.nivel === "erro")).toBe(false);
    expect(r.cabecalho.linha_id).toBe("lin-basica");
    expect(r.cabecalho.ncm).toBe("61091000"); // NCM só com 8 números: o ponto da planilha some
    expect(r.cabecalho.tamanho_tipo).toBe("numero");
    expect(r.cabecalho.categoria_tecido_id).toBe("catec-malha");
    expect(r.cabecalho.material_aviamento_id).toBeNull(); // não-acessório usa Cat.Tecido, não Material
  });

  it("ACESSÓRIO: usa Material do Aviamento; Cat.Tecido null; tamanho_tipo omitido (null)", () => {
    const r = produtoDescriptor.resolve(row(2, {
      tipo: "revenda", nome: "Cinto", grupo: "Acessório", categoria: "Camisa",
      material_aviamento: "Metal", categoria_tecido: "Malha", tamanho_em: "Número",
    }), maps);
    expect(r.cabecalho.material_aviamento_id).toBe("mat-metal");
    expect(r.cabecalho.categoria_tecido_id).toBeNull();
    expect(r.cabecalho.tamanho_tipo).toBeNull(); // acessório = grade UN, omite
  });

  it("Tamanho em VAZIO = null (não é mandado: o servidor mantém o do item e usa 'letra' ao criar) — sem aviso", () => {
    const r = produtoDescriptor.resolve(row(2, { tipo: "revenda", nome: "X", grupo: "Roupas", categoria: "Camisa" }), maps);
    expect(r.cabecalho.tamanho_tipo).toBeNull();
    expect(r.problemas.some((p) => p.campo === "tamanho_em")).toBe(false);
    expect(r.cabecalho.linha_id).toBeNull();
    expect(r.cabecalho.ncm).toBeNull();
    expect(r.cabecalho.categoria_tecido_id).toBeNull();
    expect(r.cabecalho.material_aviamento_id).toBeNull();
  });

  it("Tamanho em inválido = AVISO (não erro); campo fica null", () => {
    const r = produtoDescriptor.resolve(row(2, { tipo: "revenda", nome: "X", grupo: "Roupas", categoria: "Camisa", tamanho_em: "grande" }), maps);
    expect(r.problemas.some((p) => p.nivel === "erro")).toBe(false);
    expect(r.problemas.some((p) => p.nivel === "aviso" && p.campo === "tamanho_em")).toBe(true);
    expect(r.cabecalho.tamanho_tipo).toBeNull();
  });

  it("Linha / Cat.Tecido / Material não encontrados = AVISO (opcional), campo fica null, não bloqueia", () => {
    const r = produtoDescriptor.resolve(row(2, {
      tipo: "revenda", nome: "X", grupo: "Roupas", categoria: "Camisa",
      linha: "Inexistente", categoria_tecido: "SemTal",
    }), maps);
    expect(r.problemas.some((p) => p.nivel === "erro")).toBe(false);
    expect(r.problemas.some((p) => p.nivel === "aviso" && p.campo === "linha")).toBe(true);
    expect(r.problemas.some((p) => p.nivel === "aviso" && p.campo === "categoria_tecido")).toBe(true);
    expect(r.cabecalho.linha_id).toBeNull();
    expect(r.cabecalho.categoria_tecido_id).toBeNull();
  });
});

describe("Fase B (Task 2b) — preço/dimensões/título/descrição no cabeçalho", () => {
  const base = { nome: "Camisa", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul" };
  const COLS_NOVAS: Record<string, string> = {
    "Preço de venda": "preco_varejo", "Preço de atacado": "preco_atacado", "Preço anterior": "preco_anterior",
    "Peso do produto (kg)": "modelo_peso_kg", "Comprimento (cm)": "comprimento_cm", "Largura (cm)": "largura_cm",
    "Altura (cm)": "altura_cm", "Título para a página": "titulo_pagina", "Descrição": "descricao_produto",
  };

  it("template: as colunas novas existem (header + chave) e não colidem com 'Peso' (cor) nem 'Peso (kg)' (frete do importado)", () => {
    for (const [header, key] of Object.entries(COLS_NOVAS)) {
      expect(produtoDescriptor.colunas.find((c) => c.header === header)?.key, header).toBe(key);
    }
    const headers = produtoDescriptor.colunas.map((c) => c.header);
    const keys = produtoDescriptor.colunas.map((c) => c.key);
    expect(new Set(headers).size).toBe(headers.length);
    expect(new Set(keys).size).toBe(keys.length);
    expect(produtoDescriptor.colunas.find((c) => c.key === "peso")?.header).toBe("Peso");
    expect(produtoDescriptor.colunas.find((c) => c.key === "peso_kg")?.header).toBe("Peso (kg)");
  });

  it("preenchidos vão no cabeçalho como NÚMERO (ponto decimal no JSON) e texto aparado; revenda E importado", () => {
    for (const tipo of ["revenda", "importado"]) {
      const r = produtoDescriptor.resolve(row(2, {
        ...base, tipo, preco_varejo: "1.299,90", preco_atacado: "89.5", preco_anterior: "149,9", modelo_peso_kg: "0,35",
        comprimento_cm: "30", largura_cm: "20,5", altura_cm: "2", titulo_pagina: "  Camisa | Loja ", descricao_produto: " Algodão ",
      }), maps);
      expect(r.problemas.filter((p) => p.nivel === "erro")).toEqual([]);
      expect(r.cabecalho).toMatchObject({
        preco_varejo: 1299.9, preco_atacado: 89.5, preco_anterior: 149.9, modelo_peso_kg: 0.35,
        comprimento_cm: 30, largura_cm: 20.5, altura_cm: 2, titulo_pagina: "Camisa | Loja", descricao_produto: "Algodão",
      });
      expect(JSON.stringify(r.cabecalho)).toContain('"largura_cm":20.5'); // ponto, nunca vírgula
    }
  });

  it("vazio / só espaços = chave AUSENTE (o servidor mantém; nunca apaga)", () => {
    const r = produtoDescriptor.resolve(row(2, { ...base, tipo: "revenda", preco_varejo: "", titulo_pagina: "   ", descricao_produto: "", altura_cm: " " }), maps);
    for (const k of Object.values(COLS_NOVAS)) expect(r.cabecalho, k).not.toHaveProperty(k);
  });

  it("número inválido/negativo = aviso e chave ausente (não bloqueia)", () => {
    const r = produtoDescriptor.resolve(row(2, { ...base, tipo: "revenda", preco_varejo: "abc", altura_cm: "-3" }), maps);
    expect(r.cabecalho).not.toHaveProperty("preco_varejo");
    expect(r.cabecalho).not.toHaveProperty("altura_cm");
    expect(r.problemas.filter((p) => p.nivel === "aviso").map((p) => p.campo)).toEqual(expect.arrayContaining(["preco_varejo", "altura_cm"]));
    expect(r.problemas.some((p) => p.nivel === "erro")).toBe(false);
  });

  it("peso do produto ≠ peso da cor: 'Peso do produto (kg)' vai em modelo_peso_kg; 'Peso' segue na variante; 'Peso (kg)' (importado) segue em peso_kg", () => {
    const r = produtoDescriptor.resolve(row(2, { ...base, tipo: "importado", modelo_peso_kg: "0,4", peso: "3", peso_kg: "0,9" }), maps);
    expect(r.cabecalho.modelo_peso_kg).toBe(0.4);
    expect(r.cabecalho.peso_kg).toBe(0.9);
    expect(r.variantes[0].peso).toBe(3);
  });

  it("a RPC recebe os campos novos no _cabecalho (preço do comprado = preco_varejo/preco_atacado) e NÃO recebe os vazios", async () => {
    const ent = agregar(produtoDescriptor, [row(2, { ...base, tipo: "revenda", preco_varejo: "199,9", preco_atacado: "120", titulo_pagina: "T" })], maps).entidades[0] as EntidadeAgregada;
    let args: Record<string, unknown> | undefined;
    const sb = { rpc: async (_n: string, a: Record<string, unknown>) => { args = a; return { data: { acao: "criado", produto_id: "p1" }, error: null }; } };
    await produtoDescriptor.rpc!(sb as never, ent);
    const cab = args!._cabecalho as Record<string, unknown>;
    expect(cab).toMatchObject({ preco_varejo: 199.9, preco_atacado: 120, titulo_pagina: "T" });
    for (const k of ["preco_anterior", "modelo_peso_kg", "comprimento_cm", "largura_cm", "altura_cm", "descricao_produto"]) expect(cab).not.toHaveProperty(k);
  });
});
