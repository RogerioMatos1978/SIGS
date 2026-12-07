# -*- coding: utf-8 -*-
"""
test_isolamento_empresas.py
===========================

Uma empresa nunca vê as senhas de outra:

- Todas as abas de um navegador compartilham o mesmo login. Se outra aba
  entra com outro usuário, a página aberta antes (que envia o id do
  usuário para quem foi montada no cabeçalho X-SIGS-Usuario) é recusada
  com 409 em vez de receber os dados do novo usuário.
- Um recrutador sem empresa na sessão nunca cai na fila geral nem nos
  relatórios de todas as empresas.
"""

import auth
import database


def _app():
    import app as app_modulo

    return app_modulo.app


def _cenario():
    inpasa = database.criar_empresa("INPASA")
    comigo = database.criar_empresa("COMIGO")
    database.criar_senha(empresa_id=inpasa.id, empresa=inpasa.nome)
    database.criar_senha(empresa_id=comigo.id, empresa=comigo.nome)
    database.criar_usuario("Emissor", "emissor", auth.gerar_hash_senha("SenhaForte123"), perfil="emissor")
    return inpasa, comigo


def _entrar_como_recrutador(navegador, empresa):
    chave = database.obter_empresa_por_id(empresa.id).chave_acesso
    navegador.post(f"/empresas/{empresa.id}/entrar", data={"nome_completo": "Rogerio", "chave": chave})
    with navegador.session_transaction() as sessao:
        return sessao["usuario_id"]


def test_aba_antiga_e_recusada_quando_outra_aba_troca_o_login(banco_teste):
    _, comigo = _cenario()
    navegador = _app().test_client()
    id_recrutador = _entrar_como_recrutador(navegador, comigo)
    cabecalho = {"X-SIGS-Usuario": str(id_recrutador)}
    assert [s["empresa"] for s in navegador.get("/api/fila", headers=cabecalho).get_json()["fila"]] == ["COMIGO"]

    navegador.post("/logout")
    navegador.post("/login", data={"login": "emissor", "senha": "SenhaForte123"})  # outra aba
    resposta = navegador.get("/api/fila", headers=cabecalho)

    assert resposta.status_code == 409
    assert resposta.get_json()["sessao_trocada"] is True
    assert "fila" not in resposta.get_json()


def test_mesmo_usuario_continua_funcionando_com_o_cabecalho(banco_teste):
    _, comigo = _cenario()
    navegador = _app().test_client()
    id_recrutador = _entrar_como_recrutador(navegador, comigo)

    resposta = navegador.get("/api/fila", headers={"X-SIGS-Usuario": str(id_recrutador)})

    assert resposta.status_code == 200


def test_layout_informa_o_usuario_da_pagina(banco_teste):
    _, comigo = _cenario()
    navegador = _app().test_client()
    id_recrutador = _entrar_como_recrutador(navegador, comigo)

    html = navegador.get("/").get_data(as_text=True)

    assert f'<meta name="sigs-usuario" content="{id_recrutador}">' in html


def _recrutador_sem_empresa(navegador):
    usuario = database.criar_usuario("Antigo", "recrutador_antigo", auth.gerar_hash_senha("SenhaForte123"), perfil="recrutador")
    with navegador.session_transaction() as sessao:
        sessao.update(
            {"usuario_id": usuario.id, "usuario_nome": "Antigo", "usuario_login": "recrutador_antigo",
             "usuario_perfil": "recrutador", "empresa_id": None, "empresa_nome": None, "guiche": None}
        )


def test_recrutador_sem_empresa_nao_ve_a_fila_geral(banco_teste):
    _cenario()
    navegador = _app().test_client()
    _recrutador_sem_empresa(navegador)

    resposta = navegador.get("/api/fila")

    assert resposta.status_code == 409
    assert "fila" not in resposta.get_json()


def test_recrutador_sem_empresa_nao_ve_relatorios_de_todas(banco_teste):
    _cenario()
    navegador = _app().test_client()
    _recrutador_sem_empresa(navegador)

    for caminho in ("/api/relatorios/resumo", "/api/relatorios/csv"):
        assert navegador.get(caminho).status_code == 403
