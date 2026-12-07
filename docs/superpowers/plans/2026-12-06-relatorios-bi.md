# SIGS — Relatórios BI, Sobre/Termos, sem pop-ups e refresh — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Relatórios corretos e legíveis por leigo (layout BI), páginas Sobre e Termos de Uso, fim dos pop-ups do navegador, refresh mais leve, retenção LGPD de 20 dias e código sem órfãos.

**Architecture:** Flask + SQLite + Jinja + JS puro (sem CDN). Métricas ficam em `database.py` (uma fonte), `app.py` só orquestra/valida. Um novo `static/js/ui.js` concentra modal, toast, chamada de API, download, polling e recarga parcial; as telas passam a usá-lo e perdem seus helpers duplicados.

**Tech Stack:** Python 3.13, Flask 3, SQLite, pytest; JS ES2020 sem build; SVG próprio (`dashboard-charts.js`).

**Spec:** `docs/superpowers/specs/2026-12-06-relatorios-bi-design.md`

## Global Constraints

- Nenhum `alert(`, `confirm(`, `prompt(` ou `window.open(` em `static/js/` e `templates/`.
- Nenhuma dependência nova (Python ou JS); nada carregado de CDN.
- Emitidas = `status != 'Cancelada'`; Atendidas = `hora_chamada IS NOT NULL AND status != 'Cancelada'`.
- Período = `date(data_hora)` (data de emissão). Datas `YYYY-MM-DD`; Início ≤ Fim, senão HTTP 400 "A data inicial não pode ser maior que a data final."
- Recrutador sempre restrito ao próprio `empresa_id`.
- Retenção: `nome_pessoa` vira `NULL` 20 dias após `data_hora`.
- Textos de interface em português, linguagem simples.
- Padrão do projeto preservado: docstrings em português, nomes em português, CSS via variáveis do design-system.

## Review Focus

1. Senha chamada e depois cancelada → não entra em atendidas; taxa ≤ 100% (teste na Task 1).
2. Empresa renomeada → recrutador continua vendo os próprios dados no ranking (Task 2).
3. Datas trocadas/inválidas na querystring dos exports → 400 com mensagem, sem 500 (Task 2).
4. Período longo sem filtro (banco grande) → `por_dia` limitado a 366 pontos (Task 1).
5. Ação de admin falhando no meio (rede) → aviso de erro no toast, tabela continua utilizável (Task 5, teste manual no navegador).

---

### Task 1: Métricas corrigidas em `database.py`

**Files:**
- Modify: `database.py` (seção Relatórios / Dashboard Analítico)
- Test: `tests/test_relatorios_metricas.py` (novo); ajustar `tests/test_relatorios.py` só se alguma asserção depender de cancelada contar como atendida

**Interfaces — Produces:**
- `resumo_kpis_periodo(inicio, fim, empresa_id=None) -> dict` com chaves `emitidas, atendidas, canceladas, taxa_atendimento (float 0–100, 1 casa), espera_media_segundos, atendimento_medio_segundos, amostras_espera, amostras_atendimento`
- `listar_emissoes_por_dia(inicio, fim, empresa_id=None) -> list[{dia, emitidas, atendidas, canceladas}]` com dias vazios preenchidos com zero (máx. 366 últimos dias do intervalo)
- `ranking_empresas_periodo(inicio, fim, empresa_id=None) -> list[{empresa_id, empresa, emitidas, atendidas, taxa_atendimento, espera_media_segundos, atendimento_medio_segundos}]`, nome = nome ATUAL da empresa (`empresas.nome`, fallback `senhas.empresa`, depois "Não informado"), ordenado por emitidas desc
- Remove (substituídas): `contar_chamadas_realizadas_periodo`, `listar_contagem_por_empresa`, `tempo_medio_atendimento`, `tempo_medio_atendimento_por_empresa` — só se nenhum outro chamador restar (grep); testes existentes passam a usar as novas.

- [ ] Step 1: testes falhando:
  - `test_cancelada_apos_chamada_nao_conta_como_atendida`: 2 senhas, chama as 2, cancela 1 → `atendidas == 1`, `emitidas == 1`, `taxa_atendimento == 100.0`.
  - `test_espera_e_atendimento_medio_separados`: datas fixas via UPDATE: emissão 10:00, chamada 10:05, finalização 10:15 → `espera_media_segundos == 300`, `atendimento_medio_segundos == 600`.
  - `test_atendimento_medio_ignora_opcoes_fixas`: senha `finalizar_imediatamente=True` → `amostras_atendimento == 0`.
  - `test_por_dia_preenche_dias_vazios`: senhas em 2026-12-01 e 2026-12-03, filtro 01–03 → 3 itens, dia 02 zerado.
  - `test_por_dia_limita_366_pontos`: inicio 2020-01-01, fim 2026-12-31 → `len <= 366`.
  - `test_ranking_respeita_empresa_e_nome_atual`: 2 empresas, renomeia a A → `ranking_empresas_periodo(empresa_id=A)` tem 1 item com o nome novo.
- [ ] Step 2: `python3 -m pytest tests/test_relatorios_metricas.py -q` → FAIL.
- [ ] Step 3: implementar as três funções com SQL agregado (uma consulta por função; tempos via `julianday` em SQL, não loop Python). Espera = `MIN(eventos_chamada.data_hora) - senhas.data_hora`; atendimento = `hora_finalizada - hora_chamada` para `status='Finalizada'` com ao menos um evento de chamada.
- [ ] Step 4: remover funções substituídas e atualizar testes antigos; `python3 -m pytest -q` → tudo PASS.
- [ ] Step 5: commit `fix(relatorios): metricas sem canceladas, espera x atendimento, dias zerados, ranking por empresa_id`.

### Task 2: API de Relatórios (validação, comparativo, destaques)

**Files:**
- Modify: `app.py` (`_parametros_periodo`, `api_relatorios_resumo`, exports csv/excel/pdf/empresas-pdf)
- Test: `tests/test_relatorios_api.py` (novo)

**Interfaces — Consumes:** Task 1. **Produces:** JSON de `/api/relatorios/resumo`:
`{sucesso, periodo:{inicio,fim}, kpis:{...Task1, fila_agora}, comparativo:{emitidas_pct, atendidas_pct, taxa_pct, espera_pct, atendimento_pct} | null, por_dia, por_hora, por_status, ranking, destaques:[str]}`

- [ ] Step 1: testes falhando (login admin/recrutador via fixtures existentes em `conftest.py`):
  - `test_resumo_datas_invertidas_retorna_400` → status 400, `erro` == mensagem da Global Constraints.
  - `test_resumo_data_malformada_retorna_400` (`inicio=31/12/2026`).
  - `test_exportacao_csv_com_datas_invertidas_retorna_400`.
  - `test_resumo_comparativo_null_sem_periodo` e `test_resumo_comparativo_calcula_variacao` (período anterior com 2 emitidas, atual com 3 → `emitidas_pct == 50.0`; anterior 0 → `null` naquele campo).
  - `test_recrutador_ranking_so_propria_empresa_apos_renomear`.
  - `test_destaques_sao_frases` → lista de str, ≤ 4 itens.
- [ ] Step 2: rodar → FAIL.
- [ ] Step 3: `_parametros_periodo()` valida e levanta `ValueError(msg)`; um `errorhandler`-free helper `_periodo_ou_erro()` retorna `(inicio, fim, empresa_id)` ou resposta 400; exports usam o mesmo helper. `_gerar_destaques(kpis, por_hora, ranking) -> list[str]` (pico de horário, maior espera, taxa, canceladas > 10%). Exports passam a usar os nomes "Espera" / "Atendimento".
- [ ] Step 4: `python3 -m pytest -q` → PASS.
- [ ] Step 5: commit `feat(relatorios): validacao de periodo, comparativo e destaques`.

### Task 3: `static/js/ui.js` + estilos + inclusão no layout

**Files:**
- Create: `static/js/ui.js`
- Modify: `templates/layout.html` (carregar `ui.js` antes de `{% block scripts %}`; contêiner único `#sigs-avisos`), `static/css/design-system.css` (modal `<dialog>`, toast, estados carregando/vazio)
- Test: `tests/test_sem_popups_navegador.py` (varredura de `static/js` e `templates` pelos 4 padrões — falha até a Task 5)

**Interfaces — Produces (global `window.SIGS.ui`):**
- `confirmar({titulo, mensagem, textoConfirmar="Confirmar", perigo=false}) -> Promise<boolean>`
- `pedirTexto({titulo, rotulo, valorInicial="", tipo="text", validar?:(v)=>string|null}) -> Promise<string|null>`
- `avisar(mensagem, tipo="info"|"sucesso"|"erro")`
- `api(url, opcoes) -> Promise<object>` (JSON, 401 → `/login`, erro → `Error(dados.erro)`)
- `baixar(url) -> Promise<void>` (fetch → blob → `<a download>`, nome do `Content-Disposition`; erro → `avisar`)
- `recarregarTrecho(seletor) -> Promise<void>` (fetch `location.href`, DOMParser, troca `innerHTML`)
- `polling({executar: (sinal)=>Promise<any>, intervaloMs, aoMudar:(dados)=>void}) -> {parar(), agora()}` — compara `JSON.stringify`, pausa com `document.hidden`, backoff ×2 até 30 s em erro, `AbortController` por rodada.

- [ ] Step 1: escrever o teste de varredura → FAIL (esperado até a Task 5).
- [ ] Step 2: implementar `ui.js` (`<dialog>` com `showModal`, Esc = cancelar, foco no botão principal) e CSS.
- [ ] Step 3: abrir uma tela no navegador e chamar `SIGS.ui.confirmar` pelo console → modal aparece, Esc fecha retornando `false`.
- [ ] Step 4: commit `feat(ui): modal, avisos, download e polling proprios do SIGS`.

### Task 4: Página de Relatórios (layout BI)

**Files:**
- Modify: `templates/relatorios.html`, `static/js/relatorios.js`, `static/js/dashboard-charts.js` (só o que o novo layout usar; remover gráficos sem uso), `static/css/design-system.css`
- Test: `tests/test_relatorios_api.py` — `test_tela_relatorios_renderiza_blocos` (ids `kpis`, `destaques`, `glossario`, `filtros` presentes)

**Interfaces — Consumes:** Task 2 JSON, Task 3 `SIGS.ui.api/baixar/avisar/polling`.

- [ ] Step 1: teste de renderização → FAIL.
- [ ] Step 2: template conforme seção 8 do spec (barra de filtros sticky, 6 KPIs com frase e variação, "O que os números dizem", 4 gráficos com título em pergunta, tabela por empresa com taxa/espera/atendimento, exportar, glossário `<details>`). Recrutador sem seletor de empresa.
- [ ] Step 3: `relatorios.js`: filtros ↔ URL (`history.replaceState`), validação inline de datas, `AbortController` (último filtro vence), clique na empresa (admin) aplica filtro, polling 60 s só se Fim ≥ hoje ou vazio, exports via `SIGS.ui.baixar`.
- [ ] Step 4: pytest PASS + verificação visual (claro/escuro, 1366px e 390px) com dados semeados.
- [ ] Step 5: commit `feat(relatorios): painel BI legivel para leigos`.

### Task 5: Telas sem pop-up e sem reload

**Files:**
- Modify: `static/js/index.js`, `static/js/empresas.js`, `static/js/usuarios.js`, `static/js/configuracoes.js`, templates correspondentes só se precisar de `data-*`
- Test: `tests/test_sem_popups_navegador.py` passa

- [ ] Step 1: trocar `confirm/prompt/alert` por `SIGS.ui.confirmar/pedirTexto/avisar`; remover `chamarApi`, `chamarApiAdmin`, `exibirNotificacao` locais em favor de `SIGS.ui.api/avisar`.
- [ ] Step 2: empresas/usuarios: eventos por delegação no `tbody` (um listener por tabela); `location.reload()` → `SIGS.ui.recarregarTrecho("#empresas-corpo")` / `("#usuarios-corpo")` (criar id se faltar). index.js: reload → atualização dos blocos existentes (`atualizarFila`, chamada atual).
- [ ] Step 3: `python3 -m pytest -q` → PASS (inclui varredura); teste manual de renomear, ativar/desativar, regenerar chave, resetar senha.
- [ ] Step 4: commit `refactor(ui): sem janelas do navegador e sem recarregar pagina`.

### Task 6: Refresh inteligente

**Files:**
- Modify: `static/js/index.js`, `static/js/painel.js`, `static/js/painel_empresa.js`, `static/js/painel_geral.js`

- [ ] Step 1: substituir `setInterval` + flags `atualizando*` por `SIGS.ui.polling(...)`; manter relógio local de 1 s; bip/animação continuam disparando por mudança de id do evento.
- [ ] Step 2: no navegador: com a aba oculta não há requisições (Network); servidor parado → intervalo cresce até 30 s e volta ao normal quando sobe.
- [ ] Step 3: commit `perf(refresh): polling so redesenha quando muda e pausa em aba oculta`.

### Task 7: Sobre e Termos de Uso

**Files:**
- Create: `templates/sobre.html`, `templates/termos.html`
- Modify: `app.py` (rotas públicas `/sobre`, `/termos`), `templates/layout.html` (links na sidebar e no rodapé), `templates/login.html` (links no rodapé)
- Test: `tests/test_paginas_institucionais.py`

- [ ] Step 1: testes: `GET /sobre` e `/termos` sem login → 200; `/sobre` contém "Rogério Matos" e `SIGS_VERSAO`; `/termos` contém "20 dias" e "LGPD"; login mostra links.
- [ ] Step 2: FAIL → implementar (conteúdo do spec seção 10; Termos com data de vigência 06/12/2026) → PASS.
- [ ] Step 3: commit `feat: paginas Sobre e Termos de Uso`.

### Task 8: Retenção LGPD (nome_pessoa 20 dias)

**Files:**
- Modify: `database.py` (`anonimizar_nomes_expirados(dias: int = 20) -> int`), `app.py`/`wsgi.py` (executa na inicialização e no máximo 1×/dia via verificação de data em `before_request`, sem thread nova)
- Test: `tests/test_lgpd_retencao.py`

- [ ] Step 1: teste: senha com `data_hora` há 21 dias e outra há 19 → função retorna 1; só a antiga fica com `nome_pessoa IS NULL`; reimpressão da antiga continua funcionando.
- [ ] Step 2: FAIL → implementar (um `UPDATE ... WHERE nome_pessoa IS NOT NULL AND data_hora < datetime('now','localtime','-20 days')`, registra no log) → PASS.
- [ ] Step 3: commit `feat(lgpd): apagar nome da pessoa apos 20 dias`.

### Task 9: Limpeza e verificação final

- [ ] Step 1: varredura de órfãos: para cada função JS/Python/classe CSS/id alterado, `grep -rn` de referências; remover sem uso. `python3 -m pyflakes *.py` (instalar só no ambiente de verificação) sem imports/variáveis não usados nos arquivos tocados.
- [ ] Step 2: atualizar README (seções de Relatórios, Sobre/Termos, LGPD, ui.js) mantendo o padrão do documento.
- [ ] Step 3: `python3 -m pytest -q` → tudo PASS; teste visual das telas tocadas.
- [ ] Step 4: commit `chore: limpeza de codigo orfao e documentacao`.
