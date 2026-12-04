'use client';

import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useCreateExam, useUpdateExam } from '@/lib/hooks/useAdminExams';
import { extractApiError } from '@/lib/utils/api-error';
import type { AdminExam } from '@/types/admin-exams';

interface ExamFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The exam to edit; null creates one. */
  exam: AdminExam | null;
  onCreated?: (exam: AdminExam) => void;
}

/** Name and description of an exam. */
export function ExamFormSheet({ open, onOpenChange, exam, onCreated }: ExamFormSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{exam ? 'Edit exam' : 'New exam'}</SheetTitle>
          <SheetDescription>
            An exam is a set of scripted test chats. Add its chats after you create it.
          </SheetDescription>
        </SheetHeader>
        {open && <ExamForm key={exam?.id ?? 'new'} exam={exam} onDone={() => onOpenChange(false)} onCreated={onCreated} />}
      </SheetContent>
    </Sheet>
  );
}

function ExamForm({
  exam,
  onDone,
  onCreated,
}: {
  exam: AdminExam | null;
  onDone: () => void;
  onCreated?: (exam: AdminExam) => void;
}) {
  const [name, setName] = useState(exam?.name ?? '');
  const [description, setDescription] = useState(exam?.description ?? '');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const createMutation = useCreateExam();
  const updateMutation = useUpdateExam();
  const pending = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === '') {
      setErrors({ name: ['Give the exam a name.'] });
      return;
    }
    const data = { name: name.trim(), description: description.trim() || null };
    const callbacks = {
      onSuccess: (response: { message: string; data: AdminExam | null }) => {
        toast.success(response.message);
        if (!exam && response.data) onCreated?.(response.data);
        onDone();
      },
      onError: (error: unknown) => {
        const apiError = extractApiError(error);
        if (apiError.errors) setErrors(apiError.errors);
        toast.error(apiError.message);
      },
    };
    if (exam) updateMutation.mutate({ id: exam.id, data }, callbacks);
    else createMutation.mutate(data, callbacks);
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-1 flex-col">
      <div className="flex-1 space-y-4 px-6 py-4">
        <div className="space-y-2">
          <Label htmlFor="exam-name">Name</Label>
          <Input
            id="exam-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Expert keeps its answer under pushback"
            aria-invalid={!!errors.name}
          />
          {errors.name && <p className="text-sm text-destructive">{errors.name[0]}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="exam-description">Description</Label>
          <Textarea
            id="exam-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What this exam checks"
            rows={4}
          />
          {errors.description && <p className="text-sm text-destructive">{errors.description[0]}</p>}
        </div>
      </div>
      <SheetFooter className="border-t px-6 py-4">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {exam ? 'Save exam' : 'Create exam'}
        </Button>
      </SheetFooter>
    </form>
  );
}
