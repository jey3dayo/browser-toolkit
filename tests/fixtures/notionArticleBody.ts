export const FILLER =
  "This filler sentence keeps the article comfortably above the minimum body length that the extractor requires before it trusts a candidate. ";

export const representativeArticleHtml = `<!doctype html>
<html><head><title>Post</title></head><body>
<nav><a href="/home">Navigation words</a></nav>
<aside>Sidebar words</aside>
<article>
<h1>Main <em>heading</em></h1>
<p>Intro with <strong>bold</strong>, <em>italic</em>, <a href="/docs/guide">a link</a>, <code>inline()</code>, <del>removed</del> and a<br>line break. ${FILLER}</p>
<h2>Section</h2>
<h3>Subsection</h3>
<ul><li>One<ul><li>Two<ol><li>Three</li></ol></li></ul></li><li>Sibling</li></ul>
<blockquote><p>Quoted words</p></blockquote>
<pre><code class="language-ts">const a = 1;
const b = 2;
</code></pre>
<hr>
<p><img src="https://images.example.com/photo.jpg" alt="Photo"></p>
<figure><img src="https://images.example.com/figure.png" alt="Figure"><figcaption>Figure <b>caption</b></figcaption></figure>
</article>
<footer>Footer words</footer>
</body></html>`;

export function articlePage(inner: string, head = "") {
  return `<!doctype html><html><head>${head}</head><body>${inner}</body></html>`;
}
