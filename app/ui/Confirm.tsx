"use client";
// A submit button that asks "are you sure?" first. formAction lets it submit its form to a different action.
export function ConfirmButton({ children, message, className, formAction }: { children: React.ReactNode; message: string; className?: string; formAction?: (fd: FormData) => void | Promise<void> }) {
  return <button className={className} formAction={formAction} onClick={(e) => { if (!confirm(message)) e.preventDefault(); }}>{children}</button>;
}
