// Serves ui-dist/ on http://localhost:5190 to work on the page in a browser.
// Outside Tauri the page uses a mock backend (fake install, no desktop capture).
const http = require("http");
const fs = require("fs");
const path = require("path");

const dir = path.join(__dirname, "..", "ui-dist");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".mp3": "audio/mpeg", ".woff2": "font/woff2", ".txt": "text/plain" };
const port = Number(process.env.PORT) || 5190;
http
  .createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "") || "index.html";
    const file = path.join(dir, rel);
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, () => console.log(`Freewrite Setup preview: http://localhost:${port}`));
