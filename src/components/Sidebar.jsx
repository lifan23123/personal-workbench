import {
  CheckSquare,
  Compass,
  Laptop,
  Layers,
  Moon,
  NotebookPen,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';

const ICON_MAP = {
  Sparkles,
  NotebookPen,
  Compass,
  CheckSquare,
  Settings,
};

export const Sidebar = ({
  modules,
  activeId,
  onSelect,
  themeMode,
  onThemeChange,
  isOpen,
  onClose,
}) => {
  return (
    <>
      <div
        className={`sidebar-backdrop ${isOpen ? 'open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`sidebar ${isOpen ? 'open' : ''}`}
        aria-label="工作台功能导航"
      >
        <div className="sidebar-brand">
          <div className="brand-logo" aria-hidden="true">
            <Layers size={20} />
          </div>
          <div>
            <div className="brand-title">个人工作台</div>
            <div className="brand-subtitle">Personal Workbench</div>
          </div>
        </div>

        <nav aria-label="功能模块">
          <div className="nav-section-label">功能模块</div>
          <div className="nav-list">
            {modules.map((mod) => {
              const IconComponent = ICON_MAP[mod.iconName] || Sparkles;
              const isCurrent = mod.id === activeId;
              return (
                <button
                  key={mod.id}
                  type="button"
                  className="nav-item"
                  aria-current={isCurrent ? 'page' : undefined}
                  onClick={() => {
                    onSelect(mod.id);
                    onClose();
                  }}
                >
                  <IconComponent size={18} aria-hidden="true" />
                  <span>{mod.name}</span>
                  {mod.badge && <span className="nav-badge">{mod.badge}</span>}
                </button>
              );
            })}
          </div>
        </nav>

        <div className="sidebar-footer">
          <div className="nav-section-label" style={{ paddingInline: 0 }}>
            界面主题
          </div>
          <div
            className="theme-switcher"
            role="group"
            aria-label="选择界面主题"
          >
            <button
              type="button"
              className="theme-btn"
              aria-pressed={themeMode === 'system'}
              onClick={() => onThemeChange('system')}
              title="跟随系统"
            >
              <Laptop size={14} aria-hidden="true" />
              <span>自动</span>
            </button>
            <button
              type="button"
              className="theme-btn"
              aria-pressed={themeMode === 'light'}
              onClick={() => onThemeChange('light')}
              title="浅色模式"
            >
              <Sun size={14} aria-hidden="true" />
              <span>浅色</span>
            </button>
            <button
              type="button"
              className="theme-btn"
              aria-pressed={themeMode === 'dark'}
              onClick={() => onThemeChange('dark')}
              title="深色模式"
            >
              <Moon size={14} aria-hidden="true" />
              <span>深色</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
