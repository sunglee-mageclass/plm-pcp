// Importar fotos por cor — arrastar e soltar: `arquivosDoDrop` (arquivos soltos, pastas, lixo de sistema, limite, falhas de
// leitura, fallback sem a API de pastas e captura SÍNCRONA das entradas) e `ehLixoDeSistema`. Sem navegador: o `DataTransfer`
// e as entradas do sistema de arquivos (`FileSystemEntry`) são falsos (objetos com `isFile/isDirectory/file()/createReader()`).
import { describe, expect, it, vi } from "vitest";
import { arquivosDoDrop, ehLixoDeSistema } from "@/lib/import/fotos-cor/soltar";
import { LIMITES } from "@/lib/import/fotos-cor/plano";

// ── fakes ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
type Cb<T> = (v: T) => void;
type Filho = EntradaFalsa;
interface EntradaFalsa {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (ok: Cb<File>, erro: Cb<unknown>) => void;
  createReader?: () => { readEntries: (ok: Cb<Filho[]>, erro: Cb<unknown>) => void };
}

const novoArquivo = (nome: string) => new File(["x"], nome, { type: "image/jpeg" });

/** Entrada de arquivo: `file()` devolve o `File` (ou chama o callback de erro, ou lança, conforme `modo`). */
function entradaArquivo(nome: string, modo: "ok" | "erro" | "lanca" = "ok") {
  const file = vi.fn((ok: Cb<File>, erro: Cb<unknown>) => {
    if (modo === "lanca") throw new Error("file() lançou");
    if (modo === "erro") erro(new Error("file() falhou"));
    else ok(novoArquivo(nome));
  });
  return { isFile: true, isDirectory: false, name: nome, file } satisfies EntradaFalsa;
}

/**
 * Entrada de pasta. O leitor devolve os filhos em lotes de `tamanhoLote` e depois `[]` (como o navegador: ~100 por vez e um
 * lote vazio no fim). `leituras` conta as chamadas a `readEntries` de TODOS os leitores desta pasta.
 */
function entradaPasta(
  nome: string,
  filhos: Filho[],
  { tamanhoLote = 100, falhaNoLote }: { tamanhoLote?: number; falhaNoLote?: number } = {},
) {
  const leituras = { n: 0 };
  const entrada: EntradaFalsa & { leituras: { n: number } } = {
    isFile: false,
    isDirectory: true,
    name: nome,
    leituras,
    createReader: () => {
      let proximo = 0;
      return {
        readEntries: (ok, erro) => {
          leituras.n += 1;
          if (falhaNoLote !== undefined && leituras.n === falhaNoLote) {
            erro(new Error("readEntries falhou"));
            return;
          }
          const lote = filhos.slice(proximo, proximo + tamanhoLote);
          proximo += tamanhoLote;
          ok(lote);
        },
      };
    },
  };
  return entrada;
}

interface ItemFalso {
  kind: string;
  webkitGetAsEntry?: () => EntradaFalsa | null;
  getAsFile?: () => File | null;
}
const itemEntrada = (e: EntradaFalsa): ItemFalso => ({
  kind: "file",
  webkitGetAsEntry: () => e,
  getAsFile: () => null,
});

/** `DataTransfer` falso: só `items` e `files` (o que `arquivosDoDrop` lê). */
const dt = (itens: ItemFalso[] | undefined, arquivos: File[] = []) =>
  ({ items: itens, files: arquivos }) as unknown as Pick<DataTransfer, "items" | "files">;

const nomes = (r: { arquivos: File[] }) => r.arquivos.map((f) => f.name);

// ── ehLixoDeSistema ──────────────────────────────────────────────────────────────────────────────────────────────────────
describe("ehLixoDeSistema", () => {
  it.each([".DS_Store", "._IMG_1.jpg", "._x", ".gitignore", "Thumbs.db", "thumbs.db", "THUMBS.DB"])(
    "%s é lixo de sistema",
    (nome) => expect(ehLixoDeSistema(nome)).toBe(true),
  );
  it.each(["desktop.ini", "Desktop.ini", "DESKTOP.INI"])("%s é lixo de sistema", (nome) =>
    expect(ehLixoDeSistema(nome)).toBe(true),
  );
  it.each([
    "OP1497AZ.jpg",
    "IMG_9.jpg",
    "foto.final.jpg",
    "Thumbs.db.jpg",
    "meu-desktop.ini",
    "OP1497AZ ._x.jpg",
    "",
  ])("%s NÃO é lixo (só o nome exato conta; o resto o plano explica)", (nome) =>
    expect(ehLixoDeSistema(nome)).toBe(false),
  );
});

// ── arquivosDoDrop ───────────────────────────────────────────────────────────────────────────────────────────────────────
describe("arquivosDoDrop — arquivos soltos e pastas", () => {
  it("arquivos soltos: vêm na ordem em que foram soltos", async () => {
    const r = await arquivosDoDrop(
      dt([
        itemEntrada(entradaArquivo("b.jpg")),
        itemEntrada(entradaArquivo("a.jpg")),
        itemEntrada(entradaArquivo("c.png")),
      ]),
    );
    expect(nomes(r)).toEqual(["b.jpg", "a.jpg", "c.png"]);
    expect(r.excedeu).toBe(false);
  });

  it("não filtra por tipo: PDF e texto também entram (a prévia explica o que não é imagem)", async () => {
    const r = await arquivosDoDrop(
      dt([itemEntrada(entradaArquivo("lista.pdf")), itemEntrada(entradaArquivo("notas.txt"))]),
    );
    expect(nomes(r)).toEqual(["lista.pdf", "notas.txt"]);
  });

  it("pasta com subpasta: junta só os ARQUIVOS de todas as subpastas, com o nome do arquivo (sem caminho)", async () => {
    const sub = entradaPasta("colecao", [
      entradaArquivo("OP1497AZ-P.jpg"),
      entradaPasta("fundo", [entradaArquivo("OP1497PT.jpg")]),
    ]);
    const raiz = entradaPasta("fotos", [
      entradaArquivo("OP1497AZ.jpg"),
      sub,
      entradaArquivo("IMG_9.jpg"),
    ]);
    const r = await arquivosDoDrop(dt([itemEntrada(raiz)]));
    expect(nomes(r)).toEqual(["OP1497AZ.jpg", "OP1497AZ-P.jpg", "OP1497PT.jpg", "IMG_9.jpg"]);
    expect(r.arquivos.every((f) => !f.name.includes("/"))).toBe(true);
    expect(r.excedeu).toBe(false);
  });

  it("pasta e arquivo solto no mesmo arrasto: os dois entram", async () => {
    const r = await arquivosDoDrop(
      dt([
        itemEntrada(entradaPasta("a", [entradaArquivo("1.jpg")])),
        itemEntrada(entradaArquivo("2.jpg")),
      ]),
    );
    expect(nomes(r)).toEqual(["1.jpg", "2.jpg"]);
  });

  it("readEntries em 3 chamadas (2 lotes cheios e o lote vazio do fim): lê tudo e para no vazio", async () => {
    const filhos = ["1", "2", "3", "4"].map((n) => entradaArquivo(`${n}.jpg`));
    const pasta = entradaPasta("p", filhos, { tamanhoLote: 2 });
    const r = await arquivosDoDrop(dt([itemEntrada(pasta)]));
    expect(nomes(r)).toEqual(["1.jpg", "2.jpg", "3.jpg", "4.jpg"]);
    expect(pasta.leituras.n).toBe(3); // [1,2] [3,4] []
  });

  it("pasta vazia: nada entra e não há erro", async () => {
    const r = await arquivosDoDrop(dt([itemEntrada(entradaPasta("vazia", []))]));
    expect(r).toEqual({ arquivos: [], excedeu: false });
  });
});

describe("arquivosDoDrop — lixo de sistema", () => {
  it("ignora .DS_Store, ._x.jpg, Thumbs.db e desktop.ini (solto ou dentro de pasta) sem nem chamar file()", async () => {
    const lixo = [".DS_Store", "._OP1497AZ.jpg", "Thumbs.db", "desktop.ini"].map((n) =>
      entradaArquivo(n),
    );
    const pasta = entradaPasta("fotos", [entradaArquivo("OP1497AZ.jpg"), ...lixo]);
    const solto = entradaArquivo(".DS_Store");
    const r = await arquivosDoDrop(dt([itemEntrada(pasta), itemEntrada(solto)]));
    expect(nomes(r)).toEqual(["OP1497AZ.jpg"]);
    for (const l of [...lixo, solto]) expect(l.file).not.toHaveBeenCalled();
  });

  it("pasta oculta (nome começando com ponto) não é varrida", async () => {
    const oculta = entradaPasta(".Trashes", [entradaArquivo("501.jpg")]);
    const pasta = entradaPasta("fotos", [oculta, entradaArquivo("OP1497AZ.jpg")]);
    const r = await arquivosDoDrop(dt([itemEntrada(pasta)]));
    expect(nomes(r)).toEqual(["OP1497AZ.jpg"]);
    expect(oculta.leituras.n).toBe(0);
  });

  it("o lixo não conta para o limite", async () => {
    const pasta = entradaPasta("fotos", [
      entradaArquivo(".DS_Store"),
      entradaArquivo("1.jpg"),
      entradaArquivo("Thumbs.db"),
      entradaArquivo("2.jpg"),
    ]);
    const r = await arquivosDoDrop(dt([itemEntrada(pasta)]), { maximo: 2 });
    expect(nomes(r)).toEqual(["1.jpg", "2.jpg"]);
    expect(r.excedeu).toBe(false);
  });
});

describe("arquivosDoDrop — limite", () => {
  it("o limite padrão é o do lote (LIMITES.maxArquivos)", async () => {
    const filhos = Array.from({ length: LIMITES.maxArquivos }, (_, i) =>
      entradaArquivo(`${i}.jpg`),
    );
    const ok = await arquivosDoDrop(dt([itemEntrada(entradaPasta("p", filhos))]));
    expect(ok.arquivos).toHaveLength(LIMITES.maxArquivos);
    expect(ok.excedeu).toBe(false);
    const filhosMais = [...filhos, entradaArquivo("a-mais.jpg")];
    const passou = await arquivosDoDrop(dt([itemEntrada(entradaPasta("p", filhosMais))]));
    expect(passou.excedeu).toBe(true);
  });

  it("exatamente `maximo` arquivos: não excedeu; `maximo + 1`: excedeu", async () => {
    const tres = ["1", "2", "3"].map((n) => entradaArquivo(`${n}.jpg`));
    const exato = await arquivosDoDrop(dt([itemEntrada(entradaPasta("p", tres))]), { maximo: 3 });
    expect(exato.excedeu).toBe(false);
    expect(exato.arquivos).toHaveLength(3);
    const quatro = [...tres, entradaArquivo("4.jpg")];
    const mais = await arquivosDoDrop(dt([itemEntrada(entradaPasta("p", quatro))]), { maximo: 3 });
    expect(mais.excedeu).toBe(true);
  });

  it("maximo 3 com 10 arquivos: excedeu e NÃO lê além do necessário (no máximo maximo + 1 chamadas a file())", async () => {
    const filhos = Array.from({ length: 10 }, (_, i) => entradaArquivo(`${i}.jpg`));
    const r = await arquivosDoDrop(dt([itemEntrada(entradaPasta("p", filhos))]), { maximo: 3 });
    expect(r.excedeu).toBe(true);
    const lidos = filhos.reduce((n, f) => n + f.file.mock.calls.length, 0);
    expect(lidos).toBeLessThanOrEqual(4);
  });

  it("parar também interrompe os lotes seguintes da pasta (não varre uma pasta gigante)", async () => {
    const filhos = Array.from({ length: 10 }, (_, i) => entradaArquivo(`${i}.jpg`));
    const pasta = entradaPasta("p", filhos, { tamanhoLote: 2 });
    const r = await arquivosDoDrop(dt([itemEntrada(pasta)]), { maximo: 3 });
    expect(r.excedeu).toBe(true);
    expect(pasta.leituras.n).toBe(2); // [0,1] [2,3] → já passou de 3: os outros 3 lotes nem são pedidos
  });

  it("parar vale entre os itens do arrasto: o item seguinte não é lido", async () => {
    const primeira = entradaPasta(
      "a",
      ["1", "2", "3", "4"].map((n) => entradaArquivo(`${n}.jpg`)),
    );
    const outra = entradaArquivo("5.jpg");
    const r = await arquivosDoDrop(dt([itemEntrada(primeira), itemEntrada(outra)]), { maximo: 3 });
    expect(r.excedeu).toBe(true);
    expect(outra.file).not.toHaveBeenCalled();
  });
});

describe("arquivosDoDrop — nunca lança", () => {
  it("webkitGetAsEntry que lança: ignora esse item e segue com os outros", async () => {
    const quebrado: ItemFalso = {
      kind: "file",
      webkitGetAsEntry: () => {
        throw new Error("boom");
      },
      getAsFile: () => null,
    };
    const r = await arquivosDoDrop(dt([quebrado, itemEntrada(entradaArquivo("ok.jpg"))]));
    expect(nomes(r)).toEqual(["ok.jpg"]);
  });

  it.each(["erro", "lanca"] as const)("file() que %s: ignora só esse arquivo", async (modo) => {
    const pasta = entradaPasta("p", [
      entradaArquivo("1.jpg"),
      entradaArquivo("ruim.jpg", modo),
      entradaArquivo("3.jpg"),
    ]);
    const r = await arquivosDoDrop(dt([itemEntrada(pasta)]));
    expect(nomes(r)).toEqual(["1.jpg", "3.jpg"]);
  });

  it("createReader que lança: ignora essa pasta e segue com as outras", async () => {
    const quebrada: EntradaFalsa = {
      isFile: false,
      isDirectory: true,
      name: "quebrada",
      createReader: () => {
        throw new Error("sem leitor");
      },
    };
    const r = await arquivosDoDrop(
      dt([itemEntrada(quebrada), itemEntrada(entradaArquivo("ok.jpg"))]),
    );
    expect(nomes(r)).toEqual(["ok.jpg"]);
  });

  it("readEntries que falha no meio: guarda o que já tinha lido daquela pasta e as demais pastas seguem", async () => {
    const pasta = entradaPasta(
      "p",
      ["1", "2", "3", "4"].map((n) => entradaArquivo(`${n}.jpg`)),
      { tamanhoLote: 2, falhaNoLote: 2 },
    );
    const outra = entradaPasta("q", [entradaArquivo("9.jpg")]);
    const r = await arquivosDoDrop(dt([itemEntrada(pasta), itemEntrada(outra)]));
    expect(nomes(r)).toEqual(["1.jpg", "2.jpg", "9.jpg"]);
  });

  it("nada sobrou (tudo falhou): devolve lista vazia, sem lançar", async () => {
    const r = await arquivosDoDrop(
      dt([
        itemEntrada(entradaArquivo("a.jpg", "erro")),
        itemEntrada(entradaArquivo("b.jpg", "lanca")),
      ]),
    );
    expect(r).toEqual({ arquivos: [], excedeu: false });
  });

  it("DataTransfer sem nada (nem items nem files): lista vazia", async () => {
    const r = await arquivosDoDrop({} as unknown as Pick<DataTransfer, "items" | "files">);
    expect(r).toEqual({ arquivos: [], excedeu: false });
  });
});

describe("arquivosDoDrop — navegador sem a API de pastas (fallback para dt.files)", () => {
  it("itens sem webkitGetAsEntry: usa getAsFile() de cada um", async () => {
    const a = novoArquivo("a.jpg");
    const b = novoArquivo("b.jpg");
    const itens: ItemFalso[] = [
      { kind: "file", getAsFile: () => a },
      { kind: "file", getAsFile: () => b },
    ];
    const r = await arquivosDoDrop(dt(itens));
    expect(r.arquivos).toEqual([a, b]);
  });

  it("webkitGetAsEntry devolve null: cai para getAsFile() desse item", async () => {
    const a = novoArquivo("a.jpg");
    const r = await arquivosDoDrop(
      dt([{ kind: "file", webkitGetAsEntry: () => null, getAsFile: () => a }]),
    );
    expect(r.arquivos).toEqual([a]);
  });

  it("sem items (undefined): usa dt.files", async () => {
    const a = novoArquivo("a.jpg");
    const b = novoArquivo("b.jpg");
    const r = await arquivosDoDrop(dt(undefined, [a, b]));
    expect(r.arquivos).toEqual([a, b]);
    expect(r.excedeu).toBe(false);
  });

  it("items vazio mas dt.files com arquivos: usa dt.files", async () => {
    const a = novoArquivo("a.jpg");
    const r = await arquivosDoDrop(dt([], [a]));
    expect(r.arquivos).toEqual([a]);
  });

  it("itens que não são arquivo (texto, link) são ignorados", async () => {
    const r = await arquivosDoDrop(
      dt([{ kind: "string", getAsFile: () => null }, itemEntrada(entradaArquivo("ok.jpg"))]),
    );
    expect(nomes(r)).toEqual(["ok.jpg"]);
  });

  it("o lixo também é ignorado no fallback, e o limite vale para dt.files", async () => {
    const lixo = novoArquivo(".DS_Store");
    const quatro = ["1", "2", "3", "4"].map((n) => novoArquivo(`${n}.jpg`));
    const r = await arquivosDoDrop(dt(undefined, [lixo, ...quatro]), { maximo: 3 });
    expect(r.excedeu).toBe(true);
    expect(r.arquivos.some((f) => f.name === ".DS_Store")).toBe(false);
  });

  it("PASTA solta sem a API de entradas: o navegador entrega um File de 0 bytes e type vazio, e ele sai como veio (quem o recusa é o plano: nao_imagem)", async () => {
    // É o que `dt.files` traz no lugar de uma pasta (documenta o comportamento; a classificação é conferida em fotos-cor-plano.test.ts).
    const pasta = new File([], "Fotos verao");
    expect(pasta.size).toBe(0);
    expect(pasta.type).toBe("");

    const porFiles = await arquivosDoDrop(dt(undefined, [pasta]));
    expect(porFiles.excedeu).toBe(false);
    expect(porFiles.arquivos).toHaveLength(1);
    expect(porFiles.arquivos[0]).toBe(pasta); // a mesma instância, sem filtrar nem trocar

    // o mesmo vale quando o item existe mas não tem `webkitGetAsEntry`: `getAsFile()` devolve o File de 0 bytes
    const porItem = await arquivosDoDrop(dt([{ kind: "file", getAsFile: () => pasta }]));
    expect(porItem.excedeu).toBe(false);
    expect(porItem.arquivos).toHaveLength(1);
    expect(porItem.arquivos[0]).toBe(pasta);
  });
});

describe("arquivosDoDrop — captura SÍNCRONA (a lista do arrasto some depois do primeiro await)", () => {
  /** Uma lista que, como a do navegador, fica VAZIA assim que o evento termina (aqui: depois de um microtask). */
  function listaQueSome<T>(valores: T[]) {
    let viva = true;
    queueMicrotask(() => {
      viva = false;
    });
    const lista: Record<number | string, unknown> = {};
    Object.defineProperty(lista, "length", { get: () => (viva ? valores.length : 0) });
    valores.forEach((v, i) =>
      Object.defineProperty(lista, i, { get: () => (viva ? v : undefined) }),
    );
    return lista;
  }

  it("webkitGetAsEntry é chamado antes de a função devolver o controle (nada é lido depois do 1º await)", async () => {
    const ordem: string[] = [];
    const pasta = entradaPasta("p", [entradaArquivo("OP1497AZ.jpg")]);
    const itens: ItemFalso[] = [
      {
        kind: "file",
        webkitGetAsEntry: () => {
          ordem.push("entrada capturada");
          return pasta;
        },
        getAsFile: () => null,
      },
    ];
    const promessa = arquivosDoDrop({
      items: listaQueSome(itens),
      files: [],
    } as unknown as Pick<DataTransfer, "items" | "files">);
    ordem.push("arquivosDoDrop devolveu o controle");
    const r = await promessa;
    expect(ordem).toEqual(["entrada capturada", "arquivosDoDrop devolveu o controle"]);
    expect(nomes(r)).toEqual(["OP1497AZ.jpg"]);
  });

  it("items que ficam vazios depois de um microtask: as entradas já capturadas ainda são lidas", async () => {
    const pasta = entradaPasta("p", [entradaArquivo("1.jpg"), entradaArquivo("2.jpg")]);
    const solto = entradaArquivo("3.jpg");
    const r = await arquivosDoDrop({
      items: listaQueSome([itemEntrada(pasta), itemEntrada(solto)]),
      files: [],
    } as unknown as Pick<DataTransfer, "items" | "files">);
    expect(nomes(r)).toEqual(["1.jpg", "2.jpg", "3.jpg"]);
  });

  it("no fallback, dt.files também é copiado antes do 1º await (a FileList esvazia igual)", async () => {
    const a = novoArquivo("a.jpg");
    const r = await arquivosDoDrop({
      items: undefined,
      files: listaQueSome([a]),
    } as unknown as Pick<DataTransfer, "items" | "files">);
    expect(r.arquivos).toEqual([a]);
  });
});
