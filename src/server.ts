import path from "node:path";
import { pathToFileURL } from "node:url";
import express from "express";
import cors from "cors";
import { createProxyMiddleware } from "http-proxy-middleware";
import dotenv from "dotenv";

dotenv.config();

export type DashboardEnv = {
  APP_HOST: string;
  APP_PORT: number;
  CORE_API_BASE_URL: string;
  PROXY_TIMEOUT_MS: number;
};

function normalizePort(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw ?? "");
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(Math.floor(parsed), 65535));
}

function loadEnv(): DashboardEnv {
  const CORE_API_BASE_URL = String(process.env.CORE_API_BASE_URL || "http://127.0.0.1:8000").trim();
  if (!/^https?:\/\//i.test(CORE_API_BASE_URL)) {
    throw new Error(`CORE_API_BASE_URL must be absolute http(s) URL. Received: ${CORE_API_BASE_URL}`);
  }

  return {
    APP_HOST: String(process.env.APP_HOST || "0.0.0.0").trim() || "0.0.0.0",
    APP_PORT: normalizePort(process.env.APP_PORT, 8001),
    CORE_API_BASE_URL,
    PROXY_TIMEOUT_MS: normalizePort(process.env.PROXY_TIMEOUT_MS, 30000),
  };
}

export function createApp(env: DashboardEnv) {
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: true, credentials: true }));

  app.use((request, reply, next) => {
    reply.setHeader("X-Content-Type-Options", "nosniff");
    reply.setHeader("X-Frame-Options", "DENY");
    reply.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.get("/health", (_request, reply) => {
    reply.json({
      status: "ok",
      service: "dashboard-service",
      coreApiBaseUrl: env.CORE_API_BASE_URL,
    });
  });

  app.use(
    "/api",
    createProxyMiddleware({
      target: env.CORE_API_BASE_URL,
      changeOrigin: true,
      pathRewrite: { "^/api": "" },
      proxyTimeout: env.PROXY_TIMEOUT_MS,
      timeout: env.PROXY_TIMEOUT_MS,
    }),
  );

  const staticRoot = path.resolve(process.cwd(), "public");
  app.use(express.static(staticRoot));

  app.get("/", (_request, reply) => {
    reply.redirect("/dashboard/");
  });

  return app;
}

export function startServer(env = loadEnv()) {
  const app = createApp(env);
  const server = app.listen(env.APP_PORT, env.APP_HOST, () => {
    // eslint-disable-next-line no-console
    console.log(`dashboard-service started on http://${env.APP_HOST}:${env.APP_PORT}`);
  });
  return { app, server, env };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  startServer();
}
