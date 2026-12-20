import React, { useState } from 'react';
import {
  Bell,
  CheckCheck,
  Download,
  LogOut,
  RefreshCw,
  RotateCcw,
  Save,
} from 'lucide-react';
import { apiJson, authFetch } from '../../lib/firebase.ts';
import type { AppRoute, BootstrapPayload } from '../../types.ts';
import { Button, EmptyState, formatBytes, formatReadableDate, SectionHeader } from '../ui.tsx';

export function NotificationsView({
  data,
  onRefresh,
  onNavigate,
  notify,
}: {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  onNavigate: (route: AppRoute) => void;
  notify: (text: string, kind?: 'success' | 'error') => void;
}) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [syncing, setSyncing] = useState(false);

  const list = data.notifications.filter((n) => (filter === 'unread' ? !n.isRead : true));

  const sync = async () => {
    setSyncing(true);
    try {
      await apiJson('/api/notifications/sync', { method: 'POST' });
      await onRefresh();
      notify('Reminders refreshed.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to refresh.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const markRead = async (id: number) => {
    try {
      await apiJson(`/api/notifications/${id}/read`, { method: 'PATCH' });
      await onRefresh();
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    try {
      await apiJson('/api/notifications/read-all', { method: 'POST' });
      await onRefresh();
      notify('All reminders marked as read.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to mark all read.', 'error');
    }
  };

  return (
    <div className="space-y-6 max-w-3xl view-enter">
      <SectionHeader
        eyebrow="In-app inbox"
        title="Notifications"
        description="Reminders generated from your deadlines, exams, scheduled sessions, and goals."
        actions={
          <>
            <Button size="sm" variant="secondary" onClick={() => void sync()} disabled={syncing}>
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} /> Refresh
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void markAllRead()}>
              <CheckCheck className="w-3.5 h-3.5" /> Mark all read
            </Button>
          </>
        }
      />

      <div className="flex items-center gap-1 bg-[#F3F0E8] p-1 rounded-lg border border-[#30332F]/10 w-fit">
        {(['all', 'unread'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3.5 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
              filter === f ? 'bg-white text-[#30332F] font-semibold shadow-sm' : 'text-[#6E706A]'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <EmptyState
          icon={<Bell className="w-5 h-5" />}
          title="All caught up"
          description="You have no reminders in this view right now."
        />
      ) : (
        <div className="bg-white rounded-xl border border-[#30332F]/10 divide-y divide-[#30332F]/8">
          {list.map((n) => (
            <div
              key={n.id}
              className={`p-4 sm:p-5 flex items-start justify-between gap-4 ${n.isRead ? 'opacity-65' : ''}`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#FF8066] shrink-0" />}
                  <p className="text-sm font-semibold text-[#30332F]">{n.title}</p>
                </div>
                <p className="text-xs text-[#6E706A] leading-relaxed">{n.message}</p>
                <p className="text-[11px] text-[#6E706A]/80 tabular-nums">
                  {formatReadableDate(n.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    void markRead(n.id);
                    onNavigate((n.actionPath.replace('/', '') || 'dashboard') as AppRoute);
                  }}
                >
                  Open
                </Button>
                {!n.isRead && (
                  <Button size="sm" variant="secondary" onClick={() => void markRead(n.id)}>
                    Done
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProfileView({
  data,
  onRefresh,
  notify,
  onLogout,
  onRerunOnboarding,
}: {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  notify: (text: string, kind?: 'success' | 'error') => void;
  onLogout: () => Promise<void>;
  onRerunOnboarding: () => void;
}) {
  const [displayName, setDisplayName] = useState(data.user.displayName);
  const [institution, setInstitution] = useState(data.user.institution ?? '');
  const [major, setMajor] = useState(data.user.major ?? '');
  const [academicYear, setAcademicYear] = useState(data.user.academicYear ?? '');

  const [dailyGoal, setDailyGoal] = useState(data.preferences.dailyStudyGoalMin);
  const [weeklyGoal, setWeeklyGoal] = useState(data.preferences.weeklyStudyGoalMin);
  const [pomodoroMin, setPomodoroMin] = useState(data.preferences.pomodoroMin);
  const [shortBreakMin, setShortBreakMin] = useState(data.preferences.shortBreakMin);
  const [longBreakMin, setLongBreakMin] = useState(data.preferences.longBreakMin);
  const [timezone, setTimezone] = useState(data.preferences.timezone);
  const [notifyAssignments, setNotifyAssignments] = useState(data.preferences.notifyAssignments);
  const [notifyExams, setNotifyExams] = useState(data.preferences.notifyExams);
  const [notifySessions, setNotifySessions] = useState(data.preferences.notifySessions);
  const [notifyGoals, setNotifyGoals] = useState(data.preferences.notifyGoals);
  const [notifyOverdue, setNotifyOverdue] = useState(data.preferences.notifyOverdue);

  const [strengthsText, setStrengthsText] = useState(data.learningProfile.strengthsText ?? '');
  const [weaknessesText, setWeaknessesText] = useState(data.learningProfile.weaknessesText ?? '');
  const [primaryGoalText, setPrimaryGoalText] = useState(data.learningProfile.primaryGoalText ?? '');

  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  const saveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await Promise.all([
        apiJson('/api/profile', {
          method: 'PATCH',
          body: JSON.stringify({
            displayName: displayName.trim() || 'Student',
            institution: institution.trim() || null,
            major: major.trim() || null,
            academicYear: academicYear.trim() || null,
          }),
        }),
        apiJson('/api/preferences', {
          method: 'PATCH',
          body: JSON.stringify({
            dailyStudyGoalMin: Number(dailyGoal) || 180,
            weeklyStudyGoalMin: Number(weeklyGoal) || 900,
            pomodoroMin: Number(pomodoroMin) || 25,
            shortBreakMin: Number(shortBreakMin) || 5,
            longBreakMin: Number(longBreakMin) || 15,
            timezone: timezone.trim() || 'UTC',
            notifyAssignments,
            notifyExams,
            notifySessions,
            notifyGoals,
            notifyOverdue,
          }),
        }),
        apiJson('/api/onboarding', {
          method: 'PATCH',
          body: JSON.stringify({
            strengthsText: strengthsText.trim() || null,
            weaknessesText: weaknessesText.trim() || null,
            primaryGoalText: primaryGoalText.trim() || null,
          }),
        }),
      ]);
      notify('Settings saved.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const exportJsonBackup = async () => {
    setExporting(true);
    try {
      const res = await authFetch('/api/export');
      if (!res.ok) throw new Error('Export failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `studysync-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('Exported JSON backup.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to export data.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const storagePct = Math.min(
    100,
    Math.round((data.storage.usedBytes / (data.storage.quotaBytes || 1)) * 100),
  );

  return (
    <form onSubmit={saveAll} className="space-y-6 max-w-3xl view-enter">
      <SectionHeader
        eyebrow="Workspace preferences"
        title="Settings"
        description={data.user.email}
        actions={
          <Button type="submit" variant="dark" disabled={saving}>
            <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save changes'}
          </Button>
        }
      />

      <section className="bg-white rounded-xl border border-[#30332F]/10 p-6 space-y-4">
        <h3 className="font-display text-xl font-semibold text-[#30332F]">Student profile</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Display name</label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Institution</label>
            <input
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Major / track</label>
            <input
              value={major}
              onChange={(e) => setMajor(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Academic year</label>
            <input
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg"
            />
          </div>
        </div>
      </section>

      <section className="bg-white rounded-xl border border-[#30332F]/10 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-xl font-semibold text-[#30332F]">Learning profile</h3>
          <Button type="button" size="sm" variant="secondary" onClick={onRerunOnboarding}>
            <RotateCcw className="w-3.5 h-3.5" /> Re-run onboarding
          </Button>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Primary academic goal</label>
          <input
            value={primaryGoalText}
            onChange={(e) => setPrimaryGoalText(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg"
          />
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Strengths</label>
            <textarea
              value={strengthsText}
              onChange={(e) => setStrengthsText(e.target.value)}
              rows={2}
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Areas to improve</label>
            <textarea
              value={weaknessesText}
              onChange={(e) => setWeaknessesText(e.target.value)}
              rows={2}
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg"
            />
          </div>
        </div>
      </section>

      <section className="bg-white rounded-xl border border-[#30332F]/10 p-6 space-y-4">
        <h3 className="font-display text-xl font-semibold text-[#30332F]">Study targets &amp; timer</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Daily goal (min)</label>
            <input type="number" min={15} max={960} value={dailyGoal} onChange={(e) => setDailyGoal(Number(e.target.value))} className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg tabular-nums" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Weekly goal (min)</label>
            <input type="number" min={60} max={5040} value={weeklyGoal} onChange={(e) => setWeeklyGoal(Number(e.target.value))} className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg tabular-nums" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Timezone</label>
            <input value={timezone} onChange={(e) => setTimezone(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Focus (min)</label>
            <input type="number" min={5} max={120} value={pomodoroMin} onChange={(e) => setPomodoroMin(Number(e.target.value))} className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg tabular-nums" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Short break (min)</label>
            <input type="number" min={1} max={30} value={shortBreakMin} onChange={(e) => setShortBreakMin(Number(e.target.value))} className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg tabular-nums" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Long break (min)</label>
            <input type="number" min={5} max={60} value={longBreakMin} onChange={(e) => setLongBreakMin(Number(e.target.value))} className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg tabular-nums" />
          </div>
        </div>
      </section>

      <section className="bg-white rounded-xl border border-[#30332F]/10 p-6 space-y-3">
        <h3 className="font-display text-xl font-semibold text-[#30332F]">In-app reminders</h3>
        <div className="grid sm:grid-cols-2 gap-2.5 text-sm">
          {[
            { label: 'Upcoming assignments', val: notifyAssignments, set: setNotifyAssignments },
            { label: 'Exam countdowns', val: notifyExams, set: setNotifyExams },
            { label: 'Scheduled study sessions', val: notifySessions, set: setNotifySessions },
            { label: 'Goal updates', val: notifyGoals, set: setNotifyGoals },
            { label: 'Overdue task alerts', val: notifyOverdue, set: setNotifyOverdue },
          ].map((item) => (
            <label key={item.label} className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#FAF9F5] border border-[#30332F]/8 cursor-pointer">
              <input
                type="checkbox"
                checked={item.val}
                onChange={(e) => item.set(e.target.checked)}
                className="accent-[#FF8066]"
              />
              <span className="text-xs font-medium text-[#30332F]">{item.label}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="bg-[#F3F0E8]/70 rounded-xl border border-[#30332F]/10 p-6 space-y-4">
        <h3 className="font-display text-xl font-semibold text-[#30332F]">Storage &amp; backup</h3>
        <div className="space-y-2">
          <div className="flex justify-between text-xs text-[#6E706A] tabular-nums">
            <span>Attachments used</span>
            <span className="font-medium text-[#30332F]">
              {formatBytes(data.storage.usedBytes)} / {formatBytes(data.storage.quotaBytes)}
            </span>
          </div>
          <div className="h-2 rounded-full bg-white overflow-hidden">
            <div className="h-full rounded-full bg-[#FF8066]" style={{ width: `${storagePct}%` }} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#30332F]/10">
          <Button type="button" variant="secondary" onClick={() => void exportJsonBackup()} disabled={exporting}>
            <Download className="w-4 h-4" />
            {exporting ? 'Preparing backup...' : 'Export My Data (JSON)'}
          </Button>
          <Button type="button" variant="danger" onClick={() => void onLogout()}>
            <LogOut className="w-4 h-4" /> Sign out
          </Button>
        </div>
      </section>
    </form>
  );
}
