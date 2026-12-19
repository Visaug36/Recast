import { describe, expect, it } from 'vitest';
import { batchRows } from './batch';

describe('the QR batch list', () => {
  it('keeps a typed line of text whole, commas and semicolons in it', () => {
    expect(batchRows('Hello, world', false)[0]!.text).toBe('Hello, world');
    expect(batchRows('WIFI:T:WPA;S:Home;P:pw;;', false)[0]!.text).toBe(
      'WIFI:T:WPA;S:Home;P:pw;;',
    );
  });

  it('names the file from a second column in a CSV, a tab or a link list', () => {
    expect(batchRows('text,name\nHello, world', false, true)[0]).toEqual({
      text: 'Hello',
      name: 'world',
    });
    expect(batchRows('Hello\tgreeting', false)[0]).toEqual({
      text: 'Hello',
      name: 'greeting',
    });
    expect(batchRows('https://example.com/menu,menu', true)[0]).toEqual({
      text: 'https://example.com/menu',
      name: 'menu',
    });
  });

  it('never gives two files the same name, whatever the case', () => {
    const names = batchRows('a\na\na-2\nA', false).map((r) => r.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });
});
