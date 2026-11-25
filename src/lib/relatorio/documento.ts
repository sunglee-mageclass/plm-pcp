// src/lib/relatorio/documento.ts
import { CONFIG_PADRAO, validarConfig, type ConfigRelatorio, type Filtros, type Periodo } from "@/lib/relatorio/config";
import { normalizarConfig } from "@/lib/relatorio/gates";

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

function ehDocumento(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && Array.isArray((raw as { blocos?: unknown }).blocos);
}

export function validarDocumento(raw: unknown):
  { ok: true; doc: DocumentoRelatorio } | { ok: false; erro: string } {
  if (!ehDocumento(raw)) return { ok: false, erro: "documento: formato inválido" };
  const o = raw as Record<string, unknown>;
  if (o.v !== 1) return { ok: false, erro: "documento.v: versão inválida" };
  const titulo = typeof o.titulo === "string" ? o.titulo.trim() : "";
  if (titulo.length < 1 || titulo.length > 120) return { ok: false, erro: "documento.titulo: 1 a 120 caracteres" };
  const blocos = o.blocos as unknown[];
  if (blocos.length < 1 || blocos.length > MAX_BLOCOS) return { ok: false, erro: `documento.blocos: 1 a ${MAX_BLOCOS}` };
  const ids = new Set<string>();
  const validos: BlocoRelatorio[] = [];
  for (let i = 0; i < blocos.length; i++) {
    const b = blocos[i] as Record<string, unknown>;
    if (typeof b?.id !== "string" || b.id === "") return { ok: false, erro: `documento.blocos[${i}].id: inválido` };
    if (ids.has(b.id)) return { ok: false, erro: `documento.blocos[${i}].id: repetido` };
    ids.add(b.id);
    if (typeof b.herdaFiltros !== "boolean") return { ok: false, erro: `documento.blocos[${i}].herdaFiltros: inválido` };
    const v = validarConfig(b.config);
    if (!v.ok) return { ok: false, erro: `documento.blocos[${i}].config.${v.erro}` };
    validos.push({ id: b.id, titulo: typeof b.titulo === "string" ? b.titulo : undefined, herdaFiltros: b.herdaFiltros, config: v.config });
  }
  // periodo/filtros do documento: validados por um bloco "casca" (reusa validarConfig).
  const casca = validarConfig({ ...validos[0].config, periodo: o.periodo, filtros: o.filtros });
  if (!casca.ok) return { ok: false, erro: `documento.${casca.erro}` };
  return { ok: true, doc: { v: 1, titulo, periodo: casca.config.periodo, filtros: casca.config.filtros, blocos: validos } };
}

export function configEfetiva(doc: DocumentoRelatorio, bloco: BlocoRelatorio): ConfigRelatorio {
  const base = bloco.herdaFiltros
    ? { ...bloco.config, periodo: doc.periodo, filtros: doc.filtros }
    : bloco.config;
  return normalizarConfig(structuredClone(base));
}

export function migrarParaDocumento(raw: unknown):
  { ok: true; doc: DocumentoRelatorio } | { ok: false; erro: string } {
  if (ehDocumento(raw)) return validarDocumento(raw);
  const v = validarConfig(raw);
  if (!v.ok) return { ok: false, erro: v.erro };
  return {
    ok: true,
    doc: {
      v: 1,
      titulo: "Relatório",
      periodo: structuredClone(v.config.periodo),
      filtros: structuredClone(v.config.filtros),
      blocos: [{ ...novoBloco(v.config), herdaFiltros: true }],
    },
  };
}
