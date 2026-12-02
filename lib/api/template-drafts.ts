import { apiClient } from './client';
import type { MyTemplate } from '@/types/private-items';
import type { TemplateDraftResponse } from '@/types/template-draft';

/**
 * The person's template drafts (the draft_template tool; Arthur, thread
 * 9ae498ae): the draft a chat's card names, and the three answers to it. Only
 * the person who drafted it gets a 200; anyone else gets 404. The answers give
 * 422 with `errors.draft[0]` when the draft is no longer waiting for them, or
 * (Suggest for Lawexa's library) they are below researcher.
 */
export const templateDraftsApi = {
  /** The whole draft: its text, segments and blanks. */
  get: async (uuid: string): Promise<TemplateDraftResponse> => {
    const response = await apiClient.get<TemplateDraftResponse>(`/template-drafts/${uuid}`);
    return response.data;
  },

  /** Keep it as one of the person's own templates, live at once. Answers with the new template's row. */
  saveMine: async (uuid: string): Promise<MyTemplate> => {
    const response = await apiClient.post<{ success: boolean; message: string; data: MyTemplate }>(`/template-drafts/${uuid}/save-mine`);
    return response.data.data;
  },

  /** Suggest it for Lawexa's library: an admin approves or deletes it on the admin templates page. */
  save: async (uuid: string): Promise<TemplateDraftResponse> => {
    const response = await apiClient.post<TemplateDraftResponse>(`/template-drafts/${uuid}/save`);
    return response.data;
  },

  /** Set it aside (Not now). */
  dismiss: async (uuid: string): Promise<TemplateDraftResponse> => {
    const response = await apiClient.post<TemplateDraftResponse>(`/template-drafts/${uuid}/dismiss`);
    return response.data;
  },
};
