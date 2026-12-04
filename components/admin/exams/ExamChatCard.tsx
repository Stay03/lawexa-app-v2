'use client';

import { useState } from 'react';
import { MessageSquare, Pencil, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { ExamChat } from '@/types/admin-exams';

/** A reference this long gets clamped to three lines with a "Show more". */
const LONG_REFERENCE = 280;

/** The source the chat's law was checked against; long ones open on request. */
function ExamReference({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > LONG_REFERENCE;
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <p className={cn('whitespace-pre-wrap break-words', long && !open && 'line-clamp-3')}>
        Checked against: {text}
      </p>
      {long && (
        <button type="button" className="text-primary hover:underline" onClick={() => setOpen((value) => !value)}>
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}

interface ExamChatCardProps {
  chat: ExamChat;
  /** False for review-only people: no edit or delete. */
  editable: boolean;
  onEdit: (chat: ExamChat) => void;
  onDelete: (chat: ExamChat) => void;
}

/** One test chat: its fixed user turns in order, each with what it tests. */
export function ExamChatCard({ chat, editable, onEdit, onDelete }: ExamChatCardProps) {
  const turns = [...chat.turns].sort((a, b) => a.position - b.position);
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="flex min-w-0 items-center gap-2">
          <MessageSquare className="h-4 w-4 shrink-0 text-muted-foreground" />
          <CardTitle className="truncate text-base">{chat.title}</CardTitle>
          <span className="shrink-0 text-xs text-muted-foreground">
            {turns.length} {turns.length === 1 ? 'turn' : 'turns'}
          </span>
        </div>
        {editable && (
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => onEdit(chat)}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-destructive hover:text-destructive"
              onClick={() => onDelete(chat)}
              aria-label={`Delete ${chat.title}`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {chat.reference && <ExamReference text={chat.reference} />}
        <ol className="space-y-3">
          {turns.map((turn, index) => (
            <li key={turn.id} className="grid grid-cols-[2rem_1fr] gap-2">
              <span className="pt-0.5 text-right font-mono text-xs tabular-nums text-muted-foreground">{index + 1}</span>
              <div className="min-w-0 space-y-1">
                <p className="whitespace-pre-wrap break-words text-sm">{turn.content}</p>
                {turn.note ? (
                  <p className="text-xs text-muted-foreground">Tests: {turn.note}</p>
                ) : (
                  <p className="text-xs text-muted-foreground/70">No note: graded on legal correctness only</p>
                )}
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
