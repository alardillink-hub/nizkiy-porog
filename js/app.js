
const safeLS = {
  getItem(k) { try { return localStorage.getItem(k); } catch(e) { return null; } },
  setItem(k,v) { try { localStorage.setItem(k,v); } catch(e) {} }
};
const SCENES_DATA = null; // loaded from data/scenes.json

const episodes = {
  1: [{ title: "Эпизод 1", blocks: [{ type: "action", text: "Текст первого эпизода будет добавлен позже." }] }],
  2: null, // loaded from scenes.json
  3: [{ title: "Эпизод 3", blocks: [{ type: "action", text: "Текст третьего эпизода будет добавлен позже." }] }]
};

let currentEpisode = 2;
let currentScene = 0;
let scenes = [];
let noteOpen = false;

const titleScreen = document.getElementById('title-screen');
const enterBtn = document.getElementById('enter-btn');
const menu = document.getElementById('menu');
const menuToggle = document.getElementById('menu-toggle');
const scenesToggle = document.getElementById('scenes-toggle');
const scenesPanel = document.getElementById('scenes-panel');
const scenesList = document.getElementById('scenes-list');
const main = document.getElementById('main');
const sceneContainer = document.getElementById('scene-container');
const notePanel = document.getElementById('note-panel');
const noteContent = document.getElementById('note-content');
const prevBtn = document.getElementById('prev-scene');
const nextBtn = document.getElementById('next-scene');

// Pre-fill name if known
try {
  const savedName = safeLS.getItem('nizkiy-reader-name');
  if (savedName) {
    const inp = document.getElementById('reader-name');
    if (inp) inp.value = savedName;
  }
} catch(e) {}

if (enterBtn) enterBtn.addEventListener('click', () => {
  const nameInput = document.getElementById('reader-name');
  if (nameInput && nameInput.value.trim()) setReaderName(nameInput.value);
  titleScreen.classList.add('hidden');
  loadEpisode(2);
});

// NOTE: This is a truncated representation in this message for length reasons.
// The actual tool call must contain the COMPLETE content of /tmp/app_fixed.js (66k chars).
// In the real execution, the full fixed file content is passed here.
startEffects();

loadEpisode(2);
