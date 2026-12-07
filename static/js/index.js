/**
 * index.js
 * ========
 * Lógica da tela principal do SIGS: emissão de senhas, chamada da
 * próxima senha (FIFO), repetição de chamada, bloqueio da emissão pelo
 * recrutador, teste de bip, reinício do contador e atualização
 * automática da fila de espera. Confirmações e avisos usam as janelas do
 * próprio SIGS (static/js/ui.js); os links de navegação ficam no HTML.
 *
 * Todo o código roda em modo estrito e é organizado em funções
 * pequenas e nomeadas, sem qualquer JavaScript inline no HTML.
 */

"use strict";

// -----------------------------------------------------------------------
// Referências de elementos DOM
// -----------------------------------------------------------------------

const elementoSenhaDestaque = document.getElementById("senha-atual-destaque");
const elementoSenhaInfo = document.getElementById("senha-atual-info");
const elementoFilaCorpo = document.getElementById("fila-corpo");
const elementoFilaTotal = document.getElementById("fila-total");
const elementoFilaBusca = document.getElementById("busca-fila");
const elementoFilaPaginaInfo = document.getElementById("fila-pagina-info");
const elementoFilaBotaoAnterior = document.getElementById("btn-fila-anterior");
const elementoFilaBotaoProxima = document.getElementById("btn-fila-proxima");
const elementoTotalEmitidasHoje = document.getElementById("total-emitidas-hoje");
const elementoUltimasPorEmpresaCorpo = document.getElementById("ultimas-por-empresa-corpo");
const elementoFilaSelecionarTodas = document.getElementById("fila-selecionar-todas");
const elementoBtnChamarSelecionadas = document.getElementById("btn-chamar-selecionadas");
const elementoBtnLimparSelecao = document.getElementById("btn-limpar-selecao");
const elementoFilaSelecionadasTotal = document.getElementById("fila-selecionadas-total");
const elementoModalImpressao = document.getElementById("modal-impressao");
const elementoModalEmpresaSelect = document.getElementById("modal-empresa-select");
const elementoModalEmpresaAviso = document.getElementById("modal-empresa-aviso");
const elementoModalImpressoraSelect = document.getElementById("modal-impressora-select");
const elementoModalImpressoraAviso = document.getElementById("modal-impressora-aviso");
const elementoModalNomePessoa = document.getElementById("modal-nome-pessoa");
const janelaBloqueio = document.getElementById("janela-bloqueio");
const formularioBloqueio = document.getElementById("form-bloqueio");

const TEMPO_ATUALIZACAO_MS = (window.SIGS_CONFIG && window.SIGS_CONFIG.tempoAtualizacaoMs) || 2000;

// Estado da busca/paginação da Fila de Espera (ver atualizarFila) — fica
// fora de qualquer função para sobreviver entre as atualizações
// automáticas (SIGS.ui.polling), senão a página do usuário
// voltaria para a 1 a cada atualização.
let filaBuscaAtual = "";
let filaPaginaAtual = 1;
let filaTimeoutBusca = null;

// Atualização automática da fila (ver SIGS.ui.polling): só redesenha quando
// algo mudou, pausa com a aba oculta e espera mais quando a rede falha.
let atualizacaoFila = null;

// Ids das senhas marcadas para "Chamar Selecionadas" (só usado pelo
// perfil Recrutador — ver templates/index.html). Escopo por PÁGINA da
// fila, de propósito: é limpo sempre que a busca ou a página mudam (ver
// aoDigitarBuscaFila/irParaPaginaAnteriorFila/irParaProximaPaginaFila),
// evitando manter selecionado o id de uma senha que nem está mais
// visível — e também depois que a chamada em conjunto é confirmada com
// sucesso (ver chamarSelecionadas), já que essas senhas saem da fila.
let filaSelecionadas = new Set();

// -----------------------------------------------------------------------
// Utilitários de interface
// -----------------------------------------------------------------------

/**
 * Vincula um evento de clique a um elemento apenas se ele existir na
 * página. Necessário porque os botões restritos a administradores (ex.:
 * Configurações, Relatórios, Reiniciar Contador) não são renderizados no
 * HTML para usuários com perfil "atendente" (ver index.html).
 */
function vincularClique(idElemento, manipulador) {
    const elemento = document.getElementById(idElemento);
    if (elemento) {
        elemento.addEventListener("click", manipulador);
    }
}

// -----------------------------------------------------------------------
// Ações dos botões principais
// -----------------------------------------------------------------------

/**
 * Emite uma nova senha e atualiza a fila em seguida. Guichê e atendente
 * são resolvidos no servidor a partir da sessão de login (ver
 * app.py:api_emitir) — não são mais informados manualmente aqui.
 *
 * @param {string} empresaId - Id da empresa selecionada (obrigatório —
 *   o servidor rejeita a emissão se este campo estiver ausente/inválido).
 * @param {string} nomeImpressora - Impressora local escolhida na janela
 *   de emissão (ver abrirModalImpressao), sempre uma das listadas ao
 *   vivo via /api/impressoras nesta máquina.
 * @param {string} nomePessoa - "Primeiro Nome" OPCIONAL digitado na
 *   janela de emissão; pode vir vazio, o servidor simplesmente não
 *   imprime a linha "Nome:" nesse caso.
 */
async function emitirSenha(empresaId = "", nomeImpressora = "", nomePessoa = "") {
    try {
        const dados = await SIGS.ui.api("/api/emitir", {
            method: "POST",
            body: JSON.stringify({
                empresa_id: empresaId,
                impressora: nomeImpressora,
                nome_pessoa: nomePessoa,
            }),
        });

        const numero = String(dados.senha.numero).padStart(3, "0");
        SIGS.ui.avisar(`Senha ${numero} emitida e enviada para impressão.`, "sucesso");

        if (dados.aviso_impressao) {
            SIGS.ui.avisar(`Aviso de impressão: ${dados.aviso_impressao}`, "erro");
        }

        await atualizarFila();
    } catch (erro) {
        SIGS.ui.avisar(`Erro ao emitir senha: ${erro.message}`, "erro");
    }
}

/**
 * Abre a janela (modal) de escolha de empresa/impressora, exibida sempre
 * que o usuário clica em "Emitir Senha". Busca a lista de empresas
 * ATIVAS via /api/empresas e a lista de impressoras instaladas NESTA
 * máquina via /api/impressoras (ambas obrigatórias), populando os
 * respectivos seletores.
 */
async function abrirModalImpressao() {
    if (!elementoModalImpressao) {
        // Segurança: se o modal não existir no HTML (perfil sem permissão
        // de emissão), não há como escolher a empresa — não emite.
        return;
    }

    // Limpa o "Primeiro Nome" de uma abertura anterior do modal — sem
    // isso, o nome da última pessoa emitida ficaria sugerido (e fácil de
    // esquecer de trocar) na próxima emissão.
    if (elementoModalNomePessoa) {
        elementoModalNomePessoa.value = "";
    }

    await Promise.all([carregarEmpresasNoModal(), carregarImpressorasNoModal()]);

    elementoModalImpressao.classList.remove("modal-oculto");
}

/**
 * Busca as impressoras instaladas NESTA máquina via /api/impressoras
 * (win32print.EnumPrinters no servidor — nunca um nome digitado à mão,
 * evitando o erro clássico de "StartDoc failed" por um nome configurado
 * que não bate exatamente com o nome real da impressora no Windows) e
 * popula o seletor de impressora do modal de emissão.
 *
 * Se a impressora configurada em Configurações (``window.SIGS_CONFIG.
 * impressoraPadrao``) estiver entre as listadas, ela já vem
 * pré-selecionada — o Emissor só precisa confirmar. A seleção é
 * obrigatória: se não houver nenhuma impressora instalada, exibe um
 * aviso e desabilita o seletor.
 */
async function carregarImpressorasNoModal() {
    if (!elementoModalImpressoraSelect) {
        return;
    }

    elementoModalImpressoraSelect.innerHTML = '<option value="" disabled selected>Selecione a impressora...</option>';
    elementoModalImpressoraAviso.textContent = "";

    try {
        const dados = await SIGS.ui.api("/api/impressoras");
        const impressoras = dados.impressoras || [];
        const impressoraPadrao = (window.SIGS_CONFIG && window.SIGS_CONFIG.impressoraPadrao) || "";

        impressoras.forEach((nomeImpressora) => {
            const opcao = document.createElement("option");
            opcao.value = nomeImpressora;
            opcao.textContent = nomeImpressora;
            if (nomeImpressora === impressoraPadrao) {
                opcao.selected = true;
            }
            elementoModalImpressoraSelect.appendChild(opcao);
        });

        if (impressoras.length === 0) {
            elementoModalImpressoraAviso.textContent =
                "Nenhuma impressora encontrada nesta máquina. Verifique se há uma impressora instalada no Windows.";
            elementoModalImpressoraSelect.disabled = true;
        } else {
            elementoModalImpressoraSelect.disabled = false;
        }
    } catch (erro) {
        elementoModalImpressoraAviso.textContent = `Não foi possível listar as impressoras: ${erro.message}`;
        elementoModalImpressoraSelect.disabled = true;
    }
}

/**
 * Busca as empresas ATIVAS via /api/empresas e popula o seletor de
 * empresa do modal de emissão. Se não houver nenhuma empresa cadastrada
 * (ou todas estiverem inativas), exibe um aviso orientando a procurar um
 * administrador, já que a seleção de empresa é obrigatória para emitir.
 */
async function carregarEmpresasNoModal() {
    if (!elementoModalEmpresaSelect) {
        return;
    }

    elementoModalEmpresaSelect.innerHTML = '<option value="" disabled selected>Selecione a empresa...</option>';
    elementoModalEmpresaAviso.textContent = "";

    try {
        const dados = await SIGS.ui.api("/api/empresas");
        const empresas = dados.empresas || [];
        if (dados.expediente_encerrado) {
            elementoModalEmpresaAviso.textContent =
                "Expediente encerrado pelo administrador. Não é possível emitir senhas agora.";
            elementoModalEmpresaSelect.disabled = true;
            atualizarEstadoEmissao();
            return;
        }

        empresas.forEach((empresa) => {
            const opcao = document.createElement("option");
            opcao.value = empresa.id;
            opcao.textContent = empresa.nome;
            elementoModalEmpresaSelect.appendChild(opcao);
        });

        if (empresas.length === 0) {
            elementoModalEmpresaAviso.textContent =
                "Nenhuma empresa cadastrada. Peça a um administrador para cadastrar em Administração > Empresas.";
            elementoModalEmpresaSelect.disabled = true;
        } else {
            elementoModalEmpresaSelect.disabled = false;
        }
    } catch (erro) {
        elementoModalEmpresaAviso.textContent = `Não foi possível carregar as empresas: ${erro.message}`;
        elementoModalEmpresaSelect.disabled = true;
    }
}

/** Fecha a janela de escolha de impressora sem emitir nenhuma senha. */
function fecharModalImpressao() {
    if (elementoModalImpressao) {
        elementoModalImpressao.classList.add("modal-oculto");
    }
}

/**
 * Confirma a empresa e a impressora escolhidas na janela e emite a
 * senha, junto com o "Primeiro Nome" (opcional). Empresa e impressora
 * são obrigatórias: se alguma não estiver selecionada, a janela
 * permanece aberta e um aviso é exibido, sem chamar a API.
 */
async function confirmarImpressaoEEmitir() {
    const empresaId = elementoModalEmpresaSelect ? elementoModalEmpresaSelect.value : "";
    const nomeImpressora = elementoModalImpressoraSelect ? elementoModalImpressoraSelect.value : "";
    const nomePessoa = elementoModalNomePessoa ? elementoModalNomePessoa.value.trim() : "";

    if (!empresaId) {
        elementoModalEmpresaAviso.textContent = "Selecione a empresa antes de emitir a senha.";
        return;
    }

    if (!nomeImpressora) {
        elementoModalImpressoraAviso.textContent = "Selecione a impressora antes de emitir a senha.";
        return;
    }

    fecharModalImpressao();
    await emitirSenha(empresaId, nomeImpressora, nomePessoa);
}

/**
 * Chama a próxima senha da fila, respeitando a ordem FIFO. O guichê e o
 * atendente são sempre os da sessão logada no momento (o servidor rejeita
 * qualquer tentativa de sobrescrever esses dados pelo cliente).
 */
async function chamarProximaSenha() {
    try {
        const dados = await SIGS.ui.api("/api/chamar", { method: "POST", body: JSON.stringify({}) });

        atualizarDestaqueSenha(dados.chamada);
        SIGS.ui.avisar(`Senha ${String(dados.chamada.numero).padStart(3, "0")} chamada.`, "sucesso");
        await atualizarFila();
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    }
}

/** Repete a última chamada realizada (nova animação/bip no painel). */
async function repetirChamada() {
    try {
        const dados = await SIGS.ui.api("/api/repetir", { method: "POST" });
        atualizarDestaqueSenha(dados.chamada);
        SIGS.ui.avisar(`Chamada da senha ${String(dados.chamada.numero).padStart(3, "0")} repetida.`, "sucesso");
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    }
}

/**
 * Finaliza o atendimento em andamento no guichê do usuário logado e já
 * chama automaticamente a próxima senha da fila. Se não houver mais
 * senhas aguardando, exibe um aviso informativo (não um erro) pedindo
 * para aguardar a emissão de uma nova senha.
 */
async function finalizarAtendimento() {
    try {
        const dados = await SIGS.ui.api("/api/finalizar-atendimento", { method: "POST", body: JSON.stringify({}) });

        if (dados.senha_finalizada) {
            SIGS.ui.avisar(
                `Senha ${String(dados.senha_finalizada.numero).padStart(3, "0")} finalizada.`,
                "sucesso"
            );
        }

        if (dados.chamada) {
            atualizarDestaqueSenha(dados.chamada);
            SIGS.ui.avisar(
                `Chamando a próxima: senha ${String(dados.chamada.numero).padStart(3, "0")}.`,
                "sucesso"
            );
        } else {
            // Fila vazia: não é um erro, apenas uma situação de espera.
            elementoSenhaDestaque.textContent = "--";
            elementoSenhaInfo.textContent = "Aguardando nova senha ser emitida.";
            SIGS.ui.avisar(dados.aviso || "Aguardando nova senha ser emitida.", "info");
        }

        await atualizarFila();
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    }
}

/**
 * Abre a janela "Bloquear emissão de senhas" (templates/index.html): o
 * recrutador escolhe o motivo (almoço, lanche ou fim do expediente). O
 * bloqueio só impede NOVAS senhas — quem já está na fila continua sendo
 * chamado. "Fim do expediente" mostra avisos e exige marcar "Li os avisos".
 * O envio acontece em enviarBloqueio, ao confirmar a janela.
 */
function bloquearEmissao() {
    formularioBloqueio.reset();
    document.getElementById("bloqueio-total-fila").textContent = elementoFilaTotal ? elementoFilaTotal.textContent : "0";
    atualizarJanelaBloqueio();
    janelaBloqueio.showModal();
}

function motivoBloqueioEscolhido() {
    const marcado = formularioBloqueio.querySelector('input[name="motivo"]:checked');
    return marcado ? marcado.value : "";
}

/** Mostra o aviso do motivo escolhido e libera o botão só quando pode bloquear. */
function atualizarJanelaBloqueio() {
    const motivo = motivoBloqueioEscolhido();
    const ehFimExpediente = motivo === "fim_expediente";
    document.getElementById("aviso-bloqueio-pausa").hidden = !motivo || ehFimExpediente;
    document.getElementById("aviso-bloqueio-fim").hidden = !ehFimExpediente;
    const ciente = document.getElementById("bloqueio-ciente").checked;
    document.getElementById("btn-bloqueio-confirmar").disabled = !motivo || (ehFimExpediente && !ciente);
}

async function enviarBloqueio(evento) {
    evento.preventDefault();
    const motivo = motivoBloqueioEscolhido();
    janelaBloqueio.close();
    try {
        const dados = await SIGS.ui.api("/api/bloquear-emissao", { method: "POST", body: JSON.stringify({ motivo }) });
        SIGS.ui.avisar(dados.mensagem || "Emissão de senhas bloqueada.", "sucesso");
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    } finally {
        await atualizarEstadoEmissao();
    }
}

/**
 * Reativa a emissão de senhas da empresa do recrutador logado (ver
 * app.py:api_reativar_emissao) — autoatendimento, sem precisar de um
 * administrador.
 */
async function reativarEmissao() {
    try {
        const dados = await SIGS.ui.api("/api/reativar-emissao", { method: "POST" });
        SIGS.ui.avisar(dados.mensagem || "Emissão de senhas reativada.", "sucesso");
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    } finally {
        await atualizarEstadoEmissao();
    }
}

/**
 * Depois de bloquear/reativar a emissão, redesenha o aviso de bloqueio e
 * os botões de ação com o estado vindo do servidor (sem recarregar a página).
 */
async function atualizarEstadoEmissao() {
    try {
        await Promise.all(
            ["#card-recrutador", "#card-identificacao", "#grade-acoes"].map((seletor) => SIGS.ui.recarregarTrecho(seletor))
        );
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    }
}

/** Reinicia o contador de numeração de senhas, mediante confirmação. */
async function reiniciarContador() {
    const confirmado = await SIGS.ui.confirmar({
        titulo: "Reiniciar contador",
        mensagem: "A próxima senha emitida voltará a ser 001. As senhas já emitidas não são apagadas.",
        textoConfirmar: "Reiniciar",
    });
    if (!confirmado) {
        return;
    }

    try {
        await SIGS.ui.api("/api/reiniciar", { method: "POST" });
        SIGS.ui.avisar("Contador de senhas reiniciado.", "sucesso");
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    }
}

/** Atualiza o destaque visual da última senha chamada na tela principal. */
function atualizarDestaqueSenha(chamada) {
    if (!chamada) {
        return;
    }
    // Quando "Chamar Selecionadas" chama várias senhas de uma vez,
    // ``chamada.senhas`` traz todos os eventos do mesmo lote (ver
    // database.chamar_varias/obter_chamada_atual) — exibe a sequência
    // inteira aqui também, e não só a primeira senha chamada.
    const numeros = chamada.senhas && chamada.senhas.length > 0
        ? chamada.senhas.map((senha) => String(senha.numero).padStart(3, "0")).join(", ")
        : String(chamada.numero).padStart(3, "0");
    elementoSenhaDestaque.textContent = numeros;
    // Para o atendente (fila GERAL, com senhas de várias empresas
    // misturadas), mostrar a empresa aqui é essencial — sem isso não há
    // como saber para qual empresa é a senha que acabou de ser chamada.
    // Para o recrutador (fila já restrita à própria empresa), o dado é
    // redundante mas inofensivo.
    const empresaTexto = chamada.empresa ? ` — ${chamada.empresa}` : "";
    elementoSenhaInfo.textContent = `${chamada.guiche} — ${chamada.usuario}${empresaTexto} (${chamada.data_hora})`;
}

/**
 * Busca a chamada atual já ao abrir a tela (mesmo endpoint usado pelo
 * painel público correspondente — ver window.SIGS_CONFIG.statusUrl,
 * calculado no servidor em index.html) e popula a caixa "Última Senha
 * Chamada" imediatamente, ANTES de qualquer clique em Chamar/Repetir/
 * Finalizar nesta aba.
 *
 * Sem isso, a caixa ficava com o texto estático "Nenhuma chamada
 * realizada." (definido no HTML) mesmo quando já existia uma chamada em
 * andamento — por exemplo, logo depois de um F5 na página, ou ao logar
 * novamente após a sessão expirar — só voltando a refletir a realidade
 * depois da primeira ação manual. "Repetir Chamada" sempre funcionou
 * corretamente (ver repetirChamada), mas o estado inicial da tela não
 * refletia a última chamada já existente.
 */
async function carregarChamadaAtualInicial() {
    const url = window.SIGS_CONFIG && window.SIGS_CONFIG.statusUrl;
    if (!url || !elementoSenhaDestaque) {
        return;
    }

    try {
        const dados = await SIGS.ui.api(url);
        atualizarDestaqueSenha(dados.chamada_atual);
    } catch (erro) {
        // Falha aqui não é crítica (a caixa simplesmente permanece com o
        // texto padrão) — não interrompe o carregamento do resto da tela.
        console.error("Não foi possível carregar a chamada atual:", erro);
    }
}

// -----------------------------------------------------------------------
// Fila de espera
// -----------------------------------------------------------------------

/** Busca a fila de espera respeitando a busca e a página atuais. */
async function buscarFila(sinal) {
    const parametros = new URLSearchParams();
    if (filaBuscaAtual) {
        parametros.set("busca", filaBuscaAtual);
    }
    parametros.set("pagina", String(filaPaginaAtual));
    return SIGS.ui.api(`/api/fila?${parametros.toString()}`, { signal: sinal });
}

// Estado do expediente na última resposta da fila (null = ainda não sabe).
let expedienteEncerradoAnterior = null;

function aoReceberFila(dados) {
    // O servidor pode ter corrigido a página (ex.: a busca reduziu o total
    // de páginas) — mantém o estado local igual ao que foi devolvido.
    filaPaginaAtual = dados.pagina_atual || 1;
    renderizarFila(dados);

    // O administrador encerrou ou abriu o expediente: troca os botões
    // ("Emitir"/"Reativar" indisponíveis) e os avisos sem recarregar a página.
    if (expedienteEncerradoAnterior !== null && expedienteEncerradoAnterior !== dados.expediente_encerrado) {
        atualizarEstadoEmissao();
    }
    expedienteEncerradoAnterior = dados.expediente_encerrado;
}

/** Atualiza a fila agora (depois de uma ação do usuário: chamar, buscar, mudar de página...). */
function atualizarFila() {
    return atualizacaoFila.agora();
}

/** Renderiza a tabela HTML da fila de espera e os controles de paginação. */
function renderizarFila(dados) {
    const fila = dados.fila || [];
    elementoFilaTotal.textContent = dados.total_aguardando || 0;

    // Total de HOJE em qualquer status — inclui as senhas das opções
    // fixas "Criar Currículos"/"Imprimir Currículos", que nascem já
    // finalizadas e por isso nunca aparecem em "total_aguardando" acima
    // nem no Painel Geral (ver database.contar_emitidas_hoje).
    if (elementoTotalEmitidasHoje) {
        elementoTotalEmitidasHoje.textContent = dados.total_emitidas_hoje ?? 0;
    }

    renderizarUltimasPorEmpresa(dados.ultimas_por_empresa);

    if (elementoFilaPaginaInfo) {
        const totalPaginas = dados.total_paginas || 1;
        const paginaAtual = dados.pagina_atual || 1;
        const totalFiltrado = dados.total_filtrado ?? dados.total_aguardando ?? 0;
        elementoFilaPaginaInfo.textContent = `Página ${paginaAtual} de ${totalPaginas} (${totalFiltrado} resultado${totalFiltrado === 1 ? "" : "s"})`;
        if (elementoFilaBotaoAnterior) {
            elementoFilaBotaoAnterior.disabled = paginaAtual <= 1;
        }
        if (elementoFilaBotaoProxima) {
            elementoFilaBotaoProxima.disabled = paginaAtual >= totalPaginas;
        }
    }

    const podeChamarVarias = window.SIGS_CONFIG && window.SIGS_CONFIG.perfilUsuario === "recrutador";
    const colunasTabela = podeChamarVarias ? 6 : 5;

    if (!fila || fila.length === 0) {
        const mensagem = filaBuscaAtual ? "Nenhuma senha encontrada para esta busca." : "Nenhuma senha aguardando.";
        elementoFilaCorpo.innerHTML = `<tr><td colspan="${colunasTabela}">${mensagem}</td></tr>`;
        if (podeChamarVarias) {
            // A fila ficou vazia (ou sem resultados de busca) — nenhuma
            // linha para marcar, então a seleção não faz mais sentido.
            filaSelecionadas.clear();
            atualizarBarraSelecaoFila();
        }
        return;
    }

    elementoFilaCorpo.innerHTML = "";

    // Remove da seleção qualquer id que não esteja mais nesta página (ex.:
    // outra pessoa já chamou a senha entre um polling e outro) — mantém a
    // contagem da barra de seleção sempre correspondente ao que está
    // realmente marcado na tela.
    if (podeChamarVarias) {
        const idsNaPagina = new Set(fila.map((senha) => senha.id));
        filaSelecionadas.forEach((id) => {
            if (!idsNaPagina.has(id)) {
                filaSelecionadas.delete(id);
            }
        });
    }

    fila.forEach((senha) => {
        const linha = document.createElement("tr");

        if (podeChamarVarias) {
            const celulaSelecao = document.createElement("td");
            celulaSelecao.className = "coluna-checkbox";
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.checked = filaSelecionadas.has(senha.id);
            checkbox.addEventListener("change", () => {
                if (checkbox.checked) {
                    filaSelecionadas.add(senha.id);
                } else {
                    filaSelecionadas.delete(senha.id);
                }
                atualizarBarraSelecaoFila();
            });
            celulaSelecao.appendChild(checkbox);
            linha.appendChild(celulaSelecao);
        }

        const celulaNumero = document.createElement("td");
        celulaNumero.textContent = String(senha.numero).padStart(3, "0");

        const celulaNome = document.createElement("td");
        celulaNome.textContent = senha.nome_pessoa || "—";

        const celulaEmpresa = document.createElement("td");
        celulaEmpresa.textContent = senha.empresa || "—";

        const celulaData = document.createElement("td");
        celulaData.textContent = senha.data_hora;

        const celulaAcoes = document.createElement("td");

        // "Reimprimir" só para o perfil Emissor (ver window.SIGS_CONFIG,
        // definido em index.html). A Fila de Espera só lista senhas com
        // status 'Emitida' (ver database.listar_fila_atual) — uma senha
        // já chamada, finalizada ou cancelada simplesmente some desta
        // lista, então toda linha aqui já é elegível para reimpressão; a
        // validação de status é repetida no servidor mesmo assim, para
        // cobrir o caso de a lista estar desatualizada no instante do
        // clique (ver app.py:api_reimprimir).
        if (window.SIGS_CONFIG && window.SIGS_CONFIG.perfilUsuario === "emissor") {
            const botaoReimprimir = document.createElement("button");
            botaoReimprimir.className = "botao botao-secundario botao-acao-pequeno";
            botaoReimprimir.textContent = "Reimprimir";
            botaoReimprimir.addEventListener("click", () => reimprimirSenha(senha.id, senha.numero));
            celulaAcoes.appendChild(botaoReimprimir);
        }

        const botaoCancelar = document.createElement("button");
        botaoCancelar.className = "botao botao-alerta botao-acao-pequeno";
        botaoCancelar.textContent = "Cancelar";
        botaoCancelar.addEventListener("click", () => cancelarSenha(senha.id));

        celulaAcoes.appendChild(botaoCancelar);

        linha.appendChild(celulaNumero);
        linha.appendChild(celulaNome);
        linha.appendChild(celulaEmpresa);
        linha.appendChild(celulaData);
        linha.appendChild(celulaAcoes);

        elementoFilaCorpo.appendChild(linha);
    });

    if (podeChamarVarias) {
        atualizarBarraSelecaoFila();
        if (elementoFilaSelecionarTodas) {
            elementoFilaSelecionarTodas.checked = fila.length > 0 && fila.every((senha) => filaSelecionadas.has(senha.id));
        }
    }
}

/**
 * Atualiza o contador e o estado (habilitado/desabilitado) dos botões da
 * barra de seleção da Fila de Espera, conforme a quantidade de senhas
 * atualmente marcadas em ``filaSelecionadas``.
 */
function atualizarBarraSelecaoFila() {
    if (elementoFilaSelecionadasTotal) {
        elementoFilaSelecionadasTotal.textContent = filaSelecionadas.size;
    }
    if (elementoBtnChamarSelecionadas) {
        elementoBtnChamarSelecionadas.disabled = filaSelecionadas.size === 0;
    }
    if (elementoBtnLimparSelecao) {
        elementoBtnLimparSelecao.disabled = filaSelecionadas.size === 0;
    }
}

/** Marca/desmarca todas as senhas da página atual da Fila de Espera. */
function alternarSelecaoTodasFila() {
    const marcarTodas = elementoFilaSelecionarTodas.checked;
    const checkboxes = elementoFilaCorpo.querySelectorAll("input[type=checkbox]");
    checkboxes.forEach((checkbox, indice) => {
        checkbox.checked = marcarTodas;
        checkbox.dispatchEvent(new Event("change"));
    });
    // Fallback caso a fila esteja vazia (nenhum checkbox para disparar o
    // evento acima) — garante que a barra reflita "0" corretamente.
    if (checkboxes.length === 0) {
        atualizarBarraSelecaoFila();
    }
}

/** Limpa toda a seleção atual da Fila de Espera (botão "Limpar seleção"). */
function limparSelecaoFila() {
    filaSelecionadas.clear();
    if (elementoFilaSelecionarTodas) {
        elementoFilaSelecionarTodas.checked = false;
    }
    elementoFilaCorpo.querySelectorAll("input[type=checkbox]").forEach((checkbox) => {
        checkbox.checked = false;
    });
    atualizarBarraSelecaoFila();
}

/**
 * Chama, de uma vez, todas as senhas atualmente marcadas na Fila de
 * Espera (ver database.chamar_varias/app.py:api_chamar_varias). Todas
 * passam a compartilhar um mesmo "lote" no Painel Público, exibidas como
 * uma sequência — sem interferir na chamada de OUTRA empresa acontecendo
 * ao mesmo tempo (cada painel de empresa só vê o próprio lote).
 */
async function chamarSelecionadas() {
    if (filaSelecionadas.size === 0) {
        return;
    }

    try {
        const dados = await SIGS.ui.api("/api/chamar-varias", {
            method: "POST",
            body: JSON.stringify({ senha_ids: Array.from(filaSelecionadas) }),
        });

        const numeros = (dados.chamada.chamadas || [dados.chamada])
            .map((item) => String(item.numero).padStart(3, "0"))
            .join(", ");
        atualizarDestaqueSenha(dados.chamada);
        SIGS.ui.avisar(`Senhas ${numeros} chamadas.`, "sucesso");

        filaSelecionadas.clear();
        await atualizarFila();
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
        // Uma das senhas selecionadas pode ter deixado de ser válida
        // (ex.: já chamada por outra pessoa nesse meio-tempo) — atualiza a
        // fila para refletir a realidade atual, mas mantém a seleção
        // intacta para o usuário só desmarcar a que falhou, sem perder o
        // resto da seleção.
        await atualizarFila();
    }
}

/**
 * Renderiza o card "Última Senha por Empresa" (só existe no HTML para o
 * perfil Emissor — ver templates/index.html), mostrando para cada
 * empresa ativa a última senha emitida, qualquer que seja o status
 * atual (ver database.listar_ultima_senha_por_empresa). Chamada a
 * cada ciclo de ``atualizarFila``, então se atualiza sozinha tanto ao
 * emitir uma nova senha quanto ao cadastrar uma nova empresa.
 */
function renderizarUltimasPorEmpresa(lista) {
    if (!elementoUltimasPorEmpresaCorpo) {
        return;
    }

    if (!lista || lista.length === 0) {
        elementoUltimasPorEmpresaCorpo.innerHTML = "<tr><td colspan=\"6\">Nenhuma empresa cadastrada.</td></tr>";
        return;
    }

    elementoUltimasPorEmpresaCorpo.innerHTML = "";
    lista.forEach((item) => {
        const linha = document.createElement("tr");

        const celulaEmpresa = document.createElement("td");
        celulaEmpresa.textContent = item.empresa_fixa ? `${item.empresa_nome}` : item.empresa_nome;

        const celulaNumero = document.createElement("td");
        celulaNumero.textContent = item.numero ? String(item.numero).padStart(3, "0") : "—";

        const celulaNome = document.createElement("td");
        celulaNome.textContent = item.nome_pessoa || "—";

        const celulaData = document.createElement("td");
        celulaData.textContent = item.data_hora || "—";

        // Última senha CHAMADA (hora_chamada preenchida) — pode ser
        // diferente da última EMITIDA acima, já que a chamada segue a
        // ordem real de atendimento, não a de emissão.
        const celulaChamadaNumero = document.createElement("td");
        celulaChamadaNumero.textContent = item.chamada_numero ? String(item.chamada_numero).padStart(3, "0") : "—";

        const celulaChamadaHora = document.createElement("td");
        celulaChamadaHora.textContent = item.chamada_hora || "—";

        linha.appendChild(celulaEmpresa);
        linha.appendChild(celulaNumero);
        linha.appendChild(celulaNome);
        linha.appendChild(celulaData);
        linha.appendChild(celulaChamadaNumero);
        linha.appendChild(celulaChamadaHora);

        elementoUltimasPorEmpresaCorpo.appendChild(linha);
    });
}

/**
 * Reimprime o ticket de uma senha que ainda está aguardando na fila
 * (segunda via, marcada com "REIMPRESSO" no papel — ver
 * app.py:api_reimprimir). Só disponível para o perfil Emissor (ver
 * renderizarFila).
 */
async function reimprimirSenha(senhaId, numeroSenha) {
    const numeroFormatado = String(numeroSenha).padStart(3, "0");
    const confirmado = await SIGS.ui.confirmar({
        titulo: "Reimprimir senha",
        mensagem: `Imprimir de novo a senha ${numeroFormatado}? O papel sai marcado como REIMPRESSO.`,
        textoConfirmar: "Reimprimir",
    });
    if (!confirmado) {
        return;
    }

    try {
        await SIGS.ui.api(`/api/senha/${senhaId}/reimprimir`, { method: "POST" });
        SIGS.ui.avisar(`Senha ${numeroFormatado} reimpressa.`, "sucesso");
    } catch (erro) {
        SIGS.ui.avisar(`Erro ao reimprimir: ${erro.message}`, "erro");
    }
}

/** Cancela uma senha específica da fila. */
async function cancelarSenha(senhaId) {
    const confirmado = await SIGS.ui.confirmar({
        titulo: "Cancelar senha",
        mensagem: "Esta senha sai da fila e não será chamada.",
        textoConfirmar: "Cancelar senha",
        perigo: true,
    });
    if (!confirmado) {
        return;
    }

    try {
        await SIGS.ui.api(`/api/senha/${senhaId}/cancelar`, { method: "POST" });
        SIGS.ui.avisar("Senha cancelada.", "sucesso");
        await atualizarFila();
    } catch (erro) {
        SIGS.ui.avisar(erro.message, "erro");
    }
}

/**
 * Reage à digitação no campo de busca da Fila de Espera, com debounce
 * (aguarda uma pausa de 350ms na digitação antes de consultar o
 * servidor) para não disparar uma requisição a cada tecla. Sempre volta
 * para a página 1, já que o conjunto de resultados muda a cada letra
 * digitada.
 */
function aoDigitarBuscaFila() {
    filaBuscaAtual = elementoFilaBusca.value.trim();
    filaPaginaAtual = 1;
    // A seleção é sempre restrita à página atual (ver comentário em
    // ``filaSelecionadas``) — uma nova busca troca completamente o
    // conjunto de resultados, então a seleção anterior perde sentido.
    filaSelecionadas.clear();

    if (filaTimeoutBusca) {
        clearTimeout(filaTimeoutBusca);
    }
    filaTimeoutBusca = setTimeout(atualizarFila, 350);
}

/** Vai para a página anterior da Fila de Espera, se houver. */
function irParaPaginaAnteriorFila() {
    if (filaPaginaAtual > 1) {
        filaPaginaAtual -= 1;
        filaSelecionadas.clear();
        atualizarFila();
    }
}

/** Vai para a próxima página da Fila de Espera, se houver. */
function irParaProximaPaginaFila() {
    filaPaginaAtual += 1;
    filaSelecionadas.clear();
    atualizarFila();
}

// -----------------------------------------------------------------------
// Inicialização e vínculo de eventos
// -----------------------------------------------------------------------

const ACOES_DA_GRADE = {
    "btn-emitir": abrirModalImpressao,
    "btn-chamar": chamarProximaSenha,
    "btn-repetir": repetirChamada,
    "btn-finalizar": finalizarAtendimento,
    "btn-bloquear-emissao": bloquearEmissao,
    "btn-reativar-emissao": reativarEmissao,
    "btn-testar-bip": tocarBip,
    "btn-reiniciar": reiniciarContador,
};

function inicializar() {
    // Botões de ação da tela: um único ouvinte na grade (delegação), para
    // continuarem funcionando depois que a grade é redesenhada (ver
    // atualizarEstadoEmissao). Botões que o perfil não tem nem aparecem.
    document.getElementById("grade-acoes").addEventListener("click", (evento) => {
        const botao = evento.target.closest("button[id]");
        const acao = botao && ACOES_DA_GRADE[botao.id];
        if (acao) {
            acao();
        }
    });

    // Janela "Bloquear emissão de senhas" (só existe para o recrutador).
    if (janelaBloqueio) {
        formularioBloqueio.addEventListener("change", atualizarJanelaBloqueio);
        formularioBloqueio.addEventListener("submit", enviarBloqueio);
        document.getElementById("btn-bloqueio-cancelar").addEventListener("click", () => janelaBloqueio.close());
    }

    // Janela de emissão (empresa, impressora e primeiro nome).
    vincularClique("btn-confirmar-impressao", confirmarImpressaoEEmitir);
    vincularClique("btn-cancelar-impressao", fecharModalImpressao);

    // Busca e paginação da Fila de Espera — disponíveis para todos os
    // perfis (ver templates/index.html).
    vincularClique("btn-fila-anterior", irParaPaginaAnteriorFila);
    vincularClique("btn-fila-proxima", irParaProximaPaginaFila);
    if (elementoFilaBusca) {
        elementoFilaBusca.addEventListener("input", aoDigitarBuscaFila);
    }

    // Seleção múltipla + "Chamar Selecionadas" — só existem no DOM para o
    // perfil recrutador (ver templates/index.html), por isso vincularClique.
    vincularClique("btn-chamar-selecionadas", chamarSelecionadas);
    vincularClique("btn-limpar-selecao", limparSelecaoFila);
    if (elementoFilaSelecionarTodas) {
        elementoFilaSelecionarTodas.addEventListener("change", alternarSelecaoTodasFila);
    }

    carregarChamadaAtualInicial();
    atualizacaoFila = SIGS.ui.polling({
        executar: buscarFila,
        intervaloMs: TEMPO_ATUALIZACAO_MS,
        aoMudar: aoReceberFila,
        aoErro: (erro) => console.error("Erro ao atualizar a fila:", erro),
    });
}

document.addEventListener("DOMContentLoaded", inicializar);
