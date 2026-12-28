import React, { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';

interface QuickMeetingTitleDialogProps {
  open: boolean;
  initialTitle: string;
  onClose: () => void;
  onConfirm: (title: string) => void;
}

const QuickMeetingTitleDialog: React.FC<QuickMeetingTitleDialogProps> = ({
  open,
  initialTitle,
  onClose,
  onConfirm,
}) => {
  const [draft, setDraft] = useState(initialTitle);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const hintId = useId();

  useEffect(() => {
    if (!open) return;
    setDraft(initialTitle);
    setError('');
    // Radix may focus its close button first; keep the title field ready for typing.
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open, initialTitle]);

  const submit = () => {
    const title = draft.trim();
    if (!title) {
      setError('请输入会议主题');
      inputRef.current?.focus();
      return;
    }
    onConfirm(title);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent className="max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="text-lg">编辑会议主题</DialogTitle>
          <DialogDescription>
            修改本次主题；取消或关闭保留原主题，确认后需点击「快速会议」才创建房间。
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="flex flex-col gap-2">
            <label
              htmlFor="quick-meeting-title"
              className="text-xs text-suite-text dark:text-suite-text-dark"
            >
              会议主题
            </label>
            <Input
              ref={inputRef}
              id="quick-meeting-title"
              value={draft}
              maxLength={200}
              placeholder="请输入会议主题"
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) setError('');
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : hintId}
            />
            {error ? (
              <p
                id={errorId}
                role="alert"
                className="text-xs text-suite-danger dark:text-suite-danger-dark"
              >
                {error}
              </p>
            ) : null}
            <p id={hintId} className="text-xs text-suite-muted dark:text-suite-muted-dark">
              仅用于本次待创建会议，最多 200 个字符；留空时提示请输入会议主题。
            </p>
          </div>
          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" className="h-11" onClick={onClose}>
              取消
            </Button>
            <Button type="submit" className="h-11 w-[88px]">
              确认
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default QuickMeetingTitleDialog;
