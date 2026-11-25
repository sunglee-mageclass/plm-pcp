// Lógica PURA do editor de DOCUMENTO do Relatório personalizável (a `RelatoriosTab` só liga estado e UI a estas funções).
// Tudo aqui é imutável (devolve um documento novo; devolve o MESMO objeto quando nada mudou, para o React não re-renderizar à toa)
// e testável sem React. Ver `documento.ts` (modelo) e `compor.ts` (impressão/XLSX).
import { validarConfig, type ConfigRelatorio, type Filtros, type Periodo } from "@/lib/relatorio/config";
import { normalizarConfig } from "@/lib/relatorio/gates";
import {
  MAX_BLOCOS, configEfetiva, novoBloco,
  type BlocoRelatorio, type DocumentoRelatorio,
} from "@/lib/relatorio/documento";
import type { ResultadoGerado, ResultadoRelatorio } from "@/lib/relatorio/resultado";

/** Remove chaves `undefined` (o jsonb da RPC e o `.strict()` da config não querem chave vazia). */
export function limpar<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** Devolve `atual` se `novo` for igual (por valor) — mantém a identidade e evita render/efeitos à toa. */
function semMudancaFalsa(atual: DocumentoRelatorio, novo: DocumentoRelatorio): DocumentoRelatorio {
  return JSON.stringify(atual) === JSON.stringify(novo) ? atual : novo;
}

function trocarBloco(doc: DocumentoRelatorio, id: string, f: (b: BlocoRelatorio) => BlocoRelatorio): DocumentoRelatorio {
  if (!doc.blocos.some((b) => b.id === id)) return doc;
  return semMudancaFalsa(doc, { ...doc, blocos: doc.blocos.map((b) => (b.id === id ? f(b) : b)) });
}

// ── Edição do construtor (sempre sobre o bloco em edição) ─────────────────────────────────────────────────────────────────

/** Edita a config PRÓPRIA do bloco (eixos/medidas/gráfico/opções); a config volta coerente (gates). */
export function editarConfigDoBloco(doc: DocumentoRelatorio, id: string, f: (c: ConfigRelatorio) => ConfigRelatorio): DocumentoRelatorio {
  return trocarBloco(doc, id, (b) => ({ ...b, config: normalizarConfig(f(b.config)) }));
}

/** Período: do DOCUMENTO quando o bloco herda os filtros do relatório; senão o do próprio bloco. */
export function aplicarPeriodo(doc: DocumentoRelatorio, id: string, p: Partial<Periodo>): DocumentoRelatorio {
  const bloco = doc.blocos.find((b) => b.id === id);
  if (!bloco) return doc;
  if (bloco.herdaFiltros) return semMudancaFalsa(doc, { ...doc, periodo: limpar({ ...doc.periodo, ...p }) });
  return editarConfigDoBloco(doc, id, (c) => ({ ...c, periodo: limpar({ ...c.periodo, ...p }) }));
}

/** Filtros: idem `aplicarPeriodo` (valor `undefined` remove a chave). */
export function aplicarFiltros(
  doc: DocumentoRelatorio, id: string, patch: Partial<Record<keyof Filtros, Filtros[keyof Filtros] | undefined>>,
): DocumentoRelatorio {
  const bloco = doc.blocos.find((b) => b.id === id);
  if (!bloco) return doc;
  if (bloco.herdaFiltros) return semMudancaFalsa(doc, { ...doc, filtros: limpar({ ...doc.filtros, ...patch }) as Filtros });
  return editarConfigDoBloco(doc, id, (c) => ({ ...c, filtros: limpar({ ...c.filtros, ...patch }) as Filtros }));
}

/** Período + filtros que a barra mostra/edita para este bloco (os do documento se herda; os dele se não). */
export function alvoDeFiltros(doc: DocumentoRelatorio, id: string): { periodo: Periodo; filtros: Filtros } {
  const b = doc.blocos.find((x) => x.id === id) ?? doc.blocos[0];
  return b.herdaFiltros ? { periodo: doc.periodo, filtros: doc.filtros } : { periodo: b.config.periodo, filtros: b.config.filtros };
}

/**
 * Liga/desliga "Filtros do relatório (todos os blocos)" no bloco. Ao desligar, o bloco COMEÇA com cópia dos filtros do relatório
 * (não de uns antigos esquecidos na config dele); ao religar, os filtros próprios ficam de lado (não são usados).
 */
export function alternarHerdaFiltros(doc: DocumentoRelatorio, id: string, herda: boolean): DocumentoRelatorio {
  return trocarBloco(doc, id, (b) => {
    if (b.herdaFiltros === herda) return b;
    if (herda) return { ...b, herdaFiltros: true };
    return { ...b, herdaFiltros: false, config: { ...b.config, periodo: structuredClone(doc.periodo), filtros: structuredClone(doc.filtros) } };
  });
}

// ── Blocos ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const podeAnexar = (doc: DocumentoRelatorio) => doc.blocos.length < MAX_BLOCOS;

/** "Adicionar ao relatório": anexa um bloco novo (config padrão, herda os filtros do relatório). `null` = teto de blocos. */
export function anexarBloco(doc: DocumentoRelatorio): { doc: DocumentoRelatorio; id: string } | null {
  if (!podeAnexar(doc)) return null;
  const b = novoBloco();
  return { doc: { ...doc, blocos: [...doc.blocos, b] }, id: b.id };
}

/** Duplica o bloco logo abaixo dele (config e herança idênticas; o resultado NÃO é copiado). `null` = teto ou id inexistente. */
export function duplicarBloco(doc: DocumentoRelatorio, id: string): { doc: DocumentoRelatorio; id: string } | null {
  const i = doc.blocos.findIndex((b) => b.id === id);
  if (i < 0 || !podeAnexar(doc)) return null;
  const orig = doc.blocos[i];
  const copia: BlocoRelatorio = {
    ...novoBloco(orig.config),
    herdaFiltros: orig.herdaFiltros,
    titulo: orig.titulo?.trim() ? `${orig.titulo.trim()} (cópia)`.slice(0, 120) : undefined,
  };
  const blocos = [...doc.blocos.slice(0, i + 1), copia, ...doc.blocos.slice(i + 1)];
  return { doc: { ...doc, blocos }, id: copia.id };
}

/** Remove o bloco. `null` = é o ÚNICO bloco (o documento precisa de ao menos 1) ou id inexistente. `proximo` = bloco a editar. */
export function removerBloco(doc: DocumentoRelatorio, id: string): { doc: DocumentoRelatorio; proximo: string } | null {
  const i = doc.blocos.findIndex((b) => b.id === id);
  if (i < 0 || doc.blocos.length <= 1) return null;
  const blocos = doc.blocos.filter((b) => b.id !== id);
  return { doc: { ...doc, blocos }, proximo: (blocos[i] ?? blocos[i - 1]).id };
}

/** Título do bloco (vazio volta ao "Bloco N" automático). */
export function renomearBloco(doc: DocumentoRelatorio, id: string, titulo: string): DocumentoRelatorio {
  const t = titulo.trim().slice(0, 120);
  return trocarBloco(doc, id, (b) => ({ ...b, titulo: t || undefined }));
}

export function rotuloDoBloco(doc: DocumentoRelatorio, id: string): string {
  const i = doc.blocos.findIndex((b) => b.id === id);
  return doc.blocos[i]?.titulo?.trim() || `Bloco ${i + 1}`;
}

// ── Desatualizados (derivados: nunca ficam presos) ─────────────────────────────────────────────────────────────────────────

/** Forma canônica da config (validada + normalizada) para comparar "o que foi gerado" × "o que a tela está pedindo agora". */
export function assinaturaConfig(c: ConfigRelatorio): string {
  const v = validarConfig(normalizarConfig(structuredClone(c)));
  return JSON.stringify(v.ok ? v.config : c);
}

/**
 * Blocos que JÁ têm resultado mas cuja config EFETIVA mudou desde a geração. Mudar período/filtros do relatório afeta só os blocos que
 * herdam (a config efetiva dos outros não muda); editar um bloco afeta só ele. Derivado do estado → voltar ao valor antigo "des-desatualiza".
 */
export function desatualizadosDoDocumento(doc: DocumentoRelatorio, resultados: Map<string, ResultadoGerado>): Set<string> {
  const out = new Set<string>();
  for (const b of doc.blocos) {
    const r = resultados.get(b.id);
    if (r && assinaturaConfig(configEfetiva(doc, b)) !== assinaturaConfig(r.config)) out.add(b.id);
  }
  return out;
}

// ── Gerar ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type ItemPlano = { blocoId: string; indice: number; config: ConfigRelatorio };

/** O que "Gerar" executa: a config EFETIVA de cada bloco (na ordem do documento), nunca o documento. `ids` limita a alguns blocos. */
export function planoDeGeracao(doc: DocumentoRelatorio, ids?: readonly string[]): ItemPlano[] {
  return doc.blocos
    .map((b, indice) => ({ blocoId: b.id, indice, config: configEfetiva(doc, b) }))
    .filter((it) => !ids || ids.includes(it.blocoId));
}

/** Valida cada config do plano (mesma regra do motor). `comPrefixo` = "Bloco N: …" no erro (documento com vários blocos). */
export function validarPlano(plano: ItemPlano[], comPrefixo: boolean): { ok: true; plano: ItemPlano[] } | { ok: false; erro: string } {
  const validos: ItemPlano[] = [];
  for (const it of plano) {
    const v = validarConfig(it.config);
    if (!v.ok) return { ok: false, erro: comPrefixo ? `Bloco ${it.indice + 1}: ${v.erro}` : v.erro };
    validos.push({ ...it, config: v.config });
  }
  return { ok: true, plano: validos };
}

/** Falha de UM bloco na geração (os anteriores já foram entregues por `onResultado`). */
export class ErroDeBloco extends Error {
  constructor(public readonly indice: number, public readonly blocoId: string, public readonly causa: unknown) {
    super("falha ao gerar bloco");
  }
}

/**
 * Executa o plano em SEQUÊNCIA (1 chamada por bloco, na ordem). `ativo()` é a guarda de época: se virar falso (outro relatório foi
 * aberto), para antes da próxima chamada e NÃO entrega o resultado que estava em voo. 1ª falha interrompe e lança `ErroDeBloco`.
 */
export async function executarPlano(
  plano: ItemPlano[],
  executar: (config: ConfigRelatorio) => Promise<ResultadoRelatorio>,
  opts: {
    ativo?: () => boolean;
    onResultado?: (blocoId: string, r: ResultadoGerado) => void;
    onProgresso?: (feitos: number, total: number) => void;
  } = {},
): Promise<{ concluidos: number; cancelado: boolean }> {
  const ativo = opts.ativo ?? (() => true);
  let concluidos = 0;
  opts.onProgresso?.(0, plano.length);
  for (const it of plano) {
    if (!ativo()) return { concluidos, cancelado: true };
    let dados: ResultadoRelatorio;
    try {
      dados = await executar(it.config);
    } catch (e) {
      throw new ErroDeBloco(it.indice, it.blocoId, e);
    }
    if (!ativo()) return { concluidos, cancelado: true };
    opts.onResultado?.(it.blocoId, { dados, config: it.config });
    concluidos += 1;
    opts.onProgresso?.(concluidos, plano.length);
  }
  return { concluidos, cancelado: false };
}

// ── Salvar ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * O que vai no `_config` de `relatorio_salvar`: o DOCUMENTO inteiro (envelope `{v,titulo,periodo,filtros,blocos[]}`), com cada bloco
 * normalizado. O título vazio cai no nome dado ao relatório (o servidor exige 1–120 caracteres).
 */
export function montarConfigParaSalvar(doc: DocumentoRelatorio, nome: string): DocumentoRelatorio {
  const c = structuredClone(doc);
  return {
    ...c,
    titulo: (c.titulo.trim() || nome.trim()).slice(0, 120),
    blocos: c.blocos.map((b) => ({ ...b, config: normalizarConfig(b.config) })),
  };
}
