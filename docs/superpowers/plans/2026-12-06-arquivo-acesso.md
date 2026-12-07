# Arquivo de acesso — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** `SIGS-Acesso.html` gerado pelo SIGS que encontra o servidor na rede e oferece login e painéis.
**Architecture:** rota pública de descoberta (CORS) + rota admin que renderiza um template autocontido como anexo + card em Configurações.
**Tech Stack:** Flask, Jinja, JS puro. **Spec:** `docs/superpowers/specs/2026-12-06-arquivo-acesso-design.md`

## Global Constraints
- Nenhum recurso externo no arquivo gerado; nenhum `alert/confirm/prompt/window.open`.
- Nunca enviar o formulário sozinho; nunca expor `chave_acesso` na descoberta.
- Porta 1–65535; faixa `^\d{1,3}\.\d{1,3}\.\d{1,3}$` (cada octeto ≤ 255); IP IPv4 válido ou vazio; host `[A-Za-z0-9.-]{0,63}`.

## Review Focus
1. Host com Docker (nome de container) → campo editável antes de baixar.
2. Faixa inválida/IP com letras → 400 com mensagem, sem arquivo.
3. Servidor fora do ar → tela "não encontrado" com Procurar de novo e endereço manual.
4. Empresa desativada depois de gerar o arquivo → lista vem viva da descoberta.
5. localStorage indisponível em file:// → busca segue sem erro (try/catch).

### Task 1: Descoberta + geração do arquivo (backend)
Files: `app.py`, `templates/arquivo_acesso.html`, Test `tests/test_arquivo_acesso.py`
- [ ] Testes: descoberta pública com CORS e sem fixas/chaves; geração exige admin; anexo com host/faixa/porta e formulários; 400 para faixa/porta/ip/host inválidos; card em Configurações.
- [ ] RED → implementar `api_descoberta`, `_dados_padrao_arquivo_acesso()`, `_validar_dados_arquivo_acesso(args) -> (dados, erro)`, `admin_arquivo_acesso` → GREEN.
### Task 2: Card em Configurações (+ JS de download)
Files: `templates/configuracoes.html`, `static/js/configuracoes.js`
### Task 3: Comportamento do arquivo no navegador
Playwright em file:// contra servidor de demonstração: acha por varredura, não entra sozinho, entra ao clicar, painéis com endereço certo, "não encontrado" + manual.
### Task 4: README + versão 2.26.0 + pacote
