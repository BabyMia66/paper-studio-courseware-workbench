/* Local, browser-side readers for Prompt Agent image and document attachments. */
(() => {
  const MAX_FILE_BYTES = 15 * 1024 * 1024;
  const MAX_TEXT_CHARS = 60000;
  const SUPPORTED_TEXT = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'html', 'htm', 'xml', 'rtf']);
  const IMAGE_MIME_BY_EXTENSION = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif' };

  function extensionOf(name) {
    return String(name || '').split('.').pop().toLowerCase();
  }

  function readAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`无法读取图片「${file.name}」。`));
      reader.readAsDataURL(file);
    });
  }

  async function readSvgAsPng(file) {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error(`无法读取 SVG 图片「${file.name}」，请另存为 PNG 后添加。`));
        image.src = url;
      });
      const sourceWidth = image.naturalWidth || 1024;
      const sourceHeight = image.naturalHeight || 1024;
      const scale = Math.min(1, 2048 / Math.max(sourceWidth, sourceHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      const blob = await (await fetch(dataUrl)).blob();
      return { dataUrl, blob };
    } catch (error) {
      if (error?.message?.startsWith('无法读取 SVG')) throw error;
      throw new Error(`SVG 图片「${file.name}」无法转换，请另存为 PNG 后添加。`);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function decodeXmlText(xmlText) {
    const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
    if (xml.querySelector('parsererror')) return '';
    return xml.documentElement?.textContent?.replace(/\s+/g, ' ').trim() || '';
  }

  async function readBoundedStream(stream, limitBytes) {
    const reader = stream.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limitBytes) {
        await reader.cancel();
        throw new Error('文档解压后的内容过大，未能读取。');
      }
      chunks.push(value);
    }
    const result = new Uint8Array(size);
    let offset = 0;
    chunks.forEach((chunk) => { result.set(chunk, offset); offset += chunk.byteLength; });
    return result;
  }

  async function readZipEntries(file) {
    const buffer = await file.arrayBuffer();
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    const lowerBound = Math.max(0, bytes.length - 65557);
    let endRecord = -1;
    for (let offset = bytes.length - 22; offset >= lowerBound; offset -= 1) {
      if (view.getUint32(offset, true) === 0x06054b50) { endRecord = offset; break; }
    }
    if (endRecord < 0) throw new Error(`「${file.name}」不是可读取的 Office 文档。`);
    const entryCount = view.getUint16(endRecord + 10, true);
    let cursor = view.getUint32(endRecord + 16, true);
    const entries = new Map();
    let expandedSize = 0;
    for (let index = 0; index < entryCount && cursor + 46 <= bytes.length; index += 1) {
      if (view.getUint32(cursor, true) !== 0x02014b50) break;
      const method = view.getUint16(cursor + 10, true);
      const compressedSize = view.getUint32(cursor + 20, true);
      const uncompressedSize = view.getUint32(cursor + 24, true);
      const fileNameLength = view.getUint16(cursor + 28, true);
      const extraLength = view.getUint16(cursor + 30, true);
      const commentLength = view.getUint16(cursor + 32, true);
      const localOffset = view.getUint32(cursor + 42, true);
      const name = new TextDecoder().decode(bytes.slice(cursor + 46, cursor + 46 + fileNameLength));
      cursor += 46 + fileNameLength + extraLength + commentLength;
      if (name.endsWith('/') || localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) continue;
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = bytes.slice(dataStart, dataStart + compressedSize);
      expandedSize += uncompressedSize;
      if (uncompressedSize > 24 * 1024 * 1024 || expandedSize > 48 * 1024 * 1024) {
        throw new Error(`「${file.name}」解压后的内容过大，未能读取。`);
      }
      let content;
      if (method === 0) content = compressed;
      else if (method === 8 && typeof DecompressionStream === 'function') {
        try {
          const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
          content = await readBoundedStream(stream, Math.min(24 * 1024 * 1024, uncompressedSize || 24 * 1024 * 1024));
        } catch {
          throw new Error(`浏览器无法解压「${file.name}」，请另存为 PDF 或纯文本后添加。`);
        }
      } else {
        throw new Error(`「${file.name}」使用了当前浏览器不支持的压缩方式。`);
      }
      entries.set(name, new TextDecoder().decode(content));
    }
    return entries;
  }

  async function readDocx(file) {
    const entries = await readZipEntries(file);
    const parts = [...entries.entries()]
      .filter(([name]) => /^word\/(document|header\d*|footer\d*)\.xml$/i.test(name))
      .sort(([a], [b]) => a.localeCompare(b, 'en'))
      .map(([, xml]) => {
        const parsed = new DOMParser().parseFromString(xml, 'application/xml');
        const paragraphs = [...parsed.getElementsByTagNameNS('*', 'p')]
          .map((paragraph) => paragraph.textContent.replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        return paragraphs.join('\n') || decodeXmlText(xml);
      })
      .filter(Boolean);
    return parts.join('\n\n');
  }

  async function readPptx(file) {
    const entries = await readZipEntries(file);
    const slides = [...entries.entries()]
      .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort(([a], [b]) => Number(a.match(/slide(\d+)/i)?.[1] || 0) - Number(b.match(/slide(\d+)/i)?.[1] || 0));
    return slides.map(([name, xml], index) => {
      const parsed = new DOMParser().parseFromString(xml, 'application/xml');
      const textNodes = [...parsed.getElementsByTagNameNS('*', 't')].map((node) => node.textContent.trim()).filter(Boolean);
      return textNodes.length ? `第 ${index + 1} 页\n${textNodes.join(' ')}` : '';
    }).filter(Boolean).join('\n\n');
  }

  async function readXlsx(file) {
    const entries = await readZipEntries(file);
    const sharedXml = entries.get('xl/sharedStrings.xml') || '';
    const sharedDoc = sharedXml ? new DOMParser().parseFromString(sharedXml, 'application/xml') : null;
    const shared = sharedDoc ? [...sharedDoc.getElementsByTagNameNS('*', 'si')].map((item) => item.textContent || '') : [];
    const sheets = [...entries.entries()]
      .filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
      .sort(([a], [b]) => Number(a.match(/sheet(\d+)/i)?.[1] || 0) - Number(b.match(/sheet(\d+)/i)?.[1] || 0));
    return sheets.map(([name, xml], sheetIndex) => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const rows = [...doc.getElementsByTagNameNS('*', 'row')].map((row) => [...row.getElementsByTagNameNS('*', 'c')].map((cell) => {
        const value = cell.getElementsByTagNameNS('*', 'v')[0]?.textContent || '';
        if (cell.getAttribute('t') === 's') return shared[Number(value)] || '';
        if (cell.getAttribute('t') === 'inlineStr') return cell.getElementsByTagNameNS('*', 'is')[0]?.textContent || '';
        return value;
      }).join('\t')).filter((row) => row.trim());
      return rows.length ? `工作表 ${sheetIndex + 1}（${name.split('/').pop()}）\n${rows.join('\n')}` : '';
    }).filter(Boolean).join('\n\n');
  }

  function decodePdfLiteral(value) {
    const bytes = [];
    for (let index = 0; index < value.length; index += 1) {
      const char = value[index];
      if (char !== '\\') { bytes.push(value.charCodeAt(index) & 255); continue; }
      index += 1;
      if (index >= value.length) break;
      const escaped = value[index];
      const simple = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
      if (Object.hasOwn(simple, escaped)) bytes.push(simple[escaped]);
      else if (/[0-7]/.test(escaped)) {
        let octal = escaped;
        while (octal.length < 3 && /[0-7]/.test(value[index + 1] || '')) octal += value[++index];
        bytes.push(Number.parseInt(octal, 8));
      } else if (escaped === '\r' && value[index + 1] === '\n') index += 1;
      else if (escaped !== '\n' && escaped !== '\r') bytes.push(escaped.charCodeAt(0) & 255);
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      let text = '';
      for (let index = 2; index + 1 < bytes.length; index += 2) text += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
      return text;
    }
    return new TextDecoder('windows-1252').decode(new Uint8Array(bytes));
  }

  function decodePdfHex(bytes) {
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      let text = '';
      for (let index = 2; index + 1 < bytes.length; index += 2) text += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
      return text;
    }
    return new TextDecoder('windows-1252').decode(bytes);
  }

  function stringsFromPdfContent(content) {
    const text = [];
    const textBlocks = content.match(/BT[\s\S]*?ET/g) || [];
    for (const block of textBlocks) {
      for (let index = 0; index < block.length; index += 1) {
        if (block[index] === '(') {
          let depth = 1;
          let value = '';
          for (index += 1; index < block.length && depth; index += 1) {
            const char = block[index];
            if (char === '\\') { value += char + (block[++index] || ''); continue; }
            if (char === '(') depth += 1;
            if (char === ')') {
              depth -= 1;
              if (!depth) break;
            }
            value += char;
          }
          text.push(decodePdfLiteral(value));
        } else if (block[index] === '<' && block[index + 1] !== '<') {
          const end = block.indexOf('>', index + 1);
          if (end < 0) continue;
          const hex = block.slice(index + 1, end).replace(/\s/g, '');
          if (/^(?:[0-9a-f]{2})+$/i.test(hex)) {
            const bytes = Uint8Array.from(hex.match(/../g).map((pair) => Number.parseInt(pair, 16)));
            text.push(decodePdfHex(bytes));
          }
          index = end;
        }
      }
    }
    return text.map((part) => part.trim()).filter(Boolean).join(' ');
  }

  async function inflatePdfStream(bytes) {
    if (typeof DecompressionStream !== 'function') return '';
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
      return new TextDecoder('latin1').decode(await readBoundedStream(stream, 24 * 1024 * 1024));
    } catch { return ''; }
  }

  async function readPdf(file) {
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const raw = new TextDecoder('latin1').decode(rawBytes);
    const chunks = [];
    const streamPattern = /stream\r?\n/g;
    let match;
    while ((match = streamPattern.exec(raw))) {
      const end = raw.indexOf('endstream', streamPattern.lastIndex);
      if (end < 0) break;
      const dictionary = raw.slice(Math.max(0, raw.lastIndexOf('obj', match.index)), match.index);
      const start = match.index + match[0].length;
      let bytes = rawBytes.slice(start, end);
      while (bytes.length && [10, 13].includes(bytes[bytes.length - 1])) bytes = bytes.slice(0, -1);
      const content = /FlateDecode/.test(dictionary) ? await inflatePdfStream(bytes) : new TextDecoder('latin1').decode(bytes);
      if (content) chunks.push(stringsFromPdfContent(content));
      streamPattern.lastIndex = end + 9;
    }
    return chunks.filter(Boolean).join('\n');
  }

  async function readDocument(file) {
    if (file.size > MAX_FILE_BYTES) throw new Error(`「${file.name}」超过 15 MB，请压缩后再添加。`);
    const extension = extensionOf(file.name);
    const extensionMime = Object.prototype.hasOwnProperty.call(IMAGE_MIME_BY_EXTENSION, extension) ? IMAGE_MIME_BY_EXTENSION[extension] : '';
    if (extension === 'svg') {
      const converted = await readSvgAsPng(file);
      return { kind: 'image', name: file.name, mimeType: 'image/png', dataUrl: converted.dataUrl, blob: converted.blob, size: converted.blob.size };
    }
    if (file.type.startsWith('image/') || extensionMime) {
      return { kind: 'image', name: file.name, mimeType: file.type.startsWith('image/') ? file.type : extensionMime, dataUrl: await readAsDataUrl(file) };
    }

    let text = '';
    if (SUPPORTED_TEXT.has(extension)) {
      text = await file.text();
      if (extension === 'html' || extension === 'htm') {
        const doc = new DOMParser().parseFromString(text, 'text/html');
        doc.querySelectorAll('script,style,noscript').forEach((node) => node.remove());
        text = doc.body?.innerText || doc.body?.textContent || '';
      } else if (extension === 'rtf') {
        text = text.replace(/\\'[0-9a-f]{2}/gi, ' ').replace(/\\[a-z]+-?\d* ?/gi, ' ').replace(/[{}]/g, ' ').replace(/\\\\/g, '\\');
      }
    } else if (extension === 'docx') text = await readDocx(file);
    else if (extension === 'pptx') text = await readPptx(file);
    else if (extension === 'xlsx') text = await readXlsx(file);
    else if (extension === 'pdf') text = await readPdf(file);
    else throw new Error(`暂不支持「.${extension || '未知'}」文件。支持图片、PDF、DOCX、PPTX、XLSX、TXT、MD、CSV、TSV、JSON、HTML、XML 和 RTF。`);

    text = String(text || '').replace(/\u0000/g, '').trim();
    if (!text) throw new Error(`没有从「${file.name}」提取到文字。若这是扫描版 PDF，请将页面截图作为图片添加。`);
    const truncated = text.length > MAX_TEXT_CHARS;
    return {
      kind: 'document',
      name: file.name,
      mimeType: file.type || 'text/plain',
      text: text.slice(0, MAX_TEXT_CHARS),
      truncated,
    };
  }

  window.PromptAgentAttachments = { readDocument, MAX_FILE_BYTES, MAX_TEXT_CHARS };
})();
