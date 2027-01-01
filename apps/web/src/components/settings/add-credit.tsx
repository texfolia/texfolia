import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { Message } from "#components/message.tsx";
import { UsdField } from "#components/settings/usd-field.tsx";
import { Button } from "#components/ui/button.tsx";
import { Checkbox } from "#components/ui/checkbox.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
} from "#components/ui/dialog.tsx";
import { Field, FieldLabel } from "#components/ui/field.tsx";
import { buyCredit } from "#lib/billing/billing.functions.ts";
import { topUpUsd } from "#lib/billing/pricing.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

/** Asks how much prepaid credit to buy, and continues to checkout. */
export function AddCredit({ organizationId }: { organizationId: string }) {
  const [open, setOpen] = useState(false);
  const buy = useMutation({
    mutationFn: (form: FormData) =>
      buyCredit({
        data: {
          organizationId,
          amountUsd: Number(form.get("amountUsd")),
          saveCard: form.has("saveCard"),
        },
      }),
    onSuccess: (url) => window.location.assign(url),
  });
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Add credit
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add credit</DialogTitle>
          </DialogHeader>
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault();
              buy.mutate(new FormData(event.currentTarget));
            }}
          >
            <DialogPanel className="flex flex-col gap-4">
              <UsdField
                label="Amount"
                name="amountUsd"
                min={topUpUsd.min}
                max={topUpUsd.max}
                defaultValue="20"
              />
              <Field orientation="horizontal">
                <Checkbox name="saveCard" value="on" defaultChecked />
                <FieldLabel className="font-normal">
                  Save card for auto-refill
                </FieldLabel>
              </Field>
              <Message variant="error">
                {buy.error &&
                  requestErrorMessage(
                    buy.error,
                    "Could not start top-up checkout.",
                  )}
              </Message>
            </DialogPanel>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={buy.isPending}>
                Continue to payment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
