/**
 * Mural — o UPLOAD das fotos de referência (Task 12B; desenho § 5.4, D26). Sem React: a foto escolhida na janela é reduzida (1.200 px no maior lado, qualidade 0,75), convertida para WebP (JPEG se o navegador não codifica WebP) e enviada
 * ao bucket `modelos` na pasta da loja e da coleção: `<loja>/mural/<coleção>/<uuid>-<nome sanitizado>.<ext do tipo final>` (`uploadToBucket`: o prefixo da loja e o nome sanitizado vêm de `storage-tenant`; a leitura é por `useSignedUrl`).
 *
 * O caminho leva um UUID novo a cada envio: a foto enviada de novo, mesmo com o mesmo nome, é um arquivo NOVO (nunca sobrescreve outro), e a RPC `mural_salvar_referencias` só roda DEPOIS de todos os arquivos estarem no bucket.
 * Quem sobe e quem apaga (`useMuralAcoes().salvarReferencias`) é a mesma ação: falhou ANTES da gravação, ou o banco RECUSOU (`ehRecusaDoBanco`), o que subiu nesta tentativa é apagado (`apagarFotosDoMural`, que NUNCA lança: falha ao apagar = arquivo órfão e um aviso no console);
 * falha sem resposta do banco (queda, 502/504, resposta torta) deixa os arquivos: a gravação pode ter acontecido e a linha nova aponta para eles (o Salvar seguinte reenvia os MESMOS caminhos em vez de subir de novo).
 * Todas as fotos novas são preparadas (`prepararFotosDoMural`) ANTES do primeiro envio: foto que não serve não deixa as outras subirem à toa, e o erro diz o NOME dela.
 */
import { supabase } from "@/integrations/supabase/client";
import { comprimirImagem } from "@/lib/comprimir-imagem";
import { uploadToBucket } from "@/lib/storage-tenant";

/** A redução da foto do Mural: 1.200 px, qualidade 0,75, WebP; o navegador que não codifica WebP devolve JPEG (`tipoReserva`). O padrão do resto do sistema (JPEG, 800 px, 0,7) NÃO muda. */
export const FOTO_MURAL = { maxLado: 1200, qualidade: 0.75, tipo: "image/webp", tipoReserva: "image/jpeg" } as const;

/** Os tipos que a foto pode ter DEPOIS de reduzida (o que o `<img>` de qualquer navegador mostra). Outro tipo (HEIC, PDF, SVG…) não serve. */
export const TIPOS_FOTO_MURAL: readonly string[] = ["image/webp", "image/jpeg", "image/png", "image/gif"];

/** O maior arquivo aceito, DEPOIS de reduzido. */
export const TAMANHO_MAXIMO_FOTO_MURAL = 8 * 1024 * 1024;

/**
 * O arquivo abre como imagem neste navegador? `comprimirImagem` nunca falha: arquivo que não decodifica volta INTEIRO como entrou, com o tipo que o nome diz (um texto chamado `foto.png` continua `image/png`); só esta conferência separa esse caso da foto
 * pequena que já estava boa. Sem `createImageBitmap` (navegador antigo, testes) não há como conferir e vale o tipo (nunca recusa por falta de recurso).
 */
export async function abreComoImagem(file: File): Promise<boolean> {
  if (typeof createImageBitmap !== "function") return true;
  try {
    const bitmap = await createImageBitmap(file);
    const ok = bitmap.width > 0 && bitmap.height > 0;
    bitmap.close?.();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Reduz e converte a foto (`comprimirImagem` com `FOTO_MURAL`) e confere o resultado. `Error("mural_foto_invalida")` = o tipo final não é um de `TIPOS_FOTO_MURAL` (o navegador não leu a imagem e ela voltou como estava) ou o arquivo tem nome e
 * tipo de imagem mas não decodifica (PNG/JPG estragado; Debugger C-011); `Error("mural_foto_grande")` = passa de 8 MB mesmo reduzida. `mensagemErro` escreve as duas em português.
 * Foto que volta igual por já ser menor que a versão reduzida (ex.: PNG minúsculo) é boa e fica como está: só a que NÃO abre é recusada.
 */
export async function prepararFotoDoMural(file: File): Promise<File> {
  const pronta = await comprimirImagem(file, FOTO_MURAL);
  if (!TIPOS_FOTO_MURAL.includes(pronta.type)) throw new Error("mural_foto_invalida");
  if (pronta === file && !(await abreComoImagem(file))) throw new Error("mural_foto_invalida");
  if (pronta.size > TAMANHO_MAXIMO_FOTO_MURAL) throw new Error("mural_foto_grande");
  return pronta;
}

/**
 * Prepara TODAS as fotos (uma por vez, na ordem) ANTES de qualquer envio. A primeira que não serve interrompe tudo com o erro dela, que leva o NOME do arquivo que a pessoa escolheu
 * (`mural_foto_invalida: <nome>` / `mural_foto_grande: <nome>`; `mensagemMural` escreve "Não deu para usar a foto <nome>: …"). Devolve a foto reduzida de cada chave, na mesma ordem.
 */
export async function prepararFotosDoMural(fotos: ReadonlyArray<readonly [chave: string, file: File]>): Promise<Map<string, File>> {
  const prontas = new Map<string, File>();
  for (const [chave, file] of fotos) {
    try {
      prontas.set(chave, await prepararFotoDoMural(file));
    } catch (e) {
      const motivo = e instanceof Error ? e.message : "";
      throw motivo === "mural_foto_invalida" || motivo === "mural_foto_grande" ? new Error(`${motivo}: ${file.name}`) : e;
    }
  }
  return prontas;
}

/** Sobe em `modelos`, na pasta `mural/<colecaoId>` da loja, a foto que JÁ foi preparada (`prepararFotosDoMural`: não reduz de novo). Devolve o caminho (sem o bucket), pronto para a RPC. */
export async function subirFotoPreparada(colecaoId: string, pronta: File): Promise<string> {
  return uploadToBucket("modelos", `mural/${colecaoId}`, pronta);
}

/** Prepara UMA foto e a sobe (`prepararFotoDoMural` + `subirFotoPreparada`). */
export async function subirFotoDoMural(colecaoId: string, file: File): Promise<string> {
  return subirFotoPreparada(colecaoId, await prepararFotoDoMural(file));
}

/**
 * O erro é uma RECUSA do banco, que desfez a gravação inteira (a RPC roda numa transação só)? Só o erro com código do Postgres (5 caracteres: P0409, P0001, 42501…) prova isso. Queda de rede, 502/504 do gateway, resposta torta
 * e erro do próprio PostgREST (`PGRST…`) NÃO provam: a gravação pode ter acontecido e a resposta se perdido. Quem decide apagar arquivo do bucket depois de a RPC ter sido enviada usa isto, nunca o contrário.
 */
export function ehRecusaDoBanco(e: unknown): boolean {
  const code = (e as { code?: unknown } | null | undefined)?.code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code);
}

/** Apaga os arquivos do bucket `modelos`. NUNCA lança: a gravação já foi decidida e o arquivo que sobra só ocupa espaço (aviso no console). Lista vazia não chama o storage. */
export async function apagarFotosDoMural(paths: readonly string[]): Promise<void> {
  if (paths.length === 0) return;
  try {
    const { error } = await supabase.storage.from("modelos").remove([...paths]);
    if (error) console.warn("[mural] não foi possível apagar fotos do bucket (ficam órfãs):", paths, error);
  } catch (e) {
    console.warn("[mural] não foi possível apagar fotos do bucket (ficam órfãs):", paths, e);
  }
}
