/**
 * Mural — o UPLOAD das fotos de referência (Task 12B; desenho § 5.4, D26). Sem React: a foto escolhida na janela é reduzida (1.200 px no maior lado, qualidade 0,75), convertida para WebP (JPEG se o navegador não codifica WebP) e enviada
 * ao bucket `modelos` na pasta da loja e da coleção: `<loja>/mural/<coleção>/<uuid>-<nome sanitizado>.<ext do tipo final>` (`uploadToBucket`: o prefixo da loja e o nome sanitizado vêm de `storage-tenant`; a leitura é por `useSignedUrl`).
 *
 * O caminho leva um UUID novo a cada envio: a foto enviada de novo, mesmo com o mesmo nome, é um arquivo NOVO (nunca sobrescreve outro), e a RPC `mural_salvar_referencias` só roda DEPOIS de todos os arquivos estarem no bucket.
 * Quem sobe e quem apaga (`useMuralAcoes().salvarReferencias`) é a mesma ação: falhou no meio, o que subiu nesta tentativa é apagado (`apagarFotosDoMural`, que NUNCA lança: falha ao apagar = arquivo órfão e um aviso no console).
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
 * Reduz e converte a foto (`comprimirImagem` com `FOTO_MURAL`) e confere o resultado. `Error("mural_foto_invalida")` = o tipo final não é um de `TIPOS_FOTO_MURAL` (o navegador não leu a imagem e ela voltou como estava);
 * `Error("mural_foto_grande")` = passa de 8 MB mesmo reduzida. `mensagemErro` escreve as duas em português.
 */
export async function prepararFotoDoMural(file: File): Promise<File> {
  const pronta = await comprimirImagem(file, FOTO_MURAL);
  if (!TIPOS_FOTO_MURAL.includes(pronta.type)) throw new Error("mural_foto_invalida");
  if (pronta.size > TAMANHO_MAXIMO_FOTO_MURAL) throw new Error("mural_foto_grande");
  return pronta;
}

/** Prepara a foto e a sobe em `modelos` na pasta `mural/<colecaoId>` da loja. Devolve o caminho (sem o bucket), pronto para a RPC. */
export async function subirFotoDoMural(colecaoId: string, file: File): Promise<string> {
  return uploadToBucket("modelos", `mural/${colecaoId}`, await prepararFotoDoMural(file));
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
