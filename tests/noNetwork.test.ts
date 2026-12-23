import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import net, { type AddressInfo } from "node:net";

/**
 * `npm test` signed in to Garmin for real. Tests start the HTTP server and ask
 * it for a watch card; with no session the server logged in with the suite's
 * fake credentials. Every run was a failed sign-in from this machine's IP, the
 * same IP the live server signs in from, and Garmin rate-limits sign-in.
 *
 * scripts/run-tests.mjs preloads scripts/no-network.mjs into every test
 * process. This file imports nothing from it on purpose: it fails when the
 * preload is missing, which is the regression that matters.
 *
 * 192.0.2.1 is TEST-NET-1 (RFC 5737), reserved and never routed, so even a
 * missing guard reaches no real machine.
 */
describe("the test network guard", () => {
  const refused = /tests must not reach the network: 192\.0\.2\.1/;

  it("refuses a connection to a host that is not this machine", async () => {
    const opened: Array<{ destroy: () => unknown }> = [];
    try {
      assert.throws(() => opened.push(net.connect({ host: "192.0.2.1", port: 443 })), refused);
      // garmin-connect signs in through axios, which is node:https.
      assert.throws(() => opened.push(https.get("https://192.0.2.1/")), refused);
      // The Anthropic SDK uses fetch, which opens its own sockets.
      await assert.rejects(fetch("http://192.0.2.1/"), (error: Error) =>
        refused.test(String(error.cause))
      );
    } finally {
      for (const socket of opened) {
        socket.destroy();
      }
    }
  });

  it("still lets a test reach a server on this machine", async () => {
    const server = http.createServer((_request, response) => response.end("ok"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}/`);
      assert.equal(await response.text(), "ok");
    } finally {
      server.close();
    }
  });
});
