import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { emailSchema } from "@/lib/email";
import { salvarIdSchema } from "@/lib/salvar-id";

async function assertSuperAdmin(supabase: any, userId: string) {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "super_admin")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden: super_admin only");
}

// Ações nomeadas na Auditoria que o gatilho de campo NÃO enxerga ("Entrou/Saiu da loja X", "Trocou a senha de X"; Auditoria global, Task 6).
// Gravadas por `_audit_acao` (só a chave de serviço executa; sem migration nova), com o MESMO cliente da ação — mesmo autor, mesmo clique.
// Ordem: a ação acontece (no Auth ou na troca de loja) e, SE DEU CERTO, registra. Melhor esforço: banco sem a função (antes da 610000),
// recusa da auditoria ou erro de rede NUNCA fazem a pessoa ver "falhou" numa ação que aconteceu — o erro vai para o log do servidor
// (a mensagem do banco, nunca a chave, a senha ou o texto do registro). O vocabulário de verbos é fechado (32): usa "editou" e a frase
// vai na descrição. Nada de senha, tamanho ou pista dela: `_dados` é sempre nulo.
// ATENÇÃO ao `_critica: false`: ele NÃO salva o registro da senha. `users` é tabela CRÍTICA no banco (`_audit_critica('users', …)` é
// sempre verdadeira), então, se o registro falhar, o banco LEVANTA `auditoria_obrigatoria` (P0001) em vez de gravar a falha em
// `audit_falhas`. Como a ação em si já aconteceu e a resposta segue "ok", é o SERVIDOR quem anota essa recusa em `audit_falhas`
// (melhor esforço, sem nada da senha); se nem isso der (tabela ausente antes da 610000, rede), fica só no log do servidor.
async function registrarAcao(
  db: any,
  autor: string,
  oQue: string,
  a: { entidade: string; tabela: string; registroId: string; tenant: string | null; descricao: string },
) {
  try {
    const { error } = await db.rpc("_audit_acao", {
      _verbo: "editou",
      _entidade: a.entidade,
      _tabela: a.tabela,
      _registro_id: a.registroId,
      _tenant: a.tenant,
      _descricao: a.descricao,
      _dados: null,
      _critica: false,
    });
    if (error) {
      console.error(`[auditoria] ${oQue} não foi registrado:`, error.message);
      await anotarRecusaDoRegistro(db, autor, oQue, a, error);
    }
  } catch (e: any) {
    console.error(`[auditoria] ${oQue} não foi registrado:`, e?.message ?? "erro desconhecido");
  }
}

// A recusa do registro (`auditoria_obrigatoria` / `auditoria_sem_autor`, P0001) vira uma linha em `audit_falhas`, com o autor da ação.
// Só a recusa da auditoria: banco sem a função, rede e afins ficam no log. Nunca lança.
async function anotarRecusaDoRegistro(
  db: any,
  autor: string,
  oQue: string,
  a: { tabela: string; tenant: string | null },
  erro: { code?: string; message?: string },
) {
  if (erro.code !== "P0001" || !/^auditoria_/.test(erro.message ?? "")) return;
  try {
    const { error } = await db.from("audit_falhas").insert({
      tabela: a.tabela,
      operacao: "ACAO",
      sqlstate: "P0001",
      mensagem: `${erro.message} (${oQue})`.slice(0, 500),
      user_id: autor,
      tenant_id: a.tenant,
    });
    if (error) console.error(`[auditoria] a recusa de ${oQue} não foi anotada em audit_falhas:`, error.message);
  } catch (e: any) {
    console.error(`[auditoria] a recusa de ${oQue} não foi anotada em audit_falhas:`, e?.message ?? "erro desconhecido");
  }
}

/** "Entrou na loja X" / "Saiu da loja X" (a loja citada é a que a pessoa entrou ou deixou). */
async function registrarLoja(db: any, autor: string, tenantId: string, verbo: "Entrou" | "Saiu") {
  let nome = "sem nome";
  try {
    const { data: loja } = await db.from("tenants").select("nome").eq("id", tenantId).maybeSingle();
    nome = loja?.nome ?? nome;
  } catch {
    /* o nome é só enfeite da frase */
  }
  await registrarAcao(db, autor, `a ${verbo === "Entrou" ? "entrada na" : "saída da"} loja`, {
    entidade: "Loja",
    tabela: "tenants",
    registroId: tenantId,
    tenant: tenantId,
    descricao: `${verbo === "Entrou" ? "Entrou na" : "Saiu da"} loja "${nome}"`,
  });
}

/** "Trocou a senha de X": a senha só mexe no `auth.users` (nenhum gatilho enxerga), então o servidor registra a ação. */
async function registrarTrocaDeSenha(db: any, autor: string, userId: string) {
  let nome = "usuário sem nome";
  let tenant: string | null = null;
  try {
    const { data: alvo } = await db.from("users").select("nome, tenant_id").eq("id", userId).maybeSingle();
    nome = alvo?.nome || nome;
    tenant = alvo?.tenant_id ?? null;
  } catch {
    /* sem o nome, ainda registra */
  }
  await registrarAcao(db, autor, "a troca de senha", {
    entidade: "Usuário",
    tabela: "users",
    registroId: userId,
    tenant,
    descricao: `Trocou a senha de "${nome}"`,
  });
}

export const createTenantUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      email: emailSchema,
      password: z.string().min(6).max(100),
      nome: z.string().trim().min(1).max(255),
      tenant_id: z.string().uuid(),
      role: z.enum(["user", "super_admin", "tenant_admin"]),
      salvar_id: salvarIdSchema,
    }),
  )
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdminComo, trocarAcesso, ErroDeAcesso, mensagemDaCriacaoRecusada } = await import("@/integrations/supabase/client.server");
    // Cliente de serviço COM AUTOR (Auditoria global, D1): o autor é quem está logado, o clique é um só neste handler.
    const db = supabaseAdminComo(context.userId, data.salvar_id);

    const { data: created, error: authErr } = await db.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.nome },
    });
    if (authErr || !created.user) throw new Error(authErr?.message ?? "Erro ao criar usuário");

    const uid = created.user.id;
    // O cadastro (users) e o papel entram JUNTOS, numa transação só, pela função do banco (o `handle_new_user` do Auth já pode ter
    // gravado o papel "user"; a função deixa 1 só). super_admin é global: a loja fica null (o TenantSwitcher/setActiveTenant escolhe
    // qual loja ele "vê"). Se a resposta se perder, o servidor relê e responde pelo que ficou gravado; só desfaz o login quando o
    // cadastro NÃO foi gravado.
    const pedido = { userId: uid, role: data.role, tenantId: data.tenant_id, nome: data.nome, email: data.email };
    try {
      await trocarAcesso(db, pedido, { criar: true });
    } catch (e: any) {
      if (!(e instanceof ErroDeAcesso)) throw e;
      throw new Error(await mensagemDaCriacaoRecusada(db, pedido, e));
    }

    return { id: uid };
  });

export const updateUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      user_id: z.string().uuid(),
      nome: z.string().trim().min(1).max(255),
      email: emailSchema,
      tenant_id: z.string().uuid().nullable(),
      role: z.enum(["user", "super_admin", "tenant_admin"]),
      salvar_id: salvarIdSchema,
    }),
  )
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    // Anti-lockout: um super não pode se rebaixar (perderia o próprio acesso e,
    // se for o único, ninguém mais destranca /admin sem SQL). Rebaixar OUTRO super
    // sempre deixa você — então este guard basta para garantir ≥1 super.
    if (data.user_id === context.userId && data.role !== "super_admin") {
      throw new Error("Você não pode rebaixar a si mesmo. Peça a outro super admin.");
    }
    const { supabaseAdminComo, lerAcesso, trocarAcesso, ErroDeAcesso, mensagemDaEdicaoRecusada } = await import("@/integrations/supabase/client.server");
    // Cliente de serviço COM AUTOR (Auditoria global, D1): o autor é quem está logado, o clique é um só neste handler.
    const db = supabaseAdminComo(context.userId, data.salvar_id);

    // Como a pessoa está hoje (cadastro + papéis). Serve para reconhecer "nada foi gravado" se o banco recusar; sem cadastro, para aqui
    // (antes de mexer no Auth).
    const antes = await lerAcesso(db, data.user_id);
    if (!antes) {
      throw new Error(`acesso_usuario_nao_encontrado: ${data.user_id} — este usuário não está no cadastro (a lista pode estar desatualizada): recarregue a página.`);
    }

    const { error: aErr } = await db.auth.admin.updateUserById(data.user_id, {
      email: data.email,
      user_metadata: { full_name: data.nome },
    });
    if (aErr) throw new Error(aErr.message);

    // Cadastro (nome, e-mail, papel, loja — super_admin é global: loja null) e papel numa transação só, pela função do banco: ou
    // grava tudo, ou nada. Recusado: o e-mail do Auth volta ao de antes (e, se nem isso der, a mensagem diz qual e-mail vale).
    const pedido = { userId: data.user_id, role: data.role, tenantId: data.tenant_id, nome: data.nome, email: data.email };
    try {
      await trocarAcesso(db, pedido, { antes });
    } catch (e: any) {
      if (!(e instanceof ErroDeAcesso)) throw e;
      throw new Error(await mensagemDaEdicaoRecusada(db, pedido, antes, e));
    }
    return { ok: true };
  });

export const deleteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ user_id: z.string().uuid(), salvar_id: salvarIdSchema }))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    if (data.user_id === context.userId) throw new Error("Você não pode excluir a si mesmo.");
    const { supabaseAdminComo, excluirUsuarioCompleto } = await import("@/integrations/supabase/client.server");
    // Cliente de serviço COM AUTOR (Auditoria global, D1): o autor é quem está logado, o clique é um só neste handler.
    const db = supabaseAdminComo(context.userId, data.salvar_id);

    // super_admins não são excluídos (mesma regra do wipe de loja).
    const { data: target, error: eAlvo } = await db
      .from("users").select("role, email").eq("id", data.user_id).maybeSingle();
    if (eAlvo) throw new Error(eAlvo.message);
    if (target?.role === "super_admin") throw new Error("Não é permitido excluir um super_admin. Para excluí-lo, primeiro troque o papel dele para Usuário (Editar) e só depois exclua.");

    // Limpa dependências e remove (audit_log NÃO tem FK → histórico preservado com user_nome).
    // Ordem: filhos antes do pai (users) antes do auth; para no primeiro erro e só apaga o login depois de tudo gravado.
    await excluirUsuarioCompleto(db, data.user_id, target?.email);
    return { ok: true };
  });

// Exclui a loja (RPC excluir_loja, super_admin-gated) E as contas auth.users dos seus
// usuários não-super — senão viram identidades zumbi (logam, mas sem public.users → RLS
// quebra). Espelha o deleteUser individual. Coleta os uids ANTES do wipe apagar public.users.
export const excluirLoja = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ tenant_id: z.string().uuid(), salvar_id: salvarIdSchema }))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdminComo } = await import("@/integrations/supabase/client.server");
    // Cliente de serviço COM AUTOR (Auditoria global, D1): o autor é quem está logado, o clique é um só neste handler.
    const db = supabaseAdminComo(context.userId, data.salvar_id);

    // 1) uids não-super da loja (antes do wipe) — super_admins não são apagados.
    const { data: usuarios, error: eUsu } = await db
      .from("users").select("id, role").eq("tenant_id", data.tenant_id);
    // Sem esta lista não dá para apagar as contas do Auth depois do wipe (viram zumbi): para aqui, antes de apagar a loja.
    if (eUsu) throw new Error(`${eUsu.message} — a loja não foi excluída; tente de novo.`);
    const uids = (usuarios ?? []).filter((u: any) => u.role !== "super_admin").map((u: any) => u.id);

    // 2) wipe + delete da loja (RPC gated; usa o client do super_admin p/ is_super_admin()).
    const { error } = await context.supabase.rpc("excluir_loja" as any, { _tenant_id: data.tenant_id });
    if (error) throw new Error(error.message);

    // 3) apaga as contas auth (a Auth API limpa sessões/identidades). Retenta 1x e
    //    coleta as que ainda falharem — senão viram zumbi SILENCIOSO (auth sem
    //    public.users): logam mas quebram no RLS, e ninguém fica sabendo.
    const falhas: string[] = [];
    for (const uid of uids) {
      const del = await db.auth.admin.deleteUser(uid).catch((e: any) => ({ error: e }));
      if ((del as any)?.error) {
        const retry = await db.auth.admin.deleteUser(uid).catch((e: any) => ({ error: e }));
        if ((retry as any)?.error) falhas.push(uid);
      }
    }
    return { ok: true, falhas };
  });

export const resetUserPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ user_id: z.string().uuid(), new_password: z.string().min(6).max(100), salvar_id: salvarIdSchema }),
  )
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdminComo } = await import("@/integrations/supabase/client.server");
    // Cliente de serviço COM AUTOR (Auditoria global, D1): o autor é quem está logado, o clique é um só neste handler.
    const db = supabaseAdminComo(context.userId, data.salvar_id);
    const { error } = await db.auth.admin.updateUserById(data.user_id, {
      password: data.new_password,
    });
    if (error) throw new Error(error.message);
    // Só depois de a senha ter sido trocada; nunca derruba a resposta (ver `registrarAcao`).
    await registrarTrocaDeSenha(db, context.userId, data.user_id);
    return { ok: true };
  });

export const toggleUserAtivo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ user_id: z.string().uuid(), ativo: z.boolean(), salvar_id: salvarIdSchema }))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    // Anti-lockout: um super não pode desativar (banir) a si mesmo.
    if (data.user_id === context.userId && !data.ativo) {
      throw new Error("Você não pode desativar a si mesmo.");
    }
    const { supabaseAdminComo } = await import("@/integrations/supabase/client.server");
    // Cliente de serviço COM AUTOR (Auditoria global, D1): o autor é quem está logado, o clique é um só neste handler.
    const db = supabaseAdminComo(context.userId, data.salvar_id);
    const { error } = await db
      .from("users")
      .update({ ativo: data.ativo })
      .eq("id", data.user_id);
    if (error) throw new Error(error.message);
    // Espelha ban/unban no Auth. Se falhar, reverte o flag — senão ficaria
    // "inativo na UI" mas ainda logando (ou vice-versa).
    const { error: banErr } = await db.auth.admin.updateUserById(data.user_id, {
      ban_duration: data.ativo ? "none" : "876000h",
    });
    if (banErr) {
      const { error: desfazErr } = await db.from("users").update({ ativo: !data.ativo }).eq("id", data.user_id);
      if (desfazErr) throw new Error(`${banErr.message} Além disso, o desfazer falhou (${desfazErr.message}): confira se o usuário está ativo ou inativo.`);
      throw new Error(banErr.message);
    }
    return { ok: true };
  });

// Super admin escolhe qual loja está "visualizando": grava o próprio tenant_id.
// get_user_tenant_id() lê public.users.tenant_id, então todas as telas passam a
// filtrar por essa loja automaticamente.
export const setActiveTenant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ tenant_id: z.string().uuid().nullable(), salvar_id: salvarIdSchema }))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdminComo } = await import("@/integrations/supabase/client.server");
    // Cliente de serviço COM AUTOR (Auditoria global, D1): o autor é quem está logado, o clique é um só neste handler.
    const db = supabaseAdminComo(context.userId, data.salvar_id);
    // Sair da loja: a loja que a pessoa deixa é lida ANTES da troca (depois ela já não está lá). Falha na leitura só tira o "Saiu" do registro.
    let lojaDeixada: string | null = null;
    if (!data.tenant_id) {
      try {
        const { data: antes, error: eAntes } = await db.from("users").select("tenant_id").eq("id", context.userId).maybeSingle();
        if (eAntes) console.error("[auditoria] a loja que a pessoa deixou não foi lida:", eAntes.message);
        lojaDeixada = antes?.tenant_id ?? null;
      } catch (e: any) {
        console.error("[auditoria] a loja que a pessoa deixou não foi lida:", e?.message ?? "erro desconhecido");
      }
    }
    const { error } = await db
      .from("users")
      .update({ tenant_id: data.tenant_id })
      .eq("id", context.userId);
    if (error) throw new Error(error.message);
    // Só depois de a troca dar certo; nunca derruba a troca (ver `registrarAcao`).
    if (data.tenant_id) await registrarLoja(db, context.userId, data.tenant_id, "Entrou");
    else if (lojaDeixada) await registrarLoja(db, context.userId, lojaDeixada, "Saiu");
    return { ok: true };
  });

export const savePermissionsAsSuperAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      user_id: z.string().uuid(),
      tenant_id: z.string().uuid(),
      perms: z.array(
        z.object({
          pagina: z.string().min(1).max(64),
          pode_ver: z.boolean(),
          pode_editar: z.boolean(),
        }),
      ),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    // Substituição ATÔMICA via RPC (delete+insert numa txn). A RPC refaz a authz (super_admin
    // escolhe a loja) e valida que o alvo é da loja. Antes eram 2 escritas soltas via service
    // role: DELETE ok + INSERT falho deixava o usuário SEM permissão nenhuma.
    const { error } = await context.supabase.rpc("set_user_permissions" as any, {
      _user_id: data.user_id,
      _tenant_id: data.tenant_id,
      _perms: data.perms,
    } as any);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
