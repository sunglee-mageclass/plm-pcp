#!/usr/bin/perl
# DEPLOY A2 (LOSS do tecido; base = Deploy A: grade E1 + Entrada + pai por cor) — deriva os pinos de FUNÇÃO/OBJETO a partir do TEXTO das 18 migrations (as 16 do Deploy A + a 370000 + a 375000) (bloco ACCEPTED-MD5 do cabeçalho de cada uma).
# Quem chama: lib-kit.sh (deriva_pins). NÃO toca no banco nem na rede. NENHUM md5 fica escrito aqui: tudo é LIDO dos arquivos.
# Uso: perl deriva-pins.pl <raiz-do-repo> <chave:arquivo> [<chave:arquivo> ...]      (a ORDEM dos argumentos é a ORDEM DA IDA; chave = 130000 ... 350000)
# Saída (uma linha por pino, campos separados por "|"; o passo0.sql lê isto pelo -v pins=...):
#   FN|<chave>|<assinatura>|<antes md5 ou ->|<depois md5>      as funções que a migration cria/troca (ANTES "-" = função NOVA)
#   NEU|<chave>|<assinatura>|<md5>                               o texto NEUTRO (só existe depois do _down, que neutraliza a função do gatilho em vez de apagá-la)
#   DEP|<chave>|<assinatura>|<md5>                               dependência com md5 COMPLETO que a guarda da ida exige
#   TRG|<chave>|PROPRIO|PINADO|<nome>|<definição>                gatilho do cabeçalho (PROPRIO = a migration cria; PINADO = ela só exige que exista assim)
#   IDX|<chave>|<nome>|<definição>                               índice que a migration cria
#   CHK|<chave>|<nome>|antes|depois|<definição>                  CHECK que a migration troca (2 linhas: antes e depois)
#   COL|<chave>|<tabela>|<coluna>|<tipo>                         colunas que a 175000 cria
#   NOAR|<assinatura>|<md5>|<origem>                             o que a entrega NÃO toca mas depende e o Passo 0 prova
# Confere (e PARA com mensagem clara se falhar): (1) o bloco ACCEPTED-MD5 existe e traz ao menos 1 função/objeto; (2) a CADEIA de cada função: o ANTES de uma migration = o DEPOIS da anterior que a redefine;
# (3) cada md5 DEPOIS aparece pelo menos 2 vezes no arquivo da própria migration (cabeçalho + guarda) — se o cabeçalho e a guarda divergirem, o gerador da migration errou.
use strict;
use warnings;
use Digest::MD5 qw(md5_hex);

my ($raiz, @pares) = @ARGV;
die "uso: deriva-pins.pl <raiz> <chave:arquivo>...\n" unless $raiz && @pares;

my (@fn, @neu, @dep, @trg, @idx, @chk, @col, @noar);
my @ordem;
my %cadeia;      # sig => [ [chave, antes, depois], ... ] na ordem da ida

sub falha { print STDERR "PARE (deriva-pins): $_[0]\n"; exit 1; }

for my $par (@pares) {
  my ($k, $arq) = split /:/, $par, 2;
  push @ordem, $k;
  my $path = "$raiz/supabase/migrations/$arq";
  open(my $fh, '<:encoding(UTF-8)', $path) or falha("não consegui abrir $path");
  my @linhas = <$fh>;
  close $fh;
  my $texto = join('', @linhas);

  # ---- o bloco ACCEPTED-MD5: da linha "ACCEPTED-MD5" até a PRÓXIMA linha só de "=" (a que fecha o bloco)
  my ($dentro, @bloco) = (0);
  for my $l (@linhas) {
    chomp $l;
    if (!$dentro) { $dentro = 1 if $l =~ /^--\s*=+\s*ACCEPTED-MD5/; next; }
    last if $l =~ /^--\s*=+\s*$/;
    push @bloco, $l;
  }
  falha("$arq: bloco ACCEPTED-MD5 ausente ou vazio") unless @bloco;

  my ($sig, $antes, $nfn) = (undef, undef, 0);
  for my $l (@bloco) {
    # dependências: "<assinatura> <md5 completo>" na mesma linha (pode haver várias na linha, separadas por ";")
    my $linha_dep = 0;
    while ($l =~ /(public\.[A-Za-z0-9_]+\([^)]*\))\s+([0-9a-f]{32})\b/g) {
      push @dep, "DEP|$k|$1|$2";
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
      push @neu, "NEU|$k|public.$1|$2"; next;
    }
    # assinatura de função (início de uma entrada)
    if ($l =~ /^--\s+(public\.[A-Za-z0-9_]+\([^)]*\))(.*)$/) {
      $sig = $1; $antes = undef;
      $antes = '-' if $2 =~ /funcao NOVA/;      # 250000: "(funcao NOVA)" na própria linha e só a linha DEPOIS
      next;
    }
    if ($l =~ /^--\s+ANTES\s+(.*)$/ && defined $sig) {
      my $r = $1;
      if ($r =~ /^\(ausente/)            { $antes = '-'; }
      elsif ($r =~ /^([0-9a-f]{32})/)    { $antes = $1; }
      else                               { falha("$arq: linha ANTES ilegível para $sig: $l"); }
      if ($r =~ /NEUTRA\s+([0-9a-f]{32})/) { push @neu, "NEU|$k|$sig|$1"; }
      next;
    }
    if ($l =~ /^--\s+DEPOIS\s+([0-9a-f]{32})/ && defined $sig) {
      falha("$arq: $sig sem linha ANTES") unless defined $antes;
      push @fn, "FN|$k|$sig|$antes|$1";
      push @{ $cadeia{$sig} }, [$k, $antes, $1];
      $nfn++;
      ($sig, $antes) = (undef, undef);
      next;
    }
  }
  falha("$arq: nenhuma função achada no bloco ACCEPTED-MD5") unless $nfn;

  # (3) cada DEPOIS tem de aparecer >= 2 vezes no texto da migration (cabeçalho + guarda)
  for my $f (grep { /^FN\|$k\|/ } @fn) {
    my (undef, undef, $s, $a, $d) = split /\|/, $f;
    my $n = () = $texto =~ /\Q$d\E/g;
    falha("$arq: o md5 DEPOIS de $s ($d) aparece só $n vez(es) no arquivo (cabeçalho + guarda = 2 ou mais): o cabeçalho e a guarda divergem") if $n < 2;
  }
}

# (2) a cadeia de cada função: ANTES(próxima) == DEPOIS(anterior)
for my $sig (sort keys %cadeia) {
  my @c = @{ $cadeia{$sig} };
  for my $i (1 .. $#c) {
    falha("cadeia de $sig: o ANTES da $c[$i][0] ($c[$i][1]) não é o DEPOIS da $c[$i-1][0] ($c[$i-1][2])") if $c[$i][1] ne $c[$i-1][2];
  }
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

print "$_\n" for @fn, @neu, @dep, @trg, @idx, @chk, @col, @noar;
