// ─────────────────────────────────────────────────────────────────────────────
// eCFP — Email Carbon Footprint  |  content script (single-file, no imports)
// ─────────────────────────────────────────────────────────────────────────────

// The one Chrome API used here, typed by hand to avoid a dependency on @types/chrome
declare const chrome: {
  runtime: { onMessage: { addListener(listener: (message?: { type?: string }) => void): void } };
};

// ═══════════════════════════════════════════════════════════════════════════════
// §1  CALC ENGINE  (standalone copy — not imported from another project)
// ═══════════════════════════════════════════════════════════════════════════════

const E_BASE    = 0.3;    // g CO₂e baseline per email
const E_DATA    = 11;     // g CO₂e per MB
const I_INTERNET = 1.0;
const I_INTRANET = 0.6;   // all recipients share sender domain
const R_CAP      = 3.0;
const G_PER_KM   = 170;   // g CO₂e per km driven

interface CalcInput {
  sizeMB: number;
  recipientCount: number;
  isIntranet: boolean;
}

interface CalcResult {
  gCO2e: number;
  tier: "low" | "med" | "high";
  tierLabel: "LOW" | "MED" | "HIGH";
  color: string;
  drivingLine: string;
  sizeMB: number;
  recipientCount: number;
}

function calcFootprint(input: CalcInput): CalcResult {
  const { sizeMB, recipientCount, isIntranet } = input;
  const iMix    = isIntranet ? I_INTRANET : I_INTERNET;
  const rFactor = Math.min(1 + 0.25 * (recipientCount - 1), R_CAP);
  const gCO2e   = (E_BASE + E_DATA * sizeMB * iMix) * rFactor;
  const km      = gCO2e / G_PER_KM;

  const meters      = Math.round(km * 1000);
  const drivingLine = meters < 1000
    ? `≈ ${meters} m driven`
    : `≈ ${km.toFixed(2)} km driven`;

  let tier: "low" | "med" | "high";
  let tierLabel: "LOW" | "MED" | "HIGH";
  let color: string;

  if (gCO2e < 2) {
    tier = "low";  tierLabel = "LOW";  color = "#2e7d4f";
  } else if (gCO2e <= 10) {
    tier = "med";  tierLabel = "MED";  color = "#c19c00";
  } else {
    tier = "high"; tierLabel = "HIGH"; color = "#d13438";
  }

  return { gCO2e, tier, tierLabel, color, drivingLine, sizeMB, recipientCount };
}

// ═══════════════════════════════════════════════════════════════════════════════
// §2  WIDGET  (floating DOM element)
// ═══════════════════════════════════════════════════════════════════════════════

const WIDGET_ID = "ecfp-widget";
const STYLE_ID  = "ecfp-styles";

let widgetDismissed = false;
let widgetEl: HTMLDivElement | null = null;

const WIDGET_CSS = `
#ecfp-widget {
  position: fixed;
  bottom: 20px;
  right: 20px;
  z-index: 2147483647;
  width: 180px;
  background: #ffffff;
  border: 1px solid #edebe9;
  border-radius: 12px;
  box-shadow: 0 4px 16px rgba(0,0,0,0.18);
  padding: 12px 14px;
  font-family: -apple-system, "Segoe UI", Arial, sans-serif;
  font-size: 12px;
  color: #323130;
  user-select: none;
  box-sizing: border-box;
}
#ecfp-widget * {
  box-sizing: border-box;
}
#ecfp-widget.ecfp-hidden {
  display: none;
}
.ecfp-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 2px;
}
.ecfp-label {
  font-size: 10px;
  color: #605e5c;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  font-weight: 600;
}
.ecfp-label-compose {
  font-size: 10px;
  color: #0078d4;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  font-weight: 600;
}
.ecfp-close-btn {
  background: none;
  border: none;
  cursor: pointer;
  color: #a19f9d;
  font-size: 13px;
  line-height: 1;
  padding: 0;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 4px;
}
.ecfp-close-btn:hover {
  color: #323130;
  background: #f3f2f1;
}
.ecfp-value {
  font-size: 22px;
  font-weight: 700;
  line-height: 1.15;
  margin: 4px 0 3px;
}
.ecfp-value-unit {
  font-size: 12px;
  font-weight: 400;
}
.ecfp-badge {
  width: fit-content;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.3px;
  padding: 2px 8px;
  border-radius: 10px;
  margin-bottom: 6px;
}
.ecfp-badge-low  { background: #dff6dd; color: #107c10; }
.ecfp-badge-med  { background: #fff3cd; color: #856404; }
.ecfp-badge-high { background: #fde7e9; color: #d13438; }
.ecfp-factors,
.ecfp-driving {
  font-size: 10px;
  color: #605e5c;
  line-height: 1.55;
}
.ecfp-factors {
  border-top: 1px solid #f3f2f1;
  padding-top: 5px;
  margin-top: 2px;
}
.ecfp-live-tag {
  font-size: 9px;
  color: #0078d4;
  font-style: italic;
}
.ecfp-idle,
.ecfp-error-msg {
  font-size: 11px;
  color: #a19f9d;
  margin: 6px 0 2px;
}
.ecfp-tip {
  font-size: 10px;
  color: #323130;
  line-height: 1.4;
  margin-top: 5px;
}
.ecfp-note {
  font-size: 9px;
  color: #605e5c;
  line-height: 1.35;
  margin-top: 6px;
}
`;

function injectWidgetStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  try {
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = WIDGET_CSS;
    (document.head || document.documentElement).appendChild(s);
  } catch (_) { /* ignore */ }
}

/** One line of the widget. Lines are plain data so two renders can be compared. */
interface WidgetLine {
  cls: string;
  text: string;
  unit?: string;   // smaller text after the main value
  color?: string;
}

let labelEl: HTMLSpanElement | null = null;
let contentEl: HTMLDivElement | null = null;
let lastRendered = "";

/** Always textContent, never innerHTML, so nothing from an email can become markup. */
function buildLine(line: WidgetLine): HTMLDivElement {
  const div = document.createElement("div");
  div.className = line.cls;
  div.textContent = line.text;
  if (line.color) div.style.color = line.color;
  if (line.unit) {
    const unit = document.createElement("span");
    unit.className = "ecfp-value-unit";
    unit.textContent = line.unit;
    div.appendChild(unit);
  }
  return div;
}

function render(lines: WidgetLine[], isCompose: boolean = false): void {
  if (!labelEl || !contentEl) return;

  // Skip identical content: we re-check often, and needless DOM writes would
  // make the page do work for nothing.
  const key = JSON.stringify([lines, isCompose]);
  if (key === lastRendered) return;
  lastRendered = key;

  labelEl.className   = isCompose ? "ecfp-label-compose" : "ecfp-label";
  labelEl.textContent = isCompose ? "eCFP · Composing" : "eCFP";
  contentEl.replaceChildren(...lines.map(buildLine));
}

function tipFor(r: CalcResult, attachmentMB: number): string | null {
  if (r.tier === "low") return null;
  // Only one tip, and the attachment goes first: over 1 MB it is at least 95% of
  // the total, while cutting the recipient multiplier (max 3x) saves two thirds at most.
  if (attachmentMB > 1) return "💡 Share a link instead of attaching";
  if (r.recipientCount > 5) return "💡 Trim the recipient list";
  return null;
}

function renderResult(r: CalcResult, attachmentMB: number, isCompose: boolean): void {
  const n = r.recipientCount;
  const tip = tipFor(r, attachmentMB);
  const lines: WidgetLine[] = [
    { cls: "ecfp-value", text: r.gCO2e.toFixed(2), unit: " g CO₂e", color: r.color },
    { cls: `ecfp-badge ecfp-badge-${r.tier}`, text: r.tierLabel },
    { cls: "ecfp-factors", text: `📦 ${r.sizeMB.toFixed(2)} MB · ${n} recipient${n !== 1 ? "s" : ""}` },
    { cls: "ecfp-driving", text: r.drivingLine },
  ];
  if (isCompose) lines.push({ cls: "ecfp-live-tag", text: "Live draft estimate" });
  if (tip) lines.push({ cls: "ecfp-tip", text: tip });
  lines.push({ cls: "ecfp-note", text: "Illustrative estimate. Based on older figures that are under review." });
  render(lines, isCompose);
}

function createWidget(): HTMLDivElement {
  injectWidgetStyles();

  const el = document.createElement("div");
  el.id = WIDGET_ID;

  // The header is built once and never replaced. A browser only fires "click" if
  // mousedown and mouseup hit the same element, so re-creating × loses clicks.
  const header = document.createElement("div");
  header.className = "ecfp-header";
  labelEl = document.createElement("span");
  const close = document.createElement("button");
  close.id = "ecfp-close";
  close.className = "ecfp-close-btn";
  close.type = "button";
  close.title = "Close";
  close.textContent = "×";
  close.addEventListener("click", () => setWidgetHidden(true));
  header.append(labelEl, close);

  contentEl = document.createElement("div");
  el.append(header, contentEl);
  document.body.appendChild(el);
  return el;
}

function setWidgetHidden(hidden: boolean): void {
  widgetDismissed = hidden;
  widgetEl?.classList.toggle("ecfp-hidden", hidden);
  if (!hidden) refresh(); // nothing was calculated while hidden
}

// ═══════════════════════════════════════════════════════════════════════════════
// §3  PAGE SELECTORS
// Gmail and Outlook publish no stable markup, so when a site changes its layout
// this is the place to fix.
// ═══════════════════════════════════════════════════════════════════════════════

const GMAIL = {
  subject:         "h2.hP",
  message:         ".adn",                      // an expanded message; collapsed ones have no .adn
  messageBody:     ".a3s.aiL, .ii.gt, .a3s",
  sender:          ".gD[email]",
  recipients:      ".g2[email], .wX span[email]",
  readTile:        ".aZo, [download_url]",
  composeBody:     "[g_editable='true'], .Am.Al.editable, [contenteditable='true'][aria-label*='Message Body']",
  composeRoots:    ["[role='dialog']", ".M9", ".ip"],  // popup, then inline reply
  composeFields:   "[name='subjectbox'], .aoD, .fX, [name='to']",
  subjectBox:      "[name='subjectbox']",
  composeChips:    "span[email], [data-hovercard-id*='@']:not(img)", // img = the user's own avatar
  composeTile:     ".dL, [aria-label^='Attachment:']",
  composeTileName: ".vI",                       // the size is its sibling, "(120K)"
  quoted:          ".gmail_quote",
  // Where the signed-in address can be found
  fromField:       "input[name='from']",
  account:         "a[aria-label*='@'][href*='accounts.google.com'], [aria-label^='Google Account'], header a[aria-label*='@']",
};

// ▼▼▼ OUTLOOK SELECTORS ▼▼▼
// Only the MailReadCompose pane has been seen on the real site. Everything else
// here is a best guess until the layout of an open email has been captured.
const OUTLOOK = {
  panes: [                                      // tried in this order
    "[data-app-section='ReadingPane']",
    "[data-app-section='MailReadCompose']",     // seen on outlook.live.com; holds reading AND composing
    "[role='main']",
  ],
  heading:        "[role='heading'], h1",
  messageBody:    "[role='document'], [data-testid='EmailBody'], [aria-label*='message body' i]",
  sender:         "[data-testid*='sender' i], .OZZZK, [aria-label^='From:' i]",
  recipients:     "[data-testid*='recipient' i], ._EType_RECIPIENT_ENTITY",
  recipientLines: "[aria-label^='To:' i], [aria-label^='Cc:' i], [aria-label^='Bcc:' i]",
  addresses:      "span[title*='@'], a[href^='mailto:']",
  tiles:          "[role='listbox'][aria-label*='attachment' i] [role='option']",
  looseTiles:     "[data-testid*='attachment' i], [aria-label*='attachment' i]",
  editable:       "[contenteditable='true']",
  composeRoots:   "[data-testid='ComposeSurface'], [role='dialog']",
  subjectField:   ":is(input, [contenteditable='true']):is([aria-label*='subject' i], [placeholder*='subject' i]), [data-testid='subject-field']",
  // Must be the field itself: the "To: Bob" line of an open email must not match.
  recipientField: ":is(input, button, [role='button'], [contenteditable='true']):is([aria-label='To' i], [aria-label='To:' i], [aria-label^='To recipients' i])",
  // Where the signed-in address can be found
  fromField:      "button[aria-label^='From' i], [data-testid*='from' i]",
  account:        "#mectrl_currentAccount_secondary, #mectrl_main_trigger, #O365_MainLink_Me, [aria-label^='Account manager' i]",
  folderAccount:  "[role='tree'] [title*='@'], [role='navigation'] [role='treeitem'][title*='@']",
};
// ▲▲▲ OUTLOOK SELECTORS ▲▲▲

// ═══════════════════════════════════════════════════════════════════════════════
// §4  SHARED HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

interface EmailMeta {
  recipientCount: number;
  sizeMB: number;
  attachmentMB: number;
  isIntranet: boolean;
}

/** `email` is "" when the page shows only a name. */
interface Person {
  name: string;
  email: string;
}

function emailFrom(text: string | null | undefined): string {
  const m = (text ?? "").match(/[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/);
  return m ? m[0].toLowerCase() : "";
}

function domainOf(email: string): string {
  return email.slice(email.indexOf("@") + 1);
}

function queryAll(root: ParentNode, selector: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector));
}

/** Both sites can keep closed drafts and old emails in the DOM, only hidden. */
function isElementVisible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== "hidden";
}

function outermost(els: HTMLElement[]): HTMLElement[] {
  return els.filter((el) => !els.some((other) => other !== el && other.contains(el)));
}

/** De-duplicates by address, or by name when there is no address. */
function uniquePeople(people: Person[]): Person[] {
  const byKey = new Map<string, Person>();
  people.filter((p) => p.email).forEach((p) => byKey.set(p.email, p));
  const namesWithEmail = new Set([...byKey.values()].map((p) => p.name.toLowerCase()));
  people.filter((p) => !p.email && p.name).forEach((p) => {
    const name = p.name.toLowerCase();
    if (!namesWithEmail.has(name)) byKey.set(name, p);
  });
  return [...byKey.values()];
}

/** The internal discount needs proof: an unknown sender or recipient means internet. */
function isInternal(senderEmail: string, recipients: Person[]): boolean {
  return senderEmail !== "" && recipients.length > 0 &&
    recipients.every((p) => p.email !== "" && domainOf(p.email) === domainOf(senderEmail));
}

function buildMeta(senderEmail: string, recipients: Person[], bodyLen: number, attachmentMB: number): EmailMeta {
  return {
    recipientCount: Math.max(recipients.length, 1),
    sizeMB: Math.max(bodyLen / (1024 * 1024) + attachmentMB, 0.01),
    attachmentMB,
    isIntranet: isInternal(senderEmail, recipients),
  };
}

// ── Attachment sizes ──────────────────────────────────────────────────────────

const DEFAULT_ATTACHMENT_MB = 0.5; // used only when a tile shows no size
const SIZE = "(\\d[\\d.,]*)\\s*(bytes?|[kmg]b?|b)";
// A size must be the whole text ("2 MB", "(2,048K)") or come right after a file
// extension ("a.pdf (120K)"). That is what stops "report 5 MB.pdf" from counting.
const SIZE_ALONE      = new RegExp(`^\\(?\\s*${SIZE}\\s*\\)?$`, "i");
const SIZE_AFTER_NAME = new RegExp(`\\.[a-z0-9]{1,5}[\\s(,•·-]+${SIZE}\\b(?!\\.\\w)`, "i");
const FILE_NAME       = /^\S.*\.[a-z0-9]{1,5}$/i;

function sizeToMB(match: RegExpMatchArray): number {
  // "2,048K" uses a thousands comma, "1,5 MB" a decimal one
  const n = parseFloat(match[1].replace(/,(?=\d{3}(?!\d))/g, "").replace(",", "."));
  switch (match[2][0].toLowerCase()) {
    case "g": return n * 1024;
    case "m": return n;
    case "k": return n / 1024;
    default:  return n / (1024 * 1024);
  }
}

/** Text sitting directly in each element, so nested wrappers do not repeat it. */
function ownTexts(root: HTMLElement): string[] {
  return [root, ...queryAll(root, "*")]
    .map((el) => Array.from(el.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent ?? "").join("").trim())
    .filter(Boolean);
}

function labelsOf(el: HTMLElement): string[] {
  return [el.getAttribute("aria-label"), el.getAttribute("title")].filter((s): s is string => !!s);
}

function tileMB(tile: HTMLElement): number {
  const texts = ownTexts(tile);
  // Last match, because both sites show the size after the name
  const alone = texts.map((t) => t.match(SIZE_ALONE)).filter((m) => m !== null).pop();
  if (alone) return sizeToMB(alone);
  for (const text of [...texts, ...labelsOf(tile)]) {
    const m = text.match(SIZE_AFTER_NAME);
    if (m) return sizeToMB(m);
  }
  return DEFAULT_ATTACHMENT_MB;
}

/** Counts each file once, however many matching elements its tile is made of. */
function sumTiles(tiles: HTMLElement[]): number {
  return outermost([...new Set(tiles)]).reduce((sum, tile) => sum + tileMB(tile), 0);
}

// ── Drafts ────────────────────────────────────────────────────────────────────

interface Draft {
  root: HTMLElement;
  body: HTMLElement | null;
}

/** With several drafts open, use the one being typed in, else the last one. */
function pickDraft(drafts: Draft[]): Draft | null {
  return drafts.find((d) => d.root.contains(document.activeElement)) ?? drafts[drafts.length - 1] ?? null;
}

// ═══════════════════════════════════════════════════════════════════════════════
// §5  GMAIL
// ═══════════════════════════════════════════════════════════════════════════════

function gmailPeople(els: HTMLElement[]): Person[] {
  return uniquePeople(els.map((el) => ({
    name: el.textContent?.trim() ?? "",
    email: emailFrom(el.getAttribute("email") ?? el.getAttribute("data-hovercard-id")),
  })));
}

function extractGmail(): EmailMeta | null {
  const subject = queryAll(document, GMAIL.subject).find(isElementVisible);
  if (!subject) return null;

  // Everything below is read from ONE message. Mixing the first body with the
  // whole thread's recipients would describe an email nobody sent.
  const message = queryAll(document, GMAIL.message).filter(isElementVisible).pop()
    ?? subject.closest<HTMLElement>("[role='main']") ?? document.body;

  const body = message.querySelector<HTMLElement>(GMAIL.messageBody);
  return buildMeta(
    emailFrom(message.querySelector(GMAIL.sender)?.getAttribute("email")),
    gmailPeople(queryAll(message, GMAIL.recipients)),
    (body?.textContent ?? "").length,
    sumTiles(queryAll(message, GMAIL.readTile)),
  );
}

function gmailOwnAddress(compose: HTMLElement): string {
  // The draft's own From field first: it is right even when sending from an alias
  const from = emailFrom(compose.querySelector<HTMLInputElement>(GMAIL.fromField)?.value);
  if (from) return from;
  for (const el of queryAll(document, GMAIL.account)) {
    const email = emailFrom(el.getAttribute("aria-label"));
    if (email) return email;
  }
  // Tab title is "<subject> - me@acme.com - Acme Mail". Anchored to the end,
  // because the subject could contain someone else's address.
  return emailFrom(document.title.match(/ - (\S+@\S+) - [^@]*$/)?.[1]);
}

function findGmailDraft(): Draft | null {
  const drafts: Draft[] = [];
  // Start from the editable body, not the subject box: inline replies have no
  // visible subject. The compose fields check keeps out other text boxes (chat).
  for (const body of queryAll(document, GMAIL.composeBody).filter(isElementVisible)) {
    const root = GMAIL.composeRoots
      .map((selector) => body.closest<HTMLElement>(selector))
      .find((el) => el?.querySelector(GMAIL.composeFields));
    if (root) drafts.push({ root, body });
  }
  if (drafts.length > 0) return pickDraft(drafts);

  // Fallback if Gmail renames the body: a visible subject box still means composing
  const subject = queryAll(document, GMAIL.subjectBox).find(isElementVisible);
  const root = subject?.closest<HTMLElement>("[role='dialog']") ?? subject?.closest<HTMLElement>(".nH") ?? subject?.parentElement;
  return root ? { root, body: null } : null;
}

function extractGmailCompose(): EmailMeta | null {
  const draft = findGmailDraft();
  if (!draft) return null;
  const { root, body } = draft;

  // Gmail holds recipients twice (summary line and chips) and hides one of them,
  // so prefer what is visible. Text inside the body is never a recipient.
  const chips = queryAll(root, GMAIL.composeChips).filter((el) => !body?.contains(el));
  const visible = chips.filter(isElementVisible);

  // innerHTML length is closer to the bytes sent than plain text. The quoted
  // email is left out: Gmail adds it to the draft only once "..." is expanded,
  // and the number should not jump because of that click.
  let bodyLen = 0;
  if (body) {
    bodyLen = body.innerHTML.length;
    outermost(queryAll(body, GMAIL.quoted)).forEach((q) => { bodyLen -= q.outerHTML.length; });
  }

  // From each file name go up to its tile, because the size sits next to the name
  const tiles = [
    ...queryAll(root, GMAIL.composeTile),
    ...queryAll(root, GMAIL.composeTileName).map((el) => el.parentElement ?? el),
  ].filter((el) => !body?.contains(el));

  return buildMeta(
    gmailOwnAddress(root),
    gmailPeople(visible.length > 0 ? visible : chips),
    bodyLen,
    sumTiles(tiles),
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// §6  OUTLOOK
// ═══════════════════════════════════════════════════════════════════════════════

const ACTION_LABEL = /^(add|attach|browse|collapse|delete|download|expand|more|open|preview|remove|save|show|view)\b/i;

/** "Remove Bob" or "Download report.pdf" is a control, not a person or a file. */
function isActionButton(el: HTMLElement): boolean {
  return el.matches("button, [role='button']") &&
    ACTION_LABEL.test(el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "");
}

// ── People ────────────────────────────────────────────────────────────────────

/** Reads one name, or a "To: Bob Ray; Cy Poe; +3 others" line. Splits on ";" only: "Ray, Bob" is one person. */
function parsePeople(text: string, emailHint = ""): Person[] {
  const parts = text.replace(/[\u200B-\u200D\uFEFF×✕]/g, "").replace(/^\s*(to|cc|bcc):/i, "").split(";");
  return parts.flatMap((part): Person[] => {
    const name = part.replace(/<.*>/, "").trim();
    const email = emailFrom(part) || (parts.length === 1 ? emailHint : "");
    if (!email && (!name || /^(to|cc|bcc|recipients?)$/i.test(name))) return []; // only a field label
    const others = name.match(/^(?:and |\+ ?)?(\d+) (?:others?|more)$/i);
    if (others) {
      return Array.from({ length: Number(others[1]) }, (_, i) => ({ name: `(other ${i + 1})`, email: "" }));
    }
    return [{ name, email }];
  });
}

function personFrom(el: HTMLElement): Person[] {
  const email = [el, ...queryAll(el, "[title*='@'], [aria-label*='@'], a[href^='mailto:']")]
    .map((h) => [...labelsOf(h), h.getAttribute("href")].map(emailFrom).find(Boolean))
    .find(Boolean);
  return parsePeople(el.textContent?.trim() || labelsOf(el)[0] || "", email);
}

/** Matches can be nested (list > chip > name). Go into an element only if it holds several people. */
function peopleFrom(els: HTMLElement[]): Person[] {
  return uniquePeople(outermost(els).flatMap((el) => {
    const inner = els.filter((other) => other !== el && el.contains(other));
    const innerPeople = inner.length > 0 ? peopleFrom(inner) : [];
    return innerPeople.length > 1 ? innerPeople : personFrom(el);
  }));
}

function outlookRecipients(root: HTMLElement, body: HTMLElement | null, senderEmail: string): Person[] {
  const outsideBody = (selector: string) =>
    queryAll(root, selector).filter((el) => !body?.contains(el) && !isActionButton(el));

  const direct = peopleFrom(outsideBody(OUTLOOK.recipients));
  if (direct.length > 0) return direct;
  const lines = uniquePeople(outsideBody(OUTLOOK.recipientLines).flatMap((el) => parsePeople(el.getAttribute("aria-label") ?? "")));
  if (lines.length > 0) return lines;
  // Last resort: any address in the header, which can include the sender's
  return peopleFrom(outsideBody(OUTLOOK.addresses)).filter((p) => p.email !== senderEmail);
}

// ── Attachments ───────────────────────────────────────────────────────────────

/** The loose selector matches lists, tiles and parts of tiles; reduce that to one element per file. */
function onePerFile(els: HTMLElement[]): HTMLElement[] {
  return outermost(els).flatMap((el) => {
    const texts = ownTexts(el);
    const sizes = texts.filter((t) => SIZE_ALONE.test(t)).length;
    const names = new Set(texts.filter((t) => FILE_NAME.test(t) || SIZE_AFTER_NAME.test(t))).size;
    const inner = els.filter((other) => other !== el && el.contains(other));
    if (inner.length > 0 && Math.max(sizes, names) > 1) return onePerFile(inner); // a list of files
    const labelled = labelsOf(el).some((t) => /\.[a-z0-9]{1,5}\b/i.test(t));
    return sizes > 0 || names > 0 || labelled ? [el] : []; // else e.g. an "Attachments" heading
  });
}

function outlookAttachmentMB(root: HTMLElement, body: HTMLElement | null): number {
  const outsideBody = (selector: string) =>
    queryAll(root, selector).filter((el) => !body?.contains(el) &&
      // The tile itself may be a button ("Open report.pdf"); a visible size gives it away
      (!isActionButton(el) || ownTexts(el).some((t) => SIZE_ALONE.test(t))));
  const tiles = outsideBody(OUTLOOK.tiles);
  return sumTiles(tiles.length > 0 ? tiles : onePerFile(outsideBody(OUTLOOK.looseTiles)));
}

// ── Read ──────────────────────────────────────────────────────────────────────

function extractOutlook(): EmailMeta | null {
  const pane = OUTLOOK.panes
    .map((selector) => queryAll(document, selector).find(isElementVisible))
    .find((el) => el !== undefined);
  if (!pane) return null;

  const bodies = outermost(queryAll(pane, OUTLOOK.messageBody).filter(isElementVisible));
  const body = bodies[bodies.length - 1] ?? null;

  // In a conversation, widen from the last body until just before the next
  // message would be included, so all values come from one message.
  let message = pane;
  if (body && bodies.length > 1) {
    message = body;
    while (message.parentElement && bodies.filter((b) => message.parentElement!.contains(b)).length === 1) {
      message = message.parentElement;
    }
  }

  const senderEl = queryAll(message, OUTLOOK.sender).find((el) => !body?.contains(el));
  const senderEmail = senderEl ? personFrom(senderEl)[0]?.email ?? "" : "";
  const recipients = outlookRecipients(message, body, senderEmail);

  // The pane exists even with no email open, so ask for real signs of an email
  const hasHeader = pane.querySelector(OUTLOOK.heading) !== null && (senderEl !== undefined || recipients.length > 0);
  if (!body && !hasHeader) return null;

  return buildMeta(senderEmail, recipients, (body?.textContent ?? "").length, outlookAttachmentMB(message, body));
}

// ── Compose ───────────────────────────────────────────────────────────────────

function outlookOwnAddress(compose: HTMLElement): string {
  for (const el of [...queryAll(compose, OUTLOOK.fromField), ...queryAll(document, OUTLOOK.account)]) {
    const email = [...labelsOf(el), el.textContent].map(emailFrom).find(Boolean);
    if (email) return email;
  }
  // The folder list can also show shared mailboxes, so trust it only if it names one address
  const listed = new Set(queryAll(document, OUTLOOK.folderAccount).map((el) => emailFrom(el.getAttribute("title"))).filter(Boolean));
  return listed.size === 1 ? [...listed][0] : "";
}

/** Finds the part of the page that holds one draft, or null if `body` is not an email draft. */
function outlookDraftRoot(body: HTMLElement): HTMLElement | null {
  const hasField = (el: HTMLElement) =>
    [...queryAll(el, OUTLOOK.subjectField), ...queryAll(el, OUTLOOK.recipientField)].some(isElementVisible);

  const known = body.closest<HTMLElement>(OUTLOOK.composeRoots);
  if (known) return hasField(known) ? known : null;

  // Unknown layout: widen from the body to the whole pane, so the recipient and
  // attachment rows are included, but stop before an email that is being replied to.
  const pane = body.closest<HTMLElement>("[role='main']");
  const otherBodies = queryAll(document, OUTLOOK.messageBody)
    .filter((el) => !el.contains(body) && !body.contains(el) && isElementVisible(el));
  let root = body;
  while (root !== pane && root.parentElement && root.parentElement !== document.body &&
         !otherBodies.some((el) => root.parentElement!.contains(el))) {
    root = root.parentElement;
    if (!pane && hasField(root)) break; // no pane to limit us, so take the smallest match
  }
  return hasField(root) ? root : null;
}

function findOutlookDraft(): Draft | null {
  const drafts: Draft[] = [];
  // Needs a visible editable body AND a subject or To field; a "New message"
  // button or a search box alone must not count as composing.
  for (const body of queryAll(document, OUTLOOK.editable).filter(isElementVisible)) {
    // Outlook's To/Cc/Subject fields can be editable elements too
    if (/^(to|cc|bcc|from|search|(add a )?subject)\b/i.test(body.getAttribute("aria-label") ?? "")) continue;
    const root = outlookDraftRoot(body);
    if (root) drafts.push({ root, body });
  }
  return pickDraft(drafts);
}

function extractOutlookCompose(): EmailMeta | null {
  const draft = findOutlookDraft();
  if (!draft) return null;
  const { root, body } = draft;
  return buildMeta(
    outlookOwnAddress(root),
    outlookRecipients(root, body, ""),
    (body?.textContent ?? "").length,
    outlookAttachmentMB(root, body),
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// §7  ORCHESTRATION
// ═══════════════════════════════════════════════════════════════════════════════

const isGmail = window.location.hostname === "mail.google.com";

const DEBOUNCE_MS = 600;   // let a burst of page changes settle
const MAX_WAIT_MS = 1500;  // but never wait longer than this
const POLL_MS     = 1500;

/** In compose mode the widget moves left, because Gmail's compose window opens bottom-right. */
function setWidgetSide(side: "left" | "right"): void {
  if (!widgetEl || widgetEl.dataset.side === side) return;
  widgetEl.dataset.side = side;
  widgetEl.style.left  = side === "left" ? "20px" : "auto";
  widgetEl.style.right = side === "left" ? "auto" : "20px";
}

/**
 * Reads the page and updates the widget. Compose or read mode is worked out from
 * the page every time instead of being remembered, so it cannot get stuck.
 */
function refresh(): void {
  if (!widgetEl || widgetDismissed) return;
  try {
    const draft = isGmail ? extractGmailCompose() : extractOutlookCompose();
    const meta  = draft ?? (isGmail ? extractGmail() : extractOutlook());
    setWidgetSide(draft ? "left" : "right");
    if (meta) {
      renderResult(calcFootprint(meta), meta.attachmentMB, draft !== null);
    } else {
      render([{ cls: "ecfp-idle", text: "Open an email to see its footprint" }]);
    }
  } catch (_) {
    render([{ cls: "ecfp-error-msg", text: "Unable to read email" }]);
  }
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let firstRequestAt = 0;

/**
 * Debounce with a maximum wait. A plain debounce restarts on every change, so a
 * page that never goes quiet would keep the previous email's number on screen.
 */
function scheduleRefresh(): void {
  const now = Date.now();
  if (refreshTimer === null) firstRequestAt = now;
  else clearTimeout(refreshTimer);
  const wait = Math.max(0, Math.min(DEBOUNCE_MS, firstRequestAt + MAX_WAIT_MS - now));
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    refresh();
  }, wait);
}

function init(): void {
  if (document.getElementById(WIDGET_ID)) return;
  widgetEl = createWidget();
  refresh();

  // Ignore our own changes, otherwise every render would trigger the next one
  new MutationObserver((records) => {
    if (records.some((r) => !widgetEl?.contains(r.target))) scheduleRefresh();
  }).observe(document.body, { childList: true, subtree: true });

  window.addEventListener("hashchange", scheduleRefresh);
  window.addEventListener("popstate", scheduleRefresh);

  // The observer does not see typing or elements shown/hidden by style alone.
  // Polling covers both, and an unchanged result writes nothing to the page.
  setInterval(refresh, POLL_MS);

  // Sent by background.ts when the toolbar icon is clicked
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "ECFP_TOGGLE_WIDGET") setWidgetHidden(!widgetDismissed);
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
