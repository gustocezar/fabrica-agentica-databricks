#!/bin/bash
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
cd -- "$(dirname -- "$0")" || exit 1
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo "Instale Node.js 24 LTS com npm e abra este arquivo novamente."
  read -r -p "Pressione Enter para fechar."
  exit 1
fi
if ! npm run iniciar; then
  read -r -p "Confira a mensagem acima e pressione Enter para fechar."
  exit 1
fi
