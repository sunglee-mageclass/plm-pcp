import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { mensagemPrecoSemDelegacao } from "@/lib/preco-permissao";
import { emailSchema } from "@/lib/email";
import { salvarIdSchema } from "@/lib/salvar-id";

async function assertTenantAdmin(supabase: any, userId: string) {
  const [{ data: roleRow }, { data: userRow }] = await Promise.all([
    supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .eq("role", "tenant_admin")
      .maybeSingle(),
    supabase.from("users").select("tenant_id").eq("id", userId).maybeSingle(),
  ]);
  if (!roleRow) throw new Error("Forbidden: tenant_admin only");
  if (!userRow?.tenant_id) throw new Error("Forbidden: no tenant assigned");
  return userRow.tenant_id as string;
}

export const createStoreUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      nome: z.string().trim().min(1).max(255),
      email: emailSchema,
      password: z.string().min(6).max(100),
      salvar_id: salvarIdSchema,
    }),
  )
  .handler(async ({ data, context }) => {
    const tenantId = await assertTenantAdmin(context.supabase, context.userId);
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
      tenant_id: tenantId,
      nome: data.nome,
      email: data.email,
      role: "user",
      ativo: true,
    });
    if (uErr) {
      // O banco recusou o cadastro: desfaz o login recém-criado COM autor (o papel que o Auth já gravou sai antes; a cascata do Auth não tem autor).
      const sobra = await desfazerUsuarioCriado(db, uid, false);
      throw new Error(`${uErr.message} — ${sobra ?? "o usuário não foi criado."}`);
    }
    // O papel "user" (o `handle_new_user` do Auth já pode ter gravado): garante 1 só papel, sem nunca ficar sem.
    try {
      await garantirPapelUnico(db, uid, "user");
    } catch (e: any) {
      // Compensa: sem papel o usuário não acessa nada. Desfaz papel + users + auth (com autor, nesta ordem).
      const sobra = await desfazerUsuarioCriado(db, uid);
      const bruto = e?.bruto ?? e?.message ?? "Erro ao gravar o papel.";
      throw new Error(`${bruto} — ${sobra ?? "o usuário não foi criado."}`);
    }
    return { id: uid };
  });

// Admin da loja exclui um usuário da PRÓPRIA loja (espelha deleteUser, mas escopado ao
// tenant + bloqueia self e super_admin). Audit_log preservado (sem FK, com snapshot).
export const deleteStoreUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ user_id: z.string().uuid(), salvar_id: salvarIdSchema }))
  .handler(async ({ data, context }) => {
    const tenantId = await assertTenantAdmin(context.supabase, context.userId);
    if (data.user_id === context.userId) throw new Error("Você não pode excluir a si mesmo.");
    const { supabaseAdminComo, excluirUsuarioCompleto } = await import("@/integrations/supabase/client.server");
    // Cliente de serviço COM AUTOR (Auditoria global, D1): o autor é quem está logado, o clique é um só neste handler.
    const db = supabaseAdminComo(context.userId, data.salvar_id);

    const { data: target, error: eAlvo } = await db
      .from("users")
      .select("tenant_id, role")
      .eq("id", data.user_id)
      .maybeSingle();
    if (eAlvo) throw new Error(eAlvo.message);
    if (!target || target.tenant_id !== tenantId) {
      throw new Error("Usuário não pertence à sua loja.");
    }
    if (target.role === "super_admin") {
      throw new Error("Não é permitido excluir um super_admin.");
    }

    // Para no primeiro erro e só apaga o login do Auth depois de tudo gravado (a cascata dele não tem autor).
    await excluirUsuarioCompleto(db, data.user_id);
    return { ok: true };
  });

export const savePermissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      user_id: z.string().uuid(),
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
    const tenantId = await assertTenantAdmin(context.supabase, context.userId);
    // Substituição ATÔMICA (delete+insert numa txn) via RPC — a authz (tenant_admin da própria
    // loja) e a checagem de "alvo é da loja" são refeitas no servidor. Antes eram 2 escritas
    // soltas: DELETE ok + INSERT falho deixava o usuário SEM permissão nenhuma.
    const { error } = await context.supabase.rpc("set_user_permissions" as any, {
      _user_id: data.user_id,
      _tenant_id: tenantId,
      _perms: data.perms,
    } as any);
    if (error) throw new Error(mensagemPrecoSemDelegacao(error.message) ?? error.message);
    return { ok: true };
  });
