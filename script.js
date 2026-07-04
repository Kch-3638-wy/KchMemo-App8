document.addEventListener('DOMContentLoaded', () => {

/* ================= データ ================= */
let memos = JSON.parse(localStorage.getItem('memos')) || [];
let categories = JSON.parse(localStorage.getItem('categories')) || ["未分類","仕事","プライベート","アイデア"];
let trash = JSON.parse(localStorage.getItem('trash')) || [];
let ankiScores = JSON.parse(localStorage.getItem('ankiScores')) || {};

let currentMemoId = null;
let isAnkiMode = false;
let isDirty = false;
let saveTimer = null;

// テスト用
let testWords = [];
let testQueue = [];
let testCurrent = 0;
let testOkCount = 0;
let testNgWords = [];

/* ================= IndexedDB ================= */
let db = null;
const DB_NAME    = 'MemoAppDB';
const DB_VERSION = 2;
const STORE_NAME = 'images';

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const d = e.target.result;
            if (!d.objectStoreNames.contains(STORE_NAME)) {
                const store = d.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
                store.createIndex('memoId', 'memoId', { unique: false });
            }
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror   = (e) => reject(e.target.error);
    });
}

function dbAddImage(memoId, blob, fileName) {
    return new Promise(async (resolve, reject) => {
        const existing = await dbGetImages(memoId).catch(() => []);
        const maxOrder = existing.reduce((m, i) => Math.max(m, i.sortOrder || 0), -1);
        const tx    = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req   = store.add({ memoId, blob, fileName, createdAt: Date.now(), sortOrder: maxOrder + 1, size: 'medium' });
        req.onsuccess = () => resolve(req.result);
        req.onerror   = () => reject(req.error);
    });
}

function dbUpdateImage(id, updates) {
    return new Promise((resolve, reject) => {
        const tx    = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(id);
        getReq.onsuccess = () => {
            const record = { ...getReq.result, ...updates };
            const putReq = store.put(record);
            putReq.onsuccess = () => resolve();
            putReq.onerror   = () => reject(putReq.error);
        };
        getReq.onerror = () => reject(getReq.error);
    });
}

function dbGetImages(memoId) {
    return new Promise((resolve, reject) => {
        const tx    = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const index = store.index('memoId');
        const req   = index.getAll(memoId);
        req.onsuccess = () => resolve(req.result);
        req.onerror   = () => reject(req.error);
    });
}

function dbDeleteImage(id) {
    return new Promise((resolve, reject) => {
        const tx    = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req   = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror   = () => reject(req.error);
    });
}

function dbDeleteImagesByMemoId(memoId) {
    return new Promise(async (resolve) => {
        const images = await dbGetImages(memoId);
        await Promise.all(images.map(img => dbDeleteImage(img.id)));
        resolve();
    });
}

/* ================= 要素 ================= */
const memoList       = document.getElementById('memoList');
const newMemoBtn     = document.getElementById('newMemoBtn');
const memoTitle      = document.getElementById('memoTitle');
const memoBody       = document.getElementById('memoBody');
const searchInput    = document.getElementById('searchInput');
const themeSelect    = document.getElementById('themeSelect');
const sortSelect     = document.getElementById('sortSelect');
const categoryFilter = document.getElementById('categoryFilter');
const memoCategory   = document.getElementById('memoCategory');
const charCounter    = document.getElementById('charCounter');

const ankiModeBtn  = document.getElementById('ankiModeBtn');
const ankiPreview  = document.getElementById('ankiPreview');
const wrapAnkiBtn  = document.getElementById('wrapAnkiBtn');
const ankiTestBtn   = document.getElementById('ankiTestBtn');
const nigateTestBtn = document.getElementById('nigateTestBtn');
const testMenuBtn   = document.getElementById('testMenuBtn');
const otherMenuBtn  = document.getElementById('otherMenuBtn');
const ruledLineBtn  = document.getElementById('ruledLineBtn');
const addImageBtn   = document.getElementById('addImageBtn');
const imageFileInput = document.getElementById('imageFileInput');
const imageArea     = document.getElementById('imageArea');
const imageOverlay  = document.getElementById('imageOverlay');
const imageOverlayImg = document.getElementById('imageOverlayImg');
const saveIndicator = document.getElementById('saveIndicator');

const manageCatsBtn = document.getElementById('manageCatsBtn');
const customModal   = document.getElementById('customModal');
const closeModalBtn = document.getElementById('closeModalBtn');
const newCatInput   = document.getElementById('newCatInput');
const addCatBtn     = document.getElementById('addCatBtn');
const modalCatList  = document.getElementById('modalCatList');

const fontSizeSlider = document.getElementById('fontSizeSlider');

const helpBtn      = document.getElementById('helpBtn');
const helpModal    = document.getElementById('helpModal');
const closeHelpBtn = document.getElementById('closeHelpBtn');

const historyBtn      = document.getElementById('historyBtn');
const historyModal    = document.getElementById('historyModal');
const historyList     = document.getElementById('historyList');
const closeHistoryBtn = document.getElementById('closeHistoryBtn');

const trashBtn      = document.getElementById('trashBtn');
const trashModal    = document.getElementById('trashModal');
const closeTrashBtn = document.getElementById('closeTrashBtn');
const trashList     = document.getElementById('trashList');

const saveToast = document.getElementById('saveToast');

// テストモーダル要素
const ankiTestModal  = document.getElementById('ankiTestModal');
const closeTestBtn   = document.getElementById('closeTestBtn');
const testScoreBar   = document.getElementById('testScoreBar');
const testProgress   = document.getElementById('testProgress');
const testCard       = document.getElementById('testCard');
const testContext    = document.getElementById('testContext');
const testQuestion   = document.getElementById('testQuestion');
const testAnswer     = document.getElementById('testAnswer');
const testRevealBtn  = document.getElementById('testRevealBtn');
const testJudgeArea  = document.getElementById('testJudgeArea');
const testOkBtn      = document.getElementById('testOkBtn');
const testNgBtn      = document.getElementById('testNgBtn');
const testResult     = document.getElementById('testResult');
const testResultText = document.getElementById('testResultText');
const testMissedList = document.getElementById('testMissedList');
const testRetryBtn   = document.getElementById('testRetryBtn');

/* ================= 初期化 ================= */
document.querySelectorAll('.modal-overlay').forEach(m => {
    m.classList.remove('active');
});

openDB().then(database => {
    db = database;
    init();
}).catch(err => {
    console.error('IndexedDB初期化失敗:', err);
    init();
});

function init() {
    updateCategoryDropdowns();
    renderMemoList();

    const savedTheme = localStorage.getItem('theme') || 'light';
    applyTheme(savedTheme);
    themeSelect.value = savedTheme;

    const savedSize = localStorage.getItem('fontSize') || 16;
    document.documentElement.style.setProperty('--editor-font-size', savedSize + 'px');
    if (fontSizeSlider) fontSizeSlider.value = savedSize;

    searchInput.oninput  = () => renderMemoList(searchInput.value);
    sortSelect.onchange  = () => renderMemoList(searchInput.value);
    categoryFilter.onchange = () => renderMemoList(searchInput.value);

    if (memos.length) selectMemo(memos[0].id);
}

/* ================= カテゴリ ================= */
function updateCategoryDropdowns() {
    categoryFilter.innerHTML = '<option value="all">すべて表示</option>';
    memoCategory.innerHTML = '';
    categories.forEach(cat => {
        categoryFilter.innerHTML += `<option value="${cat}">${cat}</option>`;
        memoCategory.innerHTML   += `<option value="${cat}">${cat}</option>`;
    });
}

/* ================= 文字数カウント ================= */
function updateChar() {
    if (!charCounter) return;
    charCounter.textContent = (memoBody ? memoBody.value.length : 0) + ' 文字';
}

/* ================= 正解率ユーティリティ ================= */
function saveScores() {
    localStorage.setItem('ankiScores', JSON.stringify(ankiScores));
}

function getScoreLabel(id) {
    const s = ankiScores[id];
    if (!s || s.total === 0) return null;
    const rate = s.ok / s.total;
    if (rate >= 0.8)  return { cls: 'good', text: `${Math.round(rate*100)}%` };
    if (rate >= 0.5)  return { cls: 'mid',  text: `${Math.round(rate*100)}%` };
    return             { cls: 'bad',  text: `${Math.round(rate*100)}%` };
}

/* ================= メモリスト ================= */
newMemoBtn.onclick = () => {
    const m = {
        id: Date.now(),
        updatedAt: Date.now(),
        title: "無題のメモ",
        body: "",
        category: "未分類",
        date: new Date().toLocaleString()
    };
    memos.unshift(m);
    save(false);
    renderMemoList();
    selectMemo(m.id);
};

function renderMemoList(filter = "") {
    memoList.innerHTML = "";

    let list = memos.filter(m =>
        m.title.includes(filter) || m.body.includes(filter)
    );

    if (categoryFilter.value !== "all") {
        list = list.filter(m => m.category === categoryFilter.value);
    }

    const sort = sortSelect.value;
    if (sort === "updated") {
        list.sort((a, b) => b.updatedAt - a.updatedAt);
    } else if (sort === "created") {
        list.sort((a, b) => b.id - a.id);
    } else if (sort === "title") {
        list.sort((a, b) => a.title.localeCompare(b.title, 'ja'));
    }

    list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));

    list.forEach(m => {
        const div = document.createElement('div');
        div.className = "memo-item";
        div.dataset.id = m.id;
        if (m.id === currentMemoId) div.classList.add("active");
        if (m.pinned) div.classList.add("pinned-item");

        const scoreLabel = getScoreLabel(m.id);
        const badgeHtml = scoreLabel
            ? `<span class="anki-score-badge ${scoreLabel.cls}">${scoreLabel.text}</span>`
            : '';

        const hasAnki = /\[\[.+?\]\]/.test(m.body);
        const ankiMark = hasAnki && !scoreLabel
            ? `<span class="anki-score-badge none">暗記あり</span>`
            : '';

        div.innerHTML = `
            <div class="memo-item-title">${m.pinned ? '<span class="pin-mark">📌</span>' : ''}<span class="memo-item-title-text">${m.title}</span>${badgeHtml}${ankiMark}</div>
            <div class="memo-item-category">[${m.category}]</div>
            <div class="memo-item-date">${m.date}</div>
            <button class="pin-btn${m.pinned ? ' pinned' : ''}" aria-label="ピン止め">📌</button>
            <button class="delete-btn" aria-label="削除">×</button>
        `;

        div.addEventListener('click', () => selectMemo(m.id));

        div.querySelector('.pin-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            m.pinned = !m.pinned;
            save(false);
            renderMemoList(searchInput.value);
        });

        div.querySelector('.delete-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();

            trash.unshift(m);
            saveTrash();
            memos = memos.filter(x => x.id !== m.id);

            if (currentMemoId === m.id) {
                currentMemoId = null;
                memoTitle.value = '';
                memoBody.value  = '';
                memoTitle.disabled    = true;
                memoBody.disabled     = true;
                memoCategory.disabled = true;
                ankiModeBtn.disabled  = true;
                wrapAnkiBtn.disabled  = true;
                ankiTestBtn.disabled  = true;
                nigateTestBtn.disabled = true;
                if (testMenuBtn)  testMenuBtn.disabled  = true;
                if (otherMenuBtn) otherMenuBtn.disabled = true;
                ruledLineBtn.disabled = true;
                addImageBtn.disabled  = true;
                if (historyBtn) historyBtn.disabled = true;
                memoBody.classList.remove('ruled');
                ruledLineBtn.classList.remove('active');
                clearImageArea();
                updateChar();
            }

            save(false);
            renderMemoList(searchInput.value);
        });

        memoList.appendChild(div);
    });
}

function updateMemoListItemQuick(m) {
    const item = memoList.querySelector(`.memo-item[data-id="${m.id}"]`);
    if (!item) return;
    const titleText = item.querySelector('.memo-item-title-text');
    const dateEl    = item.querySelector('.memo-item-date');
    if (titleText) titleText.textContent = m.title;
    if (dateEl)    dateEl.textContent    = m.date;
}

function selectMemo(id) {
    if (isDirty) { showToast(); isDirty = false; }

    currentMemoId = id;
    const m = memos.find(x => x.id === id);
    if (!m) return;

    memoTitle.value    = m.title;
    memoBody.value     = m.body;
    memoCategory.value = m.category;

    memoTitle.disabled    = false;
    memoBody.disabled     = false;
    memoCategory.disabled = false;
    ankiModeBtn.disabled  = false;
    wrapAnkiBtn.disabled  = false;
    ankiTestBtn.disabled  = false;
    nigateTestBtn.disabled = false;
    if (testMenuBtn)  testMenuBtn.disabled  = false;
    if (otherMenuBtn) otherMenuBtn.disabled = false;
    ruledLineBtn.disabled = false;
    addImageBtn.disabled  = false;
    if (historyBtn) historyBtn.disabled = false;

    const isRuled = !!m.ruled;
    memoBody.classList.toggle('ruled', isRuled);
    ruledLineBtn.classList.toggle('active', isRuled);

    const fontSize = m.fontSize || localStorage.getItem('fontSize') || 16;
    document.documentElement.style.setProperty('--editor-font-size', fontSize + 'px');
    if (fontSizeSlider) fontSizeSlider.value = fontSize;

    updateChar();
    renderMemoList(searchInput.value);
    renderImageArea(id);

    if (isAnkiMode) updateAnkiPreview();
}

/* ================= 入力 ================= */
[memoTitle, memoBody].forEach(el => {
    el.oninput = () => {
        const m = memos.find(x => x.id === currentMemoId);
        if (!m) return;

        m.title     = memoTitle.value;
        m.body      = memoBody.value;
        m.updatedAt = Date.now();
        m.date      = new Date().toLocaleString();
        isDirty     = true;

        updateChar();
        triggerAutoSave();
        updateMemoListItemQuick(m);

        if (isAnkiMode) updateAnkiPreview();
    };
});

memoCategory.onchange = () => {
    const m = memos.find(x => x.id === currentMemoId);
    if (!m) return;
    m.category = memoCategory.value;
    save(false);
    renderMemoList(searchInput.value);
};

/* ================= 保存 ================= */
function save(show = true) {
    localStorage.setItem('memos', JSON.stringify(memos));
    if (show) showToast();
}

function saveTrash() {
    localStorage.setItem('trash', JSON.stringify(trash));
}

/* ================= 自動保存 ================= */
function triggerAutoSave() {
    if (!saveIndicator) return;
    saveIndicator.textContent = '保存中...';
    saveIndicator.className   = 'save-indicator saving';

    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        const m = memos.find(x => x.id === currentMemoId);
        saveSnapshot(m); // 変更履歴スナップショット
        save(false);
        renderMemoList(searchInput.value);
        saveIndicator.textContent = '保存済み ✓';
        saveIndicator.className   = 'save-indicator saved';
        setTimeout(() => {
            saveIndicator.textContent = '';
            saveIndicator.className   = 'save-indicator';
        }, 2000);
    }, 800);
}

/* ================= 変更履歴 ================= */
const MAX_HISTORY = 20;

function saveSnapshot(m) {
    if (!m) return;
    if (!m.history) m.history = [];
    const last = m.history[m.history.length - 1];
    if (last && last.title === m.title && last.body === m.body) return;
    m.history.push({ title: m.title, body: m.body, savedAt: Date.now() });
    if (m.history.length > MAX_HISTORY) m.history = m.history.slice(-MAX_HISTORY);
}

function renderHistoryModal() {
    const m = memos.find(x => x.id === currentMemoId);
    if (!historyList) return;
    if (!m || !m.history || m.history.length === 0) {
        historyList.innerHTML = '<p style="text-align:center;opacity:0.6;padding:20px 0;">まだ履歴がありません</p>';
        return;
    }
    historyList.innerHTML = '';
    [...m.history].reverse().forEach(snap => {
        const div     = document.createElement('div');
        div.className = 'history-item';
        const date    = new Date(snap.savedAt).toLocaleString('ja-JP');
        const preview = (snap.body || '').slice(0, 60).replace(/\n/g, ' ') || '（空）';
        div.innerHTML = `
            <div class="history-item-info">
                <div class="history-item-date">${date}</div>
                <div class="history-item-preview">${preview}${snap.body.length > 60 ? '…' : ''}</div>
            </div>
            <button class="history-restore-btn">復元</button>
        `;
        div.querySelector('.history-restore-btn').addEventListener('click', () => {
            if (!confirm(`この時点の内容に戻しますか？\n（${date}）`)) return;
            m.title = snap.title; m.body = snap.body;
            m.updatedAt = Date.now(); m.date = new Date().toLocaleString();
            memoTitle.value = m.title; memoBody.value = m.body;
            updateChar(); save(false); renderMemoList(searchInput.value);
            if (isAnkiMode) updateAnkiPreview();
            historyModal.classList.remove('active');
            showToast('履歴から復元しました');
        });
        historyList.appendChild(div);
    });
}

if (historyBtn) historyBtn.addEventListener('click', () => { renderHistoryModal(); historyModal.classList.add('active'); });
if (closeHistoryBtn) closeHistoryBtn.addEventListener('click', () => historyModal.classList.remove('active'));
if (historyModal) historyModal.addEventListener('click', e => { if (e.target === historyModal) historyModal.classList.remove('active'); });

/* ================= トースト ================= */
function showToast(msg = '保存しました') {
    if (!saveToast) return;
    saveToast.textContent = msg;
    saveToast.classList.add('show');
    setTimeout(() => saveToast.classList.remove('show'), 1500);
}

/* ================= 画像 ================= */
addImageBtn.addEventListener('click', () => {
    imageFileInput.value = '';
    imageFileInput.click();
});

imageFileInput.addEventListener('change', async () => {
    if (!db || !currentMemoId) return;
    const files = Array.from(imageFileInput.files);
    if (!files.length) return;

    for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        try {
            await dbAddImage(currentMemoId, file, file.name);
        } catch (e) {
            console.error('画像保存失敗:', e);
            showToast('画像の保存に失敗しました');
        }
    }
    renderImageArea(currentMemoId);
});

let activeImageUrls = [];

function clearImageArea() {
    activeImageUrls.forEach(u => URL.revokeObjectURL(u));
    activeImageUrls = [];
    imageArea.innerHTML = '';
}

async function renderImageArea(memoId) {
    clearImageArea();
    if (!db || !memoId) return;

    let images;
    try {
        images = await dbGetImages(memoId);
    } catch (e) {
        console.error('画像読み込み失敗:', e);
        return;
    }

    images.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));

    images.forEach(img => {
        const url = URL.createObjectURL(img.blob);
        activeImageUrls.push(url);
        const wrapper = document.createElement('div');
        wrapper.className  = 'image-wrapper';
        wrapper.dataset.id = img.id;
        wrapper.draggable  = true;
        applyImageSize(wrapper, img.size || 'medium');

        const imgEl = document.createElement('img');
        imgEl.src = url;
        imgEl.alt = img.fileName;
        imgEl.addEventListener('click', () => {
            imageOverlayImg.src = url;
            imageOverlay.classList.add('active');
        });

        const delBtn = document.createElement('button');
        delBtn.className   = 'image-delete-btn';
        delBtn.textContent = '×';
        delBtn.title       = '削除';
        delBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            await dbDeleteImage(img.id);
            renderImageArea(memoId);
        });

        const menuBtn = document.createElement('button');
        menuBtn.className   = 'image-menu-btn';
        menuBtn.textContent = '⋯';
        menuBtn.title       = 'サイズ変更';
        menuBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            document.querySelectorAll('.image-size-menu').forEach(m => m.remove());

            const menu = document.createElement('div');
            menu.className = 'image-size-menu';
            menu.innerHTML = `
                <button data-size="small">小</button>
                <button data-size="medium">中</button>
                <button data-size="large">大</button>
            `;
            menu.querySelectorAll('button').forEach(btn => {
                if (btn.dataset.size === (img.size || 'medium')) btn.classList.add('active');
                btn.addEventListener('click', async (ev) => {
                    ev.stopPropagation();
                    const newSize = btn.dataset.size;
                    img.size = newSize;
                    await dbUpdateImage(img.id, { size: newSize });
                    applyImageSize(wrapper, newSize);
                    menu.remove();
                });
            });
            wrapper.appendChild(menu);
            setTimeout(() => {
                document.addEventListener('click', () => menu.remove(), { once: true });
            }, 0);
        });

        wrapper.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/plain', String(img.id));
            wrapper.classList.add('dragging');
        });
        wrapper.addEventListener('dragend', () => {
            wrapper.classList.remove('dragging');
            document.querySelectorAll('.image-wrapper').forEach(w => w.classList.remove('drag-over'));
        });
        wrapper.addEventListener('dragover', (e) => {
            e.preventDefault();
            wrapper.classList.add('drag-over');
        });
        wrapper.addEventListener('dragleave', () => {
            wrapper.classList.remove('drag-over');
        });
        wrapper.addEventListener('drop', async (e) => {
            e.preventDefault();
            wrapper.classList.remove('drag-over');
            const draggedId = Number(e.dataTransfer.getData('text/plain'));
            const targetId  = img.id;
            if (draggedId === targetId) return;

            const draggedEl = imageArea.querySelector(`[data-id="${draggedId}"]`);
            if (!draggedEl) return;
            imageArea.insertBefore(draggedEl, wrapper);

            const newOrder = Array.from(imageArea.querySelectorAll('.image-wrapper'))
                .map((w, i) => ({ id: Number(w.dataset.id), sortOrder: i }));
            await Promise.all(newOrder.map(o => dbUpdateImage(o.id, { sortOrder: o.sortOrder })));
        });

        wrapper.appendChild(imgEl);
        wrapper.appendChild(menuBtn);
        wrapper.appendChild(delBtn);
        imageArea.appendChild(wrapper);
    });
}

function applyImageSize(wrapper, size) {
    wrapper.classList.remove('img-small', 'img-medium', 'img-large');
    wrapper.classList.add(`img-${size}`);
}

imageOverlay.addEventListener('click', () => {
    imageOverlay.classList.remove('active');
    imageOverlayImg.src = '';
});

/* ================= 罫線 ================= */
ruledLineBtn.addEventListener('click', () => {
    const m = memos.find(x => x.id === currentMemoId);
    if (!m) return;

    m.ruled = !m.ruled;
    memoBody.classList.toggle('ruled', m.ruled);
    ruledLineBtn.classList.toggle('active', m.ruled);
    save(false);
});

/* ================= 暗記モード ================= */
ankiModeBtn.addEventListener('click', () => {
    isAnkiMode = !isAnkiMode;
    ankiModeBtn.classList.toggle('active', isAnkiMode);

    if (isAnkiMode) {
        memoBody.hidden    = true;
        ankiPreview.hidden = false;
        updateAnkiPreview();
    } else {
        memoBody.hidden    = false;
        ankiPreview.hidden = true;
    }
});

wrapAnkiBtn.addEventListener('click', () => {
    const start    = memoBody.selectionStart;
    const end      = memoBody.selectionEnd;
    const selected = memoBody.value.substring(start, end);
    if (!selected) {
        showToast('暗記したい単語を選択してください。');
        return;
    }

    memoBody.value =
        memoBody.value.substring(0, start) +
        '[[' + selected + ']]' +
        memoBody.value.substring(end);

    memoBody.dispatchEvent(new Event('input'));
});

function escapeHtml(str) {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function updateAnkiPreview() {
    const m = memos.find(x => x.id === currentMemoId);
    if (!m) return;

    const html = escapeHtml(m.body)
        .replace(/\n/g, '<br>')
        .replace(/\[\[(.+?)\]\]/g, (_, word) =>
            `<span class="anki-word">${word}</span>`
        );

    ankiPreview.innerHTML = html;

    ankiPreview.querySelectorAll('.anki-word').forEach(el => {
        el.addEventListener('click', () => el.classList.toggle('revealed'));
    });
}

/* ================= 暗記テスト ================= */

function extractAnkiWords(body) {
    const results = [];
    const regex = /\[\[(.+?)\]\]/g;
    let match;
    while ((match = regex.exec(body)) !== null) {
        const word = match[1];
        const before = body.slice(0, match.index)
            .replace(/\[\[(.+?)\]\]/g, '$1');
        const after  = body.slice(match.index + match[0].length)
            .replace(/\[\[(.+?)\]\]/g, '$1');
        results.push({ word, before, after });
    }
    return results;
}

function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

ankiTestBtn.addEventListener('click', () => {
    const m = memos.find(x => x.id === currentMemoId);
    if (!m) return;

    testWords = extractAnkiWords(m.body);
    if (testWords.length === 0) {
        alert('このメモに暗記単語（[[単語]]）がありません。');
        return;
    }

    startTest(testWords);
    ankiTestModal.classList.add('active');
});

// 苦手テスト：一度でも✗がついた単語だけ出題
if (nigateTestBtn) {
    nigateTestBtn.addEventListener('click', () => {
        const m = memos.find(x => x.id === currentMemoId);
        if (!m) return;

        const allWords    = extractAnkiWords(m.body);
        const nigateWords = allWords.filter(item => {
            const s = ankiScores[`${currentMemoId}::${item.word}`];
            return s && s.ng > 0;
        });

        if (nigateWords.length === 0) {
            showToast('まだ苦手な単語がありません（テストで✗をつけると追加されます）');
            return;
        }

        testWords = nigateWords;
        startTest(testWords);
        ankiTestModal.classList.add('active');
    });
}

function startTest(words) {
    testQueue    = shuffle([...Array(words.length).keys()]);
    testCurrent  = 0;
    testOkCount  = 0;
    testNgWords  = [];

    testCard.hidden   = false;
    testResult.hidden = true;
    showTestQuestion();
}

function showTestQuestion() {
    if (testCurrent >= testQueue.length) {
        showTestResult();
        return;
    }

    const idx  = testQueue[testCurrent];
    const item = testWords[idx];
    const qNum = testCurrent + 1;
    const badge = `<span class="blank-num">${qNum}</span>`;

    const toHtml = str => escapeHtml(str).replace(/\n/g, '<br>');
    testContext.innerHTML  = toHtml(item.before) + badge + toHtml(item.after);
    testQuestion.innerHTML = badge;
    testAnswer.textContent = item.word;
    testAnswer.hidden      = true;
    testRevealBtn.hidden   = false;
    testJudgeArea.hidden   = true;

    // DOMが描画された後、バッジ位置にスクロール
    requestAnimationFrame(() => {
        const scrollEl = document.getElementById('testContextScroll');
        const badgeEl  = scrollEl ? scrollEl.querySelector('.blank-num') : null;
        if (!scrollEl || !badgeEl) return;
        const oneChar = parseFloat(getComputedStyle(testContext).fontSize);
        // ★ご指定いただいた、もう1行分（oneChar * 2）余裕を持たせる計算式に修正しました
        const offset = badgeEl.offsetTop - scrollEl.clientHeight / 4 - (oneChar * 2);
        scrollEl.scrollTop = Math.max(0, offset);
    });

    const pct = Math.round((testCurrent / testQueue.length) * 100);
    testProgress.style.width = pct + '%';
    testScoreBar.title = `${testCurrent} / ${testQueue.length}`;
}

testRevealBtn.addEventListener('click', () => {
    testAnswer.hidden    = false;
    testRevealBtn.hidden = true;
    testJudgeArea.hidden = false;
});

testOkBtn.addEventListener('click', () => {
    const word = testWords[testQueue[testCurrent]].word;
    testOkCount++;
    testCurrent++;
    recordScore(currentMemoId, word, true);
    showTestQuestion();
});

testNgBtn.addEventListener('click', () => {
    const word = testWords[testQueue[testCurrent]].word;
    testNgWords.push(testWords[testQueue[testCurrent]]);
    testCurrent++;
    recordScore(currentMemoId, word, false);
    showTestQuestion();
});

function recordScore(memoId, word, isOk) {
    // メモ単位のスコア（既存：一覧バッジ用）
    if (!ankiScores[memoId]) ankiScores[memoId] = { ok: 0, total: 0 };
    ankiScores[memoId].total++;
    if (isOk) ankiScores[memoId].ok++;

    // 単語単位のスコア（苦手テスト判定用）
    const wordKey = `${memoId}::${word}`;
    if (!ankiScores[wordKey]) ankiScores[wordKey] = { ok: 0, ng: 0 };
    if (isOk) ankiScores[wordKey].ok++;
    else       ankiScores[wordKey].ng++;

    saveScores();
    renderMemoList(searchInput.value);
}

function showTestResult() {
    testCard.hidden   = true;
    testResult.hidden = false;
    testProgress.style.width = '100%';

    const total = testQueue.length;
    const rate  = Math.round((testOkCount / total) * 100);
    testResultText.textContent = `結果：${testOkCount} / ${total} 正解（${rate}%）`;

    testMissedList.innerHTML = '';
    if (testNgWords.length > 0) {
        const label = document.createElement('p');
        label.style.cssText = 'font-size:0.85em;opacity:0.7;margin:8px 0 4px;text-align:left;';
        label.textContent   = '再確認リスト：';
        testMissedList.appendChild(label);

        testNgWords.forEach(item => {
            const div = document.createElement('div');
            div.className = 'test-missed-item';
            div.innerHTML = `<span>${item.word}</span>`;
            testMissedList.appendChild(div);
        });
    }
}

testRetryBtn.addEventListener('click', () => {
    startTest(testWords);
});

closeTestBtn.addEventListener('click', () => {
    ankiTestModal.classList.remove('active');
});

ankiTestModal.addEventListener('click', (e) => {
    if (e.target === ankiTestModal) ankiTestModal.classList.remove('active');
});

/* ================= カテゴリモーダル ================= */
manageCatsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    renderModalCats();
    customModal.classList.add('active');
});

closeModalBtn.onclick = () => customModal.classList.remove('active');
customModal.onclick = (e) => { if (e.target === customModal) customModal.classList.remove('active'); };

function renderModalCats() {
    modalCatList.innerHTML = '';
    categories.forEach(cat => {
        const div = document.createElement('div');
        div.className = 'modal-cat-item';
        div.innerHTML = `<span>${cat}</span>`;
        if (cat !== "未分類") {
            const btn = document.createElement('button');
            btn.textContent = "削除";
            btn.onclick = () => deleteCategory(cat);
            div.appendChild(btn);
        }
        modalCatList.appendChild(div);
    });
}

addCatBtn.onclick = () => {
    const name = newCatInput.value.trim();
    if (!name || categories.includes(name)) return;
    categories.push(name);
    localStorage.setItem('categories', JSON.stringify(categories));
    newCatInput.value = "";
    updateCategoryDropdowns();
    renderModalCats();
};

function deleteCategory(name) {
    categories = categories.filter(c => c !== name);
    localStorage.setItem('categories', JSON.stringify(categories));
    memos.forEach(m => { if (m.category === name) m.category = "未分類"; });
    save(false);
    updateCategoryDropdowns();
    renderModalCats();
    renderMemoList();
}

/* ================= ヘッダードロップダウン ================= */
function setupHeaderDropdown(toggleBtn, menuEl) {
    if (!toggleBtn || !menuEl) return;
    toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = menuEl.classList.contains('open');
        document.querySelectorAll('.header-dropdown-menu').forEach(m => m.classList.remove('open'));
        if (!isOpen) {
            // position:fixed のためボタンの画面座標を基準に配置
            const r = toggleBtn.getBoundingClientRect();
            menuEl.style.top  = (r.bottom + 6) + 'px';
            menuEl.style.left = r.left + 'px';
            menuEl.classList.add('open');
        }
    });
}

setupHeaderDropdown(
    document.getElementById('testMenuBtn'),
    document.getElementById('testDropdownMenu')
);
setupHeaderDropdown(
    document.getElementById('otherMenuBtn'),
    document.getElementById('otherDropdownMenu')
);

// メニュー内ボタンを押したら閉じる
document.querySelectorAll('.header-dropdown-menu button').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.header-dropdown-menu').forEach(m => m.classList.remove('open'));
    });
});

// 外側クリックで閉じる
document.addEventListener('click', () => {
    document.querySelectorAll('.header-dropdown-menu').forEach(m => m.classList.remove('open'));
});

/* ================= ヘルプ ================= */
if (helpBtn && helpModal && closeHelpBtn) {
    helpBtn.onclick      = () => helpModal.classList.add('active');
    closeHelpBtn.onclick = () => helpModal.classList.remove('active');
    helpModal.onclick    = (e) => { if (e.target === helpModal) helpModal.classList.remove('active'); };
}

/* ================= ゴミ箱 ================= */
if (trashBtn && trashModal && closeTrashBtn) {
    trashBtn.onclick      = () => { renderTrash(); trashModal.classList.add('active'); };
    closeTrashBtn.onclick = () => trashModal.classList.remove('active');
    trashModal.onclick    = (e) => { if (e.target === trashModal) trashModal.classList.remove('active'); };
}

function renderTrash() {
    trashList.innerHTML = "";
    if (trash.length === 0) {
        trashList.innerHTML = '<p style="text-align:center;opacity:0.6;">ゴミ箱は空です</p>';
        return;
    }
    trash.forEach((m, index) => {
        const div = document.createElement('div');
        div.className = "modal-cat-item";
        div.innerHTML = `<span>${m.title}</span>`;

        const restoreBtn = document.createElement('button');
        restoreBtn.textContent = "復元";
        restoreBtn.classList.add('restore-btn');
        restoreBtn.onclick = () => {
            memos.unshift(m);
            trash.splice(index, 1);
            save(false); saveTrash(); renderTrash(); renderMemoList();
        };

        const deleteBtn = document.createElement('button');
        deleteBtn.textContent = "削除";
        deleteBtn.onclick = () => {
            trash.splice(index, 1);
            saveTrash();
            if (db) dbDeleteImagesByMemoId(m.id);
            delete ankiScores[m.id];
            saveScores();
            renderTrash();
        };

        div.appendChild(restoreBtn);
        div.appendChild(deleteBtn);
        trashList.appendChild(div);
    });
}

/* ================= テーマ ================= */
themeSelect.onchange = e => applyTheme(e.target.value);

function applyTheme(theme) {
    document.body.className = '';
    if (theme !== "light") document.body.classList.add(`theme-${theme}`);
    localStorage.setItem('theme', theme);
}

/* ================= 文字サイズ ================= */
if (fontSizeSlider) {
    fontSizeSlider.oninput = () => {
        const size = fontSizeSlider.value;
        document.documentElement.style.setProperty('--editor-font-size', size + 'px');
        const m = memos.find(x => x.id === currentMemoId);
        if (m) {
            m.fontSize = size;
            save(false);
        } else {
            localStorage.setItem('fontSize', size);
        }
    };
}

/* ================= ポモドーロタイマー機能 ================= */
const pomodoroBtn          = document.getElementById('pomodoroBtn');
const pomodoroMenu         = document.getElementById('pomodoroMenu');
const pomodoroTimerDisplay = document.getElementById('pomodoroTimerDisplay');
const pomodoroStatus       = document.getElementById('pomodoroStatus');
const pomodoroStartBtn     = document.getElementById('pomodoroStartBtn');
const pomodoroResetBtn     = document.getElementById('pomodoroResetBtn');
const pomodoroModeBtns     = document.querySelectorAll('.pomodoro-modes button');

/* ---- ストップウォッチ ---- */
let swTimer    = null;
let swElapsed  = 0; // 秒
let swRunning  = false;
const swStartBtn  = document.getElementById('swStartBtn');
const swResetBtn  = document.getElementById('swResetBtn');
const swStatus    = document.getElementById('swStatus');

function formatSW(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
}

function updateSWDisplay() {
    pomodoroTimerDisplay.textContent = formatSW(swElapsed);
    if (swStatus) swStatus.textContent = swRunning ? '計測中' : (swElapsed > 0 ? '一時停止中' : '停止中');
}

swStartBtn?.addEventListener('click', () => {
    if (swRunning) {
        clearInterval(swTimer);
        swRunning = false;
        swStartBtn.textContent = 'スタート';
    } else {
        swRunning = true;
        swStartBtn.textContent = '一時停止';
        swTimer = setInterval(() => { swElapsed++; updateSWDisplay(); }, 1000);
    }
    updateSWDisplay();
});

swResetBtn?.addEventListener('click', () => {
    clearInterval(swTimer);
    swRunning = false;
    swElapsed = 0;
    if (swStartBtn) swStartBtn.textContent = 'スタート';
    updateSWDisplay();
});

/* ---- ポモドーロ ---- */
let pomoTimer = null;
let pomoTimeLeft = 25 * 60;
let pomoCurrentMode = 'work';
let pomoIsRunning = false;
let pomoCycleCount = 1;

const pomoTimes  = { work: 25 * 60, short: 5 * 60, long: 15 * 60 };
const pomoLabels = { work: '作業中', short: '短い休憩', long: '長い休憩' };

function updatePomoDisplay() {
    const mins = Math.floor(pomoTimeLeft / 60).toString().padStart(2, '0');
    const secs = (pomoTimeLeft % 60).toString().padStart(2, '0');
    pomodoroTimerDisplay.textContent = `${mins}:${secs}`;
    if (pomodoroStatus) {
        pomodoroStatus.textContent = pomoCurrentMode === 'work'
            ? `${pomoLabels[pomoCurrentMode]} (${pomoCycleCount}/4)`
            : pomoLabels[pomoCurrentMode];
    }
}

function startPomo() {
    if (pomoIsRunning) {
        clearInterval(pomoTimer);
        pomoIsRunning = false;
        pomodoroStartBtn.textContent = 'スタート';
    } else {
        pomoIsRunning = true;
        pomodoroStartBtn.textContent = '一時停止';
        pomoTimer = setInterval(() => {
            pomoTimeLeft--;
            if (pomoTimeLeft <= 0) {
                clearInterval(pomoTimer);
                pomoIsRunning = false;
                pomodoroStartBtn.textContent = 'スタート';
                try {
                    const ctx = new (window.AudioContext || window.webkitAudioContext)();
                    const osc = ctx.createOscillator();
                    osc.connect(ctx.destination);
                    osc.start();
                    osc.stop(ctx.currentTime + 0.5);
                } catch(e) {}
                showToast(`${pomoLabels[pomoCurrentMode]}が終了しました！`);
                switchModeAfterTimeout();
            }
            updatePomoDisplay();
        }, 1000);
    }
}

function switchModeAfterTimeout() {
    if (pomoCurrentMode === 'work') {
        pomoCycleCount >= 4 ? (pomoCycleCount = 1, changeMode('long')) : (pomoCycleCount++, changeMode('short'));
    } else {
        changeMode('work');
    }
}

function changeMode(mode) {
    clearInterval(pomoTimer);
    pomoIsRunning = false;
    pomoCurrentMode = mode;
    pomoTimeLeft = pomoTimes[mode];
    pomodoroStartBtn.textContent = 'スタート';
    pomodoroModeBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.mode === mode));
    updatePomoDisplay();
}

function resetPomo() {
    clearInterval(pomoTimer);
    pomoIsRunning = false;
    pomoTimeLeft = pomoTimes[pomoCurrentMode];
    pomodoroStartBtn.textContent = 'スタート';
    updatePomoDisplay();
}

pomodoroStartBtn?.addEventListener('click', startPomo);
pomodoroResetBtn?.addEventListener('click', resetPomo);
pomodoroModeBtns.forEach(btn => btn.addEventListener('click', () => changeMode(btn.dataset.mode)));

/* ---- タブ切り替え ---- */
let currentTab = 'stopwatch'; // デフォルトはストップウォッチ

document.querySelectorAll('.timer-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        currentTab = tab.dataset.tab;
        document.querySelectorAll('.timer-tab').forEach(t => t.classList.toggle('active', t === tab));
        document.getElementById('swPanel').classList.toggle('hidden', currentTab !== 'stopwatch');
        document.getElementById('pomoPanel').classList.toggle('hidden', currentTab !== 'pomodoro');
        // 表示を切り替えたらタイマー表示を更新
        if (currentTab === 'stopwatch') updateSWDisplay();
        else updatePomoDisplay();
    });
});

/* ---- ドラッグ移動 ---- */
const pomodoroContainer = document.getElementById('pomodoroContainer');
let isDragging = false;
let dragMoved  = false;
let startX, startY, initialLeft, initialTop;

pomodoroBtn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    isDragging = true; dragMoved = false;
    const rect = pomodoroContainer.getBoundingClientRect();
    initialLeft = rect.left; initialTop = rect.top;
    startX = e.clientX; startY = e.clientY;
    pomodoroContainer.style.left   = initialLeft + 'px';
    pomodoroContainer.style.top    = initialTop  + 'px';
    pomodoroContainer.style.bottom = 'auto';
    pomodoroContainer.style.right  = 'auto';
    pomodoroBtn.style.cursor = 'grabbing';
    pomodoroBtn.setPointerCapture(e.pointerId);
});

pomodoroBtn.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
    const maxX = window.innerWidth  - pomodoroContainer.offsetWidth;
    const maxY = window.innerHeight - pomodoroContainer.offsetHeight;
    pomodoroContainer.style.left = Math.max(0, Math.min(initialLeft + dx, maxX)) + 'px';
    pomodoroContainer.style.top  = Math.max(0, Math.min(initialTop  + dy, maxY)) + 'px';
});

pomodoroBtn.addEventListener('pointerup', (e) => {
    if (!isDragging) return;
    isDragging = false;
    pomodoroBtn.style.cursor = 'grab';
    pomodoroBtn.releasePointerCapture(e.pointerId);
});

pomodoroBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (dragMoved) { dragMoved = false; return; }
    if (!pomodoroMenu.classList.contains('hidden')) {
        pomodoroMenu.classList.add('hidden'); return;
    }
    // クラスをリセットして一旦表示し、はみ出しを測定
    pomodoroMenu.classList.remove('below', 'left-align', 'hidden');
    const r    = pomodoroContainer.getBoundingClientRect();
    const mW   = pomodoroMenu.offsetWidth;
    const mH   = pomodoroMenu.offsetHeight;
    // 上が見切れる → 下に表示
    if (r.top - mH < 0) pomodoroMenu.classList.add('below');
    // 左が見切れる（右寄せだとメニュー左端が画面外）→ 左寄せに切り替え
    if (r.right - mW < 0) pomodoroMenu.classList.add('left-align');
});

document.addEventListener('click', (e) => {
    if (!pomodoroMenu.contains(e.target) && e.target !== pomodoroBtn)
        pomodoroMenu.classList.add('hidden');
});

// 初期表示（ストップウォッチ）
updateSWDisplay();

// 初期位置：helpBtnの右隣
;(function setInitialPomoPos() {
    const r = helpBtn ? helpBtn.getBoundingClientRect() : null;
    if (!r) return;
    pomodoroContainer.style.top    = r.top  + 'px';
    pomodoroContainer.style.left   = (r.right + 6) + 'px';
    pomodoroContainer.style.bottom = 'auto';
})();

/* ================= スマホ：リスト ⇔ エディタ切り替え ================= */
const sidebarEl       = document.querySelector('.sidebar');
const editorEl        = document.querySelector('.editor');
const mobileBackBtn   = document.getElementById('mobileBackBtn');

function isMobile() { return window.innerWidth <= 700; }

function showEditor() {
    if (!isMobile()) return;
    sidebarEl.classList.add('mobile-hidden');
    editorEl.classList.add('mobile-show');
}

function showList() {
    if (!isMobile()) return;
    sidebarEl.classList.remove('mobile-hidden');
    editorEl.classList.remove('mobile-show');
}

// 戻るボタン
mobileBackBtn?.addEventListener('click', showList);

// メモを選択したらエディタ画面へ
memoList.addEventListener('click', () => {
    if (isMobile()) showEditor();
});

// 画面幅が変わった時にクラスをリセット
window.addEventListener('resize', () => {
    if (!isMobile()) {
        sidebarEl.classList.remove('mobile-hidden');
        editorEl.classList.remove('mobile-show');
    }
});

/* ================= 翻訳機能 ================= */
const translateBtn        = document.getElementById('translateBtn');
const translateModal      = document.getElementById('translateModal');
const translateLangSelect = document.getElementById('translateLangSelect');
const doTranslateBtn      = document.getElementById('doTranslateBtn');
const translateOriginal   = document.getElementById('translateOriginal');
const translateResult     = document.getElementById('translateResult');
const copyTranslateBtn    = document.getElementById('copyTranslateBtn');
const closeTranslateBtn   = document.getElementById('closeTranslateBtn');
const myMemoryUsageEl     = document.getElementById('myMemoryUsage');

const MYMEMORY_DAILY_LIMIT = 5000;

// 本日の使用文字数をlocalStorageで管理（日付が変わったら自動リセット）
function getUsage() {
    const today   = new Date().toLocaleDateString('ja-JP');
    const stored  = JSON.parse(localStorage.getItem('myMemoryUsage') || '{}');
    if (stored.date !== today) return { date: today, used: 0 };
    return stored;
}

function addUsage(chars) {
    const u = getUsage();
    u.used += chars;
    localStorage.setItem('myMemoryUsage', JSON.stringify(u));
    updateUsageDisplay();
}

function updateUsageDisplay() {
    if (!myMemoryUsageEl) return;
    const remaining = Math.max(0, MYMEMORY_DAILY_LIMIT - getUsage().used);
    myMemoryUsageEl.textContent = `MyMemory 本日の残り：約 ${remaining.toLocaleString()} / ${MYMEMORY_DAILY_LIMIT.toLocaleString()} 文字`;
    myMemoryUsageEl.className = 'my-memory-usage'
        + (remaining < 500  ? ' danger'
         : remaining < 1500 ? ' warn' : '');
}

// MyMemory APIで翻訳（500文字チャンク分割）
async function translateText(text, langpair) {
    const CHUNK = 490;
    const paras  = text.split('\n');
    const chunks = [];
    let buf = '';
    for (const p of paras) {
        const candidate = buf ? buf + '\n' + p : p;
        if (candidate.length > CHUNK) {
            if (buf) { chunks.push(buf); buf = ''; }
            for (let i = 0; i < p.length; i += CHUNK) chunks.push(p.slice(i, i + CHUNK));
        } else {
            buf = candidate;
        }
    }
    if (buf.trim()) chunks.push(buf);

    const results = [];
    for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        if (!chunk.trim()) { results.push(''); continue; }
        const url  = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=${langpair}`;
        const res  = await fetch(url);
        if (!res.ok) throw new Error('通信エラー');
        const data = await res.json();
        if (data.responseStatus !== 200) throw new Error(data.responseDetails || '翻訳失敗');
        results.push(data.responseData.translatedText);
        addUsage(chunk.length); // 送信文字数を記録
        if (i < chunks.length - 1) await new Promise(r => setTimeout(r, 350));
    }
    return results.join('\n');
}

// 翻訳ボタン：モーダルを開いて原文をセット
if (translateBtn) {
    translateBtn.addEventListener('click', () => {
        const m = memos.find(x => x.id === currentMemoId);
        if (!m) return;
        const cleanBody = m.body.replace(/\[\[(.+?)\]\]/g, '$1');
        translateOriginal.textContent = cleanBody;
        translateResult.innerHTML = '<span class="translate-placeholder">「翻訳する」を押してください</span>';
        updateUsageDisplay(); // 残り文字数を更新
        translateModal.classList.add('active');
    });
}

// 翻訳実行
if (doTranslateBtn) {
    doTranslateBtn.addEventListener('click', async () => {
        const text = translateOriginal.textContent.trim();
        if (!text) return;
        doTranslateBtn.disabled = true;
        translateResult.innerHTML = '<span class="translate-loading">翻訳中...</span>';
        try {
            const translated = await translateText(text, translateLangSelect.value);
            translateResult.textContent = translated;
        } catch (e) {
            translateResult.innerHTML = `<span class="translate-placeholder">エラー：${e.message}</span>`;
        } finally {
            doTranslateBtn.disabled = false;
        }
    });
}

// 翻訳結果をコピー
if (copyTranslateBtn) {
    copyTranslateBtn.addEventListener('click', () => {
        if (translateResult.querySelector('.translate-placeholder')) return;
        navigator.clipboard.writeText(translateResult.textContent)
            .then(() => showToast('翻訳をコピーしました'));
    });
}

// モーダルを閉じる
if (closeTranslateBtn) {
    closeTranslateBtn.addEventListener('click', () => translateModal.classList.remove('active'));
}
if (translateModal) {
    translateModal.addEventListener('click', (e) => {
        if (e.target === translateModal) translateModal.classList.remove('active');
    });
}

// memoTitleのdisabled状態に連動して翻訳ボタンも有効/無効化
if (translateBtn && memoTitle) {
    new MutationObserver(() => {
        translateBtn.disabled = memoTitle.disabled;
    }).observe(memoTitle, { attributes: true, attributeFilter: ['disabled'] });
}

});