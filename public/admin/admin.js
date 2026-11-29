// Damlaya Damlaya admin page. Data is rendered with textContent only (never innerHTML).
// Protected by Cloudflare Access; /api/admin/* also verifies the Access JWT.

const ITEM = { flight: "Uçak", hotel: "Otel", tour: "Gezi", gift: "Hediye" };
const KIND = { hunt: "Define avı", private_tour: "Özel rehberli tur", bursa_tour: "Bursa turu" };
const COUNTERS = [
  ["games_started", "Oyunu başlatan"],
  ["games_finished", "Oyunu bitiren"],
  ["average_caught", "Ortalama yakalanan"],
  ["contacts_created", "Form gönderen"],
  ["pledge_taps", "Destek dokunuşu"],
  ["pledge_undos", "Destek geri alma"],
  ["interest_taps", "Teklif dokunuşu"],
];

const $ = (sel) => document.querySelector(sel);
let data = null;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== undefined) node.append(c);
  return node;
}

const fmtDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("tr-TR", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
};

function setStatus(text, isError = false) {
  const s = $("#status");
  s.textContent = text;
  s.classList.toggle("error", isError);
}

async function load() {
  setStatus("Yükleniyor…");
  try {
    const res = await fetch("/api/admin/data", { headers: { accept: "application/json" }, credentials: "same-origin" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) {
      const msg = {
        unauthorized: "Giriş gerekli (Cloudflare Access).",
        forbidden: "Bu hesabın erişimi yok.",
        access_not_configured: "ACCESS_TEAM_DOMAIN / ACCESS_AUD ayarlanmamış.",
      }[body.error] || `Hata: ${body.error || res.status}`;
      setStatus(msg, true);
      return;
    }
    data = body;
    render();
    setStatus(`Güncellendi: ${fmtDate(body.generated_at)}`);
  } catch (err) {
    setStatus("Bağlantı hatası.", true);
  }
}

function card(value, label) {
  return el("div", { class: "card" }, el("div", { class: "v", text: String(value ?? 0) }), el("div", { class: "l", text: label }));
}

function renderCounters() {
  const box = $("#counters");
  box.replaceChildren(...COUNTERS.map(([k, label]) => card(data.counters[k] ?? (k === "average_caught" ? "–" : 0), label)));
}

function renderTotals() {
  const cards = [];
  for (const [k, label] of Object.entries(ITEM)) {
    cards.push(card(`${data.pledges_total[k] ?? 0} / ${data.pledges_anonymous[k] ?? 0}`, `Destek: ${label}`));
  }
  for (const [k, label] of Object.entries(KIND)) {
    cards.push(card(`${data.interests_total[k] ?? 0} / ${data.interests_anonymous[k] ?? 0}`, `İlgi: ${label}`));
  }
  $("#totals").replaceChildren(...cards);
}

function thanksMailto(c) {
  const tr = (c.lang || "").toLowerCase().startsWith("tr");
  const name = c.name ? ` ${c.name}` : "";
  const items = c.pledges.map((p) => (tr ? ITEM[p.item] : p.item)).join(", ");
  let subject, body;
  if (tr) {
    subject = "Damlaya Damlaya: teşekkürler";
    body =
      `Selam${name},\n\nDamlaya Damlaya'yı oynayıp bize ulaşma yolu bıraktığın için teşekkür ederim.` +
      (items ? ` Web Summit Doha için destek olmak istediğin kalemleri gördüm (${items}); çok sevindim.` : "") +
      (c.interests.length ? " İstanbul'daki define avına da seni bekliyoruz." : "") +
      "\n\nYakında yazacağım.\n\nSuheyb";
  } else {
    subject = "Damlaya Damlaya: thank you";
    body =
      `Salam${name},\n\nThank you for playing Damlaya Damlaya and leaving a way to reach you.` +
      (items ? ` I saw you would like to support the Web Summit Doha trip (${items}). That means a lot.` : "") +
      (c.interests.length ? " We would love to see you at the Istanbul treasure hunt too." : "") +
      "\n\nI will write soon.\n\nSuheyb";
  }
  return `mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function contactCell(c) {
  const td = el("td");
  if (c.email) td.append(el("a", { href: `mailto:${encodeURIComponent(c.email)}`, text: c.email }), el("br"));
  if (c.phone) td.append(el("a", { href: `tel:${c.phone.replace(/[^0-9+]/g, "")}`, text: c.phone }), el("br"));
  if (c.instagram) {
    td.append(
      el("a", { href: `https://instagram.com/${encodeURIComponent(c.instagram)}`, target: "_blank", rel: "noopener noreferrer", text: `@${c.instagram}` }),
      el("br"),
    );
  }
  if (c.city) td.append(el("span", { class: "sub", text: c.city }));
  return td;
}

function chips(list, labels, key) {
  const td = el("td");
  for (const x of list) {
    td.append(el("span", { class: "chip" }, labels[x[key]] || x[key], el("time", { datetime: x.created_at, text: fmtDate(x.created_at) })));
  }
  return td;
}

function renderContacts() {
  const q = $("#q").value.trim().toLocaleLowerCase("tr");
  const onlyPledged = $("#only-pledged").checked;
  const rows = data.contacts.filter((c) => {
    if (onlyPledged && c.pledges.length === 0) return false;
    if (!q) return true;
    return [c.name, c.city, c.phone, c.email, c.instagram].some((v) => v && v.toLocaleLowerCase("tr").includes(q));
  });

  const tbody = $("#contacts tbody");
  if (rows.length === 0) {
    tbody.replaceChildren(el("tr", {}, el("td", { colspan: "8", class: "empty", text: "Kayıt yok." })));
  } else {
    tbody.replaceChildren(
      ...rows.map((c) => {
        const thanks = el("td");
        if (c.email && c.consent_at) thanks.append(el("a", { class: "btn ghost", href: thanksMailto(c), text: "E-posta yaz" }));
        return el(
          "tr",
          {},
          el("td", {}, el("time", { datetime: c.created_at, text: fmtDate(c.created_at) }), c.updated_at ? el("span", { class: "sub", text: `güncellendi ${fmtDate(c.updated_at)}` }) : null),
          el("td", { text: c.name || "–" }),
          contactCell(c),
          chips(c.pledges, ITEM, "item"),
          chips(c.interests, KIND, "kind"),
          el("td", { text: c.lang }),
          el("td", { class: "num", text: String(c.caught_count) }),
          thanks,
        );
      }),
    );
  }
  $("#count").textContent = `${rows.length} / ${data.contacts.length} kayıt${data.contacts_truncated ? " (ilk 5000)" : ""}`;
}

function renderDrops() {
  const tbody = $("#drops tbody");
  if (data.drops.length === 0) {
    tbody.replaceChildren(el("tr", {}, el("td", { colspan: "2", class: "empty", text: "Henüz veri yok." })));
    return;
  }
  tbody.replaceChildren(...data.drops.map((d) => el("tr", {}, el("td", { text: d.drop_id }), el("td", { class: "num", text: String(d.catches) }))));
}

function render() {
  renderCounters();
  renderTotals();
  renderContacts();
  renderDrops();
}

$("#reload").addEventListener("click", load);
$("#q").addEventListener("input", () => data && renderContacts());
$("#only-pledged").addEventListener("change", () => data && renderContacts());
load();
