# 个人工作台 (Personal Workbench)

一个可扩展的个人工作台 Web 应用，采用左侧栏模块导航设计。目前已实现首个核心模块 **「AI 前沿资讯」**，每日自动获取 GitHub 上最热门的 10 个 AI 开源项目。

## 功能特性

- **左侧栏工作台导航**：已上线「AI 前沿资讯」，预留「灵感备忘」「常用导航」「每日待办」扩展入口，支持移动端抽屉导航。
- **每日 GitHub Top 10 AI 项目**：
  - 本地运行模式（方案 A）：Node.js 后端实时抓取 GitHub Trending Daily 与 Search API，带 30 分钟内存缓存与手动强制刷新。
  - GitHub Pages 托管模式：通过 GitHub Actions 每天定时抓取最新 Top 10 数据生成静态快照，并支持前端直连 GitHub API 刷新。
- **检索与主题**：支持按关键字搜索、按编程语言过滤，以及跟随系统 / 浅色 / 深色三种主题切换。

## 本地运行

```bash
npm install
npm run dev
```

启动后访问 `http://localhost:5173`（后端 API 运行在 `http://localhost:3001`）。

单进程生产模式：

```bash
npm run fetch:ai
npm run build
npm start
```

## 部署到 GitHub Pages

1. 在 GitHub 上新建一个仓库（例如 `personal-workbench`）。
2. 将本项目推送到 `main` 分支：
   ```bash
   git remote add origin https://github.com/<你的用户名>/<仓库名>.git
   git branch -M main
   git push -u origin main
   ```
3. 在 GitHub 仓库的 **Settings -> Pages -> Build and deployment** 中，将 **Source** 选择为 **GitHub Actions**。
4. 工作流将自动构建并部署，同时每天定时更新当日热门 AI 项目榜单。
