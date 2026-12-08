const EXTENSION_PAGES = ["popup.html", "options.html"];
const CONTENT_SCRIPT_PROTOCOLS = ["http:", "https:", "file:"];
const SEARCH_BLOCKLIST_HOSTS = ["www.google.com", "www.google.co.jp"];
const SEARCH_BLOCKLIST_PATH_PREFIX = "/search";

function isOwnExtensionSender(sender: chrome.runtime.MessageSender): boolean {
  return (
    typeof sender.id === "string" &&
    sender.id === chrome.runtime.id &&
    Boolean(sender.url)
  );
}

function parseSenderUrl(sender: chrome.runtime.MessageSender): URL | null {
  if (!(isOwnExtensionSender(sender) && sender.url)) {
    return null;
  }
  try {
    return new URL(sender.url);
  } catch {
    return null;
  }
}

export function isAllowedExtensionPageSender(
  sender: chrome.runtime.MessageSender
): boolean {
  const url = parseSenderUrl(sender);
  if (!url) {
    return false;
  }
  try {
    return EXTENSION_PAGES.some((page) => {
      const allowed = new URL(chrome.runtime.getURL(page));
      return (
        url.protocol === allowed.protocol &&
        url.host === allowed.host &&
        url.pathname === allowed.pathname &&
        !url.username &&
        !url.password
      );
    });
  } catch {
    return false;
  }
}

export function isAllowedSearchBlocklistSender(
  sender: chrome.runtime.MessageSender
): boolean {
  const url = parseSenderUrl(sender);
  if (!(url && sender.tab)) {
    return false;
  }
  return (
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    SEARCH_BLOCKLIST_HOSTS.includes(url.hostname) &&
    url.pathname.startsWith(SEARCH_BLOCKLIST_PATH_PREFIX)
  );
}

export function isAllowedContentScriptSender(
  sender: chrome.runtime.MessageSender
): boolean {
  const url = parseSenderUrl(sender);
  if (!(url && sender.tab)) {
    return false;
  }
  return (
    CONTENT_SCRIPT_PROTOCOLS.includes(url.protocol) &&
    !url.username &&
    !url.password
  );
}

export function isAllowedExtensionPageOrSearchBlocklistSender(
  sender: chrome.runtime.MessageSender
): boolean {
  return (
    isAllowedExtensionPageSender(sender) ||
    isAllowedSearchBlocklistSender(sender)
  );
}
