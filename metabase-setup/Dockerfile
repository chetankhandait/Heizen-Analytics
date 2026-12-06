# One-shot, idempotent Metabase bootstrap. No dependencies: Node 22 runs the TypeScript directly.
FROM node:22.23.5-alpine
WORKDIR /srv
COPY shared ./shared
COPY metabase-setup ./metabase-setup
USER node
CMD ["node", "--disable-warning=ExperimentalWarning", "metabase-setup/setup.ts"]
