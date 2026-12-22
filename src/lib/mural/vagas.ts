/**
 * Mural em Estilo & Engenharia — as VAGAS (Parte 2, Task 10), parte PURA (sem React, sem Supabase). Desenho § 5.5; plano D8–D10 e D21.
 * Uma vaga é um lugar reservado no quadro (coleção › subcoleção › lançamento › Novidade ou Repetição, com o tecido da fila) que depois vira um card.
 *  · `podeExcluirVaga` — "×" só de quem criou ou do administrador (o servidor confere de novo: `mural_sem_permissao_autor`);
 *  · `lugarDaVaga` — onde a vaga está, em texto e em dados: o diálogo "Deseja criar este card?" e a Repetição (a data do lançamento) leem daqui;
 *  · `basesDaRepeticao`/`filtrarBases` — o "Card base" da Repetição: SÓ cards internos (D21: o Duplicar copia a ficha inteira; comprado nasce pelas telas de Produto Acabado/Importado) e não reprovados; os do
 *    MESMO Tecido 1 da vaga vêm primeiro (o resto também aparece: o diálogo avisa quando o tecido difere);
 *  · `vagaDoPlanoPadrao` — a vaga do Plan. Tecido que já vem marcada: UMA só = a marcada; nenhuma ou várias = "criar sem usar vaga do plano" (a pessoa escolhe).
 * O servidor é a autoridade em tudo (`mural_vaga_virar_card`/`mural_vaga_concluir` recusam o que não serve); aqui só se escolhe o que mostrar.
 */
import { nomeLancamento } from "@/lib/lancamentos-opcoes";
import { dataDoLancamento } from "./organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao, MuralVaga } from "./tipos";

const collator = new Intl.Collator("pt-BR", { numeric: true });
const cmp = (a: string, b: string): number => collator.compare(a, b);
const txt = (v: string | null | undefined): string | null => {
  const t = typeof v === "string" ? v.trim() : "";
  return t || null;
};

export const NOME_SEM_SUBCOLECAO_VAGA = "Sem subcoleção";
export const NOME_TECIDO_SEM_NOME_VAGA = "Tecido sem nome";

/** A vaga é do usuário (autor) ou ele administra a loja? Sem usuário ou vaga sem autor, só o administrador. */
export function podeExcluirVaga(vaga: Pick<MuralVaga, "criadoPor">, usuarioId: string | null | undefined, admin: boolean): boolean {
  if (admin) return true;
  return !!usuarioId && !!vaga.criadoPor && vaga.criadoPor === usuarioId;
}

export type LugarDaVaga = {
  colecao: MuralColecao | null; colecaoNome: string;
  sub: MuralSubcolecao | null; subcolecaoNome: string;
  /** O número do lançamento (texto) ou null. */
  semana: string | null;
  /** "Lançamento <nome>" ou "Sem lançamento" (o mesmo título do bloco do quadro). */
  lancamentoTitulo: string;
  /** `AAAA-MM-DD` do lançamento (a mesma data do bloco) ou null. */
  data: string | null;
  grupoNome: "Novidade" | "Repetição";
  tecidoNome: string;
};

/** Onde a vaga está. Coleção, subcoleção ou tecido que a entrada não conhece (outra pessoa apagou no meio) não quebram: o nome sai vazio / "Sem subcoleção" / "Tecido sem nome". */
export function lugarDaVaga(vaga: MuralVaga, e: Pick<EntradaMural, "colecoes" | "subcolecoes" | "lancamentos" | "artigos">): LugarDaVaga {
  const colecao = e.colecoes.find((c) => c.id === vaga.colecaoId) ?? null;
  const sub = vaga.subcolecaoId ? e.subcolecoes.find((s) => s.id === vaga.subcolecaoId) ?? null : null;
  const semana = txt(vaga.semana);
  const nomeTecido = vaga.artigoId && Object.prototype.hasOwnProperty.call(e.artigos, vaga.artigoId) ? txt(e.artigos[vaga.artigoId]) : null;
  return {
    colecao, colecaoNome: colecao?.nome ?? "",
    sub, subcolecaoNome: sub?.nome ?? NOME_SEM_SUBCOLECAO_VAGA,
    semana,
    lancamentoTitulo: semana ? `Lançamento ${nomeLancamento(e.lancamentos, semana)}` : "Sem lançamento",
    data: dataDoLancamento(sub, semana, colecao ?? undefined),
    grupoNome: vaga.grupo === "repeticao" ? "Repetição" : "Novidade",
    tecidoNome: nomeTecido ?? NOME_TECIDO_SEM_NOME_VAGA,
  };
}

/** REF crescente (ordem natural), sem REF por último; empate → nome → id (a mesma ordem das filas do quadro). */
function porRefEntaoNome(a: MuralCard, b: MuralCard): number {
  const ra = txt(a.ref), rb = txt(b.ref);
  if (ra && !rb) return -1;
  if (!ra && rb) return 1;
  if (ra && rb) {
    const r = cmp(ra, rb);
    if (r !== 0) return r;
  }
  return cmp(a.nome, b.nome) || cmp(a.id, b.id);
}

/** Os cards que servem de "Card base": internos e não reprovados. `mesmoTecido` = o Tecido 1 do card é o da vaga (primeiro); `outros` = o resto. Não altera `cards`. */
export function basesDaRepeticao(cards: readonly MuralCard[], vaga: Pick<MuralVaga, "artigoId">): { mesmoTecido: MuralCard[]; outros: MuralCard[] } {
  const artigo = txt(vaga.artigoId);
  const validos = cards.filter((c) => c.origem === "interno" && !c.reprovado);
  const mesmoTecido = validos.filter((c) => artigo !== null && txt(c.artigoTecido1) === artigo).sort(porRefEntaoNome);
  const outros = validos.filter((c) => !(artigo !== null && txt(c.artigoTecido1) === artigo)).sort(porRefEntaoNome);
  return { mesmoTecido, outros };
}

const semAcento = (t: string): string => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Filtra por nome, REF ou subcoleção (sem diferenciar maiúscula nem acento). Termo vazio devolve tudo. */
export function filtrarBases(cards: readonly MuralCard[], termo: string): MuralCard[] {
  const t = semAcento(termo.trim());
  if (!t) return [...cards];
  return cards.filter((c) => semAcento([c.nome, c.ref ?? "", c.subcolecao ?? ""].join(" ")).includes(t));
}

/** Uma vaga do plano da lista `mural_vagas_plano`. */
export type VagaDoPlano = { slot_id: string; nome: string; subcolecao_id: string | null; subcolecao_nome: string | null; posicao: number | null };

/** A vaga do Plan. Tecido já marcada ao abrir o diálogo: só quando existe UMA; senão `null` ("criar sem usar vaga do plano"). */
export function vagaDoPlanoPadrao(lista: readonly Pick<VagaDoPlano, "slot_id">[]): string | null {
  return lista.length === 1 ? lista[0].slot_id : null;
}
