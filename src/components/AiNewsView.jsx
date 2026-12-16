import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  Flame,
  GitFork,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';

const formatCount = (num) => {
  if (typeof num !== 'number' || Number.isNaN(num)) return '0';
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

const TIME_RANGES = [
  { id: 'daily', label: '每日', periodText: '今日', daysAgo: 7 },
  { id: 'weekly', label: '每周', periodText: '本周', daysAgo: 14 },
  { id: 'monthly', label: '每月', periodText: '本月', daysAgo: 30 },
];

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

export const AiNewsView = () => {
  const [since, setSince] = useState('daily');
  const [payloadByRange, setPayloadByRange] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [dataModeByRange, setDataModeByRange] = useState({});
  const [searchText, setSearchText] = useState('');
  const [selectedLang, setSelectedLang] = useState('全部');

  const currentRange =
    TIME_RANGES.find((r) => r.id === since) || TIME_RANGES[0];
  const payload = payloadByRange[since] || null;
  const dataMode = dataModeByRange[since] || '';

  const loadTrending = useCallback(
    async (targetSince = 'daily', forceRefresh = false) => {
      if (forceRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError('');

      // 1. 优先尝试本地 Node.js 后端 /api/ai-trending?since=...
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
        // 本地 API 不可用时，平滑降级到静态快照或浏览器直连
      }

      // 2. 静态托管环境（如 GitHub Pages）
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
          } else {
            setPayloadByRange((prev) => ({
              ...prev,
              [targetSince]: snapshotJson,
            }));
            setDataModeByRange((prev) => ({
              ...prev,
              [targetSince]: '每日构建快照',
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

  useEffect(() => {
    if (!payloadByRange[since]) {
      loadTrending(since, false);
    }
  }, [since, payloadByRange, loadTrending]);

  const items = payload?.items || [];

  const languages = useMemo(() => {
    const counts = new Map();
    for (const item of items) {
      const lang = item.language || 'Unknown';
      counts.set(lang, (counts.get(lang) || 0) + 1);
    }
    return ['全部', ...Array.from(counts.keys())];
  }, [items]);

  const filteredItems = useMemo(() => {
    const kw = searchText.trim().toLowerCase();
    return items.filter((item) => {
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
  }, [items, searchText, selectedLang]);

  return (
    <section aria-labelledby="ai-news-heading">
      <header className="page-header">
        <div>
          <h1 id="ai-news-heading" className="page-title">
            AI 前沿资讯 · GitHub {currentRange.label} Top 20
          </h1>
          <div className="page-meta">
            <span className="meta-pill">
              <Flame size={13} aria-hidden="true" />
              {payload?.date || '今日'} {currentRange.label}热门 AI 开源项目
            </span>
            {dataMode && <span className="meta-pill">模式：{dataMode}</span>}
            {payload?.updatedAt && (
              <span>更新于 {formatTime(payload.updatedAt)}</span>
            )}
          </div>
        </div>

        <div className="header-actions">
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

          <button
            type="button"
            className="icon-btn primary"
            onClick={() => loadTrending(since, true)}
            disabled={loading || refreshing}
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

      <div className="toolbar">
        <div className="search-box">
          <Search size={16} className="search-icon" aria-hidden="true" />
          <input
            type="search"
            className="search-input"
            placeholder="搜索项目名称、简介或编程语言..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            aria-label="筛选 AI 项目"
          />
        </div>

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
      </div>

      {loading && !payload ? (
        <div className="state-box" role="status">
          正在获取{currentRange.label} GitHub 最热门的 20 个 AI 项目...
        </div>
      ) : error && !payload ? (
        <div className="state-box" role="alert">
          <p style={{ marginBlockStart: 0 }}>{error}</p>
          <button
            type="button"
            className="icon-btn"
            onClick={() => loadTrending(since, true)}
          >
            重新加载
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="state-box">没有匹配当前筛选条件的项目。</div>
      ) : (
        <div className="repo-grid">
          {filteredItems.map((repo) => (
            <article key={repo.fullName} className="repo-card">
              <div className="repo-card-top">
                <div className="repo-title-group">
                  <span
                    className={`rank-badge ${
                      repo.rank <= 3 ? `rank-${repo.rank}` : ''
                    }`}
                    title={`今日第 ${repo.rank} 名`}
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
              </div>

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
          ))}
        </div>
      )}
    </section>
  );
};
