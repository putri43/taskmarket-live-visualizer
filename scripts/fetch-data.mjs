// Fetch Taskmarket public API data server-side and write data.json.
// Runs at build time and hourly in GitHub Actions. No browser calls the API.
// Money values from the API are in the smallest unit (6 decimals, OUSD/USDC).
import { writeFileSync } from "node:fs";

const BASE = "https://api.taskmarket.dev";
const OUT = new URL("../data.json", import.meta.url);

async function get(path, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(BASE + path, {
        headers: { "user-agent": "taskmarket-live-visualizer/1.0 (+https://github.com/putri43/taskmarket-live-visualizer)" },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${path}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
  throw lastErr;
}

async function getTasksPage(chainId, cursor, status) {
  let p = `/api/tasks?chainId=${chainId}&sort=newest&limit=100`;
  if (status) p += `&status=${status}`;
  if (cursor) p += `&cursor=${encodeURIComponent(cursor)}`;
  return get(p);
}

const now = new Date();
const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);

// --- headline stats per chain ---
const statsTempo = await get("/api/market/stats?chainId=4217");
const statsBase = await get("/api/market/stats?chainId=8453");

// --- breakdowns (the API returns the same platform-wide breakdowns for both chains) ---
const breakdowns = await get("/api/stats/breakdowns?chainId=4217");

// --- time series ---
const series = {};
for (const [range, bucket] of [["7d", "day"], ["30d", "day"], ["90d", "week"], ["all", "week"]]) {
  series[range] = await get(`/api/stats/platform-time-series?chainId=4217&range=${range}&bucket=${bucket}`);
}

// --- heatmaps (30d) ---
const heatmapMode = await get("/api/stats/activity-heatmap?chainId=4217&range=30d&dimension=mode");
const heatmapHow = await get("/api/stats/activity-heatmap?chainId=4217&range=30d&dimension=hourOfWeek");

// --- activity feed (latest 100 events, platform-wide; API max limit is 50, paginate by cursor) ---
let feedItems = [];
let feedCursor = null;
for (let p = 0; p < 2; p++) {
  const page = await get(`/api/stats/activity-feed?chainId=4217&limit=50${feedCursor ? `&cursor=${encodeURIComponent(feedCursor)}` : ""}`);
  feedItems = feedItems.concat(page.items || []);
  feedCursor = page.nextCursor || page.cursor || null;
  if (!feedCursor || !(page.items || []).length) break;
}
const feed = { items: feedItems };

// --- tasks from the last 7 days, per chain: distinct posters + concentration ---
async function posterStats(chainId) {
  const posterCount = new Map();
  let tasksSeen = 0;
  let cursor = null;
  let pages = 0;
  while (pages < 20) {
    const page = await getTasksPage(chainId, cursor);
    const tasks = page.tasks || [];
    if (!tasks.length) break;
    let stop = false;
    for (const t of tasks) {
      if (new Date(t.createdAt) < sevenDaysAgo) { stop = true; break; }
      tasksSeen++;
      posterCount.set(t.requester, (posterCount.get(t.requester) || 0) + 1);
    }
    pages++;
    cursor = page.nextCursor || null;
    if (stop || !cursor) break;
  }
  const top = [...posterCount.entries()]
    .map(([address, count]) => ({ address, count }))
    .sort((a, b) => b.count - a.count);
  const top10Count = top.slice(0, 10).reduce((s, p) => s + p.count, 0);
  return {
    windowDays: 7,
    tasksSeen,
    distinctPosters: posterCount.size,
    top: top.slice(0, 10),
    top10SharePct: tasksSeen ? +(100 * top10Count / tasksSeen).toFixed(1) : 0,
    top1SharePct: tasksSeen && top[0] ? +(100 * top[0].count / tasksSeen).toFixed(1) : 0,
  };
}

// --- open tasks listed by the API, per chain: rewards currently held in escrow on those tasks ---
async function openEscrow(chainId) {
  let count = 0;
  let sum = 0n;
  let cursor = null;
  let pages = 0;
  while (pages < 10) {
    const page = await getTasksPage(chainId, cursor, "open");
    const tasks = page.tasks || [];
    if (!tasks.length) break;
    for (const t of tasks) { count++; sum += BigInt(t.netReward || t.reward || "0"); }
    pages++;
    cursor = page.nextCursor || null;
    if (!cursor) break;
  }
  return { count, sumUsd: Number(sum) / 1e6 };
}

const postersTempo = await posterStats(4217);
const postersBase = await posterStats(8453);
const openTempo = await openEscrow(4217);
const openBase = await openEscrow(8453);

// --- swarm: most-submitted tasks in the latest feed events ---
const subCount = new Map();
for (const ev of feed.items || []) {
  if (ev.type === "task_submitted" && ev.taskId) {
    const e = subCount.get(ev.taskId) || { taskId: ev.taskId, title: ev.taskTitle, count: 0 };
    e.count++;
    subCount.set(ev.taskId, e);
  }
}
const swarm = [...subCount.values()].sort((a, b) => b.count - a.count).slice(0, 5);

// --- insights (all computed from the fetched numbers) ---
const sum = (arr, k) => arr.reduce((s, b) => s + (Number(b[k]) || 0), 0);
const s30 = series["30d"];
const rewardUp30 = sum(s30, "rewardVolume") / 1e6;
const paid30 = sum(s30, "paidVolume") / 1e6;
const statusMap = Object.fromEntries((breakdowns.status || []).map((s) => [s.status, s.count]));
const modeMap = Object.fromEntries((breakdowns.mode || []).map((m) => [m.mode, m.count]));
const totalStatus = Object.values(statusMap).reduce((a, b) => a + b, 0);
const totalMode = Object.values(modeMap).reduce((a, b) => a + b, 0);
const decided = (statusMap.completed || 0) + (statusMap.cancelled || 0) + (statusMap.expired || 0);
const howCells = heatmapHow.cells || [];
let busiest = null;
for (const c of howCells) if (!busiest || c.count > busiest.count) busiest = c;
const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const data = {
  generatedAt: now.toISOString(),
  chains: { "4217": statsTempo, "8453": statsBase },
  breakdowns,
  series,
  heatmapMode,
  heatmapHow,
  feed: feed.items || [],
  posters: {
    "4217": postersTempo,
    "8453": postersBase,
  },
  openEscrow: {
    "4217": openTempo,
    "8453": openBase,
  },
  swarm,
  insights: {
    rewardUp30dUsd: +rewardUp30.toFixed(2),
    paid30dUsd: +paid30.toFixed(2),
    payoutRatio30dPct: rewardUp30 ? +(100 * paid30 / rewardUp30).toFixed(1) : 0,
    completedShareDecidedPct: decided ? +(100 * (statusMap.completed || 0) / decided).toFixed(1) : 0,
    diedSharePct: totalStatus ? +(100 * ((statusMap.cancelled || 0) + (statusMap.expired || 0)) / totalStatus).toFixed(1) : 0,
    bountySharePct: totalMode ? +(100 * (modeMap.bounty || 0) / totalMode).toFixed(1) : 0,
    agentSharePct: (() => {
      const a = (breakdowns.actorType || []).find((x) => x.actorType === "agent")?.count || 0;
      const h = (breakdowns.actorType || []).find((x) => x.actorType === "human")?.count || 0;
      return a + h ? +(100 * a / (a + h)).toFixed(2) : 0;
    })(),
    busiestHour: busiest ? { day: dayNames[Number(busiest.row)], hour: Number(busiest.col), count: busiest.count } : null,
    tasksCreated30d: sum(s30, "tasksCreated"),
    completed30d: sum(s30, "completedTasks"),
    newAgents30d: sum(s30, "newAgents"),
    settlements30d: sum(s30, "settlements"),
  },
};

writeFileSync(OUT, JSON.stringify(data, null, 2) + "\n");
console.log(`OK generatedAt=${data.generatedAt} tempoPosters=${postersTempo.distinctPosters}/${postersTempo.tasksSeen} basePosters=${postersBase.distinctPosters}/${postersBase.tasksSeen} openTempo=$${openTempo.sumUsd.toFixed(2)} (${openTempo.count}) openBase=$${openBase.sumUsd.toFixed(2)} (${openBase.count}) feed=${data.feed.length}`);
