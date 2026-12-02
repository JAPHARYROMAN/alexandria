// M03-T06: measurements taken inside the page (injected by a11y.ts with addInitScript). Plain script:
// it runs in the browser, not in Node. It defines globalThis.__alexandriaA11y with:
//   contrastSweep(): for every visible element with its own text, the computed text colour, the
//     background actually behind it (ancestors' backgrounds composited), the WCAG 2.2 contrast ratio
//     and the ratio required (3 for large text, otherwise 4.5; SC 1.4.3).
//   focusState(): the focused element, its accessible name, whether it shows a focus indicator,
//     the indicator's contrast against what is around it (SC 1.4.11, 2.4.7) and whether it is in the
//     viewport (SC 2.4.11).
(() => {
  /** "rgb(1, 2, 3)", "rgba(1, 2, 3, 0.5)" or "rgb(1 2 3 / 0.5)" → [r, g, b, a] */
  function parse(css) {
    const n = (css.match(/[\d.]+%?/g) ?? []).map((v) =>
      v.endsWith("%") ? Number.parseFloat(v) / 100 : Number.parseFloat(v),
    );
    if (!css.startsWith("rgb") || n.length < 3) return null;
    return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
  }

  function over(top, bottom) {
    const a = top[3];
    return [0, 1, 2].map((i) => top[i] * a + bottom[i] * (1 - a)).concat(1);
  }

  function channel(c) {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }

  function luminance(c) {
    return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
  }

  function ratio(a, b) {
    const x = luminance(a);
    const y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  function hex(c) {
    return `#${c
      .slice(0, 3)
      .map((v) => Math.round(v).toString(16).padStart(2, "0"))
      .join("")}`;
  }

  /** The opaque colour behind an element: its own and its ancestors' backgrounds over white. */
  function backgroundOf(el) {
    const layers = [];
    let image = false;
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage !== "none") image = true;
      const c = parse(cs.backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 1) break;
      }
    }
    let colour = [255, 255, 255, 1];
    for (const layer of layers.reverse()) colour = over(layer, colour);
    return { colour, image };
  }

  function describe(el) {
    const id = el.id ? `#${el.id}` : "";
    const cls =
      typeof el.className === "string" && el.className
        ? `.${el.className.trim().split(/\s+/).join(".")}`
        : "";
    return `${el.tagName.toLowerCase()}${id}${cls}`;
  }

  function contrastSweep() {
    const out = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (["SCRIPT", "STYLE", "TEMPLATE", "OPTION", "NOSCRIPT"].includes(el.tagName)) continue;
      const text = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent)
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      if (!text) continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const cs = getComputedStyle(el);
      const bg = backgroundOf(el);
      const fgRaw = parse(cs.color);
      if (!fgRaw) continue;
      const fg = over(fgRaw, bg.colour);
      const size = Number.parseFloat(cs.fontSize);
      const bold = Number(cs.fontWeight) >= 700;
      // 18 pt = 24 px; 14 pt bold = 18.67 px (WCAG 2.2 "large scale text").
      const large = size >= 24 || (bold && size >= 18.66);
      out.push({
        element: describe(el),
        text: text.slice(0, 60),
        foreground: hex(fg),
        background: hex(bg.colour),
        backgroundImage: bg.image,
        fontSizePx: size,
        bold,
        ratio: Math.round(ratio(fg, bg.colour) * 100) / 100,
        required: large ? 3 : 4.5,
      });
    }
    // Placeholder text is drawn by a pseudo-element, which the loop above cannot see.
    for (const el of document.querySelectorAll("input[placeholder], textarea[placeholder]")) {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const ph = getComputedStyle(el, "::placeholder");
      const raw = parse(ph.color);
      if (!raw) continue;
      raw[3] *= Number.parseFloat(ph.opacity) || 0;
      const bg = backgroundOf(el);
      const fg = over(raw, bg.colour);
      out.push({
        element: `${describe(el)}::placeholder`,
        text: el.getAttribute("placeholder").slice(0, 60),
        foreground: hex(fg),
        background: hex(bg.colour),
        backgroundImage: bg.image,
        fontSizePx: Number.parseFloat(ph.fontSize),
        bold: Number(ph.fontWeight) >= 700,
        ratio: Math.round(ratio(fg, bg.colour) * 100) / 100,
        required: 4.5,
      });
    }
    return out;
  }

  function nameOf(el) {
    const label = el.getAttribute("aria-label");
    if (label) return label;
    if (el.labels && el.labels.length > 0)
      return [...el.labels[0].childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent)
        .join("")
        .replace(/\s+/g, " ")
        .trim();
    return (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  }

  function focusState() {
    const el = document.activeElement;
    if (!el || el === document.body) return { element: "body", name: "", indicator: false };
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const width = Number.parseFloat(cs.outlineWidth) || 0;
    const outline = parse(cs.outlineColor);
    // The outline is drawn outside the element (outline-offset), against its parent's background.
    const around = backgroundOf(el.parentElement ?? el).colour;
    return {
      element: describe(el),
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute("type"),
      name: nameOf(el),
      href: el.getAttribute("href"),
      focusVisible: el.matches(":focus-visible"),
      indicator: cs.outlineStyle !== "none" && width > 0,
      outline: `${cs.outlineStyle} ${width}px ${outline ? hex(over(outline, around)) : cs.outlineColor}`,
      outlineWidthPx: width,
      outlineContrast: outline ? Math.round(ratio(over(outline, around), around) * 100) / 100 : 0,
      against: hex(around),
      inViewport:
        rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth,
    };
  }

  globalThis.__alexandriaA11y = { contrastSweep, focusState };
})();
