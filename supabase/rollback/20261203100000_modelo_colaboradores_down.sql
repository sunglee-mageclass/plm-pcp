-- Inverso de 20261203100000_modelo_colaboradores: DROP do gatilho + DROP da tabela (as colunas legadas de `modelos` NUNCA foram
-- tocadas, entao nada volta nelas). Os DADOS da tabela se perdem (equipe editada depois da ida so existe nela): antes de rodar,
-- se a equipe ja foi editada pela tela, exporte `modelo_colaboradores`.
-- DROP TABLE / DROP TRIGGER pegam AccessExclusive so na propria tabela (sem policy nova: nao prende auth/storage), mas o DROP POLICY
-- implicito do DROP TABLE pode acionar o hook supautils (ver CLAUDE.md "DDL de policy trava auth/storage") - HORARIO CALMO.
-- Idempotente.
SET lock_timeout = '3s';
DO $d$ BEGIN
  -- DROP TRIGGER IF EXISTS erra quando a TABELA nao existe (2a rodada): so tenta se ela existe.
  IF to_regclass('public.modelo_colaboradores') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_colab_bump ON public.modelo_colaboradores;
  END IF;
END $d$;
DROP TABLE IF EXISTS public.modelo_colaboradores;
RESET lock_timeout;
