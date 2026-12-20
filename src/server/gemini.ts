import { GoogleGenAI } from '@google/genai';

export const GEMINI_MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new GeminiServiceError(
      'AI assistance is currently unavailable because no API key is configured. All non-AI study tools continue to work normally.',
      503,
      'invalid_configuration',
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export class GeminiServiceError extends Error {
  status: number;
  code: 'invalid_configuration' | 'quota_exceeded' | 'service_unavailable' | 'timeout' | 'bad_output';

  constructor(
    message: string,
    status: number,
    code: 'invalid_configuration' | 'quota_exceeded' | 'service_unavailable' | 'timeout' | 'bad_output',
  ) {
    super(message);
    this.name = 'GeminiServiceError';
    this.status = status;
    this.code = code;
  }
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env['GEMINI_API_KEY']);
}

function normalizeGeminiError(error: unknown): GeminiServiceError {
  if (error instanceof GeminiServiceError) return error;
  const msg = error instanceof Error ? error.message : String(error);
  const statusMatch = msg.match(/\b(400|403|404|429|500|502|503|504)\b/);
  const statusNum = statusMatch ? Number(statusMatch[1]) : 502;

  if (statusNum === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) {
    return new GeminiServiceError(
      'AI usage limit reached right now. Please wait a moment and retry — all non-AI features still work.',
      429,
      'quota_exceeded',
    );
  }
  if (statusNum === 403 || statusNum === 400 && /API_KEY_INVALID/i.test(msg)) {
    return new GeminiServiceError(
      'The configured Gemini API key could not be validated. Please check Settings > Secrets.',
      503,
      'invalid_configuration',
    );
  }
  if (/abort|timeout|ETIMEDOUT/i.test(msg)) {
    return new GeminiServiceError(
      'AI request timed out. Please retry with a shorter prompt or fewer attachments.',
      504,
      'timeout',
    );
  }
  console.error('Gemini API error:', msg.slice(0, 400));
  return new GeminiServiceError(
    'AI service is temporarily unavailable. Your study data is safe and non-AI tools remain fully available.',
    502,
    'service_unavailable',
  );
}

export type InputContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'document'; mime_type: string; data: string };

export async function runGeminiText(opts: {
  input: string | InputContentBlock[];
  systemInstruction: string;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
}): Promise<string> {
  const ai = getClient();
  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: opts.input,
      system_instruction: opts.systemInstruction,
      generation_config: opts.thinkingLevel ? { thinking_level: opts.thinkingLevel } : undefined,
      store: false,
    });
    const text = interaction.output_text?.trim();
    if (!text) {
      throw new GeminiServiceError('AI returned an empty response. Please try again.', 502, 'bad_output');
    }
    return text;
  } catch (err) {
    throw normalizeGeminiError(err);
  }
}

export async function runGeminiJson<T>(opts: {
  input: string | InputContentBlock[];
  systemInstruction: string;
  schema: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
}): Promise<T> {
  const ai = getClient();
  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: opts.input,
      system_instruction: opts.systemInstruction,
      generation_config: opts.thinkingLevel ? { thinking_level: opts.thinkingLevel } : undefined,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: opts.schema,
      },
    });
    const raw = interaction.output_text?.trim();
    if (!raw) {
      throw new GeminiServiceError('AI returned empty structured output. Please try again.', 502, 'bad_output');
    }
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
    try {
      return JSON.parse(cleaned) as T;
    } catch {
      console.error('Failed to parse AI JSON:', cleaned.slice(0, 300));
      throw new GeminiServiceError('AI response could not be parsed cleanly. Please regenerate.', 502, 'bad_output');
    }
  } catch (err) {
    throw normalizeGeminiError(err);
  }
}

export async function runGeminiChatTurn(opts: {
  history: { role: 'user' | 'assistant'; content: string }[];
  userMessage: string;
  contextPrefix?: string;
  systemInstruction: string;
  previousInteractionId?: string | null;
}): Promise<{ text: string; interactionId: string | null }> {
  const ai = getClient();
  const fullUserText = opts.contextPrefix
    ? `${opts.contextPrefix}\n\nStudent question:\n${opts.userMessage}`
    : opts.userMessage;

  // Attempt stateful chaining first if we have a verified server-stored interaction id
  if (opts.previousInteractionId) {
    try {
      const chained = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: fullUserText,
        previous_interaction_id: opts.previousInteractionId,
        system_instruction: opts.systemInstruction,
        generation_config: { thinking_level: 'low' },
      });
      const text = chained.output_text?.trim();
      if (text) {
        return { text, interactionId: chained.id ?? null };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Free-tier interaction chains expire after 1 day (400/404) — fall back to stateless replay
      if (!/404|400|not found|expired/i.test(msg)) {
        throw normalizeGeminiError(err);
      }
    }
  }

  // Stateless replay fallback (or Turn 1)
  try {
    const transcript = opts.history
      .slice(-12)
      .map((m) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.content}`)
      .join('\n\n');
    const prompt = transcript
      ? `Previous conversation:\n${transcript}\n\n${fullUserText}`
      : fullUserText;

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: opts.systemInstruction,
      generation_config: { thinking_level: 'low' },
    });
    const text = interaction.output_text?.trim();
    if (!text) {
      throw new GeminiServiceError('AI returned an empty reply. Please try again.', 502, 'bad_output');
    }
    return { text, interactionId: interaction.id ?? null };
  } catch (err) {
    throw normalizeGeminiError(err);
  }
}
