import { useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Database,
  Laptop,
  Mail,
  Moon,
  Radar,
  Send,
  Sun,
} from 'lucide-react';

const REPO_OWNER = 'lifan23123';
const REPO_NAME = 'personal-workbench';
const LOCAL_SETTINGS_KEY = 'workbench-email-settings';
const WATCH_KEYWORDS_KEY = 'workbench-watch-keywords';
const DEFAULT_WATCH_KEYWORDS = ['Agent', 'MCP', 'RAG', 'Claude', 'DeepSeek'];
const GH_TOKEN_KEY = 'workbench-gh-pat';

const readBrowserSettings = () => {
  try {
    const raw = localStorage.getItem(LOCAL_SETTINGS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Ignore storage errors
  }
  return { emailDigestEnabled: true, mailTo: '1641172976@qq.com' };
};

const writeBrowserSettings = (data) => {
  try {
    localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
};

export const SettingsView = ({ themeMode, onThemeChange }) => {
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [mailTo, setMailTo] = useState('1641172976@qq.com');
  const [isLocalMode, setIsLocalMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [keywordsText, setKeywordsText] = useState(() => {
    try {
      const raw = localStorage.getItem(WATCH_KEYWORDS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.join(', ');
      }
    } catch {
      // Ignore
    }
    return DEFAULT_WATCH_KEYWORDS.join(', ');
  });
  const [keywordsNotice, setKeywordsNotice] = useState('');
  const [ghToken, setGhToken] = useState(() => {
    try {
      return localStorage.getItem(GH_TOKEN_KEY) || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    let cancelled = false;
    const initSettings = async () => {
      try {
        const res = await fetch('/api/settings', {
          signal: AbortSignal.timeout(4000),
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (!cancelled) {
            setIsLocalMode(true);
            setEmailEnabled(data.emailDigestEnabled !== false);
            setMailTo(data.mailTo || '1641172976@qq.com');
            if (Array.isArray(data.watchKeywords)) {
              setKeywordsText(data.watchKeywords.join(', '));
              try {
                localStorage.setItem(
                  WATCH_KEYWORDS_KEY,
                  JSON.stringify(data.watchKeywords)
                );
              } catch {
                // Ignore
              }
            }
            setLoading(false);
            return;
          }
        }
      } catch {
        // Static GitHub Pages mode
      }

      if (!cancelled) {
        const saved = readBrowserSettings();
        setIsLocalMode(false);
        setEmailEnabled(saved.emailDigestEnabled !== false);
        setMailTo(saved.mailTo || '1641172976@qq.com');
        setLoading(false);
      }
    };

    initSettings();
    const handleSaveKeywords = async () => {
    const list = keywordsText
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    setKeywordsNotice('');
    try {
      localStorage.setItem(WATCH_KEYWORDS_KEY, JSON.stringify(list));
    } catch {
      // Ignore
    }
    if (isLocalMode) {
      try {
        await fetch('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ watchKeywords: list }),
        });
      } catch {
        // Ignore
      }
    }
    setKeywordsNotice(`已保存 ${list.length} 个关注关键词，返回「AI 前沿资讯」即可看到高亮效果。`);
  };

  return () => {
      cancelled = true;
    };
  }, []);

  const syncGitHubVariable = async (nextEnabled) => {
    if (!ghToken.trim()) return null;
    const varUrl = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/actions/variables/EMAIL_DIGEST_ENABLED`;
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${ghToken.trim()}`,
      'Content-Type': 'application/json',
    };
    const body = JSON.stringify({
      name: 'EMAIL_DIGEST_ENABLED',
      value: nextEnabled ? 'true' : 'false',
    });

    const patchRes = await fetch(varUrl, { method: 'PATCH', headers, body });
    if (patchRes.status === 404) {
      const createRes = await fetch(
        `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/actions/variables`,
        { method: 'POST', headers, body }
      );
      if (!createRes.ok) {
        throw new Error(`创建 GitHub 变量失败 (${createRes.status})`);
      }
      return true;
    }
    if (!patchRes.ok) {
      throw new Error(`同步 GitHub 变量失败 (${patchRes.status})`);
    }
    return true;
  };

  const persistEmailSettings = async (nextEnabled, nextMailTo = mailTo) => {
    setSaving(true);
    setStatusMessage('');
    writeBrowserSettings({
      emailDigestEnabled: nextEnabled,
      mailTo: nextMailTo,
    });

    try {
      if (isLocalMode) {
        const res = await fetch('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            emailDigestEnabled: nextEnabled,
            mailTo: nextMailTo,
          }),
        });
        if (!res.ok) {
          throw new Error('保存本地配置失败');
        }
      }

      if (ghToken.trim()) {
        await syncGitHubVariable(nextEnabled);
        setStatusMessage(
          nextEnabled
            ? '已开启邮件推送，并已同步到 GitHub Actions 云端开关。'
            : '已关闭邮件推送，并已同步暂停 GitHub Actions 定时发信。'
        );
      } else if (isLocalMode) {
        setStatusMessage(
          nextEnabled
            ? '已保存本地配置：开启每日邮件推送。'
            : '已保存本地配置：暂停每日邮件推送。'
        );
      } else {
        setStatusMessage(
          '已保存浏览器状态。如需直接控制 GitHub 云端定时开关，可在下方填入 GitHub Token 或前往仓库 Variables 修改 EMAIL_DIGEST_ENABLED。'
        );
      }
    } catch (err) {
      setStatusMessage(err?.message || '保存失败，请检查网络或配置');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEmail = async () => {
    const next = !emailEnabled;
    setEmailEnabled(next);
    await persistEmailSettings(next, mailTo);
  };

  const handleTestEmail = async () => {
    setTestingEmail(true);
    setStatusMessage('');
    try {
      if (isLocalMode) {
        const res = await fetch('/api/notify-email', { method: 'POST' });
        const data = await res.json();
        if (data.sent) {
          setStatusMessage(`测试邮件已发送至 ${data.mailTo}！`);
        } else if (data.reason === 'missing_credentials') {
          setStatusMessage(
            '本地服务未设置 SMTP_USER / SMTP_PASS 环境变量；云端推送请使用 GitHub Secrets。'
          );
        } else {
          setStatusMessage(data.error || '发送未执行');
        }
      } else if (ghToken.trim()) {
        const res = await fetch(
          `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/actions/workflows/deploy.yml/dispatches`,
          {
            method: 'POST',
            headers: {
              Accept: 'application/vnd.github+json',
              Authorization: `Bearer ${ghToken.trim()}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ ref: 'main' }),
          }
        );
        if (!res.ok) {
          throw new Error(`触发 GitHub 工作流失败 (${res.status})`);
        }
        setStatusMessage('已触发 GitHub Actions 工作流，约 1 分钟后请注意查收邮件！');
      } else {
        setStatusMessage(
          '当前为静态页面模式，请先在下方填入 GitHub Token，或前往仓库 Actions 手动点击 Run workflow 测试发信。'
        );
      }
    } catch (err) {
      setStatusMessage(err?.message || '测试发送失败');
    } finally {
      setTestingEmail(false);
    }
  };

  const handleSaveToken = (value) => {
    setGhToken(value);
    try {
      if (value.trim()) {
        localStorage.setItem(GH_TOKEN_KEY, value.trim());
      } else {
        localStorage.removeItem(GH_TOKEN_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const handleSaveKeywords = async () => {
    const list = keywordsText
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    setKeywordsNotice('');
    try {
      localStorage.setItem(WATCH_KEYWORDS_KEY, JSON.stringify(list));
    } catch {
      // Ignore
    }
    if (isLocalMode) {
      try {
        await fetch('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ watchKeywords: list }),
        });
      } catch {
        // Ignore
      }
    }
    setKeywordsNotice(`已保存 ${list.length} 个关注关键词，返回「AI 前沿资讯」即可看到高亮效果。`);
  };

  return (
    <section aria-labelledby="settings-heading">
      <header className="page-header">
        <div>
          <h1 id="settings-heading" className="page-title">
            工作台设置
          </h1>
          <div className="page-meta">
            <span className="meta-pill">
              运行模式：{isLocalMode ? '本地后端服务' : 'GitHub Pages 静态托管'}
            </span>
          </div>
        </div>
      </header>

      <div className="settings-stack">
        {/* 邮件推送设置卡片 */}
        <article className="settings-card">
          <div className="settings-card-header">
            <div className="settings-title-row">
              <Mail size={19} aria-hidden="true" />
              <div>
                <h2 className="settings-card-title">每日 AI 资讯邮件推送</h2>
                <p className="settings-card-desc">
                  每天北京时间 08:30 自动抓取 GitHub 最热门 AI 项目并发送日报到你的邮箱
                </p>
              </div>
            </div>

            <label className="switch-control" aria-label="开启或关闭邮件推送">
              <input
                type="checkbox"
                role="switch"
                checked={emailEnabled}
                onChange={handleToggleEmail}
                disabled={loading || saving}
              />
              <span className="switch-slider" aria-hidden="true" />
              <span className="switch-label">
                {emailEnabled ? '已开启' : '已关闭'}
              </span>
            </label>
          </div>

          <div className="settings-fields">
            <div className="field-row">
              <label htmlFor="mail-to-input" className="field-label">
                收件邮箱
              </label>
              <div className="field-inline">
                <input
                  id="mail-to-input"
                  type="email"
                  className="text-input"
                  value={mailTo}
                  onChange={(e) => setMailTo(e.target.value)}
                  placeholder="例如 1641172976@qq.com"
                />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => persistEmailSettings(emailEnabled, mailTo)}
                  disabled={saving}
                >
                  保存邮箱
                </button>
                <button
                  type="button"
                  className="icon-btn primary"
                  onClick={handleTestEmail}
                  disabled={testingEmail}
                >
                  <Send size={14} aria-hidden="true" />
                  <span>{testingEmail ? '发送中...' : '立即测试发送'}</span>
                </button>
              </div>
            </div>

            <div className="field-row">
              <label htmlFor="gh-pat-input" className="field-label">
                GitHub Token（可选，用于网页直接开关云端定时推送）
              </label>
              <input
                id="gh-pat-input"
                type="password"
                className="text-input"
                value={ghToken}
                onChange={(e) => handleSaveToken(e.target.value)}
                placeholder="仅保存在本地浏览器 localStorage，需 repo / variables 权限"
              />
            </div>
          </div>

          {statusMessage && (
            <div className="settings-notice" role="status">
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          )}
        </article>

        {/* 关键词关注雷达 */}
        <article className="settings-card">
          <div className="settings-title-row">
            <Radar size={19} aria-hidden="true" />
            <div>
              <h2 className="settings-card-title">AI 关键词关注雷达</h2>
              <p className="settings-card-desc">
                用逗号分隔输入你最关心的技术词（如 Agent, MCP, RAG），命中时将在资讯卡片和日报中高亮提示
              </p>
            </div>
          </div>

          <div className="field-inline" style={{ marginBlockStart: '0.875rem' }}>
            <input
              type="text"
              className="text-input"
              value={keywordsText}
              onChange={(e) => setKeywordsText(e.target.value)}
              placeholder="Agent, MCP, RAG, Claude, DeepSeek"
              aria-label="关注关键词列表"
            />
            <button
              type="button"
              className="icon-btn primary"
              onClick={handleSaveKeywords}
            >
              保存关键词
            </button>
          </div>

          {keywordsNotice && (
            <div className="settings-notice" role="status">
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{keywordsNotice}</span>
            </div>
          )}
        </article>

        {/* 外观设置卡片 */}
        <article className="settings-card">
          <div className="settings-title-row">
            <Bell size={19} aria-hidden="true" />
            <div>
              <h2 className="settings-card-title">界面外观主题</h2>
              <p className="settings-card-desc">
                选择跟随操作系统自动切换，或手动固定为浅色 / 深色模式
              </p>
            </div>
          </div>

          <div
            className="theme-switcher"
            style={{ maxInlineSize: '320px', marginBlockStart: '0.875rem' }}
            role="group"
            aria-label="选择界面主题"
          >
            <button
              type="button"
              className="theme-btn"
              aria-pressed={themeMode === 'system'}
              onClick={() => onThemeChange('system')}
            >
              <Laptop size={14} aria-hidden="true" />
              <span>跟随系统</span>
            </button>
            <button
              type="button"
              className="theme-btn"
              aria-pressed={themeMode === 'light'}
              onClick={() => onThemeChange('light')}
            >
              <Sun size={14} aria-hidden="true" />
              <span>浅色模式</span>
            </button>
            <button
              type="button"
              className="theme-btn"
              aria-pressed={themeMode === 'dark'}
              onClick={() => onThemeChange('dark')}
            >
              <Moon size={14} aria-hidden="true" />
              <span>深色模式</span>
            </button>
          </div>
        </article>

        {/* 数据源概览 */}
        <article className="settings-card">
          <div className="settings-title-row">
            <Database size={19} aria-hidden="true" />
            <div>
              <h2 className="settings-card-title">数据抓取与翻译说明</h2>
              <p className="settings-card-desc">
                当前默认抓取 GitHub 每日 / 每周 / 每月 Top 20 AI 项目，并自动翻译英文简介为中文。
              </p>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
};
