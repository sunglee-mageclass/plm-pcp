// Mural — Task 4, partes PURAS do quadro: datas das peças, filtro de coleções guardado por usuário e os tokens das tags.
//  • "Lanç. dd/mm" sai do TEXTO `AAAA-MM-DD` (nunca `new Date`: o dia andaria com o fuso);
//  • "Lacre dd/mm" sai do timestamptz CRU em HORA LOCAL (nunca `.slice(0, 10)`: o dia sairia no fuso do banco);
//  • o filtro guardado (`filtro:mural:colecoes`) pode ter coleção que já não existe: só passa o que está nas opções, e a pref NÃO é regravada.
import { describe, it, expect, afterEach } from "vitest";
import { diaMes, diaMesLocal, rotuloDaFonteFoto } from "@/lib/mural/formatar";
import { filtroComTodas, filtroDeChaves } from "@/lib/mural/filtro";
import { MURAL_TAG } from "@/lib/chart-colors";
import type { MuralColecao } from "@/lib/mural/tipos";

describe("diaMes (texto AAAA-MM-DD → dd/mm)", () => {
  it("corta o texto, sem passar por Date", () => {
    expect(diaMes("2026-02-18")).toBe("18/02");
    expect(diaMes("2026-12-01")).toBe("01/12");
    expect(diaMes("2026-02-18T00:00:00")).toBe("18/02");
  });
  it("vazio, nulo ou torto = null", () => {
    expect(diaMes(null)).toBeNull();
    expect(diaMes("")).toBeNull();
    expect(diaMes("18/02/2026")).toBeNull();
    expect(diaMes("2026-13-40")).toBeNull();
  });
});

describe("diaMesLocal (timestamptz → dd/mm em hora LOCAL)", () => {
  const TZ_ORIGINAL = process.env.TZ;
  afterEach(() => {
    if (TZ_ORIGINAL === undefined) delete process.env.TZ; else process.env.TZ = TZ_ORIGINAL;
  });

  it("meio-dia UTC cai no mesmo dia em qualquer fuso do mundo", () => {
    expect(diaMesLocal("2026-02-04T12:00:00+00:00")).toBe("04/02");
    expect(diaMesLocal("2026-02-04T12:00:00Z")).toBe("04/02");
  });
  it("01:30 UTC de 05/02 é 22:30 de 04/02 em São Paulo — `.slice(0, 10)` daria 05/02", () => {
    process.env.TZ = "America/Sao_Paulo";
    expect(diaMesLocal("2026-02-05T01:30:00+00:00")).toBe("04/02");
    expect("2026-02-05T01:30:00+00:00".slice(0, 10)).toBe("2026-02-05"); // o jeito errado, para o teste provar a diferença
  });
  it("vazio, nulo ou torto = null", () => {
    expect(diaMesLocal(null)).toBeNull();
    expect(diaMesLocal("")).toBeNull();
    expect(diaMesLocal("não é data")).toBeNull();
  });
});

describe("rotuloDaFonteFoto (de onde veio a foto que o `useFotoUrl` escolheu)", () => {
  const fontes = {
    fotos_modelo: ["loja/modelo.jpg"], croqui_url: "loja/croqui.png", desenho_tecnico_url: "loja/tecnico.pdf", fotos_referencia: ["loja/ref-a.jpg", "loja/ref-b.jpg"],
  };
  it("compara o caminho escolhido com as 4 colunas", () => {
    expect(rotuloDaFonteFoto("loja/modelo.jpg", fontes)).toBe("modelo");
    expect(rotuloDaFonteFoto("loja/croqui.png", fontes)).toBe("croqui");
    expect(rotuloDaFonteFoto("loja/tecnico.pdf", fontes)).toBe("desenho técnico");
    expect(rotuloDaFonteFoto("loja/ref-b.jpg", fontes)).toBe("referência");
  });
  it("sem caminho ou caminho desconhecido = null; espaços nas bordas não atrapalham", () => {
    expect(rotuloDaFonteFoto(null, fontes)).toBeNull();
    expect(rotuloDaFonteFoto("outra/coisa.jpg", fontes)).toBeNull();
    expect(rotuloDaFonteFoto("loja/modelo.jpg", { fotos_modelo: ["  loja/modelo.jpg "] })).toBe("modelo");
  });
  it("o mesmo arquivo em duas colunas leva o rótulo da posição mais alta da hierarquia", () => {
    expect(rotuloDaFonteFoto("x.jpg", { croqui_url: "x.jpg", fotos_referencia: ["x.jpg"] })).toBe("croqui");
  });
});

describe("filtroDeChaves (o que está guardado × as coleções que existem)", () => {
  const col = (chave: string, id: string | null, nome: string): MuralColecao => ({ chave, id, nome, tipo: null, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null });
  const opcoes = [col("id:c1", "c1", "FALL 27"), col("id:c2", "c2", "WINTER 27"), col("txt:Verão antigo", null, "Verão antigo")];

  it("separa ids (cadastradas) de rótulos (só em texto), na ordem das opções", () => {
    const r = filtroDeChaves(["txt:Verão antigo", "id:c2"], opcoes);
    expect(r.chaves).toEqual(["id:c2", "txt:Verão antigo"]);
    expect(r.filtro).toEqual({ colecaoIds: ["c2"], textos: ["Verão antigo"] });
  });
  it("descarta o que não existe mais e o que não é chave", () => {
    const r = filtroDeChaves(["id:apagada", "lixo", "id:c1", "id:c1"], opcoes);
    expect(r.chaves).toEqual(["id:c1"]);
    expect(r.filtro).toEqual({ colecaoIds: ["c1"], textos: [] });
  });
  it("nada guardado, ou nada que exista = filtro vazio", () => {
    expect(filtroDeChaves([], opcoes).filtro).toEqual({ colecaoIds: [], textos: [] });
    expect(filtroDeChaves(["id:apagada"], opcoes).chaves).toEqual([]);
  });
  it("não altera as listas de entrada", () => {
    const guardado = ["id:c2", "id:c1"];
    filtroDeChaves(guardado, opcoes);
    expect(guardado).toEqual(["id:c2", "id:c1"]);
  });
});

describe("filtroComTodas (sem marcação = TODAS as coleções que o filtro oferece)", () => {
  const col = (chave: string, id: string | null, nome: string): MuralColecao => ({ chave, id, nome, tipo: null, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null });
  const opcoes = [col("id:c1", "c1", "FALL 27"), col("id:c2", "c2", "WINTER 27"), col("txt:Verão antigo", null, "Verão antigo")];

  it("com marcação: o mesmo que filtroDeChaves, e todas = false", () => {
    const r = filtroComTodas(["txt:Verão antigo", "id:c2"], opcoes);
    expect(r).toEqual({ ...filtroDeChaves(["txt:Verão antigo", "id:c2"], opcoes), todas: false });
    expect(r.chaves).toEqual(["id:c2", "txt:Verão antigo"]);
  });
  it("sem nada guardado: filtro com TODAS as opções, na ordem delas; chaves segue vazia (nada está marcado) e todas = true", () => {
    const r = filtroComTodas([], opcoes);
    expect(r.filtro).toEqual({ colecaoIds: ["c1", "c2"], textos: ["Verão antigo"] });
    expect(r.chaves).toEqual([]);
    expect(r.todas).toBe(true);
  });
  it("guardado só com o que não existe mais = todas (a pessoa não marcou nada que exista)", () => {
    const r = filtroComTodas(["id:apagada", "lixo"], opcoes);
    expect(r.filtro).toEqual({ colecaoIds: ["c1", "c2"], textos: ["Verão antigo"] });
    expect(r.todas).toBe(true);
  });
  it("loja sem coleção: filtro vazio (o convite 'Nenhuma coleção cadastrada.' é de quem chama)", () => {
    const r = filtroComTodas([], []);
    expect(r.filtro).toEqual({ colecaoIds: [], textos: [] });
    expect(r.todas).toBe(true);
  });
  it("não altera as listas de entrada", () => {
    const guardado = ["id:c2"];
    const copia = [...opcoes];
    filtroComTodas(guardado, opcoes);
    filtroComTodas([], opcoes);
    expect(guardado).toEqual(["id:c2"]);
    expect(opcoes).toEqual(copia);
  });
});

describe("MURAL_TAG (tags de origem por token, nunca cor solta)", () => {
  it("INT, PA e PI apontam para os tokens do styles.css", () => {
    expect(MURAL_TAG.interno).toEqual({ sigla: "INT", cor: "var(--mural-tag-int)" });
    expect(MURAL_TAG.revenda).toEqual({ sigla: "PA", cor: "var(--mural-tag-pa)" });
    expect(MURAL_TAG.importado).toEqual({ sigla: "PI", cor: "var(--mural-tag-pi)" });
  });
});
