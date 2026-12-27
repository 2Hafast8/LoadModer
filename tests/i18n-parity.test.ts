import { describe, expect, it } from 'vitest';
import { translations } from '../src/desktop/renderer/src/i18n/translations.js';

function collectLeafStrings(obj: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (!obj || typeof obj !== 'object') return out;
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      out.set(full, value);
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [nestedKey, nestedVal] of collectLeafStrings(value, full)) {
        out.set(nestedKey, nestedVal);
      }
    }
  }
  return out;
}

const LEAKED_INDONESIAN_RE =
  /\b(Pengaturan|Performa|Aktifkan|Matikan|Tidak ada|Silakan|Berhasil|Gagal|Batal|Otomatis|Menunggu|Terhubung|Wadah|Berkas)\b/;

describe('i18n translation parity (Issue #4)', () => {
  it('keeps exact recursive key parity between en and id', () => {
    const enLeaves = collectLeafStrings(translations.en);
    const idLeaves = collectLeafStrings(translations.id);

    const missingInId = [...enLeaves.keys()].filter((k) => !idLeaves.has(k));
    const missingInEn = [...idLeaves.keys()].filter((k) => !enLeaves.has(k));

    expect(missingInId).toEqual([]);
    expect(missingInEn).toEqual([]);
    expect(enLeaves.size).toBeGreaterThan(1000);
  });

  it('contains no leaked Indonesian UI words in translations.en', () => {
    const enLeaves = collectLeafStrings(translations.en);
    const leaks: string[] = [];
    for (const [key, value] of enLeaves) {
      if (LEAKED_INDONESIAN_RE.test(value)) {
        leaks.push(`${key}: ${value}`);
      }
    }
    expect(leaks).toEqual([]);
  });
});
