import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Circle,
  FileText,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { apiJson } from '../../lib/firebase.ts';
import type { BootstrapPayload, Subject } from '../../types.ts';
import {
  Button,
  ConfirmDialog,
  daysUntil,
  EmptyState,
  formatMinutes,
  formatReadableDate,
  Modal,
  SectionHeader,
  SUBJECT_COLORS,
} from '../ui.tsx';

interface SubjectsViewProps {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  notify: (text: string, kind?: 'success' | 'error') => void;
  autoOpenCreate?: boolean;
  onConsumeAutoOpen?: () => void;
}

const emptyForm = {
  name: '',
  description: '',
  color: '#FF8066',
  weeklyTargetHours: 3,
  difficulty: 'medium' as 'easy' | 'medium' | 'hard',
  confidenceLevel: 3,
  selfReportedFlag: 'balanced' as 'strength' | 'balanced' | 'needs_focus',
};

export function SubjectsView({
  data,
  onRefresh,
  notify,
  autoOpenCreate,
  onConsumeAutoOpen,
}: SubjectsViewProps) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(Boolean(autoOpenCreate));
  const [editing, setEditing] = useState<Subject | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Subject | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [topicTitle, setTopicTitle] = useState('');
  const [chapterTitle, setChapterTitle] = useState('');
  const [topicDifficulty, setTopicDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [addingTopic, setAddingTopic] = useState(false);

  React.useEffect(() => {
    if (autoOpenCreate) {
      openCreate();
      onConsumeAutoOpen?.();
    }
  }, [autoOpenCreate]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setModalOpen(true);
  };

  const openEdit = (subj: Subject) => {
    setEditing(subj);
    setForm({
      name: subj.name,
      description: subj.description ?? '',
      color: subj.color,
      weeklyTargetHours: Number(subj.weeklyTargetHours) || 3,
      difficulty: subj.difficulty,
      confidenceLevel: subj.confidenceLevel,
      selfReportedFlag: subj.selfReportedFlag,
    });
    setModalOpen(true);
  };

  const saveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await apiJson(`/api/subjects/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        notify('Subject updated.');
      } else {
        await apiJson('/api/subjects', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        notify('Subject created.');
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save subject.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiJson(`/api/subjects/${deleteTarget.id}`, { method: 'DELETE' });
      if (selectedId === deleteTarget.id) setSelectedId(null);
      setDeleteTarget(null);
      notify('Subject deleted.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete subject.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const addTopic = async (e: React.FormEvent, subjectId: number) => {
    e.preventDefault();
    if (!topicTitle.trim()) return;
    setAddingTopic(true);
    try {
      await apiJson(`/api/subjects/${subjectId}/topics`, {
        method: 'POST',
        body: JSON.stringify({
          chapterTitle: chapterTitle.trim() || null,
          topicTitle: topicTitle.trim(),
          difficulty: topicDifficulty,
        }),
      });
      setTopicTitle('');
      setChapterTitle('');
      notify('Topic added.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to add topic.', 'error');
    } finally {
      setAddingTopic(false);
    }
  };

  const toggleTopic = async (id: number, current: boolean) => {
    try {
      await apiJson(`/api/topics/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted: !current }),
      });
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update topic.', 'error');
    }
  };

  const deleteTopic = async (id: number) => {
    try {
      await apiJson(`/api/topics/${id}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete topic.', 'error');
    }
  };

  const selected = selectedId ? data.subjects.find((s) => s.id === selectedId) : null;

  if (selected) {
    const subjTopics = data.topics.filter((t) => t.subjectId === selected.id);
    const subjTasks = data.tasks.filter((t) => t.subjectId === selected.id);
    const subjNotes = data.notes.filter((n) => n.subjectId === selected.id);
    const subjSessions = data.sessions.filter((s) => s.subjectId === selected.id);
    const subjExams = data.examinations.filter((e) => e.subjectId === selected.id);
    const completedTopics = subjTopics.filter((t) => t.isCompleted).length;
    const progressPct = subjTopics.length > 0 ? Math.round((completedTopics / subjTopics.length) * 100) : 0;
    const loggedMin = subjSessions.reduce((acc, s) => acc + (s.actualDurationMin || 0), 0);

    return (
      <div className="space-y-6 view-enter">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={() => setSelectedId(null)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6E706A] hover:text-[#30332F]"
          >
            <ArrowLeft className="w-4 h-4" />
            All subjects
          </button>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => openEdit(selected)}>
              <Pencil className="w-3.5 h-3.5" /> Edit
            </Button>
            <Button variant="danger" size="sm" onClick={() => setDeleteTarget(selected)}>
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </Button>
          </div>
        </div>

        {/* Distinct Tinted Subject Header Band */}
        <section
          className="rounded-xl border border-[#30332F]/10 p-6 sm:p-8"
          style={{ backgroundColor: `${selected.color}24` }}
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="flex items-start gap-4">
              <div
                className="w-14 h-14 rounded-lg flex items-center justify-center font-display text-2xl font-semibold text-[#30332F] shrink-0"
                style={{ backgroundColor: selected.color }}
              >
                {selected.name.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#30332F] tracking-tight">
                  {selected.name}
                </h2>
                {selected.description && (
                  <p className="text-sm text-[#30332F]/75 mt-1.5 max-w-2xl">{selected.description}</p>
                )}
                <p className="text-xs text-[#30332F]/65 mt-2 tabular-nums">
                  {selected.weeklyTargetHours}h/week target · {selected.difficulty} · Confidence {selected.confidenceLevel}/5
                </p>
              </div>
            </div>
            <div className="flex items-center gap-8 text-right shrink-0">
              <div>
                <p className="text-xs text-[#30332F]/60">Logged time</p>
                <p className="font-display text-2xl font-semibold text-[#30332F] tabular-nums">{formatMinutes(loggedMin)}</p>
              </div>
              <div>
                <p className="text-xs text-[#30332F]/60">Syllabus done</p>
                <p className="font-display text-2xl font-semibold text-[#30332F] tabular-nums">
                  {completedTopics}/{subjTopics.length}
                </p>
              </div>
            </div>
          </div>
          <div className="mt-6 h-2 rounded-full bg-white/70 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${progressPct}%`, backgroundColor: '#30332F' }}
            />
          </div>
        </section>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
          <section className="xl:col-span-2 space-y-4">
            <h3 className="font-display text-xl font-semibold text-[#30332F] pb-2 border-b border-[#30332F]/12">
              Chapters &amp; syllabus topics
            </h3>
            <form onSubmit={(e) => addTopic(e, selected.id)} className="grid sm:grid-cols-12 gap-2">
              <input
                value={chapterTitle}
                onChange={(e) => setChapterTitle(e.target.value)}
                placeholder="Chapter (optional)"
                className="sm:col-span-3 px-3 py-2 text-sm bg-white border border-[#30332F]/12 rounded-lg"
              />
              <input
                value={topicTitle}
                onChange={(e) => setTopicTitle(e.target.value)}
                placeholder="Add topic name..."
                required
                className="sm:col-span-5 px-3 py-2 text-sm bg-white border border-[#30332F]/12 rounded-lg"
              />
              <select
                value={topicDifficulty}
                onChange={(e) => setTopicDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}
                className="sm:col-span-2 px-2.5 py-2 text-sm bg-white border border-[#30332F]/12 rounded-lg"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
              <Button type="submit" size="sm" disabled={addingTopic} className="sm:col-span-2">
                <Plus className="w-3.5 h-3.5" /> Add
              </Button>
            </form>

            {subjTopics.length === 0 ? (
              <p className="text-sm text-[#6E706A] py-8 text-center bg-[#F3F0E8]/60 rounded-xl">
                No syllabus topics added yet.
              </p>
            ) : (
              <div className="divide-y divide-[#30332F]/10 bg-white rounded-xl border border-[#30332F]/10 px-4">
                {subjTopics.map((t) => (
                  <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                    <button
                      onClick={() => toggleTopic(t.id, t.isCompleted)}
                      className="flex items-center gap-3 text-left min-w-0 flex-1"
                    >
                      {t.isCompleted ? (
                        <CheckCircle2 className="w-5 h-5 text-[#2E7D54] shrink-0" />
                      ) : (
                        <Circle className="w-5 h-5 text-[#30332F]/30 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className={`text-sm font-medium truncate ${t.isCompleted ? 'line-through text-[#6E706A]' : 'text-[#30332F]'}`}>
                          {t.topicTitle}
                        </p>
                        <p className="text-xs text-[#6E706A]">
                          {t.chapterTitle ? `${t.chapterTitle} · ` : ''}
                          {t.difficulty}
                        </p>
                      </div>
                    </button>
                    <button
                      onClick={() => deleteTopic(t.id)}
                      aria-label={`Delete ${t.topicTitle}`}
                      className="p-1.5 text-[#6E706A] hover:text-[#B91C1C]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="space-y-6">
            <section className="space-y-2.5">
              <h4 className="font-display text-lg font-semibold text-[#30332F] pb-1.5 border-b border-[#30332F]/12">
                Tasks ({subjTasks.length})
              </h4>
              {subjTasks.length === 0 ? (
                <p className="text-xs text-[#6E706A]">No tasks linked yet.</p>
              ) : (
                <ul className="divide-y divide-[#30332F]/8">
                  {subjTasks.slice(0, 6).map((tk) => (
                    <li key={tk.id} className="py-2 text-sm flex items-center justify-between gap-2">
                      <span className={`truncate ${tk.status === 'completed' ? 'line-through text-[#6E706A]' : 'text-[#30332F]'}`}>
                        {tk.title}
                      </span>
                      <span className="text-xs text-[#6E706A] shrink-0 tabular-nums">
                        {tk.dueDate ? formatReadableDate(tk.dueDate) : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-2.5">
              <h4 className="font-display text-lg font-semibold text-[#30332F] pb-1.5 border-b border-[#30332F]/12">
                Notes ({subjNotes.length})
              </h4>
              {subjNotes.length === 0 ? (
                <p className="text-xs text-[#6E706A]">No notes linked yet.</p>
              ) : (
                <ul className="divide-y divide-[#30332F]/8">
                  {subjNotes.slice(0, 5).map((n) => (
                    <li key={n.id} className="py-2 text-sm text-[#30332F] flex items-center gap-2 truncate">
                      <FileText className="w-3.5 h-3.5 text-[#6E706A] shrink-0" />
                      <span className="truncate">{n.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-2.5">
              <h4 className="font-display text-lg font-semibold text-[#30332F] pb-1.5 border-b border-[#30332F]/12">
                Exams ({subjExams.length})
              </h4>
              {subjExams.length === 0 ? (
                <p className="text-xs text-[#6E706A]">No exams linked yet.</p>
              ) : (
                <ul className="divide-y divide-[#30332F]/8">
                  {subjExams.map((ex) => (
                    <li key={ex.id} className="py-2 text-sm flex justify-between gap-2">
                      <span className="truncate text-[#30332F]">{ex.title}</span>
                      <span className="text-xs text-[#6E706A] tabular-nums shrink-0">
                        {formatReadableDate(ex.examDate)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>

        <SubjectModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          form={form}
          setForm={setForm}
          editing={Boolean(editing)}
          saving={saving}
          onSubmit={saveSubject}
        />
        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title="Delete subject?"
          message={`Deleting "${deleteTarget?.name}" removes its syllabus topics. Linked notes and tasks will stay in your workspace.`}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
          loading={deleting}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 view-enter">
      <SectionHeader
        eyebrow="Courses"
        title="My Subjects"
        description="Each subject carries its own visual identity, syllabus checklist, study hours, tasks, and linked notes."
        actions={
          <Button onClick={openCreate}>
            <Plus className="w-4 h-4" /> New subject
          </Button>
        }
      />

      {data.subjects.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="w-5 h-5" />}
          title="No subjects yet"
          description="Add the courses or exams you are studying for to organize topics, tasks, notes, and focus sessions."
          action={<Button onClick={openCreate}>Add your first subject</Button>}
        />
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
          {data.subjects.map((subj) => {
            const topics = data.topics.filter((t) => t.subjectId === subj.id);
            const done = topics.filter((t) => t.isCompleted).length;
            const pct = topics.length > 0 ? Math.round((done / topics.length) * 100) : 0;
            const pendingTasks = data.tasks.filter(
              (t) => t.subjectId === subj.id && t.status !== 'completed',
            ).length;
            const relatedNotes = data.notes.filter((n) => n.subjectId === subj.id).length;
            const loggedMin = data.sessions
              .filter((s) => s.subjectId === subj.id)
              .reduce((acc, s) => acc + (s.actualDurationMin || 0), 0);
            const nextExam = data.examinations
              .filter((e) => e.subjectId === subj.id && e.status !== 'completed' && daysUntil(e.examDate) >= 0)
              .sort((a, b) => a.examDate.localeCompare(b.examDate))[0];

            return (
              <div
                key={subj.id}
                className="group bg-white rounded-xl border border-[#30332F]/10 overflow-hidden hover:border-[#30332F]/28 transition-colors flex flex-col"
              >
                {/* Distinct editorial color identity strip */}
                <div
                  className="px-5 py-4 flex items-start justify-between gap-3"
                  style={{ backgroundColor: `${subj.color}2A` }}
                >
                  <button
                    onClick={() => setSelectedId(subj.id)}
                    className="flex items-center gap-3 text-left min-w-0"
                  >
                    <span
                      className="w-10 h-10 rounded-lg flex items-center justify-center font-display text-lg font-semibold text-[#30332F] shrink-0"
                      style={{ backgroundColor: subj.color }}
                    >
                      {subj.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-display text-lg font-semibold text-[#30332F] truncate">
                        {subj.name}
                      </h3>
                      <p className="text-[11px] text-[#30332F]/65 tabular-nums">
                        {subj.weeklyTargetHours}h/wk · {subj.difficulty}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => openEdit(subj)}
                      aria-label={`Edit ${subj.name}`}
                      className="p-1.5 rounded-lg text-[#30332F]/50 hover:text-[#30332F] hover:bg-white/60"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setDeleteTarget(subj)}
                      aria-label={`Delete ${subj.name}`}
                      className="p-1.5 rounded-lg text-[#30332F]/50 hover:text-[#B91C1C] hover:bg-white/60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Body stats & progress */}
                <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                  <div className="grid grid-cols-3 gap-3 text-left tabular-nums">
                    <div>
                      <p className="text-[11px] text-[#6E706A]">Studied</p>
                      <p className="text-sm font-semibold text-[#30332F] mt-0.5">{formatMinutes(loggedMin)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#6E706A]">Open tasks</p>
                      <p className="text-sm font-semibold text-[#30332F] mt-0.5">{pendingTasks}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#6E706A]">Notes</p>
                      <p className="text-sm font-semibold text-[#30332F] mt-0.5">{relatedNotes}</p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <div className="flex justify-between text-xs text-[#6E706A] mb-1.5 tabular-nums">
                        <span>Syllabus</span>
                        <span>
                          {done}/{topics.length} ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#ECE8DE] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${pct}%`, backgroundColor: subj.color }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-[#30332F]/8">
                      <span className="text-xs text-[#6E706A] tabular-nums">
                        {nextExam ? `Exam in ${daysUntil(nextExam.examDate)}d` : `Confidence ${subj.confidenceLevel}/5`}
                      </span>
                      <button
                        onClick={() => setSelectedId(subj.id)}
                        className="text-xs font-semibold text-[#30332F] hover:text-[#E8654B] inline-flex items-center gap-1 transition-colors"
                      >
                        Open <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SubjectModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        form={form}
        setForm={setForm}
        editing={Boolean(editing)}
        saving={saving}
        onSubmit={saveSubject}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete subject?"
        message={`Deleting "${deleteTarget?.name}" removes its syllabus topics. Linked notes and tasks will stay in your workspace.`}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
        loading={deleting}
      />
    </div>
  );
}

function SubjectModal({
  open,
  onClose,
  form,
  setForm,
  editing,
  saving,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  form: typeof emptyForm;
  setForm: React.Dispatch<React.SetStateAction<typeof emptyForm>>;
  editing: boolean;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Edit subject' : 'New subject'}>
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Subject name</label>
          <input
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="e.g. Organic Chemistry"
            required
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Description (optional)</label>
          <textarea
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            rows={2}
            placeholder="Instructor, course code, or focus notes..."
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#30332F]/80 mb-1.5">Subject colour</label>
          <div className="flex flex-wrap gap-2">
            {SUBJECT_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => setForm((f) => ({ ...f, color: c.hex }))}
                title={c.label}
                className={`w-7 h-7 rounded-md border-2 transition-transform ${
                  form.color === c.hex ? 'border-[#30332F] scale-110' : 'border-transparent'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Weekly target (hrs)</label>
            <input
              type="number"
              min={0.5}
              max={50}
              step={0.5}
              value={form.weeklyTargetHours}
              onChange={(e) => setForm((f) => ({ ...f, weeklyTargetHours: Number(e.target.value) || 1 }))}
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Difficulty</label>
            <select
              value={form.difficulty}
              onChange={(e) => setForm((f) => ({ ...f, difficulty: e.target.value as 'easy' | 'medium' | 'hard' }))}
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Self-rating</label>
            <select
              value={form.selfReportedFlag}
              onChange={(e) =>
                setForm((f) => ({ ...f, selfReportedFlag: e.target.value as 'strength' | 'balanced' | 'needs_focus' }))
              }
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
            >
              <option value="strength">Strength</option>
              <option value="balanced">Balanced</option>
              <option value="needs_focus">Needs focus</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Confidence (1–5)</label>
            <input
              type="number"
              min={1}
              max={5}
              value={form.confidenceLevel}
              onChange={(e) => setForm((f) => ({ ...f, confidenceLevel: Math.min(5, Math.max(1, Number(e.target.value) || 3)) }))}
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg tabular-nums"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving...' : editing ? 'Save changes' : 'Create subject'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
