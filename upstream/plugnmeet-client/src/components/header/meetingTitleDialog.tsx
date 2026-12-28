import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';

export interface MeetingTitleDialogProps {
  open: boolean;
  currentTitle: string;
  onClose: () => void;
  onSave: (title: string, signal: AbortSignal) => Promise<void>;
}

const MAX_TITLE_LENGTH = 200;

const MeetingTitleDialog: React.FC<MeetingTitleDialogProps> = ({
  open,
  currentTitle,
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState(currentTitle);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  const wasOpenRef = useRef(false);
  const errorId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
      savingRef.current = false;
      setSaving(false);
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setDraft(currentTitle);
    setError('');
    savingRef.current = false;
    setSaving(false);
    // Radix may focus its close button first; keep the title field ready for typing.
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open, currentTitle]);

  const closeDialog = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    savingRef.current = false;
    setSaving(false);
    onClose();
  }, [onClose]);

  const submit = async () => {
    if (savingRef.current) return;
    const title = draft.trim();
    if (!title) {
      setError('请输入会议主题');
      inputRef.current?.focus();
      return;
    }
    if (title === currentTitle.trim()) {
      onClose();
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      await onSave(title, controller.signal);
      if (controller.signal.aborted) return;
      if (abortRef.current === controller) abortRef.current = null;
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
      onClose();
    } catch {
      if (controller.signal.aborted) return;
      if (abortRef.current === controller) abortRef.current = null;
      savingRef.current = false;
      if (mountedRef.current) {
        setSaving(false);
        setError('会议主题更新失败，请重试');
      }
      inputRef.current?.focus();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeDialog();
      }}
    >
      <DialogContent
        className="max-w-[520px] gap-[18px] rounded-xl p-8"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold">编辑会议主题</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="flex flex-col gap-[18px]"
        >
          <div className="flex flex-col gap-2">
            <label
              htmlFor="meeting-title-input"
              className="text-xs font-medium text-suite-muted dark:text-suite-muted-dark"
            >
              会议主题
            </label>
            <Input
              ref={inputRef}
              id="meeting-title-input"
              value={draft}
              maxLength={MAX_TITLE_LENGTH}
              placeholder="请输入会议主题"
              onChange={(e) => {
                setDraft(e.target.value.slice(0, MAX_TITLE_LENGTH));
                if (error) setError('');
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="h-11 border-[#D5DEEA] dark:border-[#374151] dark:bg-suite-subtle-dark"
            />
            {error ? (
              <p
                id={errorId}
                role="alert"
                data-meeting-title-error="true"
                className="text-xs text-[#B42318] dark:text-[#FCA5A5]"
              >
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter className="mt-0 gap-3">
            <Button type="button" variant="outline" className="h-11 w-[88px]" onClick={closeDialog}>
              取消
            </Button>
            <Button
              type="submit"
              className="h-11 w-[88px]"
              disabled={saving}
              aria-busy={saving || undefined}
              data-meeting-title-save="true"
            >
              {saving ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default MeetingTitleDialog;
