import {
  storageLocalGetTyped,
  storageLocalRemove,
  storageLocalSet,
} from "@/background/storage";
import {
  type ChatGptCredentials,
  type ChatGptSignInState,
  safeParseChatGptCredentials,
  safeParseChatGptSignInState,
} from "@/schemas/chatgpt";
import { ignoreRejection } from "@/utils/ignore_rejection";

const SIGN_IN_STATE_KEY = "chatgptSignIn";

export type ChatGptAuthState = {
  status: "signedOut" | "pending" | "signedIn" | "failed";
  email: string | null;
  errorMessage: string | null;
};

export let generation = 0;
let queue: Promise<unknown> = Promise.resolve();

export function invalidateSession(): void {
  generation += 1;
}

export function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = ignoreRejection(run, "session-queue");
  return run;
}

export async function readSignInState(): Promise<ChatGptSignInState | null> {
  const items = await chrome.storage.session.get(SIGN_IN_STATE_KEY);
  return safeParseChatGptSignInState(items[SIGN_IN_STATE_KEY]);
}

export async function writeSignInState(
  state: ChatGptSignInState
): Promise<void> {
  await chrome.storage.session.set({ [SIGN_IN_STATE_KEY]: state });
}

export async function clearSignInState(): Promise<void> {
  await chrome.storage.session.remove(SIGN_IN_STATE_KEY);
}

export async function readCredentials(): Promise<ChatGptCredentials | null> {
  const storage = await storageLocalGetTyped(["chatgptCredentials"]);
  return safeParseChatGptCredentials(storage.chatgptCredentials);
}

export async function ensureHostId(
  stored: string | undefined
): Promise<string> {
  if (stored) {
    return stored;
  }
  const hostId = `urn:uuid:${crypto.randomUUID()}`;
  await storageLocalSet({ chatgptHostId: hostId });
  return hostId;
}

type PersistResult =
  | { kind: "saved"; replaced: ChatGptCredentials | null }
  | { kind: "cancelled" }
  | { kind: "accountMismatch" };

export function persistSignedInCredentials(
  credentials: ChatGptCredentials,
  startGeneration: number
): Promise<PersistResult> {
  return exclusive(async () => {
    if (startGeneration !== generation) {
      return { kind: "cancelled" };
    }
    const storage = await storageLocalGetTyped([
      "chatgptClientSubject",
      "chatgptCredentials",
    ]);
    const knownSubject = storage.chatgptClientSubject;
    if (knownSubject !== undefined && knownSubject !== credentials.subject) {
      await storageLocalRemove(["chatgptClientId", "chatgptClientSubject"]);
      return { kind: "accountMismatch" };
    }
    await storageLocalSet({
      chatgptClientId: credentials.clientId,
      chatgptClientSubject: credentials.subject,
      chatgptCredentials: credentials,
    });
    const previous = safeParseChatGptCredentials(storage.chatgptCredentials);
    return {
      kind: "saved",
      replaced:
        previous && previous.refreshToken !== credentials.refreshToken
          ? previous
          : null,
    };
  });
}

export function keepIssuedClientId(
  clientId: string,
  startGeneration: number
): Promise<void> {
  return exclusive(async () => {
    if (startGeneration === generation) {
      await storageLocalSet({ chatgptClientId: clientId });
    }
  });
}
