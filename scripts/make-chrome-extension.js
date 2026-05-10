#!/usr/bin/env node
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const sourceDir = path.join(root, "extension");
const distDir = path.join(root, "dist");
const chromeDir = path.join(distDir, "chrome-extension");
const zipPath = path.join(distDir, "threadsaver-chrome.zip");

main();

function main() {
  fs.rmSync(chromeDir, { recursive: true, force: true });
  fs.mkdirSync(chromeDir, { recursive: true });
  copyDirectory(sourceDir, chromeDir);

  const manifestPath = path.join(chromeDir, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const pngIcons = generatePngIcons();

  if (pngIcons) {
    manifest.icons = pngIcons;
    manifest.action.default_icon = pngIcons;
  }

  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  fs.rmSync(zipPath, { force: true });

  const zipResult = childProcess.spawnSync("zip", ["-rq", path.basename(zipPath), "chrome-extension"], {
    cwd: distDir,
    encoding: "utf8"
  });

  if (zipResult.status !== 0) {
    throw new Error((zipResult.stderr || zipResult.stdout || "zip failed").trim());
  }

  console.log(`Chrome extension folder: ${path.relative(process.cwd(), chromeDir)}`);
  console.log(`Chrome extension ZIP: ${path.relative(process.cwd(), zipPath)}`);
}

function copyDirectory(from, to) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name === ".DS_Store") {
      continue;
    }

    const sourcePath = path.join(from, entry.name);
    const targetPath = path.join(to, entry.name);

    if (entry.isDirectory()) {
      fs.mkdirSync(targetPath, { recursive: true });
      copyDirectory(sourcePath, targetPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(sourcePath, targetPath);
    }
  }
}

function generatePngIcons() {
  const sourceIcon = path.join(sourceDir, "icons", "icon.svg");
  const targetIconDir = path.join(chromeDir, "icons");
  const sizes = [16, 32, 48, 128];
  const icons = {};

  for (const size of sizes) {
    const output = path.join(targetIconDir, `icon-${size}.png`);
    const result = childProcess.spawnSync("sips", [
      "-z",
      String(size),
      String(size),
      "-s",
      "format",
      "png",
      sourceIcon,
      "--out",
      output
    ], {
      encoding: "utf8"
    });

    if (result.status !== 0) {
      console.warn(`Could not generate PNG icons with sips; keeping SVG icons in the Chrome manifest.`);
      return null;
    }

    icons[String(size)] = `icons/icon-${size}.png`;
  }

  return icons;
}
