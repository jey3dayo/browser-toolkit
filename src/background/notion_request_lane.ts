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
export type LaneOutcome<T> =
  | { abandoned: true }
  | { refused: NotionRatePause }
  | LaneTurn<T>;
export type NotionRequestPriority = "foreground" | "background";

type Waiting = {
  abandon: () => void;
  abandoned: () => boolean;
  priority: () => NotionRequestPriority;
  refuse: (pause: NotionRatePause) => void;
  send: () => Promise<void>;
};

type Lane = {
  draining: boolean;
  lastSentAt: number;
  pause: NotionRatePause | null;
  ready: Promise<void>;
  storageKey: Promise<string>;
  waiting: Waiting[];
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
    draining: false,
    lastSentAt: Number.NEGATIVE_INFINITY,
    pause: null,
    ready: Promise.resolve(),
    storageKey,
    waitedMs: 0,
    waiting: [],
  };
  lane.ready = storageKey
    .then(readStoredPause)
    .then((pause) => {
      lane.pause = pause;
    })
    .catch((error: unknown) => {
      warnStorageFailure("rate pause was not restored", error);
    });
  lanes.set(token, lane);
  return lane;
}

async function waitForTurn(lane: Lane): Promise<NotionRatePause | undefined> {
  const { pause } = lane;
  const pausedMs = pause ? pause.resumeAt - Date.now() : 0;
  if (pause && pausedMs > 0) {
    if (lane.waitedMs + pausedMs > AUTO_WAIT_LIMIT_MS) {
      return pause;
    }
    lane.waitedMs += pausedMs;
    await sleep(pausedMs);
  }
  const pacingMs = lane.lastSentAt + SEND_INTERVAL_MS - Date.now();
  if (pacingMs > 0) {
    await sleep(pacingMs);
  }
  return undefined;
}

async function sendTurn<T>(
  lane: Lane,
  turn: () => Promise<LaneTurn<T>>
): Promise<LaneTurn<T>> {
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

function dropAbandoned(lane: Lane): void {
  const kept: Waiting[] = [];
  for (const waiting of lane.waiting) {
    if (waiting.abandoned()) {
      waiting.abandon();
    } else {
      kept.push(waiting);
    }
  }
  lane.waiting = kept;
}

function takeNext(lane: Lane): Waiting | undefined {
  const foreground = lane.waiting.findIndex(
    ({ priority }) => priority() === "foreground"
  );
  return lane.waiting.splice(foreground === -1 ? 0 : foreground, 1).at(0);
}

async function drain(lane: Lane): Promise<void> {
  dropAbandoned(lane);
  if (lane.waiting.length === 0) {
    lane.draining = false;
    return;
  }
  const waitedBefore = lane.waitedMs;
  const refused = await waitForTurn(lane);
  dropAbandoned(lane);
  if (lane.waiting.length === 0) {
    lane.waitedMs = waitedBefore;
  }
  const next = takeNext(lane);
  if (next && refused) {
    next.refuse(refused);
  } else if (next) {
    await next.send();
  }
  return drain(lane);
}

export function runInNotionLane<T>(
  token: string,
  turn: () => Promise<LaneTurn<T>>,
  priority: () => NotionRequestPriority,
  abandoned: () => boolean
): Promise<LaneOutcome<T>> {
  const lane = lanes.get(token) ?? openLane(token);
  return new Promise((resolve, reject) => {
    lane.waiting.push({
      abandon: () => resolve({ abandoned: true }),
      abandoned,
      priority,
      refuse: (pause) => resolve({ refused: pause }),
      send: () => sendTurn(lane, turn).then(resolve, reject),
    });
    if (!lane.draining) {
      lane.draining = true;
      lane.ready.then(() => drain(lane));
    }
  });
}
