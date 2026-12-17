/* OpenAI-compatible chat adapter for planning editable canvas workflows. */
(() => {
  function authorizationCredential(config) {
    const appId = String(config?.appId || '').trim();
    const appKey = String(config?.appKey || '').trim();
    if (appId || appKey) {
      if (!appId || !appKey) throw new Error('请同时填写 Agent 的 App ID 和 App Key。');
      return `${appId}:${appKey}`;
    }
    const apiKey = String(config?.apiKey || '').trim().replace(/^Bearer\s+/i, '');
    if (!apiKey) throw new Error('请先在侧栏配置大语言模型接口。');
    return apiKey;
  }

  function buildSystemMessage(input) {
    const projectContext = [
      `当前项目：${input.projectName}`,
      input.projectBrief ? `项目简介：${input.projectBrief}` : '',
      input.style ? `统一视觉风格：${input.style}` : '',
      input.consistencyRules ? `角色与素材一致性规则：${input.consistencyRules}` : '',
      `默认画幅：${input.aspectRatio}；项目默认输出类型：${input.outputMode}。`,
      input.references?.length ? `项目素材索引（只提供文字名称和用途，不代表已把图像发给你）：\n${input.references.map((item, index) => `${index + 1}. ${item.title}：${item.role}`).join('\n')}` : '当前项目暂无参考素材索引。',
      input.existingPrompts?.length ? `画布已有描述，请尽量避免重复：\n${input.existingPrompts.map((item, index) => `${index + 1}. ${item.title}：${item.prompt}`).join('\n')}` : '',
      input.currentProposal?.length ? `当前待确认方案（用户可能会要求修改其中部分项目）：\n${JSON.stringify(input.currentProposal)}` : '',
    ].filter(Boolean).join('\n\n');

    return [
      '你是课件素材工作流助手。通过多轮中文对话理解用户要制作的内容，并把需求整理成可在节点画布上继续编辑的工作流方案。',
      '每次回复只能输出一个 JSON 对象，不要 Markdown 或代码围栏，字段格式为：{"reply":"面向用户的简短自然语言回复","needsMoreInfo":false,"items":[{"内容名称":"内容名称","内容提示词":"可直接用于图片生成的详细内容提示词","属性":"场景插画","生成数量":4,"是否合成":false}]}。',
      'items 中每条对应一个独立画布描述节点。outputType 只能是“场景插画”或“素材PNG”；素材PNG表示单体、透明背景的可复用素材。quantity 为 1 到 8 的整数，compose 为布尔值，表示该节点是否启用多图合成。',
      '用户没有指定张数时默认 4；没有明确要求合成时 compose 为 false；输出类型不明确时优先采用项目默认类型，并映射成场景插画或素材PNG。',
      '如果缺少会导致方案无法成立的关键信息，可以先提出简短澄清问题，并返回 needsMoreInfo=true、items=[]。否则直接给出完整方案，在 reply 中列出内容名称、类型、张数和合成状态，请用户确认或继续修改。',
      '提示词要写清主体、动作、环境、构图和课件留白。将项目统一风格与一致性规则考虑在内，但不要原样重复整段全局风格；生图时应用由工作台负责。只规划工作流，不调用生图，也不声称已连接参考图片。',
      `项目上下文：\n${projectContext}`,
    ].join('\n\n');
  }

  function contentText(content) {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map((part) => typeof part === 'string' ? part : part?.text || '').join('\n');
    return '';
  }

  function parseReply(data) {
    const raw = contentText(data?.choices?.[0]?.message?.content ?? data?.output_text ?? data?.response);
    if (!raw.trim()) throw new Error('Agent 接口已响应，但没有返回对话内容。');
    let parsed;
    const candidates = [raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')];
    const objectStart = raw.indexOf('{');
    const objectEnd = raw.lastIndexOf('}');
    if (objectStart >= 0 && objectEnd > objectStart) candidates.push(raw.slice(objectStart, objectEnd + 1));
    for (const candidate of candidates) {
      try { parsed = JSON.parse(candidate); break; } catch {}
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Agent 返回格式无法识别，请确认文本模型支持 chat/completions 并按工作流 JSON 格式回复。');
    }

    const entries = parsed.items ?? parsed.workflow ?? parsed.workflows ?? parsed.prompts ?? [];
    if (!Array.isArray(entries)) throw new Error('Agent 返回的工作流方案不是列表格式。');
    const items = entries.map((item, index) => {
      const prompt = String(item?.prompt ?? item?.contentPrompt ?? item?.description ?? item?.['内容提示词'] ?? '').trim();
      if (!prompt) return null;
      const type = String(item?.outputType ?? item?.type ?? item?.['属性'] ?? '').toLowerCase();
      const outputType = /素材|png|透明|asset|transparent/.test(type) ? '素材PNG' : '场景插画';
      const quantity = Number.parseInt(item?.quantity ?? item?.generationCount ?? item?.['生成数量'], 10);
      const composeValue = item?.compose ?? item?.isCompose ?? item?.['是否合成'];
      const compose = typeof composeValue === 'string'
        ? /^(是|true|yes|需要|合成)$/i.test(composeValue.trim())
        : Boolean(composeValue);
      return {
        title: String(item?.name ?? item?.title ?? item?.contentName ?? item?.['内容名称'] ?? `内容 ${index + 1}`).trim().slice(0, 60) || `内容 ${index + 1}`,
        prompt: prompt.slice(0, 12000),
        outputType,
        quantity: Number.isInteger(quantity) ? Math.min(8, Math.max(1, quantity)) : 4,
        compose,
      };
    }).filter(Boolean);
    const needsMoreInfo = Boolean(parsed.needsMoreInfo ?? parsed.needMoreInfo ?? parsed.needsClarification);
    if (!items.length && !needsMoreInfo) throw new Error('Agent 没有返回可创建的工作流内容，请补充描述后重试。');
    return {
      reply: String(parsed.reply ?? parsed.message ?? parsed.assistantMessage ?? '').trim() || (needsMoreInfo ? '还需要补充一点信息，才能整理完整方案。' : '我已整理好工作流方案，请检查后确认。'),
      needsMoreInfo,
      items,
    };
  }

  async function replyToConversation(input, conversation, config) {
    if (!config?.endpoint || !/chat\/completions/i.test(config.endpoint)) {
      throw new Error('请先在侧栏配置完整的 OpenAI 兼容 /chat/completions 地址。');
    }
    if (!String(config.model || '').trim()) throw new Error('请填写大语言模型名称。');
    if (location.protocol === 'file:') throw new Error('请通过本地工作台地址使用 Agent，不能直接打开 index.html。');
    const messages = [
      { role: 'system', content: buildSystemMessage(input) },
      ...conversation.slice(-24).map((message) => ({ role: message.role, content: message.content })),
    ];
    const response = await fetch('/api/model-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: config.endpoint.trim(),
        apiKey: authorizationCredential(config),
        request: {
          model: String(config.model).trim(),
          messages,
          temperature: 0.45,
          max_tokens: 6000,
        },
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data?.message ?? data?.error?.message ?? data?.error ?? `HTTP ${response.status}`;
      throw new Error(`Agent 接口返回 ${response.status}：${String(message).slice(0, 500)}`);
    }
    return parseReply(data);
  }

  window.PromptAgentAdapter = { replyToConversation };
})();
