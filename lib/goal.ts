// The goal maths behind /ugc/goal: how many posts (and days) can be missed before
// the monthly goal slips, the batch-filming plan that keeps the weekly quota, and
// the reading of a Social analytics report (TikTok Studio / Instagram Insights
// numbers that the Claude in Chrome agent copies) into what to improve.
// Nothing personal is stored here: the goal and every number are typed in on the
// site and saved in the browser.

import { DARE_BASE_PAY, DARE_CPM, DARE_MAX, DARE_UNLOCK, EASY, PER_DAY, PLAN_DAYS, THECAL_ALL, dayCards, median, payFor, variant, type PlanCard } from "./dare";

// ---------------------------------------------------------------- miss budget

/** thecal.mp3's 48 reels on the same campaign: what one post paid on average */
export const BENCH_PAY = THECAL_ALL.reduce((s, r) => s + payFor(r[1]), 0) / THECAL_ALL.length;

export type MissInput = {
  /** monthly goal in dollars */
  goal: number;
  /** money from other campaigns this month (Cluely, Polifly…) */
  other: number;
  /** already earned toward this month's goal */
  earned: number;
  /** posts a day the campaign allows (Dare: 7) */
  perDay: number;
  /** days left to post */
  days: number;
  /** what one post pays on average, the ones that don't clear 500 views included */
  payPerPost: number;
  /** extra posts to keep in hand for slow weeks, as a share (0.1 = 10%) */
  cushion: number;
};

export function missBudget(i: MissInput) {
  const need = Math.max(0, i.goal - i.other - i.earned);
  const slots = Math.max(0, Math.round(i.days * i.perDay));
  const postsNeeded = need === 0 ? 0 : i.payPerPost > 0 ? Math.ceil(need / i.payPerPost) : Infinity;
  const safeNeeded = need === 0 ? 0 : i.payPerPost > 0 ? Math.ceil((need * (1 + i.cushion)) / i.payPerPost) : Infinity;
  const spare = slots - postsNeeded;
  const safeSpare = slots - safeNeeded;
  const perDay = Math.max(1, i.perDay);
  return {
    need,
    slots,
    postsNeeded,
    safeNeeded,
    /** posts that can be missed and still just reach the goal */
    spare,
    /** whole days that can be missed */
    spareDays: spare > 0 ? Math.floor(spare / perDay) : 0,
    safeSpare,
    safeDays: safeSpare > 0 ? Math.floor(safeSpare / perDay) : 0,
    /** the pay per post at which every slot has to be used */
    breakEven: slots ? need / slots : Infinity,
    /** posts per week the goal needs */
    weekly: isFinite(postsNeeded) && i.days > 0 ? Math.ceil(postsNeeded / (i.days / 7)) : Infinity,
    /** if short: more posts a day it would take at this pay */
    shortPerDay: spare < 0 && i.days > 0 && isFinite(spare) ? Math.ceil(-spare / i.days) : 0,
  };
}

/** average views a qualifying video needs to pay `pay` dollars */
export function viewsFor(pay: number) {
  if (pay <= DARE_BASE_PAY) return DARE_UNLOCK;
  return Math.round(((Math.min(pay, DARE_MAX) - DARE_BASE_PAY) / DARE_CPM) * 1000);
}

// ---------------------------------------------------------------- batch filming

type Setup = { key: string; name: string; how: string; setupMin: number; perTake: number; ids: string[] };

/** the 7 daily scripts grouped by what has to be set up to film them */
export const SETUPS: Setup[] = [
  { key: "lockin", name: "Lock-in hook clips", how: "Phone on a tripod, trending sound in your ear. Only the 2-second hook clip is new: change shirt or light between takes. The rest is your master edit.", setupMin: 5, perTake: 1.5, ids: ["e1", "e2"] },
  { key: "laptop", name: "Behind the laptop", how: "Open laptop with a YouTube Kids channel on screen, no talking. Film yourself, then the screen with a pen pointing.", setupMin: 5, perTake: 4, ids: ["e3"] },
  { key: "split", name: "Split screen + screen recording", how: "Laptop side-on for the typing shots, webcam and stopwatch for the speedrun. Screen-record Dare once per take.", setupMin: 5, perTake: 5.5, ids: ["e4", "e5"] },
  { key: "talk", name: "Talking head + green screen", how: "Same outfit and light for every take, marker or pen in hand. Read the hook, then the script; screenshots go on in the edit.", setupMin: 10, perTake: 6, ids: ["e6", "e7"] },
];
const OTHER: Setup = { key: "other", name: "One-off formats", how: "Each needs its own set-up; film them last.", setupMin: 5, perTake: 8, ids: [] };
export const setupOf = (id: string) => SETUPS.find((s) => s.ids.includes(id)) ?? OTHER;

/** filming days and which days each one feeds (0 = Sunday … 6 = Saturday) */
export const PATTERNS: Record<"1" | "2" | "3", { film: number; covers: number[] }[]> = {
  "1": [{ film: 2, covers: [3, 4, 5, 6, 0, 1, 2] }],
  "2": [
    { film: 2, covers: [3, 4, 5] },
    { film: 4, covers: [6, 0, 1, 2] },
  ],
  "3": [
    { film: 1, covers: [2, 3] },
    { film: 3, covers: [4, 5] },
    { film: 5, covers: [6, 0, 1] },
  ],
};
export const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const z = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
export const fromYmd = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
};
export const plusDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayIndex = (start: string, d: Date) => Math.round((d.getTime() - fromYmd(start).getTime()) / 864e5);

export type Take = { card: PlanCard; date: Date; hook: string; letter: string; bank: boolean };
export type Session = { date: Date; covers: Date[]; bank: number; groups: { setup: Setup; takes: Take[]; minutes: number }[]; posts: number; minutes: number };

/** the next `count` filming sessions from `today`, with every take written out */
export function sessions(today: Date, pattern: keyof typeof PATTERNS, planStart: string, bankDays: number, count = 2): Session[] {
  const pat = PATTERNS[pattern];
  const out: Session[] = [];
  for (let k = 0; k < 14 && out.length < count; k++) {
    const d = plusDays(today, k);
    const p = pat.find((x) => x.film === d.getDay());
    if (!p) continue;
    let covers: Date[] = [];
    for (let j = 1; j <= 7 && covers.length < p.covers.length; j++) {
      const c = plusDays(d, j);
      if (p.covers.includes(c.getDay())) covers.push(c);
    }
    // the first session also films the bank: posts ready for days that go wrong
    const regular = covers.length;
    if (out.length === 0 && bankDays > 0) {
      const last = covers[covers.length - 1] ?? d;
      for (let b = 1; b <= bankDays; b++) covers.push(plusDays(last, b));
    }
    const takes: Take[] = [];
    for (const [ci, c] of covers.entries()) {
      const di = dayIndex(planStart, c);
      const inPlan = di >= 0 && di < PLAN_DAYS;
      const cards = inPlan ? dayCards(di) : EASY;
      const vd = inPlan ? di : ((di % PLAN_DAYS) + PLAN_DAYS) % PLAN_DAYS;
      for (const card of cards.slice(0, PER_DAY)) {
        const v = variant(card, vd);
        takes.push({ card, date: c, hook: v.hook, letter: v.letter, bank: ci >= regular });
      }
    }
    const byKey = new Map<string, Take[]>();
    for (const t of takes) {
      const s = setupOf(t.card.id);
      byKey.set(s.key, [...(byKey.get(s.key) || []), t]);
    }
    const groups = [...SETUPS, OTHER]
      .filter((s) => byKey.has(s.key))
      .map((s) => {
        const ts = byKey.get(s.key)!;
        return { setup: s, takes: ts, minutes: Math.round(s.setupMin + ts.length * s.perTake) };
      });
    out.push({ date: d, covers: covers.slice(0, regular), bank: covers.length - regular, groups, posts: takes.length, minutes: groups.reduce((a, g) => a + g.minutes, 0) });
  }
  return out;
}

export function shotList(s: Session) {
  const day = (d: Date) => d.toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short" });
  const lines = [
    `Filming ${day(s.date)}: ${s.posts} videos for ${s.covers.map(day).join(", ")}${s.bank ? ` + ${s.bank} bank day${s.bank > 1 ? "s" : ""}` : ""} (about ${Math.round(s.minutes / 6) / 10} h)`,
    "",
  ];
  s.groups.forEach((g, i) => {
    lines.push(`${i + 1}. ${g.setup.name} (${g.takes.length} takes, ~${g.minutes} min)`, `   ${g.setup.how}`);
    for (const t of g.takes) lines.push(`   [ ] ${t.bank ? "Bank" : day(t.date)} · ${t.card.name} · hook ${t.letter}: "${t.hook}"`);
    lines.push("");
  });
  return lines.join("\n");
}

// ---------------------------------------------------------------- social analytics

export type SocialVideo = {
  platform: string;
  account: string;
  url: string;
  posted: string;
  hook: string;
  script: string;
  length: number | null;
  views: number;
  avgWatch: number | null;
  fullWatch: number | null;
  skipRate: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  follows: number | null;
  forYou: number | null;
};
export type SocialAccount = { platform: string; handle: string; followers: number | null; views: number | null; profileViews: number | null };
export type SocialReport = { period: string; saved: string; accounts: SocialAccount[]; videos: SocialVideo[] };

/** "4.2K", "1,234", "18%", "6.1s" → number */
export function num(v: unknown): number | null {
  if (typeof v === "number") return isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/,/g, "").replace(/[%s]$/i, "");
  const m = s.match(/^(-?\d+(?:\.\d+)?)\s*([kmb])?$/i);
  if (!m) return null;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] || "").toLowerCase() as "k" | "m" | "b"] ?? 1;
  return parseFloat(m[1]) * mult;
}
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
/** a share given as 0.18 or 18 → 18 */
const pctNum = (v: unknown) => {
  const n = num(v);
  return n == null ? null : n > 0 && n <= 1 && !String(v).includes("%") ? n * 100 : n;
};

/** reads the agent's JSON (or a bare list of videos); throws with a plain message */
export function parseReport(text: string): SocialReport {
  const start = text.indexOf("{"), arr = text.indexOf("[");
  let raw: unknown;
  try {
    raw = JSON.parse(text.trim());
  } catch {
    const from = arr >= 0 && (start < 0 || arr < start) ? arr : start;
    const to = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
    if (from < 0 || to <= from) throw new Error("That isn't the report: paste the JSON block the Social analytics agent wrote.");
    try {
      raw = JSON.parse(text.slice(from, to + 1));
    } catch {
      throw new Error("The JSON doesn't read. Copy the whole block, from the first { to the last }.");
    }
  }
  const o = (Array.isArray(raw) ? { videos: raw } : raw) as Record<string, unknown>;
  const list = Array.isArray(o?.videos) ? (o.videos as Record<string, unknown>[]) : Array.isArray(o?.items) ? (o.items as Record<string, unknown>[]) : null;
  if (!list) throw new Error('No "videos" list in it. Ask the agent for the report again.');
  const videos: SocialVideo[] = list
    .filter((v) => v && typeof v === "object")
    .map((v) => ({
      platform: /insta|ig|reel/i.test(str(v.platform)) ? "Instagram" : /you ?tube|shorts/i.test(str(v.platform)) ? "YouTube" : "TikTok",
      account: str(v.account) || str(v.handle),
      url: str(v.url) || str(v.link),
      posted: str(v.posted) || str(v.date),
      hook: str(v.hook) || str(v.caption) || str(v.title),
      script: str(v.script) || str(v.format),
      length: num(v.length),
      views: num(v.views) ?? 0,
      avgWatch: num(v.avgWatch),
      fullWatch: pctNum(v.fullWatch),
      skipRate: pctNum(v.skipRate),
      likes: num(v.likes),
      comments: num(v.comments),
      shares: num(v.shares),
      saves: num(v.saves),
      follows: num(v.follows),
      forYou: pctNum(v.forYou),
    }))
    .filter((v) => v.views >= 0);
  if (!videos.length) throw new Error("The report has no videos in it.");
  const accounts: SocialAccount[] = Array.isArray(o.accounts)
    ? (o.accounts as Record<string, unknown>[]).map((a) => ({ platform: str(a.platform), handle: str(a.handle) || str(a.account), followers: num(a.followers), views: num(a.views), profileViews: num(a.profileViews) }))
    : [];
  return { period: str(o.period) || "", saved: "", accounts, videos };
}

export type Finding = { level: "fix" | "try" | "good"; area: string; title: string; detail: string; evidence: string };
export type Group = { label: string; value: number; sub: string; n: number };

const mid = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null && isFinite(x));
  return v.length ? median(v) : null;
};
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
const fmtK = (n: number) => (n >= 1e6 ? +(n / 1e6).toFixed(1) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "K" : n >= 1e3 ? +(n / 1e3).toFixed(1) + "K" : String(Math.round(n)));
const p0 = (n: number) => Math.round(n) + "%";

function groupBy(vs: SocialVideo[], key: (v: SocialVideo) => string, min = 2): Group[] {
  const m = new Map<string, SocialVideo[]>();
  for (const v of vs) {
    const k = key(v);
    if (k) m.set(k, [...(m.get(k) || []), v]);
  }
  return [...m.entries()]
    .filter(([, g]) => g.length >= min)
    .map(([label, g]) => ({ label, n: g.length, value: median(g.map((v) => v.views)), sub: `${g.length} videos · ${p0((g.filter((v) => v.views >= DARE_UNLOCK).length / g.length) * 100)} cleared 500` }))
    .sort((a, b) => b.value - a.value);
}

const hourOf = (s: string) => {
  const m = s.match(/[T ](\d{1,2}):\d{2}/);
  return m ? Number(m[1]) : null;
};
export const SLOTS: [string, number, number][] = [
  ["Morning 6–11", 6, 11],
  ["Midday 12–16", 12, 16],
  ["Evening 17–21", 17, 21],
  ["Late 22–5", 22, 29],
];
const slotOf = (h: number | null) => {
  if (h == null) return "";
  const hh = h < 6 ? h + 24 : h;
  return SLOTS.find(([, a, b]) => hh >= a && hh <= b)?.[0] ?? "";
};

/** turns the numbers into what to change, strongest problems first */
export function analyse(r: SocialReport) {
  const vs = r.videos;
  const views = vs.map((v) => v.views);
  const med = median(views);
  const cleared = vs.filter((v) => v.views >= DARE_UNLOCK).length;
  const pay = vs.reduce((s, v) => s + payFor(v.views), 0) / vs.length;
  const ret = mid(vs.map((v) => (v.avgWatch != null && v.length ? Math.min(100, (v.avgWatch / v.length) * 100) : null)));
  const full = mid(vs.map((v) => v.fullWatch));
  const skip = mid(vs.map((v) => v.skipRate));
  const fy = mid(vs.filter((v) => v.platform === "TikTok").map((v) => v.forYou));
  const totalViews = sum(views);
  const per1k = (xs: (number | null)[]) => {
    const have = vs.filter((_, i) => xs[i] != null);
    const tv = sum(have.map((v) => v.views));
    return have.length && tv ? (sum(xs) / tv) * 1000 : null;
  };
  const comments1k = per1k(vs.map((v) => v.comments));
  const shareSave1k = per1k(vs.map((v) => (v.shares == null && v.saves == null ? null : (v.shares ?? 0) + (v.saves ?? 0))));
  const follows1k = per1k(vs.map((v) => v.follows));
  const er = (() => {
    const have = vs.filter((v) => v.likes != null);
    const tv = sum(have.map((v) => v.views));
    return have.length && tv ? (sum(have.map((v) => (v.likes ?? 0) + (v.comments ?? 0) + (v.shares ?? 0))) / tv) * 100 : null;
  })();

  const byScript = groupBy(vs, (v) => v.script);
  const byTime = groupBy(vs, (v) => slotOf(hourOf(v.posted)));
  const byPlatform = groupBy(vs, (v) => v.platform, 1);
  const byAccount = groupBy(vs, (v) => v.account, 2);
  const byLength = groupBy(vs, (v) => (v.length == null ? "" : v.length < 15 ? "Under 15s" : v.length < 30 ? "15–29s" : "30s and over"));
  const sorted = [...vs].sort((a, b) => b.views - a.views);
  const top = sorted.slice(0, Math.min(3, Math.ceil(vs.length / 4)));
  const bottom = sorted.slice(-Math.min(3, Math.floor(vs.length / 4))).reverse();

  const f: Finding[] = [];
  const lowShare = (vs.length - cleared) / vs.length;
  if (lowShare > 0.3)
    f.push({
      level: "fix", area: "Reach",
      title: `${p0(lowShare * 100)} of your videos don't reach 500 views, so they pay nothing`,
      detail: "Every post under 500 views is a missed post as far as the goal is concerned. Usual causes: the same file reposted (change the first 2 seconds, the caption and the sound every time), posting into a dead hour, or a cold account. Fix the hook first, then post in your best time slot below.",
      evidence: `${vs.length - cleared} of ${vs.length} under ${DARE_UNLOCK} views · median ${fmtK(med)}`,
    });
  else f.push({ level: "good", area: "Reach", title: `${p0((cleared / vs.length) * 100)} of your videos clear 500 views`, detail: "Your posts unlock the base pay reliably. The money now is in pushing the average up with better hooks and more breakouts.", evidence: `median ${fmtK(med)} views` });

  if (ret != null) {
    if (ret < 40) f.push({ level: "fix", area: "Hook", title: `People watch only ${p0(ret)} of each video on average`, detail: "They leave in the first seconds. Show the result (the dollar figure, the finished video) in the first second, put the hook on screen in 6 words or fewer, cut the first half-second of dead air and start mid-movement.", evidence: `median average watch time ${p0(ret)} of the length` });
    else if (ret >= 60) f.push({ level: "good", area: "Hook", title: `Strong hold: ${p0(ret)} of each video watched on average`, detail: "Your openings work. Keep the hook style of your top videos below and spend the effort on reach and posting time.", evidence: `median average watch ${p0(ret)}` });
    else f.push({ level: "try", area: "Hook", title: `Average watch ${p0(ret)}: room to tighten`, detail: "Test hook B against hook A on the same clip and keep the one with the longer watch time. Faster cuts in the first 3 seconds usually help.", evidence: `median average watch ${p0(ret)}` });
  }
  if (skip != null && skip > 50) f.push({ level: "fix", area: "Hook", title: `Instagram skip rate ${p0(skip)}`, detail: "More than half of viewers swipe past in the first 3 seconds. Open on movement or the payoff, not on a still or a logo.", evidence: `median skip rate ${p0(skip)}` });
  if (full != null) {
    if (full < 15) f.push({ level: "fix", area: "Length", title: `Only ${p0(full)} watch to the end`, detail: "Cut the middle: one step per beat, no repeats, under 15 seconds where the format allows. Endings that loop back to the first frame raise rewatches.", evidence: `median full-watch ${p0(full)}` });
    else if (full >= 30) f.push({ level: "good", area: "Length", title: `${p0(full)} watch to the end`, detail: "Your pacing holds. Longer formats are an option if they let you show more of the result.", evidence: `median full-watch ${p0(full)}` });
  }
  if (byLength.length >= 2) {
    const [b, w] = [byLength[0], byLength[byLength.length - 1]];
    if (b.value > w.value * 1.5) f.push({ level: "try", area: "Length", title: `${b.label} videos get ${(b.value / Math.max(1, w.value)).toFixed(1)}× the views of ${w.label.toLowerCase()}`, detail: `Film more at ${b.label.toLowerCase()} and cut the ${w.label.toLowerCase()} ones down.`, evidence: `median ${fmtK(b.value)} vs ${fmtK(w.value)}` });
  }
  if (fy != null && fy < 60) f.push({ level: "fix", area: "Distribution", title: `Only ${p0(fy)} of TikTok views come from For You`, detail: "TikTok isn't pushing these to new people. Stop posting near-identical files, vary sounds and captions, keep each account in one niche, and check the account isn't restricted (TikTok Studio → account status).", evidence: `median For You share ${p0(fy)}` });
  if (comments1k != null && comments1k < 1) f.push({ level: "fix", area: "Call to action", title: `${comments1k.toFixed(1)} comments per 1,000 views`, detail: 'Say the call to action out loud and put it on screen: "Comment \'link\' and I\'ll send it over." Pin a comment and reply to the first few fast: comments push the video further.', evidence: `${fmtK(sum(vs.map((v) => v.comments)))} comments on ${fmtK(totalViews)} views` });
  if (shareSave1k != null && shareSave1k < 2) f.push({ level: "try", area: "Value", title: `${shareSave1k.toFixed(1)} shares and saves per 1,000 views`, detail: "People don't keep these. Show the exact prompt or the steps on screen long enough to screenshot: saves and shares are what break a video out past its first push.", evidence: "shares + saves per 1K views" });
  if (er != null) f.push(er < 3 ? { level: "try", area: "Engagement", title: `Engagement ${er.toFixed(1)}%`, detail: "Under about 3% is low for short UGC. A question or a bold claim in the caption, and replying to comments in the first hour, lift it.", evidence: "(likes + comments + shares) ÷ views" } : { level: "good", area: "Engagement", title: `Engagement ${er.toFixed(1)}%`, detail: "People react to your videos. Keep the caption style of your top videos.", evidence: "(likes + comments + shares) ÷ views" });
  if (follows1k != null && follows1k < 0.5) f.push({ level: "try", area: "Followers", title: `${follows1k.toFixed(2)} follows per 1,000 views`, detail: 'Viewers don\'t see a reason to come back. Number your posts ("day 12 of…"), promise the result tomorrow, and pin your 3 best videos.', evidence: "follows per 1K views" });
  if (byScript.length >= 2) {
    const [b, w] = [byScript[0], byScript[byScript.length - 1]];
    if (b.value > w.value * 1.5) f.push({ level: "try", area: "Scripts", title: `"${b.label}" beats "${w.label}" ${(b.value / Math.max(1, w.value)).toFixed(1)}×`, detail: `Give "${b.label}" more of your daily slots and rework or swap "${w.label}" for an extra script.`, evidence: `median ${fmtK(b.value)} (${b.n} videos) vs ${fmtK(w.value)} (${w.n})` });
  }
  if (byTime.length >= 2) {
    const [b, w] = [byTime[0], byTime[byTime.length - 1]];
    if (b.value > w.value * 1.3) f.push({ level: "try", area: "Posting time", title: `${b.label} is your best slot`, detail: `Schedule more posts at ${b.label.toLowerCase()} and fewer at ${w.label.toLowerCase()} (your time zone). Spread them at least an hour apart.`, evidence: `median ${fmtK(b.value)} vs ${fmtK(w.value)}` });
  }
  if (byAccount.length >= 2) {
    const [b, w] = [byAccount[0], byAccount[byAccount.length - 1]];
    if (w.value < b.value / 2) f.push({ level: "try", area: "Accounts", title: `${w.label} gets under half the views of ${b.label}`, detail: `Give ${w.label} a few days of warm-up in its niche (watch, like, comment) and move its slots to ${b.label} until it recovers.`, evidence: `median ${fmtK(w.value)} vs ${fmtK(b.value)}` });
  }
  if (byPlatform.length >= 2) {
    const [b, w] = [byPlatform[0], byPlatform[byPlatform.length - 1]];
    if (b.value > w.value * 1.5) f.push({ level: "try", area: "Platform", title: `${b.label} gives you ${(b.value / Math.max(1, w.value)).toFixed(1)}× the views of ${w.label}`, detail: `Post your best hooks to ${b.label} first and cross-post to ${w.label} after.`, evidence: `median ${fmtK(b.value)} vs ${fmtK(w.value)}` });
  }
  const days = new Set(vs.map((v) => v.posted.slice(0, 10)).filter(Boolean));
  if (days.size >= 2) {
    const ds = [...days].sort();
    const span = Math.round((fromYmd(ds[ds.length - 1]).getTime() - fromYmd(ds[0]).getTime()) / 864e5) + 1;
    const gaps = span - days.size;
    if (gaps > 0) f.push({ level: gaps > 3 ? "fix" : "try", area: "Consistency", title: `${gaps} day${gaps > 1 ? "s" : ""} with no post in ${span}`, detail: "Each empty day is 7 Dare slots gone for good (the cap resets every morning). Film a bank of posts ahead and use TikTok's and Instagram's own schedulers so an off day still posts.", evidence: `posted on ${days.size} of ${span} days` });
  }
  const rank = { fix: 0, try: 1, good: 2 };
  f.sort((a, b) => rank[a.level] - rank[b.level]);

  return {
    stats: { videos: vs.length, med, cleared, pay, ret, full, skip, fy, er, comments1k, shareSave1k, follows1k, totalViews },
    findings: f,
    byScript,
    byTime,
    byPlatform,
    byAccount,
    byLength,
    top,
    bottom,
  };
}

export const REPORT_SHAPE = `{
  "bot": "social",
  "period": "last 28 days",
  "accounts": [
    { "platform": "TikTok", "handle": "@you", "followers": 1200, "views": 85000, "profileViews": 640 }
  ],
  "videos": [
    {
      "platform": "TikTok",
      "account": "@you",
      "url": "https://www.tiktok.com/@you/video/…",
      "posted": "2026-11-28T18:05",
      "hook": "the hook text on screen",
      "script": "the Plan card it was filmed from, e.g. Silent speedrun",
      "length": 14,
      "views": 4200,
      "avgWatch": 6.1,
      "fullWatch": 18,
      "skipRate": null,
      "likes": 120,
      "comments": 14,
      "shares": 6,
      "saves": 9,
      "follows": 3,
      "forYou": 82
    }
  ]
}`;
