import React, { useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Circle,
  GraduationCap,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { apiJson } from '../../lib/firebase.ts';
import type { BootstrapPayload, Examination } from '../../types.ts';
import {
  AiBadge,
  Button,
  ConfirmDialog,
  daysUntil,
  EmptyState,
  formatReadableDate,
  Modal,
  SectionHeader,
} from '../ui.tsx';

interface ExamsViewProps {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  notify: (text: string, kind?: 'success' | 'error') => void;
}

interface RevisionDraft {
  subjectId: number | null;
  title: string;
  description: string;
  date: string;
  startTime: string;
  endTime: string;
}

export function ExamsView({ data, onRefresh, notify }: ExamsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Examination | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Examination | null>(null);
  const [topicInputs, setTopicInputs] = useState<Record<number, string>>({});

  const [form, setForm] = useState({
    title: '',
    subjectId: '' as string | number,
    subjectName: '',
    examDate: '',
    examTime: '',
    location: '',
    description: '',
    status: 'upcoming' as Examination['status'],
  });

  const [planExam, setPlanExam] = useState<Examination | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [planRationale, setPlanRationale] = useState('');
  const [planDrafts, setPlanDrafts] = useState<RevisionDraft[]>([]);
  const [savingBatch, setSavingBatch] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setForm({
      title: '',
      subjectId: '',
      subjectName: '',
      examDate: '',
      examTime: '',
      location: '',
      description: '',
      status: 'upcoming',
    });
    setModalOpen(true);
  };

  const openEdit = (ex: Examination) => {
    setEditing(ex);
    setForm({
      title: ex.title,
      subjectId: ex.subjectId ?? '',
      subjectName: ex.subjectName,
      examDate: ex.examDate,
      examTime: ex.examTime ?? '',
      location: ex.location ?? '',
      description: ex.description ?? '',
      status: ex.status,
    });
    setModalOpen(true);
  };

  const saveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedSubj = form.subjectId
      ? data.subjects.find((s) => s.id === Number(form.subjectId))
      : null;
    const payload = {
      title: form.title.trim(),
      subjectId: form.subjectId ? Number(form.subjectId) : null,
      subjectName: form.subjectName.trim() || matchedSubj?.name || 'General',
      examDate: form.examDate,
      examTime: form.examTime.trim() || null,
      location: form.location.trim() || null,
      description: form.description.trim() || null,
      status: form.status,
    };
    try {
      if (editing) {
        await apiJson(`/api/exams/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        notify('Examination updated.');
      } else {
        await apiJson('/api/exams', { method: 'POST', body: JSON.stringify(payload) });
        notify('Examination added.');
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save exam.', 'error');
    }
  };

  const updateStatus = async (ex: Examination, status: Examination['status']) => {
    try {
      await apiJson(`/api/exams/${ex.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update status.', 'error');
    }
  };

  const addExamTopic = async (examId: number) => {
    const title = (topicInputs[examId] ?? '').trim();
    if (!title) return;
    try {
      await apiJson(`/api/exams/${examId}/topics`, {
        method: 'POST',
        body: JSON.stringify({ title }),
      });
      setTopicInputs((prev) => ({ ...prev, [examId]: '' }));
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to add syllabus item.', 'error');
    }
  };

  const toggleExamTopic = async (id: number, isCompleted: boolean) => {
    try {
      await apiJson(`/api/exam-topics/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted: !isCompleted }),
      });
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update topic.', 'error');
    }
  };

  const deleteExamTopic = async (id: number) => {
    try {
      await apiJson(`/api/exam-topics/${id}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete topic.', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiJson(`/api/exams/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      notify('Examination removed.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete exam.', 'error');
    }
  };

  const openRevisionPlan = async (ex: Examination) => {
    setPlanExam(ex);
    setPlanRationale('');
    setPlanDrafts([]);
    if (!data.aiAvailable) return;
    setPlanBusy(true);
    try {
      const res = await apiJson<{ rationale: string; sessions: RevisionDraft[] }>(
        `/api/ai/exams/${ex.id}/revision-plan`,
        { method: 'POST' },
      );
      setPlanRationale(res.rationale);
      setPlanDrafts(res.sessions);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to generate revision plan.', 'error');
    } finally {
      setPlanBusy(false);
    }
  };

  const savePlanBatch = async () => {
    if (planDrafts.length === 0) return;
    setSavingBatch(true);
    try {
      const res = await apiJson<{ sessions: unknown[]; skippedConflicts: unknown[] }>(
        '/api/sessions/batch',
        {
          method: 'POST',
          body: JSON.stringify({
            sessions: planDrafts.map((s) => ({ ...s, source: 'ai_timetable' })),
          }),
        },
      );
      notify(`Added ${res.sessions.length} revision sessions to your planner.`);
      setPlanExam(null);
      setPlanDrafts([]);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save revision schedule.', 'error');
    } finally {
      setSavingBatch(false);
    }
  };

  const sorted = [...data.examinations].sort((a, b) => a.examDate.localeCompare(b.examDate));

  return (
    <div className="space-y-6 view-enter">
      <SectionHeader
        eyebrow="Exam preparation"
        title="Exams"
        description="Live countdowns, syllabus checklists, and conflict-free revision plans leading up to test day."
        actions={
          <Button onClick={openCreate}>
            <Plus className="w-4 h-4" /> Add exam
          </Button>
        }
      />

      {sorted.length === 0 ? (
        <EmptyState
          icon={<GraduationCap className="w-5 h-5" />}
          title="No examinations scheduled"
          description="Add upcoming midterms or finals to get countdown reminders and syllabus checklists."
          action={<Button onClick={openCreate}>Add your first exam</Button>}
        />
      ) : (
        <div className="space-y-5">
          {sorted.map((ex) => {
            const left = daysUntil(ex.examDate);
            const topics = data.examTopics.filter((t) => t.examinationId === ex.id);
            const done = topics.filter((t) => t.isCompleted).length;
            const pct = topics.length > 0 ? Math.round((done / topics.length) * 100) : 0;
            const urgent = ex.status !== 'completed' && left >= 0 && left <= 7;
            const subj = data.subjects.find((s) => s.id === ex.subjectId);

            return (
              <section
                key={ex.id}
                className="bg-white rounded-xl border border-[#30332F]/10 overflow-hidden"
              >
                <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
                  <div className="flex items-start gap-5 min-w-0">
                    {/* Bold tabular countdown block */}
                    <div
                      className={`w-20 shrink-0 rounded-lg py-2.5 px-2 text-center tabular-nums ${
                        ex.status === 'completed'
                          ? 'bg-[#BCE5CC]/35 text-[#22643F]'
                          : urgent
                            ? 'bg-[#FF8066]/18 text-[#A63319]'
                            : 'bg-[#F3F0E8] text-[#30332F]'
                      }`}
                    >
                      <p className="font-display text-2xl font-semibold leading-none">
                        {ex.status === 'completed'
                          ? 'Done'
                          : left === 0
                            ? 'Today'
                            : left < 0
                              ? Math.abs(left)
                              : left}
                      </p>
                      <p className="text-[11px] mt-1 font-medium opacity-80">
                        {ex.status === 'completed'
                          ? 'Completed'
                          : left === 0
                            ? 'Exam day'
                            : left < 0
                              ? 'days ago'
                              : 'days left'}
                      </p>
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {subj && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: subj.color || '#FF8066' }}
                          />
                        )}
                        <h3 className="font-display text-2xl font-semibold text-[#30332F] leading-tight">
                          {ex.title}
                        </h3>
                      </div>
                      <p className="text-sm text-[#6E706A] tabular-nums">
                        {ex.subjectName} · {formatReadableDate(ex.examDate)}
                        {ex.examTime ? ` at ${ex.examTime}` : ''}
                        {ex.location ? ` · ${ex.location}` : ''}
                      </p>
                      {urgent && (
                        <p className="text-xs font-medium text-[#E8654B]">Coming up this week</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={ex.status}
                      onChange={(e) => void updateStatus(ex, e.target.value as Examination['status'])}
                      className="px-2.5 py-1.5 text-xs bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg"
                    >
                      <option value="upcoming">Upcoming</option>
                      <option value="preparing">Preparing</option>
                      <option value="ready">Ready</option>
                      <option value="completed">Completed</option>
                    </select>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!data.aiAvailable || ex.status === 'completed'}
                      onClick={() => void openRevisionPlan(ex)}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#FF8066]" /> Plan revision
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(ex)}>
                      Edit
                    </Button>
                    <button
                      onClick={() => setDeleteTarget(ex)}
                      aria-label="Delete exam"
                      className="p-1.5 text-[#6E706A] hover:text-[#B91C1C]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Syllabus Checklist Band */}
                <div className="px-5 sm:px-6 py-4 bg-[#FAF9F5]/80 border-t border-[#30332F]/8 space-y-3">
                  <div className="flex items-center justify-between text-xs text-[#6E706A] tabular-nums">
                    <span className="font-medium uppercase tracking-wider text-[11px]">
                      Syllabus checklist
                    </span>
                    <span className="font-semibold text-[#30332F]">
                      {done} of {topics.length} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#30332F]/8 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#FF8066] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {topics.length > 0 && (
                    <div className="grid sm:grid-cols-2 gap-2 pt-1">
                      {topics.map((t) => (
                        <div
                          key={t.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-[#30332F]/8"
                        >
                          <button
                            onClick={() => void toggleExamTopic(t.id, t.isCompleted)}
                            className="flex items-center gap-2 text-left text-xs min-w-0 flex-1"
                          >
                            {t.isCompleted ? (
                              <CheckCircle2 className="w-4 h-4 text-[#2E7D54] shrink-0" />
                            ) : (
                              <Circle className="w-4 h-4 text-[#30332F]/25 shrink-0" />
                            )}
                            <span className={t.isCompleted ? 'line-through text-[#6E706A] truncate' : 'text-[#30332F] truncate'}>
                              {t.title}
                            </span>
                          </button>
                          <button
                            onClick={() => void deleteExamTopic(t.id)}
                            aria-label="Delete syllabus topic"
                            className="text-[#6E706A]/60 hover:text-[#B91C1C]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2 pt-1">
                    <input
                      value={topicInputs[ex.id] ?? ''}
                      onChange={(e) => setTopicInputs((prev) => ({ ...prev, [ex.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void addExamTopic(ex.id);
                        }
                      }}
                      placeholder="Add syllabus topic and press Enter..."
                      className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#30332F]/12 rounded-lg focus:outline-none focus:border-[#FF8066]/60"
                    />
                    <Button size="sm" variant="secondary" onClick={() => void addExamTopic(ex.id)}>
                      Add
                    </Button>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit exam' : 'Add examination'}>
        <form onSubmit={saveExam} className="space-y-4">
          <input
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            required
            placeholder="Exam title (e.g. Midterm Exam)"
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={form.subjectId}
              onChange={(e) => {
                const id = e.target.value;
                const match = data.subjects.find((s) => String(s.id) === id);
                setForm((f) => ({ ...f, subjectId: id, subjectName: match?.name ?? f.subjectName }));
              }}
              className="px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
            >
              <option value="">Custom subject</option>
              {data.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              value={form.subjectName}
              onChange={(e) => setForm((f) => ({ ...f, subjectName: e.target.value }))}
              required
              placeholder="Subject name"
              className="px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="date"
              value={form.examDate}
              onChange={(e) => setForm((f) => ({ ...f, examDate: e.target.value }))}
              required
              className="px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg tabular-nums"
            />
            <input
              value={form.examTime}
              onChange={(e) => setForm((f) => ({ ...f, examTime: e.target.value }))}
              placeholder="Time (e.g. 09:00 AM)"
              className="px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
            />
          </div>
          <input
            value={form.location}
            onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
            placeholder="Location or room (optional)"
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">{editing ? 'Save changes' : 'Add exam'}</Button>
          </div>
        </form>
      </Modal>

      {planExam && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#30332F]/35"
          onClick={(e) => e.target === e.currentTarget && setPlanExam(null)}
        >
          <div className="w-full max-w-lg h-full bg-white border-l border-[#30332F]/12 shadow-2xl overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between pb-3 border-b border-[#30332F]/8">
              <div>
                <h3 className="font-display text-xl font-semibold text-[#30332F]">
                  Revision plan: {planExam.title}
                </h3>
                <p className="text-xs text-[#6E706A] mt-1">
                  Conflict-free study blocks leading up to {formatReadableDate(planExam.examDate)}.
                </p>
              </div>
              <button onClick={() => setPlanExam(null)} aria-label="Close drawer" className="p-1.5 rounded-lg text-[#6E706A] hover:bg-[#F3F0E8]">
                <X className="w-4 h-4" />
              </button>
            </div>
            {planBusy ? (
              <p className="text-sm text-[#6E706A] py-12 text-center">Drafting revision blocks...</p>
            ) : planDrafts.length > 0 ? (
              <div className="space-y-4">
                <AiBadge />
                {planRationale && (
                  <p className="text-xs text-[#30332F]/80 bg-[#F3F0E8]/80 p-3.5 rounded-lg leading-relaxed">
                    {planRationale}
                  </p>
                )}
                <div className="divide-y divide-[#30332F]/8 border border-[#30332F]/10 rounded-lg overflow-hidden">
                  {planDrafts.map((d, idx) => (
                    <div key={idx} className="p-3.5 bg-white space-y-0.5">
                      <p className="text-sm font-medium text-[#30332F]">{d.title}</p>
                      <p className="text-xs text-[#6E706A] tabular-nums">
                        {formatReadableDate(d.date)} · {d.startTime}–{d.endTime}
                      </p>
                    </div>
                  ))}
                </div>
                <Button onClick={() => void savePlanBatch()} disabled={savingBatch} className="w-full">
                  <Calendar className="w-4 h-4" />
                  {savingBatch ? 'Saving...' : `Add ${planDrafts.length} revision blocks to planner`}
                </Button>
              </div>
            ) : (
              <p className="text-sm text-[#6E706A]">No draft blocks generated.</p>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete examination?"
        message={`Delete "${deleteTarget?.title}" and its syllabus checklist?`}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
