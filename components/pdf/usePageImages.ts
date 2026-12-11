'use client';

import { useEffect, useState } from 'react';
import { pdfThumbnails } from '@/lib/jobs/runner';
import type { Progress } from '@/lib/registry/types';

export interface PageImages {
  /** One object URL per requested page, in the order asked for. */
  urls: string[];
  progress?: Progress;
  error?: string;
}

/**
 * Pictures of a PDF's pages, drawn in the worker and kept as object URLs for
 * as long as the component that asked is on screen.
 *
 * `pages` is compared by value, so a new array with the same pages does not
 * draw them again.
 */
export function usePageImages(
  file: File | undefined,
  width: number,
  pages?: readonly number[],
): PageImages {
  const key = pages ? pages.join(',') : 'all';
  const [state, setState] = useState<PageImages & { for?: unknown[] }>({ urls: [] });

  useEffect(() => {
    if (!file) return;
    let live = true;
    let urls: string[] = [];
    const ask = [file, width, key];
    const wanted = key === 'all' ? undefined : key.split(',').map(Number);
    void pdfThumbnails(file, width, wanted, (progress) => {
      if (live) setState({ urls: [], progress, for: ask });
    }).then((answer) => {
      if (!live) return;
      if ('error' in answer) {
        setState({ urls: [], error: answer.error, for: ask });
        return;
      }
      urls = answer.thumbs.map((blob) => URL.createObjectURL(blob));
      setState({ urls, for: ask });
    });
    return () => {
      live = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [file, width, key]);

  // An answer for other pages, or another file, is not shown while the new one draws.
  const current =
    state.for?.[0] === file && state.for?.[1] === width && state.for?.[2] === key;
  return current
    ? { urls: state.urls, progress: state.progress, error: state.error }
    : { urls: [] };
}
