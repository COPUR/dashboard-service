import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";

describe("dashboard-service", () => {
  const app = createApp({
    APP_HOST: "127.0.0.1",
    APP_PORT: 8001,
    CORE_API_BASE_URL: "http://127.0.0.1:8000",
    PROXY_TIMEOUT_MS: 30000,
  });

  it("returns health status", async () => {
    const response = await request(app).get("/health");
    expect(response.status).toBe(200);
    expect(response.body?.status).toBe("ok");
    expect(response.body?.service).toBe("dashboard-service");
  });

  it("redirects root to dashboard", async () => {
    const response = await request(app).get("/");
    expect(response.status).toBe(302);
    expect(response.headers.location).toBe("/dashboard/");
  });

  it("serves login page", async () => {
    const response = await request(app).get("/login/");
    expect(response.status).toBe(200);
    expect(response.text).toContain("Sign in to");
  });
});
