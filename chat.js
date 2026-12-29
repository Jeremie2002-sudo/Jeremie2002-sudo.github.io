/* The site's assistant: a small panel that answers questions about David and
   his work. The model runs on Groq behind the Worker in chat-worker/, which
   holds the key and the instructions; this file is only the interface.

   Self-contained on purpose. It adds its own styles and markup, reads the
   page's colour tokens so it follows the theme, and touches nothing else on
   the page. Remove the one <script> tag and the site is as it was.

   <script src="chat.js" defer data-endpoint="https://...workers.dev"></script>
   With no endpoint set it talks to http://127.0.0.1:8787 on localhost (the
   port `wrangler dev` uses) and stays hidden everywhere else. */
(function () {
  "use strict";
  var tag = document.currentScript;
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var ENDPOINT = (tag && tag.getAttribute("data-endpoint")) || (local ? "http://127.0.0.1:8787" : "");
  if (!ENDPOINT || !window.fetch || !window.ReadableStream) return;

  var KEY = "dja-chat-v1", MAX_KEEP = 12, MAX_CHARS = 500;
  var START = [
    ["Work", "What has he built?"],
    ["Fit", "Why would I hire him?"],
    ["Method", "How does he test AI systems?"],
    ["Contact", "How do I reach him?"]
  ];
  var MORE = ["Tell me about FirstLine", "Which project won Demo Day?", "What did he do at Genpact?", "What is his tech stack?",
    "What has he built?", "How does he test AI systems?", "How do I reach him?"];
  var mail = document.querySelector('a[href^="mailto:"]');
  var EMAIL = mail ? mail.getAttribute("href").replace(/^mailto:/, "").split("?")[0] : "";
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var canSpeak = "speechSynthesis" in window;
  var MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  var HOTKEY = MAC ? "\u2318K" : "Ctrl K";

  /* ---------- styles ---------- */
  var css = "\
@property --cb-a{syntax:'<angle>';initial-value:0deg;inherits:false}\
.cb,.cb *,.cb-launch,.cb-launch *{box-sizing:border-box}\
.cb-orb{--s:34px;position:relative;display:block;flex:none;width:var(--s);height:var(--s);border-radius:50%;overflow:hidden;background:#0b0a12;box-shadow:0 0 calc(var(--s)*.55) rgb(var(--accent-rgb,255 180 84)/.4),inset 0 0 0 1px rgb(255 255 255/.14)}\
.cb-orb::before{content:'';position:absolute;inset:-45%;background:conic-gradient(from 0deg,var(--ember,#FFB454),var(--plasma,#D4479A),var(--violet,#6E4FD8),var(--flare,#FF7A45),var(--ember,#FFB454));filter:blur(calc(var(--s)*.16));animation:cb-spin 7s linear infinite}\
.cb-orb::after{content:'';position:absolute;inset:0;border-radius:50%;background:radial-gradient(circle at 32% 26%,rgb(255 255 255/.95),rgb(255 255 255/0) 36%),radial-gradient(circle at 72% 82%,rgb(0 0 0/.5),rgb(0 0 0/0) 58%)}\
.cb.busy .cb-orb::before{animation-duration:1.4s}\
.cb-launch{position:fixed;right:clamp(14px,2.4vw,28px);bottom:clamp(14px,2.4vw,28px);z-index:70;display:flex;align-items:center;gap:10px;height:54px;padding:0 16px 0 9px;border-radius:999px;cursor:pointer;color:var(--ink,#F2F5FA);font:500 13.5px/1 var(--display,system-ui);letter-spacing:.01em;border:1.5px solid transparent;background:linear-gradient(var(--deep,#0A0E16),var(--deep,#0A0E16)) padding-box,conic-gradient(from var(--cb-a),var(--ember,#FFB454),var(--plasma,#D4479A),var(--violet,#6E4FD8),var(--ember,#FFB454)) border-box;box-shadow:0 12px 34px rgb(0 0 0/.4),0 0 26px rgb(var(--accent-rgb,255 180 84)/.16);animation:cb-ring 6s linear infinite,cb-pop .7s cubic-bezier(.2,.9,.2,1) .6s both;transition:transform .35s cubic-bezier(.2,.8,.2,1),opacity .3s ease,box-shadow .3s ease}\
.cb-launch:hover{transform:translateY(-2px);box-shadow:0 16px 40px rgb(0 0 0/.45),0 0 38px rgb(var(--accent-rgb,255 180 84)/.3)}.cb-launch:active{transform:scale(.97)}\
.cb-launch .cb-orb{--s:36px}\
.cb-launch kbd{font:400 10px/1 var(--mono,monospace);letter-spacing:.06em;color:var(--dim,#7C8B9E);border:1px solid var(--line,#1A2231);border-radius:6px;padding:4px 6px}\
.cb-open .cb-launch{transform:scale(.7);opacity:0;pointer-events:none}\
.cb{--pad:18px;position:fixed;right:clamp(14px,2.4vw,28px);bottom:clamp(14px,2.4vw,28px);z-index:71;width:min(420px,calc(100vw - 28px));height:min(660px,calc(100vh - 96px));height:min(660px,calc(100dvh - 96px));display:flex;flex-direction:column;color:var(--ink,#F2F5FA);border:1px solid transparent;border-radius:24px;overflow:hidden;background:linear-gradient(180deg,var(--deep,#0A0E16),var(--void,#05070B)) padding-box,conic-gradient(from var(--cb-a),rgb(var(--accent-rgb,255 180 84)/.7),var(--line,#1A2231) 16%,var(--line,#1A2231) 46%,var(--plasma,#D4479A) 60%,var(--line,#1A2231) 76%,rgb(var(--accent-rgb,255 180 84)/.7)) border-box;box-shadow:0 40px 100px rgb(0 0 0/.55),0 0 60px rgb(var(--accent-rgb,255 180 84)/.08);transform-origin:100% 100%;opacity:0;transform:translateY(22px) scale(.92);pointer-events:none;visibility:hidden;transition:opacity .28s ease,transform .5s cubic-bezier(.2,.9,.2,1),width .45s cubic-bezier(.2,.9,.2,1),height .45s cubic-bezier(.2,.9,.2,1),visibility 0s linear .5s}\
.cb-open .cb{opacity:1;transform:none;pointer-events:auto;visibility:visible;transition:opacity .28s ease,transform .5s cubic-bezier(.2,.9,.2,1),width .45s cubic-bezier(.2,.9,.2,1),height .45s cubic-bezier(.2,.9,.2,1),visibility 0s}\
.cb.wide{width:min(620px,calc(100vw - 28px));height:min(820px,calc(100vh - 96px));height:min(820px,calc(100dvh - 96px))}\
.cb.busy{animation:cb-ring 2.2s linear infinite}\
.cb::before{content:'';position:absolute;inset:0;pointer-events:none;background:radial-gradient(120% 46% at 50% -8%,rgb(var(--accent-rgb,255 180 84)/.2),rgb(var(--accent-rgb,255 180 84)/0) 70%),radial-gradient(70% 36% at 104% 2%,color-mix(in srgb,var(--plasma,#D4479A) 20%,transparent),transparent 70%),radial-gradient(60% 30% at -6% 100%,color-mix(in srgb,var(--violet,#6E4FD8) 14%,transparent),transparent 70%)}\
.cb>*{position:relative;z-index:1}\
.cb>.cb-spot{position:absolute;z-index:0;inset:0;pointer-events:none;opacity:0;transition:opacity .4s ease;background:radial-gradient(260px circle at var(--mx,50%) var(--my,0%),rgb(var(--accent-rgb,255 180 84)/.09),transparent 70%)}\
.cb:hover>.cb-spot{opacity:1}\
.cb-head{display:flex;align-items:center;gap:12px;padding:16px 12px 14px var(--pad);border-bottom:1px solid color-mix(in srgb,var(--line,#1A2231) 70%,transparent)}\
.cb-id{flex:1;min-width:0}.cb-id b{display:block;font:600 15.5px/1.2 var(--display,system-ui);letter-spacing:-.01em}\
.cb-id span{display:flex;align-items:center;gap:7px;margin-top:5px;font:400 9.5px/1 var(--mono,monospace);letter-spacing:.16em;text-transform:uppercase;color:var(--dim,#7C8B9E)}\
.cb-id i{width:6px;height:6px;border-radius:50%;background:#5fd38a;box-shadow:0 0 8px #5fd38a;animation:cb-pulse 2.4s ease-in-out infinite}.cb.off .cb-id i{background:var(--dim,#7C8B9E);box-shadow:none;animation:none}\
.cb-btn{width:34px;height:34px;flex:none;display:grid;place-items:center;border:0;border-radius:10px;background:transparent;color:var(--soft,#C3CEDD);cursor:pointer;transition:background .2s ease,color .2s ease,transform .2s ease}\
.cb-btn:hover{background:rgb(var(--accent-rgb,255 180 84)/.1);color:var(--ember,#FFB454)}.cb-btn:active{transform:scale(.92)}.cb-btn[aria-pressed=true]{color:var(--ember,#FFB454);background:rgb(var(--accent-rgb,255 180 84)/.12)}\
.cb-btn svg{width:17px;height:17px}\
.cb-log{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:20px var(--pad) 10px;display:flex;flex-direction:column;gap:18px;scrollbar-width:thin;scrollbar-color:var(--line,#1A2231) transparent}\
.cb-hello{margin:auto 0;display:flex;flex-direction:column;align-items:center;text-align:center;padding:6px 0 4px}\
.cb-hello .cb-orb{--s:72px;margin-bottom:20px;animation:cb-float 5s ease-in-out infinite}\
.cb-hello h3{margin:0;font:600 23px/1.15 var(--display,system-ui);letter-spacing:-.02em;background:linear-gradient(100deg,var(--ink,#fff) 30%,var(--ember,#FFB454) 70%,var(--plasma,#D4479A));-webkit-background-clip:text;background-clip:text;color:transparent}\
.cb-hello p{margin:9px 0 22px;max-width:30ch;font:400 14px/1.5 var(--serif,Georgia,serif);color:var(--soft,#C3CEDD)}\
.cb-cards{display:grid;grid-template-columns:1fr 1fr;gap:9px;width:100%}\
.cb-card{display:flex;flex-direction:column;justify-content:flex-start;font:inherit;text-align:left;padding:13px 13px 14px;border:1px solid var(--line,#1A2231);border-radius:16px;background:rgb(var(--accent-rgb,255 180 84)/.035);color:var(--ink,#fff);cursor:pointer;animation:cb-in .6s cubic-bezier(.2,.9,.2,1) both;transition:transform .3s cubic-bezier(.2,.8,.2,1),border-color .25s ease,background .25s ease}\
.cb-card:nth-child(2){animation-delay:.07s}.cb-card:nth-child(3){animation-delay:.14s}.cb-card:nth-child(4){animation-delay:.21s}\
.cb-card:hover{transform:translateY(-3px);border-color:rgb(var(--accent-rgb,255 180 84)/.6);background:rgb(var(--accent-rgb,255 180 84)/.09)}\
.cb-card small{width:100%;display:flex;justify-content:space-between;font:400 9px/1 var(--mono,monospace);letter-spacing:.18em;text-transform:uppercase;color:var(--ember,#FFB454);margin-bottom:9px}\
.cb-card small::after{content:'\\2197';color:var(--dim,#7C8B9E);transition:transform .3s ease,color .3s ease}.cb-card:hover small::after{transform:translate(2px,-2px);color:var(--ember,#FFB454)}\
.cb-card span{display:block;font:400 13.5px/1.35 var(--serif,Georgia,serif)}\
.cb-m{font:400 14.5px/1.6 var(--serif,Georgia,serif);animation:cb-in .5s cubic-bezier(.2,.9,.2,1) both;overflow-wrap:anywhere}\
.cb-m.u{align-self:flex-end;max-width:86%;padding:10px 15px;border-radius:18px 18px 5px 18px;border:1px solid rgb(var(--accent-rgb,255 180 84)/.32);background:linear-gradient(135deg,rgb(var(--accent-rgb,255 180 84)/.2),color-mix(in srgb,var(--plasma,#D4479A) 14%,transparent))}\
.cb-m.a{display:grid;grid-template-columns:24px minmax(0,1fr);gap:11px;align-items:start}\
.cb-m.a>.cb-orb{--s:24px;margin-top:1px}\
.cb-b p{margin:0 0 .65em}.cb-b p:last-child{margin:0}.cb-b ul{margin:.2em 0 .65em;padding:0;list-style:none}.cb-b li{position:relative;margin:.35em 0;padding-left:16px}\
.cb-b li::before{content:'';position:absolute;left:2px;top:.68em;width:5px;height:5px;border-radius:50%;background:var(--ember,#FFB454)}\
.cb-b a{color:var(--ember,#FFB454);text-decoration-color:rgb(var(--accent-rgb,255 180 84)/.4);text-underline-offset:3px;transition:text-decoration-color .2s ease}.cb-b a:hover{text-decoration-color:var(--ember,#FFB454)}\
.cb-b strong{font-weight:600;color:var(--ink,#fff)}\
.cb-b code{font:400 12.5px var(--mono,monospace);background:rgb(var(--accent-rgb,255 180 84)/.1);padding:1px 5px;border-radius:5px}\
.cb-m.err .cb-b{color:var(--soft,#C3CEDD);padding:10px 13px;border:1px solid rgb(255 107 107/.35);border-radius:14px;background:rgb(255 107 107/.06)}\
.cb-caret>:last-child::after,.cb-caret:empty::after{content:'';display:inline-block;width:7px;height:1.05em;margin-left:3px;vertical-align:-.18em;border-radius:1px;background:var(--ember,#FFB454);animation:cb-blink .9s steps(2) infinite}\
.cb-think{display:inline-block;font:400 10.5px/24px var(--mono,monospace);letter-spacing:.18em;text-transform:uppercase;background:linear-gradient(90deg,var(--dim,#7C8B9E) 0 35%,var(--ember,#FFB454) 50%,var(--dim,#7C8B9E) 65% 100%);background-size:220% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:cb-shim 1.5s linear infinite}\
.cb-tools{display:flex;gap:6px;margin-top:10px}\
.cb-tools button,.cb-next button{font:400 9.5px/1 var(--mono,monospace);letter-spacing:.14em;text-transform:uppercase;color:var(--dim,#7C8B9E);background:transparent;border:1px solid var(--line,#1A2231);border-radius:999px;padding:7px 11px;cursor:pointer;transition:color .2s ease,border-color .2s ease,background .2s ease}\
.cb-tools button:hover,.cb-next button:hover{color:var(--ember,#FFB454);border-color:rgb(var(--accent-rgb,255 180 84)/.55);background:rgb(var(--accent-rgb,255 180 84)/.07)}\
.cb-next{display:flex;flex-wrap:wrap;gap:7px;padding-left:35px;margin-top:-6px;animation:cb-in .5s cubic-bezier(.2,.9,.2,1) .15s both}\
.cb-next button{font:400 12.5px/1.2 var(--serif,Georgia,serif);letter-spacing:0;text-transform:none;color:var(--soft,#C3CEDD);padding:8px 13px}\
.cb-form{display:flex;align-items:flex-end;gap:6px;margin:4px 12px 0;padding:7px 7px 7px 15px;border-radius:18px;border:1px solid transparent;background:linear-gradient(var(--void,#05070B),var(--void,#05070B)) padding-box,linear-gradient(120deg,var(--line,#1A2231),var(--line,#1A2231)) border-box;transition:box-shadow .3s ease}\
.cb-form:focus-within{background:linear-gradient(var(--void,#05070B),var(--void,#05070B)) padding-box,linear-gradient(120deg,var(--ember,#FFB454),var(--plasma,#D4479A),var(--violet,#6E4FD8)) border-box;box-shadow:0 0 0 4px rgb(var(--accent-rgb,255 180 84)/.08),0 0 28px rgb(var(--accent-rgb,255 180 84)/.12)}\
.cb-form textarea{flex:1;min-width:0;resize:none;border:0;outline:0;background:transparent;color:var(--ink,#fff);font:400 15px/1.45 var(--serif,Georgia,serif);padding:8px 0;max-height:120px}\
.cb-form textarea::placeholder{color:var(--dim,#7C8B9E)}\
.cb-send{width:38px;height:38px;flex:none;display:grid;place-items:center;border:0;border-radius:13px;background:linear-gradient(135deg,var(--ember,#FFB454),var(--flare,#FF7A45));color:#0b0a12;cursor:pointer;box-shadow:0 4px 16px rgb(var(--accent-rgb,255 180 84)/.35);transition:transform .25s cubic-bezier(.2,.8,.2,1),opacity .2s ease,box-shadow .2s ease}\
.cb-send:hover{transform:translateY(-2px) scale(1.04)}.cb-send:active{transform:scale(.94)}.cb-send:disabled{opacity:.3;cursor:default;transform:none;box-shadow:none}.cb-send svg{width:16px;height:16px}\
.cb-mic.live{color:#ff6b6b;background:rgb(255 107 107/.12);animation:cb-pulse 1.1s ease-in-out infinite}\
.cb-foot{display:flex;justify-content:space-between;gap:10px;margin:0;padding:10px 20px 13px;font:400 9px/1.5 var(--mono,monospace);letter-spacing:.12em;text-transform:uppercase;color:var(--dim,#7C8B9E)}\
.cb-foot kbd{font:inherit;border:1px solid var(--line,#1A2231);border-radius:4px;padding:0 5px}\
.cb-foot .n.hot{color:var(--ember,#FFB454)}\
@keyframes cb-spin{to{transform:rotate(360deg)}}@keyframes cb-ring{to{--cb-a:360deg}}@keyframes cb-blink{50%{opacity:0}}@keyframes cb-pulse{50%{opacity:.45}}\
@keyframes cb-in{from{opacity:0;transform:translateY(10px)}}@keyframes cb-pop{from{opacity:0;transform:translateY(16px) scale(.9)}}\
@keyframes cb-float{50%{transform:translateY(-6px)}}@keyframes cb-shim{from{background-position:100% 0}to{background-position:-120% 0}}\
@media (max-width:560px){.cb,.cb.wide{right:0;bottom:0;width:100vw;height:calc(100vh - 56px);height:calc(100dvh - 56px);border-radius:24px 24px 0 0;transform-origin:50% 100%;transform:translateY(48px)}.cb-launch{padding:0 8px;gap:0}.cb-launch .cb-lbl,.cb-launch kbd,.cb-wide,.cb-foot .k{display:none}.cb-foot{justify-content:center}}\
@media (prefers-reduced-motion:reduce){.cb,.cb-launch,.cb-m,.cb-card,.cb-next,.cb-hello .cb-orb,.cb-orb::before,.cb-think,.cb-id i{transition:none;animation:none}}\
@media print{.cb,.cb-launch{display:none}}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  /* ---------- markup ---------- */
  var I = {
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    clear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/></svg>',
    wide: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>',
    voice: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4h3l5 4V6L7 10z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/></svg>'
  };
  var ORB = '<span class="cb-orb" aria-hidden="true"></span>';
  function el(tagName, cls, html) { var e = document.createElement(tagName); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  var launch = el("button", "cb-launch", ORB + '<span class="cb-lbl">Ask AI</span><kbd>' + HOTKEY + "</kbd>"); launch.type = "button";
  launch.setAttribute("aria-label", "Ask the site's assistant about David"); launch.setAttribute("aria-expanded", "false"); launch.setAttribute("aria-controls", "cb-panel");
  var panel = el("div", "cb"); panel.id = "cb-panel"; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Ask about David");
  panel.innerHTML =
    '<div class="cb-spot" aria-hidden="true"></div>' +
    '<div class="cb-head">' + ORB +
    '<div class="cb-id"><b>Ask about David</b><span><i></i><em style="font-style:normal" class="cb-status">Online</em></span></div>' +
    (canSpeak ? '<button class="cb-btn cb-voice" type="button" aria-pressed="false" title="Read answers aloud" aria-label="Read answers aloud">' + I.voice + '</button>' : '') +
    '<button class="cb-btn cb-clear" type="button" title="Start over" aria-label="Start a new conversation">' + I.clear + '</button>' +
    '<button class="cb-btn cb-wide" type="button" aria-pressed="false" title="Make larger" aria-label="Make the panel larger">' + I.wide + '</button>' +
    '<button class="cb-btn cb-close" type="button" title="Close" aria-label="Close the assistant">' + I.close + '</button></div>' +
    '<div class="cb-log" role="log" aria-live="polite" aria-relevant="additions" tabindex="0"></div>' +
    '<form class="cb-form"><textarea rows="1" maxlength="' + MAX_CHARS + '" placeholder="Ask anything about his work…" aria-label="Your question" enterkeyhint="send"></textarea>' +
    (SR ? '<button class="cb-btn cb-mic" type="button" title="Speak your question" aria-label="Speak your question" aria-pressed="false">' + I.mic + '</button>' : '') +
    '<button class="cb-send" type="submit" aria-label="Send" disabled>' + I.send + '</button></form>' +
    '<p class="cb-foot"><span>AI &middot; answers from this site &middot; can be wrong</span><span class="k"><span class="n"></span><kbd>Esc</kbd></span></p>';
  document.body.appendChild(launch); document.body.appendChild(panel);

  var log = panel.querySelector(".cb-log"), form = panel.querySelector(".cb-form"),
    input = form.querySelector("textarea"), send = form.querySelector(".cb-send"), mic = form.querySelector(".cb-mic"),
    voiceBtn = panel.querySelector(".cb-voice"), wideBtn = panel.querySelector(".cb-wide"),
    statusEl = panel.querySelector(".cb-status"), countEl = panel.querySelector(".cb-foot .n");

  /* ---------- state ---------- */
  var history = [], busy = false, ctl = null, speak = false, open = false;
  try { history = JSON.parse(sessionStorage.getItem(KEY) || "[]").filter(function (m) { return m && typeof m.content === "string"; }); } catch (e) { history = []; }
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(history.slice(-MAX_KEEP))); } catch (e) {} }

  /* ---------- rendering: escape everything, then allow a little markdown ---------- */
  function esc(s) { return s.replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeHref(u) {
    u = u.trim();
    if (/^#[\w-]+$/.test(u) || /^mailto:[^\s"'<>]+$/i.test(u) || /^https?:\/\/[^\s"'<>]+$/i.test(u) || /^\/?[\w-]+\.(html|pdf)$/i.test(u)) return u;
    return null;
  }
  function inline(s) {
    s = esc(s);
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (all, label, href) {
      var h = safeHref(href.replace(/&amp;/g, "&"));
      if (!h) return label;
      var ext = /^https?:/i.test(h);
      return '<a href="' + esc(h) + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : "") + ">" + label + "</a>";
    });
    return s;
  }
  function render(text) {
    var out = [], list = null;
    text.replace(/\r/g, "").split("\n").forEach(function (line) {
      var m = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
      if (m) { if (!list) { list = []; out.push(list); } list.push(m[1]); return; }
      list = null;
      if (line.trim()) out.push(line.replace(/^#{1,6}\s+/, ""));
    });
    return out.map(function (b) {
      return Array.isArray(b) ? "<ul>" + b.map(function (i) { return "<li>" + inline(i) + "</li>"; }).join("") + "</ul>" : "<p>" + inline(b) + "</p>";
    }).join("");
  }
  function scroll() { log.scrollTop = log.scrollHeight; }
  function userMsg(text) { var m = el("div", "cb-m u"); m.textContent = text; log.appendChild(m); scroll(); return m; }
  /* An assistant message: the orb, then a column holding the text and its tools. */
  function botMsg(html) {
    var m = el("div", "cb-m a", ORB + '<div class="cb-c"><div class="cb-b"></div></div>');
    m.body = m.querySelector(".cb-b"); m.col = m.querySelector(".cb-c");
    if (html != null) m.body.innerHTML = html;
    log.appendChild(m); scroll(); return m;
  }
  function tools(m, text) {
    var t = el("div", "cb-tools"), copy = el("button", "", "Copy"); copy.type = "button";
    copy.addEventListener("click", function () {
      if (!navigator.clipboard) return;
      navigator.clipboard.writeText(text).then(function () { copy.textContent = "Copied"; setTimeout(function () { copy.textContent = "Copy"; }, 1400); });
    });
    t.appendChild(copy);
    if (canSpeak) {
      var say = el("button", "", "Listen"); say.type = "button";
      say.addEventListener("click", function () { talk(text, true); });
      t.appendChild(say);
    }
    m.col.appendChild(t);
  }
  function clearExtras() { var x = log.querySelectorAll(".cb-hello,.cb-next"); for (var i = 0; i < x.length; i++) x[i].remove(); }
  /* Two questions the visitor has not asked yet, offered under the latest answer. */
  function nextUp() {
    var asked = {}; history.forEach(function (m) { if (m.role === "user") asked[m.content.toLowerCase()] = 1; });
    var pick = MORE.filter(function (q) { return !asked[q.toLowerCase()]; }).slice(0, 2);
    if (!pick.length) return;
    var box = el("div", "cb-next");
    pick.forEach(function (q) { var b = el("button"); b.type = "button"; b.textContent = q; b.addEventListener("click", function () { ask(q); }); box.appendChild(b); });
    log.appendChild(box); scroll();
  }
  function hello() {
    var h = el("div", "cb-hello", ORB + "<h3>What would you like to know?</h3><p>I answer from what David has published on this site: his projects, experience and how he works.</p>");
    var cards = el("div", "cb-cards");
    START.forEach(function (s) {
      var b = el("button", "cb-card"); b.type = "button";
      b.innerHTML = "<small>" + esc(s[0]) + "</small><span>" + esc(s[1]) + "</span>";
      b.addEventListener("click", function () { ask(s[1]); });
      cards.appendChild(b);
    });
    h.appendChild(cards); log.appendChild(h);
  }
  function greet() {
    log.innerHTML = "";
    if (!history.length) { hello(); return; }
    history.forEach(function (m) {
      if (m.role === "user") userMsg(m.content); else tools(botMsg(render(m.content)), m.content);
    });
    if (history[history.length - 1].role === "assistant") nextUp();
  }

  /* ---------- voice ---------- */
  function plain(t) { return t.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*`#]/g, ""); }
  function talk(text, force) {
    if (!canSpeak || (!speak && !force)) return;
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(plain(text)); u.rate = 1.04; u.lang = "en-IN";
    speechSynthesis.speak(u);
  }
  if (voiceBtn) voiceBtn.addEventListener("click", function () {
    speak = !speak; voiceBtn.setAttribute("aria-pressed", String(speak));
    if (!speak) speechSynthesis.cancel();
  });
  var rec = null;
  if (mic) mic.addEventListener("click", function () {
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = "en-IN"; rec.interimResults = true; rec.maxAlternatives = 1;
    var base = input.value ? input.value + " " : "";
    rec.onresult = function (e) {
      var t = ""; for (var i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      input.value = (base + t).slice(0, MAX_CHARS); grow();
    };
    rec.onend = rec.onerror = function () { rec = null; mic.classList.remove("live"); mic.setAttribute("aria-pressed", "false"); input.focus(); };
    mic.classList.add("live"); mic.setAttribute("aria-pressed", "true");
    try { rec.start(); } catch (e) { rec = null; mic.classList.remove("live"); }
  });

  /* ---------- asking ---------- */
  function setBusy(on) {
    busy = on; panel.classList.toggle("busy", on);
    send.innerHTML = on ? I.stop : I.send; send.setAttribute("aria-label", on ? "Stop" : "Send");
    send.disabled = on ? false : !input.value.trim();
    statusEl.textContent = on ? "Thinking" : "Online";
  }
  function fail(m, code) {
    var why = code === "rate_limited" ? "That's a lot of questions in a short time. Give it a minute and ask again."
      : code === "busy" ? "The model is at its free limit for the moment. Try again in a minute."
      : "I can't reach the model right now.";
    m.classList.add("err"); m.body.classList.remove("cb-caret");
    m.body.innerHTML = "<p>" + esc(why) + (EMAIL ? ' You can always email David at <a href="mailto:' + esc(EMAIL) + '">' + esc(EMAIL) + "</a>." : "") + "</p>";
    panel.classList.toggle("off", code !== "rate_limited" && code !== "busy");
    if (panel.classList.contains("off")) statusEl.textContent = "Offline";
  }
  function ask(q) {
    q = (q || "").trim().slice(0, MAX_CHARS);
    if (!q || busy) return;
    if (canSpeak) speechSynthesis.cancel();
    clearExtras(); input.value = ""; grow();
    history.push({ role: "user", content: q }); save();
    var ub = userMsg(q);
    var m = botMsg('<span class="cb-think">Reading the site</span>');
    setBusy(true); panel.classList.remove("off");
    ctl = new AbortController();
    var text = "", started = false, raf = 0;
    function paint() { raf = 0; m.body.innerHTML = render(text); m.body.classList.add("cb-caret"); scroll(); }
    function done(ok) {
      if (raf) cancelAnimationFrame(raf);
      m.body.classList.remove("cb-caret");
      setBusy(false); ctl = null;
      if (text) { m.body.innerHTML = render(text); tools(m, text); history.push({ role: "assistant", content: text }); save(); if (ok) talk(text); nextUp(); }
      else if (ok) { fail(m, "upstream"); history.pop(); save(); }
      else { m.remove(); ub.remove(); history.pop(); save(); input.value = q; grow(); greet(); }
      scroll();
    }
    fetch(ENDPOINT, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl.signal,
      body: JSON.stringify({ messages: history.slice(-MAX_KEEP) })
    }).then(function (r) {
      if (!r.ok || !r.body) return r.json().catch(function () { return {}; }).then(function (j) { throw { code: j.error || "upstream" }; });
      var reader = r.body.getReader(), dec = new TextDecoder(), buf = "";
      return (function pump() {
        return reader.read().then(function (res) {
          if (res.done) return;
          buf += dec.decode(res.value, { stream: true });
          var i;
          while ((i = buf.indexOf("\n")) >= 0) {
            var line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
            if (line.indexOf("data:") !== 0) continue;
            var d = line.slice(5).trim();
            if (d === "[DONE]") continue;
            try { var t = JSON.parse(d).t; if (t) { text += t; started = true; if (!raf) raf = requestAnimationFrame(paint); } } catch (e) {}
          }
          return pump();
        });
      })();
    }).then(function () { done(true); }).catch(function (e) {
      if (e && e.name === "AbortError") { done(!!text); return; }
      if (started) { done(true); return; }
      if (raf) cancelAnimationFrame(raf);
      fail(m, (e && e.code) || "network"); history.pop(); save(); setBusy(false); ctl = null;
    });
  }

  /* ---------- wiring ---------- */
  function grow() {
    input.style.height = "auto"; input.style.height = Math.min(120, input.scrollHeight) + "px";
    if (!busy) send.disabled = !input.value.trim();
    var n = input.value.length;
    countEl.textContent = n > MAX_CHARS - 100 ? n + "/" + MAX_CHARS + " " : "";
    countEl.classList.toggle("hot", n >= MAX_CHARS);
  }
  input.addEventListener("input", grow);
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(input.value); }
    if (e.key !== "Escape" && !((e.metaKey || e.ctrlKey) && /^k$/i.test(e.key))) e.stopPropagation();   /* typing here must not trigger the page's own shortcuts */
  });
  form.addEventListener("submit", function (e) { e.preventDefault(); if (busy) { if (ctl) ctl.abort(); } else ask(input.value); });
  panel.querySelector(".cb-clear").addEventListener("click", function () {
    if (ctl) ctl.abort();
    if (canSpeak) speechSynthesis.cancel();
    history = []; save(); input.value = ""; grow(); panel.classList.remove("off"); statusEl.textContent = "Online"; greet(); input.focus();
  });
  wideBtn.addEventListener("click", function () {
    var on = panel.classList.toggle("wide"); wideBtn.setAttribute("aria-pressed", String(on)); setTimeout(scroll, 460);
  });
  log.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (a && matchMedia("(max-width: 560px)").matches) toggle(false);
  });
  /* A soft light that follows the pointer across the panel. */
  if (matchMedia("(hover: hover)").matches) panel.addEventListener("pointermove", function (e) {
    var r = panel.getBoundingClientRect();
    panel.style.setProperty("--mx", (e.clientX - r.left) + "px"); panel.style.setProperty("--my", (e.clientY - r.top) + "px");
  });

  var built = false;
  function toggle(want) {
    open = want == null ? !open : want;
    if (open && !built) { built = true; greet(); }
    document.documentElement.classList.toggle("cb-open", open);
    launch.setAttribute("aria-expanded", String(open));
    if (open) { setTimeout(function () { input.focus({ preventScroll: true }); scroll(); }, 60); }
    else { if (rec) rec.stop(); if (canSpeak) speechSynthesis.cancel(); launch.focus({ preventScroll: true }); }
  }
  launch.addEventListener("click", function () { toggle(true); });
  panel.querySelector(".cb-close").addEventListener("click", function () { toggle(false); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && open) { toggle(false); e.stopPropagation(); }
    else if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) { e.preventDefault(); toggle(); }
  }, true);

  /* On phones the keyboard covers the bottom of the screen: keep the panel
     inside what is actually visible. */
  if (window.visualViewport) {
    var fit = function () {
      if (!open || !matchMedia("(max-width: 560px)").matches) { panel.style.height = ""; panel.style.bottom = ""; return; }
      var vv = window.visualViewport;
      panel.style.height = Math.max(260, vv.height - 56) + "px";
      panel.style.bottom = Math.max(0, innerHeight - vv.height - vv.offsetTop) + "px";
    };
    visualViewport.addEventListener("resize", fit); visualViewport.addEventListener("scroll", fit);
    launch.addEventListener("click", fit);
  }
})();
