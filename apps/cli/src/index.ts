import fs from "node:fs/promises";
import path from "node:path";
import {
  type FeedFetchOptions,
  LocketClient,
  LocketError,
  type LoginResult,
  normalizePhoneNumber,
  resolveFirebaseApiKey,
} from "@keepframe/core";
import { FileSessionStore, NodeHttpsTransport } from "@keepframe/core/node";
import { getPositiveIntFlag, getStringFlag, parseCliArgs } from "./args.ts";
import {
  type DiagnoseRow,
  formatDiagnoseReport,
  formatFeedTimeline,
  formatFriendsTable,
  formatTimestampLocal,
} from "./format.ts";
import { promptLine, promptPassword } from "./prompt.ts";

const HELP_TEXT = `
Keepframe - Core SDK Verification CLI

Usage:
  bun run cli <command> [options]

Commands:
  login      [--phone <09...|+84...>] [--email <email>] [--password <pw>] [--otp]
                                                       Sign in via Phone or Email
  whoami                                               Show signed-in user & token status
  friends    [--json <file>]                           List friends & pending requests
  feed       [--source auto|firestore|api]             View friends' historical feed
             [--friend <uid|@username>]
             [--limit <n>] [--pages <n>] [--json <file>]
  diagnose   [--limit <n>]                             Run 5-step live verification check
  logout                                               Remove local session file

Environment:
  KEEPFRAME_FIREBASE_API_KEY   Required Firebase client API key (or in .env)
  KEEPFRAME_SESSION_PATH       Session file path (default: ./.keepframe-session.json)
`.trim();

function createClient(): LocketClient {
  const sessionPath =
    process.env.KEEPFRAME_SESSION_PATH ||
    process.env.LOCKET_SESSION_PATH ||
    "./.keepframe-session.json";
  return new LocketClient({
    sessionStore: new FileSessionStore(sessionPath),
    transport: new NodeHttpsTransport(),
  });
}

async function loginWithPhoneFlow(
  client: LocketClient,
  rawPhone: string,
  explicitPassword: string | undefined,
  forceOtp: boolean,
): Promise<LoginResult> {
  const normalizedPhone = normalizePhoneNumber(rawPhone);
  console.log(`Normalized phone: ${normalizedPhone}`);

  if (forceOtp) {
    const sendRes = await client.auth.sendPhoneVerificationCode(normalizedPhone, {
      operation: "sign_in",
      usePasswordIfAvailable: false,
    });
    if (sendRes.method === "password") {
      console.log("Account uses password authentication. Please enter your password.");
      const pw = explicitPassword ?? (await promptPassword("Password: "));
      return client.auth.loginWithPhonePassword(normalizedPhone, pw);
    }
    console.log("SMS OTP requested. Check your phone.");
    const code = await promptLine("SMS OTP code: ");
    return client.auth.verifyPhoneCodeAndLogin(normalizedPhone, code);
  }

  const password =
    explicitPassword ?? (await promptPassword("Password (leave empty to request SMS OTP): "));

  if (password.length > 0) {
    return client.auth.loginWithPhonePassword(normalizedPhone, password);
  }

  const sendRes = await client.auth.sendPhoneVerificationCode(normalizedPhone, {
    operation: "sign_in",
    usePasswordIfAvailable: false,
  });
  if (sendRes.method === "password") {
    console.log("Server indicates this phone account requires a password.");
    const pw = await promptPassword("Password: ");
    return client.auth.loginWithPhonePassword(normalizedPhone, pw);
  }
  console.log("SMS OTP requested. Check your phone.");
  const code = await promptLine("SMS OTP code: ");
  return client.auth.verifyPhoneCodeAndLogin(normalizedPhone, code);
}

async function handleLogin(client: LocketClient, flags: Record<string, string | boolean>) {
  resolveFirebaseApiKey();

  const flagPhone = getStringFlag(flags, "phone") ?? process.env.LOCKET_PHONE;
  const flagEmail = getStringFlag(flags, "email") ?? process.env.LOCKET_EMAIL;
  const explicitPassword = getStringFlag(flags, "password") ?? process.env.LOCKET_PASSWORD;
  const forceOtp = flags.otp === true;

  let result: LoginResult;

  if (flagPhone) {
    result = await loginWithPhoneFlow(client, flagPhone, explicitPassword, forceOtp);
  } else if (flagEmail) {
    const password = explicitPassword ?? (await promptPassword("Password: "));
    result = await client.auth.login(flagEmail, password);
  } else {
    const identifier = await promptLine("Phone (e.g. 0912345678 / +84...) or Email: ");
    if (identifier.includes("@")) {
      const password = explicitPassword ?? (await promptPassword("Password: "));
      result = await client.auth.login(identifier, password);
    } else {
      result = await loginWithPhoneFlow(client, identifier, explicitPassword, forceOtp);
    }
  }

  console.log("Login OK!");
  console.log(`  UID      : ${result.uid}`);
  if (result.phone) {
    console.log(`  Phone    : ${result.phone}`);
  }
  if (result.email) {
    console.log(`  Email    : ${result.email}`);
  }
  console.log(`  ID Token : ${result.idTokenPreview}`);
  console.log(`  Expires  : ${new Date(result.expiresAtMs).toLocaleString()}`);

  try {
    const profile = await client.user.getProfile(result.uid);
    console.log(
      `  Profile  : ${profile.displayName}${profile.username ? ` (@${profile.username})` : ""}`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`  Profile  : (skipped: ${msg})`);
  }
}

async function handleWhoami(client: LocketClient) {
  const session = await client.session.getSession();
  if (!session) {
    console.error("Not logged in. Run: bun run cli login");
    process.exitCode = 1;
    return;
  }

  const token = await client.session.getValidIdToken();
  const updated = await client.session.getSession();
  const profile = await client.user.getProfile();
  const remainingMin = updated
    ? Math.max(0, Math.round((updated.expiresAtMs - Date.now()) / 60_000))
    : 0;

  console.log("Signed-in Account:");
  console.log(`  UID      : ${profile.uid}`);
  console.log(`  Name     : ${profile.displayName}`);
  console.log(`  Username : ${profile.username ? `@${profile.username}` : "(none)"}`);
  if (updated?.phone) {
    console.log(`  Phone    : ${updated.phone}`);
  }
  console.log(`  Email    : ${(profile.email ?? updated?.email) || "(none)"}`);
  console.log(`  Avatar   : ${profile.profilePictureUrl ?? "(none)"}`);
  console.log(`  Token    : ${token.slice(0, 18)}... (~${remainingMin}m remaining)`);
}

async function handleFriends(client: LocketClient, flags: Record<string, string | boolean>) {
  const [friends, requests] = await Promise.all([
    client.friends.listFriends(),
    client.friends.listFriendRequests(),
  ]);

  console.log(`Friends (${friends.length}):`);
  console.log(formatFriendsTable(friends));
  console.log(
    `\nPending requests: ${requests.incoming.length} incoming, ${requests.outgoing.length} outgoing`,
  );

  const jsonPath = getStringFlag(flags, "json");
  if (jsonPath) {
    await writeJsonFile(jsonPath, { friends, requests });
    console.log(`Saved JSON to ${path.resolve(jsonPath)}`);
  }
}

async function handleFeed(client: LocketClient, flags: Record<string, string | boolean>) {
  const sourceFlag = getStringFlag(flags, "source") ?? "auto";
  if (sourceFlag !== "auto" && sourceFlag !== "firestore" && sourceFlag !== "api") {
    throw new Error(`Invalid --source "${sourceFlag}". Expected: auto | firestore | api`);
  }

  const limit = getPositiveIntFlag(flags, "limit", 20);
  const maxPages = getPositiveIntFlag(flags, "pages", 5);
  const friendTarget = getStringFlag(flags, "friend");

  const options: FeedFetchOptions = {
    source: sourceFlag,
    limit,
    maxPages,
    hydrateAuthors: true,
  };

  if (friendTarget) {
    if (friendTarget.startsWith("@") || friendTarget.length < 24) {
      options.friendUsername = friendTarget.replace(/^@+/, "");
    } else {
      options.friendUid = friendTarget;
    }
  }

  const feed = await client.moments.getFeed(options);
  console.log(
    `Feed retrieved: ${feed.items.length} moment(s) | source=${feed.source} | pages=${feed.pagesFetched} | exhausted=${feed.exhausted}`,
  );
  if (feed.fallbackReason) {
    console.log(`Fallback note: ${feed.fallbackReason}`);
  }
  console.log("");
  console.log(formatFeedTimeline(feed.items));

  const jsonPath = getStringFlag(flags, "json");
  if (jsonPath) {
    await writeJsonFile(jsonPath, feed);
    console.log(`\nSaved JSON to ${path.resolve(jsonPath)}`);
  }
}

async function handleDiagnose(client: LocketClient, flags: Record<string, string | boolean>) {
  const limit = getPositiveIntFlag(flags, "limit", 10);
  const rows: DiagnoseRow[] = [];

  // 1. Config & Session / Token refresh
  const s1Start = Date.now();
  try {
    resolveFirebaseApiKey();
    const session = await client.session.getSession();
    if (!session) {
      rows.push({
        step: "1. Session & Token Refresh",
        status: "FAIL",
        latencyMs: Date.now() - s1Start,
        detail: "No local session found. Run: bun run cli login",
      });
      console.log(formatDiagnoseReport(rows));
      process.exitCode = 1;
      return;
    }
    const token = await client.session.getValidIdToken();
    rows.push({
      step: "1. Session & Token Refresh",
      status: "PASS",
      latencyMs: Date.now() - s1Start,
      detail: `uid=${session.uid}, token=${token.slice(0, 12)}...`,
    });
  } catch (err) {
    rows.push({
      step: "1. Session & Token Refresh",
      status: "FAIL",
      latencyMs: Date.now() - s1Start,
      detail: err instanceof Error ? err.message : String(err),
    });
    console.log(formatDiagnoseReport(rows));
    process.exitCode = 1;
    return;
  }

  // 2. Own Profile
  const s2Start = Date.now();
  try {
    const profile = await client.user.getProfile();
    rows.push({
      step: "2. Own Profile (fetchUserV2)",
      status: "PASS",
      latencyMs: Date.now() - s2Start,
      detail: `${profile.displayName} (@${profile.username ?? "none"})`,
    });
  } catch (err) {
    rows.push({
      step: "2. Own Profile (fetchUserV2)",
      status: "FAIL",
      latencyMs: Date.now() - s2Start,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 3. Friends List
  const s3Start = Date.now();
  try {
    const friends = await client.friends.listFriends();
    rows.push({
      step: "3. Friends List + Profiles",
      status: "PASS",
      latencyMs: Date.now() - s3Start,
      detail: `${friends.length} friend(s) loaded`,
    });
  } catch (err) {
    rows.push({
      step: "3. Friends List + Profiles",
      status: "FAIL",
      latencyMs: Date.now() - s3Start,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 4. Feed Strategy A: getLatestMomentV2
  const s4Start = Date.now();
  let apiCount = 0;
  try {
    const apiFeed = await client.moments.getFeedViaApi({ limit, maxPages: 2 });
    apiCount = apiFeed.items.length;
    const newest = apiFeed.items[0]?.createdAt ?? null;
    const oldest = apiFeed.items[apiFeed.items.length - 1]?.createdAt ?? null;
    rows.push({
      step: "4. Feed A (getLatestMomentV2)",
      status: apiCount > 0 ? "PASS" : "WARN",
      latencyMs: Date.now() - s4Start,
      detail: `${apiCount} items (${formatTimestampLocal(oldest)} .. ${formatTimestampLocal(newest)})`,
    });
  } catch (err) {
    rows.push({
      step: "4. Feed A (getLatestMomentV2)",
      status: "FAIL",
      latencyMs: Date.now() - s4Start,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 5. Feed Strategy B: Firestore Named DB `locket`
  const s5Start = Date.now();
  let fsCount = 0;
  try {
    const fsFeed = await client.moments.getFeedViaFirestore({ limit, maxPages: 2 });
    fsCount = fsFeed.items.length;
    const newest = fsFeed.items[0]?.createdAt ?? null;
    const oldest = fsFeed.items[fsFeed.items.length - 1]?.createdAt ?? null;
    rows.push({
      step: "5. Feed B (Firestore locket/history)",
      status: fsCount > 0 ? "PASS" : "WARN",
      latencyMs: Date.now() - s5Start,
      detail: `${fsCount} items (${formatTimestampLocal(oldest)} .. ${formatTimestampLocal(newest)})`,
    });
  } catch (err) {
    rows.push({
      step: "5. Feed B (Firestore locket/history)",
      status: apiCount > 0 ? "WARN" : "FAIL",
      latencyMs: Date.now() - s5Start,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  console.log(formatDiagnoseReport(rows));
  if (rows.some((r) => r.status === "FAIL")) {
    process.exitCode = 1;
  }
}

async function writeJsonFile(filePath: string, payload: unknown): Promise<void> {
  const resolved = path.resolve(filePath);
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(resolved, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

async function main() {
  const { command, flags } = parseCliArgs(process.argv.slice(2));
  if (flags.help || command === "help") {
    console.log(HELP_TEXT);
    return;
  }

  const client = createClient();

  switch (command) {
    case "login":
      await handleLogin(client, flags);
      break;
    case "whoami":
      await handleWhoami(client);
      break;
    case "friends":
      await handleFriends(client, flags);
      break;
    case "feed":
      await handleFeed(client, flags);
      break;
    case "diagnose":
      await handleDiagnose(client, flags);
      break;
    case "logout":
      await client.auth.logout();
      console.log("Logged out and cleared local session.");
      break;
    default:
      console.error(`Unknown command "${command}".\n`);
      console.log(HELP_TEXT);
      process.exitCode = 1;
      break;
  }
}

main().catch((err) => {
  if (err instanceof LocketError) {
    const statusLabel = err.statusCode !== undefined ? ` (HTTP ${err.statusCode})` : "";
    console.error(`[${err.code}]${statusLabel} ${err.message}`);
  } else if (err instanceof Error) {
    console.error(`Error: ${err.message}`);
  } else {
    console.error(`Error: ${String(err)}`);
  }
  process.exitCode = 1;
});
