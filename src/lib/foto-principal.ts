/**
 * A FOTO do modelo pela hierarquia do DONO (16/dez): foto do modelo > croqui > desenho técnico > referência. Usada pelo diálogo de confirmação da sobra
 * (`ConfirmarSobraDialog`) — vaga SEM card passa `{ fotos_referencia: slot.referencia_paths }`.
 * ⚠️ Esta é a ordem NOVA do dono: o `EditarMixDialog`/`ModeloResumoFoto` ainda usam foto → desenho técnico → croqui → referência (a correção "em todo lugar" é um pedido à parte).
 *
 * As 4 colunas (`modelos.fotos_modelo/croqui_url/desenho_tecnico_url/fotos_referencia`) e `plan_tecido_slots.referencia_paths` moram no bucket `modelos` (as telas leem todas com
 * `useSignedUrl(path, "modelos")`; `ModeloThumb` já usa esse bucket). Vazio, só espaços, nulo ou tipo torto pulam para a próxima posição; nas listas vale a 1ª foto NÃO vazia.
 */
export type FontesFoto = {
  fotos_modelo?: string[] | null;
  croqui_url?: string | null;
  desenho_tecnico_url?: string | null;
  fotos_referencia?: string[] | null;
};

const caminho = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const primeiraDaLista = (v: unknown): string | null => (Array.isArray(v) ? v.map(caminho).find((p) => p !== null) ?? null : null);

export function fotoPrincipal(m: FontesFoto): string | null {
  return primeiraDaLista(m.fotos_modelo) ?? caminho(m.croqui_url) ?? caminho(m.desenho_tecnico_url) ?? primeiraDaLista(m.fotos_referencia);
}
