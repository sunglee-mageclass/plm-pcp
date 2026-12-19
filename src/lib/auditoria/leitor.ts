// LEITOR TOLERANTE das 3 RPCs da Auditoria global (`auditoria_listar`, `auditoria_pessoas`, `auditoria_falhas_listar`) — o ÚNICO lugar do site que conhece o
// formato de retorno do banco (snake_case). A migration de leitura (650000) ainda está em revisão: se o formato mudar, muda SÓ aqui; as telas leem os tipos abaixo.
// Regras: campo que o site não conhece é ignorado; campo que falta vira um padrão neutro; NADA some da lista por estar incompleto (o grupo sem chave ganha uma chave
// própria); o valor escondido pelo banco (`oculto: true`) é sempre escondido, mesmo se vier junto com um valor (falha fechado). Puro: sem React, sem Supabase.

/** Origem da ação. O banco só grava 'pessoa' e 'sistema'; qualquer outra coisa é 'desconhecida' (e NÃO é tratada como automática). */
export type OrigemAuditoria = "pessoa" | "sistema" | "desconhecida";

export interface PessoaAuditoria {
  userId: string | null;
  nome: string | null;
  /** a pessoa foi removida do cadastro (o nome vem do que ficou gravado na linha) */
  removida: boolean;
}

/** O valor de UM campo da ficha: troca (de → para), valor solto ou valor escondido pelo banco por falta de permissão de custos. */
export type DadoAuditoria =
  | { tipo: "troca"; de: unknown; para: unknown }
  | { tipo: "valor"; valor: unknown }
  | { tipo: "oculto" };

export interface LinhaAuditoria {
  id: number | string | null;
  quando: string | null;
  acao: string | null;
  entidade: string | null;
  tabela: string | null;
  registroId: string | null;
  /** texto gravado, sem alteração (o que vem depois do " — " é guardado; ver `partesDaDescricao`) */
  descricao: string | null;
  dados: Record<string, DadoAuditoria>;
  verbo: string | null;
  area: string | null;
  rotulo: string | null;
  modeloId: string | null;
  origem: OrigemAuditoria;
  motivo: string | null;
  userId: string | null;
  userNome: string | null;
  tenantId: string | null;
  /** o banco marcou a linha como tendo valor escondido (pode vir `true` mesmo sem valor escondido: falha fechado, mostre o selo) */
  oculto: boolean;
  /**
   * a FRASE da descrição foi encurtada pelo banco (`descricao_resumida`). É outra coisa que `oculto` (valor escondido por permissão): aqui nada foi
   * escondido por falta de permissão, só o texto ficou menor. A tela pode avisar "texto resumido". O leitor sempre preenche (`false` se o banco não mandar).
   */
  descricaoResumida?: boolean;
}

export interface GrupoAuditoria {
  chave: string;
  quando: string | null;
  pessoa: PessoaAuditoria;
  origem: OrigemAuditoria;
  motivo: string | null;
  verbo: string | null;
  area: string | null;
  rotulo: string | null;
  modeloId: string | null;
  tenantId: string | null;
  lojaNome: string | null;
  /** quantas linhas o grupo TEM (pode ser mais do que `linhas.length`) */
  qtd: number;
  linhasTruncadas: boolean;
  linhas: LinhaAuditoria[];
}

/** O cursor é opaco: o site só devolve ao banco o que recebeu. */
export type CursorAuditoria = { q: string; c: string };

export interface PaginaAuditoria {
  grupos: GrupoAuditoria[];
  proximoCursor: CursorAuditoria | null;
  /** o banco escondeu valores de custo para este usuário */
  mascarado: boolean;
  /** há linhas de SISTEMA escondidas por causa do filtro (`mostrar_sistema` desligado): a tela pode oferecer "mostrar também as automáticas" */
  sistemaOcultas?: boolean;
  /** a BUSCA parou no limite de produtos (200): o resultado pode estar incompleto — a tela avisa para a pessoa refinar a busca */
  buscaTruncada?: boolean;
}

export interface PessoaDoFiltro {
  userId: string;
  nome: string | null;
  removida: boolean;
  ultimaAcao: string | null;
}

export interface PessoasAuditoria {
  pessoas: PessoaDoFiltro[];
  /** a opção "Sistema" do filtro (ações automáticas); `null` = não há nenhuma */
  sistema: { ultimaAcao: string | null } | null;
}

export interface FalhaAuditoria {
  id: number | string | null;
  quando: string | null;
  tabela: string | null;
  operacao: string | null;
  sqlstate: string | null;
  mensagem: string | null;
  userId: string | null;
  userNome: string | null;
  tenantId: string | null;
  lojaNome: string | null;
}

export interface FalhasAuditoria {
  falhas: FalhaAuditoria[];
  /** quantas falhas nas últimas 24 horas */
  qtd24h: number;
}

type Obj = Record<string, unknown>;

const ehObjeto = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const texto = (v: unknown): string | null => (typeof v === "string" ? v : null);
const textoNaoVazio = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const numero = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const idDaLinha = (v: unknown): number | string | null => (typeof v === "number" || typeof v === "string" ? v : null);

/**
 * Aviso do banco que pode vir como `true` ou como contagem (> 0). Qualquer outra coisa (ausente, `false`, `0`, texto) = não há aviso.
 * (O formato do 650000 ainda está em revisão: aceitar os dois evita esconder o aviso por causa do tipo.)
 */
function sinal(v: unknown): boolean {
  return v === true || (typeof v === "number" && Number.isFinite(v) && v > 0);
}

function lerOrigem(v: unknown): OrigemAuditoria {
  return v === "pessoa" || v === "sistema" ? v : "desconhecida";
}

function lerPessoa(v: unknown): PessoaAuditoria {
  const o = ehObjeto(v) ? v : {};
  return { userId: textoNaoVazio(o.user_id), nome: texto(o.nome), removida: o.removida === true };
}

function lerDado(v: unknown): DadoAuditoria {
  if (ehObjeto(v)) {
    if (v.oculto === true) return { tipo: "oculto" };
    if ("de" in v || "para" in v) return { tipo: "troca", de: v.de ?? null, para: v.para ?? null };
  }
  return { tipo: "valor", valor: v };
}

function lerDados(v: unknown): Record<string, DadoAuditoria> {
  if (!ehObjeto(v)) return {};
  const out: Record<string, DadoAuditoria> = {};
  for (const [campo, valor] of Object.entries(v)) out[campo] = lerDado(valor);
  return out;
}

function lerLinha(v: unknown): LinhaAuditoria {
  const o = ehObjeto(v) ? v : {};
  return {
    id: idDaLinha(o.id),
    quando: texto(o.quando),
    acao: texto(o.acao),
    entidade: texto(o.entidade),
    tabela: texto(o.tabela),
    registroId: textoNaoVazio(o.registro_id),
    descricao: texto(o.descricao),
    dados: lerDados(o.dados),
    verbo: textoNaoVazio(o.verbo),
    area: textoNaoVazio(o.area),
    rotulo: texto(o.rotulo),
    modeloId: textoNaoVazio(o.modelo_id),
    origem: lerOrigem(o.origem),
    motivo: texto(o.motivo),
    userId: textoNaoVazio(o.user_id),
    userNome: texto(o.user_nome),
    tenantId: textoNaoVazio(o.tenant_id),
    oculto: o.oculto === true,
    descricaoResumida: o.descricao_resumida === true,
  };
}

function lerGrupo(v: unknown, posicao: number): GrupoAuditoria {
  const o = ehObjeto(v) ? v : {};
  const linhas = Array.isArray(o.linhas) ? o.linhas.map(lerLinha) : [];
  const qtdBanco = numero(o.qtd);
  const qtd = qtdBanco !== null && qtdBanco >= linhas.length ? qtdBanco : linhas.length;
  return {
    // grupo sem chave nunca some: a posição na página dá uma chave própria (estável dentro da mesma resposta)
    chave: textoNaoVazio(o.chave) ?? `sem-chave-${posicao}`,
    quando: texto(o.quando),
    pessoa: lerPessoa(o.pessoa),
    origem: lerOrigem(o.origem),
    motivo: texto(o.motivo),
    verbo: textoNaoVazio(o.verbo),
    area: textoNaoVazio(o.area),
    rotulo: texto(o.rotulo),
    modeloId: textoNaoVazio(o.modelo_id),
    tenantId: textoNaoVazio(o.tenant_id),
    lojaNome: texto(o.loja_nome),
    qtd,
    linhasTruncadas: o.linhas_truncadas === true || qtd > linhas.length,
    linhas,
  };
}

function lerCursor(v: unknown): CursorAuditoria | null {
  if (!ehObjeto(v)) return null;
  const q = texto(v.q);
  const c = texto(v.c);
  return q !== null && c !== null ? { q, c } : null;
}

/** `auditoria_listar` → a página para a tela. Resposta vazia, nula ou de outro tipo = página vazia (nunca lança). */
export function lerListar(raw: unknown): PaginaAuditoria {
  const o = ehObjeto(raw) ? raw : {};
  return {
    grupos: Array.isArray(o.grupos) ? o.grupos.map(lerGrupo) : [],
    proximoCursor: lerCursor(o.proximo_cursor),
    mascarado: o.mascarado === true,
    sistemaOcultas: sinal(o.sistema_ocultas),
    buscaTruncada: sinal(o.busca_truncada),
  };
}

/** `auditoria_pessoas` → pessoas do filtro (também as removidas) e a opção "Sistema". Pessoa sem `user_id` não entra (não dá para filtrar por ela). */
export function lerPessoas(raw: unknown): PessoasAuditoria {
  const o = ehObjeto(raw) ? raw : {};
  const pessoas: PessoaDoFiltro[] = [];
  if (Array.isArray(o.pessoas)) {
    for (const p of o.pessoas) {
      if (!ehObjeto(p)) continue;
      const userId = textoNaoVazio(p.user_id);
      if (!userId) continue;
      pessoas.push({ userId, nome: texto(p.nome), removida: p.removida === true, ultimaAcao: texto(p.ultima_acao) });
    }
  }
  return { pessoas, sistema: ehObjeto(o.sistema) ? { ultimaAcao: texto(o.sistema.ultima_acao) } : null };
}

/** `auditoria_falhas_listar` (só super admin) → as falhas de registro e a contagem das últimas 24 h. */
export function lerFalhas(raw: unknown): FalhasAuditoria {
  const o = ehObjeto(raw) ? raw : {};
  const falhas: FalhaAuditoria[] = Array.isArray(o.falhas)
    ? o.falhas.map((f) => {
        const x = ehObjeto(f) ? f : {};
        return {
          id: idDaLinha(x.id), quando: texto(x.quando), tabela: texto(x.tabela), operacao: texto(x.operacao), sqlstate: texto(x.sqlstate), mensagem: texto(x.mensagem),
          userId: textoNaoVazio(x.user_id), userNome: texto(x.user_nome), tenantId: textoNaoVazio(x.tenant_id), lojaNome: texto(x.loja_nome),
        };
      })
    : [];
  return { falhas, qtd24h: numero(o.qtd_24h) ?? 0 };
}
