const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const resetBtn = document.getElementById('reset-btn');

// 常數定義
const COLORS = ['小魚干.png', '雞肉.png', '南瓜.png', '蝦子.png']; // 新版四種圖片方塊類別
const PARTICLE_COLORS = ['#b8e2f2', '#ffec8b', '#ffb04f', '#ff8c69']; // 對應粒子顏色：淺藍(魚)、鵝黃(雞)、橘(南瓜)、粉橘(蝦)
const BLOCK_SIZE = 45; // 方塊大小 (放大 1.5 倍)
const ROUNDING = 12; // 方塊圓角 (因放大稍微調大圓弧比例)

// --- 新增外部圖片資源載入 ---
const bgImg = new Image();
bgImg.src = 'ChatGPT Image 2026年3月28日 下午05_07_42.png';

const blockImgs = [];
COLORS.forEach(name => {
    let img = new Image();
    img.src = encodeURIComponent(name); // 確保正確載入中文檔名
    blockImgs.push(img);
});
// ----------------------------

const CX = canvas.width / 2; // 圓心 X 座標
const CY = 500; // 圓心 Y 座標 (偏下方保留空間給掉落)

// 遊戲狀態與變數
let score = 0;
let targetTheta = 0; // 目標旋轉角度 (度)
let visualTheta = 0; // 當前視覺旋轉角度 (用於平滑過渡)
let boardScale = 1.0; // 畫布縮放，用於產生碰撞回饋感
let gameStartTime = 0; // 遊戲開始時間 (用於漸進加速)
let speedMultiplier = 1.0; // 下降速度倍率
let centerBlock = null; // 圓心方塊的顏色 (若為 null 代表中心是空的)
let nextBlockColor = null; // 記錄下一個將會掉落的方塊種類
let columns = Array.from({length: 8}, () => []); // 儲存 8 個方位陣列 (0~7)
let fallingBlock = null; // 追蹤正在掉落的方塊 {y, vy, maxVy, color}
let particles = []; // 消除特效的粒子系統
const MAX_PARTICLES = 60; // 效能優化：限制手機螢幕同畫面極限粒子星芒數以確保 60 FPS
let animId;
let isGameOver = false;
let lastTime = 0; // 用於計算 Delta Time

// ====== 貓爪撥動動畫系統 ======
const pawImgs = [];
for (let i = 1; i <= 5; i++) {
    let img = new Image();
    img.src = encodeURIComponent(`爪${i}.png`); // 自動載入 爪1.png ~ 爪5.png
    pawImgs.push(img);
}

let isPawAnimating = false;
let pawFrameIndex = 0;
let pawTimer = 0;
let pawDirection = 1; // 1 = 向右轉(貓爪從左往右撥), -1 = 向左轉(水平翻轉)

function triggerPawAnimation(dir) {
    isPawAnimating = true;
    pawFrameIndex = 0;
    pawTimer = Date.now();
    pawDirection = dir;
}

// 鍵盤操作監聽 - 旋轉操控
window.addEventListener('keydown', (e) => {
    // 每次按鍵首先喚醒/解鎖音效引擎
    if (typeof initAudio === 'function') initAudio();
    
    // 鎖定操作，若遊戲結束不可旋轉
    if (isGameOver) return;

    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        // 向右方(順時針)旋轉
        targetTheta += 45;
        if (typeof playTurnSound === 'function') playTurnSound();
        if (typeof triggerPawAnimation === 'function') triggerPawAnimation(1);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
        // 向左方(逆時針)旋轉
        targetTheta -= 45;
        if (typeof playTurnSound === 'function') playTurnSound();
        if (typeof triggerPawAnimation === 'function') triggerPawAnimation(-1);
    }
});

// ====== 行動裝置觸控與滑動監聽 ======
let touchStartX = 0;
let touchStartY = 0;
let lastTouchTime = 0;

canvas.addEventListener('touchstart', (e) => {
    if (typeof initAudio === 'function') initAudio(); // 遊戲互動解鎖音效
    if (isGameOver) return;
    
    const touch = e.touches[0];
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    lastTouchTime = Date.now();
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
    if (isGameOver) return;
    
    // 阻擋預設滾動，讓玩家手指能在畫面上暢快滑動
    e.preventDefault(); 
    
    const touch = e.touches[0];
    let diffX = touch.clientX - touchStartX;
    
    // 連續滑動：只要單一方向累積滑超過 40px，就觸發一次並重置原點！因此長滑可連續轉
    if (Math.abs(diffX) > 40) {
        if (diffX > 0) {
            targetTheta += 45; // 順時針往右
            if (typeof playTurnSound === 'function') playTurnSound();
            if (typeof triggerPawAnimation === 'function') triggerPawAnimation(1);
        } else {
            targetTheta -= 45; // 逆時針往左
            if (typeof playTurnSound === 'function') playTurnSound();
            if (typeof triggerPawAnimation === 'function') triggerPawAnimation(-1);
        }
        touchStartX = touch.clientX; // 重置點，接續下一格滑動
    }
}, { passive: false });

// 支援單手輕觸點擊螢幕邊緣 (Tap)
canvas.addEventListener('touchend', (e) => {
    if (isGameOver) return;
    
    const touch = e.changedTouches[0];
    let diffX = Math.abs(touch.clientX - touchStartX);
    let diffY = Math.abs(touch.clientY - touchStartY);
    let timeDiff = Date.now() - lastTouchTime;
    
    // 若停留短於 300 毫秒且無明顯拉扯位移，視同為敲擊點按
    if (timeDiff < 300 && diffX < 15 && diffY < 15) {
        const rect = canvas.getBoundingClientRect();
        const tapX = touch.clientX - rect.left;
        
        // 若點在畫面右側就順時針轉，反之逆時針
        if (tapX > rect.width / 2) {
            targetTheta += 45;
            if (typeof playTurnSound === 'function') playTurnSound();
            if (typeof triggerPawAnimation === 'function') triggerPawAnimation(1);
        } else {
            targetTheta -= 45;
            if (typeof playTurnSound === 'function') playTurnSound();
            if (typeof triggerPawAnimation === 'function') triggerPawAnimation(-1);
        }
    }
});

// 重設按鈕
resetBtn.addEventListener('click', () => {
    if (typeof initAudio === 'function') initAudio(); // 確保點擊按鈕也能強制解鎖背景音樂
    initGame();
});

// 初始化遊戲
function initGame() {
    score = 0;
    targetTheta = 0;
    visualTheta = 0;
    boardScale = 1.0;
    gameStartTime = Date.now();
    speedMultiplier = 1.0;
    centerBlock = null;
    nextBlockColor = null;
    columns = Array.from({length: 8}, () => []);
    particles = [];
    isGameOver = false;
    
    spawnBlock();
    
    // 如果已有迴圈，則先取消
    if (animId) cancelAnimationFrame(animId);
    lastTime = performance.now(); // 重置時間基準
    animLoop(lastTime);
}

// 產生新掉落方塊
function spawnBlock() {
    if (!nextBlockColor) {
        // 第一次啟動時，先抽出排隊等待的第一顆
        nextBlockColor = COLORS[Math.floor(Math.random() * COLORS.length)];
    }
    
    fallingBlock = {
        y: -50, // 從畫布最頂端上方產生
        vy: 0.7 * speedMultiplier,  // 初始垂直速度 (降速 30% 與受時間倍率影響)
        maxVy: 6.3 * speedMultiplier, // 終端速度 (降速 30% 與受時間倍率影響)
        color: nextBlockColor // 使用已經排定好的預覽方塊
    };
    
    // 預先骰出下一顆方塊以供 UI 預覽
    nextBlockColor = COLORS[Math.floor(Math.random() * COLORS.length)];
}

// 動畫主迴圈
function animLoop(timestamp) {
    // 計算 Delta Time (毫秒)，並以 60 FPS (16.67ms) 為基準係數
    let deltaTime = timestamp - lastTime;
    lastTime = timestamp;
    
    // 限制最大 dt 避免切換分頁後大跳轉 (最高補償 3 幀)
    let dtFactor = Math.min(deltaTime / (1000 / 60), 3);

    updatePhysics(dtFactor);
    drawEverything();
    
    if (!isGameOver || particles.length > 0) {
        animId = requestAnimationFrame(animLoop);
    }
}

// 物理與邏輯更新
function updatePhysics(dt) {
    // 遊戲時間與難度倍率更新 (每 30 秒增加 10% 速度)
    if (!isGameOver) {
        let elapsedTime = (Date.now() - gameStartTime) / 1000;
        speedMultiplier = Math.pow(1.1, Math.floor(elapsedTime / 30));
    }

    // 平滑旋轉底盤 (Lerp 插值，改為時間基準確保不同 FPS 速度一致)
    visualTheta += (targetTheta - visualTheta) * (1 - Math.pow(1 - 0.15, dt));
    
    // 平滑恢復底盤縮放 (碰撞彈性反饋)
    boardScale += (1.0 - boardScale) * (1 - Math.pow(1 - 0.15, dt));
    
    // 處理掉落方塊
    if (fallingBlock && !isGameOver) {
        fallingBlock.vy += 0.105 * speedMultiplier * dt; // 重力加速度
        if (fallingBlock.vy > fallingBlock.maxVy) {
            fallingBlock.vy = fallingBlock.maxVy;
        }
        fallingBlock.y += fallingBlock.vy * dt; // 依據 dt 移動
        
        // 推算目前直直朝上的圓柱是哪一根
        let currentUpCol = Math.round((-90 - targetTheta) / 45) % 8;
        currentUpCol = (currentUpCol + 8) % 8; 
        
        let stackHeight = (centerBlock !== null) ? (1 + columns[currentUpCol].length) : 0;
        let stopY = CY - stackHeight * BLOCK_SIZE;
        
        // 發生碰撞
        if (fallingBlock.y >= stopY) {
            fallingBlock.y = stopY; 
            
            if (centerBlock === null) {
                centerBlock = fallingBlock.color;
            } else {
                columns[currentUpCol].push(fallingBlock.color);
            }
            
            boardScale = 0.96; 
            
            if (stackHeight > 4) {
                isGameOver = true;
                setTimeout(() => {
                    alert('超出極限 4 顆圓環，遊戲結束！您的最終分數為: ' + score);
                }, 100);
            }
            
            fallingBlock = null;
            if (!isGameOver) {
                checkMatches();
            }
        }
    }
    
    // 粒子系統狀態更新
    for(let i = particles.length - 1; i >= 0; i--) {
        let p = particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= 0.04 * dt;
        p.rot += p.vr * dt;
        if (p.life <= 0) {
            particles.splice(i, 1);
        }
    }
}

// 演算法核心：DFS 深度偵測相連色塊
function checkMatches() {
    // 將中心與 8 個發散柱的格子轉化為抽象節點 (Node)
    let allNodes = [];
    if (centerBlock) {
        allNodes.push({ id: 'center', color: centerBlock, type: 'center', c: -1, l: -1 });
    }
    for (let c = 0; c < 8; c++) {
        for (let l = 0; l < columns[c].length; l++) {
            allNodes.push({ id: `col_${c}_${l}`, color: columns[c][l], type: 'col', c: c, l: l });
        }
    }
    
    // 建立所有節點的鄰接清單 (Adjacency List)
    let adjMap = new Map();
    allNodes.forEach(n => {
        let neighbors = [];
        if (n.type === 'center') {
            // 中心與所有欄位的第 0 層相接
            for (let c = 0; c < 8; c++) {
                if (columns[c].length > 0) neighbors.push(`col_${c}_0`);
            }
        } else {
            let c = n.c;
            let l = n.l;
            
            // 垂直鄰居 (同行內外層)
            if (l === 0) neighbors.push('center');
            else neighbors.push(`col_${c}_${l-1}`);
            if (l + 1 < columns[c].length) neighbors.push(`col_${c}_${l+1}`);
            
            // 水平鄰居 (同層的左右欄位)
            if (l < columns[(c + 1) % 8].length) neighbors.push(`col_${(c + 1) % 8}_${l}`);
            if (l < columns[(c + 7) % 8].length) neighbors.push(`col_${(c + 7) % 8}_${l}`);
        }
        adjMap.set(n.id, neighbors);
    });

    // 進行 DFS 搜尋同色相連大於等於 3 的區塊
    let visited = new Set();
    let toRemoveIds = new Set();
    
    allNodes.forEach(n => {
        if (visited.has(n.id)) return;
        
        let component = [];
        let stack = [n];
        let targetColor = n.color;
        
        while (stack.length > 0) {
            let curr = stack.pop();
            if (visited.has(curr.id)) continue;
            
            visited.add(curr.id);
            component.push(curr);
            
            let neighbors = adjMap.get(curr.id) || [];
            neighbors.forEach(nbId => {
                let nbNode = allNodes.find(x => x.id === nbId);
                // 同色且未拜訪過，則納入連線系統
                if (nbNode && nbNode.color === targetColor && !visited.has(nbId)) {
                    stack.push(nbNode);
                }
            });
        }
        
        // 如果相連組別數量達標，標記為待消除
        if (component.length >= 3) {
            component.forEach(c => toRemoveIds.add(c.id));
        }
    });
    
    let arrToRemove = Array.from(toRemoveIds);
    if (arrToRemove.length > 0) {
        // 播放自製的消除魔法音效
        if (typeof playClearSound === 'function') playClearSound();
        
        // 先產生破裂粒子動畫
        arrToRemove.forEach(id => spawnParticles(id));
        
        // 延遲一點點時間再實際移除，增加視覺打擊感
        setTimeout(() => {
            if (arrToRemove.includes('center')) {
                centerBlock = null;
            }
            
            for (let c = 0; c < 8; c++) {
                // 將有被標記的方塊過濾掉，留下的方塊會自動在陣列內前推 (這即產生往中心掉落的引力效果)
                columns[c] = columns[c].filter((val, l) => !arrToRemove.includes(`col_${c}_${l}`));
            }
            
            // 消除分數
            score += arrToRemove.length * 10;
            
            // 由於陣列重組(引力縮編)，可能引發新的相連 Combo，因此遞迴再檢查一次
            checkMatches();
            
        }, 150);
    } else {
        // 盤面穩定無連線，重新產生頂部的掉落方塊
        spawnBlock();
    }
}

// 產生消除噴射粒子
function spawnParticles(nodeId) {
    // 行動裝置效能保護：如果當前特效量已超過極限，為避免掉幀直接捨棄過多額外渲染
    if (particles.length >= MAX_PARTICLES) return;

    let blockNode = null;
    let px = CX; // 全局 X
    let py = CY; // 全局 Y
    
    if (nodeId === 'center') {
        blockNode = { color: centerBlock };
    } else {
        let parts = nodeId.split('_');
        let c = parseInt(parts[1]);
        let l = parseInt(parts[2]);
        blockNode = { color: columns[c][l] };
        
        // 依據極座標轉換全域 X/Y 供粒子發射
        let dist = (l + 1) * BLOCK_SIZE;
        let angle = visualTheta + c * 45;
        px += dist * Math.cos(angle * Math.PI / 180);
        py += dist * Math.sin(angle * Math.PI / 180);
    }
    
    // 給予該色塊隨機噴發粒子
    let pIdx = COLORS.indexOf(blockNode.color);
    let pColor = pIdx !== -1 ? PARTICLE_COLORS[pIdx] : '#ffffff';
    
    // 下修每個方塊產定的星星額度至精簡的 5 顆，且不超過極限安全總數
    let spawnCount = Math.min(5, MAX_PARTICLES - particles.length);
    for (let i = 0; i < spawnCount; i++) {
        particles.push({
            x: px, 
            y: py,
            vx: (Math.random() - 0.5) * 12,
            vy: (Math.random() - 0.5) * 12,
            color: pColor,
            life: 1.0,
            rot: Math.random() * Math.PI,
            vr: (Math.random() - 0.5) * 0.4
        });
    }
}

// 繪製工具 - 圓角矩形
function drawRoundedRect(ctx, x, y, width, height, radius, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
    ctx.fill();
    
    // 增加內亮邊增添方塊立體霓虹感
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.shadowColor = color;
    ctx.shadowBlur = 15;
    ctx.fill();
    ctx.shadowBlur = 0; // 重置陰影避免影響其他繪製
}

// 繪製方塊工具 (若指定的圖片已加載完成則以圓角遮罩繪製圖檔，否則使用後備色彩繪製圓角方塊)
function drawBlock(ctx, x, y, colorStr) {
    let idx = COLORS.indexOf(colorStr);
    if (idx !== -1 && blockImgs[idx].complete && blockImgs[idx].naturalWidth > 0) {
        ctx.save();
        // 建立四角圓弧的路徑來裁切 (Clip) 圖片與描邊
        ctx.beginPath();
        ctx.moveTo(x + ROUNDING, y);
        ctx.arcTo(x + BLOCK_SIZE, y, x + BLOCK_SIZE, y + BLOCK_SIZE, ROUNDING);
        ctx.arcTo(x + BLOCK_SIZE, y + BLOCK_SIZE, x, y + BLOCK_SIZE, ROUNDING);
        ctx.arcTo(x, y + BLOCK_SIZE, x, y, ROUNDING);
        ctx.arcTo(x, y, x + BLOCK_SIZE, y, ROUNDING);
        ctx.closePath();
        
        ctx.save();
        ctx.clip(); // 套用裁切遮罩
        ctx.drawImage(blockImgs[idx], x, y, BLOCK_SIZE, BLOCK_SIZE);
        ctx.restore(); // 恢復裁切，準備沿著原本的圓角路徑加上邊框
        
        // 給方塊四邊緣加上一道精緻的線條，顏色使用跟粒子相應的主題色
        ctx.lineWidth = 2;
        ctx.strokeStyle = PARTICLE_COLORS[idx] || "rgba(255, 255, 255, 0.8)";
        ctx.stroke();
        
        ctx.restore();
    } else {
        let fallback = ['#00f3ff', '#fffb00', '#ff8c00', '#ff007f'];
        drawRoundedRect(ctx, x, y, BLOCK_SIZE, BLOCK_SIZE, ROUNDING, fallback[idx] || '#fff');
    }
}

// 渲染所有畫面視覺
function drawEverything() {
    // 繪製背景：若圖片已加載完成則繪製圖檔，否則清除畫布保持深色
    if (bgImg.complete && bgImg.naturalWidth > 0) {
        ctx.drawImage(bgImg, 0, 0, canvas.width, canvas.height);
        // 添加暗色半透明遮罩，確保方塊在花俏背景中這仍能凸顯
        ctx.fillStyle = "rgba(11, 12, 16, 0.7)";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    
    const hs = BLOCK_SIZE / 2; // 半徑(偏移用)

    // 儲存狀態並建立相機核心基準點
    ctx.save();
    ctx.translate(CX, CY);
    ctx.scale(boardScale, boardScale); // 納入碰撞彈性縮放特效
    
    // 1. (八方導引線已移除) 僅繪製極限死亡紅圈與基礎盤面
    
    // 繪製極限陶瓷盤 (代表堆疊的極限圓圈，半徑 4 顆方塊 + 半個方塊寬)
    const plateRadius = 4 * BLOCK_SIZE + hs;
    
    // 瓷盤外圍立體陰影與本體 (亮度調暗，更具沉穩實體感)
    ctx.beginPath();
    ctx.arc(0, 0, plateRadius, 0, Math.PI * 2);
    ctx.fillStyle = "#cbd0d8"; // 偏沉澱的古瓷暗白
    ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 8;
    ctx.fill();
    ctx.shadowBlur = 0; // 重置陰影避免影響內緣
    ctx.shadowOffsetY = 0;
    
    // 瓷盤內側凹坡
    ctx.beginPath();
    ctx.arc(0, 0, plateRadius - 6, 0, Math.PI * 2);
    ctx.fillStyle = "#d6dbe4"; 
    ctx.fill();
    
    // 瓷盤內側平底區
    ctx.beginPath();
    ctx.arc(0, 0, plateRadius - 22, 0, Math.PI * 2);
    ctx.fillStyle = "#e2e7ef";
    ctx.fill();
    
    // 盤緣青花瓷風格：小魚游泳迴圈花紋
    ctx.save();
    let fishCount = 20; // 盤緣總共有 20 隻小魚圍繞
    let fishRadius = plateRadius - 14;
    for (let i = 0; i < fishCount; i++) {
        let angle = (i / fishCount) * Math.PI * 2;
        ctx.save();
        ctx.translate(Math.cos(angle) * fishRadius, Math.sin(angle) * fishRadius);
        // 設定小魚順著盤緣游動 (切線角度)
        ctx.rotate(angle + Math.PI / 2);
        
        // 畫小魚身體與尾巴
        ctx.beginPath();
        // ctx.ellipse 的參數：(x, y, radiusX, radiusY, rotation, startAngle, endAngle)
        ctx.ellipse(0, 0, 5, 2.5, 0, 0, Math.PI * 2); // 流線型魚身
        ctx.moveTo(-4, 0); // 從魚尾根部
        ctx.lineTo(-8, -3); // 魚尾上端
        ctx.lineTo(-8, 3); // 魚尾下端
        ctx.fillStyle = "rgba(50, 90, 160, 0.8)"; // 靛藍色
        ctx.fill();
        
        // 畫一點點眼睛
        ctx.beginPath();
        ctx.arc(2, -0.8, 0.6, 0, Math.PI * 2);
        ctx.fillStyle = "#cbd0d8"; // 透出盤子的底色作為眼睛白
        ctx.fill();
        ctx.restore();
    }
    
    // 花紋內外兩側的收邊細線 (因小魚較長，微調半徑避免重疊)
    ctx.beginPath();
    ctx.arc(0, 0, plateRadius - 9, 0, Math.PI * 2);
    ctx.arc(0, 0, plateRadius - 19, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(50, 90, 160, 0.4)";
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.stroke();
    ctx.restore();
    
    // 套用盤面旋轉供後續繪製堆疊方塊
    ctx.rotate(visualTheta * Math.PI / 180);
    
    // 2. 繪製中心原核
    if (centerBlock) {
        ctx.save();
        // 將中心點方塊「反向」轉回 0 度，抵銷盤面 visualTheta
        ctx.rotate(-visualTheta * Math.PI / 180); 
        drawBlock(ctx, -hs, -hs, centerBlock);
        ctx.restore();
    }
    
    // 3. 繪製圓柱列上所有的推疊方塊
    for (let c = 0; c < 8; c++) {
        for (let l = 0; l < columns[c].length; l++) {
            ctx.save();
            ctx.rotate(c * 45 * Math.PI / 180);
            
            // 算出從中心發散的軌道距離
            const dist = (l + 1) * BLOCK_SIZE;
            
            ctx.translate(dist, 0); 
            
            // 核心機制：使堆疊的圖示不會跟著底盤倒轉或橫躺，永遠保持朝上
            // 需扣除整個盤面的旋轉 (visualTheta) 以及這個管狀軌道的本體旋轉 (c * 45)
            ctx.rotate(-(visualTheta + c * 45) * Math.PI / 180);
            
            // 畫出方塊
            drawBlock(ctx, -hs, -hs, columns[c][l]);
            ctx.restore();
        }
    }
    
    ctx.restore(); // 退出圓盤相機基準
    
    // 4. 繪製直直重力往下掉落的新方塊(不受圓盤旋轉連動)
    if (fallingBlock && !isGameOver) {
        drawBlock(ctx, CX - hs, fallingBlock.y - hs, fallingBlock.color);
    }
    
    // 5. 繪製破裂物理粒子 (十字光芒星)
    particles.forEach(p => {
        if (p.life <= 0) return;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot); // 套用翻滾自轉
        
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = p.life;
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        
        // 光芒發光感
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 8;
        
        let s = 6 * p.life; // 十字星芒長度隨時間縮小
        
        ctx.beginPath();
        // 橫向星芒
        ctx.moveTo(-s, 0);
        ctx.lineTo(s, 0);
        // 直向星芒
        ctx.moveTo(0, -s);
        ctx.lineTo(0, s);
        ctx.stroke();
        
        ctx.restore();
    });
    
    // 6. 繪製最上方的遊戲標題 (暖黃色 + 少女可愛風字體)
    ctx.save();
    ctx.textAlign = "center";
    // 改用 Google Early Access 支援「繁體中文」的 cwTeXYen (可愛圓體)，搭配 Comic Sans 手寫風作為備援
    ctx.font = "bold 34px 'cwTeXYen', 'Comic Sans MS', '微軟正黑體', cursive";
    
    // 巧克力色輪廓厚描邊，增加立體可愛感與閱讀性
    ctx.strokeStyle = "#5a311c"; 
    ctx.lineWidth = 5;
    ctx.lineJoin = "round";
    ctx.strokeText("阿喵的點心時刻", canvas.width / 2, 55);
    
    // 暖黃色字體填滿與橘紅光暈陰影
    ctx.fillStyle = "#ffcc00"; // 明亮的暖黃色
    ctx.shadowColor = "rgba(255, 120, 0, 0.8)"; 
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
    ctx.fillText("阿喵的點心時刻", canvas.width / 2, 55);
    ctx.restore();
    
    // 6.5. 繪製分數 (右上角)
    ctx.save();
    ctx.fillStyle = "#fffb00";
    ctx.font = "bold 24px 'Segoe UI', sans-serif";
    ctx.textAlign = "right";
    ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
    ctx.shadowBlur = 4;
    ctx.fillText("分數: " + score, canvas.width - 20, 35);
    ctx.restore();
    
    // 6.5. 繪製「下一個方塊」提示視窗 (左上角)
    ctx.save();
    const nx = 20;
    const ny = 20;
    const nw = 70;
    const nh = 85;
    
    // 半透明背景黑框
    ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    let r = 8;
    ctx.moveTo(nx + r, ny);
    ctx.lineTo(nx + nw - r, ny);
    ctx.arcTo(nx + nw, ny, nx + nw, ny + r, r);
    ctx.lineTo(nx + nw, ny + nh - r);
    ctx.arcTo(nx + nw, ny + nh, nx + nw - r, ny + nh, r);
    ctx.lineTo(nx + r, ny + nh);
    ctx.arcTo(nx, ny + nh, nx, ny + nh - r, r);
    ctx.lineTo(nx, ny + r);
    ctx.arcTo(nx, ny, nx + r, ny, r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    
    // 文字 NEXT
    ctx.fillStyle = "#cccccc";
    ctx.font = "bold 13px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("NEXT", nx + nw / 2, ny + 20);
    
    // 繪製下一塊的圖案
    if (nextBlockColor) {
        drawBlock(ctx, nx + nw / 2 - BLOCK_SIZE / 2, ny + 30, nextBlockColor);
    }
    ctx.restore();
    
    // 7. 繪製貓爪狀態 (繪製於畫面最頂疊層)
    if (isPawAnimating) {
        let now = Date.now();
        // 控制播放速度：每格 40 毫秒
        pawFrameIndex = Math.floor((now - pawTimer) / 40);
        
        if (pawFrameIndex >= 5) {
            isPawAnimating = false; // 播放結束，狀態關閉
            pawFrameIndex = 0; // 自動回歸預設待機畫格
        }
    } else {
        // 沒有轉動時，持續顯示預設的待命狀態 (爪1.png)
        pawFrameIndex = 0;
    }
    
    let pImg = pawImgs[pawFrameIndex];
    if (pImg && pImg.complete && pImg.naturalWidth > 0) {
        ctx.save();
        
        // 跟隨最後的撥動方向決定貓爪要在左邊還是右邊 (-1為左，1為右)
        // 並將偏移量拉大至 190 讓貓爪能在更外擴的邊界作業
        let offsetX = 190 * pawDirection;
        ctx.translate(CX + offsetX, CY + 140);
        
        // 若在左邊(-1)時，水平鏡像翻轉，剛好從右手變成左手！
        if (pawDirection === -1) {
            ctx.scale(-1, 1);
        }
        
        // 固定貓爪的長寬皆為 140px
        const pawW = 140;
        const pawH = 140;
        // 中置偏移
        ctx.drawImage(pImg, -pawW / 2, -pawH / 2, pawW, pawH);
        ctx.restore();
    }
}

// ====== 音效合成系統 (Web Audio API) ======
let audioCtx = null;
const clearAudioFile = new Audio('freesound_crunchpixstudio-material-gold-394476.mp3');
const turnAudioFile = new Audio('盤子聲.mp3');
const bgmAudioFile = new Audio('配樂.mp3');
bgmAudioFile.loop = true;  // 設定為無限循迴播放
bgmAudioFile.volume = 0.5; // 調降背景音量，避免蓋過清脆的消除或盤子聲

function initAudio() {
    if (!audioCtx) {
        let AudioContext = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AudioContext();
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    
    // 當玩家第一次動作時，強制同時「播放後立即暫停」所有音效以完整解鎖
    [bgmAudioFile, turnAudioFile, clearAudioFile].forEach(audio => {
        if (audio.paused) {
            // 背景音樂正常啟動
            if (audio === bgmAudioFile) {
                audio.play().catch(e => console.log('BGM 播放尚未被瀏覽器解鎖:', e));
            } else {
                // 其他特效音快速播放並暫停，完成解鎖
                audio.play().then(() => {
                    audio.pause();
                    audio.currentTime = 0;
                }).catch(e => console.log('音效解鎖失敗:', e));
            }
        }
    });
}

// 播放瓷盤轉動的音效 (從音檔播放)
function playTurnSound() {
    let clone = turnAudioFile.cloneNode(true);
    clone.volume = 0.8;
    clone.play().catch(err => console.log('音檔播放尚未解鎖或發生錯誤:', err));
}

// 播放方塊消除的音效 (從音檔播放)
function playClearSound() {
    // 為了手機相容性，不建議頻繁使用 cloneNode
    // 如果想要重疊感，至少確保檔案已經 Load 完畢
    let playSound = clearAudioFile.cloneNode(true);
    playSound.volume = 0.9;
    // 為了確保 clone 出來的聲音也能播，這裡需要再次 play
    playSound.play().catch(err => {
        // 如果 clone 失敗，退而求其次使用主檔案
        console.log('消除音效重疊播放受限，嘗試主軌播放');
        clearAudioFile.currentTime = 0;
        clearAudioFile.play();
    });
}

// 確保腳本載入完畢即啟動
document.addEventListener('DOMContentLoaded', initGame);
