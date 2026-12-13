// ==UserScript==
// @name               GalPortal
// @name:zh-CN         GalPortal · Galgame 跨站传送门（互跳·补丁·直下）
// @namespace          https://github.com/Nonexistentx/galportal
// @version            1.0.1
// @description        Cross-site portal for 2DFan, KunGal & TouchGal: instant jump, official direct download via Aria2 / Motrix RPC, and aggregated patches.
// @description:zh-CN  打通 2DFan / KunGal / TouchGal 三站互跳，一站式解析官方本体直链（支持 Aria2 / Motrix RPC 推送）与聚合两家汉化补丁。
// @author             Nonexistentx & Gemini
// @homepageURL        https://github.com/Nonexistentx/galportal
// @supportURL         https://github.com/Nonexistentx/galportal/issues
// @match              https://vndb.org/v*
// @match              https://2dfan.com/*
// @match              https://*.2dfan.com/*
// @match              https://2dfdf.de/*
// @match              https://2dfmax.top/*
// @match              https://fan2d.top/*
// @match              https://www.kungal.com/*
// @match              https://kungal.com/*
// @match              https://www.touchgal.pro/*
// @match              https://touchgal.pro/*
// @match              https://www.touchgal.ink/*
// @match              https://touchgal.ink/*
// @grant              GM_xmlhttpRequest
// @grant              GM_openInTab
// @grant              GM_getValue
// @grant              GM_setValue
// @grant              GM_deleteValue
// @grant              GM_addValueChangeListener
// @grant              GM_removeValueChangeListener
// @grant              GM_registerMenuCommand
// @connect            developer.touchgal.com
// @connect            www.touchgal.pro
// @connect            touchgal.pro
// @connect            www.touchgal.ink
// @connect            touchgal.ink
// @connect            api.nextmoe.dev
// @connect            api.vndb.org
// @connect            2dfan.com
// @connect            2dfdf.de
// @connect            2dfmax.top
// @connect            fan2d.top
// @connect            api.bgm.tv
// @connect            store.steampowered.com
// @connect            pan.touchgal.net
// @connect            pan.touchgal.pro
// @connect            ltn.gold-usergeneratedcontent.net
// @connect            127.0.0.1
// @connect            localhost
// @connect            *
// @run-at             document-idle
// @license            MIT
// ==/UserScript==

(function () {
    'use strict';

    // ==================== 1. 常量、默认配置与站点识别 ====================
    const CLS_BAR = 'gp-bar';
    const CLS_BTN = 'gp-btn';
    const CLS_MINI = 'gp-mini';
    const CLS_MINI_GROUP = 'gp-mini-group';
    const CLS_DL_BAR = 'gp-dl-bar';
    const ID_STYLE = 'gp-style';
    const ID_TOAST = 'gp-toast';
    const ID_POP = 'gp-pop';
    const ID_MODAL = 'gp-modal';
    const ATTR_THEME = 'data-gp-theme';

    // 存储键（兼容平滑读取旧版 Token / 智能直达设置）
    const KEY_TOKEN = 'cs_touchgal_token';
    const KEY_SMART = 'cs_smart_jump_enabled';
    const KEY_CACHE = 'gp_cache_v1';
    const KEY_RPC = 'gp_aria2_rpc_cfg';
    const KEY_EXT = 'gp_ext_sites_cfg';
    const KEY_CACHE_CLEARED = 'gp_cache_cleared_at';
    const RPC_PREFIX = 'gp_job_res_';
    const PENDING_PREFIX = 'gp_pending_';
    const PENDING_INDEX_KEY = 'gp_pending_idx';

    const CACHE_TTL = 7 * 86400000;
    const RES_CACHE_TTL = 86400000;
    const CACHE_MAX = 400;

    // 所有凭据默认留空，由用户在内置设置面板或油猴菜单自行填写
    const DEFAULT_TOKEN = '';
    const RPC_PRESETS = {
        aria2: { label: 'Aria2', url: 'http://127.0.0.1:6800/jsonrpc' },
        motrix: { label: 'Motrix', url: 'http://127.0.0.1:16800/jsonrpc' },
        custom: { label: '自定义', url: '' }
    };
    const DEFAULT_RPC = {
        preset: 'aria2',
        url: RPC_PRESETS.aria2.url,
        secret: '',
        autoPush: false,
        createSubdir: false,
        baseDir: ''
    };
    const DEFAULT_EXT_SITES = {
        vndb: false,
        bangumi: false,
        hitomi: false,
        steam: false
    };
    const EXT_SITE_ORDER = ['vndb', 'bangumi', 'hitomi', 'steam'];

    const HOST = location.hostname;
    const SITE = HOST.includes('vndb.org')
        ? 'vndb'
        : HOST.includes('kungal.com')
            ? 'kungal'
            : HOST.includes('touchgal.')
                ? 'touchgal'
                : '2dfan';

    const TG_ORIGIN = SITE === 'touchgal' ? location.origin : 'https://www.touchgal.pro';
    const DF_ORIGIN = SITE === '2dfan' ? location.origin : 'https://2dfan.com';
    const TG_API = 'https://developer.touchgal.com/api/v1';
    const TG_PAN = 'https://pan.touchgal.net';
    const NEXTMOE_API = 'https://api.nextmoe.dev/v2/catalog/works';
    const HITOMI_LTN = 'https://ltn.gold-usergeneratedcontent.net';

    const isTgMainHost = h => /(?:^|\.)touchgal\.(?:pro|ink|top|org|com|net)$/i.test(h || '') && !/^pan\./i.test(h || '');
    const isTgPanHost = h => /^pan\.touchgal\.[a-z]+$/i.test(h || '');

    const TG_ID_RE = /^[a-zA-Z0-9]{8}$/;
    const TG_RESERVED_PATHS = new Set([
        'register', 'settings', 'rankings', 'download', 'calendar', 'category',
        'messages', 'articles', 'feedback', 'bookmark', 'discover', 'resource',
        'redirect', 'timeline', 'activity', 'comments', 'featured', 'official',
        'security', 'password', 'favorite', 'trending', 'releases', 'announce',
        'accounts', 'archives', 'checkout', 'contacts', 'creators', 'homepage',
        'identity', 'language', 'listings', 'mentions', 'moderate', 'overview',
        'payments', 'pictures', 'platform', 'policies', 'products', 'profiles',
        'projects', 'recently', 'remember', 'requests', 'schedule', 'searches',
        'services', 'sessions', 'showcase', 'sponsors', 'statuses', 'stickers',
        'supports', 'tutorial', 'upcoming', 'uploader', 'verified', 'watchers',
        'wishlist', 'patchlog'
    ]);
    const isValidTgWorkId = seg => TG_ID_RE.test(seg || '') && !TG_RESERVED_PATHS.has((seg || '').toLowerCase());

    const KANA_RE = /[\u3040-\u30FF]/;
    const SUBJECT_ID_RE = /^\/subjects\/(\d+)\/?$/;
    const IGNORE_TXT_RE = /^(详情|概览|查看更多|更多|全部|介绍|下载|帖子|评论|目录|\d+)$/;
    const ARCHIVE_RE = /\.(?:zip|7z|rar|tar|gz|xz|z\d{2}|r\d{2}|part\d+\.(?:rar|7z|zip|exe)|(?:7z|zip|rar)\.\d{3}|exe|iso|mdf|mds|bin|apk|dmg)$/i;
    const VOL_SUFFIX_RE = /(?:[._-]part\d+\.(?:rar|7z|zip|exe)|\.(?:7z|zip|rar)\.\d{3}|\.(?:z|r)\d{2})$/i;
    const INFO_FILE_RE = /\.(?:txt|url|html?|md|nfo|lnk)$/i;
    const WIN_RESERVED_NAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
    const SMART_SITES = new Set(['touchgal', 'kungal', '2dfan', 'vndb', 'bangumi', 'hitomi', 'steam']);
    const sharedDomParser = typeof DOMParser === 'function' ? new DOMParser() : null;
    const parseHtmlDoc = html => (sharedDomParser || new DOMParser()).parseFromString(html, 'text/html');

    // ==================== 2. 安全 DOM 工具与 TouchGal DOM 解析 ====================
    function h(tag, attrs = null, ...children) {
        const el = document.createElement(tag);
        if (attrs) {
            for (const [k, v] of Object.entries(attrs)) {
                if (v === undefined || v === null || v === false) continue;
                if (k === 'className') el.className = v;
                else if (k === 'text') el.textContent = String(v);
                else if (k === 'dataset') Object.assign(el.dataset, v);
                else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
                else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
                else if (k === 'title' && SITE === 'vndb') el.setAttribute('aria-label', String(v));
                else if (k in el && typeof v === 'boolean') el[k] = v;
                else el.setAttribute(k, String(v));
            }
        }
        for (const c of children.flat()) {
            if (c === undefined || c === null || c === false) continue;
            el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
        }
        return el;
    }

    function readOfficialCardsFromDom(doc = document) {
        const panel = doc.querySelector('[role="tabpanel"] [role="tabpanel"]') || doc;
        const nodes = [...panel.querySelectorAll('span, h2, h3, p')];
        const offHd = nodes.find(n => /^TouchGal\s+官方\s*[(（]\s*推荐下载\s*[)）]$/i.test(n.textContent.trim()));
        const commHd = nodes.find(n => /^TouchGal\s+社区下载资源$/i.test(n.textContent.trim()));
        if (!offHd) {
            if (commHd || nodes.some(n => /^本游戏暂无\s*Galgame\s*资源$/.test(n.textContent.trim()))) {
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
        if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !isTgPanHost(u.hostname)) return null;
        const m = /^\/s\/([a-zA-Z0-9]+)(?:\/([^/]+))?\/?$/.exec(u.pathname);
        if (!m) return null;
        let pwd = String(code || u.searchParams.get('password') || '').trim();
        if (!pwd && m[2]) { try { pwd = decodeURIComponent(m[2]); } catch { pwd = ''; } }
        const rawDir = String(u.searchParams.get('path') || '/').trim().replace(/\/+$/, '');
        const dir = rawDir && rawDir !== '/' ? (rawDir.startsWith('/') ? rawDir : `/${rawDir}`) : '';
        return { id: m[1], origin: u.origin, dir, pwd, url: u.href };
    }

    function readDownloadSectionFromDom(doc = document) {
        const findHeading = selector => {
            let prefixMatch = null;
            for (const n of doc.querySelectorAll(selector)) {
                const txt = n.textContent.trim();
                if (txt === '下载链接') return n;
                if (!prefixMatch && /^下载链接(?:\s|\(|（|$)/.test(txt)) prefixMatch = n;
            }
            return prefixMatch;
        };
        const heading = findHeading('h2, h3, h4, [role="heading"]') || findHeading('span, p');
        if (!heading) return null;

        const isNoiseNode = el => Boolean(el?.closest?.('header, nav, footer, aside, [class*="comment"], [id*="comment"]'));
        const localCandidates = [
            heading.nextElementSibling,
            heading.parentElement?.nextElementSibling,
            heading.parentElement?.parentElement?.nextElementSibling,
            heading.parentElement?.parentElement,
            heading.parentElement
        ];
        let body = localCandidates.find(n => n && !isNoiseNode(n) && n.querySelector('a[href]'));
        let scopedFallback = false;
        if (!body) {
            body = heading.closest?.('section, article, [role="tabpanel"], main') || null;
            scopedFallback = true;
        }
        if (!body) return null;

        const anchors = [...body.querySelectorAll('a[href]')].filter(a => {
            if (!/^https?:/i.test(a.href || '') || isNoiseNode(a)) return false;
            if (scopedFallback && typeof heading.compareDocumentPosition === 'function') {
                // 降级扫描容器时，只接受位于“下载链接”标题之后的链接，避免误抓上方简介或无关外链
                if (!(heading.compareDocumentPosition(a) & 4)) return false;
            }
            return true;
        });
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
                if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
                const isDirect = a.hasAttribute('download') || ARCHIVE_RE.test(u.pathname) || label === '对象存储下载';
                // 降级到宽容器时，绝不把正文/评论中的裸 URL 当成外部下载源
                const allowRawExt = !scopedFallback && /^https?:\/\//i.test(a.textContent.trim());
                if (!isDirect && !isRedirect && !allowRawExt) continue;
                if (isDirect) {
                    if (!direct.some(d => d.url === u.href)) {
                        direct.push({ url: u.href, label: label || '对象存储直链', password });
                    }
                } else if (!isTgMainHost(u.hostname) && !ext.some(x => x.url === u.href)) {
                    ext.push({ url: u.href, label: label || u.hostname, code, password });
                }
            } catch { /* ignore */ }
        }
        if (!direct.length && !pans.length && !ext.length) return null;
        return { heading, body, direct, pans, ext };
    }

    // ==================== 3. 后台 Worker 独立 jobId 存储队列 ====================
    function registerPendingJob(jobId, act, pathname, search = '') {
        try {
            const now = Date.now();
            const rec = { jobId, act, pathname, search, ts: now };
            GM_setValue(PENDING_PREFIX + jobId, rec);
            const rawIdx = GM_getValue(PENDING_INDEX_KEY, []);
            const idx = (Array.isArray(rawIdx) ? rawIdx : []).filter(item => {
                if (!item?.jobId) return false;
                if (now - (item.ts || 0) > 30000) {
                    if (typeof GM_deleteValue === 'function') {
                        try { GM_deleteValue(PENDING_PREFIX + item.jobId); } catch { /* ignore */ }
                    }
                    return false;
                }
                return item.jobId !== jobId;
            });
            idx.push({ jobId, ts: now });
            GM_setValue(PENDING_INDEX_KEY, idx);
        } catch { /* ignore */ }
    }

    function clearPendingJob(jobId) {
        if (!jobId) return;
        try {
            if (typeof GM_deleteValue === 'function') GM_deleteValue(PENDING_PREFIX + jobId);
            const rawIdx = GM_getValue(PENDING_INDEX_KEY, []);
            if (Array.isArray(rawIdx)) {
                const now = Date.now();
                const next = rawIdx.filter(item => item?.jobId && item.jobId !== jobId && now - (item.ts || 0) <= 30000);
                GM_setValue(PENDING_INDEX_KEY, next);
            }
        } catch { /* ignore */ }
    }

    function isCloudflareChallengePage(doc = document) {
        if (!doc) return false;
        const title = String(doc.title || '').trim();
        if (/^(?:Just a moment|Attention Required|请稍候|正在验证)/i.test(title)) return true;
        return Boolean(
            doc.querySelector?.('#challenge-running, #cf-challenge-running, #challenge-stage, form#challenge-form')
        );
    }

    function claimPendingJob(hashJobId, hashAct, curPath, curSearch = '') {
        if (isCloudflareChallengePage(typeof document !== 'undefined' ? document : null)) return null;
        if (hashJobId && (hashAct === 'official' || hashAct === 'links')) {
            clearPendingJob(hashJobId);
            return { jobId: hashJobId, act: hashAct };
        }
        // 无 hash 仅用于应对 Cloudflare 重定向丢 hash 的后台标签页；绝不劫持用户主动打开的前台页面
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') return null;
        try {
            const rawIdx = GM_getValue(PENDING_INDEX_KEY, []);
            if (!Array.isArray(rawIdx) || !rawIdx.length) return null;
            const now = Date.now();
            for (const item of rawIdx) {
                if (!item?.jobId || now - (item.ts || 0) > 25000) continue;
                const rec = GM_getValue(PENDING_PREFIX + item.jobId, null);
                if (!rec || now - (rec.ts || 0) > 25000 || rec.pathname !== curPath) continue;
                if (rec.search && rec.search !== curSearch) continue;
                clearPendingJob(rec.jobId);
                return { jobId: rec.jobId, act: rec.act };
            }
        } catch { /* ignore */ }
        return null;
    }

    // TouchGal 静默后台解析 Worker（双通道防丢 hash，按 jobId 完全隔离）
    if (SITE === 'touchgal') {
        let hashJobId = '';
        let hashAct = '';
        if (location.hash.includes('gp_job=')) {
            const hp = new URLSearchParams(location.hash.slice(1));
            hashJobId = hp.get('gp_job') || '';
            hashAct = hp.get('gp_act') || '';
        }
        const curPath = location.pathname.replace(/\/$/, '');
        const claimed = claimPendingJob(hashJobId, hashAct, curPath, location.search || '');

        if (claimed && (claimed.act === 'official' || claimed.act === 'links')) {
            const rpcKey = RPC_PREFIX + claimed.jobId;
            let tries = 0;
            const finish = payload => {
                try { GM_setValue(rpcKey, { ...payload, ts: Date.now() }); } catch { /* ignore */ }
                setTimeout(() => { try { window.close(); } catch { /* ignore */ } }, 120);
            };
            const poll = () => {
                tries++;
                if (claimed.act === 'official') {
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

    // ==================== 4. 配置管理、内存镜像缓存、并发去重与网络层 ====================
    let settingsVer = 0;
    const inFlight = new Map();
    const nmLinksNegCache = new Map();
    const tgCommNegCache = new Map();
    const panFilesCache = new Map();
    const rpcDirCache = new Map();
    const hitomiNodeCache = new Map();
    let hitomiNodeCacheVer = '';

    function withInFlight(key, fn) {
        if (inFlight.has(key)) return inFlight.get(key);
        const p = Promise.resolve().then(fn).finally(() => {
            if (inFlight.get(key) === p) inFlight.delete(key);
        });
        inFlight.set(key, p);
        return p;
    }

    const HAS_VAL_LISTENER = typeof GM_addValueChangeListener === 'function';
    let cfgListenerOk = false;
    const cfgMirror = {
        token: undefined,
        smart: undefined,
        rpc: undefined,
        ext: undefined
    };

    if (HAS_VAL_LISTENER) {
        try {
            GM_addValueChangeListener(KEY_TOKEN, (_k, _old, val, remote) => {
                if (remote === false) return;
                cfgMirror.token = String(val || '').trim();
                tgCommNegCache.clear();
            });
            GM_addValueChangeListener(KEY_SMART, (_k, _old, val, remote) => {
                if (remote === false) return;
                cfgMirror.smart = val !== false;
                settingsVer++;
                schedule(true);
            });
            GM_addValueChangeListener(KEY_RPC, (_k, _old, val, remote) => {
                if (remote === false) return;
                cfgMirror.rpc = { ...DEFAULT_RPC, ...(val && typeof val === 'object' ? val : {}) };
                rpcDirCache.clear();
            });
            GM_addValueChangeListener(KEY_EXT, (_k, _old, val, remote) => {
                if (remote === false) return;
                cfgMirror.ext = { ...DEFAULT_EXT_SITES, ...(val && typeof val === 'object' ? val : {}) };
                settingsVer++;
                schedule(true);
            });
            cfgListenerOk = true;
        } catch {
            cfgListenerOk = false;
        }
    }

    const getToken = () => {
        if (cfgListenerOk && cfgMirror.token !== undefined) return cfgMirror.token;
        const v = String(GM_getValue(KEY_TOKEN, DEFAULT_TOKEN) || '').trim();
        if (cfgListenerOk) cfgMirror.token = v;
        return v;
    };
    const isSmartOn = () => {
        if (cfgListenerOk && cfgMirror.smart !== undefined) return cfgMirror.smart;
        const v = GM_getValue(KEY_SMART, true) !== false;
        if (cfgListenerOk) cfgMirror.smart = v;
        return v;
    };
    const getRpcCfg = () => {
        if (cfgListenerOk && cfgMirror.rpc !== undefined) return { ...cfgMirror.rpc };
        const saved = GM_getValue(KEY_RPC, null);
        const v = { ...DEFAULT_RPC, ...(saved && typeof saved === 'object' ? saved : {}) };
        if (cfgListenerOk) cfgMirror.rpc = v;
        return { ...v };
    };
    const getExtSites = () => {
        if (cfgListenerOk && cfgMirror.ext !== undefined) return { ...cfgMirror.ext };
        const saved = GM_getValue(KEY_EXT, null);
        const v = { ...DEFAULT_EXT_SITES, ...(saved && typeof saved === 'object' ? saved : {}) };
        if (cfgListenerOk) cfgMirror.ext = v;
        return { ...v };
    };

    function setToken(val) {
        const clean = String(val || '').trim();
        if (cfgListenerOk) cfgMirror.token = clean;
        GM_setValue(KEY_TOKEN, clean);
        tgCommNegCache.clear();
        // 更换或保存 Token 后清理旧的 TouchGal 缓存，避免历史空/错误缓存干扰
        cacheClearPrefixes(['touchgal:', 'tg_off:', 'tg_comm:', 'tg_links:', 'tg_patches:']);
    }

    function setSmartOn(flag) {
        const v = Boolean(flag);
        if (cfgListenerOk) cfgMirror.smart = v;
        settingsVer++;
        GM_setValue(KEY_SMART, v);
    }

    function setRpcCfg(cfg) {
        const next = { ...DEFAULT_RPC, ...cfg };
        if (cfgListenerOk) cfgMirror.rpc = next;
        rpcDirCache.clear();
        GM_setValue(KEY_RPC, next);
    }

    function setExtSites(cfg) {
        const next = { ...DEFAULT_EXT_SITES, ...cfg };
        if (cfgListenerOk) cfgMirror.ext = next;
        settingsVer++;
        GM_setValue(KEY_EXT, next);
    }

    // 内存镜像 + 跨标签页同步 + 防抖写合并 + 批量淘汰（保障多标签页不互盖且清空不复活）
    const RES_CACHE_NS = new Set(['tg_off', 'tg_comm', 'tg_patches', 'tg_links', 'df_patches']);
    let cacheListenerOk = false;
    let cacheMem = null;
    let cacheFlushTimer = 0;
    let writingCache = false;
    let lastClearedAt = 0;
    const dirtyWrites = new Map();

    function readRawCacheStore() {
        try {
            const raw = GM_getValue(KEY_CACHE, null);
            return raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
        } catch {
            return {};
        }
    }

    function readClearedAt() {
        try {
            const ts = Number(GM_getValue(KEY_CACHE_CLEARED, 0)) || 0;
            if (ts > lastClearedAt) lastClearedAt = ts;
        } catch { /* ignore */ }
        return lastClearedAt;
    }

    if (HAS_VAL_LISTENER) {
        try {
            GM_addValueChangeListener(KEY_CACHE_CLEARED, (_k, _old, val, remote) => {
                if (remote === false) return;
                const ts = Number(val) || 0;
                if (ts > lastClearedAt) lastClearedAt = ts;
                for (const [k, entry] of dirtyWrites) {
                    if ((entry?.ts || 0) <= lastClearedAt) dirtyWrites.delete(k);
                }
                if (!dirtyWrites.size && cacheFlushTimer) {
                    clearTimeout(cacheFlushTimer);
                    cacheFlushTimer = 0;
                }
            });
            GM_addValueChangeListener(KEY_CACHE, (_k, _old, newVal, remote) => {
                if (writingCache || remote === false) return;
                readClearedAt();
                const next = newVal && typeof newVal === 'object' && !Array.isArray(newVal) ? { ...newVal } : {};
                for (const [k, entry] of dirtyWrites) {
                    if ((entry?.ts || 0) > lastClearedAt) next[k] = entry;
                    else dirtyWrites.delete(k);
                }
                if (!dirtyWrites.size && cacheFlushTimer) {
                    clearTimeout(cacheFlushTimer);
                    cacheFlushTimer = 0;
                }
                cacheMem = next;
            });
            cacheListenerOk = true;
        } catch {
            cacheListenerOk = false;
        }
    }

    function readCacheStore() {
        if (cacheListenerOk) {
            if (!cacheMem) {
                readClearedAt();
                cacheMem = readRawCacheStore();
                for (const [k, entry] of dirtyWrites) {
                    if ((entry?.ts || 0) > lastClearedAt) cacheMem[k] = entry;
                }
            }
            return cacheMem;
        }
        const store = readRawCacheStore();
        if (dirtyWrites.size) {
            const clearedAt = readClearedAt();
            for (const [k, entry] of dirtyWrites) {
                if ((entry?.ts || 0) > clearedAt) store[k] = entry;
            }
        }
        return store;
    }

    function flushCacheWrites() {
        if (cacheFlushTimer) {
            clearTimeout(cacheFlushTimer);
            cacheFlushTimer = 0;
        }
        if (!dirtyWrites.size) return;
        const batch = [...dirtyWrites.entries()];
        dirtyWrites.clear();
        try {
            const clearedAt = readClearedAt();
            const store = readRawCacheStore();
            let wrote = false;
            for (const [k, entry] of batch) {
                if (entry && (entry.ts || 0) > clearedAt) {
                    store[k] = entry;
                    wrote = true;
                }
            }
            if (!wrote) {
                if (cacheListenerOk) cacheMem = store;
                return;
            }
            const keys = Object.keys(store);
            if (keys.length > CACHE_MAX) {
                const now = Date.now();
                for (const k of keys) {
                    const sep = k.indexOf(':');
                    const ns = sep > 0 ? k.slice(0, sep) : '';
                    const ttl = RES_CACHE_NS.has(ns) ? RES_CACHE_TTL : CACHE_TTL;
                    if (now - (store[k]?.ts || 0) > ttl) delete store[k];
                }
                const rem = Object.keys(store);
                if (rem.length > CACHE_MAX) {
                    const targetMax = Math.floor(CACHE_MAX * 0.9);
                    rem.sort((a, b) => (store[a]?.ts || 0) - (store[b]?.ts || 0))
                        .slice(0, rem.length - targetMax)
                        .forEach(k => delete store[k]);
                }
            }
            writingCache = true;
            try {
                GM_setValue(KEY_CACHE, store);
            } finally {
                writingCache = false;
            }
            if (cacheListenerOk) cacheMem = store;
        } catch { /* ignore */ }
    }

    function scheduleCacheFlush() {
        if (!cacheFlushTimer) {
            cacheFlushTimer = setTimeout(flushCacheWrites, 100);
        }
    }

    addEventListener('pagehide', flushCacheWrites);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushCacheWrites();
    });

    const normKey = t => String(t || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const EXACT_ID_NS = new Set(['tg_off', 'tg_comm', 'tg_patches', 'tg_links', 'nm_work', 'nm_links', 'df_patches']);
    const cacheKeyOf = (ns, key) => {
        const k = EXACT_ID_NS.has(ns) ? String(key || '').trim() : normKey(key);
        return k ? `${ns}:${k}` : '';
    };

    function cacheGet(ns, key, ttl = CACHE_TTL) {
        const fullKey = cacheKeyOf(ns, key);
        if (!fullKey) return null;
        if (!cacheListenerOk && dirtyWrites.has(fullKey)) {
            const pending = dirtyWrites.get(fullKey);
            const clearedAt = readClearedAt();
            if (pending && (pending.ts || 0) > clearedAt) {
                if (Date.now() - (pending.ts || 0) <= ttl) return pending.data;
            } else {
                dirtyWrites.delete(fullKey);
            }
        }
        const store = readCacheStore();
        const entry = store[fullKey];
        if (!entry || typeof entry !== 'object') return null;
        return Date.now() - (entry.ts || 0) <= ttl ? entry.data : null;
    }

    function cacheSet(ns, key, data) {
        const fullKey = cacheKeyOf(ns, key);
        if (!fullKey || data === null || data === undefined) return;
        // 绝不长缓存空列表或空对象，防止临时失败/无 Token/未收录锁死 7 天
        if (Array.isArray(data) && data.length === 0) return;
        if (!Array.isArray(data) && typeof data === 'object' && Object.keys(data).length === 0) return;
        const baseCleared = cacheListenerOk ? lastClearedAt : readClearedAt();
        const ts = Math.max(Date.now(), baseCleared + 1);
        const entry = { ts, data };
        if (cacheListenerOk && cacheMem) cacheMem[fullKey] = entry;
        dirtyWrites.set(fullKey, entry);
        scheduleCacheFlush();
    }

    function cacheClearAll() {
        if (cacheFlushTimer) {
            clearTimeout(cacheFlushTimer);
            cacheFlushTimer = 0;
        }
        dirtyWrites.clear();
        nmLinksNegCache.clear();
        tgCommNegCache.clear();
        panFilesCache.clear();
        rpcDirCache.clear();
        hitomiNodeCache.clear();
        try {
            const now = Math.max(Date.now(), lastClearedAt + 1);
            lastClearedAt = now;
            if (cacheListenerOk) cacheMem = {};
            writingCache = true;
            try {
                GM_setValue(KEY_CACHE_CLEARED, now);
                GM_setValue(KEY_CACHE, {});
            } finally {
                writingCache = false;
            }
            if (typeof GM_deleteValue === 'function') {
                try { GM_deleteValue('cs_smart_cache_v5'); } catch { /* ignore */ }
            }
        } catch { /* ignore */ }
    }

    function cacheClearPrefixes(prefixes) {
        for (const k of [...dirtyWrites.keys()]) {
            if (prefixes.some(p => k.startsWith(p))) dirtyWrites.delete(k);
        }
        try {
            const store = readRawCacheStore();
            let changed = false;
            for (const k of Object.keys(store)) {
                if (prefixes.some(p => k.startsWith(p))) {
                    delete store[k];
                    changed = true;
                }
            }
            if (cacheListenerOk && cacheMem) {
                for (const k of Object.keys(cacheMem)) {
                    if (prefixes.some(p => k.startsWith(p))) delete cacheMem[k];
                }
            }
            if (changed) {
                writingCache = true;
                try {
                    GM_setValue(KEY_CACHE, store);
                } finally {
                    writingCache = false;
                }
            }
        } catch { /* ignore */ }
    }

    function cacheCount() {
        return Object.keys(readCacheStore()).length;
    }

    class HttpError extends Error {
        constructor(message, { code = 'HTTP', status = 0, responseText = '', responseHeaders = '' } = {}) {
            super(message);
            this.name = 'HttpError';
            this.code = code;
            this.status = status;
            this.responseText = responseText;
            this.responseHeaders = responseHeaders;
        }
    }

    const gmReq = ({ url, method = 'GET', headers = {}, data = null, responseType = undefined, timeout = 12000 }) =>
        new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method, url, headers, data, responseType, timeout,
                onload: r => {
                    if (r.status >= 200 && r.status < 300) {
                        resolve(r);
                    } else {
                        reject(new HttpError(`HTTP ${r.status}`, {
                            code: 'HTTP',
                            status: r.status,
                            responseText: r.responseText || '',
                            responseHeaders: r.responseHeaders || ''
                        }));
                    }
                },
                onerror: () => reject(new HttpError('Network error', { code: 'NETWORK' })),
                ontimeout: () => reject(new HttpError('Timeout', { code: 'TIMEOUT' }))
            });
        });

    function parseJsonSafe(rawText, siteLabel = '接口') {
        try {
            return JSON.parse(rawText || '');
        } catch {
            throw new HttpError(`${siteLabel} 返回非有效 JSON（可能触发站点验证，请先手动访问站点）`, { code: 'BAD_JSON' });
        }
    }

    function describeError(err, siteLabel = '目标站点') {
        if (!err) return `${siteLabel} 请求失败`;
        if (err.code === 'NO_TOKEN') return '未配置 TouchGal Token（点 ⚙ 设置后可智能匹配），已打开搜索页';
        if (err.code === 'BAD_JSON') return err.message || `${siteLabel} 响应格式异常（可能需要完成站点验证）`;
        if (err.status === 401) return `${siteLabel} 认证失败 (401)：Token 无效或已过期，请在 ⚙ 设置更新`;
        if (err.status === 403) return `${siteLabel} 访问受限 (403)：请先手动访问站点完成验证或检查权限`;
        if (err.status === 429) return `${siteLabel} 请求过频 (429)：已触发接口限流，请稍后再试`;
        if (err.code === 'TIMEOUT') return `${siteLabel} 请求超时，请稍后重试`;
        if (err.code === 'NETWORK') return `${siteLabel} 网络连接失败，请检查网络或代理`;
        if (err.status >= 500) return `${siteLabel} 服务暂时异常 (HTTP ${err.status})`;
        return err.message || `${siteLabel} 请求失败`;
    }

    const openTab = (url, active = true) => {
        if (!isValidHttpUrl(url)) return null;
        return typeof GM_openInTab === 'function'
            ? GM_openInTab(url, { active, insert: true })
            : window.open(url, '_blank', 'noopener,noreferrer');
    };

    const sleep = ms => new Promise(r => setTimeout(r, ms));

    function runTouchGalBgTask(targetUrl, act, timeoutMs = 15000) {
        if (typeof GM_openInTab !== 'function') return Promise.resolve({ ok: false, reason: 'no_gm_tab' });
        return new Promise(resolve => {
            const jobId = 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
            const rpcKey = RPC_PREFIX + jobId;
            const sep = targetUrl.includes('#') ? '&' : '#';
            const workerUrl = `${targetUrl}${sep}gp_job=${jobId}&gp_act=${act}`;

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
                clearPendingJob(jobId);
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

            pollTimer = setInterval(() => {
                const val = GM_getValue(rpcKey, null);
                if (val && typeof val === 'object') done(val);
            }, 350);

            failTimer = setTimeout(() => done({ ok: false, reason: 'timeout' }), timeoutMs);

            try {
                const parsedUrl = new URL(targetUrl);
                const pathname = parsedUrl.pathname.replace(/\/$/, '');
                registerPendingJob(jobId, act, pathname, parsedUrl.search || '');
                tabHandle = GM_openInTab(workerUrl, { active: false, insert: true, setParent: true });
            } catch {
                done({ ok: false, reason: 'open_failed' });
            }
        });
    }

    const processedLinks = new WeakSet();
    const btnPayloads = new WeakMap();

    // ==================== 5. 图标、主题自适应与完整样式 ====================
    const makeSvg = (cls, d, sw = '1.4', vb = '0 0 12 12') => {
        const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        s.setAttribute('class', cls);
        s.setAttribute('viewBox', vb);
        s.setAttribute('fill', 'none');
        s.setAttribute('aria-hidden', 'true');
        const paths = Array.isArray(d) ? d : [d];
        for (const pd of paths) {
            const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            p.setAttribute('d', pd);
            p.setAttribute('stroke', 'currentColor');
            p.setAttribute('stroke-width', sw);
            p.setAttribute('stroke-linecap', 'round');
            p.setAttribute('stroke-linejoin', 'round');
            s.appendChild(p);
        }
        return s;
    };
    const SVG_ARROW = makeSvg('gp-ico', 'M3.5 8.5L8.5 3.5M8.5 3.5H4.5M8.5 3.5V7.5', '1.4');
    const SVG_DL = makeSvg('gp-ico', 'M6 2.2V7.8M6 7.8L3.6 5.5M6 7.8L8.4 5.5M2.4 9.8H9.6', '1.35');
    const SVG_PATCH = makeSvg('gp-ico', ['M4.2 2.4h3.6a1.4 1.4 0 0 1 1.4 1.4v1.1a1.1 1.1 0 1 1 0 2.2v1.1a1.4 1.4 0 0 1-1.4 1.4H4.2a1.4 1.4 0 0 1-1.4-1.4V7.1a1.1 1.1 0 1 0 0-2.2V3.8a1.4 1.4 0 0 1 1.4-1.4Z'], '1.2');
    const SVG_GEAR = makeSvg('gp-ico', [
        'M6 4.1a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8Z',
        'M6 1.6v1.1M6 9.3v1.1M1.6 6h1.1M9.3 6h1.1M2.9 2.9l.8.8M8.3 8.3l.8.8M9.1 2.9l-.8.8M3.7 8.3l-.8.8'
    ], '1.25');

    function ensureStyles() {
        if (document.getElementById(ID_STYLE)) return;
        const style = document.createElement('style');
        style.id = ID_STYLE;
        style.textContent = `
            :root {
                --gp-bg: rgba(15, 23, 42, 0.045);
                --gp-bg-h: rgba(15, 23, 42, 0.09);
                --gp-bd: rgba(15, 23, 42, 0.14);
                --gp-bd-h: rgba(15, 23, 42, 0.28);
                --gp-fg: #334155;
                --gp-fg-h: #0f172a;
                --gp-pop-bg: #ffffff;
                --gp-pop-fg: #1e293b;
                --gp-pop-sub: #64748b;
                --gp-pop-bd: rgba(15, 23, 42, 0.14);
                --gp-pop-div: rgba(15, 23, 42, 0.08);
                --gp-pop-h: rgba(15, 23, 42, 0.055);
                --gp-pop-shadow: 0 10px 28px rgba(15, 23, 42, 0.16);
                --gp-tag-bg: rgba(15, 23, 42, 0.065);
                --gp-tag-fg: #475569;
                --gp-off-bg: rgba(245, 158, 11, 0.14);
                --gp-off-fg: #b45309;
                --gp-off-bd: rgba(245, 158, 11, 0.32);
                --gp-off-row: rgba(245, 158, 11, 0.07);
                --gp-off-row-h: rgba(245, 158, 11, 0.13);
                --gp-lang-bg: rgba(236, 72, 153, 0.10);
                --gp-lang-fg: #be185d;
                --gp-plat-bg: rgba(16, 185, 129, 0.11);
                --gp-plat-fg: #047857;
                --gp-comm-bg: rgba(59, 130, 246, 0.10);
                --gp-comm-fg: #1d4ed8;
                --gp-patch-bg: rgba(139, 92, 246, 0.11);
                --gp-patch-fg: #6d28d9;
                --gp-toast-bg: #1e293b;
                --gp-toast-fg: #f8fafc;
                --gp-inp-bg: #f8fafc;
                --gp-inp-bd: rgba(15, 23, 42, 0.18);
                --gp-accent: #2563eb;
                --gp-accent-fg: #ffffff;
                --gp-ok: #059669;
                --gp-err: #dc2626;
                --gp-overlay: rgba(15, 23, 42, 0.48);
            }
            html[${ATTR_THEME}="dark"] {
                --gp-bg: rgba(255, 255, 255, 0.075);
                --gp-bg-h: rgba(255, 255, 255, 0.135);
                --gp-bd: rgba(255, 255, 255, 0.16);
                --gp-bd-h: rgba(255, 255, 255, 0.30);
                --gp-fg: #d0d7de;
                --gp-fg-h: #f8fafc;
                --gp-pop-bg: #1c2128;
                --gp-pop-fg: #e6edf3;
                --gp-pop-sub: #9198a1;
                --gp-pop-bd: rgba(255, 255, 255, 0.16);
                --gp-pop-div: rgba(255, 255, 255, 0.10);
                --gp-pop-h: rgba(255, 255, 255, 0.08);
                --gp-pop-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
                --gp-tag-bg: rgba(255, 255, 255, 0.10);
                --gp-tag-fg: #cbd5e1;
                --gp-off-bg: rgba(251, 191, 36, 0.18);
                --gp-off-fg: #fcd34d;
                --gp-off-bd: rgba(251, 191, 36, 0.36);
                --gp-off-row: rgba(251, 191, 36, 0.09);
                --gp-off-row-h: rgba(251, 191, 36, 0.16);
                --gp-lang-bg: rgba(244, 114, 182, 0.16);
                --gp-lang-fg: #f9a8d4;
                --gp-plat-bg: rgba(52, 211, 153, 0.16);
                --gp-plat-fg: #6ee7b7;
                --gp-comm-bg: rgba(96, 165, 250, 0.16);
                --gp-comm-fg: #93c5fd;
                --gp-patch-bg: rgba(167, 139, 250, 0.18);
                --gp-patch-fg: #c4b5fd;
                --gp-toast-bg: #f1f5f9;
                --gp-toast-fg: #0f172a;
                --gp-inp-bg: #13171d;
                --gp-inp-bd: rgba(255, 255, 255, 0.18);
                --gp-accent: #3b82f6;
                --gp-accent-fg: #ffffff;
                --gp-ok: #34d399;
                --gp-err: #f87171;
                --gp-overlay: rgba(0, 0, 0, 0.65);
            }

            .${CLS_BAR} {
                display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
                margin: 8px 0 10px; padding: 0; line-height: 1; width: 100%;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            }
            .${CLS_DL_BAR} { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 8px 0; }
            .gp-sep { width: 1px; height: 14px; background: var(--gp-bd); margin: 0 2px; flex-shrink: 0; }
            .${CLS_MINI_GROUP} { display: inline-flex; align-items: center; gap: 4px; margin-left: 7px; vertical-align: 1px; }

            .${CLS_BTN}, .${CLS_MINI} {
                box-sizing: border-box; display: inline-flex; align-items: center;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                font-weight: 500; line-height: 1; text-decoration: none; cursor: pointer; user-select: none;
                background: var(--gp-bg); border: 1px solid var(--gp-bd); color: var(--gp-fg);
                transition: background-color 0.14s, border-color 0.14s, color 0.14s, opacity 0.14s;
            }
            .${CLS_BTN} { gap: 5px; height: 26px; padding: 0 9px; border-radius: 6px; font-size: 12px; }
            .${CLS_BTN}.is-icon { padding: 0 7px; }
            .${CLS_MINI} { gap: 3px; height: 20px; padding: 0 6px; border-radius: 4px; font-size: 11px; opacity: 0.85; }
            .${CLS_MINI}:hover { opacity: 1; }
            .${CLS_BTN}:visited, .${CLS_MINI}:visited { color: var(--gp-fg); }
            .${CLS_BTN}:hover, .${CLS_MINI}:hover {
                background: var(--gp-hbg, var(--gp-bg-h)); border-color: var(--gp-hbd, var(--gp-bd-h));
                color: var(--gp-hfg, var(--gp-fg-h)); text-decoration: none; z-index: 1;
            }

            .gp-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; background: var(--gp-dot, #94a3b8); opacity: 0.85; }
            .${CLS_MINI} .gp-dot { width: 5px; height: 5px; }
            .gp-ico { width: 11px; height: 11px; flex-shrink: 0; opacity: 0.65; transition: opacity 0.14s, transform 0.14s; }
            .${CLS_MINI} .gp-ico { width: 9px; height: 9px; }
            .${CLS_BTN}:hover .gp-dot, .${CLS_MINI}:hover .gp-dot { opacity: 1; }
            .${CLS_BTN}:hover .gp-ico, .${CLS_MINI}:hover .gp-ico { opacity: 0.95; }

            .gp-loading { opacity: 0.55; pointer-events: none; }
            .gp-loading .gp-dot, .gp-loading .gp-ico { animation: gp-pulse 0.75s ease-in-out infinite; }
            @keyframes gp-pulse { 0%, 100% { opacity: 0.3; } 50% { opacity: 1; } }

            [data-gp-t="kungal"]   { --gp-dot: #3b82f6; --gp-hbg: rgba(59,130,246,0.12); --gp-hbd: rgba(59,130,246,0.38); }
            [data-gp-t="touchgal"] { --gp-dot: #f59e0b; --gp-hbg: rgba(245,158,11,0.12); --gp-hbd: rgba(245,158,11,0.40); }
            [data-gp-t="2dfan"]    { --gp-dot: #10b981; --gp-hbg: rgba(16,185,129,0.12); --gp-hbd: rgba(16,185,129,0.38); }
            [data-gp-t="vndb"]     { --gp-dot: #6366f1; --gp-hbg: rgba(99,102,241,0.12); --gp-hbd: rgba(99,102,241,0.38); }
            [data-gp-t="bangumi"]  { --gp-dot: #f43f5e; --gp-hbg: rgba(244,63,94,0.12);  --gp-hbd: rgba(244,63,94,0.38); }
            [data-gp-t="hitomi"]   { --gp-dot: #ec4899; --gp-hbg: rgba(236,72,153,0.12); --gp-hbd: rgba(236,72,153,0.38); }
            [data-gp-t="steam"]    { --gp-dot: #0ea5e9; --gp-hbg: rgba(14,165,233,0.12); --gp-hbd: rgba(14,165,233,0.38); }
            [data-gp-t="download"] { --gp-dot: #f59e0b; --gp-hbg: rgba(245,158,11,0.14); --gp-hbd: rgba(245,158,11,0.42); }
            [data-gp-t="patch"]    { --gp-dot: #8b5cf6; --gp-hbg: rgba(139,92,246,0.13); --gp-hbd: rgba(139,92,246,0.40); }
            [data-gp-t="settings"] { --gp-hbg: var(--gp-bg-h); --gp-hbd: var(--gp-bd-h); }

            .gp-copyable { cursor: pointer; transition: opacity 0.14s; }
            .gp-copyable:hover { opacity: 0.86; }

            #${ID_POP} {
                box-sizing: border-box; position: fixed; z-index: 2147483645;
                min-width: min(300px, calc(100vw - 24px)); max-width: min(460px, calc(100vw - 24px)); max-height: 460px;
                overflow-y: auto; padding: 6px; border-radius: 9px; font-size: 12px; line-height: 1.45;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
                background: var(--gp-pop-bg); color: var(--gp-pop-fg);
                border: 1px solid var(--gp-pop-bd); box-shadow: var(--gp-pop-shadow);
            }
            #${ID_POP} * { box-sizing: border-box; }
            .gp-pop-hd {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                padding: 4px 6px 7px; margin-bottom: 4px; font-size: 11px;
                color: var(--gp-pop-sub); border-bottom: 1px solid var(--gp-pop-div);
            }
            .gp-pop-hd-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--gp-pop-fg); }
            .gp-pop-sec {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                padding: 6px 8px 3px; font-size: 11px; font-weight: 600; color: var(--gp-pop-sub);
            }
            .gp-pop-sec a { color: var(--gp-pop-sub); text-decoration: none; font-weight: 500; }
            .gp-pop-sec a:hover { color: var(--gp-pop-fg); text-decoration: underline; }
            .gp-pop-row {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                width: 100%; border: 0; background: transparent; font: inherit; text-align: left;
                padding: 6px 8px; border-radius: 6px; text-decoration: none;
                color: var(--gp-pop-fg); cursor: pointer; transition: background-color 0.12s;
            }
            .gp-pop-row:visited { color: var(--gp-pop-fg); }
            .gp-pop-row:hover { background: var(--gp-pop-h); text-decoration: none; }
            .gp-pop-row.is-off { background: var(--gp-off-row); }
            .gp-pop-row.is-off:hover { background: var(--gp-off-row-h); }
            .gp-pop-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
            .gp-pop-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--gp-pop-fg); }
            .gp-pop-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
            .gp-pop-empty { padding: 6px 8px; font-size: 11.5px; color: var(--gp-pop-sub); }
            .gp-pop-toggle {
                width: 100%; display: flex; align-items: center; justify-content: space-between;
                padding: 6px 8px; margin-top: 4px; border: 0; border-radius: 6px;
                background: transparent; color: var(--gp-pop-sub); font-size: 11.5px; font-weight: 500;
                cursor: pointer; text-align: left; transition: background-color 0.12s, color 0.12s;
            }
            .gp-pop-toggle:hover { background: var(--gp-pop-h); color: var(--gp-pop-fg); }

            .gp-tag {
                display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 4px;
                font-size: 10px; font-weight: 500; line-height: 1.4; flex-shrink: 0;
                background: var(--gp-tag-bg); color: var(--gp-tag-fg);
            }
            .gp-tag.t-off { background: var(--gp-off-bg); color: var(--gp-off-fg); border: 1px solid var(--gp-off-bd); }
            .gp-tag.t-lang { background: var(--gp-lang-bg); color: var(--gp-lang-fg); }
            .gp-tag.t-plat { background: var(--gp-plat-bg); color: var(--gp-plat-fg); }
            .gp-tag.t-comm { background: var(--gp-comm-bg); color: var(--gp-comm-fg); }
            .gp-tag.t-patch { background: var(--gp-patch-bg); color: var(--gp-patch-fg); }

            .gp-pop-ext {
                flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center;
                width: 22px; height: 22px; border-radius: 4px; color: var(--gp-pop-sub);
                text-decoration: none; opacity: 0.72; transition: background-color 0.12s, opacity 0.12s;
            }
            .gp-pop-ext:hover { opacity: 1; background: var(--gp-pop-h); color: var(--gp-pop-fg); }
            .gp-pop-ft { margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--gp-pop-div); }
            .gp-pop-sub { color: var(--gp-pop-sub); font-size: 11px; }

            #${ID_MODAL} {
                position: fixed; inset: 0; z-index: 2147483646;
                display: flex; align-items: center; justify-content: center; padding: 16px;
                background: var(--gp-overlay); backdrop-filter: blur(2px);
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            }
            #${ID_MODAL} * { box-sizing: border-box; }
            .gp-md-card {
                width: 100%; max-width: 500px; max-height: 88vh; overflow-y: auto;
                background: var(--gp-pop-bg); color: var(--gp-pop-fg);
                border: 1px solid var(--gp-pop-bd); border-radius: 12px;
                box-shadow: var(--gp-pop-shadow); padding: 16px 18px;
                font-size: 12.5px; line-height: 1.5;
            }
            .gp-md-hd {
                display: flex; align-items: center; justify-content: space-between;
                padding-bottom: 10px; margin-bottom: 12px; border-bottom: 1px solid var(--gp-pop-div);
            }
            .gp-md-title { font-size: 14.5px; font-weight: 700; color: var(--gp-pop-fg); margin: 0; }
            .gp-md-close {
                border: 0; background: transparent; color: var(--gp-pop-sub); font-size: 18px;
                line-height: 1; width: 28px; height: 28px; border-radius: 6px; cursor: pointer;
                display: inline-flex; align-items: center; justify-content: center;
            }
            .gp-md-close:hover { background: var(--gp-pop-h); color: var(--gp-pop-fg); }
            .gp-md-sec { padding: 10px 0; border-bottom: 1px solid var(--gp-pop-div); }
            .gp-md-sec:last-child { border-bottom: 0; padding-bottom: 2px; }
            .gp-md-sec-t { font-size: 12.5px; font-weight: 600; color: var(--gp-pop-fg); margin: 0 0 8px; display: flex; align-items: center; justify-content: space-between; }
            .gp-md-sec-t a { font-size: 11px; font-weight: 500; color: var(--gp-accent); text-decoration: none; }
            .gp-md-sec-t a:hover { text-decoration: underline; }
            .gp-md-row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
            .gp-md-row:last-child { margin-bottom: 0; }
            .gp-md-inp {
                flex: 1; min-width: 0; height: 32px; padding: 0 10px; border-radius: 6px;
                border: 1px solid var(--gp-inp-bd); background: var(--gp-inp-bg); color: var(--gp-pop-fg);
                font-size: 12px; outline: none;
            }
            .gp-md-inp:focus { border-color: var(--gp-accent); }
            .gp-md-btn {
                height: 32px; padding: 0 11px; border-radius: 6px; font-size: 12px; font-weight: 500;
                border: 1px solid var(--gp-bd); background: var(--gp-bg); color: var(--gp-pop-fg);
                cursor: pointer; white-space: nowrap; transition: background-color 0.12s, border-color 0.12s;
            }
            .gp-md-btn:hover { background: var(--gp-bg-h); border-color: var(--gp-bd-h); }
            .gp-md-btn.is-pri { background: var(--gp-accent); border-color: var(--gp-accent); color: var(--gp-accent-fg); }
            .gp-md-btn.is-pri:hover { opacity: 0.92; }
            .gp-md-btn.is-active { background: var(--gp-comm-bg); border-color: var(--gp-accent); color: var(--gp-accent); }
            .gp-md-seg { display: flex; gap: 6px; margin-bottom: 8px; }
            .gp-md-seg .gp-md-btn { flex: 1; height: 28px; font-size: 11.5px; }
            .gp-md-chk {
                display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
                user-select: none; color: var(--gp-pop-fg); font-size: 12px;
            }
            .gp-md-chk input { margin: 0; cursor: pointer; accent-color: var(--gp-accent); }
            .gp-md-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 6px; }
            .gp-md-hint { font-size: 11px; color: var(--gp-pop-sub); margin-top: 4px; }
            .gp-md-status { font-size: 11.5px; margin-top: 6px; min-height: 16px; }
            .gp-md-status.is-ok { color: var(--gp-ok); }
            .gp-md-status.is-err { color: var(--gp-err); }
            .gp-md-status.is-sub { color: var(--gp-pop-sub); }

            #${ID_TOAST} {
                position: fixed; z-index: 2147483647; pointer-events: none; padding: 6px 12px; border-radius: 6px;
                max-width: min(460px, 90vw); text-align: center;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
                font-size: 12px; font-weight: 500; line-height: 1.4;
                background: var(--gp-toast-bg); color: var(--gp-toast-fg);
                box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
                opacity: 0; transform: translate(-50%, -6px); transition: opacity 0.15s, transform 0.15s;
            }
            #${ID_TOAST}.is-on { opacity: 1; transform: translate(-50%, -12px); }
        `;
        document.head.appendChild(style);
        initThemeSyncOnce();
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
        if (attrs.includes('dark') || root.classList.contains('dark') || root.classList.contains('dark-theme') || body?.classList.contains('dark')) {
            return true;
        }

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

    let themeInitialized = false;
    let themeSyncTimer = 0;
    let observedBody = null;
    let themeObs = null;

    function scheduleThemeSync() {
        if (!themeInitialized) return;
        clearTimeout(themeSyncTimer);
        themeSyncTimer = setTimeout(() => {
            themeSyncTimer = 0;
            syncTheme();
        }, 80);
    }

    function observeTheme(force = false) {
        if (!themeInitialized) return;
        if (!force && themeObs && observedBody === document.body) return;
        if (!themeObs) themeObs = new MutationObserver(scheduleThemeSync);
        themeObs.disconnect();
        observedBody = document.body || null;
        if (document.documentElement) {
            themeObs.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['class', 'data-theme', 'data-bs-theme', 'data-color-mode', 'data-darkreader-scheme', 'data-darkreader-mode', 'style']
            });
        }
        if (observedBody) {
            themeObs.observe(observedBody, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
        }
    }

    function initThemeSyncOnce() {
        if (themeInitialized) return;
        themeInitialized = true;
        syncTheme();
        observeTheme(true);
    }

    // ==================== 6. 文本处理、文件名提取与 Tag 分类 ====================
    const cleanText = t => (t || '')
        .normalize('NFKC')
        .replace(/[【】《》\(\)\[\]「」『』“”"~～:：\-_|｜]/g, ' ')
        .replace(/([\u4E00-\u9FFF\u3040-\u30FF])([a-zA-Z0-9])/g, '$1 $2')
        .replace(/([a-zA-Z0-9])([\u4E00-\u9FFF\u3040-\u30FF])/g, '$1 $2')
        .replace(/\s+/g, ' ')
        .trim();

    function buildBigrams(s) {
        const set = new Set();
        for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
        if (!set.size) set.add(s);
        return set;
    }

    function simPrepped(a, setA, b, setB) {
        if (a === b) return 1;
        let inter = 0;
        if (setA.size <= setB.size) {
            setA.forEach(x => { if (setB.has(x)) inter++; });
        } else {
            setB.forEach(x => { if (setA.has(x)) inter++; });
        }
        const dice = (2 * inter) / (setA.size + setB.size);
        const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
        return (b.startsWith(a) || a.startsWith(b)) && ratio >= 0.78 ? Math.max(dice, 0.86 * ratio + 0.08) : dice;
    }

    function similarity(aRaw, bRaw) {
        const a = normKey(aRaw);
        const b = normKey(bRaw);
        if (!a || !b) return 0;
        if (a === b) return 1;
        return simPrepped(a, buildBigrams(a), b, buildBigrams(b));
    }

    function bestSim(qs, names) {
        const qNorms = [];
        const qSeen = new Set();
        for (const q of qs) {
            const n = normKey(q);
            if (n && !qSeen.has(n)) {
                qSeen.add(n);
                qNorms.push(n);
            }
        }
        if (!qNorms.length) return 0;
        const nNorms = [];
        const nSeen = new Set();
        for (const name of names) {
            const n = normKey(name);
            if (!n || nSeen.has(n)) continue;
            if (qSeen.has(n)) return 1;
            nSeen.add(n);
            nNorms.push(n);
        }
        if (!nNorms.length) return 0;
        const qSets = qNorms.map(buildBigrams);
        const nSets = nNorms.map(buildBigrams);
        let best = 0;
        for (let i = 0; i < qNorms.length; i++) {
            const a = qNorms[i];
            const setA = qSets[i];
            for (let j = 0; j < nNorms.length; j++) {
                const s = simPrepped(a, setA, nNorms[j], nSets[j]);
                if (s > best) best = s;
            }
        }
        return best;
    }

    const formatSize = bytes => {
        if (!bytes || bytes <= 0) return '';
        if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GB`;
        if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
        if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
        return `${bytes} B`;
    };

    function sanitizeFilename(name) {
        let out = String(name || '')
            .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
            .replace(/\s+/g, ' ')
            .replace(/^\.+/, '')
            .replace(/[. ]+$/, '')
            .trim();
        if (WIN_RESERVED_NAME_RE.test(out)) out = `_${out}`;
        return out;
    }

    function sanitizeDirSegment(title) {
        let out = String(title || '')
            .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/^[. ]+/, '')
            .replace(/[. ]+$/, '')
            .trim()
            .slice(0, 80)
            .replace(/[. ]+$/, '');
        if (!out) return '';
        if (WIN_RESERVED_NAME_RE.test(out)) out = `_${out}`;
        return out;
    }

    function buildRpcDir(baseDir, workTitle) {
        const base = String(baseDir || '').trim();
        if (!base) return '';
        const seg = sanitizeDirSegment(workTitle);
        if (!seg) return base;
        const sep = base.includes('\\')
            ? '\\'
            : base.includes('/')
                ? '/'
                : /^[a-zA-Z]:/.test(base)
                    ? '\\'
                    : '/';
        const trimmedBase = base.replace(/[\\/]+$/, '');
        return `${trimmedBase}${sep}${seg}`;
    }

    function extractFilenameFromUrl(urlStr) {
        try {
            const u = new URL(urlStr);
            const disp =
                u.searchParams.get('response-content-disposition') ||
                u.searchParams.get('content-disposition') ||
                u.searchParams.get('rscd') || '';
            if (disp) {
                const star = /filename\*\s*=\s*(?:UTF-8|utf-8)?''([^;\r\n]+)/i.exec(disp);
                if (star?.[1]) {
                    try {
                        const dec = sanitizeFilename(decodeURIComponent(star[1].replace(/^["']|["']$/g, '')));
                        if (dec) return dec;
                    } catch { /* ignore */ }
                }
                const plain = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\r\n]+)/i.exec(disp);
                const rawPlain = (plain?.[1] || plain?.[2] || '').trim();
                if (rawPlain) {
                    let dec = rawPlain;
                    try { dec = decodeURIComponent(rawPlain); } catch { /* ignore */ }
                    dec = sanitizeFilename(dec);
                    if (dec) return dec;
                }
            }
            for (const key of ['filename', 'file', 'name', 'attname']) {
                const v = u.searchParams.get(key);
                if (v && /\.[a-z0-9]{1,8}$/i.test(v)) {
                    const dec = sanitizeFilename(v);
                    if (dec) return dec;
                }
            }
            const seg = u.pathname.split('/').filter(Boolean).pop() || '';
            if (seg) {
                let dec = seg;
                try { dec = decodeURIComponent(seg); } catch { /* ignore */ }
                dec = sanitizeFilename(dec);
                // 仅在看起来像带扩展名的真实文件名时返回，否则让下载器按服务端响应头命名
                if (dec && /\.[a-z0-9]{1,8}$/i.test(dec)) return dec;
            }
        } catch { /* ignore */ }
        return '';
    }

    const LANG_TAG_RE = /^(?:简中|繁中|简体中文|繁体中文|中文|官中|汉化|精翻|机翻|AI翻译|日文|日语|生肉|英文|英语|多语言|双语|Japanese|English|Chinese)$/i;
    const PLAT_TAG_RE = /^(?:Windows|Win|PC|电脑版|安卓|Android|手机版|iOS|苹果|Mac|macOS|Linux|KRKR|Kirikiri|KR|TY|Tyranor|模拟器|Ons|Switch|PSV|Steam|硬盘版|直装)$/i;

    function classifyTag(label) {
        if (LANG_TAG_RE.test(label) || /中文|汉化|简中|繁中|日文|日语|生肉|机翻|AI翻译|英文/.test(label)) return 'lang';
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
        return list.sort((a, b) => (order[a.kind] ?? 3) - (order[b.kind] ?? 3));
    }

    // ==================== 7. NextMoe 精准元数据 & 各站智能解析器 ====================
    function splitAliasParts(raw) {
        return String(raw || '')
            .split(/\s*(?:\/|／|\||｜|、|\r?\n)\s*/)
            .map(s => s.trim())
            .filter(s => s.length >= 2);
    }

    function buildFallbackQueries(q, aliases = [], { maxExtra = 3, includeShort = false, shortRe = null } = {}) {
        const out = [];
        const seen = new Set();
        const push = raw => {
            const c = cleanText(raw);
            const nk = normKey(c);
            if (!c || !nk || seen.has(nk)) return false;
            seen.add(nk);
            out.push(c);
            return true;
        };
        push(q);
        if (includeShort && q) {
            const shortQ = shortRe
                ? (q.split(shortRe)[0]?.trim() || '')
                : (q.includes(' ') ? q.split(' ')[0] : '');
            if (shortQ.length >= 3) push(shortQ);
        }
        let extra = 0;
        for (const a of aliases) {
            if (extra >= maxExtra) break;
            if (push(a)) extra++;
        }
        return out;
    }

    async function searchWithFallback(fetchFn, q, aliases = [], opts = {}) {
        const queries = buildFallbackQueries(q, aliases, opts);
        for (const kw of queries) {
            const items = await fetchFn(kw);
            if (items.length) return items;
        }
        return [];
    }

    async function fetchNextMoeWork(workId) {
        if (!workId) return null;
        const cached = cacheGet('nm_work', workId);
        if (cached) return cached;
        return withInFlight(`nm_work:${workId}`, async () => {
            const cachedAgain = cacheGet('nm_work', workId);
            if (cachedAgain) return cachedAgain;
            const res = await gmReq({
                url: `${NEXTMOE_API}/${encodeURIComponent(workId)}?include=titles`,
                headers: { Accept: 'application/json' },
                timeout: 10000
            });
            const w = parseJsonSafe(res.responseText, 'KunGal');
            if (!w?.id) return null;
            const loc = w.localized || {};
            const titles = Array.isArray(w.titles) ? w.titles : [];
            const jaTitle =
                loc.ja?.value ||
                loc['ja-JP']?.value ||
                titles.find(t => /^ja/i.test(t?.lang || '') && t?.title)?.title ||
                (w.olang === 'ja' ? w.display_name : '') || '';

            const aliasSet = new Set();
            const addAlias = v => {
                if (!v || typeof v !== 'string') return;
                const s = v.trim();
                if (s.length >= 2) aliasSet.add(s);
                for (const part of splitAliasParts(s)) aliasSet.add(part);
            };
            addAlias(w.display_name);
            addAlias(w.latin);
            Object.values(loc).forEach(x => addAlias(x?.value));
            titles.forEach(t => { addAlias(t?.title); addAlias(t?.latin); });

            const info = {
                id: String(w.id),
                jaTitle: jaTitle.trim(),
                zhTitle: (loc['zh-Hans']?.value || loc['zh-Hant']?.value || '').trim(),
                enTitle: (loc.en?.value || w.latin || '').trim(),
                aliases: [...aliasSet]
            };
            cacheSet('nm_work', workId, info);
            return info;
        });
    }

    const NM_LINKS_NEG_TTL = 5 * 60 * 1000;
    async function fetchNextMoeLinks(workId) {
        if (!workId) return null;
        const cached = cacheGet('nm_links', workId);
        if (cached) return cached;
        const negTs = nmLinksNegCache.get(workId);
        if (negTs && Date.now() - negTs < NM_LINKS_NEG_TTL) return {};
        return withInFlight(`nm_links:${workId}`, async () => {
            const cachedAgain = cacheGet('nm_links', workId);
            if (cachedAgain) return cachedAgain;
            const res = await gmReq({
                url: `${NEXTMOE_API}/${encodeURIComponent(workId)}/links`,
                headers: { Accept: 'application/json' },
                timeout: 10000
            });
            const items = parseJsonSafe(res.responseText, 'KunGal')?.items || [];
            const map = {};
            // 优先记录 is_identity 为 true 的精确跨站链接
            const sorted = [...items].sort((a, b) => Number(Boolean(b?.is_identity)) - Number(Boolean(a?.is_identity)));
            for (const it of sorted) {
                const src = String(it?.source || '').toLowerCase();
                if (!src || !it?.url || map[src]) continue;
                if (/^https?:\/\//i.test(it.url)) map[src] = it.url;
            }
            if (Object.keys(map).length) {
                nmLinksNegCache.delete(workId);
                cacheSet('nm_links', workId, map);
            } else {
                nmLinksNegCache.set(workId, Date.now());
            }
            return map;
        });
    }

    async function resolveKunGal(q, aliases = []) {
        const fetchKun = async kw => {
            const res = await gmReq({
                url: `${NEXTMOE_API}?q=${encodeURIComponent(kw)}&limit=12&include=titles&nsfw=true`,
                headers: { Accept: 'application/json' }
            });
            return (parseJsonSafe(res.responseText, 'KunGal')?.items || []).filter(w => w?.id && ['galgame', 'doujin_game'].includes(w.medium));
        };
        const items = await searchWithFallback(fetchKun, q, aliases, { maxExtra: 3 });
        const pool = [q, ...aliases].filter(Boolean);
        return items
            .map(w => {
                const loc = w.localized || {};
                const rawTitles = Array.isArray(w.titles) ? w.titles : [];
                const extraTitles = rawTitles.flatMap(t => [t?.title, t?.latin]);
                const names = [
                    w.display_name, loc.ja?.value, loc['ja-JP']?.value,
                    loc['zh-Hans']?.value, loc['zh-Hant']?.value, loc.en?.value, w.latin,
                    ...extraTitles
                ].flatMap(v => (v ? [v, ...splitAliasParts(v)] : []));
                const uniqAliases = [...new Set(names.map(v => String(v || '').trim()).filter(s => s.length >= 2))];
                const title = loc['zh-Hans']?.value || w.display_name || String(w.id);
                const jaTitle = (
                    loc.ja?.value ||
                    loc['ja-JP']?.value ||
                    rawTitles.find(t => /^ja/i.test(t?.lang || '') && t?.title)?.title ||
                    (w.olang === 'ja' ? w.display_name : '') || ''
                ).trim();
                return {
                    id: String(w.id),
                    title,
                    subtitle: jaTitle && jaTitle !== title ? jaTitle : '',
                    jaTitle,
                    aliases: uniqAliases,
                    url: `https://www.kungal.com/galgame/${w.id}`,
                    score: bestSim(pool, names),
                    uniqueHit: items.length === 1
                };
            })
            .sort((a, b) => b.score - a.score);
    }

    async function resolveTouchGal(q, extraAliases = []) {
        const token = getToken();
        if (!token) throw new HttpError('TouchGal API Token 未配置', { code: 'NO_TOKEN' });

        const fetchQ = async kw => {
            const res = await gmReq({
                url: `${TG_API}/games/search?keyword=${encodeURIComponent(kw)}&allowNsfw=true`,
                headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
            });
            return parseJsonSafe(res.responseText, 'TouchGal')?.data?.items || [];
        };

        const items = await searchWithFallback(fetchQ, q, extraAliases, { maxExtra: 3, includeShort: true });
        const pool = [q, ...extraAliases].filter(Boolean);
        const valid = items.filter(i => i && isValidTgWorkId(i.uniqueId) && i.name);
        return valid
            .map(i => ({
                id: i.uniqueId,
                title: i.name,
                url: `${TG_ORIGIN}/${i.uniqueId}`,
                score: bestSim(pool, [i.name, ...(Array.isArray(i.aliases) ? i.aliases : [])]),
                uniqueHit: valid.length === 1
            }))
            .sort((a, b) => b.score - a.score);
    }

    async function resolve2DFan(q, aliases = []) {
        const pool = [q, ...aliases].filter(Boolean);
        const search2d = async kw => {
            const res = await gmReq({ url: `${DF_ORIGIN}/search?keyword=${encodeURIComponent(kw)}` });
            const doc = parseHtmlDoc(res.responseText);
            const scope = doc.querySelector('main') || doc;
            const seen = new Set();
            const list = [];
            const cardAnchors = [...scope.querySelectorAll('.subject-card-title a[href*="/subjects/"]')];
            const anchors = cardAnchors.length ? cardAnchors : [...scope.querySelectorAll('a[href*="/subjects/"]')];
            for (const a of anchors) {
                if (a.querySelector('img, svg, picture')) continue;
                if (a.closest?.('aside, header, nav, footer, .nexus-right-sidebar, .sidebar-section, .ranking-list')) continue;
                let u;
                try { u = new URL(a.getAttribute('href'), DF_ORIGIN); } catch { continue; }
                if (u.hash) continue;
                const m = SUBJECT_ID_RE.exec(u.pathname);
                if (!m || seen.has(m[1])) continue;
                const title = a.textContent.replace(/\s+/g, ' ').trim();
                const minLen = cardAnchors.length ? 1 : 2;
                if (title.length < minLen || IGNORE_TXT_RE.test(title)) continue;
                seen.add(m[1]);
                const card = a.closest?.('.subject-card, li, article');
                const subText = card?.querySelector?.('.subject-card-aka, .subject-aka, .subject-card-subtitle, .subject-card-meta')?.textContent?.trim() || '';
                const candTitles = [title, ...splitAliasParts(subText)].filter(Boolean);
                list.push({ id: m[1], title, url: `${DF_ORIGIN}/subjects/${m[1]}`, score: bestSim(pool, candTitles) });
            }
            return list;
        };

        const merged = new Map();
        let bestScore = 0;
        const mergeList = list => {
            for (const x of list) {
                const prev = merged.get(x.id);
                if (!prev || x.score > prev.score) {
                    merged.set(x.id, x);
                    if (x.score > bestScore) bestScore = x.score;
                }
            }
        };

        const tried = new Set();
        const tryKw = async raw => {
            const c = cleanText(raw);
            const nk = normKey(c);
            if (!c || !nk || tried.has(nk)) return false;
            tried.add(nk);
            mergeList(await search2d(c));
            return true;
        };

        await tryKw(q);
        // 若完整日文标题（含副标题/空格）无结果，尝试取主标题前半段再查一次
        if (!merged.size) {
            const shortQ = q.split(/\s*[～〜\-－:：—]\s*|\s+/)[0]?.trim() || '';
            if (shortQ.length >= 3) await tryKw(shortQ);
        }
        if ((!merged.size || bestScore < 0.65) && aliases.length) {
            let extra = 0;
            for (const a of aliases) {
                if (extra >= 3) break;
                if (await tryKw(a)) {
                    extra++;
                    if (bestScore >= 0.85) break;
                }
            }
        }
        const out = [...merged.values()].sort((a, b) => b.score - a.score);
        if (out.length === 1) out[0].uniqueHit = true;
        return out;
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
                    sort: 'searchrank',
                    results: 10
                })
            });
            return (parseJsonSafe(res.responseText, 'VNDB')?.results || []).filter(i => i?.id);
        };
        const items = await searchWithFallback(fetchV, q, aliases, { maxExtra: 3 });
        const pool = [q, ...aliases].filter(Boolean);
        return items
            .map(i => {
                const names = [i.title, i.alttitle, ...(i.titles || []).flatMap(t => [t?.title, t?.latin]), ...(i.aliases || [])].filter(Boolean);
                return {
                    id: i.id,
                    title: i.alttitle || i.title || i.id,
                    subtitle: i.alttitle && i.title && i.alttitle !== i.title ? i.title : '',
                    url: `https://vndb.org/${i.id}`,
                    score: bestSim(pool, names),
                    uniqueHit: items.length === 1
                };
            })
            .sort((a, b) => b.score - a.score);
    }

    async function resolveBangumi(q, aliases = []) {
        const fetchBgm = async kw => {
            const res = await gmReq({
                url: 'https://api.bgm.tv/v0/search/subjects?limit=10',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'User-Agent': 'Nonexistentx/GalPortal/1.0.1'
                },
                data: JSON.stringify({ keyword: kw, filter: { type: [4] } })
            });
            return (parseJsonSafe(res.responseText, 'Bangumi')?.data || []).filter(i => i?.id);
        };
        const items = await searchWithFallback(fetchBgm, q, aliases, { maxExtra: 3 });
        const pool = [q, ...aliases].filter(Boolean);
        return items
            .map(i => {
                const title = i.name_cn || i.name || String(i.id);
                const names = [i.name, i.name_cn].filter(Boolean);
                return {
                    id: String(i.id),
                    title,
                    subtitle: i.name && i.name !== title ? i.name : (i.date || ''),
                    url: `https://bgm.tv/subject/${i.id}`,
                    score: bestSim(pool, names),
                    uniqueHit: items.length === 1
                };
            })
            .sort((a, b) => b.score - a.score);
    }

    async function resolveSteam(q, aliases = []) {
        const fetchSteam = async kw => {
            const res = await gmReq({
                url: `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(kw)}&l=schinese&cc=CN`,
                headers: { Accept: 'application/json' }
            });
            return (parseJsonSafe(res.responseText, 'Steam')?.items || []).filter(i => i?.id && i?.name);
        };
        // Steam 商店对英文/拉丁名与中文名检索命中率更高，优先尝试非假名候选再回退原文（按 normKey 去重并限制上限）
        const uniq = [];
        const seen = new Set();
        for (const raw of [q, ...aliases]) {
            const c = cleanText(raw);
            const nk = normKey(c);
            if (!c || !nk || seen.has(nk)) continue;
            seen.add(nk);
            uniq.push(c);
        }
        const ordered = [
            ...uniq.filter(s => /^[A-Za-z0-9\s.'!&:-]+$/.test(s)),
            ...uniq.filter(s => !/^[A-Za-z0-9\s.'!&:-]+$/.test(s) && !KANA_RE.test(s)),
            ...uniq.filter(s => KANA_RE.test(s))
        ].slice(0, 4);
        const pool = [q, ...aliases].filter(Boolean);
        const merged = new Map();
        let bestScore = 0;
        for (const cand of ordered) {
            const items = await fetchSteam(cand);
            for (const i of items) {
                const entry = {
                    id: String(i.id),
                    title: i.name,
                    url: `https://store.steampowered.com/app/${i.id}`,
                    score: bestSim(pool, [i.name]),
                    uniqueHit: false
                };
                const prev = merged.get(entry.id);
                if (!prev || entry.score > prev.score) {
                    merged.set(entry.id, entry);
                    if (entry.score > bestScore) bestScore = entry.score;
                }
            }
            if (bestScore >= 0.72) break;
        }
        const out = [...merged.values()].sort((a, b) => b.score - a.score);
        if (out.length === 1) out[0].uniqueHit = true;
        return out;
    }

    // Hitomi B+ 树索引检索
    let hitomiVerCache = { ver: '', ts: 0 };
    const HITOMI_NODE_CACHE_MAX = 200;

    async function getHitomiVersion() {
        if (hitomiVerCache.ver && Date.now() - hitomiVerCache.ts < 600000) return hitomiVerCache.ver;
        return withInFlight('ht_ver', async () => {
            if (hitomiVerCache.ver && Date.now() - hitomiVerCache.ts < 600000) return hitomiVerCache.ver;
            const r = await gmReq({ url: `${HITOMI_LTN}/galleriesindex/version`, timeout: 8000 });
            const ver = (r.responseText || '').trim();
            if (!ver) throw new Error('Hitomi 索引版本获取为空');
            hitomiVerCache = { ver, ts: Date.now() };
            return ver;
        });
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
        if (hitomiNodeCacheVer !== ver) {
            hitomiNodeCache.clear();
            hitomiNodeCacheVer = ver;
        }
        const key = String(addr);
        if (hitomiNodeCache.has(key)) return hitomiNodeCache.get(key);
        return withInFlight(`ht_node:${ver}:${key}`, async () => {
            if (hitomiNodeCacheVer === ver && hitomiNodeCache.has(key)) return hitomiNodeCache.get(key);
            const r = await gmReq({
                url: `${HITOMI_LTN}/galleriesindex/galleries.${ver}.index`,
                headers: { Range: `bytes=${addr}-${addr + 463n}` },
                responseType: 'arraybuffer',
                timeout: 8000
            });
            const buf = r.response;
            if (!buf || buf.byteLength < 8) return null;
            const view = new DataView(buf);
            const keys = [];
            const datas = [];
            const subnodes = [];
            const keyCount = view.getInt32(0);
            if (keyCount < 0 || keyCount > 64) return null;
            let off = 4;
            for (let i = 0; i < keyCount; i++) {
                if (off + 4 > buf.byteLength) return null;
                const ks = view.getInt32(off);
                off += 4;
                if (ks < 1 || ks > 31 || off + ks > buf.byteLength) return null;
                keys.push(new Uint8Array(buf, off, ks));
                off += ks;
            }
            if (off + 4 > buf.byteLength) return null;
            const dataCount = view.getInt32(off);
            off += 4;
            if (dataCount < 0 || dataCount > 64 || off + dataCount * 12 + 17 * 8 > buf.byteLength) return null;
            for (let i = 0; i < dataCount; i++) {
                datas.push([view.getBigUint64(off), view.getInt32(off + 8)]);
                off += 12;
            }
            for (let i = 0; i < 17; i++) {
                subnodes.push(view.getBigUint64(off));
                off += 8;
            }
            const node = { keys, datas, subnodes };
            if (hitomiNodeCacheVer === ver) {
                if (hitomiNodeCache.size >= HITOMI_NODE_CACHE_MAX) {
                    const firstKey = hitomiNodeCache.keys().next().value;
                    if (firstKey !== undefined) hitomiNodeCache.delete(firstKey);
                }
                hitomiNodeCache.set(key, node);
            }
            return node;
        });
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
        if (!subAddr) return null;
        const sub = await hitomiGetNode(subAddr, ver);
        return hitomiSearchKey(key, sub, ver, depth + 1);
    }

    async function hitomiSearchIds(queryStr, ver, root) {
        const rawTerms = cleanText(queryStr).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 4);
        const terms = [...new Set(rawTerms)];
        if (!terms.length) return [];
        const metas = await Promise.all(terms.map(async term => {
            const key = await hitomiHashTerm(term);
            return hitomiSearchKey(key, root, ver);
        }));
        if (metas.some(d => !d || d[1] <= 4)) return [];

        const sets = await Promise.all(metas.map(async ([offset, size]) => {
            const r = await gmReq({
                url: `${HITOMI_LTN}/galleriesindex/galleries.${ver}.data`,
                headers: { Range: `bytes=${offset + 4n}-${offset + BigInt(size) - 1n}` },
                responseType: 'arraybuffer',
                timeout: 8000
            });
            if (!(r.response instanceof ArrayBuffer) || r.response.byteLength < 4) return null;
            const view = new DataView(r.response);
            const ids = new Set();
            for (let i = 0; i + 4 <= view.byteLength; i += 4) ids.add(view.getInt32(i));
            return ids;
        }));
        if (sets.some(s => !s || !s.size)) return [];
        sets.sort((a, b) => a.size - b.size);
        let acc = [...sets[0]];
        for (let i = 1; i < sets.length; i++) acc = acc.filter(id => sets[i].has(id));
        return acc;
    }

    async function resolveHitomi(q, aliases = []) {
        const ver = await getHitomiVersion();
        const root = await hitomiGetNode(0n, ver);
        if (!root) return [];

        const candidatesQ = buildFallbackQueries(q, aliases, { maxExtra: 3 });
        const triedTerms = new Set();
        let ids = [];
        for (const cand of candidatesQ) {
            const nk = normKey(cand);
            if (!triedTerms.has(nk)) {
                triedTerms.add(nk);
                ids = await hitomiSearchIds(cand, ver, root);
                if (ids.length) break;
            }
            const words = cand.split(/\s+/).filter(w => w.length >= 2);
            if (words.length > 1) {
                const wnk = normKey(words[0]);
                if (!triedTerms.has(wnk)) {
                    triedTerms.add(wnk);
                    ids = await hitomiSearchIds(words[0], ver, root);
                    if (ids.length) break;
                }
            }
        }
        if (!ids.length) return [];

        const pool = [q, ...aliases].filter(Boolean);
        const infos = await Promise.allSettled(
            ids.slice(0, 12).map(id => gmReq({ url: `${HITOMI_LTN}/galleries/${id}.js`, timeout: 8000 }))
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
                const safePath = typeof g.galleryurl === 'string' && /^\/(?!\/)/.test(g.galleryurl)
                    ? g.galleryurl
                    : `/galleries/${g.id}.html`;
                out.push({
                    id: String(g.id),
                    title: g.japanese_title || g.title || String(g.id),
                    subtitle: [g.type, lang].filter(Boolean).join(' · '),
                    url: `https://hitomi.la${safePath}`,
                    score: Math.min(1, baseScore + bonus),
                    uniqueHit: ids.length === 1 && baseScore >= 0.4
                });
            } catch { /* ignore */ }
        }
        return out.sort((a, b) => b.score - a.score);
    }

    // 扩展外站优先借道 NextMoe /links 获取精确跨站 ID
    async function tryNextMoeExactLink(target, primary, aliases, ctx, resolvedKunId = '') {
        if (!['vndb', 'bangumi', 'steam'].includes(target)) return '';
        try {
            let kunId = resolvedKunId || ctx?.kunId || '';
            if (!kunId) {
                const kList = await resolveCandidates('kungal', primary, aliases);
                const kHit = pickConfident(kList);
                if (kHit?.id) kunId = kHit.id;
            }
            if (!kunId) return '';
            const links = await fetchNextMoeLinks(kunId);
            return links?.[target] || '';
        } catch {
            return '';
        }
    }

    async function resolveCandidates(target, q, aliases = []) {
        // TouchGal 无 Token 时直接抛 NO_TOKEN，绝不查/写缓存
        if (target === 'touchgal' && !getToken()) {
            throw new HttpError('TouchGal API Token 未配置', { code: 'NO_TOKEN' });
        }
        const cached = cacheGet(target, q);
        if (Array.isArray(cached) && cached.length > 0) return cached;

        const flightKey = `cand:${target}:${normKey(q) || q}`;
        return withInFlight(flightKey, async () => {
            const cachedAgain = cacheGet(target, q);
            if (Array.isArray(cachedAgain) && cachedAgain.length > 0) return cachedAgain;

            let list = [];
            if (target === 'touchgal') list = await resolveTouchGal(q, aliases);
            else if (target === 'kungal') list = await resolveKunGal(q, aliases);
            else if (target === '2dfan') list = await resolve2DFan(q, aliases);
            else if (target === 'vndb') list = await resolveVNDB(q, aliases);
            else if (target === 'bangumi') list = await resolveBangumi(q, aliases);
            else if (target === 'steam') list = await resolveSteam(q, aliases);
            else if (target === 'hitomi') list = await resolveHitomi(q, aliases);

            // 仅在存在真实结果时写入缓存，绝不长缓存空列表
            if (Array.isArray(list) && list.length > 0) cacheSet(target, q, list);
            return list;
        });
    }

    function pickConfident(list) {
        if (!list?.length) return null;
        const [top, sec] = list;
        if (list.length === 1 && (top.uniqueHit || top.score >= 0.55)) return top;
        if (top.score >= 0.96 && (!sec || sec.score < 0.96)) return top;
        if (top.score >= 0.82 && (!sec || top.score - sec.score >= 0.12)) return top;
        return null;
    }

    // ==================== 8. TouchGal 本体、两家补丁聚合与 Cloudreve 网盘解析 ====================
    function formatOfficialCards(uniqueId, rawCards) {
        return rawCards.map(c => ({
            id: c.id,
            isOfficial: true,
            name: c.name || c.rawTags.join(' · ') || 'TouchGal 官方资源',
            tags: extractResourceTags(c.name, c.rawTags, true),
            url: `${TG_ORIGIN}/${uniqueId}/resource/${c.id}`
        }));
    }

    async function fetchOfficialCards(uniqueId) {
        const cached = cacheGet('tg_off', uniqueId, RES_CACHE_TTL);
        if (Array.isArray(cached) && cached.length) return { cards: cached, reason: '' };

        return withInFlight(`tg_off:${uniqueId}`, async () => {
            const cachedAgain = cacheGet('tg_off', uniqueId, RES_CACHE_TTL);
            if (Array.isArray(cachedAgain) && cachedAgain.length) return { cards: cachedAgain, reason: '' };

            // 当前已在对应 TouchGal 作品页且 DOM 已完成官方区判定时，零延迟本地直读，免开后台标签页
            if (SITE === 'touchgal' && location.pathname.replace(/\/$/, '') === `/${uniqueId}`) {
                const local = readOfficialCardsFromDom(document);
                if (local?.done) {
                    const cards = formatOfficialCards(uniqueId, local.cards || []);
                    if (cards.length) cacheSet('tg_off', uniqueId, cards);
                    return { cards, reason: '' };
                }
            }

            const bg = await runTouchGalBgTask(`${TG_ORIGIN}/${uniqueId}?tab=resources`, 'official', 15000);
            if (!bg?.ok || !Array.isArray(bg.cards)) return { cards: [], reason: bg?.reason || 'failed' };

            const cards = formatOfficialCards(uniqueId, bg.cards);
            if (cards.length) cacheSet('tg_off', uniqueId, cards);
            return { cards, reason: '' };
        });
    }

    const TG_COMM_NEG_TTL = 5 * 60 * 1000;
    async function fetchCommunityResources(uniqueId) {
        const token = getToken();
        if (!token) return [];
        const cached = cacheGet('tg_comm', uniqueId, RES_CACHE_TTL);
        if (Array.isArray(cached) && cached.length) return cached;
        const negTs = tgCommNegCache.get(uniqueId);
        if (negTs && Date.now() - negTs < TG_COMM_NEG_TTL) return [];

        return withInFlight(`tg_comm:${uniqueId}`, async () => {
            const cachedAgain = cacheGet('tg_comm', uniqueId, RES_CACHE_TTL);
            if (Array.isArray(cachedAgain) && cachedAgain.length) return cachedAgain;

            const r = await gmReq({
                url: `${TG_API}/games/${uniqueId}/resources?allowNsfw=true`,
                headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
            });
            const list = (parseJsonSafe(r.responseText, 'TouchGal')?.data?.items || []).map(item => {
                let rid = '';
                let url = `${TG_ORIGIN}/${uniqueId}?tab=resources`;
                try {
                    const parsed = new URL(item.deepLink, TG_ORIGIN).searchParams.get('resourceId');
                    if (/^\d+$/.test(parsed || '')) { rid = parsed; url = `${TG_ORIGIN}/${uniqueId}/resource/${rid}`; }
                } catch { /* ignore */ }
                const sizes = Array.isArray(item.sizes) ? item.sizes.filter(Boolean) : [];
                const name = String(item.name || '社区资源').trim();
                return { id: rid, isOfficial: false, name, tags: extractResourceTags(name, sizes, false), url };
            });
            if (list.length) {
                tgCommNegCache.delete(uniqueId);
                cacheSet('tg_comm', uniqueId, list);
            } else {
                tgCommNegCache.set(uniqueId, Date.now());
            }
            return list;
        });
    }

    async function fetchTouchGalBundle(uniqueId) {
        const [offRes, commRes] = await Promise.allSettled([
            fetchOfficialCards(uniqueId),
            fetchCommunityResources(uniqueId)
        ]);
        const official = offRes.status === 'fulfilled' ? offRes.value.cards : [];
        const offReason = offRes.status === 'fulfilled' ? offRes.value.reason : 'failed';
        const offIds = new Set(official.map(x => x.id));
        const community = (commRes.status === 'fulfilled' ? commRes.value : []).filter(x => !x.id || !offIds.has(x.id));
        const commErr = commRes.status === 'rejected' ? commRes.reason : null;
        return { official, offReason, community, commErr };
    }

    function parse2DFanDownloadsHtml(html, origin = DF_ORIGIN) {
        const doc = parseHtmlDoc(html);
        const list = [];
        const seen = new Set();

        for (const card of doc.querySelectorAll('.download-card')) {
            const a = card.querySelector('.download-card-title a[href*="/downloads/"], a[href*="/downloads/"]');
            if (!a) continue;
            let href = '';
            try {
                const u = new URL(a.getAttribute('href'), origin);
                if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
                href = u.href;
            } catch { continue; }
            const m = /\/downloads\/(\d+)/.exec(href);
            const dlId = m ? m[1] : href;
            if (seen.has(dlId)) continue;
            seen.add(dlId);

            const title = a.textContent.replace(/\s+/g, ' ').trim() || `补丁 #${dlId}`;
            const kind = card.querySelector('.download-card-kind')?.textContent.trim() || '';
            const isOriginal = Boolean(card.querySelector('.badge-original'));
            const size = card.querySelector('.download-card-size')?.textContent.trim() || '';
            const date = card.querySelector('.download-card-date')?.textContent.trim() || '';
            const excerpt = card.querySelector('.download-card-excerpt')?.textContent.replace(/\s+/g, ' ').trim() || '';
            list.push({ id: dlId, title, url: href, kind, isOriginal, size, date, excerpt });
        }

        // 兼容旧版 DOM 降级
        if (!list.length) {
            for (const a of doc.querySelectorAll('a[href*="/downloads/"]')) {
                let u;
                try {
                    u = new URL(a.getAttribute('href'), origin);
                    if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
                } catch { continue; }
                const href = u.href;
                const m = /\/downloads\/(\d+)\/?$/.exec(u.pathname);
                if (!m || seen.has(m[1])) continue;
                const title = a.textContent.replace(/\s+/g, ' ').trim();
                if (title.length < 2) continue;
                seen.add(m[1]);
                list.push({ id: m[1], title, url: href, kind: '', isOriginal: false, size: '', date: '', excerpt: '' });
            }
        }

        // 汉化补丁置顶，存档排后，同类保持原顺序
        const rankKind = k => {
            if (/人工汉化|汉化|中文/.test(k)) return 0;
            if (/AI|机翻/.test(k)) return 1;
            if (/修正|升级|免DVD|无码|补丁/.test(k)) return 2;
            if (/存档|CG/.test(k)) return 4;
            return 3;
        };
        return list.map((x, idx) => ({ ...x, _i: idx }))
            .sort((a, b) => rankKind(a.kind) - rankKind(b.kind) || a._i - b._i)
            .map(({ _i, ...rest }) => rest);
    }

    async function fetch2DFanPatches(subjectId) {
        if (!subjectId) return [];
        const cached = cacheGet('df_patches', subjectId, RES_CACHE_TTL);
        if (Array.isArray(cached) && cached.length) return cached;

        return withInFlight(`df_patches:${subjectId}`, async () => {
            const cachedAgain = cacheGet('df_patches', subjectId, RES_CACHE_TTL);
            if (Array.isArray(cachedAgain) && cachedAgain.length) return cachedAgain;
            const r = await gmReq({ url: `${DF_ORIGIN}/subjects/${subjectId}/downloads` });
            const list = parse2DFanDownloadsHtml(r.responseText || '', DF_ORIGIN);
            if (list.length) cacheSet('df_patches', subjectId, list);
            return list;
        });
    }

    async function fetchTouchGalPatches(uniqueId) {
        const token = getToken();
        if (!token) return { status: 'no_token', items: [] };
        if (!uniqueId) return { status: 'not_found', items: [] };

        const cached = cacheGet('tg_patches', uniqueId, RES_CACHE_TTL);
        if (Array.isArray(cached) && cached.length) return { status: 'ok', items: cached };

        return withInFlight(`tg_patches:${uniqueId}`, async () => {
            const cachedAgain = cacheGet('tg_patches', uniqueId, RES_CACHE_TTL);
            if (Array.isArray(cachedAgain) && cachedAgain.length) return { status: 'ok', items: cachedAgain };

            const r = await gmReq({
                url: `${TG_API}/games/${uniqueId}/patches?allowNsfw=true`,
                headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
            });
            const json = parseJsonSafe(r.responseText, 'TouchGal');
            const rawItems = Array.isArray(json?.data?.items)
                ? json.data.items
                : Array.isArray(json?.data)
                    ? json.data
                    : [];
            const items = rawItems.map((item, idx) => {
                let rid = '';
                let url = `${TG_ORIGIN}/${uniqueId}?tab=patches`;
                let canDirectParse = false;
                try {
                    if (item.deepLink) {
                        const u = new URL(item.deepLink, TG_ORIGIN);
                        if (u.protocol === 'http:' || u.protocol === 'https:') {
                            const pRid = u.searchParams.get('resourceId');
                            const pathRes = /\/resource\/(\d+)\/?$/.exec(u.pathname);
                            if (/^\d+$/.test(pRid || '')) {
                                rid = pRid;
                                url = `${TG_ORIGIN}/${uniqueId}/resource/${rid}`;
                                canDirectParse = true;
                            } else if (pathRes) {
                                rid = pathRes[1];
                                url = u.href;
                                canDirectParse = true;
                            } else {
                                // 含 patchId 等非 resource 路由时原样保留官方 deepLink，避免硬拼 /resource/ 导致 404
                                url = u.href;
                            }
                        }
                    }
                } catch { /* ignore */ }
                const sizes = Array.isArray(item.sizes) ? item.sizes.filter(Boolean) : (item.size ? [String(item.size)] : []);
                const extraRaw = [item.category, item.type, item.language, ...sizes].filter(Boolean).map(String);
                const name = String(item.name || item.title || `TouchGal 补丁 #${idx + 1}`).trim();
                return {
                    id: rid,
                    name,
                    url,
                    canDirectParse,
                    tags: extractResourceTags(name, extraRaw, false)
                };
            });
            if (items.length) cacheSet('tg_patches', uniqueId, items);
            return { status: 'ok', items };
        });
    }

    async function fetchResourceLinks(resource) {
        const cacheKey = resource.id || resource.url;
        const cached = cacheGet('tg_links', cacheKey, RES_CACHE_TTL);
        if (cached) return cached;

        return withInFlight(`tg_links:${cacheKey}`, async () => {
            const cachedAgain = cacheGet('tg_links', cacheKey, RES_CACHE_TTL);
            if (cachedAgain) return cachedAgain;

            const bg = await runTouchGalBgTask(resource.url, 'links', 15000);
            if (!bg?.ok) return null;

            const data = { direct: bg.direct || [], pans: bg.pans || [], ext: bg.ext || [] };
            if (data.direct.length || data.pans.length || data.ext.length) {
                cacheSet('tg_links', cacheKey, data);
            }
            return data;
        });
    }

    // 修复 Cloudreve 根目录“混合文件（如说明 txt）+ 子目录”跳过游戏本体文件夹的问题
    const PAN_FILES_MEM_TTL = 4 * 60 * 1000;
    const PAN_FILES_MEM_MAX = 50;
    async function fetchPanFiles(share) {
        const panOrigin = share.origin || TG_PAN;
        const panKey = `${panOrigin}|${share.id}|${share.dir || ''}|${share.pwd || ''}`;
        const memHit = panFilesCache.get(panKey);
        if (memHit && Date.now() - memHit.ts < PAN_FILES_MEM_TTL) return memHit.files;

        return withInFlight(`pan:${panKey}`, async () => {
            const memAgain = panFilesCache.get(panKey);
            if (memAgain && Date.now() - memAgain.ts < PAN_FILES_MEM_TTL) return memAgain.files;

            const base = `${panOrigin}/api/v3/share`;
            const infoUrl = new URL(`${base}/info/${share.id}`);
            if (share.pwd) infoUrl.searchParams.set('password', share.pwd);
            const info = parseJsonSafe((await gmReq({ url: infoUrl.href, headers: { Accept: 'application/json' } })).responseText, 'TouchGal 资源盘');
            if (info?.code !== 0 || !info.data || info.data.locked) {
                throw new Error(info?.data?.locked ? '网盘需提取码' : '网盘读取失败');
            }
            if (!info.data.is_dir) {
                const single = info.data.source?.name
                    ? [{ name: info.data.source.name, size: info.data.source.size || 0, path: '' }]
                    : [];
                if (single.length) {
                    if (panFilesCache.size >= PAN_FILES_MEM_MAX) {
                        const first = panFilesCache.keys().next().value;
                        if (first !== undefined) panFilesCache.delete(first);
                    }
                    panFilesCache.set(panKey, { ts: Date.now(), files: single });
                }
                return single;
            }

            const listDir = async dirPath => {
                const enc = dirPath ? dirPath.split('/').map(encodeURIComponent).join('/') : '/';
                const url = `${base}/list/${share.id}${enc.startsWith('/') ? enc : '/' + enc}`;
                const res = parseJsonSafe((await gmReq({ url, headers: { Accept: 'application/json' } })).responseText, 'TouchGal 资源盘');
                if (res?.code !== 0) {
                    throw new Error(res?.msg || '网盘目录读取失败');
                }
                return res?.data?.objects || [];
            };

            const files = [];
            let dirBudget = 8;
            const walk = async (dirPath, prefix, depth) => {
                const objs = await listDir(dirPath);
                for (const o of objs) {
                    if (o?.type === 'file' && o.name) {
                        const relName = prefix ? `${prefix}/${o.name}` : o.name;
                        files.push({ name: relName, size: o.size || 0, path: `${dirPath}/${o.name}` });
                    }
                }
                if (depth >= 2) return;
                const toVisit = [];
                for (const o of objs) {
                    if (o?.type === 'dir' && o.name) {
                        if (dirBudget <= 0) break;
                        dirBudget--;
                        toVisit.push(o);
                    }
                }
                if (!toVisit.length) return;
                let idx = 0;
                const worker = async () => {
                    while (idx < toVisit.length) {
                        const d = toVisit[idx++];
                        const nextPath = `${dirPath}/${d.name}`;
                        const nextPrefix = prefix ? `${prefix}/${d.name}` : d.name;
                        await walk(nextPath, nextPrefix, depth + 1);
                    }
                };
                const limit = Math.min(3, toVisit.length);
                const runners = [];
                for (let i = 0; i < limit; i++) runners.push(worker());
                await Promise.all(runners);
            };

            await walk(share.dir || '', '', 0);
            if (files.length) {
                if (panFilesCache.size >= PAN_FILES_MEM_MAX) {
                    const first = panFilesCache.keys().next().value;
                    if (first !== undefined) panFilesCache.delete(first);
                }
                panFilesCache.set(panKey, { ts: Date.now(), files });
            }
            return files;
        });
    }

    async function fetchPanDlUrl(share, file) {
        const panOrigin = share.origin || TG_PAN;
        const u = new URL(`${panOrigin}/api/v3/share/download/${share.id}`);
        if (file.path) u.searchParams.set('path', file.path);
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const json = parseJsonSafe((await gmReq({ url: u.href, method: 'PUT', headers: { Accept: 'application/json' } })).responseText, 'TouchGal 资源盘');
                if (json?.code !== 0 || typeof json.data !== 'string') throw new Error('获取签名直链失败');
                const dlUrl = new URL(json.data, panOrigin);
                if (dlUrl.protocol !== 'http:' && dlUrl.protocol !== 'https:') throw new Error('签名直链协议无效');
                return dlUrl.href;
            } catch (e) {
                if (attempt === 0) await sleep(450);
                else throw e;
            }
        }
    }

    function isSingleSplitArchive(files) {
        if (files.length <= 1) return true;
        const hasSplitPart = files.some(f => VOL_SUFFIX_RE.test(f.name));
        if (!hasSplitPart) return false;
        const zipPartRe = /\.z\d{2}$/i;
        const rarPartRe = /\.r\d{2}$/i;
        const hasZipPart = files.some(f => zipPartRe.test(f.name));
        const hasRarPart = files.some(f => rarPartRe.test(f.name));
        const isMainMatch = name => (hasZipPart && /\.zip$/i.test(name)) || (hasRarPart && /\.rar$/i.test(name));
        const bases = new Set(files.map(f => {
            if (VOL_SUFFIX_RE.test(f.name)) return f.name.replace(VOL_SUFFIX_RE, '');
            if (isMainMatch(f.name)) return f.name.replace(/\.(?:zip|rar)$/i, '');
            return f.name;
        }));
        return bases.size === 1 && files.every(f => VOL_SUFFIX_RE.test(f.name) || isMainMatch(f.name));
    }

    function isSmallInfoFile(file) {
        const base = String(file?.name || '').split('/').pop() || '';
        return INFO_FILE_RE.test(base) && (file?.size || 0) <= 512 * 1024;
    }

    // ==================== 9. Aria2 / Motrix JSON-RPC 2.0 推送引擎与下载分发 ====================
    function getRpcDisplayName(cfg = getRpcCfg()) {
        if (cfg.preset === 'motrix' || /:16800\b/.test(cfg.url || '')) return 'Motrix';
        if (cfg.preset === 'aria2' || /:6800\b/.test(cfg.url || '')) return 'Aria2';
        return 'RPC';
    }

    function formatRpcHost(urlStr) {
        try {
            const u = new URL(urlStr);
            return u.host;
        } catch {
            return urlStr || '未配置地址';
        }
    }

    function isValidHttpUrl(urlStr) {
        try {
            const u = new URL(String(urlStr || '').trim());
            return (u.protocol === 'http:' || u.protocol === 'https:') && Boolean(u.hostname);
        } catch {
            return false;
        }
    }

    async function callAria2Rpc(cfg, payload, timeout = 8000) {
        const url = String(cfg?.url || '').trim();
        if (!isValidHttpUrl(url)) {
            const err = new Error('RPC 地址格式无效，请在 ⚙ 设置填写 http://.../jsonrpc');
            err.code = 'BAD_URL';
            throw err;
        }
        try {
            const r = await gmReq({
                url,
                method: 'POST',
                headers: { 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' },
                data: JSON.stringify(payload),
                timeout
            });
            return parseJsonSafe(r.responseText, `${getRpcDisplayName(cfg)} RPC`);
        } catch (e) {
            if (e instanceof HttpError) {
                // Aria2 在鉴权失败或单任务出错时常返回 HTTP 400 + JSON-RPC error；Batch 数组响应交由上层逐条统计
                if (e.responseText) {
                    try {
                        const body = JSON.parse(e.responseText);
                        if (Array.isArray(body) && Array.isArray(payload)) return body;
                        const errObj = Array.isArray(body) ? body.find(x => x?.error)?.error : body?.error;
                        if (errObj?.message) {
                            if (/unauthori/i.test(errObj.message)) {
                                const err = new Error('RPC 鉴权失败（Unauthorized），请检查 Secret 密钥');
                                err.code = 'AUTH';
                                throw err;
                            }
                            throw new Error(`RPC 错误：${errObj.message}`);
                        }
                    } catch (inner) {
                        if (inner.message && inner.message.startsWith('RPC')) throw inner;
                    }
                }
                if (e.status === 401 || e.status === 403) {
                    const err = new Error('RPC 鉴权失败，请检查 Secret 密钥');
                    err.code = 'AUTH';
                    throw err;
                }
                if (e.code === 'TIMEOUT') {
                    const err = new Error(`连接 ${getRpcDisplayName(cfg)} RPC 超时（${formatRpcHost(url)}）`);
                    err.code = 'TIMEOUT';
                    throw err;
                }
                if (e.code === 'NETWORK') {
                    const err = new Error(`无法连接 ${getRpcDisplayName(cfg)} RPC（${formatRpcHost(url)}），请确认下载器已启动`);
                    err.code = 'NETWORK';
                    throw err;
                }
            }
            throw e;
        }
    }

    async function testAria2Connection(cfg = getRpcCfg()) {
        const params = cfg.secret ? [`token:${cfg.secret}`] : [];
        const req = {
            jsonrpc: '2.0',
            id: `gp-ver-${Date.now()}`,
            method: 'aria2.getVersion',
            params
        };
        const res = await callAria2Rpc(cfg, req, 5000);
        if (res?.error) {
            const msg = /unauthori/i.test(res.error.message || '')
                ? 'RPC 鉴权失败（Unauthorized），请检查 Secret 密钥'
                : `RPC 错误：${res.error.message || res.error.code}`;
            throw new Error(msg);
        }
        if (!res || typeof res !== 'object' || !res.result || typeof res.result.version !== 'string' || !res.result.version.trim()) {
            throw new Error('目标地址未返回有效的 Aria2 版本信息，请检查是否为 /jsonrpc 接口');
        }
        return {
            version: res.result.version.trim(),
            features: Array.isArray(res.result.enabledFeatures) ? res.result.enabledFeatures : []
        };
    }

    const RPC_DIR_CACHE_TTL = 5 * 60 * 1000;
    async function fetchAria2DefaultDir(cfg = getRpcCfg()) {
        const key = `${String(cfg.url || '').trim()}|${cfg.secret || ''}`;
        const hit = rpcDirCache.get(key);
        if (hit && Date.now() - hit.ts < RPC_DIR_CACHE_TTL) return hit.dir;
        try {
            const params = cfg.secret ? [`token:${cfg.secret}`] : [];
            const res = await callAria2Rpc(cfg, {
                jsonrpc: '2.0',
                id: `gp-opt-${Date.now()}`,
                method: 'aria2.getGlobalOption',
                params
            }, 4000);
            if (res?.error && /unauthori/i.test(res.error.message || '')) {
                const err = new Error('RPC 鉴权失败（Unauthorized），请检查 Secret 密钥');
                err.code = 'AUTH';
                throw err;
            }
            const d = typeof res?.result?.dir === 'string' ? res.result.dir.trim() : '';
            rpcDirCache.set(key, { ts: Date.now(), dir: d });
            return d;
        } catch (e) {
            if (e?.code === 'NETWORK' || e?.code === 'TIMEOUT' || e?.code === 'AUTH' || e?.code === 'BAD_URL') {
                throw e;
            }
            return '';
        }
    }

    async function resolveRpcTargetDir(cfg, workTitle = '') {
        const customBase = String(cfg.baseDir || '').trim();
        if (!cfg.createSubdir) return customBase;
        if (customBase) return buildRpcDir(customBase, workTitle);
        const seg = sanitizeDirSegment(workTitle);
        if (!seg) return '';
        const defaultDir = await fetchAria2DefaultDir(cfg);
        return defaultDir ? buildRpcDir(defaultDir, workTitle) : seg;
    }

    function buildAria2BatchPayload(cfg, items, { workTitle = '', referer = '', resolvedDir } = {}) {
        const customBase = String(cfg.baseDir || '').trim();
        const dir = resolvedDir !== undefined
            ? resolvedDir
            : (cfg.createSubdir
                ? (customBase ? buildRpcDir(customBase, workTitle) : sanitizeDirSegment(workTitle))
                : customBase);
        const ua = typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '';
        const baseId = Date.now();
        return items.map((item, idx) => {
            const opts = {};
            const safeOut = item.outName ? sanitizeFilename(item.outName) : '';
            if (safeOut) opts.out = safeOut;
            if (dir) opts.dir = dir;
            // 使用 Aria2 专用 referer / user-agent 选项，避免放入 header 数组导致重复发送 User-Agent 头
            const ref = item.referer || referer;
            if (ref) opts.referer = ref;
            if (ua) opts['user-agent'] = ua;
            if (Array.isArray(item.headers) && item.headers.length) opts.header = item.headers;

            const params = [];
            if (cfg.secret) params.push(`token:${cfg.secret}`);
            params.push([item.url]);
            params.push(opts);
            return {
                jsonrpc: '2.0',
                id: `gp-add-${baseId}-${idx}`,
                method: 'aria2.addUri',
                params
            };
        });
    }

    async function pushToAria2Rpc(items, anchorEl, { pwd = '', workTitle = '', referer = '' } = {}) {
        const cfg = getRpcCfg();
        const rpcName = getRpcDisplayName(cfg);
        const targetDir = await resolveRpcTargetDir(cfg, workTitle);
        const batch = buildAria2BatchPayload(cfg, items, { workTitle, referer, resolvedDir: targetDir });
        const payload = batch.length === 1 ? batch[0] : batch;
        const rawRes = await callAria2Rpc(cfg, payload, 10000);
        const list = Array.isArray(rawRes) ? rawRes : (rawRes && typeof rawRes === 'object' ? [rawRes] : []);

        // 严格按 JSON-RPC 2.0 id 关联响应，防止服务端乱序返回或遗漏项导致失败 URL 张冠李戴
        const respById = new Map();
        const unnamedResps = [];
        for (const entry of list) {
            if (entry && typeof entry === 'object' && entry.id !== undefined && entry.id !== null) {
                respById.set(String(entry.id), entry);
            } else if (entry && typeof entry === 'object') {
                unnamedResps.push(entry);
            }
        }

        let ok = 0;
        let firstErr = '';
        const failedUrls = [];
        batch.forEach((req, idx) => {
            const entry = respById.get(String(req.id)) || (respById.size === 0 ? unnamedResps[idx] : null);
            if (entry?.result) {
                ok++;
            } else {
                if (items[idx]?.url) failedUrls.push(items[idx].url);
                if (entry?.error && !firstErr) {
                    firstErr = /unauthori/i.test(entry.error.message || '')
                        ? 'RPC 鉴权失败（Unauthorized），请检查 Secret 密钥'
                        : (entry.error.message || `错误码 ${entry.error.code}`);
                }
            }
        });
        if (ok === 0) {
            throw new Error(firstErr || `${rpcName} RPC 未返回任务 ID`);
        }

        const failCount = items.length - ok;
        let copiedFailed = false;
        let copiedPwd = false;
        if (failCount > 0 && failedUrls.length) {
            copiedFailed = await copyText(failedUrls.join('\n'));
        } else if (pwd) {
            copiedPwd = await copyText(pwd);
        }
        const r = anchorEl?.isConnected ? anchorEl.getBoundingClientRect() : null;
        const dirHint = cfg.createSubdir && sanitizeDirSegment(workTitle)
            ? ' · 已建子目录'
            : (cfg.baseDir.trim() ? ' · 指定目录' : '');
        const partialHint = failCount > 0
            ? `（${failCount} 个失败${firstErr ? `：${firstErr}` : ''}${copiedFailed ? '，失败直链已复制' : ''}）`
            : (pwd ? (copiedPwd ? `（解压码 ${pwd} 已复制）` : `（解压码 ${pwd}）`) : '');
        showToast(
            `已推送 ${ok}/${items.length} 个任务到 ${rpcName}${dirHint}${partialHint}`,
            r ? r.left + r.width / 2 : undefined,
            r?.top
        );
        return ok;
    }

    function triggerDownloads(urls, anchorEl, hint = '', gapMs = 1800) {
        const safeUrls = (urls || []).filter(isValidHttpUrl);
        if (!safeUrls.length) return;
        const r = anchorEl?.isConnected ? anchorEl.getBoundingClientRect() : null;
        showToast(
            safeUrls.length > 1
                ? `已启动 ${safeUrls.length} 个文件逐个下载（间隔 ${(gapMs / 1000).toFixed(1)}s${hint ? ` · ${hint}` : ''}）`
                : `已启动浏览器下载${hint ? `（${hint}）` : ''}`,
            r ? r.left + r.width / 2 : undefined,
            r?.top
        );
        safeUrls.forEach((url, i) => setTimeout(() => {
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

    async function deliverDownloads(anchorEl, items, fallbackUrl, { pwd = '', workTitle = '', referer = '' } = {}) {
        if (!items.length) return;
        const cfg = getRpcCfg();
        const rpcName = getRpcDisplayName(cfg);

        // 1) 开启自动直推 RPC 时优先直推，失败则降级展示完整面板
        if (cfg.autoPush && cfg.url.trim()) {
            try {
                await pushToAria2Rpc(items, anchorEl, { pwd, workTitle, referer });
                return;
            } catch (e) {
                showToast(`${e.message || 'RPC 自动推送失败'}，已切换至下载面板`);
            }
        }

        // 2) 手动模式：无论单文件还是多文件，统一展示 RPC 推送 + 复制直链 + 浏览器下载
        const joined = items.map(x => x.url).join('\n');
        const ar = anchorEl?.getBoundingClientRect();
        if (items.length > 1 && !pwd) {
            const copied = await copyText(joined);
            if (copied) {
                showToast(`已抓取全部 ${items.length} 条直链（一行一个）并复制到剪贴板`, ar ? ar.left + ar.width / 2 : undefined, ar?.top);
            }
        }

        const rpcTags = [{ label: formatRpcHost(cfg.url), kind: 'comm' }];
        if (cfg.createSubdir) rpcTags.push({ label: '按作品建子目录', kind: 'plat' });
        else if (cfg.baseDir.trim()) rpcTags.push({ label: '指定目录', kind: 'plat' });

        const list = [
            {
                title: `🚀 推送到 ${rpcName} RPC（${items.length} 个任务）`,
                tags: rpcTags,
                _act: 'rpc'
            },
            {
                title: items.length > 1
                    ? `📋 复制全部直链（${items.length} 条 · 一行一个，下载器通吃）`
                    : '📋 复制直链（IDM / NDM / 迅雷 / FDM / Motrix 通吃）',
                tags: [{ label: '通用直链', kind: 'off' }],
                _act: 'copy'
            },
            {
                title: items.length > 1 ? `🌐 浏览器逐个下载（间隔 1.8s 防漏）` : '🌐 浏览器直接下载',
                tags: [{ label: '零配置兜底', kind: 'meta' }],
                _act: 'browser'
            }
        ];
        if (pwd) {
            list.push({ title: `🔑 复制解压码：${pwd}`, tags: [{ label: '解压密码', kind: 'meta' }], _act: 'pwd' });
        }
        items.forEach((it, idx) => {
            const sz = formatSize(it.size);
            list.push({
                title: it.displayName || it.outName || `文件 #${idx + 1}`,
                url: it.url,
                tags: sz ? [{ label: sz, kind: 'meta' }] : [],
                _act: 'single',
                _item: it
            });
        });

        showListPopover(anchorEl, `已获取 ${items.length} 条直链`, list, fallbackUrl, async p => {
            if (p._act === 'copy') {
                const ok = await copyText(joined);
                showToast(ok ? `已复制 ${items.length} 条直链（一行一个）` : '复制失败');
            } else if (p._act === 'rpc') {
                anchorEl?.classList.add('gp-loading');
                try {
                    await pushToAria2Rpc(items, anchorEl, { pwd, workTitle, referer });
                } catch (e) {
                    const ok = await copyText(joined);
                    showToast(`${e.message}${ok ? '；已改将直链复制到剪贴板' : ''}`);
                } finally {
                    anchorEl?.classList.remove('gp-loading');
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

    async function handlePanShare(anchorEl, share, workTitle = '') {
        const ar = anchorEl?.getBoundingClientRect();
        showToast(`已解析网盘 ${share.id}，正在读取文件列表…`, ar ? ar.left + ar.width / 2 : undefined, ar?.top);
        try {
            const files = await fetchPanFiles(share);
            if (!files.length) {
                openTab(share.url, true);
                showToast('网盘内未发现可下载文件，已打开网盘页面');
                return;
            }

            const runPan = async targets => {
                const baseCounts = new Map();
                for (const f of targets) {
                    const base = (f.name.split('/').pop() || '').toLowerCase();
                    baseCounts.set(base, (baseCounts.get(base) || 0) + 1);
                }
                const items = [];
                for (let i = 0; i < targets.length; i++) {
                    if (i > 0) await sleep(180);
                    const f = targets[i];
                    const dlUrl = await fetchPanDlUrl(share, f);
                    const baseName = f.name.split('/').pop() || '';
                    // 不同子目录存在同名文件时，附加目录前缀避免下载器保存覆盖
                    const outName = (baseCounts.get(baseName.toLowerCase()) || 0) > 1 && f.name.includes('/')
                        ? f.name.replace(/\//g, '_')
                        : baseName;
                    items.push({
                        url: dlUrl,
                        outName,
                        displayName: f.name,
                        size: f.size || 0,
                        referer: `${share.origin || TG_PAN}/`
                    });
                }
                await deliverDownloads(anchorEl, items, share.url, {
                    pwd: share.password || '',
                    workTitle,
                    referer: `${share.origin || TG_PAN}/`
                });
            };

            // 单文件或同一压缩包分卷 -> 直接拉取全部直链
            if (files.length === 1 || isSingleSplitArchive(files)) {
                await runPan(files);
                return;
            }

            // 根目录含说明 txt + 游戏本体文件夹时，智能识别主体文件并置顶提供一键下载本体分卷
            const mainFiles = files.filter(f => !isSmallInfoFile(f));
            const infoFiles = files.filter(f => isSmallInfoFile(f));
            const orderedFiles = [...mainFiles, ...infoFiles];

            const list = [];
            if (mainFiles.length && mainFiles.length < files.length) {
                list.push({
                    title: `📦 仅抓取游戏本体文件（${mainFiles.length} 个 · 跳过小说明文件）`,
                    tags: [{ label: '推荐', kind: 'off' }, { label: 'TouchGal 资源盘', kind: 'plat' }],
                    _targets: mainFiles
                });
            }
            list.push({
                title: `📥 抓取全部文件直链（${files.length} 个 · RPC / 一行一个）`,
                tags: [{ label: 'TouchGal 资源盘', kind: 'plat' }],
                _targets: orderedFiles
            });
            for (const f of orderedFiles) {
                const tags = extractResourceTags(f.name, [], false);
                const sz = formatSize(f.size);
                if (sz) tags.push({ label: sz, kind: 'meta' });
                if (isSmallInfoFile(f)) tags.push({ label: '说明/文本', kind: 'meta' });
                list.push({ title: f.name, tags, _targets: [f] });
            }

            showListPopover(anchorEl, `TouchGal 资源盘 · ${share.id}`, list, share.url, async p => {
                anchorEl?.classList.add('gp-loading');
                try { await runPan(p._targets); }
                catch (e) { openTab(share.url, true); showToast(`${describeError(e, 'TouchGal 资源盘')}，已打开网盘`); }
                finally { anchorEl?.classList.remove('gp-loading'); }
            });
        } catch (e) {
            openTab(share.url, true);
            showToast(`${describeError(e, 'TouchGal 资源盘')}，已打开网盘`);
        }
    }

    // 消除对象存储直链与网盘互斥吞源，保留全部渠道与真实后缀
    async function handleParsedLinks(anchorEl, parsed, fallbackUrl, workTitle = '') {
        if (!parsed || (!parsed.direct.length && !parsed.pans.length && !parsed.ext.length)) {
            openTab(fallbackUrl, true);
            showToast('未能自动读取下载区（可能需要验证），已打开资源页');
            return;
        }

        const buildDirectItems = list => list.map((d, i) => {
            const realName = extractFilenameFromUrl(d.url);
            return {
                url: d.url,
                outName: realName, // 无有效后缀时留空，由下载器根据响应头自动命名，绝不强行丢后缀
                displayName: realName || `${d.label || '对象存储直链'} #${i + 1}`,
                size: 0,
                referer: `${TG_ORIGIN}/`
            };
        });

        const channels = [];
        if (parsed.direct.length) {
            const pwd = parsed.direct.find(d => d.password)?.password || '';
            channels.push({
                kind: 'direct',
                title: `⚡ 对象存储直链（${parsed.direct.length} 条）`,
                tags: [{ label: '直链', kind: 'off' }, pwd && { label: `解压码: ${pwd}`, kind: 'meta' }].filter(Boolean),
                run: () => deliverDownloads(anchorEl, buildDirectItems(parsed.direct), fallbackUrl, {
                    pwd,
                    workTitle,
                    referer: `${TG_ORIGIN}/`
                })
            });
        }
        for (const share of parsed.pans) {
            channels.push({
                kind: 'pan',
                title: `☁ TouchGal 资源盘 · ${share.id}${share.dir ? ` (${share.dir})` : ''}`,
                tags: [
                    { label: '自动解析直链', kind: 'plat' },
                    share.pwd && { label: `提取码: ${share.pwd}`, kind: 'meta' },
                    share.password && { label: `解压码: ${share.password}`, kind: 'meta' }
                ].filter(Boolean),
                run: () => handlePanShare(anchorEl, share, workTitle)
            });
        }
        for (const e of parsed.ext) {
            channels.push({
                kind: 'ext',
                title: `🔗 ${e.label}`,
                url: e.url,
                tags: [
                    { label: '外部网盘', kind: 'meta' },
                    e.code && { label: `提取码: ${e.code}`, kind: 'meta' },
                    e.password && { label: `解压码: ${e.password}`, kind: 'meta' }
                ].filter(Boolean),
                run: async () => {
                    if (e.code) await copyText(e.code);
                    openTab(e.url, true);
                    if (e.code) showToast(`已打开网盘，提取码 ${e.code} 已复制`);
                }
            });
        }

        // 单一渠道一步直达；多渠道并存时展示选择器，绝不吞源
        if (channels.length === 1) {
            await channels[0].run();
            return;
        }
        showListPopover(anchorEl, `发现 ${channels.length} 个下载源，请选择`, channels, fallbackUrl, async ch => {
            anchorEl?.classList.add('gp-loading');
            try { await ch.run(); }
            finally { anchorEl?.classList.remove('gp-loading'); }
        });
    }

    async function downloadResourceInPlace(anchorEl, resource, workTitle = '') {
        anchorEl?.classList.add('gp-loading');
        const ar = anchorEl?.getBoundingClientRect();
        showToast('正在后台解析下载链接…', ar ? ar.left + ar.width / 2 : undefined, ar?.top);
        try {
            const parsed = await fetchResourceLinks(resource);
            await handleParsedLinks(anchorEl, parsed, resource.url, workTitle || resource.name || '');
        } catch (e) {
            openTab(resource.url, true);
            showToast(`${describeError(e, 'TouchGal')}，已打开资源页`);
        } finally {
            anchorEl?.classList.remove('gp-loading');
        }
    }

    // ==================== 10. Toast、弹窗（本体下载/聚合补丁）与轻量设置 Modal ====================
    let toastTimer = 0;
    function showToast(msg, x = innerWidth / 2, y = 44) {
        ensureStyles();
        let el = document.getElementById(ID_TOAST);
        if (!el) {
            el = h('div', { id: ID_TOAST });
            document.body.appendChild(el);
        }
        el.textContent = msg;
        el.style.left = `${Math.max(100, Math.min(innerWidth - 100, x))}px`;
        el.style.top = `${Math.max(36, Math.min(innerHeight - 28, y))}px`;
        el.classList.add('is-on');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove('is-on'), 2600);
    }

    const closePop = () => document.getElementById(ID_POP)?.remove();
    const closeModal = () => document.getElementById(ID_MODAL)?.remove();

    function placePop(pop, anchor) {
        if (!anchor?.isConnected || !anchor?.getBoundingClientRect) {
            pop.style.left = '24px';
            pop.style.top = '64px';
            return;
        }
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
        const cls = kind === 'off' ? ' t-off'
            : kind === 'lang' ? ' t-lang'
                : kind === 'plat' ? ' t-plat'
                    : kind === 'comm' ? ' t-comm'
                        : kind === 'patch' ? ' t-patch' : '';
        return h('span', { className: `gp-tag${cls}`, text: label });
    }

    function showListPopover(anchor, title, items, fallbackUrl, onPick) {
        closePop();
        ensureStyles();
        const pop = h('div', { id: ID_POP },
            h('div', { className: 'gp-pop-hd' },
                h('span', { className: 'gp-pop-hd-title', text: title, title }),
                h('span', { text: '点击选择' })
            )
        );

        // 取消硬截断，完整展示并支持滚动
        for (const c of items) {
            const labelText = c.subtitle ? `${c.title} · ${c.subtitle}` : c.title;
            const main = h('div', { className: 'gp-pop-main' },
                h('span', { className: 'gp-pop-title', text: labelText, title: labelText }),
                c.tags?.length
                    ? h('div', { className: 'gp-pop-tags' }, c.tags.map(tg => makeTagEl(tg.label || tg, tg.kind)))
                    : null
            );
            const scoreEl = typeof c.score === 'number' && c.score > 0 ? makeTagEl(`${Math.round(c.score * 100)}%`) : null;
            const row = c.url
                ? h('a', {
                    className: 'gp-pop-row',
                    href: c.url,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    onClick: e => {
                        e.stopPropagation();
                        if (onPick) { e.preventDefault(); closePop(); onPick(c); }
                        else closePop();
                    }
                }, main, scoreEl)
                : h('button', {
                    type: 'button',
                    className: 'gp-pop-row',
                    onClick: e => {
                        e.stopPropagation();
                        closePop();
                        if (onPick) onPick(c);
                    }
                }, main, scoreEl);
            pop.appendChild(row);
        }

        if (fallbackUrl) {
            pop.appendChild(
                h('div', { className: 'gp-pop-ft' },
                    h('a', {
                        className: 'gp-pop-row gp-pop-sub',
                        href: fallbackUrl,
                        target: '_blank',
                        rel: 'noopener noreferrer',
                        text: '在新标签页打开原页面 ↗',
                        onClick: closePop
                    })
                )
            );
        }
        document.body.appendChild(pop);
        placePop(pop, anchor);
    }

    // 「下载 ↓」弹窗：聚焦 TouchGal 官方推荐本体，社区备选默认折叠
    function showTouchGalResourcesPopover(anchor, game, { official, offReason = '', community, commErr = null }) {
        closePop();
        ensureStyles();
        const pop = h('div', { id: ID_POP },
            h('div', { className: 'gp-pop-hd' },
                h('span', { className: 'gp-pop-hd-title', text: `${game.title} · 本体下载`, title: game.title }),
                h('span', { text: '点击解析直链' })
            )
        );

        const buildResourceRow = r => {
            const ext = h('a', {
                className: 'gp-pop-ext',
                href: r.url,
                target: '_blank',
                rel: 'noopener noreferrer',
                title: '打开此资源原网页',
                onClick: e => { e.stopPropagation(); closePop(); }
            }, SVG_ARROW.cloneNode(true));

            const tagsWrap = h('div', { className: 'gp-pop-tags' },
                makeTagEl(r.isOfficial ? '官方' : '社区', r.isOfficial ? 'off' : 'comm'),
                ...(r.tags || []).map(tg => makeTagEl(tg.label, tg.kind))
            );
            return h('div', {
                className: `gp-pop-row${r.isOfficial ? ' is-off' : ''}`,
                onClick: e => { e.stopPropagation(); closePop(); downloadResourceInPlace(anchor, r, game.title); }
            },
                h('div', { className: 'gp-pop-main' },
                    h('span', { className: 'gp-pop-title', text: r.name, title: r.name }),
                    tagsWrap
                ),
                ext
            );
        };

        if (official.length) {
            official.forEach(r => pop.appendChild(buildResourceRow(r)));
        } else {
            const fallbackHint = offReason === 'timeout'
                ? 'TouchGal 官方本体解析超时（请确认已访问 touchgal.pro 完成验证）'
                : 'TouchGal 官方本体（未检测到或需先访问站点验证）';
            pop.appendChild(
                h('a', {
                    className: 'gp-pop-row is-off',
                    href: `${TG_ORIGIN}/${game.id}?tab=resources#gp-official`,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    onClick: closePop
                },
                    h('div', { className: 'gp-pop-main' },
                        h('span', { className: 'gp-pop-title', text: fallbackHint }),
                        h('div', { className: 'gp-pop-tags' },
                            makeTagEl('官方', 'off'),
                            makeTagEl('点击打开资源页查看')
                        )
                    )
                )
            );
        }

        // 社区备选资源默认折叠且首次展开时惰性构造 DOM；接口异常时清晰反馈不静默吞错
        if (community.length) {
            const commWrap = h('div', { style: { display: 'none' } });
            let commRendered = false;
            const arrowSpan = h('span', { text: '▸ 展开' });
            const toggleBtn = h('button', {
                type: 'button',
                className: 'gp-pop-toggle',
                onClick: e => {
                    e.stopPropagation();
                    const open = commWrap.style.display !== 'none';
                    if (!open && !commRendered) {
                        commRendered = true;
                        commWrap.append(...community.map(buildResourceRow));
                    }
                    commWrap.style.display = open ? 'none' : 'block';
                    arrowSpan.textContent = open ? '▸ 展开' : '▾ 收起';
                    placePop(pop, anchor);
                }
            },
                h('span', { text: `查看社区备选资源（${community.length}）` }),
                arrowSpan
            );
            pop.append(toggleBtn, commWrap);
        } else if (commErr) {
            pop.appendChild(h('div', { className: 'gp-pop-empty', text: `社区备选资源加载失败：${describeError(commErr, 'TouchGal')}` }));
        }

        pop.appendChild(
            h('div', { className: 'gp-pop-ft' },
                h('a', {
                    className: 'gp-pop-row gp-pop-sub',
                    href: `${TG_ORIGIN}/${game.id}?tab=resources`,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    text: '在 TouchGal 查看全部资源 ↗',
                    onClick: closePop
                })
            )
        );

        document.body.appendChild(pop);
        placePop(pop, anchor);
    }

    // 「补丁」独立面板：优先 2DFan 补丁，其次 TouchGal 补丁
    function showPatchesPopover(anchor, workTitle, { df, tg, searchKeyword = '' }) {
        closePop();
        ensureStyles();
        const searchQ = searchKeyword || workTitle;
        const pop = h('div', { id: ID_POP },
            h('div', { className: 'gp-pop-hd' },
                h('span', { className: 'gp-pop-hd-title', text: `${workTitle} · 汉化与补丁`, title: workTitle }),
                h('span', { text: '2DFan + TouchGal' })
            )
        );

        // 分组 1：2DFan 补丁（优先）
        const dfLink = df.subjectId
            ? `${DF_ORIGIN}/subjects/${df.subjectId}/downloads`
            : `${DF_ORIGIN}/search?keyword=${encodeURIComponent(searchQ)}`;
        pop.appendChild(
            h('div', { className: 'gp-pop-sec' },
                h('span', { text: `2DFan 补丁（${df.items.length}）` }),
                h('a', {
                    href: dfLink,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    text: df.subjectId ? '2DFan 下载页 ↗' : '去 2DFan 搜索 ↗',
                    onClick: closePop
                })
            )
        );

        if (df.items.length) {
            for (const p of df.items) {
                const tags = [];
                if (p.kind) {
                    const kindType = /人工汉化|汉化|中文/.test(p.kind) ? 'lang'
                        : /AI|机翻/.test(p.kind) ? 'off'
                            : /存档/.test(p.kind) ? 'meta' : 'patch';
                    tags.push(makeTagEl(p.kind, kindType));
                }
                if (p.isOriginal) tags.push(makeTagEl('原创', 'plat'));
                if (p.size) tags.push(makeTagEl(p.size));
                if (p.date) tags.push(makeTagEl(p.date));

                pop.appendChild(
                    h('a', {
                        className: 'gp-pop-row',
                        href: p.url,
                        target: '_blank',
                        rel: 'noopener noreferrer',
                        title: p.excerpt ? `${p.title}\n${p.excerpt}` : p.title,
                        onClick: closePop
                    },
                        h('div', { className: 'gp-pop-main' },
                            h('span', { className: 'gp-pop-title', text: p.title }),
                            tags.length ? h('div', { className: 'gp-pop-tags' }, tags) : null
                        ),
                        h('span', { className: 'gp-pop-ext', 'aria-hidden': 'true' }, SVG_ARROW.cloneNode(true))
                    )
                );
            }
        } else if (df.error) {
            pop.appendChild(h('div', { className: 'gp-pop-empty', text: `2DFan 补丁读取失败：${df.error}` }));
        } else if (!df.subjectId) {
            pop.appendChild(h('div', { className: 'gp-pop-empty', text: '未精确匹配到 2DFan 条目，可点击右上角去 2DFan 搜索' }));
        } else {
            pop.appendChild(h('div', { className: 'gp-pop-empty', text: '2DFan 该条目暂无下载补丁' }));
        }

        // 分组 2：TouchGal 补丁（其次）
        const tgLink = tg.gameId
            ? `${TG_ORIGIN}/${tg.gameId}?tab=patches`
            : `${TG_ORIGIN}/search?keyword=${encodeURIComponent(searchQ)}`;
        pop.appendChild(
            h('div', { className: 'gp-pop-sec', style: { marginTop: '4px', borderTop: '1px solid var(--gp-pop-div)', paddingTop: '7px' } },
                h('span', { text: `TouchGal 补丁（${tg.items.length}）` }),
                h('a', {
                    href: tgLink,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    text: tg.gameId ? 'TouchGal 补丁页 ↗' : '去 TouchGal 搜索 ↗',
                    onClick: closePop
                })
            )
        );

        if (tg.items.length) {
            for (const p of tg.items) {
                const tagsWrap = h('div', { className: 'gp-pop-tags' },
                    makeTagEl('TouchGal 补丁', 'patch'),
                    ...(p.tags || []).map(t => makeTagEl(t.label, t.kind))
                );
                if (p.canDirectParse) {
                    const ext = h('a', {
                        className: 'gp-pop-ext',
                        href: p.url,
                        target: '_blank',
                        rel: 'noopener noreferrer',
                        title: '打开补丁原网页',
                        onClick: e => { e.stopPropagation(); closePop(); }
                    }, SVG_ARROW.cloneNode(true));
                    pop.appendChild(
                        h('div', {
                            className: 'gp-pop-row',
                            onClick: e => { e.stopPropagation(); closePop(); downloadResourceInPlace(anchor, p, workTitle); }
                        },
                            h('div', { className: 'gp-pop-main' },
                                h('span', { className: 'gp-pop-title', text: p.name, title: p.name }),
                                tagsWrap
                            ),
                            ext
                        )
                    );
                } else {
                    pop.appendChild(
                        h('a', {
                            className: 'gp-pop-row',
                            href: p.url,
                            target: '_blank',
                            rel: 'noopener noreferrer',
                            onClick: closePop
                        },
                            h('div', { className: 'gp-pop-main' },
                                h('span', { className: 'gp-pop-title', text: p.name, title: p.name }),
                                tagsWrap
                            ),
                            h('span', { className: 'gp-pop-ext', 'aria-hidden': 'true' }, SVG_ARROW.cloneNode(true))
                        )
                    );
                }
            }
        } else if (tg.status === 'no_token') {
            pop.appendChild(
                h('button', {
                    type: 'button',
                    className: 'gp-pop-row',
                    onClick: e => { e.stopPropagation(); closePop(); openSettingsModal(); }
                },
                    h('div', { className: 'gp-pop-main' },
                        h('span', { className: 'gp-pop-title', text: '⚙ 配置 TouchGal API Token 后可同时聚合 TouchGal 补丁' })
                    )
                )
            );
        } else if (tg.error) {
            pop.appendChild(h('div', { className: 'gp-pop-empty', text: `TouchGal 补丁读取失败：${tg.error}` }));
        } else {
            pop.appendChild(h('div', { className: 'gp-pop-empty', text: tg.gameId ? 'TouchGal 暂无补丁记录' : '未精确匹配到 TouchGal 作品' }));
        }

        document.body.appendChild(pop);
        placePop(pop, anchor);
    }

    // TouchGal Token 一键测效（GET /v1/me）
    function parseHeaderValue(rawHeaders, key) {
        const re = new RegExp(`^${key}\\s*:\\s*(.+)$`, 'im');
        return re.exec(rawHeaders || '')?.[1]?.trim() || '';
    }

    async function verifyTouchGalToken(token) {
        const clean = String(token || '').trim();
        if (!clean) throw new Error('请先输入 TouchGal API Token');
        const r = await gmReq({
            url: `${TG_API}/me`,
            headers: { Authorization: `Bearer ${clean}`, Accept: 'application/json' },
            timeout: 10000
        });
        const json = parseJsonSafe(r.responseText, 'TouchGal');
        if (!json || typeof json !== 'object' || Array.isArray(json)) {
            throw new HttpError('TouchGal /me 响应数据结构异常', { code: 'BAD_JSON' });
        }
        if (json.success === false || json.ok === false || json.error || (typeof json.code === 'number' && json.code !== 0 && json.code !== 200)) {
            const msg = typeof json.error === 'string'
                ? json.error
                : (json.error?.message || json.message || 'Token 验证失败');
            throw new Error(msg);
        }
        const data = json.data && typeof json.data === 'object' ? json.data : json;
        const appName = data.appName || data.name || data.tokenName || data.user?.name || data.user?.username || '';

        const quotaParts = [];
        const rl = data.rateLimit || data.rateLimits || data.quota || data.limits || data;
        const dailyRem = rl.dailyRemaining ?? rl.remainingDaily ?? rl.dayRemaining ?? parseHeaderValue(r.responseHeaders, 'x-ratelimit-remaining-day');
        const dailyLim = rl.dailyLimit ?? rl.daily ?? rl.perDay ?? parseHeaderValue(r.responseHeaders, 'x-ratelimit-limit-day');
        const minRem = rl.minuteRemaining ?? rl.remainingMinute ?? rl.remaining ?? parseHeaderValue(r.responseHeaders, 'x-ratelimit-remaining');
        const minLim = rl.minuteLimit ?? rl.perMinute ?? rl.limit ?? parseHeaderValue(r.responseHeaders, 'x-ratelimit-limit');

        if (dailyRem !== undefined && dailyRem !== '') {
            quotaParts.push(dailyLim ? `今日剩余 ${dailyRem}/${dailyLim}` : `今日剩余 ${dailyRem}`);
        } else if (dailyLim) {
            quotaParts.push(`日限 ${dailyLim}`);
        }
        if (minRem !== undefined && minRem !== '') {
            quotaParts.push(minLim ? `分钟剩余 ${minRem}/${minLim}` : `分钟剩余 ${minRem}`);
        } else if (minLim) {
            quotaParts.push(`每分限 ${minLim}`);
        }

        return {
            ok: true,
            summary: [
                'Token 有效',
                appName ? `应用：${appName}` : '',
                quotaParts.length ? quotaParts.join(' · ') : ''
            ].filter(Boolean).join(' · ')
        };
    }

    // 轻量内置设置面板（替代 prompt / confirm 连环弹窗）
    function openSettingsModal() {
        closePop();
        closeModal();
        ensureStyles();
        initThemeSyncOnce();
        syncTheme();

        const rpc = getRpcCfg();
        const ext = getExtSites();

        // --- 区块 1：TouchGal Token ---
        const tokenInp = h('input', {
            className: 'gp-md-inp',
            type: 'password',
            placeholder: '粘贴 TouchGal API Token（形如 tgal_live_...）',
            value: getToken()
        });
        const tokenStatus = h('div', { className: 'gp-md-status is-sub' });
        const toggleTokenBtn = h('button', {
            type: 'button',
            className: 'gp-md-btn',
            text: '显示',
            onClick: () => {
                const show = tokenInp.type === 'password';
                tokenInp.type = show ? 'text' : 'password';
                toggleTokenBtn.textContent = show ? '隐藏' : '显示';
            }
        });
        const testTokenBtn = h('button', {
            type: 'button',
            className: 'gp-md-btn',
            text: '测效',
            onClick: async () => {
                const val = tokenInp.value.trim();
                tokenStatus.className = 'gp-md-status is-sub';
                tokenStatus.textContent = '正在验证 Token（GET /v1/me）…';
                testTokenBtn.disabled = true;
                try {
                    const res = await verifyTouchGalToken(val);
                    tokenStatus.className = 'gp-md-status is-ok';
                    tokenStatus.textContent = `✓ ${res.summary}`;
                } catch (e) {
                    tokenStatus.className = 'gp-md-status is-err';
                    tokenStatus.textContent = `✕ ${describeError(e, 'TouchGal')}`;
                } finally {
                    testTokenBtn.disabled = false;
                }
            }
        });
        const saveTokenBtn = h('button', {
            type: 'button',
            className: 'gp-md-btn is-pri',
            text: '保存',
            onClick: () => {
                const val = tokenInp.value.trim();
                setToken(val);
                tokenStatus.className = 'gp-md-status is-ok';
                tokenStatus.textContent = val ? '✓ Token 已保存，并已清理旧 TouchGal 缓存' : '✓ Token 已清空';
                updateCacheBadge();
            }
        });

        // --- 区块 2：Aria2 / Motrix JSON-RPC ---
        let currentPreset = rpc.preset || 'aria2';
        const rpcUrlInp = h('input', {
            className: 'gp-md-inp',
            type: 'text',
            placeholder: 'http://127.0.0.1:6800/jsonrpc',
            value: rpc.url || RPC_PRESETS.aria2.url
        });
        const rpcSecretInp = h('input', {
            className: 'gp-md-inp',
            type: 'password',
            placeholder: '可选 RPC Secret（未设置可留空）',
            value: rpc.secret || ''
        });
        const rpcAutoChk = h('input', { type: 'checkbox', checked: Boolean(rpc.autoPush) });
        const rpcSubdirChk = h('input', { type: 'checkbox', checked: Boolean(rpc.createSubdir) });
        const rpcBaseDirInp = h('input', {
            className: 'gp-md-inp',
            type: 'text',
            placeholder: '可选基础下载目录（如 D:\\Galgame 或 /downloads）',
            value: rpc.baseDir || ''
        });
        const rpcStatus = h('div', { className: 'gp-md-status is-sub' });

        const presetBtns = {};
        const syncPresetUI = key => {
            currentPreset = key;
            for (const [k, b] of Object.entries(presetBtns)) {
                b.classList.toggle('is-active', k === key);
            }
        };
        const segRow = h('div', { className: 'gp-md-seg' },
            ...Object.entries(RPC_PRESETS).map(([k, info]) => {
                const b = h('button', {
                    type: 'button',
                    className: `gp-md-btn${k === currentPreset ? ' is-active' : ''}`,
                    text: k === 'aria2' ? 'Aria2 (6800)' : k === 'motrix' ? 'Motrix (16800)' : '自定义 / NAS',
                    onClick: () => {
                        syncPresetUI(k);
                        if (info.url) rpcUrlInp.value = info.url;
                        else rpcUrlInp.focus();
                    }
                });
                presetBtns[k] = b;
                return b;
            })
        );
        rpcUrlInp.addEventListener('input', () => {
            const v = rpcUrlInp.value.trim();
            if (v === RPC_PRESETS.aria2.url) syncPresetUI('aria2');
            else if (v === RPC_PRESETS.motrix.url) syncPresetUI('motrix');
            else syncPresetUI('custom');
        });

        const readDraftRpc = () => ({
            preset: currentPreset,
            url: rpcUrlInp.value.trim(),
            secret: rpcSecretInp.value.trim(),
            autoPush: rpcAutoChk.checked,
            createSubdir: rpcSubdirChk.checked,
            baseDir: rpcBaseDirInp.value.trim()
        });

        const testRpcBtn = h('button', {
            type: 'button',
            className: 'gp-md-btn',
            text: '测试连接',
            onClick: async () => {
                const draft = readDraftRpc();
                rpcStatus.className = 'gp-md-status is-sub';
                rpcStatus.textContent = '正在测试连接（aria2.getVersion）…';
                testRpcBtn.disabled = true;
                try {
                    const info = await testAria2Connection(draft);
                    rpcStatus.className = 'gp-md-status is-ok';
                    rpcStatus.textContent = `✓ 连接成功 · ${getRpcDisplayName(draft)} / Aria2 ${info.version}`;
                } catch (e) {
                    rpcStatus.className = 'gp-md-status is-err';
                    rpcStatus.textContent = `✕ ${e.message || '连接失败'}`;
                } finally {
                    testRpcBtn.disabled = false;
                }
            }
        });
        const saveRpcBtn = h('button', {
            type: 'button',
            className: 'gp-md-btn is-pri',
            text: '保存 RPC 设置',
            onClick: () => {
                const draft = readDraftRpc();
                if (!isValidHttpUrl(draft.url)) {
                    rpcStatus.className = 'gp-md-status is-err';
                    rpcStatus.textContent = '✕ 请输入有效的 http:// 或 https:// JSON-RPC 地址';
                    return;
                }
                setRpcCfg(draft);
                const dirNote = draft.createSubdir
                    ? (draft.baseDir ? ' · 指定目录并按作品建子目录' : ' · 默认目录下按作品建子目录')
                    : (draft.baseDir ? ' · 指定下载目录' : '');
                rpcStatus.className = 'gp-md-status is-ok';
                rpcStatus.textContent = `✓ 已保存（${getRpcDisplayName(draft)} · ${formatRpcHost(draft.url)}${draft.autoPush ? ' · 自动直推' : ''}${dirNote}）`;
            }
        });

        // --- 区块 3：智能直达与扩展外站 ---
        const smartChk = h('input', {
            type: 'checkbox',
            checked: isSmartOn(),
            onChange: () => {
                setSmartOn(smartChk.checked);
                schedule(true);
                showToast(`智能直达详情页已${smartChk.checked ? '开启' : '关闭'}`);
            }
        });

        const extLabels = {
            vndb: 'VNDB（视觉小说数据库）',
            bangumi: 'Bangumi（番组计划）',
            hitomi: 'Hitomi（CG / 画廊检索）',
            steam: 'Steam（商店页面）'
        };
        const extGrid = h('div', { className: 'gp-md-grid' },
            ...EXT_SITE_ORDER.map(k => {
                const chk = h('input', {
                    type: 'checkbox',
                    checked: Boolean(ext[k]),
                    onChange: () => {
                        const next = { ...getExtSites(), [k]: chk.checked };
                        setExtSites(next);
                        schedule(true);
                    }
                });
                return h('label', { className: 'gp-md-chk' }, chk, extLabels[k]);
            })
        );

        // --- 区块 4：本地缓存 ---
        const cacheInfoSpan = h('span', { className: 'gp-pop-sub' });
        const updateCacheBadge = () => {
            cacheInfoSpan.textContent = `当前本地缓存：${cacheCount()} 条（用于加速跨站匹配与资源解析）`;
        };
        updateCacheBadge();
        const clearCacheBtn = h('button', {
            type: 'button',
            className: 'gp-md-btn',
            text: '清空全部缓存',
            onClick: () => {
                cacheClearAll();
                updateCacheBadge();
                showToast('全部本地缓存已清空');
            }
        });

        const card = h('div', { className: 'gp-md-card', onClick: e => e.stopPropagation() },
            h('div', { className: 'gp-md-hd' },
                h('h3', { className: 'gp-md-title', text: 'GalPortal 设置（v1.0.1）' }),
                h('button', { type: 'button', className: 'gp-md-close', text: '×', title: '关闭 (Esc)', onClick: closeModal })
            ),
            h('div', { className: 'gp-md-sec' },
                h('div', { className: 'gp-md-sec-t' },
                    h('span', { text: '1. TouchGal API Token（智能匹配本体与补丁）' }),
                    h('a', { href: 'https://developer.touchgal.com', target: '_blank', rel: 'noopener noreferrer', text: '获取 Token ↗' })
                ),
                h('div', { className: 'gp-md-row' }, tokenInp, toggleTokenBtn, testTokenBtn, saveTokenBtn),
                tokenStatus
            ),
            h('div', { className: 'gp-md-sec' },
                h('div', { className: 'gp-md-sec-t' }, h('span', { text: '2. Aria2 / Motrix JSON-RPC 下载推送' })),
                segRow,
                h('div', { className: 'gp-md-row' }, rpcUrlInp),
                h('div', { className: 'gp-md-row' }, rpcSecretInp),
                h('div', { className: 'gp-md-row' },
                    h('label', { className: 'gp-md-chk' }, rpcAutoChk, '获取直链后自动直推 RPC')
                ),
                h('div', { className: 'gp-md-row' },
                    h('label', { className: 'gp-md-chk' }, rpcSubdirChk, '按作品名自动建子目录')
                ),
                h('div', { className: 'gp-md-row' }, rpcBaseDirInp),
                h('div', { className: 'gp-md-hint', text: '提示：填写基础目录则下载到该目录，留空则沿用下载器默认目录；开启“建子目录”后（无论是否填写基础目录）均会自动按作品名创建子文件夹。' }),
                h('div', { className: 'gp-md-row', style: { marginTop: '8px' } }, testRpcBtn, saveRpcBtn),
                rpcStatus
            ),
            h('div', { className: 'gp-md-sec' },
                h('div', { className: 'gp-md-sec-t' }, h('span', { text: '3. 智能直达与扩展外站（默认仅显示清爽三站）' })),
                h('label', { className: 'gp-md-chk' }, smartChk, '开启智能直达详情页（关闭时直接打开目标站搜索页）'),
                extGrid
            ),
            h('div', { className: 'gp-md-sec' },
                h('div', { className: 'gp-md-sec-t' }, h('span', { text: '4. 本地缓存管理' })),
                h('div', { className: 'gp-md-row', style: { justifyContent: 'space-between' } }, cacheInfoSpan, clearCacheBtn)
            )
        );

        const overlay = h('div', { id: ID_MODAL, onClick: closeModal }, card);
        document.body.appendChild(overlay);
    }

    if (typeof GM_registerMenuCommand === 'function') {
        GM_registerMenuCommand('⚙ 打开 GalPortal 设置', openSettingsModal);
        GM_registerMenuCommand('🗑 清空全部本地缓存', () => {
            cacheClearAll();
            showToast('GalPortal 本地缓存已清空');
        });
    }

    // ==================== 11. 标题复制、原名反查与工具栏事件委托 ====================
    async function copyText(text) {
        if (navigator.clipboard && isSecureContext) {
            try { await navigator.clipboard.writeText(text); return true; } catch { /* fallback */ }
        }
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;left:-9999px;opacity:0;';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch { ok = false; }
        ta.remove();
        return ok;
    }

    function bindHoverCopy(el, text) {
        if (!el || !text) return;
        el.dataset.gpCopy = text;
        if (el.dataset.gpCopyBound) return;
        el.dataset.gpCopyBound = '1';
        el.classList.add('gp-copyable');
        // VNDB 及第三方 VNDB 标题脚本会将 h1/a 的 title 属性直接渲染到正文，VNDB 下改用 aria-label 避免污染标题
        if (SITE === 'vndb') {
            if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', '悬停选中，点击复制标题');
        } else if (!el.title) {
            el.title = '悬停选中，点击复制标题';
        }

        el.addEventListener('mouseenter', () => {
            const sel = getSelection();
            if (!sel) return;
            const r = document.createRange();
            r.selectNodeContents(el);
            sel.removeAllRanges();
            sel.addRange(r);
        });
        el.addEventListener('mouseleave', () => {
            const sel = getSelection();
            if (sel?.rangeCount && el.contains(sel.anchorNode)) sel.removeAllRanges();
        });
        el.addEventListener('click', async e => {
            if (e.target !== el && e.target.closest('a, button')) return;
            const ok = await copyText(el.dataset.gpCopy || el.textContent.trim());
            const r = el.getBoundingClientRect();
            showToast(ok ? '已复制标题' : '复制失败', e.clientX || r.left + r.width / 2, e.clientY ? e.clientY - 10 : r.top);
        });
    }

    function getNearJaFromDom(h1) {
        const txt = h1.textContent.trim();
        if (KANA_RE.test(txt)) return txt;
        const gp = h1.parentElement?.parentElement;
        const near = gp && gp !== document.body ? gp : h1.parentElement;
        const sec = h1.closest('section, article');
        const main = h1.closest('main');
        const scopes = [];
        for (const box of [near, sec, main]) {
            if (box && !scopes.includes(box)) scopes.push(box);
        }
        if (!scopes.length && document.body) scopes.push(document.body);
        if (!scopes.length) return '';
        let hr = null;
        const visited = new Set();
        for (const box of scopes) {
            for (const el of box.querySelectorAll('span, p, div, h2')) {
                if (el.children.length || el === h1 || visited.has(el)) continue;
                visited.add(el);
                const s = el.textContent.trim();
                if (s.length < 2 || s.length > 100 || !KANA_RE.test(s)) continue;
                if (el.closest(`.${CLS_BAR}`)) continue;
                if (!hr) hr = h1.getBoundingClientRect();
                const er = el.getBoundingClientRect();
                if (er.top >= hr.top - 10 && er.top <= hr.bottom + 220) return s;
            }
        }
        return '';
    }

    async function getJaViaCrossSite(q, aliases = []) {
        const cached = cacheGet('cross_ja', q);
        if (cached) {
            return typeof cached === 'string'
                ? { jaTitle: cached, aliases: [], kunId: '' }
                : {
                    jaTitle: cached.jaTitle || '',
                    aliases: Array.isArray(cached.aliases) ? cached.aliases : [],
                    kunId: cached.kunId || ''
                };
        }
        return withInFlight(`cross_ja:${normKey(q) || q}`, async () => {
            const cachedAgain = cacheGet('cross_ja', q);
            if (cachedAgain) {
                return typeof cachedAgain === 'string'
                    ? { jaTitle: cachedAgain, aliases: [], kunId: '' }
                    : {
                        jaTitle: cachedAgain.jaTitle || '',
                        aliases: Array.isArray(cachedAgain.aliases) ? cachedAgain.aliases : [],
                        kunId: cachedAgain.kunId || ''
                    };
            }
            try {
                const kList = await resolveCandidates('kungal', q, aliases);
                const kHit = pickConfident(kList) || kList?.[0];
                if (kHit?.score >= 0.72) {
                    const hitAliases = Array.isArray(kHit.aliases) && kHit.aliases.length
                        ? kHit.aliases
                        : [kHit.title, kHit.subtitle].filter(Boolean);
                    if (kHit.jaTitle) {
                        const pack = { jaTitle: kHit.jaTitle, aliases: hitAliases, kunId: kHit.id || '' };
                        cacheSet('cross_ja', q, pack);
                        return pack;
                    }
                    if (kHit.id) {
                        try {
                            const work = await fetchNextMoeWork(kHit.id);
                            if (work?.jaTitle) {
                                const pack = { jaTitle: work.jaTitle, aliases: work.aliases || [], kunId: kHit.id };
                                cacheSet('cross_ja', q, pack);
                                return pack;
                            }
                        } catch { /* fallback to search subtitle */ }
                    }
                    const ja = kHit.subtitle || (KANA_RE.test(kHit.title) ? kHit.title : '');
                    if (ja) {
                        const pack = { jaTitle: ja, aliases: hitAliases, kunId: kHit.id || '' };
                        cacheSet('cross_ja', q, pack);
                        return pack;
                    }
                }
            } catch { /* ignore */ }
            try {
                const vList = await resolveCandidates('vndb', q, aliases);
                const vHit = pickConfident(vList) || vList?.[0];
                if (vHit?.score >= 0.72 && KANA_RE.test(vHit.title)) {
                    const pack = { jaTitle: vHit.title, aliases: [vHit.title, vHit.subtitle].filter(Boolean), kunId: '' };
                    cacheSet('cross_ja', q, pack);
                    return pack;
                }
            } catch { /* ignore */ }
            return { jaTitle: '', aliases: [], kunId: '' };
        });
    }

    async function resolveQuery(payload) {
        const { target, q, ctx } = payload;
        let ja = ctx?.jaTitle ? cleanText(ctx.jaTitle) : '';
        let kunId = ctx?.kunId || '';
        const extraAliases = new Set((ctx?.aliases || []).map(cleanText).filter(Boolean));

        // KunGal 页按需通过 NextMoe /works/{id} 拿精准日文原名与全量别名
        if (SITE === 'kungal' && kunId) {
            try {
                const work = await fetchNextMoeWork(kunId);
                if (work) {
                    if (work.jaTitle) ja = cleanText(work.jaTitle);
                    work.aliases.forEach(a => { const c = cleanText(a); if (c) extraAliases.add(c); });
                }
            } catch { /* fallback to DOM title */ }
        }

        const preferJa = SITE === 'kungal' || target === '2dfan' || target === 'patch' || target === 'hitomi' || target === 'touchgal' || target === 'vndb' || target === 'bangumi';
        if (preferJa && !ja && !KANA_RE.test(q)) {
            const cross = await getJaViaCrossSite(q, [...extraAliases]);
            if (cross.jaTitle && cleanText(cross.jaTitle) !== q) ja = cleanText(cross.jaTitle);
            if (!kunId && cross.kunId) kunId = cross.kunId;
            cross.aliases.forEach(a => { const c = cleanText(a); if (c) extraAliases.add(c); });
        }

        if (ja && preferJa) {
            extraAliases.add(q);
            extraAliases.delete(ja);
            return { primary: ja, aliases: [...extraAliases], kunId };
        }
        if (ja && ja !== q) extraAliases.add(ja);
        extraAliases.delete(q);
        return { primary: q, aliases: [...extraAliases], kunId };
    }

    const SITE_META = {
        '2dfan':  { label: '2DFan',    url: q => `${DF_ORIGIN}/search?keyword=${q}` },
        kungal:   { label: 'KunGal',   url: q => `https://www.kungal.com/search?keywords=${q}&type=galgame` },
        touchgal: { label: 'TouchGal', url: q => `${TG_ORIGIN}/search?keyword=${q}` },
        vndb:     { label: 'VNDB',     url: q => `https://vndb.org/v?q=${q}` },
        bangumi:  { label: 'Bangumi',  url: q => `https://bgm.tv/subject_search/${q}?cat=4` },
        hitomi:   { label: 'Hitomi',   url: q => `https://hitomi.la/search.html?${q}` },
        steam:    { label: 'Steam',    url: q => `https://store.steampowered.com/search/?term=${q}` }
    };

    function getBarTargets(currentSite) {
        const core = ['2dfan', 'kungal', 'touchgal'].filter(s => s !== currentSite);
        const ext = getExtSites();
        const extra = EXT_SITE_ORDER.filter(s => ext[s] && s !== currentSite);
        return [...core, ...extra];
    }

    function createSiteBtn(target, searchText, ctx, smartOn = isSmartOn()) {
        const meta = SITE_META[target];
        const a = h('a', {
            className: CLS_BTN,
            dataset: { gpT: target },
            href: meta.url(encodeURIComponent(searchText)),
            target: '_blank',
            rel: 'noopener noreferrer',
            title: `${smartOn ? '智能直达' : '搜索'} ${meta.label}：${searchText}`
        },
            h('span', { className: 'gp-dot' }),
            h('span', { text: meta.label }),
            SVG_ARROW.cloneNode(true)
        );
        btnPayloads.set(a, { kind: 'jump', target, q: searchText, ctx, fallback: a.href, label: meta.label });
        return a;
    }

    function createActionBtn(kind, searchText, ctx) {
        if (kind === 'download') {
            const b = h('button', {
                type: 'button',
                className: CLS_BTN,
                dataset: { gpT: 'download' },
                title: '解析 TouchGal 官方本体直链（支持 Aria2 / Motrix RPC 推送）'
            },
                SVG_DL.cloneNode(true),
                h('span', { text: '下载' })
            );
            btnPayloads.set(b, { kind: 'download', target: 'touchgal', q: searchText, ctx, label: 'TouchGal' });
            return b;
        }
        if (kind === 'patch') {
            const b = h('button', {
                type: 'button',
                className: CLS_BTN,
                dataset: { gpT: 'patch' },
                title: '聚合查看 2DFan 与 TouchGal 汉化/功能补丁'
            },
                SVG_PATCH.cloneNode(true),
                h('span', { text: '补丁' })
            );
            btnPayloads.set(b, { kind: 'patch', target: 'patch', q: searchText, ctx, label: '补丁' });
            return b;
        }
        const b = h('button', {
            type: 'button',
            className: `${CLS_BTN} is-icon`,
            dataset: { gpT: 'settings' },
            title: '打开 GalPortal 设置（Token / Aria2 / Motrix / 扩展外站）'
        }, SVG_GEAR.cloneNode(true));
        btnPayloads.set(b, { kind: 'settings' });
        return b;
    }

    function createMiniGroup(searchText, ctx = {}) {
        const kunBtn = h('a', {
            className: CLS_MINI,
            dataset: { gpT: 'kungal' },
            href: SITE_META.kungal.url(encodeURIComponent(searchText)),
            target: '_blank',
            rel: 'noopener noreferrer',
            title: `智能直达 KunGal：${searchText}`
        },
            h('span', { className: 'gp-dot' }),
            h('span', { text: 'Kun' })
        );
        btnPayloads.set(kunBtn, { kind: 'jump', target: 'kungal', q: searchText, ctx, fallback: kunBtn.href, label: 'KunGal' });

        const dlBtn = h('button', {
            type: 'button',
            className: CLS_MINI,
            dataset: { gpT: 'download' },
            title: `解析 TouchGal 官方下载：${searchText}`
        },
            h('span', { className: 'gp-dot' }),
            h('span', { text: 'TG↓' })
        );
        btnPayloads.set(dlBtn, { kind: 'download', target: 'touchgal', q: searchText, ctx, label: 'TouchGal' });

        return h('span', { className: CLS_MINI_GROUP }, kunBtn, dlBtn);
    }

    function mountBar(targetEl, siteId, searchText, ctx = {}) {
        if (!targetEl?.parentNode || !searchText) return null;
        ensureStyles();
        const targets = getBarTargets(siteId);
        const smartOn = isSmartOn();
        const ctxSig = [
            ctx.dfId || '',
            ctx.kunId || '',
            ctx.tgId || '',
            ctx.jaTitle || '',
            Array.isArray(ctx.aliases) ? ctx.aliases.join('\x1f') : ''
        ].join('|');
        const key = `${siteId}|${location.pathname}|${searchText}|${targets.join(',')}|${smartOn ? 1 : 0}|${ctxSig}`;
        const next = targetEl.nextElementSibling;
        if (next?.classList.contains(CLS_BAR)) {
            if (next.dataset.gpKey === key) return next;
            next.remove();
        }
        const bar = h('div', { className: CLS_BAR, dataset: { gpSite: siteId, gpKey: key } });
        for (const t of targets) bar.appendChild(createSiteBtn(t, searchText, ctx, smartOn));
        bar.append(
            h('span', { className: 'gp-sep', 'aria-hidden': 'true' }),
            createActionBtn('download', searchText, ctx),
            createActionBtn('patch', searchText, ctx),
            createActionBtn('settings', searchText, ctx)
        );
        targetEl.parentNode.insertBefore(bar, targetEl.nextSibling);
        return bar;
    }

    // 处理「下载 ↓」独立流程
    async function handleDownloadAction(btn, payload) {
        const openRes = async game => {
            btn.classList.add('gp-loading');
            const r = btn.getBoundingClientRect();
            showToast(`已定位 ${game.title}，正在后台抓取官方本体…`, r.left + r.width / 2, r.top);
            try {
                const bundle = await fetchTouchGalBundle(game.id);
                if (bundle.commErr) {
                    showToast(describeError(bundle.commErr, 'TouchGal'), r.left + r.width / 2, r.top);
                } else if (!bundle.official.length && bundle.offReason === 'timeout') {
                    showToast('TouchGal 官方本体后台解析超时，请先手动访问站点确认验证状态', r.left + r.width / 2, r.top);
                }
                showTouchGalResourcesPopover(btn, game, bundle);
            } catch (e) {
                openTab(`${TG_ORIGIN}/${game.id}?tab=resources#gp-official`, true);
                showToast(`${describeError(e, 'TouchGal')}，已打开资源页`);
            } finally {
                btn.classList.remove('gp-loading');
            }
        };

        // 若当前就在 TouchGal 作品主页，已知 uniqueId 直接拉资源，零搜索开销
        if (payload.ctx?.tgId) {
            await openRes({ id: payload.ctx.tgId, title: payload.ctx.rawTitle || payload.q });
            return;
        }

        const { primary, aliases } = await resolveQuery(payload);
        const fallback = SITE_META.touchgal.url(encodeURIComponent(primary));
        try {
            const cands = await resolveCandidates('touchgal', primary, aliases);
            if (!cands.length) {
                openTab(fallback, true);
                const r = btn.getBoundingClientRect();
                showToast('TouchGal 未精确匹配到该作品，已打开搜索页', r.left + r.width / 2, r.top);
                return;
            }
            const hit = pickConfident(cands);
            if (hit) await openRes(hit);
            else showListPopover(btn, 'TouchGal · 选择作品', cands, fallback, openRes);
        } catch (e) {
            const r = btn.getBoundingClientRect();
            showToast(describeError(e, 'TouchGal'), r.left + r.width / 2, r.top);
            if (e.code === 'NO_TOKEN') openTab(fallback, true);
        }
    }

    // 处理「补丁」独立聚合流程（优先 2DFan，其次 TouchGal；已知站点 ID 与反查并行执行）
    async function handlePatchAction(btn, payload) {
        const workTitle = payload.ctx?.rawTitle || payload.q;
        const r = btn.getBoundingClientRect();
        showToast('正在聚合 2DFan 与 TouchGal 补丁…', r.left + r.width / 2, r.top);

        const knownDfId = payload.ctx?.dfId || '';
        const knownTgId = payload.ctx?.tgId || '';
        const hasToken = Boolean(getToken());
        const needQuery = !knownDfId || (hasToken && !knownTgId);
        const rawMain = cleanText(splitAliasParts(workTitle)[0] || payload.q);

        // 仅当存在未知 ID 且需查询的一侧时才启动日文原名反查，与已知站点补丁拉取完全并行
        const queryPromise = needQuery
            ? resolveQuery({ ...payload, target: 'patch' })
            : Promise.resolve({
                primary: payload.ctx?.jaTitle ? cleanText(payload.ctx.jaTitle) : payload.q,
                aliases: payload.ctx?.aliases || []
            });

        const fetchDf = async () => {
            let subjectId = knownDfId;
            if (!subjectId) {
                const { primary, aliases } = await queryPromise;
                const dfAliases = [...new Set([rawMain, ...aliases].filter(x => x && x !== primary))];
                const list = await resolveCandidates('2dfan', primary, dfAliases);
                const hit = pickConfident(list) || (list[0]?.score >= 0.72 ? list[0] : null);
                if (hit?.id) subjectId = hit.id;
            }
            if (!subjectId) return { subjectId: '', items: [] };
            const items = await fetch2DFanPatches(subjectId);
            return { subjectId, items };
        };

        const fetchTg = async () => {
            if (!hasToken) return { status: 'no_token', gameId: '', items: [] };
            let gameId = knownTgId;
            if (!gameId) {
                const { primary, aliases } = await queryPromise;
                const list = await resolveCandidates('touchgal', primary, aliases);
                const hit = pickConfident(list) || (list[0]?.score >= 0.72 ? list[0] : null);
                if (hit?.id) gameId = hit.id;
            }
            if (!gameId) return { status: 'not_found', gameId: '', items: [] };
            const res = await fetchTouchGalPatches(gameId);
            return { status: res.status, gameId, items: res.items };
        };

        const [dfRes, tgRes] = await Promise.allSettled([fetchDf(), fetchTg()]);
        let searchKeyword = payload.ctx?.jaTitle ? cleanText(payload.ctx.jaTitle) : payload.q;
        if (needQuery) {
            try {
                const qInfo = await queryPromise;
                if (qInfo?.primary) searchKeyword = qInfo.primary;
            } catch { /* keep fallback keyword */ }
        }
        const df = dfRes.status === 'fulfilled'
            ? dfRes.value
            : { subjectId: knownDfId, items: [], error: describeError(dfRes.reason, '2DFan') };
        const tg = tgRes.status === 'fulfilled'
            ? tgRes.value
            : { status: 'error', gameId: knownTgId, items: [], error: describeError(tgRes.reason, 'TouchGal') };

        const firstErr = tg.error || df.error;
        if (firstErr) showToast(firstErr, r.left + r.width / 2, r.top);
        showPatchesPopover(btn, workTitle, { df, tg, searchKeyword });
    }

    document.addEventListener('click', async e => {
        const pop = document.getElementById(ID_POP);
        const btn = e.target?.closest?.(`.${CLS_BTN}, .${CLS_MINI}`) || null;
        if (pop && !pop.contains(e.target) && !btn) closePop();
        if (!btn) return;

        const payload = btnPayloads.get(btn);
        if (!payload) return;

        if (payload.kind === 'settings') {
            e.preventDefault();
            e.stopPropagation();
            openSettingsModal();
            return;
        }

        if (payload.kind === 'jump') {
            if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            if (!isSmartOn() || !SMART_SITES.has(payload.target)) {
                closePop();
                if (btn.classList.contains(CLS_MINI)) e.stopPropagation();
                return;
            }
        }

        if (btn.classList.contains('gp-loading')) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }

        e.preventDefault();
        e.stopPropagation();
        closePop();
        btn.classList.add('gp-loading');

        try {
            if (payload.kind === 'download') {
                await handleDownloadAction(btn, payload);
                return;
            }
            if (payload.kind === 'patch') {
                await handlePatchAction(btn, payload);
                return;
            }

            // 普通跨站智能跳转
            // KunGal 页已知 kunId 且目标为扩展外站时，先直查 NextMoe /links，命中即免查 fetchNextMoeWork
            let checkedKunLinks = false;
            if (SITE === 'kungal' && payload.ctx?.kunId && ['vndb', 'bangumi', 'steam'].includes(payload.target)) {
                checkedKunLinks = true;
                try {
                    const links = await fetchNextMoeLinks(payload.ctx.kunId);
                    if (links?.[payload.target]) {
                        openTab(links[payload.target], true);
                        return;
                    }
                } catch { /* fallback to normal search */ }
            }

            const { primary, aliases, kunId } = await resolveQuery(payload);
            const fallback = SITE_META[payload.target]?.url(encodeURIComponent(primary)) || payload.fallback;

            // 扩展外站优先查 NextMoe /links 精确 ID 直达（透传反查得到的 kunId，避免重复检索 KunGal）
            if (!checkedKunLinks) {
                const exactUrl = await tryNextMoeExactLink(payload.target, primary, aliases, payload.ctx, kunId);
                if (exactUrl) {
                    openTab(exactUrl, true);
                    return;
                }
            }

            try {
                const cands = await resolveCandidates(payload.target, primary, aliases);
                if (!cands.length) {
                    openTab(fallback, true);
                    const r = btn.getBoundingClientRect();
                    showToast(`${payload.label} 未精确匹配，已打开搜索页`, r.left + r.width / 2, r.top);
                    return;
                }
                const hit = pickConfident(cands);
                if (hit) openTab(hit.url, true);
                else showListPopover(btn, `${payload.label} 候选条目`, cands, fallback);
            } catch (err) {
                const r = btn.getBoundingClientRect();
                showToast(describeError(err, payload.label), r.left + r.width / 2, r.top);
                openTab(fallback, true);
            }
        } finally {
            btn.classList.remove('gp-loading');
        }
    });

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            if (document.getElementById(ID_MODAL)) closeModal();
            else closePop();
        }
    });

    // ==================== 12. 四站页面处理器（2DFan / KunGal / TouchGal / VNDB） ====================
    let mainObs = null;
    let routeChangedAt = Date.now();
    let kungalTitleDirty = false;
    let tgTitleDirty = false;

    const vndbState = { path: '', h1: null, raw: '', bar: null, settingsVer: -1 };
    const kungalState = { path: '', h1: null, raw: '', bar: null, settingsVer: -1, hasJa: false, hasAliasBlock: false };
    const tgWorkState = { path: '', h1: null, raw: '', bar: null, settingsVer: -1, hasJa: false };
    const tgResState = { path: '', dlBar: null, body: null, bodyChildCount: -1 };

    function readFirstTextLine(el) {
        if (!el) return '';
        let buf = '';
        for (const node of el.childNodes) {
            if (node.nodeType === 3) {
                buf += node.nodeValue || '';
            } else if (node.nodeType === 1) {
                if (node.tagName === 'BR') {
                    const line = buf.trim();
                    if (line) return line;
                    buf = '';
                } else if (/^(?:DIV|P|LI|TR|BLOCKQUOTE|HR)$/.test(node.tagName)) {
                    const line = buf.trim();
                    if (line) return line;
                    buf = '';
                    const inner = readFirstTextLine(node);
                    if (inner) return inner;
                } else {
                    buf += node.textContent || '';
                }
            }
        }
        return buf.split(/\r?\n/).map(s => s.trim()).find(Boolean) || '';
    }

    function pickNonFlexAnchor(h1) {
        const parent = h1?.parentElement;
        if (!parent || /^(MAIN|ARTICLE|SECTION|BODY)$/i.test(parent.tagName)) return h1;
        try {
            const st = getComputedStyle(parent);
            if (st.display.includes('flex') && !st.flexDirection.startsWith('column')) return parent;
        } catch { /* ignore */ }
        if (parent.className && typeof parent.className === 'string' && /\bflex\b/.test(parent.className) && !/\bflex-col\b/.test(parent.className)) {
            return parent;
        }
        return h1;
    }

    function handleVNDB() {
        const path = location.pathname;
        if (!/^\/v\d+/.test(path)) return;
        if (
            vndbState.bar?.isConnected &&
            vndbState.h1?.isConnected &&
            vndbState.path === path &&
            vndbState.settingsVer === settingsVer &&
            vndbState.h1.textContent.trim() === vndbState.raw
        ) {
            return;
        }
        const h1 = document.querySelector('main article h1, main h1, h1[lang="ja"], #vtitle h1, article h1');
        if (!h1) return;
        const altH2 = document.querySelector('main h2.alttitle, h2.alttitle')?.textContent.trim() || '';
        const jaSpan = document.querySelector('.titles span[lang="ja"]')?.textContent.trim() || '';
        const cell = document.querySelector('.titles .title td:last-child');
        const cellLine = readFirstTextLine(cell) || cell?.textContent.trim() || '';
        const h1Text = h1.textContent.trim();
        const h1OrigTitle = (h1.getAttribute('title') || '').trim();
        const raw = jaSpan || (KANA_RE.test(altH2) ? altH2 : '') || (KANA_RE.test(h1OrigTitle) ? h1OrigTitle : '') || cellLine || h1Text;
        const aliasSet = new Set([h1Text, h1OrigTitle, altH2, cellLine]);
        for (const sp of document.querySelectorAll('.titles span[lang^="zh"], .titles span[lang="ja"], .titles span[lang="ja-Latn"]')) {
            const t = sp.textContent.trim();
            if (t.length >= 2) aliasSet.add(t);
        }
        let rows = document.querySelectorAll('.vndetails table.stripe tr');
        if (!rows.length) rows = document.querySelectorAll('table.stripe tr');
        for (const tr of rows) {
            const firstCell = tr.cells?.[0];
            if (firstCell && /^Aliases$/i.test(firstCell.textContent.trim())) {
                const lastCell = tr.cells?.[tr.cells.length - 1];
                const txt = lastCell?.textContent || '';
                txt.split(/\s*[,，]\s*/).map(s => s.trim()).filter(s => s.length >= 2).forEach(s => aliasSet.add(s));
                break;
            }
        }
        aliasSet.delete('');
        aliasSet.delete(raw);
        const aliases = [...aliasSet];
        const jaTitle = [jaSpan, altH2, raw, ...aliases].find(t => KANA_RE.test(t)) || '';
        bindHoverCopy(h1, raw);
        const bar = mountBar(h1, 'vndb', cleanText(raw), {
            rawTitle: raw,
            jaTitle,
            aliases
        });
        if (bar) {
            vndbState.path = path;
            vndbState.h1 = h1;
            vndbState.raw = h1Text;
            vndbState.bar = bar;
            vndbState.settingsVer = settingsVer;
            // VNDB 静态详情页首挂载完成后断开主 Observer，设置变更时由 schedule(true) 显式刷新
            if (mainObs) {
                mainObs.disconnect();
                mainObs = null;
            }
        }
    }

    function is2DFanListPage() {
        const p = location.pathname;
        return p === '/' ||
            /^\/subjects\/?$/.test(p) ||
            /^\/subjects\/(?:page\/\d+|search)\/?$/.test(p) ||
            /^\/search\/?$/.test(p) ||
            /^\/lists(?:\/|$)/.test(p) ||
            /^\/tags(?:\/|$)/.test(p) ||
            /^\/brands(?:\/|$)/.test(p) ||
            /^\/authors(?:\/|$)/.test(p);
    }

    const DF_EXCLUDE_SEL = 'header, nav, footer, aside, .nexus-right-sidebar, .sidebar-section, .breadcrumb, .nexus-breadcrumb, .pagination, .nav-tabs, .subject-nav, .subject-header, .topic-header, .topic-subject-card, .subject-context-strip, blockquote, .comment-content, .comments';
    function is2DFanListLink(a) {
        if (a.hash || (a.protocol !== 'http:' && a.protocol !== 'https:')) return '';
        const m = SUBJECT_ID_RE.exec(a.pathname || '');
        if (!m) return '';
        if (a.children.length && a.querySelector('img, svg, picture')) return '';
        const txt = a.textContent.trim();
        if (!txt || IGNORE_TXT_RE.test(txt)) return '';
        const isCardTitle = Boolean(a.closest('.subject-card-title'));
        if (txt.length < (isCardTitle ? 1 : 2)) return '';
        if (a.closest(DF_EXCLUDE_SEL)) return '';
        if (isCardTitle) return m[1];
        if (a.closest('h2, h3, h4, h5, h6, [class*="title"], [class*="heading"], [class*="name"]')) return m[1];
        if (!a.closest('p') && a.parentElement?.children.length <= 2 && a.closest('li, article, .media, .subject-card, [class*="item"], [class*="card"], [class*="subject"]')) {
            return m[1];
        }
        return '';
    }

    function scan2DFanList(root) {
        if (!root || root.nodeType !== 1 || !is2DFanListPage()) return;
        const links = root.matches?.('a[href*="/subjects/"]') ? [root] : root.querySelectorAll('a[href*="/subjects/"]');
        if (!links.length) return;
        ensureStyles();
        for (const a of links) {
            if (processedLinks.has(a)) continue;
            processedLinks.add(a);
            const dfId = is2DFanListLink(a);
            if (!dfId || a.nextElementSibling?.classList.contains(CLS_MINI_GROUP)) continue;
            const raw = a.textContent.trim();
            const q = cleanText(raw);
            if (q) a.insertAdjacentElement('afterend', createMiniGroup(q, { dfId, rawTitle: raw }));
        }
    }

    function extract2DFanTopicSubject() {
        // 1) 右侧“所属游戏”卡片 .topic-subject-card
        const cardName = document.querySelector('.topic-subject-card .subject-card-name')?.textContent.trim() || '';
        const cardLink = document.querySelector('.topic-subject-card a[href^="/subjects/"]');
        if (cardName) {
            const dfId = /^\/subjects\/(\d+)/.exec(cardLink?.getAttribute('href') || '')?.[1] || '';
            return { name: cardName, dfId };
        }
        // 2) 标题下方所属游戏条 .subject-context-strip
        const stripLink = document.querySelector('a.subject-context-strip[href^="/subjects/"]');
        const stripName = stripLink?.querySelector('.subject-context-strip__name')?.textContent.trim() || '';
        if (stripName) {
            const dfId = /^\/subjects\/(\d+)/.exec(stripLink.getAttribute('href') || '')?.[1] || '';
            return { name: stripName, dfId };
        }
        // 3) 面包屑 .nexus-breadcrumb a.breadcrumb-link[href^="/subjects/"]
        const crumb = document.querySelector('.nexus-breadcrumb a.breadcrumb-link[href^="/subjects/"]');
        const crumbName = crumb?.textContent.trim() || '';
        if (crumbName) {
            const dfId = /^\/subjects\/(\d+)/.exec(crumb.getAttribute('href') || '')?.[1] || '';
            return { name: crumbName, dfId };
        }
        return null;
    }

    function handle2DFan(roots) {
        if (roots?.length && is2DFanListPage()) {
            roots.forEach(scan2DFanList);
            return;
        }
        const sTitle = document.querySelector('h1.subject-title');
        if (sTitle) {
            const raw = sTitle.textContent.replace(/介绍$/, '').trim();
            bindHoverCopy(sTitle, raw);
            const akaText = document.querySelector('.subject-header .subject-aka, .subject-aka')?.textContent.trim() || '';
            const aliases = splitAliasParts(akaText).filter(a => a !== raw);
            const jaTitle = aliases.find(a => KANA_RE.test(a)) || (KANA_RE.test(raw) ? raw : '');
            const dfId = /^\/subjects\/(\d+)/.exec(location.pathname)?.[1] || '';
            const target = sTitle.closest('.subject-header') || sTitle;
            mountBar(target, '2dfan', cleanText(raw), { dfId, rawTitle: raw, jaTitle, aliases });
        } else {
            const tTitle = document.querySelector('h1.topic-title');
            if (tTitle) {
                const linked = extract2DFanTopicSubject();
                const fallbackRaw = tTitle.textContent.replace(/(?:攻略|介绍|评测|感想|杂谈)$/, '').trim();
                const gameName = linked?.name || fallbackRaw;
                bindHoverCopy(tTitle, gameName || tTitle.textContent.trim());
                const target = tTitle.closest('.topic-header') || tTitle;
                if (gameName) {
                    mountBar(target, '2dfan', cleanText(gameName), {
                        dfId: linked?.dfId || '',
                        rawTitle: gameName,
                        jaTitle: KANA_RE.test(gameName) ? gameName : ''
                    });
                }
            }
        }
        if (roots?.length) roots.forEach(scan2DFanList);
        else if (document.body) scan2DFanList(document.body);
    }

    function isElVisible(el) {
        if (!el) return false;
        if (el.offsetParent !== null) return true;
        try {
            const st = getComputedStyle(el);
            return st.display !== 'none' && st.visibility !== 'hidden' && st.position === 'fixed';
        } catch {
            return false;
        }
    }

    function handleKunGal() {
        const path = location.pathname;
        const m = /^\/galgame\/(\d+)/.exec(path);
        if (!m) {
            kungalState.bar = null;
            kungalState.h1 = null;
            kungalState.path = '';
            document.querySelectorAll(`.${CLS_BAR}[data-gp-site="kungal"]`).forEach(el => el.remove());
            return;
        }
        if (
            kungalState.bar?.isConnected &&
            kungalState.h1?.isConnected &&
            kungalState.path === path &&
            kungalState.settingsVer === settingsVer &&
            kungalState.h1.textContent.trim() === kungalState.raw
        ) {
            if ((kungalState.hasJa && kungalState.hasAliasBlock) || (!kungalTitleDirty && Date.now() - routeChangedAt > 3500)) {
                return;
            }
        }
        kungalTitleDirty = false;
        let h1 = null;
        for (const el of document.querySelectorAll('h1')) {
            if (!el.textContent.trim() || el.closest('header, nav, footer')) continue;
            if (isElVisible(el)) { h1 = el; break; }
        }
        if (!h1) return;
        const raw = h1.textContent.trim();
        bindHoverCopy(h1, raw);
        // KunGal 标题常形如 "CLANNAD | 克兰纳德"，拆分主标题避免带竖线拼装词导致跨站搜索 0 命中
        const parts = splitAliasParts(raw);
        const primaryRaw = parts[0] || raw;
        const aliases = parts.filter(p => p !== primaryRaw);
        const domJa = getNearJaFromDom(h1);
        const jaTitle = parts.find(p => KANA_RE.test(p)) || (KANA_RE.test(domJa) ? (splitAliasParts(domJa).find(p => KANA_RE.test(p)) || domJa) : '');
        // 挂载到 KunGal 别名/原名区块之后，避免夹在标题和别名之间占用或遮挡日文原名
        const titleAnchor = pickNonFlexAnchor(h1);
        let mountTarget = titleAnchor;
        let foundAliasBlock = false;
        const col = titleAnchor.parentElement;
        if (col) {
            const sibs = [...col.children].filter(el => !el.classList.contains(CLS_BAR));
            const titleIdx = sibs.indexOf(titleAnchor);
            const aliasBlock = sibs.slice(titleIdx + 1).find(el =>
                el.querySelector?.('[aria-label="scrollable content"], [role="region"]') ||
                el.matches?.('[class*="relative"], [class*="overflow-y-auto"]') ||
                el.querySelectorAll?.('span[class*="rounded-full"]').length > 0
            );
            if (aliasBlock) {
                mountTarget = aliasBlock;
                foundAliasBlock = true;
            } else if (sibs.length > titleIdx + 1 && col.className && /\bflex-col\b/.test(String(col.className))) {
                mountTarget = sibs[sibs.length - 1];
            }
        }
        // 清理可能挂载在其他旧位置的重复 KunGal 工具栏
        for (const oldBar of document.querySelectorAll(`.${CLS_BAR}[data-gp-site="kungal"]`)) {
            if (oldBar !== mountTarget.nextElementSibling) oldBar.remove();
        }
        const bar = mountBar(mountTarget, 'kungal', cleanText(primaryRaw), {
            kunId: m[1],
            rawTitle: primaryRaw,
            jaTitle,
            aliases
        });
        if (bar) {
            kungalState.path = path;
            kungalState.h1 = h1;
            kungalState.raw = raw;
            kungalState.bar = bar;
            kungalState.settingsVer = settingsVer;
            kungalState.hasJa = Boolean(jaTitle);
            kungalState.hasAliasBlock = foundAliasBlock;
        }
    }

    function findTouchGalWorkHeading() {
        for (const el of document.querySelectorAll('h1')) {
            const txt = el.textContent.trim();
            if (!txt || /^(?:TouchGal|404|Not Found|登录|注册|Sign In|Sign Up)$/i.test(txt)) continue;
            if (el.closest('header, nav, footer, aside, form, [role="dialog"]')) continue;
            if (isElVisible(el)) return el;
        }
        return null;
    }

    let tgOfficialDone = '';
    function handleTouchGal() {
        const path = location.pathname;

        // 1) 自动定位官方推荐下载锚点
        if ((location.hash === '#gp-official' || location.hash === '#cs-official') && tgOfficialDone !== path) {
            const off = [...document.querySelectorAll('span, h2, h3, p')]
                .find(n => /^TouchGal\s+官方\s*[(（]\s*推荐下载\s*[)）]$/i.test(n.textContent.trim()));
            if (off) {
                tgOfficialDone = path;
                off.scrollIntoView({ behavior: 'smooth', block: 'center' });
                showToast('已定位到官方推荐下载');
            }
        }

        // 2) 作品主页：补齐跨站跳转栏与标题悬停复制（已挂载且状态稳定时短路）
        const workMatch = /^\/([a-zA-Z0-9]{8})\/?$/.exec(path);
        if (workMatch && isValidTgWorkId(workMatch[1])) {
            const skipWork =
                tgWorkState.bar?.isConnected &&
                tgWorkState.h1?.isConnected &&
                tgWorkState.path === path &&
                tgWorkState.settingsVer === settingsVer &&
                tgWorkState.h1.textContent.trim() === tgWorkState.raw &&
                (tgWorkState.hasJa || (!tgTitleDirty && Date.now() - routeChangedAt > 3500));
            if (!skipWork) {
                tgTitleDirty = false;
                const h1 = findTouchGalWorkHeading();
                if (h1) {
                    const raw = h1.textContent.trim();
                    bindHoverCopy(h1, raw);
                    const mountTarget = pickNonFlexAnchor(h1);
                    const jaTitle = getNearJaFromDom(h1);
                    const bar = mountBar(mountTarget, 'touchgal', cleanText(raw), {
                        tgId: workMatch[1],
                        rawTitle: raw,
                        jaTitle,
                        aliases: splitAliasParts(raw)
                    });
                    if (bar) {
                        tgWorkState.path = path;
                        tgWorkState.h1 = h1;
                        tgWorkState.raw = raw;
                        tgWorkState.bar = bar;
                        tgWorkState.settingsVer = settingsVer;
                        tgWorkState.hasJa = Boolean(jaTitle);
                    }
                }
            }
        } else {
            tgWorkState.bar = null;
            tgWorkState.h1 = null;
            tgWorkState.path = '';
            document.querySelectorAll(`.${CLS_BAR}[data-gp-site="touchgal"]`).forEach(el => el.remove());
        }

        // 3) 资源详情页：注入一键解析下载按钮（点击时实时重读 DOM，不持有过期闭包 sec）
        const resMatch = /^\/([a-zA-Z0-9]{8})\/resource\/\d+\/?$/.exec(path);
        if (!resMatch || !isValidTgWorkId(resMatch[1])) {
            tgResState.dlBar = null;
            tgResState.body = null;
            tgResState.path = '';
            document.querySelectorAll(`.${CLS_DL_BAR}`).forEach(el => el.remove());
            return;
        }
        if (
            tgResState.dlBar?.isConnected &&
            tgResState.path === path &&
            tgResState.body?.isConnected &&
            tgResState.body.childElementCount === tgResState.bodyChildCount &&
            Date.now() - routeChangedAt > 3500
        ) {
            return;
        }
        const sec = readDownloadSectionFromDom(document);
        if (!sec || (!sec.direct.length && !sec.pans.length && !sec.ext.length)) return;

        const btnText = sec.pans.length && sec.direct.length
            ? `解析全部下载源 (${sec.direct.length + sec.pans.length})`
            : sec.pans.length
                ? '解析 TouchGal 资源盘并下载'
                : sec.direct.length
                    ? `获取直链下载 (${sec.direct.length})`
                    : `查看外部网盘 (${sec.ext.length})`;

        const existingBar = sec.heading.parentElement?.querySelector(`.${CLS_DL_BAR}`);
        if (existingBar) {
            const lbl = existingBar.querySelector('button span');
            if (lbl && lbl.textContent !== btnText) lbl.textContent = btnText;
            tgResState.path = path;
            tgResState.dlBar = existingBar;
            tgResState.body = sec.body || null;
            tgResState.bodyChildCount = sec.body?.childElementCount ?? -1;
            return;
        }

        ensureStyles();
        const dlBtn = h('button', {
            type: 'button',
            className: CLS_BTN,
            dataset: { gpT: 'download' },
            onClick: async e => {
                e.stopPropagation();
                if (dlBtn.classList.contains('gp-loading')) return;
                closePop();
                dlBtn.classList.add('gp-loading');
                try {
                    // 点击瞬间实时重读 DOM，确保拿到完整渲染后的所有直链/网盘/提取码
                    const latestSec = readDownloadSectionFromDom(document);
                    const workTitle = findTouchGalWorkHeading()?.textContent.trim()
                        || document.title.replace(/\s*[-|–—]\s*TouchGal.*$/i, '').trim();
                    await handleParsedLinks(dlBtn, latestSec, location.href, workTitle);
                } finally {
                    dlBtn.classList.remove('gp-loading');
                }
            }
        }, SVG_DL.cloneNode(true), h('span', { text: btnText }));

        const bar = h('div', { className: CLS_DL_BAR }, dlBtn);
        sec.heading.insertAdjacentElement('afterend', bar);
        tgResState.path = path;
        tgResState.dlBar = bar;
        tgResState.body = sec.body || null;
        tgResState.bodyChildCount = sec.body?.childElementCount ?? -1;
    }

    // ==================== 13. 调度、主题同步与 SPA / Turbo 路由监听 ====================
    const pendingRoots = new Set();
    let fullScan = true;
    let rafId = 0;
    let debounceId = 0;
    let maxWaitId = 0;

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

    function flushSchedule() {
        clearTimeout(debounceId);
        debounceId = 0;
        clearTimeout(maxWaitId);
        maxWaitId = 0;
        if (!rafId) rafId = requestAnimationFrame(runWork);
    }

    function schedule(full = false) {
        if (full) fullScan = true;
        clearTimeout(debounceId);
        debounceId = setTimeout(flushSchedule, 120);
        if (!maxWaitId) maxWaitId = setTimeout(flushSchedule, 400);
    }

    // 首次扫描（仅在挂载 UI 时通过 ensureStyles 惰性初始化主题同步，无 UI 页面零开销）
    runWork();

    const isOwnSelf = el => Boolean(
        el && el.nodeType === 1 && (
            el.id === ID_TOAST || el.id === ID_STYLE || el.id === ID_POP || el.id === ID_MODAL ||
            el.classList?.contains(CLS_BAR) || el.classList?.contains(CLS_MINI) ||
            el.classList?.contains(CLS_MINI_GROUP) || el.classList?.contains(CLS_DL_BAR)
        )
    );

    const isOwn = n => {
        const el = n?.nodeType === 1 ? n : n?.parentElement;
        if (!el) return false;
        if (isOwnSelf(el)) return true;
        return Boolean(el.closest?.(`#${ID_TOAST}, #${ID_POP}, #${ID_MODAL}, .${CLS_BAR}, .${CLS_MINI_GROUP}, .${CLS_DL_BAR}`));
    };

    let lastHref = location.href;
    const onRoute = () => {
        if (location.href === lastHref) return;
        lastHref = location.href;
        routeChangedAt = Date.now();
        kungalTitleDirty = true;
        tgTitleDirty = true;
        closePop();
        if (themeInitialized) scheduleThemeSync();
        schedule(true);
    };

    // 挂载到 documentElement：
    // 1) 兼容 2DFan Hotwire Turbo 整棵替换 document.body 后仍持续监听不失联；
    // 2) 仅在 Vue (KunGal) / React (TouchGal) 开启 characterData，VNDB 首挂载后自动断开。
    if (document.documentElement && !(SITE === 'vndb' && vndbState.bar?.isConnected)) {
        const isSpaSite = SITE === 'kungal' || SITE === 'touchgal';
        mainObs = new MutationObserver(muts => {
            if (location.href !== lastHref) {
                onRoute();
                return;
            }
            const is2dfan = SITE === '2dfan';
            const is2dfanList = is2dfan && is2DFanListPage();
            const curH1 = SITE === 'kungal' ? kungalState.h1 : SITE === 'touchgal' ? tgWorkState.h1 : null;
            const curTitleCol = curH1?.parentElement?.parentElement || curH1?.parentElement || null;
            const watchTitle = Boolean(
                (SITE === 'kungal' && kungalState.bar?.isConnected && (!kungalState.hasJa || !kungalState.hasAliasBlock)) ||
                (SITE === 'touchgal' && tgWorkState.bar?.isConnected && !tgWorkState.hasJa)
            );
            let hit = false;
            let needFull = !is2dfan;
            outer: for (const m of muts) {
                const t = m.target;
                if (m.type === 'characterData') {
                    const p = t?.parentElement;
                    if (!p || p === document.head || isOwn(p) || p.closest?.('head, script, style')) continue;
                    if (p.closest?.('h1') || (watchTitle && curTitleCol && curTitleCol.contains(p))) {
                        hit = true;
                        needFull = true;
                        if (SITE === 'kungal') kungalTitleDirty = true;
                        else if (SITE === 'touchgal') tgTitleDirty = true;
                        break;
                    }
                    continue;
                }
                if (!m.addedNodes.length) continue;
                if (t === document.head || t?.tagName === 'HEAD' || t?.closest?.('head') || isOwn(t)) continue;

                const isDocEl = t === document.documentElement;
                if (watchTitle && curTitleCol && (t === curTitleCol || curTitleCol.contains(t))) {
                    if (SITE === 'kungal') kungalTitleDirty = true;
                    else if (SITE === 'touchgal') tgTitleDirty = true;
                }

                for (const n of m.addedNodes) {
                    if (n.nodeType === 3) {
                        if (t.nodeType === 1 && t.closest?.(is2dfan ? 'h1, .subject-aka, .topic-subject-card' : 'h1')) {
                            hit = true;
                            needFull = true;
                            if (SITE === 'kungal') kungalTitleDirty = true;
                            else if (SITE === 'touchgal') tgTitleDirty = true;
                            if (!is2dfan) break outer;
                        }
                        continue;
                    }
                    if (n.nodeType !== 1 || n.tagName === 'HEAD' || isOwnSelf(n)) continue;
                    hit = true;
                    if (isDocEl && n.tagName === 'BODY') {
                        needFull = true;
                        if (themeInitialized) {
                            observeTheme(true);
                            scheduleThemeSync();
                        }
                        continue;
                    }
                    if (!is2dfan) {
                        if (!isDocEl && (!watchTitle || kungalTitleDirty || tgTitleDirty)) break outer;
                        continue;
                    }
                    if (is2dfanList && !fullScan && !needFull) {
                        pendingRoots.add(n);
                        if (pendingRoots.size > 100) {
                            fullScan = true;
                            needFull = true;
                            pendingRoots.clear();
                        }
                    } else if (!is2dfanList) {
                        needFull = true;
                    }
                }
            }
            if (hit) schedule(needFull);
        });
        mainObs.observe(document.documentElement, { childList: true, subtree: true, characterData: isSpaSite });
    }

    if (SITE === '2dfan') {
        const onTurboNav = () => {
            lastHref = location.href;
            routeChangedAt = Date.now();
            closePop();
            if (themeInitialized) {
                observeTheme();
                scheduleThemeSync();
            }
            schedule(true);
        };
        document.addEventListener('turbo:load', onTurboNav);
        document.addEventListener('turbo:render', onTurboNav);
        document.addEventListener('turbo:frame-load', () => schedule(true));
    }

    if (SITE !== 'vndb') {
        const wrapHistory = fn => function (...a) { const r = fn.apply(this, a); onRoute(); return r; };
        history.pushState = wrapHistory(history.pushState);
        history.replaceState = wrapHistory(history.replaceState);
        addEventListener('popstate', onRoute);
        addEventListener('hashchange', onRoute);
    }
})();
