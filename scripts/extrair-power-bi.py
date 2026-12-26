#!/usr/bin/env python3
"""Extrai definições locais de PBIX/PBIT para um ZIP de trabalho."""
import argparse
from importlib import import_module
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZIP_DEFLATED, ZipFile

pbi = import_module("inspecionar-power-bi")


def safe_name(name):
    return (len(name) <= 768 and not re.search(r"[\\:\x00-\x1f]", name)
            and all(part and not part.startswith(".") and part == part.strip()
                    and not part.endswith(".")
                    and not re.fullmatch(r"(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?", part, re.I)
                    for part in name.split("/")))


def convert_command(args, directory):
    # The operator configures the executable. No command or flags come from the upload.
    env = {key: value for key, value in os.environ.items() if key in {
        "HOME", "USERPROFILE", "PATH", "SystemRoot", "WINDIR", "PROGRAMFILES",
        "PROGRAMFILES(X86)", "LOCALAPPDATA", "APPDATA", "TMP", "TEMP", "TMPDIR",
        "PBITOOLS_PbiInstallDir", "DOTNET_ROOT", "DOTNET_CLI_HOME",
    }}
    subprocess.run(args, check=True, timeout=120, cwd=directory, env=env,
                   stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def read_tmdl(model):
    if model.resolve() != model:
        raise ValueError("A saída do conversor contém um caminho indireto.")
    files = {}
    remaining = pbi.LIMIT
    for path in sorted(model.rglob("*.tmdl")):
        name = path.relative_to(model).as_posix()
        if not safe_name(name) or path.resolve() != path or not path.is_file() or len(files) >= 1000:
            raise ValueError("A saída TMDL contém um caminho ou volume incompatível.")
        data = pbi.read_limited(path, remaining)
        remaining -= len(data)
        files["modelo/tmdl/" + name] = data
    if not {"modelo/tmdl/database.tmdl", "modelo/tmdl/model.tmdl"} <= files.keys():
        raise ValueError("O conversor não retornou uma definição TMDL completa.")
    return files


def binary_tmdl(source, executable):
    with TemporaryDirectory(prefix="fabrica-tmdl-") as directory:
        output = Path(directory).resolve() / "extraido"
        convert_command([executable, "extract", str(source.absolute()), "-extractFolder",
                         str(output), "-modelSerialization", "Tmdl"], directory)
        return read_tmdl(output / "Model")


def json_tmdl(data, converter):
    with TemporaryDirectory(prefix="fabrica-tmdl-") as directory:
        root = Path(directory).resolve()
        source, output = root / "model.bim", root / "definition"
        source.write_bytes(json_bytes(pbi.json_object(data)))
        convert_command(["dotnet", str(converter), str(source), str(output)], directory)
        return read_tmdl(output)


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def editable_project(files):
    prefix = "relatorio/definition/"
    required = ("report.json", "version.json", "pages/pages.json")
    if not all(prefix + name in files for name in required):
        return None
    try:
        pages = pbi.json_object(files[prefix + "pages/pages.json"]).get("pageOrder")
        if (not isinstance(pages, list) or not pages or any(
            not isinstance(page, str) or not safe_name(page) or "/" in page or
            pbi.json_object(files[prefix + "pages/" + page + "/page.json"]).get("name") != page
            for page in pages
        )):
            return None
        for name in required[:2]:
            pbi.json_object(files[prefix + name])
    except (KeyError, ValueError):
        return None
    report_prefix = "projeto/Relatorio.Report/"
    model_prefix = "projeto/Relatorio.SemanticModel/"
    for path in list(files):
        if path.startswith((prefix, "relatorio/StaticResources/")):
            files[report_prefix + path.removeprefix("relatorio/")] = files.pop(path)
        elif path.startswith("modelo/tmdl/"):
            files[model_prefix + "definition/" + path.removeprefix("modelo/tmdl/")] = files.pop(path)
    files[report_prefix + "definition.pbir"] = json_bytes({
        "version": "4.0", "datasetReference": {"byPath": {"path": "../Relatorio.SemanticModel"}},
    })
    files[model_prefix + "definition.pbism"] = json_bytes({"version": "4.0", "settings": {}})
    project = "projeto/Relatorio.pbip"
    files[project] = json_bytes({"version": "1.0", "artifacts": [{"report": {"path": "Relatorio.Report"}}]})
    return project


def extract(source, destination):
    if any((parent / ".git").exists() for parent in destination.resolve().parents):
        raise ValueError("Escolha uma pasta de saída fora de um repositório Git.")
    if source.suffix.lower() not in {".pbix", ".pbit"}:
        raise ValueError("Escolha um PBIX ou PBIT.")
    parts, binary = pbi.local_parts(source, include_resources=True)
    files = {}
    report = "indisponível"
    model = "indisponível"
    pending = []
    tmsl = {}
    for name, data in parts.items():
        if not safe_name(name):
            raise ValueError("O pacote contém um caminho de definição incompatível.")
        if name in {"DataModelSchema", "model.bim", "definition/model.bim"}:
            pbi.json_object(data)
            files["modelo/" + name] = data
            tmsl[name] = data
            model = "TMSL/JSON"
        elif name != "Connections":
            files["relatorio/" + name] = data
    if any(name.startswith("definition/pages/") for name in parts):
        report = "PBIR"
    elif "Report/Layout" in parts or "report.json" in parts:
        report = "layout legado"
    if binary and model == "indisponível":
        executable = os.environ.get("FABRICA_POWERBI_PBITOOLS")
        if executable and source.suffix.lower() == ".pbix":
            try:
                files.update(binary_tmdl(source, executable))
                model = "TMDL"
            except (OSError, subprocess.SubprocessError, ValueError):
                pending.append("O extrator local não conseguiu serializar este modelo em TMDL.")
        else:
            pending.append("O modelo binário exige um extrator local compatível para gerar TMDL.")
    elif model == "indisponível" and pbi.has_remote_model(parts):
        pending.append("O modelo está no serviço. Use o link publicado com acesso autorizado.")
    if model == "TMSL/JSON":
        default = Path(__file__).resolve().parents[1] / ".fabrica/tmdl/Fabrica.Tmdl.dll"
        converter = Path(os.environ.get("FABRICA_POWERBI_TOM_DLL") or default).resolve()
        if len({pbi.definition_digest(pbi.json_object(data)) for data in tmsl.values()}) != 1:
            pending.append("Há definições semânticas diferentes no pacote. Confirme o modelo de origem.")
        elif converter.is_file():
            try:
                files.update(json_tmdl(next(iter(tmsl.values())), converter))
                model = "TMDL"
            except (OSError, subprocess.SubprocessError, ValueError):
                pending.append("O conversor TOM não conseguiu serializar a definição em TMDL.")
        else:
            pending.append("A definição JSON está disponível. Prepare o conversor TOM para gerar TMDL.")
    project = editable_project(files) if model == "TMDL" and report == "PBIR" else None
    if report != "PBIR":
        pending.append("Para preservar o layout na edição, obtenha o relatório em PBIR aprimorado.")
    elif model == "TMDL" and not project:
        pending.append("As definições PBIR de páginas ou do relatório estão incompletas. O projeto não foi montado.")
    if model == "indisponível" and not binary and not pbi.has_remote_model(parts):
        pending.append("Nenhuma definição semântica foi localizada.")
    manifest = {
        "versao": 1, "tipoEntrada": source.suffix[1:].upper(), "modelo": model, "relatorio": report,
        "arquivos": sorted(files), "pendencias": pending, "projetoPBIP": project,
        "politicaLayout": "Preservar o original. Alterar o relatório apenas mediante solicitação explícita.",
        "uso": "Abra a cópia PBIP e valide a atualização e os valores no Power BI." if project else "Revise as pendências para preparar a cópia editável.",
    }
    if len(files) > 2000 or sum(map(len, files.values())) > pbi.LIMIT:
        raise ValueError("O pacote de definições ultrapassa o limite de exportação.")
    if len({name.casefold() for name in files}) != len(files):
        raise ValueError("Há caminhos de definição que diferem apenas por maiúsculas e minúsculas.")
    with open(destination, "xb", opener=lambda path, flags: os.open(path, flags, 0o600)) as stream:
        with ZipFile(stream, "w", ZIP_DEFLATED) as package:
            package.writestr("manifesto.json", json.dumps(manifest, ensure_ascii=False, indent=2))
            for name, data in files.items():
                package.writestr(name, data)
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origem", type=Path)
    parser.add_argument("saida", type=Path)
    args = parser.parse_args()
    try:
        manifest = extract(args.origem, args.saida)
        print(json.dumps({"projetoPBIP": bool(manifest["projetoPBIP"])}))
    except (OSError, ValueError, BadZipFile, RuntimeError) as error:
        parser.exit(2, f"Falha na leitura: {error}\n")


if __name__ == "__main__":
    main()
