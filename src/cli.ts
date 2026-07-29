#!/usr/bin/env node

import { program } from "commander";
import ora from "ora";
import chalk from "chalk";
import { convertImagesToPdfCore, ConvertImagesToPdfParams } from "./tools/imagesToPdf.js";

program
  .name("img2pdf")
  .description("Convert one or more images into a single PDF document.")
  .argument("<images...>", "Absolute paths to local image files (png, jpg, webp, gif, tiff), in page order.")
  .option("-o, --output <path>", "Absolute path to save the PDF. If omitted, saves as output.pdf in the first image's directory.")
  .option("-s, --size <size>", "'fit' sizes each page to match its image exactly. 'a4' centers each image on a standard A4 page.", "fit")
  .option("-m, --margin <number>", "Margin in points around the image when pageSize is 'a4'.", "24")
  .action(async (images, options) => {
    const sizeArg = options.size.toLowerCase();
    if (sizeArg !== "fit" && sizeArg !== "a4") {
      console.error(chalk.red("Error: --size must be either 'fit' or 'a4'"));
      process.exit(1);
    }

    const marginPt = parseInt(options.margin, 10);
    if (isNaN(marginPt)) {
      console.error(chalk.red("Error: --margin must be a number"));
      process.exit(1);
    }

    const params: ConvertImagesToPdfParams = {
      imagePaths: images,
      outputPath: options.output,
      pageSize: sizeArg as "fit" | "a4",
      marginPt: marginPt,
    };

    const spinner = ora("Starting conversion...").start();

    try {
      const result = await convertImagesToPdfCore(params, (current, total, message) => {
        spinner.text = chalk.cyan(`[${current}/${total}] `) + message;
      });

      if (result.success) {
        spinner.succeed(chalk.green(result.message));
      } else {
        spinner.fail(chalk.red(result.message));
        process.exit(1);
      }
    } catch (error: any) {
      spinner.fail(chalk.red("An unexpected error occurred: " + error.message));
      process.exit(1);
    }
  });

program.parse();
