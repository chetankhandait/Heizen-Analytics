# MCP server image. Launched per client session over stdio:
#   docker compose --profile tools run --rm -i -T mcp
FROM node:22.23.5-alpine
WORKDIR /srv/mcp
COPY mcp/package.json mcp/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY shared /srv/shared
COPY mcp/src ./src
USER node
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.ts"]
