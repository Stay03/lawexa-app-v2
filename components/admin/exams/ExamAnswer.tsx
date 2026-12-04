'use client';

import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';

/** An agent's answer, drawn as the admin pages draw markdown. */
export function ExamAnswer({ content, emptyText }: { content: string | null; emptyText: string }) {
  if (!content) return <p className="text-sm italic text-muted-foreground">{emptyText}</p>;
  return (
    <div className="prose prose-sm max-w-none break-words dark:prose-invert [&_code]:bg-muted [&_pre]:overflow-x-auto [&_pre]:bg-muted [&_table]:block [&_table]:overflow-x-auto">
      <ReactMarkdown remarkPlugins={[remarkBreaks, remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
}

/** The fixed user message of a turn. */
export function ExamUserTurn({ content }: { content: string }) {
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2">
      <p className="mb-1 text-xs font-medium text-muted-foreground">User</p>
      <p className="whitespace-pre-wrap break-words text-sm">{content}</p>
    </div>
  );
}
