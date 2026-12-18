// Direcionamento · índice (reforma, Task 4) — lógica PURA da lista/lupa (testável sem render).
//   • "confirmado" = `cad.direcionamento_status === 'separado'` (o resto, inclusive ausente, é pendente).
//   • Busca por nome + REF sem acento/caixa (`semAcento`, fonte única — não reimplementar por tela).
//   • Filtros do FilterButton (Coleção/Mês/Ano/Linha/Status/Origem) valem para a lupa E para a Lista.
import { semAcento } from "@/lib/busca";
import type { FontesFoto } from "@/lib/foto-principal";

/** Uma linha do `["dir-list"]` (o que o índice usa). Carrega as 4 colunas da foto (`FontesFoto`): a lupa passa a própria linha como `fonte` ao `ModeloResumoFoto`. */
export interface DirProduto extends FontesFoto {
  modelo_id: string;
  /** `cad.id` do produto — o UPDATE de "desconfirmar" é por ele. Null = sem CAD (não dá para desconfirmar). */
  cad_id: string | null;
  ref: string | null;
  versao?: number | null;
  nome: string | null;
  colecao: string | null;
  mes_id: string | null;
  ano_id: string | null;
  linha_id: string | null;
  origem: string | null;
  dir_status: string | null;
  [k: string]: unknown;
}

/** 'separado' = Direcionamento confirmado. */
export function ehConfirmado(status: string | null | undefined): boolean {
  return status === "separado";
}

/** Rótulo do selo no índice (a coluna do banco continua 'separado'/'pendente'). */
export function rotuloStatusDir(status: string | null | undefined): "Confirmado" | "Pendente" {
  return ehConfirmado(status) ? "Confirmado" : "Pendente";
}

/** Filtra por nome + REF (sem acento/caixa); cada palavra digitada precisa aparecer. Vazio = a lista inteira. */
export function filtrarProdutos<T extends { ref?: string | null; nome?: string | null }>(lista: T[], q: string): T[] {
  const termos = semAcento(q ?? "").split(/\s+/).filter(Boolean);
  if (termos.length === 0) return lista;
  return lista.filter((p) => {
    const alvo = semAcento(`${p.ref ?? ""} ${p.nome ?? ""}`);
    return termos.every((t) => alvo.includes(t));
  });
}

export interface FiltrosDir {
  colecao: string[];
  mes: string[];
  ano: string[];
  linha: string[];
  status: string[];
  origem: string[];
}
export const FILTROS_DIR_VAZIOS: FiltrosDir = { colecao: [], mes: [], ano: [], linha: [], status: [], origem: [] };

/** Aplica os filtros do FilterButton (vazio = não filtra). Origem nula = "interno". */
export function aplicarFiltrosDir<T extends Pick<DirProduto, "colecao" | "mes_id" | "ano_id" | "linha_id" | "dir_status" | "origem">>(
  rows: T[],
  f: FiltrosDir,
): T[] {
  return rows.filter((r) => {
    if (f.colecao.length && !f.colecao.includes(r.colecao ?? "")) return false;
    if (f.mes.length && !f.mes.includes(r.mes_id ?? "")) return false;
    if (f.ano.length && !f.ano.includes(r.ano_id ?? "")) return false;
    if (f.linha.length && !f.linha.includes(r.linha_id ?? "")) return false;
    if (f.status.length && !f.status.includes(r.dir_status ?? "")) return false;
    if (f.origem.length && !f.origem.includes(r.origem ?? "interno")) return false;
    return true;
  });
}

/** O botão "desconfirmar" só existe para produto confirmado, com CAD, e para quem pode editar (leitor não). */
export function podeDesconfirmar(p: Pick<DirProduto, "dir_status" | "cad_id">, readOnly: boolean): boolean {
  return !readOnly && ehConfirmado(p.dir_status) && !!p.cad_id;
}
