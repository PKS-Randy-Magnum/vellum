'use strict';

const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const sanitizeHtml = require('sanitize-html');

const cache = new Map();

const MIME = {
    '.css': 'text/css',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2'
};

function attr(tag, name) {
    const re = new RegExp(name + '\\s*=\\s*"([^"]*)"', 'i');
    const m = re.exec(tag);
    return m ? m[1] : null;
}

function zipPath(baseDir, rel) {
    const clean = String(rel).split('#')[0].split('?')[0];
    if (!clean || /^(https?:|data:|blob:)/i.test(clean)) return null;
    const decoded = decodeURIComponent(clean);
    const joined = path.posix.normalize(path.posix.join(baseDir, decoded));
    if (joined.startsWith('..')) return null;
    return joined;
}

async function dataUri(zip, zipFilePath) {
    const file = zip.file(zipFilePath);
    if (!file || file.dir) return null;
    const ext = path.posix.extname(zipFilePath).toLowerCase();
    const mime = MIME[ext];
    if (!mime) return null;
    const buf = await file.async('nodebuffer');
    if (buf.length > 1_500_000) return null;
    return `data:${mime};base64,${buf.toString('base64')}`;
}

async function inlineCss(css, zip, cssDir) {
    const urls = [];
    const re = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
    let m;
    while ((m = re.exec(css))) urls.push(m[2]);
    let out = css;
    for (const raw of urls) {
        const resolved = zipPath(cssDir, raw);
        if (!resolved) continue;
        const uri = await dataUri(zip, resolved);
        if (!uri) continue;
        out = out.split(raw).join(uri);
    }
    return out;
}

async function firstContentDocument(zip) {
    const containerFile = zip.file('META-INF/container.xml');
    if (!containerFile) throw new Error('EPUB container missing');
    const container = await containerFile.async('string');
    const opfMatch = container.match(/full-path\s*=\s*"([^"]+)"/);
    if (!opfMatch) throw new Error('OPF path missing');

    const opfPath = opfMatch[1];
    const opfDir = path.posix.dirname(opfPath);
    const opfFile = zip.file(opfPath);
    if (!opfFile) throw new Error('OPF missing');
    const opf = await opfFile.async('string');

    const manifest = new Map();
    const itemRe = /<item\b[^>]*>/g;
    let m;
    while ((m = itemRe.exec(opf))) {
        const tag = m[0];
        const id = attr(tag, 'id');
        const href = attr(tag, 'href');
        if (!id || !href) continue;
        manifest.set(id, {
            href: decodeURIComponent(href),
            properties: attr(tag, 'properties') || '',
            mediaType: attr(tag, 'media-type') || ''
        });
    }

    const spine = [];
    const refRe = /<itemref\b[^>]*>/g;
    while ((m = refRe.exec(opf))) {
        const tag = m[0];
        const idref = attr(tag, 'idref');
        if (!idref) continue;
        if ((attr(tag, 'linear') || 'yes') === 'no') continue;
        const item = manifest.get(idref);
        if (item) spine.push(item);
    }

    function skip(item) {
        if (/\bnav\b/i.test(item.properties)) return true;
        const base = path.posix.basename(item.href);
        if (/^(nav|toc|title_page)\.xhtml$/i.test(base)) return true;
        if (item.mediaType && !/html|xml/.test(item.mediaType)) return true;
        return false;
    }

    const chosen = spine.find((item) => !skip(item)) || spine[0];
    if (!chosen) throw new Error('EPUB spine empty');

    const xhtmlPath = path.posix.normalize(path.posix.join(opfDir, chosen.href));
    const xhtmlFile = zip.file(xhtmlPath);
    if (!xhtmlFile) throw new Error('First page document missing');
    const xhtml = await xhtmlFile.async('string');
    return { xhtml, xhtmlDir: path.posix.dirname(xhtmlPath) };
}

async function buildPreviewHtml(epubAbsPath) {
    const stat = fs.statSync(epubAbsPath);
    const key = `${epubAbsPath}:${stat.mtimeMs}:${stat.size}`;
    if (cache.has(key)) return cache.get(key);

    const zip = await JSZip.loadAsync(fs.readFileSync(epubAbsPath));
    const { xhtml, xhtmlDir } = await firstContentDocument(zip);

    const styles = [];
    const linkRe = /<link\b[^>]*>/gi;
    let link;
    while ((link = linkRe.exec(xhtml))) {
        const tag = link[0];
        const href = attr(tag, 'href');
        const rel = (attr(tag, 'rel') || '').toLowerCase();
        if (!href || (rel && rel !== 'stylesheet')) continue;
        const cssPath = zipPath(xhtmlDir, href);
        if (!cssPath) continue;
        const cssFile = zip.file(cssPath);
        if (!cssFile) continue;
        const css = await cssFile.async('string');
        styles.push(await inlineCss(css, zip, path.posix.dirname(cssPath)));
    }

    const bodyMatch = xhtml.match(/<body\b[^>]*>([\s\S]*)<\/body>/i);
    let body = bodyMatch ? bodyMatch[1] : xhtml;

    const imgRe = /(<img\b[^>]*\ssrc\s*=\s*["'])([^"']+)(["'])/gi;
    const imgs = [];
    let img;
    while ((img = imgRe.exec(body))) imgs.push(img[2]);
    for (const src of imgs) {
        const resolved = zipPath(xhtmlDir, src);
        if (!resolved) continue;
        const uri = await dataUri(zip, resolved);
        if (!uri) continue;
        body = body.split(src).join(uri);
    }

    const safe = sanitizeHtml(body, {
        allowedTags: sanitizeHtml.defaults.allowedTags.concat([
            'section', 'figure', 'figcaption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'
        ]),
        allowedAttributes: {
            a: ['href', 'name'],
            img: ['src', 'alt'],
            '*': ['class']
        },
        allowedSchemes: ['http', 'https', 'data', 'mailto'],
        allowedSchemesByTag: { img: ['data'] }
    });

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
${styles.join('\n')}
html, body { margin: 0; }
body { padding: 1.1rem 1.25rem 2rem; }
</style>
</head>
<body>
${safe}
</body>
</html>`;

    cache.clear();
    cache.set(key, html);
    return html;
}

module.exports = { buildPreviewHtml };
