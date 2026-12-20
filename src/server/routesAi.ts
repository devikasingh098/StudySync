import { Router } from 'express';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  aiConversations,
  aiFeedbackReports,
  aiMessages,
  examinations,
  examTopics,
  flashcards,
  learningProfiles,
  noteAttachments,
  notes,
  quizQuestions,
  studySessions,
  subjects,
  subjectTopics,
  tasks,
} from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import {
  addDays,
  ensureUserAccount,
  getLocalDateString,
  minutesOverlap,
  timeToMinutes,
} from './domain.ts';
import { MAX_EXTRACTED_CHARS } from './files.ts';
import {
  GEMINI_MODEL,
  GeminiServiceError,
  runGeminiChatTurn,
  runGeminiJson,
  runGeminiText,
} from './gemini.ts';
import { pgRateLimit } from './rateLimit.ts';
import { escapePlainTextToHtml, sanitizeNoteHtml } from './sanitize.ts';

export const aiRouter = Router();

const aiLimiter = pgRateLimit({ scope: 'ai', limit: 20, windowSeconds: 60 });

function parseId(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function sendAiError(res: { status: (c: number) => { json: (b: unknown) => void } }, err: unknown, label: string) {
  if (err instanceof GeminiServiceError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  console.error(`${label}:`, err);
  res.status(500).json({ error: 'Unable to complete the AI request. Your non-AI tools still work normally.' });
}

async function getDbUser(req: AuthRequest) {
  const uid = req.user!.uid;
  const email = req.user!.email ?? `${uid}@user.local`;
  return ensureUserAccount(uid, email, req.user!.name ?? null, req.user!.picture ?? null);
}

async function buildGroundedNoteContext(userId: number, noteIds: number[]) {
  if (noteIds.length === 0) {
    return { contextText: '', sources: [] as { title: string; kind: string; status: string }[], truncated: false };
  }
  const noteRows = await db
    .select()
    .from(notes)
    .where(and(eq(notes.userId, userId), inArray(notes.id, noteIds)));
  const attRows = await db
    .select({
      noteId: noteAttachments.noteId,
      fileName: noteAttachments.fileName,
      extractedText: noteAttachments.extractedText,
      extractionStatus: noteAttachments.extractionStatus,
    })
    .from(noteAttachments)
    .where(and(eq(noteAttachments.userId, userId), inArray(noteAttachments.noteId, noteIds)));

  const sources: { title: string; kind: string; status: string }[] = [];
  const parts: string[] = [];
  let used = 0;
  let truncated = false;

  for (const n of noteRows) {
    const body = (n.plainText || n.description || '').trim();
    sources.push({ title: n.title, kind: 'note', status: body ? 'processed' : 'empty' });
    if (body) {
      const slice = body.slice(0, Math.max(0, MAX_EXTRACTED_CHARS - used));
      if (slice.length < body.length) truncated = true;
      if (slice.length > 0) {
        parts.push(`[Note: ${n.title}]\n${slice}`);
        used += slice.length;
      }
    }
    const matchingAtts = attRows.filter((a) => a.noteId === n.id);
    for (const a of matchingAtts) {
      if (a.extractionStatus === 'processed' && a.extractedText) {
        sources.push({ title: a.fileName, kind: 'attachment', status: 'processed' });
        const slice = a.extractedText.slice(0, Math.max(0, MAX_EXTRACTED_CHARS - used));
        if (slice.length < a.extractedText.length) truncated = true;
        if (slice.length > 0) {
          parts.push(`[Attachment: ${a.fileName} (extracted text)]\n${slice}`);
          used += slice.length;
        }
      } else {
        sources.push({ title: a.fileName, kind: 'attachment', status: a.extractionStatus });
      }
    }
  }

  return {
    contextText: parts.join('\n\n---\n\n'),
    sources,
    truncated,
  };
}

// ==================== STUDY BUDDY CONVERSATIONS ====================
aiRouter.get('/ai/conversations', async (req: AuthRequest, res) => {
  try {
    const { user } = await getDbUser(req);
    const rows = await db
      .select()
      .from(aiConversations)
      .where(eq(aiConversations.userId, user.id))
      .orderBy(desc(aiConversations.updatedAt));
    res.json({ conversations: rows });
  } catch (err) {
    sendAiError(res, err, 'GET /api/ai/conversations');
  }
});

aiRouter.post('/ai/conversations', async (req: AuthRequest, res) => {
  const schema = z.object({
    title: z.string().trim().min(1).max(120).default('New study chat'),
    subjectId: z.number().int().positive().nullable().optional(),
    linkedNoteIds: z.array(z.number().int().positive()).max(8).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid conversation settings.' });
    return;
  }
  try {
    const { user } = await getDbUser(req);
    const [created] = await db
      .insert(aiConversations)
      .values({
        userId: user.id,
        subjectId: parsed.data.subjectId ?? null,
        title: parsed.data.title,
        linkedNoteIdsJson: parsed.data.linkedNoteIds ?? [],
      })
      .returning();
    res.status(201).json({ conversation: created });
  } catch (err) {
    sendAiError(res, err, 'POST /api/ai/conversations');
  }
});

aiRouter.get('/ai/conversations/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  try {
    const { user } = await getDbUser(req);
    const [conv] = await db
      .select()
      .from(aiConversations)
      .where(and(eq(aiConversations.id, id), eq(aiConversations.userId, user.id)));
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const messages = await db
      .select()
      .from(aiMessages)
      .where(and(eq(aiMessages.userId, user.id), eq(aiMessages.conversationId, id)))
      .orderBy(asc(aiMessages.createdAt), asc(aiMessages.id));
    res.json({ conversation: conv, messages });
  } catch (err) {
    sendAiError(res, err, 'GET /api/ai/conversations/:id');
  }
});

aiRouter.delete('/ai/conversations/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  try {
    const { user } = await getDbUser(req);
    const [deleted] = await db
      .delete(aiConversations)
      .where(and(eq(aiConversations.id, id), eq(aiConversations.userId, user.id)))
      .returning({ id: aiConversations.id });
    if (!deleted) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    sendAiError(res, err, 'DELETE /api/ai/conversations/:id');
  }
});

aiRouter.post('/ai/conversations/:id/messages', aiLimiter, async (req: AuthRequest, res) => {
  const convId = parseId(req.params.id);
  if (!convId) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  const schema = z.object({
    content: z.string().trim().min(1).max(4000),
    linkedNoteIds: z.array(z.number().int().positive()).max(8).optional(),
    subjectId: z.number().int().positive().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a message (up to 4,000 characters).' });
    return;
  }
  try {
    const { user } = await getDbUser(req);
    const [conv] = await db
      .select()
      .from(aiConversations)
      .where(and(eq(aiConversations.id, convId), eq(aiConversations.userId, user.id)));
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const activeNoteIds = parsed.data.linkedNoteIds ?? conv.linkedNoteIdsJson ?? [];
    const grounded = await buildGroundedNoteContext(user.id, activeNoteIds);
    const unprocessedList = grounded.sources.filter((s) => s.kind === 'attachment' && s.status !== 'processed');

    let subjectName: string | null = null;
    const subjId = parsed.data.subjectId !== undefined ? parsed.data.subjectId : conv.subjectId;
    if (subjId) {
      const [s] = await db
        .select({ name: subjects.name })
        .from(subjects)
        .where(and(eq(subjects.id, subjId), eq(subjects.userId, user.id)));
      subjectName = s?.name ?? null;
    }

    const priorMsgs = await db
      .select()
      .from(aiMessages)
      .where(and(eq(aiMessages.userId, user.id), eq(aiMessages.conversationId, convId)))
      .orderBy(asc(aiMessages.createdAt), asc(aiMessages.id));

    const systemInstruction = [
      'You are STUDYSYNC Study Buddy, a clear, encouraging academic tutor.',
      'Explain concepts in simple, structured language with helpful examples and optional practice prompts.',
      subjectName ? `Current subject focus: ${subjectName}.` : '',
      'STRICT HONESTY RULES:',
      '- Never invent citations, textbook page numbers, DOIs, or URLs.',
      '- Only claim to have read documents whose text appears below in the student material section.',
      unprocessedList.length > 0
        ? `- Note these attached files have NOT been text-extracted yet, so do NOT claim to have read them: ${unprocessedList.map((u) => u.title).join(', ')}.`
        : '',
      '- If you are unsure or lack source material, say so plainly.',
    ]
      .filter(Boolean)
      .join('\n');

    const contextPrefix = grounded.contextText
      ? `Student-provided study material (ONLY refer to what is explicitly present):\n${grounded.contextText}${grounded.truncated ? '\n\n[Note: Material was truncated to fit context limits.]' : ''}`
      : undefined;

    const reply = await runGeminiChatTurn({
      history: priorMsgs.map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.editedContent ?? m.content,
      })),
      userMessage: parsed.data.content,
      contextPrefix,
      systemInstruction,
      previousInteractionId: conv.lastInteractionId,
    });

    const [userMsg] = await db
      .insert(aiMessages)
      .values({
        userId: user.id,
        conversationId: convId,
        role: 'user',
        content: parsed.data.content,
        isAiGenerated: false,
      })
      .returning();

    const [assistantMsg] = await db
      .insert(aiMessages)
      .values({
        userId: user.id,
        conversationId: convId,
        parentMessageId: userMsg.id,
        role: 'assistant',
        content: reply.text,
        isAiGenerated: true,
        contextMetaJson: {
          sources: grounded.sources,
          truncated: grounded.truncated,
          model: GEMINI_MODEL,
        },
      })
      .returning();

    const nextTitle =
      priorMsgs.length === 0 ? parsed.data.content.slice(0, 56) : conv.title;

    await db
      .update(aiConversations)
      .set({
        title: nextTitle,
        subjectId: subjId ?? null,
        linkedNoteIdsJson: activeNoteIds,
        lastInteractionId: reply.interactionId,
        updatedAt: new Date(),
      })
      .where(eq(aiConversations.id, convId));

    res.status(201).json({
      userMessage: userMsg,
      assistantMessage: assistantMsg,
      title: nextTitle,
    });
  } catch (err) {
    sendAiError(res, err, 'POST /api/ai/conversations/:id/messages');
  }
});

// Regenerate, Edit, Delete, Save-to-Note controls
aiRouter.post('/ai/messages/:id/regenerate', aiLimiter, async (req: AuthRequest, res) => {
  const msgId = parseId(req.params.id);
  if (!msgId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }
  const schema = z.object({ instruction: z.string().trim().max(300).optional() });
  const parsed = schema.safeParse(req.body ?? {});
  const tweak = parsed.success ? parsed.data.instruction : undefined;
  try {
    const { user } = await getDbUser(req);
    const [target] = await db
      .select()
      .from(aiMessages)
      .where(and(eq(aiMessages.id, msgId), eq(aiMessages.userId, user.id)));
    if (!target || target.role !== 'assistant') {
      res.status(404).json({ error: 'AI response not found.' });
      return;
    }
    const [conv] = await db
      .select()
      .from(aiConversations)
      .where(and(eq(aiConversations.id, target.conversationId), eq(aiConversations.userId, user.id)));
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const parent = target.parentMessageId
      ? (
          await db
            .select()
            .from(aiMessages)
            .where(and(eq(aiMessages.id, target.parentMessageId), eq(aiMessages.userId, user.id)))
        )[0]
      : null;

    const grounded = await buildGroundedNoteContext(user.id, conv.linkedNoteIdsJson ?? []);
    const promptText = [
      parent ? `Original student question: ${parent.content}` : `Revise this tutor response:\n${target.content}`,
      tweak ? `Adjustment requested: ${tweak}` : 'Provide a clearer, alternative explanation.',
      grounded.contextText ? `Student material:\n${grounded.contextText}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const newText = await runGeminiText({
      input: promptText,
      systemInstruction:
        'You are STUDYSYNC Study Buddy. Provide a clear, accurate alternative answer without inventing citations or claiming to read unextracted files.',
      thinkingLevel: 'low',
    });

    const [updated] = await db
      .update(aiMessages)
      .set({
        content: newText,
        editedContent: null,
        isEdited: false,
        isReported: false,
        contextMetaJson: {
          sources: grounded.sources,
          truncated: grounded.truncated,
          model: GEMINI_MODEL,
        },
      })
      .where(and(eq(aiMessages.id, msgId), eq(aiMessages.userId, user.id)))
      .returning();

    res.json({ message: updated });
  } catch (err) {
    sendAiError(res, err, 'POST /api/ai/messages/:id/regenerate');
  }
});

aiRouter.patch('/ai/messages/:id', async (req: AuthRequest, res) => {
  const msgId = parseId(req.params.id);
  if (!msgId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }
  const schema = z.object({ content: z.string().trim().min(1).max(12000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Message content cannot be empty.' });
    return;
  }
  try {
    const { user } = await getDbUser(req);
    const [updated] = await db
      .update(aiMessages)
      .set({ editedContent: parsed.data.content, isEdited: true })
      .where(and(eq(aiMessages.id, msgId), eq(aiMessages.userId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    res.json({ message: updated });
  } catch (err) {
    sendAiError(res, err, 'PATCH /api/ai/messages/:id');
  }
});

aiRouter.delete('/ai/messages/:id', async (req: AuthRequest, res) => {
  const msgId = parseId(req.params.id);
  if (!msgId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }
  try {
    const { user } = await getDbUser(req);
    const [deleted] = await db
      .delete(aiMessages)
      .where(and(eq(aiMessages.id, msgId), eq(aiMessages.userId, user.id)))
      .returning({ id: aiMessages.id });
    if (!deleted) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (err) {
    sendAiError(res, err, 'DELETE /api/ai/messages/:id');
  }
});

aiRouter.post('/ai/messages/:id/save-to-note', async (req: AuthRequest, res) => {
  const msgId = parseId(req.params.id);
  if (!msgId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }
  const schema = z.object({ title: z.string().trim().min(1).max(140).optional() });
  const parsed = schema.safeParse(req.body ?? {});
  try {
    const { user } = await getDbUser(req);
    const [msg] = await db
      .select()
      .from(aiMessages)
      .where(and(eq(aiMessages.id, msgId), eq(aiMessages.userId, user.id)));
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const [conv] = await db
      .select()
      .from(aiConversations)
      .where(and(eq(aiConversations.id, msg.conversationId), eq(aiConversations.userId, user.id)));
    const text = msg.editedContent ?? msg.content;
    const html = sanitizeNoteHtml(escapePlainTextToHtml(text));
    const [createdNote] = await db
      .insert(notes)
      .values({
        userId: user.id,
        subjectId: conv?.subjectId ?? null,
        title: (parsed.success && parsed.data.title) || `Study Buddy: ${conv?.title ?? 'Saved note'}`.slice(0, 140),
        description: 'Saved from AI Study Buddy (review and edit as needed).',
        contentHtml: html,
        plainText: text,
        isAiGenerated: true,
        aiEdited: msg.isEdited,
      })
      .returning();
    res.status(201).json({ note: createdNote });
  } catch (err) {
    sendAiError(res, err, 'POST /api/ai/messages/:id/save-to-note');
  }
});

// Report incorrect AI output
aiRouter.post('/ai/reports', async (req: AuthRequest, res) => {
  const schema = z.object({
    targetType: z.enum(['message', 'note_summary', 'flashcard', 'quiz_question', 'timetable']),
    targetId: z.string().trim().min(1).max(80),
    reason: z.enum(['factually_wrong', 'incomplete', 'wrong_source', 'formatting', 'other']),
    details: z.string().trim().max(1000).optional(),
    originalExcerpt: z.string().trim().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please choose a reason for reporting this answer.' });
    return;
  }
  try {
    const { user } = await getDbUser(req);
    const [report] = await db
      .insert(aiFeedbackReports)
      .values({
        userId: user.id,
        targetType: parsed.data.targetType,
        targetId: parsed.data.targetId,
        reason: parsed.data.reason,
        details: parsed.data.details ?? null,
        originalExcerpt: parsed.data.originalExcerpt ?? null,
      })
      .returning();

    const numericId = parseId(parsed.data.targetId);
    if (numericId && parsed.data.targetType === 'message') {
      await db
        .update(aiMessages)
        .set({ isReported: true })
        .where(and(eq(aiMessages.id, numericId), eq(aiMessages.userId, user.id)));
    } else if (numericId && parsed.data.targetType === 'flashcard') {
      await db
        .update(flashcards)
        .set({ isReported: true })
        .where(and(eq(flashcards.id, numericId), eq(flashcards.userId, user.id)));
    } else if (numericId && parsed.data.targetType === 'quiz_question') {
      await db
        .update(quizQuestions)
        .set({ isReported: true })
        .where(and(eq(quizQuestions.id, numericId), eq(quizQuestions.userId, user.id)));
    }

    res.status(201).json({ report });
  } catch (err) {
    sendAiError(res, err, 'POST /api/ai/reports');
  }
});

// ==================== EXPLICIT MULTIMODAL DOCUMENT EXTRACTION ====================
aiRouter.post('/attachments/:id/extract', aiLimiter, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid attachment ID.' });
    return;
  }
  try {
    const { user } = await getDbUser(req);
    const [att] = await db
      .select()
      .from(noteAttachments)
      .where(and(eq(noteAttachments.id, id), eq(noteAttachments.userId, user.id)));
    if (!att || !att.contentBase64) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    const isImage = att.mimeType.startsWith('image/');
    const isPdf = att.mimeType === 'application/pdf';
    if (!isImage && !isPdf) {
      res.status(400).json({ error: 'AI extraction is supported for PDFs and images only.' });
      return;
    }

    const extracted = await runGeminiText({
      input: [
        {
          type: isImage ? 'image' : 'document',
          mime_type: att.mimeType,
          data: att.contentBase64,
        },
        {
          type: 'text',
          text: 'Transcribe and extract all legible study text, headings, formulas, and key bullet points from this document accurately. Do not invent missing words; mark illegible parts as [unclear].',
        },
      ],
      systemInstruction:
        'You are a careful document transcription assistant. Extract only content actually visible in the attached file.',
      thinkingLevel: 'low',
    });

    const truncated = extracted.length > MAX_EXTRACTED_CHARS;
    const finalText = truncated ? extracted.slice(0, MAX_EXTRACTED_CHARS) : extracted;
    const [updated] = await db
      .update(noteAttachments)
      .set({
        extractedText: finalText,
        extractionStatus: 'processed',
        extractionNote: truncated
          ? `Extracted with Gemini AI and truncated to ${MAX_EXTRACTED_CHARS.toLocaleString()} characters.`
          : 'Extracted with Gemini AI — review for accuracy.',
      })
      .where(and(eq(noteAttachments.id, id), eq(noteAttachments.userId, user.id)))
      .returning({
        id: noteAttachments.id,
        noteId: noteAttachments.noteId,
        fileName: noteAttachments.fileName,
        mimeType: noteAttachments.mimeType,
        sizeBytes: noteAttachments.sizeBytes,
        storageBackend: noteAttachments.storageBackend,
        extractionStatus: noteAttachments.extractionStatus,
        extractionNote: noteAttachments.extractionNote,
        createdAt: noteAttachments.createdAt,
      });

    res.json({ attachment: updated, previewLength: finalText.length });
  } catch (err) {
    sendAiError(res, err, 'POST /api/attachments/:id/extract');
  }
});

// ==================== AI NOTES ASSISTANT ====================
aiRouter.post('/ai/notes/:id/summarize', aiLimiter, async (req: AuthRequest, res) => {
  const noteId = parseId(req.params.id);
  if (!noteId) {
    res.status(400).json({ error: 'Invalid note ID.' });
    return;
  }
  try {
    const { user } = await getDbUser(req);
    const grounded = await buildGroundedNoteContext(user.id, [noteId]);
    if (!grounded.contextText.trim()) {
      res.status(400).json({
        error: 'This note has no readable text yet. Add note content or extract text from an attachment first.',
      });
      return;
    }

    const result = await runGeminiJson<{
      summary: string;
      keyPoints: string[];
      revisionNotes: string;
    }>({
      input: `Create a concise study summary, key points, and revision notes strictly from this student material:\n\n${grounded.contextText}`,
      systemInstruction:
        'Summarize strictly the provided study material. Never fabricate facts, statistics, or citations not present in the source.',
      thinkingLevel: 'low',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          keyPoints: { type: 'array', items: { type: 'string' } },
          revisionNotes: { type: 'string' },
        },
        required: ['summary', 'keyPoints', 'revisionNotes'],
      },
    });

    res.json({
      draft: result,
      sources: grounded.sources,
      truncated: grounded.truncated,
    });
  } catch (err) {
    sendAiError(res, err, 'POST /api/ai/notes/:id/summarize');
  }
});

aiRouter.post('/ai/notes/:id/flashcards', aiLimiter, async (req: AuthRequest, res) => {
  const noteId = parseId(req.params.id);
  if (!noteId) {
    res.status(400).json({ error: 'Invalid note ID.' });
    return;
  }
  const count = Math.min(15, Math.max(3, Number(req.body?.count) || 6));
  try {
    const { user } = await getDbUser(req);
    const grounded = await buildGroundedNoteContext(user.id, [noteId]);
    if (!grounded.contextText.trim()) {
      res.status(400).json({ error: 'Add text to this note (or extract an attachment) before generating flashcards.' });
      return;
    }

    const result = await runGeminiJson<{
      cards: { front: string; back: string; hint?: string }[];
    }>({
      input: `Generate ${count} clear, testable flashcards (front question, back concise answer, optional short hint) strictly from this study material:\n\n${grounded.contextText}`,
      systemInstruction:
        'Create study flashcards grounded solely in the supplied text. Keep answers clear, accurate, and easy to self-test.',
      thinkingLevel: 'low',
      schema: {
        type: 'object',
        properties: {
          cards: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                front: { type: 'string' },
                back: { type: 'string' },
                hint: { type: 'string' },
              },
              required: ['front', 'back'],
            },
          },
        },
        required: ['cards'],
      },
    });

    res.json({ cards: result.cards.slice(0, count), sources: grounded.sources, truncated: grounded.truncated });
  } catch (err) {
    sendAiError(res, err, 'POST /api/ai/notes/:id/flashcards');
  }
});

aiRouter.post('/ai/notes/:id/quiz', aiLimiter, async (req: AuthRequest, res) => {
  const noteId = parseId(req.params.id);
  if (!noteId) {
    res.status(400).json({ error: 'Invalid note ID.' });
    return;
  }
  const count = Math.min(12, Math.max(3, Number(req.body?.count) || 5));
  try {
    const { user } = await getDbUser(req);
    const grounded = await buildGroundedNoteContext(user.id, [noteId]);
    if (!grounded.contextText.trim()) {
      res.status(400).json({ error: 'Add text to this note (or extract an attachment) before generating a quiz.' });
      return;
    }

    const result = await runGeminiJson<{
      title: string;
      questions: { prompt: string; options: string[]; correctIndex: number; explanation: string }[];
    }>({
      input: `Create ${count} multiple-choice questions (exactly 4 options each, correctIndex 0-3, brief explanation) strictly from this study material:\n\n${grounded.contextText}`,
      systemInstruction:
        'Create fair, unambiguous MCQs grounded strictly in the provided text. Ensure exactly one option is clearly correct.',
      thinkingLevel: 'low',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                prompt: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                correctIndex: { type: 'integer' },
                explanation: { type: 'string' },
              },
              required: ['prompt', 'options', 'correctIndex', 'explanation'],
            },
          },
        },
        required: ['title', 'questions'],
      },
    });

    const sanitized = result.questions
      .filter((q) => Array.isArray(q.options) && q.options.length === 4 && q.correctIndex >= 0 && q.correctIndex <= 3)
      .slice(0, count);

    res.json({ title: result.title, questions: sanitized, sources: grounded.sources, truncated: grounded.truncated });
  } catch (err) {
    sendAiError(res, err, 'POST /api/ai/notes/:id/quiz');
  }
});

aiRouter.post('/ai/quiz/generate', aiLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    topic: z.string().trim().min(2).max(160),
    difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
    count: z.number().int().min(3).max(10).default(5),
    subjectId: z.number().int().positive().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a topic name to generate practice questions.' });
    return;
  }
  try {
    const { user } = await getDbUser(req);
    let subjName = '';
    if (parsed.data.subjectId) {
      const [s] = await db
        .select({ name: subjects.name })
        .from(subjects)
        .where(and(eq(subjects.id, parsed.data.subjectId), eq(subjects.userId, user.id)));
      subjName = s?.name ?? '';
    }
    const result = await runGeminiJson<{
      title: string;
      questions: { prompt: string; options: string[]; correctIndex: number; explanation: string }[];
    }>({
      input: `Generate ${parsed.data.count} ${parsed.data.difficulty} multiple-choice practice questions on "${parsed.data.topic}"${subjName ? ` for the subject ${subjName}` : ''}. Each must have exactly 4 options, correctIndex (0-3), and a concise explanation.`,
      systemInstruction:
        'Generate accurate academic practice MCQs without inventing citations. Make distractors realistic and explanations clear.',
      thinkingLevel: 'low',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                prompt: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                correctIndex: { type: 'integer' },
                explanation: { type: 'string' },
              },
              required: ['prompt', 'options', 'correctIndex', 'explanation'],
            },
          },
        },
        required: ['title', 'questions'],
      },
    });
    const sanitized = result.questions
      .filter((q) => Array.isArray(q.options) && q.options.length === 4 && q.correctIndex >= 0 && q.correctIndex <= 3)
      .slice(0, parsed.data.count);
    res.json({ title: result.title, questions: sanitized, model: GEMINI_MODEL });
  } catch (err) {
    sendAiError(res, err, 'POST /api/ai/quiz/generate');
  }
});

// ==================== AI TIMETABLE & EXAM REVISION PLAN ====================
function removeDraftOverlaps<
  T extends { date: string; startTime: string; endTime: string; title: string },
>(
  drafts: T[],
  existing: { date: string; startTime: string; endTime: string }[],
): { accepted: T[]; removedCount: number } {
  const accepted: T[] = [];
  let removedCount = 0;
  for (const d of drafts) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) {
      removedCount++;
      continue;
    }
    const s = timeToMinutes(d.startTime);
    const e = timeToMinutes(d.endTime);
    if (e <= s || e - s > 240) {
      removedCount++;
      continue;
    }
    const conflictsExisting = existing.some(
      (ex) => ex.date === d.date && minutesOverlap(d.startTime, d.endTime, ex.startTime, ex.endTime),
    );
    const conflictsAccepted = accepted.some(
      (ac) => ac.date === d.date && minutesOverlap(d.startTime, d.endTime, ac.startTime, ac.endTime),
    );
    if (conflictsExisting || conflictsAccepted) {
      removedCount++;
      continue;
    }
    accepted.push(d);
  }
  return { accepted, removedCount };
}

aiRouter.post('/ai/timetable', aiLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    daysCount: z.number().int().min(1).max(14).default(5),
    dailyHours: z.number().min(0.5).max(10).default(3),
    windowStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('09:00'),
    windowEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('20:00'),
    focusNote: z.string().trim().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid timetable generation settings.' });
    return;
  }
  try {
    const { user, prefs } = await getDbUser(req);
    const tz = prefs?.timezone ?? 'UTC';
    const today = getLocalDateString(tz);
    const endDate = addDays(today, parsed.data.daysCount - 1);

    const [subjRows, topicRows, taskRows, examRows, existingSessions, learnProfile] = await Promise.all([
      db.select().from(subjects).where(eq(subjects.userId, user.id)),
      db.select().from(subjectTopics).where(and(eq(subjectTopics.userId, user.id), eq(subjectTopics.isCompleted, false))),
      db.select().from(tasks).where(and(eq(tasks.userId, user.id))),
      db.select().from(examinations).where(eq(examinations.userId, user.id)),
      db.select().from(studySessions).where(eq(studySessions.userId, user.id)),
      db.select().from(learningProfiles).where(eq(learningProfiles.userId, user.id)),
    ]);

    if (subjRows.length === 0) {
      res.status(400).json({ error: 'Add at least one subject before generating a study timetable.' });
      return;
    }

    const openTasks = taskRows.filter((t) => t.status !== 'completed');
    const occupied = existingSessions
      .filter((s) => s.date >= today && s.date <= endDate && s.sessionOutcome !== 'interrupted')
      .map((s) => ({ date: s.date, startTime: s.startTime, endTime: s.endTime, title: s.title }));

    const prompt = [
      `Plan a realistic, balanced study timetable from ${today} to ${endDate} (${parsed.data.daysCount} days).`,
      `Target max ${parsed.data.dailyHours} hours per day, ONLY between ${parsed.data.windowStart} and ${parsed.data.windowEnd}.`,
      `Use 45–90 minute focused blocks with short breaks between blocks. Never overlap with existing sessions.`,
      `Subjects: ${JSON.stringify(subjRows.map((s) => ({ id: s.id, name: s.name, difficulty: s.difficulty, flag: s.selfReportedFlag, weeklyTargetHours: Number(s.weeklyTargetHours) })))}`,
      `Incomplete topics: ${JSON.stringify(topicRows.slice(0, 20).map((t) => ({ subjectId: t.subjectId, title: t.topicTitle, difficulty: t.difficulty })))}`,
      `Pending assignments: ${JSON.stringify(openTasks.slice(0, 15).map((t) => ({ subjectId: t.subjectId, title: t.title, dueDate: t.dueDate, priority: t.priority })))}`,
      `Upcoming exams: ${JSON.stringify(examRows.filter((e) => e.status !== 'completed' && e.examDate >= today).slice(0, 10).map((e) => ({ subjectId: e.subjectId, title: e.title, examDate: e.examDate })))}`,
      `Existing occupied slots (DO NOT OVERLAP): ${JSON.stringify(occupied)}`,
      learnProfile[0]?.weaknessesText ? `Student notes on tricky areas: ${learnProfile[0].weaknessesText}` : '',
      parsed.data.focusNote ? `Extra preference: ${parsed.data.focusNote}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const raw = await runGeminiJson<{
      rationale: string;
      sessions: {
        subjectId: number | null;
        title: string;
        description: string;
        date: string;
        startTime: string;
        endTime: string;
      }[];
    }>({
      input: prompt,
      systemInstruction:
        'You are an academic study planner. Build sustainable, conflict-free timetables prioritizing upcoming exams, high-priority deadlines, and subjects marked needs_focus. Never exceed daily hour limits.',
      thinkingLevel: 'medium',
      schema: {
        type: 'object',
        properties: {
          rationale: { type: 'string' },
          sessions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                subjectId: { type: 'integer' },
                title: { type: 'string' },
                description: { type: 'string' },
                date: { type: 'string' },
                startTime: { type: 'string' },
                endTime: { type: 'string' },
              },
              required: ['title', 'date', 'startTime', 'endTime'],
            },
          },
        },
        required: ['rationale', 'sessions'],
      },
    });

    const validSubjIds = new Set(subjRows.map((s) => s.id));
    const normalized = raw.sessions.map((s) => ({
      ...s,
      subjectId: s.subjectId && validSubjIds.has(s.subjectId) ? s.subjectId : null,
      description: s.description || '',
    }));
    const { accepted, removedCount } = removeDraftOverlaps(normalized, occupied);

    res.json({
      rationale: raw.rationale,
      sessions: accepted,
      removedOverlapsCount: removedCount,
      model: GEMINI_MODEL,
    });
  } catch (err) {
    sendAiError(res, err, 'POST /api/ai/timetable');
  }
});

aiRouter.post('/ai/exams/:id/revision-plan', aiLimiter, async (req: AuthRequest, res) => {
  const examId = parseId(req.params.id);
  if (!examId) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }
  try {
    const { user, prefs } = await getDbUser(req);
    const today = getLocalDateString(prefs?.timezone ?? 'UTC');
    const [exam] = await db
      .select()
      .from(examinations)
      .where(and(eq(examinations.id, examId), eq(examinations.userId, user.id)));
    if (!exam) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }
    const topics = await db
      .select()
      .from(examTopics)
      .where(and(eq(examTopics.userId, user.id), eq(examTopics.examinationId, examId)));
    const existing = await db
      .select({ date: studySessions.date, startTime: studySessions.startTime, endTime: studySessions.endTime })
      .from(studySessions)
      .where(eq(studySessions.userId, user.id));

    const remainingTopics = topics.filter((t) => !t.isCompleted).map((t) => t.title);
    const raw = await runGeminiJson<{
      rationale: string;
      sessions: { title: string; description: string; date: string; startTime: string; endTime: string }[];
    }>({
      input: [
        `Build a calm, non-overlapping revision schedule for the exam "${exam.title}" (${exam.subjectName}) on ${exam.examDate}.`,
        `Today is ${today}. Schedule sessions only before the exam date (max 10 sessions, 45–90 min each between 09:00 and 20:00).`,
        remainingTopics.length > 0
          ? `Remaining syllabus topics: ${remainingTopics.join('; ')}`
          : 'No syllabus topics added yet — include review, practice, and summary blocks.',
        `Existing busy slots (do not overlap): ${JSON.stringify(existing.filter((e) => e.date >= today && e.date <= exam.examDate))}`,
      ].join('\n\n'),
      systemInstruction:
        'Create realistic exam revision blocks without cramming or overlapping existing sessions.',
      thinkingLevel: 'low',
      schema: {
        type: 'object',
        properties: {
          rationale: { type: 'string' },
          sessions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                description: { type: 'string' },
                date: { type: 'string' },
                startTime: { type: 'string' },
                endTime: { type: 'string' },
              },
              required: ['title', 'date', 'startTime', 'endTime'],
            },
          },
        },
        required: ['rationale', 'sessions'],
      },
    });

    const { accepted, removedCount } = removeDraftOverlaps(
      raw.sessions.map((s) => ({ ...s, description: s.description || '' })),
      existing,
    );
    res.json({
      rationale: raw.rationale,
      sessions: accepted.map((s) => ({ ...s, subjectId: exam.subjectId })),
      removedOverlapsCount: removedCount,
      model: GEMINI_MODEL,
    });
  } catch (err) {
    sendAiError(res, err, 'POST /api/ai/exams/:id/revision-plan');
  }
});
