#!/usr/bin/env python3
"""Prepara os corpos REST do piloto sintético de Power BI sem contatar o Fabric."""
import argparse
from base64 import b64encode
from hashlib import sha256
from importlib import import_module
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID

evolution = import_module("evoluir-power-bi")

PHASES = {"baseline": "pbip", "alterado": "pbip-alterado", "revertido": "pbip"}


def part(path, content):
    return {"path": path, "payloadType": "InlineBase64", "payload": b64encode(content).decode("ascii")}


def definition(folder, extension, properties):
    paths = [folder / properties, *sorted((folder / "definition").rglob("*" + extension))]
    return {path.relative_to(folder).as_posix(): path.read_bytes() for path in paths}


def payload(display_name, files, format_name, create):
    body = {"definition": {"format": format_name, "parts": [part(name, content) for name, content in files.items()]}}
    if create:
        body["displayName"] = display_name
    return body


def prepare(output, model_id):
    output = output.resolve()
    if any((parent / ".git").exists() for parent in output.parents):
        raise ValueError("Escolha uma pasta de saída fora de um repositório Git.")
    planned = {}
    with TemporaryDirectory(prefix="fabrica-pbi-homologacao-") as temporary:
        root = Path(temporary) / "evolucao"
        evolution.run(root)
        for phase, project in PHASES.items():
            report, model = evolution.project_folders(root / project / "piloto.pbip")
            semantic = definition(model, ".tmdl", "definition.pbism")
            visual = definition(report, ".json", "definition.pbir")
            # The REST binding replaces the local PBIP path. The report layout is copied unchanged.
            binding = json.loads(visual["definition.pbir"])
            if model_id:
                binding["datasetReference"] = {"byConnection": {"connectionString": "semanticmodelid=" + str(model_id)}}
                visual["definition.pbir"] = json.dumps(binding).encode()
            create = phase == "baseline"
            planned[phase] = {
                "modelo.json": payload("Pagamentos sintéticos · homologação", semantic, "TMDL", create),
                **({"relatorio.json": payload("Pagamentos sintéticos · homologação", visual, "PBIR", create)} if model_id else {}),
            }
        queries = {phase: (root / ("validar.dax" if phase == "alterado" else "validar-base.dax")).read_bytes()
                   for phase in PHASES}
    output.mkdir(mode=0o700)
    manifest = {"versao": 1, "fixture": "pagamentos-sinteticos", "relatorioPreparado": bool(model_id), "fases": {}}
    for phase, bodies in planned.items():
        directory = output / phase
        directory.mkdir()
        evidence = {}
        for filename, body in bodies.items():
            encoded = (json.dumps(body, ensure_ascii=False, indent=2) + "\n").encode()
            (directory / filename).write_bytes(encoded)
            evidence[filename] = sha256(encoded).hexdigest()
        (directory / "validar.dax").write_bytes(queries[phase])
        evidence["validar.dax"] = sha256(queries[phase]).hexdigest()
        manifest["fases"][phase] = {"operacao": "criar" if phase == "baseline" else "atualizar definição", "sha256": evidence}
    evolution.json_file(output / "manifesto.json", manifest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("saida", type=Path, help="Pasta nova e privada")
    parser.add_argument("--modelo-id", type=UUID, help="ID do modelo sintético criado no workspace de homologação")
    args = parser.parse_args()
    if args.modelo_id is not None and not args.modelo_id.int:
        parser.error("Informe o ID real do modelo de homologação.")
    try:
        prepare(args.saida, args.modelo_id)
    except (OSError, ValueError, KeyError) as error:
        parser.exit(2, f"Falha ao preparar homologação: {error}\n")


if __name__ == "__main__":
    main()
