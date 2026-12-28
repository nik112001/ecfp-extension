// ─────────────────────────────────────────────────────────────────────────────
// eCFP — Email Carbon Footprint  |  content script (single-file, no imports)
// ─────────────────────────────────────────────────────────────────────────────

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
  display: inline-block;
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
.ecfp-factors {
  font-size: 10px;
  color: #605e5c;
  line-height: 1.55;
  border-top: 1px solid #f3f2f1;
  padding-top: 5px;
  margin-top: 2px;
}
.ecfp-live-tag {
  font-size: 9px;
  color: #0078d4;
  font-style: italic;
}
.ecfp-calculating {
  font-size: 11px;
  color: #605e5c;
  font-style: italic;
  margin: 6px 0 2px;
}
.ecfp-error-msg {
  font-size: 11px;
  color: #a19f9d;
  margin: 6px 0 2px;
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

function buildCloseButton(): string {
  return `<button class="ecfp-close-btn" id="ecfp-close" title="Close">×</button>`;
}

function renderCalculating(el: HTMLDivElement): void {
  el.innerHTML = `
    <div class="ecfp-header">
      <span class="ecfp-label">eCFP</span>
      ${buildCloseButton()}
    </div>
    <div class="ecfp-calculating">Calculating…</div>
  `;
}

function renderError(el: HTMLDivElement, msg: string): void {
  el.innerHTML = `
    <div class="ecfp-header">
      <span class="ecfp-label">eCFP</span>
      ${buildCloseButton()}
    </div>
    <div class="ecfp-error-msg">${msg}</div>
  `;
}

function renderResult(el: HTMLDivElement, r: CalcResult, isCompose: boolean = false): void {
  const rCount = r.recipientCount;
  const labelClass = isCompose ? "ecfp-label-compose" : "ecfp-label";
  const labelText  = isCompose ? "eCFP · Composing" : "eCFP";
  el.innerHTML = `
    <div class="ecfp-header">
      <span class="${labelClass}">${labelText}</span>
      ${buildCloseButton()}
    </div>
    <div class="ecfp-value" style="color:${r.color}">
      ${r.gCO2e.toFixed(2)}<span class="ecfp-value-unit"> g CO₂e</span>
    </div>
    <span class="ecfp-badge ecfp-badge-${r.tier}">${r.tierLabel}</span>
    <div class="ecfp-factors">
      <div>📦 ${r.sizeMB.toFixed(2)} MB · ${rCount} recipient${rCount !== 1 ? "s" : ""}</div>
      <div>${r.drivingLine}</div>
      ${isCompose ? '<div class="ecfp-live-tag">Live draft estimate</div>' : ""}
    </div>
  `;
}

function attachCloseHandler(el: HTMLDivElement): void {
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "ecfp-close" || t.closest("#ecfp-close")) {
      widgetDismissed = true;
      el.classList.add("ecfp-hidden");
    }
  });
}

function createWidget(): HTMLDivElement {
  injectWidgetStyles();

  const existing = document.getElementById(WIDGET_ID) as HTMLDivElement | null;
  if (existing) return existing;

  const el = document.createElement("div");
  el.id = WIDGET_ID;
  renderCalculating(el);
  attachCloseHandler(el);

  try {
    document.body.appendChild(el);
  } catch (_) { /* body may not be ready yet */ }

  return el;
}

function showCalculating(el: HTMLDivElement): void {
  renderCalculating(el);
}

function showError(el: HTMLDivElement, msg: string): void {
  renderError(el, msg);
}

function updateWidget(el: HTMLDivElement, result: CalcResult, isCompose: boolean = false): void {
  renderResult(el, result, isCompose);
}

// ═══════════════════════════════════════════════════════════════════════════════
// §3  EMAIL META EXTRACTION  (read mode)
// ═══════════════════════════════════════════════════════════════════════════════

interface EmailMeta {
  subject: string;
  senderDomain: string;
  recipientCount: number;
  sizeMB: number;
  isIntranet: boolean;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function domainFrom(emailOrText: string): string {
  const m = emailOrText.match(/@([\w.-]+)/);
  return m ? m[1].toLowerCase() : "";
}

function textLengthToMB(len: number): number {
  return len / (1024 * 1024);
}

function parseAttachmentSize(text: string): number {
  const mb = text.match(/([\d.]+)\s*mb/i);
  if (mb) return parseFloat(mb[1]);
  const kb = text.match(/([\d.]+)\s*kb/i);
  if (kb) return parseFloat(kb[1]) / 1024;
  return 0.5;
}

// ── Gmail read ────────────────────────────────────────────────────────────────

function extractGmail(): EmailMeta | null {
  try {
    const subjectEl = document.querySelector<HTMLElement>("h2.hP");
    if (!subjectEl || !subjectEl.textContent?.trim()) return null;
    const subject = subjectEl.textContent.trim();

    let senderDomain = "";
    const senderEl = document.querySelector<HTMLElement>(".gD[email]");
    if (senderEl) senderDomain = domainFrom(senderEl.getAttribute("email") ?? "");
    if (!senderDomain) {
      const goEl = document.querySelector<HTMLElement>(".go");
      if (goEl) senderDomain = domainFrom(goEl.textContent ?? "");
    }

    const recipientDomains: string[] = [];
    document.querySelectorAll<HTMLElement>(".g2[email]").forEach((el) => {
      recipientDomains.push(domainFrom(el.getAttribute("email") ?? ""));
    });
    if (recipientDomains.length === 0) {
      document.querySelectorAll<HTMLElement>(".wX span[email]").forEach((el) => {
        recipientDomains.push(domainFrom(el.getAttribute("email") ?? ""));
      });
    }
    const recipientCount = Math.max(recipientDomains.length, 1);

    let bodyLen = 0;
    const bodyEl =
      document.querySelector(".a3s.aiL") ??
      document.querySelector(".ii.gt") ??
      document.querySelector(".a3s");
    if (bodyEl) bodyLen = (bodyEl.textContent ?? "").length;

    let attachMB = 0;
    const attEls = document.querySelectorAll<HTMLElement>(".aZo .aV3, .aQH span");
    attEls.forEach((el) => { attachMB += parseAttachmentSize(el.textContent ?? ""); });
    const tileCt = document.querySelectorAll(".aZo").length;
    if (tileCt > 0 && attachMB === 0) attachMB = tileCt * 0.5;

    const sizeMB = Math.max(textLengthToMB(bodyLen) + attachMB, 0.01);
    const isIntranet =
      senderDomain.length > 0 &&
      recipientDomains.length > 0 &&
      recipientDomains.every((d) => d === senderDomain);

    return { subject, senderDomain, recipientCount, sizeMB, isIntranet };
  } catch (_) {
    return null;
  }
}

// ── Outlook read ──────────────────────────────────────────────────────────────

function extractOutlook(): EmailMeta | null {
  try {
    const pane =
      document.querySelector<HTMLElement>("[data-app-section='ReadingPane']") ??
      document.querySelector<HTMLElement>("[role='main']");
    if (!pane) return null;

    const headingEl =
      pane.querySelector<HTMLElement>("[role='heading'][aria-level='1']") ??
      pane.querySelector<HTMLElement>("h1") ??
      pane.querySelector<HTMLElement>("[role='heading']");
    if (!headingEl || !headingEl.textContent?.trim()) return null;
    const subject = headingEl.textContent.trim();

    let senderDomain = "";
    const senderEl =
      pane.querySelector<HTMLElement>("[data-testid*='sender']") ??
      pane.querySelector<HTMLElement>("[data-testid='SenderName']") ??
      pane.querySelector<HTMLElement>(".OZZZK");
    if (senderEl) {
      const raw =
        senderEl.getAttribute("title") ??
        senderEl.getAttribute("aria-label") ??
        senderEl.textContent ?? "";
      senderDomain = domainFrom(raw);
    }

    const recipientDomains: string[] = [];
    pane.querySelectorAll<HTMLElement>("[data-testid*='recipient']").forEach((el) => {
      const raw =
        el.getAttribute("title") ??
        el.getAttribute("aria-label") ??
        el.textContent ?? "";
      const d = domainFrom(raw);
      if (d) recipientDomains.push(d);
    });
    if (recipientDomains.length === 0) {
      pane.querySelectorAll<HTMLAnchorElement>("a[href^='mailto:']").forEach((el) => {
        const d = domainFrom(el.href.replace("mailto:", ""));
        if (d) recipientDomains.push(d);
      });
    }
    const recipientCount = Math.max(recipientDomains.length, 1);

    let bodyLen = 0;
    const bodyEl =
      pane.querySelector<HTMLElement>("[role='document']") ??
      pane.querySelector<HTMLElement>("[data-testid='EmailBody']") ??
      pane.querySelector<HTMLElement>("[aria-label*='message']");
    if (bodyEl) bodyLen = (bodyEl.textContent ?? "").length;

    let attachMB = 0;
    const attEls = pane.querySelectorAll<HTMLElement>(
      "[data-testid*='attachment'], [aria-label*='attachment'], [aria-label*='Attachment']"
    );
    attEls.forEach((el) => { attachMB += parseAttachmentSize(el.textContent ?? ""); });
    if (attEls.length > 0 && attachMB === 0) attachMB = attEls.length * 0.5;

    const sizeMB = Math.max(textLengthToMB(bodyLen) + attachMB, 0.01);
    const isIntranet =
      senderDomain.length > 0 &&
      recipientDomains.length > 0 &&
      recipientDomains.every((d) => d === senderDomain);

    return { subject, senderDomain, recipientCount, sizeMB, isIntranet };
  } catch (_) {
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// §3b  COMPOSE META EXTRACTION
// ═══════════════════════════════════════════════════════════════════════════════

// ── Gmail compose ─────────────────────────────────────────────────────────────

function isElementVisible(el: HTMLElement): boolean {
  // Gmail keeps [name='subjectbox'] in the DOM even when compose is closed (hidden).
  // Check it actually has dimensions — display:none / visibility:hidden elements have 0.
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function findGmailComposeDialog(): Element | null {
  const subjectEl = document.querySelector<HTMLElement>("[name='subjectbox']");
  // Must be visible — Gmail hides this element when compose is not open
  if (subjectEl && isElementVisible(subjectEl)) {
    const dialogAncestor = subjectEl.closest("[role='dialog']");
    if (dialogAncestor) return dialogAncestor;
    const apContainer = subjectEl.closest(".nH");
    if (apContainer) return apContainer;
    return subjectEl.parentElement ?? subjectEl;
  }
  return null;
}

function extractGmailCompose(): EmailMeta | null {
  try {
    const dialog = findGmailComposeDialog();
    if (!dialog) return null;

    // Recipients — chips inside the compose area only.
    // IMPORTANT: scope to dialog to avoid picking up span[email] from the inbox list.
    const recipientDomains: string[] = [];
    // To field chips use span[email] but only within the compose header (above the body)
    const composeHeader = dialog.querySelector<HTMLElement>(".aoD, .fX, [jsaction*='removechip']")
      ?? dialog;
    composeHeader.querySelectorAll<HTMLElement>("span[email]").forEach((el) => {
      const d = domainFrom(el.getAttribute("email") ?? "");
      if (d) recipientDomains.push(d);
    });
    // Fallback: data-hovercard-id scoped to compose header
    if (recipientDomains.length === 0) {
      composeHeader.querySelectorAll<HTMLElement>("[data-hovercard-id]").forEach((el) => {
        const raw = el.getAttribute("data-hovercard-id") ?? "";
        if (raw.includes("@")) {
          const d = domainFrom(raw);
          if (d) recipientDomains.push(d);
        }
      });
    }
    const recipientCount = Math.max(recipientDomains.length, 1);

    // Body — use innerHTML length (includes markup) as a closer proxy to actual
    // email bytes than textContent, which strips all tags and underestimates size.
    let bodyLen = 0;
    const bodyEl =
      dialog.querySelector<HTMLElement>("[g_editable='true']") ??
      dialog.querySelector<HTMLElement>(".Am.Al.editable") ??
      dialog.querySelector<HTMLElement>("[aria-label*='Message Body']") ??
      dialog.querySelector<HTMLElement>("[role='textbox']");
    if (bodyEl) bodyLen = (bodyEl.innerHTML ?? bodyEl.textContent ?? "").length;
    console.debug("[eCFP compose/gmail] bodyEl found:", !!bodyEl, "bodyLen:", bodyLen);

    // Attachments inside compose
    let attachMB = 0;
    const attEls = dialog.querySelectorAll<HTMLElement>(".brc .vI, [data-tooltip*='attachment']");
    attEls.forEach((el) => { attachMB += parseAttachmentSize(el.textContent ?? ""); });
    if (attEls.length > 0 && attachMB === 0) attachMB = attEls.length * 0.5;

    const sizeMB = Math.max(textLengthToMB(bodyLen) + attachMB, 0.01);

    // isIntranet: all recipients share a single domain
    const uniqueDomains = [...new Set(recipientDomains.filter(Boolean))];
    const isIntranet = uniqueDomains.length === 1;

    console.debug("[eCFP compose/gmail] recipients:", recipientCount, "bodyLen:", bodyLen, "attachMB:", attachMB);
    return { subject: "(composing)", senderDomain: "", recipientCount, sizeMB, isIntranet };
  } catch (_) {
    return null;
  }
}

// ── Outlook compose ───────────────────────────────────────────────────────────

function findOutlookComposeDialog(): Element | null {
  // ComposeSurface data-testid
  const cs = document.querySelector("[data-testid='ComposeSurface']");
  if (cs) return cs;

  // aria-label containing "New message" or "message"
  const labeled =
    document.querySelector<HTMLElement>("[aria-label*='New message']") ??
    document.querySelector<HTMLElement>("[aria-label*='new message']");
  if (labeled) return labeled;

  // Fallback: a dialog that contains a subject input
  const dialogs = document.querySelectorAll<HTMLElement>("[role='dialog']");
  for (const d of Array.from(dialogs)) {
    if (
      d.querySelector("input[aria-label='Subject']") ||
      d.querySelector("input[placeholder*='Subject']") ||
      d.querySelector("[data-testid='subject-field']")
    ) {
      return d;
    }
  }
  return null;
}

function extractOutlookCompose(): EmailMeta | null {
  try {
    const dialog = findOutlookComposeDialog();
    if (!dialog) return null;

    // Recipients
    const recipientDomains: string[] = [];
    dialog.querySelectorAll<HTMLElement>("[data-testid*='recipient']").forEach((el) => {
      const raw =
        el.getAttribute("title") ??
        el.getAttribute("aria-label") ??
        el.textContent ?? "";
      const d = domainFrom(raw);
      if (d) recipientDomains.push(d);
    });
    if (recipientDomains.length === 0) {
      dialog.querySelectorAll<HTMLElement>("span[title*='@']").forEach((el) => {
        const d = domainFrom(el.getAttribute("title") ?? "");
        if (d) recipientDomains.push(d);
      });
    }
    if (recipientDomains.length === 0) {
      dialog.querySelectorAll<HTMLAnchorElement>("a[href^='mailto:']").forEach((el) => {
        const d = domainFrom(el.href.replace("mailto:", ""));
        if (d) recipientDomains.push(d);
      });
    }
    const recipientCount = Math.max(recipientDomains.length, 1);

    // Body
    let bodyLen = 0;
    const bodyEl =
      dialog.querySelector<HTMLElement>("[aria-label*='Message body']") ??
      dialog.querySelector<HTMLElement>("[aria-label*='message body']") ??
      dialog.querySelector<HTMLElement>("[role='textbox']");
    if (bodyEl) bodyLen = (bodyEl.textContent ?? "").length;

    // Attachments
    let attachMB = 0;
    const attEls = dialog.querySelectorAll<HTMLElement>("[data-testid*='attachment']");
    attEls.forEach((el) => { attachMB += parseAttachmentSize(el.textContent ?? ""); });
    if (attEls.length > 0 && attachMB === 0) attachMB = attEls.length * 0.5;

    const sizeMB = Math.max(textLengthToMB(bodyLen) + attachMB, 0.01);
    const uniqueDomains = [...new Set(recipientDomains.filter(Boolean))];
    const isIntranet = uniqueDomains.length === 1;

    console.debug("[eCFP compose/outlook] recipients:", recipientCount, "bodyLen:", bodyLen, "attachMB:", attachMB);
    return { subject: "(composing)", senderDomain: "", recipientCount, sizeMB, isIntranet };
  } catch (_) {
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// §4  CONTENT SCRIPT — orchestration
// ═══════════════════════════════════════════════════════════════════════════════

type EmailClient = "gmail" | "outlook";

function detectClient(): EmailClient {
  return window.location.hostname === "mail.google.com" ? "gmail" : "outlook";
}

const client: EmailClient = detectClient();

// ── Compose mode state ────────────────────────────────────────────────────────

let composeMode = false;
let composePollTimer: ReturnType<typeof setInterval> | null = null;

function detectComposeOpen(): boolean {
  if (client === "gmail") return findGmailComposeDialog() !== null;
  return findOutlookComposeDialog() !== null;
}

function extractCompose(): EmailMeta | null {
  if (client === "gmail") return extractGmailCompose();
  return extractOutlookCompose();
}

function setWidgetSide(side: "left" | "right"): void {
  if (!widgetEl) return;
  if (side === "left") {
    widgetEl.style.right = "auto";
    widgetEl.style.left  = "20px";
  } else {
    widgetEl.style.left  = "auto";
    widgetEl.style.right = "20px";
  }
}

function stopComposeMode(): void {
  composeMode = false;
  if (composePollTimer !== null) {
    clearInterval(composePollTimer);
    composePollTimer = null;
  }
  setWidgetSide("right");
  scheduleRecalc();
}

function startComposeMode(): void {
  if (composeMode) return;
  composeMode = true;
  // Move widget to left so Gmail's compose window (bottom-right) doesn't cover it
  setWidgetSide("left");

  composePollTimer = setInterval(() => {
    if (!widgetEl || widgetDismissed) return;

    const meta = extractCompose();
    if (!meta) {
      // Compose window closed — back to read mode
      stopComposeMode();
      return;
    }

    const result = calcFootprint({
      sizeMB:         meta.sizeMB,
      recipientCount: meta.recipientCount,
      isIntranet:     meta.isIntranet,
    });
    updateWidget(widgetEl, result, true);
  }, 1500);
}

// ── Read mode ─────────────────────────────────────────────────────────────────

function extractAndCalculate(): void {
  if (!widgetEl) return;
  if (widgetDismissed) return;
  // Don't overwrite compose mode mid-poll
  if (composeMode) return;

  showCalculating(widgetEl);

  try {
    const meta: EmailMeta | null =
      client === "gmail" ? extractGmail() : extractOutlook();

    if (!meta) {
      showError(widgetEl, "Unable to read email");
      return;
    }

    const result = calcFootprint({
      sizeMB:         meta.sizeMB,
      recipientCount: meta.recipientCount,
      isIntranet:     meta.isIntranet,
    });
    updateWidget(widgetEl, result, false);
  } catch (err) {
    showError(widgetEl, "Unable to read email");
    console.debug("[eCFP] extraction error:", err);
  }
}

// ── Debounced MutationObserver ────────────────────────────────────────────────

let debounceTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleRecalc(): void {
  if (debounceTimer !== null) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    extractAndCalculate();
  }, 600);
}

const observer = new MutationObserver(() => {
  if (!composeMode && detectComposeOpen()) {
    startComposeMode();
    return;
  }
  if (!composeMode) {
    scheduleRecalc();
  }
});

observer.observe(document.body, { childList: true, subtree: true });

window.addEventListener("hashchange", () => { if (!composeMode) scheduleRecalc(); });
window.addEventListener("popstate",   () => { if (!composeMode) scheduleRecalc(); });

// Belt-and-suspenders: click listener on the Compose button.
// MutationObserver can miss the opening if Gmail builds compose across many
// rapid mutations before the subject input lands in the DOM.
document.addEventListener("click", (e) => {
  if (composeMode) return;
  const target = e.target as HTMLElement;
  const isComposeClick =
    !!target.closest(".T-I-KE") ||                          // Gmail Compose button
    !!target.closest("[aria-label*='Compose']") ||
    !!target.closest("[data-tooltip*='Compose']") ||
    !!target.closest("[aria-label*='New message']") ||       // Outlook New message
    !!target.closest("[data-testid*='compose']");
  if (isComposeClick) {
    // Wait 600ms for Gmail/Outlook to finish building the compose DOM
    setTimeout(() => {
      if (!composeMode && detectComposeOpen()) {
        startComposeMode();
      }
    }, 600);
  }
}, true); // capture phase so we see it before Gmail's own handlers

// Safety net poll: catches cases where neither the observer nor click listener
// fired (e.g. compose opened via keyboard shortcut 'c', mailto: link, etc.)
setInterval(() => {
  if (!composeMode && detectComposeOpen()) {
    startComposeMode();
  } else if (composeMode && !detectComposeOpen()) {
    stopComposeMode();
  }
}, 2000);

// ── Init ──────────────────────────────────────────────────────────────────────

function init(): void {
  if (document.getElementById(WIDGET_ID)) return;

  widgetEl = createWidget();

  // Check for compose immediately on load (e.g. mailto: link opened directly)
  if (detectComposeOpen()) {
    startComposeMode();
  } else {
    extractAndCalculate();
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
