---

colors:
primary: "#7c8cff"
bgDark: "#141518"
surfaceDark: "#1e1f24"
surfaceDarkRaised: "#2a2b31"
textDark: "#ececef"
textDarkMuted: "#9aa0ac"
borderDark: "#34363d"
primaryDark: "#7c8cff"
primaryDarkStrong: "#6674f5"
dangerDark: "#f07178"
bgLight: "#f6f6f8"
surfaceLight: "#ffffff"
surfaceLightRaised: "#f0f1f4"
textLight: "#16181d"
textLightMuted: "#6b7080"
primaryLight: "#4f5fe0"
primaryLightStrong: "#3f4dc7"
dangerLight: "#c93838"
typography:
ui:
fontFamily: '"Segoe UI", "Helvetica Neue", system-ui, sans-serif'
fontSize: "13px"
fontWeight: 400
lineHeight: 1.5
letterSpacing: "0px"
title:
fontFamily: '"Segoe UI", "Helvetica Neue", system-ui, sans-serif'
fontSize: "16px"
fontWeight: 650
lineHeight: 1.35
letterSpacing: "0px"
label:
fontFamily: '"Segoe UI", "Helvetica Neue", system-ui, sans-serif'
fontSize: "12px"
fontWeight: 400
lineHeight: 1.4
letterSpacing: "0px"
compactAction:
fontFamily: '"Segoe UI", "Helvetica Neue", system-ui, sans-serif'
fontSize: "12px"
fontWeight: 700
lineHeight: 1
letterSpacing: "0px"
spacing:
xs: "6px"
sm: "8px"
md: "10px"
lg: "14px"
xl: "18px"
rounded:
sm: "10px"
md: "12px"
lg: "14px"
pill: "999px"
components:
buttonPrimary:
backgroundColor: "{colors.primaryDarkStrong}"
textColor: "{colors.bgDark}"
typography: "{typography.compactAction}"
rounded: "{rounded.md}"
padding: "10px 14px"
buttonOutline:
backgroundColor: "transparent"
borderColor: "{colors.borderDark}"
textColor: "{colors.textDark}"
typography: "{typography.compactAction}"
rounded: "{rounded.md}"
padding: "10px 14px"
buttonGhost:
backgroundColor: "transparent"
textColor: "{colors.textDark}"
typography: "{typography.compactAction}"
rounded: "{rounded.md}"
padding: "10px 14px"
field:
backgroundColor: "{colors.surfaceDarkRaised}"
textColor: "{colors.textDark}"
typography: "{typography.ui}"
rounded: "{rounded.md}"
padding: "10px 12px"
card:
backgroundColor: "{colors.surfaceDark}"
textColor: "{colors.textDark}"
typography: "{typography.ui}"
rounded: "{rounded.lg}"
padding: "16px"
chip:
backgroundColor: "{colors.surfaceDarkRaised}"
textColor: "{colors.primaryDark}"
typography: "{typography.label}"
rounded: "{rounded.pill}"
padding: "4px 10px"
mutedMeta:
backgroundColor: "{colors.surfaceDark}"
textColor: "{colors.textDarkMuted}"
typography: "{typography.label}"
rounded: "{rounded.sm}"
padding: "0"
dangerButton:
backgroundColor: "{colors.dangerDark}"
textColor: "{colors.bgDark}"
typography: "{typography.compactAction}"
rounded: "{rounded.md}"
padding: "10px 14px"
lightSurface:
backgroundColor: "{colors.bgLight}"
textColor: "{colors.textLight}"
typography: "{typography.ui}"
rounded: "{rounded.lg}"
padding: "16px"
lightRaisedSurface:
backgroundColor: "{colors.surfaceLightRaised}"
textColor: "{colors.textLight}"
typography: "{typography.ui}"
rounded: "{rounded.md}"
padding: "10px 12px"
lightPrimaryButton:
backgroundColor: "{colors.primaryLightStrong}"
textColor: "{colors.bgLight}"
typography: "{typography.compactAction}"
rounded: "{rounded.md}"
padding: "10px 14px"
overlayPanel:
backgroundColor: "{colors.surfaceDark}"
textColor: "{colors.textDark}"
typography: "{typography.ui}"
rounded: "{rounded.lg}"
padding: "0"
---

## Visual Theme & Atmosphere

Browser Toolkit の UI は、ブラウザ作業を邪魔しない小型の実務ツールとして扱う。装飾よりも判読性、状態の明確さ、操作密度を優先する。

popup は 800px x 600px の固定的な作業面を前提に、設定・一覧・編集・実行結果を素早く切り替えられる密度にする。ページ内 overlay はユーザーが見ている Web ページの上に出るため、浮遊感は出しつつ、影・角丸・色数を抑えて内容を読む邪魔をしない。

## Colors

Use semantic tokens such as `--color-bg`, `--color-surface`, `--color-text`, and `--color-primary` for new UI. See [Style Management](docs/style-management.md) for the token layers in `src/styles/tokens/` and their use in popup and Shadow DOM UI.

Both themes use neutral, low-saturation surfaces with a single indigo/blue accent hue (`--color-primary` / `--color-primary-strong`). `--color-primary-2` remains a compatibility alias for `--color-primary`. Dark theme uses near-black neutrals; light theme uses off-white/white neutrals. Auto theme follows `prefers-color-scheme` when `data-theme` is absent. Muted text is a solid, non-alpha color in both themes so it holds at least 4.5:1 contrast against `--color-surface` and `--color-bg` in both themes. Do not lower it with `opacity`; the field-name label and the fieldset legend rest in the muted color as is. Against `--color-surface-2` it holds in dark (5.37:1) but not in light (4.37:1), so small muted text on a light `--color-surface-2` fill is not covered by this guarantee.

Keep primary fills flat. The shared `primary` button uses `--color-primary-strong` for the fill and `--color-bg` for the label, with at least 4.5:1 contrast in both themes. Avoid accent gradients and colored glow shadows on buttons, icon wells, and nav items. Reserve gradients for the single-hue brandmark (`--color-primary` to `--color-primary-strong`), the neutral status shimmer described under Components, and the sticky footer fade described under Layout & Spacing. Use a flat `--color-bg` for the popup body. In its normal state the clip screen puts one surface directly on it, the field card (see Components). Surfaces that already exist on other screens or in other states, such as the existing-page notice's list item, keep their own rules.

Primary color is reserved for the main affirmative action, selected state, active state, focused affordance, and the accent-tinted chip that marks a value taken from the page (see Components). Danger color is reserved for destructive or failure states. Muted text is used for labels, descriptions, helper text, and secondary metadata.

The one exception to the single accent hue is the Notion option colors. A select, multi-select or status option carries the color it has in Notion (`default`, `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `red`), and the clip screen shows it so the value reads the same as in Notion. These colors mirror the destination's data, not this product's own palette, so they live as `--notion-option-<color>-bg`, `-fg` and `-dot` in `semantic.css` (one `light-dark()` value per theme) and are used only for option chips, the dot before an option in a candidate list, and the closed status pill. `default`, a missing color and an unknown name use the neutral chip (`--color-surface-2`, `--color-text`, a muted dot). Every `-fg` on its `-bg` holds at least 4.5:1 in both themes; the dot is decoration, since the option name always sits beside it. Under forced colors the soft fill and the inset hairline are removed by the browser, so an option chip draws a 1px `CanvasText` outline and its dot (the chip's and the one in a candidate list) is set to `CanvasText`; the option name stays beside it. Do not use these tokens for anything that is not a Notion option, and do not add a new color to them. This palette was approved as a new palette color set by the owner (decision D4, 2026-12-08), which satisfies the escalation rule in `DESIGN_REVIEW.md`.

## Typography

Use `--primitive-font-sans` as the default UI font stack. Use the semantic font-size tokens. Choose `--font-size-xs` (11px) for the smallest labels, `--font-size-sm` (12px) for metadata and overlay utility controls, `--font-size-md` (13px) for body text, `--font-size-lg` (16px) for pane and section titles, and `--font-size-xl` (18px) for the largest headings. `.pane-title` is a single definition (`--font-size-lg` / weight 650); do not add per-pane overrides.

Do not introduce viewport-scaled type. Keep letter spacing at 0 for new reusable typography rules unless an existing compact badge or legacy class already defines a small positive value.

Continuously changing numbers, such as elapsed time or counters, use the monospace stack used for code in the overlay with `tabular-nums` so their width stays fixed, at `--font-size-sm` in muted color.

## Layout & Spacing

Use the token spacing rhythm from `--spacing-xs` through `--spacing-xl`: 6px, 8px, 10px, 14px, and 18px. Dense controls can use 6px-10px gaps; pane-level grouping should use 14px-18px gaps.

Popup UI should keep navigation, pane content, and action rows visually separate without large marketing-style sections. Prefer grid and flex layouts with stable dimensions for repeated rows, toolbars, icon buttons, and output panels.

Overlay UI should fit within `min(560px, calc(100vw - 32px))`, cap height to the viewport, and keep header, body, and footer zones stable while content scrolls.

A sticky action footer that content scrolls beneath keeps a flat `--color-bg` fill and a 1px `--color-border` top rule in every state. For as long as it is stuck, it also fades the content above that rule into `--color-bg` over `--spacing-xl`, and it drops the fade once it rests at the end of the content. The fade switches by opacity only. It is the only cue that the footer is stuck; the footer gets no shadow. The fade relies on scroll-state container queries (Chrome 133 and later). A browser without them never shows the fade, and the top rule alone separates the footer from the content. On the popup clip screen the footer also stays on the bottom edge of the pane when the content is short, so the save button never rides up under the last row. The footer is never inside a card: the content, a card included, scrolls beneath it, so its stuck state and fade work the same with or without one. Opening a row whose editor would land under the footer scrolls the page just far enough to bring that editor above it, without animation.

### Navigation rail

Popup and options share one navigation rail whose width is `--layout-rail` (96px). Each item stacks a 20px icon over an 11px label and holds a fixed `min-height`, so every single-line item renders the same pill height; the label clamps at two lines as an overflow guard. Nav labels fit on one line at 11px inside the rail, with at most six full-width characters. The shell uses the rail label as its h1 for each pane except Notion 保存. The Notion pane supplies one h1 for the current screen. In the clip editor it is the destination name, which can be longer than the rail label. The selected state is the single accent-tinted pill described under Elevation & Depth, with no added ring, shadow, or indicator bar. Item groups are divided by a 1px `--color-border-subtle` rule, and the brand mark is non-interactive and separated from the nav by `--spacing-lg`. Rail items are controls, not text: their labels are not selectable (`user-select: none`). The selected item's label and icon are set in `--color-primary` on the tinted pill. That falls below 4.5:1 (3.62:1 in dark, 4.24:1 in light), and it is a deliberate design decision, an exception to the contrast rule for text that the rail accepts so that the selected state stays the single accent treatment.

## Elevation & Depth

A selected or active state gets exactly one visual treatment, not several saying the same thing. Do not stack a tinted background, a ring, a shadow, a filled icon chip and an indicator bar on the same element — pick the single strongest one.

Use one raised surface layer for cards, popovers, dialogs, overlays, and toasts. Use `--shadow-elevation` for shadows. Avoid stacked card-on-card layouts unless the inner surface is an actual dialog, popover, or repeated list item.

Scrims are only for modal focus or blocking overlays. Non-modal overlays should rely on border, shadow, and header contrast instead of dimming the page.

## Shapes

Standard control radius is 12px. Smaller utility controls can use 10px. Cards and overlay shells use 14px. Pills and chips use 999px.

Icon buttons should keep stable square dimensions, commonly 32px in overlays. Do not let hover text or status labels resize neighboring controls unexpectedly.

## Components

Shared React primitives in `src/components/shared/` are the default building blocks for popup and overlay UI. Base UI-backed primitives should preserve focus-visible outlines from `--focus-ring` and `--focus-ring-offset`.

Buttons use semantic variants: primary for the main action, outline for secondary actions that sit in the same action row as filled buttons, ghost for supporting actions inside list rows or beside headings, danger for destructive actions, overlay variants for Shadow DOM surfaces, and icon-only variants when a familiar symbol is enough. Disabled controls must visibly reduce emphasis and must not imply success. The filled danger button is the control that performs the destructive action; its label is white on `--color-danger` in light (5.11:1) and near-black ink (`--primitive-color-neutral-950`) in dark (6.38:1), the same polarity as the primary button. A control that only closes or hides something, such as a log panel's close button, is never danger. A control that only opens its confirmation is a ghost button with danger-toned text, so it weighs the same as the neighboring row actions. A text action that leaves the current screen, such as opening Notion or moving to the clip screen, is underlined; a text action that works in place is not.

Inputs, selects, textareas, fieldsets, switches, toggles, tabs, dialogs, popovers, menus, tooltips, and scroll areas should use the existing shared primitives before adding local markup. Form labels and helper text stay close to their control and use muted text. A multi-select combobox keeps its selected chips and the search input inside one bordered frame. In the clip card the frame shows the same solid `--color-primary` keyboard focus ring as the other fields, with the standard 2px width and offset. Selected chips use the Notion option color (a soft fill, readable text and a leading dot), not the accent-tinted `chip-soft`, which is reserved for a value taken from the page; a candidate in the list starts with the same dot. A single-select status field shows its closed value as a pill with the same colors and dot over the input, hides the pill while the input has focus, and keeps the input's text as its accessible value (the accessible name stays the field label, for example Status, and the value is the option name, for example Done). A select field keeps its plain text value. A disabled status field dims its closed-value pill together with the input, to the same opacity as the other disabled inputs on the screen. A disabled select option or menu item rests in muted text with the not-allowed cursor and no highlight background, and a description line under its label says why it is disabled. A select or combobox list taller than its popup fades its last items into the popup over `--spacing-xl` until it is scrolled to the end, and a flat list of nine or more items ends its height in the middle of an item, so the items below the edge are never hidden without a cue. Shorter lists keep the standard height and show every item without scrolling.

A heading or section that receives programmatic focus to announce a screen change or the place the user was sent to (`tabindex="-1"`) is not a control and draws no focus ring.

Radio, checkbox and switch options sit directly on their card surface. The control itself is the selected-state affordance, so do not wrap each option in its own bordered chip inside a card. An unselected radio keeps a `--color-text-muted` ring so the control stays visible on light and dark surfaces; the selected ring is `--color-primary`. Buttons size to their label; do not stretch an action across an equal-width grid, which makes the primary action read as a banner.

A choice that always has exactly one value selected uses a radio group, not a toggle group that can be cleared. When the choice has two or three options, prefer the radio group to a select so every option and its description stay visible. Status text and recovery actions that depend on the choice sit below the group, outside the option labels.

On the clip screen the field list sits on one card: a `--color-surface` fill, a 1px `--color-border-ui` border, `--radius-lg` and `--spacing-lg` padding, with no shadow. The border width is one token, `--notion-border-width` (1px), shared by the card border, the card's inline inset (`--spacing-lg` plus that width, so the content row lines up with the labels inside the card) and the field label's top inset. It holds the fields and nothing else. The destination chips or heading, the content choice row, the form-level status and review notes, and the sticky footer stay outside it on the `--color-bg` ground, and no card sits inside it. The ordinary inputs use a solid `--color-primary` keyboard focus outline with a 2px width and offset and at least 3:1 contrast against the card in both themes. The inputs keep their `--color-surface-2` fill and take a `--color-border-ui` border inside the card (the card sets `--input-border`), so the ground, the card and the input are three distinct steps in both themes, and the page needs no new color. The steps are small by design (1.08:1 between the card and the ground in light), so the borders carry the edge. A field label is a caption of its value, not a heading: `--font-size-sm` in `--color-text-muted` with a 14px type icon, in a 130px column (the icon, `--spacing-sm`, and a name area of six `--spacing-xl` steps, which holds nine full-width characters) that is shared by every field and by the content choice row, with `--spacing-lg` between that column and the value. The icon size is set once, by `--notion-field-icon-size`. A longer name wraps onto more lines instead of truncating, so the full name is always visible; the icon stays on the first line and the required mark follows the last line, never alone: the last word of the name (up to six characters, and never fewer than two) is set with it on one line, so a nine-character required name such as 閲覧数のランキング wraps as 閲覧数の and ランキング *, not ランキ and ング *. A longer last word keeps only its last two characters with the mark. A name without the mark is set with `text-wrap: pretty`, which avoids a last line of a single character. The required mark stays in `--color-text`. A field row is as tall as the taller of its label and its control, and the label adds no space below its last line, so the gap to the next row is `--spacing-lg` however many lines the label has. A textarea fills its row, so its bottom edge is the row's even when the label wraps onto more lines than the textarea shows. A checkbox field is at least as tall as a one-line label with `--spacing-md` above and below, and its checkbox is centered on the label's first line, not on the whole label, so it stays level with the type icon however many lines the label takes. When the fields stack under their labels the checkbox has no such offset and sits one row-gap below the label. A muted label holds at least 4.5:1 on the card and on the ground in both themes (4.94:1 and 4.57:1 in light, 6.26:1 and 6.95:1 in dark). The fields stack under their labels when the card's content is 520px wide or less.

The content choice, labeled 内容 on this screen and in the form editor alike, is the last row of the form, just below the card and above the sticky footer. The row has the label in the left column set like a field label (`--font-size-sm` in `--color-text-muted`), the radios beside it, then the edit link and the status area (while a body read has failed, the failure message and recovery buttons come first and the edit link follows them). The edit link stays at full text color with its underline in `--color-text-muted` (full color on hover where hover exists) and has a `--spacing-xs` padding so its hit area is larger than its text, offset by a negative inline margin so the text stays aligned with the radios. The row sits on the ground, not on the card and not on a card of its own, and no rule separates it from the card, whose border already does. It keeps the card's inline inset, so the label column and the radios line up with the labels and inputs above, and it keeps `--spacing-xl` of space between the card and the row, one step wider than the gap between fields, so the row reads as outside the card. Below the row `--spacing-xs` keeps the row apart from the footer line. Helper text appears only for a state that changes what is saved; the fixed descriptions of the two methods and the block count are not shown. The status area also holds the body excerpt: when the web page method is chosen and the body has been read, one plain-text paragraph shows what the body begins with, so the user can see what kind of content is saved. It is the first paragraph of the read body that has text after its segments are joined and its runs of whitespace (line breaks included) are folded into single spaces; headings, images, lists and every other block type are never used, a paragraph that is only whitespace is skipped for the next one, and the note about a truncated body and the blocks the form adds are not part of the body. It is clamped to three lines (`-webkit-line-clamp: 3`) in `--font-size-sm` and `--color-text-muted`, set off from the text above by a 2px `--color-border-ui` rule on its inline start, so it never reads as a field or a status message, and a long unbroken string such as a URL wraps at any character instead of widening the pane. The only ellipsis is the one the line clamp draws when the text does not fit in three lines; the code adds no marker of its own. To keep a very long paragraph out of the DOM, the code cuts it at 600 graphemes (never inside a joined emoji, a flag or a combining mark) before display, a length that, in ordinary characters, does not fit in three lines at any width the pane has, so the cut ends in the clamp's ellipsis (zero-width characters that stand alone are the exception, so they are dropped before the cut; see `docs/architecture.md`). The excerpt sits 14px below the edit link's box (the status stack's `--spacing-xs` gap plus the frame's `--spacing-sm` top margin; the link's own padding adds to the visible gap), so the link reads as the way into the settings and the excerpt as the start of what is saved, not as a description of the link. When the body has been read, the excerpt fades in over `--motion-duration-fast` with ease-out (no time under reduced motion, where the token is 0ms), in place of the loading indicator. It is display only: the blocks that are saved are never derived from it. With the bookmark method there is no excerpt and no frame, because showing one would mean reading the body for that purpose; the body is read only for the web page method, as before. The excerpt shares one frame with the loading indicator (`min-block-size: 3lh`), so the status area keeps its height from loading to the excerpt; the frame is dropped when there is no excerpt to show (the read failed or was empty, the body has no paragraph, or the nothing-to-save note is shown), where the failure message or note takes its place. Keeping an empty frame there would leave about 54px of blank space under the edit link with nothing to explain it, which reads as broken more than the one-time change in height does, so the status area changes height once, when the read ends without an excerpt. A visually hidden "保存する本文の抜粋：" precedes the text for assistive technology, in the same plain-paragraph form as the other helper text, and the excerpt is never referred to by the radio group or the save button, so only the loading text or the failure message is read as their description. The radios stay on one row when no helper text is shown. A description under a radio is long, so in the states that show one the radios wrap onto separate lines when the width is short (always in the popup), and the description breaks at phrase boundaries (`word-break: auto-phrase`) so no line holds only the sentence ending. The status area keeps one visually hidden `role="status"` element for as long as the web page method is chosen, and only its text changes: the loading text, "本文を読み込みました。", or the nothing-to-save note (the visible note is hidden from assistive technology so it is read once). The save button and the radio group refer only to the reason text (that element while loading, the failure message when the read failed), never to the animated loading indicator or the whole status area. The note about closing the popup sits in the footer status area, so showing or hiding it never moves the fields. Recovery buttons for a failed body read, including switching to a bookmark, are outline buttons, and the save button is the only primary button.

Image URL fields in the clip card share the label column. The same row serves the page cover and each Notion Files & media property (`files`), including columns named アイコン or 著者画像. Every thumbnail uses 4:3 so it has room for a four-character fallback even when the column usually holds a square icon.
Cover images fill the frame with `object-fit: cover`, and file images fit entirely inside the same frame with `object-fit: contain` over the frame's `--color-surface` background.

The thumbnail is 64×48, sized from `--notion-cover-thumb-height`, with `--radius-md` and a 1px `--color-border-ui` border. The small outline 変更 button sits beside it and wraps below it when the pair is too wide. Its accessible name includes the field name, such as 表紙を変更 or アイコンを変更. A file column named 表紙 uses 変更（表紙・ファイル欄） and 完了（表紙・ファイル欄） to distinguish its controls from the standard cover field. The frame opens the same editor for pointer users and stays out of the accessibility tree and tab order (`aria-hidden` and `tabindex="-1"`). A pointer press leaves focus where it was until the editor opens. The frame uses `--color-text-muted` for its border and `--color-surface-hover` for its background on hover where supported. It scales to 0.97 over `--motion-duration-fast` on press. A disabled frame uses the not-allowed cursor and stays visually still.

Opening the editor replaces the thumbnail and 変更 with a URL input and the small outline 完了 button, and focuses the input. The button's accessible name starts with 完了 and includes the field name, such as 完了（アイコン）. The input frame has a 48px minimum height and uses the thumbnail's 64px width as its flex basis, so 完了 wraps at the same point as 変更. The frame fills the space beside 完了 or takes the full row when 完了 wraps below it. Both button labels stay on one line, and the row, card and footer retain their height. The image controls share the destination chips' solid `--color-primary` focus outline at the standard 2px width and offset, with at least 3:1 contrast against the card in both themes. 完了 and Escape keep the typed value, return focus to 変更 and retry any failed image, even if the URL stayed the same. Switching forms starts with closed image editors and fresh thumbnails, even when both forms use the same columns and URLs. Enter in the URL input submits the form. Saving a format error shows it below the row and associates it with the input or the closed 変更 button.

The preview requests images only while the editor is closed. It uses the same public HTTPS URL check as saving and sets `referrerpolicy="no-referrer"`. The check determines whether the host is public from the hostname in the URL. DNS results are outside its scope. A loaded image fades in over `--motion-duration-fast` (0ms with reduced motion). The empty frame has the same dimensions, a dashed border in the muted text color at half strength and muted text on `--color-surface`. It reads 表紙なし or 画像なし if no URL is available, 取得不可 if the source page could not be read, and 表示不可 if the URL is unsupported or the image could not load. The frame's `title` explains the fallback. The file preview reserves the space beside the thumbnail up to the 変更 button. When a preview fails, one muted line in that space shows プレビューなし and the file name or host, and the button stays in place. The line truncates with an ellipsis and its `title` holds the full URL. For assistive technology, the 変更 button describes either the loaded image or the fallback, and the preview image has empty `alt`. The thumbnail state has no effect on the URL submitted to Notion.

The destination chips at the top of the clip screen are a group of pressed buttons, not a radio group. Choosing a chip reloads the screen and may ask to discard input, so arrow keys move focus only, and Enter or Space chooses. Every chip is a pill (`--radius-pill`) at `--font-size-sm`. All chips and the edit (gear) button share one height (`--notion-chip-height`) whatever script the label uses. An unselected chip has a `--color-surface-2` fill and a 1px `--color-border-ui` border. The selected chip mixes `--color-primary` into the same surface using `--accent-mix-14`, takes a 1px `--color-primary` border and uses accent-toned text at weight 650. The heavier text marks the selection independently of its color. Chips reserve the width of the label at weight 650 in both states, so switching between the displayed chips keeps their widths and wrapping. The chips and the edit (gear) button use a solid `--color-primary` keyboard focus outline at the shared width and offset, with at least 3:1 contrast against the popup ground in both themes. The text holds at least 4.5:1 on the tinted fill in both themes, and `aria-pressed` exposes the state to assistive technology. At most three form chips are shown; when the selected form is not among them it takes the place of the last one, so the selected chip is always visible. The trailing "その他" chip has the same shape with a plus icon, sits outside the group, and opens the full destination list. An unpressed chip darkens its border to `--color-text-muted` on hover, over the `--color-surface-hover` fill, so the hover is visible in dark mode. A chip label stays on one line and truncates. Chips that would look identical are told apart in the visible text: destinations that share a name by their parent or source name, forms that share a destination by their clip action and field count, and then by the mapping defaults. When the first characters of two long names match, the last eight characters of the name sit in a part that does not shrink, so the difference survives truncation; a difference only in the middle of a long name is carried by the accessible name and `title`. The accessible name starts with the visible label and continues with the rest, with no part repeated and no zero-count summary; the `title` carries the full text only when the visible text is not the whole name (text was added, the name was split, or the label is measured as truncated). The chip that Tab enters is the focused chip, else the pressed one, else the first, so it is still the pressed chip after returning from the list. The chips wrap instead of scrolling, and the edit (gear) button is a separate item that never wraps: it stays at the right end of the first row. The row is omitted when there is only one form, and when the open form's destination has no name (the heading and the "切り替え" button are shown instead). While a chip switch is loading, the previous body, the clip action control and the edit link stay in place together as `inert` and `aria-busy`, so nothing pressed during the switch carries over to the next form; the card keeps its height, and the body dims only after `--motion-delay-status` (150ms) and returns over `--motion-duration-fast` (120ms, ease-out) when the switch ends, so a fast switch shows no change; pressing another chip while loading does not discard the held body; the loading text is announced through a visually hidden status outside the inert part. With the chip row shown, the destination name remains the form's accessible label and the popup's only h1. It and the details are visually hidden, so the pressed chip shows the name once. The "切り替え" button is omitted. After a form is chosen from the list, focus moves to the pressed chip. Without the row, the heading and details are visible, and choosing a form from the list moves focus to the heading. When the name and the buttons would not fit side by side (the destination block is 300px wide or less, a width at which the destination block's height changes by one line or less when the buttons move), the 切り替え and edit buttons wrap below the name instead of squeezing it, and the name breaks at phrase boundaries (`word-break: auto-phrase`) so it is not split one character per line.

A destination icon appears before the chip label, or before the destination name in the visible heading when the chip row is absent. It is either an emoji or an external image, and it uses a 15px layout box, half of `--notion-chip-height`, followed by `--spacing-xs`. The box is vertically centered with the label or the first line of the heading. The heading line height and 30px chip height stay the same. The icon is decorative (`aria-hidden`, with an empty `alt` on an image) and stays out of the accessible name. A single emoji is drawn as text in the box; the font may draw outside that box to keep the glyph intact. Chrome versions before 112 display only single-code-point destination emoji. A missing or invalid emoji leaves no gap. An external image icon reserves the same box from the first render and loads through an `<img>` with `referrerpolicy="no-referrer"`, `loading="lazy"` and `decoding="async"`, so the image request is made by the page; its URL must pass the public HTTPS check used for saving (`NotionExternalFileUrlSchema`), and a `file` icon leaves no icon. While the image loads, the box shows only a borderless `--color-surface-hover` surface; when it loads, the image fills the box with `object-fit: contain`, the surface turns transparent, and the image fades in over `--motion-duration-fast` (0ms with reduced motion); when loading fails, the box stays in place with no image and draws a 1px dashed border in `--color-text-muted` mixed at 70% with transparent. Under forced colors, the loading box has a 1px solid `GrayText` border and the failed box a `GrayText` dashed border. The box's corners use `calc(var(--radius-sm) / 2)`. The clip uses only icons from responses already fetched: the icon of the search result comes first, then the data source icon of the database response, then the database icon, so an external image on the data source takes precedence over a database emoji. Search can show a data source icon that the database response for a saved destination does not include.

A mapping row reads left to right as destination, then value: type icon and destination name in a fixed-width column, a decorative arrow, then the value. Screens that edit the same mapping keep the destination column at the same width; a screen may stack the destination above the value only when its container is too narrow for both. The clip screen is the exception to the shared width: it does not edit the mapping but types values into it, so its label column is the narrower 130px set under the clip screen rule, and it stacks by the same container-width rule. Show the value by kind, and never by color alone. A value taken from the page is an accent-tinted chip (`chip-soft`) with the source icon and name. A fixed value is a neutral chip (`--color-surface-2`) holding the value itself, without an icon. A fixed value that is still unset is a neutral chip with muted text. A column the user picks from its options at save time is a neutral chip with a chevron-down icon and its own label, so it reads apart from a column typed at clip time, which is muted text. No value is muted text without a chip. For a choice column (select, status, multi-select) the unset state reads 未選択: a fixed value that is still unset is the neutral chip with muted text reading 未選択, and a row with no source is plain muted text reading 未選択 without a chip. In such a row the accent tint belongs to the page-value chip only, so state labels like required or hidden use a neutral badge. These rules for the closed row apply to every mapping row. The rules for opening apply only to a row that has something to edit: the value becomes a button that opens the row, and the row keeps an expand control that also closes it. Opening from the value moves focus to the first control of the editor; the expand control keeps focus on itself when it opens or closes the row. A row with nothing to edit has neither, and keeps only the empty space of the expand control so the cells stay aligned. When a row opens to pick one source for a cell, the select replaces that cell in place and the other cells keep their positions. That cell is normally the value; it is the destination when the value is fixed and the destination is what the user picks. A row whose editor is a set of fields rather than one source keeps its editor below the row and keeps showing its value while open. An editor field that repeats the row's destination name hides its label visually and keeps it as the accessible name. The expand control and menu trigger of a row rest in muted text, the same weight as the drag handle, and take the full text color on hover, on keyboard focus, and while open. The drag handle keeps the muted color in every state. Its affordance is the cursor, grab at rest and grabbing while held, and keyboard focus adds the standard focus ring. While reordering is disabled, the handle dims and shows the not-allowed cursor.

The duplicate-page screen replaces the clip screen when the lookup finds the page already saved. It is one heading, one list item and two buttons. The heading ("重複しています。上書きしますか？" for bookmarks and "重複しています。本文を残して上書きしますか？" for Web page clips, a `tabindex="-1"` paragraph that takes focus and draws no ring) is the heaviest text on the screen: weight 650 and `--font-size-lg`, the same size and weight as the destination name above it (`.pane-title`), so nothing on the screen outweighs it and the list item below it, at 13px and weight 500, reads as the answer and sits in a row with a ghost close button at its end (a close icon with the accessible name and tooltip 入力に戻る, a hit area of about 40px, the same icon-button padding as the clip screen's edit button); Escape does the same and the input is kept. The list item shows only the title of the first match, on its own surface (the shared ListItemRow: a `--color-surface` fill, border and radius, separate from the clip screen's field card) at weight 500, clamped to three lines, with the full title and then the Notion URL in its `title` attribute. When more than one page matches, one muted line says so and that the last edited page is the one overwritten ("ほかに一致するページがあります。上書きするのは、最後に編集した 1 件です。"). The buttons are the primary 上書きする first and the outline 既存ページを開く second, since a secondary action in the same row as a filled button is an outline button; there is no button for saving a duplicate, and no fixed explanation or URL. Below the buttons, only when more than one page matches, a muted, regular-weight underlined text action opens the destination in Notion, so it never sits between the question and its answer. While an overwrite runs, the primary button keeps its label and width and goes aria-disabled, the close button, 既存ページを開く and the destination link are disabled, and the status line below shows 上書き中 with the elapsed time (the only place the progress text appears; it is a `role="status"`). Other than an unknown overwrite outcome, a failure shows its message under the buttons and leaves the screen as it was; a missing permission adds an outline 設定を開く button, and errors that ask the user to reload or reconnect (a conflict, a changed form, a lost connection, a missing destination) show the same recovery buttons as the editor; after a conflict the button is named フォームを再読み込み to match what it does (it reloads the form and returns to the editor, moving focus to the title input when the destination chips are shown and to the editor heading when they are not) while 上書きする stays enabled, since resending the same values to the same page is safe; a reason that blocks the overwrite (a changed form, a lost connection, content still loading or unreadable) is shown in the same place and with the same wording as on the editor; an unknown overwrite outcome outranks all of these, shows its message and offers no recovery button, and a resend that failed without writing anything (a 429 rate limit, a 529 overload, a lost connection or an unreadable response before the write request, none of which is an unknown outcome) keeps that message and adds its own notice under it instead of replacing it. The save path's unknown-outcome screen follows the same order, keeps its 未作成を確認して再送 button, and any other failure replaces the message because it needs the editor to recover. The one exception is a resend that returns a changed form or a changed connection (the form or the connection moved on while the user waited): it keeps the earlier message and adds no notice, because the screen already shows the reload or reconnect state. The notice is part of the same `role="alert"` region as the earlier message, so a screen reader reads it as one addition to that message and no second live region is inserted; it is a quieter block under the message (`--font-size-sm`, an extra `--spacing-sm` above it, a 2px `--color-border-ui` rule on its inline start, a muted 今回は再送できませんでした。 followed inline by the reason in `--color-text`; the warning above still describes the earlier attempt), and the wait and code hints sit in the same block. A vanished page returns to the editor with its message.

Start an unknown-outcome warning with the result. For page creation, the alert reads 保存結果は不明です。再度保存する前に Notion で確認してください。 The article title and destination name wrap anywhere so the warning and instructions fit inside the pane even with long unbroken text. The instructions say to resend only after checking that the article is absent in Notion, since a resend can create a duplicate. The popup explains that opening the check closes it and that any new save starts from the original article. When the destination URL is unavailable, ask the user to find the destination and check for the article in Notion. Options starts the instructions with 見つかったら and tells the user to choose 保存済みとして戻る to return to the destination list. When direct resend is unavailable, replace those instructions above the actions with steps to review settings or the form, check the original destination for the article, and save again only if it is absent. For an unknown overwrite outcome, place the `role="alert"` above the action row. It reads 上書き結果は不明です。既存ページを開いて確認してください。 The primary 既存ページを開く button is inserted before the existing 上書きする button. Focus goes directly to 既存ページを開く when the warning appears in the active pane or when the user returns to the pane while the warning is shown. Tab moves from it to the outline 上書きする button. Both buttons use the clip screen's solid `--color-primary` keyboard focus outline at the shared width and offset, with at least 3:1 contrast against the popup ground in both themes. If a resend is refused before writing, use the duplicate-page button order and variants, keep focus on 上書きする, and show the warning and refusal together below the buttons. For a created page with an unknown body result, state how many blocks were intended for saving and how many were confirmed. Ask the user to check the rest in Notion. Sending stops at the first unconfirmed batch, and the body is never resent automatically.

At 350px, allow up to two lines each for the warning, the usual Options instructions, and a short resend refusal with its reason. Allow up to three for the workspace limit, including that usage from all integrations counts towards it. Wait and code hints have their own lines.

Cards are for bounded tool surfaces and repeated items, not for wrapping entire page sections. The clip screen's field list is a bounded tool surface and the only card on the clip screen in its normal state; it must not grow to hold the chips, the content choice or the footer. The duplicate-page screen shows its own list item, which keeps the list item rule. Lists should keep row alignment, drag handles, expand controls, and badges stable across hover, focus, selected, disabled, empty, loading, error, and success states.

Toast and overlay surfaces share the ShadowRoot token set. Overlay action buttons should preserve keyboard and pointer parity, and active or primary overlay actions should use accent-tinted backgrounds rather than new colors.

For work that may take seconds, show motion that proves progress — a pixel-grid loader and a neutral text shimmer (`--color-text-muted` to `--color-text` and back) on the status label — plus an elapsed-time readout next to it; do not use spinners or full skeletons. Animate only opacity and background-position, never layout. Under reduced motion, stop the loader and shimmer into a static muted state while the elapsed time keeps counting. Under forced colors, drop the shimmer to system text color. A standalone status row announces itself with `role="status"`; inside a conversation transcript, rely on the transcript's log role and `aria-busy` instead of adding a second live region. Mark ticking numbers and decoration `aria-hidden`.

Conversation views put user messages in a right-aligned bubble (`--color-surface-2` fill, no border, radius md) and leave assistant replies unbubbled. The speaker is shown by placement, and role labels stay available to screen readers. Composers group the input and the send action in one bordered frame that shows focus. Newly appended messages enter with a short fade-up using only opacity and transform.

## Storybook UI Reference

Storybook is the visual reference surface for shared UI, popup panes, and overlay states. Use `pnpm run storybook` to inspect current behavior, and use the toolbar theme selector to verify Auto, Dark, and Light.

- Popup layout and pane composition are covered by [App](src/popup/App.stories.tsx) and stories under `src/popup/panes/`.
- Reusable controls include [ThemeCycleButton](src/components/ThemeCycleButton.stories.tsx), [Select](src/components/shared/Select.stories.tsx), [ChoiceSelect](src/components/shared/ChoiceSelect.stories.tsx), and [Menu](src/components/shared/Menu.stories.tsx).
- Overlay references include [action states](src/content/overlay/OverlayApp.stories.tsx), [calendar output](src/content/overlay/OverlayAppCalendar.stories.tsx), [icons](src/content/overlay/icons.stories.tsx), and [toast placement](src/content/overlay/OverlayToastPlacement.stories.tsx). See also the [shared toast stories](src/ui/toast.stories.tsx).

Add or update a Storybook story for each new reusable state before treating it as part of the design system. See [DESIGN_REVIEW.md](DESIGN_REVIEW.md) for review criteria.

## Do's and Don'ts

Do verify popup and overlay UI in both dark and light themes.

Do keep Japanese UI strings concise and task-oriented. Resolve user-facing text through `t()` using the [i18n resources](src/i18n/resources.ts).

Do keep focus states visible and consistent across keyboard and pointer usage.

Don't add new palette colors, type scales, rounded values, or shadow styles for a one-off screen.

Don't make landing-page-style hero sections inside this utility UI.

Don't place review policy, promotion criteria, or temporary exceptions in this file.
