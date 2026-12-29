// F3.3 — numeração "N." e selos de completude de TODAS as seções do Sheet unificado (mockup gen_main.py:31-106 e
// gen_rest.py:9-26; adiados da F3.1 — plano F3.1 §7 T2). MAPA PRÓPRIO seção→condições (decisão travada 8: o catálogo
// `kanban-condicoes.ts` e o `CondicaoSecao` seguem as chaves do acordeão do Dev e NÃO mudam). As 4 seções do BOM seguem
// com `selos-bom.ts` (F3.2). Regras do Dev: `reqBadge` (ModeloDetailPanel.tsx:1644-1677) e os selos informativos
// (:2793-2795 Informações, :2837-2838 Prova, :2886-2890 CAD, :3068-3072 Anexos). Puro — planejamento-selos-secoes.test.ts.
import { brl, fmtNum } from "@/lib/format";
import { seloDeSecao, seloPorChaves, type SeloSecao } from "./selos-bom";

export type SecaoSheetKey =
  | "info" | "desenvolvimento" | "modelista" | "codigos" | "prova"
  | "tecidos" | "aviamentos" | "insumos" | "grade" | "cad"
  | "tecidos_novo" | "insumos_novo" | "mao_obra_novo" | "preco" | "produto_acabado" | "grade_revenda"
  | "peca_teste" | "anexos" | "observacoes" | "lancamento" | "relacionado";

/** Ordem do mockup aprovado (gen_main.py:106) + F3.6 (spec 2026-09-25 §5.1): "Códigos" logo depois de "Desenvolvimento"
 *  + "Tecidos" do Dialog e as 2 seções da revenda onde o JSX as põe.
 *  11/dez/2026 (dono): a seção "Coleção" SAIU — os 6 campos dela moram dentro de "Informações Gerais do Produto" (`ColecaoCampos`),
 *  e a numeração se refaz sozinha (Desenvolvimento = 2, Códigos = 3, …).
 *  Dez/2026: a seção "Modelista" (lista de modelistas + Molde) entra logo DEPOIS de "Desenvolvimento" (e antes de "Códigos").
 *  F3.6: a "Mão de obra" saiu da ordem (entrou na tabela de "Preço e Custos"); "mao_obra_novo" = a MO do Dialog
 *  "Novo Modelo" (sem número — R1/R18). */
export const ORDEM_SECOES_SHEET: readonly SecaoSheetKey[] = [
  "info", "desenvolvimento", "modelista", "codigos", "prova", "tecidos", "aviamentos", "insumos", "grade", "cad",
  "tecidos_novo", "insumos_novo", "mao_obra_novo", "preco", "peca_teste", "produto_acabado", "grade_revenda", "anexos", "observacoes", "lancamento", "relacionado",
];

/** Dialog "Novo Modelo": o mockup aprovado numera SÓ a seção 1 (gen_novo.py:13-20 — ruling R7 do G-plano F3.3: seguir o mockup); Tecidos,
 *  Mão de obra e Anexos aparecem SEM número. Desde 11/dez/2026 a Coleção é parte da seção 1 — o Dialog numera só "1. Informações Gerais do Produto". */
const SECOES_NUMERADAS_DIALOG_NOVO: ReadonlySet<SecaoSheetKey> = new Set<SecaoSheetKey>(["info"]);

/** Numeração DINÂMICA: 1..N só nas seções visíveis (mesma regra do `secNum` do Dev, :1620-1629). No Dialog "Novo Modelo"
 *  (`dialogNovo`), só as do mockup (acima) — as demais ficam sem número (`undefined` ⇒ a `Secao` não mostra "N."). */
export function numerarSecoes(
  visiveis: ReadonlySet<SecaoSheetKey>,
  opts?: { dialogNovo?: boolean },
): Partial<Record<SecaoSheetKey, number>> {
  const out: Partial<Record<SecaoSheetKey, number>> = {};
  let n = 0;
  for (const k of ORDEM_SECOES_SHEET) {
    if (!visiveis.has(k)) continue;
    if (opts?.dialogNovo && !SECOES_NUMERADAS_DIALOG_NOVO.has(k)) continue;
    out[k] = ++n;
  }
  return out;
}

/** Seção do Sheet → condições do catálogo cujo requisito vira o selo (as do Dev "s1" se dividem em Informações/Desenvolvimento — a Coleção
 *  é parte de Informações desde 11/dez/2026; as do BOM ficam em `CONDICOES_SECAO_BOM`). `lancado` fica fora (o próprio catálogo desaconselha). */
export const CONDICOES_SECAO_SHEET: Partial<Record<SecaoSheetKey, readonly string[]>> = {
  // 11/dez/2026: `linha_definida` e `colecao_preenchida` eram da seção "Coleção" — os campos agora moram na seção 1, então o aviso âmbar
  // "falta …" delas aparece no cabeçalho DESTA seção. Deploy D Item 3: todos os demais campos da seção 1 também viram selo aqui.
  info: [
    "categoria_definida", "subcategoria1_definida", "subcategoria2_definida", "estilista_definido", "linha_definida", "colecao_preenchida",
    "subcolecao_preenchida", "lancamento_semana_preenchido", "mes_definido", "ano_definido",
    "ncm_preenchido", "titulo_pagina_preenchido", "keywords_preenchidas", "descricao_produto_preenchida",
    "peso_preenchido", "dimensoes_preenchidas", "lacrado_fechado",
  ],
  // Dez/2026: "Modelista definido" mudou para a seção própria "Modelista" (o aviso âmbar "falta modelista" aparece no cabeçalho DELA).
  desenvolvimento: ["piloteiro_definido", "data_desenho_tecnico", "data_aprovacao"],
  modelista: ["modelista_definido", "molde_preenchido"],
  codigos: ["ref_preenchida", "skus_gerados"],
  cad: ["cad_preenchido"],
  // Pós-F: o requisito "Ajustes resolvidos" mora na seção Ajustes na Prova, mas o selo dela é só o contador `SeloProvaBadge`/`seloProva` (nenhum selo de requisito: o contador já diz "N abertos"). Esta linha só alimenta o alvo do corvo (`alvos.ts`).
  prova: ["ajustes_prova_resolvidos"],
  // F3.6 (spec 2026-09-25 §5.3) — a MO mora dentro de "Preço e Custos": as condições dela viram requisito DESTA seção.
  preco: [
    "preco_venda_preenchido", "preco_atacado_preenchido", "preco_anterior_preenchido",
    "custo_fechado", "preco_varejo_fechado", "preco_atacado_fechado",
    "servico_aprovado", "servico_mo_decidido", "servico_mo_preenchido",
  ],
  // R9 (T6) — Peça Teste: o requisito "Peça teste aprovada" vira o selo DESTA seção (que ainda mostra "N de M aprovadas").
  peca_teste: ["peca_teste_aprovada"],
  anexos: ["anexo_croqui", "desenho_tecnico_anexado", "anexo_modelo", "fotos_referencia_anexadas", "ficha_medida_anexada", "shooting_feito"],
  lancamento: ["data_lancamento_preenchida", "data_lancamento_real_preenchida"],
};

function seloRequisito(secao: SecaoSheetKey, requeridas: ReadonlySet<string>, satisfeitas: Record<string, boolean> | null): SeloSecao | null {
  const chaves = CONDICOES_SECAO_SHEET[secao];
  if (!chaves || !satisfeitas) return null;
  return seloPorChaves(chaves, requeridas, satisfeitas);
}

/** "2027-03-15" → "15/03/2027" (vazio se não é data ISO). */
export function dataBR(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

export type EntradaSelosSheet = {
  /** União dos requisitos configurados (por origem — `requisitosUniao`). */
  requeridas: ReadonlySet<string>;
  /** Condições do card no estado SALVO; null = ainda não carregadas (só o informativo). */
  satisfeitas: Record<string, boolean> | null;
  podeVerCustos: boolean;
  infoCompleta: boolean;
  /** Nome, estilista E categoria vazios (brief 25/set — "vazia" ≠ "incompleta"; praticamente nunca ocorre). */
  infoVazia: boolean;
  desenvolvimentoCompleto: boolean;
  /** Nenhum de piloteiros/outros tipos da equipe (a modelista saiu — tem seção própria), desenho técnico, aprovação, obs. técnicas
   *  preenchido (brief 25/set). */
  desenvolvimentoVazia: boolean;
  /** Seção "Modelista" (dez/2026): ≥1 linha de modelista COM pessoa. */
  modelistaCompleto: boolean;
  /** Seção "Modelista" vazia: nenhuma linha de modelista E o Molde vazio. */
  modelistaVazia: boolean;
  /** null = revenda (a tabela de preço é outra) → sem selo. */
  preco: { efetivo: number; markup: number } | null;
  /** F3.6 (R15) — MO pendente/reprovada p/ o selo de "Preço e Custos" (a MO mora na tabela); null = nada a avisar ou o
   *  bloco de MO não é visível p/ este usuário. Vale p/ interno E comprado (independe das condições da ficha). */
  maoObraAviso: "pendente" | "reprovada" | null;
  /** 4 anexos totais (decisão do dono 25/set — a Ficha de Medida NÃO conta): foto do modelo, foto de
   *  referência, desenho técnico, croqui. */
  anexos: { fotoModelo: boolean; fotoReferencia: boolean; desenho: boolean; croqui: boolean };
  lancamento: { lancado: boolean; data: string | null; dataReal?: string | null };
  /** R9 (T6) — resumo da seção Peça Teste (requisito local: trilhas que exigem × com peça teste aprovada). null/ausente = sem trilhas (sem selo). */
  pecaTeste?: { aprovadas: number; total: number; ok: boolean } | null;
};

/** Ordem/rótulos dos 4 anexos (decisão do dono 25/set: são 4 totais — Ficha de Medida NÃO conta). */
const ANEXOS_ROTULOS: readonly { key: keyof EntradaSelosSheet["anexos"]; label: string }[] = [
  { key: "fotoModelo", label: "foto do modelo" },
  { key: "fotoReferencia", label: "foto de referência" },
  { key: "desenho", label: "desenho técnico" },
  { key: "croqui", label: "croqui" },
];

/** Selo informativo da seção Anexos: 4 presentes ⇒ "anexos ok"; 0 ⇒ "vazio"; senão "N de 4 anexos" com
 *  tooltip "Tem: … · Faltam: …" (decisão do dono 25/set — substitui o texto do PRIMEIRO anexo presente). */
function seloAnexos(a: EntradaSelosSheet["anexos"]): SeloSecao {
  const tem = ANEXOS_ROTULOS.filter((r) => a[r.key]);
  const faltam = ANEXOS_ROTULOS.filter((r) => !a[r.key]);
  if (tem.length === ANEXOS_ROTULOS.length) return { tone: "ok", texto: "anexos ok" };
  if (tem.length === 0) return { tone: "muted", texto: "vazio" };
  return {
    tone: "muted",
    texto: `${tem.length} de ${ANEXOS_ROTULOS.length} anexos`,
    title: `Tem: ${tem.map((r) => r.label).join(", ")} · Faltam: ${faltam.map((r) => r.label).join(", ")}`,
  };
}

/** Selos das seções do Planejamento + as simples do Dev. BOM/CAD/Prova/Observações/Relacionado: funções próprias.
 *  Decisão do dono (25/set): seção sem NADA preenchido não mostra selo — exceto o aviso âmbar "falta …" de um
 *  requisito do kanban daquela seção (`seloDeSecao`, único lugar que decide isso). */
export function selosSecoesSheet(e: EntradaSelosSheet): Partial<Record<SecaoSheetKey, SeloSecao>> {
  const r = (k: SecaoSheetKey) => seloRequisito(k, e.requeridas, e.satisfeitas);
  const out: Partial<Record<SecaoSheetKey, SeloSecao>> = {};
  out.info = seloDeSecao(e.infoVazia, r("info"), e.infoCompleta ? { tone: "ok", texto: "completa" } : { tone: "muted", texto: "faltam dados" });
  out.desenvolvimento = seloDeSecao(
    e.desenvolvimentoVazia, r("desenvolvimento"),
    e.desenvolvimentoCompleto ? { tone: "ok", texto: "completa" } : { tone: "muted", texto: "faltam dados" },
  );
  // Dez/2026 — Modelista: mesma regra do Desenvolvimento (vazia sem requisito = sem selo; o âmbar "falta modelista" do kanban vence).
  out.modelista = seloDeSecao(
    e.modelistaVazia, r("modelista"),
    e.modelistaCompleto ? { tone: "ok", texto: "completa" } : { tone: "muted", texto: "faltam dados" },
  );
  // Deploy D Item 3 — Códigos: só devolve o selo de requisito quando pendente (warn) ou cumprido, para não sobrescrever `seloCodigos` sem requisito.
  const reqCodigos = r("codigos");
  if (reqCodigos) out.codigos = reqCodigos;
  // Invariante #12: valor em R$ só p/ quem vê custos (o selo aparece com a seção FECHADA). Vazia = sem preço de
  // venda digitado E sem custo (o `efetivo` já cai pro sugerido — custo×markup — quando não há preço digitado;
  // `efetivo<=0` só acontece quando NENHUM dos dois existe). O informativo hoje só aparece com `efetivo>0` —
  // mantido (brief).
  const precoInformativo = e.podeVerCustos && e.preco && e.preco.efetivo > 0
    ? { tone: "muted" as const, texto: `Preço de venda ${brl(e.preco.efetivo)}${e.preco.markup > 0 ? ` · markup ${fmtNum(e.preco.markup)}×` : ""}` }
    : undefined;
  // F3.6 (R15, revisto no G-plano — item 13; RODADA DE CORREÇÃO 1, I1): a MO mora na tabela de Preço; com a seção
  // FECHADA o cabeçalho ainda avisa MO pendente/reprovada p/ TODO card (interno e comprado). Ordem CORRIGIDA: o
  // requisito do kanban NÃO cumprido (tone "warn") sempre vence; só quando ele NÃO está em "warn" (ok/vazio/sem
  // requisito) é que o aviso de MO pode aparecer — um requisito CUMPRIDO não pode mais esconder o aviso de MO.
  const moAviso: SeloSecao | undefined = e.maoObraAviso
    ? { tone: "warn", texto: e.maoObraAviso === "reprovada" ? "MO reprovada" : "MO pendente" }
    : undefined;
  out.preco = moAviso && r("preco")?.tone !== "warn" ? moAviso : seloDeSecao(!e.preco || e.preco.efetivo <= 0, r("preco"), precoInformativo);
  // R9 (T6) — "N de M aprovadas": verde quando o requisito local está cumprido (peça teste E M.O. aprovadas em todo serviço que exige),
  // âmbar senão. O requisito do kanban (quando a loja o marca) só decide o aviso do "i": o texto é sempre o resumo.
  if (e.pecaTeste && e.pecaTeste.total > 0) {
    const falta = r("peca_teste");
    out.peca_teste = {
      tone: e.pecaTeste.ok ? "ok" : "warn",
      texto: `${e.pecaTeste.aprovadas} de ${e.pecaTeste.total} aprovadas`,
      ...(falta?.tone === "warn" ? { title: falta.title, condicaoUnica: falta.condicaoUnica } : {}),
    };
  }
  out.anexos = seloDeSecao(
    e.anexos.fotoModelo === false && e.anexos.fotoReferencia === false && e.anexos.desenho === false && e.anexos.croqui === false,
    r("anexos"), seloAnexos(e.anexos),
  );
  const dataLancSelo = e.lancamento.dataReal || e.lancamento.data;
  const lancamentoInformativo: SeloSecao = e.lancamento.lancado ? { tone: "ok", texto: "lançado" }
    : dataLancSelo ? { tone: "muted", texto: dataBR(dataLancSelo) }
      : { tone: "muted", texto: "sem data" };
  out.lancamento = seloDeSecao(!e.lancamento.lancado && !dataLancSelo, r("lancamento"), lancamentoInformativo);
  return out;
}

/** Selo da seção CAD (Dev :2886-2890 + requisito `cad_preenchido`). Vazia = sem linha (`linhas===0`) — decisão do
 *  dono 25/set: sem selo, exceto o aviso âmbar do requisito do kanban (`seloDeSecao`). */
export function seloCadSecao(i: {
  requeridas: ReadonlySet<string>; satisfeitas: Record<string, boolean> | null;
  linhas: number; faltas: string[]; antesDaOrdem: boolean;
}): SeloSecao | undefined {
  const req = seloRequisito("cad", i.requeridas, i.satisfeitas);
  const informativo = (): SeloSecao => {
    if (i.antesDaOrdem) return { tone: "muted", texto: "após a Ordem de Criação" };
    if (i.faltas.length > 0) return { tone: "warn", texto: `falta ${i.faltas.join(", ")}`, title: `Falta: ${i.faltas.join(", ")}` };
    return { tone: "ok", texto: "ok" };
  };
  return seloDeSecao(i.linhas === 0, req, i.linhas === 0 ? undefined : informativo());
}

/** Prova (Dev :2836-2838). Vazia = 0 comentários abertos — decisão do dono 25/set: sem selo. Desde o pós-F a seção tem o requisito
 *  `ajustes_prova_resolvidos`, mas o selo dela segue SÓ este contador (UM selo; o requisito não tem âmbar próprio aqui: "N abertos" já diz
 *  o que falta, e 0 abertos = requisito cumprido). */
export function seloProva(abertos: number): SeloSecao | undefined {
  return abertos > 0 ? { tone: "info", texto: `${abertos} aberto${abertos > 1 ? "s" : ""}` } : undefined;
}
/** Observações (mockup: "1 observação"). A Composição automática não é linha da tabela. Vazia = 0 observações —
 *  decisão do dono 25/set: sem selo. */
export function seloObservacoes(n: number): SeloSecao | undefined {
  return n > 0 ? { tone: "muted", texto: `${n} ${n > 1 ? "observações" : "observação"}` } : undefined;
}
/** Produto Relacionado (mockup: "nenhum"). Vazia = sem conjunto — decisão do dono 25/set: sem selo. */
export function seloRelacionado(emConjunto: boolean): SeloSecao | undefined {
  return emConjunto ? { tone: "info", texto: "em conjunto" } : undefined;
}
