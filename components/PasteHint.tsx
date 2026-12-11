/**
 * Pasting works on every page that takes files, but nobody guesses it. Shown
 * only where there is a mouse, because a phone's paste does not carry files.
 */
export default function PasteHint() {
  return (
    <p className="mt-2 hidden text-[14px] text-secondary pointer-fine:block">
      Or paste with Ctrl or Cmd and V.
    </p>
  );
}
