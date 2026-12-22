import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 px-6">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="text-muted-foreground">Check the address, or go back to the start page.</p>
      <Button asChild>
        <Link to="/">Go to start page</Link>
      </Button>
    </main>
  );
}
