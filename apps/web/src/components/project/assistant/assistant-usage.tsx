import { Button } from "@texfolia/ui/components/button";
import { Input } from "@texfolia/ui/components/input";
import { toast } from "@texfolia/ui/components/toast";
import { useState } from "react";
import * as v from "valibot";

import {
  failureMessage,
  readAssistantResponse,
} from "#/lib/ai/assistant-client";
import { saveAssistantPreferences } from "#/lib/ai/assistant.functions";
import { type AiConfiguration, aiConfigurationSchema } from "#/lib/ai/schema";
import { routingFeeFor } from "#/lib/billing/prepaid-pricing";

const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

/** What the assistant costs, and the monthly cap on it. */
export function AssistantUsage({
  projectId,
  config,
  selected,
  onConfiguration,
}: {
  projectId: string;
  config: AiConfiguration;
  selected: AiConfiguration["models"][number] | undefined;
  onConfiguration: (config: AiConfiguration) => void;
}) {
  const markup = config.prepaidPricing
    ? (config.prepaidPricing.markupBps / 10_000) *
      (1 + routingFeeFor(config.prepaidPricing, selected?.id ?? "") / 10_000)
    : 1.2;
  const rate = (price: number) => dollars.format(price * 1_000_000 * markup);
  const [cap, setCap] = useState(String(config.monthlyCapDollars));
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    try {
      const response = await saveAssistantPreferences({
        data: {
          projectId,
          preferences: {
            defaultModel: selected?.id ?? null,
            monthlyCapDollars: Number(cap),
          },
        },
      });
      const body = await readAssistantResponse(
        response,
        "Could not save AI settings.",
      );
      onConfiguration(v.parse(aiConfigurationSchema, body));
      toast.add({ title: "AI preferences saved.", type: "success" });
    } catch (failure) {
      toast.add({
        title: "Could not save AI preferences",
        description: failureMessage(
          failure,
          "Could not save settings. Try again.",
        ),
        type: "error",
      });
    } finally {
      setSaving(false);
    }
  }
  return (
    <details className="shrink-0 border-b px-3 py-2 text-xs">
      <summary className="focus-visible:outline-ring cursor-pointer focus-visible:outline-2">
        {dollars.format(config.spentDollars)} used ·{" "}
        {dollars.format(config.monthlyCapDollars)} monthly cap
      </summary>
      <div className="flex flex-col gap-3 py-3">
        <p>
          {config.prepaidPricing
            ? "AI overages use prepaid credit after the included tokens are used."
            : "AI is billed monthly at model cost plus 20%, excluding applicable tax."}{" "}
          Failed and stopped requests may still incur usage.
        </p>
        {config.reservedDollars > 0 && (
          <p role="status">
            {dollars.format(config.reservedDollars)} reserved while usage
            settles.
          </p>
        )}
        {config.needsReview && (
          <p role="status">
            Some usage needs a billing review. Its reservation stays in place
            until resolved.
          </p>
        )}
        {selected && (
          <p className="tabular-nums">
            {rate(selected.inputPrice)} input · {rate(selected.outputPrice)}{" "}
            output
            {selected.cacheReadPrice !== undefined && (
              <> · {rate(selected.cacheReadPrice)} cache read</>
            )}
            {selected.cacheWritePrice !== undefined && (
              <> · {rate(selected.cacheWritePrice)} cache write</>
            )}{" "}
            per million tokens
          </p>
        )}
        <label className="flex items-center justify-between gap-3">
          Monthly AI spend cap (USD)
          <Input
            className="w-24 tabular-nums md:text-xs"
            type="number"
            min="0"
            max="10000"
            step="0.01"
            value={cap}
            onChange={(event) => setCap(event.target.value)}
          />
        </label>
        <p>
          Save to make the selected model your default for new chats. Caps apply
          to pre-tax usage; a $0 cap pauses AI.
        </p>
        <Button
          className="self-start"
          size="sm"
          variant="ghost"
          disabled={saving}
          onClick={() => void save()}
        >
          {saving ? "Saving…" : "Save AI preferences"}
        </Button>
      </div>
    </details>
  );
}
