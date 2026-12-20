import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  Flag,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiJson } from '../../lib/firebase.ts';
import type { AiConversation, AiMessage, BootstrapPayload } from '../../types.ts';
import { AiBadge, Button, ConfirmDialog, SectionHeader } from '../ui.tsx';

interface StudyBuddyViewProps {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  notify: (text: string, kind?: 'success' | 'error') => void;
  initialPrompt?: string | null;
  onConsumeInitialPrompt?: () => void;
  onReportAi: (target: {
    targetType: 'message';
    targetId: string;
    originalExcerpt: string;
  }) => void;
}

const STARTER_PROMPTS = [
  'Explain this topic in simple terms with an everyday analogy.',
  'Quiz me with 3 short check-in questions based on my notes.',
  'Break this chapter into a clear 3-step revision checklist.',
];

export function StudyBuddyView({
  data,
  onRefresh,
  notify,
  initialPrompt,
  onConsumeInitialPrompt,
  onReportAi,
}: StudyBuddyViewProps) {
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [subjectId, setSubjectId] = useState<string>('');
  const [selectedNoteIds, setSelectedNoteIds] = useState<number[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [editingMsgId, setEditingMsgId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [regenId, setRegenId] = useState<number | null>(null);
  const [deleteConv, setDeleteConv] = useState<AiConversation | null>(null);

  const consumedRef = useRef<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = async () => {
    setLoadingList(true);
    try {
      const res = await apiJson<{ conversations: AiConversation[] }>('/api/ai/conversations');
      setConversations(res.conversations);
      if (!activeId && !initialPrompt && res.conversations.length > 0) {
        await selectConversation(res.conversations[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load chats.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    void loadConversations();
  }, []);

  useEffect(() => {
    if (messages.length > 0 || sending) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, sending]);

  const selectConversation = async (id: number) => {
    setActiveId(id);
    setLoadingMsgs(true);
    setErrorMsg(null);
    try {
      const res = await apiJson<{ conversation: AiConversation; messages: AiMessage[] }>(
        `/api/ai/conversations/${id}`,
      );
      setMessages(res.messages);
      setSubjectId(res.conversation.subjectId ? String(res.conversation.subjectId) : '');
      setSelectedNoteIds(res.conversation.linkedNoteIdsJson ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load messages.');
    } finally {
      setLoadingMsgs(false);
    }
  };

  const createConversation = async () => {
    try {
      const res = await apiJson<{ conversation: AiConversation }>('/api/ai/conversations', {
        method: 'POST',
        body: JSON.stringify({
          title: 'New study chat',
          subjectId: subjectId ? Number(subjectId) : null,
          linkedNoteIds: selectedNoteIds,
        }),
      });
      setConversations((prev) => [res.conversation, ...prev]);
      setActiveId(res.conversation.id);
      setMessages([]);
      setErrorMsg(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to start conversation.', 'error');
    }
  };

  const confirmDeleteConv = async () => {
    if (!deleteConv) return;
    try {
      await apiJson(`/api/ai/conversations/${deleteConv.id}`, { method: 'DELETE' });
      const next = conversations.filter((c) => c.id !== deleteConv.id);
      setConversations(next);
      if (activeId === deleteConv.id) {
        setActiveId(next[0]?.id ?? null);
        if (next[0]) void selectConversation(next[0].id);
        else setMessages([]);
      }
      setDeleteConv(null);
      notify('Conversation deleted.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete conversation.', 'error');
    }
  };

  const sendMessage = async (textOverride?: string, startFresh?: boolean) => {
    const content = (textOverride ?? input).trim();
    if (!content || sending) return;
    setErrorMsg(null);
    setSending(true);
    try {
      let convId = startFresh ? null : activeId;
      if (!convId) {
        const created = await apiJson<{ conversation: AiConversation }>('/api/ai/conversations', {
          method: 'POST',
          body: JSON.stringify({
            title: content.slice(0, 50),
            subjectId: subjectId ? Number(subjectId) : null,
            linkedNoteIds: selectedNoteIds,
          }),
        });
        convId = created.conversation.id;
        setConversations((prev) => [created.conversation, ...prev]);
        setActiveId(convId);
        if (startFresh) setMessages([]);
      }
      const res = await apiJson<{
        userMessage: AiMessage;
        assistantMessage: AiMessage;
        title: string;
      }>(`/api/ai/conversations/${convId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content,
          subjectId: subjectId ? Number(subjectId) : null,
          linkedNoteIds: selectedNoteIds,
        }),
      });
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, title: res.title, updatedAt: new Date().toISOString() } : c)),
      );
      setInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Study Buddy could not reply right now.');
    } finally {
      setSending(false);
    }
  };

  // Seamless handoff from Dashboard conversational entry point
  useEffect(() => {
    if (!initialPrompt || consumedRef.current === initialPrompt) return;
    consumedRef.current = initialPrompt;
    onConsumeInitialPrompt?.();
    if (data.aiAvailable) {
      void sendMessage(initialPrompt, true);
    } else {
      setInput(initialPrompt);
    }
  }, [initialPrompt, data.aiAvailable]);

  const regenerate = async (msgId: number) => {
    setRegenId(msgId);
    setErrorMsg(null);
    try {
      const res = await apiJson<{ message: AiMessage }>(`/api/ai/messages/${msgId}/regenerate`, {
        method: 'POST',
        body: JSON.stringify({ instruction: 'Provide a clearer alternative explanation.' }),
      });
      setMessages((prev) => prev.map((m) => (m.id === msgId ? res.message : m)));
      notify('Response regenerated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not regenerate response.');
    } finally {
      setRegenId(null);
    }
  };

  const saveEdit = async (msgId: number) => {
    if (!editDraft.trim()) return;
    try {
      const res = await apiJson<{ message: AiMessage }>(`/api/ai/messages/${msgId}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: editDraft.trim() }),
      });
      setMessages((prev) => prev.map((m) => (m.id === msgId ? res.message : m)));
      setEditingMsgId(null);
      notify('Saved your edits.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save edits.', 'error');
    }
  };

  const deleteMessage = async (msgId: number) => {
    try {
      await apiJson(`/api/ai/messages/${msgId}`, { method: 'DELETE' });
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete message.', 'error');
    }
  };

  const saveToNote = async (msgId: number) => {
    try {
      await apiJson(`/api/ai/messages/${msgId}/save-to-note`, { method: 'POST', body: JSON.stringify({}) });
      notify('Saved to your Notes library (marked AI-generated).');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save note.', 'error');
    }
  };

  const toggleNoteContext = (noteId: number) => {
    setSelectedNoteIds((prev) =>
      prev.includes(noteId) ? prev.filter((id) => id !== noteId) : [...prev, noteId].slice(0, 8),
    );
  };

  return (
    <div className="space-y-5 view-enter">
      <SectionHeader
        eyebrow="Grounded companion"
        title="AI Study Buddy"
        description="Ask questions grounded in your saved notes. Every reply stays editable, citable, and easy to save or report."
        actions={
          <Button size="sm" variant="dark" onClick={createConversation}>
            <Plus className="w-4 h-4" /> New chat
          </Button>
        }
      />

      {!data.aiAvailable && (
        <div className="px-5 py-3.5 rounded-xl bg-[#F5D4C4]/40 border border-[#30332F]/10 text-sm text-[#30332F]">
          AI Study Buddy is currently unavailable. All planning, tasks, notes, focus timer, flashcards, and manual quizzes continue working normally.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[600px]">
        {/* History & Grounding Context Sidebar */}
        <aside className="lg:col-span-4 xl:col-span-3 space-y-4">
          <div className="bg-[#F3F0E8]/70 rounded-xl border border-[#30332F]/10 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E706A]">
                Conversations
              </h3>
              <span className="text-[11px] text-[#6E706A] tabular-nums">{conversations.length}</span>
            </div>
            {loadingList ? (
              <p className="text-xs text-[#6E706A] py-2">Loading chats...</p>
            ) : conversations.length === 0 ? (
              <p className="text-xs text-[#6E706A] leading-relaxed py-2">
                No conversations yet. Pick a starter prompt or ask a question to begin.
              </p>
            ) : (
              <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
                {conversations.map((c) => (
                  <div
                    key={c.id}
                    onClick={() => selectConversation(c.id)}
                    className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm cursor-pointer transition-colors ${
                      activeId === c.id
                        ? 'bg-white border border-[#30332F]/12 font-medium text-[#30332F]'
                        : 'border border-transparent text-[#30332F]/70 hover:bg-white/60'
                    }`}
                  >
                    <span className="truncate flex-1">{c.title}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteConv(c);
                      }}
                      aria-label="Delete chat"
                      className="opacity-0 group-hover:opacity-100 text-[#6E706A] hover:text-[#B91C1C] transition-opacity"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-[#30332F]/10 p-4 space-y-3.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E706A]">
              Study context
            </h3>
            <div>
              <label className="block text-xs text-[#6E706A] mb-1.5">Subject focus</label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg focus:outline-none focus:border-[#FF8066]/60"
              >
                <option value="">Any subject</option>
                {data.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <p className="text-xs text-[#6E706A] mb-2">
                Attach notes ({selectedNoteIds.length}/8)
              </p>
              {data.notes.length === 0 ? (
                <p className="text-xs text-[#6E706A]/80 leading-relaxed">
                  Save notes in Notes &amp; Resources to ground answers in your own syllabus.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {data.notes.map((n) => {
                    const checked = selectedNoteIds.includes(n.id);
                    const atts = data.attachments.filter((a) => a.noteId === n.id);
                    const unextracted = atts.some((a) => a.extractionStatus !== 'processed');
                    return (
                      <label
                        key={n.id}
                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#FFD978]/20 border-[#30332F]/18'
                            : 'bg-[#FAF9F5] border-transparent hover:border-[#30332F]/10'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleNoteContext(n.id)}
                          className="mt-0.5 accent-[#FF8066]"
                        />
                        <div className="min-w-0">
                          <p className="font-medium text-[#30332F] truncate">{n.title}</p>
                          <p className="text-[11px] text-[#6E706A]">
                            {unextracted ? 'Has unextracted file(s)' : `${atts.length} attachment(s)`}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Paper Chat Workspace */}
        <section className="lg:col-span-8 xl:col-span-9 bg-white rounded-xl border border-[#30332F]/10 flex flex-col overflow-hidden min-h-[560px]">
          <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-5">
            {loadingMsgs ? (
              <p className="text-sm text-[#6E706A] text-center py-16">Loading conversation...</p>
            ) : messages.length === 0 ? (
              <div className="py-10 sm:py-14 flex flex-col items-start max-w-xl mx-auto">
                <div className="w-10 h-10 rounded-lg bg-[#FFD978]/45 text-[#30332F] flex items-center justify-center mb-5">
                  <Sparkles className="w-4 h-4" />
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#30332F] tracking-tight leading-tight">
                  What are you trying to understand today?
                </h3>
                <p className="text-sm text-[#6E706A] mt-2 mb-7 leading-relaxed">
                  Select notes on the left to ground explanations in your course material, or start with a quick prompt below.
                </p>
                <div className="w-full divide-y divide-[#30332F]/8 border-y border-[#30332F]/8">
                  {STARTER_PROMPTS.map((p) => (
                    <button
                      key={p}
                      onClick={() => void sendMessage(p)}
                      disabled={sending || !data.aiAvailable}
                      className="w-full flex items-center justify-between gap-4 py-3.5 text-left text-sm text-[#30332F] hover:text-[#E8654B] transition-colors disabled:opacity-50"
                    >
                      <span>{p}</span>
                      <ArrowUpRight className="w-4 h-4 text-[#6E706A] shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => {
                const isAi = m.role === 'assistant';
                const display = m.editedContent ?? m.content;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isAi ? 'items-start' : 'items-end'}`}
                  >
                    <div
                      className={`max-w-[92%] sm:max-w-[82%] rounded-xl px-4 py-3.5 text-sm leading-relaxed ${
                        isAi
                          ? 'bg-[#FAF9F5] border border-[#30332F]/10 text-[#30332F]'
                          : 'bg-[#30332F] text-[#FAF9F5]'
                      }`}
                    >
                      {isAi && (
                        <div className="flex items-center justify-between gap-3 mb-2.5 pb-2 border-b border-[#30332F]/8">
                          <AiBadge edited={m.isEdited} reported={m.isReported} />
                        </div>
                      )}
                      {editingMsgId === m.id ? (
                        <div className="space-y-2.5">
                          <textarea
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            rows={5}
                            className="w-full p-2.5 text-sm bg-white border border-[#30332F]/14 rounded-lg text-[#30332F] focus:outline-none focus:border-[#FF8066]/60"
                          />
                          <div className="flex justify-end gap-2">
                            <Button size="sm" variant="secondary" onClick={() => setEditingMsgId(null)}>
                              Cancel
                            </Button>
                            <Button size="sm" onClick={() => void saveEdit(m.id)}>
                              Save edit
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="whitespace-pre-wrap">{display}</div>
                      )}

                      {isAi && m.contextMetaJson && m.contextMetaJson.sources.length > 0 && (
                        <p className="text-[11px] text-[#6E706A] mt-3 pt-2 border-t border-[#30332F]/8">
                          Sources:{' '}
                          {m.contextMetaJson.sources
                            .map((s) => `${s.title} (${s.status === 'processed' ? 'read' : s.status})`)
                            .join(' · ')}
                        </p>
                      )}
                    </div>

                    {isAi && editingMsgId !== m.id && (
                      <div className="flex flex-wrap items-center gap-0.5 mt-1.5 pl-0.5">
                        <button
                          onClick={() => void regenerate(m.id)}
                          disabled={regenId === m.id}
                          className="text-[11px] text-[#6E706A] hover:text-[#30332F] px-2 py-1 rounded-md hover:bg-[#F3F0E8] inline-flex items-center gap-1 transition-colors"
                        >
                          <RefreshCw className={`w-3 h-3 ${regenId === m.id ? 'animate-spin' : ''}`} />
                          Regenerate
                        </button>
                        <button
                          onClick={() => {
                            setEditingMsgId(m.id);
                            setEditDraft(display);
                          }}
                          className="text-[11px] text-[#6E706A] hover:text-[#30332F] px-2 py-1 rounded-md hover:bg-[#F3F0E8] inline-flex items-center gap-1 transition-colors"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                        <button
                          onClick={() => void saveToNote(m.id)}
                          className="text-[11px] text-[#6E706A] hover:text-[#30332F] px-2 py-1 rounded-md hover:bg-[#F3F0E8] inline-flex items-center gap-1 transition-colors"
                        >
                          <BookmarkPlus className="w-3 h-3" /> Save to note
                        </button>
                        <button
                          onClick={() =>
                            onReportAi({
                              targetType: 'message',
                              targetId: String(m.id),
                              originalExcerpt: display.slice(0, 600),
                            })
                          }
                          className="text-[11px] text-[#6E706A] hover:text-[#B91C1C] px-2 py-1 rounded-md hover:bg-[#F3F0E8] inline-flex items-center gap-1 transition-colors"
                        >
                          <Flag className="w-3 h-3" /> Report
                        </button>
                        <button
                          onClick={() => void deleteMessage(m.id)}
                          className="text-[11px] text-[#6E706A] hover:text-[#B91C1C] px-2 py-1 rounded-md hover:bg-[#F3F0E8] inline-flex items-center gap-1 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
            {sending && (
              <div className="inline-flex items-center gap-2 text-xs text-[#6E706A] bg-[#FAF9F5] border border-[#30332F]/8 rounded-lg px-3.5 py-2.5">
                <Sparkles className="w-3.5 h-3.5 text-[#FF8066] animate-pulse" />
                Drafting a response...
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>

          {errorMsg && (
            <div className="mx-5 mb-2 px-3.5 py-2.5 rounded-lg bg-[#DC2626]/8 text-xs text-[#991B1B] border border-[#DC2626]/15">
              {errorMsg}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="p-4 border-t border-[#30332F]/10 bg-[#FAF9F5]/80 flex items-end gap-2.5"
          >
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              rows={2}
              placeholder={data.aiAvailable ? 'Ask a study question... (Enter to send, Shift+Enter for new line)' : 'AI is currently unavailable'}
              disabled={sending || !data.aiAvailable}
              className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-[#30332F]/14 rounded-lg resize-none focus:outline-none focus:border-[#FF8066]/60"
            />
            <Button type="submit" disabled={sending || !input.trim() || !data.aiAvailable} className="min-h-[44px]">
              <Send className="w-4 h-4" />
              Send
            </Button>
          </form>
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(deleteConv)}
        title="Delete conversation?"
        message={`Delete "${deleteConv?.title}" and all its messages?`}
        onConfirm={confirmDeleteConv}
        onCancel={() => setDeleteConv(null)}
      />
    </div>
  );
}
