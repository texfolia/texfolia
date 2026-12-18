import { MousePointer2 } from "@lucide/solid";
import { For } from "solid-js";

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

export function TypesetPdf() {
  return (
    <div class={ws.canvas}>
      <article class={ws.paper} aria-label="Compiled PDF preview">
        <h3>Spectral Bounds for Damped Oscillators</h3>
        <p class={ws.authors}>Maya Chen and Alex Park</p>
        <p class={ws.abstract}>
          Each oscillation is smaller than the last. For a displacement of{" "}
          <i>x(t) = Ae</i>
          <sup>−γt</sup> cos(<i>ωt</i>), the amplitude decays exponentially. The
          curve stays between the two bounds shown in Figure 1.
        </p>
        <figure>
          <div class="relative">
            <svg
              viewBox="-32 -82 404 186"
              class="w-full"
              role="img"
              aria-label="Damped oscillation with dashed decay bounds"
            >
              <g stroke="#d2d0c9" stroke-width="0.7" fill="none">
                <path d="M0 -68H360 M0 -34H360 M0 34H360 M0 68H360" />
                <path d="M72 -74V74 M144 -74V74 M216 -74V74 M288 -74V74" />
              </g>
              <path
                d="M0 -74V74H362 M0 0H362"
                fill="none"
                stroke="#32353d"
                stroke-width="1"
              />
              <g fill="#555963" font-size="14" font-family="Georgia, serif">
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
                  stroke="#1c1e24"
                  stroke-width="2"
                  stroke-linecap="round"
                />

                <g stroke="#227050" stroke-dasharray="5 4" stroke-width="1.6">
                  <path d={decayEnvelope} />
                  <path d={decayEnvelope} transform="scale(1 -1)" />
                </g>
              </g>
            </svg>

            <span class={ws.cursor}>
              <MousePointer2 />
              Maya
            </span>
          </div>
          <figcaption>
            <strong>Figure 1.</strong> Displacement over time with decay bounds
            ±<i>Ae</i>
            <sup>−γt</sup>.
          </figcaption>
        </figure>
      </article>
    </div>
  );
}
