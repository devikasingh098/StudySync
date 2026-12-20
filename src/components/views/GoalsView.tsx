import React, { useState } from 'react';
import {
  Award,
  CheckCircle2,
  History,
  Plus,
  Target,
  Trash2,
  Trophy,
} from 'lucide-react';
import { apiJson } from '../../lib/firebase.ts';
import type { BootstrapPayload, GoalItem } from '../../types.ts';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  formatReadableDate,
  Modal,
  SectionHeader,
} from '../ui.tsx';

interface GoalsViewProps {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  notify: (text: string, kind?: 'success' | 'error') => void;
  autoOpenCreate?: boolean;
  onConsumeAutoOpen?: () => void;
}

interface XpEventRow {
  id: number;
  eventType: string;
  xpDelta: number;
  label: string;
  eventDate: string;
}

export function GoalsView({
  data,
  onRefresh,
  notify,
  autoOpenCreate,
  onConsumeAutoOpen,
}: GoalsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<GoalItem | null>(null);
  const [xpOpen, setXpOpen] = useState(false);
  const [xpHistory, setXpHistory] = useState<XpEventRow[]>([]);

  const [form, setForm] = useState({
    title: '',
    subjectId: '' as string | number,
    category: 'study_hours' as GoalItem['category'],
    targetValue: 10,
    currentValue: 0,
    unit: 'hours',
    deadline: '',
  });

  React.useEffect(() => {
    if (autoOpenCreate) {
      setModalOpen(true);
      onConsumeAutoOpen?.();
    }
  }, [autoOpenCreate]);

  const openXpHistory = async () => {
    setXpOpen(true);
    try {
      const res = await apiJson<{ xpEvents: XpEventRow[] }>('/api/xp-history');
      setXpHistory(res.xpEvents);
    } catch {
      setXpHistory([]);
    }
  };

  const createGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    try {
      await apiJson('/api/goals', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title.trim(),
          subjectId: form.subjectId ? Number(form.subjectId) : null,
          category: form.category,
          targetValue: Number(form.targetValue) || 1,
          currentValue: Number(form.currentValue) || 0,
          unit: form.unit.trim() || 'units',
          deadline: form.deadline || null,
        }),
      });
      setForm({
        title: '',
        subjectId: '',
        category: 'study_hours',
        targetValue: 10,
        currentValue: 0,
        unit: 'hours',
        deadline: '',
      });
      setModalOpen(false);
      notify('Goal created.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create goal.', 'error');
    }
  };

  const bumpGoal = async (g: GoalItem, delta: number) => {
    const nextVal = Math.max(0, Number(g.currentValue) + delta);
    try {
      await apiJson(`/api/goals/${g.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ currentValue: nextVal }),
      });
      notify(nextVal >= Number(g.targetValue) ? 'Goal completed (+40 XP)!' : 'Progress updated.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update goal.', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiJson(`/api/goals/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      notify('Goal deleted.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete goal.', 'error');
    }
  };

  const unlockedMap = new Map(data.achievements.map((a) => [a.code, a]));
  const unlockedCount = unlockedMap.size;

  return (
    <div className="space-y-8 view-enter">
      <SectionHeader
        eyebrow="Momentum & milestones"
        title="Goals & Achievements"
        description="Track personal targets, weekly study challenges, and verified XP milestones earned from real work."
        actions={
          <>
            <Button variant="secondary" onClick={() => void openXpHistory()}>
              <History className="w-4 h-4" />
              <span className="tabular-nums">{data.user.totalXp.toLocaleString()} XP</span>
            </Button>
            <Button onClick={() => setModalOpen(true)}>
              <Plus className="w-4 h-4" /> New goal
            </Button>
          </>
        }
      />

      {/* Personal Goals */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between border-b border-[#30332F]/10 pb-2.5">
          <h3 className="font-display text-xl font-semibold text-[#30332F]">Personal goals</h3>
          <span className="text-xs text-[#6E706A] tabular-nums">{data.goals.length} active</span>
        </div>
        {data.goals.length === 0 ? (
          <EmptyState
            icon={<Target className="w-5 h-5" />}
            title="No goals set yet"
            description="Create daily, weekly, or subject-level targets to measure steady progress."
            action={<Button onClick={() => setModalOpen(true)}>Set your first goal</Button>}
          />
        ) : (
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
            {data.goals.map((g) => {
              const cur = Number(g.currentValue);
              const tgt = Number(g.targetValue) || 1;
              const pct = Math.min(100, Math.round((cur / tgt) * 100));
              return (
                <article
                  key={g.id}
                  className="bg-white rounded-xl border border-[#30332F]/10 p-5 flex flex-col justify-between gap-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-display text-lg font-semibold text-[#30332F] leading-snug">
                        {g.title}
                      </h4>
                      <button
                        onClick={() => setDeleteTarget(g)}
                        aria-label="Delete goal"
                        className="text-[#6E706A] hover:text-[#B91C1C] p-0.5"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs text-[#6E706A] mt-1 tabular-nums">
                      {cur} / {tgt} {g.unit}
                      {g.deadline ? ` · Due ${formatReadableDate(g.deadline)}` : ''}
                    </p>
                  </div>
                  <div className="space-y-3">
                    <div className="h-2 rounded-full bg-[#F3F0E8] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          g.isCompleted ? 'bg-[#2E7D54]' : 'bg-[#FF8066]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#30332F] tabular-nums">{pct}%</span>
                      {g.isCompleted ? (
                        <span className="inline-flex items-center gap-1 text-[#22643F] font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Completed
                        </span>
                      ) : (
                        <Button size="sm" variant="secondary" onClick={() => void bumpGoal(g, 1)}>
                          +1 {g.unit}
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Weekly Challenges */}
      <section className="bg-[#FFD978]/26 rounded-xl border border-[#30332F]/10 p-5 sm:p-6 space-y-4">
        <div className="flex items-baseline justify-between">
          <h3 className="font-display text-xl font-semibold text-[#30332F]">Weekly challenges</h3>
          <span className="text-xs text-[#30332F]/65">Auto-tracked</span>
        </div>
        {data.challenges.length === 0 ? (
          <p className="text-sm text-[#30332F]/75">
            Start completing focus sessions, tasks, or quizzes to track this week&apos;s challenges.
          </p>
        ) : (
          <div className="grid sm:grid-cols-3 gap-4">
            {data.challenges.map((ch) => {
              const pct = Math.min(100, Math.round((ch.currentValue / (ch.targetValue || 1)) * 100));
              return (
                <div key={ch.id} className="bg-white rounded-lg border border-[#30332F]/10 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-[#30332F]">{ch.title}</p>
                    <Trophy
                      className={`w-4 h-4 shrink-0 ${ch.isCompleted ? 'text-[#2E7D54]' : 'text-[#6E706A]/45'}`}
                    />
                  </div>
                  <div className="h-1.5 rounded-full bg-[#F3F0E8] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        ch.isCompleted ? 'bg-[#2E7D54]' : 'bg-[#FF8066]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-xs text-[#6E706A] tabular-nums">
                    {ch.currentValue}/{ch.targetValue} · +{ch.xpReward} XP
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Milestone Badges */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between border-b border-[#30332F]/10 pb-2.5">
          <h3 className="font-display text-xl font-semibold text-[#30332F]">Milestone badges</h3>
          <span className="text-xs text-[#6E706A] tabular-nums">
            {unlockedCount} / {data.achievementDefs.length} unlocked
          </span>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.achievementDefs.map((def) => {
            const unlocked = unlockedMap.get(def.code);
            return (
              <div
                key={def.code}
                className={`rounded-xl border p-5 flex items-start gap-3.5 transition-colors ${
                  unlocked
                    ? 'bg-[#BCE5CC]/26 border-[#30332F]/14'
                    : 'bg-[#F3F0E8]/55 border-[#30332F]/8 opacity-75'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                    unlocked ? 'bg-[#30332F] text-[#FFD978]' : 'bg-white text-[#6E706A] border border-[#30332F]/10'
                  }`}
                >
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#30332F]">{def.title}</p>
                  <p className="text-xs text-[#6E706A] mt-0.5 leading-relaxed">{def.description}</p>
                  <p className="text-[11px] text-[#30332F]/65 mt-2 tabular-nums font-medium">
                    {unlocked
                      ? `Unlocked ${formatReadableDate(unlocked.unlockedAt)} · +${def.xp} XP`
                      : `Locked · +${def.xp} XP`}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create a goal">
        <form onSubmit={createGoal} className="space-y-4">
          <input
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            required
            placeholder="e.g. Study 12 hours this week"
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as GoalItem['category'] }))}
              className="px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
            >
              <option value="study_hours">Study hours</option>
              <option value="tasks">Tasks</option>
              <option value="streak">Streak days</option>
              <option value="topics">Topics</option>
              <option value="quizzes">Quizzes</option>
              <option value="custom">Custom</option>
            </select>
            <input
              value={form.unit}
              onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
              placeholder="Unit (e.g. hours)"
              className="px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="number"
              min={1}
              value={form.targetValue}
              onChange={(e) => setForm((f) => ({ ...f, targetValue: Number(e.target.value) || 1 }))}
              placeholder="Target"
              className="px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg tabular-nums"
            />
            <input
              type="date"
              value={form.deadline}
              onChange={(e) => setForm((f) => ({ ...f, deadline: e.target.value }))}
              className="px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg tabular-nums"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Create goal</Button>
          </div>
        </form>
      </Modal>

      <Modal open={xpOpen} onClose={() => setXpOpen(false)} title="XP activity ledger" subtitle="Verified rewards (duplicates blocked automatically).">
        {xpHistory.length === 0 ? (
          <p className="text-sm text-[#6E706A] py-8 text-center">No XP earned yet.</p>
        ) : (
          <div className="divide-y divide-[#30332F]/8 max-h-80 overflow-y-auto">
            {xpHistory.map((row) => (
              <div key={row.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-[#30332F] truncate">{row.label}</p>
                  <p className="text-xs text-[#6E706A] tabular-nums">{row.eventDate}</p>
                </div>
                <span className="text-xs font-semibold text-[#22643F] tabular-nums shrink-0">
                  +{row.xpDelta} XP
                </span>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete goal?"
        message={`Remove "${deleteTarget?.title}"?`}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
