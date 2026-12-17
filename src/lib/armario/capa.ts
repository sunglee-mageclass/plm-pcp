import { fotoPrincipal, type FontesFoto } from "@/lib/foto-principal";

/**
 * A CAPA do produto no Armário = a foto principal do modelo pela hierarquia do dono (fonte única `foto-principal.ts`): modelo > croqui > desenho técnico > referência.
 * `modelo` ausente (produto removido) = sem capa. Puro (testado em `armario-capa.test.ts`).
 */
export const capaDoModelo = (modelo: FontesFoto | null | undefined): string | null => (modelo ? fotoPrincipal(modelo) : null);

/**
 * A foto de um item da grade do Armário = `coalesce(foto da COR, capa do modelo)`. A foto POR COR (`modelo_variante_fotos`) é exceção do dono e continua vencendo; só quando a cor
 * não tem foto própria (vazia/espaços/ausente) entra a capa pela hierarquia.
 */
export const fotoDoItemArmario = (fotoDaCor: string | null | undefined, modelo: FontesFoto | null | undefined): string | null =>
  (typeof fotoDaCor === "string" && fotoDaCor.trim() ? fotoDaCor : null) ?? capaDoModelo(modelo);
