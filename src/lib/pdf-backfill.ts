import { caminhoImagemIrma, ehPdfPath } from "@/lib/pdf-para-imagem";

// Backfill ÚNICO das imagens-irmãs de PDFs já anexados (Frente A — PDF→imagem nos imprimíveis).
// Lógica pura/injetável: a página admin (`/admin/manutencao-pdf`) só injeta o Supabase e o conversor
// (a conversão exige DOM → roda no navegador). A irmã é achada por CONVENÇÃO DE NOME
// (`caminhoImagemIrma`): nada é gravado nas colunas do banco.

/** Devolve só os paths PDF cuja imagem-irmã NÃO está em `irmasExistentes` (não-PDF é ignorado). */
export function pdfsSemIrma(paths: string[], irmasExistentes: Set<string>): string[] {
  return paths.filter((p) => ehPdfPath(p) && !irmasExistentes.has(caminhoImagemIrma(p)));
}

/** Junta várias colunas `string[]|null` e devolve os paths PDF, sem vazio nem repetido (ordem de chegada). */
export function coletarPdfs(listas: Array<string[] | null | undefined>): string[] {
  const vistos = new Set<string>();
  for (const l of listas) {
    for (const p of l ?? []) {
      if (typeof p === "string" && p && ehPdfPath(p)) vistos.add(p);
    }
  }
  return [...vistos];
}

/** Pasta (prefixo) do arquivo no bucket, sem a query string. `a.pdf` → "". */
export function dirDoPath(path: string): string {
  const limpo = path.split("?")[0];
  const i = limpo.lastIndexOf("/");
  return i < 0 ? "" : limpo.slice(0, i);
}

/** Lista os NOMES de uma pasta do bucket (uma página). */
export type ListarPasta = (bucket: string, dir: string, offset: number, limite: number) => Promise<string[]>;

const BLOCO_LISTA = 1000;

/**
 * Descobre as irmãs que JÁ existem, com 1 `list` por pasta distinta (paginado) — nunca varre o bucket
 * inteiro. Devolve o Set de paths completos (`dir/nome`). Pasta que falha ao listar vai para `onErroPasta`
 * e fica FORA do Set (quem chama decide; o backfill marca os PDFs dela como falha, nunca "converte às cegas").
 */
export async function listarIrmasExistentes(
  bucket: string,
  pdfPaths: string[],
  listar: ListarPasta,
  tamanho: number = BLOCO_LISTA,
  onErroPasta?: (dir: string, erro: unknown) => void,
): Promise<Set<string>> {
  const existentes = new Set<string>();
  const pastas = new Set(pdfPaths.map(dirDoPath));
  for (const dir of pastas) {
    try {
      for (let offset = 0; ; offset += tamanho) {
        const nomes = await listar(bucket, dir, offset, tamanho);
        for (const n of nomes) existentes.add(dir ? `${dir}/${n}` : n);
        if (nomes.length < tamanho) break;
      }
    } catch (e) {
      onErroPasta?.(dir, e);
    }
  }
  return existentes;
}

export type AlvoBackfill = { bucket: string; path: string };
export type FalhaBackfill = { bucket: string; path: string; motivo: string };
export type ProgressoBackfill = {
  total: number;
  processados: number;
  feitos: number;
  jaTinham: number;
  falhas: number;
};
export type ResultadoBackfill = {
  total: number;
  feitos: number;
  jaTinham: number;
  falhas: FalhaBackfill[];
};

export type DepsBackfill = {
  listar: ListarPasta;
  baixar: (bucket: string, path: string) => Promise<Blob>;
  converter: (pdf: Blob) => Promise<File | null>;
  subir: (bucket: string, irmaPath: string, jpg: File) => Promise<void>;
};

const motivoDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Para cada PDF SEM irmã: baixa → converte → sobe a irmã (upsert). IDEMPOTENTE: a 2ª execução só enxerga
 * irmãs já existentes (0 conversões) e, mesmo com a listagem defasada, o `upsert` regrava o MESMO caminho —
 * nunca duplica. TOLERANTE: um PDF que falha (download/conversão/upload) vira item de `falhas` e o laço segue.
 * Sequencial de propósito (pdf.js é pesado; não estourar memória do navegador).
 */
export async function rodarBackfill(
  alvos: AlvoBackfill[],
  deps: DepsBackfill,
  onProgresso?: (p: ProgressoBackfill) => void,
): Promise<ResultadoBackfill> {
  const unicos = new Map<string, AlvoBackfill>();
  for (const a of alvos) if (ehPdfPath(a.path)) unicos.set(`${a.bucket}\u0000${a.path}`, a);
  const lista = [...unicos.values()];

  const resultado: ResultadoBackfill = { total: lista.length, feitos: 0, jaTinham: 0, falhas: [] };
  let processados = 0;
  const avisar = () =>
    onProgresso?.({
      total: resultado.total,
      processados,
      feitos: resultado.feitos,
      jaTinham: resultado.jaTinham,
      falhas: resultado.falhas.length,
    });

  const porBucket = new Map<string, AlvoBackfill[]>();
  for (const a of lista) porBucket.set(a.bucket, [...(porBucket.get(a.bucket) ?? []), a]);

  avisar();
  for (const [bucket, doBucket] of porBucket) {
    const paths = doBucket.map((a) => a.path);
    const pastasComErro = new Map<string, string>();
    const existentes = await listarIrmasExistentes(bucket, paths, deps.listar, BLOCO_LISTA, (dir, e) =>
      pastasComErro.set(dir, motivoDe(e)),
    );
    const faltam = new Set(pdfsSemIrma(paths, existentes));

    for (const a of doBucket) {
      const erroPasta = pastasComErro.get(dirDoPath(a.path));
      if (erroPasta !== undefined) {
        resultado.falhas.push({ ...a, motivo: `Não foi possível listar a pasta: ${erroPasta}` });
      } else if (!faltam.has(a.path)) {
        resultado.jaTinham += 1;
      } else {
        try {
          const pdf = await deps.baixar(bucket, a.path);
          const jpg = await deps.converter(pdf);
          if (!jpg) throw new Error("Não foi possível converter o PDF em imagem.");
          await deps.subir(bucket, caminhoImagemIrma(a.path), jpg);
          resultado.feitos += 1;
        } catch (e) {
          resultado.falhas.push({ ...a, motivo: motivoDe(e) });
        }
      }
      processados += 1;
      avisar();
    }
  }
  return resultado;
}
