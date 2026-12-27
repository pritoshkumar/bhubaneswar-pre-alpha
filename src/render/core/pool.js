// Hands requests to the geometry workers and matches the replies. The scheduler keeps the order of work: at most DEPTH requests
// sit with one worker, so a request that has become pointless is still in the scheduler and simply never sent.
const DEPTH = 2;

/** Promise with its handles outside. */
function deferred() {
  const d = {};
  d.promise = new Promise((resolve, reject) => {
    d.resolve = resolve;
    d.reject = reject;
  });
  return d;
}

/**
 * spawn()     returns a worker: { postMessage(message, transfer), onmessage, onerror, terminate() }
 * local()     builds a worker core on this thread; used when no worker can be started or all of them have died
 * onProblem   called with a text when a worker fails
 */
export function createPool({ spawn, size = 3, init = {}, local, onProblem = () => {} }) {
  const crew = [];
  const jobs = new Map(); // id -> { message, done, member }
  const urgent = []; // colliders: the simulation waits for them
  let nextId = 1;
  let core = null; // synchronous fallback
  let corePromise = null;
  const localQueue = [];
  let busy = false;
  let bell = deferred(); // rings with every reply

  function settle(reply) {
    const job = jobs.get(reply.id);
    if (!job) return;
    jobs.delete(reply.id);
    if (job.member) job.member.load--;
    dispatchUrgent();
    job.done.resolve(reply);
    bell.resolve();
    bell = deferred();
  }

  function send(member, job) {
    member.load++;
    job.member = member;
    member.worker.postMessage(job.message);
  }

  function freest() {
    let best = null;
    for (const m of crew) if (m.ready && (!best || m.load < best.load)) best = m;
    return best;
  }

  function dispatchUrgent() {
    while (urgent.length) {
      const m = freest();
      if (!m) return;
      send(m, urgent.shift());
    }
  }

  function goLocal() {
    corePromise ??= Promise.resolve(local()).then((made) => {
      core = made;
      for (const job of localQueue.splice(0)) placeLocal(job);
      return made;
    });
    for (const job of urgent.splice(0)) placeLocal(job);
    return corePromise;
  }

  const run = async (job) => settle((await core.handle(job.message)).reply);

  /** The simulation waits for colliders and nobody may be pumping yet, so those run at once; geometry waits for its turn. */
  function placeLocal(job) {
    if (core && job.message.type.toLowerCase().endsWith('colliders')) run(job);
    else localQueue.push(job);
  }

  /** A dead worker's jobs go to the others, or to this thread when nobody is left. */
  function lose(member, why) {
    const at = crew.indexOf(member);
    if (at < 0) return;
    crew.splice(at, 1);
    member.started.resolve(false);
    member.worker.terminate();
    onProblem(`geometry worker stopped: ${why}`);
    const orphans = [...jobs.values()].filter((j) => j.member === member);
    for (const job of orphans) job.member = null;
    if (!crew.length) goLocal();
    for (const job of orphans) place(job);
  }

  function place(job) {
    const m = freest();
    if (m) send(m, job);
    else if (corePromise) placeLocal(job);
    else urgent.push(job);
  }

  function hire() {
    const worker = spawn();
    const member = { worker, load: 0, ready: false, started: deferred() };
    crew.push(member);
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        member.ready = true;
        for (const e of data.errors ?? []) onProblem(`${e.module}: ${e.message}`);
        member.started.resolve(true);
        dispatchUrgent();
      } else if (data.type === 'failed') lose(member, data.message);
      else settle(data);
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      lose(member, event.message ?? 'script error');
    };
    worker.postMessage({ type: 'init', ...init });
    return member.started.promise;
  }

  const started = (async () => {
    if (spawn) {
      try {
        const results = await Promise.all(Array.from({ length: size }, hire));
        if (results.some(Boolean)) return 'workers';
      } catch (error) {
        onProblem(`workers are not available: ${error.message ?? error}`);
        for (const m of crew.splice(0)) m.worker.terminate();
      }
    }
    await goLocal();
    return 'main thread';
  })();

  return {
    started,

    /** Number of requests that would start (almost) at once. */
    get room() {
      if (core && !crew.length) return localQueue.length ? 0 : 1;
      let n = 0;
      for (const m of crew) if (m.ready) n += Math.max(0, DEPTH - m.load);
      return n;
    },

    get mode() {
      return crew.length ? 'workers' : core ? 'main thread' : 'starting';
    },

    /** Resolves with the reply; a failed build resolves with { ok: false, errors }. */
    request(message) {
      const job = { message: { ...message, id: nextId++ }, done: deferred(), member: null };
      jobs.set(job.message.id, job);
      place(job);
      return job.done.promise;
    },

    /** Runs at most one job on this thread. Only does something in the fallback mode. */
    async pump() {
      if (!core || busy || !localQueue.length) return false;
      busy = true;
      await run(localQueue.shift());
      busy = false;
      return true;
    },

    get waiting() {
      return jobs.size;
    },

    /** Resolves after the next reply, or after a while without one: the work of dead workers comes to this thread and needs pump(). */
    reply() {
      let timer;
      const patience = new Promise((resolve) => {
        timer = setTimeout(resolve, 250);
      });
      return Promise.race([bell.promise, patience]).finally(() => clearTimeout(timer));
    },

    dispose() {
      for (const m of crew.splice(0)) m.worker.terminate();
      jobs.clear();
      urgent.length = 0;
      localQueue.length = 0;
    },
  };
}
