// Generate all platform icon artifacts from the two committed source files
// (icons/app.png, icons/tray.svg). Run with `npm run gen:icons` whenever a
// source changes — the outputs are committed, so packaging and dev work without
// re-running this. Cross-platform: no iconutil/sips dependency.
//
// Outputs:
//   build/icon.icns                  macOS app icon (electron-builder mac.icon)
//   build/icon.ico                   Windows app icon (kept for future use)
//   resources/icon.png               runtime dock / window icon (512px)
//   resources/trayTemplate.png       macOS menu-bar template icon (22px)
//   resources/trayTemplate@2x.png    its @2x sibling (44px)

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { IconIcns, IconIco } from "@shockpkg/icon-encoder";
import sharp from "sharp";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP = resolve(root, "icons/app.png");
const TRAY = resolve(root, "icons/tray.svg");

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

// Rasterize a source (PNG or SVG) to a square PNG buffer of the given size,
// padding with transparency rather than cropping.
const png = (src, size) =>
  sharp(src, { density: 384 })
    .resize(size, size, { fit: "contain", background: TRANSPARENT })
    .png()
    .toBuffer();

// macOS app icons follow Apple's icon grid: the artwork fills ~80% of the canvas
// with a transparent margin, otherwise the Dock renders it larger than other
// apps. The source icons/app.png is full-bleed (iOS-style), so inset it here for
// the macOS-facing outputs (.icns + the dock icon.png). Windows/.ico keeps the
// full-bleed art.
const MAC_CONTENT_RATIO = 0.82;
const pngMacApp = (size) => insetOnCanvas(png(APP, Math.round(size * MAC_CONTENT_RATIO)), size);

// Center an (already-sized) PNG buffer on a transparent square canvas.
const insetOnCanvas = async (artPromise, size) =>
  sharp({
    create: { width: size, height: size, channels: 4, background: TRANSPARENT },
  })
    .composite([{ input: await artPromise, gravity: "centre" }])
    .png()
    .toBuffer();

// PNG-based ICNS entries: OSType → pixel size.
const ICNS_MAP = [
  ["ic07", 128],
  ["ic08", 256],
  ["ic09", 512],
  ["ic10", 1024],
  ["ic11", 32],
  ["ic12", 64],
  ["ic13", 256],
  ["ic14", 512],
];
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

async function main() {
  await mkdir(resolve(root, "build"), { recursive: true });
  await mkdir(resolve(root, "resources"), { recursive: true });

  // build/icon.icns (TOC included, as modern icons do)
  const icns = new IconIcns();
  icns.toc = true;
  for (const [osType, size] of ICNS_MAP) {
    await icns.addFromPng(await pngMacApp(size), [osType]);
  }
  await writeFile(resolve(root, "build/icon.icns"), icns.encode());

  // build/icon.ico (png=null lets the encoder pick PNG/BMP per size)
  const ico = new IconIco();
  for (const size of ICO_SIZES) {
    await ico.addFromPng(await png(APP, size));
  }
  await writeFile(resolve(root, "build/icon.ico"), ico.encode());

  // resources/icon.png (runtime dock / window; macOS-inset to match the Dock)
  await writeFile(resolve(root, "resources/icon.png"), await pngMacApp(512));

  // resources/tray*.png (macOS template image — name decides @2x selection).
  // Sized to the menu-bar height (~22pt), so @2x is 44px.
  await writeFile(resolve(root, "resources/trayTemplate.png"), await png(TRAY, 22));
  await writeFile(
    resolve(root, "resources/trayTemplate@2x.png"),
    await png(TRAY, 44),
  );

  console.log(
    "Generated: build/icon.icns, build/icon.ico, resources/icon.png, resources/trayTemplate.png, resources/trayTemplate@2x.png",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
