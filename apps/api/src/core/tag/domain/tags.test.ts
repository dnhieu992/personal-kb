import { describe, expect, it } from 'vitest';
import { normalizeTags } from './tags';

describe('normalizeTags', () => {
  it('lowercases, trims, dedupes', () => {
    expect(normalizeTags([' Bug-Fix ', 'bug-fix', 'Architecture', 'daily  log'])).toEqual(['bug-fix', 'architecture', 'daily log']);
  });
  it('drops a leading # and empty values', () => {
    expect(normalizeTags(['#auth', 'auth', '  ', '#'])).toEqual(['auth']);
  });
});
