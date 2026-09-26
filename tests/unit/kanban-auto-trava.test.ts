import { describe, it, expect } from "vitest";
import { motivoTravaKanbanAuto } from "@/components/admin/KanbanAutomaticoDialog";

describe("motivoTravaKanbanAuto (P-78 A: trava de TELA do Kanban automático)", () => {
  it("super admin sem rascunho: liberado (null)", () => {
    expect(motivoTravaKanbanAuto({ isSuperAdmin: true, dirty: false })).toBeNull();
  });

  it("super admin com rascunho: texto do dirty", () => {
    expect(motivoTravaKanbanAuto({ isSuperAdmin: true, dirty: true })).toBe(
      "Salve ou descarte as alterações desta página antes de ligar ou desligar o Kanban automático."
    );
  });

  it("tenant admin sem rascunho: texto do super admin", () => {
    expect(motivoTravaKanbanAuto({ isSuperAdmin: false, dirty: false })).toBe(
      "Só o super admin liga ou desliga o Kanban automático (loja por loja, com conferência antes)."
    );
  });

  it("tenant admin com rascunho: texto do super admin (prevalece sobre o dirty)", () => {
    expect(motivoTravaKanbanAuto({ isSuperAdmin: false, dirty: true })).toBe(
      "Só o super admin liga ou desliga o Kanban automático (loja por loja, com conferência antes)."
    );
  });
});
