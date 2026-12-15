'use client';

import { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { MoreHorizontal, Redo2, Undo2 } from 'lucide-react';

import { applyAlign, runFormat, useFormatState } from '@/v2/features/notes/editor/formatting';
import { FontMenu, SizeStepper } from '@/v2/features/notes/editor/FontMenus';
import { shortcutLabel, useIsMac } from '@/v2/features/notes/editor/shortcut-label';
import { StyleSelect } from '@/v2/features/notes/editor/StyleSelect';
import { ToolbarButton, ToolbarDivider } from '@/v2/features/notes/editor/ToolbarButton';
import { ALIGN_OPTIONS, BLOCK_VERBS, REDO_KEYS, TEXT_VERBS, UNDO_KEYS } from '@/v2/features/notes/editor/toolbar-verbs';
import { DRAFT_MENU } from './DraftSaveBar';

const MARK_VERBS = TEXT_VERBS.filter((verb) => verb.verb === 'bold' || verb.verb === 'italic' || verb.verb === 'underline');
const LIST_VERBS = BLOCK_VERBS.filter((verb) => verb.verb === 'bulletList' || verb.verb === 'orderedList');
/** Left and centre, as screen 4 has them: right and justify stay on the computer's bar. */
const ALIGNS = ALIGN_OPTIONS.filter((option) => option.align === 'left' || option.align === 'center');

/**
 * The phone's tools while the reader types (Arthur's screens 2 and 4, 10
 * December 2026), at the foot of the sheet, so they sit on the keyboard:
 *
 *   undo · redo | Normal text | B I U | ···
 *
 * ··· opens a second row under it, in place, with no menu over the draft:
 *
 *   Font | − 12 + | bullets · numbers | left · centre · right
 *
 * Shown only while the editor has focus (draft-panel.css); every control keeps
 * that focus (no mousedown), so the keyboard stays up. The second row stays
 * as the reader left it until the sheet closes.
 */
export function DraftPhoneTools({ editor }: { editor: Editor }) {
  const state = useFormatState(editor);
  const mac = useIsMac();
  const keys = (binding: string) => shortcutLabel(binding, mac);
  const [more, setMore] = useState(false);

  return (
    <div className="v2-draft-typing-tools hidden shrink-0 flex-col border-t border-border/70 bg-popover xl:hidden">
      <div role="toolbar" aria-label="Formatting" aria-orientation="horizontal" className="flex h-12 items-center gap-0.5 px-2">
        <ToolbarButton
          icon={Undo2}
          label="Undo"
          shortcut={keys(UNDO_KEYS)}
          disabled={!state.canUndo}
          onPress={() => editor.chain().focus().undo().run()}
        />
        <ToolbarButton
          icon={Redo2}
          label="Redo"
          shortcut={keys(REDO_KEYS)}
          disabled={!state.canRedo}
          onPress={() => editor.chain().focus().redo().run()}
        />
        <ToolbarDivider />
        <StyleSelect editor={editor} state={state} mac={mac} menuClassName={DRAFT_MENU} />
        {MARK_VERBS.map(({ verb, icon, label, keys: binding }) => (
          <ToolbarButton
            key={verb}
            icon={icon}
            label={label}
            shortcut={keys(binding)}
            active={state[verb]}
            disabled={state.inCodeBlock}
            onPress={() => runFormat(editor, verb)}
          />
        ))}
        <ToolbarButton icon={MoreHorizontal} label="More formatting" active={more} onPress={() => setMore((open) => !open)} />
      </div>
      {more ? (
        <div
          role="toolbar"
          aria-label="More formatting"
          aria-orientation="horizontal"
          className="flex min-h-12 flex-wrap items-center gap-x-1 gap-y-1 border-t border-border/70 px-2 py-1.5"
        >
          <FontMenu editor={editor} compact />
          <SizeStepper editor={editor} />
          <ToolbarDivider />
          {LIST_VERBS.map(({ verb, icon, label, keys: binding }) => (
            <ToolbarButton
              key={verb}
              icon={icon}
              label={label}
              shortcut={keys(binding)}
              active={state[verb]}
              onPress={() => runFormat(editor, verb)}
            />
          ))}
          <ToolbarDivider />
          {ALIGNS.map(({ align, icon, label, keys: binding }) => (
            <ToolbarButton
              key={align}
              icon={icon}
              label={label}
              shortcut={keys(binding)}
              active={state.align === align}
              onPress={() => applyAlign(editor, align)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
