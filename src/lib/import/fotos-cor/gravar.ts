/* eslint-disable @typescript-eslint/no-explicit-any -- `modelo_variante_foto_preencher` fora do types.ts (regen pendente): `as any` no rpc, padrão do FotoPorCorSecao */
// Gravação do Importar fotos por cor (decisão 3 = B): cada foto do plano é comprimida, enviada ao storage e gravada pela RPC
// `modelo_variante_foto_preencher`, que grava SÓ se a cor ainda não tem foto ('gravado') e devolve 'ja_tinha' sem mexer
// se alguém pôs foto entre a prévia e agora. A importação nunca sobrescreve foto (isso é do `modelo_variante_foto_salvar`,
// que o card usa de propósito e esta tela nunca chama).
//
// Cada foto é ISOLADA: tem o próprio try/catch, e a falha de uma vira `erro` daquela linha sem derrubar as outras. O objeto
// que subiu e não virou foto é removido do storage (melhor esforço: o erro da remoção é ignorado e nunca muda o desfecho) só
// em `ja_tinha` e em recusa DEFINITIVA da RPC (erro com `code`). Falha AMBÍGUA da RPC (sem `code`: rede, tempo esgotado) e
// resposta 2xx inesperada NÃO removem: o servidor pode ter gravado, e uma foto apontando para um arquivo apagado seria um
// defeito visível, enquanto um arquivo solto é inofensivo (R21); as duas viram `erro` com o texto "não foi possível
// confirmar". Antes de subir, o arquivo que a compressão devolveu COMO VEIO (sem ter virado o JPEG do canvas) tem a
// assinatura conferida (JPEG, PNG ou WEBP): HEIC renomeado ou arquivo corrompido não sobe. A função NUNCA rejeita.
//
// Concorrência: no máximo `concorrencia` (3) produtos ao mesmo tempo; dentro de um produto, uma foto por vez (o servidor
// nunca recebe duas escritas do mesmo produto em paralelo). O resultado sai na MESMA ordem das `linhas`, qualquer que seja
// a ordem em que terminaram.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  TEXTO_ARQUIVO_AUSENTE,
  TEXTO_FALHA_GRAVAR,
  TEXTO_FORMATO_NAO_ACEITO_GRAVACAO,
  TEXTO_NAO_CONFIRMOU_GRAVACAO,
  mensagemFotoCor,
} from "./textos";
import type { LinhaAGravar, ResultadoFoto } from "./tipos";

const RPC_PREENCHER = "modelo_variante_foto_preencher";

/** Produtos em voo ao mesmo tempo, quando a tela não escolhe. */
const CONCORRENCIA_PADRAO = 3;

/** O que a compressão pode devolver para a foto seguir: o que `modelo_variante_foto_preencher`/o Armário aceitam. */
const TIPOS_ACEITOS: ReadonlySet<string> = new Set(["image/jpeg", "image/png", "image/webp"]);

// Assinaturas (primeiros bytes) dos formatos aceitos, como números: JPEG `FF D8 FF`; PNG `89 "PNG" 0D 0A 1A 0A`;
// WEBP `"RIFF"` + 4 bytes de tamanho + `"WEBP"` (bytes 8 a 11).
const ASSINATURA_JPEG: readonly number[] = [0xff, 0xd8, 0xff];
const ASSINATURA_PNG: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ASSINATURA_RIFF: readonly number[] = [0x52, 0x49, 0x46, 0x46];
const ASSINATURA_WEBP: readonly number[] = [0x57, 0x45, 0x42, 0x50];
const DESLOCAMENTO_WEBP = 8;
/** Quantos bytes do começo do arquivo bastam para reconhecer as 3 assinaturas. */
const BYTES_DO_CABECALHO = 12;

const comecaCom = (b: Uint8Array, assinatura: readonly number[], deslocamento = 0): boolean =>
  b.length >= deslocamento + assinatura.length &&
  assinatura.every((v, i) => b[deslocamento + i] === v);

/** Os primeiros bytes são os de uma imagem JPEG, PNG ou WEBP? (Só olha o cabeçalho: não prova que a imagem decodifica.) */
function temAssinaturaDeImagem(b: Uint8Array): boolean {
  return (
    comecaCom(b, ASSINATURA_JPEG) ||
    comecaCom(b, ASSINATURA_PNG) ||
    (comecaCom(b, ASSINATURA_RIFF) && comecaCom(b, ASSINATURA_WEBP, DESLOCAMENTO_WEBP))
  );
}

/**
 * Lê os primeiros bytes do arquivo (`Blob.arrayBuffer`; sem ele, `FileReader`). NUNCA lança: qualquer falha de leitura
 * devolve `null` (quem chama trata "não consegui ler" como "não é uma imagem aceita").
 */
async function lerCabecalho(arquivo: Blob): Promise<Uint8Array | null> {
  try {
    const parte = arquivo.slice(0, BYTES_DO_CABECALHO);
    if (typeof parte.arrayBuffer === "function") return new Uint8Array(await parte.arrayBuffer());
    if (typeof FileReader === "undefined") return null;
    return await new Promise<Uint8Array>((resolve, reject) => {
      const leitor = new FileReader();
      leitor.onload = () => resolve(new Uint8Array(leitor.result as ArrayBuffer));
      leitor.onerror = () => reject(leitor.error);
      leitor.readAsArrayBuffer(parte);
    });
  } catch {
    return null;
  }
}

/**
 * A falha da RPC é uma RECUSA DEFINITIVA do servidor? Sim quando o erro traz um `code` em texto não vazio (SQLSTATE do
 * Postgres ou código do PostgREST: P0001, 42501, 23505, PGRST…): o servidor respondeu e NÃO gravou. Sem `code` (vazio,
 * ausente, ou um `TypeError` de fetch) a falha é AMBÍGUA: a resposta pode ter se perdido DEPOIS de o servidor gravar.
 */
function recusaDefinitiva(e: unknown): boolean {
  if (typeof e !== "object" || e === null || !("code" in e)) return false;
  const code = (e as { code?: unknown }).code;
  return typeof code === "string" && code.trim() !== "";
}

/** Quem comprime, sobe e remove (a tela injeta as de verdade; o teste, as falsas). */
export type DepsGravacao = {
  comprimir: (f: File) => Promise<File>;
  /** Sobe o arquivo no storage com o prefixo (`variante-fotos/<modeloId>`) e devolve o path gravado. */
  subir: (f: File, prefixo: string) => Promise<string>;
  /** Remove o objeto do storage (melhor esforço: quem chama ignora qualquer erro). */
  remover: (path: string) => Promise<void>;
};

export type LinhaParaGravar = LinhaAGravar & { arquivo: File };

/** O produto (grupo de gravação) de uma linha. Linha malformada, sem `alvo`, cai no grupo "": a foto vira erro, o lote segue. */
function produtoDe(l: LinhaParaGravar): string {
  const id = (l.alvo as { modeloId?: unknown } | null | undefined)?.modeloId;
  return typeof id === "string" ? id : "";
}

/** Grava UMA foto. Pode lançar (a quem chama cabe isolar). */
async function gravarUma(
  sb: SupabaseClient,
  linha: LinhaParaGravar,
  deps: DepsGravacao,
): Promise<ResultadoFoto> {
  const base = { arquivoId: linha.arquivoId, nome: linha.nome, item: linha.item };
  const erro = (mensagem: string): ResultadoFoto => ({ ...base, status: "erro", mensagem });

  if (!linha.arquivo) return erro(TEXTO_ARQUIVO_AUSENTE);

  let comprimido: File;
  try {
    comprimido = await deps.comprimir(linha.arquivo);
  } catch (e) {
    return erro(mensagemFotoCor(e));
  }
  // Só JPG, PNG e WEBP seguem: HEIC (ou um tipo vazio, que o navegador não soube dizer) NUNCA sobe.
  const tipo = (comprimido?.type ?? "").trim().toLowerCase();
  if (!TIPOS_ACEITOS.has(tipo)) return erro(TEXTO_FORMATO_NAO_ACEITO_GRAVACAO);
  // `comprimirImagem` devolve o ARQUIVO ORIGINAL em qualquer falha (HEIC que o navegador não decodifica, JPEG corrompido
  // ou forjado, sem canvas), e o `type` de um arquivo é só o que o navegador deduziu do nome. Quando a compressão NÃO
  // produziu um arquivo novo (mesma referência), os primeiros bytes têm de ser os de um JPEG, PNG ou WEBP: senão ele
  // subiria cru (até 20 MB) e viraria a foto da cor para sempre, porque o importador nunca sobrescreve. Quando houve
  // arquivo novo, ele é o JPEG que o canvas gerou. Falha ao ler os bytes conta como "não é uma imagem aceita".
  if (comprimido === linha.arquivo) {
    const cabecalho = await lerCabecalho(comprimido);
    if (cabecalho === null || !temAssinaturaDeImagem(cabecalho)) {
      return erro(TEXTO_FORMATO_NAO_ACEITO_GRAVACAO);
    }
  }

  let path: string;
  try {
    path = await deps.subir(comprimido, `variante-fotos/${linha.alvo.modeloId}`);
  } catch (e) {
    return erro(mensagemFotoCor(e)); // nada subiu: não há o que remover nem o que gravar
  }

  // Daqui em diante há um objeto no storage: `gravado` o mantém e a falha ambígua da RPC o deixa (ver `falhaDaRpc`).
  const limpar = async (): Promise<void> => {
    try {
      await deps.remover(path);
    } catch {
      /* melhor esforço */
    }
  };

  // Recusa definitiva do servidor: remove o objeto e mostra o motivo. Falha ambígua (sem `code`): o servidor pode ter
  // gravado, então o objeto FICA (um arquivo solto é inofensivo; uma foto apontando para um arquivo apagado, não) e a
  // pessoa é avisada de que precisa conferir a cor.
  const falhaDaRpc = async (e: unknown): Promise<ResultadoFoto> => {
    if (!recusaDefinitiva(e)) return erro(TEXTO_NAO_CONFIRMOU_GRAVACAO);
    await limpar();
    return erro(mensagemFotoCor(e));
  };

  try {
    const { data, error } = await sb.rpc(RPC_PREENCHER as any, {
      _modelo_id: linha.alvo.modeloId,
      _variante_tecido_id: linha.alvo.varianteTecidoId,
      _produto_variante_id: linha.alvo.produtoVarianteId,
      _foto_path: path,
    });
    if (error) return await falhaDaRpc(error);
    if (data === "gravado") return { ...base, status: "gravada" };
    if (data === "ja_tinha") {
      await limpar();
      return { ...base, status: "ja_tinha" };
    }
    // Resposta 2xx que não conhecemos (inclui `{data:null,error:null}`): falha fechada (nunca vira "gravada"), mas o
    // servidor pode ter gravado a foto da cor, então o objeto FICA (ponteiro pendurado é pior que objeto órfão, R21) e a
    // pessoa confere a cor. É o mesmo texto da falha ambígua, e a tela o usa para atualizar o cache (ver `confirmar`).
    return erro(TEXTO_NAO_CONFIRMOU_GRAVACAO);
  } catch (e) {
    return await falhaDaRpc(e);
  }
}

/**
 * Grava as fotos do plano (cada linha com o seu `File`). `onProgresso(feito, total)` roda a cada foto terminada e
 * termina em `(n, n)`. Devolve um resultado por linha, na ordem das `linhas`. Nunca rejeita.
 */
export async function gravarFotosPorCor(
  sb: SupabaseClient,
  linhas: LinhaParaGravar[],
  deps: DepsGravacao,
  o: { concorrencia?: number; onProgresso?: (feito: number, total: number) => void } = {},
): Promise<ResultadoFoto[]> {
  const total = linhas.length;
  const resultados: ResultadoFoto[] = new Array<ResultadoFoto>(total);

  let feito = 0;
  const avisar = (): void => {
    try {
      o.onProgresso?.(feito, total);
    } catch {
      /* a tela que falhou ao desenhar o progresso não pode derrubar a gravação */
    }
  };
  if (total === 0) {
    avisar();
    return resultados;
  }

  // Tudo o que pode lançar fica DENTRO do `try`: o agrupamento (uma linha malformada, sem `alvo`, não derruba o lote: cai no
  // grupo "" e vira erro na própria foto) e os trabalhadores. Abaixo, toda foto sem resultado vira erro.
  try {
    // Um grupo por produto, cada um com os índices das suas fotos na ordem do lote.
    const grupos = new Map<string, number[]>();
    linhas.forEach((l, i) => {
      const modeloId = produtoDe(l);
      const g = grupos.get(modeloId);
      if (g) g.push(i);
      else grupos.set(modeloId, [i]);
    });
    const fila = [...grupos.values()];

    const pedido = o.concorrencia ?? CONCORRENCIA_PADRAO;
    const trabalhadores = Math.max(
      1,
      Math.min(fila.length, Number.isNaN(pedido) ? 1 : Math.floor(pedido)),
    );

    let proximo = 0;
    const trabalhador = async (): Promise<void> => {
      while (proximo < fila.length) {
        const indices = fila[proximo++];
        for (const i of indices) {
          const linha = linhas[i];
          let r: ResultadoFoto;
          try {
            r = await gravarUma(sb, linha, deps);
          } catch (e) {
            r = {
              arquivoId: linha.arquivoId,
              nome: linha.nome,
              item: linha.item,
              status: "erro",
              mensagem: mensagemFotoCor(e),
            };
          }
          resultados[i] = r;
          feito++;
          avisar();
        }
      }
    };

    // `allSettled`, não `all`: um trabalhador que morre (algo inesperado lançou até no `catch` dele) não pode fazer a função
    // devolver o resultado enquanto os outros ainda gravam, senão as fotos que ainda estavam em andamento sairiam como
    // "erro" no resultado e seriam gravadas logo depois. Espera TODOS terminarem; o que ficou sem resultado é preenchido abaixo.
    await Promise.allSettled(Array.from({ length: trabalhadores }, () => trabalhador()));
  } catch {
    /* rede de segurança: abaixo, toda foto sem resultado vira erro (a função nunca rejeita) */
  }
  // Se um trabalhador morreu, as fotos dele não foram contadas (nem avisadas): todas já têm resultado (as que faltam vão
  // para erro logo abaixo), então fecha o progresso em (n, n). Só quando falta contar, para não repetir o (n, n) do caso normal.
  if (feito < total) {
    feito = total;
    avisar();
  }
  return linhas.map(
    (l, i) =>
      resultados[i] ?? {
        arquivoId: l.arquivoId,
        nome: l.nome,
        item: l.item,
        status: "erro" as const,
        mensagem: TEXTO_FALHA_GRAVAR,
      },
  );
}
