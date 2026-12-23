import { chatMessageSchema } from '@resolveai/shared';
import type { KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

/** Where a chat message is written. Enter sends it, Shift+Enter starts a new line. */
export function MessageBox({
  label,
  placeholder,
  text,
  setText,
  send,
  disabled,
}: {
  label: string;
  placeholder: string;
  text: string;
  setText: (text: string) => void;
  send: (text: string) => void;
  disabled: boolean;
}) {
  const canSend = !disabled && chatMessageSchema.safeParse({ text }).success;
  const submit = () => {
    if (canSend) send(text.trim());
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // While an input method is composing, Enter picks a word.
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    submit();
  };
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Textarea
        aria-label={label}
        placeholder={placeholder}
        rows={1}
        maxLength={1_000}
        className="max-h-40 min-h-9"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <Button type="submit" disabled={!canSend}>
        Send
      </Button>
    </form>
  );
}

export function TypingDots({ who }: { who: string }) {
  return (
    <div role="status" className="flex gap-1 py-2">
      <span className="sr-only">{who} is typing</span>
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          aria-hidden
          className="size-2 animate-pulse rounded-full bg-muted-foreground"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </div>
  );
}
