import { CalcResult } from "./calcEngine";

const WIDGET_ID = "ecfp-widget";
const STORAGE_KEY = "ecfp-visible";

type WidgetState = "calculating" | "loaded" | "error";

interface WidgetData {
  state: WidgetState;
  result?: CalcResult;
  sizeMB?: number;
  recipientCount?: number;
}

let widgetEl: HTMLDivElement | null = null;
let lastData: WidgetData = { state: "calculating" };
let pillExpanded = false; // tracks pill expand/collapse on < 400px screens
let resizeTimer: ReturnType<typeof setTimeout> | null = null;

const css = `
  #ecfp-widget {
    position: fixed;
    bottom: 24px;
    right: 24px;
    z-index: 999999;
    background: #ffffff;
    border: 1px solid #edebe9;
    border-radius: 12px;
    box-shadow: 0 4px 20px rgba(0,0,0,0.15);
    padding: 10px 14px;
    min-width: 168px;
    max-width: 220px;
    font-family: -apple-system, "Segoe UI", Arial, sans-serif;
    font-size: 12px;
    color: #323130;
    transition: opacity 0.2s ease, transform 0.2s ease;
    user-select: none;
  }
  #ecfp-widget.ecfp-hidden {
    display: none;
  }
  #ecfp-widget * { box-sizing: border-box; }
  .ecfp-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 4px;
  }
  .ecfp-label {
    font-size: 10px;
    color: #605e5c;
    display: flex;
    align-items: center;
    gap: 4px;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  .ecfp-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #2e7d4f;
    flex-shrink: 0;
  }
  .ecfp-dot.pulsing {
    animation: ecfp-pulse 1.2s ease-in-out infinite;
  }
  @keyframes ecfp-pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.25; }
  }
  .ecfp-close {
    background: none;
    border: none;
    cursor: pointer;
    color: #a19f9d;
    font-size: 13px;
    line-height: 1;
    padding: 0 0 0 6px;
    display: flex;
    align-items: center;
  }
  .ecfp-close:hover { color: #323130; }
  .ecfp-value {
    font-size: 22px;
    font-weight: 700;
    line-height: 1.1;
    margin: 4px 0 2px;
  }
  .ecfp-unit {
    font-size: 11px;
    font-weight: 400;
  }
  .ecfp-badge {
    display: inline-block;
    font-size: 10px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 10px;
    margin-bottom: 6px;
  }
  .ecfp-badge.low  { background: #dff6dd; color: #107c10; }
  .ecfp-badge.med  { background: #fff3cd; color: #856404; }
  .ecfp-badge.high { background: #fde7e9; color: #d13438; }
  .ecfp-meta {
    font-size: 10px;
    color: #605e5c;
    line-height: 1.5;
    border-top: 1px solid #f3f2f1;
    padding-top: 5px;
    margin-top: 4px;
  }
  .ecfp-tip {
    font-size: 10px;
    color: #d13438;
    margin-top: 3px;
  }
  .ecfp-calculating {
    font-size: 11px;
    color: #605e5c;
    font-style: italic;
    margin: 6px 0 2px;
  }
  .ecfp-error {
    font-size: 11px;
    color: #a19f9d;
    margin: 6px 0 2px;
  }
  /* Pill mode (< 400px) */
  .ecfp-pill-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    cursor: pointer;
  }
  .ecfp-pill-left {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    font-weight: 600;
  }
  .ecfp-chevron {
    font-size: 9px;
    color: #a19f9d;
    flex-shrink: 0;
  }
`;

function injectStyles(): void {
  if (document.getElementById("ecfp-styles")) return;
  const style = document.createElement("style");
  style.id = "ecfp-styles";
  style.textContent = css;
  document.head.appendChild(style);
}

function formatEquivalency(kmDriven: number): string {
  const meters = Math.round(kmDriven * 1000);
  if (meters < 1000) return `≈ ${meters} m driven`;
  return `≈ ${kmDriven.toFixed(2)} km driven`;
}

/**
 * Apply viewport-driven layout adjustments using inline styles.
 * CSS media queries are intentionally avoided — this widget is injected
 * into arbitrary host pages that may have conflicting stylesheets.
 */
function applyResponsiveLayout(): void {
  if (!widgetEl) return;

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Position: top-right on very small viewports, bottom-right otherwise
  if (vw < 300 || vh < 300) {
    widgetEl.style.bottom = "auto";
    widgetEl.style.top = "24px";
    widgetEl.style.right = "24px";
    widgetEl.style.left = "auto";
  } else {
    widgetEl.style.top = "auto";
    widgetEl.style.bottom = "24px";
    widgetEl.style.right = "24px";
    widgetEl.style.left = "auto";
  }

  if (vw < 400) {
    // Pill mode: compact single-line layout
    widgetEl.style.minWidth = "0";
    widgetEl.style.maxWidth = "180px";
    widgetEl.style.padding = "6px 10px";
    widgetEl.style.fontSize = "11px";
    widgetEl.style.borderRadius = "20px";
    // Re-render as pill unless already expanded by user
    if (!pillExpanded) {
      widgetEl.innerHTML = buildPillHTML(lastData);
    } else {
      // Show full content in a compact size
      widgetEl.style.borderRadius = "12px";
      widgetEl.style.minWidth = "120px";
      widgetEl.innerHTML = buildContentHTML(lastData, true);
    }
  } else if (vw < 600) {
    // Narrow mode: reduced padding/fonts, full layout
    pillExpanded = false; // reset pill state when viewport widens
    widgetEl.style.minWidth = "120px";
    widgetEl.style.maxWidth = "190px";
    widgetEl.style.padding = "6px 10px";
    widgetEl.style.fontSize = "10.2px";
    widgetEl.style.borderRadius = "12px";
    widgetEl.innerHTML = buildContentHTML(lastData, true);
  } else {
    // Full size
    pillExpanded = false;
    widgetEl.style.minWidth = "168px";
    widgetEl.style.maxWidth = "220px";
    widgetEl.style.padding = "10px 14px";
    widgetEl.style.fontSize = "12px";
    widgetEl.style.borderRadius = "12px";
    widgetEl.innerHTML = buildContentHTML(lastData, false);
  }
}

/** Debounced resize handler — re-evaluates layout 200ms after resize stops. */
function onWindowResize(): void {
  if (resizeTimer !== null) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    resizeTimer = null;
    applyResponsiveLayout();
  }, 200);
}

export function createWidget(): void {
  injectStyles();

  if (document.getElementById(WIDGET_ID)) return;

  widgetEl = document.createElement("div");
  widgetEl.id = WIDGET_ID;
  document.body.appendChild(widgetEl);

  // Attach delegated click handler (close button + pill expand)
  widgetEl.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (target.closest(".ecfp-close")) {
      hideWidget();
      return;
    }
    // Pill tap → expand
    if (target.closest(".ecfp-pill-row")) {
      pillExpanded = true;
      applyResponsiveLayout();
    }
  });

  // Restore visibility from storage
  chrome.storage.local.get(STORAGE_KEY, (result) => {
    const visible = result[STORAGE_KEY] !== false;
    if (!visible) hideWidget();
  });

  // Initial layout pass + resize listener
  applyResponsiveLayout();
  window.addEventListener("resize", onWindowResize);
}

export function updateWidget(data: WidgetData): void {
  lastData = data;
  if (!widgetEl) createWidget();
  if (!widgetEl) return;
  applyResponsiveLayout();
}

export function showWidget(): void {
  if (!widgetEl) createWidget();
  widgetEl?.classList.remove("ecfp-hidden");
  chrome.storage.local.set({ [STORAGE_KEY]: true });
}

export function hideWidget(): void {
  widgetEl?.classList.add("ecfp-hidden");
  chrome.storage.local.set({ [STORAGE_KEY]: false });
}

export function toggleWidget(): void {
  if (!widgetEl) { createWidget(); return; }
  if (widgetEl.classList.contains("ecfp-hidden")) {
    showWidget();
  } else {
    hideWidget();
  }
}

/** Compact single-line pill for < 400px screens. */
function buildPillHTML(data: WidgetData): string {
  if (data.state !== "loaded" || !data.result) {
    return `
      <div class="ecfp-pill-row">
        <div class="ecfp-pill-left">
          <span class="ecfp-dot pulsing"></span>
          <span style="color:#605e5c;font-style:italic">Calculating…</span>
        </div>
        <button class="ecfp-close" title="Close">✕</button>
      </div>
    `;
  }
  const { gCO2e, tier, tierLabel, tierColor } = data.result;
  return `
    <div class="ecfp-pill-row" title="Tap to expand">
      <div class="ecfp-pill-left">
        <span class="ecfp-dot" style="background:${tierColor}"></span>
        <span class="ecfp-badge ${tier}" style="margin:0">${tierLabel}</span>
        <span style="color:${tierColor};font-weight:700">${gCO2e.toFixed(2)} g</span>
      </div>
      <span class="ecfp-chevron">▼</span>
      <button class="ecfp-close" title="Close">✕</button>
    </div>
  `;
}

/** Full (or compact-full) content HTML — shared between normal and narrow modes. */
function buildContentHTML(data: WidgetData, compact: boolean): string {
  switch (data.state) {
    case "calculating": return buildCalculatingHTML();
    case "loaded":      return buildLoadedHTML(data, compact);
    default:            return buildErrorHTML();
  }
}

function closeButton(): string {
  return `<button class="ecfp-close" title="Close">✕</button>`;
}

function buildCalculatingHTML(): string {
  return `
    <div class="ecfp-header">
      <span class="ecfp-label">
        <span class="ecfp-dot pulsing"></span>🌱 eCFP
      </span>
      ${closeButton()}
    </div>
    <div class="ecfp-calculating">Calculating…</div>
  `;
}

function buildLoadedHTML(data: WidgetData, compact: boolean): string {
  const { result, sizeMB = 0, recipientCount = 0 } = data;
  if (!result) return buildErrorHTML();

  const { gCO2e, tier, tierLabel, tierColor, kmDriven } = result;
  const equiv = formatEquivalency(kmDriven);

  const tips: string[] = [];
  if (!compact && tier === "high" && sizeMB > 1) {
    tips.push(`<div class="ecfp-tip">💡 Large attachments</div>`);
  }
  if (!compact && tier === "high" && recipientCount > 5) {
    tips.push(`<div class="ecfp-tip">💡 Large CC list</div>`);
  }

  return `
    <div class="ecfp-header">
      <span class="ecfp-label">
        <span class="ecfp-dot" style="background:${tierColor}"></span>🌱 eCFP
      </span>
      ${closeButton()}
    </div>
    <div class="ecfp-value" style="color:${tierColor}">
      ${gCO2e.toFixed(2)} <span class="ecfp-unit">g CO₂e</span>
    </div>
    <span class="ecfp-badge ${tier}">${tierLabel}</span>
    <div class="ecfp-meta">
      <div>${sizeMB.toFixed(2)} MB · ${recipientCount} recipient${recipientCount !== 1 ? "s" : ""}</div>
      <div>${equiv}</div>
    </div>
    ${tips.join("")}
  `;
}

function buildErrorHTML(): string {
  return `
    <div class="ecfp-header">
      <span class="ecfp-label">
        <span class="ecfp-dot" style="background:#a19f9d"></span>🌱 eCFP
      </span>
      ${closeButton()}
    </div>
    <div class="ecfp-error">Could not read email</div>
  `;
}
