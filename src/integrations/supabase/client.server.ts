// Server-side Supabase client with service role key - bypasses RLS.
// Use this for admin operations in server functions and server routes only.
// For user-authenticated queries (with RLS), use the auth middleware instead.
import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { ehUuid, salvarIdOuNovo } from '@/lib/salvar-id';

// Cabeçalhos que dizem ao banco QUEM está por trás da chave de serviço e QUAL clique é este (Auditoria global, D1).
// O banco (`_audit_autor`) só os lê quando a chave é a de serviço; de quem tem login comum ele ignora.
export const CABECALHO_ATOR = 'x-sistrama-ator';
export const CABECALHO_SALVAR = 'x-sistrama-salvar';

function createSupabaseAdminClient(headers?: Record<string, string>) {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    const missing = [
      ...(!SUPABASE_URL ? ['SUPABASE_URL'] : []),
      ...(!SUPABASE_SERVICE_ROLE_KEY ? ['SUPABASE_SERVICE_ROLE_KEY'] : []),
    ];
    const message = `Missing Supabase environment variable(s): ${missing.join(', ')}. Set them in your .env (see .env.example).`;
    console.error(`[Supabase] ${message}`);
    throw new Error(message);
  }

  return createClient<Database>(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    ...(headers ? { global: { headers } } : {}),
    auth: {
      storage: undefined,
      persistSession: false,
      autoRefreshToken: false,
    }
  });
}

let _supabaseAdmin: ReturnType<typeof createSupabaseAdminClient> | undefined;

// Server-side Supabase client with service role - bypasses RLS
// SECURITY: Only use this for trusted server-side operations, never expose to client code
// Load inside server handlers: const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
// Top-level import is safe only in other .server.ts modules - route files and *.functions.ts ship to the client bundle.
export const supabaseAdmin = new Proxy({} as ReturnType<typeof createSupabaseAdminClient>, {
  get(_, prop, receiver) {
    if (!_supabaseAdmin) _supabaseAdmin = createSupabaseAdminClient();
    return Reflect.get(_supabaseAdmin, prop, receiver);
  },
});

// Cliente de serviço COM AUTOR, para as funções do servidor que gravam em nome de uma pessoa (usuário, papel, permissão).
// - `userId` = quem está logado, SEMPRE o `context.userId` que o `requireSupabaseAuth` já validou; nunca um campo vindo do navegador.
// - `salvarId` = o clique. Pode vir do navegador, mas só vale se for uuid; senão o servidor gera um. Todas as chamadas que
//   saem DESTE cliente carregam o mesmo id, então a Auditoria junta as gravações de uma ação (ex.: excluir usuário = 3 gravações).
// UM cliente novo por chamada e nada guardado em variável de módulo: o Worker atende várias pessoas ao mesmo tempo, e um
// cabeçalho guardado de uma delas iria na gravação de outra. A chave de serviço só é lida aqui dentro, nunca vai em cabeçalho nem em log.
export function supabaseAdminComo(userId: string, salvarId?: unknown) {
  if (!ehUuid(userId)) {
    throw new Error('Não foi possível identificar o autor desta alteração.');
  }
  return createSupabaseAdminClient({
    [CABECALHO_ATOR]: userId.toLowerCase(),
    [CABECALHO_SALVAR]: salvarIdOuNovo(salvarId),
  });
}

// ───────────── gravações de usuário/papel (Auditoria global, Task 6) ─────────────
// Com a auditoria obrigatória (`users`, `user_roles`, `user_permissions` são ações críticas), o banco pode RECUSAR uma gravação
// (`auditoria_obrigatoria`, `auditoria_sem_autor`). Cada passo para no primeiro erro, com a mensagem do banco NO COMEÇO (a tela
// traduz pelo prefixo) e, quando há estado parcial, uma frase dizendo o que ficou. `db` é sempre o cliente COM AUTOR (`supabaseAdminComo`).
//
// TROCAR O ACESSO (criar ou editar usuário, papel e loja) é UMA chamada ao banco, `admin_trocar_acesso` (migration 20261231680000):
// trava a pessoa, grava `users`, deixa exatamente 1 papel em `user_roles` e confere, tudo numa transação. Nada de gravar papel em
// passos soltos aqui: "deu erro" NÃO quer dizer "não gravou" (a resposta pode se perder depois do COMMIT), então, depois de QUALQUER
// erro, o servidor RELÊ o que ficou gravado e responde por isso — nunca desfaz às cegas.

export type PedidoDeAcesso = { userId: string; role: string; tenantId: string | null; nome: string; email: string };
export type EstadoDeAcesso = { nome: string; email: string; role: string; tenant_id: string | null; papeis: string[] };
/**
 * Como a pessoa ficou depois de uma troca que deu erro (e que NÃO ficou como o pedido):
 * - `como_estava`: igual ao que era antes (nada gravado); - `sem_cadastro`: criação que não gravou o cadastro;
 * - `diferente`: nem o pedido nem o de antes; - `nao_conferiu`: a releitura também falhou (não se sabe).
 */
export type SituacaoDoAcesso = 'como_estava' | 'sem_cadastro' | 'diferente' | 'nao_conferiu';

/** Erro de troca de acesso: `bruto` é o texto do banco (a tela traduz pelo COMEÇO da mensagem); `nota` diz o que ficou gravado. */
export class ErroDeAcesso extends Error {
  constructor(
    readonly bruto: string,
    readonly nota: string,
    readonly situacao: SituacaoDoAcesso,
  ) {
    super(`${bruto} — ${nota}`);
    this.name = 'ErroDeAcesso';
  }
}

const ROTULO_PAPEL: Record<string, string> = { user: 'Usuário', tenant_admin: 'Admin da loja', super_admin: 'Super admin' };
const rotuloPapel = (r: string) => ROTULO_PAPEL[r] ?? r;
const mensagemDe = (e: any, padrao = 'erro desconhecido') => String(e?.message ?? padrao);

/** Super admin é global: sem loja (igual ao que o banco grava). */
export function tenantDoPapel(role: string, tenantId: string | null | undefined): string | null {
  return role === 'super_admin' ? null : (tenantId ?? null);
}

/** Cadastro + papéis de uma pessoa, como estão agora. `null` = não há linha em `users`. Lança se a leitura falhar. */
export async function lerAcesso(db: any, userId: string): Promise<EstadoDeAcesso | null> {
  const u = await db.from('users').select('nome, email, role, tenant_id').eq('id', userId).maybeSingle();
  if (u.error) throw new Error(u.error.message);
  const r = await db.from('user_roles').select('role').eq('user_id', userId);
  if (r.error) throw new Error(r.error.message);
  if (!u.data) return null;
  return {
    nome: u.data.nome,
    email: u.data.email,
    role: u.data.role,
    tenant_id: u.data.tenant_id ?? null,
    papeis: ((r.data ?? []) as { role: string }[]).map((x) => x.role).sort(),
  };
}

const igualAoPedido = (e: EstadoDeAcesso, p: PedidoDeAcesso) =>
  e.nome === p.nome && e.email === p.email && e.role === p.role && e.tenant_id === tenantDoPapel(p.role, p.tenantId) && e.papeis.length === 1 && e.papeis[0] === p.role;
const mesmoEstado = (a: EstadoDeAcesso, b: EstadoDeAcesso) =>
  a.nome === b.nome && a.email === b.email && a.role === b.role && a.tenant_id === b.tenant_id && a.papeis.join(',') === b.papeis.join(',');

/**
 * Troca o acesso (cadastro + 1 papel) pela função do banco. Sucesso = volta sem erro. Erro = relê o estado:
 * - ficou IGUAL ao pedido (o banco gravou e a resposta se perdeu) → conta como sucesso, sem mexer em nada;
 * - senão lança `ErroDeAcesso` com a `situacao` (e NUNCA desfaz nada aqui: quem chama decide, só quando é seguro).
 * `antes` = o estado lido antes (edição): é como se reconhece `como_estava`. `criar` = pessoa nova (o login do Auth já existe).
 */
export async function trocarAcesso(db: any, p: PedidoDeAcesso, o: { criar?: boolean; antes?: EstadoDeAcesso | null } = {}): Promise<void> {
  let bruto: string;
  let funcaoAusente = false;
  try {
    const { error } = await db.rpc('admin_trocar_acesso', {
      _user_id: p.userId,
      _role: p.role,
      _tenant_id: tenantDoPapel(p.role, p.tenantId),
      _nome: p.nome,
      _email: p.email,
      _criar: !!o.criar,
    });
    if (!error) return;
    bruto = mensagemDe(error);
    funcaoAusente = error.code === 'PGRST202' || (/admin_trocar_acesso/.test(bruto) && /could not find|schema cache|does not exist/i.test(bruto));
  } catch (e: any) {
    bruto = mensagemDe(e, 'a resposta do banco não chegou');
  }

  let estado: EstadoDeAcesso | null = null;
  let falhaDaLeitura: string | null = null;
  try {
    estado = await lerAcesso(db, p.userId);
  } catch (e: any) {
    falhaDaLeitura = mensagemDe(e);
  }
  if (!falhaDaLeitura && estado && igualAoPedido(estado, p)) return; // gravou: o que se perdeu foi a resposta

  let situacao: SituacaoDoAcesso;
  let nota: string;
  if (falhaDaLeitura) {
    situacao = 'nao_conferiu';
    nota = `não foi possível conferir o que ficou gravado (${falhaDaLeitura}): confira o usuário na lista antes de tentar de novo.`;
  } else if (!estado && o.criar) {
    situacao = 'sem_cadastro';
    nota = 'o cadastro não foi gravado.';
  } else if (estado && o.antes && mesmoEstado(estado, o.antes)) {
    situacao = 'como_estava';
    nota = 'nada foi alterado: o cadastro e o papel continuam como estavam.';
  } else {
    situacao = 'diferente';
    nota = estado
      ? `o cadastro ficou diferente do pedido: agora aparece como ${rotuloPapel(estado.role)}, com o(s) papel(éis) ${estado.papeis.map(rotuloPapel).join(' + ') || 'nenhum'}. Confira o usuário na lista.`
      : 'o cadastro não está mais na lista: confira o usuário.';
  }
  if (funcaoAusente) {
    bruto = 'acesso_funcao_ausente: o banco ainda não recebeu a atualização desta tela (função admin_trocar_acesso); avise o suporte: a atualização do banco está pendente';
  }
  throw new ErroDeAcesso(bruto, nota, situacao);
}

/**
 * Mensagem final de uma EDIÇÃO que o banco recusou. O login do Auth já tinha sido trocado (e-mail/nome) antes do banco:
 * - o cadastro ficou como estava → devolve o e-mail e o nome ao Auth; se a devolução também falhar, a mensagem diz qual e-mail
 *   ficou valendo para entrar e como acertar;
 * - o cadastro ficou diferente/não se sabe → NÃO devolve nada (não dá para saber qual é o certo); diz qual e-mail vale no login.
 */
export async function mensagemDaEdicaoRecusada(db: any, p: PedidoDeAcesso, antes: EstadoDeAcesso, e: ErroDeAcesso): Promise<string> {
  const emailMudou = antes.email !== p.email;
  const nomeMudou = antes.nome !== p.nome;
  if (e.situacao === 'como_estava') {
    if (!emailMudou && !nomeMudou) return e.message;
    let erroAuth: string | null = null;
    try {
      const { error } = await db.auth.admin.updateUserById(p.userId, { email: antes.email, user_metadata: { full_name: antes.nome } });
      if (error) erroAuth = mensagemDe(error);
    } catch (x: any) {
      erroAuth = mensagemDe(x);
    }
    if (!erroAuth) return `${e.message} O e-mail e o nome de entrada também voltaram ao que eram. Tente de novo.`;
    if (emailMudou) {
      return (
        `${e.message} Porém o login já mudou para o e-mail NOVO (${p.email}) e não foi possível devolvê-lo ao antigo (${erroAuth}). ` +
        `Para entrar, a pessoa deve usar o e-mail ${p.email}, mesmo que a lista mostre ${antes.email}. ` +
        `Para acertar: salve este usuário de novo com o e-mail ${p.email}; se não der, peça a um administrador do sistema para devolver o e-mail do login para ${antes.email}.`
      );
    }
    return `${e.message} O e-mail para entrar continua ${antes.email}; só o nome guardado no login ficou diferente do cadastro (${erroAuth}) e isso não atrapalha o acesso.`;
  }
  if (emailMudou) return `${e.message} O e-mail do login já é ${p.email}: a pessoa deve usar esse para entrar. Confira o usuário na lista e, se preciso, salve de novo.`;
  return e.message;
}

/**
 * Apaga só o que sobrou de uma criação que não chegou a gravar o cadastro: o papel que o Auth já gravou (COM autor; a cascata do
 * Auth não tem autor) e, por último, o login. Devolve a frase do que ficou, ou null se desfez tudo.
 */
export async function desfazerLoginCriado(db: any, uid: string): Promise<string | null> {
  const sobraLogin = `o login (${uid}) ficou no Auth sem cadastro (não dá acesso a nada, mas segura o e-mail): peça a um administrador do sistema para removê-lo.`;
  const r = await db.from('user_roles').delete().eq('user_id', uid);
  if (r.error) return `o papel que o login recebeu ao nascer não pôde ser apagado (${r.error.message}), então ${sobraLogin}`;
  const a = await db.auth.admin.deleteUser(uid);
  if (a.error) return `o login não pôde ser apagado do Auth (${a.error.message}); ${sobraLogin}`;
  return null;
}

/**
 * Mensagem final de uma CRIAÇÃO que o banco recusou:
 * - o cadastro não foi gravado → desfaz o papel do Auth e o login (nesta ordem) e diz que o usuário não foi criado;
 * - ficou algo no banco (ou não se sabe) → NÃO apaga nada: manda procurar o e-mail na lista e diz a saída que funciona para
 *   super admin (a exclusão recusa super admin: primeiro troque o papel para Usuário, depois exclua).
 */
export async function mensagemDaCriacaoRecusada(db: any, p: PedidoDeAcesso, e: ErroDeAcesso): Promise<string> {
  if (e.situacao === 'sem_cadastro') {
    const sobra = await desfazerLoginCriado(db, p.userId);
    return `${e.bruto} — ${sobra ?? 'o usuário não foi criado.'}`;
  }
  let m = `${e.message} O login (${p.email}) já foi criado: procure esse e-mail na lista de usuários e confira o papel e a loja.`;
  if (p.role === 'super_admin') {
    m += ' Para excluir um super admin é preciso, primeiro, trocar o papel dele para Usuário (Editar) e só depois excluir.';
  }
  return m;
}

/** `true` só se a leitura deu certo E não há mais linha em `users`; qualquer dúvida (erro, exceção) = `false`. */
async function cadastroJaSumiu(db: any, userId: string): Promise<boolean> {
  try {
    const { data, error } = await db.from('users').select('id').eq('id', userId).maybeSingle();
    return !error && !data;
  } catch {
    return false;
  }
}

/**
 * Exclui o usuário por inteiro: permissões → papel → `users` → login do Auth, nesta ordem, parando no primeiro erro. O login do Auth
 * só é apagado depois de tudo o mais gravado (a cascata dele não tem autor). Pode ser repetido: o que já foi apagado segue apagado.
 * Se SÓ o Auth falhar, a pessoa já saiu da lista (não há botão para tentar de novo): a mensagem diz que o login ficou, qual é e
 * quem resolve. `email` (opcional) entra na frase para quem for procurar o login no Auth.
 */
export async function excluirUsuarioCompleto(db: any, userId: string, email?: string | null): Promise<void> {
  const passos: [string, string][] = [['user_permissions', 'user_id'], ['user_roles', 'user_id'], ['users', 'id']];
  for (const [tabela, coluna] of passos) {
    const { error } = await db.from(tabela).delete().eq(coluna, userId);
    if (!error) continue;
    // "Deu erro" não quer dizer "não apagou": se o cadastro (`users`) já sumiu, o banco apagou e só a resposta se perdeu. Aí NÃO adianta
    // mandar "tentar de novo" (a pessoa já não aparece na lista e a exclusão pela loja recusa "não pertence à sua loja"): segue para o login.
    if (tabela === 'users' && (await cadastroJaSumiu(db, userId))) continue;
    throw new Error(`${error.message} — o usuário não foi excluído por completo; tente de novo.`);
  }
  const { error } = await db.auth.admin.deleteUser(userId);
  if (error) {
    throw new Error(
      `${error.message} — o cadastro, o papel e as permissões já foram apagados, mas o login${email ? ` (${email})` : ''} ficou no Auth (id ${userId}): ` +
        'ele não dá acesso a nada, mas continua segurando o e-mail. "Tentar de novo" não funciona por aqui (a pessoa já saiu da lista): ' +
        `peça a um administrador do sistema para remover o login ${userId}.`,
    );
  }
}
