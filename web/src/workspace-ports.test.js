import test from "node:test";
import assert from "node:assert/strict";
import { portDraftError } from "./workspace-ports.js";

test("exports accept HTTP, TCP and UDP internal ports", () => {
 for (const protocol of ["HTTP", "TCP", "UDP"]) {
  assert.equal(portDraftError("my-app", protocol, "3000"), null);
 }
});

test("exports reject invalid or built-in ports and invalid names", () => {
 for (const port of ["", "0", "65536", "1.5", "abc", "2222", "7317"]) {
  assert.equal(portDraftError("app", "TCP", port).field, "internal_port");
 }
 for (const name of ["", "App", "bad/name", "a-", "a".repeat(41)]) {
  assert.equal(portDraftError(name, "HTTP", "80").field, "name");
 }
 assert.equal(portDraftError("app", "TPC", "80").field, "protocol");
});

test("exports reject duplicate names and enforce the per-workspace limit", () => {
 assert.equal(portDraftError("app", "HTTP", "80", [{ name: "app" }]).field, "name");
 const limit = portDraftError("app", "HTTP", "80", Array.from({ length: 16 }, (_, i) => ({ name: `app-${i}` })));
 assert.equal(limit.field, undefined);
 assert.match(limit.message, /16 exports/);
});
