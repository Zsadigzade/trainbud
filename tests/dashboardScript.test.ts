import { describe, it } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { DASHBOARD_SCRIPT } from "../src/dashboardScript.js";

// Just enough of a page to run the real client script: any selector finds an
// element, and only appended children can be searched for.
interface Fake {
  tag: string;
  textContent: string;
  children: Fake[];
  listeners: Record<string, () => void>;
  addEventListener(type: string, handler: () => void): void;
  querySelector(sel: string): Fake | null;
  [other: string]: unknown;
}

function element(tag = ""): Fake {
  const found = new Map<string, Fake>();
  let text = "";
  const el: Fake = {
    tag,
    children: [],
    listeners: {},
    classList: { add() {}, toggle() {} },
    content: { firstElementChild: { cloneNode: () => element() } },
    get textContent() { return text; },
    set textContent(value: string) { text = value; el.children = []; },
    addEventListener(type: string, handler: () => void) { el.listeners[type] = handler; },
    append(...nodes: Fake[]) { el.children.push(...nodes); },
    appendChild(node: Fake) { el.children.push(node); },
    setAttribute() {},
    getAttribute: () => null,
    querySelectorAll: () => [],
    querySelector(sel: string) {
      if (sel === "a") return el.children.find((c) => c.tag === "a") ?? null;
      const known = found.get(sel) ?? element();
      found.set(sel, known);
      return known;
    },
  };
  return el;
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

async function open() {
  const server = { pending: [] as { code: string; expires_in: number }[], status: 200, down: false };
  const seen = { reloads: 0, clock: 0, tick: () => {} };
  const document = Object.assign(element(), { documentElement: element(), createElement: element, hidden: false });
  vm.runInNewContext(DASHBOARD_SCRIPT, {
    document,
    location: { search: "", hash: "", reload: () => { seen.reloads += 1; } },
    addEventListener() {},
    scrollTo() {},
    URLSearchParams,
    Date: { now: () => seen.clock },
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: (fn: () => void) => { seen.tick = fn; },
    fetch: async () => {
      if (server.down) throw new Error("refused");
      const { status, pending } = server;
      return { ok: status === 200, status, json: async () => ({ pending, checks: [] }) };
    },
  });
  await settle();
  const comeBack = async () => {
    seen.clock += 700_000;
    document.listeners["visibilitychange"]?.();
    await settle();
  };
  return { server, seen, comeBack, $: (sel: string) => document.querySelector(sel)! };
}

describe("the dashboard's client script", () => {
  it("keeps the link of a waiting watch in place from poll to poll, so it keeps the focus", async () => {
    const page = await open();
    const line = page.$("#watch-wait");
    const poll = async () => { page.seen.tick(); await settle(); };

    page.server.pending = [{ code: "123456", expires_in: 300 }];
    await poll();
    const link = line.querySelector("a");
    assert.ok(link);
    await poll();
    assert.equal(line.querySelector("a"), link);

    page.server.pending = [];
    await poll();
    assert.equal(line.querySelector("a"), null);
    assert.equal(line.textContent, "No watch is waiting now.");
  });

  it("reloads on the way back only when the server answers, and says why it did not", async () => {
    const page = await open();
    const message = () => page.$(".toast").querySelector("span")!.textContent;

    page.server.down = true;
    await page.comeBack();
    assert.equal(page.seen.reloads, 0);
    assert.match(message(), /did not answer/);

    page.server.down = false;
    page.server.status = 401;
    await page.comeBack();
    assert.equal(page.seen.reloads, 0);
    assert.match(message(), /session ended/);

    page.server.status = 200;
    await page.comeBack();
    assert.equal(page.seen.reloads, 1);
  });
});
