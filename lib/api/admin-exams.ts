import { apiClient } from './client';
import type {
  AdminExam,
  AdminExamCompare,
  AdminExamData,
  AdminExamDetail,
  AdminExamDetailResponse,
  AdminExamListResponse,
  AdminExamMutationResponse,
  AdminExamRun,
  AdminExamRunDetail,
  AdminExamRunsParams,
  AdminExamsParams,
  ExamChat,
  ExamChatInput,
  ExamReviewData,
  ExamRunTurn,
  ExamStartRunData,
} from '@/types/admin-exams';

/** AI Exams: scripted test chats, the runs that answer them, and their grades. */
export const adminExamsApi = {
  // Exams

  getExams: async (params: AdminExamsParams = {}): Promise<AdminExamListResponse<AdminExam>> => {
    const response = await apiClient.get<AdminExamListResponse<AdminExam>>('/admin/ai-exams', {
      params: {
        page: params.page ?? 1,
        per_page: params.per_page ?? 15,
        search: params.search || undefined,
      },
    });
    return response.data;
  },

  getExam: async (id: number): Promise<AdminExamDetailResponse<AdminExamDetail>> => {
    const response = await apiClient.get<AdminExamDetailResponse<AdminExamDetail>>(`/admin/ai-exams/${id}`);
    return response.data;
  },

  createExam: async (data: AdminExamData): Promise<AdminExamMutationResponse<AdminExam>> => {
    const response = await apiClient.post<AdminExamMutationResponse<AdminExam>>('/admin/ai-exams', data);
    return response.data;
  },

  updateExam: async (id: number, data: AdminExamData): Promise<AdminExamMutationResponse<AdminExam>> => {
    const response = await apiClient.put<AdminExamMutationResponse<AdminExam>>(`/admin/ai-exams/${id}`, data);
    return response.data;
  },

  deleteExam: async (id: number): Promise<AdminExamMutationResponse<null>> => {
    const response = await apiClient.delete<AdminExamMutationResponse<null>>(`/admin/ai-exams/${id}`);
    return response.data;
  },

  // Chats and their fixed user turns

  createChat: async (examId: number, data: ExamChatInput): Promise<AdminExamMutationResponse<ExamChat>> => {
    const response = await apiClient.post<AdminExamMutationResponse<ExamChat>>(`/admin/ai-exams/${examId}/chats`, data);
    return response.data;
  },

  /** The turn list replaces the chat's turns; their order is their position. */
  updateChat: async (
    examId: number,
    chatId: number,
    data: ExamChatInput,
  ): Promise<AdminExamMutationResponse<ExamChat>> => {
    const response = await apiClient.put<AdminExamMutationResponse<ExamChat>>(
      `/admin/ai-exams/${examId}/chats/${chatId}`,
      data,
    );
    return response.data;
  },

  deleteChat: async (examId: number, chatId: number): Promise<AdminExamMutationResponse<null>> => {
    const response = await apiClient.delete<AdminExamMutationResponse<null>>(`/admin/ai-exams/${examId}/chats/${chatId}`);
    return response.data;
  },

  // Runs

  startRun: async (examId: number, data: ExamStartRunData): Promise<AdminExamMutationResponse<AdminExamRun>> => {
    const response = await apiClient.post<AdminExamMutationResponse<AdminExamRun>>(`/admin/ai-exams/${examId}/runs`, data);
    return response.data;
  },

  getRuns: async (params: AdminExamRunsParams = {}): Promise<AdminExamListResponse<AdminExamRun>> => {
    const response = await apiClient.get<AdminExamListResponse<AdminExamRun>>('/admin/ai-exam-runs', {
      params: {
        page: params.page ?? 1,
        per_page: params.per_page ?? 15,
        exam_id: params.exam_id,
        agent_id: params.agent_id,
        model_id: params.model_id,
        status: params.status,
      },
    });
    return response.data;
  },

  getRun: async (id: number): Promise<AdminExamDetailResponse<AdminExamRunDetail>> => {
    const response = await apiClient.get<AdminExamDetailResponse<AdminExamRunDetail>>(`/admin/ai-exam-runs/${id}`);
    return response.data;
  },

  cancelRun: async (id: number): Promise<AdminExamMutationResponse<AdminExamRun>> => {
    const response = await apiClient.post<AdminExamMutationResponse<AdminExamRun>>(`/admin/ai-exam-runs/${id}/cancel`);
    return response.data;
  },

  /** A person's verdict on a turn the graders flagged; answers with the updated turn. */
  reviewTurn: async (
    runId: number,
    turnId: number,
    data: ExamReviewData,
  ): Promise<AdminExamMutationResponse<ExamRunTurn>> => {
    const response = await apiClient.patch<AdminExamMutationResponse<ExamRunTurn>>(
      `/admin/ai-exam-runs/${runId}/turns/${turnId}/review`,
      data,
    );
    return response.data;
  },

  /** Two runs of the same exam, turn by turn. */
  compareRuns: async (a: number, b: number): Promise<AdminExamDetailResponse<AdminExamCompare>> => {
    const response = await apiClient.get<AdminExamDetailResponse<AdminExamCompare>>('/admin/ai-exam-runs/compare', {
      params: { a, b },
    });
    return response.data;
  },
};
