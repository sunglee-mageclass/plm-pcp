// Integração — a TRAVA vista pelas outras telas (F4, spec §6/§8). Estado + campos marcados no retrato → colunas travadas do
// produto. Quem garante é o BANCO (gatilhos trg_zz_integracao_trava*); aqui só o espelho da tela (selo + disabled). PURO,
// exceto `invalidarEstadoSeTravado` (m1, final-review) — helper de efeito colateral pequeno o bastante para não merecer
// arquivo próprio; todo o resto do módulo segue puro.
import type { QueryClient } from "@tanstack/react-query";
import { CAMPO_BY_KEY, ordenarCampos, type CampoKey } from "@/lib/integracao/campos";

export type EstadoModeloIntegracao = {
  estado: "integravel" | "integrado";
  campos: CampoKey[];
  marcadoEm: string | null;
  integradoEm: string | null;
};
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const txt = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function lerEstados(raw: unknown): Record<string, EstadoModeloIntegracao> {
  const out: Record<string, EstadoModeloIntegracao> = {};
  for (const [id, v] of Object.entries(obj(raw))) {
    const o = obj(v);
    if (o.estado !== "integravel" && o.estado !== "integrado") continue;
    out[id] = {
      estado: o.estado,
      campos: ordenarCampos(
        Array.isArray(o.campos) ? o.campos.filter((c): c is string => typeof c === "string") : [],
      ),
      marcadoEm: txt(o.marcado_em),
      integradoEm: txt(o.integrado_em),
    };
  }
  return out;
}
/** Travam SEMPRE (marcados ou não — spec §8, B2/m085): "Tamanho em", SKUs, variantes do espelho e a exclusão. */
export const SEMPRE_TRAVADO = ["tamanho_tipo", "sku", "variantes", "excluir"] as const;
/** Colunas de `modelos` travadas (nomes = chaves do Draft/payload) + as SEMPRE travadas. Inclui `keywords` (`ColunaTravavel`) quando o
 *  campo Keywords está marcado: o Sheet trava o campo e o Salvar o omite (o banco recusa `integracao_travado: keywords`). */
export function colunasTravadas(e: EstadoModeloIntegracao | null | undefined): ReadonlySet<string> {
  if (!e) return new Set();
  const s = new Set<string>(SEMPRE_TRAVADO);
  for (const k of e.campos) {
    const col = CAMPO_BY_KEY.get(k)?.coluna;
    if (col) s.add(col);
  }
  return s;
}
function fmtDia(iso: string | null, tz: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p = new Intl.DateTimeFormat("pt-BR", {
    timeZone: tz,
    day: "2-digit",
    month: "2-digit",
  }).formatToParts(d);
  return `${p.find((x) => x.type === "day")?.value ?? ""}/${p.find((x) => x.type === "month")?.value ?? ""}`;
}
// Fix round 1 (m4/M-4 das revisões) — data null (ou ilegível) NÃO vira "Integrado em — — travado" (dois traços feios,
// parecendo erro): omite o "em <dia>" inteiro e mostra só "Integrado — travado"/"Integrável — travado".
export function textoSelo(e: EstadoModeloIntegracao, tz: string): string {
  const rotulo = e.estado === "integrado" ? "Integrado" : "Integrável";
  const dia = fmtDia(e.estado === "integrado" ? e.integradoEm : e.marcadoEm, tz);
  return dia ? `${rotulo} em ${dia} — travado` : `${rotulo} — travado`;
}
export function textoExcluirTravado(estado: EstadoModeloIntegracao["estado"]): string {
  return estado === "integrado"
    ? "Excluir travado — produto integrado. Só o super admin desfaz a integração (aba Integração)."
    : "Excluir travado — produto integrável. Volte para não integrável (aba Integração) antes de excluir.";
}
export const TEXTO_TRAVA_SHEET =
  "Campos marcados na Integração ficam travados. BOM, CAD, grade de produção, custos e PCP continuam editáveis normalmente.";
// Fix round 1 (m5/M-2 das revisões) — texto ALINHADO com a decisão do dono (P-73): o BOM (cores/tamanhos do Tecido 1,
// grade) continua LIVRE para o INTERNO — só SKUs e "Tamanho em" travam de verdade (a trava de "cores"/"variantes" no
// banco é do ESPELHO comprado, não do BOM). O texto anterior prometia cor/tamanho travados, o que nunca foi verdade
// para o manufaturado — cor/tamanho novo no BOM fica sem SKU até o super admin desfazer a integração.
export const TEXTO_SKU_TRAVADO =
  'SKUs e "Tamanho em" travados pela Integração — mudar cores ou tamanhos no BOM não cria SKU novo até o super admin desfazer.';
export const TEXTO_PRECO_TRAVADO = "Preço travado pela Integração (integrável ou integrado).";

/** m1 (final-review): quando o Salvar falha com 42501 `integracao_travado:*`, o estado local de
 *  `["integracao-estado", tenantId]` estava desatualizado (stale até 30s, ou o produto foi marcado
 *  DEPOIS que a tela abriu). Sem invalidar, o PRÓXIMO Salvar repete o mesmo erro (a trava só é
 *  omitida do payload quando a query estiver fresca). Mirror do guard que já existe em
 *  `usePlanejamentoSave.ts` `onError` — este helper deixa PA/PI/Plan.Produto chamarem a MESMA lógica
 *  em vez de reescrevê-la em cada tela (m1 achou 3 lugares sem o guard).
 *  Sem `tenantId` no filtro (igual ao guard original): invalida QUALQUER `["integracao-estado", *]`
 *  em cache — mais simples e seguro (mesmo o produto sendo de outra loja num cenário exótico, o
 *  refetch é barato e não há efeito colateral de dado). */
export function invalidarEstadoSeTravado(qc: QueryClient, e: unknown): void {
  const err = e as { code?: unknown; message?: unknown; error?: { code?: unknown; message?: unknown }; cause?: { code?: unknown } } | null | undefined;
  const codigo = String(err?.code ?? err?.error?.code ?? err?.cause?.code ?? "");
  const mensagem = String(err?.message ?? err?.error?.message ?? "");
  if (codigo === "42501" && mensagem.startsWith("integracao_travado:")) {
    void qc.invalidateQueries({ queryKey: ["integracao-estado"] });
  }
}

/** Fix round pós-QA (F3) — o erro é um `42501 integracao_travado:*`? PURO, mesma leitura de código/mensagem de
 *  `invalidarEstadoSeTravado` (extraída pra reusar sem duplicar a leitura de `.code`/`.message`/`.error`/`.cause`
 *  nos 3 lugares que agora precisam decidir "foi ESSE erro" antes de tentar reverter o campo travado). */
export function ehErroIntegracaoTravado(e: unknown): boolean {
  const err = e as { code?: unknown; message?: unknown; error?: { code?: unknown; message?: unknown }; cause?: { code?: unknown } } | null | undefined;
  const codigo = String(err?.code ?? err?.error?.code ?? err?.cause?.code ?? "");
  const mensagem = String(err?.message ?? err?.error?.message ?? "");
  return codigo === "42501" && mensagem.startsWith("integracao_travado:");
}

/** Fix round pós-QA (F3) — achado do QA: aba desatualizada (produto travado DEPOIS que o Sheet abriu) só
 *  revertia o rascunho no 2º Salvar. `invalidarEstadoSeTravado` só invalida a query (mensagem original — "pro
 *  PRÓXIMO clique já vir certo"); este helper vai além: REFETCHA de verdade (`refetchQueries`, não só invalida —
 *  precisamos do dado FRESCO agora, não só marcado como stale) e devolve o mapa atualizado direto do cache, pro
 *  chamador poder rodar a MESMA lógica de revert (`resolverTravaAcabado`/`resolverTravaImportado`/
 *  `marcarTamanhoTocado`, cada uma já usada no pré-save) imediatamente, no PRÓPRIO erro — sem esperar a pessoa
 *  clicar Salvar de novo. `getQueriesData` (não `getQueryData`) porque nenhum destes 3 arquivos tem o `tenantId`
 *  em mão neste ponto (mesmo motivo de `invalidarEstadoSeTravado` invalidar por prefixo, sem tenantId no filtro):
 *  casa qualquer entrada `["integracao-estado", *]` — na prática há só uma (a da loja ativa). Sem entrada
 *  nenhuma no cache (query nunca rodou) devolve `{}` — chamador trata como "sem trava conhecida", igual a antes.
 *  Fix round 1 (L-2, review) — `type: "active"` nos DOIS (`refetchQueries` E `getQueriesData`): sem isto, um
 *  super admin que trocou de loja na mesma sessão (`gcTime` de 5min mantém a entrada da loja anterior INATIVA
 *  no cache) tinha essa entrada antiga refeita pela MESMA `queryFn` — que roda sob o tenant ATUAL da sessão —
 *  "envenenando" a chave da loja A com o mapa de travas da loja B, e `getQueriesData` (sem filtro) podia achar
 *  essa entrada ANTIGA (ordem de inserção) em vez da ativa. Restrito a queries ATIVAS (só a da loja realmente
 *  aberta agora), replica o comportamento do `invalidateQueries` anterior (default `refetchType: "active"`),
 *  que nunca tocava chaves inativas. */
export async function estadoIntegracaoFresco(qc: QueryClient): Promise<Record<string, EstadoModeloIntegracao>> {
  await qc.refetchQueries({ queryKey: ["integracao-estado"], type: "active" });
  const entradas = qc.getQueriesData<Record<string, EstadoModeloIntegracao>>({ queryKey: ["integracao-estado"], type: "active" });
  return entradas.find(([, dado]) => !!dado)?.[1] ?? {};
}
