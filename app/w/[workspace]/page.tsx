import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import WorkspaceScreen from '@/components/WorkspaceScreen';
import { WORKSPACES, summary, workspace } from '@/lib/workspaces';

/** One page per workspace, written at build time. Nothing else is served. */
export function generateStaticParams() {
  return WORKSPACES.map((ws) => ({ workspace: ws.id }));
}

export const dynamicParams = false;

interface Props {
  params: Promise<{ workspace: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const ws = workspace((await params).workspace);
  if (!ws) return {};
  return {
    title: ws.name,
    description: `${ws.name} in Recast: ${summary(ws)}. Every file stays in your browser.`,
  };
}

export default async function WorkspacePage({ params }: Props) {
  const ws = workspace((await params).workspace);
  if (!ws) notFound();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <WorkspaceScreen id={ws.id} />
      </main>
      <SiteFooter />
    </div>
  );
}
