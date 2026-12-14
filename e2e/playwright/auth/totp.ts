import { createHmac } from "node:crypto";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * RFC 6238 TOTP, matching what Microsoft Authenticator produces for an Entra
 * "authenticator app" method: HMAC-SHA1, 6 digits, 30-second step.
 */
const STEP_SECONDS = 30;
const DIGITS = 6;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const AUTH_DIR = path.resolve(process.cwd(), ".auth");

const base32Decode = (input: string): Buffer => {
  const clean = input.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) {
      throw new Error("The TOTP secret is not valid base32.");
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
};

export const generateTotp = (secret: string, now: number = Date.now()): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / STEP_SECONDS)));
  const hmac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return code.toString().padStart(DIGITS, "0");
};

const windowIndex = (now = Date.now()): number => Math.floor(now / 1000 / STEP_SECONDS);

const CLAIMS_DIR = path.join(AUTH_DIR, "totp-claims");
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Claim a window by CREATE-EXCLUSIVE file. Two processes in the same 30 s
 * window (serialized CI logins, concurrent shards) must never submit the same
 * code - Entra flags the second as a replay. The old read-modify-write of a
 * single totp-window.json was itself the race; per-window `wx` files are atomic.
 */
const claimWindow = async (window: number): Promise<boolean> => {
  await mkdir(CLAIMS_DIR, { recursive: true });
  try {
    await writeFile(path.join(CLAIMS_DIR, String(window)), String(process.pid), { flag: "wx" });
  } catch (error) {
    if ((error as { code?: string }).code === "EEXIST") return false;
    throw error;
  }
  // Opportunistic cleanup: claim files older than 2 steps are dead weight.
  try {
    const entries = await readdir(CLAIMS_DIR);
    await Promise.all(
      entries
        .filter((e) => /^\d+$/.test(e) && Number(e) < window - 2)
        .map((e) => rm(path.join(CLAIMS_DIR, e), { force: true })),
    );
  } catch {
    // Cleanup is best-effort; never fail a login over it.
  }
  return true;
};

/**
 * Generates a code with enough of its window left to survive being typed and
 * submitted. If the current window is about to roll over, or another process
 * already claimed it, waits for the next one. Claiming is atomic per window,
 * so serialized logins never trigger Entra's OTP replay protection.
 */
export const freshTotp = async (secret: string, minRemainingMs = 5_000): Promise<string> => {
  const stepMs = STEP_SECONDS * 1000;

  for (let rollovers = 0; rollovers < 6; rollovers++) {
    const remaining = stepMs - (Date.now() % stepMs);
    if (remaining < minRemainingMs) await sleep(remaining + 250);
    if (await claimWindow(windowIndex())) return generateTotp(secret);
    // Window already claimed elsewhere: wait for the rollover and try the next.
    await sleep(stepMs - (Date.now() % stepMs) + 250);
  }
  throw new Error(
    "TOTP: no unclaimed window within 6 rollovers - another process is consuming codes too fast; refusing to replay.",
  );
};
