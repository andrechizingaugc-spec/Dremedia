"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ExternalLink, Trash2 } from "lucide-react";
import { cx } from "@/components/ui";
import { BarList } from "@/components/ugc/charts";
import { usePlan, usePosted } from "@/components/ugc/plan";
import { PageHead } from "@/components/ugc/site";
import { CopyBtn, Panel, Seg, Stat, Tag, fmt } from "@/components/ugc/ui";
import { useEarnings } from "@/components/ugc/earnings";
import { agentById, agentSite } from "@/lib/agents";
import { PER_DAY, payFor } from "@/lib/dare";
import {
  BENCH_PAY,
  PATTERNS,
  WEEKDAY,
  analyse,
  fromYmd,
  missBudget,
  parseReport,
  plusDays,
  sessions,
  shotList,
  viewsFor,
  ymd,
  type Finding,
  type SocialReport,
} from "@/lib/goal";

// ---------------------------------------------------------------- saved in this browser

type PaySource = "mine" | "socials" | "bench" | "custom";
type Settings = {
  goal: number;
  perDay: number;
  monthDays: number;
  other: number;
  earned: number | null;
  mode: "month" | "rest";
  pay: PaySource | null;
  customPay: number;
  cushion: number;
  pattern: keyof typeof PATTERNS;
  bank: number;
};
const START: Settings = { goal: 7000, perDay: PER_DAY, monthDays: 30, other: 0, earned: null, mode: "month", pay: null, customPay: 40, cushion: 10, pattern: "2", bank: 1 };
const KEY = "dremedia-goal-v1";
const RKEY = "dremedia-social-v1";

function useStored<T>(key: string, start: T, merge: (raw: unknown) => T) {
  const [v, setV] = useState<T>(start);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || "null");
      if (raw != null) setV(merge(raw));
    } catch {}
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const save = (next: T) => {
    setV(next);
    try {
      if (next == null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(next));
    } catch {}
  };
  return [v, save, ready] as const;
}

const usd = (n: number, cents = false) => (isFinite(n) ? "$" + n.toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 }) : "–");
const n0 = (n: number) => (isFinite(n) ? Math.round(n).toLocaleString("en-US") : "–");
const dShort = (d: Date) => d.toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short" });

function Num({ label, value, onChange, step = 1, min = 0, hint, prefix }: { label: string; value: number; onChange: (n: number) => void; step?: number; min?: number; hint?: string; prefix?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText((t) => (Number(t) === value ? t : String(value))), [value]);
  return (
    <label className="block">
      <span className="dm-label">{label}</span>
      <div className="relative">
        {prefix && <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-dm-muted">{prefix}</span>}
        <input
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          className={cx("dm-field tabular-nums", prefix && "pl-7")}
          value={text}
          aria-label={label}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value !== "" && isFinite(n) && n >= min) onChange(n);
          }}
        />
      </div>
      {hint && <span className="mt-1 block text-[11px] leading-snug text-dm-muted">{hint}</span>}
    </label>
  );
}

const Section = ({ id, title, sub, children }: { id?: string; title: string; sub?: React.ReactNode; children: React.ReactNode }) => (
  <section id={id} className="scroll-mt-24">
    <h2 className="text-[21px] font-semibold tracking-[-0.01em]">{title}</h2>
    {sub && <p className="mb-4 mt-1 max-w-3xl text-[14px] leading-relaxed text-dm-muted">{sub}</p>}
    <div className="space-y-3">{children}</div>
  </section>
);

// ---------------------------------------------------------------- page

export default function GoalPage() {
  const [s, setS, ready] = useStored<Settings>(KEY, START, (raw) => ({ ...START, ...(raw as Partial<Settings>) }));
  const [report, setReport] = useStored<SocialReport | null>(RKEY, null, (raw) => (raw && typeof raw === "object" && Array.isArray((raw as SocialReport).videos) ? (raw as SocialReport) : null));
  const set = (p: Partial<Settings>) => setS({ ...s, ...p });
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => {
    setToday(new Date());
    if (window.location.hash) setTimeout(() => document.querySelector(window.location.hash)?.scrollIntoView(), 80);
  }, []);

  if (!ready || !today) return <div className="h-[60vh]" />;
  return (
    <div className="space-y-12">
      <PageHead
        eyebrow="Goal"
        title={`${usd(s.goal)} a month: what you can miss`}
        sub="How many posts and days you can skip before the goal slips, the batch-filming plan that keeps the weekly quota, and what your own TikTok and Instagram numbers say to improve. Everything here is saved in this browser only."
      />
      <MissBudget s={s} set={set} today={today} report={report} />
      <Batch s={s} set={set} today={today} />
      <Improve report={report} setReport={setReport} onUsePay={() => set({ pay: "socials" })} />
    </div>
  );
}

// ---------------------------------------------------------------- 1. miss budget

function MissBudget({ s, set, today, report }: { s: Settings; set: (p: Partial<Settings>) => void; today: Date; report: SocialReport | null }) {
  const { plan } = usePlan();
  const posted = usePosted();
  const [e] = useEarnings();

  const logged = posted.filter((p) => p.views > 0);
  const minePay = logged.length >= 5 ? logged.reduce((a, p) => a + payFor(p.views), 0) / logged.length : null;
  const socialPay = report ? report.videos.reduce((a, v) => a + payFor(v.views), 0) / report.videos.length : null;
  const source: PaySource = s.pay ?? (socialPay != null ? "socials" : minePay != null ? "mine" : "bench");
  const pay = source === "mine" && minePay != null ? minePay : source === "socials" && socialPay != null ? socialPay : source === "custom" ? s.customPay : BENCH_PAY;

  const monthKey = ymd(today).slice(0, 7);
  const dim = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const daysLeft = dim - today.getDate() + 1;
  const autoEarned = posted.filter((p) => ymd(plusDays(fromYmd(plan.start), p.day)).startsWith(monthKey)).reduce((a, p) => a + payFor(p.views), 0);
  const earned = s.mode === "rest" ? (s.earned ?? autoEarned) : 0;
  const days = s.mode === "rest" ? daysLeft : s.monthDays;

  const m = missBudget({ goal: s.goal, other: s.other, earned, perDay: s.perDay, days, payPerPost: pay, cushion: s.cushion / 100 });
  const rows = [20, 25, 30, 35, 40, 45, 50, 60].map((p) => ({ p, r: missBudget({ goal: s.goal, other: s.other, earned, perDay: s.perDay, days, payPerPost: p, cushion: s.cushion / 100 }) }));

  const sources: { value: PaySource; label: string }[] = [
    ...(socialPay != null ? [{ value: "socials" as const, label: `My socials · ${usd(socialPay, true)}` }] : []),
    ...(minePay != null ? [{ value: "mine" as const, label: `My Plan logs · ${usd(minePay, true)}` }] : []),
    { value: "bench", label: `thecal.mp3 · ${usd(BENCH_PAY, true)}` },
    { value: "custom", label: "Type it in" },
  ];
  const ok = m.spare >= 0 && isFinite(m.spare);

  return (
    <Section
      title="Your miss budget"
      sub={`Dare pays nothing under 500 views, then $25 + $1.50 per 1,000 views, and caps you at ${PER_DAY} posts a day (the limit resets every morning). A missed post can't be made up the next day, so the only question is how many of the month's slots the goal needs.`}
    >
      <Panel className="p-4 md:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Seg
            label="Period"
            options={[
              { value: "month", label: "A full month" },
              { value: "rest", label: `Rest of ${today.toLocaleDateString("en-ZA", { month: "long" })} · ${daysLeft} days` },
            ]}
            value={s.mode}
            onChange={(mode) => set({ mode })}
          />
          {e.goal !== s.goal && (
            <button className="text-[12px] text-dm-muted underline hover:text-dm-ink" onClick={() => set({ goal: e.goal })}>
              Use the Earnings card's goal ({usd(e.goal)})
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          <Num label="Monthly goal" prefix="$" value={s.goal} step={100} onChange={(goal) => set({ goal })} />
          <Num label="From other campaigns" prefix="$" value={s.other} step={50} onChange={(other) => set({ other })} hint="Cluely, Polifly, brand deals" />
          <Num label="Posts a day" value={s.perDay} onChange={(perDay) => set({ perDay: Math.max(1, Math.round(perDay)) })} hint="Dare allows 7" />
          {s.mode === "month" ? (
            <Num label="Posting days in the month" value={s.monthDays} onChange={(monthDays) => set({ monthDays: Math.max(1, Math.round(monthDays)) })} />
          ) : (
            <Num label="Earned this month so far" prefix="$" value={Math.round(earned)} step={10} onChange={(n) => set({ earned: n })} hint={s.earned == null ? "from views logged on Plan" : "typed in"} />
          )}
          <Num label="Cushion for slow weeks" value={s.cushion} step={5} onChange={(cushion) => set({ cushion })} hint="% extra posts kept in hand" />
          {source === "custom" && <Num label="Pay per post" prefix="$" value={s.customPay} step={1} onChange={(customPay) => set({ customPay })} />}
        </div>
        <div className="mt-4">
          <span className="dm-label">What one post pays on average (the ones under 500 views count as $0)</span>
          <Seg label="Pay per post from" options={sources} value={source} onChange={(pay) => set({ pay })} />
          <p className="mt-1.5 text-[12px] text-dm-muted">
            {source === "bench"
              ? "thecal.mp3's 48 reposts on the same campaign: 47 of 48 cleared 500 views, median 4.1K. Log your own views on Plan or run the Social analytics agent below to use your real number."
              : source === "socials"
                ? `From the ${report?.videos.length} videos in your Social analytics report.`
                : source === "mine"
                  ? `From the ${logged.length} videos with views logged on Plan.`
                  : `Needs about ${n0(viewsFor(s.customPay))} views a video if every one clears 500.`}
          </p>
        </div>
      </Panel>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Posts the goal needs" value={n0(m.postsNeeded)} sub={`${usd(m.need)} ÷ ${usd(pay, true)} a post · ${n0(m.slots)} slots ${s.mode === "rest" ? "left" : "in the month"}`} />
        <Stat
          label="Posts you can miss"
          value={<span className={ok ? "" : "text-dm-warn"}>{ok ? n0(m.spare) : "0"}</span>}
          sub={ok ? `${n0(Math.max(0, m.safeSpare))} keeping the ${s.cushion}% cushion` : `${n0(-m.spare)} short even with every slot used`}
        />
        <Stat label="Whole days you can miss" value={<span className={ok ? "" : "text-dm-warn"}>{ok ? m.spareDays : 0}</span>} sub={ok ? `${m.safeDays} keeping the cushion · ${s.perDay} posts a day` : `post ${m.shortPerDay} more a day, or raise the pay per post`} />
        <Stat label="Weekly quota" value={n0(Math.min(m.weekly, s.perDay * 7))} sub={`posts a week the goal needs · ${s.perDay * 7} is the most Dare allows`} />
      </div>

      <Panel className={cx("p-4 text-[14px] leading-relaxed md:p-5", !ok && "border-dm-warn/50")}>
        {ok ? (
          <p>
            At <b>{usd(pay, true)}</b> a post you need <b>{n0(m.postsNeeded)}</b> of your {n0(m.slots)} slots. You can miss <b>{n0(m.spare)} posts</b>, about <b>{m.spareDays} full days</b>, and still hit {usd(s.goal)}. To stay safe through a slow week, keep it to <b>{n0(Math.max(0, m.safeSpare))} posts ({m.safeDays} days)</b>. Break-even is {usd(m.breakEven, true)} a post: below that, every slot has to be used.
          </p>
        ) : (
          <p>
            At <b>{usd(pay, true)}</b> a post, {n0(m.slots)} slots bring in about {usd(m.slots * pay + s.other + earned)}: <b className="text-dm-warn">{usd(m.need - m.slots * pay)} short</b> of {usd(s.goal)} with zero misses. You'd need <b>{usd(m.breakEven, true)} a post</b> (about {n0(viewsFor(m.breakEven))} views on each, if every one clears 500), or {usd(m.need - m.slots * pay)} more from other campaigns. Polifly allows unlimited posts a day, so that's where extra volume can come from.
          </p>
        )}
      </Panel>

      <Panel className="p-4">
        <h3 className="font-semibold">If your pay per post changes</h3>
        <p className="mb-3 text-[12px] text-dm-muted">Same goal and slots. Views are what each post needs on average if every one clears 500.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13px]">
            <thead>
              <tr className="border-b border-dm-line text-left text-[12px] text-dm-muted">
                <th className="py-1.5 pr-3 font-medium">Pay a post</th>
                <th className="py-1.5 pr-3 text-right font-medium">≈ views a post</th>
                <th className="py-1.5 pr-3 text-right font-medium">Posts needed</th>
                <th className="py-1.5 pr-3 text-right font-medium">Posts you can miss</th>
                <th className="py-1.5 text-right font-medium">Days you can miss</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, r }) => {
                const near = Math.abs(p - pay) < 2.5;
                return (
                  <tr key={p} className={cx("border-b border-dm-line/60 last:border-0", near && "bg-dm-surface2 font-semibold")}>
                    <td className="py-1.5 pr-3">{usd(p)}{near && <span className="ml-1.5 text-[11px] font-normal text-dm-muted">≈ you</span>}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{fmt(viewsFor(p))}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{n0(r.postsNeeded)}</td>
                    <td className={cx("py-1.5 pr-3 text-right tabular-nums", r.spare < 0 && "text-dm-warn")}>{r.spare < 0 ? `short ${n0(-r.spare)}` : n0(r.spare)}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.spare < 0 ? "0" : r.spareDays}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </Section>
  );
}

// ---------------------------------------------------------------- 2. batch recording

function Batch({ s, set, today }: { s: Settings; set: (p: Partial<Settings>) => void; today: Date }) {
  const { plan } = usePlan();
  const list = useMemo(() => sessions(today, s.pattern, plan.start, s.bank, 2), [today, s.pattern, plan.start, s.bank]);
  const [open, setOpen] = useState(0);
  const pat = PATTERNS[s.pattern];
  const week = [1, 2, 3, 4, 5, 6, 0];

  return (
    <Section
      title="Batch recording for the weekly quota"
      sub={`${PER_DAY} a day is ${PER_DAY * 7} posts a week. Film them in batches grouped by set-up, then schedule them in TikTok's and Instagram's own schedulers. A day off then doesn't cost posts, because they're already filmed and scheduled. The bank is extra days filmed ahead, so a sick day or a failed session comes out of the bank, not your miss budget.`}
    >
      <Panel className="p-4 md:p-5">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <span className="dm-label">Filming sessions a week</span>
            <Seg
              label="Filming sessions a week"
              options={[
                { value: "1", label: "1 · Tue" },
                { value: "2", label: "2 · Tue + Thu" },
                { value: "3", label: "3 · Mon, Wed, Fri" },
              ]}
              value={s.pattern}
              onChange={(pattern) => set({ pattern })}
            />
          </div>
          <div className="w-40">
            <Num label="Bank (days ahead)" value={s.bank} onChange={(bank) => set({ bank: Math.min(7, Math.max(0, Math.round(bank))) })} hint="filmed once, in the next session" />
          </div>
        </div>
        <div className="mt-4 grid grid-cols-7 gap-1.5 text-center text-[12px]">
          {week.map((wd) => {
            const film = pat.find((p) => p.film === wd);
            const from = pat.find((p) => p.covers.includes(wd));
            return (
              <div key={wd} className={cx("rounded-xl border p-2", film ? "border-dm-ink bg-dm-accent text-dm-accent-fg" : "border-dm-line bg-dm-surface")}>
                <div className="font-medium">{WEEKDAY[wd].slice(0, 3)}</div>
                <div className={cx("mt-0.5 text-[11px] leading-tight", film ? "opacity-80" : "text-dm-muted")}>
                  {film ? `Film ${film.covers.length * PER_DAY}` : "Post only"}
                  <br />
                  {from && `posts from ${WEEKDAY[from.film].slice(0, 3)}`}
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-[12px] text-dm-muted">
          The CEO schedule already keeps Tuesday and Thursday as batch-film days. Edit the day after you film, and schedule each day's {PER_DAY} at your best posting times (see Where to improve).
        </p>
      </Panel>

      {list.map((ss, i) => (
        <Panel key={i} className="p-4 md:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[17px] font-semibold">{i === 0 ? "Next session" : "The one after"} · {dShort(ss.date)}</h3>
                {i === 0 && s.bank > 0 && <Tag strong>+{s.bank} bank day{s.bank > 1 ? "s" : ""}</Tag>}
              </div>
              <p className="mt-0.5 text-[13px] text-dm-muted">
                {ss.posts} videos for {ss.covers.map(dShort).join(", ")}
                {ss.bank > 0 && ` + ${ss.bank} bank day${ss.bank > 1 ? "s" : ""} (schedule them on any day that goes wrong)`} · about {Math.round(ss.minutes / 6) / 10} hours of filming
              </p>
            </div>
            <div className="flex gap-2">
              <CopyBtn text={shotList(ss)} label="Copy shot list" />
              <button className="dm-btn-ghost h-9 px-3 text-[13px]" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
                <ChevronDown size={14} className={cx("transition", open === i && "rotate-180")} /> {open === i ? "Hide" : "Shot list"}
              </button>
            </div>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {ss.groups.map((g, gi) => (
              <div key={g.setup.key} className="rounded-xl bg-dm-surface2 p-3 text-[13px]">
                <div className="text-[11px] text-dm-muted">Set-up {gi + 1}</div>
                <div className="font-medium">{g.setup.name}</div>
                <div className="tabular-nums text-dm-muted">{g.takes.length} takes · ~{g.minutes} min</div>
              </div>
            ))}
          </div>
          {open === i && (
            <div className="mt-4 space-y-4">
              {ss.groups.map((g, gi) => (
                <div key={g.setup.key}>
                  <h4 className="text-[14px] font-semibold">
                    {gi + 1}. {g.setup.name}
                  </h4>
                  <p className="mb-1.5 text-[12px] text-dm-muted">{g.setup.how}</p>
                  <ol className="space-y-1 text-[13px]">
                    {g.takes.map((t, ti) => (
                      <li key={ti} className="flex gap-2 border-b border-dm-line/50 pb-1 last:border-0">
                        <span className="w-24 shrink-0 tabular-nums text-dm-muted">{t.bank ? "Bank" : dShort(t.date)}</span>
                        <span className="min-w-0">
                          <span className="text-dm-muted">{t.card.name} · hook {t.letter}: </span>“{t.hook}”
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          )}
        </Panel>
      ))}
      <p className="text-[13px] text-dm-muted">
        Hooks come from the day-by-day scripts on{" "}
        <Link href="/ugc/plan" className="underline">
          Plan
        </Link>
        . Times are estimates: set-up once, then a few minutes a take. For new ideas grouped the same way, use the{" "}
        <Link href="/ugc/agents#batch" className="underline">
          Batch recording agent
        </Link>
        .
      </p>
    </Section>
  );
}

// ---------------------------------------------------------------- 3. where to improve

const LEVEL: Record<Finding["level"], { label: string; cls: string }> = {
  fix: { label: "Fix first", cls: "bg-dm-warn/15 text-dm-warn" },
  try: { label: "Try", cls: "bg-dm-surface2 text-dm-muted" },
  good: { label: "Working", cls: "bg-dm-good/15 text-dm-good" },
};
const pct = (n: number | null) => (n == null ? "–" : Math.round(n) + "%");

function Improve({ report, setReport, onUsePay }: { report: SocialReport | null; setReport: (r: SocialReport | null) => void; onUsePay: () => void }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [site, setSite] = useState("https://andrechizingaugc-spec.github.io/Dremedia");
  const [e] = useEarnings();
  useEffect(() => setSite(agentSite()), []);
  const agent = agentById("analytics");
  const a = useMemo(() => (report ? analyse(report) : null), [report]);

  const run = () => {
    try {
      const r = parseReport(text);
      setReport({ ...r, saved: ymd(new Date()) });
      setText("");
      setErr("");
    } catch (x) {
      setErr((x as Error).message);
    }
  };

  return (
    <Section
      id="improve"
      title="Where to improve"
      sub="The Social analytics agent runs in your own Chrome through the Claude extension (Claude in Chrome). It opens TikTok Studio and Instagram Insights with your sign-ins, copies each video's numbers and pastes them here. This page then tells you what to fix in your hooks, length, calls to action, posting times and scripts. It only reads: it never posts or changes anything."
    >
      <Panel className="p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[16px] font-semibold">1. Run the agent</h3>
              <Tag strong>Claude in Chrome</Tag>
            </div>
            <p className="mt-1 max-w-2xl text-[13px] text-dm-muted">Copy the prompt, open the Claude side panel in Chrome, paste it into a new chat. It sets itself up to run every Sunday at 6pm. Sign in to TikTok and Instagram yourself first.</p>
          </div>
          <CopyBtn text={agent.prompt({ site, monthly: e.monthly, goal: e.goal })} label="Copy the agent prompt" className="!bg-dm-accent !text-dm-accent-fg" />
        </div>
        <h3 className="mt-5 text-[16px] font-semibold">2. Paste its report</h3>
        <textarea
          className="dm-field mt-2 h-32 font-mono text-[12px]"
          placeholder='{"bot": "social", "videos": [ … ] }'
          aria-label="Social analytics report"
          value={text}
          onChange={(ev) => setText(ev.target.value)}
        />
        {err && <p className="mt-1.5 text-[13px] text-dm-warn">{err}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button className="dm-btn-primary h-9 px-4 text-[13px]" onClick={run} disabled={!text.trim()}>
            Analyse
          </button>
          {report && (
            <button className="dm-btn-ghost h-9 px-3 text-[13px]" onClick={() => setReport(null)}>
              <Trash2 size={13} /> Clear the report
            </button>
          )}
          <span className="text-[12px] text-dm-muted">You can also fill the same shape in yourself from the apps' analytics.</span>
        </div>
      </Panel>

      {!a || !report ? (
        <Panel className="p-5 text-[14px] text-dm-muted">No report yet. Once the agent pastes one, your fixes, best scripts, hooks, lengths and posting times show up here.</Panel>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[13px] text-dm-muted">
              {a.stats.videos} videos{report.period ? ` · ${report.period}` : ""}
              {report.saved ? ` · read ${new Date(report.saved + "T12:00").toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}` : ""}
            </p>
            <button className="text-[13px] font-medium underline" onClick={onUsePay}>
              Use {usd(a.stats.pay, true)} a post in the miss budget
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Median views" value={fmt(a.stats.med)} sub={`${fmt(a.stats.totalViews)} in total`} />
            <Stat label="Cleared 500 views" value={pct((a.stats.cleared / a.stats.videos) * 100)} sub={`${a.stats.cleared} of ${a.stats.videos}`} />
            <Stat label="Pay a post" value={usd(a.stats.pay, true)} sub="estimated at Dare's rates" />
            <Stat label="Watched of each video" value={pct(a.stats.ret)} sub="average watch ÷ length" />
            <Stat label="Watched to the end" value={pct(a.stats.full)} sub={a.stats.skip != null ? `IG skip rate ${pct(a.stats.skip)}` : "full-watch rate"} />
            <Stat label="Engagement" value={a.stats.er == null ? "–" : a.stats.er.toFixed(1) + "%"} sub={a.stats.comments1k == null ? "" : `${a.stats.comments1k.toFixed(1)} comments / 1K views`} />
          </div>

          <Panel className="p-4 md:p-5">
            <h3 className="mb-3 font-semibold">What to change, most important first</h3>
            <ol className="space-y-3">
              {a.findings.map((f, i) => (
                <li key={i} className="flex gap-3 border-b border-dm-line/60 pb-3 last:border-0 last:pb-0">
                  <span className={cx("mt-0.5 h-fit shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", LEVEL[f.level].cls)}>{LEVEL[f.level].label}</span>
                  <div className="min-w-0 text-[14px] leading-relaxed">
                    <div>
                      <span className="text-dm-muted">{f.area} · </span>
                      <b className="font-semibold">{f.title}</b>
                    </div>
                    <p>{f.detail}</p>
                    <p className="text-[12px] text-dm-muted">{f.evidence}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>

          <div className="grid gap-3 lg:grid-cols-2">
            <BarList title="Median views by script" sub="Scripts with 2+ videos" data={a.byScript} valueLabel="Median views" empty="Ask the agent to name the Plan script for each video." />
            <BarList title="Median views by posting time" sub="Your time zone, 2+ videos a slot" data={a.byTime} valueLabel="Median views" empty="Needs the time each video went up." />
            <BarList title="Median views by length" data={a.byLength} valueLabel="Median views" empty="Needs each video's length." />
            <BarList title="Median views by account and platform" data={[...a.byAccount, ...(a.byAccount.length ? [] : a.byPlatform)]} valueLabel="Median views" empty="Needs the account for each video." />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            {[
              ["Copy these: your best videos", a.top],
              ["Rework these: your weakest", a.bottom],
            ].map(([title, vs]) => (
              <Panel key={title as string} className="p-4">
                <h3 className="mb-2 font-semibold">{title as string}</h3>
                <ul className="space-y-2 text-[13px]">
                  {(vs as typeof a.top).map((v, i) => (
                    <li key={i} className="flex items-start justify-between gap-3 border-b border-dm-line/60 pb-2 last:border-0">
                      <div className="min-w-0">
                        <div className="font-medium">“{v.hook || "no hook copied"}”</div>
                        <div className="text-dm-muted">
                          {[v.platform, v.account, v.script, v.length ? `${v.length}s` : "", v.fullWatch != null ? `${Math.round(v.fullWatch)}% full` : ""].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <b className="tabular-nums">{fmt(v.views)}</b>
                        {v.url && (
                          <a href={v.url} target="_blank" rel="noreferrer" className="mt-0.5 flex items-center justify-end gap-1 text-[12px] text-dm-muted hover:text-dm-ink">
                            open <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                    </li>
                  ))}
                  {(vs as typeof a.top).length === 0 && <li className="text-dm-muted">Needs 4 or more videos.</li>}
                </ul>
              </Panel>
            ))}
          </div>
          <p className="text-[12px] text-dm-muted">The thresholds (40% watched, 15% full watches, 3% engagement, 60% For You) are rules of thumb for short UGC, not platform rules. Compare yourself week to week: the trend matters more than any one number.</p>
        </>
      )}
    </Section>
  );
}
