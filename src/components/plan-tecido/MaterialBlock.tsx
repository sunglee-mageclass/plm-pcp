// src/components/plan-tecido/MaterialBlock.tsx
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { NumberInput } from "@/components/shared/NumberInput";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { X, Plus, AlertTriangle, Lock, Info } from "lucide-react";
import { corApelidoLabel } from "@/lib/variante";
import { VarianteSwatch } from "@/components/shared/VarianteSwatch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useArtigosTecido } from "@/lib/plan-tecido/useArtigosTecido";
import { useCoresCombos } from "@/lib/plan-tecido/useCoresCombos";
import { varKey, fmtMetros, dedupVariantes, somaTamanhosDivergente, rotuloGrupoTecido, clampLoss, metrosDaVariante } from "@/lib/plan-tecido/calc";
import type { PtMaterial, PtSlot, PtVariante } from "@/lib/plan-tecido/types";
import { AtendeAPopover } from "./AtendeAPopover";
import { atendimentoDoBloco } from "@/lib/plan-tecido/atendimento";
import { ocultarNoMaterial, acharOculta, desocultarNoMaterial } from "@/lib/plan-tecido/oculta";
import { comPc, estadoDaCorPt, naoUsada, promoverLimpa } from "@/lib/plan-tecido/grade-cor";
import { CLASSE_ESTADO, textoEstado, type EstadoGrade } from "@/lib/grade-sobra";
import { temDistribuicao } from "@/lib/distribuicao-produto";
import { linhaTemPeca, textoGradeLacrada, textoMotivoCorLacrada, type Lacre } from "@/lib/lacrado";
import { motivoCorTecido1Pt, motivoRemoverCoresPt } from "@/lib/plan-tecido/grade-lacrada";
import { cn } from "@/lib/utils";
import { CLASSE_OPCOES_NORMAIS, CLASSE_PLACEHOLDER } from "@/lib/placeholder";

type VarRow = { id: string; artigo_id: string; nome_variante: string | null; codigo_variante: string | null; cor_id: string | null; cor_apelido_id: string | null; cor: { nome: string | null } | null; apelido: { nome: string | null } | null };

const comboKey = (cid?: string | null, aid?: string | null) => `${cid ?? ""}|${aid ?? ""}`;

/** O que o ESTADO da cor precisa de fora (E1 delta da sobra §13.3/§13.7): `baseSlot` = o slot como o servidor o tinha na última carga (a marca de "Confirmado" só vale se a linha é igual à da base — `estadoDaCorPt`), `nomeDe` = o nome de
 *  quem confirmou/colocou o total (`useNomesUsuarios`, no Sheet) e `fmtData` = dd/mm/aaaa no fuso da loja. Ausente (uso sem Sheet) = sem base (nunca "confirmada"), sem nomes. */
export type EstadoCorUi = {
  baseSlot?: PtSlot | null;
  nomeDe: (id: string | null | undefined) => string | null;
  fmtData: (iso: string) => string;
};
const SEM_NOME = () => null;
const DATA_CRUA = (iso: string) => iso.slice(0, 10);
const OK_ESTADO: EstadoGrade = { tipo: "ok" };

export function MaterialBlock({ material, onChange, onRemove, laneCategoriaId, readOnly = false, lacre, variantesGrupo, dist, acaoExtra, comCard = true, grade, estadoUi }: { material: PtMaterial; onChange: (m: PtMaterial) => void; onRemove: () => void; laneCategoriaId?: string | null; paleta?: { artigo_id: string; papel: string }[]; readOnly?: boolean; variantesGrupo?: PtVariante[];
  /** Distribuição por produto (só com o módulo): `t1` = cores do Tecido 1 do card (p/ o "atende a" dos demais blocos). */
  dist?: { ligado: boolean; t1?: PtVariante[] };
  /** Produto LACRADO (dez/2026): trava SÓ a grade do Tecido 1 — o pç de cada cor (também o da "do grupo"), tirar/ocultar a cor que tem grade (ou que, ao sair, mudaria a posição de uma que tem), tirar o bloco e tirar
   *  substituto/divergentes que derrubam cor com grade. O tecido, o consumo, o loss e o "+ adicionar cor" (cor nova, sem peças) seguem livres. Só vale para o bloco do Tecido 1; ausente = aberto. */
  lacre?: Lacre;
  /** Ação extra na linha de ações (o "Distribuir por loja" do Tecido 1) — aparece também com o bloco travado. */
  acaoExtra?: ReactNode;
  /** A vaga tem card (modelo)? Só então o aviso do prod #9 manda "ajuste no Planejamento" (vaga sem card não tem card lá). */
  comCard?: boolean;
  /** E1 (conta única): o que a grade precisa do slot — proporção do card, "Tamanho em" e a grade da loja. Mudar o pç de uma cor refaz os
   *  tamanhos por ela (`comPc`); sem isto (grade da loja ainda não chegou) o pç muda e os tamanhos ficam vazios. */
  grade?: { proporcoes: Record<string, number> | null | undefined; tamanho_tipo: "letra" | "numero" | null | undefined; tamanhos: string[] };
  /** E1 delta da sobra: base/nomes/data para as mensagens da cor (vermelho "Sobram X", cinza "Confirmado por …", âmbar "não se encaixa" / "fora da proporção"). */
  estadoUi?: EstadoCorUi }) {
  const { tecidoArtigos, forroArtigos, categoriaNomeDe, fornecedorDe, artigoTemCategoria, artigoMap } = useArtigosTecido();
  const { data: coresCombos = [] } = useCoresCombos();
  const rotulo = material.tipo === "forro" ? "forro" : "tecido";
  // Distribuição por produto (spec R4/R14): só com o módulo. Tecido 1 = pç só leitura quando distribuído; demais blocos
  // (forro/Tecido 2…) = "atende a", com o pç = soma das cores atendidas (derivado pela normalização do PlanTecidoSheet).
  const ehT1 = material.tipo === "tecido" && Number(material.numero) === 1;
  // Lacrado: a grade do Tecido 1 travada (`textoLacre` = o aviso de sempre, também no `title` dos campos desabilitados).
  const lacrado = ehT1 && lacre?.lacrado === true;
  const textoLacre = lacrado ? textoGradeLacrada({ porNome: lacre?.porNome ?? null }) : null;
  const gradeCtx = { proporcoes: grade?.proporcoes ?? null, tamanho_tipo: grade?.tamanho_tipo ?? null };
  const tamanhosGrade = grade?.tamanhos ?? [];
  // E1 delta da sobra: o ESTADO da cor do Tecido 1 (`estadoDaCorPt`: 5 mensagens em ordem fixa) e o texto dele. Só o Tecido 1 tem grade própria; fantasma/forro = "ok".
  const estadoDe = (v: PtVariante): EstadoGrade => (ehT1 ? estadoDaCorPt(v, gradeCtx, tamanhosGrade, estadoUi?.baseSlot) : OK_ESTADO);
  const textoDoEstado = (e: EstadoGrade): string | null => textoEstado(e, estadoUi?.nomeDe ?? SEM_NOME, estadoUi?.fmtData ?? DATA_CRUA);
  // sobra / confirmada / não se encaixa: total ≠ Σ (ou T mod S > 0) POR DESENHO — o aviso "os tamanhos somam …" (L7) não vale para essas cores
  const explicadoPelaSobra = (e: EstadoGrade): boolean => e.tipo === "sobra" || e.tipo === "confirmada" || e.tipo === "nao_encaixa";
  const distLigado = !!dist?.ligado;
  const atendimento = useMemo(
    () => (distLigado && !ehT1 && dist?.t1 ? atendimentoDoBloco(dist.t1, material.variantes) : null),
    [distLigado, ehT1, dist?.t1, material.variantes],
  );
  const materialKey = material.id ?? `${material.tipo}#${material.numero}`;
  const setAtende = (v: PtVariante, atende: string[] | null) =>
    onChange({ ...material, variantes: material.variantes.map((x) => (varKey(x) === varKey(v) ? { ...x, atende } : x)) });
  // "Marrom · Canela" (cor planejada guarda "Cor - Apelido" no label) — p/ o "atende a" e os avisos.
  // prod #9 (L7): onde ajustar os tamanhos — o card mora no Planejamento; a vaga sem card não (fix round 1, B6).
  const ondeAjustarTamanhos = comCard ? "ajuste no Planejamento" : "ajuste os tamanhos";
  const nomeCorCurto = (v: PtVariante): string => {
    const cor = v.cor_nome || v.label || "—";
    const ap = v.label && v.cor_nome && v.label.startsWith(`${v.cor_nome} - `) ? v.label.slice(v.cor_nome.length + 3) : null;
    return ap ? `${cor} · ${ap}` : cor;
  };
  // lista-base pelo PAPEL do bloco: TEC só tecidos; FOR só forros. TECIDO é FILTRADO pela categoria
  // da lane (ex.: lane Chiffon → só tecidos Chiffon); o artigo já escolhido continua visível. Forro
  // tem categoria própria ("Forro") e nunca casa a categoria-de-tecido da lane → não filtra.
  const base = material.tipo === "forro" ? forroArtigos : tecidoArtigos;
  const artigosVisiveis = laneCategoriaId && material.tipo !== "forro"
    ? base.filter((a) => artigoTemCategoria(a.id, laneCategoriaId) || a.id === material.artigo_id)
    : base;
  const categoriaNome = material.artigo_id ? categoriaNomeDe(material.artigo_id) : null;

  // SUBSTITUTOS EFETIVOS (set/2026, mesmo padrão do Desenvolvimento): união dos extras MANUAIS
  // (`material.artigo_ids_extra`, adicionados pelo select) com os DERIVADOS das variantes salvas
  // (`variante_artigo_id` ≠ principal — a árvore rejunta o artigo real de cada variante no load).
  // É DERIVADO/computado (não faz onChange) — reabrir o card NÃO marca "não salvo" à toa nem bumpa a
  // rev do colab; o `variante_artigo_id` não é gravado, sobrevive pelas variantes salvas.
  const artigoIdsExtra = useMemo(() => {
    const s = new Set(material.artigo_ids_extra ?? []);
    if (material.artigo_id) for (const v of material.variantes) {
      const aid = v.variante_artigo_id ?? null;
      if (aid && aid !== material.artigo_id) s.add(aid);
    }
    return Array.from(s);
  }, [material.artigo_id, material.artigo_ids_extra, material.variantes]);

  // Pool multi-artigo: principal + substitutos EFETIVOS. As variantes de TODOS os artigos do pool
  // entram no mesmo `variantesArtigo` — casaReal/opcoesArtigo/agrupamento por fornecedor cobrem o
  // pool inteiro sem queries separadas.
  const poolArtigoIds = Array.from(new Set([material.artigo_id, ...artigoIdsExtra].filter((id): id is string => !!id)));
  const { data: variantesArtigo = [] } = useQuery({
    queryKey: ["plan-tecido-variantes-artigo", poolArtigoIds.slice().sort().join(",")],
    enabled: poolArtigoIds.length > 0,
    queryFn: async () => ((await supabase.from("variantes_tecido")
      .select("id, artigo_id, nome_variante, codigo_variante, cor_id, cor_apelido_id, cor:cor_id(nome), apelido:cor_apelido_id(nome)")
      .in("artigo_id", poolArtigoIds).order("id")).data ?? []) as unknown as VarRow[],
  });
  const realById = new Map(variantesArtigo.map((v) => [v.id, v]));
  const realByCombo = new Map<string, VarRow>();   // EXATO: cor base + apelido
  const realByCorId = new Map<string, VarRow>();    // por cor base (id)
  for (const v of variantesArtigo) {
    realByCombo.set(comboKey(v.cor_id, v.cor_apelido_id), v);
    if (v.cor_id && !realByCorId.has(v.cor_id)) realByCorId.set(v.cor_id, v);
  }
  // Variante REAL do POOL (principal + substitutos) que corresponde a esta cor do plano:
  // - variante real (variante_tecido_id): só casa se for variante de um artigo DO POOL (NÃO
  //   remapeia por cor pra fora do pool — isso DUPLICAVA cores e sujava o card ao abrir; a
  //   separação por artigo é feita no seed). Fora do pool → undefined → divergente (honesto).
  // - cor PLANEJADA (sem variante): sobe pra real por cor base+apelido (exato) ou cor base (id) —
  //   de QUALQUER artigo do pool; em caso de mesma cor em 2 artigos do pool, o `realByCorId` fica
  //   com o último visto (ordem da query) — mesma ambiguidade que já existia mono-artigo.
  const casaReal = (v: PtVariante): VarRow | undefined => {
    if (v.variante_tecido_id) return realById.get(v.variante_tecido_id);
    if (v.cor_id) return realByCombo.get(comboKey(v.cor_id, v.cor_apelido_id)) ?? realByCorId.get(v.cor_id);
    return undefined;
  };

  // ao escolher o tecido, cada cor do plano que casa (por cor base) vira a variante REAL do artigo
  useEffect(() => {
    if (readOnly || lacrado) return; // travado (enviado à Explosão): não emite onChange (evita sujar o card). Lacrado: o dedup renumeraria/juntaria cores da grade travada.
    if (!material.artigo_id || variantesArtigo.length === 0) return;
    let changed = false;
    const next = material.variantes.map((v) => {
      const real = casaReal(v);
      if (real && real.id !== v.variante_tecido_id) {
        changed = true;
        return { ...v, variante_tecido_id: real.id, cor_id: real.cor_id, cor_apelido_id: real.cor_apelido_id, label: corApelidoLabel(real.cor?.nome, real.apelido?.nome), cor_nome: real.cor?.nome ?? v.cor_nome };
      }
      return v;
    });
    // Guarda anti-duplicata (espelha o dedup do servidor): o upgrade acima pode remapear 2 linhas
    // distintas pra MESMA variante real — colapsa aqui pra não exibir/contar a cor 2× no card.
    const deduped = dedupVariantes(next);
    if (changed || deduped.length !== material.variantes.length) onChange({ ...material, variantes: deduped });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variantesArtigo, material.artigo_id, material.variantes.length]);

  // divergência: cor cuja COR BASE não existe em NENHUMA variante do tecido (só com artigo escolhido
  // E variantes já carregadas — senão marcaria tudo durante o load e "remover divergentes" apagaria).
  const divergente = (v: PtVariante) => !v.oculta && !!material.artigo_id && variantesArtigo.length > 0 && !casaReal(v);
  const temDivergentes = material.variantes.some(divergente);

  const renum = (vs: PtVariante[]) => vs.map((v, i) => ({ ...v, ordem: i + 1 }));
  // F1 A2 (dono 06/nov): o X OCULTA a cor SÓ neste card (flag `oculta` por slot) — NÃO remove do array e NÃO replica
  // pros outros cards do mesmo tecido. Oculta ⇒ peças zeradas (a cor sai da lista e da demanda; "+ adicionar cor" a re-lista).
  const ocultarVariante = (v: PtVariante) => onChange(ocultarNoMaterial(material, v));
  const removerDivergentes = () => onChange({ ...material, variantes: renum(material.variantes.filter((v) => !divergente(v))) });
  // E1: o pç novo REFAZ os tamanhos pela conta única (fim do "104 × 1044"); 0 = cor "não usada" (a cor fica na vaga, sem tamanhos).
  const setGrade = (v: PtVariante, val: number) =>
    onChange({ ...material, variantes: material.variantes.map((x) => (varKey(x) === varKey(v) ? comPc(x, val, gradeCtx, tamanhosGrade) : x)) });

  // UNIÃO VISUAL das variantes do grupo (Modo Plano, set/2026): as cores que OUTROS cards do mesmo
  // nome de tecido têm neste Tecido 1 mas ESTE não. Aparecem como linhas FANTASMA (esmaecidas, qtd 0
  // editável). NÃO gravam por exibir — só entram no material quando o usuário digita peças (promover).
  // `variantesGrupo` só chega no bloco do Tecido 1 e só no Modo Plano; undefined = comportamento normal.
  const fantasmas = useMemo(() => {
    if (!variantesGrupo?.length) return [] as PtVariante[];
    const tenho = new Set(material.variantes.map((v) => varKey(v)));
    // Dedup entre as próprias do grupo (a união já vem sem repetição, mas guarda-costas).
    const vistas = new Set<string>();
    const out: PtVariante[] = [];
    for (const v of variantesGrupo) {
      const k = varKey(v);
      if (tenho.has(k) || vistas.has(k)) continue;
      vistas.add(k);
      out.push(v);
    }
    return out;
  }, [variantesGrupo, material.variantes]);

  // Promover uma fantasma para variante real do material ao digitar peças (>0). E1 (desenho 5.3): a cor nasce LIMPA — só a identidade
  // da cor + o pç digitado, com os tamanhos pela conta única; NÃO leva `id`/grades/distribuição/amarração do card vizinho de onde veio
  // (levava, e duplicava). O useEffect de auto-upgrade reconcilia a variante_tecido_id com o pool depois.
  const promoverFantasma = (v: PtVariante, val: number) => {
    if (val <= 0) return; // 0 não promove: continua fantasma
    onChange({ ...material, variantes: renum([...material.variantes, promoverLimpa(v, val, gradeCtx, tamanhosGrade)]) });
  };

  // nome completo "cor base - apelido": da variante real do artigo quando existir (o seed do Dev
  // só traz a cor base), senão do label salvo / cor_nome.
  const nomeVariante = (v: PtVariante): string => {
    if (v.variante_tecido_id) {
      const r = realById.get(v.variante_tecido_id);
      if (r) return corApelidoLabel(r.cor?.nome, r.apelido?.nome) || v.cor_nome || "—";
    }
    return v.label || v.cor_nome || "—";
  };

  // Cor base / cor apelido SEPARADOS (dono ago/2026: 1ª linha cor base, 2ª linha apelido — igual
  // aos painéis do Resumo). Variante real → nomes do artigo; planejada → cor_nome + apelido via
  // coresCombos (fallback: sufixo do label composto).
  const apelidoDeCombo = new Map(coresCombos.map((c) => [c.cor_apelido_id, c.apelido_nome]));
  const corEApelido = (v: PtVariante): { cor: string; apelido: string | null } => {
    if (v.variante_tecido_id) {
      const r = realById.get(v.variante_tecido_id);
      if (r) return { cor: r.cor?.nome || v.cor_nome || "—", apelido: r.apelido?.nome || null };
    }
    const cor = v.cor_nome || v.label || "—";
    const apelido =
      (v.cor_apelido_id ? apelidoDeCombo.get(v.cor_apelido_id) : null) ??
      (v.label && v.cor_nome && v.label.startsWith(`${v.cor_nome} - `) ? v.label.slice(v.cor_nome.length + 3) : null);
    return { cor, apelido: apelido || null };
  };
  const cmpVar = (a: PtVariante, b: PtVariante) => {
    const ca = corEApelido(a), cb = corEApelido(b);
    return ca.cor.localeCompare(cb.cor, "pt-BR", { sensitivity: "base" }) ||
      (ca.apelido ?? "").localeCompare(cb.apelido ?? "", "pt-BR", { sensitivity: "base" });
  };

  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmRemSubs, setConfirmRemSubs] = useState<string | null>(null); // substituto pendente de confirmar remoção
  // F1 A2: as cores OCULTAS neste card NÃO contam como "usadas" — reaparecem como opção do "+ adicionar cor".
  const visiveis = material.variantes.filter((v) => !v.oculta);
  const usados = new Set(visiveis.map((v) => varKey(v)));
  const usadosCombo = new Set(visiveis.map((v) => comboKey(v.cor_id, v.cor_apelido_id)).filter((k) => k !== "|"));
  // opções: com artigo → variantes do POOL (principal + substitutos) ainda não usadas; sem artigo →
  // todas as combinações. Em ordem ALFABÉTICA cor base → apelido (dono ago/2026).
  const cmpNome = (a: string | null | undefined, b: string | null | undefined) =>
    (a ?? "").localeCompare(b ?? "", "pt-BR", { sensitivity: "base" });
  const opcoesArtigo = variantesArtigo
    .filter((v) => !usados.has(v.id) && !usadosCombo.has(comboKey(v.cor_id, v.cor_apelido_id)))
    .sort((a, b) => cmpNome(a.cor?.nome, b.cor?.nome) || cmpNome(a.apelido?.nome, b.apelido?.nome));
  const opcoesCombo = coresCombos
    .filter((c) => !usadosCombo.has(comboKey(c.cor_id, c.cor_apelido_id)))
    .sort((a, b) => cmpNome(a.cor_nome, b.cor_nome) || cmpNome(a.apelido_nome, b.apelido_nome));
  // Rótulo da opção do menu de cores: com >1 artigo no pool, prefixa "Nome do artigo · cor" (estilo
  // ModeloTecidosSection) pra não confundir de qual tecido é cada cor.
  const nomeArtigoDe = (id: string) => artigoMap.get(id)?.nome ?? "Tecido";
  const varianteMenuLabel = (v: VarRow) => {
    const cor = corApelidoLabel(v.cor?.nome, v.apelido?.nome);
    return poolArtigoIds.length > 1 ? `${nomeArtigoDe(v.artigo_id)} · ${cor}` : cor;
  };

  // Cor OCULTA neste card com a mesma identidade (variante ou cor+apelido): re-adicionar DESOCULTA a existente (não duplica).
  const ocultaIgual = (varianteId: string | null, corId: string | null, apelidoId: string | null) => acharOculta(material, varianteId, corId, apelidoId);
  const desocultar = (alvo: PtVariante, ident: Partial<PtVariante>) => onChange(desocultarNoMaterial(material, alvo, ident));
  const addDoArtigo = (v: VarRow) => {
    const oculta = ocultaIgual(v.id, v.cor_id ?? null, v.cor_apelido_id ?? null);
    if (oculta) {
      desocultar(oculta, { variante_tecido_id: v.id, cor_id: v.cor_id ?? null, cor_apelido_id: v.cor_apelido_id ?? null,
        label: corApelidoLabel(v.cor?.nome, v.apelido?.nome), cor_nome: v.cor?.nome ?? null });
      setMenuOpen(false);
      return;
    }
    const nova: PtVariante = {
      variante_tecido_id: v.id, cor_id: v.cor_id ?? null, cor_apelido_id: v.cor_apelido_id ?? null,
      ordem: 0, multiplicador: 1, grades: {}, grade_total: 0,
      label: corApelidoLabel(v.cor?.nome, v.apelido?.nome), cor_nome: v.cor?.nome ?? null,
    };
    onChange({ ...material, variantes: renum([...material.variantes, nova]) });
    setMenuOpen(false);
  };
  const addPlanejada = (c: { cor_id: string; cor_nome: string; cor_apelido_id: string; apelido_nome: string }) => {
    const oculta = ocultaIgual(null, c.cor_id, c.cor_apelido_id);
    if (oculta) { desocultar(oculta, {}); setMenuOpen(false); return; }
    const nova: PtVariante = {
      variante_tecido_id: null, cor_id: c.cor_id, cor_apelido_id: c.cor_apelido_id,
      ordem: 0, multiplicador: 1, grades: {}, grade_total: 0,
      label: `${c.cor_nome} - ${c.apelido_nome}`, cor_nome: c.cor_nome,
    };
    onChange({ ...material, variantes: renum([...material.variantes, nova]) });
    setMenuOpen(false);
  };

  const escolherArtigo = (id: string) => {
    const a = base.find((x) => x.id === id) ?? null;
    // NÃO limpa as cores: as planejadas que casarem viram variante (auto-upgrade); as que não, viram divergentes
    onChange({
      ...material, artigo_id: id || null,
      artigo_nome: a?.nome ?? null, unidade_medida: a?.unidade_medida ?? null,
      rendimento: a?.rendimento ?? null, preco_por_metro: a?.preco_por_metro ?? null,
    });
  };

  // Substitutos (set/2026, portado do Desenvolvimento) — tecidos/forros que também podem ser
  // usados quando o principal acaba. Opções: mesmo PAPEL do bloco (tecido/forro), menos o
  // principal e os já-extras.
  const substitutoOptions = base.filter((a) => a.id !== material.artigo_id && !artigoIdsExtra.includes(a.id));
  const addSubstituto = (id: string) => {
    if (!id || artigoIdsExtra.includes(id)) return;
    onChange({ ...material, artigo_ids_extra: [...(material.artigo_ids_extra ?? []), id] });
  };
  // Remover substituto: tira do array manual E remove as variantes daquele artigo (senão o substituto
  // voltaria como DERIVADO pelas variantes que sobraram). `variante_artigo_id` identifica o artigo da
  // variante; sem ele (planejadas/cross-artigo), não são deste substituto — ficam.
  const aplicarRemocaoSubstituto = (id: string) => {
    onChange({
      ...material,
      artigo_ids_extra: (material.artigo_ids_extra ?? []).filter((x) => x !== id),
      variantes: renum(material.variantes.filter((v) => (v.variante_artigo_id ?? null) !== id)),
    });
  };
  // Se o substituto tem cor(es) com peças planejadas (grade_total > 0), remover perde essas peças —
  // confirma antes (padrão do sistema: AlertDialog em ação sensível). Sem peças → remove direto.
  const removerSubstituto = (id: string) => {
    const comPecas = material.variantes.some((v) => (v.variante_artigo_id ?? null) === id && (Number(v.grade_total) || 0) > 0);
    if (comPecas) setConfirmRemSubs(id);
    else aplicarRemocaoSubstituto(id);
  };

  const multiFornecedor = poolArtigoIds.length > 1;
  // F1 B1 (dono 06/nov): de qual TECIDO (artigo) é esta cor — só relevante com substituto (pool > 1).
  // Usa `variante_artigo_id` (artigo real da cor, devolvido pela árvore); senão resolve pela variante
  // real (`realById`); cai no artigo PRINCIPAL quando a cor é planejada (sem artigo real).
  const artigoIdDaVariante = (v: PtVariante): string | null =>
    v.variante_artigo_id ?? (v.variante_tecido_id ? realById.get(v.variante_tecido_id)?.artigo_id : null) ?? material.artigo_id ?? null;
  const nomeTecidoDaVariante = (v: PtVariante): string => {
    const id = artigoIdDaVariante(v);
    return id ? nomeArtigoDe(id) : "Tecido";
  };
  // Cabeçalho do grupo = MESMO rótulo do resumo lateral (ModoPlanoView) → grupos casam em nº e ordem.
  const rotuloGrupoDaVariante = (v: PtVariante): string => {
    const id = artigoIdDaVariante(v);
    return rotuloGrupoTecido(nomeTecidoDaVariante(v), id ? fornecedorDe(id) : null);
  };

  return (
    <div className="mb-2 rounded border">
      <div className="bg-muted/60 p-2">
        <div className="flex items-center gap-2">
          <span className="shrink-0 rounded bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">{material.tipo === "tecido" ? "TEC" : "FOR"} {material.numero}</span>
          <select disabled={readOnly} className={cn("min-w-0 flex-1 rounded border bg-background px-2 py-1 text-xs max-md:h-11 max-md:text-base disabled:cursor-not-allowed disabled:opacity-60", !material.artigo_id && CLASSE_PLACEHOLDER, !material.artigo_id && CLASSE_OPCOES_NORMAIS)} value={material.artigo_id ?? ""} onChange={(e) => escolherArtigo(e.target.value)}>
            <option value="">{`Escolher ${rotulo}…`}</option>
            {artigosVisiveis.map((a) => { const f = fornecedorDe(a.id); return (<option key={a.id} value={a.id}>{a.nome}{f ? ` · ${f}` : ""}{a.unidade_medida === "kg" ? " [kg]" : ""}</option>); })}
          </select>
          {!readOnly && (() => {
            // Lacrado: o bloco do Tecido 1 que tem peças na grade não sai (levaria a grade junto).
            const travaRemover = lacrado && material.variantes.some((v) => linhaTemPeca({ variante_numero: v.ordem, grades: v.grades, grade_total: v.grade_total }));
            return <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={onRemove} disabled={travaRemover} title={travaRemover ? textoLacre ?? undefined : undefined}><X className="h-3 w-3" /></Button>;
          })()}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          {categoriaNome && (
            <span className="shrink-0 rounded-full border bg-background px-2 py-0.5 text-[10px] text-muted-foreground" title="Categoria do tecido (cadastro)">{categoriaNome}</span>
          )}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1 text-xs">
            {/* Fonte do consumo (item 3c): quando o CAD tem consumo preenchido (>0) ele VENCE o BOM
                do Dev e o plano — marcador "CAD" com tooltip, sem poluir. */}
            {(Number(material.consumo_cad) || 0) > 0 && (
              <span className="shrink-0 rounded bg-primary/10 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-primary" title="Consumo do CAD (fonte mais adiantada — vence o BOM do Desenvolvimento)">CAD</span>
            )}
            <span className="text-muted-foreground">consumo</span>
            <NumberInput disabled={readOnly} blankZero placeholder="ex. 0" className="h-7 w-16 text-right max-md:h-11 max-md:text-base" value={material.consumo} data-colab-path={`pt-consumo:${material.id ?? `${material.tipo}#${material.numero}`}`} onChange={(e) => onChange({ ...material, consumo: Number(e.target.value) || 0 })} />
            <span className="text-muted-foreground">m/pç</span>
          </div>
          {/* LOSS do tecido (17/dez; 2ª linha própria e editável também com card, dono 18/dez): a perda % do material conta no consumo (consumo × (1 + loss/100)) em toda a necessidade de compra.
              MESMA regra do consumo: só trava com `readOnly` (card lançado / na Explosão / custo fechado); no Salvar vai para o card (modelo_tecidos.loss_percent) e, se MUDOU e o CAD já está preenchido, também para a "% Loss CAD" (20261231375000). 0..100, vazio = 0 (`clampLoss`). */}
          <div className="flex basis-full items-center justify-end gap-1 whitespace-nowrap text-xs">
            <span className="text-muted-foreground">% Loss</span>
            <NumberInput disabled={readOnly} blankZero placeholder="ex. 0" aria-label="% Loss" className="h-7 w-16 text-right max-md:h-11 max-md:text-base" value={material.loss_percent} data-colab-path={`pt-loss:${material.id ?? `${material.tipo}#${material.numero}`}`} onChange={(e) => onChange({ ...material, loss_percent: clampLoss(e.target.value) })} />
            {/* ocupa a largura do "m/pç" da linha de cima: os 2 campos ficam alinhados */}
            <span aria-hidden className="invisible">m/pç</span>
          </div>
        </div>
        {/* consumo 0 zera reserva/comprometido/a comprar em silêncio (auditoria jul/2026:
            um card foi à explosão contando 0) — aviso honesto no lugar do silêncio. */}
        {(Number(material.consumo) || 0) <= 0 && material.artigo_id && !material.variantes.some((v) => v.metragem_enviada != null) && (
          <p className="mt-1 text-[10px] font-medium text-amber-700">consumo não preenchido — este {material.tipo === "forro" ? "forro" : "tecido"} conta 0 m nas contas</p>
        )}

        {/* Substitutos (set/2026, portado do Desenvolvimento): mesmo tecido de fornecedores
            diferentes / tecidos alternativos "quando o principal acaba". Só com o principal já
            escolhido; oculto quando travado (readOnly), igual às demais ações. */}
        {!readOnly && material.artigo_id && (
          <div className="mt-1.5 space-y-1">
            <div className="flex flex-wrap items-center gap-1">
              {artigoIdsExtra.map((id) => (
                <Badge key={id} variant="secondary" className="gap-1">
                  {artigoMap.get(id)?.nome ?? id}
                  {(() => {
                    // Lacrado: tirar o substituto derruba as cores dele; se alguma tem grade (ou muda a posição de uma que tem), não sai.
                    const motivoSub = lacrado ? motivoRemoverCoresPt(material, material.variantes.filter((v) => (v.variante_artigo_id ?? null) === id)) : null;
                    return (
                      <button type="button" aria-label="Remover" disabled={motivoSub !== null} title={motivoSub ? textoMotivoCorLacrada(motivoSub) : undefined}
                        className="ml-0.5 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-inherit" onClick={() => removerSubstituto(id)}>
                        <X className="h-3 w-3" />
                      </button>
                    );
                  })()}
                </Badge>
              ))}
              {substitutoOptions.length > 0 && (
                <Select value="" onValueChange={addSubstituto}>
                  <SelectTrigger className="h-7 w-auto min-w-[150px] text-xs">
                    <SelectValue placeholder={`+ adicionar ${material.tipo === "forro" ? "forro" : "tecido"} substituto`} />
                  </SelectTrigger>
                  <SelectContent>
                    {substitutoOptions.map((a) => {
                      const f = fornecedorDe(a.id);
                      return <SelectItem key={a.id} value={a.id}>{a.nome}{f ? ` · ${f}` : ""}</SelectItem>;
                    })}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="p-2">
        {/* cores selecionadas (variantes) + fantasmas do grupo (Modo Plano) */}
        {material.variantes.every((v) => v.oculta) && fantasmas.length === 0 ? (
          <div className="rounded border border-dashed p-2 text-center text-[10px] italic text-muted-foreground">Nenhuma cor. “+ adicionar cor” para escolher as variantes.</div>
        ) : (() => {
          // Variantes em ordem ALFABÉTICA (cor base → apelido) só na EXIBIÇÃO (dono, jul/2026) —
          // copia p/ ordenar, sem mexer no material.variantes salvo (não suja o form nem renumera).
          // As FANTASMAS (união do grupo, Modo Plano) entram junto na mesma ordenação, marcadas
          // p/ render esmaecido; ao digitar peças elas se promovem a reais (`promoverFantasma`).
          // F1 A2/A3: as OCULTAS não entram na lista. No Modo Plano, se a cor oculta é do grupo (outro card a tem), vira
          // um ESPAÇADOR da mesma altura — as linhas deste card continuam alinhadas com as dos vizinhos e com o resumo.
          const chavesGrupo = new Set((variantesGrupo ?? []).map((g) => varKey(g)));
          const ordenadas = [
            ...material.variantes.filter((v) => !v.oculta || chavesGrupo.has(varKey(v))).map((v) => ({ v, fantasma: false, espacador: !!v.oculta })),
            ...fantasmas.map((v) => ({ v, fantasma: true, espacador: false })),
          ].sort((a, b) => cmpVar(a.v, b.v));
          const linha = ({ v, fantasma, espacador }: { v: PtVariante; fantasma: boolean; espacador: boolean }, vi: number) => {
            if (espacador) return <div key={`${varKey(v)}-${vi}`} className="h-[var(--h-var,auto)] border-t border-dashed first:border-t-0" aria-hidden />;
            const div = !fantasma && divergente(v);
            const planejada = !fantasma && !v.variante_tecido_id;
            // prod #9 (L7): pç ≠ soma dos tamanhos (mapa não vazio) — só avisa; o texto completo vai no ícone de alerta.
            const somaTam = fantasma ? null : somaTamanhosDivergente(v);
            const { cor, apelido } = corEApelido(v);
            // Distribuição por produto: cor do T1 distribuída OU cor de bloco amarrada = pç SÓ LEITURA (derivado).
            // Levantado do antigo IIFE p/ alimentar tanto a 3ª linha de selos quanto os inputs à direita.
            const distribuida = !fantasma && distLigado && ehT1 && temDistribuicao(v.distribuicao);
            // E1 (D3/D4/P3 = B): 0 pç = cor "não usada" — fica na vaga, apagadinha e editável (digitar pç > 0 a devolve).
            const apagada = !fantasma && naoUsada(v);
            // E1 delta da sobra (§13.3/§13.7): o ESTADO da cor no mesmo lugar do âmbar de antes (ao lado do pç; só Tecido 1: é a grade do card) — vermelho "Sobram X peças…", cinza "Confirmado por …",
            // âmbar "… esta cor está com total que não se encaixa …" e o âmbar "fora da proporção" de sempre. "Não fecha" segue no triângulo vermelho "+N" e no texto abaixo da lista.
            const estado = fantasma ? OK_ESTADO : estadoDe(v);
            const textoSinal = estado.tipo === "fora" ? null : textoDoEstado(estado);
            const comSinal = estado.tipo !== "ok" && estado.tipo !== "nao_fecha";
            const servidas = !fantasma && atendimento ? (atendimento.porCor.get(varKey(v)) ?? []) : [];
            const temAtendeInterativo = !fantasma && !!atendimento && !!dist?.t1;
            // 3 LINHAS NA COLUNA DA COR (dono dez/2026): cor base · apelido · SELO PRINCIPAL [+ ícone de alerta "+N"].
            // Os MESMOS condicionais de antes (fantasma/divergente/planejada/multiFornecedor/distribuída/atende a);
            // só muda ONDE aparecem. Selos informativos listados por PRIORIDADE; o 1º aplicável vira o principal.
            // "divergente" e o aviso de soma de tamanhos NUNCA entram como texto na 3ª linha — sempre no ícone.
            type Selo = { texto: string; className: string; dica?: string };
            const selos: Selo[] = [];
            if (distribuida) selos.push({ texto: "distribuído", className: "rounded bg-primary/10 px-1 text-[9px] font-medium text-primary" });
            if (fantasma) selos.push({ texto: "do grupo", className: "rounded bg-muted px-1 text-[9px] font-medium text-muted-foreground" });
            if (planejada) selos.push({ texto: "planejada", className: "rounded bg-amber-100 px-1 text-[9px] font-medium text-amber-700" });
            if (!fantasma && multiFornecedor) selos.push({ texto: nomeTecidoDaVariante(v), className: "max-w-[120px] truncate rounded bg-primary/10 px-1 text-[9px] font-medium text-primary" });
            // Selo "atende a N" removido (dono dez/2026): o dropdown/popover "atende a" (AtendeAPopover,
            // à direita, junto do campo pç) já cumpre esse papel. O AVISO "não atende nenhuma cor" (abaixo) fica.
            // Avisos (alerta vermelho): divergente, soma de tamanhos, não atende nenhuma cor.
            const avisos: string[] = [];
            if (div) avisos.push("Cor não existe nas variantes do tecido (divergente)");
            if (somaTam !== null && !explicadoPelaSobra(estado)) avisos.push(`Os tamanhos somam ${somaTam} — ${ondeAjustarTamanhos}`);
            if (!fantasma && atendimento && servidas.length === 0) avisos.push("Não atende nenhuma cor do Tecido 1");
            // E1 (rodada 1, I3): "não usada" é só a DICA de uma cor sem peças — ocupa o selo principal SOMENTE quando nenhum outro selo se aplica
            // (a linha já está apagadinha). Nunca entra nos extras: cor recém-adicionada (0 pç, "planejada") ou 0 pç de bloco com mais de um tecido não
            // ganha o triângulo VERMELHO "+N" por isso. "Digite as peças" só no Tecido 1: no forro/Tecido 2 o pç é derivado das cores que ele atende.
            const seloNaoUsada: Selo | null = apagada && selos.length === 0
              ? { texto: "não usada", className: "rounded bg-muted px-1 text-[9px] font-medium text-muted-foreground", dica: ehT1 ? "Cor sem peças: não vai para o card. Digite as peças para usar." : "Cor sem peças: não vai para o card." }
              : null;
            const seloPrincipal = selos[0] ?? seloNaoUsada;
            const chipCortado = !fantasma && v.metragem_enviada != null ? `CORTADO · ${fmtMetros(v.metragem_enviada)} m` : null;
            // "+N" = selos informativos restantes + todos os avisos (os extras só aparecem no hover do ícone).
            const extras = [...selos.slice(1).map((s) => s.texto), ...avisos];
            return (
              // key com índice de exibição: uma cor pode aparecer DUPLICADA no material (anomalia de
              // dado — variante repetida no plano/BOM); `varKey(v)` sozinho colidia e disparava o
              // warning "two children with the same key" do React. O índice garante unicidade no
              // render sem mascarar o dado (as duas linhas continuam visíveis).
              // h-[var(--h-var,auto)]: no Modo Plano a var CSS `--h-var` (herdada da faixa) fixa a altura
              // da linha IGUAL à do resumo → alinhamento linha-a-linha. Fora do Modo Plano a var não
              // existe → cai em `auto` (altura natural pelas 3 linhas), comportamento idêntico ao de antes.
              // data-pt-primeira-var na 1ª linha (só Modo Plano, sinalizado por `variantesGrupo`): âncora
              // que o ModoPlanoView mede p/ empurrar o topo do resumo e alinhar a 1ª variante (encaixe do topo).
              <div key={`${varKey(v)}-${vi}`} data-pt-primeira-var={variantesGrupo && vi === 0 ? "" : undefined} className={`flex h-[var(--h-var,auto)] items-center gap-2 border-t border-dashed py-1 text-xs first:border-t-0 ${div ? "rounded bg-red-50" : ""} ${fantasma || apagada ? "opacity-55" : ""}`}>
                <VarianteSwatch nome={v.cor_nome ?? v.label ?? undefined} />
                {/* Coluna da cor em 3 LINHAS FIXAS: cor base · apelido · selo principal (o ícone de alerta é coluna própria ao lado).
                    As 3 linhas existem sempre (apelido/selo vazios ocupam a altura) → toda variante tem a
                    mesma altura, com ou sem apelido/selo (justify-center centraliza no --h-var do Modo Plano). */}
                <span className="flex min-w-0 flex-1 flex-col justify-center" title={nomeVariante(v)}>
                  <span className="block truncate">{cor}</span>
                  <span className="block min-h-[14px] truncate text-[10px] leading-tight text-muted-foreground">{apelido || " "}</span>
                  <span className="flex min-h-[14px] min-w-0 items-center gap-1 overflow-hidden">
                    {/* LOSS do tecido: card JÁ cortado — esta cor conta pela metragem ENVIADA à Explosão (0 = sem linha lá), não por consumo × peças. Não vem da cor "do grupo" (fantasma) de outro card. */}
                    {chipCortado && <span className="shrink-0 whitespace-nowrap rounded bg-muted px-1 text-[10px]" title="Card já cortado: a necessidade desta cor é a metragem enviada à Explosão, não consumo × peças">{chipCortado}</span>}
                    {seloPrincipal ? <span className={seloPrincipal.className} title={seloPrincipal.dica}>{seloPrincipal.texto}</span> : (!chipCortado && <span className="text-[9px]">{" "}</span>)}
                  </span>
                </span>
                {/* COLUNA PRÓPRIA do ícone de alerta vermelho (dono dez/2026), alinhada na ALTURA DO CAMPO pç
                    (1ª linha do bloco pç/metragem) — mesma estrutura de 2 sub-linhas (flex-col justify-center
                    gap-0.5) do bloco pç/metragem: ícone na 1ª linha h-7 (= altura do campo pç), 2ª linha vazia
                    (= metragem). Só com selos extras/avisos; senão espaçador de mesma largura (w-4) p/ não
                    desalinhar. Divergente e soma-de-tamanhos entram aqui (hover +N). */}
                {extras.length > 0 ? (
                  <span className="flex shrink-0 flex-col justify-center gap-0.5">
                    <TooltipProvider delayDuration={0}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button type="button" aria-label="Mais avisos desta cor" onClick={(e) => e.stopPropagation()}
                            className="flex h-7 items-center gap-0.5 text-[9px] font-medium text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <AlertTriangle className="h-3 w-3" />{extras.length > 1 ? `+${extras.length}` : ""}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-[280px] space-y-1 text-xs leading-snug">
                          <ul className="list-disc pl-4">{extras.map((t, i) => <li key={i}>{t}</li>)}</ul>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    <span className="h-[14px]" aria-hidden />
                  </span>
                ) : (
                  <span className="w-4 shrink-0" aria-hidden />
                )}
                {/* BLOCO VERTICAL pç/metragem (empilhado, aproveitando a altura das 3 linhas):
                    cima = [campo pç] pç · baixo = [metros] m. Rótulos "pç"/"m" VISÍVEIS (não viram tooltip).
                    O AtendeAPopover interativo fica junto do campo pç (linha de cima). */}
                <span className="flex shrink-0 flex-col items-end justify-center gap-0.5">
                  <span className="flex items-center justify-end gap-1">
                    {comSinal && (
                      // E1 (D2, sinal "discreto" do desenho 5.1.4; delta da sobra §13.3): só um ícone junto do pç, na cor do estado (`CLASSE_ESTADO`) — o texto mora na dica (hover/foco) e, para sobra/confirmada/não se encaixa, também
                      // abaixo da lista. "Fora da proporção" segue âmbar e só na dica. Não impede salvar (a sobra pede a confirmação no Salvar).
                      <TooltipProvider delayDuration={0}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button type="button" aria-label={textoSinal ?? "fora da proporção"} data-estado-grade={estado.tipo} onClick={(e) => e.stopPropagation()}
                              className={`flex h-5 shrink-0 items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${CLASSE_ESTADO[estado.tipo]}`}>
                              {estado.tipo === "confirmada" ? <Info className="h-3 w-3" aria-hidden /> : <AlertTriangle className="h-3 w-3" aria-hidden />}
                            </button>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-[260px] text-xs leading-snug">
                            {textoSinal ?? "fora da proporção — os tamanhos do card não seguem a proporção. Mudar o pç ou a proporção os refaz."}
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                    {temAtendeInterativo && (
                      <AtendeAPopover materialKey={materialKey} cor={v} bloco={material.variantes} t1={dist!.t1!} at={atendimento!}
                        consumo={material.consumo} rotulo={rotulo} nomeCor={nomeCorCurto} readOnly={readOnly}
                        onChange={(a) => setAtende(v, a)} />
                    )}
                    {distribuida || servidas.length > 0 ? (
                      <span className="flex h-7 w-12 items-center justify-end gap-0.5 tabular-nums"
                        title={distribuida ? "Só leitura — muda pelo Distribuir por loja" : "Soma das cores do Tecido 1 que ele atende"}>
                        <Lock className="h-3 w-3 text-muted-foreground" />{v.grade_total ?? 0}
                      </span>
                    ) : (
                      <NumberInput disabled={readOnly || lacrado} title={textoLacre ?? undefined} integer blankZero placeholder="0" className="h-7 w-12 text-right" value={fantasma ? 0 : (v.grade_total ?? 0)} data-colab-path={fantasma ? undefined : `pt-grade:${material.id ?? `${material.tipo}#${material.numero}`}:${varKey(v)}`} onChange={(e) => fantasma ? promoverFantasma(v, Number(e.target.value) || 0) : setGrade(v, Number(e.target.value) || 0)} />
                    )}
                    <span className="w-4 text-[9px] text-muted-foreground">pç</span>
                  </span>
                  <span className="flex items-center justify-end gap-1 text-[10px] tabular-nums text-muted-foreground">
                    <span className="w-12 text-right">{fmtMetros(metrosDaVariante(material, fantasma ? { grade_total: 0, multiplicador: v.multiplicador, metragem_enviada: null } : v))}</span>
                    <span className="w-4">m</span>
                  </span>
                </span>
                {/* Botão X (ocultar cor) no FIM da linha, à DIREITA (como era originalmente), centralizado
                    na vertical. readOnly/fantasma = espaçador de mesma largura (alinhamento). */}
                {!readOnly && !fantasma ? (() => {
                  // Lacrado: a cor que tem grade (ou que, ao sair, mudaria a posição de uma que tem) não oculta — a MESMA regra de `motivoCorLacrada`.
                  const motivoCor = lacrado ? motivoCorTecido1Pt(material, v) : null;
                  return <Button variant="ghost" size="icon" className="h-5 w-5 shrink-0" onClick={() => ocultarVariante(v)} disabled={motivoCor !== null} title={motivoCor ? textoMotivoCorLacrada(motivoCor) : "Ocultar cor neste produto"} aria-label="Ocultar cor neste produto"><X className="h-3 w-3" /></Button>;
                })() : (
                  <span className="w-5 shrink-0" aria-hidden />
                )}
              </div>
            );
          };
          // Agrupa por TECIDO (artigo) de cada variante (F1 B1): principal e substituto do MESMO fornecedor
          // ficam em grupos SEPARADOS. Preserva a ordenação alfabética DENTRO de cada grupo (a lista já
          // veio ordenada por cmpVar). Cabeçalho só quando há >1 grupo — espelha o resumo lateral
          // (`TabelaVariantes.mostrarFornecedor`) → mesma contagem de linhas, alinhamento linha-a-linha.
          const porTecido = new Map<string, { v: PtVariante; fantasma: boolean; espacador: boolean }[]>();
          ordenadas.forEach((row) => {
            const t = rotuloGrupoDaVariante(row.v);
            const arr = porTecido.get(t) ?? [];
            arr.push(row);
            porTecido.set(t, arr);
          });
          if (!multiFornecedor || porTecido.size <= 1) return ordenadas.map((row, vi) => linha(row, vi));
          return Array.from(porTecido.entries())
            .sort(([a], [b]) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }))
            .map(([tecido, rows]) => (
              <div key={tecido}>
                {/* h-[var(--h-fornec,auto)]: casa a altura do cabeçalho do grupo com o do resumo
                    no Modo Plano; fora dele, altura natural. */}
                <p className="flex h-[var(--h-fornec,auto)] items-center truncate text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">{tecido}</p>
                {rows.map((row) => linha(row, ordenadas.indexOf(row)))}
              </div>
            ));
        })()}

        {/* prod #9 (L7): pç da cor ≠ soma dos tamanhos gravados (mapa não vazio). Não redistribui — o ajuste é no
            Planejamento (a grade por tamanho do card). Texto fora da linha p/ não mudar a altura (Modo Plano). */}
        {(() => {
          const dif = material.variantes
            .map((v, i) => ({ v, i, soma: somaTamanhosDivergente(v), estado: estadoDe(v) }))
            .filter((x): x is { v: PtVariante; i: number; soma: number; estado: EstadoGrade } => x.soma !== null && !explicadoPelaSobra(x.estado));
          // E1 delta da sobra: as mensagens das cores com sobra pela proporção (uma por cor, na ordem fixa do estado) — vermelho / cinza / âmbar, com o nome da cor
          const sobras = material.variantes
            .map((v, i) => ({ v, i, estado: estadoDe(v) }))
            .filter((x) => explicadoPelaSobra(x.estado))
            .map((x) => ({ ...x, texto: textoDoEstado(x.estado) }))
            .filter((x): x is { v: PtVariante; i: number; estado: EstadoGrade; texto: string } => x.texto !== null);
          return dif.length > 0 || sobras.length > 0 ? (
            <div className="mt-1 space-y-0.5">
              {dif.map(({ v, i, soma }) => (
                // key com o índice (fix round 1, B1): a mesma cor pode vir duplicada no material e `varKey` colide
                <p key={`${varKey(v)}-${i}`} className="flex items-start gap-1 text-[10px] font-medium text-amber-700">
                  <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
                  <span>{nomeCorCurto(v)}: {v.grade_total ?? 0} pç, mas os tamanhos somam {soma} — {ondeAjustarTamanhos}</span>
                </p>
              ))}
              {sobras.map(({ v, i, estado, texto }) => (
                <p key={`sobra-${varKey(v)}-${i}`} data-estado-grade={estado.tipo} className={`flex items-start gap-1 text-[10px] font-medium ${CLASSE_ESTADO[estado.tipo]}`}>
                  {estado.tipo === "confirmada" ? <Info className="mt-px h-3 w-3 shrink-0" aria-hidden /> : <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />}
                  <span>{nomeCorCurto(v)}: {texto}</span>
                </p>
              ))}
            </div>
          ) : null;
        })()}

        {/* Distribuição por produto (R14): cor do Tecido 1 sem nenhuma cor deste bloco → aviso âmbar (fica fora do "a comprar"). */}
        {atendimento && dist?.t1 && material.variantes.length > 0 && (() => {
          const livres = dist.t1.filter((t) => !atendimento.servidaPor.has(varKey(t)));
          return livres.length > 0 ? (
            <p className="mt-1 text-[10px] font-medium text-amber-700">Sem cor deste {rotulo}: {livres.map(nomeCorCurto).join(", ")}</p>
          ) : null;
        })()}

        {/* ações — escondidas quando travado (enviado à Explosão) */}
        {(!readOnly || acaoExtra) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {!readOnly && (
              <Button variant="outline" size="sm" className="h-7 gap-1 text-[11px]" onClick={() => setMenuOpen((o) => !o)}><Plus className="h-3 w-3" />adicionar cor</Button>
            )}
            {/* Distribuição por produto: "Distribuir por loja" (só Tecido 1) — também travado (abre só leitura, P-22). */}
            {acaoExtra}
            {!readOnly && temDivergentes && (() => {
                // Lacrado: tirar as divergentes derruba cor que tem grade (ou muda a posição de uma que tem)? Então não tira.
                const motivoDiv = lacrado ? motivoRemoverCoresPt(material, material.variantes.filter(divergente)) : null;
                return <Button variant="ghost" size="sm" className="h-7 gap-1 text-[11px] text-red-600 hover:text-red-700" onClick={removerDivergentes} disabled={motivoDiv !== null} title={motivoDiv ? textoMotivoCorLacrada(motivoDiv) : undefined}><AlertTriangle className="h-3 w-3" />remover divergentes</Button>;
              })()}
          </div>
        )}

        {/* menu de cores (in-flow p/ não recortar) */}
        {menuOpen && (
          <div className="mt-1 max-h-52 overflow-y-auto rounded border bg-background p-1">
            <div className="px-1 py-0.5 text-[9px] uppercase tracking-wide text-muted-foreground">
              {material.artigo_id ? "Cores do tecido" : "Adicionar cor (base + apelido)"}
            </div>
            {material.artigo_id ? (
              opcoesArtigo.length ? opcoesArtigo.map((v) => (
                <button key={v.id} type="button" onClick={() => addDoArtigo(v)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-xs hover:bg-muted">
                  <VarianteSwatch nome={v.cor?.nome ?? undefined} /><span className="truncate">{varianteMenuLabel(v)}</span>
                </button>
              )) : <div className="px-1.5 py-1 text-[10px] text-muted-foreground">Todas as cores do tecido já adicionadas.</div>
            ) : (
              opcoesCombo.length ? opcoesCombo.map((c) => (
                <button key={comboKey(c.cor_id, c.cor_apelido_id)} type="button" onClick={() => addPlanejada(c)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-xs hover:bg-muted">
                  <VarianteSwatch nome={c.cor_nome} /><span className="truncate">{c.cor_nome} <span className="text-muted-foreground">/ {c.apelido_nome}</span></span>
                </button>
              )) : <div className="px-1.5 py-1 text-[10px] text-muted-foreground">Todas as cores já adicionadas.</div>
            )}
          </div>
        )}
      </div>

      {/* Confirmação ao remover substituto com peças planejadas (evita perda silenciosa, achado da
          revisão). Montado só quando há um pendente (nasce limpo). */}
      {confirmRemSubs && (
        <AlertDialog open onOpenChange={(o) => !o && setConfirmRemSubs(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remover {artigoMap.get(confirmRemSubs)?.nome ?? "substituto"}?</AlertDialogTitle>
              <AlertDialogDescription>
                Este {rotulo} alternativo tem cores com peças planejadas. Remover vai apagar essas cores e
                suas quantidades deste material. As cores planejadas (sem variante) e de outros tecidos permanecem.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={() => { aplicarRemocaoSubstituto(confirmRemSubs); setConfirmRemSubs(null); }}>Remover</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
