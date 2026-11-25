// src/lib/relatorio/documento.ts
import { CONFIG_PADRAO, type ConfigRelatorio, type Filtros, type Periodo } from "@/lib/relatorio/config";

export const MAX_BLOCOS = 20;

export type BlocoRelatorio = {
  id: string;
  titulo?: string;
  herdaFiltros: boolean;
  config: ConfigRelatorio;
};

export type DocumentoRelatorio = {
  v: 1;
  titulo: string;
  periodo: Periodo;
  filtros: Filtros;
  blocos: BlocoRelatorio[];
};

/** id estável por bloco (não precisa ser uuid do banco; só único no documento em memória). */
function gerarId(): string {
  return `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function novoBloco(config?: ConfigRelatorio): BlocoRelatorio {
  return {
    id: gerarId(),
    herdaFiltros: true,
    config: structuredClone(config ?? CONFIG_PADRAO),
  };
}

export const DOCUMENTO_PADRAO: DocumentoRelatorio = {
  v: 1,
  titulo: "",
  periodo: structuredClone(CONFIG_PADRAO.periodo),
  filtros: {},
  blocos: [novoBloco()],
};
