// eCFP Gmail Compose Diagnostics
// 1. Click Compose in Gmail so the compose window is open
// 2. Open DevTools Console
// 3. Paste this entire script and press Enter
// 4. Copy all output and share it

(function() {
  const out = [];
  const log  = (l, v) => { out.push(`${l}: ${v}`); console.log(l, v); };
  const hit  = (l, el) => { out.push(`✅ ${l}: "${el?.textContent?.trim().slice(0,60)}"`); console.log(`✅ ${l}:`, el); };
  const miss = (l)     => { out.push(`❌ ${l}: not found`); console.warn(`❌ ${l}: not found`); };

  // ── How many role=dialog exist right now? ──────────────────────────────────
  const dialogs = [...document.querySelectorAll("[role='dialog']")];
  log("role=dialog count", dialogs.length);
  dialogs.forEach((d, i) => {
    log(`  dialog[${i}] classes`, d.className.slice(0, 100));
    log(`  dialog[${i}] children count`, d.children.length);
  });

  // ── Subject field ──────────────────────────────────────────────────────────
  const s1 = document.querySelector("[name='subjectbox']");
  const s2 = document.querySelector(".aoT");
  const s3 = document.querySelector("input[placeholder*='Subject']");
  const s4 = document.querySelector("[aria-label*='Subject']");
  s1 ? hit("Subject [name=subjectbox]", s1)         : miss("Subject [name=subjectbox]");
  s2 ? hit("Subject .aoT", s2)                       : miss("Subject .aoT");
  s3 ? hit("Subject input[placeholder*=Subject]", s3): miss("Subject input[placeholder*=Subject]");
  s4 ? hit("Subject [aria-label*=Subject]", s4)      : miss("Subject [aria-label*=Subject]");

  // ── Body / editable ────────────────────────────────────────────────────────
  const b1 = document.querySelector("[g_editable='true']");
  const b2 = document.querySelector(".Am.Al.editable");
  const b3 = document.querySelector("[aria-label*='Message Body']");
  const b4 = document.querySelector("[aria-label*='message']");
  b1 ? hit("Body [g_editable=true]", b1)             : miss("Body [g_editable=true]");
  b2 ? hit("Body .Am.Al.editable", b2)               : miss("Body .Am.Al.editable");
  b3 ? hit("Body [aria-label*=Message Body]", b3)    : miss("Body [aria-label*=Message Body]");
  b4 ? hit("Body [aria-label*=message]", b4)         : miss("Body [aria-label*=message]");

  // ── Recipient chips ────────────────────────────────────────────────────────
  const r1 = [...document.querySelectorAll("span[email]")];
  const r2 = [...document.querySelectorAll("[data-hovercard-id]")];
  log("Recipients span[email] count", r1.length);
  r1.slice(0,5).forEach((el,i) => log(`  span[email][${i}]`, el.getAttribute("email")));
  log("Recipients [data-hovercard-id] count", r2.length);

  // ── Fallback compose containers ────────────────────────────────────────────
  const c1 = document.querySelector(".nH .Ap");
  const c2 = document.querySelector(".T-I-KE");
  const c3 = document.querySelector("div[jsaction*='compose']");
  c1 ? hit("Container .nH .Ap", c1) : miss("Container .nH .Ap");
  c2 ? hit("Container .T-I-KE", c2) : miss("Container .T-I-KE");
  c3 ? hit("Container [jsaction*=compose]", c3) : miss("Container [jsaction*=compose]");

  // ── Widget position check ──────────────────────────────────────────────────
  const widget = document.getElementById("ecfp-widget");
  if (widget) {
    const r = widget.getBoundingClientRect();
    log("Widget position", `top:${Math.round(r.top)} left:${Math.round(r.left)} bottom:${Math.round(r.bottom)} right:${Math.round(r.right)}`);
    log("Widget visible", r.width > 0 && r.height > 0 ? "YES" : "NO (hidden)");
  } else {
    miss("Widget #ecfp-widget");
  }

  // ── All [aria-label] near compose area ────────────────────────────────────
  const ariaEls = [...document.querySelectorAll("[aria-label]")]
    .filter(el => {
      const label = (el.getAttribute("aria-label") || "").toLowerCase();
      return label.includes("to") || label.includes("cc") || label.includes("subject") || label.includes("body") || label.includes("compose") || label.includes("message");
    });
  log("Relevant aria-labels found", ariaEls.length);
  ariaEls.slice(0,10).forEach((el, i) => log(`  aria[${i}]`, `"${el.getAttribute("aria-label")}" tag=${el.tagName}`));

  console.log("\n=== FULL COMPOSE REPORT ===\n" + out.join("\n"));
  return out.join("\n");
})();
