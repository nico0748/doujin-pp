import { ApiError } from './api';

/** 仲間ボードの API エラーを画面に出す文に */
export function boardErrorMessage(e: unknown): string {
  const code = e instanceof ApiError ? (e.payload as { error?: string; limit?: number } | null)?.error : null;
  const limit = e instanceof ApiError ? (e.payload as { limit?: number } | null)?.limit : null;
  switch (code) {
    case 'invalid_code': return '参加コードが見つかりません。もう一度確かめてください。';
    case 'board_full': return `このボードは満員です（${limit ?? 20} 人まで）。`;
    case 'board_limit': return `ボードはこれ以上作れません・入れません（${limit ?? ''} 件まで）。使わないボードを消すか抜けてください。`;
    case 'too_many_requests': return '試行回数が多すぎます。しばらく待ってからもう一度どうぞ。';
    case 'name_required': return 'ボードの名前を入れてください。';
    case 'entry_limit': return `ボードに入れられるサークルは ${limit ?? 500} 件までです。`;
    default:
      if (typeof navigator !== 'undefined' && !navigator.onLine) return 'オフラインです。つながってからもう一度どうぞ。';
      return 'うまくいきませんでした。時間をおいてもう一度どうぞ。';
  }
}
