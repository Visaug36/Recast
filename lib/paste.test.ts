import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { pastedFiles, usePastedFiles } from './paste';

function paste(files: File[], target: EventTarget = document.body): ClipboardEvent {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files,
      items: files.map((f) => ({ kind: 'file', getAsFile: () => f })),
    },
  });
  Object.defineProperty(event, 'target', { value: target });
  return event;
}

describe('pasted files', () => {
  it('takes a pasted document as it is', () => {
    const file = new File(['%PDF-'], 'lease.pdf', { type: 'application/pdf' });
    expect(pastedFiles(paste([file]))).toEqual([file]);
  });

  it('gives each screenshot its own name', () => {
    const shot = () => new File(['x'], 'image.png', { type: 'image/png' });
    const [a] = pastedFiles(paste([shot()]));
    const [b] = pastedFiles(paste([shot()]));
    expect(a!.name).toMatch(/^Pasted \d+\.png$/);
    expect(b!.name).not.toBe(a!.name);
    expect(a!.type).toBe('image/png');
  });

  it('names a nameless JPEG with .jpg', () => {
    const [file] = pastedFiles(paste([new File(['x'], '', { type: 'image/jpeg' })]));
    expect(file!.name).toMatch(/\.jpg$/);
  });

  it('leaves a paste into a text box alone', () => {
    const box = document.createElement('textarea');
    document.body.append(box);
    const file = new File(['x'], 'image.png', { type: 'image/png' });
    expect(pastedFiles(paste([file], box))).toEqual([]);
    box.remove();
  });

  it('ignores a paste of plain text', () => {
    expect(pastedFiles(paste([]))).toEqual([]);
  });

  it('adds what is pasted to the page, and stops when the page closes', () => {
    const add = vi.fn();
    const { unmount } = renderHook(() => usePastedFiles(add));
    const file = new File(['%PDF-'], 'a.pdf', { type: 'application/pdf' });
    const event = paste([file]);
    window.dispatchEvent(event);
    expect(add).toHaveBeenCalledWith([file]);
    expect(event.defaultPrevented).toBe(true);
    unmount();
    window.dispatchEvent(paste([file]));
    expect(add).toHaveBeenCalledTimes(1);
  });
});
