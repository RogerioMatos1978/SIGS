/**
 * relatorios.js
 * =============
 * Painel de Relatórios: lê os filtros (período e empresa), busca
 * /api/relatorios/resumo e desenha indicadores, destaques, gráficos e a
 * tabela por empresa. Também cuida das exportações.
 *
 * - Os filtros ficam na URL (?inicio=&fim=&empresa_id=): recarregar a
 *   página ou mandar o link para alguém mostra o mesmo recorte.
 * - Datas inválidas são avisadas na própria tela, sem consultar o servidor.
 * - A tela se atualiza sozinha a cada minuto (só redesenha se algo mudou e
 *   pausa quando a aba não está visível — ver SIGS.ui.polling).
 */

"use strict";

const INTERVALO_ATUALIZACAO_MS = 60000;

/**
 * Largura de desenho do gráfico = largura real da caixa na tela (entre
 * 320 e 760), para o texto dos eixos sair no tamanho certo em qualquer tela.
 */
function larguraDe(idContainer) {
    const largura = document.getElementById(idContainer).clientWidth;
    return Math.max(320, Math.min(760, Math.round(largura)));
}
const EH_RECRUTADOR = Boolean(window.SIGS_CONFIG && window.SIGS_CONFIG.ehRecrutador);

const campoInicio = document.getElementById("filtro-inicio");
const campoFim = document.getElementById("filtro-fim");
const campoEmpresa = document.getElementById("filtro-empresa");
const campoTipo = document.getElementById("filtro-tipo");
const elementoAvisoFiltro = document.getElementById("aviso-filtro");
const elementoConteudo = document.getElementById("relatorio-conteudo");
const elementoTextoPeriodo = document.getElementById("texto-periodo");
const elementoEstado = document.getElementById("estado-atualizacao");

const ROTULOS_STATUS = {
    Emitida: { rotulo: "Aguardando", cor: "var(--color-warning)" },
    Chamada: { rotulo: "Em atendimento", cor: "var(--color-info)" },
    Finalizada: { rotulo: "Atendida", cor: "var(--color-success)" },
    Cancelada: { rotulo: "Cancelada", cor: "var(--color-danger)" },
};

// Para cada indicador: como mostrar o valor e se "subir" é bom (true),
// ruim (false) ou neutro (null) — define a cor da variação.
const FORMATO_KPI = {
    emitidas: { formatar: formatarNumero, subirEhBom: null },
    atendidas: { formatar: formatarNumero, subirEhBom: true },
    taxa_atendimento: { formatar: (valor) => `${formatarDecimal(valor)}%`, subirEhBom: true, emPontos: true },
    espera_media_segundos: { formatar: formatarTempo, subirEhBom: false },
    atendimento_medio_segundos: { formatar: formatarTempo, subirEhBom: null },
    fila_agora: { formatar: formatarNumero },
};

/** Filtros que estão valendo agora (só muda quando os campos são válidos). */
let filtrosAplicados = { inicio: "", fim: "", empresa_id: "" };
let atualizacao = null;

// -----------------------------------------------------------------------
// Formatação
// -----------------------------------------------------------------------

function formatarNumero(valor) {
    return Number(valor || 0).toLocaleString("pt-BR");
}

function formatarDecimal(valor) {
    return Number(valor || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

/** Segundos → "42 s", "5 min 30 s", "1 h 05 min" (mesmo formato dos PDFs). */
function formatarTempo(segundos) {
    const total = Math.round(segundos || 0);
    if (total <= 0) {
        return "—";
    }
    const horas = Math.floor(total / 3600);
    const minutos = Math.floor((total % 3600) / 60);
    const resto = total % 60;
    if (horas) {
        return `${horas} h ${String(minutos).padStart(2, "0")} min`;
    }
    if (minutos) {
        return resto ? `${minutos} min ${resto} s` : `${minutos} min`;
    }
    return `${resto} s`;
}

function dataParaInput(data) {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, "0");
    const dia = String(data.getDate()).padStart(2, "0");
    return `${ano}-${mes}-${dia}`;
}

function dataBr(dataIso) {
    const [ano, mes, dia] = dataIso.split("-");
    return `${dia}/${mes}/${ano}`;
}

function textoPeriodo({ inicio, fim }) {
    if (inicio && fim) {
        return inicio === fim ? `Dia ${dataBr(inicio)}` : `De ${dataBr(inicio)} a ${dataBr(fim)}`;
    }
    if (inicio) {
        return `A partir de ${dataBr(inicio)}`;
    }
    if (fim) {
        return `Até ${dataBr(fim)}`;
    }
    return "Todo o período";
}

// -----------------------------------------------------------------------
// Filtros
// -----------------------------------------------------------------------

function parametrosDosFiltros(filtros) {
    const parametros = new URLSearchParams();
    Object.entries(filtros).forEach(([chave, valor]) => {
        if (valor) {
            parametros.set(chave, valor);
        }
    });
    return parametros;
}

function lerFiltrosDosCampos() {
    return {
        inicio: campoInicio.value,
        fim: campoFim.value,
        empresa_id: campoEmpresa ? campoEmpresa.value : "",
    };
}

function validarFiltros({ inicio, fim }) {
    if (inicio && fim && inicio > fim) {
        return "A data inicial não pode ser maior que a data final.";
    }
    return "";
}

/** Valida os campos e, se estiverem certos, aplica: atualiza URL, atalhos e dados. */
function aplicarFiltros() {
    const filtros = lerFiltrosDosCampos();
    const erro = validarFiltros(filtros);
    elementoAvisoFiltro.textContent = erro;
    if (erro) {
        return;
    }
    filtrosAplicados = filtros;
    const consulta = parametrosDosFiltros(filtros).toString();
    history.replaceState(null, "", consulta ? `?${consulta}` : window.location.pathname);
    elementoTextoPeriodo.textContent = textoPeriodo(filtros);
    marcarAtalhoAtivo();
    if (atualizacao) {
        elementoConteudo.setAttribute("aria-busy", "true");
        atualizacao.agora();
    }
}

function intervaloDoAtalho(atalho) {
    const hoje = new Date();
    const inicio = new Date(hoje);
    switch (atalho) {
        case "hoje":
            break;
        case "7dias":
            inicio.setDate(inicio.getDate() - 6);
            break;
        case "30dias":
            inicio.setDate(inicio.getDate() - 29);
            break;
        case "mes":
            inicio.setDate(1);
            break;
        default:
            return { inicio: "", fim: "" };
    }
    return { inicio: dataParaInput(inicio), fim: dataParaInput(hoje) };
}

function aplicarAtalho(atalho) {
    const { inicio, fim } = intervaloDoAtalho(atalho);
    campoInicio.value = inicio;
    campoFim.value = fim;
    aplicarFiltros();
}

function marcarAtalhoAtivo() {
    document.querySelectorAll(".chip-periodo").forEach((botao) => {
        const intervalo = intervaloDoAtalho(botao.dataset.preset);
        const ativo = intervalo.inicio === filtrosAplicados.inicio && intervalo.fim === filtrosAplicados.fim;
        botao.setAttribute("aria-pressed", String(ativo));
    });
}

function limparFiltros() {
    campoInicio.value = "";
    campoFim.value = "";
    if (campoEmpresa) {
        campoEmpresa.value = "";
    }
    aplicarFiltros();
}

/** Clique numa empresa (gráfico ou tabela): mostra só ela. Só para administradores. */
function filtrarPorEmpresa(empresaId) {
    if (!campoEmpresa || !empresaId) {
        return;
    }
    campoEmpresa.value = String(empresaId);
    aplicarFiltros();
    window.scrollTo({ top: 0, behavior: "smooth" });
}

async function carregarEmpresasDoFiltro() {
    if (!campoEmpresa) {
        return;
    }
    try {
        const dados = await SIGS.ui.api("/api/admin/empresas");
        (dados.empresas || []).forEach((empresa) => {
            const opcao = document.createElement("option");
            opcao.value = empresa.id;
            opcao.textContent = empresa.ativa ? empresa.nome : `${empresa.nome} (inativa)`;
            campoEmpresa.appendChild(opcao);
        });
    } catch (erro) {
        SIGS.ui.avisar(`Não foi possível carregar a lista de empresas: ${erro.message}`, "erro");
    }
}

// -----------------------------------------------------------------------
// Desenho
// -----------------------------------------------------------------------

function textoVariacao(chave, variacao) {
    const formato = FORMATO_KPI[chave];
    if (variacao === null || variacao === undefined) {
        return { texto: "", classe: "" };
    }
    if (variacao === 0) {
        return { texto: "= igual ao período anterior", classe: "neutra" };
    }
    const seta = variacao > 0 ? "▲" : "▼";
    const unidade = formato.emPontos ? " pontos" : "%";
    let classe = "neutra";
    if (formato.subirEhBom !== null) {
        classe = (variacao > 0) === formato.subirEhBom ? "melhorou" : "piorou";
    }
    return { texto: `${seta} ${formatarDecimal(Math.abs(variacao))}${unidade} vs. período anterior`, classe };
}

function renderizarKpis(kpis, comparativo) {
    document.querySelectorAll("#kpis .kpi").forEach((cartao) => {
        const chave = cartao.dataset.kpi;
        cartao.querySelector(".kpi-valor").textContent = FORMATO_KPI[chave].formatar(kpis[chave]);
        if (chave === "fila_agora") {
            return;
        }
        const variacao = textoVariacao(chave, comparativo ? comparativo[chave] : null);
        const elementoVariacao = cartao.querySelector(".kpi-variacao");
        elementoVariacao.textContent = variacao.texto;
        elementoVariacao.className = `kpi-variacao ${variacao.classe}`;
    });

    const fraseTaxa = document.querySelector('[data-kpi="taxa_atendimento"] .kpi-frase');
    fraseTaxa.textContent = kpis.emitidas
        ? `De cada 10 pessoas, ${Math.round(kpis.taxa_atendimento / 10)} foram atendidas.`
        : "Ainda não há senhas no período.";
}

function renderizarDestaques(destaques) {
    const lista = document.getElementById("lista-destaques");
    lista.replaceChildren(
        ...destaques.map((frase) => {
            const item = document.createElement("li");
            item.textContent = frase;
            return item;
        })
    );
}

/** Recorta as 24 horas para o intervalo que teve senhas (ex.: 8h às 17h), deixando as barras legíveis. */
function horasComMovimento(porHora) {
    const comSenha = porHora.filter((item) => item.total > 0).map((item) => Number(item.hora));
    if (!comSenha.length) {
        return porHora;
    }
    const primeira = Math.min(...comSenha);
    const ultima = Math.max(...comSenha);
    return porHora.filter((item) => Number(item.hora) >= primeira && Number(item.hora) <= ultima);
}

function renderizarGraficos(dados) {
    const porDia = dados.por_dia;
    renderizarGraficoLinha(
        document.getElementById("grafico-por-dia"),
        porDia.map((item) => dataBr(item.dia).slice(0, 5)),
        [
            { nome: "Emitidas", cor: "var(--color-info)", espessura: 8, valores: porDia.map((item) => item.emitidas) },
            { nome: "Atendidas", cor: "var(--color-success)", valores: porDia.map((item) => item.atendidas) },
            { nome: "Canceladas", cor: "var(--color-danger)", valores: porDia.map((item) => item.canceladas) },
        ],
        { largura: larguraDe("grafico-por-dia"), mensagemVazio: "Nenhuma senha no período escolhido." }
    );

    renderizarGraficoRosca(
        document.getElementById("grafico-por-status"),
        dados.por_status.map((item) => ({
            rotulo: ROTULOS_STATUS[item.status].rotulo,
            valor: item.total,
            cor: ROTULOS_STATUS[item.status].cor,
        })),
        { mensagemVazio: "Nenhuma senha no período escolhido." }
    );

    renderizarGraficoBarras(
        document.getElementById("grafico-por-hora"),
        horasComMovimento(dados.por_hora).map((item) => ({ rotulo: `${Number(item.hora)}h`, valor: item.total })),
        {
            cor: "var(--color-secondary)",
            corDestaque: "var(--color-info)",
            largura: larguraDe("grafico-por-hora"),
            mensagemVazio: "Nenhuma senha no período escolhido.",
        }
    );

    const aoClicar = campoEmpresa ? (item) => filtrarPorEmpresa(item.id) : null;
    renderizarGraficoBarrasComparativas(
        document.getElementById("grafico-por-empresa"),
        dados.ranking.map((item) => ({
            id: item.empresa_id,
            rotulo: item.empresa,
            valorPrincipal: item.emitidas,
            valorSecundario: item.atendidas,
        })),
        {
            corPrincipal: "var(--color-border)",
            corSecundaria: "var(--color-success)",
            largura: larguraDe("grafico-por-empresa"),
            mensagemVazio: "Nenhuma senha no período escolhido.",
            aoClicar,
        }
    );

    const comEspera = dados.ranking
        .filter((item) => item.amostras_espera)
        .sort((a, b) => b.espera_media_segundos - a.espera_media_segundos);
    renderizarGraficoBarrasHorizontais(
        document.getElementById("grafico-espera-por-empresa"),
        comEspera.map((item) => ({
            id: item.empresa_id,
            rotulo: item.empresa,
            valor: item.espera_media_segundos,
            valorFormatado: formatarTempo(item.espera_media_segundos),
        })),
        {
            cor: "var(--color-warning)",
            largura: larguraDe("grafico-espera-por-empresa"),
            mensagemVazio: "Ninguém foi chamado no período escolhido.",
            aoClicar,
        }
    );
}

function celula(texto, classe = "") {
    const td = document.createElement("td");
    td.textContent = texto;
    if (classe) {
        td.className = classe;
    }
    return td;
}

function celulaTaxa(taxa) {
    const td = document.createElement("td");
    const barra = document.createElement("span");
    barra.className = "barra-taxa";
    barra.style.setProperty("--taxa", `${Math.min(100, taxa)}%`);
    const texto = document.createElement("span");
    texto.textContent = `${formatarDecimal(taxa)}%`;
    td.append(barra, texto);
    return td;
}

function renderizarTabelaEmpresas(ranking, kpis) {
    const corpo = document.getElementById("tabela-empresas-corpo");
    if (!ranking.length) {
        corpo.innerHTML = '<tr><td colspan="6">Nenhuma senha no período escolhido.</td></tr>';
        return;
    }
    const linhas = ranking.map((item) => {
        const linha = document.createElement("tr");
        linha.append(
            celula(item.empresa),
            celula(formatarNumero(item.emitidas), "numero"),
            celula(formatarNumero(item.atendidas), "numero"),
            celulaTaxa(item.taxa_atendimento),
            celula(formatarTempo(item.espera_media_segundos), "numero"),
            celula(formatarTempo(item.atendimento_medio_segundos), "numero")
        );
        if (campoEmpresa && item.empresa_id && ranking.length > 1) {
            linha.classList.add("linha-clicavel");
            linha.tabIndex = 0;
            linha.title = "Ver só esta empresa";
            linha.addEventListener("click", () => filtrarPorEmpresa(item.empresa_id));
            linha.addEventListener("keydown", (evento) => {
                if (evento.key === "Enter") {
                    filtrarPorEmpresa(item.empresa_id);
                }
            });
        }
        return linha;
    });

    if (ranking.length > 1) {
        const total = document.createElement("tr");
        total.className = "linha-total";
        total.append(
            celula("Total"),
            celula(formatarNumero(kpis.emitidas), "numero"),
            celula(formatarNumero(kpis.atendidas), "numero"),
            celulaTaxa(kpis.taxa_atendimento),
            celula(formatarTempo(kpis.espera_media_segundos), "numero"),
            celula(formatarTempo(kpis.atendimento_medio_segundos), "numero")
        );
        linhas.push(total);
    }
    corpo.replaceChildren(...linhas);
}

function renderizar(dados) {
    renderizarKpis(dados.kpis, dados.comparativo);
    renderizarDestaques(dados.destaques);
    renderizarGraficos(dados);
    renderizarTabelaEmpresas(dados.ranking, dados.kpis);
}

// -----------------------------------------------------------------------
// Atualização e exportação
// -----------------------------------------------------------------------

async function buscarResumo(sinal) {
    const consulta = parametrosDosFiltros(filtrosAplicados).toString();
    return SIGS.ui.api(`/api/relatorios/resumo?${consulta}`, { signal: sinal });
}

function aoReceberDados(dados) {
    renderizar(dados);
    elementoConteudo.setAttribute("aria-busy", "false");
    elementoEstado.textContent = ` · atualizado às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
    elementoEstado.classList.remove("erro");
}

function aoFalharAtualizacao(erro) {
    elementoConteudo.setAttribute("aria-busy", "false");
    elementoEstado.textContent = ` · não foi possível atualizar (${erro.message}). Tentando de novo…`;
    elementoEstado.classList.add("erro");
}

function baixar(caminho, comTipo) {
    const parametros = parametrosDosFiltros(filtrosAplicados);
    if (comTipo) {
        parametros.set("tipo", campoTipo.value);
    }
    SIGS.ui.baixar(`${caminho}?${parametros.toString()}`);
}

function lerFiltrosDaUrl() {
    const parametros = new URLSearchParams(window.location.search);
    campoInicio.value = parametros.get("inicio") || "";
    campoFim.value = parametros.get("fim") || "";
    if (campoEmpresa) {
        campoEmpresa.value = parametros.get("empresa_id") || "";
    }
}

async function inicializar() {
    document.querySelectorAll(".chip-periodo").forEach((botao) => {
        botao.addEventListener("click", () => aplicarAtalho(botao.dataset.preset));
    });
    [campoInicio, campoFim, campoEmpresa].filter(Boolean).forEach((campo) => {
        campo.addEventListener("change", aplicarFiltros);
    });
    document.getElementById("btn-limpar-filtros").addEventListener("click", limparFiltros);
    document.querySelectorAll(".exportar-botoes [data-formato]").forEach((botao) => {
        botao.addEventListener("click", () => baixar(`/api/relatorios/${botao.dataset.formato}`, true));
    });
    document.getElementById("btn-download-pdf-empresas").addEventListener("click", () => baixar("/api/relatorios/empresas/pdf", false));

    if (!EH_RECRUTADOR) {
        await carregarEmpresasDoFiltro();
    }
    lerFiltrosDaUrl();
    aplicarFiltros();

    atualizacao = SIGS.ui.polling({
        executar: buscarResumo,
        intervaloMs: INTERVALO_ATUALIZACAO_MS,
        aoMudar: aoReceberDados,
        aoErro: aoFalharAtualizacao,
    });
}

document.addEventListener("DOMContentLoaded", inicializar);
