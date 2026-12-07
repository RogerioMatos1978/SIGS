# -*- coding: utf-8 -*-
"""
test_arquivo_acesso.py
======================

Arquivo de acesso (SIGS-Acesso.html) para os computadores dos emissores e
das empresas: rota pública de descoberta do servidor e geração do arquivo
pelo administrador (ver app.py:api_descoberta/admin_arquivo_acesso).
"""

import re

import pytest

import auth
import database

PARAMETROS_VALIDOS = "host=SRV-SIGS&ip=192.168.1.20&porta=5000&faixa=192.168.1"


def _cliente(perfil=None):
    import app as app_modulo

    cliente = app_modulo.app.test_client()
    if perfil:
        database.criar_usuario("Usuário", f"u_{perfil}", auth.gerar_hash_senha("SenhaForte123"), perfil=perfil)
        cliente.post("/login", data={"login": f"u_{perfil}", "senha": "SenhaForte123"})
    return cliente


def test_descoberta_e_publica_e_libera_cors(banco_teste):
    database.criar_empresa("Empresa Alfa")

    resposta = _cliente().get("/api/descoberta")
    dados = resposta.get_json()

    assert resposta.status_code == 200
    assert resposta.headers["Access-Control-Allow-Origin"] == "*"
    assert dados["sistema"] == "SIGS"
    assert [empresa["nome"] for empresa in dados["empresas"]] == ["Empresa Alfa"]


def test_descoberta_nao_expoe_chave_nem_opcoes_fixas(banco_teste):
    database.criar_empresa("Empresa Alfa")

    empresas = _cliente().get("/api/descoberta").get_json()["empresas"]

    assert all(set(empresa) == {"id", "nome"} for empresa in empresas)
    assert not any(empresa["nome"] in database.NOMES_EMPRESAS_FIXAS for empresa in empresas)


def test_arquivo_exige_administrador(banco_teste):
    assert _cliente().get(f"/admin/arquivo-acesso?{PARAMETROS_VALIDOS}").status_code in (302, 401)
    assert _cliente("emissor").get(f"/admin/arquivo-acesso?{PARAMETROS_VALIDOS}").status_code in (302, 403)


def test_arquivo_e_baixado_com_os_dados_do_servidor(banco_teste):
    resposta = _cliente("admin").get(f"/admin/arquivo-acesso?{PARAMETROS_VALIDOS}")
    html = resposta.get_data(as_text=True)

    assert resposta.status_code == 200
    assert 'attachment; filename=SIGS-Acesso.html' in resposta.headers["Content-Disposition"]
    for trecho in ('"host": "SRV-SIGS"', '"ip": "192.168.1.20"', '"porta": 5000', '"faixa": "192.168.1"'):
        assert trecho in html
    assert 'name="login"' in html and 'name="senha"' in html
    assert 'name="nome_completo"' in html and 'name="chave"' in html


def test_arquivo_nao_usa_recursos_externos_nem_popups(banco_teste):
    html = _cliente("admin").get(f"/admin/arquivo-acesso?{PARAMETROS_VALIDOS}").get_data(as_text=True)

    assert not re.search(r'<(?:script|link)[^>]+(?:src|href)="https?://', html)
    assert not re.search(r"\b(?:alert|confirm|prompt)\s*\(|window\.open\s*\(", html)


def test_arquivo_nunca_envia_o_login_sozinho(banco_teste):
    html = _cliente("admin").get(f"/admin/arquivo-acesso?{PARAMETROS_VALIDOS}").get_data(as_text=True)

    assert ".submit()" not in html
    assert "requestSubmit" not in html


@pytest.mark.parametrize(
    "parametros, trecho_erro",
    [
        ("host=SRV&ip=192.168.1.20&porta=5000&faixa=192.168", "faixa"),
        ("host=SRV&ip=192.168.1.20&porta=5000&faixa=192.168.300", "faixa"),
        ("host=SRV&ip=192.168.1.20&porta=70000&faixa=192.168.1", "porta"),
        ("host=SRV&ip=abc&porta=5000&faixa=192.168.1", "IP"),
        ("host=SRV SIGS&ip=192.168.1.20&porta=5000&faixa=192.168.1", "nome"),
        ("host=&ip=&porta=5000&faixa=192.168.1", "nome do computador ou o IP"),
    ],
)
def test_arquivo_recusa_dados_invalidos(banco_teste, parametros, trecho_erro):
    resposta = _cliente("admin").get(f"/admin/arquivo-acesso?{parametros}")

    assert resposta.status_code == 400
    assert trecho_erro in resposta.get_json()["erro"]


def test_configuracoes_mostra_card_do_arquivo_com_valores_padrao(banco_teste):
    html = _cliente("admin").get("/configuracoes").get_data(as_text=True)

    assert 'id="form-arquivo-acesso"' in html
    for campo in ('name="host"', 'name="ip"', 'name="porta"', 'name="faixa"'):
        assert campo in html
