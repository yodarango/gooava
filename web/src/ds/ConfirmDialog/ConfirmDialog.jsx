import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { Button } from "../Button/Button";
import "./ConfirmDialog.css";

// Reusable, keyboard-accessible confirmation displayed above app drawers.
export const ConfirmDialog = ({
  open,
  title,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  busy = false,
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const confirmRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const busyRef = useRef(busy);
  onCancelRef.current = onCancel;
  busyRef.current = busy;

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement;
    cancelRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!busyRef.current) onCancelRef.current?.();
      } else if (event.key === "Tab") {
        const buttons = [cancelRef.current, confirmRef.current].filter(
          (button) => button && !button.disabled,
        );
        if (!buttons.length) {
          event.preventDefault();
          return;
        }
        const index = buttons.indexOf(document.activeElement);
        if (index === -1 || (event.shiftKey && index === 0) || (!event.shiftKey && index === buttons.length - 1)) {
          event.preventDefault();
          buttons[event.shiftKey ? buttons.length - 1 : 0].focus();
        }
      }
    };
    const handleFocus = (event) => {
      if (!dialogRef.current?.contains(event.target)) {
        (cancelRef.current?.disabled ? dialogRef.current : cancelRef.current)?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("focusin", handleFocus, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("focusin", handleFocus, true);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className='confirm-dialog-2hn4__overlay'>
      <div className='confirm-dialog-2hn4__backdrop' onClick={() => !busy && onCancel?.()} />
      <div
        className='confirm-dialog-2hn4'
        ref={dialogRef}
        tabIndex={-1}
        role='alertdialog'
        aria-modal='true'
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <h2 className='confirm-dialog-2hn4__title' id={titleId}>{title}</h2>
        <div className='confirm-dialog-2hn4__message' id={descriptionId}>{children}</div>
        <div className='confirm-dialog-2hn4__actions'>
          <Button ref={cancelRef} secondary type='button' disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button ref={confirmRef} danger type='button' disabled={busy} onClick={onConfirm}>
            {busy ? "Working…" : confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
};