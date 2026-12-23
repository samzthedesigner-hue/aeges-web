import test from "node:test";
import assert from "node:assert/strict";
import { normalizeAddress, safeTitle } from "../src/core.js";

test("normalizes an explicit HTTPS URL", () => {
  assert.equal(normalizeAddress("https://example.com/path"), "https://example.com/path");
});
test("adds HTTPS to a domain", () => {
  assert.equal(normalizeAddress("example.com"), "https://example.com/");
});
test("turns ordinary words into a search URL", () => {
  assert.equal(normalizeAddress("browser privacy settings", "https://browser.example"), "https://browser.example/api/v1/search?q=browser%20privacy%20settings");\n  assert.equal(normalizeAddress("browser privacy settings"), "https://duckduckgo.com/?q=browser%20privacy%20settings");
});
test("rejects unsupported schemes", () => {
  assert.equal(normalizeAddress("javascript:alert(1)"), null);
});
test("derives a readable host title", () => {
  assert.equal(safeTitle("https://www.example.com/page"), "example.com");
});
