import { Result } from "@praha/byethrow";

const SEARCH_BLOCKLIST_PATTERN_MAX_LENGTH = 255;
const SEARCH_BLOCKLIST_PATTERN_MAX_WILDCARDS = 3;
const SEARCH_BLOCKLIST_URL_MAX_LENGTH = 2048;

const ALLOWED_SCHEMES = new Set(["*", "http", "https"]);

export type CompiledSearchBlocklistPattern = {
  scheme: "any" | "http" | "https";
  hostWildcard: boolean;
  hostLabels: string[];
  pathPattern: string;
};

export type ParsedSearchBlocklistUrl = {
  scheme: "http" | "https";
  hostLabels: string[];
  pathname: string;
};

function isRegexLiteral(pattern: string): boolean {
  return (
    pattern.length >= 2 && pattern.startsWith("/") && pattern.endsWith("/")
  );
}

function splitPattern(
  pattern: string
): Result.Result<{ scheme: string; host: string; path: string }, string> {
  const schemeSeparatorIndex = pattern.indexOf("://");
  if (schemeSeparatorIndex === -1) {
    return Result.fail("スキームを含む形式で解釈できませんでした");
  }

  const scheme = pattern.slice(0, schemeSeparatorIndex);
  const rest = pattern.slice(schemeSeparatorIndex + 3);
  const pathIndex = rest.indexOf("/");
  const host = pathIndex === -1 ? rest : rest.slice(0, pathIndex);
  const path = pathIndex === -1 ? "/*" : rest.slice(pathIndex);

  return Result.succeed({ host, path: path || "/*", scheme });
}

function normalizeSearchBlocklistHost(
  host: string
): Result.Result<string, string> {
  if (!host) {
    return Result.fail("ホストを含むパターンを入力してください");
  }
  if (host.includes("@")) {
    return Result.fail("ユーザー情報を含むパターンは未対応です");
  }
  if (host.includes(":")) {
    return Result.fail("ポート指定は未対応です");
  }

  const hostLabels = host.split(".");
  for (const [index, label] of hostLabels.entries()) {
    const isLeadingWildcardLabel = index === 0 && label === "*";
    if (label.includes("*") && !isLeadingWildcardLabel) {
      return Result.fail(
        "ホストのワイルドカードは *.example.com 形式のみ対応しています"
      );
    }
  }

  return Result.succeed(
    hostLabels.map((label) => label.toLowerCase()).join(".")
  );
}

export function normalizeSearchBlocklistPattern(
  input: string
): Result.Result<string, string> {
  const trimmed = input.trim();
  if (!trimmed) {
    return Result.fail("パターンを入力してください");
  }
  if (trimmed.length > SEARCH_BLOCKLIST_PATTERN_MAX_LENGTH) {
    return Result.fail(
      `パターンは${SEARCH_BLOCKLIST_PATTERN_MAX_LENGTH}文字以内で入力してください`
    );
  }
  if (isRegexLiteral(trimmed)) {
    return Result.fail("正規表現ルールは v1 未対応です");
  }

  const hasScheme = trimmed.includes("://");
  const withScheme = hasScheme ? trimmed : `*://*.${trimmed}`;

  const splitResult = splitPattern(withScheme);
  if (Result.isFailure(splitResult)) {
    return splitResult;
  }
  const { scheme, host, path } = splitResult.value;

  if (!ALLOWED_SCHEMES.has(scheme)) {
    return Result.fail("スキームは http/https のみ対応しています");
  }
  const hostResult = normalizeSearchBlocklistHost(host);
  if (Result.isFailure(hostResult)) {
    return hostResult;
  }
  const normalizedHost = hostResult.value;
  if (!path.startsWith("/")) {
    return Result.fail("パスは / から始まる形式で入力してください");
  }

  const normalizedPattern = `${scheme}://${normalizedHost}${path}`;
  const wildcardCount = (normalizedPattern.match(/\*/g) ?? []).length;
  if (wildcardCount > SEARCH_BLOCKLIST_PATTERN_MAX_WILDCARDS) {
    return Result.fail(
      `ワイルドカード(*)は${SEARCH_BLOCKLIST_PATTERN_MAX_WILDCARDS}個までです`
    );
  }

  return Result.succeed(normalizedPattern);
}

export function compileSearchBlocklistPattern(
  pattern: string
): Result.Result<CompiledSearchBlocklistPattern, string> {
  const splitResult = splitPattern(pattern);
  if (Result.isFailure(splitResult)) {
    return splitResult;
  }
  const { scheme, host, path } = splitResult.value;

  if (!ALLOWED_SCHEMES.has(scheme)) {
    return Result.fail("スキームは http/https のみ対応しています");
  }
  if (!host) {
    return Result.fail("ホストを含むパターンを入力してください");
  }

  const hostWildcard = host.startsWith("*.");
  const hostLabels = (hostWildcard ? host.slice(2) : host)
    .split(".")
    .map((label) => label.toLowerCase());

  let compiledScheme: "any" | "http" | "https";
  if (scheme === "*") {
    compiledScheme = "any";
  } else if (scheme === "http") {
    compiledScheme = "http";
  } else if (scheme === "https") {
    compiledScheme = "https";
  } else {
    return Result.fail("スキームは http/https のみ対応しています");
  }

  return Result.succeed({
    hostLabels,
    hostWildcard,
    pathPattern: path,
    scheme: compiledScheme,
  });
}

function arraysEqual(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((value, index) => value === right[index]);
}

function globMatch(pattern: string, text: string): boolean {
  let patternIndex = 0;
  let textIndex = 0;
  let starPatternIndex = -1;
  let starTextIndex = -1;

  while (textIndex < text.length) {
    if (
      patternIndex < pattern.length &&
      pattern[patternIndex] === text[textIndex]
    ) {
      patternIndex += 1;
      textIndex += 1;
    } else if (patternIndex < pattern.length && pattern[patternIndex] === "*") {
      starPatternIndex = patternIndex;
      starTextIndex = textIndex;
      patternIndex += 1;
    } else if (starPatternIndex === -1) {
      return false;
    } else {
      patternIndex = starPatternIndex + 1;
      starTextIndex += 1;
      textIndex = starTextIndex;
    }
  }

  while (patternIndex < pattern.length && pattern[patternIndex] === "*") {
    patternIndex += 1;
  }

  return patternIndex === pattern.length;
}

export function parseSearchBlocklistUrl(
  url: string
): ParsedSearchBlocklistUrl | undefined {
  if (url.length > SEARCH_BLOCKLIST_URL_MAX_LENGTH) {
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }

  const scheme = parsed.protocol.replace(":", "");
  if (scheme !== "http" && scheme !== "https") {
    return undefined;
  }

  return {
    hostLabels: parsed.hostname.toLowerCase().split("."),
    pathname: parsed.pathname || "/",
    scheme,
  };
}

export function matchesCompiledSearchBlocklistSchemeAndPath(
  compiled: CompiledSearchBlocklistPattern,
  parsed: ParsedSearchBlocklistUrl
): boolean {
  if (compiled.scheme !== "any" && compiled.scheme !== parsed.scheme) {
    return false;
  }

  return globMatch(compiled.pathPattern, parsed.pathname);
}

export function matchesCompiledSearchBlocklistPattern(
  compiled: CompiledSearchBlocklistPattern,
  url: string
): boolean {
  const parsed = parseSearchBlocklistUrl(url);
  if (!parsed) {
    return false;
  }

  const urlHostLabels = parsed.hostLabels;
  if (compiled.hostWildcard) {
    if (compiled.hostLabels.length > urlHostLabels.length) {
      return false;
    }
    const suffix = urlHostLabels.slice(
      urlHostLabels.length - compiled.hostLabels.length
    );
    if (!arraysEqual(suffix, compiled.hostLabels)) {
      return false;
    }
  } else if (!arraysEqual(urlHostLabels, compiled.hostLabels)) {
    return false;
  }

  return matchesCompiledSearchBlocklistSchemeAndPath(compiled, parsed);
}

export function matchesSearchBlocklistPattern(
  pattern: string,
  url: string
): boolean {
  const compiled = compileSearchBlocklistPattern(pattern);
  if (Result.isFailure(compiled)) {
    return false;
  }
  return matchesCompiledSearchBlocklistPattern(compiled.value, url);
}
