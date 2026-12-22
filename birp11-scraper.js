/* 專案利率自動抓取 v2.1（書籤版）
 * v2.1：視窗右上角加「✕」可直接關閉（抓取中會先確認，並保存進度、下載階段備份）。
 * v2.0：加抓 04 信用合作社（原本只抓 01A 本國銀行、03 外國及大陸銀行在台分行）；可做成書籤（由主檔「手機版網站更新」上傳到 GitHub 後，以書籤載入執行）。
 */
(async function () {
    if (window.__birp11Running) { alert('專案利率自動抓取已經在執行中（右上角視窗）。'); return; }
    window.__birp11Running = true;
    try {
    const SCRAPER_VERSION = '2.1';
    let scraperDone = false, loopStarted = false;
    // ==================== 0. IndexedDB 斷點續傳資料庫模組 (v2 支援分頁紀錄) ====================
    const DB_NAME = 'BIRP11_AutoScraper_DB';
    const STORE_NAME = 'ScraperState';
    const MASTER_STORE = 'MasterRecords';

    // CSV 欄位（匯出與匯入共用）
    const CSV_HEADERS = [
        '機構類別', '銀行代碼', '銀行名稱', '選單代碼', '選單名稱', '結案狀態', '所在頁碼', '歷程筆數', '選擇參數',
        '專案序號', '機構代號', '最後修改時間', '專案名稱(明細)', '是否續辦',
        '存款種類', '存期', '存期其他說明', '專案目的', '專案目的其他說明',
        '適用對象', '適用對象其他說明', '條件限制', '條件限制說明',
        '起日', '訖日', '計息方式', '計息方式其他說明', '最高優惠利率(%)',
        '專案目標金額(億元)', '填寫人姓名', '填寫人電話', '部門經理姓名', '部門經理電話',
        '本次調整說明', '調整生效日', '說明書類型', '說明書下載狀態', '說明書檔案路徑'
    ];
    const CSV_KEYS = [
        'bankType', 'bankCode', 'bankName', 'optValue', 'optText', 'closed', 'pageNum', 'historyIndex', 'eventArg',
        'seqNo', 'orgCode', 'lastModTime', 'projectName', 'isContinue',
        'depositKind', 'depositPeriod', 'depositPeriodDesc', 'projectPurpose', 'projectPurposeDesc',
        'objectScope', 'objectDesc', 'condition', 'conditionDesc',
        'startDate', 'endDate', 'interestWay', 'interestWayDesc', 'highestRate',
        'projectTarget', 'userName', 'userPhone', 'managerName', 'managerPhone',
        'modifyDesc', 'validDate', 'pdfType', 'pdfStatus', 'pdfFileName'
    ];
    const STATE_KEY = 'checkpoint_v3_pdf'; // 升級為 v3：加入產品說明書 PDF 下載，避免沿用舊進度而漏下載 PDF

    // ==================== 產品說明書 PDF 下載設定 ====================
    const DOWNLOAD_PDF = true;        // 改成 false 即可只抓明細、不下載 PDF
    let USE_BANK_SUBFOLDER = false;   // 由面板上的勾選框決定（會記住上次的選擇）
    const PDF_DELAY_MS = 400;         // 每個 PDF 下載後的間隔，避免瀏覽器漏掉連續下載
    const BTN_PDF_ORIGINAL = 'ctl00_ContentPlaceHolder1_btDownload';        // 下載產品說明書
    const BTN_PDF_MODIFY = 'ctl00_ContentPlaceHolder1_btDownloadModify';    // 下載本次調整之產品說明書
    let pdfMode = 'none';        // 'folder' = 存到選定資料夾 | 'download' = 存到瀏覽器下載資料夾 | 'none' = 不下載
    let pdfDirHandle = null;
    const bankDirCache = new Map();

    function openDB() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 2);
            req.onupgradeneeded = e => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME);
                }
                if (!db.objectStoreNames.contains(MASTER_STORE)) {
                    db.createObjectStore(MASTER_STORE);   // 完整資料庫：每筆歷程一筆，鍵 = 銀行代碼_專案序號_最後修改時間
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    async function loadCheckpoint() {
        try {
            const db = await openDB();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => reject(req.error);
            });
        } catch (e) {
            console.warn('讀取斷點暫存失敗，將建立新進度:', e);
            return null;
        }
    }

    async function saveCheckpoint(state) {
        try {
            const db = await openDB();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put(state, STATE_KEY);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch (e) {
            console.warn('寫入斷點暫存失敗:', e);
        }
    }

    async function clearCheckpoint() {
        try {
            const db = await openDB();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).delete(STATE_KEY);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch (e) {
            console.warn('清除斷點暫存失敗:', e);
        }
    }

    // 記住上次選擇的 PDF 資料夾（與續傳進度分開存放，清除進度不會忘記資料夾）
    const DIR_HANDLE_KEY = 'pdf_dir_handle';
    async function idbGet(key) {
        try {
            const db = await openDB();
            return await new Promise((resolve, reject) => {
                const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => reject(req.error);
            });
        } catch (e) { return null; }
    }
    async function idbPut(key, val) {
        try {
            const db = await openDB();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put(val, key);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch (e) { console.warn('記住資料夾失敗:', e); }
    }

    // ---------- 判斷下載內容是否為系統的「說明書未上傳」文字訊息 ----------
    const NO_DOC_STATUS = '⚠️ 產品說明書未上傳或不存在';
    const NO_DOC_RETRY_DAYS = 60;   // 最後修改時間在 60 天內的「未上傳」仍會在之後的執行中重試（銀行可能補傳）
    function isOldEnoughToGiveUp(rowKey) {
        const mod = String(rowKey || '').split('_')[2] || '';
        if (!/^\d{8}/.test(mod)) return true;
        const d = new Date(+mod.slice(0, 4), +mod.slice(4, 6) - 1, +mod.slice(6, 8));
        return (Date.now() - d.getTime()) / 86400000 > NO_DOC_RETRY_DAYS;
    }
    async function readSystemTextMessage(blob) {
        if (!blob || blob.size === 0 || blob.size > 4096) return '';   // 真正的說明書不會這麼小
        const buf = new Uint8Array(await blob.arrayBuffer());
        if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return '';   // %PDF
        for (const enc of ['utf-8', 'big5', 'utf-16le']) {
            try {
                const t = new TextDecoder(enc, { fatal: false }).decode(buf).replace(/^\uFEFF/, '').trim();
                if (/未上傳|不存在|查無/.test(t)) return t.replace(/\s+/g, ' ').slice(0, 80);
            } catch (e) {}
        }
        return '';
    }

    // ---------- 完整資料庫 (MasterRecords) ----------
    async function masterPutMany(records) {
        if (!records.length) return;
        try {
            const db = await openDB();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(MASTER_STORE, 'readwrite');
                const store = tx.objectStore(MASTER_STORE);
                records.forEach(r => store.put(r, r.key));
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch (e) { console.warn('寫入完整資料庫失敗:', e); }
    }
    async function masterGetAll(keysOnly = false) {
        try {
            const db = await openDB();
            return await new Promise((resolve, reject) => {
                const store = db.transaction(MASTER_STORE, 'readonly').objectStore(MASTER_STORE);
                const req = keysOnly ? store.getAllKeys() : store.getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => reject(req.error);
            });
        } catch (e) { console.warn('讀取完整資料庫失敗:', e); return []; }
    }
    async function masterDeleteMany(keys) {
        if (!keys.length) return;
        try {
            const db = await openDB();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(MASTER_STORE, 'readwrite');
                const store = tx.objectStore(MASTER_STORE);
                keys.forEach(k => store.delete(k));
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch (e) { console.warn('自完整資料庫刪除失敗:', e); }
    }
    async function masterClear() {
        try {
            const db = await openDB();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(MASTER_STORE, 'readwrite');
                tx.objectStore(MASTER_STORE).clear();
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch (e) { console.warn('清除完整資料庫失敗:', e); }
    }

    // 檔名用的本地時間（台灣時間 UTC+8），格式 2026-12-02-16-43-05
    function localStamp(d = new Date()) {
        const p = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
    }

    // ==================== 1. 遞迴尋找目標 Document ====================
    function findTargetContext(win = window) {
        const ids = [
            'ctl00_ContentPlaceHolder1_drpListBKTYPE',
            'ctl00_ContentPlaceHolder1_drpListBK',
            'ctl00_ContentPlaceHolder1_drpListProjectname'
        ];
        try {
            if (win.document && ids.some(id => win.document.getElementById(id))) {
                return { doc: win.document, win: win };
            }
        } catch (e) {}

        for (let i = 0; i < win.frames.length; i++) {
            try {
                const found = findTargetContext(win.frames[i]);
                if (found) return found;
            } catch (e) {}
        }
        return null;
    }

    // 貼在 A8.1、A8.2 或系統內任何一頁都可以：腳本一律在背景開啟 A8.2 執行
    const ctx = findTargetContext() || { doc: document, win: window };
    const { doc: liveDoc, win: liveWin } = ctx;
    // 可以貼在：① 金融資料網路申報系統首頁（/bcf/，第二層）② 利率資訊通報系統內任一頁（/BIRCBC/，第三層）
    if (!/\/BIRCBC\//i.test(liveWin.location.href)) {
        if (!/\/bcf\//i.test(liveWin.location.pathname)) {
            alert('請在「金融資料網路申報系統」首頁（登入後的選單頁），或利率資訊通報系統內任一頁面（例如 A8.1）貼上本腳本！');
            return;
        }
        // 第二層：取消頁面載入 28 分鐘後自動跳到登出頁的計時器，否則長時間執行會被中斷
        try {
            const maxTimerId = setTimeout(() => {}, 0);
            for (let i = 0; i <= maxTimerId; i++) { clearTimeout(i); }
            console.log('已取消本頁「逾時自動登出」計時器，腳本執行期間不會被跳轉中斷。');
        } catch (e) {}
        // 模擬選單「金融機構利率資訊通報系統（央）」：getToken('2', '/BIRCBC/BIRA00.aspx')
        try {
            console.log('🔑 取得利率資訊通報系統通行碼…');
            const tokenRes = await fetch(new URL('Forms/BDF0801/BDF0801_SCN2.aspx', new URL('/bcf/', liveWin.location.origin)).href, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
                body: 'sysid=2',
                credentials: 'same-origin'
            });
            const token = (await tokenRes.text()).trim();
            if (!tokenRes.ok || !token || token === 'false' || token.length > 200 || /<html/i.test(token)) {
                alert('無法取得利率資訊通報系統的通行碼（可能已登出），請重新登入金融資料網路申報系統後再試！');
                return;
            }
            const enterRes = await fetch(new URL(`/BIRCBC/BIRA00.aspx?token=${encodeURIComponent(token)}`, liveWin.location.origin).href, { credentials: 'same-origin' });
            if (!enterRes.ok) throw new Error(`HTTP ${enterRes.status}`);
            console.log('✅ 已在背景進入利率資訊通報系統');
        } catch (e) {
            alert(`進入利率資訊通報系統失敗：${e.message}\n請改從選單手動進入利率系統，在 A8.1 頁面貼上本腳本。`);
            return;
        }
    }
    const postUrl = new URL('/BIRCBC/BIRA82.aspx', liveWin.location.origin).href;   // A8.2 利率調整歷程--查詢

    let startDocA82;
    try {
        const res = await fetch(postUrl, { credentials: 'same-origin' });
        startDocA82 = new DOMParser().parseFromString(await res.text(), 'text/html');
    } catch (e) {}
    const bkTypeSelectEl = startDocA82 && startDocA82.getElementById('ctl00_ContentPlaceHolder1_drpListBKTYPE');
    if (!bkTypeSelectEl || !startDocA82.querySelector('#__VIEWSTATE')) {
        alert('無法開啟 A8.2 利率調整歷程查詢頁（可能已登出），請重新登入後再試！');
        return;
    }
    console.log(`已在背景開啟 A8.2：${postUrl}${startDocA82.getElementById('ctl00_ContentPlaceHolder1_cbClosed') ? '（偵測到「包含已結案」選項，查詢時一律勾選）' : ''}`);

    // 鎖定要抓取的機構類別：01A 本國銀行、03 外國及大陸銀行在台分行、04 信用合作社（保留原始 rawValue 空白以通過 ASP.NET EventValidation）
    const targetTypeCodes = ['01A', '03', '04'];
    const bkTypeOptions = Array.from(bkTypeSelectEl.options)
        .filter(opt => targetTypeCodes.includes(opt.value.trim()))
        .map(opt => ({
            rawValue: opt.value,
            code: opt.value.trim(),
            text: opt.textContent.replace(/[\s\u3000]+/g, '')
        }));

    if (bkTypeOptions.length === 0) {
        alert('在機構類別選單中找不到 [01A-本國銀行]、[03-外國及大陸銀行在台分行] 或 [04-信用合作社]！');
        return;
    }

    // ==================== 2. 載入或初始化斷點續傳狀態 ====================
    let savedState = await loadCheckpoint();
    // 上次已完整跑完（結果檔已下載）→ 不詢問續傳，直接開始新的一輪
    if (savedState && savedState.finished) {
        console.log('上次抓取已全部完成，本次開始新的一輪。');
        await clearCheckpoint();
        savedState = null;
    }
    if (savedState && (savedState.completedProjects?.length > 0 || savedState.completedPages?.length > 0)) {
        const resumeConfirm = confirm(
            `💾 偵測到上次未完成的抓取進度 (含分頁記憶)！\n\n` +
            `・已累計抓取明細：${savedState.totalRecordsCount || 0} 筆\n` +
            `・已完成銀行數：${savedState.completedBanks?.length || 0} 家\n` +
            `・已完成專案數：${savedState.completedProjects?.length || 0} 個\n` +
            `・最後存檔時間：${savedState.updatedAt || '未知'}\n\n` +
            `按【確定】從上次斷點繼續往下抓（推薦）\n` +
            `按【取消】清除舊資料並從頭重新抓取`
        );
        if (!resumeConfirm) {
            await clearCheckpoint();
            savedState = null;
        }
    }

    const state = savedState || {
        completedBanks: [],     // 格式: "typeCode|bankCode"
        completedProjects: [],  // 格式: "typeCode|bankCode|projCode"
        completedPages: [],     // 格式: "typeCode|bankCode|projCode|pageNum"
        projRecordCounts: {},   // 記錄各專案目前已抓筆數，供跨頁累計編號使用
        addedTypeHeaders: [],   // 格式: "typeCode"
        addedBankHeaders: [],   // 格式: "typeCode|bankCode"
        txtResults: [],
        csvRows: [],
        totalRecordsCount: 0,
        pdfDownloaded: 0,       // 已成功下載的 PDF 數
        pdfFailed: 0,           // 下載失敗或無按鈕的筆數
        pdfSkipped: 0,          // 資料夾已有檔案而略過的筆數
        rowsSkipped: 0,         // 增量模式：已抓過而略過點選的歷程筆數
        pdfNoDoc: 0,            // 系統回覆「說明書未上傳或不存在」的筆數
        projSkippedEnded: 0,    // 略過的已結束專案數
        deletedCount: 0,        // 本輪自資料庫移除的已刪除歷程數
        deletedFiles: 0,        // 本輪刪除的說明書檔案數
        projQueried: 0,         // 本輪實際查詢的專案數
        runLog: null,           // 執行紀錄（新抓、刪除、說明書失敗）
        updatedAt: ''
    };
    state.pdfDownloaded = state.pdfDownloaded || 0;
    state.pdfFailed = state.pdfFailed || 0;
    state.pdfSkipped = state.pdfSkipped || 0;
    state.rowsSkipped = state.rowsSkipped || 0;
    state.pdfNoDoc = state.pdfNoDoc || 0;
    state.projSkippedEnded = state.projSkippedEnded || 0;
    state.deletedCount = state.deletedCount || 0;
    state.deletedFiles = state.deletedFiles || 0;
    state.projQueried = state.projQueried || 0;
    state.runLog = state.runLog || { startedAt: new Date().toLocaleString('zh-TW', { hour12: false }), startedISO: new Date().toISOString(), sessions: 0, newRows: [], deletedRows: [], pdfFailed: [] };
    state.runLog.startedISO = state.runLog.startedISO || new Date().toISOString();
    const phaseTime = { start: Date.now() };   // 本段執行各階段的時間點（續傳時只計本段）
    state.runLog.sessions++;

    const completedBankSet = new Set(state.completedBanks);
    const completedProjSet = new Set(state.completedProjects);
    const completedPageSet = new Set(state.completedPages || []);
    const addedTypeSet = new Set(state.addedTypeHeaders);
    const addedBankSet = new Set(state.addedBankHeaders);
    state.projRecordCounts = state.projRecordCounts || {};

    async function persistState() {
        state.completedBanks = Array.from(completedBankSet);
        state.completedProjects = Array.from(completedProjSet);
        state.completedPages = Array.from(completedPageSet);
        state.addedTypeHeaders = Array.from(addedTypeSet);
        state.addedBankHeaders = Array.from(addedBankSet);
        state.updatedAt = new Date().toLocaleString('zh-TW', { hour12: false });
        await saveCheckpoint(state);
    }

    // ==================== 3. 建立右上角浮動進度面板 ====================
    let isStopped = false;
    let isSessionExpired = false;

    const oldPanel = document.getElementById('_birp11_scraper_panel');
    if (oldPanel) oldPanel.remove();

    const panel = document.createElement('div');
    panel.id = '_birp11_scraper_panel';
    panel.style.cssText = 'position:fixed;top:16px;right:16px;z-index:999999;background:#1e293b;color:#f8fafc;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,0.4);font-family:sans-serif;font-size:14px;width:420px;line-height:1.5;';
    const hdrBtnCss = 'background:#334155;color:#f8fafc;border:none;border-radius:4px;width:26px;height:24px;cursor:pointer;font-size:13px;line-height:1;padding:0;';
    panel.innerHTML = `
        <div id="_scrape_header" title="按住這裡可拖曳移動" style="cursor:move;user-select:none;display:flex;align-items:center;gap:6px;padding:8px 10px 8px 14px;background:#0f172a;border-radius:8px 8px 0 0;">
            <span style="font-weight:bold;font-size:14px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">🏛️ 專案利率自動抓取 v${SCRAPER_VERSION}</span>
            <span id="_scrape_mini" style="display:none;font-size:12px;color:#86efac;white-space:nowrap;"></span>
            <button id="_scrape_min_btn" title="縮小 / 還原" style="${hdrBtnCss}">—</button>
            <button id="_scrape_home_btn" title="移回右上角" style="${hdrBtnCss}">⤢</button>
            <button id="_scrape_x_btn" title="關閉" aria-label="關閉" style="${hdrBtnCss}">✕</button>
        </div>
        <div id="_scrape_body" style="padding:12px 18px 16px;max-height:calc(100vh - 90px);overflow:auto;">
        <div id="_scrape_type_status" style="margin-bottom:4px;color:#c084fc;font-weight:bold;">準備開始...</div>
        <div id="_scrape_bank_status" style="margin-bottom:4px;color:#fbbf24;font-weight:bold;">等待切換機構類別...</div>
        <div id="_scrape_proj_status" style="margin-bottom:6px;color:#38bdf8;font-size:13px;word-break:break-all;">等待讀取專案清單...</div>
        <div id="_scrape_substatus" style="margin-bottom:10px;color:#94a3b8;font-size:12px;">已累計抓取：${state.totalRecordsCount} 筆明細 (完成 ${completedProjSet.size} 個專案)｜PDF 已下載 ${state.pdfDownloaded}、失敗 ${state.pdfFailed}</div>
        <div style="background:#334155;height:8px;border-radius:4px;overflow:hidden;margin-bottom:12px;">
            <div id="_scrape_bar" style="background:#22c55e;width:0%;height:100%;transition:width 0.2s;"></div>
        </div>
        <div style="display:flex;gap:8px;flex-direction:column;" id="_scrape_btn_group">
            <button id="_scrape_stop_btn" style="background:#ef4444;color:#fff;border:none;padding:7px 12px;border-radius:4px;cursor:pointer;font-size:13px;width:100%;">⏸ 暫停並下載目前資料 (保留續傳進度)</button>
        </div>
        </div>
    `;
    document.body.appendChild(panel);

    // ---------- 視窗拖曳、縮小、記住位置 ----------
    {
        const header = panel.querySelector('#_scrape_header');
        const body = panel.querySelector('#_scrape_body');
        const mini = panel.querySelector('#_scrape_mini');
        const minBtn = panel.querySelector('#_scrape_min_btn');
        const POS_KEY = '_birp11_panel_pos';
        let minimized = false;

        const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
        const placeAt = (left, top) => {
            left = clamp(left, 0, window.innerWidth - 120);
            top = clamp(top, 0, window.innerHeight - 40);
            panel.style.left = left + 'px';
            panel.style.top = top + 'px';
            panel.style.right = 'auto';
        };
        try {
            const saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
            if (saved) placeAt(saved.left, saved.top);
        } catch (e) {}

        header.addEventListener('mousedown', e => {
            if (e.target.closest('button')) return;
            e.preventDefault();
            const rect = panel.getBoundingClientRect();
            const dx = e.clientX - rect.left, dy = e.clientY - rect.top;
            const onMove = ev => placeAt(ev.clientX - dx, ev.clientY - dy);
            const onUp = () => {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
                try { localStorage.setItem(POS_KEY, JSON.stringify({ left: parseInt(panel.style.left, 10), top: parseInt(panel.style.top, 10) })); } catch (e) {}
            };
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        });

        const setMinimized = on => {
            minimized = on;
            body.style.display = on ? 'none' : '';
            mini.style.display = on ? '' : 'none';
            panel.style.width = on ? '300px' : '420px';
            minBtn.textContent = on ? '▢' : '—';
            header.style.borderRadius = on ? '8px' : '8px 8px 0 0';
            updateMini();
        };
        const updateMini = () => {
            if (!minimized) return;
            const bar = panel.querySelector('#_scrape_bar');
            const typeText = (panel.querySelector('#_scrape_type_status') || {}).textContent || '';
            mini.textContent = /完成|暫停|登出/.test(typeText) ? typeText.slice(0, 16) : `${(bar && bar.style.width) || '0%'}`;
        };
        minBtn.onclick = () => setMinimized(!minimized);
        panel.querySelector('#_scrape_home_btn').onclick = () => {
            panel.style.left = 'auto'; panel.style.top = '16px'; panel.style.right = '16px';
            try { localStorage.removeItem(POS_KEY); } catch (e) {}
        };
        setInterval(updateMini, 1000);
        panel.querySelector('#_scrape_x_btn').onclick = () => {
            if (!scraperDone && !confirm('抓取還在進行中，要停止並關閉視窗嗎？\n\n進度會保存在瀏覽器，下次按書籤可從斷點繼續；目前已抓的部分會下載「階段備份」TXT。')) return;
            isStopped = true;
            panel.remove();
            if (!loopStarted) window.__birp11Running = false;   // 還在開始前的選項畫面：直接結束，之後可重新按書籤
        };
        // 需要使用者操作（選模式、選資料夾、結束畫面）時自動展開
        new MutationObserver(muts => {
            if (minimized && muts.some(m => m.addedNodes.length && m.target !== mini)) setMinimized(false);
        }).observe(body, { childList: true, subtree: false });
        window._birp11ExpandPanel = () => setMinimized(false);
    }

    const typeStatusEl = document.getElementById('_scrape_type_status');
    const bankStatusEl = document.getElementById('_scrape_bank_status');
    const projStatusEl = document.getElementById('_scrape_proj_status');
    const subStatusEl = document.getElementById('_scrape_substatus');
    const barEl = document.getElementById('_scrape_bar');
    const stopBtn = document.getElementById('_scrape_stop_btn');
    const btnGroup = document.getElementById('_scrape_btn_group');

    function refreshSubStatus() {
        subStatusEl.textContent = `已累計抓取：${state.totalRecordsCount} 筆明細 (完成 ${completedProjSet.size} 個專案)｜已抓過略過 ${state.rowsSkipped} 筆｜PDF 新存 ${state.pdfDownloaded}、已有略過 ${state.pdfSkipped}、未上傳 ${state.pdfNoDoc}、失敗 ${state.pdfFailed}${state.projSkippedEnded ? `｜略過已結束專案 ${state.projSkippedEnded} 個` : ''}${state.deletedCount ? `｜🗑️ 已移除系統刪除 ${state.deletedCount} 筆` : ''}`;
    }

    stopBtn.onclick = () => {
        isStopped = true;
        stopBtn.textContent = '⏳ 正在完成當前動作並儲存進度...';
        stopBtn.disabled = true;
    };

    refreshSubStatus();

    // ==================== 3.5 選擇產品說明書存放資料夾 ====================
    // 瀏覽器規定「選資料夾」必須由使用者親手點按鈕觸發，所以先在面板上等待點選
    async function choosePdfTarget() {
        if (!DOWNLOAD_PDF) return { mode: 'none' };
        const fsSupported = typeof window.showDirectoryPicker === 'function';
        const savedHandle = fsSupported ? await idbGet(DIR_HANDLE_KEY) : null;
        const savedSubfolder = (await idbGet('pdf_use_subfolder')) === true;

        return new Promise(resolve => {
            const box = document.createElement('div');
            box.style.cssText = 'background:#0f172a;border:1px solid #475569;border-radius:6px;padding:10px;margin-bottom:10px;';
            const btnCss = 'color:#fff;border:none;padding:7px 12px;border-radius:4px;cursor:pointer;font-size:13px;width:100%;margin-top:6px;';
            box.innerHTML = `
                <div style="font-weight:bold;color:#fde68a;margin-bottom:4px;">📁 產品說明書要存在哪裡？</div>
                <div style="font-size:12px;color:#94a3b8;">資料夾內已有的檔案會自動略過，不重複下載。建議每次都選同一個資料夾。</div>
                ${fsSupported ? `<label style="display:flex;align-items:center;gap:6px;margin-top:8px;font-size:13px;cursor:pointer;">
                    <input type="checkbox" id="_pdf_subfolder_cb" ${savedSubfolder ? 'checked' : ''} style="width:16px;height:16px;cursor:pointer;">
                    依銀行分子資料夾存放（例：004_臺灣銀行／）
                </label>` : ''}
                ${savedHandle ? `<button id="_pdf_reuse_btn" style="${btnCss}background:#0d9488;">📂 沿用上次資料夾「${savedHandle.name}」</button>` : ''}
                ${fsSupported
                    ? `<button id="_pdf_pick_btn" style="${btnCss}background:#2563eb;">🗂️ 選擇存放資料夾…</button>`
                    : `<div style="font-size:12px;color:#fca5a5;margin-top:6px;">⚠️ 此網頁無法選資料夾（瀏覽器只允許 https 網站使用此功能），PDF 只能存到「下載」資料夾。</div>
                       <button id="_pdf_dl_btn" style="${btnCss}background:#2563eb;">⬇️ 存到瀏覽器「下載」資料夾</button>`}
                <button id="_pdf_skip_btn" style="${btnCss}background:#475569;">⏭ 本次不下載產品說明書，只抓明細</button>
                <div id="_pdf_msg" style="font-size:12px;color:#fca5a5;margin-top:4px;"></div>
            `;
            btnGroup.parentNode.insertBefore(box, btnGroup);
            const msg = box.querySelector('#_pdf_msg');
            const subCb = box.querySelector('#_pdf_subfolder_cb');
            const done = async r => {
                if (r.mode === 'folder' && subCb) {
                    USE_BANK_SUBFOLDER = subCb.checked;
                    await idbPut('pdf_use_subfolder', USE_BANK_SUBFOLDER);
                }
                box.remove();
                resolve(r);
            };

            const reuseBtn = box.querySelector('#_pdf_reuse_btn');
            if (reuseBtn) reuseBtn.onclick = async () => {
                try {
                    const perm = await savedHandle.requestPermission({ mode: 'readwrite' });
                    if (perm === 'granted') done({ mode: 'folder', handle: savedHandle });
                    else msg.textContent = '未取得寫入權限，請改按「選擇存放資料夾」。';
                } catch (e) {
                    msg.textContent = '上次的資料夾無法使用（可能已移動或刪除），請重新選擇。';
                }
            };

            const pickBtn = box.querySelector('#_pdf_pick_btn');
            if (pickBtn) pickBtn.onclick = async () => {
                try {
                    const h = await window.showDirectoryPicker({ id: 'birp11_pdf', mode: 'readwrite' });
                    await idbPut(DIR_HANDLE_KEY, h);
                    done({ mode: 'folder', handle: h });
                } catch (e) {
                    if (e.name !== 'AbortError') msg.textContent = `無法使用此資料夾：${e.message}`;
                }
            };

            const dlBtn = box.querySelector('#_pdf_dl_btn');
            if (dlBtn) dlBtn.onclick = () => done({ mode: 'download' });

            box.querySelector('#_pdf_skip_btn').onclick = () => done({ mode: 'none' });
        });
    }

    // ==================== 3.4 增量模式：只抓「沒抓過」的歷程 ====================
    // 每筆歷程以「銀行代碼_專案序號_最後修改時間」辨識（與分析比對系統 HTML 的 uniqueRowId 相同）。
    // 這三個值在清單 (gvPIRM) 上就看得到，不必點「選擇」，所以抓過的歷程可直接略過，大幅減少點選次數。
    const KNOWN_KEY = 'known_row_keys';
    const knownRowSet = new Set((await idbGet(KNOWN_KEY)) || []);
    let masterKeysAtStart = await masterGetAll(true);
    masterKeysAtStart.forEach(k => knownRowSet.add(k));
    let incrementalMode = false;
    let pdfKeySet = new Set();   // 資料夾中已存在 PDF 的歷程鍵
    const pdfFileMap = new Map(); // 歷程鍵 → 資料夾中的檔案位置（刪除時用）
    const NO_PDF_KEY = 'no_pdf_row_keys';
    const noPdfSet = new Set((await idbGet(NO_PDF_KEY)) || []);   // 確定沒有說明書可下載的歷程鍵

    const onlyDigits = v => String(v || '').replace(/\D/g, '');
    function makeRowKey(bankCode, seqNo, optValue, lastModTime) {
        const seq = onlyDigits(seqNo) || onlyDigits(optValue);
        const mod = onlyDigits(lastModTime);
        if (!seq || !mod) return null;   // 資訊不足，無法判斷 → 一律點選抓取
        return `${String(bankCode).trim()}_${seq}_${mod}`;
    }

    async function saveKnownIndex() {
        await idbPut(KNOWN_KEY, Array.from(knownRowSet));
        await idbPut(NO_PDF_KEY, Array.from(noPdfSet));
    }

    // 解析 CSV 一列（支援雙引號與內含逗號/換行）
    function parseCsv(text) {
        const rows = []; let row = []; let cur = ''; let inQ = false;
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (inQ) {
                if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
                else cur += c;
            } else if (c === '"') inQ = true;
            else if (c === ',') { row.push(cur); cur = ''; }
            else if (c === '\n' || c === '\r') {
                if (c === '\r' && text[i + 1] === '\n') i++;
                row.push(cur); rows.push(row); row = []; cur = '';
            } else cur += c;
        }
        if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
        return rows;
    }

    // ---------- TXT 區塊 ⇄ CSV 列 轉換（格式與本腳本 extractBIRP11 輸出一致）----------
    function normalizeBlock(text) {
        return String(text || '')
            .split(/\r?\n(?=[#*]{10,})/)[0]          // 去掉黏在區塊尾端的下一個銀行／類別標題
            .replace(/^\s*={10,}\s*\r?\n/, '')
            .replace(/\r?\n\s*={10,}\s*$/, '')
            .trim();
    }

    // TXT 區塊裡的正式欄位名稱（說明文字裡若出現「【*註】」之類的字樣，不會被誤當成新欄位）
    const TXT_FIELD_LABELS = new Set(['機構類別', '銀行別', '選單代碼', '選單名稱', '結案狀態', '歷程筆數', '清單資訊', '狀態',
        '專案名稱', '存款種類', '存期', '專案目的', '適用對象', '條件限制', '條件說明', '專案起訖', '計息方式',
        '最高優惠利率(%)', '專案目標金額(億元)', '填寫人', '部門經理', '本次調整說明', '產品說明書']);
    function txtBlockToRow(block) {
        const f = {}; let last = null;
        for (const line of block.split(/\r?\n/)) {
            const t = line.trim();
            if (/^[-=*#]{10,}$/.test(t)) continue;
            if (!t) { if (last) f[last] += '\n'; continue; }   // 保留多行說明中的空白行
            const m = line.match(/^【([^】]+)】([\s\S]*)$/);
            if (m && TXT_FIELD_LABELS.has(m[1].replace(/[\s\u3000]+/g, ''))) { last = m[1].replace(/[\s　]+/g, ''); f[last] = m[2].replace(/^\s+/, ''); }
            else if (last) f[last] += '\n' + line;
        }
        for (const k in f) f[k] = f[k].replace(/\s+$/, '');
        if (!f['清單資訊'] || !f['專案名稱']) return null;
        const pick = (str, re) => (((str || '').match(re) || [])[1] || '').trim();
        const noneToEmpty = v => (v === '無' ? '' : v);
        const splitDesc = str => {
            const m = (str || '').match(/^([\s\S]*?)\s*\(其他說明：([\s\S]*)\)\s*$/);
            return m ? [m[1].trim(), m[2].trim()] : [(str || '').trim(), ''];
        };
        const bankM = (f['銀行別'] || '').match(/^(\S+)\s*(.*)$/) || [];
        const info = f['清單資訊'];
        const hm = (f['歷程筆數'] || '').match(/第\s*(\d+)\s*頁\s*-\s*第\s*(\d+)\s*\/\s*(\d+)\s*筆\s*\((Select\$\d+)[^)]*?專案累計第\s*(\d+)\s*筆/);
        const projParts = f['專案名稱'].split('| 是否續辦：');
        const [period, periodDesc] = splitDesc(f['存期']);
        const [purpose, purposeDesc] = splitDesc(f['專案目的']);
        const [obj, objDesc] = splitDesc(f['適用對象']);
        const [iway, iwayDesc] = splitDesc(f['計息方式']);
        const range = f['專案起訖'] || '';
        const modLine = f['本次調整說明'] || '';
        const effM = modLine.match(/^([\s\S]*?)\s*\(調整生效日：([^)]*)\)\s*$/);
        const pdfM = (f['產品說明書'] || '').match(/^(.*?)｜(.*?)(?:｜檔名：([\s\S]*))?$/);
        const pdfParts = pdfM ? [pdfM[1], pdfM[2], pdfM[3] ? '檔名：' + pdfM[3] : ''] : [f['產品說明書'] || ''];
        const pageNum = hm ? hm[1] : '1';
        return {
            bankType: f['機構類別'] || '',
            bankCode: bankM[1] || '',
            bankName: bankM[2] || '',
            optValue: f['選單代碼'] || '',
            optText: f['選單名稱'] || '',
            closed: f['結案狀態'] && f['結案狀態'] !== '未知' ? f['結案狀態'] : '',
            pageNum,
            historyIndex: hm ? `第${hm[1]}頁-${hm[2]}/${hm[3]} (總第${hm[5]}筆)` : '',
            eventArg: `Page$${pageNum}:${hm ? hm[4] : 'Select$0'}`,
            seqNo: noneToEmpty(pick(info, /專案序號：([^|]*)/)),
            orgCode: noneToEmpty(pick(info, /機構代號：([^|]*)/)),
            lastModTime: noneToEmpty(pick(info, /最後修改時間：([^|]*)/)),
            projectName: projParts[0].trim(),
            isContinue: projParts[1] && projParts[1].includes('是') ? '是' : '否',
            depositKind: f['存款種類'] || '',
            depositPeriod: period, depositPeriodDesc: periodDesc,
            projectPurpose: purpose, projectPurposeDesc: purposeDesc,
            objectScope: obj, objectDesc: objDesc,
            condition: f['條件限制'] || '',
            conditionDesc: noneToEmpty(f['條件說明'] || ''),
            startDate: noneToEmpty(pick(range, /起日：(\S*)/)),
            endDate: noneToEmpty(pick(range, /訖日：(\S*)/)),
            interestWay: iway, interestWayDesc: iwayDesc,
            highestRate: noneToEmpty(f['最高優惠利率(%)'] || ''),
            projectTarget: noneToEmpty(f['專案目標金額(億元)'] || ''),
            userName: pick(f['填寫人'], /姓名：([^|]*)/),
            userPhone: pick(f['填寫人'], /聯絡電話：([\s\S]*)/),
            managerName: pick(f['部門經理'], /姓名：([^|]*)/),
            managerPhone: pick(f['部門經理'], /聯絡電話：([\s\S]*)/),
            modifyDesc: noneToEmpty(effM ? effM[1].trim() : modLine.trim()),
            validDate: noneToEmpty(effM ? effM[2].trim() : ''),
            pdfType: pdfParts[0] && pdfParts[0] !== '—' ? pdfParts[0] : '',
            pdfStatus: pdfParts[1] || '',
            pdfFileName: (pdfParts[2] || '').replace(/^檔名：/, '')
        };
    }

    function rowToBlock(r) {
        const v = x => (x ?? '');
        const hm = (r.historyIndex || '').match(/第(\d+)頁-(\d+)\/(\d+)\s*\(總第(\d+)筆\)/);
        const sel = String(r.eventArg || '').split(':').pop() || 'Select$0';
        const withDesc = (a, d) => `${v(a)}${d ? ` (其他說明：${d})` : ''}`;
        const lines = [
            `【機構類別】${v(r.bankType)}`,
            `【銀 行 別】${v(r.bankCode)} ${v(r.bankName)}`,
            `【選單代碼】${v(r.optValue)}`,
            `【選單名稱】${v(r.optText)}`,
            `【結案狀態】${r.closed || '未知'}`,
            hm ? `【歷程筆數】第 ${hm[1]} 頁 - 第 ${hm[2]} / ${hm[3]} 筆 (${sel} | 專案累計第 ${hm[4]} 筆)` : `【歷程筆數】第 1 頁 - 第 1 / 1 筆 (${sel} | 專案累計第 1 筆)`,
            `【清單資訊】專案序號：${r.seqNo || '無'} | 機構代號：${r.orgCode || '無'} | 最後修改時間：${r.lastModTime || '無'}`,
            `------------------------------------------------------------`,
            `【專案名稱】${v(r.projectName)} | 是否續辦：${r.isContinue === '是' ? '是 (本專案為續辦)' : '否'}`,
            `【存款種類】${v(r.depositKind)}`,
            `【存  期】${withDesc(r.depositPeriod, r.depositPeriodDesc)}`,
            `【專案目的】${withDesc(r.projectPurpose, r.projectPurposeDesc)}`,
            `【適用對象】${withDesc(r.objectScope, r.objectDesc)}`,
            `【條件限制】${v(r.condition)}`,
            `【條件說明】${r.conditionDesc || '無'}`,
            `【專案起訖】起日：${r.startDate || '無'} ～ 訖日：${r.endDate || '無'}`,
            `【計息方式】${withDesc(r.interestWay, r.interestWayDesc)}`,
            `【最高優惠利率(%)】${r.highestRate || '無'}`,
            `【專案目標金額(億元)】${r.projectTarget || '無'}`,
            `【填 寫 人】姓名：${v(r.userName)} | 聯絡電話：${v(r.userPhone)}`,
            `【部門經理】姓名：${v(r.managerName)} | 聯絡電話：${v(r.managerPhone)}`,
            `【本次調整說明】${r.modifyDesc || '無'} (調整生效日：${r.validDate || '無'})`
        ];
        if (r.pdfStatus) lines.push(`【產品說明書】${r.pdfType || '—'}｜${r.pdfStatus}${r.pdfFileName ? `｜檔名：${r.pdfFileName}` : ''}`);
        return lines.join('\r\n');
    }

    function makeMasterRecord(key, block, row) {
        const typeCode = String((row && row.bankType) || '').split('-')[0];
        return { key, sortKey: `${typeCode}|${key}`, block: normalizeBlock(block), row: row || null };
    }

    // 從本腳本以前匯出的 CSV 或 TXT 讀出每筆歷程（含完整內容），存進完整資料庫
    function extractRecordsFromFile(text) {
        text = text.replace(/^﻿/, '');
        const out = [];
        const head = text.trimStart();
        if (head.startsWith('"機構類別"') || head.startsWith('機構類別')) {
            const rows = parseCsv(text);
            const h = rows[0].map(x => x.trim());
            const idx = CSV_HEADERS.map(name => h.indexOf(name));
            if (h.indexOf('銀行代碼') < 0 || h.indexOf('最後修改時間') < 0) return out;
            for (const r of rows.slice(1)) {
                if (r.length < 3) continue;
                const row = {};
                CSV_KEYS.forEach((k, n) => { row[k] = idx[n] >= 0 ? (r[idx[n]] ?? '') : ''; });
                const key = makeRowKey(row.bankCode, row.seqNo, row.optValue, row.lastModTime);
                if (key) out.push(makeMasterRecord(key, rowToBlock(row), row));
            }
        } else {
            for (const piece of text.split(/={20,}/)) {
                const block = normalizeBlock(piece);
                if (!block.includes('【清單資訊】')) continue;
                const row = txtBlockToRow(block);
                if (!row) continue;   // 「查無明細表格」等狀態區塊不收
                const key = makeRowKey(row.bankCode, row.seqNo, row.optValue, row.lastModTime);
                if (key) out.push(makeMasterRecord(key, block, row));
            }
        }
        return out;
    }

    // 依完整資料庫產出合併後的 TXT 區塊與 CSV 列
    async function buildFullOutputs() {
        const all = await masterGetAll();
        // 依 A8.1 寫入每筆歷程所屬專案的結案狀態
        if (a81Map) {
            const upd = [];
            for (const rec of all) {
                const r = rec.row;
                const m = String(rec.key).match(/^([^_]+)_(\d+)_/);
                if (!r || !m) continue;
                const a = a81Map.get(`${m[1]}_${m[2]}`);
                if (!a) continue;
                const c = a.closed === 'Y' ? '已結案' : '未結案';
                if (r.closed !== c) { r.closed = c; rec.block = normalizeBlock(rowToBlock(r)); upd.push(rec); }
            }
            if (upd.length) await masterPutMany(upd);
        }
        all.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
        const txt = []; const rows = [];
        let lastType = null, lastBank = null;
        for (const rec of all) {
            const r = rec.row || {};
            if (r.bankType !== lastType) {
                txt.push(`${'*'.repeat(60)}\r\n🏛️ 機構類別：${r.bankType || '未分類'}\r\n${'*'.repeat(60)}`);
                lastType = r.bankType; lastBank = null;
            }
            const bankLabel = `${r.bankCode || ''} ${r.bankName || ''}`.trim();
            if (bankLabel !== lastBank) {
                txt.push(`${'#'.repeat(60)}\r\n🏦 銀行別：${bankLabel}（屬於：${r.bankType || ''}）\r\n${'#'.repeat(60)}`);
                lastBank = bankLabel;
            }
            txt.push(`${'='.repeat(60)}\r\n${rec.block}`);
            if (rec.row) rows.push(rec.row);
        }
        return { txt, rows, count: all.length };
    }

    const ENDED_GRACE_DAYS = 90;
    const ROTATE_VERIFY_COUNT = 300;   // 快速模式每次另外輪流核對的專案數（找出被刪除的中間調整）
    let fullVerify = false;            // 快速模式：本次核對所有專案的歷程
    const targetProjSet = new Set();   // 指定核對：勾選的專案（銀行代碼_專案序號）
    const targetBankSet = new Set();

    // ==================== 比對紀錄（加速用，不是下載的資料）====================
    // 記錄上次執行時系統裡每個專案的狀態（A8.1 最後修改時間、各筆歷程、說明書狀態），
    // 下次只要拿它和 A8.1 比對，就知道要去 A8.2 抓哪些銀行、哪些專案。
    const COMPARE_LOG_FILE = '比對紀錄.json';
    let compareLog = await idbGet('compare_log');
    const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const todayYmd = ymd(new Date());
    function defaultWindowFrom(log) {
        if (log && log.lastCompletedRun && log.lastCompletedRun.startDate) {
            return { from: log.lastCompletedRun.startDate, basis: `上次完成執行日 ${log.lastCompletedRun.startDate}（含當天）` };
        }
        let max = '';
        masterKeysAtStart.forEach(k => { const m = String(k).match(/_(\d{8})\d{6}$/); if (m && m[1] > max) max = m[1]; });
        if (max) return { from: `${max.slice(0, 4)}-${max.slice(4, 6)}-${max.slice(6, 8)}`, basis: '尚無比對紀錄，以資料庫最新一筆歷程的日期為起點' };
        const d = new Date(); d.setDate(d.getDate() - 30);
        return { from: ymd(d), basis: '尚無比對紀錄與資料庫，預設近 30 天' };
    }
    let windowInfo = defaultWindowFrom(compareLog);
    let windowFrom = windowInfo.from, windowTo = todayYmd, windowEdited = false;
    const savedSkipEnded = (await idbGet('skip_ended_projects')) === true;
    let skipEndedProjects = false;

    async function chooseRunMode() {
        // 指定核對用：從比對基準整理出所有專案（銀行、名稱、序號、最新一筆歷程時間）
        const projList = (() => {
            const map = new Map();
            return masterGetAll().then(all => {
                for (const rec of all) {
                    const m = String(rec.key).match(/^([^_]+)_(\d+)_(\d+)$/);
                    if (!m) continue;
                    const pk = `${m[1]}_${m[2]}`, r = rec.row || {};
                    const p = map.get(pk) || { pk, bank: m[1], bankName: r.bankName || '', seq: m[2], name: '', latest: '', count: 0 };
                    p.count++;
                    if (m[3] > p.latest) { p.latest = m[3]; p.name = r.projectName || r.optText || p.name; p.bankName = r.bankName || p.bankName; }
                    map.set(pk, p);
                }
                return Array.from(map.values()).sort((a, b) => a.bank.localeCompare(b.bank) || b.latest.localeCompare(a.latest));
            });
        })();
        const allProjects = await projList;
        const bankNames = new Map();
        allProjects.forEach(p => bankNames.set(p.bank, p.bankName));
        return new Promise(resolve => {
            const box = document.createElement('div');
            box.style.cssText = 'background:#0f172a;border:1px solid #475569;border-radius:6px;padding:10px;margin-bottom:10px;';
            const btnCss = 'color:#fff;border:none;padding:7px 12px;border-radius:4px;cursor:pointer;font-size:13px;width:100%;margin-top:6px;';
            box.innerHTML = `
                <div style="font-weight:bold;color:#fde68a;margin-bottom:4px;">⚡ 抓取模式</div>
                <div style="font-size:12px;color:#94a3b8;">「快速」先讀 A8.1 專案清單（約 150 頁）比對每個專案的最後修改時間，只點開有變動的專案；「逐一檢查」則每個專案都查詢一次，較慢但連中間歷程被刪除也查得到。</div>
                <div style="margin-top:8px;font-size:13px;background:#1e293b;border-radius:4px;padding:6px 8px;">
                    📅 比對區間（快速模式）：<b id="_win_text"></b>
                    <a href="#" id="_win_toggle" style="color:#93c5fd;margin-left:6px;text-decoration:none;">▸ 修改</a>
                    <div id="_win_basis" style="font-size:11px;color:#94a3b8;"></div>
                    <div id="_win_edit" style="display:none;margin-top:6px;">
                        起 <input type="date" id="_win_from" style="font-size:12px;">
                        ～ 迄 <input type="date" id="_win_to" style="font-size:12px;">
                        <div style="font-size:11px;color:#94a3b8;margin-top:3px;">A8.1「最後修改時間」落在此區間（含起訖當天）的專案會去 A8.2 檢查；最後修改時間與上次紀錄不同的專案也一律檢查。</div>
                    </div>
                </div>
                <div id="_known_count" style="font-size:13px;color:#a7f3d0;margin-top:6px;"></div>
                <label style="display:flex;align-items:flex-start;gap:6px;margin-top:8px;font-size:13px;cursor:pointer;">
                    <input type="checkbox" id="_skip_ended_cb" ${savedSkipEnded ? 'checked' : ''} style="width:16px;height:16px;margin-top:2px;cursor:pointer;">
                    <span>（逐一檢查模式適用）略過「訖日已過 ${ENDED_GRACE_DAYS} 天以上」的專案</span>
                </label>
                <div style="font-size:12px;color:#94a3b8;margin-top:8px;">🔎 快速模式每次會另外輪流核對 ${ROTATE_VERIFY_COUNT} 個「最久沒核對」的專案歷程（約 2～3 分鐘），找出被刪除的中間調整，約 10 次輪完一遍。想馬上全部核對，請用「逐一檢查每個專案」（約 20 分鐘，只看清單、不重抓已有的明細）。</div>
                <button id="_mode_fast_btn" style="${btnCss}background:#16a34a;font-weight:bold;">⚡ 快速：只抓有變動的專案（推薦）</button>
                <button id="_mode_inc_btn" style="${btnCss}background:#0f766e;">▶ 逐一檢查每個專案（較慢、最完整）</button>
                <button id="_mode_full_btn" style="${btnCss}background:#475569;">🔁 全部重新抓取</button>
                <div style="margin-top:10px;background:#1e293b;border-radius:4px;padding:6px 8px;font-size:13px;">
                    🎯 指定重新核對（例如你在系統刪除了某筆調整）
                    <a href="#" id="_tg_toggle" style="color:#93c5fd;margin-left:6px;text-decoration:none;">▸ 展開</a>
                    <div id="_tg_body" style="display:none;margin-top:6px;">
                        <div style="font-size:11px;color:#94a3b8;margin-bottom:4px;">只到 A8.2 核對勾選的專案：被刪除的歷程會移除（含說明書）、新歷程會抓、編號會更新。條件可以混搭。</div>
                        <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
                            <select id="_tg_bank" style="font-size:12px;max-width:150px;"><option value="">全部銀行</option>${Array.from(bankNames.entries()).map(([c, n]) => `<option value="${c}">${c} ${n}</option>`).join('')}</select>
                            <input id="_tg_kw" placeholder="專案名稱或序號" style="font-size:12px;width:120px;">
                        </div>
                        <div style="margin-top:4px;font-size:12px;">最後修改日 <input type="date" id="_tg_from" style="font-size:12px;"> ～ <input type="date" id="_tg_to" style="font-size:12px;"></div>
                        <div style="margin-top:4px;font-size:12px;color:#94a3b8;">
                            <span id="_tg_count"></span>
                            <a href="#" id="_tg_all" style="color:#93c5fd;margin-left:6px;">全選符合的</a>
                            <a href="#" id="_tg_none" style="color:#93c5fd;margin-left:6px;">全部取消</a>
                        </div>
                        <div id="_tg_list" style="max-height:220px;overflow:auto;margin-top:4px;border:1px solid #334155;border-radius:4px;"></div>
                        <button id="_mode_target_btn" style="${btnCss}background:#7c3aed;font-weight:bold;">🎯 只核對勾選的專案（已勾選 0 個）</button>
                    </div>
                </div>
                <div id="_mode_msg" style="font-size:12px;color:#fca5a5;margin-top:4px;"></div>
            `;
            btnGroup.parentNode.insertBefore(box, btnGroup);
            const countEl = box.querySelector('#_known_count');
            const winText = box.querySelector('#_win_text'), winFromEl = box.querySelector('#_win_from'), winToEl = box.querySelector('#_win_to');
            const fmtDate = v => String(v).replace(/-/g, '/');
            const refreshWin = () => {
                winText.textContent = `${fmtDate(winFromEl.value || windowFrom)} ～ ${fmtDate(winToEl.value || windowTo)}`;
                box.querySelector('#_win_basis').textContent = windowEdited ? '（已手動修改）' : `預設依據：${windowInfo.basis}`;
            };
            winFromEl.value = windowFrom; winToEl.value = windowTo; winToEl.max = todayYmd;
            refreshWin();
            box.querySelector('#_win_toggle').onclick = e => {
                e.preventDefault();
                const ed = box.querySelector('#_win_edit');
                const open = ed.style.display === 'none';
                ed.style.display = open ? '' : 'none';
                e.target.textContent = open ? '▾ 收合' : '▸ 修改';
            };
            [winFromEl, winToEl].forEach(el => el.onchange = () => { windowEdited = true; refreshWin(); });
            const msg = box.querySelector('#_mode_msg');
            const showCount = () => {
                countEl.textContent = knownRowSet.size > 0
                    ? `✅ 比對基準：${baseInfoText}`
                    : '⚠️ 比對基準是空的：快速模式會把所有專案當成新的，等同全部重抓';
            };
            showCount();

            box.querySelector('#_mode_inc_btn').onclick = async () => {
                skipEndedProjects = box.querySelector('#_skip_ended_cb').checked;
                await idbPut('skip_ended_projects', skipEndedProjects);
                box.remove(); resolve('inc');
            };
            box.querySelector('#_mode_fast_btn').onclick = () => {
                const f = winFromEl.value || windowFrom, t = winToEl.value || windowTo;
                if (f > t) { msg.style.color = '#fca5a5'; msg.textContent = '比對區間的起日不能晚於迄日。'; return; }
                windowFrom = f; windowTo = t;
                box.remove(); resolve('fast');
            };
            box.querySelector('#_mode_full_btn').onclick = () => { box.remove(); resolve('full'); };

            // ---------- 指定重新核對 ----------
            {
                const $ = sel => box.querySelector(sel);
                const chosen = new Set();
                const fmtMod = t => t ? `${t.slice(0, 4)}/${t.slice(4, 6)}/${t.slice(6, 8)} ${t.slice(8, 10)}:${t.slice(10, 12)}` : '';
                let matches = [];
                const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
                const refresh = () => {
                    const bank = $('#_tg_bank').value, kw = $('#_tg_kw').value.trim().toLowerCase();
                    const f = ($('#_tg_from').value || '').replace(/-/g, ''), t = ($('#_tg_to').value || '').replace(/-/g, '');
                    matches = allProjects.filter(p =>
                        (!bank || p.bank === bank) &&
                        (!kw || p.name.toLowerCase().includes(kw) || p.seq.includes(kw)) &&
                        (!f || p.latest.slice(0, 8) >= f) && (!t || p.latest.slice(0, 8) <= t));
                    const shown = matches.slice(0, 300);
                    $('#_tg_count').textContent = `符合 ${matches.length.toLocaleString()} 個專案${matches.length > 300 ? '（列出前 300 個）' : ''}`;
                    $('#_tg_list').innerHTML = shown.map(p => `
                        <label style="display:flex;gap:5px;align-items:flex-start;padding:3px 5px;font-size:12px;cursor:pointer;border-bottom:1px solid #1e293b;">
                            <input type="checkbox" data-pk="${p.pk}" ${chosen.has(p.pk) ? 'checked' : ''} style="margin-top:2px;">
                            <span>${esc(p.bankName)}｜${esc(p.name)}<br><span style="color:#94a3b8;">序號 ${p.seq}｜${p.count} 筆歷程｜最後修改 ${fmtMod(p.latest)}</span></span>
                        </label>`).join('');
                    $('#_tg_list').querySelectorAll('input[type=checkbox]').forEach(cb => cb.onchange = () => {
                        if (cb.checked) chosen.add(cb.dataset.pk); else chosen.delete(cb.dataset.pk);
                        updateBtn();
                    });
                    updateBtn();
                };
                const updateBtn = () => { $('#_mode_target_btn').textContent = `🎯 只核對勾選的專案（已勾選 ${chosen.size} 個）`; };
                $('#_tg_toggle').onclick = e => {
                    e.preventDefault();
                    const body = $('#_tg_body'), open = body.style.display === 'none';
                    body.style.display = open ? '' : 'none';
                    e.target.textContent = open ? '▾ 收合' : '▸ 展開';
                    if (open) refresh();
                };
                ['#_tg_bank', '#_tg_from', '#_tg_to'].forEach(id => $(id).onchange = refresh);
                $('#_tg_kw').oninput = refresh;
                $('#_tg_all').onclick = e => { e.preventDefault(); matches.forEach(p => chosen.add(p.pk)); refresh(); };
                $('#_tg_none').onclick = e => { e.preventDefault(); chosen.clear(); refresh(); };
                $('#_mode_target_btn').onclick = () => {
                    if (!chosen.size) { msg.style.color = '#fca5a5'; msg.textContent = '請先勾選要核對的專案。'; return; }
                    chosen.forEach(pk => { targetProjSet.add(pk); targetBankSet.add(pk.split('_')[0]); });
                    box.remove(); resolve('target');
                };
            }
        });
    }

    // ==================== 開始前三步驟：① 選資料夾 → ② 選比對基準 → ③ 選模式與區間 ====================
    stopBtn.style.display = 'none';

    // ---------- ① 選擇產品說明書存放資料夾 ----------
    typeStatusEl.textContent = '⏳ 步驟 1/3：選擇產品說明書存放位置…';
    const pdfTarget = await choosePdfTarget();
    pdfMode = pdfTarget.mode;
    pdfDirHandle = pdfTarget.handle || null;
    const SNAPSHOT_DIR = '_資料庫';
    const SNAPSHOT_FILE = '完整版_最新.csv';
    const LOG_DIR = '_執行紀錄';
    const fmtTime = t => new Date(t).toLocaleString('zh-TW', { hour12: false });
    const projCountOf = keys => new Set(keys.map(k => String(k).split('_').slice(0, 2).join('_'))).size;

    // ---------- ② 選擇比對基準（選定後整個替換瀏覽器暫存資料庫）----------
    let baseInfoText = '';
    async function chooseBase() {
        const sources = [];
        sources.push({ id: 'browser', label: '瀏覽器暫存資料庫', count: masterKeysAtStart.length, projects: projCountOf(masterKeysAtStart),
                       time: (compareLog && compareLog.updatedAt) || '未知', recs: null });
        if (pdfMode === 'folder') {
            try {
                projStatusEl.textContent = '讀取資料夾中的「完整版_最新.csv」…';
                const f = await (await (await pdfDirHandle.getDirectoryHandle(SNAPSHOT_DIR)).getFileHandle(SNAPSHOT_FILE)).getFile();
                const recs = extractRecordsFromFile(await f.text());
                sources.push({ id: 'folder', label: `資料夾：${SNAPSHOT_DIR}/${SNAPSHOT_FILE}`, count: recs.length,
                               projects: projCountOf(recs.map(r => r.key)), time: fmtTime(f.lastModified), recs });
            } catch (e) { /* 資料夾中沒有快照 */ }
            projStatusEl.textContent = '';
        }
        return new Promise(resolve => {
            const box = document.createElement('div');
            box.style.cssText = 'background:#0f172a;border:1px solid #475569;border-radius:6px;padding:10px;margin-bottom:10px;';
            const btnCss = 'color:#fff;border:none;padding:7px 12px;border-radius:4px;cursor:pointer;font-size:13px;width:100%;margin-top:6px;';
            box.innerHTML = `
                <div style="font-weight:bold;color:#fde68a;margin-bottom:4px;">🗃️ 比對基準：要以哪一份資料為準？</div>
                <div style="font-size:12px;color:#94a3b8;">選定後，瀏覽器暫存資料庫會<b>整個替換</b>成這一份，快速模式就拿它和系統比對；本次跑完的完整版也是以它為底合併。</div>
                <div id="_base_list" style="margin-top:6px;"></div>
                <label style="${btnCss}background:#334155;display:block;text-align:center;box-sizing:border-box;">
                    📄 選擇其他檔案…（例如舊的「全機構專案利率明細彙整_完整版」TXT/CSV，可多選）
                    <input type="file" id="_base_file" accept=".csv,.txt" multiple style="display:none;">
                </label>
                <div id="_base_warn" style="font-size:12px;color:#fca5a5;margin-top:6px;"></div>
                <button id="_base_ok" style="${btnCss}background:#16a34a;font-weight:bold;">使用此基準，下一步 ▶</button>
            `;
            btnGroup.parentNode.insertBefore(box, btnGroup);
            let selectedId = null;
            const listEl = box.querySelector('#_base_list'), warnEl = box.querySelector('#_base_warn');
            const render = () => {
                const usable = sources.filter(x => x.count > 0);
                const best = usable.slice().sort((a, b) => b.count - a.count || (a.id === 'folder' ? -1 : 1))[0];
                if (!selectedId) selectedId = best ? best.id : 'browser';
                listEl.innerHTML = sources.map(x => `
                    <label style="display:flex;gap:6px;align-items:flex-start;padding:5px 6px;margin-top:4px;border-radius:4px;cursor:pointer;background:${x.id === selectedId ? '#1e3a5f' : '#1e293b'};">
                        <input type="radio" name="_base_radio" value="${x.id}" ${x.id === selectedId ? 'checked' : ''} style="margin-top:3px;">
                        <span style="font-size:13px;">${x.label}${best && x.id === best.id ? ' <span style="color:#86efac;">（建議）</span>' : ''}<br>
                        <span style="font-size:12px;color:#94a3b8;">${x.count.toLocaleString()} 筆歷程／${x.projects.toLocaleString()} 個專案｜${x.time}</span></span>
                    </label>`).join('');
                listEl.querySelectorAll('input[type=radio]').forEach(r => r.onchange = () => { selectedId = r.value; render(); });
                const counts = usable.map(x => x.count);
                warnEl.textContent = counts.length > 1 && Math.max(...counts) > Math.min(...counts) * 1.05
                    ? `⚠️ 各來源筆數差距很大（${Math.min(...counts).toLocaleString()}～${Math.max(...counts).toLocaleString()} 筆），請確認選的是最新、最完整的一份。`
                    : (usable.length === 0 ? '⚠️ 目前沒有任何比對基準，快速模式會等同全部重抓。可以按上面的按鈕選擇以前的完整版檔案。' : '');
            };
            render();
            box.querySelector('#_base_file').onchange = async e => {
                const files = Array.from(e.target.files);
                e.target.value = '';
                if (!files.length) return;
                warnEl.style.color = '#fde68a'; warnEl.textContent = '讀取檔案中…';
                const map = new Map();
                for (const f of files) extractRecordsFromFile(await f.text()).forEach(r => map.set(r.key, r));
                const recs = Array.from(map.values());
                warnEl.style.color = '#fca5a5';
                if (!recs.length) { warnEl.textContent = '檔案中讀不到歷程資料（請用本腳本匯出的完整版 TXT 或 CSV）。'; return; }
                const idx = sources.findIndex(x => x.id === 'file');
                const src = { id: 'file', label: `檔案：${files.map(f => f.name).join('、')}`, count: recs.length,
                              projects: projCountOf(recs.map(r => r.key)), time: fmtTime(Math.max(...files.map(f => f.lastModified))), recs };
                if (idx >= 0) sources[idx] = src; else sources.push(src);
                selectedId = 'file';
                render();
            };
            box.querySelector('#_base_ok').onclick = () => { box.remove(); resolve(sources.find(x => x.id === selectedId) || sources[0]); };
        });
    }

    if (savedState && (savedState.completedProjects?.length > 0 || savedState.completedPages?.length > 0)) {
        // 續傳中：已抓的部分還在瀏覽器暫存裡，不能替換，否則會遺失
        baseInfoText = `續傳上次未完成的進度，沿用瀏覽器暫存資料庫（${masterKeysAtStart.length.toLocaleString()} 筆）`;
    } else {
        typeStatusEl.textContent = '⏳ 步驟 2/3：選擇比對基準…';
        const base = await chooseBase();
        if (base.id !== 'browser' && base.recs) {
            projStatusEl.textContent = `以「${base.label}」替換瀏覽器暫存資料庫（${base.count.toLocaleString()} 筆）…`;
            await masterClear();
            await masterPutMany(base.recs);
            masterKeysAtStart = base.recs.map(r => r.key);
            knownRowSet.clear();
            masterKeysAtStart.forEach(k => knownRowSet.add(k));
            await saveKnownIndex();
            projStatusEl.textContent = '';
        }
        baseInfoText = `${base.label}（${base.count.toLocaleString()} 筆歷程／${base.projects.toLocaleString()} 個專案｜${base.time}）`;
    }
    console.log(`🗃️ 比對基準：${baseInfoText}`);

    // 比對紀錄：資料夾裡的為正式版；與比對基準的專案數不一致時不採用，改以基準重建
    if (pdfMode === 'folder') {
        try {
            const f = await (await (await pdfDirHandle.getDirectoryHandle(SNAPSHOT_DIR)).getFileHandle(COMPARE_LOG_FILE)).getFile();
            compareLog = JSON.parse(await f.text());
        } catch (e) { /* 沒有就沿用瀏覽器暫存的比對紀錄 */ }
    }
    let compareLogNote = '';
    if (compareLog) {
        const baseProj = projCountOf(masterKeysAtStart);
        if (compareLog.projectCount === baseProj) {
            compareLogNote = '比對紀錄與基準一致';
        } else {
            compareLogNote = `比對紀錄（${compareLog.projectCount} 個專案）與基準（${baseProj} 個專案）不一致，改以基準為準`;
            compareLog = null;
        }
        console.log(compareLogNote);
    }
    windowInfo = defaultWindowFrom(compareLog);
    if (compareLogNote && compareLog) windowInfo.basis += `；${compareLogNote}`;
    windowFrom = windowInfo.from;

    // ---------- ③ 選擇抓取模式與比對區間 ----------
    // 續傳時沿用中斷前的模式與比對區間（不再詢問，避免選錯）
    const isResumingRun = !!(savedState && (savedState.completedProjects?.length > 0 || savedState.completedPages?.length > 0));
    let runMode;   // 'fast' | 'inc' | 'full'
    const MODE_NAME = { fast: '快速', inc: '逐一檢查每個專案', full: '全部重新抓取', target: '指定核對' };
    if (isResumingRun && state.runSettings && state.runSettings.mode) {
        const rs = state.runSettings;
        runMode = rs.mode;
        windowFrom = rs.windowFrom || windowFrom;
        windowTo = rs.windowTo || windowTo;
        windowEdited = !!rs.windowEdited;
        skipEndedProjects = !!rs.skipEnded;
        (rs.targetProjects || []).forEach(pk => { targetProjSet.add(pk); targetBankSet.add(pk.split('_')[0]); });
        console.log(`續傳：沿用中斷前的模式「${MODE_NAME[runMode]}」${runMode === 'fast' ? `，比對區間 ${windowFrom}～${windowTo}` : ''}`);
    } else {
        typeStatusEl.textContent = isResumingRun
            ? '⏳ 步驟 3/3：續傳中，請選擇與中斷前「相同」的抓取模式…'
            : '⏳ 步驟 3/3：選擇抓取模式…';
        runMode = await chooseRunMode();
    }
    if (isResumingRun && state.runSettings) fullVerify = !!state.runSettings.fullVerify;
    state.runSettings = { mode: runMode, windowFrom, windowTo, windowEdited, skipEnded: skipEndedProjects, fullVerify, targetProjects: Array.from(targetProjSet) };
    await persistState();
    incrementalMode = runMode !== 'full';
    let fastMode = runMode === 'fast';
    if (runMode !== 'inc') skipEndedProjects = false;
    stopBtn.style.display = '';
    typeStatusEl.textContent = pdfMode === 'folder'
        ? `📁 產品說明書將存到「${pdfDirHandle.name}」資料夾（${USE_BANK_SUBFOLDER ? '依銀行分子資料夾' : '全部放同一層'}）`
        : pdfMode === 'download' ? '⬇️ 產品說明書將存到瀏覽器下載資料夾' : '⏭ 本次不下載產品說明書';
    typeStatusEl.textContent += `｜${MODE_NAME[runMode]}${isResumingRun ? '（續傳）' : ''}${incrementalMode ? `（比對基準 ${knownRowSet.size.toLocaleString()} 筆）` : ''}`;
    console.log(typeStatusEl.textContent);

    // 讀取資料夾中既有 PDF 的檔名，得知哪些歷程已有說明書（增量模式下，已抓過但缺 PDF 的歷程仍會補抓）
    if (pdfMode === 'folder') {
        projStatusEl.textContent = '正在清點資料夾內既有的產品說明書…';
        const fakeFiles = [];   // 內容其實是「說明書未上傳」訊息的檔案
        pdfFileMap.clear();
        let scanned = 0;
        const scanDir = async (dir, depth, prefix = '') => {
            for await (const entry of dir.values()) {
                if (entry.kind === 'file') {
                    const m = entry.name.match(/^([^_]+)_(\d+)_(\d+)_/);
                    if (!m) continue;
                    const key = `${m[1]}_${m[2]}_${m[3]}`;
                    scanned++;
                    if (scanned % 200 === 0) projStatusEl.textContent = `正在清點資料夾內既有的產品說明書… ${scanned.toLocaleString()}`;
                    // 只有很小的檔案才可能是系統訊息，大檔直接視為正常說明書
                    let isFake = false;
                    try {
                        const file = await entry.getFile();
                        if (file.size <= 4096 && await readSystemTextMessage(file)) isFake = true;
                    } catch (e) {}
                    if (isFake) fakeFiles.push({ dir, name: entry.name, key });
                    else {
                        pdfKeySet.add(key);
                        if (!pdfFileMap.has(key)) pdfFileMap.set(key, []);
                        pdfFileMap.get(key).push({ dir, name: entry.name, path: prefix + entry.name });
                    }
                } else if (entry.kind === 'directory' && depth === 0 && !entry.name.startsWith('_')) {
                    await scanDir(entry, 1, `${entry.name}/`);
                }
            }
        };
        try { await scanDir(pdfDirHandle, 0); } catch (e) { console.warn('清點資料夾失敗:', e); }

        // 刪除假說明書檔，並把這些歷程記為「未上傳」，之後不再重試
        if (fakeFiles.length > 0) {
            projStatusEl.textContent = `清理 ${fakeFiles.length.toLocaleString()} 個「說明書未上傳」的假檔案…`;
            const fakeKeys = new Set();
            for (const f of fakeFiles) {
                try { await f.dir.removeEntry(f.name); } catch (e) { console.warn('刪除失敗', f.name, e); }
                fakeKeys.add(f.key);
                if (isOldEnoughToGiveUp(f.key)) noPdfSet.add(f.key);   // 近期的仍保留重試機會
            }
            // 更新完整資料庫裡這些歷程的說明書狀態
            const all = await masterGetAll();
            const updated = [];
            for (const rec of all) {
                if (!fakeKeys.has(rec.key) || !rec.row) continue;
                rec.row.pdfStatus = NO_DOC_STATUS;
                rec.row.pdfFileName = '';
                rec.block = normalizeBlock(rowToBlock(rec.row));
                updated.push(rec);
            }
            await masterPutMany(updated);
            await saveKnownIndex();
            console.log(`已清理 ${fakeFiles.length} 個說明書未上傳的假檔案，更新資料庫 ${updated.length} 筆。`);
        }
        // 說明書狀態校正：以資料夾實際檔案為準，修正完整資料庫裡過時的說明書狀態與檔名
        {
            const all = await masterGetAll();
            const fixed = [];
            let fixHas = 0, fixMissing = 0;
            for (const rec of all) {
                const r = rec.row;
                if (!r) continue;
                const files = pdfFileMap.get(rec.key);
                let st = r.pdfStatus || '', fn = r.pdfFileName || '';
                if (files && files.length) {
                    const path = files[0].path;
                    if (!/^✅ 已存檔/.test(st) || /（注意|\.\*$/.test(st + fn) || fn !== path) {
                        st = /^✅ 已存檔/.test(st) && !/（注意/.test(st) ? st : '✅ 已存檔';
                        fn = path; fixHas++;
                    }
                } else if (/^(✅|⏩)/.test(st)) {
                    st = noPdfSet.has(rec.key) ? NO_DOC_STATUS : '❌ 資料夾中找不到檔案（逐一檢查模式或下次點開時會重新下載）';
                    fn = ''; fixMissing++;
                }
                if (st !== (r.pdfStatus || '') || fn !== (r.pdfFileName || '')) {
                    r.pdfStatus = st; r.pdfFileName = fn;
                    rec.block = normalizeBlock(rowToBlock(r));
                    fixed.push(rec);
                }
            }
            if (fixed.length) {
                await masterPutMany(fixed);
                console.log(`說明書狀態校正：${fixed.length} 筆（補上實際檔名 ${fixHas}、資料夾中已無檔案 ${fixMissing}）`);
            }
            state.pdfStatusFixed = fixed.length;
        }
        projStatusEl.textContent = `資料夾內已有 ${pdfKeySet.size.toLocaleString()} 份產品說明書${fakeFiles.length ? `（已清理 ${fakeFiles.length.toLocaleString()} 個「未上傳」假檔案）` : ''}`;
    }

    // 完整資料庫索引：銀行代碼 → 專案序號 → 歷程鍵集合；以及各專案最新一筆的訖日
    const masterIndex = new Map();
    const projLatest = new Map();   // `${bank}_${seq}` → { mod, endDate }
    {
        const allRecs = await masterGetAll();
        for (const rec of allRecs) {
            const m = String(rec.key).match(/^([^_]+)_(\d+)_(\d+)$/);
            if (!m) continue;
            const [, bank, seq, mod] = m;
            if (!masterIndex.has(bank)) masterIndex.set(bank, new Map());
            const bm = masterIndex.get(bank);
            if (!bm.has(seq)) bm.set(seq, new Set());
            bm.get(seq).add(rec.key);
            const pk = `${bank}_${seq}`;
            const cur = projLatest.get(pk);
            if (!cur || mod > cur.mod) projLatest.set(pk, { mod, endDate: (rec.row && rec.row.endDate) || '' });
        }
    }
    function isProjectLongEnded(bankCode, seq) {
        const info = projLatest.get(`${bankCode}_${seq}`);
        if (!info) return false;                                 // 資料庫沒有 → 新專案，一定要查
        const m = String(info.endDate).match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
        if (!m) return false;                                    // 無訖日或格式不明 → 要查
        const end = new Date(+m[1], +m[2] - 1, +m[3]);
        return (Date.now() - end.getTime()) / 86400000 > ENDED_GRACE_DAYS;
    }

    // ==================== 4. 背景防閒置 Keep-Alive 計時器 ====================
    const keepAliveTimer = setInterval(() => {
        try {
            [document, liveDoc, window.top?.document].forEach(d => {
                if (d) {
                    d.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
                    d.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
                }
            });
        } catch (e) {}
    }, 25000);

    // ==================== 5. 網路請求與頁面/分頁解析輔助函式 ====================
    const parser = new DOMParser();

    async function postAndParseWithCheck(url, bodyParams, retries = 3) {
        for (let attempt = 1; attempt <= retries; attempt++) {
            try {
                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: bodyParams.toString(),
                    credentials: 'same-origin'
                });

                if (res.redirected && /login|default|timeout|error/i.test(res.url)) {
                    throw new Error('SESSION_EXPIRED');
                }
                if (!res.ok) throw new Error(`HTTP ${res.status}`);

                const html = await res.text();
                const doc = parser.parseFromString(html, 'text/html');

                const hasSelect = !!doc.getElementById('ctl00_ContentPlaceHolder1_drpListBKTYPE');
                const hasViewState = !!doc.querySelector('#__VIEWSTATE');
                if (!hasSelect || !hasViewState) {
                    throw new Error('SESSION_EXPIRED');
                }

                return doc;
            } catch (err) {
                if (err.message === 'SESSION_EXPIRED') {
                    throw err;
                }
                if (attempt === retries) throw err;
                console.warn(`連線重試中 (${attempt}/${retries})...`, err);
                await new Promise(r => setTimeout(r, 600 * attempt));
            }
        }
    }

    function buildPostData(sourceDoc, overrides = {}) {
        const form = sourceDoc.querySelector('form');
        const params = new URLSearchParams();
        if (!form) return params;

        params.set('__EVENTTARGET', '');
        params.set('__EVENTARGUMENT', '');

        const elements = form.querySelectorAll('input, select, textarea');
        elements.forEach(el => {
            if (!el.name || el.disabled) return;
            const tag = el.tagName.toUpperCase();
            const type = (el.type || '').toLowerCase();

            // 排除 submit/button，確保絕對不會觸發 gvPIRM 內的「刪除」按鈕
            if (type === 'submit' || type === 'button' || type === 'image' || type === 'reset' || type === 'file') return;
            if ((type === 'checkbox' || type === 'radio') && !el.checked) return;

            if (tag === 'SELECT') {
                if (el.options.length === 0 || el.selectedIndex < 0) return;
                const selectedOpt = el.options[el.selectedIndex];
                params.set(el.name, selectedOpt ? selectedOpt.value : el.value);
                return;
            }

            params.append(el.name, el.value ?? '');
        });

        // 頁面上有「包含已結案」時一律勾選（A8.1 與 A8.2 都是），避免結案專案被漏掉或誤判為刪除
        const CLOSED_NAME = 'ctl00$ContentPlaceHolder1$cbClosed';
        if (form.querySelector(`[name="${CLOSED_NAME}"]`) && !(CLOSED_NAME in overrides)) params.set(CLOSED_NAME, 'on');

        for (const [k, v] of Object.entries(overrides)) {
            if (v === null) {
                params.delete(k);
            } else {
                params.set(k, v);
            }
        }
        return params;
    }

    function getSafeDefaultOption(doc, selectId) {
        const sel = doc.getElementById(selectId);
        if (!sel || sel.options.length === 0) return null;
        const defaultOpt = Array.from(sel.options).find(o => o.value === '--請選擇--');
        return defaultOpt ? defaultOpt.value : sel.options[0].value;
    }

    // 擷取當前頁面上的所有「選擇」(Select$0, Select$1...)
    function parseSelectItems(doc) {
        const items = [];
        const links = doc.querySelectorAll('a[href*="ctl00$ContentPlaceHolder1$gvPIRM"]');
        const regex = /__doPostBack\(['"]ctl00\$ContentPlaceHolder1\$gvPIRM['"]\s*,\s*['"](Select\$\d+)['"]\)/;

        links.forEach(a => {
            const href = a.getAttribute('href') || '';
            const match = href.match(regex);
            if (match) {
                const tr = a.closest('tr');
                const tds = tr ? Array.from(tr.querySelectorAll('td')) : [];
                items.push({
                    eventArg: match[1],
                    seqNo: tds[1] ? tds[1].textContent.trim() : '',
                    orgCode: tds[2] ? tds[2].textContent.trim() : '',
                    listProjName: tds[3] ? tds[3].textContent.trim() : '',
                    lastModTime: tds[4] ? tds[4].textContent.trim() : ''
                });
            }
        });
        return items;
    }

    // 【關鍵新增】檢查當前 gvPIRM 頁面是否具有前往指定頁碼 (例如 Page$2, Page$3...) 的分頁連結
    function hasPageLink(doc, targetPageNum) {
        const links = doc.querySelectorAll('a[href*="ctl00$ContentPlaceHolder1$gvPIRM"]');
        const regex = new RegExp(`__doPostBack\\(['"]ctl00\\$ContentPlaceHolder1\\$gvPIRM['"]\\s*,\\s*['"]Page\\$${targetPageNum}['"]\\)`);
        for (const a of links) {
            if (regex.test(a.getAttribute('href') || '')) {
                return true;
            }
        }
        return false;
    }

    // 取得當前分頁列可見的最大頁碼（供進度條顯示，若超過 10 頁有 ... 也會隨翻頁動態更新）
    function getMaxVisiblePage(doc, currentPageNum) {
        let maxP = currentPageNum;
        const links = doc.querySelectorAll('a[href*="ctl00$ContentPlaceHolder1$gvPIRM"]');
        const regex = /__doPostBack\(['"]ctl00\$ContentPlaceHolder1\$gvPIRM['"]\s*,\s*['"]Page\$(\d+)['"]\)/;
        links.forEach(a => {
            const match = (a.getAttribute('href') || '').match(regex);
            if (match) {
                const p = parseInt(match[1], 10);
                if (p > maxP) maxP = p;
            }
        });
        return maxP;
    }

    // ==================== 5.5 產品說明書 PDF 下載輔助函式 ====================
    function sanitizeFileName(name, maxLen = 60) {
        const cleaned = String(name || '')
            .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
            .replace(/[\s　]+/g, '')
            .replace(/_+/g, '_')
            .trim();
        return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
    }

    // 從 Content-Disposition 解析伺服器提供的原始檔名（支援 filename*=UTF-8'' 與 URL 編碼）
    function parseDispositionFileName(cd) {
        if (!cd) return '';
        let m = cd.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/);
        if (m) {
            try { return decodeURIComponent(m[1].trim().replace(/^"|"$/g, '')); } catch (e) {}
        }
        m = cd.match(/filename\s*=\s*"?([^";]+)"?/i);
        if (m) {
            const raw = m[1].trim();
            try { return decodeURIComponent(raw.replace(/\+/g, ' ')); } catch (e) { return raw; }
        }
        return '';
    }

    // 送出下載按鈕的 POST，回傳檔案 Blob；若伺服器回傳的是網頁（例如跳出「查無檔案」）則回傳 ok:false
    async function postAndDownloadFile(url, bodyParams, retries = 3) {
        for (let attempt = 1; attempt <= retries; attempt++) {
            try {
                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: bodyParams.toString(),
                    credentials: 'same-origin'
                });

                if (res.redirected && /login|default|timeout|error/i.test(res.url)) {
                    throw new Error('SESSION_EXPIRED');
                }
                if (!res.ok) throw new Error(`HTTP ${res.status}`);

                const ct = (res.headers.get('Content-Type') || '').toLowerCase();
                const cd = res.headers.get('Content-Disposition') || '';

                // 回傳 HTML 且非附件 → 沒拿到檔案
                if (ct.includes('text/html') && !/attachment/i.test(cd)) {
                    const html = await res.text();
                    const d = parser.parseFromString(html, 'text/html');
                    if (!d.getElementById('ctl00_ContentPlaceHolder1_drpListBKTYPE') || !d.querySelector('#__VIEWSTATE')) {
                        throw new Error('SESSION_EXPIRED');
                    }
                    const alertMsg = html.match(/alert\(\s*['"]([^'"]+)['"]\s*\)/);
                    return { ok: false, reason: alertMsg ? `系統訊息：${alertMsg[1]}` : '伺服器回傳網頁而非檔案' };
                }

                const blob = await res.blob();
                if (blob.size === 0) return { ok: false, reason: '檔案大小為 0' };
                // 系統以 txt 回覆「產品說明書未上傳或不存在。」→ 這筆沒有說明書，不存檔
                const sysMsg = await readSystemTextMessage(blob);
                if (sysMsg) return { ok: false, noDoc: true, reason: sysMsg };
                // 有些情況伺服器以「附件」名義回傳錯誤網頁 → 檢查內容開頭是否為 HTML
                const headText = (await blob.slice(0, 512).text()).replace(/^\uFEFF/, '').trimStart().toLowerCase();
                if (headText.startsWith('<!doctype html') || headText.startsWith('<html') || headText.startsWith('<?xml') && headText.includes('<html')) {
                    const t = (await blob.slice(0, 20000).text()).match(/<title[^>]*>([^<]*)<\/title>/i);
                    return { ok: false, reason: `伺服器回傳網頁而非檔案${t && t[1].trim() ? `（標題：${t[1].trim()}）` : ''}` };
                }
                return { ok: true, blob, origName: parseDispositionFileName(cd), contentType: ct };
            } catch (err) {
                if (err.message === 'SESSION_EXPIRED') throw err;
                if (attempt === retries) throw err;
                console.warn(`PDF 下載重試中 (${attempt}/${retries})...`, err);
                await new Promise(r => setTimeout(r, 600 * attempt));
            }
        }
    }

    // ---------- 存檔目的地：使用者選的資料夾 (File System Access API) 或瀏覽器下載資料夾 ----------

    function saveBlobAsDownload(blob, fileName) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 30000); // 延後釋放，避免下載尚未開始就被取消
    }

    async function getBankDir(folderName) {
        if (!USE_BANK_SUBFOLDER) return pdfDirHandle;
        if (bankDirCache.has(folderName)) return bankDirCache.get(folderName);
        const dir = await pdfDirHandle.getDirectoryHandle(folderName, { create: true });
        bankDirCache.set(folderName, dir);
        return dir;
    }

    async function fileExistsInFolder(folderName, fileName) {
        if (pdfMode !== 'folder') return false;
        try {
            const dir = await getBankDir(folderName);
            const fh = await dir.getFileHandle(fileName);
            const f = await fh.getFile();
            return f.size > 0;
        } catch (e) {
            return false;
        }
    }

    async function writeToFolder(folderName, fileName, blob) {
        const dir = await getBankDir(folderName);
        const fh = await dir.getFileHandle(fileName, { create: true });
        const w = await fh.createWritable();
        await w.write(blob);
        await w.close();
    }

    // ---------- 檔名規則 ----------
    // 子資料夾（USE_BANK_SUBFOLDER = true 時才建立）：{銀行代碼}_{銀行名稱}　例：004_臺灣銀行
    // 檔名  ：{銀行代碼}_{專案序號}_{最後修改時間}_{原始|調整}_{專案名稱}.{副檔名}
    //   例：004_20260815103022_20260831162008_調整_定存專案ABC.pdf
    //   副檔名依下載檔案的實際內容判斷（PDF / Word / Excel / 圖片…），不一律存成 .pdf
    // 前三段 = 分析比對系統 HTML 的 uniqueRowId（銀行代碼_專案序號_最後修改時間），之後可直接對應到每一筆歷程
    function buildPdfNames(bankOpt, projOpt, rowMeta, pageNum, idxOnPage, tag) {
        const digits = s => String(s || '').replace(/\D/g, '');
        const seq = digits(rowMeta.seqNo) || digits(projOpt.code) || 'NOSEQ';
        const mod = digits(rowMeta.lastModTime) || `P${pageNum}-${idxOnPage}`;
        const bankCode = sanitizeFileName(bankOpt.code, 10);
        const folderName = `${bankCode}_${sanitizeFileName(bankOpt.text, 20)}`;
        const keyPrefix = `${bankCode}_${seq}_${mod}`;
        const baseName = `${keyPrefix}_${tag}_${sanitizeFileName(projOpt.text, 30)}`;
        const withExt = ext => {
            const fileName = baseName + ext;
            return { folderName, fileName, relPath: USE_BANK_SUBFOLDER ? `${folderName}/${fileName}` : fileName };
        };
        return { folderName, keyPrefix, baseName, withExt };
    }

    // 依檔頭判斷實際檔案格式，決定副檔名
    async function detectExtension(blob, origName) {
        let b = new Uint8Array(0);
        try { b = new Uint8Array(await blob.slice(0, 8).arrayBuffer()); } catch (e) {}
        const startsWith = (...arr) => arr.every((v, i) => b[i] === v);
        const origExt = ((origName || '').match(/\.([A-Za-z0-9]{1,5})$/) || [])[1];
        const origLower = origExt ? origExt.toLowerCase() : '';
        if (startsWith(0x25, 0x50, 0x44, 0x46)) return { ext: '.pdf', isPdf: true };                     // %PDF
        if (startsWith(0x50, 0x4B, 0x03, 0x04)) {                                                          // ZIP 容器：docx/xlsx/pptx/zip
            return { ext: ['docx', 'xlsx', 'pptx', 'zip', 'odt'].includes(origLower) ? '.' + origLower : '.docx', isPdf: false };
        }
        if (startsWith(0xD0, 0xCF, 0x11, 0xE0)) {                                                          // 舊版 Office：doc/xls/ppt
            return { ext: ['doc', 'xls', 'ppt'].includes(origLower) ? '.' + origLower : '.doc', isPdf: false };
        }
        if (startsWith(0xFF, 0xD8, 0xFF)) return { ext: '.jpg', isPdf: false };
        if (startsWith(0x89, 0x50, 0x4E, 0x47)) return { ext: '.png', isPdf: false };
        if (startsWith(0x7B, 0x5C, 0x72, 0x74, 0x66)) return { ext: '.rtf', isPdf: false };              // {\rtf
        if (origLower) return { ext: '.' + origLower, isPdf: origLower === 'pdf' };
        return { ext: '.bin', isPdf: false };
    }

    // 依「本次調整說明」是否有內容，決定下載原說明書或調整版說明書
    async function downloadProductPdf(docSelect, typeOpt, bankOpt, projOpt, rowMeta, pageNum, idxOnPage) {
        const modifyEl = docSelect.getElementById('ctl00_ContentPlaceHolder1_tbModifyDesc');
        const modifyDesc = modifyEl ? String(modifyEl.value ?? modifyEl.textContent ?? '').trim() : '';
        const hasModify = modifyDesc !== '';

        let btn = docSelect.getElementById(hasModify ? BTN_PDF_MODIFY : BTN_PDF_ORIGINAL);
        let typeLabel = hasModify ? '本次調整之產品說明書' : '產品說明書';
        let tag = hasModify ? '調整' : '原始';

        // 有調整說明但頁面沒有調整版按鈕 → 退回下載原說明書，並在紀錄中註明
        if ((!btn || btn.disabled) && hasModify) {
            const fallback = docSelect.getElementById(BTN_PDF_ORIGINAL);
            if (fallback && !fallback.disabled) {
                btn = fallback;
                typeLabel = '產品說明書（找不到調整版按鈕，改下載原說明書）';
                tag = '原始';
            }
        }

        if (!btn || btn.disabled || !btn.name) {
            return { result: 'fail', type: typeLabel, status: '⚠️ 頁面上沒有下載按鈕', fileName: '' };
        }

        const names = buildPdfNames(bankOpt, projOpt, rowMeta, pageNum, idxOnPage, tag);

        // 資料夾中已有這筆歷程的說明書（不論副檔名，上個月抓過或續傳）→ 不重複下載
        if (pdfMode === 'folder' && pdfKeySet.has(names.keyPrefix)) {
            const existing = (pdfFileMap.get(names.keyPrefix) || [])[0];
            return { result: 'skip', type: typeLabel, status: '✅ 已存檔（先前已下載）', fileName: existing ? existing.path : '' };
        }

        const params = buildPostData(docSelect, {
            '__EVENTTARGET': '',
            '__EVENTARGUMENT': '',
            [btn.name]: btn.getAttribute('value') || btn.value || '',
            'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue,
            'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue,
            'ctl00$ContentPlaceHolder1$drpListProjectname': projOpt.rawValue
        });

        const res = await postAndDownloadFile(postUrl, params);
        if (!res.ok && res.noDoc) {
            return { result: 'nodoc', type: typeLabel, status: NO_DOC_STATUS, fileName: '' };
        }
        if (!res.ok) {
            return { result: 'fail', type: typeLabel, status: `❌ ${res.reason}`, fileName: '' };
        }

        // 依實際內容決定副檔名
        const det = await detectExtension(res.blob, res.origName);
        const formatNote = det.isPdf ? '' : `（檔案格式：${det.ext.slice(1).toUpperCase()}）`;
        const out = names.withExt(det.ext);

        if (pdfMode === 'folder') {
            await writeToFolder(out.folderName, out.fileName, res.blob);
            return { result: 'ok', type: typeLabel, status: `✅ 已存檔${formatNote}`, fileName: out.relPath };
        } else {
            // 瀏覽器下載無法建子資料夾，檔名本身已含銀行代碼
            saveBlobAsDownload(res.blob, out.fileName);
            return { result: 'ok', type: typeLabel, status: `✅ 已下載${formatNote}`, fileName: out.fileName };
        }
    }
    // ==================== 6. 解析 #ctl00_ContentPlaceHolder1_BIRP11 表格內容 ====================
    function extractBIRP11(doc, typeOpt, bankOpt, projOpt, rowMeta, pageNum, idxOnPage, totalOnPage, globalIdx) {
        const table = doc.getElementById('ctl00_ContentPlaceHolder1_BIRP11');
        const headerLines = [
            `============================================================`,
            `【機構類別】${typeOpt.text}`,
            `【銀 行 別】${bankOpt.code} ${bankOpt.text}`,
            `【選單代碼】${projOpt.code}`,
            `【選單名稱】${projOpt.text}`,
            `【歷程筆數】第 ${pageNum} 頁 - 第 ${idxOnPage} / ${totalOnPage} 筆 (${rowMeta.eventArg} | 專案累計第 ${globalIdx} 筆)`,
            `【清單資訊】專案序號：${rowMeta.seqNo || '無'} | 機構代號：${rowMeta.orgCode || '無'} | 最後修改時間：${rowMeta.lastModTime || '無'}`
        ];

        if (!table) {
            return {
                text: [
                    ...headerLines,
                    `【狀態】⚠️ 查無明細表格 (ctl00_ContentPlaceHolder1_BIRP11)`,
                    `============================================================`
                ].join('\r\n'),
                rowObj: null
            };
        }

        const getVal = id => {
            const el = doc.getElementById(id);
            if (!el) return '';
            return (el.value !== undefined ? el.value : el.textContent).trim();
        };

        const getChecked = id => {
            const el = doc.getElementById(id);
            return !!(el && el.checked);
        };

        const getCheckedLabels = containerId => {
            const container = doc.getElementById(containerId);
            if (!container) return '無';
            const checkedInputs = container.querySelectorAll('input:checked');
            const labels = Array.from(checkedInputs).map(input => {
                const lbl = container.querySelector(`label[for="${input.id}"]`) || input.parentElement.querySelector('label');
                return lbl ? lbl.textContent.trim() : input.value;
            });
            return labels.length > 0 ? labels.join('、') : '無';
        };

        const projectName = getVal('ctl00_ContentPlaceHolder1_tbProjectName');
        const isContinue = getChecked('ctl00_ContentPlaceHolder1_cbContinue') ? '是' : '否';
        const depositKind = getCheckedLabels('ctl00_ContentPlaceHolder1_rbDepositKind');
        const depositPeriod = getCheckedLabels('ctl00_ContentPlaceHolder1_cbDepositPeriod');
        const depositPeriodDesc = getVal('ctl00_ContentPlaceHolder1_tbDepositPeriodDesc');
        const projectPurpose = getCheckedLabels('ctl00_ContentPlaceHolder1_cbProjectPurpose');
        const projectPurposeDesc = getVal('ctl00_ContentPlaceHolder1_tbProjectPurposeDesc');
        const objectScope = getCheckedLabels('ctl00_ContentPlaceHolder1_cbObject');
        const objectDesc = getVal('ctl00_ContentPlaceHolder1_tbObjectDesc');
        const condition = getCheckedLabels('ctl00_ContentPlaceHolder1_cbCondition');
        const conditionDesc = getVal('ctl00_ContentPlaceHolder1_tbConditionDesc');

        const startDate = getVal('ctl00_ContentPlaceHolder1_txtValStartDate');
        const endDate = getVal('ctl00_ContentPlaceHolder1_txtValEndDate');
        const noEndDate = getChecked('ctl00_ContentPlaceHolder1_cbNoEndDate');

        const interestWay = getCheckedLabels('ctl00_ContentPlaceHolder1_rbInterestWay');
        const interestWayDesc = getVal('ctl00_ContentPlaceHolder1_tbInterestWayDesc');
        const highestRate = getVal('ctl00_ContentPlaceHolder1_tbHighestRate');

        const projectTarget = getVal('ctl00_ContentPlaceHolder1_tbProjectTarget');
        const noTarget = getChecked('ctl00_ContentPlaceHolder1_cbNoTarget');

        const userName = getVal('ctl00_ContentPlaceHolder1_tbUserName');
        const userPhone = getVal('ctl00_ContentPlaceHolder1_tbUserPhone');
        const managerName = getVal('ctl00_ContentPlaceHolder1_tbUserName2');
        const managerPhone = getVal('ctl00_ContentPlaceHolder1_tbUserPhone2');

        const modifyDesc = getVal('ctl00_ContentPlaceHolder1_tbModifyDesc');
        const validDate = getVal('ctl00_ContentPlaceHolder1_txtValidDate');

        const textBlock = [
            ...headerLines,
            `------------------------------------------------------------`,
            `【專案名稱】${projectName} | 是否續辦：${isContinue === '是' ? '是 (本專案為續辦)' : '否'}`,
            `【存款種類】${depositKind}`,
            `【存  期】${depositPeriod}${depositPeriodDesc ? ` (其他說明：${depositPeriodDesc})` : ''}`,
            `【專案目的】${projectPurpose}${projectPurposeDesc ? ` (其他說明：${projectPurposeDesc})` : ''}`,
            `【適用對象】${objectScope}${objectDesc ? ` (其他說明：${objectDesc})` : ''}`,
            `【條件限制】${condition}`,
            `【條件說明】${conditionDesc || '無'}`,
            `【專案起訖】起日：${startDate || '無'} ～ 訖日：${noEndDate ? '無訖日' : (endDate || '無')}`,
            `【計息方式】${interestWay}${interestWayDesc ? ` (其他說明：${interestWayDesc})` : ''}`,
            `【最高優惠利率(%)】${highestRate || '無'}`,
            `【專案目標金額(億元)】${noTarget ? '無目標金額' : (projectTarget || '無')}`,
            `【填 寫 人】姓名：${userName} | 聯絡電話：${userPhone}`,
            `【部門經理】姓名：${managerName} | 聯絡電話：${managerPhone}`,
            `【本次調整說明】${modifyDesc || '無'} (調整生效日：${validDate || '無'})`
        ].join('\r\n');

        const rowObj = {
            bankType: typeOpt.text,
            bankCode: bankOpt.code,
            bankName: bankOpt.text,
            optValue: projOpt.code,
            optText: projOpt.text,
            pageNum: `${pageNum}`,
            historyIndex: `第${pageNum}頁-${idxOnPage}/${totalOnPage} (總第${globalIdx}筆)`,
            eventArg: `Page$${pageNum}:${rowMeta.eventArg}`,
            seqNo: rowMeta.seqNo,
            orgCode: rowMeta.orgCode,
            lastModTime: rowMeta.lastModTime,
            projectName,
            isContinue,
            depositKind,
            depositPeriod,
            depositPeriodDesc,
            projectPurpose,
            projectPurposeDesc,
            objectScope,
            objectDesc,
            condition,
            conditionDesc,
            startDate,
            endDate: noEndDate ? '無訖日' : endDate,
            interestWay,
            interestWayDesc,
            highestRate,
            projectTarget: noTarget ? '無目標金額' : projectTarget,
            userName,
            userPhone,
            managerName,
            managerPhone,
            modifyDesc,
            validDate
        };

        return { text: textBlock, rowObj };
    }

    // ==================== 7. 檔案下載輔助函式 (TXT 與 CSV) ====================
    function downloadTxt(textArray, suffix = '') {
        const finalContent = textArray.join('\r\n\r\n') + '\r\n============================================================\r\n';
        const blob = new Blob(['\uFEFF' + finalContent], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const timestamp = localStamp();
        a.href = url;
        a.download = `全機構專案利率明細彙整${suffix}_${timestamp}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    function buildCsvText(rows) {
        const escapeCsv = val => `"${String(val ?? '').replace(/"/g, '""')}"`;
        return '\uFEFF' + [
            CSV_HEADERS.map(escapeCsv).join(','),
            ...rows.map(r => CSV_KEYS.map(k => escapeCsv(r[k])).join(','))
        ].join('\r\n');
    }

    // ---------- 執行紀錄 ----------
    async function writeTextToFolder(dirName, fileName, text, mime) {
        const dir = await pdfDirHandle.getDirectoryHandle(dirName, { create: true });
        const fh = await dir.getFileHandle(fileName, { create: true });
        const w = await fh.createWritable();
        await w.write(new Blob([text], { type: mime }));
        await w.close();
    }

    // 依完整資料庫＋本次 A8.1 結果產生比對紀錄；只有「完成」時才更新「上次完成執行日」
    async function saveCompareLog(completed) {
        const all = await masterGetAll();
        const projects = {};
        for (const rec of all) {
            const m = String(rec.key).match(/^([^_]+)_(\d+)_(\d+)$/);
            if (!m) continue;
            const pk = `${m[1]}_${m[2]}`;
            const r = rec.row || {};
            const p = projects[pk] || (projects[pk] = { 銀行代碼: m[1], 銀行名稱: r.bankName || '', 機構類別: r.bankType || '', 專案名稱: r.projectName || r.optText || '', 歷程: {} });
            p.歷程[m[3]] = { 說明書: String(r.pdfStatus || '').replace(/^[^\p{L}\p{N}]+/u, '') || '未記錄', 檔案: r.pdfFileName || '' };
        }
        for (const [pk, p] of Object.entries(projects)) {
            const mods = Object.keys(p.歷程).sort();
            p.最新歷程 = mods[mods.length - 1];
            const a = a81Map && a81Map.get(pk);
            const old = compareLog && compareLog.projects && compareLog.projects[pk];
            p.a81LastMod = a ? a.lastMod : (old && old.a81LastMod) || p.最新歷程;
            p.結案 = a ? a.closed : (old && old.結案) || '';
            p.專案起日 = a ? a.start : (old && old.專案起日) || '';
            p.專案訖日 = a ? a.end : (old && old.專案訖日) || '';
            p.最後核對 = (state.verified && state.verified[pk]) || (old && old.最後核對) || '';
        }
        const startDate = ymd(new Date(state.runLog.startedISO));
        const log = {
            說明: '專案利率自動抓取的比對紀錄（加速用）。下次執行時與 A8.1 比對，決定要去 A8.2 檢查哪些專案。',
            version: 1,
            updatedAt: new Date().toLocaleString('zh-TW', { hour12: false }),
            lastRun: { startedAt: state.runLog.startedISO, status: completed ? '完成' : '中斷', mode: runMode, window: { from: windowFrom, to: windowTo } },
            lastCompletedRun: completed
                ? { startedAt: state.runLog.startedISO, startDate, window: { from: windowFrom, to: windowTo } }
                : (compareLog && compareLog.lastCompletedRun) || null,
            projectCount: Object.keys(projects).length,
            projects
        };
        compareLog = log;
        await idbPut('compare_log', log);
        if (pdfMode === 'folder') {
            try { await writeTextToFolder(SNAPSHOT_DIR, COMPARE_LOG_FILE, JSON.stringify(log, null, 1), 'application/json;charset=utf-8'); return true; }
            catch (e) { console.warn('比對紀錄寫入資料夾失敗:', e); }
        }
        return false;
    }

    async function writeRunLog(statusText, fullCount) {
        const L = state.runLog;
        const now = new Date();
        const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;

        // 依完整資料庫判斷新抓的是「新增」(該專案最早一筆) 或「調整」
        const firstModByProj = new Map();
        (await masterGetAll(true)).forEach(k => {
            const m = String(k).match(/^([^_]+_\d+)_(\d+)$/);
            if (m && (!firstModByProj.has(m[1]) || m[2] < firstModByProj.get(m[1]))) firstModByProj.set(m[1], m[2]);
        });
        const isFirst = r => { const m = String(r.key).match(/^([^_]+_\d+)_(\d+)$/); return m && firstModByProj.get(m[1]) === m[2]; };
        const newProj = L.newRows.filter(isFirst), adj = L.newRows.filter(r => !isFirst(r));
        const fmtRow = r => `${r.bankName}｜${r.projectName}｜專案序號 ${r.seqNo}｜最後修改 ${r.lastModTime}｜最高利率 ${r.highestRate || '無'}%｜說明書：${(r.pdfStatus || '—').replace(/^✅ /, '')}`;
        const section = (title, arr, fmt) => [`■ ${title}（${arr.length} 筆）`, ...(arr.length ? arr.map(x => '  ' + fmt(x)) : ['  （無）']), ''];

        const lines = [
            `專案利率自動抓取 v${SCRAPER_VERSION}　執行紀錄`,
            '============================================================',
            `開始時間：${L.startedAt}`,
            `結束時間：${now.toLocaleString('zh-TW', { hour12: false })}${L.sessions > 1 ? `（中途續傳 ${L.sessions - 1} 次）` : ''}`,
            `執行結果：${statusText}`,
            `抓取模式：${runMode === 'fast' ? (fastMode ? '快速（A8.1 比對）' : `快速 → 改為逐一檢查（${a81Summary.fellBack}）`) : runMode === 'inc' ? '逐一檢查每個專案' : runMode === 'target' ? `指定核對 ${targetProjSet.size} 個專案（${targetBankSet.size} 家銀行）` : '全部重新抓取'}${skipEndedProjects ? `（略過訖日已過 ${ENDED_GRACE_DAYS} 天以上的專案，共 ${state.projSkippedEnded} 個）` : ''}`,
            ...(fastMode ? [
                `比對區間：${windowFrom} ～ ${windowTo}（A8.1 最後修改時間，含起訖當天）${windowEdited ? '［手動修改］' : `［${windowInfo.basis}］`}`,
                `A8.1 比對：讀取 ${a81Summary.pages} 頁、01A/03/04 共 ${a81Summary.projects} 個專案（其他類別 ${a81Summary.outOfScope || 0} 個不在範圍）；去 A8.2 檢查 ${changedProjSet.size} 個專案／${changedBankSet.size} 家銀行（新專案 ${a81Summary.newProj}、最後修改時間有變 ${a81Summary.changed}、區間內 ${a81Summary.inWindow}、${fullVerify ? '全部核對' : '輪流核對'} ${a81Summary.verify || 0}${a81Summary.verifyOldest ? `［最久上次核對：${a81Summary.verifyOldest}］` : ''}）；整個專案已刪除 ${a81Summary.deletedProj} 個`
            ] : []),
            `說明書存放：${pdfMode === 'folder' ? `資料夾「${pdfDirHandle.name}」` : pdfMode === 'download' ? '瀏覽器下載資料夾' : '本次未下載'}`,
            `比對基準：${baseInfoText}${compareLogNote ? `｜${compareLogNote}` : ''}`,
            `各階段耗時${L.sessions > 1 ? '（僅最後一段續傳）' : ''}：${(() => {
                const dur = (a, b) => (a && b ? (() => { const sec = Math.round((b - a) / 1000); return `${Math.floor(sec / 60)} 分 ${sec % 60} 秒`; })() : '—');
                const loopStart = phaseTime.a81End || phaseTime.a81Start || phaseTime.start;
                return `準備 ${dur(phaseTime.start, phaseTime.a81Start || loopStart)}｜讀 A8.1 ${dur(phaseTime.a81Start, phaseTime.a81End)}｜A8.2 檢查與下載 ${dur(loopStart, phaseTime.loopEnd)}｜輸出檔案 ${dur(phaseTime.loopEnd, Date.now())}｜合計 ${dur(phaseTime.start, Date.now())}`;
            })()}`,
            '',
            '【統計】',
            `  實際查詢專案：${state.projQueried} 個`,
            `  新抓歷程：${L.newRows.length} 筆（新增專案 ${newProj.length}、調整 ${adj.length}）`,
            `  已抓過而略過：${state.rowsSkipped} 筆`,
            `  系統已刪除而移除：${L.deletedRows.length} 筆（刪除說明書 ${state.deletedFiles} 份）${state.renumbered ? `；因刪除或新增而更新歷程編號 ${state.renumbered} 筆` : ''}`,
            `  說明書：新存 ${state.pdfDownloaded}、已有略過 ${state.pdfSkipped}、未上傳 ${state.pdfNoDoc}、失敗 ${state.pdfFailed}${state.pdfStatusFixed ? `；依資料夾實際檔案校正狀態 ${state.pdfStatusFixed} 筆` : ''}`,
            fullCount != null ? `  完整版總筆數：${fullCount.toLocaleString()} 筆` : '  完整版：本次未完成，尚未輸出',
            '',
            ...section('新增專案', newProj, fmtRow),
            ...section('調整', adj, fmtRow),
            ...section('系統已刪除（已自完整版移除）', L.deletedRows, r => `${r.bankName}｜${r.projectName}｜專案序號 ${r.seqNo}｜最後修改 ${r.lastModTime}`),
            ...section('說明書下載失敗（下次執行會再試）', L.pdfFailed, r => `${r.bankName}｜${r.projectName}｜最後修改 ${r.lastModTime}｜${r.status}`)
        ];
        const text = '\uFEFF' + lines.join('\r\n');
        const fileName = `執行紀錄_${stamp}.txt`;
        if (pdfMode === 'folder') {
            try { await writeTextToFolder(LOG_DIR, fileName, text, 'text/plain;charset=utf-8'); return `已存到資料夾「${LOG_DIR}/${fileName}」`; }
            catch (e) { console.warn('執行紀錄寫入資料夾失敗，改用下載:', e); }
        }
        saveBlobAsDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), fileName);
        return `已下載「${fileName}」`;
    }

    function downloadCsv(rows, suffix = '') {
        const headers = CSV_HEADERS;
        const keys = CSV_KEYS;
        const blob = new Blob([buildCsvText(rows)], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const timestamp = localStamp();
        a.href = url;
        a.download = `全機構專案利率明細彙整${suffix}_${timestamp}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    // ==================== 7.5 系統已刪除之專案／歷程處理 ====================
    // 被刪除的歷程視為「不曾存在」：從完整資料庫移除，並刪除對應的產品說明書檔案
    async function masterGetMany(keys) {
        try {
            const db = await openDB();
            return await new Promise((resolve, reject) => {
                const store = db.transaction(MASTER_STORE, 'readonly').objectStore(MASTER_STORE);
                const out = []; let left = keys.length;
                if (!left) resolve(out);
                keys.forEach(k => {
                    const req = store.get(k);
                    req.onsuccess = () => { if (req.result) out.push(req.result); if (--left === 0) resolve(out); };
                    req.onerror = () => { if (--left === 0) resolve(out); };
                });
            });
        } catch (e) { return []; }
    }

    async function removeDeletedRecords(keys) {
        if (!keys.length) return;
        (await masterGetMany(keys)).forEach(rec => {
            const r = rec.row || {};
            state.runLog.deletedRows.push({ bankType: r.bankType, bankName: `${r.bankCode} ${r.bankName}`, projectName: r.projectName || r.optText, seqNo: r.seqNo, lastModTime: r.lastModTime });
        });
        for (const key of keys) {
            const files = pdfFileMap.get(key) || [];
            if (pdfMode === 'folder') {
                for (const f of files) {
                    try { await f.dir.removeEntry(f.name); state.deletedFiles++; }
                    catch (e) { console.warn('刪除說明書失敗:', f.name, e); }
                }
            }
            pdfFileMap.delete(key);
            pdfKeySet.delete(key);
            knownRowSet.delete(key);
            noPdfSet.delete(key);
        }
        await masterDeleteMany(keys);
        state.deletedCount += keys.length;
        await saveKnownIndex();
        await persistState();
        refreshSubStatus();
    }

    // ==================== 3.9 快速模式：讀 A8.1 專案清單，找出有變動的專案 ====================
    const changedProjSet = new Set();   // `${銀行代碼}_${專案序號}`：需要到 A8.2 點開的專案
    const changedBankSet = new Set();   // 有變動專案的銀行代碼
    const a81Summary = { pages: 0, projects: 0, newProj: 0, changed: 0, inWindow: 0, deletedProj: 0, fellBack: '' };
    let a81Map = null;                  // A8.1 讀到的所有專案
    const a81BankCount = new Map();     // 各銀行在 A8.1 的專案數（用來確認 A8.2 選單有包含結案專案）

    async function getAndParse(url) {
        const res = await fetch(url, { credentials: 'same-origin' });
        if (res.redirected && /login|default|timeout|error/i.test(res.url)) throw new Error('SESSION_EXPIRED');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d = parser.parseFromString(await res.text(), 'text/html');
        if (!d.getElementById('ctl00_ContentPlaceHolder1_drpListBKTYPE') || !d.querySelector('#__VIEWSTATE')) throw new Error('SESSION_EXPIRED');
        return d;
    }

    function parseA81Rows(doc) {
        const rows = [];
        const grid = doc.getElementById('ctl00_ContentPlaceHolder1_gvPIRM');
        if (!grid) return rows;
        grid.querySelectorAll('tr').forEach(tr => {
            if (!tr.querySelector('a[href*="Select$"]')) return;
            const td = Array.from(tr.querySelectorAll(':scope > td')).map(x => x.textContent.replace(/\u00a0/g, ' ').trim());
            if (td.length < 8) return;
            rows.push({ seq: onlyDigits(td[1]), bank: td[2], name: td[3], closed: td[4], start: td[5], end: td[6], lastMod: onlyDigits(td[7]) });
        });
        return rows;
    }

    async function scanA81() {
        const a81Url = new URL('BIRA81.aspx', postUrl).href;
        projStatusEl.textContent = '快速模式：開啟 A8.1 專案利率查詢…';
        const first = await getAndParse(a81Url);
        let doc = await postAndParseWithCheck(a81Url, buildPostData(first, {
            '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$btnQuery',
            '__EVENTARGUMENT': '',
            'ctl00$ContentPlaceHolder1$cbClosed': 'on'          // 包含已結案
        }));
        const map = new Map();
        let page = 1, lastFirstSeq = null;
        while (true) {
            if (isStopped) throw new Error('STOPPED');
            const rows = parseA81Rows(doc);
            if (!rows.length || rows[0].seq === lastFirstSeq) break;   // 防止翻頁失敗時無限迴圈
            lastFirstSeq = rows[0].seq;
            rows.forEach(r => map.set(`${r.bank}_${r.seq}`, r));
            a81Summary.pages = page;
            projStatusEl.textContent = `快速模式：讀取 A8.1 專案清單第 ${page} 頁（已讀 ${map.size.toLocaleString()} 個專案）…`;
            if (!hasPageLink(doc, page + 1) || page > 3000) break;
            doc = await postAndParseWithCheck(a81Url, buildPostData(doc, {
                '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$gvPIRM',
                '__EVENTARGUMENT': `Page$${page + 1}`,
                'ctl00$ContentPlaceHolder1$cbClosed': 'on'
            }));
            page++;
            await new Promise(r => setTimeout(r, 60));
        }
        return map;
    }

    if (fastMode) {
        try {
            phaseTime.a81Start = Date.now();
            // 先取得 01A、03、04 三類的銀行代碼（A8.1 會列出所有類別，停用類別不在抓取範圍）
            const targetBankCodes = new Set();
            for (const t of bkTypeOptions) {
                const d = await postAndParseWithCheck(postUrl, buildPostData(startDocA82, {
                    '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$drpListBKTYPE',
                    '__EVENTARGUMENT': '',
                    'ctl00$ContentPlaceHolder1$drpListBKTYPE': t.rawValue
                }));
                const sel = d.getElementById('ctl00_ContentPlaceHolder1_drpListBK');
                if (sel) Array.from(sel.options).forEach(o => { const c = o.value.trim(); if (c && c !== '--請選擇--') targetBankCodes.add(c); });
            }
            const a81All = await scanA81();
            const a81 = new Map();
            for (const [pk, r] of a81All) if (!targetBankCodes.size || targetBankCodes.has(r.bank)) a81.set(pk, r);
            a81Summary.outOfScope = a81All.size - a81.size;
            phaseTime.a81End = Date.now();
            a81Map = a81;
            a81.forEach(r => a81BankCount.set(r.bank, (a81BankCount.get(r.bank) || 0) + 1));
            a81Summary.projects = a81.size;
            const masterProjCount = projLatest.size;
            // 安全檢查：讀到的專案數明顯少於資料庫 → 可能翻頁異常，改用逐一檢查
            if (masterProjCount > 0 && a81.size < masterProjCount * 0.8) {
                a81Summary.fellBack = `A8.1 只讀到 ${a81.size} 個專案，少於資料庫的 ${masterProjCount} 個，為避免誤判改用逐一檢查`;
                console.warn(a81Summary.fellBack);
                fastMode = false;
            } else {
                // 1) 決定要去 A8.2 檢查的專案：
                //    新專案／最後修改時間與上次不同／最後修改時間落在比對區間內
                const fromNum = windowFrom.replace(/-/g, '') + '000000';
                const toNum = windowTo.replace(/-/g, '') + '235959';
                const logProj = (compareLog && compareLog.projects) || {};
                for (const [pk, r] of a81) {
                    const info = projLatest.get(pk);
                    const logged = logProj[pk];
                    const mark = () => { changedProjSet.add(pk); changedBankSet.add(r.bank); };
                    if (!info) { mark(); a81Summary.newProj++; if (!masterIndex.has(r.bank)) a81Summary.newBankProj = (a81Summary.newBankProj || 0) + 1; }
                    else if (info.mod !== r.lastMod || (logged && logged.a81LastMod && logged.a81LastMod !== r.lastMod)) { mark(); a81Summary.changed++; }
                    else if (r.lastMod >= fromNum && r.lastMod <= toNum) { mark(); a81Summary.inWindow++; }
                }
                // 1b) 歷程核對：全部，或輪流挑「最久沒核對」的專案（找出被刪除的中間調整）
                {
                    const pool = Array.from(a81.entries()).filter(([pk]) => !changedProjSet.has(pk) && projLatest.has(pk));
                    const lastChecked = pk => (logProj[pk] && logProj[pk].最後核對) || '';
                    pool.sort((x, y) => lastChecked(x[0]).localeCompare(lastChecked(y[0])) || x[0].localeCompare(y[0]));
                    const pick = fullVerify ? pool : pool.slice(0, ROTATE_VERIFY_COUNT);
                    pick.forEach(([pk, r]) => { changedProjSet.add(pk); changedBankSet.add(r.bank); });
                    a81Summary.verify = pick.length;
                    a81Summary.verifyOldest = pick.length ? (lastChecked(pick[0][0]) || '從未核對') : '';
                }
                // 2) 資料庫有、A8.1 沒有 → 整個專案已從系統刪除
                const goneKeys = [];
                for (const [bank, bm] of masterIndex) {
                    for (const [seq, keys] of bm) {
                        if (!a81.has(`${bank}_${seq}`)) { keys.forEach(k => goneKeys.push(k)); bm.delete(seq); a81Summary.deletedProj++; }
                    }
                }
                if (goneKeys.length) {
                    projStatusEl.textContent = `A8.1 比對：${a81Summary.deletedProj} 個專案已從系統刪除，自資料庫移除…`;
                    await removeDeletedRecords(goneKeys);
                }
                // 資料庫缺很多專案 → 很可能資料庫不完整（例如換了瀏覽器、沒匯入完整版），先問使用者
                // （資料庫裡完全沒有的機構，例如第一次加抓的信用合作社，不算在內）
                if (a81Summary.newProj - (a81Summary.newBankProj || 0) > Math.max(50, projLatest.size * 0.1)) {
                    const go = confirm(
                        `⚠️ A8.1 有 ${a81Summary.newProj - (a81Summary.newBankProj || 0)} 個專案在瀏覽器資料庫裡找不到（資料庫目前只有 ${projLatest.size} 個專案）。\n\n` +
                        `這通常表示資料庫不完整（例如換了電腦／瀏覽器，或還沒匯入上次的完整版），繼續的話會把這些專案全部重新抓取，可能要很久。\n\n` +
                        `按【確定】照樣繼續抓取\n按【取消】先停止，回到抓取模式畫面匯入上次的完整版 TXT/CSV 後再執行`);
                    if (!go) { isStopped = true; a81Summary.fellBack = '資料庫不完整，使用者選擇先停止'; }
                }
                const msg = `⚡ A8.1 比對完成（區間 ${windowFrom}～${windowTo}）：01A/03/04 共 ${a81.size.toLocaleString()} 個專案（另有其他類別 ${a81Summary.outOfScope} 個不在範圍）；要檢查 ${changedProjSet.size} 個（新專案 ${a81Summary.newProj}${a81Summary.newBankProj ? `（其中第一次抓的機構 ${a81Summary.newBankProj}）` : ''}、有異動 ${a81Summary.changed}、區間內 ${a81Summary.inWindow}）、${changedBankSet.size} 家機構；已刪除 ${a81Summary.deletedProj} 個`;
                typeStatusEl.textContent = msg;
                console.log(msg);
            }
        } catch (e) {
            if (e.message === 'SESSION_EXPIRED') { isSessionExpired = true; isStopped = true; }
            else if (e.message !== 'STOPPED') {
                a81Summary.fellBack = `讀取 A8.1 失敗（${e.message}），改用逐一檢查`;
                console.warn(a81Summary.fellBack, e);
                fastMode = false;
            }
        }
        if (a81Summary.fellBack) typeStatusEl.textContent = `⚠️ ${a81Summary.fellBack}`;
    }
    // 其他模式也讀一次 A8.1，取得每個專案的「結案」狀態（A8.2 明細沒有這個欄位）
    if (!a81Map && !isStopped && runMode !== 'target') {
        try {
            phaseTime.a81Start = Date.now();
            a81Map = await scanA81();
            phaseTime.a81End = Date.now();
            console.log(`已讀取 A8.1 結案狀態：${a81Map.size} 個專案`);
        } catch (e) {
            if (e.message === 'SESSION_EXPIRED') { isSessionExpired = true; isStopped = true; }
            else if (e.message !== 'STOPPED') console.warn('讀取 A8.1 結案狀態失敗，本次完整版沿用先前的結案狀態：', e);
        }
    }

    // ==================== 8. 五層主迴圈 (類別 -> 銀行 -> 專案 -> 分頁 Page$N -> 歷程 Select$N) ====================
    let baseDocForTypeSwitch = startDocA82;
    loopStarted = true;

    // A8.2 的「包含已結案」勾選時會立即送出、重新產生專案選單 → 先模擬勾選一次
    if (!isStopped && startDocA82.getElementById('ctl00_ContentPlaceHolder1_cbClosed')) {
        try {
            projStatusEl.textContent = 'A8.2：勾選「包含已結案」…';
            baseDocForTypeSwitch = await postAndParseWithCheck(postUrl, buildPostData(startDocA82, {
                '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$cbClosed',
                '__EVENTARGUMENT': '',
                'ctl00$ContentPlaceHolder1$cbClosed': 'on'
            }));
            const cb = baseDocForTypeSwitch.getElementById('ctl00_ContentPlaceHolder1_cbClosed');
            console.log(`A8.2「包含已結案」${cb && cb.hasAttribute('checked') ? '已勾選 ✅' : '回傳頁面未顯示勾選，後續每次送出仍會附上勾選'}`);
        } catch (e) {
            if (e.message === 'SESSION_EXPIRED') { isSessionExpired = true; isStopped = true; }
            else console.warn('勾選「包含已結案」失敗，後續送出仍會附上勾選：', e);
        }
    }

    outerLoop:
    for (let tIdx = 0; tIdx < bkTypeOptions.length; tIdx++) {
        if (isStopped) break;
        const typeOpt = bkTypeOptions[tIdx];
        typeStatusEl.textContent = `🏛️ 類別 (${tIdx + 1}/${bkTypeOptions.length})：${typeOpt.text}`;
        bankStatusEl.textContent = `正在切換機構類別並讀取銀行清單...`;

        try {
            // 【第一層】切換機構類別 (drpListBKTYPE)
            const typeParams = buildPostData(baseDocForTypeSwitch, {
                '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$drpListBKTYPE',
                '__EVENTARGUMENT': '',
                'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue,
                'ctl00$ContentPlaceHolder1$drpListBK': getSafeDefaultOption(baseDocForTypeSwitch, 'ctl00_ContentPlaceHolder1_drpListBK'),
                'ctl00$ContentPlaceHolder1$drpListProjectname': getSafeDefaultOption(baseDocForTypeSwitch, 'ctl00_ContentPlaceHolder1_drpListProjectname')
            });

            const docType = await postAndParseWithCheck(postUrl, typeParams);
            baseDocForTypeSwitch = docType;

            const bankSelect = docType.getElementById('ctl00_ContentPlaceHolder1_drpListBK');
            const bankOptions = bankSelect
                ? Array.from(bankSelect.options)
                      .filter(opt => opt.value && opt.value.trim() !== '--請選擇--')
                      .map(opt => ({
                          rawValue: opt.value,
                          code: opt.value.trim(),
                          text: opt.textContent.replace(/[\s\u3000]+/g, '')
                      }))
                : [];

            if (!addedTypeSet.has(typeOpt.code)) {
                state.txtResults.push([
                    `************************************************************`,
                    `🏛️ 機構類別：${typeOpt.text}（共 ${bankOptions.length} 家銀行）`,
                    `************************************************************`
                ].join('\r\n'));
                if (bankOptions.length === 0) {
                    state.txtResults.push(`【狀態】該機構類別下無任何銀行選項。`);
                }
                addedTypeSet.add(typeOpt.code);
                await persistState();
            }

            if (bankOptions.length === 0) continue;

            let baseDocForBankSwitch = docType;

            // 【第二層】逐一切換銀行 (drpListBK)
            for (let bIdx = 0; bIdx < bankOptions.length; bIdx++) {
                if (isStopped) break outerLoop;
                const bankOpt = bankOptions[bIdx];
                const bankKey = `${typeOpt.code}|${bankOpt.code}`;

                if (completedBankSet.has(bankKey)) {
                    console.log(`⏩ [跳過已完成銀行] ${bankOpt.code} ${bankOpt.text}`);
                    continue;
                }
                if (fastMode && !changedBankSet.has(String(bankOpt.code).trim())) continue;   // 快速模式：這家銀行沒有任何變動
                if (runMode === 'target' && !targetBankSet.has(String(bankOpt.code).trim())) continue;   // 指定核對：沒有勾選這家銀行的專案

                const overallPct = Math.round((((tIdx + (bIdx / bankOptions.length)) / bkTypeOptions.length)) * 100);
                barEl.style.width = `${overallPct}%`;
                bankStatusEl.textContent = `🏦 銀行 (${bIdx + 1}/${bankOptions.length})：${bankOpt.code} ${bankOpt.text}`;
                projStatusEl.textContent = `正在切換銀行並讀取專案選單...`;

                try {
                    const bankParams = buildPostData(baseDocForBankSwitch, {
                        '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$drpListBK',
                        '__EVENTARGUMENT': '',
                        'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue,
                        'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue,
                        'ctl00$ContentPlaceHolder1$drpListProjectname': getSafeDefaultOption(baseDocForBankSwitch, 'ctl00_ContentPlaceHolder1_drpListProjectname')
                    });

                    let docBank = await postAndParseWithCheck(postUrl, bankParams);
                    baseDocForBankSwitch = docBank;
                    baseDocForTypeSwitch = docBank;

                    const readProjOptions = d => {
                        const sel = d.getElementById('ctl00_ContentPlaceHolder1_drpListProjectname');
                        return sel
                            ? Array.from(sel.options)
                                  .filter(opt => opt.value && opt.value.trim() !== '--請選擇--')
                                  .map(opt => ({ rawValue: opt.value, code: opt.value.trim(), text: opt.textContent.trim() }))
                            : [];
                    };
                    let projOptions = readProjOptions(docBank);

                    // 確認專案選單包含結案專案：數量少於 A8.1（或資料庫）→ 再送一次「包含已結案」
                    {
                        const code = String(bankOpt.code).trim();
                        const expect = Math.max(a81BankCount.get(code) || 0, (masterIndex.get(code) || new Map()).size);
                        if (expect > 0 && projOptions.length < expect && docBank.getElementById('ctl00_ContentPlaceHolder1_cbClosed')) {
                            const docFix = await postAndParseWithCheck(postUrl, buildPostData(docBank, {
                                '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$cbClosed',
                                '__EVENTARGUMENT': '',
                                'ctl00$ContentPlaceHolder1$cbClosed': 'on',
                                'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue,
                                'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue
                            }));
                            const fixed = readProjOptions(docFix);
                            console.log(`${bankOpt.text}：專案選單 ${projOptions.length} 個 → 重送「包含已結案」後 ${fixed.length} 個（A8.1/資料庫 ${expect} 個）`);
                            if (fixed.length > projOptions.length) {
                                docBank = docFix; projOptions = fixed;
                                baseDocForBankSwitch = docFix; baseDocForTypeSwitch = docFix;
                            }
                        }
                    }

                    if (!addedBankSet.has(bankKey)) {
                        state.txtResults.push([
                            `############################################################`,
                            `🏦 銀行別：${bankOpt.code} ${bankOpt.text}（屬於：${typeOpt.text} | 共 ${projOptions.length} 個專案）`,
                            `############################################################`
                        ].join('\r\n'));

                        if (projOptions.length === 0) {
                            state.txtResults.push(`【狀態】該銀行目前無任何專案資料。`);
                        }
                        addedBankSet.add(bankKey);
                    }

                    if (projOptions.length === 0) {
                        completedBankSet.add(bankKey);
                        await persistState();
                        continue;
                    }

                    let allProjectsInBankSucceeded = true;

                    // 比對專案下拉選單：資料庫有、系統選單已沒有 → 專案已被刪除
                    {
                        const bankMasterMap = masterIndex.get(String(bankOpt.code).trim());
                        if (bankMasterMap && projOptions.length > 0) {
                            const liveSeqs = new Set(projOptions.map(o => onlyDigits(o.code)));
                            const goneKeys = [];
                            for (const [seq, keys] of bankMasterMap) {
                                if (!liveSeqs.has(seq)) { keys.forEach(k => goneKeys.push(k)); bankMasterMap.delete(seq); }
                            }
                            const goneProj = new Set(goneKeys.map(k => k.split('_')[1])).size;
                            if (goneKeys.length && goneProj > 3 && goneProj > (bankMasterMap.size + goneProj) * 0.2) {
                                // 一次消失太多專案，較可能是選單未包含結案專案，不當作刪除
                                console.warn(`⚠️ ${bankOpt.text}：選單比資料庫少 ${goneProj} 個專案，比例過高，疑似未包含結案專案，本次不判定為刪除`);
                                goneKeys.forEach(k => { const [, seq] = k.split('_'); if (!bankMasterMap.has(seq)) bankMasterMap.set(seq, new Set()); bankMasterMap.get(seq).add(k); });
                            } else if (goneKeys.length) {
                                projStatusEl.textContent = `有專案已從系統刪除，自資料庫移除 ${goneKeys.length} 筆歷程…`;
                                await removeDeletedRecords(goneKeys);
                            }
                        }
                    }

                    // 【第三層】逐一查詢該銀行的每個專案 (btnQuery)
                    for (let pIdx = 0; pIdx < projOptions.length; pIdx++) {
                        if (isStopped) {
                            allProjectsInBankSucceeded = false;
                            break outerLoop;
                        }
                        const projOpt = projOptions[pIdx];
                        const projKey = `${typeOpt.code}|${bankOpt.code}|${projOpt.code}`;

                        if (completedProjSet.has(projKey)) {
                            console.log(`⏩ [跳過已完成專案] ${bankOpt.text} - ${projOpt.text}`);
                            continue;
                        }

                        // 快速模式：A8.1 顯示沒有變動的專案不查詢
                        if (fastMode && !changedProjSet.has(`${String(bankOpt.code).trim()}_${onlyDigits(projOpt.code)}`)) continue;
                        if (runMode === 'target' && !targetProjSet.has(`${String(bankOpt.code).trim()}_${onlyDigits(projOpt.code)}`)) continue;

                        // 選項：訖日已過很久的專案不逐一查詢
                        if (skipEndedProjects && isProjectLongEnded(String(bankOpt.code).trim(), onlyDigits(projOpt.code))) {
                            state.projSkippedEnded++;
                            continue;
                        }
                        const seenRowKeys = new Set();   // 本專案在系統清單上看到的所有歷程鍵（含所有分頁）
                        const rowPos = new Map();        // 歷程鍵 → 在系統清單上的目前位置（用來重新編號）
                        let rowPosCount = 0;
                        const projNewKeys = new Set();   // 本專案本次新抓到的歷程鍵（併入索引用）

                        const bankProgress = (bIdx + ((pIdx + 1) / projOptions.length)) / bankOptions.length;
                        const detailedPct = Math.round(((tIdx + bankProgress) / bkTypeOptions.length) * 100);
                        barEl.style.width = `${detailedPct}%`;
                        projStatusEl.textContent = `專案 (${pIdx + 1}/${projOptions.length})：${projOpt.text} [查詢第 1 頁...]`;

                        try {
                            const queryParams = buildPostData(docBank, {
                                '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$btnQuery',
                                '__EVENTARGUMENT': '',
                                'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue,
                                'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue,
                                'ctl00$ContentPlaceHolder1$drpListProjectname': projOpt.rawValue
                            });

                            let currentPageDoc = await postAndParseWithCheck(postUrl, queryParams);
                            state.projQueried++;
                            let currentPageNum = 1;
                            let projGlobalIdx = state.projRecordCounts[projKey] || 0;

                            // 【第四層】gvPIRM 分頁迴圈 (Page$1 -> Page$2 -> Page$3...)
                            while (true) {
                                if (isStopped) {
                                    allProjectsInBankSucceeded = false;
                                    break outerLoop;
                                }

                                const pageKey = `${projKey}|P${currentPageNum}`;
                                const maxVisPage = getMaxVisiblePage(currentPageDoc, currentPageNum);
                                const selectItems = parseSelectItems(currentPageDoc);
                                selectItems.forEach(it => {
                                    const k = makeRowKey(bankOpt.code, it.seqNo, projOpt.code, it.lastModTime);
                                    if (k) seenRowKeys.add(k);
                                    if (k && !rowPos.has(k)) {
                                        rowPos.set(k, { page: currentPageNum, idx: selectItems.indexOf(it) + 1, total: selectItems.length, global: ++rowPosCount, eventArg: it.eventArg });
                                    }
                                });

                                if (currentPageNum === 1 && selectItems.length === 0) {
                                    state.txtResults.push([
                                        `============================================================`,
                                        `【機構類別】${typeOpt.text}`,
                                        `【銀 行 別】${bankOpt.code} ${bankOpt.text}`,
                                        `【選單代碼】${projOpt.code}`,
                                        `【選單名稱】${projOpt.text}`,
                                        `【狀態】⚠️ 查詢後無任何可點擊之「選擇」列 (gvPIRM)`,
                                        `============================================================`
                                    ].join('\r\n'));
                                    completedPageSet.add(pageKey);
                                    break;
                                }

                                // 若該分頁尚未抓取過，才逐筆點選該頁的 Select$0 ~ Select$N
                                if (!completedPageSet.has(pageKey)) {
                                    const pageTxtBuffer = [];
                                    const pageCsvBuffer = [];
                                    const pageMasterBuffer = [];

                                    // 【第五層】逐一點擊當前分頁下的每一筆「選擇」歷程 (Select$0 ~ Select$N)
                                    for (let sIdx = 0; sIdx < selectItems.length; sIdx++) {
                                        if (isStopped) {
                                            allProjectsInBankSucceeded = false;
                                            break outerLoop;
                                        }
                                        const item = selectItems[sIdx];

                                        // 增量模式：抓過的歷程（且不缺 PDF）直接略過，不點「選擇」
                                        if (incrementalMode) {
                                            const rk = makeRowKey(bankOpt.code, item.seqNo, projOpt.code, item.lastModTime);
                                            const pdfOk = pdfMode !== 'folder' || (rk && (pdfKeySet.has(rk) || noPdfSet.has(rk)));
                                            if (rk && knownRowSet.has(rk) && pdfOk) {
                                                state.rowsSkipped++;
                                                continue;
                                            }
                                        }

                                        const pageInfoStr = maxVisPage > 1 ? `第 ${currentPageNum}/${maxVisPage}+ 頁 | ` : '';
                                        projStatusEl.textContent = `專案 (${pIdx + 1}/${projOptions.length})：${projOpt.text} [${pageInfoStr}歷程 ${sIdx + 1}/${selectItems.length}]`;

                                        // 必須以 currentPageDoc 為基底送出 Select$N，才能選中「當前分頁」的第 N 筆！
                                        const selectParams = buildPostData(currentPageDoc, {
                                            '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$gvPIRM',
                                            '__EVENTARGUMENT': item.eventArg,
                                            'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue,
                                            'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue,
                                            'ctl00$ContentPlaceHolder1$drpListProjectname': projOpt.rawValue
                                        });

                                        const docSelect = await postAndParseWithCheck(postUrl, selectParams);
                                        const currentGlobalIdx = projGlobalIdx + sIdx + 1;
                                        const extracted = extractBIRP11(
                                            docSelect,
                                            typeOpt,
                                            bankOpt,
                                            projOpt,
                                            item,
                                            currentPageNum,
                                            sIdx + 1,
                                            selectItems.length,
                                            currentGlobalIdx
                                        );

                                        // 下載該筆歷程的產品說明書 PDF（以 docSelect 為基底送出下載按鈕）
                                        if (pdfMode !== 'none') {
                                            projStatusEl.textContent = `專案 (${pIdx + 1}/${projOptions.length})：${projOpt.text} [${pageInfoStr}歷程 ${sIdx + 1}/${selectItems.length} - 下載產品說明書...]`;
                                            let pdfInfo;
                                            try {
                                                pdfInfo = await downloadProductPdf(docSelect, typeOpt, bankOpt, projOpt, item, currentPageNum, sIdx + 1);
                                            } catch (pdfErr) {
                                                if (pdfErr.message === 'SESSION_EXPIRED') throw pdfErr;
                                                console.error(`PDF 下載失敗 (${bankOpt.text} - ${projOpt.text} 第${currentPageNum}頁第${sIdx + 1}筆):`, pdfErr);
                                                pdfInfo = { result: 'fail', type: '', status: `❌ ${pdfErr.message}`, fileName: '' };
                                            }
                                            const pdfRk = makeRowKey(bankOpt.code, item.seqNo, projOpt.code, item.lastModTime);
                                            if (pdfRk && (pdfInfo.result === 'ok' || pdfInfo.result === 'skip')) pdfKeySet.add(pdfRk);
                                            // 頁面沒有下載按鈕／系統回覆查無檔案 → 記下來，下次增量時不再為了補 PDF 而重點
                                            if (pdfRk && (pdfInfo.result === 'nodoc' || (pdfInfo.result === 'fail' && /沒有下載按鈕|系統訊息/.test(pdfInfo.status))) && isOldEnoughToGiveUp(pdfRk)) noPdfSet.add(pdfRk);
                                            if (pdfInfo.result === 'fail') state.runLog.pdfFailed.push({ bankName: `${bankOpt.code} ${bankOpt.text}`, projectName: projOpt.text, lastModTime: item.lastModTime, status: pdfInfo.status });
                                            if (pdfInfo.result === 'ok') state.pdfDownloaded++;
                                            else if (pdfInfo.result === 'nodoc') state.pdfNoDoc++;
                                            else if (pdfInfo.result === 'skip') state.pdfSkipped++;
                                            else state.pdfFailed++;
                                            refreshSubStatus();

                                            extracted.text += `\r\n【產品說明書】${pdfInfo.type || '—'}｜${pdfInfo.status}${pdfInfo.fileName ? `｜檔名：${pdfInfo.fileName}` : ''}`;
                                            if (extracted.rowObj) {
                                                extracted.rowObj.pdfType = pdfInfo.type;
                                                extracted.rowObj.pdfStatus = pdfInfo.status;
                                                extracted.rowObj.pdfFileName = pdfInfo.fileName;
                                            }
                                            if (pdfInfo.result !== 'skip') await new Promise(r => setTimeout(r, pdfMode === 'folder' ? 150 : PDF_DELAY_MS));
                                        }

                                        pageTxtBuffer.push(extracted.text);
                                        if (extracted.rowObj) {
                                            pageCsvBuffer.push(extracted.rowObj);
                                            const rk = makeRowKey(bankOpt.code, item.seqNo, projOpt.code, item.lastModTime);
                                            if (rk) {
                                                if (!knownRowSet.has(rk)) projNewKeys.add(rk);
                                                knownRowSet.add(rk);
                                            }
                                            const masterKey = rk || `${bankOpt.code}_${onlyDigits(item.seqNo) || projOpt.code}_P${currentPageNum}-${sIdx + 1}`;
                                            pageMasterBuffer.push(makeMasterRecord(masterKey, extracted.text, extracted.rowObj));
                                        }

                                        await new Promise(r => setTimeout(r, 110));
                                    }

                                    // 當前分頁全部歷程抓取完畢，寫入狀態並存檔
                                    projGlobalIdx += selectItems.length;
                                    state.projRecordCounts[projKey] = projGlobalIdx;
                                    state.txtResults.push(...pageTxtBuffer);
                                    state.csvRows.push(...pageCsvBuffer);
                                    state.totalRecordsCount += pageCsvBuffer.length;
                                    completedPageSet.add(pageKey);
                                    await persistState();
                                    if (pageCsvBuffer.length > 0) {
                                        await masterPutMany(pageMasterBuffer);
                                        pageMasterBuffer.forEach(m => {
                                            if (!m.row) return;
                                            state.runLog.newRows.push({
                                                key: m.key, bankType: m.row.bankType, bankName: `${m.row.bankCode} ${m.row.bankName}`,
                                                projectName: m.row.projectName || m.row.optText, seqNo: m.row.seqNo, lastModTime: m.row.lastModTime,
                                                highestRate: m.row.highestRate, modifyDesc: m.row.modifyDesc, pdfStatus: m.row.pdfStatus || '', pdfFileName: m.row.pdfFileName || ''
                                            });
                                        });
                                        await saveKnownIndex();
                                    }

                                    refreshSubStatus();
                                } else {
                                    console.log(`⏩ [跳過已完成分頁] ${bankOpt.text} - ${projOpt.text} (第 ${currentPageNum} 頁)`);
                                }

                                // 檢查是否有下一頁 (Page$<currentPageNum + 1>)
                                const nextPageNum = currentPageNum + 1;
                                if (hasPageLink(currentPageDoc, nextPageNum)) {
                                    projStatusEl.textContent = `專案 (${pIdx + 1}/${projOptions.length})：${projOpt.text} [正在翻至第 ${nextPageNum} 頁...]`;
                                    console.log(`📄 [${bankOpt.text} - ${projOpt.text}] 偵測到分頁，正在切換至 Page$${nextPageNum}...`);

                                    const pageParams = buildPostData(currentPageDoc, {
                                        '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$gvPIRM',
                                        '__EVENTARGUMENT': `Page$${nextPageNum}`,
                                        'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue,
                                        'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue,
                                        'ctl00$ContentPlaceHolder1$drpListProjectname': projOpt.rawValue
                                    });

                                    currentPageDoc = await postAndParseWithCheck(postUrl, pageParams);
                                    currentPageNum = nextPageNum;
                                    await new Promise(r => setTimeout(r, 110));
                                } else {
                                    // 已無下一頁，結束此專案的分頁迴圈
                                    break;
                                }
                            }

                            // 已知歷程重新編號：依系統清單的目前位置更新「歷程筆數」（例如中間一筆被刪除後，第 3 筆變成第 2 筆）
                            if (rowPos.size) {
                                const posKeys = Array.from(rowPos.keys()).filter(k => !projNewKeys.has(k));
                                const upd = [];
                                for (const rec of await masterGetMany(posKeys)) {
                                    const r = rec.row, pos = rowPos.get(rec.key);
                                    if (!r || !pos) continue;
                                    const hi = `第${pos.page}頁-${pos.idx}/${pos.total} (總第${pos.global}筆)`;
                                    if (r.historyIndex !== hi) {
                                        r.historyIndex = hi;
                                        r.pageNum = String(pos.page);
                                        r.eventArg = `Page$${pos.page}:${pos.eventArg}`;
                                        rec.block = normalizeBlock(rowToBlock(r));
                                        upd.push(rec);
                                    }
                                }
                                if (upd.length) {
                                    await masterPutMany(upd);
                                    state.renumbered = (state.renumbered || 0) + upd.length;
                                }
                            }

                            // 比對歷程：資料庫有、系統清單上已沒有 → 該筆歷程已被刪除
                            if (seenRowKeys.size > 0) {
                                const bm = masterIndex.get(String(bankOpt.code).trim());
                                const oldKeys = bm && bm.get(onlyDigits(projOpt.code));
                                if (oldKeys) {
                                    const gone = Array.from(oldKeys).filter(k => !seenRowKeys.has(k));
                                    if (gone.length) {
                                        gone.forEach(k => oldKeys.delete(k));
                                        await removeDeletedRecords(gone);
                                    }
                                    projNewKeys.forEach(k => oldKeys.add(k));
                                }
                            }

                            // 記錄這個專案的歷程已在今天核對過
                            state.verified = state.verified || {};
                            state.verified[`${String(bankOpt.code).trim()}_${onlyDigits(projOpt.code)}`] = todayYmd;

                            // 該專案的所有分頁皆已完成
                            completedProjSet.add(projKey);
                            await persistState();
                            refreshSubStatus();
                        } catch (projErr) {
                            allProjectsInBankSucceeded = false;
                            if (projErr.message === 'SESSION_EXPIRED') {
                                isSessionExpired = true;
                                isStopped = true;
                                break outerLoop;
                            }
                            console.error(`專案抓取失敗 (${bankOpt.text} - ${projOpt.text}):`, projErr);
                        }
                    }

                    if (allProjectsInBankSucceeded && !isStopped) {
                        completedBankSet.add(bankKey);
                        await persistState();
                    }
                } catch (bankErr) {
                    if (bankErr.message === 'SESSION_EXPIRED') {
                        isSessionExpired = true;
                        isStopped = true;
                        break outerLoop;
                    }
                    console.error(`銀行切換失敗 (${bankOpt.code} ${bankOpt.text}):`, bankErr);
                }
            }
        } catch (typeErr) {
            if (typeErr.message === 'SESSION_EXPIRED') {
                isSessionExpired = true;
                isStopped = true;
                break outerLoop;
            }
            console.error(`機構類別切換失敗 (${typeOpt.text}):`, typeErr);
        }
    }

    phaseTime.loopEnd = Date.now();
    clearInterval(keepAliveTimer);
    await persistState();

    // ==================== 9. 結束或中斷時的處理與匯出介面 ====================
    if (isSessionExpired) {
        barEl.style.background = '#f59e0b';
        typeStatusEl.textContent = `⚠️ 偵測到系統已登出或連線逾時！`;
        bankStatusEl.textContent = `💾 進度已安全鎖定於瀏覽器中（共 ${state.totalRecordsCount} 筆）`;
        projStatusEl.textContent = `請重新登入系統並回到此畫面，再次貼上腳本即可從斷點分頁繼續！`;
        downloadTxt(state.txtResults, '_階段備份');
        await saveCompareLog(false);
        await writeRunLog('⚠️ 系統登出或連線逾時而中斷（尚未完成）', null);
    } else if (isStopped) {
        barEl.style.background = '#3b82f6';
        typeStatusEl.textContent = `⏸ 已手動暫停並儲存進度！`;
        bankStatusEl.textContent = `下次貼上腳本可從斷點分頁繼續抓取。`;
        projStatusEl.textContent = `已自動下載目前階段 TXT 檔。`;
        downloadTxt(state.txtResults, '_階段備份');
        await saveCompareLog(false);
        await writeRunLog('⏸ 手動暫停（尚未完成）', null);
    } else {
        barEl.style.width = '100%';
        typeStatusEl.textContent = `✅ 全機構類別 100% 抓取完成 (含所有分頁)！`;
        bankStatusEl.textContent = `已完成 [01A-本國銀行]、[03-外銀在台分行] 與 [04-信用合作社] 巡覽`;
        // 自動合併：以瀏覽器內完整資料庫（以前匯入＋歷次抓取＋本次新抓）輸出完整版
        projStatusEl.textContent = '正在合併完整資料庫…';
        const full = await buildFullOutputs();
        projStatusEl.textContent = `本次新抓 ${state.totalRecordsCount} 筆、略過已抓過 ${state.rowsSkipped} 筆；已自動下載合併後的完整版 TXT 與 CSV（共 ${full.count.toLocaleString()} 筆）。`;
        if (state.deletedCount) {
            projStatusEl.innerHTML += `<div style="margin-top:6px;color:#fca5a5;">🗑️ 系統已刪除的 ${state.deletedCount} 筆歷程已從完整版移除${state.deletedFiles ? `，並刪除 ${state.deletedFiles} 份對應的說明書` : ''}。</div>`;
        }
        downloadTxt(full.txt, '_完整版');
        await new Promise(r => setTimeout(r, 800));
        downloadCsv(full.rows, '_完整版');

        // 在資料夾存一份完整版快照，作為下次比對的依據（換電腦或清除瀏覽器資料時自動讀回）
        if (pdfMode === 'folder') {
            try { await writeTextToFolder(SNAPSHOT_DIR, SNAPSHOT_FILE, buildCsvText(full.rows), 'text/csv;charset=utf-8'); }
            catch (e) { console.warn('完整版快照寫入資料夾失敗:', e); }
        }
        const cmpSaved = await saveCompareLog(true);
        const logWhere = await writeRunLog('✅ 全部完成', full.count);
        projStatusEl.innerHTML += `<div style="margin-top:6px;color:#a7f3d0;">📝 執行紀錄${logWhere}${pdfMode === 'folder' ? `；完整版快照已存到「${SNAPSHOT_DIR}/${SNAPSHOT_FILE}」` : ''}${cmpSaved ? `；比對紀錄已更新（下次預設區間從 ${ymd(new Date(state.runLog.startedISO))} 起）` : ''}。</div>`;
        state.finished = true;   // 標記已完成，下次執行不再詢問續傳
        await saveCheckpoint(state);
    }

    scraperDone = true;
    if (window._birp11ExpandPanel) window._birp11ExpandPanel();
    btnGroup.innerHTML = `
        <button id="_dl_csv_btn" style="background:#10b981;color:#fff;border:none;padding:7px 12px;border-radius:4px;cursor:pointer;font-size:13px;width:100%;font-weight:bold;">📊 下載完整版 CSV（已合併）</button>
        <button id="_dl_txt_btn" style="background:#3b82f6;color:#fff;border:none;padding:7px 12px;border-radius:4px;cursor:pointer;font-size:13px;width:100%;">📥 下載完整版 TXT（已合併）</button>
        <button id="_dl_new_btn" style="background:#0891b2;color:#fff;border:none;padding:7px 12px;border-radius:4px;cursor:pointer;font-size:13px;width:100%;">🆕 只下載本次新抓的部分（TXT＋CSV）</button>
        <button id="_clear_master_btn" style="background:#7f1d1d;color:#fff;border:none;padding:7px 12px;border-radius:4px;cursor:pointer;font-size:13px;width:100%;">🧹 清空瀏覽器內完整資料庫（下次需重新匯入）</button>
        <button id="_clear_cache_btn" style="background:#dc2626;color:#fff;border:none;padding:7px 12px;border-radius:4px;cursor:pointer;font-size:13px;width:100%;">🗑️ 清除瀏覽器暫存進度 (全部抓完後再按)</button>
        <button id="_close_panel_btn" style="background:#475569;color:#fff;border:none;padding:7px 12px;border-radius:4px;cursor:pointer;font-size:13px;width:100%;">✖ 關閉視窗</button>
    `;

    document.getElementById('_dl_csv_btn').onclick = async () => downloadCsv((await buildFullOutputs()).rows, '_完整版');
    document.getElementById('_dl_txt_btn').onclick = async () => downloadTxt((await buildFullOutputs()).txt, '_完整版');
    document.getElementById('_dl_new_btn').onclick = async () => {
        downloadTxt(state.txtResults, '_本次新抓');
        await new Promise(r => setTimeout(r, 800));
        downloadCsv(state.csvRows, '_本次新抓');
    };
    document.getElementById('_clear_master_btn').onclick = async () => {
        if (confirm('確定要清空瀏覽器內的完整資料庫嗎？\n清空後「只抓新的」會失去比對基準，需重新匯入完整版 TXT 或 CSV。')) {
            await masterClear();
            await idbPut(KNOWN_KEY, []);
            alert('已清空完整資料庫。');
        }
    };
    document.getElementById('_clear_cache_btn').onclick = async () => {
        if (confirm('確定要清除目前已保存的斷點續傳進度嗎？')) {
            await clearCheckpoint();
            alert('已清除暫存進度！');
        }
    };
    document.getElementById('_close_panel_btn').onclick = () => panel.remove();
    } finally { window.__birp11Running = false; }
})();