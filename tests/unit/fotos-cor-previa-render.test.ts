// @vitest-environment happy-dom
// Importar fotos por cor — prévia (render): o que vai receber foto, o que fica de fora (agrupado por motivo), a troca de
// foto por cor, a caixa "importar" (inclusive para quem foi desmarcado, R15) e as miniaturas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PreviaFotosPorCor } from "@/components/importar/fotos-cor/PreviaFotosPorCor";
import { textoDesmarcadaDe, textoMotivo } from "@/lib/import/fotos-cor/textos";
import type { ItemCatalogo, LinhaAGravar, PlanoFotos } from "@/lib/import/fotos-cor/tipos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const criarUrl = vi.fn((f: File) => `blob:fake/${f.name}`);
const revogarUrl = vi.fn();

beforeEach(() => {
  criarUrl.mockClear();
  revogarUrl.mockClear();
  Object.assign(URL, { createObjectURL: criarUrl, revokeObjectURL: revogarUrl });
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

const item = (o: Partial<ItemCatalogo> = {}): ItemCatalogo => ({
  skuCor: "OPVL1497AZ042",
  modeloId: "m1",
  familiaId: "m1",
  versao: 1,
  nome: "Vestido Suelen",
  ref: "OPVL1497",
  origem: "interno",
  corId: "c-azul",
  corApelidoId: null,
  corNome: "Azul",
  apelidoNome: null,
  reprovado: false,
  ...o,
});

const itemAzul = item();
const itemVermelho = item({
  skuCor: "OPCA2001VM010",
  modeloId: "m2",
  familiaId: "m2",
  nome: "Camisa Lia",
  ref: "OPCA2001",
  corId: "c-vm",
  corApelidoId: "ap-cereja",
  corNome: "Vermelho",
  apelidoNome: "Cereja",
});
const itemPreto = item({
  skuCor: "OPSA3003PR001",
  modeloId: "m3",
  familiaId: "m3",
  nome: "Saia Bela",
  ref: "OPSA3003",
  corId: "c-pr",
  corNome: "Preto",
});

const linha = (
  o: Partial<LinhaAGravar> & Pick<LinhaAGravar, "arquivoId" | "nome" | "item" | "chaveAlvo">,
): LinhaAGravar => ({
  alvo: {
    modeloId: o.item.modeloId,
    varianteTecidoId: "vt-" + o.chaveAlvo,
    produtoVarianteId: null,
    corId: o.item.corId,
    corApelidoId: o.item.corApelidoId,
  },
  alternativas: [],
  ...o,
});

const arq = (nome: string) => new File(["x"], nome, { type: "image/jpeg" });

/** Lote de exemplo: 2 cores recebem (a 1ª com uma foto alternativa) e 4 arquivos ficam de fora. */
function cenario() {
  const plano: PlanoFotos = {
    aGravar: [
      linha({
        arquivoId: "0",
        nome: "OPVL1497AZ042.jpg",
        item: itemAzul,
        chaveAlvo: "k-azul",
        alternativas: [{ arquivoId: "1", nome: "OPVL1497AZ042-P.jpg" }],
      }),
      linha({ arquivoId: "2", nome: "OPCA2001VM010.jpg", item: itemVermelho, chaveAlvo: "k-vm" }),
    ],
    deFora: [
      {
        arquivoId: "1",
        nome: "OPVL1497AZ042-P.jpg",
        motivo: { codigo: "outra_foto_no_lote", item: itemAzul, vencedor: "OPVL1497AZ042.jpg" },
      },
      {
        arquivoId: "5",
        nome: "OPSA3003PR001.jpg",
        motivo: { codigo: "ja_tinha_foto", item: itemPreto },
      },
      { arquivoId: "3", nome: "IMG_0001.jpg", motivo: { codigo: "sem_sku" } },
      { arquivoId: "4", nome: "IMG_0002.jpg", motivo: { codigo: "sem_sku" } },
    ],
  };
  const arquivos = new Map<string, File>(
    [
      "0:OPVL1497AZ042.jpg",
      "1:OPVL1497AZ042-P.jpg",
      "2:OPCA2001VM010.jpg",
      "3:IMG_0001.jpg",
      "4:IMG_0002.jpg",
      "5:OPSA3003PR001.jpg",
    ].map((s) => {
      const [id, nome] = s.split(":");
      return [id, arq(nome)] as [string, File];
    }),
  );
  return { plano, arquivos };
}

type Props = Parameters<typeof PreviaFotosPorCor>[0];

function montar(extra: Partial<Props> = {}) {
  const { plano, arquivos } = cenario();
  const props: Props = {
    plano,
    arquivos,
    contagem: { produtos: 12, semRef: 3, semSigla: 5, reprovados: 1 },
    nCoresComSku: 48,
    desmarcados: new Set<string>(),
    onEscolher: vi.fn(),
    onAlternarImportar: vi.fn(),
    ...extra,
  };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(PreviaFotosPorCor, props)));
  return { host, props };
}

const texto = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
/** Cada linha de um grupo "de fora" como [nome do arquivo, texto do motivo] (os dois `<p>` da linha). */
const linhasDoGrupo = (grupo: Element) =>
  Array.from(grupo.querySelectorAll("li")).map((li) =>
    Array.from(li.querySelectorAll("p")).map((p) => p.textContent),
  );
const linhaDe = (h: HTMLElement, id: string) =>
  h.querySelector<HTMLElement>(`[data-linha-a-gravar="${id}"]`);

describe("PreviaFotosPorCor — resumo", () => {
  it('mostra "N vão receber foto" e "M ficam de fora"', () => {
    const { host: h } = montar();
    expect(texto(h)).toContain("2 vão receber foto");
    expect(texto(h)).toContain("4 ficam de fora");
  });

  it("R10: a linha do catálogo usa nCoresComSku (cores com SKU), produtos sem REF e cores sem sigla", () => {
    const { host: h } = montar();
    expect(texto(h)).toContain(
      "Catálogo: 48 cores com SKU · 3 produtos sem REF fora · 5 cores sem sigla fora",
    );
  });

  it('plano vazio: "Nenhuma foto vai ser gravada" (sem o "vão receber foto")', () => {
    const { arquivos } = cenario();
    const { host: h } = montar({
      plano: {
        aGravar: [],
        deFora: [{ arquivoId: "3", nome: "IMG_0001.jpg", motivo: { codigo: "sem_sku" } }],
      },
      arquivos,
    });
    expect(texto(h)).toContain("Nenhuma foto vai ser gravada");
    expect(texto(h)).not.toContain("vão receber foto");
    expect(texto(h)).toContain("1 fica de fora");
    expect(h.querySelectorAll("[data-linha-a-gravar]").length).toBe(0);
  });

  it("sem arquivos de fora, não há bloco 'ficam de fora'", () => {
    const { plano, arquivos } = cenario();
    const { host: h } = montar({ plano: { aGravar: plano.aGravar, deFora: [] }, arquivos });
    expect(texto(h)).not.toContain("ficam de fora");
  });
});

describe("PreviaFotosPorCor — concordância (1 × vários)", () => {
  it("com 1 de cada: 1 vai receber foto, 1 fica de fora, 1 cor com SKU, 1 produto sem REF, 1 cor sem sigla", () => {
    const { plano, arquivos } = cenario();
    const { host: h } = montar({
      plano: { aGravar: [plano.aGravar[1]], deFora: [plano.deFora[2]] },
      arquivos,
      nCoresComSku: 1,
      contagem: { produtos: 1, semRef: 1, semSigla: 1, reprovados: 0 },
    });
    expect(texto(h)).toContain("1 vai receber foto");
    expect(texto(h)).toContain("1 fica de fora");
    expect(texto(h)).toContain(
      "Catálogo: 1 cor com SKU · 1 produto sem REF fora · 1 cor sem sigla fora",
    );
    expect(texto(h)).not.toContain("1 vão");
    expect(texto(h)).not.toContain("1 ficam");
  });

  it("com 0 produtos sem REF e 1.234 cores: plural, com o número no jeito da tela", () => {
    const { host: h } = montar({
      nCoresComSku: 1234,
      contagem: { produtos: 9, semRef: 0, semSigla: 2, reprovados: 0 },
    });
    expect(texto(h)).toContain(
      "Catálogo: 1.234 cores com SKU · 0 produtos sem REF fora · 2 cores sem sigla fora",
    );
  });
});

describe("PreviaFotosPorCor — acessibilidade", () => {
  it("cada caixa e cada seletor tem nome acessível próprio, com o NOME do arquivo", () => {
    const { host: h } = montar();
    const nomes = Array.from(h.querySelectorAll('[role="checkbox"], select')).map((e) =>
      e.getAttribute("aria-label"),
    );
    // na ordem da tela: seletor e caixa da 1ª cor, depois a caixa da 2ª
    expect(nomes).toEqual([
      "Usar outra foto para OPVL1497AZ042.jpg",
      "importar OPVL1497AZ042.jpg",
      "importar OPCA2001VM010.jpg",
    ]);
  });
});

describe("PreviaFotosPorCor — linhas que vão receber foto", () => {
  it("cada linha mostra produto, REF, cor e SKU até a cor (e o nome do arquivo)", () => {
    const { host: h } = montar();
    const a = linhaDe(h, "0")!;
    expect(a).not.toBeNull();
    for (const t of ["Vestido Suelen", "OPVL1497", "Azul", "OPVL1497AZ042", "OPVL1497AZ042.jpg"])
      expect(texto(a)).toContain(t);
    const b = linhaDe(h, "2")!;
    for (const t of [
      "Camisa Lia",
      "OPCA2001",
      "Vermelho - Cereja",
      "OPCA2001VM010",
      "OPCA2001VM010.jpg",
    ])
      expect(texto(b)).toContain(t);
  });

  it('o select "Usar outra foto" lista a vencedora e as alternativas e chama onEscolher(chaveAlvo, id)', () => {
    const { host: h, props } = montar();
    const sel = linhaDe(h, "0")!.querySelector<HTMLSelectElement>(
      'select[aria-label="Usar outra foto para OPVL1497AZ042.jpg"]',
    )!;
    expect(sel).not.toBeNull();
    expect(sel.value).toBe("0");
    expect(Array.from(sel.options).map((o) => o.textContent)).toEqual(
      ["OPVL1497AZ042-P.jpg", "OPVL1497AZ042.jpg"].sort((x, y) =>
        x.localeCompare(y, "pt-BR", { numeric: true, sensitivity: "base" }),
      ),
    );
    act(() => {
      sel.value = "1";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(props.onEscolher).toHaveBeenCalledTimes(1);
    expect(props.onEscolher).toHaveBeenCalledWith("k-azul", "1");
  });

  it("cor sem alternativa não tem o select", () => {
    const { host: h } = montar();
    expect(linhaDe(h, "2")!.querySelector("select")).toBeNull();
  });

  it('a caixa "importar" começa marcada e chama onAlternarImportar(id)', () => {
    const { host: h, props } = montar();
    const caixa = linhaDe(h, "2")!.querySelector<HTMLButtonElement>(
      'button[role="checkbox"][aria-label="importar OPCA2001VM010.jpg"]',
    )!;
    expect(caixa).not.toBeNull();
    expect(caixa.getAttribute("aria-checked")).toBe("true");
    act(() => caixa.click());
    expect(props.onAlternarImportar).toHaveBeenCalledTimes(1);
    expect(props.onAlternarImportar).toHaveBeenCalledWith("2");
  });
});

describe("PreviaFotosPorCor — arquivos que ficam de fora", () => {
  it("um grupo por motivo, e dentro dele uma linha por arquivo com o texto do SEU motivo", () => {
    const { host: h } = montar();
    // sem_sku: 1 grupo com 2 arquivos, cada um com o texto do motivo
    expect(h.querySelectorAll('[data-motivo="sem_sku"]').length).toBe(1);
    const t = textoMotivo({ codigo: "sem_sku" });
    expect(linhasDoGrupo(h.querySelector('[data-motivo="sem_sku"]')!)).toEqual([
      ["IMG_0001.jpg", t],
      ["IMG_0002.jpg", t],
    ]);
    expect(texto(h).split(t).length - 1).toBe(2); // uma vez por arquivo

    // motivos cujo texto muda por produto continuam num grupo só por código
    expect(linhasDoGrupo(h.querySelector('[data-motivo="ja_tinha_foto"]')!)).toEqual([
      ["OPSA3003PR001.jpg", textoMotivo({ codigo: "ja_tinha_foto", item: itemPreto })],
    ]);
    expect(linhasDoGrupo(h.querySelector('[data-motivo="outra_foto_no_lote"]')!)).toEqual([
      [
        "OPVL1497AZ042-P.jpg",
        textoMotivo({
          codigo: "outra_foto_no_lote",
          item: itemAzul,
          vencedor: "OPVL1497AZ042.jpg",
        }),
      ],
    ]);
  });

  it("2 arquivos do mesmo motivo com textos diferentes ficam no MESMO grupo, cada um com o seu texto", () => {
    const { arquivos } = cenario();
    const outroPreto = item({
      skuCor: "OPSA3003BR002",
      modeloId: "m4",
      familiaId: "m4",
      nome: "Calça Rio",
      ref: "OPSA3003",
      corNome: "Branco",
    });
    const { host: h } = montar({
      plano: {
        aGravar: [],
        deFora: [
          { arquivoId: "5", nome: "A.jpg", motivo: { codigo: "ja_tinha_foto", item: itemPreto } },
          { arquivoId: "6", nome: "B.jpg", motivo: { codigo: "ja_tinha_foto", item: outroPreto } },
        ],
      },
      arquivos,
    });
    expect(h.querySelectorAll('[data-motivo="ja_tinha_foto"]').length).toBe(1);
    expect(linhasDoGrupo(h.querySelector('[data-motivo="ja_tinha_foto"]')!)).toEqual([
      ["A.jpg", textoMotivo({ codigo: "ja_tinha_foto", item: itemPreto })],
      ["B.jpg", textoMotivo({ codigo: "ja_tinha_foto", item: outroPreto })],
    ]);
  });

  it("os grupos seguem a ordem do plano (já ordenado por código do motivo)", () => {
    const { host: h } = montar();
    const ordem = Array.from(h.querySelectorAll<HTMLElement>("[data-motivo]")).map((e) =>
      e.getAttribute("data-motivo"),
    );
    expect(ordem).toEqual(["outra_foto_no_lote", "ja_tinha_foto", "sem_sku"]);
  });

  it("só quem foi desmarcado tem a caixa (R15), desmarcada, e marcar de novo chama onAlternarImportar(id)", () => {
    const { arquivos } = cenario();
    const { host: h, props } = montar({
      plano: {
        aGravar: [
          linha({
            arquivoId: "2",
            nome: "OPCA2001VM010.jpg",
            item: itemVermelho,
            chaveAlvo: "k-vm",
          }),
        ],
        deFora: [
          {
            arquivoId: "0",
            nome: "OPVL1497AZ042.jpg",
            motivo: { codigo: "desmarcada", item: itemAzul },
          },
          { arquivoId: "3", nome: "IMG_0001.jpg", motivo: { codigo: "sem_sku" } },
        ],
      },
      arquivos,
      desmarcados: new Set(["0"]),
    });
    const grupo = h.querySelector<HTMLElement>('[data-motivo="desmarcada"]')!;
    expect(texto(grupo)).toContain(textoMotivo({ codigo: "desmarcada", item: itemAzul }));
    // a linha desmarcada diz de qual produto e cor é (o texto do motivo não diz)
    expect(texto(grupo)).toContain("OPVL1497AZ042.jpg");
    expect(texto(grupo)).toContain("Vestido Suelen");
    expect(texto(grupo)).toContain("Azul");
    expect(texto(grupo)).toContain(textoDesmarcadaDe(itemAzul));
    const caixa = grupo.querySelector<HTMLButtonElement>(
      'button[role="checkbox"][aria-label="importar OPVL1497AZ042.jpg"]',
    )!;
    expect(caixa).not.toBeNull();
    expect(caixa.getAttribute("aria-checked")).toBe("false");
    act(() => caixa.click());
    expect(props.onAlternarImportar).toHaveBeenCalledTimes(1);
    expect(props.onAlternarImportar).toHaveBeenCalledWith("0");
    // os outros motivos não têm caixa
    expect(h.querySelector('[data-motivo="sem_sku"] button[role="checkbox"]')).toBeNull();
    // a linha que vai receber segue marcada
    expect(
      linhaDe(h, "2")!.querySelector('button[role="checkbox"]')!.getAttribute("aria-checked"),
    ).toBe("true");
  });
});

describe("PreviaFotosPorCor — miniaturas", () => {
  it("só as linhas casadas têm miniatura: img lazy/async de 56 px (h-14 w-14), feita do File", () => {
    const { host: h } = montar();
    const imgs = h.querySelectorAll<HTMLImageElement>("img");
    expect(imgs.length).toBe(2);
    for (const img of Array.from(imgs)) {
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("decoding")).toBe("async");
      expect(img.className).toContain("h-14");
      expect(img.className).toContain("w-14");
    }
    expect(linhaDe(h, "0")!.querySelector("img")!.getAttribute("src")).toBe(
      "blob:fake/OPVL1497AZ042.jpg",
    );
    expect(h.querySelector('[data-motivo="sem_sku"] img')).toBeNull();
    expect(criarUrl).toHaveBeenCalledTimes(2);
  });

  it("revoga as URLs ao desmontar", () => {
    montar();
    expect(revogarUrl).not.toHaveBeenCalled();
    act(() => root!.unmount());
    root = null;
    expect(revogarUrl.mock.calls.map((c) => c[0]).sort()).toEqual([
      "blob:fake/OPCA2001VM010.jpg",
      "blob:fake/OPVL1497AZ042.jpg",
    ]);
  });

  it("trocar a foto escolhida revoga a URL da antiga e cria a da nova", () => {
    const { plano, arquivos } = cenario();
    const { props } = montar({ plano, arquivos });
    const trocado: PlanoFotos = {
      aGravar: [
        {
          ...plano.aGravar[0],
          arquivoId: "1",
          nome: "OPVL1497AZ042-P.jpg",
          alternativas: [{ arquivoId: "0", nome: "OPVL1497AZ042.jpg" }],
        },
        plano.aGravar[1],
      ],
      deFora: plano.deFora,
    };
    act(() => root!.render(createElement(PreviaFotosPorCor, { ...props, plano: trocado })));
    expect(revogarUrl).toHaveBeenCalledTimes(1);
    expect(revogarUrl).toHaveBeenCalledWith("blob:fake/OPVL1497AZ042.jpg");
    expect(criarUrl).toHaveBeenCalledTimes(3);
    expect(linhaDe(host!, "1")!.querySelector("img")!.getAttribute("src")).toBe(
      "blob:fake/OPVL1497AZ042-P.jpg",
    );
  });
});
