// Arrastar e soltar do Importar fotos por cor: transforma o que o usuário soltou na tela (arquivos soltos e/ou PASTAS) na
// lista plana de arquivos que o modo recebe, exatamente como se tivessem sido escolhidos pelo seletor de arquivos.
//
// Sem tela e sem estado: só lê o `DataTransfer` do evento `drop`. Duas armadilhas do navegador moldam o código:
//   1. A lista do arrasto (`items`, e também `files`) fica VAZIA assim que o evento termina, isto é, depois do primeiro
//      `await`. Por isso tudo o que se precisa dela (as entradas de pasta e os arquivos soltos) é capturado de forma
//      SÍNCRONA, no começo de `arquivosDoDrop`, antes de qualquer `await`.
//   2. Pasta só se lê pela API de entradas (`webkitGetAsEntry`): `readEntries` devolve os filhos em lotes (uns 100 por vez) e
//      só se sabe que acabou quando vem um lote vazio. Navegador sem essa API cai para `dt.files` (só arquivos soltos).
//
// Nunca lança: erro de leitura de uma entrada = essa entrada é ignorada (de uma pasta, guarda-se o que já foi lido dela).
// Não filtra por tipo de imagem (a prévia já explica o que não é imagem); só descarta lixo de sistema (`ehLixoDeSistema`).
// A leitura é SEQUENCIAL e para assim que passa do limite: o lote é recusado inteiro mesmo, então não se varre uma pasta enorme.
import { LIMITES } from "./plano";

/** O que a leitura precisa de uma entrada do sistema de arquivos (`FileSystemEntry`), só os campos usados. */
interface Entrada {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (ok: (f: File) => void, erro: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (ok: (filhos: Entrada[]) => void, erro: (e: unknown) => void) => void;
  };
}

/** O que foi capturado do arrasto: uma entrada (arquivo ou pasta) ou um arquivo já entregue pelo navegador. */
type Captura = { entrada: Entrada } | { arquivo: File };

/** Lixo que sistemas operacionais criam sozinhos nas pastas (comparação sem maiúsculas/minúsculas). */
const NOMES_DE_LIXO: ReadonlySet<string> = new Set(["thumbs.db", "desktop.ini"]);

/**
 * É lixo de sistema? Nome começando com ponto (`.DS_Store`, `._IMG.jpg`, `.Trashes`…), `Thumbs.db` ou `desktop.ini`.
 * Só o nome inteiro conta: `Thumbs.db.jpg` ou `foto.final.jpg` não são lixo (o plano explica o que não casar).
 */
export function ehLixoDeSistema(nome: string): boolean {
  return nome.startsWith(".") || NOMES_DE_LIXO.has(nome.toLowerCase());
}

/**
 * Copia do `DataTransfer` o que a leitura vai precisar. SÍNCRONO de propósito: roda antes de qualquer `await`, enquanto a
 * lista do arrasto ainda está viva. Cada item que é arquivo vira a entrada dele (`webkitGetAsEntry`, que também cobre pasta)
 * ou, sem a API (ou sem entrada), o arquivo (`getAsFile`). Se nada foi capturado, cai para `dt.files`.
 */
function capturar(dt: Pick<DataTransfer, "items" | "files">): Captura[] {
  const capturas: Captura[] = [];
  try {
    const itens = dt.items;
    const total = itens?.length ?? 0;
    for (let i = 0; i < total; i += 1) {
      try {
        const item = itens[i];
        if (!item || item.kind !== "file") continue;
        const entrada =
          typeof item.webkitGetAsEntry === "function"
            ? (item.webkitGetAsEntry() as unknown as Entrada | null)
            : null;
        if (entrada) {
          capturas.push({ entrada });
          continue;
        }
        const arquivo = item.getAsFile();
        if (arquivo) capturas.push({ arquivo });
      } catch {
        // um item que não se deixa ler é ignorado; os outros seguem
      }
    }
  } catch {
    // a própria lista não se deixou ler: cai para `files`
  }
  if (capturas.length === 0) {
    try {
      for (const arquivo of Array.from(dt.files ?? [])) capturas.push({ arquivo });
    } catch {
      // sem arquivos legíveis: nada a capturar
    }
  }
  return capturas;
}

/** O `File` de uma entrada de arquivo (`null` se a leitura falhou). */
const lerArquivo = (entrada: Entrada): Promise<File | null> =>
  new Promise((resolver) => {
    try {
      if (typeof entrada.file !== "function") return resolver(null);
      entrada.file(resolver, () => resolver(null));
    } catch {
      resolver(null);
    }
  });

/** Um lote de filhos de uma pasta (`[]` quando acabou ou quando a leitura falhou). */
const lerLote = (leitor: {
  readEntries: (ok: (filhos: Entrada[]) => void, erro: (e: unknown) => void) => void;
}): Promise<Entrada[]> =>
  new Promise((resolver) => {
    try {
      leitor.readEntries(
        (filhos) => resolver(Array.from(filhos ?? [])),
        () => resolver([]),
      );
    } catch {
      resolver([]);
    }
  });

/**
 * Junta em `acumulado` os arquivos de uma entrada (e, se for pasta, de tudo o que ela tem dentro). Para assim que `passou()`
 * (limite ultrapassado). Nunca lança.
 */
async function coletar(entrada: Entrada, acumulado: File[], passou: () => boolean): Promise<void> {
  try {
    if (passou() || ehLixoDeSistema(entrada.name)) return;
    if (entrada.isFile) {
      const arquivo = await lerArquivo(entrada);
      if (arquivo) acumulado.push(arquivo);
      return;
    }
    if (!entrada.isDirectory || typeof entrada.createReader !== "function") return;
    const leitor = entrada.createReader();
    // Um leitor só por pasta, chamado de novo até vir um lote vazio.
    for (;;) {
      if (passou()) return;
      const lote = await lerLote(leitor);
      if (lote.length === 0) return;
      for (const filho of lote) {
        if (passou()) return;
        await coletar(filho, acumulado, passou);
      }
    }
  } catch {
    // erro de leitura desta entrada: ignora-a e segue
  }
}

/**
 * Os arquivos que o usuário soltou, em ordem, com as pastas já abertas (todas as subpastas; `File.name` é só o nome do
 * arquivo, que é o que o casamento usa). `excedeu`: passou de `maximo` arquivos (padrão `LIMITES.maxArquivos`); a leitura
 * para ao colher o `maximo + 1`-ésimo e `arquivos` fica incompleto, então quem recebe o resultado deve recusar o lote.
 */
export async function arquivosDoDrop(
  dt: Pick<DataTransfer, "items" | "files">,
  opcoes?: { maximo?: number },
): Promise<{ arquivos: File[]; excedeu: boolean }> {
  const maximo = opcoes?.maximo ?? LIMITES.maxArquivos;
  const capturas = capturar(dt); // SÍNCRONO: nada aqui antes do primeiro `await`
  const arquivos: File[] = [];
  const passou = () => arquivos.length > maximo;
  for (const captura of capturas) {
    if (passou()) break;
    if ("arquivo" in captura) {
      if (!ehLixoDeSistema(captura.arquivo.name)) arquivos.push(captura.arquivo);
    } else {
      await coletar(captura.entrada, arquivos, passou);
    }
  }
  return { arquivos, excedeu: passou() };
}
