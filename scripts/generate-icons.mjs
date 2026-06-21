// Generate all platform icon artifacts from the two committed source files
// (icons/app.png, icons/tray.svg). Run with `npm run gen:icons` whenever a
// source changes — the outputs are committed, so packaging and dev work without
// re-running this. Cross-platform: no iconutil/sips dependency.
//
// The macOS app icon is the hand-authored Icon Composer bundle icons/app.icon
// (Liquid Glass); electron-builder runs actool on it and generates the fallback
// .icns itself, so this script does not produce an .icns.
//
// Outputs:
//   build/icon.ico                   Windows app icon (kept for future use)
//   resources/icon.png               runtime dock / window icon (512px)
//   resources/trayTemplate.png       macOS menu-bar template icon (22px)
//   resources/trayTemplate@2x.png    its @2x sibling (44px)
//   client/assets/app-icon.png       in-app titlebar icon (64px, bundled by Vite)

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { IconIco } from "@shockpkg/icon-encoder";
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
// the dev dock icon.png (the packaged app uses icons/app.icon). Windows/.ico
// keeps the full-bleed art.
const MAC_CONTENT_RATIO = 0.82;
const pngMacApp = (size) =>
  insetOnCanvas(png(APP, Math.round(size * MAC_CONTENT_RATIO)), size);

// Center an (already-sized) PNG buffer on a transparent square canvas.
const insetOnCanvas = async (artPromise, size) =>
  sharp({
    create: { width: size, height: size, channels: 4, background: TRANSPARENT },
  })
    .composite([{ input: await artPromise, gravity: "centre" }])
    .png()
    .toBuffer();

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

async function main() {
  await mkdir(resolve(root, "build"), { recursive: true });
  await mkdir(resolve(root, "resources"), { recursive: true });
  await mkdir(resolve(root, "client/assets"), { recursive: true });

  // build/icon.ico (png=null lets the encoder pick PNG/BMP per size)
  const ico = new IconIco();
  for (const size of ICO_SIZES) {
    await ico.addFromPng(await png(APP, size));
  }
  await writeFile(resolve(root, "build/icon.ico"), ico.encode());

  // resources/icon.png (runtime dock / window; macOS-inset to match the Dock)
  await writeFile(resolve(root, "resources/icon.png"), await pngMacApp(512));

  // client/assets/app-icon.png (in-app titlebar icon — full-bleed art, rounded
  // by CSS in TitleBar; bundled through the renderer's Vite root at client/).
  await writeFile(
    resolve(root, "client/assets/app-icon.png"),
    await png(APP, 64),
  );

  // resources/tray*.png (macOS template image — name decides @2x selection).
  // Sized to the menu-bar height (~22pt), so @2x is 44px.
  await writeFile(
    resolve(root, "resources/trayTemplate.png"),
    await png(TRAY, 22),
  );
  await writeFile(
    resolve(root, "resources/trayTemplate@2x.png"),
    await png(TRAY, 44),
  );

  console.log(
    "Generated: build/icon.ico, resources/icon.png, client/assets/app-icon.png, resources/trayTemplate.png, resources/trayTemplate@2x.png",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
