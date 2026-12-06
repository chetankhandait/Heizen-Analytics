# Build the React SPA, then run the small Node API that also serves it.
FROM node:22.23.5-alpine AS build
WORKDIR /srv/app
COPY app/package.json app/package-lock.json ./
RUN npm ci
COPY shared /srv/shared
COPY app ./
RUN npm run build

FROM node:22.23.5-alpine
ENV NODE_ENV=production
WORKDIR /srv/app
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY shared /srv/shared
COPY app/server ./server
COPY --from=build /srv/app/dist ./dist
USER node
EXPOSE 4000
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.ts"]
