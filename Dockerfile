FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts ./
COPY core core
COPY server server
COPY web web
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
# to read scanned PDFs
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-fas poppler-utils && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY package.json ./
COPY core core
COPY server server
RUN mkdir /data && chown node:node /data
USER node
ENV NODE_ENV=production DATA_DIR=/data HOST=0.0.0.0
VOLUME /data
EXPOSE 4210
HEALTHCHECK --interval=30s CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4210)).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server/index.ts"]
