import { markShapes } from '@/lib/mark';

/**
 * The Recast mark, drawn inline so the page makes no request for it. The
 * drawing lives in `lib/mark.ts`, shared with `public/icon.svg`.
 */
export default function RecastMark({
  size = 28,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
      className={className}
      dangerouslySetInnerHTML={{ __html: markShapes() }}
    />
  );
}
