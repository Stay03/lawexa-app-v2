'use client';

import { useState, type FormEvent } from 'react';
import { Loader2, Play } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAdminAiAgents, useAdminAiModels } from '@/lib/hooks/useAdminAi';
import { useStartExamRun } from '@/lib/hooks/useAdminExams';
import { extractApiError } from '@/lib/utils/api-error';
import type { AdminExamRun } from '@/types/admin-exams';

const AGENTS_OWN_MODEL = 'agent';
const AGENTS_OWN_SWITCH = 'agent';

interface RunExamDialogProps {
  examId: number;
  examName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: (run: AdminExamRun) => void;
}

/** Run an exam against a chosen agent, on that agent's model or another. */
export function RunExamDialog({ examId, examName, open, onOpenChange, onStarted }: RunExamDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Run exam</DialogTitle>
          <DialogDescription>
            Sends every chat of {examName} to the agent you pick, then grades each answer. Each run makes paid
            model calls up to its call cap; the run page shows the cost.
          </DialogDescription>
        </DialogHeader>
        {open && <RunForm examId={examId} onDone={() => onOpenChange(false)} onStarted={onStarted} />}
      </DialogContent>
    </Dialog>
  );
}

function RunForm({
  examId,
  onDone,
  onStarted,
}: {
  examId: number;
  onDone: () => void;
  onStarted: (run: AdminExamRun) => void;
}) {
  const [agentId, setAgentId] = useState('');
  const [modelId, setModelId] = useState(AGENTS_OWN_MODEL);
  const [label, setLabel] = useState('');
  const [turnNotes, setTurnNotes] = useState<string>(AGENTS_OWN_SWITCH);
  const [problem, setProblem] = useState<string | null>(null);
  const { data: agentsData, isLoading: agentsLoading } = useAdminAiAgents({ per_page: 100, active_only: true });
  const { data: modelsData, isLoading: modelsLoading } = useAdminAiModels({ per_page: 100 });
  const startMutation = useStartExamRun(examId);
  const agents = agentsData?.data ?? [];
  const models = modelsData?.data ?? [];
  const agentModel = agents.find((agent) => String(agent.id) === agentId)?.model;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!agentId) {
      setProblem('Pick an agent.');
      return;
    }
    setProblem(null);
    startMutation.mutate(
      {
        agent_id: Number(agentId),
        ...(modelId !== AGENTS_OWN_MODEL ? { model_id: Number(modelId) } : {}),
        ...(label.trim() ? { label: label.trim() } : {}),
        ...(turnNotes === 'on' || turnNotes === 'off' ? { turn_notes: turnNotes } : {}),
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          onDone();
          if (response.data) onStarted(response.data);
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
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="exam-run-agent">Agent</Label>
        <Select value={agentId} onValueChange={setAgentId} disabled={agentsLoading}>
          <SelectTrigger id="exam-run-agent" className="w-full">
            <SelectValue placeholder={agentsLoading ? 'Loading agents' : 'Pick an agent'} />
          </SelectTrigger>
          <SelectContent>
            {agents.map((agent) => (
              <SelectItem key={agent.id} value={String(agent.id)}>
                {agent.display_name || agent.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="exam-run-model">Model</Label>
        <Select value={modelId} onValueChange={setModelId} disabled={modelsLoading}>
          <SelectTrigger id="exam-run-model" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={AGENTS_OWN_MODEL}>
              Agent&apos;s own model{agentModel ? ` (${agentModel.name})` : ''}
            </SelectItem>
            {models.map((model) => (
              <SelectItem key={model.id} value={String(model.id)}>
                {model.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="exam-run-turn-notes">Turn notes</Label>
        <Select value={turnNotes} onValueChange={setTurnNotes}>
          <SelectTrigger id="exam-run-turn-notes" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={AGENTS_OWN_SWITCH}>Agent&apos;s own setting</SelectItem>
            <SelectItem value="on">On</SelectItem>
            <SelectItem value="off">Off</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="exam-run-label">Label (optional)</Label>
        <Input
          id="exam-run-label"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="e.g. Before the prompt fix"
        />
      </div>
      {problem && <p className="text-sm text-destructive">{problem}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={startMutation.isPending}>
          {startMutation.isPending ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Play className="mr-2 h-4 w-4" />
          )}
          Run exam
        </Button>
      </DialogFooter>
    </form>
  );
}
