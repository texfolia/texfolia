import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@texfolia/ui/components/alert-dialog";
import { Button } from "@texfolia/ui/components/button";

import {
  useSettings,
  useSettingsDirty,
} from "#/lib/settings/settings-provider";
import { settingsError } from "#/lib/settings/settings-store";

export function SettingsFooter({
  onSave,
  onCancel,
}: {
  onSave?: () => void;
  onCancel?: () => void;
}) {
  const settings = useSettings((state) => ({
    saving: state.saving,
    error: settingsError(state),
    discard: state.discard,
    apply: state.apply,
  }));
  const dirty = useSettingsDirty();
  return (
    <footer className="mt-4 flex shrink-0 flex-wrap items-center justify-end gap-2 border-t pt-4">
      <div className="mr-auto min-w-0 basis-full text-sm sm:basis-auto">
        <p role="status" className="text-muted-foreground">
          {settings.saving
            ? "Saving settings…"
            : dirty
              ? "Unsaved changes"
              : "All changes saved"}
        </p>
        {settings.error && (
          <p role="alert" className="text-destructive mt-1">
            {settings.error}
          </p>
        )}
      </div>
      <Button
        variant="outline"
        disabled={settings.saving}
        onClick={() => {
          settings.discard();
          onCancel?.();
        }}
      >
        Cancel
      </Button>
      <Button
        variant="outline"
        disabled={settings.saving || !dirty}
        onClick={() => void settings.apply()}
      >
        Apply
      </Button>
      <Button
        disabled={settings.saving}
        onClick={() =>
          void settings.apply(true).then((saved) => {
            if (saved) onSave?.();
          })
        }
      >
        Save
      </Button>
    </footer>
  );
}

export function SettingsCloseGuard({
  open,
  onKeepEditing,
  onDiscard,
  onApply,
}: {
  open?: boolean;
  onKeepEditing?: () => void;
  onDiscard?: () => void;
  onApply?: () => void;
}) {
  const settings = useSettings((state) => ({
    closeGuard: state.closeGuard,
    setCloseGuard: state.setCloseGuard,
    saving: state.saving,
    error: settingsError(state),
    discard: state.discard,
    apply: state.apply,
  }));
  return (
    <AlertDialog
      open={open ?? settings.closeGuard}
      onOpenChange={(next) => {
        if (!next) {
          settings.setCloseGuard(false);
          onKeepEditing?.();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogTitle>Unsaved settings changes</AlertDialogTitle>
        <AlertDialogDescription>
          Apply your changes and keep Settings open, or discard them before
          leaving.
        </AlertDialogDescription>
        {settings.error && (
          <p role="alert" className="text-destructive text-sm">
            {settings.error}
          </p>
        )}
        <AlertDialogFooter>
          <Button
            variant="outline"
            disabled={settings.saving}
            onClick={() => {
              settings.setCloseGuard(false);
              onKeepEditing?.();
            }}
          >
            Keep editing
          </Button>
          <Button
            variant="outline"
            disabled={settings.saving}
            onClick={() => {
              settings.discard();
              onDiscard?.();
            }}
          >
            Discard
          </Button>
          <Button
            disabled={settings.saving}
            onClick={() =>
              void settings.apply().then((saved) => {
                if (saved) onApply?.();
              })
            }
          >
            {settings.saving ? "Applying…" : "Apply"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
