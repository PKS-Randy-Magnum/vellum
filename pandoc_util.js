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
 * Remove Word-exported title/byline/quote preamble and a leading Contents/TOC
 * section so Pandoc's --toc + cover are not duplicated in the EPUB spine.
 * @param {string} markdown
 * @returns {string}
 */
function stripDocxFrontMatter(markdown) {
  if (!markdown || typeof markdown !== 'string') return markdown || '';

  let md = markdown.replace(/^\uFEFF/, '');

  // Remove any # Contents / TOC-Heading section (heading through next H1).
  md = md.replace(/^#\s+Contents\b[^\n]*\n[\s\S]*?(?=^#\s+)/gim, '');

  // Drop unheaded preamble before the first real H1 chapter heading.
  const h1Match = md.match(/^#\s+/m);
  if (h1Match && h1Match.index > 0) {
    const firstH1Line = md.slice(h1Match.index).split('\n', 1)[0];
    if (!/^#\s+Contents\b/i.test(firstH1Line)) {
      md = md.slice(h1Match.index);
    }
  }

  return md.replace(/^\s+/, '');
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
 * Convert Markdown to EPUB with chapter splits and table of contents.
 * @param {string} markdown - Markdown content (use # / ## for chapter headings from DOCX Heading 1/2)
 * @param {string} outputBasename - filename without extension
 * @param {{ title?: string, coverPath?: string }} [options]
 * @returns {Promise<string>} - final EPUB filename (relative to UPLOAD_DIR)
 */
function markdownToEpub(markdown, outputBasename, options = {}) {
  return new Promise((resolve, reject) => {
    const tempMd  = path.join(UPLOAD_DIR, `build-${Date.now()}.md`);
    const outEpub = path.join(UPLOAD_DIR, `${outputBasename}.epub`);
    const hasTitle = Boolean(options.title);
    const hasCover = options.coverPath && fs.existsSync(options.coverPath);
    const metaFile = (hasTitle || hasCover)
      ? path.join(UPLOAD_DIR, `meta-${Date.now()}.yaml`)
      : null;

    fs.writeFile(tempMd, markdown, 'utf8', (err) => {
      if (err) return reject(err);

      function runPandoc() {
        const parts = [
          `pandoc "${tempMd}" -t epub3 -o "${outEpub}"`,
        ];
        if (fs.existsSync(EPUB_CSS)) parts.push(`--css="${EPUB_CSS}"`);
        if (metaFile) parts.push(`--metadata-file="${metaFile}"`);
        if (hasCover) parts.push(`--epub-cover-image="${options.coverPath}"`);
        parts.push('--split-level=1', '--toc', '--toc-depth=2');
        const cmd = parts.join(' ');

        exec(cmd, (error, stdout, stderr) => {
          try { fs.unlinkSync(tempMd); } catch (e) {}
          if (metaFile) {
            try { fs.unlinkSync(metaFile); } catch (e) {}
          }

          if (error) return reject(new Error(stderr || error.message));
          resolve(path.basename(outEpub));
        });
      }

      if (metaFile) {
        const metaLines = [];
        if (hasTitle) metaLines.push(`title: ${JSON.stringify(options.title)}`);
        if (hasCover) metaLines.push('titlepage: false');
        const yaml = metaLines.join('\n') + '\n';
        fs.writeFile(metaFile, yaml, 'utf8', (metaErr) => {
          if (metaErr) return reject(metaErr);
          runPandoc();
        });
      } else {
        runPandoc();
      }
    });
  });
}

module.exports = {
  docxToMarkdown,
  markdownToEpub,
  stripDocxFrontMatter,
};
