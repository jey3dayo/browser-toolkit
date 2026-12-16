import { Result } from "@praha/byethrow";
import { t } from "@/i18n";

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
    return Result.fail(t("searchBlocklist.errors.invalidSchemeFormat"));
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
    return Result.fail(t("searchBlocklist.errors.hostRequired"));
  }
  if (host.includes("@")) {
    return Result.fail(t("searchBlocklist.errors.userInfoUnsupported"));
  }
  if (host.includes(":")) {
    return Result.fail(t("searchBlocklist.errors.portUnsupported"));
  }

  const hostLabels = host.split(".");
  for (const [index, label] of hostLabels.entries()) {
    const isLeadingWildcardLabel = index === 0 && label === "*";
    if (label.includes("*") && !isLeadingWildcardLabel) {
      return Result.fail(t("searchBlocklist.errors.hostWildcardFormat"));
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
    return Result.fail(t("searchBlocklist.errors.patternRequired"));
  }
  if (trimmed.length > SEARCH_BLOCKLIST_PATTERN_MAX_LENGTH) {
    return Result.fail(
      t("searchBlocklist.errors.patternTooLong", {
        max: SEARCH_BLOCKLIST_PATTERN_MAX_LENGTH,
      })
    );
  }
  if (isRegexLiteral(trimmed)) {
    return Result.fail(t("searchBlocklist.errors.regexUnsupported"));
  }

  const hasScheme = trimmed.includes("://");
  const withScheme = hasScheme ? trimmed : `*://*.${trimmed}`;

  const splitResult = splitPattern(withScheme);
  if (Result.isFailure(splitResult)) {
    return splitResult;
  }
  const { scheme, host, path } = splitResult.value;

  if (!ALLOWED_SCHEMES.has(scheme)) {
    return Result.fail(t("searchBlocklist.errors.schemeUnsupported"));
  }
  const hostResult = normalizeSearchBlocklistHost(host);
  if (Result.isFailure(hostResult)) {
    return hostResult;
  }
  const normalizedHost = hostResult.value;
  if (!path.startsWith("/")) {
    return Result.fail(t("searchBlocklist.errors.pathFormat"));
  }

  const normalizedPattern = `${scheme}://${normalizedHost}${path}`;
  const wildcardCount = (normalizedPattern.match(/\*/g) ?? []).length;
  if (wildcardCount > SEARCH_BLOCKLIST_PATTERN_MAX_WILDCARDS) {
    return Result.fail(
      t("searchBlocklist.errors.tooManyWildcards", {
        max: SEARCH_BLOCKLIST_PATTERN_MAX_WILDCARDS,
      })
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
    return Result.fail(t("searchBlocklist.errors.schemeUnsupported"));
  }
  if (!host) {
    return Result.fail(t("searchBlocklist.errors.hostRequired"));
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
    return Result.fail(t("searchBlocklist.errors.schemeUnsupported"));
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
