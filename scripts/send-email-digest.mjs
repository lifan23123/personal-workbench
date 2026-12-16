import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const formatCount = (num) => {
  if (typeof num !== 'number' || Number.isNaN(num)) return '0';
  return num >= 1000
    ? `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`
    : String(num);
};

const buildEmailHtml = ({ date, items, workbenchUrl, watchKeywords = [] }) => {
  const rows = items
    .map((repo) => {
      const desc = escapeHtml(repo.descriptionZh || repo.description);
      const haystack = `${repo.fullName} ${repo.description} ${
        repo.descriptionZh || ''
      }`.toLowerCase();
      const matched = watchKeywords.filter(
        (kw) => kw && haystack.includes(kw.toLowerCase())
      );
      const radarBadge =
        matched.length > 0
          ? `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#eff6ff;color:#2563eb;font-size:12px;font-weight:600;margin-left:6px;">关注: ${escapeHtml(
              matched.join(', ')
            )}</span>`
          : '';
      const todayNum = repo.starsPeriod ?? repo.starsToday ?? 0;
      const todayBadge =
        todayNum > 0
          ? `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#ecfdf5;color:#059669;font-size:12px;font-weight:600;">+${todayNum.toLocaleString(
              'zh-CN'
            )} 今日</span>`
          : '';

      return `
        <tr>
          <td style="padding:14px 16px;border-bottom:1px solid #e2e8f0;">
            <div style="margin-bottom:6px;">
              <span style="display:inline-block;width:22px;height:22px;line-height:22px;text-align:center;border-radius:6px;background:${
                repo.rank <= 3 ? '#2563eb' : '#eef2f6'
              };color:${
        repo.rank <= 3 ? '#ffffff' : '#475569'
      };font-size:12px;font-weight:700;margin-right:8px;">${repo.rank}</span>
              <a href="${escapeHtml(
                repo.url
              )}" style="color:#0f172a;font-size:15px;font-weight:700;text-decoration:none;">${escapeHtml(
        repo.fullName
      )}</a>
              <span style="margin-left:8px;">${todayBadge}${radarBadge}</span>
            </div>
            <div style="color:#475569;font-size:13px;line-height:1.55;margin-bottom:8px;">
              ${desc}
            </div>
            <div style="color:#64748b;font-size:12px;">
              <span style="margin-right:12px;">语言：${escapeHtml(
                repo.language || 'Unknown'
              )}</span>
              <span style="margin-right:12px;">★ ${formatCount(
                repo.stars
              )}</span>
              <span>Fork ${formatCount(repo.forks)}</span>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  return `
  <!doctype html>
  <html lang="zh-CN">
    <body style="margin:0;padding:20px;background:#f6f8fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
        <tr>
          <td style="padding:20px 24px;background:linear-gradient(135deg,#2563eb,#7c3aed);color:#ffffff;">
            <div style="font-size:18px;font-weight:700;margin-bottom:4px;">AI 前沿资讯 · GitHub 每日 Top ${
              items.length
            }</div>
            <div style="font-size:13px;opacity:0.9;">日期：${escapeHtml(
              date
            )} · 自动精选当日最热门 AI 开源项目</div>
          </td>
        </tr>
        ${rows}
        <tr>
          <td style="padding:18px 24px;text-align:center;background:#f8fafc;">
            <a href="${escapeHtml(
              workbenchUrl
            )}" style="display:inline-block;padding:10px 20px;background:#2563eb;color:#ffffff;border-radius:8px;font-size:14px;font-weight:600;text-decoration:none;">打开个人工作台查看完整榜单</a>
          </td>
        </tr>
      </table>
    </body>
  </html>
  `;
};

const buildEmailText = ({ date, items, workbenchUrl }) => {
  const lines = [
    `AI 前沿资讯 · GitHub 每日 Top ${items.length} (${date})`,
    '',
    ...items.map(
      (r) =>
        `${r.rank}. ${r.fullName} (★ ${formatCount(r.stars)}, +${
          r.starsPeriod ?? r.starsToday ?? 0
        } 今日)\n   ${r.descriptionZh || r.description}\n   ${r.url}`
    ),
    '',
    `在线工作台：${workbenchUrl}`,
  ];
  return lines.join('\n');
};

const loadSettings = async () => {
  try {
    const raw = await readFile(resolve('config/settings.json'), 'utf8');
    return JSON.parse(raw);
  } catch {
    return { emailDigestEnabled: true };
  }
};

export const sendEmailDigest = async ({
  dryRun = false,
  ignoreDisabled = false,
} = {}) => {
  const settings = await loadSettings();
  const envEnabled = process.env.EMAIL_DIGEST_ENABLED;
  const isEnabled =
    envEnabled !== undefined
      ? envEnabled !== 'false'
      : settings.emailDigestEnabled !== false;

  if (!dryRun && !ignoreDisabled && !isEnabled) {
    console.log(
      '[email-digest] Paused: emailDigestEnabled is set to false.'
    );
    return { skipped: true, reason: 'disabled' };
  }

  const dataPath = resolve('public/data/ai-trending.json');
  const raw = await readFile(dataPath, 'utf8');
  const payload = JSON.parse(raw);

  const daily = payload?.ranges?.daily || payload;
  const items = Array.isArray(daily?.items) ? daily.items : [];
  if (items.length === 0) {
    console.log('[email-digest] No items found, skipping.');
    return { skipped: true, reason: 'empty' };
  }

  const date = daily.date || payload.date || new Date().toISOString().slice(0, 10);
  const workbenchUrl =
    process.env.WORKBENCH_URL ||
    'https://lifan23123.github.io/personal-workbench/';

  const html = buildEmailHtml({
    date,
    items,
    workbenchUrl,
    watchKeywords: Array.isArray(settings.watchKeywords)
      ? settings.watchKeywords
      : [],
  });
  const text = buildEmailText({ date, items, workbenchUrl });

  if (dryRun) {
    console.log(
      `[email-digest] Dry-run OK: generated digest for ${date} (${items.length} repos, html=${html.length} chars).`
    );
    return { dryRun: true, date, count: items.length };
  }

  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (!smtpUser || !smtpPass) {
    console.log(
      '[email-digest] Skipped: SMTP_USER or SMTP_PASS secret is not configured.'
    );
    return { skipped: true, reason: 'missing_credentials' };
  }

  const smtpHost = process.env.SMTP_HOST || 'smtp.qq.com';
  const smtpPort = Number.parseInt(process.env.SMTP_PORT || '465', 10);
  const mailTo = process.env.MAIL_TO || settings.mailTo || smtpUser;

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });

  const info = await transporter.sendMail({
    from: `"个人工作台 · AI 资讯" <${smtpUser}>`,
    to: mailTo,
    subject: `【AI 前沿资讯】${date} GitHub 最热门 ${items.length} 个 AI 项目`,
    text,
    html,
  });

  console.log(`[email-digest] Sent successfully: ${info.messageId} -> ${mailTo}`);
  return { sent: true, messageId: info.messageId, mailTo };
};

const isMainModule =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const dryRun = process.argv.includes('--dry-run');
  sendEmailDigest({ dryRun }).catch((err) => {
    console.error('[email-digest] Failed:', err);
    process.exitCode = 1;
  });
}
