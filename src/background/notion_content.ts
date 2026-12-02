import { Result } from "@praha/byethrow";
import type { NotionContentResult, NotionError } from "@/schemas/notion";
import {
  NOTION_BLOCK_ARRAY_LIMIT,
  type NotionBlock,
  notionBlockChildren,
} from "@/schemas/notion_blocks";
import {
  classifyHttpError,
  NOTION_MAX_BODY_BYTES,
  requestNotion,
} from "./notion_http";

const NOTION_MAX_BLOCKS_PER_REQUEST = 1000;
const COMMA_BYTES = 1;
const encoder = new TextEncoder();
const EMPTY_BODY_BYTES = encoder.encode('{"children":[]}').byteLength;

function countBlocks(block: NotionBlock): number {
  return (notionBlockChildren(block) ?? []).reduce(
    (sum, child) => sum + countBlocks(child),
    1
  );
}

type Batches = { batches: NotionBlock[][]; rejected: boolean };

function splitIntoBatches(blocks: NotionBlock[]): Batches {
  const batches: NotionBlock[][] = [];
  let current: NotionBlock[] = [];
  let count = 0;
  let bytes = EMPTY_BODY_BYTES;
  for (const block of blocks) {
    const blockCount = countBlocks(block);
    const blockBytes = encoder.encode(JSON.stringify(block)).byteLength;
    if (
      blockCount > NOTION_MAX_BLOCKS_PER_REQUEST ||
      EMPTY_BODY_BYTES + blockBytes > NOTION_MAX_BODY_BYTES
    ) {
      if (current.length > 0) {
        batches.push(current);
      }
      return { batches, rejected: true };
    }
    const overflows =
      current.length === NOTION_BLOCK_ARRAY_LIMIT ||
      count + blockCount > NOTION_MAX_BLOCKS_PER_REQUEST ||
      bytes + COMMA_BYTES + blockBytes > NOTION_MAX_BODY_BYTES;
    if (current.length > 0 && overflows) {
      batches.push(current);
      current = [];
      count = 0;
      bytes = EMPTY_BODY_BYTES;
    }
    bytes += (current.length > 0 ? COMMA_BYTES : 0) + blockBytes;
    count += blockCount;
    current.push(block);
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return { batches, rejected: false };
}

async function appendBatch(
  token: string,
  pageId: string,
  batch: NotionBlock[]
): Promise<NotionError | undefined> {
  const result = await requestNotion(
    token,
    `/v1/blocks/${pageId}/children`,
    JSON.stringify({ children: batch }),
    "PATCH"
  );
  if (Result.isFailure(result)) {
    return result.error.kind === "network"
      ? { kind: "unknown-outcome" }
      : result.error;
  }
  if (result.value.response.ok) {
    return undefined;
  }
  const { message: _message, ...error } = classifyHttpError(
    result.value,
    token
  );
  const { status } = result.value.response;
  return status < 500 || status === 529
    ? error
    : { ...error, kind: "unknown-outcome" };
}

type AppendProgress = { error?: NotionError; saved: number };

async function appendBatches(
  token: string,
  pageId: string,
  batches: NotionBlock[][],
  index = 0,
  saved = 0
): Promise<AppendProgress> {
  const batch = batches[index];
  if (!batch) {
    return { saved };
  }
  const error = await appendBatch(token, pageId, batch);
  return error
    ? { error, saved }
    : appendBatches(token, pageId, batches, index + 1, saved + batch.length);
}

export async function appendNotionContent(
  token: string,
  pageId: string,
  blocks: NotionBlock[]
): Promise<NotionContentResult> {
  const total = blocks.length;
  const { batches, rejected } = splitIntoBatches(blocks);
  const progress = await appendBatches(token, pageId, batches);
  const error: NotionError | undefined =
    progress.error ?? (rejected ? { kind: "validation" } : undefined);
  return error
    ? { error, saved: progress.saved, total }
    : { saved: progress.saved, total };
}
