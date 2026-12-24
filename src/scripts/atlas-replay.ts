// Optional recording has a separate, revocable choice inside the existing cookie notice.
const cookie = "atlas_record_v1";
const prefix = "/api/atlas/v1";
const publicSites = [
  "codims.ru",
  "online.codims.ru",
  "aidacamp.ru",
  "aidacodit.ru",
  "icepartners.ru",
  "vlad-a.ru",
];

function configureRecording(): void {
  if (document.getElementById("atlas-privacy")) return;
  const path = location.pathname;
  if (
    !publicSites.includes(location.hostname) ||
    location.protocol !== "https:" ||
    window.top !== window ||
    /bot|spider|crawler|headless|lighthouse|pagespeed|preview/i.test(
      navigator.userAgent,
    ) ||
    /(?:^|\/)(?:cabinet|lk|crm|admin|portal|payment|pay|order|book-success|thanks|thank-you|thankyou|success|booking|checkout|checkout-success|login|account|test|private|analytics-dashboard|confirm|documents|contracts|reset|api|soglasie|dogovor|oplata|spasibo)(?:[-/]|$)/i.test(
      path,
    ) ||
    !/^\/[a-zA-Z0-9_/-]{0,160}$/.test(path) ||
    /\d{7}|[a-f0-9]{16,}/i.test(path) ||
    /[?&](?:sm_test|ym_force|token|key|phone|email|code|request_id|order_id|access_token|auth|payment|invoice|preview|receipt)=/i.test(
      location.search,
    ) ||
    document.querySelector("input[type=password], [data-atlas-private]")
  )
    return;
  const denied =
    navigator.doNotTrack === "1" ||
    (navigator as Navigator & { globalPrivacyControl?: boolean })
      .globalPrivacyControl === true;
  if (denied) return;
  const allowed = () => document.cookie.split(/;\s*/).includes(cookie + "=1");
  const bar =
    document.getElementById("cookieBanner") ||
    document.getElementById("cookie-banner");
  const accept =
    document.getElementById("cookieAccept") ||
    document.getElementById("cookie-accept");
  let launched = false;
  let timer = 0;
  let tries = 0;
  const start = () => {
    if (!allowed() || launched) return;
    try {
      if (sessionStorage.getItem("sm_test") === "1") return;
      const sid = sessionStorage.getItem("sm_sid");
      const age = Date.now() - Number(sessionStorage.getItem("sm_last"));
      if (
        !sid ||
        !/^[0-9a-f]{16}$/.test(sid) ||
        age > 30 * 60 * 1000 ||
        age < 0
      ) {
        if (++tries < 90) timer = window.setTimeout(start, 500);
        return;
      }
    } catch {
      return;
    }
    launched = true;
    const script = document.createElement("script");
    script.src = prefix + "/client.js";
    script.async = true;
    script.referrerPolicy = "no-referrer";
    script.dataset.atlasRecording = "true";
    document.head.appendChild(script);
  };
  const makeChoice = (id: string) => {
    const label = document.createElement("label");
    label.className = "ph-no-capture";
    label.style.cssText =
      "display:flex;align-items:flex-start;gap:8px;margin:8px 0;cursor:pointer;font:inherit;line-height:1.45;text-align:left";
    const box = document.createElement("input");
    box.id = id;
    box.type = "checkbox";
    box.checked = allowed();
    box.autocomplete = "off";
    box.style.cssText =
      "flex:none;width:17px;height:17px;margin:2px 0 0;appearance:auto;position:static;opacity:1";
    label.append(
      box,
      document.createTextNode(
        "Разрешаю PostHog записывать клики и прокрутку для улучшения сайта. Текст и формы скрыты.",
      ),
    );
    return { label, box };
  };
  const options = document.createElement("details");
  options.className = "ph-no-capture";
  options.id = "atlas-privacy";
  options.style.cssText =
    "display:block;position:relative;max-width:540px;padding:12px 20px;margin:0 auto;font-size:14px;line-height:1.45;color:inherit;text-align:left";
  const title = document.createElement("summary");
  title.style.cssText =
    "cursor:pointer;text-decoration:underline;text-underline-offset:3px";
  title.textContent = "Настройки записи визитов";
  const settings = makeChoice("atlas-record-settings");
  const inline = makeChoice("atlas-record-choice");
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  const sync = () => {
    const active = allowed();
    settings.box.checked = active;
    inline.box.checked = active;
    status.textContent = active
      ? "Запись разрешена. Снимите отметку, чтобы отключить её."
      : "Запись отключена.";
    if (active) start();
    else {
      window.clearTimeout(timer);
      if (launched) window.dispatchEvent(new Event("atlas-recording-stop"));
      launched = false;
      tries = 0;
    }
  };
  const save = (value: boolean) => {
    document.cookie =
      cookie +
      "=" +
      (value ? "1" : "0") +
      "; Max-Age=7776000; Path=/; Secure; SameSite=Strict";
    sync();
    try {
      localStorage.setItem("atlas_record_changed", String(Date.now()));
    } catch {
      /* cookies are authoritative */
    }
  };
  settings.box.addEventListener("change", () => save(settings.box.checked));
  options.append(title, settings.label, status);
  const footer =
    document.querySelector("body > footer") ||
    document.querySelector("footer:last-of-type");
  (footer || document.body).append(options);
  if (bar && accept && bar.contains(accept)) {
    const text = bar.querySelector("p");
    if (text) text.appendChild(inline.label);
    else accept.before(inline.label);
    accept.addEventListener("click", () => save(inline.box.checked), {
      capture: true,
    });
  }
  window.addEventListener("storage", (e) => {
    if (e.key === "atlas_record_changed") sync();
  });
  window.addEventListener("pageshow", sync);
  sync();
}
configureRecording();
export {};
