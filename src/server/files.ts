import crypto from 'crypto';
import { PDFParse } from 'pdf-parse';

export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB per file
export const MAX_ATTACHMENTS_PER_NOTE = 5;
export const MAX_USER_STORAGE_BYTES = 50 * 1024 * 1024; // 50 MB per user
export const MAX_EXTRACTED_CHARS = 24000;

export const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

export interface FileValidationResult {
  valid: boolean;
  error?: string;
  normalizedMime?: string;
}

function startsWithBytes(buf: Buffer, bytes: number[]): boolean {
  if (buf.length < bytes.length) return false;
  return bytes.every((b, idx) => buf[idx] === b);
}

function looksLikeValidUtf8Text(buf: Buffer): boolean {
  if (buf.length === 0) return true;
  // Reject null bytes (likely binary disguised as text)
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) return false;
  }
  const decoded = buf.toString('utf8');
  return !decoded.includes('\uFFFD\uFFFD\uFFFD');
}

export function validateAttachmentBuffer(
  fileName: string,
  declaredMime: string,
  buffer: Buffer,
): FileValidationResult {
  if (buffer.length === 0) {
    return { valid: false, error: 'File is empty.' };
  }
  if (buffer.length > MAX_FILE_BYTES) {
    return { valid: false, error: 'File exceeds the 5 MB limit.' };
  }

  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  const mime = (declaredMime || '').toLowerCase().trim();

  // Check dangerous extensions regardless of declared MIME
  if (['html', 'htm', 'svg', 'js', 'mjs', 'cjs', 'exe', 'sh', 'php', 'bat'].includes(ext)) {
    return { valid: false, error: 'This file type is not allowed for safety reasons.' };
  }

  if (mime === 'application/pdf' || ext === 'pdf') {
    if (!startsWithBytes(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
      return { valid: false, error: 'File contents do not match a valid PDF signature.' };
    }
    return { valid: true, normalizedMime: 'application/pdf' };
  }

  if (mime === 'image/png' || ext === 'png') {
    if (!startsWithBytes(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
      return { valid: false, error: 'File contents do not match a valid PNG image.' };
    }
    return { valid: true, normalizedMime: 'image/png' };
  }

  if (mime === 'image/jpeg' || ext === 'jpg' || ext === 'jpeg') {
    if (!startsWithBytes(buffer, [0xff, 0xd8, 0xff])) {
      return { valid: false, error: 'File contents do not match a valid JPEG image.' };
    }
    return { valid: true, normalizedMime: 'image/jpeg' };
  }

  if (mime === 'image/webp' || ext === 'webp') {
    const isRiff = startsWithBytes(buffer, [0x52, 0x49, 0x46, 0x46]);
    const isWebp = buffer.length >= 12 && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!isRiff || !isWebp) {
      return { valid: false, error: 'File contents do not match a valid WEBP image.' };
    }
    return { valid: true, normalizedMime: 'image/webp' };
  }

  if (mime === 'text/plain' || mime === 'text/markdown' || mime === 'text/csv' || ['txt', 'md', 'csv'].includes(ext)) {
    if (!looksLikeValidUtf8Text(buffer)) {
      return { valid: false, error: 'Text file contains invalid binary data.' };
    }
    const resolved = ext === 'md' ? 'text/markdown' : ext === 'csv' ? 'text/csv' : 'text/plain';
    return { valid: true, normalizedMime: resolved };
  }

  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    ext === 'pptx'
  ) {
    // ZIP magic bytes (PK\x03\x04)
    if (!startsWithBytes(buffer, [0x50, 0x4b, 0x03, 0x04])) {
      return { valid: false, error: 'Office document signature is invalid.' };
    }
    const resolved =
      ext === 'pptx' || mime.includes('presentation')
        ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    return { valid: true, normalizedMime: resolved };
  }

  if (!ALLOWED_MIME_TYPES.has(mime)) {
    return {
      valid: false,
      error: 'Supported formats: PDF, TXT, MD, CSV, PNG, JPG, WEBP, DOCX, PPTX.',
    };
  }

  return { valid: true, normalizedMime: mime };
}

export interface ExtractionResult {
  extractedText: string | null;
  status: 'processed' | 'needs_multimodal' | 'unsupported' | 'failed';
  note: string | null;
}

export async function extractTextFromAttachment(
  mimeType: string,
  buffer: Buffer,
): Promise<ExtractionResult> {
  if (mimeType === 'text/plain' || mimeType === 'text/markdown' || mimeType === 'text/csv') {
    const raw = buffer.toString('utf8').replace(/\0/g, '').trim();
    const truncated = raw.length > MAX_EXTRACTED_CHARS;
    return {
      extractedText: truncated ? raw.slice(0, MAX_EXTRACTED_CHARS) : raw,
      status: raw.length > 0 ? 'processed' : 'failed',
      note: raw.length === 0 ? 'File contained no readable text.' : truncated ? `Truncated to first ${MAX_EXTRACTED_CHARS.toLocaleString()} characters.` : null,
    };
  }

  if (mimeType === 'application/pdf') {
    let parser: PDFParse | null = null;
    try {
      parser = new PDFParse({ data: buffer });
      const res = await parser.getText();
      const cleaned = (res?.text ?? '').replace(/\0/g, '').replace(/\s+\n/g, '\n').trim();
      if (cleaned.length >= 20) {
        const truncated = cleaned.length > MAX_EXTRACTED_CHARS;
        return {
          extractedText: truncated ? cleaned.slice(0, MAX_EXTRACTED_CHARS) : cleaned,
          status: 'processed',
          note: truncated
            ? `Extracted text truncated to first ${MAX_EXTRACTED_CHARS.toLocaleString()} characters.`
            : null,
        };
      }
      return {
        extractedText: null,
        status: 'needs_multimodal',
        note: 'This PDF appears to be scanned or image-based. Use "Extract with AI" to read it with Gemini.',
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to parse PDF.';
      const isPassword = /password|encrypted/i.test(message);
      return {
        extractedText: null,
        status: 'failed',
        note: isPassword
          ? 'PDF is password-protected and cannot be extracted automatically.'
          : 'PDF could not be parsed cleanly. It remains downloadable, or you can re-upload an unlocked PDF.',
      };
    } finally {
      if (parser) {
        try {
          await parser.destroy();
        } catch {
          // ignore destroy errors
        }
      }
    }
  }

  if (mimeType.startsWith('image/')) {
    return {
      extractedText: null,
      status: 'needs_multimodal',
      note: 'Image saved. Use "Extract with AI" or select this note in AI Study Buddy to analyze it.',
    };
  }

  return {
    extractedText: null,
    status: 'unsupported',
    note: 'Saved for download. Convert DOCX/PPTX to PDF or TXT for automatic text extraction.',
  };
}

export function sha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function getActiveStorageBackend(): 'gcs' | 'postgres' {
  // GCS mode activates only when externally configured with GCS_BUCKET_NAME
  return process.env['GCS_BUCKET_NAME'] ? 'gcs' : 'postgres';
}
