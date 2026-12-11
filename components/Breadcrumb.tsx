import Link from 'next/link';

interface Crumb {
  name: string;
  href?: string;
}

/** "Workspaces / Word / ..." with the current page last and unlinked. */
export default function Breadcrumb({ trail }: { trail: readonly Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-x-2 text-small text-secondary">
        <li>
          <Link href="/#workspaces" className="recast-motion hover:text-label">
            Workspaces
          </Link>
        </li>
        {trail.map((crumb) => (
          <li key={crumb.name} className="flex items-center gap-2">
            <span aria-hidden="true">/</span>
            {crumb.href ? (
              <Link href={crumb.href} className="recast-motion hover:text-label">
                {crumb.name}
              </Link>
            ) : (
              <span aria-current="page" className="text-label">
                {crumb.name}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
