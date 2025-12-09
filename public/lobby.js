// DOM 이벤트 주기

// 랜덤 방 ID 생성 함수
function makeId() {
  return Math.random().toString(36).slice(2, 9);
}

// 방 생성
document.getElementById("createBtn").addEventListener("click", () => {
  const id = makeId();
  location.href = `/game.html?room=${id}`;
});

// 기존 방 입장
document.getElementById("joinBtn").addEventListener("click", () => {
  const val = document.getElementById("roomInput").value.trim();
  if (!val) {
    alert("방 번호를 입력하거나 새로 만드세요.");
    return;
  }
  location.href = `/game.html?room=${encodeURIComponent(val)}`;
});
