import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  GripVertical,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError, apiJson } from '../../lib/firebase.ts';
import type { BootstrapPayload, StudySession } from '../../types.ts';
import {
  AiBadge,
  Button,
  ConfirmDialog,
  formatMinutes,
  formatReadableDate,
  Modal,
  SectionHeader,
  todayIso,
} from '../ui.tsx';

interface PlannerViewProps {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  notify: (text: string, kind?: 'success' | 'error') => void;
  onReportAi: (target: {
    targetType: 'timetable';
    targetId: string;
    originalExcerpt: string;
  }) => void;
}

interface DraftSession {
  subjectId: number | null;
  title: string;
  description: string;
  date: string;
  startTime: string;
  endTime: string;
}

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function PlannerView({ data, onRefresh, notify, onReportAi }: PlannerViewProps) {
  const [mode, setMode] = useState<'day' | 'week' | 'month'>('week');
  const [anchorDate, setAnchorDate] = useState(todayIso());
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StudySession | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudySession | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Drag-and-drop session rescheduling across week columns
  const [draggingSessionId, setDraggingSessionId] = useState<number | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);

  const [form, setForm] = useState({
    title: '',
    subjectId: '' as string | number,
    date: todayIso(),
    startTime: '09:00',
    endTime: '10:00',
    description: '',
  });

  // AI Timetable Drawer
  const [aiOpen, setAiOpen] = useState(false);
  const [aiDays, setAiDays] = useState(5);
  const [aiHours, setAiHours] = useState(3);
  const [aiStart, setAiStart] = useState(data.preferences.availableHoursJson?.startTime ?? '09:00');
  const [aiEnd, setAiEnd] = useState(data.preferences.availableHoursJson?.endTime ?? '20:00');
  const [aiNote, setAiNote] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiDraftRationale, setAiDraftRationale] = useState('');
  const [aiDraftSessions, setAiDraftSessions] = useState<DraftSession[]>([]);
  const [aiRemovedCount, setAiRemovedCount] = useState(0);
  const [savingBatch, setSavingBatch] = useState(false);

  const subjectById = useMemo(
    () => new Map(data.subjects.map((s) => [s.id, s])),
    [data.subjects],
  );

  const openCreate = (date?: string) => {
    setEditing(null);
    setConflictMsg(null);
    setForm({
      title: '',
      subjectId: '',
      date: date ?? anchorDate,
      startTime: '09:00',
      endTime: '10:00',
      description: '',
    });
    setModalOpen(true);
  };

  const openEdit = (s: StudySession) => {
    setEditing(s);
    setConflictMsg(null);
    setForm({
      title: s.title,
      subjectId: s.subjectId ?? '',
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      description: s.description ?? '',
    });
    setModalOpen(true);
  };

  const submitSession = async (allowOverlap = false) => {
    if (!form.title.trim()) return;
    setSaving(true);
    setConflictMsg(null);
    const payload = {
      title: form.title.trim(),
      subjectId: form.subjectId ? Number(form.subjectId) : null,
      date: form.date,
      startTime: form.startTime,
      endTime: form.endTime,
      description: form.description.trim() || null,
      allowOverlap,
    };
    try {
      if (editing) {
        await apiJson(`/api/sessions/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify('Session updated.');
      } else {
        await apiJson('/api/sessions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('Study session scheduled.');
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictMsg(err.message);
      } else {
        notify(err instanceof Error ? err.message : 'Unable to save session.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const rescheduleSession = async (sessionId: number, targetDate: string) => {
    const s = data.sessions.find((row) => row.id === sessionId);
    if (!s || s.date === targetDate) return;
    try {
      await apiJson(`/api/sessions/${sessionId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          date: targetDate,
          startTime: s.startTime,
          endTime: s.endTime,
        }),
      });
      notify(`Moved "${s.title}" to ${formatReadableDate(targetDate)}.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not move session due to a time conflict.', 'error');
    }
  };

  const markComplete = async (s: StudySession) => {
    try {
      const res = await apiJson<{ xpEarned: number }>(`/api/sessions/${s.id}/complete`, {
        method: 'POST',
      });
      notify(res.xpEarned > 0 ? `Session completed (+${res.xpEarned} XP).` : 'Session marked complete.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to complete session.', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiJson(`/api/sessions/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      notify('Session removed.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete session.', 'error');
    }
  };

  const generateTimetable = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiJson<{
        rationale: string;
        sessions: DraftSession[];
        removedOverlapsCount: number;
      }>('/api/ai/timetable', {
        method: 'POST',
        body: JSON.stringify({
          daysCount: aiDays,
          dailyHours: aiHours,
          windowStart: aiStart,
          windowEnd: aiEnd,
          focusNote: aiNote.trim() || undefined,
        }),
      });
      setAiDraftRationale(res.rationale);
      setAiDraftSessions(res.sessions);
      setAiRemovedCount(res.removedOverlapsCount);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate timetable.');
    } finally {
      setAiLoading(false);
    }
  };

  const saveDraftBatch = async () => {
    if (aiDraftSessions.length === 0) return;
    setSavingBatch(true);
    try {
      const res = await apiJson<{
        sessions: StudySession[];
        skippedConflicts: { title: string }[];
      }>('/api/sessions/batch', {
        method: 'POST',
        body: JSON.stringify({
          sessions: aiDraftSessions.map((s) => ({ ...s, source: 'ai_timetable' })),
        }),
      });
      notify(
        res.skippedConflicts.length > 0
          ? `Added ${res.sessions.length} sessions (${res.skippedConflicts.length} overlapping skipped).`
          : `Added ${res.sessions.length} study sessions to your planner.`,
      );
      setAiDraftSessions([]);
      setAiDraftRationale('');
      setAiOpen(false);
      await onRefresh();
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to save sessions.');
    } finally {
      setSavingBatch(false);
    }
  };

  const shiftAnchor = (dir: number) => {
    if (mode === 'day') setAnchorDate(addDaysIso(anchorDate, dir));
    else if (mode === 'week') setAnchorDate(addDaysIso(anchorDate, dir * 7));
    else {
      const [y, m] = anchorDate.split('-').map(Number);
      const next = new Date(y, m - 1 + dir, 1);
      setAnchorDate(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`);
    }
  };

  const weekDays = useMemo(() => {
    const [y, m, d] = anchorDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const mondayOffset = (dt.getDay() + 6) % 7;
    const start = addDaysIso(anchorDate, -mondayOffset);
    return Array.from({ length: 7 }, (_, i) => addDaysIso(start, i));
  }, [anchorDate]);

  const monthCells = useMemo(() => {
    const [y, m] = anchorDate.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const offset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(y, m, 0).getDate();
    const cells: (string | null)[] = Array(offset).fill(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
    return cells;
  }, [anchorDate]);

  const sessionsForDate = (date: string) =>
    data.sessions
      .filter((s) => s.date === date)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

  const deadlinesForDate = (date: string) => {
    const dueTasks = data.tasks.filter((t) => t.dueDate === date && t.status !== 'completed');
    const dueExams = data.examinations.filter((e) => e.examDate === date && e.status !== 'completed');
    return { dueTasks, dueExams };
  };

  const today = todayIso();

  return (
    <div className="space-y-6 view-enter">
      <SectionHeader
        eyebrow="Schedule"
        title="Study Planner"
        description="Plan colour-coded sessions alongside task deadlines and exam dates. Drag sessions between days in Week view to reschedule."
        actions={
          <>
            <Button variant="secondary" onClick={() => setAiOpen(true)}>
              <Sparkles className="w-4 h-4 text-[#FF8066]" />
              AI Timetable
            </Button>
            <Button onClick={() => openCreate()}>
              <Plus className="w-4 h-4" />
              Add session
            </Button>
          </>
        }
      />

      {/* Calendar Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => shiftAnchor(-1)}
            aria-label="Previous period"
            className="p-2 rounded-lg border border-[#30332F]/12 bg-white hover:bg-[#F3F0E8] text-[#30332F]"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <Button size="sm" variant="secondary" onClick={() => setAnchorDate(today)}>
            Today
          </Button>
          <button
            onClick={() => shiftAnchor(1)}
            aria-label="Next period"
            className="p-2 rounded-lg border border-[#30332F]/12 bg-white hover:bg-[#F3F0E8] text-[#30332F]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <span className="ml-2 font-display text-lg font-semibold text-[#30332F] tabular-nums">
            {mode === 'day'
              ? formatReadableDate(anchorDate)
              : mode === 'week'
                ? `${formatReadableDate(weekDays[0])} – ${formatReadableDate(weekDays[6])}`
                : new Date(
                    Number(anchorDate.slice(0, 4)),
                    Number(anchorDate.slice(5, 7)) - 1,
                    1,
                  ).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
          </span>
        </div>

        <div className="flex items-center gap-1 bg-[#F3F0E8] p-1 rounded-lg border border-[#30332F]/10">
          {(['day', 'week', 'month'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium capitalize transition-colors ${
                mode === m ? 'bg-[#30332F] text-[#FAF9F5]' : 'text-[#30332F]/65 hover:text-[#30332F]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Day View */}
      {mode === 'day' && (
        <section className="bg-white rounded-xl border border-[#30332F]/10 p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#30332F]/10">
            <div>
              <h3 className="font-display text-xl font-semibold text-[#30332F]">
                {formatReadableDate(anchorDate)}
              </h3>
              <p className="text-xs text-[#6E706A] tabular-nums mt-0.5">
                {sessionsForDate(anchorDate).length} scheduled block(s)
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => openCreate(anchorDate)}>
              <Plus className="w-3.5 h-3.5" /> Add block
            </Button>
          </div>

          {(() => {
            const { dueTasks, dueExams } = deadlinesForDate(anchorDate);
            if (dueTasks.length === 0 && dueExams.length === 0) return null;
            return (
              <div className="p-3.5 rounded-lg bg-[#FFD978]/25 text-xs text-[#30332F] space-y-1">
                {dueExams.map((ex) => (
                  <p key={ex.id} className="font-semibold">
                    Exam due: {ex.title} ({ex.subjectName})
                  </p>
                ))}
                {dueTasks.map((tk) => (
                  <p key={tk.id}>Deadline: {tk.title} · {tk.priority} priority</p>
                ))}
              </div>
            );
          })()}

          {sessionsForDate(anchorDate).length === 0 ? (
            <div className="py-12 text-center bg-[#F3F0E8]/55 rounded-xl text-sm text-[#6E706A]">
              No study blocks scheduled on this day.
            </div>
          ) : (
            <div className="space-y-2.5">
              {sessionsForDate(anchorDate).map((s) => (
                <SessionRow
                  key={s.id}
                  session={s}
                  subjectColor={s.subjectId ? subjectById.get(s.subjectId)?.color : undefined}
                  subjectName={s.subjectId ? subjectById.get(s.subjectId)?.name : undefined}
                  onEdit={() => openEdit(s)}
                  onComplete={() => markComplete(s)}
                  onDelete={() => setDeleteTarget(s)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Week View with Drag-and-Drop */}
      {mode === 'week' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-7 gap-3">
          {weekDays.map((day) => {
            const items = sessionsForDate(day);
            const { dueTasks, dueExams } = deadlinesForDate(day);
            const [y, m, d] = day.split('-').map(Number);
            const dt = new Date(y, m - 1, d);
            const isToday = day === today;
            const isDropTarget = dragOverDate === day;
            const totalMin = items.reduce((acc, s) => acc + (s.actualDurationMin || s.plannedDurationMin), 0);

            return (
              <div
                key={day}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverDate(day);
                }}
                onDragLeave={() => setDragOverDate(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverDate(null);
                  const id = draggingSessionId ?? Number(e.dataTransfer.getData('text/plain'));
                  if (id) void rescheduleSession(id, day);
                  setDraggingSessionId(null);
                }}
                className={`rounded-xl border flex flex-col min-h-[300px] transition-colors ${
                  isDropTarget
                    ? 'bg-[#FF8066]/8 border-[#FF8066]'
                    : isToday
                      ? 'bg-white border-[#30332F]/40'
                      : 'bg-white border-[#30332F]/10'
                }`}
              >
                <div
                  className={`px-3.5 py-2.5 border-b flex items-center justify-between ${
                    isToday ? 'bg-[#30332F] text-[#FAF9F5] rounded-t-[11px] border-[#30332F]' : 'border-[#30332F]/8'
                  }`}
                >
                  <div>
                    <p className={`text-[11px] font-medium ${isToday ? 'text-[#FAF9F5]/70' : 'text-[#6E706A]'}`}>
                      {dt.toLocaleDateString('en-US', { weekday: 'short' })}
                    </p>
                    <p className="font-display text-lg font-semibold leading-tight tabular-nums">{d}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    {totalMin > 0 && (
                      <span className={`text-[10px] tabular-nums ${isToday ? 'text-[#FFD978]' : 'text-[#6E706A]'}`}>
                        {formatMinutes(totalMin)}
                      </span>
                    )}
                    <button
                      onClick={() => openCreate(day)}
                      aria-label={`Add session on ${day}`}
                      className={`p-1 rounded transition-colors ${
                        isToday ? 'hover:bg-white/15 text-[#FAF9F5]' : 'hover:bg-[#F3F0E8] text-[#6E706A] hover:text-[#30332F]'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-2.5 space-y-2 flex-1">
                  {dueExams.map((ex) => (
                    <div key={`ex-${ex.id}`} className="px-2 py-1.5 rounded-md bg-[#FF8066]/14 text-[11px] font-semibold text-[#A6351E] truncate">
                      Exam: {ex.title}
                    </div>
                  ))}
                  {dueTasks.map((tk) => (
                    <div key={`tk-${tk.id}`} className="px-2 py-1.5 rounded-md bg-[#FFD978]/32 text-[11px] font-medium text-[#30332F] truncate">
                      Due: {tk.title}
                    </div>
                  ))}

                  {items.length === 0 && dueExams.length === 0 && dueTasks.length === 0 ? (
                    <p className="text-[11px] text-[#6E706A]/55 pt-10 text-center">Drop or add block</p>
                  ) : (
                    items.map((s) => {
                      const subj = s.subjectId ? subjectById.get(s.subjectId) : null;
                      return (
                        <div
                          key={s.id}
                          draggable
                          onDragStart={(e) => {
                            setDraggingSessionId(s.id);
                            e.dataTransfer.setData('text/plain', String(s.id));
                          }}
                          onClick={() => openEdit(s)}
                          style={{ backgroundColor: `${subj?.color ?? '#FF8066'}22` }}
                          className="group p-2.5 rounded-lg border border-[#30332F]/8 hover:border-[#30332F]/30 cursor-grab active:cursor-grabbing transition-colors"
                        >
                          <div className="flex items-center justify-between gap-1 text-[10px] font-semibold text-[#30332F]/70 tabular-nums">
                            <span>
                              {s.startTime}–{s.endTime}
                            </span>
                            <GripVertical className="w-3 h-3 opacity-35 group-hover:opacity-75" />
                          </div>
                          <p
                            className={`text-xs font-semibold mt-1 line-clamp-2 ${
                              s.isCompleted ? 'line-through text-[#6E706A]' : 'text-[#30332F]'
                            }`}
                          >
                            {s.title}
                          </p>
                          {subj && (
                            <p className="text-[10px] text-[#30332F]/60 mt-1 truncate">{subj.name}</p>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Month View */}
      {mode === 'month' && (
        <section className="bg-white rounded-xl border border-[#30332F]/10 p-4 overflow-x-auto">
          <div className="grid grid-cols-7 gap-2 min-w-[640px]">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((wd) => (
              <div key={wd} className="text-xs font-medium text-[#6E706A] px-2 pb-1">
                {wd}
              </div>
            ))}
            {monthCells.map((day, idx) => {
              if (!day) return <div key={`empty-${idx}`} className="min-h-[92px]" />;
              const items = sessionsForDate(day);
              const { dueExams, dueTasks } = deadlinesForDate(day);
              const isToday = day === today;
              return (
                <button
                  key={day}
                  onClick={() => {
                    setAnchorDate(day);
                    setMode('day');
                  }}
                  className={`min-h-[92px] p-2 rounded-lg border text-left transition-colors ${
                    isToday
                      ? 'border-[#30332F] bg-[#30332F]/4'
                      : 'border-[#30332F]/8 bg-[#FAF9F5]/65 hover:bg-[#F3F0E8]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-semibold tabular-nums ${
                        isToday ? 'text-[#E8654B]' : 'text-[#30332F]'
                      }`}
                    >
                      {Number(day.slice(8, 10))}
                    </span>
                    {dueExams.length > 0 && (
                      <span className="text-[9px] font-semibold text-[#A6351E]">EXAM</span>
                    )}
                  </div>
                  <div className="mt-1.5 space-y-1">
                    {items.slice(0, 2).map((s) => (
                      <div key={s.id} className="flex items-center gap-1 text-[10px] text-[#30332F] truncate">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: (s.subjectId && subjectById.get(s.subjectId)?.color) || '#FF8066' }}
                        />
                        <span className="truncate">{s.title}</span>
                      </div>
                    ))}
                    {dueTasks.slice(0, 1).map((tk) => (
                      <div key={`t-${tk.id}`} className="text-[10px] text-[#8A6200] truncate">
                        Due: {tk.title}
                      </div>
                    ))}
                    {items.length + dueTasks.length > 3 && (
                      <p className="text-[10px] text-[#6E706A] tabular-nums">
                        +{items.length + dueTasks.length - 3} more
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Create / Edit Session Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit study session' : 'Schedule study session'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitSession(false);
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Session title</label>
            <input
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="e.g. Calculus problem set"
              required
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Subject</label>
              <select
                value={form.subjectId}
                onChange={(e) => setForm((f) => ({ ...f, subjectId: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
              >
                <option value="">General</option>
                {data.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Date</label>
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                required
                className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Start time</label>
              <input
                type="time"
                value={form.startTime}
                onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))}
                required
                className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#30332F]/80 mb-1">End time</label>
              <input
                type="time"
                value={form.endTime}
                onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))}
                required
                className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Notes (optional)</label>
            <textarea
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              rows={2}
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
            />
          </div>

          {conflictMsg && (
            <div className="p-3.5 rounded-lg bg-[#FFD978]/30 border border-[#D97706]/30 text-xs text-[#78350F] space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{conflictMsg}</span>
              </div>
              <Button type="button" size="sm" variant="secondary" onClick={() => void submitSession(true)}>
                Schedule anyway
              </Button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            {editing ? (
              <div className="flex items-center gap-2">
                {!editing.isCompleted && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setModalOpen(false);
                      void markComplete(editing);
                    }}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2E7D54]" /> Complete
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setModalOpen(false);
                    setDeleteTarget(editing);
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </Button>
              </div>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Save' : 'Add session'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* AI Timetable Slide-Over Drawer */}
      {aiOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#30332F]/35"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAiOpen(false);
          }}
        >
          <div className="w-full max-w-lg h-full bg-[#FAF9F5] shadow-2xl overflow-y-auto p-6 flex flex-col gap-5 border-l border-[#30332F]/12">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#30332F]/10">
              <div>
                <h3 className="font-display text-2xl font-semibold text-[#30332F]">
                  Generate AI Timetable
                </h3>
                <p className="text-xs text-[#6E706A] mt-1">
                  Creates conflict-free draft blocks from your subjects, exams, and open slots.
                </p>
              </div>
              <button
                onClick={() => setAiOpen(false)}
                aria-label="Close AI timetable drawer"
                className="p-1.5 rounded-lg text-[#6E706A] hover:text-[#30332F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!data.aiAvailable && (
              <div className="p-3 rounded-lg bg-[#F5D4C4]/45 text-xs text-[#30332F]">
                AI generation is currently unavailable. Manual scheduling continues working normally.
              </div>
            )}

            <form onSubmit={generateTimetable} className="space-y-3.5 bg-white p-4 rounded-xl border border-[#30332F]/10">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Days ahead</label>
                  <input
                    type="number"
                    min={1}
                    max={14}
                    value={aiDays}
                    onChange={(e) => setAiDays(Number(e.target.value) || 5)}
                    className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Max hours/day</label>
                  <input
                    type="number"
                    min={0.5}
                    max={10}
                    step={0.5}
                    value={aiHours}
                    onChange={(e) => setAiHours(Number(e.target.value) || 3)}
                    className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Earliest start</label>
                  <input
                    type="time"
                    value={aiStart}
                    onChange={(e) => setAiStart(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Latest end</label>
                  <input
                    type="time"
                    value={aiEnd}
                    onChange={(e) => setAiEnd(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Focus preference (optional)</label>
                <input
                  value={aiNote}
                  onChange={(e) => setAiNote(e.target.value)}
                  placeholder="e.g. Prioritize Friday exam prep"
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg"
                />
              </div>
              <Button type="submit" disabled={aiLoading || !data.aiAvailable} className="w-full">
                <Sparkles className="w-4 h-4" />
                {aiLoading ? 'Drafting schedule...' : 'Draft timetable'}
              </Button>
            </form>

            {aiError && <p className="text-xs text-[#B91C1C] bg-[#DC2626]/10 p-3 rounded-lg">{aiError}</p>}

            {aiDraftSessions.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <AiBadge />
                  <button
                    onClick={() =>
                      onReportAi({
                        targetType: 'timetable',
                        targetId: `draft-${Date.now()}`,
                        originalExcerpt: aiDraftRationale || aiDraftSessions.map((d) => d.title).join(', '),
                      })
                    }
                    className="text-xs text-[#6E706A] hover:text-[#B91C1C] inline-flex items-center gap-1"
                  >
                    <Flag className="w-3 h-3" /> Report
                  </button>
                </div>
                {aiDraftRationale && (
                  <p className="text-xs text-[#30332F]/80 leading-relaxed bg-[#FFD978]/25 p-3 rounded-lg">
                    {aiDraftRationale}
                  </p>
                )}
                {aiRemovedCount > 0 && (
                  <p className="text-xs text-[#8A6200]">
                    {aiRemovedCount} overlapping or invalid draft block(s) were automatically removed.
                  </p>
                )}
                <div className="space-y-2">
                  {aiDraftSessions.map((s, idx) => (
                    <div key={idx} className="p-3 rounded-lg border border-[#30332F]/10 bg-white space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <input
                          value={s.title}
                          onChange={(e) =>
                            setAiDraftSessions((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, title: e.target.value } : row)),
                            )
                          }
                          className="text-sm font-medium text-[#30332F] flex-1 bg-transparent outline-none"
                        />
                        <button
                          onClick={() => setAiDraftSessions((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove draft session"
                          className="text-[#6E706A] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="date"
                          value={s.date}
                          onChange={(e) =>
                            setAiDraftSessions((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, date: e.target.value } : row)),
                            )
                          }
                          className="text-xs px-2 py-1 bg-[#FAF9F5] rounded border border-[#30332F]/10 tabular-nums"
                        />
                        <input
                          type="time"
                          value={s.startTime}
                          onChange={(e) =>
                            setAiDraftSessions((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, startTime: e.target.value } : row)),
                            )
                          }
                          className="text-xs px-2 py-1 bg-[#FAF9F5] rounded border border-[#30332F]/10 tabular-nums"
                        />
                        <input
                          type="time"
                          value={s.endTime}
                          onChange={(e) =>
                            setAiDraftSessions((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, endTime: e.target.value } : row)),
                            )
                          }
                          className="text-xs px-2 py-1 bg-[#FAF9F5] rounded border border-[#30332F]/10 tabular-nums"
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <Button onClick={saveDraftBatch} disabled={savingBatch} className="w-full">
                  <Calendar className="w-4 h-4" />
                  {savingBatch ? 'Saving...' : `Add ${aiDraftSessions.length} sessions to planner`}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete study session?"
        message={`Remove "${deleteTarget?.title}" from ${deleteTarget ? formatReadableDate(deleteTarget.date) : ''}?`}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

function SessionRow({
  session,
  subjectColor,
  subjectName,
  onEdit,
  onComplete,
  onDelete,
}: {
  session: StudySession;
  subjectColor?: string;
  subjectName?: string;
  onEdit: () => void;
  onComplete: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      style={{ backgroundColor: `${subjectColor ?? '#FF8066'}16` }}
      className="p-4 rounded-xl border border-[#30332F]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-3 min-w-0">
        <span
          className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0"
          style={{ backgroundColor: subjectColor ?? '#FF8066' }}
        />
        <div className="min-w-0">
          <p className={`text-sm font-semibold ${session.isCompleted ? 'line-through text-[#6E706A]' : 'text-[#30332F]'}`}>
            {session.title}
          </p>
          <p className="text-xs text-[#6E706A] tabular-nums mt-0.5">
            {session.startTime}–{session.endTime} · {formatMinutes(session.actualDurationMin || session.plannedDurationMin)} ·{' '}
            {subjectName ?? 'General'} · {session.sessionOutcome}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {!session.isCompleted && (
          <Button size="sm" variant="secondary" onClick={onComplete}>
            <CheckCircle2 className="w-3.5 h-3.5 text-[#2E7D54]" /> Complete
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onEdit}>
          Edit
        </Button>
        <button
          onClick={onDelete}
          aria-label="Delete session"
          className="p-1.5 text-[#6E706A] hover:text-[#B91C1C]"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
