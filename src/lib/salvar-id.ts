// Identificador do "clique" (salvar_id) que junta, na Auditoria, as várias gravações de UMA ação do servidor
// (ex.: excluir usuário apaga permissões, papel e o usuário em 3 chamadas separadas ao banco).
//
// O navegador PODE mandar o id (para juntar duas chamadas de um mesmo clique); só vale se for um uuid de verdade.
// Qualquer outra coisa (vazio, texto, número, uuid com lixo em volta) é ignorada e o servidor gera um novo.
// Arquivo sem nada de servidor: é importado por `*.functions.ts`, que vai para o pacote do navegador.
import { z } from "zod";

// 8-4-4-4-12 em hexadecimal, sem espaço, chave ou quebra de linha: tudo o que passa aqui o banco também lê como uuid
// (`pg_input_is_valid(x, 'uuid')`) e é seguro como valor de cabeçalho HTTP.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ehUuid(valor: unknown): valor is string {
  return typeof valor === "string" && UUID.test(valor);
}

/** O uuid recebido (em minúsculas) se for válido; senão um uuid novo gerado agora. */
export function salvarIdOuNovo(valor?: unknown): string {
  return ehUuid(valor) ? valor.toLowerCase() : globalThis.crypto.randomUUID();
}

/**
 * Campo opcional dos validadores das funções do servidor. Aceita QUALQUER coisa: um valor estranho nunca recusa a
 * chamada (a pessoa não pode perder o clique por causa disso); `salvarIdOuNovo` decide o que fazer com ele.
 */
export const salvarIdSchema = z.unknown().optional();
