import type { ChatMessage } from '@resolveai/shared';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import type { ReactNode } from 'react';
import Markdown from 'react-markdown';
import { Button } from '@/components/ui/button';
import { sourceLabel } from '@/features/knowledge/source-label';
import { formatDateTime } from '@/lib/dates';

export function Message({
  message,
  rate,
}: {
  message: ChatMessage;
  rate: (helpful: boolean) => void;
}) {
  const { role, text, at, sources, helpful } = message;
  if (role === 'customer') return <CustomerBubble text={text} at={at} />;
  if (role === 'agent') {
    return (
      <li className="grid w-fit max-w-[85%] gap-1">
        <p className="rounded-2xl rounded-bl-sm bg-muted px-4 py-2 break-words whitespace-pre-wrap">
          {text}
        </p>
        <p className="text-xs text-muted-foreground">
          {message.by} · <time dateTime={at}>{formatDateTime(at)}</time>
        </p>
      </li>
    );
  }
  return (
    <li className="space-y-2">
      <span className="sr-only">Assistant:</span>
      <div className="space-y-3 break-words [&_a]:underline [&_code]:font-mono [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_ul]:list-disc [&_ul]:pl-5">
        {/* No pictures: loading one would tell a stranger's server about the visitor. */}
        <Markdown disallowedElements={['img']} components={{ a: ExternalLink }}>
          {text}
        </Markdown>
      </div>
      {sources.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Source: {sources.map(sourceLabel).join(' · ')}
        </p>
      )}
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <time dateTime={at} className="mr-2">
          {formatDateTime(at)}
        </time>
        <Rate label="Helpful" on={helpful === true} onClick={() => rate(true)}>
          <ThumbsUp />
        </Rate>
        <Rate label="Not helpful" on={helpful === false} onClick={() => rate(false)}>
          <ThumbsDown />
        </Rate>
      </div>
    </li>
  );
}

export function CustomerBubble({ text, at }: { text: string; at?: string }) {
  return (
    <li className="ml-auto grid w-fit max-w-[85%] justify-items-end gap-1">
      <span className="sr-only">You:</span>
      <p className="rounded-2xl rounded-br-sm bg-primary px-4 py-2 break-words whitespace-pre-wrap text-primary-foreground">
        {text}
      </p>
      {at && (
        <time dateTime={at} className="text-xs text-muted-foreground">
          {formatDateTime(at)}
        </time>
      )}
    </li>
  );
}

function Rate({
  label,
  on,
  onClick,
  children,
}: {
  label: string;
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant={on ? 'secondary' : 'ghost'}
      size="icon-sm"
      aria-label={label}
      title={label}
      aria-pressed={on}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

const ExternalLink = ({ href, children }: { href?: string; children?: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer nofollow">
    {children}
  </a>
);
