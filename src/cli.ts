import { Command, InvalidArgumentError } from "commander";
import { authenticateGarmin, clearStoredSession, sessionExists } from "./garmin/auth.js";
import { closeCache, getCache } from "./garmin/cache.js";
import { resetGarminClient } from "./garmin/client.js";
import { createMcpServer } from "./server.js";
import { createHttpMcpServer, getRemoteConnectorInstructions } from "./httpServer.js";
import { assertGarminCredentials, appConfig, assertApiKey, deprecatedEnvNames } from "./config.js";
import { DATA_DIR_NAME, LEGACY_DATA_DIR_NAME, migrateLegacyDataDir } from "./paths.js";
import { configureLogger, logger } from "./utils/logger.js";
import { MAX_RANGE_DAYS } from "./utils/helpers.js";
import { protectStdout } from "./utils/stdio.js";
import { packageVersion } from "./version.js";
import { runSetup } from "./setup.js";
import { withGarminClient } from "./garmin/client.js";
import { DEFAULT_SOURCES, ensureSleepStagesDerived, rederiveSleepFromArchive, runIngest } from "./history/ingest.js";
import { GarminApiError } from "./garmin/types.js";
import { startHistoryScheduler } from "./history/scheduler.js";
import {
  closeHistoryDb,
  historyStats,
  pruneRawPayloads,
  RAW_RETENTION_DAYS,
  RAW_REVISIONS_KEPT,
} from "./history/store.js";
import { describeFindingsCoverage, runDetectors } from "./detect/index.js";
import type { IngestSource } from "./history/schema.js";
import { printLiveCheckResults, runLiveCheck } from "./check.js";
import {
  getMasterKeyWatch,
  isMasterKeyWatchActive,
  listDeviceTokens,
  revokeAllDeviceTokens,
  revokeDeviceToken,
} from "./appDb.js";

// SECTION: Bootstrap
//
// Runs before every command. Moves pre-0.3.0 state out of `.garmin/` and warns
// once about renamed environment variables, so an existing install keeps its
// session, cache and watch pairing across the rename.

/**
 * A numeric option, or a clear refusal.
 *
 * Number.parseInt("abc") is NaN, and NaN flowed straight through: `--days abc`
 * printed "Backfilling NaN days", every date arithmetic produced Invalid Date,
 * and the run did nothing while reporting that it was working. `--delay-ms abc`
 * was worse -- a NaN delay is not a pause, so the throttle between Garmin
 * requests silently disappeared on the one command that makes hundreds of them.
 */
function positiveIntOption(name: string, min = 1, max = Number.MAX_SAFE_INTEGER) {
  return (value: string): number => {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
      throw new InvalidArgumentError(
        `${name} must be a whole number of at least ${min} and at most ${max}. Got "${value}".`
      );
    }
    return parsed;
  };
}

/**
 * Print a failure the way its cause deserves.
 *
 * A Garmin rate limit is an expected, actionable wait, and it was being reported
 * with `logger.error` plus a full stack trace — so the screen filled with a
 * kilobyte of Cloudflare JSON and a stack, and the one line that mattered ("wait
 * N seconds") was buried in the middle of it. That reads as a crash, and the
 * natural response to a crash is to run the command again, which is exactly the
 * behaviour that extends the block.
 */
function reportCliFailure(error: unknown, fallback: string): void {
  const rateLimited =
    error instanceof GarminApiError && error.statusCode === 429 ? error : null;

  if (rateLimited) {
    logger.warn({ retryAfterSeconds: rateLimited.retryAfterSeconds }, fallback);
    console.error("");
    console.error(rateLimited.message);
    console.error("Nothing was lost — every day already fetched is checkpointed.");
    return;
  }

  logger.error({ error }, fallback);
  console.error(error instanceof Error ? error.message : fallback);
}

function bootstrap(): void {
  // stdio transport speaks MCP on stdout — never print there.
  const notify = (message: string): void => {
    process.stderr.write(`${message}\n`);
  };

  try {
    const result = migrateLegacyDataDir();
    if (result.migrated) {
      notify(
        `Migrated ${result.movedEntries?.length ?? 0} item(s) from ${LEGACY_DATA_DIR_NAME}/ to ${DATA_DIR_NAME}/.`
      );
    }
  } catch (error) {
    notify(
      `Could not migrate ${LEGACY_DATA_DIR_NAME}/ to ${DATA_DIR_NAME}/: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
    notify(`Move the directory manually, or run "trainbud setup" to start fresh.`);
  }

  const deprecated = deprecatedEnvNames();
  if (deprecated.length > 0) {
    notify(
      `Deprecated environment variable(s) in use: ${deprecated.join(", ")}. ` +
        `These still work but were renamed to TRAINBUD_*; run "trainbud setup" to rewrite .env.`
    );
  }
}

// SECTION: CLI Commands

async function runStart(): Promise<void> {
  assertGarminCredentials();
  configureLogger(appConfig.logPath);

  // Stdout is the MCP channel from here on, and a dependency's `console.log`
  // lands on it. garmin-connect prints "login page title: ..." on every
  // re-login, which puts two lines of English in the middle of a JSON-RPC
  // stream and drops the client. See utils/stdio.ts.
  protectStdout();

  const server = createMcpServer();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, "Shutting down TrainBud server");
    await server.close();
    closeCache();
    process.exit(0);
  };

  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("exit", () => {
    closeCache();
  });

  await server.start();
}

async function runAuth(): Promise<void> {
  configureLogger(appConfig.logPath);
  clearStoredSession();
  resetGarminClient();
  await authenticateGarmin(true);
  console.log("Garmin authentication successful. Session saved.");
}

function runCacheClear(): void {
  const cache = getCache();
  const removed = cache.clear();
  console.log(`Cleared ${removed} cache entries.`);
}

async function runStatus(): Promise<void> {
  const cache = getCache();
  const cacheStats = cache.stats();

  console.log("TrainBud status");
  console.log(`Session: ${sessionExists() ? "present" : "missing"}`);
  console.log(`Cache entries: ${cacheStats.entries}`);
  console.log(`Expired cache entries: ${cacheStats.expiredEntries}`);

  const history = historyStats();
  const span =
    history.oldestDate && history.newestDate
      ? `${history.oldestDate} to ${history.newestDate}`
      : "empty — run `trainbud backfill`";

  console.log(`History span: ${span}`);
  console.log(`History measurements: ${history.metricRows}`);
  console.log(`History raw payloads: ${history.rawRows}`);
  console.log(`History activities: ${history.activityRows}`);
  if (history.emptyDays > 0) {
    // Almost always days before the watch was bought. Reported so a small span
    // reads as "that is all Garmin has" rather than as a broken backfill.
    console.log(`Days Garmin had no data for: ${history.emptyDays}`);
  }
  closeHistoryDb();
}

async function runPrune(retentionDays: number): Promise<void> {
  const before = historyStats();
  const result = pruneRawPayloads(undefined, retentionDays);
  const after = historyStats();

  console.log("TrainBud prune — raw payload archive only");
  console.log(`Dropped for being older than ${retentionDays} days: ${result.agedOut}`);
  console.log(
    `Dropped for being past revision ${RAW_REVISIONS_KEPT} of a day: ${result.supersededRevisions}`
  );
  console.log(`Raw payloads: ${before.rawRows} → ${after.rawRows}`);
  console.log(
    `Measurements and activities untouched: ${after.metricRows} measurements, ${after.activityRows} activities.`
  );
  closeHistoryDb();
}

async function runFindings(): Promise<void> {
  const result = runDetectors();

  if (!result.coverage.ready) {
    // Shared with the MCP tool and the watch prompt. Written here once, this
    // surface printed "74 of the 14 days needed" on a 74-day store for as long
    // as the stale case existed.
    const coverage = describeFindingsCoverage(result.coverage);
    console.log(coverage.detail);
    if (coverage.fix) {
      console.log(coverage.fix);
    }
    closeHistoryDb();
    return;
  }

  console.log(`TrainBud findings — ${result.coverage.days} days of history`);
  console.log("");

  if (result.findings.length === 0 && result.muted.length === 0) {
    console.log("Nothing stands out against your own baselines.");
    closeHistoryDb();
    return;
  }

  if (result.findings.length === 0) {
    // Never the bare "nothing stands out" while something is being held back.
    console.log("Nothing stands out that you have not already explained.");
    console.log("");
  }

  for (const finding of result.findings) {
    console.log(`[${finding.severity}] ${finding.headline}`);
    console.log(`  ${finding.detail}`);
    console.log(`  Rule: ${finding.why}`);
    console.log("");
  }

  if (result.muted.length > 0) {
    console.log(`Muted (${result.muted.length}):`);
    for (const finding of result.muted) {
      console.log(`  ${finding.headline}`);
      console.log(`    you logged: ${finding.mutedBy.text}`);
    }
    console.log("");
  }

  console.log("General training guidance only. Not medical advice.");
  closeHistoryDb();
}

async function runBackfill(options: {
  days?: number;
  delayMs?: number;
  source?: string[];
  capture?: string;
  earlyStop?: boolean;
}): Promise<void> {
  assertGarminCredentials();

  const sources = options.source?.length
    ? options.source.map((name) => {
        if (!DEFAULT_SOURCES.includes(name as IngestSource)) {
          throw new Error(
            `Unknown source "${name}". Choose from: ${DEFAULT_SOURCES.join(", ")}`
          );
        }
        return name as IngestSource;
      })
    : DEFAULT_SOURCES;

  const days = options.days ?? MAX_RANGE_DAYS;
  const delayMs = options.delayMs ?? 1000;

  console.log(
    `Backfilling ${days} days from ${sources.length} sources, ${delayMs}ms apart.`
  );
  console.log("Safe to interrupt — every day is checkpointed and the next run resumes.");
  if (options.capture) {
    console.log(`Capturing redacted responses to ${options.capture} — read them before committing.`);
  }
  console.log("");

  const result = await withGarminClient(async (client) =>
    runIngest(client, {
      days,
      delayMs,
      sources,
      captureDir: options.capture,
      stopAfterEmptyDays: options.earlyStop === false ? 0 : undefined,
      onProgress: (progress) => {
        // One line per day so an hour-long run is legible and a stall is
        // obvious. This is the only feedback the user gets while it walks a
        // year.
        console.log(
          `[${progress.done}/${progress.total}] ${progress.source} ${progress.date} — ${progress.outcome}`
        );
      },
    })
  );

  console.log("");
  console.log(
    `Done. ${result.fetched} fetched, ${result.errors} failed, ${result.skipped} skipped.`
  );
  if (result.stoppedBy === "rate_limit") {
    console.log("");
    console.log("Garmin rate limited this run, so it stopped rather than making");
    console.log("hundreds more requests that could not have succeeded. Wait a few");
    console.log("minutes and run it again — every day already fetched is checkpointed.");
  } else if (result.errors > 0) {
    console.log("Failed days are retried on the next run, or a day later if an earlier run already got an answer.");
  }
  closeHistoryDb();
}

async function runCheck(): Promise<void> {
  const results = await runLiveCheck();
  printLiveCheckResults(results);

  if (results.some((result) => !result.ok)) {
    process.exitCode = 1;
  }
}

async function runServe(): Promise<void> {
  assertGarminCredentials();
  assertApiKey();

  const server = createHttpMcpServer();

  // Catch up on start, then hourly while this process lives. Garmin retains
  // the history, so a machine that was off overnight loses nothing -- the gap
  // is simply the next run's work.
  let stopHistory: (() => void) | null = null;

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, "Shutting down TrainBud HTTP server");
    stopHistory?.();
    closeHistoryDb();
    await server.close();
    process.exit(0);
  };

  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });

  await server.start();

  // Once per database, on the first start of a build that stores sleep stages:
  // the history already on disk gets its deep/REM/awake measurements from the
  // raw archive, with no request to Garmin. A failure here costs the sleep
  // breakdown and nothing else, so it must not stop the server.
  try {
    const nights = ensureSleepStagesDerived();
    if (nights > 0) {
      logger.info({ nights }, "Derived sleep stages from the raw archive");
    }
  } catch (error) {
    logger.warn({ error }, "Could not derive sleep stages from the raw archive");
  }

  stopHistory = startHistoryScheduler();

  console.log(`TrainBud HTTP MCP server running at http://${appConfig.mcpHost}:${appConfig.mcpPort}/mcp`);
  console.log(`Health check: http://${appConfig.mcpHost}:${appConfig.mcpPort}/health`);
  console.log("");
  console.log(getRemoteConnectorInstructions(`https://your-tunnel-url.example.com`));
}

export function createCliProgram(): Command {
  const program = new Command();

  program.hook("preAction", () => {
    bootstrap();
  });

  program
    .name("trainbud")
    .description("TrainBud — MCP server for Garmin Connect fitness data")
    .version(packageVersion);

  program
    .command("start")
    .description("Start the MCP server using stdio transport")
    .action(async () => {
      try {
        await runStart();
      } catch (error) {
        logger.error({ error }, "Failed to start MCP server");
        process.exitCode = 1;
      }
    });

  program
    .command("auth")
    .description("Force Garmin re-authentication")
    .action(async () => {
      try {
        await runAuth();
      } catch (error) {
        logger.error({ error }, "Garmin authentication failed");
        console.error(error instanceof Error ? error.message : "Authentication failed");
        process.exitCode = 1;
      }
    });

  const cacheCommand = program.command("cache").description("Manage local cache");

  cacheCommand
    .command("clear")
    .description("Clear all cached Garmin data")
    .action(() => {
      try {
        runCacheClear();
      } catch (error) {
        logger.error({ error }, "Failed to clear cache");
        process.exitCode = 1;
      }
    });

  program
    .command("serve")
    .description("Start remote MCP server (Streamable HTTP) for web AI connectors")
    .option("-p, --port <number>", "HTTP port", positiveIntOption("--port"))
    .option("-H, --host <host>", "Bind host")
    .action(async (options: { port?: number; host?: string }) => {
      try {
        if (options.port) {
          process.env.TRAINBUD_PORT = String(options.port);
        }
        if (options.host) {
          process.env.TRAINBUD_HOST = options.host;
        }
        await runServe();
      } catch (error) {
        logger.error({ error }, "Failed to start HTTP MCP server");
        console.error(error instanceof Error ? error.message : "Failed to start HTTP MCP server");
        process.exitCode = 1;
      }
    });

  program
    .command("backfill")
    .description("Fetch Garmin history into the local store — resumable, safe to interrupt")
    .option("-d, --days <number>", "How many days back to fetch", positiveIntOption("--days", 1, MAX_RANGE_DAYS))
    .option("--delay-ms <number>", "Delay between requests", positiveIntOption("--delay-ms", 0))
    .option(
      "-s, --source <name>",
      "Limit to one source (repeatable)",
      (value: string, previous: string[] = []) => [...previous, value]
    )
    .option("--capture <dir>", "Also write each redacted response there, as a test fixture")
    .option(
      "--no-early-stop",
      "Keep asking past a long run of empty days instead of assuming the record has run out"
    )
    .action(async (options: {
      days?: number;
      delayMs?: number;
      source?: string[];
      capture?: string;
      earlyStop?: boolean;
    }) => {
      try {
        await runBackfill(options);
      } catch (error) {
        reportCliFailure(error, "Backfill failed");
        process.exitCode = 1;
      }
    });

  program
    .command("rederive")
    .description("Rebuild sleep measurements (including deep, REM and awakenings) from the local raw archive, with no Garmin requests")
    .action(() => {
      try {
        const nights = rederiveSleepFromArchive();
        console.log(`Re-derived ${nights} night(s) of sleep from the raw archive.`);
        closeHistoryDb();
      } catch (error) {
        reportCliFailure(error, "Re-derive failed");
        process.exitCode = 1;
      }
    });

  program
    .command("findings")
    .description("Show what stands out in your history, against your own baselines")
    .action(async () => {
      try {
        await runFindings();
      } catch (error) {
        logger.error({ error }, "Failed to compute findings");
        console.error(error instanceof Error ? error.message : "Failed to compute findings");
        process.exitCode = 1;
      }
    });

  program
    .command("setup")
    .description("Interactive first-time setup — credentials, auth, and MCP client config")
    .action(async () => {
      try {
        await runSetup();
      } catch (error) {
        logger.error({ error }, "Setup failed");
        console.error(error instanceof Error ? error.message : "Setup failed");
        process.exitCode = 1;
      }
    });

  program
    .command("check")
    .description("Run live diagnostics against all TrainBud tools")
    .action(async () => {
      try {
        await runCheck();
      } catch (error) {
        reportCliFailure(error, "Live check failed");
        process.exitCode = 1;
      }
    });

  // Separate from `check`, which exercises the Garmin tools. This asks the one
  // question `check` cannot: what would the watch see if it called right now.
  // The -400 report took days partly because every diagnostic ran on this
  // machine, where everything was genuinely healthy; the broken hop was the one
  // nothing looked at from the outside.
  program
    .command("doctor")
    .description("Check what the watch would see: public URL, AI key, history depth")
    .action(async () => {
      try {
        const { checkState, runSelfTest } = await import("./selfTest.js");
        const result = await runSelfTest();

        const MARKS = { ok: "✓", warning: "!", failed: "✗" } as const;

        console.log("");
        console.log("TrainBud doctor");
        console.log("");
        for (const check of result.checks) {
          const mark = MARKS[checkState(check)];
          console.log(`  ${mark}  ${check.name}`);
          console.log(`     ${check.detail}`);
          if (check.fix) {
            console.log(`     → ${check.fix}`);
          }
          console.log("");
        }

        if (!result.ok) {
          process.exitCode = 1;
        }
      } catch (error) {
        logger.error({ error }, "Doctor failed");
        console.error(error instanceof Error ? error.message : "Doctor failed");
        process.exitCode = 1;
      }
    });

  program
    .command("prune")
    .description("Bound the raw payload archive. Never touches measurements or activities.")
    .option(
      "--days <number>",
      `Drop raw payloads older than this many days (default ${RAW_RETENTION_DAYS})`,
      String(RAW_RETENTION_DAYS)
    )
    .action(async (options: { days?: string }) => {
      try {
        const days = Number(options.days);
        if (!Number.isFinite(days) || days < 1) {
          console.error(`--days must be a positive number, got "${options.days}".`);
          process.exitCode = 1;
          return;
        }
        await runPrune(Math.floor(days));
      } catch (error) {
        logger.error({ error }, "Prune failed");
        console.error(error instanceof Error ? error.message : "Prune failed");
        process.exitCode = 1;
      }
    });

  // Revoking a watch used to mean rotating TRAINBUD_API_KEY, which logged out
  // the dashboard and every MCP client at the same time -- and, until watch
  // 2.0.2, left the watch holding a dead key it would not replace. A paired
  // watch now carries a token of its own, and this is where it is taken away.
  const devicesCommand = program.command("devices").description("List and revoke paired watches");

  devicesCommand
    .command("list", { isDefault: true })
    .description("Show paired watches, newest first")
    .action(() => {
      const devices = listDeviceTokens();
      // A watch paired before 0.5.2 has no row here at all, so an empty list
      // used to print "No paired watches" while one sat on a wrist syncing.
      // The server writes down the master key turning up on a watch route
      // precisely so this command can say so instead of showing nothing.
      const legacy = isMasterKeyWatchActive() ? getMasterKeyWatch() : null;

      if (devices.length === 0 && !legacy) {
        console.log("No paired watches. Pair one from the watch app's setup screen.");
        return;
      }
      for (const device of devices) {
        const created = new Date(device.created_at * 1000).toISOString().slice(0, 10);
        const seen = device.last_seen_at
          ? new Date(device.last_seen_at * 1000).toISOString().slice(0, 16).replace("T", " ")
          : "never";
        console.log(`${String(device.id).padStart(3)}  ${device.label}  paired ${created}  last seen ${seen}`);
      }
      if (legacy) {
        const seen = new Date(legacy.last_seen_at * 1000).toISOString().slice(0, 16).replace("T", " ");
        const build = legacy.build ? ` build ${legacy.build}` : "";
        if (devices.length > 0) console.log("");
        console.log(`  -  something on the MASTER KEY${build}  last seen ${seen}`);
        console.log("     A watch paired before 0.5.2 holds TRAINBUD_API_KEY itself.");
        console.log("     It cannot be revoked from here, and `trainbud rotate api-key`");
        console.log("     will stop it working. Re-pair it from the watch's setup screen");
        console.log("     and it becomes a row above, revocable on its own. Your own");
        console.log("     curl against /api/watch with the key looks the same from here.");
      }
    });

  devicesCommand
    .command("revoke [id]")
    .description("Revoke one paired watch, or --all of them")
    .option("--all", "Revoke every paired watch")
    .action((id: string | undefined, options: { all?: boolean }) => {
      if (options.all) {
        // Asked before the deletion: "Revoked 2 watches" while a third keeps
        // syncing on the master key is the most expensive kind of wrong answer
        // this command can give, because the reader stops looking.
        const legacy = isMasterKeyWatchActive();
        const count = revokeAllDeviceTokens();
        console.log(count === 0 ? "Nothing to revoke." : `Revoked ${count} watch${count === 1 ? "" : "es"}.`);
        if (legacy) {
          console.log("");
          console.log("NOT revoked: a watch holding the master key, which has no token to take");
          console.log("away. It keeps working. `trainbud devices list` shows when it last synced;");
          console.log("re-pair it, or rotate the key with `trainbud rotate api-key` to cut it off");
          console.log("along with every MCP client and the dashboard.");
        }
        return;
      }
      const numericId = Number(id);
      if (!id || !Number.isInteger(numericId)) {
        console.error("Pass the id from `trainbud devices list`, or --all.");
        process.exitCode = 1;
        return;
      }
      if (revokeDeviceToken(numericId)) {
        console.log(`Revoked ${numericId}. That watch will show "Watch not authorised" and can pair again.`);
      } else {
        console.error(`No paired watch with id ${numericId}.`);
        process.exitCode = 1;
      }
    });

  // SECTION: Secret rotation
  //
  // Before this existed, the only supported way to change the API key was to
  // re-run `trainbud setup` -- which rebuilds .env from a template and demands
  // the Connect password on the way through, so rotating one secret meant
  // re-authenticating another account. People hand-edited .env instead, and the
  // AI key ended up different in .env and in app.db with the stale one winning.
  const rotateCommand = program
    .command("rotate")
    .description("Replace a secret — in every place it is stored");

  rotateCommand
    .command("status", { isDefault: true })
    .description("Show which secrets are set, and whether their two homes agree")
    .action(async () => {
      const { describeSecretState } = await import("./rotate.js");
      const outcome = describeSecretState();
      console.log("");
      for (const line of outcome.lines) {
        console.log(line);
      }
      console.log("");
      if (!outcome.ok) {
        process.exitCode = 1;
      }
    });

  rotateCommand
    .command("api-key")
    .description("Replace TRAINBUD_API_KEY — the bearer token for /mcp and the dashboard")
    .option("--key <value>", "Use this key instead of generating one")
    .action(async (options: { key?: string }) => {
      const { rotateApiKey } = await import("./rotate.js");
      const outcome = rotateApiKey(options.key);
      console.log("");
      for (const line of outcome.lines) {
        console.log(line);
      }
      console.log("");
      if (!outcome.ok) {
        process.exitCode = 1;
      }
    });

  rotateCommand
    .command("ai-key")
    .description("Replace the AI provider key in BOTH .env and app.db, which drift apart otherwise")
    .option("--key <value>", "Use this key instead of prompting. Pass an empty string to remove it")
    .action(async (options: { key?: string }) => {
      const { promptAndRotateAiKey, rotateAiKey } = await import("./rotate.js");
      const outcome =
        options.key === undefined ? await promptAndRotateAiKey() : rotateAiKey(options.key);
      console.log("");
      for (const line of outcome.lines) {
        console.log(line);
      }
      console.log("");
      if (!outcome.ok) {
        process.exitCode = 1;
      }
    });

  rotateCommand
    .command("env-names")
    .description("Rewrite pre-0.3.0 variable names in .env to their current spellings")
    .action(async () => {
      const { upgradeEnvNames } = await import("./rotate.js");
      const outcome = upgradeEnvNames();
      console.log("");
      for (const line of outcome.lines) {
        console.log(line);
      }
      console.log("");
      if (!outcome.ok) {
        process.exitCode = 1;
      }
    });

  program
    .command("status")
    .description("Show session and cache status")
    .action(async () => {
      try {
        await runStatus();
      } catch (error) {
        logger.error({ error }, "Failed to read status");
        process.exitCode = 1;
      }
    });

  return program;
}
