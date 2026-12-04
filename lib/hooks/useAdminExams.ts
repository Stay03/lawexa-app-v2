'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminExamsApi } from '@/lib/api/admin-exams';
import { EXAM_RUN_POLL_MS, runIsActive } from '@/components/admin/exams/exam-model';
import type {
  AdminExamData,
  AdminExamRunsParams,
  AdminExamsParams,
  ExamChatInput,
  ExamReviewData,
  ExamStartRunData,
} from '@/types/admin-exams';

export const adminExamKeys = {
  all: ['admin', 'ai', 'exams'] as const,
  exams: () => [...adminExamKeys.all, 'exams'] as const,
  examsList: (params: AdminExamsParams) => [...adminExamKeys.exams(), 'list', params] as const,
  examDetail: (id: number) => [...adminExamKeys.exams(), 'detail', id] as const,
  runs: () => [...adminExamKeys.all, 'runs'] as const,
  runsList: (params: AdminExamRunsParams) => [...adminExamKeys.runs(), 'list', params] as const,
  runDetail: (id: number) => [...adminExamKeys.runs(), 'detail', id] as const,
  compare: (a: number, b: number) => [...adminExamKeys.runs(), 'compare', a, b] as const,
};

// ============================================
// Exams
// ============================================

export function useAdminExams(params: AdminExamsParams = {}) {
  return useQuery({
    queryKey: adminExamKeys.examsList(params),
    queryFn: () => adminExamsApi.getExams(params),
    staleTime: 30 * 1000,
  });
}

export function useAdminExam(id: number) {
  return useQuery({
    queryKey: adminExamKeys.examDetail(id),
    queryFn: () => adminExamsApi.getExam(id),
    enabled: !!id,
    staleTime: 30 * 1000,
  });
}

export function useCreateExam() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: AdminExamData) => adminExamsApi.createExam(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminExamKeys.exams() });
    },
  });
}

export function useUpdateExam() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: AdminExamData }) => adminExamsApi.updateExam(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminExamKeys.exams() });
    },
  });
}

export function useDeleteExam() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => adminExamsApi.deleteExam(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminExamKeys.exams() });
      queryClient.invalidateQueries({ queryKey: adminExamKeys.runs() });
    },
  });
}

// ============================================
// Chats
// ============================================

/** Saving or deleting a chat changes the exam's chat and turn counts too. */
function useChatMutation<V, R>(mutationFn: (variables: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminExamKeys.exams() });
    },
  });
}

export function useSaveExamChat(examId: number) {
  return useChatMutation(({ chatId, data }: { chatId: number | null; data: ExamChatInput }) =>
    chatId === null ? adminExamsApi.createChat(examId, data) : adminExamsApi.updateChat(examId, chatId, data),
  );
}

export function useDeleteExamChat(examId: number) {
  return useChatMutation((chatId: number) => adminExamsApi.deleteChat(examId, chatId));
}

// ============================================
// Runs
// ============================================

/** The runs list; read again every few seconds while any shown run is still working. */
export function useAdminExamRuns(params: AdminExamRunsParams = {}) {
  return useQuery({
    queryKey: adminExamKeys.runsList(params),
    queryFn: () => adminExamsApi.getRuns(params),
    staleTime: 10 * 1000,
    refetchInterval: (query) =>
      query.state.data?.data.some((run) => runIsActive(run.status)) ? EXAM_RUN_POLL_MS : false,
  });
}

/** One run; read every 3 s while it is queued or running (no push for admin yet). */
export function useAdminExamRun(id: number) {
  return useQuery({
    queryKey: adminExamKeys.runDetail(id),
    queryFn: () => adminExamsApi.getRun(id),
    enabled: !!id,
    staleTime: 0,
    refetchInterval: (query) => {
      const run = query.state.data?.data;
      return run && runIsActive(run.status) ? EXAM_RUN_POLL_MS : false;
    },
  });
}

export function useStartExamRun(examId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: ExamStartRunData) => adminExamsApi.startRun(examId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminExamKeys.runs() });
      queryClient.invalidateQueries({ queryKey: adminExamKeys.exams() });
    },
  });
}

export function useCancelExamRun() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => adminExamsApi.cancelRun(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminExamKeys.runs() });
      queryClient.invalidateQueries({ queryKey: adminExamKeys.exams() });
    },
  });
}

export function useReviewExamTurn(runId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ turnId, data }: { turnId: number; data: ExamReviewData }) =>
      adminExamsApi.reviewTurn(runId, turnId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminExamKeys.runs() });
    },
  });
}

export function useCompareExamRuns(a: number, b: number) {
  return useQuery({
    queryKey: adminExamKeys.compare(a, b),
    queryFn: () => adminExamsApi.compareRuns(a, b),
    enabled: !!a && !!b,
    staleTime: 30 * 1000,
    retry: false,
  });
}
