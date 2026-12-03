import { JSDOM } from "jsdom";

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
  return dom;
}
