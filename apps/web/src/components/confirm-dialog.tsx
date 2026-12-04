import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@texfolia/ui/components/alert-dialog";
import { Button } from "@texfolia/ui/components/button";
import { type ComponentProps, type ReactNode, useState } from "react";

export type Confirmation = {
  title: string;
  description: ReactNode;
  action: string;
  onConfirm: () => void;
};

export function ConfirmAlert({
  open,
  onOpenChange,
  title,
  description,
  action,
  pendingAction,
  cancelLabel = "Cancel",
  variant = "destructive",
  pending = false,
  disabled = false,
  error,
  alert,
  finalFocus,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  action: ReactNode;
  pendingAction?: ReactNode;
  cancelLabel?: string;
  variant?: ComponentProps<typeof Button>["variant"];
  pending?: boolean;
  disabled?: boolean;
  error?: string | null;
  alert?: ReactNode;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
  onConfirm: () => void;
  children?: ReactNode;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {alert ??
          (error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null)}
        <AlertDialogFooter>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={variant}
            disabled={pending || disabled}
            onClick={onConfirm}
          >
            {pending && pendingAction ? pendingAction : action}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ConfirmDialog({
  confirmation,
  onClose,
  finalFocus,
}: {
  confirmation: Confirmation | null;
  onClose: () => void;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}) {
  // Kept while the dialog animates closed.
  const [shown, setShown] = useState(confirmation);
  if (confirmation && confirmation !== shown) setShown(confirmation);
  return (
    <ConfirmAlert
      open={!!confirmation}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      finalFocus={finalFocus}
      title={shown?.title}
      description={shown?.description}
      action={shown?.action}
      onConfirm={() => {
        onClose();
        confirmation?.onConfirm();
      }}
    />
  );
}
