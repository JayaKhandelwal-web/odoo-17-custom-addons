/** @odoo-module */

/**
 * AI Insights narrative tokenizer (pure, no DOM, no markup output).
 *
 * Markdown subset: **bold**, lines starting with "- " are bullets, a
 * non-bullet line after bullets starts a new paragraph, a blank line
 * separates paragraphs. The result is plain data; templates must render it
 * with t-esc only (vehicle / task names are untrusted).
 *
 * Returns: [{type:'p', segs:[{text,bold}]} | {type:'ul', items:[segs[]]}]
 */
export function tokenizeInline(line) {
    const segs = [];
    const re = /\*\*([^*]+?)\*\*/g;
    let last = 0;
    let m;
    while ((m = re.exec(line)) !== null) {
        if (m.index > last) {
            segs.push({ text: line.slice(last, m.index), bold: false });
        }
        segs.push({ text: m[1], bold: true });
        last = m.index + m[0].length;
    }
    if (last < line.length) {
        segs.push({ text: line.slice(last), bold: false });
    }
    return segs;
}

export function parseNarrative(text) {
    const blocks = [];
    if (!text) {
        return blocks;
    }
    let para = null; // current paragraph: array of lines
    let list = null; // current bullet list: array of segs[]
    const flushPara = () => {
        if (para && para.length) {
            blocks.push({ type: "p", segs: tokenizeInline(para.join(" ")) });
        }
        para = null;
    };
    const flushList = () => {
        if (list && list.length) {
            blocks.push({ type: "ul", items: list });
        }
        list = null;
    };
    for (const raw of String(text).split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) {
            flushPara();
            flushList();
        } else if (line.startsWith("- ")) {
            flushPara();
            if (!list) {
                list = [];
            }
            list.push(tokenizeInline(line.slice(2).trim()));
        } else {
            flushList();
            if (!para) {
                para = [];
            }
            para.push(line);
        }
    }
    flushPara();
    flushList();
    return blocks;
}
