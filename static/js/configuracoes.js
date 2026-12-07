/**
 * configuracoes.js
 * ================
 * Lógica da tela de Configurações do SIGS: envia as alterações do
 * formulário para a API (/api/config) via Fetch, sem recarregar a
 * página, e exibe mensagem de sucesso ou erro ao usuário. Também baixa o
 * arquivo de acesso para os computadores (SIGS-Acesso.html) e encerramento
 * do expediente.
 */

"use strict";

const formulario = document.getElementById("form-configuracoes");
const elementoMensagem = document.getElementById("config-mensagem");
const formularioArquivoAcesso = document.getElementById("form-arquivo-acesso");

/**
 * Converte os dados do formulário HTML em um objeto plano de
 * configurações, pronto para ser enviado como JSON.
 */
function coletarDadosFormulario() {
    const dadosFormulario = new FormData(formulario);
    const configuracoes = {};

    for (const [chave, valor] of dadosFormulario.entries()) {
        configuracoes[chave] = valor;
    }

    return configuracoes;
}

/** Exibe uma mensagem de status (sucesso ou erro) abaixo do formulário. */
function exibirMensagem(texto, tipo) {
    elementoMensagem.textContent = texto;
    elementoMensagem.className = `mensagem-status ${tipo}`;
}

/** Envia as configurações atualizadas para o servidor. */
async function salvarConfiguracoes(evento) {
    evento.preventDefault();

    try {
        const configuracoes = coletarDadosFormulario();

        const resposta = await fetch("/api/config", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(configuracoes),
        });

        const dados = await resposta.json();

        if (!resposta.ok || dados.sucesso === false) {
            throw new Error(dados.erro || "Erro ao salvar configurações.");
        }

        exibirMensagem("Configurações salvas com sucesso!", "sucesso");
    } catch (erro) {
        exibirMensagem(`Erro: ${erro.message}`, "erro");
    }
}

/** Baixa o SIGS-Acesso.html com os dados do card (erros aparecem como aviso). */
function baixarArquivoAcesso(evento) {
    evento.preventDefault();
    const parametros = new URLSearchParams(new FormData(formularioArquivoAcesso));
    SIGS.ui.baixar(`/admin/arquivo-acesso?${parametros.toString()}`);
}

const PALAVRA_CONFIRMA_ENCERRAMENTO = "ENCERRAR";

/** Mostra o que vai acontecer, pede a palavra ENCERRAR e fecha o dia. */
async function encerrarExpediente() {
    try {
        const resumo = await SIGS.ui.api("/api/admin/expediente/resumo");
        const confirmacao = await SIGS.ui.pedirTexto({
            titulo: "Encerrar expediente",
            mensagem:
                `${resumo.em_atendimento} atendimento(s) em andamento serão finalizados, ` +
                `${resumo.aguardando} senha(s) aguardando serão canceladas e ` +
                `${resumo.empresas} empresa(s) ficarão com a emissão bloqueada. ` +
                "Mesas e guichês serão liberados. Esta ação não pode ser desfeita.",
            rotulo: `Digite ${PALAVRA_CONFIRMA_ENCERRAMENTO} para confirmar`,
            textoConfirmar: "Encerrar expediente",
            perigo: true,
            validar: (valor) =>
                valor.toUpperCase() === PALAVRA_CONFIRMA_ENCERRAMENTO ? null : `Digite ${PALAVRA_CONFIRMA_ENCERRAMENTO}.`,
        });
        if (confirmacao === null) {
            return;
        }
        const resultado = await SIGS.ui.api("/api/admin/encerrar-expediente", {
            method: "POST",
            body: JSON.stringify({ confirmar: confirmacao }),
        });
        SIGS.ui.avisar(resultado.mensagem, "sucesso");
        await SIGS.ui.recarregarTrecho("#area-expediente");
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    }
}

/** Começa um novo dia: libera a emissão de todas as empresas. */
async function abrirExpediente() {
    const confirmado = await SIGS.ui.confirmar({
        titulo: "Abrir expediente",
        mensagem: "A emissão de senhas volta a ficar liberada para todas as empresas. Deseja abrir o expediente?",
        textoConfirmar: "Abrir expediente",
    });
    if (!confirmado) {
        return;
    }
    try {
        const resultado = await SIGS.ui.api("/api/admin/abrir-expediente", { method: "POST" });
        SIGS.ui.avisar(resultado.mensagem, "sucesso");
        await SIGS.ui.recarregarTrecho("#area-expediente");
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    }
}

/** O card troca entre "Encerrar" e "Abrir" sem recarregar a página: escuta por delegação. */
const ACOES_DO_EXPEDIENTE = {
    "btn-encerrar-expediente": encerrarExpediente,
    "btn-abrir-expediente": abrirExpediente,
};

function aoClicarNoExpediente(evento) {
    const botao = evento.target.closest("button[id]");
    const acao = botao && ACOES_DO_EXPEDIENTE[botao.id];
    if (acao) {
        acao();
    }
}

function inicializar() {
    formulario.addEventListener("submit", salvarConfiguracoes);
    formularioArquivoAcesso.addEventListener("submit", baixarArquivoAcesso);
    document.querySelector("main").addEventListener("click", aoClicarNoExpediente);
}

document.addEventListener("DOMContentLoaded", inicializar);
