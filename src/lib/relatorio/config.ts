// Config do Relatório personalizável: o formato que o motor (banco) recebe e que os relatórios salvos guardam.
// Só CHAVES do catálogo trafegam (whitelist); validarConfig recusa qualquer chave fora de DIM_BY_KEY/MEDIDA_BY_KEY.
// Formato versionado por `v`: adicionar/renomear/remover chave do catálogo exige subir `v` e um passo de migração
// antes do parse — senão `.strict()` recusa salvos antigos.
import { z } from "zod";
import { DIM_BY_KEY, MEDIDA_BY_KEY, type DimKey, type MedidaKey } from "@/lib/relatorio/catalogo";

export const MAX_EIXOS = 5;

/** Eixos de tempo — o gráfico "linha" usa o 1º eixo como X, então só faz sentido quando o 1º eixo é um destes. */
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
  tonalidades?: string[];
  lancado?: "sim" | "nao" | "todos";
  incluir_reprovados?: boolean;
  versoes?: "todas" | "ultima";
};

export type Periodo = {
  base: "mes_ano_card" | "data_lancamento" | "data_lancamento_real" | "created_at";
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

/** Data ISO real (AAAA-MM-DD): rejeita "2026-13-45" e "2026-02-30" via round-trip. */
function dataValida(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const dataIso = z.string().refine(dataValida, { message: "data inválida (use AAAA-MM-DD, uma data real)" });

/** Mensagens do zod em PT-BR (o `erro` é exibido ao usuário). Mensagens de refine próprias passam intactas. */
const errorMapPtBr: z.ZodErrorMap = (issue) => {
  switch (issue.code) {
    case "invalid_type":
      return { message: issue.received === "undefined" ? "campo obrigatório" : "tipo de valor inválido" };
    case "unrecognized_keys":
      return { message: `chave não reconhecida: ${issue.keys.join(", ")}` };
    case "invalid_enum_value":
    case "invalid_literal":
      return { message: "valor inválido" };
    case "too_small":
      return { message: issue.type === "array" ? `mínimo de ${issue.minimum} item(ns)` : `valor mínimo: ${issue.minimum}` };
    case "too_big":
      return { message: issue.type === "array" ? `máximo de ${issue.maximum} item(ns)` : `valor máximo: ${issue.maximum}` };
    default:
      return { message: "valor inválido" };
  }
};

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
        tonalidades: strList,
        lancado: z.enum(["sim", "nao", "todos"]).optional(),
        incluir_reprovados: z.boolean().optional(),
        versoes: z.enum(["todas", "ultima"]).optional(),
      })
      .strict()
      .default({}),
    periodo: z
      .object({
        base: z.enum(["mes_ano_card", "data_lancamento", "data_lancamento_real", "created_at"]),
        de: dataIso.optional(),
        ate: dataIso.optional(),
      })
      .strict()
      .refine((p) => p.de == null || p.ate == null || p.de <= p.ate, {
        message: "a data inicial não pode ser depois da final",
        path: ["de"],
      })
      .default({ base: "mes_ano_card" }),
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
      .strict()
      .default({}),
  })
  .strict()
  .refine((c) => new Set(c.eixos).size === c.eixos.length, { message: "eixos duplicados", path: ["eixos"] })
  .refine((c) => new Set(c.medidas).size === c.medidas.length, { message: "medidas duplicadas", path: ["medidas"] })
  .refine((c) => c.grafico.medida == null || c.medidas.includes(c.grafico.medida), {
    message: "a medida do gráfico precisa estar entre as medidas escolhidas",
    path: ["grafico", "medida"],
  })
  .refine((c) => c.opcoes.ordenar_por == null || c.medidas.includes(c.opcoes.ordenar_por), {
    message: "a ordenação precisa usar uma das medidas escolhidas",
    path: ["opcoes", "ordenar_por"],
  })
  .refine((c) => c.grafico.tipo !== "linha" || EIXOS_TEMPO.includes(c.eixos[0]), {
    message: "gráfico de linha exige que o 1º eixo seja de tempo (mês, ano, mês de lançamento ou lançamento)",
    path: ["grafico", "tipo"],
  });

export function validarConfig(raw: unknown): { ok: true; config: ConfigRelatorio } | { ok: false; erro: string } {
  const r = schema.safeParse(raw, { errorMap: errorMapPtBr });
  if (r.success) {
    const config: ConfigRelatorio = r.data; // tipado: o tsc acusa drift entre schema e tipo escrito à mão
    return { ok: true, config };
  }
  const i = r.error.issues[0];
  const onde = i.path.length ? `${i.path.join(".")}: ` : "";
  return { ok: false, erro: `${onde}${i.message}` };
}
