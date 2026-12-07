# -*- coding: utf-8 -*-
"""
test_painel_chamadas.py
=======================

Painel de chamadas da TV com muitas empresas chamando ao mesmo tempo:
nenhuma chamada pode se perder entre duas atualizações da TV, e cada
empresa mostra as 5 últimas senhas chamadas.
"""

import database


def _cliente():
    import app as app_modulo

    return app_modulo.app.test_client()


def _chamar(empresa, quantidade=1):
    for _ in range(quantidade):
        database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    for _ in range(quantidade):
        database.chamar_proxima(guiche=f"Mesa 01 — {empresa.nome}", usuario="Recrutador", empresa_id=empresa.id)


def test_tv_recem_aberta_nao_reanuncia_o_historico(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    _chamar(empresa, 2)

    dados = _cliente().get("/api/painel/status").get_json()

    assert dados["chamadas_novas"] == []
    assert dados["ultimo_evento_id"] == 2


def test_chamadas_simultaneas_de_varias_empresas_chegam_todas_em_ordem(banco_teste):
    empresas = [database.criar_empresa(f"Empresa {letra}") for letra in "ABC"]
    ultimo = _cliente().get("/api/painel/status").get_json()["ultimo_evento_id"]
    for empresa in empresas:  # três empresas chamando entre duas consultas da TV
        _chamar(empresa)

    dados = _cliente().get(f"/api/painel/status?desde={ultimo}").get_json()

    assert [item["empresa"] for item in dados["chamadas_novas"]] == ["Empresa A", "Empresa B", "Empresa C"]
    assert dados["chamadas_novas"][0]["mesa"] == "Mesa 01"
    assert dados["ultimo_evento_id"] == dados["chamadas_novas"][-1]["id"]


def test_repetir_chamada_e_anunciada_de_novo(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    _chamar(empresa)
    ultimo = _cliente().get("/api/painel/status").get_json()["ultimo_evento_id"]

    database.repetir_ultima_chamada(guiche="Mesa 01 — Empresa Alfa")

    novas = _cliente().get(f"/api/painel/status?desde={ultimo}").get_json()["chamadas_novas"]
    assert [item["numero"] for item in novas] == [1]


def test_muitas_chamadas_vem_em_partes_sem_perder_nenhuma(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    _chamar(empresa, 60)
    cliente = _cliente()

    primeira = cliente.get("/api/painel/status?desde=0").get_json()
    segunda = cliente.get(f"/api/painel/status?desde={primeira['ultimo_evento_id']}").get_json()

    assert len(primeira["chamadas_novas"]) == 50
    assert len(segunda["chamadas_novas"]) == 10
    numeros = [item["numero"] for item in primeira["chamadas_novas"] + segunda["chamadas_novas"]]
    assert numeros == list(range(1, 61))


def test_desde_invalido_e_tratado_como_tv_recem_aberta(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    _chamar(empresa)

    dados = _cliente().get("/api/painel/status?desde=abc").get_json()

    assert dados["chamadas_novas"] == []
    assert dados["ultimo_evento_id"] == 1


def test_por_empresa_tem_as_5_ultimas_chamadas_da_mais_recente_para_a_mais_antiga(banco_teste):
    alfa = database.criar_empresa("Empresa Alfa")
    _chamar(alfa, 7)

    item = next(e for e in _cliente().get("/api/painel/status").get_json()["por_empresa"] if e["empresa"] == "Empresa Alfa")

    assert [chamada["numero"] for chamada in item["chamadas"]] == [7, 6, 5, 4, 3]
    assert item["chamadas"][0]["mesa"] == "Mesa 01"


def test_por_empresa_lista_todas_ativas_em_ordem_alfabetica_sem_fixas(banco_teste):
    database.criar_empresa("Zeta Ltda")
    database.criar_empresa("Alfa SA")
    inativa = database.criar_empresa("Beta ME")
    database.definir_status_empresa(inativa.id, False)

    nomes = [e["empresa"] for e in _cliente().get("/api/painel/status").get_json()["por_empresa"]]

    assert nomes == ["Alfa SA", "Zeta Ltda"]


def test_repetir_nao_duplica_a_senha_na_lista_da_empresa(banco_teste):
    alfa = database.criar_empresa("Empresa Alfa")
    _chamar(alfa, 2)
    database.repetir_ultima_chamada(guiche="Mesa 01 — Empresa Alfa")

    item = _cliente().get("/api/painel/status").get_json()["por_empresa"][0]

    assert [chamada["numero"] for chamada in item["chamadas"]] == [2, 1]


def test_trinta_empresas_e_mil_senhas_respondem_rapido(banco_teste):
    import time

    empresas = [database.criar_empresa(f"Empresa {i:02d}") for i in range(30)]
    with database.get_connection() as conexao:
        for indice in range(1000):
            empresa = empresas[indice % 30]
            cursor = conexao.execute(
                "INSERT INTO senhas (numero, data_hora, status, empresa, empresa_id, hora_chamada) "
                "VALUES (?, '2026-12-06 09:00:00', 'Chamada', ?, ?, '2026-12-06 09:05:00')",
                (indice + 1, empresa.nome, empresa.id),
            )
            conexao.execute(
                "INSERT INTO eventos_chamada (senha_id, numero, guiche, usuario, data_hora) "
                "VALUES (?, ?, 'Mesa 01', 'R', '2026-12-06 09:05:00')",
                (cursor.lastrowid, indice + 1),
            )
        conexao.commit()
    cliente = _cliente()

    inicio = time.perf_counter()
    dados = cliente.get("/api/painel/status?desde=900").get_json()
    duracao = time.perf_counter() - inicio

    assert len(dados["por_empresa"]) == 30
    assert all(len(item["chamadas"]) == 5 for item in dados["por_empresa"])
    assert len(dados["chamadas_novas"]) == 50
    assert duracao < 0.5


def test_tela_do_painel_tem_botao_atualizar_e_grade(banco_teste):
    html = _cliente().get("/painel").get_data(as_text=True)

    assert 'id="btn-atualizar-painel"' in html
    assert 'id="grade-empresas"' in html
    assert 'id="painel-lista-emitidas"' not in html


def test_senha_finalizada_sai_da_grade_da_empresa(banco_teste):
    alfa = database.criar_empresa("Empresa Alfa")
    _chamar(alfa, 2)
    primeira = database.listar_senhas_periodo(empresa_id=alfa.id)[0]
    database.finalizar_senha(primeira["id"])

    item = _cliente().get("/api/painel/status").get_json()["por_empresa"][0]

    assert [chamada["numero"] for chamada in item["chamadas"]] == [2]


def test_painel_informa_quais_senhas_ainda_estao_em_atendimento(banco_teste):
    alfa = database.criar_empresa("Empresa Alfa")
    _chamar(alfa, 2)
    senhas = database.listar_senhas_periodo(empresa_id=alfa.id)
    database.finalizar_senha(senhas[0]["id"])

    dados = _cliente().get("/api/painel/status?desde=0").get_json()

    assert dados["em_atendimento"] == [senhas[1]["id"]]
    assert [item["senha_id"] for item in dados["chamadas_novas"]] == [senhas[0]["id"], senhas[1]["id"]]


def test_painel_traz_senhas_aguardando_mais_novas_primeiro_e_total(banco_teste):
    alfa = database.criar_empresa("Empresa Alfa")
    beta = database.criar_empresa("Empresa Beta")
    for _ in range(3):
        database.criar_senha(empresa_id=alfa.id, empresa=alfa.nome)
    database.criar_senha(empresa_id=beta.id, empresa=beta.nome)
    database.chamar_proxima(guiche="Mesa 01 — Empresa Alfa", usuario="R", empresa_id=alfa.id)  # sai de "aguardando"

    aguardando = _cliente().get("/api/painel/status").get_json()["aguardando"]

    assert aguardando["total"] == 3
    assert [(s["numero"], s["empresa"]) for s in aguardando["ultimas"]] == [(1, "Empresa Beta"), (3, "Empresa Alfa"), (2, "Empresa Alfa")]


def test_tela_do_painel_tem_coluna_de_senhas_aguardando(banco_teste):
    html = _cliente().get("/painel").get_data(as_text=True)

    assert 'id="tv-aguardando"' in html
    assert 'id="tv-total-aguardando"' in html
