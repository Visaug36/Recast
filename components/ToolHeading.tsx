import ToolIcon from '@/components/ToolIcon';
import type { TileKind } from '@/components/FormatIcon';

/**
 * The top of every tool screen: the tool's own icon, its name and one line
 * under it. One component, so every tool opens the same way.
 */
export default function ToolHeading({
  id,
  fallback,
  title,
  children,
}: {
  id: string;
  fallback: TileKind;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="mt-5 flex items-center gap-4">
      <ToolIcon id={id} fallback={fallback} size={52} />
      <div className="min-w-0">
        <h1 className="text-title text-label">{title}</h1>
        {children}
      </div>
    </div>
  );
}
