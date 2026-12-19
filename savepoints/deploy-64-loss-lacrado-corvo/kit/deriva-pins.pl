#!/usr/bin/perl
# DEPLOY 64 (LOSS geral + Lacrado + corvo) — deriva os pinos de FUNÇÃO/OBJETO a partir do TEXTO das migrations (as 18 da base já em produção — as 16 do Deploy A + a 370000 e a 375000 do A2 — e as 13 do 64º).
# Quem chama: lib-kit.sh (deriva_pins). NÃO toca no banco nem na rede. NENHUM md5 fica escrito aqui: tudo é LIDO dos arquivos.
# Uso: perl deriva-pins.pl <raiz-do-repo> [--novas=k1,k2,...] <chave:arquivo> [<chave:arquivo> ...]
#   a ORDEM dos pares é a ORDEM DO DEPLOY (a 450000 vem POR ÚLTIMO, depois do site: o número dela cai no meio, mas ela é aplicada depois de tudo; a cadeia ANTES -> DEPOIS segue esta ordem, NÃO a numérica).
#   --novas = as chaves do 64º: só nelas valem (a) a leitura por FORMATO próprio (tabela %MODO), (b) FICA, objetos (XTRG/XCOL/XCHK), ACL e a conferência "todo md5 literal do código tem pino".
#   Para as chaves que NÃO são novas o comportamento é o do kit do Deploy A2 (byte a byte: o teste de regressão compara a saída com o pins.txt do A2).
# Saída (uma linha por pino, campos separados por "|"; o passo0.sql lê isto pelo -v pins=...):
#   FN|<chave>|<assinatura>|<antes md5 ou ->|<depois md5>      as funções que a migration cria/troca (ANTES "-" = função NOVA)
#   ALT|<chave>|<assinatura>|<antes md5>                          2º texto de ANTES aceito pela guarda da migration (a 410000/440000 aceitam o de PRODUÇÃO — o FN — e o da cópia local); só o Passo 0 usa
#   NEU|<chave>|<assinatura>|<md5>                               o texto NEUTRO (só existe depois do _down, que neutraliza a função do gatilho em vez de apagá-la)
#   DEP|<chave>|<assinatura>|<md5>                               dependência com md5 COMPLETO que a guarda da ida exige (várias linhas da mesma função = vários textos aceitos)
#   EXI|<chave>|<assinatura>|<tipo de retorno>                   dependência cuja guarda exige só EXISTÊNCIA + tipo de retorno (o texto não é pinado)
#   FICA|<chave>|<assinatura>                                    função NOVA que o _down da migration NÃO apaga nem troca: continua no texto DEPOIS depois da volta (não decide o estado da migration)
#   TRG|<chave>|PROPRIO|PINADO|<nome>|<definição>                gatilho do cabeçalho (só as migrations do A2/Deploy A)
#   IDX|<chave>|<nome>|<definição>                               índice que a migration cria
#   CHK|<chave>|<nome>|antes|depois|<definição>                  CHECK que a migration troca (2 linhas: antes e depois)
#   COL|<chave>|<tabela>|<coluna>|<tipo>                         colunas que a 175000 cria
#   XTRG|<chave>|<tabela>|<nome>                                 gatilho que a migration NOVA cria (lido do DDL da própria migration; o _down_drop confere)
#   XCOL|<chave>|<tabela>|<coluna>|<tipo>                        coluna que a migration NOVA cria
#   XCHK|<chave>|<tabela>|<nome>                                 CHECK que a migration NOVA cria
#   ACL|<chave>|<assinatura>|<acl de antes>|<acl de depois>      função cuja ACL a migration muda (a 420000 fecha as 2 antigas)
#   NOAR|<assinatura>|<md5>|<origem>                             o que a entrega NÃO toca mas depende e o Passo 0 prova
# Confere (e PARA com mensagem clara se falhar): (1) o bloco/guarda existe e traz ao menos 1 função; (2) a CADEIA de cada função (ordem do deploy): o ANTES de uma migration = o DEPOIS da anterior que a redefine;
# (3) cada md5 DEPOIS aparece pelo menos 2 vezes no arquivo; (4) [novas] o conjunto de funções que a migration CRIA (CREATE FUNCTION no código) = o conjunto dos pinos FN dela; (5) [novas] todo md5 literal do CÓDIGO
# (fora de comentário) tem pino; (6) [novas] os objetos que o código cria = os que o _down_drop remove; (7) as citações de funções de OUTRA migration (CITA) batem com o DEPOIS dela.
use strict;
use warnings;
use Digest::MD5 qw(md5_hex);

binmode(STDOUT, ':encoding(UTF-8)');
my ($raiz, @args) = @ARGV;
my (@novas_l, @pares);
for my $a (@args) { if ($a =~ /^--novas=(.*)$/) { push @novas_l, grep { length } split /,/, $1 } else { push @pares, $a } }
die "uso: deriva-pins.pl <raiz> [--novas=...] <chave:arquivo>...\n" unless $raiz && @pares;
my %nova = map { $_ => 1 } @novas_l;

# FORMATO do bloco de md5 de cada migration NOVA (as outras do 64º usam o cabeçalho ACCEPTED-MD5 padrão). Chave nova que não está aqui = cabeçalho padrão (e PARA se não tiver o bloco).
#   prosa  = 469000: o cabeçalho descreve "* nome(args): ... md5 ANTES x -> DEPOIS y." (a guarda executável usa os mesmos md5: o item (5) confere)
#   values = a guarda é um VALUES (sig, depois, neutro) ou (sig, antes, depois, antes_slm) com o alias de colunas; as colunas dão o significado
my %MODO = (469000 => 'prosa', 470000 => 'values', 480000 => 'values', 500000 => 'values', 510000 => 'values');

my (@fn, @alt, @neu, @dep, @exi, @fica, @trg, @idx, @chk, @col, @xtrg, @xcol, @xchk, @acl, @noar);
my @ordem;
my %cadeia;      # sig => [ [chave, antes, depois], ... ] na ordem do deploy
my %conhecido;   # todo md5 que alguma migration declara (pino) — para a conferência (5)
my @cita;        # [chave, sig, origem, 'antes'|'depois', md5]
my %arqpor;      # chave => arquivo

sub falha { print STDERR "PARE (deriva-pins): $_[0]\n"; exit 1; }
sub le_arquivo { my ($p) = @_; open(my $fh, '<:encoding(UTF-8)', $p) or return undef; local $/; my $t = <$fh>; close $fh; return $t; }
sub norm_tipo {
  my ($t) = @_; $t = lc $t; $t =~ s/\s+//g;
  return 'timestamp with time zone' if $t eq 'timestamptz';
  return 'integer' if $t eq 'int' || $t eq 'int4';
  return 'boolean' if $t eq 'bool';
  return $t;
}

for my $par (@pares) {
  my ($k, $arq) = split /:/, $par, 2;
  push @ordem, $k;
  $arqpor{$k} = $arq;
  my $path = "$raiz/supabase/migrations/$arq";
  open(my $fh, '<:encoding(UTF-8)', $path) or falha("não consegui abrir $path");
  my @linhas = <$fh>;
  close $fh;
  my $texto = join('', @linhas);
  my $exec  = join('', grep { $_ !~ /^\s*--/ } @linhas);          # só o código: linha de comentário não conta
  my $modo  = $nova{$k} ? ($MODO{$k} // 'header') : 'header';
  my $nfn = 0;

  if ($modo eq 'header') {
    # ---- o bloco ACCEPTED-MD5: da linha "ACCEPTED-MD5" até a PRÓXIMA linha só de "=" (a que fecha o bloco)
    my ($dentro, @bloco) = (0);
    for my $l (@linhas) {
      chomp $l;
      if (!$dentro) { $dentro = 1 if $l =~ /^--\s*=+\s*ACCEPTED-MD5/; next; }
      last if $l =~ /^--\s*=+\s*$/;
      push @bloco, $l;
    }
    falha("$arq: bloco ACCEPTED-MD5 ausente ou vazio") unless @bloco;

    my ($sig, $antes) = (undef, undef); my @antes_todos = ();   # @antes_todos: [md5, é-o-de-produção] de cada linha ANTES da assinatura corrente (a 410000/440000 aceitam 2 textos de ANTES: produção e cópia local)
    my ($sec, $cita_k) = ('fn', undef);
    for my $l (@bloco) {
      if ($nova{$k}) {   # seções do cabeçalho das migrations novas
        if ($l =~ /^--\s+Funcoes NOVAS/i)                       { $sec = 'fn'; ($sig, $antes) = (undef, undef); next; }
        if ($l =~ /^--\s+(?:Dependencias|Helpers) da (\d{6})\b/i) { $sec = 'cita'; $cita_k = $1; ($sig, $antes) = (undef, undef); next; }
        if ($l =~ /^--\s+dependencias\s*\(existencia/i)          { $sec = 'exi'; ($sig, $antes) = (undef, undef); next; }
        if ($sec eq 'exi') {
          while ($l =~ /(public\.[A-Za-z0-9_]+\([^)]*\))\s+(TABLE\([^)]*\)|[A-Za-z0-9_\[\]]+)/g) { push @exi, "EXI|$k|$1|$2"; }
          next;
        }
        if ($sec eq 'cita') {
          if ($l =~ /^--\s+(public\.[A-Za-z0-9_]+\([^)]*\))\s*$/) { $sig = $1; next; }
          if (defined $sig && $l =~ /^--\s+(ANTES|DEPOIS|\d{6})\s+([0-9a-f]{32})\b/) {
            my ($tipo, $m) = ($1, $2);
            push @cita, [$k, $sig, $cita_k, ($tipo eq 'ANTES' ? 'antes' : 'depois'), $m];
            $conhecido{$m} = 1;
            next;
          }
          next;
        }
      }
      # dependências: "<assinatura> <md5 completo>" na mesma linha (pode haver várias na linha, separadas por ";")
      my $linha_dep = 0;
      while ($l =~ /(public\.[A-Za-z0-9_]+\([^)]*\))\s+([0-9a-f]{32})\b/g) {
        push @dep, "DEP|$k|$1|$2";
        $conhecido{$2} = 1;
        $linha_dep = 1;
      }
      next if $linha_dep;

      # gatilhos / índices / CHECK / colunas (formatos do cabeçalho)
      if ($l =~ /^--\s+gatilho PINADO\s*\([^)]*\):\s+(CREATE (?:CONSTRAINT )?TRIGGER (\w+) .*?)\s*$/) {
        push @trg, "TRG|$k|PINADO|$2|$1"; next;
      }
      if ($l =~ /^--\s+gatilho\s+(\w+):\s+(CREATE (?:CONSTRAINT )?TRIGGER .*?)\s*$/) {
        push @trg, "TRG|$k|PROPRIO|$1|$2"; next;
      }
      if ($l =~ /^--\s+indice\s+(\w+):\s+(CREATE .*?)\s*$/) {
        push @idx, "IDX|$k|$1|$2"; next;
      }
      if ($l =~ /^--\s+CHECK\s+(\w+)\s+\((antes|depois)\):\s+(CHECK .*?)\s*$/) {
        push @chk, "CHK|$k|$1|$2|$3"; next;
      }
      if ($l =~ /^--\s+public\.(\w+)\.(\w+)\s+(uuid|timestamp with time zone)\s*$/) {
        push @col, "COL|$k|$1|$2|$3"; next;
      }
      # NEUTRA da função do gatilho em linha própria (175000): "fn_e1_grade_marcas() NEUTRA (...): <md5>"
      if ($l =~ /^--\s+(\w+\(\))\s+NEUTRA[^:]*:\s*([0-9a-f]{32})\s*$/) {
        push @neu, "NEU|$k|public.$1|$2"; $conhecido{$2} = 1; next;
      }
      # assinatura de função (início de uma entrada)
      if ($l =~ /^--\s+(public\.[A-Za-z0-9_]+\([^)]*\))(.*)$/) {
        $sig = $1; $antes = undef; @antes_todos = ();
        $antes = '-' if $2 =~ /funcao NOVA/;      # 250000: "(funcao NOVA)" na própria linha e só a linha DEPOIS
        next;
      }
      if ($l =~ /^--\s+ANTES\s+(.*)$/ && defined $sig) {
        my $r = $1;
        if ($r =~ /^\(ausente/)            { $antes = '-'; }
        elsif ($r =~ /^([0-9a-f]{32})/)    { my $m = $1; $antes = $m; $conhecido{$m} = 1; push @antes_todos, [$m, ($r =~ /\bprodu[cç][aã]o\b/i ? 1 : 0)]; }   # $m: o 2º regex zeraria o $1
        else                               { falha("$arq: linha ANTES ilegível para $sig: $l"); }
        if ($r =~ /NEUTRA\s+([0-9a-f]{32})/) { push @neu, "NEU|$k|$sig|$1"; $conhecido{$1} = 1; }
        next;
      }
      if ($nova{$k} && $l =~ /^--\s+NOVA\s+DEPOIS\s+([0-9a-f]{32})/ && defined $sig) {   # 420000: "NOVA   DEPOIS <md5>"
        push @fn, "FN|$k|$sig|-|$1";
        push @{ $cadeia{$sig} }, [$k, '-', $1];
        $conhecido{$1} = 1; $nfn++;
        ($sig, $antes) = (undef, undef);
        next;
      }
      if ($l =~ /^--\s+DEPOIS\s+([0-9a-f]{32})/ && defined $sig) {
        falha("$arq: $sig sem linha ANTES") unless defined $antes;
        if (@antes_todos > 1) {
          # mais de um ANTES: o PRINCIPAL é o marcado "producao" (a cadeia ANTES->DEPOIS e a volta usam o de produção); os outros viram ALT (o Passo 0 os aceita como "ainda ANTES", igual à guarda da migration).
          my @prod = grep { $_->[1] } @antes_todos;
          falha("$arq: $sig tem " . scalar(@antes_todos) . " linhas ANTES e " . scalar(@prod) . " marcada(s) 'producao': marque EXATAMENTE uma (o texto de produção) para o kit saber qual é o principal") unless @prod == 1;
          # M4: NO MÁXIMO 1 ALT por função (2 textos de ANTES: produção + o da cópia local). Um 3º texto aceito em silêncio alargaria o "ainda ANTES" do Passo 0 sem ninguém ter revisado.
          falha("$arq: $sig tem " . scalar(@antes_todos) . " linhas ANTES (esperado no máximo 2: o de produção + 1 ALT)") unless @antes_todos == 2;
          # M4: cada md5 de ANTES (principal e ALT) TEM de estar no código EXECUTÁVEL da migration (a guarda dela): se está só no cabeçalho, o Passo 0 trataria como "ainda ANTES" um texto que a guarda da migration RECUSA.
          for my $a (@antes_todos) { falha("$arq: o md5 ANTES $a->[0] de $sig só aparece no cabeçalho: a guarda executável da migration não o aceita (o Passo 0 e a migration discordariam)") if index($exec, $a->[0]) < 0; }
          $antes = $prod[0][0];
          push @alt, map { "ALT|$k|$sig|$_->[0]" } grep { $_->[0] ne $antes } @antes_todos;
        }
        push @fn, "FN|$k|$sig|$antes|$1";
        push @{ $cadeia{$sig} }, [$k, $antes, $1];
        $conhecido{$1} = 1; $nfn++;
        ($sig, $antes) = (undef, undef);
        next;
      }
    }
  }
  elsif ($modo eq 'prosa') {
    for my $l (@linhas) {
      next unless $l =~ /^--\s+\*\s+(\w+)(\([^)]*\))[^\n]*?md5 ANTES\s+([0-9a-f]{32})\s*->\s*DEPOIS\s+([0-9a-f]{32})/;
      my ($sig, $a, $d) = ("public.$1$2", $3, $4);
      push @fn, "FN|$k|$sig|$a|$d";
      push @{ $cadeia{$sig} }, [$k, $a, $d];
      $conhecido{$a} = 1; $conhecido{$d} = 1; $nfn++;
    }
  }
  elsif ($modo eq 'values') {
    # o 1º VALUES com alias que tem as colunas sig + depois (a guarda); (sig, depois, neutro) ou (sig, antes, depois, antes_slm)
    my ($tuples, @cols);
    while ($exec =~ /\(\s*VALUES\s*(.*?)\)\s*AS\s+\w+\s*\(([^)]*)\)/sg) {
      my ($t, $c) = ($1, $2);
      my @cc = map { s/^\s+|\s+$//gr } split /,/, $c;
      if (grep({ $_ eq 'sig' } @cc) && grep({ $_ eq 'depois' } @cc)) { ($tuples, @cols) = ($t, @cc); last; }
    }
    pos($exec) = undef;   # o `last` deixa o pos() no fim do bloco: as leituras seguintes do mesmo texto começam do início
    falha("$arq: não achei o VALUES (sig, ..., depois, ...) da guarda") unless defined $tuples;
    while ($tuples =~ /\(\s*'(public\.[A-Za-z0-9_]+\([^']*\))'((?:\s*,\s*(?:'[^']*'|NULL(?:::\w+)?))*)\s*\)/g) {
      my ($sig, $rest) = ($1, $2);
      my @el;
      while ($rest =~ /,\s*(?:'([^']*)'|NULL(?:::\w+)?)/g) { push @el, $1; }   # NULL -> undef
      falha("$arq: tupla de $sig com ".scalar(@el)." elementos para as colunas (@cols)") unless @el == @cols - 1;
      my %h; @h{ @cols[1 .. $#cols] } = @el;
      my $d = $h{depois};
      falha("$arq: $sig sem md5 depois na guarda") unless defined $d && $d =~ /^[0-9a-f]{32}$/;
      my $a = $h{antes} // '-';
      push @fn, "FN|$k|$sig|$a|$d";
      push @{ $cadeia{$sig} }, [$k, $a, $d];
      $conhecido{$d} = 1; $conhecido{$a} = 1 if $a ne '-';
      if (defined $h{neutro}) { push @neu, "NEU|$k|$sig|$h{neutro}"; $conhecido{$h{neutro}} = 1; }
      $conhecido{$h{antes_slm}} = 1 if defined $h{antes_slm};   # 500000: o texto de ANTES da 20261230110000 (a guarda manda aplicá-la antes)
      $nfn++;
    }
  }
  else { falha("$arq: formato '$modo' desconhecido"); }
  falha("$arq: nenhuma função achada no bloco/guarda de md5") unless $nfn;

  # (3) cada DEPOIS tem de aparecer >= 2 vezes no texto da migration (cabeçalho + guarda)
  for my $f (grep { /^FN\|$k\|/ } @fn) {
    my (undef, undef, $s, $a, $d) = split /\|/, $f;
    my $n = () = $texto =~ /\Q$d\E/g;
    falha("$arq: o md5 DEPOIS de $s ($d) aparece só $n vez(es) no arquivo (cabeçalho + guarda = 2 ou mais): o cabeçalho e a guarda divergem") if $n < 2;
  }

  next unless $nova{$k};

  # ---- só as migrations NOVAS ----
  # DEP lidas da GUARDA executável: md5(pg_get_functiondef(to_regprocedure('sig'))) <> / IS DISTINCT FROM 'md5'   e   v := md5(...); IF v [IS NULL OR v] NOT IN ('a', 'b')
  my %propria = map { my (undef, undef, $s) = split /\|/, $_; $s => 1 } grep { /^FN\|$k\|/ } @fn;
  my %visto_dep = map { $_ => 1 } grep { /^DEP\|$k\|/ } @dep;
  my @novos;
  while ($exec =~ /to_regprocedure\('(public\.[A-Za-z0-9_]+\([^)]*\))'\)\)\)\s*(?:<>|IS\s+DISTINCT\s+FROM)\s*'([0-9a-f]{32})'/g) { push @novos, [$1, $2]; }
  while ($exec =~ /:=\s*md5\(pg_get_functiondef\(to_regprocedure\('(public\.[A-Za-z0-9_]+\([^)]*\))'\)\)\)\s*;\s*IF\s+v\s+(?:IS\s+NULL\s+OR\s+v\s+)?NOT\s+IN\s*\(\s*'([0-9a-f]{32})'\s*,\s*'([0-9a-f]{32})'\s*\)/sg) {
    push @novos, [$1, $2], [$1, $3];
  }
  for my $n (@novos) {
    my ($s, $m) = @$n;
    $conhecido{$m} = 1;
    next if $propria{$s};
    my $l = "DEP|$k|$s|$m";
    push @dep, $l unless $visto_dep{$l}++;
  }

  # (4) o que o CÓDIGO cria (CREATE FUNCTION) = o que os pinos FN dizem
  my (%cria, %pino);
  while ($exec =~ /^\s*CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.(\w+)\s*\(/mg) { $cria{$1} = 1; }
  for my $s (keys %propria) { $s =~ /^public\.(\w+)\(/ or falha("$arq: assinatura estranha $s"); $pino{$1} = 1; }
  my @so_codigo = grep { !$pino{$_} } sort keys %cria;
  my @so_pino   = grep { !$cria{$_} } sort keys %pino;
  falha("$arq: o código CRIA função sem pino FN (@so_codigo) / há pino FN de função que o código não cria (@so_pino): o cabeçalho/guarda não cobre tudo") if @so_codigo || @so_pino;

  # FICA / neutra: o que o _down faz com cada função
  (my $base = $arq) =~ s/\.sql$//;
  my $down = le_arquivo("$raiz/supabase/rollback/${base}_down.sql");
  falha("$arq: não achei o _down (supabase/rollback/${base}_down.sql)") unless defined $down;
  my $down_exec = join('', grep { $_ !~ /^\s*--/ } split /^/m, $down);
  my %neu_sig = map { my (undef, undef, $s) = split /\|/, $_; $s => 1 } grep { /^NEU\|$k\|/ } @neu;
  for my $f (grep { /^FN\|$k\|/ } @fn) {
    my (undef, undef, $s, $a, $d) = split /\|/, $f;
    $s =~ /^public\.(\w+)\(/;
    my $nome = $1;
    my $dropa = ($down_exec =~ /\bDROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?public\.\Q$nome\E\s*\(/i) ? 1 : 0;
    my $troca = ($down_exec =~ /^\s*CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.\Q$nome\E\s*\(/mi) ? 1 : 0;
    if ($a eq '-') {
      if ($dropa)      { }                                     # a volta APAGA: ausente = ANTES
      elsif ($troca)   { falha("$arq: o _down troca $s por um texto NEUTRO, mas a migration não declara o md5 neutro dela (coluna neutro/NEUTRA)") unless $neu_sig{$s}; }
      else             { push @fica, "FICA|$k|$s"; }           # o _down não toca: fica no texto DEPOIS
    } else {
      falha("$arq: o _down não devolve o texto de ANTES de $s (nem CREATE OR REPLACE, nem DROP): a volta não restauraria a função") unless $troca;
    }
  }

  # objetos que o CÓDIGO cria (gatilho, coluna, CHECK) — o _down_drop os remove; a lista tem de ser a mesma
  my (%tt, @oc, @ok2, @ot);
  my @achados;
  while ($exec =~ /\bCREATE\s+(?:CONSTRAINT\s+)?TRIGGER\s+(\w+)\b.*?\bON\s+(?:public\.)?(\w+)/sg) {
    my ($n, $t) = ($1, $2);
    push @achados, ['trg', $t, $n, undef] unless $tt{"$t.$n"}++;
  }
  # colunas e CHECK: a tabela é a do ALTER TABLE public.<t> mais próximo ANTES do ADD (vale também para o ALTER montado em texto, como na 460000)
  my @alters; while ($exec =~ /\bALTER\s+TABLE\s+(?:ONLY\s+)?public\.(\w+)/g) { push @alters, [pos($exec), $1]; }
  my $tabela_antes = sub { my ($p) = @_; my $t; for my $a (@alters) { last if $a->[0] > $p; $t = $a->[1]; } return $t; };
  while ($exec =~ /\bADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)\s+([A-Za-z]+(?:\s*\(\s*\d+(?:\s*,\s*\d+)?\s*\))?)/g) {
    my ($c, $ty) = ($1, norm_tipo($2));
    my $t = $tabela_antes->(pos($exec)) // falha("$arq: ADD COLUMN $c sem ALTER TABLE antes");
    push @achados, ['col', $t, $c, $ty] unless $tt{"$t.$c"}++;
  }
  while ($exec =~ /\bADD\s+CONSTRAINT\s+(\w+)\s+CHECK\b/g) {
    my $c = $1;
    my $t = $tabela_antes->(pos($exec)) // falha("$arq: ADD CONSTRAINT $c sem ALTER TABLE antes");
    push @achados, ['chk', $t, $c, undef] unless $tt{"$t.$c"}++;
  }
  my $dd = le_arquivo("$raiz/supabase/rollback/${base}_down_drop.sql");
  if (@achados && !defined $dd) { falha("$arq: cria objeto (gatilho/coluna/CHECK) mas não achei o _down_drop para conferir a lista"); }
  if (defined $dd) {
    my $dd_exec = join('', grep { $_ !~ /^\s*--/ } split /^/m, $dd);
    my %cria_n = map { $_->[2] => 1 } @achados;
    for my $a (@achados) { falha("$arq: o objeto $a->[1].$a->[2] que a migration cria não aparece no _down_drop (a demolição não o remove)") if index($dd_exec, $a->[2]) < 0; }
    my %remove;
    $remove{$1} = 1 while $dd_exec =~ /\bDROP\s+(?:TRIGGER|COLUMN|CONSTRAINT)\s+(?:IF\s+EXISTS\s+)?(?!IF\b)(\w+)/gi;   # (DROP dinâmico, format('...%I'), não casa: o nome vem de uma lista, conferida pela leitura direta acima)
    for my $n (sort keys %remove) { falha("$arq: o _down_drop remove '$n', que a migration não cria (lista de objetos diferente)") unless $cria_n{$n}; }
  }
  for my $a (@achados) {
    my ($tipo, $t, $n, $ty) = @$a;
    if    ($tipo eq 'trg') { push @xtrg, "XTRG|$k|$t|$n"; }
    elsif ($tipo eq 'col') { push @xcol, "XCOL|$k|$t|$n|$ty"; }
    else                   { push @xchk, "XCHK|$k|$t|$n"; }
  }

  # ACL (420000): as 2 funções antigas perdem o EXECUTE de authenticated; a guarda aceita a ACL de antes e a de depois, e a pós-condição exige a de depois
  if ($exec =~ /AS\s+t\(sig\)/ && $exec =~ /v\s+IS\s+DISTINCT\s+FROM\s+'(\{[^']*\})'\s+AND\s+v\s+IS\s+DISTINCT\s+FROM\s+'(\{[^']*\})'/) {
    my ($acl_a, $acl_d) = ($1, $2);
    $exec =~ /\(\s*VALUES\s*((?:(?!VALUES).)*?)\)\s*AS\s+t\(sig\)/s or falha("$arq: não achei a lista de funções da ACL");
    my $lista = $1; my @sigs = $lista =~ /'(public\.[A-Za-z0-9_]+\([^']*\))'/g;
    falha("$arq: lista de ACL sem funções") unless @sigs;
    falha("$arq: a ACL de depois ($acl_d) não aparece (guarda + pós-condição) pelo menos 2 vezes no código") unless (() = $exec =~ /\Q$acl_d\E/g) >= 2;
    push @acl, "ACL|$k|$_|$acl_a|$acl_d" for @sigs;
  }
}

# (2) a cadeia de cada função, na ORDEM DO DEPLOY: ANTES(próxima) == DEPOIS(anterior)
for my $sig (sort keys %cadeia) {
  my @c = @{ $cadeia{$sig} };
  for my $i (1 .. $#c) {
    falha("cadeia de $sig: o ANTES da $c[$i][0] ($c[$i][1]) não é o DEPOIS da $c[$i-1][0] ($c[$i-1][2])") if $c[$i][1] ne $c[$i-1][2];
  }
}
# (7) as citações (CITA) = o DEPOIS que a migration de origem declara
for my $c (@cita) {
  my ($k, $sig, $orig, $tipo, $m) = @$c;
  my $achou = 0; my $existe = 0;
  for my $e (@{ $cadeia{$sig} // [] }) { next unless $e->[0] eq $orig; $existe = 1; $achou = 1 if ($tipo eq 'depois' ? $e->[2] : $e->[1]) eq $m; }
  falha("$k cita $sig ($tipo $m) como sendo da $orig, mas a $orig não declara essa função com esse md5 ($existe)") unless $achou;
}

# (5) [novas] todo md5 literal do CÓDIGO tem pino (nenhuma dependência de texto fica sem conferência no Passo 0)
for my $k (@ordem) {
  next unless $nova{$k};
  my $texto = le_arquivo("$raiz/supabase/migrations/$arqpor{$k}");
  my $exec = join('', grep { $_ !~ /^\s*--/ } split /^/m, $texto);
  my %sem;
  while ($exec =~ /'([0-9a-f]{32})'/g) { $sem{$1} = 1 unless $conhecido{$1}; }
  falha("$arqpor{$k}: md5 literal do código SEM pino derivado (" . join(', ', sort keys %sem) . "): o deriva-pins.pl não leu esta dependência — não aplico no escuro") if %sem;
}

# NOAR: o que a entrega NÃO toca (a guarda da 20261102100000 pina _integracao_confirmar; o Passo 0 prova que continua assim)
{
  my $p = "$raiz/supabase/migrations/20261102100000_integracao_gerar_json.sql";
  open(my $fh, '<:encoding(UTF-8)', $p) or falha("não consegui abrir $p");
  local $/; my $t = <$fh>; close $fh;
  if ($t =~ /\('public\._integracao_confirmar\(uuid,uuid,jsonb\)',\s*'([0-9a-f]{32})'\)/) {
    push @noar, "NOAR|public._integracao_confirmar(uuid,uuid,jsonb)|$1|20261102100000_integracao_gerar_json";
  } else { falha("20261102100000: não achei o md5 de _integracao_confirmar na guarda"); }
}

my %v;
print "$_\n" for grep { !$v{$_}++ } @fn, @alt, @neu, @dep, @exi, @fica, @trg, @idx, @chk, @col, @xtrg, @xcol, @xchk, @acl, @noar;
