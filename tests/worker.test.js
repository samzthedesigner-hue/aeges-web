import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

const env = { ASSETS: { fetch: async () => new Response("asset") } };

test("health endpoint reports service identity", async () => {
  const response = await worker.fetch(new Request("https://browser.example/api/v1/health"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.service, "aeges-browser-api");
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("search endpoint redirects a bounded query to DuckDuckGo", async () => {
  const response = await worker.fetch(new Request("https://browser.example/api/v1/search?q=hello%20world"), env);
  assert.equal(response.status, 302);
  assert.equal(new URL(response.headers.get("location")).hostname, "duckduckgo.com");
  assert.equal(new URL(response.headers.get("location")).searchParams.get("q"), "hello world");
});

test("search endpoint rejects missing and oversized queries", async () => {
  const missing = await worker.fetch(new Request("https://browser.example/api/v1/search"), env);
  assert.equal(missing.status, 400);
  const long = await worker.fetch(new Request("https://browser.example/api/v1/search?q=" + "x".repeat(501)), env);
  assert.equal(long.status, 413);
});

test("API rejects cross-origin requests", async () => {
  const response = await worker.fetch(new Request("https://browser.example/api/v1/health", {
    headers: { Origin: "https://attacker.example" }
  }), env);
  assert.equal(response.status, 403);
});

test("unknown API routes return JSON 404", async () => {
  const response = await worker.fetch(new Request("https://browser.example/api/v1/unknown"), env);
  assert.equal(response.status, 404);
});

test("non-API requests are served as static assets", async () => {
  const response = await worker.fetch(new Request("https://browser.example/"), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "asset");
});

test("authentication routes fail closed when D1 is not configured", async () => {
  const response = await worker.fetch(new Request("https://browser.example/api/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "person@example.com", password: "correct horse battery" })
  }), env);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /database is not configured/i);
});

test("authentication routes reject cross-origin requests", async () => {
  const response = await worker.fetch(new Request("https://browser.example/api/v1/auth/login", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "content-type": "application/json" },
    body: JSON.stringify({ email: "person@example.com", password: "correct horse battery" })
  }), env);
  assert.equal(response.status, 403);
});
