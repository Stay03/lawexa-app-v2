'use client';

import { ChevronRight } from 'lucide-react';
import { format } from 'date-fns';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import type { ExamStubbedToolCall } from '@/types/admin-exams';

/** Tools the agent called that would have changed data; in an exam they answer "done" and do nothing. */
export function ExamStubbedCalls({ calls }: { calls: ExamStubbedToolCall[] }) {
  if (calls.length === 0) return null;
  return (
    <Collapsible className="group/stubbed rounded-md border bg-muted/20">
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm">
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/stubbed:rotate-90" />
        <span>Actions the agent tried (not carried out)</span>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{calls.length}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol className="space-y-3 border-t px-3 py-3">
          {calls.map((call, index) => (
            <li key={`${call.tool}-${call.at}-${index}`} className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-mono text-xs font-medium">{call.tool}</span>
                <span className="text-xs text-muted-foreground">{format(new Date(call.at), 'p')}</span>
              </div>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-muted/40 p-2 text-xs">
                {JSON.stringify(call.arguments, null, 2)}
              </pre>
            </li>
          ))}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}
