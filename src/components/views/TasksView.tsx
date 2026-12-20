import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  Circle,
  Columns3,
  List,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { apiJson } from '../../lib/firebase.ts';
import type { BootstrapPayload, TaskItem } from '../../types.ts';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  formatReadableDate,
  Modal,
  SectionHeader,
  todayIso,
} from '../ui.tsx';

interface TasksViewProps {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  notify: (text: string, kind?: 'success' | 'error') => void;
  autoOpenCreate?: boolean;
  onConsumeAutoOpen?: () => void;
}

const COLUMNS: { id: TaskItem['status']; label: string; tint: string }[] = [
  { id: 'not_started', label: 'To Do', tint: '#F3F0E8' },
  { id: 'in_progress', label: 'In Progress', tint: 'rgba(255,217,120,0.28)' },
  { id: 'completed', label: 'Completed', tint: 'rgba(188,229,204,0.32)' },
];

const PRIORITY_DOT: Record<TaskItem['priority'], string> = {
  high: '#E8654B',
  medium: '#D97706',
  low: '#8EB8A5',
};

export function TasksView({
  data,
  onRefresh,
  notify,
  autoOpenCreate,
  onConsumeAutoOpen,
}: TasksViewProps) {
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [query, setQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TaskItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TaskItem | null>(null);
  const [saving, setSaving] = useState(false);

  const [draggedId, setDraggedId] = useState<number | null>(null);
  const [dragOverCol, setDragOverCol] = useState<TaskItem['status'] | null>(null);

  const [form, setForm] = useState({
    title: '',
    description: '',
    subjectId: '' as string | number,
    dueDate: '',
    priority: 'medium' as 'high' | 'medium' | 'low',
    estimatedMin: 30,
    status: 'not_started' as TaskItem['status'],
  });

  React.useEffect(() => {
    if (autoOpenCreate) {
      openCreate('not_started');
      onConsumeAutoOpen?.();
    }
  }, [autoOpenCreate]);

  const today = todayIso();
  const subjectById = useMemo(
    () => new Map(data.subjects.map((s) => [s.id, s])),
    [data.subjects],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.tasks
      .filter((t) => {
        if (q && !t.title.toLowerCase().includes(q) && !(t.description ?? '').toLowerCase().includes(q)) {
          return false;
        }
        if (subjectFilter && String(t.subjectId ?? '') !== subjectFilter) return false;
        if (priorityFilter && t.priority !== priorityFilter) return false;
        if (overdueOnly && (t.status === 'completed' || !t.dueDate || t.dueDate >= today)) return false;
        return true;
      })
      .sort((a, b) => (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31'));
  }, [data.tasks, query, subjectFilter, priorityFilter, overdueOnly, today]);

  const openCreate = (initialStatus: TaskItem['status'] = 'not_started') => {
    setEditing(null);
    setForm({
      title: '',
      description: '',
      subjectId: '',
      dueDate: '',
      priority: 'medium',
      estimatedMin: 30,
      status: initialStatus,
    });
    setModalOpen(true);
  };

  const openEdit = (t: TaskItem) => {
    setEditing(t);
    setForm({
      title: t.title,
      description: t.description ?? '',
      subjectId: t.subjectId ?? '',
      dueDate: t.dueDate ?? '',
      priority: t.priority,
      estimatedMin: t.estimatedMin,
      status: t.status,
    });
    setModalOpen(true);
  };

  const saveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    const payload = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      subjectId: form.subjectId ? Number(form.subjectId) : null,
      dueDate: form.dueDate || null,
      priority: form.priority,
      estimatedMin: Number(form.estimatedMin) || 30,
      status: form.status,
    };
    try {
      if (editing) {
        await apiJson(`/api/tasks/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        notify('Task updated.');
      } else {
        await apiJson('/api/tasks', { method: 'POST', body: JSON.stringify(payload) });
        notify('Task added.');
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save task.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (t: TaskItem) => {
    const next = t.status === 'completed' ? 'not_started' : 'completed';
    try {
      await apiJson(`/api/tasks/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      notify(next === 'completed' ? 'Task completed (+15 XP).' : 'Task moved back to To Do.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update task.', 'error');
    }
  };

  const moveCard = async (taskId: number, targetCol: TaskItem['status']) => {
    const targetTask = data.tasks.find((t) => t.id === taskId);
    if (!targetTask || targetTask.status === targetCol) return;
    const colItems = data.tasks.filter((t) => t.status === targetCol && t.id !== taskId);
    const updates = [
      ...colItems.map((item, idx) => ({ id: item.id, status: targetCol, sortOrder: idx })),
      { id: taskId, status: targetCol, sortOrder: colItems.length },
    ];
    try {
      await apiJson('/api/tasks/reorder', {
        method: 'POST',
        body: JSON.stringify({ updates }),
      });
      notify(targetCol === 'completed' ? 'Moved to Completed (+15 XP).' : 'Task status updated.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to move task.', 'error');
      await onRefresh();
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiJson(`/api/tasks/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      notify('Task deleted.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete task.', 'error');
    }
  };

  return (
    <div className="space-y-6 view-enter">
      <SectionHeader
        eyebrow="Assignments"
        title="Tasks"
        description="Organize coursework across To Do, In Progress, and Completed with deadlines, priorities, and drag-and-drop."
        actions={
          <Button onClick={() => openCreate('not_started')}>
            <Plus className="w-4 h-4" /> New task
          </Button>
        }
      />

      {/* Filter & View Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-[#6E706A] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#30332F]/12 rounded-lg"
          />
        </div>
        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-[#30332F]/12 rounded-lg"
        >
          <option value="">All subjects</option>
          {data.subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-[#30332F]/12 rounded-lg"
        >
          <option value="">All priorities</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <button
          onClick={() => setOverdueOnly((v) => !v)}
          className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
            overdueOnly
              ? 'bg-[#DC2626]/10 border-[#DC2626]/30 text-[#B91C1C]'
              : 'bg-white border-[#30332F]/12 text-[#30332F]/75'
          }`}
        >
          Overdue only
        </button>

        <div className="flex items-center gap-1 bg-[#F3F0E8] p-1 rounded-lg border border-[#30332F]/10 ml-auto">
          <button
            onClick={() => setViewMode('kanban')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
              viewMode === 'kanban' ? 'bg-[#30332F] text-[#FAF9F5]' : 'text-[#30332F]/65'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" /> Board
          </button>
          <button
            onClick={() => setViewMode('list')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
              viewMode === 'list' ? 'bg-[#30332F] text-[#FAF9F5]' : 'text-[#30332F]/65'
            }`}
          >
            <List className="w-3.5 h-3.5" /> List
          </button>
        </div>
      </div>

      {data.tasks.length === 0 ? (
        <EmptyState
          icon={<CheckSquare className="w-5 h-5" />}
          title="No tasks yet"
          description="Keep assignments, readings, and revision milestones organized with deadlines and priorities."
          action={<Button onClick={() => openCreate('not_started')}>Create your first task</Button>}
        />
      ) : viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {COLUMNS.map((col) => {
            const colTasks = filtered
              .filter((t) => t.status === col.id)
              .sort((a, b) => a.sortOrder - b.sortOrder);
            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverCol(col.id);
                }}
                onDragLeave={() => setDragOverCol(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverCol(null);
                  const id = draggedId ?? Number(e.dataTransfer.getData('text/plain'));
                  if (id) void moveCard(id, col.id);
                  setDraggedId(null);
                }}
                style={{ backgroundColor: dragOverCol === col.id ? 'rgba(255,128,102,0.1)' : col.tint }}
                className={`rounded-xl border p-4 min-h-[380px] flex flex-col gap-3 transition-colors ${
                  dragOverCol === col.id ? 'border-[#FF8066]' : 'border-[#30332F]/10'
                }`}
              >
                <div className="flex items-center justify-between pb-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-base font-semibold text-[#30332F]">{col.label}</h3>
                    <span className="text-xs font-medium text-[#6E706A] tabular-nums">{colTasks.length}</span>
                  </div>
                  <button
                    onClick={() => openCreate(col.id)}
                    aria-label={`Add task to ${col.label}`}
                    className="p-1 rounded-md text-[#6E706A] hover:text-[#30332F] hover:bg-white/60"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2.5 flex-1">
                  {colTasks.length === 0 ? (
                    <p className="text-xs text-[#6E706A]/70 text-center py-8">Drop tasks here</p>
                  ) : (
                    colTasks.map((t) => {
                      const subj = t.subjectId ? subjectById.get(t.subjectId) : null;
                      const isOverdue = t.status !== 'completed' && t.dueDate && t.dueDate < today;
                      return (
                        <div
                          key={t.id}
                          draggable
                          onDragStart={(e) => {
                            setDraggedId(t.id);
                            e.dataTransfer.setData('text/plain', String(t.id));
                          }}
                          className="p-3.5 rounded-lg bg-white border border-[#30332F]/10 cursor-grab active:cursor-grabbing hover:border-[#30332F]/25 transition-colors space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className={`text-sm font-semibold leading-snug ${t.status === 'completed' ? 'line-through text-[#6E706A]' : 'text-[#30332F]'}`}>
                              {t.title}
                            </p>
                            <button
                              onClick={() => openEdit(t)}
                              aria-label="Edit task"
                              className="text-[#6E706A] hover:text-[#30332F] shrink-0"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {t.description && (
                            <p className="text-xs text-[#6E706A] line-clamp-2">{t.description}</p>
                          )}
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#30332F]/6 text-[11px] tabular-nums">
                            <span className="inline-flex items-center gap-1.5 text-[#30332F]/75 truncate">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: PRIORITY_DOT[t.priority] }}
                              />
                              <span className="truncate">{subj?.name ?? t.priority}</span>
                            </span>
                            <span className={isOverdue ? 'text-[#B91C1C] font-semibold shrink-0' : 'text-[#6E706A] shrink-0'}>
                              {t.dueDate ? formatReadableDate(t.dueDate) : `${t.estimatedMin}m`}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <section className="bg-white rounded-xl border border-[#30332F]/10 divide-y divide-[#30332F]/8">
          {filtered.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#6E706A]">No tasks match your filters.</p>
          ) : (
            filtered.map((t) => {
              const subj = t.subjectId ? subjectById.get(t.subjectId) : null;
              const isOverdue = t.status !== 'completed' && t.dueDate && t.dueDate < today;
              return (
                <div key={t.id} className="p-4 flex items-center justify-between gap-4 hover:bg-[#FAF9F5]/80 transition-colors">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button onClick={() => void toggleStatus(t)} className="mt-0.5 shrink-0" aria-label="Toggle complete">
                      {t.status === 'completed' ? (
                        <CheckCircle2 className="w-5 h-5 text-[#2E7D54]" />
                      ) : (
                        <Circle className="w-5 h-5 text-[#30332F]/30 hover:text-[#FF8066]" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <p className={`text-sm font-semibold ${t.status === 'completed' ? 'line-through text-[#6E706A]' : 'text-[#30332F]'}`}>
                        {t.title}
                      </p>
                      <p className="text-xs text-[#6E706A] mt-0.5 tabular-nums">
                        {subj?.name ?? 'General'} · {t.priority} priority · {t.estimatedMin}m ·{' '}
                        {t.status === 'in_progress' ? 'In Progress' : t.status === 'completed' ? 'Completed' : 'To Do'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className={`text-xs font-medium tabular-nums hidden sm:inline ${isOverdue ? 'text-[#B91C1C]' : 'text-[#6E706A]'}`}>
                      {t.dueDate ? (isOverdue ? `Overdue · ${formatReadableDate(t.dueDate)}` : formatReadableDate(t.dueDate)) : 'No date'}
                    </span>
                    <button onClick={() => openEdit(t)} aria-label="Edit task" className="p-1.5 text-[#6E706A] hover:text-[#30332F]">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button onClick={() => setDeleteTarget(t)} aria-label="Delete task" className="p-1.5 text-[#6E706A] hover:text-[#B91C1C]">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </section>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit task' : 'Add task'}>
        <form onSubmit={saveTask} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Task title</label>
            <input
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              required
              placeholder="e.g. Finish lab report draft"
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Details (optional)</label>
            <textarea
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              rows={2}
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
              <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Due date</label>
              <input
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Priority</label>
              <select
                value={form.priority}
                onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value as 'high' | 'medium' | 'low' }))}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
              >
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Estimate (min)</label>
              <input
                type="number"
                min={5}
                max={1440}
                value={form.estimatedMin}
                onChange={(e) => setForm((f) => ({ ...f, estimatedMin: Number(e.target.value) || 30 }))}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#30332F]/80 mb-1">Column</label>
              <select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as TaskItem['status'] }))}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
              >
                <option value="not_started">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : editing ? 'Save changes' : 'Create task'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete task?"
        message={`Remove "${deleteTarget?.title}" permanently?`}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
