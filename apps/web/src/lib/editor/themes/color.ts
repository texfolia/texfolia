export type Hex = `#${string}` & { readonly brand: "Hex" };

const hexPattern = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/;

export function isHex(value: unknown): value is Hex {
  return typeof value === "string" && hexPattern.test(value);
}

export function hex(value: string): Hex {
  const lower = value.toLowerCase();
  if (!isHex(lower))
    throw new Error(`Not a #rrggbb or #rrggbbaa color: ${value}`);
  return lower;
}

type Rgba = [red: number, green: number, blue: number, alpha: number];

function channels(color: Hex): Rgba {
  const at = (index: number) =>
    Number.parseInt(color.slice(index, index + 2), 16);
  return [at(1), at(3), at(5), color.length === 9 ? at(7) / 255 : 1];
}

function format([red, green, blue]: Rgba): Hex {
  const byte = (value: number) =>
    Math.round(Math.min(255, Math.max(0, value)))
      .toString(16)
      .padStart(2, "0");
  return `#${byte(red)}${byte(green)}${byte(blue)}` as Hex;
}

/** `amount` of `color` over `base`, as an opaque color. */
export function mix(color: Hex, base: Hex, amount: number): Hex {
  const top = channels(color);
  const bottom = channels(base);
  const weight = amount * top[3];
  return format(
    [0, 1, 2, 3].map(
      (index) => top[index]! * weight + bottom[index]! * (1 - weight),
    ) as Rgba,
  );
}

export function withAlpha(color: Hex, alpha: number): Hex {
  const byte = Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0");
  return `${color.slice(0, 7)}${byte}` as Hex;
}

function luminance(color: Hex) {
  const [red, green, blue] = channels(color).map((value) => {
    const unit = value / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

/** WCAG contrast ratio of `color` drawn over `base`. */
export function contrast(color: Hex, base: Hex) {
  const opaqueBase = mix(base, "#ffffff" as Hex, 1);
  const [low, high] = [
    luminance(mix(color, opaqueBase, 1)),
    luminance(opaqueBase),
  ].sort((a, b) => a - b);
  return (high! + 0.05) / (low! + 0.05);
}

/** Black or white, whichever reads better on `base`. */
export function extreme(base: Hex): Hex {
  const black = "#000000" as Hex;
  const white = "#ffffff" as Hex;
  return contrast(black, base) > contrast(white, base) ? black : white;
}

/**
 * `color` moved toward `target` in small steps until it reaches `minimum`
 * contrast over `base`, or `target` itself when no step does.
 */
export function readable(
  color: Hex,
  base: Hex,
  minimum: number,
  target: Hex,
): Hex {
  for (let amount = 1; amount >= 0; amount -= 0.05) {
    const candidate = mix(color, target, amount);
    if (contrast(candidate, base) >= minimum) return candidate;
  }
  return target;
}
