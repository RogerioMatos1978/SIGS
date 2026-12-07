# SIGS — Arquivo de acesso para os computadores (descoberta do servidor)

Data: 2026-12-06 · Aprovado pelo Rogério (opção A + busca pelo nome do host).

## Intenção
Os PCs dos emissores e das empresas recebem um `SIGS-Acesso.html`. Ao abrir,
ele encontra sozinho o servidor do SIGS na rede do feirão (DHCP, IPs mudam),
mostra a tela de login e o acesso aos painéis públicos. Nunca entra sozinho:
a pessoa clica em **Entrar**.

## Abordagens
| | Abordagem | Troca |
|---|---|---|
| **A** (escolhida) | Arquivo gerado pelo SIGS com host, IP, porta e faixa atuais | Nada para editar à mão; funciona com Docker porque os campos são ajustáveis antes de baixar |
| B | HTML fixo com faixas editáveis no topo | Exige editar o arquivo quando a rede muda |

## Decisões
- **Servidor:** rota pública `GET /api/descoberta` (CORS `*`): `sistema="SIGS"`, versão,
  nome do evento e empresas públicas (ativas, sem as fixas, sem chave de acesso).
- **Configurações:** card "Arquivo de acesso para os computadores" com nome do host,
  IP, porta e faixa (3 primeiros octetos) pré-preenchidos e editáveis; botão
  **Baixar** → `GET /admin/arquivo-acesso` (admin) devolve `SIGS-Acesso.html`
  como anexo. Valores inválidos → 400 com mensagem.
- **Arquivo (um só para equipe e empresas):** HTML autocontido (CSS/JS inline, sem CDN).
  Ordem de busca: último servidor que funcionou → nome do host → IP salvo →
  varredura `faixa.1–254` em lotes, ~1,5 s por endereço. Mostra progresso.
  Achou: "Servidor encontrado: HOST (IP)", abas **Equipe** (login/senha → POST
  `/login`) e **Empresa** (empresa, nome, chave → POST `/empresas/<id>/entrar`).
  Painéis sem senha: Painel de chamadas, Painel-resumo e Painel da empresa (aba Empresa),
  em nova aba. Não achou: dicas, **Procurar de novo** e campo de endereço manual.
- Sem mudança na segurança do login (formulário normal; cookie Lax já existente).

## Não objetivos
Login automático; guardar senha; descoberta fora da faixa informada.

## Riscos
Chrome/Edge recentes podem pedir permissão "acessar dispositivos na rede local"
na primeira vez que o arquivo procura o servidor — a pessoa precisa clicar em Permitir.
