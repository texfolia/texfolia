import { Button as UiButton } from "@ui-sdk/solid/button";
import { For, Show } from "solid-js";

import type { SyncAnchor } from "./example-source";

import ws from "./workspace-showcase.module.css";

function wavePath(envelope: boolean) {
  return Array.from({ length: 361 }, (_, i) => {
    const t = i / 36;
    const y = Math.exp(-0.22 * t) * (envelope ? 1 : Math.cos(3.6 * t));
    return `${i === 0 ? "M" : "L"}${i},${(-68 * y).toFixed(2)}`;
  }).join(" ");
}

const dampedWave = wavePath(false);
const decayEnvelope = wavePath(true);

export function TypesetPdf(props: {
  pdfUpdated: boolean;
  compiling: boolean;
  syncAnchor: SyncAnchor;
  onSync: (anchor: SyncAnchor) => void;
}) {
  return (
    <div class={ws.pdfCanvas}>
      <article
        class={ws.paper}
        data-compiling={props.compiling ? "true" : undefined}
        aria-label="Compiled PDF preview"
      >
        <h3>Spectral Bounds for Damped Oscillators</h3>
        <p class="mt-1 text-center text-[0.88em] text-(--ws-paper-ink) italic">
          Maya Chen, Alex Park, Kai Rivera
        </p>
        <p class="text-center text-[0.76em] text-(--ws-paper-muted)">
          Department of Applied Mathematics
        </p>

        <h4>1 &nbsp; Free vibration</h4>
        <p>
          For an underdamped mode with ratio <i>0 &lt; γ &lt; ω</i>
          <sub>0</sub>, the displacement decays exponentially in time:
        </p>

        <UiButton
          class={[
            ws.paperEquation,
            ws.paperTarget,
            props.syncAnchor === "equation" ? ws.paperTargetSynced : undefined,
          ]}
          onClick={() => props.onSync("equation")}
        >
          <span />
          <span>
            <i>x</i>(<i>t</i>) = <i>Ae</i>
            <sup>−γt</sup> cos(ω<i>t</i>)
          </span>
          <span class="text-[0.85em] opacity-70">(1)</span>
        </UiButton>

        <UiButton
          class={[
            ws.paperLemma,
            ws.paperTarget,
            props.syncAnchor === "lemma" ? ws.paperTargetSynced : undefined,
          ]}
          onClick={() => props.onSync("lemma")}
        >
          <strong>Lemma 1.1</strong> (Exponential bound). For every <i>t ≥ 0</i>{" "}
          and damping constant <i>γ &gt; 0</i>, |<i>x</i>(<i>t</i>
          )| ≤ <i>Ae</i>
          <sup>−γt</sup>.
        </UiButton>

        <figure class="m-0">
          <UiButton
            class={[
              ws.paperFigure,
              ws.paperTarget,
              props.pdfUpdated
                ? ws.paperFigureUpdated
                : props.syncAnchor === "figure"
                  ? ws.paperTargetSynced
                  : undefined,
            ]}
            onClick={() => props.onSync("figure")}
          >
            <Show when={props.pdfUpdated}>
              <span class={ws.paperUpdatedBadge}>Updated PDF</span>
            </Show>
            <svg
              viewBox="-28 -82 396 184"
              class="mx-auto w-[92%]"
              role="img"
              aria-label={
                props.pdfUpdated
                  ? "Damped oscillation with dashed decay envelope"
                  : "Damped oscillation plot"
              }
            >
              <g stroke="#d6d8df" stroke-width="0.7" fill="none">
                <path d="M0 -68H360 M0 -34H360 M0 34H360 M0 68H360" />
                <path d="M72 -74V74 M144 -74V74 M216 -74V74 M288 -74V74" />
              </g>
              <path
                d="M0 -74V74H362 M0 0H362"
                fill="none"
                stroke="#272a30"
                stroke-width="1"
              />
              <g fill="#454954" font-size="11" font-family="Georgia, serif">
                <For each={[0, 2, 4, 6, 8, 10]}>
                  {(tick) => (
                    <text x={tick * 36} y="92" text-anchor="middle">
                      {tick}
                    </text>
                  )}
                </For>
                <text x="-10" y="-64" text-anchor="end">
                  1
                </text>
                <text x="-10" y="4" text-anchor="end">
                  0
                </text>
                <text x="-10" y="71" text-anchor="end">
                  −1
                </text>
              </g>
              <g fill="none">
                <path
                  d={dampedWave}
                  stroke="#181a20"
                  stroke-width="2.1"
                  stroke-linecap="round"
                />
                <Show when={props.pdfUpdated}>
                  <g
                    class={ws.envelopeGroup}
                    stroke="#2b7a57"
                    stroke-dasharray="5 4"
                    stroke-width="1.65"
                  >
                    <path d={decayEnvelope} />
                    <path d={decayEnvelope} transform="scale(1 -1)" />
                  </g>
                </Show>
              </g>
            </svg>
          </UiButton>
          <figcaption class="mt-1 text-center text-[0.84em] text-(--ws-paper-ink)">
            <strong>Figure 1.</strong>{" "}
            {props.pdfUpdated
              ? "Displacement and spectral decay bounds ±Ae^(−γt)."
              : "Displacement over time."}
          </figcaption>
        </figure>
      </article>
    </div>
  );
}
