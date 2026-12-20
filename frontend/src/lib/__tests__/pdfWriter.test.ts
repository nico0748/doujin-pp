import { describe, expect, it } from 'vitest';
import { buildPdf, pdfString } from '../pdfWriter';

describe('PDF ライター', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdf = buildPdf([
    { jpeg, pixelWidth: 10, pixelHeight: 20, widthPt: 595.28, heightPt: 841.89 },
    { jpeg, pixelWidth: 20, pixelHeight: 10, widthPt: 841.89, heightPt: 595.28 },
  ], { title: '巡回ルート' });
  const text = new TextDecoder('latin1').decode(pdf);

  it('ヘッダ・ページ数・終端', () => {
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text).toContain('/Type /Pages /Kids [4 0 R 7 0 R] /Count 2');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('xref の各オフセットが「n 0 obj」を指す', () => {
    const startxref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');
    const entries = text.slice(startxref).split('\n').slice(3, 3 + 9);
    entries.forEach((e, i) => {
      const off = Number(e.slice(0, 10));
      expect(text.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
  });

  it('画像の長さとストリーム', () => {
    expect(text).toContain('/Width 10 /Height 20 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length 4');
    expect(text).toContain('q 841.89 0 0 595.28 0 0 cm /Im0 Do Q');
  });

  it('日本語のタイトルは UTF-16BE', () => {
    expect(pdfString('abc(1)')).toBe('(abc\\(1\\))');
    expect(pdfString('巡回')).toBe('<FEFF5DE156DE>');
  });
});
