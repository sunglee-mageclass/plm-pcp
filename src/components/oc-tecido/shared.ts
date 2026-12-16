import { format, parseISO } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { labelVarianteRow } from "@/lib/variante";
import { brl } from "@/lib/format";
import { ENTRADA_VAZIA, type EntradaDado } from "@/lib/entrada-sugestoes";

export const BUCKET = "oc-tecido";

/** Rótulo padrão da variante de tecido: "nome comercial - cor - apelido" (fonte única
 * em @/lib/variante). Mantido aqui como reexport pela ergonomia dos componentes de OC. */
export const labelVariante = labelVarianteRow;

export type OCStatus = "encomendado" | "recebido";
// Abas da tela OC Tecido: os status de OC + a aba "Estoque" (3ª aba = posição de estoque).
export type OcTecidoTab = OCStatus | "estoque" | "rolos";

export type Empresa = {
  id: string;
  nome_fantasia: string;
  // Embed to-many (FK sem UNIQUE): representantes da empresa p/ o Select opcional.
  representantes?: { id: string; nome: string | null }[] | null;
};
export type Colab = { id: string; nome: string; tipo: string };
export type Artigo = {
  id: string; nome: string; empresa_id: string | null;
  preco: number | null; rendimento: number | null;
  unidade_medida: string | null;
};
export type Variante = {
  id: string; artigo_id: string;
  nome_variante: string | null; codigo_variante: string | null;
  preco?: number | null;
  cor?: { nome: string | null } | null;
  apelido?: { nome: string | null } | null;
};
export type OCItem = {
  id: string;
  oc_tecido_id: string | null;
  artigo_id: string | null;
  artigo_numero: number | null;
  variante_tecido_id: string | null;
  quantidade_pedida: number | null;
  quantidade_recebida: number | null;
  rendimento: number | null;
  cancelado: boolean | null;
};
export type OC = {
  id: string;
  numero_pedido: string | null;
  responsavel_id: string | null;
  responsavel_nome: string | null;
  empresa_id: string | null;
  representante_id: string | null;
  data_pedido: string | null;
  data_prevista_entrega: string | null;
  data_entrega: string | null;
  prazo_pagamento: string | null;
  quantidade_prazos: number | null;
  modelo_sugerido_url: string | null;
  anexo_pedido_url: string | null;
  nf_url: string | null;
  etiqueta_lavagem_urls: string[] | null;
  etiqueta_lavagem_url_1: string | null;
  etiqueta_lavagem_url_2: string | null;
  observacoes_entrega: string | null;
  observacoes_defeitos: string | null;
  status: string | null;
  valor_previsto_total: number | null;
  valor_real_total: number | null;
  // Responsável pelo recebimento (seção 4) — espelha o par responsavel_id/nome do pedido.
  recebimento_responsavel_id: string | null;
  recebimento_responsavel_nome: string | null;
  // Data da Nota de Entrada (spec 2026-09-24): base do vencimento; vazia em OC recebida = vencimento provisório.
  data_nota_entrada?: string | null;
  // Entrada (campo de texto + coleção/subcoleção/mês/ano escolhidos nas sugestões; migration 20261231250000). Opcionais: OC de cache antigo não as tem.
  entrada?: string | null;
  entrada_colecao_id?: string | null;
  entrada_colecao?: string | null;
  entrada_subcolecao?: string | null;
  entrada_mes?: number | null;
  entrada_ano?: string | null;
};

export type ParcelaRecebimento = { data: string; recebido: boolean };

export type Draft = {
  numero_pedido: string;
  responsavel_id: string | null;
  responsavel_nome: string;
  empresa_id: string | null;
  representante_id: string | null;
  data_pedido: string;
  data_prevista_entrega: string;
  prazo_pagamento: string;
  quantidade_prazos: number;
  // Entrada: UMA chave-objeto (texto + dado escolhido) — o `touched`/`mergeDraft` a tratam como UM campo: 2 pessoas mexendo = 1 conflito "Entrada".
  // O payload do Salvar achata nas 6 colunas `entrada*` (`payloadEntrada`).
  entrada: EntradaDado;
  observacoes_entrega: string;
  observacoes_defeitos: string;
  data_entrega: string;
  data_nota_entrada: string; // ISO yyyy-MM-dd ou "" (sem data)
  anexo_pedido_url: string | null;
  modelo_sugerido_url: string | null;
  nf_url: string | null;
  nfs: { url: string; data?: string }[]; // várias Notas Fiscais (nf_url = a primeira)
  parcelas_recebimento: ParcelaRecebimento[];
  // Responsável pelo recebimento (opcional) — mesmo padrão do Responsável do pedido.
  recebimento_responsavel_id: string | null;
  recebimento_responsavel_nome: string;
};

export type ItemDraft = {
  tempId: string;
  id?: string;
  artigo_numero: 1 | 2;
  artigo_id: string | null;
  variante_tecido_id: string;
  quantidade_pedida: number;
  quantidade_recebida: number | null;
  // Rendimento (m/kg) específico desta OC. Quando null, cai no rendimento do
  // artigo (cadastro). Só relevante para artigos em kg.
  rendimento: number | null;
  cancelado: boolean;
  // Preço unitário desta compra (Fase A — a OC dita o preço). Default = preço atual da variante.
  preco: number | null;
  // CQ de Tecido (modo OC) como RASCUNHO no item — entra no Salvar da OC (não grava na hora). Opcionais: linha nova / carga antiga não têm.
  // `cq_tocado` = o CQ deste item foi editado nesta sessão (só então as chaves cq_* vão no `_itens` do salvar_oc_tecido; ver CqTecido.tsx).
  cq_ok?: boolean;
  cq_alerta_status?: string;
  cq_observacao?: string;
  cq_tocado?: boolean;
};

// Um rolo destrinchado no recebimento (modo Só Rolo). Antes era só a quantidade
// (string); agora guarda código + ids + CQ + observação para recarregar a OC
// recebida destrinchada e editar o CQ por rolo.
export type RoloEntry = {
  qtd: string;             // quantidade na unidade do artigo
  codigo?: string | null;  // rolo_codigo (nomenclatura automática, após criado)
  roloId?: string;         // ocs_tecido.id do rolo
  roloItemId?: string;     // ocs_tecido_itens.id do rolo (onde vivem os cq_*)
  cq_ok?: boolean;
  cq_alerta?: boolean;     // cq_alerta_status === 'alertado'
  cqStatus?: string;       // cq_alerta_status cru (alertado/trocado/cancelado/…) p/ badge
  cancelado?: boolean;     // rolo cancelado (fora do estoque)
  usado?: boolean;         // rolo já consumido (corte) — não pode editar/cancelar/trocar
  obs?: string;            // cq_observacao do rolo
  cq_tocado?: boolean;     // rolo EXISTENTE com CQ editado nesta sessão (rascunho): só então vai no `_cq_rolos` do Salvar da OC
};

export function emptyDraft(): Draft {
  return {
    numero_pedido: "",
    responsavel_id: null,
    responsavel_nome: "",
    empresa_id: null,
    representante_id: null,
    data_pedido: format(new Date(), "yyyy-MM-dd"),
    data_prevista_entrega: "",
    prazo_pagamento: "",
    quantidade_prazos: 1,
    entrada: { ...ENTRADA_VAZIA }, // cópia: a constante é congelada e o rascunho é mutável por cópia
    observacoes_entrega: "",
    observacoes_defeitos: "",
    data_entrega: "",
    data_nota_entrada: "",
    anexo_pedido_url: null,
    modelo_sugerido_url: null,
    nf_url: null,
    nfs: [],
    parcelas_recebimento: [{ data: "", recebido: false }],
    recebimento_responsavel_id: null,
    recebimento_responsavel_nome: "",
  };
}

// ── Conta ÚNICA do valor/metragem por item (redesign ago/2026) ──
// Usada pelo total da tabela de recebimento (OcTecidoCalculos), pelos totais da
// OC (OcDialog) e pelo box "TOTAL PREVISTO" vivo da seção Tecidos — não duplicar.
export function precoItem(it: Pick<ItemDraft, "preco" | "artigo_id">, artigoMap: Record<string, Artigo>): number {
  return it.preco ?? (it.artigo_id ? artigoMap[it.artigo_id]?.preco : null) ?? 0;
}
/** Metragem pedida do item (kg → metros via rendimento do item, fallback cadastro). */
export function metragemPedidaItem(it: ItemDraft, artigoMap: Record<string, Artigo>): number {
  const a = it.artigo_id ? artigoMap[it.artigo_id] : null;
  if (!a) return 0;
  const rend = Number(it.rendimento ?? a.rendimento ?? 0);
  return a.unidade_medida === "kg" ? it.quantidade_pedida * rend : it.quantidade_pedida;
}

export function fmtMoney(v: number | null | undefined) {
  if (v == null || isNaN(v as number)) return "—";
  return brl(v);
}
export function fmtDate(v: string | null | undefined) {
  if (!v) return "—";
  try { return format(parseISO(v), "dd/MM/yyyy"); } catch { return v; }
}
export async function uploadFile(file: File, prefix: string) {
  const { tenantPrefix, sanitizeStorageName } = await import("@/lib/storage-tenant");
  const tenant = await tenantPrefix();
  const path = `${tenant}/${prefix}/${crypto.randomUUID()}-${sanitizeStorageName(file.name)}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
  if (error) throw error;
  return path;
}

/**
 * Quais chaves do rascunho mudaram entre `prev` e `next` — a regra do `setDraftTracked` da tela (referência, `!==`, por chave): o que sai daqui entra em
 * `touched` do merge colaborativo. A Entrada é UMA chave-objeto, então QUALQUER mudança do texto ou do dado escolhido (objeto novo) dá um só "entrada".
 */
export function chavesTocadas(prev: Draft, next: Draft): string[] {
  return (Object.keys(next) as (keyof Draft)[]).filter((k) => next[k] !== prev[k]).map(String);
}

/**
 * O rascunho COMO O SERVIDOR O TERÁ depois do Salvar. Hoje só a Entrada: `aplicarSugestao` termina o texto com um espaço e o payload o apara
 * (`payloadEntrada`; o servidor ainda faz `btrim`). Sem isto o "há mudanças" acenderia sozinho por causa do espaço final, e depois do Salvar a base do
 * merge (texto com espaço) divergiria do que o servidor devolve (texto aparado) — o eco do próprio save viraria "Alguém salvou agora". Mesma
 * referência quando não há o que aparar (sem churn de identidade).
 */
export function draftComoSalvo(d: Draft): Draft {
  const e = d.entrada;
  if (!e || typeof e.texto !== "string") return d;
  const texto = e.texto.trim();
  return texto === e.texto ? d : { ...d, entrada: { ...e, texto } };
}
