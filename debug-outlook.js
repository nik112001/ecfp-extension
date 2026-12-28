// eCFP Outlook DOM Diagnostics — paste into DevTools console on outlook.live.com
// Open an email first, then run this. Copy the full output and share it.

(function() {
  const out = [];
  const log = (label, val) => { out.push(`${label}: ${val}`); console.log(label, val); };
  const found = (label, el) => { out.push(`✅ ${label}: "${el?.textContent?.trim().slice(0,80)}"`); console.log(`✅ ${label}:`, el); };
  const miss  = (label) => { out.push(`❌ ${label}: not found`); console.warn(`❌ ${label}: not found`); };

  log("URL", window.location.href);
  log("iframes on page", document.querySelectorAll("iframe").length);

  // Reading pane candidates
  const pane1 = document.querySelector("[data-app-section='ReadingPane']");
  const pane2 = document.querySelector("[role='main']");
  const pane3 = document.querySelector("[aria-label*='Reading']");
  const pane4 = document.querySelector("[data-testid='ReadingPane']");
  pane1 ? found("ReadingPane [data-app-section]", pane1) : miss("ReadingPane [data-app-section]");
  pane2 ? found("ReadingPane [role=main]", pane2) : miss("ReadingPane [role=main]");
  pane3 ? found("ReadingPane [aria-label*=Reading]", pane3) : miss("ReadingPane [aria-label*=Reading]");
  pane4 ? found("ReadingPane [data-testid]", pane4) : miss("ReadingPane [data-testid]");

  const pane = pane1 || pane2 || pane3;

  // Subject candidates
  if (pane) {
    const s1 = pane.querySelector("[role='heading'][aria-level='1']");
    const s2 = pane.querySelector("h1");
    const s3 = pane.querySelector("[role='heading']");
    s1 ? found("Subject [role=heading aria-level=1]", s1) : miss("Subject [role=heading aria-level=1]");
    s2 ? found("Subject h1", s2) : miss("Subject h1");
    s3 ? found("Subject [role=heading]", s3) : miss("Subject [role=heading]");
  }

  // All headings anywhere
  log("All h1 on page", [...document.querySelectorAll("h1")].map(e=>e.textContent?.trim().slice(0,60)).join(" | ") || "none");
  log("All [role=heading] on page", [...document.querySelectorAll("[role='heading']")].map(e=>e.textContent?.trim().slice(0,60)).join(" | ").slice(0,300) || "none");

  // Sender
  const se1 = document.querySelector("[data-testid='SenderName']");
  const se2 = document.querySelector("[data-testid*='sender']");
  const se3 = document.querySelector("[data-testid*='Sender']");
  const se4 = document.querySelector("[class*='sender']");
  se1 ? found("Sender [data-testid=SenderName]", se1) : miss("Sender [data-testid=SenderName]");
  se2 ? found("Sender [data-testid*=sender]", se2) : miss("Sender [data-testid*=sender]");
  se3 ? found("Sender [data-testid*=Sender]", se3) : miss("Sender [data-testid*=Sender]");
  se4 ? found("Sender [class*=sender]", se4) : miss("Sender [class*=sender]");

  // mailto links (most reliable for recipients)
  const mailtos = [...document.querySelectorAll("a[href^='mailto:']")];
  log("mailto: links found", mailtos.length);
  mailtos.slice(0,5).forEach((a,i) => log(`  mailto[${i}]`, a.href));

  // Body / document role
  const b1 = document.querySelector("[role='document']");
  const b2 = document.querySelector("[data-testid='EmailBody']");
  const b3 = document.querySelector("[aria-label*='message']");
  const b4 = document.querySelector("[aria-label*='Message']");
  b1 ? found("Body [role=document]", b1) : miss("Body [role=document]");
  b2 ? found("Body [data-testid=EmailBody]", b2) : miss("Body [data-testid=EmailBody]");
  b3 ? found("Body [aria-label*=message]", b3) : miss("Body [aria-label*=message]");
  b4 ? found("Body [aria-label*=Message]", b4) : miss("Body [aria-label*=Message]");

  // Iframe check — body might be in an iframe
  const iframes = [...document.querySelectorAll("iframe")];
  log("Iframes", iframes.length);
  iframes.forEach((f,i) => log(`  iframe[${i}] src`, f.src || f.getAttribute("title") || "(no src)"));

  // Attachment candidates
  const att1 = document.querySelectorAll("[data-testid*='attachment']");
  const att2 = document.querySelectorAll("[aria-label*='attachment']");
  const att3 = document.querySelectorAll("[aria-label*='Attachment']");
  log("Attachments [data-testid*=attachment]", att1.length);
  log("Attachments [aria-label*=attachment]", att2.length);
  log("Attachments [aria-label*=Attachment]", att3.length);

  // All data-testid values on the page (first 30)
  const allTestIds = [...new Set([...document.querySelectorAll("[data-testid]")].map(e=>e.getAttribute("data-testid")))];
  log("All data-testid values on page (first 40)", allTestIds.slice(0,40).join(", "));

  console.log("\n=== FULL REPORT ===\n" + out.join("\n"));
  return out.join("\n");
})();
