-- Inverso de 20261125110000_relatorios_salvos (Relatorio personalizavel, Task 6): DROP das 10 funcoes (5 wrappers + 5 _core).
-- A TABELA public.relatorios_salvos FICA (os relatorios salvos dos usuarios nao se perdem; DROP so pelo ..._down_drop.sql).
-- O backfill de permissao (dashboard_relatorios ver) NAO e revertido: linhas de permissao inofensivas sem a tela.
-- LIFO: SITE antes (o site novo chama relatorios_listar/relatorio_*); este arquivo ANTES de 20261125105000_relatorio_personalizavel_down.sql.
-- So catalogo (DROP FUNCTION IF EXISTS); nenhuma funcao antiga do projeto e tocada. Idempotente.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
DROP FUNCTION IF EXISTS public.relatorio_compartilhar(uuid, boolean);
DROP FUNCTION IF EXISTS public.relatorio_excluir(uuid);
DROP FUNCTION IF EXISTS public.relatorio_abrir(uuid);
DROP FUNCTION IF EXISTS public.relatorio_salvar(uuid, text, text, jsonb, boolean);
DROP FUNCTION IF EXISTS public.relatorios_listar();
DROP FUNCTION IF EXISTS public._relatorio_compartilhar_core(uuid, uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public._relatorio_excluir_core(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._relatorio_abrir_core(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._relatorio_salvar_core(uuid, uuid, uuid, text, text, jsonb, boolean);
DROP FUNCTION IF EXISTS public._relatorios_listar_core(uuid, uuid);
COMMIT;
