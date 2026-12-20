import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  achievements,
  examinations,
  examTopics,
  goals,
  learningProfiles,
  notifications,
  quizAttempts,
  studySessions,
  subjects,
  subjectTopics,
  tasks,
  userPreferences,
  users,
  weeklyChallenges,
  xpEvents,
} from '../db/schema.ts';

export const STREAK_MIN_DAILY_MINUTES = 15;
export const DAILY_SESSION_XP_CAP = 300;
export const PARTIAL_MIN_MINUTES = 5;

export function getLocalDateString(timezone = 'UTC', date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function getWeekStart(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day; // Monday start
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

export function minutesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  const s1 = timeToMinutes(aStart);
  const e1 = timeToMinutes(aEnd);
  const s2 = timeToMinutes(bStart);
  const e2 = timeToMinutes(bEnd);
  // Adjacent slots (e.g. 09:00-10:00 and 10:00-11:00) do NOT overlap
  return s1 < e2 && s2 < e1;
}

export async function findConflictingSession(
  userId: number,
  date: string,
  startTime: string,
  endTime: string,
  excludeId?: number,
) {
  const rows = await db
    .select()
    .from(studySessions)
    .where(and(eq(studySessions.userId, userId), eq(studySessions.date, date)));

  return (
    rows.find(
      (s) =>
        s.id !== excludeId &&
        s.sessionOutcome !== 'interrupted' &&
        minutesOverlap(startTime, endTime, s.startTime, s.endTime),
    ) ?? null
  );
}

export async function ensureUserAccount(
  uid: string,
  email: string,
  displayName?: string | null,
  photoUrl?: string | null,
) {
  const safeName = (displayName || email.split('@')[0] || 'Student').slice(0, 80);
  const [user] = await db
    .insert(users)
    .values({
      uid,
      email,
      displayName: safeName,
      photoUrl: photoUrl ?? null,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email,
        updatedAt: new Date(),
      },
    })
    .returning();

  await db
    .insert(userPreferences)
    .values({ userId: user.id })
    .onConflictDoNothing({ target: userPreferences.userId });

  await db
    .insert(learningProfiles)
    .values({ userId: user.id })
    .onConflictDoNothing({ target: learningProfiles.userId });

  const [prefs] = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, user.id));
  const [profile] = await db
    .select()
    .from(learningProfiles)
    .where(eq(learningProfiles.userId, user.id));

  return { user, prefs, profile };
}

export async function awardXpOnce(opts: {
  userId: number;
  eventType: string;
  sourceId: string;
  xpDelta: number;
  label: string;
  eventDate: string;
  enforceDailySessionCap?: boolean;
}): Promise<number> {
  let delta = Math.max(0, Math.round(opts.xpDelta));
  if (delta === 0) return 0;

  if (opts.enforceDailySessionCap) {
    const [sumRow] = await db
      .select({
        total: sql<number>`COALESCE(SUM(${xpEvents.xpDelta}), 0)::int`,
      })
      .from(xpEvents)
      .where(
        and(
          eq(xpEvents.userId, opts.userId),
          eq(xpEvents.eventDate, opts.eventDate),
          sql`${xpEvents.eventType} IN ('session_completed', 'session_partial')`,
        ),
      );
    const already = sumRow?.total ?? 0;
    const remaining = Math.max(0, DAILY_SESSION_XP_CAP - already);
    delta = Math.min(delta, remaining);
    if (delta === 0) return 0;
  }

  const inserted = await db
    .insert(xpEvents)
    .values({
      userId: opts.userId,
      eventType: opts.eventType,
      sourceId: opts.sourceId,
      xpDelta: delta,
      label: opts.label,
      eventDate: opts.eventDate,
    })
    .onConflictDoNothing({
      target: [xpEvents.userId, xpEvents.eventType, xpEvents.sourceId],
    })
    .returning({ xpDelta: xpEvents.xpDelta });

  if (inserted.length === 0) return 0;

  await db
    .update(users)
    .set({ totalXp: sql`${users.totalXp} + ${delta}`, updatedAt: new Date() })
    .where(eq(users.id, opts.userId));

  return delta;
}

export async function computeStudyStreak(userId: number, timezone = 'UTC'): Promise<{
  currentStreak: number;
  longestStreak: number;
  todayMinutes: number;
  dailyMinutesMap: Map<string, number>;
}> {
  const rows = await db
    .select({
      date: studySessions.date,
      mins: sql<number>`COALESCE(SUM(${studySessions.actualDurationMin}), 0)::int`,
    })
    .from(studySessions)
    .where(
      and(
        eq(studySessions.userId, userId),
        sql`${studySessions.sessionOutcome} IN ('completed', 'partial')`,
      ),
    )
    .groupBy(studySessions.date);

  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(r.date, Number(r.mins));
  }

  const today = getLocalDateString(timezone);
  const todayMinutes = map.get(today) ?? 0;

  // Current streak: count backwards from today if qualified, or yesterday if today isn't done yet
  let cursor = todayMinutes >= STREAK_MIN_DAILY_MINUTES ? today : addDays(today, -1);
  let currentStreak = 0;
  while ((map.get(cursor) ?? 0) >= STREAK_MIN_DAILY_MINUTES) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
    if (currentStreak > 3650) break;
  }

  // Longest streak
  const qualifiedDates = Array.from(map.entries())
    .filter(([, mins]) => mins >= STREAK_MIN_DAILY_MINUTES)
    .map(([d]) => d)
    .sort();
  let longestStreak = 0;
  let run = 0;
  for (let i = 0; i < qualifiedDates.length; i++) {
    if (i > 0 && addDays(qualifiedDates[i - 1], 1) === qualifiedDates[i]) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
  }

  return { currentStreak, longestStreak, todayMinutes, dailyMinutesMap: map };
}

export const ACHIEVEMENT_DEFS = [
  { code: 'first_session', title: 'First Study Session', description: 'Log your first completed or partial study session.', xp: 25 },
  { code: 'streak_3', title: '3-Day Streak', description: 'Reach at least 15 active minutes for 3 consecutive days.', xp: 50 },
  { code: 'streak_7', title: '7-Day Streak', description: 'Maintain a 7-day study streak.', xp: 120 },
  { code: 'hours_10', title: '10 Hours Studied', description: 'Accumulate 10 total logged study hours.', xp: 100 },
  { code: 'tasks_10', title: '10 Tasks Completed', description: 'Finish 10 assignments or homework tasks.', xp: 60 },
  { code: 'tasks_50', title: '50 Tasks Completed', description: 'Finish 50 assignments or homework tasks.', xp: 200 },
  { code: 'first_goal', title: 'Goal Finisher', description: 'Complete your first academic goal.', xp: 50 },
  { code: 'first_quiz', title: 'Practice Starter', description: 'Complete your first topic quiz attempt.', xp: 30 },
  { code: 'exam_ready', title: 'Exam Ready', description: 'Complete all syllabus topics for an exam.', xp: 80 },
] as const;

export async function evaluateAchievementsAndChallenges(
  userId: number,
  timezone = 'UTC',
): Promise<string[]> {
  const today = getLocalDateString(timezone);
  const weekStart = getWeekStart(today);
  const newlyUnlocked: string[] = [];

  const [sessionStats] = await db
    .select({
      count: sql<number>`COUNT(*)::int`,
      totalMin: sql<number>`COALESCE(SUM(${studySessions.actualDurationMin}), 0)::int`,
    })
    .from(studySessions)
    .where(
      and(
        eq(studySessions.userId, userId),
        sql`${studySessions.sessionOutcome} IN ('completed', 'partial')`,
      ),
    );

  const [weekSessionStats] = await db
    .select({
      totalMin: sql<number>`COALESCE(SUM(${studySessions.actualDurationMin}), 0)::int`,
    })
    .from(studySessions)
    .where(
      and(
        eq(studySessions.userId, userId),
        gte(studySessions.date, weekStart),
        sql`${studySessions.sessionOutcome} IN ('completed', 'partial')`,
      ),
    );

  const [taskStats] = await db
    .select({
      completedCount: sql<number>`COUNT(*)::int`,
    })
    .from(tasks)
    .where(and(eq(tasks.userId, userId), eq(tasks.status, 'completed')));

  const [weekTaskStats] = await db
    .select({
      completedCount: sql<number>`COUNT(*)::int`,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.userId, userId),
        eq(tasks.status, 'completed'),
        gte(tasks.completedAt, new Date(`${weekStart}T00:00:00Z`)),
      ),
    );

  const [goalStats] = await db
    .select({
      completedCount: sql<number>`COUNT(*)::int`,
    })
    .from(goals)
    .where(and(eq(goals.userId, userId), eq(goals.isCompleted, true)));

  const [quizStats] = await db
    .select({
      attemptCount: sql<number>`COUNT(*)::int`,
    })
    .from(quizAttempts)
    .where(eq(quizAttempts.userId, userId));

  const [weekQuizStats] = await db
    .select({
      attemptCount: sql<number>`COUNT(*)::int`,
    })
    .from(quizAttempts)
    .where(
      and(
        eq(quizAttempts.userId, userId),
        gte(quizAttempts.completedAt, new Date(`${weekStart}T00:00:00Z`)),
      ),
    );

  // Check if any exam has >=1 topic and all completed
  const allExams = await db
    .select({ id: examinations.id })
    .from(examinations)
    .where(eq(examinations.userId, userId));
  let hasExamReady = false;
  for (const ex of allExams) {
    const tRows = await db
      .select({ done: examTopics.isCompleted })
      .from(examTopics)
      .where(and(eq(examTopics.userId, userId), eq(examTopics.examinationId, ex.id)));
    if (tRows.length > 0 && tRows.every((t) => t.done)) {
      hasExamReady = true;
      break;
    }
  }

  const streak = await computeStudyStreak(userId, timezone);

  const checks: Record<string, boolean> = {
    first_session: (sessionStats?.count ?? 0) >= 1,
    streak_3: streak.longestStreak >= 3,
    streak_7: streak.longestStreak >= 7,
    hours_10: (sessionStats?.totalMin ?? 0) >= 600,
    tasks_10: (taskStats?.completedCount ?? 0) >= 10,
    tasks_50: (taskStats?.completedCount ?? 0) >= 50,
    first_goal: (goalStats?.completedCount ?? 0) >= 1,
    first_quiz: (quizStats?.attemptCount ?? 0) >= 1,
    exam_ready: hasExamReady,
  };

  for (const def of ACHIEVEMENT_DEFS) {
    if (!checks[def.code]) continue;
    const inserted = await db
      .insert(achievements)
      .values({
        userId,
        code: def.code,
        title: def.title,
        description: def.description,
        xpReward: def.xp,
      })
      .onConflictDoNothing({ target: [achievements.userId, achievements.code] })
      .returning({ code: achievements.code });

    if (inserted.length > 0) {
      newlyUnlocked.push(def.title);
      await awardXpOnce({
        userId,
        eventType: 'achievement',
        sourceId: def.code,
        xpDelta: def.xp,
        label: `Badge unlocked: ${def.title}`,
        eventDate: today,
      });
      await db
        .insert(notifications)
        .values({
          userId,
          sourceKey: `ach:${def.code}`,
          type: 'achievement',
          title: `Badge unlocked: ${def.title}`,
          message: def.description,
          actionPath: 'goals',
        })
        .onConflictDoNothing({ target: [notifications.userId, notifications.sourceKey] });
    }
  }

  // Upsert weekly challenges for current week
  const challengeTemplates = [
    { code: 'wk_minutes_180', title: 'Log 180 focused minutes', target: 180, current: weekSessionStats?.totalMin ?? 0, xp: 60 },
    { code: 'wk_tasks_5', title: 'Complete 5 assignments', target: 5, current: weekTaskStats?.completedCount ?? 0, xp: 50 },
    { code: 'wk_quizzes_2', title: 'Finish 2 practice quizzes', target: 2, current: weekQuizStats?.attemptCount ?? 0, xp: 40 },
  ];

  for (const ch of challengeTemplates) {
    const done = ch.current >= ch.target;
    await db
      .insert(weeklyChallenges)
      .values({
        userId,
        weekStart,
        code: ch.code,
        title: ch.title,
        targetValue: ch.target,
        currentValue: Math.min(ch.current, ch.target),
        xpReward: ch.xp,
        isCompleted: done,
      })
      .onConflictDoUpdate({
        target: [weeklyChallenges.userId, weeklyChallenges.weekStart, weeklyChallenges.code],
        set: {
          currentValue: Math.min(ch.current, ch.target),
          isCompleted: done,
        },
      });
    if (done) {
      await awardXpOnce({
        userId,
        eventType: 'weekly_challenge',
        sourceId: `${weekStart}:${ch.code}`,
        xpDelta: ch.xp,
        label: `Weekly challenge: ${ch.title}`,
        eventDate: today,
      });
    }
  }

  return newlyUnlocked;
}

export async function syncNotificationsForUser(userId: number) {
  const [prefs] = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId));
  const tz = prefs?.timezone ?? 'UTC';
  const today = getLocalDateString(tz);
  const in3Days = addDays(today, 3);
  const in7Days = addDays(today, 7);

  const items: {
    sourceKey: string;
    type: string;
    title: string;
    message: string;
    actionPath: string;
  }[] = [];

  if (prefs?.notifyOverdue !== false || prefs?.notifyAssignments !== false) {
    const openTasks = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.userId, userId), sql`${tasks.status} != 'completed'`));

    for (const t of openTasks) {
      if (!t.dueDate) continue;
      if (t.dueDate < today && prefs?.notifyOverdue !== false) {
        items.push({
          sourceKey: `overdue_task:${t.id}:${t.dueDate}`,
          type: 'overdue',
          title: `Overdue: ${t.title}`,
          message: `Due on ${t.dueDate}. Move it forward or reschedule today.`,
          actionPath: 'tasks',
        });
      } else if (t.dueDate >= today && t.dueDate <= in3Days && prefs?.notifyAssignments !== false) {
        items.push({
          sourceKey: `due_task:${t.id}:${t.dueDate}`,
          type: 'assignment',
          title: t.dueDate === today ? `Due today: ${t.title}` : `Upcoming: ${t.title}`,
          message: `Assignment deadline is ${t.dueDate} (${t.priority} priority).`,
          actionPath: 'tasks',
        });
      }
    }
  }

  if (prefs?.notifyExams !== false) {
    const upcomingExams = await db
      .select()
      .from(examinations)
      .where(
        and(
          eq(examinations.userId, userId),
          sql`${examinations.status} != 'completed'`,
          gte(examinations.examDate, today),
        ),
      );
    for (const ex of upcomingExams) {
      if (ex.examDate <= in7Days) {
        items.push({
          sourceKey: `exam_soon:${ex.id}:${ex.examDate}`,
          type: 'exam',
          title: `Exam approaching: ${ex.title}`,
          message: `${ex.subjectName} exam scheduled for ${ex.examDate}. Review your syllabus checklist.`,
          actionPath: 'exams',
        });
      }
    }
  }

  if (prefs?.notifySessions !== false) {
    const todaysSessions = await db
      .select()
      .from(studySessions)
      .where(
        and(
          eq(studySessions.userId, userId),
          eq(studySessions.date, today),
          eq(studySessions.isCompleted, false),
          eq(studySessions.sessionOutcome, 'planned'),
        ),
      );
    for (const s of todaysSessions) {
      items.push({
        sourceKey: `session_today:${s.id}:${today}`,
        type: 'session',
        title: `Study session today: ${s.title}`,
        message: `Scheduled ${s.startTime}–${s.endTime}.`,
        actionPath: 'planner',
      });
    }
  }

  if (prefs?.notifyGoals !== false) {
    const activeGoals = await db
      .select()
      .from(goals)
      .where(and(eq(goals.userId, userId), eq(goals.isCompleted, false)));
    for (const g of activeGoals) {
      if (g.deadline && g.deadline <= in3Days && g.deadline >= today) {
        items.push({
          sourceKey: `goal_due:${g.id}:${g.deadline}`,
          type: 'goal',
          title: `Goal deadline: ${g.title}`,
          message: `Progress ${Number(g.currentValue)} / ${Number(g.targetValue)} ${g.unit} by ${g.deadline}.`,
          actionPath: 'goals',
        });
      }
    }
  }

  for (const item of items) {
    await db
      .insert(notifications)
      .values({ userId, ...item })
      .onConflictDoNothing({ target: [notifications.userId, notifications.sourceKey] });
  }

  return db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(50);
}

export async function buildAnalyticsSnapshot(userId: number, timezone = 'UTC') {
  const today = getLocalDateString(timezone);
  const start90 = addDays(today, -89);
  const start30 = addDays(today, -29);
  const start7 = addDays(today, -6);

  const [subjectList, topicList, taskList, sessionList, attemptList, goalList, streakData] =
    await Promise.all([
      db.select().from(subjects).where(eq(subjects.userId, userId)),
      db.select().from(subjectTopics).where(eq(subjectTopics.userId, userId)),
      db.select().from(tasks).where(eq(tasks.userId, userId)),
      db
        .select()
        .from(studySessions)
        .where(
          and(
            eq(studySessions.userId, userId),
            sql`${studySessions.sessionOutcome} IN ('completed', 'partial')`,
          ),
        ),
      db
        .select()
        .from(quizAttempts)
        .where(eq(quizAttempts.userId, userId))
        .orderBy(desc(quizAttempts.completedAt)),
      db.select().from(goals).where(eq(goals.userId, userId)),
      computeStudyStreak(userId, timezone),
    ]);

  const totalMinutes = sessionList.reduce((acc, s) => acc + s.actualDurationMin, 0);
  const weeklyMinutes = sessionList
    .filter((s) => s.date >= start7 && s.date <= today)
    .reduce((acc, s) => acc + s.actualDurationMin, 0);
  const monthlyMinutes = sessionList
    .filter((s) => s.date >= start30 && s.date <= today)
    .reduce((acc, s) => acc + s.actualDurationMin, 0);

  // Weekly bars (last 7 days)
  const weeklyActivity: { date: string; label: string; minutes: number; hours: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(today, -i);
    const [y, m, day] = d.split('-').map(Number);
    const label = new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-US', {
      weekday: 'short',
      timeZone: 'UTC',
    });
    const mins = sessionList.filter((s) => s.date === d).reduce((a, s) => a + s.actualDurationMin, 0);
    weeklyActivity.push({ date: d, label, minutes: mins, hours: Number((mins / 60).toFixed(2)) });
  }

  // Monthly trend (last 4 weeks)
  const monthlyTrend: { label: string; minutes: number; hours: number }[] = [];
  for (let w = 3; w >= 0; w--) {
    const wEnd = addDays(today, -w * 7);
    const wStart = addDays(wEnd, -6);
    const mins = sessionList
      .filter((s) => s.date >= wStart && s.date <= wEnd)
      .reduce((a, s) => a + s.actualDurationMin, 0);
    monthlyTrend.push({
      label: `${wStart.slice(5)}`,
      minutes: mins,
      hours: Number((mins / 60).toFixed(2)),
    });
  }

  // Subject distribution & topic coverage
  const subjectMap = new Map(subjectList.map((s) => [s.id, s]));
  const minsBySubject = new Map<number | 'none', number>();
  for (const s of sessionList) {
    const key = s.subjectId ?? 'none';
    minsBySubject.set(key, (minsBySubject.get(key) ?? 0) + s.actualDurationMin);
  }
  const subjectDistribution = Array.from(minsBySubject.entries()).map(([key, mins]) => {
    if (key === 'none') {
      return { subjectId: null, name: 'General', color: '#D6D2C4', minutes: mins, hours: Number((mins / 60).toFixed(2)) };
    }
    const subj = subjectMap.get(key);
    return {
      subjectId: key,
      name: subj?.name ?? 'Subject',
      color: subj?.color ?? '#FF8066',
      minutes: mins,
      hours: Number((mins / 60).toFixed(2)),
    };
  });

  const topicCoverage = subjectList.map((subj) => {
    const sTopics = topicList.filter((t) => t.subjectId === subj.id);
    const completed = sTopics.filter((t) => t.isCompleted).length;
    return {
      subjectId: subj.id,
      name: subj.name,
      color: subj.color,
      completed,
      total: sTopics.length,
      percent: sTopics.length > 0 ? Math.round((completed / sTopics.length) * 100) : 0,
      selfReportedFlag: subj.selfReportedFlag,
    };
  });

  // 90-day consistency heatmap
  const heatmap: { date: string; minutes: number; level: 0 | 1 | 2 | 3 | 4 }[] = [];
  for (let i = 0; i < 90; i++) {
    const d = addDays(start90, i);
    const mins = streakData.dailyMinutesMap.get(d) ?? 0;
    const level: 0 | 1 | 2 | 3 | 4 =
      mins === 0 ? 0 : mins < 30 ? 1 : mins < 60 ? 2 : mins < 120 ? 3 : 4;
    heatmap.push({ date: d, minutes: mins, level });
  }

  const tasksCompleted = taskList.filter((t) => t.status === 'completed').length;
  const tasksInProgress = taskList.filter((t) => t.status === 'in_progress').length;
  const tasksNotStarted = taskList.filter((t) => t.status === 'not_started').length;
  const overdueTasks = taskList.filter(
    (t) => t.status !== 'completed' && t.dueDate && t.dueDate < today,
  ).length;

  const avgQuizScore =
    attemptList.length > 0
      ? Number(
          (
            attemptList.reduce((acc, a) => acc + Number(a.scorePercent), 0) / attemptList.length
          ).toFixed(1),
        )
      : null;

  const goalCompletionRate =
    goalList.length > 0
      ? Math.round((goalList.filter((g) => g.isCompleted).length / goalList.length) * 100)
      : 0;

  // Transparent rule-based recommendations computed strictly from real data
  const recommendations: { title: string; detail: string; actionPath: string }[] = [];
  if (subjectList.length === 0) {
    recommendations.push({
      title: 'Add your first subject',
      detail: 'Creating subjects unlocks progress rings, topic tracking, and colour-coded scheduling.',
      actionPath: 'subjects',
    });
  }
  if (overdueTasks > 0) {
    recommendations.push({
      title: `Review ${overdueTasks} overdue assignment${overdueTasks > 1 ? 's' : ''}`,
      detail: 'Reschedule or break overdue tasks into shorter blocks to keep deadlines calm.',
      actionPath: 'tasks',
    });
  }
  const needsFocusSubjects = subjectList.filter((s) => s.selfReportedFlag === 'needs_focus');
  for (const subj of needsFocusSubjects.slice(0, 1)) {
    const logged = minsBySubject.get(subj.id) ?? 0;
    if (logged < 60) {
      recommendations.push({
        title: `Schedule focus time for ${subj.name}`,
        detail: `You marked ${subj.name} as needing focus and have logged ${logged} minutes so far.`,
        actionPath: 'planner',
      });
    }
  }
  if (streakData.todayMinutes < STREAK_MIN_DAILY_MINUTES && sessionList.length > 0) {
    const needed = STREAK_MIN_DAILY_MINUTES - streakData.todayMinutes;
    recommendations.push({
      title: `${needed} min left to keep your streak today`,
      detail: `Active study days require at least ${STREAK_MIN_DAILY_MINUTES} logged minutes.`,
      actionPath: 'focus',
    });
  }
  if (avgQuizScore !== null && avgQuizScore < 70) {
    recommendations.push({
      title: 'Revisit missed quiz concepts',
      detail: `Your average quiz score is ${avgQuizScore}%. Try reviewing flashcards before your next attempt.`,
      actionPath: 'practice',
    });
  }

  return {
    totalMinutes,
    totalHours: Number((totalMinutes / 60).toFixed(1)),
    todayMinutes: streakData.todayMinutes,
    weeklyMinutes,
    monthlyMinutes,
    currentStreak: streakData.currentStreak,
    longestStreak: streakData.longestStreak,
    tasksCompleted,
    tasksInProgress,
    tasksNotStarted,
    tasksPending: tasksInProgress + tasksNotStarted,
    overdueTasks,
    goalCompletionRate,
    avgQuizScore,
    quizAttemptsCount: attemptList.length,
    weeklyActivity,
    monthlyTrend,
    subjectDistribution,
    topicCoverage,
    heatmap,
    quizTrend: attemptList
      .slice(0, 10)
      .reverse()
      .map((a) => ({
        id: a.id,
        score: Number(a.scorePercent),
        date: a.completedAt.toISOString().slice(0, 10),
      })),
    recommendations,
  };
}
