import { MousePointer2 } from "lucide-react";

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

const ticks = [0, 2, 4, 6, 8, 10];

export function TypesetPdf() {
  return (
    <div className={ws.canvas}>
      <article className={ws.paper} aria-label="Compiled PDF preview">
        <h3>Spectral Bounds for Damped Oscillators</h3>
        <p className={ws.authors}>Maya Chen and Alex Park</p>
        <p className={ws.abstract}>
          Each oscillation is smaller than the last. For a displacement of{" "}
          <i>x(t) = Ae</i>
          <sup>−γt</sup> cos(<i>ωt</i>), the amplitude decays exponentially. The
          curve stays between the two bounds shown in Figure 1.
        </p>
        <figure>
          <div className="relative">
            <svg
              viewBox="-32 -82 404 186"
              className="w-full"
              role="img"
              aria-label="Damped oscillation with dashed decay bounds"
            >
              <g stroke="#d2d0c9" strokeWidth="0.7" fill="none">
                <path d="M0 -68H360 M0 -34H360 M0 34H360 M0 68H360" />
                <path d="M72 -74V74 M144 -74V74 M216 -74V74 M288 -74V74" />
              </g>
              <path
                d="M0 -74V74H362 M0 0H362"
                fill="none"
                stroke="#32353d"
                strokeWidth="1"
              />
              <g fill="#555963" fontSize="14" fontFamily="Georgia, serif">
                {ticks.map((tick) => (
                  <text key={tick} x={tick * 36} y="92" textAnchor="middle">
                    {tick}
                  </text>
                ))}
                <text x="-10" y="-64" textAnchor="end">
                  1
                </text>
                <text x="-10" y="4" textAnchor="end">
                  0
                </text>
                <text x="-10" y="71" textAnchor="end">
                  −1
                </text>
              </g>
              <g fill="none">
                <path
                  d={dampedWave}
                  stroke="#1c1e24"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <g stroke="#227050" strokeDasharray="5 4" strokeWidth="1.6">
                  <path d={decayEnvelope} />
                  <path d={decayEnvelope} transform="scale(1 -1)" />
                </g>
              </g>
            </svg>
            <span className={ws.cursor}>
              <MousePointer2 /> Maya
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
