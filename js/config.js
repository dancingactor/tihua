// 展品設定：詩句、可捏合詞彙、手勢、畫面區域、時間參數

// 每句：文字、可捏合詞彙（start/len 為字元索引）、題詩手勢、顯影區域
export const POEM = [
  {
    text: '雲低松暗影蒼蒼',
    words: [
      { key: 'cloud', label: '雲', start: 0, len: 1 },
      { key: 'pine', label: '松', start: 2, len: 1 },
    ],
    gesture: 'pressDown',
    reveal: ['mountain', 'cloud', 'pine'],
  },
  {
    text: '對語幽人夜閣凉',
    words: [
      { key: 'scholars', label: '幽人', start: 2, len: 2 },
      { key: 'pavilion', label: '夜閣', start: 4, len: 2 },
    ],
    gesture: 'victory',
    reveal: ['pavilion', 'people'],
  },
  {
    text: '抱膝奚僮權假寐',
    words: [
      { key: 'boy', label: '奚僮', start: 2, len: 2 },
      { key: 'doze', label: '假寐', start: 5, len: 2 },
    ],
    gesture: 'point',
    reveal: ['boy'],
  },
  {
    text: '黑甜鄉裡趣偏長',
    words: [{ key: 'dream', label: '黑甜鄉', start: 0, len: 3 }],
    gesture: 'sweep',
    reveal: ['all'],
  },
];

// 四種題詩手勢：形狀或動勢對應詩意
export const GESTURES = {
  pressDown: {
    icon: '✋ ↓',
    name: '掌落雲低',
    how: '張開手掌，由上往下緩緩壓落',
    why: '如雲層低垂、松影沉暗',
  },
  victory: {
    icon: '✌️',
    name: '二指對語',
    how: '比出食指與中指，停留片刻',
    why: '兩指並立，如二位幽人對坐相語',
  },
  point: {
    icon: '☝️',
    name: '豎指噤聲',
    how: '豎起食指（如「噓」），停留片刻',
    why: '輕聲，莫驚醒屋簷下假寐的童子',
  },
  sweep: {
    icon: '✋ ↔',
    name: '橫掌入夢',
    how: '張開手掌，由一側緩緩橫掃到另一側',
    why: '夢鄉綿長，夜色隨掌鋪展',
  },
};

// 畫面區域（以畫幅寬高為 1 的正規化座標）。
// 這組預設值對應內建示意底圖；換成原作圖檔後，請按 E 進入區域校正。
export const DEFAULT_REGIONS = {
  mountain: { x: 0.0, y: 0.06, w: 1.0, h: 0.24 },
  cloud: { x: 0.0, y: 0.25, w: 1.0, h: 0.17 },
  pine: { x: 0.06, y: 0.34, w: 0.5, h: 0.46 },
  pavilion: { x: 0.46, y: 0.56, w: 0.45, h: 0.2 },
  people: { x: 0.55, y: 0.655, w: 0.25, h: 0.085 },
  boy: { x: 0.415, y: 0.68, w: 0.085, h: 0.06 },
};

export const REGION_LABELS = {
  mountain: '遠山',
  cloud: '雲',
  pine: '松',
  pavilion: '夜閣（軒宇）',
  people: '幽人（二士人）',
  boy: '奚僮',
};

// 落款文字與印文
export const SIGNATURE = '丙午冬日　觀者敬題';
export const SEAL_TEXT = ['詩', '畫', '同', '游']; // 右行上下、左行上下

export const TIMING = {
  holdGesture: 700, // 靜態手勢需維持 ms
  dwell: 3000, // 備案：手停在引導點的時間 ms
  wordCooldown: 4500, // 每個詞彙的冷卻 ms
  autoNextHint: 9000, // 顯影後多久提示下一句 ms
  fistLock: 2000, // 握拳多久印章淺影凝實（鎖定）
  fistAutoStamp: 5000, // 單手備案：握拳多久自動蓋章
  freezeAfterStamp: 2500,
  fadeOut: 3000,
  idleTimeout: 40000, // 中途無人多久回到待機
};
