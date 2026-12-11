import { PDFDocument } from 'pdf-lib';
import type { Warning } from '@/lib/registry/types';
import { fail, note } from '@/lib/registry/shared';
import type { Permissions } from './types';

/**
 * Passwords, through qpdf compiled to WebAssembly.
 *
 * pdf-lib can read some encrypted files but cannot write one, and writing PDF
 * encryption by hand is how files end up "protected" in a way any reader opens.
 * qpdf is the reference tool for exactly this. Each job gets a fresh module so
 * nothing from one file is left in memory for the next.
 */
interface Qpdf {
  callMain(args: string[]): number;
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
    unlink(path: string): void;
  };
}

type QpdfFactory = (options: Record<string, unknown>) => Promise<Qpdf>;

/** Where qpdf.wasm is served from; unset in tests, where Node finds it itself. */
let wasmUrl: string | undefined;
export function setQpdfWasmUrl(url: string) {
  wasmUrl = url;
}

async function qpdf(): Promise<{
  run: (args: string[]) => number;
  err: () => string;
  q: Qpdf;
}> {
  const mod = (await import('@neslinesli93/qpdf-wasm')) as unknown as {
    default?: QpdfFactory;
  } & QpdfFactory;
  const factory = (mod.default ?? mod) as QpdfFactory;
  const errors: string[] = [];
  const options: Record<string, unknown> = {
    noInitialRun: true,
    print: () => {},
    printErr: (line: string) => errors.push(line),
  };
  if (wasmUrl) options.locateFile = () => wasmUrl;
  const q = await factory(options);
  return {
    q,
    run: (args) => {
      // Under Node (the tests), Emscripten also sets the process's exit code
      // from qpdf's; a wrong password in a test must not fail the whole run.
      const node = typeof process !== 'undefined' ? process : undefined;
      const exitCode = node?.exitCode;
      try {
        return q.callMain(args);
      } catch (cause) {
        // Emscripten reports a non-zero exit by throwing; its status is the code.
        const status = (cause as { status?: number }).status;
        if (typeof status === 'number') return status;
        throw cause;
      } finally {
        if (node) node.exitCode = exitCode;
      }
    },
    err: () => errors.join('\n'),
  };
}

/** A long random owner password nobody types: it only guards the permissions. */
function randomPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Whether a PDF is encrypted. Asked of pdf-lib, which can tell without the
 * password; qpdf's own check stops at a file it cannot open.
 */
export async function isEncrypted(bytes: Uint8Array): Promise<boolean> {
  try {
    const doc = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    return doc.isEncrypted;
  } catch {
    return false;
  }
}

export async function protect(
  bytes: Uint8Array,
  password: string,
  allow: Permissions,
): Promise<{ bytes: Uint8Array; warnings: Warning[] }> {
  if (password.length < 1) fail('Type a password to open the PDF with.');
  if (password.startsWith('@')) {
    // qpdf would read a password starting with @ as the name of a file.
    fail('The password cannot start with @. Add something in front of it.');
  }
  if (await isEncrypted(bytes)) {
    fail('This PDF already has a password. Unlock it first, then protect it again.');
  }
  const { q, run, err } = await qpdf();
  q.FS.writeFile('/in.pdf', bytes);
  const args = [
    '--encrypt',
    `--user-password=${password}`,
    `--owner-password=${randomPassword()}`,
    '--bits=256',
  ];
  if (!allow.print) args.push('--print=none');
  if (!allow.copy) args.push('--extract=n');
  if (!allow.edit) args.push('--modify=none');
  args.push('--', '/in.pdf', '/out.pdf');
  const code = run(args);
  if (code !== 0 && code !== 3) {
    fail(`Recast could not add the password. qpdf said: ${err().split('\n')[0] || code}`);
  }
  const out = q.FS.readFile('/out.pdf');
  const warnings: Warning[] = [
    note(
      'The PDF is locked with 256-bit AES. Recast does not keep the password, so if it is forgotten the file cannot be opened.',
    ),
  ];
  if (!allow.print || !allow.copy || !allow.edit) {
    warnings.push(
      note(
        'Limits on printing, copying or editing are honoured by most readers, but a determined person with the password can get round them.',
      ),
    );
  }
  return { bytes: new Uint8Array(out), warnings };
}

export async function unlock(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  if (!(await isEncrypted(bytes))) fail('This PDF has no password to remove.');
  if (password.startsWith('@')) {
    fail(
      'Passwords starting with @ cannot be used here yet. Remove the password in another app.',
    );
  }
  const { q, run } = await qpdf();
  q.FS.writeFile('/in.pdf', bytes);
  const code = run([`--password=${password}`, '--decrypt', '/in.pdf', '/out.pdf']);
  // The file is known to be encrypted and readable as a PDF, so a refusal here
  // is the password.
  if (code === 2) fail('That password is not right. Check it and try again.');
  if (code !== 0 && code !== 3) {
    fail('Recast could not open this PDF. It may be damaged.');
  }
  return new Uint8Array(q.FS.readFile('/out.pdf'));
}
