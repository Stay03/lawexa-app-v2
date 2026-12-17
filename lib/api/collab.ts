/**
 * Channels REST client — Spaces, Channels and Messages.
 *
 * Every method returns the raw `{ success, message, data, … }` envelope (the
 * axios interceptor does not unwrap it), matching the rest of `lib/api`.
 * Routes and shapes follow the production contract in
 * `docs/channels/phases/phase-1-foundations/api-contract.md`.
 */

import { apiClient } from '@/lib/api/client';
import type { ApiResponse } from '@/types/api';
import { joinOutcome, type JoinOutcome } from '@/lib/utils/space-join';
import type { UserFile } from '@/types/file';
import type {
  AddListItemPayload,
  SpaceJoinAnswer,
  AiSessionListResponse,
  AiSessionTranscriptResponse,
  BookmarkToggleResponse,
  ChannelFileListResponse,
  ChannelFileResponse,
  ChannelInvitationListResponse,
  ChannelListParams,
  ChannelListResponse,
  ChannelMemberListResponse,
  ChannelResponse,
  CreateChannelPayload,
  CreateInviteLinkPayload,
  CreateListPayload,
  CreateOrganizationPayload,
  CreateSpaceFolderPayload,
  CreateSpacePayload,
  CreateThreadPayload,
  DiscoverSpacesParams,
  DiscoverSpacesResponse,
  InviteAcceptResponse,
  InviteLinkListResponse,
  InviteLinkResponse,
  InviteMemberPayload,
  InvitePreviewResponse,
  JoinRequestListResponse,
  LengthAwareResponse,
  MarkReadResponse,
  MemberListParams,
  MemberResponse,
  MessageListParams,
  MessageListResponse,
  MessageRepliesResponse,
  MessageResponse,
  MoveToSpacePayload,
  MoveToSpaceResponse,
  MyOrganizationResponse,
  Organization,
  NotifyLevelPayload,
  OrganizationInvitationListResponse,
  OrganizationMemberListResponse,
  OrganizationResponse,
  PinToggleResponse,
  PinnedMessageListResponse,
  ReactionToggleResponse,
  ReorderListItemsPayload,
  RequestVerificationPayload,
  SavedMessageListResponse,
  SendMessagePayload,
  SendMessageResponse,
  SetThreadStatusPayload,
  SpaceConversationListParams,
  SpaceConversationListResponse,
  SpaceFileListParams,
  SpaceFileListResponse,
  SpaceFileResponse,
  SpaceFolderListParams,
  SpaceFolderListResponse,
  SpaceFolderResponse,
  SpaceItemRef,
  SpaceItemsParams,
  SpaceItemsResponse,
  SpaceInvitationListResponse,
  SpaceListParams,
  SpaceListResponse,
  SpaceMemberListResponse,
  SpaceResponse,
  SpaceTaskListParams,
  SpaceTaskListResponse,
  CreateSpaceTaskPayload,
  ReorderSpaceTasksPayload,
  SpaceTaskItemResponse,
  SpaceTaskMoveListResponse,
  SpaceTaskWritePayload,
  TaskListItemResponse,
  TaskListItemsResponse,
  TaskListResponse,
  TaskListSummaryListResponse,
  ThreadIndexParams,
  ThreadListParams,
  ToggleReactionPayload,
  TransferOwnershipPayload,
  UpdateChannelPayload,
  UpdateListItemPayload,
  UpdateListPayload,
  UpdateMemberRolePayload,
  UpdateSpaceMemberRolePayload,
  UpdateMessagePayload,
  UpdateOrganizationPayload,
  UpdateSpacePayload,
  SpaceRecordingNoteListResponse,
} from '@/types/collab';

/** Pagination params for the invitation inboxes. */
interface PageParams {
  per_page?: number;
  page?: number;
}

/** Spaces are bound by uuid; channels are listed under their space. */
export const spacesApi = {
  getList: async (params: SpaceListParams = {}): Promise<SpaceListResponse> => {
    const response = await apiClient.get<SpaceListResponse>('/spaces', {
      params: {
        search: params.search || undefined,
        type: params.type || undefined,
        organization_uuid: params.organization_uuid || undefined,
        sort: params.sort || undefined,
        order: params.order || undefined,
        per_page: params.per_page ?? 30,
        page: params.page ?? 1,
      },
    });
    return response.data;
  },

  getByUuid: async (uuid: string): Promise<SpaceResponse> => {
    const response = await apiClient.get<SpaceResponse>(`/spaces/${uuid}`);
    return response.data;
  },

  /**
   * The Space's Note Taker notes the caller may read, newest recording first
   * (item 6, thread 04425e8e). 403 for someone not an active member.
   */
  getRecordingNotes: async (uuid: string, params: PageParams = {}): Promise<SpaceRecordingNoteListResponse> => {
    const response = await apiClient.get<SpaceRecordingNoteListResponse>(`/spaces/${uuid}/recording-notes`, {
      params: { per_page: params.per_page ?? 20, page: params.page ?? 1 },
    });
    return response.data;
  },

  create: async (payload: CreateSpacePayload): Promise<SpaceResponse> => {
    const response = await apiClient.post<SpaceResponse>('/spaces', payload);
    return response.data;
  },

  update: async (
    uuid: string,
    payload: UpdateSpacePayload
  ): Promise<SpaceResponse> => {
    const response = await apiClient.put<SpaceResponse>(
      `/spaces/${uuid}`,
      payload
    );
    return response.data;
  },

  remove: async (uuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(`/spaces/${uuid}`);
    return response.data;
  },

  getChannels: async (
    spaceUuid: string,
    params: ChannelListParams = {}
  ): Promise<ChannelListResponse> => {
    const response = await apiClient.get<ChannelListResponse>(
      `/spaces/${spaceUuid}/channels`,
      {
        params: {
          search: params.search || undefined,
          visibility: params.visibility || undefined,
          sort: params.sort || undefined,
          order: params.order || undefined,
          per_page: params.per_page ?? 50,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  /**
   * The space's THREADS - the same `ChannelResource` rows {@link getChannels}
   * returns, for the tangents that listing filters out (`topLevel()`). Ordered
   * by activity, newest first, with a brand-new silent thread at the top so a
   * standalone one is reachable. See {@link ThreadIndexParams} for why only
   * paging is sent.
   *
   * Authorized as the channel listing is: a non-member is refused the space
   * before this is ever asked, which is why the lobby waits for the space to
   * succeed before enabling it.
   */
  getThreads: async (
    spaceUuid: string,
    params: ThreadIndexParams = {}
  ): Promise<ChannelListResponse> => {
    const response = await apiClient.get<ChannelListResponse>(
      `/spaces/${spaceUuid}/threads`,
      {
        params: {
          per_page: params.per_page ?? 20,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  /**
   * ── A SPACE'S CONTENTS (backend B3, built before it is live) ──────────────
   * Three listings every member may read, Viewer included: the space's chats
   * (personal and never confidential, with their owner and last message), its
   * folders (the root, or the children of `parent_id`), and its files (with
   * the uploader). Routes, params and the envelope (the usual `pagination` +
   * `links` one) were confirmed by backend on 11 October 2026; each row also
   * carries `space {uuid, name}`. A non-member is refused the space itself
   * first, which is why the space page asks for these only once the space has
   * loaded.
   */
  getConversations: async (
    spaceUuid: string,
    params: SpaceConversationListParams = {}
  ): Promise<SpaceConversationListResponse> => {
    const response = await apiClient.get<SpaceConversationListResponse>(
      `/spaces/${spaceUuid}/conversations`,
      {
        params: {
          search: params.search || undefined,
          status: params.status || undefined,
          sort_by: params.sort_by || undefined,
          sort_order: params.sort_order || undefined,
          per_page: params.per_page ?? 15,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  getFolders: async (
    spaceUuid: string,
    params: SpaceFolderListParams = {}
  ): Promise<SpaceFolderListResponse> => {
    const response = await apiClient.get<SpaceFolderListResponse>(
      `/spaces/${spaceUuid}/folders`,
      {
        params: {
          parent_id: params.parent_id || undefined,
          search: params.search || undefined,
          sort: params.sort || undefined,
          order: params.order || undefined,
          per_page: params.per_page ?? 20,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  /** A space's conversations, files and root folders as one list, newest
   *  first, cursor-paged (`SpaceItemsResponse`). */
  getItems: async (spaceUuid: string, params: SpaceItemsParams = {}): Promise<SpaceItemsResponse> => {
    const response = await apiClient.get<SpaceItemsResponse>(`/spaces/${spaceUuid}/items`, {
      params: {
        type: params.type || undefined,
        search: params.search || undefined,
        cursor: params.cursor || undefined,
        include: params.include || undefined,
        per_page: params.per_page ?? 20,
      },
    });
    return response.data;
  },

  getFiles: async (
    spaceUuid: string,
    params: SpaceFileListParams = {}
  ): Promise<SpaceFileListResponse> => {
    const response = await apiClient.get<SpaceFileListResponse>(
      `/spaces/${spaceUuid}/files`,
      {
        params: {
          category: params.category || undefined,
          name: params.name || undefined,
          per_page: params.per_page ?? 20,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  /**
   * The space's files in none of the space's live folders (backend e76a5957,
   * confirmed 22 October 2026): `GET /spaces/{uuid}/files?unfiled=1`, the
   * file list with the flag the viewer's own list takes
   * (`GET /files?unfiled=1`), page-numbered, newest first. A member's
   * personal folder does not count. The server works it out per request, so
   * a file filed into one of the space's folders is gone on the next read,
   * and one taken out of its last space folder is back. The Space's Folders
   * view lists them under the folders (`SpaceLooseFiles`).
   */
  getUnfiledFiles: async (
    spaceUuid: string,
    params: PageParams = {}
  ): Promise<SpaceFileListResponse> => {
    const response = await apiClient.get<SpaceFileListResponse>(
      `/spaces/${spaceUuid}/files`,
      {
        params: {
          unfiled: 1,
          per_page: params.per_page ?? 20,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  /**
   * ── ADDING TO A SPACE, AND TAKING OUT (backend B3, cb0fae8) ───────────────
   * Spaces F3, 12 October 2026. The Owner and Contributors add; a Viewer is
   * refused with 403. Only the space's Owner takes an item out (403 for
   * anyone else, 404 when it is not in the space), and taking out never
   * deletes the item: it goes back to the person who owns it.
   */

  /**
   * Make a folder in the space (`201`). `parent_id` names a folder in the same
   * space; one in another space answers 422.
   */
  createFolder: async (
    spaceUuid: string,
    payload: CreateSpaceFolderPayload
  ): Promise<SpaceFolderResponse> => {
    const response = await apiClient.post<SpaceFolderResponse>(
      `/spaces/${spaceUuid}/folders`,
      payload
    );
    return response.data;
  },

  /**
   * Upload one file into the space (multipart, field `file`, the document
   * upload rules; `201` with `space` and `uploader`). A file the rules refuse
   * (type or size) answers 422 with the reason under `errors.file`.
   *
   * `onProgress(sent, total)` reports bytes put on the wire, as the channel
   * upload's does: at `sent === total` the server is still storing the file,
   * so the caller waits for the promise before calling it done. `signal`
   * aborts the request (the upload tray's Cancel).
   */
  /**
   * Save a copy of a space's file to the caller's own files (backend, 15
   * October 2026): `201` with the new file, a separate one, so deleting
   * either leaves the other. Any active member may; a 404 means the file is
   * not in this space (or the caller is not a member).
   */
  copyFileToMine: async (spaceUuid: string, fileId: number): Promise<ApiResponse<UserFile>> => {
    const response = await apiClient.post<ApiResponse<UserFile>>(
      `/spaces/${spaceUuid}/files/${fileId}/copy-to-mine`
    );
    return response.data;
  },

  /**
   * Delete a space's file for everyone (`200`). The space's Owner may delete
   * any; a Contributor only what they uploaded; a Viewer none (403 "You
   * cannot delete this file.").
   */
  deleteFile: async (spaceUuid: string, fileId: number): Promise<void> => {
    await apiClient.delete(`/spaces/${spaceUuid}/files/${fileId}`);
  },

  uploadFile: async (
    spaceUuid: string,
    file: File,
    options: {
      onProgress?: (sent: number, total: number) => void;
      signal?: AbortSignal;
    } = {}
  ): Promise<SpaceFileResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post<SpaceFileResponse>(
      `/spaces/${spaceUuid}/files`,
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        signal: options.signal,
        onUploadProgress: options.onProgress
          ? (event) => {
              // `event.total` is absent on some transports; the file's own
              // size is the honest denominator.
              options.onProgress?.(event.loaded, event.total ?? file.size);
            }
          : undefined,
      }
    );
    return response.data;
  },

  /** Take one item out of the space (`200`, `data: null`). The item itself is
   *  untouched. The body travels on a DELETE, as `foldersApi.removeItem`'s does. */
  removeItem: async (
    spaceUuid: string,
    item: SpaceItemRef
  ): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/spaces/${spaceUuid}/items`,
      { data: item }
    );
    return response.data;
  },

  getMembers: async (
    uuid: string,
    params: MemberListParams = {}
  ): Promise<SpaceMemberListResponse> => {
    const response = await apiClient.get<SpaceMemberListResponse>(
      `/spaces/${uuid}/members`,
      {
        params: {
          search: params.search || undefined,
          per_page: params.per_page ?? 100,
          page: params.page ?? 1,
          status: params.status,
          requests: params.requests ? 1 : undefined,
        },
      }
    );
    return response.data;
  },

  /** A Viewer asks to become a Contributor (shared spaces). 422 for anyone
   *  else, 409 with an ask already open. */
  askToContribute: async (uuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.post<ApiResponse<null>>(`/spaces/${uuid}/role-requests`, {
      content_role: 'editor',
    });
    return response.data;
  },

  /** The Viewer takes their own open ask back. */
  withdrawContributeRequest: async (uuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/spaces/${uuid}/role-requests/mine`
    );
    return response.data;
  },

  /** The Owner decides an ask, addressed by the member row's `id`: approve
   *  makes them a Contributor; either clears the ask. */
  decideRoleRequest: async (memberId: number, approve: boolean): Promise<ApiResponse<null>> => {
    const response = await apiClient.post<ApiResponse<null>>(
      `/space-role-requests/${memberId}/${approve ? 'approve' : 'reject'}`,
      {}
    );
    return response.data;
  },

  invite: async (
    uuid: string,
    payload: InviteMemberPayload
  ): Promise<MemberResponse> => {
    const response = await apiClient.post<MemberResponse>(
      `/spaces/${uuid}/members`,
      payload
    );
    return response.data;
  },

  /** `role` on a team space; `content_role` on a shared one (backend B2). */
  updateMemberRole: async (
    uuid: string,
    userUuid: string,
    payload: UpdateSpaceMemberRolePayload
  ): Promise<MemberResponse> => {
    const response = await apiClient.put<MemberResponse>(
      `/spaces/${uuid}/members/${userUuid}`,
      payload
    );
    return response.data;
  },

  removeMember: async (
    uuid: string,
    userUuid: string
  ): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/spaces/${uuid}/members/${userUuid}`
    );
    return response.data;
  },

  leave: async (uuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.post<ApiResponse<null>>(
      `/spaces/${uuid}/leave`,
      {}
    );
    return response.data;
  },

  /** The reader's own Radar notices switch for this space (plan 6.1, Backend's
   *  B4): `PUT /spaces/{uuid}/radar-notices`, a member's own row only. */
  setRadarNotices: async (
    uuid: string,
    enabled: boolean
  ): Promise<ApiResponse<{ radar_notices: boolean }>> => {
    const response = await apiClient.put<ApiResponse<{ radar_notices: boolean }>>(
      `/spaces/${uuid}/radar-notices`,
      { enabled }
    );
    return response.data;
  },

  transferOwnership: async (
    uuid: string,
    payload: TransferOwnershipPayload
  ): Promise<MemberResponse> => {
    const response = await apiClient.post<MemberResponse>(
      `/spaces/${uuid}/transfer-ownership`,
      payload
    );
    return response.data;
  },
};

/**
 * A space's task board (thread 7aa0c6d8): every open task, and the done ones
 * since `done_since`. Every member reads it; the owner and editors move tasks.
 */
export const spaceTasksApi = {
  getList: async (
    spaceUuid: string,
    params: SpaceTaskListParams = {},
    /** The query's signal: a changed filter stops the reads it no longer needs. */
    signal?: AbortSignal,
  ): Promise<SpaceTaskListResponse> => {
    const response = await apiClient.get<SpaceTaskListResponse>(
      `/spaces/${encodeURIComponent(spaceUuid)}/tasks`,
      {
        signal,
        params: {
          // axios writes an array as `stage[]=queued&stage[]=working`.
          stage: params.stage && params.stage.length > 0 ? params.stage : undefined,
          channel: params.channel || undefined,
          done_since: params.done_since || undefined,
          per_page: params.per_page ?? 100,
          page: params.page ?? 1,
        },
      },
    );
    return response.data;
  },

  /** A new task (201). The server's row comes back in `data`. */
  create: async (spaceUuid: string, payload: CreateSpaceTaskPayload): Promise<SpaceTaskItemResponse> => {
    const response = await apiClient.post<SpaceTaskItemResponse>(
      `/spaces/${encodeURIComponent(spaceUuid)}/tasks`,
      payload,
    );
    return response.data;
  },

  /** Changes only the fields sent; `null` clears owner, waiting_on, thread or the note. */
  update: async (
    spaceUuid: string,
    taskUuid: string,
    payload: SpaceTaskWritePayload,
  ): Promise<SpaceTaskItemResponse> => {
    const response = await apiClient.patch<SpaceTaskItemResponse>(
      `/spaces/${encodeURIComponent(spaceUuid)}/tasks/${encodeURIComponent(taskUuid)}`,
      payload,
    );
    return response.data;
  },

  /**
   * Start a thread for a task with none, and link it (the task box's "Start a
   * thread"; Backend bfff1651). The server picks the Space's starter channel,
   * joins the caller to it if need be, and names the thread after the task.
   * 409: the task already has a thread. 422: the Space has no channel every
   * member can read. 403: the caller may not. `channel_uuid` picks the
   * channel instead (Backend 45842ebc): a top-level `space_public` channel of
   * this Space, else 422 on `channel_uuid`.
   */
  startThread: async (
    spaceUuid: string,
    taskUuid: string,
    payload: { channel_uuid?: string } = {},
  ): Promise<SpaceTaskItemResponse> => {
    const response = await apiClient.post<SpaceTaskItemResponse>(
      `/spaces/${encodeURIComponent(spaceUuid)}/tasks/${encodeURIComponent(taskUuid)}/thread`,
      payload,
    );
    return response.data;
  },

  /** A soft delete. */
  remove: async (spaceUuid: string, taskUuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/spaces/${encodeURIComponent(spaceUuid)}/tasks/${encodeURIComponent(taskUuid)}`,
    );
    return response.data;
  },

  /** One owner's open tasks in a new order: every one of them, each once. The
   *  contract names no answer body, so nothing is read from it. */
  reorder: async (spaceUuid: string, payload: ReorderSpaceTasksPayload): Promise<ApiResponse<unknown>> => {
    const response = await apiClient.post<ApiResponse<unknown>>(
      `/spaces/${encodeURIComponent(spaceUuid)}/tasks/reorder`,
      payload,
    );
    return response.data;
  },

  /** A task's history, newest first. */
  moves: async (
    spaceUuid: string,
    taskUuid: string,
    params: { per_page?: number; page?: number } = {},
  ): Promise<SpaceTaskMoveListResponse> => {
    const response = await apiClient.get<SpaceTaskMoveListResponse>(
      `/spaces/${encodeURIComponent(spaceUuid)}/tasks/${encodeURIComponent(taskUuid)}/moves`,
      { params: { per_page: params.per_page ?? 50, page: params.page ?? 1 } },
    );
    return response.data;
  },
};

/**
 * Moving an item the viewer owns into a space, or back out (`space_uuid:
 * null`), backend B3. Each lives on the item's own route, so each answers
 * with the item and the space block it now sits in. The refusals the move
 * dialog explains: a confidential or redacted chat 422; someone else's chat
 * 404, someone else's folder or file 403; a space the viewer may not add to
 * 403; a folder under a parent in another space 422.
 */
export const spaceMovesApi = {
  moveConversation: async (
    conversationId: string,
    payload: MoveToSpacePayload
  ): Promise<MoveToSpaceResponse> => {
    const response = await apiClient.patch<MoveToSpaceResponse>(
      `/conversations/${conversationId}`,
      payload
    );
    return response.data;
  },

  moveFolder: async (
    folderUuid: string,
    payload: MoveToSpacePayload
  ): Promise<MoveToSpaceResponse> => {
    const response = await apiClient.put<MoveToSpaceResponse>(
      `/folders/${encodeURIComponent(folderUuid)}`,
      payload
    );
    return response.data;
  },

  /** NEW in B3. `space_uuid` is required on this route, `null` included. */
  moveFile: async (
    fileId: number,
    payload: MoveToSpacePayload
  ): Promise<MoveToSpaceResponse> => {
    const response = await apiClient.patch<MoveToSpaceResponse>(
      `/files/${fileId}`,
      payload
    );
    return response.data;
  },
};

/** Channels are bound by uuid at the top level (matches `/channels/{uuid}`). */
export const channelsApi = {
  /**
   * The caller's active-membership channels across ALL their spaces
   * (`GET /channels`), sorted `last_message_at` desc (empty channels last),
   * muted excluded unless `mention_count > 0`. Each row carries the per-space
   * channel payload PLUS a `last_message` preview (see `types/collab.ts`) and its
   * `space` context. This is the ONLY route that stamps `last_message`; supports
   * `search` + `per_page` (server-controlled sort — visibility/sort/order ignored).
   */
  getMine: async (
    params: ChannelListParams = {}
  ): Promise<ChannelListResponse> => {
    const response = await apiClient.get<ChannelListResponse>('/channels', {
      params: {
        search: params.search || undefined,
        per_page: params.per_page ?? 20,
        page: params.page ?? 1,
      },
    });
    return response.data;
  },

  /**
   * The caller's THREADS across all their spaces - the twin of {@link getMine}
   * for the tangents that listing filters out (`topLevel()`), same
   * `ChannelResource` rows, ordered by activity newest first.
   *
   * IT IS A TOP-LEVEL ROUTE (`GET /threads`) and lives on `channelsApi` rather
   * than anywhere else for the reason the whole thread feature turns on: the row
   * is a channel row. Nothing about this list is per-space, so there is no space
   * uuid to bind it under.
   *
   * READ BY THE "My channels" INDEX since 2026-08-16, through
   * `channelsQueries.myThreads`, and merged with {@link getMine}'s rows into one
   * list ranked newest first. Same page default (20) as its twin, so the merged
   * list is cut off at one depth rather than two.
   */
  getMyThreads: async (
    params: ThreadIndexParams = {}
  ): Promise<ChannelListResponse> => {
    const response = await apiClient.get<ChannelListResponse>('/threads', {
      params: {
        per_page: params.per_page ?? 20,
        page: params.page ?? 1,
      },
    });
    return response.data;
  },

  getByUuid: async (uuid: string): Promise<ChannelResponse> => {
    const response = await apiClient.get<ChannelResponse>(`/channels/${uuid}`);
    return response.data;
  },

  create: async (
    spaceUuid: string,
    payload: CreateChannelPayload
  ): Promise<ChannelResponse> => {
    const response = await apiClient.post<ChannelResponse>(
      `/spaces/${spaceUuid}/channels`,
      payload
    );
    return response.data;
  },

  update: async (
    uuid: string,
    payload: UpdateChannelPayload
  ): Promise<ChannelResponse> => {
    const response = await apiClient.put<ChannelResponse>(
      `/channels/${uuid}`,
      payload
    );
    return response.data;
  },

  remove: async (uuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/channels/${uuid}`
    );
    return response.data;
  },

  getMembers: async (
    uuid: string,
    params: MemberListParams = {}
  ): Promise<ChannelMemberListResponse> => {
    const response = await apiClient.get<ChannelMemberListResponse>(
      `/channels/${uuid}/members`,
      {
        params: {
          search: params.search || undefined,
          per_page: params.per_page ?? 100,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  invite: async (
    uuid: string,
    payload: InviteMemberPayload
  ): Promise<MemberResponse> => {
    const response = await apiClient.post<MemberResponse>(
      `/channels/${uuid}/members`,
      payload
    );
    return response.data;
  },

  updateMemberRole: async (
    uuid: string,
    userUuid: string,
    payload: UpdateMemberRolePayload
  ): Promise<MemberResponse> => {
    const response = await apiClient.put<MemberResponse>(
      `/channels/${uuid}/members/${userUuid}`,
      payload
    );
    return response.data;
  },

  removeMember: async (
    uuid: string,
    userUuid: string
  ): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/channels/${uuid}/members/${userUuid}`
    );
    return response.data;
  },

  /** Self-only notify level (`all | mentions_only | muted`). */
  setNotifyLevel: async (
    uuid: string,
    payload: NotifyLevelPayload
  ): Promise<MemberResponse> => {
    const response = await apiClient.patch<MemberResponse>(
      `/channels/${uuid}/members/me`,
      payload
    );
    return response.data;
  },

  join: async (uuid: string): Promise<MemberResponse> => {
    const response = await apiClient.post<MemberResponse>(
      `/channels/${uuid}/join`,
      {}
    );
    return response.data;
  },

  leave: async (uuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.post<ApiResponse<null>>(
      `/channels/${uuid}/leave`,
      {}
    );
    return response.data;
  },

  /**
   * Start a thread in this channel — the CHANNEL is the collection, not the
   * message, because a thread can be started with no message at all.
   *
   * IT RETURNS A CHANNEL, and a thread IS a channel: `/channels/{uuid}` is its
   * address and every channel endpoint takes its uuid. `201` created it, `200`
   * means this message already had one and that is the SAME OUTCOME to the
   * person who pressed — both mean "you are in the thread for this message" —
   * so callers must not tell them apart (measured on prod 2026-08-12: the same
   * uuid comes back, with the message "This message already has a thread.").
   *
   * `422` is the real refusal, and it is a sentence worth showing: the branched
   * message was not found in this channel (missing, foreign or deleted are
   * folded into ONE answer so the endpoint is not an existence oracle), or the
   * channel is itself a thread (branching is one level deep).
   */
  createThread: async (
    uuid: string,
    payload: CreateThreadPayload
  ): Promise<ChannelResponse> => {
    const response = await apiClient.post<ChannelResponse>(
      `/channels/${uuid}/threads`,
      payload
    );
    return response.data;
  },

  /**
   * This channel's own threads — every tangent branched out of it, newest
   * activity first, with a brand-new SILENT thread at the top.
   *
   * IT EXISTS BECAUSE THE ROLLUPS COUNT WHAT THE LISTINGS HIDE. `listChannels`
   * and `listUserChannels` apply `topLevel()`, so a thread never appears in the
   * rail, the drawer or `/channels` — correct — but the space's
   * `unread_channels_count` and `mention_count` do NOT exclude threads. An
   * unread thread therefore lights a space's dot and the app badge, and this is
   * the only surface that can say what the badge is about. Backend author,
   * 2026-08-12: the rollups stay as they are, "the badge is telling the truth".
   *
   * PAGE-BASED, NOT THE CURSOR THE MESSAGE FEED USES — see
   * {@link ThreadListParams}. `mine` is sent as `1` because it is read as a
   * boolean query flag server-side; omitted entirely when false, so the All
   * request is the bare URL.
   *
   * Authorized by `previewMessages`, so a space member previewing an open
   * parent may read this list without having joined anything.
   */
  getThreads: async (
    uuid: string,
    params: ThreadListParams = {}
  ): Promise<ChannelListResponse> => {
    const response = await apiClient.get<ChannelListResponse>(
      `/channels/${uuid}/threads`,
      {
        params: {
          mine: params.mine ? 1 : undefined,
          status:
            params.status && params.status.length > 0
              ? params.status.join(',')
              : undefined,
          per_page: params.per_page ?? 20,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  /**
   * Set a thread's status (backend, 16 October 2026; revised the same day: a
   * status cannot be cleared). `200` answers with the thread's whole
   * `ChannelResource`, and sending the value it already holds is a `200` that
   * changes nothing. `422` is `null` or an unknown value, a note over 140
   * characters, `needs_action_from` on any status but Needs Action, a person
   * who cannot post in the thread (`errors.needs_action_from`), or a channel
   * that is not a thread, each with the server's sentence; `403` is a reader
   * who cannot post here.
   */
  setStatus: async (
    uuid: string,
    payload: SetThreadStatusPayload
  ): Promise<ChannelResponse> => {
    const response = await apiClient.patch<ChannelResponse>(
      `/channels/${uuid}/status`,
      payload
    );
    return response.data;
  },

  /** Advance the caller's read pointer; monotonic (backward marks are no-ops). */
  markRead: async (
    uuid: string,
    messageUuid: string
  ): Promise<MarkReadResponse> => {
    const response = await apiClient.post<MarkReadResponse>(
      `/channels/${uuid}/read`,
      { message_uuid: messageUuid }
    );
    return response.data;
  },
};

/** Organizations — profile, membership and verification. */
export const organizationsApi = {
  /** The caller's current organization, or `data: null` if they have none. */
  myOrganization: async (): Promise<MyOrganizationResponse> => {
    const response =
      await apiClient.get<MyOrganizationResponse>('/my-organization');
    return response.data;
  },

  getByUuid: async (uuid: string): Promise<OrganizationResponse> => {
    const response = await apiClient.get<OrganizationResponse>(
      `/organizations/${uuid}`
    );
    return response.data;
  },

  /**
   * Approve an application. Admin only, and it takes NO BODY — approving is not
   * a form, it is a decision.
   *
   * The server refuses it twice over: if the company is already verified, and if
   * there is no application to approve. So the screen does not have to guard
   * against a stale queue row; the refusal is authoritative.
   */
  verify: async (uuid: string): Promise<OrganizationResponse> => {
    const response = await apiClient.post<OrganizationResponse>(
      `/organizations/${uuid}/verify`,
      {}
    );
    return response.data;
  },

  /**
   * Refuse an application, WITH A REASON — required, free text, up to 1000
   * characters, and sent to the company in an email. There is no fixed list of
   * reasons; a list would be a change on the server, not a setting here.
   *
   * ── IT RECORDS RATHER THAN ERASES, SINCE 17 AUGUST 2026 ───────────────────
   * Rejecting used to delete the document and wipe the number, so a mistake was
   * unrecoverable and the company had to start from nothing. It now keeps what
   * they sent, records who decided and why, drops the row out of the queue, and
   * lets them apply again — which clears the rejection and puts them back.
   *
   * That change is the reason this button is safe to put in front of somebody.
   */
  rejectVerification: async (
    uuid: string,
    reason: string
  ): Promise<OrganizationResponse> => {
    const response = await apiClient.post<OrganizationResponse>(
      `/organizations/${uuid}/reject-verification`,
      { reason }
    );
    return response.data;
  },

  /**
   * The review queue: organizations that have APPLIED for verification and not
   * yet been answered. Admin only — the rows carry the applicant's document and
   * number, which nobody else is shown.
   *
   * ── THE PARAMETER NAME IS LOAD-BEARING, AND A WRONG ONE IS SILENT ─────────
   * It is `awaiting_verification`. Measured against production on 17 August
   * 2026: that returns the one company actually waiting. `pending_verification`
   * (my first guess), `pending_verification=true` and `verification=pending`
   * ALL return 200 with EVERY organization, including four that never applied.
   *
   * An ignored filter does not look like a bug, it looks like a queue. Getting
   * this name wrong would have put an Approve button beside four companies who
   * asked for nothing. So it is written once, here, and no caller composes it.
   */
  listAwaitingVerification: async (
    params: { page?: number; per_page?: number } = {}
  ): Promise<LengthAwareResponse<Organization>> => {
    const response = await apiClient.get<LengthAwareResponse<Organization>>(
      '/organizations',
      { params: { ...params, awaiting_verification: 1 } }
    );
    return response.data;
  },

  create: async (
    payload: CreateOrganizationPayload
  ): Promise<OrganizationResponse> => {
    const response = await apiClient.post<OrganizationResponse>(
      '/organizations',
      payload
    );
    return response.data;
  },

  update: async (
    uuid: string,
    payload: UpdateOrganizationPayload
  ): Promise<OrganizationResponse> => {
    const response = await apiClient.put<OrganizationResponse>(
      `/organizations/${uuid}`,
      payload
    );
    return response.data;
  },

  remove: async (uuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/organizations/${uuid}`
    );
    return response.data;
  },

  getMembers: async (
    uuid: string,
    params: MemberListParams = {}
  ): Promise<OrganizationMemberListResponse> => {
    const response = await apiClient.get<OrganizationMemberListResponse>(
      `/organizations/${uuid}/members`,
      {
        params: {
          search: params.search || undefined,
          per_page: params.per_page ?? 100,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  invite: async (
    uuid: string,
    payload: InviteMemberPayload
  ): Promise<MemberResponse> => {
    const response = await apiClient.post<MemberResponse>(
      `/organizations/${uuid}/members`,
      payload
    );
    return response.data;
  },

  updateMemberRole: async (
    uuid: string,
    userUuid: string,
    payload: UpdateMemberRolePayload
  ): Promise<MemberResponse> => {
    const response = await apiClient.put<MemberResponse>(
      `/organizations/${uuid}/members/${userUuid}`,
      payload
    );
    return response.data;
  },

  removeMember: async (
    uuid: string,
    userUuid: string
  ): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/organizations/${uuid}/members/${userUuid}`
    );
    return response.data;
  },

  leaveMyOrganization: async (): Promise<ApiResponse<null>> => {
    const response = await apiClient.post<ApiResponse<null>>(
      '/my-organization/leave',
      {}
    );
    return response.data;
  },

  /** Submit CAC verification (multipart: bn_number + cac_document file). */
  requestVerification: async (
    uuid: string,
    payload: RequestVerificationPayload
  ): Promise<OrganizationResponse> => {
    const formData = new FormData();
    formData.append('bn_number', payload.bn_number);
    formData.append('cac_document', payload.cac_document);
    const response = await apiClient.post<OrganizationResponse>(
      `/organizations/${uuid}/request-verification`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    return response.data;
  },
};

/** Invitation inboxes — the invitee's perspective (accept / decline / reject). */
export const invitationsApi = {
  channels: {
    list: async (params: PageParams = {}): Promise<ChannelInvitationListResponse> => {
      const response = await apiClient.get<ChannelInvitationListResponse>(
        '/channel-invitations',
        { params: { per_page: params.per_page ?? 50, page: params.page ?? 1 } }
      );
      return response.data;
    },
    accept: async (id: number): Promise<MemberResponse> => {
      const response = await apiClient.post<MemberResponse>(
        `/channel-invitations/${id}/accept`,
        {}
      );
      return response.data;
    },
    decline: async (id: number): Promise<ApiResponse<null>> => {
      const response = await apiClient.post<ApiResponse<null>>(
        `/channel-invitations/${id}/decline`,
        {}
      );
      return response.data;
    },
  },

  spaces: {
    list: async (params: PageParams = {}): Promise<SpaceInvitationListResponse> => {
      const response = await apiClient.get<SpaceInvitationListResponse>(
        '/space-invitations',
        { params: { per_page: params.per_page ?? 50, page: params.page ?? 1 } }
      );
      return response.data;
    },
    accept: async (id: number): Promise<MemberResponse> => {
      const response = await apiClient.post<MemberResponse>(
        `/space-invitations/${id}/accept`,
        {}
      );
      return response.data;
    },
    decline: async (id: number): Promise<ApiResponse<null>> => {
      const response = await apiClient.post<ApiResponse<null>>(
        `/space-invitations/${id}/decline`,
        {}
      );
      return response.data;
    },
  },

  organizations: {
    list: async (
      params: PageParams = {}
    ): Promise<OrganizationInvitationListResponse> => {
      const response = await apiClient.get<OrganizationInvitationListResponse>(
        '/organization-invitations',
        { params: { per_page: params.per_page ?? 50, page: params.page ?? 1 } }
      );
      return response.data;
    },
    accept: async (id: number): Promise<MemberResponse> => {
      const response = await apiClient.post<MemberResponse>(
        `/organization-invitations/${id}/accept`,
        {}
      );
      return response.data;
    },
    reject: async (id: number): Promise<ApiResponse<null>> => {
      const response = await apiClient.post<ApiResponse<null>>(
        `/organization-invitations/${id}/reject`,
        {}
      );
      return response.data;
    },
  },
};

/** Channel messages — cursor paginated, newest-first. */
export const messagesApi = {
  /**
   * One message's replies, oldest first — the conversation hanging off it.
   *
   * PAGE-BASED, not the cursor the feed uses. Do not copy the feed's paging
   * code onto it; they are different shapes and measured as such.
   */
  replies: async (
    channelUuid: string,
    messageUuid: string,
    page = 1
  ): Promise<MessageRepliesResponse> => {
    const response = await apiClient.get<MessageRepliesResponse>(
      `/channels/${channelUuid}/messages/${messageUuid}/replies`,
      { params: { page } }
    );
    return response.data;
  },

  /**
   * One message, the same row the list returns. A recording's message is read
   * this way when its notes move: the broadcasts no longer carry them (Reverb's
   * 10,000-byte cap, Backend cb99dea6). 404 for a deleted message or one from
   * another channel.
   */
  show: async (
    channelUuid: string,
    messageUuid: string
  ): Promise<MessageResponse> => {
    const response = await apiClient.get<MessageResponse>(
      `/channels/${channelUuid}/messages/${messageUuid}`
    );
    return response.data;
  },

  list: async (
    channelUuid: string,
    params: MessageListParams = {}
  ): Promise<MessageListResponse> => {
    const response = await apiClient.get<MessageListResponse>(
      `/channels/${channelUuid}/messages`,
      {
        params: {
          per_page: params.per_page ?? 30,
          cursor: params.cursor || undefined,
          // Never sent alongside a cursor — the server lets the cursor win, so
          // sending both would ask two questions and hear one answered. The
          // caller decides which of the two this request is.
          around_message_uuid: params.around_message_uuid || undefined,
        },
      }
    );
    return response.data;
  },

  send: async (
    channelUuid: string,
    payload: SendMessagePayload
  ): Promise<SendMessageResponse> => {
    const response = await apiClient.post<SendMessageResponse>(
      `/channels/${channelUuid}/messages`,
      payload
    );
    return response.data;
  },

  update: async (
    channelUuid: string,
    messageUuid: string,
    payload: UpdateMessagePayload
  ): Promise<MessageResponse> => {
    const response = await apiClient.patch<MessageResponse>(
      `/channels/${channelUuid}/messages/${messageUuid}`,
      payload
    );
    return response.data;
  },

  remove: async (
    channelUuid: string,
    messageUuid: string
  ): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/channels/${channelUuid}/messages/${messageUuid}`
    );
    return response.data;
  },
};

/**
 * Message engagement — reactions, pins and private saves (backend phases
 * 3d/3e/3f). Every route gates on active channel membership.
 *
 * Three toggles and three lists, with three different politics:
 *  - REACTIONS are shared and broadcast as deltas (`.reaction.toggled`); the
 *    toggle answers `200` both ways with the emoji bucket's new state. **60/min.**
 *  - PINS are shared: ANY active member may pin AND unpin anyone's pin
 *    (first-pinner-wins, idempotent). The list adds `pinned_by` + `pinned_at`.
 *  - BOOKMARKS ("saves") are PRIVATE and never broadcast — REST is the only
 *    transport, so the toggle response and the list are the whole truth. **60/min.**
 */
export const messageEngagementApi = {
  /** Toggle one emoji on a message (`200` both ways). 429 = throttled. */
  toggleReaction: async (
    channelUuid: string,
    messageUuid: string,
    payload: ToggleReactionPayload
  ): Promise<ReactionToggleResponse> => {
    const response = await apiClient.post<ReactionToggleResponse>(
      `/channels/${channelUuid}/messages/${messageUuid}/reactions`,
      payload
    );
    return response.data;
  },

  /** Pin a message for everyone (`201`; already pinned is a no-op `200`). */
  pin: async (
    channelUuid: string,
    messageUuid: string
  ): Promise<PinToggleResponse> => {
    const response = await apiClient.post<PinToggleResponse>(
      `/channels/${channelUuid}/messages/${messageUuid}/pin`,
      {}
    );
    return response.data;
  },

  /** Unpin — permitted to any active member, not just the pinner. */
  unpin: async (
    channelUuid: string,
    messageUuid: string
  ): Promise<PinToggleResponse> => {
    const response = await apiClient.delete<PinToggleResponse>(
      `/channels/${channelUuid}/messages/${messageUuid}/pin`
    );
    return response.data;
  },

  /** The channel's pinned messages, `pinned_at DESC`. */
  getPins: async (
    channelUuid: string,
    params: { per_page?: number; page?: number } = {}
  ): Promise<PinnedMessageListResponse> => {
    const response = await apiClient.get<PinnedMessageListResponse>(
      `/channels/${channelUuid}/messages/pins`,
      {
        params: { per_page: params.per_page ?? 30, page: params.page ?? 1 },
      }
    );
    return response.data;
  },

  /** Toggle the caller's private save (`201` added / `200` removed). */
  toggleBookmark: async (
    channelUuid: string,
    messageUuid: string
  ): Promise<BookmarkToggleResponse> => {
    const response = await apiClient.post<BookmarkToggleResponse>(
      `/channels/${channelUuid}/messages/${messageUuid}/bookmark`,
      {}
    );
    return response.data;
  },

  /** The caller's saved messages in this channel — private, offset-paginated. */
  getBookmarks: async (
    channelUuid: string,
    params: { per_page?: number; page?: number } = {}
  ): Promise<SavedMessageListResponse> => {
    const response = await apiClient.get<SavedMessageListResponse>(
      `/channels/${channelUuid}/messages/bookmarks`,
      {
        params: { per_page: params.per_page ?? 30, page: params.page ?? 1 },
      }
    );
    return response.data;
  },
};

/** Shared channel AI (Lawexa) — session control + history. All gate on membership. */
export const channelAiApi = {
  /** Close the active AI session and post an `ai_divider`. Idempotent (200 always). */
  reset: async (channelUuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.post<ApiResponse<null>>(
      `/channels/${channelUuid}/ai/reset`,
      {}
    );
    return response.data;
  },

  /** Length-aware list of a channel's AI sessions, newest-first. */
  getSessions: async (
    channelUuid: string,
    params: { per_page?: number; page?: number } = {}
  ): Promise<AiSessionListResponse> => {
    const response = await apiClient.get<AiSessionListResponse>(
      `/channels/${channelUuid}/ai/sessions`,
      {
        params: {
          per_page: params.per_page ?? 15,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  /** Cursor-paginated transcript of one AI session (404 if not in this channel). */
  getSession: async (
    channelUuid: string,
    sessionUuid: string,
    params: { per_page?: number; cursor?: string } = {}
  ): Promise<AiSessionTranscriptResponse> => {
    const response = await apiClient.get<AiSessionTranscriptResponse>(
      `/channels/${channelUuid}/ai/sessions/${sessionUuid}`,
      {
        params: {
          per_page: params.per_page ?? 30,
          cursor: params.cursor || undefined,
        },
      }
    );
    return response.data;
  },
};

/**
 * Channel task lists — member-only content (space governors / platform admins
 * get `403` on reads, Slack-style). Lists and their items are addressed by
 * `uuid`. The index returns counts (`TaskListSummary`); show / create / update
 * return the full `items` array (`TaskList`).
 */
export const channelListsApi = {
  getList: async (
    channelUuid: string,
    params: { per_page?: number; page?: number } = {}
  ): Promise<TaskListSummaryListResponse> => {
    const response = await apiClient.get<TaskListSummaryListResponse>(
      `/channels/${channelUuid}/lists`,
      {
        params: {
          per_page: params.per_page ?? 30,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  create: async (
    channelUuid: string,
    payload: CreateListPayload
  ): Promise<TaskListResponse> => {
    const response = await apiClient.post<TaskListResponse>(
      `/channels/${channelUuid}/lists`,
      payload
    );
    return response.data;
  },

  show: async (listUuid: string): Promise<TaskListResponse> => {
    const response = await apiClient.get<TaskListResponse>(`/lists/${listUuid}`);
    return response.data;
  },

  update: async (
    listUuid: string,
    payload: UpdateListPayload
  ): Promise<TaskListResponse> => {
    const response = await apiClient.put<TaskListResponse>(
      `/lists/${listUuid}`,
      payload
    );
    return response.data;
  },

  remove: async (listUuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/lists/${listUuid}`
    );
    return response.data;
  },

  addItem: async (
    listUuid: string,
    payload: AddListItemPayload
  ): Promise<TaskListItemResponse> => {
    const response = await apiClient.post<TaskListItemResponse>(
      `/lists/${listUuid}/items`,
      payload
    );
    return response.data;
  },

  updateItem: async (
    listUuid: string,
    itemUuid: string,
    payload: UpdateListItemPayload
  ): Promise<TaskListItemResponse> => {
    const response = await apiClient.patch<TaskListItemResponse>(
      `/lists/${listUuid}/items/${itemUuid}`,
      payload
    );
    return response.data;
  },

  removeItem: async (
    listUuid: string,
    itemUuid: string
  ): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/lists/${listUuid}/items/${itemUuid}`
    );
    return response.data;
  },

  /** Send the FULL ordered uuid set; positions are rewritten `0..n-1`. */
  reorderItems: async (
    listUuid: string,
    payload: ReorderListItemsPayload
  ): Promise<TaskListItemsResponse> => {
    const response = await apiClient.post<TaskListItemsResponse>(
      `/lists/${listUuid}/items/reorder`,
      payload
    );
    return response.data;
  },
};

/**
 * Channel file library — member-only content (space governors / platform admins
 * get `403` on reads, same privacy rule as lists). Files are addressed by
 * integer `id`, not uuid. Reuse `filesApi.getDownloadUrl(id)` for downloads.
 */
export const channelFilesApi = {
  getList: async (
    channelUuid: string,
    params: { per_page?: number; page?: number } = {}
  ): Promise<ChannelFileListResponse> => {
    const response = await apiClient.get<ChannelFileListResponse>(
      `/channels/${channelUuid}/files`,
      {
        params: {
          per_page: params.per_page ?? 30,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  /**
   * Upload a single file (multipart, field `file`, max 50 MB).
   *
   * `options` is OPTIONAL and additive — existing callers are unchanged:
   *  - `onProgress(sent, total)` reports BYTES PUT ON THE WIRE, which is not
   *    the same thing as "done". When `sent === total` the server is still
   *    storing and sniffing the file, so a caller must not paint 100 % as
   *    completion; wait for the promise.
   *  - `signal` aborts the request (the upload tray's Cancel). An aborted
   *    request rejects like any other failure — the caller decides whether it
   *    was a cancellation, by remembering that it asked for one.
   */
  upload: async (
    channelUuid: string,
    file: File,
    options: {
      onProgress?: (sent: number, total: number) => void;
      signal?: AbortSignal;
    } = {}
  ): Promise<ChannelFileResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post<ChannelFileResponse>(
      `/channels/${channelUuid}/files`,
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        signal: options.signal,
        onUploadProgress: options.onProgress
          ? (event) => {
              // `event.total` is absent on some transports; the file's own
              // size is the honest denominator and never lies.
              options.onProgress?.(event.loaded, event.total ?? file.size);
            }
          : undefined,
      }
    );
    return response.data;
  },

  remove: async (
    channelUuid: string,
    id: number
  ): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/channels/${channelUuid}/files/${id}`
    );
    return response.data;
  },
};

/**
 * Invite links, the two waiting lists, and browsing public spaces.
 * API commit `36a2c54`, 2026-08-10 — `docs/api/spaces-channels-invite-links.md`.
 */
export const inviteLinksApi = {
  /**
   * THE ONE ROUTE THAT MUST WORK WITHOUT A TOKEN. It renders the "you have been
   * invited" screen for somebody who has no account yet, so it deliberately
   * carries no `Authorization` requirement.
   *
   * It still goes through `apiClient`: a token is SENT when one exists, and it
   * has to be, because `viewer_action` is the server's answer about THIS
   * viewer. Stripping the token here would tell a signed-in member they need
   * to sign up.
   *
   * `404` (no such code) and `410` (revoked, expired or used up) are different
   * on purpose, so somebody whose invite quietly lapsed is told why rather than
   * that it never existed.
   */
  preview: async (code: string): Promise<InvitePreviewResponse> => {
    const response = await apiClient.get<InvitePreviewResponse>(
      `/invite-links/${encodeURIComponent(code)}`
    );
    return response.data;
  },

  /** Previewing never counts as a use — only this does. */
  accept: async (code: string): Promise<InviteAcceptResponse> => {
    const response = await apiClient.post<InviteAcceptResponse>(
      `/invite-links/${encodeURIComponent(code)}/accept`,
      {}
    );
    return response.data;
  },

  list: async (spaceUuid: string): Promise<InviteLinkListResponse> => {
    const response = await apiClient.get<InviteLinkListResponse>(
      `/spaces/${spaceUuid}/invite-links`
    );
    return response.data;
  },

  create: async (
    spaceUuid: string,
    payload: CreateInviteLinkPayload = {}
  ): Promise<InviteLinkResponse> => {
    const response = await apiClient.post<InviteLinkResponse>(
      `/spaces/${spaceUuid}/invite-links`,
      payload
    );
    return response.data;
  },

  /** Revoke. The row is kept, never deleted, so its use count survives. */
  revoke: async (id: number): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/invite-links/${id}`
    );
    return response.data;
  },
};

/**
 * The waiting lists. Two queues, one shape.
 *
 * EVERY `id` HERE IS READ OFF THE ROW, never built. The API shipped once with
 * that field missing and thirty passing tests did not catch it, because a test
 * keeps the id it created while an app has to read it back.
 */
export const joinRequestsApi = {
  listForSpace: async (spaceUuid: string): Promise<JoinRequestListResponse> => {
    const response = await apiClient.get<JoinRequestListResponse>(
      `/spaces/${spaceUuid}/join-requests`
    );
    return response.data;
  },

  /** No role is sent: the server gives its default, the invite link's role,
   *  else Contributor (Stay, 16 October 2026: "Contributor by default"). */
  approveSpace: async (id: number): Promise<ApiResponse<null>> => {
    const response = await apiClient.post<ApiResponse<null>>(
      `/space-join-requests/${id}/approve`,
      {}
    );
    return response.data;
  },

  rejectSpace: async (id: number): Promise<ApiResponse<null>> => {
    const response = await apiClient.post<ApiResponse<null>>(
      `/space-join-requests/${id}/reject`,
      {}
    );
    return response.data;
  },

  listForChannel: async (
    channelUuid: string
  ): Promise<JoinRequestListResponse> => {
    const response = await apiClient.get<JoinRequestListResponse>(
      `/channels/${channelUuid}/join-requests`
    );
    return response.data;
  },

  /**
   * Ask to be let into a private channel.
   *
   * `201` created, `200` you already had one waiting — BOTH are successes and
   * neither may draw an error. `404` is a hidden channel and must be shown as
   * "no such channel": anything softer confirms it exists. `409` means the
   * channel is open and should simply be joined.
   */
  requestChannel: async (channelUuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.post<ApiResponse<null>>(
      `/channels/${channelUuid}/join-requests`,
      {}
    );
    return response.data;
  },

  approveChannel: async (id: number): Promise<ApiResponse<null>> => {
    const response = await apiClient.post<ApiResponse<null>>(
      `/channel-join-requests/${id}/approve`,
      {}
    );
    return response.data;
  },

  rejectChannel: async (id: number): Promise<ApiResponse<null>> => {
    const response = await apiClient.post<ApiResponse<null>>(
      `/channel-join-requests/${id}/reject`,
      {}
    );
    return response.data;
  },
};

/** Browsing and joining public spaces. */
export const discoverApi = {
  spaces: async (
    params: DiscoverSpacesParams = {}
  ): Promise<DiscoverSpacesResponse> => {
    const response = await apiClient.get<DiscoverSpacesResponse>(
      '/spaces/discover',
      {
        params: {
          search: params.search || undefined,
          per_page: params.per_page ?? 20,
          page: params.page ?? 1,
        },
      }
    );
    return response.data;
  },

  /**
   * Join a public space (Arthur's A, 12 November 2026): `201` joined, or
   * `202` with `{status: "pending"}` when the Owner decides (someone they
   * removed or turned down). `403` for a guest, or for a private space.
   */
  join: async (spaceUuid: string): Promise<JoinOutcome> => {
    const response = await apiClient.post<ApiResponse<SpaceJoinAnswer>>(
      `/spaces/${spaceUuid}/join`,
      {}
    );
    return joinOutcome(response.status, response.data?.data);
  },

  /** Take back a request to join that is still waiting for the Owner. */
  cancelRequest: async (spaceUuid: string): Promise<ApiResponse<null>> => {
    const response = await apiClient.delete<ApiResponse<null>>(
      `/spaces/${spaceUuid}/join-requests/mine`
    );
    return response.data;
  },
};
