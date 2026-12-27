// Shortest paths on a compact graph. Deterministic: ties are broken by node number.

/** arcs: [{ from, to, cost, ref }] -> compressed adjacency used by shortest(). */
export function makeGraph(count, arcs) {
  const start = new Int32Array(count + 1);
  for (const a of arcs) start[a.from + 1]++;
  for (let i = 0; i < count; i++) start[i + 1] += start[i];
  const fill = start.slice();
  const to = new Int32Array(arcs.length);
  const cost = new Float64Array(arcs.length);
  const ref = new Int32Array(arcs.length);
  for (const a of arcs) {
    const k = fill[a.from]++;
    to[k] = a.to;
    cost[k] = a.cost;
    ref[k] = a.ref;
  }
  return { count, start, to, cost, ref, dist: new Float64Array(count), via: new Int32Array(count), prev: new Int32Array(count), state: new Uint32Array(count), run: 0 };
}

/**
 * sources: [{ node, cost, tag }], targets: Map node -> [{ cost, tag }] (cost still to pay after reaching the node).
 * lower(node) = a lower bound of the cost from node to the end; 0 for plain Dijkstra.
 * -> { cost, node, target, source, path: [{ node, ref }] } or null. `path` lists the arcs taken.
 * With onSettle(node, cost) returning true the search stops there and returns that node. Arcs for which allow(ref) is false are left
 * out, and so is everything that costs more than `limit`.
 */
export function shortest(g, sources, targets, { lower = null, onSettle = null, allow = null, limit = Infinity } = {}) {
  g.run += 2; // state: run = seen, run + 1 = settled
  if (g.run > 4e9) {
    g.state.fill(0);
    g.run = 2;
  }
  const [seen, done] = [g.run, g.run + 1];
  const heap = new Heap();
  const origin = new Map();
  for (const s of sources) {
    if (g.state[s.node] === seen && g.dist[s.node] <= s.cost) continue;
    g.state[s.node] = seen;
    g.dist[s.node] = s.cost;
    g.prev[s.node] = -1;
    origin.set(s.node, s);
    heap.push(s.cost + (lower ? lower(s.node) : 0), s.node);
  }
  let best = null;
  while (heap.size) {
    const [f, n] = heap.pop();
    if (g.state[n] === done) continue;
    if (f > limit || (best && f >= best.cost - 1e-12)) break;
    g.state[n] = done;
    const d = g.dist[n];
    if (onSettle?.(n, d)) {
      best = { cost: d, node: n, target: null };
      break;
    }
    for (const t of targets?.get(n) ?? []) if (!best || d + t.cost < best.cost - 1e-12) best = { cost: d + t.cost, node: n, target: t };
    for (let k = g.start[n]; k < g.start[n + 1]; k++) {
      const m = g.to[k];
      if (g.state[m] === done || (allow && !allow(g.ref[k]))) continue;
      const c = d + g.cost[k];
      if (g.state[m] === seen && c >= g.dist[m]) continue;
      g.state[m] = seen;
      g.dist[m] = c;
      g.prev[m] = n;
      g.via[m] = g.ref[k];
      heap.push(c + (lower ? lower(m) : 0), m);
    }
  }
  if (!best) return null;
  const path = [];
  let n = best.node;
  for (; g.prev[n] >= 0; n = g.prev[n]) path.push({ node: n, ref: g.via[n] });
  return { ...best, source: origin.get(n), path: path.reverse() };
}

class Heap {
  constructor() {
    this.keys = [];
    this.vals = [];
  }

  get size() {
    return this.keys.length;
  }

  push(k, v) {
    const { keys, vals } = this;
    let i = keys.length;
    keys.push(k);
    vals.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] < k || (keys[p] === k && vals[p] <= v)) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = k;
    vals[i] = v;
  }

  pop() {
    const { keys, vals } = this;
    const top = [keys[0], vals[0]];
    const k = keys.pop();
    const v = vals.pop();
    const n = keys.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && (keys[c + 1] < keys[c] || (keys[c + 1] === keys[c] && vals[c + 1] < vals[c]))) c++;
        if (k < keys[c] || (k === keys[c] && v <= vals[c])) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = k;
      vals[i] = v;
    }
    return top;
  }
}

/** Connected groups of nodes when direction does not matter: Int32Array node -> group (numbered by first node). */
export function groups(g) {
  const root = Int32Array.from({ length: g.count }, (_, i) => i);
  const find = (i) => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  for (let n = 0; n < g.count; n++) {
    for (let k = g.start[n]; k < g.start[n + 1]; k++) {
      const [a, b] = [find(n), find(g.to[k])];
      if (a !== b) root[Math.max(a, b)] = Math.min(a, b);
    }
  }
  return root.map((_, i) => find(i));
}

/** Strongly connected groups (every member can reach every other one): Int32Array node -> group id. Tarjan without recursion. */
export function strongGroups(g) {
  const group = new Int32Array(g.count).fill(-1);
  const order = new Int32Array(g.count).fill(-1);
  const low = new Int32Array(g.count);
  const next = g.start.slice(0, g.count);
  const stack = [];
  let counter = 0;
  let groupCount = 0;
  for (let r = 0; r < g.count; r++) {
    if (order[r] >= 0) continue;
    const work = [r];
    while (work.length) {
      const n = work[work.length - 1];
      if (order[n] < 0) {
        order[n] = low[n] = counter++;
        stack.push(n);
      }
      let deeper = false;
      while (next[n] < g.start[n + 1]) {
        const m = g.to[next[n]++];
        if (order[m] < 0) {
          work.push(m);
          deeper = true;
          break;
        }
        if (group[m] < 0) low[n] = Math.min(low[n], order[m]);
      }
      if (deeper) continue;
      work.pop();
      if (work.length) low[work[work.length - 1]] = Math.min(low[work[work.length - 1]], low[n]);
      if (low[n] === order[n]) {
        let m;
        do {
          m = stack.pop();
          group[m] = groupCount;
        } while (m !== n);
        groupCount++;
      }
    }
  }
  return group;
}
