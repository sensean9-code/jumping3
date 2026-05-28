// ============================================
// 차원 점프 - 델타타임 적용 (모든 기기 동일 속도)
// ============================================

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const SCROLL_THRESHOLD = 250;
const CONVEYOR_IMPULSE = 6;
const CONVEYOR_DECAY = 0.92;

const HAZARD_SIZE = 24;
const HAZARD_HITBOX = 16;

const MAX_HP = 3;
const INVULNERABLE_DURATION = 1500;

const PORTAL_INTERVAL = 1000;
const PORTAL_WIDTH = 33;
const PORTAL_HEIGHT = 46;
const TRANSITION_DURATION = 1000;

const FART_JUMP = -32;

const PRICE_FART = 40000;
const PRICE_JUMP = 100000;
const PRICE_SHIELD = 250000;
const BOOSTER_DURATION = 180000;
const JUMP_BOOST_MUL = 1.5;

// ============================================
// 오디오
// ============================================
const MASTER_VOLUME = 0.9;

let audioCtx = null;
let masterGain = null;
let started = false;
let soundMuted = false;

function initAudio() {
    if (audioCtx) return;
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = soundMuted ? 0 : MASTER_VOLUME;
    masterGain.connect(audioCtx.destination);
}

function playSound(freqStart, freqEnd, duration, type, volume) {
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    osc.frequency.linearRampToValueAtTime(freqEnd, t0 + duration);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + duration);
}

function sfxJump()     { playSound(330, 660, 0.12, 'square',   0.25); }
function sfxHeart()    { playSound(660, 990, 0.18, 'sine',     0.30); }
function sfxSkin()     {
    playSound(523, 523, 0.08, 'square', 0.25);
    setTimeout(() => playSound(659, 659, 0.08, 'square', 0.25), 70);
    setTimeout(() => playSound(784, 880, 0.16, 'square', 0.28), 140);
}
function sfxDamage()   { playSound(300, 90, 0.30, 'sawtooth', 0.30); }
function sfxFart()     { playSound(180, 500, 0.25, 'sawtooth', 0.30); }
function sfxBuy()      { playSound(440, 880, 0.15, 'square',   0.30); }
function sfxFail()     { playSound(200, 150, 0.20, 'sawtooth', 0.25); }
function sfxActivate() { playSound(440, 1100, 0.25, 'square',  0.30); }

function startGame() {
    if (started) return;
    started = true;
    initAudio();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

function toggleMute() {
    soundMuted = !soundMuted;
    if (masterGain) masterGain.gain.value = soundMuted ? 0 : MASTER_VOLUME;
}

const muteBtn = { x: 400 - 40, y: 58, w: 32, h: 32 };

// ============================================
// 영구 저장 데이터
// ============================================
let coins          = parseInt(localStorage.getItem('towerCoins') || '0');
let fartAmmo       = parseInt(localStorage.getItem('towerFartAmmo') || '0');
let jumpBoosters   = parseInt(localStorage.getItem('towerJumpBoost') || '0');
let shieldBoosters = parseInt(localStorage.getItem('towerShield') || '0');
let highScore      = parseInt(localStorage.getItem('towerGameHighScore') || '0');

function saveData() {
    localStorage.setItem('towerCoins', Math.floor(coins));
    localStorage.setItem('towerFartAmmo', fartAmmo);
    localStorage.setItem('towerJumpBoost', jumpBoosters);
    localStorage.setItem('towerShield', shieldBoosters);
    localStorage.setItem('towerGameHighScore', Math.floor(highScore));
}

let jumpBoostUntil = 0;
let shieldUntil = 0;

// ============================================
// ★ 델타타임 ★
// 60fps를 기준(1.0)으로, 각 프레임이 실제 걸린 시간으로 보정
// 120Hz 폰이면 dt≈0.5, 60Hz면 dt≈1.0, 30Hz면 dt≈2.0
// ============================================
let lastFrameTime = 0;
let dt = 1;  // 이번 프레임 보정 계수

// ★ 게임 전체 속도 손잡이 (1.0 = 표준 60fps 기준, 키우면 전체가 빨라짐) ★
const GAME_SPEED = 1.6;

// ★ 디버그 표시 (확인 끝나면 false로) ★
const SHOW_DEBUG = true;

// FPS 측정용
let fpsSmooth = 60;

// ============================================
// 게임 데이터
// ============================================
const WORLDS = {
    sky:    { name: '하늘', background: '#87CEEB', platformColor: '#2ECC71', gravity: 0.35, jumpPower: -12,    portalTop: '#87CEEB', portalBottom: '#5DADE2' },
    sea:    { name: '바다', background: '#1B6CA8', platformColor: '#6BCB77', gravity: 0.25, jumpPower: -12.5,  portalTop: '#34495E', portalBottom: '#1B2A4E' },
    desert: { name: '사막', background: '#E8B973', platformColor: '#D49B47', gravity: 0.45, jumpPower: -13.4,  portalTop: '#FFD93D', portalBottom: '#F1C40F' },
    space:  { name: '우주', background: '#0B0B2A', platformColor: '#8E44AD', gravity: 0.21, jumpPower: -15.6,  portalTop: '#000000', portalBottom: '#1A1A1A' }
};

const HAZARDS_BY_WORLD = {
    sky:    { a: { kind: 'emoji',  emoji: '💩' },  b: { kind: 'emoji', emoji: '✈️' } },
    sea:    { a: { kind: 'custom', name: 'urchin' }, b: { kind: 'emoji', emoji: '🐡' } },
    desert: { a: { kind: 'custom', name: 'cactus' }, b: { kind: 'emoji', emoji: '🦂' } },
    space:  { a: { kind: 'emoji',  emoji: '☄️' }, b: { kind: 'custom', name: 'blackhole' } }
};

const SKINS = {
    default: { emoji: null,  speedMul: 1,   jumpMul: 1,   invincible: false, oneShot: false, label: '기본' },
    rabbit:  { emoji: '🐰', speedMul: 1.7, jumpMul: 1,   invincible: false, oneShot: false, label: '토끼' },
    turtle:  { emoji: '🐢', speedMul: 0.6, jumpMul: 1,   invincible: false, oneShot: false, label: '거북이' },
    frog:    { emoji: '🐸', speedMul: 1,   jumpMul: 1.4, invincible: false, oneShot: false, label: '개구리' },
    pig:     { emoji: '🐷', speedMul: 1,   jumpMul: 1,   invincible: true,  oneShot: false, label: '돼지' },
    fart:    { emoji: '💨', speedMul: 1,   jumpMul: 1,   invincible: false, oneShot: true,  label: '방구' }
};

function rollSkin() {
    const r = Math.random();
    if (r < 0.30) return 'rabbit';
    if (r < 0.60) return 'turtle';
    if (r < 0.80) return 'frog';
    if (r < 0.95) return 'pig';
    return 'fart';
}

const player = {
    x: 180, y: 300, width: 40, height: 40,
    baseSpeed: 2.5, baseJumpPower: -12,
    vy: 0, conveyorPush: 0,
    hp: MAX_HP, invulnerableUntil: 0,
    skin: 'default'
};

let platforms = [];
let decorations = [];

let gameState = 'shop';
let currentWorld = 'sky';
let transitionStartTime = 0;
let pendingWorld = null;
let transitionSwitched = false;
let nextPortalScore = PORTAL_INTERVAL;

let score = 0;
let scoreBanked = false;

const keys = { left: false, right: false };

const PLATFORM_DETAIL_COLORS = {
    spring: '#F1C40F', moving: '#3498DB', breakable: '#8B4513', conveyor: '#9B59B6'
};

function createPlatform(x, y) {
    const roll = Math.random();
    let type;
    if (roll < 0.10)      type = 'spring';
    else if (roll < 0.20) type = 'moving';
    else if (roll < 0.27) type = 'breakable';
    else if (roll < 0.40) type = 'conveyor';
    else                  type = 'normal';
    
    const platform = { x, y, width: 120, height: 15, type };
    
    if (type === 'moving') platform.vx = (Math.random() < 0.5 ? -1 : 1) * 2;
    if (type === 'conveyor') platform.direction = Math.random() < 0.5 ? -1 : 1;
    
    const canHaveExtra = type !== 'spring' && type !== 'breakable';
    if (canHaveExtra) {
        const r = Math.random();
        if (r < 0.20) {
            platform.hazard = Math.random() < 0.5 ? 'a' : 'b';
            platform.hazardOffset = 0.2 + Math.random() * 0.6;
        } else if (r < 0.25) {
            platform.pickup = 'heart';
            platform.pickupOffset = 0.2 + Math.random() * 0.6;
        } else if (r < 0.34) {
            platform.pickup = 'skin';
            platform.skinType = rollSkin();
            platform.pickupOffset = 0.2 + Math.random() * 0.6;
        }
    }
    return platform;
}

function pickNextWorld() {
    const others = Object.keys(WORLDS).filter(w => w !== currentWorld);
    return others[Math.floor(Math.random() * others.length)];
}

function addPortalNearby() {
    const candidates = platforms.filter(p =>
        p.y < 150 && p.type === 'normal' && !p.hazard && !p.pickup && !p.portal
    );
    if (candidates.length === 0) return false;
    const platform = candidates[Math.floor(Math.random() * candidates.length)];
    platform.portal = pickNextWorld();
    return true;
}

function beginRun() {
    player.x = 180; player.y = 300; player.vy = 0;
    player.conveyorPush = 0; player.hp = MAX_HP;
    player.invulnerableUntil = 0; player.skin = 'default';
    
    platforms = [
        { x: 50,  y: 550, width: 300, height: 15, type: 'normal' },
        { x: 200, y: 480, width: 120, height: 15, type: 'normal', hazard: 'b', hazardOffset: 0.3 },
        { x: 100, y: 410, width: 120, height: 15, type: 'normal', pickup: 'skin', skinType: 'rabbit', pickupOffset: 0.5 },
        { x: 220, y: 330, width: 120, height: 15, type: 'spring' },
        { x: 60,  y: 250, width: 120, height: 15, type: 'normal', hazard: 'a', hazardOffset: 0.7 },
        { x: 200, y: 180, width: 120, height: 15, type: 'normal', pickup: 'heart', pickupOffset: 0.5 },
        { x: 80,  y: 100, width: 120, height: 15, type: 'breakable' }
    ];
    
    decorations = [];
    score = 0;
    scoreBanked = false;
    currentWorld = 'sky';
    pendingWorld = null;
    transitionSwitched = false;
    nextPortalScore = PORTAL_INTERVAL;
    
    jumpBoostUntil = 0;
    shieldUntil = 0;
    
    gameState = 'playing';
}

function fireFart() {
    if (gameState !== 'playing') return;
    if (fartAmmo <= 0) { sfxFail(); return; }
    fartAmmo -= 1;
    player.vy = FART_JUMP;
    saveData();
    sfxFart();
}

function useJumpBooster() {
    if (gameState !== 'playing') return;
    if (jumpBoosters <= 0) { sfxFail(); return; }
    if (performance.now() < jumpBoostUntil) return;
    jumpBoosters -= 1;
    jumpBoostUntil = performance.now() + BOOSTER_DURATION;
    saveData();
    sfxActivate();
}

function useShield() {
    if (gameState !== 'playing') return;
    if (shieldBoosters <= 0) { sfxFail(); return; }
    if (performance.now() < shieldUntil) return;
    shieldBoosters -= 1;
    shieldUntil = performance.now() + BOOSTER_DURATION;
    saveData();
    sfxActivate();
}

const shopButtons = {
    fart:   { x: 60, y: 200, w: 280, h: 60 },
    jump:   { x: 60, y: 280, w: 280, h: 60 },
    shield: { x: 60, y: 360, w: 280, h: 60 },
    start:  { x: 60, y: 470, w: 280, h: 60 }
};

function tryBuy(kind) {
    if (kind === 'fart') {
        if (coins >= PRICE_FART) { coins -= PRICE_FART; fartAmmo += 1; saveData(); sfxBuy(); }
        else sfxFail();
    } else if (kind === 'jump') {
        if (coins >= PRICE_JUMP) { coins -= PRICE_JUMP; jumpBoosters += 1; saveData(); sfxBuy(); }
        else sfxFail();
    } else if (kind === 'shield') {
        if (coins >= PRICE_SHIELD) { coins -= PRICE_SHIELD; shieldBoosters += 1; saveData(); sfxBuy(); }
        else sfxFail();
    }
}

// ============================================
// 입력
// ============================================
window.addEventListener('keydown', (e) => {
    if (!started) startGame();
    if (e.code === 'KeyA') keys.left = true;
    if (e.code === 'KeyD') keys.right = true;
    if (e.code === 'KeyM') toggleMute();
    if (e.code === 'KeyQ') fireFart();
    if (e.code === 'KeyE') useJumpBooster();
    if (e.code === 'KeyW') useShield();
    if (e.code === 'KeyR' && gameState === 'gameover') gameState = 'shop';
});

window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyA') keys.left = false;
    if (e.code === 'KeyD') keys.right = false;
});

const btnLeft = document.getElementById('btn-left');
const btnRight = document.getElementById('btn-right');
const btnFart = document.getElementById('btn-fart');
const btnJump = document.getElementById('btn-jump');
const btnShield = document.getElementById('btn-shield');

function bindButton(btn, onStart, onEnd) {
    if (!btn) return;
    btn.addEventListener('touchstart', (e) => { e.preventDefault(); startGame(); onStart(); }, { passive: false });
    btn.addEventListener('touchend',   (e) => { e.preventDefault(); if (onEnd) onEnd(); }, { passive: false });
    btn.addEventListener('touchcancel',(e) => { e.preventDefault(); if (onEnd) onEnd(); }, { passive: false });
    btn.addEventListener('mousedown',  (e) => { e.preventDefault(); startGame(); onStart(); });
    btn.addEventListener('mouseup',    () => { if (onEnd) onEnd(); });
    btn.addEventListener('mouseleave', () => { if (onEnd) onEnd(); });
}

bindButton(btnLeft,   () => keys.left = true,  () => keys.left = false);
bindButton(btnRight,  () => keys.right = true, () => keys.right = false);
bindButton(btnFart,   () => fireFart(),        null);
bindButton(btnJump,   () => useJumpBooster(),  null);
bindButton(btnShield, () => useShield(),       null);

function getCanvasPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
        x: (clientX - rect.left) / rect.width * canvas.width,
        y: (clientY - rect.top) / rect.height * canvas.height
    };
}

function pointInRect(pt, r) {
    return pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h;
}

function handleCanvasTap(pt, e) {
    if (pt.x >= muteBtn.x && pt.x <= muteBtn.x + muteBtn.w &&
        pt.y >= muteBtn.y && pt.y <= muteBtn.y + muteBtn.h) {
        e.preventDefault();
        if (!audioCtx) startGame();
        toggleMute();
        return;
    }
    
    if (!started) { e.preventDefault(); startGame(); }
    
    if (gameState === 'shop') {
        e.preventDefault();
        if (pointInRect(pt, shopButtons.fart))   tryBuy('fart');
        else if (pointInRect(pt, shopButtons.jump))   tryBuy('jump');
        else if (pointInRect(pt, shopButtons.shield)) tryBuy('shield');
        else if (pointInRect(pt, shopButtons.start))  beginRun();
        return;
    }
    
    if (gameState === 'gameover') {
        e.preventDefault();
        gameState = 'shop';
        return;
    }
}

canvas.addEventListener('touchstart', (e) => {
    const touch = e.touches[0] || e.changedTouches[0];
    const pt = getCanvasPoint(touch.clientX, touch.clientY);
    handleCanvasTap(pt, e);
}, { passive: false });

canvas.addEventListener('mousedown', (e) => {
    const pt = getCanvasPoint(e.clientX, e.clientY);
    handleCanvasTap(pt, e);
});

function spawnPlatformsAbove() {
    let topY = canvas.height;
    for (const p of platforms) if (p.y < topY) topY = p.y;
    while (topY > -50) {
        topY -= 70 + Math.random() * 40;
        const newX = Math.random() * (canvas.width - 120);
        platforms.push(createPlatform(newX, topY));
    }
}

let lastDecorationSpawn = 0;
function maybeSpawnDecoration(now) {
    let interval, item = null;
    if (currentWorld === 'sea') {
        interval = 2500 + Math.random() * 2000;
        if (now - lastDecorationSpawn < interval) return;
        const fromLeft = Math.random() < 0.5;
        item = { kind: 'emoji', emoji: Math.random() < 0.5 ? '🐠' : '🐟',
            x: fromLeft ? -40 : canvas.width + 40, y: 100 + Math.random() * 400,
            vx: fromLeft ? (1 + Math.random() * 1.5) : -(1 + Math.random() * 1.5), flip: !fromLeft, size: 32 };
    } else if (currentWorld === 'space') {
        interval = 300;
        if (now - lastDecorationSpawn < interval) return;
        item = { kind: 'star', x: Math.random() * canvas.width, y: -10, vy: 0.3 + Math.random() * 0.5, vx: 0, size: 1 + Math.random() * 2 };
    } else if (currentWorld === 'desert') {
        interval = 4000 + Math.random() * 3000;
        if (now - lastDecorationSpawn < interval) return;
        item = { kind: 'emoji', emoji: '🌾', x: -40, y: 450 + Math.random() * 100, vx: 2 + Math.random(), flip: false, size: 28 };
    } else {
        interval = 5000 + Math.random() * 3000;
        if (now - lastDecorationSpawn < interval) return;
        item = { kind: 'emoji', emoji: '☁️', x: -50, y: 50 + Math.random() * 200, vx: 0.4, flip: false, size: 32 };
    }
    if (item) { lastDecorationSpawn = now; decorations.push(item); }
}

function updateDecorations() {
    for (const d of decorations) {
        if (d.vx !== undefined) d.x += d.vx * dt;
        if (d.vy !== undefined) d.y += d.vy * dt;
    }
    decorations = decorations.filter(d =>
        d.x > -100 && d.x < canvas.width + 100 && d.y > -50 && d.y < canvas.height + 50
    );
}

function getExtraRect(platform, offset) {
    const cx = platform.x + platform.width * offset;
    return { x: cx - HAZARD_HITBOX / 2, y: platform.y - HAZARD_HITBOX, width: HAZARD_HITBOX, height: HAZARD_HITBOX };
}

function rectOverlap(player, rect) {
    return (
        player.x + player.width > rect.x &&
        player.x < rect.x + rect.width &&
        player.y + player.height > rect.y &&
        player.y < rect.y + rect.height
    );
}

function getPortalRect(platform) {
    return { x: platform.x + platform.width / 2 - PORTAL_WIDTH / 2, y: platform.y - PORTAL_HEIGHT, width: PORTAL_WIDTH, height: PORTAL_HEIGHT };
}

function startWorldTransition(target) {
    gameState = 'transition';
    transitionStartTime = performance.now();
    pendingWorld = target;
    transitionSwitched = false;
}

function endRun() {
    gameState = 'gameover';
    if (!scoreBanked) {
        coins += Math.floor(score);
        if (score > highScore) highScore = score;
        scoreBanked = true;
        saveData();
    }
}

function update() {
    const now = performance.now();
    
    if (!started) return;
    if (gameState === 'shop' || gameState === 'gameover') return;
    
    if (gameState === 'transition') {
        const elapsed = now - transitionStartTime;
        if (elapsed >= TRANSITION_DURATION / 2 && !transitionSwitched) {
            currentWorld = pendingWorld;
            transitionSwitched = true;
            decorations = [];
        }
        if (elapsed >= TRANSITION_DURATION) {
            gameState = 'playing';
            pendingWorld = null;
        }
        return;
    }
    
    if (gameState !== 'playing') return;
    
    const world = WORLDS[currentWorld];
    const skin = SKINS[player.skin];
    
    const jumpBoostActive = now < jumpBoostUntil;
    const shieldActive = now < shieldUntil;
    const jumpFactor = jumpBoostActive ? JUMP_BOOST_MUL : 1;
    
    // ★ 이동: dt로 보정 ★
    const moveSpeed = player.baseSpeed * skin.speedMul * dt;
    if (keys.left) player.x -= moveSpeed;
    if (keys.right) player.x += moveSpeed;
    
    player.x += player.conveyorPush * dt;
    player.conveyorPush *= Math.pow(CONVEYOR_DECAY, dt);
    if (Math.abs(player.conveyorPush) < 0.1) player.conveyorPush = 0;
    
    if (player.x + player.width < 0) player.x = canvas.width;
    if (player.x > canvas.width) player.x = -player.width;
    
    // ★ 중력/위치: dt로 보정 ★
    player.vy += world.gravity * dt;
    player.y += player.vy * dt;
    
    for (const p of platforms) {
        if (p.type === 'moving') {
            p.x += p.vx * dt;
            if (p.x <= 0) { p.x = 0; p.vx *= -1; }
            if (p.x + p.width >= canvas.width) { p.x = canvas.width - p.width; p.vx *= -1; }
        }
    }
    
    if (player.vy > 0) {
        for (const platform of platforms) {
            const playerBottom = player.y + player.height;
            // ★ 이번 프레임 이동량(vy*dt)으로 이전 위치 계산 ★
            const playerPrevBottom = playerBottom - player.vy * dt;
            const horizontalOverlap =
                player.x + player.width > platform.x &&
                player.x < platform.x + platform.width;
            const crossedTop =
                playerPrevBottom <= platform.y &&
                playerBottom >= platform.y;
            if (horizontalOverlap && crossedTop) {
                player.y = platform.y - player.height;
                if (platform.type === 'spring') player.vy = world.jumpPower * 1.6 * skin.jumpMul * jumpFactor;
                else player.vy = world.jumpPower * skin.jumpMul * jumpFactor;
                if (platform.type === 'breakable') platform.broken = true;
                if (platform.type === 'conveyor') player.conveyorPush = platform.direction * CONVEYOR_IMPULSE;
                sfxJump();
                break;
            }
        }
    }
    
    for (const platform of platforms) {
        if (!platform.portal) continue;
        const pr = getPortalRect(platform);
        if (rectOverlap(player, pr)) {
            const target = platform.portal;
            nextPortalScore = Math.floor(score) + PORTAL_INTERVAL;
            platform.portal = null;
            startWorldTransition(target);
            return;
        }
    }
    
    if (now > player.invulnerableUntil && !skin.invincible && !shieldActive) {
        for (const platform of platforms) {
            if (!platform.hazard) continue;
            const hz = getExtraRect(platform, platform.hazardOffset);
            if (rectOverlap(player, hz)) {
                player.hp -= 1;
                player.invulnerableUntil = now + INVULNERABLE_DURATION;
                sfxDamage();
                if (player.hp <= 0) endRun();
                break;
            }
        }
    }
    
    for (const platform of platforms) {
        if (!platform.pickup) continue;
        const hz = getExtraRect(platform, platform.pickupOffset);
        if (rectOverlap(player, hz)) {
            if (platform.pickup === 'heart') {
                if (player.hp < MAX_HP) player.hp += 1;
                sfxHeart();
            } else if (platform.pickup === 'skin') {
                const newSkin = platform.skinType;
                if (newSkin === 'fart') {
                    player.vy = FART_JUMP;
                    player.skin = 'default';
                } else {
                    player.skin = newSkin;
                }
                sfxSkin();
            }
            platform.pickup = null;
        }
    }
    
    if (player.y < SCROLL_THRESHOLD) {
        const diff = SCROLL_THRESHOLD - player.y;
        player.y = SCROLL_THRESHOLD;
        for (const platform of platforms) platform.y += diff;
        score += diff;
    }
    
    platforms = platforms.filter(p => !p.broken && p.y <= canvas.height);
    spawnPlatformsAbove();
    
    if (Math.floor(score) >= nextPortalScore) {
        const success = addPortalNearby();
        if (success) nextPortalScore += PORTAL_INTERVAL;
    }
    
    maybeSpawnDecoration(now);
    updateDecorations();
    
    if (player.y > canvas.height) endRun();
}

// ============================================
// 그리기
// ============================================
function drawPlayer() {
    const now = performance.now();
    const shieldActive = now < shieldUntil;
    const isInvulnerable = now < player.invulnerableUntil;
    
    if (!shieldActive && isInvulnerable && Math.floor(now / 100) % 2 !== 0) return;
    if (!shieldActive && isInvulnerable) ctx.globalAlpha = 0.5;
    
    const skin = SKINS[player.skin];
    const cx = player.x + player.width / 2;
    const cy = player.y + player.height / 2;
    
    if (shieldActive) {
        ctx.fillStyle = 'rgba(100, 200, 255, 0.35)';
        ctx.beginPath();
        ctx.arc(cx, cy, 28, 0, Math.PI * 2);
        ctx.fill();
    }
    
    if (skin.emoji === null) {
        ctx.fillStyle = '#FF6B6B';
        ctx.fillRect(player.x, player.y, player.width, player.height);
    } else {
        ctx.font = '38px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(skin.emoji, cx, cy + 2);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
    }
    ctx.globalAlpha = 1.0;
}

function drawSeaUrchin(cx, cy) {
    const bodyRadius = HAZARD_SIZE * 0.28;
    const spikeLength = HAZARD_SIZE * 0.4;
    ctx.strokeStyle = '#1A1A2E'; ctx.lineWidth = 1.8;
    for (let i = 0; i < 12; i++) {
        const angle = (i / 12) * Math.PI * 2;
        const innerR = bodyRadius * 0.6;
        const outerR = bodyRadius + spikeLength;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR);
        ctx.lineTo(cx + Math.cos(angle) * outerR, cy + Math.sin(angle) * outerR);
        ctx.stroke();
    }
    ctx.fillStyle = '#3D1F4A';
    ctx.beginPath(); ctx.arc(cx, cy, bodyRadius, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6B3B7A';
    ctx.beginPath(); ctx.arc(cx - bodyRadius * 0.3, cy - bodyRadius * 0.3, bodyRadius * 0.35, 0, Math.PI * 2); ctx.fill();
}

function drawCactus(cx, cy) {
    const baseY = cy + HAZARD_SIZE / 2;
    const topY = cy - HAZARD_SIZE / 2;
    ctx.fillStyle = '#2E7D32';
    ctx.fillRect(cx - 3, topY + 2, 6, HAZARD_SIZE - 2);
    ctx.beginPath(); ctx.arc(cx, topY + 2, 3, Math.PI, 0); ctx.fill();
    ctx.fillRect(cx - 8, cy - 4, 3, 8); ctx.fillRect(cx - 8, cy - 4, 6, 3);
    ctx.fillRect(cx + 5, cy - 8, 3, 10); ctx.fillRect(cx + 2, cy - 8, 6, 3);
    ctx.fillStyle = '#FFF';
    for (let y = topY + 4; y < baseY; y += 4) { ctx.fillRect(cx - 1, y, 1, 1); ctx.fillRect(cx + 1, y, 1, 1); }
}

function drawBlackHole(cx, cy) {
    const t = performance.now() / 300;
    const r = HAZARD_SIZE * 0.4;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 1.5);
    grad.addColorStop(0, 'rgba(120, 80, 200, 0)');
    grad.addColorStop(0.5, 'rgba(120, 80, 200, 0.4)');
    grad.addColorStop(1, 'rgba(120, 80, 200, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(200, 150, 255, 0.7)'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        const startAngle = t + (i * Math.PI * 2 / 3);
        ctx.arc(cx, cy, r * 0.7, startAngle, startAngle + Math.PI);
        ctx.stroke();
    }
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2); ctx.fill();
}

function drawPortal(platform) {
    const pr = getPortalRect(platform);
    const cx = pr.x + pr.width / 2;
    const cy = pr.y + pr.height / 2;
    const destWorld = WORLDS[platform.portal];
    const grad = ctx.createLinearGradient(pr.x, pr.y, pr.x, pr.y + pr.height);
    grad.addColorStop(0, destWorld.portalTop);
    grad.addColorStop(1, destWorld.portalBottom);
    ctx.fillStyle = grad;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(pr.x, pr.y, pr.width, pr.height, 7);
    else ctx.rect(pr.x, pr.y, pr.width, pr.height);
    ctx.fill();
    if (platform.portal === 'space') {
        ctx.fillStyle = '#FFF';
        const seed = pr.x + pr.y;
        for (let i = 0; i < 8; i++) {
            const sx = pr.x + 4 + ((seed * (i+1)) % (pr.width - 8));
            const sy = pr.y + 4 + ((seed * (i+3)) % (pr.height - 8));
            ctx.beginPath(); ctx.arc(sx, sy, 0.8, 0, Math.PI * 2); ctx.fill();
        }
    }
    const t = performance.now() / 500;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(t);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, 10 - i * 3, i * Math.PI / 3, i * Math.PI / 3 + Math.PI);
        ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#34495E';
    ctx.fillRect(pr.x - 3, pr.y - 3, pr.width + 6, 5);
}

function drawPlatform(platform) {
    const worldColor = WORLDS[currentWorld].platformColor;
    if (platform.type === 'normal') ctx.fillStyle = worldColor;
    else ctx.fillStyle = PLATFORM_DETAIL_COLORS[platform.type] || worldColor;
    ctx.fillRect(platform.x, platform.y, platform.width, platform.height);
    
    if (platform.type === 'spring') {
        ctx.fillStyle = '#000';
        ctx.fillRect(platform.x + platform.width / 2 - 10, platform.y - 4, 20, 4);
    }
    if (platform.type === 'conveyor') {
        ctx.fillStyle = '#FFF';
        const cy = platform.y + platform.height / 2;
        const dir = platform.direction;
        for (let i = 0; i < 3; i++) {
            const cx = platform.x + 25 + i * 35;
            ctx.beginPath();
            if (dir > 0) { ctx.moveTo(cx - 5, cy - 4); ctx.lineTo(cx + 5, cy); ctx.lineTo(cx - 5, cy + 4); }
            else { ctx.moveTo(cx + 5, cy - 4); ctx.lineTo(cx - 5, cy); ctx.lineTo(cx + 5, cy + 4); }
            ctx.closePath(); ctx.fill();
        }
    }
    
    if (platform.hazard) {
        const spec = HAZARDS_BY_WORLD[currentWorld][platform.hazard];
        const cx = platform.x + platform.width * platform.hazardOffset;
        if (spec.kind === 'emoji') {
            ctx.font = HAZARD_SIZE + 'px sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
            ctx.fillText(spec.emoji, cx, platform.y);
            ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
        } else if (spec.name === 'urchin') drawSeaUrchin(cx, platform.y - HAZARD_SIZE / 2);
        else if (spec.name === 'cactus') drawCactus(cx, platform.y - HAZARD_SIZE / 2);
        else if (spec.name === 'blackhole') drawBlackHole(cx, platform.y - HAZARD_SIZE / 2);
    }
    
    if (platform.pickup === 'heart') {
        ctx.font = HAZARD_SIZE + 'px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        const cx = platform.x + platform.width * platform.pickupOffset;
        ctx.fillText('❤️', cx, platform.y);
        ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    } else if (platform.pickup === 'skin') {
        const emoji = SKINS[platform.skinType].emoji;
        const cx = platform.x + platform.width * platform.pickupOffset;
        ctx.font = HAZARD_SIZE + 'px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.save(); ctx.shadowColor = '#FFD700'; ctx.shadowBlur = 8;
        ctx.fillText(emoji, cx, platform.y);
        ctx.restore();
        ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    }
    
    if (platform.portal) drawPortal(platform);
}

function drawDecorations() {
    for (const d of decorations) {
        if (d.kind === 'emoji') {
            ctx.font = d.size + 'px sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            if (d.flip) {
                ctx.save(); ctx.translate(d.x, d.y); ctx.scale(-1, 1);
                ctx.fillText(d.emoji, 0, 0); ctx.restore();
            } else ctx.fillText(d.emoji, d.x, d.y);
        } else if (d.kind === 'star') {
            ctx.fillStyle = '#FFF';
            ctx.beginPath(); ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2); ctx.fill();
        }
    }
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
}

function drawShopButton(r, label, price, affordable) {
    ctx.fillStyle = affordable ? '#2C3E50' : '#222';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(r.x, r.y, r.w, r.h, 10);
    else ctx.rect(r.x, r.y, r.w, r.h);
    ctx.fill();
    ctx.strokeStyle = affordable ? '#5DADE2' : '#444';
    ctx.lineWidth = 2;
    ctx.stroke();
    
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = affordable ? '#FFF' : '#777';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(label, r.x + 14, r.y + 22);
    
    ctx.fillStyle = affordable ? '#FFD700' : '#665500';
    ctx.font = '14px sans-serif';
    ctx.fillText('가격: ' + price.toLocaleString() + ' 코인', r.x + 14, r.y + 44);
    
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
}

function drawShop() {
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFF';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('🛒 상점', canvas.width / 2, 70);
    
    ctx.fillStyle = '#FFD700';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('💰 ' + Math.floor(coins).toLocaleString() + ' 코인', canvas.width / 2, 115);
    
    ctx.font = '13px sans-serif';
    ctx.fillStyle = '#AAA';
    ctx.fillText('점수가 코인으로 쌓여요. 아이템을 사서 강해지세요!', canvas.width / 2, 150);
    
    drawShopButton(shopButtons.fart,   '💨 방구탄  (보유 ' + fartAmmo + ')',          PRICE_FART,   coins >= PRICE_FART);
    drawShopButton(shopButtons.jump,   '🚀 점프1.5배 3분  (보유 ' + jumpBoosters + ')', PRICE_JUMP,   coins >= PRICE_JUMP);
    drawShopButton(shopButtons.shield, '🛡️ 무적 3분  (보유 ' + shieldBoosters + ')',    PRICE_SHIELD, coins >= PRICE_SHIELD);
    
    const s = shopButtons.start;
    ctx.fillStyle = '#27AE60';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(s.x, s.y, s.w, s.h, 10);
    else ctx.rect(s.x, s.y, s.w, s.h);
    ctx.fill();
    ctx.fillStyle = '#FFF';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('▶ 게임 시작', s.x + s.w / 2, s.y + s.h / 2);
    ctx.textBaseline = 'alphabetic';
    
    ctx.font = '12px sans-serif';
    ctx.fillStyle = '#9DD';
    ctx.fillText('게임 중 사용:  방구 Q · 점프 E · 무적 W  (또는 버튼)', canvas.width / 2, 555);
    
    ctx.textAlign = 'left';
}

function draw() {
    if (gameState === 'shop') {
        drawShop();
        ctx.font = '24px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#FFF';
        ctx.fillText(soundMuted ? '🔇' : '🔊', muteBtn.x + muteBtn.w / 2, muteBtn.y + muteBtn.h / 2);
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        
        if (!started) {
            ctx.fillStyle = 'rgba(0,0,0,0.6)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.textAlign = 'center';
            ctx.fillStyle = '#FFF';
            ctx.font = 'bold 30px sans-serif';
            ctx.fillText('차원 점프', canvas.width / 2, 280);
            ctx.font = '18px sans-serif';
            ctx.fillText('화면을 탭하여 시작', canvas.width / 2, 330);
            ctx.textAlign = 'left';
        }
        return;
    }
    
    ctx.fillStyle = WORLDS[currentWorld].background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    drawDecorations();
    for (const platform of platforms) drawPlatform(platform);
    drawPlayer();
    
    const now = performance.now();
    const textColor = (currentWorld === 'space') ? '#FFF' : '#222';
    ctx.fillStyle = textColor;
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('높이: ' + Math.floor(score), 10, 30);
    
    // ★ 디버그: FPS / dt 표시 (확인용) ★
    if (SHOW_DEBUG) {
        ctx.fillStyle = '#FF0000';
        ctx.font = 'bold 14px monospace';
        ctx.textAlign = 'right';
        ctx.fillText('FPS:' + Math.round(fpsSmooth) + ' dt:' + dt.toFixed(2) + ' x' + GAME_SPEED, canvas.width - 10, 75);
        ctx.fillStyle = textColor;
        ctx.textAlign = 'left';
    }
    
    ctx.font = '22px sans-serif';
    let heartString = '';
    for (let i = 0; i < MAX_HP; i++) heartString += i < player.hp ? '❤️' : '🖤';
    ctx.fillText(heartString, 10, 60);
    
    let infoY = 85;
    if (player.skin !== 'default') {
        ctx.font = '14px sans-serif';
        ctx.fillStyle = textColor;
        ctx.fillText(SKINS[player.skin].emoji + ' ' + SKINS[player.skin].label, 10, infoY);
        infoY += 22;
    }
    ctx.font = '14px sans-serif';
    ctx.fillStyle = textColor;
    ctx.fillText('💨 x' + fartAmmo + '   🚀 x' + jumpBoosters + '   🛡️ x' + shieldBoosters, 10, infoY);
    infoY += 22;
    if (now < jumpBoostUntil) {
        const sec = Math.ceil((jumpBoostUntil - now) / 1000);
        ctx.fillText('🚀 ' + sec + 's', 10, infoY); infoY += 22;
    }
    if (now < shieldUntil) {
        const sec = Math.ceil((shieldUntil - now) / 1000);
        ctx.fillText('🛡️ ' + sec + 's', 10, infoY); infoY += 22;
    }
    
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(WORLDS[currentWorld].name, canvas.width - 10, 25);
    ctx.fillText('💰 ' + Math.floor(coins).toLocaleString(), canvas.width - 10, 45);
    
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = textColor;
    ctx.fillText(soundMuted ? '🔇' : '🔊', muteBtn.x + muteBtn.w / 2, muteBtn.y + muteBtn.h / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    
    if (gameState === 'transition') {
        const elapsed = now - transitionStartTime;
        const halfDuration = TRANSITION_DURATION / 2;
        let alpha;
        if (elapsed < halfDuration) alpha = elapsed / halfDuration;
        else alpha = 1 - (elapsed - halfDuration) / halfDuration;
        ctx.fillStyle = 'rgba(255, 255, 255, ' + alpha + ')';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    
    if (gameState === 'gameover') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#FF6B6B';
        ctx.font = 'bold 46px sans-serif';
        ctx.fillText('GAME OVER', canvas.width / 2, 190);
        ctx.fillStyle = 'white';
        ctx.font = 'bold 26px sans-serif';
        ctx.fillText('이번 점수: ' + Math.floor(score), canvas.width / 2, 250);
        ctx.fillStyle = '#FFD700';
        ctx.font = 'bold 20px sans-serif';
        ctx.fillText('💰 ' + Math.floor(coins).toLocaleString() + ' 코인 보유', canvas.width / 2, 295);
        if (score >= highScore && score > 0) {
            ctx.fillStyle = '#FFD700';
            ctx.font = 'bold 20px sans-serif';
            ctx.fillText('★ 신기록! ★', canvas.width / 2, 335);
        }
        ctx.fillStyle = 'white';
        ctx.font = '16px sans-serif';
        ctx.fillText('최고 기록: ' + Math.floor(highScore), canvas.width / 2, 375);
        ctx.font = '17px sans-serif';
        ctx.fillStyle = '#9DD';
        ctx.fillText('화면 터치 / R 키 → 상점으로', canvas.width / 2, 440);
        ctx.textAlign = 'left';
    }
    
    ctx.textAlign = 'left';
}

// ============================================
// ★ 게임 루프 (델타타임 계산) ★
// ============================================
function gameLoop(timestamp) {
    // 첫 프레임 초기화
    if (!lastFrameTime) lastFrameTime = timestamp;
    
    // 이번 프레임이 실제로 걸린 시간(ms)
    const elapsed = timestamp - lastFrameTime;
    lastFrameTime = timestamp;
    
    // FPS 측정 (부드럽게 평균)
    if (elapsed > 0) {
        const instantFps = 1000 / elapsed;
        fpsSmooth = fpsSmooth * 0.9 + instantFps * 0.1;
    }
    
    // 60fps(16.67ms)를 기준 1.0으로 보정 + 전체 속도 손잡이
    dt = (elapsed / (1000 / 60)) * GAME_SPEED;
    
    // 탭 전환 등으로 프레임이 크게 튀면 물리 폭주 방지
    if (dt > 3 * GAME_SPEED) dt = 3 * GAME_SPEED;
    if (dt <= 0) dt = GAME_SPEED;
    
    update();
    draw();
    requestAnimationFrame(gameLoop);
}

requestAnimationFrame(gameLoop);
