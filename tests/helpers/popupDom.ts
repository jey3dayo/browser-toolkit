import { JSDOM } from "jsdom";

// jsdom の navigator には Web Locks がないため、名前ごとに直列化する代わりを置く
function installWebLocks(navigator: Navigator): void {
  const tails = new Map<string, Promise<unknown>>();
  Object.defineProperty(navigator, "locks", {
    value: {
      request: (name: string, task: () => Promise<unknown>) => {
        const next = (tails.get(name) ?? Promise.resolve()).then(task);
        tails.set(
          name,
          next.catch(() => undefined)
        );
        return next;
      },
    },
  });
}

export function createPopupDom(
  url = "chrome-extension://test/popup.html#pane-actions"
): JSDOM {
  const html = `<!doctype html>
  <html lang="ja">
    <head></head>
    <body>
      <div id="root"></div>
    </body>
  </html>`;

  const dom = new JSDOM(html, { url });
  dom.window.Element.prototype.scrollIntoView = () => undefined;
  installWebLocks(dom.window.navigator);
  return dom;
}
