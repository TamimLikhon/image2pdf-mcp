# img2pdf

> Built by [Tamim](https://tamimlikhon.me) · [@tamimbuilds](https://x.com/tamimbuilds)

A local MCP (Model Context Protocol) server and CLI for comprehensive image conversions, optimization, editing, background removal, and PDF ↔ Image workflows. Supports **any AI agent** via two transport modes:

- **Streamable HTTP** — for Cursor, Claude Code, and any HTTP-capable MCP client
- **stdio** — for Claude Desktop, VS Code MCP, Cline, Roo Code, Windsurf, Continue, and any stdio-spawning agent

---

## What's Inside (10 MCP Tools)

| Tool | Description |
| --- | --- |
| `convert_images_to_pdf` | Convert local files, URLs, or base64 images (PNG, JPG, WebP, AVIF, GIF, TIFF, SVG, HEIC, BMP, ICO) into single or separate PDFs (`fit`, `a4`, `letter`, `custom`; `portrait`/`landscape`/`auto`; optional compression) |
| `convert_pdf_to_images` | Render PDF pages (`jpeg`, `png`, `webp` at custom DPI/scale) or extract unique raw embedded raster images from inside a PDF |
| `convert_image_format` | Bulk convert between `jpeg`, `png`, `webp`, `avif`, `tiff`, `gif`, `bmp`, multi-size `.ico`, `base64`, and `data_uri` (with SVG rasterization & HEIC decoding) |
| `optimize_images` | Bulk compress images (`mozjpeg`, progressive JPEG, PNG palette quantization, WebP/AVIF) with optional metadata stripping and byte/`%` savings report |
| `image_metadata` | Inspect image dimensions, format, color space, DPI, alpha, and EXIF/ICC/XMP flags, or strip privacy metadata |
| `transform_images` | Bulk EXIF auto-orient, crop (pixel box, aspect ratio, or smart `attention` crop), resize, rotate, flip/flop, and solid/blurred aspect-ratio padding |
| `edit_images` | Text & logo watermarking (9-point gravity or tiled), privacy region redaction (`blur`, `pixelate`, `fill`), and color/tone filters (`grayscale`, `sepia`, `brightness`, `contrast`, `saturation`, `hue`, `tint`, `sharpen`, `blur`) |
| `merge_images` | Stitch 2+ images horizontally, vertically, or into a configurable grid collage |
| `remove_background` | Local offline background removal using `@huggingface/transformers` (`briaai/RMBG-1.4`) outputting transparent PNG/WebP or solid background replacement *(downloads & caches model weights on first run)* |
| `get_server_time` | Sanity-check tool to confirm the connection is working |

---

## File Structure

```text
image2pdf-mcp/
├── src/
│   ├── server.ts                  # Fastify HTTP transport (Streamable HTTP)
│   ├── stdio-server.ts            # stdio transport
│   ├── mcp.ts                     # createMcpServer() factory
│   ├── cli.ts                     # Multi-command CLI (`img2pdf`)
│   ├── types/
│   │   └── heic-decode.d.ts
│   ├── utils/
│   │   ├── bmpCodec.ts            # Pure-TS 24/32-bit BMP encoder & decoder
│   │   ├── icoCodec.ts            # Pure-TS multi-size ICO encoder & decoder
│   │   ├── imageLoader.ts         # Unified path/URL/base64 + HEIC/BMP/ICO/SVG loader
│   │   ├── outputHelper.ts        # Format encoders, color parsing, output path resolution
│   │   ├── imagetopdfSchema.ts
│   │   ├── pdftoimageSchema.ts
│   │   └── schemas/               # Zod schemas for all image tools
│   └── tools/
│       ├── index.ts               # registerTools() - wires all 10 tools
│       ├── time.ts
│       ├── imagesToPdf.ts
│       ├── PdfToimages.ts
│       ├── convertFormat.ts
│       ├── optimizeImages.ts
│       ├── imageMetadata.ts
│       ├── transformImages.ts
│       ├── editImages.ts
│       ├── mergeImages.ts
│       └── removeBackground.ts
├── package.json
├── tsconfig.json
├── plan.md
└── README.md
```

---

## 1. Install & Build

```bash
npm install
npm run build
```

Configure `.env` for HTTP mode:

```env
MCP_HOST=127.0.0.1
MCP_PORT=8787
MCP_TOKEN=your_optional_bearer_token
```

Leave `MCP_TOKEN` blank if you don't want bearer auth on local HTTP calls.

---

## 2. Run & Test the Server

### HTTP Mode

```bash
npm run dev      # tsx watch, auto-reloads on save
# or built:
npm start
```

Sanity check with `curl`:

```bash
curl -i -X POST http://127.0.0.1:8787/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
```

### Test with MCP Inspector

```bash
npx @modelcontextprotocol/inspector node dist/stdio-server.js
# or for HTTP mode, point Inspector at http://127.0.0.1:8787/mcp
```

---

## 3. Connect Any AI Agent

### HTTP Agents (server must already be running)

#### Cursor (`.cursor/mcp.json` or `~/.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "img2pdf": {
      "url": "http://127.0.0.1:8787/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN_HERE" }
    }
  }
}
```

Omit `headers` if `MCP_TOKEN` is blank.

#### Claude Code

```bash
claude mcp add --transport http img2pdf http://127.0.0.1:8787/mcp \
  --header "Authorization: Bearer YOUR_TOKEN_HERE"
```

### stdio Agents (auto-spawned, no manual server start needed)

#### Claude Desktop (`claude_desktop_config.json`), Cline, Roo Code, Windsurf

```json
{
  "mcpServers": {
    "img2pdf": {
      "command": "node",
      "args": ["dist/stdio-server.js"],
      "cwd": "/absolute/path/to/image2pdf-mcp"
    }
  }
}
```

#### VS Code / GitHub Copilot (`.vscode/mcp.json`)

```json
{
  "servers": {
    "img2pdf": {
      "command": "node",
      "args": ["dist/stdio-server.js"],
      "cwd": "${workspaceFolder}"
    }
  }
}
```

#### Continue (`.continue/config.yaml`)

```yaml
mcpServers:
  - name: img2pdf
    command: node
    args:
      - dist/stdio-server.js
    cwd: /absolute/path/to/image2pdf-mcp
```

---

## 4. CLI Usage

`to-pdf` is the default command, so passing image paths directly works out of the box:

```bash
node dist/cli.js photo1.png photo2.jpg -o output.pdf
node dist/cli.js to-pdf photo1.heic photo2.webp -s a4 --orientation auto -o out.pdf
node dist/cli.js from-pdf document.pdf ./out_dir --mode extract_embedded -f png
node dist/cli.js convert logo.svg -f ico -o favicon.ico
node dist/cli.js convert photo.heic -f webp -q 85
node dist/cli.js optimize photo1.jpg photo2.png -q 75
node dist/cli.js metadata photo.jpg --strip
node dist/cli.js transform photo.jpg --crop 1:1 --resize 1080x1080
node dist/cli.js edit photo.jpg --watermark "© Tamim" --sepia
node dist/cli.js merge img1.png img2.png img3.png --layout grid --columns 2 --gap 12 -o collage.png
node dist/cli.js rembg portrait.jpg -f png -o cutout.png
```

---

## 5. Tool Examples

### `convert_images_to_pdf`
```json
{
  "imagePaths": ["/path/to/photo1.jpg", "/path/to/photo2.heic"],
  "pageSize": "a4",
  "orientation": "auto",
  "mergeMode": "single",
  "outputPath": "/path/to/output.pdf"
}
```

### `convert_pdf_to_images`
```json
{
  "pdfPath": "/path/to/document.pdf",
  "outputDir": "/path/to/downloads",
  "mode": "render_pages",
  "format": "webp",
  "dpi": 150
}
```
Use `"mode": "extract_embedded"` to extract raw raster images embedded inside the PDF instead of rasterizing full pages.

### `convert_image_format`
```json
{
  "imagePaths": ["/path/to/photo.heic", "/path/to/logo.svg"],
  "targetFormat": "webp",
  "quality": 85,
  "outputDir": "/path/to/out"
}
```

### `optimize_images`
```json
{
  "imagePaths": ["/path/to/hero.png"],
  "quality": 80,
  "stripMetadata": true,
  "maxWidth": 1920
}
```

### `image_metadata`
```json
{
  "imagePaths": ["/path/to/photo.jpg"],
  "action": "inspect"
}
```
Use `"action": "strip"` to remove EXIF/GPS/XMP/IPTC metadata while preserving the ICC color profile.

### `transform_images`
```json
{
  "imagePaths": ["/path/to/photo.jpg"],
  "cropAspectRatio": "1:1",
  "cropStrategy": "attention",
  "width": 1080,
  "height": 1080,
  "padToAspectRatio": "9:16",
  "padMode": "blur"
}
```

### `edit_images`
```json
{
  "imagePaths": ["/path/to/screenshot.png"],
  "redactRegions": [{ "left": 50, "top": 100, "width": 220, "height": 40, "mode": "pixelate", "strength": 12 }],
  "watermarkText": "CONFIDENTIAL",
  "watermarkPosition": "southeast",
  "watermarkOpacity": 0.4
}
```

### `merge_images`
```json
{
  "imagePaths": ["/path/a.png", "/path/b.png", "/path/c.png", "/path/d.png"],
  "layout": "grid",
  "columns": 2,
  "gap": 16,
  "padding": 24,
  "background": "#ffffff",
  "outputPath": "/path/collage.png"
}
```

### `remove_background`
```json
{
  "imagePaths": ["/path/to/product.jpg"],
  "outputFormat": "png",
  "outputPath": "/path/to/product_cutout.png"
}
```

---

## Adding a New Tool

1. Add its Zod schema in `src/utils/schemas/yourToolSchema.ts` (use a plain `z.object({ ... })` at the root for MCP JSON Schema compatibility).
2. Create `src/tools/yourTool.ts` exporting `registerYourTool(server)`.
3. Register it in `src/tools/index.ts`.

## Security & Client Notes

- The HTTP server binds locally when `MCP_HOST=127.0.0.1` and applies DNS rebinding protection via `@modelcontextprotocol/fastify`.
- Set `MCP_TOKEN` to require `Authorization: Bearer <token>` for HTTP calls.
- `stdio` transport is authenticated by process spawn — no token needed.
- Total registered tools are kept at **10** (within the 6–10 range recommended for multi-server clients like Cursor).
