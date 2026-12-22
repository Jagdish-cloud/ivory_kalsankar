import JsBarcode from "jsbarcode";

/**
 * Sticker printers (and the Windows / iOS print pipelines in front of them) turn vector or fractionally scaled
 * barcodes into grey anti-aliased bars, which print very lightly. To avoid that we draw the bars ourselves as a
 * pure black 1-bit bitmap in which every barcode module is a whole number of printer dots, and print it unscaled.
 */

export const PRINTER_DPI_OPTIONS = [203, 300, 600] as const;

/** The 0/1 module pattern of a CODE128 barcode (1 = bar). Empty when the value cannot be encoded. */
export function code128Modules(value: string): string {
  try {
    const target: { encodings?: { data: string }[] } = {};
    JsBarcode(target as unknown as SVGElement, value, { format: "CODE128" });
    return (target.encodings ?? []).map((e) => e.data).join("");
  } catch {
    return "";
  }
}

export interface BarcodeBitmapOptions {
  /** Native resolution of the label printer. */
  dpi: number;
  /** Widest the barcode may be, in mm. */
  maxWidthMm: number;
  heightMm: number;
  /** Grow every bar by one printer dot (only when modules are at least 3 dots wide) for a darker print. */
  bold?: boolean;
}

export interface BarcodeBitmap {
  url: string;
  widthMm: number;
  heightMm: number;
  dotsPerModule: number;
}

const MAX_DOTS_PER_MODULE = 4;

export function renderBarcodeBitmap(value: string, options: BarcodeBitmapOptions): BarcodeBitmap | null {
  const modules = code128Modules(value);
  if (!modules || typeof document === "undefined") return null;

  const mmToDots = (mm: number) => (mm / 25.4) * options.dpi;
  const maxDots = Math.max(1, Math.floor(mmToDots(options.maxWidthMm)));
  const dotsPerModule = Math.max(1, Math.min(MAX_DOTS_PER_MODULE, Math.floor(maxDots / modules.length)));
  const widthDots = modules.length * dotsPerModule;
  const heightDots = Math.max(8, Math.round(mmToDots(options.heightMm)));
  const grow = options.bold && dotsPerModule >= 3 ? 1 : 0;

  const canvas = document.createElement("canvas");
  canvas.width = widthDots;
  canvas.height = heightDots;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, widthDots, heightDots);
  ctx.fillStyle = "#000";

  let i = 0;
  while (i < modules.length) {
    if (modules[i] !== "1") {
      i += 1;
      continue;
    }
    let j = i;
    while (j < modules.length && modules[j] === "1") j += 1;
    ctx.fillRect(i * dotsPerModule, 0, (j - i) * dotsPerModule + grow, heightDots);
    i = j;
  }

  return {
    url: canvas.toDataURL("image/png"),
    widthMm: (widthDots / options.dpi) * 25.4,
    heightMm: (heightDots / options.dpi) * 25.4,
    dotsPerModule,
  };
}
