'use client';

import { useId, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { cn } from '@/lib/utils';
import type { RecordingActionItem } from '@/types/recording';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useSheetSide } from '@/v2/features/cases/cited-by/use-sheet-side';
import { COLLAB_DIALOG_SURFACE } from '@/v2/features/collab/kit/dialog-surface';
import { spacesQueries } from '@/v2/features/spaces/queries';
import { ChoiceSelect, FieldBlock } from '@/v2/features/spaces/detail/tasks/TaskBox';
import { useCreateTask } from '@/v2/features/spaces/detail/tasks/task-mutations';
import { personOptions } from '@/v2/features/spaces/detail/tasks/task-sheet-model';
import { useV2Session } from '@/v2/runtime/session-context';
import type { NotesSpace } from './notes-host';
import { extractApiError } from '@/lib/utils/api-error';
import { addToBoardFailure, matchSpokenOwner, taskTitleFor } from './recording-notes-actions';

/**
 * "Add to board" on one action item of notes posted in a Space (Arthur's yes,
 * thread e425b882, 12 December 2026). Nothing is made until the reader says
 * Add: the dialog shows who the notes say the item falls to, the member that
 * most likely is (`matchSpokenOwner`; a guess from speech is often wrong, so
 * it is only where the picker starts), and the due date, and the reader can
 * change all three. The task lands in Queued, in the channel the notes were
 * posted in, linked back to the recording.
 */
export function AddToBoardDialog({
  item,
  recordingUuid,
  space,
  onClose,
  onAdded,
}: {
  item: RecordingActionItem;
  recordingUuid: string;
  space: NotesSpace;
  onClose: () => void;
  /** The task was made: the row says "On the board" before the notes update arrives. */
  onAdded: (taskUuid: string) => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className={cn('sm:max-w-md', COLLAB_DIALOG_SURFACE)}>
        <AddForm item={item} recordingUuid={recordingUuid} space={space} onClose={onClose} onAdded={onAdded} />
      </DialogContent>
    </Dialog>
  );
}

function AddForm({
  item,
  recordingUuid,
  space,
  onClose,
  onAdded,
}: {
  item: RecordingActionItem;
  recordingUuid: string;
  space: NotesSpace;
  onClose: () => void;
  onAdded: (taskUuid: string) => void;
}) {
  const uid = useId();
  const { userId: viewerId } = useV2Session();
  const native = useSheetSide() === 'bottom';
  const membersQuery = useQuery(spacesQueries.allMembers(space.uuid, { viewerId }));
  // Only owners and editors may own a task, as on the board itself.
  const owners = useMemo(() => personOptions(membersQuery.data ?? [], [], { movers: true }), [membersQuery.data]);
  // Every failure shows in the dialog (addToBoardFailure), so no toast too.
  const create = useCreateTask(space.uuid, { silentError: true });

  const [title, setTitle] = useState(() => taskTitleFor(item));
  const [dueDate, setDueDate] = useState(item.due_date ?? '');
  // `undefined` until the members have loaded and the spoken owner was matched once.
  const [owner, setOwner] = useState<string | null | undefined>(undefined);
  const [titleError, setTitleError] = useState<string | undefined>(undefined);
  // A failed read leaves the picker empty, with "Nobody yet" picked, so Add still works.
  if (owner === undefined && !membersQuery.isPending) setOwner(matchSpokenOwner(item.owner, owners)?.uuid ?? null);
  const guessed = owner !== undefined && owner !== null && owner === matchSpokenOwner(item.owner, owners)?.uuid;

  const submit = () => {
    const trimmed = title.trim();
    if (!trimmed) {
      setTitleError('Give the task a title.');
      return;
    }
    if (!item.id) return;
    create.mutate(
      {
        title: trimmed,
        stage: 'queued',
        owner: owner ?? null,
        channel: space.channelUuid,
        thread: space.threadUuid,
        due_date: dueDate || null,
        recording: { recording_uuid: recordingUuid, action_item_id: item.id },
      },
      {
        onSuccess: (response) => {
          onAdded(response.data.uuid);
          onClose();
        },
      },
    );
  };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="flex flex-col gap-4"
    >
      <DialogHeader>
        <DialogTitle>Add to the board</DialogTitle>
        <DialogDescription>
          {item.owner ? `The notes give this to “${item.owner}”. Check who that is before it goes on the board.` : 'The notes name no one for this. Pick who has it, or leave it with nobody.'}
        </DialogDescription>
      </DialogHeader>

      <FieldBlock label="Task" htmlFor={`${uid}-title`} error={titleError} errorId={`${uid}-title-error`}>
        <Input
          id={`${uid}-title`}
          value={title}
          maxLength={200}
          onChange={(event) => {
            setTitle(event.target.value);
            setTitleError(undefined);
          }}
          autoComplete="off"
          aria-invalid={!!titleError || undefined}
          aria-describedby={titleError ? `${uid}-title-error` : undefined}
        />
      </FieldBlock>

      <FieldBlock label="Owner" htmlFor={`${uid}-owner`} errorId={`${uid}-owner-error`}>
        <ChoiceSelect
          id={`${uid}-owner`}
          native={native}
          value={owner ?? null}
          options={owners}
          emptyLabel="Nobody yet"
          placeholder={membersQuery.isPending ? 'Loading people…' : undefined}
          invalid={false}
          describedBy={guessed ? `${uid}-owner-hint` : undefined}
          onChange={(value) => setOwner(value)}
        />
        {guessed && item.owner ? (
          <p id={`${uid}-owner-hint`} className="text-muted-foreground text-xs">
            Matched from “{item.owner}” in the recording.
          </p>
        ) : null}
      </FieldBlock>

      <FieldBlock label="Due (optional)" htmlFor={`${uid}-due`} errorId={`${uid}-due-error`}>
        <Input id={`${uid}-due`} type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
      </FieldBlock>

      {create.isError ? (
        <p role="alert" className="text-destructive text-[13px]">
          {addToBoardFailure(extractApiError(create.error))}
        </p>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={create.isPending || owner === undefined}>
          {create.isPending ? 'Adding…' : 'Add to board'}
        </Button>
      </DialogFooter>
    </form>
  );
}
