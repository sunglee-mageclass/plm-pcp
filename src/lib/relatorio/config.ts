// Config do Relatório personalizável: o formato que o motor (banco) recebe e que os relatórios salvos guardam.
// Só CHAVES do catálogo trafegam (whitelist); validarConfig recusa qualquer chave fora de DIM_BY_KEY/MEDIDA_BY_KEY.
import { z } from "zod";
import { DIM_BY_KEY, MEDIDA_BY_KEY, type DimKey, type MedidaKey } from "@/lib/relatorio/catalogo";

export const MAX_EIXOS = 5;

/** Eixos de tempo — o gráfico "linha" só faz sentido com pelo menos um deles. */
export const EIXOS_TEMPO: DimKey[] = ["mes", "ano", "mes_lancamento", "semana"];

export type Filtros = {
  colecoes?: string[];
  subcolecoes?: string[];
  origens?: string[];
  linhas?: string[];
  grupos?: string[];
  categorias?: string[];
  estilistas?: string[];
  etapas?: string[];
  lancado?: "sim" | "nao" | "todos";
  incluir_reprovados?: boolean;
  versoes?: "todas" | "ultima";
};

export type Periodo = {
  base: "mes_ano_card" | "data_lancamento" | "created_at";
  de?: string;
  ate?: string;
};

export type Grafico = {
  tipo: "barras" | "barras_empilhadas" | "barras_horizontais" | "pizza" | "rosca" | "linha" | "tabela";
  medida?: MedidaKey;
  top?: number;
};

export type Opcoes = {
  ordenar_por?: MedidaKey;
  desc?: boolean;
  subtotais?: boolean;
};

export type ConfigRelatorio = {
  v: 1;
  eixos: DimKey[];
  medidas: MedidaKey[];
  filtros: Filtros;
  periodo: Periodo;
  grafico: Grafico;
  opcoes: Opcoes;
};

export const CONFIG_PADRAO: ConfigRelatorio = {
  v: 1,
  eixos: ["categoria"],
  medidas: ["n_produtos"],
  filtros: {},
  periodo: { base: "mes_ano_card" },
  grafico: { tipo: "barras" },
  opcoes: { subtotais: true, desc: true },
};

// hasOwn evita que chaves como "constructor"/"__proto__" passem pelo lookup no objeto.
const dimKey = z
  .string()
  .refine((k) => Object.prototype.hasOwnProperty.call(DIM_BY_KEY, k), { message: "eixo desconhecido" })
  .transform((k) => k as DimKey);
const medidaKey = z
  .string()
  .refine((k) => Object.prototype.hasOwnProperty.call(MEDIDA_BY_KEY, k), { message: "medida desconhecida" })
  .transform((k) => k as MedidaKey);

const strList = z.array(z.string()).optional();
const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "data deve ser AAAA-MM-DD");

const schema = z
  .object({
    v: z.literal(1),
    eixos: z.array(dimKey).min(1, "escolha ao menos 1 eixo").max(MAX_EIXOS, `no máximo ${MAX_EIXOS} eixos`),
    medidas: z.array(medidaKey).min(1, "escolha ao menos 1 medida"),
    filtros: z
      .object({
        colecoes: strList,
        subcolecoes: strList,
        origens: strList,
        linhas: strList,
        grupos: strList,
        categorias: strList,
        estilistas: strList,
        etapas: strList,
        lancado: z.enum(["sim", "nao", "todos"]).optional(),
        incluir_reprovados: z.boolean().optional(),
        versoes: z.enum(["todas", "ultima"]).optional(),
      })
      .strict(),
    periodo: z
      .object({
        base: z.enum(["mes_ano_card", "data_lancamento", "created_at"]),
        de: dataIso.optional(),
        ate: dataIso.optional(),
      })
      .strict(),
    grafico: z
      .object({
        tipo: z.enum(["barras", "barras_empilhadas", "barras_horizontais", "pizza", "rosca", "linha", "tabela"]),
        medida: medidaKey.optional(),
        top: z.number().int().min(1).max(500).optional(),
      })
      .strict(),
    opcoes: z
      .object({
        ordenar_por: medidaKey.optional(),
        desc: z.boolean().optional(),
        subtotais: z.boolean().optional(),
      })
      .strict(),
  })
  .strict()
  .refine((c) => new Set(c.eixos).size === c.eixos.length, { message: "eixos duplicados", path: ["eixos"] })
  .refine((c) => c.grafico.tipo !== "linha" || c.eixos.some((e) => EIXOS_TEMPO.includes(e)), {
    message: "gráfico de linha exige um eixo de tempo (mês, ano, mês de lançamento ou semana)",
    path: ["grafico", "tipo"],
  });

export function validarConfig(raw: unknown): { ok: true; config: ConfigRelatorio } | { ok: false; erro: string } {
  const r = schema.safeParse(raw);
  if (r.success) return { ok: true, config: r.data as ConfigRelatorio };
  const i = r.error.issues[0];
  const onde = i.path.length ? `${i.path.join(".")}: ` : "";
  return { ok: false, erro: `${onde}${i.message}` };
}
