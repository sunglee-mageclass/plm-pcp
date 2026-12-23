// LEITOR TOLERANTE das 3 RPCs da Auditoria global (`auditoria_listar`, `auditoria_pessoas`, `auditoria_falhas_listar`) — o ÚNICO lugar do site que conhece o
// formato de retorno do banco (snake_case). A migration de leitura (650000) ainda está em revisão: se o formato mudar, muda SÓ aqui; as telas leem os tipos abaixo.
// Regras: campo que o site não conhece é ignorado; campo que falta vira um padrão neutro; NADA some da lista por estar incompleto (o grupo sem chave ganha uma chave
// própria); o valor escondido pelo banco (`oculto: true`) é sempre escondido, mesmo se vier junto com um valor (falha fechado). Puro: sem React, sem Supabase.
// RESPOSTA RUIM NUNCA VIRA "NENHUM EVENTO": se a resposta não tem a forma básica (não é objeto, `grupos`/`pessoas`/`falhas` não é lista, item que não é objeto, cursor que não é
// objeto), o leitor LANÇA `RespostaAuditoriaInvalida` e a tela mostra o erro com "Tentar de novo". Só `{grupos: []}` (lista vazia de verdade) é página vazia.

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

/**
 * O cursor é OPACO: o site guarda e devolve ao banco EXATAMENTE o objeto que recebeu (hoje `{q, c, t}`; o banco pode acrescentar chaves). Nenhuma chave é lida, copiada
 * à mão nem descartada aqui — perder a `t` (o teto da 1ª página) faria a paginação repetir ou pular linhas.
 */
export type CursorAuditoria = Readonly<Record<string, unknown>>;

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

export type RpcAuditoria = "auditoria_listar" | "auditoria_pessoas" | "auditoria_falhas_listar";

/** A resposta do banco não tem a forma básica esperada. NUNCA virar "nenhum evento": a tela mostra o erro e oferece "Tentar de novo". */
export class RespostaAuditoriaInvalida extends Error {
  readonly rpc: RpcAuditoria;
  readonly motivo: string;
  constructor(rpc: RpcAuditoria, motivo: string) {
    super("A Auditoria devolveu uma resposta que o sistema não entendeu. Tente de novo; se continuar, avise o suporte.");
    this.name = "RespostaAuditoriaInvalida";
    this.rpc = rpc;
    this.motivo = motivo;
  }
}

export const ehRespostaAuditoriaInvalida = (e: unknown): e is RespostaAuditoriaInvalida => e instanceof RespostaAuditoriaInvalida;

type Obj = Record<string, unknown>;

/** Chave sintética de grupo sem chave: contador do módulo, nunca repete entre páginas nem entre chamadas (a posição na página repetia na 2ª página). */
let contadorSemChave = 0;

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

/** Um valor cru de `dados` → `DadoAuditoria` (a Auditoria lê a linha inteira por `lerDados`; o Histórico do produto lê campo a campo, ver `desdobrarRetratoDoHistorico`). */
export function lerDado(v: unknown): DadoAuditoria {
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

function lerGrupo(v: unknown): GrupoAuditoria {
  if (!ehObjeto(v)) throw new RespostaAuditoriaInvalida("auditoria_listar", "grupo que não é objeto");
  const o = v;
  if (o.linhas !== undefined && o.linhas !== null && !Array.isArray(o.linhas)) throw new RespostaAuditoriaInvalida("auditoria_listar", "`linhas` do grupo não é lista");
  const itens = Array.isArray(o.linhas) ? o.linhas : [];
  const linhas = itens.map((l) => {
    if (!ehObjeto(l)) throw new RespostaAuditoriaInvalida("auditoria_listar", "linha que não é objeto");
    return lerLinha(l);
  });
  const qtdBanco = numero(o.qtd);
  const qtd = qtdBanco !== null && qtdBanco >= linhas.length ? qtdBanco : linhas.length;
  return {
    // grupo sem chave nunca some: ganha uma chave própria, única no módulo (não repete entre páginas)
    chave: textoNaoVazio(o.chave) ?? `sem-chave-${++contadorSemChave}`,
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

/** Ausente/`null` = não há próxima página. Objeto com chave = o próprio objeto (mesma referência, nada copiado). Qualquer outra coisa = resposta inválida (nunca "fim da lista"). */
function lerCursor(v: unknown): CursorAuditoria | null {
  if (v === undefined || v === null) return null;
  if (!ehObjeto(v) || Object.keys(v).length === 0) throw new RespostaAuditoriaInvalida("auditoria_listar", "`proximo_cursor` que não é objeto com conteúdo");
  return v;
}

/**
 * `auditoria_listar` → a página para a tela. Resposta que não é objeto, sem `grupos` em lista, com item que não é objeto ou com cursor torto = LANÇA
 * `RespostaAuditoriaInvalida` (nunca "nenhum evento"). `{grupos: []}` é a página vazia de verdade.
 */
export function lerListar(raw: unknown): PaginaAuditoria {
  if (!ehObjeto(raw)) throw new RespostaAuditoriaInvalida("auditoria_listar", "resposta que não é objeto");
  if (!Array.isArray(raw.grupos)) throw new RespostaAuditoriaInvalida("auditoria_listar", "`grupos` não é lista");
  return {
    grupos: raw.grupos.map(lerGrupo),
    proximoCursor: lerCursor(raw.proximo_cursor),
    mascarado: raw.mascarado === true,
    sistemaOcultas: sinal(raw.sistema_ocultas),
    buscaTruncada: sinal(raw.busca_truncada),
  };
}

/**
 * `auditoria_pessoas` → pessoas do filtro (também as removidas) e a opção "Sistema". Pessoa sem `user_id` não entra (não dá para filtrar por ela).
 * Resposta que não é objeto, `pessoas` que não é lista ou item que não é objeto = LANÇA `RespostaAuditoriaInvalida`.
 */
export function lerPessoas(raw: unknown): PessoasAuditoria {
  if (!ehObjeto(raw)) throw new RespostaAuditoriaInvalida("auditoria_pessoas", "resposta que não é objeto");
  if (!Array.isArray(raw.pessoas)) throw new RespostaAuditoriaInvalida("auditoria_pessoas", "`pessoas` não é lista");
  const pessoas: PessoaDoFiltro[] = [];
  for (const p of raw.pessoas) {
    if (!ehObjeto(p)) throw new RespostaAuditoriaInvalida("auditoria_pessoas", "pessoa que não é objeto");
    const userId = textoNaoVazio(p.user_id);
    if (!userId) continue;
    pessoas.push({ userId, nome: texto(p.nome), removida: p.removida === true, ultimaAcao: texto(p.ultima_acao) });
  }
  return { pessoas, sistema: ehObjeto(raw.sistema) ? { ultimaAcao: texto(raw.sistema.ultima_acao) } : null };
}

/**
 * `auditoria_falhas_listar` (só super admin) → as falhas de registro e a contagem das últimas 24 h.
 * Resposta que não é objeto, `falhas` que não é lista, item que não é objeto ou `qtd_24h` ausente/que não é número = LANÇA `RespostaAuditoriaInvalida` (o banco sempre manda a contagem).
 */
export function lerFalhas(raw: unknown): FalhasAuditoria {
  if (!ehObjeto(raw)) throw new RespostaAuditoriaInvalida("auditoria_falhas_listar", "resposta que não é objeto");
  if (!Array.isArray(raw.falhas)) throw new RespostaAuditoriaInvalida("auditoria_falhas_listar", "`falhas` não é lista");
  const falhas: FalhaAuditoria[] = raw.falhas.map((f) => {
    if (!ehObjeto(f)) throw new RespostaAuditoriaInvalida("auditoria_falhas_listar", "falha que não é objeto");
    return {
      id: idDaLinha(f.id), quando: texto(f.quando), tabela: texto(f.tabela), operacao: texto(f.operacao), sqlstate: texto(f.sqlstate), mensagem: texto(f.mensagem),
      userId: textoNaoVazio(f.user_id), userNome: texto(f.user_nome), tenantId: textoNaoVazio(f.tenant_id), lojaNome: texto(f.loja_nome),
    };
  });
  const qtd24h = numero(raw.qtd_24h);
  if (qtd24h === null) throw new RespostaAuditoriaInvalida("auditoria_falhas_listar", "`qtd_24h` ausente ou que não é número");
  return { falhas, qtd24h };
}
