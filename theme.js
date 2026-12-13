// Theme toggle system for The Processing Suite
// Persists preference in localStorage

(function() {
    const THEME_KEY = 'processing-suite-theme';

    const themes = {
        // Palet gelijk aan de Food Safety Suite (assets/fss.css): donker = BRP-look, licht = navy/oranje
        dark: {
            '--bg-primary': '#0e1117',
            '--bg-secondary': '#161b25',
            '--bg-card': '#1c2333',
            '--border': '#2a3548',
            '--text-primary': '#e2e8f0',
            '--text-secondary': '#a3b1c2',
            '--text-muted': '#7a8a9e',
            '--hover-bg': 'rgba(255, 255, 255, 0.03)',
            '--input-bg': '#161b25',
            '--btn-secondary-bg': '#232c3d',
            '--btn-secondary-hover': '#2a3548',
            '--accent': '#00d4aa',
            '--accent-hover': '#00b894',
            '--accent-light': 'rgba(0, 212, 170, 0.12)',
            '--status-info-bg': 'rgba(79, 172, 254, 0.07)',
            '--status-info-border': 'rgba(79, 172, 254, 0.25)',
            '--status-error-bg': 'rgba(239, 68, 68, 0.08)',
            '--status-error-border': 'rgba(239, 68, 68, 0.3)',
            '--status-success-bg': 'rgba(34, 197, 94, 0.08)',
            '--status-success-border': 'rgba(34, 197, 94, 0.3)',
            '--table-header': '#161b25',
            '--table-row-alt': 'rgba(255, 255, 255, 0.02)',
            '--shadow': 'none',
            '--chart-grid': '#2a3548',
            '--chart-text': '#7a8a9e'
        },
        light: {
            '--bg-primary': '#f5f7fa',
            '--bg-secondary': '#ffffff',
            '--bg-card': '#ffffff',
            '--border': '#dce1e8',
            '--text-primary': '#2c3e50',
            '--text-secondary': '#5f6f7f',
            '--text-muted': '#7f8c8d',
            '--hover-bg': '#eaf2f8',
            '--input-bg': '#ffffff',
            '--btn-secondary-bg': '#eef2f6',
            '--btn-secondary-hover': '#dce1e8',
            '--accent': '#e67e22',
            '--accent-hover': '#d35400',
            '--accent-light': 'rgba(230, 126, 34, 0.1)',
            '--status-info-bg': 'rgba(41, 128, 185, 0.07)',
            '--status-info-border': 'rgba(41, 128, 185, 0.3)',
            '--status-error-bg': 'rgba(192, 57, 43, 0.07)',
            '--status-error-border': 'rgba(192, 57, 43, 0.3)',
            '--status-success-bg': 'rgba(39, 174, 96, 0.08)',
            '--status-success-border': 'rgba(39, 174, 96, 0.3)',
            '--table-header': '#1a5276',
            '--table-row-alt': 'rgba(0, 0, 0, 0.02)',
            '--shadow': '0 1px 3px rgba(0,0,0,0.06)',
            '--chart-grid': '#e5e9f0',
            '--chart-text': '#5f6f7f'
        }
    };

    // Gedeelde vormgeving (assets/ps.css) laden; html[data-ps] activeert de regels
    (function loadStyle() {
        document.documentElement.setAttribute('data-ps', '');
        const saved = localStorage.getItem(THEME_KEY) || 'dark';
        document.documentElement.setAttribute('data-theme', saved);
        if (document.getElementById('ps-css')) return;
        const me = document.currentScript && document.currentScript.src;
        const l = document.createElement('link');
        l.id = 'ps-css'; l.rel = 'stylesheet';
        l.href = me ? me.replace(/theme\.js(\?.*)?$/, 'assets/ps.css') : 'assets/ps.css';
        (document.head || document.documentElement).appendChild(l);
    })();

    // Kop van elke pagina in dezelfde vorm als de Food Safety Suite:
    // [PS · Processing Suite] | [titel  ondertitel] ......... [knoppen]
    // Bestaande knoppen (thema, dashboard, projectmenu, zoeken) worden verplaatst, niet nagemaakt.
    function buildHeader() {
        const hdr = document.querySelector('body > header.header, body > .header, body > header');
        if (!hdr || hdr.classList.contains('ps-hdr')) return;
        const h1 = hdr.querySelector('h1');
        let title = '', sub = '';
        if (h1) {
            const c = h1.cloneNode(true);
            c.querySelectorAll('.suite, span').forEach(s => s.remove());
            title = c.textContent.replace(/\s+/g, ' ').trim();
        }
        const subEl = hdr.querySelector('.subtitle, .sub, p');
        if (subEl) sub = subEl.textContent.trim();
        const isDash = /(^|\/)index\.html?$/.test(location.pathname) || location.pathname.endsWith('/');
        if (isDash) { title = 'Dashboard'; sub = sub || 'Food Process Engineering'; }
        if (!title) title = document.title.split(/\s[—–-]\s/)[0];
        // knoppen en zoekveld (bovenste niveau binnen de kop)
        const sel = 'button, a, .search-box, #ps-ui, input, select';
        const controls = [...hdr.querySelectorAll(sel)].filter(el => {
            if (h1 && h1.contains(el)) return false;
            let p = el.parentElement;
            while (p && p !== hdr) { if (p.matches(sel)) return false; p = p.parentElement; }
            return true;
        });
        controls.forEach(el => { if (!el.classList.contains('search-box')) el.removeAttribute('style'); });
        hdr.removeAttribute('style');
        hdr.className = 'ps-hdr';
        hdr.innerHTML = '';
        const logo = document.createElement('a');
        logo.className = 'ps-logo'; logo.href = 'index.html';
        logo.innerHTML = 'PS <span>· Processing Suite</span>';
        const sep = document.createElement('div'); sep.className = 'ps-sep';
        const tw = document.createElement('div'); tw.className = 'ps-title';
        const nh = document.createElement('h1'); nh.textContent = title; tw.appendChild(nh);
        if (sub) { const s = document.createElement('span'); s.className = 'ps-sub'; s.textContent = sub; tw.appendChild(s); }
        const right = document.createElement('div'); right.className = 'ps-right';
        controls.forEach(el => right.appendChild(el));
        hdr.append(logo, sep, tw, right);
    }

    // Chart.js wordt na theme.js geladen: standaardwaarden zetten zodra window.Chart verschijnt
    if (typeof window.Chart === 'undefined') {
        let C;
        try {
            Object.defineProperty(window, 'Chart', { configurable: true, enumerable: true,
                get() { return C; }, set(v) { C = v; try { chartDefaults(); } catch (e) {} } });
        } catch (e) {}
    }
    // Grafieken: lettertype en standaardkleuren van het thema
    function chartDefaults() {
        if (typeof Chart === 'undefined' || !Chart.defaults) return;
        Chart.defaults.font.family = "'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
        Chart.defaults.font.size = 11.5;
        const v = themes[getTheme()];
        Chart.defaults.color = v['--chart-text'];
        Chart.defaults.borderColor = v['--chart-grid'];
    }

    function getTheme() {
        return localStorage.getItem(THEME_KEY) || 'dark';
    }

    function applyTheme(themeName) {
        const vars = themes[themeName];
        const root = document.documentElement;
        for (const [key, value] of Object.entries(vars)) {
            root.style.setProperty(key, value);
        }
        localStorage.setItem(THEME_KEY, themeName);
        document.documentElement.setAttribute('data-theme', themeName);
        if (typeof Chart !== 'undefined' && Chart.defaults) { Chart.defaults.color = vars['--chart-text']; Chart.defaults.borderColor = vars['--chart-grid']; }
        document.body.setAttribute('data-theme', themeName);

        // Update toggle button icon
        const btn = document.getElementById('themeToggle');
        if (btn) {
            btn.textContent = themeName === 'dark' ? '\u2600\uFE0F' : '\uD83C\uDF19';
            btn.title = themeName === 'dark' ? 'Schakel naar licht thema' : 'Schakel naar donker thema';
        }

        // Update all Chart.js instances
        updateChartTheme(themeName);
    }

    function toggleTheme() {
        const current = getTheme();
        applyTheme(current === 'dark' ? 'light' : 'dark');
    }

    function updateChartTheme(themeName) {
        const vars = themes[themeName];
        if (typeof Chart !== 'undefined' && Chart.instances) {
            // Chart.js v3+/v4 uses a registry
            const instances = Object.values(Chart.instances || {});
            instances.forEach(chart => {
                try {
                    // Update scales
                    if (chart.options.scales) {
                        Object.values(chart.options.scales).forEach(scale => {
                            if (scale.grid) scale.grid.color = vars['--chart-grid'];
                            if (scale.ticks) scale.ticks.color = vars['--chart-text'];
                            if (scale.title) scale.title.color = vars['--chart-text'];
                        });
                    }
                    // Update legend
                    if (chart.options.plugins && chart.options.plugins.legend) {
                        if (chart.options.plugins.legend.labels) {
                            chart.options.plugins.legend.labels.color = vars['--chart-text'];
                        }
                    }
                    // Update title
                    if (chart.options.plugins && chart.options.plugins.title) {
                        chart.options.plugins.title.color = vars['--chart-text'];
                    }
                    chart.update('none');
                } catch(e) {}
            });
        }
    }

    function getChartColors(themeName) {
        const t = themeName || getTheme();
        const vars = themes[t];
        return {
            grid: vars['--chart-grid'],
            text: vars['--chart-text'],
            bg: vars['--bg-card'],
            border: vars['--border']
        };
    }

    // Gedeelde printweergave voor alle tools: licht, zonder knoppen/navigatie
    function injectPrintStyles() {
        if (document.getElementById('ps-print-css')) return;
        const css = `@media print {
  :root, body { --bg-primary:#fff !important; --bg-secondary:#fff !important; --bg-card:#fff !important;
    --text-primary:#111 !important; --text-secondary:#333 !important; --text-muted:#555 !important;
    --border:#ccc !important; --input-bg:#fff !important; --table-header:#eee !important; }
  body { background:#fff !important; color:#111 !important; }
  #themeToggle, .btn-icon, .btn-back, #dashBtn, .preset-bar, .toast, button { display:none !important; }
  .card, .section, .result-box, .chart-container, table, canvas { break-inside:avoid; page-break-inside:avoid; }
  * { box-shadow:none !important; }
}`;
        const style = document.createElement('style');
        style.id = 'ps-print-css';
        style.textContent = css;
        document.head.appendChild(style);
    }
    // Grafieken vóór het printen in licht thema zetten, daarna terug
    window.addEventListener('beforeprint', () => updateChartTheme('light'));
    window.addEventListener('afterprint', () => updateChartTheme(getTheme()));

    // Apply theme on load
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => { buildHeader(); chartDefaults(); applyTheme(getTheme()); injectPrintStyles(); });
    } else {
        buildHeader(); chartDefaults();
        applyTheme(getTheme());
        injectPrintStyles();
    }

    // Projectlaag (opslaan, laden, rapport) op elke pagina laden
    (function loadProject() {
        if (window.Project || document.querySelector('script[src*="lib/project.js"]')) return;
        const me = document.currentScript && document.currentScript.src;
        const s = document.createElement('script');
        s.src = me ? me.replace(/theme\.js(\?.*)?$/, 'lib/project.js') : 'lib/project.js';
        s.defer = true;
        (document.head || document.documentElement).appendChild(s);
    })();

    // Expose globally
    window.ThemeManager = {
        toggle: toggleTheme,
        apply: applyTheme,
        get: getTheme,
        getChartColors: getChartColors,
        themes: themes
    };
})();
