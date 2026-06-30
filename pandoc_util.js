const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');
const { UPLOADS_DIR } = require('./config/paths');

const UPLOAD_DIR = UPLOADS_DIR;
const MEDIA_DIR  = path.join(UPLOAD_DIR, 'media');
const EPUB_CSS   = path.join(__dirname, 'public', 'css', 'epub-pandoc.css');

if (!fs.existsSync(MEDIA_DIR)) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
}

/**
 * Convert a DOCX file to Markdown and extract media.
 * @param {string} inputPath - Absolute path to uploaded .docx
 * @returns {Promise<{ markdown: string }>}
 */
function docxToMarkdown(inputPath) {
  return new Promise((resolve, reject) => {
    const tempMd = path.join(UPLOAD_DIR, `temp-${Date.now()}.md`);
    const cmd = `pandoc "${inputPath}" -t markdown -o "${tempMd}" --extract-media="${MEDIA_DIR}"`;

    exec(cmd, (error, stdout, stderr) => {
      if (error) return reject(new Error(stderr || error.message));

      fs.readFile(tempMd, 'utf8', (err, data) => {
        try { fs.unlinkSync(tempMd); } catch (e) {}
        if (err) return reject(err);
        resolve({ markdown: data });
      });
    });
  });
}

/**
 * Convert Markdown to EPUB.
 * @param {string} markdown - Markdown content
 * @param {string} outputBasename - filename without extension
 * @returns {Promise<string>} - final EPUB filename (relative to UPLOAD_DIR)
 */
function markdownToEpub(markdown, outputBasename) {
  return new Promise((resolve, reject) => {
    const tempMd  = path.join(UPLOAD_DIR, `build-${Date.now()}.md`);
    const outEpub = path.join(UPLOAD_DIR, `${outputBasename}.epub`);

    fs.writeFile(tempMd, markdown, 'utf8', (err) => {
      if (err) return reject(err);

      const cssArg = fs.existsSync(EPUB_CSS) ? ` --css="${EPUB_CSS}"` : '';
      const cmd = `pandoc "${tempMd}" -t epub3 -o "${outEpub}"${cssArg}`;

      exec(cmd, (error, stdout, stderr) => {
        try { fs.unlinkSync(tempMd); } catch (e) {}

        if (error) return reject(new Error(stderr || error.message));
        resolve(path.basename(outEpub));
      });
    });
  });
}

module.exports = {
  docxToMarkdown,
  markdownToEpub,
};
