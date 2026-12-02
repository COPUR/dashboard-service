FROM node:24.22.1-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:24.22.1-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY --from=build /app/dist ./dist
COPY --from=build /app/public ./public

ENV APP_HOST=0.0.0.0
ENV APP_PORT=8001
EXPOSE 8001

CMD ["node", "dist/server.js"]
