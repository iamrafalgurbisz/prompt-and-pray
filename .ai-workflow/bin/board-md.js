// Minimal Markdown renderer for the board's document pages (FLOW-9: read-only, no network, no deps).
// Covers what workflow artifacts use: headings, paragraphs, nested lists, task checkboxes, tables,
// fenced code, blockquotes, rules, links, emphasis, inline code. Raw HTML is escaped, never rendered.
(function () {
  "use strict";
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const safeHref = (h) => (/^\s*(javascript|data|vbscript):/i.test(h) ? "#" : h);
  const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^\w\- ]+/g, "").trim().replace(/\s/g, "-");

  function inline(s) {
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => "\u0000" + (codes.push(c) - 1) + "\u0000");
    s = esc(s);
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^)]*&quot;)?\)/g, (_, t, h) => '<a href="' + safeHref(h) + '">' + t + "</a>");
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2">$2</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>");
    s = s.replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => "<code>" + esc(codes[+i]) + "</code>");
  }

  const RE = {
    fence: /^\s*(```|~~~)/,
    heading: /^(#{1,6})\s+(.*?)\s*#*\s*$/,
    hr: /^\s{0,3}([-*_])(\s*\1){2,}\s*$/,
    quote: /^\s*>/,
    item: /^(\s*)([-*+]|\d+[.)])\s+(.*)$/,
    row: /^\s*\|.*\|\s*$/,
    sep: /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/,
  };
  const indent = (l) => l.match(/^\s*/)[0].replace(/\t/g, "    ").length;
  const startsBlock = (L, i) =>
    RE.fence.test(L[i]) || RE.heading.test(L[i]) || RE.hr.test(L[i]) || RE.quote.test(L[i]) ||
    RE.item.test(L[i]) || (RE.row.test(L[i]) && i + 1 < L.length && RE.sep.test(L[i + 1]));

  function cells(row) {
    return row.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
  }

  function list(L, i, ind) {
    const ordered = /^\s*\d/.test(L[i]);
    const items = [];
    while (i < L.length) {
      const m = L[i].match(RE.item);
      if (!m) {
        if (/^\s*$/.test(L[i])) {
          const n = L[i + 1] !== undefined && L[i + 1].match(RE.item);
          if (n && indent(L[i + 1]) >= ind) { i++; continue; }
          break;
        }
        if (indent(L[i]) > ind && items.length) { items[items.length - 1].text += " " + L[i].trim(); i++; continue; }
        break;
      }
      const w = indent(L[i]);
      if (w < ind || (w === ind && /^\d/.test(m[2]) !== ordered)) break;   // shallower, or the list type changes
      if (w > ind && items.length) { const [h, j] = list(L, i, w); items[items.length - 1].sub += h; i = j; continue; }
      items.push({ text: m[3], sub: "" });
      i++;
    }
    const html = items.map(({ text, sub }) => {
      const t = text.match(/^\[([ xX])\]\s+(.*)$/);
      return t
        ? '<li class="task"><input type="checkbox" disabled' + (t[1] === " " ? "" : " checked") + "> " + inline(t[2]) + sub + "</li>"
        : "<li>" + inline(text) + sub + "</li>";
    }).join("");
    return [ordered ? "<ol>" + html + "</ol>" : "<ul>" + html + "</ul>", i];
  }

  function render(md) {
    const L = md.replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split("\n");
    const out = [];
    let i = 0, m;
    while (i < L.length) {
      const l = L[i];
      if (/^\s*$/.test(l)) { i++; continue; }
      if ((m = l.match(RE.fence))) {
        const b = []; i++;
        while (i < L.length && !L[i].trim().startsWith(m[1])) b.push(L[i++]);
        i++;
        out.push("<pre><code>" + esc(b.join("\n")) + "</code></pre>");
      } else if ((m = l.match(RE.heading))) {
        const n = m[1].length;
        out.push("<h" + n + ' id="' + slug(m[2]) + '">' + inline(m[2]) + "</h" + n + ">");
        i++;
      } else if (RE.hr.test(l)) {
        out.push("<hr>"); i++;
      } else if (RE.quote.test(l)) {
        const b = [];
        while (i < L.length && RE.quote.test(L[i])) b.push(L[i++].replace(/^\s*>\s?/, ""));
        out.push("<blockquote>" + render(b.join("\n")) + "</blockquote>");
      } else if (RE.row.test(l) && i + 1 < L.length && RE.sep.test(L[i + 1])) {
        const head = cells(l);
        const align = cells(L[i + 1]).map((c) => (/^:-+:$/.test(c) ? "center" : /-:$/.test(c) ? "right" : ""));
        const td = (tag, c, k) => "<" + tag + (align[k] ? ' style="text-align:' + align[k] + '"' : "") + ">" + inline(c) + "</" + tag + ">";
        i += 2;
        const rows = [];
        while (i < L.length && RE.row.test(L[i])) rows.push("<tr>" + cells(L[i++]).map((c, k) => td("td", c, k)).join("") + "</tr>");
        out.push('<div class="table"><table><thead><tr>' + head.map((c, k) => td("th", c, k)).join("") + "</tr></thead><tbody>" + rows.join("") + "</tbody></table></div>");
      } else if (RE.item.test(l)) {
        const [h, j] = list(L, i, indent(l));
        out.push(h); i = j;
      } else {
        const b = [l.trim()]; i++;
        while (i < L.length && !/^\s*$/.test(L[i]) && !startsBlock(L, i)) b.push(L[i++].trim());
        out.push("<p>" + inline(b.join(" ")) + "</p>");
      }
    }
    return out.join("\n");
  }

  // YAML front matter (task.md, backlog items): a compact key/value block; template hints (# …) and empty values hidden
  function page(md) {
    const m = md.replace(/\r\n?/g, "\n").match(/^---\n([\s\S]*?)\n---\n?/);
    if (!m) return render(md);
    const rows = m[1].split("\n").map((l) => l.match(/^([\w-]+):\s*(.*?)\s*(?:#.*)?$/)).filter((r) => r && r[2]);
    const fm = rows.length ? '<dl class="fm">' + rows.map((r) => "<dt>" + esc(r[1]) + "</dt><dd>" + inline(r[2]) + "</dd>").join("") + "</dl>" : "";
    return fm + render(md.slice(m[0].length));
  }

  const src = document.getElementById("md-source");
  const dst = document.getElementById("md");
  if (!src || !dst) return;
  dst.innerHTML = page(JSON.parse(src.textContent));

  const board = window.BOARD || { root: "", docs: [], pages: {} };
  const here = dst.dataset.path;

  // relative links between files: open the formatted page when there is one, else the file itself
  dst.querySelectorAll("a[href]").forEach((a) => {
    const href = a.getAttribute("href");
    if (/^([a-z][\w+.-]*:|#|\/)/i.test(href)) return;
    const [file, hash] = href.split("#");
    const url = new URL(file, "file:///" + here.split("/").map(encodeURIComponent).join("/"));
    const path = decodeURIComponent(url.pathname.slice(1));
    const to = board.pages[path] || board.pages[path.replace(/\/?$/, "/README.md")];
    a.setAttribute("href", (to || "file://" + board.root + "/" + path) + (hash ? "#" + hash : ""));
  });

  const el = (tag, text, parent) => {
    const e = parent.appendChild(document.createElement(tag));
    e.textContent = text;
    return e;
  };
  const side = document.getElementById("docs");
  const current = location.pathname.split("/").pop();
  [...new Set(board.docs.map((d) => d.group))].forEach((group) => {
    el("h4", group, side);
    // each document, followed by its versions from other branches
    const docs = board.docs.filter((d) => d.group === group);
    [...new Set(docs.map((d) => d.path))].forEach((path) => docs.filter((d) => d.path === path).forEach((d) => {
      // a file that exists only on a branch has no document to sit under
      const nested = d.branch && docs.some((x) => x.path === path && !x.branch);
      const a = el("a", (nested ? "↳ " : "") + d.title + (d.branch ? " · " + d.branch : ""), side);
      a.href = d.page;
      a.className = (d.branch ? (nested ? "branch nested" : "branch") : "") + (d.page === current ? " on" : "");
    }));
  });
  if (matchMedia("(max-width:700px)").matches) document.getElementById("side").open = false;

  const toc = document.getElementById("toc");
  const heads = dst.querySelectorAll("h2, h3");
  if (heads.length > 1) el("h4", "On this page", toc);
  if (heads.length > 1) heads.forEach((h) => {
    const a = el("a", h.textContent, toc);
    a.href = "#" + h.id;
    if (h.tagName === "H3") a.className = "l3";
  });
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
})();
