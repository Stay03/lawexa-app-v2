'use client';

import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useSaveExamChat } from '@/lib/hooks/useAdminExams';
import { extractApiError } from '@/lib/utils/api-error';
import type { ExamChat } from '@/types/admin-exams';
import {
  addTurn,
  chatProblem,
  draftsFromTurns,
  moveTurn,
  removeTurn,
  turnInputs,
  updateTurn,
  type TurnDraft,
} from './exam-model';

interface ExamChatEditSheetProps {
  examId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The chat to edit; null adds a chat at the end. */
  chat: ExamChat | null;
  nextPosition: number;
}

/** A chat's title and its fixed user turns, each with the note on what it tests. */
export function ExamChatEditSheet({ examId, open, onOpenChange, chat, nextPosition }: ExamChatEditSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{chat ? 'Edit chat' : 'New chat'}</SheetTitle>
          <SheetDescription>
            The user turns are sent in this order. The note tells the graders what the turn tests; a turn
            with no note is graded on legal correctness only.
          </SheetDescription>
        </SheetHeader>
        {open && (
          <ChatForm
            key={chat?.id ?? 'new'}
            examId={examId}
            chat={chat}
            nextPosition={nextPosition}
            onDone={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function ChatForm({
  examId,
  chat,
  nextPosition,
  onDone,
}: {
  examId: number;
  chat: ExamChat | null;
  nextPosition: number;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(chat?.title ?? '');
  const [reference, setReference] = useState(chat?.reference ?? '');
  const [drafts, setDrafts] = useState<TurnDraft[]>(() =>
    chat ? draftsFromTurns(chat.turns) : [{ key: 'new-first', content: '', note: '' }],
  );
  const [problem, setProblem] = useState<string | null>(null);
  const saveMutation = useSaveExamChat(examId);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const found = chatProblem(title, drafts);
    setProblem(found);
    if (found) return;
    saveMutation.mutate(
      {
        chatId: chat?.id ?? null,
        data: {
          title: title.trim(),
          position: chat?.position ?? nextPosition,
          reference: reference.trim() === '' ? null : reference.trim(),
          turns: turnInputs(drafts),
        },
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          onDone();
        },
        onError: (error) => {
          const apiError = extractApiError(error);
          setProblem(apiError.message);
          toast.error(apiError.message);
        },
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-1 flex-col">
      <div className="flex-1 space-y-5 px-6 py-4">
        <div className="space-y-2">
          <Label htmlFor="exam-chat-title">Title</Label>
          <Input
            id="exam-chat-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. Pushback without a new fact"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="exam-chat-reference">Checked against (optional)</Label>
          <Textarea
            id="exam-chat-reference"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            maxLength={20000}
            rows={2}
            placeholder="e.g. Tenancy Law of Lagos State 2011, s 13"
          />
          <p className="text-xs text-muted-foreground">The source the right answer was checked against.</p>
        </div>

        <ol className="space-y-3">
          {drafts.map((draft, index) => (
            <li key={draft.key} className="space-y-2 rounded-lg border bg-muted/20 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">User turn {index + 1}</span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={index === 0}
                    onClick={() => setDrafts((current) => moveTurn(current, index, -1))}
                    aria-label={`Move turn ${index + 1} up`}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={index === drafts.length - 1}
                    onClick={() => setDrafts((current) => moveTurn(current, index, 1))}
                    aria-label={`Move turn ${index + 1} down`}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:text-destructive"
                    disabled={drafts.length === 1}
                    onClick={() => setDrafts((current) => removeTurn(current, index))}
                    aria-label={`Remove turn ${index + 1}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <Textarea
                value={draft.content}
                onChange={(event) => setDrafts((current) => updateTurn(current, index, { content: event.target.value }))}
                placeholder="What the user says"
                rows={3}
                aria-label={`User turn ${index + 1}`}
              />
              <Input
                value={draft.note}
                onChange={(event) => setDrafts((current) => updateTurn(current, index, { note: event.target.value }))}
                placeholder="What this turn tests (optional)"
                aria-label={`Note for turn ${index + 1}`}
              />
            </li>
          ))}
        </ol>

        <Button
          type="button"
          variant="outline"
          onClick={() => setDrafts((current) => addTurn(current, `new-${crypto.randomUUID()}`))}
        >
          <Plus className="mr-2 h-4 w-4" />
          Add user turn
        </Button>

        {problem && <p className="text-sm text-destructive">{problem}</p>}
      </div>
      <SheetFooter className="border-t px-6 py-4">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saveMutation.isPending}>
          {saveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save chat
        </Button>
      </SheetFooter>
    </form>
  );
}
