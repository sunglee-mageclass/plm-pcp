/**
 * Equipe da Ficha (Modelista / Piloteiro): o cabeçalho mostra o 1º colaborador de cada tipo da filha `modelo_colaboradores`.
 * "1º do tipo" = menor `ordem` (desempate `created_at`, depois `id`), IGNORANDO linha de rascunho sem pessoa (`colaborador_id` nulo)
 * — o MESMO contrato do banco (relatório/export: ORDER BY ordem, created_at, id LIMIT 1 com colaborador_id NOT NULL).
 */
import { primeiroDoTipo } from "@/lib/equipe/colaboradores";

export type LinhaEquipeFicha = {
  id: string;
  tipo: string;
  ordem: number;
  created_at?: string | null;
  colaborador_id: string | null;
  colaboradores?: { nome: string | null } | null;
};

/** Nome do 1º colaborador (com pessoa) do tipo; null se não houver. */
export function primeiroNomeDoTipo(linhas: LinhaEquipeFicha[] | null | undefined, tipo: string): string | null {
  const nome = primeiroDoTipo(linhas, tipo)?.colaboradores?.nome;
  return nome ? nome : null;
}
