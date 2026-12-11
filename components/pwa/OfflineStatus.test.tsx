import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PwaState } from '@/lib/pwa/client';
import type { GroupStatus, Status } from '@/lib/pwa/sw-core';
import OfflineStatus from './OfflineStatus';
import UpdateNotice from './UpdateNotice';

const keep = vi.fn(() => Promise.resolve());
const install = vi.fn(() => Promise.resolve());
const applyUpdate = vi.fn();
let state: PwaState;

vi.mock('./usePwa', () => ({ usePwa: () => state }));
vi.mock('@/lib/pwa/client', () => ({
  keep: (...a: unknown[]) => keep(...(a as [])),
  install: () => install(),
  applyUpdate: () => applyUpdate(),
}));

const g = (have: number, total: number, mb: number): GroupStatus => ({
  have,
  total,
  haveBytes: (have / total) * mb * 1e6,
  totalBytes: mb * 1e6,
});

function with_(status: Partial<Status> | null, extra: Partial<PwaState> = {}) {
  state = {
    supported: status !== null,
    updateReady: false,
    canInstall: false,
    installed: false,
    status: status
      ? {
          shell: g(1, 1, 4),
          engine: g(1, 1, 9),
          ocr: g(1, 1, 9),
          cjk: g(1, 1, 7),
          ...status,
        }
      : null,
    ...extra,
  };
}

beforeEach(() => {
  keep.mockClear();
  install.mockClear();
});

describe('the offline line', () => {
  it('says nothing where there is no worker and nothing to install', () => {
    with_(null);
    const { container } = render(<OfflineStatus />);
    expect(container).toBeEmptyDOMElement();
  });

  it('counts the download instead of claiming offline too early', () => {
    with_({ engine: g(1, 4, 8) });
    render(<OfflineStatus />);
    expect(screen.getByTestId('offline-status')).toHaveTextContent(
      'Getting ready to work offline: 50%',
    );
  });

  it('offers to keep the optional parts now, with their size', () => {
    with_({ ocr: g(0, 4, 8.7), cjk: g(2, 5, 7.4) });
    render(<OfflineStatus />);
    expect(screen.getByTestId('offline-status')).toHaveTextContent(/^Works offline\./);
    fireEvent.click(screen.getByRole('button', { name: 'Keep them now, 13 MB' }));
    expect(keep).toHaveBeenCalledWith(['ocr', 'cjk']);
  });

  it('says when every tool works offline', () => {
    with_({});
    render(<OfflineStatus />);
    expect(screen.getByTestId('offline-status')).toHaveTextContent(
      'Works offline, every tool included.',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows Install only while the browser offers it', () => {
    with_({}, { canInstall: true });
    const { rerender } = render(<OfflineStatus />);
    fireEvent.click(screen.getByRole('button', { name: 'Install Recast' }));
    expect(install).toHaveBeenCalled();
    with_({}, { canInstall: true, installed: true });
    rerender(<OfflineStatus />);
    expect(screen.queryByRole('button', { name: 'Install Recast' })).toBeNull();
  });
});

describe('the new-version notice', () => {
  it('waits to be asked before it reloads', () => {
    with_({}, { updateReady: false });
    const { rerender } = render(<UpdateNotice />);
    expect(screen.queryByRole('status')).toBeNull();
    with_({}, { updateReady: true });
    rerender(<UpdateNotice />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'A new version of Recast is ready.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(applyUpdate).toHaveBeenCalledTimes(1);
  });
});
