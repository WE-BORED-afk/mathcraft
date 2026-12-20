import { X } from 'lucide-react';
import { MathfieldElement } from 'mathlive';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { smartDeleteBackward } from '../engine/atomicDelete';
import { detectMathfieldSlotContext, EditorSlotContext } from '../engine/slotContext';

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
    const lastEmittedValueRef = useRef<string>(value);

    onChangeRef.current = onChange;
    onSubmitRef.current = onSubmit;
    onSlotContextRef.current = onSlotContextChange;

    const emitSlotContext = () => {
      const mf = mfRef.current;
      const cb = onSlotContextRef.current;
      if (!mf || !cb) return;
      try {
        cb(detectMathfieldSlotContext(mf));
      } catch {
        cb('normal');
      }
    };

    const syncValueFromMathfield = () => {
      const mf = mfRef.current;
      if (!mf) return;
      const next = mf.getValue('latex');
      if (next !== lastEmittedValueRef.current) {
        lastEmittedValueRef.current = next;
        onChangeRef.current(next);
      }
    };

    const ensureMathMode = (mf: MathfieldElement) => {
      if (mf.mode !== 'math') {
        mf.mode = 'math';
      }
    };

    const clearField = () => {
      const mf = mfRef.current;
      if (!mf) return;
      ensureMathMode(mf);
      if (mf.getValue('latex').length > 0) {
        mf.select();
        mf.insert('', {
          insertionMode: 'replaceSelection',
          selectionMode: 'after',
          mode: 'math',
        });
        if (mf.getValue('latex').length > 0) {
          mf.setValue('', { silenceNotifications: true, mode: 'math' });
        }
      }
      mf.focus();
      syncValueFromMathfield();
      onSlotContextRef.current?.('normal');
    };

    useEffect(() => {
      const container = hostRef.current;
      if (!container) return;

      const mf = new MathfieldElement();
      mf.mathVirtualKeyboardPolicy = 'manual';
      // Disable smartMode so Spacebar or multi-letter names never flip the calculator into text mode
      mf.smartMode = false;
      mf.smartFence = true;
      mf.smartSuperscript = true;
      mf.removeExtraneousParentheses = true;
      mf.setAttribute('aria-label', 'ช่องป้อนสมการคณิตศาสตร์');
      mf.placeholder = placeholder;
      mf.style.margin = 'auto 0';
      mf.style.flexShrink = '0';
      mf.value = value;
      lastEmittedValueRef.current = mf.getValue('latex');

      const handleInput = () => {
        syncValueFromMathfield();
        emitSlotContext();
      };

      const handleSelectionChange = () => {
        emitSlotContext();
      };

      // Capture-phase keydown runs BEFORE MathLive's Shadow DOM keyboard-sink listener,
      // preventing double-deletion on physical Backspace and ensuring clean Enter submit.
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          onSubmitRef.current();
          return;
        }
        if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (smartDeleteBackward(mf)) {
            e.preventDefault();
            e.stopPropagation();
            syncValueFromMathfield();
            emitSlotContext();
          }
        }
      };

      mf.addEventListener('input', handleInput);
      mf.addEventListener('selection-change', handleSelectionChange);
      mf.addEventListener('keydown', handleKeyDown, true);

      container.innerHTML = '';
      container.appendChild(mf);
      mfRef.current = mf;

      return () => {
        mf.removeEventListener('input', handleInput);
        mf.removeEventListener('selection-change', handleSelectionChange);
        mf.removeEventListener('keydown', handleKeyDown, true);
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
        ensureMathMode(mf);
        mf.setValue(value, { silenceNotifications: true, mode: 'math' });
        lastEmittedValueRef.current = mf.getValue('latex');
        emitSlotContext();
      } else {
        lastEmittedValueRef.current = current;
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
          ensureMathMode(mf);

          const inVarSlot = detectMathfieldSlotContext(mf) === 'variable-only';

          mf.insert(snippet, {
            insertionMode: 'replaceSelection',
            selectionMode: 'placeholder',
            mode: 'math',
          });

          if (
            inVarSlot &&
            /^(?:[a-zA-Z]|\\(?:alpha|beta|theta|rho|phi|lambda))$/.test(
              snippet.trim(),
            )
          ) {
            mf.executeCommand('moveToNextPlaceholder');
          }

          syncValueFromMathfield();
          emitSlotContext();
        },
        insertNewLine() {
          const mf = mfRef.current;
          if (!mf) return;
          mf.focus();
          ensureMathMode(mf);

          const current = mf.getValue('latex').trim();
          const stripped = current.replace(/\\placeholder\{[^}]*\}/g, '').trim();

          if (!stripped) {
            mf.insert('\\begin{cases} #? \\\\ #? \\end{cases}', {
              insertionMode: 'replaceAll',
              selectionMode: 'placeholder',
              mode: 'math',
            });
          } else if (current.includes('\\begin{cases}')) {
            const endIdx = current.lastIndexOf('\\end{cases}');
            if (endIdx !== -1) {
              const updated = `${current.slice(0, endIdx)} \\\\ \\placeholder{} ${current.slice(endIdx)}`;
              mf.insert(updated, {
                insertionMode: 'replaceAll',
                selectionMode: 'after',
                mode: 'math',
              });
              mf.position = mf.lastOffset;
              mf.executeCommand('moveToPreviousPlaceholder');
            }
          } else {
            mf.insert(
              `\\begin{cases} ${current} \\\\ \\placeholder{} \\end{cases}`,
              {
                insertionMode: 'replaceAll',
                selectionMode: 'after',
                mode: 'math',
              },
            );
            mf.position = mf.lastOffset;
            mf.executeCommand('moveToPreviousPlaceholder');
          }

          syncValueFromMathfield();
          emitSlotContext();
        },
        executeCommand(command: string) {
          const mf = mfRef.current;
          if (!mf) return;
          mf.focus();
          if (command === 'deleteBackward') {
            // Avoid pushing empty no-op snapshots onto MathLive's undo stack when already empty
            if (mf.lastOffset === 0 && mf.getValue('latex') === '') {
              return;
            }
            if (!smartDeleteBackward(mf)) {
              mf.executeCommand('deleteBackward');
            }
          } else {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            mf.executeCommand(command as any);
          }
          syncValueFromMathfield();
          emitSlotContext();
        },
        focus() {
          mfRef.current?.focus();
        },
        clear() {
          clearField();
        },
      }),
      [],
    );

    return (
      <div className="w-full h-[92px] flex items-center gap-2 overflow-hidden">
        <div
          ref={hostRef}
          className="flex-1 min-w-0 h-full flex flex-col overflow-x-auto overflow-y-auto cursor-text scrollbar-thin"
          onClick={(e) => {
            if (e.target === hostRef.current) {
              mfRef.current?.focus();
            }
          }}
        />
        {value.trim().length > 0 && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={clearField}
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
