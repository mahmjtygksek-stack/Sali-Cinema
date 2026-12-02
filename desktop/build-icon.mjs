import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pngToIco from "png-to-ico";
import sharp from "sharp";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.join(projectRoot, "public", "sali-cinema-icon.svg");
const outputDirectory = path.join(projectRoot, "build");
const iconPath = path.join(outputDirectory, "icon.ico");
const previewPath = path.join(outputDirectory, "icon.png");

await fs.mkdir(outputDirectory, { recursive: true });

const iconSizes = [256, 128, 64, 48, 32, 16];
const iconFrames = await Promise.all(
  iconSizes.map((size) =>
    sharp(sourcePath)
      .resize(size, size)
      .png()
      .toBuffer()
  )
);

await Promise.all([
  fs.writeFile(iconPath, await pngToIco(iconFrames)),
  sharp(sourcePath).resize(512, 512).png().toFile(previewPath)
]);

console.log(`Desktop icon ready: ${iconPath}`);
