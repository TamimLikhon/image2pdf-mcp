#!/usr/bin/env node
import { program } from "commander";
import ora from "ora";
import chalk from "chalk";
import { convertImagesToPdfCore } from "./tools/imagesToPdf.js";
import { convertPdfToImagesCore } from "./tools/PdfToimages.js";
import { convertImageFormatCore, type ConvertTargetFormat } from "./tools/convertFormat.js";
import { optimizeImagesCore } from "./tools/optimizeImages.js";
import { imageMetadataCore } from "./tools/imageMetadata.js";
import { transformImagesCore } from "./tools/transformImages.js";
import { editImagesCore } from "./tools/editImages.js";
import { mergeImagesCore } from "./tools/mergeImages.js";
import { removeBackgroundCore } from "./tools/removeBackground.js";
import type { TargetRasterFormat } from "./utils/outputHelper.js";

async function runWithSpinner<T extends { success: boolean; message: string }>(
  initialText: string,
  fn: (onProgress: (cur: number, total: number, msg: string) => void) => Promise<T>
) {
  const spinner = ora(initialText).start();
  try {
    const result = await fn((current, total, message) => {
      spinner.text = chalk.cyan(`[${current}/${total}] `) + message;
    });
    if (result.success) {
      spinner.succeed(chalk.green(result.message));
    } else {
      spinner.fail(chalk.red(result.message));
      process.exit(1);
    }
  } catch (error: any) {
    spinner.fail(chalk.red("Unexpected error: " + (error?.message ?? String(error))));
    process.exit(1);
  }
}

program
  .name("img2pdf")
  .version("1.1.0")
  .description("Convert images, optimize, transform, edit, remove backgrounds, and convert Image <-> PDF.");

program
  .command("to-pdf", { isDefault: true })
  .description("Convert images to PDF (default command).")
  .argument("<images...>", "Paths to local image files in page order.")
  .option("-o, --output <path>", "Output PDF path (or directory in separate mode).")
  .option("-s, --size <size>", "Page size: fit | a4 | letter | custom.", "fit")
  .option("--orientation <orient>", "Orientation: portrait | landscape | auto.", "portrait")
  .option("-m, --margin <number>", "Margin in points for non-fit pages.", "24")
  .option("--merge <mode>", "Merge mode: single | separate.", "single")
  .option("-q, --quality <number>", "Optional JPEG pre-compression quality (1-100).")
  .action(async (images: string[], options) => {
    const sizeArg = String(options.size).toLowerCase();
    if (!["fit", "a4", "letter", "custom"].includes(sizeArg)) {
      console.error(chalk.red("Error: --size must be fit, a4, letter, or custom"));
      process.exit(1);
    }
    const marginPt = parseInt(options.margin, 10);
    if (Number.isNaN(marginPt)) {
      console.error(chalk.red("Error: --margin must be a number"));
      process.exit(1);
    }
    await runWithSpinner("Converting images to PDF...", (onProgress) =>
      convertImagesToPdfCore(
        {
          imagePaths: images,
          outputPath: options.output,
          pageSize: sizeArg as "fit" | "a4" | "letter" | "custom",
          orientation: options.orientation as "portrait" | "landscape" | "auto",
          marginPt,
          mergeMode: options.merge as "single" | "separate",
          imageQuality: options.quality ? parseInt(options.quality, 10) : undefined,
        },
        onProgress
      )
    );
  });

program
  .command("from-pdf")
  .description("Render PDF pages to images or extract embedded images.")
  .argument("<pdfPath>", "Path to PDF file.")
  .argument("<outputDir>", "Output directory.")
  .option("--mode <mode>", "render_pages | extract_embedded", "render_pages")
  .option("-f, --format <fmt>", "jpeg | png | webp", "jpeg")
  .option("--dpi <number>", "Target DPI (overrides --scale).")
  .option("--scale <number>", "Render scale factor.", "2")
  .option("-q, --quality <number>", "Quality (1-100).", "90")
  .action(async (pdfPath: string, outputDir: string, options) => {
    await runWithSpinner("Processing PDF...", (onProgress) =>
      convertPdfToImagesCore(
        {
          pdfPath,
          outputDir,
          mode: options.mode,
          format: options.format,
          dpi: options.dpi ? Number(options.dpi) : undefined,
          scale: Number(options.scale),
          quality: parseInt(options.quality, 10),
        },
        onProgress
      )
    );
  });

program
  .command("convert")
  .description("Convert images between formats (jpg, png, webp, avif, tiff, gif, bmp, ico, base64, data_uri).")
  .argument("<images...>", "Input image paths.")
  .requiredOption("-f, --format <fmt>", "Target format.")
  .option("-o, --output <path>", "Output file path or directory.")
  .option("-q, --quality <number>", "Quality (1-100).", "90")
  .option("--lossless", "Enable lossless encoding where supported.", false)
  .option("--bg <color>", "Background color when flattening transparency.", "#ffffff")
  .action(async (images: string[], options) => {
    await runWithSpinner(`Converting to ${options.format}...`, (onProgress) =>
      convertImageFormatCore(
        {
          imagePaths: images,
          targetFormat: options.format as ConvertTargetFormat,
          outputPath: options.output,
          quality: parseInt(options.quality, 10),
          lossless: Boolean(options.lossless),
          background: options.bg,
        },
        onProgress
      )
    );
  });

program
  .command("optimize")
  .description("Compress and optimize images in bulk.")
  .argument("<images...>", "Input image paths.")
  .option("-o, --output <path>", "Output file path or directory.")
  .option("-q, --quality <number>", "Quality (1-100).", "80")
  .option("-f, --format <fmt>", "preserve | jpeg | png | webp | avif", "preserve")
  .option("--keep-metadata", "Keep EXIF/XMP metadata instead of stripping.", false)
  .action(async (images: string[], options) => {
    await runWithSpinner("Optimizing images...", (onProgress) =>
      optimizeImagesCore(
        {
          imagePaths: images,
          outputPath: options.output,
          quality: parseInt(options.quality, 10),
          targetFormat: options.format,
          stripMetadata: !options.keepMetadata,
        },
        onProgress
      )
    );
  });

program
  .command("metadata")
  .description("Inspect image metadata or strip EXIF/GPS/XMP privacy metadata.")
  .argument("<images...>", "Input image paths.")
  .option("--strip", "Strip privacy metadata and save clean copies.", false)
  .option("-o, --output <path>", "Output path or directory when --strip is used.")
  .action(async (images: string[], options) => {
    await runWithSpinner(
      options.strip ? "Stripping metadata..." : "Inspecting metadata...",
      (onProgress) =>
        imageMetadataCore(
          {
            imagePaths: images,
            action: options.strip ? "strip" : "inspect",
            outputPath: options.output,
          },
          onProgress
        )
    );
  });

program
  .command("transform")
  .description("Crop, resize, rotate, flip, or pad images.")
  .argument("<images...>", "Input image paths.")
  .option("-o, --output <path>", "Output file path or directory.")
  .option("--resize <WxH>", "Target dimensions like 800x600.")
  .option("--scale <percent>", "Scale percentage (e.g. 50).")
  .option("--crop <ratio>", "Aspect ratio crop like 1:1 or 16:9.")
  .option("--rotate <deg>", "Clockwise rotation angle in degrees.")
  .option("--flip", "Flip vertically.", false)
  .option("--flop", "Flip horizontally.", false)
  .option("--pad-ratio <ratio>", "Pad to aspect ratio like 1:1 or 9:16.")
  .option("--pad-mode <mode>", "solid | blur", "solid")
  .action(async (images: string[], options) => {
    let width: number | undefined;
    let height: number | undefined;
    if (options.resize) {
      const parts = String(options.resize).toLowerCase().split("x").map(Number);
      width = parts[0] || undefined;
      height = parts[1] || undefined;
    }
    await runWithSpinner("Transforming images...", (onProgress) =>
      transformImagesCore(
        {
          imagePaths: images,
          outputPath: options.output,
          width,
          height,
          scalePercent: options.scale ? Number(options.scale) : undefined,
          cropAspectRatio: options.crop,
          rotate: options.rotate ? Number(options.rotate) : undefined,
          flipVertical: Boolean(options.flip),
          flipHorizontal: Boolean(options.flop),
          padToAspectRatio: options.padRatio,
          padMode: options.padMode,
        },
        onProgress
      )
    );
  });

program
  .command("edit")
  .description("Apply watermarks and color/tone filters to images.")
  .argument("<images...>", "Input image paths.")
  .option("-o, --output <path>", "Output file path or directory.")
  .option("--watermark <text>", "Text watermark.")
  .option("--watermark-image <path>", "Image/logo watermark path.")
  .option("--grayscale", "Convert to grayscale.", false)
  .option("--sepia", "Apply sepia tone.", false)
  .option("--blur <sigma>", "Gaussian blur sigma.")
  .action(async (images: string[], options) => {
    await runWithSpinner("Editing images...", (onProgress) =>
      editImagesCore(
        {
          imagePaths: images,
          outputPath: options.output,
          watermarkText: options.watermark,
          watermarkImagePath: options.watermarkImage,
          grayscale: Boolean(options.grayscale),
          sepia: Boolean(options.sepia),
          blurSigma: options.blur ? Number(options.blur) : undefined,
        },
        onProgress
      )
    );
  });

program
  .command("merge")
  .description("Stitch multiple images horizontally, vertically, or into a grid.")
  .argument("<images...>", "Input image paths (at least 2).")
  .option("-o, --output <path>", "Output merged image file path.")
  .option("-l, --layout <layout>", "horizontal | vertical | grid", "horizontal")
  .option("-c, --columns <n>", "Columns for grid layout.")
  .option("-g, --gap <px>", "Gap between images in px.", "0")
  .option("-p, --padding <px>", "Outer canvas padding in px.", "0")
  .option("-f, --format <fmt>", "Target output format.")
  .action(async (images: string[], options) => {
    await runWithSpinner("Merging images...", (onProgress) =>
      mergeImagesCore(
        {
          imagePaths: images,
          outputPath: options.output,
          layout: options.layout,
          columns: options.columns ? parseInt(options.columns, 10) : undefined,
          gap: parseInt(options.gap, 10),
          padding: parseInt(options.padding, 10),
          outputFormat: options.format as TargetRasterFormat | undefined,
        },
        onProgress
      )
    );
  });

program
  .command("rembg")
  .description("Remove image background locally using ONNX segmentation.")
  .argument("<images...>", "Input image paths.")
  .option("-o, --output <path>", "Output file path or directory.")
  .option("-f, --format <fmt>", "png | webp | jpeg", "png")
  .option("--bg <color>", "Optional solid replacement background color.")
  .action(async (images: string[], options) => {
    await runWithSpinner("Removing background...", (onProgress) =>
      removeBackgroundCore(
        {
          imagePaths: images,
          outputPath: options.output,
          outputFormat: options.format,
          backgroundColor: options.bg,
        },
        onProgress
      )
    );
  });

program.parse();
