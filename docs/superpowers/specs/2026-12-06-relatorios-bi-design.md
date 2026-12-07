# SIGS — Relatórios BI, Sobre, Termos de Uso e refresh

Data: 2026-12-06 · Base: versão Flask do SIGS (ZIP enviado), 139 testes passando.

## 1. Intenção

A tela de Relatórios precisa ser lida por **uma pessoa leiga** (coordenação,
gestor do feirão, recrutador) sem ajuda do TI: números corretos, nomes que
dizem o que medem, frases explicando cada indicador e um layout de painel BI
(referência de layout: CuboTres/DataB — KPIs no topo, filtros fixos, grade de
gráficos). Junto disso: páginas Sobre e Termos de Uso, fim dos pop-ups do
navegador, refresh mais leve e limpeza do código.

## 2. Objetivos

1. Corrigir os números e filtros dos Relatórios (Opção C).
2. Refazer o layout da página no estilo painel BI (Opção A), com o stack atual.
3. Página **Sobre** e página **Termos de Uso** (com LGPD).
4. Nenhum `alert`/`confirm`/`prompt`/`window.open` no sistema.
5. Refresh: polling que só redesenha quando há mudança, pausa com aba oculta,
   recua em caso de erro; ações administrativas sem `location.reload()`.
6. Código limpo: sem funções, variáveis, CSS ou JS órfãos.

## 3. Não objetivos

- Docker, agente de impressão, WebSocket/SSE, gestão de usuários nova.
- Trocar o gerador de gráficos (`dashboard-charts.js` continua, SVG puro).
- Mudar regras de fila, emissão, chamada ou permissões.

## 4. Anti-objetivos (seria falha mesmo "funcionando")

- Indicador cujo nome não corresponde ao cálculo.
- Atendidas > Emitidas, ou taxa > 100%, em qualquer recorte.
- Card e tabela/gráfico com números que não batem entre si.
- Recrutador enxergar dado de outra empresa.
- Página dependente de internet (CDN).
- Teste existente quebrado sem motivo de negócio explicado.

## 5. Abordagens consideradas

| | Abordagem | Troca |
|---|---|---|
| **A** | Refazer a página no stack atual (Jinja + JS + SVG próprio) | Mais trabalho de layout; zero dependência nova, funciona offline |
| B | Chart.js | Gráficos prontos; exige CDN ou vendorizar lib; SVG atual viraria órfão |
| **C** | Só corrigir números | Rápido; não resolve a leitura por leigo |

**Escolhida pelo Rogério: A + C.**

## 6. Definições dos indicadores (fonte única: `database.py`)

Período = data de **emissão** (`date(data_hora)`), como já é hoje.

| Indicador | Regra |
|---|---|
| Senhas emitidas | `status != 'Cancelada'` |
| Senhas atendidas | `hora_chamada IS NOT NULL AND status != 'Cancelada'` (**correção**: hoje conta canceladas) |
| Taxa de atendimento | atendidas ÷ emitidas (máx. 100%) |
| Canceladas | `status = 'Cancelada'` |
| **Espera média** | emissão → 1ª chamada (`MIN(eventos_chamada.data_hora)`); renomeia o atual "Tempo Médio de Atendimento" |
| **Atendimento médio** (novo) | `hora_chamada` → `hora_finalizada`, só senhas Finalizadas que tiveram chamada real (exclui as opções fixas de currículo, que nascem finalizadas com duração 0) |
| Na fila agora | `contar_aguardando` (não segue o período — rotulado assim) |

Comparação com período anterior: quando Início e Fim estão definidos, o
servidor calcula os mesmos KPIs para o intervalo imediatamente anterior de
mesma duração e devolve a variação %. "Todo o período" não mostra variação.

## 7. Correções de backend

1. `contar_chamadas_realizadas_periodo`, `listar_emissoes_por_dia`: excluir
   canceladas de "atendidas".
2. `tempo_medio_atendimento_por_empresa`: aceitar `empresa_id`, agrupar por
   `empresa_id` (com nome atual da empresa) — corrige filtro do admin
   ignorado e recrutador perdendo dados após renomear empresa. Remove o
   filtro por nome no `app.py`.
3. `listar_emissoes_por_dia`: preencher dias sem movimento com zero dentro
   do intervalo (limite de 366 dias; sem filtro, do 1º ao último dia com dados).
4. `api_relatorios_resumo`: trocar `listar_senhas_periodo` (carrega todas as
   linhas só para contar) por uma consulta agregada única de KPIs;
   uma conexão por requisição para o conjunto de consultas.
5. Validar datas no servidor: formato `YYYY-MM-DD`, Início ≤ Fim
   (erro 400 com mensagem em português).
6. Nova função `tempo_medio_atendimento_real` (chamada→finalização), geral e
   por empresa.
7. `destaques`: lista de 2–4 frases geradas no servidor (pico de horário,
   empresa com maior espera, taxa de atendimento, canceladas acima de 10%).

## 8. Página de Relatórios (layout)

```
Barra de filtros fixa (sticky): presets · De · Até · Empresa · [Limpar]
  - datas inválidas: aviso inline, não consulta
  - filtros refletidos na URL (?inicio=&fim=&empresa_id=) → recarregar/compartilhar mantém
Faixa de KPIs (6 cards): valor grande · rótulo · variação ▲▼ · frase simples
  ex.: "De cada 10 pessoas, 8 foram atendidas."
Card "O que os números dizem" (destaques em texto)
Grade 2 colunas:
  Quantas senhas por dia?            | Como estão as senhas do período?
  Em que horário houve mais movimento? | Ranking das empresas (espera e atendimento)
Tabela por empresa: emitidas, atendidas, taxa, espera média, atendimento médio
  - clique numa linha/barra de empresa aplica o filtro Empresa (admin)
Exportar: CSV · Excel · PDF · PDF por empresa (download via fetch+blob,
  erro aparece em aviso do SIGS, nunca em nova aba)
Glossário recolhível "Como ler este painel" (definições da seção 6)
```

Atualização: automática a cada 60 s só quando "Até" inclui hoje e a aba
está visível; requisições anteriores canceladas (`AbortController`) — o último
filtro escolhido sempre vence. Estado de carregamento e estado vazio claros.
Os exports CSV/Excel/PDF passam a usar os mesmos nomes de colunas da tela.

## 9. Componentes compartilhados (novo `static/js/ui.js`)

- `SIGS.ui.confirmar({titulo, mensagem, textoConfirmar, perigo})` → Promise<bool>
- `SIGS.ui.pedirTexto({titulo, rotulo, valorInicial, tipo, validar})` → Promise<string|null>
- `SIGS.ui.avisar(mensagem, tipo)` → toast (sucesso/erro/info), some sozinho
- `SIGS.ui.baixar(url)` → download via fetch/blob com tratamento de erro
- `SIGS.ui.pollingInteligente({url, intervalo, aoMudar})` → pausa com
  `visibilitychange`, backoff (até 30 s) em erro, compara assinatura da
  resposta e só chama `aoMudar` quando mudou
- Modal acessível: `<dialog>`, foco preso, Esc cancela, Enter confirma.

Substitui os 28 usos de `alert/confirm/prompt` (empresas.js, usuarios.js,
index.js, relatorios.js) e `window.open` de download. `location.reload()`
após ações de admin vira atualização da linha/tabela afetada.

## 10. Sobre e Termos de Uso

- Rotas públicas `/sobre` e `/termos` (sem login), links na sidebar e no
  rodapé, inclusive na tela de login.
- **Sobre**: o que é o SIGS, para quem, principais funções, versão
  (`SIGS_VERSAO`), tecnologias, desenvolvedor (Rogério Matos — Técnico de
  Informática, SENAI Rio Verde), contato institucional.
- **Termos de Uso**: finalidade, perfis de acesso e responsabilidades,
  dados coletados (nome opcional na senha, login de usuários, registros de
  chamada), base legal e finalidade (LGPD), retenção, direitos do titular,
  segurança, contato do encarregado/TI, data de vigência.

## 11. Limpeza / código limpo

- Remover o que ficar sem uso após a refatoração (funções JS, classes CSS,
  funções Python, campos de template), verificado por busca de referências.
- Comentários: manter documentação útil; encurtar históricos longos de
  "corrigido na revisão" quando o trecho for reescrito.
- Nada de lógica duplicada entre exports e tela: os nomes/definições vêm de
  um só lugar.

## 12. Testes

- Atualizar testes cujo comportamento muda por regra de negócio (atendidas
  sem canceladas) e explicar no teste.
- Novos: taxa ≤ 100% com cancelada após chamada; filtro empresa no ranking;
  renomear empresa não some do relatório do recrutador; dias zerados;
  validação de datas; atendimento médio exclui opções fixas; rotas /sobre
  e /termos; nenhum `alert(`/`confirm(`/`prompt(`/`window.open(` em
  static/js (teste de varredura).

## 13. Decisões pendentes (do Rogério)

- Retenção do nome da pessoa (LGPD) — ver mensagem.

## 14. Deixado ao construtor

Cores e espaçamentos dentro do design-system existente; texto exato das
frases; ordem dos cards dentro da grade em telas estreitas.
