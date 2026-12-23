FROM node:24-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git python3 tmux \
    && npm ci \
    && PLAYWRIGHT_BROWSERS_PATH=0 ./node_modules/.bin/playwright install --with-deps --only-shell chromium \
    && rm -rf /var/lib/apt/lists/* \
    && chown node:node /app

COPY --chown=node:node . .
ARG FABRICA_VERIFY_REVISION
ENV FABRICA_VERIFY_REVISION=${FABRICA_VERIFY_REVISION} \
    FABRICA_VERIFY_REQUIRE_TMUX=1

USER node
CMD ["npm", "run", "verify"]
