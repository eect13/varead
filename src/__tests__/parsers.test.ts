import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { detectFormatFromName } from '../platform/bridge';
import { parseCbzBytes } from '../parsers/cbzParser';
import { parseCbtBytes, parseDocxBytes, parseHtmlBytes, parseRtfBytes, parseXpsBytes } from '../parsers/ebookExtrasParser';
import { parseEpubBytes } from '../parsers/epubParser';
import { parseFb2Bytes } from '../parsers/fb2Parser';
import { decodeTextSmart, inspectFileIntegrity, sanitizeEbookHtml } from '../parsers/integrity';
import { parseMobiOrAzw3Bytes } from '../parsers/mobiParser';
import { parseMarkdownBytes, parseTextBytes } from '../parsers/textParser';

/** Builds a valid minimal USTAR TAR archive in memory for testing parseCbtBytes. */
function buildUstarTar(files: Array<{ name: string; content: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const blocks: Uint8Array[] = [];

  for (const file of files) {
    const header = new Uint8Array(512);
    header.set(encoder.encode(file.name.slice(0, 100)), 0);
    header.set(encoder.encode('0000644\0'), 100);
    header.set(encoder.encode('0000000\0'), 108);
    header.set(encoder.encode('0000000\0'), 116);
    header.set(encoder.encode(`${file.content.length.toString(8).padStart(11, '0')}\0`), 124);
    header.set(encoder.encode('00000000000\0'), 136);
    header.set(encoder.encode('        '), 148);
    header[156] = 48; // '0' regular file
    header.set(encoder.encode('ustar\0'), 257);
    header.set(encoder.encode('00'), 263);

    // Compute unsigned header checksum
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += header[i];
    header.set(encoder.encode(`${sum.toString(8).padStart(6, '0')}\0 `), 148);
    blocks.push(header);

    const paddedLen = Math.ceil(file.content.length / 512) * 512;
    const dataBlock = new Uint8Array(paddedLen);
    dataBlock.set(file.content, 0);
    blocks.push(dataBlock);
  }

  // Two empty trailer blocks
  blocks.push(new Uint8Array(1024));

  const total = blocks.reduce((acc, b) => acc + b.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const b of blocks) {
    out.set(b, offset);
    offset += b.length;
  }
  return out;
}

describe('detectFormatFromName', () => {
  it('detects all 16+ supported e-book and document extensions case-insensitively', () => {
    expect(detectFormatFromName('spec.PDF')).toBe('pdf');
    expect(detectFormatFromName('book.epub')).toBe('epub');
    expect(detectFormatFromName('kindle.mobi')).toBe('mobi');
    expect(detectFormatFromName('palm.prc')).toBe('mobi');
    expect(detectFormatFromName('old.azw')).toBe('mobi');
    expect(detectFormatFromName('modern.AZW3')).toBe('azw3');
    expect(detectFormatFromName('kf.kf8')).toBe('azw3');
    expect(detectFormatFromName('novel.fb2')).toBe('fb2');
    expect(detectFormatFromName('compressed.FB2.ZIP')).toBe('fb2');
    expect(detectFormatFromName('manuscript.docx')).toBe('docx');
    expect(detectFormatFromName('draft.rtf')).toBe('rtf');
    expect(detectFormatFromName('chapter.xhtml')).toBe('html');
    expect(detectFormatFromName('layout.oxps')).toBe('xps');
    expect(detectFormatFromName('comic.cbz')).toBe('cbz');
    expect(detectFormatFromName('comic.cbr')).toBe('cbz');
    expect(detectFormatFromName('manga.cbt')).toBe('cbt');
    expect(detectFormatFromName('notes.markdown')).toBe('md');
    expect(detectFormatFromName('readme.log')).toBe('txt');
  });

  it('rejects unsupported or extensionless filenames', () => {
    expect(detectFormatFromName('installer.exe')).toBeNull();
    expect(detectFormatFromName('README')).toBeNull();
    expect(detectFormatFromName('archive.7z')).toBeNull();
  });
});

describe('parseRtfBytes', () => {
  it('strips metadata/font tables and decodes paragraphs, hex escapes, and unicode', () => {
    const rtf =
      '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}{\\colortbl;\\red0\\green0\\blue0;}Hello caf\\\'e9\\par Second \\u8212? line <safe>}';
    const doc = parseRtfBytes({
      docId: 'rtf-test',
      bytes: new TextEncoder().encode(rtf),
      fileName: 'sample.rtf',
      fallbackTitle: 'sample',
    });

    expect(doc.format).toBe('rtf');
    expect(doc.chapters?.[0].plainText).toContain('Hello café');
    expect(doc.chapters?.[0].plainText).toContain('Second — line <safe>');
    expect(doc.chapters?.[0].plainText).not.toContain('Arial');
    expect(doc.chapters?.[0].html).toContain('&lt;safe&gt;');
  });
});

describe('parseHtmlBytes', () => {
  it('strips scripts, styles, iframes, and inline event handlers while extracting heading TOC', () => {
    const html = `
      <html>
        <head><title>Safe Book</title><style>body { color: red; }</style></head>
        <body>
          <h1 onclick="alert(1)">Opening Chapter</h1>
          <script>window.evil = true;</script>
          <iframe src="https://evil.example"></iframe>
          <p>Clean paragraph.</p>
          <h2>Next Section</h2>
        </body>
      </html>
    `;
    const doc = parseHtmlBytes({
      docId: 'html-test',
      bytes: new TextEncoder().encode(html),
      fileName: 'safe.html',
      fallbackTitle: 'safe',
    });

    expect(doc.title).toBe('Safe Book');
    expect(doc.toc.map((t) => t.label)).toEqual(['Opening Chapter', 'Next Section']);
    const rendered = doc.chapters?.[0].html ?? '';
    expect(rendered).not.toContain('<script');
    expect(rendered).not.toContain('<iframe');
    expect(rendered).not.toContain('<style');
    expect(rendered).not.toContain('onclick');
    expect(rendered).toContain('Clean paragraph.');
  });
});

describe('parseMarkdownBytes & parseTextBytes', () => {
  it('renders GFM markdown and generates unique heading TOC anchors', () => {
    const md = '# Varead Guide\n\n## Intro\n\nHello **world**.\n\n## Intro\n\nSecond section.';
    const doc = parseMarkdownBytes({
      docId: 'md-test',
      bytes: new TextEncoder().encode(md),
      fileName: 'guide.md',
      fallbackTitle: 'guide',
    });

    expect(doc.title).toBe('Varead Guide');
    expect(doc.toc).toHaveLength(3);
    expect(doc.toc[1].anchor).toBe('intro');
    expect(doc.toc[2].anchor).toBe('intro-1');
    expect(doc.chapters?.[0].html).toContain('<strong>world</strong>');
  });

  it('chunks large plain-text files into readable parts', () => {
    const paragraphs = Array.from({ length: 20 }, (_, i) => `Paragraph ${i + 1}`).join('\n\n');
    const doc = parseTextBytes({
      docId: 'txt-test',
      bytes: new TextEncoder().encode(paragraphs),
      fileName: 'story.txt',
      fallbackTitle: 'story',
    });

    expect(doc.totalPages).toBe(2);
    expect(doc.chapters?.[0].plainText).toContain('Paragraph 1');
    expect(doc.chapters?.[1].plainText).toContain('Paragraph 20');
  });
});

describe('comic archive parsers (CBT & CBR magic)', () => {
  it('sorts CBT pages naturally and ignores __MACOSX metadata', () => {
    const origCreate = URL.createObjectURL;
    const created: string[] = [];
    URL.createObjectURL = () => {
      const u = `blob:test-${created.length}`;
      created.push(u);
      return u;
    };

    try {
      const tar = buildUstarTar([
        { name: 'issue/page10.png', content: new Uint8Array([1, 2, 3]) },
        { name: '__MACOSX/._page1.png', content: new Uint8Array([9]) },
        { name: 'issue/page2.png', content: new Uint8Array([4, 5, 6]) },
      ]);
      const doc = parseCbtBytes({
        docId: 'cbt-test',
        bytes: tar,
        fileName: 'issue.cbt',
        fallbackTitle: 'issue',
      });

      expect(doc.totalPages).toBe(2);
      expect(doc.cbzPages?.map((p) => p.name)).toEqual(['page2.png', 'page10.png']);
      expect(doc.cleanupUrls).toHaveLength(2);
    } finally {
      URL.createObjectURL = origCreate;
    }
  });

  it('shows a clear conversion message when given a RAR-signature .cbr file', async () => {
    const rarBytes = new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00]);
    await expect(
      parseCbzBytes({
        docId: 'cbr-test',
        bytes: rarBytes,
        fileName: 'manga.cbr',
        fallbackTitle: 'manga',
      })
    ).rejects.toThrow(/RAR-compressed \.cbr/i);
  });

  it('skips empty/corrupt entries inside CBZ and reports partial integrity', async () => {
    const origCreate = URL.createObjectURL;
    let counter = 0;
    URL.createObjectURL = () => `blob:cbz-${++counter}`;
    try {
      const zip = new JSZip();
      zip.file('01.png', new Uint8Array([137, 80, 78, 71]));
      zip.file('02-empty.png', new Uint8Array(0));
      zip.file('03.jpg', new Uint8Array([255, 216, 255, 224]));
      const bytes = await zip.generateAsync({ type: 'uint8array' });
      const doc = await parseCbzBytes({
        docId: 'cbz-partial',
        bytes,
        fileName: 'comic.cbz',
        fallbackTitle: 'comic',
      });
      expect(doc.totalPages).toBe(2);
      expect(doc.integrity?.status).toBe('partial');
      expect(doc.integrity?.warnings.some((w) => w.includes('02-empty.png'))).toBe(true);
    } finally {
      URL.createObjectURL = origCreate;
    }
  });
});

describe('file integrity & encoding helpers', () => {
  it('rejects 0-byte files and sniffs misnamed RTF/PDF/HTML by magic bytes', () => {
    expect(() => inspectFileIntegrity(new Uint8Array(0), 'epub', 'empty.epub')).toThrow(/0 bytes/i);

    const rtfBytes = new TextEncoder().encode('{\\rtf1\\ansi Hello}');
    const rtfRes = inspectFileIntegrity(rtfBytes, 'docx', 'renamed.docx');
    expect(rtfRes.effectiveFormat).toBe('rtf');
    expect(rtfRes.warnings.length).toBeGreaterThan(0);

    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n1 0 obj');
    const pdfRes = inspectFileIntegrity(pdfBytes, 'epub', 'disguised.epub');
    expect(pdfRes.effectiveFormat).toBe('pdf');
  });

  it('decodes UTF-16LE BOM text files cleanly', () => {
    const text = 'Calm reading desk';
    const buf = new Uint8Array(2 + text.length * 2);
    buf[0] = 0xff;
    buf[1] = 0xfe;
    for (let i = 0; i < text.length; i++) {
      buf[2 + i * 2] = text.charCodeAt(i);
      buf[3 + i * 2] = 0;
    }
    expect(decodeTextSmart(buf)).toBe(text);
  });
});

describe('EPUB integrity, blob images, XHTML self-closing tags & internal links', () => {
  it('preserves blob images, SVG covers, self-closing title XHTML, internal links & nested TOC', async () => {
    const origCreate = URL.createObjectURL;
    let blobIdx = 0;
    URL.createObjectURL = () => `blob:http://localhost/epub-img-${++blobIdx}`;

    try {
      const zip = new JSZip();
      zip.file(
        'META-INF/container.xml',
        '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
      );
      zip.file(
        'OEBPS/content.opf',
        `<?xml version="1.0"?>
        <opf:package xmlns:opf="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/" version="3.0">
          <opf:metadata><dc:title>Test EPUB</dc:title><dc:creator>Ada</dc:creator></opf:metadata>
          <opf:manifest>
            <opf:item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
            <opf:item id="cover" href="00_cover.xhtml" media-type="application/xhtml+xml"/>
            <opf:item id="ch1" href="05_Chapter01.xhtml" media-type="application/xhtml+xml"/>
            <opf:item id="ch2" href="06_Chapter02.xhtml" media-type="application/xhtml+xml"/>
            <opf:item id="img1" href="images/pic.png" media-type="image/png"/>
          </opf:manifest>
          <opf:spine>
            <opf:itemref idref="cover"/>
            <opf:itemref idref="ch1"/>
            <opf:itemref idref="ch2"/>
          </opf:spine>
        </opf:package>`
      );
      zip.file(
        'OEBPS/nav.xhtml',
        `<html xmlns="http://www.w3.org/1999/xhtml"><body><nav><ol>
          <li><a href="05_Chapter01.xhtml">Chapter One</a>
            <ol><li><a href="06_Chapter02.xhtml#sec2">Section Two</a></li></ol>
          </li>
        </ol></nav></body></html>`
      );
      zip.file(
        'OEBPS/00_cover.xhtml',
        `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:xlink="http://www.w3.org/1999/xlink"><head><title/></head><body><svg viewBox="0 0 100 150"><image xlink:href="images/pic.png" width="100" height="150"/></svg></body></html>`
      );
      zip.file(
        'OEBPS/05_Chapter01.xhtml',
        `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title/></head><body><h1>Chapter One</h1><p>Read <a href="06_Chapter02.xhtml#sec2">next section</a>.</p><img src="images/pic.png" alt="Diagram"/></body></html>`
      );
      zip.file(
        'OEBPS/06_Chapter02.xhtml',
        `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title/></head><body><h1 id="sec2">Chapter Two</h1><p>All content survived intact.</p></body></html>`
      );
      zip.file('OEBPS/images/pic.png', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));

      // Harmless font obfuscation should NOT trigger DRM rejection
      zip.file(
        'META-INF/encryption.xml',
        '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><EncryptedData xmlns="http://www.w3.org/2001/04/xmlenc#"><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/><CipherData><CipherReference URI="OEBPS/fonts/book.woff2"/></CipherData></EncryptedData></encryption>'
      );

      const bytes = await zip.generateAsync({ type: 'uint8array' });
      const doc = await parseEpubBytes({
        docId: 'epub-full',
        bytes,
        fileName: 'test.epub',
        fallbackTitle: 'test',
      });

      expect(doc.title).toBe('Test EPUB');
      expect(doc.totalPages).toBe(3);
      expect(doc.integrity?.status).toBe('ok');
      // SVG cover page retained with blob href
      expect(doc.chapters?.[0].html).toContain('blob:http://localhost/epub-img-');
      // Self-closing <title/> did NOT swallow body, img src kept as blob:, internal link rewritten
      expect(doc.chapters?.[1].html).toContain('Chapter One');
      expect(doc.chapters?.[1].html).toContain('src="blob:http://localhost/epub-img-');
      expect(doc.chapters?.[1].html).toContain('data-varead-page="3"');
      expect(doc.chapters?.[1].html).toContain('data-varead-anchor="sec2"');
      // Nested TOC preserved level + anchor
      expect(doc.toc).toHaveLength(2);
      expect(doc.toc[1]).toMatchObject({ label: 'Section Two', page: 3, anchor: 'sec2', level: 1 });
    } finally {
      URL.createObjectURL = origCreate;
    }
  });

  it('recovers readable chapters when container.xml and OPF are missing', async () => {
    const zip = new JSZip();
    zip.file('ch01.xhtml', '<html><body><h1>Recovered One</h1><p>Alpha text.</p></body></html>');
    zip.file('ch02.xhtml', '<html><body><h1>Recovered Two</h1><p>Beta text.</p></body></html>');
    const bytes = await zip.generateAsync({ type: 'uint8array' });

    const doc = await parseEpubBytes({
      docId: 'epub-damaged',
      bytes,
      fileName: 'damaged.epub',
      fallbackTitle: 'Damaged Book',
    });

    expect(doc.totalPages).toBe(2);
    expect(doc.integrity?.status).toBe('recovered');
    expect(doc.integrity?.warnings.length).toBeGreaterThan(0);
    expect(doc.chapters?.[0].plainText).toContain('Alpha text');
  });

  it('throws a clear DRM message when all XHTML chapters are encrypted', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      '<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>'
    );
    zip.file(
      'content.opf',
      '<package><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>'
    );
    zip.file(
      'META-INF/encryption.xml',
      '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><CipherData><CipherReference URI="ch1.xhtml"/></CipherData></EncryptedData></encryption>'
    );
    zip.file('ch1.xhtml', 'encrypted-binary-data');
    const bytes = await zip.generateAsync({ type: 'uint8array' });

    await expect(
      parseEpubBytes({
        docId: 'epub-drm',
        bytes,
        fileName: 'locked.epub',
        fallbackTitle: 'Locked',
      })
    ).rejects.toThrow(/DRM-protected/i);
  });

  it('converts <object> SVG images, single-image <svg> wrappers, .svg spine items & recovers omitted spine chapters', async () => {
    const origCreate = URL.createObjectURL;
    let blobIdx = 0;
    URL.createObjectURL = () => `blob:http://localhost/complex-${++blobIdx}`;
    try {
      const zip = new JSZip();
      zip.file(
        'META-INF/container.xml',
        '<container><rootfiles><rootfile full-path="OEBPS/package.opf"/></rootfiles></container>'
      );
      zip.file(
        'OEBPS/package.opf',
        `<package version="3.0" xmlns="http://www.idpf.org/2007/opf">
          <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Complex EPUB</dc:title></metadata>
          <manifest>
            <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
            <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
            <item id="cov" href="cover.svg" media-type="image/svg+xml"/>
            <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
            <item id="logo" href="images/logo.svg" media-type="image/svg+xml"/>
            <item id="pic" href="images/pic.png" media-type="image/png"/>
          </manifest>
          <spine>
            <itemref idref="cov"/>
            <itemref idref="C1"/>
          </spine>
        </package>`
      );
      // Stub EPUB3 nav (1 item) should be overridden by richer EPUB2 NCX (3 items, even with unescaped &)
      zip.file(
        'OEBPS/nav.xhtml',
        `<html xmlns="http://www.w3.org/1999/xhtml"><body><nav epub:type="toc"><div><ol><li><span><a href="ch1.xhtml">Only One</a></span></li></ol></div></nav></body></html>`
      );
      zip.file(
        'OEBPS/toc.ncx',
        `<ncx><navMap>
          <navPoint id="n1"><navLabel><text>Cover & Intro</text></navLabel><content src="cover.svg"/></navPoint>
          <navPoint id="n2"><navLabel><text>Chapter One</text></navLabel><content src="ch1.xhtml"/>
            <navPoint id="n3"><navLabel><text>Deep Section</text></navLabel><content src="ch2.xhtml#deep"/></navPoint>
          </navPoint>
        </navMap></ncx>`
      );
      zip.file(
        'OEBPS/cover.svg',
        '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><image href="images/pic.png" width="100" height="100"/></svg>'
      );
      zip.file(
        'OEBPS/ch1.xhtml',
        '<?xml version="1.0"?><html><head><title>Ch1</title></head><body><a id="top"/><h1>Chapter One</h1><object type="image/svg+xml" data="/images/logo.svg"></object><img src="/images/pic.png" alt="RootPic"/></body></html>'
      );
      // Omitted from spine & manifest — must be recovered automatically!
      zip.file(
        'OEBPS/ch2.xhtml',
        '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><h1 id="deep">Recovered Chapter Two</h1><p>This chapter was omitted from the spine.</p></body></html>'
      );
      zip.file('OEBPS/images/logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>');
      zip.file('OEBPS/images/pic.png', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));

      const bytes = await zip.generateAsync({ type: 'uint8array' });
      const doc = await parseEpubBytes({
        docId: 'epub-complex',
        bytes,
        fileName: 'complex.epub',
        fallbackTitle: 'Complex',
      });

      // All 3 chapters loaded (cover.svg + ch1.xhtml via case-insensitive C1 + omitted ch2.xhtml)
      expect(doc.totalPages).toBe(3);
      expect(doc.integrity?.status).toBe('recovered');
      expect(doc.integrity?.warnings.some((w) => /omitted from OPF spine/i.test(w))).toBe(true);
      // Single-image SVG cover converted directly to responsive <img>
      expect(doc.chapters?.[0].html).toContain('<img');
      expect(doc.chapters?.[0].html).toContain('blob:http://localhost/complex-');
      // Self-closing <a id="top"/> serialized cleanly, <object> SVG converted to <img>, root-relative /images/pic.png resolved
      expect(doc.chapters?.[1].html).toContain('<a id="top"></a>');
      expect(doc.chapters?.[1].html).not.toContain('<object');
      expect(doc.chapters?.[1].html.match(/blob:http:\/\/localhost\/complex-/g)?.length).toBeGreaterThanOrEqual(2);
      // Richer malformed NCX overrode stub nav.xhtml with nested levels & anchors
      expect(doc.toc).toHaveLength(3);
      expect(doc.toc[0]).toMatchObject({ label: 'Cover & Intro', page: 1, level: 0 });
      expect(doc.toc[2]).toMatchObject({ label: 'Deep Section', page: 3, anchor: 'deep', level: 1 });
    } finally {
      URL.createObjectURL = origCreate;
    }
  });
});

describe('cross-format completeness hardening', () => {
  it('preserves body and existing heading IDs in standalone .xhtml files with <title/>', () => {
    const xhtml =
      '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title/></head><body><h1 id="custom-id">Standalone XHTML</h1><p>Body preserved completely.</p></body></html>';
    const doc = parseHtmlBytes({
      docId: 'xhtml-test',
      bytes: new TextEncoder().encode(xhtml),
      fileName: 'chapter.xhtml',
      fallbackTitle: 'chapter',
    });
    expect(doc.chapters?.[0].plainText).toContain('Body preserved completely.');
    expect(doc.toc[0]).toMatchObject({ label: 'Standalone XHTML', anchor: 'custom-id' });
  });

  it('handles RTF \\uc1, \\~, \\_, and \\bin binary payloads without corrupting brace depth', () => {
    const rtf =
      '{\\rtf1\\ansi\\uc1 Before \\u8212\\\'97 after\\~word\\-break\\bin4{}}} Trailing text.}';
    const doc = parseRtfBytes({
      docId: 'rtf-bin',
      bytes: new TextEncoder().encode(rtf),
      fileName: 'complex.rtf',
      fallbackTitle: 'complex',
    });
    expect(doc.chapters?.[0].plainText).toContain('Before — after');
    expect(doc.chapters?.[0].plainText).toContain('Trailing text.');
  });

  it('orders XPS pages via FixedDocument.fdoc and extracts ImageBrush images', async () => {
    const origCreate = URL.createObjectURL;
    let idx = 0;
    URL.createObjectURL = () => `blob:http://localhost/xps-${++idx}`;
    try {
      const zip = new JSZip();
      zip.file(
        'Documents/1/FixedDoc.fdoc',
        '<FixedDocument><PageContent Source="Pages/2.fpage"/><PageContent Source="Pages/1.fpage"/></FixedDocument>'
      );
      zip.file(
        'Documents/1/Pages/1.fpage',
        '<FixedPage><Glyphs UnicodeString="Second Page Text"/></FixedPage>'
      );
      zip.file(
        'Documents/1/Pages/2.fpage',
        '<FixedPage><Path><Path.Fill><ImageBrush ImageSource="/Resources/Images/p2.png"/></Path.Fill></Path><Glyphs UnicodeString="First Page Text"/></FixedPage>'
      );
      zip.file('Resources/Images/p2.png', new Uint8Array([137, 80, 78, 71]));
      const bytes = await zip.generateAsync({ type: 'uint8array' });
      const doc = await parseXpsBytes({
        docId: 'xps-full',
        bytes,
        fileName: 'doc.xps',
        fallbackTitle: 'doc',
      });
      expect(doc.totalPages).toBe(2);
      expect(doc.chapters?.[0].plainText).toContain('First Page Text');
      expect(doc.chapters?.[0].html).toContain('blob:http://localhost/xps-');
      expect(doc.chapters?.[1].plainText).toContain('Second Page Text');
    } finally {
      URL.createObjectURL = origCreate;
    }
  });

  it('reads CBT archives with USTAR prefix and GNU LongLink filenames', () => {
    const origCreate = URL.createObjectURL;
    let idx = 0;
    URL.createObjectURL = () => `blob:http://localhost/cbt-${++idx}`;
    try {
      const encoder = new TextEncoder();
      const blocks: Uint8Array[] = [];
      const addHeader = (name: string, size: number, typeFlag: number, prefix = '') => {
        const h = new Uint8Array(512);
        h.set(encoder.encode(name.slice(0, 100)), 0);
        h.set(encoder.encode(`${size.toString(8).padStart(11, '0')}\0`), 124);
        h[156] = typeFlag;
        h.set(encoder.encode('ustar\0'), 257);
        if (prefix) h.set(encoder.encode(prefix.slice(0, 155)), 345);
        blocks.push(h);
      };
      const addData = (data: Uint8Array) => {
        const pad = Math.ceil(data.length / 512) * 512;
        const b = new Uint8Array(pad);
        b.set(data, 0);
        blocks.push(b);
      };

      // Entry 1: USTAR prefix
      addHeader('01.png', 3, 48, 'manga/vol1/chapter_001_very_long_folder_name');
      addData(new Uint8Array([1, 2, 3]));
      // Entry 2: GNU LongLink ('L' = 76)
      const longPath = encoder.encode('manga/vol2/' + 'a'.repeat(110) + '/02.svg\0');
      addHeader('././@LongLink', longPath.length, 76);
      addData(longPath);
      addHeader('truncated_name', 4, 48);
      addData(new Uint8Array([4, 5, 6, 7]));
      blocks.push(new Uint8Array(1024));

      const total = blocks.reduce((acc, b) => acc + b.length, 0);
      const out = new Uint8Array(total);
      let off = 0;
      for (const b of blocks) {
        out.set(b, off);
        off += b.length;
      }

      const doc = parseCbtBytes({
        docId: 'cbt-long',
        bytes: out,
        fileName: 'long.cbt',
        fallbackTitle: 'long',
      });
      expect(doc.totalPages).toBe(2);
      expect(doc.cbzPages?.map((p) => p.name)).toEqual(['01.png', '02.svg']);
    } finally {
      URL.createObjectURL = origCreate;
    }
  });

  it('paginates single-spaced large TXT files (>40 lines) into multiple parts', () => {
    const lines = Array.from({ length: 45 }, (_, i) => `Line ${i + 1} of novel`).join('\n');
    const doc = parseTextBytes({
      docId: 'txt-single',
      bytes: new TextEncoder().encode(lines),
      fileName: 'novel.txt',
      fallbackTitle: 'novel',
    });
    expect(doc.totalPages).toBeGreaterThan(1);
    expect(doc.chapters?.[0].plainText).toContain('Line 1');
    expect(doc.chapters?.[doc.totalPages - 1].plainText).toContain('Line 45');
  });
});

/** Builds a minimal valid uncompressed PalmDOC/MOBI6 binary for automated parser testing. */
function buildMinimalMobi(title: string, htmlBody: string, includeExth = true): Uint8Array {
  const enc = new TextEncoder();
  const titleBytes = enc.encode(title);
  const textBytes = enc.encode(htmlBody);

  // Record 0: 16B PalmDOC header + 232B MOBI header + optional 12B empty EXTH header + title bytes
  const mobiHdrLen = 232;
  const exthLen = includeExth ? 12 : 0;
  const titleOff = 16 + mobiHdrLen + exthLen;
  const rec0Len = titleOff + titleBytes.length;
  const rec0 = new Uint8Array(rec0Len);
  const v0 = new DataView(rec0.buffer);
  // PalmDOC header
  v0.setUint16(0, 1, false); // compression = 1 (none)
  v0.setUint32(4, textBytes.length, false); // textLength
  v0.setUint16(8, 1, false); // recordCount = 1
  v0.setUint16(10, 4096, false); // recordSize
  // MOBI header (starts at offset 16)
  rec0.set(enc.encode('MOBI'), 16);
  v0.setUint32(20, mobiHdrLen, false); // header length
  v0.setUint32(24, 2, false); // mobi type = Mobipocket book
  v0.setUint32(28, 65001, false); // UTF-8
  v0.setUint32(32, 12345, false); // uid
  v0.setUint32(36, 6, false); // version 6
  v0.setUint32(84, titleOff, false); // titleOffset
  v0.setUint32(88, titleBytes.length, false); // titleLength
  v0.setUint32(108, 0xffffffff, false); // resourceStart (none)
  v0.setUint32(112, 0xffffffff, false); // huffcdic (none)
  v0.setUint32(128, includeExth ? 0x40 : 0, false); // exthFlag
  v0.setUint32(240, 0, false); // trailingFlags
  v0.setUint32(244, 0xffffffff, false); // indx (none)
  if (includeExth) {
    rec0.set(enc.encode('EXTH'), 16 + mobiHdrLen);
    v0.setUint32(16 + mobiHdrLen + 4, 12, false); // length
    v0.setUint32(16 + mobiHdrLen + 8, 0, false); // record count
  }
  rec0.set(titleBytes, titleOff);

  // PDB header (78B) + 2 record info entries (16B) + 2B gap
  const pdbHeaderLen = 78 + 2 * 8 + 2;
  const rec0Offset = pdbHeaderLen;
  const rec1Offset = rec0Offset + rec0.length;
  const out = new Uint8Array(rec1Offset + textBytes.length);
  const dv = new DataView(out.buffer);
  out.set(enc.encode(title.slice(0, 31)), 0);
  out.set(enc.encode('BOOKMOBI'), 60);
  dv.setUint16(76, 2, false); // numRecords
  // Record 0 entry
  dv.setUint32(78, rec0Offset, false);
  // Record 1 entry
  dv.setUint32(86, rec1Offset, false);
  out.set(rec0, rec0Offset);
  out.set(textBytes, rec1Offset);
  return out;
}

describe('all remaining format parsers (FB2, FB2.ZIP, DOCX, MOBI)', () => {
  it('parses raw .fb2 and zipped .fb2.zip with cover image, sections, and internal links', async () => {
    const origCreate = URL.createObjectURL;
    let idx = 0;
    URL.createObjectURL = () => `blob:http://localhost/fb2-${++idx}`;
    try {
      const fb2Xml = `<?xml version="1.0" encoding="utf-8"?>
        <FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
          <description>
            <title-info>
              <author><first-name>Ada</first-name><last-name>Lovelace</last-name></author>
              <book-title>FB2 QA Book</book-title>
              <coverpage><image l:href="#cover.png"/></coverpage>
            </title-info>
          </description>
          <body>
            <section><title><p>Chapter One</p></title><p>Read <a l:href="#fn1">note</a> here.</p></section>
            <section id="fn1"><title><p>Chapter Two</p></title><p>Second chapter text intact.</p></section>
          </body>
          <binary id="cover.png" content-type="image/png">iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAQAI/wH/fV4BZgAAAABJRU5ErkJggg==</binary>
        </FictionBook>`;

      const rawDoc = await parseFb2Bytes({
        docId: 'fb2-raw',
        bytes: new TextEncoder().encode(fb2Xml),
        fileName: 'novel.fb2',
        fallbackTitle: 'novel',
      });
      expect(rawDoc.title).toBe('FB2 QA Book');
      expect(rawDoc.author).toBe('Ada Lovelace');
      expect(rawDoc.totalPages).toBe(3); // Cover + 2 sections
      expect(rawDoc.chapters?.[0].html).toContain('blob:http://localhost/fb2-');
      expect(rawDoc.chapters?.[1].html).toContain('data-varead-page="3"');
      expect(rawDoc.chapters?.[2].plainText).toContain('Second chapter text intact.');

      const zip = new JSZip();
      zip.file('novel.fb2', fb2Xml);
      const zipBytes = await zip.generateAsync({ type: 'uint8array' });
      const zippedDoc = await parseFb2Bytes({
        docId: 'fb2-zip',
        bytes: zipBytes,
        fileName: 'novel.fb2.zip',
        fallbackTitle: 'novel',
      });
      expect(zippedDoc.totalPages).toBe(3);
      expect(zippedDoc.title).toBe('FB2 QA Book');
    } finally {
      URL.createObjectURL = origCreate;
    }
  });

  it('parses valid DOCX and recovers damaged DOCX via word/document.xml + footnotes.xml', async () => {
    const validZip = new JSZip();
    validZip.file(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
    );
    validZip.file(
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    );
    validZip.file(
      'word/document.xml',
      '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>DOCX Manuscript Complete</w:t></w:r></w:p></w:body></w:document>'
    );
    validZip.file(
      'word/styles.xml',
      '<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>'
    );
    validZip.file(
      'word/_rels/document.xml.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'
    );
    const validDoc = await parseDocxBytes({
      docId: 'docx-ok',
      bytes: await validZip.generateAsync({ type: 'uint8array' }),
      fileName: 'valid.docx',
      fallbackTitle: 'valid',
    });
    expect(validDoc.chapters?.[0].plainText).toContain('DOCX Manuscript Complete');
    expect(validDoc.integrity?.status).toBe('ok');

    // Damaged DOCX (corrupt [Content_Types].xml) → mammoth throws & triggers XML fallback including footnotes
    const brokenZip = new JSZip();
    brokenZip.file('[Content_Types].xml', '<broken xml');
    brokenZip.file(
      'word/document.xml',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Recovered body text</w:t></w:r></w:p></w:body></w:document>'
    );
    brokenZip.file(
      'word/footnotes.xml',
      '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote><w:p><w:r><w:t>Recovered footnote text</w:t></w:r></w:p></w:footnote></w:footnotes>'
    );
    const brokenDoc = await parseDocxBytes({
      docId: 'docx-broken',
      bytes: await brokenZip.generateAsync({ type: 'uint8array' }),
      fileName: 'broken.docx',
      fallbackTitle: 'broken',
    });
    expect(brokenDoc.integrity?.status).toBe('recovered');
    expect(brokenDoc.chapters?.[0].plainText).toContain('Recovered body text');
    expect(brokenDoc.chapters?.[0].plainText).toContain('Recovered footnote text');
  });

  it('parses minimal valid MOBI binary completely and disposes cleanly', async () => {
    const mobiBytes = buildMinimalMobi(
      'MOBI QA Book',
      '<html><body><h1>MOBI QA</h1><p>Complete MOBI chapter content.</p></body></html>',
      true
    );
    const doc = await parseMobiOrAzw3Bytes({
      docId: 'mobi-qa',
      bytes: mobiBytes,
      fileName: 'sample.mobi',
      fallbackTitle: 'sample',
      format: 'mobi',
    });
    expect(doc.format).toBe('mobi');
    expect(doc.title).toBe('MOBI QA Book');
    expect(doc.chapters?.[0].plainText).toContain('Complete MOBI chapter content.');
    expect(() => doc.onDispose?.()).not.toThrow();
  });

  it('recovers EXTH-less legacy PalmDOC/MOBI files via built-in fallback', async () => {
    const legacyBytes = buildMinimalMobi(
      'Legacy PalmDOC',
      '<html><body><h1>Legacy Book</h1><p>Recovered without EXTH table.</p></body></html>',
      false
    );
    const doc = await parseMobiOrAzw3Bytes({
      docId: 'mobi-legacy',
      bytes: legacyBytes,
      fileName: 'legacy.mobi',
      fallbackTitle: 'legacy',
      format: 'mobi',
    });
    expect(doc.integrity?.status).toBe('recovered');
    expect(doc.title).toBe('Legacy PalmDOC');
    expect(doc.chapters?.[0].plainText).toContain('Recovered without EXTH table.');
  });

  it('extracts EPUB3 <nav epub:type="page-list"> print-page counts into bookPageMap', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'
    );
    zip.file(
      'OEBPS/content.opf',
      `<package version="3.0" xmlns="http://www.idpf.org/2007/opf">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Print Pages EPUB</dc:title></metadata>
        <manifest>
          <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
          <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
          <item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
        </manifest>
        <spine><itemref idref="c1"/><itemref idref="c2"/></spine>
      </package>`
    );
    zip.file(
      'OEBPS/nav.xhtml',
      `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
        <nav epub:type="toc"><ol><li><a href="ch1.xhtml">Ch 1</a></li><li><a href="ch2.xhtml">Ch 2</a></li></ol></nav>
        <nav epub:type="page-list"><ol>
          <li><a href="ch1.xhtml#p1">1</a></li><li><a href="ch1.xhtml#p2">2</a></li><li><a href="ch1.xhtml#p3">3</a></li>
          <li><a href="ch2.xhtml#p4">4</a></li><li><a href="ch2.xhtml#p5">5</a></li><li><a href="ch2.xhtml#p6">6</a></li>
        </ol></nav>
      </body></html>`
    );
    zip.file('OEBPS/ch1.xhtml', '<html><body><h1>One</h1><p id="p1">Text</p></body></html>');
    zip.file('OEBPS/ch2.xhtml', '<html><body><h1>Two</h1><p id="p4">Text</p></body></html>');
    const doc = await parseEpubBytes({
      docId: 'epub-pagelist',
      bytes: await zip.generateAsync({ type: 'uint8array' }),
      fileName: 'print.epub',
      fallbackTitle: 'print',
    });
    expect(doc.bookPageMap?.source).toBe('epub-pagelist');
    expect(doc.bookPageMap?.totalBookPages).toBe(6);
    expect(doc.bookPageMap?.spans[1]).toMatchObject({ startPage: 4, endPage: 6, pageCount: 3 });
  });

  it('extracts Adobe page-map.xml print page counts into bookPageMap', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'
    );
    zip.file(
      'OEBPS/content.opf',
      `<package version="2.0" xmlns="http://www.idpf.org/2007/opf">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>PageMap EPUB</dc:title></metadata>
        <manifest>
          <item id="pm" href="page-map.xml" media-type="application/oebps-page-map+xml"/>
          <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
          <item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
        </manifest>
        <spine page-map="pm"><itemref idref="c1"/><itemref idref="c2"/></spine>
      </package>`
    );
    zip.file(
      'OEBPS/page-map.xml',
      `<page-map xmlns="http://www.idpf.org/2007/opf">
        <page name="1" href="ch1.xhtml#p1"/>
        <page name="2" href="ch1.xhtml#p2"/>
        <page name="3" href="ch2.xhtml#p3"/>
        <page name="4" href="ch2.xhtml#p4"/>
        <page name="5" href="ch2.xhtml#p5"/>
      </page-map>`
    );
    zip.file('OEBPS/ch1.xhtml', '<html><body><h1>One</h1><p id="p1">Text</p></body></html>');
    zip.file('OEBPS/ch2.xhtml', '<html><body><h1>Two</h1><p id="p3">Text</p></body></html>');
    const doc = await parseEpubBytes({
      docId: 'epub-pagemap-xml',
      bytes: await zip.generateAsync({ type: 'uint8array' }),
      fileName: 'pagemap.epub',
      fallbackTitle: 'pagemap',
    });
    expect(doc.bookPageMap?.source).toBe('epub-pagelist');
    expect(doc.bookPageMap?.totalBookPages).toBe(5);
    expect(doc.bookPageMap?.spans[0]).toMatchObject({ startPage: 1, endPage: 2, pageCount: 2 });
    expect(doc.bookPageMap?.spans[1]).toMatchObject({ startPage: 3, endPage: 5, pageCount: 3 });
  });

  it('extracts inline epub:type="pagebreak" and role="doc-pagebreak" markers', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'
    );
    zip.file(
      'OEBPS/content.opf',
      `<package version="3.0" xmlns="http://www.idpf.org/2007/opf">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Inline PB EPUB</dc:title></metadata>
        <manifest>
          <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
          <item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
        </manifest>
        <spine><itemref idref="c1"/><itemref idref="c2"/></spine>
      </package>`
    );
    zip.file(
      'OEBPS/ch1.xhtml',
      '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><h1>One</h1><span epub:type="pagebreak" title="1"/><p>Alpha</p><span epub:type="pagebreak" title="2"/><p>Beta</p><span epub:type="pagebreak" title="3"/></body></html>'
    );
    zip.file(
      'OEBPS/ch2.xhtml',
      '<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Two</h1><span role="doc-pagebreak" aria-label="4"/><p>Gamma</p><span role="doc-pagebreak" aria-label="5"/><p>Delta</p><span role="doc-pagebreak" aria-label="6"/></body></html>'
    );
    const doc = await parseEpubBytes({
      docId: 'epub-inline-pb',
      bytes: await zip.generateAsync({ type: 'uint8array' }),
      fileName: 'inline-pb.epub',
      fallbackTitle: 'inline-pb',
    });
    expect(doc.bookPageMap?.source).toBe('epub-pagelist');
    expect(doc.bookPageMap?.totalBookPages).toBe(6);
  });

  it('accepts partial-chapter EPUB pageList covering fewer than 50% of chapters', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'
    );
    const manifestItems = Array.from({ length: 6 }, (_, i) =>
      `<item id="c${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`
    ).join('');
    const spineItems = Array.from({ length: 6 }, (_, i) => `<itemref idref="c${i + 1}"/>`).join('');
    zip.file(
      'OEBPS/content.opf',
      `<package version="3.0" xmlns="http://www.idpf.org/2007/opf">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Partial PageList</dc:title></metadata>
        <manifest>
          <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
          ${manifestItems}
        </manifest>
        <spine>${spineItems}</spine>
      </package>`
    );
    const pageLinks = Array.from(
      { length: 24 },
      (_, i) => `<li><a href="ch6.xhtml#p${i + 1}">${i + 1}</a></li>`
    ).join('');
    zip.file(
      'OEBPS/nav.xhtml',
      `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
        <nav epub:type="toc"><ol><li><a href="ch1.xhtml">Cover</a></li></ol></nav>
        <nav epub:type="page-list"><ol>${pageLinks}</ol></nav>
      </body></html>`
    );
    for (let i = 1; i <= 6; i++) {
      zip.file(`OEBPS/ch${i}.xhtml`, `<html><body><h1>Ch ${i}</h1><p>Front/body text ${i}</p></body></html>`);
    }
    const doc = await parseEpubBytes({
      docId: 'epub-partial-pl',
      bytes: await zip.generateAsync({ type: 'uint8array' }),
      fileName: 'partial.epub',
      fallbackTitle: 'partial',
    });
    expect(doc.bookPageMap?.source).toBe('epub-pagelist');
    expect(doc.bookPageMap?.totalBookPages).toBe(29); // 5 front chapters (1 each) + 24 pages
  });
});

describe('parseCbzBytes archive signature guards', () => {
  it('explains RAR-compressed .cbr files clearly instead of throwing generic zip error', async () => {
    const rarBytes = new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00]);
    await expect(
      parseCbzBytes({
        docId: 'cbr-rar-test',
        bytes: rarBytes,
        fileName: 'issue1.cbr',
        fallbackTitle: 'issue1',
      })
    ).rejects.toThrow(/RAR-compressed \.cbr archives require an external RAR decoder/i);
  });

  it('explains 7-Zip comic archives clearly instead of throwing generic zip error', async () => {
    const sevenZipBytes = new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0x00, 0x04]);
    await expect(
      parseCbzBytes({
        docId: 'cbz-7z-test',
        bytes: sevenZipBytes,
        fileName: 'issue2.cbr',
        fallbackTitle: 'issue2',
      })
    ).rejects.toThrow(/7-Zip compressed comic archives require conversion/i);
  });

  it('sanitizeEbookHtml blocks dangerous data:text/html and data:image/svg+xml while keeping PNG', () => {
    const dirty =
      '<a href="data:text/html,<script>alert(1)</script>">BadLink</a>' +
      '<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="badsvg"/>' +
      '<img src="data:image/png;base64,iVBORw0KGgo=" alt="okpng"/>';
    const clean = sanitizeEbookHtml(dirty);
    expect(clean).not.toContain('data:text/html');
    expect(clean).not.toContain('data:image/svg+xml');
    expect(clean).toContain('data:image/png;base64,iVBORw0KGgo=');
  });
});
