import {
  AlignmentType, BorderStyle, Document, HeadingLevel, LevelFormat, Packer, Paragraph,
  Table, TableCell, TableRow, TextRun, WidthType, ShadingType
} from "docx";

/**
 * Renders markdown to .docx using the exact look of Kevin_Wong_Resume.docx and
 * Kevin_Wong_Cover_Letter.docx (fonts, colours, sizes, spacing, margins, capabilities table).
 * Sizes are half-points, spacing is twips.
 */
const NAVY = "17324D";
const TEAL = "167D8D";
const GREY = "52616B";
const BODY = "24313A";
const SHADE = "EAF1F5";
const FONT = "Aptos";
const FONT_DISPLAY = "Aptos Display";

export type DocKind = "resume" | "cover";

type RunStyle = { size?: number; color?: string; bold?: boolean; italics?: boolean; font?: string };

// Supports **bold** inline markers; everything else is literal.
function runs(text: string, style: RunStyle = {}): TextRun[] {
  return text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map(part => {
    const marked = part.startsWith("**") && part.endsWith("**") && part.length > 4;
    return new TextRun({
      text: marked ? part.slice(2, -2) : part,
      bold: style.bold || marked,
      italics: style.italics,
      size: style.size,
      color: style.color,
      font: style.font
    });
  });
}

function splitBars(text: string): string[] {
  return text.split(/\s*\|\s*/).map(s => s.trim()).filter(Boolean);
}

const noBorder = { style: BorderStyle.NONE, size: 0, color: "auto" };
const noBorders = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder };

function capabilitiesTable(items: Array<{ label: string; text: string }>): Table {
  const colWidth = 4968;
  const cell = (item?: { label: string; text: string }) => new TableCell({
    width: { size: colWidth, type: WidthType.DXA },
    borders: noBorders,
    shading: item ? { type: ShadingType.CLEAR, color: "auto", fill: SHADE } : undefined,
    margins: { top: 80, left: 120, bottom: 80, right: 120 },
    children: [new Paragraph({
      spacing: { after: 20 },
      children: item ? [
        new TextRun({ text: item.label, bold: true, color: NAVY, size: 17 }),
        new TextRun({ text: item.text, size: 16, break: 1 })
      ] : []
    })]
  });
  const rows: TableRow[] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(new TableRow({ cantSplit: true, children: [cell(items[i]), cell(items[i + 1])] }));
  }
  return new Table({
    width: { size: colWidth * 2, type: WidthType.DXA },
    columnWidths: [colWidth, colWidth],
    alignment: AlignmentType.CENTER,
    borders: { ...noBorders, insideHorizontal: noBorder, insideVertical: noBorder },
    rows
  });
}

function bullet(text: string): Paragraph {
  return new Paragraph({
    numbering: { reference: "resume-bullets", level: 0 },
    keepLines: true,
    spacing: { after: 32 },
    children: runs(text)
  });
}

function resumeChildren(md: string): Array<Paragraph | Table> {
  const lines = md.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const out: Array<Paragraph | Table> = [];
  let i = 0;
  let headerLines = 0;
  let section = "";
  let firstJobInSection = true;

  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith("# ")) {
      out.push(new Paragraph({
        alignment: AlignmentType.CENTER, spacing: { after: 0 },
        children: runs(line.slice(2).toUpperCase(), { bold: true, color: NAVY, size: 50, font: FONT_DISPLAY })
      }));
      i++; continue;
    }

    if (line.startsWith("## ")) {
      section = line.slice(3).trim().toUpperCase();
      firstJobInSection = true;
      out.push(new Paragraph({
        heading: HeadingLevel.HEADING_1,
        children: [new TextRun({ text: section })]
      }));
      i++;
      // Capabilities / skills: "- **Category**: a, b, c" lines become the shaded two-column table.
      if (/CAPABILIT|SKILL|STRENGTH|COMPETEN/.test(section)) {
        const items: Array<{ label: string; text: string }> = [];
        let j = i;
        while (j < lines.length && /^[-*]\s/.test(lines[j])) {
          const m = lines[j].replace(/^[-*]\s+/, "").match(/^\*{0,2}([^:*]+?)\*{0,2}\s*:\s*\*{0,2}\s*(.+)$/);
          if (!m) break;
          items.push({ label: m[1].trim(), text: m[2].replace(/\*\*/g, "").trim() });
          j++;
        }
        if (items.length && j === i + items.length) {
          out.push(capabilitiesTable(items));
          i = j;
        }
      }
      continue;
    }

    if (line.startsWith("### ")) {
      const parts = splitBars(line.slice(4));
      const [company, title, ...rest] = parts;
      const children: TextRun[] = [new TextRun({ text: company || "", bold: true, color: NAVY, size: 21 })];
      if (title) children.push(new TextRun({ text: `  |  ${title}`, bold: true, size: 19 }));
      if (rest.length) children.push(new TextRun({ text: `  |  ${rest.join("  |  ")}`, italics: true }));
      out.push(new Paragraph({
        keepNext: true,
        spacing: { before: firstJobInSection ? 0 : 100, after: 20 },
        children
      }));
      firstJobInSection = false;
      i++; continue;
    }

    if (/^[-*]\s/.test(line)) {
      out.push(bullet(line.replace(/^[-*]\s+/, "")));
      i++; continue;
    }

    // Plain lines before the first section: headline, then contact line.
    if (!section) {
      headerLines++;
      if (headerLines === 1) {
        out.push(new Paragraph({
          alignment: AlignmentType.CENTER, spacing: { after: 40 },
          children: runs(line, { bold: true, color: TEAL, size: 20 })
        }));
      } else {
        out.push(new Paragraph({
          alignment: AlignmentType.CENTER, spacing: { after: 120 },
          children: runs(line, { color: GREY, size: 17 })
        }));
      }
      i++; continue;
    }

    // Education style line: "Degree | School | Years"
    if (/EDUCATION/.test(section) && line.includes("|")) {
      const [first, ...rest] = splitBars(line);
      out.push(new Paragraph({
        children: [
          new TextRun({ text: first, bold: true }),
          new TextRun({ text: rest.length ? `  |  ${rest.join("  |  ")}` : "" })
        ]
      }));
      i++; continue;
    }

    out.push(new Paragraph({ spacing: { after: /ADDITIONAL/.test(section) ? 0 : 50 }, children: runs(line) }));
    i++;
  }
  return out;
}

function coverChildren(md: string): Paragraph[] {
  const lines = md.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const out: Paragraph[] = [];
  let sawHeadline = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith("# ")) {
      out.push(new Paragraph({
        spacing: { after: 0 },
        children: runs(line.slice(2).toUpperCase(), { bold: true, color: NAVY, size: 48, font: FONT_DISPLAY })
      }));
      continue;
    }

    // Headline under the name: "TITLE  |  City, ST" with teal rule.
    if (!sawHeadline && !/^re:/i.test(line) && out.length === 1) {
      sawHeadline = true;
      const [first, ...rest] = splitBars(line);
      out.push(new Paragraph({
        spacing: { after: 280 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 10, space: 3, color: TEAL } },
        children: [
          new TextRun({ text: first, bold: true, color: TEAL, size: 20 }),
          new TextRun({ text: rest.length ? `  |  ${rest.join("  |  ")}` : "", color: GREY })
        ]
      }));
      continue;
    }

    if (/^re:/i.test(line)) {
      out.push(new Paragraph({
        spacing: { after: 160 },
        children: [
          new TextRun({ text: "Re: ", bold: true, color: NAVY }),
          ...runs(line.replace(/^re:\s*/i, ""), { bold: true })
        ]
      }));
      continue;
    }

    if (/^(sincerely|best regards|kind regards|regards|respectfully|thank you),?$/i.test(line)) {
      const name = lines[i + 1];
      const children = [new TextRun({ text: line })];
      if (name) { children.push(new TextRun({ text: name, break: 1 })); i++; }
      out.push(new Paragraph({ spacing: { after: 160 }, children }));
      continue;
    }

    out.push(new Paragraph({ spacing: { after: 160 }, children: runs(line) }));
  }
  return out;
}

const AUTHOR = "Kevin Wong";

/**
 * `_title` is ignored: file properties never reveal the target company or say "Tailored".
 * Title / Author / Last saved by are always Kevin's own, clean values.
 */
export async function makeDocx(_title: string, markdown: string, kind: DocKind = "resume"): Promise<Blob> {
  const isResume = kind === "resume";
  const doc = new Document({
    creator: AUTHOR,
    lastModifiedBy: AUTHOR,
    title: isResume ? `${AUTHOR} - Resume` : `${AUTHOR} - Cover Letter`,
    styles: {
      default: {
        document: {
          run: { font: FONT, size: 18, color: BODY },
          paragraph: { spacing: { after: 50, line: 247 } }
        }
      },
      paragraphStyles: [{
        id: "Heading1", name: "heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT_DISPLAY, bold: true, color: TEAL, size: 24 },
        paragraph: { spacing: { before: 160, after: 60 }, keepNext: true, keepLines: true, outlineLevel: 0 }
      }]
    },
    numbering: {
      config: [{
        reference: "resume-bullets",
        levels: [{
          level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 259, hanging: 173 } } }
        }]
      }]
    },
    sections: [{
      properties: {
        page: {
          size: { width: 12240, height: 15840 },
          margin: isResume
            ? { top: 835, bottom: 835, left: 1037, right: 1037 }
            : { top: 1224, bottom: 1224, left: 1296, right: 1296 }
        }
      },
      children: isResume ? resumeChildren(markdown) : coverChildren(markdown)
    }]
  });
  return Packer.toBlob(doc);
}
