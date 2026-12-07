/**
 * usuarios.js
 * ===========
 * Tela de administração de usuários (/admin/usuarios): criar usuário,
 * redefinir senha, ativar/desativar, mudar perfil, vincular recrutador a
 * uma empresa e apagar o histórico de senhas ("Zona de Perigo").
 *
 * Confirmações e avisos usam as janelas do próprio SIGS (SIGS.ui). Depois
 * de cada ação só a tabela é atualizada, sem recarregar a página; os
 * controles da tabela usam um único "ouvinte" no <tbody> (delegação).
 */

"use strict";

const TAMANHO_MINIMO_SENHA = 6;
const PALAVRA_CONFIRMACAO_RESET = "CONFIRMAR";

const formularioNovoUsuario = document.getElementById("form-novo-usuario");
const mensagemNovoUsuario = document.getElementById("novo-usuario-mensagem");
const campoBuscaUsuarios = document.getElementById("busca-usuarios");
const corpoTabelaUsuarios = document.getElementById("usuarios-corpo");

/** Redesenha a tabela com os dados atuais do servidor, mantendo a busca digitada. */
async function atualizarTabela() {
    await SIGS.ui.recarregarTrecho("#usuarios-corpo");
    filtrarTabelaUsuarios();
}

/** Chama a API (POST JSON), avisa o resultado e atualiza a tabela. */
async function executarAcao(url, corpo, mensagemSucesso) {
    try {
        await SIGS.ui.api(url, { method: "POST", body: JSON.stringify(corpo) });
        SIGS.ui.avisar(mensagemSucesso, "sucesso");
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    }
    // Atualiza também no erro: desfaz no seletor uma escolha que o servidor recusou.
    await atualizarTabela();
}

async function criarUsuario(evento) {
    evento.preventDefault();
    const botaoEnviar = formularioNovoUsuario.querySelector('button[type="submit"]');
    if (botaoEnviar.disabled) {
        return; // evita duplo envio (ex.: clique duplo)
    }
    const textoOriginalBotao = botaoEnviar.textContent;
    botaoEnviar.disabled = true;
    botaoEnviar.textContent = "Criando...";
    mensagemNovoUsuario.textContent = "";
    mensagemNovoUsuario.className = "mensagem-status";

    try {
        await SIGS.ui.api("/api/admin/usuarios", {
            method: "POST",
            body: JSON.stringify({
                nome_completo: document.getElementById("novo-nome").value.trim(),
                login: document.getElementById("novo-login").value.trim(),
                senha: document.getElementById("novo-senha").value,
                perfil: document.getElementById("novo-perfil").value,
            }),
        });
        SIGS.ui.avisar("Usuário criado.", "sucesso");
        formularioNovoUsuario.reset();
        await atualizarTabela();
    } catch (erro) {
        mensagemNovoUsuario.textContent = `Erro: ${erro.message}`;
        mensagemNovoUsuario.className = "mensagem-status erro";
    } finally {
        botaoEnviar.disabled = false;
        botaoEnviar.textContent = textoOriginalBotao;
    }
}

async function resetarSenha(usuarioId, nomeUsuario) {
    const novaSenha = await SIGS.ui.pedirTexto({
        titulo: "Redefinir senha",
        mensagem: `Nova senha para ${nomeUsuario}.`,
        rotulo: `Nova senha (mínimo ${TAMANHO_MINIMO_SENHA} caracteres)`,
        tipo: "password",
        validar: (valor) => (valor.length < TAMANHO_MINIMO_SENHA ? `Use pelo menos ${TAMANHO_MINIMO_SENHA} caracteres.` : null),
    });
    if (!novaSenha) {
        return;
    }
    try {
        await SIGS.ui.api(`/api/admin/usuarios/${usuarioId}/resetar-senha`, {
            method: "POST",
            body: JSON.stringify({ nova_senha: novaSenha }),
        });
        SIGS.ui.avisar("Senha redefinida.", "sucesso");
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    }
}

async function alternarStatus(usuarioId, nomeUsuario, ativoAtual) {
    const acao = ativoAtual ? "Desativar" : "Ativar";
    const confirmado = await SIGS.ui.confirmar({
        titulo: `${acao} usuário`,
        mensagem: ativoAtual
            ? `${nomeUsuario} não conseguirá mais entrar no sistema.`
            : `${nomeUsuario} poderá voltar a entrar no sistema.`,
        textoConfirmar: acao,
        perigo: ativoAtual,
    });
    if (confirmado) {
        await executarAcao(
            `/api/admin/usuarios/${usuarioId}/status`,
            { ativo: !ativoAtual },
            `Usuário ${ativoAtual ? "desativado" : "ativado"}.`
        );
    }
}

/** Apaga TODO o histórico de senhas. Exige digitar a palavra de confirmação. */
async function resetarSenhasEmitidas() {
    const confirmacao = await SIGS.ui.pedirTexto({
        titulo: "Apagar todas as senhas emitidas",
        mensagem: "Esta ação apaga PERMANENTEMENTE todo o histórico de senhas e chamadas. Não dá para desfazer.",
        rotulo: `Digite ${PALAVRA_CONFIRMACAO_RESET} para continuar`,
        textoConfirmar: "Apagar tudo",
        validar: (valor) => (valor === PALAVRA_CONFIRMACAO_RESET ? null : `Digite exatamente ${PALAVRA_CONFIRMACAO_RESET}.`),
    });
    if (confirmacao !== PALAVRA_CONFIRMACAO_RESET) {
        return;
    }
    try {
        await SIGS.ui.api("/api/admin/reset-senhas-emitidas", { method: "POST", body: JSON.stringify({ confirmar: true }) });
        SIGS.ui.avisar("Todas as senhas emitidas foram apagadas.", "sucesso");
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    }
}

/** Mostra só as linhas cujo nome ou login contém o texto digitado na busca. */
function filtrarTabelaUsuarios() {
    const termo = campoBuscaUsuarios ? campoBuscaUsuarios.value.trim().toLowerCase() : "";
    corpoTabelaUsuarios.querySelectorAll("tr[data-usuario-id]").forEach((linha) => {
        const nome = linha.children[0]?.textContent.toLowerCase() || "";
        const login = linha.children[1]?.textContent.toLowerCase() || "";
        linha.style.display = !termo || nome.includes(termo) || login.includes(termo) ? "" : "none";
    });
}

function aoClicarNaTabela(evento) {
    const botao = evento.target.closest("button");
    if (!botao) {
        return;
    }
    const { usuarioId, usuarioNome } = botao.dataset;
    if (botao.classList.contains("btn-resetar-senha")) {
        resetarSenha(usuarioId, usuarioNome);
    } else if (botao.classList.contains("btn-toggle-status")) {
        alternarStatus(usuarioId, usuarioNome, botao.dataset.ativo === "true");
    }
}

function aoAlterarNaTabela(evento) {
    const campo = evento.target;
    const { usuarioId } = campo.dataset;
    if (campo.classList.contains("select-perfil")) {
        // O servidor desfaz o vínculo de empresa quando o perfil deixa de
        // ser "recrutador"; a tabela atualizada já mostra isso.
        executarAcao(`/api/admin/usuarios/${usuarioId}/perfil`, { perfil: campo.value }, "Perfil atualizado.");
    } else if (campo.classList.contains("select-empresa-recrutador")) {
        executarAcao(`/api/admin/usuarios/${usuarioId}/empresa`, { empresa_id: campo.value || null }, "Empresa do recrutador atualizada.");
    }
}

function inicializar() {
    if (formularioNovoUsuario) {
        formularioNovoUsuario.addEventListener("submit", criarUsuario);
    }
    if (campoBuscaUsuarios) {
        campoBuscaUsuarios.addEventListener("input", filtrarTabelaUsuarios);
    }
    corpoTabelaUsuarios.addEventListener("click", aoClicarNaTabela);
    corpoTabelaUsuarios.addEventListener("change", aoAlterarNaTabela);

    const botaoReset = document.getElementById("btn-reset-senhas-emitidas");
    if (botaoReset) {
        botaoReset.addEventListener("click", resetarSenhasEmitidas);
    }
}

document.addEventListener("DOMContentLoaded", inicializar);
