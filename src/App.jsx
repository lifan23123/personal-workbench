import { useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { WORKBENCH_MODULES } from './data/modules.js';
import { Sidebar } from './components/Sidebar.jsx';
import { AiNewsView } from './components/AiNewsView.jsx';
import { PlaceholderView } from './components/PlaceholderView.jsx';
import { SettingsView } from './components/SettingsView.jsx';

const getInitialTheme = () => {
  try {
    const saved = localStorage.getItem('color-scheme');
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'system';
};

export const App = () => {
  const [activeModuleId, setActiveModuleId] = useState('ai-news');
  const [themeMode, setThemeMode] = useState(getInitialTheme);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.content = themeMode === 'system' ? 'light dark' : themeMode;
    }
    try {
      if (themeMode === 'system') {
        localStorage.removeItem('color-scheme');
      } else {
        localStorage.setItem('color-scheme', themeMode);
      }
    } catch {
      // Ignore storage errors
    }
  }, [themeMode]);

  const activeModule =
    WORKBENCH_MODULES.find((m) => m.id === activeModuleId) ||
    WORKBENCH_MODULES[0];

  return (
    <div className="workbench-shell">
      <Sidebar
        modules={WORKBENCH_MODULES}
        activeId={activeModuleId}
        onSelect={setActiveModuleId}
        themeMode={themeMode}
        onThemeChange={setThemeMode}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="main-area">
        <div className="mobile-topbar">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setSidebarOpen(true)}
            aria-label="打开功能菜单"
          >
            <Menu size={18} aria-hidden="true" />
            <span>菜单</span>
          </button>
          <strong>{activeModule.name}</strong>
        </div>

        <main className="content-container">
          {activeModule.id === 'ai-news' ? (
            <AiNewsView />
          ) : activeModule.id === 'settings' ? (
            <SettingsView
              themeMode={themeMode}
              onThemeChange={setThemeMode}
            />
          ) : (
            <PlaceholderView module={activeModule} />
          )}
        </main>
      </div>
    </div>
  );
};

export default App;
