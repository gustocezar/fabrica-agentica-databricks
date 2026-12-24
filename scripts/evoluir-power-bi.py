#!/usr/bin/env python3
"""Edita uma cópia PBIP local ou executa o ensaio sintético de pagamentos."""
import argparse
from difflib import unified_diff
from importlib import import_module
import json
import os
import re
from pathlib import Path
from shutil import copytree, rmtree
from subprocess import run as command
from zipfile import ZIP_DEFLATED, ZipFile

from power_bi_tmdl import DECL, unquote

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
            patch = unified_diff(left.decode().splitlines(keepends=True), right.decode().splitlines(keepends=True),
                                 path.as_posix() if path in before else "/dev/null",
                                 path.as_posix() if path in after else "/dev/null",
                                 fromfiledate=" ", tofiledate=" ", lineterm="\n")
            for line in patch:
                lines.append(line if line.endswith("\n") else line + "\n\\ No newline at end of file\n")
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


def object_json(path):
    value = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(value, dict):
        raise ValueError("Esperado um objeto JSON no projeto ou na especificação.")
    return value


def project_folders(project):
    definition = object_json(project)
    reports = [item["report"]["path"] for item in definition.get("artifacts", []) if "report" in item]
    if len(reports) != 1:
        raise ValueError("Selecione um PBIP com um único relatório local.")
    report = project.parent / reports[0]
    if report.parent != project.parent or report.suffix.lower() != ".report" or report.is_symlink():
        raise ValueError("A pasta .Report precisa ser irmã do .pbip.")
    model_ref = object_json(report / "definition.pbir")["datasetReference"]["byPath"]["path"]
    model = project.parent / Path(model_ref).name
    if (Path(model_ref).as_posix() != "../" + model.name or model.suffix.lower() != ".semanticmodel"
            or model.is_symlink()):
        raise ValueError("O relatório precisa referenciar uma pasta .SemanticModel irmã.")
    if not (report / "definition" / "report.json").is_file() or (model / "model.bim").exists():
        raise ValueError("Use um projeto em PBIR aprimorado com modelo TMDL.")
    return report, model


def clean_project_files(directory, names):
    excluded_dirs = {".git", ".pbi", ".fabrica", ".venv", "node_modules"}
    excluded_files = {"localsettings.json", ".env", ".databrickscfg"}
    excluded = set()
    for name in names:
        path = Path(directory) / name
        lower = name.lower()
        if (lower in excluded_dirs or lower in excluded_files or lower.startswith(".env.")
                or path.suffix.lower() in {".abf", ".pbix", ".pbit"}):
            excluded.add(name)
            continue
        if path.is_symlink() or not (path.is_dir() or path.is_file()) or any(ord(c) < 32 for c in name):
            raise ValueError("O projeto contém um link, arquivo especial ou nome incompatível.")
    return excluded


def create_card(spec, page, visual_dir):
    card = object_json(assets / "cartao.json")
    position = spec["posicao"]
    keys = {"x", "y", "width", "height"}
    if (not isinstance(position, dict) or position.keys() != keys
            or any(type(position[key]) is not int or position[key] < 0 for key in keys)
            or not position["width"] or not position["height"]):
        raise ValueError("Informe x, y, width e height inteiros e dimensões positivas.")
    for axis, size in (("x", "width"), ("y", "height")):
        if isinstance(page.get(size), (int, float)) and position[axis] + position[size] > page[size]:
            raise ValueError("A posição do cartão excede o tamanho da página.")
    existing = [object_json(path) for path in visual_dir.glob("*/visual.json")]
    positions = [visual.get("position", {}) for visual in existing]
    for visual, occupied in zip(existing, positions):
        if visual.get("parentGroupName") or not all(type(occupied.get(key)) in (float, int) for key in keys):
            continue
        if all(position[axis] < occupied[axis] + occupied[size] and occupied[axis] < position[axis] + position[size]
               for axis, size in (("x", "width"), ("y", "height"))):
            raise ValueError("A posição do novo cartão sobrepõe um visual existente. Escolha uma área livre.")
    order = {field: max((p[field] for p in positions if type(p.get(field)) is int), default=-1) + 1
             for field in ("z", "tabOrder")}
    card.update(name=spec["cartao"], position={**position, **order})
    binding = card["visual"]["query"]["queryState"]["Values"]["projections"][0]
    measure = binding["field"]["Measure"]
    measure.update(Expression={"SourceRef": {"Entity": spec["tabela"]}}, Property=spec["medida"])
    binding.update(queryRef=spec["tabela"] + "." + spec["medida"], nativeQueryRef=spec["medida"])
    return card


def add_measure(table_file, spec):
    content = table_file.read_bytes()
    # Keep the project's line endings and all original bytes around the insertion.
    line_end = b"\r\n" if b"\r\n" in content else b"\n"
    lines = content.splitlines(keepends=True)
    for index, raw in enumerate(lines):
        declaration = DECL.fullmatch(raw.decode("utf-8-sig" if index == 0 else "utf-8").rstrip())
        if declaration and declaration[1] is None and declaration[2] == "table" and unquote(declaration[3]) == spec["tabela"]:
            if not raw.endswith(b"\n"):
                raise ValueError("A declaração da tabela precisa terminar com uma quebra de linha.")
            name = spec["medida"].replace("'", "''")
            block = [f"\tmeasure '{name}' = {spec['dax']}", f"\t\tformatString: {spec['formato']}", ""]
            value = line_end.join(line.encode("utf-8") for line in block)
            table_file.write_bytes(b"".join(lines[:index + 1]) + value + b"".join(lines[index + 1:]))
            return
    raise ValueError("A tabela precisa ter uma declaração principal em definition/tables.")


def patch_project(entry, spec_path, output):
    project = entry.resolve(strict=True)
    if project.suffix.lower() != ".pbip":
        raise ValueError("Informe o arquivo .pbip da pasta exportada.")
    spec = object_json(spec_path)
    for key in ("tabela", "medida", "dax", "formato"):
        value = spec.get(key)
        if (not isinstance(value, str) or not value.strip() or value.strip() != value
                or len(value) > (4000 if key == "dax" else 128)
                or any(ord(c) < 32 or c in "\u0085\u2028\u2029" for c in value) or value == "```"):
            raise ValueError("Informe tabela, medida, DAX em uma linha e formato válidos.")
    add_visual = any(key in spec for key in ("pagina", "cartao", "posicao"))
    if add_visual and ("posicao" not in spec or any(
        not isinstance(spec.get(key), str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", spec[key])
        for key in ("pagina", "cartao")
    )):
        raise ValueError("Para adicionar um cartão, informe a página, o ID PBIR e a posição.")

    output = output.parent.resolve(strict=True) / output.name
    if output.is_relative_to(project.parent):
        raise ValueError("Escolha uma saída fora da pasta do PBIP.")
    git_env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    git_env["LC_ALL"] = "C"
    git = command(["git", "rev-parse", "--is-inside-work-tree", "--is-bare-repository"],
                  cwd=output.parent, env=git_env, capture_output=True, text=True)
    if (git.returncode != 128 or "not a git repository" not in git.stderr):
        raise ValueError("Escolha uma pasta de saída fora de qualquer repositório Git.")

    report, model = project_folders(project)
    output.mkdir(mode=0o700)
    try:
        copy = output / "pbip-alterado"
        copy.mkdir(mode=0o700)
        (copy / project.name).write_bytes(project.read_bytes())
        for source in (report, model):
            copytree(source, copy / source.name, ignore=clean_project_files)
        generated_project = copy / project.name
        inventory = reconstruction.inspect_pbi.inspect(str(generated_project))
        model_inventory = inventory["modelo"]
        if not model_inventory:
            raise ValueError("O PBIP não contém um modelo TMDL reconhecido.")
        if any(m["medida"].casefold() == spec["medida"].casefold() for m in model_inventory["referencias_dax"]):
            raise ValueError("Já existe uma medida com esse nome. Escolha um nome novo.")
        target_files = []
        for path in (copy / model.name / "definition" / "tables").glob("*.tmdl"):
            for line in path.read_text(encoding="utf-8-sig").splitlines():
                declaration = DECL.fullmatch(line.rstrip())
                if declaration and declaration[1] is None and declaration[2] == "table" and unquote(declaration[3]) == spec["tabela"]:
                    target_files.append(path)
                    break
        if len(target_files) != 1:
            raise ValueError("Não foi possível identificar o arquivo TMDL único da tabela.")
        table_file = target_files[0]
        before = {table_file.relative_to(copy): table_file.read_bytes()}
        add_measure(table_file, spec)
        changed = [table_file]
        if add_visual:
            page = copy / report.name / "definition" / "pages" / spec["pagina"]
            visuals = page / "visuals"
            card = visuals / spec["cartao"] / "visual.json"
            if any(path.name.casefold() == spec["cartao"].casefold() for path in visuals.glob("*")):
                raise ValueError("O ID do cartão já existe nesta página.")
            card_data = create_card(spec, object_json(page / "page.json"), visuals)
            card.parent.mkdir(parents=True)
            json_file(card, card_data)
            changed.append(card)
        after = {path.relative_to(copy): path.read_bytes() for path in changed}
        inspected = reconstruction.inspect_pbi.inspect(str(generated_project))
        if add_visual and not any(field["pagina"] == spec["pagina"] and field["visual"] == spec["cartao"]
                                  and field["tabela"] == spec["tabela"] and field["campo"] == spec["medida"]
                                  and field["tipo"] == "Measure" for field in inspected["linhagem_visual"]):
            raise ValueError("O cartão gerado não referencia a medida esperada.")
        if not any(m["tabela"] == spec["tabela"] and m["medida"] == spec["medida"]
                   and m.get("assinatura") == reconstruction.inspect_pbi.definition_digest(spec["dax"])
                   for m in (inspected["modelo"] or {}).get("referencias_dax", [])):
            raise ValueError("A medida gerada não corresponde à expressão solicitada.")
        for name, old, new in (("mudanca.diff", before, after), ("reversao.diff", after, before)):
            (output / name).write_bytes(diff(old, new).encode("utf-8"))
        with ZipFile(output / "pbip-alterado.zip", "w", ZIP_DEFLATED) as archive:
            for path in sorted(copy.rglob("*")):
                if path.is_file():
                    archive.write(path, path.relative_to(copy).as_posix())
            for name in ("mudanca.diff", "reversao.diff"):
                archive.write(output / name, name)
    except Exception:
        rmtree(output)
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("saida", type=Path, help="Pasta nova de saída")
    parser.add_argument("--pbip", type=Path, help="Arquivo PBIP na pasta exportada")
    parser.add_argument("--mudanca", type=Path, help="Especificação JSON da medida e, opcionalmente, do cartão")
    args = parser.parse_args()
    if bool(args.pbip) != bool(args.mudanca):
        parser.error("Informe --pbip e --mudanca juntos.")
    try:
        if args.pbip:
            patch_project(args.pbip, args.mudanca, args.saida)
        else:
            run(args.saida)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(2, f"Falha na evolução: {error}\n")
