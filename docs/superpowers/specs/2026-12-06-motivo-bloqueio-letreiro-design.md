# Motivo do bloqueio de emissão + letreiro no Painel Geral

Aprovado pelo Rogério em 06/12/2026 ("seguir, e que não afete os relatórios").

- Janela própria ao bloquear: motivo obrigatório (almoço, lanche, fim do expediente),
  aviso por motivo; fim do expediente exige marcar "Li os avisos" e mostra quantas
  pessoas ainda estão na fila.
- Motivo salvo em `empresas.emissao_bloqueada_motivo` (migração automática), limpo ao reativar.
  Tela de Empresas mostra "Bloqueada: <motivo> (desde HH:MM)".
- `/api/painel/geral/status` ganha `empresas_bloqueadas`; o Painel Geral mostra um letreiro
  no rodapé (texto correndo), só quando houver bloqueio.
- Não afeta relatórios: nenhuma senha é alterada; nenhuma função de indicador muda.
- Fora: letreiro nos outros painéis; motivo livre.
