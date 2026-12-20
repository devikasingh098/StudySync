import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Download,
  FileText,
  Flag,
  Heading2,
  Italic,
  List,
  ListOrdered,
  Paperclip,
  Pin,
  Plus,
  Quote,
  Save,
  Search,
  Sparkles,
  Star,
  Trash2,
  Underline,
} from 'lucide-react';
import { apiJson, authFetch } from '../../lib/firebase.ts';
import type { BootstrapPayload, NoteAttachmentMeta, NoteItem } from '../../types.ts';
import { AiBadge, Button, ConfirmDialog, EmptyState, formatBytes, SectionHeader } from '../ui.tsx';

interface NotesViewProps {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  notify: (text: string, kind?: 'success' | 'error') => void;
  autoOpenCreate?: boolean;
  onConsumeAutoOpen?: () => void;
  onReportAi: (target: {
    targetType: 'note_summary';
    targetId: string;
    originalExcerpt: string;
  }) => void;
}

export function NotesView({
  data,
  onRefresh,
  notify,
  autoOpenCreate,
  onConsumeAutoOpen,
  onReportAi,
}: NotesViewProps) {
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [activeId, setActiveId] = useState<number | null>(data.notes[0]?.id ?? null);

  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [extractingId, setExtractingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NoteItem | null>(null);

  const [aiTab, setAiTab] = useState<'summary' | 'flashcards' | 'quiz' | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState<{
    summary: string;
    keyPoints: string[];
    revisionNotes: string;
    sources: { title: string; status: string }[];
  } | null>(null);
  const [cardDraft, setCardDraft] = useState<{ front: string; back: string; hint?: string }[]>([]);
  const [quizDraft, setQuizDraft] = useState<{
    title: string;
    questions: { prompt: string; options: string[]; correctIndex: number; explanation: string }[];
  } | null>(null);

  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeNote = activeId ? data.notes.find((n) => n.id === activeId) ?? null : null;

  useEffect(() => {
    if (autoOpenCreate) {
      void createNote();
      onConsumeAutoOpen?.();
    }
  }, [autoOpenCreate]);

  useEffect(() => {
    if (activeNote) {
      setTitle(activeNote.title);
      setSubjectId(activeNote.subjectId ? String(activeNote.subjectId) : '');
      if (editorRef.current && editorRef.current.innerHTML !== activeNote.contentHtml) {
        editorRef.current.innerHTML = activeNote.contentHtml || '';
      }
      setAiTab(null);
      setSummaryDraft(null);
      setCardDraft([]);
      setQuizDraft(null);
    } else if (data.notes.length > 0 && !activeId) {
      setActiveId(data.notes[0].id);
    }
  }, [activeNote?.id]);

  const filteredNotes = data.notes.filter((n) => {
    if (subjectFilter && String(n.subjectId ?? '') !== subjectFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return n.title.toLowerCase().includes(q) || n.plainText.toLowerCase().includes(q);
    }
    return true;
  });

  const createNote = async () => {
    try {
      const res = await apiJson<{ note: NoteItem }>('/api/notes', {
        method: 'POST',
        body: JSON.stringify({
          title: 'Untitled note',
          subjectId: subjectFilter ? Number(subjectFilter) : null,
          contentHtml: '<p></p>',
        }),
      });
      await onRefresh();
      setActiveId(res.note.id);
      notify('Note created.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create note.', 'error');
    }
  };

  const saveNote = async () => {
    if (!activeNote) return;
    setSaving(true);
    try {
      await apiJson(`/api/notes/${activeNote.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: title.trim() || 'Untitled note',
          subjectId: subjectId ? Number(subjectId) : null,
          contentHtml: editorRef.current?.innerHTML ?? '',
          aiEdited: activeNote.isAiGenerated ? true : activeNote.aiEdited,
        }),
      });
      notify('Note saved.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save note.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleFlag = async (field: 'isPinned' | 'isFavorite') => {
    if (!activeNote) return;
    try {
      await apiJson(`/api/notes/${activeNote.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: !activeNote[field] }),
      });
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update note.', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiJson(`/api/notes/${deleteTarget.id}`, { method: 'DELETE' });
      const next = data.notes.find((n) => n.id !== deleteTarget.id);
      setActiveId(next?.id ?? null);
      setDeleteTarget(null);
      notify('Note deleted.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete note.', 'error');
    }
  };

  const execCmd = (cmd: string, val?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, val);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeNote) return;
    if (file.size > 5 * 1024 * 1024) {
      notify('Files must be 5 MB or smaller.', 'error');
      return;
    }
    setUploading(true);
    try {
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      await apiJson(`/api/notes/${activeNote.id}/attachments`, {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          contentBase64: base64,
        }),
      });
      notify(`Uploaded ${file.name}.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const downloadAttachment = async (att: NoteAttachmentMeta) => {
    try {
      const res = await authFetch(`/api/attachments/${att.id}/download`);
      if (!res.ok) throw new Error('Download failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to download file.', 'error');
    }
  };

  const deleteAttachment = async (attId: number) => {
    try {
      await apiJson(`/api/attachments/${attId}`, { method: 'DELETE' });
      notify('Attachment removed.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete attachment.', 'error');
    }
  };

  const extractWithAi = async (attId: number) => {
    setExtractingId(attId);
    try {
      await apiJson(`/api/attachments/${attId}/extract`, { method: 'POST' });
      notify('Text extracted with AI — please review for accuracy.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Extraction failed.', 'error');
    } finally {
      setExtractingId(null);
    }
  };

  const runSummarize = async () => {
    if (!activeNote) return;
    setAiTab('summary');
    setAiBusy(true);
    try {
      const res = await apiJson<{
        draft: { summary: string; keyPoints: string[]; revisionNotes: string };
        sources: { title: string; status: string }[];
      }>(`/api/ai/notes/${activeNote.id}/summarize`, { method: 'POST' });
      setSummaryDraft({ ...res.draft, sources: res.sources });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to summarize note.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const saveSummary = async () => {
    if (!activeNote || !summaryDraft) return;
    try {
      await apiJson(`/api/notes/${activeNote.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          aiSummary: `${summaryDraft.summary}\n\n${summaryDraft.revisionNotes}`.trim(),
          keyPointsJson: summaryDraft.keyPoints,
          isAiGenerated: true,
        }),
      });
      notify('Summary saved to note.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save summary.', 'error');
    }
  };

  const runFlashcards = async () => {
    if (!activeNote) return;
    setAiTab('flashcards');
    setAiBusy(true);
    try {
      const res = await apiJson<{ cards: { front: string; back: string; hint?: string }[] }>(
        `/api/ai/notes/${activeNote.id}/flashcards`,
        { method: 'POST', body: JSON.stringify({ count: 6 }) },
      );
      setCardDraft(res.cards);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to generate flashcards.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const saveCardsAsDeck = async () => {
    if (!activeNote || cardDraft.length === 0) return;
    try {
      await apiJson('/api/decks', {
        method: 'POST',
        body: JSON.stringify({
          title: `${activeNote.title} cards`,
          subjectId: activeNote.subjectId,
          noteId: activeNote.id,
          cards: cardDraft.map((c) => ({ ...c, isAiGenerated: true })),
        }),
      });
      setCardDraft([]);
      notify('Saved flashcard deck in Flashcards.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save deck.', 'error');
    }
  };

  const runQuiz = async () => {
    if (!activeNote) return;
    setAiTab('quiz');
    setAiBusy(true);
    try {
      const res = await apiJson<{
        title: string;
        questions: { prompt: string; options: string[]; correctIndex: number; explanation: string }[];
      }>(`/api/ai/notes/${activeNote.id}/quiz`, { method: 'POST', body: JSON.stringify({ count: 5 }) });
      setQuizDraft(res);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to generate quiz.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const saveGeneratedQuiz = async () => {
    if (!activeNote || !quizDraft) return;
    try {
      await apiJson('/api/quizzes', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: activeNote.subjectId,
          noteId: activeNote.id,
          title: quizDraft.title || `${activeNote.title} quiz`,
          topic: activeNote.title,
          difficulty: 'medium',
          isAiGenerated: true,
          questions: quizDraft.questions,
        }),
      });
      setQuizDraft(null);
      notify('Saved quiz in Practice & Quizzes.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save quiz.', 'error');
    }
  };

  const noteAttachments = activeNote
    ? data.attachments.filter((a) => a.noteId === activeNote.id)
    : [];

  return (
    <div className="space-y-5 view-enter">
      <SectionHeader
        eyebrow="Reading desk"
        title="Notes & Resources"
        description="Structured rich-text notes with downloadable attachments and editable AI study drafts."
        actions={
          <Button onClick={createNote}>
            <Plus className="w-4 h-4" /> New note
          </Button>
        }
      />

      {data.notes.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-5 h-5" />}
          title="Your notes library is empty"
          description="Write lecture notes, attach PDFs or images, and turn them into summaries, flashcards, or quizzes."
          action={<Button onClick={createNote}>Create your first note</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Index Sidebar */}
          <aside className="lg:col-span-4 xl:col-span-3 bg-[#F3F0E8]/70 rounded-xl border border-[#30332F]/10 p-3.5 space-y-3 lg:max-h-[760px] flex flex-col">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6E706A] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search notes..."
                className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-[#30332F]/12 rounded-lg focus:outline-none focus:border-[#FF8066]/60"
              />
            </div>
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#30332F]/12 rounded-lg focus:outline-none focus:border-[#FF8066]/60"
            >
              <option value="">All subjects</option>
              {data.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <div className="space-y-1.5 overflow-y-auto flex-1 pr-0.5">
              {filteredNotes.length === 0 ? (
                <p className="text-xs text-[#6E706A] px-2 py-4 text-center">No matching notes.</p>
              ) : (
                filteredNotes.map((n) => {
                  const subj = data.subjects.find((s) => s.id === n.subjectId);
                  const active = activeId === n.id;
                  return (
                    <button
                      key={n.id}
                      onClick={() => setActiveId(n.id)}
                      className={`w-full text-left p-3 rounded-lg border transition-colors ${
                        active
                          ? 'bg-white border-[#30332F]/18 shadow-sm'
                          : 'bg-transparent border-transparent hover:bg-white/60'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        {subj && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: subj.color || '#FF8066' }}
                          />
                        )}
                        <p className="text-sm font-semibold text-[#30332F] truncate flex-1">{n.title}</p>
                        {n.isPinned && <Pin className="w-3 h-3 text-[#FF8066] shrink-0" />}
                        {n.isFavorite && <Star className="w-3 h-3 text-[#C28600] fill-[#FFD978] shrink-0" />}
                      </div>
                      <p className="text-xs text-[#6E706A] truncate mt-1">
                        {n.plainText ? n.plainText.slice(0, 68) : 'Empty note'}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Editorial Writing Desk */}
          {activeNote && (
            <section className="lg:col-span-8 xl:col-span-9 space-y-5">
              <div className="bg-white rounded-xl border border-[#30332F]/10 p-5 sm:p-7 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Note title"
                    className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#30332F] flex-1 min-w-[200px] bg-transparent outline-none"
                  />
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => void toggleFlag('isPinned')}
                      aria-label="Pin note"
                      className={`p-2 rounded-lg transition-colors ${
                        activeNote.isPinned ? 'bg-[#FF8066]/14 text-[#E8654B]' : 'text-[#6E706A] hover:bg-[#F3F0E8]'
                      }`}
                    >
                      <Pin className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => void toggleFlag('isFavorite')}
                      aria-label="Favorite note"
                      className={`p-2 rounded-lg transition-colors ${
                        activeNote.isFavorite ? 'bg-[#FFD978]/40 text-[#8A6200]' : 'text-[#6E706A] hover:bg-[#F3F0E8]'
                      }`}
                    >
                      <Star className="w-4 h-4" />
                    </button>
                    <Button size="sm" variant="dark" onClick={() => void saveNote()} disabled={saving}>
                      <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save'}
                    </Button>
                    <button
                      onClick={() => setDeleteTarget(activeNote)}
                      aria-label="Delete note"
                      className="p-2 rounded-lg text-[#6E706A] hover:text-[#B91C1C] hover:bg-[#F3F0E8] transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#30332F]/8">
                  <select
                    value={subjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg"
                  >
                    <option value="">No subject assigned</option>
                    {data.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  {activeNote.isAiGenerated && <AiBadge edited={activeNote.aiEdited} />}
                </div>

                {/* Formatting Toolbar */}
                <div className="flex flex-wrap items-center gap-0.5 bg-[#FAF9F5] p-1 rounded-lg border border-[#30332F]/8 w-fit">
                  {[
                    { icon: Heading2, label: 'Heading', onClick: () => execCmd('formatBlock', '<h2>') },
                    { icon: Bold, label: 'Bold', onClick: () => execCmd('bold') },
                    { icon: Italic, label: 'Italic', onClick: () => execCmd('italic') },
                    { icon: Underline, label: 'Underline', onClick: () => execCmd('underline') },
                    { icon: List, label: 'Bullet list', onClick: () => execCmd('insertUnorderedList') },
                    { icon: ListOrdered, label: 'Numbered list', onClick: () => execCmd('insertOrderedList') },
                    { icon: Quote, label: 'Quote', onClick: () => execCmd('formatBlock', '<blockquote>') },
                  ].map((b) => (
                    <button
                      key={b.label}
                      type="button"
                      onClick={b.onClick}
                      title={b.label}
                      className="p-2 rounded-md hover:bg-white text-[#30332F]/75 hover:text-[#30332F] transition-colors"
                    >
                      <b.icon className="w-4 h-4" />
                    </button>
                  ))}
                </div>

                <div
                  ref={editorRef}
                  contentEditable
                  suppressContentEditableWarning
                  className="note-editor min-h-[280px] p-5 rounded-lg bg-[#FAF9F5]/65 border border-[#30332F]/10 outline-none focus:border-[#FF8066]/55 text-[15px] leading-[1.7] text-[#30332F]"
                />

                {activeNote.aiSummary && (
                  <div className="p-4 rounded-xl bg-[#BCE5CC]/26 border border-[#30332F]/10 space-y-2">
                    <div className="flex items-center justify-between">
                      <AiBadge />
                      <button
                        onClick={() =>
                          onReportAi({
                            targetType: 'note_summary',
                            targetId: String(activeNote.id),
                            originalExcerpt: activeNote.aiSummary ?? '',
                          })
                        }
                        className="text-xs text-[#6E706A] hover:text-[#B91C1C] inline-flex items-center gap-1"
                      >
                        <Flag className="w-3 h-3" /> Report
                      </button>
                    </div>
                    <p className="text-sm whitespace-pre-wrap text-[#30332F]/85 leading-relaxed">
                      {activeNote.aiSummary}
                    </p>
                  </div>
                )}

                {/* Attachments */}
                <div className="pt-4 border-t border-[#30332F]/8 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[#6E706A]">
                      Attachments ({noteAttachments.length}/5)
                    </h4>
                    <div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.docx,.pptx"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={uploading || noteAttachments.length >= 5}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                        {uploading ? 'Uploading...' : 'Attach file'}
                      </Button>
                    </div>
                  </div>
                  {noteAttachments.length > 0 && (
                    <div className="divide-y divide-[#30332F]/8 border border-[#30332F]/10 rounded-lg overflow-hidden bg-[#FAF9F5]/60">
                      {noteAttachments.map((att) => (
                        <div
                          key={att.id}
                          className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-[#30332F] truncate">{att.fileName}</p>
                            <p className="text-[#6E706A] tabular-nums mt-0.5">
                              {formatBytes(att.sizeBytes)} ·{' '}
                              {att.extractionStatus === 'processed'
                                ? 'Text extracted'
                                : att.extractionStatus === 'needs_multimodal'
                                  ? 'Needs AI extraction to read'
                                  : att.extractionStatus}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {att.extractionStatus === 'needs_multimodal' && data.aiAvailable && (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={extractingId === att.id}
                                onClick={() => void extractWithAi(att.id)}
                              >
                                <Sparkles className="w-3 h-3 text-[#FF8066]" />
                                {extractingId === att.id ? 'Reading...' : 'Extract with AI'}
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={() => void downloadAttachment(att)}>
                              <Download className="w-3.5 h-3.5" />
                            </Button>
                            <button
                              onClick={() => void deleteAttachment(att.id)}
                              aria-label="Delete attachment"
                              className="p-1.5 text-[#6E706A] hover:text-[#B91C1C]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* AI Notes Assistant Band */}
              <div className="bg-[#FFD978]/26 rounded-xl border border-[#30332F]/10 p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="font-display text-lg font-semibold text-[#30332F]">
                      AI Notes Assistant
                    </h4>
                    <p className="text-xs text-[#30332F]/70 mt-0.5">
                      Review and edit drafts before saving. Grounded in this note and its extracted attachments only.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" disabled={!data.aiAvailable || aiBusy} onClick={() => void runSummarize()}>
                      <Sparkles className="w-3.5 h-3.5 text-[#FF8066]" /> Summarize
                    </Button>
                    <Button size="sm" variant="secondary" disabled={!data.aiAvailable || aiBusy} onClick={() => void runFlashcards()}>
                      Flashcards
                    </Button>
                    <Button size="sm" variant="secondary" disabled={!data.aiAvailable || aiBusy} onClick={() => void runQuiz()}>
                      Quiz
                    </Button>
                  </div>
                </div>

                {aiBusy && <p className="text-xs text-[#30332F]/70">Generating draft from your note...</p>}

                {aiTab === 'summary' && summaryDraft && !aiBusy && (
                  <div className="space-y-3 p-4 rounded-lg bg-white border border-[#30332F]/10">
                    <AiBadge />
                    <textarea
                      value={summaryDraft.summary}
                      onChange={(e) => setSummaryDraft((s) => (s ? { ...s, summary: e.target.value } : s))}
                      rows={3}
                      className="w-full p-2.5 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg"
                    />
                    <div className="text-xs text-[#30332F]/80">
                      <p className="font-semibold mb-1.5">Key points</p>
                      <ul className="list-disc list-inside space-y-1">
                        {summaryDraft.keyPoints.map((kp, i) => (
                          <li key={i}>{kp}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setSummaryDraft(null)}>
                        Dismiss
                      </Button>
                      <Button size="sm" onClick={() => void saveSummary()}>
                        Save summary to note
                      </Button>
                    </div>
                  </div>
                )}

                {aiTab === 'flashcards' && cardDraft.length > 0 && !aiBusy && (
                  <div className="space-y-3 p-4 rounded-lg bg-white border border-[#30332F]/10">
                    <AiBadge />
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {cardDraft.map((c, idx) => (
                        <div key={idx} className="p-2.5 bg-[#FAF9F5] rounded-lg border border-[#30332F]/8 grid sm:grid-cols-2 gap-2">
                          <input
                            value={c.front}
                            onChange={(e) =>
                              setCardDraft((prev) => prev.map((r, i) => (i === idx ? { ...r, front: e.target.value } : r)))
                            }
                            className="text-xs px-2.5 py-1.5 bg-white border border-[#30332F]/10 rounded-md"
                          />
                          <input
                            value={c.back}
                            onChange={(e) =>
                              setCardDraft((prev) => prev.map((r, i) => (i === idx ? { ...r, back: e.target.value } : r)))
                            }
                            className="text-xs px-2.5 py-1.5 bg-white border border-[#30332F]/10 rounded-md"
                          />
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setCardDraft([])}>
                        Discard
                      </Button>
                      <Button size="sm" onClick={() => void saveCardsAsDeck()}>
                        Save {cardDraft.length} cards as deck
                      </Button>
                    </div>
                  </div>
                )}

                {aiTab === 'quiz' && quizDraft && !aiBusy && (
                  <div className="space-y-3 p-4 rounded-lg bg-white border border-[#30332F]/10">
                    <AiBadge />
                    <p className="text-sm font-semibold text-[#30332F]">{quizDraft.title}</p>
                    <p className="text-xs text-[#6E706A]">
                      {quizDraft.questions.length} multiple-choice question(s) ready to save into Practice &amp; Quizzes.
                    </p>
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setQuizDraft(null)}>
                        Discard
                      </Button>
                      <Button size="sm" onClick={() => void saveGeneratedQuiz()}>
                        Save quiz
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete note?"
        message={`Deleting "${deleteTarget?.title}" also removes its attached files.`}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
