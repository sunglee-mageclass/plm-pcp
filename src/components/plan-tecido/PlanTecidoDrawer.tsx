import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { PtArvore, PtSlot } from "@/lib/plan-tecido/types";
import { type VinculoDetalhe, type ContaCorColecao, necessidadePorTecido, detalheOcColecao, contaOcColecao, arvoreDaDemanda, fmtMetros, contabilizarOc, demandaSemCor, sobraOc, coberturaVar, aComprarVivoVar, necVivoPorVariante } from "@/lib/plan-tecido/calc";
import { VarianteSwatch } from "@/components/shared/VarianteSwatch";
import type { SituacaoOcRow } from "@/lib/plan-tecido/useSituacaoOcs";

export type DrawerKind = "comprar" | "oc" | "ocnum";
export type DrawerState = { kind: DrawerKind; arg: string | null };

const nMet = fmtMetros;
const cmpPt = (a: string, b: string) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }); // ordem alfabética pt-BR (dono)
const sobraCls = (s: number) => (s < 0 ? "text-red-600" : "text-emerald-700");

/** `conta` (só na visão "oc"): a conta da cor JÁ somada OC a OC (`contaOcColecao`) — vence o `contabilizarOc` da linha. */
type Linha = { key: string; label: string; cor_nome: string | null; reservada: number; pedida: number; entregue: number; usada: number; comprometida: number; aComprar: number; conta?: ContaCorColecao;
  /** LOSS (17/dez): o que os cards CORTADOS desta cor já baixaram (da `cobertura`; só 'comprar') — hover do "A comprar". */
  cortadoBaixado?: number };
type Grupo = { artigo_id: string; artigo: string; variantes: Linha[] };

export function PlanTecidoDrawer({
  state, subArvore, colecaoArvore, situacao, slotOcMap, vinculoOcMap = {}, vinculosDetalhe, capacidade, aguardandoCapacidade = false, enviadoCadSet, reprovadoSet, ocNumeroDe, onClose, temRascunho = false,
}: {
  state: DrawerState;
  subArvore: PtArvore;
  colecaoArvore: PtArvore;
  situacao: SituacaoOcRow[];
  slotOcMap: Record<string, string[]>;
  /** OC REAL vinculada no Dev por modelo_id — vence o hint do plano (slotOcMap) quando existe. */
  vinculoOcMap?: Record<string, string[]>;
  /** Mesma repartição do Resumo (prioridade/quantidade + capacidade) — fonte única detalheOc. */
  vinculosDetalhe?: VinculoDetalhe[];
  capacidade?: Map<string, number>;
  /** situação das OCs ainda carregando: não reparte a demanda (evita a 1ª OC levar tudo). */
  aguardandoCapacidade?: boolean;
  /** modelos ENVIADOS À EXPLOSÃO (enviado_cad) — p/ a "Usada" comprometida (laranja) por variante. */
  enviadoCadSet?: Set<string>;
  /** P-198 A: modelos em `reprovado` — fora da necessidade e da Demanda (mesma régua do Resumo). */
  reprovadoSet?: ReadonlySet<string>;
  ocNumeroDe: (ocId: string) => string | null;
  onClose: () => void;
  /** Rascunho não salvo influenciando o "a comprar" AO VIVO (só acende indicação leve no subtítulo). */
  temRascunho?: boolean;
}) {
  const { kind, arg } = state;
  // Vínculo REAL de OC do slot: Dev (por modelo) vence o hint do plano (por slot). "físico" = a
  // demanda do card CONSOME o tecido que já existe/foi comprado — abate a Sobra do Entregue.
  const vinculado = (s: PtSlot): boolean => {
    const devOc = s.modelo_id ? (vinculoOcMap[s.modelo_id] ?? []) : [];
    return devOc.length > 0 || (!!s.id && (slotOcMap[s.id]?.length ?? 0) > 0);
  };
  // RÉGUA ÚNICA (dono 17/ago/2026, flag "usar estoque existente" APOSENTADO): a demanda que ABATE a
  // Sobra do físico = cards VINCULADOS a OC/rolo (a fonte foi comprada/existe pra eles). Card SEM
  // vínculo = intenção de COMPRAR → NÃO abate o físico; aparece à parte como "a comprar" (o painel A
  // comprar/servidor dá o número líquido). Sem essa distinção, o "Detalhe por variante" confundia
  // compra futura com uso do estoque.
  const fisico = (s: PtSlot) => vinculado(s);

  // P-198 A: as contas usam a árvore SEM os cards reprovados (o servidor faz o mesmo).
  const colecaoDem = arvoreDaDemanda(colecaoArvore, reprovadoSet);
  // Parcela "a comprar" por variante (cards SEM vínculo) — só o painel 'oc'; NÃO abate a Sobra, só informa.
  const somaPorVar = (filtro?: (s: PtSlot) => boolean) => {
    const m = new Map<string, number>();
    for (const t of necessidadePorTecido(colecaoDem, filtro))
      for (const v of t.variantes) if (v.variante_tecido_id) m.set(v.variante_tecido_id, (m.get(v.variante_tecido_id) ?? 0) + v.metros);
    return m;
  };
  const aComprarByVar = kind === "oc" ? somaPorVar((s) => !fisico(s)) : new Map<string, number>();

  // 'ocnum' (UMA OC) e 'oc' (todas) usam a FONTE ÚNICA do Resumo: a repartição `detalheOcColecao` (D5, sem
  // reprovados, só os artigos/cores de cada OC). PT gaveta "oc" (L7): antes a visão da coleção somava a
  // necessidade dos cards vinculados por variante — ignorava a demanda SEM COR (só-artigo) e a
  // repartição por OC, e o total não batia com a Σ das Sobras da "Situação por OC". Agora é `contaOcColecao`.
  const det = detalheOcColecao(colecaoArvore, situacao, vinculoOcMap, slotOcMap, enviadoCadSet, { vinculos: vinculosDetalhe, capacidade, aguardando: aguardandoCapacidade, reprovados: reprovadoSet });
  const contaCol = kind === "oc" ? contaOcColecao(situacao, det) : null;
  const reservaVar = (vid: string): number =>
    kind === "ocnum" && arg ? (det.reservPorOcVar.get(`${arg}|${vid}`) ?? 0) : 0;
  const comprometidaVar = (vid: string): number =>
    kind === "ocnum" && arg ? (det.comprometidoPorOcVar.get(`${arg}|${vid}`) ?? 0) : 0;
  // Parcela "a comprar" (cards sem vínculo) — FORA da Demanda física; só o 'oc'
  // agregado mostra (o 'ocnum' por-OC só tem cards vinculados, todos físicos → 0).
  const aComprarVar = (vid: string): number => (kind === "oc" ? (aComprarByVar.get(vid) ?? 0) : 0);

  const situRows = kind === "ocnum" && arg ? situacao.filter((r) => r.oc_tecido_id === arg) : situacao;

  // 'comprar' = a MESMA conta do Fazer pedido, por variante, com a equação nas colunas:
  // Nec − Coberto (OC) = A comprar (padrão aprovado do drawer Situação). A COBERTURA vem
  // da prévia do servidor (chave 'cobertura', TODAS as linhas — inclusive déficit 0), mas a
  // NECESSIDADE é AO VIVO do rascunho (item 2): Nec = nec_viva, Coberto = max(0, nec_servidor −
  // deficit_servidor) (estável entre saves), A comprar = max(0, nec_viva − Coberto). Assim mudar a
  // quantidade no card move as 3 colunas na hora; ao salvar converge com o refetch (nec_viva ==
  // nec_servidor ⇒ A comprar == deficit_servidor). Fonte ÚNICA c/ o painel Resumo (calc.ts).
  // Escopo = COLEÇÃO (igual ao pedido); a nota explica.
  const { data: previaDrawer } = useQuery({
    queryKey: ["plan-tecido-previa", colecaoArvore.colecao_id],
    enabled: kind === "comprar",
    queryFn: async () => ((await supabase.rpc("plan_tecido_previa_pedido" as any, { _colecao_id: colecaoArvore.colecao_id })).data ?? null) as any,
  });
  type CobRow = { artigo_id: string; artigo_nome: string; variante_tecido_id: string | null; label: string | null; nec_m: number; estoque_m: number; deficit_m: number; cortado_baixado_m?: number };
  const cobertura = ((previaDrawer as any)?.cobertura ?? []) as CobRow[];
  // nec VIVA do rascunho por variante (coleção) — casa com a cobertura por variante_tecido_id.
  const necVivoColByVar = kind === "comprar" ? necVivoPorVariante(colecaoDem) : new Map<string, number>();

  // 'oc'/'ocnum' = dirigido pelos ITENS DA OC (mostra o pedido mesmo sem card atribuído) + reservada.
  let grupos: Grupo[];
  let total = 0;
  if (kind === "comprar") {
    // Mapeamento dos campos da Linha p/ a equação: reservada=Nec (VIVA) · pedida=Coberto (estável) ·
    // entregue=estoque (só title) · usada=A comprar (= max(0, nec_viva − coberto)).
    const necVivoRow = (r: CobRow) => (r.variante_tecido_id ? (necVivoColByVar.get(r.variante_tecido_id) ?? 0) : (Number(r.nec_m) || 0));
    const porArt = new Map<string, { nome: string; rows: CobRow[] }>();
    for (const r of cobertura) {
      const nv = necVivoRow(r);
      if (nv <= 0 && (Number(r.deficit_m) || 0) <= 0) continue; // linha 0−0=0 é ruído (usa a nec VIVA)
      let g = porArt.get(r.artigo_id);
      if (!g) { g = { nome: r.artigo_nome, rows: [] }; porArt.set(r.artigo_id, g); }
      g.rows.push(r);
    }
    grupos = [...porArt.entries()].map(([artigo_id, g]) => ({
      artigo_id, artigo: g.nome,
      variantes: [...g.rows].sort((a, b) => cmpPt(a.label ?? "", b.label ?? "")).map((r) => {  // variantes alfabéticas (dono)
        const nec = necVivoRow(r);                                   // necessidade AO VIVO do rascunho
        const coberto = coberturaVar(r.nec_m, r.deficit_m);          // cobertura estável do servidor
        const aComprar = aComprarVivoVar(nec, r.nec_m, r.deficit_m); // = max(0, nec_viva − coberto) (clamp por variante)
        total += aComprar;
        return { key: r.variante_tecido_id ?? `${artigo_id}|${r.label}`, label: r.label ?? "", cor_nome: null,
          reservada: nec, pedida: coberto, entregue: Number(r.estoque_m) || 0, usada: aComprar, comprometida: 0, aComprar: 0, cortadoBaixado: Number(r.cortado_baixado_m) || 0 };
      }),
    }));
  } else {
    // agrupa os itens da OC (ou de todas as OCs, no 'oc') por ARTIGO (id — nomes iguais NÃO fundem) → variante
    const porArtigo = new Map<string, { nome: string; vm: Map<string, Linha> }>();
    for (const r of situRows) {
      let g = porArtigo.get(r.artigo_id);
      if (!g) { g = { nome: r.artigo_nome, vm: new Map() }; porArtigo.set(r.artigo_id, g); }
      const cur = g.vm.get(r.variante_tecido_id) ?? { key: r.variante_tecido_id, label: r.variante_label ?? "", cor_nome: null, reservada: reservaVar(r.variante_tecido_id), pedida: 0, entregue: 0, usada: 0, comprometida: comprometidaVar(r.variante_tecido_id), aComprar: aComprarVar(r.variante_tecido_id), conta: contaCol?.porCor.get(`${r.artigo_id}|${r.variante_tecido_id}`) };
      cur.pedida += r.pedida_m; cur.entregue += r.entregue_m; cur.usada += r.usada_m; // reservada/comprometida vêm do front (detalheOc), não da RPC
      g.vm.set(r.variante_tecido_id, cur);
    }
    grupos = [...porArtigo.entries()].map(([artigo_id, g]) => ({ artigo_id, artigo: g.nome, variantes: [...g.vm.values()].sort((a, b) => cmpPt(a.label, b.label)) }));  // variantes alfabéticas (dono)
  }
  grupos.sort((a, b) => cmpPt(a.artigo, b.artigo)); // tecidos (artigos) em ordem alfabética (dono) — Situação e A comprar
  const nCols = 4;

  // Cor base / cor apelido em LINHAS separadas (dono ago/2026): o rótulo composto ("cor - apelido")
  // não é separável por string com segurança (nomes de cor podem conter " - "), então busca os
  // nomes REAIS por variante. Fallback = rótulo composto numa linha (variante sem id/cor).
  const varIds = [...new Set(grupos.flatMap((g) => g.variantes.map((v) => v.key)).filter((k) => k && !k.includes("|")))];
  const { data: coresVar } = useQuery({
    queryKey: ["drawer-variantes-cores", [...varIds].sort().join(",")],
    enabled: varIds.length > 0,
    queryFn: async () => ((await supabase
      .from("variantes_tecido")
      .select("id, cor:cor_id(nome), apelido:cor_apelido_id(nome)")
      .in("id", varIds)).data ?? []) as { id: string; cor: { nome: string | null } | null; apelido: { nome: string | null } | null }[],
  });
  const corDe = new Map((coresVar ?? []).map((r) => [r.id, { cor: r.cor?.nome ?? null, apelido: r.apelido?.nome ?? null }]));
  // Reordena por cor base → apelido quando os nomes reais chegam (equivale ao rótulo composto,
  // mas nunca desempata errado quando a cor contém " - ").
  if (corDe.size > 0)
    for (const g of grupos)
      g.variantes.sort((a, b) => {
        const ca = corDe.get(a.key), cb = corDe.get(b.key);
        return cmpPt(ca?.cor ?? a.label, cb?.cor ?? b.label) || cmpPt(ca?.apelido ?? "", cb?.apelido ?? "");
      });

  // Grupos de tecido expansíveis, RECOLHIDOS por default (dono ago/2026 — mesmo idioma do
  // Resumo): "Detalhe por variante" (oc) e "A comprar" (comprar). 'ocnum' (itens de UMA OC)
  // segue sempre expandido.
  const colapsavel = kind === "oc" || kind === "comprar";
  const [tecidosAbertos, setTecidosAbertos] = useState<Set<string>>(new Set());
  const toggleTecido = (id: string) =>
    setTecidosAbertos((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  const titulo =
    kind === "comprar" ? "A comprar — por tecido e variante"
      : kind === "ocnum" ? `${(arg && ocNumeroDe(arg)) || "OC"} — por tecido e variante`
        : "Detalhe por variante";
  const sub =
    kind === "comprar" ? `coleção · mesma conta do Fazer pedido — a comprar ${nMet(total)} m`
      : kind === "ocnum" ? `${grupos.reduce((a, g) => a + g.variantes.length, 0)} item(ns) da OC`
        : "coleção · cobertura das OCs por tecido e variante (m)";

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center gap-2 border-b p-3">
        <div className="min-w-0">
          <h3 className="truncate font-display text-sm font-semibold">{titulo}</h3>
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            {kind === "comprar" && temRascunho && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" title="Inclui alterações não salvas — a Nec. e o A comprar já refletem o rascunho" />}
            <span className="truncate">{sub}</span>
          </div>
        </div>
        <button type="button" onClick={onClose} className="ml-auto shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" title="Fechar">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex-1 overflow-auto p-2">
        <table className="w-full text-xs tabular-nums">
          <thead className="text-[10px] uppercase tracking-wide text-muted-foreground">
            {/* Rótulo = coluna flexível (w-full + truncate); números NUNCA quebram (nowrap) —
                senão o layout auto da tabela dava a largura pro rótulo e o "1.023,5 ✓"
                virava duas linhas no painel estreito (dono). */}
            {kind === "comprar" ? (
              <tr>
                <th className="w-full p-1.5 text-left font-medium">Tecido / variante</th>
                <th className="whitespace-nowrap p-1.5 text-right font-medium" title="Necessidade da coleção AO VIVO (consumo × grade do rascunho — muda ao editar o card, sem salvar)">Nec.</th>
                <th className="whitespace-nowrap p-1.5 text-right font-medium" title="Cobertura desta cor (estável entre saves): OC com card desta coleção vinculado (ou gerada pelo Fazer pedido) + saldo de rolo vinculado">− Coberto</th>
                <th className="whitespace-nowrap p-1.5 text-right font-medium">= A comprar</th>
              </tr>
            ) : (
              /* A EQUAÇÃO na linha: Entregue − Demanda = Sobra em colunas ADJACENTES (a Sobra
                 usa o ENTREGUE, decisão do dono jul/2026). A Pedida vira sub-info do Entregue;
                 o "em produção" vira sub-info da Demanda. */
              <tr>
                <th className="w-full p-1.5 text-left font-medium">Tecido / variante</th>
                <th className="whitespace-nowrap p-1.5 text-right font-medium" title="Metragem que já chegou (recebida)">Entregue</th>
                <th className="whitespace-nowrap p-1.5 text-right font-medium" title="O que os modelos vinculados planejam usar desta cor (em produção + reservada livre)">− Demanda</th>
                <th className="whitespace-nowrap p-1.5 text-right font-medium">= Sobra</th>
              </tr>
            )}
          </thead>
          <tbody>
            {grupos.length === 0 ? (
              <tr><td colSpan={nCols} className="p-3 text-center text-muted-foreground">
                {kind === "ocnum" ? "Esta OC não tem itens." : kind === "oc" ? "Nenhuma OC com itens nesta coleção." : previaDrawer === undefined ? "Carregando a conta…" : "Nenhum tecido planejado."}
              </td></tr>
            ) : grupos.map((g) => (
              <Fragment key={g.artigo_id}>
                {colapsavel ? (
                  <tr className="border-t bg-muted/40">
                    <td className="p-0" colSpan={nCols}>
                      <button
                        type="button"
                        onClick={() => toggleTecido(g.artigo_id)}
                        aria-expanded={tecidosAbertos.has(g.artigo_id)}
                        className="flex min-h-11 w-full items-center gap-1 px-1.5 text-left font-medium hover:bg-muted/60"
                      >
                        <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${tecidosAbertos.has(g.artigo_id) ? "rotate-90" : ""}`} />
                        <span className="min-w-0 flex-1 truncate">{g.artigo}</span>
                        <span className="shrink-0 text-[10px] font-normal text-muted-foreground">{g.variantes.length} variante{g.variantes.length === 1 ? "" : "s"}</span>
                      </button>
                    </td>
                  </tr>
                ) : (
                  <tr className="border-t bg-muted/40"><td className="p-1.5 font-medium" colSpan={nCols}>{g.artigo}</td></tr>
                )}
                {(!colapsavel || tecidosAbertos.has(g.artigo_id)) && g.variantes.map((v) => {
                  // Contabilidade via fonte única (mesma fn do Resumo): usado sai da reservada. Na visão 'oc' a conta
                  // já vem somada OC a OC (`contaOcColecao`), senão o max/clamp por OC sumia na soma.
                  const { reservadaLivre, usada, sobra, baixaDomina } = v.conta ?? contabilizarOc(v.reservada, v.comprometida, v.usada, v.entregue);
                  const demanda = v.conta ? v.conta.demanda : Math.max(v.reservada, usada);
                  return (
                    <tr key={v.key} className="border-t">
                      {/* Rótulo da variante (cor base + cor apelido, `src/lib/variante.ts`) NÃO trunca
                          mais (dono ago/2026) — quebra linha (`whitespace-normal break-words`) em vez
                          de reticências, senão a cor apelido some. `align-top` casa com as colunas
                          numéricas ao lado (Entregue/Demanda também têm 2 linhas via sub-info). */}
                      <td className="w-full max-w-0 p-1.5 align-top">
                        {/* 1ª linha = cor base, 2ª linha = cor apelido (dono ago/2026); sem os
                            nomes reais (variante sem id), cai no rótulo composto numa linha. */}
                        <span className="flex min-w-0 items-start gap-1">
                          <VarianteSwatch nome={corDe.get(v.key)?.cor ?? v.cor_nome ?? v.label} className="mt-0.5 shrink-0" />
                          {corDe.get(v.key)?.cor ? (
                            <span className="min-w-0">
                              <span className="block whitespace-normal break-words">{corDe.get(v.key)!.cor}</span>
                              {corDe.get(v.key)!.apelido && (
                                <span className="block whitespace-normal break-words text-[10px] text-muted-foreground">{corDe.get(v.key)!.apelido}</span>
                              )}
                            </span>
                          ) : (
                            <span className="whitespace-normal break-words">{v.label || v.cor_nome || "—"}</span>
                          )}
                        </span>
                      </td>
                      {kind === "comprar" ? (
                        <>
                          <td className="whitespace-nowrap p-1.5 text-right align-top">{nMet(v.reservada)}</td>
                          <td className={`whitespace-nowrap p-1.5 text-right align-top ${v.pedida > 0 ? "font-medium text-emerald-700" : "text-muted-foreground"}`}
                              title={v.entregue > 0 ? `Estoque previsto: ${nMet(v.entregue)} m (não abate o déficit)` : undefined}>
                            {nMet(v.pedida)}
                          </td>
                          <td className={`whitespace-nowrap p-1.5 text-right align-top font-medium ${v.usada > 0 ? "text-red-700" : "text-emerald-700"}`}
                              title={(v.cortadoBaixado ?? 0) > 0 ? `já cortado (baixado) ${nMet(v.cortadoBaixado ?? 0)} m — já saiu do estoque; não entra de novo no a comprar` : undefined}>{nMet(v.usada)}</td>
                        </>
                      ) : (
                        <>
                          {/* Entregue (nº principal = o operando da equação) + Pedida como sub-info:
                              ✓ verde = entrega completa; âmbar = quanto falta chegar. */}
                          <td className="whitespace-nowrap p-1.5 text-right align-top">
                            <div className={v.pedida > 0 && v.entregue >= v.pedida ? "font-medium text-emerald-700" : v.pedida > 0 ? "font-medium text-amber-700" : ""}
                                 title={v.pedida > 0 && v.entregue >= v.pedida ? "Entrega completa — nada a chegar" : undefined}>
                              {nMet(v.entregue)}{v.pedida > 0 && v.entregue >= v.pedida ? " ✓" : ""}
                            </div>
                            {v.pedida > 0 && (
                              <div className="text-[10px] text-muted-foreground" title={`Pedida ${nMet(v.pedida)} m`}>
                                de {nMet(v.pedida)}{v.entregue < v.pedida ? ` · falta ${nMet(v.pedida - v.entregue)}` : ""}
                              </div>
                            )}
                          </td>
                          {/* Demanda FÍSICA = max(reserva física, usada) — só o que consome o Entregue,
                              garante Entregue − Demanda = Sobra EXATO. Sub-infos: EM PRODUÇÃO (âmbar =
                              enviado à explosão; vermelho = corte baixado) e A COMPRAR (vermelho, à
                              parte — NÃO abate a Sobra; é intenção de compra dos cards sem vínculo, o
                              número líquido está em A comprar). */}
                          <td
                            className="whitespace-nowrap p-1.5 text-right align-top"
                            title={`Demanda física (consome o entregue): ${nMet(usada)} em produção + ${nMet(reservadaLivre)} reservada (livre)${v.aComprar > 0 ? ` — além disso ${nMet(v.aComprar)} m são intenção de COMPRA (não abate o físico; ver A comprar)` : ""}`}
                          >
                            <div>{nMet(demanda)}</div>
                            {usada > 0 && (
                              <div className={`text-[10px] font-medium ${baixaDomina ? "text-red-700" : "text-amber-700"}`}>
                                {nMet(usada)} em produção
                              </div>
                            )}
                            {v.aComprar > 0 && (
                              <div className="text-[10px] font-medium text-red-600" title="Cards sem OC e sem estoque = intenção de compra. NÃO abate a Sobra do físico; o valor líquido a comprar está no painel 'A comprar'.">
                                +{nMet(v.aComprar)} a comprar
                              </div>
                            )}
                          </td>
                          <td className={`whitespace-nowrap p-1.5 text-right align-top font-medium ${sobraCls(sobra)}`}>{sobra > 0 ? "+" : ""}{nMet(sobra)}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </Fragment>
            ))}
            {((kind === "ocnum" && arg) || contaCol) && grupos.length > 0 && (() => {
              // D-1: demanda sem cor (só-artigo) abate a Sobra; o total é o MESMO `sobraOc` do Resumo. Na visão 'oc'
              // (L7): Σ por OC — a Sobra total = Σ das Sobras da "Situação por OC".
              const sc = contaCol ? contaCol.semCor : demandaSemCor(arg!, det);
              const sobraTotal = contaCol ? contaCol.sobraTotal : sobraOc(arg!, situacao, det);
              return (
                <>
                  {sc.reservada > 0 && (
                    <tr className="border-t">
                      <td className="w-full p-1.5 align-top text-muted-foreground">Sem cor definida</td>
                      <td className="whitespace-nowrap p-1.5 text-right align-top">0</td>
                      <td className="whitespace-nowrap p-1.5 text-right align-top">{nMet(sc.reservada)}</td>
                      <td className={`whitespace-nowrap p-1.5 text-right align-top font-medium ${sobraCls(-sc.reservada)}`}>{nMet(-sc.reservada)}</td>
                    </tr>
                  )}
                  <tr className="border-t bg-muted/40 font-semibold">
                    <td className="p-1.5" colSpan={3}>{contaCol ? "Sobra das OCs (= Situação por OC)" : "Sobra da OC"}</td>
                    <td className={`whitespace-nowrap p-1.5 text-right ${sobraCls(sobraTotal)}`}>{sobraTotal > 0 ? "+" : ""}{nMet(sobraTotal)}</td>
                  </tr>
                </>
              );
            })()}
          </tbody>
        </table>
        {kind === "comprar" && grupos.length > 0 && (
          <p className="border-t px-1.5 py-2 text-[10px] leading-snug text-muted-foreground">
            <b className="font-semibold">Coberto</b> = OC com <b className="font-semibold">card desta coleção vinculado</b> (ou
            gerada pelo Fazer pedido) + saldo de rolo vinculado, que servem esta cor. OC aplicada sem card é só acompanhamento.
            <b className="font-semibold"> A comprar</b> = o que o Fazer pedido vai pedir (nunca negativo).
            Escopo = coleção inteira; o painel ao lado mostra a parte desta subcoleção (rateio).
          </p>
        )}
        {kind !== "comprar" && grupos.length > 0 && (
          <p className="border-t px-1.5 py-2 text-[10px] leading-snug text-muted-foreground">
            <b className="font-semibold">Demanda</b> = só o que CONSOME o físico (abate a Sobra): cards
            <b className="font-semibold"> vinculados a uma OC/rolo</b> (a fonte foi comprada/existe pra eles).
            Sub-info: <b className="font-semibold">em produção</b> (âmbar/vermelho).
            <b className="font-semibold text-red-600"> a comprar</b> (vermelho) = cards SEM vínculo — intenção
            de compra, fica <b className="font-semibold">à parte</b>, NÃO abate a Sobra (o líquido está no
            painel "A comprar"). A <b className="font-semibold">Sobra</b> = Entregue − Demanda física (o que
            sobra de fato) — negativa = falta chegar.
            {kind === "oc" && <> Painel da <b className="font-semibold">coleção inteira</b>: cada cor somada OC a OC,
            com a mesma conta da "Situação por OC" (a demanda <b className="font-semibold">sem cor definida</b> também
            abate) — a Sobra total é a soma das Sobras de lá. Para o recorte de UMA OC, abra a OC na "Situação por OC".</>}
          </p>
        )}
      </div>
    </div>
  );
}
