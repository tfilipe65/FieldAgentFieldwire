"use client";
// A GET form that re-submits as soon as any field changes (filter bars).
export function AutoForm({ children, className }: { children: React.ReactNode; className?: string }) {
  return <form className={className} onChange={(e) => e.currentTarget.requestSubmit()}>{children}</form>;
}
