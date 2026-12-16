import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Cpu,
  Download,
  ExternalLink,
  Flame,
  GitFork,
  Heart,
  MessageSquare,
  Radar,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';

const TIME_RANGES = [
  { id: 'daily', label: '每日', periodText: '今日', daysAgo: 7 },
  { id: 'weekly', label: '每周', periodText: '本周', daysAgo: 14 },
  { id: 'monthly', label: '每月', periodText: '本月', daysAgo: 30 },
];

const DATA_SOURCES = [
  { id: 'github', label: 'GitHub 热门' },
  { id: 'huggingface', label: 'Hugging Face 模型' },
  { id: 'hackernews', label: 'Hacker News 热议' },
];

const BOOKMARKS_KEY = 'workbench-ai-bookmarks';
const WATCH_KEYWORDS_KEY = 'workbench-watch-keywords';
const DEFAULT_WATCH_KEYWORDS = ['Agent', 'MCP', 'RAG', 'Claude', 'DeepSeek'];

const formatCount = (num) => {
  if (typeof num !== 'number' || Number.isNaN(num)) return '0';
  if (num >= 1000000) {
    return `${(num / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (num >= 1000) {
    return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return num.toLocaleString('zh-CN');
};

const formatTime = (isoString) => {
  if (!isoString) return '--';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const loadBookmarks = () => {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const loadWatchKeywords = () => {
  try {
    const raw = localStorage.getItem(WATCH_KEYWORDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_WATCH_KEYWORDS;
};

const translateBrowserToZh = async (text) => {
  if (!text || text === '暂无项目简介' || /[\u4e00-\u9fa5]/.test(text)) {
    return text || '暂无项目简介';
  }
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
      text.slice(0, 500)
    )}&langpair=en|zh-CN`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return text;
    const data = await res.json();
    const translated = data?.responseData?.translatedText;
    return translated && data?.responseStatus === 200
      ? translated.trim()
      : text;
  } catch {
    return text;
  }
};

const fetchStaticSearchFallback = async (since = 'daily') => {
  const rangeMeta =
    TIME_RANGES.find((r) => r.id === since) || TIME_RANGES[0];
  const sinceDate = new Date(
    Date.now() - rangeMeta.daysAgo * 24 * 60 * 60 * 1000
  )
    .toISOString()
    .slice(0, 10);
  const query = `(topic:ai OR topic:llm OR topic:ai-agents OR "AI agent") pushed:>=${sinceDate}`;
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(
    query
  )}&sort=stars&order=desc&per_page=20`;

  const response = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!response.ok) {
    throw new Error(`GitHub API 请求失败 (${response.status})`);
  }
  const data = await response.json();
  const rawItems = (data.items || []).slice(0, 20);
  const items = await Promise.all(
    rawItems.map(async (repo, idx) => {
      const description = repo.description || '暂无项目简介';
      const descriptionZh = await translateBrowserToZh(description);
      return {
        rank: idx + 1,
        fullName: repo.full_name,
        owner: repo.owner?.login || repo.full_name.split('/')[0],
        name: repo.name,
        url: repo.html_url,
        description,
        descriptionZh,
        language: repo.language || 'Unknown',
        languageColor: '#8b949e',
        stars: repo.stargazers_count || 0,
        forks: repo.forks_count || 0,
        starsToday: 0,
        starsPeriod: 0,
        source: 'github-search-browser',
      };
    })
  );

  return {
    date: new Date().toISOString().slice(0, 10),
    updatedAt: new Date().toISOString(),
    since,
    count: items.length,
    sourceSummary: 'GitHub Search API (浏览器直连)',
    items,
  };
};

const matchRadarKeywords = (text, keywords) => {
  if (!text || !Array.isArray(keywords) || keywords.length === 0) return [];
  const lower = text.toLowerCase();
  return keywords.filter((kw) => kw && lower.includes(kw.toLowerCase()));
};

export const AiNewsView = () => {
  const [activeSource, setActiveSource] = useState('github');
  const [since, setSince] = useState('daily');
  const [payloadByRange, setPayloadByRange] = useState({});
  const [extraSources, setExtraSources] = useState({
    huggingface: null,
    hackernews: null,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [dataModeByRange, setDataModeByRange] = useState({});
  const [searchText, setSearchText] = useState('');
  const [selectedLang, setSelectedLang] = useState('全部');
  const [onlyBookmarks, setOnlyBookmarks] = useState(false);
  const [bookmarks, setBookmarks] = useState(loadBookmarks);
  const [watchKeywords, setWatchKeywords] = useState(loadWatchKeywords);

  useEffect(() => {
    const syncKeywords = async () => {
      try {
        const res = await fetch('/api/settings', {
          signal: AbortSignal.timeout(3000),
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (Array.isArray(data.watchKeywords)) {
            setWatchKeywords(data.watchKeywords);
            localStorage.setItem(
              WATCH_KEYWORDS_KEY,
              JSON.stringify(data.watchKeywords)
            );
          }
        }
      } catch {
        // Ignore in static mode
      }
    };
    syncKeywords();
  }, []);

  const currentRange =
    TIME_RANGES.find((r) => r.id === since) || TIME_RANGES[0];
  const payload = payloadByRange[since] || null;
  const dataMode = dataModeByRange[since] || '';

  const loadGitHubTrending = useCallback(
    async (targetSince = 'daily', forceRefresh = false) => {
      if (forceRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError('');

      try {
        const apiUrl = forceRefresh
          ? `/api/ai-trending?since=${targetSince}&refresh=1`
          : `/api/ai-trending?since=${targetSince}`;
        const res = await fetch(apiUrl, { signal: AbortSignal.timeout(20000) });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const json = await res.json();
          if (Array.isArray(json.items)) {
            setPayloadByRange((prev) => ({ ...prev, [targetSince]: json }));
            setDataModeByRange((prev) => ({
              ...prev,
              [targetSince]: json.cached ? '本地服务（缓存）' : '本地服务（实时）',
            }));
            setLoading(false);
            setRefreshing(false);
            return;
          }
        }
      } catch {
        // Fallback to static snapshot
      }

      try {
        if (forceRefresh) {
          const liveData = await fetchStaticSearchFallback(targetSince);
          setPayloadByRange((prev) => ({ ...prev, [targetSince]: liveData }));
          setDataModeByRange((prev) => ({
            ...prev,
            [targetSince]: 'GitHub Search API',
          }));
        } else {
          const snapshotRes = await fetch('./data/ai-trending.json', {
            cache: 'no-cache',
          });
          if (!snapshotRes.ok) {
            throw new Error('静态数据快照加载失败');
          }
          const snapshotJson = await snapshotRes.json();
          if (snapshotJson?.ranges) {
            setPayloadByRange((prev) => ({
              ...prev,
              ...snapshotJson.ranges,
            }));
            setDataModeByRange((prev) => ({
              ...prev,
              daily: '每日构建快照',
              weekly: '每日构建快照',
              monthly: '每日构建快照',
            }));
          }
          if (snapshotJson?.sources) {
            setExtraSources((prev) => ({
              huggingface: prev.huggingface || {
                items: snapshotJson.sources.huggingface || [],
                updatedAt: snapshotJson.updatedAt,
              },
              hackernews: prev.hackernews || {
                items: snapshotJson.sources.hackernews || [],
                updatedAt: snapshotJson.updatedAt,
              },
            }));
          }
        }
      } catch (err) {
        setError(err?.message || '加载失败，请稍后重试');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  const loadExtraSource = useCallback(
    async (sourceKey, forceRefresh = false) => {
      if (forceRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError('');

      try {
        const apiUrl = forceRefresh
          ? `/api/ai-sources?source=${sourceKey}&refresh=1`
          : `/api/ai-sources?source=${sourceKey}`;
        const res = await fetch(apiUrl, { signal: AbortSignal.timeout(15000) });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const json = await res.json();
          if (Array.isArray(json.items)) {
            setExtraSources((prev) => ({ ...prev, [sourceKey]: json }));
            setLoading(false);
            setRefreshing(false);
            return;
          }
        }
      } catch {
        // Fallback to static snapshot or direct API
      }

      try {
        if (!forceRefresh) {
          const snapshotRes = await fetch('./data/ai-trending.json', {
            cache: 'no-cache',
          });
          if (snapshotRes.ok) {
            const snapshotJson = await snapshotRes.json();
            if (Array.isArray(snapshotJson?.sources?.[sourceKey])) {
              setExtraSources((prev) => ({
                ...prev,
                [sourceKey]: {
                  items: snapshotJson.sources[sourceKey],
                  updatedAt: snapshotJson.updatedAt,
                },
              }));
              setLoading(false);
              setRefreshing(false);
              return;
            }
          }
        }

        if (sourceKey === 'huggingface') {
          const res = await fetch(
            'https://huggingface.co/api/models?sort=trendingScore&limit=20'
          );
          const list = await res.json();
          const items = (Array.isArray(list) ? list : []).map((m, idx) => ({
            rank: idx + 1,
            id: m.id,
            author: m.author || m.id?.split('/')[0] || 'huggingface',
            pipelineTag: m.pipeline_tag || 'model',
            likes: m.likes || 0,
            downloads: m.downloads || 0,
            url: `https://huggingface.co/${m.id}`,
            tags: Array.isArray(m.tags) ? m.tags.slice(0, 4) : [],
          }));
          setExtraSources((prev) => ({
            ...prev,
            huggingface: { items, updatedAt: new Date().toISOString() },
          }));
        } else {
          const sinceSec = Math.floor((Date.now() - 72 * 3600 * 1000) / 1000);
          const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(
            'AI OR LLM OR Agent OR OpenAI OR Anthropic OR DeepSeek'
          )}&tags=story&numericFilters=created_at_i>${sinceSec}&hitsPerPage=20`;
          const res = await fetch(url);
          const data = await res.json();
          const hits = Array.isArray(data?.hits) ? data.hits : [];
          const items = await Promise.all(
            hits.map(async (hit, idx) => ({
              rank: idx + 1,
              id: hit.objectID,
              title: hit.title || 'Untitled',
              titleZh: await translateBrowserToZh(hit.title || ''),
              url:
                hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
              hnUrl: `https://news.ycombinator.com/item?id=${hit.objectID}`,
              points: hit.points || 0,
              numComments: hit.num_comments || 0,
            }))
          );
          setExtraSources((prev) => ({
            ...prev,
            hackernews: { items, updatedAt: new Date().toISOString() },
          }));
        }
      } catch (err) {
        setError(err?.message || '加载失败，请稍后重试');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    if (activeSource === 'github') {
      if (!payloadByRange[since]) {
        loadGitHubTrending(since, false);
      }
    } else if (!extraSources[activeSource]) {
      loadExtraSource(activeSource, false);
    }
  }, [
    activeSource,
    since,
    payloadByRange,
    extraSources,
    loadGitHubTrending,
    loadExtraSource,
  ]);

  const bookmarkIds = useMemo(
    () => new Set(bookmarks.map((b) => b.bookmarkKey)),
    [bookmarks]
  );

  const toggleBookmark = (entry) => {
    setBookmarks((prev) => {
      const exists = prev.some((b) => b.bookmarkKey === entry.bookmarkKey);
      const next = exists
        ? prev.filter((b) => b.bookmarkKey !== entry.bookmarkKey)
        : [{ ...entry, savedAt: new Date().toISOString() }, ...prev];
      try {
        localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const githubItems = payload?.items || [];
  const hfItems = extraSources.huggingface?.items || [];
  const hnItems = extraSources.hackernews?.items || [];

  const languages = useMemo(() => {
    if (activeSource !== 'github') return [];
    const counts = new Map();
    for (const item of githubItems) {
      const lang = item.language || 'Unknown';
      counts.set(lang, (counts.get(lang) || 0) + 1);
    }
    return ['全部', ...Array.from(counts.keys())];
  }, [activeSource, githubItems]);

  const filteredItems = useMemo(() => {
    const kw = searchText.trim().toLowerCase();

    if (onlyBookmarks) {
      return bookmarks.filter((b) => {
        if (!kw) return true;
        return (
          (b.title || '').toLowerCase().includes(kw) ||
          (b.subtitle || '').toLowerCase().includes(kw)
        );
      });
    }

    if (activeSource === 'github') {
      return githubItems.filter((item) => {
        const matchLang =
          selectedLang === '全部' || item.language === selectedLang;
        if (!matchLang) return false;
        if (!kw) return true;
        return (
          item.fullName.toLowerCase().includes(kw) ||
          (item.descriptionZh || '').toLowerCase().includes(kw) ||
          (item.description || '').toLowerCase().includes(kw) ||
          (item.language || '').toLowerCase().includes(kw)
        );
      });
    }

    if (activeSource === 'huggingface') {
      return hfItems.filter((item) => {
        if (!kw) return true;
        return (
          item.id.toLowerCase().includes(kw) ||
          (item.pipelineTag || '').toLowerCase().includes(kw)
        );
      });
    }

    return hnItems.filter((item) => {
      if (!kw) return true;
      return (
        (item.titleZh || '').toLowerCase().includes(kw) ||
        (item.title || '').toLowerCase().includes(kw)
      );
    });
  }, [
    onlyBookmarks,
    bookmarks,
    activeSource,
    githubItems,
    hfItems,
    hnItems,
    searchText,
    selectedLang,
  ]);

  const handleRefresh = () => {
    if (activeSource === 'github') {
      loadGitHubTrending(since, true);
    } else {
      loadExtraSource(activeSource, true);
    }
  };

  const activeUpdatedAt =
    activeSource === 'github'
      ? payload?.updatedAt
      : extraSources[activeSource]?.updatedAt;

  return (
    <section aria-labelledby="ai-news-heading">
      <header className="page-header">
        <div>
          <h1 id="ai-news-heading" className="page-title">
            AI 前沿资讯 ·{' '}
            {onlyBookmarks
              ? `我的收藏 (${bookmarks.length})`
              : activeSource === 'github'
              ? `GitHub ${currentRange.label} Top 20`
              : activeSource === 'huggingface'
              ? 'Hugging Face 热门模型 Top 20'
              : 'Hacker News AI 热议 Top 20'}
          </h1>
          <div className="page-meta">
            <span className="meta-pill">
              <Radar size={13} aria-hidden="true" />
              关注雷达：{watchKeywords.slice(0, 5).join(' / ') || '未配置'}
            </span>
            {activeSource === 'github' && dataMode && !onlyBookmarks && (
              <span className="meta-pill">模式：{dataMode}</span>
            )}
            {activeUpdatedAt && !onlyBookmarks && (
              <span>更新于 {formatTime(activeUpdatedAt)}</span>
            )}
          </div>
        </div>

        <div className="header-actions">
          {activeSource === 'github' && !onlyBookmarks && (
            <div className="range-tabs" role="tablist" aria-label="时间维度">
              {TIME_RANGES.map((range) => (
                <button
                  key={range.id}
                  type="button"
                  role="tab"
                  className="range-tab"
                  aria-selected={since === range.id}
                  onClick={() => {
                    setSince(range.id);
                    setSelectedLang('全部');
                  }}
                >
                  {range.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className="icon-btn primary"
            onClick={handleRefresh}
            disabled={loading || refreshing || onlyBookmarks}
          >
            <RefreshCw
              size={16}
              className={refreshing ? 'spin' : ''}
              aria-hidden="true"
            />
            <span>{refreshing ? '刷新中...' : '立即刷新'}</span>
          </button>
        </div>
      </header>

      {/* 数据源子标签 */}
      <div className="source-tabs" role="tablist" aria-label="情报数据源">
        {DATA_SOURCES.map((src) => (
          <button
            key={src.id}
            type="button"
            role="tab"
            className="source-tab"
            aria-selected={!onlyBookmarks && activeSource === src.id}
            onClick={() => {
              setOnlyBookmarks(false);
              setActiveSource(src.id);
              setSelectedLang('全部');
            }}
          >
            <span>{src.label}</span>
          </button>
        ))}

        <button
          type="button"
          className="filter-pill bookmarks-toggle"
          aria-pressed={onlyBookmarks}
          onClick={() => setOnlyBookmarks((prev) => !prev)}
          style={{ marginInlineStart: 'auto' }}
        >
          ★ 我的收藏 ({bookmarks.length})
        </button>
      </div>

      <div className="toolbar">
        <div className="search-box">
          <Search size={16} className="search-icon" aria-hidden="true" />
          <input
            type="search"
            className="search-input"
            placeholder="搜索项目名称、简介或关键词..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            aria-label="筛选资讯"
          />
        </div>

        {activeSource === 'github' && !onlyBookmarks && (
          <div className="filter-pills" role="group" aria-label="按编程语言筛选">
            {languages.map((lang) => (
              <button
                key={lang}
                type="button"
                className="filter-pill"
                aria-pressed={selectedLang === lang}
                onClick={() => setSelectedLang(lang)}
              >
                {lang}
              </button>
            ))}
          </div>
        )}
      </div>

      {onlyBookmarks ? (
        filteredItems.length === 0 ? (
          <div className="state-box">
            还没有收藏任何项目，点击卡片右上角书签图标即可加入「稍后试玩」。
          </div>
        ) : (
          <div className="repo-grid">
            {filteredItems.map((b) => (
              <article key={b.bookmarkKey} className="repo-card">
                <div className="repo-card-top">
                  <div className="repo-title-group">
                    <span className="meta-pill">{b.sourceLabel}</span>
                    <a
                      href={b.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="repo-link"
                      title={b.title}
                    >
                      {b.title}
                    </a>
                  </div>
                  <button
                    type="button"
                    className="bookmark-btn"
                    aria-pressed="true"
                    onClick={() => toggleBookmark(b)}
                    title="取消收藏"
                  >
                    <Bookmark size={16} fill="currentColor" aria-hidden="true" />
                  </button>
                </div>
                <p className="repo-desc">{b.subtitle}</p>
                <div className="repo-stats">
                  <span>收藏于 {formatTime(b.savedAt)}</span>
                  <a
                    href={b.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="repo-open-link"
                  >
                    <span>立即打开</span>
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        )
      ) : loading && filteredItems.length === 0 ? (
        <div className="state-box" role="status">
          正在获取最新 AI 前沿情报...
        </div>
      ) : error && filteredItems.length === 0 ? (
        <div className="state-box" role="alert">
          <p style={{ marginBlockStart: 0 }}>{error}</p>
          <button type="button" className="icon-btn" onClick={handleRefresh}>
            重新加载
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="state-box">没有匹配当前筛选条件的内容。</div>
      ) : activeSource === 'github' ? (
        <div className="repo-grid">
          {filteredItems.map((repo) => {
            const matched = matchRadarKeywords(
              `${repo.fullName} ${repo.description} ${repo.descriptionZh || ''}`,
              watchKeywords
            );
            const bookmarkKey = `github:${repo.fullName}`;
            const isBookmarked = bookmarkIds.has(bookmarkKey);

            return (
              <article
                key={repo.fullName}
                className={`repo-card ${matched.length > 0 ? 'matched' : ''}`}
              >
                <div className="repo-card-top">
                  <div className="repo-title-group">
                    <span
                      className={`rank-badge ${
                        repo.rank <= 3 ? `rank-${repo.rank}` : ''
                      }`}
                    >
                      {repo.rank}
                    </span>
                    <a
                      href={repo.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="repo-link"
                      title={repo.fullName}
                    >
                      {repo.fullName}
                    </a>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    {(repo.starsPeriod ?? repo.starsToday) > 0 && (
                      <span
                        className="today-badge"
                        title={`${currentRange.periodText}新增 Star`}
                      >
                        <Flame size={12} aria-hidden="true" />+
                        {(repo.starsPeriod ?? repo.starsToday).toLocaleString(
                          'zh-CN'
                        )}{' '}
                        {currentRange.periodText}
                      </span>
                    )}
                    <button
                      type="button"
                      className="bookmark-btn"
                      aria-pressed={isBookmarked}
                      onClick={() =>
                        toggleBookmark({
                          bookmarkKey,
                          sourceLabel: 'GitHub',
                          title: repo.fullName,
                          subtitle: repo.descriptionZh || repo.description,
                          url: repo.url,
                        })
                      }
                      title={isBookmarked ? '取消收藏' : '收藏稍后试玩'}
                    >
                      <Bookmark
                        size={16}
                        fill={isBookmarked ? 'currentColor' : 'none'}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </div>

                {matched.length > 0 && (
                  <div className="radar-row">
                    {matched.map((kw) => (
                      <span key={kw} className="radar-pill">
                        <Radar size={11} aria-hidden="true" />
                        {kw}
                      </span>
                    ))}
                  </div>
                )}

                <p
                  className="repo-desc"
                  title={
                    repo.descriptionZh && repo.descriptionZh !== repo.description
                      ? `原文：${repo.description}`
                      : repo.description
                  }
                >
                  {repo.descriptionZh || repo.description}
                </p>

                <div className="repo-stats">
                  <span className="stat-item">
                    <span
                      className="lang-dot"
                      style={{ backgroundColor: repo.languageColor || '#8b949e' }}
                      aria-hidden="true"
                    />
                    <span>{repo.language}</span>
                  </span>

                  <span className="stat-item" title="总 Star 数">
                    <Star size={14} aria-hidden="true" />
                    <span>{formatCount(repo.stars)}</span>
                  </span>

                  <span className="stat-item" title="Fork 数">
                    <GitFork size={14} aria-hidden="true" />
                    <span>{formatCount(repo.forks)}</span>
                  </span>

                  <a
                    href={repo.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="repo-open-link"
                  >
                    <span>访问仓库</span>
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      ) : activeSource === 'huggingface' ? (
        <div className="repo-grid">
          {filteredItems.map((model) => {
            const matched = matchRadarKeywords(
              `${model.id} ${model.pipelineTag}`,
              watchKeywords
            );
            const bookmarkKey = `hf:${model.id}`;
            const isBookmarked = bookmarkIds.has(bookmarkKey);

            return (
              <article
                key={model.id}
                className={`repo-card ${matched.length > 0 ? 'matched' : ''}`}
              >
                <div className="repo-card-top">
                  <div className="repo-title-group">
                    <span
                      className={`rank-badge ${
                        model.rank <= 3 ? `rank-${model.rank}` : ''
                      }`}
                    >
                      {model.rank}
                    </span>
                    <a
                      href={model.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="repo-link"
                      title={model.id}
                    >
                      {model.id}
                    </a>
                  </div>
                  <button
                    type="button"
                    className="bookmark-btn"
                    aria-pressed={isBookmarked}
                    onClick={() =>
                      toggleBookmark({
                        bookmarkKey,
                        sourceLabel: 'Hugging Face',
                        title: model.id,
                        subtitle: `任务类型：${model.pipelineTag} · 点赞 ${model.likes}`,
                        url: model.url,
                      })
                    }
                    title={isBookmarked ? '取消收藏' : '收藏模型'}
                  >
                    <Bookmark
                      size={16}
                      fill={isBookmarked ? 'currentColor' : 'none'}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                {matched.length > 0 && (
                  <div className="radar-row">
                    {matched.map((kw) => (
                      <span key={kw} className="radar-pill">
                        <Radar size={11} aria-hidden="true" />
                        {kw}
                      </span>
                    ))}
                  </div>
                )}

                <p className="repo-desc">
                  任务类型：{model.pipelineTag}
                  {model.tags?.length > 0
                    ? ` · 标签：${model.tags.join(', ')}`
                    : ''}
                </p>

                <div className="repo-stats">
                  <span className="stat-item">
                    <Cpu size={14} aria-hidden="true" />
                    <span>{model.pipelineTag}</span>
                  </span>
                  <span className="stat-item" title="点赞数">
                    <Heart size={14} aria-hidden="true" />
                    <span>{formatCount(model.likes)}</span>
                  </span>
                  <span className="stat-item" title="下载量">
                    <Download size={14} aria-hidden="true" />
                    <span>{formatCount(model.downloads)}</span>
                  </span>
                  <a
                    href={model.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="repo-open-link"
                  >
                    <span>查看模型</span>
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="repo-grid">
          {filteredItems.map((story) => {
            const matched = matchRadarKeywords(
              `${story.title} ${story.titleZh || ''}`,
              watchKeywords
            );
            const bookmarkKey = `hn:${story.id}`;
            const isBookmarked = bookmarkIds.has(bookmarkKey);

            return (
              <article
                key={story.id}
                className={`repo-card ${matched.length > 0 ? 'matched' : ''}`}
              >
                <div className="repo-card-top">
                  <div className="repo-title-group">
                    <span
                      className={`rank-badge ${
                        story.rank <= 3 ? `rank-${story.rank}` : ''
                      }`}
                    >
                      {story.rank}
                    </span>
                    <a
                      href={story.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="repo-link"
                      title={story.title}
                    >
                      {story.titleZh || story.title}
                    </a>
                  </div>
                  <button
                    type="button"
                    className="bookmark-btn"
                    aria-pressed={isBookmarked}
                    onClick={() =>
                      toggleBookmark({
                        bookmarkKey,
                        sourceLabel: 'Hacker News',
                        title: story.titleZh || story.title,
                        subtitle: story.title,
                        url: story.url,
                      })
                    }
                    title={isBookmarked ? '取消收藏' : '收藏热帖'}
                  >
                    <Bookmark
                      size={16}
                      fill={isBookmarked ? 'currentColor' : 'none'}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                {matched.length > 0 && (
                  <div className="radar-row">
                    {matched.map((kw) => (
                      <span key={kw} className="radar-pill">
                        <Radar size={11} aria-hidden="true" />
                        {kw}
                      </span>
                    ))}
                  </div>
                )}

                <p className="repo-desc" title={story.title}>
                  原标题：{story.title}
                </p>

                <div className="repo-stats">
                  <span className="stat-item" title="热度分数">
                    <Flame size={14} aria-hidden="true" />
                    <span>{story.points} points</span>
                  </span>
                  <span className="stat-item" title="评论数">
                    <MessageSquare size={14} aria-hidden="true" />
                    <span>{story.numComments} 评论</span>
                  </span>
                  <a
                    href={story.hnUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="repo-open-link"
                  >
                    <span>HN 讨论</span>
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
