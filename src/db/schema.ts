import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull(),
    email: text('email').notNull(),
    displayName: text('display_name').notNull().default('Student'),
    photoUrl: text('photo_url'),
    institution: text('institution'),
    major: text('major'),
    academicYear: text('academic_year'),
    totalXp: integer('total_xp').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('users_uid_idx').on(t.uid),
    check('users_total_xp_nonneg', sql`${t.totalXp} >= 0`),
  ],
);

// 2. user_preferences
export const userPreferences = pgTable(
  'user_preferences',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dailyStudyGoalMin: integer('daily_study_goal_min').notNull().default(180),
    weeklyStudyGoalMin: integer('weekly_study_goal_min').notNull().default(900),
    pomodoroMin: integer('pomodoro_min').notNull().default(25),
    shortBreakMin: integer('short_break_min').notNull().default(5),
    longBreakMin: integer('long_break_min').notNull().default(15),
    ambientSound: text('ambient_sound').notNull().default('none'),
    notifyAssignments: boolean('notify_assignments').notNull().default(true),
    notifyExams: boolean('notify_exams').notNull().default(true),
    notifySessions: boolean('notify_sessions').notNull().default(true),
    notifyGoals: boolean('notify_goals').notNull().default(true),
    notifyOverdue: boolean('notify_overdue').notNull().default(true),
    availableHoursJson: jsonb('available_hours_json').$type<{
      days: string[];
      startTime: string;
      endTime: string;
      maxDailyHours: number;
    }>(),
    timezone: text('timezone').notNull().default('UTC'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_preferences_user_id_idx').on(t.userId)],
);

// 3. learning_profiles
export const learningProfiles = pgTable(
  'learning_profiles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    onboardingStatus: text('onboarding_status').notNull().default('not_started'), // not_started | in_progress | completed | skipped
    currentStep: integer('current_step').notNull().default(1),
    studyStyle: text('study_style'),
    strengthsText: text('strengths_text'),
    weaknessesText: text('weaknesses_text'),
    preferredWindowsJson: jsonb('preferred_windows_json').$type<{
      days: string[];
      startTime: string;
      endTime: string;
      peakFocus: string;
    }>(),
    primaryGoalText: text('primary_goal_text'),
    completedAt: timestamp('completed_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('learning_profiles_user_id_idx').on(t.userId)],
);

// 4. subjects
export const subjects = pgTable(
  'subjects',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    color: text('color').notNull().default('#FF8066'),
    weeklyTargetHours: numeric('weekly_target_hours', { precision: 5, scale: 2 })
      .notNull()
      .default('3.00'),
    difficulty: text('difficulty').notNull().default('medium'), // easy | medium | hard
    confidenceLevel: integer('confidence_level').notNull().default(3),
    selfReportedFlag: text('self_reported_flag').notNull().default('balanced'), // strength | balanced | needs_focus
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('subjects_user_name_idx').on(t.userId, t.name),
    check('subjects_confidence_range', sql`${t.confidenceLevel} >= 1 AND ${t.confidenceLevel} <= 5`),
  ],
);

// 5. subject_topics
export const subjectTopics = pgTable(
  'subject_topics',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: integer('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'cascade' }),
    chapterTitle: text('chapter_title'),
    topicTitle: text('topic_title').notNull(),
    difficulty: text('difficulty').notNull().default('medium'),
    estimatedMin: integer('estimated_min').notNull().default(30),
    isCompleted: boolean('is_completed').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    completedAt: timestamp('completed_at'),
  },
  (t) => [index('subject_topics_user_subj_order_idx').on(t.userId, t.subjectId, t.sortOrder)],
);

// 6. tasks
export const tasks = pgTable(
  'tasks',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description'),
    dueDate: date('due_date'),
    priority: text('priority').notNull().default('medium'), // high | medium | low
    estimatedMin: integer('estimated_min').notNull().default(30),
    status: text('status').notNull().default('not_started'), // not_started | in_progress | completed
    sortOrder: integer('sort_order').notNull().default(0),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('tasks_user_status_order_idx').on(t.userId, t.status, t.sortOrder),
    index('tasks_user_due_date_idx').on(t.userId, t.dueDate),
  ],
);

// 7. study_sessions
export const studySessions = pgTable(
  'study_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    topicId: integer('topic_id').references(() => subjectTopics.id, { onDelete: 'set null' }),
    clientSessionKey: text('client_session_key'),
    title: text('title').notNull(),
    description: text('description'),
    date: date('date').notNull(),
    startTime: text('start_time').notNull().default('09:00'),
    endTime: text('end_time').notNull().default('09:25'),
    plannedDurationMin: integer('planned_duration_min').notNull().default(25),
    actualDurationMin: integer('actual_duration_min').notNull().default(0),
    pausedDurationMin: integer('paused_duration_min').notNull().default(0),
    sessionOutcome: text('session_outcome').notNull().default('planned'), // planned | partial | completed | interrupted
    isCompleted: boolean('is_completed').notNull().default(false),
    source: text('source').notNull().default('planner'), // planner | focus_timer | ai_timetable
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('study_sessions_user_client_key_idx').on(t.userId, t.clientSessionKey),
    index('study_sessions_user_date_time_idx').on(t.userId, t.date, t.startTime),
    check('study_sessions_actual_nonneg', sql`${t.actualDurationMin} >= 0`),
    check('study_sessions_paused_nonneg', sql`${t.pausedDurationMin} >= 0`),
  ],
);

// 8. notes
export const notes = pgTable(
  'notes',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description'),
    contentHtml: text('content_html').notNull().default(''),
    plainText: text('plain_text').notNull().default(''),
    aiSummary: text('ai_summary'),
    keyPointsJson: jsonb('key_points_json').$type<string[]>(),
    isPinned: boolean('is_pinned').notNull().default(false),
    isFavorite: boolean('is_favorite').notNull().default(false),
    isAiGenerated: boolean('is_ai_generated').notNull().default(false),
    aiEdited: boolean('ai_edited').notNull().default(false),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('notes_user_subj_updated_idx').on(t.userId, t.subjectId, t.updatedAt)],
);

// 9. note_attachments
export const noteAttachments = pgTable(
  'note_attachments',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    noteId: integer('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    storageBackend: text('storage_backend').notNull().default('postgres'), // gcs | postgres
    storageObjectKey: text('storage_object_key'),
    contentBase64: text('content_base64'),
    sha256Hash: text('sha256_hash'),
    extractedText: text('extracted_text'),
    extractionStatus: text('extraction_status').notNull().default('unsupported'), // processed | needs_multimodal | unsupported | failed
    extractionNote: text('extraction_note'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('note_attachments_user_note_idx').on(t.userId, t.noteId),
    index('note_attachments_user_created_idx').on(t.userId, t.createdAt),
    check('note_attachments_size_limit', sql`${t.sizeBytes} > 0 AND ${t.sizeBytes} <= 5242880`),
  ],
);

// 10. examinations
export const examinations = pgTable(
  'examinations',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    subjectName: text('subject_name').notNull(),
    examDate: date('exam_date').notNull(),
    examTime: text('exam_time'),
    location: text('location'),
    description: text('description'),
    status: text('status').notNull().default('upcoming'), // upcoming | preparing | ready | completed
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('examinations_user_date_idx').on(t.userId, t.examDate)],
);

// 11. exam_topics
export const examTopics = pgTable(
  'exam_topics',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examinationId: integer('examination_id')
      .notNull()
      .references(() => examinations.id, { onDelete: 'cascade' }),
    subjectTopicId: integer('subject_topic_id').references(() => subjectTopics.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    isCompleted: boolean('is_completed').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('exam_topics_user_exam_order_idx').on(t.userId, t.examinationId, t.sortOrder)],
);

// 12. goals
export const goals = pgTable(
  'goals',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description'),
    category: text('category').notNull().default('custom'), // study_hours | tasks | streak | topics | quizzes | custom
    targetValue: numeric('target_value', { precision: 8, scale: 2 }).notNull(),
    currentValue: numeric('current_value', { precision: 8, scale: 2 }).notNull().default('0.00'),
    unit: text('unit').notNull().default('units'),
    deadline: date('deadline'),
    isCompleted: boolean('is_completed').notNull().default(false),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('goals_user_completed_deadline_idx').on(t.userId, t.isCompleted, t.deadline),
    check('goals_target_positive', sql`${t.targetValue} > 0`),
  ],
);

// 13. weekly_challenges
export const weeklyChallenges = pgTable(
  'weekly_challenges',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    weekStart: date('week_start').notNull(),
    code: text('code').notNull(),
    title: text('title').notNull(),
    targetValue: integer('target_value').notNull(),
    currentValue: integer('current_value').notNull().default(0),
    xpReward: integer('xp_reward').notNull().default(40),
    isCompleted: boolean('is_completed').notNull().default(false),
  },
  (t) => [uniqueIndex('weekly_challenges_user_week_code_idx').on(t.userId, t.weekStart, t.code)],
);

// 14. achievements
export const achievements = pgTable(
  'achievements',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    xpReward: integer('xp_reward').notNull().default(50),
    unlockedAt: timestamp('unlocked_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('achievements_user_code_idx').on(t.userId, t.code)],
);

// 15. xp_events
export const xpEvents = pgTable(
  'xp_events',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    sourceId: text('source_id').notNull(),
    xpDelta: integer('xp_delta').notNull(),
    label: text('label').notNull(),
    eventDate: date('event_date').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('xp_events_user_type_source_idx').on(t.userId, t.eventType, t.sourceId),
    index('xp_events_user_date_idx').on(t.userId, t.eventDate),
  ],
);

// 16. notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sourceKey: text('source_key').notNull(),
    type: text('type').notNull(), // assignment | exam | session | goal | overdue | achievement
    title: text('title').notNull(),
    message: text('message').notNull(),
    actionPath: text('action_path').notNull().default('dashboard'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('notifications_user_source_key_idx').on(t.userId, t.sourceKey),
    index('notifications_user_read_created_idx').on(t.userId, t.isRead, t.createdAt),
  ],
);

// 17. ai_conversations
export const aiConversations = pgTable(
  'ai_conversations',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    lastInteractionId: text('last_interaction_id'),
    linkedNoteIdsJson: jsonb('linked_note_ids_json').$type<number[]>().notNull().default([]),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('ai_conversations_user_updated_idx').on(t.userId, t.updatedAt)],
);

// 18. ai_messages
export const aiMessages = pgTable(
  'ai_messages',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    conversationId: integer('conversation_id')
      .notNull()
      .references(() => aiConversations.id, { onDelete: 'cascade' }),
    parentMessageId: integer('parent_message_id'),
    role: text('role').notNull(), // user | assistant
    content: text('content').notNull(),
    editedContent: text('edited_content'),
    isEdited: boolean('is_edited').notNull().default(false),
    isAiGenerated: boolean('is_ai_generated').notNull().default(false),
    isReported: boolean('is_reported').notNull().default(false),
    contextMetaJson: jsonb('context_meta_json').$type<{
      sources: { title: string; kind: string; status: string }[];
      truncated?: boolean;
      model?: string;
    }>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('ai_messages_user_conv_created_idx').on(t.userId, t.conversationId, t.createdAt)],
);

// 19. ai_feedback_reports
export const aiFeedbackReports = pgTable(
  'ai_feedback_reports',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetType: text('target_type').notNull(), // message | note_summary | flashcard | quiz_question | timetable
    targetId: text('target_id').notNull(),
    reason: text('reason').notNull(), // factually_wrong | incomplete | wrong_source | formatting | other
    details: text('details'),
    originalExcerpt: text('original_excerpt'),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('ai_feedback_reports_user_created_idx').on(t.userId, t.createdAt),
    index('ai_feedback_reports_target_idx').on(t.targetType, t.targetId),
  ],
);

// 20. flashcard_decks
export const flashcardDecks = pgTable(
  'flashcard_decks',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    noteId: integer('note_id').references(() => notes.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('flashcard_decks_user_subj_idx').on(t.userId, t.subjectId)],
);

// 21. flashcards
export const flashcards = pgTable(
  'flashcards',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deckId: integer('deck_id')
      .notNull()
      .references(() => flashcardDecks.id, { onDelete: 'cascade' }),
    front: text('front').notNull(),
    back: text('back').notNull(),
    hint: text('hint'),
    masteryLevel: text('mastery_level').notNull().default('new'), // new | learning | known
    reviewCount: integer('review_count').notNull().default(0),
    isAiGenerated: boolean('is_ai_generated').notNull().default(false),
    isEdited: boolean('is_edited').notNull().default(false),
    isReported: boolean('is_reported').notNull().default(false),
    lastReviewedAt: timestamp('last_reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('flashcards_user_deck_mastery_idx').on(t.userId, t.deckId, t.masteryLevel)],
);

// 22. quizzes
export const quizzes = pgTable(
  'quizzes',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    noteId: integer('note_id').references(() => notes.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    topic: text('topic').notNull(),
    difficulty: text('difficulty').notNull().default('medium'),
    isAiGenerated: boolean('is_ai_generated').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('quizzes_user_subj_created_idx').on(t.userId, t.subjectId, t.createdAt)],
);

// 23. quiz_questions
export const quizQuestions = pgTable(
  'quiz_questions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    quizId: integer('quiz_id')
      .notNull()
      .references(() => quizzes.id, { onDelete: 'cascade' }),
    prompt: text('prompt').notNull(),
    optionsJson: jsonb('options_json').$type<string[]>().notNull(),
    correctIndex: integer('correct_index').notNull(),
    explanation: text('explanation').notNull().default(''),
    isEdited: boolean('is_edited').notNull().default(false),
    isReported: boolean('is_reported').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    index('quiz_questions_user_quiz_order_idx').on(t.userId, t.quizId, t.sortOrder),
    check('quiz_questions_correct_idx_range', sql`${t.correctIndex} >= 0 AND ${t.correctIndex} <= 3`),
  ],
);

// 24. quiz_attempts
export const quizAttempts = pgTable(
  'quiz_attempts',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    quizId: integer('quiz_id')
      .notNull()
      .references(() => quizzes.id, { onDelete: 'cascade' }),
    answersJson: jsonb('answers_json')
      .$type<
        {
          questionId: number;
          selectedIndex: number | null;
          correctIndex: number;
          isCorrect: boolean;
        }[]
      >()
      .notNull(),
    correctCount: integer('correct_count').notNull(),
    totalCount: integer('total_count').notNull(),
    scorePercent: numeric('score_percent', { precision: 5, scale: 2 }).notNull(),
    completedAt: timestamp('completed_at').defaultNow().notNull(),
  },
  (t) => [
    index('quiz_attempts_user_quiz_completed_idx').on(t.userId, t.quizId, t.completedAt),
    check('quiz_attempts_total_pos', sql`${t.totalCount} > 0`),
  ],
);

// 25. rate_limit_buckets (shared multi-instance Cloud Run rate limiting)
export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    bucketKey: text('bucket_key').notNull(),
    windowStart: timestamp('window_start').notNull(),
    requestCount: integer('request_count').notNull().default(1),
    expiresAt: timestamp('expires_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.bucketKey, t.windowStart] }),
    index('rate_limit_buckets_expires_idx').on(t.expiresAt),
  ],
);
