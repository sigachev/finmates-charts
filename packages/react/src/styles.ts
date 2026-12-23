import type { ChartTheme } from '@finmates/charts-core';

function luminance(color: string): number {
    const m = color.match(/^#([0-9a-f]{6})$/i);
    if (!m) return 0;
    const n = parseInt(m[1], 16);
    return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

export function isDarkTheme(t: ChartTheme): boolean {
    return luminance(t.background) < 0.5;
}

/** CSS variables for the toolbars and dialogs, taken from the chart theme so both always match. */
export function themeVars(t: ChartTheme): Record<string, string> {
    const dark = isDarkTheme(t);
    return {
        '--fmc-bg': t.background,
        '--fmc-text': t.text,
        '--fmc-muted': t.textMuted,
        '--fmc-border': t.border,
        '--fmc-accent': t.accent,
        '--fmc-up': t.up,
        '--fmc-down': t.down,
        '--fmc-hover': dark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
        '--fmc-active': dark ? 'rgba(38,136,235,0.18)' : 'rgba(38,136,235,0.12)',
        '--fmc-panel': dark ? '#1e2026' : '#ffffff',
        '--fmc-shadow': dark ? '0 8px 28px rgba(0,0,0,0.5)' : '0 8px 28px rgba(0,0,0,0.14)',
        '--fmc-font': t.fontFamily,
    };
}

export const CSS = `
.fmc{position:relative;display:flex;flex-direction:column;background:var(--fmc-bg);color:var(--fmc-text);font:13px/1.35 var(--fmc-font);overflow:hidden;user-select:none;box-sizing:border-box}
.fmc *{box-sizing:border-box}
.fmc.fmc-fill{position:fixed;inset:0;z-index:2147483000;width:100%!important;height:100%!important;border-radius:0!important;margin:0!important}
.fmc:fullscreen{border-radius:0!important}
.fmc-top{display:flex;align-items:center;gap:2px;height:40px;padding:0 6px;border-bottom:1px solid var(--fmc-border);flex:none;overflow-x:auto;scrollbar-width:none}
.fmc-top::-webkit-scrollbar{display:none}
.fmc-top>*{flex-shrink:0}
.fmc-wide{display:inline-flex;align-items:center;gap:2px}
.fmc-narrow{display:none}
.fmc-btn.fmc-outline{border:1px solid var(--fmc-border);margin:0 4px;font-size:12px;height:26px}
.fmc-top-simple{height:48px;padding:0 10px;gap:6px;border-bottom:0}
.fmc-top-simple .fmc-pin{right:-10px;margin-right:-10px;padding-right:10px}
.fmc-seg{display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:9px;background:var(--fmc-hover)}
.fmc-seg .fmc-btn{height:28px;min-width:34px;padding:0 10px;border-radius:7px;font-weight:600;color:var(--fmc-muted)}
.fmc-seg .fmc-btn:hover{background:transparent;color:var(--fmc-text)}
.fmc-seg .fmc-btn[aria-pressed=true],.fmc-seg .fmc-btn.fmc-on{background:var(--fmc-bg);color:var(--fmc-text);box-shadow:0 1px 2px rgba(0,0,0,.16)}
.fmc-seg-sep{width:1px;height:16px;background:var(--fmc-border);margin:0 3px}
.fmc-seg.fmc-narrow{display:none}
.fmc-body{display:flex;flex:1;min-height:0}
.fmc-left{display:flex;flex-direction:column;gap:2px;width:44px;padding:6px 4px;border-right:1px solid var(--fmc-border);flex:none;overflow-y:auto;scrollbar-width:none}
.fmc-plot{position:relative;flex:1;min-width:0}
.fmc-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;min-width:30px;padding:0 8px;border:0;border-radius:6px;background:transparent;color:var(--fmc-text);font:inherit;cursor:pointer;white-space:nowrap}
.fmc-btn:hover{background:var(--fmc-hover)}
.fmc-btn:focus-visible{outline:2px solid var(--fmc-accent);outline-offset:-2px}
.fmc-btn[aria-pressed=true],.fmc-btn.fmc-on{background:var(--fmc-active);color:var(--fmc-accent)}
.fmc-btn:disabled{opacity:.4;cursor:default;background:transparent}
.fmc-btn svg{width:18px;height:18px;flex:none}
.fmc-sep{width:1px;height:20px;background:var(--fmc-border);margin:0 4px;flex:none}
.fmc-sep+.fmc-sep,.fmc-top>.fmc-sep:first-child,.fmc-sep+.fmc-grow+.fmc-sep{display:none}
.fmc-hsep{height:1px;background:var(--fmc-border);margin:4px 2px}
.fmc-sym{font-weight:600}
.fmc-grow{flex:1}
.fmc-pin{position:sticky;right:-6px;display:flex;align-items:center;gap:2px;height:100%;margin-right:-6px;padding:0 6px 0 4px;background:var(--fmc-bg)}
.fmc-pin:empty{display:none}
.fmc-legend{position:absolute;left:8px;z-index:2;display:flex;flex-direction:column;gap:2px;pointer-events:none;max-width:calc(100% - 90px)}
.fmc-lrow{display:flex;align-items:center;gap:6px;white-space:nowrap;overflow:hidden;min-height:20px;font-size:12px;pointer-events:auto;width:max-content;max-width:100%;padding:0 4px;border-radius:4px}
.fmc-lrow:hover{background:var(--fmc-hover)}
.fmc-lrow>span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.fmc-lrow .fmc-lbtns{display:inline-flex;gap:0;flex:none;overflow:visible}
.fmc-lrow .fmc-lbtns .fmc-btn{display:none}
.fmc-lrow .fmc-lbtns .fmc-btn:last-child{display:inline-flex;opacity:.6}
.fmc-lrow:hover .fmc-lbtns .fmc-btn,.fmc-lrow:focus-within .fmc-lbtns .fmc-btn{display:inline-flex;opacity:1}
@media (hover:none){.fmc-lrow .fmc-lbtns .fmc-btn{display:inline-flex;opacity:1}}
.fmc-lrow .fmc-btn{height:20px;min-width:20px;padding:0 2px}
.fmc-lrow .fmc-btn svg{width:14px;height:14px}
.fmc-title{font-weight:600;font-size:13px}
.fmc-mut{color:var(--fmc-muted)}
.fmc-check{display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.fmc-input[aria-invalid=true]{border-color:var(--fmc-down)}
.fmc-num{font-variant-numeric:tabular-nums}
.fmc-pop{position:absolute;z-index:20;background:var(--fmc-panel);border:1px solid var(--fmc-border);border-radius:8px;box-shadow:var(--fmc-shadow);padding:4px;min-width:180px;max-height:420px;overflow:auto}
.fmc-item{display:flex;align-items:center;gap:8px;width:100%;height:32px;padding:0 10px;border:0;border-radius:6px;background:transparent;color:var(--fmc-text);font:inherit;text-align:left;cursor:pointer}
.fmc-item:hover,.fmc-item.fmc-focus{background:var(--fmc-hover)}
.fmc-item.fmc-on{color:var(--fmc-accent)}
.fmc-item svg{width:18px;height:18px;flex:none}
.fmc-item .fmc-hint{margin-left:auto;color:var(--fmc-muted);font-size:12px}
.fmc-group{padding:8px 10px 4px;font-size:11px;font-weight:600;color:var(--fmc-muted);text-transform:uppercase;letter-spacing:.04em}
.fmc-modal-bg{position:absolute;inset:0;z-index:30;background:rgba(0,0,0,.35);display:flex;align-items:flex-start;justify-content:center;padding:48px 12px}
.fmc-modal{width:min(520px,100%);max-height:calc(100% - 24px);display:flex;flex-direction:column;background:var(--fmc-panel);border:1px solid var(--fmc-border);border-radius:10px;box-shadow:var(--fmc-shadow)}
.fmc-modal-h{display:flex;align-items:center;gap:8px;padding:12px 12px 12px 16px;border-bottom:1px solid var(--fmc-border);font-weight:600;font-size:15px}
.fmc-modal-b{padding:8px;overflow:auto}
.fmc-modal-f{display:flex;justify-content:flex-end;gap:8px;padding:10px 12px;border-top:1px solid var(--fmc-border)}
.fmc-input{height:34px;width:100%;padding:0 10px;border:1px solid var(--fmc-border);border-radius:6px;background:var(--fmc-bg);color:var(--fmc-text);font:inherit}
.fmc-input:focus{outline:none;border-color:var(--fmc-accent)}
.fmc-field{display:grid;grid-template-columns:1fr 140px;align-items:center;gap:8px;padding:6px 8px}
.fmc-primary{background:var(--fmc-accent);color:#fff}
.fmc-primary:hover{background:var(--fmc-accent);filter:brightness(1.1)}
.fmc-float{position:absolute;z-index:10;display:flex;align-items:center;gap:2px;padding:3px;background:var(--fmc-panel);border:1px solid var(--fmc-border);border-radius:8px;box-shadow:var(--fmc-shadow)}
.fmc-swatch{width:18px;height:18px;border-radius:4px;border:1px solid var(--fmc-border)}
.fmc-swatches{display:grid;grid-template-columns:repeat(8,22px);gap:4px;padding:6px}
.fmc-swatches button{width:22px;height:22px;border-radius:4px;border:1px solid var(--fmc-border);cursor:pointer;padding:0}
.fmc-status{position:absolute;left:50%;top:40%;transform:translate(-50%,-50%);z-index:5;color:var(--fmc-muted);pointer-events:none}
.fmc-show-sm{display:none}
.fmc-pane-btns{position:absolute;z-index:3;display:flex;gap:0;transform:translateX(-100%);opacity:0;transition:opacity .12s;background:var(--fmc-panel);border-radius:6px}
.fmc-plot:hover .fmc-pane-btns,.fmc-pane-btns:focus-within{opacity:1}
.fmc-pane-btns .fmc-btn{height:20px;min-width:22px;padding:0 2px}
.fmc-pane-btns .fmc-btn svg{width:14px;height:14px}
.fmc-signal{left:56px;bottom:72px;flex-direction:column;align-items:stretch;gap:8px;padding:12px;width:320px}
.fmc-signal-row{display:grid;grid-template-columns:52px 1fr auto;align-items:center;gap:8px}
.fmc-signal-row .fmc-input{height:32px}
.fmc-seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:2px;padding:2px;background:var(--fmc-hover);border-radius:8px}
.fmc-seg button{height:28px;border:0;border-radius:6px;background:transparent;color:var(--fmc-muted);font:inherit;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 6px}
.fmc-seg button:focus-visible{outline:2px solid var(--fmc-accent);outline-offset:-2px}
.fmc-seg button.fmc-on{background:var(--fmc-panel);color:var(--fmc-text);font-weight:600;box-shadow:0 0 0 1px var(--fmc-border)}
.fmc-seg button.fmc-long{color:var(--fmc-up)}
.fmc-seg button.fmc-short{color:var(--fmc-down)}
.fmc-bottom{display:flex;align-items:center;gap:2px;height:32px;padding:0 6px;border-top:1px solid var(--fmc-border);flex:none;overflow-x:auto;scrollbar-width:none}
.fmc-bottom::-webkit-scrollbar{display:none}
.fmc-bottom>*{flex-shrink:0}
.fmc-bottom .fmc-btn{height:24px;min-width:28px;padding:0 6px;font-size:12px}
.fmc-obj{display:flex;align-items:center;gap:6px;min-height:30px;padding:0 4px 0 8px;border-radius:6px}
.fmc-obj:hover,.fmc-obj.fmc-on{background:var(--fmc-hover)}
.fmc-obj>button.fmc-obj-name{flex:1;min-width:0;display:flex;align-items:center;gap:8px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;padding:0;height:30px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fmc-obj svg{width:16px;height:16px;flex:none}
.fmc-obj .fmc-btn{height:24px;min-width:24px;padding:0 3px}
.fmc-kbd{display:inline-block;min-width:20px;padding:1px 5px;border:1px solid var(--fmc-border);border-radius:4px;font-size:11px;text-align:center;color:var(--fmc-muted)}
.fmc-up{color:var(--fmc-up)}
.fmc-down{color:var(--fmc-down)}
@media (max-width:640px){.fmc-top-simple{padding:0 6px;gap:2px}.fmc-seg.fmc-narrow{display:inline-flex}.fmc-seg .fmc-btn{min-width:28px;padding:0 5px}.fmc-top-simple .fmc-pin{right:-6px;margin-right:-6px;padding:0 6px 0 0}.fmc-wide{display:none}.fmc-narrow{display:inline-flex}.fmc-left{display:none}.fmc-hide-sm{display:none}.fmc-show-sm{display:inline}.fmc-signal{position:static;width:auto;border-radius:0;border-width:1px 0 0;box-shadow:none;flex:none;padding:10px}}
`;

let injected = false;
export function injectCss(): void {
    if (injected || typeof document === 'undefined') return;
    injected = true;
    const el = document.createElement('style');
    el.setAttribute('data-finmates-charts', '');
    el.textContent = CSS;
    document.head.appendChild(el);
}
