// Time the graphics card spends on a frame, through EXT_disjoint_timer_query_webgl2. Results arrive some frames later.
const TIME_ELAPSED = 0x88bf;
const GPU_DISJOINT = 0x8fbb;
const PENDING = 6;

/** gl: the WebGL 2 context. Without the extension begin() and end() do nothing and available is false. */
export function createGpuTimer(gl) {
  const on = Boolean(gl.getExtension('EXT_disjoint_timer_query_webgl2'));
  const free = [];
  const waiting = [];
  let running = null;

  return {
    available: on,

    begin() {
      if (!on || running || waiting.length >= PENDING) return;
      running = free.pop() ?? gl.createQuery();
      gl.beginQuery(TIME_ELAPSED, running);
    },

    end() {
      if (!running) return;
      gl.endQuery(TIME_ELAPSED);
      waiting.push(running);
      running = null;
    },

    /** Milliseconds of the oldest finished frame, or NaN when there is none. Call once per frame. */
    poll() {
      if (!waiting.length || !gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) return NaN;
      const query = waiting.shift();
      const ns = gl.getQueryParameter(query, gl.QUERY_RESULT);
      free.push(query);
      // The clock was disturbed (sleep, change of the clock rate): the value means nothing.
      return gl.getParameter(GPU_DISJOINT) ? NaN : ns / 1e6;
    },
  };
}
