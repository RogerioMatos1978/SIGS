# Painel de chamadas (TV) para 30 empresas e 500–1000 pessoas

Aprovado pelo Rogério em 06/12/2026 (+ botão de atualizar para TV touch).

## Problema
O painel mostrava só o último lote de chamada do sistema. Com várias empresas chamando
entre duas consultas (2 s), as chamadas intermediárias nunca apareciam nem tocavam bip.

## Decisões
- `GET /api/painel/status?desde=<id>` devolve `chamadas_novas` (eventos com id > desde, em ordem,
  até 50 por vez) e `ultimo_evento_id`. Sem `desde`: lista vazia e o id mais recente (a TV
  recém-aberta não reanuncia o histórico). Repetir chamada gera evento novo → é anunciada de novo.
- `por_empresa`: empresas ativas (sem as fixas), em ordem alfabética, cada uma com as 5 últimas
  senhas chamadas (senha distinta, pela chamada mais recente, sem canceladas), número, mesa,
  status e hora. Uma consulta com ROW_NUMBER.
- TV: fila de anúncios — cada chamada ~4 s em destaque com bip; com mais de 3 acumuladas, mostra até
  4 juntas. Nada se perde nem se sobrepõe. Lista "Também chamadas" com as últimas anunciadas.
- Grade de cartões por empresa (5 últimas chamadas; a mais recente grande, com a mesa), destaque
  no cartão recém-chamado; acima de 30 empresas, páginas que trocam sozinhas a cada 15 s.
- Removida a lista "Últimas Senhas Emitidas" deste painel (continua no Painel da empresa).
- Botão grande "Atualizar" (toque) no cabeçalho: recarrega o painel.
- Letreiro de bloqueios mantido. `chamada_atual` continua na API (tela do atendente usa).
