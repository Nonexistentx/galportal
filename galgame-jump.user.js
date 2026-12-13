// ==UserScript==
// @name         Galgame Jump & Download
// @namespace    https://github.com/Nonexistentx/galgame-jump
// @version      7.6
// @description  VNDB / 2DFan / KunGal / TouchGal 按需智能直达详情页；TouchGal 官方资源静默后台解析（含完整语言/平台 Tag）、自动解析 pan.touchgal.net 网盘并支持直链拼接（一行一个）及 Rayburst 直推/防漏下载；2DFan/KunGal 标题悬停复制、列表快捷跳 KunGal；适配深色模式与 Dark Reader
// @author       Nonexistentx & Gemini
// @homepageURL  https://github.com/Nonexistentx/galgame-jump
// @supportURL   https://github.com/Nonexistentx/galgame-jump/issues
// @match        https://vndb.org/v*
// @match        https://2dfan.com/*
// @match        https://*.2dfan.com/*
// @match        https://2dfdf.de/*
// @match        https://2dfmax.top/*
// @match        https://fan2d.top/*
// @match        https://www.kungal.com/*
// @match        https://kungal.com/*
// @match        https://www.touchgal.pro/*
// @match        https://touchgal.pro/*
// @match        https://www.touchgal.ink/*
// @match        https://touchgal.ink/*
// @grant        GM_xmlhttpRequest
// @grant        GM_openInTab
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        GM_registerMenuCommand
// @connect      developer.touchgal.com
// @connect      www.touchgal.pro
// @connect      www.touchgal.ink
// @connect      api.nextmoe.dev
// @connect      api.vndb.org
// @connect      2dfan.com
// @connect      pan.touchgal.net
// @connect      pan.touchgal.pro
// @connect      ltn.gold-usergeneratedcontent.net
// @connect      127.0.0.1
// @connect      localhost
// @run-at       document-idle
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    // ==================== 1. 常量与配置 ====================
    const CLS_BAR = 'cs-bar';
    const CLS_BTN = 'cs-btn';
    const CLS_MINI = 'cs-mini';
    const CLS_ADDON = 'cs-addon';
    const CLS_DL_BAR = 'cs-dl-bar';
    const ID_STYLE = 'cs-style';
    const ID_TOAST = 'cs-toast';
    const ID_POP = 'cs-pop';
    const ATTR_THEME = 'data-cs-theme';

    const KEY_TOKEN = 'cs_touchgal_token';
    const KEY_SMART = 'cs_smart_jump_enabled';
    const KEY_CACHE = 'cs_smart_cache_v5';
    const KEY_RAY = 'gj_rayburst_cfg';
    const DEFAULT_RAY = { host: '127.0.0.1', port: 29110, secret: '', autoPush: false };
    const RPC_PREFIX = 'gj_rpc_';
    const CACHE_TTL = 7 * 86400000;
    const RES_CACHE_TTL = 86400000;
    const CACHE_MAX = 400;

    // 可在油猴菜单「设置 TouchGal API Token」填入个人 Token（用于 TouchGal 智能匹配与社区资源查询）
    const DEFAULT_TOKEN = '';
    const TG_ORIGIN = 'https://www.touchgal.pro';
    const TG_API = 'https://developer.touchgal.com/api/v1';
    const TG_PAN = 'https://pan.touchgal.net';
    const PENDING_JOB_KEY = 'gj_pending_job';
    const isTgMainHost = h => /(?:^|\.)touchgal\.(?:pro|ink|top|org|com|net)$/i.test(h || '') && !/^pan\./i.test(h || '');
    const isTgPanHost = h => /^pan\.touchgal\.[a-z]+$/i.test(h || '');
    const NEXTMOE_API = 'https://api.nextmoe.dev/v2/catalog/works';

    const TG_ID_RE = /^[a-zA-Z0-9]{8}$/;
    const KANA_RE = /[\u3040-\u30FF]/;
    const SUBJECT_RE = /^\/subjects\/\d+\/?$/;
    const IGNORE_TXT_RE = /^(详情|概览|查看更多|更多|全部|\d+)$/;
    const ARCHIVE_RE = /\.(?:zip|7z|rar|tar|gz|xz|z\d{2}|r\d{2}|part\d+\.rar|7z\.\d{3}|zip\.\d{3}|exe|iso|mdf|mds|bin)$/i;
    const VOL_SUFFIX_RE = /(?:[._-]part\d+\.(?:rar|7z|zip)|\.(?:7z|zip)\.\d{3}|\.(?:z|r)\d{2})$/i;
    const HITOMI_LTN = 'https://ltn.gold-usergeneratedcontent.net';
    const SMART_SITES = new Set(['touchgal', 'vndb', 'kungal', '2dfan', 'hitomi']);

    const HOST = location.hostname;
    const SITE = HOST.includes('vndb.org')
        ? 'vndb'
        : HOST.includes('kungal.com')
            ? 'kungal'
            : HOST.includes('touchgal.')
                ? 'touchgal'
                : '2dfan';

    // ==================== 2. TouchGal DOM 解析（主页面与后台 Worker 共用） ====================
    function readOfficialCardsFromDom(doc = document) {
        const panel = doc.querySelector('[role="tabpanel"] [role="tabpanel"]') || doc;
        const nodes = [...panel.querySelectorAll('span, h2, h3, p')];
        const offHd = nodes.find(n => /^TouchGal\s+官方\s*[(（]\s*推荐下载\s*[)）]$/i.test(n.textContent.trim()));
        const commHd = nodes.find(n => /^TouchGal\s+社区下载资源$/i.test(n.textContent.trim()));
        if (!offHd) {
            if (commHd || nodes.some(n => /^本游戏暂无\s*Galgame 资源$/.test(n.textContent.trim()))) {
                return { cards: [], done: true };
            }
            return null;
        }
        let group = offHd.parentElement;
        while (group && !group.querySelector('[id^="resource-"]')) group = group.parentElement;
        if (!group || (commHd && group.contains(commHd))) return null;

        const seen = new Set();
        const cards = [];
        for (const card of group.querySelectorAll('[id^="resource-"]')) {
            const m = /^resource-(\d{1,7})$/.exec(card.id);
            if (!m || seen.has(m[1])) continue;
            seen.add(m[1]);
            const name = (card.querySelector('h3')?.textContent || '').trim();
            const wrap = card.querySelector('.flex.flex-wrap.gap-2');
            const chipNodes = wrap
                ? [...wrap.children]
                : [...card.querySelectorAll('[data-slot="content"], [class*="chip"], [class*="badge"], span')];
            const rawTags = [...new Set(
                chipNodes.map(el => el.textContent.trim()).filter(t => t && t !== name && t.length <= 45)
            )];
            cards.push({ id: m[1], name, rawTags });
        }
        return { cards, done: true };
    }

    function parsePanShare(rawUrl, code = '') {
        let u;
        try {
            u = new URL(rawUrl, location.origin || TG_ORIGIN);
            if (isTgMainHost(u.hostname) && u.pathname === '/redirect' && u.searchParams.get('url')) {
                u = new URL(u.searchParams.get('url'));
            }
        } catch { return null; }
        if (!isTgPanHost(u.hostname)) return null;
        const m = /^\/s\/([a-zA-Z0-9]+)(?:\/([^/]+))?\/?$/.exec(u.pathname);
        if (!m) return null;
        let pwd = String(code || u.searchParams.get('password') || '').trim();
        if (!pwd && m[2]) { try { pwd = decodeURIComponent(m[2]); } catch { pwd = ''; } }
        return { id: m[1], origin: u.origin, dir: (u.searchParams.get('path') || '/').replace(/\/$/, ''), pwd, url: u.href };
    }

    function readDownloadSectionFromDom(doc = document) {
        const headings = [...doc.querySelectorAll('h2, h3, h4, [role="heading"], span, p')];
        const heading =
            headings.find(n => n.textContent.trim() === '下载链接') ||
            headings.find(n => /^下载链接(?:\s|\(|（|$)/.test(n.textContent.trim()));
        if (!heading) return null;

        let body = [
            heading.nextElementSibling,
            heading.parentElement?.nextElementSibling,
            heading.parentElement?.parentElement?.nextElementSibling,
            heading.parentElement?.parentElement,
            heading.parentElement
        ].find(n => n?.querySelector('a[href]'));
        if (!body) body = doc.querySelector('main') || doc.body;
        if (!body) return null;

        // 使用解析后的 a.href（兼容相对路径 /redirect?url=...）
        const anchors = [...body.querySelectorAll('a[href]')].filter(a => /^https?:/i.test(a.href || ''));
        if (!anchors.length) return null;

        const direct = [];
        const pans = [];
        const ext = [];

        for (const a of anchors) {
            let resolved;
            let isRedirect = false;
            try {
                const u = new URL(a.href, location.origin || TG_ORIGIN);
                if (isTgMainHost(u.hostname) && u.pathname === '/redirect' && u.searchParams.get('url')) {
                    isRedirect = true;
                    resolved = u.searchParams.get('url');
                } else {
                    resolved = u.href;
                }
            } catch { continue; }

            let card = a.parentElement;
            while (card && card !== body && card.parentElement && !anchors.some(o => o !== a && card.parentElement.contains(o))) {
                card = card.parentElement;
            }
            const chips = card
                ? [...card.querySelectorAll('[data-slot], button, [aria-label], [title], span')]
                    .flatMap(el => [el.textContent, el.getAttribute('aria-label'), el.getAttribute('title')])
                    .map(v => (v || '').trim()).filter(v => v && v.length < 400)
                : [];
            const label = chips.find(c => ['对象存储下载', 'TouchGal 资源盘', '自定义链接下载'].includes(c)) || '';
            const code = chips.map(c => /^提取码[\s:：]*([a-z0-9]{4,8})$/i.exec(c)).find(Boolean)?.[1]?.trim() || '';
            const rawPwd = chips.map(c => /^解压(?:码|密码)[\s:：]*([^\r\n]+)$/.exec(c)).find(Boolean)?.[1]?.trim() || '';
            const password = rawPwd && !/^(?:复制|点击复制|查看|复制到剪贴板)$/.test(rawPwd) ? rawPwd : '';

            const share = parsePanShare(resolved, code);
            if (share) {
                if (!pans.some(s => s.id === share.id && s.dir === share.dir)) pans.push({ ...share, password });
                continue;
            }
            try {
                const u = new URL(resolved);
                const isDirect = a.hasAttribute('download') || ARCHIVE_RE.test(u.pathname) || label === '对象存储下载';
                if (!isDirect && !isRedirect && !/^https?:\/\//i.test(a.textContent.trim())) continue;
                if (isDirect) {
                    if (!direct.some(d => d.url === u.href)) direct.push({ url: u.href, label: label || '对象存储直链', password });
                } else if (!isTgMainHost(u.hostname) && !ext.some(x => x.url === u.href)) {
                    ext.push({ url: u.href, label: label || u.hostname, code, password });
                }
            } catch { /* ignore */ }
        }
        if (!direct.length && !pans.length && !ext.length) return null;
        return { heading, direct, pans, ext };
    }

    // ==================== 3. TouchGal 静默后台解析 Worker（双通道防丢 hash） ====================
    if (SITE === 'touchgal') {
        let jobId = '';
        let act = '';
        if (location.hash.includes('gj_job=')) {
            const hp = new URLSearchParams(location.hash.slice(1));
            jobId = hp.get('gj_job') || '';
            act = hp.get('gj_act') || '';
        }
        if (!jobId) {
            try {
                const pending = GM_getValue(PENDING_JOB_KEY, null);
                const curPath = location.pathname.replace(/\/$/, '');
                if (pending && Date.now() - (pending.ts || 0) < 22000 && pending.pathname === curPath) {
                    jobId = pending.jobId || '';
                    act = pending.act || '';
                    if (typeof GM_deleteValue === 'function') GM_deleteValue(PENDING_JOB_KEY);
                }
            } catch { /* ignore */ }
        } else {
            try {
                const pending = GM_getValue(PENDING_JOB_KEY, null);
                if (pending?.jobId === jobId && typeof GM_deleteValue === 'function') GM_deleteValue(PENDING_JOB_KEY);
            } catch { /* ignore */ }
        }

        if (jobId && (act === 'official' || act === 'links')) {
            const rpcKey = RPC_PREFIX + jobId;
            let tries = 0;
            const finish = payload => {
                try { GM_setValue(rpcKey, { ...payload, ts: Date.now() }); } catch { /* ignore */ }
                setTimeout(() => { try { window.close(); } catch { /* ignore */ } }, 120);
            };
            const poll = () => {
                tries++;
                if (act === 'official') {
                    const res = readOfficialCardsFromDom(document);
                    if (res) { finish({ ok: true, cards: res.cards }); return; }
                } else {
                    const sec = readDownloadSectionFromDom(document);
                    if (sec) {
                        finish({ ok: true, direct: sec.direct, pans: sec.pans, ext: sec.ext });
                        return;
                    }
                }
                if (tries >= 60) { finish({ ok: false, reason: 'timeout' }); return; }
                setTimeout(poll, 250);
            };
            poll();
            return;
        }
    }

    // ==================== 4. 菜单、缓存与通用工具 ====================
    const getToken = () => (GM_getValue(KEY_TOKEN, DEFAULT_TOKEN) || '').trim();
    const isSmartOn = () => GM_getValue(KEY_SMART, true) !== false;
    const getRayCfg = () => ({ ...DEFAULT_RAY, ...(GM_getValue(KEY_RAY, null) || {}) });
    const tgSearchUrl = q => `${TG_ORIGIN}/search?keyword=${q}`;

    const memCache = (() => {
        try { return GM_getValue(KEY_CACHE, {}) || {}; } catch { return {}; }
    })();

    const processedLinks = new WeakSet();
    const btnPayloads = new WeakMap();

    if (typeof GM_registerMenuCommand === 'function') {
        GM_registerMenuCommand('设置 TouchGal API Token', () => {
            const val = prompt('请输入 TouchGal 开发者 API Token（留空清除）：', getToken());
            if (val !== null) {
                GM_setValue(KEY_TOKEN, val.trim());
                showToast(val.trim() ? 'TouchGal Token 已保存' : 'TouchGal Token 已清除');
            }
        });
        GM_registerMenuCommand(`切换智能直达（当前：${isSmartOn() ? '开启' : '关闭'}）`, () => {
            const next = !isSmartOn();
            GM_setValue(KEY_SMART, next);
            showToast(`智能直达已${next ? '开启' : '关闭'}`);
        });
        GM_registerMenuCommand('配置 Rayburst 直推接口（可选）', () => {
            const cur = getRayCfg();
            const portStr = prompt('Rayburst Extension API 端口（默认 29110，可在 Rayburst 连接设置查看）：', String(cur.port));
            if (portStr === null) return;
            const port = Math.max(1024, Math.min(65535, parseInt(portStr, 10) || 29110));
            const secret = prompt('Rayburst API Secret / 密钥（未设置则留空）：', cur.secret || '');
            if (secret === null) return;
            const autoPush = confirm('是否开启“直链自动直推 Rayburst”（确定 = 优先直推，取消 = 手动选择/复制）？');
            GM_setValue(KEY_RAY, { ...cur, port, secret: secret.trim(), autoPush });
            showToast(`Rayburst 配置已保存（127.0.0.1:${port}${autoPush ? ' · 自动直推' : ''}）`);
        });
        GM_registerMenuCommand('清空跳转与资源缓存', () => {
            for (const k of Object.keys(memCache)) delete memCache[k];
            GM_setValue(KEY_CACHE, {});
            showToast('缓存已清空');
        });
    }

    const makeSvg = (cls, d, sw) => {
        const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        s.setAttribute('class', cls);
        s.setAttribute('viewBox', '0 0 12 12');
        s.setAttribute('fill', 'none');
        s.setAttribute('aria-hidden', 'true');
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', d);
        p.setAttribute('stroke', 'currentColor');
        p.setAttribute('stroke-width', sw);
        p.setAttribute('stroke-linecap', 'round');
        p.setAttribute('stroke-linejoin', 'round');
        s.appendChild(p);
        return s;
    };
    const SVG_ARROW = makeSvg('cs-ico', 'M3.5 8.5L8.5 3.5M8.5 3.5H4.5M8.5 3.5V7.5', '1.4');
    const SVG_DL = makeSvg('cs-ico', 'M6 2.2V7.8M6 7.8L3.6 5.5M6 7.8L8.4 5.5M2.4 9.8H9.6', '1.35');

    const formatSize = bytes => {
        if (!bytes || bytes <= 0) return '';
        return bytes >= 1073741824
            ? `${(bytes / 1073741824).toFixed(2)} GB`
            : `${(bytes / 1048576).toFixed(1)} MB`;
    };

    // ==================== 5. 主题自适应（兼容深色模式 + Dark Reader） ====================
    function ensureStyles() {
        if (document.getElementById(ID_STYLE)) return;
        const style = document.createElement('style');
        style.id = ID_STYLE;
        style.textContent = `
            :root {
                --cs-bg: rgba(15, 23, 42, 0.04);
                --cs-bg-h: rgba(15, 23, 42, 0.085);
                --cs-bd: rgba(15, 23, 42, 0.13);
                --cs-bd-h: rgba(15, 23, 42, 0.25);
                --cs-fg: #334155;
                --cs-fg-h: #0f172a;
                --cs-pop-bg: #ffffff;
                --cs-pop-fg: #1e293b;
                --cs-pop-sub: #64748b;
                --cs-pop-bd: rgba(15, 23, 42, 0.13);
                --cs-pop-div: rgba(15, 23, 42, 0.08);
                --cs-pop-h: rgba(15, 23, 42, 0.055);
                --cs-pop-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
                --cs-tag-bg: rgba(15, 23, 42, 0.065);
                --cs-tag-fg: #475569;
                --cs-off-bg: rgba(245, 158, 11, 0.14);
                --cs-off-fg: #b45309;
                --cs-off-bd: rgba(245, 158, 11, 0.30);
                --cs-off-row: rgba(245, 158, 11, 0.07);
                --cs-off-row-h: rgba(245, 158, 11, 0.13);
                --cs-lang-bg: rgba(236, 72, 153, 0.10);
                --cs-lang-fg: #be185d;
                --cs-plat-bg: rgba(16, 185, 129, 0.11);
                --cs-plat-fg: #047857;
                --cs-comm-bg: rgba(59, 130, 246, 0.10);
                --cs-comm-fg: #1d4ed8;
                --cs-toast-bg: #1e293b;
                --cs-toast-fg: #f8fafc;
            }
            html[${ATTR_THEME}="dark"] {
                --cs-bg: rgba(255, 255, 255, 0.07);
                --cs-bg-h: rgba(255, 255, 255, 0.13);
                --cs-bd: rgba(255, 255, 255, 0.16);
                --cs-bd-h: rgba(255, 255, 255, 0.30);
                --cs-fg: #d0d7de;
                --cs-fg-h: #f8fafc;
                --cs-pop-bg: #1c2128;
                --cs-pop-fg: #e6edf3;
                --cs-pop-sub: #9198a1;
                --cs-pop-bd: rgba(255, 255, 255, 0.16);
                --cs-pop-div: rgba(255, 255, 255, 0.10);
                --cs-pop-h: rgba(255, 255, 255, 0.08);
                --cs-pop-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
                --cs-tag-bg: rgba(255, 255, 255, 0.10);
                --cs-tag-fg: #cbd5e1;
                --cs-off-bg: rgba(251, 191, 36, 0.18);
                --cs-off-fg: #fcd34d;
                --cs-off-bd: rgba(251, 191, 36, 0.36);
                --cs-off-row: rgba(251, 191, 36, 0.09);
                --cs-off-row-h: rgba(251, 191, 36, 0.16);
                --cs-lang-bg: rgba(244, 114, 182, 0.16);
                --cs-lang-fg: #f9a8d4;
                --cs-plat-bg: rgba(52, 211, 153, 0.16);
                --cs-plat-fg: #6ee7b7;
                --cs-comm-bg: rgba(96, 165, 250, 0.16);
                --cs-comm-fg: #93c5fd;
                --cs-toast-bg: #f1f5f9;
                --cs-toast-fg: #0f172a;
            }

            .${CLS_BAR} {
                display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
                margin: 8px 0 10px; padding: 0; line-height: 1;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            }
            .${CLS_DL_BAR} { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 8px 0; }
            .cs-split { display: inline-flex; align-items: center; }
            .cs-split .${CLS_BTN} { border-top-right-radius: 0; border-bottom-right-radius: 0; }

            .${CLS_BTN}, .${CLS_MINI}, .${CLS_ADDON} {
                box-sizing: border-box; display: inline-flex; align-items: center;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                font-weight: 500; line-height: 1; text-decoration: none; cursor: pointer; user-select: none;
                background: var(--cs-bg); border: 1px solid var(--cs-bd); color: var(--cs-fg);
                transition: background-color 0.14s, border-color 0.14s, color 0.14s, opacity 0.14s;
            }
            .${CLS_BTN} { gap: 5px; height: 25px; padding: 0 9px; border-radius: 6px; font-size: 12px; }
            .${CLS_MINI} { gap: 4px; height: 20px; padding: 0 6px; margin-left: 7px; border-radius: 4px; font-size: 11px; vertical-align: 1px; opacity: 0.82; }
            .${CLS_ADDON} { justify-content: center; height: 25px; padding: 0 7px; margin-left: -1px; border-radius: 0 6px 6px 0; font-size: 11px; }
            .${CLS_MINI}:hover { opacity: 1; }
            .${CLS_BTN}:visited, .${CLS_MINI}:visited { color: var(--cs-fg); }
            .${CLS_BTN}:hover, .${CLS_MINI}:hover, .${CLS_ADDON}:hover {
                background: var(--cs-hbg, var(--cs-bg-h)); border-color: var(--cs-hbd, var(--cs-bd-h));
                color: var(--cs-hfg, var(--cs-fg-h)); text-decoration: none; z-index: 1;
            }

            .cs-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; background: var(--cs-dot, #94a3b8); opacity: 0.8; }
            .${CLS_MINI} .cs-dot { width: 5px; height: 5px; }
            .cs-ico { width: 11px; height: 11px; flex-shrink: 0; opacity: 0.55; transition: opacity 0.14s, transform 0.14s; }
            .${CLS_MINI} .cs-ico { width: 9px; height: 9px; }
            .${CLS_BTN}:hover .cs-dot, .${CLS_MINI}:hover .cs-dot { opacity: 1; }
            .${CLS_BTN}:hover .cs-ico, .${CLS_MINI}:hover .cs-ico { opacity: 0.9; transform: translate(1px, -1px); }
            .${CLS_ADDON}:hover .cs-ico { opacity: 0.95; transform: translateY(1px); }

            .cs-loading { opacity: 0.55; pointer-events: none; }
            .cs-loading .cs-dot, .cs-loading .cs-ico { animation: cs-pulse 0.75s ease-in-out infinite; }
            @keyframes cs-pulse { 0%, 100% { opacity: 0.3; } 50% { opacity: 1; } }

            [data-cs-t="kungal"]   { --cs-dot: #3b82f6; --cs-hbg: rgba(59,130,246,0.12); --cs-hbd: rgba(59,130,246,0.36); }
            [data-cs-t="touchgal"] { --cs-dot: #f59e0b; --cs-hbg: rgba(245,158,11,0.12); --cs-hbd: rgba(245,158,11,0.38); }
            [data-cs-t="2dfan"]    { --cs-dot: #10b981; --cs-hbg: rgba(16,185,129,0.12); --cs-hbd: rgba(16,185,129,0.36); }
            [data-cs-t="vndb"]     { --cs-dot: #6366f1; --cs-hbg: rgba(99,102,241,0.12); --cs-hbd: rgba(99,102,241,0.36); }
            [data-cs-t="hitomi"]   { --cs-dot: #ec4899; --cs-hbg: rgba(236,72,153,0.12); --cs-hbd: rgba(236,72,153,0.36); }

            .cs-copyable { cursor: pointer; transition: opacity 0.14s; }
            .cs-copyable:hover { opacity: 0.86; }

            #${ID_POP} {
                position: fixed; z-index: 2147483646; min-width: 280px; max-width: 440px; max-height: 420px;
                overflow-y: auto; padding: 6px; border-radius: 8px; font-size: 12px; line-height: 1.4;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
                background: var(--cs-pop-bg); color: var(--cs-pop-fg);
                border: 1px solid var(--cs-pop-bd); box-shadow: var(--cs-pop-shadow);
            }
            .cs-pop-hd {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                padding: 3px 6px 6px; margin-bottom: 4px; font-size: 11px;
                color: var(--cs-pop-sub); border-bottom: 1px solid var(--cs-pop-div);
            }
            .cs-pop-row {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                padding: 6px 8px; border-radius: 6px; text-decoration: none;
                color: var(--cs-pop-fg); cursor: pointer; transition: background-color 0.12s;
            }
            .cs-pop-row:visited { color: var(--cs-pop-fg); }
            .cs-pop-row:hover { background: var(--cs-pop-h); text-decoration: none; }
            .cs-pop-row.is-off { background: var(--cs-off-row); }
            .cs-pop-row.is-off:hover { background: var(--cs-off-row-h); }
            .cs-pop-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
            .cs-pop-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--cs-pop-fg); }
            .cs-pop-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }

            .cs-tag {
                display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 4px;
                font-size: 10px; font-weight: 500; line-height: 1.4; flex-shrink: 0;
                background: var(--cs-tag-bg); color: var(--cs-tag-fg);
            }
            .cs-tag.t-off { background: var(--cs-off-bg); color: var(--cs-off-fg); border: 1px solid var(--cs-off-bd); }
            .cs-tag.t-lang { background: var(--cs-lang-bg); color: var(--cs-lang-fg); }
            .cs-tag.t-plat { background: var(--cs-plat-bg); color: var(--cs-plat-fg); }
            .cs-tag.t-comm { background: var(--cs-comm-bg); color: var(--cs-comm-fg); }

            .cs-pop-ext {
                flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center;
                width: 22px; height: 22px; border-radius: 4px; color: var(--cs-pop-sub);
                text-decoration: none; opacity: 0.7; transition: background-color 0.12s, opacity 0.12s;
            }
            .cs-pop-ext:hover { opacity: 1; background: var(--cs-pop-h); color: var(--cs-pop-fg); }
            .cs-pop-ft { margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--cs-pop-div); }
            .cs-pop-sub { color: var(--cs-pop-sub); font-size: 11px; }

            #${ID_TOAST} {
                position: fixed; z-index: 2147483647; pointer-events: none; padding: 5px 11px; border-radius: 6px;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
                font-size: 12px; font-weight: 500; line-height: 1.4;
                background: var(--cs-toast-bg); color: var(--cs-toast-fg);
                opacity: 0; transform: translate(-50%, -6px); transition: opacity 0.15s, transform 0.15s;
            }
            #${ID_TOAST}.is-on { opacity: 1; transform: translate(-50%, -12px); }
        `;
        document.head.appendChild(style);
    }

    function parseRgbLuma(colorStr) {
        const m = colorStr && colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        if (!m) return null;
        if (m[4] !== undefined && parseFloat(m[4]) < 0.15) return null;
        return (0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3]) / 255;
    }

    function detectDarkTheme() {
        const root = document.documentElement;
        const body = document.body;
        if (
            root.getAttribute('data-darkreader-scheme') === 'dark' ||
            (root.hasAttribute('data-darkreader-mode') && root.getAttribute('data-darkreader-scheme') !== 'light') ||
            document.querySelector('meta[name="darkreader"]')
        ) return true;

        const attrs = [
            root.getAttribute('data-theme'),
            root.getAttribute('data-bs-theme'),
            root.getAttribute('data-color-mode'),
            body?.getAttribute('data-theme')
        ].join(' ').toLowerCase();
        if (attrs.includes('dark') || root.classList.contains('dark') || body?.classList.contains('dark')) return true;

        for (const el of [document.querySelector('main'), body, root]) {
            if (!el) continue;
            const luma = parseRgbLuma(getComputedStyle(el).backgroundColor);
            if (luma !== null) return luma < 0.5;
        }
        if (body) {
            const textLuma = parseRgbLuma(getComputedStyle(body).color);
            if (textLuma !== null) return textLuma > 0.6;
        }
        return false;
    }

    function syncTheme() {
        const next = detectDarkTheme() ? 'dark' : 'light';
        if (document.documentElement.getAttribute(ATTR_THEME) !== next) {
            document.documentElement.setAttribute(ATTR_THEME, next);
        }
    }

    // ==================== 6. 文本处理、缓存与网络 ====================
    const cleanText = t => (t || '')
        .normalize('NFKC')
        .replace(/[【】《》\(\)\[\]「」『』“”"~～:：\-_]/g, ' ')
        .replace(/([\u4E00-\u9FFF\u3040-\u30FF])([a-zA-Z0-9])/g, '$1 $2')
        .replace(/([a-zA-Z0-9])([\u4E00-\u9FFF\u3040-\u30FF])/g, '$1 $2')
        .replace(/\s+/g, ' ')
        .trim();

    const normKey = t => String(t || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

    function similarity(aRaw, bRaw) {
        const a = normKey(aRaw);
        const b = normKey(bRaw);
        if (!a || !b) return 0;
        if (a === b) return 1;
        const setA = new Set();
        const setB = new Set();
        for (let i = 0; i < a.length - 1; i++) setA.add(a.slice(i, i + 2));
        for (let i = 0; i < b.length - 1; i++) setB.add(b.slice(i, i + 2));
        if (!setA.size) setA.add(a);
        if (!setB.size) setB.add(b);
        let inter = 0;
        setA.forEach(x => { if (setB.has(x)) inter++; });
        const dice = (2 * inter) / (setA.size + setB.size);
        const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
        return (b.startsWith(a) || a.startsWith(b)) && ratio >= 0.78 ? Math.max(dice, 0.86 * ratio + 0.08) : dice;
    }

    const bestSim = (qs, names) => {
        let best = 0;
        for (const q of qs) {
            for (const n of names) {
                const s = similarity(q, n);
                if (s > best) best = s;
                if (best === 1) return 1;
            }
        }
        return best;
    };

    function cacheGet(ns, key, ttl = CACHE_TTL) {
        const entry = memCache[`${ns}:${normKey(key)}`];
        return entry && Date.now() - entry.ts <= ttl ? entry.data : null;
    }

    function cacheSet(ns, key, data) {
        memCache[`${ns}:${normKey(key)}`] = { ts: Date.now(), data };
        const keys = Object.keys(memCache);
        if (keys.length > CACHE_MAX) {
            keys.sort((a, b) => (memCache[a].ts || 0) - (memCache[b].ts || 0))
                .slice(0, keys.length - CACHE_MAX)
                .forEach(k => delete memCache[k]);
        }
        try { GM_setValue(KEY_CACHE, memCache); } catch { /* ignore */ }
    }

    const gmReq = ({ url, method = 'GET', headers = {}, data = null, responseType = undefined, timeout = 12000 }) =>
        new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method, url, headers, data, responseType, timeout,
                onload: r => (r.status >= 200 && r.status < 300 ? resolve(r) : reject(new Error(`HTTP ${r.status}`))),
                onerror: () => reject(new Error('Network error')),
                ontimeout: () => reject(new Error('Timeout'))
            });
        });

    const openTab = (url, active = true) =>
        typeof GM_openInTab === 'function'
            ? GM_openInTab(url, { active, insert: true })
            : window.open(url, '_blank', 'noopener,noreferrer');

    // 拉起静默后台 TouchGal 标签页读取渲染后 DOM，读完即自动关闭，不抢夺当前焦点
    function runTouchGalBgTask(targetUrl, act, timeoutMs = 15000) {
        if (typeof GM_openInTab !== 'function') return Promise.resolve({ ok: false, reason: 'no_gm_tab' });
        return new Promise(resolve => {
            const jobId = 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            const rpcKey = RPC_PREFIX + jobId;
            const sep = targetUrl.includes('#') ? '&' : '#';
            const workerUrl = `${targetUrl}${sep}gj_job=${jobId}&gj_act=${act}`;

            let settled = false;
            let tabHandle = null;
            let listenerId = null;
            let pollTimer = 0;
            let failTimer = 0;

            const done = res => {
                if (settled) return;
                settled = true;
                clearInterval(pollTimer);
                clearTimeout(failTimer);
                if (listenerId !== null && typeof GM_removeValueChangeListener === 'function') {
                    try { GM_removeValueChangeListener(listenerId); } catch { /* ignore */ }
                }
                if (typeof GM_deleteValue === 'function') {
                    try { GM_deleteValue(rpcKey); } catch { /* ignore */ }
                }
                try { tabHandle?.close?.(); } catch { /* ignore */ }
                resolve(res);
            };

            if (typeof GM_addValueChangeListener === 'function') {
                try {
                    listenerId = GM_addValueChangeListener(rpcKey, (_k, _old, val) => {
                        if (val && typeof val === 'object') done(val);
                    });
                } catch { /* fallback to polling */ }
            }

            // 兼容不支持 GM_addValueChangeListener 的管理器
            pollTimer = setInterval(() => {
                const val = GM_getValue(rpcKey, null);
                if (val && typeof val === 'object') done(val);
            }, 350);

            failTimer = setTimeout(() => done({ ok: false, reason: 'timeout' }), timeoutMs);

            try {
                const pathname = new URL(targetUrl).pathname.replace(/\/$/, '');
                GM_setValue(PENDING_JOB_KEY, { jobId, act, pathname, ts: Date.now() });
                tabHandle = GM_openInTab(workerUrl, { active: false, insert: true, setParent: true });
            } catch {
                done({ ok: false, reason: 'open_failed' });
            }
        });
    }

    // ==================== 7. 语言/平台 Tag 提取（官方资源完整保留） ====================
    const LANG_TAG_RE = /^(?:简中|繁中|简体中文|繁体中文|中文|官中|汉化|精翻|机翻|AI翻译|日文|日语|生肉|英文|英语|多语言|双语|Japanese|English|Chinese)$/i;
    const PLAT_TAG_RE = /^(?:Windows|Win|PC|电脑版|安卓|Android|手机版|iOS|苹果|Mac|macOS|Linux|KRKR|Kirikiri|KR|TY|Tyranor|模拟器|Ons|Switch|PSV|Steam|硬盘版|直装)$/i;

    function classifyTag(label) {
        if (LANG_TAG_RE.test(label) || /中文|汉化|简中|繁中|日文|日语|生肉|机翻|英文/.test(label)) return 'lang';
        if (PLAT_TAG_RE.test(label) || /Windows|PC|安卓|Android|iOS|Mac|Linux|KRKR|TY|电脑|手机|直装/i.test(label)) return 'plat';
        return 'meta';
    }

    function extractResourceTags(text = '', rawTags = [], keepAllRaw = false) {
        const list = [];
        const seen = new Set();
        const add = (label, kind) => {
            const clean = String(label || '').trim();
            const k = clean.toLowerCase();
            if (!clean || clean.length > 26 || seen.has(k)) return;
            seen.add(k);
            list.push({ label: clean, kind: kind || classifyTag(clean) });
        };

        for (const rt of rawTags) {
            if (!keepAllRaw && /^(?:game|游戏本体)$/i.test(rt)) continue;
            add(rt, classifyTag(rt));
        }

        const combined = [text, ...rawTags].join(' ');
        const hasLang = list.some(t => t.kind === 'lang');
        const hasPlat = list.some(t => t.kind === 'plat');

        if (!hasLang) {
            if (/简体中文|简中/.test(combined)) add('简中', 'lang');
            else if (/繁体中文|繁中/.test(combined)) add('繁中', 'lang');
            else if (/官中|汉化|中文|精翻/.test(combined)) add('中文', 'lang');
            if (/机翻|AI翻译|AI汉化|GPT翻译/i.test(combined)) add('机翻', 'lang');
            if (/日文|日语|生肉|Japanese|\bJP\b/i.test(combined)) add('日文', 'lang');
            if (/英文|英语|English|\bEN\b/i.test(combined)) add('英文', 'lang');
        }
        if (!hasPlat) {
            if (/Windows|\bWin\b|\bPC\b|电脑版|硬盘版/i.test(combined)) add('Windows', 'plat');
            if (/安卓|Android|直装|手机版/i.test(combined)) add('安卓', 'plat');
            if (/\biOS\b|苹果/i.test(combined)) add('iOS', 'plat');
            if (/macOS|\bMac\b/i.test(combined)) add('Mac', 'plat');
            if (/KRKR|Kirikiri|【KR/i.test(combined)) add('KRKR', 'plat');
            if (/Tyranor|\bTY模拟器|\bTY\b/i.test(combined)) add('TY', 'plat');
        }

        const order = { lang: 0, plat: 1, meta: 2 };
        return list.sort((a, b) => order[a.kind] - order[b.kind]);
    }

    // ==================== 8. 各站智能解析器（按需点击触发） ====================
    async function resolveKunGal(q, aliases = []) {
        const fetchKun = async kw => {
            const res = await gmReq({
                url: `${NEXTMOE_API}?q=${encodeURIComponent(kw)}&limit=12&include=titles&nsfw=true`,
                headers: { Accept: 'application/json' }
            });
            return (JSON.parse(res.responseText)?.items || []).filter(w => w?.id && ['galgame', 'doujin_game'].includes(w.medium));
        };
        let items = await fetchKun(q);
        if (!items.length) {
            for (const a of aliases) {
                const c = cleanText(a);
                if (c && c !== q) {
                    items = await fetchKun(c);
                    if (items.length) break;
                }
            }
        }
        const pool = [q, ...aliases].filter(Boolean);
        return items
            .map(w => {
                const loc = w.localized || {};
                const names = [w.display_name, loc.ja?.value, loc['ja-JP']?.value, loc['zh-Hans']?.value, loc['zh-Hant']?.value, loc.en?.value, w.latin].filter(Boolean);
                const title = loc['zh-Hans']?.value || w.display_name || String(w.id);
                return {
                    id: String(w.id), title,
                    subtitle: loc.ja?.value && loc.ja.value !== title ? loc.ja.value : '',
                    url: `https://www.kungal.com/galgame/${w.id}`,
                    score: bestSim(pool, names),
                    uniqueHit: items.length === 1
                };
            })
            .sort((a, b) => b.score - a.score)
            .slice(0, 8);
    }

    async function resolveTouchGal(q, extraAliases = []) {
        const token = getToken();
        if (!token) return [];
        const fetchQ = async kw => {
            const res = await gmReq({
                url: `${TG_API}/games/search?keyword=${encodeURIComponent(kw)}&allowNsfw=true`,
                headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
            });
            return JSON.parse(res.responseText)?.data?.items || [];
        };

        let items = await fetchQ(q);
        if (!items.length && q.includes(' ')) {
            const first = q.split(' ')[0];
            if (first.length >= 3) items = await fetchQ(first);
        }
        if (!items.length) {
            for (const a of extraAliases) {
                const c = cleanText(a);
                if (c && c !== q) {
                    items = await fetchQ(c);
                    if (items.length) break;
                }
            }
        }
        const pool = [q, ...extraAliases].filter(Boolean);
        return items
            .filter(i => i && TG_ID_RE.test(i.uniqueId) && i.name)
            .map(i => ({
                id: i.uniqueId, title: i.name,
                url: `${TG_ORIGIN}/${i.uniqueId}`,
                score: bestSim(pool, [i.name]),
                uniqueHit: items.length === 1
            }))
            .sort((a, b) => b.score - a.score);
    }

    async function resolveVNDB(q, aliases = []) {
        const fetchV = async kw => {
            const res = await gmReq({
                url: 'https://api.vndb.org/kana/vn',
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                data: JSON.stringify({
                    filters: ['search', '=', kw],
                    fields: 'id,title,alttitle,titles{title,latin},aliases',
                    sort: 'searchrank', results: 8
                })
            });
            return (JSON.parse(res.responseText)?.results || []).filter(i => i?.id);
        };
        let items = await fetchV(q);
        if (!items.length) {
            for (const a of aliases) {
                const c = cleanText(a);
                if (c && c !== q) {
                    items = await fetchV(c);
                    if (items.length) break;
                }
            }
        }
        const pool = [q, ...aliases].filter(Boolean);
        return items
            .map(i => {
                const names = [i.title, i.alttitle, ...(i.titles || []).flatMap(t => [t?.title, t?.latin]), ...(i.aliases || [])].filter(Boolean);
                return {
                    id: i.id,
                    title: i.alttitle || i.title || i.id,
                    url: `https://vndb.org/${i.id}`,
                    score: bestSim(pool, names),
                    uniqueHit: items.length === 1
                };
            })
            .sort((a, b) => b.score - a.score);
    }

    async function resolve2DFan(q, aliases = []) {
        const pool = [q, ...aliases].filter(Boolean);
        const search2d = async kw => {
            const res = await gmReq({ url: `https://2dfan.com/subjects/search?keyword=${encodeURIComponent(kw)}` });
            const doc = new DOMParser().parseFromString(res.responseText, 'text/html');
            const seen = new Set();
            const list = [];
            doc.querySelectorAll('a[href*="/subjects/"]').forEach(a => {
                if (a.querySelector('img, svg, picture')) return;
                let path = '';
                try { path = new URL(a.getAttribute('href'), 'https://2dfan.com').pathname; } catch { return; }
                const m = path.match(/^\/subjects\/(\d+)\/?$/);
                if (!m || seen.has(m[1])) return;
                const title = a.textContent.replace(/\s+/g, ' ').trim();
                if (title.length < 2 || IGNORE_TXT_RE.test(title) || title === '介绍') return;
                seen.add(m[1]);
                list.push({ id: m[1], title, url: `https://2dfan.com/subjects/${m[1]}`, score: bestSim(pool, [title]) });
            });
            return list;
        };

        let out = await search2d(q);
        if (!out.length || (out[0].score < 0.55 && aliases.length)) {
            for (const a of aliases) {
                const c = cleanText(a);
                if (!c || c === q) continue;
                const alt = await search2d(c);
                if (alt.length) {
                    const merged = new Map(out.map(x => [x.id, x]));
                    for (const x of alt) {
                        const prev = merged.get(x.id);
                        if (!prev || x.score > prev.score) merged.set(x.id, x);
                    }
                    out = [...merged.values()];
                    if (out.some(x => x.score >= 0.8)) break;
                }
            }
        }
        out.sort((a, b) => b.score - a.score);
        if (out.length === 1) out[0].uniqueHit = true;
        return out.slice(0, 8);
    }


    // Hitomi B+ 树索引检索与自动跳转（支持日文标题）
    let hitomiVerCache = { ver: '', ts: 0 };

    async function getHitomiVersion() {
        if (hitomiVerCache.ver && Date.now() - hitomiVerCache.ts < 600000) return hitomiVerCache.ver;
        const r = await gmReq({ url: `${HITOMI_LTN}/galleriesindex/version`, timeout: 8000 });
        const ver = (r.responseText || '').trim();
        if (!ver) throw new Error('Hitomi version empty');
        hitomiVerCache = { ver, ts: Date.now() };
        return ver;
    }

    async function hitomiHashTerm(term) {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(term.toLowerCase()));
        return new Uint8Array(buf, 0, 4);
    }

    function cmpBytes(a, b) {
        const len = Math.min(a.byteLength, b.byteLength);
        for (let i = 0; i < len; i++) {
            if (a[i] < b[i]) return -1;
            if (a[i] > b[i]) return 1;
        }
        return 0;
    }

    async function hitomiGetNode(addr, ver) {
        const r = await gmReq({
            url: `${HITOMI_LTN}/galleriesindex/galleries.${ver}.index`,
            headers: { Range: `bytes=${addr}-${addr + 463n}` },
            responseType: 'arraybuffer',
            timeout: 8000
        });
        const buf = r.response;
        if (!buf || !buf.byteLength) return null;
        const view = new DataView(buf);
        const keys = [];
        const datas = [];
        const subnodes = [];
        const keyCount = view.getInt32(0);
        let off = 4;
        for (let i = 0; i < keyCount; i++) {
            const ks = view.getInt32(off);
            off += 4;
            if (ks < 1 || ks > 31) return null;
            keys.push(new Uint8Array(buf, off, ks));
            off += ks;
        }
        const dataCount = view.getInt32(off);
        off += 4;
        for (let i = 0; i < dataCount; i++) {
            datas.push([view.getBigUint64(off), view.getInt32(off + 8)]);
            off += 12;
        }
        for (let i = 0; i < 17; i++) {
            subnodes.push(view.getBigUint64(off));
            off += 8;
        }
        return { keys, datas, subnodes };
    }

    async function hitomiSearchKey(key, node, ver, depth = 0) {
        if (!node || !node.keys.length || depth > 8) return null;
        let cmp = -1;
        let idx = 0;
        for (; idx < node.keys.length; idx++) {
            cmp = cmpBytes(key, node.keys[idx]);
            if (cmp !== 1) break;
        }
        if (cmp === 0) return node.datas[idx] || null;
        const subAddr = node.subnodes[idx];
        if (!subAddr || node.subnodes.every(a => !a)) return null;
        const sub = await hitomiGetNode(subAddr, ver);
        return hitomiSearchKey(key, sub, ver, depth + 1);
    }

    async function hitomiSearchIds(queryStr, ver, root) {
        const terms = cleanText(queryStr).toLowerCase().split(/\s+/).filter(Boolean);
        if (!terms.length) return [];
        const sets = [];
        for (const term of terms.slice(0, 4)) {
            const key = await hitomiHashTerm(term);
            const data = await hitomiSearchKey(key, root, ver);
            if (!data) return [];
            const [offset, size] = data;
            if (size <= 4) return [];
            const r = await gmReq({
                url: `${HITOMI_LTN}/galleriesindex/galleries.${ver}.data`,
                headers: { Range: `bytes=${offset + 4n}-${offset + BigInt(size) - 1n}` },
                responseType: 'arraybuffer',
                timeout: 8000
            });
            const view = new DataView(r.response);
            const ids = new Set();
            for (let i = 0; i + 4 <= view.byteLength; i += 4) ids.add(view.getInt32(i));
            sets.push(ids);
        }
        if (!sets.length) return [];
        let acc = [...sets[0]];
        for (let i = 1; i < sets.length; i++) acc = acc.filter(id => sets[i].has(id));
        return acc;
    }

    async function resolveHitomi(q, aliases = []) {
        const ver = await getHitomiVersion();
        const root = await hitomiGetNode(0n, ver);
        if (!root) return [];

        const candidatesQ = [q, ...aliases.filter(a => a && a !== q)];
        let ids = [];
        for (const cand of candidatesQ) {
            ids = await hitomiSearchIds(cand, ver, root);
            if (ids.length) break;
            const words = cleanText(cand).split(/\s+/).filter(w => w.length >= 2);
            if (words.length > 1) {
                ids = await hitomiSearchIds(words[0], ver, root);
                if (ids.length) break;
            }
        }
        if (!ids.length) return [];

        const pool = [q, ...aliases].filter(Boolean);
        const infos = await Promise.allSettled(
            ids.slice(0, 8).map(id => gmReq({ url: `${HITOMI_LTN}/galleries/${id}.js`, timeout: 8000 }))
        );
        const out = [];
        for (const res of infos) {
            if (res.status !== 'fulfilled') continue;
            const raw = (res.value.responseText || '').replace(/^var\s+galleryinfo\s*=\s*/, '').trim();
            try {
                const g = JSON.parse(raw);
                if (!g?.id) continue;
                const names = [g.japanese_title, g.title].filter(Boolean);
                const baseScore = bestSim(pool, names);
                const bonus = g.type === 'gamecg' ? 0.03 : 0;
                const lang = g.language_localname || g.language || '';
                out.push({
                    id: String(g.id),
                    title: g.japanese_title || g.title || String(g.id),
                    subtitle: [g.type, lang].filter(Boolean).join(' · '),
                    url: `https://hitomi.la${g.galleryurl || `/galleries/${g.id}.html`}`,
                    score: Math.min(1, baseScore + bonus),
                    uniqueHit: ids.length === 1 && baseScore >= 0.4
                });
            } catch { /* ignore */ }
        }
        return out.sort((a, b) => b.score - a.score);
    }

    async function resolveCandidates(target, q, aliases = []) {
        const cached = cacheGet(target, q);
        if (cached) return cached;
        let list;
        try {
            if (target === 'touchgal') list = await resolveTouchGal(q, aliases);
            else if (target === 'kungal') list = await resolveKunGal(q, aliases);
            else if (target === 'vndb') list = await resolveVNDB(q, aliases);
            else if (target === '2dfan') list = await resolve2DFan(q, aliases);
            else if (target === 'hitomi') list = await resolveHitomi(q, aliases);
            else return [];
        } catch {
            return null;
        }
        cacheSet(target, q, list);
        return list;
    }

    function pickConfident(list) {
        if (!list?.length) return null;
        const [top, sec] = list;
        if (list.length === 1 && (top.uniqueHit || top.score >= 0.55)) return top;
        if (top.score >= 0.96 && (!sec || sec.score < 0.96)) return top;
        if (top.score >= 0.82 && (!sec || top.score - sec.score >= 0.12)) return top;
        return null;
    }

    // ==================== 9. TouchGal 官方资源与 pan.touchgal.net 全链路直下 ====================
    async function fetchOfficialCards(uniqueId) {
        const cached = cacheGet('tg_off', uniqueId, RES_CACHE_TTL);
        if (cached) return cached;

        // 后台静默渲染 TouchGal 资源页并抓取官方卡片与真实 Tag
        const bg = await runTouchGalBgTask(`${TG_ORIGIN}/${uniqueId}?tab=resources`, 'official', 15000);
        if (!bg?.ok || !Array.isArray(bg.cards)) return [];

        const cards = bg.cards.map(c => ({
            id: c.id,
            isOfficial: true,
            name: c.name || c.rawTags.join(' · ') || 'TouchGal 官方资源',
            tags: extractResourceTags(c.name, c.rawTags, true),
            url: `${TG_ORIGIN}/${uniqueId}/resource/${c.id}`
        }));
        if (cards.length) cacheSet('tg_off', uniqueId, cards);
        return cards;
    }

    async function fetchCommunityResources(uniqueId) {
        const token = getToken();
        if (!token) return [];
        const r = await gmReq({
            url: `${TG_API}/games/${uniqueId}/resources?allowNsfw=true`,
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
        });
        return (JSON.parse(r.responseText)?.data?.items || []).map(item => {
            let rid = '';
            let url = `${TG_ORIGIN}/${uniqueId}?tab=resources`;
            try {
                const parsed = new URL(item.deepLink).searchParams.get('resourceId');
                if (/^\d+$/.test(parsed || '')) { rid = parsed; url = `${TG_ORIGIN}/${uniqueId}/resource/${rid}`; }
            } catch { /* ignore */ }
            const sizes = Array.isArray(item.sizes) ? item.sizes.filter(Boolean) : [];
            const name = String(item.name || '社区资源').trim();
            return { id: rid, isOfficial: false, name, tags: extractResourceTags(name, sizes, false), url };
        });
    }

    async function fetchTouchGalBundle(uniqueId) {
        const [offRes, commRes] = await Promise.allSettled([
            fetchOfficialCards(uniqueId),
            fetchCommunityResources(uniqueId)
        ]);
        const official = offRes.status === 'fulfilled' ? offRes.value : [];
        const offIds = new Set(official.map(x => x.id));
        const community = (commRes.status === 'fulfilled' ? commRes.value : []).filter(x => !x.id || !offIds.has(x.id));
        return { official, community };
    }

    async function fetchResourceLinks(resource) {
        const cacheKey = resource.id || resource.url;
        const cached = cacheGet('tg_links', cacheKey, RES_CACHE_TTL);
        if (cached) return cached;

        const bg = await runTouchGalBgTask(resource.url, 'links', 15000);
        if (!bg?.ok) return null;

        const data = { direct: bg.direct || [], pans: bg.pans || [], ext: bg.ext || [] };
        if (data.direct.length || data.pans.length || data.ext.length) {
            cacheSet('tg_links', cacheKey, data);
        }
        return data;
    }

    async function fetchPanFiles(share) {
        const panOrigin = share.origin || TG_PAN;
        const base = `${panOrigin}/api/v3/share`;
        const infoUrl = new URL(`${base}/info/${share.id}`);
        if (share.pwd) infoUrl.searchParams.set('password', share.pwd);
        const info = JSON.parse((await gmReq({ url: infoUrl.href, headers: { Accept: 'application/json' } })).responseText);
        if (info?.code !== 0 || !info.data || info.data.locked) {
            throw new Error(info?.data?.locked ? '网盘需提取码' : '网盘读取失败');
        }
        if (!info.data.is_dir) {
            return info.data.source?.name ? [{ name: info.data.source.name, size: info.data.source.size || 0, path: '' }] : [];
        }

        const listDir = async dirPath => {
            const enc = dirPath ? dirPath.split('/').map(encodeURIComponent).join('/') : '/';
            const url = `${base}/list/${share.id}${enc.startsWith('/') ? enc : '/' + enc}`;
            const res = JSON.parse((await gmReq({ url, headers: { Accept: 'application/json' } })).responseText);
            return res?.data?.objects || [];
        };

        const objs = await listDir(share.dir);
        let files = objs.filter(o => o?.type === 'file' && o.name).map(o => ({
            name: o.name, size: o.size || 0, path: `${share.dir}/${o.name}`
        }));

        // 若根目录只有子目录没有文件，自动下钻一层
        if (!files.length) {
            const subDirs = objs.filter(o => o?.type === 'dir' && o.name).slice(0, 4);
            for (const d of subDirs) {
                const subPath = `${share.dir}/${d.name}`;
                const subObjs = await listDir(subPath);
                for (const o of subObjs) {
                    if (o?.type === 'file' && o.name) {
                        files.push({ name: `${d.name}/${o.name}`, size: o.size || 0, path: `${subPath}/${o.name}` });
                    }
                }
            }
        }
        return files;
    }

    const sleep = ms => new Promise(r => setTimeout(r, ms));

    async function fetchPanDlUrl(share, file) {
        const panOrigin = share.origin || TG_PAN;
        const u = new URL(`${panOrigin}/api/v3/share/download/${share.id}`);
        if (file.path) u.searchParams.set('path', file.path);
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const json = JSON.parse((await gmReq({ url: u.href, method: 'PUT', headers: { Accept: 'application/json' } })).responseText);
                if (json?.code !== 0 || typeof json.data !== 'string') throw new Error('获取直链失败');
                return new URL(json.data, panOrigin).href;
            } catch (e) {
                if (attempt === 0) await sleep(450);
                else throw e;
            }
        }
    }

    // 判断多个文件是否属于同一压缩包的连续分卷（例如 part1 + part2 或 .7z.001 + .7z.002）
    function isSingleSplitArchive(files) {
        if (files.length <= 1) return true;
        const bases = new Set(files.map(f => f.name.replace(VOL_SUFFIX_RE, '')));
        return bases.size === 1 && files.every(f => VOL_SUFFIX_RE.test(f.name));
    }

    async function pingRayburst(cfg = getRayCfg()) {
        try {
            await gmReq({ url: `http://${cfg.host}:${cfg.port}/ping`, timeout: 600 });
            return true;
        } catch {
            return false;
        }
    }

    async function pushToRayburst(items, anchorEl, pwd = '') {
        const cfg = getRayCfg();
        const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
        if (cfg.secret) headers.Authorization = `Bearer ${cfg.secret}`;

        let ok = 0;
        for (const item of items) {
            const body = { url: item.url, ack: 'early' };
            if (item.filename) body.filename = item.filename;
            try {
                const r = await gmReq({
                    url: `http://${cfg.host}:${cfg.port}/add`,
                    method: 'POST',
                    headers,
                    data: JSON.stringify(body),
                    timeout: 5000
                });
                const res = JSON.parse(r.responseText || '{}');
                if (res.action === 'cancelled') continue;
                if (res.action === 'fallback') throw new Error(res.reason || 'Rayburst 拒绝接收');
                ok++;
            } catch (e) {
                if (/HTTP 401|HTTP 403/.test(e.message)) {
                    throw new Error('Rayburst 密钥错误，请在油猴菜单设置 API Secret');
                }
                if (ok === 0) throw new Error(`无法连接 Rayburst（${cfg.host}:${cfg.port}）`);
            }
        }
        if (pwd) await copyText(pwd);
        const r = anchorEl?.getBoundingClientRect();
        showToast(
            `已推送 ${ok}/${items.length} 个任务到 Rayburst${pwd ? `（解压码 ${pwd} 已复制）` : ''}`,
            r ? r.left + r.width / 2 : undefined,
            r?.top
        );
        return ok;
    }

    function triggerDownloads(urls, anchorEl, hint = '', gapMs = 1800) {
        if (!urls.length) return;
        const r = anchorEl?.getBoundingClientRect();
        showToast(
            urls.length > 1
                ? `已启动 ${urls.length} 个文件逐个下载（间隔 ${(gapMs / 1000).toFixed(1)}s${hint ? ` · ${hint}` : ''}）`
                : `已启动浏览器下载${hint ? `（${hint}）` : ''}`,
            r ? r.left + r.width / 2 : undefined,
            r?.top
        );
        urls.forEach((url, i) => setTimeout(() => {
            const a = document.createElement('a');
            a.href = url;
            a.setAttribute('download', '');
            a.rel = 'noopener noreferrer';
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => a.remove(), 1000);
        }, i * gapMs));
    }

    async function deliverDownloads(anchorEl, items, fallbackUrl, pwd = '') {
        if (!items.length) return;
        const cfg = getRayCfg();

        // 1) 若开启自动直推 Rayburst 且本地服务在线，直接推送（完全绕过浏览器监听限流）
        if (cfg.autoPush && await pingRayburst(cfg)) {
            try {
                await pushToRayburst(items, anchorEl, pwd);
                return;
            } catch (e) {
                showToast(e.message || 'Rayburst 直推失败，切换为链接面板');
            }
        }

        // 2) 单文件直接触发浏览器下载（Rayburst Connect 对单文件接管稳定）
        if (items.length === 1) {
            if (pwd) await copyText(pwd);
            triggerDownloads([items[0].url], anchorEl, pwd ? `解压码 ${pwd} 已复制` : '');
            return;
        }

        // 3) 多文件：完整拼成“一行一个下载链接”，优先自动复制并弹出 Rayburst 友好面板
        const joined = items.map(x => x.url).join('\n');
        const ar = anchorEl?.getBoundingClientRect();
        if (!pwd) {
            const copied = await copyText(joined);
            if (copied) {
                showToast(`已抓取全部 ${items.length} 条直链并拼成一行一个复制到剪贴板，可直贴 Rayburst`, ar ? ar.left + ar.width / 2 : undefined, ar?.top);
            }
        }

        const list = [
            {
                title: `📋 复制全部直链（${items.length} 条 · 一行一个，直贴 Rayburst）`,
                tags: [{ label: '推荐', kind: 'off' }, { label: '批量链接', kind: 'plat' }],
                _act: 'copy'
            },
            {
                title: `🚀 直接推送到 Rayburst（${items.length} 个任务）`,
                tags: [{ label: `127.0.0.1:${cfg.port}`, kind: 'comm' }],
                _act: 'ray'
            },
            {
                title: `🌐 浏览器逐个下载（间隔 1.8s 防漏）`,
                tags: [{ label: '浏览器接管', kind: 'meta' }],
                _act: 'browser'
            }
        ];
        if (pwd) {
            list.push({ title: `🔑 复制解压码：${pwd}`, tags: [{ label: '解压密码', kind: 'meta' }], _act: 'pwd' });
        }
        items.forEach((it, idx) => {
            const sz = formatSize(it.size);
            list.push({
                title: it.filename || `文件 #${idx + 1}`,
                url: it.url,
                tags: sz ? [{ label: sz, kind: 'meta' }] : [],
                _act: 'single',
                _item: it
            });
        });

        showListPopover(anchorEl, `已抓取 ${items.length} 条直链（一行一个）`, list, fallbackUrl, async p => {
            if (p._act === 'copy') {
                const ok = await copyText(joined);
                showToast(ok ? `已复制 ${items.length} 条直链（一行一个），请直接粘贴到 Rayburst` : '复制失败');
            } else if (p._act === 'ray') {
                anchorEl.classList.add('cs-loading');
                try {
                    await pushToRayburst(items, anchorEl, pwd);
                } catch (e) {
                    const ok = await copyText(joined);
                    showToast(`${e.message}${ok ? '；已改将一行一个直链复制到剪贴板' : ''}`);
                } finally {
                    anchorEl.classList.remove('cs-loading');
                }
            } else if (p._act === 'browser') {
                if (pwd) await copyText(pwd);
                triggerDownloads(items.map(x => x.url), anchorEl, pwd ? `解压码 ${pwd} 已复制` : '', 1800);
            } else if (p._act === 'pwd') {
                const ok = await copyText(pwd);
                showToast(ok ? `已复制解压码：${pwd}` : '复制失败');
            } else if (p._act === 'single') {
                if (pwd) await copyText(pwd);
                triggerDownloads([p._item.url], anchorEl, pwd ? `解压码 ${pwd} 已复制` : '');
            }
        });
    }

    async function handleParsedLinks(anchorEl, parsed, fallbackUrl) {
        if (!parsed || (!parsed.direct.length && !parsed.pans.length && !parsed.ext.length)) {
            openTab(fallbackUrl, true);
            showToast('未能自动获取下载区（可能需要验证），已打开资源页');
            return;
        }

        // 1) 优先处理对象存储直链
        if (parsed.direct.length > 0 && !parsed.pans.length) {
            const pwd = parsed.direct[0].password || '';
            const items = parsed.direct.map((d, i) => ({
                url: d.url,
                filename: `${d.label}_${i + 1}`,
                size: 0
            }));
            await deliverDownloads(anchorEl, items, fallbackUrl, pwd);
            return;
        }

        // 2) 解析 TouchGal 资源盘（如 https://pan.touchgal.net/s/Q6VVc6）并直取全部下载链接
        if (parsed.pans.length > 0) {
            const share = parsed.pans[0];
            const ar = anchorEl?.getBoundingClientRect();
            showToast(`已解析网盘 ${share.id}，正在逐个抓取全部直链…`, ar ? ar.left + ar.width / 2 : undefined, ar?.top);
            try {
                const files = await fetchPanFiles(share);
                if (!files.length) { openTab(share.url, true); return; }

                const runPan = async targets => {
                    const items = [];
                    for (let i = 0; i < targets.length; i++) {
                        if (i > 0) await sleep(180);
                        const f = targets[i];
                        const dlUrl = await fetchPanDlUrl(share, f);
                        items.push({ url: dlUrl, filename: f.name.split('/').pop(), size: f.size || 0 });
                    }
                    await deliverDownloads(anchorEl, items, share.url, share.password || '');
                };

                // 单文件或同一压缩包分卷 -> 抓取全部直链并交给 Rayburst 友好分发
                if (files.length === 1 || isSingleSplitArchive(files)) {
                    await runPan(files);
                    return;
                }

                // 多个独立文件（例如同时含 PC 与 KR 版本）-> 先让用户选版本或全部
                const list = [
                    { title: `📥 抓取全部直链（${files.length} 个 · 一行一个 / 推送 Rayburst）`, tags: [{ label: 'TouchGal 资源盘', kind: 'plat' }], _all: true },
                    ...files.map(f => {
                        const tags = extractResourceTags(f.name, [], false);
                        const sz = formatSize(f.size);
                        if (sz) tags.push({ label: sz, kind: 'meta' });
                        return { title: f.name, tags, _file: f };
                    })
                ];
                showListPopover(anchorEl, `TouchGal 资源盘 · ${share.id}`, list, share.url, async p => {
                    anchorEl.classList.add('cs-loading');
                    try { await runPan(p._all ? files : [p._file]); }
                    catch (e) { openTab(share.url, true); showToast(`${e.message || '直链获取失败'}，已打开网盘`); }
                    finally { anchorEl.classList.remove('cs-loading'); }
                });
                return;
            } catch (e) {
                openTab(share.url, true);
                showToast(`${e.message || '网盘解析失败'}，已打开网盘`);
                return;
            }
        }

        // 3) 外部网盘兜底
        if (parsed.ext.length === 1) {
            const e = parsed.ext[0];
            if (e.code) await copyText(e.code);
            openTab(e.url, true);
            if (e.code) showToast(`已打开网盘，提取码 ${e.code} 已复制`);
            return;
        }
        showListPopover(anchorEl, '外部网盘链接', parsed.ext.map(e => ({
            title: e.label, url: e.url,
            tags: [e.code && { label: `提取码: ${e.code}`, kind: 'meta' }, e.password && { label: `解压码: ${e.password}`, kind: 'meta' }].filter(Boolean)
        })), fallbackUrl);
    }

    async function downloadResourceInPlace(anchorEl, resource) {
        anchorEl.classList.add('cs-loading');
        const ar = anchorEl?.getBoundingClientRect();
        showToast('正在后台解析官方下载链接…', ar ? ar.left + ar.width / 2 : undefined, ar?.top);
        try {
            const parsed = await fetchResourceLinks(resource);
            await handleParsedLinks(anchorEl, parsed, resource.url);
        } catch {
            openTab(resource.url, true);
            showToast('后台解析超时，已打开资源页');
        } finally {
            anchorEl.classList.remove('cs-loading');
        }
    }

    // ==================== 10. 浮层、提示与复制工具 ====================
    let toastTimer = 0;
    function showToast(msg, x = innerWidth / 2, y = 44) {
        ensureStyles();
        let el = document.getElementById(ID_TOAST);
        if (!el) { el = document.createElement('div'); el.id = ID_TOAST; document.body.appendChild(el); }
        el.textContent = msg;
        el.style.left = `${Math.max(80, Math.min(innerWidth - 80, x))}px`;
        el.style.top = `${Math.max(36, Math.min(innerHeight - 24, y))}px`;
        el.classList.add('is-on');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove('is-on'), 2200);
    }

    const closePop = () => document.getElementById(ID_POP)?.remove();

    function placePop(pop, anchor) {
        const ar = anchor.getBoundingClientRect();
        const pr = pop.getBoundingClientRect();
        let left = ar.left;
        let top = ar.bottom + 6;
        if (left + pr.width > innerWidth - 12) left = Math.max(12, innerWidth - pr.width - 12);
        if (top + pr.height > innerHeight - 12) top = Math.max(12, ar.top - pr.height - 6);
        pop.style.left = `${left}px`;
        pop.style.top = `${top}px`;
    }

    function makeTagEl(label, kind) {
        const s = document.createElement('span');
        s.className = `cs-tag${kind === 'off' ? ' t-off' : kind === 'lang' ? ' t-lang' : kind === 'plat' ? ' t-plat' : kind === 'comm' ? ' t-comm' : ''}`;
        s.textContent = label;
        return s;
    }

    function showListPopover(anchor, title, items, fallbackUrl, onPick) {
        closePop();
        ensureStyles();
        const pop = document.createElement('div');
        pop.id = ID_POP;
        pop.innerHTML = `<div class="cs-pop-hd"><span>${title}</span><span>点击选择</span></div>`;

        for (const c of items.slice(0, 10)) {
            const row = document.createElement('a');
            row.className = 'cs-pop-row';
            row.href = c.url || '#';
            row.target = '_blank';
            row.rel = 'noopener noreferrer';

            const main = document.createElement('div');
            main.className = 'cs-pop-main';
            const t = document.createElement('span');
            t.className = 'cs-pop-title';
            t.textContent = c.subtitle ? `${c.title} · ${c.subtitle}` : c.title;
            t.title = t.textContent;
            main.appendChild(t);

            if (c.tags?.length) {
                const wrap = document.createElement('div');
                wrap.className = 'cs-pop-tags';
                c.tags.forEach(tg => wrap.appendChild(makeTagEl(tg.label || tg, tg.kind)));
                main.appendChild(wrap);
            }
            row.appendChild(main);
            if (typeof c.score === 'number' && c.score > 0) row.appendChild(makeTagEl(`${Math.round(c.score * 100)}%`));

            row.addEventListener('click', e => {
                if (onPick) { e.preventDefault(); closePop(); onPick(c); }
                else closePop();
            });
            pop.appendChild(row);
        }

        if (fallbackUrl) {
            const ft = document.createElement('div');
            ft.className = 'cs-pop-ft';
            const a = document.createElement('a');
            a.className = 'cs-pop-row cs-pop-sub';
            a.href = fallbackUrl; a.target = '_blank'; a.rel = 'noopener noreferrer';
            a.textContent = '在新标签页打开原页面 ↗';
            a.addEventListener('click', closePop);
            ft.appendChild(a);
            pop.appendChild(ft);
        }
        document.body.appendChild(pop);
        placePop(pop, anchor);
    }

    function showTouchGalResourcesPopover(anchor, game, { official, community }) {
        closePop();
        ensureStyles();
        const pop = document.createElement('div');
        pop.id = ID_POP;
        pop.innerHTML = `<div class="cs-pop-hd"><span>${game.title}</span><span>点击解析直链下载</span></div>`;

        const addRow = r => {
            const row = document.createElement('div');
            row.className = `cs-pop-row${r.isOfficial ? ' is-off' : ''}`;
            const main = document.createElement('div');
            main.className = 'cs-pop-main';

            const t = document.createElement('span');
            t.className = 'cs-pop-title';
            t.textContent = r.name;
            t.title = r.name;
            main.appendChild(t);

            const tagsWrap = document.createElement('div');
            tagsWrap.className = 'cs-pop-tags';
            tagsWrap.appendChild(makeTagEl(r.isOfficial ? '官方' : '社区', r.isOfficial ? 'off' : 'comm'));
            (r.tags || []).forEach(tg => tagsWrap.appendChild(makeTagEl(tg.label, tg.kind)));
            main.appendChild(tagsWrap);

            const ext = document.createElement('a');
            ext.className = 'cs-pop-ext';
            ext.href = r.url; ext.target = '_blank'; ext.rel = 'noopener noreferrer';
            ext.title = '打开此资源原网页';
            ext.appendChild(SVG_ARROW.cloneNode(true));
            ext.addEventListener('click', e => { e.stopPropagation(); closePop(); });

            row.append(main, ext);
            row.addEventListener('click', () => { closePop(); downloadResourceInPlace(anchor, r); });
            pop.appendChild(row);
        };

        if (official.length) {
            official.forEach(addRow);
        } else {
            const fb = document.createElement('a');
            fb.className = 'cs-pop-row is-off';
            fb.href = `${TG_ORIGIN}/${game.id}?tab=resources#cs-official`;
            fb.target = '_blank'; fb.rel = 'noopener noreferrer';
            fb.innerHTML = `<div class="cs-pop-main"><span class="cs-pop-title">TouchGal 官方（未检测到或需验证）</span><div class="cs-pop-tags"><span class="cs-tag t-off">官方</span><span class="cs-tag">点击打开页面查看</span></div></div>`;
            fb.addEventListener('click', closePop);
            pop.appendChild(fb);
        }

        community.slice(0, 4).forEach(addRow);

        const ft = document.createElement('div');
        ft.className = 'cs-pop-ft';
        const all = document.createElement('a');
        all.className = 'cs-pop-row cs-pop-sub';
        all.href = `${TG_ORIGIN}/${game.id}?tab=resources`;
        all.target = '_blank'; all.rel = 'noopener noreferrer';
        all.textContent = '在 TouchGal 查看全部资源 ↗';
        all.addEventListener('click', closePop);
        ft.appendChild(all);
        pop.appendChild(ft);

        document.body.appendChild(pop);
        placePop(pop, anchor);
    }

    async function copyText(text) {
        if (navigator.clipboard && isSecureContext) {
            try { await navigator.clipboard.writeText(text); return true; } catch { /* fallback */ }
        }
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;opacity:0;';
        document.body.appendChild(ta); ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch { ok = false; }
        ta.remove();
        return ok;
    }

    function bindHoverCopy(el, text) {
        if (!el || !text) return;
        el.dataset.csCopy = text;
        if (el.dataset.csCopyBound) return;
        el.dataset.csCopyBound = '1';
        el.classList.add('cs-copyable');
        if (!el.title) el.title = '悬停选中，点击复制标题';

        el.addEventListener('mouseenter', () => {
            const sel = getSelection();
            if (!sel) return;
            const r = document.createRange();
            r.selectNodeContents(el);
            sel.removeAllRanges(); sel.addRange(r);
        });
        el.addEventListener('mouseleave', () => {
            const sel = getSelection();
            if (sel?.rangeCount && el.contains(sel.anchorNode)) sel.removeAllRanges();
        });
        el.addEventListener('click', async e => {
            if (e.target !== el && e.target.closest('a, button')) return;
            const ok = await copyText(el.dataset.csCopy || el.textContent.trim());
            const r = el.getBoundingClientRect();
            showToast(ok ? '已复制标题' : '复制失败', e.clientX || r.left + r.width / 2, e.clientY ? e.clientY - 10 : r.top);
        });
    }

    // ==================== 11. KunGal 日文原名获取 ====================
    function getKunJaFromDom(h1) {
        const txt = h1.textContent.trim();
        if (KANA_RE.test(txt)) return txt;
        const box = h1.closest('section, article, main') || h1.parentElement?.parentElement;
        if (!box) return '';
        const hr = h1.getBoundingClientRect();
        for (const el of box.querySelectorAll('span, p, div, h2')) {
            if (el === h1 || el.contains(h1) || el.children.length || el.closest(`.${CLS_BAR}`)) continue;
            const s = el.textContent.trim();
            if (s.length >= 2 && s.length <= 100 && KANA_RE.test(s)) {
                const er = el.getBoundingClientRect();
                if (er.top >= hr.top - 10 && er.top <= hr.bottom + 220) return s;
            }
        }
        return '';
    }

    async function getKunJaByApi(workId, fallback) {
        if (!workId) return fallback;
        const cached = cacheGet('kun_ja', workId);
        if (cached) return cached;
        try {
            const r = await gmReq({ url: `${NEXTMOE_API}?q=${encodeURIComponent(fallback)}&limit=10&include=titles&nsfw=true`, headers: { Accept: 'application/json' } });
            const hit = (JSON.parse(r.responseText)?.items || []).find(w => String(w?.id) === String(workId));
            const ja = hit?.localized?.ja?.value || hit?.localized?.['ja-JP']?.value || (hit?.olang === 'ja' ? hit.display_name : '');
            if (ja?.trim()) { cacheSet('kun_ja', workId, ja.trim()); return ja.trim(); }
        } catch { /* ignore */ }
        return fallback;
    }

    async function getJaViaCrossSite(q) {
        const cached = cacheGet('cross_ja', q);
        if (cached) return cached;
        try {
            const kList = await resolveKunGal(q);
            const kHit = pickConfident(kList) || kList?.[0];
            if (kHit?.score >= 0.72) {
                const ja = kHit.subtitle || (KANA_RE.test(kHit.title) ? kHit.title : '');
                if (ja) { cacheSet('cross_ja', q, ja); return ja; }
            }
        } catch { /* ignore */ }
        try {
            const vList = await resolveVNDB(q);
            const vHit = pickConfident(vList) || vList?.[0];
            if (vHit?.score >= 0.72 && KANA_RE.test(vHit.title)) {
                cacheSet('cross_ja', q, vHit.title);
                return vHit.title;
            }
        } catch { /* ignore */ }
        return '';
    }

    async function resolveQuery(payload) {
        const { target, q, ctx } = payload;
        let ja = ctx?.jaTitle ? cleanText(ctx.jaTitle) : '';
        if (!ja && SITE === 'kungal' && ctx?.kunId && !KANA_RE.test(q)) {
            const apiJa = await getKunJaByApi(ctx.kunId, q);
            if (apiJa && apiJa !== q) ja = cleanText(apiJa);
        }
        if (SITE === 'kungal' && ja) {
            return { primary: ja, aliases: ja !== q ? [q] : [] };
        }
        if ((target === 'hitomi' || target === 'touchgal') && !KANA_RE.test(q)) {
            if (ja) return { primary: ja, aliases: [q] };
            const crossJa = await getJaViaCrossSite(q);
            if (crossJa && crossJa !== q) return { primary: cleanText(crossJa), aliases: [q] };
        }
        return { primary: q, aliases: ja && ja !== q ? [ja] : [] };
    }

    // ==================== 12. 按钮构建与全局事件委托 ====================
    const SITE_META = {
        kungal:   { label: 'KunGal',   url: q => `https://www.kungal.com/search?keywords=${q}&type=galgame` },
        touchgal: { label: 'TouchGal', url: tgSearchUrl },
        '2dfan':  { label: '2DFan',    url: q => `https://2dfan.com/subjects/search?keyword=${q}` },
        vndb:     { label: 'VNDB',     url: q => `https://vndb.org/v?q=${q}` },
        hitomi:   { label: 'Hitomi',   url: q => `https://hitomi.la/search.html?${q}` }
    };

    function createBtn(target, searchText, ctx, isMini = false) {
        const meta = SITE_META[target];
        const a = document.createElement('a');
        a.className = isMini ? CLS_MINI : CLS_BTN;
        a.dataset.csT = target;
        a.href = meta.url(encodeURIComponent(searchText));
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.title = `${SMART_SITES.has(target) ? '智能直达' : '搜索'} ${meta.label}：${searchText}`;

        const dot = document.createElement('span');
        dot.className = 'cs-dot';
        const lbl = document.createElement('span');
        lbl.textContent = isMini ? 'Kun' : meta.label;
        a.append(dot, lbl, SVG_ARROW.cloneNode(true));
        btnPayloads.set(a, { target, q: searchText, ctx, fallback: a.href, label: meta.label });

        if (!isMini && target === 'touchgal') {
            const wrap = document.createElement('span');
            wrap.className = 'cs-split';
            wrap.dataset.csT = 'touchgal';
            const addon = document.createElement('button');
            addon.type = 'button';
            addon.className = CLS_ADDON;
            addon.dataset.csT = 'touchgal';
            addon.title = '后台解析 TouchGal 官方资源与网盘直链下载';
            addon.appendChild(SVG_DL.cloneNode(true));
            btnPayloads.set(addon, { target: 'touchgal', q: searchText, ctx, fallback: a.href, label: 'TouchGal', isRes: true });
            wrap.append(a, addon);
            return wrap;
        }
        return a;
    }

    function mountBar(targetEl, siteId, searchText, targets, ctx = {}) {
        if (!targetEl?.parentNode || !searchText) return;
        ensureStyles();
        const key = `${siteId}|${location.pathname}|${searchText}`;
        const next = targetEl.nextElementSibling;
        if (next?.classList.contains(CLS_BAR)) {
            if (next.dataset.csKey === key) return;
            next.remove();
        }
        const bar = document.createElement('div');
        bar.className = CLS_BAR;
        bar.dataset.csSite = siteId;
        bar.dataset.csKey = key;
        const frag = document.createDocumentFragment();
        for (const t of targets) frag.appendChild(createBtn(t, searchText, ctx, false));
        bar.appendChild(frag);
        targetEl.parentNode.insertBefore(bar, targetEl.nextSibling);
    }

    document.addEventListener('click', async e => {
        const pop = document.getElementById(ID_POP);
        const btn = e.target.closest(`.${CLS_BTN}, .${CLS_MINI}, .${CLS_ADDON}`);
        if (pop && !pop.contains(e.target) && !btn) closePop();
        if (!btn) return;

        const payload = btnPayloads.get(btn);
        if (!payload) return;

        if (!payload.isRes && (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) return;
        if (!payload.isRes && (!isSmartOn() || !SMART_SITES.has(payload.target))) {
            if (btn.classList.contains(CLS_MINI)) e.stopPropagation();
            return;
        }

        e.preventDefault();
        e.stopPropagation();
        closePop();
        btn.classList.add('cs-loading');

        try {
            const { primary, aliases } = await resolveQuery(payload);
            const fallback = SITE_META[payload.target]?.url(encodeURIComponent(primary)) || payload.fallback;
            const cands = await resolveCandidates(payload.target, primary, aliases);

            if (!cands?.length) {
                openTab(fallback, true);
                if (cands !== null) {
                    const r = btn.getBoundingClientRect();
                    showToast(`${payload.label} 未精确匹配，已打开搜索页`, r.left + r.width / 2, r.top);
                }
                return;
            }

            const hit = pickConfident(cands);
            if (payload.isRes) {
                const openRes = async game => {
                    btn.classList.add('cs-loading');
                    const r = btn.getBoundingClientRect();
                    showToast(`已匹配 ${game.title}，正在后台抓取官方资源…`, r.left + r.width / 2, r.top);
                    try {
                        const bundle = await fetchTouchGalBundle(game.id);
                        showTouchGalResourcesPopover(btn, game, bundle);
                    } catch {
                        openTab(`${TG_ORIGIN}/${game.id}?tab=resources#cs-official`, true);
                    } finally {
                        btn.classList.remove('cs-loading');
                    }
                };
                if (hit) await openRes(hit);
                else showListPopover(btn, 'TouchGal（选择作品）', cands, fallback, openRes);
            } else {
                if (hit) openTab(hit.url, true);
                else showListPopover(btn, `${payload.label} 候选条目`, cands, fallback);
            }
        } finally {
            btn.classList.remove('cs-loading');
        }
    });

    document.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });

    // ==================== 13. 各站点页面处理 ====================
    function handleVNDB() {
        if (!/^\/v\d+/.test(location.pathname)) return;
        const h1 = document.querySelector('h1[lang="ja"], #vtitle h1, article h1');
        if (!h1) return;
        const cell = document.querySelector('.titles .title td:last-child');
        const ja = cell?.querySelector('span[lang="ja"]')?.textContent.trim();
        const raw = ja || cell?.innerText.split(/\r?\n/).map(s => s.trim()).find(Boolean) || h1.textContent.trim();
        mountBar(h1, 'vndb', cleanText(raw), ['2dfan', 'kungal', 'touchgal', 'hitomi']);
    }

    function is2DFanListLink(a) {
        if (a.closest('header, nav, footer, .breadcrumb, .pagination, .nav-tabs, .subject-header, .topic-header, blockquote, .comment-content, .comments')) return false;
        if (a.querySelector('img, svg, picture')) return false;
        let path = '';
        try { path = new URL(a.getAttribute('href'), location.origin).pathname; } catch { return false; }
        if (!SUBJECT_RE.test(path)) return false;
        const txt = a.textContent.trim();
        if (txt.length < 2 || IGNORE_TXT_RE.test(txt)) return false;
        if (a.closest('h2, h3, h4, h5, h6, [class*="title"], [class*="heading"], [class*="name"]')) return true;
        return !a.closest('p') && a.parentElement?.children.length <= 2 && !!a.closest('li, article, .media, [class*="item"], [class*="card"], [class*="subject"]');
    }

    function scan2DFanList(root) {
        if (!root || root.nodeType !== 1) return;
        const links = root.matches?.('a[href*="/subjects/"]') ? [root] : root.querySelectorAll('a[href*="/subjects/"]');
        if (!links.length) return;
        ensureStyles();
        for (const a of links) {
            if (processedLinks.has(a)) continue;
            processedLinks.add(a);
            if (!is2DFanListLink(a) || a.nextElementSibling?.classList.contains(CLS_MINI)) continue;
            const q = cleanText(a.textContent.trim());
            if (q) a.insertAdjacentElement('afterend', createBtn('kungal', q, {}, true));
        }
    }

    function handle2DFan(roots) {
        const sTitle = document.querySelector('h1.subject-title');
        const tTitle = !sTitle && document.querySelector('h1.topic-title');
        const h1 = sTitle || tTitle;
        if (h1) {
            const raw = h1.textContent.replace(/介绍$/, '').trim();
            bindHoverCopy(h1, raw);
            const target = h1.closest(sTitle ? '.subject-header' : '.topic-header') || h1;
            mountBar(target, '2dfan', cleanText(raw), ['kungal', 'touchgal', 'vndb', 'hitomi']);
        }
        if (roots?.length) roots.forEach(scan2DFanList);
        else if (document.body) scan2DFanList(document.body);
    }

    function handleKunGal() {
        const m = /^\/galgame\/(\d+)/.exec(location.pathname);
        if (!m) {
            document.querySelectorAll(`.${CLS_BAR}[data-cs-site="kungal"]`).forEach(el => el.remove());
            return;
        }
        const h1 = [...document.querySelectorAll('main h1, article h1, h1')]
            .find(el => el.offsetParent && !el.closest('header, nav, footer') && el.textContent.trim());
        if (!h1) return;
        const raw = h1.textContent.trim();
        bindHoverCopy(h1, raw);
        mountBar(h1, 'kungal', cleanText(raw), ['2dfan', 'touchgal', 'vndb', 'hitomi'], {
            kunId: m[1],
            jaTitle: getKunJaFromDom(h1)
        });
    }

    let tgOfficialDone = '';
    function handleTouchGal() {
        const path = location.pathname;
        if (location.hash === '#cs-official' && tgOfficialDone !== path) {
            const off = [...document.querySelectorAll('span, h2, h3, p')].find(n => /^TouchGal\s+官方\s*[(（]\s*推荐下载\s*[)）]$/i.test(n.textContent.trim()));
            if (off) { tgOfficialDone = path; off.scrollIntoView({ behavior: 'smooth', block: 'center' }); showToast('已定位到官方推荐下载'); }
        }
        if (!/^\/[a-zA-Z0-9]{8}\/resource\/\d+\/?$/.test(path)) return;
        const sec = readDownloadSectionFromDom(document);
        if (!sec || (!sec.direct.length && !sec.pans.length)) return;
        if (sec.heading.parentElement?.querySelector(`.${CLS_DL_BAR}`)) return;

        ensureStyles();
        const bar = document.createElement('div');
        bar.className = CLS_DL_BAR;

        const b = document.createElement('button');
        b.type = 'button'; b.className = CLS_BTN; b.dataset.csT = 'touchgal';
        b.append(SVG_DL.cloneNode(true), document.createTextNode(sec.pans.length ? '解析 TouchGal 资源盘并下载' : `直接下载直链 (${sec.direct.length})`));
        b.addEventListener('click', async () => {
            b.classList.add('cs-loading');
            try { await handleParsedLinks(b, sec, location.href); }
            finally { b.classList.remove('cs-loading'); }
        });
        bar.appendChild(b);
        sec.heading.insertAdjacentElement('afterend', bar);
    }

    // ==================== 14. 调度与 SPA/主题监听 ====================
    const pendingRoots = new Set();
    let fullScan = true;
    let rafId = 0;
    let debounceId = 0;

    function runWork() {
        rafId = 0;
        const roots = fullScan ? null : [...pendingRoots];
        fullScan = false;
        pendingRoots.clear();
        if (SITE === 'vndb') handleVNDB();
        else if (SITE === 'kungal') handleKunGal();
        else if (SITE === 'touchgal') handleTouchGal();
        else handle2DFan(roots);
    }

    function schedule(full = false) {
        if (full) fullScan = true;
        clearTimeout(debounceId);
        debounceId = setTimeout(() => {
            if (!rafId) rafId = requestAnimationFrame(runWork);
        }, 120);
    }

    syncTheme();
    runWork();

    const isOwn = n => n?.nodeType === 1 && (
        n.id === ID_TOAST || n.id === ID_STYLE || n.id === ID_POP ||
        n.classList?.contains(CLS_BAR) || n.classList?.contains(CLS_MINI) || n.classList?.contains(CLS_DL_BAR)
    );

    if (document.body) {
        new MutationObserver(muts => {
            let hit = false;
            for (const m of muts) {
                for (const n of m.addedNodes) {
                    if (n.nodeType !== 1 || isOwn(n)) continue;
                    hit = true;
                    if (SITE === '2dfan' && !fullScan) pendingRoots.add(n);
                }
            }
            if (hit) schedule(SITE !== '2dfan');
        }).observe(document.body, { childList: true, subtree: true });
    }

    const themeObs = new MutationObserver(syncTheme);
    themeObs.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'data-theme', 'data-bs-theme', 'data-color-mode', 'data-darkreader-scheme', 'data-darkreader-mode', 'style']
    });
    if (document.body) {
        themeObs.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    }

    let lastHref = location.href;
    const onRoute = () => {
        if (location.href === lastHref) return;
        lastHref = location.href;
        closePop();
        schedule(true);
    };
    const wrapHistory = fn => function (...a) { const r = fn.apply(this, a); onRoute(); return r; };
    history.pushState = wrapHistory(history.pushState);
    history.replaceState = wrapHistory(history.replaceState);
    addEventListener('popstate', onRoute);
})();