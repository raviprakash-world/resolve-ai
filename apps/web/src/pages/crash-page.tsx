import { Button } from '@/components/ui/button';

/** For errors in the app itself. Pages show failed requests themselves. */
export function CrashPage() {
  return (
    <main
      role="alert"
      className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 px-6"
    >
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-muted-foreground">This page could not be shown. Load it again.</p>
      <Button onClick={() => location.reload()}>Load again</Button>
    </main>
  );
}
