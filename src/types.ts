export type AppRoute =
  | 'dashboard'
  | 'subjects'
  | 'planner'
  | 'tasks'
  | 'focus'
  | 'buddy'
  | 'notes'
  | 'flashcards'
  | 'quizzes'
  | 'practice'
  | 'exams'
  | 'goals'
  | 'analytics'
  | 'notifications'
  | 'profile';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string | null;
  institution: string | null;
  major: string | null;
  academicYear: string | null;
  totalXp: number;
}

export interface UserPreferences {
  dailyStudyGoalMin: number;
  weeklyStudyGoalMin: number;
  pomodoroMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  ambientSound: 'none' | 'rain' | 'brown' | 'cafe';
  notifyAssignments: boolean;
  notifyExams: boolean;
  notifySessions: boolean;
  notifyGoals: boolean;
  notifyOverdue: boolean;
  availableHoursJson: {
    days: string[];
    startTime: string;
    endTime: string;
    maxDailyHours: number;
  } | null;
  timezone: string;
}

export interface LearningProfile {
  onboardingStatus: 'not_started' | 'in_progress' | 'completed' | 'skipped';
  currentStep: number;
  studyStyle: string | null;
  strengthsText: string | null;
  weaknessesText: string | null;
  preferredWindowsJson: {
    days: string[];
    startTime: string;
    endTime: string;
    peakFocus: string;
  } | null;
  primaryGoalText: string | null;
}

export interface Subject {
  id: number;
  name: string;
  description: string | null;
  color: string;
  weeklyTargetHours: string;
  difficulty: 'easy' | 'medium' | 'hard';
  confidenceLevel: number;
  selfReportedFlag: 'strength' | 'balanced' | 'needs_focus';
}

export interface SubjectTopic {
  id: number;
  subjectId: number;
  chapterTitle: string | null;
  topicTitle: string;
  difficulty: 'easy' | 'medium' | 'hard';
  estimatedMin: number;
  isCompleted: boolean;
  sortOrder: number;
}

export interface TaskItem {
  id: number;
  subjectId: number | null;
  title: string;
  description: string | null;
  dueDate: string | null;
  priority: 'high' | 'medium' | 'low';
  estimatedMin: number;
  status: 'not_started' | 'in_progress' | 'completed';
  sortOrder: number;
  completedAt: string | null;
}

export interface StudySession {
  id: number;
  subjectId: number | null;
  topicId: number | null;
  clientSessionKey: string | null;
  title: string;
  description: string | null;
  date: string;
  startTime: string;
  endTime: string;
  plannedDurationMin: number;
  actualDurationMin: number;
  pausedDurationMin: number;
  sessionOutcome: 'planned' | 'partial' | 'completed' | 'interrupted';
  isCompleted: boolean;
  source: 'planner' | 'focus_timer' | 'ai_timetable';
}

export interface NoteItem {
  id: number;
  subjectId: number | null;
  title: string;
  description: string | null;
  contentHtml: string;
  plainText: string;
  aiSummary: string | null;
  keyPointsJson: string[] | null;
  isPinned: boolean;
  isFavorite: boolean;
  isAiGenerated: boolean;
  aiEdited: boolean;
  updatedAt: string;
}

export interface NoteAttachmentMeta {
  id: number;
  noteId: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageBackend: 'gcs' | 'postgres';
  extractionStatus: 'processed' | 'needs_multimodal' | 'unsupported' | 'failed';
  extractionNote: string | null;
  createdAt: string;
}

export interface Examination {
  id: number;
  subjectId: number | null;
  title: string;
  subjectName: string;
  examDate: string;
  examTime: string | null;
  location: string | null;
  description: string | null;
  status: 'upcoming' | 'preparing' | 'ready' | 'completed';
}

export interface ExamTopic {
  id: number;
  examinationId: number;
  subjectTopicId: number | null;
  title: string;
  isCompleted: boolean;
}

export interface GoalItem {
  id: number;
  subjectId: number | null;
  title: string;
  description: string | null;
  category: 'study_hours' | 'tasks' | 'streak' | 'topics' | 'quizzes' | 'custom';
  targetValue: string;
  currentValue: string;
  unit: string;
  deadline: string | null;
  isCompleted: boolean;
}

export interface FlashcardDeck {
  id: number;
  subjectId: number | null;
  noteId: number | null;
  title: string;
  description: string | null;
}

export interface FlashcardItem {
  id: number;
  deckId: number;
  front: string;
  back: string;
  hint: string | null;
  masteryLevel: 'new' | 'learning' | 'known';
  reviewCount: number;
  isAiGenerated: boolean;
  isEdited: boolean;
  isReported: boolean;
}

export interface QuizItem {
  id: number;
  subjectId: number | null;
  noteId: number | null;
  title: string;
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
  isAiGenerated: boolean;
  createdAt: string;
}

export interface QuizQuestion {
  id: number;
  quizId: number;
  prompt: string;
  optionsJson: string[];
  correctIndex: number;
  explanation: string;
  isEdited: boolean;
  isReported: boolean;
}

export interface QuizAttempt {
  id: number;
  quizId: number;
  answersJson: {
    questionId: number;
    selectedIndex: number | null;
    correctIndex: number;
    isCorrect: boolean;
  }[];
  correctCount: number;
  totalCount: number;
  scorePercent: string;
  completedAt: string;
}

export interface AchievementDef {
  code: string;
  title: string;
  description: string;
  xp: number;
}

export interface UnlockedAchievement {
  id: number;
  code: string;
  title: string;
  description: string;
  xpReward: number;
  unlockedAt: string;
}

export interface WeeklyChallenge {
  id: number;
  weekStart: string;
  code: string;
  title: string;
  targetValue: number;
  currentValue: number;
  xpReward: number;
  isCompleted: boolean;
}

export interface NotificationItem {
  id: number;
  type: 'assignment' | 'exam' | 'session' | 'goal' | 'overdue' | 'achievement';
  title: string;
  message: string;
  actionPath: string;
  isRead: boolean;
  createdAt: string;
}

export interface AiConversation {
  id: number;
  subjectId: number | null;
  title: string;
  linkedNoteIdsJson: number[];
  updatedAt: string;
}

export interface AiMessage {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant';
  content: string;
  editedContent: string | null;
  isEdited: boolean;
  isAiGenerated: boolean;
  isReported: boolean;
  contextMetaJson: {
    sources: { title: string; kind: string; status: string }[];
    truncated?: boolean;
    model?: string;
  } | null;
  createdAt: string;
}

export interface AnalyticsSnapshot {
  totalMinutes: number;
  totalHours: number;
  todayMinutes: number;
  weeklyMinutes: number;
  monthlyMinutes: number;
  currentStreak: number;
  longestStreak: number;
  tasksCompleted: number;
  tasksInProgress: number;
  tasksNotStarted: number;
  tasksPending: number;
  overdueTasks: number;
  goalCompletionRate: number;
  avgQuizScore: number | null;
  quizAttemptsCount: number;
  weeklyActivity: { date: string; label: string; minutes: number; hours: number }[];
  monthlyTrend: { label: string; minutes: number; hours: number }[];
  subjectDistribution: { subjectId: number | null; name: string; color: string; minutes: number; hours: number }[];
  topicCoverage: {
    subjectId: number;
    name: string;
    color: string;
    completed: number;
    total: number;
    percent: number;
    selfReportedFlag: string;
  }[];
  heatmap: { date: string; minutes: number; level: 0 | 1 | 2 | 3 | 4 }[];
  quizTrend: { id: number; score: number; date: string }[];
  recommendations: { title: string; detail: string; actionPath: string }[];
}

export interface BootstrapPayload {
  user: UserProfile;
  preferences: UserPreferences;
  learningProfile: LearningProfile;
  aiAvailable: boolean;
  storage: { backend: 'gcs' | 'postgres'; usedBytes: number; quotaBytes: number };
  subjects: Subject[];
  topics: SubjectTopic[];
  tasks: TaskItem[];
  sessions: StudySession[];
  notes: NoteItem[];
  attachments: NoteAttachmentMeta[];
  examinations: Examination[];
  examTopics: ExamTopic[];
  goals: GoalItem[];
  decks: FlashcardDeck[];
  flashcards: FlashcardItem[];
  quizzes: QuizItem[];
  quizQuestions: QuizQuestion[];
  quizAttempts: QuizAttempt[];
  achievements: UnlockedAchievement[];
  achievementDefs: AchievementDef[];
  challenges: WeeklyChallenge[];
  notifications: NotificationItem[];
  analytics: AnalyticsSnapshot;
}
