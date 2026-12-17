'use client';

import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Clock,
  CornerUpLeft,
  FileText,
  FileUp,
  Loader2,
  Paperclip,
  Plus,
  ShieldCheck,
  Square,
  VenetianMask,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FileUpload, FileUploadContent } from '@/components/ui/file-upload';
import {
  PromptInput,
  PromptInputAction,
  PromptInputTextarea,
} from '@/components/ui/prompt-input';
import { cn, serializePastedContent } from '@/lib/utils';
import { uploadAttachment } from '@/v2/features/conversations/attachment-upload';
import { accountRequiredOf } from '@/lib/utils/account-required';
import { extractApiError, extractUploadLimit } from '@/lib/utils/api-error';
import { PlansLink } from '@/v2/features/files/PlansLink';
import type { JurisdictionChoice } from '@/types/jurisdiction';
import type { RedactionCategory } from '@/types/redaction';
import { hiddenCount, hiddenList } from '@/lib/utils/redaction-categories';
import { useRedactionShortLabels } from '@/v2/features/conversations/RedactionChoice';
import type { MessageAttachment, MessageReplyTo } from '@/types/chat';
import { useHeldValue } from '@/v2/features/channels/use-held-value';
import { JurisdictionField } from '@/v2/shell/designs/composer/JurisdictionField';
import { PastedContentCard } from './PastedContentCard';
import {
  filesProgress,
  filesProgressLine,
  stillReadingQuestion,
  type FilesSendChoice,
} from './files-ready/files-ready';
import { FilesReadyStrip, type FilesAsk } from './files-ready/FilesReadyStrip';
import { useFilesReady, type BoxFile } from './files-ready/use-files-ready';
import { chatModeOf, isImageAttachment, privateModeOf, takesFile } from '../attachment-rules';
import { useChatFileRule } from '../use-chat-file-rule';
import {
  attachmentCapError,
  attachmentHintIn,
  attachmentSizeError,
  attachmentSizeLimit,
} from '@/v2/features/files/upload-limits';
import { useUploadLimits } from '@/v2/features/files/use-upload-limits';
import { TEXT_DRAFT, useDraft } from './draft-store';
import { REPLY_DRAFT, replyAuthorLabel, replyDraftKey, replySnippet, type QuoteTone } from './reply-target';
import { QuoteFrame } from './rows/QuoteFrame';
import type { MentionOptions } from '@/v2/features/channels/model';
import { MentionList, useMentionPicker } from './mention-picker';
import { draftWithRefused, heldSendLabel, UNNAMED_ASKER, type SendRefused } from './space-turn';
import { usePastedContent } from './usePastedContent';
import { useV2Session } from '@/v2/runtime/session-context';
import { ListeningBar, TakeNotesButton } from '@/v2/features/recording/TakeNotes';
import { useRecorder } from '@/v2/features/recording/use-recorder';
import { DictationCountdown, DictationHint, DictationPanel } from '@/v2/features/dictation/DictationPanel';
import { DictateButton } from '@/v2/features/dictation/DictateButton';
import { holdVoice } from '@/v2/runtime/voice-after-send';
import { isDictating, useDictation } from '@/v2/features/dictation/use-dictation';
import { dictateOffer, dictationProblemLine, joinText, keepsVoice } from '@/v2/features/dictation/dictation-model';
import type { DictationResult } from '@/v2/features/dictation/dictation-controller';
import type { VoiceClip } from '@/types/dictation';

/**
 * ConversationComposer — the FLOATING PILL for the conversation screen. It is rendered
 * by ConversationScreen as an ABSOLUTE layer over the bottom of the content scroll
 * region (NOT the dock grid-row — the owner rejected that opaque-band look), so the
 * transcript genuinely scrolls BEHIND and UNDER it; the shell's dvh + `--keyboard-inset`
 * region keeps that layer above the keyboard — never `position: fixed`. This component
 * owns only the pill + its staging; the float/keyboard/no-CLS mechanics live in
 * ConversationScreen.
 *
 * COMPACT PILL (owner-chosen v1 scale — the collapsed floating-prompt bar on the
 * case/note/statute pages). Width comes from the CONTAINER (the `/c/{id}` overlay
 * carries the `max-w-xs sm:max-w-md` ≈448px cap; the case chat's card is its own
 * constraint), with a `min-h-9` (36px) textarea and `size-8` round `+` / Send/Stop
 * buttons — deliberately smaller than the home hero. The textarea FONT is NOT
 * shrunk (base stays 16px on mobile → no iOS zoom).
 * The pill's own solid `bg-background` face carries a DOWNWARD-biased soft shadow so it
 * casts no shade band up into the transcript. (Owner note: this 28–32px control scale is
 * an explicit, owner-preferred deviation from the 44px touch-target rule.)
 *
 * ANATOMY: ONE compact input row inside the `PromptInput` card — a round `+` menu on
 * the left (text-primary), the auto-grow textarea in the middle (rows=1, height-capped
 * then internal scroll), and the round Send/Stop button on the right. Everything that
 * "arms" the next turn FLOATS ABOVE the pill (the owner's screenshot has the jurisdiction
 * chip above the bar): the jurisdiction chip + redacted pill (the meta row), the
 * confidential file notice, the error banner, the attachment chips, and the
 * pasted-content cards stack ABOVE the card — the Slack/Grok staging tray. Each carries
 * its own SOLID surface (the jurisdiction chip is `bg-background`, not translucent, so
 * transcript text never shows through it while scrolling); the ones that appear mid-turn
 * animate symmetrically (persistent-collapse notice/error, removing-set attachment +
 * pasted chips). Overlays (the jurisdiction popover, tooltips, the +-menu) float above.
 *
 * EVERY capability is preserved: jurisdiction picker, real attachments (upload chips +
 * drag-drop, PDF/DOC/DOCX/RTF at 10MB and JPG/PNG/WEBP at 5MB, × 10, dedup,
 * symmetric add/remove animation),
 * pasted-content staging, the plus-menu (Attach + the conversation's STICKY privacy
 * modes shown locked, with honest confidential copy), the redacted pill, the
 * confidential file notice, per-conversation draft persistence, the Send/Stop toggle
 * with its cancelling state, the confidential `PromptInput` variant, the portal-event
 * `stop` guards, and the streaming/submitting disabled states. No workflow selector /
 * confidential toggle / study mode — those are turn-1 create concerns owned by the home
 * composer.
 */
/** Attachment exit window — must clear before the row leaves the DOM. */
const CHIP_EXIT_MS = 160;

/**
 * A chip whose upload failed: the server's own sentence, and the way to the
 * plans when it refused at a plan limit a bigger plan allows (Backend
 * eeceb2b2: `UPLOAD_LIMIT_REACHED` with `upgrade`).
 */
function failedUpload(entry: FileUploadEntry, error: unknown): FileUploadEntry {
  const limit = extractUploadLimit(error);
  return {
    ...entry,
    status: 'failed',
    error: limit?.message ?? extractApiError(error).message,
    plans: limit?.upgrade === true,
  };
}

interface FileUploadEntry {
  key: string;
  file_name: string;
  file_size: number;
  status: 'uploading' | 'uploaded' | 'failed';
  /** Object URL for a picture, made from the local File so the thumbnail is
   *  there before the upload finishes and without a second request. Revoked
   *  when the chip goes, or the image stays in memory for the session. */
  preview?: string;
  file_id?: number;
  /** From the upload's answer, so the sent message can show a picture as one. */
  mime_type?: string;
  error?: string;
  /** Refused at a plan limit a bigger plan allows (`upgrade`): the chip links to the plans. */
  plans?: boolean;
}

/** Compact human file size — pure, safe in render. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Imperative staging handle — hosts (the case chat's opener chips) fill the
 *  draft through this so the composer keeps OWNING its input state. */
export interface ConversationComposerHandle {
  /** Replace the draft text (the "Start with" chips). Does not steal focus. */
  stage: (text: string) => void;
  /**
   * Give back a message the server refused that was not sent from this box (a
   * result card's follow-up, Spaces F4), with the refusal's sentence in the
   * banner. The text becomes the draft, or follows what the reader has already
   * typed after a blank line, so nothing they wrote is lost. Does not steal focus.
   */
  refuse: (text: string, sentence: string) => void;
  /** Show a refusal's sentence in the banner with nothing to give back (a
   *  refused "Ask again", whose question is already on screen). */
  explain: (sentence: string) => void;
  /**
   * Make the next turn a reply to this message (space chats): its quote shows
   * above the pill until the turn goes or the reader cancels it, and is kept
   * with the draft. Focuses the box, as WhatsApp does.
   */
  reply: (target: MessageReplyTo) => void;
  /**
   * Put this text in the box and give back what was there (question cards:
   * while the box takes an answer to Lawexa's question, the reader's own draft
   * waits aside and comes back after). Does not steal focus.
   */
  swap: (text: string) => string;
  /** Give the box the keyboard. */
  focus: () => void;
}

export interface ConversationComposerProps {
  /**
   * Namespace for draft + pasted-content persistence. The `/c/{id}` page passes
   * the conversation id (per-conversation drafts); an embedding surface passes
   * its own stable scope (e.g. `case:{slug}`) so ONE draft survives that
   * surface's list ⇄ conversation swaps.
   */
  draftScopeId: string;
  jurisdiction: JurisdictionChoice;
  onJurisdictionChange: (next: JurisdictionChoice) => void;
  isConfidential: boolean;
  isRedacted: boolean;
  /**
   * What a redacted chat hides (thread cce2eafe): the pill and the locked menu
   * item say it. Null or absent: an older redacted chat, which hides everything.
   */
  redactionCategories?: RedactionCategory[] | null;
  isStreaming: boolean;
  isCancelling: boolean;
  /**
   * Send the turn. The draft clears as it goes; a refusal ({@link SendRefused}:
   * another member's turn is running, or the reader may no longer send) gives
   * the text, the pasted cards, the files and the reply back, with its sentence above.
   */
  onSubmit: (
    message: string,
    attachments: MessageAttachment[],
    replyTo: MessageReplyTo | null,
    /** The voice of a dictated message, already uploaded; absent when typed. */
    voiceClip?: VoiceClip | null,
    /** How the send treats files still being read; absent: as before. */
    send?: FilesSendChoice,
  ) => Promise<SendRefused | undefined>;
  onStop: () => void;
  /** Textarea placeholder — embedding surfaces brand it ("Ask about this case"). */
  placeholder?: string;
  /**
   * What Send says to a screen reader and in its tooltip when it is not held:
   * "Next" or "Send" while the box takes an answer to Lawexa's question.
   * Unset, it is "Send message".
   */
  submitLabel?: string;
  /**
   * A card sits flush on the box (Lawexa's questions, design A V3: Stay, 14
   * November 2026): the box drops its top gap, its top corners and the
   * jurisdiction row between them, so the two read as one. Default false.
   */
  joinedAbove?: boolean;
  /** False hides the jurisdiction meta row and disables its jurisdictions query
   *  (guests). Default true — the `/c/{id}` composer only renders for owners. */
  signedIn?: boolean;
  /**
   * Collapses the meta row (jurisdiction + redacted) via the same grid-collapse
   * every other staged row uses — the case dock's CLOSED state, where only the
   * pill shows. Staged attachments/pastes stay visible: armed state is honest.
   */
  showMeta?: boolean;
  /**
   * False changes the meta row at once instead of folding or growing it. The
   * case dock's phone card leaves the screen with the row up (it held still
   * through the closing fade), and the dock must come back with the row
   * already down, not folding. Default true.
   */
  animateMeta?: boolean;
  /** Extra hard-disable from the host (e.g. a conversation still wiring up). */
  disabled?: boolean;
  /**
   * Holds Send and Enter only: the box takes typing, files and focus, and
   * looks live. For a chat whose history is still loading, so the reader can
   * start the follow-up at once and it goes when the chat is ready (message
   * box B, Stay, 17 October 2026). `disabled` stays the hard lock.
   */
  holdSend?: boolean;
  /**
   * Interactions that should open the host's panel (focus / click / typing).
   * The host grows its panel AROUND this box, never mounts another one, so the
   * focus the reader's tap gave it is the focus the open chat keeps: on an
   * iPhone that is the only way one tap can raise the keyboard (WebKit opens
   * it only for a focus inside the gesture; 11 October 2026).
   */
  onEngage?: () => void;
  /** The staging handle — see {@link ConversationComposerHandle}. */
  stageRef?: React.Ref<ConversationComposerHandle>;
  /**
   * The colleague whose turn is running in this space chat (Spaces F4), or
   * null: Send's held name says whose answer it waits for.
   */
  sendHeldBy?: string | null;
  /**
   * Whether the running turn may be stopped from here: the reader's own turn.
   * False while a turn runs means Send is held and there is no Stop (only the
   * sender may stop a turn): a colleague's turn, or one whose sender is not
   * known yet. Default true (a host whose every turn is the reader's).
   */
  canStop?: boolean;
  /** The server-verified reader, so a reply to their own question reads "You". */
  viewerId?: number | null;
  /**
   * Who `@` offers (a space chat; mention-options.ts). Null: no picker, and an
   * `@` is only text, as in a personal chat.
   */
  mentionOptions?: MentionOptions | null;
  /** The colour a quote is drawn in (the screen's member colours), so the bar
   *  matches the quote the reply will carry. Absent: plain, Lawexa's gold. */
  quoteToneOf?: ((replyTo: MessageReplyTo) => QuoteTone) | null;
  /** The chat's space, or null: a space chat's attachments are uploaded to the
   *  space (POST /spaces/{space}/files), so they are the space's files. */
  spaceUuid?: string | null;
  /**
   * The chat a meeting recording belongs to (thread ac47b1df): Take Notes
   * (the audio icon beside Send) records into it. Only the chat screen passes it; staff only
   * (`user.can_record`), and never in a confidential chat, whose words the
   * server does not keep, nor in a redacted one.
   */
  recordInto?: string | null;
  /**
   * Whether a dictated message here keeps its voice. False where the send
   * cannot carry one (a document's first question, which starts a new chat):
   * the words go alone. Confidential and redacted chats never keep it.
   * Default true.
   */
  dictationKeepsVoice?: boolean;
  /**
   * The documents of the chat's latest sent message (`latestSentDocumentIds`).
   * Passed, the box watches its files and those as the server reads them: a
   * line says how far it has got, and a Send before every file is read asks
   * "Go ahead with what is ready, or wait?" (thread bd9191af). Absent, Send
   * waits for an upload, as it always has.
   */
  sentFileIds?: readonly number[];
}

const NO_FILE_IDS: readonly number[] = [];

export function ConversationComposer({
  draftScopeId,
  jurisdiction,
  onJurisdictionChange,
  isConfidential,
  isRedacted,
  redactionCategories = null,
  isStreaming,
  isCancelling,
  onSubmit,
  onStop,
  placeholder = 'Ask a follow-up',
  submitLabel,
  joinedAbove = false,
  signedIn = true,
  showMeta: showMetaProp = true,
  animateMeta = true,
  disabled = false,
  holdSend = false,
  onEngage,
  stageRef,
  sendHeldBy = null,
  canStop = true,
  viewerId = null,
  mentionOptions = null,
  quoteToneOf = null,
  spaceUuid = null,
  recordInto = null,
  dictationKeepsVoice = true,
  sentFileIds,
}: ConversationComposerProps) {
  // A card joined on top takes the jurisdiction row's place: nothing sits between the two.
  const showMeta = showMetaProp && !joinedAbove;
  const fileInputRef = useRef<HTMLInputElement>(null);
  // What a redacted chat hides, in the server's short names; empty until they arrive.
  const redactionLabels = useRedactionShortLabels(isRedacted);
  const hiddenNames = isRedacted ? hiddenList(redactionCategories, redactionLabels) : null;
  // The pill says the count, as the home line does when the names would not fit
  // ("4 of 6 kinds"), so it never cuts off (Techlead, 15 November 2026).
  const hiddenShort = isRedacted ? hiddenCount(redactionCategories) : null;
  const rootRef = useRef<HTMLDivElement>(null);

  // Draft per scope, read through `draft-store` so the server render and the
  // hydration pass agree (Fable SSR review F2: the case page renders this
  // composer on the server).
  const [input, updateInput] = useDraft(`conversation_draft_${draftScopeId}`, TEXT_DRAFT);
  const setInput = useCallback((next: string) => updateInput(() => next), [updateInput]);

  const { pastedItems, addPasted, removePasted, clearPasted } = usePastedContent(
    `conversation_draft_pasted_${draftScopeId}`,
  );

  // The staged reply, kept with this chat's draft (reply-target.ts): a reload
  // keeps it, and another chat's box has its own. The bar holds the last quote
  // while it folds away.
  const [replyTo, updateReply] = useDraft(replyDraftKey(draftScopeId), REPLY_DRAFT);
  const setReply = useCallback((next: MessageReplyTo | null) => updateReply(() => next), [updateReply]);
  const replyShown = useHeldValue(replyTo);

  // The `@` picker (space chats): the `@token` the caret ends, the people it
  // matches, and the one line for those it names who have no handle. It is on
  // screen only when it has something to show, so an Escape it does not use
  // still reaches the reply bar.
  const textarea = () => rootRef.current?.querySelector('textarea') ?? null;
  const mentionPicker = useMentionPicker({ options: mentionOptions, value: input, setValue: setInput, textarea });

  // The staging handle — `setInput` persists, so a staged opener survives a
  // reload exactly like typed text. No focus steal (parity with the old chips).
  useImperativeHandle(
    stageRef,
    () => ({
      stage: setInput,
      refuse: (text, sentence) => {
        updateInput((current) => draftWithRefused(current, text));
        // An empty sentence: the chat's own row already says why (no messages left).
        if (!sentence) return;
        setErrorText(sentence);
        setErrorTone('notice');
        setErrorOpen(true);
      },
      explain: (sentence) => {
        if (!sentence) return;
        setErrorText(sentence);
        setErrorTone('notice');
        setErrorOpen(true);
      },
      reply: (target) => {
        setReply(target);
        rootRef.current?.querySelector('textarea')?.focus();
      },
      swap: (text) => {
        setInput(text);
        return input;
      },
      // The box is in the dock, always in view: focus without scrolling the page (a question card's box, Stay: "jumpy").
      focus: () => rootRef.current?.querySelector('textarea')?.focus({ preventScroll: true }),
    }),
    [setInput, updateInput, setReply, input],
  );
  const [uploads, setUploads] = useState<FileUploadEntry[]>([]);
  const [removing, setRemoving] = useState<Set<string>>(new Set());
  const [removingPasted, setRemovingPasted] = useState<Set<string>>(new Set());
  // Error banner — a persistent COLLAPSE node: `errorText` persists through the exit
  // so the height + opacity animate BOTH directions (one system with the confidential
  // notice, which is likewise a persistent collapse of static copy). `errorOpen` drives
  // the grid-collapse; the text only changes when a NEW error is shown, so a dismiss
  // animates out with its own words still in place.
  const [errorText, setErrorText] = useState('');
  const [errorOpen, setErrorOpen] = useState(false);
  // How the banner reads: `error` (red, an alert) for what the reader must fix,
  // a file refused; `notice` (muted, a status) for a send the server held
  // because a colleague is asking, which is a wait, not a fault (Stay, 13
  // October 2026: the red banner "seems trying to sabotage the beauty of the
  // page"). Kept with the text, so a dismiss animates out in its own tone.
  const [errorTone, setErrorTone] = useState<'error' | 'notice'>('error');
  // A send refused at a plan's files limit a bigger plan allows: the line links to the plans.
  const [errorPlans, setErrorPlans] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Recording a meeting (thread ac47b1df): the recorder takes the box's place while it runs.
  // Dictation (Arthur, 25 November 2026, design A2): staff first, behind `user.can_dictate`.
  const { canRecord, canDictate } = useV2Session();
  // Never in a confidential or redacted chat: the server refuses both (422 not_recordable, Backend 21 November 2026).
  const recordable = recordInto !== null && canRecord && !isConfidential && !isRedacted;
  const { state: recording, recorder } = useRecorder({ conversation_uuid: recordInto ?? '' });
  const recorderOpen = recording.phase === 'live' || recording.phase === 'stopping' || recording.phase === 'finalising';

  // The reader's own turn locks the pill; any other (a colleague's, or one
  // whose sender is not known yet) leaves it open to type the next question,
  // with Send held.
  const ownTurnRunning = isStreaming && canStop;

  const showError = (message: string, tone: 'error' | 'notice' = 'error', plans = false) => {
    setErrorText(message);
    setErrorTone(tone);
    setErrorPlans(plans);
    setErrorOpen(true);
  };
  const hideError = () => setErrorOpen(false);

  /** The private mode that limits files here, fixed for the conversation. */
  const privateMode = privateModeOf(isRedacted, isConfidential);
  /** The files this chat takes: the server's rule for its mode (Fable's V3 review). */
  const fileRule = useChatFileRule(chatModeOf(isRedacted, isConfidential));
  // The plan's own upload limits; a Space chat's files go to the Space, so
  // their sizes are the Space's (its owner's plan).
  const uploadLimits = useUploadLimits({ spaceUuid });

  const uploadedFiles = uploads.filter((u) => u.status === 'uploaded');
  const isUploading = uploads.some((u) => u.status === 'uploading');
  /* A REFUSED FILE HOLDS SEND. It used to be dropped from the message in
     silence, so the person believed a file went that never did. The chip
     says why it was refused; removing it lets the message go. */
  const hasFailedUpload = uploads.some((u) => u.status === 'failed');
  // The chat's files as the server reads them (files-ready.ts): only where the host passes the sent ones.
  const watchFiles = sentFileIds !== undefined;
  const boxFiles = useMemo<BoxFile[]>(
    () =>
      watchFiles
        ? uploads
            .filter((u) => u.status !== 'failed')
            .map((u) => ({ uploading: u.status === 'uploading', ...(u.file_id !== undefined && { fileId: u.file_id }) }))
        : [],
    [watchFiles, uploads],
  );
  const watchedFiles = useFilesReady(boxFiles, sentFileIds ?? NO_FILE_IDS);
  const progress = filesProgress(watchedFiles);
  const filesLine = filesProgressLine(watchedFiles);
  // Asked, or holding the message after the answer (FilesReadyStrip).
  const [filesAsk, setFilesAsk] = useState<FilesAsk>(null);
  // Where files are watched, an upload no longer holds Send: Send asks instead.
  const uploadHolds = isUploading && !watchFiles;
  const canSend =
    (input.trim().length > 0 || uploads.some((u) => u.status !== 'failed') || pastedItems.length > 0) &&
    !uploadHolds &&
    !hasFailedUpload &&
    !isSubmitting &&
    !disabled &&
    !holdSend;

  const handleFilesAdded = async (newFiles: File[]) => {
    if (newFiles.length === 0) return;
    if (errorOpen) hideError();

    const existingKeys = new Set(uploads.map((u) => `${u.file_name}::${u.file_size}`));
    const remainingSlots = uploadLimits.filesPerMessage - uploads.length;
    const accepted: { file: File; entry: FileUploadEntry }[] = [];
    let rejectedType = false;
    let rejectedSize = false;
    let rejectedDuplicate = false;
    let rejectedCap = false;

    /* The server's rule for this chat's mode: a redacted or confidential chat
       takes Word and RTF only (`attachment-rules.ts`). The server refuses too;
       this is so the person hears its sentence at the composer rather than
       after the upload. */
    for (const file of newFiles) {
      if (!takesFile(fileRule, file)) {
        rejectedType = true;
        continue;
      }
      if (file.size > attachmentSizeLimit(file, uploadLimits)) {
        rejectedSize = true;
        continue;
      }
      const dedupKey = `${file.name}::${file.size}`;
      if (existingKeys.has(dedupKey)) {
        rejectedDuplicate = true;
        continue;
      }
      if (accepted.length >= remainingSlots) {
        rejectedCap = true;
        break;
      }
      existingKeys.add(dedupKey);
      const slotKey =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      accepted.push({
        file,
        entry: {
          key: slotKey,
          file_name: file.name,
          file_size: file.size,
          status: 'uploading',
          preview: isImageAttachment(file) ? URL.createObjectURL(file) : undefined,
        },
      });
    }

    if (rejectedType) showError(fileRule.refused);
    else if (rejectedSize) showError(attachmentSizeError(uploadLimits));
    else if (rejectedCap) showError(attachmentCapError(uploadLimits));
    else if (rejectedDuplicate && accepted.length === 0) showError('That file is already attached.');

    if (accepted.length === 0) return;
    setUploads((prev) => [...prev, ...accepted.map((a) => a.entry)]);

    await Promise.all(
      accepted.map(async ({ file, entry }) => {
        try {
          // In a space chat the file is the space's (attachment-upload.ts).
          const uploaded = await uploadAttachment(file, spaceUuid);
          setUploads((prev) =>
            prev.map((u) =>
              u.key === entry.key
                ? {
                    ...u,
                    status: 'uploaded',
                    file_id: uploaded.id,
                    file_name: uploaded.original_name,
                    file_size: uploaded.size,
                    mime_type: uploaded.mime_type,
                  }
                : u,
            ),
          );
        } catch (err) {
          // A guest's upload: the sign-up prompt says why, so the chip goes.
          if (accountRequiredOf(err)) {
            setUploads((prev) => prev.filter((u) => u.key !== entry.key));
            return;
          }
          setUploads((prev) => prev.map((u) => (u.key === entry.key ? failedUpload(u, err) : u)));
        }
      }),
    );
  };

  // Play the exit animation, then drop the row. The timer (not an effect) commits the
  // removal, so it also fires under reduced motion where the visual exit is suppressed.
  const removeUpload = (key: string) => {
    setRemoving((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    window.setTimeout(() => {
      setUploads((prev) => {
        const going = prev.find((u) => u.key === key);
        if (going?.preview) URL.revokeObjectURL(going.preview);
        return prev.filter((u) => u.key !== key);
      });
      setRemoving((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }, CHIP_EXIT_MS);
  };

  // Pasted-card removal mirrors the attachment chips: mark exiting, play the exit,
  // then the timer commits `removePasted` — symmetric, and it still leaves under
  // reduced motion where the visual exit is suppressed.
  const handleRemovePasted = (id: string) => {
    setRemovingPasted((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    window.setTimeout(() => {
      removePasted(id);
      setRemovingPasted((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, CHIP_EXIT_MS);
  };

  /** The draft goes: `typed` is the box's words, typed or dictated, with the voice when kept. */
  const sendDraft = async (typed: string, voiceClip: VoiceClip | null, send?: FilesSendChoice) => {
    const fullMessage = serializePastedContent(pastedItems.map((i) => i.text), typed);
    if (!fullMessage) return;
    setFilesAsk(null);

    const attachmentsSnapshot: MessageAttachment[] = uploadedFiles.map((u) => ({
      file_id: u.file_id!,
      file_name: u.file_name,
      file_size: u.file_size,
      mime_type: u.mime_type,
    }));

    // The draft clears as the message goes, and is kept here until the send is
    // answered, so a refusal can give it all back.
    const draft = { input: typed, pasted: pastedItems.map((i) => i.text), uploads, reply: replyTo };
    setInput('');
    clearPasted();
    setUploads([]);
    setReply(null);
    mentionPicker.close();
    setIsSubmitting(true);
    let outcome: SendRefused | undefined;
    try {
      outcome = await onSubmit(fullMessage, attachmentsSnapshot, draft.reply, voiceClip, send);
    } finally {
      setIsSubmitting(false);
      // A sent tray is gone, so every thumbnail made for it is released here.
      if (!outcome) for (const u of draft.uploads) if (u.preview) URL.revokeObjectURL(u.preview);
    }
    if (!outcome) return;
    // Refused: the words come back unless the reader has typed new ones since.
    updateInput((current) => (current.trim() === '' ? draft.input : current));
    for (const text of draft.pasted) addPasted(text);
    setUploads((current) => [...draft.uploads, ...current]);
    // …and the reply, unless the reader has picked another since, or its
    // original is what was refused (it is gone: the words alone come back).
    if (draft.reply && !outcome.dropReply) updateReply((current) => current ?? draft.reply);
    // No messages left: the row under the chat already says so (finding 20).
    // Over the plan's files limit: a fault to fix (remove a file), with the plans when a bigger one allows more.
    if (outcome.refused) showError(outcome.refused, outcome.limit ? 'error' : 'notice', outcome.limit?.plans === true);
  };

  // Held for the files: the message waits in the box until they answer.
  const filesHold = filesAsk === 'uploads' || filesAsk === 'files';
  const sendHeld = isStreaming || uploadHolds || hasFailedUpload || disabled || holdSend || filesHold;

  /** A file still uploading or being read: ask before the message goes. */
  const asksFirst = () => {
    if (!watchFiles || progress.pending === 0) return false;
    setFilesAsk('ask');
    return true;
  };

  const handleSubmit = async () => {
    if (sendHeld || isSubmitting) return;
    if (asksFirst()) return;
    await sendDraft(input, null);
  };

  // "Go ahead": at once, or the moment the last upload answers (a file still
  // uploading has no id, and a file is never left out of a message in silence).
  const goAhead = () => {
    if (isUploading) {
      setFilesAsk('uploads');
      return;
    }
    void sendDraft(input, null, { proceedWithReadyFiles: true });
  };

  // A held message goes when what it waits for has answered: the uploads, or
  // every file's reading. A refused upload ends the hold, its chip says why.
  const holdOver = filesAsk === 'uploads' ? !isUploading : filesAsk === 'files' && progress.pending === 0;
  const holdBlocked = isStreaming || disabled || holdSend || isSubmitting;
  // The box's draft at that moment, not when the hold began: typing goes on while it waits.
  const endHold = useEffectEvent(() => {
    if (hasFailedUpload) {
      setFilesAsk(null);
      return;
    }
    void sendDraft(input, null, filesAsk === 'uploads' ? { proceedWithReadyFiles: true } : undefined);
  });
  useEffect(() => {
    if (holdOver && !holdBlocked) endHold();
  }, [holdOver, holdBlocked]);

  // ── Dictation (design A2) ──────────────────────────────────────────────
  const voiceKept = dictationKeepsVoice && keepsVoice({ isConfidential, isRedacted });
  /**
   * Listening ended with Send: the words go at once and stay on screen; the
   * voice (when kept) plays from this device under them and goes up after the
   * send, linked to the saved message (v2/runtime/voice-after-send; Arthur,
   * 27 November 2026: the words vanishing while the voice uploaded).
   */
  const sendDictated = async ({ text, clip, durationMs }: DictationResult) => {
    // A turn or a file holds Send: the words wait in the box as typed words.
    if (sendHeld || isSubmitting) {
      updateInput((current) => joinText(current, text));
      return;
    }
    // Files still being read: the words wait in the box, and the box asks.
    if (asksFirst()) {
      updateInput((current) => joinText(current, text));
      return;
    }
    const voiceClip: VoiceClip | null =
      clip && voiceKept
        ? { id: 0, url: URL.createObjectURL(clip), duration_ms: Math.round(durationMs), pending: holdVoice(clip, durationMs) }
        : null;
    await sendDraft(text, voiceClip);
  };
  const { state: dictating, dictation } = useDictation({
    onSend: (result) => void sendDictated(result),
    onProblem: (kind, message) => showError(dictationProblemLine(kind, message)),
    // Leaving mid-dictation: the words wait in this chat's draft for the reader's return.
    onLeave: (words) => updateInput((current) => joinText(current, words)),
  });
  const dictationOpen = isDictating(dictating);
  // Dictate holds Send's place while the box is empty, and sits beside Send when only files are attached.
  const dictatePlace = dictateOffer(canDictate, dictationOpen, input, uploads.length + pastedItems.length);
  const offerDictate = dictatePlace === 'instead';
  const startDictation = () => {
    if (errorOpen) hideError();
    onEngage?.();
    void dictation.start();
  };

  const stop = (event: React.SyntheticEvent) => event.stopPropagation();

  const sendLabel =
    isStreaming && !canStop ? heldSendLabel(sendHeldBy ?? UNNAMED_ASKER) : 'Send message';
  // The host's name for the arrow (a question card's "Next" or "Send"), unless a colleague's turn holds it.
  const arrowLabel = submitLabel !== undefined && !(isStreaming && !canStop) ? submitLabel : sendLabel;

  return (
    // Width comes from the CONTAINER (the /c/{id} overlay carries the compact
    // max-w; an embedding card is its own constraint) — so every host's pill
    // fills the same gutters and no two states can disagree about size.
    <div
      ref={rootRef}
      className={cn('relative w-full px-4 pb-3', joinedAbove ? 'pt-0' : 'pt-2')}
      onKeyDown={(event) => {
        // Escape takes the reply off, as the bar's ✕ does, unless it was
        // closing something else first (the country popover, a pasted card's
        // dialog: Radix takes the key on the document and prevents it).
        if (event.key === 'Escape' && replyTo && !event.nativeEvent.defaultPrevented) {
          event.preventDefault();
          setReply(null);
        }
      }}
    >
      <FileUpload
        onFilesAdded={handleFilesAdded}
        accept={fileRule.accept}
        multiple
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={fileRule.accept}
          multiple
          hidden
          onChange={(event) => {
            void handleFilesAdded(Array.from(event.target.files ?? []));
            event.target.value = '';
          }}
        />

        {/* ── Staging tray: everything that arms the next turn FLOATS ABOVE the pill
            (the Slack/Grok tray — reversed from the previous inside-the-card stack per
            the owner's floating-pill screenshot). Each block carries its own surface,
            so it stays legible on the transparent dock. ── */}

        {/* Jurisdiction + redacted pill (meta row). Guests never see it (no row,
            no jurisdictions query). `showMeta` collapses it with the same
            grid-collapse every staged row uses — the case dock's closed state,
            where the resting pill stands alone; `inert` keeps the collapsed
            chip out of the tab order. `animateMeta` false drops both
            transitions, the row's and the chip's, so that change lands in
            one frame. */}
        {signedIn ? (
          <div
            inert={!showMeta}
            className={cn(
              'grid',
              animateMeta &&
                'transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none',
              showMeta ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
            )}
          >
            <div className="overflow-hidden">
              <div
                className={cn(
                  'mb-2 flex flex-wrap items-center gap-2 px-1',
                  animateMeta && 'transition-opacity duration-200 motion-reduce:transition-none',
                  showMeta ? 'opacity-100' : 'opacity-0',
                )}
              >
                <JurisdictionField
                  signedIn={signedIn}
                  value={jurisdiction}
                  onChange={onJurisdictionChange}
                  disabled={ownTurnRunning || isSubmitting || disabled}
                  stop={stop}
                />
                {isRedacted && (
                  // What this chat hides, from its record (thread cce2eafe), as a count that never cuts off;
                  // an older chat hides all six kinds. The names are in the label for a screen reader.
                  <div
                    className="bg-background flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-indigo-500/40 px-2.5 py-1 text-xs text-indigo-600 dark:text-indigo-400"
                    aria-label={`Redacted mode is on for this conversation${hiddenNames ? `: it hides ${hiddenNames}` : ''}`}
                  >
                    <VenetianMask className="h-3.5 w-3.5 shrink-0" />
                    <span className="shrink-0 font-medium">Redacted</span>
                    {hiddenShort && (
                      <span aria-hidden className="shrink-0 opacity-80">
                        · {hiddenShort}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* Confidential file notice — a persistent-node collapse (grid-rows 0fr↔1fr +
            opacity) so it animates BOTH directions; the copy is static, so it fades +
            collapses cleanly when the last file leaves. Inert (aria-hidden) collapsed. */}
        <div
          className={cn(
            'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
            isConfidential && uploads.length > 0 ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
          )}
        >
          <div className="overflow-hidden">
            <p
              aria-hidden={!(isConfidential && uploads.length > 0)}
              className={cn(
                'text-muted-foreground mb-2 px-1 text-xs transition-opacity duration-200 ease-out motion-reduce:transition-none',
                isConfidential && uploads.length > 0 ? 'opacity-100' : 'opacity-0',
              )}
            >
              Files in confidential chats are kept for up to 24 hours, then permanently deleted.
              Make a local copy if you need to keep this file.
            </p>
          </div>
        </div>

        {/* Error banner — the SAME persistent-node collapse. `errorText` persists
            through the exit (it only changes when a new error is shown), so the height +
            opacity animate BOTH ways rather than the box vanishing. Inert + aria-hidden
            when collapsed. An error is a red box and `role="alert"`; a notice (a send
            held for a colleague's turn) is muted text like the confidential notice
            above, with a clock, and `role="status"`, announced politely. */}
        <div
          className={cn(
            'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
            errorOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
          )}
        >
          <div className="overflow-hidden">
            <div
              role={errorTone === 'notice' ? 'status' : 'alert'}
              aria-hidden={!errorOpen}
              className={cn(
                'mb-2 flex items-start gap-2 transition-opacity duration-200 ease-out motion-reduce:transition-none',
                errorTone === 'notice'
                  ? 'text-muted-foreground px-1 text-xs'
                  : 'border-destructive/40 bg-destructive/10 text-destructive rounded-xl border px-3 py-2 text-sm',
                errorOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
              )}
            >
              {errorTone === 'notice' ? (
                <Clock className="mt-px size-3.5 shrink-0" aria-hidden />
              ) : (
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              )}
              <span className="flex-1">
                {errorText}
                {errorPlans ? (
                  <>
                    {' '}
                    <PlansLink />
                  </>
                ) : null}
              </span>
            </div>
          </div>
        </div>

        {watchFiles ? (
          <FilesReadyStrip
            line={filesLine}
            question={progress.pending > 0 ? stillReadingQuestion(progress) : null}
            ask={filesAsk}
            onGoAhead={goAhead}
            onWait={() => setFilesAsk('files')}
            onCancel={() => setFilesAsk(null)}
          />
        ) : null}

        {/* Attachment chips — symmetric add/remove animation (the exit plays before
            the row is dropped from the DOM). Height-capped at 40vh with a quiet internal
            scroll so a full tray of 10 chips can never squeeze the transcript on a small
            phone with the keyboard up; the meta row, notice, and error sit OUTSIDE this
            scroller so they always stay in view. */}
        {uploads.length > 0 && (
          <div className="mb-2 flex max-h-[40vh] flex-wrap gap-2 overflow-y-auto overscroll-y-contain px-1">
            {uploads.map((u) => {
              const isRemoving = removing.has(u.key);
              return (
                <div
                  key={u.key}
                  onClick={stop}
                  className={cn(
                    'flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs',
                    u.status === 'failed'
                      ? 'max-w-full flex-wrap bg-destructive/10 text-destructive'
                      : 'bg-secondary',
                    isRemoving
                      ? 'motion-safe:animate-out motion-safe:fade-out motion-safe:zoom-out-95 motion-safe:duration-150'
                      : 'motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-150',
                  )}
                >
                  {u.status === 'uploading' ? (
                    <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
                  ) : u.status === 'failed' ? (
                    <AlertCircle className="size-3.5 shrink-0" aria-hidden />
                  ) : u.preview ? (
                    /* A PERSON WHO PASTES TWO SCREENSHOTS CANNOT TELL THEM
                       APART BY NAME — both arrive as `pasted-image.png`. The
                       thumbnail is the only thing that distinguishes them. */
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={u.preview}
                      alt=""
                      className="size-5 shrink-0 rounded object-cover"
                    />
                  ) : (
                    <FileText className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
                  )}
                  <span className="max-w-[140px] truncate" title={u.file_name}>
                    {u.file_name}
                  </span>
                  {u.status === 'uploaded' && (
                    <span className="text-muted-foreground">{formatBytes(u.file_size)}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => removeUpload(u.key)}
                    aria-label={`Remove ${u.file_name}`}
                    className="v2-interactive hover:bg-background/70 rounded-full p-0.5 text-current transition-colors"
                  >
                    <X className="size-3.5" />
                  </button>
                  {/* THE SERVER'S WHOLE MESSAGE, on a line of its own under the
                      name. It used to be cut at 160px (about 25 characters) with
                      the rest only on a mouse hover, so a phone never showed why a
                      file was refused. The owner said yes to showing it in full,
                      24 September 2026. */}
                  {u.status === 'failed' && u.error && (
                    <span className="basis-full break-words opacity-80">
                      {u.error}
                      {u.plans ? (
                        <>
                          {' '}
                          <PlansLink />
                        </>
                      ) : null}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Pasted content staging — each card animates in on add and OUT on remove
            (the removing-set + timer mirror of the attachment chips), so removals are
            symmetric rather than an abrupt vanish. */}
        {pastedItems.length > 0 && (
          <div data-v2-strip="" className="mb-2 flex gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1">
            {pastedItems.map((item) => {
              const isRemoving = removingPasted.has(item.id);
              return (
                <div
                  key={item.id}
                  className={cn(
                    'shrink-0',
                    isRemoving
                      ? 'motion-safe:animate-out motion-safe:fade-out motion-safe:zoom-out-95 motion-safe:duration-150'
                      : 'motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-150',
                  )}
                >
                  <PastedContentCard content={item.text} onRemove={() => handleRemovePasted(item.id)} />
                </div>
              );
            })}
          </div>
        )}

        {/* The `@` picker, shared with the Space page's box (mention-picker.tsx). */}
        <MentionList picker={mentionPicker} />

        {/* Reply bar — the quote of the message the next turn answers, right above
            the pill as WhatsApp draws it: who wrote it and its first line, and ✕
            (or Escape) to take it off. The same persistent-node collapse as the
            rows above, holding the last quote while it folds away. */}
        <div
          className={cn(
            'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
            replyTo ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
          )}
        >
          <div className="overflow-hidden" inert={!replyTo}>
            <div
              className={cn(
                'bg-background mb-2 flex items-center gap-2 rounded-2xl border py-2 pr-2 pl-3 text-xs transition-opacity duration-200 ease-out motion-reduce:transition-none',
                replyTo ? 'opacity-100' : 'opacity-0',
              )}
            >
              <CornerUpLeft aria-hidden className="text-muted-foreground size-3.5 shrink-0" />
              {replyShown && (
                // The same shape as the quote the reply will carry (rows/QuoteFrame.tsx).
                <QuoteFrame
                  className="bg-foreground/[0.06] flex-1 dark:bg-foreground/[0.08]"
                  tone={
                    quoteToneOf ? quoteToneOf(replyShown) : replyShown.role === 'assistant' ? 'lawexa' : 'plain'
                  }
                  name={
                    <>
                      <span className="sr-only">Replying to </span>
                      {replyAuthorLabel(replyShown, viewerId)}
                    </>
                  }
                >
                  <span className="text-muted-foreground truncate">{replySnippet(replyShown)}</span>
                </QuoteFrame>
              )}
              <button
                type="button"
                onClick={(event) => {
                  stop(event);
                  setReply(null);
                }}
                aria-label="Cancel reply"
                className="v2-interactive text-muted-foreground hover:text-foreground hover:bg-secondary focus-visible:ring-ring flex size-7 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2"
              >
                <X aria-hidden className="size-3.5" />
              </button>
            </div>
          </div>
        </div>

        {recordable ? <ListeningBar state={recording} recorder={recorder} /> : null}

        <DictationCountdown state={dictating} dictation={dictation} />

        {/* ── The pill: the PromptInput card holds ONLY the single input row (or a dictation). ── */}
        <PromptInput
          value={input}
          onValueChange={(next) => {
            setInput(next);
            if (errorOpen) hideError();
            onEngage?.();
            // The `@` being typed, read at the caret (space chats only).
            mentionPicker.typed(next);
          }}
          onSubmit={handleSubmit}
          disabled={ownTurnRunning || isSubmitting || disabled}
          // Never more than a third of the visible screen (a phone with its keyboard up), as dictation's words.
          maxHeight="min(150px, 30dvh)"
          variant={isConfidential ? 'confidential' : 'default'}
          onClick={onEngage}
          // Downward-biased soft drop (not shadow-lg) so the floating pill casts NO
          // visible shade band UP into the transcript / jurisdiction chip (owner).
          className="shadow-[0_6px_16px_-8px_rgba(0,0,0,0.28)]"
          joinedAbove={joinedAbove}
        >
          {dictationOpen ? (
            <DictationPanel
              state={dictating}
              dictation={dictation}
              canSend={!sendHeld}
              isSending={isSubmitting}
              onAttach={() => fileInputRef.current?.click()}
            />
          ) : (
            /* ── The single input row: + menu | textarea | Dictate/Send/Stop. ── */
            <div className="flex items-end gap-1.5">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Attach files and privacy options"
                    onClick={(event) => {
                      stop(event);
                      onEngage?.();
                    }}
                    disabled={ownTurnRunning || isSubmitting || disabled}
                    className="v2-interactive text-primary hover:bg-secondary focus-visible:ring-ring flex size-8 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="size-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-72" onClick={stop}>
                  <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                    <Paperclip className="text-muted-foreground" />
                    <span className="flex-1">Attach files</span>
                    {/* THE LIMIT IS STATED WHERE THE CHOICE IS MADE. A person who
                        picks an 8MB photo should learn it here, not from a 422
                        after watching it upload. Two numbers because the caps
                        genuinely differ, and one of them would be a lie. */}
                    <span className="text-muted-foreground text-xs">
                      {attachmentHintIn(privateMode, uploadLimits, fileRule)}
                    </span>
                  </DropdownMenuItem>

                  {(isRedacted || isConfidential) && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel>Privacy (locked for this chat)</DropdownMenuLabel>
                      {isRedacted && (
                        <DropdownMenuCheckboxItem
                          checked
                          disabled
                          onSelect={(e) => e.preventDefault()}
                        >
                          <VenetianMask className="text-indigo-500" />
                          <span className="flex flex-col">
                            <span className="font-medium leading-tight">Redacted mode</span>
                            <span className="text-muted-foreground text-xs">
                              {hiddenNames ? `Hides ${hiddenNames} from the model` : 'Hides personal details from the model'}
                            </span>
                          </span>
                        </DropdownMenuCheckboxItem>
                      )}
                      {isConfidential && (
                        <DropdownMenuCheckboxItem
                          checked
                          disabled
                          onSelect={(e) => e.preventDefault()}
                        >
                          <ShieldCheck className="text-emerald-600 dark:text-emerald-500" />
                          <span className="flex flex-col">
                            <span className="font-medium leading-tight">Confidential mode</span>
                            <span className="text-muted-foreground text-xs">
                              Stored only on this device until you delete it
                            </span>
                          </span>
                        </DropdownMenuCheckboxItem>
                      )}
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              <PromptInputTextarea
                placeholder={pastedItems.length > 0 ? 'Add a message…' : placeholder}
                onFocus={onEngage}
                // The `@` picker's keys, caret and combobox (mention-picker.tsx).
                {...mentionPicker.textareaProps}
                // Compact v1-floating-prompt scale (min-h-9 = 36px, py-2). Font size is
                // NOT shrunk — the base Textarea stays text-base on mobile (iOS zoom).
                className="text-foreground placeholder:text-muted-foreground min-h-9 flex-1 px-2 py-2"
                // Measured only when it has text: a measurement lays out the whole
                // transcript behind it, which cost an open ~200 ms (prompt-input.tsx).
                lazyAutosize
                onLargePaste={addPasted}
                /* A pasted picture goes down the SAME path as one chosen with the
                   attach button, so the type check, the size cap, the duplicate
                   check and the chip are all one implementation rather than two
                   that can drift. */
                onPasteFiles={(files) => void handleFilesAdded(files)}
              />

              {recordable && !recorderOpen ? (
                <TakeNotesButton state={recording} recorder={recorder} disabled={ownTurnRunning || isSubmitting || disabled} />
              ) : null}

              {dictatePlace === 'beside' && !(isStreaming && canStop) ? (
                <PromptInputAction tooltip="Dictate">
                  <DictateButton onStart={startDictation} disabled={isSubmitting || disabled} />
                </PromptInputAction>
              ) : null}

              {isStreaming && canStop ? (
                <PromptInputAction tooltip={isCancelling ? 'Cancelling' : 'Stop generating'}>
                  <Button
                    type="button"
                    size="icon"
                    variant="destructive"
                    className="v2-interactive size-8 shrink-0 rounded-full disabled:opacity-70"
                    onClick={onStop}
                    disabled={isCancelling}
                    aria-label={isCancelling ? 'Cancelling' : 'Stop generating'}
                  >
                    {isCancelling ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Square className="size-4" />
                    )}
                  </Button>
                </PromptInputAction>
              ) : offerDictate ? (
                <PromptInputAction tooltip="Dictate">
                  <DictateButton onStart={startDictation} disabled={isSubmitting || disabled} />
                </PromptInputAction>
              ) : (
                // While a turn runs that this reader may not stop (a colleague's,
                // Spaces F4), Send stays in place, held, and says whose answer it
                // waits for.
                <PromptInputAction tooltip={arrowLabel}>
                  <Button
                    type="button"
                    size="icon"
                    className="v2-interactive bg-primary hover:bg-primary/90 size-8 shrink-0 rounded-full"
                    onClick={handleSubmit}
                    disabled={!canSend || isStreaming}
                    aria-label={arrowLabel}
                  >
                    {isSubmitting ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <ArrowUp className="size-4" />
                    )}
                  </Button>
                </PromptInputAction>
              )}
            </div>
          )}
        </PromptInput>

        {dictationOpen ? <DictationHint state={dictating} /> : null}

        <FileUploadContent>
          <div className="flex min-h-[200px] w-full items-center justify-center">
            <div className="bg-background/90 m-4 w-full max-w-md rounded-lg border p-8 shadow-lg">
              <div className="mb-4 flex justify-center">
                <FileUp className="text-muted-foreground size-8" aria-hidden />
              </div>
              <h3 className="mb-2 text-center text-base font-medium">Drop to upload</h3>
              <p className="text-muted-foreground text-center text-sm">
                Release to attach a PDF, DOC, DOCX, RTF or a picture to your
                message
              </p>
            </div>
          </div>
        </FileUploadContent>
      </FileUpload>
    </div>
  );
}

/**
 * The composer's RESOLVING visual lives in `./skeletons` (`ComposerSkeleton`), not
 * here. It was co-located with the real pill for lockstep, but the route boundary
 * (`app/v2/c/[id]/loading.tsx`) has to draw the same shape — and it is a SERVER
 * component, so importing it from this `'use client'` module would drag the whole
 * prompt-input tree into the loading payload. `./skeletons` is dependency-free and
 * server-safe, and it is now the ONE definition every consumer renders.
 *
 * LOCKSTEP STILL APPLIES: change the pill's geometry below and change
 * `ComposerSkeleton` in the same commit (its docblock names the three numbers that
 * must agree).
 */
