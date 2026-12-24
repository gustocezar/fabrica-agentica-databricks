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


def binary_tmdl(source, executable):
    with TemporaryDirectory(prefix="fabrica-tmdl-") as directory:
        output = Path(directory).resolve() / "extraido"
        # The operator configures the executable. No command or arguments come from the upload.
        env = {key: value for key, value in os.environ.items() if key in {
            "HOME", "USERPROFILE", "PATH", "SystemRoot", "WINDIR", "PROGRAMFILES",
            "PROGRAMFILES(X86)", "LOCALAPPDATA", "APPDATA", "TMP", "TEMP", "TMPDIR",
            "PBITOOLS_PbiInstallDir", "DOTNET_ROOT",
        }}
        subprocess.run([executable, "extract", str(source.absolute()), "-extractFolder",
                        str(output), "-modelSerialization", "Tmdl"], check=True, timeout=120,
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                       cwd=directory, env=env)
        model = output / "Model"
        if model.resolve() != model:
            raise ValueError("A saída do extrator contém um caminho indireto.")
        files = {}
        remaining = pbi.LIMIT
        for path in sorted(model.rglob("*.tmdl")):
            name = path.relative_to(model).as_posix()
            if not safe_name(name) or path.resolve() != path or not path.is_file() or len(files) >= 1000:
                raise ValueError("A saída TMDL contém um caminho ou volume incompatível.")
            data = pbi.read_limited(path, remaining)
            remaining -= len(data)
            files["modelo/tmdl/" + name] = data
        # A directory of isolated snippets is not a complete serialized model.
        if not {"modelo/tmdl/database.tmdl", "modelo/tmdl/model.tmdl"} <= files.keys():
            raise ValueError("O extrator não retornou uma definição TMDL completa.")
        return files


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
    for name, data in parts.items():
        if not safe_name(name):
            raise ValueError("O pacote contém um caminho de definição incompatível.")
        if name in {"DataModelSchema", "model.bim", "definition/model.bim"}:
            pbi.json_object(data)
            files["modelo/" + name] = data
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
        pending.append("A definição JSON está disponível. Para edição em TMDL, converta a definição com TOM ou obtenha o PBIP no Power BI Desktop.")
    if report != "PBIR":
        pending.append("Para alterar visuais por código, obtenha o relatório em PBIR aprimorado.")
    if model == "indisponível" and not binary and not pbi.has_remote_model(parts):
        pending.append("Nenhuma definição semântica foi localizada.")
    manifest = {
        "versao": 1, "tipoEntrada": source.suffix[1:].upper(), "modelo": model, "relatorio": report,
        "arquivos": sorted(files), "pendencias": pending,
        "politicaLayout": "Preservar o original. Alterar o relatório apenas mediante solicitação explícita.",
        "uso": "Definições para revisão local. Para edição na Fábrica, use um PBIP completo com PBIR e TMDL.",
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origem", type=Path)
    parser.add_argument("saida", type=Path)
    args = parser.parse_args()
    try:
        extract(args.origem, args.saida)
    except (OSError, ValueError, BadZipFile, RuntimeError) as error:
        parser.exit(2, f"Falha na leitura: {error}\n")


if __name__ == "__main__":
    main()
