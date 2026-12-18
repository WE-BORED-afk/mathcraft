import { X } from 'lucide-react';
import { MathfieldElement } from 'mathlive';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { smartDeleteBackward } from '../engine/atomicDelete';
import { detectEditorSlotContext, EditorSlotContext } from '../engine/slotContext';

// CRITICAL offline settings: point MathLive to local public fonts and disable sound/built-in keyboard
MathfieldElement.fontsDirectory = '/mathlive/fonts';
MathfieldElement.soundsDirectory = null;

export interface MathEditorHandle {
  insertLatex: (snippet: string) => void;
  insertNewLine: () => void;
  executeCommand: (command: string) => void;
  focus: () => void;
  clear: () => void;
}

interface MathEditorProps {
  value: string;
  onChange: (latex: string) => void;
  onSubmit: () => void;
  onSlotContextChange?: (ctx: EditorSlotContext) => void;
  placeholder?: string;
}

export const MathEditor = forwardRef<MathEditorHandle, MathEditorProps>(
  (
    {
      value,
      onChange,
      onSubmit,
      onSlotContextChange,
      placeholder = 'พิมพ์โจทย์...',
    },
    ref,
  ) => {
    const hostRef = useRef<HTMLDivElement>(null);
    const mfRef = useRef<MathfieldElement | null>(null);
    const onChangeRef = useRef(onChange);
    const onSubmitRef = useRef(onSubmit);
    const onSlotContextRef = useRef(onSlotContextChange);

    onChangeRef.current = onChange;
    onSubmitRef.current = onSubmit;
    onSlotContextRef.current = onSlotContextChange;

    const emitSlotContext = () => {
      const mf = mfRef.current;
      const cb = onSlotContextRef.current;
      if (!mf || !cb) return;
      try {
        const prefix = mf.position > 0 ? mf.getValue(0, mf.position, 'latex') : '';
        const suffix =
          mf.position < mf.lastOffset
            ? mf.getValue(mf.position, mf.lastOffset, 'latex')
            : '';
        cb(detectEditorSlotContext(prefix, suffix));
      } catch {
        cb('normal');
      }
    };

    useEffect(() => {
      const container = hostRef.current;
      if (!container) return;

      const mf = new MathfieldElement();
      mf.mathVirtualKeyboardPolicy = 'manual';
      mf.smartMode = true;
      mf.smartFence = true;
      mf.smartSuperscript = true;
      mf.removeExtraneousParentheses = true;
      mf.setAttribute('aria-label', 'ช่องป้อนสมการคณิตศาสตร์');
      mf.placeholder = placeholder;
      mf.value = value;

      const handleInput = () => {
        onChangeRef.current(mf.getValue('latex'));
        emitSlotContext();
      };

      const handleSelectionChange = () => {
        emitSlotContext();
      };

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          onSubmitRef.current();
          return;
        }
        if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (smartDeleteBackward(mf)) {
            e.preventDefault();
            e.stopPropagation();
            onChangeRef.current(mf.getValue('latex'));
            emitSlotContext();
          }
        }
      };

      mf.addEventListener('input', handleInput);
      mf.addEventListener('selection-change', handleSelectionChange);
      mf.addEventListener('keydown', handleKeyDown);

      container.innerHTML = '';
      container.appendChild(mf);
      mfRef.current = mf;

      return () => {
        mf.removeEventListener('input', handleInput);
        mf.removeEventListener('selection-change', handleSelectionChange);
        mf.removeEventListener('keydown', handleKeyDown);
        mfRef.current = null;
        container.innerHTML = '';
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      const mf = mfRef.current;
      if (!mf) return;
      const current = mf.getValue('latex');
      if (current !== value) {
        mf.setValue(value, { silenceNotifications: true });
        emitSlotContext();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    useImperativeHandle(
      ref,
      () => ({
        insertLatex(snippet: string) {
          const mf = mfRef.current;
          if (!mf) return;
          mf.focus();
          const prefix = mf.position > 0 ? mf.getValue(0, mf.position, 'latex') : '';
          const suffix =
            mf.position < mf.lastOffset
              ? mf.getValue(mf.position, mf.lastOffset, 'latex')
              : '';
          const inVarSlot = detectEditorSlotContext(prefix, suffix) === 'variable-only';

          mf.insert(snippet, {
            insertionMode: 'replaceSelection',
            selectionMode: 'placeholder',
          });

          if (
            inVarSlot &&
            /^(?:[a-zA-Z]|\\(?:alpha|beta|theta|rho|phi|lambda))$/.test(
              snippet.trim(),
            )
          ) {
            mf.executeCommand('moveToNextPlaceholder');
          }

          onChangeRef.current(mf.getValue('latex'));
          emitSlotContext();
        },
        insertNewLine() {
          const mf = mfRef.current;
          if (!mf) return;
          mf.focus();
          const current = mf.getValue('latex').trim();
          if (!current) {
            mf.insert('\\begin{cases} #? \\\\ #? \\end{cases}', {
              insertionMode: 'replaceAll',
              selectionMode: 'placeholder',
            });
          } else if (current.includes('\\begin{cases}')) {
            const updated = current.replace(
              /\\end\{cases\}\s*$/,
              ' \\\\ \\placeholder{} \\end{cases}',
            );
            mf.setValue(updated, { silenceNotifications: true });
            mf.position = mf.lastOffset;
            mf.executeCommand('moveToPreviousPlaceholder');
          } else {
            mf.setValue(
              `\\begin{cases} ${current} \\\\ \\placeholder{} \\end{cases}`,
              { silenceNotifications: true },
            );
            mf.position = mf.lastOffset;
            mf.executeCommand('moveToPreviousPlaceholder');
          }
          onChangeRef.current(mf.getValue('latex'));
          emitSlotContext();
        },
        executeCommand(command: string) {
          const mf = mfRef.current;
          if (!mf) return;
          mf.focus();
          if (command === 'deleteBackward') {
            if (!smartDeleteBackward(mf)) {
              mf.executeCommand('deleteBackward');
            }
          } else {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            mf.executeCommand(command as any);
          }
          onChangeRef.current(mf.getValue('latex'));
          emitSlotContext();
        },
        focus() {
          mfRef.current?.focus();
        },
        clear() {
          const mf = mfRef.current;
          if (!mf) return;
          mf.setValue('', { silenceNotifications: true });
          mf.focus();
          onChangeRef.current('');
          onSlotContextRef.current?.('normal');
        },
      }),
      [],
    );

    return (
      <div className="w-full h-[92px] flex items-center gap-2 overflow-hidden">
        <div
          ref={hostRef}
          className="flex-1 min-w-0 h-full flex items-center overflow-x-auto overflow-y-auto cursor-text scrollbar-thin"
          onClick={() => mfRef.current?.focus()}
        />
        {value.trim().length > 0 && (
          <button
            type="button"
            onClick={() => {
              const mf = mfRef.current;
              if (mf) {
                mf.setValue('', { silenceNotifications: true });
                mf.focus();
              }
              onChangeRef.current('');
              onSlotContextRef.current?.('normal');
            }}
            className="w-7 h-7 rounded-full bg-slate-200/80 dark:bg-slate-700/80 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-200 flex items-center justify-center shrink-0 transition"
            aria-label="ล้างสมการ"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  },
);

MathEditor.displayName = 'MathEditor';
