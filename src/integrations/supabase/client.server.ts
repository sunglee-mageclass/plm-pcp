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

// ───────────── gravações de usuário/papel com o erro CONFERIDO em cada passo (Auditoria global, Task 6) ─────────────
// Com a auditoria obrigatória (`users`, `user_roles`, `user_permissions` são ações críticas), o banco pode RECUSAR uma gravação
// (`auditoria_obrigatoria`, `auditoria_sem_autor`). Antes, o `error` dessas gravações era ignorado: a troca de papel apagava o
// antigo, não gravava o novo e dizia "ok"; a exclusão seguia até o Auth, e a cascata do Auth (sem autor) entrava como "sistema".
// Agora cada passo para no primeiro erro, com a mensagem do banco NO COMEÇO (a tela traduz pelo prefixo) e, quando há estado
// parcial, uma frase dizendo o que ficou. `db` é sempre o cliente COM AUTOR (`supabaseAdminComo`).

/** Erro de troca de papel: `bruto` é o texto do banco (a tela traduz pelo COMEÇO da mensagem); `nota` diz o que ficou gravado. */
export class ErroDePapel extends Error {
  constructor(
    readonly bruto: string,
    readonly nota: string,
  ) {
    super(`${bruto} — ${nota}`);
    this.name = 'ErroDePapel';
  }
}

/**
 * Deixa o usuário com UM só papel (`papel`) sem nunca ficar sem nenhum: grava o novo ANTES de apagar os antigos.
 * Falhou ao gravar o novo → nada foi apagado (o antigo continua). Falhou ao apagar um antigo → desfaz o novo que acabou de gravar
 * (senão a pessoa ficaria com dois papéis, e o antigo pode ser o de admin) e para.
 */
export async function garantirPapelUnico(db: any, userId: string, papel: string): Promise<void> {
  const { data: atuais, error: eLer } = await db.from('user_roles').select('id, role').eq('user_id', userId);
  if (eLer) throw new ErroDePapel(eLer.message, 'nenhum papel foi alterado.');
  const linhas = (atuais ?? []) as { id: string; role: string }[];
  const jaTem = linhas.some((r) => r.role === papel);
  if (!jaTem) {
    const { error } = await db.from('user_roles').insert({ user_id: userId, role: papel });
    if (error) throw new ErroDePapel(error.message, 'nenhum papel foi apagado; o papel anterior foi mantido.');
  }
  for (const antigo of linhas.filter((r) => r.role !== papel)) {
    const { error } = await db.from('user_roles').delete().eq('id', antigo.id);
    if (error) {
      let nota = 'o papel anterior foi mantido.';
      if (!jaTem) {
        const { error: eDesfaz } = await db.from('user_roles').delete().eq('user_id', userId).eq('role', papel);
        nota = eDesfaz
          ? 'o papel novo ficou gravado junto com o anterior: confira o usuário.'
          : 'o papel novo foi desfeito e o anterior foi mantido.';
      }
      throw new ErroDePapel(error.message, nota);
    }
  }
}

/**
 * Desfaz um usuário que foi criado mas não ficou completo: apaga papel e `users` COM o autor e só então o login do Auth (apagar o
 * login antes levaria as linhas por cascata, sem autor). `temCadastro` = a linha de `users` chegou a ser gravada (false quando foi
 * ela mesma que o banco recusou). Devolve a frase do que ficou, ou null se desfez tudo.
 */
export async function desfazerUsuarioCriado(db: any, uid: string, temCadastro = true): Promise<string | null> {
  const sobraLogin = `o login (${uid}) ficou no Auth sem cadastro: peça a um administrador para removê-lo.`;
  const r = await db.from('user_roles').delete().eq('user_id', uid);
  if (r.error) return `${r.error.message} — ${temCadastro ? 'o usuário ficou criado pela metade: exclua-o na lista.' : sobraLogin}`;
  if (temCadastro) {
    const u = await db.from('users').delete().eq('id', uid);
    if (u.error) return `${u.error.message} — o usuário ficou criado pela metade: exclua-o na lista.`;
  }
  const a = await db.auth.admin.deleteUser(uid);
  if (a.error) return `${a.error.message} — ${sobraLogin}`;
  return null;
}

/**
 * Exclui o usuário por inteiro: permissões → papel → `users` → login do Auth, nesta ordem, parando no primeiro erro. O login do Auth
 * só é apagado depois de tudo o mais gravado (a cascata dele não tem autor). Pode ser repetido: o que já foi apagado segue apagado.
 */
export async function excluirUsuarioCompleto(db: any, userId: string): Promise<void> {
  const passos: [string, string][] = [['user_permissions', 'user_id'], ['user_roles', 'user_id'], ['users', 'id']];
  for (const [tabela, coluna] of passos) {
    const { error } = await db.from(tabela).delete().eq(coluna, userId);
    if (error) throw new Error(`${error.message} — o usuário não foi excluído por completo; tente de novo.`);
  }
  const { error } = await db.auth.admin.deleteUser(userId);
  if (error) throw new Error(error.message);
}
