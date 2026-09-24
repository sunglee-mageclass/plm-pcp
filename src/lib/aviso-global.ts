// Aviso Global (spec docs/superpowers/specs/2026-09-24-aviso-global-design.md) — lógica PURA, sem Supabase nem React
// (testada em tests/unit/aviso-global.test.ts). QUEM pode ler cada aviso é decidido no banco (RLS); aqui fica o que
// APARECE na tela (loja, validade, ordem, contagem) e as regras do formulário do super admin.
import { format, isValid, parse } from "date-fns";
import { horaValida } from "@/lib/hora";

export type NivelAviso = "informativo" | "manutencao";

/** Linha de public.avisos_globais como a tela usa (datas em ISO, como o PostgREST devolve). */
export type AvisoGlobal = {
  id: string;
  mensagem: string;
  nivel: NivelAviso;
  todas_lojas: boolean;
  lojas: string[];
  inicio_em: string;
  expira_em: string;
  encerrado_em: string | null;
  created_at: string;
};

/** Payload do INSERT (exatamente as colunas com GRANT INSERT na migration 20261001100000). */
export type AvisoInsert = Pick<AvisoGlobal, "mensagem" | "nivel" | "todas_lojas" | "lojas" | "inicio_em" | "expira_em">;

export const NIL_UUID = "00000000-0000-0000-0000-000000000000";
export const MENSAGEM_MAX = 500;
export const ANTECEDENCIA_PADRAO_MIN = 5;
export const VALIDADE_PADRAO_MIN = 30;
export const VALIDADE_MAX_DIAS = 7;
/** Canal Realtime GLOBAL (broadcast) — o evento é só um "toque" SEM conteúdo; quem recebe refaz a busca (RLS). */
export const AVISOS_CANAL = "avisos-globais";
export const AVISOS_EVENTO = "mudou";
/** No máximo 1 busca a cada 5 s disparada por evento (toque do broadcast, reentrada no canal, aba visível, online) —
 *  com "trailing": o ÚLTIMO evento sempre gera uma busca (R6 do G-plano; spec §7). */
export const INTERVALO_BUSCA_MS = 5_000;
export const NIVEL_ROTULO: Record<NivelAviso, string> = { informativo: "Informativo", manutencao: "Manutenção" };

const MIN = 60_000;
const DIA = 24 * 60 * MIN;
const ms = (iso: string | null | undefined): number => (iso ? new Date(iso).getTime() : Number.NaN);

/** Ainda vale: não foi encerrado e a validade não passou. */
export function avisoAtivo(a: Pick<AvisoGlobal, "encerrado_em" | "expira_em">, agora: number): boolean {
  return !a.encerrado_em && ms(a.expira_em) > agora;
}

/** É para a loja em uso? (Loja vazia/sentinela nil = nenhuma — mesma regra da policy.) O super admin lê TODOS os
 *  avisos pela RLS; é este filtro que faz a faixa dele mostrar só os da loja em visualização. */
export function avisoParaLoja(a: Pick<AvisoGlobal, "todas_lojas" | "lojas">, tenantId: string | null | undefined): boolean {
  if (!tenantId || tenantId === NIL_UUID) return false;
  return a.todas_lojas || (a.lojas ?? []).includes(tenantId);
}

/** O que a faixa mostra agora: ativos da loja; Manutenção primeiro; depois pelo início, pela criação e pelo id. */
export function avisosVisiveis(lista: AvisoGlobal[], tenantId: string | null | undefined, agora: number): AvisoGlobal[] {
  const peso = (a: AvisoGlobal) => (a.nivel === "manutencao" ? 0 : 1);
  return lista
    .filter((a) => avisoAtivo(a, agora) && avisoParaLoja(a, tenantId))
    .sort((x, y) =>
      peso(x) - peso(y)
      || (ms(x.inicio_em) || 0) - (ms(y.inicio_em) || 0)
      || x.created_at.localeCompare(y.created_at)
      || x.id.localeCompare(y.id));
}

/** Quanto esperar para a próxima busca: 0 se a última foi há ≥ `intervalo`; senão o que falta (limite com trailing). */
export function esperaParaBuscar(ultimaBusca: number, agora: number, intervalo = INTERVALO_BUSCA_MS): number {
  return Math.max(0, ultimaBusca + intervalo - agora);
}

/** "mm:ss" (ou "h:mm:ss" a partir de 1 hora), arredondado PARA CIMA — "00:00" só no instante do início. */
export function formatarContagem(restanteMs: number): string {
  if (!Number.isFinite(restanteMs)) return "00:00";
  const total = Math.max(0, Math.ceil(restanteMs / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const dois = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${dois(m)}:${dois(s)}` : `${dois(m)}:${dois(s)}`;
}

/** Texto da faixa de Manutenção: contagem até o início; depois dele, "Sistema em manutenção". */
export function textoFaixaManutencao(a: Pick<AvisoGlobal, "inicio_em">, agora: number): string {
  const inicio = ms(a.inicio_em);
  return agora >= inicio ? "Sistema em manutenção" : `Manutenção em ${formatarContagem(inicio - agora)}`;
}

export type SituacaoAviso = "ativo" | "expirado" | "encerrado";
export const SITUACAO_ROTULO: Record<SituacaoAviso, string> = { ativo: "Ativo", expirado: "Expirado", encerrado: "Encerrado" };

export function situacaoAviso(a: Pick<AvisoGlobal, "encerrado_em" | "expira_em">, agora: number): SituacaoAviso {
  if (a.encerrado_em) return "encerrado";
  return ms(a.expira_em) > agora ? "ativo" : "expirado";
}

/** Lista do Admin: ativos primeiro; dentro de cada grupo, os mais novos primeiro. */
export function ordenarAvisosAdmin(lista: AvisoGlobal[], agora: number): AvisoGlobal[] {
  const peso = (a: AvisoGlobal) => (situacaoAviso(a, agora) === "ativo" ? 0 : 1);
  return [...lista].sort((x, y) => peso(x) - peso(y) || ms(y.created_at) - ms(x.created_at) || x.id.localeCompare(y.id));
}

/** "Todas as lojas" ou os nomes das lojas escolhidas (id curto se a loja não está na lista). */
export function rotuloDestino(a: Pick<AvisoGlobal, "todas_lojas" | "lojas">, nomes: Record<string, string>): string {
  if (a.todas_lojas) return "Todas as lojas";
  return (a.lojas ?? []).map((id) => nomes[id] ?? `Loja ${id.slice(0, 8)}`).join(", ") || "—";
}

/** dd/MM/yyyy HH:mm no fuso do navegador ("—" se vazio/ inválido). */
export function formatarDataHora(iso: string | null | undefined): string {
  const t = ms(iso);
  return Number.isFinite(t) ? format(new Date(t), "dd/MM/yyyy HH:mm") : "—";
}

/** Data ISO (yyyy-MM-dd, do <DateField>) + "hh:mm" → instante no fuso do NAVEGADOR; null se incompleto/inválido. */
export function combinarDataHora(dataIso: string, hhmm: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataIso) || !horaValida(hhmm)) return null;
  const d = parse(`${dataIso} ${hhmm}`, "yyyy-MM-dd HH:mm", new Date());
  return isValid(d) && format(d, "yyyy-MM-dd HH:mm") === `${dataIso} ${hhmm}` ? d : null;
}

export function separarDataHora(d: Date): { data: string; hora: string } {
  return { data: format(d, "yyyy-MM-dd"), hora: format(d, "HH:mm") };
}

/** Início sugerido: pelo menos 5 min à frente, arredondado para o próximo múltiplo de 5 min (segundos zerados). */
export function padraoInicio(agora: number): Date {
  const passo = 5 * MIN;
  return new Date(Math.ceil((agora + ANTECEDENCIA_PADRAO_MIN * MIN) / passo) * passo);
}

/** Validade sugerida: 30 min depois do início (decisão do dono). */
export function padraoValidade(inicio: Date): Date {
  return new Date(inicio.getTime() + VALIDADE_PADRAO_MIN * MIN);
}

/** Estado do formulário "Novo aviso" (datas em ISO do DateField + horas "hh:mm"). */
export type AvisoForm = {
  mensagem: string;
  nivel: NivelAviso;
  todasLojas: boolean;
  lojas: string[];
  inicioData: string;
  inicioHora: string;
  expiraData: string;
  expiraHora: string;
};

export function formInicial(agora: number): AvisoForm {
  const inicio = padraoInicio(agora);
  const i = separarDataHora(inicio);
  const e = separarDataHora(padraoValidade(inicio));
  return {
    mensagem: "", nivel: "manutencao", todasLojas: true, lojas: [],
    inicioData: i.data, inicioHora: i.hora, expiraData: e.data, expiraHora: e.hora,
  };
}

/** Início efetivo: Manutenção = o digitado; Informativo = o momento do envio (o campo nem aparece). */
function inicioDe(f: AvisoForm, agora: number): Date | null {
  return f.nivel === "manutencao" ? combinarDataHora(f.inicioData, f.inicioHora) : new Date(agora);
}

/** Mensagem de erro PT (a 1ª que falhar) ou null. Espelha as CHECKs/policies da migration (o banco é quem garante). */
export function validarAviso(f: AvisoForm, agora: number): string | null {
  const texto = f.mensagem.trim();
  if (!texto) return "Escreva a mensagem do aviso.";
  if (texto.length > MENSAGEM_MAX) return `A mensagem passa de ${MENSAGEM_MAX} caracteres.`;
  if (!f.todasLojas && f.lojas.length === 0) return "Escolha pelo menos uma loja (ou marque Todas as lojas).";
  const inicio = inicioDe(f, agora);
  if (!inicio) return "Informe o início da manutenção (data e hora).";
  const expira = combinarDataHora(f.expiraData, f.expiraHora);
  if (!expira) return "Informe a validade (data e hora).";
  if (expira.getTime() <= inicio.getTime()) return "A validade tem de ser depois do início.";
  if (expira.getTime() <= agora) return "Essa validade já passou.";
  if (expira.getTime() > inicio.getTime() + VALIDADE_MAX_DIAS * DIA) {
    return `A validade vai no máximo até ${VALIDADE_MAX_DIAS} dias depois do início.`;
  }
  return null;
}

/** Payload do INSERT (lança o erro de validarAviso se o formulário não passa). */
export function montarAvisoPayload(f: AvisoForm, agora: number): AvisoInsert {
  const erro = validarAviso(f, agora);
  if (erro) throw new Error(erro);
  const inicio = inicioDe(f, agora) as Date;
  const expira = combinarDataHora(f.expiraData, f.expiraHora) as Date;
  return {
    mensagem: f.mensagem.trim(),
    nivel: f.nivel,
    todas_lojas: f.todasLojas,
    lojas: f.todasLojas ? [] : [...new Set(f.lojas)].sort(),
    inicio_em: inicio.toISOString(),
    expira_em: expira.toISOString(),
  };
}

export type Dispensa = "fechado" | "entendi";
/** Chave (por usuário) do "fechei a faixa informativa" / "Entendi" do cartão — vale só naquele navegador. */
export function chaveDispensa(userId: string, tipo: Dispensa, avisoId: string): string {
  return `aviso-global:${userId}:${tipo}:${avisoId}`;
}
