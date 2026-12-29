// Mock Gmail and Outlook markup. Nesting and class names follow the real pages;
// everything the extension should ignore (menus, buttons, collapsed mail) is there on purpose.

export const ME = 'me@acme.com';
export const MB = 1024 * 1024;

const document_ = (body) => `<!doctype html><html><head><title>Mail</title></head><body>${body}</body></html>`;

// ── Gmail ────────────────────────────────────────────────────────────────────

/** One attachment tile. Without `size`, Gmail shows only the file name. */
export const gmailAttachment = (name, size) => `
  <span class="aZo N5jrZb">
    <a class="aQy aZr e" role="link" href="#"><span class="a3I">Preview attachment ${name}</span>
      <div class="aSH"><div class="aYy"><div class="aYz"><div class="a12">
        <div class="aQA"><span class="aV3 zzV0ie">${name}</span></div>
        ${size ? `<div class="aYp"><span class="SaH2Ve">${size}</span></div>` : ''}
      </div></div></div></div>
    </a>
    <div class="aQw"><button aria-label="Download attachment ${name}"></button></div>
  </span>`;

/** One expanded message. */
export const gmailMessage = ({ from = 'ann@vendor.com', to = [ME], body = 'Short body', attachments = [], reply = '' } = {}) => `
  <div role="listitem"><div class="adn ads"><div class="gs">
    <div class="gE iv gt"><h3 class="iw"><span class="qu"><span class="gD" email="${from}" name="${from}">${from}</span></span></h3>
      <div class="iw ajw"><span class="hb">to ${to.map((e) => `<span class="g2" email="${e}" name="${e}">${e}</span>`).join(', ')}</span></div>
      <div role="button" aria-label="Reply"></div></div>
    <div><div class="ii gt"><div class="a3s aiL">${body}</div></div>
      ${attachments.length ? `<div class="hq gt"><div class="aQH">${attachments.join('')}</div></div>` : ''}
    </div>
  </div>${reply}</div></div>`;

/** A collapsed message in a thread: sender and snippet only. */
export const gmailCollapsed = (from) => `
  <div role="listitem"><div class="kv"><div class="adf ads"><div class="gs"><div class="gE hI">
    <span class="gD" email="${from}">${from}</span><span class="iA g6">Earlier snippet</span>
  </div></div></div></div></div>`;

/** An open conversation. Gmail keeps Reply and Forward buttons under it. */
export const gmailThread = (messages, subject = 'Hello') => `
  <div class="nH"><h2 class="hP">${subject}</h2><div role="list">${messages.join('')}</div>
    <div class="amn"><span class="ams bkH" role="link">Reply</span><span class="ams bkG" role="link">Forward</span></div></div>`;

export const gmailRead = (options) => gmailThread([gmailMessage(options)]);

export const gmailInbox = `
  <table role="grid"><tbody>
    <tr class="zA"><td><span class="yP" email="ann@vendor.com">Ann</span></td><td><span class="bog">Offer 5 MB</span></td></tr>
    <tr class="zA"><td><span class="yP" email="bob@vendor.com">Bob</span></td><td><span class="bog">Lunch</span></td></tr>
  </tbody></table>`;

const chips = (to) => to.map((e) => `<div class="vR"><span class="vN" email="${e}"><div class="vT">${e}</div></span></div>`).join('');
const editor = (body) => `<div class="Am Al editable LW-avf" g_editable="true" role="textbox" contenteditable="true"
  aria-label="Message Body" style="min-height:60px">${body}</div>`;

/** An uploaded file in a Gmail draft. Different markup from the tiles in received mail: the size reads "(512K)". */
export const gmailDraftFile = (name, size) => `
  <div class="dL"><a class="dO" href="#"><div class="vI">${name}</div><div class="vJ">(${size})</div></a>
    <div class="vq" role="button" aria-label="Remove attachment ${name}"></div></div>`;

// #files, in both mail apps, is where tests add and remove attachments in an open draft.
export const gmailComposePopup = (to, body = 'hi') => `
  <div class="AD"><div class="nH Hd" role="dialog" aria-label="New Message">
    <div class="aoD hl">${chips(to)}</div><input name="subjectbox" class="aoT" placeholder="Subject">
    ${editor(body)}<div class="brc" id="files"></div>
    <div role="button" class="aoO">Send</div><div role="button" aria-label="Attach files" data-tooltip="Attach files"></div></div></div>`;

export const gmailInlineReply = (to, body = 'Thanks!') => `
  <div class="ip adB"><div class="M9"><div class="aoD hl">${chips(to)}</div>${editor(body)}<div role="button" class="aoO">Send</div></div></div>`;

/** The page around the mail, with the hidden subject box Gmail keeps after closing a draft. #mail and #compose are swapped by the tests. */
export const gmailPage = (mail, compose = '') => document_(`
  <header><a aria-label="Google Account: Me Tester (${ME})" href="#">M</a><input aria-label="Search mail"></header>
  <div class="T-I T-I-KE L3" role="button">Compose</div>
  <div role="main" id="mail">${mail}</div><div class="dw" id="compose">${compose}</div>
  <div style="display:none"><input name="subjectbox"></div><div id="noise"></div>`);

// ── Outlook ──────────────────────────────────────────────────────────────────

export const outlookRead = ({ from = 'Ann Lee', to = ['Me Tester'], body = 'Short body' } = {}) => `
  <div role="heading" aria-level="2">Quarterly</div>
  <div><span data-testid="SenderName">${from}</span>
    <div>To: ${to.map((n, i) => `<span data-testid="recipient-${i + 1}">${n}</span>`).join('; ')}</div></div>
  <div role="document" aria-label="Message body">${body}</div>
  <button aria-label="Reply">Reply</button><button aria-label="Forward">Forward</button>`;

export const outlookDraftFile = (name, size) => `
  <div role="listbox" aria-label="file attachments"><div role="option" data-testid="attachment-card" aria-label="${name} ${size}">
    <div title="${name}">${name}</div><div>${size}</div><button aria-label="More actions">v</button></div></div>`;

export const outlookCompose = (to) => `
  <div data-testid="ComposeSurface">
    <button aria-label="Send">Send</button><button aria-label="Attach file">Attach</button>
    <div>To ${to.map((e, i) => `<span data-testid="recipient-${i + 1}" title="${e}">${e}</span>`).join('')}</div>
    <input aria-label="Subject" placeholder="Add a subject"><div id="files"></div>
    <div role="textbox" contenteditable="true" aria-label="Message body, press Alt+F10 to exit" style="min-height:60px">hi</div>
  </div>`;

export const outlookPage = (mail) => document_(`
  <header><button aria-label="Account manager for Me Tester">M</button></header>
  <button aria-label="New message">New mail</button>
  <div role="main" data-app-section="MailReadCompose" id="mail">${mail}</div><div id="noise"></div>`);
