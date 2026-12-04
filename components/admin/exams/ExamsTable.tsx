'use client';

import { useRouter } from 'next/navigation';
import { format, formatDistanceToNow } from 'date-fns';
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { EXAM_GRADE_KEYS, type AdminExam } from '@/types/admin-exams';
import { EXAM_GRADE_LABELS, EXAM_GRADE_SHORT_LABELS } from './exam-model';
import { ExamAverage, ExamRunStatusBadge } from './ExamScore';

interface ExamsTableProps {
  exams: AdminExam[];
  isLoading: boolean;
  onEdit: (exam: AdminExam) => void;
  onDelete: (exam: AdminExam) => void;
}

export function ExamsTable({ exams, isLoading, onEdit, onDelete }: ExamsTableProps) {
  const router = useRouter();

  if (isLoading) {
    return (
      <div className="overflow-hidden rounded-lg border">
        <div className="bg-muted/40 px-4 py-3">
          <Skeleton className="h-5 w-full max-w-[800px]" />
        </div>
        <div className="divide-y divide-border">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="px-4 py-4">
              <Skeleton className="h-5 w-full" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (exams.length === 0) {
    return (
      <div className="rounded-lg border py-12 text-center text-muted-foreground">
        No exams yet. Create one, then add its test chats.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead className="min-w-[200px] font-semibold">Name</TableHead>
            <TableHead className="text-right font-semibold">Chats</TableHead>
            <TableHead className="text-right font-semibold">Turns</TableHead>
            <TableHead className="min-w-[180px] font-semibold">Last run</TableHead>
            {EXAM_GRADE_KEYS.map((key) => (
              <TableHead key={key} className="text-right font-semibold">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="cursor-help">{EXAM_GRADE_SHORT_LABELS[key]}</span>
                  </TooltipTrigger>
                  <TooltipContent side="top">{EXAM_GRADE_LABELS[key]}, last run</TooltipContent>
                </Tooltip>
              </TableHead>
            ))}
            <TableHead className="font-semibold">Updated</TableHead>
            <TableHead className="w-[60px]" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {exams.map((exam, index) => (
            <TableRow
              key={exam.id}
              className={cn('cursor-pointer transition-colors', index % 2 === 1 && 'bg-muted/20')}
              onClick={() => router.push(`/admin/ai/exams/${exam.id}`)}
            >
              <TableCell className="max-w-[280px]">
                <span className="block truncate font-medium">{exam.name}</span>
                {exam.description && (
                  <span className="block truncate text-xs text-muted-foreground">{exam.description}</span>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">{exam.chats_count}</TableCell>
              <TableCell className="text-right tabular-nums">{exam.turns_count}</TableCell>
              <TableCell>
                {exam.last_run ? (
                  <div className="flex items-start gap-3">
                    <ExamRunStatusBadge status={exam.last_run.status} />
                    <div className="min-w-0 text-xs">
                      <p className="truncate">{exam.last_run.agent.name}</p>
                      <p className="truncate text-muted-foreground">{exam.last_run.model.name}</p>
                    </div>
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">Never run</span>
                )}
              </TableCell>
              {EXAM_GRADE_KEYS.map((key) => (
                <TableCell key={key} className="text-right">
                  <ExamAverage score={exam.last_run?.summary?.[key]} />
                </TableCell>
              ))}
              <TableCell>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="cursor-help whitespace-nowrap text-sm text-muted-foreground">
                      {formatDistanceToNow(new Date(exam.updated_at), { addSuffix: true })}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top">{format(new Date(exam.updated_at), 'PPpp')}</TooltipContent>
                </Tooltip>
              </TableCell>
              <TableCell onClick={(event) => event.stopPropagation()}>
                {exam.abilities.update && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${exam.name}`}>
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => onEdit(exam)}>
                        <Pencil className="mr-2 h-4 w-4" />
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => onDelete(exam)}>
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
