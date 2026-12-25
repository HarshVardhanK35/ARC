import type { ReactNode } from "react";
import { usePageTitle } from "../hooks/usePageTitle";

// docTitle: the browser-tab title when it should differ from the visible heading (for example the Practice tabs).
export function PageHeader({ title, subtitle, children, docTitle }: { title: string; subtitle?: string; children?: ReactNode; docTitle?: string }) {
  usePageTitle(docTitle ?? title);
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl leading-[1.2] font-semibold text-arc-text tablet:text-[28px] desktop:text-[32px]">{title}</h1>
        {subtitle && <p className="mt-2 max-w-[560px] text-[15px] leading-normal text-arc-text-muted">{subtitle}</p>}
      </div>
      {children}
    </header>
  );
}

// Honest empty state: no fabricated data, says what will appear and when it is built.
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="rounded-arc-card border border-dashed border-arc-border-strong bg-arc-surface p-6 tablet:p-8" aria-label={title}>
      <h2 className="text-base font-medium">{title}</h2>
      {children && <div className="mt-2 max-w-2xl text-sm text-arc-text-muted">{children}</div>}
    </section>
  );
}
