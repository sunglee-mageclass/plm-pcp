-- DROP opcional da 20261125110000 (Relatorio personalizavel, Task 6): DROP TABLE public.relatorios_salvos.
-- !! DESTRUTIVO: TODOS os relatorios salvos (privados e da loja) se PERDEM. Avisar o dono antes.
-- SO DEPOIS do ..._down.sql (as 10 funcoes tem de ja ter sido removidas; recusa se existirem) e com o SITE ja voltado.
-- Exige a confirmacao explicita: SET LOCAL app.confirmo_drop_relatorios = 'sim' (abaixo, nesta mesma txn; apague a linha so de
-- proposito - sem ela o arquivo recusa).
-- !! HORARIO CALMO: DROP TABLE dispara o hook do supautils (prende auth/storage ate o COMMIT). Txn curta, com lock_timeout:
--    55P03/40P01 = nada mudou, rodar de novo. Aplicar FORA de transacao:
--   psql "$(cat /tmp/dburl-local.txt)" -v ON_ERROR_STOP=1 -f supabase/rollback/20261125110000_relatorios_salvos_down_drop.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL app.confirmo_drop_relatorios = 'sim';

DO $guarda$
BEGIN
  IF coalesce(current_setting('app.confirmo_drop_relatorios', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'relatorios_down_drop: falta SET LOCAL app.confirmo_drop_relatorios = ''sim''' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname IN ('relatorios_listar', 'relatorio_salvar', 'relatorio_abrir', 'relatorio_excluir', 'relatorio_compartilhar',
                                '_relatorios_listar_core', '_relatorio_salvar_core', '_relatorio_abrir_core',
                                '_relatorio_excluir_core', '_relatorio_compartilhar_core')) THEN
    RAISE EXCEPTION 'relatorios_down_drop: as funcoes dos relatorios salvos ainda existem - rode o _down antes' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP TABLE IF EXISTS public.relatorios_salvos;
COMMIT;
