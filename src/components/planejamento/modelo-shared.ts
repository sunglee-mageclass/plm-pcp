// Tipos/helpers compartilhados entre a página do Planejamento
// (`criacao.planejamento.tsx`) e o detalhe do card (`PlanejamentoDetail.tsx`).
// Extraído (refactor 2026-08-25) do arquivo monolítico da rota — código MOVIDO
// sem mudança de comportamento. Nada aqui importa de `PlanejamentoDetail` nem da
// rota (evita ciclo de import).
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { subirComIrmaSePdf } from "@/lib/pdf-para-imagem";
import { type StatusTone } from "@/components/shared/StatusBadge";
import { STATUS_PLANEJAMENTO, rotuloStatusExibido, statusExibido, type StatusExibido } from "@/lib/status-planejamento";
import { type CustoSimInput } from "@/lib/preco";
import { colaboradoresDoServidor, type LinhaColaborador } from "@/lib/equipe/colaboradores";

export const BUCKET = "modelos";

export type Opt = { id: string; nome: string };
export type CatOpt = { id: string; nome: string; grupo_id: string | null };
export type ArtigoOpt = { id: string; nome: string; unidade_medida: string | null; preco_por_metro: number | null };
export type LinhaOpt = { id: string; nome: string; markup: number | null; markup_min: number | null; markup_max: number | null };
export type SubOpt = { id: string; nome: string; categoria_id: string | null };

// `color` = badge tonalizado (bg claro + texto escuro; passa WCAG AA, ao contrário do
// -500 + branco de antes ~2:1) p/ onde o status aparece como badge (ex.: diálogo/detalhe).
// `border` = faixa esquerda do card no Planejamento: o status vira a BORDA do card (não
// ocupa linha de texto). Cor-só p/ scan; o label vai no `title`/tooltip do card.
// `color` = badge tonalizado (usado no diálogo/detalhe; passa WCAG AA). `border` = faixa
// esquerda do card no Planejamento: o status vira a BORDA (não gasta linha); o label vai
// no `title`/tooltip do card (desktop). Cor da borda como sinal principal (decisão do dono).
// Dez/2026 (Status/Lacrado): os 4 status vêm da lista ÚNICA `STATUS_PLANEJAMENTO` (`@/lib/status-planejamento`) — valor, rótulo e ORDEM; aqui só se
// acrescenta o tom/borda de cada um. O valor gravado `planejado` NÃO mudou (só o nome na tela: "Em desenvolvimento"). O índice 0 segue
// `em_planejamento` (`statusMeta` cai nele quando o status é nulo/desconhecido).
// "Lacrado" é o 5º status EXIBIDO (derivado de `modelos.lacrado`, nunca gravado em `status_planejamento`): tem tom/borda próprios aqui, mas NÃO entra em `STATUS_OPTS`
// (a lista do Select da seção 1 e do BulkEdit segue com os 4 — só o botão Fechar lacra). Cor própria: verde CHEIO (emerald-700 + branco, AA ~5,5:1), coerente com a
// borda verde do card e diferente do Aprovado (verde suave); o `className` vence o fundo/texto do tom `success` (o `StatusBadge` junta com `cn`/twMerge).
const BORDA_LACRADO = "border border-l-4 border-emerald-500";
export type StatusMeta = { value: StatusExibido; label: string; tone: StatusTone; border: string; className?: string };
export const STATUS_TOM: Record<StatusExibido, { tone: StatusTone; border: string; className?: string }> = {
  em_planejamento: { tone: "warning", border: "border-l-amber-500" },
  planejado: { tone: "info", border: "border-l-sky-500" },
  aprovado: { tone: "success", border: "border-l-emerald-500" },
  lacrado: { tone: "success", border: BORDA_LACRADO, className: "bg-emerald-700 text-white" },
  reprovado: { tone: "danger", border: "border-l-red-500" },
};
export const STATUS_OPTS = STATUS_PLANEJAMENTO.map((s) => ({ value: s.value, label: s.label, ...STATUS_TOM[s.value] }));
export const statusMeta = (s: string | null) => STATUS_OPTS.find((o) => o.value === s) ?? STATUS_OPTS[0];
const META_LACRADO: StatusMeta = { value: "lacrado", label: rotuloStatusExibido(null, true, null), ...STATUS_TOM.lacrado };
/** Selo de um VALOR EXIBIDO (os 4 gravados + "lacrado"). ⚠️ `statusMeta("lacrado")` NÃO serve: cai no índice 0 e mostra "Em planejamento" sem erro nenhum. */
export const statusMetaPorValor = (v: string): StatusMeta => (v === "lacrado" ? META_LACRADO : statusMeta(v));
/** Selo do card/linha pelo status EXIBIDO: lacrado vira "Lacrado" (verde cheio), Reprovado vence o lacre (no Planejamento OU só no kanban: `statusDesenvolvimento`), o resto = `statusMeta` de antes (valor desconhecido cai em Em planejamento). */
export const statusMetaExibido = (
  status: string | null | undefined,
  lacrado: boolean | null | undefined,
  statusDesenvolvimento: string | null | undefined,
): StatusMeta => statusMetaPorValor(statusExibido(status, lacrado, statusDesenvolvimento));
// Card LACRADO (dono, dez/2026): SÓ a borda do lacrado, toda VERDE (lacrado vem depois de aprovado) — faixa grossa à esquerda (como a do
// Status) e fina em cima, embaixo e à direita —, na lista do Planejamento e no quadro do Desenvolvimento. Ela SUBSTITUI a faixa colorida do
// Status (as duas juntas se sobrepunham); o Status segue no selo de texto do card. Não lacrado = a borda de sempre da tela (`normal`).
export const bordaCardLacrado = (lacrado: boolean | null | undefined, normal: string) =>
  lacrado === true ? BORDA_LACRADO : normal;

export const numOr0 = (v: any) => Number(v ?? 0) || 0;

export async function uploadFile(file: File, prefix: string) {
  const { tenantPrefix, sanitizeStorageName } = await import("@/lib/storage-tenant");
  const tenant = await tenantPrefix();
  const path = `${tenant}/${prefix}/${crypto.randomUUID()}-${sanitizeStorageName(file.name)}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
  if (error) throw error;
  await subirComIrmaSePdf(BUCKET, path, file);
  return path;
}

export function useOpts(table: string, key = "nome") {
  return useQuery({
    queryKey: ["opt", table, key],
    queryFn: async () => {
      const { data, error } = await supabase.from(table as any).select(`id, ${key}`).order(table === "meses" ? "ordem" : key);
      if (error) throw error;
      return (data ?? []).map((r: any) => ({ id: r.id, nome: r[key] })) as Opt[];
    },
  });
}

const _cache = new Map<string, { url: string; exp: number }>();
export function useSignedUrlBucket(path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!path) { setUrl(null); return; }
    const key = `${BUCKET}:${path}`;
    const cached = _cache.get(key);
    const now = Date.now();
    if (cached && cached.exp > now + 60_000) { setUrl(cached.url); return; }
    supabase.storage.from(BUCKET).createSignedUrl(path, 3600).then(({ data }) => {
      if (!alive || !data?.signedUrl) return;
      _cache.set(key, { url: data.signedUrl, exp: now + 3600_000 });
      setUrl(data.signedUrl);
    });
    return () => { alive = false; };
  }, [path]);
  return url;
}

export type Draft = {
  nome: string;
  ref: string;          // REF do modelo — editável na seção "Desenvolvimento" a partir da etapa configurada (refCampoVisivel); fora disso só exibida (inv. #11)
  estilista_id: string | null;
  linha_id: string | null;
  colecao: string;
  colecao_id: string | null;
  subcolecao: string;
  semana: string;
  mes_id: string | null;
  ano_id: string | null;
  categoria_principal_id: string | null;
  subcategoria1_id: string | null;
  subcategoria2_id: string | null;
  origem: string;
  preco_venda: number | null;
  preco_atacado: number | null;
  markup_editado: number | null;
  data_lancamento: string | null;
  data_lancamento_real: string | null;
  tecidos_planejados: string[];
  status_planejamento: string;
  croqui_url: string;
  desenho_tecnico_url: string;
  fotos_modelo: string[];
  fotos_referencia: string[];
  observacoes_gerais: string;
  observacoes_mao_obra: string;
  versao: number;
  modelo_base_id: string | null;
  custo_simulado: CustoSimInput;
  // ── F3.1 — campos vindos do Desenvolvimento (as MESMAS colunas de `modelos` que o Sheet do Dev grava).
  // Aqui: VER com canView("criacao_desenvolvimento"), EDITAR com canEdit (decisão F3 #8) e travados após
  // Enviar à Explosão (decisão F3 #1). Datas/textos vazios = "" (o Salvar manda NULL — aplicarRegrasCamposDev).
  // A etapa (`status_desenvolvimento`) NÃO entra no Draft: muda só pelo "Mover para…" do selo.
  // LEGADO (Cronograma & Pilotos dinâmico, dez/2026): as 7 chaves de pessoa/data de piloto (modelista_id, piloteiro1-3_id,
  // data_piloto1-3) seguem no Draft SÓ para o Sheet antigo do Dev (oculto atrás de SHEET_DEV_SOMENTE_LEITURA=false) continuar
  // compilando. O editor VIVO (Planejamento) NÃO as usa: edita `colaboradores` (abaixo) e o Salvar NÃO as envia (o servidor recusa).
  modelista_id: string | null;
  piloteiro1_id: string | null;
  piloteiro2_id: string | null;
  piloteiro3_id: string | null;
  data_piloto1: string;
  data_piloto2: string;
  data_piloto3: string;
  // Equipe do card (tabela filha `modelo_colaboradores`): N linhas tipo → colaborador → data, na ordem da tela. Estado COMPLETO no
  // Salvar (`_colaboradores` de `salvar_card_planejamento`). Hidrata do embed `modelo_colaboradores` do `select` do card.
  colaboradores: LinhaColaborador[];
  data_desenho_tecnico: string;
  data_aprovacao: string;
  observacoes_tecnicas: string;
  /** Molde (seção "Modelista", dez/2026): texto livre, UM por produto (`modelos.molde text`, NULL = vazio; "" no Draft = vazio, o Salvar apara e manda NULL).
   *  É do Desenvolvimento (mesma permissão/trava da Equipe) — fica em `CAMPOS_DEV_DRAFT`. */
  molde: string;
  motivo_cancelamento: string;
  ficha_medida_url: string;
  // Campo NOVO (dono, 22/set): texto longo no fim da seção 1. Coluna `modelos.descricao_produto`
  // (migration 20260930180000) — fora do types.ts até regenerar; o Draft é tipo próprio.
  descricao_produto: string;
  // F3.2 (BOM no Sheet unificado): colunas do Desenvolvimento editadas nas seções Grade
  // (proporções por tamanho) e Preço e Custos (custos adicionais por peça). Mesmas colunas que o
  // Dev grava (ModeloDetailPanel.tsx:1909-1931) — o merge 3-vias passa a cobri-las. Estão na lista
  // ÚNICA `CAMPOS_DEV_DRAFT` (helpers.ts).
  proporcoes: Record<string, number>;
  custos_adicionais: { descricao: string; valor: number }[];
  // F3.6 (seção "4. Códigos", F3.5b do SKU): "Tamanho em" do card — coluna `modelos.tamanho_tipo` da F3.5a
  // (`letra`|`numero`). SEM padrão da LOJA (nada na Config) — decisão P-25 do dono (25/set 14:57): todo produto
  // NASCE marcado em Letra e pode trocar para Número; legado/NULL também migra p/ "letra" (T6, no banco). O
  // Draft nunca fica NULL — `draftFromModeloRow` normaliza qualquer valor estranho (NULL/legado) p/ "letra".
  // Grava no Salvar (campo do Planejamento).
  tamanho_tipo: "letra" | "numero";
  // F3.6 (Parte B — spec 2026-09-25 §5.2; migration 20261005100000): campos NOVOS do Planejamento (seção 1 e Preço e Custos).
  // NULL = automático (P-146/P-155 B: Título = o herdado da versão anterior na v2+, nome em título + " | " + loja na v1;
  // Preço anterior = o preço de venda gravado da versão anterior na v2+, o próprio preço digitado na v1) ou vazio
  // (Peso/medidas/NCM). Não são do Dev (fora de CAMPOS_DEV_DRAFT). Fora do types.ts até regenerar — o Draft é tipo próprio.
  titulo_pagina: string | null;
  // Keywords (SEO) do produto — NULL (ou vazio) = herda AO VIVO o padrão da loja (`tenant_config.keywords`); texto = próprio do produto.
  keywords: string | null;
  peso_kg: number | null;
  comprimento_cm: number | null;
  largura_cm: number | null;
  altura_cm: number | null;
  ncm: string | null;
  preco_anterior: number | null;
};
export const emptyDraft = (): Draft => ({
  nome: "", ref: "", estilista_id: null, linha_id: null, colecao: "", colecao_id: null, subcolecao: "", semana: "", mes_id: null, ano_id: null,
  categoria_principal_id: null,
  subcategoria1_id: null, subcategoria2_id: null, origem: "interno", preco_venda: null, preco_atacado: null, markup_editado: null, data_lancamento: null, data_lancamento_real: null,
  tecidos_planejados: [],
  status_planejamento: "em_planejamento", croqui_url: "", desenho_tecnico_url: "", fotos_modelo: [], fotos_referencia: [],
  observacoes_gerais: "",
  observacoes_mao_obra: "",
  versao: 1, modelo_base_id: null,
  custo_simulado: {},
  modelista_id: null, piloteiro1_id: null, piloteiro2_id: null, piloteiro3_id: null,
  data_piloto1: "", data_piloto2: "", data_piloto3: "", colaboradores: [], data_desenho_tecnico: "", data_aprovacao: "",
  observacoes_tecnicas: "", molde: "", motivo_cancelamento: "", ficha_medida_url: "",
  descricao_produto: "",
  proporcoes: {},
  custos_adicionais: [],
  tamanho_tipo: "letra",
  titulo_pagina: null, keywords: null, peso_kg: null, comprimento_cm: null, largura_cm: null, altura_cm: null, ncm: null, preco_anterior: null,
});

// Colab (spec 2026-08-03, Task 2 — adoção Plan. Produto). Extraída como função PURA (era
// montada inline dentro do queryFn, com side-effects de setState no meio — o queryFn roda em
// TODO refetch, não só na 1ª carga, então cada refetch em background sobrescrevia o rascunho
// do usuário às cegas: o mesmo bug de fundo que o piloto OC Tecido corrigiu). Serve tanto a
// semeadura (1ª carga) quanto o "fresh" do merge 3-vias (refetch/Realtime/retry P0409).
export function draftFromModeloRow(data: any): Draft {
  return {
    nome: data.nome ?? "",
    ref: data.ref ?? "",
    estilista_id: data.estilista_id,
    linha_id: data.linha_id ?? null,
    colecao: data.colecao ?? "",
    colecao_id: data.colecao_id ?? null,
    subcolecao: data.subcolecao ?? "",
    semana: data.semana ?? "",
    mes_id: data.mes_id,
    ano_id: data.ano_id,
    categoria_principal_id: data.categoria_principal_id,
    subcategoria1_id: data.subcategoria1_id ?? null,
    subcategoria2_id: data.subcategoria2_id ?? null,
    origem: data.origem ?? "interno",
    preco_venda: data.preco_venda ?? null,
    preco_atacado: data.preco_atacado ?? null,
    markup_editado: data.markup_editado ?? null,
    data_lancamento: data.data_lancamento ?? null,
    data_lancamento_real: data.data_lancamento_real ?? null,
    tecidos_planejados: data.tecidos_planejados ?? [],
    status_planejamento: data.status_planejamento ?? "em_planejamento",
    croqui_url: data.croqui_url ?? "",
    desenho_tecnico_url: data.desenho_tecnico_url ?? "",
    fotos_modelo: data.fotos_modelo ?? [],
    fotos_referencia: data.fotos_referencia ?? [],
    observacoes_gerais: data.observacoes_gerais ?? "",
    observacoes_mao_obra: data.observacoes_mao_obra ?? "",
    versao: data.versao ?? 1,
    modelo_base_id: data.modelo_base_id ?? null,
    custo_simulado: (data.custo_simulado ?? {}) as CustoSimInput,
    modelista_id: data.modelista_id ?? null,
    piloteiro1_id: data.piloteiro1_id ?? null,
    piloteiro2_id: data.piloteiro2_id ?? null,
    piloteiro3_id: data.piloteiro3_id ?? null,
    data_piloto1: data.data_piloto1 ?? "",
    data_piloto2: data.data_piloto2 ?? "",
    data_piloto3: data.data_piloto3 ?? "",
    colaboradores: colaboradoresDoServidor(data.modelo_colaboradores),
    data_desenho_tecnico: data.data_desenho_tecnico ?? "",
    data_aprovacao: data.data_aprovacao ?? "",
    observacoes_tecnicas: data.observacoes_tecnicas ?? "",
    molde: data.molde ?? "",
    motivo_cancelamento: data.motivo_cancelamento ?? "",
    ficha_medida_url: data.ficha_medida_url ?? "",
    descricao_produto: data.descricao_produto ?? "",
    proporcoes: (data.proporcoes ?? {}) as Record<string, number>,
    custos_adicionais: (data.custos_adicionais ?? []) as { descricao: string; valor: number }[],
    tamanho_tipo: tamanhoTipoNormalizado(data.tamanho_tipo),
    titulo_pagina: data.titulo_pagina ?? null,
    // '' / só-espaços do banco = HERDADO (o servidor lê `nullif(btrim(keywords),'')`) → NULL no Draft (senão o Sheet mostraria vazio
    // enquanto a API/Export entregam o padrão da loja). Texto próprio fica como está.
    keywords: (data.keywords ?? "").trim() === "" ? null : data.keywords,
    peso_kg: data.peso_kg ?? null,
    comprimento_cm: data.comprimento_cm ?? null,
    largura_cm: data.largura_cm ?? null,
    altura_cm: data.altura_cm ?? null,
    ncm: data.ncm ?? null,
    preco_anterior: data.preco_anterior ?? null,
  };
}

// Rodada 2 (Minor 5) — extraído de dentro de `draftFromModeloRow` p/ ser a MESMA função usada por quem precisa do
// "Tamanho em" SALVO fora do Draft (ex.: `tamanhoTipoSalvo` em PlanejamentoDetail.tsx, comparado contra o rascunho
// p/ travar o Regerar) — evita reimplementar a regra "qualquer coisa ≠ 'numero' vira 'letra'" inline em 2 lugares.
/** P-25 (dono 25/set) — qualquer valor que não seja "numero" vira "letra" (NULL do legado, valor estranho, etc.);
 *  a migration T6 já move o legado NULL para "letra" no banco, isto é só a rede de proteção no front. */
export function tamanhoTipoNormalizado(v: unknown): "letra" | "numero" {
  return v === "numero" ? "numero" : "letra";
}
