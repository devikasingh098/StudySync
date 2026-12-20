import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Circle,
  FileText,
  Flame,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Target,
  Timer,
} from 'lucide-react';
import { apiJson } from '../../lib/firebase.ts';
import type { AppRoute, BootstrapPayload, TaskItem } from '../../types.ts';
import {
  Button,
  daysUntil,
  formatMinutes,
  formatReadableDate,
  todayIso,
} from '../ui.tsx';

interface DashboardViewProps {
  data: BootstrapPayload;
  onNavigate: (route: AppRoute) => void;
  onQuickAction: (action: 'task' | 'subject' | 'note' | 'goal' | 'focus' | 'buddy') => void;
  onAskBuddyPrompt: (prompt: string) => void;
  onRefresh: () => Promise<void>;
  notify: (text: string, kind?: 'success' | 'error') => void;
}

const BUDDY_STARTERS = [
  'Explain my hardest topic with an analogy',
  'Quiz me on my latest lecture notes',
  'Plan a realistic revision block today',
];

const PRIORITY_DOT: Record<TaskItem['priority'], string> = {
  high: '#E8654B',
  medium: '#D97706',
  low: '#8EB8A5',
};

export function DashboardView({
  data,
  onNavigate,
  onQuickAction,
  onAskBuddyPrompt,
  onRefresh,
  notify,
}: DashboardViewProps) {
  const { user, preferences, subjects, tasks, sessions, notes, examinations, goals, analytics } = data;
  const [buddyDraft, setBuddyDraft] = useState('');
  const [togglingTaskId, setTogglingTaskId] = useState<number | null>(null);

  const today = todayIso();
  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = (user.displayName || 'Student').split(' ')[0];

  const dailyGoalMin = preferences.dailyStudyGoalMin || 180;
  const weeklyGoalMin = preferences.weeklyStudyGoalMin || 900;
  const dailyPct = Math.min(100, Math.round((analytics.todayMinutes / dailyGoalMin) * 100));
  const weeklyPct = Math.min(100, Math.round((analytics.weeklyMinutes / weeklyGoalMin) * 100));

  const ringR = 42;
  const ringCirc = 2 * Math.PI * ringR;
  const ringOffset = ringCirc * (1 - dailyPct / 100);

  const subjectById = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects],
  );

  const todaySessions = useMemo(
    () =>
      sessions
        .filter((s) => s.date === today)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [sessions, today],
  );

  const openTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status !== 'completed')
        .sort((a, b) => (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31'))
        .slice(0, 6),
    [tasks],
  );

  const upcomingExams = useMemo(
    () =>
      examinations
        .filter((e) => e.status !== 'completed' && daysUntil(e.examDate) >= 0)
        .sort((a, b) => a.examDate.localeCompare(b.examDate))
        .slice(0, 3),
    [examinations],
  );

  const upcomingDeadlines = useMemo(() => {
    const items: { id: string; title: string; subtitle: string; date: string; kind: 'exam' | 'task'; days: number }[] = [];
    for (const ex of upcomingExams) {
      items.push({
        id: `exam-${ex.id}`,
        title: ex.title,
        subtitle: ex.subjectName,
        date: ex.examDate,
        kind: 'exam',
        days: daysUntil(ex.examDate),
      });
    }
    for (const t of tasks) {
      if (t.status !== 'completed' && t.dueDate && daysUntil(t.dueDate) >= -2) {
        items.push({
          id: `task-${t.id}`,
          title: t.title,
          subtitle: t.subjectId ? subjectById.get(t.subjectId)?.name ?? 'Task' : 'Task',
          date: t.dueDate,
          kind: 'task',
          days: daysUntil(t.dueDate),
        });
      }
    }
    return items.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
  }, [upcomingExams, tasks, subjectById]);

  const subjectProgressRows = useMemo(
    () =>
      subjects.slice(0, 5).map((subj) => {
        const topics = data.topics.filter((t) => t.subjectId === subj.id);
        const done = topics.filter((t) => t.isCompleted).length;
        const pct = topics.length > 0 ? Math.round((done / topics.length) * 100) : 0;
        const loggedMin = sessions
          .filter((s) => s.subjectId === subj.id)
          .reduce((acc, s) => acc + (s.actualDurationMin || 0), 0);
        return { subj, done, total: topics.length, pct, loggedMin };
      }),
    [subjects, data.topics, sessions],
  );

  const activeGoals = useMemo(() => goals.filter((g) => !g.isCompleted).slice(0, 2), [goals]);

  const isBrandNew =
    subjects.length === 0 && tasks.length === 0 && notes.length === 0 && sessions.length === 0;

  const personalMessage = isBrandNew
    ? `${greeting}, ${firstName}. Your study desk is clean and ready — add a subject, task, or focus block to get started.`
    : `${greeting}, ${firstName}. You have ${todaySessions.length} session${todaySessions.length === 1 ? '' : 's'} today and ${analytics.tasksPending} open task${analytics.tasksPending === 1 ? '' : 's'}${upcomingExams.length > 0 ? ` — next exam in ${daysUntil(upcomingExams[0].examDate)}d.` : '.'}`;

  const toggleTask = async (t: TaskItem) => {
    setTogglingTaskId(t.id);
    try {
      const nextStatus: TaskItem['status'] = t.status === 'completed' ? 'not_started' : 'completed';
      await apiJson(`/api/tasks/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      notify(nextStatus === 'completed' ? `Completed "${t.title}" (+15 XP).` : `Reopened "${t.title}".`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update task.', 'error');
    } finally {
      setTogglingTaskId(null);
    }
  };

  const handleBuddySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = buddyDraft.trim();
    if (q) onAskBuddyPrompt(q);
    else onNavigate('buddy');
  };

  const weeklyChartData = analytics.weeklyActivity.map((d) => ({
    ...d,
    isToday: d.date === today,
  }));

  const remainingMin = Math.max(0, dailyGoalMin - analytics.todayMinutes);

  return (
    <div className="space-y-10 view-enter">
      {/* MAIN WELCOME AREA: "Make today count." + Daily Progress Indicator */}
      <section className="relative overflow-hidden rounded-lg border-b border-[#30332F]/14 pb-8 pt-1">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
          <div className="lg:col-span-7 space-y-4">
            <h2 className="font-display text-[clamp(2.55rem,5.2vw,4.15rem)] font-semibold tracking-[-0.03em] leading-[1.0] text-[#30332F] text-balance">
              Make <span className="italic font-normal text-[#E8654B]">today</span> count.
            </h2>
            <p className="text-sm sm:text-base text-[#6E706A] leading-relaxed max-w-xl">
              {personalMessage}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button size="lg" onClick={() => onQuickAction('focus')} className="px-7">
                <Timer className="w-4 h-4" />
                Start Studying
              </Button>
              <Button size="lg" variant="secondary" onClick={() => onQuickAction('task')}>
                <Plus className="w-4 h-4" />
                Add task
              </Button>
              <button
                onClick={() => onQuickAction('note')}
                className="px-3 py-2 text-sm font-medium text-[#30332F]/75 hover:text-[#30332F] inline-flex items-center gap-1.5 transition-colors"
              >
                <FileText className="w-4 h-4 text-[#6E706A]" />
                Quick note
              </button>
            </div>
          </div>

          {/* Distinctive Horizontal Daily Progress Strip */}
          <div className="lg:col-span-5 editorial-dot-bg bg-[#F3F0E8] border border-[#30332F]/10 rounded-lg p-5 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6E706A]">
                Today&apos;s pace
              </p>
              <span className="font-display text-2xl font-semibold tabular-nums text-[#30332F]">
                {dailyPct}%
              </span>
            </div>
            <div className="h-3 bg-white rounded-full overflow-hidden border border-[#30332F]/8">
              <div
                className="h-full bg-[#FF8066] rounded-full transition-all duration-500"
                style={{ width: `${dailyPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-[#6E706A] tabular-nums">
              <span>{formatMinutes(analytics.todayMinutes)} logged</span>
              <span>
                {dailyPct >= 100
                  ? 'Goal reached'
                  : `${formatMinutes(remainingMin)} remaining`}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* First-Login Four-Step Editorial Setup Band (Zero Fake Data) */}
      {isBrandNew && (
        <section className="border-y border-[#30332F]/12 py-6 space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="font-display text-2xl font-semibold text-[#30332F]">
                Set up your desk in four quick steps
              </h3>
              <p className="text-sm text-[#6E706A] mt-0.5">
                Every timeline, chart, and streak updates purely from real work you log.
              </p>
            </div>
            <span className="text-xs font-medium text-[#6E706A] tabular-nums">0 of 4 done</span>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { idx: '01', label: 'Add a subject', desc: 'Set color, syllabus topics, and weekly target.', icon: BookOpen, action: () => onQuickAction('subject'), bg: 'bg-[#F3F0E8]' },
              { idx: '02', label: 'Create a task', desc: 'Track homework, priority, and due dates.', icon: CheckCircle2, action: () => onQuickAction('task'), bg: 'bg-[#FFD978]/32' },
              { idx: '03', label: 'Write a note', desc: 'Save lecture notes and attached PDFs.', icon: FileText, action: () => onQuickAction('note'), bg: 'bg-[#BCE5CC]/35' },
              { idx: '04', label: 'Set a goal', desc: 'Choose daily, weekly, or exam targets.', icon: Target, action: () => onQuickAction('goal'), bg: 'bg-[#F5D4C4]/45' },
            ].map((item) => (
              <button
                key={item.idx}
                onClick={item.action}
                className={`group text-left p-5 rounded-lg ${item.bg} hover:brightness-[0.97] transition-all flex flex-col justify-between gap-5`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="font-display italic text-sm text-[#30332F]/65">{item.idx}.</span>
                  <item.icon className="w-4 h-4 text-[#30332F]" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#30332F]">{item.label}</p>
                  <p className="text-xs text-[#30332F]/70 mt-1 leading-relaxed">{item.desc}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* MAIN TWO-COLUMN EDITORIAL LAYOUT */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* LEFT, WIDER COLUMN (8/12): Vertical Timeline, Interactive Tasks, Upcoming Deadlines, Weekly Chart */}
        <div className="lg:col-span-8 space-y-11">
          {/* 1. Today's Schedule as a Vertical Timeline (OPEN canvas — NO white card wrapper!) */}
          <section className="space-y-5">
            <div className="flex items-baseline justify-between border-b border-[#30332F]/14 pb-2.5">
              <h3 className="font-display text-2xl font-semibold tracking-tight text-[#30332F]">
                Today&apos;s schedule
              </h3>
              <button
                onClick={() => onNavigate('planner')}
                className="text-xs font-medium text-[#E8654B] hover:underline inline-flex items-center gap-1"
              >
                Open planner <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {todaySessions.length === 0 ? (
              <div className="py-7 px-6 bg-[#F3F0E8]/70 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-[#30332F]">No blocks scheduled today</p>
                  <p className="text-xs text-[#6E706A] mt-0.5">
                    Add a time block to your calendar or start a live Focus Room timer.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button size="sm" variant="secondary" onClick={() => onNavigate('planner')}>
                    Plan session
                  </Button>
                  <Button size="sm" variant="dark" onClick={() => onQuickAction('focus')}>
                    Start timer
                  </Button>
                </div>
              </div>
            ) : (
              <div className="timeline-rail pl-8 space-y-4">
                {todaySessions.map((s) => {
                  const subj = s.subjectId ? subjectById.get(s.subjectId) : null;
                  const dotColor = subj?.color ?? '#FF8066';
                  return (
                    <div
                      key={s.id}
                      className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#30332F]/8 last:border-0 last:pb-0"
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border-2 border-[#FAF9F5] absolute -left-[32px] top-1.5"
                        style={{ backgroundColor: dotColor }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5">
                          <span className="text-xs font-semibold tabular-nums text-[#E8654B]">
                            {s.startTime}–{s.endTime}
                          </span>
                          <span className="text-xs text-[#6E706A]">
                            {subj?.name ?? 'General'}
                          </span>
                        </div>
                        <p
                          className={`text-base font-medium mt-0.5 ${
                            s.isCompleted ? 'line-through text-[#6E706A]' : 'text-[#30332F]'
                          }`}
                        >
                          {s.title}
                        </p>
                      </div>
                      <span className="text-xs font-medium text-[#6E706A] tabular-nums shrink-0">
                        {formatMinutes(s.actualDurationMin || s.plannedDurationMin)}
                        {s.isCompleted ? ' · done' : s.sessionOutcome === 'partial' ? ' · partial' : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 2. Interactive Tasks Checklist (ruled ledger rows) */}
          <section className="space-y-4">
            <div className="flex items-baseline justify-between border-b border-[#30332F]/14 pb-2.5">
              <div className="flex items-baseline gap-3">
                <h3 className="font-display text-2xl font-semibold tracking-tight text-[#30332F]">
                  Tasks
                </h3>
                <span className="text-xs text-[#6E706A] tabular-nums">
                  {analytics.tasksPending} open · {analytics.tasksCompleted} done
                </span>
              </div>
              <button
                onClick={() => onNavigate('tasks')}
                className="text-xs font-medium text-[#E8654B] hover:underline inline-flex items-center gap-1"
              >
                Kanban board <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {openTasks.length === 0 ? (
              <div className="py-6 flex items-center justify-between gap-4 border-b border-[#30332F]/8">
                <p className="text-sm text-[#6E706A]">All caught up — zero open tasks remaining.</p>
                <Button size="sm" variant="secondary" onClick={() => onQuickAction('task')}>
                  <Plus className="w-3.5 h-3.5" /> New task
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-[#30332F]/10 border-b border-[#30332F]/10">
                {openTasks.map((t) => {
                  const subj = t.subjectId ? subjectById.get(t.subjectId) : null;
                  const overdue = t.dueDate && t.dueDate < today;
                  return (
                    <div
                      key={t.id}
                      className="py-3.5 flex items-center gap-3.5 hover:bg-[#F3F0E8]/55 px-2 -mx-2 rounded-md transition-colors"
                    >
                      <button
                        onClick={() => void toggleTask(t)}
                        disabled={togglingTaskId === t.id}
                        aria-label={`Mark ${t.title} complete`}
                        className="text-[#30332F]/35 hover:text-[#2E7D54] transition-colors shrink-0"
                      >
                        <Circle className="w-5 h-5" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#30332F] truncate">{t.title}</p>
                        <p className="text-xs text-[#6E706A] flex items-center gap-2 mt-0.5">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: PRIORITY_DOT[t.priority] }}
                          />
                          <span className="capitalize">{t.priority}</span>
                          {subj && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{subj.name}</span>
                            </>
                          )}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-medium tabular-nums shrink-0 ${
                          overdue ? 'text-[#B91C1C]' : 'text-[#6E706A]'
                        }`}
                      >
                        {t.dueDate ? formatReadableDate(t.dueDate) : 'No date'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 3. Upcoming Deadlines (Warm Paper Editorial Date Tiles) */}
          <section className="space-y-4">
            <div className="flex items-baseline justify-between border-b border-[#30332F]/14 pb-2.5">
              <h3 className="font-display text-2xl font-semibold tracking-tight text-[#30332F]">
                Upcoming deadlines
              </h3>
              <button
                onClick={() => onNavigate('exams')}
                className="text-xs font-medium text-[#E8654B] hover:underline inline-flex items-center gap-1"
              >
                All exams <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {upcomingDeadlines.length === 0 ? (
              <p className="text-sm text-[#6E706A] py-3">
                No upcoming exams or dated assignments right now.
              </p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3.5">
                {upcomingDeadlines.map((d) => {
                  const urgent = d.days <= 5;
                  return (
                    <button
                      key={d.id}
                      onClick={() => onNavigate(d.kind === 'exam' ? 'exams' : 'tasks')}
                      className={`text-left p-4 rounded-lg flex items-center gap-4 transition-colors ${
                        d.kind === 'exam'
                          ? urgent
                            ? 'bg-[#FF8066]/18 hover:bg-[#FF8066]/24'
                            : 'bg-[#F3F0E8] hover:bg-[#EBE6DB]'
                          : 'bg-white border border-[#30332F]/12 hover:border-[#30332F]/25'
                      }`}
                    >
                      <div className="w-12 h-12 rounded-md bg-[#30332F] text-[#FAF9F5] flex flex-col items-center justify-center shrink-0 tabular-nums">
                        <span className="font-display text-lg font-semibold leading-none">
                          {d.days === 0 ? '!' : d.days < 0 ? '!' : d.days}
                        </span>
                        <span className="text-[9px] uppercase tracking-wider text-[#FAF9F5]/70 mt-0.5">
                          {d.days === 0 ? 'Today' : d.days < 0 ? 'Late' : 'days'}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#30332F] truncate">{d.title}</p>
                        <p className="text-xs text-[#6E706A] mt-0.5 truncate tabular-nums">
                          {d.subtitle} · {formatReadableDate(d.date)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* 4. Weekly Study Activity Chart (clean open-canvas composition) */}
          <section className="pt-2 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#30332F]/14 pb-2.5">
              <div>
                <h3 className="font-display text-2xl font-semibold tracking-tight text-[#30332F]">
                  Weekly study activity
                </h3>
              </div>
              <button
                onClick={() => onNavigate('analytics')}
                className="text-xs font-medium text-[#30332F] hover:text-[#E8654B] inline-flex items-center gap-1 tabular-nums"
              >
                {formatMinutes(analytics.weeklyMinutes)} / {formatMinutes(weeklyGoalMin)} ({weeklyPct}%)
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-56 pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyChartData} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: '#6E706A' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#6E706A' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(48,51,47,0.04)' }}
                    contentStyle={{
                      backgroundColor: '#30332F',
                      border: 'none',
                      borderRadius: '6px',
                      color: '#FAF9F5',
                      fontSize: '12px',
                    }}
                    formatter={(val: unknown) => [`${val} hrs`, 'Studied']}
                  />
                  <Bar dataKey="hours" radius={[4, 4, 0, 0]} maxBarSize={48}>
                    {weeklyChartData.map((entry, idx) => (
                      <Cell
                        key={idx}
                        fill={
                          entry.hours === 0
                            ? '#EAE6DC'
                            : entry.isToday
                              ? '#FF8066'
                              : '#30332F'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>

        {/* RIGHT, NARROWER COLUMN (4/12): Daily Goal Progress, Streak, Subject Progress, AI Study Buddy */}
        <div className="lg:col-span-4 space-y-6">
          {/* 1. Daily Goal Progress — Charcoal Editorial Anchor */}
          <section className="bg-[#30332F] text-[#FAF9F5] rounded-lg p-6 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FAF9F5]/55">
                  Daily goal
                </p>
                <p className="font-display text-3xl font-semibold tabular-nums mt-1.5 leading-none">
                  {formatMinutes(analytics.todayMinutes)}
                </p>
                <p className="text-xs text-[#FAF9F5]/65 tabular-nums mt-1.5">
                  Target: {formatMinutes(dailyGoalMin)}
                </p>
              </div>
              <div className="relative w-24 h-24 shrink-0">
                <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                  <circle cx="50" cy="50" r={ringR} fill="none" stroke="rgba(250,249,245,0.14)" strokeWidth="7" />
                  <circle
                    cx="50"
                    cy="50"
                    r={ringR}
                    fill="none"
                    stroke="#FF8066"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={ringCirc}
                    strokeDashoffset={ringOffset}
                    className="transition-all duration-500"
                  />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center font-display text-lg font-semibold tabular-nums">
                  {dailyPct}%
                </span>
              </div>
            </div>

            {activeGoals.length > 0 && (
              <div className="pt-4 border-t border-white/12 space-y-3">
                {activeGoals.map((g) => {
                  const pct = Math.min(100, Math.round((Number(g.currentValue) / (Number(g.targetValue) || 1)) * 100));
                  return (
                    <div key={g.id} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="truncate pr-2 text-[#FAF9F5]/90">{g.title}</span>
                        <span className="tabular-nums text-[#BCE5CC] shrink-0">{pct}%</span>
                      </div>
                      <div className="h-1 rounded-full bg-white/14 overflow-hidden">
                        <div className="h-full rounded-full bg-[#BCE5CC]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 2. Current Study Streak — Solid Butter Yellow Editorial Block */}
          <section className="bg-[#FFD978] text-[#30332F] rounded-lg p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#30332F]/65">
                  Study streak
                </p>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="font-display text-5xl font-semibold tabular-nums leading-none">
                    {analytics.currentStreak}
                  </span>
                  <span className="text-sm font-medium text-[#30332F]/75">
                    day{analytics.currentStreak === 1 ? '' : 's'}
                  </span>
                </div>
              </div>
              <Flame className="w-6 h-6 text-[#30332F]" />
            </div>
            <p className="text-xs text-[#30332F]/75 tabular-nums">
              Longest streak: {analytics.longestStreak} day{analytics.longestStreak === 1 ? '' : 's'}
            </p>
            <div className="grid grid-cols-7 gap-1.5 pt-2 border-t border-[#30332F]/12">
              {weeklyChartData.map((d) => (
                <div key={d.date} className="flex flex-col items-center gap-1.5">
                  <span
                    className={`w-6 h-6 rounded-sm flex items-center justify-center text-[10px] font-semibold ${
                      d.hours > 0
                        ? 'bg-[#30332F] text-[#FFD978]'
                        : 'bg-[#30332F]/10 text-[#30332F]/50'
                    }`}
                  >
                    {d.label.slice(0, 1)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* 3. Subject Progress — Soft Mint Band */}
          <section className="bg-[#BCE5CC]/38 rounded-lg p-6 space-y-4">
            <div className="flex items-baseline justify-between">
              <h3 className="font-display text-xl font-semibold text-[#30332F]">
                Subject progress
              </h3>
              <button
                onClick={() => onNavigate('subjects')}
                className="text-xs font-medium text-[#30332F]/75 hover:text-[#30332F]"
              >
                View all
              </button>
            </div>

            {subjectProgressRows.length === 0 ? (
              <p className="text-xs text-[#30332F]/75 leading-relaxed">
                Add subjects to see syllabus completion and logged study hours here.
              </p>
            ) : (
              <div className="space-y-3.5">
                {subjectProgressRows.map(({ subj, done, total, pct, loggedMin }) => (
                  <button
                    key={subj.id}
                    onClick={() => onNavigate('subjects')}
                    className="w-full text-left space-y-1.5 group"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#30332F] group-hover:text-[#E8654B] truncate flex items-center gap-2 transition-colors">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: subj.color }}
                        />
                        {subj.name}
                      </span>
                      <span className="tabular-nums text-[#30332F]/70 shrink-0">
                        {formatMinutes(loggedMin)} · {total > 0 ? `${done}/${total}` : `${pct}%`}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/85 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${pct}%`, backgroundColor: '#30332F' }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 4. AI Study Buddy — Peach Editorial Poster Call to Action */}
          <section className="bg-[#F5D4C4]/65 rounded-lg p-6 space-y-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#30332F]/65 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#E8654B]" />
                AI Study Buddy
              </p>
              <h3 className="font-display text-2xl font-semibold text-[#30332F] leading-tight mt-2">
                Turn tough chapters into clear notes.
              </h3>
              <p className="text-xs text-[#30332F]/75 mt-1.5 leading-relaxed">
                {notes.length > 0
                  ? `Ready to ground answers in your ${notes.length} saved note${notes.length === 1 ? '' : 's'}.`
                  : 'Ask for explanations, analogies, or quick self-tests anytime.'}
              </p>
            </div>

            <form onSubmit={handleBuddySubmit} className="space-y-2.5">
              <input
                value={buddyDraft}
                onChange={(e) => setBuddyDraft(e.target.value)}
                placeholder="Ask a study question..."
                className="w-full px-3 py-2.5 text-xs bg-white border border-[#30332F]/12 rounded-md text-[#30332F] placeholder:text-[#6E706A]"
              />
              <Button type="submit" variant="dark" className="w-full justify-center">
                <Send className="w-3.5 h-3.5" />
                Ask AI Study Buddy
              </Button>
            </form>

            <div className="pt-2 border-t border-[#30332F]/10 space-y-1">
              {BUDDY_STARTERS.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => onAskBuddyPrompt(prompt)}
                  className="w-full text-left text-xs text-[#30332F]/80 hover:text-[#30332F] py-1 flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="truncate">{prompt}</span>
                  <MessageSquare className="w-3 h-3 shrink-0 opacity-50" />
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
