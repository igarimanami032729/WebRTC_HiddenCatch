// game.js
const socket = io();
const params = new URLSearchParams(location.search);
const roomId = params.get("room");
if (!roomId) {
  alert("room 파라미터 필요합니다.");
  location.href = "/lobby.html";
}

// DOM
const leftCanvas = document.getElementById("leftCanvas");
const rightCanvas = document.getElementById("rightCanvas");
const leftCtx = leftCanvas.getContext("2d");
const rightCtx = rightCanvas.getContext("2d");
const statusEl = document.getElementById("status");
const startBtn = document.getElementById("startBtn");
const scoreboardEl = document.getElementById("scoreboard");

let pc = null;
let dataChannel = null;
let localId = null;
let remoteId = null; // 상대방 ID 추적
let scores = {};
let currentStage = 1;
let foundCount = 0;
let isGameStarted = false; // 게임 시작 여부

// 각 스테이지별 틀린그림 개수
const STAGE_DIFFS = {
  1: 10,
  2: 5,
  3: 7,
  4: 10,
};

const TOTAL_STAGES = 4;

// 이미지 경로
function imageLeftPath(idx) {
  return `/images/quiz${idx}_left.jpeg`;
}

function imageRightPath(idx) {
  return `/images/quiz${idx}_right.jpeg`;
}

// 디버그 로그 함수
function debugLog(msg, type = "info") {
  const emoji = type === "error" ? "❌" : type === "success" ? "✅" : "📌";
  console.log(`${emoji} [${new Date().toLocaleTimeString()}] ${msg}`);
}

// 소켓 연결
socket.on("connect", () => {
  localId = socket.id;
  debugLog(`내 ID: ${localId}`, "success");
  status(`연결됨: ${localId.slice(0, 6)}...`);
  socket.emit("join-room", roomId);
  scores[localId] = 0;
  renderScores();
});

// 게임 시작
socket.on("game-start", () => {
  isGameStarted = true;
  currentStage = 1;
  foundCount = 0;
  debugLog("게임 시작 신호 받음!", "success");
  status(
    `게임 시작! 문제 ${currentStage}/${TOTAL_STAGES} (${STAGE_DIFFS[currentStage]}개)`
  );
  loadImages(currentStage);
  startBtn.disabled = true;
  startBtn.textContent = "게임 진행 중...";
});

// 상대 입장
socket.on("user-joined", async (otherId) => {
  remoteId = otherId;
  debugLog(`상대방 입장: ${otherId}`, "success");
  status(`상대 입장! ${otherId.slice(0, 6)}... → P2P 연결 중`);

  scores[otherId] = 0;
  renderScores();

  await ensurePeer();
  try {
    dataChannel = pc.createDataChannel("game");
    setupDataChannel();
    debugLog("Offer 생성 시작");
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("offer", { roomId, offer });
    debugLog("Offer 전송 완료", "success");
  } catch (e) {
    debugLog("Offer 실패: " + e.message, "error");
  }
});

// 시그널링
socket.on("offer", async (offer) => {
  debugLog("Offer 받음");
  status("연결 요청 받음 → 응답 중");
  await ensurePeer();
  await pc.setRemoteDescription(offer);
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  socket.emit("answer", { roomId, answer });
  debugLog("Answer 전송 완료", "success");
});

socket.on("answer", async (answer) => {
  debugLog("Answer 받음");
  status("연결 응답 받음 → 완료 대기");
  await pc.setRemoteDescription(answer);
});

socket.on("ice", async (ice) => {
  try {
    await pc.addIceCandidate(ice);
    debugLog("ICE candidate 추가됨");
  } catch (e) {
    debugLog("ICE 추가 실패: " + e.message, "error");
  }
});

// 상대방이 정답 찾음
socket.on("opponent-found", ({ playerId }) => {
  debugLog(`B(${playerId.slice(0, 6)})가 정답 찾음!`);

  if (!scores[playerId]) scores[playerId] = 0;
  scores[playerId]++;
  foundCount++;
  renderScores();

  const remaining = STAGE_DIFFS[currentStage] - foundCount;
  status(`B가 찾음! (남은: ${remaining}개)`);
});

// 내가 정답 찾음
socket.on("you-found", () => {
  debugLog("A가 정답 찾음!", "success");

  scores[localId]++;
  foundCount++;
  renderScores();

  const remaining = STAGE_DIFFS[currentStage] - foundCount;
  status(`정답! (남은: ${remaining}개)`);
});

// 다음 스테이지
socket.on("next-stage", (nextStage) => {
  debugLog(`다음 문제로 이동: ${nextStage}`);

  currentStage = nextStage;
  foundCount = 0;

  if (currentStage > TOTAL_STAGES) {
    gameOver();
  } else {
    status(
      `문제 ${currentStage}/${TOTAL_STAGES} (${STAGE_DIFFS[currentStage]}개)`
    );
    loadImages(currentStage);
  }
});

// 게임 종료
socket.on("game-over", (finalScores) => {
  debugLog("게임 종료!", "success");
  scores = finalScores;
  renderScores();
  gameOver();
});

// PeerConnection 생성
async function ensurePeer() {
  if (pc) return;

  debugLog("RTCPeerConnection 생성 중...");

  pc = new RTCPeerConnection({
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
    ],
  });

  pc.onicecandidate = (ev) => {
    if (ev.candidate) {
      socket.emit("ice", { roomId, ice: ev.candidate });
      debugLog("ICE candidate 전송");
    }
  };

  pc.ondatachannel = (ev) => {
    debugLog("DataChannel 받음 (수신자 측)");
    dataChannel = ev.channel;
    setupDataChannel();
  };

  pc.onconnectionstatechange = () => {
    debugLog(`P2P 상태: ${pc.connectionState}`);

    if (pc.connectionState === "connected") {
      status("P2P 직접 연결 완료!");
      debugLog("=== P2P 연결 성공! 브라우저끼리 직접 통신 중 ===", "success");
    } else if (pc.connectionState === "failed") {
      status("P2P 연결 실패");
      debugLog("P2P 연결 실패!", "error");
    }
  };
}

function setupDataChannel() {
  if (!dataChannel) return;

  dataChannel.onopen = () => {
    debugLog("=== DataChannel OPEN! 실시간 통신 가능 ===", "success");
    status("실시간 통신 활성화!");
  };

  dataChannel.onclose = () => {
    debugLog("DataChannel 닫힘", "error");
  };

  dataChannel.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      debugLog(`P2P 수신: ${msg.type}`);
      handlePeerMessage(msg);
    } catch (e) {
      debugLog("잘못된 메시지: " + e.message, "error");
    }
  };
}

// P2P 메시지 처리
function handlePeerMessage(msg) {
  if (msg.type === "click") {
    debugLog(`상대 클릭 좌표: (${msg.x}, ${msg.y})`);
    drawRemoteClick(msg.x, msg.y);
  }
}

function sendToPeer(obj) {
  if (dataChannel && dataChannel.readyState === "open") {
    dataChannel.send(JSON.stringify(obj));
    debugLog(`P2P 전송: ${obj.type}`, "success");
  } else {
    debugLog(
      `P2P 전송 실패: DataChannel 상태 = ${dataChannel?.readyState || "없음"}`,
      "error"
    );
  }
}

// 이미지 로드
function loadImages(stage) {
  debugLog(`이미지 로드 시작: 문제 ${stage}`);

  const left = new Image();
  const right = new Image();

  left.crossOrigin = "anonymous";
  right.crossOrigin = "anonymous";

  left.onload = () => {
    drawImageCover(left, leftCtx);
    debugLog("왼쪽 이미지 로드 완료", "success");
  };

  right.onload = () => {
    drawImageCover(right, rightCtx);
    debugLog("오른쪽 이미지 로드 완료", "success");
  };

  left.onerror = () => {
    fillPlaceholder(leftCtx, `이미지 없음`);
    debugLog(`왼쪽 이미지 로드 실패: ${imageLeftPath(stage)}`, "error");
  };

  right.onerror = () => {
    fillPlaceholder(rightCtx, `이미지 없음`);
    debugLog(`오른쪽 이미지 로드 실패: ${imageRightPath(stage)}`, "error");
  };

  left.src = imageLeftPath(stage);
  right.src = imageRightPath(stage);
}

function drawImageCover(img, ctx) {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const ratio = Math.max(cw / img.width, ch / img.height);
  const w = img.width * ratio;
  const h = img.height * ratio;
  const dx = (cw - w) / 2;
  const dy = (ch - h) / 2;
  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(img, dx, dy, w, h);
}

function fillPlaceholder(ctx, text) {
  ctx.fillStyle = "#222";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = "#ccc";
  ctx.font = "16px sans-serif";
  ctx.fillText(text, 12, 28);
}

// 클릭 이벤트
rightCanvas.addEventListener("click", (e) => {
  if (!isGameStarted) {
    status("게임 시작 버튼을 먼저 누르세요!");
    return;
  }

  const r = rightCanvas.getBoundingClientRect();
  const x = Math.round(e.clientX - r.left);
  const y = Math.round(e.clientY - r.top);

  debugLog(`클릭: (${x}, ${y})`);

  // 로컬 시각화
  drawLocalClick(x, y);

  // P2P로 클릭 위치 전송
  sendToPeer({ type: "click", x, y });

  // 서버에 정답 알림
  socket.emit("found-difference", { roomId, playerId: localId });
  debugLog("서버에 정답 신호 전송");
});

function drawLocalClick(x, y) {
  drawCircle(rightCtx, x, y, "rgba(0,255,0,0.8)");
}

function drawRemoteClick(x, y) {
  drawCircle(rightCtx, x, y, "rgba(255,0,0,0.8)");
}

function drawCircle(ctx, cx, cy, color) {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.stroke();
}

function gameOver() {
  isGameStarted = false;

  const myScore = scores[localId] || 0;
  const opponentScore = remoteId ? scores[remoteId] || 0 : 0;

  let result = "";
  if (myScore > opponentScore) {
    result = "🏆 YOU WIN!";
  } else if (myScore < opponentScore) {
    result = "😢 YOU LOSE";
  } else {
    result = "🤝 DRAW";
  }

  status(`게임 종료! ${result} (${myScore} vs ${opponentScore})`);

  startBtn.textContent = "다시 시작";
  startBtn.disabled = false;
}

function renderScores() {
  scoreboardEl.innerHTML = "<h3>점수판</h3>";

  // 내 점수
  const myDiv = document.createElement("div");
  myDiv.className = "score-item";
  myDiv.style.fontWeight = "bold";
  myDiv.style.color = "#00ff00";
  myDiv.innerText = `A: ${scores[localId] || 0}점`;
  scoreboardEl.appendChild(myDiv);

  // 상대방 점수
  if (remoteId && scores[remoteId] !== undefined) {
    const oppDiv = document.createElement("div");
    oppDiv.className = "score-item";
    oppDiv.style.color = "#ff6b6b";
    oppDiv.innerText = `B: ${scores[remoteId]}점`;
    scoreboardEl.appendChild(oppDiv);
  }
}

function status(txt) {
  statusEl.innerText = "📢 " + txt;
  console.log("[STATUS]", txt);
}

// 시작 버튼
startBtn.addEventListener("click", () => {
  if (isGameStarted) return;

  startBtn.disabled = true;
  socket.emit("start-game", { roomId });
  debugLog("게임 시작 요청 전송", "success");
  status("게임 시작 요청 중...");
});

// 초기 상태
status("방 입장 완료! 상대를 기다리거나 게임 시작 버튼을 누르세요");
debugLog(`=== 방 ID: ${roomId} ===`);
debugLog("F12 Console을 열어서 연결 상태를 확인하세요!");
