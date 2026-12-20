import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Home,
  Layers,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Target,
  Timer,
  WifiOff,
  X,
} from 'lucide-react';
import { apiJson, auth, logOut, signInWithGoogle } from './lib/firebase.ts';
import type { AppRoute, BootstrapPayload } from './types.ts';
import { LandingPage } from './components/LandingPage.tsx';
import { OnboardingFlow } from './components/OnboardingFlow.tsx';
import {
  BrandMark,
  Button,
  LoadingSkeleton,
  Modal,
  ReportAiModal,
  SafeImg,
  ToastStack,
  type ToastMessage,
} from './components/ui.tsx';
import { DashboardView } from './components/views/DashboardView.tsx';
import { SubjectsView } from './components/views/SubjectsView.tsx';
import { PlannerView } from './components/views/PlannerView.tsx';
import { TasksView } from './components/views/TasksView.tsx';
import { FocusRoomView } from './components/views/FocusRoomView.tsx';
import { StudyBuddyView } from './components/views/StudyBuddyView.tsx';
import { NotesView } from './components/views/NotesView.tsx';
import { PracticeView } from './components/views/PracticeView.tsx';
import { ExamsView } from './components/views/ExamsView.tsx';
import { GoalsView } from './components/views/GoalsView.tsx';
import { AnalyticsView } from './components/views/AnalyticsView.tsx';
import { NotificationsView, ProfileView } from './components/views/NotificationsProfileView.tsx';

interface NavEntry {
  id: AppRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: { heading: string; items: NavEntry[] }[] = [
  {
    heading: 'Workspace',
    items: [
      { id: 'dashboard', label: 'Overview', icon: Home },
      { id: 'subjects', label: 'Subjects', icon: BookOpen },
      { id: 'planner', label: 'Planner', icon: Calendar },
      { id: 'tasks', label: 'Tasks', icon: CheckSquare },
      { id: 'focus', label: 'Focus Room', icon: Timer },
    ],
  },
  {
    heading: 'Learn',
    items: [
      { id: 'buddy', label: 'AI Study Buddy', icon: MessageSquare },
      { id: 'notes', label: 'Notes', icon: FileText },
      { id: 'flashcards', label: 'Flashcards', icon: Layers },
      { id: 'quizzes', label: 'Practice', icon: ClipboardCheck },
      { id: 'exams', label: 'Exams', icon: GraduationCap },
    ],
  },
  {
    heading: 'Progress',
    items: [
      { id: 'goals', label: 'Goals', icon: Target },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'profile', label: 'Settings', icon: Settings },
    ],
  },
];

const ALL_NAV_ITEMS: NavEntry[] = [
  ...NAV_GROUPS.flatMap((g) => g.items),
  { id: 'notifications', label: 'Notifications', icon: Bell },
];

const MOBILE_TABS: NavEntry[] = [
  { id: 'dashboard', label: 'Overview', icon: Home },
  { id: 'planner', label: 'Planner', icon: Calendar },
  { id: 'focus', label: 'Focus', icon: Timer },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'notes', label: 'Notes', icon: FileText },
];

interface ReportTarget {
  targetType: 'message' | 'note_summary' | 'flashcard' | 'quiz_question' | 'timetable';
  targetId: string;
  originalExcerpt: string;
}

export function App() {
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forceOnboarding, setForceOnboarding] = useState(false);

  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [autoOpenTarget, setAutoOpenTarget] = useState<'subject' | 'task' | 'note' | 'goal' | null>(null);
  const [pendingBuddyPrompt, setPendingBuddyPrompt] = useState<string | null>(null);

  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastIdRef = useRef(1);

  const todayDateShort = useMemo(
    () =>
      new Date().toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
    [],
  );

  const notify = useCallback((text: string, kind: 'success' | 'error' = 'success') => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshBootstrap = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoadError(null);
    try {
      const payload = await apiJson<BootstrapPayload>('/api/bootstrap');
      setData(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach StudySync server.';
      setLoadError(message);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setFbUser(u);
      setAuthReady(true);
      if (u) {
        setAuthError(null);
        setAuthNotice(null);
        setDataLoading(true);
        await refreshBootstrap();
        setDataLoading(false);
      } else {
        setData(null);
        setForceOnboarding(false);
      }
    });
    return () => unsub();
  }, [refreshBootstrap]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    setAuthNotice(null);
    const result = await signInWithGoogle();
    if (result.cancelled) {
      setAuthNotice("Sign-in cancelled. Click Open workspace whenever you're ready.");
    } else if (result.error) {
      setAuthError(result.error);
    }
    setAuthLoading(false);
  };

  const handleLogout = async () => {
    await logOut();
    setData(null);
    setRoute('dashboard');
    setForceOnboarding(false);
    setAuthNotice(null);
    setAuthError(null);
  };

  const handleQuickAction = (
    action: 'task' | 'subject' | 'note' | 'goal' | 'focus' | 'buddy',
  ) => {
    if (action === 'focus') setRoute('focus');
    else if (action === 'buddy') setRoute('buddy');
    else if (action === 'subject') {
      setAutoOpenTarget('subject');
      setRoute('subjects');
    } else if (action === 'task') {
      setAutoOpenTarget('task');
      setRoute('tasks');
    } else if (action === 'note') {
      setAutoOpenTarget('note');
      setRoute('notes');
    } else if (action === 'goal') {
      setAutoOpenTarget('goal');
      setRoute('goals');
    }
  };

  const handleAskBuddyPrompt = (prompt: string) => {
    setPendingBuddyPrompt(prompt);
    setRoute('buddy');
  };

  const unreadCount = useMemo(
    () => (data ? data.notifications.filter((n) => !n.isRead).length : 0),
    [data],
  );

  const searchResults = useMemo(() => {
    if (!data || !searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase();
    const results: { label: string; kind: string; route: AppRoute }[] = [];
    for (const s of data.subjects) {
      if (s.name.toLowerCase().includes(q)) results.push({ label: s.name, kind: 'Subject', route: 'subjects' });
    }
    for (const t of data.tasks) {
      if (t.title.toLowerCase().includes(q)) results.push({ label: t.title, kind: 'Task', route: 'tasks' });
    }
    for (const n of data.notes) {
      if (n.title.toLowerCase().includes(q)) results.push({ label: n.title, kind: 'Note', route: 'notes' });
    }
    for (const d of data.decks) {
      if (d.title.toLowerCase().includes(q)) results.push({ label: d.title, kind: 'Flashcards', route: 'flashcards' });
    }
    for (const e of data.examinations) {
      if (e.title.toLowerCase().includes(q)) results.push({ label: e.title, kind: 'Exam', route: 'exams' });
    }
    return results.slice(0, 12);
  }, [data, searchQuery]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center p-6">
        <div className="inline-flex items-center gap-3 text-[#30332F]">
          <BrandMark className="w-7 h-7 animate-pulse" />
          <span className="font-display text-2xl font-semibold tracking-tight">STUDYSYNC</span>
        </div>
      </div>
    );
  }

  if (!fbUser) {
    return (
      <LandingPage
        onSignIn={() => void handleSignIn()}
        authLoading={authLoading}
        authError={authError}
        authNotice={authNotice}
      />
    );
  }

  if (dataLoading && !data) {
    return (
      <div className="min-h-screen bg-[#FAF9F5] p-6 sm:p-10">
        <div className="max-w-6xl mx-auto">
          <LoadingSkeleton />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#FAF9F5] flex flex-col items-center justify-center gap-4 p-6 text-center">
        <BrandMark className="w-9 h-9 mb-1" />
        <h2 className="font-display text-2xl font-semibold text-[#30332F]">Unable to load workspace</h2>
        <p className="text-sm text-[#6E706A] max-w-md">
          {loadError || 'We could not reach the server. Please check your connection and try again.'}
        </p>
        <div className="flex gap-2 mt-1">
          <Button onClick={() => void refreshBootstrap()}>Retry</Button>
          <Button variant="secondary" onClick={() => void handleLogout()}>
            Sign out
          </Button>
        </div>
      </div>
    );
  }

  if (forceOnboarding || data.learningProfile.onboardingStatus === 'not_started') {
    return (
      <OnboardingFlow
        user={data.user}
        preferences={data.preferences}
        onComplete={async () => {
          setForceOnboarding(false);
          await refreshBootstrap();
          notify('Learning profile saved. Welcome to STUDYSYNC!');
        }}
        onSkip={async () => {
          await apiJson('/api/onboarding', {
            method: 'PATCH',
            body: JSON.stringify({ onboardingStatus: 'skipped' }),
          });
          setForceOnboarding(false);
          await refreshBootstrap();
        }}
      />
    );
  }

  const normalizedRoute: AppRoute = route === 'practice' ? 'flashcards' : route;
  const currentNav = ALL_NAV_ITEMS.find((n) => n.id === normalizedRoute) ?? ALL_NAV_ITEMS[0];

  const navLinkClass = (id: AppRoute, compact = false) => {
    const active = normalizedRoute === id;
    return `w-full flex items-center ${compact ? 'justify-center px-2' : 'justify-between px-3'} py-2 rounded-md text-[13px] font-medium transition-colors ${
      active
        ? 'bg-[#30332F] text-[#FAF9F5]'
        : 'text-[#30332F]/72 hover:text-[#30332F] hover:bg-[#30332F]/6'
    }`;
  };

  return (
    <div className="min-h-screen bg-[#FAF9F5] text-[#30332F] flex">
      {/* Warm Paper Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[244px]'
        } shrink-0 flex-col bg-[#F4F1EA] border-r border-[#30332F]/12 sticky top-0 h-screen transition-[width] duration-200`}
      >
        <div
          className={`h-16 px-4 flex items-center ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          } border-b border-[#30332F]/10`}
        >
          <button
            onClick={() => setRoute('dashboard')}
            className="inline-flex items-center gap-2.5 text-[#30332F] min-w-0"
            title="STUDYSYNC"
          >
            <BrandMark className="w-6 h-6 shrink-0" />
            {!sidebarCollapsed && (
              <span className="font-display text-lg font-semibold tracking-tight truncate">
                STUDYSYNC
              </span>
            )}
          </button>
          {!sidebarCollapsed && (
            <button
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
              className="p-1.5 rounded-md text-[#6E706A] hover:text-[#30332F] hover:bg-[#30332F]/6 transition-colors"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {sidebarCollapsed && (
            <button
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              className="w-full flex items-center justify-center py-2 rounded-md text-[#6E706A] hover:text-[#30332F] hover:bg-[#30332F]/6"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}

          {NAV_GROUPS.map((group) => (
            <div key={group.heading} className="space-y-0.5">
              {!sidebarCollapsed && (
                <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6E706A]">
                  {group.heading}
                </p>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = normalizedRoute === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setRoute(item.id)}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={navLinkClass(item.id, sidebarCollapsed)}
                  >
                    <span className={`flex items-center ${sidebarCollapsed ? '' : 'gap-2.5'} min-w-0`}>
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF8066]' : ''}`} />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[#30332F]/10">
          {!sidebarCollapsed ? (
            <button
              onClick={() => setRoute('focus')}
              className="w-full p-3 rounded-md bg-[#30332F] text-[#FAF9F5] text-left hover:bg-[#1E201D] transition-colors flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold">Quick Focus</p>
                <p className="text-[11px] text-[#FAF9F5]/65 tabular-nums">
                  {data.preferences.pomodoroMin}m session ready
                </p>
              </div>
              <Timer className="w-4 h-4 text-[#FF8066] shrink-0" />
            </button>
          ) : (
            <button
              onClick={() => setRoute('focus')}
              title="Start Focus"
              className="w-full flex items-center justify-center py-2.5 rounded-md bg-[#30332F] text-[#FF8066]"
            >
              <Timer className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-[#30332F]/40 flex"
          onClick={(e) => e.target === e.currentTarget && setMobileMenuOpen(false)}
        >
          <aside className="w-72 bg-[#F4F1EA] h-full p-4 flex flex-col gap-3 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#30332F]/10">
              <div className="inline-flex items-center gap-2.5">
                <BrandMark className="w-6 h-6" />
                <span className="font-display text-lg font-semibold tracking-tight">STUDYSYNC</span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 rounded-md text-[#6E706A] hover:bg-[#30332F]/6"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto space-y-5 pt-1">
              {NAV_GROUPS.map((group) => (
                <div key={group.heading} className="space-y-0.5">
                  <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6E706A]">
                    {group.heading}
                  </p>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = normalizedRoute === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => {
                          setRoute(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={navLinkClass(item.id)}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className={`w-4 h-4 ${active ? 'text-[#FF8066]' : ''}`} />
                          {item.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
              <div className="pt-2 border-t border-[#30332F]/10">
                <button
                  onClick={() => {
                    setRoute('notifications');
                    setMobileMenuOpen(false);
                  }}
                  className={navLinkClass('notifications')}
                >
                  <span className="flex items-center gap-2.5">
                    <Bell className="w-4 h-4" />
                    Notifications
                  </span>
                  {unreadCount > 0 && (
                    <span className="text-xs font-semibold tabular-nums text-[#FF8066]">
                      {unreadCount}
                    </span>
                  )}
                </button>
              </div>
            </nav>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-0">
        {/* Top Navigation: Logo, Page Title + Date, Search, Notifications, User Profile */}
        <header className="sticky top-0 z-30 h-16 bg-[#FAF9F5]/95 border-b border-[#30332F]/10 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 -ml-1 rounded-md text-[#30332F]/80 hover:bg-[#F3F0E8]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              onClick={() => setRoute('dashboard')}
              className="lg:hidden shrink-0"
              aria-label="STUDYSYNC home"
            >
              <BrandMark className="w-5 h-5" />
            </button>
            <div className="flex items-baseline gap-3 min-w-0">
              <h1 className="font-display text-lg sm:text-xl font-semibold text-[#30332F] truncate">
                {currentNav.label}
              </h1>
              <span className="hidden sm:inline text-xs text-[#6E706A] border-l border-[#30332F]/15 pl-3 whitespace-nowrap">
                {todayDateShort}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              onClick={() => {
                setSearchQuery('');
                setSearchOpen(true);
              }}
              aria-label="Search workspace"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-[#F3F0E8] border border-[#30332F]/10 text-xs text-[#6E706A] hover:text-[#30332F] hover:border-[#30332F]/20 transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Search...</span>
            </button>

            <button
              onClick={() => setRoute('notifications')}
              aria-label="Notifications"
              className="relative p-2 rounded-md hover:bg-[#F3F0E8] text-[#30332F]/75 hover:text-[#30332F] transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#FF8066]" />
              )}
            </button>

            <button
              onClick={() => setRoute('profile')}
              className="flex items-center gap-2 pl-2 sm:border-l sm:border-[#30332F]/12 text-left hover:opacity-85 transition-opacity"
              aria-label="User profile and settings"
            >
              {data.user.photoUrl ? (
                <SafeImg
                  src={data.user.photoUrl}
                  alt={data.user.displayName}
                  fallbackLabel={(data.user.displayName || 'S').slice(0, 1)}
                  className="w-8 h-8 rounded-full object-cover border border-[#30332F]/14 shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-[#30332F] text-[#FAF9F5] text-xs font-semibold flex items-center justify-center shrink-0">
                  {(data.user.displayName || 'S').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="hidden md:block leading-tight">
                <p className="text-xs font-semibold text-[#30332F] max-w-[120px] truncate">
                  {data.user.displayName.split(' ')[0]}
                </p>
                <p className="text-[11px] text-[#6E706A] tabular-nums">
                  {data.user.totalXp.toLocaleString()} XP
                </p>
              </div>
            </button>
          </div>
        </header>

        {/* Connectivity & Recovery Banners */}
        {!isOnline && (
          <div className="bg-[#FFD978]/35 border-b border-[#D97706]/25 px-4 sm:px-8 py-2 text-xs text-[#78350F] flex items-center gap-2">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>You are offline. Changes won&apos;t save until your connection returns.</span>
          </div>
        )}
        {loadError && (
          <div className="bg-[#DC2626]/10 border-b border-[#DC2626]/20 px-4 sm:px-8 py-2 text-xs text-[#991B1B] flex items-center justify-between gap-2">
            <span>{loadError}</span>
            <button onClick={() => void refreshBootstrap()} className="underline font-medium shrink-0">
              Retry
            </button>
          </div>
        )}

        {/* Active Workspace View */}
        <main className="flex-1 max-w-[1240px] w-full mx-auto px-4 sm:px-8 py-6 sm:py-8">
          {route === 'dashboard' && (
            <DashboardView
              data={data}
              onNavigate={setRoute}
              onQuickAction={handleQuickAction}
              onAskBuddyPrompt={handleAskBuddyPrompt}
              onRefresh={refreshBootstrap}
              notify={notify}
            />
          )}
          {route === 'subjects' && (
            <SubjectsView
              data={data}
              onRefresh={refreshBootstrap}
              notify={notify}
              autoOpenCreate={autoOpenTarget === 'subject'}
              onConsumeAutoOpen={() => setAutoOpenTarget(null)}
            />
          )}
          {route === 'planner' && (
            <PlannerView
              data={data}
              onRefresh={refreshBootstrap}
              notify={notify}
              onReportAi={(t) => setReportTarget(t)}
            />
          )}
          {route === 'tasks' && (
            <TasksView
              data={data}
              onRefresh={refreshBootstrap}
              notify={notify}
              autoOpenCreate={autoOpenTarget === 'task'}
              onConsumeAutoOpen={() => setAutoOpenTarget(null)}
            />
          )}
          {route === 'focus' && (
            <FocusRoomView data={data} onRefresh={refreshBootstrap} notify={notify} />
          )}
          {route === 'buddy' && (
            <StudyBuddyView
              data={data}
              onRefresh={refreshBootstrap}
              notify={notify}
              initialPrompt={pendingBuddyPrompt}
              onConsumeInitialPrompt={() => setPendingBuddyPrompt(null)}
              onReportAi={(t) => setReportTarget(t)}
            />
          )}
          {route === 'notes' && (
            <NotesView
              data={data}
              onRefresh={refreshBootstrap}
              notify={notify}
              autoOpenCreate={autoOpenTarget === 'note'}
              onConsumeAutoOpen={() => setAutoOpenTarget(null)}
              onReportAi={(t) => setReportTarget(t)}
            />
          )}
          {(route === 'flashcards' || route === 'practice') && (
            <PracticeView
              data={data}
              mode="flashcards"
              onRefresh={refreshBootstrap}
              notify={notify}
              onReportAi={(t) => setReportTarget(t)}
            />
          )}
          {route === 'quizzes' && (
            <PracticeView
              data={data}
              mode="quizzes"
              onRefresh={refreshBootstrap}
              notify={notify}
              onReportAi={(t) => setReportTarget(t)}
            />
          )}
          {route === 'exams' && (
            <ExamsView data={data} onRefresh={refreshBootstrap} notify={notify} />
          )}
          {route === 'goals' && (
            <GoalsView
              data={data}
              onRefresh={refreshBootstrap}
              notify={notify}
              autoOpenCreate={autoOpenTarget === 'goal'}
              onConsumeAutoOpen={() => setAutoOpenTarget(null)}
            />
          )}
          {route === 'analytics' && <AnalyticsView data={data} />}
          {route === 'notifications' && (
            <NotificationsView
              data={data}
              onRefresh={refreshBootstrap}
              onNavigate={setRoute}
              notify={notify}
            />
          )}
          {route === 'profile' && (
            <ProfileView
              data={data}
              onRefresh={refreshBootstrap}
              notify={notify}
              onLogout={handleLogout}
              onRerunOnboarding={() => setForceOnboarding(true)}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-[#F4F1EA] border-t border-[#30332F]/12 flex items-center justify-around px-2">
        {MOBILE_TABS.map((t) => {
          const Icon = t.icon;
          const active = normalizedRoute === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setRoute(t.id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1 rounded-md transition-colors ${
                active ? 'text-[#E8654B]' : 'text-[#6E706A]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium">{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Quick Search Modal */}
      <Modal open={searchOpen} onClose={() => setSearchOpen(false)} title="Quick search" maxWidth="max-w-md">
        <input
          autoFocus
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search subjects, tasks, notes, decks, or exams..."
          className="w-full px-3.5 py-2.5 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-md mb-3 focus:outline-none focus:border-[#FF8066]/60"
        />
        {searchQuery.trim() === '' ? (
          <p className="text-xs text-[#6E706A] py-3">Type to jump across your study workspace.</p>
        ) : searchResults.length === 0 ? (
          <p className="text-xs text-[#6E706A] py-3">No matching items found.</p>
        ) : (
          <div className="divide-y divide-[#30332F]/8">
            {searchResults.map((res, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setRoute(res.route);
                  setSearchOpen(false);
                }}
                className="w-full py-2.5 flex items-center justify-between text-left hover:text-[#E8654B] transition-colors"
              >
                <span className="text-sm font-medium truncate">{res.label}</span>
                <span className="text-xs text-[#6E706A] shrink-0">{res.kind}</span>
              </button>
            ))}
          </div>
        )}
      </Modal>

      <ReportAiModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onReported={() => {
          notify('Report submitted — flagged for manual review.');
          void refreshBootstrap();
        }}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}

export default App;
