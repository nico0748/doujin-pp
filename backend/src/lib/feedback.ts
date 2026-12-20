// アプリ内フィードバックの入力の正規化。

import { normalizeText } from './text';

export const FEEDBACK_CATEGORIES = ['bug', 'request', 'other'] as const;
export const FEEDBACK_STATUSES = ['new', 'seen', 'done'] as const;
export const FEEDBACK_MAX_MESSAGE = 2000;
/** スクリーンショットの data URL の上限（文字数）。express.json の 2MB に余裕を残す */
export const FEEDBACK_MAX_IMAGE = 1_400_000;

export interface FeedbackInput {
  category: (typeof FEEDBACK_CATEGORIES)[number];
  message: string;
  pagePath: string | null;
  imageDataUrl: string | null;
  appVersion: string | null;
}

export type FeedbackParse = { ok: true; data: FeedbackInput } | { ok: false; error: string };

export function parseFeedback(raw: unknown): FeedbackParse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'invalid_body' };
  const o = raw as Record<string, unknown>;
  const category = typeof o.category === 'string' && (FEEDBACK_CATEGORIES as readonly string[]).includes(o.category)
    ? (o.category as FeedbackInput['category'])
    : 'other';
  // 本文は改行を保つので trim だけ（normalizeText と同じく NFC）
  const message = typeof o.message === 'string' ? o.message.normalize('NFC').trim() : '';
  if (!message) return { ok: false, error: 'message_required' };
  if (message.length > FEEDBACK_MAX_MESSAGE) return { ok: false, error: 'message_too_long' };

  let imageDataUrl: string | null = null;
  if (o.imageDataUrl != null && o.imageDataUrl !== '') {
    if (typeof o.imageDataUrl !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(o.imageDataUrl)) {
      return { ok: false, error: 'invalid_image' };
    }
    if (o.imageDataUrl.length > FEEDBACK_MAX_IMAGE) return { ok: false, error: 'image_too_large' };
    imageDataUrl = o.imageDataUrl;
  }

  const pagePath = typeof o.pagePath === 'string' && /^\/[^\s]{0,199}$/.test(o.pagePath) ? o.pagePath : null;
  const appVersion = normalizeText(o.appVersion)?.slice(0, 60) ?? null;
  return { ok: true, data: { category, message, pagePath, imageDataUrl, appVersion } };
}

export function feedbackStatus(v: unknown): (typeof FEEDBACK_STATUSES)[number] | null {
  return typeof v === 'string' && (FEEDBACK_STATUSES as readonly string[]).includes(v)
    ? (v as (typeof FEEDBACK_STATUSES)[number])
    : null;
}
