#!/usr/bin/env python3
"""Gera, aplica e reverte a mudança de indicador no PBIP sintético de pagamentos."""
import argparse
from difflib import unified_diff
from importlib import import_module
import json
from pathlib import Path
from shutil import copytree

reconstruction = import_module("reconstruir-power-bi")
fixture = reconstruction.FIXTURE
assets = fixture.parent / "evolucao"
model_path = Path("piloto.SemanticModel/definition/tables/Pagamentos.tmdl")
report_path = Path("piloto.Report/definition")
card_path = report_path / "pages/pag/visuals/pagamentosMesAnterior/visual.json"


def json_file(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def prepare_project(output):
    output.mkdir(mode=0o700)
    (output / "piloto.pbip").write_bytes(fixture.read_bytes())
    copytree(assets / "modelo", output / "piloto.SemanticModel")
    copytree(fixture.parent / "piloto.Report", output / "piloto.Report")
    report = output / report_path
    schemas = "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/"
    json_file(report / "pages/pag/page.json", {
        "$schema": schemas + "page/2.0.0/schema.json", "name": "pag", "displayName": "Pagamentos",
        "displayOption": "FitToPage", "width": 1280, "height": 720,
    })
    json_file(report / "pages/pages.json", {
        "$schema": schemas + "pagesMetadata/1.0.0/schema.json", "pageOrder": ["pag"], "activePageName": "pag",
    })
    json_file(report / "version.json", {"$schema": schemas + "versionMetadata/1.0.0/schema.json", "version": "2.0.0"})
    json_file(report / "report.json", {
        "$schema": schemas + "report/1.0.0/schema.json", "layoutOptimization": "None",
        "themeCollection": {"baseTheme": {"name": "CY24SU06", "reportVersionAtImport": "5.55", "type": "SharedResources"}},
    })
    original_card = json.loads((assets / "cartao.json").read_text(encoding="utf-8"))
    original_card["name"] = "total"
    original_card["position"].update(x=32, z=0, tabOrder=0)
    binding = original_card["visual"]["query"]["queryState"]["Values"]["projections"][0]
    binding["field"]["Measure"]["Property"] = "Valor Pago"
    binding.update(queryRef="Pagamentos.Valor Pago", nativeQueryRef="Valor Pago")
    json_file(report / "pages/pag/visuals/total/visual.json", original_card)


def snapshot(root):
    return {path.relative_to(root): path.read_bytes() for path in root.rglob("*") if path.is_file()}


def diff(before, after):
    lines = []
    for path in sorted(before.keys() | after.keys()):
        left, right = before.get(path, b""), after.get(path, b"")
        if left != right:
            lines.extend(unified_diff(left.decode().splitlines(keepends=True), right.decode().splitlines(keepends=True),
                                      str(path) if path in before else "/dev/null",
                                      str(path) if path in after else "/dev/null"))
    return "".join(lines)


def run(output):
    output.mkdir(mode=0o700)
    project = output / "pbip"
    prepare_project(project)
    before = snapshot(project)
    reconstruction.generate(output / "baseline", project / "piloto.pbip")
    patch = (assets / "medida.tmdl").read_bytes()
    amended_model = before[model_path] + b"\n" + patch.split(b"\n", 1)[1]
    card = (assets / "cartao.json").read_bytes()
    (project / model_path).write_bytes(amended_model)
    (project / card_path).parent.mkdir()
    (project / card_path).write_bytes(card)
    after = snapshot(project)
    changes = {path for path in before.keys() | after.keys() if before.get(path) != after.get(path)}
    if changes != {model_path, card_path}:
        raise ValueError("A alteração sintética deve afetar somente a medida e o cartão.")
    (output / "mudanca.diff").write_text(diff(before, after), encoding="utf-8")
    copytree(project, output / "pbip-alterado")
    reconstruction.generate(output / "alterado", project / "piloto.pbip")

    if snapshot(project) != after:
        raise ValueError("A cópia mudou após a aplicação. Preserve o diff e revise antes de reverter.")
    (project / model_path).write_bytes(before[model_path])
    (project / card_path).unlink()
    (project / card_path).parent.rmdir()
    restored = snapshot(project)
    if restored != before:
        raise ValueError("A reversão não restaurou os arquivos originais.")
    (output / "reversao.diff").write_text(diff(after, restored), encoding="utf-8")
    reconstruction.generate(output / "revertido", project / "piloto.pbip")
    for query in ("validar-base.dax", "validar.dax"):
        (output / query).write_bytes((assets / query).read_bytes())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("saida", type=Path, help="Pasta nova para o PBIP sintético, os diffs e os kits.")
    run(parser.parse_args().saida)
