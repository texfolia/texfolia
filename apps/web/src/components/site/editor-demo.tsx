import {
  Check,
  FileText,
  GitBranch,
  MessageSquare,
  RotateCcw,
  Sparkles,
} from "@lucide/solid";
import { createSignal, For, onSettled, Show } from "solid-js";

import { Button } from "~/components/ui/button";

import styles from "~/styles/editor-demo.module.css";

function curve(envelope: boolean) {
  return Array.from({ length: 401 }, (_, i) => {
    const t = i / 40;
    const y = Math.exp(-0.22 * t) * (envelope ? 1 : Math.cos(3.5 * t));
    return `${i === 0 ? "M" : "L"}${i},${(-80 * y).toFixed(2)}`;
  }).join(" ");
}

const wave = curve(false);
const decay = curve(true);

function Paper(props: { applied: boolean }) {
  return (
    <div class={styles.preview}>
      <article class={styles.paper} aria-label="Sample PDF">
        <h2>Damped Oscillations</h2>
        <p class="text-center italic">Maya Chen and Alex Park</p>
        <h3>1 &nbsp; Free vibration</h3>
        <p>
          After an initial displacement, the amplitude of a damped oscillator
          decreases exponentially with time.
        </p>
        <div class={styles.equation}>
          <i>x</i>(<i>t</i>) = <i>Ae</i>
          <sup>−γt</sup> cos(ω<i>t</i>)
        </div>
        <svg
          viewBox="-33 -98 449 220"
          role="img"
          aria-label={
            props.applied
              ? "Damped wave with dashed decay envelope"
              : "Damped wave"
          }
        >
          <path
            d="M0 -90V90H406 M0 0H406"
            fill="none"
            stroke="currentColor"
            stroke-width="1"
          />
          <For each={[0, 2, 4, 6, 8, 10]}>
            {(t) => (
              <text x={t * 40} y="110" text-anchor="middle">
                {t}
              </text>
            )}
          </For>
          <text x="-26" y="-76">
            1
          </text>
          <text x="-26" y="5">
            0
          </text>
          <text x="-32" y="83">
            −1
          </text>
          <g fill="none" stroke="currentColor">
            <path d={wave} stroke-width="2.8" />
            <Show when={props.applied}>
              <g stroke-dasharray="7 5" stroke-width="2" opacity=".65">
                <path d={decay} />
                <path d={decay} transform="scale(1 -1)" />
              </g>
            </Show>
          </g>
        </svg>
        <p class="text-center">
          Figure 1.{" "}
          {props.applied
            ? "Displacement and decay envelope."
            : "Displacement over time."}
        </p>
      </article>
    </div>
  );
}

function Source(props: { applied: boolean }) {
  return (
    <div class={styles.source} translate="no">
      <ol aria-label="Sample LaTeX source">
        <li>
          <b>\documentclass</b>
          {"{article}"}
        </li>
        <li>
          <b>\usepackage</b>
          {"{pgfplots}"}
        </li>
        <li>
          <b>\begin</b>
          {"{document}"}
        </li>
        <li />
        <li>
          <b>\section</b>
          {"{Free vibration}"}
        </li>
        <li>After an initial displacement,</li>
        <li>the amplitude of a</li>
        <li class={styles.edit}>
          damped oscillator decreases
          <span aria-hidden="true" />
        </li>
        <li>exponentially with time.</li>
        <li />
        <li>
          <b>\[</b>
        </li>
        <li>
          {"  x(t) = Ae^{-"}
          <b>\gamma</b>
          {" t}"}
        </li>
        <li>
          {"    "}
          <b>\cos</b>(<b>\omega</b> t)
        </li>
        <li>
          <b>\]</b>
        </li>
        <li />
        <li>
          <b>\input</b>
          {"{wave.tex}"}
        </li>
        <Show when={props.applied}>
          <li class={styles.addition}>
            <b>\input</b>
            {"{envelope.tex}"}
          </li>
        </Show>
        <li>
          <b>\end</b>
          {"{document}"}
        </li>
      </ol>
    </div>
  );
}

const panels = ["Review", "Source", "PDF"] as const;

export function EditorDemo() {
  const [panel, setPanel] = createSignal<(typeof panels)[number]>("Review");
  const [applied, setApplied] = createSignal(false);
  const [resolved, setResolved] = createSignal(false);
  const [working, setWorking] = createSignal(true);
  let timer: ReturnType<typeof setTimeout>;

  function run() {
    clearTimeout(timer);
    setApplied(false);
    setResolved(false);
    setWorking(true);
    setPanel("Review");
    timer = setTimeout(() => setWorking(false), 1600);
  }
  onSettled(() => {
    run();
    return () => clearTimeout(timer);
  });

  return (
    <section
      class={styles.demo}
      aria-label="Interactive editor demo"
      data-panel={panel()}
    >
      <div class={styles.bar}>
        <FileText aria-hidden="true" />
        <strong class="truncate font-medium">Damped Oscillations</strong>
        <span class="text-muted-foreground hidden items-center gap-1.5 sm:flex">
          <GitBranch aria-hidden="true" /> main
        </span>
        <div class="ms-auto flex items-center">
          <span class={styles.avatar} title="Maya Chen">
            MC
          </span>
          <span class={styles.avatar} title="Alex Park">
            AP
          </span>
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Replay demo"
          title="Replay demo"
          onClick={run}
        >
          <RotateCcw aria-hidden="true" />
        </Button>
      </div>
      <div class={styles.panels} role="group" aria-label="Demo view">
        <For each={panels}>
          {(name) => (
            <Button
              variant={panel() === name ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={panel() === name ? "true" : "false"}
              onClick={() => setPanel(name)}
            >
              {name}
            </Button>
          )}
        </For>
      </div>
      <div class={styles.workspace}>
        <div class={styles.review}>
          <div class={styles.heading}>
            <MessageSquare aria-hidden="true" /> Review
          </div>
          <div class={styles.thread}>
            <div class="flex items-center gap-2">
              <span class={styles.avatar}>MC</span> Maya Chen
              <span class="text-muted-foreground text-xs">Line 8</span>
            </div>
            <p>
              Could we show how quickly the amplitude falls off in Figure 1?
            </p>
            <div class="flex items-center gap-2 font-medium">
              <Sparkles aria-hidden="true" /> Texfolia Agent
            </div>
            <div role="status">
              <div class={styles.step}>
                <Check aria-hidden="true" /> Read main.tex
              </div>
              <div class={styles.step}>
                <Show
                  when={!working()}
                  fallback={<span class={styles.pulse} />}
                >
                  <Check aria-hidden="true" />
                </Show>
                {working() ? "Plotting the envelope…" : "Created envelope.tex"}
              </div>
              <p>
                {working()
                  ? "Checking the damping term in the equation…"
                  : applied()
                    ? "Figure 1 now shows both bounds as dashed lines."
                    : "I used the damping term to draw dashed lines above and below the wave."}
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                disabled={working()}
                variant={applied() ? "outline" : "default"}
                onClick={() => {
                  setApplied(!applied());
                  setResolved(false);
                  if (window.matchMedia("(width < 44rem)").matches)
                    setPanel("PDF");
                }}
              >
                {applied() ? "Undo change" : "Apply change"}
              </Button>
              <Show when={applied()}>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setResolved(!resolved())}
                >
                  {resolved() ? "Reopen" : "Resolve"}
                </Button>
              </Show>
            </div>
            <Show when={resolved()}>
              <div class={styles.step}>
                <Check aria-hidden="true" /> Comment resolved
              </div>
            </Show>
          </div>
        </div>
        <div class={styles.code}>
          <div class={styles.heading}>
            <FileText aria-hidden="true" /> main.tex
          </div>
          <Source applied={applied()} />
        </div>
        <div class={styles.output}>
          <div class={styles.heading}>
            <FileText aria-hidden="true" /> main.pdf{" "}
            <span class="ms-auto">1 / 1</span>
          </div>
          <Paper applied={applied()} />
        </div>
      </div>
    </section>
  );
}
