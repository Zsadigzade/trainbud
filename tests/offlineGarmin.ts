import os from "node:os";
import path from "node:path";
import fs from "node:fs";
// The runner preloads this too; here it covers a test file run on its own.
import "../scripts/no-network.mjs";
import type { GarminConnectInstance } from "../src/garmin/garminConnect.js";

const OFFLINE = "Garmin is out of reach in tests";

/**
 * Gives the Garmin client singleton a stand-in that fails every request.
 *
 * A test that starts the HTTP server reaches the tools, and the tools call
 * `withGarminClient` with the real authenticator. With the fake credentials
 * these tests set, every run signed in to Garmin for real. Once the singleton
 * holds this client nothing signs in, and every live fetch fails, so the routes
 * answer from stored history the way they do when Garmin is down.
 *
 * The error must not read like an auth failure ("401", "token" and so on):
 * `withGarminClient` answers those by signing in again with the real
 * authenticator.
 *
 * It also makes a file run on its own safe: an inherited data path outside the
 * temp directory is replaced, and inherited AI keys are blanked (blank, not
 * deleted, so `.env` cannot put them back).
 *
 * Call it after the test has set its environment, because the client module
 * reads the configuration when it is first imported.
 */
export async function stubOfflineGarmin(): Promise<void> {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "trainbud-offline-"));
  for (const [name, file] of [
    ["CACHE", "cache.db"],
    ["SESSION", "session.json"],
    ["LOG", "trainbud.log"],
  ]) {
    if (!process.env[`TRAINBUD_${name}_PATH`]?.startsWith(os.tmpdir())) {
      process.env[`TRAINBUD_${name}_PATH`] = path.join(scratch, file!);
    }
  }
  process.env.ANTHROPIC_API_KEY = "";
  process.env.GROQ_API_KEY = "";

  const { getGarminClient } = await import("../src/garmin/client.js");
  const offline = (): Promise<never> => Promise.reject(new Error(OFFLINE));
  const fail = (): never => {
    throw new Error(OFFLINE);
  };
  const client: GarminConnectInstance = {
    login: offline,
    loadToken: fail,
    exportToken: fail,
    getUserProfile: offline,
    getActivities: offline,
    getSleepData: offline,
    getHeartRate: offline,
    getDailyWeightData: offline,
    get: offline,
  };
  await getGarminClient(false, () => Promise.resolve(client));
}
