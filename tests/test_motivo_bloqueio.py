# -*- coding: utf-8 -*-
"""
test_motivo_bloqueio.py
=======================

Motivo do bloqueio de emissão (almoço, lanche, fim do expediente) e o
letreiro do Painel Geral que avisa quais empresas não estão emitindo.
O bloqueio não pode alterar os relatórios.
"""

import pytest

import database

MOTIVOS = ("almoco", "lanche", "fim_expediente")


def _cliente_recrutador(empresa_id: int):
    import app as app_modulo

    chave = database.obter_empresa_por_id(empresa_id).chave_acesso
    cliente = app_modulo.app.test_client()
    cliente.post(f"/empresas/{empresa_id}/entrar", data={"nome_completo": "Recrutadora", "chave": chave})
    return cliente


def test_motivos_disponiveis():
    assert tuple(database.MOTIVOS_BLOQUEIO_EMISSAO) == MOTIVOS


@pytest.mark.parametrize("motivo", MOTIVOS)
def test_bloqueio_guarda_o_motivo_e_reativar_limpa(banco_teste, motivo):
    empresa = database.criar_empresa("Empresa Alfa")

    database.bloquear_emissao_empresa(empresa.id, motivo)
    assert database.obter_empresa_por_id(empresa.id).emissao_bloqueada_motivo == motivo

    database.desbloquear_emissao_empresa(empresa.id)
    assert database.obter_empresa_por_id(empresa.id).emissao_bloqueada_motivo is None


def test_api_exige_motivo_valido(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    cliente = _cliente_recrutador(empresa.id)

    for corpo in ({}, {"motivo": "ferias"}):
        resposta = cliente.post("/api/bloquear-emissao", json=corpo)
        assert resposta.status_code == 400
        assert resposta.get_json()["erro"] == "Escolha o motivo do bloqueio."
    assert database.obter_empresa_por_id(empresa.id).emissao_bloqueada_em is None


def test_api_bloqueia_com_motivo(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")

    resposta = _cliente_recrutador(empresa.id).post("/api/bloquear-emissao", json={"motivo": "lanche"})

    assert resposta.status_code == 200
    assert database.obter_empresa_por_id(empresa.id).emissao_bloqueada_motivo == "lanche"


def test_painel_geral_lista_empresas_bloqueadas_com_texto(banco_teste):
    import app as app_modulo

    alfa = database.criar_empresa("Empresa Alfa")
    database.criar_empresa("Empresa Beta")
    database.bloquear_emissao_empresa(alfa.id, "almoco")

    bloqueadas = app_modulo.app.test_client().get("/api/painel/geral/status").get_json()["empresas_bloqueadas"]

    assert len(bloqueadas) == 1
    assert bloqueadas[0]["empresa"] == "Empresa Alfa"
    assert bloqueadas[0]["motivo"] == "pausa para almoço"
    assert len(bloqueadas[0]["desde"]) == 5  # "HH:MM"
    assert bloqueadas[0]["situacao"] == f"em pausa para almoço desde {bloqueadas[0]['desde']}"


def test_letreiro_fim_de_expediente_usa_horario_de_encerramento(banco_teste):
    alfa = database.criar_empresa("Empresa Alfa")
    database.bloquear_emissao_empresa(alfa.id, "fim_expediente")

    item = database.listar_empresas_com_emissao_bloqueada()[0]

    assert item["situacao"] == f"encerrou o expediente às {item['desde']}"


def test_painel_geral_sem_bloqueio_lista_vazia(banco_teste):
    import app as app_modulo

    database.criar_empresa("Empresa Alfa")

    assert app_modulo.app.test_client().get("/api/painel/geral/status").get_json()["empresas_bloqueadas"] == []


def test_painel_geral_tem_letreiro_no_rodape(banco_teste):
    import app as app_modulo

    html = app_modulo.app.test_client().get("/painel/geral").get_data(as_text=True)

    assert 'id="letreiro-bloqueios"' in html


def test_tela_do_recrutador_tem_janela_de_motivo(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")

    html = _cliente_recrutador(empresa.id).get("/").get_data(as_text=True)

    assert 'id="janela-bloqueio"' in html
    for motivo in MOTIVOS:
        assert f'value="{motivo}"' in html


def test_bloqueio_nao_altera_relatorios(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    database.chamar_proxima(guiche="Mesa 01", usuario="Recrutadora", empresa_id=empresa.id)
    antes = (database.resumo_kpis_periodo(), database.ranking_empresas_periodo(), database.listar_emissoes_por_dia())

    database.bloquear_emissao_empresa(empresa.id, "fim_expediente")

    depois = (database.resumo_kpis_periodo(), database.ranking_empresas_periodo(), database.listar_emissoes_por_dia())
    assert depois == antes


def test_painel_de_chamadas_recebe_todas_as_empresas_bloqueadas(banco_teste):
    import app as app_modulo

    alfa = database.criar_empresa("Empresa Alfa")
    beta = database.criar_empresa("Empresa Beta")
    database.bloquear_emissao_empresa(alfa.id, "almoco")
    database.bloquear_emissao_empresa(beta.id, "lanche")

    dados = app_modulo.app.test_client().get("/api/painel/status").get_json()

    assert [item["empresa"] for item in dados["empresas_bloqueadas"]] == ["Empresa Alfa", "Empresa Beta"]


def test_painel_da_empresa_recebe_so_o_proprio_bloqueio(banco_teste):
    import app as app_modulo

    alfa = database.criar_empresa("Empresa Alfa")
    beta = database.criar_empresa("Empresa Beta")
    database.bloquear_emissao_empresa(alfa.id, "almoco")
    database.bloquear_emissao_empresa(beta.id, "lanche")
    cliente = app_modulo.app.test_client()

    assert [i["empresa"] for i in cliente.get(f"/api/painel/empresa/{beta.id}/status").get_json()["empresas_bloqueadas"]] == ["Empresa Beta"]
    database.desbloquear_emissao_empresa(beta.id)
    assert cliente.get(f"/api/painel/empresa/{beta.id}/status").get_json()["empresas_bloqueadas"] == []


@pytest.mark.parametrize("caminho", ["/painel", "/painel/geral", "/painel/empresa/{id}"])
def test_todos_os_paineis_tem_o_letreiro_compartilhado(banco_teste, caminho):
    import app as app_modulo

    empresa = database.criar_empresa("Empresa Alfa")
    html = app_modulo.app.test_client().get(caminho.format(id=empresa.id)).get_data(as_text=True)

    assert 'id="letreiro-bloqueios"' in html
    assert "js/letreiro.js" in html


def test_letreiro_corre_mesmo_com_animacoes_do_windows_desligadas():
    """
    TVs/PCs com "Efeitos de animação" desligados no Windows fazem o
    navegador pedir menos movimento (prefers-reduced-motion). O letreiro
    precisa continuar correndo mesmo assim — parado, o aviso fica cortado.
    """
    import re
    from pathlib import Path

    css = (Path(__file__).resolve().parent.parent / "static" / "css" / "style.css").read_text(encoding="utf-8")
    blocos_reduzidos = re.findall(r"@media \(prefers-reduced-motion: reduce\)\s*\{(.*?)\n\}", css, re.S)

    assert not any("letreiro" in bloco for bloco in blocos_reduzidos)
