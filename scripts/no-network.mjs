/**
 * Preloaded into every test process by run-tests.mjs (node --import).
 *
 * `npm test` signed in to Garmin for real: tests started the HTTP server, asked
 * it for a watch card, and with no session the server logged in with the
 * suite's fake credentials. Each failed sign-in came from this machine's IP --
 * the same IP the live server signs in from -- and Garmin rate-limits sign-in.
 * A test that needs Garmin gets a stub. One that forgets fails here, before
 * any DNS lookup or connection, instead of spending that allowance.
 *
 * net, tls, the http(s) agents and fetch all open their sockets through
 * net.Socket.prototype.connect, so this one function covers every client.
 * Loopback stays open because the server tests talk to themselves on
 * 127.0.0.1, and so do pipes and unix sockets (a `path`).
 */
import net from "node:net";

const isLoopback = (host) =>
  host === "localhost" || host === "::1" || /^(::ffff:)?127(\.\d{1,3}){3}$/.test(host);

const connect = net.Socket.prototype.connect;

net.Socket.prototype.connect = function guardedConnect(...args) {
  // net.connect() passes its arguments on already normalized, as one array.
  const [options] = Array.isArray(args[0]) ? args[0] : net._normalizeArgs(args);
  const host = String(options.host || "localhost").toLowerCase();
  if (!options.path && !isLoopback(host)) {
    throw new Error(`tests must not reach the network: ${host}`);
  }
  return connect.apply(this, args);
};
