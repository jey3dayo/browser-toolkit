import {
  NOTION_RATE_PAUSE_KEY_PREFIX,
  type NotionRatePause,
  safeParseNotionRatePause,
} from "@/schemas/notion_session";
import { toErrorMessage } from "@/utils/errors";
import { debugLogSilently } from "@/utils/ignore_rejection";
import { notionDigest } from "./notion_digest";

const SEND_INTERVAL_MS = 400;
const AUTO_WAIT_LIMIT_MS = 8000;

export type LaneTurn<T> = {
  pause?: NotionRatePause;
  succeeded: boolean;
  value: T;
};
export type LaneOutcome<T> = { refused: NotionRatePause } | LaneTurn<T>;

type Lane = {
  lastSentAt: number;
  pause: NotionRatePause | null;
  storageKey: Promise<string>;
  tail: Promise<unknown>;
  waitedMs: number;
};

const lanes = new Map<string, Lane>();

export function resetNotionRequestLanes(): void {
  lanes.clear();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function warnStorageFailure(message: string, error: unknown): void {
  debugLogSilently(
    "notion",
    message,
    { message: toErrorMessage(error, "storage") },
    "warn"
  );
}

async function readStoredPause(key: string): Promise<NotionRatePause | null> {
  try {
    const stored = await chrome.storage.session.get(key);
    return safeParseNotionRatePause(stored[key]);
  } catch (error) {
    warnStorageFailure("rate pause was not restored", error);
    return null;
  }
}

async function storePause(lane: Lane, pause: NotionRatePause): Promise<void> {
  try {
    await chrome.storage.session.set({ [await lane.storageKey]: pause });
  } catch (error) {
    warnStorageFailure("rate pause was not recorded", error);
  }
}

function openLane(token: string): Lane {
  const storageKey = notionDigest(["notion-rate-pause", token]).then(
    (digest) => `${NOTION_RATE_PAUSE_KEY_PREFIX}${digest}`
  );
  const lane: Lane = {
    lastSentAt: Number.NEGATIVE_INFINITY,
    pause: null,
    storageKey,
    tail: Promise.resolve(),
    waitedMs: 0,
  };
  lane.tail = storageKey.then(readStoredPause).then((pause) => {
    lane.pause = pause;
  });
  lanes.set(token, lane);
  return lane;
}

async function takeTurn<T>(
  lane: Lane,
  turn: () => Promise<LaneTurn<T>>
): Promise<LaneOutcome<T>> {
  const { pause } = lane;
  const pausedMs = pause ? pause.resumeAt - Date.now() : 0;
  if (pause && pausedMs > 0) {
    if (lane.waitedMs + pausedMs > AUTO_WAIT_LIMIT_MS) {
      return { refused: pause };
    }
    lane.waitedMs += pausedMs;
    await sleep(pausedMs);
  }
  const pacingMs = lane.lastSentAt + SEND_INTERVAL_MS - Date.now();
  if (pacingMs > 0) {
    await sleep(pacingMs);
  }
  lane.lastSentAt = Date.now();
  const taken = await turn();
  if (taken.pause) {
    lane.pause = taken.pause;
    await storePause(lane, taken.pause);
  }
  if (taken.succeeded) {
    lane.waitedMs = 0;
  }
  return taken;
}

export function runInNotionLane<T>(
  token: string,
  turn: () => Promise<LaneTurn<T>>
): Promise<LaneOutcome<T>> {
  const lane = lanes.get(token) ?? openLane(token);
  const run = () => takeTurn(lane, turn);
  const outcome = lane.tail.then(run, run);
  lane.tail = outcome;
  return outcome;
}
