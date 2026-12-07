# Pinned manifest from docker-library/repo-info (2026-12-06); review/scan updates.
FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS build
WORKDIR /build
COPY scripts/build.js scripts/build.js
COPY index.html styles.css app.js intro.js crypto.js password-import.js gateway-client.js .nojekyll ./
COPY assets ./assets
RUN node scripts/build.js

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 VAULT_DB=/data/auth.sqlite VAULT_SERVER_KEY_FILE=/run/secrets/server_key
WORKDIR /app
COPY --from=build --chown=node:node /build/dist ./dist
COPY --chown=node:node server ./server
COPY --chown=node:node package.json ./
USER node
EXPOSE 3000
CMD ["node", "server/server.js"]
