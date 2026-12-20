import { Router } from 'express';
import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  achievements,
  aiConversations,
  aiFeedbackReports,
  aiMessages,
  examinations,
  examTopics,
  flashcardDecks,
  flashcards,
  goals,
  learningProfiles,
  noteAttachments,
  notes,
  notifications,
  quizAttempts,
  quizQuestions,
  quizzes,
  studySessions,
  subjects,
  subjectTopics,
  tasks,
  userPreferences,
  users,
  weeklyChallenges,
  xpEvents,
} from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import {
  ACHIEVEMENT_DEFS,
  awardXpOnce,
  buildAnalyticsSnapshot,
  ensureUserAccount,
  evaluateAchievementsAndChallenges,
  findConflictingSession,
  getLocalDateString,
  minutesOverlap,
  PARTIAL_MIN_MINUTES,
  STREAK_MIN_DAILY_MINUTES,
  syncNotificationsForUser,
  timeToMinutes,
} from './domain.ts';
import {
  extractTextFromAttachment,
  getActiveStorageBackend,
  MAX_ATTACHMENTS_PER_NOTE,
  MAX_USER_STORAGE_BYTES,
  sha256Hex,
  validateAttachmentBuffer,
} from './files.ts';
import { isGeminiConfigured } from './gemini.ts';
import { pgRateLimit } from './rateLimit.ts';
import { htmlToPlainText, sanitizeDownloadFilename, sanitizeNoteHtml } from './sanitize.ts';

export const coreRouter = Router();

const writeLimiter = pgRateLimit({ scope: 'write', limit: 120, windowSeconds: 60 });
const uploadLimiter = pgRateLimit({ scope: 'upload', limit: 10, windowSeconds: 60 });

const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
const hexColorRe = /^#[0-9a-fA-F]{6}$/;

function parseId(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function handleDbError(res: { status: (c: number) => { json: (b: unknown) => void } }, err: unknown, label: string) {
  console.error(`${label}:`, err);
  res.status(500).json({ error: 'Database operation failed. Please try again shortly.' });
}

// Helper: attach dbUserId once authenticated
async function withDbUser(req: AuthRequest) {
  const uid = req.user!.uid;
  const email = req.user!.email ?? `${uid}@user.local`;
  const { user, prefs, profile } = await ensureUserAccount(
    uid,
    email,
    req.user!.name ?? null,
    req.user!.picture ?? null,
  );
  return { user, prefs, profile };
}

// ==================== BOOTSTRAP ====================
coreRouter.get('/bootstrap', async (req: AuthRequest, res) => {
  try {
    const { user, prefs, profile } = await withDbUser(req);
    const tz = prefs?.timezone ?? 'UTC';
    await evaluateAchievementsAndChallenges(user.id, tz);
    const [notifs, analytics, subjectRows, topicRows, taskRows, sessionRows, noteRows, examRows, examTopicRows, goalRows, deckRows, cardRows, quizRows, questionRows, attemptRows, achRows, challengeRows, usageRow] =
      await Promise.all([
        syncNotificationsForUser(user.id),
        buildAnalyticsSnapshot(user.id, tz),
        db.select().from(subjects).where(eq(subjects.userId, user.id)).orderBy(asc(subjects.name)),
        db.select().from(subjectTopics).where(eq(subjectTopics.userId, user.id)).orderBy(asc(subjectTopics.sortOrder), asc(subjectTopics.id)),
        db.select().from(tasks).where(eq(tasks.userId, user.id)).orderBy(asc(tasks.sortOrder), asc(tasks.dueDate), desc(tasks.id)),
        db.select().from(studySessions).where(eq(studySessions.userId, user.id)).orderBy(asc(studySessions.date), asc(studySessions.startTime)),
        db.select().from(notes).where(eq(notes.userId, user.id)).orderBy(desc(notes.isPinned), desc(notes.updatedAt)),
        db.select().from(examinations).where(eq(examinations.userId, user.id)).orderBy(asc(examinations.examDate)),
        db.select().from(examTopics).where(eq(examTopics.userId, user.id)).orderBy(asc(examTopics.sortOrder), asc(examTopics.id)),
        db.select().from(goals).where(eq(goals.userId, user.id)).orderBy(asc(goals.isCompleted), asc(goals.deadline)),
        db.select().from(flashcardDecks).where(eq(flashcardDecks.userId, user.id)).orderBy(desc(flashcardDecks.updatedAt)),
        db.select().from(flashcards).where(eq(flashcards.userId, user.id)).orderBy(asc(flashcards.id)),
        db.select().from(quizzes).where(eq(quizzes.userId, user.id)).orderBy(desc(quizzes.createdAt)),
        db.select().from(quizQuestions).where(eq(quizQuestions.userId, user.id)).orderBy(asc(quizQuestions.sortOrder), asc(quizQuestions.id)),
        db.select().from(quizAttempts).where(eq(quizAttempts.userId, user.id)).orderBy(desc(quizAttempts.completedAt)),
        db.select().from(achievements).where(eq(achievements.userId, user.id)).orderBy(desc(achievements.unlockedAt)),
        db.select().from(weeklyChallenges).where(eq(weeklyChallenges.userId, user.id)).orderBy(desc(weeklyChallenges.weekStart)),
        db
          .select({ usedBytes: sql<number>`COALESCE(SUM(${noteAttachments.sizeBytes}), 0)::int` })
          .from(noteAttachments)
          .where(eq(noteAttachments.userId, user.id)),
      ]);

    const attachmentMetaRows = await db
      .select({
        id: noteAttachments.id,
        noteId: noteAttachments.noteId,
        fileName: noteAttachments.fileName,
        mimeType: noteAttachments.mimeType,
        sizeBytes: noteAttachments.sizeBytes,
        storageBackend: noteAttachments.storageBackend,
        extractionStatus: noteAttachments.extractionStatus,
        extractionNote: noteAttachments.extractionNote,
        createdAt: noteAttachments.createdAt,
      })
      .from(noteAttachments)
      .where(eq(noteAttachments.userId, user.id))
      .orderBy(desc(noteAttachments.createdAt));

    const [freshUser] = await db.select().from(users).where(eq(users.id, user.id));

    res.json({
      user: freshUser ?? user,
      preferences: prefs,
      learningProfile: profile,
      aiAvailable: isGeminiConfigured(),
      storage: {
        backend: getActiveStorageBackend(),
        usedBytes: usageRow[0]?.usedBytes ?? 0,
        quotaBytes: MAX_USER_STORAGE_BYTES,
      },
      subjects: subjectRows,
      topics: topicRows,
      tasks: taskRows,
      sessions: sessionRows,
      notes: noteRows,
      attachments: attachmentMetaRows,
      examinations: examRows,
      examTopics: examTopicRows,
      goals: goalRows,
      decks: deckRows,
      flashcards: cardRows,
      quizzes: quizRows,
      quizQuestions: questionRows,
      quizAttempts: attemptRows,
      achievements: achRows,
      achievementDefs: ACHIEVEMENT_DEFS,
      challenges: challengeRows,
      notifications: notifs,
      analytics,
    });
  } catch (err) {
    handleDbError(res, err, 'GET /api/bootstrap');
  }
});

// ==================== PROFILE, PREFERENCES, ONBOARDING & EXPORT ====================
coreRouter.patch('/profile', writeLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    displayName: z.string().trim().min(1).max(80).optional(),
    photoUrl: z.string().trim().max(500).nullable().optional(),
    institution: z.string().trim().max(120).nullable().optional(),
    major: z.string().trim().max(120).nullable().optional(),
    academicYear: z.string().trim().max(40).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile details.' });
    return;
  }
  if (parsed.data.photoUrl && !/^https?:\/\//i.test(parsed.data.photoUrl)) {
    res.status(400).json({ error: 'Profile photo URL must start with http:// or https://.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [updated] = await db
      .update(users)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(users.id, user.id))
      .returning();
    res.json({ user: updated });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/profile');
  }
});

coreRouter.patch('/preferences', writeLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    dailyStudyGoalMin: z.number().int().min(15).max(960).optional(),
    weeklyStudyGoalMin: z.number().int().min(60).max(5040).optional(),
    pomodoroMin: z.number().int().min(5).max(120).optional(),
    shortBreakMin: z.number().int().min(1).max(30).optional(),
    longBreakMin: z.number().int().min(5).max(60).optional(),
    ambientSound: z.enum(['none', 'rain', 'brown', 'cafe']).optional(),
    notifyAssignments: z.boolean().optional(),
    notifyExams: z.boolean().optional(),
    notifySessions: z.boolean().optional(),
    notifyGoals: z.boolean().optional(),
    notifyOverdue: z.boolean().optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    availableHoursJson: z
      .object({
        days: z.array(z.string()).max(7),
        startTime: z.string().regex(timeRe),
        endTime: z.string().regex(timeRe),
        maxDailyHours: z.number().min(0.5).max(14),
      })
      .nullable()
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preferences values.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [updated] = await db
      .update(userPreferences)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(userPreferences.userId, user.id))
      .returning();
    res.json({ preferences: updated });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/preferences');
  }
});

coreRouter.patch('/onboarding', writeLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    onboardingStatus: z.enum(['not_started', 'in_progress', 'completed', 'skipped']).optional(),
    currentStep: z.number().int().min(1).max(4).optional(),
    studyStyle: z.string().trim().max(120).nullable().optional(),
    strengthsText: z.string().trim().max(1000).nullable().optional(),
    weaknessesText: z.string().trim().max(1000).nullable().optional(),
    primaryGoalText: z.string().trim().max(400).nullable().optional(),
    preferredWindowsJson: z
      .object({
        days: z.array(z.string()).max(7),
        startTime: z.string().regex(timeRe),
        endTime: z.string().regex(timeRe),
        peakFocus: z.string().max(40),
      })
      .nullable()
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid onboarding data.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [updated] = await db
      .update(learningProfiles)
      .set({
        ...parsed.data,
        completedAt: parsed.data.onboardingStatus === 'completed' ? new Date() : undefined,
        updatedAt: new Date(),
      })
      .where(eq(learningProfiles.userId, user.id))
      .returning();
    res.json({ learningProfile: updated });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/onboarding');
  }
});

coreRouter.post('/onboarding/complete', writeLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    displayName: z.string().trim().min(1).max(80).optional(),
    institution: z.string().trim().max(120).nullable().optional(),
    major: z.string().trim().max(120).nullable().optional(),
    academicYear: z.string().trim().max(40).nullable().optional(),
    dailyStudyGoalMin: z.number().int().min(15).max(960).optional(),
    weeklyStudyGoalMin: z.number().int().min(60).max(5040).optional(),
    timezone: z.string().trim().max(64).optional(),
    studyStyle: z.string().trim().max(120).nullable().optional(),
    strengthsText: z.string().trim().max(1000).nullable().optional(),
    weaknessesText: z.string().trim().max(1000).nullable().optional(),
    primaryGoalText: z.string().trim().max(400).nullable().optional(),
    preferredWindows: z
      .object({
        days: z.array(z.string()).max(7),
        startTime: z.string().regex(timeRe),
        endTime: z.string().regex(timeRe),
        peakFocus: z.string().max(40),
      })
      .optional(),
    subjects: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(80),
          color: z.string().regex(hexColorRe).default('#FF8066'),
          weeklyTargetHours: z.number().min(0.5).max(40).default(3),
          difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
          confidenceLevel: z.number().int().min(1).max(5).default(3),
          selfReportedFlag: z.enum(['strength', 'balanced', 'needs_focus']).default('balanced'),
          topics: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
        }),
      )
      .max(15)
      .optional(),
    exams: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(120),
          subjectName: z.string().trim().min(1).max(80),
          examDate: z.string().regex(dateRe),
        }),
      )
      .max(10)
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please review the onboarding fields and try again.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const data = parsed.data;

    await db.transaction(async (tx) => {
      if (data.displayName || data.institution !== undefined || data.major !== undefined || data.academicYear !== undefined) {
        await tx
          .update(users)
          .set({
            displayName: data.displayName ?? user.displayName,
            institution: data.institution ?? user.institution,
            major: data.major ?? user.major,
            academicYear: data.academicYear ?? user.academicYear,
            updatedAt: new Date(),
          })
          .where(eq(users.id, user.id));
      }

      await tx
        .update(userPreferences)
        .set({
          dailyStudyGoalMin: data.dailyStudyGoalMin ?? 180,
          weeklyStudyGoalMin: data.weeklyStudyGoalMin ?? 900,
          timezone: data.timezone ?? 'UTC',
          availableHoursJson: data.preferredWindows
            ? {
                days: data.preferredWindows.days,
                startTime: data.preferredWindows.startTime,
                endTime: data.preferredWindows.endTime,
                maxDailyHours: Math.max(1, Math.round((data.dailyStudyGoalMin ?? 180) / 60)),
              }
            : undefined,
          updatedAt: new Date(),
        })
        .where(eq(userPreferences.userId, user.id));

      await tx
        .update(learningProfiles)
        .set({
          onboardingStatus: 'completed',
          currentStep: 4,
          studyStyle: data.studyStyle ?? null,
          strengthsText: data.strengthsText ?? null,
          weaknessesText: data.weaknessesText ?? null,
          primaryGoalText: data.primaryGoalText ?? null,
          preferredWindowsJson: data.preferredWindows ?? null,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(learningProfiles.userId, user.id));

      const createdSubjectMap = new Map<string, number>();
      for (const s of data.subjects ?? []) {
        const [subRow] = await tx
          .insert(subjects)
          .values({
            userId: user.id,
            name: s.name,
            color: s.color,
            weeklyTargetHours: s.weeklyTargetHours.toFixed(2),
            difficulty: s.difficulty,
            confidenceLevel: s.confidenceLevel,
            selfReportedFlag: s.selfReportedFlag,
          })
          .returning();
        createdSubjectMap.set(s.name.toLowerCase(), subRow.id);
        for (let i = 0; i < (s.topics ?? []).length; i++) {
          await tx.insert(subjectTopics).values({
            userId: user.id,
            subjectId: subRow.id,
            topicTitle: s.topics![i],
            difficulty: s.difficulty,
            sortOrder: i,
          });
        }
      }

      for (const ex of data.exams ?? []) {
        await tx.insert(examinations).values({
          userId: user.id,
          subjectId: createdSubjectMap.get(ex.subjectName.toLowerCase()) ?? null,
          title: ex.title,
          subjectName: ex.subjectName,
          examDate: ex.examDate,
          status: 'upcoming',
        });
      }
    });

    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'POST /api/onboarding/complete');
  }
});

// Manual JSON backup export (important for Developer Edition where PITR is not available)
coreRouter.get('/export', async (req: AuthRequest, res) => {
  try {
    const { user, prefs, profile } = await withDbUser(req);
    const [subRows, topicRows, taskRows, sessRows, noteRows, examRows, exTopRows, goalRows, deckRows, cardRows, quizRows, qRows, attRows, achRows, xpRows, convRows, msgRows, repRows] =
      await Promise.all([
        db.select().from(subjects).where(eq(subjects.userId, user.id)),
        db.select().from(subjectTopics).where(eq(subjectTopics.userId, user.id)),
        db.select().from(tasks).where(eq(tasks.userId, user.id)),
        db.select().from(studySessions).where(eq(studySessions.userId, user.id)),
        db.select().from(notes).where(eq(notes.userId, user.id)),
        db.select().from(examinations).where(eq(examinations.userId, user.id)),
        db.select().from(examTopics).where(eq(examTopics.userId, user.id)),
        db.select().from(goals).where(eq(goals.userId, user.id)),
        db.select().from(flashcardDecks).where(eq(flashcardDecks.userId, user.id)),
        db.select().from(flashcards).where(eq(flashcards.userId, user.id)),
        db.select().from(quizzes).where(eq(quizzes.userId, user.id)),
        db.select().from(quizQuestions).where(eq(quizQuestions.userId, user.id)),
        db.select().from(quizAttempts).where(eq(quizAttempts.userId, user.id)),
        db.select().from(achievements).where(eq(achievements.userId, user.id)),
        db.select().from(xpEvents).where(eq(xpEvents.userId, user.id)),
        db.select().from(aiConversations).where(eq(aiConversations.userId, user.id)),
        db.select().from(aiMessages).where(eq(aiMessages.userId, user.id)),
        db.select().from(aiFeedbackReports).where(eq(aiFeedbackReports.userId, user.id)),
      ]);

    res.setHeader('Content-Disposition', 'attachment; filename="studysync-export.json"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.json({
      exportedAt: new Date().toISOString(),
      user,
      preferences: prefs,
      learningProfile: profile,
      subjects: subRows,
      subjectTopics: topicRows,
      tasks: taskRows,
      studySessions: sessRows,
      notes: noteRows,
      examinations: examRows,
      examTopics: exTopRows,
      goals: goalRows,
      flashcardDecks: deckRows,
      flashcards: cardRows,
      quizzes: quizRows,
      quizQuestions: qRows,
      quizAttempts: attRows,
      achievements: achRows,
      xpEvents: xpRows,
      aiConversations: convRows,
      aiMessages: msgRows,
      aiFeedbackReports: repRows,
    });
  } catch (err) {
    handleDbError(res, err, 'GET /api/export');
  }
});

// ==================== SUBJECTS & TOPICS ====================
const subjectBodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).nullable().optional(),
  color: z.string().regex(hexColorRe).default('#FF8066'),
  weeklyTargetHours: z.number().min(0.5).max(50).default(3),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  confidenceLevel: z.number().int().min(1).max(5).default(3),
  selfReportedFlag: z.enum(['strength', 'balanced', 'needs_focus']).default('balanced'),
});

coreRouter.get('/subjects', async (req: AuthRequest, res) => {
  try {
    const { user } = await withDbUser(req);
    const rows = await db
      .select()
      .from(subjects)
      .where(eq(subjects.userId, user.id))
      .orderBy(asc(subjects.name));
    res.json({ subjects: rows });
  } catch (err) {
    handleDbError(res, err, 'GET /api/subjects');
  }
});

coreRouter.post('/subjects', writeLimiter, async (req: AuthRequest, res) => {
  const parsed = subjectBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid subject name and target.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [created] = await db
      .insert(subjects)
      .values({
        userId: user.id,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        color: parsed.data.color,
        weeklyTargetHours: parsed.data.weeklyTargetHours.toFixed(2),
        difficulty: parsed.data.difficulty,
        confidenceLevel: parsed.data.confidenceLevel,
        selfReportedFlag: parsed.data.selfReportedFlag,
      })
      .returning();
    res.status(201).json({ subject: created });
  } catch (err) {
    handleDbError(res, err, 'POST /api/subjects');
  }
});

coreRouter.patch('/subjects/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid subject ID.' });
    return;
  }
  const parsed = subjectBodySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid subject updates.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [updated] = await db
      .update(subjects)
      .set({
        ...parsed.data,
        weeklyTargetHours:
          parsed.data.weeklyTargetHours !== undefined
            ? parsed.data.weeklyTargetHours.toFixed(2)
            : undefined,
        updatedAt: new Date(),
      })
      .where(and(eq(subjects.id, id), eq(subjects.userId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    res.json({ subject: updated });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/subjects/:id');
  }
});

coreRouter.delete('/subjects/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid subject ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(subjects)
      .where(and(eq(subjects.id, id), eq(subjects.userId, user.id)))
      .returning({ id: subjects.id });
    if (!deleted) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/subjects/:id');
  }
});

coreRouter.post('/subjects/:id/topics', writeLimiter, async (req: AuthRequest, res) => {
  const subjectId = parseId(req.params.id);
  if (!subjectId) {
    res.status(400).json({ error: 'Invalid subject ID.' });
    return;
  }
  const schema = z.object({
    chapterTitle: z.string().trim().max(120).nullable().optional(),
    topicTitle: z.string().trim().min(1).max(160),
    difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
    estimatedMin: z.number().int().min(5).max(600).default(30),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid topic details.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [subj] = await db
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.id, subjectId), eq(subjects.userId, user.id)));
    if (!subj) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    const [created] = await db
      .insert(subjectTopics)
      .values({
        userId: user.id,
        subjectId,
        chapterTitle: parsed.data.chapterTitle ?? null,
        topicTitle: parsed.data.topicTitle,
        difficulty: parsed.data.difficulty,
        estimatedMin: parsed.data.estimatedMin,
      })
      .returning();
    res.status(201).json({ topic: created });
  } catch (err) {
    handleDbError(res, err, 'POST /api/subjects/:id/topics');
  }
});

coreRouter.patch('/topics/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid topic ID.' });
    return;
  }
  const schema = z.object({
    chapterTitle: z.string().trim().max(120).nullable().optional(),
    topicTitle: z.string().trim().min(1).max(160).optional(),
    difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
    estimatedMin: z.number().int().min(5).max(600).optional(),
    isCompleted: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid topic updates.' });
    return;
  }
  try {
    const { user, prefs } = await withDbUser(req);
    const [updated] = await db
      .update(subjectTopics)
      .set({
        ...parsed.data,
        completedAt:
          parsed.data.isCompleted === undefined
            ? undefined
            : parsed.data.isCompleted
              ? new Date()
              : null,
      })
      .where(and(eq(subjectTopics.id, id), eq(subjectTopics.userId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Topic not found.' });
      return;
    }
    if (parsed.data.isCompleted) {
      const today = getLocalDateString(prefs?.timezone ?? 'UTC');
      await awardXpOnce({
        userId: user.id,
        eventType: 'topic_completed',
        sourceId: String(updated.id),
        xpDelta: 10,
        label: `Completed topic: ${updated.topicTitle}`,
        eventDate: today,
      });
    }
    res.json({ topic: updated });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/topics/:id');
  }
});

coreRouter.delete('/topics/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid topic ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(subjectTopics)
      .where(and(eq(subjectTopics.id, id), eq(subjectTopics.userId, user.id)))
      .returning({ id: subjectTopics.id });
    if (!deleted) {
      res.status(404).json({ error: 'Topic not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/topics/:id');
  }
});

// ==================== TASKS & KANBAN ====================
const taskBodySchema = z.object({
  subjectId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1500).nullable().optional(),
  dueDate: z.string().regex(dateRe).nullable().optional(),
  priority: z.enum(['high', 'medium', 'low']).default('medium'),
  estimatedMin: z.number().int().min(5).max(1440).default(30),
  status: z.enum(['not_started', 'in_progress', 'completed']).default('not_started'),
  sortOrder: z.number().int().min(0).optional(),
});

coreRouter.get('/tasks', async (req: AuthRequest, res) => {
  try {
    const { user } = await withDbUser(req);
    const rows = await db
      .select()
      .from(tasks)
      .where(eq(tasks.userId, user.id))
      .orderBy(asc(tasks.sortOrder), asc(tasks.dueDate), desc(tasks.id));
    res.json({ tasks: rows });
  } catch (err) {
    handleDbError(res, err, 'GET /api/tasks');
  }
});

coreRouter.post('/tasks', writeLimiter, async (req: AuthRequest, res) => {
  const parsed = taskBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid task title and fields.' });
    return;
  }
  try {
    const { user, prefs } = await withDbUser(req);
    if (parsed.data.subjectId) {
      const [subj] = await db
        .select({ id: subjects.id })
        .from(subjects)
        .where(and(eq(subjects.id, parsed.data.subjectId), eq(subjects.userId, user.id)));
      if (!subj) {
        res.status(404).json({ error: 'Selected subject not found.' });
        return;
      }
    }
    const [created] = await db
      .insert(tasks)
      .values({
        userId: user.id,
        subjectId: parsed.data.subjectId ?? null,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        dueDate: parsed.data.dueDate ?? null,
        priority: parsed.data.priority,
        estimatedMin: parsed.data.estimatedMin,
        status: parsed.data.status,
        sortOrder: parsed.data.sortOrder ?? 0,
        completedAt: parsed.data.status === 'completed' ? new Date() : null,
      })
      .returning();

    if (created.status === 'completed') {
      await awardXpOnce({
        userId: user.id,
        eventType: 'task_completed',
        sourceId: String(created.id),
        xpDelta: 15,
        label: `Completed task: ${created.title}`,
        eventDate: getLocalDateString(prefs?.timezone ?? 'UTC'),
      });
      await evaluateAchievementsAndChallenges(user.id, prefs?.timezone ?? 'UTC');
    }

    res.status(201).json({ task: created });
  } catch (err) {
    handleDbError(res, err, 'POST /api/tasks');
  }
});

coreRouter.patch('/tasks/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const parsed = taskBodySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task updates.' });
    return;
  }
  try {
    const { user, prefs } = await withDbUser(req);
    const [updated] = await db
      .update(tasks)
      .set({
        ...parsed.data,
        completedAt:
          parsed.data.status === undefined
            ? undefined
            : parsed.data.status === 'completed'
              ? new Date()
              : null,
      })
      .where(and(eq(tasks.id, id), eq(tasks.userId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    let unlocked: string[] = [];
    if (parsed.data.status === 'completed') {
      await awardXpOnce({
        userId: user.id,
        eventType: 'task_completed',
        sourceId: String(updated.id),
        xpDelta: 15,
        label: `Completed task: ${updated.title}`,
        eventDate: getLocalDateString(prefs?.timezone ?? 'UTC'),
      });
      unlocked = await evaluateAchievementsAndChallenges(user.id, prefs?.timezone ?? 'UTC');
    }

    res.json({ task: updated, newlyUnlocked: unlocked });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/tasks/:id');
  }
});

coreRouter.post('/tasks/reorder', writeLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    updates: z
      .array(
        z.object({
          id: z.number().int().positive(),
          status: z.enum(['not_started', 'in_progress', 'completed']),
          sortOrder: z.number().int().min(0),
        }),
      )
      .min(1)
      .max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reorder request.' });
    return;
  }
  try {
    const { user, prefs } = await withDbUser(req);
    const today = getLocalDateString(prefs?.timezone ?? 'UTC');
    await db.transaction(async (tx) => {
      for (const item of parsed.data.updates) {
        const [updated] = await tx
          .update(tasks)
          .set({
            status: item.status,
            sortOrder: item.sortOrder,
            completedAt: item.status === 'completed' ? new Date() : null,
          })
          .where(and(eq(tasks.id, item.id), eq(tasks.userId, user.id)))
          .returning();
        if (updated && item.status === 'completed') {
          await awardXpOnce({
            userId: user.id,
            eventType: 'task_completed',
            sourceId: String(updated.id),
            xpDelta: 15,
            label: `Completed task: ${updated.title}`,
            eventDate: today,
          });
        }
      }
    });
    const unlocked = await evaluateAchievementsAndChallenges(user.id, prefs?.timezone ?? 'UTC');
    res.json({ ok: true, newlyUnlocked: unlocked });
  } catch (err) {
    handleDbError(res, err, 'POST /api/tasks/reorder');
  }
});

coreRouter.delete('/tasks/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.userId, user.id)))
      .returning({ id: tasks.id });
    if (!deleted) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/tasks/:id');
  }
});

// ==================== STUDY SESSIONS & FOCUS LOG ====================
const sessionBodySchema = z.object({
  subjectId: z.number().int().positive().nullable().optional(),
  topicId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).nullable().optional(),
  date: z.string().regex(dateRe),
  startTime: z.string().regex(timeRe),
  endTime: z.string().regex(timeRe),
  allowOverlap: z.boolean().optional(),
});

coreRouter.get('/sessions', async (req: AuthRequest, res) => {
  try {
    const { user } = await withDbUser(req);
    const from = typeof req.query.from === 'string' && dateRe.test(req.query.from) ? req.query.from : null;
    const to = typeof req.query.to === 'string' && dateRe.test(req.query.to) ? req.query.to : null;
    const conditions = [eq(studySessions.userId, user.id)];
    if (from) conditions.push(gte(studySessions.date, from));
    if (to) conditions.push(lte(studySessions.date, to));
    const rows = await db
      .select()
      .from(studySessions)
      .where(and(...conditions))
      .orderBy(asc(studySessions.date), asc(studySessions.startTime));
    res.json({ sessions: rows });
  } catch (err) {
    handleDbError(res, err, 'GET /api/sessions');
  }
});

coreRouter.post('/sessions', writeLimiter, async (req: AuthRequest, res) => {
  const parsed = sessionBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid title, date, and start/end times.' });
    return;
  }
  const sMin = timeToMinutes(parsed.data.startTime);
  const eMin = timeToMinutes(parsed.data.endTime);
  if (eMin <= sMin) {
    res.status(400).json({ error: 'End time must be after start time.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    if (!parsed.data.allowOverlap) {
      const conflict = await findConflictingSession(
        user.id,
        parsed.data.date,
        parsed.data.startTime,
        parsed.data.endTime,
      );
      if (conflict) {
        res.status(409).json({
          error: `Overlaps with "${conflict.title}" (${conflict.startTime}–${conflict.endTime}). Pick another slot or reschedule.`,
          code: 'schedule_conflict',
          conflict,
        });
        return;
      }
    }

    const [created] = await db
      .insert(studySessions)
      .values({
        userId: user.id,
        subjectId: parsed.data.subjectId ?? null,
        topicId: parsed.data.topicId ?? null,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        date: parsed.data.date,
        startTime: parsed.data.startTime,
        endTime: parsed.data.endTime,
        plannedDurationMin: eMin - sMin,
        actualDurationMin: 0,
        pausedDurationMin: 0,
        sessionOutcome: 'planned',
        isCompleted: false,
        source: 'planner',
      })
      .returning();
    res.status(201).json({ session: created });
  } catch (err) {
    handleDbError(res, err, 'POST /api/sessions');
  }
});

coreRouter.post('/sessions/batch', writeLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    sessions: z
      .array(
        z.object({
          subjectId: z.number().int().positive().nullable().optional(),
          title: z.string().trim().min(1).max(160),
          description: z.string().trim().max(500).nullable().optional(),
          date: z.string().regex(dateRe),
          startTime: z.string().regex(timeRe),
          endTime: z.string().regex(timeRe),
          source: z.enum(['planner', 'ai_timetable']).default('ai_timetable'),
        }),
      )
      .min(1)
      .max(60),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid timetable batch payload.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const createdRows: typeof studySessions.$inferSelect[] = [];
    const skippedConflicts: { title: string; date: string; startTime: string; endTime: string; reason: string }[] = [];

    // Check against existing DB sessions and within the batch itself
    for (const item of parsed.data.sessions) {
      const sMin = timeToMinutes(item.startTime);
      const eMin = timeToMinutes(item.endTime);
      if (eMin <= sMin) {
        skippedConflicts.push({ ...item, reason: 'End time must be after start time.' });
        continue;
      }
      const existingConflict = await findConflictingSession(user.id, item.date, item.startTime, item.endTime);
      const batchConflict = createdRows.find(
        (c) => c.date === item.date && minutesOverlap(item.startTime, item.endTime, c.startTime, c.endTime),
      );
      if (existingConflict || batchConflict) {
        skippedConflicts.push({
          ...item,
          reason: `Overlaps with "${(existingConflict ?? batchConflict)!.title}".`,
        });
        continue;
      }
      const [row] = await db
        .insert(studySessions)
        .values({
          userId: user.id,
          subjectId: item.subjectId ?? null,
          title: item.title,
          description: item.description ?? null,
          date: item.date,
          startTime: item.startTime,
          endTime: item.endTime,
          plannedDurationMin: eMin - sMin,
          actualDurationMin: 0,
          pausedDurationMin: 0,
          sessionOutcome: 'planned',
          isCompleted: false,
          source: item.source,
        })
        .returning();
      createdRows.push(row);
    }

    res.status(201).json({ sessions: createdRows, skippedConflicts });
  } catch (err) {
    handleDbError(res, err, 'POST /api/sessions/batch');
  }
});

coreRouter.patch('/sessions/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid session ID.' });
    return;
  }
  const parsed = sessionBodySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid session updates.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [existing] = await db
      .select()
      .from(studySessions)
      .where(and(eq(studySessions.id, id), eq(studySessions.userId, user.id)));
    if (!existing) {
      res.status(404).json({ error: 'Study session not found.' });
      return;
    }

    const nextDate = parsed.data.date ?? existing.date;
    const nextStart = parsed.data.startTime ?? existing.startTime;
    const nextEnd = parsed.data.endTime ?? existing.endTime;
    const sMin = timeToMinutes(nextStart);
    const eMin = timeToMinutes(nextEnd);
    if (eMin <= sMin) {
      res.status(400).json({ error: 'End time must be after start time.' });
      return;
    }
    if (!parsed.data.allowOverlap) {
      const conflict = await findConflictingSession(user.id, nextDate, nextStart, nextEnd, id);
      if (conflict) {
        res.status(409).json({
          error: `Overlaps with "${conflict.title}" (${conflict.startTime}–${conflict.endTime}).`,
          code: 'schedule_conflict',
          conflict,
        });
        return;
      }
    }

    const [updated] = await db
      .update(studySessions)
      .set({
        subjectId: parsed.data.subjectId !== undefined ? parsed.data.subjectId : existing.subjectId,
        topicId: parsed.data.topicId !== undefined ? parsed.data.topicId : existing.topicId,
        title: parsed.data.title ?? existing.title,
        description: parsed.data.description !== undefined ? parsed.data.description : existing.description,
        date: nextDate,
        startTime: nextStart,
        endTime: nextEnd,
        plannedDurationMin: eMin - sMin,
      })
      .where(and(eq(studySessions.id, id), eq(studySessions.userId, user.id)))
      .returning();
    res.json({ session: updated });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/sessions/:id');
  }
});

coreRouter.post('/sessions/:id/complete', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid session ID.' });
    return;
  }
  try {
    const { user, prefs } = await withDbUser(req);
    const [existing] = await db
      .select()
      .from(studySessions)
      .where(and(eq(studySessions.id, id), eq(studySessions.userId, user.id)));
    if (!existing) {
      res.status(404).json({ error: 'Study session not found.' });
      return;
    }

    const activeMin = existing.actualDurationMin > 0 ? existing.actualDurationMin : existing.plannedDurationMin;
    const [updated] = await db
      .update(studySessions)
      .set({
        isCompleted: true,
        sessionOutcome: 'completed',
        actualDurationMin: activeMin,
        completedAt: existing.completedAt ?? new Date(),
      })
      .where(and(eq(studySessions.id, id), eq(studySessions.userId, user.id)))
      .returning();

    const xpEarned = await awardXpOnce({
      userId: user.id,
      eventType: 'session_completed',
      sourceId: `session:${updated.id}`,
      xpDelta: Math.min(120, activeMin) + 15,
      label: `Completed session: ${updated.title}`,
      eventDate: updated.date,
      enforceDailySessionCap: true,
    });
    const newlyUnlocked = await evaluateAchievementsAndChallenges(user.id, prefs?.timezone ?? 'UTC');

    res.json({ session: updated, xpEarned, newlyUnlocked });
  } catch (err) {
    handleDbError(res, err, 'POST /api/sessions/:id/complete');
  }
});

// Idempotent Focus Room logger enforcing accounting rules (partial >= 5 min, paused excluded, unique client_session_key)
coreRouter.post('/sessions/focus-log', writeLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    clientSessionKey: z.string().trim().min(8).max(100),
    subjectId: z.number().int().positive().nullable().optional(),
    topicId: z.number().int().positive().nullable().optional(),
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(1000).nullable().optional(),
    plannedDurationMin: z.number().int().min(1).max(240),
    actualDurationMin: z.number().int().min(0).max(240),
    pausedDurationMin: z.number().int().min(0).max(480).default(0),
    outcome: z.enum(['partial', 'completed']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid focus session log data.' });
    return;
  }
  const d = parsed.data;
  if (d.actualDurationMin < PARTIAL_MIN_MINUTES) {
    res.status(400).json({
      error: `Sessions require at least ${PARTIAL_MIN_MINUTES} active minutes to be logged.`,
      code: 'below_minimum_minutes',
    });
    return;
  }
  try {
    const { user, prefs } = await withDbUser(req);
    const tz = prefs?.timezone ?? 'UTC';
    const today = getLocalDateString(tz);

    // Idempotency check: duplicate clientSessionKey returns existing record without double-counting
    const [existing] = await db
      .select()
      .from(studySessions)
      .where(
        and(
          eq(studySessions.userId, user.id),
          eq(studySessions.clientSessionKey, d.clientSessionKey),
        ),
      );
    if (existing) {
      res.status(200).json({ session: existing, duplicate: true, xpEarned: 0, newlyUnlocked: [] });
      return;
    }

    const now = new Date();
    const endH = String(now.getHours()).padStart(2, '0');
    const endM = String(now.getMinutes()).padStart(2, '0');
    const startDt = new Date(now.getTime() - d.actualDurationMin * 60000);
    const startH = String(startDt.getHours()).padStart(2, '0');
    const startM = String(startDt.getMinutes()).padStart(2, '0');

    const [created] = await db
      .insert(studySessions)
      .values({
        userId: user.id,
        subjectId: d.subjectId ?? null,
        topicId: d.topicId ?? null,
        clientSessionKey: d.clientSessionKey,
        title: d.title,
        description: d.description ?? null,
        date: today,
        startTime: `${startH}:${startM}`,
        endTime: `${endH}:${endM}`,
        plannedDurationMin: d.plannedDurationMin,
        actualDurationMin: d.actualDurationMin,
        pausedDurationMin: d.pausedDurationMin,
        sessionOutcome: d.outcome,
        isCompleted: d.outcome === 'completed',
        source: 'focus_timer',
        completedAt: now,
      })
      .returning();

    const xpBase =
      d.outcome === 'completed'
        ? Math.min(120, d.actualDurationMin) + 15
        : Math.min(15, d.actualDurationMin);
    const xpEarned = await awardXpOnce({
      userId: user.id,
      eventType: d.outcome === 'completed' ? 'session_completed' : 'session_partial',
      sourceId: `focus:${d.clientSessionKey}`,
      xpDelta: xpBase,
      label:
        d.outcome === 'completed'
          ? `Focus session completed (${d.actualDurationMin}m)`
          : `Partial focus logged (${d.actualDurationMin}m)`,
      eventDate: today,
      enforceDailySessionCap: true,
    });

    const newlyUnlocked = await evaluateAchievementsAndChallenges(user.id, tz);
    res.status(201).json({
      session: created,
      duplicate: false,
      xpEarned,
      newlyUnlocked,
      streakThresholdMin: STREAK_MIN_DAILY_MINUTES,
    });
  } catch (err) {
    handleDbError(res, err, 'POST /api/sessions/focus-log');
  }
});

coreRouter.delete('/sessions/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid session ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(studySessions)
      .where(and(eq(studySessions.id, id), eq(studySessions.userId, user.id)))
      .returning({ id: studySessions.id });
    if (!deleted) {
      res.status(404).json({ error: 'Study session not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/sessions/:id');
  }
});

// ==================== NOTES & ATTACHMENTS ====================
const noteBodySchema = z.object({
  subjectId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(400).nullable().optional(),
  contentHtml: z.string().max(150000).default(''),
  aiSummary: z.string().max(15000).nullable().optional(),
  keyPointsJson: z.array(z.string().max(500)).max(30).nullable().optional(),
  isPinned: z.boolean().optional(),
  isFavorite: z.boolean().optional(),
  isAiGenerated: z.boolean().optional(),
  aiEdited: z.boolean().optional(),
});

coreRouter.get('/notes', async (req: AuthRequest, res) => {
  try {
    const { user } = await withDbUser(req);
    const rows = await db
      .select()
      .from(notes)
      .where(eq(notes.userId, user.id))
      .orderBy(desc(notes.isPinned), desc(notes.updatedAt));
    res.json({ notes: rows });
  } catch (err) {
    handleDbError(res, err, 'GET /api/notes');
  }
});

coreRouter.post('/notes', writeLimiter, async (req: AuthRequest, res) => {
  const parsed = noteBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a note title.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const cleanHtml = sanitizeNoteHtml(parsed.data.contentHtml);
    const plainText = htmlToPlainText(cleanHtml);
    const [created] = await db
      .insert(notes)
      .values({
        userId: user.id,
        subjectId: parsed.data.subjectId ?? null,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        contentHtml: cleanHtml,
        plainText,
        aiSummary: parsed.data.aiSummary ?? null,
        keyPointsJson: parsed.data.keyPointsJson ?? null,
        isPinned: parsed.data.isPinned ?? false,
        isFavorite: parsed.data.isFavorite ?? false,
        isAiGenerated: parsed.data.isAiGenerated ?? false,
      })
      .returning();
    res.status(201).json({ note: created });
  } catch (err) {
    handleDbError(res, err, 'POST /api/notes');
  }
});

coreRouter.patch('/notes/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid note ID.' });
    return;
  }
  const parsed = noteBodySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid note updates.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const cleanHtml = parsed.data.contentHtml !== undefined ? sanitizeNoteHtml(parsed.data.contentHtml) : undefined;
    const plainText = cleanHtml !== undefined ? htmlToPlainText(cleanHtml) : undefined;

    const [updated] = await db
      .update(notes)
      .set({
        ...parsed.data,
        contentHtml: cleanHtml,
        plainText,
        updatedAt: new Date(),
      })
      .where(and(eq(notes.id, id), eq(notes.userId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    res.json({ note: updated });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/notes/:id');
  }
});

coreRouter.delete('/notes/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid note ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(notes)
      .where(and(eq(notes.id, id), eq(notes.userId, user.id)))
      .returning({ id: notes.id });
    if (!deleted) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/notes/:id');
  }
});

coreRouter.post('/notes/:id/attachments', uploadLimiter, async (req: AuthRequest, res) => {
  const noteId = parseId(req.params.id);
  if (!noteId) {
    res.status(400).json({ error: 'Invalid note ID.' });
    return;
  }
  const schema = z.object({
    fileName: z.string().trim().min(1).max(160),
    mimeType: z.string().trim().max(150).default('application/octet-stream'),
    contentBase64: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please select a valid file to upload.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [noteRow] = await db
      .select({ id: notes.id })
      .from(notes)
      .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)));
    if (!noteRow) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }

    const existingForNote = await db
      .select({ id: noteAttachments.id })
      .from(noteAttachments)
      .where(and(eq(noteAttachments.userId, user.id), eq(noteAttachments.noteId, noteId)));
    if (existingForNote.length >= MAX_ATTACHMENTS_PER_NOTE) {
      res.status(400).json({ error: `Each note supports up to ${MAX_ATTACHMENTS_PER_NOTE} attachments.` });
      return;
    }

    const rawBase64 = parsed.data.contentBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(rawBase64, 'base64');
    const validation = validateAttachmentBuffer(parsed.data.fileName, parsed.data.mimeType, buffer);
    if (!validation.valid) {
      res.status(buffer.length > 5 * 1024 * 1024 ? 413 : 400).json({ error: validation.error });
      return;
    }

    const [usage] = await db
      .select({ usedBytes: sql<number>`COALESCE(SUM(${noteAttachments.sizeBytes}), 0)::int` })
      .from(noteAttachments)
      .where(eq(noteAttachments.userId, user.id));
    if ((usage?.usedBytes ?? 0) + buffer.length > MAX_USER_STORAGE_BYTES) {
      res.status(413).json({ error: 'Account attachment storage quota (50 MB) reached. Delete old files to upload more.' });
      return;
    }

    const safeMime = validation.normalizedMime ?? 'application/octet-stream';
    const extraction = await extractTextFromAttachment(safeMime, buffer);

    const [created] = await db
      .insert(noteAttachments)
      .values({
        userId: user.id,
        noteId,
        fileName: sanitizeDownloadFilename(parsed.data.fileName),
        mimeType: safeMime,
        sizeBytes: buffer.length,
        storageBackend: getActiveStorageBackend(),
        contentBase64: buffer.toString('base64'),
        sha256Hash: sha256Hex(buffer),
        extractedText: extraction.extractedText,
        extractionStatus: extraction.status,
        extractionNote: extraction.note,
      })
      .returning({
        id: noteAttachments.id,
        noteId: noteAttachments.noteId,
        fileName: noteAttachments.fileName,
        mimeType: noteAttachments.mimeType,
        sizeBytes: noteAttachments.sizeBytes,
        storageBackend: noteAttachments.storageBackend,
        extractionStatus: noteAttachments.extractionStatus,
        extractionNote: noteAttachments.extractionNote,
        createdAt: noteAttachments.createdAt,
      });

    res.status(201).json({ attachment: created });
  } catch (err) {
    handleDbError(res, err, 'POST /api/notes/:id/attachments');
  }
});

coreRouter.get('/attachments/:id/download', async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid attachment ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [row] = await db
      .select()
      .from(noteAttachments)
      .where(and(eq(noteAttachments.id, id), eq(noteAttachments.userId, user.id)));
    if (!row || !row.contentBase64) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    const buf = Buffer.from(row.contentBase64, 'base64');
    res.setHeader('Content-Type', row.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeDownloadFilename(row.fileName)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(buf.length));
    res.send(buf);
  } catch (err) {
    handleDbError(res, err, 'GET /api/attachments/:id/download');
  }
});

coreRouter.delete('/attachments/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid attachment ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(noteAttachments)
      .where(and(eq(noteAttachments.id, id), eq(noteAttachments.userId, user.id)))
      .returning({ id: noteAttachments.id });
    if (!deleted) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/attachments/:id');
  }
});

// ==================== FLASHCARDS & QUIZZES ====================
coreRouter.post('/decks', writeLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    subjectId: z.number().int().positive().nullable().optional(),
    noteId: z.number().int().positive().nullable().optional(),
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(400).nullable().optional(),
    cards: z
      .array(
        z.object({
          front: z.string().trim().min(1).max(600),
          back: z.string().trim().min(1).max(1200),
          hint: z.string().trim().max(300).nullable().optional(),
          isAiGenerated: z.boolean().optional(),
        }),
      )
      .max(50)
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid deck title.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deck] = await db
      .insert(flashcardDecks)
      .values({
        userId: user.id,
        subjectId: parsed.data.subjectId ?? null,
        noteId: parsed.data.noteId ?? null,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
      })
      .returning();

    const createdCards = [];
    for (const c of parsed.data.cards ?? []) {
      const [row] = await db
        .insert(flashcards)
        .values({
          userId: user.id,
          deckId: deck.id,
          front: c.front,
          back: c.back,
          hint: c.hint ?? null,
          isAiGenerated: c.isAiGenerated ?? false,
        })
        .returning();
      createdCards.push(row);
    }
    res.status(201).json({ deck, cards: createdCards });
  } catch (err) {
    handleDbError(res, err, 'POST /api/decks');
  }
});

coreRouter.delete('/decks/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid deck ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(flashcardDecks)
      .where(and(eq(flashcardDecks.id, id), eq(flashcardDecks.userId, user.id)))
      .returning({ id: flashcardDecks.id });
    if (!deleted) {
      res.status(404).json({ error: 'Deck not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/decks/:id');
  }
});

coreRouter.post('/decks/:id/cards', writeLimiter, async (req: AuthRequest, res) => {
  const deckId = parseId(req.params.id);
  if (!deckId) {
    res.status(400).json({ error: 'Invalid deck ID.' });
    return;
  }
  const schema = z.object({
    front: z.string().trim().min(1).max(600),
    back: z.string().trim().min(1).max(1200),
    hint: z.string().trim().max(300).nullable().optional(),
    isAiGenerated: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Both front and back are required for a flashcard.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deck] = await db
      .select({ id: flashcardDecks.id })
      .from(flashcardDecks)
      .where(and(eq(flashcardDecks.id, deckId), eq(flashcardDecks.userId, user.id)));
    if (!deck) {
      res.status(404).json({ error: 'Deck not found.' });
      return;
    }
    const [card] = await db
      .insert(flashcards)
      .values({
        userId: user.id,
        deckId,
        front: parsed.data.front,
        back: parsed.data.back,
        hint: parsed.data.hint ?? null,
        isAiGenerated: parsed.data.isAiGenerated ?? false,
      })
      .returning();
    res.status(201).json({ card });
  } catch (err) {
    handleDbError(res, err, 'POST /api/decks/:id/cards');
  }
});

coreRouter.patch('/cards/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid card ID.' });
    return;
  }
  const schema = z.object({
    front: z.string().trim().min(1).max(600).optional(),
    back: z.string().trim().min(1).max(1200).optional(),
    hint: z.string().trim().max(300).nullable().optional(),
    masteryLevel: z.enum(['new', 'learning', 'known']).optional(),
    reviewed: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid flashcard updates.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [updated] = await db
      .update(flashcards)
      .set({
        front: parsed.data.front,
        back: parsed.data.back,
        hint: parsed.data.hint,
        masteryLevel: parsed.data.masteryLevel,
        isEdited: parsed.data.front !== undefined || parsed.data.back !== undefined ? true : undefined,
        reviewCount: parsed.data.reviewed ? sql`${flashcards.reviewCount} + 1` : undefined,
        lastReviewedAt: parsed.data.reviewed ? new Date() : undefined,
      })
      .where(and(eq(flashcards.id, id), eq(flashcards.userId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Flashcard not found.' });
      return;
    }
    res.json({ card: updated });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/cards/:id');
  }
});

coreRouter.delete('/cards/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid card ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(flashcards)
      .where(and(eq(flashcards.id, id), eq(flashcards.userId, user.id)))
      .returning({ id: flashcards.id });
    if (!deleted) {
      res.status(404).json({ error: 'Flashcard not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/cards/:id');
  }
});

// Quizzes (with authoritative server-side grading)
coreRouter.post('/quizzes', writeLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    subjectId: z.number().int().positive().nullable().optional(),
    noteId: z.number().int().positive().nullable().optional(),
    title: z.string().trim().min(1).max(140),
    topic: z.string().trim().min(1).max(140),
    difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
    isAiGenerated: z.boolean().optional(),
    questions: z
      .array(
        z.object({
          prompt: z.string().trim().min(1).max(800),
          options: z.array(z.string().trim().min(1).max(300)).length(4),
          correctIndex: z.number().int().min(0).max(3),
          explanation: z.string().trim().max(800).default(''),
        }),
      )
      .min(1)
      .max(25),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a quiz title, topic, and at least one 4-option question.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [quiz] = await db
      .insert(quizzes)
      .values({
        userId: user.id,
        subjectId: parsed.data.subjectId ?? null,
        noteId: parsed.data.noteId ?? null,
        title: parsed.data.title,
        topic: parsed.data.topic,
        difficulty: parsed.data.difficulty,
        isAiGenerated: parsed.data.isAiGenerated ?? false,
      })
      .returning();

    const createdQuestions = [];
    for (let i = 0; i < parsed.data.questions.length; i++) {
      const q = parsed.data.questions[i];
      const [row] = await db
        .insert(quizQuestions)
        .values({
          userId: user.id,
          quizId: quiz.id,
          prompt: q.prompt,
          optionsJson: q.options,
          correctIndex: q.correctIndex,
          explanation: q.explanation,
          sortOrder: i,
        })
        .returning();
      createdQuestions.push(row);
    }
    res.status(201).json({ quiz, questions: createdQuestions });
  } catch (err) {
    handleDbError(res, err, 'POST /api/quizzes');
  }
});

coreRouter.patch('/quiz-questions/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid question ID.' });
    return;
  }
  const schema = z.object({
    prompt: z.string().trim().min(1).max(800).optional(),
    options: z.array(z.string().trim().min(1).max(300)).length(4).optional(),
    correctIndex: z.number().int().min(0).max(3).optional(),
    explanation: z.string().trim().max(800).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid question update.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [updated] = await db
      .update(quizQuestions)
      .set({
        prompt: parsed.data.prompt,
        optionsJson: parsed.data.options,
        correctIndex: parsed.data.correctIndex,
        explanation: parsed.data.explanation,
        isEdited: true,
      })
      .where(and(eq(quizQuestions.id, id), eq(quizQuestions.userId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    res.json({ question: updated });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/quiz-questions/:id');
  }
});

coreRouter.delete('/quizzes/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid quiz ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(quizzes)
      .where(and(eq(quizzes.id, id), eq(quizzes.userId, user.id)))
      .returning({ id: quizzes.id });
    if (!deleted) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/quizzes/:id');
  }
});

coreRouter.post('/quizzes/:id/attempts', writeLimiter, async (req: AuthRequest, res) => {
  const quizId = parseId(req.params.id);
  if (!quizId) {
    res.status(400).json({ error: 'Invalid quiz ID.' });
    return;
  }
  const schema = z.object({
    answers: z.record(z.string(), z.number().int().min(0).max(3).nullable()),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid answers submission.' });
    return;
  }
  try {
    const { user, prefs } = await withDbUser(req);
    const [quiz] = await db
      .select()
      .from(quizzes)
      .where(and(eq(quizzes.id, quizId), eq(quizzes.userId, user.id)));
    if (!quiz) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    const questions = await db
      .select()
      .from(quizQuestions)
      .where(and(eq(quizQuestions.userId, user.id), eq(quizQuestions.quizId, quizId)))
      .orderBy(asc(quizQuestions.sortOrder), asc(quizQuestions.id));
    if (questions.length === 0) {
      res.status(400).json({ error: 'Quiz has no questions to grade.' });
      return;
    }

    // Authoritative server-side grading ignoring any client-computed scores
    let correctCount = 0;
    const graded = questions.map((q) => {
      const rawSelected = parsed.data.answers[String(q.id)];
      const selectedIndex = typeof rawSelected === 'number' ? rawSelected : null;
      const isCorrect = selectedIndex === q.correctIndex;
      if (isCorrect) correctCount += 1;
      return {
        questionId: q.id,
        selectedIndex,
        correctIndex: q.correctIndex,
        isCorrect,
      };
    });
    const scorePercent = Number(((correctCount / questions.length) * 100).toFixed(2));

    const [attempt] = await db
      .insert(quizAttempts)
      .values({
        userId: user.id,
        quizId,
        answersJson: graded,
        correctCount,
        totalCount: questions.length,
        scorePercent: scorePercent.toFixed(2),
      })
      .returning();

    const today = getLocalDateString(prefs?.timezone ?? 'UTC');
    await awardXpOnce({
      userId: user.id,
      eventType: 'quiz_attempt',
      sourceId: String(attempt.id),
      xpDelta: 10 + correctCount * 4,
      label: `Completed quiz: ${quiz.title} (${scorePercent}%)`,
      eventDate: today,
    });
    const newlyUnlocked = await evaluateAchievementsAndChallenges(user.id, prefs?.timezone ?? 'UTC');

    res.status(201).json({
      attempt,
      explanations: questions.map((q) => ({ questionId: q.id, explanation: q.explanation, correctIndex: q.correctIndex })),
      newlyUnlocked,
    });
  } catch (err) {
    handleDbError(res, err, 'POST /api/quizzes/:id/attempts');
  }
});

// ==================== EXAMINATIONS ====================
const examBodySchema = z.object({
  subjectId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(140),
  subjectName: z.string().trim().min(1).max(80),
  examDate: z.string().regex(dateRe),
  examTime: z.string().trim().max(20).nullable().optional(),
  location: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(['upcoming', 'preparing', 'ready', 'completed']).default('upcoming'),
});

coreRouter.post('/exams', writeLimiter, async (req: AuthRequest, res) => {
  const parsed = examBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide valid exam details and date.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [created] = await db
      .insert(examinations)
      .values({
        userId: user.id,
        subjectId: parsed.data.subjectId ?? null,
        title: parsed.data.title,
        subjectName: parsed.data.subjectName,
        examDate: parsed.data.examDate,
        examTime: parsed.data.examTime ?? null,
        location: parsed.data.location ?? null,
        description: parsed.data.description ?? null,
        status: parsed.data.status,
      })
      .returning();
    res.status(201).json({ examination: created });
  } catch (err) {
    handleDbError(res, err, 'POST /api/exams');
  }
});

coreRouter.patch('/exams/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }
  const parsed = examBodySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid exam updates.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [updated] = await db
      .update(examinations)
      .set(parsed.data)
      .where(and(eq(examinations.id, id), eq(examinations.userId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }
    res.json({ examination: updated });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/exams/:id');
  }
});

coreRouter.delete('/exams/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(examinations)
      .where(and(eq(examinations.id, id), eq(examinations.userId, user.id)))
      .returning({ id: examinations.id });
    if (!deleted) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/exams/:id');
  }
});

coreRouter.post('/exams/:id/topics', writeLimiter, async (req: AuthRequest, res) => {
  const examId = parseId(req.params.id);
  if (!examId) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }
  const schema = z.object({ title: z.string().trim().min(1).max(160) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Topic title is required.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [exam] = await db
      .select({ id: examinations.id })
      .from(examinations)
      .where(and(eq(examinations.id, examId), eq(examinations.userId, user.id)));
    if (!exam) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }
    const [created] = await db
      .insert(examTopics)
      .values({ userId: user.id, examinationId: examId, title: parsed.data.title })
      .returning();
    res.status(201).json({ topic: created });
  } catch (err) {
    handleDbError(res, err, 'POST /api/exams/:id/topics');
  }
});

coreRouter.patch('/exam-topics/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid topic ID.' });
    return;
  }
  const schema = z.object({
    title: z.string().trim().min(1).max(160).optional(),
    isCompleted: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid exam topic update.' });
    return;
  }
  try {
    const { user, prefs } = await withDbUser(req);
    const [updated] = await db
      .update(examTopics)
      .set(parsed.data)
      .where(and(eq(examTopics.id, id), eq(examTopics.userId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Exam topic not found.' });
      return;
    }
    const newlyUnlocked = await evaluateAchievementsAndChallenges(user.id, prefs?.timezone ?? 'UTC');
    res.json({ topic: updated, newlyUnlocked });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/exam-topics/:id');
  }
});

coreRouter.delete('/exam-topics/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid topic ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(examTopics)
      .where(and(eq(examTopics.id, id), eq(examTopics.userId, user.id)))
      .returning({ id: examTopics.id });
    if (!deleted) {
      res.status(404).json({ error: 'Exam topic not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/exam-topics/:id');
  }
});

// ==================== GOALS ====================
const goalBodySchema = z.object({
  subjectId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(140),
  description: z.string().trim().max(500).nullable().optional(),
  category: z.enum(['study_hours', 'tasks', 'streak', 'topics', 'quizzes', 'custom']).default('custom'),
  targetValue: z.number().positive().max(10000),
  currentValue: z.number().min(0).max(10000).default(0),
  unit: z.string().trim().min(1).max(40).default('units'),
  deadline: z.string().regex(dateRe).nullable().optional(),
  isCompleted: z.boolean().optional(),
});

coreRouter.post('/goals', writeLimiter, async (req: AuthRequest, res) => {
  const parsed = goalBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid goal title and positive target.' });
    return;
  }
  try {
    const { user, prefs } = await withDbUser(req);
    const done = parsed.data.isCompleted || parsed.data.currentValue >= parsed.data.targetValue;
    const [created] = await db
      .insert(goals)
      .values({
        userId: user.id,
        subjectId: parsed.data.subjectId ?? null,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        category: parsed.data.category,
        targetValue: parsed.data.targetValue.toFixed(2),
        currentValue: parsed.data.currentValue.toFixed(2),
        unit: parsed.data.unit,
        deadline: parsed.data.deadline ?? null,
        isCompleted: done,
        completedAt: done ? new Date() : null,
      })
      .returning();
    let unlocked: string[] = [];
    if (done) {
      await awardXpOnce({
        userId: user.id,
        eventType: 'goal_completed',
        sourceId: String(created.id),
        xpDelta: 40,
        label: `Goal completed: ${created.title}`,
        eventDate: getLocalDateString(prefs?.timezone ?? 'UTC'),
      });
      unlocked = await evaluateAchievementsAndChallenges(user.id, prefs?.timezone ?? 'UTC');
    }
    res.status(201).json({ goal: created, newlyUnlocked: unlocked });
  } catch (err) {
    handleDbError(res, err, 'POST /api/goals');
  }
});

coreRouter.patch('/goals/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid goal ID.' });
    return;
  }
  const parsed = goalBodySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid goal updates.' });
    return;
  }
  try {
    const { user, prefs } = await withDbUser(req);
    const [existing] = await db
      .select()
      .from(goals)
      .where(and(eq(goals.id, id), eq(goals.userId, user.id)));
    if (!existing) {
      res.status(404).json({ error: 'Goal not found.' });
      return;
    }
    const nextCurrent = parsed.data.currentValue ?? Number(existing.currentValue);
    const nextTarget = parsed.data.targetValue ?? Number(existing.targetValue);
    const done = parsed.data.isCompleted !== undefined ? parsed.data.isCompleted : nextCurrent >= nextTarget;

    const [updated] = await db
      .update(goals)
      .set({
        subjectId: parsed.data.subjectId !== undefined ? parsed.data.subjectId : existing.subjectId,
        title: parsed.data.title ?? existing.title,
        description: parsed.data.description !== undefined ? parsed.data.description : existing.description,
        category: parsed.data.category ?? existing.category,
        targetValue: nextTarget.toFixed(2),
        currentValue: nextCurrent.toFixed(2),
        unit: parsed.data.unit ?? existing.unit,
        deadline: parsed.data.deadline !== undefined ? parsed.data.deadline : existing.deadline,
        isCompleted: done,
        completedAt: done ? existing.completedAt ?? new Date() : null,
      })
      .where(and(eq(goals.id, id), eq(goals.userId, user.id)))
      .returning();

    let unlocked: string[] = [];
    if (done) {
      await awardXpOnce({
        userId: user.id,
        eventType: 'goal_completed',
        sourceId: String(updated.id),
        xpDelta: 40,
        label: `Goal completed: ${updated.title}`,
        eventDate: getLocalDateString(prefs?.timezone ?? 'UTC'),
      });
      unlocked = await evaluateAchievementsAndChallenges(user.id, prefs?.timezone ?? 'UTC');
    }

    res.json({ goal: updated, newlyUnlocked: unlocked });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/goals/:id');
  }
});

coreRouter.delete('/goals/:id', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid goal ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [deleted] = await db
      .delete(goals)
      .where(and(eq(goals.id, id), eq(goals.userId, user.id)))
      .returning({ id: goals.id });
    if (!deleted) {
      res.status(404).json({ error: 'Goal not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    handleDbError(res, err, 'DELETE /api/goals/:id');
  }
});

// ==================== ANALYTICS, XP & NOTIFICATIONS ====================
coreRouter.get('/analytics', async (req: AuthRequest, res) => {
  try {
    const { user, prefs } = await withDbUser(req);
    const analytics = await buildAnalyticsSnapshot(user.id, prefs?.timezone ?? 'UTC');
    res.json({ analytics });
  } catch (err) {
    handleDbError(res, err, 'GET /api/analytics');
  }
});

coreRouter.get('/xp-history', async (req: AuthRequest, res) => {
  try {
    const { user } = await withDbUser(req);
    const rows = await db
      .select()
      .from(xpEvents)
      .where(eq(xpEvents.userId, user.id))
      .orderBy(desc(xpEvents.createdAt))
      .limit(50);
    res.json({ xpEvents: rows });
  } catch (err) {
    handleDbError(res, err, 'GET /api/xp-history');
  }
});

coreRouter.post('/notifications/sync', async (req: AuthRequest, res) => {
  try {
    const { user } = await withDbUser(req);
    const rows = await syncNotificationsForUser(user.id);
    res.json({ notifications: rows });
  } catch (err) {
    handleDbError(res, err, 'POST /api/notifications/sync');
  }
});

coreRouter.patch('/notifications/:id/read', writeLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }
  try {
    const { user } = await withDbUser(req);
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json({ notification: updated });
  } catch (err) {
    handleDbError(res, err, 'PATCH /api/notifications/:id/read');
  }
});

coreRouter.post('/notifications/read-all', writeLimiter, async (req: AuthRequest, res) => {
  try {
    const { user } = await withDbUser(req);
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.userId, user.id));
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'POST /api/notifications/read-all');
  }
});
