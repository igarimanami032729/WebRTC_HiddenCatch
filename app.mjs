import express from "express"; // 나 express 모듈에서 express라는 객체를 데려올거야.
import { createServer } from "http";
import { Server } from "socket.io";

const app = express();
const port = 3000; // 유지보수를 위해 위에 적기

//  미들웨어 설정
app.use(express.static("public")); // 정적 파일(js.html.css) 제공

// 기본 라우팅
app.get("/", (req, res) => {
  res.send("WebRTC Hidden Catch Server Running");
});

// WebSocket과 WebRTC 시그널링 서버
const httpServer = createServer(app);
const io = new Server(httpServer);

const rooms = {};
const STAGE_DIFFS = {
  1: 10,
  2: 5,
  3: 7,
  4: 10,
};

const TOTAL_STAGES = 4;

// 양방향 지속 가능한 연결이어야 하기 때문에 "io.on("connection") 구조여야 함. + socket이 생김
io.on("connection", (socket) => {
  console.log("유저 접속:", socket.id);

  // 방 입장
  socket.on("join-room", (roomId) => {
    socket.join(roomId);

    // 방 정보 초기화
    if (!rooms[roomId]) {
      rooms[roomId] = {
        stage: 1,
        foundCount: 0,
        scores: {},
        players: [],
      };
    }

    // 플레이어 추가
    if (!rooms[roomId].players.includes(socket.id)) {
      rooms[roomId].players.push(socket.id);
      rooms[roomId].scores[socket.id] = 0;
    }

    console.log(`${socket.id} → 방 ${roomId} 입장`);

    // 다른 사람에게 알림
    socket.to(roomId).emit("user-joined", socket.id);
  });

  // WebRTC 시그널링
  socket.on("offer", ({ roomId, offer }) => {
    socket.to(roomId).emit("offer", offer);
  });

  socket.on("answer", ({ roomId, answer }) => {
    socket.to(roomId).emit("answer", answer);
  });

  socket.on("ice", ({ roomId, ice }) => {
    socket.to(roomId).emit("ice", ice);
  });

  // 게임 시작 - 1번 문제부터 시작
  socket.on("start-game", ({ roomId }) => {
    if (!rooms[roomId]) return;

    // 게임 상태 초기화
    rooms[roomId].stage = 1;
    rooms[roomId].foundCount = 0;

    // 모든 플레이어 점수 초기화
    for (const pid of rooms[roomId].players) {
      rooms[roomId].scores[pid] = 0;
    }

    console.log(`방 ${roomId} 게임 시작!`);
    io.to(roomId).emit("game-start");
  });

  // 틀린그림 찾음
  socket.on("found-difference", ({ roomId, playerId }) => {
    const room = rooms[roomId];
    if (!room) return;

    const currentStage = room.stage;
    const maxDiffs = STAGE_DIFFS[currentStage];

    // 점수 추가
    if (!room.scores[playerId]) room.scores[playerId] = 0;
    room.scores[playerId]++;
    room.foundCount++;

    console.log(`${playerId} 정답! (${room.foundCount}/${maxDiffs})`);

    // 본인에게만 "you-found" 전송
    socket.emit("you-found");

    // 상대방에게 "opponent-found" 전송
    socket.to(roomId).emit("opponent-found", { playerId });

    // 현재 스테이지 완료 체크
    if (room.foundCount >= maxDiffs) {
      setTimeout(() => {
        room.stage++;
        room.foundCount = 0;

        if (room.stage > TOTAL_STAGES) {
          // 게임 종료
          console.log(`방 ${roomId} 게임 종료!`);
          io.to(roomId).emit("game-over", room.scores);
        } else {
          // 다음 스테이지
          console.log(`방 ${roomId} → 문제 ${room.stage}`);
          io.to(roomId).emit("next-stage", room.stage);
        }
      }, 1500); // 1.5초 후 다음 스테이지
    }
  });

  // 연결 종료
  socket.on("disconnect", () => {
    console.log("유저 나감:", socket.id);

    // 모든 방에서 플레이어 제거
    for (const roomId in rooms) {
      const idx = rooms[roomId].players.indexOf(socket.id);
      if (idx > -1) {
        rooms[roomId].players.splice(idx, 1);
        delete rooms[roomId].scores[socket.id];

        // 방이 비었으면 삭제
        if (rooms[roomId].players.length === 0) {
          delete rooms[roomId];
          console.log(`빈 방 ${roomId} 삭제`);
        }
      }
    }
  });
});

httpServer.listen(port, () => {
  console.log(`서버 실행 중 → http://localhost:${port}`);
});
