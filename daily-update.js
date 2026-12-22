/* 手機版每日更新（專案利率）
 * 用法：在「金融機構利率資訊通報系統（央）」任一頁按書籤「更新手機版」。
 * 流程：讀 GitHub 上的網站資料 → A8.1 找出有變動的專案 → A8.2 只抓新歷程與產品說明書 → 以電腦版（v3.7）相同規則重算 → 更新 index.html。
 * v1.8：加抓 04 信用合作社（手機版總覽、新增、調整、統計不算信合社；查詢與覆核看得到）。
 * v1.7：自動下載只留完整版 TXT（CSV 改按鈕下載）；勾選地端時，自動比對區間從「地端上次完成抓取那天」起，補齊中間的異動。
 * v1.6：跑完自動下載「全機構專案利率明細彙整_完整版」TXT 與 CSV（需勾選同時更新地端），並可下載本次新抓的部分。
 * v1.5：開始前可修改「比對區間」，重新檢查某段期間有異動的專案（與抓取腳本快速模式相同）。
 * v1.4：可勾選「同時更新地端」→ 一併更新「專案利率抓取腳本」的資料夾（產品說明書、_資料庫/完整版_最新.csv、比對紀錄）與瀏覽器資料庫。
 * 由「每日更新設定工具」填入加密設定後上傳到 GitHub，請勿手動修改 CONFIG_BOX。
 */
(async function () {
    'use strict';
    const VERSION = '1.8';
    const FIXED_KEY = 'cbc-rate-daily-update';   // 權杖不能以明碼放上 GitHub（會被 GitHub 自動作廢），所以用固定金鑰包一層
    const CONFIG_BOX = /*CONFIG_START*/{"salt":"6JDlC7B59j3f+Seyc5W7DQ==","iv":"27x/BR9J4p49KRAS","ct":"ez+bV+uDvwzeMb9ILhD1ntdXZMMpDCD2W9eklA9Y9PcVXJQr0Xfu4ksZVKbgVLdAyICpLZ8N5ccle36CBc/qT9TdP5WIXmFcVz74/FQXruLLa7UdwnsBpn9SjFlNHJt2ltU1do01c584R7EowwPWsS+8VfEs6XVI/fcfDMi3NFs8VUloGe8/7tqu6EWq67tC7X7/hHL7ad8dtqsba7jL9DEa1mo2PBM4W8dBqGVk78hmsv+x2lmA0sQZ2pZXDPap28/86spq8Liar5F3vHABLnfEGukN7iovTA=="}/*CONFIG_END*/;
    if (window.__cbcDailyRunning) { const p = document.getElementById('_cbc_daily_panel'); if (p) p.scrollIntoView(); return; }
    window.__cbcDailyRunning = true;
    try {

    // ==================== 電腦版 v3.7 資料計算規則（原樣移植） ====================
      var BANK_MAP = {
        "0040000": "臺銀", "0050000": "土銀", "0060000": "合庫", "0070000": "一銀",
        "0080000": "華銀", "0090000": "彰銀", "0110000": "上海商銀", "0120000": "台北富邦",
        "0130000": "國泰世華", "0160000": "高雄銀", "0170000": "兆豐", "0180000": "農金",
        "0210000": "花旗(台灣)", "0400000": "中華開發", "0480000": "王道銀", "0500000": "中小企銀",
        "0520000": "渣打銀", "0530000": "台中銀", "0540000": "京城銀", "0810000": "匯豐(台灣)",
        "1010000": "瑞興銀", "1020000": "華泰銀", "1030000": "新光銀", "1080000": "陽信銀",
        "1180000": "板信銀", "1470000": "三信銀", "7010000": "中華郵政", "8030000": "聯邦銀",
        "8050000": "遠東銀", "8060000": "元大銀", "8070000": "永豐銀", "8080000": "玉山銀",
        "8090000": "凱基銀", "8100000": "星展(台灣)", "8120000": "台新銀", "8160000": "安泰銀",
        "8220000": "中國信託", "8230000": "將來銀", "8240000": "連線銀", "8260000": "樂天銀"
      };
      var PURE_DIGITAL_BANKS = ['8230000', '8240000', '8260000', '將來銀', '連線銀', '樂天銀'];
      function escapeHtml(str) {
        return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      }

      function ensureBulletNewlines(text) {
        if (!text) return '';
        let s = String(text).trim();
        s = s.replace(/([^\n；;])\s*([二三四五六七八九十]+、)/g, '$1；\n$2');
        s = s.replace(/([；;。])\s*([二三四五六七八九十]+、)/g, '$1\n$2');
        return s;
      }

      function normalizeDateToWestern(dateStr) {
        if (dateStr === null || dateStr === undefined) return "";
        let str = String(dateStr).trim();
        if (!str || str === '未取得' || str === '未標示') return "";
        if (/^\d{5}(?:\.\d+)?$/.test(str)) {
          const serial = parseFloat(str);
          if (serial > 30000 && serial < 70000) {
            const dObj = new Date(Math.floor(serial - 25569) * 86400 * 1000);
            return `${dObj.getUTCFullYear()}/${dObj.getUTCMonth() + 1}/${dObj.getUTCDate()}`;
          }
        }
        const wMatch = str.match(/(20\d{2})[\/\-\.年](\d{1,2})[\/\-\.月](\d{1,2})/);
        if (wMatch) return `${wMatch[1]}/${parseInt(wMatch[2],10)}/${parseInt(wMatch[3],10)}`;
        const rMatch = str.match(/^(1\d{2})[\/\-\.年](\d{1,2})[\/\-\.月](\d{1,2})/);
        if (rMatch) return `${parseInt(rMatch[1],10) + 1911}/${parseInt(rMatch[2],10)}/${parseInt(rMatch[3],10)}`;
        if (/^20\d{6}$/.test(str)) return `${str.slice(0,4)}/${parseInt(str.slice(4,6),10)}/${parseInt(str.slice(6,8),10)}`;
        if (/^1\d{6}$/.test(str)) return `${parseInt(str.slice(0,3),10)+1911}/${parseInt(str.slice(3,5),10)}/${parseInt(str.slice(5,7),10)}`;
        return str;
      }

      function toChineseOrdinal(num) {
        const digits = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
        if (num <= 10) return num === 10 ? '十' : digits[num];
        if (num < 20) return '十' + digits[num % 10];
        if (num < 100) {
          const tens = Math.floor(num / 10), ones = num % 10;
          return digits[tens] + '十' + digits[ones];
        }
        return String(num);
      }

      function parseTimestamp14(rawStr) {
        const clean = String(rawStr || '').replace(/\D/g, '');
        if (clean.length >= 8) {
          let y, m, d, hh = '00', mm = '00', ss = '00';
          if (clean.length === 13 || clean.length === 7) {
            y = parseInt(clean.slice(0, 3), 10) + 1911;
            m = parseInt(clean.slice(3, 5), 10);
            d = parseInt(clean.slice(5, 7), 10);
            if (clean.length === 13) { hh = clean.slice(7, 9); mm = clean.slice(9, 11); ss = clean.slice(11, 13); }
          } else {
            y = parseInt(clean.slice(0, 4), 10);
            m = parseInt(clean.slice(4, 6), 10);
            d = parseInt(clean.slice(6, 8), 10);
            if (clean.length >= 14) { hh = clean.slice(8, 10); mm = clean.slice(10, 12); ss = clean.slice(12, 14); }
          }
          if (y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
            const ymd = `${y}/${m}/${d}`, fullTime = `${y}/${m}/${d} ${hh}:${mm}:${ss}`;
            const dateNum = y * 10000 + m * 100 + d;
            const timeNum = Number(`${y}${String(m).padStart(2,'0')}${String(d).padStart(2,'0')}${hh}${mm}${ss}`);
            const ym = `${y}-${String(m).padStart(2,'0')}`;
            return { ymd, fullTime, dateNum, timeNum, ym, raw: clean };
          }
        }
        return { ymd: '無', fullTime: '無', dateNum: 0, timeNum: 0, ym: '未知', raw: String(rawStr || '') };
      }

      function parseStandardDate(rawStr) {
        const s = String(rawStr || '').trim();
        if (!s || s === '無') return { ymd: '無', canonicalYmd: '無', dateNum: 0, isNoEndDate: false };
        if (s.includes('無訖日') || s.includes('無迄日') || s === '9999/12/31') {
          return { ymd: '無訖日', canonicalYmd: '9999/12/31', dateNum: 99991231, isNoEndDate: true };
        }
        const m = s.match(/(\d{2,4})[\/\-年\.](\d{1,2})[\/\-月\.](\d{1,2})/);
        if (m) {
          let year = parseInt(m[1], 10);
          if (year < 1911) year += 1911;
          const month = parseInt(m[2], 10), day = parseInt(m[3], 10);
          if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
            const ymd = `${year}/${month}/${day}`;
            return { ymd, canonicalYmd: ymd, dateNum: year * 10000 + month * 100 + day, isNoEndDate: false };
          }
        }
        if (/^\d{8}$/.test(s)) {
          const ts = parseTimestamp14(s);
          return { ymd: ts.ymd, canonicalYmd: ts.ymd, dateNum: ts.dateNum, isNoEndDate: false };
        }
        return { ymd: s, canonicalYmd: s, dateNum: 0, isNoEndDate: false };
      }

      function toRocDotDate(ymdStr) {
        const s = String(ymdStr || '').trim();
        if (!s || s === '無') return '無';
        if (s.includes('無訖日') || s.includes('無迄日') || s === '9999/12/31') return '無迄日';
        const m = s.match(/(\d{2,4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
        if (m) {
          let y = parseInt(m[1], 10);
          if (y > 1911) y -= 1911;
          return `${y}.${parseInt(m[2], 10)}.${parseInt(m[3], 10)}`;
        }
        return s;
      }

      function cleanRateStr(rateVal) {
        const s = String(rateVal ?? '').replace(/%/g, '').trim();
        if (!s || s === '無') return '';
        const n = parseFloat(s);
        return isNaN(n) ? s : String(n);
      }

      function formatRateMin2Dec(rateVal) {
        const s = String(rateVal ?? '').replace(/%/g, '').trim();
        if (!s || s === '無') return '';
        const n = parseFloat(s);
        if (isNaN(n)) return s;
        const cleanS = String(n);
        if (!cleanS.includes('.')) return cleanS + '.00';
        const parts = cleanS.split('.');
        return parts[0] + '.' + (parts[1].length < 2 ? parts[1].padEnd(2, '0') : parts[1]);
      }

      function getSigDecimals(numStr) {
        const s = String(numStr ?? '').replace(/%/g, '').trim();
        if (!s.includes('.')) return 0;
        return s.split('.')[1].replace(/0+$/, '').length;
      }

      function formatAlignedRatePair(r1Val, r2Val) {
        const n1 = parseFloat(String(r1Val ?? '').replace(/%/g, '').trim());
        const n2 = parseFloat(String(r2Val ?? '').replace(/%/g, '').trim());
        if (isNaN(n1) || isNaN(n2)) return [cleanRateStr(r1Val), cleanRateStr(r2Val)];
        const dec = Math.max(getSigDecimals(r1Val), getSigDecimals(r2Val));
        return [n1.toFixed(dec), n2.toFixed(dec)];
      }

      function unifyRateDecimalsInText(text) {
        if (!text) return '';
        const matches = Array.from(String(text).matchAll(/(\d+(?:\.\d+)?)%/g));
        if (matches.length === 0) return text;
        const maxDec = Math.max(...matches.map(m => getSigDecimals(m[1])));
        return String(text).replace(/(\d+(?:\.\d+)?)%/g, (_, nStr) => {
          const val = parseFloat(nStr);
          return isNaN(val) ? `${nStr}%` : `${val.toFixed(maxDec)}%`;
        });
      }

      function normalizeTierOrTenorLabel(rawLbl) {
        let s = String(rawLbl || '').trim();
        s = s.replace(/（/g, '(').replace(/）/g, ')');
        s = s.replace(/^[；;，,、。：:\s]+/, '');
        s = s.replace(/^(?:\([0-9一二三四五六七八九十]+\)|[0-9一二三四五六七八九十]+[、.．])\s*/, '');
        s = s.replace(/(\d+(?:,\d+)*(?:\.\d+)?\s*[萬億千百]?元?(?:\([含不]+\))?)\s*[~～\-－]\s*(?=\d)/g, '$1至');
        return s.trim();
      }

      function convertBeforeAfterRateBlocks(rawText) {
        if (!rawText) return '';
        const s = String(rawText).trim();
        const blockRx = /(?:[一二三四五六七八九十\d]+[、.．]\s*)?(?:調整前|修正前)[^：:]*[：:]\s*([\s\S]+?)\s*(?:[；;。\n]\s*)?(?:[一二三四五六七八九十\d]+[、.．]\s*)?(?:以下說明本次調整[^：:]*|本次調整[^：:]*|調整後[^：:]*|修正後(?![-－]利率條件)[^：:]*)[：:]\s*([\s\S]+)$/;
        const m = s.match(blockRx);
        if (!m) return s;

        const extractItems = body => {
          const list = [];
          const itemRx = /([^%]+?)\s*[：:]?\s*(\d+(?:\.\d+)?)\s*%/g;
          let im;
          while ((im = itemRx.exec(body)) !== null) {
            const lbl = normalizeTierOrTenorLabel(im[1]);
            if (lbl) list.push({ key: lbl.replace(/\s+/g, ''), label: lbl, rate: im[2] });
          }
          return list;
        };

        const bItems = extractItems(m[1]);
        const aItems = extractItems(m[2]);
        if (bItems.length === 0 || aItems.length === 0) return s;

        const bMap = new Map(bItems.map(x => [x.key, x]));
        const clauses = [];
        for (const a of aItems) {
          const b = bMap.get(a.key);
          if (b) {
            const rOld = parseFloat(b.rate), rNew = parseFloat(a.rate);
            if (!isNaN(rOld) && !isNaN(rNew) && Math.abs(rNew - rOld) > 1e-6) {
              const dir = rNew > rOld ? '調升' : '調降';
              const [r1Fmt, r2Fmt] = formatAlignedRatePair(b.rate, a.rate);
              clauses.push(`${a.label}由${r1Fmt}%${dir}至${r2Fmt}%`);
            }
          }
        }
        if (clauses.length > 0) {
          const prefix = s.slice(0, m.index).replace(/[；;。\s]+$/, '').trim();
          const joined = clauses.join('；') + '。';
          return prefix ? `${prefix}；${joined}` : joined;
        }
        return s;
      }

      function formatWithCommas(numOrStr) {
        const clean = String(numOrStr ?? '').replace(/,/g, '').trim();
        if (!clean) return '';
        const parts = clean.split('.');
        const intPart = parseInt(parts[0], 10);
        if (isNaN(intPart)) return String(numOrStr ?? '');
        const formattedInt = intPart.toLocaleString('en-US');
        return parts.length > 1 ? `${formattedInt}.${parts[1]}` : formattedInt;
      }

      function chineseToNumber(cnStr) {
        const map = { '零':0,'〇':0,'一':1,'壹':1,'二':2,'貳':2,'兩':2,'三':3,'參':3,'叁':3,'四':4,'肆':4,'五':5,'伍':5,'六':6,'陸':6,'七':7,'柒':7,'八':8,'捌':8,'九':9,'玖':9 };
        const secUnit = { '十':10,'拾':10,'百':100,'佰':100,'千':1000,'仟':1000 };
        const bigUnit = { '萬':10000,'億':100000000 };
        let total = 0, section = 0, num = 0;
        for (let i = 0; i < cnStr.length; i++) {
          const ch = cnStr[i];
          if (ch in map) num = map[ch];
          else if (ch in secUnit) {
            const u = secUnit[ch];
            if (num === 0 && (ch === '十' || ch === '拾') && section === 0) num = 1;
            section += num * u; num = 0;
          } else if (ch in bigUnit) {
            section += num; total += section * bigUnit[ch]; section = 0; num = 0;
          }
        }
        return total + section + num;
      }

      function extractAmountFromProjectName(projName) {
        const s = String(projName || '');
        const cnMatch = s.match(/([一二兩三四五六七八九十百千萬億壹貳參叁肆伍陸柒捌玖拾佰仟]+)\s*元/);
        if (cnMatch && /[萬億佰仟百千]/.test(cnMatch[1])) {
          const val = chineseToNumber(cnMatch[1]);
          if (val >= 10000) {
            if (val >= 100000000 && val % 100000000 === 0) return { val, formatted: `${formatWithCommas(val / 100000000)}億元` };
            return { val, formatted: `${formatWithCommas(val / 10000)}萬元` };
          }
        }
        const numMatch = s.match(/(\d+(?:,\d+)*(?:\.\d+)?)\s*([萬億])元?/);
        if (numMatch) {
          const rawN = parseFloat(numMatch[1].replace(/,/g, '')), u = numMatch[2];
          const val = rawN * (u === '億' ? 100000000 : 10000);
          return { val, formatted: `${formatWithCommas(rawN)}${u}元` };
        }
        return null;
      }

      function normalizeObjectScopeForReport(scopeStr, descStr = '') {
        let items = String(scopeStr || '').split(/[、,，\n\s]+/).map(x => x.trim()).filter(x => x && x !== '無');
        const hasUnspecNat = items.includes('不特定自然人'), hasSpecNat = items.includes('特定自然人');
        const hasUnspecLeg = items.includes('不特定法人'), hasSpecLeg = items.includes('特定法人');
        if (hasUnspecNat && hasUnspecLeg) {
          return { display: '不特定人', tableDisplay: '不特定自然人\n不特定法人', hasUnspecNat: true, hasSpecNat: false, hasUnspecLeg: true, hasSpecLeg: false, rankScore: 100 };
        }
        const cleaned = [];
        if (hasUnspecNat) cleaned.push('不特定自然人'); else if (hasSpecNat) cleaned.push('特定自然人');
        if (hasUnspecLeg) cleaned.push('不特定法人'); else if (hasSpecLeg) cleaned.push('特定法人');
        items.forEach(x => { if (!['不特定自然人','特定自然人','不特定法人','特定法人'].includes(x)) cleaned.push(x); });
        let score = 0;
        cleaned.forEach(c => { if (c.startsWith('不特定')) score += 30; else if (c.startsWith('特定')) score += 10; else score += 5; });
        const baseDisplay = cleaned.join('、') || '無';
        return {
          display: baseDisplay + (descStr ? `(${descStr})` : ''),
          tableDisplay: (hasUnspecLeg && hasSpecLeg && descStr) ? '不特定法人\n特定法人' : (cleaned.join('\n') || '無'),
          hasUnspecNat, hasSpecNat, hasUnspecLeg, hasSpecLeg, cleanedList: cleaned, descStr: descStr || '', rankScore: score
        };
      }

      function inputDateToNum(val) {
        if (!val) return null;
        const parts = val.split('-');
        return parts.length === 3 ? (parseInt(parts[0], 10) * 10000 + parseInt(parts[1], 10) * 100 + parseInt(parts[2], 10)) : null;
      }

      function splitBankField(rawBankStr, fallbackOrgCode = '') {
        const clean = String(rawBankStr || '').replace(/[\u3000]+/g, ' ').trim();
        const match = clean.match(/^(\d{3,7})\s*(.*)$/);
        if (match) {
          const code = match[1].trim();
          let name = (match[2] || '').replace(/\s+/g, '') || BANK_MAP[code] || '';
          if (name === '安泰銀行') name = '安泰銀';
          if (name === '澳盛台北') name = '澳商澳盛';
          return { bankCode: code, bankShortName: name };
        }
        const org = String(fallbackOrgCode || '').trim();
        if (org && BANK_MAP[org]) return { bankCode: org, bankShortName: BANK_MAP[org] };
        return { bankCode: org || '未知', bankShortName: clean.replace(/\s+/g, '') || '未知' };
      }

      function splitFieldAndDesc(rawStr) {
        const s = String(rawStr || '').trim();
        const m = s.match(/^(.*?)\s*\(其他說明：([\s\S]*)\)$/);
        return m ? { main: m[1].trim(), desc: m[2].trim() } : { main: s || '無', desc: '' };
      }

      function cleanFluffAndNormalizeTerms(rawText) {
        if (!rawText || rawText === '無') return '';
        let s = String(rawText).trim();
        s = s.replace(/企日/g, '迄日').replace(/無訖日/g, '無迄日').replace(/訖日/g, '迄日');
        s = convertBeforeAfterRateBlocks(s);
        s = s.replace(/（([含不]+)）/g, '($1)');
        s = s.replace(/(\d+(?:,\d+)*(?:\.\d+)?\s*[萬億千百]元?(?:\([含不]+\))?)\s*[~～]\s*(?=\d)/g, '$1至');
        s = s.replace(/為提升專案牌告利率運用彈性[，,]?\s*以強化本行吸攬活期性存款之競爭力[，,]?\s*/g, '');
        s = s.replace(/配合銀行合併日[，,]?\s*延長專案期間[，,]?\s*避免存款流失[。.]?/g, '');
        s = s.replace(/為持續吸收活期存款[，,]?\s*/g, '');
        s = s.replace(/\(\s*反應市場資金成本上升\s*\)/g, '');
        s = s.replace(/\(\s*詳如附件\s*\)/g, '');
        s = s.replace(/「[^」]+」\s*原專案迄日為\s*(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2})\s*[，,]\s*擬調整迄日為\s*(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2})/g, '專案迄日由$1延後至$2');
        s = s.replace(/(\d+)\s*M(?=\s*[~～\-和及、利率])/gi, '$1個月期');
        s = s.replace(/調整\s*(\d+個月期)/g, '$1');
        s = s.replace(/(\d+\s*-\s*\d+\s*\([含不]+\))\s*from\s*(\d+(?:\.\d+)?)%\s*to\s*(\d+(?:\.\d+)?)%/gi, (_, r, r1, r2) => `活存日餘額${r}億元活期年利率由${r1}%${parseFloat(r2) >= parseFloat(r1) ? '調升' : '調降'}至${r2}%`);
        s = s.replace(/(\d+\s*\(含\)以上)\s*from\s*(\d+(?:\.\d+)?)%\s*to\s*(\d+(?:\.\d+)?)%/gi, (_, r, r1, r2) => `活存日餘額${r}億元活期年利率由${r1}%${parseFloat(r2) >= parseFloat(r1) ? '調升' : '調降'}至${r2}%`);
        s = s.replace(/([一二兩三四五六七八九十百千萬億壹貳參叁肆伍陸柒捌玖拾佰仟]{2,})\s*元/g, (full, cnPart) => {
          if (!/[萬億佰仟百千]/.test(cnPart)) return full;
          const val = chineseToNumber(cnPart);
          if (val >= 100000000 && val % 100000000 === 0) return `${formatWithCommas(val / 100000000)}億元`;
          if (val >= 10000 && val % 10000 === 0) return `${formatWithCommas(val / 10000)}萬元`;
          return val > 0 ? `${formatWithCommas(val)}元` : full;
        });
        s = s.replace(/\b(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\b/g, (_, y, m, d) => `${parseInt(y,10)}/${parseInt(m,10)}/${parseInt(d,10)}`);
        s = s.replace(/(\d{2,4})\s*[\/\-年\.]\s*(\d{1,2})\s*[\/\-月\.]\s*(\d{1,2})\s*日?/g, (full, yStr, mStr, dStr) => {
          let y = parseInt(yStr, 10), m = parseInt(mStr, 10), d = parseInt(dStr, 10);
          if (m < 1 || m > 12 || d < 1 || d > 31) return full;
          if (y < 1911 && y >= 100) y += 1911;
          return (y >= 1990 && y <= 2100) ? `${y}/${m}/${d}` : full;
        });
        s = s.replace(/(\d+(?:,\d+)*(?:\.\d+)?)(\s*(?:~\s*\d+(?:,\d+)*(?:\.\d+)?\s*)?(?:\([含不]+\))?\s*[萬億])(?!元)/g, (_, n1, tail) => `${formatWithCommas(n1)}${tail}元`);
        s = s.replace(/(\d{4,})(\s*[萬億]?元)/g, (_, n1, unit) => `${formatWithCommas(n1)}${unit}`);
        s = s.replace(/(利率|年息|起存額|門檻|限額|額度|目標金額)([^；。，\n]*?)(上調|提高|調高|增加)(為|至)?/g, '$1$2調升$4');
        s = s.replace(/(利率|年息|起存額|門檻|限額|額度|目標金額)([^；。，\n]*?)(下調|降低|調低|減少)(為|至)?/g, '$1$2調降$4');
        s = s.replace(/由\s*原?\s*(\d+(?:\.\d+)?)%\s*(?:調整(?:為|至|到)?|(?:調|改)(?:為|至|到))\s*(\d+(?:\.\d+)?)%/g, (_, r1, r2) => {
          const [r1Fmt, r2Fmt] = formatAlignedRatePair(r1, r2);
          return `由${r1Fmt}%${parseFloat(r2) >= parseFloat(r1) ? '調升' : '調降'}至${r2Fmt}%`;
        });
        s = s.replace(/(^|[；;。\n]\s*|[一二三四五六七八九十]+、\s*)(?:本專案|專案)?(?:適用|優惠|牌告)?(?:年)?利率(?=\s*由\s*\d+(?:\.\d+)?%\s*(?:調升|調降))/g, '$1最高優惠利率');
        s = unifyRateDecimalsInText(s);
        s = s.replace(/(專案起日|專案迄日|專案期間|起日|迄日|期間|基準日)([^；。，\n]*?)(延長|展延|順延|延後)(為|至|到)?/g, (_, p1, p2, p3, p4) => `${p1}${p2}延後${p4 === '到' ? '至' : (p4 || '')}`);
        s = s.replace(/(專案起日|專案迄日|專案期間|起日|迄日|期間|基準日)([^；。，\n]*?)(縮短|提早|提前)(為|至|到)?/g, (_, p1, p2, p3, p4) => `${p1}${p2}提前${p4 === '到' ? '至' : (p4 || '')}`);
        s = s.replace(/(^|[；;。\n]\s*)\([一二三四五六七八九十\d]+\)\s*/g, '$1');
        s = ensureBulletNewlines(s);
        return s.trim();
      }

      function parseMoneyValue(str) {
        const m = String(str || '').match(/(\d+(?:,\d+)*(?:\.\d+)?)\s*(億元?|萬元?|元)?/);
        if (!m) return null;
        let val = parseFloat(m[1].replace(/,/g, ''));
        const unit = m[2] || '';
        if (unit.startsWith('億')) val *= 100000000;
        else if (unit.startsWith('萬')) val *= 10000;
        return val;
      }

      function extractConditionDiffClauses(oldCond, newCond) {
        const s1 = String(oldCond || '').trim(), s2 = String(newCond || '').trim();
        if (!s1 || !s2 || s1 === s2 || s1 === '無' || s2 === '無') return [];
        const results = [];
        const minRx = /(起存額?|最低存款(?:金額|門檻)?|單筆(?:最低)?|每人承作限額|個人限額)[^；。，\n]*?(\d+(?:,\d+)*(?:\.\d+)?\s*[萬億]元?|[一二兩三四五六七八九十百千萬億壹貳參叁肆伍陸柒捌玖拾佰仟]+\s*元)/g;
        const findAmounts = txt => {
          const map = new Map(), normTxt = cleanFluffAndNormalizeTerms(txt);
          let m;
          while ((m = minRx.exec(normTxt)) !== null) {
            const key = m[1].includes('限額') ? '個人限額' : '專案起存額';
            const val = parseMoneyValue(m[2]);
            if (val) map.set(key, { val, text: m[2].endsWith('元') ? m[2] : m[2] + '元' });
          }
          return map;
        };
        const amts1 = findAmounts(s1), amts2 = findAmounts(s2);
        for (const [k, v2] of amts2.entries()) {
          if (amts1.has(k) && amts1.get(k).val !== v2.val) {
            const v1 = amts1.get(k);
            results.push({ type: 'minDeposit', text: `${k}由${v1.text}${v2.val > v1.val ? '調升' : '調降'}至${v2.text}` });
          }
        }
        const tenorRx = /(\d+\s*(?:~\s*\d+\s*)?(?:個月|年)期?(?:定儲|定存|活儲|活存)?(?:年?利率)?)[^；。%\n]*?(\d+(?:\.\d+)?)%/g;
        const extractTenors = txt => {
          const map = new Map(), normTxt = cleanFluffAndNormalizeTerms(txt);
          let m;
          while ((m = tenorRx.exec(normTxt)) !== null) map.set(m[1].replace(/\s+/g, ''), m[2]);
          return map;
        };
        const t1 = extractTenors(s1), t2 = extractTenors(s2);
        for (const [label, r2] of t2.entries()) {
          if (t1.has(label) && parseFloat(t1.get(label)) !== parseFloat(r2)) {
            const r1 = t1.get(label), dir = parseFloat(r2) > parseFloat(r1) ? '調升' : '調降';
            const cleanLbl = label.includes('利率') ? label : `${label}利率`;
            results.push({ type: 'rate', tenorKey: label.replace(/(定儲|定存|利率|年)/g, ''), rOld: r1, rNew: r2, text: `${cleanLbl}由${r1}%${dir}為${r2}%` });
          }
        }
        return results;
      }

      function determineRateDirectionFromTextAndFields(prev, curr, text) {
        if (prev && prev.highestRateNum >= 0 && curr.highestRateNum >= 0 && prev.highestRateNum !== curr.highestRateNum) {
          return curr.highestRateNum > prev.highestRateNum ? 'up' : 'down';
        }
        const pairRegex = /(?:由|自)\s*原?\s*(\d+(?:\.\d+)?)%\s*(調升|調降|上調|下調|提高|降低|調整|改)?[為至到]\s*(\d+(?:\.\d+)?)%/g;
        const pairs = [];
        let m;
        while ((m = pairRegex.exec(text)) !== null) {
          const oldR = parseFloat(m[1]), newR = parseFloat(m[3]);
          if (!isNaN(oldR) && !isNaN(newR) && oldR !== newR) pairs.push({ oldR, newR, maxR: Math.max(oldR, newR) });
        }
        if (pairs.length > 0) {
          const maxOld = Math.max(...pairs.map(p => p.oldR)), maxNew = Math.max(...pairs.map(p => p.newR));
          if (maxNew !== maxOld) return maxNew > maxOld ? 'up' : 'down';
          pairs.sort((a, b) => b.maxR - a.maxR);
          return pairs[0].newR > pairs[0].oldR ? 'up' : 'down';
        }
        if (/(利率|年息)[^；。]*調升/.test(text)) return 'up';
        if (/(利率|年息)[^；。]*調降/.test(text)) return 'down';
        return 'other';
      }

      function synthesizeBankAdjustmentReport(prev, curr) {
        const rawMod = String(curr.modifyDesc || '').trim();
        const isAdminCorrectionMod = /^(調整專案名稱|誤key專案名稱|央行通知修改)/.test(rawMod);
        const preConvertedMod = convertBeforeAfterRateBlocks(rawMod);
        const hasConvertedRateBlocks = (preConvertedMod !== rawMod);
        const isMegaStructuredDump = !hasConvertedRateBlocks && /(調整前|修正前)\s*[:：\-]/.test(rawMod) && /(調整後|修正後)\s*[:：\-]/.test(rawMod);

        let minDepositClause = null, startDateClause = null, endDateClause = null;
        let objectClause = null, periodClause = null, targetClause = null, highestRateClause = null;
        const condDiffs = (prev && prev.conditionDesc !== curr.conditionDesc) ? extractConditionDiffClauses(prev.conditionDesc, curr.conditionDesc) : [];

        if (prev) {
          if (prev.projectName !== curr.projectName) {
            const amtOld = extractAmountFromProjectName(prev.projectName), amtNew = extractAmountFromProjectName(curr.projectName);
            if (amtOld && amtNew && amtOld.val !== amtNew.val) {
              minDepositClause = `專案起存額由${amtOld.formatted}${amtNew.val > amtOld.val ? '調升' : '調降'}至${amtNew.formatted}`;
            }
          }
          if (!minDepositClause) {
            const condMin = condDiffs.find(c => c.type === 'minDeposit');
            if (condMin) minDepositClause = condMin.text;
          }
          if (false && prev.startDateYMD !== curr.startDateYMD) { // 專案起日變動一律不列示（多為填寫人誤填）
            startDateClause = `專案起日由${prev.startDateYMD}${curr.startDateNum >= prev.startDateNum ? '延後' : '提前'}至${curr.startDateYMD}`;
          }
          if (prev.endDateYMD !== curr.endDateYMD) {
            const oldE = prev.endDateYMD.replace(/訖/g, '迄'), newE = curr.endDateYMD.replace(/訖/g, '迄');
            endDateClause = `專案迄日由${oldE}${curr.endDateNum >= prev.endDateNum ? '延後' : '提前'}至${newE}`;
          }
          const oldObjNorm = normalizeObjectScopeForReport(prev.objectScope, prev.objectDesc);
          const newObjNorm = normalizeObjectScopeForReport(curr.objectScope, curr.objectDesc);
          if (oldObjNorm.display !== newObjNorm.display) {
            if (newObjNorm.display === '不特定人') objectClause = `適用對象擴大為不特定人`;
            else if (newObjNorm.hasUnspecLeg && newObjNorm.hasSpecLeg && newObjNorm.descStr && !oldObjNorm.descStr) {
              objectClause = `適用對象新增特定法人(${newObjNorm.descStr.replace(/聯合科技股份有限公司/g, '')})`;
            } else {
              const actionWord = newObjNorm.rankScore > oldObjNorm.rankScore ? '擴大為' : (newObjNorm.rankScore < oldObjNorm.rankScore ? '限縮為' : '改為');
              objectClause = `適用對象由${oldObjNorm.display}${actionWord}${newObjNorm.display}`;
            }
          }
          if (prev.depositPeriod !== curr.depositPeriod || prev.depositPeriodDesc !== curr.depositPeriodDesc) {
            const formatP = (p, d) => { const raw = (p === '其他' && d) ? d : p; return raw.endsWith('期') ? raw : `${raw}期`; };
            periodClause = `存期由${formatP(prev.depositPeriod, prev.depositPeriodDesc)}改為${formatP(curr.depositPeriod, curr.depositPeriodDesc)}`;
          }
          if (prev.projectTarget !== curr.projectTarget) {
            const oldHasNum = prev.projectTargetNum >= 0, newHasNum = curr.projectTargetNum >= 0;
            const oldT = oldHasNum ? `${formatWithCommas(prev.projectTarget)}億元` : '無目標金額';
            const newT = newHasNum ? `${formatWithCommas(curr.projectTarget)}億元` : '無目標金額';
            let dirWord = '調整為';
            if (oldHasNum && newHasNum && prev.projectTargetNum !== curr.projectTargetNum) {
              dirWord = curr.projectTargetNum > prev.projectTargetNum ? '調升至' : '調降至';
            }
            targetClause = `專案目標金額由${oldT}${dirWord}${newT}`;
          }
          if (prev.highestRateNum >= 0 && curr.highestRateNum >= 0 && prev.highestRateNum !== curr.highestRateNum) {
            const [rOldFmt, rNewFmt] = formatAlignedRatePair(prev.highestRate, curr.highestRate);
            highestRateClause = `最高優惠利率由${rOldFmt}%${curr.highestRateNum > prev.highestRateNum ? '調升' : '調降'}至${rNewFmt}%`;
          }
        }

        const combinedItems = [];
        if (isMegaStructuredDump) {
          if (rawMod.includes('修正後-利率條件')) {
            if (objectClause) combinedItems.push({ type: 'objectScope', text: objectClause });
            const afterRateMatch = rawMod.match(/修正後-利率條件[:：]?\s*([\s\S]*)$/);
            if (afterRateMatch) combinedItems.push({ type: 'cond', text: `利率條件：${cleanFluffAndNormalizeTerms(afterRateMatch[1].replace(/\n+/g, ''))}` });
          } else {
            if (minDepositClause) combinedItems.push({ type: 'minDeposit', text: minDepositClause });
            if (periodClause) combinedItems.push({ type: 'depositPeriod', text: periodClause });
            if (objectClause) combinedItems.push({ type: 'objectScope', text: objectClause });
            if (endDateClause) combinedItems.push({ type: 'endDate', text: endDateClause });
            if (targetClause) combinedItems.push({ type: 'projectTarget', text: targetClause });
            if (highestRateClause) combinedItems.push({ type: 'rate', text: highestRateClause });
          }
        } else {
          let cleanedMod = cleanFluffAndNormalizeTerms(rawMod);
          if (prev && endDateClause && cleanedMod) {
            cleanedMod = cleanedMod.replace(/(?:調整)?(?:原)?(?:專案)*(?:迄日|期間)\s*(?:由|自)?\s*原?\s*\d{4}\/\d{1,2}\/\d{1,2}\s*(?:延後|提前|延長|展延)?\s*至\s*\d{4}\/\d{1,2}\/\d{1,2}/g, endDateClause);
          }
          if (condDiffs.length > 0 && cleanedMod) {
            condDiffs.filter(c => c.type === 'rate').forEach(rc => {
              const rx = new RegExp(`(${rc.tenorKey}[^；。%]*?由\\s*)\\d+(?:\\.\\d+)?%(.*?${rc.rNew}%)`);
              cleanedMod = cleanedMod.replace(rx, `$1${rc.rOld}%$2`);
            });
          }
          const rawSegments = (cleanedMod && cleanedMod !== '無')
            ? cleanedMod.split(/[；;。\n]+/).map(s => s.replace(/^[一二三四五六七八九十\d]+[、.,]\s*/, '').trim()).filter(Boolean)
            : [];
          if (minDepositClause && !/(起存額|門檻)/.test(cleanedMod)) combinedItems.push({ type: 'minDeposit', text: minDepositClause });
          condDiffs.filter(c => c.type === 'rate').forEach(rc => {
            if (!cleanedMod.includes(rc.rNew + '%')) combinedItems.push({ type: 'rate', text: rc.text });
          });
          rawSegments.forEach(seg => {
            if (targetClause && (/^(增加額度|調整額度)$/.test(seg) || seg.includes('募集金額上限'))) {
              if (/最高優惠利率為\s*(\d+(?:\.\d+)?)%/.test(seg) && highestRateClause) combinedItems.push({ type: 'rate', text: highestRateClause });
              return;
            }
            if (endDateClause && (/終止本活動/.test(seg) || /^調整迄日\s*\d{4}\//.test(seg))) {
              combinedItems.push({ type: 'endDate', text: endDateClause });
              return;
            }
            combinedItems.push({ type: /(%|利率|年息|加碼)/.test(seg) ? 'rate' : 'desc', text: seg });
          });
          const currentJoined = combinedItems.map(x => x.text).join('；');
          if (startDateClause && !/(起日)/.test(currentJoined)) combinedItems.push({ type: 'startDate', text: startDateClause });
          if (endDateClause && (!/\d{4}\/\d{1,2}\/\d{1,2}/.test(currentJoined) || !/(迄日|期間)/.test(currentJoined))) combinedItems.push({ type: 'endDate', text: endDateClause });
          if (objectClause && !/(適用對象|自然人|法人|不特定人)/.test(currentJoined)) combinedItems.push({ type: 'objectScope', text: objectClause });
          if (periodClause && !/(存期|個月期|年期)/.test(currentJoined)) combinedItems.push({ type: 'depositPeriod', text: periodClause });
          if (targetClause && !/(目標金額|目標額度|總優惠額度)/.test(currentJoined)) combinedItems.push({ type: 'projectTarget', text: targetClause });
          if (!combinedItems.some(x => x.type === 'rate' || /(%|利率|年息)/.test(x.text)) && highestRateClause) combinedItems.push({ type: 'rate', text: highestRateClause });
        }

        const isNonSubstantive = isAdminCorrectionMod || (
          combinedItems.length === 0 && !minDepositClause && !startDateClause && !endDateClause && !objectClause && !periodClause && !targetClause && !highestRateClause && condDiffs.length === 0
        );
        const allAreRate = combinedItems.length > 0 && combinedItems.every(item => item.type === 'rate');
        let formattedContent = '';
        if (combinedItems.length === 0) {
          formattedContent = rawMod && rawMod !== '無' ? (cleanFluffAndNormalizeTerms(rawMod).replace(/[；;。]+$/, '') + '。') : '調整專案內容。';
        } else if (combinedItems.length === 1 || allAreRate) {
          formattedContent = combinedItems.map(x => x.text.replace(/[；;。]+$/, '')).join('；') + '。';
        } else {
          formattedContent = combinedItems.map((x, idx) => `${toChineseOrdinal(idx + 1)}、${x.text.replace(/[；;。]+$/, '')}`).join('；\n') + '。';
        }
        formattedContent = ensureBulletNewlines(formattedContent);
        return { category: determineRateDirectionFromTextAndFields(prev, curr, formattedContent), formattedContent, isNonSubstantive };
      }

      function parseTenorOrTierSubject(rawSubj) {
        let s = String(rawSubj || '').replace(/^[，,、：:；;\s]+|[，,、：:；;\s]+$/g, '').trim();
        const cnNumMap = { '一': 1, '二': 2, '兩': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10, '十一': 11, '十二': 12 };
        const kindMatch = s.match(/(定儲|定存|活儲|活存)/), kindMid = kindMatch ? kindMatch[1] : '';
        const rangeTenor = s.match(/^(?:調整\s*)?([一二兩三四五六七八九十]+|\d+)\s*(?:個?月|M)?\s*期?\s*([~～\-至到和及、])\s*([一二兩三四五六七八九十]+|\d+)\s*(個?月|年|M)\s*期?/i);
        if (rangeTenor) {
          const n1 = cnNumMap[rangeTenor[1]] || parseInt(rangeTenor[1], 10), n2 = cnNumMap[rangeTenor[3]] || parseInt(rangeTenor[3], 10);
          const sep = rangeTenor[2] === '和' ? '和' : (rangeTenor[2] === '-' ? '-' : '~');
          return { key: `tenor_range_${n1}_${n2}`, order: n1 + 0.5, label: `${n1}個月期${sep}${n2}個月期${kindMid}利率` };
        }
        const yearMatch = s.match(/^(?:調整\s*|原\s*)?([一二兩三四五]|\d+)\s*年\s*期?/);
        if (yearMatch && !s.includes('基準日') && !s.includes('期間')) {
          const yNum = cnNumMap[yearMatch[1]] || parseInt(yearMatch[1], 10);
          return { key: `tenor_${yNum * 12}M`, order: yNum * 12, label: `${yNum}年期${kindMid}利率` };
        }
        const monthMatch = s.match(/^(?:調整\s*|原\s*)?(十一|十二|十|[一二兩三四五六七八九]|\d+)\s*(?:個?月|M)\s*期?/i);
        if (monthMatch) {
          const mNum = cnNumMap[monthMatch[1]] || parseInt(monthMatch[1], 10);
          return { key: `tenor_${mNum}M`, order: mNum, label: `${mNum}個月期${kindMid}利率` };
        }
        if (s) {
          const cleanS = cleanFluffAndNormalizeTerms(s);
          return { key: `custom_${cleanS.replace(/\s+/g, '')}`, order: 100, label: /(利率|年息)/.test(cleanS) ? cleanS : `${cleanS}利率` };
        }
        return { key: 'general_rate', order: 99, label: '利率' };
      }

      function extractRateTransitionsFromDesc(rawDesc) {
        if (!rawDesc || rawDesc === '無') return [];
        let text = String(rawDesc).trim();
        text = text.replace(/(%\s*)[，,]\s*(?=(?:調整\s*)?(?:\d+|[一二兩三四五六七八九十]+)\s*(?:個?月|年|M))/gi, '$1；');
        text = text.replace(/\s+(?=(?:\(\d+\)|\([一二三四五六七八九十]+\)|[1-9]\s*\.\s*(?:1[0-2]|[1-9]|[一二兩三四五六七八九十]+)\s*(?:個?月|年|M)))/g, '；');
        const rawSegments = text.split(/[；;。\n]+/).map(x => x.trim()).filter(Boolean);
        const transitions = [];
        for (let seg of rawSegments) {
          seg = seg.replace(/^\s*(?:\([0-9一二三四五六七八九十]+\)|[一二三四五六七八九十]+[、.]|[0-9]+[、.]\s*(?=(?:1[0-2]|[1-9]|[一二兩三四五六七八九十]+)\s*(?:個?月|年|M)|[^\d]))\s*/, '').trim();
          if (!seg) continue;
          const m = seg.match(/^(.*?)[，,：:\s]*(?:由|自|中|from)\s*原?\s*(\d+(?:\.\d+)?)%?\s*(?:調升|調降|上調|下調|提高|降低|調整|改|to)?\s*[為至到]?\s*(\d+(?:\.\d+)?)%?\s*$/i);
          if (m) {
            if (/^\d{4}$/.test(m[2]) || /[萬億元]/.test(seg.slice(seg.indexOf(m[2])))) continue;
            const subjInfo = parseTenorOrTierSubject(m[1].trim());
            transitions.push({ key: subjInfo.key, order: subjInfo.order, label: subjInfo.label, oldRateStr: m[2], newRateStr: m[3], oldRateNum: parseFloat(m[2]), newRateNum: parseFloat(m[3]) });
          }
        }
        return transitions;
      }

      function aggregateMonthlyMultiAdjustments(baselineRec, monthAdjs) {
        const finalAdjRec = monthAdjs[monthAdjs.length - 1];
        if (monthAdjs.length === 1) {
          const singleRes = synthesizeBankAdjustmentReport(baselineRec, finalAdjRec);
          const trans = extractRateTransitionsFromDesc(finalAdjRec.modifyDesc);
          if (trans.length >= 2 && !/(調整前|修正前)/.test(finalAdjRec.modifyDesc)) {
            trans.sort((a, b) => a.order - b.order);
            const clauses = trans.map(t => `${t.label}由${t.oldRateStr}%${t.newRateNum >= t.oldRateNum ? '調升' : '調降'}至${t.newRateStr}%`);
            const cat = determineRateDirectionFromTextAndFields(baselineRec, finalAdjRec, clauses.join('；'));
            return { category: cat, formattedContent: ensureBulletNewlines(cleanFluffAndNormalizeTerms(clauses.join('；') + '。')), isNonSubstantive: false, stepCount: 1 };
          }
          return { ...singleRes, formattedContent: ensureBulletNewlines(cleanFluffAndNormalizeTerms(singleRes.formattedContent)), stepCount: 1 };
        }
        const rateStateMap = new Map();
        if (baselineRec && baselineRec.conditionDesc !== finalAdjRec.conditionDesc) {
          const condDiffs = extractConditionDiffClauses(baselineRec.conditionDesc, finalAdjRec.conditionDesc);
          condDiffs.filter(c => c.type === 'rate').forEach(rc => {
            const subjInfo = parseTenorOrTierSubject(rc.tenorKey);
            rateStateMap.set(subjInfo.key, { key: subjInfo.key, order: subjInfo.order, label: subjInfo.label, startRateStr: rc.rOld, startRateNum: parseFloat(rc.rOld), endRateStr: rc.rNew, endRateNum: parseFloat(rc.rNew) });
          });
        }
        for (let i = 0; i < monthAdjs.length; i++) {
          const transitions = extractRateTransitionsFromDesc(monthAdjs[i].modifyDesc);
          for (const tr of transitions) {
            if (!rateStateMap.has(tr.key)) {
              rateStateMap.set(tr.key, { key: tr.key, order: tr.order, label: tr.label, startRateStr: tr.oldRateStr, startRateNum: tr.oldRateNum, endRateStr: tr.newRateStr, endRateNum: tr.newRateNum });
            } else {
              const entry = rateStateMap.get(tr.key);
              entry.endRateStr = tr.newRateStr; entry.endRateNum = tr.newRateNum;
              if (tr.label.includes('年期')) entry.label = tr.label;
            }
          }
        }
        if (rateStateMap.size > 0) {
          const activeRateChanges = Array.from(rateStateMap.values()).filter(item => Math.abs(item.endRateNum - item.startRateNum) > 1e-6).sort((a, b) => a.order - b.order);
          if (activeRateChanges.length > 0) {
            const rateClauses = activeRateChanges.map(item => `${item.label}由${item.startRateStr}%${item.endRateNum > item.startRateNum ? '調升' : '調降'}至${item.endRateStr}%`);
            const extraStructural = [];
            if (baselineRec) {
              if (baselineRec.endDateYMD !== finalAdjRec.endDateYMD) {
                extraStructural.push(`專案迄日由${baselineRec.endDateYMD.replace(/訖/g,'迄')}${finalAdjRec.endDateNum >= baselineRec.endDateNum ? '延後' : '提前'}至${finalAdjRec.endDateYMD.replace(/訖/g,'迄')}`);
              }
              if (baselineRec.projectTarget !== finalAdjRec.projectTarget && finalAdjRec.projectTargetNum >= 0) {
                const oldT = baselineRec.projectTargetNum >= 0 ? `${formatWithCommas(baselineRec.projectTarget)}億元` : '無目標金額';
                const newT = `${formatWithCommas(finalAdjRec.projectTarget)}億元`;
                extraStructural.push(`專案目標金額由${oldT}${finalAdjRec.projectTargetNum >= baselineRec.projectTargetNum ? '調升至' : '調降至'}${newT}`);
              }
            }
            const finalStr = extraStructural.length === 0 ? (rateClauses.join('；') + '。') : ([...extraStructural, rateClauses.join('；')].map((c, idx) => `${toChineseOrdinal(idx + 1)}、${c}`).join('；\n') + '。');
            const cleanedFinal = ensureBulletNewlines(cleanFluffAndNormalizeTerms(finalStr));
            return { category: determineRateDirectionFromTextAndFields(baselineRec, finalAdjRec, cleanedFinal), formattedContent: cleanedFinal, isNonSubstantive: false, stepCount: monthAdjs.length };
          }
        }
        const fallbackRes = synthesizeBankAdjustmentReport(baselineRec, finalAdjRec);
        return { ...fallbackRes, formattedContent: ensureBulletNewlines(cleanFluffAndNormalizeTerms(fallbackRes.formattedContent)), stepCount: monthAdjs.length };
      }

      // 依 v3.7 的 rebuildHistoryAndDiffs 為一組 allRecords 重算歷程
      var allRecords = [], projectGroups = new Map();
      function parseTxtContent(text) {
        const records = [];
        let currentBankType = '', currentBankHeader = '';
        const rawBlocks = text.split(/={40,}/);
        for (let rawBlock of rawBlocks) {
          const typeMatch = rawBlock.match(/🏛️\s*機構類別：([^\r\n（(]+)/);
          if (typeMatch) currentBankType = typeMatch[1].replace(/[\s\u3000]+/g, '').trim();
          const bankHeaderMatch = rawBlock.match(/🏦\s*銀行別：([^\r\n（(]+)/);
          if (bankHeaderMatch) currentBankHeader = bankHeaderMatch[1].trim();
          if (!rawBlock.includes('【選單代碼】') && !rawBlock.includes('【專案名稱】')) continue;

          const lines = rawBlock.split(/\r?\n/), fieldMap = {};
          let lastKey = null;
          for (let line of lines) {
            const trimmed = line.trim();
            if (!trimmed || /^[-*#]{10,}$/.test(trimmed) || trimmed.startsWith('🏛️') || trimmed.startsWith('🏦')) continue;
            const tagMatch = line.match(/^【([^】]+)】([\s\S]*)$/);
            if (tagMatch) {
              const normKey = tagMatch[1].replace(/[\s\u3000]+/g, '');
              fieldMap[normKey] = tagMatch[2].trim();
              lastKey = normKey;
            } else if (lastKey) {
              fieldMap[lastKey] += '\n' + line;
            }
          }
          if (fieldMap['狀態'] && !fieldMap['專案名稱']) continue;

          const bankType = (fieldMap['機構類別'] || currentBankType || '未分類').replace(/[\s\u3000]+/g, '');
          const listInfo = fieldMap['清單資訊'] || '';
          const seqMatch = listInfo.match(/專案序號：([^\s|]+)/);
          const orgMatch = listInfo.match(/機構代號：([^\s|]+)/);
          const modMatch = listInfo.match(/最後修改時間：([^\s|]+)/);

          const seqNoRaw = seqMatch ? seqMatch[1].trim() : (fieldMap['選單代碼'] || '');
          const orgCodeRaw = orgMatch ? orgMatch[1].trim() : '';
          const lastModRaw = modMatch ? modMatch[1].trim() : (fieldMap['選單代碼'] || '');
          const { bankCode, bankShortName } = splitBankField(fieldMap['銀行別'] || currentBankHeader, orgCodeRaw);

          const histRaw = fieldMap['歷程筆數'] || '第 1 / 1 筆 (Select$0)';
          const histMatch = histRaw.match(/第\s*(\d+)\s*\/\s*(\d+)\s*筆\s*(?:\(([^)]+)\))?/);
          const histIdx = histMatch ? parseInt(histMatch[1], 10) : 1;
          const histTotal = histMatch ? parseInt(histMatch[2], 10) : 1;
          const eventArg = (histMatch && histMatch[3]) ? histMatch[3] : 'Select$0';

          const projLine = fieldMap['專案名稱'] || '';
          let projectName = projLine, isContinue = '否';
          if (projLine.includes('| 是否續辦：')) {
            const parts = projLine.split('| 是否續辦：');
            projectName = parts[0].trim();
            isContinue = parts[1].includes('是') ? '是' : '否';
          }

          const periodObj = splitFieldAndDesc(fieldMap['存期']);
          const purposeObj = splitFieldAndDesc(fieldMap['專案目的']);
          const objectObj = splitFieldAndDesc(fieldMap['適用對象']);
          const interestWayObj = splitFieldAndDesc(fieldMap['計息方式']);

          const dateRangeRaw = fieldMap['專案起訖'] || '';
          const startMatch = dateRangeRaw.match(/起日：([^\s～~]+)/);
          const endMatch = dateRangeRaw.match(/訖日：([^\s]+)/);

          const userLine = fieldMap['填寫人'] || '', mgrLine = fieldMap['部門經理'] || '';
          const userName = (userLine.match(/姓名：([^|]*)/) || [])[1]?.trim() || '';
          const userPhone = (userLine.match(/聯絡電話：([\s\S]*)/) || [])[1]?.trim() || '';
          const managerName = (mgrLine.match(/姓名：([^|]*)/) || [])[1]?.trim() || '';
          const managerPhone = (mgrLine.match(/聯絡電話：([\s\S]*)/) || [])[1]?.trim() || '';

          const modDescLine = fieldMap['本次調整說明'] || '';
          let modifyDesc = modDescLine, validDateRaw = '';
          const effMatch = modDescLine.match(/([\s\S]*?)\s*\(調整生效日：([^)]*)\)\s*$/);
          if (effMatch) { modifyDesc = effMatch[1].trim(); validDateRaw = effMatch[2].trim(); }

          records.push(buildNormalizedRecord({
            bankType, bankCode, bankShortName, optValue: fieldMap['選單代碼'] || '', optText: fieldMap['選單名稱'] || '',
            histIdx, histTotal, eventArg, seqNo: seqNoRaw === '無' ? '' : seqNoRaw,
            orgCode: orgCodeRaw === '無' ? bankCode : orgCodeRaw, lastModTime: lastModRaw === '無' ? '' : lastModRaw,
            projectName, isContinue, depositKind: fieldMap['存款種類'] || '無',
            depositPeriod: periodObj.main, depositPeriodDesc: periodObj.desc,
            projectPurpose: purposeObj.main, projectPurposeDesc: purposeObj.desc,
            objectScope: objectObj.main, objectDesc: objectObj.desc,
            condition: fieldMap['條件限制'] || '無', conditionDesc: fieldMap['條件說明'] || '無',
            startDateRaw: startMatch ? startMatch[1].trim() : '', endDateRaw: endMatch ? endMatch[1].trim() : '',
            interestWay: interestWayObj.main, interestWayDesc: interestWayObj.desc,
            highestRate: fieldMap['最高優惠利率(%)'] || '', projectTarget: fieldMap['專案目標金額(億元)'] || '無目標金額',
            userName, userPhone, managerName, managerPhone, modifyDesc: modifyDesc || '無', validDateRaw: validDateRaw || '無',
            closeStatus: (fieldMap['結案狀態'] || '').trim(),
          }));
        }
        return records;
      }
      function buildNormalizedRecord(raw) {
        const effectiveSeq = raw.seqNo || raw.optValue;
        const createTs = parseTimestamp14(effectiveSeq);
        const effectiveMod = raw.lastModTime || effectiveSeq;
        const reportTs = parseTimestamp14(effectiveMod);
        const startObj = parseStandardDate(raw.startDateRaw);
        const endObj = parseStandardDate(raw.endDateRaw);
        const validObj = parseStandardDate(raw.validDateRaw);
        const rateClean = cleanRateStr(raw.highestRate);
        const rateNum = parseFloat(rateClean);
        const targetNum = parseFloat(String(raw.projectTarget || '').replace(/[^0-9.-]/g, ''));
        const objNorm = normalizeObjectScopeForReport(raw.objectScope, raw.objectDesc);
        const groupKey = `${raw.bankCode}_${effectiveSeq || raw.projectName}`;
        const uniqueRowId = `${groupKey}_${effectiveMod}`;
        const isPureBankRetail = (PURE_DIGITAL_BANKS.includes(raw.bankCode) || PURE_DIGITAL_BANKS.includes(raw.bankShortName)) &&
                                 !raw.objectScope.includes('法人') && !/同業|企金|企業|大額/.test(raw.projectName);
        const isDigital = raw.condition.includes('網路申辦') || /數位(存款|帳戶|通路)|iSunny|Richart/i.test(raw.projectName) || isPureBankRetail;

        return {
          ...raw, highestRate: rateClean, objectScopeNormalized: objNorm.display, objectScopeTableStr: objNorm.tableDisplay,
          uniqueRowId, groupKey, seqNo: effectiveSeq, lastModTime: effectiveMod, isDigital,
          createDateYMD: createTs.ymd, createFullTime: createTs.fullTime, createDateNum: createTs.dateNum, createTimeNum: createTs.timeNum, createYM: createTs.ym,
          reportDateYMD: reportTs.ymd, reportFullTime: reportTs.fullTime, reportDateNum: reportTs.dateNum, reportTimeNum: reportTs.timeNum, reportYM: reportTs.ym,
          startDateYMD: startObj.ymd, startDateNum: startObj.dateNum,
          endDateYMD: endObj.ymd, endDateCanonical: endObj.canonicalYmd, endDateNum: endObj.dateNum, isNoEndDate: endObj.isNoEndDate,
          validDateYMD: validObj.ymd, validDateNum: validObj.dateNum,
          highestRateNum: isNaN(rateNum) ? -1 : rateNum, projectTargetNum: isNaN(targetNum) ? -1 : targetNum,
          chronologicalIdx: raw.histIdx, chronologicalTotal: raw.histTotal, historyOrder: 0,
          isLatestInGroup: true, hasGroupAdjustments: raw.histTotal > 1,
          adjCategory: 'other', synthesizedAdjText: '', isNonSubstantive: false, diffs: [], smartTags: [], smartAnalysisText: ''
        };
      }
      function rebuildHistoryAndDiffs() {
        projectGroups.clear();
        for (const rec of allRecords) {
          if (!projectGroups.has(rec.groupKey)) projectGroups.set(rec.groupKey, []);
          projectGroups.get(rec.groupKey).push(rec);
        }
        const COMPARE_FIELDS = [
          { key: 'isContinue', label: '【是否續辦】' }, { key: 'depositKind', label: '【存款種類】' },
          { key: 'depositPeriod', label: '【存期】' }, { key: 'depositPeriodDesc', label: '【存期-其他說明】' },
          { key: 'projectPurpose', label: '【專案目的】' }, { key: 'projectPurposeDesc', label: '【專案目的-其他說明】' },
          { key: 'objectScope', label: '【適用對象】' }, { key: 'objectDesc', label: '【適用對象-其他說明】' },
          { key: 'condition', label: '【條件限制】' }, { key: 'conditionDesc', label: '【條件說明】' },
          { key: 'startDateYMD', label: '【專案起日】' }, { key: 'endDateYMD', label: '【專案訖日】' },
          { key: 'interestWay', label: '【計息方式】' }, { key: 'interestWayDesc', label: '【計息方式-其他說明】' },
          { key: 'highestRate', label: '【最高優惠利率(%)】' }, { key: 'projectTarget', label: '【專案目標金額(億元)】' }
        ];

        for (const [gKey, group] of projectGroups.entries()) {
          group.sort((a, b) => (a.reportTimeNum - b.reportTimeNum) || (a.histIdx - b.histIdx));
          const total = Math.max(group.length, ...group.map(r => r.histTotal || 1));
          group.forEach((rec, index) => {
            rec.chronologicalIdx = group.length > 1 ? (index + 1) : rec.histIdx;
            rec.chronologicalTotal = total;
            rec.historyOrder = total * 1000 + rec.chronologicalIdx;
            rec.isLatestInGroup = (index === group.length - 1);
            rec.hasGroupAdjustments = (total > 1 || group.length > 1);
            rec.diffs = []; rec.smartTags = []; rec.smartAnalysisText = '';
            const prev = index > 0 ? group[index - 1] : null;
            if (prev) {
              if (prev.projectName !== rec.projectName) {
                const a1 = extractAmountFromProjectName(prev.projectName), a2 = extractAmountFromProjectName(rec.projectName);
                if (a1 && a2 && a1.val !== a2.val) {
                  rec.diffs.push({ fieldKey: 'minDepositFromTitle', fieldLabel: '【專案起存額(由名稱辨識)】', oldVal: a1.formatted, newVal: a2.formatted, });
                }
              }
              for (const f of COMPARE_FIELDS) {
                const oldVal = String(prev[f.key] || '無').trim() || '無', newVal = String(rec[f.key] || '無').trim() || '無';
                if (oldVal !== newVal) rec.diffs.push({ fieldKey: f.key, fieldLabel: f.label, oldVal, newVal });
              }
            }
            if (rec.chronologicalIdx > 1) {
              const synth = synthesizeBankAdjustmentReport(prev, rec);
              rec.adjCategory = synth.category;
              rec.synthesizedAdjText = synth.formattedContent;
              rec.isNonSubstantive = synth.isNonSubstantive;
              const notes = [];
              if (rec.isNonSubstantive) notes.push(`ℹ️ 屬行政勘誤或僅修正名稱/聯絡人`);
              else if (rec.adjCategory === 'up') { rec.smartTags.push('利率調升'); notes.push(`📈 單次歸類：調升專案利率`); }
              else if (rec.adjCategory === 'down') { rec.smartTags.push('利率調降'); notes.push(`📉 單次歸類：調降專案利率`); }
              if (prev && (prev.endDateYMD !== rec.endDateYMD || prev.startDateYMD !== rec.startDateYMD)) rec.smartTags.push('展延訖日');
              if (prev && (prev.conditionDesc !== rec.conditionDesc || prev.condition !== rec.condition)) rec.smartTags.push('條件異動');
              if (prev && prev.projectTarget !== rec.projectTarget) rec.smartTags.push('額度異動');
              if (!rec.modifyDesc || rec.modifyDesc === '無') rec.smartTags.push('說明異常');
              rec.smartTags = Array.from(new Set(rec.smartTags));
              rec.smartAnalysisText = notes.join('；');
            }
          });
        }
      }
      function toMobileRec(r) {
        var num = function (v) { if (v == null || v === '') return null; var n = Number(String(v).replace(/,/g, '')); return isFinite(n) ? n : null; };
        var ymdN = function (s) { var m = String(s || '').match(/(\d{4})\D(\d{1,2})\D(\d{1,2})/); return m ? (+m[1]) * 10000 + (+m[2]) * 100 + (+m[3]) : 0; };
        var cat = { up: 'u', down: 'd' };
        var endN = r.isNoEndDate || /無/.test(r.endDateYMD || '') ? 99991231 : (r.endDateNum || ymdN(r.endDateYMD));
        return [
          r.groupKey, r.bankCode, r.bankShortName, /外國|大陸/.test(r.bankType || '') ? 1 : /信用合作社|信合社|^04/.test(r.bankType || '') ? 2 : 0, r.projectName || '',
          r.depositKind || '', r.depositPeriod || '', r.depositPeriodDesc || '', r.projectPurpose || '', r.projectPurposeDesc || '',
          r.objectScope || '', r.objectDesc || '', r.condition || '', r.conditionDesc || '', r.interestWay || '', r.interestWayDesc || '',
          r.startDateYMD || '', r.endDateYMD || '', endN, r.reportDateYMD || '', r.reportYM || '',
          r.highestRateNum != null ? r.highestRateNum : num(r.highestRate), r.projectTarget || '', r.isDigital ? 1 : 0, r.modifyDesc || '',
          r.chronologicalIdx || 1, cat[r.adjCategory] || 'o', r.synthesizedAdjText || '', r.smartTags || [],
          (r.diffs || []).map(function (d) { return [String(d.fieldLabel || '').replace(/[【】]/g, ''), d.oldVal == null ? '' : String(d.oldVal), d.newVal == null ? '' : String(d.newVal)]; }),
          r.isContinue || '', r.createDateYMD || '', r.reportTimeNum || 0, r.lastModTime || '', r.startDateNum || 0, r.validDateNum || 0
        ];
      }
      // 由手機版精簡紀錄還原 v2.7 歷程比對所需欄位（每日增量重算用）
      function fromMobileRec(m) {
        var ymdOf = function (n) { n = +n || 0; return n ? Math.floor(n / 10000) + '/' + (Math.floor(n / 100) % 100) + '/' + (n % 100) : '無'; };
        var rateNum = m[21] == null ? -1 : m[21];
        var tgt = parseFloat(String(m[22] || '').replace(/[^0-9.-]/g, ''));
        var endY = m[17] || '';
        return {
          groupKey: m[0], bankCode: m[1], bankShortName: m[2], bankType: m[3] === 2 ? '04-信用合作社' : m[3] ? '03-外國及大陸銀行在台分行' : '01A-本國銀行',
          projectName: m[4], depositKind: m[5], depositPeriod: m[6], depositPeriodDesc: m[7], projectPurpose: m[8], projectPurposeDesc: m[9],
          objectScope: m[10], objectDesc: m[11], condition: m[12], conditionDesc: m[13], interestWay: m[14], interestWayDesc: m[15],
          startDateYMD: m[16], startDateNum: m[34] || 0, endDateYMD: endY, isNoEndDate: endY === '無訖日',
          endDateNum: endY === '無訖日' ? 99991231 : (/無/.test(endY) ? 0 : (m[18] || 0)),
          reportDateYMD: m[19], reportYM: m[20], highestRateNum: rateNum, highestRate: rateNum < 0 ? '' : String(rateNum),
          projectTarget: m[22], projectTargetNum: isNaN(tgt) ? -1 : tgt, isDigital: !!m[23], modifyDesc: m[24],
          histIdx: m[25] || 1, histTotal: m[25] || 1, chronologicalIdx: m[25] || 1, isContinue: m[30], createDateYMD: m[31],
          reportTimeNum: m[32] || 0, lastModTime: m[33], seqNo: String(m[0]).split('_')[1] || '',
          validDateNum: m[35] || 0, validDateYMD: ymdOf(m[35]),
          adjCategory: 'other', synthesizedAdjText: '', isNonSubstantive: false, diffs: [], smartTags: [], smartAnalysisText: ''
        };
      }

    // ==================== 加密與統計（與手機版相同） ====================
    var cbcSec = (function () {
      var G = 0, RYM = 20, CI = 25, CA = 26, AT = 27, LM = 33, SDN = 34, VDN = 35;
      function todayNum(d) { d = d || new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
      function groupsOf(recs) {
        var m = new Map();
        recs.forEach(function (r) { var g = m.get(r[G]); if (!g) m.set(r[G], g = []); g.push(r); });
        m.forEach(function (g) { g.sort(function (a, b) { return a[CI] - b[CI] || (a[32] || 0) - (b[32] || 0); }); });
        return m;
      }
      // 依日期 T 切成「公開」與「機敏」
      function split(recs, T) {
        var pub = [], sec = [];
        groupsOf(recs).forEach(function (g) {
          if ((g[0][SDN] || 0) > T) { g.forEach(function (r) { sec.push(r); }); return; }
          var cut = false;
          g.forEach(function (r) { if (!cut && r[CI] > 1 && (r[VDN] || 0) > T) cut = true; (cut ? sec : pub).push(r); });
        });
        return { pub: pub, sec: sec };
      }
      // 由紀錄重算各月新增、調整件數（不使用含機敏資料的月報統計）
      function computeHist(recs, rptAdj, tm, base) {
        var h = {}, key = function (ym) { var p = ym.split('-'); return (p[0] - 1911) + '/' + (+p[1]); };
        Object.keys(base || {}).forEach(function (k) { var b = base[k]; h[k] = { e: b.e, a: b.a, ca: b.ca, cm: b.cm, ta: b.ta, tm: b.tm, n: 0, j: 0, u: 0, d: 0, o: 0 }; });
        var get = function (ym) { var k = key(ym); return h[k] || (h[k] = { n: 0, j: 0, u: 0, d: 0, o: 0 }); };
        groupsOf(recs).forEach(function (g) {
          if (g[0][RYM]) get(g[0][RYM]).n++;
          var by = {};
          g.forEach(function (r) { if (r[CI] > 1 && r[RYM] && r[RYM] !== g[0][RYM]) (by[r[RYM]] = by[r[RYM]] || []).push(r[CA]); });
          Object.keys(by).forEach(function (ym) { if (ym === tm && rptAdj) return; var x = get(ym), c = by[ym]; x.j++; if (c.indexOf('u') >= 0) x.u++; else if (c.indexOf('d') >= 0) x.d++; else x.o++; });
        });
        if (tm && rptAdj) { var x = get(tm); x.j = rptAdj.length; x.u = x.d = x.o = 0; rptAdj.forEach(function (a) { x[a.c === 'u' ? 'u' : a.c === 'd' ? 'd' : 'o']++; }); }
        return h;
      }
      // 依可見紀錄過濾月報調整清單
      function filterRptAdj(rptAdj, recs, tm) {
        var ok = {};
        recs.forEach(function (r) { if (r[CI] > 1 && r[RYM] === tm) ok[r[G]] = 1; });
        return (rptAdj || []).filter(function (a) { return ok[a.g]; });
      }
      // 以今天為準產生「不含機敏資料」的檢視資料
      function view(full, T) {
        var s = split(full.recs, T), ra = filterRptAdj(full.rptAdj, s.pub, full.targetMonth);
        var out = {}; for (var k in full) out[k] = full[k];
        out.recs = s.pub; out.rptAdj = ra; out.hist = computeHist(s.pub, ra, full.targetMonth, full.hist); out.rpt = null; out.full = false;
        return out;
      }
      // 匯出用：公開部分＋待加密部分
      function package_(full, T) {
        var s = split(full.recs, T), ra = filterRptAdj(full.rptAdj, s.pub, full.targetMonth);
        var hist = {}; Object.keys(full.hist || {}).forEach(function (k) { var b = full.hist[k]; hist[k] = { e: b.e, a: b.a, ca: b.ca, cm: b.cm, ta: b.ta, tm: b.tm }; });
        var pdf = null;
        if (full.pdf && full.pdf.files) {
          var keys = {}; s.pub.forEach(function (r) { var p = String(r[G]).split('_'); keys[(p[1] || '') + '_' + (r[LM] || '')] = 1; });
          var files = {}; Object.keys(full.pdf.files).forEach(function (k) { if (keys[k]) files[k] = full.pdf.files[k]; });
          pdf = { base: full.pdf.base || 'pdf', files: files };
        }
        var pub = { v: 3, savedAt: full.savedAt, targetMonth: full.targetMonth, cutDay: T, recs: s.pub, rptAdj: ra, hist: hist, pdf: pdf };
        var sec = { recs: s.sec, rptAdj: full.rptAdj, hist: full.hist, rpt: full.rpt };
        return { pub: pub, sec: sec };
      }
      function merge(pub, sec) {
        var out = {}; for (var k in pub) out[k] = pub[k];
        out.recs = pub.recs.concat(sec.recs || []); out.rptAdj = sec.rptAdj; out.hist = sec.hist; out.rpt = sec.rpt; out.full = true;
        return out;
      }
      // ---- AES-GCM（金鑰由密碼經 PBKDF2 產生） ----
      var C = (typeof globalThis !== 'undefined' && globalThis.crypto) || (typeof window !== 'undefined' && window.crypto);
      function b64e(buf) { var b = new Uint8Array(buf), s = '', i; for (i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s); }
      function b64d(str) { var s = atob(str), b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
      async function keyOf(pw, salt) {
        var base = await C.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
        return C.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      }
      async function encrypt(obj, pw) {
        var salt = C.getRandomValues(new Uint8Array(16)), iv = C.getRandomValues(new Uint8Array(12));
        var ct = await C.subtle.encrypt({ name: 'AES-GCM', iv: iv }, await keyOf(pw, salt), new TextEncoder().encode(JSON.stringify(obj)));
        return { salt: b64e(salt), iv: b64e(iv), ct: b64e(ct) };
      }
      async function decrypt(box, pw) {
        var pt = await C.subtle.decrypt({ name: 'AES-GCM', iv: b64d(box.iv) }, await keyOf(pw, b64d(box.salt)), b64d(box.ct));
        return JSON.parse(new TextDecoder().decode(pt));
      }
      return { todayNum: todayNum, split: split, view: view, pack: package_, merge: merge, encrypt: encrypt, decrypt: decrypt, computeHist: computeHist };
    })();

    // ==================== 系統操作輔助（取自專案利率抓取腳本） ====================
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

    function sanitizeFileName(name, maxLen = 60) {
        const cleaned = String(name || '')
            .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
            .replace(/[\s　]+/g, '')
            .replace(/_+/g, '_')
            .trim();
        return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
    }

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

    // ==================== 每日更新：主流程 ====================
    const parser = new DOMParser();
    const onlyDigits = v => String(v || '').replace(/\D/g, '');
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    let isStopped = false;
    const RECHECK_DAYS = 2;          // A8.1 最後修改時間在近 N 天內的專案一律再檢查一次（保險）
    const MAX_DELETE_PROJ = 30;      // 一次「整個專案消失」超過這個數量就不刪，避免讀取異常時誤刪
    const CONTACT_DAYS = 200;        // 覆核用聯絡人保留天數（與手機版更新工具相同）

    // ==================== v1.4 地端（與「專案利率抓取腳本」共用資料夾與瀏覽器資料庫） ====================
    const LOCAL = { on: false, dir: null, handle: null, sub: false, base: '', map: new Map(), byProj: new Map(), latest: new Map(), pdf: new Map(),
                    add: new Map(), del: new Set(), checked: new Set(), pdfNew: 0, pdfDel: 0, note: '' };
    const L_DB = 'BIRP11_AutoScraper_DB', L_ST = 'ScraperState', L_MS = 'MasterRecords';
    const L_SNAP_DIR = '_資料庫', L_SNAP = '完整版_最新.csv', L_CMP = '比對紀錄.json', L_LOGDIR = '_執行紀錄';
    const L_HEADERS = ['機構類別', '銀行代碼', '銀行名稱', '選單代碼', '選單名稱', '結案狀態', '所在頁碼', '歷程筆數', '選擇參數',
        '專案序號', '機構代號', '最後修改時間', '專案名稱(明細)', '是否續辦', '存款種類', '存期', '存期其他說明', '專案目的', '專案目的其他說明',
        '適用對象', '適用對象其他說明', '條件限制', '條件限制說明', '起日', '訖日', '計息方式', '計息方式其他說明', '最高優惠利率(%)',
        '專案目標金額(億元)', '填寫人姓名', '填寫人電話', '部門經理姓名', '部門經理電話', '本次調整說明', '調整生效日', '說明書類型', '說明書下載狀態', '說明書檔案路徑'];
    const L_KEYS = ['bankType', 'bankCode', 'bankName', 'optValue', 'optText', 'closed', 'pageNum', 'historyIndex', 'eventArg',
        'seqNo', 'orgCode', 'lastModTime', 'projectName', 'isContinue', 'depositKind', 'depositPeriod', 'depositPeriodDesc', 'projectPurpose', 'projectPurposeDesc',
        'objectScope', 'objectDesc', 'condition', 'conditionDesc', 'startDate', 'endDate', 'interestWay', 'interestWayDesc', 'highestRate',
        'projectTarget', 'userName', 'userPhone', 'managerName', 'managerPhone', 'modifyDesc', 'validDate', 'pdfType', 'pdfStatus', 'pdfFileName'];
    function lOpen() {
        return new Promise((res, rej) => {
            const q = indexedDB.open(L_DB, 2);
            q.onupgradeneeded = e => { const db = e.target.result; if (!db.objectStoreNames.contains(L_ST)) db.createObjectStore(L_ST); if (!db.objectStoreNames.contains(L_MS)) db.createObjectStore(L_MS); };
            q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
        });
    }
    async function lGet(key) { try { const db = await lOpen(); return await new Promise((res, rej) => { const q = db.transaction(L_ST, 'readonly').objectStore(L_ST).get(key); q.onsuccess = () => res(q.result == null ? null : q.result); q.onerror = () => rej(q.error); }); } catch (e) { return null; } }
    async function lPut(key, val) { try { const db = await lOpen(); await new Promise((res, rej) => { const tx = db.transaction(L_ST, 'readwrite'); tx.objectStore(L_ST).put(val, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch (e) { console.warn('地端暫存寫入失敗', e); } }
    async function lMasterAll() { try { const db = await lOpen(); return await new Promise((res, rej) => { const q = db.transaction(L_MS, 'readonly').objectStore(L_MS).getAll(); q.onsuccess = () => res(q.result || []); q.onerror = () => rej(q.error); }); } catch (e) { return []; } }
    async function lMasterReplace(recs) {
        const db = await lOpen();
        await new Promise((res, rej) => { const tx = db.transaction(L_MS, 'readwrite'); const st = tx.objectStore(L_MS); st.clear(); recs.forEach(r => st.put(r, r.key)); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    }
    function lParseCsv(text) {
        const rows = []; let row = [], cur = '', inQ = false;
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (inQ) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; } else cur += c; }
            else if (c === '"') inQ = true;
            else if (c === ',') { row.push(cur); cur = ''; }
            else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
            else cur += c;
        }
        if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
        return rows;
    }
    const lKey = (bank, seq, opt, mod) => { const a = onlyDigits(seq) || onlyDigits(opt), b = onlyDigits(mod); return a && b ? `${String(bank).trim()}_${a}_${b}` : null; };
    function lNormBlock(t) { return String(t || '').split(/\r?\n(?=[#*]{10,})/)[0].replace(/^\s*={10,}\s*\r?\n/, '').replace(/\r?\n\s*={10,}\s*$/, '').trim(); }
    function lRowToBlock(r) {
        const v = x => (x ?? '');
        const hm = (r.historyIndex || '').match(/第(\d+)頁-(\d+)\/(\d+)\s*\(總第(\d+)筆\)/);
        const sel = String(r.eventArg || '').split(':').pop() || 'Select$0';
        const wd = (a, d) => `${v(a)}${d ? ` (其他說明：${d})` : ''}`;
        const L = [`【機構類別】${v(r.bankType)}`, `【銀 行 別】${v(r.bankCode)} ${v(r.bankName)}`, `【選單代碼】${v(r.optValue)}`, `【選單名稱】${v(r.optText)}`, `【結案狀態】${r.closed || '未知'}`,
            hm ? `【歷程筆數】第 ${hm[1]} 頁 - 第 ${hm[2]} / ${hm[3]} 筆 (${sel} | 專案累計第 ${hm[4]} 筆)` : `【歷程筆數】第 1 頁 - 第 1 / 1 筆 (${sel} | 專案累計第 1 筆)`,
            `【清單資訊】專案序號：${r.seqNo || '無'} | 機構代號：${r.orgCode || '無'} | 最後修改時間：${r.lastModTime || '無'}`, `------------------------------------------------------------`,
            `【專案名稱】${v(r.projectName)} | 是否續辦：${r.isContinue === '是' ? '是 (本專案為續辦)' : '否'}`, `【存款種類】${v(r.depositKind)}`, `【存  期】${wd(r.depositPeriod, r.depositPeriodDesc)}`,
            `【專案目的】${wd(r.projectPurpose, r.projectPurposeDesc)}`, `【適用對象】${wd(r.objectScope, r.objectDesc)}`, `【條件限制】${v(r.condition)}`, `【條件說明】${r.conditionDesc || '無'}`,
            `【專案起訖】起日：${r.startDate || '無'} ～ 訖日：${r.endDate || '無'}`, `【計息方式】${wd(r.interestWay, r.interestWayDesc)}`, `【最高優惠利率(%)】${r.highestRate || '無'}`,
            `【專案目標金額(億元)】${r.projectTarget || '無'}`, `【填 寫 人】姓名：${v(r.userName)} | 聯絡電話：${v(r.userPhone)}`, `【部門經理】姓名：${v(r.managerName)} | 聯絡電話：${v(r.managerPhone)}`,
            `【本次調整說明】${r.modifyDesc || '無'} (調整生效日：${r.validDate || '無'})`];
        if (r.pdfStatus) L.push(`【產品說明書】${r.pdfType || '—'}｜${r.pdfStatus}${r.pdfFileName ? `｜檔名：${r.pdfFileName}` : ''}`);
        return L.join('\r\n');
    }
    const lRec = (key, row) => ({ key, sortKey: `${String(row.bankType || '').split('-')[0]}|${key}`, block: lNormBlock(lRowToBlock(row)), row });
    function lCsvText(rows) { const e = x => `"${String(x ?? '').replace(/"/g, '""')}"`; return '﻿' + [L_HEADERS.map(e).join(','), ...rows.map(r => L_KEYS.map(k => e(r[k])).join(','))].join('\r\n'); }
    async function lReadFile(dirName, fileName) { try { const d = await LOCAL.dir.getDirectoryHandle(dirName); return await (await d.getFileHandle(fileName)).getFile(); } catch (e) { return null; } }
    async function lWriteFile(dirName, fileName, data, mime) {
        const d = dirName ? await LOCAL.dir.getDirectoryHandle(dirName, { create: true }) : LOCAL.dir;
        const w = await (await d.getFileHandle(fileName, { create: true })).createWritable(); await w.write(data instanceof Blob ? data : new Blob([data], { type: mime || 'text/plain;charset=utf-8' })); await w.close();
    }
    // 開始前：取得資料夾（沿用抓取腳本記住的資料夾；必須在按鈕點擊中呼叫）
    async function lPickDir(forceNew) {
        if (typeof window.showDirectoryPicker !== 'function') throw new Error('這個瀏覽器不能選資料夾（請用 Edge 或 Chrome）');
        let h = forceNew ? null : LOCAL.handle;
        if (h) {
            let p = 'prompt'; try { p = await h.queryPermission({ mode: 'readwrite' }); } catch (e) {}
            if (p !== 'granted') { try { p = await h.requestPermission({ mode: 'readwrite' }); } catch (e) { p = 'denied'; } }
            if (p === 'granted') return h;
        }
        h = await window.showDirectoryPicker({ id: 'birp11_pdf', mode: 'readwrite' });
        await lPut('pdf_dir_handle', h); LOCAL.handle = h;
        return h;
    }
    // 讀地端比對基準：資料夾的完整版快照 vs 瀏覽器資料庫，取筆數較多的一份
    async function lLoadBase() {
        let folder = [], ft = '';
        const f = await lReadFile(L_SNAP_DIR, L_SNAP);
        if (f) {
            const rows = lParseCsv((await f.text()).replace(/^﻿/, ''));
            const h = (rows[0] || []).map(x => x.trim()), idx = L_HEADERS.map(n => h.indexOf(n));
            if (h.indexOf('銀行代碼') >= 0 && h.indexOf('最後修改時間') >= 0) rows.slice(1).forEach(r => {
                if (r.length < 3) return; const row = {}; L_KEYS.forEach((k, n) => { row[k] = idx[n] >= 0 ? (r[idx[n]] ?? '') : ''; });
                const key = lKey(row.bankCode, row.seqNo, row.optValue, row.lastModTime); if (key) folder.push(lRec(key, row));
            });
            ft = new Date(f.lastModified).toLocaleString('zh-TW', { hour12: false });
        }
        const idb = (await lMasterAll()).filter(r => r && r.key && r.row);
        // 地端上次完成抓取的日期（比對紀錄；沒有就用快照檔的時間）
        try {
            let cmp = null; const cf = await lReadFile(L_SNAP_DIR, L_CMP); if (cf) cmp = JSON.parse(await cf.text());
            if (!cmp) cmp = await lGet('compare_log');
            const sd = cmp && cmp.lastCompletedRun && cmp.lastCompletedRun.startDate;
            if (sd) LOCAL.lastDate = String(sd).replace(/-/g, '').slice(0, 8);
        } catch (e) {}
        if (!LOCAL.lastDate && f) { const d = new Date(f.lastModified); LOCAL.lastDate = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; }
        const useFolder = folder.length && folder.length >= idb.length;
        const base = useFolder ? folder : idb;
        LOCAL.base = useFolder ? `資料夾「${L_SNAP_DIR}/${L_SNAP}」（${folder.length.toLocaleString()} 筆，${ft}）` : `瀏覽器資料庫（${idb.length.toLocaleString()} 筆）`;
        base.forEach(r => {
            LOCAL.map.set(r.key, r);
            const m = String(r.key).match(/^([^_]+)_(\d+)_(\d+)$/); if (!m) return;
            const pk = `${m[1]}_${m[2]}`;
            if (!LOCAL.byProj.has(pk)) LOCAL.byProj.set(pk, new Set()); LOCAL.byProj.get(pk).add(r.key);
            if (!LOCAL.latest.has(pk) || m[3] > LOCAL.latest.get(pk)) LOCAL.latest.set(pk, m[3]);
        });
        // 清點資料夾內既有的說明書（依檔名前三段 = 銀行代碼_專案序號_最後修改時間）
        const scan = async (dir, depth, prefix) => {
            for await (const e of dir.values()) {
                if (e.kind === 'file') { const m = e.name.match(/^([^_]+)_(\d+)_(\d+)_/); if (m) { const k = `${m[1]}_${m[2]}_${m[3]}`; if (!LOCAL.pdf.has(k)) LOCAL.pdf.set(k, []); LOCAL.pdf.get(k).push({ dir, name: e.name, path: prefix + e.name }); } }
                else if (e.kind === 'directory' && depth === 0 && !e.name.startsWith('_')) await scan(e, 1, `${e.name}/`);
            }
        };
        try { await scan(LOCAL.dir, 0, ''); } catch (e) { log('⚠️ 清點地端說明書失敗：' + e.message, '#fde68a'); }
    }
    const lHas = (gk, mod) => LOCAL.map.has(`${gk}_${mod}`);
    const NEWROWS = [];   // v1.6：本次新抓的歷程（與抓取腳本「本次新抓」相同格式）
    const lStamp = (d = new Date()) => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`; };
    function lDownload(text, name, mime) {
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    }
    // 與抓取腳本 buildFullOutputs／downloadTxt 相同格式
    function lTxtText(recs) {
        const txt = []; let lt = null, lb = null;
        recs.forEach(rec => {
            const r = rec.row || {};
            if (r.bankType !== lt) { txt.push(`${'*'.repeat(60)}\r\n🏛️ 機構類別：${r.bankType || '未分類'}\r\n${'*'.repeat(60)}`); lt = r.bankType; lb = null; }
            const bl = `${r.bankCode || ''} ${r.bankName || ''}`.trim();
            if (bl !== lb) { txt.push(`${'#'.repeat(60)}\r\n🏦 銀行別：${bl}（屬於：${r.bankType || ''}）\r\n${'#'.repeat(60)}`); lb = bl; }
            txt.push(`${'='.repeat(60)}\r\n${rec.block}`);
        });
        return '﻿' + txt.join('\r\n\r\n') + '\r\n============================================================\r\n';
    }
    function lDownloadFull(kind) {
        const recs = LOCAL.all || [], st = lStamp();
        if (!kind || kind === 'txt') lDownload(lTxtText(recs), `全機構專案利率明細彙整_完整版_${st}.txt`, 'text/plain;charset=utf-8');
        if (!kind || kind === 'csv') setTimeout(() => lDownload(lCsvText(recs.map(r => r.row)), `全機構專案利率明細彙整_完整版_${st}.csv`, 'text/csv;charset=utf-8'), kind ? 0 : 800);
    }
    function lDownloadNew() {
        const st = lStamp(), recs = NEWROWS.map(r => lRec(lKey(r.bankCode, r.seqNo, r.optValue, r.lastModTime) || '', r)).sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1));
        lDownload(lTxtText(recs), `全機構專案利率明細彙整_本次新抓_${st}.txt`, 'text/plain;charset=utf-8');
        setTimeout(() => lDownload(lCsvText(recs.map(r => r.row)), `全機構專案利率明細彙整_本次新抓_${st}.csv`, 'text/csv;charset=utf-8'), 800);
    }
    // 跑完後寫回：瀏覽器資料庫、資料夾快照、比對紀錄、執行紀錄
    async function lSave(a81) {
        const today = new Date(), p2 = n => String(n).padStart(2, '0');
        const ymdDash = `${today.getFullYear()}-${p2(today.getMonth() + 1)}-${p2(today.getDate())}`;
        // 刪除：系統上已不存在的歷程（連同說明書）
        for (const k of LOCAL.del) {
            LOCAL.map.delete(k);
            for (const f of (LOCAL.pdf.get(k) || [])) { try { await f.dir.removeEntry(f.name); LOCAL.pdfDel++; } catch (e) { console.warn('刪除地端說明書失敗', f.name, e); } }
            LOCAL.pdf.delete(k);
        }
        LOCAL.add.forEach((r, k) => LOCAL.map.set(k, r));
        // 結案狀態依 A8.1
        LOCAL.map.forEach(rec => {
            const m = String(rec.key).match(/^([^_]+)_(\d+)_/); const a = m && a81.get(`${m[1]}_${m[2]}`); if (!a || !rec.row) return;
            const c = a.closed === 'Y' ? '已結案' : '未結案';
            if (rec.row.closed !== c) { rec.row.closed = c; rec.block = lNormBlock(lRowToBlock(rec.row)); }
        });
        const all = Array.from(LOCAL.map.values()).sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
        LOCAL.all = all;
        await lMasterReplace(all);
        const known = new Set(((await lGet('known_row_keys')) || []).filter(k => LOCAL.map.has(k))); all.forEach(r => known.add(r.key));
        await lPut('known_row_keys', Array.from(known));
        await lWriteFile(L_SNAP_DIR, L_SNAP, lCsvText(all.map(r => r.row)), 'text/csv;charset=utf-8');
        // 比對紀錄（抓取腳本快速模式用）：依新的完整資料重建；這次檢查過的專案記為今天已核對
        let old = null; try { const f = await lReadFile(L_SNAP_DIR, L_CMP); if (f) old = JSON.parse(await f.text()); } catch (e) {}
        if (!old) old = await lGet('compare_log');
        const projects = {};
        all.forEach(rec => {
            const m = String(rec.key).match(/^([^_]+)_(\d+)_(\d+)$/); if (!m) return;
            const pk = `${m[1]}_${m[2]}`, r = rec.row || {};
            const p = projects[pk] || (projects[pk] = { 銀行代碼: m[1], 銀行名稱: r.bankName || '', 機構類別: r.bankType || '', 專案名稱: r.projectName || r.optText || '', 歷程: {} });
            p.歷程[m[3]] = { 說明書: String(r.pdfStatus || '').replace(/^[^\p{L}\p{N}]+/u, '') || '未記錄', 檔案: r.pdfFileName || '' };
        });
        Object.entries(projects).forEach(([pk, p]) => {
            const mods = Object.keys(p.歷程).sort(); p.最新歷程 = mods[mods.length - 1];
            const a = a81.get(pk), o = old && old.projects && old.projects[pk];
            p.a81LastMod = a ? a.lastMod : (o && o.a81LastMod) || p.最新歷程;
            p.結案 = a ? a.closed : (o && o.結案) || ''; p.專案起日 = a ? a.start : (o && o.專案起日) || ''; p.專案訖日 = a ? a.end : (o && o.專案訖日) || '';
            p.最後核對 = LOCAL.checked.has(pk) ? ymdDash : (o && o.最後核對) || '';
        });
        const clean = !isStopped && !sessionExpired && !summary.fail.length;
        const cmp = {
            說明: '專案利率自動抓取的比對紀錄（加速用）。下次執行時與 A8.1 比對，決定要去 A8.2 檢查哪些專案。', version: 1,
            updatedAt: today.toLocaleString('zh-TW', { hour12: false }),
            lastRun: { startedAt: startedAt.toISOString(), status: clean ? '完成' : '中斷', mode: 'daily', by: '手機版每日更新 v' + VERSION },
            lastCompletedRun: clean ? { startedAt: startedAt.toISOString(), startDate: ymdDash, window: { from: ymdDash, to: ymdDash }, by: '手機版每日更新 v' + VERSION } : (old && old.lastCompletedRun) || null,
            projectCount: Object.keys(projects).length, projects
        };
        await lPut('compare_log', cmp);
        try { await lWriteFile(L_SNAP_DIR, L_CMP, JSON.stringify(cmp, null, 1), 'application/json;charset=utf-8'); } catch (e) { console.warn('比對紀錄寫入失敗', e); }
        return all.length;
    }

    // ---------- 面板 ----------
    const old = document.getElementById('_cbc_daily_panel'); if (old) old.remove();
    const panel = document.createElement('div');
    panel.id = '_cbc_daily_panel';
    panel.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;background:#1e293b;color:#f8fafc;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.45);font:14px/1.55 "Microsoft JhengHei",sans-serif;width:440px;max-height:calc(100vh - 32px);display:flex;flex-direction:column;';
    panel.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;padding:10px 14px;background:#0f172a;border-radius:10px 10px 0 0;">
        <b style="flex:1;">📱 手機版每日更新 <span style="font-weight:400;color:#94a3b8;font-size:12px;">v${VERSION}</span></b>
        <button id="_cd_close" style="background:#334155;color:#fff;border:0;border-radius:4px;width:26px;height:24px;cursor:pointer;">✕</button>
      </div>
      <div style="padding:12px 16px 14px;overflow:auto;">
        <div id="_cd_step" style="font-weight:bold;color:#fbbf24;">準備中…</div>
        <div id="_cd_sub" style="color:#94a3b8;font-size:12.5px;margin-top:2px;word-break:break-all;"></div>
        <div style="background:#334155;height:8px;border-radius:4px;overflow:hidden;margin:10px 0;"><div id="_cd_bar" style="background:#22c55e;width:0;height:100%;transition:width .2s;"></div></div>
        <div id="_cd_form"></div>
        <div id="_cd_log" style="background:#0b1220;border-radius:6px;padding:8px 10px;font:12px/1.5 Consolas,monospace;max-height:260px;overflow:auto;display:none;white-space:pre-wrap;"></div>
        <div id="_cd_btns" style="display:flex;flex-direction:column;gap:6px;margin-top:10px;"></div>
      </div>`;
    document.body.appendChild(panel);
    const $p = s => panel.querySelector(s);
    const stepEl = $p('#_cd_step'), subEl = $p('#_cd_sub'), barEl = $p('#_cd_bar'), logEl = $p('#_cd_log'), formEl = $p('#_cd_form'), btnsEl = $p('#_cd_btns');
    $p('#_cd_close').onclick = () => { isStopped = true; panel.remove(); };
    const step = (t, sub) => { stepEl.textContent = t; subEl.textContent = sub || ''; };
    const bar = pct => { barEl.style.width = Math.max(0, Math.min(100, pct)) + '%'; };
    const logLines = [];
    const log = (t, color) => {
        logLines.push(t);
        logEl.style.display = '';
        const d = document.createElement('div'); d.textContent = t; if (color) d.style.color = color;
        logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight;
        console.log('[每日更新]', t);
    };
    const btnCss = 'color:#fff;border:0;padding:8px 12px;border-radius:5px;cursor:pointer;font-size:13.5px;width:100%;';
    const addBtn = (text, bg, fn) => { const b = document.createElement('button'); b.textContent = text; b.style.cssText = btnCss + 'background:' + bg; b.onclick = fn; btnsEl.appendChild(b); return b; };

    // ---------- 0. 檢查所在頁面 ----------
    // 可以在：① 金融資料網路申報系統登入後的選單頁（/bcf/，第二層）② 利率資訊通報系統內任一頁（/BIRCBC/，第三層）
    if (!/\/BIRCBC\//i.test(location.href)) {
        if (!/\/bcf\//i.test(location.pathname)) {
            step('⚠️ 請在系統頁面按書籤', '登入後停在「金融資料網路申報系統」選單頁，或進入「金融機構利率資訊通報系統（央）」任一頁，再按一次書籤。');
            return;
        }
        step('進入利率資訊通報系統…');
        // 第二層頁面載入 28 分鐘後會自動跳登出頁：先取消本頁所有計時器
        try { const maxId = setTimeout(() => {}, 0); for (let i = 0; i <= maxId; i++) clearTimeout(i); } catch (e) {}
        // 模擬選單「金融機構利率資訊通報系統（央）」：getToken('2', '/BIRCBC/BIRA00.aspx')
        try {
            const tr = await fetch(new URL('/bcf/Forms/BDF0801/BDF0801_SCN2.aspx', location.origin).href, {
                method: 'POST', credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
                body: 'sysid=2'
            });
            const token = (await tr.text()).trim();
            if (!tr.ok || !token || token === 'false' || token.length > 200 || /<html/i.test(token)) {
                step('⚠️ 無法進入利率資訊通報系統', '可能已登出，請重新登入金融資料網路申報系統後再按一次書籤。'); return;
            }
            const er = await fetch(new URL(`/BIRCBC/BIRA00.aspx?token=${encodeURIComponent(token)}`, location.origin).href, { credentials: 'same-origin' });
            if (!er.ok) throw new Error(`HTTP ${er.status}`);
        } catch (e) {
            step('⚠️ 進入利率資訊通報系統失敗', `${e.message}。請改從選單進入利率資訊通報系統，在任一頁再按一次書籤。`); return;
        }
    }
    if (!CONFIG_BOX) { step('⚠️ 這份腳本還沒設定', '請承辦人用「每日更新設定工具」產生並上傳。'); return; }

    // ---------- 1. 解開設定（團隊密碼） ----------
    const PW_KEY = '_cbc_daily_team_pw';
    async function askPassword(msg) {
        return new Promise(resolve => {
            formEl.innerHTML = `
              <div style="background:#0f172a;border:1px solid #475569;border-radius:6px;padding:10px;margin-bottom:8px;">
                <div style="color:#fde68a;font-weight:bold;margin-bottom:6px;">🔑 請輸入團隊密碼</div>
                <div style="font-size:12px;color:#94a3b8;margin-bottom:6px;">${msg || '第一次在這台電腦使用時需要輸入，問承辦人即可。'}</div>
                <input id="_cd_pw" type="password" style="width:100%;box-sizing:border-box;padding:7px 9px;border-radius:5px;border:1px solid #475569;background:#fff;color:#111;font-size:14px;">
                <label style="display:flex;gap:6px;align-items:center;margin-top:6px;font-size:13px;cursor:pointer;"><input id="_cd_rem" type="checkbox" checked> 在這台電腦記住（下次不用再輸入）</label>
                <button id="_cd_pw_ok" style="${btnCss}background:#16a34a;margin-top:8px;font-weight:bold;">確定</button>
              </div>`;
            const inp = $p('#_cd_pw'); inp.focus();
            const ok = () => { const v = inp.value; const rem = $p('#_cd_rem').checked; formEl.innerHTML = ''; resolve({ pw: v, rem }); };
            $p('#_cd_pw_ok').onclick = ok;
            inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
        });
    }
    let CFG = null;
    {
        try { CFG = await cbcSec.decrypt(CONFIG_BOX, FIXED_KEY); } catch (e) {}   // 新版設定：不需要密碼
        let saved = null; try { saved = localStorage.getItem(PW_KEY); } catch (e) {}
        if (!CFG && saved) { try { CFG = await cbcSec.decrypt(CONFIG_BOX, saved); } catch (e) { try { localStorage.removeItem(PW_KEY); } catch (x) {} } }
        let msg = '';
        while (!CFG) {
            step('🔑 等待輸入團隊密碼…');
            const a = await askPassword(msg);
            if (!panel.isConnected) return;
            step('解開設定中…');
            try {
                CFG = await cbcSec.decrypt(CONFIG_BOX, a.pw);
                if (a.rem) { try { localStorage.setItem(PW_KEY, a.pw); } catch (e) {} }
            } catch (e) { msg = '<span style="color:#fca5a5;">密碼不對，請再試一次。</span>'; }
        }
    }
    const GH = 'https://api.github.com';
    const REPO = `/repos/${encodeURIComponent(CFG.owner)}/${encodeURIComponent(CFG.repo)}`;
    const BRANCH = CFG.branch || 'main';
    const SITE = `https://${CFG.owner.toLowerCase()}.github.io/${CFG.repo}/`;

    async function gh(path, opt = {}, tries = 0) {
        let res;
        try {
            res = await fetch(GH + path, {
                method: opt.method || 'GET', cache: 'no-store', credentials: 'omit',
                headers: { 'Authorization': 'Bearer ' + CFG.token, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
                body: opt.body ? JSON.stringify(opt.body) : undefined
            });
        } catch (e) {
            if (tries < 4) { await sleep(4000 * (tries + 1)); return gh(path, opt, tries + 1); }
            throw new Error('無法連到 GitHub：' + e.message);
        }
        if (res.ok) return res.status === 204 ? null : res.json();
        let body = {}; try { body = await res.json(); } catch (e) {}
        const m = body.message || res.statusText;
        if ((res.status === 403 || res.status === 429) && tries < 6 && (/rate limit|secondary/i.test(m) || res.headers.get('retry-after'))) {
            const wait = (+res.headers.get('retry-after') || 30) * 1000;
            log(`GitHub 要求放慢速度，${Math.ceil(wait / 1000)} 秒後繼續…`, '#fde68a');
            await sleep(wait); return gh(path, opt, tries + 1);
        }
        if (res.status >= 500 && tries < 4) { await sleep(3000 * (tries + 1)); return gh(path, opt, tries + 1); }
        const err = new Error(res.status === 401 ? 'GitHub 權杖無效或已過期（請承辦人重新設定）' : res.status === 403 ? 'GitHub 權杖沒有寫入權限（' + m + '）' : res.status === 404 ? '找不到 GitHub 儲存庫或檔案' : m);
        err.status = res.status; throw err;
    }
    const b64ToText = b64 => { const s = atob(String(b64).replace(/\s/g, '')); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new TextDecoder().decode(b); };
    const bytesToB64 = buf => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s); };
    const textToB64 = t => bytesToB64(new TextEncoder().encode(t));
    const sha256Hex = async t => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))).map(x => x.toString(16).padStart(2, '0')).join('');

    // ---------- 防閒置：本系統閒置 20 分鐘會自動登出 ----------
    const keepAlive = setInterval(() => {
        try {
            document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
            document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
            if (typeof window.oTimerId !== 'undefined' && typeof window.Timeout === 'function') {
                clearTimeout(window.oTimerId); window.oTimerId = setTimeout('Timeout()', 20 * 60 * 1000);
            }
        } catch (e) {}
    }, 25000);

    const DRY = { on: false };
    // 開始前讓使用者選「更新」或「試跑」
    LOCAL.handle = await lGet('pdf_dir_handle');
    LOCAL.sub = (await lGet('pdf_use_subfolder')) === true;
    const L_PREF = '_cbc_daily_local';
    const RANGE = { from: '', to: '' };   // v1.5：手動比對區間（空白＝自動）
    await new Promise(resolve => {
        step('準備好了', `網站：${SITE}`);
        let wantLocal = false; try { wantLocal = localStorage.getItem(L_PREF) === '1'; } catch (e) {}
        const canPick = typeof window.showDirectoryPicker === 'function';
        formEl.innerHTML = `<div style="font-size:12.5px;color:#cbd5e1;margin-bottom:4px;">會抓取系統上「上次更新後」新增、調整或刪除的專案與產品說明書，直接更新手機版網站。一般 3～10 分鐘，過程中請不要關閉這個分頁。</div>
          <div style="background:#0f172a;border:1px solid #334155;border-radius:6px;padding:8px 10px;margin-top:8px;">
            <label style="display:flex;gap:6px;align-items:flex-start;cursor:pointer;font-size:13px;"><input type="checkbox" id="_cd_local" ${wantLocal && canPick ? 'checked' : ''} ${canPick ? '' : 'disabled'} style="margin-top:3px;width:16px;height:16px;">
              <span><b>同時更新地端資料</b><br><span style="font-size:12px;color:#94a3b8;">與「專案利率抓取腳本」共用同一個資料夾：新的產品說明書存進去、已刪除的移除，並更新「_資料庫/完整版_最新.csv」與比對紀錄（主檔匯入這個 CSV 就是最新）。</span></span></label>
            <div id="_cd_ldir" style="font-size:12px;color:#a7f3d0;margin:4px 0 0 22px;">${canPick ? (LOCAL.handle ? `資料夾：「${LOCAL.handle.name}」（沿用抓取腳本上次選的）　<a href="#" id="_cd_lnew" style="color:#93c5fd;">改選資料夾</a>` : '第一次會請你選資料夾（建議選抓取腳本存說明書的那個）') : '這個瀏覽器不能選資料夾，請用 Edge 或 Chrome'}</div>
            <div id="_cd_lmsg" style="font-size:12px;color:#fca5a5;margin:2px 0 0 22px;"></div>
          </div>
          <div style="background:#0f172a;border:1px solid #334155;border-radius:6px;padding:8px 10px;margin-top:8px;font-size:13px;">
            📅 比對區間：<b id="_cd_rtxt">自動（從上次更新那天起，至少近 ${RECHECK_DAYS} 天）</b>
            <a href="#" id="_cd_rtog" style="color:#93c5fd;margin-left:6px;text-decoration:none;">▸ 修改</a>
            <div id="_cd_redit" style="display:none;margin-top:6px;">
              起 <input type="date" id="_cd_rfrom" style="font-size:12px;"> ～ 迄 <input type="date" id="_cd_rto" style="font-size:12px;">
              <a href="#" id="_cd_rclr" style="color:#93c5fd;margin-left:6px;font-size:12px;">恢復自動</a>
              <div style="font-size:11.5px;color:#94a3b8;margin-top:3px;">A8.1「最後修改時間」落在這段期間（含起訖當天）的專案，都會到 A8.2 重新檢查一次：補抓漏掉的歷程、移除已刪除的歷程與說明書。新專案、最後修改時間有變的專案不論區間一律檢查。區間越長越久（每 100 個專案約 1～2 分鐘）。</div>
            </div>
          </div>`;
        {
            const $r = q => formEl.querySelector(q), today = new Date(), p2 = n => String(n).padStart(2, '0');
            const td = `${today.getFullYear()}-${p2(today.getMonth() + 1)}-${p2(today.getDate())}`;
            $r('#_cd_rto').value = td; $r('#_cd_rto').max = td; $r('#_cd_rfrom').max = td;
            const show = () => { $r('#_cd_rtxt').textContent = RANGE.from ? `${RANGE.from.replace(/-/g, '/')} ～ ${(RANGE.to || td).replace(/-/g, '/')}（手動）` : `自動（從上次更新那天起，至少近 ${RECHECK_DAYS} 天）`; };
            $r('#_cd_rtog').onclick = e => { e.preventDefault(); const ed = $r('#_cd_redit'), op = ed.style.display === 'none'; ed.style.display = op ? '' : 'none'; e.target.textContent = op ? '▾ 收合' : '▸ 修改'; };
            const upd = () => { const f = $r('#_cd_rfrom').value, t = $r('#_cd_rto').value || td; if (f && f > t) { $r('#_cd_rtxt').textContent = '⚠️ 起日不能晚於迄日'; RANGE.from = ''; return; } RANGE.from = f; RANGE.to = t; show(); };
            $r('#_cd_rfrom').onchange = upd; $r('#_cd_rto').onchange = upd;
            $r('#_cd_rclr').onclick = e => { e.preventDefault(); $r('#_cd_rfrom').value = ''; $r('#_cd_rto').value = td; RANGE.from = ''; RANGE.to = ''; show(); };
        }
        const lnew = formEl.querySelector('#_cd_lnew');
        { const rt = formEl.querySelector('#_cd_rtxt'); if (rt) rt.title = '勾選「同時更新地端資料」時，會再往前涵蓋到地端上次完成抓取那天'; }
        if (lnew) lnew.onclick = async e => { e.preventDefault(); try { LOCAL.dir = await lPickDir(true); formEl.querySelector('#_cd_ldir').textContent = `資料夾：「${LOCAL.dir.name}」`; formEl.querySelector('#_cd_local').checked = true; } catch (x) { if (x.name !== 'AbortError') formEl.querySelector('#_cd_lmsg').textContent = x.message; } };
        const go = async dry => {
            const cb = formEl.querySelector('#_cd_local');
            LOCAL.on = !!(cb && cb.checked);
            try { localStorage.setItem(L_PREF, LOCAL.on ? '1' : '0'); } catch (e) {}
            if (LOCAL.on && !LOCAL.dir) {
                try { LOCAL.dir = await lPickDir(false); }
                catch (x) { formEl.querySelector('#_cd_lmsg').textContent = x.name === 'AbortError' ? '沒有選資料夾：請再按一次，或取消勾選「同時更新地端資料」' : '無法使用資料夾：' + x.message; return; }
            }
            if (dry) DRY.on = true;
            btnsEl.innerHTML = ''; formEl.innerHTML = ''; resolve();
        };
        addBtn('▶ 開始更新手機版', '#16a34a', () => go(false)).style.fontWeight = 'bold';
        addBtn('🧪 試跑（只下載結果檔，不上傳、不寫地端）', '#475569', () => go(true));
    });
    if (!panel.isConnected) { clearInterval(keepAlive); return; }
    const stopBtn = addBtn('⏸ 停止（已抓到的仍會更新上去）', '#b91c1c', () => { isStopped = true; stopBtn.disabled = true; stopBtn.textContent = '正在停止…'; });

    const startedAt = new Date();
    const summary = { early: [], newProj: [], adj: [], delRows: [], delProj: [], pdfOk: 0, pdfNo: 0, pdfFail: 0, fail: [], checked: 0 };
    let sessionExpired = false;

    try {
        // ---------- 2. 讀取 GitHub 上目前的網站資料 ----------
        step('① 讀取 GitHub 上目前的網站資料…'); bar(2);
        const ref0 = await gh(`${REPO}/git/ref/heads/${encodeURIComponent(BRANCH)}`);
        const commit0 = await gh(`${REPO}/git/commits/${ref0.object.sha}`);
        const root0 = await gh(`${REPO}/git/trees/${commit0.tree.sha}`);
        const idxNode = (root0.tree || []).find(t => t.path === 'index.html' && t.type === 'blob');
        if (!idxNode) throw new Error('GitHub 上找不到 index.html');
        const html0 = b64ToText((await gh(`${REPO}/git/blobs/${idxNode.sha}`)).content);
        const KEY = '<script id="cbcData" type="application/json">';
        const ia = html0.indexOf(KEY); if (ia < 0) throw new Error('GitHub 上的 index.html 不是手機版（找不到資料區塊）');
        const da = ia + KEY.length, de = html0.indexOf('<' + '/script>', da);
        const EMB = JSON.parse(html0.slice(da, de).replace(/<\\!--/g, '<!--'));
        const D = EMB.d || EMB.pub || EMB;
        if (!D || !Array.isArray(D.recs)) throw new Error('網站資料格式不符');
        const pdfBase = ((D.pdf && D.pdf.base) || CFG.folder || '產品說明書').replace(/^\/+|\/+$/g, '');
        const pdfNode = (root0.tree || []).find(t => t.path === pdfBase && t.type === 'tree');
        const remotePdfPrefix = new Set();
        const remotePdfFiles = new Map();   // 歷程鍵 -> 雲端說明書路徑（刪除用）
        if (pdfNode) {
            const pt = await gh(`${REPO}/git/trees/${pdfNode.sha}`);
            (pt.tree || []).forEach(t => { const m = t.path.match(/^(\d{3,8}_\d{14}_\d{14})_/); if (m) { remotePdfPrefix.add(m[1]); if (!remotePdfFiles.has(m[1])) remotePdfFiles.set(m[1], []); remotePdfFiles.get(m[1]).push(`${pdfBase}/${t.path}`); } });
        }
        // 現有資料：依專案分組
        const groups = new Map();   // groupKey -> [mobileRec]
        D.recs.forEach(r => { if (!groups.has(r[0])) groups.set(r[0], []); groups.get(r[0]).push(r); });
        const latestMod = new Map();
        groups.forEach((g, k) => latestMod.set(k, g.reduce((m, r) => String(r[33] || '') > m ? String(r[33] || '') : m, '')));
        log(`網站資料：${groups.size.toLocaleString()} 個專案、${D.recs.length.toLocaleString()} 筆歷程（月報 ${D.targetMonth || '—'}，上次更新 ${new Date(D.dailyAt || D.savedAt).toLocaleString('zh-TW', { hour12: false })}）`);
        log(`雲端說明書：${remotePdfPrefix.size.toLocaleString()} 份`);
        if (LOCAL.on) {
            step('① 讀取地端資料…');
            await lLoadBase();
            log(`地端：資料夾「${LOCAL.dir.name}」；比對基準 ${LOCAL.base}；說明書 ${LOCAL.pdf.size.toLocaleString()} 份`);
            if (!LOCAL.map.size) { LOCAL.on = false; LOCAL.note = '地端沒有資料（資料夾沒有「_資料庫/完整版_最新.csv」、瀏覽器資料庫也是空的），這次不更新地端。請先執行一次專案利率抓取腳本。'; log('⚠️ ' + LOCAL.note, '#fde68a'); }
        }

        // ---------- 3. A8.2 起始頁與三類機構清單（01A 本國銀行、03 外國及大陸銀行在台分行、04 信用合作社） ----------
        step('② 讀取機構類別與銀行清單…'); bar(5);
        const postUrl = new URL('/BIRCBC/BIRA82.aspx', location.origin).href;
        const startDoc = await getAndParse(postUrl);
        const typeSel = startDoc.getElementById('ctl00_ContentPlaceHolder1_drpListBKTYPE');
        const types = Array.from(typeSel.options).filter(o => ['01A', '03', '04'].includes(o.value.trim()))
            .map(o => ({ rawValue: o.value, code: o.value.trim(), text: o.textContent.replace(/[\s　]+/g, '') }));
        if (!types.length) throw new Error('機構類別選單中找不到 01A／03／04');
        let curDoc = startDoc;
        if (startDoc.getElementById('ctl00_ContentPlaceHolder1_cbClosed')) {
            curDoc = await postAndParseWithCheck(postUrl, buildPostData(startDoc, { '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$cbClosed', '__EVENTARGUMENT': '', 'ctl00$ContentPlaceHolder1$cbClosed': 'on' }));
        }
        const bankInfo = new Map();   // bankCode -> { type, rawValue, text }
        for (const t of types) {
            const d = await postAndParseWithCheck(postUrl, buildPostData(curDoc, {
                '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$drpListBKTYPE', '__EVENTARGUMENT': '',
                'ctl00$ContentPlaceHolder1$drpListBKTYPE': t.rawValue,
                'ctl00$ContentPlaceHolder1$drpListBK': getSafeDefaultOption(curDoc, 'ctl00_ContentPlaceHolder1_drpListBK'),
                'ctl00$ContentPlaceHolder1$drpListProjectname': getSafeDefaultOption(curDoc, 'ctl00_ContentPlaceHolder1_drpListProjectname')
            }));
            const sel = d.getElementById('ctl00_ContentPlaceHolder1_drpListBK');
            if (sel) Array.from(sel.options).forEach(o => {
                const c = o.value.trim(); if (!c || c === '--請選擇--') return;
                bankInfo.set(c, { type: t, rawValue: o.value, code: c, text: o.textContent.replace(/[\s　]+/g, '') });
            });
            curDoc = d;
        }
        log(`01A／03／04 共 ${bankInfo.size} 家機構`);

        // ---------- 4. 讀 A8.1 專案清單，找出有變動的專案 ----------
        const a81Url = new URL('/BIRCBC/BIRA81.aspx', location.origin).href;
        step('③ 讀取 A8.1 專案清單（約 150 頁）…'); bar(8);
        const a81First = await getAndParse(a81Url);
        let a81Doc = await postAndParseWithCheck(a81Url, buildPostData(a81First, { '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$btnQuery', '__EVENTARGUMENT': '', 'ctl00$ContentPlaceHolder1$cbClosed': 'on' }));
        const a81 = new Map();
        let page = 1, lastFirst = null;
        while (true) {
            if (isStopped) throw new Error('STOPPED');
            const rows = parseA81Rows(a81Doc);
            if (!rows.length || rows[0].seq === lastFirst) break;
            lastFirst = rows[0].seq;
            rows.forEach(r => { if (bankInfo.has(r.bank)) a81.set(`${r.bank}_${r.seq}`, r); });
            subEl.textContent = `第 ${page} 頁，已讀 ${a81.size.toLocaleString()} 個專案`;
            bar(8 + Math.min(20, page / 8));
            if (!hasPageLink(a81Doc, page + 1) || page > 3000) break;
            a81Doc = await postAndParseWithCheck(a81Url, buildPostData(a81Doc, { '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$gvPIRM', '__EVENTARGUMENT': `Page$${page + 1}`, 'ctl00$ContentPlaceHolder1$cbClosed': 'on' }));
            page++;
            await sleep(60);
        }
        log(`A8.1：讀取 ${page} 頁、${a81.size.toLocaleString()} 個專案`);
        if (a81.size < groups.size * 0.8) throw new Error(`A8.1 只讀到 ${a81.size} 個專案，比網站上的 ${groups.size} 個少很多，可能讀取異常，本次不更新。請稍後再試。`);

        // 比對區間：從「上次更新那天」起（含當天）的專案一律再檢查；最少也涵蓋近 RECHECK_DAYS 天
        const ymd8 = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
        const recentFrom = (() => {
            const d = new Date(); d.setDate(d.getDate() - RECHECK_DAYS);
            const last = new Date(D.dailyAt || D.savedAt || 0);
            if (RANGE.from) return RANGE.from.replace(/-/g, '') + '000000';
            const a = ymd8(d), b = isNaN(last) || !last.getTime() ? a : ymd8(last);
            let x = b < a ? b : a;
            if (LOCAL.on && LOCAL.lastDate && LOCAL.lastDate < x) x = LOCAL.lastDate;   // v1.7：補齊地端上次抓取以後的期間
            return x + '000000';
        })();
        const recentTo = RANGE.from && RANGE.to ? RANGE.to.replace(/-/g, '') + '235959' : '99999999999999';
        const inRange = m => m >= recentFrom && m <= recentTo;
        const fmt8 = x => `${x.slice(0, 4)}/${+x.slice(4, 6)}/${+x.slice(6, 8)}`;
        const recentLabel = RANGE.from ? `區間 ${fmt8(recentFrom)}～${fmt8(recentTo)}［手動］異動` : `${fmt8(recentFrom)} 以後異動${LOCAL.on && LOCAL.lastDate && recentFrom.slice(0, 8) === LOCAL.lastDate ? '（地端上次完成抓取日起）' : ''}`;
        const todo = new Map();   // groupKey -> a81 row
        let cNew = 0, cChg = 0, cRecent = 0;
        for (const [k, r] of a81) {
            if (!groups.has(k)) { todo.set(k, r); cNew++; }
            else if (latestMod.get(k) !== r.lastMod) { todo.set(k, r); cChg++; }
            else if (inRange(r.lastMod)) { todo.set(k, r); cRecent++; }
        }
        if (LOCAL.on) {
            let ln = 0, lc = 0, lnb = 0;
            const lBanks = new Set(Array.from(LOCAL.latest.keys()).map(x => x.split('_')[0]));
            for (const [k, r] of a81) {
                const lm = LOCAL.latest.get(k);
                if (lm === r.lastMod) continue;
                if (!lm) { if (lBanks.has(k.split('_')[0])) ln++; else lnb++; } else lc++;
                if (!todo.has(k)) todo.set(k, r);
            }
            if (ln > Math.max(50, LOCAL.latest.size * 0.1)) {
                LOCAL.on = false; LOCAL.note = `地端資料缺 ${ln} 個專案，落後太多，這次不更新地端（請先執行一次專案利率抓取腳本「快速」模式）。`;
                log('⚠️ ' + LOCAL.note, '#fde68a');
                for (const [k, r] of Array.from(todo)) { if (!(!groups.has(k) || latestMod.get(k) !== r.lastMod || inRange(r.lastMod))) todo.delete(k); }
            } else if (ln || lc || lnb) log(`地端另需補抓：新專案 ${ln}、有異動 ${lc}${lnb ? `、第一次抓的機構（如信用合作社）${lnb} 個專案` : ''}（合計要檢查 ${todo.size} 個專案）`);
            // 地端有、A8.1 已沒有的專案 → 已從系統刪除
            const lGone = Array.from(LOCAL.byProj.keys()).filter(k => !a81.has(k) && bankInfo.has(k.split('_')[0]));
            if (LOCAL.on && lGone.length > MAX_DELETE_PROJ) log(`⚠️ 地端消失的專案超過 ${MAX_DELETE_PROJ} 個，疑似讀取異常，本次不刪除`, '#fca5a5');
            else if (LOCAL.on) lGone.forEach(k => LOCAL.byProj.get(k).forEach(x => LOCAL.del.add(x)));
        }
        const delPdfPaths = new Set();     // 系統已刪除歷程的說明書：一併從 GitHub 刪除
        const goneProj = Array.from(groups.keys()).filter(k => !a81.has(k) && bankInfo.has(k.split('_')[0]));
        log(`要檢查 ${todo.size} 個專案（新專案 ${cNew}、有異動 ${cChg}、${recentLabel} ${cRecent}）；系統上已不存在 ${goneProj.length} 個`);
        if (goneProj.length > MAX_DELETE_PROJ) {
            log(`⚠️ 消失的專案超過 ${MAX_DELETE_PROJ} 個，疑似讀取異常，本次不刪除（請承辦人確認）`, '#fca5a5');
        } else {
            goneProj.forEach(k => {
                const g = groups.get(k); const last = g[g.length - 1];
                summary.delProj.push(`${last[2]}｜${last[4]}`);
                g.forEach(r => (remotePdfFiles.get(`${r[0]}_${r[33]}`) || []).forEach(p => delPdfPaths.add(p)));
                groups.delete(k);
            });
        }

        // ---------- 5. 到 A8.2 抓有變動專案的歷程 ----------
        const pdfEntries = [];            // GitHub tree entries（已上傳的說明書 blob）
        const newContacts = {};           // groupKey|lastMod -> [填寫人, 電話, 經理, 電話]
        const changedGroups = new Set();
        const byBank = new Map();
        for (const [k, r] of todo) { if (!byBank.has(r.bank)) byBank.set(r.bank, []); byBank.get(r.bank).push(r); }
        const bankOrder = Array.from(byBank.keys()).sort((a, b) => {
            const ta = bankInfo.get(a).type.code, tb = bankInfo.get(b).type.code;
            return ta === tb ? (a < b ? -1 : 1) : (ta < tb ? -1 : 1);
        });
        let curType = null, done = 0;
        const total = todo.size || 1;
        step('④ 到 A8.2 抓取有變動的專案…');

        for (const bankCode of bankOrder) {
            if (isStopped) break;
            const bk = bankInfo.get(bankCode);
            const typeOpt = bk.type;
            const bankOpt = { rawValue: bk.rawValue, code: bk.code, text: bk.text };
            try {
                if (curType !== typeOpt.code) {
                    curDoc = await postAndParseWithCheck(postUrl, buildPostData(curDoc, {
                        '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$drpListBKTYPE', '__EVENTARGUMENT': '',
                        'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue,
                        'ctl00$ContentPlaceHolder1$drpListBK': getSafeDefaultOption(curDoc, 'ctl00_ContentPlaceHolder1_drpListBK'),
                        'ctl00$ContentPlaceHolder1$drpListProjectname': getSafeDefaultOption(curDoc, 'ctl00_ContentPlaceHolder1_drpListProjectname')
                    }));
                    curType = typeOpt.code;
                }
                let docBank = await postAndParseWithCheck(postUrl, buildPostData(curDoc, {
                    '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$drpListBK', '__EVENTARGUMENT': '',
                    'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue,
                    'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue,
                    'ctl00$ContentPlaceHolder1$drpListProjectname': getSafeDefaultOption(curDoc, 'ctl00_ContentPlaceHolder1_drpListProjectname')
                }));
                curDoc = docBank;
                const readProj = d => { const s = d.getElementById('ctl00_ContentPlaceHolder1_drpListProjectname'); return s ? Array.from(s.options).filter(o => o.value && o.value.trim() !== '--請選擇--').map(o => ({ rawValue: o.value, code: o.value.trim(), text: o.textContent.trim() })) : []; };
                let projOptions = readProj(docBank);
                const wantSeqs = byBank.get(bankCode).map(r => r.seq);
                if (wantSeqs.some(s => !projOptions.some(o => onlyDigits(o.code) === s)) && docBank.getElementById('ctl00_ContentPlaceHolder1_cbClosed')) {
                    const docFix = await postAndParseWithCheck(postUrl, buildPostData(docBank, {
                        '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$cbClosed', '__EVENTARGUMENT': '', 'ctl00$ContentPlaceHolder1$cbClosed': 'on',
                        'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue, 'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue
                    }));
                    const fixed = readProj(docFix);
                    if (fixed.length > projOptions.length) { docBank = docFix; projOptions = fixed; curDoc = docFix; }
                }

                for (const a of byBank.get(bankCode)) {
                    if (isStopped) break;
                    done++; bar(30 + 60 * done / total);
                    const gk = `${bankCode}_${a.seq}`;
                    const projOpt = projOptions.find(o => onlyDigits(o.code) === a.seq);
                    if (!projOpt) { summary.fail.push(`${bankOpt.text}｜${a.name}：A8.2 選單裡找不到這個專案`); continue; }
                    subEl.textContent = `(${done}/${todo.size}) ${bankOpt.text}｜${projOpt.text}`;
                    summary.checked++;

                    // 查詢、翻頁，收集系統上所有歷程
                    let pageDoc = await postAndParseWithCheck(postUrl, buildPostData(docBank, {
                        '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$btnQuery', '__EVENTARGUMENT': '',
                        'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue, 'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue,
                        'ctl00$ContentPlaceHolder1$drpListProjectname': projOpt.rawValue
                    }));
                    const oldRecs = groups.get(gk) || [];
                    const oldMods = new Set(oldRecs.map(r => String(r[33])));
                    const seenMods = new Set();
                    const newNorm = [];
                    let pageNum = 1, globalIdx = 0;
                    while (true) {
                        if (isStopped) break;
                        const items = parseSelectItems(pageDoc);
                        for (let i = 0; i < items.length; i++) {
                            const it = items[i];
                            const mod = onlyDigits(it.lastModTime);
                            if (mod) seenMods.add(mod);
                            const lNeed = LOCAL.on && mod && !lHas(gk, mod);
                            if (mod && oldMods.has(mod) && !lNeed) continue;
                            // 新歷程：點「選擇」讀明細
                            const docSel = await postAndParseWithCheck(postUrl, buildPostData(pageDoc, {
                                '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$gvPIRM', '__EVENTARGUMENT': it.eventArg,
                                'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue, 'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue,
                                'ctl00$ContentPlaceHolder1$drpListProjectname': projOpt.rawValue
                            }));
                            const ex = extractBIRP11(docSel, typeOpt, bankOpt, projOpt, it, pageNum, i + 1, items.length, globalIdx + i + 1);
                            if (!ex.rowObj) { summary.fail.push(`${bankOpt.text}｜${projOpt.text}：查無明細表格`); continue; }
                            const recs = parseTxtContent(ex.text);
                            if (!recs.length) { summary.fail.push(`${bankOpt.text}｜${projOpt.text}：明細無法解析`); continue; }
                            const nr = recs[0];
                            if (!(mod && oldMods.has(mod))) newNorm.push(nr);
                            const ro = ex.rowObj;
                            if (ro.userName || ro.userPhone || ro.managerName || ro.managerPhone) newContacts[`${nr.groupKey}|${nr.lastModTime}`] = [ro.userName || '', ro.userPhone || '', ro.managerName || '', ro.managerPhone || ''];
                            // 產品說明書
                            let pinfo = null;
                            try { pinfo = await fetchPdf(docSel, typeOpt, bankOpt, projOpt, it, lNeed); } catch (pe) { if (pe.message === 'SESSION_EXPIRED') throw pe; summary.pdfFail++; log(`說明書失敗：${bankOpt.text}｜${projOpt.text}（${pe.message}）`, '#fca5a5'); }
                            {
                                const a = a81.get(gk);
                                const full = Object.assign({}, ro, { closed: a ? (a.closed === 'Y' ? '已結案' : '未結案') : '' },
                                    pinfo ? { pdfType: pinfo.type || '', pdfStatus: pinfo.status || '', pdfFileName: pinfo.path || '' } : {});
                                NEWROWS.push(full);
                                const lk = lKey(bankOpt.code, it.seqNo, projOpt.code, it.lastModTime);
                                if (lNeed && lk) LOCAL.add.set(lk, lRec(lk, full));
                            }
                            await sleep(110);
                        }
                        globalIdx += items.length;
                        if (!hasPageLink(pageDoc, pageNum + 1)) break;
                        pageDoc = await postAndParseWithCheck(postUrl, buildPostData(pageDoc, {
                            '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$gvPIRM', '__EVENTARGUMENT': `Page$${pageNum + 1}`,
                            'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue, 'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue,
                            'ctl00$ContentPlaceHolder1$drpListProjectname': projOpt.rawValue
                        }));
                        pageNum++;
                        await sleep(110);
                    }
                    if (isStopped) break;   // 這個專案沒有完整讀完：本次不更新它，下次會再抓
                    if (LOCAL.on) {
                        LOCAL.checked.add(gk);
                        if (seenMods.size) (LOCAL.byProj.get(gk) || new Set()).forEach(k => { if (!seenMods.has(k.split('_')[2])) LOCAL.del.add(k); });
                    }
                    // 系統上已不存在的舊歷程
                    const delRecs = !seenMods.size ? [] : oldRecs.filter(r => !seenMods.has(String(r[33])));
                    if (!newNorm.length && !delRecs.length) continue;
                    const keep = oldRecs.filter(r => !delRecs.includes(r));
                    delRecs.forEach(r => {
                        summary.delRows.push(`${r[2]}｜${r[4]}｜最後修改 ${r[33]}`);
                        (remotePdfFiles.get(`${r[0]}_${r[33]}`) || []).forEach(p => delPdfPaths.add(p));
                    });
                    // 以電腦版相同規則重算整個專案的歷程、差異、標籤、調整說明
                    allRecords = keep.map(fromMobileRec).concat(newNorm);
                    rebuildHistoryAndDiffs();
                    const rebuilt = allRecords.map(toMobileRec);
                    const newMods = new Set(newNorm.map(n => String(n.lastModTime)));
                    rebuilt.forEach(m => {
                        if (!newMods.has(String(m[33]))) return;
                        const line = `${m[2]}｜${m[4]}｜最高 ${m[21] >= 0 ? m[21] + '%' : '—'}｜${m[19]}`;
                        if (m[25] > 1) summary.adj.push(line + (m[27] ? `\n    ${String(m[27]).replace(/\n/g, ' ')}` : '')); else summary.newProj.push(line);
                    });
                    if (rebuilt.length) groups.set(gk, rebuilt); else groups.delete(gk);
                    changedGroups.add(gk);
                }
            } catch (be) {
                if (be.message === 'SESSION_EXPIRED') { sessionExpired = true; isStopped = true; log('⚠️ 系統已登出或連線逾時，已抓到的部分仍會更新上去', '#fca5a5'); break; }
                summary.fail.push(`${bankOpt.text}：${be.message}`);
                log(`❌ ${bankOpt.text}：${be.message}`, '#fca5a5');
            }
        }

        async function fetchPdf(docSel, typeOpt, bankOpt, projOpt, it, lNeed) {
            const modEl = docSel.getElementById('ctl00_ContentPlaceHolder1_tbModifyDesc');
            const hasModify = !!(modEl && String(modEl.value ?? modEl.textContent ?? '').trim());
            let btn = docSel.getElementById(hasModify ? 'ctl00_ContentPlaceHolder1_btDownloadModify' : 'ctl00_ContentPlaceHolder1_btDownload');
            let tag = hasModify ? '調整' : '原始', type = hasModify ? '本次調整之產品說明書' : '產品說明書';
            if ((!btn || btn.disabled) && hasModify) { const f = docSel.getElementById('ctl00_ContentPlaceHolder1_btDownload'); if (f && !f.disabled) { btn = f; tag = '原始'; type = '產品說明書（找不到調整版按鈕，改下載原說明書）'; } }
            const seq = onlyDigits(it.seqNo) || onlyDigits(projOpt.code), mod = onlyDigits(it.lastModTime);
            const keyPrefix = `${sanitizeFileName(bankOpt.code, 10)}_${seq}_${mod}`;
            const localHas = LOCAL.pdf.has(keyPrefix);
            const needRemote = !remotePdfPrefix.has(keyPrefix), needLocal = !!(lNeed || LOCAL.on) && !localHas;
            if (localHas && LOCAL.on) { const e0 = LOCAL.pdf.get(keyPrefix)[0]; if (!needRemote) return { type, status: '✅ 已存檔（先前已下載）', path: e0.path }; }
            if (!needRemote && !needLocal) return null;
            if (!btn || btn.disabled || !btn.name) { summary.pdfNo++; return { type, status: '⚠️ 頁面上沒有下載按鈕', path: '' }; }
            const res = await postAndDownloadFile(postUrl, buildPostData(docSel, {
                '__EVENTTARGET': '', '__EVENTARGUMENT': '',
                [btn.name]: btn.getAttribute('value') || btn.value || '',
                'ctl00$ContentPlaceHolder1$drpListBKTYPE': typeOpt.rawValue, 'ctl00$ContentPlaceHolder1$drpListBK': bankOpt.rawValue,
                'ctl00$ContentPlaceHolder1$drpListProjectname': projOpt.rawValue
            }));
            if (!res.ok) {
                if (res.noDoc) { summary.pdfNo++; return { type, status: '⚠️ 產品說明書未上傳或不存在', path: '' }; }
                summary.pdfFail++; log(`說明書：${bankOpt.text}｜${projOpt.text}（${res.reason}）`, '#fde68a'); return { type, status: `❌ ${res.reason}`, path: '' };
            }
            const det = await detectExtension(res.blob, res.origName);
            const fileName = `${keyPrefix}_${tag}_${sanitizeFileName(projOpt.text, 30)}${det.ext}`;
            let out = localHas ? { type, status: '✅ 已存檔（先前已下載）', path: LOCAL.pdf.get(keyPrefix)[0].path } : null;
            // 地端：任何格式都存（與抓取腳本相同）
            if (needLocal && !DRY.on) {
                try {
                    const folderName = `${sanitizeFileName(bankOpt.code, 10)}_${sanitizeFileName(bankOpt.text, 20)}`;
                    const dir = LOCAL.sub ? await LOCAL.dir.getDirectoryHandle(folderName, { create: true }) : LOCAL.dir;
                    const w = await (await dir.getFileHandle(fileName, { create: true })).createWritable(); await w.write(res.blob); await w.close();
                    const path = (LOCAL.sub ? folderName + '/' : '') + fileName;
                    LOCAL.pdf.set(keyPrefix, [{ dir, name: fileName, path }]); LOCAL.pdfNew++;
                    out = { type, status: `✅ 已存檔${det.isPdf ? '' : `（檔案格式：${det.ext.slice(1).toUpperCase()}）`}`, path };
                } catch (e) { log(`地端說明書存檔失敗：${fileName}（${e.message}）`, '#fde68a'); out = { type, status: `❌ 地端存檔失敗：${e.message}`, path: '' }; }
            }
            // 雲端：只放 PDF
            if (needRemote) {
                if (!det.isPdf) { summary.pdfNo++; log(`說明書不是 PDF（${det.ext}），手機版無法連結：${bankOpt.text}｜${projOpt.text}`, '#fde68a'); return out; }
                const rName = `${keyPrefix}_${tag}_${sanitizeFileName(projOpt.text, 30)}.pdf`;
                if (res.blob.size > 95 * 1048576) { summary.pdfFail++; log(`說明書超過 GitHub 單檔上限：${rName}`, '#fde68a'); return out; }
                if (DRY.on) { summary.pdfOk++; remotePdfPrefix.add(keyPrefix); return out; }
                const blob = await gh(`${REPO}/git/blobs`, { method: 'POST', body: { content: bytesToB64(await res.blob.arrayBuffer()), encoding: 'base64' } });
                pdfEntries.push({ path: `${pdfBase}/${rName}`, mode: '100644', type: 'blob', sha: blob.sha });
                remotePdfPrefix.add(keyPrefix);
                summary.pdfOk++;
            }
            return out;
        }

        // ---------- 地端寫回（網站有沒有變動都要做） ----------
        if (LOCAL.on && !DRY.on) {
            step('⑤ 更新地端資料…');
            try {
                const n = await lSave(a81);
                LOCAL.note = `地端已更新：新增 ${LOCAL.add.size} 筆、移除 ${LOCAL.del.size} 筆、說明書新存 ${LOCAL.pdfNew} 份、刪除 ${LOCAL.pdfDel} 份；「${LOCAL.dir.name}/${L_SNAP_DIR}/${L_SNAP}」共 ${n.toLocaleString()} 筆（主檔「匯入資料」選這個 CSV 即可）`;
                log('💾 ' + LOCAL.note, '#86efac');
                lDownloadFull('txt'); log('📥 已下載「全機構專案利率明細彙整_完整版」TXT（瀏覽器「下載」資料夾）；CSV 需要時按下方按鈕', '#86efac');
            } catch (e) { LOCAL.note = '地端更新失敗：' + e.message; log('❌ ' + LOCAL.note, '#fca5a5'); }
        } else if (LOCAL.on && DRY.on) log(`🧪 試跑：地端會新增 ${LOCAL.add.size} 筆、移除 ${LOCAL.del.size} 筆（未寫入）`);

        // ---------- 6. 組合新的網站資料 ----------
        // ---------- 提前結案（與電腦版 v3.7 相同規則）----------
        // A8.1 顯示已結案、但迄日未到或無迄日的專案，以「第一次看到已結案的統計月份」為結束月份；
        // 每日更新期間的統計月份 = 月報月份的下一個月（下次月報時電腦版會記成同一個月）
        const newEarly = {};
        let earlyAdded = 0, earlyRemoved = 0;
        {
            const tm = D.targetMonth || '';
            const T6 = tm ? (+tm.slice(0, 4)) * 100 + (+tm.slice(5, 7)) : 0;
            const seenNew = T6 % 100 === 12 ? (Math.floor(T6 / 100) + 1) * 100 + 1 : T6 + 1;
            const oldEarly = D.earlyEnd || {};
            groups.forEach((g, k) => {
                const a = a81.get(k);
                if (!a) { if (oldEarly[k]) newEarly[k] = oldEarly[k]; return; }   // A8.1 沒讀到：維持原狀
                if (String(a.closed).trim().toUpperCase() !== 'Y' || !T6) return;
                const last = g.reduce((m, r) => (r[25] > m[25] || (r[25] === m[25] && (r[32] || 0) > (m[32] || 0)) ? r : m), g[0]);
                const e = (!last[18] || last[18] >= 99991231) ? 999912 : Math.floor(last[18] / 100);
                if (e > T6) newEarly[k] = oldEarly[k] ? Math.min(e, oldEarly[k]) : Math.min(e, seenNew);
            });
            Object.keys(newEarly).forEach(k => { if (!oldEarly[k]) { earlyAdded++; const g = groups.get(k); summary.early.push(`${g[0][2]}｜${g[g.length - 1][4]}（結束月份 ${Math.floor(newEarly[k] / 100) - 1911}/${newEarly[k] % 100}）`); } });
            Object.keys(oldEarly).forEach(k => { if (!newEarly[k]) earlyRemoved++; });
        }
        const earlyChanged = (() => { const o = D.earlyEnd || {}, ka = Object.keys(newEarly), kb = Object.keys(o); return ka.length !== kb.length || ka.some(k => newEarly[k] !== o[k]); })();
        if (earlyAdded || earlyRemoved) log(`提前結案：新增 ${earlyAdded}、取消 ${earlyRemoved}`);
        const anyChange = changedGroups.size || summary.delProj.length || earlyChanged;
        if (!anyChange) {
            bar(100);
            step(isStopped ? '⏸ 已停止，沒有新資料' : '✅ 網站已是最新', `檢查了 ${summary.checked} 個專案，沒有新增、調整或刪除。`);
            log('沒有需要更新的資料。', '#86efac');
            finish(false); return;
        }
        step('⑤ 產生新的網站資料…'); bar(92);
        const newRecs = [];
        const used = new Set();
        D.recs.forEach(r => {   // 盡量維持原本順序
            const g = r[0]; if (used.has(g)) return; used.add(g);
            if (groups.has(g)) newRecs.push(...groups.get(g));
        });
        groups.forEach((g, k) => { if (!used.has(k)) newRecs.push(...g); });
        const nd = {}; for (const k in D) nd[k] = D[k];
        nd.recs = newRecs;
        nd.baseSavedAt = D.baseSavedAt || D.savedAt;   // 每月主檔的存檔時間
        nd.savedAt = new Date().toISOString();
        nd.dailyAt = nd.savedAt;
        nd.earlyEnd = newEarly;
        // 月報月份之後的各月新增／調整件數依紀錄重算（月報月份以前維持月報數字）
        try {
            const h = cbcSec.computeHist(newRecs, null, '', {});
            const tmKey = D.targetMonth ? (+D.targetMonth.slice(0, 4) - 1911) * 100 + (+D.targetMonth.slice(5, 7)) : 0;
            const kNum = k => { const p = k.split('/'); return (+p[0]) * 100 + (+p[1]); };
            nd.hist = {}; for (const k in (D.hist || {})) nd.hist[k] = D.hist[k];
            Object.keys(h).forEach(k => { if (kNum(k) > tmKey) { const o = nd.hist[k] || {}; nd.hist[k] = Object.assign({}, o, { n: h[k].n, j: h[k].j, u: h[k].u, d: h[k].d, o: h[k].o }); } });
        } catch (e) { log('統計件數重算略過：' + e.message, '#fde68a'); }
        // 覆核用聯絡人（第二層密碼加密）
        if (CFG.pw2 && D.cbox) {
            try {
                if (D.pwh2 && await sha256Hex(CFG.pw2) !== D.pwh2) throw new Error('第二層密碼與網站不符');
                const ct = await cbcSec.decrypt(D.cbox, CFG.pw2);
                Object.assign(ct, newContacts);
                const keys = new Set(newRecs.map(r => `${r[0]}|${r[33]}`));
                let max = ''; Object.keys(ct).forEach(k => { const t = k.split('|')[1] || ''; if (t > max) max = t; });
                let lim = '';
                if (max) { const d = new Date(+max.slice(0, 4), +max.slice(4, 6) - 1, +max.slice(6, 8)); d.setDate(d.getDate() - CONTACT_DAYS); lim = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; }
                Object.keys(ct).forEach(k => { const t = k.split('|')[1] || ''; if (!keys.has(k) || t.slice(0, 8) < lim) delete ct[k]; });
                nd.cbox = await cbcSec.encrypt(ct, CFG.pw2);
            } catch (e) { log('⚠️ 聯絡人未更新：' + e.message, '#fde68a'); }
        }
        const json = JSON.stringify(Object.assign({}, EMB, { d: nd })).replace(/<\//g, '<\\/').replace(/<!--/g, '<\\!--');
        const html1 = html0.slice(0, da) + json + html0.slice(de);

        const commitMsg = `每日更新 ${startedAt.toLocaleDateString('zh-TW')}：新增 ${summary.newProj.length}、調整 ${summary.adj.length}、刪除 ${summary.delRows.length + summary.delProj.length}、說明書 ${summary.pdfOk}${summary.early.length ? `、提前結案 ${summary.early.length}` : ''}${delPdfPaths.size ? `（刪除 ${delPdfPaths.size} 份）` : ''}`;
        if (DRY.on) {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([html1], { type: 'text/html' }));
            a.download = 'index_試跑結果.html'; document.body.appendChild(a); a.click(); a.remove();
            step('🧪 試跑完成（沒有上傳）', commitMsg); bar(100);
            finish(true); return;
        }

        // ---------- 7. 上傳到 GitHub（說明書＋index.html 一次存入） ----------
        step('⑥ 上傳到 GitHub…');
        const idxBlob = await gh(`${REPO}/git/blobs`, { method: 'POST', body: { content: textToB64(html1), encoding: 'base64' } });
        for (let t = 0; t < 3; t++) {
            const ref = await gh(`${REPO}/git/ref/heads/${encodeURIComponent(BRANCH)}`);
            const parent = await gh(`${REPO}/git/commits/${ref.object.sha}`);
            if (ref.object.sha !== ref0.object.sha) {
                const rt = await gh(`${REPO}/git/trees/${parent.tree.sha}`);
                const n = (rt.tree || []).find(x => x.path === 'index.html');
                if (n && n.sha !== idxNode.sha) throw new Error('剛才有人更新了網站資料（可能是同事同時在跑，或承辦人上傳了月報資料）。請重新按一次書籤。');
            }
            const tree = await gh(`${REPO}/git/trees`, { method: 'POST', body: { base_tree: parent.tree.sha, tree: pdfEntries.concat(Array.from(delPdfPaths).map(p => ({ path: p, mode: '100644', type: 'blob', sha: null }))).concat([{ path: 'index.html', mode: '100644', type: 'blob', sha: idxBlob.sha }]) } });
            const cm = await gh(`${REPO}/git/commits`, { method: 'POST', body: { message: commitMsg, tree: tree.sha, parents: [ref.object.sha] } });
            try { await gh(`${REPO}/git/refs/heads/${encodeURIComponent(BRANCH)}`, { method: 'PATCH', body: { sha: cm.sha, force: false } }); break; }
            catch (e) { if (e.status === 422 && t < 2) { await sleep(2000); continue; } throw e; }
        }
        bar(100);
        step(sessionExpired ? '⚠️ 系統中途登出，已把抓到的部分更新上去' : isStopped ? '⏸ 已停止，已把抓到的部分更新上去' : '✅ 手機版已更新完成', commitMsg + '。網站約 1～3 分鐘後生效。');
        finish(true);
    } catch (e) {
        if (e.message === 'STOPPED') step('⏸ 已停止，沒有更新', '');
        else if (e.message === 'SESSION_EXPIRED') step('⚠️ 系統已登出或連線逾時', '請重新登入後再按一次書籤，這次沒有更新任何資料。');
        else { step('❌ 發生錯誤，這次沒有更新', e.message); log('錯誤：' + (e.stack || e.message), '#fca5a5'); }
        finish(false);
    }

    function finish(updated) {
        clearInterval(keepAlive);
        btnsEl.innerHTML = '';
        const L = [];
        if (summary.newProj.length) L.push(`🆕 新增專案 ${summary.newProj.length} 件`, ...summary.newProj.map(x => '  ' + x));
        if (summary.adj.length) L.push(`✏️ 調整 ${summary.adj.length} 筆`, ...summary.adj.map(x => '  ' + x));
        if (summary.delRows.length || summary.delProj.length) L.push(`🗑️ 系統已刪除：專案 ${summary.delProj.length} 個、歷程 ${summary.delRows.length} 筆`, ...summary.delProj.map(x => '  ' + x), ...summary.delRows.map(x => '  ' + x));
        if (summary.early.length) L.push(`🏁 提前結案 ${summary.early.length} 件`, ...summary.early.map(x => '  ' + x));
        L.push(`📄 說明書：新傳 ${summary.pdfOk}、無檔案 ${summary.pdfNo}、失敗 ${summary.pdfFail}`);
        if (LOCAL.note) L.push(`💾 ${LOCAL.note}`);
        if (summary.fail.length) L.push(`⚠️ 未完成 ${summary.fail.length} 項（下次會再試）`, ...summary.fail.map(x => '  ' + x));
        L.forEach(x => log(x, /^⚠️|失敗/.test(x) ? '#fde68a' : null));
        if (!LOCAL.all && !DRY.on) log('💡 想要「全機構專案利率明細彙整_完整版」檔案，請在開始畫面勾選「同時更新地端資料」。', '#93c5fd');
        if (updated && !DRY.on) addBtn('📱 開啟手機版網站', '#2563eb', () => window.open(SITE, '_blank'));
        if (LOCAL.all) { addBtn('📊 下載完整版 CSV（已合併）', '#10b981', () => lDownloadFull('csv')); addBtn('📥 下載完整版 TXT（已合併）', '#3b82f6', () => lDownloadFull('txt')); }
        if (NEWROWS.length) addBtn(`🆕 只下載本次新抓的部分（${NEWROWS.length} 筆，TXT＋CSV）`, '#0891b2', lDownloadNew);
        addBtn('📝 下載這次的紀錄', '#475569', () => {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob(['﻿' + `手機版每日更新紀錄　${startedAt.toLocaleString('zh-TW', { hour12: false })}\r\n${stepEl.textContent}\r\n${subEl.textContent}\r\n\r\n` + logLines.join('\r\n')], { type: 'text/plain;charset=utf-8' }));
            a.download = `每日更新紀錄_${startedAt.toISOString().slice(0, 10)}.txt`; document.body.appendChild(a); a.click(); a.remove();
        });
        addBtn('✖ 關閉', '#334155', () => panel.remove());
        if (LOCAL.on && LOCAL.dir && !DRY.on) {
            const p2 = n => String(n).padStart(2, '0'), d = startedAt;
            lWriteFile(L_LOGDIR, `每日更新紀錄_${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}.txt`,
                '\uFEFF' + `手機版每日更新紀錄　${startedAt.toLocaleString('zh-TW', { hour12: false })}\r\n${stepEl.textContent}\r\n${subEl.textContent}\r\n\r\n` + logLines.join('\r\n')).catch(e => console.warn('執行紀錄寫入失敗', e));
        }
    }

    } finally {
        window.__cbcDailyRunning = false;
    }
})();
