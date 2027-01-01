/* DeFi Market Lab 一般公開版。表示と計算はすべてブラウザ内。通信は同じサイトの data/market.json（と公開保留の印 data/hold.json）の読み込みだけ。
   入力した金額・条件はサーバーへ送らず、保存もしない。データは textContent で表示し、HTML として解釈しない。 */
(function () {
  "use strict";
  var D = null;
  var HOLD = null;          // 12/06 計算監査：重大な計算異常で新しい日のデータの公開を保留した印（data/hold.json）。前回の正常なデータを表示
  var CHATGPT = "https://chatgpt.com/";
  var HUES = [182, 192, 202, 212, 222, 232, 242, 252, 262, 272, 40, 52];
  var WIDTHS = [3, 6, 8, 10, 15, 20];
  var RULES = { wait: "A 待機（組み直さない）", rerange: "B 組み直し（レンジ外が10分続いたら同じ幅で組み直す）" };
  var EVAL_KIND = { calm: "g", note: "a", caution: "r", thin: "r", provisional: "o", unknown: "n" };
  // 天気マークの表示名（12/05 15:58：シンプルな表現に変更。判定条件は変更なし＝サーバーの trend の判定のまま）
  function wxWords(t) {       // the same names in sentences made by the server (the judgement itself is unchanged)
    return String(t == null ? "" : t).replace(/重大リスク警戒/g, "警戒").replace(/改善傾向/g, "活況").replace(/悪化傾向/g, "注意").replace(/横ばい/g, "平常");
  }
  var WX = { sun: ["☀️", "活況"], cloud: ["🌤️", "平常"], rain: ["🌧️", "注意"], storm: ["⛈️", "警戒"], sprout: ["🌱", "新規・観測中"], unknown: ["❔", "データ不足"] };

  // ---------------------------------------------------------------- DOM helpers (text only)
  // 12/05 20:39 日付の表示だけを短くする（データ・保存記録の西暦はそのまま）：2026-12-05 → 12/05・2026-11-25 08:45 → 11/25 08:45・
  // 11-26 → 11/26。年をまたぐ表示（1つの文に違う年がある）や、データの年と違う年の日付だけ西暦を残す（2026/12/30）。
  var DATE_FULL = /(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?/g;
  var DATE_SHORT = /(^|[^\w.$\/:+\-])(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\w%.\-])/g;
  function fd(s) {
    if (typeof s !== "string" || s.indexOf("-") < 0) return s;
    var base = D && D.data_day ? String(D.data_day).slice(0, 4) : "", ys = {};
    s.replace(DATE_FULL, function (m, y) { ys[y] = 1; return m; });
    var yl = Object.keys(ys), keep = yl.length > 1 || yl.some(function (y) { return base && y !== base; });
    s = s.replace(DATE_FULL, function (m, y, mo, d, h, mi, tz) {
      if (h && tz && /^(Z|[+-]00:?00)$/.test(tz)) {                // a UTC time is shown in JST
        var t = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi) + 9 * 3600e3);
        y = String(t.getUTCFullYear()); mo = ("0" + (t.getUTCMonth() + 1)).slice(-2); d = ("0" + t.getUTCDate()).slice(-2); h = ("0" + t.getUTCHours()).slice(-2);
      }
      return (keep ? y + "/" : "") + mo + "/" + d + (h ? " " + h + ":" + mi : "");
    });
    return s.replace(DATE_SHORT, function (m, p, mo, d) { return p + mo + "/" + d; });
  }
  function el(tag, attrs) {
    var e = document.createElement(tag), i, k, c;
    attrs = attrs || {};
    for (k in attrs) {
      if (!Object.prototype.hasOwnProperty.call(attrs, k) || attrs[k] == null || attrs[k] === false) continue;
      if (k === "cls") e.className = attrs[k];
      else if (k === "text") e.textContent = fd(attrs[k]);
      else if (k === "title" || k === "aria-label") e.setAttribute(k, fd(attrs[k]));
      else if (k === "style") e.style.cssText = attrs[k];          // CSSOM (allowed by the CSP), never a style attribute
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    }
    for (i = 2; i < arguments.length; i++) {
      c = arguments[i];
      if (c == null || c === false) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x != null && x !== false) e.appendChild(typeof x === "string" ? document.createTextNode(fd(x)) : x); });
      else e.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(fd(String(c))) : c);
    }
    return e;
  }
  function chip(t, k) { return el("span", { cls: "chip " + (k || "n"), text: t }); }
  function usd(x, d) {
    if (x == null) return "未取得";
    d = d == null ? 0 : d;
    if (Math.abs(x) >= 1e6 && d === 0) return "$" + (x / 1e6).toLocaleString("ja-JP", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + "M";
    return "$" + x.toLocaleString("ja-JP", { maximumFractionDigits: d, minimumFractionDigits: d });
  }
  function signUsd(x, d) {
    if (x == null) return null;
    d = d == null ? 0 : d;
    var s = Math.abs(x).toLocaleString("ja-JP", { maximumFractionDigits: d, minimumFractionDigits: d });
    return (x > 0.005 ? "+" : x < -0.005 ? "−" : "±") + "$" + s;
  }
  function money(x, d) {
    if (x == null) return el("span", { cls: "mute", text: "算出不可" });
    return el("span", { cls: x > 0.005 ? "pos" : x < -0.005 ? "neg" : "", text: signUsd(x, d) });
  }
  function pct(x, d, sign) {
    if (x == null) return "未取得";
    d = d == null ? 2 : d;
    return (sign && x > 0 ? "+" : "") + x.toFixed(d) + "%";
  }
  function hidden(v) { return String((v && v.label) || "").indexOf("非掲載") === 0; }
  function times(x) { return x == null ? "未取得" : x.toFixed(2) + "倍"; }
  function labChip(l) { return chip(l || "未取得", { "実測": "g", "計算値": "b", "参考試算": "p" }[l] || "n"); }
  function jst(iso) { return iso ? iso.slice(0, 16).replace("T", " ") : "未取得"; }
  function crc32(str) {
    var b = new TextEncoder().encode(str), c, crc = -1, i, j;
    for (i = 0; i < b.length; i++) { c = (crc ^ b[i]) & 0xff; for (j = 0; j < 8; j++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; }
    return (crc ^ -1) >>> 0;
  }
  function hue(pair) {
    var t = String(pair || "").split("/").map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean);
    if (t.length !== 2 || t.indexOf("?") >= 0) return null;
    return HUES[crc32(t.sort().join("/")) % HUES.length];
  }
  // chain name as a small coloured label (display only): Ethereum purple / Base blue / Robinhood green
  var CL = { "Robinhood Chain": ["rh", "Robinhood"], "Robinhood": ["rh", "Robinhood"], "Base": ["base", "Base"], "Ethereum": ["eth", "Ethereum"] };
  function chainTag(name, big) { var c = CL[name]; return el("span", { cls: "cl" + (c ? " " + c[0] : "") + (big ? " lg" : ""), title: name, text: c ? c[1] : name }); }
  function poolMeta(chain, fee) { return el("div", { cls: "small mute meta", title: "Uniswap v3・取引手数料率 " + fee + "%" }, chainTag(chain), " v3・" + fee + "%"); }
  function chainRich(t) {     // chain names inside a sentence become labels (text is not changed otherwise)
    var rx = /(Robinhood Chain|Robinhood|Ethereum|Base)(?![A-Za-z])/g, out = [], last = 0, m;
    t = String(t);
    while ((m = rx.exec(t))) {
      if (m.index > 0 && /[A-Za-z]/.test(t.charAt(m.index - 1))) continue;
      if (m.index > last) out.push(t.slice(last, m.index));
      out.push(chainTag(m[1])); last = m.index + m[1].length;
    }
    if (last < t.length) out.push(t.slice(last));
    return out;
  }
  function pairCell(p, link, wxInline) {
    var h = hue(p.pair), td = el("td", { cls: "h" + (h != null ? " pc" : ""), style: h != null ? "--pch:" + h : null });
    td.appendChild(el("div", { cls: "pair" }, link === false ? p.pair : typeof link === "string" ? el("a", { cls: "rlink", href: link, title: "レンジ幅別収支で詳しく見る", text: p.pair }) : el("a", { href: "#/pool/" + p.id, text: p.pair }),
      wxInline && p.trend ? el("span", { cls: "wxm" }, wx(p.trend)) : null));
    td.appendChild(poolMeta(p.chain, p.fee_tier_pct));
    if (p.rwa_hint) td.appendChild(el("div", { cls: "sub" }, rwaChip(p)));
    if (cautionChip(p) || swapChip(p)) td.appendChild(el("div", { cls: "sub" }, cautionChip(p), cautionChip(p) && swapChip(p) ? " " : null, swapChip(p)));
    return td;
  }
  function calcNote(lines) { return el("details", { cls: "calc" }, el("summary", { text: "計算条件" }), el("ul", { cls: "tight small mute" }, lines.map(function (t) { return el("li", { text: t }); }))); }
  function td(label, content, cls) { return el("td", { "data-l": label, cls: cls || "n" }, content); }
  function wx(t) { var w = WX[t.weather] || WX.unknown; return el("span", { title: (t.why || []).join(" / ") }, w[0] + " " + w[1]); }
  function verdictChip(a) { return chip(a.eval, EVAL_KIND[a.kind] || "n"); }
  function rwaChip(p) { return p.rwa_hint ? chip("株式等連動（推定）", "p") : null; }
  var CAUTION = { "1:SDLR": "トークン固有の安全性は未確認" };
  function cautionText(p) { return p.token0 && p.token1 ? (CAUTION[p.chain_id + ":" + p.token0.symbol] || CAUTION[p.chain_id + ":" + p.token1.symbol] || null) : null; }
  function cautionChip(p) { return cautionText(p) ? chip("⚠ 安全性未確認", "a") : null; }
  // スワップ（購入・売却）時の確認（12/05・data.swapx：保存済みデータから。未確認の項目は推測しない）。「安全性未確認」とは別の表示
  function swapOf(p) { return p && D.swapx && D.swapx.pools ? D.swapx.pools[p.id] || null : null; }
  // 手動の注意対象（自動判定とは別）：本人からスワップ損失の報告があったトークン。原因・損失率は確認していない（12/05 18:01）
  var SWAP_MANUAL = { "1:SDLR": "スワップ損失の報告あり・原因未確認" };
  function swapManual(p) { return p && p.token0 && p.token1 ? (SWAP_MANUAL[p.chain_id + ":" + p.token0.symbol] || SWAP_MANUAL[p.chain_id + ":" + p.token1.symbol] || null) : null; }
  function swapWhy(p) { var s = swapOf(p), w = []; if (swapManual(p)) w.push(swapManual(p)); if (s && s.flag) w = w.concat(s.why); return w; }
  function swapChip(p) { return swapWhy(p).length ? chip("⚠️ スワップ注意", "r") : null; }
  function swapCost(p, amount, resets) {      // 作成・解体（半分ずつ交換）＋組み直しごとの交換：取引手数料＋プライスインパクト（参考値）。分からなければ null
    var s = swapOf(p);
    if (!s || s.d_in == null || s.d_out == null || s.fee == null) return null;
    var h = amount / 2, leg = function (d) { return h * s.fee + h * h / d; };
    return leg(s.d_in) + leg(s.d_out) + (resets || 0) * leg((s.d_in + s.d_out) / 2);
  }
  function byId(id) { for (var i = 0; i < D.pools.length; i++) if (D.pools[i].id === id) return D.pools[i]; return null; }

  // ---------------------------------------------------------------- chart (missing days break the line, never interpolated)
  function chart(rows, key, fmt, title) {
    var NS = "http://www.w3.org/2000/svg", W = 640, H = 200, L = 64, R = 10, T = 14, B = 26;
    var vals = rows.map(function (r) { return r[key]; }), ok = vals.filter(function (v) { return v != null; });
    var box = el("div", {}, el("div", { cls: "small mute", text: title }));
    if (!ok.length) { box.appendChild(el("div", { cls: "small mute", text: "データなし（未取得）" })); return box; }
    var lo = Math.min.apply(null, ok), hi = Math.max.apply(null, ok); if (hi === lo) { hi += Math.abs(hi) * 0.05 || 1; lo -= Math.abs(lo) * 0.05 || 1; }
    var n = rows.length, fx = function (i) { return L + (n === 1 ? 0 : i * (W - L - R) / (n - 1)); }, fy = function (v) { return T + (hi - v) / (hi - lo) * (H - T - B); };
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.setAttribute("class", "chart"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", title);
    function add(tag, a, txt) { var e = document.createElementNS(NS, tag); for (var k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; svg.appendChild(e); return e; }
    [0, 0.5, 1].forEach(function (f) { var v = lo + (hi - lo) * f, y = fy(v); add("line", { x1: L, x2: W - R, y1: y, y2: y, "class": "gl" }); add("text", { x: L - 6, y: y + 3, "text-anchor": "end", "class": "ax" }, fmt(v)); });
    add("text", { x: L, y: H - 8, "class": "ax" }, fd(rows[0].day)); add("text", { x: W - R, y: H - 8, "text-anchor": "end", "class": "ax" }, fd(rows[n - 1].day));
    var seg = [];
    function flush() { if (seg.length > 1) add("polyline", { points: seg.join(" "), "class": "ln" }); else if (seg.length === 1) { var p = seg[0].split(","); add("circle", { cx: p[0], cy: p[1], r: 2.5, "class": "dt" }); } seg = []; }
    vals.forEach(function (v, i) { if (v == null) { flush(); add("line", { x1: fx(i), x2: fx(i), y1: T, y2: H - B, "class": "ms" }); } else seg.push(fx(i).toFixed(1) + "," + fy(v).toFixed(1)); });
    flush();
    box.appendChild(svg);
    var miss = rows.filter(function (r) { return r[key] == null; }).length;
    box.appendChild(el("div", { cls: "small mute", text: rows.length + "日分・欠損 " + miss + "日（点線。推測で埋めていません）" }));
    return box;
  }

  // ---------------------------------------------------------------- status / staleness
  function jstNow() { var t = new Date(Date.now() + 9 * 3600000); return { day: t.toISOString().slice(0, 10), hm: t.toISOString().slice(11, 16) }; }
  function stale() {          // today's daily survey (06:00) has not been published by 07:30 JST: the previous normal data is shown
    var n = jstNow();
    return !!D.data_day && D.data_day < n.day && n.hm >= "07:30";
  }
  function banner() {
    var b = document.getElementById("banner"); b.textContent = "";
    var age = (Date.now() - Date.parse(D.generated_at)) / 3600000, box = el("div", { style: "max-width:1180px;margin:10px auto 0;padding:0 16px" });
    if (HOLD) box.appendChild(el("div", { cls: "warn", text: "更新遅延（検証中）：" + HOLD.day + " のデータは公開前の計算チェックで確認が必要なため公開を保留し、前回（" + D.data_day + "）の正常なデータを表示しています。" }));
    else if (stale()) box.appendChild(el("div", { cls: "warn", text: "更新遅延：本日（" + jstNow().day + "）の日次集計はまだ公開されていません。表示は " + D.data_day + " の正常に集計されたデータです（最終取得 " + jst(D.generated_at) + "）。" }));
    if (age > 30) box.appendChild(el("div", { cls: "bad", text: "最終更新から約 " + Math.floor(age) + " 時間が経っています（更新停止の可能性）。表示は " + jst(D.generated_at) + " 時点のデータで、最新ではありません。" }));
    D.status.chains.forEach(function (c) {
      if (c.state.kind === "late" || c.state.kind === "stop") box.appendChild(el("div", { cls: c.state.kind === "stop" ? "bad" : "warn" }, chainTag(c.chain), " " + c.state.text + "（最後の記録 " + (c.latest_day || "なし") + "）"));
    });
    if (box.childNodes.length) b.appendChild(box);
    document.getElementById("upd").textContent = "データ " + (D.data_day || "—") + "・更新 " + jst(D.generated_at);
    updDay();
  }
  function auditLine() {     // 12/06 公開前の計算チェックの結果（簡潔に）。結果がないデータは「未確認」
    var a = D.audit, txt, k;
    if (HOLD) { txt = "検証中（" + HOLD.day + " のデータは公開を保留し、前回の正常なデータを表示）"; k = "a"; }
    else if (a && (a.status === "ok" || a.status === "warn")) { txt = a.text + "・" + jst(a.at); k = a.status === "ok" ? "g" : "a"; }
    else { txt = "未確認"; k = "n"; }
    var box = el("div", { cls: "card auditc" }, el("div", { cls: "small" }, el("b", { text: "計算チェック：" }), chip(txt, k)));
    var det = [];
    if (a && a.warn_kinds && a.warn_kinds.length && !HOLD) det.push("注意の内容（相場の動き・データの特徴など。計算の誤りではありません）：" + a.warn_kinds.join("／"));
    if (a && a.short && !HOLD) det.push("集計中の週で記録がそろわず週間分析の対象外：" + a.short + " プール（データ不足。計算の誤りではありません）");
    det.push((a && a.note) || "計算チェックは、公開前に既存の計算とは別の式で数値の整合性を確かめるものです。データの正確性や将来の収益を保証するものではありません。");
    box.appendChild(el("details", { cls: "calc" }, el("summary", { text: "計算チェックについて" }), el("ul", { cls: "tight small" }, det.map(function (t) { return el("li", { text: t }); }))));
    return box;
  }
  function updDay() {        // header: when the latest market data was published by the daily auto update (JST).
    // updated_at = the time the auto update published this data_day (set by the server when a new day's data is first
    // published; a manual re-publish or a design change keeps it). A failed day publishes nothing: the previous date and
    // time stay and 更新遅延 is added. Never the viewer's clock. Without updated_at (older data) the date alone is shown.
    var u = document.getElementById("updday");
    if (!u) return;
    u.textContent = "";
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(D.data_day || "");
    if (!m) return;
    var t = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?\+09:00$/.exec(D.updated_at || "");
    var txt = t ? Number(t[2]) + "月" + Number(t[3]) + "日 " + t[4] + ":" + t[5] : Number(m[2]) + "月" + Number(m[3]) + "日";      // the box says 最終更新
    u.appendChild(document.createTextNode(txt));
    if (stale()) u.appendChild(el("span", { cls: "late", text: "更新遅延" }));
    u.title = "最新の市場データの公開が自動更新で完了した日時（日本時間）" + (stale() ? "・本日の更新はまだ完了していません" : "");
  }

  // ---------------------------------------------------------------- pages
  function pageDash() {
    var d = D.dashboard, out = [el("h1", { text: "日次手数料ランキング" }),
      purpose("直近24時間で、手数料を多く生んだプールを見るページです。"),
      el("p", { cls: "lead", text: "Uniswap v3・" + D.data_day + " の日次集計" })];
    // ① 日次手数料ランキング
    var cands = D.pools.filter(function (p) { return p.ai.kind === "calm" && p.per1000_daily != null; }).sort(function (a, b) { return b.per1000_daily - a.per1000_daily; }).slice(0, 8);
    out.push(el("p", { cls: "rkhint", text: RK_HINT }), el("p", { cls: "small mute", text: "直近24時間の参考手数料（日次Fee／$1,000）の順・評価「基準内」のプールが対象。過去7日の比較は週間ランキング" }),
      poolTable(cands, false, null, function (p) { return rangeHref(p.id, "daily"); }));
    // ② AI市場判断
    var vc = el("div", { cls: "btns" }); Object.keys(d.evals).forEach(function (k) { vc.appendChild(el("span", {}, chip(k + " " + d.evals[k] + "件", "n"))); });
    var wc = el("div", { cls: "btns" }); Object.keys(WX).forEach(function (k) { if (d.weathers[k]) wc.appendChild(chip(WX[k][0] + " " + WX[k][1] + " " + d.weathers[k] + "件", "n")); });
    out.push(el("h2", { text: "AI市場判断（固定ルール）" }), el("div", { cls: "card" },
      el("p", { cls: "small mute", text: "固定ルールによる市場評価（投資の推奨ではありません）" }),
      el("h3", { text: "市場評価の件数" }), vc, el("h3", { text: "7日間の天気マーク" }), wc));
    // ③ 市場ダッシュボード
    var envKind = { good: "g", caution: "r", flat: "a", unknown: "n", none: "n" }[d.market_env.kind] || "n";
    out.push(el("h2", { id: "market-dash", text: "市場ダッシュボード" }), el("div", { cls: "kpis" },
      el("div", { cls: "kpi" }, el("div", { cls: "t", text: "集計対象のプール" }), el("div", { cls: "v", text: d.pools + "件" }),
        el("div", { cls: "s" }, D.status.chains.filter(function (c) { return c.pools_ok; }).map(function (c) { return el("span", { cls: "nw" }, chainTag(c.chain), " " + c.pools_ok + " "); }))),
      el("div", { cls: "kpi" }, el("div", { cls: "t", text: "流動性（TVL）の合計" }), el("div", { cls: "v", text: usd(d.tvl_total) }), el("div", { cls: "s", text: d.tvl_pools + "件の合計" })),
      el("div", { cls: "kpi" }, el("div", { cls: "t", text: "24時間取引量の合計" }), el("div", { cls: "v", text: usd(d.vol24_total) }), el("div", { cls: "s", text: d.vol24_pools + "件・オンチェーン実測" })),
      el("div", { cls: "kpi" }, el("div", { cls: "t", text: "確認できたLP手数料（24h）" }), el("div", { cls: "v", text: usd(d.fees24_lp_total) }), el("div", { cls: "s", text: d.fees24_pools + "件・計算値" })),
      el("div", { cls: "kpi", title: wxWords(d.market_env.text) + "／" + d.market_env.basis }, el("div", { cls: "t", text: "市場環境（天気）" }), el("div", { cls: "v" }, chip({ good: "活況", caution: "注意", flat: "平常", unknown: "データ不足", none: "データ不足" }[d.market_env.kind] || "データ不足", envKind)), el("div", { cls: "s", text: d.market_env.kind === "unknown" || d.market_env.kind === "none" ? "データ不足のプールが多いため" : "天気マークの集計" })),
      el("div", { cls: "kpi" }, el("div", { cls: "t", text: "最終更新" }), el("div", { cls: "v", text: jst(D.updated_at || D.generated_at) }), el("div", { cls: "s", text: "データの日付 " + D.data_day }))));
    out.push(auditLine());
    // ④ データの取得状況
    var st = el("table", { cls: "z stack" }, el("thead", {}, el("tr", {}, el("th", { text: "チェーン" }), el("th", { text: "状態" }), el("th", { cls: "n", text: "取得成功" }), el("th", { cls: "n", text: "取得失敗" }), el("th", { text: "最終取得" }))));
    var sb = el("tbody");
    D.status.chains.forEach(function (c) {
      var k = stale() && c.state.kind === "ok" ? "late" : c.state.kind;
      sb.appendChild(el("tr", {}, el("td", { cls: "h" }, chainTag(c.chain)), td("状態", el("span", { title: c.state.text }, chip({ ok: "正常", late: "更新遅延", stop: "停止", none: "未取得" }[k] || c.state.text, { ok: "g", late: "a", stop: "r", none: "n" }[k])), ""),
        td("取得成功", c.pools_ok + "件"), td("取得失敗", c.pools_failed + "件"), td("最終取得", jst(c.last_collected_at), "")));
    });
    st.appendChild(sb);
    out.push(el("h2", { text: "データの取得状況" }), el("div", { cls: "card" }, el("div", { cls: "tw" }, st), null));
    return out;
  }

  function poolTable(list, sortable, state, href) {
    var cols = [["天気", null], ["ペア", null], ["TVL（流動性）", "tvl"], ["24h取引量", "vol24"], ["7日取引量", "vol7"], ["出来高÷TVL", "vt"], ["日次Fee／$1,000（参考）", "per1000_daily"], ["参考APR", "apr_simple"], ["AI市場判断", null], ["取得", null]];
    var thr = el("tr");
    cols.forEach(function (c) {
      var th = el("th", { cls: (c[1] ? "n" : "") + (sortable && c[1] ? " sortable" : ""), text: c[0] });
      if (sortable && c[1]) th.addEventListener("click", function () { state.sort = c[1]; render(); });
      thr.appendChild(th);
    });
    var tb = el("tbody");
    list.forEach(function (p) {
      tb.appendChild(el("tr", { cls: "wxf" }, td("天気", wx(p.trend), "c-wx"), pairCell(p, href ? href(p) : undefined, true),
        td("TVL（流動性）", [el("div", {}, usd(p.tvl.value)), el("div", { cls: "sub" }, labChip(p.tvl.label))]),
        td("24h取引量", hidden(p.vol24) ? labChip(p.vol24.label) : [el("div", {}, usd(p.vol24.value)), el("div", { cls: "sub" }, labChip(p.vol24.label))].concat(p.vol24.hours != null ? [el("div", { cls: "sub small mute", text: "実測 " + p.vol24.hours.toFixed(1) + "時間分 " + usd(p.vol24.measured) }) ] : [])),
        td("7日取引量", p.vol7.value != null ? usd(p.vol7.value) : el("span", { cls: "mute", text: hidden(p.vol7) ? "非掲載" : "データ不足" })),
        td("出来高÷TVL", times(p.vt)),
        td("日次Fee／$1,000（参考）", p.per1000_daily != null ? usd(p.per1000_daily, 2) : "未取得"),
        td("参考APR", p.apr_simple != null ? pct(p.apr_simple * 100, 1) : "未取得"),
        td("AI市場判断", verdictChip(p.ai), "c-ai"), td("取得", jst(p.collected_at).slice(5), "small c-at")));
    });
    if (!list.length) tb.appendChild(el("tr", {}, el("td", { colspan: cols.length, cls: "mute", text: "該当するプールがありません" })));
    return el("div", { cls: "card" }, el("div", { cls: "tw" }, el("table", { cls: "z stack" }, el("thead", {}, thr), tb)),
      calcNote(["日次Fee／$1,000 ＝ 24時間のLP手数料 ÷ TVL × $1,000（LP手数料＝取引量×取引手数料率×LP取り分）。プール全体の平均（参考試算）で、集中流動性のポジションが実際に得る額ではありません。", "参考APR ＝ 日利×365（複利・費用・価格変動を含まない）。", "非掲載 ＝ 第三者集計（GeckoTerminal 等）のため掲載していない値。"]));
  }

  var listState = { q: "", chain: "", fee: "", sort: "tvl" };
  function pairList() {        // search / filter / sort of every recorded pool (was the "ペア比較" page)
    var s = listState, out = [];
    var chains = {}, fees = {};
    D.pools.forEach(function (p) { chains[p.chain] = 1; fees[p.fee_tier_pct] = 1; });
    var q = el("input", { type: "search", placeholder: "ペア名で検索（例：USDC）", value: s.q, "aria-label": "検索" });
    q.addEventListener("input", function () { s.q = q.value; renderList(); });
    function sel(label, key, opts) {
      var e = el("select", { "aria-label": label }, el("option", { value: "", text: label + "：すべて" }));
      opts.forEach(function (o) { e.appendChild(el("option", { value: o[0], text: o[1], selected: String(s[key]) === String(o[0]) ? "selected" : null })); });
      e.addEventListener("change", function () { s[key] = e.value; renderList(); });
      return e;
    }
    var sortSel = el("select", { "aria-label": "並び順" });
    [["tvl", "TVL（流動性）順"], ["vol24", "24h取引量順"], ["per1000_daily", "日次Fee順"], ["vt", "出来高÷TVL順"], ["wx", "天気順"]].forEach(function (o) { sortSel.appendChild(el("option", { value: o[0], text: o[1], selected: s.sort === o[0] ? "selected" : null })); });
    sortSel.addEventListener("change", function () { s.sort = sortSel.value; renderList(); });
    out.push(el("div", { cls: "bar" }, q, sel("チェーン", "chain", Object.keys(chains).map(function (c) { return [c, c]; })),
      sel("取引手数料率", "fee", Object.keys(fees).sort(function (a, b) { return a - b; }).map(function (f) { return [f, f + "%"]; })), sortSel));
    var holder = el("div", { id: "list" });
    out.push(holder);
    setTimeout(renderList, 0);
    return out;
  }
  function val(p, k) { var v = p[k]; return v && typeof v === "object" ? v.value : v; }
  function renderList() {
    var s = listState, h = document.getElementById("list"); if (!h) return;
    var t = s.q.trim().toUpperCase();
    var xs = D.pools.filter(function (p) {
      return (!t || p.pair.toUpperCase().indexOf(t) >= 0) && (!s.chain || p.chain === s.chain) && (!s.fee || String(p.fee_tier_pct) === s.fee);
    });
    var ok = xs.filter(function (p) { return p.quality.kind !== "unknown"; }), gap = xs.filter(function (p) { return p.quality.kind === "unknown"; });
    if (s.sort === "wx") ok.sort(function (a, b) { return Object.keys(WX).indexOf(a.trend.weather) - Object.keys(WX).indexOf(b.trend.weather) || (val(b, "tvl") || 0) - (val(a, "tvl") || 0); });
    else ok.sort(function (a, b) { var x = val(a, s.sort), y = val(b, s.sort); return (y == null ? -Infinity : y) - (x == null ? -Infinity : x); });
    h.textContent = "";
    h.appendChild(el("div", { cls: "small mute", text: "比較できる " + ok.length + "件" + (gap.length ? "・データ不足 " + gap.length + "件" : "") }));
    h.appendChild(poolTable(ok, true, s));
    if (gap.length) {
      var det = el("details", { cls: "card" }, el("summary", { text: "❔ データ不足・未判定のプール（" + gap.length + "件）：比較・順位から除外" }));
      det.appendChild(el("p", { cls: "small mute", text: "取得できない値は推測で埋めていません。" }));
      det.appendChild(poolTable(gap, false));
      h.appendChild(det);
    }
  }
  function render() { route(); }

  function copyBtn(text, label) {
    var m = el("span", { cls: "small mute" });
    var b = el("button", { cls: "btn", type: "button", text: label || "コピー", onclick: function () { copyText(text, m); } });
    return [b, m];
  }
  function copyText(text, msg) {
    function ok() { msg.textContent = "コピーしました"; }
    function old() {
      var t = el("textarea", { style: "position:fixed;left:-9999px;top:0" }); t.value = text; document.body.appendChild(t); t.select();
      var r = false; try { r = document.execCommand("copy"); } catch (e) { r = false; }
      document.body.removeChild(t); msg.textContent = r ? "コピーしました" : "コピーできませんでした。長押しして選択・コピーしてください";
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(ok, old); else old();
  }

  function swapBox(p) {         // 流動性・プライスインパクト・スリッページ・売買手数料・乖離・売却制限・作成と解体のスワップコスト
    var s = swapOf(p), box = el("div", { cls: "card" });
    if (!s) { if (swapChip(p)) box.appendChild(el("p", { cls: "swarn" }, chip("⚠️ スワップ注意", "r"), " " + swapWhy(p).join("／") + "。"));
      box.appendChild(el("p", { cls: "small", text: "スワップコスト未確認（このプールの確認に必要な記録がありません）。" })); return box; }
    function imp(q, d) { return d == null ? "未確認" : (q / d * 100).toFixed(2) + "%"; }
    var c10 = swapCost(p, 10000, 0);
    if (swapChip(p)) box.appendChild(el("p", { cls: "swarn" }, chip("⚠️ スワップ注意", "r"), " " + swapWhy(p).join("／") + "。購入・売却の前に、支払額・受取予定額・プライスインパクト・追加手数料・売却制限を確認し、少額でテストしてください。"));
    box.appendChild(gTable(["確認項目", "結果"], [
      ["流動性", "TVL " + usd(s.tvl) + "（日次調査の記録）"],
      ["プライスインパクト（参考値）", s.d_in == null ? "未確認" : "$1,000 の購入 約 " + imp(1000, s.d_in) + "・$10,000 の購入 約 " + imp(10000, s.d_in) + "／$1,000 の売却 約 " + imp(1000, s.d_out) + "・$10,000 の売却 約 " + imp(10000, s.d_out) + "（現在の価格帯の流動性が続くと仮定）"],
      ["スリッページ", "取引手数料率 " + (s.fee * 100).toFixed(2) + "%＋プライスインパクト。取引の遅延・MEV による追加のスリッページは未確認"],
      ["トークン固有の売買手数料", "未確認（確認にはトークンのコントラクトの調査が必要）"],
      ["市場価格との乖離", s.dev_pct == null ? "未確認（このプール以外から求めたドル価格がない）" : (s.dev_pct >= 0 ? "+" : "") + s.dev_pct.toFixed(2) + "%（別のプールから求めた価格との差）"],
      ["売却制限", "未確認" + (s.swaps ? "（直近7日の保存分：買い " + s.buys + " 件・売り " + s.sells + " 件）" : "")],
      ["1回の取引で動いた価格の最大", s.max_move_pct == null ? "未確認" : s.max_move_pct.toFixed(2) + "%（直近7日の保存分 " + s.swaps + " 件）"],
      ["作成・解体のスワップコスト（$10,000）", c10 == null ? "スワップコスト未確認" : "約 $" + c10.toFixed(2) + "（取引手数料 $" + s.rt10k_fee.toFixed(2) + "＋インパクト $" + s.rt10k_impact.toFixed(2) + "・参考値。トークン固有の手数料は含まない）"]]));
    box.appendChild(el("p", { cls: "small mute", text: "「⚠️ スワップ注意」の表示がなくても、安全性やスワップ時に損失が出ないことを保証するものではありません。未確認の項目は推測せず、収支には含めていません。" }));
    return box;
  }
  function pagePool(id) {
    var p = byId(id);
    if (!p) return [el("h1", { text: "プールが見つかりません" }), el("p", {}, el("a", { href: "#/trends", text: "市場トレンドへ戻る" }))];
    var out = [el("p", { cls: "small" }, el("a", { href: "#/trends", text: "← 市場トレンドへ" })), el("h1", { text: p.pair }), el("p", { cls: "meta" }, chainTag(p.chain, true), " Uniswap v3・取引手数料率 " + p.fee_tier_pct + "%")];
    var kv = el("dl", { cls: "kv" });
    function row(k, v) { kv.appendChild(el("dt", { text: k })); kv.appendChild(el("dd", {}, v)); }
    row("現在価格", p.price.value != null ? [p.price.value.toPrecision(6) + "（" + p.price.unit + "）", " ", labChip(p.price.label)] : "未取得");
    row("24時間の価格変動", [pct(p.price_chg_24h.value, 2, true), " ", labChip(p.price_chg_24h.label)]);
    row("TVL（流動性）", [usd(p.tvl.value), " ", labChip(p.tvl.label)]);
    row("24時間取引量", hidden(p.vol24) ? [labChip(p.vol24.label), el("span", { cls: "small mute", text: " 第三者集計のため" })] : [usd(p.vol24.value), " ", labChip(p.vol24.label)].concat(p.vol24.hours != null ?
      [el("div", { cls: "small mute", text: "集計時刻を変えた日のため、実測は " + p.vol24.hours.toFixed(1) + " 時間分 " + usd(p.vol24.measured) + "。表示の値は24時間あたりに換算した計算値です。" })] : []));
    row("7日間取引量", p.vol7.value != null ? [usd(p.vol7.value), " ", labChip(p.vol7.label)] : [hidden(p.vol7) ? "非掲載 " : "データ不足 ", el("span", { cls: "small mute", text: p.vol7.note || "" })]);
    row("取引手数料率", p.fee_tier_pct + "%");
    row("プール手数料（24h）", hidden(p.vol24) ? "非掲載（第三者集計のため）" : "総額 " + usd(p.fees24_gross) + "・うちLP分 " + usd(p.fees24_lp) + "（計算値）");
    row("出来高÷TVL", times(p.vt));
    row("参考日利（プール平均）", p.yield_daily != null ? pct(p.yield_daily * 100, 3) : "未取得");
    row("参考APR", p.apr_simple != null ? pct(p.apr_simple * 100, 1) + "（日利×365）" : "未取得");
    row("日次Fee／$1,000（参考）", p.per1000_daily != null ? usd(p.per1000_daily, 2) + "（参考試算）" : "未取得");
    row("データ取得元", p.source);
    row("データ取得日時", jst(p.collected_at) + "（ブロック " + (p.block != null ? p.block.toLocaleString("ja-JP") : "未取得") + "）");
    row("データ品質", p.quality.kind === "ok" ? chip("比較可能", "g") : [chip(p.quality.kind === "thin" ? "流動性が薄い" : "データ不足", p.quality.kind === "thin" ? "a" : "n"), " " + p.quality.why.join("／")]);
    out.push(el("div", { cls: "card" }, kv, calcNote(["参考日利・参考APR・日次Fee／$1,000 は、プール全体のLP手数料をTVLで均等に割った平均（参考試算）。集中流動性ではレンジ幅で大きく変わり、Smart Vault 等の利用者が実際に受け取る利回りではありません。"])));
    var ck = el("dl", { cls: "kv" });
    [["プール", p.pool], [p.token0.symbol + "（token0）", p.token0.address], [p.token1.symbol + "（token1）", p.token1.address]].forEach(function (x) {
      ck.appendChild(el("dt", { text: x[0] })); ck.appendChild(el("dd", {}, el("span", { cls: "mono", text: x[1] }), " ", copyBtn(x[1])));
    });
    out.push(el("h2", { text: "公開コントラクト情報" }), el("div", { cls: "card" }, ck, el("p", { cls: "small mute", text: "コントラクトアドレス（個人のウォレットではありません）" })));
    out.push(el("h2", { text: "スワップ（購入・売却）時の確認" }), swapBox(p));
    out.push(el("h2", { text: "AI市場判断（固定ルール）" }), el("div", { cls: "card" }, el("p", {}, verdictChip(p.ai), " ", rwaChip(p), " ", el("span", { cls: "small mute", text: p.ai.rule })),
      p.rwa_hint ? el("p", { cls: "small mute", text: "株式等連動（銘柄名からの推定）：市場データの客観的な評価のみ。トークンは原資産そのものではありません。" }) : null,
      cautionChip(p) ? el("p", { cls: "small" }, cautionChip(p), " " + cautionText(p) + "（発行体・コントラクトの安全性を確認していません）") : null,
      el("p", { cls: "small", text: p.ai.text || "" }), el("p", { cls: "small" }, "天気（7日）：", wx(p.trend), el("span", { cls: "mute", text: "（観測 " + p.trend.observed_days + "日・欠損 " + p.trend.missing_days + "日）" })),
      el("ul", { cls: "tight small" }, p.trend.why.map(function (w) { return el("li", { text: w }); })),
      el("p", { cls: "small mute", text: "天気は過去7日の要約で、将来の予測ではありません。" })));
    var tr = el("div"), span = { v: 7 };
    function drawTrend() {
      tr.textContent = "";
      var h = p.history.slice(-span.v);
      var seg = el("div", { cls: "seg" });
      [[7, "7日"], [30, "30日"], [100000, "全期間"]].forEach(function (o) { seg.appendChild(el("button", { type: "button", cls: span.v === o[0] ? "on" : "", text: o[1], onclick: function () { span.v = o[0]; drawTrend(); } })); });
      var yl = h.map(function (r) { return { day: r.day, y: r.fee != null && r.tvl ? r.fee / r.tvl * 100 : null }; });
      tr.appendChild(el("div", { cls: "bar" }, seg, el("span", { cls: "small mute", text: "保存済み " + p.history.length + "日分" + (span.v > p.history.length && span.v !== 100000 ? "（" + span.v + "日分はまだありません）" : "") })));
      tr.appendChild(el("div", { cls: "grid2" }, chart(h, "tvl", function (v) { return usd(v); }, "流動性（TVL）"), chart(h, "vol", function (v) { return usd(v); }, "24時間取引量"),
        chart(yl, "y", function (v) { return v.toFixed(3) + "%"; }, "参考日利（LP手数料÷TVL）"), chart(h, "price", function (v) { return v.toPrecision(4); }, "価格（" + (p.price.unit || "") + "）")));
    }
    drawTrend();
    out.push(el("h2", { text: "推移" }), el("div", { cls: "card" }, tr));
    out.push(el("h2", { text: "運用シミュレーション（過去7日の再現）" }), simBox(p, true));
    out.push(el("h2", { text: "リスクの説明" }), el("div", { cls: "card" }, riskList()));
    return out;
  }

  function riskList() {
    return el("ul", { cls: "tight small" }, [
      "手数料・利回りは保証されません。過去の値は将来を示しません。",
      "元本割れの可能性があります。価格が動くとLPの評価額は変わります。",
      "インパーマネントロス（IL）：同じ資産を単純に持ち続けた場合（HODL）より評価額が下がることがあります。手数料とは別に表示しています。",
      "レンジアウト：価格が設定したレンジの外に出ると手数料を得られず、片方の資産だけを持つ状態になります。",
      "スマートコントラクトのリスク（不具合・攻撃）があります。",
      "ステーブルコインは $1 から外れる（デペッグ）ことがあります。",
      "RWA（株式などに連動するトークン）は原資産そのものではなく、発行体・仕組み・取引時間などに固有のリスクがあります。",
      "最終的な判断はご自身で行ってください。"].map(function (t) { return el("li", { text: t }); }));
  }

  // ---------------------------------------------------------------- simulation (precomputed by the verified range engine; scaled in the browser)
  var simState = { amount: 10000, rule: "wait", width: 10 };
  function simRows(p, amount, rule, sim) {
    var s = sim || p.sim, caps = s.capitals, rows = s.rows[rule], lo = null, hi = null, i;
    if (!rows) return null;
    for (i = 0; i < caps.length; i++) { if (caps[i] <= amount) lo = caps[i]; if (caps[i] >= amount && hi == null) hi = caps[i]; }
    var method;
    if (caps.indexOf(amount) >= 0) method = "計算済みの金額（$" + amount.toLocaleString() + "）の結果";
    else if (lo == null) method = "$" + caps[0].toLocaleString() + " の結果を金額比で換算（参考試算）";
    else if (hi == null) method = "$" + lo.toLocaleString() + " を超える金額：LP評価額・IL は金額比で換算、手数料は算出不可（持分が大きくなると手数料は金額に比例しないため）";
    else method = "計算済みの $" + lo.toLocaleString() + " と $" + hi.toLocaleString() + " の結果を、1ドルあたりの値で直線補間（参考試算）";
    var A = rows[String(lo == null ? caps[0] : lo)], B = rows[String(hi == null ? (lo == null ? caps[0] : lo) : hi)], pd = periodDays(s.period);
    var la = lo == null ? caps[0] : lo, lb = hi == null ? la : hi;
    var out = WIDTHS.map(function (w, k) {
      var a = A[k], b = B[k];
      function per(key) {
        if (a[key] == null || b[key] == null) return null;
        if (la === lb) return a[key] / la * amount;
        var f = (amount - la) / (lb - la);
        return (a[key] / la + (b[key] / lb - a[key] / la) * f) * amount;
      }
      var fee = hi == null && lo != null && caps.indexOf(amount) < 0 ? null : per("fee");
      var lpv = per("lp_value"), hodl = per("hodl_value"), il = per("il");
      var pnl = fee != null && lpv != null ? lpv + fee - amount : null, net = fee != null && lpv != null && hodl != null ? lpv + fee - hodl : null;
      return { width: w, fee: fee, lp_value: lpv, hodl: hodl, il: il, pnl: pnl, net: net, in_range: a.in_range_pct, exits: a.exits, resets: a.resets,
               daily: fee != null ? fee / amount / pd : null, breakeven: fee != null && fee > 0 && il != null && il < 0 ? -il / (fee / pd) : null };
    });
    return { method: method, rows: out };
  }
  function simBox(p, embedded, S0) {      // S0: the fixed week's sim carried from レンジ幅別収支 (same data shape as p.sim)
    var box = el("div", { cls: "card" }), S = S0 || p.sim;
    if (!S || S.status === "no_data") {
      box.appendChild(el("p", { cls: "small", text: "このプールは算出できません：" + ((S && S.why) || ["保存済みのデータが足りません"]).join("／") }));
      return box;
    }
    var s = simState, res = el("div");
    var amt = el("input", { type: "number", min: "1", step: "100", value: String(s.amount), "aria-label": "仮想運用金額（ドル）", style: "width:9em" });
    var presets = el("div", { cls: "seg" });
    [1000, 5000, 10000].forEach(function (v) { presets.appendChild(el("button", { type: "button", text: "$" + v.toLocaleString(), onclick: function () { s.amount = v; amt.value = String(v); draw(); } })); });
    amt.addEventListener("input", function () { var v = Math.floor(Number(amt.value)); if (isFinite(v) && v >= 1 && v <= 1e9) { s.amount = v; draw(); } });
    var rule = el("div", { cls: "seg" });
    function draw() {
      res.textContent = ""; rule.textContent = "";
      Object.keys(RULES).forEach(function (k) { if (S.rows[k]) rule.appendChild(el("button", { type: "button", cls: s.rule === k ? "on" : "", text: k === "wait" ? "A 待機" : "B 組み直し", onclick: function () { s.rule = k; draw(); } })); });
      var r = S.rows[s.rule] ? s.rule : "wait", sr = simRows(p, s.amount, r, S);
      res.appendChild(el("p", { cls: "small mute", text: "期間 " + (S.period[0] || "?") + " 〜 " + (S.period[1] || "?") + "（" + (periodDays(S.period) === 7 ? "7日間" : (periodDays(S.period) * 24).toFixed(1) + "時間") + "）・価格変動 " + pct(S.price_chg_pct, 1, true) + "・" + RULES[r] + "・" + sr.method }));
      if (S.status === "partial") res.appendChild(el("div", { cls: "warn", text: "手数料・レンジ滞在率は算出不可（" + (S.why || []).join("／") + "）。開始・終了の実測価格から計算できる「待機」の LP評価額と IL だけを表示しています。" }));
      var tb = el("tbody");
      sr.rows.forEach(function (x) {
        tb.appendChild(el("tr", {}, el("td", { cls: "h", text: "±" + x.width + "%" }),
          td("参考手数料（7日）", x.fee == null ? [money(null), S.status === "ok" ? whyEl(s.amount, S.capitals) : whyData()] : money(x.fee, 2)), td("参考日利", x.daily != null ? pct(x.daily * 100, 3) : el("span", { cls: "mute", text: "算出不可" })),
          td("参考APR", x.daily != null ? pct(x.daily * 36500, 1) : el("span", { cls: "mute", text: "算出不可" })),
          td("LP評価額の変化（Fee除く）", money(x.lp_value != null ? x.lp_value - s.amount : null)), td("IL（単純保有比・手数料除く）", money(x.il)),
          td("収益差（手数料込み）", money(x.net)), td("総合損益（Fee込み）", money(x.pnl)),
          td("レンジ内滞在・レンジアウト", x.in_range != null ? x.in_range.toFixed(0) + "%・" + x.exits + "回" + (r === "rerange" ? "・組み直し " + x.resets + "回" : "") : el("span", { cls: "mute", text: "算出不可" })),
          td("損益分岐（ILをFeeで相殺）", x.breakeven != null ? "約" + x.breakeven.toFixed(1) + "日分" : el("span", { cls: "mute", text: x.il != null && x.il >= 0 ? "ILなし" : "算出不可" }))));
      });
      res.appendChild(el("div", { cls: "tw" }, el("table", { cls: "z stack" }, el("thead", {}, el("tr", {}, ["レンジ", "参考手数料（7日）", "参考日利", "参考APR", "LP評価額の変化", "IL", "収益差", "総合損益", "滞在・レンジアウト", "損益分岐"].map(function (h, i) { return el("th", { cls: i ? "n" : "", text: h }); }))), tb)));
      if (feeWhyBox(tb)) res.appendChild(feeWhyBox(tb));
      res.appendChild(calcNote([
        "保存済みの実測 Swap（" + (S.swaps != null ? S.swaps.toLocaleString() + "件" : "—") + "）を時刻順に再現した参考シミュレーションです。自分の資金は価格を動かさない前提で、過去7日の結果は将来の推奨レンジではありません。",
        "確認可能なコスト：ガス代・組み直し時のスワップ費用・スリッページは確認できないため控除していません（費用控除前）。",
        "IL（インパーマネントロス）は、同じ開始時点の構成をそのまま持ち続けた場合（単純保有）と比べた資産の目減りで、手数料を含みません。収益差は単純保有との差（手数料込み）、総合損益は元本との差です。",
        "損益分岐は、IL を7日間の平均の手数料ペースで取り戻すのに必要な日数の計算値です。",
        "Smart Vault 等の報酬控除は含みません。"]));
      res.appendChild(consultBox(p, s.amount, r, undefined, S0));
    }
    box.appendChild(el("div", { cls: "bar" }, el("label", { cls: "small" }, "仮想運用金額 $ ", amt), presets, rule));
    box.appendChild(el("p", { cls: "small mute", text: "入力した金額は端末内だけで計算します（送信・保存なし）。" }));
    box.appendChild(res);
    draw();
    return box;
  }

  // ---------------------------------------------------------------- simulation comparison & rankings (12/05: periods × widths × amounts; the
  // numbers come from the server's replay of the saved swaps = data.simx; the browser only scales by the amount and applies the chosen
  // deduction / cost assumptions). Past replay only: never a forecast, never extended beyond the saved period.
  var SX_W = [6, 8, 10, 15, 20, 0];            // 0 = full range
  var sxState = { amount: 10000, period: 7, rule: "wait", cut: 0.3, gas: "", swap: "", rank: "total", id: null };
  function sxWidth(w) { return w ? "±" + w + "%" : "フルレンジ"; }
  function sxNum(v) { var x = Number(v); return v === "" || v == null || !isFinite(x) || x < 0 ? null : x; }
  // one pool × period × rule at any amount: the 15 items for each width (null = 算出不可)
  function sxCalc(id, period, rule, amount, cut, gasTx, swapPct) {
    var X = D.simx, e = X && X.pools[id] && X.pools[id][String(period)];
    if (!e || e.status !== "ok" || !e.rows[rule]) return { ok: false, why: e ? e.why : ["この期間の記録がありません"] };
    var caps = X.capitals, lo = null, hi = null, i;
    for (i = 0; i < caps.length; i++) { if (caps[i] <= amount) lo = caps[i]; if (caps[i] >= amount && hi == null) hi = caps[i]; }
    var la = lo == null ? caps[0] : lo, lb = hi == null ? la : hi, feeOff = hi == null && caps.indexOf(amount) < 0;
    var A = e.rows[rule][String(la)], B = e.rows[rule][String(lb)];
    function per(k, j) {                     // per-dollar value, linear between the two computed amounts
      var a = A[j][k], b = B[j][k];
      if (a == null || b == null) return null;
      if (la === lb) return a / la * amount;
      var f = (amount - la) / (lb - la);
      return (a / la + (b / lb - a / la) * f) * amount;
    }
    var rows = SX_W.map(function (w, j) {
      var fee = feeOff ? null : per("f", j), lpv = per("v", j), hodl = per("h", j), a = A[j];
      var resets = a.z == null ? null : a.z, ded = fee == null ? null : fee * cut;
      var gas = gasTx == null ? null : gasTx * (2 + 3 * (resets || 0));
      var conf = swapCost(byId(id), amount, resets), extra = swapPct == null ? null : swapPct / 100 * amount * (resets || 0);
      var swc = conf == null && extra == null ? null : (conf || 0) + (extra || 0);
      var fin = fee == null || lpv == null ? null : lpv + fee - ded - (gas || 0) - (swc || 0);
      return { w: w, principal: amount, lp: lpv, fee: fee, il: lpv != null && hodl != null ? lpv - hodl : null, hodl: hodl,
               exits: fee == null ? null : a.x, resets: fee == null ? null : resets, inr: fee == null ? null : a.r, ded: ded, gas: gas, swap: swc,
               fin: fin, pnl: fin == null ? null : fin - amount, rate: fin == null ? null : (fin - amount) / amount * 100,
               vsh: fin == null || hodl == null ? null : fin - hodl, dd: e.dd[rule] ? e.dd[rule][j] : null,
               keep: fin == null ? null : fin / amount * 100, swapConf: conf != null };
    });
    var method = caps.indexOf(amount) >= 0 ? "計算済みの金額（$" + amount.toLocaleString() + "）" : lo == null ? "$" + caps[0].toLocaleString() + " の結果を金額比で換算（参考）" :
      hi == null ? "$" + lo.toLocaleString() + " を超える金額：LP評価額・単純保有は金額比で換算、手数料は算出不可" : "$" + lo.toLocaleString() + " と $" + hi.toLocaleString() + " の結果を1ドルあたりで直線補間（参考）";
    return { ok: true, e: e, rows: rows, method: method };
  }
  // scoring (published below the rankings). Every input is shown; nothing is guessed: a missing input = データ不足.
  var SX_SCORE = [
    ["profit", "実質利益", 25, "期間の実質利益率（控除・仮定の費用を差し引いた後）を1日あたりに直した値：+0.10%/日以上で満点、−0.10%/日以下で0点、その間は直線（0%で12.5点）。比較のための換算で、利益の延長・予測ではありません"],
    ["keep", "元本維持", 20, "最終資産÷元本が100%以上で10点（99%以下は0点・その間は直線）＋最大ドローダウンが1%以下で10点（10%以上は0点・その間は直線）"],
    ["cont", "手数料の継続性", 15, "直近7日のプール全体の日次LP手数料のばらつき（標準偏差÷平均）が0.3以下で満点、1.5以上で0点。記録が5日未満はデータ不足"],
    ["inr", "レンジ内滞在率", 15, "滞在率50%以下で0点、100%で満点（直線）。フルレンジは100%"],
    ["liq", "流動性", 10, "TVLが$5万以下で0点、$100万以上で満点（対数で直線）"],
    ["vol", "取引量", 10, "24時間取引量÷TVLが0.05以下で0点、1.0以上で満点（対数で直線）"],
    ["safe", "安全性", 5, "「⚠ 安全性未確認」でなければ5点、未確認なら0点（有力候補には入れない）"]];
  function lin(x, a, b) { return x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); }
  function contOf(p) {
    var h = (p.history || []).slice(-7).map(function (r) { return r.fee; }).filter(function (x) { return x != null; });
    if (h.length < 5) return { cv: null, n: h.length };
    var m = h.reduce(function (s, x) { return s + x; }, 0) / h.length;
    if (!(m > 0)) return { cv: null, n: h.length, zero: true };
    var v = h.reduce(function (s, x) { return s + (x - m) * (x - m); }, 0) / h.length;
    return { cv: Math.sqrt(v) / m, n: h.length };
  }
  function sxScore(p, r, days) {
    var c = contOf(p), tvl = p.tvl.value, vt = p.vt, s = {}, miss = [];
    s.profit = r.rate == null ? null : 25 * lin(r.rate / days, -0.10, 0.10);
    s.keep = r.keep == null ? null : 10 * lin(r.keep, 99, 100) + (r.dd == null ? 0 : 10 * (1 - lin(r.dd, 1, 10)));
    s.cont = c.cv == null ? null : 15 * (1 - lin(c.cv, 0.3, 1.5));
    s.inr = r.w === 0 ? 15 : r.inr == null ? null : 15 * lin(r.inr, 50, 100);
    s.liq = tvl == null ? null : 10 * lin(Math.log10(Math.max(tvl, 1)), Math.log10(5e4), 6);
    s.vol = vt == null ? null : 10 * lin(Math.log10(Math.max(vt, 1e-9)), Math.log10(0.05), 0);
    s.safe = cautionText(p) ? 0 : 5;
    SX_SCORE.forEach(function (k) { if (s[k[0]] == null) miss.push(k[1]); });
    var total = SX_SCORE.reduce(function (t, k) { return t + (s[k[0]] || 0); }, 0);
    return { total: total, parts: s, miss: miss, cont: c };
  }
  function sxRepro(id, rule, w, st) {          // the same width in the other periods: how many were positive (after deduction / costs)
    var out = { pos: 0, n: 0, list: [] };
    [1, 2, 7, 30].forEach(function (d) {
      var x = sxCalc(id, d, rule, st.amount, st.cut, sxNum(st.gas), sxNum(st.swap));
      if (!x.ok) return;
      var r = x.rows[SX_W.indexOf(w)];
      if (r.pnl == null) return;
      out.n++; if (r.pnl > 0) out.pos++;
      out.list.push(d + "日 " + signUsd(r.pnl, 0));
    });
    return out;
  }
  // every pool with the chosen conditions: its best width for one ranking, with the score / class / reasons
  function sxEntries(st, key) {
    var X = D.simx, out = [];
    if (!X) return out;
    Object.keys(X.pools).forEach(function (id) {
      var p = byId(id); if (!p) return;
      var x = sxCalc(id, st.period, st.rule, st.amount, st.cut, sxNum(st.gas), sxNum(st.swap));
      if (!x.ok) return;
      var days = x.e.days || st.period, best = null;
      x.rows.forEach(function (r) {
        if (r.fin == null) return;
        var sc = sxScore(p, r, days), v;
        v = key === "profit" ? r.pnl : key === "keep" ? r.keep * 1000 - (r.dd || 0) : key === "stable" ? r.inr * 1000 - r.exits * 10 - (r.dd || 0) : key === "fee" ? r.fee - r.ded : sc.total;
        if (!best || v > best.v) best = { v: v, r: r, sc: sc };
      });
      if (!best) { out.push({ p: p, none: true, why: "手数料を算出できない（持分が大きい・Swap 不足など）" }); return; }
      var r = best.r, sc = best.sc, rep = sxRepro(id, st.rule, r.w, st), cls, why = [], note = [];
      if (sc.miss.length) cls = "データ不足";
      else if (r.pnl <= 0 || sc.total < 40) cls = "見送り";
      else if (sc.total >= 70 && !cautionText(p) && !swapChip(p) && p.tvl.value >= 1e5 && (r.w === 0 || r.inr >= 80) && rep.n >= 2 && rep.pos === rep.n) cls = "有力候補";
      else cls = "条件付き候補";
      why.push("実質利益 " + signUsd(r.pnl, 2) + "（" + (r.rate >= 0 ? "+" : "") + r.rate.toFixed(2) + "%）");
      if (r.w !== 0) why.push("滞在率 " + r.inr.toFixed(0) + "%・アウト " + r.exits + "回"); else why.push("フルレンジ（アウトなし）");
      why.push("再現性 " + (rep.n >= 2 ? rep.pos + "／" + rep.n + " 期間でプラス" : "検証不可（1期間のみ）"));
      if (cautionText(p)) note.push("⚠ 安全性未確認");
      if (swapChip(p)) note.push("⚠️ スワップ注意：" + swapWhy(p).join("・"));
      if (!r.swapConf) note.push("スワップコスト未確認（収支に含まれていません）");
      if (sc.miss.length) note.push("データ不足：" + sc.miss.join("・"));
      if (rep.n >= 2 && rep.pos < rep.n) note.push("期間によってマイナス（" + rep.list.join("・") + "）");
      if (rep.n < 2) note.push("1つの期間だけの結果");
      if (r.dd != null && r.dd >= 5) note.push("期間中の最大下落 " + r.dd.toFixed(1) + "%");
      if (p.tvl.value != null && p.tvl.value < 1e5) note.push("TVL が小さい（" + usd(p.tvl.value) + "）");
      if (r.w !== 0 && r.exits >= 3) note.push("レンジアウトが多い");
      if (sxNum(st.gas) == null) note.push("ガス代は未確認");
      out.push({ p: p, r: r, sc: sc, v: best.v, cls: cls, why: why, note: note, rep: rep });
    });
    var ok = out.filter(function (x) { return !x.none; }).sort(function (a, b) { return b.v - a.v; });
    return ok.concat(out.filter(function (x) { return x.none; }));
  }
  var SX_RANK = [["total", "総合評価"], ["profit", "実質利益"], ["keep", "元本維持"], ["stable", "安定性"], ["fee", "手数料収入"]];
  var SX_CLS = { "有力候補": "g", "条件付き候補": "a", "見送り": "r", "データ不足": "n" };
  function sxControls(st, redraw) {
    var amt = el("input", { type: "number", min: "1", step: "100", value: String(st.amount), "aria-label": "元本（ドル）", style: "width:8em" });
    amt.addEventListener("change", function () { var v = Math.floor(Number(amt.value)); if (isFinite(v) && v >= 1 && v <= 1e9) { st.amount = v; redraw(); } });
    function seg(opts, key) {
      var s = el("div", { cls: "seg" });
      opts.forEach(function (o) { s.appendChild(el("button", { type: "button", cls: st[key] === o[0] ? "on" : "", text: o[1], onclick: function () { st[key] = o[0]; if (key === "amount") amt.value = String(o[0]); redraw(); } })); });
      return s;
    }
    var gas = el("input", { type: "number", min: "0", step: "0.01", value: st.gas, placeholder: "未確認", "aria-label": "ガス代（1回あたり・ドル・仮定）", style: "width:6em" });
    var swp = el("input", { type: "number", min: "0", step: "0.01", value: st.swap, placeholder: "未確認", "aria-label": "追加のスリッページ（組み直し1回あたり・元本の%・仮定）", style: "width:6em" });
    gas.addEventListener("change", function () { st.gas = gas.value; redraw(); });
    swp.addEventListener("change", function () { st.swap = swp.value; redraw(); });
    return el("div", { cls: "card sxc" },
      el("div", { cls: "bar" }, el("span", { cls: "small mute", text: "元本" }), seg([[1000, "$1,000"], [10000, "$10,000"]], "amount"), el("label", { cls: "small" }, "任意 $ ", amt)),
      el("div", { cls: "bar" }, el("span", { cls: "small mute", text: "期間" }), seg([[1, "1日"], [2, "2日"], [7, "7日"], [30, "30日"]], "period"),
        el("span", { cls: "small mute", text: "方式" }), seg([["wait", "A 待機"], ["rerange", "B 組み直し"]], "rule")),
      el("div", { cls: "bar" }, el("span", { cls: "small mute", text: "運用手数料の控除" }), seg(CUTS, "cut")),
      el("div", { cls: "bar" }, el("label", { cls: "small" }, "ガス代 $/回（仮定） ", gas), el("label", { cls: "small" }, "追加のスリッページ %/組み直し（仮定） ", swp)));
  }
  function sxRanking(st, redraw) {
    var box = el("div"), tabs = el("div", { cls: "seg sxt" });
    SX_RANK.forEach(function (o) { tabs.appendChild(el("button", { type: "button", cls: st.rank === o[0] ? "on" : "", text: o[1], onclick: function () { st.rank = o[0]; redraw(); } })); });
    box.appendChild(tabs);
    var list = sxEntries(st, st.rank), shown = list.filter(function (x) { return !x.none; });
    if (!D.simx) { box.appendChild(el("p", { cls: "warn", text: "シミュレーションのデータがまだありません（次回の自動更新から表示されます）。" })); return box; }
    if (!shown.length) { box.appendChild(el("p", { cls: "warn", text: "この条件で計算できるプールはありません（" + st.period + "日分の Swap 記録がそろったプールがない：算出不可）。該当なし。" })); return box; }
    var tb = el("tbody");
    shown.slice(0, 10).forEach(function (x, i) {
      var p = x.p, r = x.r;
      tb.appendChild(el("tr", {}, el("td", { cls: "h" }, el("div", { cls: "pair" }, (i + 1) + ". ", el("a", { href: "#/pool/" + p.id, text: p.pair })), poolMeta(p.chain, p.fee_tier_pct),
          cautionChip(p) || swapChip(p) ? el("div", { cls: "sub" }, cautionChip(p), cautionChip(p) && swapChip(p) ? " " : null, swapChip(p)) : null),
        td("レンジ幅", sxWidth(r.w)), td("獲得手数料", money(r.fee, 2)), td("費用控除後の実質利益", money(r.pnl, 2)),
        td("元本維持率", r.keep.toFixed(2) + "%"), td("レンジアウト", r.w === 0 ? "0回" : r.exits + "回"), td("滞在率", (r.w === 0 ? 100 : r.inr).toFixed(0) + "%"),
        td("総合評価", el("span", { cls: "sxs" }, el("b", { text: x.sc.total.toFixed(0) + "点 " }), chip(x.cls, SX_CLS[x.cls])))));
      var why = el("td", { cls: "h sxwhy" }, el("div", { cls: "small" }, el("b", { text: "評価理由：" }), x.why.join("／")),
        el("div", { cls: "small mute" }, el("b", { text: "注意事項：" }), x.note.join("／") || "—"));
      why.setAttribute("colspan", "8");
      tb.appendChild(el("tr", { cls: "sxr" }, why));
    });
    box.appendChild(el("div", { cls: "tw" }, el("table", { cls: "stack sxrank" }, el("thead", {}, el("tr", {}, ["ペア", "レンジ幅", "獲得手数料", "費用控除後の実質利益", "元本維持率", "アウト", "滞在率", "総合評価"].map(function (h, i) { return el("th", { cls: i && i < 7 ? "n" : "", text: h }); }))), tb)));
    var cnt = {}; shown.forEach(function (x) { cnt[x.cls] = (cnt[x.cls] || 0) + 1; });
    box.appendChild(el("p", { cls: "small mute", text: "対象 " + shown.length + "プール（各プールで、このランキングの基準が最も良かったレンジ幅を表示）・" + Object.keys(SX_CLS).map(function (k) { return k + " " + (cnt[k] || 0); }).join("・") +
      (list.length > shown.length ? "・手数料を算出できないプール " + (list.length - shown.length) : "") }));
    return box;
  }
  function sxDetail(p, st) {                   // the 15 items of one pool for every width (same conditions as the ranking)
    var x = sxCalc(p.id, st.period, st.rule, st.amount, st.cut, sxNum(st.gas), sxNum(st.swap)), box = el("div", { cls: "card" });
    if (!x.ok) { box.appendChild(el("p", { cls: "small", text: st.period + "日：算出不可（" + (x.why || []).join("／") + "）" })); return box; }
    var gU = sxNum(st.gas) == null;
    var items = [["① 運用開始時の元本", function (r) { return usd(r.principal, 0); }], ["② 運用終了時のLP資産評価額", function (r) { return usd(r.lp, 2); }],
      ["③ 獲得手数料", function (r) { return r.fee == null ? [money(null), whyEl(st.amount, D.simx && D.simx.capitals)] : money(r.fee, 2); }], ["④ IL（単純保有との差・手数料除く）", function (r) { return money(r.il, 2); }],
      ["⑤ 単純保有した場合の資産評価額", function (r) { return usd(r.hodl, 2); }], ["⑥ レンジアウト回数", function (r) { return r.w === 0 ? "0回" : r.exits == null ? "算出不可" : r.exits + "回" + (st.rule === "rerange" ? "（組み直し " + r.resets + "回）" : ""); }],
      ["⑦ レンジ内滞在率", function (r) { return r.w === 0 ? "100%" : r.inr == null ? "算出不可" : r.inr.toFixed(1) + "%"; }],
      ["⑧ 運用手数料の控除額（" + Math.round(st.cut * 100) + "%）", function (r) { return r.ded == null ? "算出不可" : "−$" + r.ded.toFixed(2); }],
      ["⑨ ガス代", function (r) { return gU ? "未確認" : "−$" + r.gas.toFixed(2); }],
      ["⑩ 交換費用・スリッページ（作成・解体のスワップ）", function (r) { return r.swap == null ? "スワップコスト未確認" : "−$" + r.swap.toFixed(2) + (r.swapConf ? "" : "（入力した仮定のみ）"); }],
      ["⑪ 費用控除後の最終資産額", function (r) { return r.fin == null ? el("span", { cls: "mute", text: "算出不可" }) : el("b", { text: usd(r.fin, 2) }); }],
      ["⑫ 元本からの実質利益・損失", function (r) { return money(r.pnl, 2); }], ["⑬ 実質利益率", function (r) { return r.rate == null ? "算出不可" : (r.rate >= 0 ? "+" : "") + r.rate.toFixed(2) + "%"; }],
      ["⑭ 単純保有との収益差", function (r) { return money(r.vsh, 2); }], ["⑮ 最大ドローダウン", function (r) { return r.dd == null ? "算出不可" : "−" + r.dd.toFixed(2) + "%"; }]];
    var thr = el("tr", {}, el("th", { text: "項目" }));
    x.rows.forEach(function (r) { thr.appendChild(el("th", { cls: "n", text: sxWidth(r.w) })); });
    var tb = el("tbody");
    items.forEach(function (it) { var tr = el("tr", {}, el("td", { cls: "h", text: it[0] })); x.rows.forEach(function (r) { tr.appendChild(td(sxWidth(r.w), it[1](r), "n")); }); tb.appendChild(tr); });
    box.appendChild(el("p", { cls: "small mute", text: "期間 " + x.e.period[0] + " 〜 " + x.e.period[1] + "（" + (x.e.days * 24).toFixed(1) + "時間・Swap " + x.e.swaps.toLocaleString() + "件）・価格変動 " + pct(x.e.price_chg_pct, 2, true) + "・" + RULES[st.rule] + "・" + x.method }));
    box.appendChild(el("div", { cls: "tw" }, el("table", { cls: "z sx15" }, el("thead", {}, thr), tb)));
    if (feeWhyBox(tb)) box.appendChild(feeWhyBox(tb));
    box.appendChild(calcNote([
      "⑪ 最終資産額 ＝ ② LP資産評価額 ＋ ③ 獲得手数料 − ⑧ 控除額 − ⑨ ガス代 − ⑩ 交換費用。④ IL は ② にすでに含まれているため、ここから二重に差し引きません（④ は ② と ⑤ の差を表示しているだけです）。",
      "⑫ ＝ ⑪ − ① 元本、⑬ ＝ ⑫ ÷ ①、⑭ ＝ ⑪ − ⑤ 単純保有の評価額。元本維持率 ＝ ⑪ ÷ ①。",
      "⑧ 控除額 ＝ ③ 獲得手数料 × 控除率。控除は獲得手数料だけに掛けます（利益・元本・IL には掛けません）。",
      "【確認済みの資料記載】資料「スマートボルトの基準」に、リワード（獲得手数料）から30%を差し引き、元本からではないと記載されています（マスター30%）。",
      "【試算条件】エリート40%は、資料に率の記載がないため、このサイトの試算条件として設定した値です（実際のサービスの適用条件を確認したものではありません）。",
      "⑩ 交換費用（確認できた部分）：作成時に元本の半分を交換し、解体時に戻すと仮定し、取引手数料率＋プライスインパクト（参考値）で差し引きます。B 組み直しは組み直しごとに半分の交換を加えます。トークン固有の売買手数料・売却制限・MEV などは未確認で含みません。流動性のデータがないプールは「スワップコスト未確認」です。",
      "⑨ ガス代は保存データでは確認できません（未確認）。仮の値を入れた場合だけ、1回あたり × （作成1＋解除1＋組み直し×3）で差し引きます。入力欄の「追加のスリッページ」は、組み直し1回ごとに元本 × 入力した% を追加で差し引きます（仮定）。",
      "⑮ 最大ドローダウン：期間中の（LP評価額＋それまでの手数料）が、それ以前の最高値から最も下がった割合（元本 $10,000 の計算・控除前・費用前）。",
      "保存済みの実測 Swap を時刻順に再現した参考シミュレーション（過去の実績の再現）で、将来の利益の予測ではありません。取得済みの期間を超える値は算出不可とし、短い期間の結果を延長しません。"]));
    return box;
  }
  function sxSection() {                       // the simulation page's top: rankings + the 15 items of a chosen pool
    var st = sxState, holder = el("div");
    function redraw() {
      holder.textContent = "";
      holder.appendChild(sxControls(st, redraw));
      holder.appendChild(el("div", { cls: "note" }, el("b", { text: "過去の実績の再現です。" }), "保存済みの取引データで選んだ期間を再現した結果で、将来の利益の予測・投資の推奨ではありません。総合評価の点数が高くても、将来の利益や安全性を保証するものではありません。"));
      holder.appendChild(el("h2", { text: "シミュレーション総合ランキング" }));
      holder.appendChild(sxRanking(st, redraw));
      var ids = D.simx ? Object.keys(D.simx.pools).filter(function (id) { return byId(id); }) : [];
      if (ids.length) {
        if (!st.id || ids.indexOf(st.id) < 0) st.id = ids[0];
        var sel = el("select", { "aria-label": "プール" });
        ids.forEach(function (id) { var p = byId(id); sel.appendChild(el("option", { value: id, text: p.pair + "・" + p.chain + "・" + p.fee_tier_pct + "%", selected: id === st.id ? "selected" : null })); });
        sel.addEventListener("change", function () { st.id = sel.value; redraw(); });
        holder.appendChild(el("h2", { text: "ペアとレンジ幅ごとの収支（15項目）" }));
        holder.appendChild(el("div", { cls: "bar" }, el("label", { cls: "small" }, "プール ", sel)));
        holder.appendChild(sxDetail(byId(st.id), st));
      }
      holder.appendChild(calcNote(["総合評価の基準と配点（合計100点）。点数は過去の再現結果と現在の市場データを固定ルールで採点したもので、高得点でも将来の利益や安全性を保証するものではありません："].concat(SX_SCORE.map(function (k) { return k[1] + "（" + k[2] + "点）：" + k[3]; })).concat([
        "評価区分：有力候補＝70点以上・実質利益プラス・安全性未確認でない・スワップ注意でない・TVL $10万以上・レンジ内滞在率80%以上（フルレンジは対象）・同じレンジ幅で計算できた2つ以上の期間がすべてプラス。見送り＝実質利益がゼロ以下または40点未満。データ不足＝配点の材料が1つでも欠ける。それ以外は条件付き候補。",
        "再現性：同じ条件・同じレンジ幅で、1日・2日・7日・30日のうち計算できた期間の実質利益がプラスだった数。過去の最適レンジが将来も最適とは限りません。",
        "実質利益（⑫＝最終資産−元本）と単純保有との収益差（⑭＝最終資産−単純保有の評価額）は別の指標です。ランキングの実質利益は⑫です。",
        "控除・費用の扱いは、上の「計算条件」（⑧〜⑩）と同じです。",
        "データが足りない期間・項目は算出不可またはデータ不足と表示し、推測で補いません（30日分の記録がそろっていなければ30日は算出不可）。",
        "各ランキング：総合評価＝点数、実質利益＝⑫、元本維持＝元本維持率（同じなら最大ドローダウンが小さい順）、安定性＝滞在率（同じならアウト回数・ドローダウンが少ない順）、手数料収入＝控除後の手数料。各プールで、そのランキングの基準が最も良いレンジ幅を選んで並べます。"])));
    }
    redraw();
    return holder;
  }

  // ---------------------------------------------------------------- ChatGPT consultation (public market data + the viewer's own hypothetical conditions only)
  function consultText(p, amount, rule, S0) {
    var S = S0 || p.sim, L = [], sr = S && S.rows && S.rows[rule] ? simRows(p, amount, rule, S) : null;
    function v(x, f) { return x == null ? "未取得" : f(x); }
    L.push("# Uniswap v3 プールの相談（DeFi Market Lab の公開データから作成）");
    L.push("作成：" + new Date().toLocaleString("ja-JP") + "・データの日付 " + D.data_day + "・データ更新 " + jst(D.generated_at) + "（日本時間）");
    L.push("※ 区分：［実測］オンチェーンで取得／［計算値］実測からの計算／［参考試算］前提つきの試算／［未取得］データなし／［非掲載］第三者集計のため公開版では載せていない値。");
    L.push("※ ツールの評価は固定ルールで、生成AIによる分析・投資の推奨ではありません。価格予測は含みません。", "");
    L.push("## プール");
    L.push("- チェーン：" + p.chain + "（chainId " + p.chain_id + "）・Uniswap v3・取引手数料率 " + p.fee_tier_pct + "%");
    L.push("- ペア：" + p.pair + "・プール " + p.pool);
    L.push("- トークン：" + p.token0.symbol + " " + p.token0.address + "／" + p.token1.symbol + " " + p.token1.address);
    L.push("- 現在価格：" + v(p.price.value, function (x) { return x.toPrecision(6) + "（" + p.price.unit + "）"; }) + "［" + p.price.label + "］");
    L.push("- 24h価格変動：" + pct(p.price_chg_24h.value, 2, true) + "［" + p.price_chg_24h.label + "］");
    L.push("- TVL：" + usd(p.tvl.value) + "［" + p.tvl.label + "］・24h取引量：" + usd(p.vol24.value) + "［" + p.vol24.label + "］・7日取引量：" + (p.vol7.value != null ? usd(p.vol7.value) + "［" + p.vol7.label + "］" : "未取得（" + (p.vol7.note || "") + "）"));
    L.push("- 出来高÷TVL：" + times(p.vt) + "・参考日利（プール平均）" + v(p.yield_daily, function (x) { return (x * 100).toFixed(3) + "%"; }) + "・参考APR " + v(p.apr_simple, function (x) { return (x * 100).toFixed(1) + "%"; }) + "・日次Fee／$1,000（参考） " + v(p.per1000_daily, function (x) { return "$" + x.toFixed(2); }) + "［参考試算：プール全体の平均］");
    L.push("- データ取得：" + jst(p.collected_at) + "・取得元 " + p.source, "");
    L.push("## 市場トレンド（過去7日）");
    L.push("- 天気：" + (WX[p.trend.weather] || WX.unknown).join(" ") + "（観測 " + p.trend.observed_days + "日・欠損 " + p.trend.missing_days + "日）");
    p.trend.why.forEach(function (w) { L.push("- " + w); });
    var h = p.history.slice(-7);
    h.forEach(function (r) { L.push("- " + r.day + "：TVL " + usd(r.tvl) + "・取引量 " + usd(r.vol) + (r.vsrc ? "［" + r.vsrc + "］" : "") + "・LP手数料 " + usd(r.fee)); });
    L.push("", "## ツールの市場評価（固定ルール・投資の推奨ではありません）", "- 評価：" + p.ai.eval, "- 根拠：" + (p.ai.text || "なし"));
    if (p.rwa_hint) L.push("- 株式・ETF・商品などに連動するトークン（銘柄名からの推定）。トークンは原資産そのものではありません");
    L.push("");
    L.push("## 仮想運用の条件（私が入力した仮の条件）");
    L.push("- 仮想運用金額：$" + amount.toLocaleString() + "・運用ルール：" + RULES[rule]);
    if (sr) {
      L.push("- " + (S0 ? "選んだ固定週" : "過去7日") + "（" + (S.period[0] || "?") + "〜" + (S.period[1] || "?") + "）の保存済み実測 Swap の再現［参考シミュレーション・費用控除前］。" + sr.method);
      sr.rows.forEach(function (x) {
        L.push("- ±" + x.width + "%：手数料 " + (x.fee != null ? "$" + x.fee.toFixed(2) : "算出不可") + "・IL " + (x.il != null ? signUsd(x.il, 2) : "算出不可") +
          "・収益差 " + (x.net != null ? signUsd(x.net, 2) : "算出不可") + "・総合損益 " + (x.pnl != null ? signUsd(x.pnl, 2) : "算出不可") +
          "・レンジ内 " + (x.in_range != null ? x.in_range.toFixed(0) + "%・レンジアウト " + x.exits + "回" : "算出不可"));
      });
    } else L.push("- レンジ別の再現：算出不可（" + ((S && S.why) || ["保存データ不足"]).join("／") + "）");
    L.push("", "## 未確認事項");
    var un = ["ガス代・組み直し時のスワップ費用・スリッページ（未確認・控除していません）", "将来の価格・手数料（予測していません）", "Smart Vault 等の報酬控除（含みません）"];
    if (p.tvl.value == null) un.push("TVL");
    if (p.vol24.value == null) un.push("24h取引量");
    if (p.vol7.value == null) un.push("7日取引量");
    if (String(p.vol24.label).indexOf("非掲載") === 0) un.push("取引量・手数料（第三者集計のため公開版では非掲載）");
    un.forEach(function (u) { L.push("- " + u); });
    L.push("", "## 相談したいこと",
      "1. 現在の市場環境と、このプールの手数料収益性を評価してください。",
      "2. 同じペアの他の取引手数料率や、他の通貨ペアと比べる際の観点を教えてください。",
      "3. レンジ幅ごとの手数料・インパーマネントロス・レンジアウトリスクのバランスを説明してください。",
      "4. HODL と比べた損益と、損益分岐の考え方を説明してください。",
      "5. 運用を見送る・待機するという選択肢も含めて、判断に足りない情報を指摘してください。",
      "※ 投資判断は私自身が行います。売買の指示ではなく、判断材料の整理をお願いします。");
    return L.join("\n");
  }
  function consultBox(p, amount, rule, head, S0) {  // head: [title, description]; null = no heading. S0: a carried week's sim
    return aiBox(head === undefined ? AI_ASK.plan : head, function () { return consultText(p, amount, rule, S0); });
  }
  // 12/05 21:22 初心者にも分かる表示名と説明（相談文の作成・コピー・ChatGPTを開く の機能は従来のまま）
  var AI_ASK = { plan: ["運用方法をAIに相談", "どうすれば利益を増やし、損失を減らせるのか、AIに相談できます。"],
                 coin: ["気になる銘柄をAIに相談", "どんな通貨なのか、どんなリスクがあるのか、AIに相談できます。"],
                 all: ["① 全プールをまとめて分析", "どのペアが有利なのか、AIに相談する。"],
                 one: ["② 気になるペアを分析", "選んだペアの収益性やリスクをAIに相談する。"] };
  function aiBox(head, makeText) {
    var box = el("div", { cls: "note" }), ta = el("textarea", { readonly: "readonly", "aria-label": "ChatGPT相談文", style: "display:none" }), msg = el("span", { cls: "small" });
    var copy = el("button", { cls: "btn", type: "button", text: "② 相談文をコピー", disabled: "disabled", onclick: function () { copyText(ta.value, msg); } });
    var make = el("button", { cls: "btn pri", type: "button", text: "① ChatGPT相談文を作成", onclick: function () { ta.value = makeText(); ta.style.display = "block"; copy.removeAttribute("disabled"); msg.textContent = "作成しました。内容を確認してからコピーしてください。"; } });
    var open = el("a", { cls: "btn", href: CHATGPT, target: "_blank", rel: "noopener noreferrer", text: "③ ChatGPTを開く" });
    if (head) { box.appendChild(el("b", { text: head[0] })); box.appendChild(el("p", { cls: "small mute", text: head[1] })); }
    box.appendChild(el("div", { cls: "btns" }, make, copy, open, msg));
    box.appendChild(ta);
    return box;
  }

  var simCarry = null;      // 12/05 21:28 レンジ幅別収支の「① シミュレーション」から引き継ぐ条件（ペア・元本・控除率・A/B・選んだ週）
  function carryCard(p, cy) {
    var cut = (CUTS.filter(function (o) { return o[0] === cy.cut; })[0] || [0, "控除なし（0%）"])[1];
    return el("div", { cls: "card carry" },
      el("p", {}, el("b", { text: "レンジ幅別収支から引き継いだ条件" })),
      el("p", { cls: "meta" }, el("b", { text: p.pair + " " }), chainTag(p.chain), " v3・" + p.fee_tier_pct + "%"),
      el("p", { cls: "small" }, (cy.closed ? "確定 " : "集計中 ") + cy.label + "・元本 $" + cy.amount.toLocaleString() + "・" + cut + "・" + (cy.rule === "rerange" ? "B 組み直し" : "A 待機")),
      el("p", { cls: "small mute", text: "下の表は選んだ週の再現です（控除前）。控除率は、このページの総合ランキングと15項目（直近の期間）にも反映しています。" }),
      simBox(p, true, cy.sim));
  }
  function pageSim(pid) {
    var opts = D.pools.filter(function (p) { return p.sim && (p.sim.status === "ok" || p.sim.status === "partial"); })
      .sort(function (a, b) { return (a.sim.status === "ok" ? 0 : 1) - (b.sim.status === "ok" ? 0 : 1) || (b.tvl.value || 0) - (a.tvl.value || 0); });
    var cur = { id: (opts[0] || {}).id }, holder = el("div"), cy = pid && simCarry && simCarry.id === pid && byId(pid) ? simCarry : null;
    if (pid && byId(pid)) {
      if (opts.some(function (p) { return p.id === pid; })) cur.id = pid;
      if (D.simx && D.simx.pools && D.simx.pools[pid]) sxState.id = pid;
      if (cy) { sxState.amount = cy.amount; sxState.rule = cy.rule; sxState.cut = cy.cut; simState.amount = cy.amount; simState.rule = cy.rule; }
    }
    var sel = el("select", { "aria-label": "プール" });
    opts.forEach(function (p) { sel.appendChild(el("option", { value: p.id, text: (p.sim.status === "ok" ? "" : "（手数料は算出不可）") + p.pair + "・" + p.chain + "・取引手数料率 " + p.fee_tier_pct + "%" })); });
    sel.addEventListener("change", function () { cur.id = sel.value; draw(); });
    function draw() { holder.textContent = ""; var p = byId(cur.id); if (p) { holder.appendChild(el("p", { cls: "meta" }, el("b", { text: p.pair + " " }), chainTag(p.chain), " v3・" + p.fee_tier_pct + "%")); holder.appendChild(simBox(p)); } }
    if (cur.id) sel.value = cur.id;
    draw();
    return [el("h1", { text: "運用シミュレーション" }),
      purpose("元本・期間・レンジ幅・控除率を選んで、保存済みの実際の取引で収支を再現し、有力なペアとレンジ幅を比べるページです。"),
      cy ? carryCard(byId(pid), cy) : null,
      sxSection(),
      el("h2", { text: "過去7日の再現（従来の表）" }),
      el("p", { cls: "lead", text: "過去7日の実測 Swap の再現・手数料を算出できるプール " + opts.filter(function (p) { return p.sim.status === "ok"; }).length + "件" }),
      el("div", { cls: "bar" }, el("label", { cls: "small" }, "プール ", sel)), holder].concat(chatPoolCard()).filter(function (x) { return x; });
  }

  function weekMarket(W) {     // 市場トレンドの週間集計：選んだ固定週の、チェーンごとの合計（期間中の記録がそろったプールだけ）
    var box = el("div", { cls: "card" });
    if (!weekReady(W)) return box;
    var rows = (W.chains || []).slice().sort(function (a, b) { var O = [4663, 8453, 1]; return O.indexOf(a.chain_id) - O.indexOf(b.chain_id); });
    if (!W.records || !rows.length) { box.appendChild(el("p", { cls: "small mute", text: W.records ? "期間中の記録がそろったプールがありません。" : "この週の記録はまだありません。" })); return box; }
    var tb = el("tbody");
    rows.forEach(function (r) {
      tb.appendChild(el("tr", {}, el("td", { cls: "h" }, chainTag(r.chain)), td("プール数", String(r.pools)), td("TVL（流動性・期間平均の合計）", usd(r.tvl_avg)),
        td("期間取引量", usd(r.vol)), td("LP手数料", usd(r.fee_lp)), td("期間手数料率", r.fee_rate == null ? "—" : pct(r.fee_rate * 100, 2)),
        td(W.state === "closed" ? "週間APR" : "年率（経過時間）", r.apr == null ? "—" : el("b", { text: pct(r.apr * 100, 1) }))));
    });
    box.appendChild(el("div", { cls: "tw" }, el("table", { cls: "z stack" }, el("thead", {}, el("tr", {}, ["チェーン", "プール数", "TVL（流動性・期間平均の合計）", "期間取引量", "LP手数料", "期間手数料率", W.state === "closed" ? "週間APR" : "年率（経過時間）"].map(function (h, i) { return el("th", { cls: i ? "n" : "", text: h }); }))), tb)));
    box.appendChild(calcNote(["期間中のすべての日の実測（オンチェーンの Swap）があるプールだけの合計です。欠けた日のあるプールは推測で補わず、含めていません。",
      "期間手数料率＝LP手数料の合計 ÷ TVL（期間平均）の合計。年率＝期間手数料率 × 365 ÷ 実際の日数（集計中の週は経過時間）。"]));
    return box;
  }
  function pageTrends() {
    var W = curWeek();
    var out = [el("h1", { text: "市場トレンド" }), purpose("チェーンごとの流動性・取引量・手数料の動きを見るページです。"),
      el("p", { cls: "lead", text: "日次集計の推移（欠損日は線を切り、推測で埋めていません）" }),
      el("h2", { text: "週間集計（固定週）" })], wm = weekMarket(W);
    out = out.concat(weekHead(W), [wm]);
    var byChain = {};
    D.pools.forEach(function (p) { (byChain[p.chain] = byChain[p.chain] || []).push(p); });
    Object.keys(byChain).forEach(function (c) {
      var days = {};
      byChain[c].forEach(function (p) { p.history.forEach(function (r) { var d = days[r.day] = days[r.day] || { day: r.day, tvl: 0, vol: 0, nt: 0, nv: 0 }; if (r.tvl != null) { d.tvl += r.tvl; d.nt++; } if (r.vol != null) { d.vol += r.vol; d.nv++; } }); });
      var rows = Object.keys(days).sort().map(function (k) { var d = days[k]; return { day: k, tvl: d.nt ? d.tvl : null, vol: d.nv ? d.vol : null, nt: d.nt, nv: d.nv }; });
      out.push(el("h2", {}, chainTag(c, true)), el("div", { cls: "card" }, el("div", { cls: "grid2" }, chart(rows, "tvl", function (v) { return usd(v); }, "TVL（流動性）の合計（その日に記録があったプール）"), chart(rows, "vol", function (v) { return usd(v); }, "24時間取引量の合計（その日に記録があったプール）")),
        el("p", { cls: "small mute", text: "集計に入ったプールの数は日によって違います（直近：TVL " + (rows.length ? rows[rows.length - 1].nt : 0) + "件・取引量 " + (rows.length ? rows[rows.length - 1].nv : 0) + "件）。合計の増減には、集計対象の入れ替わりの影響が含まれます。" })));
    });
    out.push(el("h2", { id: "plist", text: "プール一覧（天気・TVL・取引量）" }));
    out.splice(2, 0, el("div", { cls: "btns" }, el("button", { type: "button", cls: "btn", text: "↓ プール一覧（検索・並び替え）へ", onclick: function () { var t = document.getElementById("plist"); if (t) t.scrollIntoView(); } })));
    out.splice(out.indexOf(wm) + 1, 0, el("h2", { text: "日次集計の推移（チェーンごと）" }));
    return out.concat(pairList());
  }


  // ---------------------------------------------------------------- fixed weeks (Wed 06:00 .. next Wed 06:00): confirmed / in progress
  var weekSel = null, weekCache = {};          // weekSel: null = default (latest confirmed), "open" or the end day of a confirmed week
  function weekIdx() { return D.weeks || []; }
  var curTop = "";             // the page being shown (set by route)
  function defWeekKey(page) {  // 12/06 01:30 レンジ幅別収支の初期表示は最新の集計中の週（記録がまだない水曜の集計直後は最新の確定週）。ほかのページは従来どおり最新の確定週
    if (page === "range" && D.weekly && D.weekly.records) return "open";
    return weekIdx().length ? weekIdx()[0].end_day : "open";
  }
  function selWeekKey() {
    var k = weekSel || defWeekKey(curTop);
    if (k !== "open" && !weekIdx().some(function (x) { return x.end_day === k; })) k = "open";
    return k;
  }
  function curWeek() {         // the selected week, or "loading" while a confirmed week's file is fetched (rendered again when it arrives)
    var k = selWeekKey();
    if (k === "open") return D.weekly || null;
    if (weekCache[k]) return weekCache[k];
    if (!weekCache["_" + k]) {
      weekCache["_" + k] = 1;
      var x = weekIdx().filter(function (y) { return y.end_day === k; })[0];
      fetch(x.file + "?v=" + encodeURIComponent(D.generated_at), { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (w) { weekCache[k] = w; render(); }, function () { weekCache[k] = { error: true }; render(); });
    }
    return "loading";
  }
  function md(day) { return day ? fd(String(day)) : "?"; }                                   // 12/05（年が違う日だけ西暦つき）
  function weekLabel(w) { return fd((w.start_day || "?") + "〜" + (w.end_day || "?")); }     // 年をまたぐ週だけ西暦つき
  function hoursText(h) { if (h == null) return "—"; var d = Math.floor(h / 24), r = Math.round(h - d * 24); if (r === 24) { d++; r = 0; } return d + "日" + r + "時間"; }
  function weekBar() {         // 確定済み／集計中 の切り替え（全画面で共通の選択）
    var seg = el("div", { cls: "seg" }), k = selWeekKey(), idx = weekIdx(), o = D.weekly;
    function btn(key, text) { seg.appendChild(el("button", { type: "button", cls: k === key ? "on" : "", text: text, onclick: function () { weekSel = key; render(); } })); }
    idx.slice(0, 2).forEach(function (x) { btn(x.end_day, "確定 " + weekLabel(x)); });
    if (o) btn("open", "集計中 " + weekLabel(o) + (o.records ? "（" + o.records + "日分）" : "（記録待ち）"));
    var out = [seg];
    if (idx.length > 2) {
      var sel = el("select", { "aria-label": "過去の確定週" }, el("option", { value: "", text: "過去の確定週" }));
      idx.slice(2).forEach(function (x) { sel.appendChild(el("option", { value: x.end_day, text: "確定 " + weekLabel(x), selected: k === x.end_day ? "selected" : null })); });
      sel.addEventListener("change", function () { if (sel.value) { weekSel = sel.value; render(); } });
      out.push(sel);
    }
    return el("div", { cls: "bar" }, out);
  }
  function weekPeriod(W) {     // 12/05 20:39 簡潔に：確定済み／集計中・期間・実際の取得日時・一行の説明（詳しい経緯は利用ガイド）
    var per = W.period || [], st = W.state === "closed";
    var box = el("div", { cls: "wk " + (st ? "closed" : "open") },
      el("div", {}, chip(st ? "確定済み" : "集計中", st ? "g" : "a"), el("b", { text: " " + weekLabel(W) + (!st && W.records ? "（" + W.records + "／7日分）" : "") })),
      W.records ? el("div", { cls: "small" }, "実際の取得日時：", el("br"), fd((per[0] || "?") + "〜" + (per[1] || "?")))
        : el("div", { cls: "small", text: "この週の最初の日次集計（" + md(W.start_day) + " の翌日 06:00）の後に表示します。前の週は「確定」から選べます。" }));
    if (st) box.appendChild(el("div", { cls: "small mute", text: "確定：週の最終日に一度だけ計算して保存した値です。" }));
    else if (W.records) box.appendChild(el("div", { cls: "small mute", text: "集計中：その日までの記録による途中経過です。" }));
    return box;
  }
  function weekHead(W) { return [weekBar(), W === "loading" ? el("p", { cls: "small mute", text: "確定済みの週を読み込んでいます…" }) : W && W.error ? el("p", { cls: "warn", text: "確定済みの週のデータを読み込めませんでした。時間をおいて再読み込みしてください。" }) : W ? weekPeriod(W) : null].filter(function (x) { return x; }); }
  function weekReady(W) { return W && W !== "loading" && !W.error; }
  function poolOf(id, m) {     // today's pool entry, or the stored week's own pool info (a pool no longer in the daily list)
    var p = byId(id);
    if (p) return p;
    m = m || {};
    return { id: id, pair: m.pair || "?", chain: m.chain || "?", chain_id: m.chain_id, fee_tier_pct: m.fee_tier_pct, rwa_hint: !!m.rwa_hint, pool: m.pool, trend: null, gone: true };
  }
  function wRows(W) { return weekReady(W) ? W.pools.map(function (w) { return { w: w, p: poolOf(w.id, (W.meta || {})[w.id]), s: (W.sims || {})[w.id] }; }) : []; }
  function weekFixed(W) {      // fixed monitoring pools not in the selected week: kept with the reason (never ranked)
    var inW = {}, ex = {};
    W.pools.forEach(function (x) { inW[x.id] = 1; });
    W.excluded.forEach(function (e) { ex[e.id] = e.why; });
    return (D.fixed || []).filter(function (f) { return !(f.id && inW[f.id]); }).map(function (f) {
      var why = f.id && ex[f.id] ? ex[f.id] : W.state === "closed" ? "この週の最終日の記録がありません（未取得）" : f.why;
      return { id: f.id, name: f.name, chain: f.chain, chain_id: f.chain_id, fee_tier_pct: f.fee_tier_pct, rwa_hint: f.rwa_hint, listed: f.listed, why: why };
    });
  }

  // ---------------------------------------------------------------- weekly rankings / range comparison / forecast (precomputed; scaled in the browser)
  var weekState = { ver: "all", chain: "all", amount: 10000, rule: "wait", metric: "net", cut: 0, sortW: "full", sortK: "" };
  var CUTS = [[0, "控除なし（0%）"], [0.3, "マスター（30%）"], [0.4, "エリート（40%）"]];   // 獲得手数料だけに掛ける控除率（表示だけ）
  function rankTable(cols, rows) {
    var tb = el("tbody");
    rows.forEach(function (r, i) { tb.appendChild(el("tr", {}, [el("td", { cls: "n rk", "data-l": "順位", text: String(i + 1) })].concat(cols.map(function (c) { return c[1](r); })))); });
    if (!rows.length) tb.appendChild(el("tr", {}, el("td", { colspan: cols.length + 1, cls: "mute", text: "該当するプールがありません" })));
    return el("div", { cls: "tw" }, el("table", { cls: "z stack" }, el("thead", {}, el("tr", {}, [el("th", { cls: "n", text: "#" })].concat(cols.map(function (c) { return el("th", { cls: c[2] != null ? c[2] : "n", text: c[0] }); })))), tb));
  }
  function pctOf(x, base, d) { return x == null ? el("span", { cls: "mute", text: "算出不可" }) : el("span", { cls: x > 0.0000005 ? "pos" : x < -0.0000005 ? "neg" : "", text: (x > 0 ? "+" : "") + (x / base * 100).toFixed(d == null ? 2 : d) + "%" }); }
  // 12/06 08:38 手数料が「算出不可」の理由（計算は変えない・推測で補わない）。実測 Swap の再現ができたプールで、手数料だけが算出不可になる原因は
  // ① 自分の持分がアクティブ流動性の10%を超える取引があり、手数料の推定幅が +11.1% を超える（rangepnl._usd_rows の fee_ok）
  // ② 計算済みの最大の元本（$50,000）を超える元本（持分が大きくなり手数料が金額に比例しないため算出しない）の2つだけ
  function feeWhy(amount, caps) {   // 12/06 08:50 短い表示：流動性不足／元本上限超過（詳しい理由は折りたたみ欄と利用ガイド）
    caps = caps || [50000];
    var mx = Math.max.apply(null, caps);
    return amount > mx && caps.indexOf(amount) < 0 ? "元本上限超過" : "流動性不足";
  }
  function whyEl(amount, caps) { return el("div", { cls: "nawhy", text: feeWhy(amount, caps) }); }
  function whyData() { return el("div", { cls: "nawhy", text: "データ不足" }); }
  var FEE_WHY_NOTE = ["流動性不足：その元本を入れた場合の自分の持分が、取引の時点の現在価格付近の流動性（アクティブ流動性）の10%を超える取引があり、手数料の推定に +11.1% を超える幅が出るため、推測で補わずに算出不可としています。データが少ないためではなく、プールの流動性と元本・レンジ幅の関係で決まり、記録が増えても条件が続く限り算出不可のままです。元本を減らすか、レンジ幅を広げると計算できる場合があります（狭いレンジ・大きい元本ほど起きやすい）。",
    "元本上限超過：計算してある元本は最大 $50,000 です。それを超えると持分が大きくなり手数料が金額に比例しないため、手数料は算出しません（LP評価額・IL は金額比で換算）。",
    "データ不足：期間の取引記録（Swap）がそろっていない・開始時点の記録がないなど、計算に必要なデータがありません。記録がそろうと計算に加わります。",
    "どの場合も計算条件はゆるめず、推測した数値で補いません。"];
  function feeWhyBox(node) {  // shown only when a cell above says 算出不可 for the fee
    return node.querySelector(".nawhy") ? el("details", { cls: "calc nawhybox" }, el("summary", { text: "「算出不可」の理由" }),
      el("ul", { cls: "tight small" }, FEE_WHY_NOTE.map(function (t) { return el("li", { text: t }); }))) : null;
  }
  function cellLines(main, sub) { return [el("div", { cls: "cv" }, main)].concat((sub == null ? [] : Array.isArray(sub) ? sub : [sub]).map(function (t) { return el("div", { cls: "sub small mute", text: t }); })); }
  function fmtUsd(x) { return x == null ? "—" : (x < 0 ? "−" : "") + "$" + Math.abs(x).toLocaleString("ja-JP", { maximumFractionDigits: Math.abs(x) < 100 ? 2 : 0 }); }
  function pageWeekly() {
    var W = curWeek(), out = [el("h1", { text: "週間ランキング" }), purpose("水曜〜水曜の1週間で、手数料の利回りと収益差が高かったプールを見るページです。")].concat(weekHead(W));
    if (!weekReady(W)) return W ? out : out.concat([el("div", { cls: "card" }, el("p", { cls: "small", text: "週間の集計はまだありません。" }))]);
    var all = wRows(W);
    var rwa = all.filter(function (x) { return x.p.rwa_hint; });
    var open = W.state !== "closed", dlab = open ? "（経過 " + hoursText(W.hours) + "）" : "";
    out.push(el("p", { cls: "rkhint", text: RK_HINT }), el("p", { cls: "lead", text: "対象 " + all.length + "プール（期間中の Swap がそろったプール）" }));
    var holder = el("div");
    var ver = el("div", { cls: "seg" });
    function draw() {
      holder.textContent = ""; ver.textContent = "";
      [["all", "通常版（全" + all.length + "）"], ["rwa", "RWA版（" + rwa.length + "）"]].forEach(function (o) { ver.appendChild(el("button", { type: "button", cls: weekState.ver === o[0] ? "on" : "", text: o[1], onclick: function () { weekState.ver = o[0]; draw(); } })); });
      var xs = weekState.ver === "rwa" ? rwa : all;
      var A = xs.slice().sort(function (a, b) { return b.w.apr7 - a.w.apr7; }).slice(0, 10);
      holder.appendChild(el("h2", { text: "週間APR TOP10（プール平均）" }));
      holder.appendChild(el("div", { cls: "card" }, rankTable([
        ["ペア", function (x) { return pairCell(x.p, rangeHref(x.p.id, "weekly")); }, ""],
        ["TVL（流動性・期間平均）", function (x) { return td("TVL（流動性・期間平均）", usd(x.w.tvl_avg7)); }],
        ["期間取引量", function (x) { return td("期間取引量", usd(x.w.vol7)); }],
        ["期間手数料率", function (x) { return td("期間手数料率", pct((x.w.fee_rate != null ? x.w.fee_rate : x.w.fee_rate7) * 100, 2)); }],
        [open ? "年率" + dlab : "週間APR", function (x) { return td("週間APR", el("b", { text: pct(x.w.apr7 * 100, 1) })); }]], A),
        calcNote(["週間APR（年率）＝ 期間のLP手数料合計 ÷ 期間平均TVL × 365 ÷ 実際の日数（確定週は通常7日。集計中の週は経過時間）。プール全体の平均で、個々のポジションの利回りではありません。",
          "LP手数料は保存した実測 Swap から計算（計算値）。記録が欠けた日のあるプールは推測で補わず、対象外にしています。"])));
      var B = xs.slice().sort(function (a, b) { return b.w.full.net_vs_hodl - a.w.full.net_vs_hodl; }).slice(0, 10), cap = W.capital;
      holder.appendChild(el("h2", { text: "収益差 TOP10（フルレンジ・$" + cap.toLocaleString() + "）" }));
      holder.appendChild(el("div", { cls: "card" }, rankTable([
        ["ペア", function (x) { return pairCell(x.p, rangeHref(x.p.id, "weekly")); }, ""],
        ["手数料", function (x) { return td("手数料", cellLines(pctOf(x.w.full.fee, cap, 3), fmtUsd(x.w.full.fee))); }],
        ["IL", function (x) { return td("IL", cellLines(pctOf(x.w.full.il, cap, 3), fmtUsd(x.w.full.il))); }],
        ["ペア変動", function (x) { return td("ペア変動", pct(x.w.price_chg_pct, 1, true)); }],
        ["収益差", function (x) { return td("収益差", cellLines(el("b", {}, pctOf(x.w.full.net_vs_hodl, cap, 3)), fmtUsd(x.w.full.net_vs_hodl))); }],
        ["元本比損益", function (x) { return td("元本比損益", cellLines(pctOf(x.w.full.pnl, cap, 2), fmtUsd(x.w.full.pnl))); }]], B),
        calcNote(["フルレンジ（価格 0〜∞）に $" + cap.toLocaleString() + " を置いた場合の、保存済み実測 Swap の再現（参考シミュレーション・費用控除前）。レンジ幅別収支と同じ計算エンジン・同じ週です。" + (open ? "集計中の週は途中経過の金額です。" : ""),
          "収益差 ＝ LP評価額＋手数料 − 単純保有（同じ数量を持ち続けた場合）＝ 手数料 − IL の目減り分。元本比損益 ＝ LP評価額＋手数料 − 元本。別の指標です。", "IL は手数料を含まない HODL との差です。"])));
      if (D.forecast) holder.appendChild(forecastBox(D.forecast));
      if (W.excluded.length) {
        var det = el("details", { cls: "card" }, el("summary", { text: "対象外のプール（" + W.excluded.length + "件）" }));
        var ul = el("ul", { cls: "tight small" });
        W.excluded.forEach(function (e) { var p = poolOf(e.id, (W.meta || {})[e.id]); ul.appendChild(el("li", {}, p.pair + " ", chainTag(p.chain), " " + p.fee_tier_pct + "%：" + e.why)); });
        det.appendChild(ul); holder.appendChild(det);
      }
    }
    out.push(el("div", { cls: "bar" }, ver), holder);
    draw();
    return out;
  }
  // 12/05 23:46 ランキングのペア名 → レンジ幅別収支の該当プール（プール固有ID＝チェーンID:プールアドレスで識別。同名ペアに誤って移動しない）
  var RK_HINT = "気になるペア名を押すと、レンジ幅別の収支・手数料・リスクを詳しく確認できます。";
  function rangeHref(id, from) { return "#/range/" + encodeURIComponent(id) + (from ? "/" + from : ""); }
  function rangeTarget(id, from, W) {
    var p = byId(id), nmx = p ? p.pair + "（" + p.chain.replace(" Chain", "") + "・Uniswap " + (p.protocol || "v3") + "・" + p.fee_tier_pct + "%）" : "指定のプール";
    var note = el("div", { cls: "note rtnote" });
    if (from === "daily") note.appendChild(el("p", { cls: "small", text: "日次手数料ランキング（直近24時間・" + D.data_day + "）から移動しました。この画面は週間集計（" + (W && W.state === "closed" ? "確定 " : "集計中 ") + (W && W.start_day ? weekLabel(W) : "") + "）のレンジ幅別収支で、集計期間が日次ランキングと異なります。" }));
    else if (from === "weekly") note.appendChild(el("p", { cls: "small", text: "週間ランキングから移動しました（同じ集計週 " + (W && W.start_day ? weekLabel(W) : "") + "）。" }));
    function done() { try { history.replaceState(null, "", "#/range"); } catch (e) {} }
    setTimeout(function () {
      if (!W || W === "loading" || W.error) return;                       // shown again when the week's file arrives
      var tr = document.querySelector('table.rc tr[data-pid="' + String(id).replace(/["\\]/g, "") + '"]');
      if (tr) {
        tr.scrollIntoView({ block: "center" }); tr.classList.add("hl");
        setTimeout(function () { tr.classList.remove("hl"); }, 4000);
      } else {
        var ex = (W.excluded || []).filter(function (e) { return e.id === id; })[0];
        note.appendChild(el("p", { cls: "warn", text: nmx + " は、この週のレンジ幅別収支にデータがありません。" + (ex ? "理由：" + ex.why : weekReady(W) ? "理由：この週の週間集計の対象外です（期間中の記録がそろっていないプールは比較に入れていません）。" : "理由：この週の週間集計がまだありません。") }));
        note.scrollIntoView({ block: "center" });
      }
      done();
    }, 60);
    return note;
  }
  function pageRange(target, from) {
    if (target && from === "daily" && weekSel !== "open" && D.weekly) weekSel = "open";      // 日次から：最新の集計期間（集計中の週）
    if (target && from === "weekly" && !weekSel) weekSel = defWeekKey("weekly");             // 週間から：週間ランキングで表示していた週（初期は最新の確定週）
    if (target) { weekState.ver = "all"; weekState.chain = "all"; }                          // the row must not be hidden by a filter
    var W = curWeek(), out = [el("h1", { text: "レンジ幅別収支" }), target ? rangeTarget(target, from, W) : null, el("div", { cls: "rtop" },
      el("div", { cls: "rt-p" }, purpose("レンジ幅ごとに、手数料・IL・アウト回数を入れた収支を比べるページです。")), rangeHelp(), el("div", { cls: "rt-w" }, weekHead(W)))];
    out = out.filter(function (x) { return x; });
    if (!weekReady(W)) return W ? out : out.concat([el("div", { cls: "card" }, el("p", { cls: "small", text: "週間の集計はまだありません。" }))]);
    var all = wRows(W);
    var chains = [], FX = weekFixed(W);   // fixed pools without full data in this week: shown last, never ranked
    all.forEach(function (x) { if (chains.indexOf(x.p.chain) < 0) chains.push(x.p.chain); });
    FX.forEach(function (f) { if (chains.indexOf(f.chain) < 0) chains.push(f.chain); });
    var ORD = ["Robinhood Chain", "Base", "Ethereum"];
    chains.sort(function (a, b) { return (ORD.indexOf(a) + 1 || 9) - (ORD.indexOf(b) + 1 || 9); });
    out.push(el("p", { cls: "lead", text: "対象 " + all.length + "プール（期間中の Swap がそろったプール）" }));
    var holder = el("div"), ver = el("div", { cls: "seg" }), ch = el("div", { cls: "seg" }), cut = el("div", { cls: "seg" });
    if (weekState.chain !== "all" && chains.indexOf(weekState.chain) < 0) weekState.chain = "all";
    function draw() {
      holder.textContent = ""; ver.textContent = ""; ch.textContent = ""; cut.textContent = "";
      CUTS.forEach(function (o) { cut.appendChild(el("button", { type: "button", cls: (weekState.cut || 0) === o[0] ? "on" : "", text: o[1], onclick: function () { weekState.cut = o[0]; draw(); } })); });
      var base = all.filter(function (x) { return weekState.ver !== "rwa" || x.p.rwa_hint; });
      [["all", "通常版（全" + all.length + "）"], ["rwa", "RWA版（" + all.filter(function (x) { return x.p.rwa_hint; }).length + "）"]].forEach(function (o) {
        ver.appendChild(el("button", { type: "button", cls: weekState.ver === o[0] ? "on" : "", text: o[1], onclick: function () { weekState.ver = o[0]; draw(); } })); });
      [["all", "全チェーン"]].concat(chains.map(function (c) { return [c, c.replace(" Chain", "")]; })).forEach(function (o) {
        var n = o[0] === "all" ? base.length : base.filter(function (x) { return x.p.chain === o[0]; }).length;
        ch.appendChild(el("button", { type: "button", cls: weekState.chain === o[0] ? "on" : "", onclick: function () { weekState.chain = o[0]; draw(); } }, o[0] === "all" ? o[1] : chainTag(o[0]), "（" + n + "）")); });
      var xs = base.filter(function (x) { return weekState.chain === "all" || x.p.chain === weekState.chain; });
      var miss = FX.filter(function (f) { return (weekState.ver !== "rwa" || f.rwa_hint) && (weekState.chain === "all" || f.chain === weekState.chain); });
      holder.appendChild(xs.length || miss.length ? rangeCompare(xs, miss, W) : el("div", { cls: "card" }, el("p", { cls: "small mute", text: weekState.ver === "rwa" ? "RWA版に該当するプールはありません（RWA以外のプールは「通常版」に表示しています）。" : "該当するプールはありません。" })));
    }
    out.push(el("div", { cls: "bar" }, cut), el("div", { cls: "bar" }, ver, ch), holder);
    draw();
    return out;
  }
  function periodDays(per) {          // real length of the period in days; 7 unless it differs by more than 30 minutes
    function t(x) { var m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(x || ""); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) : null; }
    var a = t((per || [])[0]), b = t((per || [])[1]);
    if (a == null || b == null || b <= a) return 7;
    var d = (b - a) / 86400000;
    return Math.abs(d - 7) <= 1 / 48 ? 7 : d;
  }
  function feeApr(fee, capital, days) {   // simple annual rate of the period's fee (before IL)
    return fee == null || !capital ? "年率 算出不可" : "年率 " + (fee / capital / (days || 7) * 365 * 100).toFixed(1) + "%";
  }
  function rangeCompare(xs, miss, W) {
    var s = weekState, box = el("div", { cls: "card" }), res = el("div");
    var amt = el("input", { type: "number", min: "1", step: "100", value: String(s.amount), "aria-label": "元本（ドル）", style: "width:8em" });
    amt.addEventListener("input", function () { var v = Math.floor(Number(amt.value)); if (isFinite(v) && v >= 1 && v <= 1e9) { s.amount = v; draw(); } });
    var ctl = el("div", { cls: "seg" }), met = el("div", { cls: "seg" });
    var sw = el("select", { "aria-label": "並び替えの基準レンジ" }), sk = el("select", { "aria-label": "並び順" });
    [["full", "フルレンジ"]].concat(WIDTHS.map(function (w) { return [String(w), "±" + w + "%"]; })).forEach(function (o) { sw.appendChild(el("option", { value: o[0], text: o[1] })); });
    sw.value = String(s.sortW || "full");
    sw.addEventListener("change", function () { s.sortW = sw.value; draw(); });
    sk.addEventListener("change", function () { s.sortK = sk.value; draw(); });
    function draw() {
      res.textContent = ""; ctl.textContent = ""; met.textContent = ""; sk.textContent = "";
      var c = s.cut || 0;
      var keys = [["", "標準の順"], ["apr", "年率が高い順"], ["pnl", "収支が高い順"], ["il", "ILが少ない順"], ["out", "アウトが少ない順"]].concat(s.rule === "rerange" ? [["reset", "組直が少ない順"]] : []);
      if (!keys.some(function (o) { return o[0] === (s.sortK || ""); })) s.sortK = "";
      keys.forEach(function (o) { sk.appendChild(el("option", { value: o[0], text: o[1] })); });
      sk.value = s.sortK || "";
      [["wait", "A 待機"], ["rerange", "B 組み直し"]].forEach(function (o) { ctl.appendChild(el("button", { type: "button", cls: s.rule === o[0] ? "on" : "", text: o[1], onclick: function () { s.rule = o[0]; draw(); } })); });
      [["net", "収益差"], ["pnl", "元本比損益"]].forEach(function (o) { met.appendChild(el("button", { type: "button", cls: s.metric === o[0] ? "on" : "", text: o[1], onclick: function () { s.metric = o[0]; draw(); } })); });
      var thr = el("tr", {}, el("th", { text: "天気" }), el("th", { text: "ペア" }), el("th", { cls: "n", text: "フルレンジ" }));
      WIDTHS.forEach(function (w) { thr.appendChild(el("th", { cls: "n", text: "±" + w + "%" })); });
      var tb = el("tbody"), method = "", items = [];
      xs.forEach(function (x, i) {       // every number below is computed before rounding; the deduction applies to the fee only
        if (!x.s) return;
        var sr = simRows(x.p, s.amount, s.rule, x.s); if (!sr) return; method = sr.method;
        var f = x.w.full, k = s.amount / W.capital;
        var cells = [{ w: "full", fee: f.fee * k * (1 - c), v: (s.metric === "net" ? f.net_vs_hodl : f.pnl) * k - f.fee * k * c, il: f.il * k, out: 0, reset: 0 }];
        sr.rows.forEach(function (r) {
          var v = s.metric === "net" ? r.net : r.pnl;
          cells.push({ w: String(r.width), fee: r.fee == null ? null : r.fee * (1 - c), v: v == null || r.fee == null ? null : v - r.fee * c,
                       il: r.il, out: r.fee == null ? null : r.exits, reset: r.fee == null ? null : r.resets });
        });
        items.push({ x: x, i: i, cells: cells, sr: sr });
      });
      if (s.sortK) {                     // the chosen width decides the order; pools without a value go last
        var key = function (it) {
          var e = it.cells.filter(function (q) { return q.w === String(s.sortW || "full"); })[0] || {};
          var v = s.sortK === "apr" ? e.fee : s.sortK === "pnl" ? e.v : s.sortK === "il" ? e.il : s.sortK === "out" ? e.out : e.reset;
          return v == null || !isFinite(v) ? null : (s.sortK === "out" || s.sortK === "reset" ? -v : v);   // IL is negative: larger = smaller loss
        };
        items.sort(function (a, b) { var ka = key(a), kb = key(b); if (ka == null && kb == null) return a.i - b.i; if (ka == null) return 1; if (kb == null) return -1; return kb - ka || a.i - b.i; });
      }
      items.forEach(function (it) {
        var x = it.x, cf = it.cells[0];
        var pcell = pairCell(x.p, x.p.gone ? false : undefined, true);
        pairMenu(pcell, x.p, (function (it) { return function () { rangeSim(it, W, c); }; })(it), (function (it) { return function () { closeMenus(); rangeAI(it, W, c); }; })(it));
        var tr = el("tr", { cls: "wxf", "data-pid": x.p.id }, td("天気", x.p.trend ? wx(x.p.trend) : "—", "c-wx"), pcell, td("フルレンジ", cellLines(money(cf.v, 0), [feeApr(cf.fee, s.amount, periodDays(x.w.period)), "IL " + fmtUsd(cf.il)])));
        it.cells.slice(1).forEach(function (q) {
          var n = s.rule === "rerange" ? "組直 " + q.reset + "回" : "アウト " + q.out + "回";
          tr.appendChild(td("±" + q.w + "%", q.fee == null ? cellLines(money(q.v, 0), ["年率 算出不可", "IL " + fmtUsd(q.il)]).concat([whyEl(s.amount, x.s && x.s.capitals)])
            : cellLines(money(q.v, 0), [feeApr(q.fee, s.amount, periodDays(x.w.period)), "IL " + fmtUsd(q.il), n])));
        });
        tb.appendChild(tr);
      });
      (miss || []).forEach(function (f) {  // fixed monitoring: kept in the list with the reason (not ranked, not sorted)
        var p = f.id ? byId(f.id) : null;
        if (p && W.state === "closed" && !(f.id in (W.meta || {}))) p = null;
        var pc = p ? pairCell(p, undefined, true) : el("td", { cls: "h" }, el("div", { cls: "pair", text: f.name }), poolMeta(f.chain, f.fee_tier_pct));
        var tr = el("tr", { cls: "wxf", "data-pid": f.id || "" }, td("天気", p ? wx(p.trend) : "—", "c-wx"), pc);
        var c0 = el("td", { cls: "h small" }, el("b", { cls: "mute", text: (p ? "算出不可" : "未取得") + "（固定監視）" }), whyData(),
          el("details", { cls: "nawhyd" }, el("summary", { text: "理由" }), el("div", { cls: "mute", text: f.why })));
        c0.setAttribute("colspan", String(WIDTHS.length + 1));
        tr.appendChild(c0); tb.appendChild(tr);
      });
      res.appendChild(el("div", { cls: "tw" }, el("table", { cls: "z stack rc" }, el("thead", {}, thr), tb)));
      if (feeWhyBox(tb)) res.appendChild(feeWhyBox(tb));
      res.appendChild(calcNote([(s.metric === "net" ? "各セル：収益差" : "各セル：元本比損益") + "（費用控除前）・手数料の控除率 " + Math.round(c * 100) + "%・" + RULES[s.rule] + "・" + (s.rule === "rerange" ? "組直＝組み直し回数" : "アウト＝レンジアウト回数") + "・" + method,
        "保存済みの実測 Swap を時刻順に再現した参考シミュレーション（選んだ固定週の期間・将来の推奨レンジではありません）。全レンジで同じ開始価格・同じ期間・同じ元本です。" + (W.state !== "closed" ? "集計中の週は途中経過です。" : ""),
        "確認可能なコスト：ガス代・組み直し時のスワップ費用・スリッページは保存データで確認できないため控除していません（費用控除前）。回数（レンジアウト・組み直し）は表示しています。",
        "フルレンジ列は $" + W.capital.toLocaleString() + " の結果を金額比で換算しています。天気マークは最新7日の判定です。",
        "年率＝期間の手数料（控除後）÷ 元本 ÷ 日数 × 365（単純年率。日数は実際の期間：確定週は通常 7、集計中の週は経過時間、集計基準の時刻が変わった週は実際の集計時間）。IL控除前の手数料だけの値で、将来の確定利回りではありません。",
        "並び替え：選んだレンジ幅の値（控除後の年率・選択中の収支・IL・回数）で全プールの順番を変えます。算出不可のプールは最後です。フルレンジはレンジアウトしないため回数 0 として扱います。",
        "固定監視のプールで、選んだ週の Swap がそろっていないものは、一覧から外さず表の最後に「算出不可／未取得」と理由を表示します（順位・並び替えの対象外）。",
        "手数料の控除率（0%・30%・40%）：控除後手数料＝獲得手数料×（1−控除率）。収益差・元本比損益・年率に反映し、元本・IL・価格変動損益には掛けません。マスター30%は資料記載（確認済み）、エリート40%は試算条件です。週間ランキングのプール平均APRは控除前です。"]));
    }
    box.appendChild(el("div", { cls: "bar" }, el("label", { cls: "small" }, "元本 $ ", amt), ctl, met));
    box.appendChild(el("div", { cls: "bar" }, el("label", { cls: "small", style: "white-space:nowrap" }, "並び替え ", sw), sk));
    box.appendChild(res);
    draw();
    return box;
  }
  // 12/05 21:25 レンジ幅別収支の各ペアから AI に相談（PC：ペア名にカーソルで「このペアをAIに相談」・スマホ：「AI相談」ボタン）。
  // 相談文は今表示している条件（週・元本・控除・A/B・収益差/元本比損益）と数値をそのまま使う。作成・コピー・ChatGPTを開く は aiBox を再利用
  function rangeHelp() {        // 12/05 23:43 ペア名から使える2つの機能の説明（メニューと同じアイコン・配色）
    function item(key, cls, title, who, ex) {
      return el("div", { cls: "rh-i " + cls }, el("span", { cls: "rh-ic" }, svgIcon(key, "rh3")),
        el("div", {}, el("b", { text: title }), el("div", { cls: "rh-w", text: who }), el("div", { cls: "rh-e", text: ex })));
    }
    return el("aside", { cls: "rt-h rhelp", "aria-label": "ペア名から使える機能" }, el("b", { cls: "rh-t", text: "ペア名を押すと、2つの機能が使えます" }),
      item("sim", "t-sim", "① シミュレーション", "自分で運用条件を変えて収益を比較したい方", "例：$10,000で±6%と±10%ではどちらが利益が出る？"),
      item("ai", "t-ai", "② AIに相談", "収益性やリスク、運用方法についてAIの意見を聞きたい方", "例：このペアはどのレンジ幅で運用するのがいい？"));
  }
  function pairMenu(td, p, onSim, onAI) {   // PC：カーソルを合わせる（クリックでも）・スマホ：タップで 2 つの選択肢
    var a = td.querySelector(".pair a"); if (!a) return;
    var wrap = el("span", { cls: "pmw" }), btn = el("button", { type: "button", cls: "pname", title: "シミュレーション・AIに相談", "aria-haspopup": "true", "aria-expanded": "false", text: p.pair });
    var menu = el("span", { cls: "pmenu" },
      el("button", { type: "button", cls: "pm-sim", onclick: onSim }, "🧮 ① シミュレーション"),
      el("button", { type: "button", cls: "pm-ai", onclick: onAI }, "💬 ② AIに相談"));
    btn.addEventListener("click", function (e) { e.stopPropagation(); var o = !wrap.classList.contains("open"); closeMenus(); if (o) { wrap.classList.add("open"); btn.setAttribute("aria-expanded", "true"); } });
    menu.addEventListener("click", function (e) { e.stopPropagation(); });
    wrap.appendChild(btn); wrap.appendChild(menu); a.parentNode.replaceChild(wrap, a);
  }
  function closeMenus() { document.querySelectorAll(".pmw.open").forEach(function (w) { w.classList.remove("open"); var b = w.querySelector(".pname"); if (b) b.setAttribute("aria-expanded", "false"); }); }
  function rangeSim(it, W, c) {
    var s = weekState;
    simCarry = { id: it.x.p.id, amount: s.amount, rule: s.rule, cut: c, sim: it.x.s, closed: W.state === "closed", label: weekLabel(W) };
    closeMenus(); location.hash = "#/sim/" + encodeURIComponent(it.x.p.id);
  }
  function aiDialog(title, sub, body) {
    var old = document.getElementById("aidlg"); if (old) old.parentNode.removeChild(old);
    var close = function () { var d = document.getElementById("aidlg"); if (d) d.parentNode.removeChild(d); document.removeEventListener("keydown", esc); };
    var esc = function (e) { if (e.key === "Escape") close(); };
    var x = el("button", { type: "button", cls: "aiclose", "aria-label": "閉じる", text: "✕", onclick: close });
    var panel = el("div", { cls: "aipanel", role: "dialog", "aria-modal": "true", "aria-label": title }, el("div", { cls: "aihead" }, el("b", { text: title }), x), sub, body);
    var wrap = el("div", { id: "aidlg", cls: "aidlg", onclick: function (e) { if (e.target === wrap) close(); } }, panel);
    document.body.appendChild(wrap); document.addEventListener("keydown", esc); x.focus();
  }
  function rangeAI(it, W, c) {
    var s = weekState, p = it.x.p, cut = (CUTS.filter(function (o) { return o[0] === c; })[0] || [0, "控除なし（0%）"])[1];
    var sub = el("p", { cls: "small mute" }, el("b", {}, p.pair + " "), chainTag(p.chain), " v3・" + p.fee_tier_pct + "%",
      el("br"), (W.state === "closed" ? "確定 " : "集計中 ") + weekLabel(W) + "・元本 $" + s.amount.toLocaleString() + "・" + cut + "・" + (s.rule === "rerange" ? "B 組み直し" : "A 待機"));
    aiDialog("このペアをAIに相談", sub, aiBox(null, function () { return rangeConsultText(it, W, c, cut); }));
  }
  function rangeConsultText(it, W, c, cut) {
    var s = weekState, x = it.x, p = x.p, L = [], days = periodDays(x.w.period), mlab = s.metric === "net" ? "収益差" : "元本比損益";
    function yr(fee) { return fee == null ? "算出不可" : (fee / s.amount / days * 365 * 100).toFixed(1) + "%"; }
    L.push("# Uniswap v3 ペアの相談（DeFi Market Lab「レンジ幅別収支」の表示から作成）");
    L.push("作成：" + new Date().toLocaleString("ja-JP") + "・データの日付 " + D.data_day + "（日本時間）");
    L.push("※ 数値は画面に表示している値です。「算出不可」「未取得」は推測で補っていません。投資の推奨ではありません。", "");
    L.push("## ペア");
    L.push("- " + p.pair + "・" + p.chain + "・Uniswap v3・取引手数料率 " + p.fee_tier_pct + "%");
    L.push("- トークン：" + p.token0.symbol + " " + p.token0.address + "／" + p.token1.symbol + " " + p.token1.address + "・プール " + p.pool);
    L.push("- 流動性（TVL）" + usd(p.tvl.value) + "・24時間取引量 " + usd(p.vol24.value) + "・7日取引量 " + usd(p.vol7.value) + "（" + D.data_day + " の日次集計）");
    L.push("- 天気（過去7日）：" + (WX[p.trend.weather] || WX.unknown).join(" ") + ((p.trend.why || [])[0] ? "（" + p.trend.why[0] + "）" : ""));
    var sw = swapOf(p), why = swapWhy(p);
    L.push("- 安全性：" + (cautionText(p) ? "⚠ 安全性未確認（" + cautionText(p) + "）" : "注意表示なし（安全の保証ではありません）"));
    L.push("- スワップ：" + (why.length ? "⚠️ スワップ注意（" + why.join("・") + "）" : "注意表示なし（損失がないという保証ではありません）") +
      (sw && sw.rt10k_fee != null ? "・$10,000 の作成・解体の目安 取引手数料 " + usd(sw.rt10k_fee, 2) + "＋プライスインパクト " + usd(sw.rt10k_impact, 2) + "（参考値）" : ""), "");
    L.push("## 表示中の条件");
    L.push("- 週間集計：" + (W.state === "closed" ? "確定済み " : "集計中（途中経過） ") + weekLabel(W) + "・実際の取得日時 " + ((x.w.period || [])[0] || "?") + "〜" + ((x.w.period || [])[1] || "?"));
    L.push("- 運用元本 $" + s.amount.toLocaleString() + "・手数料の控除 " + cut + "（獲得手数料だけに掛ける）・運用ルール " + RULES[s.rule]);
    L.push("- 表示している収支：" + mlab + "（" + (s.metric === "net" ? "単純保有と比べた差・IL を差し引いた後" : "元本と比べた損益") + "）・費用控除前・" + it.sr.method, "");
    L.push("## レンジ幅ごとの結果（" + mlab + "・年率・IL・" + (s.rule === "rerange" ? "組み直し" : "アウト") + "回数）");
    it.cells.forEach(function (q, k) {
      var r = k ? it.sr.rows[k - 1] : null;
      L.push("- " + (q.w === "full" ? "フルレンジ" : "±" + q.w + "%") + "：" + mlab + " " + (q.v == null ? "算出不可" : signUsd(q.v, 2)) + "・年率 " + yr(q.fee) + "・IL " + (q.il == null ? "算出不可" : signUsd(q.il, 2)) +
        (q.w === "full" ? "・アウト 0回（レンジアウトしない）" : "・" + (s.rule === "rerange" ? "組み直し " + (q.reset == null ? "算出不可" : q.reset + "回") : "アウト " + (q.out == null ? "算出不可" : q.out + "回")) +
          (r && r.in_range != null ? "・レンジ内 " + r.in_range.toFixed(0) + "%" : "")));
    });
    L.push("- 年率＝期間の手数料（控除後）÷元本÷日数×365（IL を引く前）。未確認：ガス代・スリッページ・トークン固有の売買手数料・売却制限", "");
    L.push("## 相談したいこと",
      "1. このペアは、どんな通貨の組み合わせですか。初心者にも分かるように説明してください。",
      "2. レンジ幅ごとの結果から、収益と損失（IL・アウト回数）のバランスが良いレンジ幅を、理由とともに教えてください。",
      "3. 流動性・取引量・天気・安全性やスワップの注意から考えられるリスクを教えてください。",
      "4. A 待機と B 組み直しのどちらが向いているか、判断に足りない情報も含めて整理してください。",
      "5. 過去の結果が今後も続くとは限りません。見送る・待つという選択肢も含めて整理してください。",
      "※ 投資判断は私自身が行います。売買の指示ではなく、判断材料の整理をお願いします。");
    return L.join("\n");
  }
  function forecastBox(F) {
    var box = el("div"), apr = function (x) { return x == null ? "—" : pct(x * 36500 / 7, 1); };
    function fil(rows) { return rows.map(function (r) { return { r: r, p: byId(r.id) }; }).filter(function (x) { return x.p && (weekState.ver === "all" || x.p.rwa_hint); }); }
    box.appendChild(el("h2", { text: "週間予測（参考）" }));
    var c = el("div", { cls: "card" });
    if (!F.current || !F.current.items.length) c.appendChild(el("p", { cls: "small", text: "まだ予測を確定していません（毎週水曜 06:00 の日次集計で確定します）。" }));
    else {
      var cur = F.current;
      c.appendChild(el("p", { cls: "small mute", text: "締め日 " + cur.cutoff + "（" + jst(cur.sealed_at) + " に確定" + (cur.late ? "・後から作成（模擬）" : "") + "）・対象週 " + cur.target[0] + " 〜 " + cur.target[1] }));
      c.appendChild(rankTable([
        ["ペア", function (x) { return pairCell(x.p); }, ""],
        ["手数料率 週間APR（本予測／単純）", function (x) { var f = x.r.fee; return td("手数料率", cellLines(el("b", { text: apr(f.model) }), ["単純 " + apr(f.base), apr(f.lo) + "〜" + apr(f.hi)])); }],
        ["収益差（フルレンジ $10,000・本予測／単純）", function (x) { var n = x.r.net; return td("ネット", n ? cellLines(money(n.model, 2), ["単純 " + fmtUsd(n.base), fmtUsd(n.lo) + "〜" + fmtUsd(n.hi), "IL " + fmtUsd(n.il) + "（値動き " + n.move_pct.toFixed(1) + "%）"]) : el("span", { cls: "mute", text: "算出不可" })); }],
        ["根拠", function (x) { return td("根拠", x.r.why.slice(0, 2).join("／"), "small"); }, ""]],
        fil(cur.items).sort(function (a, b) { return b.r.fee.model - a.r.fee.model; })));
    }
    c.appendChild(calcNote([F.rule.fee_base, F.rule.fee_model, F.rule.fee_range, F.rule.net_base, F.rule.net_model, F.rule.net_range, "ルール " + F.rule.version + "（事前に固定・後から変更しない）"]));
    box.appendChild(c);
    box.appendChild(el("h2", { text: "予測の答え合わせ" }));
    var a = el("div", { cls: "card" });
    function line(t, s, fmt) {
      return el("p", { cls: "small" }, el("b", { text: t + "：" }), s.n ? "範囲内 " + s.hits + "／" + s.n + "件・誤差の中央値 本予測 " + fmt(s.mae_model) + "／単純予測 " + (s.mae_base == null ? "—" : fmt(s.mae_base)) + "・本予測の方が近い " + s.model_closer + "件" : "まだありません");
    }
    var fa = function (x) { return (x * 36500 / 7).toFixed(1) + "pt"; }, fu = function (x) { return "$" + x.toFixed(2); };
    a.appendChild(line("手数料率・フォワード", F.forward.fee, fa)); a.appendChild(line("ネット・フォワード", F.forward.net, fu));
    if (F.backtest) { a.appendChild(line("手数料率・模擬（" + F.backtest.cutoffs.length + "回）", F.backtest.fee, fa)); a.appendChild(line("ネット・模擬", F.backtest.net, fu)); }
    F.checks.slice(0, 2).forEach(function (ck) {
      a.appendChild(el("h3", { text: "締め日 " + ck.cutoff + " → " + ck.target[0] + "〜" + ck.target[1] + (ck.late ? "（後から作成・模擬）" : "") }));
      a.appendChild(rankTable([
        ["ペア", function (x) { return pairCell(x.p); }, ""],
        ["手数料率（予測→実績）", function (x) { var f = x.r.fee; return td("手数料率", f ? cellLines(apr(f.model) + " → " + apr(f.actual), [f.hit == null ? "算出不可" : f.hit ? "範囲内" : f.actual > f.hi ? "上振れ" : "下振れ"]) : "—"); }],
        ["収益差（予測→実績）", function (x) { var n = x.r.net; return td("ネット", n && n.actual != null ? cellLines(fmtUsd(n.model) + " → " + fmtUsd(n.actual), [n.hit ? "範囲内" : n.actual > n.hi ? "上振れ" : "下振れ"]) : el("span", { cls: "mute", text: "算出不可" })); }]], fil(ck.rows)));
    });
    a.appendChild(calcNote(["実績は予測と同じ定義・同じ期間（D+1〜D+7）で計算しています。", "模擬は過去データに同じルールを当てはめたもので、締め日までの記録だけを使っています。期間が重なるため件数は独立ではありません。"]));
    box.appendChild(a);
    return box;
  }
  // ---------------------------------------------------------------- shared facts (the same public data for every page / AI staff)
  function weekRows() { return wRows(curWeek()); }
  function nm(p) { return p.pair + " " + p.chain.replace(" Chain", "") + " v3・" + p.fee_tier_pct + "%"; }
  function rangeBest(x) {     // A 待機・$10,000：収益差が最も大きかったレンジ幅（フルレンジを含む）
    if (!x.s) return null;
    var sr = simRows(x.p, 10000, "wait", x.s); if (!sr) return null;
    var best = { w: "フルレンジ", net: x.w.full.net_vs_hodl, fee: x.w.full.fee, il: x.w.full.il, out: 0 };
    sr.rows.forEach(function (r) { if (r.net != null && r.net > best.net) best = { w: "±" + r.width + "%", net: r.net, fee: r.fee, il: r.il, out: r.exits }; });
    return best;
  }
  function chainFlow() {      // 流動性と取引量：同じプールの組で、選んだ固定週の初日と最終日（集計中は最新日）を比べる（入れ替わりの影響を除く）
    var out = [], W = curWeek();
    if (!weekReady(W) || !W.records) return out;
    var dA = W.start_day, dB = W.last_day || W.end_day;
    var byC = {};
    D.pools.forEach(function (p) { (byC[p.chain] = byC[p.chain] || []).push(p); });
    Object.keys(byC).forEach(function (c) {
      var t0 = 0, t1 = 0, v0 = 0, v1 = 0, n = 0, d0 = null, d1 = null;
      byC[c].forEach(function (p) {
        var h = p.history, a = null, b = null;
        h.forEach(function (r) { if (r.day === dA) a = r; if (r.day === dB) b = r; });
        if (!a || !b) return;
        if (a.tvl == null || b.tvl == null || a.vol == null || b.vol == null) return;
        t0 += a.tvl; t1 += b.tvl; v0 += a.vol; v1 += b.vol; n++; d0 = a.day; d1 = b.day;
      });
      if (n) out.push({ chain: c, n: n, d0: d0, d1: d1, tvl: (t1 / t0 - 1) * 100, vol: v0 ? (v1 / v0 - 1) * 100 : null });
    });
    return out;
  }
  function sgn(x, d) { return x == null ? "—" : (x > 0 ? "+" : "") + x.toFixed(d == null ? 1 : d) + "%"; }

  // ---------------------------------------------------------------- ① 日次・週間ランキング（1つのメニューで切り替え）

  // ---------------------------------------------------------------- 気になる銘柄をAIに相談（旧 ChatGPT相談（全プール））：以前の独立メニューにだけあった機能（シミュレーションできないプールも選べる）。
  // 12/05 15:45：独立メニューを廃止し、シミュレーションの下に統合（AI社員会議の相談文は AI社員のご意見にある）
  var chatState = { amount: 10000, rule: "wait" };
  function chatPoolCard() {       // 12/05 21:25 個別ペアの相談は「レンジ幅別収支」の各ペアの「AI相談」へ（重複を整理）。全プールの比較はここに残す
    var s = chatState, holder = el("div");
    var amt = el("input", { type: "number", min: "1", step: "100", value: String(s.amount), "aria-label": "仮想運用金額（ドル）", style: "width:8em" });
    var rule = el("div", { cls: "seg" });
    function draw() {
      holder.textContent = ""; rule.textContent = "";
      [["wait", "A 待機"], ["rerange", "B 組み直し"]].forEach(function (o) { rule.appendChild(el("button", { type: "button", cls: s.rule === o[0] ? "on" : "", text: o[1], onclick: function () { s.rule = o[0]; draw(); } })); });
      holder.appendChild(aiBox(AI_ASK.all, function () { return allPoolsText(s.amount, s.rule); }));
    }
    amt.addEventListener("input", function () { var v = Math.floor(Number(amt.value)); if (isFinite(v) && v >= 1 && v <= 1e9) { s.amount = v; draw(); } });
    draw();
    return [el("h2", { id: "sim-chat", text: AI_ASK.coin[0] }),
      el("div", { cls: "card" }, el("p", { cls: "small mute", text: AI_ASK.coin[1] }),
        el("div", { cls: "bar" }, el("label", { cls: "small" }, "仮想運用金額 $ ", amt), rule), holder,
        el("p", { cls: "small" }, AI_ASK.one[0] + "：", el("a", { href: "#/range", text: "レンジ幅別収支" }), " のペア名から「② AIに相談」を選ぶと、" + AI_ASK.one[1].replace("AIに相談する。", "AIに相談できます。")))];
  }
  // ① 全プールをまとめて分析：公開データの最新の値だけで、比較に必要な項目を1プール1行に整理する（数値は推測で補わない）
  function allPoolsText(amount, rule) {
    var L = [], A = [], B = {}, nB = 0;
    function flags(p) { var f = []; if (swapWhy(p).length) f.push("⚠️スワップ注意" + (swapManual(p) ? "（" + swapManual(p) + "）" : "")); if (cautionChip(p)) f.push("⚠安全性未確認"); return f.length ? "｜" + f.join("・") : ""; }
    function base(p) { return nm(p) + "｜TVL " + usd(p.tvl.value) + "｜24h取引量 " + usd(p.vol24.value) + "｜日次Fee/$1,000 " + (p.per1000_daily != null ? "$" + p.per1000_daily.toFixed(2) : "未取得") + "｜天気 " + (WX[p.trend.weather] || WX.unknown)[1] + flags(p); }
    function m(x) { return x == null ? "算出不可" : signUsd(x, 2); }
    D.pools.forEach(function (p) {
      var sr = p.sim && p.sim.status === "ok" && p.sim.rows && p.sim.rows[rule] ? simRows(p, amount, rule) : null;
      var ok = sr && sr.rows.filter(function (x) { return x.net != null; });
      if (ok && ok.length) {
        var best = ok.slice().sort(function (a, b) { return b.net - a.net; })[0], pd = periodDays(p.sim.period);
        A.push({ net: best.net, line: "- " + base(p) + "\n  最良 ±" + best.width + "%：収益差 " + m(best.net) + "・年率 " + (best.fee != null ? (best.fee / amount / pd * 365 * 100).toFixed(1) + "%" : "算出不可") +
          "・IL " + m(best.il) + "・レンジ内 " + (best.in_range != null ? best.in_range.toFixed(0) + "%" : "算出不可") + "・アウト " + (best.exits != null ? best.exits + "回" : "算出不可") +
          "\n  幅別の収益差：" + sr.rows.map(function (x) { return "±" + x.width + "% " + (x.net == null ? "算出不可" : signUsd(x.net, 2)); }).join("／") });
      } else {
        var why = (p.sim && p.sim.why && p.sim.why[0]) || (p.sim && p.sim.status === "ok" ? "選んだ金額・ルールでは算出不可" : "保存データ不足");
        (B[why] = B[why] || []).push(p); nB++;
      }
    });
    A.sort(function (a, b) { return b.net - a.net; });
    L.push("# Uniswap v3 全プールの比較相談（DeFi Market Lab の公開データから作成）");
    L.push("作成：" + new Date().toLocaleString("ja-JP") + "・データの日付 " + D.data_day + "（日本時間・毎朝06:00の日次集計）");
    L.push("※ 数値は公開データの値だけです。「未取得」「算出不可」は推測で補っていません。ツールの評価は固定ルールで、投資の推奨ではありません。", "");
    L.push("## 前提");
    L.push("- 仮想運用金額 $" + amount.toLocaleString() + "・運用ルール：" + RULES[rule]);
    L.push("- レンジ別の数値：各プールの過去7日（保存済みの実測 Swap）の再現［参考シミュレーション・費用と報酬控除の前］");
    L.push("- 収益差＝LP評価額＋手数料−そのまま持っていた場合の評価額（IL を差し引いた後）。年率＝手数料÷金額÷日数×365（IL を引く前）");
    L.push("- 日次Fee/$1,000＝直近24時間のLP手数料÷TVL×$1,000（プール全体の平均・参考）");
    L.push("- 未確認：ガス代・交換時のスリッページ・トークン固有の売買手数料・売却制限（含めていません）", "");
    L.push("## A. レンジ別の再現ができたプール（" + A.length + "件・最良レンジの収益差が大きい順）");
    A.forEach(function (x) { L.push(x.line); });
    L.push("", "## B. 分析対象外・データ不足のプール（" + nB + "件・理由ごと。比較から外し、数値は推測しないでください）");
    Object.keys(B).sort(function (a, b) { return B[b].length - B[a].length; }).forEach(function (why) {
      L.push("- 理由：" + why + "（" + B[why].length + "件）");
      B[why].sort(function (a, b) { return (b.tvl.value || 0) - (a.tvl.value || 0); }).forEach(function (p) { L.push("  - " + base(p)); });
    });
    L.push("", "## 相談したいこと",
      "1. 収益差・年率・IL・流動性（TVL）・取引量・レンジアウトを総合して、有力なペアとレンジ幅を3〜5件挙げ、理由を説明してください。",
      "2. 年率が高くても収益差がマイナスのペア、TVL や取引量が小さいペアなど、注意すべき点を指摘してください。",
      "3. 「⚠️スワップ注意」「⚠安全性未確認」のペアは、注意点を明示してください。",
      "4. B のプールは比較に入れず、判断に足りない情報を指摘してください。",
      "5. 過去7日の結果が今後も続くとは限りません。見送る・待つという選択肢も含めて整理してください。",
      "※ 投資判断は私自身が行います。売買の指示ではなく、判断材料の整理をお願いします。");
    return L.join("\n");
  }

  // ---------------------------------------------------------------- ⑥ AI社員のご意見（固定ルールの評価／生成AIの意見は ChatGPT で）
  var STAFF = [   // existing characters (character sheet 2026-11-13); RWA・セキュリティ have no character yet (not created)
    // [key, 社員名, 担当分野, 絵文字（キャラクター）, ひとこと（何に注目しているか）]。3列×3段の並び順（本人指定 2026-12-04）。
    // 以前の人物イラスト（staff/*.png）は削除せずサイトに残している（表示には使わない）。
    ["market", "市場調査社員", "情報収集・探索", "🧑‍💻", "市場全体の流動性と取引量に注目しています"],
    ["revenue", "収益分析社員", "利益・年率", "👨‍💼", "利益・年率・収益差に注目しています"],
    ["risk", "リスク管理社員", "IL・価格変動", "👮", "IL・価格変動・レンジアウトに注目しています"],
    ["rwa", "RWA専門社員", "株式・ETF・商品", "👩‍💼", "株式・ETF・商品トークンの動きに注目しています"],
    ["sec", "セキュリティ社員", "安全性・監査", "👨‍🔧", "安全性未確認やトークンの注意点に注目しています"],
    ["ops", "経理分析社員", "実質利益・費用", "🧑‍💼", "控除後の実質利益と手取りに注目しています"],
    ["devil", "反対役社員", "慎重・反対意見", "🕵️", "見落としやリスクの大きい点に注目しています"],
    ["range", "戦略企画社員", "運用戦略・提案", "👩‍💻", "有利なレンジ幅や運用戦略に注目しています"],
    ["boss", "AI統括部長", "総合判断", "👔", "全体を見て総合判断に注目しています"]];
  function weekName() { var W = curWeek(); return weekReady(W) ? (W.state === "closed" ? "確定週 " : "集計中の週 ") + weekLabel(W) : "週"; }
  function staffFacts() {
    var swf = D.pools.filter(function (p) { return swapChip(p); }), swn = D.pools.filter(function (p) { var s = swapOf(p); return !s || s.d_in == null; });
    var f = {}, wk = weekRows(), dsh = D.dashboard, WN = weekName(), CW = curWeek();
    var byNet = wk.slice().sort(function (a, b) { return b.w.full.net_vs_hodl - a.w.full.net_vs_hodl; });
    var byApr = wk.slice().sort(function (a, b) { return b.w.apr7 - a.w.apr7; });
    var daily = D.pools.filter(function (p) { return p.ai.kind === "calm" && p.per1000_daily != null; }).sort(function (a, b) { return b.per1000_daily - a.per1000_daily; });
    var env = { good: "活況", caution: "注意", flat: "平常", unknown: "データ不足", none: "データ不足" }[dsh.market_env.kind] || "データ不足";   // same names as the home screen
    var wx = dsh.weathers || {}, pos = wk.filter(function (x) { return x.w.full.net_vs_hodl > 0; }).length;
    f.market = ["今日の市場：集計 " + dsh.pools + "プール・TVL（流動性）合計 " + usd(dsh.tvl_total) + "・24時間取引量 " + usd(dsh.vol24_total) + "（" + D.data_day + "）",
      "市場環境（天気の集計）：" + env + "（☀️ " + (wx.sun || 0) + "・🌤️ " + (wx.cloud || 0) + "・🌧️ " + (wx.rain || 0) + "・⛈️ " + (wx.storm || 0) + "）"].concat(
      chainFlow().map(function (c) { return c.chain + "：同じ " + c.n + "プールで " + c.d0.slice(5) + "→" + c.d1.slice(5) + " の TVL " + sgn(c.tvl) + "・取引量 " + sgn(c.vol); }));
    f.revenue = ["注目プール（日次Fee／$1,000・評価「基準内」）：" + (daily.slice(0, 3).map(function (p) { return nm(p) + " $" + p.per1000_daily.toFixed(2); }).join("、") || "なし"),
      WN + "の収益差 上位（フルレンジ・$10,000）：" + (byNet.slice(0, 3).map(function (x) { return nm(x.p) + " " + fmtUsd(x.w.full.net_vs_hodl); }).join("、") || "なし"),
      "収益差がプラスだったプール：" + pos + "／" + wk.length + "（週間分析の対象）"];
    var rb = byNet.slice(0, 5).map(function (x) { return { x: x, b: rangeBest(x) }; }).filter(function (o) { return o.b; });
    var narrow = wk.map(rangeBest).filter(function (b) { return b && b.w !== "フルレンジ"; }).length;
    f.range = rb.map(function (o) { return nm(o.x.p) + "：収益差が最も大きかったのは " + o.b.w + "（" + fmtUsd(o.b.net) + "・アウト " + o.b.out + "回）"; })
      .concat(["フルレンジより狭いレンジの方が収益差が大きかったプール：" + narrow + "／" + wk.length + "（A 待機・$10,000・" + WN + "。将来のレンジの推奨ではありません）"]);
    var neg = byNet.filter(function (x) { return x.w.full.net_vs_hodl < 0; });
    var ilMax = wk.slice().sort(function (a, b) { return a.w.full.il - b.w.full.il; })[0];
    var gaps = D.pools.filter(function (p) { return p.quality.kind === "unknown"; }).length;
    f.risk = ["⛈️ 警戒 " + (wx.storm || 0) + "件・🌧️ 注意 " + (wx.rain || 0) + "件（過去7日の傾向）",
      ilMax ? "IL（単純保有と比較した資産の目減り）が最も大きかったのは " + nm(ilMax.p) + " " + fmtUsd(ilMax.w.full.il) + "（ペア変動 " + sgn(ilMax.w.price_chg_pct) + "）" : "IL：週間分析の対象なし",
      "収益差がマイナスだったプール：" + neg.length + "件" + (neg.length ? "（例：" + neg.slice(-2).map(function (x) { return nm(x.p) + " " + fmtUsd(x.w.full.net_vs_hodl); }).join("、") + "）" : ""),
      "データ不足で比較から外したプール：" + gaps + "件",
      "⚠️ スワップ注意 " + swf.length + "件・スワップコスト未確認 " + swn.length + "件：購入・売却時の交換で、手数料収入を上回る損失が出る場合があります（未確認の費用は収支に含まれていません）。"];
    var rwa = wk.filter(function (x) { return x.p.rwa_hint; }).sort(function (a, b) { return b.w.full.net_vs_hodl - a.w.full.net_vs_hodl; });
    var fx = (D.fixed || []).filter(function (x) { return x.chain_id === 4663; }), inWk = {};
    wk.forEach(function (x) { inWk[x.w.id] = 1; });
    f.rwa = ["週間分析に入っている RWA：" + rwa.length + "プール" + (rwa.length ? "・収益差の上位 " + rwa.slice(0, 2).map(function (x) { return nm(x.p) + " " + fmtUsd(x.w.full.net_vs_hodl); }).join("、") : ""),
      "主要RWAの固定監視：" + fx.length + "プール（" + WN + "の週間分析 " + fx.filter(function (x) { return x.id && inWk[x.id]; }).length + "・それ以外は算出不可／未取得 " + fx.filter(function (x) { return !(x.id && inWk[x.id]); }).length + "）",
      "トークンは原資産そのものではなく、発行体・仕組み・取引時間に固有のリスクがあります。"];
    var caut = D.pools.filter(function (p) { return cautionChip(p); });
    f.sec = ["「⚠ 安全性未確認」のプール：" + (caut.map(nm).join("、") || "なし"),
      "「⚠️ スワップ注意」のプール（" + swf.length + "件）：" + (swf.map(function (p) { return nm(p) + (swapManual(p) ? "（" + swapManual(p) + "）" : ""); }).join("、") || "なし") + "。理由は各プールの詳細ページに表示しています。トークン固有の売買手数料・売却制限はどのプールも未確認です。",
      "コントラクトアドレスは各プールの詳細ページで確認できます。似た名前の別トークンに注意してください。",
      "このサイトはウォレット接続・秘密鍵・パスワードを求めません。求めるサイトやメッセージには応じないでください。"];
    var top = byNet[0];
    f.ops = top ? ["例：" + nm(top.p) + "・フルレンジ・$10,000（" + WN + "）",
      "収益差：控除なし " + fmtUsd(top.w.full.net_vs_hodl) + " → マスター（30%）" + fmtUsd(top.w.full.net_vs_hodl - top.w.full.fee * 0.3) + " → エリート（40%）" + fmtUsd(top.w.full.net_vs_hodl - top.w.full.fee * 0.4),
      "ガス代・組み直し時の交換費用・スリッページはこの計算に含まれていません（実際の手取りはさらに減ります）。"] : ["週間分析の対象がありません"];
    var hiApr = byApr.slice(0, 10).filter(function (x) { return x.w.full.net_vs_hodl < 0; });
    f.devil = [(byApr[0] ? "週間APR 1位の " + nm(byApr[0].p) + "（" + pct(byApr[0].w.apr7 * 100, 1) + "）も、1週間" + (weekReady(CW) && CW.state !== "closed" ? "の途中まで" : "だけ") + "の結果です。前週と同じ状況が続く保証はありません。" : "週間分析の対象がありません"),
      "週間APR 上位10のうち、収益差がマイナスだったもの：" + hiApr.length + "件" + (hiApr.length ? "（" + hiApr.map(function (x) { return nm(x.p); }).join("、") + "）" : "") + "。手数料が多くても IL で負けることがあります。",
      "年率や手数料が高くても、購入・売却時のスワップ損失で収支がマイナスになることがあります（⚠️ スワップ注意 " + swf.length + "件）。表示がないプールも安全とは限りません。",
      "どのプールも条件に合わなければ「今週は見送る」も選択肢です。"];
    var up = (wx.sun || 0), down = (wx.rain || 0) + (wx.storm || 0);
    // 12/05 21:31 AI統括部長：注目ペア・レンジ幅・収益性・リスクを短く（固定ルール。条件に合うペアがなければ「該当なし」）
    var cand = wk.map(function (x) { return { x: x, b: rangeBest(x) }; }).filter(function (o) { return o.b && o.b.net > 0 && !swapChip(o.x.p) && !cautionChip(o.x.p) && (o.x.p.tvl.value || 0) >= 100000; })
      .sort(function (a, b) { return b.b.net - a.b.net; }).slice(0, 2);
    f.boss = ["📌 注目ペア：" + (cand.length ? cand.map(function (o) { return nm(o.x.p) + "・" + o.b.w + "（収益差 " + fmtUsd(o.b.net) + "・" + feeApr(o.b.fee, 10000, periodDays(o.x.w.period)) + "・IL " + fmtUsd(o.b.il) + "・アウト " + o.b.out + "回）"; }).join("、")
        : "該当なし（" + (wk.length ? "条件に合うペアがありません" : "週間分析のデータ不足") + "）"),
      "💰 収益性：" + (wk.length ? WN + "の週間分析 " + wk.length + "プールのうち、収益差プラス " + pos + "・マイナス " + neg.length + "（$10,000・A 待機・控除前）" : "週間分析のデータ不足"),
      "⚠️ リスク：天気 ⛈️ 警戒 " + (wx.storm || 0) + "・🌧️ 注意 " + (wx.rain || 0) + "、⚠️ スワップ注意 " + swf.length + "件。注目ペアからは、スワップ注意・安全性未確認・TVL $10万未満を外しています",
      "🌤️ 市場環境：" + env + "（過去7日の傾向で、予測ではありません）。過去の結果が今後も続くとは限りません"];
    return f;
  }
  function purpose(t) { return el("p", { cls: "purpose", text: t }); }      // 何を見るページか（ひとこと）
  function staffRoster() {     // 3列×3段のカード：上にキャラクター（絵文字）、中央に社員名（太字）、下に「何に注目しているか」をひとこと（グレー）
    return el("div", { cls: "roster" }, STAFF.map(function (st) {
      return el("a", { cls: "rcard", href: "#/ai", title: st[1] + "の分析へ", onclick: function (e) { e.preventDefault(); var t = document.getElementById("st-" + st[0]); if (t) t.scrollIntoView({ behavior: "smooth", block: "start" }); } },
        el("div", { cls: "emo", "aria-hidden": "true", text: st[3] }), el("b", { text: st[1] }), el("div", { cls: "fld", text: st[4] }));
    }));
  }
  function pageAI() {           // 12/05 21:31 表示順：① AI社員チームに相談 ② AI統括部長の総合意見 ③ AI社員9人 ④ 各社員の詳しい分析
    var W = curWeek(), f = staffFacts(), out = [el("h1", { text: "AI社員のご意見" })];
    function lines(st) { return (f[st[0]] || []).filter(function (t) { return t; }); }
    out.push(el("h2", { text: "AI社員チームに相談" }), el("div", { cls: "card" },
      el("p", { cls: "small", text: "どのペアが良いのか、どのように運用すれば良いのか、9人のAI社員の視点から分析します。" }), meetingBox(),
      el("p", { cls: "small mute", text: "ChatGPT（生成AI）による分析です。相談文をコピーしてご自分の ChatGPT に貼り付けてください。結果はこのサイトに掲載されません。" })));
    out = out.concat(weekHead(W));
    var boss = STAFF.filter(function (st) { return st[0] === "boss"; })[0];
    if (boss) out.push(el("h2", { text: "AI統括部長の総合意見" }), el("div", { cls: "card staffc boss", id: "st-boss" },
      el("div", { cls: "sh" }, el("div", { cls: "emo sm", "aria-hidden": "true", text: boss[3] }), el("div", {}, el("b", { text: boss[1] }), el("div", { cls: "small mute", text: "固定ルールによる総合評価（生成AIの文章ではありません）" }))),
      el("ul", { cls: "tight small" }, lines(boss).map(function (t) { return el("li", {}, chainRich(t)); }))));
    out.push(el("h2", { text: "AI社員9人のキャラクターと注目ポイント" }), staffRoster());
    out.push(el("h2", { text: "各社員の詳しい分析" }),
      el("p", { cls: "small mute", text: "固定ルールによる評価です（生成AIの文章ではありません）。日次 " + D.data_day + "・週間は上で選んだ固定週の数値です。" }));
    var grid = el("div", { cls: "staffs" });
    STAFF.forEach(function (st) {
      if (st[0] === "boss") return;                                 // shown above as 総合意見
      var ls = lines(st), head = ls.slice(0, 1), rest = ls.slice(1);
      grid.appendChild(el("div", { cls: "card staffc", id: "st-" + st[0] },
        el("div", { cls: "sh" }, el("div", { cls: "emo sm", "aria-hidden": "true", text: st[3] }), el("div", {}, el("b", { text: st[1] }), el("div", { cls: "small mute", text: st[4] }))),
        el("ul", { cls: "tight small" }, head.map(function (t) { return el("li", {}, chainRich(t)); })),
        rest.length ? el("details", { cls: "more" }, el("summary", { text: "くわしく見る（" + rest.length + "件）" }),
          el("ul", { cls: "tight small" }, rest.map(function (t) { return el("li", {}, chainRich(t)); }))) : null));
    });
    out.push(grid);
    return out;
  }
  function sxFlow(p) {         // TVL・取引量の変化（直近7日の記録の最初と最後）
    var h = (p.history || []).slice(-7).filter(function (r) { return r.tvl != null && r.vol != null; });
    if (h.length < 2) return "流動性・取引量の変化：データ不足";
    var a = h[0], b = h[h.length - 1];
    return "流動性（TVL）" + a.day.slice(5) + "→" + b.day.slice(5) + " " + sgn((b.tvl / a.tvl - 1) * 100) + "・取引量 " + (a.vol ? sgn((b.vol / a.vol - 1) * 100) : "—");
  }
  function sxMeetingLines() {  // the site's own simulation ranking, for the ChatGPT meeting (fixed conditions, shown in the text)
    var L = [], X = D.simx;
    L.push("## シミュレーション総合評価（サイト内の計算・過去の実績の再現・将来の予測ではありません）");
    if (!X) { L.push("- シミュレーションのデータなし（データ不足）"); return L; }
    var per = [7, 2, 1].filter(function (d) { return sxEntries({ amount: 10000, period: d, rule: "wait", cut: 0.3, gas: "", swap: "" }, "total").some(function (x) { return !x.none; }); })[0];
    if (!per) { L.push("- 計算できるプールなし（各期間の Swap 記録がそろったプールがない）：該当なし"); return L; }
    var st = { amount: 10000, period: per, rule: "wait", cut: 0.3, gas: "", swap: "" };
    L.push("- 条件：元本 $10,000・期間 " + per + "日（取得済みの最長でそろった期間）・A 待機・マスター30%控除（エリート40%も併記）・ガス代と交換費用は未確認（控除なし）");
    var top = sxEntries(st, "total").filter(function (x) { return !x.none; }).slice(0, 5);
    top.forEach(function (x, i) {
      var p = x.p, r = x.r, c = x.sc.cont;
      var r40 = sxCalc(p.id, per, "wait", 10000, 0.4, null, null).rows[SX_W.indexOf(r.w)];
      L.push("### 総合 " + (i + 1) + " 位：" + p.pair + "（" + p.chain + "・Uniswap v3・手数料率 " + p.fee_tier_pct + "%）" + x.sc.total.toFixed(0) + "点・" + x.cls);
      L.push("- レンジ幅：" + sxWidth(r.w) + "（この期間で総合点が最も高かった幅）");
      L.push("- 手数料：" + "$" + r.fee.toFixed(2) + "・継続性 " + (c.cv == null ? "データ不足（記録 " + c.n + "日）" : "日次のばらつき " + c.cv.toFixed(2) + "（" + c.n + "日）"));
      L.push("- " + sxFlow(p));
      L.push("- IL " + signUsd(r.il, 2) + "・期間の価格変動 " + pct(sxCalc(p.id, per, "wait", 10000, 0, null, null).e.price_chg_pct, 2, true) + "・最大ドローダウン " + (r.dd == null ? "—" : r.dd.toFixed(2) + "%"));
      L.push("- レンジアウト " + (r.w === 0 ? 0 : r.exits) + "回・レンジ内滞在率 " + (r.w === 0 ? 100 : r.inr).toFixed(0) + "%");
      L.push("- 費用控除後の実質利益：マスター30% " + signUsd(r.pnl, 2) + "・エリート40% " + signUsd(r40.pnl, 2) + "（元本維持率 " + r.keep.toFixed(2) + "%）");
      L.push("- 安全性：" + (cautionText(p) || "固定ルール上の注意なし（安全の保証ではありません）"));
      var sw = swapOf(p), sc10 = swapCost(p, 10000, 0);
      L.push("- スワップ：" + (swapChip(p) ? "⚠️ スワップ注意（" + swapWhy(p).join("・") + "）" : "注意表示なし（保証ではありません）") + "・作成と解体のスワップコスト（$10,000・参考値）" + (sc10 == null ? "未確認" : "約 $" + sc10.toFixed(2)) + "・トークン固有の売買手数料と売却制限は未確認");
      L.push("- 評価理由：" + x.why.join("／") + (x.note.length ? "・注意：" + x.note.join("／") : ""));
    });
    function bestOf(d, key) { var e = sxEntries({ amount: 10000, period: d, rule: "wait", cut: 0.3, gas: "", swap: "" }, key).filter(function (x) { return !x.none; })[0]; return e ? nm(e.p) + "・" + sxWidth(e.r.w) + "・" + e.cls + "・実質利益 " + signUsd(e.r.pnl, 2) : null; }
    L.push("### 運用期間別の候補（サイトの計算・各期間の総合点1位）");
    L.push("- 短期（1〜2日）：" + (bestOf(1, "total") || bestOf(2, "total") || "該当なし（記録不足）"));
    L.push("- 週間（7日）：" + (bestOf(7, "total") || "該当なし（7日分の記録がそろったプールなし）"));
    L.push("- 中長期（30日）：" + (bestOf(30, "total") || "該当なし（30日分の記録がそろったプールなし）"));
    L.push("- 元本維持重視（" + per + "日・元本維持ランキング1位）：" + (bestOf(per, "keep") || "該当なし"));
    L.push("- 評価基準：" + SX_SCORE.map(function (k) { return k[1] + " " + k[2] + "点"; }).join("・") + "（合計100点）。区分：有力候補／条件付き候補／見送り／データ不足", "");
    return L;
  }
  function meetingText() {
    var f = staffFacts(), L = [];
    L.push("# DeFi Market Lab・AI社員会議（Uniswap v3 の公開データから作成）");
    L.push("作成：" + new Date().toLocaleString("ja-JP") + "・データの日付 " + D.data_day + "・データ更新 " + jst(D.generated_at) + "（日本時間）");
    var MW = curWeek();
    if (weekReady(MW)) L.push("週間の数値：" + (MW.state === "closed" ? "確定済み" : "集計中（途中経過）") + "の固定週 " + weekLabel(MW) + "（実際の取得日時 " + ((MW.period || [])[0] || "?") + " 〜 " + ((MW.period || [])[1] || "?") + "）");   // 水曜の集計直後（記録待ち）は期間なし
    L.push("※ 以下の数値は固定ルールでの集計です。収益差＝手数料−IL の目減り分（単純保有との差・費用控除前）。IL＝インパーマネントロス（単純保有と比較した資産の目減り）。", "");
    STAFF.forEach(function (st) { L.push("## " + st[1] + "（" + st[2] + "：" + st[4] + "）"); (f[st[0]] || []).forEach(function (t) { L.push("- " + t); }); L.push(""); });
    L = L.concat(sxMeetingLines());
    L.push("## 目的",
      "APR や手数料の高さだけではなく、手数料を継続的に得られ、レンジアウトが少なく、すべての費用を差し引いても元本と利益が残る可能性が高いプールを見つけることが目的です。", "");
    L.push("## お願い",
      "あなたは上の9人の AI社員です。同じデータを使い、それぞれの担当として短く意見を述べたうえで、次の項目に答えてください。",
      "1. 総合評価の上位5ペア（各ペアのチェーン・バージョン・手数料率）",
      "2. 収益性と安定性を考えた推奨レンジ幅（ペアごと）",
      "3. 手数料収入の継続性",
      "4. 流動性と取引量の変化",
      "5. IL と元本の価格変動",
      "6. レンジアウト回数とレンジ内滞在率",
      "7. マスター（30%）・エリート（40%）の費用控除後の実質利益",
      "8. トークンの安全性と購入・売却時のスワップ損失の可能性（未確認の費用は未確認として扱う）",
      "9. 反対役社員によるリスク評価（ほかの全員の結論に必ず反対の視点を出す）",
      "10. 短期・週間・中長期・元本維持重視の運用候補",
      "11. AI統括部長による総合評価第1位と選定理由（具体的なペアとレンジ幅を結論として示す）",
      "12. 今日の市場状況と、次週に確認すべき点（予測ではなく確認事項として）",
      "- 各社員の意見だけで終わらず、最後に AI統括部長が具体的な候補（ペア・チェーン・手数料率）とレンジ幅を結論として示してください。",
      "- データが不足している場合は無理に順位を付けないでください。条件を満たす候補がなければ「該当なし」と答えてください。",
      "- 上のシミュレーションは過去の実績の再現です。将来の利益の予測として扱わないでください。総合評価の点数は将来の利益や安全性の保証ではありません。ガス代・交換費用・スリッページは未確認です。",
      "- 控除は獲得手数料だけに掛けています。マスター30%は資料記載（リワードから30%）、エリート40%はこのサイトの試算条件（資料に記載なし）です。",
      "- データにある事実と、あなたの意見・推測をはっきり分けてください。",
      "- 売買の指示・利益の保証はしないでください。最終判断は私が行います。");
    return L.join("\n");
  }
  function meetingBox() {
    var box = el("div", { cls: "note" }), ta = el("textarea", { readonly: "readonly", "aria-label": "AI社員会議の相談文", style: "display:none" }), msg = el("span", { cls: "small" });
    var copy = el("button", { cls: "btn", type: "button", text: "② 相談文をコピー", disabled: "disabled", onclick: function () { copyText(ta.value, msg); } });
    var make = el("button", { cls: "btn pri", type: "button", text: "① AI社員会議の相談文を作成", onclick: function () { ta.value = meetingText(); ta.style.display = "block"; copy.removeAttribute("disabled"); msg.textContent = "作成しました。内容を確認してからコピーしてください。"; } });
    var open = el("a", { cls: "btn", href: CHATGPT, target: "_blank", rel: "noopener noreferrer", text: "③ ChatGPTを開く" });
    box.appendChild(el("div", { cls: "btns" }, make, copy, open, msg));
    box.appendChild(ta);
    return box;
  }

  // ---------------------------------------------------------------- ⑦ guide (all explanations live here, not on the analysis screens)
  function gTable(head, rows) {
    var tb = el("tbody");
    rows.forEach(function (r) { tb.appendChild(el("tr", {}, r.map(function (c, i) { return i ? el("td", { "data-l": head[i], cls: "gt" }, typeof c === "string" ? chainRich(c) : c) : el("td", { cls: "h" }, typeof c === "string" ? chainRich(c) : c); }))); });
    return el("div", { cls: "tw" }, el("table", { cls: "z stack" }, el("thead", {}, el("tr", {}, head.map(function (h) { return el("th", { text: h }); }))), tb));
  }
  function gList(xs) { return el("ul", { cls: "tight small" }, xs.map(function (t) { return el("li", {}, chainRich(t)); })); }
  function gSec(id, icon, title, link, kids) {
    var h = el("h2", { id: "g-" + id }, icon + " " + title);
    if (link) h.appendChild(el("a", { cls: "small gl", href: link, text: "画面を開く →" }));
    return [h, el("div", { cls: "card" }, kids)];
  }
  function gEx(label, lines) { return el("div", { cls: "note" }, el("b", { text: label }), gList(lines)); }
  function liveExample() {      // the real numbers of today's data (never a made-up example)
    var wk = weekRows(), x = wk.filter(function (y) { return y.p.chain_id === 1 && /SDLR/.test(y.p.pair); })[0];
    if (!x) x = wk.slice().sort(function (a, b) { return b.w.full.net_vs_hodl - a.w.full.net_vs_hodl; })[0];
    if (!x) return null;
    var sr = x.s ? simRows(x.p, 10000, "wait", x.s) : null, r = sr && sr.rows.filter(function (q) { return q.width === 10; })[0];
    var days = periodDays(x.w.period);
    return { x: x, r: r, days: days, f: x.w.full };
  }
  function rangeDiagram() {     // 図解：価格がレンジの外に出ると「アウト」
    var NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 320 150"); svg.setAttribute("class", "diag"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "レンジとアウトの図");
    function add(tag, a, t) { var e = document.createElementNS(NS, tag); for (var k in a) e.setAttribute(k, a[k]); if (t != null) e.textContent = t; svg.appendChild(e); return e; }
    add("rect", { x: 10, y: 45, width: 300, height: 60, "class": "band" });
    add("text", { x: 14, y: 40, "class": "ax" }, "レンジの上限（例 +10%）"); add("text", { x: 14, y: 120, "class": "ax" }, "レンジの下限（例 −10%）");
    add("polyline", { points: "10,80 50,70 90,88 130,60 170,30 200,25 230,55 270,85 310,75", "class": "ln" });
    add("text", { x: 168, y: 18, "class": "ax out" }, "アウト（手数料が入らない）");
    add("text", { x: 60, y: 140, "class": "ax" }, "レンジの中にある間だけ手数料が入る");
    return svg;
  }
  function flowDiagram(steps) {
    var box = el("div", { cls: "flow" });
    steps.forEach(function (t, i) { if (i) box.appendChild(el("span", { cls: "arr", text: "→" })); box.appendChild(el("span", { cls: "fs", text: t })); });
    return box;
  }
  function pageGuide() {
    var toc = el("div", { cls: "btns" });
    [["start", "🧭 はじめに"], ["rank", "🏆 日次・週間ランキング"], ["range", "📐 レンジ幅別収支"], ["trends", "📈 市場トレンド"],
     ["sim", "🧮 シミュレーション・AIに相談"], ["ai", "🧑‍💼 AI社員のご意見"], ["swap", "⚠️ スワップ時の損失"], ["flow", "🗺️ 使い方の例"], ["notice", "⚠️ 注意事項"]].forEach(function (o) {
      toc.appendChild(el("button", { type: "button", cls: "btn", text: o[1], onclick: function () { var t = document.getElementById("g-" + o[0]); if (t) t.scrollIntoView(); } }));
    });
    var out = [el("h1", { text: "各項目の説明・注意事項" }), purpose("各画面の見方・用語・注意事項をまとめたページです。"), el("p", { cls: "lead", text: "画面ごとの見方と使い方です。数値はすべて過去のデータで、将来の利益を示すものではありません。" }), el("div", { cls: "card" }, toc)];
    var ex = liveExample();
    out = out.concat(gSec("start", "🧭", "はじめに：よく出てくる言葉", null, [
      gTable(["言葉", "意味"], [
        ["TVL（流動性）", "プールに預けられている資産の合計額。大きいほど取引が安定しやすい。"],
        ["取引手数料率", "取引ごとにかかる手数料の率（0.01%・0.05%・0.3%・1% など）。流動性を提供した人（LP）が受け取る。"],
        ["レンジ（±3%〜±20%）", "流動性を置く価格の範囲。狭いほど手数料は多く入りやすいが、外れやすい。フルレンジは価格 0〜∞。"],
        ["レンジアウト（アウト）", "価格がレンジの外に出た状態。その間は手数料が入らず、片方の資産だけを持つ。"],
        ["IL", "インパーマネントロス（単純保有と比較した資産の目減り）。手数料は含まない。"],
        ["収益差", "手数料から IL の目減り分を差し引いた、単純保有との収益差（＝ LP評価額＋手数料 − 単純保有の評価額）。プラスなら「LPにした方が得だった」。"],
        ["元本比損益", "LP評価額＋手数料 − 元本。「最初の金額から増えたか」を見る指標。収益差とは別。"],
        ["年率", "期間の手数料 ÷ 元本 ÷ 日数 × 365（単純年率）。IL を引く前の手数料だけの値。"],
        ["控除・費用", "レンジ幅別収支では手数料だけに控除率（0%・30%・40%）を掛けられる。ガス代・組み直しの交換費用・スリッページはどの画面でも差し引いていない（費用控除前）。"]]),
      el("h3", { text: "図解：レンジとアウト" }), rangeDiagram(),
      el("h3", { text: "数値の区分" }),
      gTable(["表示", "意味"], [
        ["実測", "ブロックチェーンから直接取得した値。"], ["計算値", "実測から計算した値。集計時間が24時間でない日（集計時刻を変えた日）の「24時間あたり」の値もここに入る。"], ["参考試算", "前提を置いた試算（プール平均など）。"],
        ["未取得", "データがない。推測では埋めない。"], ["算出不可", "データが足りず計算できない。横に短い理由を表示：「流動性不足」＝元本に対して価格付近の流動性が薄い（元本を減らすかレンジ幅を広げると計算できる場合がある）・「データ不足」＝取引記録などがそろっていない・「元本上限超過」＝$50,000 を超える元本は手数料を計算しない。"], ["非掲載", "第三者集計の値のため、公開版では載せていない。"]])]));
    out = out.concat(gSec("rank", "🏆", "週間ランキング・日次手数料ランキング", "#/weekly", [
      el("p", { cls: "small", text: "上のメニューの「週間ランキング」「日次手数料ランキング」で、それぞれの画面を開きます。" }),
      gTable(["", "日次ランキング", "週間ランキング"], [
        ["目的", "直近24時間に手数料が多かったプールを見る", "水曜 06:00〜翌週水曜 06:00 の固定週で、収益性が高かったペアを探す"],
        ["期間", "直近24時間（毎朝 06:00 の日次集計）", "確定済みの週／集計中の週（途中経過）をボタンで切り替え"],
        ["並び順", "日次Fee／$1,000（評価「基準内」のプール）", "週間APR TOP10・収益差 TOP10（フルレンジ・$10,000）"],
        ["切り替え", "—", "通常版（全プール）／RWA版（株式等連動のみ）"],
        ["そのほか", "AI市場判断の件数・市場ダッシュボード・データの取得状況", "対象外のプールと理由・週間予測（公開時のみ）"]]),
      gList(["日次Fee／$1,000 ＝ 24時間のLP手数料 ÷ TVL（流動性）× $1,000。プール全体の平均で、実際のポジションの利回りではありません。",
        "週間APR はプール全体の平均の利回り（控除前）。収益差 TOP10 は IL を差し引いた後の比較です。",
        "週間の集計は、毎日ずらす直近7日ではなく、水曜 06:00 区切りの固定週です（例：11/25〜12/02、12/02〜12/09）。確定済みの週は週の最終日の集計の後に一度だけ計算して保存し、その後の自動更新では変わりません。",
        "集計中の週は、その日までの記録だけで計算した途中経過です。年率は実際の経過時間で計算します。",
        "実際の取得日時：週の両端の日次集計を実際に記録した日時です。日次集計の時刻は 12/04 まで 08:42 頃、12/05 から 06:00 です。06:00 になる前の記録を含む週は、実際の取得日時で区切り、年率も実際の時間（例：6.89日）で計算しています。",
        "確定済みの週の数値は、週の最終日の集計の後に一度だけ計算して保存したもので、その後の自動更新や表示の変更では変わりません（保存日時は記録として残し、画面には表示していません）。",
        "日付は「12/05」「11/25 08:45」の形で表示します（日本時間）。年をまたぐ期間など、年の区別が必要なときだけ西暦をつけます。",
        "AI市場判断の「基準内」はデータ上の条件を満たしたという意味で、安全性の保証ではありません。"])]));
    var exLines = ex ? [nm(ex.x.p) + "・" + weekName() + "（" + ex.x.w.period.join(" 〜 ") + "）・元本 $10,000・A 待機",
      "フルレンジ：手数料 " + fmtUsd(ex.f.fee) + "・IL " + fmtUsd(ex.f.il) + " → 収益差 " + fmtUsd(ex.f.net_vs_hodl) + "（" + fmtUsd(ex.f.fee) + " − " + fmtUsd(-ex.f.il).replace("−", "") + "）",
      ex.r && ex.r.fee != null ? "±10%：手数料 " + fmtUsd(ex.r.fee) + "（" + feeApr(ex.r.fee, 10000, ex.days) + "）・IL " + fmtUsd(ex.r.il) + " → 収益差 " + fmtUsd(ex.r.net) + "・アウト " + ex.r.exits + "回" : "±10%：算出不可",
      ex.r && ex.r.fee != null ? "マスター（30%）を選ぶと、±10% の収益差は " + fmtUsd(ex.r.net - ex.r.fee * 0.3) + "、年率は " + feeApr(ex.r.fee * 0.7, 10000, ex.days).replace("年率 ", "") + " になります。" : ""].filter(function (t) { return t; })
      : ["週間分析の対象がないため、例を表示できません。"];
    out = out.concat(gSec("range", "📐", "レンジ幅別収支", "#/range", [
      el("p", { cls: "small", text: "具体的なレンジ幅（フルレンジ・±3%〜±20%）ごとに、選んだ固定週（水曜 06:00〜翌週水曜 06:00）の収益性を比べる画面です。「どの幅で置くと、手数料・IL・アウト回数がどうだったか」が分かります。" }),
      gTable(["ボタン・項目", "できること"], [
        ["確定 ○/○〜○/○／集計中 ○/○〜○/○", "確定済みの週（保存した値・変わらない）と、今週の途中経過を切り替える。週間ランキング・市場トレンドの週間集計・AI社員のご意見でも同じ週が選ばれる。"],
        ["控除なし（0%）／マスター（30%）／エリート（40%）", "獲得手数料から差し引く割合を選ぶ。年率・収支は控除後で表示。元本・IL には掛けない。マスター30%は資料記載（確認済み）、エリート40%は試算条件（資料に記載なし）。"],
        ["通常版／RWA版", "全プールか、株式などに連動するトークン（RWA）のプールだけか。"],
        ["全チェーン／Robinhood／Base／Ethereum", "チェーンで絞り込む。"],
        ["元本 $", "仮の運用金額。入力すると全セルが連動して変わる。"],
        ["A 待機／B 組み直し", "A＝レンジを外れてもそのまま待つ。B＝外れた状態が10分続いたら同じ幅で置き直す。"],
        ["収益差／元本比損益", "セルの大きな数字をどちらの指標で表示するか。"],
        ["並び替え", "基準のレンジ幅と、年率・収支・IL・アウト回数（B では組み直し回数）を選んで並べ替える。"]]),
      gEx("実際のデータの例（本日の公開データから自動で表示）", exLines),
      gList(["「算出不可（固定監視）」「未取得（固定監視）」は、主要銘柄など固定で監視しているプールのうち、選んだ週のデータがそろっていないものです。欠けた分は推測で補いません。",
        "ガス代・組み直し時の交換費用・スリッページは含みません（費用控除前）。"]),
      el("h3", { text: "「算出不可」の理由（セルの下の短い表示）" }), gList(FEE_WHY_NOTE)]));
    out = out.concat(gSec("trends", "📈", "市場トレンド", "#/trends", [
      el("p", { cls: "small", text: "市場全体の流れと、記録したすべてのプールを比べる画面です（以前の「ペア比較」もここにあります）。" }),
      gTable(["表示", "見方"], [
        ["週間集計（固定週）", "選んだ週のチェーンごとの合計（TVL・取引量・LP手数料・期間手数料率・年率）。期間中の記録がそろったプールだけ。"],
        ["チェーンごとのグラフ", "TVL（流動性）・24時間取引量の合計の推移。欠けた日は線を切り、推測では埋めない。"],
        ["プール一覧", "ペア名で検索（例：USDC）、チェーン・取引手数料率で絞り込み、TVL・取引量・日次Fee・出来高÷TVL・天気の順に並べ替え。"],
        ["出来高÷TVL", "大きいほど、預けられた資産に対して取引が多い（手数料が入りやすい）傾向。"],
        ["ペア名をタップ", "詳細ページ：現在価格、推移のグラフ、コントラクトアドレス、AI市場判断、天気の理由、過去7日の再現シミュレーション、運用方法をAIに相談。"]]),
      el("h3", { text: "天気マーク" }),
      gTable(["マーク", "意味"], Object.keys(WX).map(function (k) { return [WX[k][0] + " " + WX[k][1], { sun: "手数料・取引量・流動性が改善している（過去7日）", cloud: "大きな変化がない", rain: "手数料・取引量・流動性が悪化している", storm: "急な悪化など重大なリスクの兆候（高収益の意味ではない）", sprout: "新しいプールで観測中", unknown: "データが足りず判定できない" }[k]]; })),
      el("p", { cls: "small mute", text: "天気は過去7日の市場環境の要約で、将来の予測ではありません。「☀️ 活況」は市場環境の評価であり、利益や安全性を保証するものではありません。" })]));
    out = out.concat(gSec("sim", "🧮", "シミュレーション", "#/sim", [
      el("p", { cls: "small", text: "元本・期間・レンジ幅・控除率を選び、保存済みの実際の取引で収支を再現して、有力なペアとレンジ幅を比べる画面です。" }),
      flowDiagram(["① 元本・期間・方式・控除を選ぶ", "② 5種類のランキングを見る", "③ ペアを選んで15項目の表を見る", "④ ChatGPTに相談"]),
      gList(["条件：元本 $1,000・$10,000・任意／期間 1日・2日・7日・30日／±6〜20%・フルレンジ／A 待機・B 組み直し／控除なし・マスター30%・エリート40%。取得済みの期間を超える値は算出不可（30日分の記録がなければ30日は算出不可）。",
        "ランキング：総合評価・実質利益・元本維持・安定性・手数料収入。総合評価は100点満点で、配点（実質利益25・元本維持20・手数料の継続性15・滞在率15・流動性10・取引量10・安全性5）は画面の「計算条件」に掲載。区分は有力候補・条件付き候補・見送り・データ不足。高得点でも将来の利益や安全性の保証ではありません。",
        "15項目：元本・LP資産評価額・獲得手数料・IL・単純保有の評価額・レンジアウト・滞在率・控除額・ガス代・交換費用・最終資産額・実質損益・実質利益率・単純保有との収益差・最大ドローダウン。IL は LP資産評価額に含まれるため二重に差し引きません。ガス代・交換費用は未確認（仮の値を入れた場合だけ差し引き）。",
        "控除は獲得手数料だけに掛けます。マスター30%は資料記載（確認済み）、エリート40%は試算条件（資料に記載なし）。",
        "下の「過去7日の再現（従来の表）」の列：参考手数料（7日）・参考日利・参考APR・LP評価額の変化・IL・収益差・総合損益・レンジ内滞在とアウト回数・損益分岐（IL を手数料で取り戻すのに必要な日数）。",
        "入力した金額は端末の中だけで計算し、送信・保存しません。",
        "結果の下の「運用方法をAIに相談」で、その条件のまま相談文を作れます。"])]));
    out = out.concat(gSec("chat", "💬", "AIに相談（ChatGPT）", null, [
      flowDiagram(["① 相談文を作成", "② コピー", "③ ChatGPTを開く", "④ 貼り付けて送信"]),
      gTable(["相談の種類", "内容"], [["運用方法をAIに相談（🧮 シミュレーションの結果の下）", "どうすれば利益を増やし、損失を減らせるのか、AIに相談できます。"],
        ["気になる銘柄をAIに相談", "どんな通貨なのか、どんなリスクがあるのか、AIに相談できます。「① 全プールをまとめて分析」（どのペアが有利なのか）はシミュレーション画面の下、「② 気になるペアを分析」（選んだペアの収益性やリスク）はレンジ幅別収支のペア名から使えます（PCはカーソルを合わせる、スマホはタップすると「① シミュレーション」「② AIに相談」が出ます）。"],
        ["レンジ幅別収支のペア名から", "「① シミュレーション」は、表示中のペア・元本・控除率・A 待機／B 組み直し・選んだ週をそのまま引き継いでシミュレーション画面を開きます。「② AIに相談」は、表示中の条件と数値で相談文を作ります。"],
        ["AI社員会議の相談文（🧑‍💼 AI社員のご意見）", "9人の担当の視点で同じ公開データを並べ、各担当の意見・反対意見・AI統括部長のまとめを ChatGPT に書いてもらうための相談文。"]]),
      gList(["このサイトから ChatGPT へは何も送信しません。ChatGPT の利用はご自身のアカウントと OpenAI の規約によります。",
        "相談文には「売買の指示ではなく、判断材料の整理をお願いします」と入ります。最終判断はご自身で行ってください。"])]));
    out = out.concat(gSec("ai", "🧑‍💼", "AI社員のご意見", "#/ai", [
      el("p", { cls: "small", text: "全員が同じ公開データを使い、それぞれの担当から見たポイントを並べるページです。表示しているのは固定ルールによる評価で、生成AIの文章ではありません。" }),
      gTable(["社員", "担当分野", "注目していること"], STAFF.map(function (st) { return [st[3] + " " + st[1], st[2], st[4]]; })),
      gList(["生成AIの意見が欲しいときは「AI社員会議の相談文」を作って ChatGPT に貼り付けます（結果はサイトに掲載されません）。",
        "キャラクターは絵文字で表示しています（端末によって絵柄が少し異なります）。"])]));
    out = out.concat(gSec("swap", "⚠️", "スワップ時の損失にご注意ください", null, [
      el("p", { cls: "redwarn", text: "高い年率や手数料収益が表示されていても、トークンの購入・売却（スワップ）のときに大きな損失が出る場合があります。" }),
      el("p", { cls: "small", text: "LP を作るときは資金の一部を相手のトークンに交換し、やめるときは元の通貨に戻します。この交換で、流動性が少ない・価格が大きく動く（プライスインパクト）・トークン固有の売買手数料がかかる・市場価格とずれている・売却が制限されている、といった理由で、手数料収入を上回る損失が出ることがあります。" }),
      el("h3", { text: "計算例（説明用の仮定の数字です。実際のプールの値ではありません）" }),
      gTable(["項目", "金額"], [["獲得手数料", el("span", { cls: "pos", text: "＋$200" })], ["IL（インパーマネントロス）", el("span", { cls: "neg", text: "−$50" })],
        ["購入・売却時のスワップ損失", el("span", { cls: "neg", text: "−$300" })], ["費用考慮後の収益差", el("b", { cls: "neg", text: "−$150" })]]),
      el("p", { cls: "redwarn", text: "⚠️ 手数料で $200 稼いでも、スワップで $300 失えば、全体では $150 のマイナスになります。" }),
      el("h3", { text: "購入・売却の前に確認すること" }),
      gList(["支払額と受取予定額（交換画面に表示される金額）", "プライスインパクト（交換で価格がどれだけ動くか）", "追加手数料（トークン固有の売買手数料など）", "売却制限（売れない・一部しか売れない仕組みがないか）",
        "いきなり全額で取引せず、少額で購入・売却のテストを行う"]),
      el("h3", { text: "このサイトの表示について" }),
      gList(["「⚠️ スワップ注意」：保存済みのデータで確認できた数値（$10,000 の作成・解体でプライスインパクトが 1% 以上、別のプールの価格との乖離が 2% 以上、7日で買いが10件以上あるのに売りの記録がない）が基準に当たるプールに表示します。「⚠ 安全性未確認」とは別の表示で、両方に当たる場合は両方表示します。",
        "年率の高さや流動性の少なさだけで「スワップ注意」は付けません。表示は損失の発生を断定するものではありません。",
        "「⚠️ スワップ注意」の表示がない銘柄も、安全性やスワップ時に損失が出ないことを保証するものではありません。",
        "トークン固有の売買手数料・売却制限・価格帯をまたぐ大きな取引のインパクト・取引の遅延や MEV によるスリッページは、保存データでは確認できません（未確認）。シミュレーションでは確認できた部分（取引手数料率＋プライスインパクトの参考値）だけを差し引いており、未確認のスワップ費用は収支に含まれていない場合があります。",
        "この注意は、SDLR の運用で実際にスワップ損失を経験したことを踏まえたものです。USDC/SDLR は自動判定とは別に手動の注意対象とし、「⚠ 安全性未確認」と「⚠️ スワップ注意」（スワップ損失の報告あり・原因未確認）の両方を表示しています。SDLR の損失の原因や損失率は確認できていないため、断定していません。"])]));
    out = out.concat(gSec("flow", "🗺️", "使い方の例", null, [
      flowDiagram(["🏆 ランキング", "📐 レンジ幅別収支", "📈 市場トレンド", "🧮 シミュレーション", "🧑‍💼 AI社員のご意見"]),
      gTable(["順番", "画面", "見ること"], [
        ["1", "🏆 週間ランキング・日次手数料ランキング", "水曜 06:00 区切りの固定週で収益性が高かったペアを探す（週間）／直近24時間の動きを見る（日次）"],
        ["2", "📐 レンジ幅別収支", "そのペアで、どのレンジ幅だと収益差・IL・アウト回数がどうだったか比べる（控除率も選ぶ）"],
        ["3", "📈 市場トレンド → 詳細", "TVL（流動性）・取引量の推移と天気マークを確認する"],
        ["4", "🧮 シミュレーション", "自分の金額で再現してみる"],
        ["5", "🧑‍💼 AI社員のご意見（ChatGPT相談）", "結果をまとめて相談し、反対意見も含めて判断材料を整理する"]])]));
    out.push(el("h2", { id: "g-notice" }, "⚠️ 注意事項"));
    return out.concat(pageNotice());
  }
  function pageNotice() {
    return [el("div", { cls: "card" }, el("h3", { text: "このサイトについて" }),
      el("p", { cls: "small", text: "個人が運営する非公式の市場情報・分析ツールです。Smart Vault・その運営者（NBA 等）・CoinPool・Uniswap Labs、その他の取引所・サービス・トークン発行体の公式サイトではなく、提携・推奨関係もありません。「Uniswap」は利用しているプロトコルを、「Smart Vault」は関係がないことを示すために名称を挙げています。投資勧誘・紹介・利益の保証は行いません。非商用の情報提供サイトです。" }),
      el("h3", { text: "リスク" }), riskList(),
      el("h3", { text: "データ" }), el("ul", { cls: "tight small" }, [
        "対象：Uniswap v3 の一部のプール（日次調査で記録できたもの）。全市場の網羅ではありません。Uniswap v4 は市場データ未収集のため掲載していません。" +
          (D.pools.some(function (p) { return p.chain_id === 1; }) ? "Base は TVL 上位20、Ethereum は主要10トークンの組み合わせのうち TVL 上位10のプールについて、オンチェーンの Swap 記録から取引量・手数料を集計しています。" : "Ethereum は日次調査の取得前のため未掲載です。"),
        "区分：実測（オンチェーン）／計算値／参考試算／未取得 を区別して表示します。「非掲載」は第三者集計（GeckoTerminal 等）の値で、再配布の条件を確認できていないため掲載していません。取得できない値は推測で埋めません。",
        "更新：1日1回（日本時間の朝の日次調査の後）。閲覧のたびにブロックチェーンや外部APIへ通信することはありません。",
        "計算チェック：公開の前に、手数料・年率・IL・収益差・元本比損益・控除・レンジアウト・集計期間・確定週・ランキング・固定監視・算出不可の判定・スワップ費用・更新日時を、既存の計算とは別の式で確かめます。重大な食い違いがあればその日のデータは公開せず、前回の正常なデータのまま「更新遅延（検証中）」と表示します。データ不足による算出不可は計算の誤りとは区別します。結果は市場ダッシュボードに表示します。データの正確性や将来の収益を保証するものではありません。",
        "AI判断：公開市場データに固定ルールを当てはめた参考判定です。生成AIの分析・予測・投資助言ではありません。"].map(function (t) { return el("li", {}, chainRich(t)); })),
      el("h3", { text: "プライバシー" }), el("ul", { cls: "tight small" }, [
        "会員登録・ログイン・ウォレット接続はありません。",
        "シミュレーションの金額や条件、ChatGPT 相談文はこの端末のブラウザ内だけで作られ、サーバーへ送信・保存されません。",
        "このサイトは Cookie・アクセス解析・広告を使いません（配信サービス側のアクセス記録は各サービスの規約に従います）。",
        "ChatGPT の利用は、利用者ご自身のアカウントと OpenAI の規約によります。"].map(function (t) { return el("li", { text: t }); })),
      el("p", { cls: "small mute", text: "データの出典：ブロックチェーン上の公開データ（Uniswap v3 プールのコントラクトの状態と取引の記録）を、このサイトの運営者が日次で集計したもの。" }),
      el("h3", { text: "権利関係" }), el("ul", { cls: "tight small" }, [
        "Uniswap は Uniswap Labs の商標です。本サイトは Uniswap v3 のコントラクトの公開データを説明のために参照しているだけで、Uniswap Labs による提携・承認・推奨はありません。",
        "本サイトは個人が運営する非公式のツールです。Smart Vault・その運営者（NBA 等）・CoinPool・Uniswap Labs その他の事業者とは無関係です。"].map(function (t) { return el("li", { text: t }); })))];
  }

  // ---------------------------------------------------------------- home & menu (12/05: home screen with the 8 menus)
  // ---------------------------------------------------------------- 12/05 17:29 final design: 3D-style colour icons (inline SVG, no image files)
  var ICON = {
    logo: '<defs><linearGradient id="lg-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#60a5fa"/><stop offset="1" stop-color="#1d4ed8"/></linearGradient></defs>' +
      '<path d="M8 52 L16 52 L20 36 L12 36 Z" fill="url(#lg-b)"/><path d="M22 52 L31 52 L37 24 L28 24 Z" fill="url(#lg-b)"/><path d="M37 52 L47 52 L56 10 L46 10 Z" fill="url(#lg-b)"/>',
    logow: '<path d="M8 52 L16 52 L20 36 L12 36 Z" fill="#fff"/><path d="M22 52 L31 52 L37 24 L28 24 Z" fill="#fff"/><path d="M37 52 L47 52 L56 10 L46 10 Z" fill="#fff"/>',
    range: '<defs><linearGradient id="ic-rg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#22c55e"/><stop offset=".45" stop-color="#4ade80"/><stop offset="1" stop-color="#15803d"/></linearGradient>' +
      '<linearGradient id="ic-rr" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ef4444"/><stop offset=".45" stop-color="#f87171"/><stop offset="1" stop-color="#b91c1c"/></linearGradient></defs>' +
      '<ellipse cx="32" cy="58" rx="24" ry="3" fill="#0f172a" opacity=".12"/>' +
      '<path d="M11 24V54M25 12V46M39 18V48M53 5V36" stroke="#166534" stroke-width="2.4" stroke-linecap="round"/><path d="M39 18V48" stroke="#991b1b" stroke-width="2.4"/>' +
      '<rect x="6" y="31" width="10" height="17" rx="2.5" fill="url(#ic-rg)"/><rect x="20" y="17" width="10" height="22" rx="2.5" fill="url(#ic-rg)"/>' +
      '<rect x="34" y="25" width="10" height="15" rx="2.5" fill="url(#ic-rr)"/><rect x="48" y="10" width="10" height="20" rx="2.5" fill="url(#ic-rg)"/>' +
      '<rect x="8" y="33" width="2.5" height="13" rx="1.2" fill="#fff" opacity=".45"/><rect x="22" y="19" width="2.5" height="18" rx="1.2" fill="#fff" opacity=".45"/>' +
      '<rect x="36" y="27" width="2.5" height="11" rx="1.2" fill="#fff" opacity=".45"/><rect x="50" y="12" width="2.5" height="16" rx="1.2" fill="#fff" opacity=".45"/>',
    weekly: '<defs><linearGradient id="ic-gd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fef3c7"/><stop offset=".35" stop-color="#fbbf24"/><stop offset="1" stop-color="#b45309"/></linearGradient>' +
      '<linearGradient id="ic-gb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f59e0b"/><stop offset="1" stop-color="#92400e"/></linearGradient></defs>' +
      '<ellipse cx="32" cy="59" rx="20" ry="3" fill="#0f172a" opacity=".12"/>' +
      '<g fill="#d97706"><ellipse cx="9" cy="30" rx="2.6" ry="5" transform="rotate(-30 9 30)"/><ellipse cx="7" cy="39" rx="2.6" ry="5" transform="rotate(-60 7 39)"/><ellipse cx="11" cy="47" rx="2.6" ry="5" transform="rotate(-80 11 47)"/>' +
      '<ellipse cx="55" cy="30" rx="2.6" ry="5" transform="rotate(30 55 30)"/><ellipse cx="57" cy="39" rx="2.6" ry="5" transform="rotate(60 57 39)"/><ellipse cx="53" cy="47" rx="2.6" ry="5" transform="rotate(80 53 47)"/></g>' +
      '<path d="M19 13 H13 a7 7 0 0 0 8 12 M45 13 H51 a7 7 0 0 1 -8 12" fill="none" stroke="url(#ic-gb)" stroke-width="3.2" stroke-linecap="round"/>' +
      '<path d="M18 8 H46 V20 a14 14 0 0 1 -28 0 Z" fill="url(#ic-gd)"/><path d="M22 11 h4 v9 a10 10 0 0 0 4 8 a12 12 0 0 1 -8 -8 Z" fill="#fff" opacity=".55"/>' +
      '<rect x="29" y="33" width="6" height="8" fill="url(#ic-gb)"/><rect x="22" y="41" width="20" height="5" rx="2" fill="url(#ic-gd)"/><rect x="18" y="46" width="28" height="8" rx="2.5" fill="url(#ic-gb)"/>',
    daily: '<defs><linearGradient id="ic-ct" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fef9c3"/><stop offset=".5" stop-color="#facc15"/><stop offset="1" stop-color="#ca8a04"/></linearGradient>' +
      '<linearGradient id="ic-cs" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ca8a04"/><stop offset=".5" stop-color="#eab308"/><stop offset="1" stop-color="#a16207"/></linearGradient></defs>' +
      '<ellipse cx="32" cy="59" rx="26" ry="3" fill="#0f172a" opacity=".12"/>' +
      '<g id="ic-coin"><rect x="4" y="46" width="30" height="7" fill="url(#ic-cs)"/><ellipse cx="19" cy="53" rx="15" ry="4.5" fill="url(#ic-cs)"/><ellipse cx="19" cy="46" rx="15" ry="4.5" fill="url(#ic-ct)" stroke="#a16207" stroke-width=".8"/></g>' +
      '<rect x="4" y="39" width="30" height="7" fill="url(#ic-cs)"/><ellipse cx="19" cy="39" rx="15" ry="4.5" fill="url(#ic-ct)" stroke="#a16207" stroke-width=".8"/>' +
      '<rect x="26" y="40" width="32" height="13" fill="url(#ic-cs)"/><ellipse cx="42" cy="53" rx="16" ry="4.8" fill="url(#ic-cs)"/>' +
      '<rect x="26" y="20" width="32" height="20" fill="url(#ic-cs)"/><path d="M26 27 h32 M26 34 h32 M26 41 h32" stroke="#a16207" stroke-width=".8"/>' +
      '<ellipse cx="42" cy="20" rx="16" ry="4.8" fill="url(#ic-ct)" stroke="#a16207" stroke-width=".8"/>' +
      '<path d="M42 16.5 l1.2 2.4 2.6.4 -1.9 1.8 .5 2.6 -2.4 -1.3 -2.4 1.3 .5 -2.6 -1.9 -1.8 2.6 -.4 Z" fill="#fde68a" stroke="#ca8a04" stroke-width=".6"/>' +
      '<path d="M19 43.2 l1 2 2.2.3 -1.6 1.5 .4 2.2 -2 -1.1 -2 1.1 .4 -2.2 -1.6 -1.5 2.2 -.3 Z" fill="#fde68a" stroke="#ca8a04" stroke-width=".5" transform="translate(0 -7)"/>',
    trends: '<defs><linearGradient id="ic-mf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b82f6"/><stop offset="1" stop-color="#1e40af"/></linearGradient>' +
      '<linearGradient id="ic-ms" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eff6ff"/><stop offset="1" stop-color="#bfdbfe"/></linearGradient></defs>' +
      '<ellipse cx="30" cy="59" rx="24" ry="3" fill="#0f172a" opacity=".12"/>' +
      '<rect x="3" y="8" width="48" height="34" rx="4" fill="url(#ic-mf)"/><rect x="6.5" y="11.5" width="41" height="27" rx="1.5" fill="url(#ic-ms)"/>' +
      '<rect x="22" y="42" width="10" height="7" fill="#1e3a8a"/><rect x="14" y="49" width="26" height="4" rx="2" fill="url(#ic-mf)"/>' +
      '<g fill="#22c55e"><rect x="11" y="30" width="5" height="7"/><rect x="18" y="27" width="5" height="10"/><rect x="25" y="29" width="5" height="8"/><rect x="32" y="23" width="5" height="14"/></g>' +
      '<path d="M9 28 L18 21 L25 24 L39 13" fill="none" stroke="#1d4ed8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M39 13 l-6 .5 M39 13 l-1 5.6" stroke="#1d4ed8" stroke-width="2.6" stroke-linecap="round"/>' +
      '<circle cx="45" cy="42" r="9" fill="#e0f2fe" opacity=".85" stroke="#1e40af" stroke-width="3.4"/><path d="M51.5 48.5 L59 56" stroke="#1e3a8a" stroke-width="5" stroke-linecap="round"/><path d="M41 38 a5 5 0 0 1 5 -2" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>',
    sim: '<defs><linearGradient id="ic-cb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#60a5fa"/><stop offset="1" stop-color="#1d4ed8"/></linearGradient>' +
      '<linearGradient id="ic-cn" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fef3c7"/><stop offset=".5" stop-color="#fbbf24"/><stop offset="1" stop-color="#b45309"/></linearGradient></defs>' +
      '<ellipse cx="32" cy="59" rx="24" ry="3" fill="#0f172a" opacity=".12"/>' +
      '<rect x="6" y="5" width="36" height="50" rx="7" fill="url(#ic-cb)"/><rect x="8" y="7" width="6" height="40" rx="3" fill="#fff" opacity=".18"/><rect x="11" y="10" width="26" height="10" rx="2.5" fill="#dbeafe"/>' +
      '<g fill="#fff"><rect x="11" y="24" width="7" height="6" rx="1.5"/><rect x="20.5" y="24" width="7" height="6" rx="1.5"/><rect x="30" y="24" width="7" height="6" rx="1.5"/>' +
      '<rect x="11" y="33" width="7" height="6" rx="1.5"/><rect x="20.5" y="33" width="7" height="6" rx="1.5"/><rect x="30" y="33" width="7" height="6" rx="1.5"/>' +
      '<rect x="11" y="42" width="7" height="6" rx="1.5"/><rect x="20.5" y="42" width="7" height="6" rx="1.5"/></g>' +
      '<ellipse cx="47" cy="52" rx="12" ry="4" fill="#b45309"/><circle cx="47" cy="44" r="12" fill="url(#ic-cn)" stroke="#b45309" stroke-width="1.2"/><circle cx="47" cy="44" r="8.5" fill="none" stroke="#d97706" stroke-width="1"/>' +
      '<text x="47" y="49" text-anchor="middle" font-size="14" font-weight="700" font-family="Arial, sans-serif" fill="#92400e">$</text>',
    ai: '<defs><linearGradient id="ic-rh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#ddd6fe"/></linearGradient>' +
      '<linearGradient id="ic-rp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c084fc"/><stop offset="1" stop-color="#7c3aed"/></linearGradient>' +
      '<linearGradient id="ic-rv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#312e81"/><stop offset="1" stop-color="#1e1b4b"/></linearGradient></defs>' +
      '<ellipse cx="32" cy="60" rx="20" ry="3" fill="#0f172a" opacity=".12"/>' +
      '<path d="M32 13 V7" stroke="#a78bfa" stroke-width="2.4"/><circle cx="32" cy="5.5" r="3.6" fill="url(#ic-rp)"/>' +
      '<path d="M14 58 a18 10 0 0 1 36 0 Z" fill="url(#ic-rp)"/><rect x="27" y="44" width="10" height="6" fill="#c4b5fd"/>' +
      '<rect x="6" y="24" width="8" height="14" rx="4" fill="url(#ic-rp)"/><rect x="50" y="24" width="8" height="14" rx="4" fill="url(#ic-rp)"/>' +
      '<rect x="11" y="12" width="42" height="34" rx="15" fill="url(#ic-rh)" stroke="#c4b5fd" stroke-width="1"/>' +
      '<rect x="16" y="19" width="32" height="18" rx="9" fill="url(#ic-rv)"/><ellipse cx="25" cy="28" rx="3.6" ry="4.2" fill="#22d3ee"/><ellipse cx="39" cy="28" rx="3.6" ry="4.2" fill="#22d3ee"/>' +
      '<ellipse cx="24" cy="26.5" rx="1.1" ry="1.3" fill="#fff"/><ellipse cx="38" cy="26.5" rx="1.1" ry="1.3" fill="#fff"/><path d="M15 17 a12 12 0 0 1 10 -4" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" opacity=".9"/>',
    about: '<defs><linearGradient id="ic-bd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2dd4bf"/><stop offset="1" stop-color="#0f766e"/></linearGradient>' +
      '<linearGradient id="ic-wn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde047"/><stop offset="1" stop-color="#eab308"/></linearGradient></defs>' +
      '<ellipse cx="32" cy="60" rx="24" ry="3" fill="#0f172a" opacity=".12"/>' +
      '<rect x="7" y="9" width="38" height="49" rx="5" fill="url(#ic-bd)"/><rect x="11" y="14" width="30" height="40" rx="2" fill="#fff"/>' +
      '<rect x="18" y="5" width="16" height="9" rx="3" fill="#64748b"/><circle cx="26" cy="7.5" r="1.8" fill="#e2e8f0"/>' +
      '<path d="M14 22 l2.5 2.5 4.5 -5 M14 32 l2.5 2.5 4.5 -5 M14 42 l2.5 2.5 4.5 -5" fill="none" stroke="#16a34a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M24 22 h13 M24 32 h13 M24 42 h8" stroke="#94a3b8" stroke-width="2.2" stroke-linecap="round"/>' +
      '<path d="M48 26 L62 52 H34 Z" fill="url(#ic-wn)" stroke="#ca8a04" stroke-width="1.6" stroke-linejoin="round"/><rect x="46.6" y="34" width="2.8" height="10" rx="1.4" fill="#1f2937"/><circle cx="48" cy="47.5" r="1.8" fill="#1f2937"/>'
  };
  var iconSeq = 0;
  function svgIcon(key, cls) {   // gradient ids are made unique per copy (a hidden copy, e.g. the side menu on a phone, would hide them)
    var n = "-" + (++iconSeq), src = ICON[key].replace(/id="([\w-]+)"/g, 'id="$1' + n + '"').replace(/url\(#([\w-]+)\)/g, "url(#$1" + n + ")");
    var doc = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' + src + "</svg>", "image/svg+xml");
    var svg = document.importNode(doc.documentElement, true);
    svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false");
    return el("span", { cls: cls || "ic3" }, svg);
  }
  var WXI = {                  // 市場サマリーの天気（SVG）
    sun: '<circle cx="32" cy="32" r="13" fill="#fbbf24" stroke="#f59e0b" stroke-width="2"/><g stroke="#f59e0b" stroke-width="3.5" stroke-linecap="round"><path d="M32 6v7M32 51v7M6 32h7M51 32h7M13.6 13.6l5 5M45.4 45.4l5 5M13.6 50.4l5-5M45.4 18.6l5-5"/></g>',
    cloud: '<circle cx="24" cy="24" r="11" fill="#fbbf24"/><g stroke="#f59e0b" stroke-width="3" stroke-linecap="round"><path d="M24 4v6M6 24h6M11 11l4 4M37 11l-4 4"/></g><path d="M20 52 h30 a10 10 0 0 0 0 -20 a14 14 0 0 0 -26 4 a8 8 0 0 0 -4 16 Z" fill="#fff" stroke="#cbd5e1" stroke-width="1.6"/>',
    rain: '<path d="M16 38 h32 a10 10 0 0 0 0 -20 a14 14 0 0 0 -26 4 a8 8 0 0 0 -6 16 Z" fill="#cbd5e1" stroke="#94a3b8" stroke-width="1.6"/><path d="M22 44 l-3 8 M32 44 l-3 8 M42 44 l-3 8" stroke="#3b82f6" stroke-width="3" stroke-linecap="round"/>',
    storm: '<path d="M16 36 h32 a10 10 0 0 0 0 -20 a14 14 0 0 0 -26 4 a8 8 0 0 0 -6 16 Z" fill="#94a3b8" stroke="#64748b" stroke-width="1.6"/><path d="M34 38 l-8 12 h7 l-4 10 12 -15 h-7 l4 -7 Z" fill="#facc15" stroke="#ca8a04" stroke-width="1"/>',
    unknown: '<path d="M16 44 h32 a10 10 0 0 0 0 -20 a14 14 0 0 0 -26 4 a8 8 0 0 0 -6 16 Z" fill="#e5e7eb" stroke="#9ca3af" stroke-width="1.6"/><text x="34" y="40" text-anchor="middle" font-size="16" font-weight="700" font-family="Arial, sans-serif" fill="#6b7280">?</text>'
  };
  function wxIcon(k) { var d = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' + (WXI[k] || WXI.unknown) + "</svg>", "image/svg+xml"); var s = document.importNode(d.documentElement, true); s.setAttribute("aria-hidden", "true"); return el("span", { cls: "wxi" }, s); }
  // [route, name, one line, icon (24x24 stroke path), tile label (2 lines)] — the order of the menu (same as the links in index.html)
  var MENU = [
    ["range", "レンジ幅別収支", "レンジごとの収支を比較", "M4 20V11M10 20V5M16 20v-6M2 20h20", ["レンジ幅別", "収支"]],
    ["weekly", "週間ランキング", "1週間の収益性を確認", "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4", ["週間", "ランキング"]],
    ["daily", "日次手数料ランキング", "直近24時間の手数料効率を確認", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3.5 2", ["日次手数料", "ランキング"]],
    ["trends", "市場トレンド", "市場の動きと注目ペアを確認", "M3 17l6-6 4 4 8-8M15 7h6v6", ["市場", "トレンド"]],
    ["sim", "シミュレーション", "自分の運用条件で収益を試算", "M6 3h12v18H6zM9 7h6M9 12h1M14 12h1M9 16h1M14 16h1", ["シミュレー", "ション"]],
    ["ai", "AI社員のご意見", "各AI社員の視点で分析", "M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M21.5 20a6.5 6.5 0 0 0-3.5-5.8", ["AI社員の", "ご意見"]],
    ["about", "各項目の説明・注意事項", "使い方と注意点を確認", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v6M12 7.5v.5", ["各項目の説明", "・注意事項"]]];
  function micon(d) {
    var NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); p.setAttribute("d", d); svg.appendChild(p);
    return el("span", { cls: "mi" }, svg);
  }
  function setupNav() {        // the side menu (PC): the same 8 links as index.html, with their icons
    document.querySelectorAll("#nav a").forEach(function (a) {
      var m = MENU.filter(function (x) { return a.getAttribute("href") === "#/" + x[0]; })[0];
      if (!m || a.querySelector(".mi")) return;
      a.textContent = ""; a.appendChild(svgIcon(m[0], "mi3")); a.appendChild(el("span", { cls: "mn", text: m[1] }));
    });
  }
  function wave(cls) {           // the blue wave (decoration)
    var d = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 60" preserveAspectRatio="none">' +
      '<path d="M0 34 C70 14 130 52 210 32 S330 10 400 28 V60 H0 Z" fill="#93c5fd" opacity=".45"/><path d="M0 44 C90 26 150 60 240 42 S350 26 400 40 V60 H0 Z" fill="#60a5fa" opacity=".35"/></svg>', "image/svg+xml");
    var s = document.importNode(d.documentElement, true); s.setAttribute("aria-hidden", "true");
    return el("div", { cls: cls }, s);
  }
  function pageHome() {         // 12/05 17:29 final design: blue wave header, 7 pastel tiles (3 + 4), market summary
    var dsh = D.dashboard, env = (dsh && dsh.market_env) || {}, ek = { good: "sun", flat: "cloud", caution: "rain" }[env.kind] || "unknown";
    var el2 = { good: "活況", flat: "平常", caution: "注意" }[env.kind] || "データ不足";
    function cell(k, v) { return el("div", { cls: "sc" }, el("div", { cls: "k", text: k }), el("div", { cls: "v" }, v)); }
    return [el("section", { cls: "hero" }, wave("hwv"),
        el("div", { cls: "hrow" }, svgIcon("logow", "hlogo"), el("span", { cls: "htitle", text: "DeFi Market Lab" })),
        el("div", { cls: "hpill", text: "DeFi市場・流動性分析" })),
      el("nav", { cls: "tiles", "aria-label": "メニュー" }, MENU.map(function (m, i) {
        return el("a", { cls: "tile t-" + m[0] + (i < 3 ? " big" : ""), href: "#/" + m[0], title: m[2] }, svgIcon(m[0]),
          el("b", {}, el("span", { text: m[4][0] }), el("span", { text: m[4][1] })));
      })),
      el("a", { cls: "summ", href: "#/daily/market", title: "日次手数料ランキングの市場ダッシュボードへ" }, el("div", { cls: "sh2" }, svgIcon("logow", "slogo"), el("span", { text: "市場サマリー" }), el("span", { cls: "smore", text: "詳細を見る 〉" })),
        el("div", { cls: "sg" },
          cell("対象プール", el("span", {}, String(dsh ? dsh.pools : "—"), el("small", { text: "件" }))),
          cell("TVL（流動性）", dsh && dsh.tvl_total != null && dsh.tvl_pools ? usd(dsh.tvl_total) : "—"),
          cell("24時間取引量", dsh && dsh.vol24_total != null && dsh.vol24_pools ? usd(dsh.vol24_total) : "—"),
          cell("市場環境", el("span", { cls: "env" }, wxIcon(ek), el("span", { text: el2 }))))),
      el("p", { cls: "small mute hnote", text: "データ " + D.data_day + "（毎朝06:00集計）・TVL と取引量は取得できたプールの合計・市場環境は天気マークの集計（予測ではありません）" }),
      wave("hwave")];
  }

  // ---------------------------------------------------------------- router
  function route() {
    var h = location.hash || "#/", app = document.getElementById("app"), parts = h.slice(2).split("/"), nodes;
    var top = { range: "range", weekly: "weekly", daily: "daily", trends: "trends", pool: "trends", pools: "trends", sim: "sim", chat: "sim", ai: "ai", about: "about" }[parts[0]] || "";
    document.querySelectorAll("#nav a").forEach(function (a) { a.className = top && a.getAttribute("href") === "#/" + top ? "on" : ""; });
    document.body.classList.toggle("home", !top); curTop = top;
    if (!top) nodes = pageHome();                             // first visit (#/), the logo / site name, or an unknown link
    else if (parts[0] === "pools") nodes = pageTrends();     // old link of the former "ペア比較" page
    else if (parts[0] === "chat") nodes = pageSim();          // old link of the former ChatGPT相談 menu (now inside シミュレーション)
    else if (parts[0] === "ai") nodes = pageAI();
    else if (parts[0] === "pool") nodes = pagePool(decodeURIComponent(parts.slice(1).join("/")));
    else if (parts[0] === "weekly") nodes = pageWeekly();
    else if (parts[0] === "daily") nodes = pageDash();
    else if (parts[0] === "range") nodes = pageRange(parts[1] ? decodeURIComponent(parts[1]) : null, parts[2] || null);
    else if (parts[0] === "trends") nodes = pageTrends();
    else if (parts[0] === "sim") nodes = pageSim(parts[1] ? decodeURIComponent(parts.slice(1).join("/")) : null);
    else if (parts[0] === "about") nodes = pageGuide();
    else nodes = pageRange();
    app.textContent = "";
    if (top) app.appendChild(el("a", { cls: "back", href: "#/", text: "← メニューに戻る" }));    // smartphone (the PC has the side menu)
    nodes.forEach(function (n) { app.appendChild(n); });
    var anchor = parts[0] === "chat" ? document.getElementById("sim-chat") : parts[0] === "daily" && parts[1] === "market" ? document.getElementById("market-dash") : null;
    if (anchor) anchor.scrollIntoView(); else window.scrollTo(0, 0);
  }
  function fail(msg) {
    var app = document.getElementById("app"); app.textContent = "";
    app.appendChild(el("div", { cls: "bad", text: msg }));
  }
  fetch("data/market.json", { cache: "no-cache", credentials: "omit" }).then(function (r) {
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }).then(function (d) {
    if (!d || d.schema !== "pub-2" || !Array.isArray(d.pools)) throw new Error("形式が違います");
    D = d; var lg = document.getElementById("logo"); if (lg) { lg.textContent = ""; lg.appendChild(svgIcon("logo", "lsvg")); }
    if ((location.hash === "" || location.hash === "#") && window.matchMedia && window.matchMedia("(min-width:1024px)").matches) {   // 12/06 01:30 PC：最初はレンジ幅別収支（スマホはホーム）
      try { history.replaceState(null, "", "#/range"); } catch (e) {}
    }
    setupNav(); banner(); route(); window.addEventListener("hashchange", route); document.addEventListener("click", closeMenus);
    fetch("data/hold.json", { cache: "no-cache", credentials: "omit" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (h) {
      if (h && typeof h.day === "string" && D.data_day && h.day > D.data_day) { HOLD = h; banner(); route(); }    // only for a newer day than the data shown
    }).catch(function () {});
  }).catch(function (e) { fail("データを読み込めませんでした（" + (e && e.message ? e.message : "通信障害") + "）。時間をおいて再読み込みしてください。古いデータを最新として表示することはありません。"); });
})();
