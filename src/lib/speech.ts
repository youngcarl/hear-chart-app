/**
 * 两路输出：
 * 1. aria-live 区域 —— 给读屏软件（NVDA、VoiceOver、争渡等）读
 * 2. 浏览器自带语音 —— 给没开读屏的人（比如评委）听；开着读屏时应关掉，否则会读两遍
 */
let live: HTMLElement | null = null;

export function bindLive(el: HTMLElement | null) {
  live = el;
}

let announceTimer = 0;
let pendingTimer = 0;

export function stopSpeech() {
  window.clearTimeout(announceTimer);
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

/** 延迟朗读（先听音效，再读数值）；只保留最后一个待播任务 */
export function scheduleSpeech(task: () => void, delay = 220) {
  window.clearTimeout(pendingTimer);
  pendingTimer = window.setTimeout(() => {
    pendingTimer = 0;
    task();
  }, delay);
}

/** 取消尚未执行的延迟朗读（关闭浏览器语音、停止或切图时调用） */
export function cancelPendingSpeech() {
  window.clearTimeout(pendingTimer);
  pendingTimer = 0;
}

/** 只写 aria-live，保证同一句话重复时读屏也会再读 */
function announce(text: string) {
  if (!live) return;
  const el = live;
  // 连续两次播报时只保留最后一句，避免 30ms 窗口内互相清空
  window.clearTimeout(announceTimer);
  el.textContent = '';
  announceTimer = window.setTimeout(() => {
    el.textContent = text;
  }, 30);
}

function voicePriority(voice: SpeechSynthesisVoice): number {
  const mainlandMandarin = /^(zh|cmn)[-_](CN|Hans)([-_]|$)/i.test(voice.lang);
  const label = `${voice.name} ${voice.voiceURI}`;
  const quality = /\bsiri\b/i.test(label) ? 20
    : /natural|enhanced|premium|自然|增强|增強|高品质|高品質/i.test(label) ? 10 : 0;
  return (mainlandMandarin ? 100 : 0) + quality + Number(voice.default === true);
}

function chineseVoices(): SpeechSynthesisVoice[] {
  return (window.speechSynthesis?.getVoices() ?? [])
    .filter((voice) => /^(zh|cmn|yue)([-_]|$)/i.test(voice.lang))
    .sort((a, b) => voicePriority(b) - voicePriority(a));
}

function makeUtterance(text: string, voiceURI: string): SpeechSynthesisUtterance {
  const voices = chineseVoices();
  const voice = voices.find((item) => item.voiceURI === voiceURI) ?? voices[0];
  const u = new SpeechSynthesisUtterance(text);
  u.lang = voice?.lang ?? 'zh-CN';
  u.rate = 1;
  if (voice) u.voice = voice;
  return u;
}

function speakNow(text: string, voiceURI: string) {
  if (!('speechSynthesis' in window)) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  synth.speak(makeUtterance(text, voiceURI));
}

export function say(text: string, useTts: boolean, voiceURI = '') {
  announce(text);
  if (useTts) speakNow(text, voiceURI);
}

/** 朗读并等到结束（或估算的结束时间）；体验流程需要按顺序说话 */
export function sayAsync(text: string, useTts: boolean, voiceURI = ''): Promise<void> {
  announce(text);
  if (!useTts || !('speechSynthesis' in window)) {
    const wait = 600 + text.length * 140;
    return new Promise((resolve) => window.setTimeout(resolve, wait));
  }
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = makeUtterance(text, voiceURI);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(fallback);
      resolve();
    };
    // 某些浏览器不触发 onend，兜底避免体验卡住；封顶 24 秒，长文本也不会拖住流程
    const fallback = window.setTimeout(finish, Math.min(24000, Math.max(6000, text.length * 350)));
    u.onend = finish;
    u.onerror = finish;
    synth.speak(u);
  });
}

/** iOS 等平台要在用户手势里先说过一次，后续语音才不会被拦截 */
export function unlockSpeech() {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance('');
  u.volume = 0;
  window.speechSynthesis.speak(u);
}

/** 浏览器可能在页面加载后才提供语音列表，系统安装新声音也会更新列表。 */
export function watchChineseVoices(onVoices: (voices: SpeechSynthesisVoice[]) => void): () => void {
  const synth = window.speechSynthesis;
  const initial = chineseVoices();
  if (!synth || initial.length > 0) onVoices(initial);
  const refresh = () => onVoices(chineseVoices());
  synth?.addEventListener('voiceschanged', refresh);
  const timeout = initial.length === 0 ? window.setTimeout(refresh, 1000) : undefined;
  return () => {
    window.clearTimeout(timeout);
    synth?.removeEventListener('voiceschanged', refresh);
  };
}

export function isWeChat(): boolean {
  return /MicroMessenger/i.test(window.navigator.userAgent);
}
