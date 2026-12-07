# -*- coding: utf-8 -*-
"""
test_lgpd_retencao.py
=====================

LGPD: o primeiro nome opcional da senha (``senhas.nome_pessoa``) é apagado
``DIAS_RETENCAO_NOME_PESSOA`` dias depois da emissão. A senha continua
existindo (relatórios e reimpressão), só sem o nome.
"""

from datetime import datetime, timedelta

import database


def _senha_com_nome(empresa, dias_atras: int, nome: str):
    senha = database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome, nome_pessoa=nome)
    emitida_em = (datetime.now() - timedelta(days=dias_atras)).strftime("%Y-%m-%d %H:%M:%S")
    with database.get_connection() as conexao:
        conexao.execute("UPDATE senhas SET data_hora = ? WHERE id = ?", (emitida_em, senha.id))
        conexao.commit()
    return senha


def test_prazo_de_retencao_e_20_dias():
    assert database.DIAS_RETENCAO_NOME_PESSOA == 20


def test_apaga_so_nomes_com_mais_de_20_dias(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    antiga = _senha_com_nome(empresa, 21, "Maria")
    recente = _senha_com_nome(empresa, 19, "João")

    apagados = database.anonimizar_nomes_expirados()

    assert apagados == 1
    assert database.obter_senha_por_id(antiga.id).nome_pessoa is None
    assert database.obter_senha_por_id(recente.id).nome_pessoa == "João"
    # A senha continua existindo para relatórios.
    assert database.obter_senha_por_id(antiga.id).numero == antiga.numero


def test_rodar_de_novo_nao_apaga_nada(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    _senha_com_nome(empresa, 30, "Maria")

    assert database.anonimizar_nomes_expirados() == 1
    assert database.anonimizar_nomes_expirados() == 0


def test_limpeza_roda_uma_vez_por_dia_nas_requisicoes(banco_teste, monkeypatch):
    import app as app_modulo

    empresa = database.criar_empresa("Empresa Alfa")
    antiga = _senha_com_nome(empresa, 25, "Maria")
    monkeypatch.setattr(app_modulo, "_ultima_limpeza_lgpd", None)

    app_modulo.app.test_client().get("/login")

    assert database.obter_senha_por_id(antiga.id).nome_pessoa is None
    assert app_modulo._ultima_limpeza_lgpd == datetime.now().date()
