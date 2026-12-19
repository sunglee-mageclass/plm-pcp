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

// "Entrou na loja X" na Auditoria (Auditoria global, Task 6). O gatilho de `users` já guarda o de → para do `tenant_id`; esta é a
// frase legível, gravada por `_audit_acao` (só a chave de serviço executa; sem migration nova). Melhor esforço: um banco que ainda
// não tem a função (antes da 610000) ou um erro do registro NUNCA impedem a troca de loja. Vai com o mesmo cliente (mesmo autor e
// mesmo clique) da troca. O vocabulário de verbos da Auditoria é fechado: usa "editou" e a frase vai na descrição.
async function registrarEntradaNaLoja(db: any, tenantId: string) {
  try {
    const { data: loja } = await db.from("tenants").select("nome").eq("id", tenantId).maybeSingle();
    const { error } = await db.rpc("_audit_acao", {
      _verbo: "editou",
      _entidade: "Loja",
      _tabela: "tenants",
      _registro_id: tenantId,
      _tenant: tenantId,
      _descricao: `Entrou na loja "${loja?.nome ?? "sem nome"}"`,
      _dados: null,
      _critica: false,
    });
    if (error) console.error("[auditoria] a entrada na loja não foi registrada:", error.message);
  } catch (e: any) {
    console.error("[auditoria] a entrada na loja não foi registrada:", e?.message ?? e);
  }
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
    const { supabaseAdminComo, garantirPapelUnico, desfazerUsuarioCriado } = await import("@/integrations/supabase/client.server");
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
    const { error: uErr } = await db.from("users").insert({
      id: uid,
      // super_admin é global: tenant_id fica null (o TenantSwitcher/setActiveTenant
      // define qual loja ele "vê"). Gravar um tenant fixo colidia com esse campo.
      tenant_id: data.role === "super_admin" ? null : data.tenant_id,
      nome: data.nome,
      email: data.email,
      role: data.role,
      ativo: true,
    });
    if (uErr) {
      // O banco recusou o cadastro: desfaz o login recém-criado COM autor (o papel que o Auth já gravou sai antes; a cascata do Auth não tem autor).
      const sobra = await desfazerUsuarioCriado(db, uid, false);
      throw new Error(`${uErr.message} — ${sobra ?? "o usuário não foi criado."}`);
    }

    // ensure user_roles row (handle_new_user already inserts 'user'): grava o papel certo ANTES de tirar o outro.
    try {
      await garantirPapelUnico(db, uid, data.role);
    } catch (e: any) {
      // Compensa: sem papel o usuário fica "sem acesso a nada". Desfaz papel + users + auth (com autor, nesta ordem).
      const sobra = await desfazerUsuarioCriado(db, uid);
      const bruto = e?.bruto ?? e?.message ?? "Erro ao gravar o papel.";
      throw new Error(`${bruto} — ${sobra ?? "o usuário não foi criado."}`);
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
    const { supabaseAdminComo, garantirPapelUnico } = await import("@/integrations/supabase/client.server");
    // Cliente de serviço COM AUTOR (Auditoria global, D1): o autor é quem está logado, o clique é um só neste handler.
    const db = supabaseAdminComo(context.userId, data.salvar_id);

    // Como a linha está hoje: se o papel novo não puder ser gravado, ela volta a ser isto (o papel antigo nunca é perdido).
    const { data: antes, error: eAntes } = await db
      .from("users").select("nome, email, role, tenant_id").eq("id", data.user_id).maybeSingle();
    if (eAntes) throw new Error(eAntes.message);

    const { error: aErr } = await db.auth.admin.updateUserById(data.user_id, {
      email: data.email,
      user_metadata: { full_name: data.nome },
    });
    if (aErr) throw new Error(aErr.message);

    const { error: uErr } = await db
      .from("users")
      .update({
        nome: data.nome,
        email: data.email,
        role: data.role,
        // super_admin é global: tenant_id null (igual ao create).
        tenant_id: data.role === "super_admin" ? null : data.tenant_id,
      })
      .eq("id", data.user_id);
    if (uErr) throw new Error(uErr.message);

    // O papel novo é gravado ANTES de o antigo sair: a pessoa nunca fica sem papel. Se falhar, a linha de `users` volta ao que era.
    try {
      await garantirPapelUnico(db, data.user_id, data.role);
    } catch (e: any) {
      if (antes) {
        const { error: dErr } = await db.from("users").update(antes).eq("id", data.user_id);
        if (dErr) throw new Error(`${e.message} Além disso, a linha do usuário não voltou ao que era (${dErr.message}): confira o usuário.`);
      }
      throw e;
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
      .from("users").select("role").eq("id", data.user_id).maybeSingle();
    if (eAlvo) throw new Error(eAlvo.message);
    if (target?.role === "super_admin") throw new Error("Não é permitido excluir um super_admin.");

    // Limpa dependências e remove (audit_log NÃO tem FK → histórico preservado com user_nome).
    // Ordem: filhos antes do pai (users) antes do auth; para no primeiro erro e só apaga o login depois de tudo gravado.
    await excluirUsuarioCompleto(db, data.user_id);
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
    const { error } = await db
      .from("users")
      .update({ tenant_id: data.tenant_id })
      .eq("id", context.userId);
    if (error) throw new Error(error.message);
    // Só depois de a troca dar certo; nunca derruba a troca (ver `registrarEntradaNaLoja`).
    if (data.tenant_id) await registrarEntradaNaLoja(db, data.tenant_id);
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
