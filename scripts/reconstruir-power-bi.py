#!/usr/bin/env python3
"""Reconstrói o cartão do exemplo Power BI de pagamentos em três destinos."""
import argparse
from base64 import b64encode
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3

from importlib import import_module

inspect_pbi = import_module("inspecionar-power-bi")
ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = Path(__file__).with_name("power-bi")
FIXTURE = ROOT / "docs" / "exemplos" / "power-bi-pagamentos" / "piloto.pbip"


PREVIOUS = "Valor Pago no Mês Anterior"
PREVIOUS_DAX = "CALCULATE([Valor Pago], PREVIOUSMONTH(Calendario[Data]))"


def source_card(fixture):
    inventory = inspect_pbi.inspect(str(fixture))
    pages = inventory["paginas"]
    if len(pages) != 1 or len(pages[0]["visuais"]) not in (1, 2):
        raise ValueError("O piloto espera uma página com um ou dois cartões sintéticos.")
    page = pages[0]
    cards = {card["id"]: card for card in page["visuais"]}
    model = inspect_pbi.json_object(inspect_pbi.local_parts(fixture)[0]["model.bim"])["model"]
    measures = next({measure["name"]: measure["expression"] for measure in table["measures"]}
                    for table in model["tables"] if table["name"] == "Pagamentos")
    expected = {"total": ("Valor Pago", "SUM(Pagamentos[valor])")}
    if len(cards) == 2:
        expected["pagamentosMesAnterior"] = (PREVIOUS, PREVIOUS_DAX)
    if cards.keys() != expected.keys() or measures != dict(expected.values()):
        raise ValueError("O conjunto de cartões ou as fórmulas mudou. Revise o mapeamento sintético.")
    for card_id, (measure, _) in expected.items():
        if cards[card_id]["tipo"] != "card" or cards[card_id]["campos"] != [
            {"tabela": "Pagamentos", "campo": measure, "tipo": "Measure"}
        ]:
            raise ValueError("Vínculo de cartão sintético incompatível.")
    return page, cards["total"], "Valor Pago", len(cards) == 2


def lakeview(page, card, title, sql):
    field = "valor_pago"
    query = f"SELECT CAST(SUM(valor_centavos) / 100.0 AS DECIMAL(20, 2)) AS {field}\nFROM (\n{sql.rstrip()}\n) pagamentos_por_periodo"
    return {
        "datasets": [{"name": "pagamentos", "displayName": "Pagamentos sintéticos",
                      "queryLines": query.splitlines(keepends=True)}],
        "pages": [{"name": page["id"], "displayName": page["nome"], "pageType": "PAGE_TYPE_CANVAS",
                   "layout": [{"position": {"x": 0, "y": 0, "width": 3, "height": 3},
                               "widget": {"name": card["id"],
                                          "queries": [{"name": "main_query", "query": {
                                              "datasetName": "pagamentos", "disaggregated": False,
                                              "fields": [{"name": field, "expression": f"SUM(`{field}`)"}],
                                          }}],
                                          "spec": {"version": 2, "widgetType": "counter",
                                                   "encodings": {"value": {"fieldName": field, "displayName": title}},
                                                   "frame": {"showTitle": True, "title": title}}}}]}],
    }


def csp_hash(content):
    return b64encode(sha256(content.encode()).digest()).decode()


def offline(data):
    css = (TEMPLATES / "relatorio.css").read_text()
    html = (TEMPLATES / "offline.html").read_text()
    body = re.search(r"<script>([\s\S]*?)</script>", html)[1]
    script = body.replace("__DADOS__", json.dumps(data, ensure_ascii=True).replace("<", r"\u003c"))
    return (html.replace("<script>" + body + "</script>", "<script>" + script + "</script>")
            .replace("__CSS__", css).replace("__CSS_HASH__", csp_hash(css))
            .replace("__SCRIPT_HASH__", csp_hash(script)))


def generate(output, fixture=FIXTURE):
    page, card, measure, include_previous = source_card(fixture)
    sql = (TEMPLATES / "pagamentos.sql").read_text()
    with sqlite3.connect(":memory:") as conn:
        periods = dict(conn.execute(sql))
    snapshot = {"pagina": page["nome"], "medida": measure, "porPeriodo": periods,
                "totalCentavos": sum(periods.values())}
    if include_previous:
        snapshot["mesAnterior"] = {
            "medida": PREVIOUS,
            "porPeriodo": {month: periods.get((date.fromisoformat(month + "-01") - timedelta(days=1)).strftime("%Y-%m"))
                           for month in periods},
        }
    files = {
        "pagamentos.lvdash.json": json.dumps(lakeview(page, card, measure, sql), ensure_ascii=False, indent=2),
        "pagamentos.html": offline(snapshot),
        "react/dados.json": json.dumps(snapshot, ensure_ascii=False, indent=2),
        "react/index.html": (TEMPLATES / "react.html").read_text(),
        "react/main.jsx": (TEMPLATES / "main.jsx").read_text(),
        "react/relatorio.css": (TEMPLATES / "relatorio.css").read_text(),
    }
    output.mkdir(mode=0o700)
    (output / "react").mkdir()
    for name, contents in files.items():
        (output / name).write_text(contents, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("saida", type=Path, help="Caminho para uma pasta nova com os artefatos")
    args = parser.parse_args()
    try:
        generate(args.saida)
    except (OSError, ValueError, KeyError, StopIteration, sqlite3.Error) as error:
        parser.exit(2, f"Falha na reconstrução: {error}\n")
    print(args.saida.resolve())


if __name__ == "__main__":
    main()
