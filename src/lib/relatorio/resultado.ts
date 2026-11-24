import type { ConfigRelatorio } from "@/lib/relatorio/config";
import type { LinhaResultado } from "@/lib/relatorio/arvore";

/** Retorno de `relatorio_executar` (ver `_relatorio_executar_core`). */
export type ResultadoRelatorio = {
  colunas: { key: string; rotulo: string; tipo: string; papel: "eixo" | "medida" }[];
  linhas: LinhaResultado[];
  total_base: number;
  truncado: boolean;
  avisos: string[];
  gerado_em: string;
};

/** Resultado + a CONFIG usada na geração (a tela nunca lê a config ao vivo para renderizar um resultado já gerado). */
export type ResultadoGerado = { dados: ResultadoRelatorio; config: ConfigRelatorio };
