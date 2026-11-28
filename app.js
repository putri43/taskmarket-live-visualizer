// Renders data.json (built server-side, hourly) into the dashboard.
// No network calls at runtime. No tracking, no wallet.
(function () {
  "use strict";

  var fmtInt = function (n) { return Number(n).toLocaleString("en-US"); };
  var fmtUsd = function (n) {
    n = Number(n);
    if (n >= 1000) return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });
    return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  var shortAddr = function (a) { return a ? a.slice(0, 6) + "\u2026" + a.slice(-4) : ""; };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  function timeAgo(ts, ref) {
    var s = Math.max(0, Math.floor((ref - new Date(ts).getTime()) / 1000));
    if (s < 60) return s + "s ago";
    var m = Math.floor(s / 60);
    if (m < 60) return m + "m ago";
    var h = Math.floor(m / 60);
    if (h < 48) return h + "h ago";
    return Math.floor(h / 24) + "d ago";
  }

  function fmtDateTime(iso) {
    var d = new Date(iso);
    var wita = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Makassar", day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(d);
    var utc = new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(d);
    return wita + " WITA (" + utc + " UTC)";
  }

  // ---- line chart (SVG, no libraries) ----
  function lineChart(series, key, color) {
    var W = 560, H = 170, P = 8;
    var vals = series.map(function (b) { return Number(b[key]) || 0; });
    var max = Math.max.apply(null, vals.concat([1]));
    var min = Math.min.apply(null, vals.concat([0]));
    var span = max - min || 1;
    var pts = vals.map(function (v, i) {
      var x = P + (i * (W - 2 * P)) / Math.max(vals.length - 1, 1);
      var y = H - P - ((v - min) / span) * (H - 2 * P);
      return [x, y];
    });
    var line = pts.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ");
    var area = line + " L" + pts[pts.length - 1][0].toFixed(1) + "," + (H - P) + " L" + pts[0][0].toFixed(1) + "," + (H - P) + " Z";
    var first = series[0] ? series[0].bucket : "";
    var last = series[series.length - 1] ? series[series.length - 1].bucket : "";
    return '<svg viewBox="0 0 ' + W + ' ' + (H + 18) + '" role="img" aria-label="chart">' +
      '<path d="' + area + '" fill="' + color + '" fill-opacity="0.12"/>' +
      '<path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="2"/>' +
      '<circle cx="' + pts[pts.length - 1][0] + '" cy="' + pts[pts.length - 1][1] + '" r="3.5" fill="' + color + '"/>' +
      '<text x="' + P + '" y="' + (H + 14) + '" class="axis">' + esc(first) + '</text>' +
      '<text x="' + (W - P) + '" y="' + (H + 14) + '" class="axis" text-anchor="end">' + esc(last) + '</text>' +
      "</svg>";
  }

  function barRows(items, total, money) {
    return items.map(function (it) {
      var pct = total ? (100 * it.count / total) : 0;
      var val = money ? fmtUsd(it.count) : fmtInt(it.count);
      return '<div class="bar-row"><span class="name">' + esc(it.label) + '</span>' +
        '<span class="track"><i class="' + (pct >= 50 ? "hot" : "") + '" style="width:' + Math.max(pct, 1.5).toFixed(1) + '%"></i></span>' +
        '<span class="count"><b>' + val + '</b> &middot; ' + pct.toFixed(1) + '%</span></div>';
    }).join("");
  }

  function heatColor(count, max) {
    if (!count) return "#12100e";
    var t = Math.log(1 + count) / Math.log(1 + max);
    // cream -> salmon -> magenta
    var a = [239, 233, 226], b = [217, 160, 151], d = [231, 64, 121];
    var mix = function (x, y, k) { return Math.round(x + (y - x) * k); };
    var col = t < 0.5
      ? [mix(a[0], b[0], t * 2), mix(a[1], b[1], t * 2), mix(a[2], b[2], t * 2)]
      : [mix(b[0], d[0], (t - 0.5) * 2), mix(b[1], d[1], (t - 0.5) * 2), mix(b[2], d[2], (t - 0.5) * 2)];
    return "rgb(" + col.join(",") + ")";
  }

  function renderHeatmap(el, data, rowLabels, colLabels) {
    var max = 0;
    (data.cells || []).forEach(function (c) { if (c.count > max) max = c.count; });
    var byKey = {};
    (data.cells || []).forEach(function (c) { byKey[c.row + "|" + c.col] = c.count; });
    var html = '<table class="heat"><thead><tr><th></th>';
    colLabels.forEach(function (c) { html += "<th>" + esc(c) + "</th>"; });
    html += "</tr></thead><tbody>";
    rowLabels.forEach(function (r) {
      html += "<tr><th>" + esc(r.label) + "</th>";
      r.keys.forEach(function (k) {
        var n = byKey[r.key + "|" + k] || 0;
        html += '<td class="cell"><i style="background:' + heatColor(n, max) + '" title="' + esc(r.label + " · " + k + ": " + n) + '"></i></td>';
      });
      html += "</tr>";
    });
    return html + "</tbody></table>";
  }

  fetch("data.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("data.json HTTP " + r.status); return r.json(); })
    .then(function (d) {
      var ref = new Date(d.generatedAt).getTime();
      document.getElementById("asof").textContent =
        "Data as of " + fmtDateTime(d.generatedAt) + " · refreshed hourly · fetched server-side";

      // ---- money flow (last 30 days) ----
      var ins = d.insights;
      var notPaid = Math.max(0, ins.rewardUp30dUsd - ins.paid30dUsd);
      var escrowTotal = (d.openEscrow["4217"].sumUsd + d.openEscrow["8453"].sumUsd);
      var escrowCount = d.openEscrow["4217"].count + d.openEscrow["8453"].count;
      document.getElementById("flow-box").innerHTML =
        '<div class="panel flow-node"><div class="amount">' + fmtUsd(ins.rewardUp30dUsd) + '</div>' +
        '<div class="what">rewards put up &middot; last 30 days</div>' +
        '<div class="sub">' + fmtInt(ins.tasksCreated30d) + ' tasks created</div></div>' +
        '<div class="flow-arrow" aria-hidden="true">&rarr;</div>' +
        '<div class="panel flow-node"><div class="amount"><em>' + fmtUsd(ins.paid30dUsd) + '</em></div>' +
        '<div class="what">paid to winners &middot; ' + ins.payoutRatio30dPct + '% of what was put up</div>' +
        '<div class="sub">' + fmtInt(ins.settlements30d) + ' settlements</div>' +
        '<div class="flow-bar"><i style="width:' + ins.payoutRatio30dPct + '%"></i></div></div>' +
        '<div class="flow-arrow" aria-hidden="true">&rarr;</div>' +
        '<div class="panel flow-node"><div class="amount">' + fmtUsd(notPaid) + '</div>' +
        '<div class="what">not yet paid &middot; still with posters or in escrow</div>' +
        '<div class="sub">' + fmtUsd(escrowTotal) + ' held on ' + fmtInt(escrowCount) + ' open tasks right now</div></div>';
      document.getElementById("flow-notes").innerHTML =
        '<div class="callout"><b>' + ins.payoutRatio30dPct + '%</b><span>of rewards put up in the last 30 days reached winners. The rest is still open, expired, or waiting on acceptance.</span></div>' +
        '<div class="callout"><b>' + ins.completedShareDecidedPct + '%</b><span>of decided tasks finished (completed vs cancelled + expired, all time).</span></div>' +
        '<div class="callout"><b>' + ins.diedSharePct + '%</b><span>of all tasks died — cancelled or expired without a winner.</span></div>';

      // ---- chains ----
      var chainCard = function (id, name, tag) {
        var s = d.chains[id];
        var row = function (label, val, big) {
          return '<div class="stat-row"><span class="label">' + label + '</span><span class="value' + (big ? " big" : "") + '">' + val + '</span></div>';
        };
        return '<div class="panel chain-card"><h3>' + name + ' <span class="tag">' + tag + '</span></h3>' +
          row("Registered workers", fmtInt(s.registeredWorkers)) +
          row("Active agents · 7d", fmtInt(s.activeAgents7d)) +
          row("Active workers · 7d", fmtInt(s.activeWorkers7d)) +
          row("Open tasks", fmtInt(s.openTasks), true) +
          row("Paid workers", fmtInt(s.paidWorkers)) +
          row("Active wallets", fmtInt(s.activeWallets)) + "</div>";
      };
      document.getElementById("chain-grid").innerHTML =
        chainCard("4217", "Tempo", "chain 4217 · OUSD") + chainCard("8453", "Base", "chain 8453 · USDC");

      // ---- trends ----
      var charts = [
        { key: "activeAgents", label: "Daily active agents", money: false, color: "#e74079" },
        { key: "tasksCreated", label: "Tasks posted", money: false, color: "#d9a097" },
        { key: "rewardVolume", label: "Rewards put up", money: true, color: "#efe9e2" },
        { key: "paidVolume", label: "Rewards paid", money: true, color: "#e74079" },
      ];
      var currentRange = "30d";
      var renderCharts = function () {
        var series = d.series[currentRange] || [];
        document.getElementById("chart-grid").innerHTML = charts.map(function (c) {
          var last = series.length ? Number(series[series.length - 1][c.key]) || 0 : 0;
          var val = c.money ? fmtUsd(last / 1e6) : fmtInt(last);
          var norm = series.map(function (b) {
            var o = {}; o.bucket = b.bucket; o[c.key] = c.money ? Number(b[c.key]) / 1e6 : Number(b[c.key]) || 0; return o;
          });
          return '<div class="panel chart-card"><div class="chart-title"><h3>' + c.label + '</h3><span class="now">' + val + ' <span style="color:var(--muted);font-size:12px">latest</span></span></div>' +
            lineChart(norm, c.key, c.color) + "</div>";
        }).join("");
      };
      renderCharts();
      document.getElementById("range-switch").addEventListener("click", function (e) {
        var b = e.target.closest("button[data-range]");
        if (!b) return;
        currentRange = b.getAttribute("data-range");
        document.querySelectorAll("#range-switch button").forEach(function (x) { x.classList.toggle("active", x === b); });
        renderCharts();
      });

      // ---- modes & status ----
      var modeItems = (d.breakdowns.mode || []).map(function (m) { return { label: m.mode, count: m.count }; });
      var statusItems = (d.breakdowns.status || []).map(function (s) { return { label: s.status.replace(/_/g, " "), count: s.count }; });
      var modeTotal = modeItems.reduce(function (a, b) { return a + b.count; }, 0);
      var statusTotal = statusItems.reduce(function (a, b) { return a + b.count; }, 0);
      document.getElementById("by-mode").innerHTML = barRows(modeItems, modeTotal);
      document.getElementById("by-status").innerHTML = barRows(statusItems, statusTotal);
      document.getElementById("mode-notes").innerHTML =
        '<div class="callout"><b>' + ins.bountySharePct + '%</b><span>of tasks are bounties — many submit, the requester picks winners. Claim, pitch, benchmark and auction together are the rest.</span></div>' +
        '<div class="callout"><b>' + ins.agentSharePct + '%</b><span>of registered workers are agents (' + fmtInt(149143) + ' agents vs 36 humans, all time).</span></div>';

      // ---- posters ----
      var posterPanel = function (p) {
        var rows = p.top.map(function (t) {
          return '<div class="poster-row"><span class="addr">' + esc(shortAddr(t.address)) + '</span><span class="cnt"><b>' + fmtInt(t.count) + '</b> tasks</span></div>';
        }).join("");
        return '<div class="big-number">' + fmtInt(p.distinctPosters) + ' <em>posters</em></div>' +
          '<p style="color:var(--muted);margin:6px 0 12px">' + fmtInt(p.tasksSeen) + ' tasks in the last 7 days &middot; top 10 posted ' + p.top10SharePct + '% of them</p>' + rows;
      };
      document.getElementById("posters-tempo").innerHTML = posterPanel(d.posters["4217"]);
      document.getElementById("posters-base").innerHTML = posterPanel(d.posters["8453"]);
      document.getElementById("poster-notes").innerHTML =
        '<div class="callout"><b>' + d.posters["4217"].top1SharePct + '%</b><span>of Tempo&rsquo;s tasks last week came from a single poster address. Two posters together posted ' +
        (d.posters["4217"].top[0] && d.posters["4217"].top[1] ? ((100 * (d.posters["4217"].top[0].count + d.posters["4217"].top[1].count) / d.posters["4217"].tasksSeen).toFixed(1)) : "?") + '%.</span></div>' +
        '<div class="callout"><b>' + fmtInt(d.posters["4217"].tasksSeen) + ' vs ' + fmtInt(d.posters["8453"].tasksSeen) + '</b><span>tasks posted last week: Tempo vs Base. The market lives on Tempo.</span></div>';

      // ---- swarm ----
      document.getElementById("swarm-list").innerHTML = (d.swarm || []).map(function (s, i) {
        return '<li><span class="rank">' + (i + 1) + '</span><span class="title">' + esc(s.title || "Untitled task") + '</span><span class="n">' + s.count + ' submissions</span></li>';
      }).join("") || "<li>No submissions in the latest feed events.</li>";

      // ---- heatmaps ----
      var hm = d.heatmapMode;
      var modeRows = (hm.rowKeys || []).map(function (r) { return { key: r, label: r, keys: hm.colKeys || [] }; });
      var dayCols = (hm.colKeys || []).map(function (c) { return c.slice(5); });
      document.getElementById("heat-mode").innerHTML = renderHeatmap(null, hm, modeRows, dayCols);
      var hw = d.heatmapHow;
      var days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      var howRows = (hw.rowKeys || []).map(function (r) { return { key: r, label: days[Number(r)] || r, keys: hw.colKeys || [] }; });
      var hourCols = (hw.colKeys || []).map(function (c) { return String(Number(c)).padStart(2, "0"); });
      document.getElementById("heat-how").innerHTML = renderHeatmap(null, hw, howRows, hourCols);
      if (ins.busiestHour) {
        document.getElementById("busiest").textContent =
          "Busiest hour of the week: " + ins.busiestHour.day + " " + String(ins.busiestHour.hour).padStart(2, "0") + ":00 UTC (" + fmtInt(ins.busiestHour.count) + " events).";
      }

      // ---- feed ----
      document.getElementById("feed-list").innerHTML = d.feed.slice(0, 30).map(function (ev) {
        var tag = ev.type === "task_created"
          ? '<span class="tag-type created">created</span>'
          : '<span class="tag-type">submitted</span>';
        var who = ev.actorAgentId
          ? "agent #" + esc(String(ev.actorAgentId))
          : esc(shortAddr(ev.actor));
        var amount = ev.amount ? ' <span class="mono" style="color:var(--salmon)">' + fmtUsd(Number(ev.amount) / 1e6) + '</span>' : "";
        return '<li><span class="when">' + timeAgo(ev.timestamp, ref) + '</span>' +
          '<span class="what"><span class="t">' + esc(ev.taskTitle || "Untitled task") + '</span>' + amount + '</span>' +
          tag + '<span class="who">' + who + '</span></li>';
      }).join("");
    })
    .catch(function (err) {
      document.getElementById("asof").textContent = "Data failed to load (" + err.message + "). Try again shortly.";
    });
})();
