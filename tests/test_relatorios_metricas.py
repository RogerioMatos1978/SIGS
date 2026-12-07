# -*- coding: utf-8 -*-
"""
test_relatorios_metricas.py
===========================

Indicadores da tela de Relatórios (ver ``database.resumo_kpis_periodo``,
``database.listar_emissoes_por_dia`` e ``database.ranking_empresas_periodo``):

- "Atendidas" nunca inclui senhas canceladas, então a taxa de
  atendimento nunca passa de 100%.
- "Espera média" (emissão → 1ª chamada) e "Atendimento médio"
  (chamada → finalização) são medidas separadas.
- O gráfico por dia recebe os dias sem movimento com zero.
- O ranking por empresa respeita o filtro e usa o nome ATUAL da empresa.
"""

import database
from models import StatusSenha


def _definir_tempos(senha_id, emissao, chamada=None, finalizacao=None, status=None):
    """Força datas conhecidas em uma senha (e em seus eventos de chamada)."""
    with database.get_connection() as conexao:
        conexao.execute(
            "UPDATE senhas SET data_hora = ?, hora_chamada = COALESCE(?, hora_chamada), "
            "hora_finalizada = COALESCE(?, hora_finalizada), status = COALESCE(?, status) WHERE id = ?",
            (emissao, chamada, finalizacao, status, senha_id),
        )
        if chamada:
            conexao.execute("UPDATE eventos_chamada SET data_hora = ? WHERE senha_id = ?", (chamada, senha_id))
        conexao.commit()


def test_cancelada_apos_chamada_nao_conta_como_atendida(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    primeira = database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    database.chamar_proxima(guiche="Guichê 01", usuario="Atendente")
    database.chamar_proxima(guiche="Guichê 02", usuario="Atendente")
    # Dado legado: senha chamada e depois marcada como cancelada.
    _definir_tempos(primeira.id, "2026-12-01 10:00:00", status=StatusSenha.CANCELADA)

    kpis = database.resumo_kpis_periodo()

    assert kpis["emitidas"] == 1
    assert kpis["atendidas"] == 1
    assert kpis["canceladas"] == 1
    assert kpis["taxa_atendimento"] == 100.0


def test_espera_e_atendimento_medio_separados(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    senha = database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    database.chamar_proxima(guiche="Guichê 01", usuario="Atendente")
    database.finalizar_senha(senha.id)
    _definir_tempos(senha.id, "2026-12-01 10:00:00", "2026-12-01 10:05:00", "2026-12-01 10:15:00")

    kpis = database.resumo_kpis_periodo()

    assert kpis["espera_media_segundos"] == 300
    assert kpis["atendimento_medio_segundos"] == 600
    assert kpis["amostras_espera"] == 1
    assert kpis["amostras_atendimento"] == 1


def test_atendimento_medio_ignora_opcoes_fixas(banco_teste):
    fixa = next(e for e in database.listar_empresas() if e["nome"] == database.NOMES_EMPRESAS_FIXAS[0])
    database.criar_senha(empresa_id=fixa["id"], empresa=fixa["nome"], finalizar_imediatamente=True)

    kpis = database.resumo_kpis_periodo()

    assert kpis["atendidas"] == 1
    assert kpis["amostras_atendimento"] == 0
    assert kpis["amostras_espera"] == 0


def test_kpis_sem_dados_retornam_zero(banco_teste):
    kpis = database.resumo_kpis_periodo(inicio="2026-01-01", fim="2026-01-31")

    assert kpis == {
        "emitidas": 0,
        "atendidas": 0,
        "canceladas": 0,
        "taxa_atendimento": 0.0,
        "espera_media_segundos": 0,
        "atendimento_medio_segundos": 0,
        "amostras_espera": 0,
        "amostras_atendimento": 0,
    }


def test_por_dia_preenche_dias_vazios(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    a = database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    b = database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    _definir_tempos(a.id, "2026-12-01 09:00:00")
    _definir_tempos(b.id, "2026-12-03 09:00:00")

    por_dia = database.listar_emissoes_por_dia(inicio="2026-12-01", fim="2026-12-03")

    assert [item["dia"] for item in por_dia] == ["2026-12-01", "2026-12-02", "2026-12-03"]
    assert por_dia[1] == {"dia": "2026-12-02", "emitidas": 0, "atendidas": 0, "canceladas": 0}


def test_por_dia_limita_366_pontos(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    senha = database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    _definir_tempos(senha.id, "2026-12-31 09:00:00")

    por_dia = database.listar_emissoes_por_dia(inicio="2020-01-01", fim="2026-12-31")

    assert len(por_dia) == 366
    assert por_dia[-1]["dia"] == "2026-12-31"
    assert por_dia[-1]["emitidas"] == 1


def test_ranking_respeita_empresa_e_nome_atual(banco_teste):
    empresa_a = database.criar_empresa("Empresa A")
    empresa_b = database.criar_empresa("Empresa B")
    database.criar_senha(empresa_id=empresa_a.id, empresa=empresa_a.nome)
    database.criar_senha(empresa_id=empresa_b.id, empresa=empresa_b.nome)
    database.renomear_empresa(empresa_a.id, "Empresa A Renomeada")

    ranking = database.ranking_empresas_periodo(empresa_id=empresa_a.id)

    assert len(ranking) == 1
    assert ranking[0]["empresa_id"] == empresa_a.id
    assert ranking[0]["empresa"] == "Empresa A Renomeada"
    assert ranking[0]["emitidas"] == 1


def test_ranking_traz_taxa_e_tempos_por_empresa(banco_teste):
    empresa = database.criar_empresa("Empresa Alfa")
    senha = database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    database.chamar_proxima(guiche="Guichê 01", usuario="Atendente")
    database.finalizar_senha(senha.id)
    _definir_tempos(senha.id, "2026-12-01 10:00:00", "2026-12-01 10:02:00", "2026-12-01 10:12:00")

    item = next(i for i in database.ranking_empresas_periodo() if i["empresa_id"] == empresa.id)

    assert item["emitidas"] == 2
    assert item["atendidas"] == 1
    assert item["taxa_atendimento"] == 50.0
    assert item["espera_media_segundos"] == 120
    assert item["atendimento_medio_segundos"] == 600
