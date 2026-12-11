// Run: node --test test_*.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession } from "./session.js";

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    get size() { return m.size; },
  };
}

const MIN = 60 * 1000;

test("key is readable right after setKey", () => {
  const s = createSession(fakeStorage(), () => 0);
  s.setKey("k");
  assert.equal(s.getKey(), "k");
});

test("key expires after 30 idle minutes and storage is wiped", () => {
  let t = 0;
  const storage = fakeStorage();
  const s = createSession(storage, () => t);
  s.setKey("k");
  t = 30 * MIN + 1;
  assert.equal(s.getKey(), null);
  assert.equal(storage.size, 0);
});

test("touch keeps the session alive", () => {
  let t = 0;
  const s = createSession(fakeStorage(), () => t);
  s.setKey("k");
  t = 29 * MIN;
  s.touch();
  t = 31 * MIN;
  assert.equal(s.getKey(), "k");
});

test("touch after the idle limit does not revive the session", () => {
  let t = 0;
  const s = createSession(fakeStorage(), () => t);
  s.setKey("k");
  t = 31 * MIN;
  s.touch(); // the click that starts the next action fires touch first
  assert.equal(s.getKey(), null);
});

test("clear removes the key", () => {
  const storage = fakeStorage();
  const s = createSession(storage, () => 0);
  s.setKey("k");
  s.clear();
  assert.equal(s.getKey(), null);
  assert.equal(storage.size, 0);
});

test("a fresh session restored from storage still honours the idle limit", () => {
  let t = 0;
  const storage = fakeStorage();
  createSession(storage, () => t).setKey("k");
  t = 31 * MIN;
  assert.equal(createSession(storage, () => t).getKey(), null);
});
