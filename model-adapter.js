/*
 * Image model adapter
 * -------------------
 * Edit buildRequest() and parseResponse() to match your provider's API.
 * The UI passes prompt and references ({ title, role, image: URL or data URL }).
 * Keep provider-specific request/response logic in this file.
 */

(() => {
  async function generateImage(input, config) {
    if (!config?.endpoint) throw new Error('请先在左下角配置模型接口，再生成图片。');
    return sendImageRequest(input, config);
  }

  async function removeBackground(input, config) {
    if (!config?.endpoint) {
      throw new Error('请先配置支持图像编辑或抠图的模型接口。');
    }
    return sendImageRequest({ ...input, operation: 'remove_background' }, config);
  }

  async function listModels(config) {
    if (!config?.endpoint) throw new Error('请先填写接口地址。');
    const response = await fetch('/api/model-catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: config.endpoint, apiKey: authorizationCredential(config) }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.message ?? data.error?.message ?? data.error ?? `HTTP ${response.status}`;
      throw new Error(String(message));
    }
    const entries = Array.isArray(data?.data) ? data.data
      : Array.isArray(data?.models) ? data.models
        : Array.isArray(data?.items) ? data.items
          : [];
    return [...new Set(entries.map((item) => typeof item === 'string' ? item : item?.id ?? item?.name ?? item?.model).filter(Boolean))];
  }

  function authorizationCredential(config) {
    if (config?.appId !== undefined || config?.appKey !== undefined) {
      const appId = String(config.appId || '').trim();
      const appKey = String(config.appKey || '').trim();
      if (!appId || !appKey) throw new Error('请分别填写 TAL MLOps App ID 和 App Key。');
      return `${appId}:${appKey}`;
    }
    const credential = String(config?.apiKey || '').trim().replace(/^Bearer\s+/i, '');
    if (!credential) throw new Error('请填写 TAL MLOps App ID 和 App Key。');
    return credential;
  }

  async function sendImageRequest(input, config) {
    if (location.protocol === 'file:') {
      throw new Error('请先运行 run-local.command，再通过本地网页使用模型接口。');
    }

    const response = await fetch('/api/model-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: config.endpoint,
        apiKey: authorizationCredential(config),
        request: buildRequest(input, config),
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      let message = body;
      try {
        const data = JSON.parse(body);
        message = data.message ?? data.error?.message ?? data.error ?? body;
      } catch {}
      throw new Error(`模型接口返回 ${response.status}${message ? `：${message.slice(0, 180)}` : ''}`);
    }

    return parseResponse(await response.json());
  }

  // TAL MLOps exposes models through both chat/completions and
  // images/generations. Keep request formatting here so it remains editable.
  function buildRequest({ prompt, projectStyle = '', references = [], aspectRatio = '1:1' }, config) {
    // Normalize Unicode dashes (e.g. en dash U+2013) and zero-width chars that
    // look like a hyphen in the UI but make the gateway report "model not found".
    const model = String(config.model || '').trim()
      .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-')
      .replace(/[\u200B\uFEFF]/g, '');
    const candidateReferences = references
      .map((reference) => typeof reference === 'string' ? { image: reference } : reference)
      .filter((reference) => typeof (reference?.image ?? reference?.imageUrl ?? reference?.url) === 'string')
      .map((reference) => ({
        kind: reference.kind || '',
        title: reference.title || '连接的参考图',
        role: reference.role || '参考图',
        image: reference.image ?? reference.imageUrl ?? reference.url,
      }));
    const requestPrompt = withProjectStyle(prompt, projectStyle);

    if (/chat\/completions/i.test(String(config.endpoint || ''))) {
      if (candidateReferences.some(({ image }) => /^data:image\/svg\+xml/i.test(image))) {
        throw new Error('参考图 SVG 尚未转换成标准图片。请将 SVG 转为 PNG 后重新连接。');
      }
      const content = [{ type: 'text', text: requestPrompt }];
      candidateReferences.forEach((reference, index) => {
        content.push({ type: 'text', text: `\n参考素材 ${index + 1}「${reference.title}」用途：${reference.role}` });
        content.push({ type: 'image_url', image_url: { url: reference.image } });
      });
      return {
        model,
        messages: [{ role: 'user', content }],
        modalities: ['text', 'image'],
        image_config: { aspect_ratio: aspectRatio, image_size: '1K' },
        extra_body: {
          aspect_ratio: aspectRatio,
          generation_config: {
            responseModalities: ['IMAGE'],
            imageConfig: { aspectRatio, imageSize: '1K' },
          },
        },
      };
    }

    const request = { model, prompt: requestPrompt };
    // Pass local pasted/uploaded images as data URLs and remote assets as URLs.
    // TAL's image_urls contract varies by model; the adapter can be adjusted if
    // a deployment requires hosting local images and rejects data URLs.
    const imageUrls = candidateReferences.map(({ image }) => image);
    const unsupportedImages = imageUrls.filter((image) => !/^https?:\/\//i.test(image) && !/^data:image\/(png|jpeg|webp|gif);base64,/i.test(image));
    if (unsupportedImages.length) throw new Error('有连接的图片格式无法直接发送。请将图片转换为 PNG、JPEG、WebP 或 GIF 后重试。');

    request.extra_body = { aspect_ratio: aspectRatio };
    if (/v30/i.test(model)) request.size = sizeForAspectRatio(aspectRatio);
    if (imageUrls.length) {
      request.image_urls = imageUrls;
      const controlnetArgs = candidateReferences.flatMap((reference, binaryDataIndex) => {
        if (reference.kind === 'style-reference') return [];
        return [{
          type: 'canny',
          strength: 0.5,
          binary_data_index: binaryDataIndex,
        }];
      });
      if (controlnetArgs.length) request.extra_body = { ...request.extra_body, controlnet_args: controlnetArgs };
    } else if (/v30/i.test(model)) {
      request.seed = -1;
      request.extra_body = {
        ...request.extra_body,
        use_pre_llm: true,
        logo_info: { add_logo: true },
        scale: 2.5,
      };
    }

    return request;
  }

  function withProjectStyle(prompt, projectStyle) {
    const description = String(prompt || '').trim();
    const style = String(projectStyle || '').trim();
    if (!style) return description;
    if (description.includes(style)) {
      return `${description}\n\n请严格遵循以上项目统一视觉风格，确保生成结果与整个课件保持一致。`;
    }
    return [
      description,
      `【项目统一风格，本次生成必须遵循】\n${style}`,
      '请在满足画面描述、参考图用途和构图要求的同时，严格保持上述项目统一视觉风格。',
    ].filter(Boolean).join('\n\n');
  }

  function sizeForAspectRatio(aspectRatio) {
    return ({ '4:3': '1024x768', '16:9': '1024x576', '1:1': '1024x1024', '3:4': '768x1024' })[aspectRatio] || '1024x1024';
  }

  // Accept image URLs/base64 from both image and chat-completions responses.
  function parseResponse(data) {
    const imageUrl = findImage(data);
    if (imageUrl) return { imageUrl, raw: data };

    if (Array.isArray(data?.choices) && data.choices.length) {
      const message = data.choices[0]?.message ?? {};
      const fields = Object.keys(message).join(', ') || '无';
      const contentType = Array.isArray(message.content) ? '图片/文本片段数组' : typeof message.content;
      throw new Error(`接口已响应，但未找到图片数据。message 字段：${fields}；content 类型：${contentType}。请检查模型是否启用了图片输出，或在 model-adapter.js 的 parseResponse() 中映射实际图片字段。`);
    }

    throw new Error('接口已响应，但没有识别到图片 URL 或 base64 图片数据。请在 model-adapter.js 的 parseResponse() 中映射模型实际返回格式。');
  }

  function findImage(value, mime = 'image/png', depth = 0) {
    if (depth > 7 || value == null) return null;
    if (typeof value === 'string') return extractImage(value, mime);
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = findImage(item, mime, depth + 1);
        if (found) return found;
      }
      return null;
    }
    if (typeof value !== 'object') return null;

    const inline = value.inlineData ?? value.inline_data;
    if (inline?.data) {
      const inlineMime = inline.mimeType ?? inline.mime_type ?? mime;
      return String(inline.data).startsWith('data:') ? inline.data : `data:${inlineMime};base64,${inline.data}`;
    }
    const directMime = value.mimeType ?? value.mime_type ?? value.content_type ?? mime;
    for (const key of ['imageUrl', 'image_url', 'url', 'b64_json', 'base64', 'image']) {
      if (value[key] != null) {
        const found = findImage(value[key], directMime, depth + 1);
        if (found) return found;
      }
    }
    for (const key of ['images', 'content', 'parts', 'choices', 'candidates', 'output', 'result', 'data', 'message']) {
      if (value[key] != null) {
        const found = findImage(value[key], directMime, depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  function extractImage(content, mime = 'image/png') {
    const text = String(content || '').trim();
    if (/^data:image\//i.test(text)) return text;

    // Markdown image: ![alt](url)
    const markdown = text.match(/!\[[^\]]*\]\((https?:\/\/[^\s)]+|data:image\/[^\s)]+)\)/i);
    if (markdown) return markdown[1];

    // Raw base64 returned in an image-only message.
    if (/^[A-Za-z0-9+/]{256,}={0,2}$/.test(text)) return `data:${mime};base64,${text}`;

    // JSON-wrapped image: {"image_url": "https://..."} or {"url": "..."}
    try {
      const parsed = JSON.parse(text);
      const found = findImage(parsed, mime, 1);
      if (found) return found;
    } catch {}

    const plain = text.match(/https?:\/\/[^\s"'<>]+/i);
    return plain ? plain[0] : null;
  }

  window.ModelAdapter = { generateImage, removeBackground, listModels };
})();
