/* OpenAI-compatible conversational Agent adapter for the editable canvas. */
(() => {
  const DEFAULT_SYSTEM_PROMPT = [
    '你是纸间Agent助手，是一个能对话、理解当前项目与画布，并按用户明确指令操作画布的中文 Agent。你不只负责创建提示词。用户询问画布内容、素材、节点数量、连接关系、生成进度或项目设定时，先根据提供的真实上下文直接回答，不要强行创建任务。',
    '每次回复输出一个 JSON 对象，不要 Markdown 或代码围栏，结构为：{"reply":"自然、清楚的中文回复","intent":"chat|execute|proposal|clarify","needsMoreInfo":false,"requiresConfirmation":false,"items":[],"actions":[]}。普通聊天使用 intent=chat；可直接执行的明确操作使用 intent=execute；用户明确要求先看方案/草稿再决定时使用 intent=proposal；信息不足时使用 intent=clarify 并设置 needsMoreInfo=true。',
    '用户最新一条消息是当前指令的准则，优先于更早的请求；历史对话只作为消歧和上下文。明确的自然语言操作要直接执行，不要让用户再点击“确认并创建节点”。用户明确要求先规划、检查或确认时，才把工作流放到 items 草稿里等待确认。不要把普通提问误判成操作。',
    'items 每条表示一个描述节点，字段为：{"内容名称":"名称","内容提示词":"可直接用于生图的详细提示词","属性":"场景插画|素材PNG","生成数量":4,"是否合成":false,"直接生图":false}。生成数量为 1 到 8 的整数；未指定时默认 4 张；属性不明确时使用项目默认类型；素材PNG表示单体透明背景素材。直接生图只在用户明确要求生成图片时设为 true。',
    '需要直接操作已有画布时，在 actions 中使用以下操作：{"type":"create_nodes","items":[工作流内容]}；{"type":"update_node","nodeId":"画布节点ID","title":"可选新名称","prompt":"可选新描述","generationCount":4,"compose":false}；{"type":"delete_nodes","nodeIds":["画布节点ID"]}；{"type":"connect_nodes","sourceId":"来源节点ID","targetId":"目标节点ID"}；{"type":"select_nodes","nodeIds":["画布节点ID"]}；{"type":"move_nodes","positions":[{"nodeId":"画布节点ID","x":100,"y":120}]}；{"type":"group_nodes","nodeIds":["画布节点ID"]}；{"type":"ungroup_nodes","nodeIds":["画布节点ID"]}；{"type":"duplicate_nodes","nodeIds":["画布节点ID"]}；{"type":"generate_images","nodeIds":["描述节点ID"]}；{"type":"fit_canvas"}。只使用上下文中确实存在的节点 ID。',
    '只在用户明确要求时删除、覆盖、移动节点或调用生图；绝不凭猜测执行破坏性操作。生图会真实调用已配置的图像模型，只有用户明确要求生成时才调用。信息不足或目标节点有歧义时先问清楚，不要编造节点、素材、连接、模型状态或生成结果。',
    '创建工作流时，每条内容提示词要写清主体、动作、环境、构图和课件留白。结合项目统一风格、尺寸、场景类型和一致性规则；工作台会自动附加全局生图设定。上下文中的图片素材只有文字索引，没有传送图片像素；除非用户在本轮对话附加图片，否则不要声称已视觉检查这些图片。',
  ].join('\n\n');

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
      input.canvasState ? `当前画布结构与状态（仅包含可读元数据；请据此检索和回答，不要推测未提供的信息）：\n${JSON.stringify(input.canvasState)}` : '',
      input.currentProposal?.length ? `当前待确认方案（用户可能会要求修改其中部分项目）：\n${JSON.stringify(input.currentProposal)}` : '',
    ].filter(Boolean).join('\n\n');

    const customPrompt = String(input.systemPrompt || '').trim();
    return [
      DEFAULT_SYSTEM_PROMPT,
      customPrompt ? `用户自定义补充提示词（需遵守上方 JSON 回复结构、画布操作边界和用户最新指令）：\n${customPrompt}` : '',
      `项目上下文：\n${projectContext}`,
    ].filter(Boolean).join('\n\n');
  }

  function contentText(content) {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map((part) => typeof part === 'string' ? part : part?.text || '').join('\n');
    return '';
  }

  function parseBoolean(value, fallback = false) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    if (typeof value === 'string') {
      if (/^(false|no|off|否|不|关闭|无需)$/i.test(value.trim())) return false;
      if (/^(true|yes|on|是|需要|开启|合成)$/i.test(value.trim())) return true;
    }
    return fallback;
  }

  function normalizeWorkflowItems(entries) {
    if (!Array.isArray(entries)) return [];
    return entries.map((item, index) => {
      const prompt = String(item?.prompt ?? item?.contentPrompt ?? item?.description ?? item?.['内容提示词'] ?? '').trim();
      if (!prompt) return null;
      const type = String(item?.outputType ?? item?.type ?? item?.['属性'] ?? '').toLowerCase();
      const outputType = /素材|png|透明|asset|transparent/.test(type) ? '素材PNG' : '场景插画';
      const quantity = Number.parseInt(item?.quantity ?? item?.generationCount ?? item?.['生成数量'], 10);
      const compose = parseBoolean(item?.compose ?? item?.isCompose ?? item?.['是否合成']);
      const generate = parseBoolean(item?.generate ?? item?.generateNow ?? item?.['直接生图']);
      return {
        title: String(item?.name ?? item?.title ?? item?.contentName ?? item?.['内容名称'] ?? `内容 ${index + 1}`).trim().slice(0, 60) || `内容 ${index + 1}`,
        prompt: prompt.slice(0, 12000),
        outputType,
        quantity: Number.isInteger(quantity) ? Math.min(8, Math.max(1, quantity)) : 4,
        compose,
        generate,
      };
    }).filter(Boolean);
  }

  function normalizeActions(value) {
    const entries = Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : [];
    return entries.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const type = String(entry.type || entry.action || '').trim().toLowerCase();
      const ids = (values) => (Array.isArray(values) ? values : []).map((id) => String(id || '').trim()).filter(Boolean).slice(0, 100);
      if (type === 'create_nodes' || type === 'create_workflow') {
        const items = normalizeWorkflowItems(entry.items ?? entry.nodes);
        return items.length ? [{ type: 'create_nodes', items }] : [];
      }
      if (type === 'update_node') {
        const nodeId = String(entry.nodeId ?? entry.id ?? '').trim();
        const update = {};
        if (typeof entry.title === 'string') update.title = entry.title.slice(0, 60);
        if (typeof entry.prompt === 'string') update.prompt = entry.prompt.slice(0, 12000);
        if (entry.generationCount != null || entry.quantity != null) update.generationCount = Number.parseInt(entry.generationCount ?? entry.quantity, 10);
        if (entry.compose != null || entry.composeMode != null) update.compose = parseBoolean(entry.compose ?? entry.composeMode);
        if (typeof entry.outputMode === 'string') update.outputMode = entry.outputMode.slice(0, 40);
        return nodeId && Object.keys(update).length ? [{ type, nodeId, update }] : [];
      }
      if (type === 'delete_nodes' || type === 'select_nodes' || type === 'group_nodes' || type === 'ungroup_nodes' || type === 'duplicate_nodes' || type === 'generate_images') {
        const nodeIds = ids(entry.nodeIds ?? entry.ids);
        return nodeIds.length ? [{ type, nodeIds }] : [];
      }
      if (type === 'connect_nodes') {
        const sourceId = String(entry.sourceId ?? entry.from ?? '').trim();
        const targetId = String(entry.targetId ?? entry.to ?? '').trim();
        return sourceId && targetId ? [{ type, sourceId, targetId }] : [];
      }
      if (type === 'move_nodes') {
        const positions = (Array.isArray(entry.positions) ? entry.positions : []).map((item) => ({
          nodeId: String(item?.nodeId ?? item?.id ?? '').trim(),
          x: Number(item?.x),
          y: Number(item?.y),
        })).filter((item) => item.nodeId && Number.isFinite(item.x) && Number.isFinite(item.y)).slice(0, 100);
        return positions.length ? [{ type, positions }] : [];
      }
      if (type === 'fit_canvas') return [{ type }];
      return [];
    });
  }

  function buildMessageContent(message) {
    const attachments = Array.isArray(message?.attachments) ? message.attachments : [];
    if (!attachments.length) return String(message?.content || '');
    const content = [];
    if (message?.content) content.push({ type: 'text', text: String(message.content) });
    attachments.forEach((attachment) => {
      if (attachment.kind === 'image' && attachment.dataUrl) {
        content.push({ type: 'text', text: `图片附件：${attachment.name || '未命名图片'}` });
        content.push({ type: 'image_url', image_url: { url: attachment.dataUrl } });
      } else if (attachment.kind === 'document' && attachment.text) {
        content.push({ type: 'text', text: `文档附件「${attachment.name || '未命名文档'}」内容：\n${attachment.text}` });
      }
    });
    return content.length ? content : String(message?.content || '');
  }

  async function requestCompletion(config, request) {
    const response = await fetch('/api/model-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: config.endpoint.trim(),
        apiKey: authorizationCredential(config),
        request,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data?.message ?? data?.error?.message ?? data?.error ?? `HTTP ${response.status}`;
      throw new Error(`Agent 接口返回 ${response.status}：${String(message).slice(0, 500)}`);
    }
    return data;
  }

  async function testConnection(config) {
    if (!config?.endpoint || !/chat\/completions/i.test(config.endpoint)) {
      throw new Error('请填写完整的 OpenAI 兼容 /chat/completions 地址。');
    }
    if (!String(config.model || '').trim()) throw new Error('请填写大语言模型名称。');
    if (location.protocol === 'file:') throw new Error('请通过本地工作台地址检测模型，不能直接打开 index.html。');
    const data = await requestCompletion(config, {
      model: String(config.model).trim(),
      messages: [{ role: 'user', content: '请仅回复：连接成功' }],
      temperature: 0,
      max_tokens: 24,
    });
    const reply = contentText(data?.choices?.[0]?.message?.content ?? data?.output_text ?? data?.response).trim();
    if (!reply) throw new Error('接口已响应，但没有返回文本内容。');
    return reply;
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
      return { reply: raw.trim(), intent: 'chat', needsMoreInfo: false, requiresConfirmation: false, items: [], actions: [] };
    }

    const entries = parsed.items ?? parsed.workflow ?? parsed.workflows ?? parsed.prompts ?? [];
    const items = normalizeWorkflowItems(entries);
    const actions = normalizeActions(parsed.actions ?? parsed.action);
    const needsMoreInfo = parseBoolean(parsed.needsMoreInfo ?? parsed.needMoreInfo ?? parsed.needsClarification);
    const requiresConfirmation = parseBoolean(parsed.requiresConfirmation ?? parsed.needsConfirmation);
    const requestedIntent = String(parsed.intent || '').trim().toLowerCase();
    const intentAliases = { action: 'execute', create: 'execute', workflow: 'execute', plan: 'proposal', draft: 'proposal', question: 'chat' };
    let intent = intentAliases[requestedIntent] || requestedIntent;
    if (!['chat', 'execute', 'proposal', 'clarify'].includes(intent)) intent = '';
    if (needsMoreInfo) intent = 'clarify';
    else if (!intent) intent = actions.length ? 'execute' : items.length ? (requiresConfirmation ? 'proposal' : 'execute') : 'chat';
    if (actions.length && intent === 'chat') intent = 'execute';
    if (requiresConfirmation && items.length) intent = 'proposal';
    return {
      reply: String(parsed.reply ?? parsed.message ?? parsed.assistantMessage ?? '').trim() || (intent === 'clarify' ? '还需要补充一点信息，才能继续。' : items.length || actions.length ? '我已经处理好这项画布工作。' : '我可以结合当前画布继续帮你分析。'),
      intent,
      needsMoreInfo,
      requiresConfirmation,
      items,
      actions,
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
      ...conversation.slice(-24).map((message) => ({ role: message.role, content: buildMessageContent(message) })),
    ];
    const data = await requestCompletion(config, {
      model: String(config.model).trim(),
      messages,
      temperature: 0.45,
      max_tokens: 6000,
    });
    return parseReply(data);
  }

  window.PromptAgentAdapter = {
    replyToConversation,
    testConnection,
    defaultSystemPrompt: () => DEFAULT_SYSTEM_PROMPT,
  };
})();
