const STORAGE_KEY = 'paper-studio-v1';
const GENERATION_COUNT_STORAGE_KEY = 'paper-studio-generation-count-v1';
const PROMPT_AGENT_STORAGE_KEY = 'paper-studio-prompt-agent-v1';
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'paper-studio-sidebar-collapsed-v1';
const CANVAS_COLOR_STORAGE_KEY = 'paper-studio-canvas-color-v1';
const DEFAULT_CANVAS_COLOR = '#f0f0ed';
const DEFAULT_GENERATION_COUNT = 4;
const MAX_GENERATION_COUNT = 8;
const MEDIA_DATABASE_NAME = 'paper-studio-local-media';
const MEDIA_STORE_NAME = 'assets';
const LEGACY_DEFAULT_STYLE = '清亮蓝天、暖橙色砂岩、圆润 3D 质感';
const DEFAULT_SAMPLE_PROMPT = '让参考图中的风筝在天空中飞，完整保留风筝的造型和图案。天空参考图二，只参考天空颜色与云层。画面采用本项目统一的 3D 质感，风筝放在画面偏左上方，右侧留出讲解文字的位置。';
const DEFAULT_STYLE = '轻松友好的美国西部课件插画风格，采用圆润细腻的 3D 卡通质感与柔和日光；以清亮蓝灰天空、暖橙和赭色砂岩、低饱和自然色为主，材质干净、轮廓清晰、细节适度，适合课堂讲解。避免写实恐怖、过强明暗对比、杂乱背景和画面文字。';

function normalizeGenerationCount(value) {
  const count = Number.parseInt(value, 10);
  return Number.isInteger(count) && count >= 1 && count <= MAX_GENERATION_COUNT
    ? count
    : DEFAULT_GENERATION_COUNT;
}

function loadGenerationCount() {
  try { return normalizeGenerationCount(localStorage.getItem(GENERATION_COUNT_STORAGE_KEY)); }
  catch { return DEFAULT_GENERATION_COUNT; }
}

function loadCanvasColor() {
  try {
    const saved = localStorage.getItem(CANVAS_COLOR_STORAGE_KEY) || '';
    return /^#[0-9a-f]{6}$/i.test(saved) ? saved : DEFAULT_CANVAS_COLOR;
  } catch { return DEFAULT_CANVAS_COLOR; }
}

function normalizePromptAgentConfig(config = {}) {
  return {
    endpoint: String(config?.endpoint || ''),
    model: String(config?.model || ''),
    apiKey: String(config?.apiKey || ''),
    appId: String(config?.appId || ''),
    appKey: String(config?.appKey || ''),
  };
}

function loadPromptAgentStore() {
  try {
    const saved = JSON.parse(localStorage.getItem(PROMPT_AGENT_STORAGE_KEY) || 'null');
    const projects = {};
    if (saved?.projects && typeof saved.projects === 'object') {
      Object.entries(saved.projects).forEach(([projectId, item]) => {
        if (!item || typeof item !== 'object') return;
        projects[projectId] = {
          goal: String(item.goal || ''),
          count: [2, 3, 4, 5, 6, 8].includes(Number(item.count)) ? Number(item.count) : 4,
          variation: String(item.variation || ''),
          composerText: String(item.composerText || ''),
          composerAttachments: Array.isArray(item.composerAttachments) ? item.composerAttachments.filter((attachment) => attachment && ['image', 'document'].includes(attachment.kind)).map((attachment) => ({
            kind: attachment.kind,
            name: String(attachment.name || '附件'),
            mimeType: String(attachment.mimeType || ''),
            assetKey: attachment.kind === 'image' ? String(attachment.assetKey || '') : '',
            text: attachment.kind === 'document' ? String(attachment.text || '').slice(0, 60000) : '',
            size: Number(attachment.size) || 0,
            truncated: Boolean(attachment.truncated),
          })) : [],
          messages: Array.isArray(item.messages) ? item.messages.filter((message) => message && ['user', 'assistant'].includes(message.role) && typeof message.content === 'string').map((message) => ({
            id: String(message.id || makeId('agent-message')),
            role: message.role,
            content: message.content,
            isError: Boolean(message.isError),
            attachments: Array.isArray(message.attachments) ? message.attachments.filter((attachment) => attachment && ['image', 'document'].includes(attachment.kind)).map((attachment) => ({
              kind: attachment.kind,
              name: String(attachment.name || '附件'),
              mimeType: String(attachment.mimeType || ''),
              assetKey: attachment.kind === 'image' ? String(attachment.assetKey || '') : '',
              text: attachment.kind === 'document' ? String(attachment.text || '').slice(0, 60000) : '',
              size: Number(attachment.size) || 0,
              truncated: Boolean(attachment.truncated),
            })) : [],
          })) : [],
          proposalRead: Boolean(item.proposalRead),
          readErrorMessageId: String(item.readErrorMessageId || ''),
          proposal: Array.isArray(item.proposal) ? item.proposal.filter((entry) => entry && typeof (entry.prompt || entry.contentPrompt) === 'string').map((entry, index) => ({
            id: String(entry.id || `proposal-${index + 1}`),
            title: String(entry.title || entry.name || `内容 ${index + 1}`),
            prompt: String(entry.prompt || entry.contentPrompt || ''),
            outputType: entry.outputType === '素材PNG' ? '素材PNG' : '场景插画',
            quantity: normalizeGenerationCount(entry.quantity ?? entry.generationCount ?? item.count),
            compose: Boolean(entry.compose ?? entry.isCompose),
          })) : [],
          drafts: Array.isArray(item.drafts) ? item.drafts.filter((draft) => draft && typeof draft.prompt === 'string').map((draft, index) => ({
            id: String(draft.id || `draft-${index + 1}`),
            title: String(draft.title || `场景 ${index + 1}`),
            prompt: draft.prompt,
          })) : [],
        };
        if (!Array.isArray(item.proposal) && projects[projectId].drafts.length) {
          projects[projectId].proposal = projects[projectId].drafts.map((draft, index) => ({
            id: draft.id || `proposal-legacy-${index + 1}`,
            title: draft.title,
            prompt: draft.prompt,
            outputType: '场景插画',
            quantity: projects[projectId].count,
            compose: false,
          }));
        }
      });
    }
    return {
      config: normalizePromptAgentConfig(saved?.config),
      systemPrompt: typeof saved?.systemPrompt === 'string'
        ? saved.systemPrompt
        : '',
      projects,
    };
  } catch {
    return { config: normalizePromptAgentConfig(), systemPrompt: '', projects: {} };
  }
}

let generationCount = loadGenerationCount();
let canvasColor = loadCanvasColor();

const icon = (name) => {
  const paths = {
    image: '<rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="7.5" cy="8" r="1.2"/><path d="m5 14 3.3-3 2.4 2 2.1-2 2.2 3"/>',
    text: '<path d="M4 5V3h12v2M10 3v14M7 17h6"/>',
    spark: '<path d="m10 2 1.5 5.5L17 9l-5.5 1.5L10 16l-1.5-5.5L3 9l5.5-1.5L10 2Z"/>',
    copy: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/>',
    download: '<path d="M10 3v9m0 0 3-3m-3 3L7 9M4 14v3h12v-3"/>',
    check: '<path d="m4 10 4 4 8-8"/>',
    cut: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="14" r="2.5"/><path d="m8 8 8 8M8 12l8-8"/>',
    trash: '<path d="M4 6h12M8 6V4h4v2m2 0-.7 10H6.7L6 6m2.5 3v4m3-4v4"/>',
    history: '<path d="M3 10a7 7 0 1 0 2-5l-2 2M3 3v4h4M10 6v4l3 2"/>',
    layers: '<path d="m10 3 7 4-7 4-7-4 7-4ZM3 10l7 4 7-4M3 13l7 4 7-4"/>',
  };
  return `<svg class="icon" viewBox="0 0 20 20" aria-hidden="true">${paths[name] ?? paths.spark}</svg>`;
};

const defaults = {
  project: '西部世界课件',
  projectBrief: '围绕西部自然地貌、牧场生活与户外探索制作轻松易懂的课堂插画素材，适合放入课件讲解。',
  style: DEFAULT_STYLE,
  styleReference: null,
  styleReferences: [],
  consistencyRules: '同一角色在不同画面中保持脸型、服装、帽子、配色和体型一致；重复出现的风筝、马匹、植物与道具保持造型和材质一致。延续暖橙砂岩、蓝灰天空与柔和日光；主体清楚完整，构图简洁，并为课件标题或讲解文字留出干净空间。除非描述明确要求，图片中不生成文字、标识或水印。',
  aspectRatio: '4:3',
  outputMode: '场景插画',
  nodes: [],
  edges: [],
  templates: getDefaultTemplates(),
  selectedId: '',
  selectedIds: [],
  groups: [],
  canvasCamera: null,
  generations: [],
};

function normalizeModelConfig(config = {}) {
  if (!config || typeof config !== 'object') config = {};
  const legacyCredential = String(config.apiKey || '').trim().replace(/^Bearer\s+/i, '');
  const separator = legacyCredential.indexOf(':');
  return {
    endpoint: config.endpoint || '',
    model: config.model || '',
    appId: config.appId ?? (separator >= 0 ? legacyCredential.slice(0, separator).trim() : ''),
    appKey: config.appKey ?? (separator >= 0 ? legacyCredential.slice(separator + 1).trim() : legacyCredential),
  };
}

function normalizeStyleReference(reference) {
  if (!reference || typeof reference !== 'object') return null;
  const src = typeof reference.src === 'string' ? reference.src : '';
  const assetKey = typeof reference.assetKey === 'string' ? reference.assetKey : '';
  if (!src && !assetKey) return null;
  return {
    ...reference,
    id: String(reference.id || makeId('style-reference')),
    title: String(reference.title || '生图风格参考图'),
    src,
    assetKey,
  };
}

function normalizeStyleReferences(references, legacyReference = null) {
  const source = Array.isArray(references) ? references : (legacyReference ? [legacyReference] : []);
  return source.map(normalizeStyleReference).filter(Boolean).slice(0, 9);
}

function normalizeTemplates(templates) {
  return (Array.isArray(templates) ? templates : [])
    .filter((template) => template && typeof template.id === 'string' && typeof template.name === 'string' && typeof template.text === 'string')
    .map((template) => ({
      ...template,
      name: String(template.name),
      category: String(template.category || getDefaultTemplateCategory(template)),
      detail: String(template.detail || ''),
      text: String(template.text),
    }));
}

function mergeTemplateCollections(collections) {
  const merged = new Map();
  collections.flatMap((items) => normalizeTemplates(items)).forEach((template) => {
    const existing = merged.get(template.id);
    if (!existing) {
      merged.set(template.id, template);
      return;
    }
    if (existing.name !== template.name || existing.category !== template.category || existing.detail !== template.detail || existing.text !== template.text) {
      merged.set(makeId('template'), { ...template });
    }
  });
  return [...merged.values()];
}

function normalizeProjectState(saved) {
  try {
    if (!saved || !Array.isArray(saved.nodes)) return structuredClone(defaults);
    const demoIds = new Set(saved.nodes.filter((node) =>
      (node.id === 'ref-kite' && node.type === 'reference' && node.label === '风筝参考.png' && String(node.src || '').startsWith('data:image/svg+xml')) ||
      (node.id === 'ref-sky' && node.type === 'reference' && node.label === '天空参考.png' && String(node.src || '').startsWith('data:image/svg+xml')) ||
      (node.id === 'prompt-1' && node.prompt === DEFAULT_SAMPLE_PROMPT) ||
      (node.type === 'output' && String(node.dimensions || '').includes('演示预览')),
    ).map((node) => node.id));
    const nodes = saved.nodes.filter((node) => !demoIds.has(node.id));
    const materialNames = new Set(nodes.filter((node) => node.type === 'reference').map((node) => cleanImageTitle(node.title)).filter(Boolean));
    let fallbackMaterialIndex = 1;
    const normalizedNodes = nodes.map((node) => {
      if (node.type !== 'reference' || cleanImageTitle(node.title)) return node;
      while (materialNames.has(`素材${fallbackMaterialIndex}`)) fallbackMaterialIndex += 1;
      const title = `素材${fallbackMaterialIndex++}`;
      materialNames.add(title);
      const extension = String(node.label || '').match(/\.(png|jpe?g|webp|gif|bmp)$/i)?.[1]?.replace(/^jpeg$/i, 'jpg') || 'png';
      return { ...node, title, label: cleanImageTitle(node.label) ? node.label : `${title}.${extension}` };
    });
    const nodeIds = new Set(normalizedNodes.map((node) => node.id));
    const selectedIds = Array.isArray(saved.selectedIds)
      ? saved.selectedIds.filter((id) => nodeIds.has(id))
      : [saved.selectedId].filter((id) => nodeIds.has(id));
    const { modelConfig: legacyModelConfig, ...projectData } = saved;
    const styleReferences = normalizeStyleReferences(saved.styleReferences, saved.styleReference);
    return {
      ...structuredClone(defaults),
      ...projectData,
      nodes: normalizedNodes,
      edges: (Array.isArray(saved.edges) ? saved.edges : []).filter(([from, to]) => nodeIds.has(from) && nodeIds.has(to)),
      generations: (Array.isArray(saved.generations) ? saved.generations : []).filter((item) => !['history-1', 'history-2'].includes(item.id) && !String(item.src || '').startsWith('data:image/svg+xml')),
      style: saved.style === LEGACY_DEFAULT_STYLE ? DEFAULT_STYLE : (saved.style ?? defaults.style),
      styleReferences,
      styleReference: styleReferences[0] || null,
      projectBrief: saved.projectBrief ?? defaults.projectBrief,
      consistencyRules: saved.consistencyRules ?? defaults.consistencyRules,
      selectedIds,
      groups: Array.isArray(saved.groups) ? saved.groups.filter((group) => group && Array.isArray(group.nodeIds)).map((group) => ({ ...group, nodeIds: group.nodeIds.filter((id) => nodeIds.has(id)) })).filter((group) => group.nodeIds.length > 1) : [],
      canvasCamera: demoIds.size ? null : saved.canvasCamera && Number.isFinite(saved.canvasCamera.x) && Number.isFinite(saved.canvasCamera.y) && Number.isFinite(saved.canvasCamera.zoom) ? saved.canvasCamera : null,
      templates: normalizeTemplates(Array.isArray(saved.templates) ? saved.templates : structuredClone(defaults.templates)),
    };
  } catch {
    return structuredClone(defaults);
  }
}

function loadWorkspace() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved?.version === 2 && Array.isArray(saved.projects) && saved.projects.length) {
      const seen = new Set();
      const projects = saved.projects.map((project, index) => {
        const id = String(project?.id || `project-${index + 1}`);
        if (seen.has(id)) return null;
        seen.add(id);
        return { id, state: normalizeProjectState(project.state || project) };
      }).filter(Boolean);
      const currentProjectId = projects.some((project) => project.id === saved.currentProjectId)
        ? saved.currentProjectId
        : projects[0]?.id;
      const legacyConfig = saved.projects.find((project) => project?.state?.modelConfig || project?.modelConfig);
      return {
        projects: projects.length ? projects : [{ id: 'project-default', state: structuredClone(defaults) }],
        currentProjectId: currentProjectId || 'project-default',
        modelConfig: normalizeModelConfig(saved.modelConfig || legacyConfig?.state?.modelConfig || legacyConfig?.modelConfig),
        globalTemplates: Array.isArray(saved.globalTemplates)
          ? normalizeTemplates(saved.globalTemplates)
          : mergeTemplateCollections(projects.map((project) => project.state.templates)),
      };
    }
    if (saved && Array.isArray(saved.nodes)) {
      return {
        projects: [{ id: 'project-default', state: normalizeProjectState(saved) }],
        currentProjectId: 'project-default',
        modelConfig: normalizeModelConfig(saved.modelConfig),
        globalTemplates: Array.isArray(saved.globalTemplates)
          ? normalizeTemplates(saved.globalTemplates)
          : normalizeTemplates(saved.templates || defaults.templates),
      };
    }
  } catch {}
  return {
    projects: [{ id: 'project-default', state: structuredClone(defaults) }],
    currentProjectId: 'project-default',
    modelConfig: normalizeModelConfig(),
    globalTemplates: normalizeTemplates(defaults.templates),
  };
}

const loadedWorkspace = loadWorkspace();
const promptAgentStore = loadPromptAgentStore();
let projectRecords = loadedWorkspace.projects;
let activeProjectId = loadedWorkspace.currentProjectId;
let sharedModelConfig = loadedWorkspace.modelConfig;
let globalTemplates = normalizeTemplates(loadedWorkspace.globalTemplates);
let state = projectRecords.find((project) => project.id === activeProjectId)?.state || projectRecords[0].state;
if (!state.selectedIds.length) {
  const fallbackNode = state.nodes.find((node) => node.id === state.selectedId) || state.nodes.find((node) => node.type === 'prompt') || state.nodes[0];
  state.selectedIds = fallbackNode ? [fallbackNode.id] : [];
  state.selectedId = fallbackNode?.id || '';
}
let activeView = 'canvas';
let templatesOpen = false;
let selectedEdgeIndex = null;
let dragging = null;
let dragAutoPanFrame = 0;
let edgeDragging = null;
let connectionDragging = null;
let toastTimer = 0;
let promptAgentRequestPending = false;
let promptAgentPanelCloseTimer = 0;
let promptAgentAttachments = [];
let promptAgentComposerLoadToken = 0;
let promptAgentComposerSaveTimer = 0;
let promptAgentComposerEditVersion = 0;
let isHistoryTab = false;
let activeLibraryProject = 'all';
let activeTemplateCategory = 'all';
let pendingProjectDeletionId = '';
let zoom = state.canvasCamera?.zoom ?? 1;
let panX = state.canvasCamera?.x ?? 0;
let panY = state.canvasCamera?.y ?? 0;
let cameraReady = Boolean(state.canvasCamera);
let panning = null;
let marqueeSelecting = null;
const generationJobs = new Map();
const generationBatches = new Map();
const deletedProjectIds = new Set();
const pendingGenerationCanvasRefresh = new Set();
let workspaceReady = false;
let mediaStorageAvailable = false;
let mediaDatabasePromise = null;
let persistenceRevision = 0;
let queuedPersistenceRevision = 0;
let savedPersistenceRevision = 0;
let failedPersistenceRevision = 0;
let persistenceTimer = 0;
let persistenceQueue = Promise.resolve();
let mediaKeySequence = 0;
const objectUrlMediaKeys = new Map();
const mediaSourceCache = new Map();
const knownMediaKeys = new Set();
let newProjectStyleReferenceDraft = [];
let editingStyleReferenceDraft = [];
let editingStyleReferenceTouched = false;
const retiredStyleReferenceUrls = new Set();

const $ = (selector) => document.querySelector(selector);
const sidebar = $('.sidebar');
const sidebarCollapseButton = $('#sidebarCollapseButton');
const nodeLayer = $('#nodeLayer');
const edgeLayer = $('#edgeLayer');
const inspectorContent = $('#inspectorContent');
const historyImagePreview = $('#historyImagePreview');
const historyImagePreviewImage = $('#historyImagePreviewImage');
const selectionMarquee = $('#selectionMarquee');

function setSidebarCollapsed(collapsed, savePreference = false) {
  sidebar.classList.toggle('is-collapsed', collapsed);
  sidebarCollapseButton.setAttribute('aria-expanded', String(!collapsed));
  sidebarCollapseButton.setAttribute('aria-label', collapsed ? '展开侧栏' : '收起侧栏');
  sidebarCollapseButton.title = collapsed ? '展开侧栏' : '收起侧栏';
  if (!savePreference) return;
  try { localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(collapsed)); } catch {}
}

function applyCanvasColor(color = canvasColor) {
  canvasColor = /^#[0-9a-f]{6}$/i.test(String(color)) ? String(color) : DEFAULT_CANVAS_COLOR;
  document.documentElement.style.setProperty('--canvas', canvasColor);
  const input = $('#canvasColorInput');
  if (input && input.value.toLowerCase() !== canvasColor.toLowerCase()) input.value = canvasColor;
  const preview = $('#canvasColorPreview');
  if (preview) preview.style.backgroundColor = canvasColor;
  document.querySelectorAll('[data-canvas-color]').forEach((button) => {
    const selected = button.dataset.canvasColor.toLowerCase() === canvasColor.toLowerCase();
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}

function saveCanvasColor(color) {
  if (!/^#[0-9a-f]{6}$/i.test(String(color || '').trim())) return;
  applyCanvasColor(String(color).trim());
  $('#canvasColorInput')?.setAttribute('aria-invalid', 'false');
  $('#canvasColorValidation').textContent = '';
  try { localStorage.setItem(CANVAS_COLOR_STORAGE_KEY, canvasColor); }
  catch { showToast('画布颜色已调整，但浏览器无法保存此偏好。'); }
}

function populateGlobalSettingsForms() {
  $('#endpointInput').value = sharedModelConfig.endpoint || '';
  $('#modelInput').value = sharedModelConfig.model || '';
  $('#appIdInput').value = sharedModelConfig.appId || '';
  $('#appKeyInput').value = sharedModelConfig.appKey || '';

  const agentConfig = promptAgentStore.config;
  $('#promptAgentEndpoint').value = agentConfig.endpoint || '';
  $('#promptAgentModel').value = agentConfig.model || '';
  $('#promptAgentApiKey').value = agentConfig.apiKey || '';
  $('#promptAgentAppId').value = agentConfig.appId || '';
  $('#promptAgentAppKey').value = agentConfig.appKey || '';
  $('#agentSystemPromptDefault').value = window.PromptAgentAdapter?.defaultSystemPrompt?.() || '';
  $('#agentSystemPromptInput').value = promptAgentStore.systemPrompt || '';

  for (const id of ['modelTestResult', 'promptAgentModelTestResult']) {
    const result = $(`#${id}`);
    result.hidden = true;
    result.textContent = '';
    result.classList.remove('is-success', 'is-error');
  }
  updateModelStatus();
  updatePromptAgentConfigStatus();
}

function selectGlobalSettingsTab(tabName) {
  document.querySelectorAll('[data-global-settings-tab]').forEach((button) => {
    const selected = button.dataset.globalSettingsTab === tabName;
    button.classList.toggle('is-active', selected);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
  document.querySelectorAll('[data-global-settings-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.globalSettingsPanel !== tabName;
  });
}

function openGlobalSettings(tabName = 'canvas') {
  populateGlobalSettingsForms();
  selectGlobalSettingsTab(tabName);
  const dialog = $('#globalSettingsDialog');
  if (!dialog.open) dialog.showModal();
}

$('#openGlobalSettingsButton').addEventListener('click', () => openGlobalSettings());
document.querySelectorAll('[data-global-settings-tab]').forEach((button) => {
  button.addEventListener('click', () => selectGlobalSettingsTab(button.dataset.globalSettingsTab));
  button.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...document.querySelectorAll('[data-global-settings-tab]')];
    const index = tabs.indexOf(button);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next]?.focus();
    selectGlobalSettingsTab(tabs[next]?.dataset.globalSettingsTab || 'canvas');
  });
});

applyCanvasColor();
$('#canvasColorInput').addEventListener('input', (event) => {
  const value = event.target.value.trim();
  const validation = $('#canvasColorValidation');
  const valid = /^#[0-9a-f]{6}$/i.test(value);
  event.target.setAttribute('aria-invalid', String(!valid));
  validation.textContent = valid ? '' : '请输入格式为 #RRGGBB 的 HEX 色值。';
  if (valid) saveCanvasColor(value);
});
$('#canvasColorInput').addEventListener('blur', (event) => {
  if (/^#[0-9a-f]{6}$/i.test(event.target.value.trim())) return;
  event.target.value = canvasColor;
  event.target.setAttribute('aria-invalid', 'false');
  $('#canvasColorValidation').textContent = '';
});
document.querySelectorAll('[data-canvas-color]').forEach((button) => button.addEventListener('click', () => saveCanvasColor(button.dataset.canvasColor)));

try {
  setSidebarCollapsed(localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true');
} catch {
  setSidebarCollapsed(false);
}

function setSaveStatus(label, status = '', detail = '') {
  const pill = $('.saved-pill');
  if (!pill) return;
  pill.dataset.state = status;
  pill.title = detail || label;
  pill.innerHTML = `<i></i> ${escapeHtml(label)}`;
}

function openMediaDatabase() {
  if (mediaDatabasePromise) return mediaDatabasePromise;
  if (!window.indexedDB) return Promise.reject(new Error('当前浏览器不支持本机素材存储。'));
  mediaDatabasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(MEDIA_DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(MEDIA_STORE_NAME)) {
        request.result.createObjectStore(MEDIA_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('无法打开本机素材库。'));
    request.onblocked = () => reject(new Error('本机素材库正在被其他页面占用，请关闭重复打开的工作台后重试。'));
  });
  return mediaDatabasePromise;
}

function useMediaStore(mode, operation) {
  return openMediaDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(MEDIA_STORE_NAME, mode);
    let result;
    try {
      result = operation(transaction.objectStore(MEDIA_STORE_NAME));
    } catch (error) {
      transaction.abort();
      reject(error);
      return;
    }
    transaction.oncomplete = () => resolve(typeof result === 'function' ? result() : result);
    transaction.onerror = () => reject(transaction.error || new Error('本机素材读写失败。'));
    transaction.onabort = () => reject(transaction.error || new Error('本机素材读写已中断。'));
  }));
}

function readMediaAsset(key) {
  return useMediaStore('readonly', (store) => {
    let value;
    const request = store.get(key);
    request.onsuccess = () => { value = request.result; };
    return () => value;
  });
}

function writeMediaAsset(key, blob) {
  return useMediaStore('readwrite', (store) => store.put(blob, key));
}

async function makeMediaKey(blob) {
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return `sha256-${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  }
  mediaKeySequence += 1;
  return `local-${Date.now()}-${mediaKeySequence}`;
}

function workspaceSnapshot() {
  return {
    version: 2,
    currentProjectId: activeProjectId,
    modelConfig: structuredClone(sharedModelConfig),
    globalTemplates: structuredClone(globalTemplates),
    projects: projectRecords.map(({ id, state: projectState }) => ({ id, state: structuredClone(projectState) })),
  };
}

function imageOwnerKey(projectId, collection, id) {
  return `${projectId}:${collection}:${id}`;
}

async function prepareStoredImage(item, ownerKey, referencedKeys, remoteImageCount) {
  if (!item || !item.src) {
    if (item?.assetKey) referencedKeys.add(item.assetKey);
    return;
  }

  const source = String(item.src);
  const previous = mediaSourceCache.get(ownerKey);
  let key = objectUrlMediaKeys.get(source) || (previous?.source === source ? previous.key : '');

  if (key && !knownMediaKeys.has(key)) key = '';
  if (!key) {
    let blob;
    try {
      blob = await imageBlobFromSource(source);
    } catch (error) {
      if (/^(data:|blob:)/i.test(source)) {
        throw new Error(`无法读取本机图片「${item.title || item.label || '素材'}」：${error.message || '图片数据无效'}`);
      }
      item.assetKey = '';
      remoteImageCount.value += 1;
      return;
    }

    key = await makeMediaKey(blob);
    if (!knownMediaKeys.has(key)) {
      await writeMediaAsset(key, blob);
      knownMediaKeys.add(key);
    }
  }

  item.assetKey = key;
  delete item.src;
  referencedKeys.add(key);
  mediaSourceCache.set(ownerKey, { source, key });
}

async function saveWorkspaceSnapshot(snapshot, revision) {
  const referencedKeys = new Set();
  const remoteImageCount = { value: 0 };
  for (const project of snapshot.projects) {
    const projectState = project.state;
    for (const node of projectState.nodes || []) {
      await prepareStoredImage(node, imageOwnerKey(project.id, 'node', node.id), referencedKeys, remoteImageCount);
    }
    for (const item of projectState.generations || []) {
      await prepareStoredImage(item, imageOwnerKey(project.id, 'generation', item.id), referencedKeys, remoteImageCount);
    }
    const styleReferences = Array.isArray(projectState.styleReferences)
      ? projectState.styleReferences
      : (projectState.styleReference ? [projectState.styleReference] : []);
    for (const [index, reference] of styleReferences.entries()) {
      await prepareStoredImage(reference, imageOwnerKey(project.id, 'style-reference', reference.id || index), referencedKeys, remoteImageCount);
    }
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  return { referencedKeys, remoteImageCount: remoteImageCount.value, revision };
}

async function pruneUnusedMedia(referencedKeys, revision) {
  if (revision !== persistenceRevision) return;
  const storedWorkspace = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  for (const project of storedWorkspace?.projects || []) {
    const styleReferences = Array.isArray(project.state?.styleReferences)
      ? project.state.styleReferences
      : [project.state?.styleReference];
    for (const item of [...(project.state?.nodes || []), ...(project.state?.generations || []), ...styleReferences].filter(Boolean)) {
      if (item.assetKey) referencedKeys.add(item.assetKey);
    }
  }
  try {
    const storedAgent = JSON.parse(localStorage.getItem(PROMPT_AGENT_STORAGE_KEY) || 'null');
    for (const project of Object.values(storedAgent?.projects || {})) {
      for (const attachment of [...(project.composerAttachments || []), ...(project.messages || []).flatMap((message) => message.attachments || [])]) {
        if (attachment?.assetKey) referencedKeys.add(attachment.assetKey);
      }
    }
  } catch {}
  await useMediaStore('readwrite', (store) => {
    const request = store.getAllKeys();
    request.onsuccess = () => {
      if (revision !== persistenceRevision) return;
      for (const key of request.result) {
        if (!referencedKeys.has(key)) store.delete(key);
      }
    };
  });
  if (revision === persistenceRevision) {
    knownMediaKeys.clear();
    referencedKeys.forEach((key) => knownMediaKeys.add(key));
  }
}

function queuePersistence(revision) {
  if (!workspaceReady || !mediaStorageAvailable || revision !== persistenceRevision) return;
  if (revision <= queuedPersistenceRevision && revision !== failedPersistenceRevision) return;
  queuedPersistenceRevision = Math.max(queuedPersistenceRevision, revision);
  const snapshot = workspaceSnapshot();
  const operation = persistenceQueue.catch(() => {}).then(async () => {
    const result = await saveWorkspaceSnapshot(snapshot, revision);
    if (revision === persistenceRevision) await pruneUnusedMedia(result.referencedKeys, revision);
    savedPersistenceRevision = Math.max(savedPersistenceRevision, revision);
    failedPersistenceRevision = 0;
    if (revision === persistenceRevision) {
      const label = result.remoteImageCount ? '本机已保存 · 含在线图片' : '已保存在本机';
      const detail = result.remoteImageCount
        ? `${result.remoteImageCount} 张远程图片无法缓存，仍需从原网址加载。`
        : '项目、参考图和生成素材均已保存在此浏览器。';
      setSaveStatus(label, '', detail);
    }
  });
  persistenceQueue = operation;
  operation.catch((error) => {
    failedPersistenceRevision = revision;
    if (revision === persistenceRevision) {
      const message = error?.name === 'QuotaExceededError'
        ? '本机存储空间不足，请移除不再使用的素材后重试。'
        : error?.message || '浏览器无法保存项目素材。';
      setSaveStatus('保存失败', 'error', message);
    }
  });
}

function persist() {
  if (!workspaceReady) return;
  persistenceRevision += 1;
  if (!mediaStorageAvailable) {
    setSaveStatus('本机保存不可用', 'error', '当前浏览器无法打开本机素材数据库。');
    return;
  }
  setSaveStatus('保存中…', 'saving', '正在将项目和图片素材保存到此浏览器。');
  window.clearTimeout(persistenceTimer);
  const revision = persistenceRevision;
  persistenceTimer = window.setTimeout(() => queuePersistence(revision), 180);
}

async function flushPersistence() {
  window.clearTimeout(persistenceTimer);
  if (!mediaStorageAvailable) throw new Error('当前浏览器无法保存本机素材。');
  if (savedPersistenceRevision >= persistenceRevision) return;
  let revision = persistenceRevision;
  queuePersistence(revision);
  await persistenceQueue.catch(() => {});
  if (failedPersistenceRevision === revision && savedPersistenceRevision < revision) {
    throw new Error($('.saved-pill')?.title || '本机保存失败。');
  }
  if (savedPersistenceRevision < persistenceRevision) {
    revision = persistenceRevision;
    queuePersistence(revision);
    await persistenceQueue.catch(() => {});
    if (failedPersistenceRevision === revision && savedPersistenceRevision < revision) {
      throw new Error($('.saved-pill')?.title || '本机保存失败。');
    }
  }
}

async function restoreWorkspaceMedia() {
  let missing = 0;
  for (const project of projectRecords) {
    const mediaItems = [
      ...(project.state.nodes || []).map((item) => ({ collection: 'node', id: item.id, item })),
      ...(project.state.generations || []).map((item) => ({ collection: 'generation', id: item.id, item })),
      ...(Array.isArray(project.state.styleReferences)
        ? project.state.styleReferences.map((item, index) => ({ collection: 'style-reference', id: item.id || index, item }))
        : (project.state.styleReference ? [{ collection: 'style-reference', id: 'global', item: project.state.styleReference }] : [])),
    ];
    for (const { collection, id, item } of mediaItems) {
      if (!item.assetKey || item.src) continue;
      const key = item.assetKey;
      const blob = await readMediaAsset(key);
      if (!(blob instanceof Blob)) { missing += 1; continue; }
      let url = [...objectUrlMediaKeys.entries()].find(([, mediaKey]) => mediaKey === key)?.[0];
      if (!url) {
        url = URL.createObjectURL(blob);
        objectUrlMediaKeys.set(url, key);
      }
      item.src = url;
      knownMediaKeys.add(key);
      mediaSourceCache.set(imageOwnerKey(project.id, collection, id), { source: url, key });
    }
    project.state.styleReference = project.state.styleReferences?.[0] || project.state.styleReference || null;
  }
  return missing;
}

async function initializeWorkspace() {
  setSaveStatus('正在恢复…', 'saving', '正在从此浏览器读取本机项目和素材。');
  let missing = 0;
  try {
    await openMediaDatabase();
    mediaStorageAvailable = true;
    missing = await restoreWorkspaceMedia();
    try { await navigator.storage?.persist?.(); } catch {}
  } catch (error) {
    mediaStorageAvailable = false;
    setSaveStatus('保存失败', 'error', error?.message || '浏览器无法打开本机素材数据库。');
    showToast(`本机素材恢复失败：${error?.message || '请尝试重新加载页面。'}`);
  }
  workspaceReady = true;
  if (mediaStorageAvailable) {
    persistenceRevision += 1;
    setSaveStatus('保存中…', 'saving', '正在保存项目并迁移已有图片素材。');
    queuePersistence(persistenceRevision);
    try { await flushPersistence(); }
    catch (error) { showToast(`本机保存失败：${error.message || '请检查浏览器存储空间。'}`); }
  }
  if (missing) showToast(`${missing} 个本机素材文件未找到；其余项目数据已恢复。`);
  renderTemplates();
  renderAll();
  void restorePromptAgentComposer(activeProjectId);
  requestAnimationFrame(() => {
    if (cameraReady) applyCamera();
    else fitCanvas();
  });
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function getSelectedNode() {
  return state.nodes.find((node) => node.id === state.selectedId) || state.nodes.find((node) => node.id === state.selectedIds?.[0]) || state.nodes[0];
}

function getPendingGenerationCount(projectId, promptNodeId = '') {
  let count = 0;
  generationJobs.forEach((job) => {
    if (job.projectId === projectId && (!promptNodeId || job.promptNodeId === promptNodeId)) count += 1;
  });
  return count;
}

function getGenerationProgress(projectId, promptNodeId = '') {
  let total = 0;
  let completed = 0;
  generationBatches.forEach((batch) => {
    if (batch.projectId !== projectId || (promptNodeId && batch.promptNodeId !== promptNodeId)) return;
    total += batch.total;
    completed += batch.completed;
  });
  return { total, completed };
}

function resolvePromptNode(projectState, promptNodeId = '') {
  const selected = promptNodeId
    ? projectState.nodes.find((node) => node.id === promptNodeId)
    : projectState.nodes.find((node) => node.id === projectState.selectedId)
      || projectState.nodes.find((node) => node.id === projectState.selectedIds?.[0])
      || projectState.nodes[0];
  return selected?.type === 'prompt' || selected?.type === 'compose'
    ? selected
    : projectState.nodes.find((node) => node.type === 'prompt');
}

function generationSpinnerMarkup() {
  return '<span class="generation-spinner" aria-hidden="true"></span>';
}

function generationCountOptionsMarkup(selectedCount = generationCount) {
  return Array.from({ length: MAX_GENERATION_COUNT }, (_, index) => {
    const count = index + 1;
    return `<option value="${count}" ${count === selectedCount ? 'selected' : ''}>${count}</option>`;
  }).join('');
}

function updateGenerationControls() {
  nodeLayer.querySelectorAll('[data-generate-node]').forEach((button) => {
    const pendingCount = getPendingGenerationCount(activeProjectId, button.dataset.generateNode);
    const progress = getGenerationProgress(activeProjectId, button.dataset.generateNode);
    button.disabled = pendingCount > 0;
    button.setAttribute('aria-busy', String(pendingCount > 0));
    button.innerHTML = pendingCount
      ? `${generationSpinnerMarkup()}生成中 ${progress.completed}/${progress.total}`
      : `${icon('spark')}生成图片`;
  });

  const inspectorButton = $('[data-generate]');
  if (inspectorButton) {
    const promptNode = resolvePromptNode(state);
    const pendingCount = promptNode ? getPendingGenerationCount(activeProjectId, promptNode.id) : 0;
    const progress = promptNode ? getGenerationProgress(activeProjectId, promptNode.id) : { total: 0, completed: 0 };
    if (!inspectorButton.dataset.idleMarkup) inspectorButton.dataset.idleMarkup = inspectorButton.innerHTML;
    inspectorButton.disabled = pendingCount > 0;
    inspectorButton.setAttribute('aria-busy', String(pendingCount > 0));
    inspectorButton.innerHTML = pendingCount
      ? `${generationSpinnerMarkup()}生成中 ${progress.completed}/${progress.total}`
      : inspectorButton.dataset.idleMarkup;
  }
}

function updatePromptAgentWidgetStatus() {
  const currentProjectData = promptAgentStore.projects[activeProjectId];
  const pendingCount = Array.isArray(currentProjectData?.proposal) ? currentProjectData.proposal.length : 0;
  const latestAssistantMessage = [...(currentProjectData?.messages || [])].reverse().find((message) => message.role === 'assistant');
  const hasUnreadError = Boolean(latestAssistantMessage?.isError) && latestAssistantMessage.id !== currentProjectData?.readErrorMessageId;
  const hasUnreadProposal = pendingCount > 0 && !currentProjectData?.proposalRead && !hasUnreadError;
  const configured = !promptAgentConfigError(promptAgentStore.config);
  const workingBadge = $('#promptAgentWorkingBadge');
  const pendingBadge = $('#promptAgentPendingBadge');
  const toggle = $('#promptAgentToggleButton');
  if (!workingBadge || !pendingBadge || !toggle) return;

  workingBadge.hidden = !promptAgentRequestPending;
  pendingBadge.hidden = true;
  pendingBadge.textContent = pendingCount ? String(Math.min(pendingCount, 9)) + (pendingCount > 9 ? '+' : '') : '';

  const statusMessages = [];
  if (latestAssistantMessage?.isError) statusMessages.push('最近一次请求异常');
  if (promptAgentRequestPending) statusMessages.push('正在整理方案');
  if (pendingCount) statusMessages.push(`有 ${pendingCount} 项待确认`);
  const summary = statusMessages.join('，') || (configured ? '当前没有待处理的 Agent 工作' : '需要配置大语言模型');
  toggle.disabled = !configured;
  toggle.classList.toggle('is-unconfigured', !configured);
  toggle.classList.toggle('is-working', promptAgentRequestPending);
  toggle.classList.toggle('has-unread-proposal', hasUnreadProposal && !promptAgentRequestPending);
  toggle.classList.toggle('has-error', hasUnreadError);
  toggle.title = configured ? `纸间Agent助手：${summary}` : '需要配置大语言模型';
  toggle.setAttribute('aria-label', `纸间Agent助手，${summary}`);
  $('#promptAgentPanelContext').textContent = `当前项目：${state.project || '未命名项目'}`;
}

function typeIcon(type) {
  if (type === 'reference') return icon('image');
  if (type === 'prompt') return icon('text');
  if (type === 'output') return icon('spark');
  return icon('layers');
}

function renderNodes() {
  nodeLayer.innerHTML = state.nodes.map((node) => {
    const selected = (state.selectedIds || [state.selectedId]).includes(node.id) ? (node.id === state.selectedId ? 'is-selected' : 'is-multi-selected') : '';
    const header = `<div class="node-header" data-drag-handle><span class="node-type-icon">${typeIcon(node.type)}</span><strong class="node-title" data-node-title="${node.id}" title="双击编辑名称">${escapeHtml(node.title)}</strong><span class="node-kind">${node.type === 'reference' ? '参考图' : node.type === 'prompt' ? '描述' : node.type === 'output' ? '结果' : '合成'}</span><button class="node-delete" type="button" data-remove-node="${node.id}" aria-label="删除 ${escapeHtml(node.title)}" title="删除节点">${icon('trash')}</button></div>`;
    let body = '';
    if (node.type === 'reference') {
      body = `<img class="node-image" src="${node.src}" alt="${escapeHtml(node.title)}"/><div class="node-meta"><span>${escapeHtml(node.label || '参考图')}</span><span class="node-tag">${escapeHtml(node.role || '风格参考')}</span></div>`;
    } else if (node.type === 'prompt') {
      const composeLabel = node.composeMode ? '多图合成：开' : '多图合成：关';
      const outputMode = node.outputMode || state.outputMode;
      const hasImageInputs = state.edges.some(([from, to]) => to === node.id && state.nodes.some((input) => input.id === from && ['reference', 'output'].includes(input.type) && input.src));
      const imageMode = hasImageInputs ? '图生图' : '文生图';
      const pendingCount = getPendingGenerationCount(activeProjectId, node.id);
      const generationProgress = getGenerationProgress(activeProjectId, node.id);
      const generateControl = pendingCount
        ? `${generationSpinnerMarkup()}生成中 ${generationProgress.completed}/${generationProgress.total}`
        : `${icon('spark')}生成图片`;
      body = `<div class="node-prompt-body"><textarea class="node-prompt-editor" data-prompt-editor="${node.id}" aria-label="编辑 ${escapeHtml(node.title)} 的画面描述" placeholder="写下画面主体、动作和场景；不连接参考图即可文生图">${escapeHtml(node.prompt || '')}</textarea><div class="node-prompt-fields"><span class="node-field-chip">画幅 ${escapeHtml(state.aspectRatio)}</span><span class="node-field-chip">${escapeHtml(outputMode)}</span><span class="node-field-chip">${imageMode}</span></div><div class="node-prompt-actions"><button class="prompt-mode-button ${node.composeMode ? 'is-active' : ''}" type="button" data-compose-mode="${node.id}" aria-pressed="${Boolean(node.composeMode)}" title="切换多图合成规则，不会发起模型请求；点击「生成图片」才会生成">${icon('layers')}${composeLabel}</button><label class="generation-count-control prompt-generation-count-control" title="设置本次生成张数"><select data-generation-count data-node-id="${node.id}" aria-label="每次生成图片数量">${generationCountOptionsMarkup(Number(node.generationCount) || generationCount)}</select><span>张</span></label><button class="prompt-generate-button" type="button" data-generate-node="${node.id}" ${pendingCount ? 'disabled aria-busy="true"' : 'aria-busy="false"'}>${generateControl}</button></div></div>`;
    } else if (node.type === 'output') {
      const statusClass = node.status === '已通过' ? 'is-approved' : '';
      body = `${node.src ? `<img class="node-output-image" src="${node.src}" alt="${escapeHtml(node.title)}"/>` : '<div class="node-output-empty">等待模型返回图片</div>'}<div class="node-output-meta"><span>${escapeHtml(node.dimensions || `${state.aspectRatio} · 新版本`)}</span><span class="review-state ${statusClass}">${escapeHtml(node.status || '待审核')}</span></div>`;
    } else {
      body = `<div class="node-compose-body"><div class="compose-dropzone">${icon('layers')}<span>连接主体、场景参考图<br/>再补充一段合成描述</span></div></div>`;
    }
    return `<article class="graph-node node-${node.type} ${selected}" data-node-id="${node.id}" style="left:${node.x}px;top:${node.y}px">${header}${body}<button class="node-port node-port-in" type="button" data-port="in" data-node-id="${node.id}" aria-label="连接到此节点"></button><button class="node-port node-port-out" type="button" data-port="out" data-node-id="${node.id}" aria-label="按住并拖到其他节点的输入口以连接"></button></article>`;
  }).join('');
  renderGroupFrames();
  renderEdges();
  updateGenerationControls();
}

function capturePromptEditorFocus() {
  const active = document.activeElement;
  if (!(active instanceof HTMLTextAreaElement) || !active.matches('[data-prompt-editor]')) return null;
  return {
    nodeId: active.dataset.promptEditor,
    start: active.selectionStart,
    end: active.selectionEnd,
    direction: active.selectionDirection,
  };
}

function restorePromptEditorFocus(snapshot) {
  if (!snapshot) return;
  const editor = [...nodeLayer.querySelectorAll('[data-prompt-editor]')]
    .find((item) => item.dataset.promptEditor === snapshot.nodeId);
  if (!editor) return;
  editor.style.height = 'auto';
  editor.style.height = `${Math.min(220, Math.max(78, editor.scrollHeight))}px`;
  editor.focus({ preventScroll: true });
  try { editor.setSelectionRange(snapshot.start, snapshot.end, snapshot.direction); } catch {}
}

function flushPendingGenerationCanvasRefresh() {
  if (!pendingGenerationCanvasRefresh.has(activeProjectId)) return;
  const gestureActive = dragging || panning || marqueeSelecting || edgeDragging || connectionDragging;
  const editingTitle = document.activeElement instanceof HTMLElement && document.activeElement.matches('[data-node-title-editor]');
  if (gestureActive || editingTitle) return;

  pendingGenerationCanvasRefresh.delete(activeProjectId);
  const focus = capturePromptEditorFocus();
  renderNodes();
  $('.history-count').textContent = String(state.generations.length);
  if (isHistoryTab) renderInspector();
  restorePromptEditorFocus(focus);
}

function refreshCompletedGeneration(projectId) {
  renderProjectList();
  if (activeProjectId !== projectId) {
    if (activeView === 'library') renderLibrary();
    return;
  }
  pendingGenerationCanvasRefresh.add(projectId);
  flushPendingGenerationCanvasRefresh();
}

function renderGroupFrames() {
  nodeLayer.querySelectorAll('.group-outline').forEach((frame) => frame.remove());
  const frames = state.groups.map((group) => {
    const members = group.nodeIds.map((id) => ({ node: state.nodes.find((item) => item.id === id), element: nodeLayer.querySelector(`[data-node-id="${id}"]`) })).filter((item) => item.node && item.element);
    if (members.length < 2) return '';
    const left = Math.min(...members.map(({ node }) => node.x)) - 14;
    const top = Math.min(...members.map(({ node }) => node.y)) - 25;
    const right = Math.max(...members.map(({ node, element }) => node.x + element.offsetWidth)) + 14;
    const bottom = Math.max(...members.map(({ node, element }) => node.y + element.offsetHeight)) + 14;
    return `<div class="group-outline" style="left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px"><span>${escapeHtml(group.name || '节点组')}</span></div>`;
  }).join('');
  if (frames) nodeLayer.insertAdjacentHTML('afterbegin', frames);
}

function renderEdges() {
  const defs = edgeLayer.querySelector('defs')?.outerHTML || '<defs><marker id="arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#b9b9b4"/></marker></defs>';
  if (selectedEdgeIndex !== null && !state.edges[selectedEdgeIndex]) selectedEdgeIndex = null;
  const paths = state.edges.map(([fromId, toId], index) => {
    const from = state.nodes.find((item) => item.id === fromId);
    const to = state.nodes.find((item) => item.id === toId);
    const fromEl = nodeLayer.querySelector(`[data-node-id="${fromId}"]`);
    const toEl = nodeLayer.querySelector(`[data-node-id="${toId}"]`);
    if (!from || !to || !fromEl || !toEl) return '';
    const fromPoint = edgeDragging?.index === index && edgeDragging.end === 'from'
      ? edgeDragging.point
      : { x: panX + zoom * (from.x + fromEl.offsetWidth), y: panY + zoom * (from.y + fromEl.offsetHeight / 2) };
    const toPoint = edgeDragging?.index === index && edgeDragging.end === 'to'
      ? edgeDragging.point
      : { x: panX + zoom * to.x, y: panY + zoom * (to.y + toEl.offsetHeight / 2) };
    const { x: x1, y: y1 } = fromPoint;
    const { x: x2, y: y2 } = toPoint;
    const curve = Math.max(48, (x2 - x1) * .46);
    const path = `M ${x1} ${y1} C ${x1 + curve} ${y1}, ${x2 - curve} ${y2}, ${x2} ${y2}`;
    const edgeLabel = `连接：${from.title} → ${to.title}。拖动连线到空白处可断开，拖到节点端口可重新连接`;
    const selected = selectedEdgeIndex === index ? 'is-active' : '';
    const isDragging = edgeDragging?.index === index ? 'is-dragging' : '';
    return `<g class="edge-group ${selected} ${isDragging}"><path class="edge-path ${selected} ${isDragging}" d="${path}"/><path class="edge-hit-target" d="${path}" data-select-edge="${index}" tabindex="0" role="button" aria-label="${escapeHtml(edgeLabel)}"/><circle class="edge-endpoint-hit" cx="${fromPoint.x}" cy="${fromPoint.y}" r="11" data-edge-handle="${index}:from" tabindex="0" role="button" aria-label="拖动连接起点"/><circle class="edge-endpoint-hit" cx="${toPoint.x}" cy="${toPoint.y}" r="11" data-edge-handle="${index}:to" tabindex="0" role="button" aria-label="拖动连接终点"/></g>`;
  }).join('');
  let connectionPreview = '';
  if (connectionDragging) {
    const { startPoint, point } = connectionDragging;
    const direction = point.x >= startPoint.x ? 1 : -1;
    const curve = Math.max(38, Math.abs(point.x - startPoint.x) * .42);
    const path = `M ${startPoint.x} ${startPoint.y} C ${startPoint.x + curve * direction} ${startPoint.y}, ${point.x - curve * direction} ${point.y}, ${point.x} ${point.y}`;
    connectionPreview = `<path class="connection-preview" d="${path}"/>`;
  }
  edgeLayer.setAttribute('viewBox', `0 0 ${canvasViewport.clientWidth} ${canvasViewport.clientHeight}`);
  edgeLayer.innerHTML = `${defs}${paths}${connectionPreview}`;
}

function renderOutputSourceSummary(outputNode) {
  const sourceIds = state.edges.filter(([, to]) => to === outputNode.id).map(([from]) => from);
  const promptNode = sourceIds.map((id) => state.nodes.find((node) => node.id === id)).find((node) => node && ['prompt', 'compose'].includes(node.type));
  if (!promptNode) return '<div class="reference-summary"><div><strong>来源信息不可用</strong><span>此结果没有关联的描述节点。</span></div></div>';
  const references = state.edges.filter(([, to]) => to === promptNode.id).map(([from]) => state.nodes.find((node) => node.id === from)).filter((node) => node?.src && ['reference', 'output'].includes(node.type));
  const mode = references.length ? `使用 ${references.length} 张参考图` : '文生图';
  return `<div class="reference-summary">${icon('history')}<div><strong>${escapeHtml(promptNode.title)}</strong><span>${mode}</span></div></div>`;
}

function renderInspector() {
  const node = getSelectedNode();
  if (isHistoryTab) {
    hideHistoryImagePreview();
    inspectorContent.innerHTML = state.generations.length ? `<div class="history-list">${state.generations.map((item) => `<div class="history-item" data-history-id="${item.id}"><img src="${item.src}" alt=""/><div><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.time)} · ${escapeHtml(item.status)}</span></div><button class="icon-button tiny" type="button" data-restore-history="${item.id}" title="查看记录">↗</button></div>`).join('')}</div>` : '<div class="empty-history">没有生成记录</div>';
    return;
  }

  if (!node) {
    inspectorContent.innerHTML = '';
    return;
  }

  if (node.type === 'prompt') {
    inspectorContent.innerHTML = `
      <section class="inspector-section">
        <div class="section-heading"><strong>提示词</strong><button type="button" data-open-templates>选择模板 ↗</button></div>
        <textarea class="text-area" id="promptInput" aria-label="画面描述" placeholder="写下画面主体、动作和场景…">${escapeHtml(node.prompt || '')}</textarea>
        <p class="helper-copy">不连接参考图即可文生图；连接参考图后会按用途随描述一起发送。合成模式可在画布描述卡片中开启。</p>
      </section>
      <section class="inspector-section"><div class="section-heading"><strong>连接的参考图</strong><button type="button" data-add="reference">＋ 添加</button></div>${connectedReferences(node.id)}</section>
      <section class="inspector-section"><div class="field-stack"><div><label class="field-label" for="aspectSelect">画幅比例</label><select class="select-input" id="aspectSelect"><option ${state.aspectRatio === '4:3' ? 'selected' : ''}>4:3</option><option ${state.aspectRatio === '16:9' ? 'selected' : ''}>16:9</option><option ${state.aspectRatio === '1:1' ? 'selected' : ''}>1:1</option><option ${state.aspectRatio === '3:4' ? 'selected' : ''}>3:4</option></select></div><div><label class="field-label" for="outputModeSelect">输出类型</label><select class="select-input" id="outputModeSelect"><option ${state.outputMode === '场景插画' ? 'selected' : ''}>场景插画</option><option ${state.outputMode === '单体素材' ? 'selected' : ''}>单体素材</option><option ${state.outputMode === '透明背景 PNG' ? 'selected' : ''}>透明背景 PNG</option><option ${state.outputMode === '分解素材组' ? 'selected' : ''}>分解素材组</option></select></div></div></section>
      <button class="primary-button inspector-generate" type="button" data-generate>${icon('spark')}生成新版本</button>`;
  } else if (node.type === 'reference') {
    inspectorContent.innerHTML = `
      <section class="inspector-section"><div class="section-heading"><strong>参考图片</strong><button type="button" data-replace-reference="${node.id}">替换</button></div><img class="asset-thumb-large reference-preview-large" src="${node.src}" alt="${escapeHtml(node.title)}"/><div class="field-stack" style="margin-top:13px"><div><label class="field-label" for="referenceTitle">素材名称</label><input class="text-input" id="referenceTitle" value="${escapeHtml(node.title)}"/></div><div><label class="field-label" for="referenceRole">参考用途</label><select class="select-input" id="referenceRole"><option ${node.role === '主体造型' ? 'selected' : ''}>主体造型</option><option ${node.role === '风格与质感' ? 'selected' : ''}>风格与质感</option><option ${node.role === '场景与色彩' ? 'selected' : ''}>场景与色彩</option><option ${node.role === '构图与留白' ? 'selected' : ''}>构图与留白</option><option>其他</option></select></div></div><div class="inspector-actions"><button class="action-button dark wide" type="button" data-remove-bg="${node.id}">${icon('cut')}抠透明 PNG</button></div><p class="helper-copy">抠图会保留原图，并把结果作为新素材节点添加到画布；最终透明效果以模型输出为准。</p></section>
      <button class="action-button" type="button" data-remove-node="${node.id}" style="width:100%">从画布移除</button>`;
  } else if (node.type === 'output') {
    inspectorContent.innerHTML = `
      <section class="inspector-section"><div class="section-heading"><strong>生成结果</strong><span class="node-tag">${escapeHtml(node.dimensions || state.aspectRatio)}</span></div>${node.src ? `<img class="asset-thumb-large" src="${node.src}" alt="${escapeHtml(node.title)}"/><div class="review-actions"><button class="review-action ${node.status === '已通过' ? 'is-selected' : ''}" type="button" data-review="approved" data-node-id="${node.id}">${icon('check')}通过</button><button class="review-action ${node.status === '待修改' ? 'is-selected' : ''}" type="button" data-review="revise" data-node-id="${node.id}">需要修改</button></div>` : '<div class="asset-preview-empty">尚无模型返回的图片，暂时无法审核。</div>'}</section>
      ${node.src ? `<section class="inspector-section"><div class="section-heading"><strong>导出与编辑</strong></div><div class="inspector-actions"><button class="action-button" type="button" data-copy-image="${node.id}">${icon('copy')}复制图片</button><button class="action-button" type="button" data-download-image="${node.id}">${icon('download')}下载图片</button><button class="action-button" type="button" data-remove-bg="${node.id}">${icon('cut')}抠透明 PNG</button><button class="action-button" type="button" data-edit-output="${node.id}">${icon('spark')}继续编辑</button></div><p class="helper-copy">抠图需要在模型设置中接入支持图像编辑的接口。</p></section>` : ''}
      <section class="inspector-section"><div class="section-heading"><strong>来源</strong></div>${renderOutputSourceSummary(node)}</section>`;
  } else {
    inspectorContent.innerHTML = `<section class="inspector-section"><div class="section-heading"><strong>合成画布</strong><span class="node-tag">${icon('layers')}多图合成</span></div><label class="field-label" for="composePrompt">合成描述</label><textarea class="text-area" id="composePrompt" placeholder="描述主体、背景和画面布局">${escapeHtml(node.prompt || '')}</textarea><p class="helper-copy">把参考图和素材节点连入此节点，描述它们如何组合成一张图。</p></section><button class="primary-button inspector-generate" type="button" data-generate>${icon('spark')}生成合成图</button>`;
  }
}

let activeHistoryPreviewRow = null;

function positionHistoryImagePreview() {
  if (!activeHistoryPreviewRow || historyImagePreview.hidden) return;
  const inspector = $('#inspector');
  const rowRect = activeHistoryPreviewRow.getBoundingClientRect();
  const inspectorRect = inspector.getBoundingClientRect();
  const previewRect = historyImagePreview.getBoundingClientRect();
  const left = Math.max(10, Math.min(inspectorRect.left - previewRect.width - 12, window.innerWidth - previewRect.width - 10));
  const top = Math.max(10, Math.min(rowRect.top + (rowRect.height - previewRect.height) / 2, window.innerHeight - previewRect.height - 10));
  historyImagePreview.style.left = left + 'px';
  historyImagePreview.style.top = top + 'px';
}

function showHistoryImagePreview(row) {
  const thumbnail = row?.querySelector(':scope > img');
  const source = thumbnail?.currentSrc || thumbnail?.src;
  if (!source) return;
  activeHistoryPreviewRow = row;
  if (historyImagePreviewImage.src !== source) historyImagePreviewImage.src = source;
  historyImagePreview.hidden = false;
  historyImagePreview.setAttribute('aria-hidden', 'false');
  historyImagePreview.classList.add('is-visible');
  requestAnimationFrame(positionHistoryImagePreview);
}

function hideHistoryImagePreview() {
  activeHistoryPreviewRow = null;
  historyImagePreview.classList.remove('is-visible');
  historyImagePreview.hidden = true;
  historyImagePreview.setAttribute('aria-hidden', 'true');
}

historyImagePreviewImage.addEventListener('load', positionHistoryImagePreview);
historyImagePreviewImage.addEventListener('error', hideHistoryImagePreview);
inspectorContent.addEventListener('pointerover', (event) => {
  const row = event.target.closest('.history-item');
  if (!row || row.contains(event.relatedTarget)) return;
  showHistoryImagePreview(row);
});
inspectorContent.addEventListener('pointerout', (event) => {
  const row = event.target.closest('.history-item');
  if (!row || row.contains(event.relatedTarget)) return;
  hideHistoryImagePreview();
});
inspectorContent.addEventListener('focusin', (event) => {
  const row = event.target.closest('.history-item');
  if (row) showHistoryImagePreview(row);
});
inspectorContent.addEventListener('focusout', (event) => {
  const row = event.target.closest('.history-item');
  if (!row || row.contains(event.relatedTarget)) return;
  hideHistoryImagePreview();
});
inspectorContent.addEventListener('scroll', positionHistoryImagePreview, { passive: true });
window.addEventListener('resize', positionHistoryImagePreview);

function connectedReferences(promptId) {
  const refs = state.edges.filter(([, to]) => to === promptId).map(([from]) => state.nodes.find((node) => node.id === from)).filter((node) => node?.src && ['reference', 'output'].includes(node.type));
  if (!refs.length) return '<p class="helper-copy">暂未连接参考图。拖动任意节点右侧圆点到此节点左侧圆点即可连接。</p>';
  return refs.map((ref) => `<div class="reference-summary"><img src="${ref.src}" alt=""/><div><strong>${escapeHtml(ref.title)}</strong><span>${escapeHtml(ref.role || (ref.type === 'output' ? '生成素材' : '参考图'))}</span></div><span class="link-ok">已连接</span></div>`).join('<div style="height:7px"></div>');
}

function showToast(message, kind = 'info') {
  const region = $('#toastRegion');
  const toast = document.createElement('div');
  toast.className = `toast${kind === 'error' ? ' is-error' : ''}`;
  toast.textContent = message;
  region.append(toast);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 220);
  }, 2700);
}

function renderAll() {
  renderProjectName();
  renderProjectList();
  renderNodes();
  renderInspector();
  renderLibrary();
  renderTemplates();
  updateModelStatus();
  updatePromptAgentConfigStatus();
  updatePromptAgentWidgetStatus();
  $('.history-count').textContent = String(state.generations.length);
  updateGenerationControls();
  pendingGenerationCanvasRefresh.delete(activeProjectId);
  persist();
}

function persistPromptAgentStore() {
  try {
    localStorage.setItem(PROMPT_AGENT_STORAGE_KEY, JSON.stringify(promptAgentStore));
    return true;
  } catch {
    return false;
  }
}

function promptAgentProjectData(projectId = activeProjectId) {
  if (!promptAgentStore.projects[projectId]) {
    promptAgentStore.projects[projectId] = { goal: '', count: 4, variation: '', composerText: '', composerAttachments: [], messages: [], proposalRead: false, readErrorMessageId: '', proposal: [], drafts: [] };
  }
  const saved = promptAgentStore.projects[projectId];
  if (typeof saved.composerText !== 'string') saved.composerText = '';
  if (!Array.isArray(saved.composerAttachments)) saved.composerAttachments = [];
  if (!Array.isArray(saved.messages)) saved.messages = [];
  if (typeof saved.proposalRead !== 'boolean') saved.proposalRead = false;
  if (typeof saved.readErrorMessageId !== 'string') saved.readErrorMessageId = '';
  saved.messages.forEach((message) => {
    if (!message.id) message.id = makeId('agent-message');
  });
  if (!Array.isArray(saved.proposal)) saved.proposal = [];
  if (!Array.isArray(saved.drafts)) saved.drafts = [];
  return saved;
}

function attachmentStorageRecord(attachment) {
  return {
    kind: attachment.kind,
    name: attachment.name,
    mimeType: attachment.mimeType || '',
    assetKey: attachment.kind === 'image' ? attachment.assetKey || '' : '',
    text: attachment.kind === 'document' ? String(attachment.text || '').slice(0, 60000) : '',
    size: Number(attachment.size) || 0,
    truncated: Boolean(attachment.truncated),
  };
}

function savePromptAgentComposer(projectId = activeProjectId) {
  const saved = promptAgentProjectData(projectId);
  saved.composerText = $('#promptAgentInput').value;
  saved.composerAttachments = promptAgentAttachments.map(attachmentStorageRecord);
  window.clearTimeout(promptAgentComposerSaveTimer);
  if (!persistPromptAgentStore()) showToast('Agent 草稿存储空间不足，当前输入暂未保存。', 'error');
}

function revokePromptAgentAttachmentPreviews(attachments = promptAgentAttachments) {
  attachments.forEach((attachment) => {
    if (attachment.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(attachment.previewUrl);
  });
}

function renderPromptAgentAttachments() {
  const list = $('#promptAgentAttachmentList');
  if (!list) return;
  list.hidden = !promptAgentAttachments.length;
  list.innerHTML = promptAgentAttachments.map((attachment, index) => `
    <div class="agent-attachment-chip${attachment.unavailable ? ' is-unavailable' : ''}" title="${escapeHtml(attachment.unavailable ? `${attachment.name}（本机图片文件暂时不可用）` : attachment.name)}">
      ${attachment.kind === 'image' && attachment.previewUrl
        ? `<img src="${escapeHtml(attachment.previewUrl)}" alt="" />`
        : `<span class="agent-attachment-type">${attachment.kind === 'image' ? icon('image') : icon('text')}</span>`}
      <span class="agent-attachment-name">${escapeHtml(attachment.name)}</span>
      <button type="button" data-remove-agent-attachment="${index}" aria-label="移除附件：${escapeHtml(attachment.name)}" title="移除">×</button>
    </div>`).join('');
}

async function restorePromptAgentComposer(projectId = activeProjectId) {
  const token = ++promptAgentComposerLoadToken;
  const editVersion = promptAgentComposerEditVersion;
  const saved = promptAgentProjectData(projectId);
  const restored = [];
  for (const item of saved.composerAttachments) {
    if (item.kind !== 'image') {
      restored.push({ ...item });
      continue;
    }
    if (!item.assetKey) {
      restored.push({ ...item, unavailable: true });
      continue;
    }
    try {
      const blob = await readMediaAsset(item.assetKey);
      if (!(blob instanceof Blob)) {
        restored.push({ ...item, unavailable: true });
        continue;
      }
      restored.push({ ...item, blob, previewUrl: URL.createObjectURL(blob) });
    } catch { restored.push({ ...item, unavailable: true }); }
  }
  if (token !== promptAgentComposerLoadToken || projectId !== activeProjectId) {
    revokePromptAgentAttachmentPreviews(restored);
    return;
  }
  if (editVersion === promptAgentComposerEditVersion) {
    revokePromptAgentAttachmentPreviews();
    promptAgentAttachments = restored;
  } else {
    const loadedImages = new Map(restored.filter((item) => item.kind === 'image' && item.assetKey).map((item) => [item.assetKey, item]));
    const usedKeys = new Set();
    promptAgentAttachments = promptAgentAttachments.map((item) => {
      const loaded = item.kind === 'image' ? loadedImages.get(item.assetKey) : null;
      if (!loaded) return item;
      usedKeys.add(item.assetKey);
      if (item.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
      return loaded;
    });
    revokePromptAgentAttachmentPreviews(restored.filter((item) => !usedKeys.has(item.assetKey)));
  }
  renderPromptAgentAttachments();
}

async function addPromptAgentFiles(files) {
  const ownerProjectId = activeProjectId;
  const ownerData = promptAgentProjectData(ownerProjectId);
  const existingAttachments = ownerProjectId === activeProjectId
    ? promptAgentAttachments.map(attachmentStorageRecord)
    : ownerData.composerAttachments;
  const candidates = [...files].filter((file) => file instanceof File);
  if (!candidates.length) return;
  const remainingCount = Math.max(0, 8 - existingAttachments.length);
  const selected = candidates.slice(0, remainingCount);
  if (!selected.length) {
    showToast('每条 Agent 消息最多添加 8 个附件。', 'error');
    return;
  }
  if (selected.length < candidates.length) showToast('每条 Agent 消息最多添加 8 个附件，超出的文件未添加。');
  const currentBytes = existingAttachments.reduce((total, item) => total + (item.size || 0), 0);
  let acceptedBytes = currentBytes;
  const addedAttachments = [];
  for (const file of selected) {
    if (file.size > window.PromptAgentAttachments.MAX_FILE_BYTES) {
      showToast(`「${file.name}」超过 15 MB，未添加。`, 'error');
      continue;
    }
    if (acceptedBytes + file.size > 24 * 1024 * 1024) {
      showToast('单条消息附件总大小不能超过 24 MB。', 'error');
      break;
    }
    try {
      const parsed = await window.PromptAgentAttachments.readDocument(file);
      const attachment = { ...parsed, size: Number(parsed.size) || file.size };
      if (attachment.size > window.PromptAgentAttachments.MAX_FILE_BYTES) {
        throw new Error(`「${file.name}」转换后超过 15 MB，未添加。`);
      }
      if (acceptedBytes + attachment.size > 24 * 1024 * 1024) {
        throw new Error('单条消息附件总大小不能超过 24 MB。');
      }
      if (attachment.kind === 'image') {
        const blob = attachment.blob instanceof Blob ? attachment.blob : file.slice(0, file.size, attachment.mimeType);
        const assetKey = await makeMediaKey(blob);
        if (!knownMediaKeys.has(assetKey)) {
          await writeMediaAsset(assetKey, blob);
          knownMediaKeys.add(assetKey);
        }
        attachment.assetKey = assetKey;
        attachment.blob = blob;
        attachment.previewUrl = URL.createObjectURL(blob);
        delete attachment.dataUrl;
      }
      addedAttachments.push(attachment);
      acceptedBytes += attachment.size;
      if (attachment.kind === 'image') {
        ownerData.composerAttachments = [...existingAttachments, ...addedAttachments.map(attachmentStorageRecord)];
        persistPromptAgentStore();
      }
    } catch (error) {
      showToast(error?.message || `无法读取「${file.name}」。`, 'error');
    }
  }
  if (ownerProjectId === activeProjectId) {
    promptAgentAttachments.push(...addedAttachments);
    if (addedAttachments.length) promptAgentComposerEditVersion += 1;
    renderPromptAgentAttachments();
    savePromptAgentComposer(ownerProjectId);
    if (promptAgentAttachments.length) $('#promptAgentResultStatus').textContent = `已添加 ${promptAgentAttachments.length} 个附件；发送时会一并交给大语言模型读取。`;
  } else if (addedAttachments.length) {
    ownerData.composerAttachments = [...existingAttachments, ...addedAttachments.map(attachmentStorageRecord)];
    if (!persistPromptAgentStore()) showToast('Agent 草稿存储空间不足，附件暂未保存。', 'error');
    showToast(`附件已保存在「${projectRecords.find((project) => project.id === ownerProjectId)?.state.project || '原项目'}」的 Agent 草稿中。`);
    revokePromptAgentAttachmentPreviews(addedAttachments);
  }
}

async function resolveAgentMessageForRequest(message, limits) {
  const attachments = [];
  let omitted = false;
  for (const item of message.attachments || []) {
    if (item.kind === 'document') {
      const availableChars = Math.max(0, limits.documentChars);
      if (!availableChars) { omitted = true; continue; }
      const text = String(item.text || '');
      const includedText = text.slice(0, availableChars);
      limits.documentChars -= includedText.length;
      attachments.push({ ...item, text: includedText, truncated: item.truncated || includedText.length < text.length });
      if (includedText.length < text.length) omitted = true;
      continue;
    }
    if (item.kind !== 'image') continue;
    let blob = item.blob;
    if (!(blob instanceof Blob) && item.assetKey) blob = await readMediaAsset(item.assetKey);
    if (!(blob instanceof Blob)) throw new Error(`本机找不到图片附件「${item.name || '图片'}」，请重新添加。`);
    const size = Number(item.size) || blob.size;
    if (limits.imageBytes + size > limits.maxImageBytes) { omitted = true; continue; }
    limits.imageBytes += size;
    attachments.push({ ...item, dataUrl: await blobToDataUrl(blob) });
  }
  const content = omitted
    ? `${message.content}\n（本次请求已按大小限制省略较早或超长的部分附件；需要查看时请重新发送。）`
    : message.content;
  return { role: message.role, content, attachments };
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('无法读取图片附件内容。'));
    reader.readAsDataURL(blob);
  });
}

function readPromptAgentConfigForm() {
  return normalizePromptAgentConfig({
    endpoint: $('#promptAgentEndpoint').value.trim(),
    model: normalizeModelName($('#promptAgentModel').value),
    apiKey: $('#promptAgentApiKey').value.trim(),
    appId: $('#promptAgentAppId').value.trim(),
    appKey: $('#promptAgentAppKey').value.trim(),
  });
}

function promptAgentConfigError(config, { allowEmpty = false } = {}) {
  const hasAnyValue = Object.values(config).some(Boolean);
  if (!hasAnyValue && allowEmpty) return '';
  if (!config.endpoint) return '请填写大语言模型的 chat/completions 接口地址。';
  if (!/chat\/completions/i.test(config.endpoint)) return '大语言模型接口需要使用完整的 OpenAI 兼容 /chat/completions 地址。';
  if (!config.model) return '请填写大语言模型名称。';
  if (Boolean(config.appId) !== Boolean(config.appKey)) return 'TAL App ID 和 App Key 需要同时填写。';
  if (!config.apiKey && !(config.appId && config.appKey)) return '请填写 API Key，或同时填写 TAL App ID 和 App Key。';
  return '';
}

function updatePromptAgentConfigStatus() {
  const config = promptAgentStore.config;
  const configured = !promptAgentConfigError(config);
  $('#agentModelStatusLabel').textContent = configured ? (config.model || '已配置') : '未配置大语言模型';
  $('#agentModelStatusIndicator').classList.toggle('is-connected', configured);
}

function openPromptAgentDialog() {
  const projectId = activeProjectId;
  const saved = promptAgentProjectData(projectId);
  let readStateChanged = false;
  if (saved.proposal.length && !saved.proposalRead) {
    saved.proposalRead = true;
    readStateChanged = true;
  }
  const latestAssistantMessage = [...saved.messages].reverse().find((message) => message.role === 'assistant');
  if (latestAssistantMessage?.isError && latestAssistantMessage.id !== saved.readErrorMessageId) {
    saved.readErrorMessageId = latestAssistantMessage.id;
    readStateChanged = true;
  }
  if (readStateChanged) persistPromptAgentStore();
  const panel = $('#promptAgentPanel');
  window.clearTimeout(promptAgentPanelCloseTimer);
  $('#promptAgentResultStatus').textContent = '';
  updatePromptAgentConfigStatus();
  renderPromptAgentChat(projectId);
  renderPromptAgentDrafts(projectId);
  panel.hidden = false;
  panel.classList.remove('is-closing', 'is-opening');
  void panel.offsetWidth;
  panel.classList.add('is-opening');
  panel.addEventListener('animationend', (event) => {
    if (event.target === panel && event.animationName === 'agent-panel-expand') panel.classList.remove('is-opening');
  }, { once: true });
  $('#promptAgentToggleButton').setAttribute('aria-expanded', 'true');
  updatePromptAgentWidgetStatus();
  requestAnimationFrame(() => $('#promptAgentInput').focus());
}

function closePromptAgentWidget() {
  const panel = $('#promptAgentPanel');
  if (panel.hidden || panel.classList.contains('is-closing')) return;
  panel.classList.remove('is-opening');
  panel.classList.add('is-closing');
  $('#promptAgentToggleButton').setAttribute('aria-expanded', 'false');
  $('#promptAgentToggleButton').focus({ preventScroll: true });
  const finishClose = (event) => {
    if (event && event.target !== panel) return;
    if (!panel.classList.contains('is-closing')) return;
    window.clearTimeout(promptAgentPanelCloseTimer);
    panel.removeEventListener('animationend', finishClose);
    panel.hidden = true;
    panel.classList.remove('is-closing');
  };
  panel.addEventListener('animationend', finishClose);
  window.clearTimeout(promptAgentPanelCloseTimer);
  promptAgentPanelCloseTimer = window.setTimeout(() => finishClose(), 240);
}

function togglePromptAgentWidget() {
  if ($('#promptAgentPanel').hidden) openPromptAgentDialog();
  else closePromptAgentWidget();
}

function openPromptAgentModelDialog() {
  openGlobalSettings('language-model');
}

async function checkPromptAgentModelConfig() {
  const button = $('#testPromptAgentConfig');
  const result = $('#promptAgentModelTestResult');
  const config = readPromptAgentConfigForm();
  const configError = promptAgentConfigError(config);
  result.hidden = false;
  result.classList.remove('is-success', 'is-error');
  if (configError) {
    result.textContent = configError;
    result.classList.add('is-error');
    return;
  }
  button.disabled = true;
  button.textContent = '正在检测…';
  result.textContent = '正在发送一次简短对话请求以检测接口、鉴权和模型；会产生一次模型调用。';
  try {
    const response = await window.PromptAgentAdapter.testConnection(config);
    result.textContent = `连接成功，模型已返回内容：${response.slice(0, 240)}`;
    result.classList.add('is-success');
  } catch (error) {
    result.textContent = error?.message || '检测失败，请检查接口配置。';
    result.classList.add('is-error');
  } finally {
    button.disabled = false;
    button.textContent = '检测是否可用';
  }
}

function savePromptAgentConfig() {
  const config = readPromptAgentConfigForm();
  const error = promptAgentConfigError(config);
  if (error) {
    showToast(error, 'error');
    return false;
  }
  promptAgentStore.config = config;
  const saved = persistPromptAgentStore();
  updatePromptAgentConfigStatus();
  if (saved) {
    showToast('大语言模型接口已单独保存在本机。');
  } else showToast('大语言模型配置未能保存，请检查浏览器本机存储。', 'error');
  return saved;
}

function clearPromptAgentConfig() {
  promptAgentStore.config = normalizePromptAgentConfig();
  persistPromptAgentStore();
  updatePromptAgentConfigStatus();
  $('#promptAgentModelConfigForm').reset();
  showToast('大语言模型接口配置已清除。');
}

function saveAgentSystemPrompt() {
  const value = $('#agentSystemPromptInput').value.trim();
  const status = $('#agentSystemPromptSaveStatus');
  promptAgentStore.systemPrompt = value.slice(0, 20000);
  const saved = persistPromptAgentStore();
  status.textContent = saved ? (value ? '自定义补充已保存在本机' : '已保存：仅使用系统默认提示词') : '保存失败，请检查浏览器存储';
  if (saved) showToast(value ? 'Agent 补充提示词已保存在本机。' : '已保存：Agent 将仅使用系统默认提示词。');
  else showToast('Agent 提示词保存失败。', 'error');
}

function resetAgentSystemPrompt() {
  $('#agentSystemPromptInput').value = '';
  promptAgentStore.systemPrompt = '';
  const saved = persistPromptAgentStore();
  $('#agentSystemPromptSaveStatus').textContent = saved ? '已清空补充；系统默认提示词仍然生效' : '保存失败，请检查浏览器存储';
  if (saved) showToast('已清空自定义补充，系统默认提示词继续生效。');
  else showToast('Agent 提示词保存失败。', 'error');
}

function renderPromptAgentChat(projectId = activeProjectId) {
  const saved = promptAgentProjectData(projectId);
  const attachmentsMarkup = (message) => (message.attachments || []).length
    ? `<div class="agent-message-attachments">${message.attachments.map((attachment) => `<span>${attachment.kind === 'image' ? icon('image') : icon('text')}${escapeHtml(attachment.name || '附件')}</span>`).join('')}</div>`
    : '';
  const messagesMarkup = saved.messages.length
    ? saved.messages.map((message) => `<article class="agent-chat-message is-${message.role}${message.isError ? ' is-error' : ''}"><span>${message.role === 'user' ? '我' : '纸间Agent助手'}</span><div>${escapeHtml(message.content)}${attachmentsMarkup(message)}</div></article>`).join('')
    : `<div class="agent-chat-welcome"><strong>你好，我是纸间Agent助手。</strong><p>你可以问我当前画布、素材和生成进度，也可以直接用自然语言让我创建、修改、连接、整理节点或生图。我会先理解当前项目状态；含糊的指令会先向你确认。</p><small>当前项目：${escapeHtml(state.project || '未命名项目')}</small></div>`;
  const log = $('#promptAgentChat');
  log.innerHTML = `${messagesMarkup}
    <section class="agent-proposal-section" id="promptAgentProposalSection" hidden>
      <div class="agent-drafts-heading"><div><strong>待确认方案</strong><span id="promptAgentDraftCount"></span></div></div>
      <div class="agent-proposal-list" id="promptAgentDraftList"></div>
      <button class="primary-button" type="button" id="addPromptDraftsButton" disabled hidden>确认并创建节点</button>
    </section>`;
  log.scrollTop = log.scrollHeight;
}

function renderPromptAgentDrafts(projectId = activeProjectId) {
  const proposal = promptAgentProjectData(projectId).proposal;
  if (!$('#promptAgentProposalSection')) renderPromptAgentChat(projectId);
  const section = $('#promptAgentProposalSection');
  const count = $('#promptAgentDraftCount');
  const list = $('#promptAgentDraftList');
  const button = $('#addPromptDraftsButton');
  section.hidden = !proposal.length;
  count.textContent = proposal.length ? `${proposal.length} 项` : '';
  const validProposal = proposal.length > 0 && proposal.every((item) => item.title.trim() && item.prompt.trim());
  button.hidden = !proposal.length;
  button.disabled = !validProposal || promptAgentRequestPending;
  list.innerHTML = proposal.map((item, index) => `
    <article class="agent-proposal-card">
      <div class="agent-proposal-heading"><span>内容 ${index + 1}</span><input class="text-input" data-agent-item-id="${escapeHtml(item.id)}" data-agent-item-field="title" maxlength="60" value="${escapeHtml(item.title)}" aria-label="内容 ${index + 1} 名称" /><button class="icon-button tiny agent-proposal-delete" type="button" data-remove-agent-item="${escapeHtml(item.id)}" aria-label="删除内容 ${index + 1}" title="删除此项">${icon('trash')}</button></div>
      <textarea class="text-area agent-proposal-prompt" data-agent-item-id="${escapeHtml(item.id)}" data-agent-item-field="prompt" aria-label="内容 ${index + 1} 提示词">${escapeHtml(item.prompt)}</textarea>
      <div class="agent-proposal-controls">
        <label><span>属性</span><select class="select-input" data-agent-item-id="${escapeHtml(item.id)}" data-agent-item-field="outputType"><option value="场景插画" ${item.outputType === '场景插画' ? 'selected' : ''}>场景插画</option><option value="素材PNG" ${item.outputType === '素材PNG' ? 'selected' : ''}>素材 PNG</option></select></label>
        <label><span>生成数量</span><select class="select-input" data-agent-item-id="${escapeHtml(item.id)}" data-agent-item-field="quantity">${Array.from({ length: MAX_GENERATION_COUNT }, (_, i) => `<option value="${i + 1}" ${item.quantity === i + 1 ? 'selected' : ''}>${i + 1} 张</option>`).join('')}</select></label>
        <label class="agent-compose-toggle" title="启用后，生成提示词会要求把输入素材合成到同一画面"><input type="checkbox" data-agent-item-id="${escapeHtml(item.id)}" data-agent-item-field="compose" aria-label="是否合成" ${item.compose ? 'checked' : ''} /><span>是否合成</span></label>
      </div>
    </article>`).join('');
  if (proposal.length) {
    const log = $('#promptAgentChat');
    log.scrollTop = log.scrollHeight;
  }
}

function buildPromptAgentInput(projectState, saved, projectId = activeProjectId) {
  const selectedIds = Array.isArray(projectState.selectedIds) ? projectState.selectedIds : [projectState.selectedId].filter(Boolean);
  const selectedNodes = selectedIds.map((id) => projectState.nodes.find((node) => node.id === id)).filter(Boolean);
  const recentNodes = (projectState.nodes || []).slice(-70);
  const seenNodeIds = new Set(selectedNodes.map((node) => node.id));
  const canvasNodes = [...selectedNodes, ...recentNodes.filter((node) => !seenNodeIds.has(node.id))].slice(0, 90);
  const nodeSummaries = canvasNodes.map((node) => ({
    id: String(node.id),
    type: String(node.type || 'unknown'),
    title: String(node.title || '未命名节点'),
    ...(node.type === 'prompt' ? {
      prompt: String(node.prompt || '').slice(0, 1200),
      generationCount: normalizeGenerationCount(node.generationCount),
      composeMode: Boolean(node.composeMode),
      outputMode: String(node.outputMode || projectState.outputMode || '场景插画'),
    } : {}),
    ...(node.type === 'reference' ? { role: String(node.role || '参考图') } : {}),
    ...(node.type === 'output' ? {
      role: String(node.role || '生成结果'),
      status: String(node.status || '待审核'),
      sourcePromptId: String(node.sourcePromptId || ''),
    } : {}),
    x: Math.round(Number(node.x) || 0),
    y: Math.round(Number(node.y) || 0),
  }));
  const typeCounts = (projectState.nodes || []).reduce((counts, node) => {
    const type = String(node.type || 'unknown');
    counts[type] = (counts[type] || 0) + 1;
    return counts;
  }, {});
  const canvasState = {
    nodeCount: (projectState.nodes || []).length,
    nodeTypeCounts: typeCounts,
    nodes: nodeSummaries,
    omittedNodeCount: Math.max(0, (projectState.nodes || []).length - nodeSummaries.length),
    selectedNodeIds: selectedIds,
    connections: (projectState.edges || []).slice(0, 160).map(([sourceId, targetId]) => ({ sourceId, targetId })),
    groups: (projectState.groups || []).slice(0, 40).map((group) => ({ id: String(group.id || ''), name: String(group.name || ''), nodeIds: group.nodeIds.slice(0, 40) })),
    generation: {
      historyCount: (projectState.generations || []).length,
      pendingCount: getPendingGenerationCount(projectId),
      progress: getGenerationProgress(projectId),
      recent: (projectState.generations || []).slice(0, 8).map((item) => ({
        title: String(item.title || '生成素材'),
        status: String(item.status || ''),
        sourcePromptId: String(item.sourcePromptId || ''),
        time: String(item.time || ''),
      })),
    },
    imageModel: String(sharedModelConfig.model || ''),
  };
  const references = projectState.nodes
    .filter((node) => node.type === 'reference' || (node.type === 'output' && node.status === '已通过'))
    .slice(0, 30)
    .map((node) => ({ title: String(node.title || '未命名素材'), role: String(node.role || (node.type === 'output' ? '已通过的生成素材' : '参考图')) }));
  projectStyleReferences(projectState).forEach((reference, index) => {
    if (reference.title) references.unshift({ title: String(reference.title), role: `项目生图风格参考图 ${index + 1}（仅传递名称，不会发送图片内容）` });
  });
  const existingPrompts = projectState.nodes
    .filter((node) => node.type === 'prompt' && String(node.prompt || '').trim())
    .slice(-16)
    .map((node) => ({ title: String(node.title || '描述节点'), prompt: String(node.prompt).trim().slice(0, 1200) }));
  return {
    projectName: String(projectState.project || '未命名项目'),
    projectBrief: String(projectState.projectBrief || ''),
    style: String(projectState.style || ''),
    consistencyRules: String(projectState.consistencyRules || ''),
    aspectRatio: String(projectState.aspectRatio || '1:1'),
    outputMode: String(projectState.outputMode || '场景插画'),
    references,
    existingPrompts,
    canvasState,
    currentProposal: saved.proposal.map(({ title, prompt, outputType, quantity, compose }) => ({ title, prompt, outputType, quantity, compose })),
    systemPrompt: promptAgentStore.systemPrompt || '',
  };
}

function executePromptAgentActions(projectId, actions) {
  const projectState = projectRecords.find((project) => project.id === projectId)?.state;
  if (!projectState) return { summary: '找不到发起指令时所在的项目，未执行画布操作。', generatedNodeIds: [] };
  const summaries = [];
  const generatedNodeIds = [];
  let changed = false;
  let fitRequested = false;

  for (const action of actions) {
    if (action.type === 'create_nodes') {
      const created = createPromptAgentNodes(projectState, projectId, action.items);
      if (created.length) {
        changed = true;
        summaries.push(`已直接创建 ${created.length} 个描述节点`);
        action.items.forEach((item, index) => { if (item.generate && created[index]) generatedNodeIds.push(created[index].id); });
      }
      continue;
    }

    if (action.type === 'update_node') {
      const node = projectState.nodes.find((item) => item.id === action.nodeId);
      if (!node) continue;
      const update = action.update || {};
      let updated = false;
      if (typeof update.title === 'string' && update.title.trim()) { node.title = update.title.trim().slice(0, 60); updated = true; }
      if (node.type === 'prompt') {
        if (typeof update.prompt === 'string') { node.prompt = update.prompt.slice(0, 12000); updated = true; }
        if (Number.isInteger(update.generationCount)) { node.generationCount = normalizeGenerationCount(update.generationCount); updated = true; }
        if (typeof update.compose === 'boolean') { node.composeMode = update.compose; updated = true; }
        if (['场景插画', '单体素材', '透明背景 PNG', '分解素材组'].includes(update.outputMode)) { node.outputMode = update.outputMode; updated = true; }
      }
      if (updated) { changed = true; summaries.push(`已更新「${node.title}」`); }
      continue;
    }

    if (action.type === 'delete_nodes') {
      const removing = new Set(action.nodeIds.filter((id) => projectState.nodes.some((node) => node.id === id)));
      if (!removing.size) continue;
      projectState.nodes = projectState.nodes.filter((node) => !removing.has(node.id));
      projectState.edges = projectState.edges.filter(([from, to]) => !removing.has(from) && !removing.has(to));
      projectState.groups = projectState.groups.map((group) => ({ ...group, nodeIds: group.nodeIds.filter((id) => !removing.has(id)) })).filter((group) => group.nodeIds.length > 1);
      projectState.selectedIds = (projectState.selectedIds || []).filter((id) => !removing.has(id));
      if (!projectState.selectedIds.length) {
        const fallback = projectState.nodes.find((node) => node.type === 'prompt') || projectState.nodes[0];
        projectState.selectedIds = fallback ? [fallback.id] : [];
      }
      projectState.selectedId = projectState.selectedIds[0] || '';
      changed = true;
      summaries.push(`已删除 ${removing.size} 个明确指定的节点`);
      continue;
    }

    if (action.type === 'connect_nodes') {
      const source = projectState.nodes.find((node) => node.id === action.sourceId);
      const target = projectState.nodes.find((node) => node.id === action.targetId);
      const valid = source && target && (
        (['reference', 'output'].includes(source.type) && target.type === 'prompt')
        || (source.type === 'prompt' && target.type === 'output')
      );
      if (!valid || projectState.edges.some(([from, to]) => from === source.id && to === target.id)) continue;
      projectState.edges.push([source.id, target.id]);
      changed = true;
      summaries.push(`已连接「${source.title}」和「${target.title}」`);
      continue;
    }

    if (action.type === 'move_nodes') {
      let moved = 0;
      action.positions.forEach(({ nodeId, x, y }) => {
        const node = projectState.nodes.find((item) => item.id === nodeId);
        if (!node) return;
        node.x = Math.max(-10000, Math.min(10000, x));
        node.y = Math.max(-10000, Math.min(10000, y));
        moved += 1;
      });
      if (moved) { changed = true; summaries.push(`已移动 ${moved} 个节点`); }
      continue;
    }

    if (action.type === 'select_nodes') {
      const selected = new Set(action.nodeIds.filter((id) => projectState.nodes.some((node) => node.id === id)));
      let expanded = true;
      while (expanded) {
        expanded = false;
        projectState.groups.forEach((group) => {
          if (group.nodeIds.some((id) => selected.has(id))) group.nodeIds.forEach((id) => {
            if (!selected.has(id)) { selected.add(id); expanded = true; }
          });
        });
      }
      if (selected.size) {
        projectState.selectedIds = [...selected];
        projectState.selectedId = projectState.selectedIds.at(-1);
        changed = true;
        summaries.push(`已选中 ${selected.size} 个节点`);
      }
      continue;
    }

    if (action.type === 'group_nodes') {
      const selected = new Set(action.nodeIds.filter((id) => projectState.nodes.some((node) => node.id === id)));
      if (selected.size < 2) continue;
      const related = projectState.groups.filter((group) => group.nodeIds.some((id) => selected.has(id)));
      const members = [...new Set([...selected, ...related.flatMap((group) => group.nodeIds)])];
      projectState.groups = projectState.groups.filter((group) => !related.includes(group));
      projectState.groups.push({ id: makeId('group'), name: `节点组 ${projectState.groups.length + 1}`, nodeIds: members });
      projectState.selectedIds = members;
      projectState.selectedId = members[0];
      changed = true;
      summaries.push(`已将 ${members.length} 个节点分组`);
      continue;
    }

    if (action.type === 'ungroup_nodes') {
      const nodeIds = new Set((action.nodeIds.length ? action.nodeIds : projectState.selectedIds || []));
      const remainingGroups = projectState.groups.filter((group) => !group.nodeIds.some((id) => nodeIds.has(id)));
      if (remainingGroups.length !== projectState.groups.length) {
        projectState.groups = remainingGroups;
        changed = true;
        summaries.push('已取消所选节点的分组');
      }
      continue;
    }

    if (action.type === 'duplicate_nodes') {
      const originals = projectState.nodes.filter((node) => action.nodeIds.includes(node.id));
      if (!originals.length) continue;
      const idMap = new Map(originals.map((node) => [node.id, makeId(node.type)]));
      const copies = originals.map((node) => ({ ...structuredClone(node), id: idMap.get(node.id), x: node.x + 28, y: node.y + 28, title: `${node.title} 副本` }));
      projectState.edges.push(...projectState.edges.filter(([from, to]) => idMap.has(from) && idMap.has(to)).map(([from, to]) => [idMap.get(from), idMap.get(to)]));
      projectState.groups.filter((group) => group.nodeIds.some((id) => idMap.has(id))).forEach((group) => projectState.groups.push({ id: makeId('group'), name: `${group.name || '节点组'} 副本`, nodeIds: group.nodeIds.filter((id) => idMap.has(id)).map((id) => idMap.get(id)) }));
      projectState.nodes.push(...copies);
      projectState.selectedIds = copies.map((node) => node.id);
      projectState.selectedId = copies[0].id;
      changed = true;
      summaries.push(`已复制 ${copies.length} 个节点`);
      continue;
    }

    if (action.type === 'generate_images') {
      action.nodeIds.forEach((id) => {
        const node = projectState.nodes.find((item) => item.id === id && item.type === 'prompt');
        if (node?.prompt?.trim() && !getPendingGenerationCount(projectId, id)) generatedNodeIds.push(id);
      });
      continue;
    }

    if (action.type === 'fit_canvas') fitRequested = true;
  }

  if (changed) {
    if (projectId === activeProjectId) renderAll();
    else persist();
  }
  if (fitRequested && projectId === activeProjectId) fitCanvas();
  const uniqueGeneratedIds = [...new Set(generatedNodeIds)];
  if (uniqueGeneratedIds.length) {
    uniqueGeneratedIds.forEach((id) => { void runGeneration(id, null, projectId); });
    const imageCount = uniqueGeneratedIds.reduce((sum, id) => sum + normalizeGenerationCount(projectState.nodes.find((node) => node.id === id)?.generationCount), 0);
    summaries.push(`已启动 ${imageCount} 张图片生成任务`);
  }
  return { summary: summaries.join('；'), generatedNodeIds: uniqueGeneratedIds };
}

async function sendPromptAgentMessage() {
  if (promptAgentRequestPending) return;
  const button = $('#sendPromptAgentMessage');
  const status = $('#promptAgentResultStatus');
  const projectId = activeProjectId;
  const projectState = projectRecords.find((project) => project.id === projectId)?.state;
  const saved = promptAgentProjectData(projectId);
  const messageText = $('#promptAgentInput').value.trim();
  const outgoingAttachments = promptAgentAttachments.slice();
  const config = promptAgentStore.config;
  const configError = promptAgentConfigError(config);
  if (!messageText && !outgoingAttachments.length) { status.textContent = '先描述你想制作的课件素材，或添加图片和文档。'; $('#promptAgentInput').focus(); return; }
  if (configError) { status.textContent = '请先到全局设置配置大语言模型接口。'; return; }
  if (!projectState) { status.textContent = '当前项目无法读取，请重新打开提示词 Agent。'; return; }

  const userMessage = {
    role: 'user',
    content: messageText || '请结合我添加的附件和当前项目上下文理解我的需求。',
    isError: false,
    attachments: outgoingAttachments.map(attachmentStorageRecord),
  };
  saved.messages.push(userMessage);
  saved.composerText = '';
  saved.composerAttachments = [];
  $('#promptAgentInput').value = '';
  promptAgentComposerEditVersion += 1;
  revokePromptAgentAttachmentPreviews(outgoingAttachments);
  promptAgentAttachments = [];
  renderPromptAgentAttachments();
  savePromptAgentComposer(projectId);
  persistPromptAgentStore();
  renderPromptAgentChat(projectId);
  promptAgentRequestPending = true;
  button.disabled = true;
  button.innerHTML = '<span class="generation-spinner"></span><span>整理中</span>';
  status.textContent = '正在理解你的消息和当前画布…';
  updatePromptAgentWidgetStatus();
  renderPromptAgentDrafts(projectId);
  try {
    const input = buildPromptAgentInput(projectState, saved, projectId);
    const recentMessages = saved.messages.filter((message) => !message.isError).slice(-24);
    const limits = { imageBytes: 0, maxImageBytes: 48 * 1024 * 1024, documentChars: 180000 };
    const conversation = [];
    for (const message of [...recentMessages].reverse()) {
      conversation.unshift(await resolveAgentMessageForRequest(message, limits));
    }
    const result = await window.PromptAgentAdapter.replyToConversation(input, conversation, config);
    if (deletedProjectIds.has(projectId) || !projectRecords.some((project) => project.id === projectId)) return;
    const projectAgentData = promptAgentProjectData(projectId);
    const needsClarification = result.needsMoreInfo || result.intent === 'clarify';
    const requiresReview = result.intent === 'proposal' || result.requiresConfirmation;
    let executionSummary = '';

    if (requiresReview && result.items.length) {
      projectAgentData.proposal = result.items.map((item) => ({ id: makeId('agent-item'), ...item }));
      projectAgentData.proposalRead = activeProjectId === projectId && !$('#promptAgentPanel').hidden;
    } else if (!needsClarification && !requiresReview && result.actions.length) {
      const execution = executePromptAgentActions(projectId, result.actions);
      executionSummary = execution.summary;
      if (result.actions.some((action) => action.type === 'create_nodes')) projectAgentData.proposal = [];
    } else if (!needsClarification && !requiresReview && result.items.length) {
      const created = createPromptAgentNodes(projectState, projectId, result.items);
      if (created.length) {
        projectAgentData.proposal = [];
        executionSummary = `已直接在画布创建 ${created.length} 个描述节点`;
        const generateIds = created.filter((node, index) => result.items[index]?.generate).map((node) => node.id);
        if (generateIds.length) {
          generateIds.forEach((id) => { void runGeneration(id, null, projectId); });
          const imageCount = generateIds.reduce((sum, id) => sum + normalizeGenerationCount(projectState.nodes.find((node) => node.id === id)?.generationCount), 0);
          executionSummary += `，并启动 ${imageCount} 张图片生成任务`;
        }
      }
    }

    const assistantContent = [result.reply, executionSummary].filter(Boolean).join('\n\n');
    projectAgentData.messages.push({ id: makeId('agent-message'), role: 'assistant', content: assistantContent, isError: false });
    const stored = persistPromptAgentStore();
    if (activeProjectId === projectId) {
      renderPromptAgentChat(projectId);
      renderPromptAgentDrafts(projectId);
      status.textContent = needsClarification
        ? '补充相关信息后，我会继续处理。'
        : requiresReview
          ? `已整理 ${result.items.length} 项待确认方案。`
          : executionSummary || '已回复。你可以继续问画布状态，或直接用自然语言下达操作。';
    }
    updatePromptAgentWidgetStatus();
    if (!stored) showToast('Agent 回复已显示，但浏览器没有保存对话记录。');
  } catch (error) {
    if (deletedProjectIds.has(projectId)) return;
    const projectAgentData = promptAgentProjectData(projectId);
    projectAgentData.messages.push({ id: makeId('agent-message'), role: 'assistant', content: `请求失败：${error?.message || error}`, isError: true });
    persistPromptAgentStore();
    if (activeProjectId === projectId) renderPromptAgentChat(projectId);
    if (activeProjectId === projectId) status.textContent = '请求失败，请检查接口配置后重试。';
  } finally {
    promptAgentRequestPending = false;
    button.disabled = false;
    button.innerHTML = '<span>发送</span><svg class="icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h13m0 0-5-5m5 5-5 5"/></svg>';
    if (activeProjectId === projectId) renderPromptAgentDrafts(projectId);
    updatePromptAgentWidgetStatus();
  }
}

function updatePromptAgentProposalField(target) {
  const saved = promptAgentProjectData();
  const item = saved.proposal.find((entry) => entry.id === target.dataset.agentItemId);
  if (!item) return;
  const field = target.dataset.agentItemField;
  if (field === 'title') item.title = target.value;
  else if (field === 'prompt') item.prompt = target.value;
  else if (field === 'outputType') item.outputType = target.value === '素材PNG' ? '素材PNG' : '场景插画';
  else if (field === 'quantity') item.quantity = normalizeGenerationCount(target.value);
  else if (field === 'compose') item.compose = Boolean(target.checked);
  persistPromptAgentStore();
  $('#addPromptDraftsButton').disabled = !saved.proposal.length || !saved.proposal.every((entry) => entry.title.trim() && entry.prompt.trim());
}

function removePromptAgentProposal(itemId) {
  const saved = promptAgentProjectData();
  const previousCount = saved.proposal.length;
  saved.proposal = saved.proposal.filter((item) => item.id !== itemId);
  if (saved.proposal.length === previousCount) return;
  persistPromptAgentStore();
  renderPromptAgentDrafts();
  updatePromptAgentWidgetStatus();
  $('#promptAgentResultStatus').textContent = saved.proposal.length
    ? `已删除一项，剩余 ${saved.proposal.length} 项。`
    : '方案已清空；可以继续对话重新整理。';
}

function createPromptAgentNodes(projectState, projectId, items) {
  const entries = items.filter((item) => String(item.title || '').trim() && String(item.prompt || '').trim());
  if (!entries.length) return [];
  const viewportRect = canvasViewport.getBoundingClientRect();
  const columns = entries.length > 1 ? 2 : 1;
  const rows = Math.ceil(entries.length / columns);
  const areaWidth = (columns - 1) * 340 + 310;
  const areaHeight = (rows - 1) * 228 + 220;
  const origin = findOpenWorkflowPosition(areaWidth, areaHeight, projectState, projectId);
  const nodes = entries.map((item, index) => {
    const node = {
      id: makeId('prompt'),
      type: 'prompt',
      title: item.title.trim(),
      prompt: item.prompt.trim(),
      outputMode: item.outputType === '素材PNG' ? '透明背景 PNG' : '场景插画',
      generationCount: normalizeGenerationCount(item.quantity),
      composeMode: Boolean(item.compose),
      x: origin.x + (index % columns) * 340,
      y: origin.y + Math.floor(index / columns) * 228,
    };
    projectState.nodes.push(node);
    return node;
  });
  if (projectId === activeProjectId) {
    const addedIds = nodes.map((node) => node.id);
    state.selectedIds = addedIds;
    state.selectedId = addedIds.at(-1);
    renderAll();
    const focusX = origin.x + areaWidth / 2;
    const focusY = origin.y + areaHeight / 2;
    const fitZoom = Math.min(1, (viewportRect.width - 60) / areaWidth, (viewportRect.height - 100) / areaHeight);
    zoom = Math.max(.1, Math.min(zoom, fitZoom));
    panX = canvasViewport.clientWidth / 2 - focusX * zoom;
    panY = canvasViewport.clientHeight / 2 - focusY * zoom;
    applyCamera();
    queueCameraPersist();
  } else {
    persist();
  }
  return nodes;
}

function addPromptAgentDraftsToCanvas() {
  const projectId = activeProjectId;
  const saved = promptAgentProjectData(projectId);
  const proposal = saved.proposal.filter((item) => item.title.trim() && item.prompt.trim());
  if (!proposal.length) { showToast('请先保留至少一项完整的工作流内容。'); return; }
  saved.proposal = [];
  persistPromptAgentStore();
  const added = createPromptAgentNodes(state, projectId, proposal);
  renderPromptAgentDrafts(projectId);
  closePromptAgentWidget();
  showToast(`${added.length} 个工作流描述节点已创建；未连接参考图，也未开始生图。`);
}

function findOpenWorkflowPosition(areaWidth, areaHeight, projectState = state, projectId = activeProjectId) {
  const nodeBounds = {
    reference: { width: 324, height: 260 },
    prompt: { width: 310, height: 220 },
    output: { width: 330, height: 320 },
    compose: { width: 280, height: 230 },
  };
  const rect = canvasViewport.getBoundingClientRect();
  const center = projectId === activeProjectId
    ? canvasPointFromClient(rect.left + rect.width / 2, rect.top + rect.height / 2)
    : projectState.nodes.length
      ? {
        x: projectState.nodes.reduce((sum, node) => sum + (Number(node.x) || 0), 0) / projectState.nodes.length,
        y: projectState.nodes.reduce((sum, node) => sum + (Number(node.y) || 0), 0) / projectState.nodes.length,
      }
      : { x: 0, y: 0 };
  const overlaps = (x, y) => projectState.nodes.some((node) => {
    const size = nodeBounds[node.type] || nodeBounds.prompt;
    return x < node.x + size.width + 30 && x + areaWidth + 30 > node.x
      && y < node.y + size.height + 30 && y + areaHeight + 30 > node.y;
  });
  const stepX = areaWidth + 70;
  const stepY = areaHeight + 70;
  for (let ring = 0; ring <= 6; ring += 1) {
    const offsets = [];
    if (ring === 0) offsets.push([0, 0]);
    else {
      for (let x = -ring; x <= ring; x += 1) offsets.push([x, -ring], [x, ring]);
      for (let y = -ring + 1; y < ring; y += 1) offsets.push([-ring, y], [ring, y]);
    }
    for (const [offsetX, offsetY] of offsets) {
      const x = center.x - areaWidth / 2 + offsetX * stepX;
      const y = center.y - areaHeight / 2 + offsetY * stepY;
      if (!overlaps(x, y)) return { x, y };
    }
  }
  const rightEdge = projectState.nodes.reduce((edge, node) => Math.max(edge, (Number(node.x) || 0) + (nodeBounds[node.type]?.width || 310)), -Infinity);
  return { x: Number.isFinite(rightEdge) ? rightEdge + 72 : center.x - areaWidth / 2, y: center.y - areaHeight / 2 };
}

function persistCamera() {
  state.canvasCamera = { x: panX, y: panY, zoom };
  persist();
}

function renderProjectName() {
  const title = state.project || '未命名项目';
  $('#projectTitle').textContent = title;
  document.title = `${title} · 纸间课件素材工作台`;
}

function renderProjectList() {
  const focused = document.activeElement;
  const focusTarget = focused instanceof HTMLElement && focused.matches('[data-project-switch], [data-project-settings]')
    ? {
      attribute: focused.hasAttribute('data-project-switch') ? 'data-project-switch' : 'data-project-settings',
      value: focused.dataset.projectSwitch || focused.dataset.projectSettings,
    }
    : null;
  $('#projectList').innerHTML = projectRecords.map(({ id, state: projectState }) => {
    const name = projectState.project || '未命名项目';
    const nameCharacters = Array.from(name);
    const shortName = nameCharacters.length > 3 ? `${nameCharacters.slice(0, 2).join('')}...` : name;
    const current = id === activeProjectId;
    const pendingCount = getPendingGenerationCount(id);
    const generationProgress = getGenerationProgress(id);
    const progress = pendingCount
      ? `<span class="project-generation-indicator" aria-label="正在生成图片，进度 ${generationProgress.completed}/${generationProgress.total}" title="此项目正在生成图片，进度 ${generationProgress.completed}/${generationProgress.total}"><i></i>${generationProgress.completed}/${generationProgress.total}</span>`
      : '';
    return `<div class="project-entry ${current ? 'is-current' : ''} ${pendingCount ? 'has-generation' : ''}"><button class="project-item" type="button" data-project-switch="${escapeHtml(id)}" aria-current="${current ? 'page' : 'false'}" title="切换到${escapeHtml(name)}"><span class="project-name">${escapeHtml(name)}</span><span class="project-short-name" aria-hidden="true">${escapeHtml(shortName)}</span>${progress}</button><button class="project-settings-button" type="button" data-project-settings="${escapeHtml(id)}" aria-label="${escapeHtml(name)}项目设置" title="项目设置">···</button></div>`;
  }).join('');
  if (focusTarget) {
    const replacement = [...$('#projectList').querySelectorAll(`[${focusTarget.attribute}]`)]
      .find((button) => button.getAttribute(focusTarget.attribute) === focusTarget.value);
    replacement?.focus({ preventScroll: true });
  }
}

function switchProject(projectId) {
  const next = projectRecords.find((project) => project.id === projectId);
  if (!next || projectId === activeProjectId) return;
  savePromptAgentComposer(activeProjectId);
  promptAgentComposerLoadToken += 1;
  revokePromptAgentAttachmentPreviews();
  promptAgentAttachments = [];
  $('#promptAgentInput').value = '';
  renderPromptAgentAttachments();
  persist();
  activeProjectId = projectId;
  const nextAgentComposer = promptAgentProjectData(projectId);
  $('#promptAgentInput').value = nextAgentComposer.composerText || '';
  promptAgentAttachments = nextAgentComposer.composerAttachments.map((attachment) => ({ ...attachment, unavailable: attachment.kind === 'image' }));
  renderPromptAgentAttachments();
  state = next.state;
  if (!Array.isArray(state.selectedIds)) state.selectedIds = [];
  if (!state.selectedIds.length) {
    const fallback = state.nodes.find((node) => node.id === state.selectedId) || state.nodes.find((node) => node.type === 'prompt') || state.nodes[0];
    state.selectedIds = fallback ? [fallback.id] : [];
    state.selectedId = fallback?.id || '';
  }
  selectedEdgeIndex = null;
  isHistoryTab = false;
  activeView = 'canvas';
  templatesOpen = false;
  zoom = state.canvasCamera?.zoom ?? 1;
  panX = state.canvasCamera?.x ?? 0;
  panY = state.canvasCamera?.y ?? 0;
  cameraReady = Boolean(state.canvasCamera);
  renderTemplates();
  renderAll();
  renderPromptAgentChat(projectId);
  renderPromptAgentDrafts(projectId);
  void restorePromptAgentComposer(projectId);
  pendingGenerationCanvasRefresh.delete(projectId);
  requestAnimationFrame(() => cameraReady ? applyCamera() : fitCanvas());
}

function cleanupRetiredStyleReferenceUrls() {
  const activeUrls = new Set();
  for (const project of projectRecords) {
    for (const reference of projectStyleReferences(project.state)) {
      if (reference.src) activeUrls.add(reference.src);
    }
  }
  for (const batch of generationBatches.values()) {
    for (const reference of batch.references || []) {
      if (reference.image) activeUrls.add(reference.image);
    }
  }
  for (const url of retiredStyleReferenceUrls) {
    if (activeUrls.has(url)) continue;
    URL.revokeObjectURL(url);
    retiredStyleReferenceUrls.delete(url);
  }
}

function retireStyleReferenceUrl(url) {
  if (!String(url || '').startsWith('blob:')) return;
  retiredStyleReferenceUrls.add(url);
  cleanupRetiredStyleReferenceUrls();
}

function projectStyleReferences(projectState) {
  return Array.isArray(projectState?.styleReferences)
    ? projectState.styleReferences
    : normalizeStyleReferences(null, projectState?.styleReference);
}

function renderStyleReferenceEditor(scope, references) {
  const zone = document.querySelector(`[data-style-reference-zone="${scope}"]`);
  if (!zone) return;
  const list = zone.querySelector(`[data-style-reference-list="${scope}"]`);
  const count = zone.querySelector(`[data-style-reference-count="${scope}"]`);
  const chooseButton = zone.querySelector(`[data-style-reference-choose="${scope}"]`);
  const items = Array.isArray(references) ? references : [];
  count.textContent = `${items.length} / 9`;
  chooseButton.disabled = items.length >= 9;
  list.innerHTML = items.length
    ? items.map((reference) => {
      const title = escapeHtml(reference.title || '生图风格参考图');
      return `<article class="style-reference-card" data-style-reference-card="${escapeHtml(reference.id)}"><span class="style-reference-image-frame${reference.src ? ' is-loading' : ' is-offline'}"><img data-style-reference-image data-style-reference-id="${escapeHtml(reference.id)}" alt="${title}" hidden /><button class="style-reference-remove-button" type="button" data-style-reference-remove="${scope}" data-style-reference-id="${escapeHtml(reference.id)}" aria-label="移除${title}" title="移除这张图片">×</button></span><span class="style-reference-copy"><strong title="${title}">${title}</strong></span></article>`;
    }).join('')
    : '<div class="style-reference-empty"><span class="style-reference-mark" aria-hidden="true">＋</span><span class="style-reference-copy"><strong>尚未添加风格参考图</strong><small>可拖入多张图片，或聚焦后粘贴；最多 9 张</small></span></div>';

  list.querySelectorAll('[data-style-reference-image]').forEach((image) => {
    const reference = items.find((item) => item.id === image.dataset.styleReferenceId);
    const frame = image.closest('.style-reference-image-frame');
    if (!reference?.src) return;
    image.onload = () => {
      image.hidden = false;
      frame.classList.remove('is-loading', 'is-offline');
    };
    image.onerror = () => {
      image.hidden = true;
      frame.classList.remove('is-loading');
      frame.classList.add('is-offline');
    };
    image.src = reference.src;
  });
}

function setStyleReferenceFiles(files, scope) {
  const selected = Array.from(files || []);
  if (!selected.length) return;
  const drafts = scope === 'new' ? newProjectStyleReferenceDraft : editingStyleReferenceDraft;
  let added = 0;
  let rejected = 0;
  for (const file of selected) {
    if (drafts.length >= 9) break;
    if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024) { rejected += 1; continue; }
    let src;
    try { src = URL.createObjectURL(file); }
    catch { rejected += 1; continue; }
    drafts.push({
      id: makeId('style-reference'),
      title: cleanImageTitle(file.name) || '生图风格参考图',
      src,
      assetKey: '',
      createdAt: new Date().toISOString(),
    });
    added += 1;
  }
  if (scope === 'edit') editingStyleReferenceTouched = editingStyleReferenceTouched || added > 0;
  renderStyleReferenceEditor(scope, drafts);
  if (rejected) showToast(`${rejected} 张图片未添加；仅支持 20 MB 以内的图片。`);
  if (selected.length > added + rejected && drafts.length >= 9) showToast('风格参考图最多添加 9 张。');
}

function removeStyleReference(scope, referenceId) {
  const drafts = scope === 'new' ? newProjectStyleReferenceDraft : editingStyleReferenceDraft;
  const removed = drafts.find((reference) => reference.id === referenceId);
  if (!removed) return;
  retireStyleReferenceUrl(removed.src);
  const next = drafts.filter((reference) => reference.id !== referenceId);
  if (scope === 'new') newProjectStyleReferenceDraft = next;
  else {
    editingStyleReferenceDraft = next;
    editingStyleReferenceTouched = true;
  }
  renderStyleReferenceEditor(scope, next);
}

function retireUncommittedStyleReferences(drafts, committed = []) {
  const committedSources = new Set(committed.map((reference) => reference.src).filter(Boolean));
  drafts.forEach((reference) => {
    if (!committedSources.has(reference.src)) retireStyleReferenceUrl(reference.src);
  });
}

function resetNewProjectStyleReferenceDraft() {
  retireUncommittedStyleReferences(newProjectStyleReferenceDraft);
  newProjectStyleReferenceDraft = [];
  renderStyleReferenceEditor('new', newProjectStyleReferenceDraft);
}

function resetEditingStyleReferenceDraft() {
  const committed = projectStyleReferences(state);
  retireUncommittedStyleReferences(editingStyleReferenceDraft, committed);
  editingStyleReferenceDraft = committed.slice();
  editingStyleReferenceTouched = false;
  renderStyleReferenceEditor('edit', editingStyleReferenceDraft);
}

function createProject(settings) {
  const promptId = makeId('prompt');
  const projectState = structuredClone(defaults);
  projectState.project = settings.name.trim();
  projectState.projectBrief = settings.brief.trim();
  projectState.style = settings.style.trim() || DEFAULT_STYLE;
  projectState.styleReferences = Array.isArray(settings.styleReferences) ? settings.styleReferences.slice(0, 9) : [];
  projectState.styleReference = projectState.styleReferences[0] || null;
  projectState.consistencyRules = settings.consistencyRules.trim();
  projectState.aspectRatio = settings.aspectRatio;
  projectState.outputMode = settings.outputMode;
  projectState.nodes = [{
    id: promptId,
    type: 'prompt',
    title: '画面描述',
    prompt: '创作【主体】在【场景】中的画面，沿用项目统一风格，并在【位置】留出讲解空间。',
    x: 140,
    y: 120,
  }];
  projectState.selectedId = promptId;
  projectState.selectedIds = [promptId];
  const projectId = makeId('project');
  projectRecords.push({ id: projectId, state: projectState });
  switchProject(projectId);
  showToast(`已创建项目「${projectState.project}」。`);
}

function openProjectSettings() {
  $('#projectNameInput').value = state.project || '';
  $('#projectBriefInput').value = state.projectBrief || '';
  $('#projectStyleInput').value = state.style || '';
  editingStyleReferenceDraft = projectStyleReferences(state).slice();
  editingStyleReferenceTouched = false;
  renderStyleReferenceEditor('edit', editingStyleReferenceDraft);
  $('#projectConsistencyInput').value = state.consistencyRules || '';
  $('#projectAspectRatioInput').value = state.aspectRatio || '4:3';
  $('#projectOutputModeInput').value = state.outputMode || '场景插画';
  syncEnhancedSelectLabels();
  $('#projectSettingsDialog').showModal();
}

function openDeleteProjectConfirmation() {
  const project = projectRecords.find((item) => item.id === activeProjectId);
  if (!project) return;

  pendingProjectDeletionId = project.id;
  $('#deleteProjectExpectedName').textContent = project.state.project || '未命名项目';
  $('#deleteProjectNameConfirmation').value = '';
  $('#deleteProjectNameConfirmation').setAttribute('aria-invalid', 'false');
  $('#deleteProjectValidation').textContent = projectRecords.length <= 1
    ? '至少保留一个项目，请先创建另一个项目。'
    : '名称需完全一致。';
  $('#deleteProjectValidation').classList.remove('is-valid');
  $('#confirmDeleteProjectButton').disabled = true;
  const dialog = $('#deleteProjectDialog');
  if (!dialog.open) dialog.showModal();
  requestAnimationFrame(() => $('#deleteProjectNameConfirmation').focus());
}

function updateDeleteProjectConfirmation() {
  const project = projectRecords.find((item) => item.id === pendingProjectDeletionId);
  const expectedName = project?.state.project || '';
  const input = $('#deleteProjectNameConfirmation');
  if (projectRecords.length <= 1) {
    $('#confirmDeleteProjectButton').disabled = true;
    input.setAttribute('aria-invalid', 'false');
    $('#deleteProjectValidation').textContent = '至少保留一个项目，请先创建另一个项目。';
    $('#deleteProjectValidation').classList.remove('is-valid');
    return;
  }
  const matches = Boolean(project && projectRecords.length > 1 && input.value.trim() === expectedName);
  $('#confirmDeleteProjectButton').disabled = !matches;
  input.setAttribute('aria-invalid', String(Boolean(input.value.trim()) && !matches));
  $('#deleteProjectValidation').textContent = matches ? '名称匹配，可以删除项目。' : '名称需完全一致。';
  $('#deleteProjectValidation').classList.toggle('is-valid', matches);
}

async function confirmDeleteProject(event) {
  event.preventDefault();
  const projectId = pendingProjectDeletionId;
  const project = projectRecords.find((item) => item.id === projectId);
  const expectedName = project?.state.project || '';
  if (!project || projectRecords.length <= 1) {
    showToast('至少保留一个项目，当前项目无法删除。', 'error');
    return;
  }
  if ($('#deleteProjectNameConfirmation').value.trim() !== expectedName) {
    updateDeleteProjectConfirmation();
    $('#deleteProjectNameConfirmation').focus();
    return;
  }

  const deletingActiveProject = projectId === activeProjectId;
  deletedProjectIds.add(projectId);
  if (deletingActiveProject) {
    window.clearTimeout(promptAgentComposerSaveTimer);
    promptAgentComposerLoadToken += 1;
    revokePromptAgentAttachmentPreviews();
    promptAgentAttachments = [];
    $('#promptAgentInput').value = '';
    renderPromptAgentAttachments();
  }

  const deletedReferences = projectStyleReferences(project.state);
  projectRecords = projectRecords.filter((item) => item.id !== projectId);
  delete promptAgentStore.projects[projectId];
  persistPromptAgentStore();
  deletedReferences.forEach((reference) => retireStyleReferenceUrl(reference.src));

  if (deletingActiveProject) {
    const next = projectRecords[0];
    activeProjectId = next.id;
    state = next.state;
    if (!Array.isArray(state.selectedIds)) state.selectedIds = [];
    if (!state.selectedIds.length) {
      const fallback = state.nodes.find((node) => node.id === state.selectedId) || state.nodes.find((node) => node.type === 'prompt') || state.nodes[0];
      state.selectedIds = fallback ? [fallback.id] : [];
      state.selectedId = fallback?.id || '';
    }
    selectedEdgeIndex = null;
    isHistoryTab = false;
    activeView = 'canvas';
    templatesOpen = false;
    zoom = state.canvasCamera?.zoom ?? 1;
    panX = state.canvasCamera?.x ?? 0;
    panY = state.canvasCamera?.y ?? 0;
    cameraReady = Boolean(state.canvasCamera);

    const nextAgentComposer = promptAgentProjectData(activeProjectId);
    $('#promptAgentInput').value = nextAgentComposer.composerText || '';
    promptAgentAttachments = nextAgentComposer.composerAttachments.map((attachment) => ({ ...attachment, unavailable: attachment.kind === 'image' }));
    renderPromptAgentAttachments();
  }

  if ($('#deleteProjectDialog').open) $('#deleteProjectDialog').close();
  if ($('#projectSettingsDialog').open) $('#projectSettingsDialog').close();
  renderTemplates();
  renderAll();
  if (deletingActiveProject) {
    renderPromptAgentChat(activeProjectId);
    renderPromptAgentDrafts(activeProjectId);
    void restorePromptAgentComposer(activeProjectId);
    pendingGenerationCanvasRefresh.delete(activeProjectId);
    requestAnimationFrame(() => cameraReady ? applyCamera() : fitCanvas());
  }

  try {
    await flushPersistence();
    showToast('项目「' + expectedName + '」已删除。');
  } catch (error) {
    showToast('项目已从工作区移除，但本机保存失败：' + (error.message || '请检查浏览器存储空间。'), 'error');
  }
}

function updateModelStatus() {
  const hasEndpoint = Boolean(sharedModelConfig?.endpoint);
  $('#modelStatusLabel').textContent = hasEndpoint ? (sharedModelConfig.model || '接口已配置') : '未配置模型';
  $('#imageModelStatusIndicator').classList.toggle('is-connected', hasEndpoint);
}

function syncView() {
  const canvasVisible = activeView === 'canvas';
  $('#canvasView').hidden = !canvasVisible;
  $('#libraryView').hidden = activeView !== 'library';
  $('#templatesPage').hidden = activeView !== 'templates';
  $('#templatesView').hidden = !templatesOpen || !canvasVisible;
  $('#inspector').hidden = !canvasVisible || templatesOpen;
  const activeNav = activeView;
  document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('is-active', item.dataset.view === activeNav));
}

function setView(view) {
  activeView = view;
  templatesOpen = false;
  if (view === 'library') renderLibrary();
  if (view === 'templates') renderTemplates();
  syncView();
}

function openTemplatePanel() {
  activeView = 'canvas';
  templatesOpen = true;
  syncView();
}

function collectLibraryAssets() {
  const assets = [];
  let sequence = 0;
  for (const { id: projectId, state: projectState } of projectRecords) {
    const nodes = Array.isArray(projectState.nodes) ? projectState.nodes : [];
    const outputs = nodes.filter((node) => node.type === 'output' && node.src);
    for (const node of nodes) {
      if (!['reference', 'output'].includes(node.type) || !node.src) continue;
      assets.push({
        ...node,
        kind: 'node',
        source: node.type === 'reference' ? 'source' : 'generated',
        projectId,
        projectName: projectState.project || '未命名项目',
        createdAt: node.createdAt || '',
        sequence: sequence++,
      });
    }
    for (const item of projectState.generations || []) {
      if (!item?.src) continue;
      const linkedOutput = outputs.find((node) =>
        (item.outputNodeId && item.outputNodeId === node.id)
        || (item.id && item.id === node.generationId)
        || (!item.outputNodeId && !node.generationId && item.title === node.title && item.src === node.src),
      );
      if (linkedOutput) continue;
      assets.push({
        ...item,
        kind: 'generation',
        type: 'output',
        source: 'generated',
        outputMode: item.outputMode || '',
        projectId,
        projectName: projectState.project || '未命名项目',
        createdAt: item.createdAt || '',
        sequence: sequence++,
      });
    }
    for (const styleReference of projectStyleReferences(projectState)) {
      if (!styleReference?.src) continue;
      assets.push({
        ...styleReference,
        id: styleReference.id,
        kind: 'style-reference',
        type: 'reference',
        source: 'source',
        role: '风格参考图',
        projectId,
        projectName: projectState.project || '未命名项目',
        createdAt: styleReference.createdAt || '',
        sequence: sequence++,
      });
    }
  }
  return assets.sort((a, b) => libraryAssetTimestamp(b) - libraryAssetTimestamp(a) || a.sequence - b.sequence);
}

function libraryAssetTimestamp(asset) {
  const value = asset.createdAt || asset.updatedAt || asset.time || '';
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function libraryAssetCategory(asset) {
  const description = `${asset.outputMode || ''} ${asset.role || ''} ${asset.dimensions || ''} ${asset.type || ''}`.toLocaleLowerCase('zh-CN');
  if (asset.kind === 'style-reference' || /风格/.test(description)) return 'style';
  if (/透明|alpha/.test(description)) return 'transparent';
  if (/分解|拆分|素材组/.test(description)) return 'group';
  if (/单体|主体|png/.test(description)) return 'object';
  if (/场景/.test(description) || asset.source === 'generated') return 'scene';
  return 'other';
}

function libraryAssetCategoryLabel(asset) {
  const labels = { scene: '场景', object: '单体素材', transparent: '透明 PNG', group: '分解素材组', style: '风格参考图', other: '参考素材' };
  return labels[libraryAssetCategory(asset)] || '参考素材';
}

function libraryAssetReview(asset) {
  if (asset.source === 'source') return 'none';
  if (asset.status === '已通过') return 'approved';
  if (['待修改', '未通过', 'rejected'].includes(asset.status)) return 'rejected';
  return 'pending';
}

function libraryAssetReviewLabel(asset) {
  return ({ approved: '已通过', rejected: '未通过', pending: '待审核', none: '无需审核' })[libraryAssetReview(asset)];
}

function renderLibrary() {
  const assets = collectLibraryAssets();
  $('#assetCount').textContent = String(assets.length);
  const projectFilter = $('#libraryProjectFilter');
  const previousProject = activeLibraryProject;
  projectFilter.innerHTML = `<option value="all">全部项目</option>${projectRecords.map(({ id, state: projectState }) => `<option value="${escapeHtml(id)}">${escapeHtml(projectState.project || '未命名项目')}</option>`).join('')}`;
  if (previousProject !== 'all' && !projectRecords.some((project) => project.id === previousProject)) activeLibraryProject = 'all';
  projectFilter.value = activeLibraryProject;

  const sourceFilter = $('#librarySourceFilter');
  const typeFilter = $('#libraryTypeFilter');
  const reviewFilter = $('#libraryReviewFilter');
  const query = $('.library-search input')?.value?.trim().toLocaleLowerCase('zh-CN') || '';
  const visible = assets.filter((asset) => {
    if (activeLibraryProject !== 'all' && asset.projectId !== activeLibraryProject) return false;
    if (sourceFilter.value !== 'all' && asset.source !== sourceFilter.value) return false;
    if (typeFilter.value !== 'all' && libraryAssetCategory(asset) !== typeFilter.value) return false;
    if (reviewFilter.value !== 'all' && libraryAssetReview(asset) !== reviewFilter.value) return false;
    return !query || `${asset.title || ''} ${asset.role || ''} ${asset.projectName} ${asset.outputMode || ''}`.toLocaleLowerCase('zh-CN').includes(query);
  });

  $('#assetGrid').innerHTML = visible.map((asset) => {
    const originLabel = asset.source === 'source' ? '源素材' : '生成素材';
    const typeLabel = libraryAssetCategoryLabel(asset);
    const reviewLabel = libraryAssetReviewLabel(asset);
    const role = asset.role || asset.outputMode || asset.dimensions || (asset.type === 'output' ? '生成素材' : '参考素材');
    return `<article class="asset-card"><img class="asset-card-image" src="${escapeHtml(asset.src)}" alt="${escapeHtml(asset.title || '课件素材')}" loading="lazy"/><div class="asset-card-body"><div class="asset-card-title"><span title="${escapeHtml(asset.title || '')}">${escapeHtml(asset.title || '未命名素材')}</span></div><div class="asset-badges"><span class="asset-badge">${originLabel}</span><span class="asset-badge">${typeLabel}</span><span class="asset-badge is-${libraryAssetReview(asset)}">${reviewLabel}</span></div><p title="${escapeHtml(asset.projectName)}">${escapeHtml(asset.projectName)} · ${escapeHtml(role)}</p><div class="asset-card-actions"><button type="button" data-insert-asset="${escapeHtml(asset.id)}" data-asset-kind="${asset.kind}" data-project-id="${escapeHtml(asset.projectId)}">放入画布</button><button type="button" data-copy-image="${escapeHtml(asset.id)}" data-asset-kind="${asset.kind}" data-project-id="${escapeHtml(asset.projectId)}">复制图片</button><button class="asset-delete-button" type="button" data-delete-asset="${escapeHtml(asset.id)}" data-asset-kind="${asset.kind}" data-project-id="${escapeHtml(asset.projectId)}" aria-label="删除${escapeHtml(asset.title || '素材')}" title="删除素材">${icon('trash')}</button></div></div></article>`;
  }).join('') || '<div class="empty-history">没有符合条件的素材</div>';
}

function removeProjectNodes(projectState, nodeIds) {
  const removing = new Set(nodeIds);
  if (!removing.size) return;
  projectState.nodes = projectState.nodes.filter((node) => !removing.has(node.id));
  projectState.edges = (projectState.edges || []).filter(([from, to]) => !removing.has(from) && !removing.has(to));
  projectState.groups = (projectState.groups || [])
    .map((group) => ({ ...group, nodeIds: group.nodeIds.filter((id) => !removing.has(id)) }))
    .filter((group) => group.nodeIds.length > 1);
  projectState.selectedIds = (projectState.selectedIds || []).filter((id) => !removing.has(id));
  if (removing.has(projectState.selectedId)) projectState.selectedId = '';
  if (!projectState.selectedIds.length) {
    const fallback = projectState.nodes.find((node) => node.type === 'prompt') || projectState.nodes[0];
    projectState.selectedIds = fallback ? [fallback.id] : [];
    projectState.selectedId = fallback?.id || '';
  } else if (!projectState.selectedIds.includes(projectState.selectedId)) {
    projectState.selectedId = projectState.selectedIds[0];
  }
}

function linkedOutputNode(projectState, generation) {
  return projectState.nodes.find((node) => node.type === 'output' && (
    (generation.outputNodeId && generation.outputNodeId === node.id)
    || (generation.id && generation.id === node.generationId)
    || (!generation.outputNodeId && !node.generationId && generation.title === node.title && generation.src === node.src)
  ));
}

async function deleteLibraryAsset(projectId, kind, assetId) {
  const project = projectRecords.find((item) => item.id === projectId);
  if (!project) return;
  const projectState = project.state;
  const asset = collectLibraryAssets().find((item) => item.projectId === projectId && item.kind === kind && item.id === assetId);
  if (!asset) return showToast('这项素材已经不存在。');
  if (!window.confirm(`删除「${asset.title || '未命名素材'}」？删除后会从画布和本机素材库移除。`)) return;

  if (kind === 'style-reference') {
    projectState.styleReferences = projectStyleReferences(projectState).filter((reference) => reference.id !== assetId);
    projectState.styleReference = projectState.styleReferences[0] || null;
    const removedReference = asset;
    retireStyleReferenceUrl(removedReference.src);
  } else if (kind === 'generation') {
    const generation = projectState.generations.find((item) => item.id === assetId);
    if (generation) {
      const output = linkedOutputNode(projectState, generation);
      if (output) removeProjectNodes(projectState, [output.id]);
      projectState.generations = projectState.generations.filter((item) => item.id !== generation.id);
    }
  } else {
    const node = projectState.nodes.find((item) => item.id === assetId);
    if (node) {
      if (node.type === 'output') {
        projectState.generations = projectState.generations.filter((item) =>
          item.outputNodeId !== node.id
          && item.id !== node.generationId
          && !(!item.outputNodeId && !node.generationId && item.title === node.title && item.src === node.src),
        );
      }
      removeProjectNodes(projectState, [node.id]);
    }
  }

  if (projectId === activeProjectId) {
    state = projectState;
    renderAll();
  } else {
    renderProjectList();
    renderLibrary();
    persist();
  }
  try {
    await flushPersistence();
    showToast('素材已从画布、素材库和本机存储中删除。');
  } catch (error) {
    showToast(`素材已从工作区移除，但本机文件清理未完成：${error.message || '请检查浏览器存储。'}`, 'error');
  }
}

function getDefaultTemplates() {
  return [
    { id: 'template-white-space', name: '留白场景', category: '场景构图', detail: '主体明确，预留课件讲解空间', text: '请为【主体】创作一个【场景】画面。构图采用【视角】，主体放在【位置】，在【留白区域】留出干净空间用于课件文字。沿用项目统一风格，画面简洁、层次清晰，不添加文字。' },
    { id: 'template-subject', name: '主体素材', category: '单体素材', detail: '生成单个物件或角色，可用于复用', text: '生成一个【主体】，外观参考已连接图片中的【造型特征】。保持【颜色与材质】，使用【视角】展示完整形态，背景为透明或干净纯色，不添加多余物件与文字。' },
    { id: 'template-composition', name: '多图合成', category: '参考图合成', detail: '指定不同参考图分别影响什么', text: '以参考图 A 的【主体】为画面主体，参考图 B 仅用于【场景/色彩/风格】。将主体放置在【位置】，与【环境元素】自然融合。保持主体关键造型不变，并沿用项目风格。' },
    { id: 'template-series', name: '系列场景延展', category: '系列场景', detail: '沿用统一世界观，扩展多个场景', text: '在同一课件世界观中创作【场景主题】。复用项目中已确认的色彩、材质、光线和 3D 质感；本张画面重点表现【新场景元素】，同时与已通过素材保持视觉一致。画幅【比例】。' },
    { id: 'template-parts', name: '完整与拆分', category: '单体素材', detail: '同一主体输出完整图和单体素材', text: '根据参考图生成【主体】。第一张展示完整状态；再分别输出【拆分部件】的单体素材。保持每个部件的造型、配色和材质一致，背景透明，边缘干净，便于课件中单独摆放。' },
  ];
}

function getDefaultTemplateCategory(template) {
  const categories = {
    'template-white-space': '场景构图',
    'template-subject': '单体素材',
    'template-composition': '参考图合成',
    'template-series': '系列场景',
    'template-parts': '单体素材',
  };
  return categories[template?.id] || '通用';
}

function templateCardMarkup(template, index, management = false) {
  const templateIcons = ['image', 'cut', 'layers', 'text'];
  const category = template.category || getDefaultTemplateCategory(template);
  const actions = management
    ? `<button class="template-edit" type="button" data-edit-template="${escapeHtml(template.id)}">编辑</button><button class="template-delete" type="button" data-delete-template="${escapeHtml(template.id)}" aria-label="删除模板：${escapeHtml(template.name)}" title="删除模板">${icon('trash')}</button>`
    : `<button class="template-delete" type="button" data-delete-template="${escapeHtml(template.id)}" aria-label="删除模板：${escapeHtml(template.name)}" title="删除模板">${icon('trash')}</button>`;
  return `<article class="template-card"><div class="template-card-heading"><div class="template-icon">${icon(templateIcons[index % templateIcons.length])}</div><div class="template-card-copy"><h3>${escapeHtml(template.name)}</h3><p>${escapeHtml(template.detail || '')}</p></div><span class="template-category-tag">${escapeHtml(category)}</span></div><div class="template-preview">${escapeHtml(template.text)}</div><div class="template-card-actions"><button class="template-apply" type="button" data-apply-template="${escapeHtml(template.id)}">套用到描述</button>${actions}</div></article>`;
}

function renderTemplates() {
  const drawer = $('#templateGrid');
  if (drawer) drawer.innerHTML = globalTemplates.map((template, index) => templateCardMarkup(template, index)).join('') || '<div class="empty-history">还没有提示词模板</div>';

  const categorySelect = $('#templateCategoryFilter');
  const pageGrid = $('#templatePageGrid');
  if (!categorySelect || !pageGrid) return;
  const previousCategory = activeTemplateCategory || categorySelect.value || 'all';
  const categories = [...new Set(globalTemplates.map((template) => template.category || getDefaultTemplateCategory(template)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  categorySelect.innerHTML = `<option value="all">全部分类</option>${categories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join('')}`;
  activeTemplateCategory = categories.includes(previousCategory) ? previousCategory : 'all';
  categorySelect.value = activeTemplateCategory;
  const query = $('#templateSearchInput')?.value?.trim().toLocaleLowerCase('zh-CN') || '';
  const filtered = globalTemplates.filter((template) => {
    const category = template.category || getDefaultTemplateCategory(template);
    if (activeTemplateCategory !== 'all' && category !== activeTemplateCategory) return false;
    return !query || `${template.name} ${template.detail || ''} ${category} ${template.text}`.toLocaleLowerCase('zh-CN').includes(query);
  });
  $('#templateTotal').textContent = `${filtered.length} 个模板`;
  pageGrid.innerHTML = filtered.map((template, index) => templateCardMarkup(template, index, true)).join('')
    || `<div class="empty-history">${globalTemplates.length ? '没有符合条件的模板' : '还没有模板，点击“新建模板”沉淀第一条可复用提示词。'}</div>`;
}

function deleteTemplate(templateId) {
  const template = globalTemplates.find((item) => item.id === templateId);
  if (!template || !window.confirm(`删除「${template.name}」模板？`)) return;
  globalTemplates = globalTemplates.filter((item) => item.id !== templateId);
  persist();
  renderTemplates();
  showToast(`已删除「${template.name}」模板。`);
}

function openTemplateEditor(templateId = '') {
  const template = globalTemplates.find((item) => item.id === templateId);
  $('#templateEditorForm').reset();
  $('#templateIdInput').value = template?.id || '';
  $('#templateNameInput').value = template?.name || '';
  $('#templateCategoryInput').value = template?.category || '通用';
  $('#templateDetailInput').value = template?.detail || '';
  $('#templateTextInput').value = template?.text || '';
  $('#templateEditorTitle').textContent = template ? '编辑提示词模板' : '新建提示词模板';
  $('#templateEditorDialog').showModal();
  requestAnimationFrame(() => $('#templateNameInput').focus());
}

function saveTemplateFromEditor(event) {
  event.preventDefault();
  const id = $('#templateIdInput').value || makeId('template');
  const name = $('#templateNameInput').value.trim();
  const category = $('#templateCategoryInput').value.trim() || '通用';
  const detail = $('#templateDetailInput').value.trim();
  const text = $('#templateTextInput').value.trim();
  if (!name || !text) return;
  const existingIndex = globalTemplates.findIndex((template) => template.id === id);
  const updated = { id, name, category, detail, text };
  if (existingIndex >= 0) globalTemplates[existingIndex] = { ...globalTemplates[existingIndex], ...updated };
  else globalTemplates.unshift(updated);
  activeTemplateCategory = 'all';
  $('#templateSearchInput').value = '';
  $('#templateEditorDialog').close();
  persist();
  renderTemplates();
  showToast(existingIndex >= 0 ? `已保存「${name}」模板。` : `已添加「${name}」模板。`);
}

function makeId(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function getNewNodePosition(type) {
  const rect = canvasViewport.getBoundingClientRect();
  const center = canvasPointFromClient(rect.left + rect.width / 2, rect.top + rect.height / 2);
  const width = type === 'output' ? 280 : type === 'prompt' ? 292 : type === 'compose' ? 250 : 216;
  return { x: center.x - width / 2, y: center.y - 90 };
}

function addNode(type, extra = {}) {
  const count = state.nodes.length;
  const position = getNewNodePosition(type);
  const node = {
    id: makeId(type), type,
    x: position.x + (count % 3) * 24,
    y: position.y + (count % 3) * 24,
    createdAt: new Date().toISOString(),
    title: type === 'reference' ? '新参考图' : type === 'prompt' ? '新描述' : type === 'compose' ? '合成画面' : '生成结果',
    ...extra,
  };
  if (type === 'prompt') node.prompt = '创作【主体】在【场景】中的画面，沿用项目统一风格，并在【位置】留出讲解空间。';
  if (type === 'compose') node.prompt = '';
  if (type === 'output') {
    node.status = node.status || '待审核';
    node.dimensions = node.dimensions || `${state.aspectRatio} · 新版本`;
    node.outputMode = node.outputMode || state.outputMode || '场景插画';
  }
  state.nodes.push(node);
  state.selectedId = node.id;
  state.selectedIds = [node.id];
  renderAll();
  return node;
}

function groupSelectedNodes() {
  const selected = (state.selectedIds || []).filter((id) => state.nodes.some((node) => node.id === id));
  if (selected.length < 2) return showToast('按住 Shift 再点击其他节点，然后按 ⌘/Ctrl+G 分组。');
  const related = state.groups.filter((group) => group.nodeIds.some((id) => selected.includes(id)));
  const members = [...new Set([...selected, ...related.flatMap((group) => group.nodeIds)])];
  state.groups = state.groups.filter((group) => !related.includes(group));
  state.groups.push({ id: makeId('group'), name: `节点组 ${state.groups.length + 1}`, nodeIds: members });
  state.selectedIds = members;
  state.selectedId = members[0];
  renderAll();
  showToast(`已将 ${members.length} 个节点编组。`);
}

function ungroupSelectedNodes() {
  const selected = new Set(state.selectedIds || []);
  const before = state.groups.length;
  state.groups = state.groups.filter((group) => !group.nodeIds.some((id) => selected.has(id)));
  if (state.groups.length === before) return showToast('先选择一个已编组的节点，再按 ⌘/Ctrl+Shift+G 取消编组。');
  renderAll();
  showToast('已取消编组。');
}

function duplicateNodes(nodeIds) {
  const originals = state.nodes.filter((node) => nodeIds.includes(node.id));
  if (!originals.length) return [];
  const idMap = new Map(originals.map((node) => [node.id, makeId(node.type)]));
  const copies = originals.map((node) => ({ ...structuredClone(node), id: idMap.get(node.id), x: node.x + 28, y: node.y + 28, title: `${node.title} 副本` }));
  const copiedEdges = state.edges.filter(([from, to]) => idMap.has(from) && idMap.has(to)).map(([from, to]) => [idMap.get(from), idMap.get(to)]);
  const selectedGroups = state.groups.filter((group) => group.nodeIds.some((id) => idMap.has(id)));
  selectedGroups.forEach((group) => state.groups.push({ id: makeId('group'), name: `${group.name || '节点组'} 副本`, nodeIds: group.nodeIds.filter((id) => idMap.has(id)).map((id) => idMap.get(id)) }));
  state.nodes.push(...copies);
  state.edges.push(...copiedEdges);
  state.selectedIds = copies.map((node) => node.id);
  state.selectedId = copies[0].id;
  renderAll();
  return state.selectedIds;
}

function deleteNodes(nodeIds) {
  const removing = new Set(nodeIds);
  if (!removing.size) return;
  state.nodes = state.nodes.filter((node) => !removing.has(node.id));
  state.edges = state.edges.filter(([from, to]) => !removing.has(from) && !removing.has(to));
  state.groups = state.groups.map((group) => ({ ...group, nodeIds: group.nodeIds.filter((id) => !removing.has(id)) })).filter((group) => group.nodeIds.length > 1);
  state.selectedIds = state.selectedIds.filter((id) => !removing.has(id));
  if (!state.selectedIds.length) {
    const fallback = state.nodes.find((node) => node.type === 'prompt') || state.nodes[0];
    state.selectedIds = fallback ? [fallback.id] : [];
  }
  state.selectedId = state.selectedIds[0] || '';
  selectedEdgeIndex = null;
  renderAll();
}

function toggleComposeMode(nodeId) {
  const node = state.nodes.find((item) => item.id === nodeId);
  if (!node || node.type !== 'prompt') return;
  node.composeMode = !node.composeMode;
  state.selectedId = nodeId;
  state.selectedIds = [nodeId];
  renderAll();
  showToast(node.composeMode ? '已在描述节点中开启多图合成。' : '已关闭多图合成模式。');
}

const reservedMaterialTitles = new Set();

function nextMaterialTitle() {
  const used = new Set([
    ...state.nodes.map((node) => node.title),
    ...reservedMaterialTitles,
  ]);
  let index = 1;
  while (used.has(`素材${index}`)) index += 1;
  const title = `素材${index}`;
  reservedMaterialTitles.add(title);
  return title;
}

function cleanImageTitle(value = '') {
  let name = String(value || '').trim();
  if (!name) return '';
  try { name = decodeURIComponent(name); } catch {}
  name = name.split(/[?#]/, 1)[0].split(/[\\/]/).pop().trim();
  name = name.replace(/\.[^.]+$/, '').trim();
  if (!name || /^(image|img|picture|blob|unknown|untitled|pasted image|剪贴板图片)([-_\s(].*)?$/i.test(name)) return '';
  return name.slice(0, 40);
}

function clipboardImageTitle(file, clipboardData) {
  const fileTitle = cleanImageTitle(file?.name);
  if (fileTitle) return fileTitle;

  const html = clipboardData?.getData('text/html');
  if (html) {
    const image = new DOMParser().parseFromString(html, 'text/html').querySelector('img');
    const metadataTitle = cleanImageTitle(image?.getAttribute('alt') || image?.getAttribute('title'));
    if (metadataTitle) return metadataTitle;
  }

  const uri = (clipboardData?.getData('text/uri-list') || clipboardData?.getData('text/plain') || '')
    .split(/\r?\n/).find((line) => line && !line.startsWith('#'))?.trim();
  if (/^(file:|https?:)/i.test(uri || '')) {
    try {
      const filename = new URL(uri).pathname.split('/').pop();
      const metadataTitle = cleanImageTitle(filename);
      if (metadataTitle && /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(filename)) return metadataTitle;
    } catch {}
  }
  return nextMaterialTitle();
}

function beginReferenceUpload() {
  $('#fileInput').click();
}

async function onReferenceUpload(file, preferredTitle = '', { connectToPrompt = true } = {}) {
  if (!file) return;
  if (!file.type.startsWith('image/')) return showToast('请选择图片文件。');
  const extension = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
  const title = cleanImageTitle(preferredTitle) || cleanImageTitle(file.name) || nextMaterialTitle();
  const label = file.name && cleanImageTitle(file.name) ? file.name : `${title}.${extension}`;
  const node = addNode('reference', { title, label, role: '风格与质感', src: URL.createObjectURL(file) });
  const promptNode = state.nodes.find((item) => item.type === 'prompt');
  if (connectToPrompt && promptNode && !state.edges.some(([from, to]) => from === node.id && to === promptNode.id)) state.edges.push([node.id, promptNode.id]);
  renderAll();
  try {
    await flushPersistence();
    showToast('参考图已加入画布并保存在本机。');
  } catch (error) {
    showToast(`参考图已加入画布，但本机保存失败：${error.message}`);
  }
}

function saveModelDialog() {
  openGlobalSettings('image-model');
}

function readModelConfigForm() {
  return {
    endpoint: $('#endpointInput').value.trim(),
    model: normalizeModelName($('#modelInput').value),
    appId: $('#appIdInput').value.trim(),
    appKey: $('#appKeyInput').value.trim(),
  };
}

function normalizeModelName(value) {
  return String(value || '').trim()
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-')
    .replace(/[\u200B\uFEFF]/g, '');
}

async function checkModelConfig() {
  const button = $('#testModelConfig');
  const result = $('#modelTestResult');
  const config = readModelConfigForm();
  $('#modelInput').value = config.model;
  if (!config.endpoint || !config.model || !config.appId || !config.appKey) {
    result.textContent = '请填写接口地址、模型名称、App ID 和 App Key。App ID / Key 是鉴权信息，模型名称是请求体中的 model 字段。';
    result.hidden = false;
    return;
  }
  button.disabled = true;
  button.textContent = '正在测试…';
  result.textContent = '正在发送实际生图请求；此操作会调用模型服务。';
  result.hidden = false;
  try {
    const response = await window.ModelAdapter.generateImage({
      prompt: '生成一张简洁的教学插画：白色背景中央放一颗红苹果，画面干净，无文字。',
    }, config);
    result.textContent = response.imageUrl
      ? '测试成功：模型已返回图片，测试图未保存到画布。'
      : '接口已响应，但没有返回可识别的图片。';
  } catch (error) {
    const message = error.message || '';
    const diagnosis = /model not found|unknown model|model does not exist/i.test(message)
      ? '接口拒绝了请求中的 model 名称。App ID / Key 已与模型名称分开；请核对 TAL 模型控制台中的调用模型 ID。'
      : /lacks access privileges|403|forbidden/i.test(message)
        ? '该 App ID 没有当前模型的调用权限，请在 TAL 模型控制台核对授权应用。'
        : /401|unauthorized|invalid.*(key|credential)|authentication/i.test(message)
          ? '鉴权未通过。请确认 App ID 和 App Key 分别填写，没有把“Bearer ”前缀或冒号填进任一输入框。'
          : '';
    result.textContent = diagnosis ? `${diagnosis}\n接口返回：${message}` : message || '生图测试失败，请检查接口配置。';
  } finally {
    button.disabled = false;
    button.textContent = '测试生图';
  }
}

async function loadModelCatalog() {
  const button = $('#loadModelCatalog');
  const result = $('#modelTestResult');
  const config = readModelConfigForm();
  if (!config.endpoint || !config.appId || !config.appKey) {
    result.textContent = '请先填写接口地址、App ID 和 App Key。';
    result.hidden = false;
    return;
  }
  button.disabled = true;
  button.textContent = '正在读取…';
  result.hidden = false;
  result.textContent = '正在读取接口提供的模型列表，不会生成图片。';
  try {
    const models = await window.ModelAdapter.listModels(config);
    const datalist = $('#availableModelNames');
    datalist.innerHTML = models.map((model) => `<option value="${escapeHtml(model)}"></option>`).join('');
    result.textContent = models.length
      ? `读取到 ${models.length} 个模型 ID。点击「模型名称」输入框可查看列表；当前填写值「${config.model || '空'}」没有被改动。`
      : '接口已响应，但没有提供可识别的模型列表。请保持模型名称为 TAL 控制台或调用示例中的 model 值。';
  } catch (error) {
    result.textContent = `无法读取模型列表：${error.message || error}\n这不一定代表生图接口不可用；可继续填写控制台给出的模型名称。`;
  } finally {
    button.disabled = false;
    button.textContent = '读取模型列表';
  }
}

async function runGeneration(promptNodeId = null, triggerButton = null, requestedProjectId = activeProjectId) {
  const projectId = requestedProjectId;
  if (deletedProjectIds.has(projectId)) return;
  const projectRecord = projectRecords.find((project) => project.id === projectId);
  if (!projectRecord) return;
  const projectState = projectRecord.state;
  const promptNode = resolvePromptNode(projectState, promptNodeId);
  if (!promptNode) { showToast('先添加一个描述节点，再开始生成。'); return; }
  const promptSnapshot = {
    id: promptNode.id,
    type: promptNode.type,
    title: promptNode.title,
    prompt: String(promptNode.prompt || ''),
    composeMode: Boolean(promptNode.composeMode),
    outputMode: promptNode.outputMode || projectState.outputMode || '场景插画',
    generationCount: normalizeGenerationCount(promptNode.generationCount ?? generationCount),
    x: Number(promptNode.x) || 0,
    y: Number(promptNode.y) || 0,
  };
  if (!promptSnapshot.prompt.trim()) { showToast('先补充一段画面描述，再开始生成。'); return; }

  const referenceIds = projectState.edges.filter(([, to]) => to === promptSnapshot.id).map(([from]) => from);
  const connectedReferences = referenceIds
    .map((id) => projectState.nodes.find((node) => node.id === id))
    .filter((node) => node?.src && ['reference', 'output'].includes(node.type))
    .map((node) => ({
      title: String(node.title || '参考素材'),
      role: String(node.role || (node.type === 'output' ? '已确认的项目素材' : '参考图')),
      image: String(node.src),
    }));
  const styleReferences = projectStyleReferences(projectState).filter((reference) => reference.src);
  const references = [
    ...styleReferences.map((reference, index) => ({
      kind: 'style-reference',
      title: String(reference.title || `项目风格参考图 ${index + 1}`),
      role: `项目生图风格参考图 ${index + 1}。必须参考此图的画风、配色、质感、光照与细节表现；只借鉴风格，不复制图中主体、构图、场景或具体内容。`,
      image: String(reference.src),
    })),
    ...connectedReferences,
  ];
  const context = {
    projectId,
    projectName: String(projectState.project || '未命名项目'),
    projectState,
    promptNode: promptSnapshot,
    projectBrief: String(projectState.projectBrief || ''),
    consistencyRules: String(projectState.consistencyRules || ''),
    style: String(projectState.style || DEFAULT_STYLE),
    aspectRatio: String(projectState.aspectRatio || '1:1'),
    outputMode: String(promptSnapshot.outputMode || projectState.outputMode || '场景插画'),
    modelConfig: structuredClone(sharedModelConfig),
    references,
  };
  const batchId = makeId('generation-batch');
  const batchSize = promptSnapshot.generationCount;
  const requestJobs = Array.from({ length: batchSize }, (_, index) => ({
    id: makeId('generation-job'),
    index,
  }));
  const batch = {
    id: batchId,
    projectId,
    promptNodeId: promptSnapshot.id,
    projectName: context.projectName,
    total: batchSize,
    completed: 0,
    references,
  };
  generationBatches.set(batchId, batch);
  requestJobs.forEach((job) => generationJobs.set(job.id, {
    ...job,
    batchId,
    projectId,
    promptNodeId: promptSnapshot.id,
    projectName: context.projectName,
  }));
  renderProjectList();
  updateGenerationControls();
  if (triggerButton?.isConnected) {
    triggerButton.disabled = true;
    triggerButton.setAttribute('aria-busy', 'true');
    triggerButton.innerHTML = `${generationSpinnerMarkup()}生成中 0/${batchSize}`;
  }

  const referenceNotes = context.references.map((reference, index) => `参考图${index + 1}「${reference.title}」用途：${reference.role}`).join('\n');
  const outputRequirements = {
    '场景插画': '输出一张完整课件场景插画。',
    '单体素材': '只输出主体素材，完整呈现主体，便于后续复用。',
    '透明背景 PNG': '只保留主体并输出带 alpha 通道的透明背景 PNG。',
    '分解素材组': '将主体拆分为一组可单独使用的素材，并保持各部分风格统一。',
  };
  const finalPrompt = [
    context.promptNode.prompt,
    context.projectBrief && `项目背景：${context.projectBrief}`,
    context.consistencyRules && `全局一致性规则：${context.consistencyRules}`,
    `画幅比例：${context.aspectRatio}。请按此宽高比例安排构图。`,
    `场景类型：${context.outputMode}。${outputRequirements[context.outputMode] || ''}`,
    (context.promptNode.type === 'compose' || context.promptNode.composeMode) && `多图合成：将所有连接的参考素材组合到同一张画面中，并按各参考图用途分别保留主体、场景、色彩或风格特征。`,
    context.references.some((reference) => reference.kind === 'style-reference')
      ? '【项目生图风格参考图】请分别参考所有已提供的项目风格参考图，并与项目统一风格提示词共同应用；只借鉴画风、色彩关系、光照、材质和细节表现，不复制任何参考图中的主体、构图、场景或具体内容。'
      : '',
    referenceNotes,
  ].filter(Boolean).join('\n\n');
  let generatedCount = 0;
  let finalSaveError = null;

  try {
    const modelReferences = await prepareModelReferences(context.references);
    const results = await Promise.allSettled(requestJobs.map(async (job) => {
      try {
        const result = await window.ModelAdapter.generateImage({
          prompt: finalPrompt,
          projectStyle: context.style,
          references: modelReferences,
          aspectRatio: context.aspectRatio,
          outputMode: context.outputMode,
        }, context.modelConfig);
        const imageSrc = result?.imageUrl;
        if (deletedProjectIds.has(projectId) || !projectRecords.some((project) => project.id === projectId)) return null;
        if (!imageSrc) throw new Error('模型接口没有返回可识别的图片，未创建生成结果。');

        const ownerState = context.projectState;
        const siblingOutputs = ownerState.nodes.filter((node) => node.type === 'output' && (
          node.sourcePromptId === context.promptNode.id
          || ownerState.edges.some(([from, to]) => from === context.promptNode.id && to === node.id)
        ));
        const outputIndex = siblingOutputs.length;
        const generationId = makeId('history');
        const createdAt = new Date().toISOString();
        const outputNode = {
          id: makeId('output'),
          type: 'output',
          x: context.promptNode.x + 340 + outputIndex * 300,
          y: context.promptNode.y,
          title: `${context.promptNode.title || '新场景'} · ${outputIndex ? `版本 ${outputIndex + 1}` : '结果'}`,
          role: '生成结果',
          src: imageSrc,
          status: '待审核',
          dimensions: `${context.aspectRatio} · 新版本`,
          outputMode: context.outputMode,
          createdAt,
          generationId,
          sourcePromptId: context.promptNode.id,
        };
        ownerState.nodes.push(outputNode);
        if (ownerState.nodes.some((node) => node.id === context.promptNode.id)) {
          ownerState.edges.push([context.promptNode.id, outputNode.id]);
        }
        ownerState.generations.unshift({
          id: generationId,
          title: outputNode.title,
          status: outputNode.status,
          time: '刚刚',
          createdAt,
          src: imageSrc,
          outputMode: context.outputMode,
          sourcePromptId: context.promptNode.id,
          outputNodeId: outputNode.id,
        });
        generatedCount += 1;
        refreshCompletedGeneration(context.projectId);
        persist();
        try { await flushPersistence(); } catch {}
        return outputNode;
      } finally {
        generationJobs.delete(job.id);
        batch.completed += 1;
        renderProjectList();
        updateGenerationControls();
      }
    }));

    if (deletedProjectIds.has(projectId)) return;
    const failedResults = results.filter((result) => result.status === 'rejected');
    if (generatedCount) {
      persist();
      try { await flushPersistence(); }
      catch (error) { finalSaveError = error; }
    }

    if (finalSaveError) {
      showToast(`${generatedCount} 张图片已返回并加入「${context.projectName}」，但本机保存失败：${finalSaveError.message || '请检查浏览器存储空间。'}`);
    } else if (generatedCount && failedResults.length) {
      showToast(`${generatedCount} 张图片已保存到「${context.projectName}」，另有 ${failedResults.length} 张生成失败。`);
    } else if (generatedCount) {
      showToast(`${generatedCount} 张图片已生成并保存到「${context.projectName}」，等待审核。`);
    } else {
      const detail = failedResults[0]?.reason?.message || '请检查模型接口。';
      showToast(`「${context.projectName}」的 ${batchSize} 张图片均生成失败：${detail}`);
    }
  } catch (error) {
    if (deletedProjectIds.has(projectId)) return;
    const detail = error.message || '请检查模型接口。';
    showToast(generatedCount
      ? `${generatedCount} 张图片已加入「${context.projectName}」，批量任务中断：${detail}`
      : `「${context.projectName}」生成失败：${detail}`);
  } finally {
    requestJobs.forEach((job) => generationJobs.delete(job.id));
    generationBatches.delete(batchId);
    cleanupRetiredStyleReferenceUrls();
    renderProjectList();
    updateGenerationControls();
    if (generatedCount) refreshCompletedGeneration(context.projectId);
  }
}

async function imageBlobFromSource(src) {
  if (src.startsWith('data:')) {
    const response = await fetch(src);
    return response.blob();
  }
  try {
    const response = await fetch(src, { mode: 'cors' });
    if (!response.ok) throw new Error('无法读取图片数据');
    return response.blob();
  } catch (error) {
    if (!/^https?:\/\//i.test(src)) throw error;
    const response = await fetch('/api/cache-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: src }),
    });
    if (!response.ok) {
      const details = await response.json().catch(() => ({}));
      throw new Error(details.message || '无法从图片服务器读取素材');
    }
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) throw new Error('图片服务器返回的内容不是图片');
    return blob;
  }
}

async function copyImage(nodeId, projectId = activeProjectId, kind = 'node') {
  const node = collectLibraryAssets().find((item) => item.projectId === projectId && item.id === nodeId && item.kind === kind)
    || projectRecords.flatMap((project) => project.state.nodes).find((item) => item.id === nodeId);
  if (!node?.src) return showToast('没有可复制的图片。');
  try {
    const png = await imageAsPngBlob(node.src);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    showToast('图片已复制，可以粘贴到课件中。');
  } catch {
    showToast('浏览器暂不支持图片剪贴板；可以使用下载图片。');
  }
}

async function downloadImage(nodeId) {
  const node = state.nodes.find((item) => item.id === nodeId);
  if (!node?.src) return showToast('没有可下载的图片。');
  try {
    const png = await imageAsPngBlob(node.src);
    const url = URL.createObjectURL(png);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${node.title || '课件素材'}.png`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('已开始下载 PNG 图片。');
  } catch {
    showToast('图片无法转换为 PNG，请检查图片地址或跨域设置。');
  }
}

async function imageAsPngBlob(src) {
  const source = await imageBlobFromSource(src);
  const bitmap = await createImageBitmap(source);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  bitmap.close?.();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('PNG 转换失败')), 'image/png'));
}

async function prepareModelReferences(references) {
  return Promise.all(references.map(async (reference) => {
    if (!/^(blob:|data:image\/svg\+xml)/i.test(reference.image || '')) return reference;
    try {
      return { ...reference, image: await imageAsPngDataUrl(reference.image) };
    } catch (error) {
      throw new Error(`无法读取参考图「${reference.title}」：${error.message || '图片格式不受支持'}`);
    }
  }));
}

async function imageAsPngDataUrl(src) {
  const blob = await imageBlobFromSource(src);
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器无法读取图片画布');
  context.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  return canvas.toDataURL('image/png');
}

async function handleRemoveBackground(nodeId, triggerButton = null) {
  const node = state.nodes.find((item) => item.id === nodeId);
  if (!node?.src) return showToast('当前节点没有可抠图的图片。');
  if (triggerButton) { triggerButton.disabled = true; triggerButton.textContent = '抠图中…'; }
  try {
    const references = await prepareModelReferences([{ title: node.title, role: '需要抠出的单体主体；完整保留外形、颜色和细节，不添加新物体', image: node.src }]);
    const result = await window.ModelAdapter.removeBackground({
      prompt: '对输入图片执行单体抠图：只保留原图主体，精确移除背景，保持主体的外形、颜色、纹理和细节不变；输出真正带 alpha 透明通道的 PNG，不要用棋盘格或纯色模拟透明背景。',
      references,
      aspectRatio: state.aspectRatio,
      outputMode: '透明背景 PNG',
    }, sharedModelConfig);
    if (!result.imageUrl) throw new Error('模型没有返回抠图结果。');
    const generationId = makeId('history');
    const createdAt = new Date().toISOString();
    const cutoutNode = {
      id: makeId('output'),
      type: 'output',
      x: node.x + 340,
      y: node.y + 18,
      title: `${node.title} · 透明 PNG`,
      role: '透明背景 PNG',
      src: result.imageUrl,
      status: '待审核',
      dimensions: `${state.aspectRatio} · 透明 PNG`,
      outputMode: '透明背景 PNG',
      createdAt,
      generationId,
    };
    state.nodes.push(cutoutNode);
    state.edges.push([node.id, cutoutNode.id]);
    state.selectedId = cutoutNode.id;
    state.selectedIds = [cutoutNode.id];
    state.generations.unshift({ id: generationId, title: cutoutNode.title, status: cutoutNode.status, time: '刚刚', createdAt, outputMode: cutoutNode.outputMode, src: cutoutNode.src, outputNodeId: cutoutNode.id });
    renderAll();
    await flushPersistence();
    showToast('透明 PNG 已生成并保存在本机，等待审核。');
  } catch (error) {
    showToast(error.message || '抠图失败，请检查模型接口。');
  } finally {
    if (triggerButton?.isConnected) { triggerButton.disabled = false; triggerButton.innerHTML = `${icon('cut')}抠透明 PNG`; }
  }
}

function updateNodePosition(nodeId, x, y) {
  const node = state.nodes.find((item) => item.id === nodeId);
  if (!node) return;
  node.x = x;
  node.y = y;
  const element = nodeLayer.querySelector(`[data-node-id="${nodeId}"]`);
  if (element) {
    element.style.left = `${node.x}px`;
    element.style.top = `${node.y}px`;
  }
  renderGroupFrames();
  renderEdges();
}

function updateNodePositions(ids, origins, deltaX, deltaY) {
  ids.forEach((nodeId) => {
    const node = state.nodes.find((item) => item.id === nodeId);
    const origin = origins[nodeId];
    if (!node || !origin) return;
    node.x = origin.x + deltaX;
    node.y = origin.y + deltaY;
    const element = nodeLayer.querySelector(`[data-node-id="${nodeId}"]`);
    if (element) { element.style.left = `${node.x}px`; element.style.top = `${node.y}px`; }
  });
  renderGroupFrames();
  renderEdges();
}

function selectNode(nodeId, { additive = false, renderCanvas = true } = {}) {
  selectedEdgeIndex = null;
  let selection = state.selectedIds || [];
  if (additive) {
    selection = selection.includes(nodeId) ? selection.filter((id) => id !== nodeId) : [...selection, nodeId];
    if (!selection.length) selection = [nodeId];
  } else {
    const group = state.groups.find((item) => item.nodeIds.includes(nodeId));
    selection = group ? [...group.nodeIds] : [nodeId];
  }
  state.selectedIds = selection;
  state.selectedId = selection.includes(nodeId) ? nodeId : selection[0];
  if (renderCanvas) renderNodes();
  else nodeLayer.querySelectorAll('[data-node-id]').forEach((element) => {
    const selected = state.selectedIds.includes(element.dataset.nodeId);
    element.classList.toggle('is-selected', selected && element.dataset.nodeId === state.selectedId);
    element.classList.toggle('is-multi-selected', selected && element.dataset.nodeId !== state.selectedId);
  });
  renderInspector();
  updateGenerationControls();
}

function expandGroupedSelection(ids) {
  const selection = new Set(ids);
  state.groups.forEach((group) => {
    if (group.nodeIds.some((id) => selection.has(id))) group.nodeIds.forEach((id) => selection.add(id));
  });
  return [...selection];
}

function applyMarqueeSelection(ids, activeId = '') {
  state.selectedIds = ids;
  state.selectedId = ids.includes(activeId) ? activeId : (ids.at(-1) || '');
  nodeLayer.querySelectorAll('.graph-node').forEach((element) => {
    const selected = ids.includes(element.dataset.nodeId);
    element.classList.toggle('is-selected', selected && element.dataset.nodeId === state.selectedId);
    element.classList.toggle('is-multi-selected', selected && element.dataset.nodeId !== state.selectedId);
  });
}

function selectEdge(index) {
  if (!state.edges[index]) return;
  selectedEdgeIndex = index;
  isHistoryTab = false;
  renderEdges();
}

function disconnectEdge(index) {
  if (!state.edges[index]) return;
  state.edges.splice(index, 1);
  selectedEdgeIndex = null;
  renderAll();
}

function canvasPointFromClient(clientX, clientY) {
  const rect = canvasViewport.getBoundingClientRect();
  return { x: (clientX - rect.left - panX) / zoom, y: (clientY - rect.top - panY) / zoom };
}

function canvasScreenPointFromClient(clientX, clientY) {
  const rect = canvasViewport.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top };
}

function findCanvasPort(clientX, clientY, requiredType = null) {
  let nearest = null;
  let nearestDistance = Infinity;
  nodeLayer.querySelectorAll('[data-port]').forEach((port) => {
    if (requiredType && port.dataset.port !== requiredType) return;
    const rect = port.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const distance = Math.hypot(clientX - centerX, clientY - centerY);
    if (distance <= 15 && distance < nearestDistance) {
      nearest = port;
      nearestDistance = distance;
    }
  });
  return nearest;
}

function beginConnectionDrag(event, port) {
  if (event.button !== 0 || port.dataset.port !== 'out') return;
  const sourceId = port.dataset.nodeId;
  if (!state.nodes.some((node) => node.id === sourceId)) return;
  event.preventDefault();
  event.stopPropagation();
  const rect = port.getBoundingClientRect();
  const startPoint = canvasScreenPointFromClient(rect.left + rect.width / 2, rect.top + rect.height / 2);
  connectionDragging = {
    sourceId,
    pointerId: event.pointerId,
    startPoint,
    point: canvasScreenPointFromClient(event.clientX, event.clientY),
  };
  try { port.setPointerCapture(event.pointerId); } catch {}
  updateConnectionDrag(event);
}

function updateConnectionDrag(event) {
  if (!connectionDragging || event.pointerId !== connectionDragging.pointerId) return;
  const drag = connectionDragging;
  drag.point = canvasScreenPointFromClient(event.clientX, event.clientY);
  const targetPort = findCanvasPort(event.clientX, event.clientY, 'in');
  const targetId = targetPort?.dataset.nodeId;
  const isValidTarget = targetId && targetId !== drag.sourceId;
  nodeLayer.querySelectorAll('.node-port-in.is-connect-target').forEach((port) => port.classList.remove('is-connect-target'));
  if (isValidTarget) targetPort.classList.add('is-connect-target');
  renderEdges();
}

function finishConnectionDrag(event) {
  if (!connectionDragging || event.pointerId !== connectionDragging.pointerId) return;
  const drag = connectionDragging;
  connectionDragging = null;
  try {
    const sourcePort = nodeLayer.querySelector(`[data-port="out"][data-node-id="${drag.sourceId}"]`);
    sourcePort?.releasePointerCapture(event.pointerId);
  } catch {}
  nodeLayer.querySelectorAll('.node-port-in.is-connect-target').forEach((port) => port.classList.remove('is-connect-target'));

  const targetPort = findCanvasPort(event.clientX, event.clientY, 'in');
  const targetId = targetPort?.dataset.nodeId;
  if (targetId && targetId !== drag.sourceId) {
    const exists = state.edges.some(([from, to]) => from === drag.sourceId && to === targetId);
    if (!exists) state.edges.push([drag.sourceId, targetId]);
    state.selectedId = targetId;
    state.selectedIds = [targetId];
    selectedEdgeIndex = null;
    isHistoryTab = false;
    renderAll();
  } else {
    renderEdges();
  }
}

function nearestEdgeEnd(path, clientX, clientY) {
  const totalLength = path.getTotalLength();
  if (!totalLength) return 'from';
  const point = canvasScreenPointFromClient(clientX, clientY);
  let nearestLength = 0;
  let nearestDistance = Infinity;
  const samples = 40;
  for (let sample = 0; sample <= samples; sample += 1) {
    const length = totalLength * sample / samples;
    const candidate = path.getPointAtLength(length);
    const distance = Math.hypot(point.x - candidate.x, point.y - candidate.y);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestLength = length;
    }
  }
  return nearestLength <= totalLength / 2 ? 'from' : 'to';
}

function beginEdgeEndpointDrag(event, index, end) {
  if (!state.edges[index] || !['from', 'to'].includes(end)) return;
  event.preventDefault();
  event.stopPropagation();
  selectedEdgeIndex = index;
  isHistoryTab = false;
  const path = edgeLayer.querySelector(`[data-select-edge="${index}"]`);
  if (!path) return;
  const totalLength = path.getTotalLength();
  const endpoint = path.getPointAtLength(end === 'from' ? 0 : totalLength);
  edgeDragging = {
    index,
    end,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startPoint: canvasScreenPointFromClient(event.clientX, event.clientY),
    originPoint: { x: endpoint.x, y: endpoint.y },
    point: { x: endpoint.x, y: endpoint.y },
  };
  try { edgeLayer.setPointerCapture(event.pointerId); } catch {}
  renderEdges();
}

function finishEdgeEndpointDrag(event) {
  if (!edgeDragging || event.pointerId !== edgeDragging.pointerId) return;
  const drag = edgeDragging;
  edgeDragging = null;
  try { edgeLayer.releasePointerCapture(event.pointerId); } catch {}

  const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6;
  const edge = state.edges[drag.index];
  if (!edge) { renderEdges(); return; }
  if (!moved) { selectedEdgeIndex = drag.index; renderEdges(); return; }

  const requiredPort = drag.end === 'from' ? 'out' : 'in';
  const port = findCanvasPort(event.clientX, event.clientY, requiredPort);
  if (port) {
    const replacement = [...edge];
    replacement[drag.end === 'from' ? 0 : 1] = port.dataset.nodeId;
    if (replacement[0] === replacement[1]) {
      renderEdges();
      return;
    }
    const duplicate = state.edges.some((item, i) => i !== drag.index && item[0] === replacement[0] && item[1] === replacement[1]);
    if (duplicate) {
      renderEdges();
      return;
    }
    state.edges[drag.index] = replacement;
    persist();
    renderAll();
    selectedEdgeIndex = drag.index;
    renderEdges();
    return;
  }

  state.edges.splice(drag.index, 1);
  selectedEdgeIndex = null;
  persist();
  renderAll();
}

function applyTemplate(templateId) {
  const template = globalTemplates.find((item) => item.id === templateId);
  if (!template) return;
  let promptNode = getSelectedNode();
  if (!promptNode || !['prompt', 'compose'].includes(promptNode.type)) {
    promptNode = state.nodes.find((node) => node.type === 'prompt');
  }
  if (!promptNode) promptNode = addNode('prompt');
  promptNode.prompt = template.text;
  promptNode.template = template.name;
  state.selectedId = promptNode.id;
  state.selectedIds = [promptNode.id];
  setView('canvas');
  renderAll();
  showToast(`已将「${template.name}」套用到画布描述。`);
}

function applyCamera() {
  nodeLayer.style.transform = `translate3d(${panX}px,${panY}px,0) scale(${zoom})`;
  canvasViewport.style.setProperty('--grid-step', `${19 * zoom}px`);
  canvasViewport.style.setProperty('--grid-dot', `${Math.max(.35, .65 * zoom)}px`);
  canvasViewport.style.backgroundPosition = `${panX}px ${panY}px`;
  const zoomPercent = Math.round(zoom * 100);
  $('#zoomLabel').textContent = `${zoomPercent}%`;
  const zoomSlider = $('#canvasZoomSlider');
  zoomSlider.value = String(zoomPercent);
  zoomSlider.setAttribute('aria-valuetext', `${zoomPercent}%`);
  renderEdges();
}

function setZoom(nextZoom, clientX = null, clientY = null, save = true) {
  const rect = canvasViewport.getBoundingClientRect();
  const anchorX = clientX === null ? rect.left + rect.width / 2 : clientX;
  const anchorY = clientY === null ? rect.top + rect.height / 2 : clientY;
  const world = canvasPointFromClient(anchorX, anchorY);
  zoom = Math.max(.1, Math.min(2.5, Math.round(nextZoom * 1000) / 1000));
  panX = anchorX - rect.left - world.x * zoom;
  panY = anchorY - rect.top - world.y * zoom;
  cameraReady = true;
  applyCamera();
  if (save) persistCamera();
}

function centerCanvas() {
  const selected = (state.selectedIds || []).map((id) => ({ node: state.nodes.find((item) => item.id === id), element: nodeLayer.querySelector(`[data-node-id="${id}"]`) })).filter((item) => item.node && item.element);
  const visible = selected.length ? selected : state.nodes.map((node) => ({ node, element: nodeLayer.querySelector(`[data-node-id="${node.id}"]`) })).filter((item) => item.element);
  if (!visible.length) return;
  const minX = Math.min(...visible.map(({ node }) => node.x));
  const minY = Math.min(...visible.map(({ node }) => node.y));
  const maxX = Math.max(...visible.map(({ node, element }) => node.x + element.offsetWidth));
  const maxY = Math.max(...visible.map(({ node, element }) => node.y + element.offsetHeight));
  panX = (canvasViewport.clientWidth - (minX + maxX) * zoom) / 2;
  panY = (canvasViewport.clientHeight - (minY + maxY) * zoom) / 2;
  cameraReady = true;
  applyCamera();
  persistCamera();
}

function fitCanvas() {
  const visible = state.nodes.map((node) => ({ node, element: nodeLayer.querySelector(`[data-node-id="${node.id}"]`) })).filter((item) => item.element);
  if (!visible.length) { panX = canvasViewport.clientWidth / 2; panY = canvasViewport.clientHeight / 2; zoom = 1; }
  else {
    const minX = Math.min(...visible.map(({ node }) => node.x));
    const minY = Math.min(...visible.map(({ node }) => node.y));
    const maxX = Math.max(...visible.map(({ node, element }) => node.x + element.offsetWidth));
    const maxY = Math.max(...visible.map(({ node, element }) => node.y + element.offsetHeight));
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    zoom = Math.max(.1, Math.min(1.8, Math.min((canvasViewport.clientWidth - 96) / width, (canvasViewport.clientHeight - 96) / height)));
    panX = (canvasViewport.clientWidth - (minX + maxX) * zoom) / 2;
    panY = (canvasViewport.clientHeight - (minY + maxY) * zoom) / 2;
  }
  cameraReady = true;
  applyCamera();
  persistCamera();
}

document.addEventListener('click', (event) => {
  if (event.target === $('#globalSettingsDialog')) { $('#globalSettingsDialog').close(); return; }
  if (event.target.closest('[data-close-global-settings]')) { $('#globalSettingsDialog').close(); return; }
  if (event.target.closest('#sidebarCollapseButton')) {
    setSidebarCollapsed(!sidebar.classList.contains('is-collapsed'), true);
    return;
  }
  if (event.target.closest('#promptAgentToggleButton')) { togglePromptAgentWidget(); return; }
  if (event.target.closest('[data-close-prompt-agent]')) { closePromptAgentWidget(); return; }
  if (event.target.closest('#clearPromptAgentConfig')) { clearPromptAgentConfig(); return; }
  if (event.target.closest('#testPromptAgentConfig')) { void checkPromptAgentModelConfig(); return; }
  if (event.target.closest('#addPromptDraftsButton')) { addPromptAgentDraftsToCanvas(); return; }
  if (event.target.closest('#saveAgentSystemPrompt')) { saveAgentSystemPrompt(); return; }
  if (event.target.closest('#resetAgentSystemPrompt')) { resetAgentSystemPrompt(); return; }
  const removeAgentAttachment = event.target.closest('[data-remove-agent-attachment]');
  if (removeAgentAttachment) {
    const index = Number(removeAgentAttachment.dataset.removeAgentAttachment);
    const [removed] = promptAgentAttachments.splice(index, 1);
    revokePromptAgentAttachmentPreviews(removed ? [removed] : []);
    promptAgentComposerEditVersion += 1;
    renderPromptAgentAttachments();
    savePromptAgentComposer();
    return;
  }
  const removeAgentItem = event.target.closest('[data-remove-agent-item]');
  if (removeAgentItem) { removePromptAgentProposal(removeAgentItem.dataset.removeAgentItem); return; }

  const chooseStyleReference = event.target.closest('[data-style-reference-choose]');
  if (chooseStyleReference) {
    const scope = chooseStyleReference.dataset.styleReferenceChoose;
    document.querySelector(`[data-style-reference-input="${scope}"]`)?.click();
    return;
  }
  const removeStyleReferenceButton = event.target.closest('[data-style-reference-remove]');
  if (removeStyleReferenceButton) {
    removeStyleReference(removeStyleReferenceButton.dataset.styleReferenceRemove, removeStyleReferenceButton.dataset.styleReferenceId);
    return;
  }

  const projectSwitcher = event.target.closest('[data-project-switch]');
  if (projectSwitcher) { switchProject(projectSwitcher.dataset.projectSwitch); return; }

  const projectSettingsButton = event.target.closest('[data-project-settings]');
  if (projectSettingsButton) {
    if (projectSettingsButton.dataset.projectSettings !== activeProjectId) switchProject(projectSettingsButton.dataset.projectSettings);
    openProjectSettings();
    return;
  }

  if (event.target.closest('#createProjectButton')) {
    $('#newProjectForm').reset();
    $('#newProjectStyle').value = DEFAULT_STYLE;
    resetNewProjectStyleReferenceDraft();
    $('#newProjectDialog').showModal();
    requestAnimationFrame(() => $('#newProjectName').focus());
    return;
  }

  const viewButton = event.target.closest('[data-view]');
  if (viewButton) { setView(viewButton.dataset.view); return; }

  const edgePath = event.target.closest('[data-select-edge]');
  if (edgePath) { event.stopPropagation(); selectEdge(Number(edgePath.dataset.selectEdge)); return; }

  if (event.target.closest('[data-create-template]')) { openTemplateEditor(); return; }
  const editTemplateButton = event.target.closest('[data-edit-template]');
  if (editTemplateButton) { openTemplateEditor(editTemplateButton.dataset.editTemplate); return; }
  if (event.target.closest('[data-close-template-editor]')) { $('#templateEditorDialog').close(); return; }

  const deleteTemplateButton = event.target.closest('[data-delete-template]');
  if (deleteTemplateButton) { deleteTemplate(deleteTemplateButton.dataset.deleteTemplate); return; }

  if (event.target.closest('[data-close-templates]')) { setView('canvas'); return; }

  if (event.target.closest('[data-port]')) { event.stopPropagation(); return; }

  const removeNode = event.target.closest('[data-remove-node]');
  if (removeNode) { deleteNodes([removeNode.dataset.removeNode]); return; }

  const composeModeButton = event.target.closest('[data-compose-mode]');
  if (composeModeButton) { toggleComposeMode(composeModeButton.dataset.composeMode); return; }

  const nodeGenerateButton = event.target.closest('[data-generate-node]');
  if (nodeGenerateButton) {
    const nodeId = nodeGenerateButton.dataset.generateNode;
    selectNode(nodeId, { renderCanvas: false });
    runGeneration(nodeId, nodeGenerateButton);
    return;
  }

  const addButton = event.target.closest('[data-add]');
  if (addButton) {
    if (addButton.dataset.add === 'reference') beginReferenceUpload();
    else { const node = addNode(addButton.dataset.add); if (node.type === 'prompt') showToast('描述节点已添加。'); }
    return;
  }

  if (event.target.closest('[data-generation-count]')) return;
  const node = event.target.closest('[data-node-id]');
  if (node && !event.target.closest('[data-port], [data-remove-node], [data-generate-node], [data-compose-mode], [data-prompt-editor], [data-drag-handle]')) selectNode(node.dataset.nodeId, { additive: event.shiftKey });

  const templateButton = event.target.closest('[data-apply-template]');
  if (templateButton) { applyTemplate(templateButton.dataset.applyTemplate); return; }
  if (event.target.closest('[data-open-templates]')) { openTemplatePanel(); return; }
  if (event.target.closest('#projectStyleButton')) { openProjectSettings(); return; }
  if (event.target.closest('[data-generate]')) { runGeneration(); return; }

  const insertAsset = event.target.closest('[data-insert-asset]');
  if (insertAsset) {
    const asset = collectLibraryAssets().find((item) =>
      item.projectId === insertAsset.dataset.projectId
      && item.id === insertAsset.dataset.insertAsset
      && item.kind === (insertAsset.dataset.assetKind || 'node'),
    );
    if (asset) {
      const copy = addNode('reference', { title: `${asset.title || '素材'} 副本`, label: asset.label || asset.title || '项目素材', role: asset.role || (asset.source === 'generated' ? '生成素材' : '项目素材'), src: asset.src });
      const promptNode = state.nodes.find((item) => item.type === 'prompt');
      if (promptNode) state.edges.push([copy.id, promptNode.id]);
      renderAll();
      setView('canvas');
      showToast('素材已放入画布，并连接到描述节点。');
    }
    return;
  }

  const deleteAssetButton = event.target.closest('[data-delete-asset]');
  if (deleteAssetButton) {
    void deleteLibraryAsset(deleteAssetButton.dataset.projectId, deleteAssetButton.dataset.assetKind, deleteAssetButton.dataset.deleteAsset);
    return;
  }

  const copyButton = event.target.closest('[data-copy-image]');
  if (copyButton) { copyImage(copyButton.dataset.copyImage, copyButton.dataset.projectId, copyButton.dataset.assetKind || 'node'); return; }
  const downloadButton = event.target.closest('[data-download-image]');
  if (downloadButton) { downloadImage(downloadButton.dataset.downloadImage); return; }
  const cutButton = event.target.closest('[data-remove-bg]');
  if (cutButton) { handleRemoveBackground(cutButton.dataset.removeBg, cutButton); return; }
  const editOutput = event.target.closest('[data-edit-output]');
  if (editOutput) {
    const prompt = state.nodes.find((item) => item.type === 'prompt');
    if (prompt) { prompt.prompt += '\n在上一版基础上继续调整：【修改内容】。保留主体造型和已确认的项目风格。'; selectNode(prompt.id); }
    showToast('已打开描述节点，可编辑后生成新版本。');
    return;
  }

  const reviewButton = event.target.closest('[data-review]');
  if (reviewButton) {
    const output = state.nodes.find((item) => item.id === reviewButton.dataset.nodeId);
    if (output) {
      output.status = reviewButton.dataset.review === 'approved' ? '已通过' : '待修改';
      const matchingHistory = state.generations.find((item) => item.outputNodeId === output.id || item.id === output.generationId || item.title === output.title);
      if (matchingHistory) matchingHistory.status = output.status;
      else {
        const generationId = output.generationId || makeId('history');
        output.generationId = generationId;
        state.generations.unshift({ id: generationId, title: output.title, status: output.status, time: '刚刚', createdAt: output.createdAt || new Date().toISOString(), outputMode: output.outputMode || state.outputMode, src: output.src, outputNodeId: output.id });
      }
      renderAll();
      showToast(output.status === '已通过' ? '已加入项目素材库。' : '已标记为需要修改。');
    }
    return;
  }

  const replaceButton = event.target.closest('[data-replace-reference]');
  if (replaceButton) { $('#fileInput').dataset.replaceNode = replaceButton.dataset.replaceReference; beginReferenceUpload(); return; }
  const restoreHistory = event.target.closest('[data-restore-history]');
  if (restoreHistory) {
    const history = state.generations.find((item) => item.id === restoreHistory.dataset.restoreHistory);
    if (history) {
      const node = state.nodes.find((item) => item.type === 'output' && (
        item.id === history.outputNodeId
        || item.generationId === history.id
        || (history.src && item.src === history.src)
        || (history.assetKey && item.assetKey === history.assetKey)
      ));
      if (!node) {
        showToast('未找到这条记录对应的画布图片。', 'error');
        return;
      }
      isHistoryTab = false;
      document.querySelectorAll('.inspector-tab').forEach((tab) => tab.classList.toggle('is-active', tab.dataset.inspectorTab === 'properties'));
      selectNode(node.id);
      centerCanvas();
    }
    return;
  }

  if (event.target.closest('#testModelConfig')) { checkModelConfig(); return; }
  if (event.target.closest('#loadModelCatalog')) { loadModelCatalog(); return; }
  if (event.target.closest('#fitCanvasButton')) { fitCanvas(); return; }
  if (event.target.closest('#centerCanvasButton')) { centerCanvas(); return; }
  if (event.target.closest('#zoomInButton')) { setZoom(zoom + .1); return; }
  if (event.target.closest('#zoomOutButton')) { setZoom(zoom - .1); return; }
});

edgeLayer.addEventListener('pointerdown', (event) => {
  const handle = event.target.closest('[data-edge-handle]');
  if (handle) {
    const [indexText, end] = handle.dataset.edgeHandle.split(':');
    beginEdgeEndpointDrag(event, Number(indexText), end);
    return;
  }
  const line = event.target.closest('[data-select-edge]');
  if (!line) return;
  const index = Number(line.dataset.selectEdge);
  beginEdgeEndpointDrag(event, index, nearestEdgeEnd(line, event.clientX, event.clientY));
});

nodeLayer.addEventListener('dblclick', (event) => {
  const titleElement = event.target.closest('[data-node-title]');
  if (!titleElement) return;
  event.preventDefault();
  event.stopPropagation();
  const node = state.nodes.find((item) => item.id === titleElement.dataset.nodeTitle);
  if (!node) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'node-title-editor';
  input.dataset.nodeTitleEditor = node.id;
  input.maxLength = 60;
  input.value = node.title;
  titleElement.replaceWith(input);
  input.focus();
  input.select();
  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true;
    if (save) node.title = input.value.trim() || node.title;
    renderAll();
  };
  input.addEventListener('pointerdown', (pointerEvent) => pointerEvent.stopPropagation());
  input.addEventListener('keydown', (keyEvent) => {
    if (keyEvent.key === 'Enter') { keyEvent.preventDefault(); finish(true); }
    if (keyEvent.key === 'Escape') { keyEvent.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
});

nodeLayer.addEventListener('pointerdown', (event) => {
  const editor = event.target.closest('[data-prompt-editor]');
  if (editor) {
    selectNode(editor.dataset.promptEditor, { renderCanvas: false });
    return;
  }
  const port = event.target.closest('[data-port]');
  if (port) beginConnectionDrag(event, port);
});

document.addEventListener('input', (event) => {
  if (event.target.matches('[data-agent-item-field="title"], [data-agent-item-field="prompt"]')) {
    updatePromptAgentProposalField(event.target);
    return;
  }
  if (event.target.matches('[data-prompt-editor]')) {
    const node = state.nodes.find((item) => item.id === event.target.dataset.promptEditor);
    if (node) node.prompt = event.target.value;
    const inspectorPrompt = $('#promptInput');
    if (inspectorPrompt && document.activeElement !== inspectorPrompt) inspectorPrompt.value = event.target.value;
    event.target.style.height = 'auto';
    event.target.style.height = `${Math.min(220, Math.max(78, event.target.scrollHeight))}px`;
    renderGroupFrames();
    persist();
    return;
  }
  if (event.target.id === 'promptInput' || event.target.id === 'composePrompt') {
    const selected = getSelectedNode();
    if (selected) selected.prompt = event.target.value;
    const editor = selected && nodeLayer.querySelector(`[data-prompt-editor="${selected.id}"]`);
    if (editor && document.activeElement !== editor) {
      editor.value = event.target.value;
      editor.style.height = 'auto';
      editor.style.height = `${Math.min(220, Math.max(78, editor.scrollHeight))}px`;
    }
    persist();
  }
  if (event.target.id === 'referenceTitle') {
    const selected = getSelectedNode();
    if (selected) { selected.title = event.target.value; renderNodes(); persist(); }
  }
  if (event.target.matches('.library-search input')) renderLibrary();
});

document.addEventListener('paste', (event) => {
  const pasteTarget = event.target instanceof Element ? event.target : event.target?.parentElement;
  if (pasteTarget?.closest('#promptAgentComposer')) return;
  const items = Array.from(event.clipboardData?.items || []);
  const imageFiles = items
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter(Boolean);
  if (!imageFiles.length) return;
  event.preventDefault();
  const styleReferenceZone = event.target.closest('[data-style-reference-zone]');
  if (styleReferenceZone) {
    setStyleReferenceFiles(imageFiles, styleReferenceZone.dataset.styleReferenceZone);
    return;
  }
  if (activeView !== 'canvas') setView('canvas');
  imageFiles.forEach((file) => { void onReferenceUpload(file, clipboardImageTitle(file, event.clipboardData), { connectToPrompt: false }); });
});

document.addEventListener('dragover', (event) => {
  const zone = event.target.closest('[data-style-reference-zone]');
  if (!zone) return;
  event.preventDefault();
  zone.classList.add('is-drop-target');
});

document.addEventListener('dragleave', (event) => {
  const zone = event.target.closest('[data-style-reference-zone]');
  if (zone && !zone.contains(event.relatedTarget)) zone.classList.remove('is-drop-target');
});

document.addEventListener('drop', (event) => {
  const zone = event.target.closest('[data-style-reference-zone]');
  if (!zone) return;
  event.preventDefault();
  event.stopPropagation();
  zone.classList.remove('is-drop-target');
  const files = Array.from(event.dataTransfer?.files || []).filter((item) => item.type.startsWith('image/'));
  if (files.length) setStyleReferenceFiles(files, zone.dataset.styleReferenceZone);
});

const canvasViewport = $('#canvasViewport');
const canvasZoomSlider = $('#canvasZoomSlider');
const canvasZoomControls = $('.canvas-zoom-floating');
canvasZoomSlider.addEventListener('input', () => setZoom(Number(canvasZoomSlider.value) / 100));
canvasZoomControls.addEventListener('pointerdown', (event) => event.stopPropagation());

function beginMarqueeSelection(event) {
  const bounds = canvasViewport.getBoundingClientRect();
  marqueeSelecting = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    bounds,
    additive: event.shiftKey,
    originalIds: [...state.selectedIds],
    originalActiveId: state.selectedId,
    moved: false,
  };
  selectedEdgeIndex = null;
  selectionMarquee.hidden = true;
  canvasViewport.classList.add('is-selecting');
  renderEdges();
  try { canvasViewport.setPointerCapture(event.pointerId); } catch {}
  event.preventDefault();
}

function updateMarqueeSelection(event) {
  const drag = marqueeSelecting;
  if (!drag || event.pointerId !== drag.pointerId) return;
  const { bounds } = drag;
  const x = Math.min(bounds.right, Math.max(bounds.left, event.clientX));
  const y = Math.min(bounds.bottom, Math.max(bounds.top, event.clientY));
  const left = Math.min(drag.startX, x);
  const top = Math.min(drag.startY, y);
  const width = Math.abs(x - drag.startX);
  const height = Math.abs(y - drag.startY);
  if (!drag.moved && Math.hypot(width, height) < 3) return;
  drag.moved = true;
  selectionMarquee.hidden = false;
  selectionMarquee.style.left = `${left - bounds.left}px`;
  selectionMarquee.style.top = `${top - bounds.top}px`;
  selectionMarquee.style.width = `${width}px`;
  selectionMarquee.style.height = `${height}px`;

  const hits = [];
  nodeLayer.querySelectorAll('.graph-node').forEach((element) => {
    const nodeBounds = element.getBoundingClientRect();
    if (nodeBounds.right >= left && nodeBounds.left <= left + width && nodeBounds.bottom >= top && nodeBounds.top <= top + height) {
      hits.push(element.dataset.nodeId);
    }
  });
  const selectedHits = expandGroupedSelection(hits);
  const ids = drag.additive ? expandGroupedSelection([...drag.originalIds, ...selectedHits]) : selectedHits;
  const activeId = hits.at(-1) || (drag.additive ? drag.originalActiveId : '');
  applyMarqueeSelection(ids, activeId);
}

function finishMarqueeSelection(event, cancelled = false) {
  const drag = marqueeSelecting;
  if (!drag || event.pointerId !== drag.pointerId) return;
  marqueeSelecting = null;
  selectionMarquee.hidden = true;
  canvasViewport.classList.remove('is-selecting');
  if (cancelled) {
    applyMarqueeSelection(drag.originalIds, drag.originalActiveId);
  } else if (!drag.moved && !drag.additive) {
    applyMarqueeSelection([]);
  }
  renderInspector();
  renderEdges();
  if (!cancelled) persist();
  try { canvasViewport.releasePointerCapture(event.pointerId); } catch {}
}

canvasViewport.addEventListener('pointerdown', (event) => {
  const onNode = event.target.closest('.graph-node');
  const onEdge = event.target.closest('.edge-hit-target, .edge-endpoint-hit');
  if (event.button === 1) {
    event.preventDefault();
    panning = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: panX, originY: panY };
    canvasViewport.classList.add('is-panning');
    try { canvasViewport.setPointerCapture(event.pointerId); } catch {}
    return;
  }
  if (event.button !== 0 || onNode || onEdge) return;
  beginMarqueeSelection(event);
});

let cameraPersistTimer = 0;
function queueCameraPersist() {
  window.clearTimeout(cameraPersistTimer);
  cameraPersistTimer = window.setTimeout(persistCamera, 180);
}

canvasViewport.addEventListener('wheel', (event) => {
  event.preventDefault();
  const lineSize = 16;
  const deltaX = event.deltaX * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? lineSize : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? canvasViewport.clientWidth : 1);
  const deltaY = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? lineSize : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? canvasViewport.clientHeight : 1);
  if (event.ctrlKey || event.metaKey) {
    const zoomDelta = Math.max(-360, Math.min(360, deltaY));
    setZoom(zoom * Math.exp(-zoomDelta * .002), event.clientX, event.clientY, false);
    queueCameraPersist();
    return;
  }
  panX -= deltaX;
  panY -= deltaY;
  applyCamera();
  queueCameraPersist();
}, { passive: false });

canvasViewport.addEventListener('dragover', (event) => {
  if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
  event.preventDefault();
  canvasViewport.classList.add('is-drop-target');
});
canvasViewport.addEventListener('dragleave', (event) => {
  if (!canvasViewport.contains(event.relatedTarget)) canvasViewport.classList.remove('is-drop-target');
});
canvasViewport.addEventListener('drop', (event) => {
  event.preventDefault();
  canvasViewport.classList.remove('is-drop-target');
  if (activeView !== 'canvas') setView('canvas');
  Array.from(event.dataTransfer?.files || []).filter((file) => file.type.startsWith('image/')).forEach((file) => { void onReferenceUpload(file); });
});

document.addEventListener('change', async (event) => {
  if (event.target.matches('[data-agent-item-field="outputType"], [data-agent-item-field="quantity"], [data-agent-item-field="compose"]')) {
    updatePromptAgentProposalField(event.target);
    return;
  }
  if (event.target.matches('[data-style-reference-input]')) {
    const files = Array.from(event.target.files || []);
    const scope = event.target.dataset.styleReferenceInput;
    event.target.value = '';
    if (files.length) setStyleReferenceFiles(files, scope);
  }
  if (event.target.matches('[data-generation-count]')) {
    const selectedCount = normalizeGenerationCount(event.target.value);
    const node = state.nodes.find((item) => item.id === event.target.dataset.nodeId);
    if (node && Number.isInteger(Number(node.generationCount))) {
      node.generationCount = selectedCount;
      event.target.value = String(selectedCount);
      persist();
      showToast(`「${node.title}」每次生成 ${selectedCount} 张。`);
      return;
    }
    generationCount = selectedCount;
    event.target.value = String(generationCount);
    nodeLayer.querySelectorAll('[data-generation-count]').forEach((select) => {
      const promptNode = state.nodes.find((item) => item.id === select.dataset.nodeId);
      select.value = String(Number(promptNode?.generationCount) || generationCount);
    });
    try {
      localStorage.setItem(GENERATION_COUNT_STORAGE_KEY, String(generationCount));
      showToast(`每次生成 ${generationCount} 张图片的设置已保存。`);
    } catch {
      showToast('张数已调整，但当前浏览器无法保存此设置。');
    }
    updateGenerationControls();
  }
  if (event.target.id === 'fileInput') {
    const file = event.target.files?.[0];
    const replaceId = event.target.dataset.replaceNode;
    if (replaceId && file) {
      const node = state.nodes.find((item) => item.id === replaceId);
      if (node) {
        node.src = URL.createObjectURL(file);
        node.label = file.name;
        renderAll();
        try { await flushPersistence(); showToast('参考图已替换并保存在本机。'); }
        catch (error) { showToast(`参考图已替换，但本机保存失败：${error.message}`); }
      }
      delete event.target.dataset.replaceNode;
    } else if (file) void onReferenceUpload(file);
    event.target.value = '';
  }
  if (event.target.id === 'referenceRole') {
    const selected = getSelectedNode();
    if (selected) { selected.role = event.target.value; renderAll(); }
  }
  if (event.target.id === 'aspectSelect') { state.aspectRatio = event.target.value; renderNodes(); persist(); }
  if (event.target.id === 'outputModeSelect') { state.outputMode = event.target.value; persist(); }
  if (event.target.id === 'referenceTitle') { const selected = getSelectedNode(); if (selected) selected.title = event.target.value; renderAll(); }
});

document.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  if (event.target.closest('[data-node-title-editor]')) return;
  const handle = event.target.closest('[data-drag-handle]');
  if (!handle || event.target.closest('button')) return;
  const element = handle.closest('[data-node-id]');
  const item = state.nodes.find((node) => node.id === element?.dataset.nodeId);
  if (!item) return;
  const alreadySelected = state.selectedIds.includes(item.id);
  if (event.shiftKey) selectNode(item.id, { additive: true, renderCanvas: false });
  else if (!alreadySelected) selectNode(item.id, { renderCanvas: false });
  else {
    selectedEdgeIndex = null;
    state.selectedId = item.id;
  }
  state.selectedIds = expandGroupedSelection(state.selectedIds);
  if (!state.selectedIds.includes(state.selectedId)) state.selectedId = state.selectedIds[0] || '';
  const selectedIds = new Set(state.selectedIds);
  nodeLayer.querySelectorAll('[data-node-id]').forEach((nodeElement) => {
    const selected = selectedIds.has(nodeElement.dataset.nodeId);
    nodeElement.classList.toggle('is-selected', selected && nodeElement.dataset.nodeId === state.selectedId);
    nodeElement.classList.toggle('is-multi-selected', selected && nodeElement.dataset.nodeId !== state.selectedId);
  });
  renderInspector();
  renderEdges();
  updateGenerationControls();
  const ids = [...state.selectedIds];
  dragging = {
    ids,
    origins: Object.fromEntries(ids.map((id) => { const node = state.nodes.find((item) => item.id === id); return [id, { x: node.x, y: node.y }]; })),
    startX: event.clientX,
    startY: event.clientY,
    pointerX: event.clientX,
    pointerY: event.clientY,
    autoPanWorldX: 0,
    autoPanWorldY: 0,
    autoPanLastTime: performance.now(),
    pointerId: event.pointerId,
    duplicatePending: event.altKey,
  };
  try { canvasViewport.setPointerCapture(event.pointerId); } catch {}
  event.preventDefault();
});

function updateDraggedNodePositions() {
  if (!dragging) return;
  const deltaX = (dragging.pointerX - dragging.startX) / zoom + dragging.autoPanWorldX;
  const deltaY = (dragging.pointerY - dragging.startY) / zoom + dragging.autoPanWorldY;
  updateNodePositions(dragging.ids, dragging.origins, deltaX, deltaY);
}

function dragEdgePanAmount(position, start, end, zoneSize, maxSpeed) {
  const nearStart = start + zoneSize - position;
  if (nearStart > 0) return maxSpeed * Math.min(1, nearStart / zoneSize);
  const nearEnd = position - (end - zoneSize);
  if (nearEnd > 0) return -maxSpeed * Math.min(1, nearEnd / zoneSize);
  return 0;
}

function stopDragAutoPan() {
  if (dragAutoPanFrame) cancelAnimationFrame(dragAutoPanFrame);
  dragAutoPanFrame = 0;
}

function autoPanDraggedNodes(frameTime) {
  dragAutoPanFrame = 0;
  if (!dragging) return;
  const bounds = canvasViewport.getBoundingClientRect();
  const zoneSize = Math.min(76, Math.max(42, Math.min(bounds.width, bounds.height) * .12));
  const elapsedFrames = Math.min(2, Math.max(0, frameTime - dragging.autoPanLastTime) / 16.67);
  dragging.autoPanLastTime = frameTime;
  const maxSpeed = 9 * elapsedFrames;
  const shiftX = dragEdgePanAmount(dragging.pointerX, bounds.left, bounds.right, zoneSize, maxSpeed);
  const shiftY = dragEdgePanAmount(dragging.pointerY, bounds.top, bounds.bottom, zoneSize, maxSpeed);
  if (!shiftX && !shiftY) return;

  panX += shiftX;
  panY += shiftY;
  dragging.autoPanWorldX -= shiftX / zoom;
  dragging.autoPanWorldY -= shiftY / zoom;
  applyCamera();
  updateDraggedNodePositions();
  dragAutoPanFrame = requestAnimationFrame(autoPanDraggedNodes);
}

function scheduleDragAutoPan() {
  if (!dragAutoPanFrame && dragging) dragAutoPanFrame = requestAnimationFrame(autoPanDraggedNodes);
}

window.addEventListener('pointermove', (event) => {
  if (marqueeSelecting && event.pointerId === marqueeSelecting.pointerId) {
    updateMarqueeSelection(event);
    return;
  }
  if (panning && event.pointerId === panning.pointerId) {
    panX = panning.originX + event.clientX - panning.startX;
    panY = panning.originY + event.clientY - panning.startY;
    applyCamera();
    return;
  }
  if (connectionDragging && event.pointerId === connectionDragging.pointerId) {
    updateConnectionDrag(event);
    return;
  }
  if (edgeDragging && event.pointerId === edgeDragging.pointerId) {
    const currentPoint = canvasScreenPointFromClient(event.clientX, event.clientY);
    edgeDragging.point = {
      x: edgeDragging.originPoint.x + currentPoint.x - edgeDragging.startPoint.x,
      y: edgeDragging.originPoint.y + currentPoint.y - edgeDragging.startPoint.y,
    };
    renderEdges();
    return;
  }
  if (!dragging || event.pointerId !== dragging.pointerId) return;
  if (dragging.duplicatePending && Math.hypot(event.clientX - dragging.startX, event.clientY - dragging.startY) > 5) {
    dragging.ids = duplicateNodes(dragging.ids);
    dragging.origins = Object.fromEntries(dragging.ids.map((id) => { const node = state.nodes.find((item) => item.id === id); return [id, { x: node.x, y: node.y }]; }));
    dragging.duplicatePending = false;
  }
  dragging.pointerX = event.clientX;
  dragging.pointerY = event.clientY;
  updateDraggedNodePositions();
  scheduleDragAutoPan();
});
window.addEventListener('pointerup', (event) => {
  if (marqueeSelecting && event.pointerId === marqueeSelecting.pointerId) { finishMarqueeSelection(event); return; }
  if (panning && event.pointerId === panning.pointerId) {
    panning = null;
    canvasViewport.classList.remove('is-panning');
    try { canvasViewport.releasePointerCapture(event.pointerId); } catch {}
    persistCamera();
    return;
  }
  if (connectionDragging && event.pointerId === connectionDragging.pointerId) { finishConnectionDrag(event); return; }
  if (edgeDragging) { finishEdgeEndpointDrag(event); return; }
  if (dragging && event.pointerId === dragging.pointerId) {
    stopDragAutoPan();
    dragging = null;
    persistCamera();
  }
  try { canvasViewport.releasePointerCapture(event.pointerId); } catch {}
});
window.addEventListener('pointercancel', (event) => {
  if (marqueeSelecting && event.pointerId === marqueeSelecting.pointerId) { finishMarqueeSelection(event, true); return; }
  if (panning && event.pointerId === panning.pointerId) {
    panning = null;
    canvasViewport.classList.remove('is-panning');
    applyCamera();
    return;
  }
  if (connectionDragging && event.pointerId === connectionDragging.pointerId) {
    connectionDragging = null;
    nodeLayer.querySelectorAll('.node-port-in.is-connect-target').forEach((port) => port.classList.remove('is-connect-target'));
    renderEdges();
    return;
  }
  if (dragging && event.pointerId === dragging.pointerId) {
    stopDragAutoPan();
    dragging = null;
    persistCamera();
    try { canvasViewport.releasePointerCapture(event.pointerId); } catch {}
    return;
  }
  if (!edgeDragging || event.pointerId !== edgeDragging.pointerId) return;
  edgeDragging = null;
  renderEdges();
});
window.addEventListener('pointerup', () => queueMicrotask(flushPendingGenerationCanvasRefresh), true);
window.addEventListener('pointercancel', () => queueMicrotask(flushPendingGenerationCanvasRefresh), true);
document.addEventListener('focusout', () => window.setTimeout(flushPendingGenerationCanvasRefresh, 0));

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if ($('#projectSettingsDialog').open) return;
    if (templatesOpen) { setView('canvas'); return; }
    if (activeView === 'templates') { setView('canvas'); return; }
  }
  const target = event.target;
  const editing = target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
  if (editing) return;
  const command = event.metaKey || event.ctrlKey;
  if (command && event.key.toLowerCase() === 'g') {
    event.preventDefault();
    if (event.shiftKey) ungroupSelectedNodes();
    else groupSelectedNodes();
    return;
  }
  if (!['Delete', 'Backspace'].includes(event.key)) return;
  event.preventDefault();
  if (selectedEdgeIndex !== null) disconnectEdge(selectedEdgeIndex);
  else deleteNodes(state.selectedIds || []);
});

document.querySelectorAll('.inspector-tab').forEach((tab) => tab.addEventListener('click', () => {
  isHistoryTab = tab.dataset.inspectorTab === 'history';
  document.querySelectorAll('.inspector-tab').forEach((item) => item.classList.toggle('is-active', item === tab));
  renderInspector();
}));

$('#modelConfigForm').addEventListener('submit', (event) => {
  if (event.submitter?.id !== 'saveModelConfig') return;
  event.preventDefault();
  sharedModelConfig = readModelConfigForm();
  persist();
  updateModelStatus();
  showToast(sharedModelConfig.endpoint ? '模型接口配置已保存。' : '模型接口配置已清除；生成前请先配置模型。');
});

$('#promptAgentForm').addEventListener('submit', (event) => {
  event.preventDefault();
  void sendPromptAgentMessage();
});

$('#promptAgentInput').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  $('#promptAgentForm').requestSubmit($('#sendPromptAgentMessage'));
});

$('#promptAgentInput').addEventListener('input', () => {
  promptAgentComposerEditVersion += 1;
  const saved = promptAgentProjectData();
  saved.composerText = $('#promptAgentInput').value;
  window.clearTimeout(promptAgentComposerSaveTimer);
  promptAgentComposerSaveTimer = window.setTimeout(() => persistPromptAgentStore(), 240);
});

$('#promptAgentAttachButton').addEventListener('click', () => $('#promptAgentFileInput').click());
$('#promptAgentFileInput').addEventListener('change', (event) => {
  void addPromptAgentFiles(event.target.files);
  event.target.value = '';
});

const promptAgentComposer = $('#promptAgentComposer');
promptAgentComposer.addEventListener('dragover', (event) => {
  event.preventDefault();
  promptAgentComposer.classList.add('is-drag-over');
});
promptAgentComposer.addEventListener('dragleave', (event) => {
  if (!promptAgentComposer.contains(event.relatedTarget)) promptAgentComposer.classList.remove('is-drag-over');
});
promptAgentComposer.addEventListener('drop', (event) => {
  event.preventDefault();
  promptAgentComposer.classList.remove('is-drag-over');
  const files = [...(event.dataTransfer?.files || [])];
  if (files.length) void addPromptAgentFiles(files);
  const droppedText = event.dataTransfer?.getData('text/plain') || '';
  if (droppedText) {
    const input = $('#promptAgentInput');
    input.setRangeText(droppedText, input.selectionStart, input.selectionEnd, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  }
});
promptAgentComposer.addEventListener('paste', (event) => {
  const images = [...(event.clipboardData?.items || [])]
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter(Boolean);
  if (!images.length) return;
  event.preventDefault();
  event.stopPropagation();
  void addPromptAgentFiles(images);
});

$('#promptAgentModelConfigForm').addEventListener('submit', (event) => {
  if (event.submitter?.id !== 'savePromptAgentConfig') return;
  event.preventDefault();
  savePromptAgentConfig();
});

$('#clearModelConfig').addEventListener('click', () => {
  sharedModelConfig = { endpoint: '', model: '', appId: '', appKey: '' };
  $('#endpointInput').value = '';
  $('#modelInput').value = '';
  $('#appIdInput').value = '';
  $('#appKeyInput').value = '';
  persist();
  updateModelStatus();
  showToast('模型接口配置已清除。');
});

$('#libraryView .library-search input').addEventListener('input', renderLibrary);
$('#libraryProjectFilter').addEventListener('change', (event) => {
  activeLibraryProject = event.target.value;
  renderLibrary();
});
$('#librarySourceFilter').addEventListener('change', renderLibrary);
$('#libraryTypeFilter').addEventListener('change', renderLibrary);
$('#libraryReviewFilter').addEventListener('change', renderLibrary);

$('#templateSearchInput').addEventListener('input', renderTemplates);
$('#templateCategoryFilter').addEventListener('change', (event) => {
  activeTemplateCategory = event.target.value;
  renderTemplates();
});
$('#templateEditorForm').addEventListener('submit', saveTemplateFromEditor);

$('#newProjectForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = $('#newProjectName').value.trim();
  if (!name) return $('#newProjectName').focus();
  const settings = {
    name,
    brief: $('#newProjectBrief').value,
    style: $('#newProjectStyle').value,
    styleReference: newProjectStyleReferenceDraft,
    consistencyRules: $('#newProjectConsistency').value,
    aspectRatio: $('#newProjectAspectRatio').value,
    outputMode: $('#newProjectOutputMode').value,
  };
  newProjectStyleReferenceDraft = null;
  newProjectStyleReferenceDraftUrl = '';
  $('#newProjectDialog').close();
  createProject(settings);
});

document.querySelectorAll('[data-close-new-project]').forEach((button) => {
  button.addEventListener('click', () => $('#newProjectDialog').close());
});

$('#newProjectDialog').addEventListener('close', resetNewProjectStyleReferenceDraft);

$('#deleteCurrentProjectButton').addEventListener('click', openDeleteProjectConfirmation);
$('#deleteProjectNameConfirmation').addEventListener('input', updateDeleteProjectConfirmation);
$('#deleteProjectForm').addEventListener('submit', confirmDeleteProject);
document.querySelectorAll('[data-close-delete-project]').forEach((button) => {
  button.addEventListener('click', () => $('#deleteProjectDialog').close());
});
$('#deleteProjectDialog').addEventListener('close', () => {
  pendingProjectDeletionId = '';
  $('#deleteProjectNameConfirmation').value = '';
  $('#deleteProjectNameConfirmation').setAttribute('aria-invalid', 'false');
  $('#confirmDeleteProjectButton').disabled = true;
  $('#deleteProjectValidation').textContent = '名称需完全一致。';
  $('#deleteProjectValidation').classList.remove('is-valid');
});

$('#projectSettingsForm').addEventListener('submit', (event) => {
  event.preventDefault();
  state.project = $('#projectNameInput').value.trim() || '未命名项目';
  state.projectBrief = $('#projectBriefInput').value.trim();
  state.style = $('#projectStyleInput').value.trim();
  if (editingStyleReferenceTouched) {
    const previousReference = state.styleReference;
    state.styleReference = editingStyleReferenceDraft;
    if (previousReference?.src && previousReference.src !== state.styleReference?.src) {
      retireStyleReferenceUrl(previousReference.src);
    }
  }
  editingStyleReferenceDraft = state.styleReference || null;
  editingStyleReferenceDraftUrl = '';
  editingStyleReferenceTouched = false;
  state.consistencyRules = $('#projectConsistencyInput').value.trim();
  state.aspectRatio = $('#projectAspectRatioInput').value;
  state.outputMode = $('#projectOutputModeInput').value;
  $('#projectSettingsDialog').close();
  renderAll();
  showToast('项目全局设定已保存。');
});

document.querySelectorAll('[data-close-project-settings]').forEach((button) => {
  button.addEventListener('click', () => $('#projectSettingsDialog').close());
});

$('#projectSettingsDialog').addEventListener('close', resetEditingStyleReferenceDraft);

const fitCanvasButton = $('#fitCanvasButton');
if (fitCanvasButton) {
  fitCanvasButton.classList.remove('canvas-more');
  $('.canvas-zoom').prepend(fitCanvasButton);
}

window.addEventListener('resize', applyCamera);

const initialAgentComposer = promptAgentProjectData(activeProjectId);
$('#promptAgentInput').value = initialAgentComposer.composerText || '';
promptAgentAttachments = initialAgentComposer.composerAttachments.map((attachment) => ({ ...attachment, unavailable: attachment.kind === 'image' }));
renderPromptAgentAttachments();

let enhancedSelectSequence = 0;
let openEnhancedSelect = null;
const enhancedSelectSelector = 'select.select-input, select[data-generation-count]';

function enhancedSelectTrigger(select) {
  return select.parentElement?.matches('.select-input-control')
    ? select.parentElement.querySelector(':scope > .select-control-trigger')
    : null;
}

function syncEnhancedSelectLabel(select) {
  const trigger = enhancedSelectTrigger(select);
  if (!trigger) return;
  const value = trigger.querySelector('.select-control-value');
  const selectedOption = select.selectedOptions[0] || select.options[0];
  if (value) value.textContent = selectedOption?.textContent?.trim() || '请选择';
  trigger.disabled = select.disabled || !Array.from(select.options).some((option) => !option.disabled);
  trigger.setAttribute('aria-expanded', String(Boolean(openEnhancedSelect?.select === select)));
  trigger.classList.toggle('is-disabled', trigger.disabled);
}

function syncEnhancedSelectLabels() {
  document.querySelectorAll(enhancedSelectSelector).forEach(syncEnhancedSelectLabel);
}

function enhanceSelect(select) {
  if (!(select instanceof HTMLSelectElement) || select.dataset.enhancedSelect === 'true') return;
  const labels = Array.from(select.labels || []);
  const labelText = labels.map((label) => {
    const copy = label.cloneNode(true);
    copy.querySelectorAll('select, input, button, textarea').forEach((control) => control.remove());
    return copy.textContent?.trim();
  }).filter(Boolean).join(' ');
  const ariaLabel = select.getAttribute('aria-label');
  const labelledBy = select.getAttribute('aria-labelledby');
  const accessibleName = ariaLabel || labelText || '选择选项';
  const compact = select.matches('[data-generation-count]');
  const wrapper = document.createElement('div');
  wrapper.className = `select-input-control${compact ? ' is-compact-select' : ''}`;
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = `select-control-trigger${select.classList.contains('select-input') ? ' select-input' : ''}`;
  if (labelledBy) trigger.setAttribute('aria-labelledby', labelledBy);
  else trigger.setAttribute('aria-label', accessibleName);
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.id = select.id ? `${select.id}Control` : `selectControl${++enhancedSelectSequence}`;
  while (document.getElementById(trigger.id)) trigger.id = `selectControl${++enhancedSelectSequence}`;
  trigger.setAttribute('aria-controls', `${trigger.id}Options`);
  trigger.innerHTML = '<span class="select-control-value"></span><svg class="select-control-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>';

  for (const label of labels) {
    if (select.id && label.htmlFor === select.id) label.htmlFor = trigger.id;
  }

  select.dataset.enhancedSelect = 'true';
  select.classList.add('select-native-hidden');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.parentNode.insertBefore(wrapper, select);
  wrapper.append(trigger, select);
  syncEnhancedSelectLabel(select);

  trigger.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (trigger.disabled) return;
    if (openEnhancedSelect?.trigger === trigger) closeEnhancedSelectMenu(false);
    else openEnhancedSelectMenu(select, trigger);
  });
  trigger.addEventListener('keydown', (event) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      openEnhancedSelectMenu(select, trigger);
    } else if (event.key === 'Escape' && openEnhancedSelect?.select === select) {
      event.preventDefault();
      closeEnhancedSelectMenu(true);
    }
  });
  select.addEventListener('change', () => requestAnimationFrame(syncEnhancedSelectLabels));
}

function buildEnhancedSelectMenu(select, trigger) {
  const menu = document.createElement('div');
  menu.className = 'select-option-menu';
  menu.id = trigger.getAttribute('aria-controls');
  menu.setAttribute('role', 'listbox');
  if (trigger.getAttribute('aria-labelledby')) menu.setAttribute('aria-labelledby', trigger.getAttribute('aria-labelledby'));
  else menu.setAttribute('aria-label', trigger.getAttribute('aria-label') || '选项');
  menu.setAttribute('popover', 'manual');

  Array.from(select.options).forEach((option, index) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'select-option-item';
    item.id = `${menu.id}-${index}`;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(index === select.selectedIndex));
    item.tabIndex = -1;
    item.disabled = option.disabled;
    item.dataset.optionIndex = String(index);
    const text = document.createElement('span');
    text.textContent = option.textContent?.trim() || option.value;
    const check = document.createElement('span');
    check.className = 'select-option-check';
    check.setAttribute('aria-hidden', 'true');
    check.textContent = '✓';
    item.append(text, check);
    item.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (item.disabled) return;
      const selectedIndex = Number(item.dataset.optionIndex);
      const chosen = select.options[selectedIndex];
      if (!chosen) return;
      select.selectedIndex = selectedIndex;
      closeEnhancedSelectMenu(false);
      select.dispatchEvent(new Event('change', { bubbles: true }));
      requestAnimationFrame(() => {
        syncEnhancedSelectLabels();
        if (trigger.isConnected) trigger.focus({ preventScroll: true });
      });
    });
    menu.append(item);
  });

  menu.addEventListener('keydown', (event) => {
    const items = Array.from(menu.querySelectorAll('.select-option-item:not(:disabled)'));
    const current = items.indexOf(document.activeElement);
    let next = current;
    if (event.key === 'ArrowDown') next = Math.min(items.length - 1, Math.max(0, current + 1));
    else if (event.key === 'ArrowUp') next = Math.max(0, current < 0 ? items.length - 1 : current - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'Escape') {
      event.preventDefault();
      closeEnhancedSelectMenu(true);
      return;
    } else if (event.key === 'Tab') {
      closeEnhancedSelectMenu(false);
      return;
    } else return;
    event.preventDefault();
    items[next]?.focus({ preventScroll: true });
    items[next]?.scrollIntoView({ block: 'nearest' });
  });
  return menu;
}

function positionEnhancedSelectMenu() {
  if (!openEnhancedSelect?.trigger?.isConnected || !openEnhancedSelect.menu?.isConnected) {
    closeEnhancedSelectMenu(false);
    return;
  }
  const { trigger, menu, compact } = openEnhancedSelect;
  const anchor = trigger.getBoundingClientRect();
  const minimumWidth = compact ? 112 : 144;
  const width = Math.min(window.innerWidth - 16, Math.max(anchor.width, minimumWidth));
  menu.style.width = `${width}px`;
  menu.style.maxHeight = `${Math.max(100, window.innerHeight - 16)}px`;
  menu.style.left = '0px';
  menu.style.top = '0px';
  menu.style.visibility = 'hidden';
  const bounds = menu.getBoundingClientRect();
  const leftWish = compact ? anchor.right - width : anchor.left;
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, leftWish));
  const below = window.innerHeight - anchor.bottom - 8;
  const above = anchor.top - 8;
  const top = below >= bounds.height || below >= above
    ? Math.min(window.innerHeight - bounds.height - 8, anchor.bottom + 5)
    : Math.max(8, anchor.top - bounds.height - 5);
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
  menu.style.visibility = 'visible';
}

function openEnhancedSelectMenu(select, trigger) {
  closeEnhancedSelectMenu(false);
  syncEnhancedSelectLabel(select);
  const menu = buildEnhancedSelectMenu(select, trigger);
  const host = typeof menu.showPopover === 'function' ? document.body : (select.closest('dialog[open]') || document.body);
  host.append(menu);
  openEnhancedSelect = { select, trigger, menu, compact: select.matches('[data-generation-count]') };
  trigger.setAttribute('aria-expanded', 'true');
  try {
    if (typeof menu.showPopover === 'function') menu.showPopover();
  } catch {
    menu.removeAttribute('popover');
    (select.closest('dialog[open]') || document.body).append(menu);
  }
  positionEnhancedSelectMenu();
  const selected = menu.querySelector(`[data-option-index="${select.selectedIndex}"]:not(:disabled)`)
    || menu.querySelector('.select-option-item:not(:disabled)');
  selected?.focus({ preventScroll: true });
}

function closeEnhancedSelectMenu(returnFocus = false) {
  if (!openEnhancedSelect) return;
  const { menu, trigger } = openEnhancedSelect;
  openEnhancedSelect = null;
  trigger.setAttribute('aria-expanded', 'false');
  try { if (menu.matches(':popover-open')) menu.hidePopover(); } catch {}
  menu.remove();
  if (returnFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
}

document.querySelectorAll(enhancedSelectSelector).forEach(enhanceSelect);
const enhancedSelectObserver = new MutationObserver((records) => {
  const changedSelects = new Set();
  for (const record of records) {
    const target = record.target instanceof Element ? record.target : null;
    const targetSelect = target?.matches(enhancedSelectSelector) ? target : target?.closest('select');
    if (targetSelect?.matches(enhancedSelectSelector)) changedSelects.add(targetSelect);
    record.addedNodes.forEach((node) => {
      if (!(node instanceof Element)) return;
      if (node.matches(enhancedSelectSelector)) enhanceSelect(node);
      node.querySelectorAll(enhancedSelectSelector).forEach(enhanceSelect);
    });
  }
  changedSelects.forEach((select) => {
    if (openEnhancedSelect?.select === select) closeEnhancedSelectMenu(false);
    syncEnhancedSelectLabel(select);
  });
});
enhancedSelectObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'aria-label'] });
document.addEventListener('pointerdown', (event) => {
  if (!openEnhancedSelect) return;
  if (openEnhancedSelect.menu.contains(event.target) || openEnhancedSelect.trigger.contains(event.target)) return;
  closeEnhancedSelectMenu(false);
});
document.addEventListener('change', () => queueMicrotask(syncEnhancedSelectLabels), true);
document.addEventListener('reset', () => requestAnimationFrame(syncEnhancedSelectLabels), true);
window.addEventListener('resize', positionEnhancedSelectMenu);
document.addEventListener('scroll', positionEnhancedSelectMenu, true);

void initializeWorkspace();

