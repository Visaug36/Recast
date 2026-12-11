import { afterEach, describe, expect, it, vi } from 'vitest';
import { RECENT_LIMIT, readRecent, remember } from './recent';

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

const tool = (id: string) => ({ id, name: id, href: `/w/${id}/` });

describe('recent tools', () => {
  it('puts the newest first and forgets the oldest', () => {
    for (const id of ['a', 'b', 'c', 'd']) remember(tool(id));
    expect(readRecent().map((t) => t.id)).toEqual(['d', 'c', 'b']);
    expect(readRecent()).toHaveLength(RECENT_LIMIT);
  });

  it('moves a revisited tool to the front instead of listing it twice', () => {
    remember(tool('a'));
    remember(tool('b'));
    remember(tool('a'));
    expect(readRecent().map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('reads a broken or tampered store as empty', () => {
    window.localStorage.setItem('recast:recent', '{not json');
    expect(readRecent()).toEqual([]);
    window.localStorage.setItem(
      'recast:recent',
      JSON.stringify([{ id: 'x', name: 'x', href: 'https://elsewhere.example/' }, 7]),
    );
    expect(readRecent()).toEqual([]);
  });

  it('carries on when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => remember(tool('a'))).not.toThrow();
    expect(readRecent()).toEqual([]);
  });
});
