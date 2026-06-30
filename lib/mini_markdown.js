'use strict';

/**
 * Tiny, dependency-free markdown renderer.
 * Supports: headings, paragraphs, lists, **bold**, *italic*, `code`,
 * [text](url) links, --- hr, and fenced ``` code blocks.
 */

function escapeHtml(s) {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function inline(s) {
    let out = escapeHtml(s);
    out = out.replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+|\/[^\s)]*)\)/g,
        (m, label, url) => {
            const external = /^https?:\/\//.test(url);
            const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
            return `<a href="${url}"${attrs}>${label}</a>`;
        }
    );
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    return out;
}

function renderTableRow(line) {
    const cells = line.split('|').map(c => c.trim()).filter((c, i, arr) => {
        if (i === 0 && c === '') return false;
        if (i === arr.length - 1 && c === '') return false;
        return true;
    });
    return cells;
}

function isTableSeparator(line) {
    return /^\|?[\s:-]+\|[\s|:-]+$/.test(line.trim());
}

function render(md) {
    if (typeof md !== 'string' || !md.trim()) return '';
    const lines = md.replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let para = [];
    let list = [];
    let inFence = false;
    let fenceLang = '';
    let fenceLines = [];

    const flushPara = () => {
        if (para.length) {
            out.push(`<p>${inline(para.join(' ').trim())}</p>`);
            para = [];
        }
    };
    const flushList = () => {
        if (list.length) {
            out.push('<ul>' + list.map(li => `<li>${inline(li)}</li>`).join('') + '</ul>');
            list = [];
        }
    };
    const flushAll = () => { flushPara(); flushList(); };

    const flushFence = () => {
        const langClass = fenceLang ? ` class="language-${escapeHtml(fenceLang)}"` : '';
        out.push(`<pre><code${langClass}>${escapeHtml(fenceLines.join('\n'))}</code></pre>`);
        inFence = false;
        fenceLang = '';
        fenceLines = [];
    };

    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        const line = raw.replace(/\s+$/, '');

        if (inFence) {
            if (/^```\s*$/.test(line)) {
                flushFence();
            } else {
                fenceLines.push(raw.replace(/\r$/, ''));
            }
            continue;
        }

        const fenceOpen = line.match(/^```([\w-]*)\s*$/);
        if (fenceOpen) {
            flushAll();
            inFence = true;
            fenceLang = fenceOpen[1] || '';
            fenceLines = [];
            continue;
        }

        if (!line.trim()) { flushAll(); continue; }

        if (/^-{3,}\s*$/.test(line)) { flushAll(); out.push('<hr>'); continue; }

        const h = line.match(/^(#{1,3})\s+(.+)$/);
        if (h) {
            flushAll();
            const level = h[1].length;
            out.push(`<h${level}>${inline(h[2].trim())}</h${level}>`);
            continue;
        }

        // Simple pipe tables: header | sep | rows
        if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
            flushAll();
            const headerCells = renderTableRow(line);
            i++; // skip separator
            const rows = [];
            while (i + 1 < lines.length && lines[i + 1].includes('|') && lines[i + 1].trim()) {
                i++;
                rows.push(renderTableRow(lines[i]));
            }
            let table = '<table><thead><tr>';
            headerCells.forEach(c => { table += `<th>${inline(c)}</th>`; });
            table += '</tr></thead><tbody>';
            rows.forEach(row => {
                table += '<tr>';
                row.forEach(c => { table += `<td>${inline(c)}</td>`; });
                table += '</tr>';
            });
            table += '</tbody></table>';
            out.push(table);
            continue;
        }

        const li = line.match(/^[-*]\s+(.+)$/);
        if (li) {
            flushPara();
            list.push(li[1].trim());
            continue;
        }

        flushList();
        para.push(line.trim());
    }

    if (inFence) flushFence();
    flushAll();
    return out.join('\n');
}

module.exports = { render };
