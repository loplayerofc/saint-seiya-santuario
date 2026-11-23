window.GridPathfinder = (function () {
  const DIRS = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]
  ];

  function isWalkable(map, tx, ty) {
    if (!map || ty < 0 || ty >= map.height || tx < 0 || tx >= map.width) return false;
    return map.collision[ty][tx] === 0;
  }

  function findNearestWalkable(map, tx, ty, maxRad = 3) {
    if (isWalkable(map, tx, ty)) return { x: tx, y: ty };
    for (let r = 1; r <= maxRad; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (isWalkable(map, tx + dx, ty + dy)) return { x: tx + dx, y: ty + dy };
        }
      }
    }
    return null;
  }

  let bufCap = 0;
  let gScoreBuf = null;
  let fScoreBuf = null;
  let cameFromBuf = null;
  let closedBuf = null;
  let inOpenBuf = null;
  const heap = [];

  function ensureBuffers(total) {
    if (total > bufCap) {
      bufCap = Math.max(total, 8192);
      gScoreBuf = new Float32Array(bufCap);
      fScoreBuf = new Float32Array(bufCap);
      cameFromBuf = new Int32Array(bufCap);
      closedBuf = new Uint8Array(bufCap);
      inOpenBuf = new Uint8Array(bufCap);
    }
    gScoreBuf.fill(Infinity, 0, total);
    fScoreBuf.fill(Infinity, 0, total);
    cameFromBuf.fill(-1, 0, total);
    closedBuf.fill(0, 0, total);
    inOpenBuf.fill(0, 0, total);
    heap.length = 0;
  }

  function findPath(map, startX, startY, goalX, goalY, maxNodes = 3600) {
    if (!map) return null;
    const s = findNearestWalkable(map, startX, startY, 3);
    const g = findNearestWalkable(map, goalX, goalY, 3);
    if (!s || !g) return null;
    if (s.x === g.x && s.y === g.y) return [{ x: g.x, y: g.y }];

    const w = map.width;
    const h = map.height;
    const total = w * h;
    ensureBuffers(total);
    const gScore = gScoreBuf;
    const fScore = fScoreBuf;
    const cameFrom = cameFromBuf;
    const closed = closedBuf;
    const inOpen = inOpenBuf;

    const heuristic = (ax, ay, bx, by) => {
      const dx = Math.abs(ax - bx);
      const dy = Math.abs(ay - by);
      return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
    };

    const startIdx = s.y * w + s.x;
    const goalIdx = g.y * w + g.x;
    gScore[startIdx] = 0;
    fScore[startIdx] = heuristic(s.x, s.y, g.x, g.y);

    heap.push(startIdx);
    inOpen[startIdx] = 1;
    let visited = 0;

    function heapPush(node) {
      heap.push(node);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (fScore[heap[p]] <= fScore[heap[i]]) break;
        const tmp = heap[p];
        heap[p] = heap[i];
        heap[i] = tmp;
        i = p;
      }
    }

    function heapPop() {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        const len = heap.length;
        while (true) {
          const l = (i << 1) + 1;
          const r = l + 1;
          let smallest = i;
          if (l < len && fScore[heap[l]] < fScore[heap[smallest]]) smallest = l;
          if (r < len && fScore[heap[r]] < fScore[heap[smallest]]) smallest = r;
          if (smallest === i) break;
          const tmp = heap[i];
          heap[i] = heap[smallest];
          heap[smallest] = tmp;
          i = smallest;
        }
      }
      return top;
    }

    while (heap.length > 0 && visited < maxNodes) {
      const cur = heapPop();
      if (closed[cur]) continue;
      inOpen[cur] = 0;

      if (cur === goalIdx) {
        const path = [];
        let p = cur;
        while (p !== -1 && p !== startIdx) {
          path.push({ x: p % w, y: Math.floor(p / w) });
          p = cameFrom[p];
        }
        path.reverse();
        return path;
      }

      closed[cur] = 1;
      visited++;
      const cx = cur % w;
      const cy = Math.floor(cur / w);

      for (let d = 0; d < 8; d++) {
        const dir = DIRS[d];
        const dx = dir[0];
        const dy = dir[1];
        const nx = cx + dx;
        const ny = cy + dy;
        if (!isWalkable(map, nx, ny)) continue;
        if (dx !== 0 && dy !== 0) {
          if (!isWalkable(map, cx + dx, cy) || !isWalkable(map, cx, cy + dy)) continue;
        }
        const nIdx = ny * w + nx;
        if (closed[nIdx]) continue;

        const tentativeG = gScore[cur] + dir[2];
        if (tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = cur;
          gScore[nIdx] = tentativeG;
          fScore[nIdx] = tentativeG + heuristic(nx, ny, g.x, g.y);
          if (!inOpen[nIdx]) {
            inOpen[nIdx] = 1;
            heapPush(nIdx);
          } else {
            heapPush(nIdx);
          }
        }
      }
    }

    return null;
  }

  return { findPath, isWalkable, findNearestWalkable };
})();
