import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Message } from "#components/message.tsx";
import { SettingsRow } from "#components/settings/settings-ui.tsx";
import { UsdField } from "#components/settings/usd-field.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
} from "#components/ui/dialog.tsx";
import { Switch } from "#components/ui/switch.tsx";
import {
  type Billing,
  saveAutoRefill,
} from "#lib/billing/billing.functions.ts";
import { formatPrice, topUpUsd } from "#lib/billing/pricing.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

/** Turns buying credit when the balance gets low on or off, and sets how. */
export function AutoRefill({
  organizationId,
  saved,
}: {
  organizationId: string;
  saved: Billing["autoRefill"];
}) {
  const { enabled, thresholdUsd, amountUsd, lastError } = saved;
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (
      changes: Partial<
        Pick<typeof saved, "enabled" | "thresholdUsd" | "amountUsd">
      >,
    ) =>
      saveAutoRefill({
        data: { organizationId, enabled, thresholdUsd, amountUsd, ...changes },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["billing"] });
      setOpen(false);
    },
  });
  const failure =
    save.error &&
    requestErrorMessage(save.error, "Could not save auto-refill.");
  const problem = (!open && failure) || lastError;

  return (
    <SettingsRow
      title="Auto-refill"
      detail={
        <>
          Adds {formatPrice(amountUsd)} when the balance falls below{" "}
          {formatPrice(thresholdUsd)}
          {problem && (
            <span role="alert" className="text-destructive block">
              {problem}
            </span>
          )}
        </>
      }
    >
      <Button variant="outline" onClick={() => setOpen(true)}>
        Edit
      </Button>
      <Switch
        aria-label="Auto-refill"
        checked={save.isPending ? (save.variables.enabled ?? enabled) : enabled}
        disabled={save.isPending}
        onCheckedChange={(enabled) => save.mutate({ enabled })}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Auto-refill</DialogTitle>
          </DialogHeader>
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              save.mutate({
                thresholdUsd: Number(form.get("thresholdUsd")),
                amountUsd: Number(form.get("amountUsd")),
              });
            }}
          >
            <DialogPanel className="flex flex-col gap-4">
              <UsdField
                label="When the balance falls below"
                name="thresholdUsd"
                min={1}
                defaultValue={String(thresholdUsd)}
              />
              <UsdField
                label="Add"
                name="amountUsd"
                min={topUpUsd.min}
                defaultValue={String(amountUsd)}
              />
              <Message variant="error">{failure}</Message>
            </DialogPanel>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={save.isPending}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </SettingsRow>
  );
}
