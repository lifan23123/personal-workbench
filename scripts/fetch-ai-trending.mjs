import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AI_KEYWORD_REGEX =
  /\b(ai|agi|llm|llms|gpt|chatgpt|openai|claude|anthropic|gemini|deepseek|qwen|llama|mistral|ollama|vllm|rag|agent|agents|agentic|mcp|langchain|langgraph|autogen|crewai|dify|transformer|transformers|diffusion|stable-diffusion|comfyui|flux|tts|asr|whisper|ocr|embedding|embeddings|vector|vectordb|finetune|fine-tuning|lora|rlhf|multimodal|vision|vlm|neural|deep-learning|machine-learning|pytorch|tensorflow|huggingface|onnx|cuda|inference|copilot|reasoning|neural-network|aigc|generative)\b/i;

const AI_ZH_REGEX =
  /人工智能|大模型|语言模型|智能体|多模态|机器学习|深度学习|向量数据库|语音合成|推理框架|微调/;

const LANGUAGE_COLORS = {
  Python: '#3572A5',
  TypeScript: '#3178c6',
  JavaScript: '#f1e05a',
  Rust: '#dea584',
  Go: '#00ADD8',
  'C++': '#f34b7d',
  C: '#555555',
  Jupyter: '#DA5B0B',
  'Jupyter Notebook': '#DA5B0B',
  Shell: '#89e051',
  Java: '#b07219',
  Swift: '#F05138',
  Kotlin: '#A97BFF',
  HTML: '#e34c26',
  CSS: '#563d7c',
};

const decodeHtmlEntities = (str) =>
  str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const stripTags = (html) => decodeHtmlEntities(html.replace(/<[^>]*>/g, ' '));

const parseCompactNumber = (text) => {
  const cleaned = text.replace(/,/g, '').trim();
  const num = Number.parseInt(cleaned, 10);
  return Number.isNaN(num) ? 0 : num;
};

const isAiRelatedRepo = (repo) => {
  const haystack = [
    repo.fullName,
    repo.description || '',
    ...(repo.topics || []),
  ].join(' ');
  return AI_KEYWORD_REGEX.test(haystack) || AI_ZH_REGEX.test(haystack);
};

const parseGitHubTrendingHtml = (html, sourceLabel) => {
  const articles = html.match(/<article class="Box-row"[\s\S]*?<\/article>/g) || [];
  const items = [];

  for (const article of articles) {
    const repoMatch = article.match(
      /<h2[^>]*>[\s\S]*?<a[^>]*href="\/([^/"]+\/[^/"]+)"[^>]*>/
    );
    if (!repoMatch) continue;

    const fullName = repoMatch[1].trim();
    const [owner, name] = fullName.split('/');

    const descMatch = article.match(/<p class="col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/);
    const description = descMatch ? stripTags(descMatch[1]) : '';

    const langMatch = article.match(
      /itemprop="programmingLanguage"[^>]*>([\s\S]*?)<\/span>/
    );
    const language = langMatch ? stripTags(langMatch[1]) : 'Unknown';

    const colorMatch = article.match(
      /class="repo-language-color"[^>]*style="[^"]*background-color:\s*([^;"\s]+)/i
    );
    const languageColor = colorMatch
      ? colorMatch[1]
      : LANGUAGE_COLORS[language] || '#8b949e';

    const starsMatch = article.match(
      /href="\/[^"]+\/stargazers"[^>]*>[\s\S]*?<\/svg>([\s\S]*?)<\/a>/
    );
    const stars = starsMatch ? parseCompactNumber(stripTags(starsMatch[1])) : 0;

    const forksMatch = article.match(
      /href="\/[^"]+\/forks"[^>]*>[\s\S]*?<\/svg>([\s\S]*?)<\/a>/
    );
    const forks = forksMatch ? parseCompactNumber(stripTags(forksMatch[1])) : 0;

    const periodMatch = article.match(
      /([\d,]+)\s+stars\s+(?:today|this\s+week|this\s+month)/i
    );
    const starsPeriod = periodMatch ? parseCompactNumber(periodMatch[1]) : 0;

    items.push({
      fullName,
      owner,
      name,
      url: `https://github.com/${fullName}`,
      description: description || '暂无项目简介',
      language,
      languageColor,
      stars,
      forks,
      starsToday: starsPeriod,
      starsPeriod,
      topics: [],
      source: sourceLabel,
    });
  }

  return items;
};

const fetchTrendingPage = async (url, sourceLabel) => {
  const response = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    throw new Error(`Trending fetch failed (${response.status}) for ${url}`);
  }

  const html = await response.text();
  return parseGitHubTrendingHtml(html, sourceLabel);
};

const fetchGitHubSearchAiRepos = async (daysAgo = 7) => {
  const since = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const query = `(topic:ai OR topic:llm OR topic:ai-agents OR topic:machine-learning OR "AI agent" OR "large language model") pushed:>=${since}`;
  const apiUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(
    query
  )}&sort=stars&order=desc&per_page=35`;

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'personal-workbench-ai-news',
  };

  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const response = await fetch(apiUrl, {
    headers,
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    throw new Error(`GitHub Search API failed (${response.status})`);
  }

  const data = await response.json();
  const items = Array.isArray(data.items) ? data.items : [];

  return items.map((repo) => ({
    fullName: repo.full_name,
    owner: repo.owner?.login || repo.full_name.split('/')[0],
    name: repo.name,
    url: repo.html_url,
    description: repo.description || '暂无项目简介',
    language: repo.language || 'Unknown',
    languageColor: LANGUAGE_COLORS[repo.language] || '#8b949e',
    stars: repo.stargazers_count || 0,
    forks: repo.forks_count || 0,
    starsToday: 0,
    topics: Array.isArray(repo.topics) ? repo.topics.slice(0, 5) : [],
    source: 'github-search',
  }));
};

const translateWithGoogle = async (text) => {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=${encodeURIComponent(
    text
  )}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`Google translate HTTP ${res.status}`);
  const data = await res.json();
  const translated = Array.isArray(data?.[0])
    ? data[0].map((part) => part?.[0] || '').join('')
    : '';
  if (!translated) throw new Error('Empty Google translate response');
  return translated.trim();
};

const translateWithMyMemory = async (text) => {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
    text.slice(0, 500)
  )}&langpair=en|zh-CN`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`MyMemory HTTP ${res.status}`);
  const data = await res.json();
  const translated = data?.responseData?.translatedText;
  if (!translated || data?.responseStatus !== 200) {
    throw new Error('Invalid MyMemory response');
  }
  return translated.trim();
};

const translateToZh = async (text) => {
  if (!text || text === '暂无项目简介' || /[\u4e00-\u9fa5]/.test(text)) {
    return text || '暂无项目简介';
  }
  try {
    return await translateWithGoogle(text);
  } catch {
    try {
      return await translateWithMyMemory(text);
    } catch {
      return text;
    }
  }
};

const VALID_RANGES = new Set(['daily', 'weekly', 'monthly']);
const RANGE_DAYS = {
  daily: 7,
  weekly: 14,
  monthly: 30,
};
const TOP_LIMIT = 20;

const translateWithCache = async (text, translationCache) => {
  if (!text || text === '暂无项目简介' || /[\u4e00-\u9fa5]/.test(text)) {
    return text || '暂无项目简介';
  }
  if (translationCache?.has(text)) {
    return translationCache.get(text);
  }
  const translated = await translateToZh(text);
  if (translationCache) {
    translationCache.set(text, translated);
  }
  return translated;
};

export const fetchTopAiReposByRange = async (
  rawSince = 'daily',
  translationCache = new Map()
) => {
  const since = VALID_RANGES.has(rawSince) ? rawSince : 'daily';
  const seen = new Set();
  const collected = [];
  const errors = [];

  const addUnique = (list) => {
    for (const item of list) {
      if (!seen.has(item.fullName)) {
        seen.add(item.fullName);
        collected.push(item);
      }
    }
  };

  // 1. 主数据源：GitHub Trending（总榜 + Python + TypeScript）
  const trendingTargets = [
    {
      url: `https://github.com/trending?since=${since}`,
      label: `trending-${since}`,
    },
    {
      url: `https://github.com/trending/python?since=${since}`,
      label: `trending-python-${since}`,
    },
    {
      url: `https://github.com/trending/typescript?since=${since}`,
      label: `trending-ts-${since}`,
    },
  ];

  const trendingResults = await Promise.allSettled(
    trendingTargets.map((target) => fetchTrendingPage(target.url, target.label))
  );

  for (const res of trendingResults) {
    if (res.status === 'fulfilled') {
      const aiItems = res.value.filter(isAiRelatedRepo);
      addUnique(aiItems);
    } else {
      errors.push(res.reason?.message || 'Trending fetch error');
    }
  }

  // 按周期新增 Star 降序排列 Trending 结果
  collected.sort(
    (a, b) =>
      (b.starsPeriod ?? b.starsToday) - (a.starsPeriod ?? a.starsToday) ||
      b.stars - a.stars
  );

  // 2. 若不足 20 条，通过 GitHub Search API 补齐对应周期高热 AI 仓库
  if (collected.length < TOP_LIMIT) {
    try {
      const searchItems = await fetchGitHubSearchAiRepos(RANGE_DAYS[since]);
      addUnique(searchItems);
    } catch (err) {
      errors.push(err?.message || 'Search API error');
    }
  }

  const topList = await Promise.all(
    collected.slice(0, TOP_LIMIT).map(async (item, idx) => ({
      rank: idx + 1,
      ...item,
      descriptionZh: await translateWithCache(item.description, translationCache),
    }))
  );

  return {
    date: new Date().toISOString().slice(0, 10),
    updatedAt: new Date().toISOString(),
    since,
    count: topList.length,
    sourceSummary: topList.some((i) => i.source.startsWith('trending'))
      ? `GitHub Trending (${since}) + Search API`
      : 'GitHub Search API',
    warnings: errors,
    items: topList,
  };
};

export const fetchDailyTopAiRepos = () => fetchTopAiReposByRange('daily');

export const fetchHuggingFaceTrendingModels = async (limit = TOP_LIMIT) => {
  const url = `https://huggingface.co/api/models?sort=trendingScore&limit=${limit}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'personal-workbench-ai-news' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`Hugging Face API failed (${res.status})`);
  }
  const list = await res.json();
  if (!Array.isArray(list)) return [];

  return list.slice(0, limit).map((model, idx) => ({
    rank: idx + 1,
    id: model.id,
    author: model.author || model.id?.split('/')[0] || 'huggingface',
    pipelineTag: model.pipeline_tag || 'model',
    likes: model.likes || 0,
    downloads: model.downloads || 0,
    trendingScore: model.trendingScore || 0,
    url: `https://huggingface.co/${model.id}`,
    tags: Array.isArray(model.tags) ? model.tags.slice(0, 4) : [],
  }));
};

export const fetchHackerNewsAiStories = async (
  limit = TOP_LIMIT,
  translationCache = new Map()
) => {
  const sinceSec = Math.floor((Date.now() - 72 * 3600 * 1000) / 1000);
  const query = 'AI OR LLM OR Agent OR OpenAI OR Anthropic OR DeepSeek';
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(
    query
  )}&tags=story&numericFilters=created_at_i>${sinceSec}&hitsPerPage=${limit}`;

  const res = await fetch(url, {
    headers: { 'User-Agent': 'personal-workbench-ai-news' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`Hacker News API failed (${res.status})`);
  }
  const data = await res.json();
  const hits = Array.isArray(data?.hits) ? data.hits : [];

  return Promise.all(
    hits.slice(0, limit).map(async (hit, idx) => {
      const title = hit.title || 'Untitled';
      const titleZh = await translateWithCache(title, translationCache);
      return {
        rank: idx + 1,
        id: hit.objectID,
        title,
        titleZh,
        url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
        hnUrl: `https://news.ycombinator.com/item?id=${hit.objectID}`,
        points: hit.points || 0,
        numComments: hit.num_comments || 0,
        author: hit.author || '',
        createdAt: hit.created_at || '',
      };
    })
  );
};

export const fetchAllTopAiRepos = async () => {
  const translationCache = new Map();
  const [daily, weekly, monthly, hfRes, hnRes] = await Promise.all([
    fetchTopAiReposByRange('daily', translationCache),
    fetchTopAiReposByRange('weekly', translationCache),
    fetchTopAiReposByRange('monthly', translationCache),
    fetchHuggingFaceTrendingModels(TOP_LIMIT).catch((err) => {
      console.warn('[fetch-ai-trending] HF warning:', err?.message);
      return [];
    }),
    fetchHackerNewsAiStories(TOP_LIMIT, translationCache).catch((err) => {
      console.warn('[fetch-ai-trending] HN warning:', err?.message);
      return [];
    }),
  ]);

  return {
    date: daily.date,
    updatedAt: new Date().toISOString(),
    limit: TOP_LIMIT,
    ranges: {
      daily,
      weekly,
      monthly,
    },
    sources: {
      huggingface: hfRes,
      hackernews: hnRes,
    },
  };
};

// CLI 执行支持：node scripts/fetch-ai-trending.mjs --out public/data/ai-trending.json
const isMainModule =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const outIndex = process.argv.indexOf('--out');
  const outPath =
    outIndex !== -1 && process.argv[outIndex + 1]
      ? resolve(process.argv[outIndex + 1])
      : resolve('public/data/ai-trending.json');

  try {
    const payload = await fetchAllTopAiRepos();
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(payload, null, 2), 'utf8');
    console.log(
      `[fetch-ai-trending] Saved daily(${payload.ranges.daily.count})/weekly(${payload.ranges.weekly.count})/monthly(${payload.ranges.monthly.count}) AI repos to ${outPath}`
    );
  } catch (error) {
    console.error('[fetch-ai-trending] Failed:', error);
    process.exitCode = 1;
  }
}
