/**
 * empresas.js
 * ===========
 * Tela de administração das empresas do feirão (/admin/empresas):
 * cadastro, renomear, ativar/desativar, logo e cor, chave de acesso,
 * contador de senhas e reativação da emissão.
 *
 * As confirmações usam as janelas do próprio SIGS (SIGS.ui) e, depois de
 * cada ação, só a tabela é atualizada (sem recarregar a página). Os
 * botões da tabela usam um único "ouvinte" no <tbody> (delegação), então
 * continuam funcionando depois que as linhas são redesenhadas.
 */

"use strict";

const formularioNovaEmpresa = document.getElementById("form-nova-empresa");
const mensagemNovaEmpresa = document.getElementById("nova-empresa-mensagem");
const campoBuscaEmpresas = document.getElementById("busca-empresas");
const corpoTabelaEmpresas = document.getElementById("empresas-corpo");

/** Redesenha a tabela com os dados atuais do servidor, mantendo a busca digitada. */
async function atualizarTabela() {
    await SIGS.ui.recarregarTrecho("#empresas-corpo");
    filtrarTabelaEmpresas();
}

/** Executa uma ação da tabela: chama a API, avisa o resultado e atualiza a tabela. */
async function executarAcao(url, mensagemSucesso, corpo = null) {
    try {
        const dados = await SIGS.ui.api(url, {
            method: "POST",
            body: corpo ? JSON.stringify(corpo) : undefined,
        });
        SIGS.ui.avisar(mensagemSucesso, "sucesso");
        await atualizarTabela();
        return dados;
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
        return null;
    }
}

async function criarEmpresa(evento) {
    evento.preventDefault();
    const botaoEnviar = formularioNovaEmpresa.querySelector('button[type="submit"]');
    if (botaoEnviar.disabled) {
        return;
    }
    const campoNome = document.getElementById("nova-empresa-nome");
    const textoOriginalBotao = botaoEnviar.textContent;
    botaoEnviar.disabled = true;
    botaoEnviar.textContent = "Cadastrando...";
    mensagemNovaEmpresa.textContent = "";
    mensagemNovaEmpresa.className = "mensagem-status";

    try {
        await SIGS.ui.api("/api/admin/empresas", {
            method: "POST",
            body: JSON.stringify({ nome: campoNome.value.trim() }),
        });
        SIGS.ui.avisar(`Empresa "${campoNome.value.trim()}" cadastrada.`, "sucesso");
        formularioNovaEmpresa.reset();
        await atualizarTabela();
    } catch (erro) {
        mensagemNovaEmpresa.textContent = `Erro: ${erro.message}`;
        mensagemNovaEmpresa.className = "mensagem-status erro";
    } finally {
        botaoEnviar.disabled = false;
        botaoEnviar.textContent = textoOriginalBotao;
    }
}

async function renomearEmpresa(empresaId, nomeAtual) {
    const novoNome = await SIGS.ui.pedirTexto({
        titulo: "Renomear empresa",
        rotulo: "Novo nome",
        valorInicial: nomeAtual,
    });
    if (novoNome && novoNome !== nomeAtual) {
        await executarAcao(`/api/admin/empresas/${empresaId}/renomear`, "Empresa renomeada.", { nome: novoNome });
    }
}

async function reiniciarContadorEmpresa(empresaId, nomeEmpresa) {
    const confirmado = await SIGS.ui.confirmar({
        titulo: "Reiniciar contador",
        mensagem: `A próxima senha de "${nomeEmpresa}" voltará a ser 001. As senhas já emitidas não são apagadas.`,
        textoConfirmar: "Reiniciar",
    });
    if (confirmado) {
        await executarAcao(`/api/admin/empresas/${empresaId}/reiniciar-contador`, "Contador reiniciado.");
    }
}

async function reativarEmissaoEmpresa(empresaId, nomeEmpresa) {
    const confirmado = await SIGS.ui.confirmar({
        titulo: "Reativar emissão de senhas",
        mensagem: `O Emissor volta a poder emitir senhas para "${nomeEmpresa}".`,
        textoConfirmar: "Reativar",
    });
    if (confirmado) {
        await executarAcao(`/api/admin/empresas/${empresaId}/reativar-emissao`, "Emissão de senhas reativada.");
    }
}

async function regenerarChaveEmpresa(empresaId, nomeEmpresa) {
    const confirmado = await SIGS.ui.confirmar({
        titulo: "Gerar nova chave de acesso",
        mensagem: `A chave atual de "${nomeEmpresa}" deixa de funcionar na hora. Quem ainda não entrou vai precisar da chave nova.`,
        textoConfirmar: "Gerar nova chave",
        perigo: true,
    });
    if (confirmado) {
        await executarAcao(`/api/admin/empresas/${empresaId}/regenerar-chave`, "Nova chave de acesso gerada.");
    }
}

async function alternarStatusEmpresa(empresaId, nomeEmpresa, ativaAtual) {
    const acao = ativaAtual ? "Desativar" : "Ativar";
    const confirmado = await SIGS.ui.confirmar({
        titulo: `${acao} empresa`,
        mensagem: ativaAtual
            ? `"${nomeEmpresa}" deixa de aparecer para emissão de senhas. O histórico continua nos relatórios.`
            : `"${nomeEmpresa}" volta a aparecer para emissão de senhas.`,
        textoConfirmar: acao,
        perigo: ativaAtual,
    });
    if (confirmado) {
        await executarAcao(`/api/admin/empresas/${empresaId}/status`, `Empresa ${ativaAtual ? "desativada" : "ativada"}.`, {
            ativa: !ativaAtual,
        });
    }
}

async function copiarChaveEmpresa(empresaId) {
    const chave = document.getElementById(`chave-empresa-${empresaId}`).textContent.trim();
    try {
        await navigator.clipboard.writeText(chave);
        SIGS.ui.avisar("Chave copiada.", "sucesso");
    } catch (erro) {
        SIGS.ui.avisar(`Não foi possível copiar automaticamente. Chave: ${chave}`, "erro");
    }
}

/** Envia o logo escolhido; o servidor devolve o caminho e a cor tirada da imagem. */
async function enviarLogoEmpresa(input) {
    const arquivo = input.files && input.files[0];
    if (!arquivo) {
        return;
    }
    const formulario = new FormData();
    formulario.append("logo", arquivo);
    try {
        await SIGS.ui.api(`/api/admin/empresas/${input.dataset.empresaId}/logo`, { method: "POST", body: formulario });
        SIGS.ui.avisar("Logo atualizado.", "sucesso");
        await atualizarTabela();
    } catch (erro) {
        SIGS.ui.avisar(`Erro ao enviar o logo: ${erro.message}`, "erro");
        input.value = "";
    }
}

async function alterarCorEmpresa(empresaId, cor) {
    try {
        await SIGS.ui.api(`/api/admin/empresas/${empresaId}/cor`, { method: "POST", body: JSON.stringify({ cor }) });
        SIGS.ui.avisar("Cor atualizada.", "sucesso");
    } catch (erro) {
        SIGS.ui.avisar(`Erro ao atualizar a cor: ${erro.message}`, "erro");
    }
}

/** Mostra só as linhas cujo nome contém o texto digitado na busca. */
function filtrarTabelaEmpresas() {
    const termo = campoBuscaEmpresas ? campoBuscaEmpresas.value.trim().toLowerCase() : "";
    corpoTabelaEmpresas.querySelectorAll("tr[data-empresa-id]").forEach((linha) => {
        const nome = linha.querySelector(".celula-nome-empresa")?.textContent.toLowerCase() || "";
        linha.style.display = !termo || nome.includes(termo) ? "" : "none";
    });
}

/** Um único ouvinte de cliques para todos os botões da tabela. */
function aoClicarNaTabela(evento) {
    const botao = evento.target.closest("button");
    if (!botao) {
        return;
    }
    const { empresaId, empresaNome } = botao.dataset;
    if (botao.classList.contains("btn-renomear-empresa")) {
        renomearEmpresa(empresaId, empresaNome);
    } else if (botao.classList.contains("btn-reiniciar-contador-empresa")) {
        reiniciarContadorEmpresa(empresaId, empresaNome);
    } else if (botao.classList.contains("btn-reativar-emissao-empresa")) {
        reativarEmissaoEmpresa(empresaId, empresaNome);
    } else if (botao.classList.contains("btn-copiar-chave-empresa")) {
        copiarChaveEmpresa(empresaId);
    } else if (botao.classList.contains("btn-regenerar-chave-empresa")) {
        regenerarChaveEmpresa(empresaId, empresaNome);
    } else if (botao.classList.contains("btn-toggle-status-empresa")) {
        alternarStatusEmpresa(empresaId, empresaNome, botao.dataset.ativa === "true");
    } else if (botao.classList.contains("btn-upload-logo")) {
        document.getElementById(botao.dataset.target).click();
    }
}

function aoAlterarNaTabela(evento) {
    const campo = evento.target;
    if (campo.classList.contains("input-logo-empresa")) {
        enviarLogoEmpresa(campo);
    } else if (campo.classList.contains("input-cor-empresa")) {
        alterarCorEmpresa(campo.dataset.empresaId, campo.value);
    }
}

function inicializar() {
    if (formularioNovaEmpresa) {
        formularioNovaEmpresa.addEventListener("submit", criarEmpresa);
    }
    if (campoBuscaEmpresas) {
        campoBuscaEmpresas.addEventListener("input", filtrarTabelaEmpresas);
    }
    corpoTabelaEmpresas.addEventListener("click", aoClicarNaTabela);
    corpoTabelaEmpresas.addEventListener("change", aoAlterarNaTabela);
}

document.addEventListener("DOMContentLoaded", inicializar);
