export const PlaceholderView = ({ module }) => {
  return (
    <section aria-labelledby="placeholder-heading">
      <header className="page-header">
        <div>
          <h1 id="placeholder-heading" className="page-title">
            {module.name}
          </h1>
          <p className="page-meta">{module.description}</p>
        </div>
      </header>

      <div className="state-box">
        <p style={{ marginBlockStart: 0, fontWeight: 600 }}>
          该模块已预留左侧栏入口，正在规划中
        </p>
        <p style={{ marginBlockEnd: 0, fontSize: '0.875rem' }}>
          后续只需在 <code>src/data/modules.js</code> 与{' '}
          <code>src/App.jsx</code> 中接入对应组件即可快速上线。
        </p>
      </div>
    </section>
  );
};
